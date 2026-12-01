// Pick's ask line (an added element, Debug builds): lumina-ask.js loaded by the page when the host sets window.luminaAsk.
//   Without it the page shows no line and / does nothing. With it: / opens the line in the key bar, a phrase rings the
//   photos it would touch and counts them, ⏎ applies it through the page's own edits as one undo step, esc gives the
//   full shoot and then the keys back, and typing never reaches Pick's keys.
//   node Tests/web/ask-line.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-line.mjs', 240);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };

const browser = await pw.chromium.launch();
// 9 photos on two days: five on day 1, four on day 2 (three of them one burst)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-ask-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const times = ['2026:09:01 10:00:00', '2026:09:01 10:05:00', '2026:09:01 10:10:00', '2026:09:01 10:40:00', '2026:09:01 10:45:00', '2026:09:02 09:00:00', '2026:09:02 09:00:01', '2026:09:02 09:00:02', '2026:09:02 09:30:00'];
(await makeJpegs(browser, times.length)).forEach((j, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: times[i], jpeg: j })));

const start = async ask => {
  const bridge = new Bridge(), o = await open(browser, bridge, { ask }), page = o.page;
  bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length === 9 && !l.state.realLoad; }, null, { timeout: 60000 });
  await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(500);
  const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 150) => { await page.keyboard.press(k); await wait(ms); };
  const st = () => L(() => { const l = __lumina.logic(), s = l.state, q = x => document.querySelector('[data-lumina="' + x + '"]'), day = id => l.data.byId[id].date10;
    return { ask: s.ask ? s.ask.q : null, line: !!q('ask-line'), focus: !!document.activeElement && document.activeElement.dataset.lumina === 'ask', footer: !!q('footer'), up: q('ask-up') ? q('ask-up').dataset.open : null,
      crumbs: [...document.querySelectorAll('[data-lumina="ask-crumb"]')].map(e => e.textContent), glimpse: q('ask-glimpse') ? q('ask-glimpse').textContent : '', say: q('ask-say') ? q('ask-say').textContent : '', ghost: q('ask-ghost') ? q('ask-ghost').textContent : '',
      ring: [...document.querySelectorAll('[data-ask="1"]')].map(e => day(e.dataset.tile)).sort(), tagged: document.querySelectorAll('[data-ask]').length, dim: [...document.querySelectorAll('[data-tile]')].filter(e => getComputedStyle(e.firstElementChild).opacity !== '1' || getComputedStyle(e.firstElementChild).filter !== 'none').length,
      cells: l.layout().cells.map(c => day(c.id)), kept: l.kept().length, marks: Object.keys(s.marks).length, undo: s.undo.length, cur: s.cur, view: s.view, large: !!s.large, glance: !!s.glance, pass: s.pass || 1, has: !!window.LuminaAsk }; });
  const asked = await L(() => performance.getEntriesByType('resource').map(e => e.name).filter(n => /lumina-ask\.js/.test(n)));
  const type = async t => { await page.keyboard.type(t, { delay: 25 }); await wait(250); };
  return { ...o, page, bridge, asked, L, wait, key, st, type };
};
const D1 = '2026-09-01', D2 = '2026-09-02', days = (a, b) => Array(a).fill(D1).concat(Array(b).fill(D2));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ——— without the script: no line, / does nothing, ? is as it was
{
  const { ctx, page, errors, asked, key, st, wait } = await start(false);
  const s0 = await st();
  ok(!s0.has && !asked.length, 'no host flag: lumina-ask.js is not asked for and LuminaAsk is not defined', [s0.has, asked]);
  await key('Slash', 300);
  let s = await st();
  ok(s.ask === null && !s.line && s.tagged === 0 && s.up === null, 'no script: / opens no line and tags no tile', s);
  ok(same({ ...s, ask: 0 }, { ...s0, ask: 0 }), 'no script: / changes nothing', [s0, s]);
  await key('Shift+Slash', 300); s = await st();
  ok(s.glance, 'no script: ? still opens the keys sheet');
  ok(!(await page.evaluate(() => document.body.innerText.includes('the ask line'))), 'no script: the keys sheet has no ask line');
  await key('Escape', 300);
  ok(!(await st()).glance && errors.length === 0, 'no script: no page errors', errors);
  await ctx.close();
}

