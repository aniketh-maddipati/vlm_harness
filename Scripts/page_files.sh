# The design page's file names: one place for the scripts and CI. SetsSchemeHandler.pageFiles and
# SetsPageBytesTests repeat them for the app. A handoff that renames a file shows up in
# sets_sync_design.sh step 1; update the names here, there and in the scenarios' "page".
# Edit is its own page, mounted inside Sets by support.js (<dc-import name="Lumina Edit v23">).
PAGE="Lumina Sets v12.dc.html"
EDIT_PAGE="Lumina Edit v23.dc.html"
CORE="lumina-core-v4.js"
CORE_TEST="lumina-core-v4.test.mjs"
# Loaded by the page when the host sets window.luminaAsk (every build of Lumina since the image match ships as Core ML;
# the Skim app and the web preview set none): copied and held byte for byte like the rest, but not part of a handoff zip.
DEBUG_PAGE_FILES=(lumina-ask.js)
# The canvas ops (window.luminaCanvas, the op table, drag and drop): the page's own logic moved to a file of its own
# (2026-12-03), loaded by the page's head in every build. In-repo only: a handoff zip has none (sets_sync_design.sh stops at step 1).
CANVAS="lumina-canvas.js"
# The canvas's one motion (window.LuminaMotion: the spring, FLIP, rubber band), loaded before the canvas (2026-12-03). In-repo only.
MOTION="lumina-motion.js"
# Temporary views the ask line composes on the canvas (a typed view spec, docs/ask-canvas/VIEWS.md): loaded after the canvas, installs through it.
VIEWS="lumina-views.js"
# The Import page's tiles and bar (2026-12-12): mounted by the page where the app keeps the list (luminaSwitch.shelf).
IMPORT="lumina-import.js"
# What is inside one of its sources, and the tray of what was grabbed (2026-12-30): mounted by lumina-import.js.
FILES="lumina-files.js"
# The one Export for photos and clips (2026-12-14): mounted by the page where the app holds both sides (luminaSwitch.out).
EXPORT="lumina-export.js"
PAGE_FILES=("$PAGE" "$EDIT_PAGE" support.js "$CORE" lumina-v4-data.js lumina-measure.js "$MOTION" "$CANVAS" "$VIEWS" "$FILES" "$IMPORT" "$EXPORT" lumina-selftest.js)
