#!/usr/bin/env bash
# A page edit shown in the running Lumina Dev in a second or two, before it lands (owner 2026-12-11: small changes, fast).
#
#   bash Scripts/peek.sh          this checkout's page files (uncommitted work included) into the running app, which reloads
#   bash Scripts/peek.sh --back   hot/dev's page files again
#
# A look, not a landing: hot/dev does not move, nothing is tested but that the page parses and draws, and the next landing or Update Now may
# put hot/dev's page back (run it again). Land the batch with Scripts/land.sh when the changes are right.
# Page files and plumbing.js only (Lumina/Sets/Web): a Swift change needs a build, so it shows once it lands.
# Refused while hot/dev has commits this branch lacks: the app would lose them. Merge hot/dev first.
# How it shows: dev-skim.sh's way. The file goes into the app's Resources, SetsHotReload sees it within 0.25 s and reloads the page.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
CACHE="${LUMINA_DEV_CACHE:-$HOME/Library/Caches/com.lumina.dev}"
APP="$CACHE/DD/Build/Products/Debug/Lumina.app"; RES="$APP/Contents/Resources"
HOT="${LUMINA_HOT_DIR:-$CACHE/hot}"
no() { echo "peek: $1" >&2; exit 1; }
[[ -d $RES ]] || no "no Lumina Dev build at $APP"

FROM="$ROOT"; SAY="preview · $(git branch --show-current)"
case "${1:-}" in
  --back) FROM="$HOT"; SAY="hot/dev again" ;;
  "") ;;
  *) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac

if [[ $FROM == "$ROOT" ]]; then
  git merge-base --is-ancestor hot/dev HEAD || no "hot/dev has $(git rev-list --count HEAD..hot/dev) commits this branch lacks: git merge hot/dev first"
  # The design's copy is the one edited: its twin in Lumina/Sets/Web follows, as page_bytes.py holds them.
  for d in design/handoff/lumina-*/; do
    for f in "$d"*.html "$d"*.js; do
      t="Lumina/Sets/Web/$(basename "$f")"
      [[ -f $f && -f $t ]] && ! cmp -s "$f" "$t" && cp "$f" "$t"
    done
  done
  said="$(python3 Scripts/page_bytes.py 2>&1)" || { echo "$said" >&2; no "the page copies disagree"; }
  swift="$(git diff --name-only hot/dev -- Lumina Config Lumina.xcodeproj | grep -v '^Lumina/Sets/Web/' | head -3 || true)"
  [[ -z $swift ]] || echo "peek: not shown until it lands (needs a build): $(echo $swift)"
fi

CHANGED=()
for f in "$FROM"/Lumina/Sets/Web/*; do
  n="$(basename "$f")"
  [[ -f $f && -f "$RES/$n" ]] && ! cmp -s "$f" "$RES/$n" && CHANGED+=("$n")
done
[[ ${#CHANGED[@]} -gt 0 ]] || { echo "peek: the app already has these page files"; exit 0; }

# A page that does not parse would leave the app blank: its script is checked before anything is copied.
node - "$FROM/Lumina/Sets/Web" "${CHANGED[@]}" <<'JS' || no "not copied"
const fs = require('fs'), path = require('path'), vm = require('vm');
const [dir, ...names] = process.argv.slice(2); let bad = 0;
for (const n of names) {
  const s = fs.readFileSync(path.join(dir, n), 'utf8');
  const parts = n.endsWith('.js') ? [[0, s]] : n.endsWith('.html')
    ? [...s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(m => !/\bsrc=/.test(m[1]) && !/json/.test(m[1])).map(m => [s.slice(0, m.index + m[0].indexOf('>') + 1).split('\n').length - 1, m[2]]) : [];
  for (const [line, code] of parts) try { new vm.Script(code, { filename: n, lineOffset: line }); } catch (e) { bad = 1; console.error(String(e.stack).split('\n').slice(0, 4).map(l => l.slice(0, 200)).join('\n')); }
}
process.exit(bad);
JS

# And opened once, headless, as the app opens it: a page that parses can still fail to draw (2026-12-11: one did).
if [[ -z ${LUMINA_PEEK_FAST:-} && $FROM == "$ROOT" ]]; then node Tests/web/peek-check.mjs || no "not copied: the page does not draw"; fi

# The line the app shows with the reload (lumina-dev-update.json, as dev.sh writes it).
python3 - "$RES/lumina-dev-update.json" "$(git -C "$FROM" rev-parse --short=8 HEAD)" "$SAY" <<'PY'
import json, os, sys, time, uuid
p, sha, say = sys.argv[1:4]
json.dump({"id": uuid.uuid4().hex[:12], "outcome": "reloaded", "sha": sha, "subject": say[:50], "poke": "", "error": "", "at": time.time()}, open(p + ".tmp", "w"))
os.replace(p + ".tmp", p)
PY
for n in "${CHANGED[@]}"; do cp "$FROM/Lumina/Sets/Web/$n" "$RES/.$n.part" && mv -f "$RES/.$n.part" "$RES/$n"; done
pgrep -f "^$APP/Contents/MacOS/Lumina" >/dev/null && echo "peek: shown ($SAY): ${CHANGED[*]}" || echo "peek: copied, but Lumina Dev is not running: ${CHANGED[*]}"
