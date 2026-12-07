#!/usr/bin/env bash
# Linux sandbox for the app's Foundation-only Swift: compiles Lumina/Sets/Core/{SetsFileOps,
# SetsShootStore,SetsExport,SetsIngest,SetsExportMetadata,SetsOffline,SetsExternalLinks,PickFiles,CopyMeta}.swift and Lumina/Sets/Look/{LookString,LookRules,LookMath,
# LookCanvasSchedule,LookWarmPlan,LookByteCache,LookRawPolicy,LookLensShading,LookDust,LookMasks,LookTags,LookSignals,LookSensor,LookSignalQuery}.swift unchanged with Swift 6.1 (Docker image
# swift:6.1-noble) and runs the logic tests that don't need Core Image / ImageIO / AppKit:
#   SetsSidecarTests, SetsTrustTests, SetsFileOpsTests,
#   LookStringTests, LookMathTests (the look grammar and the stage maths on synthetic ramps),
#   LookDustTests (sensor dust found across a synthetic shoot, and lifted or cloned out of a photo),
#   LookCanvasTests (the canvas schedule, the warm-up plan, the byte cache, the RAW tiers and the pin rule),
#   LookMasksTests (Edit's automatic masks: algebra, edge refinement, outlines, naming, rasterising),
#   LookTagsTests (what the ask line keeps of Vision's labels and text: thresholds, caps, word splitting),
#   LookSignalsTests (a photo's measures: sharpness and focus per region, exposure, clipping, streaks, placement),
#   LookSensorTests (the sensor's clipping read from a compressed ARW's own blocks),
#   LookSignalQueryTests (a question asked of a shoot's signals: filters, verdicts, order, unknowns),
#   VideoPolicyTests (the video module's budgets, tiers, pacing, pressure order and profile → transform; Lumina/Sets/Video/VideoPolicy.swift),
# SkimStoreTests, SkimCoversTests, SkimDriveTests, SkimTrashTests, SkimExportTests, SkimPlacesTests, SkimArrangeTests, SkimLedgerTests, SkimPickScanTests, SkimFollowTests, SkimPlateTests and SkimSkyTests (Skim's saved shoots and covers, its drive, Move cut to Trash, Export's Save to, workshop and Arrange, the pick counted before WebKit lists it, Follow and its matte, the clean plate, the sky held steady through a SkimPlateTests, SkimLayersTests, SkimTracksTests, SkimSyncTests, SkimBeatsTests, SkimSoundTests SkimRenderPlanTests clip's signal tracks spans, sound sync, beat bar grid (and learned tracker's front end), sound track's answer loudness, Reel's render plan), clip),
#   PickFilesTests (Handoff's file view: drives let in, listings, search pages, copies, renames, Saved files),
#   SetsShootStoreTests (a shoot id from the page stays inside the store),
#   SetsShootImportTests (sessions from before the sandbox are brought over, R1e),
#   SetsExportMetadataTests, SetsOfflineTests, SetsExternalLinksTests (docs/release/TRUST.md I5, I7).
# Not covered here (Mac only): SetsBridge, SetsSchemeHandler, SetsCardWatcher (AppKit/WebKit),
# SetsLookExport, LookPipeline/LookKernels/LookRenderer (Core Image, Metal),
# SetsIngestTests, SetsPageBytesTests and LookPipelineTests (ImageIO, bundle, Core Image).
#
#   bash Tests/linux-swift/run.sh            # needs docker; pulls swift:6.1-noble once
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
B="$HERE/Build"; rm -rf "$B"; mkdir -p "$B/Lumina" "$B/Tests"
for f in SetsFileOps SetsShootStore SetsExport SetsIngest SetsExportMetadata SetsOffline SetsExternalLinks PickFiles CopyMeta; do cp "$ROOT/Lumina/Sets/Core/$f.swift" "$B/Lumina/"; done
for f in LookString LookRules LookMath LookCanvasSchedule LookWarmPlan LookByteCache LookRawPolicy LookLensShading LookDust LookMasks LookTags LookSignals LookSensor LookSignalQuery; do cp "$ROOT/Lumina/Sets/Look/$f.swift" "$B/Lumina/"; done
cp "$ROOT/Lumina/Sets/Video/VideoPolicy.swift" "$ROOT/Lumina/Sets/Video/SkimStore.swift" "$ROOT/Lumina/Sets/Video/SkimCovers.swift" "$ROOT/Lumina/Sets/Video/SkimDrive.swift" "$ROOT/Lumina/Sets/Video/SkimTrash.swift" "$ROOT/Lumina/Sets/Video/SkimExport.swift" "$ROOT/Lumina/Sets/Video/SkimPlaces.swift" "$ROOT/Lumina/Sets/Video/SkimArrange.swift" "$ROOT/Lumina/Sets/Video/SkimLedger.swift" "$ROOT/Lumina/Sets/Video/SkimPickScan.swift" "$ROOT/Lumina/Sets/Video/SkimFollow.swift" "$ROOT/Lumina/Sets/Video/SkimPlate.swift" "$ROOT/Lumina/Sets/Video/SkimLayers.swift" "$ROOT/Lumina/Sets/Video/SkimSky.swift" "$ROOT/Lumina/Sets/Video/SkimTracks.swift" "$ROOT/Lumina/Sets/Video/SkimSync.swift" "$ROOT/Lumina/Sets/Video/SkimFFT.swift" "$ROOT/Lumina/Sets/Video/SkimBeats.swift" "$ROOT/Lumina/Sets/Video/SkimMel.swift" "$ROOT/Lumina/Sets/Video/SkimLoudness.swift" "$ROOT/Lumina/Sets/Video/SkimSound.swift" "$ROOT/Lumina/Sets/Video/SkimRenderPlan.swift" "$ROOT/Lumina/Sets/Video/CutStatement.swift" "$ROOT/Lumina/Sets/Video/VideoBoxes.swift" "$ROOT/Lumina/Sets/Video/VideoIngest.swift" "$B/Lumina/"
mkdir -p "$B/Tests/web/fixtures"; cp -R "$ROOT/Tests/web/fixtures/sort-pro" "$B/Tests/web/fixtures/"   # CopyMetaTests find them by walking up from the test file
cp "$ROOT/Lumina/Sets/Look/rules-v1.json" "$B/rules-v1.json"     # LookMathTests read it via LUMINA_RULES (only this folder is mounted)
# swift-corelibs-foundation's FileManager.replaceItemAt fails on Linux and deletes the original
# (checked with swift 6.1). Darwin's is correct. In this copy only, the replace is the POSIX rename
# it stands for (atomic, same folder), so the rest of the write path runs as written.
python3 - "$B/Lumina" <<'PY'
import glob, sys
for f in glob.glob(sys.argv[1] + '/*.swift'):
    s = open(f).read()
    t = s.replace('_ = try FileManager.default.replaceItemAt(url, withItemAt: tmp)', 'guard rename(tmp.path, url.path) == 0 else { throw Failure("rename failed: \\(String(cString: strerror(errno)))") }')
    if t != s: open(f, 'w').write(t); print('linux: replaceItemAt → rename(2) in', f.split('/')[-1])
