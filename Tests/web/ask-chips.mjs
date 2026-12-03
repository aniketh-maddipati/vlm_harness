// Stacked asks (2026-12-02, the owner: "show automobile, or motorcycle, or scooter" let the tower in, and every follow-up
//   started over): the ask showing stays in the line as chips, one per part with its own count (or inside a group, and
//   between groups); a chip clicked is taken out and the rest runs; a follow-up edits the chips ("also …" adds to the group,
//   "only …" / "and …" adds a filter, "not …" takes out) instead of starting over; one the line can't read goes to the model
//   with the ask showing; esc ends it.
//   node Tests/web/ask-chips.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-chips.mjs', 180);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askc-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const times = ['2026:09:01 09:00:00', '2026:09:01 09:05:00', '2026:09:01 09:10:00', '2026:09:01 09:20:00', '2026:09:01 10:30:00'];
(await makeJpegs(browser, times.length)).forEach((j, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: times[i], jpeg: j })));

const bridge = new Bridge(), { page, errors } = await open(browser, bridge, { ask: true });
bridge.tags = { 'Shoot/DSC01002.ARW': { labels: ['cityscape'], faces: 0, text: ['BUND'] }, 'Shoot/DSC01001.ARW': { labels: ['automobile'], faces: 0, text: [] }, 'Shoot/DSC01004.ARW': { labels: ['scooter'], faces: 0, text: [] }, 'Shoot/DSC01003.ARW': { labels: ['cityscape'], faces: 0, text: ['the bund 1921'] } };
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
const vm = () => L(() => [...document.querySelectorAll('[data-lumina=ask-crumb]')].map(e => e.textContent.replace(/^›/, '') + (e.dataset.cut === '1' ? ' ✕' : '')));   // the chips shown: after ⏎, and on an empty line with an ask showing
const cm = () => L(() => __lumina.logic().askCalc().crumbs.map(x => x.t + (x.n == null ? '' : String(x.n) + (x.u ? ' · ' + x.u + ' can’t tell' : '')) + (x.cut != null ? ' ✕' : '')));   // the same parts while typing (2026-12-02: nothing shows above the text then), with their counts, from askCalc
await L(() => { const S = { bund: ['DSC01002', 'DSC01003', 'DSC01004'], night: ['DSC01003', 'DSC01004', 'DSC01005'], automobile: ['DSC01001', 'DSC01002'], scooter: ['DSC01004'], tower: ['DSC01003'] };
  const T = { tower: ['DSC01002'] };   // what the Mac keeps from Vision's sure labels and the 4B tags, not the image match
  const U = { night: ['DSC01001'], tower: ['DSC01004'] };   // the Mac's can't-tell band: counted on the chip, never shown, never taken by a "not"
  window.lumina.match = o => { (window.__matchAsks = window.__matchAsks || []).push(o); const f = S[o.content.toLowerCase()] || [], t = T[o.content.toLowerCase()] || [], keep = [...new Set(f.concat(t))].map(x => 'Shoot/' + x + '.ARW');
    return Promise.resolve({ scores: Object.fromEntries(f.map(x => ['Shoot/' + x + '.ARW', 0.5])), cut: 0.05, best: 0.5, found: keep.length > 0, sure: [], kept: f.length, keep, unsure: (U[o.content.toLowerCase()] || []).map(x => 'Shoot/' + x + '.ARW') }); };
  window.lumina.matchIndex = () => Promise.resolve({ indexed: 5, total: 5, running: false, model: 'stub' }); });
const reopen = async () => { await L(() => __lumina.logic().askOpen()); await wait(300); };
// after ⏎ nothing shows above the line (2026-12-03: the step's report is the one line); the chips of the ask showing are there once the line is reopened
const shown = async () => { const flash = await vm(); if (flash.length) return ['shown right after ⏎: ' + flash.join(' | ')]; await reopen(); return vm(); };
await key('Slash', 300); await type('x'); await key('Backspace', 1200); await reset();   // matchIndex read once

