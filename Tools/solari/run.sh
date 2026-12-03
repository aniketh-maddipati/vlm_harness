#!/usr/bin/env bash
# Runs Lumina's Linux-capable headless suites in Solari cloud sandboxes (dev tooling, Tools/solari/README.md).
#   bash Tools/solari/run.sh [--n N] [--jobs J] (--all | SUITE…)   remote: N sandboxes, J suites at a time in each
#   bash Scripts/web_suites.sh --remote solari [-j J] [--all | --only a,b | FILE…]   the same, web_suites' selection
#   bash Tools/solari/run.sh --local (--all | SUITE…)              the same suites here, one after another (the baseline)
#   bash Tools/solari/run.sh --list | --setup-only [--rebuild] | --archive-only
# Ships `git archive HEAD` minus docs, agent notes, data sets and media (scanned before upload: see
# check_archive), never untracked files or ~/LuminaEvidence. The key comes from Keychain (solari-api-key)
# straight into the runner's environment. Logs, results and the spend ledger: ~/LuminaEvidence/solari.
set -uo pipefail
cd "$(dirname "$0")/../.."
ROOT="$PWD"
source Tools/solari/suites.sh
TABLE="$(solari_table)"   # NAME|LIMIT|NEEDS|COMMAND: web_suites.sh's suites + Tools/solari/suites.sh's extras
N=1 JOBS=1 MODE=remote ALL=0 SUITES=() EXTRA=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --n) N="$2"; shift ;;
    --jobs) JOBS="$2"; shift ;;
    --local) MODE=local ;;
    --all) ALL=1 ;;
    --list) awk -F'|' 'NF>3{printf "%-28s %4ss  %s\n",$1,$2,$3}' <<<"$TABLE"; exit 0 ;;
    --setup-only|--rebuild) EXTRA+=("$1"); [[ $1 == --setup-only ]] && ALL=1 ;;
    --archive-only) MODE=archive; ALL=1 ;;
    -h|--help) sed -n 2,9p "$0"; exit 0 ;;
    -*) echo "run.sh: unknown $1" >&2; exit 2 ;;
    *) SUITES+=("$1") ;;
  esac; shift
done
# --all leaves out webkit: Debian 12's WebKitGTK 2.50 fails its selftest read ("Unsupported result type"),
# CI's is Ubuntu 24.04 and a custom image is a paid plan. Name it to run it anyway.
# and the MAC_ONLY suites (suites.sh). web_suites.sh --remote solari drops those too.
[[ $ALL == 1 ]] && SUITES=($(awk -F'|' 'NF>3 && $3!="webkit" && $3!="mac"{print $1}' <<<"$TABLE"))
if [[ $ALL == 0 ]]; then KEEP=(); for s in "${SUITES[@]}"; do
  [[ $(awk -F'|' -v s="$s" '$1==s{print $3}' <<<"$TABLE") == mac ]] && echo "run.sh: $s stays on the Mac (reads ~/LuminaEvidence)" || KEEP+=("$s")
