#!/usr/bin/env bash
# The dev app: one "Lumina Dev" that follows the code, for trying a change or a branch in seconds.
# Not what ships and not /Applications/Lumina.app (that is Scripts/install_app.sh, a clean Release build).
#
#   bash Scripts/dev.sh                 build this checkout (incremental Debug) and show it
#   bash Scripts/dev.sh --watch         the same, then again on every change under Lumina/ until Ctrl-C
#   bash Scripts/dev.sh <branch>        build that branch: from its worktree when it has one (uncommitted
#                                       work included), otherwise from a checkout the script keeps
#   bash Scripts/dev.sh <path>          build the checkout at <path>
#   bash Scripts/dev.sh --quit          quit the dev app
#   (--watch goes with a branch or a path too; a second dev.sh while one runs is refused, exit 75)
#
# What a build changed decides what happens to the running app:
#   only the page files or plumbing.js (Lumina/Sets/Web)  the page reloads in place (SetsHotReload, LUMINA_HOT=1)
#   anything else (Swift, rules-v1.json, the project)     the app is relaunched
# A page reload returns to the shoot that was open; a relaunch starts on Open.
#
# --watch also follows the checkout's commits: every new HEAD gets one line, a commit that changes nothing the
# app is built from included ("no app change · skipped"), and a failed build says so and keeps the last good app.
# Each outcome is written into the app's Resources (lumina-dev-update.json, as dev-skim.sh writes page files there),
# which the running dev app (Debug, SetsHotReload) shows as a one-line notice: "updated · <sha8> · <subject>". The
# app's Update Now (⇧⌘R) posts the Darwin notification com.lumina.dev.updateNow; the watcher waits on it
# (notifyutil, no polling) and builds at once ("up to date · <sha8>" when nothing changed).
# On the hot checkout the watcher runs under launchd (com.lumina.dev.watch, Scripts/validator.py devwatch).
#
# Edit's Remove an object (Debug) needs a helper beside the app (Tools/removal/removal_server.py, 127.0.0.1:1237): started here
# when its model is on this Mac (~/LuminaEvidence/object-removal) and nothing answers there. It starts itself again when its files
# change, holds its model only while it works, and stops with --quit. LUMINA_DEV_REMOVAL=0 leaves it out.
#
# The dev app has its own bundle id (com.lumina.app.dev), so its sandbox container, sessions and
# folder grants are its own: it never reads or writes the real app's sessions. It is a Debug build:
# Edit latency and anything the sandbox or the release settings decide are measured on the Release
# app or the probe, not here. One build folder for every checkout: ~/Library/Caches/com.lumina.dev.
#
# A second dev app beside this one (Scripts/dev-skim.sh) sets LUMINA_DEV_ID, LUMINA_DEV_NAME and
# LUMINA_DEV_CACHE: its own bundle id, name, build folder and lock, so the two never touch. LUMINA_PAGE
# is passed to the app it launches.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ID="${LUMINA_DEV_ID:-com.lumina.app.dev}"
NAME="${LUMINA_DEV_NAME:-Lumina Dev}"
CACHE="${LUMINA_DEV_CACHE:-$HOME/Library/Caches/com.lumina.dev}"
APP_ENV=(--env LUMINA_HOT=1); [[ -n "${LUMINA_PAGE:-}" ]] && APP_ENV+=(--env "LUMINA_PAGE=$LUMINA_PAGE")
DD="$CACHE/DD"
APP="$DD/Build/Products/Debug/Lumina.app"
BIN="$APP/Contents/MacOS/Lumina"
INPUTS=(Lumina Config Lumina.xcodeproj)

WATCH=0; QUIT=0; WHAT=""
for a in "$@"; do
  case "$a" in
    --watch) WATCH=1 ;;
    --quit) QUIT=1 ;;
    -h|--help) sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) echo "dev.sh: unknown option $a" >&2; exit 2 ;;
    *) WHAT="$a" ;;
  esac
done

running() { pgrep -f "^$BIN" >/dev/null 2>&1; }
quit_app() {
  running || return 0
  pkill -f "^$BIN" 2>/dev/null || true
  for _ in $(seq 1 50); do running || return 0; sleep 0.1; done
  pkill -9 -f "^$BIN" 2>/dev/null || true
}
if [[ $QUIT == 1 ]]; then quit_app; [[ "$ID" == com.lumina.app.dev ]] && pkill -f 'Tools/removal/removal_server.py 1237' 2>/dev/null || true; echo "dev app quit"; exit 0; fi