PY
cat > "$B/Lumina/LinuxStubs.swift" <<'SWIFT'
import Foundation
// SetsExport's render path uses Core Image (SetsLookExport: the Edit step's look string through
// LookPipeline), Mac only.
enum SetsLookExport {
    struct Outcome: Equatable { var decoder: Int?; var fellBackFrom: Int?; var reason: String?; var ms: Double = 0; var label: String { "" } }
    static func render(raw url: URL, look: String, px: Int?, format: String, decoder: Int?, masks: [LookMasks.Found] = []) throws -> (Data, Outcome) { throw SetsFileOps.Failure("no Core Image on Linux") }
}
// Darwin-only: F_NOCACHE (bypass the buffer cache) becomes F_GETFD, a no-op; the "important usage"
// capacity falls back to the plain available capacity, as the app's code already does when it's 0.
let F_NOCACHE = F_GETFD
extension URLResourceKey { static let volumeAvailableCapacityForImportantUsageKey = URLResourceKey(rawValue: "NSURLVolumeAvailableCapacityForImportantUsageKey") }
extension URLResourceValues { var volumeAvailableCapacityForImportantUsage: Int64? { nil } }
SWIFT
cp "$ROOT/LuminaLogicTests/SetsTrustTests.swift" "$ROOT/LuminaLogicTests/LookStringTests.swift" "$ROOT/LuminaLogicTests/LookMathTests.swift" \
   "$ROOT/LuminaLogicTests/LookCanvasTests.swift" "$ROOT/LuminaLogicTests/LookLensShadingTests.swift" "$ROOT/LuminaLogicTests/LookDustTests.swift" "$ROOT/LuminaLogicTests/LookMasksTests.swift" "$ROOT/LuminaLogicTests/LookTagsTests.swift" "$ROOT/LuminaLogicTests/LookSignalsTests.swift" "$ROOT/LuminaLogicTests/LookSensorTests.swift" "$ROOT/LuminaLogicTests/LookSignalQueryTests.swift" "$ROOT/LuminaLogicTests/VideoPolicyTests.swift" "$ROOT/LuminaLogicTests/SkimStoreTests.swift" "$ROOT/LuminaLogicTests/SkimCoversTests.swift" "$ROOT/LuminaLogicTests/SkimDriveTests.swift" "$ROOT/LuminaLogicTests/SkimTrashTests.swift" "$ROOT/LuminaLogicTests/SkimExportTests.swift" "$ROOT/LuminaLogicTests/SkimPlacesTests.swift" "$ROOT/LuminaLogicTests/SkimArrangeTests.swift" "$ROOT/LuminaLogicTests/SkimLedgerTests.swift" "$ROOT/LuminaLogicTests/SkimPickScanTests.swift" "$ROOT/LuminaLogicTests/SkimFollowTests.swift" "$ROOT/LuminaLogicTests/SkimPlateTests.swift" "$ROOT/LuminaLogicTests/SkimLayersTests.swift" "$ROOT/LuminaLogicTests/SkimSkyTests.swift" "$ROOT/LuminaLogicTests/PickFilesTests.swift" "$ROOT/LuminaLogicTests/SkimTracksTests.swift" "$ROOT/LuminaLogicTests/SkimSyncTests.swift" "$ROOT/LuminaLogicTests/SkimBeatsTests.swift" "$ROOT/LuminaLogicTests/SkimSoundTests.swift" "$ROOT/LuminaLogicTests/SkimRenderPlanTests.swift" "$ROOT/LuminaLogicTests/CutStatementTests.swift" "$ROOT/LuminaLogicTests/VideoBoxesTests.swift" \
   "$ROOT/LuminaLogicTests/SetsShootStoreTests.swift" "$ROOT/LuminaLogicTests/SetsShootImportTests.swift" \
   "$ROOT/LuminaLogicTests/SetsExportMetadataTests.swift" "$ROOT/LuminaLogicTests/SetsOfflineTests.swift" "$ROOT/LuminaLogicTests/SetsExternalLinksTests.swift" "$ROOT/LuminaLogicTests/CopyMetaTests.swift" "$B/Tests/"