done; SUITES=(${KEEP[@]+"${KEEP[@]}"}); fi
[[ ${#SUITES[@]} == 0 ]] && { echo "run.sh: name suites or --all (--list)"; exit 2; }
[[ -e $HOME/LuminaEvidence/.tests-off ]] && { echo "run.sh: tests are switched off (~/LuminaEvidence/.tests-off): nothing started"; exit 75; }

STAMP="$(date +%Y%m%d-%H%M%S)"
LOGS="$HOME/LuminaEvidence/solari/$STAMP-$MODE"
mkdir -p "$LOGS"

# ——— local baseline: the same commands, one at a time, each under the guard
if [[ $MODE == local ]]; then
  PY="$HOME/LuminaEvidence/venv-parity/bin"; [[ -d $PY ]] && export PATH="$PY:$PATH"
  export NODE_PATH="$(npm root -g)"
  t0=$SECONDS pass=0 n=0
  for s in "${SUITES[@]}"; do
    line="$(awk -F'|' -v s="$s" '$1==s' <<<"$TABLE")"; [[ -z $line ]] && { echo "unknown suite $s"; exit 2; }
    IFS='|' read -r name limit needs cmd <<<"$line"
    n=$((n+1))
    if [[ $needs == webkit && $(uname) == Darwin ]]; then printf 'SKIP  %-20s Linux only\n' "$name"; n=$((n-1)); continue; fi
    t=$SECONDS
    python3 Scripts/test_guard.py run --quiet --name "solari-local $name" --limit "$limit" -- bash -c "$cmd" >"$LOGS/$name.log" 2>&1
    rc=$?
    [[ $rc == 75 ]] && { echo "REFUS $name: $(tail -1 "$LOGS/$name.log")"; exit 75; }
    st=FAIL; [[ $rc == 0 ]] && { st=PASS; pass=$((pass+1)); }; [[ $rc == 124 ]] && st=TIME
    printf '%-5s %-20s %4s s\n' "$st" "$name" "$((SECONDS-t))"
    echo "{\"name\":\"$name\",\"status\":\"$st\",\"rc\":$rc,\"secs\":$((SECONDS-t))}" >>"$LOGS/results.jsonl"
  done
  echo "local: $([[ $pass == $n ]] && echo PASS || echo FAIL) $pass/$n · wall $((SECONDS-t0)) s · logs $LOGS"
  [[ $pass == $n ]]; exit
fi

# ——— the archive: tracked files at HEAD, minus what is not code or fixtures
EXCLUDE=(.claude design/handoff/wireframes Tools/parity/report Tools/ask-words Tools/askplan/examples.json
         Tools/askplan/fm Tools/loose-phrasing Tools/ask-log design/handoff/lumina-skim/screenshots)
SPECS=(.)
for e in "${EXCLUDE[@]}"; do SPECS+=(":(exclude)$e"); done
# docs/ but docs/release/TRUST.md (trust_check reads it); git's excludes beat includes, so name the rest
while read -r p; do [[ $p == docs/release/TRUST.md ]] || SPECS+=(":(exclude)$p"); done < <(git ls-tree -r --name-only HEAD docs)
# media over 64 KB anywhere (photos, screenshots); the synthetic fixture clips are 15 KB
while IFS=$'\t' read -r meta p; do
  size="$(awk '{print $4}' <<<"$meta")"; [[ $size -gt 65536 ]] && SPECS+=(":(exclude)$p")
done < <(git ls-tree -r -l HEAD | grep -iE '\.(jpe?g|png|heic|arw|dng|tiff?|mp4|mov|gif|webp)$')
ARCHIVE="$LOGS/lumina.tar.gz"
git archive --format=tar.gz -o "$ARCHIVE" HEAD -- "${SPECS[@]}" || { echo "run.sh: git archive failed"; exit 2; }

check_archive() {   # refuse a raw / large media file; report media, emails and home paths
  local tmp bad emails homes
  tmp="$(mktemp -d)"; tar -xzf "$ARCHIVE" -C "$tmp"
  bad="$(cd "$tmp" && find . -type f \( -iname '*.arw' -o -iname '*.dng' -o -iname '*.heic' -o -iname '*.cr[23]' -o -iname '*.nef' -o -iname '*.raf' \
        -o \( \( -iname '*.jp*g' -o -iname '*.png' -o -iname '*.tif*' -o -iname '*.mp4' -o -iname '*.mov' -o -iname '*.gif' -o -iname '*.webp' \) -size +64k \) \))"
  [[ -n $bad ]] && { echo "run.sh: refusing, media in the archive:"; echo "$bad"; rm -rf "$tmp"; return 1; }
  emails="$(grep -rIhoE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.(com|org|net|io|dev|me)' "$tmp" --exclude-dir=vendor | grep -viE 'noreply|example\.|@types|@solarisdk' | sort | uniq -c | sort -rn | head -4 | awk '{printf "%s×%s ", $2, $1}')"
  homes="$(grep -rIlE "/Users/$(id -un)([^A-Za-z0-9]|$)" "$tmp" | sed "s|$tmp/||" | tr '\n' ' ')"
  echo "archive: $(du -h "$ARCHIVE" | cut -f1) · $(find "$tmp" -type f | wc -l | tr -d ' ') files · media (all ≤64 KB): $(cd "$tmp" && find . -type f \( -iname '*.jp*g' -o -iname '*.png' -o -iname '*.mp4' -o -iname '*.mov' \) | wc -l | tr -d ' ') · emails: ${emails:-none}· owner home paths: ${homes:-none}"
  rm -rf "$tmp"
}
check_archive || exit 2
[[ $MODE == archive ]] && { echo "archive: $ARCHIVE"; exit 0; }

# ——— remote
[[ -d Tools/solari/node_modules/@solarisdk/sandbox ]] || (cd Tools/solari && npm ci --ignore-scripts --no-audit --no-fund >/dev/null) || exit 2
CSV="$(IFS=,; echo "${SUITES[*]}")"
printf '%s\n' "$TABLE" >"$LOGS/suites.txt"
SOLARI_API_KEY="$(security find-generic-password -s solari-api-key -w 2>/dev/null)" || { echo "run.sh: no solari-api-key in Keychain"; exit 2; }
export SOLARI_API_KEY LUMINA_BUILD="$(git rev-parse --short HEAD)"
python3 Scripts/test_guard.py run --quiet --name "solari-$$" --limit "${SOLARI_LIMIT:-3600}" -- \
  node Tools/solari/runner.mjs --archive "$ARCHIVE" --logs "$LOGS" --n "$N" --jobs "$JOBS" --suites "$CSV" --table "$LOGS/suites.txt" ${EXTRA[@]+"${EXTRA[@]}"}
rc=$?
rm -f "$ARCHIVE"
exit $rc
