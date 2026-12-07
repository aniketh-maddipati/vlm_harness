// Shared by ask-line.mjs and ask-bar.mjs: one browser, a 9-photo shoot on two days, start(ask) opening it in Cull, ok/finish.
// st(): crumbs / glimpse / chips are what shows above the text (after ⏎ only, since 2026-12-02); parts / notes are askCalc()'s own reading of the line while typing.
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

export async function askSetup(name, limit) {
deadline(name, limit);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };

const browser = await pw.chromium.launch();
// 9 photos on two days: five on day 1, four on day 2 (three of them one burst)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-ask-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const times = ['2026:09:01 10:00:00', '2026:09:01 10:05:00', '2026:09:01 10:10:00', '2026:09:01 10:40:00', '2026:09:01 10:45:00', '2026:09:02 09:00:00', '2026:09:02 09:00:01', '2026:09:02 09:00:02', '2026:09:02 09:30:00'];
(await makeJpegs(browser, times.length)).forEach((j, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: times[i], jpeg: j })));

const start = async (ask, opt = {}) => {
  const bridge = new Bridge(); if (opt.prep) opt.prep(bridge); const o = await open(browser, bridge, { ask, ...opt }), page = o.page;
  bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length === 9 && !l.state.realLoad; }, null, { timeout: 60000 });
  await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(500);
  const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 150) => { await page.keyboard.press(k); await wait(ms); };
  const st = () => L(() => { const l = __lumina.logic(), s = l.state, q = x => document.querySelector('[data-lumina="' + x + '"]'), day = id => l.data.byId[id].date10;
    return { ask: s.ask ? s.ask.q : null, line: !!q('ask-line'), focus: !!document.activeElement && document.activeElement.dataset.lumina === 'ask', footer: !!q('footer'), up: q('ask-up') ? q('ask-up').dataset.open : null,
      crumbs: [...document.querySelectorAll('[data-lumina="ask-crumb"]')].map(e => e.textContent), glimpse: q('ask-glimpse') ? q('ask-glimpse').textContent : '', ...(() => { try { const c = l.askCalc(); return { parts: c.crumbs.map(x => x.t + (x.n == null ? '' : x.n)), notes: c.gl || '' }; } catch (_) { return { parts: [], notes: '' }; } })(), chips: [...document.querySelectorAll('[data-lumina="ask-chip"]')].map(e => e.textContent), say: q('ask-say') ? q('ask-say').textContent : '', ghost: q('ask-ghost') ? q('ask-ghost').textContent : '',
      ring: [...document.querySelectorAll('[data-ask="1"]')].map(e => day(e.dataset.tile)).sort(), tagged: document.querySelectorAll('[data-ask]').length, dim: [...document.querySelectorAll('[data-tile]')].filter(e => getComputedStyle(e.firstElementChild).opacity !== '1' || getComputedStyle(e.firstElementChild).filter !== 'none').length,
      cells: l.layout().cells.filter(c => !(l.cvDim && l.cvDim(c.id))).map(c => day(c.id)), /* what the ask shows: a set found in place lights its photos and dims the rest (the temp-view rule) */ kept: l.kept().length, marks: Object.keys(s.marks).length, undo: s.undo.length, cur: s.cur, view: s.view, large: !!s.large, glance: !!s.glance, pass: s.pass || 1, has: !!window.LuminaAsk }; });
  const asked = await L(() => performance.getEntriesByType('resource').map(e => e.name).filter(n => /lumina-ask\.js/.test(n)));
  const type = async t => { await page.keyboard.type(t, { delay: 25 }); await wait(250); };
  return { ...o, page, bridge, asked, L, wait, key, st, type };
};
const D1 = '2026-09-01', D2 = '2026-09-02', days = (a, b) => Array(a).fill(D1).concat(Array(b).fill(D2));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// another shoot (a new folder name: the hide key is the shoot's top folder)
const shoot = async (nm, n = 3) => { const d = path.join(tmp, nm); fs.mkdirSync(d, { recursive: true }); (await makeJpegs(browser, n)).forEach((j, i) => fs.writeFileSync(path.join(d, 'DSC0' + (2001 + i) + '.ARW'), tiff({ date: '2026:09:03 1' + i + ':00:00', jpeg: j }))); return d; };
const finish = async () => { fs.rmSync(tmp, { recursive: true, force: true }); await browser.close(); console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok'); process.exit(fails.length ? 1 : 0); };
return { browser, ok, fails, start, D1, D2, days, same, shoot, finish, path };
}
