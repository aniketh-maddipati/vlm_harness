#!/usr/bin/env bash
# The headless page checks a change touches, in parallel. Iterate with it, land with --all.
#
#   bash Scripts/web_suites.sh                 suites the change touches: git diff --name-only <base>... + uncommitted + new files
#   bash Scripts/web_suites.sh FILE…           suites these files touch
#   bash Scripts/web_suites.sh --all           every suite (landing)
#   bash Scripts/web_suites.sh --only a,b      just these suites (names as --list prints them)
#   bash Scripts/web_suites.sh --fixtures      add every design fixture (lumina-cull/*.test.mjs) to the pick (land.sh's fast gate)
#   bash Scripts/web_suites.sh --narrow        (land.sh's gate) a Skim page change selects every skim unit + fixture, the
#                                              smoke page suite, and only the skim page suites whose file names a
#                                              data-lumina hook or camelCase name the diff's lines touch; a Stills page
#                                              change (Sets v12, Edit v23) the core checks (STILLS_CORE) and the page
#                                              suites that name what changed (Scripts/changed_names.py); a pick with
#                                              no page suite runs without the Mac's suite lock (a few seconds of node).
#                                              verify.py's --all after the landing still runs every suite.
#   options: -j N (headless suites at once, default 4) · --base REF (default hot/dev, else origin/main)
#            --list (every suite and its kind) · --dry-run (what would run) · --limit S (whole run, default 1800)
#            --remote solari: the same selection in Solari cloud sandboxes, -j at a time in each (Tools/solari/README.md;
#            SOLARI_N sandboxes, default 1: the Free plan's cap). Linux, so the Mac-only key and timing cases differ.
#
# Kinds: fixture (design/handoff/lumina-cull/*.test.mjs, node), unit (Tests/web/*.test.mjs, node --test),
# page (Tests/web/*.mjs: the page in headless Chromium). Every kind runs N at a time; the timing-sensitive
# suites (ALONE below: ask-speed) run alone, after the rest. Not here: skim-live (a public site), the
# python engines (webkit.py, skim-engine.py) and probe.sh.
# The whole run is one guarded run (Scripts/test_guard.py, name web-suites, or LUMINA_WEB_SUITES_NAME: land.sh's fast
# gate runs as web-suites-land, so it never queues behind the validator's --all): one at a time per name, bounded, cleaned
# up, refused while ~/LuminaEvidence/.tests-off exists. Logs: ~/LuminaEvidence/web-suites/<stamp>/<suite>.log.
# Per suite: PASS / FAIL, seconds, and its ok / FAIL line counts. Exit 0 only when every suite passed.
set -uo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"

ALONE=" ask-speed "
# Not suites: helpers the suites import, a public-site check, card makers.
NOT_SUITES=" lib ask-lib import-lib mini-xml skim-export skim-layout make-shoot webkit-server skim-live catalogue-shots canvas-elements-reel "

JOBS=4 BASE="" ALL=0 DRY=0 LIST=0 LIMIT=1800 ONLY="" FIX=0 FILES=() REMOTE="" NARROW=0
GNAME="${LUMINA_WEB_SUITES_NAME:-web-suites}"
while [[ $# -gt 0 ]]; do
  case "$1" in
    -j) JOBS="$2"; shift ;;
    -j*) JOBS="${1#-j}" ;;
    --base) BASE="$2"; shift ;;
    --all) ALL=1 ;;
    --only) ONLY="$2"; shift ;;
    --fixtures) FIX=1 ;;
    --narrow) NARROW=1 ;;
    --dry-run) DRY=1 ;;
    --list) LIST=1 ;;
    --limit) LIMIT="$2"; shift ;;
    --remote) REMOTE="$2"; shift ;;
    --one) shift; exec_one=1; break ;;
    -h|--help) sed -n '2,22p' "$0"; exit 0 ;;
    -*) echo "web_suites: unknown option $1" >&2; exit 2 ;;
    *) FILES+=("$1") ;;
  esac
  shift
done

NODE_GLOBAL="$(npm root -g 2>/dev/null)"

