// Layout as maths (canvas plan 1.2): the functions in the page place the Clips and Scenes tiles with no DOM.
//   node --test Tests/web/skim-layout.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { loadLayout, groupsOf, NAMES } from './skim-layout.mjs';

const { Component: L, sources } = loadLayout();

// The page's layout before 1.2, word for word (tileGeo, sceneGrid and the Clips windowing in renderVals), so the
// functions that replaced it are held to the same numbers.
function oldGeo(vw, cw, z1){
  const z = z1 || 1, gy = Math.round(20 * Math.min(1, z + 0.2)), gx = Math.round(18 * Math.min(1, z + 0.2));
  const pad = Math.min(40, Math.max(16, vw * 0.022)), W = Math.max(200, (cw ? cw : vw) - 2 * pad), tmin = Math.min(W, Math.round(272 * z));
  const cols = Math.max(1, Math.floor((W + gx) / (tmin + gx))), tw = (W - (cols - 1) * gx) / cols, fh = (tw - 6) / 4 * 9 / 16;
  const th = 2 * fh + 2 + 7 + 18 + 7 + 20; return {cols, tw, th, gy, gx, pitch:th + gy};
}
function oldSceneGrid(vw){ const pad = Math.min(40, Math.max(16, vw * 0.022)), W = Math.max(250, vw - 2 * pad), cols = Math.max(1, Math.floor((W + 22) / 272)), tw = (W - (cols - 1) * 22) / cols; return {cols, tw}; }
function oldSecs(geo, scTop, scH, groups, cur){
  const vTop = scTop - scH, vBot = scTop + 2 * scH; let y = 10; const out = [];
  for (const g of groups.filter(g => g.n)){
    const bndOk = g.i > 0;
    const rows = Math.ceil(g.n / geo.cols), gTop = y + (bndOk ? 44 : 0) + 6 + 26 + 12; y = gTop + rows * geo.pitch - geo.gy + 10;
    let r0 = Math.max(0, Math.floor((vTop - gTop) / geo.pitch)), r1 = Math.min(rows, Math.ceil((vBot - gTop) / geo.pitch));
    const ci = cur && cur.gi === g.i ? cur.k : -1; if (ci >= 0) { const cr = Math.floor(ci / geo.cols); r0 = r1 > r0 ? Math.min(r0, Math.max(0, cr - 2)) : Math.max(0, cr - 2); r1 = Math.max(r1, Math.min(rows, cr + 3)); }
    if (r1 <= r0) { r0 = rows; r1 = rows; }
    const padT = r1 > r0 ? r0 * geo.pitch : Math.max(0, rows * geo.pitch - geo.gy), padB = r1 > r0 ? (rows - r1) * geo.pitch : 0;
    out.push({gi:g.i, r0, r1, padT:Math.round(padT), padB:Math.round(padB)});
  }
  return out;
}
const rng = seed => { let s = seed >>> 0; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; };
const median = a => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];

test('the functions are pure: no DOM, no state, no clock, no randomness in their source', () => {
  for (const n of NAMES){
    assert.doesNotMatch(sources[n], /\bthis\b|document|window|\bDate\b|Math\.random|performance|querySelector|getBoundingClientRect|clientWidth/, n);
  }
});

test('clips geometry equals the page before 1.2 across window sizes and zooms', () => {
  const r = rng(1);
  for (let k = 0; k < 2000; k++){
    const vw = 320 + Math.floor(r() * 3200), cw = r() < 0.3 ? 0 : vw - Math.floor(r() * 16), z = [0.35, 0.5, 0.75, 1, 1.4, 2, 3][Math.floor(r() * 7)];
    const a = oldGeo(vw, cw, z), b = L.layGeo({vw, cw, z});
    for (const f of ['cols', 'tw', 'th', 'gy', 'gx', 'pitch']) assert.equal(b[f], a[f], f + ' at ' + JSON.stringify({vw, cw, z}));
    assert.ok(Math.abs(b.pad * 2 + b.cols * b.tw + (b.cols - 1) * b.gx - Math.max(200 + 2 * b.pad, cw || vw)) < 1e-6, 'tiles fill the width');
    const s = oldSceneGrid(vw), t = L.laySceneGeo({vw});
    assert.equal(t.cols, s.cols); assert.equal(t.tw, s.tw);
  }
});

