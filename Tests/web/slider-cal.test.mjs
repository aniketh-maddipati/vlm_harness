// Every slider either page shows has a measured track (calibration v2: Tools/videoeval/sliders/cal2.py, docs/video/SLIDERS.md).
// The pages' own code is read out of them and run here: Edit v23's slider lists and cal(k), Skim v3's panel lists, gsSpecOf and
// cal(k) per base (S-Log3, HLG, Rec.709), and the blocks Scripts/slider_calibration.py writes.
//
//   node --test Tests/web/slider-cal.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const EDIT = path.join(ROOT, 'design/handoff/lumina-cull/Lumina Edit v23.dc.html');
const SKIM = path.join(ROOT, 'design/handoff/lumina-skim/Lumina Skim v3.dc.html');
const CALJ = JSON.parse(fs.readFileSync(path.join(ROOT, 'Tools/videoeval/sliders/calibration.json'), 'utf8'));

// the lines of src from the one starting with `from` up to (not including) the one starting with `to`
const span = (src, from, to) => { const a = src.indexOf('\n' + from); assert.ok(a > 0, 'page has ' + from); const b = src.indexOf('\n' + to, a + 1); assert.ok(b > a, 'page has ' + to); return src.slice(a + 1, b + 1); };
const line = (src, re) => { const m = src.match(re); assert.ok(m, 'page has ' + re); return m[0]; };

function editPage() {
  const src = fs.readFileSync(EDIT, 'utf8');
  const statics = ['SL', 'COLS', 'TABS', 'COLSPEC', 'CURVE', 'DETAIL', 'VIG', 'EFX', 'MK', 'MLOC', 'GREG', 'GRADE', 'GMORE', 'GWHEEL', 'ALLS'].map(n => line(src, new RegExp('^  static ' + n + ' = .*;$', 'm'))).join('\n');
  const body = [statics, line(src, /^ {2}spec\(k\)\{.*\}$/m), line(src, /^ {2}calAt\(K,x,a,b\)\{.*\}$/m), span(src, '  cal(k){', '  // CAL-BEGIN'), span(src, '  static CAL = ', '  // CAL-END'),
    line(src, /^ {2}pos\(k,v\)\{.*\}$/m), 'clampV(k,v){ return v; }', line(src, /^ {2}fromPos\(k,q\)\{.*\}$/m)].join('\n');
  return new (new Function('return class Component {\n' + body + '\n}')())();
}

function skimPage(base) {
  const src = fs.readFileSync(SKIM, 'utf8');
  const body = [span(src, '  static GS_BASIC = ', '  static COLS = '), line(src, /^ {2}static GS_TONE = .*$/m), line(src, /^ {2}static GS_CURVE = \[.*?\]\];/m),
    line(src, /^ {2}static LK_HUES = .*;$/m), span(src, '  static gsSpecOf(k) {', '  spec(k) {'), line(src, /^ {2}spec\(k\) \{.*\}$/m), span(src, '  calBase(c) {', '  // GS-CAL-BEGIN'),
    span(src, '  static GS_CAL = ', '  // GS-CAL-END'), line(src, /^ {2}calAt\(K,x,a,b\)\{.*\}$/m), line(src, /^ {2}pos\(k,v\)\{.*\}$/m), 'clampV(k,v){ return v; }', line(src, /^ {2}fromPos\(k,q\)\{.*\}$/m),
    // the clip on show and its preview: the base the test asks for
    `p() { return {}; } pvOn() { return ${base !== 'rec709'}; } prof() { return {g:${JSON.stringify({slog3:'S-Log3', hlg:'HLG', rec709:'Rec.709'}[base])}}; }`].join('\n');
  return new (new Function('return class Component {\n' + body + '\n}')())();
}

