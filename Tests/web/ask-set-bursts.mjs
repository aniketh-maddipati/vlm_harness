// The set an ask puts on top is single photos, also where Sort stacks bursts (over 40 photos; found in the Mac app 2026-12-14: "1 kept · 3" among the 10).
// What is left of a burst stays one stack below; nothing is lost; a follow-up, undo and redo keep it so.
//   node Tests/web/ask-set-bursts.mjs        LUMINA_SHOT=<dir> saves pictures
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';
deadline('ask-set-bursts', 240);
const fails = [], ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (x !== undefined && !c ? '  ' + JSON.stringify(x).slice(0, 700) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-setb-')), dir = path.join(tmp, 'Shoot'); fs.mkdirSync(dir);
// eighteen bursts, of two, three and four frames, seven minutes apart: every photo is in one
const T = [], of = []; for (let b = 0; b < 18; b++) for (let k = 0; k < 2 + b % 3; k++) { of.push(b); T.push(`2026:09:01 ${10 + Math.floor(b * 7 / 60)}:${String(b * 7 % 60).padStart(2, '0')}:0${k >> 1}`); }
const J = await makeJpegs(browser, 18); T.forEach((t, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: t, jpeg: J[of[i]] })));
const bridge = new Bridge(), { page, errors } = await open(browser, bridge, { size: [1440, 900], ask: true }); bridge.page = page; bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, T.length, { timeout: 60000 });
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
await L(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false }); }); await wait(900);
const say = async q => { await page.keyboard.press('/'); await wait(250); await page.keyboard.type(q, { delay: 8 }); await page.keyboard.press('Enter'); await wait(1500); };
const read = () => L(() => { const l = __lumina.logic(), c = l.layout().cells, R = l.data.R, S = l.askSetOn(); return { top: S ? S.top.map(String) : null, cells: c.map(x => ({ t: x.t, id: x.id, band: R[x.ri].m.band, n: x.t === 'stack' ? l.data.G[x.gid].frames.length : 1 })), all: l.data.order.length, uniq: new Set(l.data.order).size, kept: l.kept().length,
  G: l.data.order.map(id => l.data.byId[id]).map(p => [p.id, p.gid, p.rank, p.bn, p.kind]).sort((a, b) => a[0] < b[0] ? -1 : 1) }; });
const burst = id => of[+id.replace(/\D/g, '')];
const set = (s, n, m) => { const A = s.cells.filter(c => c.band === 0), B = s.cells.filter(c => c.band > 0); const sizes = {}; of.forEach(b => { sizes[b] = (sizes[b] || 0) + 1; });
  ok(s.top && s.top.length === n && A.length === n && A.every(c => c.t === 'single' && s.top.includes(c.id)), m + ': ' + n + ' single photos on top, no stack', A);
  ok(s.all === of.length && s.uniq === of.length && s.cells.reduce((a, c) => a + c.n, 0) === of.length, m + ': no photo lost or drawn twice', { all: s.all, u: s.uniq });
  ok(new Set(s.top.map(burst)).size === n, m + ': never two of one burst', s.top); const used = new Set(s.top.map(burst)), want = Object.entries(sizes).map(([b, k]) => used.has(+b) ? k - 1 : k).sort().join(); ok(B.map(c => c.n).sort().join() === want, m + ': the rest of each burst stays one stack below', { got: B.map(c => c.n).sort().join(), want }); };
const home = await read(); ok(home.cells.length === 18 && home.cells.every(c => c.t === 'stack') && home.G.every((g, i) => +g[0].replace(/\D/g, '') >= 0), 'the shoot is eighteen stacks', home.cells.length);
await say('pick 6 photos that cover the whole day and put them up top, the rest by focus'); let s = await read(); set(s, 6, 'the set'); const t0 = s.top;
if (process.env.LUMINA_SHOT) await page.screenshot({ path: process.env.LUMINA_SHOT + '/bursts.png' });
await say('swap the second'); s = await read(); set(s, 6, '"swap the second"'); ok(burst(s.top[1]) !== burst(t0[1]), 'and the new one is another moment, not the same burst again', { t0, t: s.top });
await say('keep those'); s = await read(); set(s, 6, '"keep those"'); ok(s.kept === 6, 'six kept', s.kept);
for (let i = 0; i < 2; i++) await L(() => __lumina.logic().undo()); await wait(500); s = await read(); set(s, 6, 'undo'); ok(s.top.join() === t0.join(), 'undo: the first six', s.top);
await L(() => __lumina.logic().undo()); await wait(500); s = await read(); ok(JSON.stringify(s.G) === JSON.stringify(home.G) && s.cells.length === 18, 'undo again: every burst whole, as it was', s.cells.length);
await L(() => __lumina.logic().redo()); await wait(500); s = await read(); set(s, 6, 'redo');
ok(!errors.length, 'no page errors', errors);
fs.rmSync(tmp, { recursive: true, force: true }); await browser.close(); console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok'); process.exit(fails.length ? 1 : 0);
