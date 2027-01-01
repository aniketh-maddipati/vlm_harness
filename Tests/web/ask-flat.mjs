// The flat reading (plumbing's flatAsk / flatRun): an ask that lays the canvas out in parts goes to the plain 4B, which only fills in the
// parts; the code finds the photos and builds the sections. The owner's ask of 2026-12-31, typed as he typed it, with the 4B's recorded
// answer: penguins on top ranked by focus, the rest of that day under a divider, the other days folded to thin rows, one ⌘Z, nothing kept.
//   node Tests/web/ask-flat.mjs [screenshot.png]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';
deadline('ask-flat.mjs', 180);
const fails = [], ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (x !== undefined && !c ? '  ' + JSON.stringify(x).slice(0, 1200) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askf-')), dir = path.join(tmp, 'Shoot'); fs.mkdirSync(dir);
const N = 18, D = i => Math.floor(i / 6) + 1, rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW', PEN = [7, 9, 10];
(await makeJpegs(browser, N)).forEach((j, i) => fs.writeFileSync(path.join(dir, path.basename(rel(i))), tiff({ date: `2026:09:0${D(i)} 1${i % 6}:00:00`, jpeg: j })));
const bridge = new Bridge(); bridge.siglip = {}; for (let i = 0; i < N; i++) bridge.siglip[rel(i)] = { penguins: PEN.includes(i) ? 0.9 : 0.0001, penguin: PEN.includes(i) ? 0.9 : 0.0001 };
bridge.siglipAlso = { penguins: PEN.map(rel), penguin: PEN.map(rel) };   // the real bridge names what it keeps
bridge.planner = { program: { v: 1, do: [{ op: 'keep', on: '@all' }] } };   // the trained planner's own mistake on this ask
const HIS = 'keep penguins up top and separate. rank by focus and sharpness. create a dvider between penguin and the associated photos of that day and then other days, in minimized rows';
const FLAT = { act: 'arrange', parts: [{ find: 'penguins', by: 'sharp', separate: true }, { same_day_as: 'penguins' }, { rest: true, small: true }] };
let flat = FLAT; const flats = () => (bridge.asked || []).filter(m => m.flat); bridge.askModel = m => m.flat ? (flat ? { flat } : null) : { steps: [], cant: [] };
const { page, errors } = await open(browser, bridge, { ask: true, config: { askLogWaitMs: 1500, signals: false } });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(600);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 200) => { await page.keyboard.press(k); await wait(ms); };
const ask = async (q, ms = 2500) => { await key('Slash', 300); await page.keyboard.type(q, { delay: 4 }); await wait(700); await key('Enter', ms); };
const st = () => L(() => { const l = __lumina.logic(), s = l.state, n = l.cvNow(), Y = l.layout(), num = id => +(l.data.byId[id].file || '').replace(/\D/g, '') - 1001;
  return { undo: s.undo.length, kept: l.kept().length, bands: n && n.bands ? n.bands.map(b => ({ name: b.name, ids: b.ids.map(num) })) : null,
    rows: Y.rows.filter(r => !r.hide).map(r => ({ band: r.r.m.band, bar: !!r.bar, cells: r.cells.map(c => num(c.id)), div: r.r.m.div ? r.r.m.div.name : null })), sharp: Object.fromEntries(l.data.order.map(id => [num(id), l.data.byId[id].sharp || 0])), why: s.ask ? s.ask.why || '' : '', report: s.ask && s.ask.done ? s.ask.done.report : '' }; });
const home = async () => { await key('Escape'); await key('Escape'); await L(() => { const l = __lumina.logic(); while (l.state.undo.length) l.undo(); window.luminaCanvas.reset(); }); await wait(300); };

await L(() => { window.__sg = []; window.lumina.signals = p => { window.__sg.push(String(p)); return Promise.resolve(null); }; });
await ask(HIS); let s = await st();
ok(flats().length === 1 && flats()[0].user === HIS && /^Turn what a photographer types/.test(flats()[0].system), 'the ask goes to the 4B once, in the flat format (the typing rest and ⏎ share the answer)', flats().length);
ok(s.bands && JSON.stringify(s.bands.map(b => b.name)) === '["penguins","same day","other days"]', 'three sections: penguins, same day, other days', s);
ok(s.bands && s.bands[0].ids.slice().sort((a, b) => a - b).join() === PEN.join() && s.bands[1].ids.join() === '6,8,11' && s.bands[2].ids.length === 12, 'each photo in its section: the 3 penguins, the other 3 of that day, the 12 of the other days', s.bands);
const top = s.rows.filter(r => r.band === 0), want = PEN.slice().sort((a, b) => s.sharp[b] - s.sharp[a] || a - b);
ok(top.length === 1 && top[0].cells.join() === want.join(), 'the penguins are one row, sharpest first', { top, want });
ok(s.rows.filter(r => r.div).length === 3 && s.rows.filter(r => r.band === 2).every(r => r.bar) && s.rows.filter(r => r.band < 2).every(r => !r.bar), 'a divider over each; the other days are thin rows, the first two open', s.rows);
ok(s.kept === 0, '"keep … up top" keeps nothing', s.kept); ok(s.undo === 1, 'one undo step', s.undo);
{ const m = [...new Set((await L(() => window.__sg)).map(p => +p.replace(/^.*DSC0/, '').replace(/\D/g, '') - 1001))].sort((a, b) => a - b); ok(m.join() === PEN.join(), 'focus is measured for the ranked section only, not the whole shoot', m); }
if (process.argv[2]) await page.screenshot({ path: process.argv[2] });
await key('Meta+z', 400); s = await st(); ok(s.undo === 0 && !s.bands, 'one ⌘Z gives the canvas back', s);
await home();

flat = null; await ask('keep penguins up top and separate, dvider, then the othr days'); s = await st();
ok(s.kept === 0, 'no answer from the 4B: the planner’s own “keep” is dropped, nothing kept', s); await home();
flat = { act: 'keep', find: 'penguins' }; await ask('keep penguins up top and separate, dvider, then the othr dayz'); s = await st();
ok(s.kept === 0, 'an answer that marks keepers is not taken', s); await home();
flat = { act: 'arrange', parts: [{ find: 'unicorns' }, { rest: true }] }; await ask('unicorns up top, dvider, then the othr days'); s = await st();
ok(!s.bands && /no photo looks like “unicorns”/.test(s.why), 'nothing looks like it: nothing is drawn, and the line names what it could not find', [s.bands, s.why]); await home();
const n0 = flats().length; await ask('penguins on top and evrything else a lil warmer'); ok(flats().length === n0, 'an ask that also changes photos is not the flat reading’s', flats().slice(n0));
ok(!errors.length, 'no page errors', errors.slice(0, 3));
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? fails.length + ' FAIL' : 'all ok'); process.exit(fails.length ? 1 : 0);
