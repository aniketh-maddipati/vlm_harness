#!/usr/bin/env bash
# The landing gate onto hot/dev (the integration branch Lumina Dev hot-reloads). Run it from the branch's worktree.
# Land first, verify after (owner, 2026-12-03: "integrate changes much faster"): the gate is fast, the full checks
# run right after in Scripts/verify.py, which reverts a landing that turned a suite red.
#
#   bash Scripts/land.sh [BRANCH] [--by SESSION_ID] [--area AREA] [--dry-run] [--no-push]
#
#   1. refuses uncommitted or untracked files (the gates test exactly what lands), main, hot/dev itself
#   2. merges hot/dev into BRANCH (a conflict refuses, merge aborted); a landing of BRANCH that the loop reverted
#      (a "Lumina-Revert-Branch: BRANCH" commit on hot/dev) is re-applied on top, so the fix lands with it
#   3. the fast gate, each through Scripts/test_guard.py: page_bytes.py · trust_check.py · web_suites.sh --fixtures --narrow
#      (the suites the change selects + every design fixture, as web-suites-land-<lane>, never behind an --all run)
#      (minus what gate_fresh.py says already passed with nothing it reads changed since, or is red on hot/dev anyway);
#      suites gate on NEW reds only: a suite red on hot/dev's last verified tip (loop/baseline.json, kept by verify.py)
#      does not refuse; ask-speed is known red: printed, never gating (KNOWN_RED)
#   4. all green: git -C <hot> merge --ff-only, push hot/dev:refs/heads/hot/dev, a row in loop/landings.jsonl and
#      loop/inbox/landed-<sha8>.json. launchd then starts verify.py (every suite, the XCTest classes the change picks;
#      a new red is bisected to its landing and reverted on hot/dev) and validator.py (probes, metrics, scoreboard).
#   Otherwise one line: "land: REFUSED <why>", exit 1 (75 when tests are switched off or the slot stays busy).
#   Batches: with others waiting in line (loop/landq), the one in the slot lands them all through one gate and splits
#   a red batch in halves (Scripts/land_batch.py); a waiter taken into a batch ends with the batch's line for it.
#   Lanes (Scripts/land_lanes.py, owner 2026-12-04): a branch's own files put it in the stills lane, the video lane, both
#   (shared files) or none. Each lane has its own slot (guard land-stills / land-video; both are taken in that order,
#   none gates under land-none), so a Stills and a Video landing gate side by side, the Video suites under a suite lock
#   of their own. Only the last step (merge, fast-forward, push) is under one short lock (loop/.land-ff.lock): hot/dev
#   moved during the gate only in the other lane's files → merged in, no new gate; in this lane or shared → land again.
#
# --by / --area (ask-line canvas dock-dnd bursts-faces pro-basics speed native) are remembered per branch, so a
# revert, a red validator result and a regression issue go back to the right worker. --dry-run runs 1–3 and stops
# before the fast-forward. Logs: ~/LuminaEvidence/loop/land/<stamp>-<branch>/. LUMINA_LOOP_DIR moves the loop folder.
# The gate that runs is hot/dev's own Scripts/land.sh (a branch's older copy never decides); LUMINA_LAND_LOCAL=1
# runs this checkout's copy instead (when changing land.sh itself).
set -uo pipefail
# Runs from a frozen copy: the merge of hot/dev below may rewrite Scripts/land.sh under a running bash.
if [[ -z ${LUMINA_LAND_FROZEN:-} ]]; then
  frozen="$(mktemp -t lumina-land)"
  if [[ -n ${LUMINA_LAND_LOCAL:-} ]] || ! git show hot/dev:Scripts/land.sh >"$frozen" 2>/dev/null || ! grep -q LUMINA_LAND_LOCAL "$frozen"; then cp "$0" "$frozen"; fi
  LUMINA_LAND_FROZEN="$frozen" LUMINA_LAND_HERE="$(cd "$(dirname "$0")" && pwd)" exec bash "$frozen" "$@"
