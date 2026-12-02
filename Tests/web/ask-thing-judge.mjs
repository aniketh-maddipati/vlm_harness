// A named thing judged by its own box, not the whole frame (Debug builds): "clock tower cut off", "the tower's lights blown",
//   "people eyes shut". The page asks lumina.locate where the thing is (a stub vision model here), plumbing judges inside the box
//   from the Mac's own measures (the signals grid, the Vision faces in the box, the box's own white and the frame edges it runs
//   into: the Node bridge's stubs), and the view is the photos where the thing passes: one word on each tile, the chip's count
//   is the thing's, "can't tell" is counted in the report and never shown, blown is marked a guess. The frame's own verdicts
//   are untouched: a tower on its own ground is never "cut off" (the judge's cut is a body's word, side or top).
//   node Tests/web/ask-thing-judge.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-thing-judge.mjs', 180);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const N = 6, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askj-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const names = Array.from({ length: N }, (_, i) => 'DSC0' + (1001 + i) + '.ARW'), rel = i => 'Shoot/' + names[i];
(await makeJpegs(browser, N)).forEach((j, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:09:01 21:' + String(10 + i) + ':00', jpeg: j })));

const bridge = new Bridge();
bridge.tags = {}; for (let i = 0; i < N; i++) bridge.tags[rel(i)] = { labels: i < 4 ? ['clock tower', 'tower'] : ['people', 'person'], faces: i < 4 ? 0 : 2, text: [] };
// the tower in 0 … 2 (not 3): 0 runs off the top, 1 is whole, 2 runs off the top; the box's white: 0 none, 1 blown and gone, 2 blown but there
const T = [0.3, 0, 0.2, 0.6], Tin = [0.3, 0.1, 0.2, 0.6];
bridge.locate = msg => ({ [rel(0)]: { seen: 'yes', subject: true, box: T }, [rel(1)]: { seen: 'yes', subject: true, box: Tin }, [rel(2)]: { seen: 'yes', subject: false, box: T }, [rel(3)]: { seen: 'no', subject: false, box: null },
  // people: the person box of 4 holds a shut face and an open one outside it; 5 holds no face at all (can't tell)
  [rel(4)]: { seen: 'yes', subject: true, box: [0, 0.2, 0.5, 0.8] }, [rel(5)]: { seen: 'yes', subject: true, box: [0.5, 0.2, 0.5, 0.8] } })[msg.preview.p] || null;
const m = { sharp: 0.7, lead: -0.1, area: 0.12, centre: [0.4, 0.3], offCentre: 0.3 };
bridge.boxes = { [rel(0)]: { ...m, high: 0.002, hot: 0.1, edges: ['top'], cut: 0.05 }, [rel(1)]: { ...m, high: 0.05, hot: 0.2, blown: { there: 0.005, rebuild: 0.005, gone: 0.04 }, edges: [], cut: 0 },
                 [rel(2)]: { ...m, high: 0.03, hot: 0.1, blown: { there: 0.028, rebuild: 0.002, gone: 0 }, edges: ['top', 'bottom'], cut: 0.04 },
                 [rel(4)]: { ...m, high: 0, hot: 0, edges: ['bottom'], cut: 0.1 }, [rel(5)]: { ...m, high: 0, hot: 0, edges: ['bottom'], cut: 0.1 } };
const face = (id, box, eyes) => ({ id, kind: 'face', box, eyes, quality: 0.8, sharp: 0.8, area: box[2] * box[3], detail: 0.05, exposure: 0, headroom: 0.3, high: 0, hot: 0, low: 0, streak: 0, angle: 0 });
bridge.locateDelayMs = 250;
bridge.faces = { [rel(4)]: [face('face-1', [0.1, 0.3, 0.1, 0.1], 0.08), face('face-2', [0.7, 0.3, 0.1, 0.1], 0.4)], [rel(5)]: [face('face-1', [0.1, 0.3, 0.1, 0.1], 0.08)] };
const { ctx, page, errors } = await open(browser, bridge, { ask: true, query: 'debug' });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(500);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 200) => { await page.keyboard.press(k); await wait(ms); };
const type = async t => { await page.keyboard.type(t, { delay: 15 }); await wait(300); };
await page.waitForFunction(n => { const l = __lumina.logic(); return l.askTagN && (l.askTagN() || [0])[0] === n; }, N, { timeout: 15000 }).catch(() => {});
await L(() => { const l = __lumina.logic(); l.data.order.forEach(id => { l.data.byId[id].sharp = 50; }); l._aiK = null; });
const st = () => L(() => { const s = __lumina.logic().state; return { q: s.ask ? s.ask.q : null, why: s.ask ? s.ask.why || '' : '', done: s.ask && s.ask.done ? s.ask.done.report : '', crumbs: s.ask && s.ask.done ? s.ask.done.crumbs : null, undo: s.undo.length }; });
const shown = () => L(() => { const l = __lumina.logic(), c = window.luminaCanvas && window.luminaCanvas.current ? window.luminaCanvas.current() : null; const ids = c && c.ids ? c.ids : (l.state.askView ? Object.keys(l.state.askView) : null); return ids ? ids.map(id => l.data.byId[id].path).sort() : null; });
const words = () => L(() => { const l = __lumina.logic(), W = l.askWhyMap() || {}, o = {}; Object.keys(W).forEach(id => { o[l.data.byId[id].path] = W[id]; }); return o; });
const done = () => page.waitForFunction(() => { const a = __lumina.logic().state.ask; return a && (a.done || /^(no |clock tower|people)/.test(a.why || '')); }, null, { timeout: 10000 }).catch(() => {});
const esc = async () => { await key('Escape'); await key('Escape'); await key('Escape', 300); await L(() => { const l = __lumina.logic(); while (l.state.undo.length) l.undo(); }); await wait(300); };

// the judge itself: a tower (a subject mask) on the bottom edge is not cut off; a person on the side is
const J = await L(() => { const A = window.LuminaAsk, m = { sharp: 0.8, peak: 0.5, detail: 0.05, exposure: 0, headroom: 0.3, high: 0, hot: 0, low: 0, streak: 0, angle: 0 };
  const g = (kind, edges) => ({ frame: { ...m, area: 1 }, things: [{ ...m, id: kind === 'person' ? 'person-1' : 'subject', kind, box: [0.2, 0.2, 0.3, 0.8], area: 0.24, centre: [0.35, 0.6], offCentre: 0.3, edges, cut: 0.2 }] });
  return { tower: A.judge(g('subject', ['bottom'])), person: A.judge(g('person', ['left', 'bottom'])), personFeet: A.judge(g('person', ['bottom'])), none: A.judge({ frame: { ...m, area: 1 }, things: [] }) }; });
ok(J.tower.cut === null && J.tower.cutOff === false && J.person.cut === 0.2 && J.person.cutOff === true && J.personFeet.cutOff === false && J.none.cutOff === null, 'judge: cut off is a body\'s word on the side or top; a tower on its ground is not cut off; no body: can\'t tell', J);
ok(await L(() => { const A = window.LuminaAsk, st = A.parse('cut off ', A.context([])).st; return st.scope.some(c => c.k === 'cut' && c.v === 'off') && st.unknown.length === 0; }), 'the line reads "cut off" as a chip');

// cut off: the tower's box runs off the top in 0 and 2 (the bottom edge never counts); the frame's own verdict would find no one
await key('Slash', 300); await type('clock tower cut off'); await key('Enter', 120); let s = await st();
ok(/^finding the clock tower · [0-4] of 4$/.test(s.why), 'the box is asked on the tower\'s own photos: "finding the clock tower · k of 4"', s);
await done(); s = await st(); let v = await shown(), w = await words();
ok(JSON.stringify(v) === JSON.stringify([rel(0), rel(2)]), 'the view is the photos where the tower runs off the top (0 and 2), not the whole tower set', v);
ok(w[rel(0)] && w[rel(0)][0] === 'cut off' && w[rel(2)] && w[rel(2)][0] === 'cut off' && !w[rel(1)], 'one word on each judged tile: "cut off"', w);
ok(/clock tower cut off in 2 of 3 · not in the picture in 1/.test(s.done) && !/can’t tell/.test(s.done), 'the report counts the thing: "clock tower cut off in 2 of 3 · not in the picture in 1"', s.done);
ok((s.crumbs || []).some(c => c.t === 'cut off' && c.n === 2), 'the chip\'s count is the thing\'s: cut off · 2', s.crumbs);
if (process.env.ASK_SHOTS) { fs.mkdirSync(process.env.ASK_SHOTS, { recursive: true }); await page.screenshot({ path: path.join(process.env.ASK_SHOTS, 'clock-tower-cut-off.png') }); }
ok(new Set((bridge.boxAsks || []).map(b => b.p)).size === 3 && bridge.boxAsks.every(b => b.box.length === 4), 'the Mac measured inside each found box (signals with a box)', bridge.boxAsks);
await esc();

// blown: the box's own white, a guess and said so; "gone" needs the RAW's split
bridge.boxAsks = []; await key('Slash', 300); await type('clock tower blown'); await key('Enter', 120); await done(); s = await st(); v = await shown(); w = await words();
ok(JSON.stringify(v) === JSON.stringify([rel(1), rel(2)]) && w[rel(1)][0] === 'blown?' && /clock tower blown\? in 2 of 3 · not in the picture in 1 · a guess/.test(s.done), 'blown inside the tower\'s box: 1 and 2, the word "blown?" and the report says a guess', [v, w, s.done]);
await esc();
await key('Slash', 300); await type('clock tower gone'); await key('Enter', 120); await done(); s = await st(); v = await shown();
ok(JSON.stringify(v) === JSON.stringify([rel(1)]) && /clock tower gone\? in 1 of 3/.test(s.done), 'gone: only where the RAW\'s split says so (1)', [v, s.done]);
await esc();

// eyes shut: the Vision face inside the person's box; a box with no face is can't tell, counted, never shown
await key('Slash', 300); await type('people eyes shut'); await key('Enter', 120); await done(); s = await st(); v = await shown(); w = await words();
ok(JSON.stringify(v) === JSON.stringify([rel(4)]) && w[rel(4)][0] === 'eyes shut' && /person eyes shut in 1 of 2 · can’t tell on 1/.test(s.done), 'eyes shut judged on the face in the box (4); the box with no face is counted as can\'t tell (5)', [v, w, s.done]);
await esc();

// nothing passes: one line, nothing applied
bridge.boxes[rel(0)].edges = []; bridge.boxes[rel(2)].edges = ['bottom']; const u0 = (await st()).undo;
await key('Slash', 300); await type('clock tower cut off'); await key('Enter', 120); await done(); s = await st();
ok(/^clock tower cut off in 0 of 3/.test(s.why) && s.undo === u0 && !s.done, 'none cut off: declined in one line, nothing applied', s);
await esc();

// no vision model: the frame's own verdicts, said so
bridge.locate = null; await key('Slash', 300); await type('people eyes shut'); await key('Enter', 120); await done(); s = await st();
ok(/no vision model: judged by the whole frame/.test(s.done || s.why) || /no photos match/.test(s.why), 'no model: the frame\'s own verdict, said so', s);
ok(errors.length === 0, 'no page errors', errors);
await ctx.close(); await browser.close();
console.log(fails.length ? fails.length + ' FAIL' : 'all ok'); process.exit(fails.length ? 1 : 0);