# One dev.sh at a time: there is one dev app and one build folder, and two would relaunch over each other.
mkdir -p "$CACHE"
LOCK="$CACHE/dev.lock"
if ! (set -o noclobber; echo "$$ $ROOT $*" > "$LOCK") 2>/dev/null; then
  read -r HOLDER REST < "$LOCK" || true
  if [[ "$HOLDER" =~ ^[0-9]+$ ]] && kill -0 "$HOLDER" 2>/dev/null && ps -p "$HOLDER" -o command= | grep -q 'dev\.sh'; then
    echo "dev.sh: another dev.sh is running (pid $HOLDER: $REST). Stop it first (Ctrl-C there, or kill $HOLDER)." >&2; exit 75
  fi
  echo "$$ $ROOT $*" > "$LOCK"          # its holder is gone
fi
trap '[[ "$(cut -d" " -f1 "$LOCK" 2>/dev/null)" == "$$" ]] && rm -f "$LOCK"' EXIT
trap 'exit 130' INT TERM

# Where the source is.
SRC="$ROOT"
if [[ -n "$WHAT" ]]; then
  if [[ -d "$WHAT" && -d "$WHAT/Lumina.xcodeproj" ]]; then
    SRC="$(cd "$WHAT" && pwd)"
  else
    git -C "$ROOT" rev-parse --verify --quiet "$WHAT^{commit}" >/dev/null || { echo "dev.sh: no branch, commit or checkout named $WHAT" >&2; exit 2; }
    SRC="$(git -C "$ROOT" worktree list --porcelain | awk -v b="refs/heads/$WHAT" '/^worktree /{w=substr($0,10)} $1=="branch" && $2==b {print w; exit}')"
    if [[ -z "$SRC" ]]; then
      # No worktree has it checked out: the script's own checkout, moved to that commit. The same
      # path every time, so hopping between branches rebuilds only what differs.
      SRC="$CACHE/src"
      [[ -d "$SRC/Lumina.xcodeproj" ]] || { mkdir -p "$CACHE"; git -C "$ROOT" worktree prune; git -C "$ROOT" worktree add -q --detach "$SRC" "$WHAT"; }
      git -C "$SRC" checkout -q --detach "$WHAT"
    fi
  fi
fi
[[ -d "$SRC/Lumina.xcodeproj" ]] || { echo "dev.sh: no checkout at $SRC (a worktree that was removed? git worktree prune)" >&2; exit 2; }
mkdir -p "$CACHE"
STAMP="$CACHE/built.stamp"

# Everything a build reads except the page files: when this changes the app must be relaunched.
native_hash() {
  (cd "$SRC" && git ls-files -z -co --exclude-standard -- "${INPUTS[@]}" | grep -zv '^Lumina/Sets/Web/' | sort -zu \
    | xargs -0 shasum 2>/dev/null | shasum | cut -d' ' -f1)
}
web_hash() { (cd "$SRC/Lumina/Sets/Web" && find . -type f -not -name '.*' -print0 | sort -z | xargs -0 shasum | shasum | cut -d' ' -f1); }

# Signed with the Mac's Apple Development certificate when it has one, so macOS sees the same app after every build
# and a permission it granted (Finder for the Folder tile) stays. Ad hoc otherwise, or with LUMINA_DEV_SIGN=0.
# Optimised Swift (-O), still a Debug build (DEBUG, hot reload, the Debug-only ops): the signals' pixel loops ran about 40× slower
# at -Onone (14 s a photo on an SD card against 0.35 s), so a card took an hour to measure. LUMINA_DEV_OPT=0 builds -Onone, for lldb.
OPT=(SWIFT_OPTIMIZATION_LEVEL=-O)
[[ "${LUMINA_DEV_OPT:-1}" == 0 ]] && OPT=()

SIGN=()
if [[ "${LUMINA_DEV_SIGN:-1}" != 0 ]]; then
  TEAM="$(security find-certificate -c 'Apple Development' -p 2>/dev/null | openssl x509 -noout -subject -nameopt multiline 2>/dev/null | sed -n 's/^ *organizationalUnitName *= *//p' | head -1)"
  if [[ -n "$TEAM" ]] && security find-identity -v -p codesigning 2>/dev/null | grep -q '"Apple Development'; then
    SIGN=(CODE_SIGN_STYLE=Manual "CODE_SIGN_IDENTITY=Apple Development" "DEVELOPMENT_TEAM=$TEAM" PROVISIONING_PROFILE_SPECIFIER=)
  fi