fi
KNOWN_RED=" ask-speed "
HOT="${LUMINA_HOT_DIR:-$HOME/Library/Caches/com.lumina.dev/hot}"
LOOP="${LUMINA_LOOP_DIR:-$HOME/LuminaEvidence/loop}"
OFF="${LUMINA_GUARD_DIR:-$HOME/LuminaEvidence}/.tests-off"
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "land: REFUSED not in a git checkout" >&2; exit 1; }
cd "$ROOT"
HERE="${LUMINA_LAND_HERE:-$(cd "$(dirname "$0")" && pwd)}"
LANES_PY="$HERE/land_lanes.py"; [[ -f $LANES_PY ]] || LANES_PY="$HOT/Scripts/land_lanes.py"

BRANCH="" BY="" AREA="" DRY=0 PUSH=1 INNER=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --by) BY="$2"; shift ;;
    --area) AREA="$2"; shift ;;
    --dry-run) DRY=1 ;;
    --no-push) PUSH=0 ;;
    --inner) INNER=1 ;;
    -h|--help) sed -n '2,25p' "$0"; exit 0 ;;
    -*) echo "land: unknown option $1" >&2; exit 2 ;;
    *) BRANCH="$1" ;;
  esac
  shift
done
refuse() { echo "land: REFUSED  $1" >&2; exit "${2:-1}"; }
# Wait in line (bounded, LUMINA_LAND_WAIT s, default 60 min: longer than one 45-min slot) while a guarded run of this name is alive. Never a re-run.
wait_slot() {
  python3 - "${LUMINA_GUARD_DIR:-$HOME/LuminaEvidence}/.runs" "$1" "${LUMINA_LAND_WAIT:-3600}" "${2:-}" "${LANES:-stills video}" "$LOOP" <<'PY'
import glob, json, os, sys, time
runs, name, wait, res = sys.argv[1], sys.argv[2], float(sys.argv[3]), sys.argv[4]
lanes = set(sys.argv[5].split()) if len(sys.argv) > 5 else {"stills", "video"}
def taken():
    if res and os.path.exists(res):
        j = json.load(open(res)); os.remove(res); print(j["line"], flush=True); sys.exit(100 + int(j["code"]))
def busy():
    for f in glob.glob(os.path.join(runs, "*.json")):
        try:
            r = json.load(open(f)); os.kill(r["guard"], 0)
            if r["name"] == name: return r
        except Exception: pass
    # verify's turn (verify.py turn_due: 5 landings or 2 h unverified): the next free slot is its own and it keeps it to
    # the end, 50 min at most. The holder's name changes when its run starts, so this wait's clock starts again there.
    try:
        t = json.load(open(os.path.join(sys.argv[6], "verify", "turn.json")))
        if not t.get("ended") and time.time() < float(t["until"]):
            os.kill(int(t["pid"]), 0)
            return {"guard": "verify-turn-%s-%s" % (t["pid"], t.get("state", "")), "started": t.get("since", "?"),
                    "cwd": "verify of hot/dev %s, its turn (%s)" % (t.get("sha", "")[:8], t.get("why", ""))}
    except Exception: pass
# The wait is per holder: a new landing in the slot (maybe a batch that took this one) starts the clock again, so a
# waiter gives up only on one run that keeps the slot past LUMINA_LAND_WAIT (every slot has its own limit anyway).
# The slot goes to the oldest waiter in loop/landq (it batches the rest): while an older live waiter is in line, a
# younger one keeps waiting, up to 30 s per free slot (a waiter that died or went quiet loses its turn).
me = os.getppid()
def older():
    q = os.path.join(os.path.dirname(res), "") if res else ""
    mine, out = None, []
    for f in glob.glob(os.path.join(q, "[0-9]*.json")) if q else []:
        try:
            w = json.load(open(f)); os.kill(int(w["pid"]), 0)
        except Exception:
            continue
        shares = not lanes or not set((w.get("lanes") or "stills video").split()) or (set((w.get("lanes") or "stills video").split()) & lanes)
        (out.append(w) if int(w["pid"]) != me and shares else None)
        if int(w["pid"]) == me: mine = w
    return mine and [w for w in out if (w.get("since", ""), int(w["pid"])) < (mine.get("since", ""), me)]
t0, said, holder, free_at = time.time(), False, None, None
while True:
    r = busy()
    taken()
    if r:
        free_at = None
        if not said: print(f"land: waiting in line for the {name} run from {r['cwd']} (since {r['started']})", flush=True); said = True
        if r.get("guard") != holder: holder, t0 = r.get("guard"), time.time()
        if time.time() - t0 > wait: sys.exit(1)
    else:
        free_at = free_at or time.time()
        if not older() or time.time() - free_at > 30: break   # landings first: verify takes only a slot nobody waits for
    time.sleep(1 if not r else 5)
taken()
PY
}

