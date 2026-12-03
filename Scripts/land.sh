#!/usr/bin/env bash
# The landing gate onto hot/dev (the integration branch Lumina Dev hot-reloads). Run it from the branch's worktree.
#
#   bash Scripts/land.sh [BRANCH] [--by SESSION_ID] [--area AREA] [--dry-run] [--no-push]
#
#   1. refuses uncommitted or untracked files (the gates test exactly what lands), main, hot/dev itself
#   2. merges hot/dev into BRANCH (a conflict refuses, merge aborted)
#   3. gates, each through Scripts/test_guard.py: page_bytes.py · trust_check.py · web_suites.sh --all -j4 ·
#      the XCTest classes ci_changes.py picks when Swift changed
#      web suites gate on NEW reds only: a suite red on hot/dev's last landed tip (loop/baseline.json, rewritten by
#      every landing) does not refuse; ask-speed is known red: printed, never gating (KNOWN_RED; drop it once fixed)
#   4. all green: git -C <hot> merge --ff-only, push hot/dev:refs/heads/hot/dev, a row in loop/landings.jsonl
#      (the validator reads who landed a sha from it; launchd starts the validator on the new hot/dev), and
#      loop/inbox/landed-<sha8>.json (one line: sha, branch, by, area, areas) for live-loop's per-landing pass
#   Otherwise one line: "land: REFUSED <why>", exit 1 (75 when tests are switched off or another landing runs).
#
# --by / --area (ask-line canvas dock-dnd bursts-faces pro-basics speed native) are remembered per branch, so a
# red validator result and a regression issue go back to the right worker. --dry-run runs 1–3 and stops before
# the fast-forward. Logs: ~/LuminaEvidence/loop/land/<stamp>-<branch>/. LUMINA_LOOP_DIR moves the loop folder.
set -uo pipefail
# Runs from a frozen copy: the merge of hot/dev below may rewrite Scripts/land.sh under a running bash.
if [[ -z ${LUMINA_LAND_FROZEN:-} ]]; then
  frozen="$(mktemp -t lumina-land)"; cp "$0" "$frozen"
  LUMINA_LAND_FROZEN="$frozen" LUMINA_LAND_HERE="$(cd "$(dirname "$0")" && pwd)" exec bash "$frozen" "$@"
fi
KNOWN_RED=" ask-speed "
HOT="${LUMINA_HOT_DIR:-$HOME/Library/Caches/com.lumina.dev/hot}"
LOOP="${LUMINA_LOOP_DIR:-$HOME/LuminaEvidence/loop}"
OFF="${LUMINA_GUARD_DIR:-$HOME/LuminaEvidence}/.tests-off"
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || { echo "land: REFUSED not in a git checkout" >&2; exit 1; }
cd "$ROOT"
HERE="${LUMINA_LAND_HERE:-$(cd "$(dirname "$0")" && pwd)}"

BRANCH="" BY="" AREA="" DRY=0 PUSH=1 INNER=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --by) BY="$2"; shift ;;
    --area) AREA="$2"; shift ;;
    --dry-run) DRY=1 ;;
    --no-push) PUSH=0 ;;
    --inner) INNER=1 ;;
    -h|--help) sed -n '2,19p' "$0"; exit 0 ;;
    -*) echo "land: unknown option $1" >&2; exit 2 ;;
    *) BRANCH="$1" ;;
  esac
  shift
