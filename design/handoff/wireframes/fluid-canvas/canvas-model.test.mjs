// node canvas-model.test.mjs            the checks
// node canvas-model.test.mjs --examples every example phrase with the fields it changes from home
// node canvas-model.test.mjs --sync     copy canvas-model.js into the prototype between its markers
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
const here = new URL('.', import.meta.url), M = createRequire(import.meta.url)('./canvas-model.js');
const P = M.sampleShoot(), fails = [];
const ok = (name, f) => { try { f(); console.log('ok   ' + name); } catch (e) { console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n')[0]); fails.push(name); } };
const lay = (phrase, from) => M.now(M.apply(from || M.start(), phrase).history);
const fmt = d => d.map(([k, a, b]) => k + ': ' + JSON.stringify(a) + ' → ' + JSON.stringify(b)).join(' · ');

if (process.argv.includes('--examples')) { for (const ph of M.EXAMPLES) console.log('"' + ph + '"\n    ' + fmt(M.diff(M.HOME, lay(ph))) + '\n    ' + JSON.stringify(lay(ph))); process.exit(0); }

const html = new URL('fluid-canvas-wf.html', here), A = '/*<canvas-model>*/', B = '/*</canvas-model>*/', src = readFileSync(new URL('canvas-model.js', here), 'utf8');
if (process.argv.includes('--sync')) { const h = readFileSync(html, 'utf8'), i = h.indexOf(A), j = h.indexOf(B); assert(i > 0 && j > i, 'markers'); writeFileSync(html, h.slice(0, i + A.length) + '\n' + src + h.slice(j)); console.log('synced'); process.exit(0); }

ok('the shoot: 40 photos, 3 days, 6 rows, 5 stacks, no stack across rows', () => { assert.equal(P.length, 40); assert.equal(new Set(P.map(p => p.row)).size, 6); for (const st of 'abcde') assert.equal(new Set(P.filter(p => p.stack === st).map(p => p.row)).size, 1, st); assert.deepEqual([...new Set(P.map(p => p.day))], [1, 2, 3]); assert.equal(new Set(P.map(p => p.stack).filter(Boolean)).size, 5); });

const WANT = {
  'day 2 by lens': { scope: { day: 2 }, group: 'lens', panels: { axis: false, tray: true } },
  'compare the kept side by side': { scope: { kept: true }, group: 'none', view: 'side', panels: { axis: false, tray: false } },
  'sharpest first, large': { group: 'none', order: 'sharp', view: 'large', panels: { axis: false, tray: false } },
  'retakes together': { scope: { stacked: true }, group: 'stack', stacks: 'open', panels: { axis: false, tray: true } },
  'just the sky ones, two per row': { scope: { sky: true }, cols: 2 },
  'people, larger': { scope: { people: true }, size: 'l' },
  'day 3 kept': { scope: { day: 3, kept: true } },
  'by lens': { group: 'lens', panels: { axis: false, tray: true } },
  'everything by day, smaller': { group: 'day', size: 's' },
  'day 1 open stacks, hide tray': { scope: { day: 1 }, stacks: 'open', panels: { axis: true, tray: false } },
};
ok('ten example phrases', () => assert.deepEqual(Object.keys(WANT), M.EXAMPLES));
for (const ph of M.EXAMPLES) ok('"' + ph + '" writes the layout', () => { const r = M.apply(M.start(), ph); assert.deepEqual(r.parsed.unknown, []); assert.deepEqual(M.now(r.history), { ...M.HOME, ...WANT[ph] }); });

ok('every photo is placed exactly once, in every example', () => { for (const ph of ['', ...M.EXAMPLES]) { const S = M.solve(lay(ph), P), ids = [...S.rest];
  for (const g of S.groups) { ids.push(...g.ids); for (const u of Object.values(g.under)) ids.push(...u); } assert.deepEqual(ids.sort((a, b) => a - b), P.map(p => p.id), ph); } });
ok('every example shows something', () => { for (const ph of M.EXAMPLES) assert(M.solve(lay(ph), P).n > 0, ph); });
ok('a phrase that names photos is a new question; one that does not refines', () => {
  const a = M.apply(M.start(), 'day 2 by lens').history, b = M.apply(a, 'sharpest first').history, c = M.apply(b, 'kept').history;
  assert.deepEqual(M.diff(M.now(a), M.now(b)), [['order', 'time', 'sharp']]); assert.deepEqual(M.now(c), { ...M.HOME, scope: { kept: true } }); });
ok('apply pushes, esc pops, and its inverse puts it back', () => {
  let h = M.start(); const seen = [M.now(h)]; for (const ph of M.EXAMPLES.slice(0, 5)) { h = M.apply(h, ph).history; seen.push(M.now(h)); }
  assert.equal(h.at, 5); for (let i = 4; i >= 0; i--) { h = M.back(h); assert.deepEqual(M.now(h), seen[i]); }
  assert.deepEqual(M.now(h), M.HOME); assert.equal(M.back(h).at, 0); for (let i = 1; i <= 5; i++) { h = M.forward(h); assert.deepEqual(M.now(h), seen[i]); } });
ok('back to where I was is one step from any depth', () => { let h = M.start(); for (const ph of M.EXAMPLES) h = M.apply(h, ph).history; assert.deepEqual(M.now(M.home(h)), M.HOME); assert.equal(M.home(h).steps.length, h.steps.length); });
ok('a new phrase after going back drops the steps ahead', () => { let h = M.start(); h = M.apply(h, 'day 2').history; h = M.apply(h, 'by lens').history; h = M.back(h); h = M.apply(h, 'larger').history; assert.equal(h.steps.length, 3); assert.equal(h.at, 2); });
ok('a word it does not know changes nothing', () => { const h = M.start(), r = M.apply(h, 'moody'); assert.equal(r.changed, false); assert.equal(r.history, h); assert.deepEqual(r.parsed.unknown, ['moody']); });
ok('the same phrase twice is one step', () => { const a = M.apply(M.start(), 'day 2').history; assert.equal(M.apply(a, 'day 2').changed, false); });
ok('history is plain data', () => { let h = M.start(); for (const ph of M.EXAMPLES) h = M.apply(h, ph).history; assert.deepEqual(JSON.parse(JSON.stringify(h)), h); });
ok('folded stacks: one cover, the kept frame if there is one', () => { const S = M.solve(M.HOME, P), g = S.groups[0]; assert.deepEqual(g.under[4], [3, 5]); assert(!g.ids.includes(3)); });
ok('sharpest first, large: the lead is the sharpest photo', () => { const S = M.solve(lay('sharpest first, large'), P), top = P.slice().sort((a, b) => b.sharp - a.sharp)[0]; assert.equal(S.lead, top.id); assert.equal(S.groups.length, 1); });
ok('slots: every photo has one, inside the canvas, none on top of another, at 900 and 340 px', () => { for (const w of [900, 340]) for (const ph of ['', ...M.EXAMPLES]) {
  const X = M.slots(M.solve(lay(ph), P), { w, h: 420, left: 14 }), T = Object.entries(X.tiles); assert.equal(T.length, 40, ph);
  for (const [id, a] of T) { assert(a.x >= 14 && a.x + a.w <= 14 + w + 12 && a.y + a.h <= X.height && a.w > 0, ph + ' #' + id + ' ' + JSON.stringify(a)); if (a.role === 'under') continue;
    for (const [jd, b] of T) if (jd > id && b.role !== 'under' && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) assert.fail(ph + ' @' + w + ': ' + id + ' overlaps ' + jd); }
  assert.deepEqual(JSON.parse(JSON.stringify(X)), X); } });
ok('slots: going back gives the same slots to the pixel', () => { const box = { w: 700, h: 420, left: 14 }, a = M.slots(M.solve(M.HOME, P), box); let h = M.apply(M.start(), 'retakes together').history; h = M.back(h); assert.deepEqual(M.slots(M.solve(M.now(h), P), box), a); });
ok('home is the page as it is: its own rows, in time order, stacks folded, axis and tray', () => { const S = M.solve(M.HOME, P); assert.equal(S.groups.length, 6); assert(S.groups.every(g => g.key.startsWith('row:'))); assert.equal(S.rest.length, 0); });
ok('the ask grammar\'s ops: view + group write a step, their undo ops pop it', () => { const h0 = M.start(), ids = P.filter(p => p.day === 2).map(p => p.id);
  const r = M.applyOps(h0, [{ op: 'view', ids }, { op: 'group', by: 'lens' }], 'day 2 by lens'); assert(r.changed); assert.deepEqual(M.now(r.history), { ...M.HOME, scope: { ids }, group: 'lens', panels: { axis: false, tray: true } });
  assert.equal(M.solve(M.now(r.history), P).n, 15); const u = M.applyOps(r.history, [{ op: 'group', restore: true }, { op: 'view', restore: true }]); assert.deepEqual(M.now(u.history), M.HOME);
  assert.equal(M.applyOps(h0, [{ op: 'keep', ids: [1] }]).changed, false); assert.equal(M.solve(M.now(M.applyOps(h0, [{ op: 'group', by: 'body' }], 'by camera').history), P).groups.length, 2); });
ok('every criterion works as a filter, as rows and as an order; every photo is still placed once', () => { const all = P.map(p => p.id).join();
  for (const k of Object.keys(M.CRIT)) { const v = M.CRIT[k].get(P.find(p => M.CRIT[k].get(p) != null) || P[0]);
    for (const L of [{ ...M.HOME, scope: { [k]: typeof v === 'boolean' ? true : typeof v === 'number' ? { min: v } : v } }, { ...M.HOME, group: k }, { ...M.HOME, group: 'none', order: k }, { ...M.HOME, group: 'none', order: '-' + k }]) {
      const S = M.solve(L, P), ids = [...S.rest]; for (const g of S.groups) { ids.push(...g.ids); for (const u of Object.values(g.under)) ids.push(...u); }
      assert.equal(ids.sort((a, b) => a - b).join(), all, k + ' ' + JSON.stringify(L.scope) + L.group + L.order); assert(S.n > 0, k); assert(S.groups.every(g => g.label), k); M.slots(S, { w: 700, h: 400 }); } } });
ok('group by X, order by Y, within filter Z: one layout', () => { const L = { ...M.HOME, scope: { day: 2, sky: true }, group: 'iso', order: '-sharp' }, S = M.solve(L, P);
  assert(S.groups.length >= 2 && S.groups.every(g => /ISO/.test(g.label))); assert.equal(S.n, P.filter(p => p.day === 2 && p.sky).length);
  for (const g of S.groups) { const sh = g.ids.map(id => P[id].sharp); assert.deepEqual(sh, sh.slice().sort((a, b) => a - b), 'least detail first under -sharp'); } });
ok('order turns round with -', () => { const a = M.solve({ ...M.HOME, group: 'none', stacks: 'open', order: 'iso' }, P).groups[0].ids, b = M.solve({ ...M.HOME, group: 'none', stacks: 'open', order: '-iso' }, P).groups[0].ids; assert(P[a[0]].iso >= P[a[39]].iso && P[b[0]].iso <= P[b[39]].iso); });
ok('a ranked order is a list with a line, not a set: every photo in scope is there, best match first', () => { const r = M.apply(M.start(), 'like golden light'), L = M.now(r.history), S = M.solve(L, P, { rank: M.sampleRank }), sc = M.sampleRank(L.rank, P);
  assert.deepEqual(L.rank, { by: 'like', q: 'golden light', more: 0 }); assert.equal(L.group, 'none'); assert.deepEqual(S.groups.map(g => g.key), ['rank', 'below']); assert.equal(S.groups[0].ids.length + S.groups[1].ids.length, 40); assert.equal(S.rest.length, 0);
  const run = [...S.groups[0].ids, ...S.groups[1].ids].map(id => sc[id]); assert.deepEqual(run, run.slice().sort((a, b) => b - a)); assert(S.cut > 2 && S.cut < 38 && S.groups[1].dim); assert(S.groups[0].ids.every(id => sc[id] >= 0.5));
  const X = M.slots(S, { w: 700, h: 400 }); assert.equal(X.tiles[S.groups[1].ids[0]].o, 0.45); assert.equal(X.tiles[S.groups[0].ids[0]].o, 1); });
ok('more / fewer move the line; another arranging word ends the ranked order; esc returns', () => { let h = M.apply(M.start(), 'like golden light').history; const c0 = M.solve(M.now(h), P, { rank: M.sampleRank }).cut;
  h = M.apply(h, 'more').history; assert.equal(M.solve(M.now(h), P, { rank: M.sampleRank }).cut, c0 + 3); h = M.apply(h, 'fewer').history; h = M.apply(h, 'fewer').history; assert.equal(M.solve(M.now(h), P, { rank: M.sampleRank }).cut, c0 - 3);
  const g = M.apply(h, 'by lens').history; assert.equal(M.now(g).rank, null); assert.deepEqual(M.now(M.home(g)), M.HOME); });
ok('like this photo: a relation, ranked from the photo under the cursor, its retakes first', () => { const none = M.apply(M.start(), 'like this'); assert.equal(none.changed, false);
  const r = M.apply(M.start(), 'like this', { cursor: 16 }), S = M.solve(M.now(r.history), P, { rank: M.sampleRank }); assert.deepEqual(M.now(r.history).rank, { by: 'near', id: 16, more: 0 }); assert.equal(S.groups[0].ids[0], 16); assert.deepEqual(S.groups[0].ids.slice(1, 4).sort(), [15, 17, 18]); });
ok('a ranked order within a filter', () => { const S = M.solve(M.now(M.apply(M.start(), 'day 2 like blue water').history), P, { rank: M.sampleRank }); assert.equal(S.n, 15); assert.equal(S.rest.length, 25); });
ok('words for facts and measures', () => { for (const [ph, want] of [['high iso by lens', { scope: { iso: { min: 1600 } }, group: 'lens' }], ['upright', { scope: { orient: 'upright' } }], ['eyes open', { scope: { eyes: true } }], ['by iso', { group: 'iso' }], ['kept highest iso first', { scope: { kept: true }, order: 'iso' }], ['sharp by camera', { scope: { sharp: { min: 70 } }, group: 'body' }]]) {
  const L = lay(ph); for (const k of Object.keys(want)) assert.deepEqual(L[k], want[k], ph + ' ' + k); assert(M.solve(L, P).n > 0, ph); } });
if (existsSync(html)) ok('the prototype embeds canvas-model.js word for word', () => { const h = readFileSync(html, 'utf8'), i = h.indexOf(A), j = h.indexOf(B); assert(i > 0 && j > i, 'markers missing'); assert.equal(h.slice(i + A.length, j).trim(), src.trim(), 'run: node canvas-model.test.mjs --sync'); });

console.log(fails.length ? '\nFAIL ' + fails.length : '\nPASS'); process.exit(fails.length ? 1 : 0);