test('clips windowing (rows laid out, spacers) equals the page before 1.2', () => {
  const r = rng(2);
  for (let k = 0; k < 1500; k++){
    const vw = 600 + Math.floor(r() * 2400), z = 0.4 + r() * 2, n = 1 + Math.floor(r() * 700), sc = 1 + Math.floor(r() * Math.min(n, 60));
    const groups = groupsOf(n, sc, k + 1); if (r() < 0.2) groups[Math.floor(r() * groups.length)].n = 0;
    const geo = L.layGeo({vw, z}), h = 400 + Math.floor(r() * 1200), top = Math.floor(r() * 30000);
    const live = groups.filter(g => g.n), cg = live[Math.floor(r() * live.length)], cur = r() < 0.7 && cg ? {gi:cg.i, k:Math.floor(r() * cg.n)} : null;
    const want = oldSecs(geo, top, h, groups, cur), got = L.layClips({geo, top, h, groups, cur, rects:false}).secs;
    assert.equal(got.length, want.length);
    got.forEach((s, i) => { for (const f of ['gi', 'r0', 'r1', 'padT', 'padB']) assert.equal(s[f], want[i][f], f); });
  }
});

test('clips rects: every clip once when the window is everything, in order, on the grid, never overlapping', () => {
  const groups = groupsOf(500, 23), all = L.layout({lv:1, z:1, win:{vw:1440, cw:1440, top:0, h:1e7}, groups});
  assert.equal(all.rects.length, 500);
  const geo = all.geo; let i = 0;
  for (const g of groups) for (let k = 0; k < g.n; k++, i++){
    const t = all.rects[i], sec = all.secs.find(s => s.gi === g.i);
    assert.equal(t.g, g.i); assert.equal(t.k, k);
    assert.ok(Math.abs(t.x - (geo.pad + (k % geo.cols) * (geo.tw + geo.gx))) < 1e-9);
    assert.ok(Math.abs(t.y - (sec.top + Math.floor(k / geo.cols) * geo.pitch)) < 1e-9);
    assert.ok(t.x >= geo.pad - 1e-9 && t.x + t.w <= 1440 - geo.pad + 1e-6, 'inside the side padding');
    assert.ok(t.y + t.h <= all.height);
  }
  for (let a = 1; a < all.rects.length; a++){ const p = all.rects[a - 1], q = all.rects[a]; assert.ok(q.y > p.y - 1e-9 && (q.y > p.y + p.h - 1e-9 || q.x >= p.x + p.w - 1e-9), 'tiles do not overlap'); }
  // sections stack: each grid starts below the one before
  for (let a = 1; a < all.secs.length; a++) assert.ok(all.secs[a].y >= all.secs[a - 1].top + all.secs[a - 1].rows * geo.pitch - geo.gy);
});

test('clips rects: a window gives only tiles near it, and all the tiles on screen', () => {
  const groups = groupsOf(500, 12), full = L.layClips({vw:1440, z:1, top:0, h:1e7, groups}), h = 800;
  for (const top of [0, 500, 2500, 6000, full.height - h]){
    const w = L.layClips({vw:1440, z:1, top, h, groups});
    assert.ok(w.rects.length < 500 && w.rects.length > 0);
    assert.equal(w.height, full.height);
    for (const t of w.rects) assert.ok(t.y + t.h > top - h - w.geo.pitch && t.y < top + 2 * h + w.geo.pitch, 'near the window');
    const onScreen = full.rects.filter(t => t.y + t.h > top && t.y < top + h);
    for (const t of onScreen) assert.ok(w.rects.some(q => q.g === t.g && q.k === t.k && q.x === t.x && q.y === t.y), 'tile on screen is laid out');
  }
});