# ——— outer: checks that need no lock, then the whole landing as one guarded run named "land" (one at a time)
if [[ $INNER == 0 ]]; then
  trap 'rm -f "${LUMINA_LAND_FROZEN:-}"' EXIT
  [[ -e $OFF ]] && refuse "tests are switched off on this Mac ($OFF); only the user turns them back on" 75
  cur="$(git branch --show-current)"
  BRANCH="${BRANCH:-$cur}"
  [[ -n $BRANCH ]] || refuse "detached HEAD: name the branch, from its worktree"
  [[ $BRANCH == "$cur" ]] || refuse "run from $BRANCH's own worktree (this one is on ${cur:-a detached HEAD})"
  [[ $BRANCH == main || $BRANCH == hot/dev ]] && refuse "land a work branch, not $BRANCH"
  [[ "$(git rev-parse --show-toplevel)" == "$(cd "$HOT" && pwd -P)" ]] && refuse "not from the hot checkout itself"
  dirty="$(git status --porcelain | wc -l | tr -d ' ')"
  [[ $dirty == 0 ]] || refuse "$dirty uncommitted or untracked files in $ROOT: commit or remove them (the gates test what lands)"
  [[ -n $AREA && " ask-line canvas dock-dnd bursts-faces pro-basics speed native " != *" $AREA "* ]] && refuse "--area must be one of: ask-line canvas dock-dnd bursts-faces pro-basics speed native"
  # The lanes: this branch's own files since it left hot/dev
  LANES="stills video"
  if [[ -f $LANES_PY ]]; then
    mb="$(git merge-base hot/dev HEAD 2>/dev/null)"
    LANES="$(git diff -z --name-only "${mb:-hot/dev}" HEAD | python3 -c 'import sys; sys.path.insert(0, sys.argv[1]); import land_lanes as l; print(l.fmt(l.lanes_of([f for f in sys.stdin.read().split("\0") if f])))' "$(dirname "$LANES_PY")")"
  fi
  read -r -a SLOTS <<<"$(python3 "$LANES_PY" slots $LANES 2>/dev/null || echo land)"
  echo "land: lanes ${LANES:-none} → ${SLOTS[*]}"
  extra=(); [[ $DRY == 1 ]] && extra+=(--dry-run); [[ $PUSH == 0 ]] && extra+=(--no-push)
  [[ -n $BY ]] && extra+=(--by "$BY"); [[ -n $AREA ]] && extra+=(--area "$AREA")
  mkdir -p "$LOOP/landq"; QF="$LOOP/landq/$$.json"
  printf '{"pid": %s, "branch": "%s", "by": "%s", "area": "%s", "worktree": "%s", "sha": "%s", "since": "%s", "lanes": "%s"}\n' "$$" "$BRANCH" "$BY" "$AREA" "$ROOT" "$(git rev-parse HEAD)" "$(date +%Y-%m-%dT%H:%M:%S)" "$LANES" >"$QF"
  trap 'rm -f "${LUMINA_LAND_FROZEN:-}" "$QF" "$LOOP/landq/result-$$.json"' EXIT
  tries=0
  while :; do
    for s in "${SLOTS[@]}"; do
      wait_slot "$s" "$LOOP/landq/result-$$.json"; wrc=$?
      (( wrc >= 100 )) && exit $(( wrc - 100 ))       # landed (or refused) in another landing's batch
      [[ $wrc == 0 ]] || refuse "another landing kept the $s slot past ${LUMINA_LAND_WAIT:-3600} s" 75
    done
    # The slot's limit (land_lanes.py slot-limit): 30 min for one landing, 10 more per other waiter a batch may take
    # (halves gate again), scaled by the 1-min load past 8 (the clock covers the suite lock's wait too), 45 min at most.
    nq=$(find "$LOOP/landq" -maxdepth 1 -name '[0-9]*.json' 2>/dev/null | wc -l | tr -d ' ')
    load1="$(sysctl -n vm.loadavg 2>/dev/null | awk '{print $2}')"
    slot_limit="$(python3 "$LANES_PY" slot-limit "${load1:-0}" "$nq" 2>/dev/null)"
    [[ $slot_limit =~ ^[0-9]+$ ]] || slot_limit=2700
    # The inner takes this waiter out of landq once it holds the slot (no batch takes a landing that is in the slot).
    # One guard per lane slot, nested in lock order (stills outside video): the innermost runs the landing.
    cmd=(bash "$LUMINA_LAND_FROZEN" --inner "$BRANCH" ${extra[@]+"${extra[@]}"})
    for (( i = ${#SLOTS[@]} - 1; i >= 0; i-- )); do
      cmd=(python3 "$HERE/test_guard.py" run --quiet --name "${SLOTS[i]}" --limit "${LUMINA_LAND_LIMIT:-$slot_limit}" -- "${cmd[@]}")
    done
    LUMINA_LAND_OUTER=$$ LUMINA_LAND_LANES="$LANES" "${cmd[@]}"
    rc=$?
    # Refused at the door: another landing took the slot in the same instant. Back in line (still in landq).
    if [[ $rc == 75 && ! -e $OFF && -f $QF ]] && (( ++tries <= 30 )); then sleep 1; continue; fi
    break
  done
  [[ $rc == 75 ]] && refuse "another landing is running (only one at a time; python3 Scripts/test_guard.py status shows it)" 75
  [[ $rc == 124 ]] && refuse "the landing reached its $(( ${LUMINA_LAND_LIMIT:-$slot_limit} / 60 )) min limit and was stopped" 1
  exit "$rc"
fi

# ——— inner (inside the guarded run)
[[ -n ${LUMINA_LAND_OUTER:-} ]] && rm -f "$LOOP/landq/$LUMINA_LAND_OUTER.json"   # in the slot: no batch takes it now
LANES="${LUMINA_LAND_LANES-stills video}"
t0=$SECONDS
stamp="$(date +%Y%m%d-%H%M%S)"
LOG="$LOOP/land/$stamp-${BRANCH//\//_}"; mkdir -p "$LOG"
say() { echo "land: $*"; }
guard() { local name="$1" limit="$2"; shift 2; python3 "$HERE/test_guard.py" run --quiet --name "land $name" --limit "$limit" -- "$@"; }

# Who lands this branch (remembered per branch).
read -r BY AREA < <(python3 - "$LOOP/landers.json" "$BRANCH" "$BY" "$AREA" <<'PY'
import json, os, sys
path, branch, by, area = sys.argv[1:5]
d = json.load(open(path)) if os.path.exists(path) else {}
e = d.get(branch, {})
e["by"] = by or e.get("by", ""); e["area"] = area or e.get("area", "")
d[branch] = e
os.makedirs(os.path.dirname(path), exist_ok=True)
json.dump(d, open(path, "w"), indent=1)
print(e["by"] or "-", e["area"] or "-")
PY
)
[[ $BY == - ]] && BY=""; [[ $AREA == - ]] && AREA=""

git -C "$HOT" rev-parse -q --verify hot/dev >/dev/null || refuse "no hot/dev branch"
base="$(git rev-parse hot/dev)"
# This branch's landings the loop reverted (verify.py: a "Lumina-Revert-Branch: BRANCH" commit on hot/dev). The branch
# keeps its change, so its fix lands with it: merge up to the commit before the revert, record the revert as merged
# without taking it (-s ours), then merge the rest of hot/dev. A revert already merged by hand is undone with git revert.
reverts() { git log --reverse --since=21.days --format=%H --grep="^Lumina-Revert-Branch: $BRANCH\$" hot/dev; }
kept() { [[ -n "$(git log -1 --format=%H --grep="^Lumina-Reapplies: $1" HEAD)" ]]; }
# A revert the loop took back itself (verify.py: "Lumina-Undoes: REVERT", the suites stayed red without the landing):
# hot/dev has the landing again, so there is nothing to keep over it.
undone() { [[ -n "$(git log -1 --format=%H --grep="^Lumina-Undoes: $1" hot/dev)" ]]; }
while IFS= read -r rv; do
  [[ -z $rv ]] && continue
  { kept "$rv" || undone "$rv"; } && continue
  orig="$(git log -1 --format=%B "$rv" | sed -n 's/^Lumina-Reverts: //p')"
  [[ -n $orig ]] && git merge-base --is-ancestor "$orig" HEAD || continue
  git merge-base --is-ancestor "$rv" HEAD && continue          # merged by hand already: the next loop
  if ! git merge -q --no-edit -m "Merge hot/dev up to the loop's revert ${rv:0:8} into $BRANCH" "$rv^" >"$LOG/merge.log" 2>&1; then
    files="$(git diff --name-only --diff-filter=U | head -5 | tr '\n' ' ')"; git merge --abort 2>/dev/null
    refuse "$BRANCH conflicts with hot/dev before the revert ${rv:0:8} in: ${files:-see $LOG/merge.log}; merge it yourself, then land again"
  fi
  git merge -q -s ours --no-edit -m "Keep ${orig:0:8} over the loop's revert ${rv:0:8} (it lands again with its fix)

Lumina-Reapplies: $rv" "$rv" >>"$LOG/merge.log" 2>&1 || refuse "could not record the revert ${rv:0:8} as merged ($LOG/merge.log)"
  say "kept ${orig:0:8} over the loop's revert ${rv:0:8}"
done < <(reverts)
if ! git merge-base --is-ancestor hot/dev HEAD; then
  if ! git merge -q --no-edit -m "Merge hot/dev into $BRANCH" hot/dev >"$LOG/merge.log" 2>&1; then
    files="$(git diff --name-only --diff-filter=U | head -5 | tr '\n' ' ')"
    git merge --abort 2>/dev/null
    refuse "$BRANCH conflicts with hot/dev ${base:0:8} in: ${files:-see $LOG/merge.log}; merge hot/dev yourself, then land again"
  fi
  say "merged hot/dev ${base:0:8} into $BRANCH"
fi
while IFS= read -r rv; do                                     # a revert merged by hand: undo it once
  [[ -z $rv ]] && continue
  { kept "$rv" || undone "$rv"; } && continue
  orig="$(git log -1 --format=%B "$rv" | sed -n 's/^Lumina-Reverts: //p')"
  [[ -n $orig ]] && git merge-base --is-ancestor "$orig" HEAD || continue
  if ! git revert --no-commit "$rv" >"$LOG/reapply.log" 2>&1; then
    git revert --abort 2>/dev/null; git reset -q --hard HEAD
    refuse "re-applying your reverted landing ${orig:0:8} (loop revert ${rv:0:8}) conflicts: git revert ${rv:0:8} by hand, fix, commit, land again"
  fi
  git commit -q --allow-empty -m "Re-apply ${orig:0:8} (reverted on hot/dev by the loop in ${rv:0:8}) with its fix

Lumina-Reapplies: $rv" && say "re-applied ${orig:0:8} (the loop had reverted it in ${rv:0:8})"
done < <(reverts)
sha="$(git rev-parse HEAD)"
git merge-base --is-ancestor HEAD hot/dev && refuse "nothing to land: hot/dev already has ${sha:0:8}"
changed=(); while IFS= read -r f; do changed+=("$f"); done < <(git diff --name-only "$base" HEAD)
say "${sha:0:8} · ${#changed[@]} files over hot/dev ${base:0:8}"

# Others waiting in line: land together through one gate (Scripts/land_batch.py; exit 10 = alone, go on here).
if [[ $DRY == 0 && $PUSH == 1 && -f Scripts/land_batch.py ]]; then
  python3 Scripts/land_batch.py --sha "$sha" --branch "$BRANCH" --by "$BY" --area "$AREA" --log "$LOG" --pid "${LUMINA_LAND_OUTER:-0}" --lanes "$LANES"
  brc=$?
  [[ $brc == 10 ]] || exit $brc
fi

gates=()
# 1. page bytes · 2. trust
guard page-bytes 180 python3 Scripts/page_bytes.py >"$LOG/page_bytes.log" 2>&1 \
  || refuse "page_bytes.py failed: $(grep -v '^ *$' "$LOG/page_bytes.log" | tail -1) ($LOG/page_bytes.log)"
gates+=("page-bytes ok")
guard trust 300 python3 Scripts/trust_check.py >"$LOG/trust_check.log" 2>&1 \
  || refuse "trust_check.py failed: $(grep -E 'FAIL|not listed|missing' "$LOG/trust_check.log" | head -1) ($LOG/trust_check.log)"
gates+=("trust ok")

# 3. the suites this change selects + every design fixture (the fast gate; verify.py runs every suite after landing)
[[ -f Scripts/web_suites.sh ]] || refuse "Scripts/web_suites.sh is missing on this branch (merge hot/dev once it has landed there)"
# What passed already at an earlier commit and nothing it reads changed since is not run again, nor a suite already red on
# hot/dev (it can refuse nothing); gate_fresh.py says which, and how many browsers the Mac has room for (2, 4 or 6).
jobs="$(python3 Scripts/gate_fresh.py jobs 2>/dev/null)"; [[ $jobs =~ ^[246]$ ]] || jobs=4
had="$(python3 Scripts/gate_fresh.py skip 2>"$LOG/gate_fresh.log")" || had=""
reused="$(sed -n 's/^gate: //p' "$LOG/gate_fresh.log" | head -1)"
# load: web_suites.sh itself drops to -j2 at a 1-min load of 20 or more (LUMINA_SUITES_LOAD_J2)
# Per lane: a Video landing runs the suites its files select (no Stills design fixtures) under the video suite lock and
# its own run name, so it never waits for a Stills gate's suites.
# The run name is per lane (land_lanes.py run-name: web-suites-land-stills / -video / -both / -none), never the bare
# web-suites-land of a pre-lanes land.sh that may be gating beside this one.
fix=(--fixtures) slane=""
[[ $LANES == video ]] && { fix=(); slane=video; }
sname="$(python3 "$LANES_PY" run-name $LANES 2>/dev/null)"; [[ $sname == web-suites-land-* ]] || sname=web-suites-land-both
echo "$sha" >"$LOG/sha"     # a gate stopped half way (its limit, a kill) still proved what it ran: gate_fresh.py picks it up
LUMINA_SUITES_LANE="$slane" LUMINA_WEB_SUITES_SKIP="speed ask-speed $had" LUMINA_WEB_SUITES_NAME=$sname bash Scripts/web_suites.sh ${fix[@]+"${fix[@]}"} --narrow --base "$base" -j "$jobs" >"$LOG/web_suites.log" 2>&1
wrc=$?
grep -q "guard exit 75" "$LOG/web_suites.log" && wrc=75
read -r npass nfail failed nongating newred < <(python3 - "$LOG/web_suites.log" "$KNOWN_RED" "$LOOP/baseline.json" <<'PY'
import json, os, re, sys
log, known, base = sys.argv[1], sys.argv[2].split(), sys.argv[3]
was = set((json.load(open(base)) if os.path.exists(base) else {}).get("failed", []))
p, f, fails, ng = 0, 0, [], []
for l in open(log, errors="replace"):
    m = re.match(r"(PASS|FAIL)\s+([A-Za-z0-9][\w.-]*)(?:\s|\Z)", l)
    if not m or m[2] == "web_suites:": continue      # the summary line, and a guard line (FAIL, a quoted name, reached its limit)
    if m[2] in known:
        ng.append(f"{m[2]}:{m[1]}"); continue
    if m[1] == "PASS": p += 1
    else: f += 1; fails.append(m[2])
new = [x for x in fails if x not in was]
print(p, f, ",".join(fails) or "-", ",".join(ng) or "-", ",".join(new) or "-")
PY
)
[[ $wrc == 75 ]] && refuse "web_suites.sh was refused (tests are off, or the slot stayed busy): $(tail -1 "$LOG/web_suites.log")" 75
python3 Scripts/gate_fresh.py record "$sha" "$LOG/web_suites.log" 2>/dev/null && rm -f "$LOG/sha"   # kept even when refused: the next try runs the rest
[[ $wrc == 124 ]] && refuse "web_suites.sh reached its limit ($LOG/web_suites.log)"
grep -q "no suite touched" "$LOG/web_suites.log" && { npass=0; nfail=0; }
(( npass + nfail == 0 )) && ! grep -q "no suite touched" "$LOG/web_suites.log" && refuse "web_suites.sh ran no suites (exit $wrc): $(tail -1 "$LOG/web_suites.log")"
basesha="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("sha","")[:8])' "$LOOP/baseline.json" 2>/dev/null)"
flaky=""
if [[ $newred != - ]]; then   # once more, alone: a suite red only under load is a flake, reported, not refused
  LUMINA_SUITES_LANE="$slane" LUMINA_WEB_SUITES_NAME=$sname bash Scripts/web_suites.sh --only "$newred" -j 2 >"$LOG/web_suites-again.log" 2>&1
  python3 Scripts/gate_fresh.py record "$sha" "$LOG/web_suites.log" "$LOG/web_suites-again.log" 2>/dev/null
  still=""
  for n in ${newred//,/ }; do
    if grep -Eq "^PASS +$n " "$LOG/web_suites-again.log"; then flaky+="${flaky:+, }$n"; else still+="${still:+,}$n"; fi
  done
  newred="${still:--}"
fi
[[ $newred != - ]] && refuse "web suites red that are green on hot/dev (baseline ${basesha:-none}): ${newred//,/, } ($LOG/web_suites.log)"
note=""; [[ $nfail -gt 0 ]]  && note=" ($nfail red on hot/dev too, baseline ${basesha:-none})"
[[ $nongating != - ]] && note="$note · not gating: ${nongating//,/, } (known red)"
[[ -n $flaky ]] && note="$note · flaky, green alone: $flaky"
gates+=("suites $npass/$nfail$note${reused:+ · $reused}")
flags=""; (( ${#changed[@]} )) && flags="$(python3 Scripts/ci_changes.py "${changed[@]}" 2>/dev/null)"
swift=0; grep -q '^swift=true' <<<"$flags" && swift=1
(( swift )) && gates+=("XCTest after landing (verify.py)")

gates+=("lanes ${LANES:-none}")
summary="$(IFS='·'; echo "${gates[*]}" | sed 's/·/ · /g')"
mins="$(( (SECONDS - t0) / 60 ))m$(( (SECONDS - t0) % 60 ))s"
if [[ $DRY == 1 ]]; then
  say "DRY RUN green: would fast-forward hot/dev ${base:0:8} → ${sha:0:8} · $summary · $mins"
  exit 0
fi

# 5. the last step, under the short ff lock (land_lanes.py ff): hot/dev unmoved → fast-forward; moved only in the
#    other lane's files → merged into this branch, then fast-forward (no new gate); moved in this lane → land again
ffargs=(ff --sha "$sha" --base "$base" --lanes "$LANES" --worktree "$ROOT" --branch "$BRANCH"); [[ $PUSH == 1 ]] && ffargs+=(--push)
ffout="$(LUMINA_HOT_DIR="$HOT" LUMINA_LOOP_DIR="$LOOP" python3 "$LANES_PY" "${ffargs[@]}" 2>"$LOG/ff.log")"; ffrc=$?
echo "$ffout" >>"$LOG/ff.log"
read -r ffsha ffbase pushed < <(python3 -c 'import json,sys; j=json.loads(sys.argv[1] or "{}"); m=j.get("merged") or {}; print(j.get("sha","-"), m.get("hot") or "-", j.get("pushed") or j.get("why","?"))' "$ffout" 2>/dev/null)
[[ $ffrc == 0 ]] || refuse "${pushed:-the last step failed ($LOG/ff.log)}"
if [[ $ffbase != - ]]; then
  summary="$summary · merged hot/dev ${ffbase:0:8} (the other lane moved; no new gate)"; base="$ffbase"
  changed=(); while IFS= read -r f; do changed+=("$f"); done < <(git diff --name-only "$base" "$ffsha")
fi
sha="$ffsha"
# The loop's own agents as hot/dev now has them (validator.py ensure: loop/bin + plists; inbox/agents-reloaded-* if any).
/usr/bin/python3 "$HOT/Scripts/validator.py" ensure land >/dev/null 2>&1 || true

python3 - "$LOOP/landings.jsonl" <<PY
import json, time
row = {"sha": "$sha", "base": "$base", "branch": "$BRANCH", "by": "$BY", "area": "$AREA", "worktree": "$ROOT",
       "at": time.strftime("%Y-%m-%dT%H:%M:%S"), "seconds": $((SECONDS - t0)), "files": ${#changed[@]},
       "suites": {"pass": $npass, "fail": $nfail, "failed": [x for x in "$failed".split(",") if x != "-"], "nongating": [x for x in "$nongating".split(",") if x != "-"]},
       "swift": bool($swift), "log": "$LOG", "lanes": "$LANES"}
open("$LOOP/landings.jsonl", "a").write(json.dumps(row) + "\n")
PY
# A one-line note for live-loop, at once (the validator's inbox/<sha8>.json follows when its run ends).
mkdir -p "$LOOP/inbox"
areas="$(sed -n 's/=true$//p' <<<"${flags:-}" | grep -v '^xctest' | tr '\n' ' ' | sed 's/ $//')"
python3 -c 'import json,sys,time; a=sys.argv; open(a[1],"w").write(json.dumps({"sha":a[2],"branch":a[3],"by":a[4],"area":a[5],"areas":a[6],"at":time.strftime("%Y-%m-%dT%H:%M:%S")})+"\n")' \
  "$LOOP/inbox/landed-${sha:0:8}.json" "$sha" "$BRANCH" "$BY" "$AREA" "$areas"
say "LANDED ${sha:0:8} ($BRANCH) on hot/dev · $summary · $pushed · $mins · verify + validator: ~/LuminaEvidence/loop/inbox/verify-${sha:0:8}.json, ${sha:0:8}.json"