# ——— one suite (called by xargs inside the guarded run): name kind log
if [[ ${exec_one:-0} == 1 ]]; then
  name="$1" kind="$2" log="$3" t0=$SECONDS rc=0
  case "$kind" in
    fixture) fd=design/handoff/lumina-cull; [[ -f design/handoff/lumina-skim/$name.mjs ]] && fd=design/handoff/lumina-skim
             ( cd "$fd" && node "$name.mjs" ) >"$log" 2>&1; rc=$?
             [[ $rc == 0 ]] && grep -q '^FAIL' "$log" && rc=1 ;;
    unit)    node --test "Tests/web/$name.mjs" >"$log" 2>&1; rc=$? ;;
    page)    NODE_PATH="$NODE_GLOBAL" node "Tests/web/$name.mjs" >"$log" 2>&1; rc=$? ;;
  esac
  nok=$(grep -c '^ok ' "$log"); nf=$(grep -c '^FAIL ' "$log")
  if [[ $kind == unit ]]; then nok=$(awk '/^(# |ℹ )pass /{print $NF}' "$log" | tail -1); nf=$(awk '/^(# |ℹ )fail /{print $NF}' "$log" | tail -1); fi
  printf '%-5s %-28s %4ss  ok %-4s FAIL %-3s %s\n' "$([[ $rc == 0 ]] && echo PASS || echo FAIL)" "$name" "$((SECONDS - t0))" "$nok" "$nf" "$([[ $rc == 0 ]] || echo "exit $rc · $log")"
  exit 0
fi

