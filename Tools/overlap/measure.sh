#!/bin/bash
# What a real phone or the real Photos library gives the app's own readers: prompts, counts, times. Ends by itself in 60 s.
#   bash Tools/overlap/measure.sh phone     an iPhone on the cable: macOS / the phone may ask (Allow accessory, Trust)
#   bash Tools/overlap/measure.sh again     looks for the phone, lets it go and looks again: is it found twice?
#   bash Tools/overlap/measure.sh live      take a photo on the phone within 45 s: how long until it is offered, and its copy checked
#   bash Tools/overlap/measure.sh photos    macOS asks for Photos ("Lumina Measure"); LUMINA_ASK=1 says someone is there to answer
#   bash Tools/overlap/measure.sh both | speed     the phone's list against Photos; where the Photos list's time goes (after "photos" was allowed)
#   LUMINA_FETCH=1 bash Tools/overlap/measure.sh fetch     downloads ONE photo, the smallest, from iCloud: the owner's yes each time
# Copies a few files off the phone into the app's own temp folder and removes them. Changes nothing on the phone or in Photos.
set -euo pipefail
cd "$(dirname "$0")/../.."
WHAT=${1:-phone}
[ "$WHAT" != phone ] && [ "$WHAT" != again ] && [ "$WHAT" != live ] && [ "${LUMINA_ASK:-}" != 1 ] && { echo "$WHAT can raise macOS's prompt: set LUMINA_ASK=1 when the owner is there" >&2; exit 2; }
[ "$WHAT" = fetch ] && [ "${LUMINA_FETCH:-}" != 1 ] && { echo "fetch downloads from iCloud: set LUMINA_FETCH=1 when the owner said yes" >&2; exit 2; }
OUT=~/LuminaEvidence/phone-overlap; mkdir -p "$OUT"
B=~/Library/Caches/com.lumina.dev/phone-measure; A="$B/Lumina Measure.app/Contents"; mkdir -p "$A/MacOS"
C=Lumina/Sets/Core
{ echo "import ImageCaptureCore"; echo "import Photos"; cat Tools/overlap/measure.swift; } > "$B/main.swift"
swiftc -suppress-warnings -D DEBUG -swift-version 5 -default-isolation MainActor -o "$A/MacOS/measure" "$B/main.swift" $C/PhoneBrowse.swift $C/PhoneCable.swift $C/PhoneBrowseDevice.swift $C/MacPhotos.swift $C/OverlapRule.swift $C/PhoneTether.swift $C/SetsFileOps.swift $(grep -rl "enum LuminaLog\|struct LuminaLog" Lumina --include=*.swift | head -1)
cat > "$A/Info.plist" <<P
<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.lumina.measure.phone</string><key>CFBundleName</key><string>Lumina Measure</string><key>CFBundleExecutable</key><string>measure</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/><key>NSPhotoLibraryUsageDescription</key><string>A measurement for Lumina: counts and times only. Nothing in Photos is changed.</string></dict></plist>
P
# signed as one person's app when this Mac can: macOS then remembers the answer; ad hoc, every build is asked about again
ID=$(security find-identity -v -p codesigning | awk '/"Apple Development/ {print $2; exit}')
codesign -f -s "${ID:--}" --entitlements Config/Lumina-Sets-Debug.entitlements "$B/Lumina Measure.app" 2>/dev/null
LOG="$OUT/measure-$WHAT.log"; : > "$LOG"
# opened, not run: macOS then asks in this app's name, not the terminal's
python3 Scripts/test_guard.py run --name phone-measure --limit 80 -- open -W -n --stdout "$LOG" "$B/Lumina Measure.app" --args "$WHAT"
cat "$LOG"
