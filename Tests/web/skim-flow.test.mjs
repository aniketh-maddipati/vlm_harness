// Video's Sort in full rows (2026-12-13, "the same Sort for Video"): the layout functions, read out of the page the way
// skim-grid.test.mjs does. Every clip in its own shape, every row to both edges, scenes running on inside a row, an open
// stack's takes in a tray under it, ↑ ↓ by what is above and below. The page itself: skim-sort-browser.mjs.
//
//   node --test Tests/web/skim-flow.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod } from './skim-export.mjs';

const src = fs.readFileSync(PAGE, 'utf8'), C = {};
for (const f of ['JU', 'JU_GAP', 'JU_SC', 'JU_CAP', 'JU_DROP', 'JU_MAX', 'JU_PINCH', 'MONTHS']) { const m = src.match(new RegExp('static ' + f + ' = ([^;]*);')); assert.ok(m, 'in the page: ' + f); C[f] = new Function('return ' + m[1])(); }
for (const name of ['arOf', 'juRows', 'layJust', 'juNav', 'dayOf', 'juPinch']) {
  const m = src.match(new RegExp('\\n  static ' + name + '\\(([^)]*)\\) \\{')); assert.ok(m, 'in the page: ' + name);
  C[name] = new Function('Component', 'return ' + extractMethod(src, name, 'static ' + name + '(' + m[1] + ') {').replace(/^static /, 'function '))(C);
}
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const shoot = n => { const out = []; while (n > 0) { const k = Math.min(n, 1 + Math.floor(rnd() * 14)); out.push({ar:Array.from({length:k}, () => rnd() < 0.15 ? 9 / 16 : rnd() < 0.1 ? 2.39 : 16 / 9)}); n -= k; } return out; };
const tops = J => J.R.map((r, i) => J.T.filter(t => t.row === i));

test('every row but the last reaches both edges, every clip once, in order, whole', () => {
  for (const n of [1, 2, 7, 40, 300]) for (const W of [360, 900, 1308, 2400]) for (const z of [1, 4, 7]) {
    const secs = shoot(n), ar = secs.flatMap(s => s.ar), J = C.layJust({secs, W, H:C.JU[z], h:700, rail:true}), rows = tops(J), say = n + ' clips, ' + W + ' px, size ' + z;
    assert.equal(J.T.length, n, say); assert.deepEqual(J.T.map(t => t.g), ar.map((_, i) => i), say);
    rows.forEach((r, i) => { assert.equal(r[0].x, 0, say); const end = Math.max(...r.map(t => t.x + t.w)); assert.ok(end <= W + 1, say + ' past the edge'); if (i < rows.length - 1) assert.ok(Math.abs(end - W) <= 1, say + ' row ' + i + ' ends at ' + end); });
    J.T.forEach((t, i) => assert.ok(Math.abs(t.w / t.h - ar[i]) / ar[i] < 0.03, say + ': a clip keeps its shape'));
    for (let i = 1; i < J.R.length; i++) assert.ok(J.R[i].y >= J.R[i - 1].y + J.R[i - 1].h + C.JU_GAP, say + ' rows apart');
  }
});

test('a scene goes on in the same row behind a wider gap with its time over it, or starts the next row lower', () => {
  const J = C.layJust({secs:[3, 3, 3, 2, 1, 1].map(n => ({ar:Array(n).fill(16 / 9)})), W:1308, H:C.JU[2], h:0, rail:true}); let inside = 0;
  J.T.forEach((t, i) => { const p = J.T[i - 1]; if (p && p.row === t.row) { const gap = t.x - p.x - p.w; assert.ok(Math.abs(gap - (t.s !== p.s ? C.JU_SC : C.JU_GAP)) <= 1); if (t.s !== p.s) { inside++; assert.ok(J.caps.some(c => c.s === t.s && c.x === t.x && c.y === t.y - C.JU_CAP), 'its time'); } } });
  assert.ok(inside > 0); J.caps.forEach(c => assert.ok(c.w > 0 && c.x + c.w <= 1309));
  const narrow = C.layJust({secs:[3, 3].map(n => ({ar:Array(n).fill(16 / 9)})), W:340, H:C.JU[4], h:0, rail:false}); assert.deepEqual([...new Set(narrow.caps.map(c => c.s))], [0, 1], 'without the rail every scene says its time');
});