fi

# What the running dev app reads (its own bundle: the sandbox lets it read nothing else of ours): the last outcome.
UPDATE="$APP/Contents/Resources/lumina-dev-update.json"
OUTCOME="" ERR=""
when() { date '+%H:%M:%S'; }
# Seconds since the checkout's branch last moved (its reflog), for the log line: how long a push took to show.
since_push() {
  local b t; b="$(git -C "$SRC" symbolic-ref -q --short HEAD)" || return 0
  t="$(git -C "$SRC" reflog -1 --date=unix --format=%gd "$b" 2>/dev/null | sed -n 's/.*@{\([0-9]*\)}.*/\1/p')"
  [[ -n $t ]] && echo " · $(( $(date +%s) - t )) s after the push"
  return 0
}
removal_helper() {
  local home="$HOME/LuminaEvidence/object-removal" py="$HOME/LuminaEvidence/object-removal/venv/bin/python"
  [[ "$ID" == com.lumina.app.dev && "${LUMINA_DEV_REMOVAL:-1}" != 0 && -x "$py" && -d "$home/models/klein-4b-q4" && -f "$SRC/Tools/removal/removal_server.py" ]] || return 0
  curl -s -m 1 -o /dev/null http://127.0.0.1:1237/health && return 0
  # its own session, so it outlives a one-off dev.sh and the watcher's restarts
  "$py" - "$py" "$SRC/Tools/removal/removal_server.py" "$home/helper.log" <<'PY' 2>/dev/null || true
import subprocess, sys
py, server, log = sys.argv[1:4]
subprocess.Popen([py, server, '1237'], stdin=subprocess.DEVNULL, stdout=open(log, 'a'), stderr=subprocess.STDOUT, start_new_session=True, cwd='/')
PY
}
tell_app() {   # outcome [1 when Update Now asked for it]
  [[ -d "$APP/Contents/Resources" ]] || return 0
  local sha subj; sha="$(git -C "$SRC" rev-parse --short=8 HEAD)"; subj="$(git -C "$SRC" log -1 --format=%s | cut -c1-50)"
  python3 - "$UPDATE" "$1" "$sha" "$subj" "${2:-}" "$ERR" <<'PY' 2>/dev/null || true
import json, os, sys, time, uuid
p, outcome, sha, subj, poke, err = sys.argv[1:7]
d = {"id": uuid.uuid4().hex[:12], "outcome": outcome, "sha": sha, "subject": subj, "poke": poke, "error": err[:160], "at": time.time()}
json.dump(d, open(p + ".tmp", "w")); os.replace(p + ".tmp", p)
PY
}

build() {
  touch "$STAMP"
  OUTCOME="" ERR=""
  local t0=$SECONDS
  # Said before the build: the running app shows "updating · <sha8>" until the page is drawn again.
  [[ ${WATCHING:-0} == 1 ]] && tell_app building "${POKE_ID:-}"
  xcodebuild -project "$SRC/Lumina.xcodeproj" -scheme Lumina -configuration Debug -derivedDataPath "$DD" \
    -destination 'platform=macOS,arch=arm64' PRODUCT_BUNDLE_IDENTIFIER="$ID" INFOPLIST_KEY_CFBundleDisplayName="$NAME" \
    ${SIGN[@]+"${SIGN[@]}"} ${OPT[@]+"${OPT[@]}"} build -quiet > "$CACHE/build.log" 2>&1 \
    || { grep -E '(error|failed)\b' "$CACHE/build.log" | sort -u | head -30; echo "  full log: $CACHE/build.log"
         ERR="$(grep -E 'error\b' "$CACHE/build.log" | head -1 | sed 's/^.*error: *//' | cut -c1-120 || true)"; OUTCOME=failed; return 1; }
  local native web; native="$(native_hash) ${OPT[*]-}"; web="$(web_hash)"  # the build flags too: a flag change (LUMINA_DEV_OPT) relaunches like a source change
  local name; name="$(git -C "$SRC" rev-parse --abbrev-ref HEAD)"; [[ "$name" == HEAD && -n "$WHAT" ]] && name="$WHAT"
  local what="$name $(git -C "$SRC" rev-parse --short HEAD)"
  # A checkout from before SetsHotReload has nothing watching the page files: relaunch it every time.
  [[ -f "$SRC/Lumina/Sets/SetsHotReload.swift" ]] || native="no-hot-reload $RANDOM"
  if running && [[ "$(cat "$CACHE/running" 2>/dev/null)" == "$native" ]]; then
    if [[ "$(cat "$CACHE/running.web" 2>/dev/null)" == "$web" ]]; then OUTCOME=nothing; echo "$(when) ✓ $what · $((SECONDS - t0)) s · nothing changed$(since_push)"
    else OUTCOME=reloaded; echo "$(when) ✓ $what · $((SECONDS - t0)) s · page reloaded$(since_push)"; fi
  else
    local front=(); running && front=(-g)          # a relaunch stays behind the editor
    OUTCOME="$([[ ${#front[@]} == 0 ]] && echo launched || echo relaunched)"
    tell_app "$OUTCOME" "${POKE_ID:-}"             # before the new app starts: it shows it once its page is ready
    quit_app
    open -n ${front[@]+"${front[@]}"} "$APP" "${APP_ENV[@]}"
    echo "$native" > "$CACHE/running"
    echo "$(when) ✓ $what · $((SECONDS - t0)) s · app $OUTCOME$(since_push)"
  fi
  echo "$web" > "$CACHE/running.web"
  removal_helper
}

