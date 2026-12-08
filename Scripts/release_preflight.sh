#!/usr/bin/env bash
# Checks a built Lumina.app (or Lumina Skim.app, told apart by its bundle id) against what a release
# must be, without launching it. Reads only.
#
#   bash Scripts/release_preflight.sh <Lumina.app> [local|dmg|store] [--notarised] [--strict] [--allow=D2,S4,…]
#
# FAIL: the build must not ship. WARN: a known open item, tagged with the task or decision that
# closes it (docs/release/TASKS.md, APP-STORE.md); --strict turns every WARN into a FAIL, which is
# how the final release candidate is checked.
# --allow=<tags> (or PREFLIGHT_ALLOW=<tags>, which passes through Scripts/release.sh) keeps the
# WARNs of those open items as WARNs under --strict: CI runs strict with the items still open, so
# any new WARN fails it. An item is allowed until its task lands, then its tag comes off the list
# (an allowed tag with no WARN left is printed as stale). Never for a release candidate.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
source "$ROOT/Scripts/page_files.sh"

APP="${1:-}"; MODE=local; NOTARISED=0; STRICT=0; ALLOW=",${PREFLIGHT_ALLOW:-},"; SEEN=","
shift || true
for a in "$@"; do
  case "$a" in
    local|dmg|store) MODE="$a" ;;
    --notarised) NOTARISED=1 ;;
    --strict) STRICT=1 ;;
    --allow=*) ALLOW="$ALLOW${a#--allow=}," ;;
    *) echo "unknown option $a" >&2; exit 64 ;;
  esac
done
[[ -d "$APP/Contents" ]] || { echo "usage: release_preflight.sh <Lumina.app> [local|dmg|store] [--notarised] [--strict]" >&2; exit 64; }

FAILS=0; WARNS=0
ok()   { printf '  ok    %s\n' "$*"; }
fail() { printf '  FAIL  %s\n' "$*"; FAILS=$((FAILS + 1)); }
# warn <tag> <what>: the tag is the task or decision that closes the item.
warn() {
  local tag="$1"; shift; SEEN="$SEEN$tag,"
  if (( STRICT )) && [[ "$ALLOW" != *",$tag,"* ]]; then fail "$* [$tag]"
  else printf '  WARN  %s [%s%s]\n' "$*" "$tag" "$( (( STRICT )) && echo ', allowed')"; WARNS=$((WARNS + 1)); fi
}
check() { local what="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$what"; else fail "$what"; fi; }

PLIST="$APP/Contents/Info.plist"
RES="$APP/Contents/Resources"
BIN="$APP/Contents/MacOS/$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$PLIST" 2>/dev/null)"
plist() { /usr/libexec/PlistBuddy -c "Print :$1" "$PLIST" 2>/dev/null; }

echo "preflight · $APP · $MODE"

echo "signature"
check "signature verifies (deep, strict)" codesign --verify --deep --strict "$APP"
SIG="$(codesign -dvv "$APP" 2>&1)"
grep -q 'flags=.*runtime' <<<"$SIG" && ok "hardened runtime" || fail "hardened runtime is off"
AUTHORITY="$(sed -n 's/^Authority=//p' <<<"$SIG" | head -1)"
case "$MODE" in
  local) ok "signed ad hoc (this Mac only)" ;;
  dmg)   [[ "$AUTHORITY" == "Developer ID Application:"* ]] && ok "$AUTHORITY" || fail "not signed with Developer ID (${AUTHORITY:-ad hoc})" ;;
  store) [[ "$AUTHORITY" == "Apple Distribution:"* || "$AUTHORITY" == "3rd Party Mac Developer Application:"* ]] && ok "$AUTHORITY" || fail "not signed for the App Store (${AUTHORITY:-ad hoc})"
         [[ -f "$APP/Contents/embedded.provisionprofile" ]] && ok "provisioning profile embedded" || fail "no embedded.provisionprofile (TestFlight needs one)" ;;
