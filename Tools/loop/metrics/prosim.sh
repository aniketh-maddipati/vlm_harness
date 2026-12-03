#!/bin/bash
# Validator metric (loop-infra contract): the headless pro culling sim at this sha → OUTDIR/prosim.json
#   {"personas": {"wedding": {"min_per_1000", "keep_agreement", …}, "travel": {…}}}
# min_per_1000 and keep_agreement (F1 against the owner's real keeps) are condition C: Lumina's core + the persona's
# asks as the real page reads them (Tools/prosim/README.md). Seeded, so a change in the number is a change in Lumina.
# Needs the T7 (the RAWs; the page's measures are cached in ~/LuminaEvidence/prosim/cache) and Playwright's Chromium.
set -euo pipefail
OUT="${1:?usage: prosim.sh OUTDIR}"; mkdir -p "$OUT"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"; cd "$ROOT"
[ -e ~/LuminaEvidence/.tests-off ] && { echo "tests are off (~/LuminaEvidence/.tests-off)"; exit 75; }
[ -d /Volumes/T7/photo-archive ] || { echo "T7 not mounted: prosim needs the shoots' RAWs"; exit 3; }
node Tools/prosim/page-probe.mjs --out "$OUT/prosim-page-probe.json" > "$OUT/prosim-page-probe.log" 2>&1
node Tools/prosim/sim.mjs --probe "$OUT/prosim-page-probe.json" --out "$OUT/prosim-run" > "$OUT/prosim-sim.log" 2>&1
node -e '
const fs = require("fs"), s = JSON.parse(fs.readFileSync(process.argv[1] + "/prosim-run/sim.json", "utf8")), out = { personas: {}, condition: "C", when: s.when };
const f1 = r => (r.precision + r.recall) ? 2 * r.precision * r.recall / (r.precision + r.recall) : 0, k = x => +x.toFixed(4);
for (const [who, p] of Object.entries(s.personas)) { const c = p.res.C, b = p.res.B;
  out.personas[who] = { min_per_1000: k(c.minPer1000), keep_agreement: k(f1(c)), recall: k(c.recall), precision: k(c.precision),
    b_min_per_1000: k(b.minPer1000), b_keep_agreement: k(f1(b)), asks_working: p.asks.filter(a => a.works).length, asks: p.asks.length, frames: p.frames, stacked_share: k(p.framesInStacks / p.frames) }; }
fs.writeFileSync(process.argv[1] + "/prosim.json", JSON.stringify(out, null, 1)); console.log(JSON.stringify(out));
' "$OUT"
