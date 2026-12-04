#!/usr/bin/env bash
# A hot/dev commit to TestFlight testers as a new build of Lumina 1.0.0 (owner's ruling 2026-12-03:
# "TestFlight + link"). Run through `bash Scripts/release.sh testflight …`.
#
#   bash Scripts/release.sh testflight [<sha>] --validate   build + strict preflight + validate; no upload
#   bash Scripts/release.sh testflight [<sha>]              … then asks before the upload (needs a terminal)
#   bash Scripts/release.sh testflight [<sha>] --yes        … uploads without asking: the owner's standing yes
#                                                            (2026-12-03) covers a hot/dev commit that passes the strict
#                                                            preflight AND live-loop's tour, so --yes needs
#                                                            ~/LuminaEvidence/live-loop/<sha8>/tour.json with pass true
#        --no-wait   don't poll App Store Connect after the upload
#        --any-ref   build a commit that is not on hot/dev (a test of this script; never for testers)
#
# <sha> defaults to origin/hot/dev (fetched). The build is made by that commit's own Scripts/release.sh
# store, in a clean detached worktree (~/Library/Caches/com.lumina.dev/testflight/src): version from
# Config/Release.xcconfig (1.0.0), build = the commit count, PREFLIGHT_ALLOW=D2 strict preflight. Then,
# from this checkout: altool --validate-app, the upload, and Scripts/asc.py wait (read-only polling).
# It ends in one line: TESTFLIGHT sha=… build=… processing=… link=…
# Evidence: ~/LuminaEvidence/release/testflight/<build>/ (the xcarchive with its dSYMs, run.log,
# timings.tsv; the pkg too when it was not uploaded, so it can be uploaded by hand later).
# Credentials: ASC_KEY_ID / ASC_ISSUER_ID, else ~/.appstoreconnect/lumina.env; the .p8 is passed by path.
# One Release build at a time on this Mac: it waits (up to RELEASE_WAIT s, default 2700) while another
# release.sh / publish_dmg.sh / Release archive runs.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

REF=""; VALIDATE_ONLY=0; YES=0; WAIT=1; ANY=0
for a in "$@"; do
  case "$a" in
    --validate) VALIDATE_ONLY=1 ;;
    --yes) YES=1 ;;
    --no-wait) WAIT=0 ;;
    --any-ref) ANY=1 ;;
    -*) echo "unknown option $a" >&2; exit 64 ;;
    *) [[ -z "$REF" ]] || { echo "one ref only" >&2; exit 64; }; REF="$a" ;;
  esac
done
(( VALIDATE_ONLY && YES )) && { echo "--validate and --yes: pick one" >&2; exit 64; }

say() { printf '\n→ %s\n' "$*"; }
die() { printf '✗ %s\n' "$*" >&2; exit 1; }

# Credentials: ids only; the key file stays where it is.
ENVF="$HOME/.appstoreconnect/lumina.env"
if [[ -z "${ASC_KEY_ID:-}" || -z "${ASC_ISSUER_ID:-}" ]] && [[ -f "$ENVF" ]]; then
  ASC_KEY_ID="${ASC_KEY_ID:-$(sed -n 's/^\(export \)\{0,1\}ASC_KEY_ID=//p' "$ENVF" | tr -d '"'"'" | head -1)}"
  ASC_ISSUER_ID="${ASC_ISSUER_ID:-$(sed -n 's/^\(export \)\{0,1\}ASC_ISSUER_ID=//p' "$ENVF" | tr -d '"'"'" | head -1)}"
fi
[[ -n "${ASC_KEY_ID:-}" && -n "${ASC_ISSUER_ID:-}" ]] || die "set ASC_KEY_ID and ASC_ISSUER_ID (or $ENVF)"
[[ -f "${ASC_KEY_PATH:-$HOME/.appstoreconnect/private_keys/AuthKey_$ASC_KEY_ID.p8}" ]] || die "no API key file for $ASC_KEY_ID"
export ASC_KEY_ID ASC_ISSUER_ID
export PREFLIGHT_ALLOW="${PREFLIGHT_ALLOW:-D2}"
# The app's Apple ID: altool finds it from the bundle id through the API otherwise (which an unsigned agreement blocks).
APPLE_ID="${ASC_APP_ID:-6819339938}"
ALTOOL=(-t macos --apple-id "$APPLE_ID" --apiKey "$ASC_KEY_ID" --apiIssuer "$ASC_ISSUER_ID")

# Which commit.
T0=$(date +%s)
git fetch -q origin hot/dev 2>/dev/null || echo "note: could not fetch origin/hot/dev; using the local ref"
REF="${REF:-origin/hot/dev}"
SHA="$(git rev-parse --verify "$REF^{commit}")" || die "no commit $REF"
if (( ! ANY )); then
  git merge-base --is-ancestor "$SHA" origin/hot/dev 2>/dev/null || die "$REF is not on hot/dev (--any-ref to test the script on another commit)"