esac
# Notarisation asks for a secure timestamp. A store export has none (App Store Connect signs again).
if [[ "$MODE" == dmg ]]; then
  grep -q '^Timestamp=' <<<"$SIG" && ok "secure timestamp" || fail "no secure timestamp"
fi
if (( NOTARISED )); then
  check "notarisation ticket stapled" xcrun stapler validate "$APP"
  check "Gatekeeper accepts it" spctl --assess --type execute "$APP"
fi

echo "entitlements"
ENT="$(codesign -d --entitlements - --xml "$APP" 2>/dev/null | plutil -convert json -o - - 2>/dev/null || echo '{}')"
ent() { /usr/bin/python3 -c 'import json,sys; print(json.loads(sys.argv[1]).get(sys.argv[2], ""))' "$ENT" "$1"; }
[[ "$(ent com.apple.security.app-sandbox)" == True ]] && ok "App Sandbox" || fail "App Sandbox is off"
[[ "$(ent com.apple.security.files.user-selected.read-write)" == True ]] && ok "user-selected read-write" || fail "no user-selected read-write: Save cannot write sidecars"
[[ "$(ent com.apple.security.files.bookmarks.app-scope)" == True ]] && ok "app-scope bookmarks" || fail "no app-scope bookmarks: Open Recent cannot reopen"
[[ "$(ent com.apple.security.files.downloads.read-write)" == True ]] && fail "Downloads read-write: AirDrop's folder is read only (TRUST.md)" || ok "Downloads at most read only (AirDrop's landing site)"
[[ "$(ent com.apple.security.get-task-allow)" == True ]] && fail "get-task-allow: another process may debug it" || ok "not debuggable (no get-task-allow)"
# Anything beyond the allowlist is a decision, not a default (THREAT-MODEL.md).
ALLOWED='com.apple.security.app-sandbox com.apple.security.files.user-selected.read-write com.apple.security.files.bookmarks.app-scope com.apple.security.files.downloads.read-only com.apple.application-identifier com.apple.developer.team-identifier'
EXTRA="$(/usr/bin/python3 -c 'import json,sys; a=set(sys.argv[2].split()); print(" ".join(sorted(k for k,v in json.loads(sys.argv[1]).items() if k not in a and v not in (False,))))' "$ENT" "$ALLOWED")"
if [[ "$EXTRA" == com.apple.security.network.client ]]; then
  warn D2 "network.client: WebKit needs it in a sandbox, so the system no longer keeps photos on the Mac; the app must (TASKS S1, D2)"
elif [[ -z "$EXTRA" ]]; then ok "no other entitlement (no network, no JIT, no library-validation exception)"
else fail "entitlements outside the allowlist: $EXTRA"; fi

