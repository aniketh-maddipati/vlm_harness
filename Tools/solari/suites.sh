# The Linux-capable suites, one per line: NAME|LIMIT_SECONDS|NEEDS|COMMAND (bash, from the repo root).
# The same commands Scripts/ci_local.sh and lumina.yml run; NEEDS: node, py (numpy etc.), chromium
# (playwright 1.56.1 on NODE_PATH), webkit (WebKitGTK + xvfb: Linux only).
# Sourced by Tools/solari/run.sh (local baseline) and read by runner.mjs (remote).
# When Scripts/web_suites.sh lands, this list moves there and run.sh becomes its --remote solari.
SOLARI_SUITES='
core|180|node|source Scripts/page_files.sh && cd design/handoff/lumina-cull && out="$(node "$CORE_TEST")"; rc=$?; echo "$out"; [ $rc = 0 ] && ! grep -q "^FAIL" <<<"$out"
ask-grammar|120|node|cd design/handoff/lumina-cull && node lumina-ask.test.mjs && node lumina-ask-skim.test.mjs && node lumina-ask-span.test.mjs && node lumina-ask-range.test.mjs && node lumina-ask-edit.test.mjs && node lumina-ask-export.test.mjs
ask-ops|60|node|node Tools/ask-examples/ops.mjs --check
trust|60|py|python3 Scripts/trust_check.py
culleval-test|180|py|make culleval-test
parity-test|300|py|make parity-test PY=python3
masklab-test|180|py|make masklab-test PY=python3
skim-node|180|node|node --test Tests/web/skim-export.test.mjs Tests/web/skim-report.test.mjs Tests/web/skim-look.test.mjs Tests/web/skim-ask.test.mjs Tests/web/skim-series.test.mjs Tests/web/skim-ranges.test.mjs
plumbing-harness|600|chromium|node Tests/web/plumbing-harness.mjs
grid-zoom|300|chromium|node Tests/web/grid-zoom.mjs
inputs|300|chromium|node Tests/web/inputs.mjs
ask-edit|300|chromium|node Tests/web/ask-edit.mjs
stills-reversible|300|chromium|node Tests/web/stills-reversible.mjs
phone-airdrop|300|chromium|node Tests/web/phone-airdrop.mjs
stills-preview|300|chromium|node Tests/web/stills-preview.mjs
ask-line|540|chromium|node Tests/web/ask-line.mjs
canvas-ops|300|chromium|node Tests/web/canvas-ops.mjs
ask-canvas|300|chromium|node Tests/web/ask-canvas.mjs
ask-export|360|chromium|node Tests/web/ask-export.mjs
ask-tags|300|chromium|node Tests/web/ask-tags.mjs
ask-model|240|chromium|node Tests/web/ask-model.mjs
ask-locate|240|chromium|node Tests/web/ask-locate.mjs
ask-release|240|chromium|node Tests/web/ask-release.mjs
ask-words|180|chromium|node Tests/web/ask-words.mjs
webkit|900|webkit|xvfb-run -a -s "-screen 0 2000x1300x24" /usr/bin/python3 Tests/web/webkit.py
'
