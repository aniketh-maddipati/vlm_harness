// A name and a time of day on a card whose clock can't say it (2026-12-02, "the Bund at night" on the Shanghai card, every
//   photo stamped 07–10 h): a word the line could only read as sign text goes to the image match unless "says" or quotes
//   ask for text; a time of day no photo's clock falls in is matched by how the photos look; both together keep the photos
//   both matches keep. A clock that can say it keeps the time filter.
//   node Tests/web/ask-name.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-name.mjs', 180);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askn-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const times = ['2026:09:01 09:00:00', '2026:09:01 09:05:00', '2026:09:01 09:10:00', '2026:09:01 09:20:00', '2026:09:01 10:30:00'];
(await makeJpegs(browser, times.length)).forEach((j, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: times[i], jpeg: j })));

const bridge = new Bridge(), { page, errors } = await open(browser, bridge, { ask: true });
bridge.tags = { 'Shoot/DSC01002.ARW': { labels: ['cityscape'], faces: 0, text: ['BUND'] }, 'Shoot/DSC01003.ARW': { labels: ['cityscape'], faces: 0, text: ['the bund 1921'] } };
bridge.askModel = m => ({ steps: [], cant: [m.user] });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length === 5 && !l.state.realLoad; }, null, { timeout: 60000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); });
await page.waitForFunction(() => __lumina.logic().askItems().some(it => (it.text || []).length), null, { timeout: 30000 }); await page.waitForTimeout(300);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 200) => { await page.keyboard.press(k); await wait(ms); };
const type = async t => { await page.keyboard.type(t, { delay: 10 }); await wait(250); };
const st = () => L(() => { const l = __lumina.logic(), s = l.state, v = s.askView ? Object.keys(s.askView) : null, c = window.luminaCanvas && window.luminaCanvas.current && window.luminaCanvas.current();
  const ids = v && v.length ? v : c && c.ids ? c.ids : [];
  return { q: s.ask ? s.ask.q : null, why: s.ask ? s.ask.why || '' : '', files: ids.map(id => String(l.data.byId[id].path).split('/').pop()).sort() }; });
const calc = () => L(() => { const c = __lumina.logic().askCalc(); return { line: (c.paint || []).map(x => x.s).join(''), crumbs: c.crumbs.map(x => x.t) }; });
const reset = async () => { await key('Escape'); await key('Escape'); await key('Escape', 300); };
// the stub matcher: the Bund looks like 2, 3, 4; night like 3, 4, 5
await L(() => { window.__matched = []; const S = { bund: ['DSC01002', 'DSC01003', 'DSC01004'], night: ['DSC01003', 'DSC01004', 'DSC01005'] };
  window.lumina.match = o => { window.__matched.push({ content: o.content, look: o.look || null }); const k = o.content.toLowerCase(), f = S[k] || [];
    return Promise.resolve({ scores: Object.fromEntries(f.map(x => ['Shoot/' + x + '.ARW', 0.5])), cut: 0.05, best: 0.5, found: f.length > 0, sure: [], kept: f.length }); };
  window.lumina.matchIndex = () => Promise.resolve({ indexed: 5, total: 5, running: false, model: 'stub' }); });
const matched = () => L(() => window.__matched.splice(0));
await key('Slash', 300); await type('x'); await key('Backspace', 1200); await reset();   // matchIndex read once

await key('Slash', 300); await type('the Bund at night'); await wait(600);
let c = await calc();
ok(c.line.replace(/\s+/g, ' ').trim() === 'the Bund at night' && c.crumbs.some(t => /Bund/.test(t)) && c.crumbs.some(t => /night/.test(t)) && !c.crumbs.some(t => /says/.test(t)), 'a name on a sign is what the photos show, not sign text; night joins it while the clock can\'t say it (its own chip once the line has rested); the line stays as typed', c);
await key('Enter', 900); let s = await st(); let m = await matched();
ok(m.some(x => x.content === 'Bund' && x.look === 'index') && m.some(x => x.content === 'night'), 'the Bund (looked up in the index) and night each go to the image match', m);
ok(JSON.stringify(s.files) === JSON.stringify(['DSC01003.ARW', 'DSC01004.ARW']), 'the Bund ∩ night: the photos both keep', s);
await reset();

await key('Slash', 300); await type('night'); await key('Enter', 900); s = await st(); m = await matched();
ok(m.length === 1 && m[0].content === 'night' && s.files.length === 3, 'night alone on a clock that can\'t say it: the photos that look like night', { m, s });
await reset();

await key('Slash', 300); await type('says bund'); await wait(500); c = await calc(); m = await matched();
ok(!m.length && c.crumbs.some(t => /says/.test(t)), '"says" still asks for the text on a sign', { c, m });
await reset();

// a clock that can say it: night stays the time filter
await L(() => { const l = __lumina.logic(); l.askItems().forEach((it, i) => { if (i > 2) it.date = new Date(2026, 8, 1, 22, i).getTime(); }); l._atq = null; l._acK = null; });
await key('Slash', 300); await type('night'); await wait(500); c = await calc(); m = await matched();
ok(!m.length && !c.crumbs.some(t => /“night”/.test(t)), 'night with photos in its hours stays the time filter', { c, m });
await reset();

ok(!errors.length, 'no page errors', errors);
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? '\n' + fails.length + ' failed' : '\nall ok'); process.exit(fails.length ? 1 : 0);
