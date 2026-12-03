#!/usr/bin/env bash
# Build the lumina-beta.pages.dev web preview (Stills + Skim + Claude's Ask line + precomputed
# sample-shoot AI + same-origin /api/plan Pages Function).
#
#   bash Scripts/build-beta-preview.sh [out-dir]
#     default out-dir: /tmp/lumina-beta-site
#
# Optional env vars:
#   SAMPLE_AI_JSON=/path/to/sample-ai.json    Copy a precomputed sample-ai.json (defaults to the
#                                             shared store's real SigLIP 2 file if present, else
#                                             generates one via gen-sample-assets.mjs).
#   SAMPLE_UPLOADS_DIR=/path/to/uploads       Copy real resized sample JPEGs into public/uploads/.
#   WITH_PLACEHOLDER_UPLOADS=1                Generate synthetic JPEG stills in public/uploads/
#                                             when SAMPLE_UPLOADS_DIR is not supplied.
#
# Leaves the Mac app bundle (Lumina/Sets/Web/, design/handoff/) and lumina-still / lumina-skim
# completely untouched and 100% offline.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-/tmp/lumina-beta-site}"
PUB="$OUT/public"

rm -rf "$OUT"
mkdir -p "$PUB" "$OUT/functions/api"

# 1. Build base Stills + Skim static site cleanly
bash "$ROOT/Scripts/build-stills-preview.sh" "$PUB" >/dev/null

# 2. Add Ask grammar + preview-only beta bridge (same-origin only; CSP stays connect-src 'self')
cp "$ROOT/design/handoff/lumina-cull/lumina-ask.js" "$PUB/lumina-ask.js"
cp "$ROOT/Scripts/beta-preview/lumina-beta-bridge.js" "$PUB/lumina-beta-bridge.js"

# Inject window.luminaAsk + lumina-beta-bridge.js into index.html, and window.luminaAsk into skim.html
python3 - "$PUB/index.html" "$PUB/skim.html" <<'PY'
import sys

index_path, skim_path = sys.argv[1:3]

idx = open(index_path, encoding='utf-8').read()
needle = '<script>window.luminaPreview = true;'
assert needle in idx, 'expected window.luminaPreview script in index.html'
inject = '<script>window.luminaAsk = true; window.luminaBeta = true;</script>\n<script src="./lumina-ask.js"></script>\n<script src="./lumina-beta-bridge.js"></script>\n'
idx = idx.replace(needle, inject + needle, 1)
open(index_path, 'w', encoding='utf-8').write(idx)

skim = open(skim_path, encoding='utf-8').read()
s_needle = '<script>window.luminaPreview = true;'
if s_needle in skim:
    skim = skim.replace(s_needle, '<script>window.luminaAsk = true;</script>\n<script src="./lumina-ask.js"></script>\n' + s_needle, 1)
    open(skim_path, 'w', encoding='utf-8').write(skim)
PY

# 3. Install sample-ai.json (prefer SAMPLE_AI_JSON, then committed Scripts/beta-preview/sample-ai.json, then store)
REPO_AI="$ROOT/Scripts/beta-preview/sample-ai.json"
DEFAULT_STORE_AI="/cursor/stores/bc-0e6c850e-b85f-4510-96f4-807e3ccb32ac/internal/sample-ai.json"
AI_SRC="${SAMPLE_AI_JSON:-}"
if [[ -z "$AI_SRC" && -f "$REPO_AI" ]]; then
  AI_SRC="$REPO_AI"
elif [[ -z "$AI_SRC" && -f "$DEFAULT_STORE_AI" ]]; then
  AI_SRC="$DEFAULT_STORE_AI"
fi

if [[ -n "$AI_SRC" && -f "$AI_SRC" ]]; then
  cp "$AI_SRC" "$PUB/sample-ai.json"
  echo "beta: copied precomputed sample-ai.json from $AI_SRC ($(wc -c < "$PUB/sample-ai.json") bytes)"
else
  node "$ROOT/Scripts/beta-preview/gen-sample-assets.mjs" "$PUB" --no-uploads
fi

# 4. Optional sample JPEG uploads (never ship fake uploads unless explicitly requested)
if [[ -n "${SAMPLE_UPLOADS_DIR:-}" && -d "$SAMPLE_UPLOADS_DIR" ]]; then
  mkdir -p "$PUB/uploads"
  count=0
  for f in "$SAMPLE_UPLOADS_DIR"/*.jpg "$SAMPLE_UPLOADS_DIR"/*.jpeg; do
    if [[ -f "$f" ]]; then
      cp "$f" "$PUB/uploads/"
      count=$((count + 1))
    fi
  done
  echo "beta: copied $count sample uploads from $SAMPLE_UPLOADS_DIR"
elif [[ "${WITH_PLACEHOLDER_UPLOADS:-0}" == "1" ]]; then
  NODE_PATH="${NODE_PATH:-/tmp/pw/node_modules}" node "$ROOT/Scripts/beta-preview/gen-sample-assets.mjs" "$PUB" --no-ai
else
  # Explicitly return 404 no-store for /uploads/* at the Function layer so stale edge cache never lingers
  mkdir -p "$OUT/functions/uploads"
  cat > "$OUT/functions/uploads/[[path]].js" <<'JS'
export async function onRequest() {
  return new Response('Not Found', {
    status: 404,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}
JS
fi

# 5. Same-origin Pages Function (/api/plan) + Cloudflare Pages wrangler config with Workers AI binding
cp "$ROOT/Scripts/beta-preview/functions/api/plan.js" "$OUT/functions/api/plan.js"
cat > "$OUT/wrangler.toml" <<'TOML'
name = "lumina-beta"
compatibility_date = "2026-12-03"
pages_build_output_dir = "public"

[ai]
binding = "AI"
TOML

# 6. Strict security headers (identical CSP to build-stills-preview.sh — connect-src 'self', zero external hosts)
CSP="$(cat "$PUB/csp.txt")"
cat > "$PUB/_headers" <<H
/*
  X-Robots-Tag: noindex, nofollow
  Cache-Control: no-cache
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Content-Security-Policy: $CSP; frame-ancestors 'none'
H
rm -f "$PUB/csp.txt"

echo "beta site ready: $OUT  ($(cat "$PUB/version.txt"))"
