// "clock tower sharpest first" (Debug builds): the ranking is by the named thing's own detail, not the whole frame's.
//   On ⏎ the page asks lumina.locate (SetsAskModel.locate, a vision model on the Mac's loopback; here a stub in the Node
//   bridge) where the thing is in each photo of the view, says "finding the clock tower · k of n" meanwhile, then ranks:
//   photos where it was found by the Mac's sharpness grid inside its box, the rest after by their own detail. The report
//   says in how many it is the main subject. One undo step; no vision model → the whole frame's ranking, said so.
//   node Tests/web/ask-locate.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-locate.mjs', 180);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const N = 6, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askl-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const names = Array.from({ length: N }, (_, i) => 'DSC0' + (1001 + i) + '.ARW'), rel = i => 'Shoot/' + names[i];
(await makeJpegs(browser, N)).forEach((j, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:09:01 21:' + String(10 + i) + ':00', jpeg: j })));

const bridge = new Bridge();
bridge.tags = {}; for (let i = 0; i < N; i++) bridge.tags[rel(i)] = { labels: i < 4 ? ['clock tower', 'tower'] : ['street'], faces: 0, text: [] };
// the tower: left half of 0, 1, 2; not in 3. The grid's left cell is the tower's detail, the right one a passer-by's.
const L2 = [0, 0, 0.5, 1];
bridge.locate = { [rel(0)]: { seen: 'yes', subject: true, box: L2 }, [rel(1)]: { seen: 'yes', subject: false, box: L2 }, [rel(2)]: { seen: 'yes', subject: true, box: L2 }, [rel(3)]: { seen: 'no', subject: false, box: null } };
bridge.grids = { [rel(0)]: { columns: 2, rows: 1, sharp: [0.40, 0.95] }, [rel(1)]: { columns: 2, rows: 1, sharp: [0.90, 0.30] }, [rel(2)]: { columns: 2, rows: 1, sharp: [0.70, 0.20] } };
bridge.locateDelayMs = 300;
const { ctx, page, errors } = await open(browser, bridge, { ask: true, query: 'debug' });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(500);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 200) => { await page.keyboard.press(k); await wait(ms); };
const type = async t => { await page.keyboard.type(t, { delay: 15 }); await wait(300); };
await page.waitForFunction(n => { const l = __lumina.logic(); return l.askTagN && (l.askTagN() || [0])[0] === n; }, N, { timeout: 15000 }).catch(() => {});
// the page's own frame detail: photo 3 (no tower) is the sharpest frame, so a frame ranking would put it first
await L(() => { const l = __lumina.logic(), v = [40, 50, 60, 95, 10, 20]; l.data.order.forEach((id, i) => { l.data.byId[id].sharp = v[i]; }); l._aiK = null; });
const order = () => L(() => { const l = __lumina.logic(), c = window.luminaCanvas && window.luminaCanvas.current ? window.luminaCanvas.current() : null; return c && c.ids ? c.ids.map(id => l.data.byId[id].path) : null; });
const st = () => L(() => { const s = __lumina.logic().state; return { q: s.ask ? s.ask.q : null, why: s.ask ? s.ask.why || '' : '', done: s.ask && s.ask.done ? s.ask.done.report : '', undo: s.undo.length }; });

ok(await L(() => typeof window.lumina.locate === 'function' && !!window.luminaCanvas), 'plumbing offers lumina.locate; the canvas layer is there');
await key('Slash', 300); const u0 = (await st()).undo;
await type('show me the night photos with the clock towerand order based on sharpness. is it a subject any of them?');
await key('Enter', 120); let s = await st();
ok(/^finding the clock tower · [0-4] of 4$/.test(s.why) && s.undo === u0, 'while it looks: "finding the clock tower · k of 4", nothing applied yet', s);
await key('Enter', 50);
await page.waitForFunction(() => { const a = __lumina.logic().state.ask; return a && a.done; }, null, { timeout: 10000 }).catch(() => {});
s = await st();
ok((bridge.located || []).length === 4 && bridge.located.every(m => m.thing === 'clock tower' && m.preview && m.preview.p), 'each photo of the view asked once, by its preview, for "clock tower" (⏎ again while finding asks nothing new)', bridge.located);
ok(s.undo === u0 + 1, 'one undo step', s);
const o = await order();
ok(JSON.stringify(o) === JSON.stringify([rel(1), rel(2), rel(0), rel(3)]), 'ranked by the tower\'s own detail (0.9, 0.7, 0.4), the photo without it last though its frame is the sharpest', o);
ok(/clock tower the subject in 2 of 4, in the picture in 1 more · ranked by the clock tower’s own detail/.test(s.done), 'the report answers the question: the subject in 2 of 4', s.done);
await key('Escape'); await key('Escape'); await key('Escape', 300);
await L(() => { const l = __lumina.logic(); l.undo(); }); await wait(300);

// no vision model: ranked by the whole frame, and said so
bridge.locate = null; bridge.located = [];
await L(() => { const l = __lumina.logic(), v = [40, 50, 60, 95, 10, 20]; l.data.order.forEach((id, i) => { l.data.byId[id].sharp = v[i]; }); l._aiK = null; });
await key('Slash', 300); await type('clock tower sharpest first'); await key('Enter', 100);
await page.waitForFunction(() => { const a = __lumina.logic().state.ask; return a && a.done; }, null, { timeout: 10000 }).catch(() => {});
s = await st(); const o2 = await order();
ok(JSON.stringify(o2) === JSON.stringify([rel(3), rel(2), rel(1), rel(0)]) && /no vision model: ranked by the whole frame/.test(s.done), 'no model answered: the frame ranking, said so', [o2, s.done]);
await key('Escape'); await key('Escape'); await key('Escape', 300);

// a ranking with no thing named never asks
bridge.located = []; await key('Slash', 300); await type('sharpest first'); await key('Enter', 400);
ok((bridge.located || []).length === 0, 'sharpest first alone asks no vision model', bridge.located);
ok(errors.length === 0, 'no page errors', errors);
await ctx.close(); await browser.close();
console.log(fails.length ? fails.length + ' FAIL' : 'all ok'); process.exit(fails.length ? 1 : 0);