test('scenes rects: n tiles on the grid, windowed, and the same for the same input', () => {
  const a = L.layout({lv:0, win:{vw:1440, top:0, h:0}, groups:groupsOf(500, 500), head:40});
  assert.equal(a.rects.length, 500); assert.equal(a.geo.cols, 5);
  a.rects.forEach((t, g) => { assert.equal(t.g, g); assert.ok(Math.abs(t.x - (a.geo.pad + (g % 5) * (a.geo.tw + 22))) < 1e-9); assert.ok(Math.abs(t.y - (58 + Math.floor(g / 5) * a.geo.pitch)) < 1e-9); });
  assert.ok(Math.abs(a.geo.ph - a.geo.tw * 9 / 16) < 1e-9);
  const w = L.layScenes({vw:1440, n:500, head:40, top:3000, h:800});
  assert.ok(w.rects.length > 0 && w.rects.length < 100); assert.equal(w.height, a.height);
  for (const t of a.rects.filter(t => t.y + t.h > 3000 && t.y < 3800)) assert.ok(w.rects.some(q => q.g === t.g && q.y === t.y));
  assert.deepEqual(L.layout({lv:0, win:{vw:1440, top:0, h:0}, groups:groupsOf(500, 500), head:40}), a);
  const g12 = groupsOf(500, 12), o = {lv:1, z:0.8, win:{vw:1728, cw:1713, top:1200, h:900}, groups:g12, cur:{gi:3, k:5}};
  assert.deepEqual(L.layout(o), L.layout(JSON.parse(JSON.stringify(o))));
  assert.equal(L.layout({lv:0, win:{vw:1440}, groups:[]}).rects.length, 0);
  assert.equal(L.layout({lv:1, win:{vw:1440, h:800}, groups:[]}).rects.length, 0);
});

test('hit: a point inside a tile finds it, a point in a gap finds nothing', () => {
  const a = L.layClips({vw:1440, z:1, top:0, h:1e7, groups:groupsOf(60, 3)}), t = a.rects[17];
  assert.equal(L.layHit(a.rects, t.x + 1, t.y + 1), t);
  assert.equal(L.layHit(a.rects, t.x + t.w + a.geo.gx / 2, t.y + 1), null);
  assert.equal(L.layHit(a.rects, t.x + 1, t.y + t.h + a.geo.gy / 2), null);
  assert.equal(L.layHit(a.rects, 2, 2), null);
});

// Node's clock on this machine, not a browser's: the budget in CANVAS.md is 2 ms for 500 clips.
test('500 clips lay out in under 2 ms (Node)', () => {
  const pre = {a:groupsOf(500, 12), b:groupsOf(500, 500)};
  const timed = {
    'clips, every one of 500 (12 scenes)': () => L.layout({lv:1, z:1, win:{vw:1440, cw:1440, top:0, h:1e7}, groups:pre.a}),
    'clips, window of 900 px in 500 (12 scenes)': () => L.layout({lv:1, z:1, win:{vw:1440, cw:1440, top:2400, h:900}, groups:pre.a, cur:{gi:4, k:9}}),
    'clips, 500 scenes of one clip': () => L.layout({lv:1, z:1, win:{vw:1440, cw:1440, top:0, h:1e7}, groups:pre.b}),
    'scenes, 500 tiles': () => L.layout({lv:0, win:{vw:1440, top:0, h:0}, groups:pre.b}),
  };
  for (const name of Object.keys(timed)){
    const f = timed[name]; for (let i = 0; i < 300; i++) f();
    const ms = []; let worst = 0;
    for (let i = 0; i < 400; i++){ const t = performance.now(); f(); const d = performance.now() - t; ms.push(d); if (d > worst) worst = d; }
    const med = median(ms);
    console.log(`layout ${name}: median ${med.toFixed(4)} ms, slowest of 400 ${worst.toFixed(4)} ms (Node ${process.version})`);
    assert.ok(med < 2, name + ' median ' + med.toFixed(3) + ' ms');
  }
});

