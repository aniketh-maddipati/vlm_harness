// Faces into the pick (2026-12-03): the core ranks a stack by eyes and faces when its list items carry them (c17c37d1: eyes shut last,
// then Vision's face quality, then focus; G[gid].good the frames worth keeping). The page gets faces from the eyes pass (lumina.facesFill,
// Debug) after the shoot is built, so it puts them on its own list and builds the shoot again: the burst's pick changes, its rows,
// ids and stacks don't, and a cursor on the old pick moves to the new cover. Held within 1 s of a key.
// On the real Pick page with plumbing.js and the Node bridge: 60 photos, one burst of 3 (1 s apart, the same picture), the rest 30 s apart.
//   node Tests/web/faces-pick.mjs [--shots <dir>]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, tiff, makeJpegs, Bridge } from './lib.mjs';
deadline('faces-pick.mjs', 180);
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 500) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const N = 60, jpegs = await makeJpegs(browser, N);   // over 40: stacks show folded
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-facepick-')), dir = path.join(tmp, 'Toast'); fs.mkdirSync(dir, { recursive: true });
const hms = t => [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map(n => String(n).padStart(2, '0')).join(':');
const rels = [];
for (let i = 0; i < N; i++) { const name = 'DSC' + (50001 + i) + '.ARW', t = 16 * 3600 + (i < 3 ? i : 60 + i * 30);
  fs.writeFileSync(path.join(dir, name), tiff({ date: '2026:06:22 ' + hms(t), jpeg: jpegs[i < 3 ? 0 : i] })); rels.push('Toast/' + name); }
const [X0, X1, X2] = rels;
const face = (eyes, quality) => [{ box: [0.4, 0.3, 0.12, 0.16], eyes, quality, roll: 0, yaw: 0 }];

const bridge = new Bridge(); bridge.eyes = {}; bridge.fillRate = 0;   // the eyes pass starts with nothing measured
const { ctx, page, errors } = await open(browser, bridge, { size: [1440, 900], config: { debug: true } });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); });
await page.waitForFunction(() => { const C = __lumina.logic()._cvC; return !!(C && C.fz); }, null, { timeout: 15000 }).catch(() => {});   // the home fold settled (its one regroup)
await page.waitForTimeout(1800);
const L = f => page.evaluate(f);
const burst = () => L(() => { const l = __lumina.logic(), d = l.data, G = Object.values(d.G).filter(g => g.kind === 'burst' && g.frames.length === 3)[0], r = f => f.path || f.file;
  if (!G) return null; const cells = l.layout().cells.filter(c => c.gid === G.gid); return { gid: G.gid, ranked: G.ranked.map(r), top: r(G.ranked[0]), topId: G.ranked[0].id, good: (G.good || []).map(id => r(d.byId[id])), cover: cells.map(c => c.id), cur: l.state.cur, rows: d.R.map(x => x.id + ':' + x.ids.join(',')).join('|'), order: d.order.join(',') }; });
let b0 = await burst();
ok(b0 && b0.ranked.length === 3, 'the burst of 3 is one stack', b0);
ok(b0 && b0.top.endsWith(X0.split('/')[1]), 'before the eyes land: the pick is the first frame (same picture, focus ties)', b0 && b0.ranked);
// the cursor on the burst's cover
await L(() => { const l = __lumina.logic(), G = Object.values(l.data.G).find(g => g.kind === 'burst' && g.frames.length === 3); l.go(G.ranked[0].id); });
await page.waitForTimeout(300);
b0 = await burst();
ok(b0.cur === b0.topId && b0.cover.includes(b0.topId), 'cursor on the burst\'s cover (its pick)', b0);

// the eyes land: the pick's eyes are shut, the third frame has the best face
bridge.eyes = { [X0]: face(0.05, 0.9), [X1]: face(0.3, 0.4), [X2]: face(0.32, 0.7) };
await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowLeft');   // keys pressed: the new pick waits 1 s after them
const tk = Date.now(); bridge.fillRate = Infinity;
await page.waitForTimeout(400);
const mid = await burst();
ok(mid.top === b0.top, 'within 1 s of a key the pick has not moved', mid);
// the burst is open (the cursor sits on it): its frames would move, so the new pick waits until it closes
await page.waitForTimeout(2600);
const held = await burst();
ok(held.top === b0.top && held.cover[0] === b0.topId && held.cover.length === 3, 'an open stack whose pick would change holds it while open (its frames stay put)', { held: held.cover, before: b0.cover });
await L(() => __lumina.logic().setState({ open: null }));
const moved = await page.waitForFunction(x => { const l = __lumina.logic(), G = Object.values(l.data.G).find(g => g.kind === 'burst' && g.frames.length === 3); return G && (G.ranked[0].path || G.ranked[0].file).endsWith(x); }, X2.split('/')[1], { timeout: 8000 }).then(() => true, () => false);
const dt = Date.now() - tk, b1 = await burst();
ok(moved, 'the eyes land: the pick moves off the shut eyes to the best face (core ranking)', b1);
ok(moved && dt >= 1000, 'the new pick waited (keys at rest, the stack closed)', dt);
ok(b1.ranked[2].endsWith(X0.split('/')[1]), 'eyes shut rank last', b1.ranked);
ok(!b1.good.some(r => r.endsWith(X0.split('/')[1])) && b1.good[0].endsWith(X2.split('/')[1]), 'G[gid].good leaves the shut frame out, best first', b1.good);
ok(b1.rows === b0.rows && b1.order === b0.order && b1.gid === b0.gid, 'rows, ids and stacks unchanged: nothing moved under the user');
ok(b1.cover.length === 1 && b1.cover[0] === b1.topId && b1.cur === b1.topId, 'closed: one tile, the new cover, and the cursor follows to it (the same tile)', b1);
const items = await L(() => __lumina.logic().real.filter(q => Array.isArray(q.faces) && q.faces.length).length);
ok(items === 3, 'faces sit on the shoot\'s own list items (3 with a face)', items);
ok(await L(() => __lumina.logic().data.byId[Object.values(__lumina.logic().data.G).find(g => g.kind === 'burst' && g.frames.length === 3).ranked[2].id].eyes?.shut === true), 'the core reads the eyes (f.eyes.shut on the shut frame)');
if (shots) await page.screenshot({ path: path.join(shots, 'faces-pick.png') });
ok(!errors.length, 'no page errors', errors);
await ctx.close(); await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\n${fails.length} FAIL` : '\nall ok'); process.exit(fails.length ? 1 : 0);
