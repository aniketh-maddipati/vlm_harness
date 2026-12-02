#!/usr/bin/env bash
# The signals' Foundation-only tests in seconds, on the Mac, without Xcode's app build: LookMasks,
# LookSignals, LookSensor and LookSignalQuery compiled unchanged as a small SwiftPM package (links,
# not copies) and their test classes run. For the loop while changing those files; before a push the
# classes still run in the app's test target (Scripts/ci_local.sh), which is what CI runs.
#   bash Scripts/signals_tests.sh                       # all four classes
#   bash Scripts/signals_tests.sh LookSignalQueryTests  # one class, or Class/testName
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
B="${LUMINA_SIGNALS_BUILD:-$HOME/Library/Caches/com.lumina.dev/signals-tests}"
mkdir -p "$B/Sources/Lumina" "$B/Tests/LuminaLogicTests"
for f in LookMasks LookSignals LookSensor LookSignalQuery; do ln -sf "$ROOT/Lumina/Sets/Look/$f.swift" "$B/Sources/Lumina/$f.swift"; done
for t in LookMasksTests LookSignalsTests LookSensorTests LookSignalQueryTests; do ln -sf "$ROOT/LuminaLogicTests/$t.swift" "$B/Tests/LuminaLogicTests/$t.swift"; done
cat > "$B/Package.swift" <<'SWIFT'
// swift-tools-version:6.0
import PackageDescription
let package = Package(name: "LuminaSignals", targets: [
    .target(name: "Lumina", swiftSettings: [.swiftLanguageMode(.v5)]),
    .testTarget(name: "LuminaLogicTests", dependencies: ["Lumina"], swiftSettings: [.swiftLanguageMode(.v5)]),
])
SWIFT
args=(); for c in "$@"; do args+=(--filter "LuminaLogicTests.$c"); done
exec python3 "$ROOT/Scripts/test_guard.py" run --name signals-tests --limit "${LUMINA_SIGNALS_LIMIT:-300}" -- swift test --package-path "$B" ${args[@]+"${args[@]}"}