# SetsFileOpsTests and SetsSidecarTests without any test that needs Core Image, or the locked-file
# test (Linux has no user-immutable flag for FileManager to set).
for t in SetsFileOpsTests SetsSidecarTests; do
python3 - "$ROOT/LuminaLogicTests/$t.swift" "$B/Tests/$t.swift" <<'PY'
import re, sys
src = open(sys.argv[1]).read().replace('import CoreImage\n', '')
out, i = [], 0
for m in re.finditer(r'\n    func test\w+\(\)[^{]*\{', src):
    pass
lines, keep, depth, buf, drop = src.split('\n'), [], 0, [], False
for ln in lines:
    if depth == 0 and re.match(r'    func test\w+\(', ln):
        buf, drop = [ln], False
        depth = ln.count('{') - ln.count('}')
        if depth == 0: keep.extend(buf); buf = []
        continue
    if buf:
        buf.append(ln); depth += ln.count('{') - ln.count('}')
        if depth == 0:
            body = '\n'.join(buf)
            if not re.search(r'CIImage|CIContext|CGColorSpace|\.immutable: true', body): keep.extend(buf)
            else: print('linux: skipped', re.search(r'func (test\w+)', buf[0]).group(1))
            buf = []
        continue
    keep.append(ln)
open(sys.argv[2], 'w').write('\n'.join(keep))
PY
done
docker run --rm -v "$HERE:/work" -w /work -e LUMINA_RULES=/work/Build/rules-v1.json swift:6.1-noble bash -c '
  swift build --build-tests > build.log 2>&1 || { grep -E "error" build.log | sort -u; exit 1; }
  swift test > test.log 2>&1; s=$?
  grep -E "error:|failed \(|Executed .* tests" test.log | sort -u | tail -40
  exit $s'