echo "Info.plist"
ID="$(plist CFBundleIdentifier)"; VER="$(plist CFBundleShortVersionString)"; BUILD="$(plist CFBundleVersion)"
[[ -n "$ID" ]] && ok "bundle id $ID" || fail "no bundle id"
[[ "$MODE" == local || "$ID" != *sandbox-check* ]] || fail "bundle id is the local check's"
[[ "$VER" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] && ok "version $VER" || fail "version '$VER' is not x.y.z"
[[ "$BUILD" =~ ^[0-9]+(\.[0-9]+){0,2}$ ]] && ok "build $BUILD" || fail "build '$BUILD' is not a number"
# Lumina Skim (Config/Skim.xcconfig) is the video step: its own bundle id and the video category.
if [[ "$ID" == *.skim || "$ID" == *.skim.* ]]; then KIND=skim; CAT=video; else KIND=lumina; CAT=photography; fi
[[ "$(plist LSApplicationCategoryType)" == "public.app-category.$CAT" ]] && ok "category $CAT" || fail "LSApplicationCategoryType is not public.app-category.$CAT"
if [[ "$KIND" == skim ]]; then
  [[ "$(plist CFBundleDisplayName)" == "Lumina Skim" ]] && ok "named Lumina Skim" || fail "CFBundleDisplayName is not Lumina Skim"
fi
[[ -n "$(plist NSHumanReadableCopyright)" ]] && ok "copyright" || fail "NSHumanReadableCopyright is empty"
[[ "$(plist ITSAppUsesNonExemptEncryption)" == false ]] && ok "export compliance answered (exempt)" || fail "ITSAppUsesNonExemptEncryption is not false"
MIN="$(plist LSMinimumSystemVersion)"
[[ "${MIN%%.*}" -ge 12 ]] 2>/dev/null && ok "minimum macOS $MIN" || fail "LSMinimumSystemVersion '$MIN' (arm64-only needs 12 or later)"
[[ -n "$(plist CFBundleIconName)$(plist CFBundleIconFile)" && -f "$RES/Assets.car" ]] && ok "app icon" || fail "no app icon"

echo "binary"
ARCHS="$(lipo -archs "$BIN" 2>/dev/null)"
[[ "$ARCHS" == arm64 ]] && ok "arm64" || fail "architectures '$ARCHS' (expected arm64 only)"
[[ ! -d "$APP/Contents/Frameworks" ]] && ok "no embedded frameworks" || fail "embedded frameworks: $(ls "$APP/Contents/Frameworks" | tr '\n' ' ')"
[[ ! -d "$APP/Contents/PlugIns" ]] && ok "no plug-ins" || fail "plug-ins in the bundle: $(ls "$APP/Contents/PlugIns" | tr '\n' ' ')"
# Test switches read from the environment (AGENTS.md: "never set in the app") must not be in a
# release binary: in the sources they sit under `#if DEBUG || LUMINA_TOOLS` (Debug builds, the probe
# and lumina-render), which the app's Release build does not define. Two checks, because the first
# cannot see every name: Swift keeps a literal of 15 bytes or fewer in the code itself, not as text
# (LUMINA_CANVAS and LUMINA_RULES never showed here). The second is the read itself: the app has no
# other use for the process environment, so a Release binary does not name -[NSProcessInfo environment].
TEXT="$(strings - "$BIN" 2>/dev/null)"
HOOKS="$(grep -oE 'LUMINA_[A-Z_]{3,}' <<<"$TEXT" | sort -u | tr '\n' ' ')"
[[ -z "$HOOKS" ]] && ok "no test switch named in the binary" || warn S4 "test switches compiled in (TASKS S4): $HOOKS"
grep -qx 'environment' <<<"$TEXT" && warn S4 "the binary reads the process environment: a switch outside #if DEBUG || LUMINA_TOOLS? (TASKS S4)" || ok "the binary does not read the process environment (no switch can be set from outside)"
otool -L "$BIN" 2>/dev/null | grep -qiE 'inject|xctest' && fail "links a test or injection library" || ok "links no test or injection library"
# The ask line's Debug-only route (TRUST.md I5): LM Studio's loopback and the language-model ops are compiled into Debug
# builds alone, so a Release binary names none of them (Tools/vision-router/shipping/release_strings_gate.sh).
if [[ "$KIND" == lumina ]]; then
  GATE="$(bash "$ROOT/Tools/vision-router/shipping/release_strings_gate.sh" "$BIN" 2>&1)" && ok "no loopback route or language-model op in the binary" || fail "Debug-only ask route in the binary: $(grep FAIL <<<"$GATE" | tr -s ' ' | tr '\n' ';' | cut -c1-200)"
fi

echo "resources"
for f in "${PAGE_FILES[@]}"; do
  cmp -s "$ROOT/design/handoff/lumina-cull/$f" "$RES/$f" && ok "$f = the design, byte for byte" || fail "$f differs from design/handoff/lumina-cull"
done
cmp -s "$ROOT/Lumina/Sets/Web/plumbing.js" "$RES/plumbing.js" && ok "plumbing.js" || fail "plumbing.js differs from Lumina/Sets/Web"
for f in "Lumina Skim v3.dc.html" lumina-video-data-mvp.js lumina-cut.js lumina-video-ask.js lumina-motion.js; do
  cmp -s "$ROOT/design/handoff/lumina-skim/$f" "$RES/$f" && ok "$f = Skim's design, byte for byte" || fail "$f differs from design/handoff/lumina-skim"
done
for f in react.production.min.js react-dom.production.min.js; do
  cmp -s "$ROOT/design/handoff/vendor/$f" "$RES/$f" && ok "$f = the pinned vendor file" || fail "$f differs from design/handoff/vendor"
done
# support.js loads Babel only for an <x-import> of a .jsx/.tsx file, which no page file has.
[[ ! -e "$RES/babel.min.js" ]] && ok "no Babel (no page file needs it)" || fail "babel.min.js is in the bundle (3 MB no page file loads)"
[[ -f "$RES/rules-v1.json" ]] && ok "rules-v1.json" || fail "rules-v1.json missing: no Edit look"
# The ask line's image match: SigLIP 2 as two Core ML models and its tokenizer's tables (TRUST.md "Bundled models"),
# compiled in by Scripts/embed_ask_models.sh from a folder outside the repo. All three or none: a build without them
# says "no image match running" on the line; half a set would load nothing and say so less clearly.
ASKM=0; for f in SiglipImage.mlmodelc SiglipText.mlmodelc siglip-tokenizer.bin; do [[ -e "$RES/$f" ]] && ASKM=$((ASKM + 1)); done
if (( ASKM == 3 )); then ok "ask models: SiglipImage.mlmodelc $(du -sh "$RES/SiglipImage.mlmodelc" | cut -f1), SiglipText.mlmodelc $(du -sh "$RES/SiglipText.mlmodelc" | cut -f1), tokenizer tables"
elif (( ASKM == 0 )); then [[ "$KIND" == skim ]] && ok "no ask models (Skim has no Pick page)" || warn models "no ask models in the bundle: the line says no image match running (Scripts/embed_ask_models.sh found none; siglip_ship.py makes them)"
else fail "ask models: $ASKM of 3 files in the bundle (SiglipImage.mlmodelc, SiglipText.mlmodelc, siglip-tokenizer.bin go together)"; fi
# Skim's beat model (TRUST.md "Bundled models"), both apps, compiled from the repo's Models/ by embed_ask_models.sh.
# The app still runs without it (SkimBeats' own grid, downbeats 63 → 41 %), so only a shipped build must have it.
if [[ -d "$RES/BeatThisSmall0.mlmodelc" ]]; then ok "beat model: BeatThisSmall0.mlmodelc $(du -sh "$RES/BeatThisSmall0.mlmodelc" | cut -f1)"
else fail "no beat model: BeatThisSmall0.mlmodelc missing (embed_ask_models.sh compiles it from Models/BeatThisSmall0.mlpackage)"; fi
# Skim's follow (TRUST.md "Bundled models"): EdgeTAM as four Core ML models and their tables, compiled in by
# embed_ask_models.sh from a folder outside the repo. All five or none: without them the follow is Vision's tracker.
TAMM=0; for f in edgetam_swift_image_encoder.mlmodelc edgetam_swift_mask_decoder.mlmodelc edgetam_swift_memory_encoder.mlmodelc edgetam_swift_memory_attention.mlmodelc edgetam_swift_tables.json; do [[ -e "$RES/$f" ]] && TAMM=$((TAMM + 1)); done
if (( TAMM == 5 )); then ok "follow models: EdgeTAM, four models $(du -shc "$RES"/edgetam_swift_*.mlmodelc | tail -1 | cut -f1) and their tables"
elif (( TAMM == 0 )); then
  # A local check (CI has no models) passes without them; a build to send says so.
  if [[ "$MODE" == local ]]; then ok "no EdgeTAM models (this build's follow is Vision's tracker)"
  else warn models "no EdgeTAM models in the bundle: Skim's follow is Vision's tracker (Scripts/embed_ask_models.sh found none; Tools/masklab/edgetam_export_swift.py makes them)"; fi
else fail "follow models: $TAMM of 5 files in the bundle (the four edgetam_swift_*.mlmodelc and edgetam_swift_tables.json go together)"; fi
if [[ -f "$RES/PrivacyInfo.xcprivacy" ]] && plutil -lint "$RES/PrivacyInfo.xcprivacy" >/dev/null; then ok "privacy manifest"; else fail "PrivacyInfo.xcprivacy missing or invalid"; fi
# Each "required reason" API the binary names needs its category in the manifest, or App Store
# Connect answers the upload with ITMS-91053. Selectors and imported symbols show as text.
if [[ -f "$RES/PrivacyInfo.xcprivacy" ]]; then
  SYMS="$TEXT"$'\n'"$(nm -u "$BIN" 2>/dev/null)"
  MANIFEST="$(plutil -convert xml1 -o - "$RES/PrivacyInfo.xcprivacy" 2>/dev/null)"
  for pair in 'SystemBootTime:systemUptime|mach_absolute_time' \
              'DiskSpace:volumeAvailableCapacity|NSFileSystemFreeSize|statfs' \
              'UserDefaults:NSUserDefaults|standardUserDefaults' \
              'FileTimestamp:NSFileModificationDate|NSFileCreationDate|contentModificationDate|creationDate|_stat$|_lstat$|_fstat$'; do
    cat="${pair%%:*}"; pat="${pair#*:}"
    if grep -qE "$pat" <<<"$SYMS"; then
      grep -q "NSPrivacyAccessedAPICategory$cat" <<<"$MANIFEST" && ok "privacy manifest declares $cat" || fail "the binary uses a $cat API but PrivacyInfo.xcprivacy gives no reason for it"
    fi
  done
fi
if [[ -f "$RES/LuminaBuild.json" ]]; then
  MSHA="$(/usr/bin/python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d.get("git_sha",""), d.get("configuration",""))' "$RES/LuminaBuild.json")"
  [[ "$MSHA" == "$(git -C "$ROOT" rev-parse HEAD) Release" ]] && ok "build manifest: this commit, Release" || warn manifest "build manifest says '$MSHA' (not HEAD / Release)"
else fail "LuminaBuild.json missing"; fi
# The design's self-test is one of the page files, which ship byte for byte (checked above), so the
# file is in the bundle. What a release must not do is serve it: SetsSchemeHandler's list of served
# page files leaves it out unless DEBUG or LUMINA_TOOLS is defined, and then the binary has no name
# for it (18 bytes: it would show as text). `?selftest` then gets "not served".
if grep -q 'lumina-selftest' <<<"$TEXT"; then
  warn S4 "the binary serves the design's self-test with ?selftest (TASKS S4)"
elif [[ -f "$RES/lumina-selftest.js" ]]; then
  ok "the design's self-test is not served (in the bundle as a page file; the binary has no name for it)"
else
  ok "the design's self-test is not served (not in the bundle)"
fi
JUNK="$(find "$APP" \( -name .DS_Store -o -name '*.xctest' -o -name '*.dSYM' -o -name '*.swiftmodule' -o -name '*.map' -o -name '*.bundle' \) 2>/dev/null | head -5)"
[[ -z "$JUNK" ]] && ok "no stray files" || fail "stray files: $JUNK"
THIRD="$(find "$RES" -iname '*licen*' -o -iname '*acknowledg*' -o -iname '*notice*' 2>/dev/null | head -1)"
[[ -n "$THIRD" ]] && ok "third-party notices" || warn R6 "no third-party notices for React and Babel (MIT asks for the licence text; TASKS R6)"

SIZE="$(du -sh "$APP" | cut -f1)"
echo "size $SIZE"
for t in ${ALLOW//,/ }; do [[ "$SEEN" == *",$t,"* ]] || echo "note: --allow=$t, but nothing is open under $t any more: take it off the list"; done
echo
if (( FAILS )); then echo "preflight: $FAILS failed, $WARNS warned"; exit 1; fi
echo "preflight: passed, $WARNS warned"