done
refuse() { echo "land: REFUSED  $1" >&2; exit "${2:-1}"; }
# Wait in line (bounded, LUMINA_LAND_WAIT s, default 30 min) while a guarded run of this name is alive. Never a re-run.
wait_slot() {
  python3 - "${LUMINA_GUARD_DIR:-$HOME/LuminaEvidence}/.runs" "$1" "${LUMINA_LAND_WAIT:-1800}" <<'PY'
import glob, json, os, sys, time
runs, name, wait = sys.argv[1], sys.argv[2], float(sys.argv[3])
def busy():
    for f in glob.glob(os.path.join(runs, "*.json")):
        try:
            r = json.load(open(f)); os.kill(r["guard"], 0)
            if r["name"] == name: return r
        except Exception: pass
t0, said = time.time(), False
while (r := busy()):
    if not said: print(f"land: waiting in line for the {name} run from {r['cwd']} (since {r['started']})", flush=True); said = True
    if time.time() - t0 > wait: sys.exit(1)
    time.sleep(5)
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
  extra=(); [[ $DRY == 1 ]] && extra+=(--dry-run); [[ $PUSH == 0 ]] && extra+=(--no-push)
  [[ -n $BY ]] && extra+=(--by "$BY"); [[ -n $AREA ]] && extra+=(--area "$AREA")
  wait_slot land || refuse "another landing kept the slot past ${LUMINA_LAND_WAIT:-1800} s" 75
  python3 "$HERE/test_guard.py" run --quiet --name land --limit 3600 -- bash "$LUMINA_LAND_FROZEN" --inner "$BRANCH" ${extra[@]+"${extra[@]}"}
  rc=$?
  [[ $rc == 75 ]] && refuse "another landing is running (only one at a time; python3 Scripts/test_guard.py status shows it)" 75
  [[ $rc == 124 ]] && refuse "the landing reached its 60 min limit and was stopped" 1
  exit "$rc"
fi

# ——— inner (inside the guarded run)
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
if ! git merge-base --is-ancestor hot/dev HEAD; then
  if ! git merge -q --no-edit -m "Merge hot/dev into $BRANCH" hot/dev >"$LOG/merge.log" 2>&1; then
    files="$(git diff --name-only --diff-filter=U | head -5 | tr '\n' ' ')"
    git merge --abort 2>/dev/null
    refuse "$BRANCH conflicts with hot/dev ${base:0:8} in: ${files:-see $LOG/merge.log}; merge hot/dev yourself, then land again"
  fi
  say "merged hot/dev ${base:0:8} into $BRANCH"
fi
sha="$(git rev-parse HEAD)"
git merge-base --is-ancestor HEAD hot/dev && refuse "nothing to land: hot/dev already has ${sha:0:8}"
changed=(); while IFS= read -r f; do changed+=("$f"); done < <(git diff --name-only "$base" HEAD)
say "${sha:0:8} · ${#changed[@]} files over hot/dev ${base:0:8}"

gates=()
# 1. page bytes · 2. trust
guard page-bytes 180 python3 Scripts/page_bytes.py >"$LOG/page_bytes.log" 2>&1 \
  || refuse "page_bytes.py failed: $(grep -v '^ *$' "$LOG/page_bytes.log" | tail -1) ($LOG/page_bytes.log)"
gates+=("page-bytes ok")
guard trust 300 python3 Scripts/trust_check.py >"$LOG/trust_check.log" 2>&1 \
  || refuse "trust_check.py failed: $(grep -E 'FAIL|not listed|missing' "$LOG/trust_check.log" | head -1) ($LOG/trust_check.log)"
gates+=("trust ok")

# 3. every web suite (web_suites.sh guards itself as "web-suites")
[[ -f Scripts/web_suites.sh ]] || refuse "Scripts/web_suites.sh is missing on this branch (merge hot/dev once it has landed there)"
# One web-suites run at a time on this Mac (its guard name is fixed): wait in line, then run once.
wait_slot web-suites || refuse "another web-suites run kept the slot past ${LUMINA_LAND_WAIT:-1800} s; land again when it ends" 75
bash Scripts/web_suites.sh --all -j4 >"$LOG/web_suites.log" 2>&1
wrc=$?
grep -q "guard exit 75" "$LOG/web_suites.log" && wrc=75
read -r npass nfail failed nongating newred < <(python3 - "$LOG/web_suites.log" "$KNOWN_RED" "$LOOP/baseline.json" <<'PY'
import json, os, re, sys
log, known, base = sys.argv[1], sys.argv[2].split(), sys.argv[3]
was = set((json.load(open(base)) if os.path.exists(base) else {}).get("failed", []))
p, f, fails, ng = 0, 0, [], []
for l in open(log, errors="replace"):
    m = re.match(r"(PASS|FAIL)\s+(\S+)", l)
    if not m or m[2] == "web_suites:": continue      # the summary line
    if m[2] in known:
        ng.append(f"{m[2]}:{m[1]}"); continue
    if m[1] == "PASS": p += 1
    else: f += 1; fails.append(m[2])
new = [x for x in fails if x not in was]
print(p, f, ",".join(fails) or "-", ",".join(ng) or "-", ",".join(new) or "-")
PY
)
[[ $wrc == 75 ]] && refuse "web_suites.sh was refused (another web-suites run is going, or tests are off): $(tail -1 "$LOG/web_suites.log")" 75
[[ $wrc == 124 ]] && refuse "web_suites.sh reached its limit ($LOG/web_suites.log)"
(( npass + nfail == 0 )) && refuse "web_suites.sh ran no suites (exit $wrc): $(tail -1 "$LOG/web_suites.log")"
basesha="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("sha","")[:8])' "$LOOP/baseline.json" 2>/dev/null)"
[[ $newred != - ]] && refuse "web suites red that are green on hot/dev (baseline ${basesha:-none}): ${newred//,/, } ($LOG/web_suites.log)"
note=""; [[ $nfail -gt 0 ]] && note=" ($nfail red on hot/dev too, baseline ${basesha:-none})"
[[ $nongating != - ]] && note="$note · not gating: ${nongating//,/, } (known red)"
gates+=("suites $npass/$nfail$note")

# 4. the XCTest classes CI would pick, when Swift changed
swift=0; xct=""
if (( ${#changed[@]} )); then
  flags="$(python3 Scripts/ci_changes.py "${changed[@]}" 2>/dev/null)"
  grep -q '^swift=true' <<<"$flags" && swift=1
  xct="$(sed -n 's/^xctest=//p' <<<"$flags")"
fi
if [[ $swift == 1 ]]; then
  ncls="$(grep -o -- '-only-testing:' <<<"$xct" | wc -l | tr -d ' ')"
  # shellcheck disable=SC2086
  guard xctest 2400 xcodebuild -project Lumina.xcodeproj -scheme Lumina -configuration Debug -derivedDataPath DD \
    -destination 'platform=macOS,arch=arm64' ${xct:--only-testing:LuminaLogicTests} COMPILER_INDEX_STORE_ENABLE=NO test \
    >"$LOG/xctest.log" 2>&1 || refuse "XCTest failed ($ncls classes): $(grep -E "error:|failed \(|Failing tests" "$LOG/xctest.log" | head -1 | cut -c1-160) ($LOG/xctest.log)"
  gates+=("xctest $ncls classes ok")
else
  gates+=("no Swift")
fi

summary="$(IFS='·'; echo "${gates[*]}" | sed 's/·/ · /g')"
mins="$(( (SECONDS - t0) / 60 ))m$(( (SECONDS - t0) % 60 ))s"
if [[ $DRY == 1 ]]; then
  say "DRY RUN green: would fast-forward hot/dev ${base:0:8} → ${sha:0:8} · $summary · $mins"
  exit 0
fi

# 5. fast-forward hot/dev (only if it did not move while the gates ran) and push
[[ "$(git -C "$HOT" branch --show-current)" == hot/dev ]] || refuse "the hot checkout ($HOT) is not on hot/dev"
[[ -z "$(git -C "$HOT" status --porcelain --untracked-files=no)" ]] || refuse "the hot checkout has uncommitted changes; not touching it"
now="$(git rev-parse hot/dev)"
[[ $now == "$base" ]] || git merge-base --is-ancestor "$now" "$sha" || refuse "hot/dev moved to ${now:0:8} while the gates ran; land again (it merges the new hot/dev)"
git -C "$HOT" merge -q --ff-only "$sha" >"$LOG/ff.log" 2>&1 || refuse "fast-forward failed: $(tail -1 "$LOG/ff.log")"
pushed="pushed"
if [[ $PUSH == 1 ]]; then
  git -C "$HOT" push -q origin hot/dev:refs/heads/hot/dev >"$LOG/push.log" 2>&1 || pushed="NOT pushed ($(tail -1 "$LOG/push.log"))"
else pushed="not pushed (--no-push)"; fi

python3 - "$LOOP/landings.jsonl" <<PY
import json, time
row = {"sha": "$sha", "base": "$base", "branch": "$BRANCH", "by": "$BY", "area": "$AREA", "worktree": "$ROOT",
       "at": time.strftime("%Y-%m-%dT%H:%M:%S"), "seconds": $((SECONDS - t0)), "files": ${#changed[@]},
       "suites": {"pass": $npass, "fail": $nfail, "failed": [x for x in "$failed".split(",") if x != "-"], "nongating": [x for x in "$nongating".split(",") if x != "-"]},
       "swift": bool($swift), "log": "$LOG"}
open("$LOOP/landings.jsonl", "a").write(json.dumps(row) + "\n")
PY
python3 - "$LOOP/baseline.json" "$sha" "$failed" <<'PY'
import json, sys, time
path, sha, failed = sys.argv[1:4]
json.dump({"sha": sha, "at": time.strftime("%Y-%m-%dT%H:%M:%S"), "failed": [x for x in failed.split(",") if x != "-"]}, open(path, "w"), indent=1)
PY
# A one-line note for live-loop, at once (the validator's inbox/<sha8>.json follows when its run ends).
mkdir -p "$LOOP/inbox"
areas="$(sed -n 's/=true$//p' <<<"${flags:-}" | grep -v '^xctest' | tr '\n' ' ' | sed 's/ $//')"
python3 -c 'import json,sys,time; a=sys.argv; open(a[1],"w").write(json.dumps({"sha":a[2],"branch":a[3],"by":a[4],"area":a[5],"areas":a[6],"at":time.strftime("%Y-%m-%dT%H:%M:%S")})+"\n")' \
  "$LOOP/inbox/landed-${sha:0:8}.json" "$sha" "$BRANCH" "$BY" "$AREA" "$areas"
say "LANDED ${sha:0:8} ($BRANCH) on hot/dev · $summary · $pushed · $mins · validator: ~/LuminaEvidence/loop/inbox/${sha:0:8}.json when it ends"