# ——— every suite and its kind
SUITES=()   # "name kind"
for f in design/handoff/lumina-cull/*.test.mjs; do SUITES+=("$(basename "$f" .mjs) fixture"); done
for f in design/handoff/lumina-skim/*.test.mjs; do SUITES+=("$(basename "$f" .mjs) fixture"); done   # the cut statement's page twin
for f in Tests/web/*.mjs; do
  n="$(basename "$f" .mjs)"
  [[ $NOT_SUITES == *" $n "* ]] && continue
  if [[ $n == *.test ]]; then SUITES+=("$n unit"); else SUITES+=("$n page"); fi
done
names_where() { local s; for s in "${SUITES[@]}"; do [[ ${s% *} =~ $1 ]] && echo "${s% *}"; done; }
kind_of() { local s; for s in "${SUITES[@]}"; do [[ ${s% *} == "$1" ]] && { echo "${s#* }"; return; }; done; }

if [[ $LIST == 1 ]]; then for s in "${SUITES[@]}"; do echo "$s"; done; exit 0; fi

# ——— which suites a file touches (the map). Groups:
STILLS_RE='^(ask-[a-z-]+|canvas-ops|sort-unfurl|sort-keep-dock|sort-edit-loop|sort-pro|series-eyes|signals-release|faces-pick|group-stable|edit-[a-z]+|grid-zoom|ingest-[a-z]+|inputs|parity|phone-airdrop|phone-tether|plumbing-harness|selftest|sources|stills-[a-z]+|tethers|time-rail)$'
SKIM_RE='^skim-'
SKIM_SMOKE="skim-playback-browser"   # --narrow keeps it on every Skim page change: the page opens, reads clips, plays
STILLS_CORE="selftest stills-preview plumbing-harness"   # --narrow keeps these on every Stills page change: it draws and works, reads and saves
ASK_RE='^(ask-[a-z-]+|canvas-ops|skim-ask.*|lumina-ask.*\.test)$'
CANVAS_RE='^(canvas-elements|sort-unfurl|sort-keep-dock|sort-edit-loop|bands|series-eyes|signals-release|faces-pick|group-stable|canvas-ops|canvas-jobs|compound-view|canvas-dnd|ask-canvas|ask-views|ask-line|ask-live|ask-bar|ask-plan|grid-zoom|grid-justify|stills-reversible|stills-preview|time-rail|inputs|selftest|stack-spring|chrome-hide|removed-dock|burst-compare)$'
EDIT_RE='^(edit-[a-z]+|sort-edit-loop|ask-edit|selftest|plumbing-harness|stills-preview|parity|skim-grade-browser|skim-grade-sort)$'   # skim-grade-browser / -sort: Skim's grade slider is Edit v23's markup, byte for byte, in the Viewer and in Sort
PLUMB_RE='^(plumbing-harness|series-eyes|signals-release|faces-pick|group-stable|sources|tethers|phone-airdrop|phone-tether|ingest-[a-z]+|parity|selftest|grid-zoom|inputs|stills-reversible|edit-[a-z]+)$'
touches() {
  local f="$1" b; b="$(basename "$f")"
  case "$f" in
    */lumina-canvas.js)                 names_where "$CANVAS_RE" ;;
    */lumina-motion.js)                 names_where "$CANVAS_RE"; echo skim-grade-browser; echo skim-grade-sort; echo skim-interrupt; echo skim-reduced-motion ;;   # Skim loads it too (docs/motion/MOTION.md)
    */lumina-ask.js)                    names_where "$ASK_RE" ;;
    */lumina-import.js|*/lumina-files.js) names_where '^(import-[a-z]+|sort-pinch|nav-home)$' ;;
    */"Lumina Sets v12.dc.html")        names_where "$STILLS_RE" ;;
    */"Lumina Edit v23.dc.html")        names_where "$EDIT_RE"; echo slider-cal.test ;;
    */lumina-core-v4.js|*/lumina-v4-data.js|*/lumina-measure.js) names_where "$STILLS_RE"; echo lumina-core-v4.test ;;
    */support.js)                       names_where "$STILLS_RE"; names_where "$SKIM_RE" ;;
    */lumina-selftest.js)               echo selftest ;;
    */plumbing.js)                      names_where "$PLUMB_RE" ;;
    */lumina-cut.js|*/lumina-cut.cases.json|*/lumina-cut.test.mjs|Lumina/Sets/Video/CutStatement.swift) echo lumina-cut.test ;;
    design/handoff/lumina-skim/*|*/"Lumina Skim v3.dc.html"|*/lumina-video-*.js) names_where "$SKIM_RE"; echo slider-cal.test; echo stills-preview ;;   # the Stills preview builds skim.html beside its index.html (2026-12-07: a Skim change turned it red unseen)
    Scripts/slider_calibration.py|Tools/videoeval/sliders/calibration.json) echo slider-cal.test ;;
    design/handoff/lumina-ingest/*|*/lumina-ingest-*.js|*/"Lumina Ingest v1.html") names_where '^ingest-' ;;
    design/handoff/lumina-cull/*.test.mjs) echo "${b%.mjs}" ;;
    Lumina/Sets/SetsTourRunner.swift)   echo stills-tour ;;
    design/handoff/vendor/*)            names_where "$STILLS_RE"; names_where "$SKIM_RE" ;;
    Tests/web/*.mjs)
      local n="${b%.mjs}"
      if [[ $NOT_SUITES == *" $n "* ]]; then   # a helper: every suite that imports it
        grep -l -E "from ['\"]\\./$b['\"]|import\\(['\"]\\./$b['\"]" Tests/web/*.mjs 2>/dev/null | xargs -n1 basename 2>/dev/null | sed 's/\.mjs$//' \
          | while read -r m; do [[ $NOT_SUITES == *" $m "* ]] || echo "$m"; done
      else echo "$n"; fi ;;
    Tests/web/fixtures/*)               names_where "$STILLS_RE" ;;
    Scripts/build-stills-preview.sh|Scripts/build-skim-preview.py) echo stills-preview ;;
    Scripts/page_files.sh)              echo stills-preview; echo plumbing-harness ;;
    Lumina/Sets/SetsAskRunner.swift)    echo ask-runner ;;
  esac
}

SEL=()
if [[ -n $ONLY ]]; then
  IFS=',' read -r -a SEL <<<"$ONLY"
elif [[ $ALL == 1 ]]; then
  for s in "${SUITES[@]}"; do SEL+=("${s% *}"); done
else
  if [[ ${#FILES[@]} == 0 ]]; then
    if [[ -z $BASE ]]; then git rev-parse -q --verify hot/dev >/dev/null && BASE=hot/dev || BASE=origin/main; fi
    while IFS= read -r f; do [[ -n $f ]] && FILES+=("$f"); done < <(
      { git diff --name-only "$BASE"...HEAD; git diff --name-only HEAD; git ls-files --others --exclude-standard; } | sort -u)
  fi
  while IFS= read -r n; do [[ -n $n ]] && SEL+=("$n"); done < <(for f in "${FILES[@]}"; do touches "$f"; done | sort -u)
  # --narrow: a Skim page change gates on what its lines name (verify.py runs the rest after the push).
  if [[ $NARROW == 1 && ${#SEL[@]} -gt 0 ]]; then
    skimf=(); for f in "${FILES[@]}"; do case "$f" in design/handoff/lumina-skim/*|*/"Lumina Skim v3.dc.html"|*/lumina-video-*.js) skimf+=("$f") ;; esac; done
    if (( ${#skimf[@]} )); then
      toks="$(git diff -U0 "${BASE:-hot/dev}"...HEAD -- "${skimf[@]}" 2>/dev/null | grep -E '^[+-]' | grep -vE '^(\+\+\+|---) ' \
        | grep -oE 'data-lumina="[a-z0-9-]+"|\b[a-z][a-z0-9]*[A-Z][A-Za-z0-9]*\b' | sed 's/data-lumina="\(.*\)"/\1/' | sort -u)"
      keep=() left=()
      for n in "${SEL[@]}"; do
        if [[ $n =~ ^skim- && $(kind_of "$n") == page && " $SKIM_SMOKE " != *" $n "* ]]; then
          hit=""; [[ -n $toks ]] && hit="$(grep -owF -m1 -f <(printf '%s\n' "$toks") "Tests/web/$n.mjs" 2>/dev/null | head -1)"
          if [[ -n $hit ]]; then keep+=("$n"); else left+=("$n"); fi
        else keep+=("$n"); fi
      done
      for n in $SKIM_SMOKE; do [[ " ${keep[*]-} " == *" $n "* ]] || keep+=("$n"); done
      (( ${#left[@]} )) && echo "web_suites: --narrow: ${#left[@]} skim page suites name nothing the diff touches, left to verify.py: ${left[*]}"
      SEL=(${keep[@]+"${keep[@]}"})
    fi
  fi
  # --narrow: a Stills page change (its two HTML pages) gates on the core checks and the page suites that name what it
  # changed, any page suite outside skim-*, mapped above or not. What the change's other files select stays. No name
  # that tells the suites apart, or the helper failing: the map's whole pick, as before.
  if [[ $NARROW == 1 && ${#SEL[@]} -gt 0 ]]; then
    stillf=() restf=()
    for f in "${FILES[@]}"; do case "$f" in */"Lumina Sets v12.dc.html"|*/"Lumina Edit v23.dc.html") stillf+=("$f") ;; *) restf+=("$f") ;; esac; done
    if (( ${#stillf[@]} )); then
      cand=(); for s in "${SUITES[@]}"; do [[ ${s#* } == page && ! ${s% *} =~ ^skim- ]] && cand+=("${s% *}"); done
      why="$(mktemp -t changed-names)"
      if hits="$(python3 Scripts/changed_names.py "${BASE:-hot/dev}" "${stillf[@]}" -- "${cand[@]}" 2>"$why")"; then
        keep=() left=0
        while IFS= read -r n; do [[ -n $n ]] && keep+=("$n"); done < <(
          { for f in ${restf[@]+"${restf[@]}"}; do touches "$f"; done; printf '%s\n' $STILLS_CORE $hits
            for n in "${SEL[@]}"; do [[ $n =~ ^skim- || $(kind_of "$n") != page ]] && echo "$n"; done; } | sort -u)
        for n in "${SEL[@]}"; do [[ " ${keep[*]} " == *" $n "* ]] || left=$((left + 1)); done
        echo "web_suites: --narrow: Stills core ($STILLS_CORE) + named by the change: $(tr '\n' ' ' <"$why")· $left left to verify.py"
        SEL=("${keep[@]}")
      else
        echo "web_suites: --narrow: the Stills change names nothing that tells the suites apart: the whole pick"
      fi
      rm -f "$why"
    fi
  fi
  [[ $FIX == 1 ]] && while IFS= read -r n; do [[ " ${SEL[*]-} " == *" $n "* ]] || SEL+=("$n"); done < <(for s in "${SUITES[@]}"; do [[ ${s#* } == fixture ]] && echo "${s% *}"; done)
  echo "web_suites: ${#FILES[@]} changed files${BASE:+ vs $BASE} → ${#SEL[@]} suites"
fi
# LUMINA_WEB_SUITES_SKIP="a b": left out of a selection (not of --only), said once. The land gate leaves out the
# long measuring suites (speed, ask-speed); verify.py's --all after the landing still runs them.
if [[ -n ${LUMINA_WEB_SUITES_SKIP:-} && -z $ONLY ]]; then
  keep=() left=()
  for n in ${SEL[@]+"${SEL[@]}"}; do if [[ " $LUMINA_WEB_SUITES_SKIP " == *" $n "* ]]; then left+=("$n"); else keep+=("$n"); fi; done
  (( ${#left[@]} )) && echo "web_suites: not in this gate (verify.py runs them after landing): ${left[*]}"
  SEL=(${keep[@]+"${keep[@]}"})
fi
[[ ${#SEL[@]} == 0 ]] && { echo "web_suites: no suite touched (--all runs every one)"; exit 0; }

PAR=() SER=()
for n in "${SEL[@]}"; do
  k="$(kind_of "$n")"; [[ -z $k ]] && { echo "web_suites: no suite $n (--list)" >&2; exit 2; }
  if [[ $ALONE == *" $n "* ]]; then SER+=("$n $k"); else PAR+=("$n $k"); fi
done
if [[ $DRY == 1 ]]; then
  echo "parallel (-j$JOBS): $(for s in ${PAR[@]+"${PAR[@]}"}; do printf '%s ' "${s% *}"; done; [[ ${#PAR[@]} -gt 0 ]] && printf '\n' || true)"
  echo "alone, after: $(for s in ${SER[@]+"${SER[@]}"}; do printf '%s ' "${s% *}"; done)"
  exit 0
fi

if [[ -n $REMOTE ]]; then
  [[ $REMOTE == solari ]] || { echo "web_suites: --remote solari is the only remote" >&2; exit 2; }
  exec bash Tools/solari/run.sh --n "${SOLARI_N:-1}" --jobs "$JOBS" "${SEL[@]}"
fi

OFF="${LUMINA_GUARD_DIR:-$HOME/LuminaEvidence}/.tests-off"
if [[ -e $OFF ]]; then
  echo "REFUSED  tests are switched off on this Mac ($OFF). Wanted to run: bash Scripts/web_suites.sh ${ONLY:+--only $ONLY} (${#SEL[@]} suites)" >&2
  exit 75
fi

# One web-suites run on this Mac at a time (the guard's name is fixed): a second one waits in line for it
# (LUMINA_WEB_SUITES_WAIT, default 30 min) instead of being refused. Then, with memory short (under 25 % free,
# memory_pressure), at most 2 headless browsers at once.
python3 - "${LUMINA_GUARD_DIR:-$HOME/LuminaEvidence}/.runs" "${LUMINA_WEB_SUITES_WAIT:-1800}" "$GNAME" <<'PY' || { echo "REFUSED  another web-suites run kept the slot past ${LUMINA_WEB_SUITES_WAIT:-1800} s" >&2; exit 75; }
import glob, json, os, sys, time
runs, wait, name = sys.argv[1], float(sys.argv[2]), sys.argv[3]
def busy():
    for f in glob.glob(os.path.join(runs, "*.json")):
        try:
            r = json.load(open(f)); os.kill(r["guard"], 0)
            if r["name"] == name: return r
        except Exception: pass
t0, said = time.time(), False
while True:
    r = busy()
    if not r: break
    if not said: print(f"web_suites: waiting in line for the run from {r['cwd']} (since {r['started']})", flush=True); said = True
    if time.time() - t0 > wait: sys.exit(1)
    time.sleep(5)
PY
free="$(memory_pressure -Q 2>/dev/null | sed -n 's/.*free percentage: \([0-9]*\)%.*/\1/p')"
if [[ -n $free && $free -lt 25 && $JOBS -gt 2 ]]; then
  echo "web_suites: memory ${free}% free, -j$JOBS → -j2"; JOBS=2
fi
load1="$(sysctl -n vm.loadavg 2>/dev/null | awk '{print int($2)}')"   # 1-min load: 20 or more, two browsers at once
if [[ -n $load1 && $load1 -ge ${LUMINA_SUITES_LOAD_J2:-20} && $JOBS -gt 2 ]]; then
  echo "web_suites: load ${load1}, -j$JOBS → -j2"; JOBS=2
fi

LOGS="$HOME/LuminaEvidence/web-suites/$(date +%Y%m%d-%H%M%S)-$$"
mkdir -p "$LOGS"
# The run itself, inside the guard: the parallel ones N at a time, then the alone ones one by one.
INNER="$LOGS/run.sh"
{
  echo 'cd '"$(printf %q "$ROOT")"
  if [[ ${#PAR[@]} -gt 0 ]]; then
    echo -n "printf '%s\\n'"; for s in "${PAR[@]}"; do printf ' %q' "$s"; done
    printf ' | xargs -P %d -L1 bash -c %q _ | tee -a %q\n' "$JOBS" \
      'exec bash Scripts/web_suites.sh --one "$1" "$2" '"$(printf %q "$LOGS")"'/"$1".log' "$LOGS/results.txt"
  fi
  for s in ${SER[@]+"${SER[@]}"}; do
    printf 'bash Scripts/web_suites.sh --one %q %q %q | tee -a %q\n' "${s% *}" "${s#* }" "$LOGS/${s% *}.log" "$LOGS/results.txt"
  done
} >"$INNER"
echo $(( ${#PAR[@]} + ${#SER[@]} )) >"$LOGS/total"     # for a look from outside (validator.py heartbeat): n / total

echo "web_suites: ${#PAR[@]} at -j$JOBS${SER[0]:+, then ${#SER[@]} alone} · logs $LOGS"
t0=$SECONDS
npage=0
for s in ${PAR[@]+"${PAR[@]}"}; do [[ ${s#* } == page ]] && npage=$((npage + 1)); done
for s in ${SER[@]+"${SER[@]}"}; do [[ ${s#* } == page ]] && npage=$((npage + 1)); done
lockless=""; [[ $NARROW == 1 && $npage == 0 ]] && { lockless=1; echo "web_suites: --narrow: no page suite, so no suite lock (node only)"; }
LUMINA_SUITES_HELD="${LUMINA_SUITES_HELD:-${lockless:+narrow-node-only}}" python3 Scripts/test_guard.py run --quiet --suites --name "$GNAME" --limit "$LIMIT" -- bash "$INNER"
grc=$?
took=$((SECONDS - t0))
np=$(grep -c '^PASS' "$LOGS/results.txt" 2>/dev/null); nf=$(grep -c '^FAIL' "$LOGS/results.txt" 2>/dev/null)
nmiss=$(( ${#SEL[@]} - np - nf ))
if [[ $grc == 0 && $nf == 0 && $nmiss == 0 ]]; then
  echo "PASS  web_suites: $np / ${#SEL[@]} suites · ${took}s · -j$JOBS"; exit 0
fi
[[ $nf -gt 0 ]] && grep '^FAIL' "$LOGS/results.txt" | sed 's/^/  /'
echo "FAIL  web_suites: $np / ${#SEL[@]} passed, $nf failed$([[ $nmiss -gt 0 ]] && echo ", $nmiss not run") · ${took}s · guard exit $grc · $LOGS"
exit 1