await key('Slash', 300); await type('show automobile, or scooter'); await key('Enter', 1500);
let s = await st(), u = await shown();
ok(u[0] === '“automobile”2 ✕' && u[1] === 'or “scooter”1 ✕' && JSON.stringify(s.files) === '["DSC01001.ARW","DSC01002.ARW","DSC01004.ARW"]', 'applied: one chip per part with its own count, each can be taken out', { u, s });
await reopen(); u = await vm();
ok(u[0] === '“automobile”2 ✕', 'reopened on an empty line: the chips of the ask showing', u);
await type('only night'); await wait(150); u = await cm();
ok(u.some(t => /automobile/.test(t) && /night/.test(t)) && (await st()).q === 'only night' && (await vm()).length === 0, 'a follow-up reads as the ask showing with it (the line shows what was typed, the parts on askCalc; nothing above the text)', u);
// counting while typing: once the line has rested 450 ms the parts are matched without the 4B's found check, each chip counts before ⏎, then the checked match runs so the count settles on ⏎'s
const asks = n => L(k => (window.__matchAsks || []).slice(k), n), nq0 = (await asks(0)).length; await wait(700); u = await cm();
let quick = await asks(nq0);
ok(u[0] === '“automobile”2 ✕' && u.some(t => /and “night”3/.test(t)) && quick.length >= 3 && quick.slice(0, 3).every(m => m.check === false) && quick.slice(3).every(m => m.check !== false && quick.slice(0, 3).some(x => x.content === m.content)), 'the parts count while typing: each asked with check false first; a closer look only for a part the quick answer found nothing for (B1, speed)', { u, quick });
const say0 = await L(() => (document.querySelector('[data-lumina=ask-say]') || {}).textContent);
ok(say0 === '1 photo', '…and the line counts the photos the whole ask would show, right of the text', say0);
const gl0 = await L(() => __lumina.logic().askCalc().gl);
ok(/1 can’t tell \(a faint likeness/.test(gl0), "…and askCalc counts the photo night can't tell about", gl0);
await key('Enter', 1500); s = await st(); u = await shown();
const full = await asks(nq0 + 3);
ok(full.length >= 1 && full.every(m => !('check' in m)) && full.some(m => m.content === 'night'), '⏎ runs the full match, with the found check (words already matched in full are remembered, so only night is asked)', full.map(m => [m.content, m.check]));
ok(JSON.stringify(s.files) === '["DSC01004.ARW"]' && u.some(t => /and “night”3/.test(t)), '"only night": the ask showing, and night', { u, s });
ok(u.some(t => /^and “night”3 · 1 can’t tell/.test(t)), "can't tell: the automobile photo night can't tell about is counted on night's chip, not shown", u);
await reopen(); await type('also bund'); await key('Enter', 1500); s = await st(); u = await shown();
ok(JSON.stringify(s.files) === '["DSC01003.ARW","DSC01004.ARW"]' && u.some(t => /or “bund”3/.test(t)), '"also bund" joins the group', { u, s });
// "not the tower": taken out by what the photos show
await reopen(); await type('not the tower'); await key('Enter', 1500); s = await st(); u = await shown();
ok(!s.files.includes('DSC01003.ARW') && s.files.includes('DSC01004.ARW') && u.some(t => /tower/.test(t) && / ✕$/.test(t)), '"not the tower" takes out what looks like the tower, as a chip of its own', { u, s });
ok(u.some(t => /^not “tower”\d · 1 can’t tell/.test(t)), "…and the scooter photo it can't tell about stays, counted on the not chip, never dropped silently", u);
await page.click('[data-lumina=ask-crumb][data-cut="1"]'); await wait(1500); s = await st(); u = await shown();
ok(!u.some(t => /automobile/.test(t)) && u.some(t => /bund/.test(t)), 'a chip clicked is taken out and the rest runs', { u, s });

// a follow-up the line can't read goes to the model with the ask showing
const n0 = (bridge.asked || []).length;
await reopen(); await type('what about the blurry ones'); await key('Enter', 900);
const asked = (bridge.asked || []).slice(n0).find(m => /Showing now: show scooter/.test(m.user || ''));
ok(!!asked && /Follow-up: what about the blurry ones/.test(asked.user), 'the model is asked with the ask showing', (bridge.asked || []).slice(n0).map(m => m.user));
await reset(); await reset(); s = await st();
ok(!(await L(() => __lumina.logic().askBaseOn())), 'esc ends the ask showing', s);
await key('Slash', 300); await type('only night'); await wait(400); u = await cm();
ok(!u.some(t => /scooter/.test(t)), 'after esc a line starts over', u);
await reset();

// "not": what the Mac keeps for the without word (its tags and labels too) is taken out, in one ask and in a follow-up
await key('Slash', 300); await type('bund not the tower'); await key('Enter', 1500); s = await st(); u = await shown();
ok(JSON.stringify(s.files) === '["DSC01004.ARW"]' && u.some(t => /^“bund”1/.test(t)) && u.some(t => /^not “tower”2 · 1 can’t tell/.test(t)), '"bund not the tower": the tower by image and by tag both go, on a chip of its own; the one it can\'t tell about stays, counted', { u, s });
await reset(); await reset();
await key('Slash', 300); await type('show automobile, or bund'); await key('Enter', 1500);
await reopen(); await type('not the tower'); await key('Enter', 1500); s = await st(); u = await shown();
ok(JSON.stringify(s.files) === '["DSC01001.ARW","DSC01004.ARW"]' && u.some(t => /not “tower”2/.test(t)), 'a follow-up "not the tower" on chips: by image and by tag both go', { u, s });
await reset(); await reset();
// the grammar's other not-words work as follow-ups too, and a follow-up asks the matcher only for its new word
await key('Slash', 300); await type('show automobile, or bund'); await key('Enter', 1500);
const nd = (await asks(0)).length; await reopen(); await type('ditch the tower'); await key('Enter', 1500); s = await st(); u = await shown();
ok(JSON.stringify(s.files) === '["DSC01001.ARW","DSC01004.ARW"]' && u.some(t => /not “tower”2/.test(t)) && u.some(t => /automobile/.test(t)), '"ditch the tower" as a follow-up keeps its base and takes the tower out', { u, s });
const since = (await asks(nd)).filter(m => !('check' in m));
ok(since.every(m => /^tower$/i.test(m.content)), 'the follow-up asks the matcher for its new word only (or none, when it was asked before); the earlier words are remembered', since.map(m => m.content));
await reset(); await reset();

ok(!errors.length, 'no page errors', errors);
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? '\n' + fails.length + ' failed' : '\nall ok'); process.exit(fails.length ? 1 : 0);