// ---- the Viewer's row: the clip you are on comes first ----
import fs from 'node:fs';
import { PAGE, extractMethod } from './skim-export.mjs';
const rowFit = new Function('return function ' + extractMethod(fs.readFileSync(PAGE, 'utf8'), 'rowFit', 'rowFit(n, W, H) {'))();
// the window as the page works it out: the width left of the facts column, the height under the bars
const pageSrc = fs.readFileSync(PAGE, 'utf8');
const viewPlan = new Function('return function ' + extractMethod(pageSrc, 'viewPlan', 'static viewPlan(vw, vh) {').replace(/^static /, ''))();
const room = (vw, vh) => { const p = viewPlan(vw, vh); return [p.W, p.H]; };

test('Viewer: the current clip always keeps its full size; neighbours only take room left beside it', () => {
  for (const [vw, vh] of [[720, 900], [800, 600], [1024, 640], [1180, 760], [1280, 800], [1440, 900], [1512, 982], [1728, 1117], [1920, 1080], [2560, 1440], [3008, 1692], [3440, 1440]])
    for (const n of [1, 2, 3, 5, 9]) {
      const [W, H] = room(vw, vh), alone = Math.floor(Math.min(W, Math.max(160, H) * 16 / 9)), f = rowFit(n, W, H);
      assert.equal(f.wc, alone, `${vw}x${vh}, ${n} clips: ${f.wc} of ${alone}`);
      assert.ok(f.wc <= alone, 'never taller than the room');
      assert.ok(f.wc + (f.k - 1) * (f.wo + f.gap) <= W, `${vw}x${vh}, ${n} clips: the row fits the width`);
      assert.ok(f.k >= 1 && f.k <= Math.min(n, 7));
    }
});

test('Viewer: bigger than before on the common windows (it was 639, 925 and 1320 px wide)', () => {
  assert.ok(rowFit(3, ...room(1440, 900)).wc >= 840);
  assert.ok(rowFit(3, ...room(1920, 1080)).wc >= 1160);   // 1244 until the sound lane grew to 88 px (345)
  assert.ok(rowFit(3, ...room(2560, 1440)).wc >= 1740);
});

test('Viewer: neighbours are shown only at a useful size, and never wider than half the current clip', () => {
  for (const [vw, vh] of [[1024, 640], [1440, 900], [1920, 1080], [2560, 1440], [3440, 1440]]) {
    const f = rowFit(9, ...room(vw, vh));
    if (f.k > 1) { assert.ok(f.wo >= 160, `${vw}: ${f.wo}`); assert.ok(f.wo >= f.wc * 0.19, `${vw}: a fifth of the current one`); assert.ok(f.wo <= f.wc * 0.5 + 1, `${vw}: ${f.wo} beside ${f.wc}`); }
  }
  assert.deepEqual(rowFit(1, ...room(1440, 900)).k, 1);
  assert.equal(rowFit(5, 360, 300).k, 1, 'no room beside it: alone');
  assert.equal(rowFit(5, 360, 520).wc, 360);
});