// ——— with the script
{
  const { ctx, page, errors, asked, key, st, type, wait, L } = await start(true);
  const s0 = await st();
  ok(s0.has && asked.length === 1, 'host flag: the page loads lumina-ask.js itself', [s0.has, asked]);
  ok(s0.ask === null && !s0.line && s0.tagged === 0 && same(s0.cells, days(5, 4)), 'the line starts closed, the grid whole', s0);

  await key('Slash', 300);
  let s = await st();
  ok(s.ask === '' && s.line && s.focus && !s.footer && s.up === '0', '/ opens the line in the key bar, focused, nothing above it yet', s);

  // typing: a preview, never Pick's keys
  await type('da'); s = await st();
  ok(s.ghost === 'day 1' && s.ask === 'da', 'ghost text ahead of the caret', s);
  await key('Tab', 250); s = await st();
  ok(s.ask === 'day 1 ' && s.focus, 'tab takes the ghost', s);
  ok(same(s.ring, days(5, 0)) && s.tagged === 9, 'day 1 rings the five photos of day 1 and no other', s.ring);
  ok(/^5 photos · ⏎$/.test(s.say) && s.crumbs[0] === 'day 15' && s.crumbs[s.crumbs.length - 1].endsWith('preview') && s.up === '1', 'the count shows in the crumbs and at the right end', s);
  ok(s.dim === 0, 'no tile is dimmed by the preview', s.dim);
  ok(/day 1 is 1 Sep/.test(s.glimpse), 'the glimpse line says how it read the phrase', s.glimpse);
  await key('Escape', 250); s = await st();
  ok(s.ask === '' && s.line && s.ring.length === 0 && s.up === '0', 'esc clears the line and keeps it open', s);
  await type('kr px u'); s = await st();
  ok(s.ask === 'kr px u' && s.marks === 0 && s.kept === 0 && s.cur === s0.cur && s.undo === 0 && s.pass === 1 && !s.large, 'typing letters reaches none of Pick\'s keys', s);
  await key('Enter', 250); s = await st();
  ok(s.marks === 0 && s.undo === 0 && /not a word it knows/.test(s.glimpse), '⏎ on a phrase it cannot read changes nothing and says why', s);
  await key('Escape', 200);

  // a view, then the full shoot again
  await type('day 1'); await key('Enter', 200); s = await st();
  ok(same(s.cells, days(5, 0)) && s.undo === 1 && s.marks === 0, '⏎ on "day 1" shows only day 1, as one undo step', s);
  ok(/show day 1 · 5 photos/.test(s.say) && s.ask === '', 'the line reports what it did', s.say);
  await wait(900); s = await st();
  ok(s.crumbs[s.crumbs.length - 1].endsWith('applied'), 'the last crumb counts to applied', s.crumbs);
  await key('Escape', 300); s = await st();
  ok(same(s.cells, days(5, 4)) && s.line, 'esc on the empty line returns to the full shoot', s);
  await key('ArrowUp', 250); s = await st();
  ok(s.ask === 'day 1', '↑ on an empty line recalls the last phrase', s.ask);
  await key('Enter', 300); s = await st();
  ok(same(s.cells, days(5, 0)), 'the recalled phrase applies again', s.cells);
  await key('Meta+KeyZ', 300); s = await st();
  ok(same(s.cells, days(5, 4)) && s.line, '⌘Z on the empty line undoes the view', s);
  await key('Escape', 300); s = await st();
  ok(s.ask === null && !s.line && s.footer !== undefined && s.tagged === 0, 'esc on the empty line closes it', s);
  const u0 = s.undo;
  await key('Enter', 300); s = await st();
  ok(s.kept === 1 && s.undo === u0 + 1, 'the keys are Pick\'s again (⏎ keeps)', s);
  await key('Meta+KeyZ', 300); s = await st();
  ok(s.kept === 0, '⌘Z undoes that keep');

  // keep, then the kept set, each one undo step of the page's own
  await key('Slash', 250); await type('day 2 keep'); s = await st();
  ok(same(s.ring, days(0, 4)) && /^4 photos · ⏎$/.test(s.say), '"day 2 keep" previews the four photos of day 2', s);
  let u1 = s.undo;
  await key('Enter', 300); s = await st();
  ok(s.kept === 4 && s.undo === u1 + 1 && same(s.cells, days(5, 4)), '⏎ keeps them: one undo step, the grid whole', s);
  ok(await L(() => { const l = __lumina.logic(); return l.kept().every(id => l.data.byId[id].date10 === '2026-09-02' && l.state.marks[id] === 'keep'); }), 'kept the way ⏎ keeps (marks = keep)');
  await type('kept'); s = await st();
  ok(same(s.ring, days(0, 4)) && s.crumbs[0] === 'kept4', '"kept" reads the page\'s kept set', s);
  await type(' drop'); await key('Enter', 300); s = await st();
  ok(s.kept === 0 && s.undo === u1 + 2, '"kept drop" un-keeps them in one step', s);
  await key('Escape', 200); await key('Escape', 300); s = await st();
  ok(!s.line, 'closed');
  await key('Meta+KeyZ', 300); s = await st();
  ok(s.kept === 4 && s.undo === u1 + 1, 'the page\'s ⌘Z brings the four back');
  await key('Meta+KeyZ', 300); s = await st();
  ok(s.kept === 0 && s.undo === u1, 'and ⌘Z again un-keeps them: each phrase was one step');

  // what this step does not do yet says so and changes nothing
  await key('Slash', 250); await type('day 1 warmer'); await key('Enter', 250); s = await st();
  ok(/looks arrive with the Edit step/.test(s.glimpse) && s.undo === u1 && s.ring.length === 0, 'a look word answers "looks arrive with the Edit step"', s);
  await key('Escape', 200); await type('by day'); await key('Enter', 250); s = await st();
  // rows by something else are the canvas layer's (window.luminaCanvas, in every build that has the ask line)
  ok(await L(() => { const c = window.luminaCanvas && window.luminaCanvas.current(); return !!c && c.groupBy === 'day'; }) && !/not here yet/.test(s.glimpse), 'by day: the canvas layer rows the photos by day', s.glimpse);
  await key('Escape', 300); ok(await L(() => window.luminaCanvas.current() === null), 'and esc puts the page\'s own rows back'); u1 = (await st()).undo;

  // the canvas layer, when a build has one, draws views and groups; the line's own filter stays out of it
  await L(() => { window.__cv = []; window.luminaCanvas = { arrange: a => { __cv.push(['arrange', a]); return true; }, reset: () => { __cv.push(['reset']); }, current: () => null }; });
  await type('day 2'); await key('Enter', 300); s = await st();
  let cv = await L(() => __cv);
  ok(cv.length === 1 && cv[0][0] === 'arrange' && cv[0][1].ids.length === 4 && same(s.cells, days(5, 4)) && s.undo === u1 + 1, 'with window.luminaCanvas the view goes through arrange()', [cv, s.cells]);
  await key('Escape', 300); cv = await L(() => __cv);
  ok(cv.length === 2 && cv[1][0] === 'reset', 'and esc calls reset()', cv);
  await type('day 1 by lens'); await key('Enter', 300); cv = await L(() => __cv);
  ok(cv.length === 3 && cv[2][1].groupBy === 'lens' && cv[2][1].ids.length === 5, 'a group goes through arrange({ids, groupBy})', cv);
  await key('Meta+KeyZ', 300); cv = await L(() => __cv);
  ok(cv.length === 4 && cv[3][0] === 'reset', '⌘Z of it calls reset()', cv);
  // the owner's sentence: one arrange with rows by similar, ranked by focus, focus marks; then pick one and lock through the canvas
  await L(() => { window.__cv = []; window.luminaCanvas = { arrange: a => { __cv.push(['arrange', a]); return true; }, reset: () => { __cv.push(['reset']); return true; }, current: () => null, mode: m => { __cv.push(['mode', m]); return true; }, lock: v => { __cv.push(['lock', v]); return true; } }; });
  await type('just give me rank by focus and if its show me whats in or out for each and you can tiebreak, then group the ones with similar subjects so i can just pick one and toss the rest. lock rows');
  await page.waitForTimeout(200); s = await st();
  ok(!/not a word/.test(s.glimpse) && /rank = most detail first/.test(s.glimpse), 'the whole sentence reads: no unknown word, the glimpse names the steps', s.glimpse);
  ok(same(s.crumbs.map(t => t.replace(/^›/, '').replace(/\d+$/, '')), ['everything', 'by similar', 'rank by focus', 'ties by time', 'in or out', 'pick one', 'lock rows', 'preview']), 'a crumb for every step, in order', s.crumbs);
  await key('Enter', 300); cv = await L(() => __cv);
  const ar = cv.find(x => x[0] === 'arrange');
  ok(ar && ar[1].groupBy === 'similar' && ar[1].orderBy === 'sharp' && ar[1].dir === 'desc' && ar[1].mark === 'focus' && ar[1].ids.length === 9, 'one arrange: rows by similar, ranked by focus, focus marks, all photos', cv);
  const rk = await L(ids => ids.map(id => __lumina.logic().data.byId[id].sharp || 0), ar ? ar[1].ids : []);
  ok(rk.length === 9 && rk.every((v, i) => i === 0 || rk[i - 1] >= v), 'the ids reach the canvas ranked, most detail first', rk);
  ok(same(cv.filter(x => x[0] !== 'arrange'), [['mode', 'pickOne'], ['lock', true]]), 'then pick one and lock through the canvas', cv);
  s = await st();
  ok(!s.line && await L(() => document.activeElement === document.body || !document.activeElement || document.activeElement.tagName !== 'INPUT'), 'pick one closes the line: the grid has the keys', s);
  await key('Meta+KeyZ', 300); cv = await L(() => __cv);
  ok(same(cv.slice(-2), [['reset'], ['mode', null]]), '⌘Z puts the grid back and leaves pick one', cv.slice(-2));
  // a canvas without these says so and changes nothing
  await L(() => { window.__cv = []; window.luminaCanvas = { arrange: a => { __cv.push(['arrange', a]); return true; }, reset: () => true, current: () => null }; });
  s = await st(); const u2 = s.undo;
  if (!s.line) await key('Slash', 250);
  await type('day 1 pick one'); await key('Enter', 250); s = await st();
  ok(/pick one is not here yet/.test(s.glimpse) && s.undo === u2, 'a canvas with no mode(): "pick one is not here yet"', s.glimpse);
  await key('Escape', 200);
  await L(() => { delete window.luminaCanvas; });
  await type('rank by focus'); await key('Enter', 250); s = await st();
  ok(/ranking is not here yet/.test(s.glimpse) && s.undo === u2, 'no canvas: "ranking is not here yet"', s.glimpse);
  await key('Escape', 200); await key('Escape', 300);

  // ? is still the keys sheet, and with the script it names the line
  s = await st();
  ok(!s.line, 'closed again', s);
  await key('Shift+Slash', 300); s = await st();
  ok(s.glance && await page.evaluate(() => document.body.innerText.includes('the ask line')), '? still opens the keys sheet, which now lists /');
  await key('Escape', 300);
  ok(errors.length === 0, 'no page errors', errors);
  await ctx.close();
}

fs.rmSync(tmp, { recursive: true, force: true });
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
