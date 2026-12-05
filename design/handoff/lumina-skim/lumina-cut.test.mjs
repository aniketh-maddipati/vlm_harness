// node lumina-cut.test.mjs — the cut statement's page twin against the shared cases (lumina-cut.cases.json), the same
// file CutStatementTests.swift reads, so the page and the Mac read, print and place every case alike.
import fs from 'node:fs'; import {createRequire} from 'node:module';
const C = createRequire(import.meta.url)('./lumina-cut.js');
const fx = JSON.parse(fs.readFileSync(new URL('./lumina-cut.cases.json', import.meta.url)));
let bad = 0, n = 0;
const eq = (name, a, b) => { n++; const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) { bad++; console.log('FAIL', name, '\n got ', JSON.stringify(a), '\n want', JSON.stringify(b)); } };

for (const t of fx.roundtrip) {
  const r = C.parse(t); eq('reads: ' + JSON.stringify(t).slice(0, 60), r.error ?? null, null);
  if (r.ok) { eq('prints back exactly', C.print(r.cut), t); eq('parse ∘ print is the same value', C.parse(C.print(r.cut)).cut, r.cut); }
}
for (const t of fx.normalize) { const r = C.parse(t.in); eq('normalises ' + JSON.stringify(t.in).slice(0, 50), r.ok ? C.print(r.cut) : r.error, t.out); }
for (const t of fx.refuse) { const r = C.parse(t.text); eq('refuses ' + JSON.stringify(t.text).slice(0, 50), r.ok ? 'read' : r.error, t.error); }
for (const t of fx.timeline) {
  const c = C.parse(t.text).cut;
  eq('timeline', C.timeline(c).map(p => [p.shot.id, p.start, p.frames]), t.shots);
  eq('length', C.length(c), t.length);
}
for (const t of fx.frames) eq('frames ' + t.us, C.frames({fps: {num: t.fps[0], den: t.fps[1]}}, t.us), t.frames);
for (const [s, us] of fx.micros) eq('micros ' + s, C.micros(s), us);
{ // a frame's time and back is the same frame, at every rate the cases use
  let ok = true;
  for (const [num, den] of [[24000, 1001], [30000, 1001], [60000, 1001], [25, 1], [50, 1], [120000, 1001]])
    for (const f of [0, 1, 2, 23, 24, 1000, 86313, 431568]) { const c = {fps: {num, den}}; if (C.frames(c, C.microsAtFrame(c, f)) !== f) ok = false; }
  eq('frame → time → frame', ok, true);
}
{ // the Swift tests run the same file
  const swift = fs.readFileSync(new URL('../../../LuminaLogicTests/CutStatementTests.swift', import.meta.url), 'utf8');
  eq('CutStatementTests.swift reads lumina-cut.cases.json', swift.includes('lumina-cut.cases.json'), true);
}
console.log(bad ? `${bad} of ${n} FAILED` : `ok ${n} checks`);
process.exit(bad ? 1 : 0);