fi
SHORT="${SHA:0:8}"
BUILD="$(git rev-list --count "$SHA")"
VERSION="$(git show "$SHA:Config/Release.xcconfig" | sed -n 's/^MARKETING_VERSION *= *//p' | head -1)"
EVID="$HOME/LuminaEvidence/release/testflight/$BUILD"
mkdir -p "$EVID"
exec > >(tee -a "$EVID/run.log") 2>&1
echo "testflight · $VERSION ($BUILD) · $SHORT · $(date '+%F %T')"
printf 'step\tseconds\n' > "$EVID/timings.tsv"
TIMES=()
mark() { local now; now=$(date +%s); printf '%s\t%s\n' "$1" "$((now - T0))" >> "$EVID/timings.tsv"; TIMES+=("$1 $((now - T0))s"); T0=$now; }
STATE="not-built"; LINK="none"
finish() {
  local rc=$?
  printf '\ntimings: %s\n' "${TIMES[*]-}"
  echo "TESTFLIGHT sha=$SHORT build=$BUILD version=$VERSION processing=$STATE link=$LINK evidence=$EVID"
  [[ -n "${WT:-}" ]] && { git -C "$ROOT" worktree remove --force "$WT" 2>/dev/null || true; git -C "$ROOT" worktree prune; }
  rm -rf "${LOCK:-/nonexistent}"
  exit $rc
}
trap finish EXIT
# The standing yes holds only for a commit live-loop's tour passed (Tools/askrun/tour_run.py → tour.json).
if (( YES )); then
  TOUR="$HOME/LuminaEvidence/live-loop/$SHORT/tour.json"
  verdict="$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print("pass" if d.get("pass") is True and d.get("meta",{}).get("sha")==sys.argv[2] else "fail: "+",".join(d.get("failed") or ["sha differs"]))' "$TOUR" "$SHA" 2>/dev/null || echo "no tour")"
  [[ "$verdict" == pass ]] || { STATE="tour-not-passed"; die "--yes needs live-loop's tour to pass on $SHORT ($verdict; $TOUR)"; }
  echo "tour: passed on $SHORT"
fi
mark resolve

# One at a time: this script, and any other Release build on the Mac (ship-dmgs' publish_dmg.sh).
LOCK="$HOME/LuminaEvidence/release/testflight/.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  other="$(cat "$LOCK/pid" 2>/dev/null || true)"
  if [[ -n "$other" ]] && kill -0 "$other" 2>/dev/null; then LOCK=""; die "another testflight run is going (pid $other)"; fi
  rm -rf "$LOCK"; mkdir "$LOCK"
fi
echo $$ > "$LOCK/pid"
others() { pgrep -fl 'Scripts/release\.sh (local|dmg|store)|Scripts/publish_dmg\.sh|xcodebuild .*-configuration Release .*archive' | grep -v "^$$ " || true; }
waited=0; limit="${RELEASE_WAIT:-2700}"
while [[ -n "$(others)" ]]; do
  (( waited == 0 )) && { echo "waiting for another Release build:"; others; }
  (( waited >= limit )) && die "another Release build still running after ${limit}s"
  sleep 20; waited=$((waited + 20))
done
mark wait-for-other-build

# A clean worktree at the commit; its own release.sh builds it.
WT="$HOME/Library/Caches/com.lumina.dev/testflight/src"
git worktree remove --force "$WT" 2>/dev/null || rm -rf "$WT"
git worktree prune
mkdir -p "$(dirname "$WT")"
git worktree add -q --detach "$WT" "$SHA"
mark worktree

say "archive + export + strict preflight ($WT: Scripts/release.sh store --strict)"
STATE="build-failed"
LUMINA_RELEASES_DIR= bash "$WT/Scripts/release.sh" store --strict
OUT="$WT/build/release/$VERSION-$BUILD"
PKG="$(ls "$OUT"/export/*.pkg 2>/dev/null | head -1)"
[[ -f "$PKG" ]] || die "no pkg in $OUT/export"
mark build-and-preflight

# The archive with its dSYMs, for the crash reports TestFlight testers send.
rm -rf "$EVID/Lumina.xcarchive"; ditto "$OUT/Lumina.xcarchive" "$EVID/Lumina.xcarchive"
du -sh "$PKG" "$EVID/Lumina.xcarchive" | sed 's/^/size /'
mark copy-archive

say "validating with App Store Connect"
STATE="validate-refused"
xcrun altool --validate-app -f "$PKG" "${ALTOOL[@]}" 2>&1 | tee "$EVID/validate.log" || { mark validate-refused; grep -qi agreement "$EVID/validate.log" && STATE="validate-refused-agreement" && echo "→ blocked: the account holder must accept the pending Apple agreement"; ditto "$PKG" "$EVID/$(basename "$PKG")"; die "App Store Connect refused the package"; }
STATE="validated"
mark validate

if (( VALIDATE_ONLY )); then
  ditto "$PKG" "$EVID/$(basename "$PKG")"; STATE="validated-not-uploaded"
  say "validated; not uploaded (--validate). The pkg is kept in $EVID"
  exit 0
fi
if (( ! YES )); then
  read -r -p "Upload Lumina $VERSION ($BUILD) from $SHORT to App Store Connect? [y/N] " ans || ans=""
  [[ "$ans" == y || "$ans" == Y ]] || { ditto "$PKG" "$EVID/$(basename "$PKG")"; STATE="validated-not-uploaded"; exit 0; }
fi

say "uploading"
STATE="upload-failed"
xcrun altool --upload-app -f "$PKG" "${ALTOOL[@]}" 2>&1 | tee "$EVID/upload.log" || { ditto "$PKG" "$EVID/$(basename "$PKG")"; die "upload failed"; }
STATE="uploaded"
mark upload

if (( WAIT )); then
  say "App Store Connect is processing (read-only polling, usually 10–30 min)"
  set +e
  python3 "$ROOT/Scripts/asc.py" wait --build "$BUILD" --version "$VERSION" | tee "$EVID/processing.log"
  set -e
  res="$(grep '^RESULT' "$EVID/processing.log" | tail -1)"
  STATE="$(sed -n 's/.*processing=\([^ ]*\).*/\1/p' <<<"$res")"; STATE="${STATE:-unknown}"
  LINK="$(sed -n 's/.*link=\([^ ]*\).*/\1/p' <<<"$res")"; LINK="${LINK:-none}"
  mark processing
  [[ "$STATE" == VALID ]] || exit 1
fi