test('few clips grow until they fill the screen, never past it; many keep the size asked for', () => {
  for (const n of [1, 3, 6, 12]) { const J = C.layJust({secs:[{ar:Array(n).fill(16 / 9)}], W:1308, H:C.JU[3], h:700, auto:true, rail:true}); assert.ok(J.H >= C.JU[3] && J.H <= C.JU_MAX); assert.ok(J.height - 26 <= 700, n + ' clips'); }
  const J = C.layJust({secs:shoot(200), W:1308, H:C.JU[3], h:700, auto:true, rail:true}); assert.ok(Math.abs(J.H / C.JU[3] - 1) <= 0.11);
});

test('an open stack: its takes in a tray under its row, 14 px apart at least; nothing in that row or above it moves', () => {
  const secs = k => [{ar:Array(4).fill(16 / 9)}, {ar:Array(9 + k).fill(16 / 9)}, {ar:Array(12).fill(16 / 9)}];
  for (const n of [1, 3, 9, 20]) for (let g = 0; g < 13; g++) {
    const at = g < 4 ? [{ar:Array(4 + n).fill(16 / 9)}, ...secs(0).slice(1)] : secs(n), A = C.layJust({secs:secs(0), W:1308, H:150, h:0, rail:true, fix:true}), B = C.layJust({secs:at, W:1308, H:150, h:0, rail:true, fix:true, open:{g, n}});
    const row = A.T[g].row; A.T.forEach((t, i) => { const u = B.T[i > g ? i + n : i]; assert.equal(u.x, t.x); assert.equal(u.w, t.w); if (t.row <= row) assert.equal(u.y, t.y, 'above stays'); else assert.ok(u.y > t.y, 'below goes down'); });
    const q = B.tray, takes = B.T.slice(g + 1, g + 1 + n); assert.ok(q.x >= 0 && q.x + q.w <= 1308 + 5);
    takes.forEach((t, i) => { assert.ok(t.x >= q.x + 11 && t.x + t.w <= q.x + q.w - 10 && t.y >= q.y + 11 && t.y + t.h <= q.y + q.h, n + ' takes, inside the tray'); const p = takes[i - 1]; if (p) assert.ok(p.y === t.y ? t.x - p.x - p.w >= 13 : t.y - p.y - p.h >= 14); });
    const next = B.R.find(r => !r.tray && r.y > B.T[g].y); if (next) assert.ok(next.y >= q.y + q.h, 'the next row is under the tray');
  }
});

test('↑ ↓ go to the clip above or below, into an open stack and out of it; at the ends they stay', () => {
  const J = C.layJust({secs:[{ar:Array(30).fill(16 / 9)}], W:1308, H:150, h:0, rail:true, fix:true, open:{g:8, n:4}});
  J.T.forEach(t => { const d = C.juNav(J, t.g, 1), u = C.juNav(J, t.g, -1); assert.equal(J.T[d].row, Math.min(J.R.length - 1, t.row + 1)); assert.equal(J.T[u].row, Math.max(0, t.row - 1)); });
  assert.ok(C.juNav(J, 8, 1) > 8 && C.juNav(J, 8, 1) <= 12, 'down into the tray'); assert.equal(C.juNav(null, 3, 1), 3);
});

test('sizes: taller each step; the pinch adds up, carries what is left on, and only stretches at the smallest', () => {
  for (let i = 2; i < C.JU.length; i++) assert.ok(C.JU[i] > C.JU[i - 1] * 1.15); const P = C.JU_PINCH;
  assert.equal(C.juPinch(3, P * 0.9).i, 3); assert.equal(C.juPinch(3, P * 1.5).i, 4); assert.ok(Math.abs(C.juPinch(3, P * 1.5).acc - P * 0.5) < 1e-9); assert.equal(C.juPinch(3, -P * 1.2).i, 2); assert.equal(C.juPinch(1, -5).i, 1);
  assert.equal(C.dayOf('2026-06-03T05:12:00'), 'Jun 3'); assert.equal(C.dayOf(''), '');
  assert.equal(C.arOf({w:1080, h:1920}), 1080 / 1920); assert.equal(C.arOf({}), 16 / 9);
});