echo "→ $SRC"
if [[ $WATCH == 0 ]]; then build; exit; fi

POKE="$CACHE/poke" POKE_ID=""
head_now() { git -C "$SRC" rev-parse HEAD 2>/dev/null || true; }
poke_id() { [[ -f $POKE ]] && cat "$POKE" 2>/dev/null; return 0; }
# Update Now: the app posts com.lumina.dev.updateNow; notifyutil waits for it (blocking, no polling) and leaves a stamp.
if [[ $ID == com.lumina.app.dev ]] && command -v notifyutil >/dev/null; then
  ( while notifyutil -1 com.lumina.dev.updateNow >/dev/null 2>&1; do echo "$(date +%s)-$RANDOM" > "$POKE"; done ) &
  NOTIFY_PID=$!
  trap '[[ "$(cut -d" " -f1 "$LOCK" 2>/dev/null)" == "$$" ]] && rm -f "$LOCK"; pkill -P $NOTIFY_PID 2>/dev/null; kill $NOTIFY_PID 2>/dev/null' EXIT
fi
# One build, its outcome told to the app (a relaunch tells it itself, before the new app starts).
follow() {
  if build; then
    [[ $OUTCOME == launched || $OUTCOME == relaunched ]] || tell_app "$OUTCOME" "$POKE_ID"
  else
    tell_app failed "$POKE_ID"
    echo "$(when) ✗ $(git -C "$SRC" rev-parse --short=8 HEAD) · build failed: ${ERR:-see $CACHE/build.log} · the last good app keeps running$(since_push)"
  fi
}
follow
WATCHING=1
HEAD_SEEN="$(head_now)" POKE_SEEN="$(poke_id)"
echo "watching ${INPUTS[*]}, new commits and Update Now · Ctrl-C to stop (the app stays open)"
while sleep 1; do
  POKE_ID=""
  p="$(poke_id)"; if [[ -n $p && $p != "$POKE_SEEN" ]]; then POKE_SEEN="$p" POKE_ID="$p"; fi
  h="$(head_now)"
  changed="$(cd "$SRC" && find "${INPUTS[@]}" -type f -newer "$STAMP" -not -name '.*' -not -path '*/xcuserdata/*' 2>/dev/null | head -1 || true)"
  if [[ -n $changed || -n $POKE_ID ]]; then
    HEAD_SEEN="$h"; [[ -n $POKE_ID ]] && echo "$(when) · Update Now"; [[ -n $POKE_ID ]] && POKE_ID=1
    follow
  elif [[ $h != "$HEAD_SEEN" ]]; then
    # A commit that touches nothing the app is built from: said, not built.
    HEAD_SEEN="$h"
    echo "$(when) ✓ $(git -C "$SRC" rev-parse --abbrev-ref HEAD) $(git -C "$SRC" rev-parse --short=8 HEAD) · no app change · skipped$(since_push)"
    tell_app skipped
  fi
done
