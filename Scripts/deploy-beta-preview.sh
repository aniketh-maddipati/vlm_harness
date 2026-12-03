#!/usr/bin/env bash
# Build and deploy ONLY to Cloudflare Pages project "lumina-beta" (https://lumina-beta.pages.dev/).
# Hard-refuses lumina-still and lumina-skim. Reads credentials from env or BETA_CF_ENV_FILE.
# Never echoes or commits tokens.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT="${BETA_PAGES_PROJECT:-lumina-beta}"
BRANCH="${BETA_PAGES_BRANCH:-main}"
WRANGLER="${WRANGLER:-wrangler@4.150.0}"
OUT="${BETA_BUILD_DIR:-/tmp/lumina-beta-site}"

if [[ "$PROJECT" == "lumina-still" || "$PROJECT" == "lumina-skim" || "$PROJECT" != "lumina-beta" ]]; then
  echo "REFUSED: deploy-beta-preview.sh may deploy ONLY to lumina-beta (got '$PROJECT')" >&2
  exit 2
fi

if [[ -n "${BETA_CF_ENV_FILE:-}" && -f "$BETA_CF_ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$BETA_CF_ENV_FILE"
  set +a
fi

if [[ -z "${CLOUDFLARE_API_TOKEN:-}" || -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]]; then
  echo "Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID (or BETA_CF_ENV_FILE)" >&2
  exit 1
fi

bash "$ROOT/Scripts/build-beta-preview.sh" "$OUT"

# Deploy from $OUT so wrangler picks up $OUT/wrangler.toml ([ai] binding) and $OUT/functions/api/plan.js
(cd "$OUT" && npx --yes "$WRANGLER" pages deploy "$OUT/public" --project-name "$PROJECT" --branch "$BRANCH" --commit-dirty=true)

[[ "$BRANCH" == "main" ]] && HOST="$PROJECT" || HOST="$BRANCH.$PROJECT"
echo "Live at https://$HOST.pages.dev  ($(cat "$OUT/public/version.txt"))"