// Edit: what the panel shows (Light, Balance, Curve, Mixer, Detail, Masks) — every slider spec, the masks' locals included
// but the grade's own (wheels, lightness, Blending, Balance, Lift: Debug only, the stage unfitted, no measured track yet), as in Skim below
const editShown = E => [...new Set([...E.constructor.ALLS.map(x => x[0]), ...E.constructor.MK])].filter(k => !/^grade\./.test(k));
// Skim: every list() can return but the grade's own (wheels, per-zone Luminance, Blending, Balance: the colour-grading session's)
const skimShown = S => { const C = S.constructor, H = C.LK_HUES.map(h => h[0]);
  return [...new Set([...C.GS_TONE, ...C.GS_BAL, ...C.GS_CURVE.map(x => x[0]), ...H.flatMap(h => ['h', 's', 'l'].map(x => 'mix.' + h + '.' + x))])]; };
// shown, but nothing to calibrate on a track (calibration.json notSliders says why)
const EXEMPT = new Set(Object.keys(CALJ.notSliders || {}).map(t => (t.match(/^(\w+) \(/) || [])[1]).filter(Boolean));

function checkTrack(P, k, label) {
  const C = P.cal(k), sp = P.spec(k);
  assert.ok(C, `${label} ${k}: has a measured track`);
  const K = C.curve, [, , mn, mx, , rest] = sp;
  assert.deepEqual(K[0], [0, mn], `${label} ${k}: the track starts at its minimum`);
  assert.deepEqual(K[K.length - 1], [1, mx], `${label} ${k}: the track ends at its maximum`);
  for (let i = 1; i < K.length; i++) assert.ok(K[i][0] > K[i - 1][0] && K[i][1] > K[i - 1][1], `${label} ${k}: the curve rises (${JSON.stringify(K.slice(i - 1, i + 1))})`);
  assert.ok(C.keyStep > 0 && C.keyStep <= 1 / 40 + 1e-9, `${label} ${k}: a key step is at most 1/40 of the track (${C.keyStep})`);
  assert.ok(C.dragGain > 0 && C.dragGain <= 1, `${label} ${k}: drag gain in (0, 1] (${C.dragGain})`);
  if (rest != null) { const q0 = k === 'wb' ? Math.log(rest / mn) / Math.log(mx / mn) : (rest - mn) / (mx - mn); assert.ok(Math.abs(P.pos(k, rest) - q0) < 2e-3, `${label} ${k}: rest keeps its place (${P.pos(k, rest)} vs ${q0})`); }
  for (let i = 0; i <= 20; i++) { const v = mn + (mx - mn) * i / 20; assert.ok(Math.abs(P.fromPos(k, P.pos(k, v)) - v) <= (mx - mn) * 1e-6, `${label} ${k}: fromPos undoes pos at ${v}`); }
}

test('Stills (Edit v23): every slider it shows has a track', () => {
  const E = editPage(), keys = editShown(E).filter(k => !EXEMPT.has(k));
  assert.ok(keys.length >= 40, 'Edit shows its sliders: ' + keys.length);
  for (const k of keys) checkTrack(E, k, 'Edit');
});

for (const base of ['slog3', 'hlg', 'rec709']) test(`Skim v3 (${base}): every slider it shows has a track`, () => {
  const S = skimPage(base), keys = skimShown(S).filter(k => !EXEMPT.has(k));
  assert.ok(keys.length >= 37, 'Skim shows its sliders: ' + keys.length);
  assert.equal(S.calBase(S.p()), base, 'the clip picks its base');
  for (const k of keys) checkTrack(S, k, 'Skim ' + base);
});

test('a slider measured per base takes its own base\'s track', () => {
  const per = Object.entries(CALJ.pages.skim.sliders).filter(([, s]) => s.bases);
  for (const [k, s] of per) for (const b of Object.keys(s.bases)) {
    const P = skimPage(b), K = P.cal(k).curve, mid = s.bases[b].curve[Math.floor(s.bases[b].curve.length / 2)];
    assert.ok(K.some(x => Math.abs(x[0] - mid[0]) < 0.05 && x[1] === mid[1]) || Math.abs(P.pos(k, mid[1]) - mid[0]) < 0.05, `${k} ${b}: its own curve`);
  }
});

test('the pages carry calibration.json as Scripts/slider_calibration.py writes it', () => {
  const out = execFileSync('python3', [path.join(ROOT, 'Scripts/slider_calibration.py'), '--check'], {encoding: 'utf8'});
  assert.match(out, /stills: same as/); assert.match(out, /skim: same as/);
});