test('Viewer in a narrow window: the facts go under the picture when that makes it a quarter wider', () => {
  const pic = (vw, vh) => rowFit(3, ...room(vw, vh)).wc;
  // narrow and tall: under it, and the picture has the window's width (it was 360 wide beside the facts)
  assert.equal(viewPlan(720, 900).stack, true); assert.equal(viewPlan(720, 900).cols, 'minmax(0,1fr)'); assert.equal(pic(720, 900), 668);   // what the height leaves, (900 − 524) × 16 / 9, since the sound lane grew to 88 px (345); 680 is the width less the 20 px gutters
  assert.equal(viewPlan(800, 1000).stack, true); assert.ok(pic(800, 1000) >= 760);
  // wide enough, or too short for it to help: beside it, as before
  for (const [vw, vh] of [[1024, 640], [1180, 760], [1280, 800], [1440, 900], [1920, 1080], [2560, 1440], [800, 600]]) { assert.equal(viewPlan(vw, vh).stack, false, vw + 'x' + vh); assert.equal(viewPlan(vw, vh).cols, 'minmax(0,1fr) minmax(240px,300px)'); }
  assert.equal(pic(800, 600), 312, 'a short window is limited by its height either way');   // (600 − 424) × 16 / 9
  assert.equal(pic(1440, 900), 846, 'full size: no neighbour takes width from it');   // (900 − 424) × 16 / 9; 924 until the sound lane grew (345)
  // the rail's share grows with the window (300 px up to 1000 wide, 440 from 1467): where the width is what limits the
  // picture, it gives that strip to the sliders. One gutter (2026-12-06): 20 px at each edge and between picture and rail
  assert.equal(viewPlan(1440, 964).W, 1440 - 2 * 20 - 20 - 432, '1440: the rail takes 432'); assert.equal(pic(1440, 964), 948, 'the Viewer at 1440 × 900 (the page adds the dock\'s 64): 948 wide, it was 1038');
  assert.equal(viewPlan(1024, 640).W, 1024 - 2 * 20 - 20 - 307, '1024: 307'); assert.equal(viewPlan(900, 640).W, 900 - 2 * 20 - 20 - 300, '900: 300, the least');
  // under the picture, 100 px of height are kept for the name and the mark buttons
  assert.equal(viewPlan(720, 900).H, 900 - 524); assert.equal(viewPlan(1440, 900).H, 900 - 424);
  // never smaller than it would be beside the facts
  for (let vw = 640; vw <= 1600; vw += 20) for (const vh of [600, 800, 900, 1100]) { const p = viewPlan(vw, vh), padX = 20; const rail = Math.round(Math.max(300, Math.min(440, vw * 0.3))), side = Math.min(Math.max(280, vw - 2 * padX - 20 - rail), Math.max(160, vh - 424) * 16 / 9); assert.ok(Math.min(p.W, Math.max(160, p.H) * 16 / 9) >= side - 0.01, vw + 'x' + vh); }
  assert.match(pageSrc, /data-screen-label="Clip" style="[^"]*grid-template-columns:\{\{ lv2Cols \}\};(?:grid-template-rows:\{\{ lv2Rows \}\};)?align-content:start;/);
  // the three levels and mvp: the plan alone; the one grid (video/skim-condensed): the phone layout at 640 and under,
  // the plan above it with the dock's height taken from the picture's room
  assert.ok(/const vp = Component\.viewPlan\(st\.vw, st\.vh\), W = vp\.W, Hh = vp\.H; vals\.lv2Cols = vp\.cols;/.test(pageSrc)
    || /vp = narrow \? null : Component\.viewPlan\(st\.vw, st\.vh - this\.dockH\(\)(?: [-+] \d+)?\)[^;]*W = narrow \? [^:]+: vp\.W[^;]*: Math\.max\(st\.vh <= 500 \? 130 : 0, vp\.H\); if \(vp\) vals\.lv2Cols = vp\.cols;/.test(pageSrc));
});

test('Viewer beside the info: the info column starts where the picture ends, and the mark buttons sit over it', () => {
  assert.match(pageSrc, /if \(side\) vals\.lv2Cols = fit\.wc \+ 'px minmax\(240px,1fr\)';/);
  // (the minimal page has no wells over the info: there the info starts level with the picture, row 1)
  // 367: the sound dock has the grid's third row; the info takes it too only where the dock stays under the picture
  assert.match(pageSrc, /side \? \{lv2Rows:'auto minmax\(0,1fr\)' \+ \(sr \? ' auto' : ''\), topCol:'2', picRow:'1 \/ span 2', infoCol:'2', infoRow:\(mini \? '1' : '2'\) \+ ' \/ span ' \+ \(\(mini \? 2 : 1\) \+ \(sr && !wide \? 1 : 0\)\), sdRow:'3', sdCol:wide \? '1 \/ -1' : '1'\}/);
  assert.match(pageSrc, /data-lumina="viewer-top" style="grid-column:\{\{ topCol \}\};grid-row:1;/);
  for (const g of ["'look', 'Picture'", "'file', 'File'", "'where', 'Where'"]) assert.ok(pageSrc.includes(g), g);
});
