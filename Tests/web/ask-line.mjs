// Pick's ask line (an added element, Debug builds): lumina-ask.js loaded by the page when the host sets window.luminaAsk.
//   Without it the page shows no line and / does nothing. With it: / opens the line in the key bar, a phrase rings the
//   photos it would touch and counts them, ⏎ applies it through the page's own edits as one undo step, esc gives the
//   full shoot and then the keys back, and typing never reaches Pick's keys. Closed or put away it rests as a slim bar where the card opens (⇧⌘K or × hides it until the next /).
//   node Tests/web/ask-line.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-line.mjs', 480);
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
      crumbs: [...document.querySelectorAll('[data-lumina="ask-crumb"]')].map(e => e.textContent), glimpse: q('ask-glimpse') ? q('ask-glimpse').textContent : '', chips: [...document.querySelectorAll('[data-lumina="ask-chip"]')].map(e => e.textContent), say: q('ask-say') ? q('ask-say').textContent : '', ghost: q('ask-ghost') ? q('ask-ghost').textContent : '',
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
  ok(same(s.crumbs.map(t => t.replace(/^›/, '').replace(/\d+$/, '')), ['rank by focus · ties by time · in or out', 'by similar · pick one · lock rows', 'preview']), 'a chip for each step said (", then" splits them), in order', s.crumbs);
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

  // steps in a row: one chip per step, one arrange, one undo step; then chips for what next; a word it doesn't know offers the nearest
  {
    await L(() => { window.__cv = []; let cur = null; window.luminaCanvas = { arrange: a => { __cv.push(['arrange', a]); cur = { ids: a.ids, groupBy: a.groupBy || null, orderBy: a.orderBy || null, dir: a.dir || null, mark: a.mark || null }; return true; }, reset: () => { cur = null; __cv.push(['reset']); return true; }, current: () => cur, mode: m => { __cv.push(['mode', m]); return true; }, propose: ids => { __cv.push(['propose', ids]); return true; }, lock: v => true }; });
    if (!(await st()).line) await key('Slash', 250);
    const k0 = (await st()).kept, u0 = (await st()).undo;
    await type('day 1 in a row, then sharpest first, then clear the rest'); let s = await st();
    ok(same(s.crumbs.map(t => t.replace(/^›/, '').replace(/\d+$/, '')), ['day 1 · one row', 'rank by focus', 'the rest · un-keep', 'preview']), 'a chain: one chip per step', s.crumbs);
    await key('Enter', 400); let cv = await L(() => __cv); s = await st();
    const ar = cv.filter(x => x[0] === 'arrange').pop();
    ok(ar && ar[1].groupBy === 'none' && ar[1].orderBy === 'sharp' && same(await L(ids => ids.map(id => __lumina.logic().data.byId[id].date10), ar[1].ids), days(5, 0)), 'one arrange: day 1, one row, ranked', ar);
    ok(s.undo === u0 + 1, 'the chain is one undo step', [u0, s.undo]);
    await wait(1700); s = await st();
    ok(s.chips.length >= 2 && s.chips.includes('keep these') && s.chips.includes('sharpest first') === false, 'after a view: chips for what next, none already in place', s.chips);
    const before = (await L(() => __cv.length));
    await L(() => [...document.querySelectorAll('[data-lumina="ask-chip"]')].find(e => e.textContent === 'keep these').click()); await wait(300); s = await st();
    ok(s.ask === 'keep these' && s.undo === u0 + 1 && s.kept === k0 && (await L(() => __cv.length)) === before, 'a change chip fills the line and waits for ⏎', s);
    ok(s.crumbs.some(t => /^›?these5$/.test(t)), '…on the photos on screen: these 5', s.crumbs);
    await key('Enter', 400); s = await st();
    ok(s.kept === k0 + 5 - (await L(() => __lumina.logic().kept().filter(id => __lumina.logic().data.byId[id].date10 !== '2026-09-01').length)) || s.kept >= 5, 'keep these keeps the 5 on screen', s.kept);
    ok(s.undo === u0 + 2, '…as one more undo step', s.undo);
    await key('Meta+KeyZ', 300); s = await st();
    ok(s.kept === k0, '⌘Z takes the keep back', [k0, s.kept]);
    await key('Escape', 200); if (!(await st()).line) await key('Slash', 250);
    await type('day 1'); await key('Enter', 300); await wait(1700);
    const n0 = (await L(() => __cv.length)); s = await st();
    await L(() => { const c = [...document.querySelectorAll('[data-lumina="ask-chip"]')].find(e => e.textContent === 'sharpest first'); if (c) c.click(); }); await wait(400); s = await st();
    const last = (await L(() => __cv)).slice(n0).filter(x => x[0] === 'arrange').pop();
    ok(last && last[1].orderBy === 'sharp' && last[1].ids.length === 5, 'a view chip runs at once on the photos on screen', last);
    await key('Escape', 200); await key('Escape', 200); if (!(await st()).line) await key('Slash', 250);
    await type('by focus'); await key('Enter', 300);
    ok((await L(() => __cv)).filter(x => x[0] === 'arrange').pop()[1].groupBy === 'focus', 'by focus: rows by focus through the canvas');
    await key('Escape', 200); if (!(await st()).line) await key('Slash', 250);
    const u4 = (await st()).undo; await type('newest first'); await key('Enter', 300); s = await st();
    ok(/newest first is not here yet/.test(s.glimpse) && s.undo === u4, 'newest first on a canvas without it: says so, no undo step', [s.glimpse, s.undo, u4]);
    await key('Escape', 200); await key('Escape', 200); if (!(await st()).line) await key('Slash', 250);
    await type('keeprs day 1'); s = await st();
    ok(/not used: keeprs/.test(s.glimpse) && !/try “/.test(s.glimpse) && !s.chips.some(x => /^try/.test(x)) && /photos · ⏎$/.test(s.say), 'a word it can\'t read beside a view: named as not used, no other word offered, and the view can run', [s.glimpse, s.chips, s.say]);
    const u3 = s.undo; await key('Enter', 250); s = await st();
    ok(s.undo === u3 + 1 && s.kept === (await st()).kept, '…⏎ shows day 1; the word is left out', [s.undo, u3]);
    await key('Meta+KeyZ', 300); await key('Escape', 200); await key('Escape', 200); if (!(await st()).line) await key('Slash', 250);
    await type('day 1 keeprs keep'); s = await st(); const u3b = s.undo; await key('Enter', 250); s = await st();
    ok(s.undo === u3b && /not a word it knows/.test(s.glimpse) && !/try “/.test(s.glimpse), '…but beside a change to the picks it stops the phrase, and says which word', [s.undo, s.glimpse]);
    await key('Escape', 200); await key('Escape', 200); if (!(await st()).line) await key('Slash', 250);
    const n5 = await L(() => __cv.length), u5 = (await st()).undo, k5 = (await st()).kept;
    await type('clear the deck'); await key('Enter', 400); s = await st(); const fp = (await L(() => __cv)).slice(n5);
    const pr = fp.find(x => x[0] === 'propose');
    ok(pr && pr[1].length >= 1 && fp.some(x => x[0] === 'mode' && x[1] === 'first') && !s.line && s.kept === k5 && s.undo === u5, 'clear the deck: picks proposed to the canvas, its first-pass keys on, the line closed, nothing kept', [fp, s.line, s.kept]);
    await L(() => { delete window.luminaCanvas.propose; }); await key('Slash', 250);
    await type('first pass'); await key('Enter', 400); s = await st();
    ok(s.line && s.undo === u5 + 1, 'without propose: the picks as a view, as before', s);
    await key('Escape', 200); await key('Escape', 200); await key('Escape', 300);
    await L(() => { delete window.luminaCanvas; });
  }

  // ? is still the keys sheet, and with the script it names the line
  s = await st();
  ok(!s.line, 'closed again', s);
  await key('Shift+Slash', 300); s = await st();
  ok(s.glance && await page.evaluate(() => document.body.innerText.includes('the ask line')), '? still opens the keys sheet, which now lists /');
  await key('Escape', 300);
  ok(errors.length === 0, 'no page errors', errors);
  await ctx.close();
}

// ——— the resting bar: always there, the card's width, opens with /, ⌘K or a click, and holds what the line held when it is put away
{
  const { ctx, page, errors, key, st, type, wait, L } = await start(true);
  const shots = process.env.ASK_SHOTS, shot = async n => { if (shots) { await wait(400); await page.screenshot({ path: path.join(shots, n + '.png') }); } };
  const pill = () => L(() => { const e = document.querySelector('[data-lumina="ask-rest"]'), a = document.querySelector('[data-lumina="ask-rest-act"]'), t = document.querySelector('[data-lumina="ask-rest-t"]'), r = e && e.getBoundingClientRect(), hit = q => { const n = document.querySelector(q), b = n && n.getBoundingClientRect(); return !!b && b.height > 0 && b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom; };
    return e ? { state: e.dataset.state, t: t.textContent, act: a ? a.textContent : '', w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), right: Math.round(innerWidth - r.right), want: Math.min(940, innerWidth - 40), grid: (() => { const g = document.querySelector('[data-screen-label="1 Cull"]'), q = g.getBoundingClientRect(), pad = Math.max(16, Math.min(40, innerWidth * 0.022)), t = [...document.querySelectorAll('[data-tile]')].map(x => x.getBoundingClientRect().left); return { l: Math.round(q.left + pad), r: Math.round(innerWidth - (q.left + g.clientWidth - pad)), tile: t.length ? Math.round(Math.min(...t)) : null }; })(), hide: !!document.querySelector('[data-lumina="ask-hide"]'), bar: hit('[data-lumina="keybar"]'), tray: hit('[data-lumina="keepers-tray"]') } : null; });
  let p = await pill(), s = await st();
  ok(p && p.state === 'rest' && /^Find or change photos/.test(p.t) && !p.act && p.h === 64 && Math.abs(p.left - p.grid.l) <= 1 && Math.abs(p.right - p.grid.r) <= 1 && Math.abs(p.left - p.grid.tile) <= 2 && p.hide && s.ask === null && !s.line, 'closed, the line rests as a slim bar: the photo grid\'s left and right edges, 64 px, the placeholder and a hide button', p);
  ok(!p.bar && !p.tray, '…clear of the key bar and the tray', p);
  { const o = await L(() => { const e = document.querySelector('[data-lumina="ask-rest"]'), t = document.querySelector('[data-lumina="ask-rest-t"]'); return [getComputedStyle(e).opacity, getComputedStyle(t).color, getComputedStyle(t).fontSize]; }); ok(o[0] === '1' && o[1] === 'rgb(154, 149, 141)' && o[2] === '20px', '…at full strength, not dimmed: opacity 1, the placeholder in #9A958D at 20 px', o); }
  const grid = () => L(() => { const g = document.querySelector('[data-screen-label="1 Cull"]').getBoundingClientRect(), b = document.querySelector('[data-lumina="ask-rest"]'); return { bottom: Math.round(g.bottom), h: Math.round(g.height), bar: b ? Math.round(b.getBoundingClientRect().top) : null }; });
  { const g = await grid(); ok(g.bottom <= g.bar, 'the grid ends above the bar: no row is ever drawn under it', g); }
  ok(s.tagged === 0 && !s.focus, 'the resting bar takes no keys and rings no tile', s);
  await shot('pill-1-rest');
  await key('Enter', 250); s = await st();
  ok(s.kept === 1, 'with the bar resting the keys are Pick\'s (⏎ keeps)', s.kept);
  await key('Meta+KeyZ', 250);
  const g0 = await grid();
  await key('Meta+KeyK', 300); s = await st(); p = await pill();
  ok(s.line && s.focus && !p, '⌘K opens the card and the bar gives way to it', [s.line, s.focus, p]);
  { const g1 = await grid(); ok(g1.h === g0.h, '…and the grid keeps its height (no jump as the card opens)', [g0, g1]); }
  await key('Escape', 350); s = await st(); p = await pill();
  ok(!s.line && p && p.state === 'rest', 'esc on the empty line puts it back to the bar', [s.line, p]);
  await page.click('[data-lumina="ask-rest"]'); await wait(300); s = await st();
  ok(s.line && s.focus, 'a click on the bar opens the card', s);
  await type('day 1');
  await page.mouse.click(1200, 300); await wait(400); s = await st(); p = await pill();
  ok(!s.line && s.ask === 'day 1' && p && p.state === 'text' && p.t === 'day 1' && s.ring.length === 0, 'a click on the grid puts a half-typed phrase away in the bar, with no preview left on the tiles', [s.ask, p, s.ring]);
  await shot('pill-2-text');
  await key('Slash', 300); s = await st();
  ok(s.line && s.focus && s.ask === 'day 1' && s.ring.length === 5, '/ brings the phrase back as it was', s);
  await key('Enter', 250); await wait(3600); s = await st(); p = await pill();
  ok(!s.line && p && p.state === 'done' && /show day 1 · 5 photos/.test(p.t) && p.act === 'undo' && same(s.cells, days(5, 0)), 'after a step the card puts itself away: the bar says what was done and offers undo', [s.line, p]);
  await shot('pill-3-done');
  await page.click('[data-lumina="ask-rest-act"]'); await wait(400); s = await st(); p = await pill();
  ok(same(s.cells, days(5, 4)) && s.undo === 0 && !s.line && p && p.state === 'rest' && s.ask === null, 'undo on the bar takes the step back and the bar rests', [s.cells.length, s.undo, p]);
  await key('Slash', 250); await type('day 2'); await key('Enter', 250); await wait(3600); await wait(6300); s = await st(); p = await pill();
  ok(p && p.state === 'done' && /show day 2 · 4 photos/.test(p.t) && p.act === 'undo' && same(s.cells, days(0, 4)), 'the applied chip stays, with its undo, while that step is the last thing done', p);
  await key('Enter', 300); s = await st(); p = await pill();
  ok(s.kept === 1 && p && p.state === 'view' && p.t === 'showing 4 photos' && p.act === 'all' && same(s.cells, days(0, 4)), 'after the next edit the bar names the view that is still on, with a way back', [s.kept, p]);
  await shot('pill-4-view');
  await page.click('[data-lumina="ask-rest-act"]'); await wait(400); s = await st(); p = await pill();
  ok(same(s.cells, days(5, 4)) && p && p.state === 'rest' && s.ask === null, 'all on the bar shows every photo again', [s.cells.length, p]);
  await key('Space', 400); p = await pill(); s = await st();
  ok(s.large && !p, 'the large view (Space) has no bar', [s.large, p]);
  await key('Escape', 400);
  await page.click('[data-lumina="ask-hide"]'); await wait(300); p = await pill(); s = await st();
  ok(!p && !s.line && !s.focus, 'the bar\'s × hides it', p);
  await key('Enter', 250); s = await st();
  ok(s.kept === 1 && !(await pill()), '…the keys stay Pick\'s and it stays hidden', s.kept); await key('Meta+KeyZ', 250);
  await key('Slash', 300); s = await st();
  ok(s.line && s.focus, '…until the next /, which opens the card', s);
  await key('Escape', 350); p = await pill();
  ok(p && p.state === 'rest', '…and closed, the bar is back', p);
  await key('Shift+Meta+KeyK', 300); p = await pill(); s = await st();
  ok(!p && !s.line, '⇧⌘K hides it too', p);
  await key('Meta+KeyK', 300); s = await st();
  ok(s.line && s.focus, '⌘K brings it back open', s);
  await key('Shift+Meta+KeyK', 300); p = await pill(); s = await st();
  ok(!p && !s.line && !s.focus, '⇧⌘K in the open line puts it away hidden', [p, s.line]);
  await key('Slash', 300); await key('Escape', 300);
  await shot('pill-1b-bar');
  await key('Slash', 300); await type('day 1 ke'); await key('Tab', 250); await shot('pill-5-open');
  ok(errors.length === 0, 'the bar: no page errors', errors);
  await ctx.close();
}

// ——— the suggestion row and the painted words
{
  const { ctx, page, errors, key, st, type, wait, L } = await start(true);
  const shots = process.env.ASK_SHOTS, shot = async n => { if (shots) { await wait(400); await page.screenshot({ path: path.join(shots, n + '.png') }); } };
  const sug = () => L(() => { const r = document.querySelector('[data-lumina="ask-sug"]'); return { open: r ? r.dataset.open : null, list: [...document.querySelectorAll('[data-lumina="ask-sug-i"]')].map(e => e.querySelector('[data-lumina="ask-sug-w"]').textContent + (e.dataset.on === '1' ? '*' : '')), n: [...document.querySelectorAll('[data-lumina="ask-sug-i"]')].map(e => e.textContent.replace(/tab$/, '')) }; });
  const paint = () => L(() => [...document.querySelectorAll('[data-lumina="ask-ghost"] [data-k]')].filter(e => e.dataset.k !== 'space').map(e => e.textContent + ':' + e.dataset.k + ':' + getComputedStyle(e).color));
  const fit = () => L(() => { const i = document.querySelector('[data-lumina="ask"]'), g = document.querySelector('[data-lumina="ask-ghost"]'), cs = getComputedStyle(i), one = document.createElement('span'); one.style.cssText = 'position:absolute;visibility:hidden;white-space:pre'; one.textContent = i.value; g.parentNode.appendChild(one); const whole = one.getBoundingClientRect().width; one.remove();
    const typed = [...g.querySelectorAll('[data-k]')].reduce((w, e) => w + e.getBoundingClientRect().width, 0); return { typed: Math.round(typed * 10) / 10, input: Math.round(whole * 10) / 10, color: cs.color, left: Math.round((g.getBoundingClientRect().left - i.getBoundingClientRect().left) * 10) / 10 }; });
  await key('Slash', 300);
  let g = await sug();
  ok(g.open === '1' && g.list[0] === 'day 1*' && g.list.includes('day 2') && g.list.length <= 5 && g.n[0] === 'day 15', 'an empty line offers where to start, the first one chosen, each with its count', g);
  await shot('sug-1-empty');
  await key('ArrowDown', 200); g = await sug();
  ok(g.list[1] === 'day 2*' && g.list[0] === 'day 1', '↓ moves the choice along', g.list);
  await key('Enter', 250); let s = await st();
  ok(s.ask === 'day 2 ' && s.undo === 0, '⏎ on a word chosen with ↓ takes the word, and applies nothing', [s.ask, s.undo]);
  ok(same(s.ring, days(0, 4)), 'the taken word previews at once', s.ring);
  await type('ke'); g = await sug(); s = await st();
  ok(g.list[0] === 'keep*' && s.ghost === 'day 2 keep', 'typing narrows the row; the ghost is the chosen word', [g.list, s.ghost]);
  await page.click('[data-lumina="ask-sug-i"]'); await wait(250); s = await st();
  ok(s.ask === 'day 2 keep ' && s.focus, 'a click on a word takes it and the keys stay in the line', [s.ask, s.focus]);
  let p = await paint();
  ok(p.length === 3 && /^day:scope:rgb\(239, 236, 230\)$/.test(p[0]) && /^2:scope:/.test(p[1]) && /^keep:verb:rgb\(255, 210, 122\)$/.test(p[2]), 'who is painted white and what gold, as typed', p);
  let f = await fit();
  ok(Math.abs(f.typed - f.input) < 0.3 && f.left === 0 && /rgba\(0, 0, 0, 0\)/.test(f.color), 'the painted words sit exactly under the see-through input', f);
  await shot('sug-2-painted');
  await type('the zzq'); p = await paint();
  ok(p.some(x => /^the:fill:rgb\(154, 149, 141\)$/.test(x)) && p.some(x => /^zzq:live:/.test(x)), 'a joining word is dimmed; a word still being typed is not marked', p);
  await type(' now'); p = await paint();
  ok(p.some(x => /^zzq:unknown:rgb\(255, 138, 122\)$/.test(x)) && await L(() => /wavy/.test(getComputedStyle(document.querySelector('[data-lumina="ask-ghost"] [data-k="unknown"]')).textDecoration)), 'a word it does not know turns red with a wavy line once it is finished', p);
  await shot('sug-3-unknown');
  s = await st();
  ok(s.marks === 0 && s.undo === 0, 'none of this changed a photo', [s.marks, s.undo]);
  await key('Escape', 250); await key('Escape', 350);
  ok(errors.length === 0, 'suggestions: no page errors', errors);
  await ctx.close();
}

// ——— history (↑ ↓ through what was asked in this shoot) and the empty line's starters
{
  const { ctx, page, errors, key, st, type, wait, L } = await start(true);
  const shots = process.env.ASK_SHOTS, shot = async n => { if (shots) { await wait(400); await page.screenshot({ path: path.join(shots, n + '.png') }); } };
  const row = () => L(() => [...document.querySelectorAll('[data-lumina="ask-sug-i"]')].map(e => e.dataset.kind + ':' + e.querySelector('[data-lumina="ask-sug-w"]').textContent + (e.dataset.on === '1' ? '*' : '')));
  const ask = async t => { await key('Slash', 250); await type(t); await key('Enter', 300); await key('Escape', 300); await key('Escape', 400); };
  await key('Slash', 300); let r = await row();
  ok(r[0] === 'start:day 1*' && r[1] === 'start:day 2' && !r.some(x => /^recent/.test(x)) && !r.some(x => /:(photos|raw)\*?$/.test(x)), 'a new shoot: the empty line starts from its days, nothing asked before, and no word that names every photo', r);
  await key('ArrowUp', 200); let s = await st();
  ok(s.ask === '', '↑ with nothing asked before does nothing', s.ask);
  await key('Escape', 350);
  await ask('day 1'); await ask('day 2'); await ask('day 1 keep');
  s = await st();
  ok(s.kept === 5 && !s.line, 'three phrases applied', [s.kept, s.line]);
  await key('Slash', 300); r = await row();
  ok(r[0] === 'recent:day 2*' && r[1] === 'recent:day 1' && r.some(x => x === 'start:kept') && r.some(x => x === 'start:undecided') && !r.some(x => /day 1 keep/.test(x)), 'the empty line now leads with what was asked, newest first; a phrase with nothing left to do is not offered; kept and undecided join the starters', r);
  await shot('hist-1-empty');
  await key('ArrowUp', 200); s = await st();
  ok(s.ask === 'day 1 keep', '↑ is the last phrase asked', s.ask);
  await key('ArrowUp', 200); s = await st(); const a2 = s.ask;
  await key('ArrowUp', 200); s = await st(); const a3 = s.ask;
  await key('ArrowUp', 200); s = await st();
  ok(a2 === 'day 2' && a3 === 'day 1' && s.ask === 'day 1', '↑ again walks back to the first and stops there', [a2, a3, s.ask]);
  await key('ArrowDown', 200); s = await st(); const d1 = s.ask;
  await key('ArrowDown', 200); await key('ArrowDown', 200); s = await st();
  ok(d1 === 'day 2' && s.ask === '', '↓ comes forward and past the newest the line is empty again', [d1, s.ask]);
  await key('Tab', 250); s = await st();
  ok(s.ask === 'day 2 ' && same(s.ring, days(0, 4)), 'tab takes the phrase asked before, previewed', [s.ask, s.ring]);
  await key('Escape', 250); await key('Escape', 400);
  const stored = await L(() => JSON.parse(localStorage.getItem('lumina-ask-history') || '{}'));
  ok(same(Object.values(stored), [['day 1', 'day 2', 'day 1 keep']]) && Object.keys(stored)[0] === 'Shoot', 'the phrases are kept by the shoot\'s folder name, oldest first', stored);
  await page.reload(); await page.waitForFunction(() => window.__lumina && __lumina.logic && __lumina.logic(), null, { timeout: 30000 }).catch(() => {});
  ok(same(Object.values(await L(() => JSON.parse(localStorage.getItem('lumina-ask-history') || '{}'))), [['day 1', 'day 2', 'day 1 keep']]), 'and are still there after the page loads again');
  ok(errors.length === 0, 'history: no page errors', errors);
  await ctx.close();
}

// ——— crumbs that can be taken out again
{
  const { ctx, page, errors, key, st, type, wait, L } = await start(true);
  const shots = process.env.ASK_SHOTS, shot = async n => { if (shots) { await wait(400); await page.screenshot({ path: path.join(shots, n + '.png') }); } };
  const cr = () => L(() => [...document.querySelectorAll('[data-lumina="ask-crumb"]')].map(e => e.dataset.kind + ':' + e.dataset.cut + ':' + e.textContent.replace(/^›/, '')));
  const click = async t => { await L(t => { const e = [...document.querySelectorAll('[data-lumina="ask-crumb"]')].find(e => e.textContent.replace(/^›/, '').startsWith(t)); e.click(); }, t); await wait(300); };
  await key('Slash', 300); await type('show the day 2 not kept keep '); let c = await cr(), s = await st();
  ok(c.filter(x => /:1:/.test(x)).length === 3 && c.some(x => /^state:0:/.test(x)), 'each part of the phrase is a crumb that can be taken out; the preview crumb cannot', c);
  await shot('crumb-1');
  await click('not kept'); s = await st(); c = await cr();
  ok(s.ask === 'show the day 2 keep ' && s.focus && !c.some(x => /not kept/.test(x)), 'a click on a crumb takes that part out of the phrase, its "not" with it, and the keys stay in the line', [s.ask, c]);
  ok(same(s.ring, days(0, 4)), 'and the preview follows', s.ring);
  await click('keep'); s = await st();
  ok(s.ask === 'show the day 2 ' && s.marks === 0 && s.undo === 0, 'taking out what leaves who; nothing was applied', [s.ask, s.marks, s.undo]);
  await key('Escape', 250); await type('day 1 zzq keep '); c = await cr();
  ok(c.some(x => /^unk:1:zzq/.test(x)), 'a word it does not know is a crumb too', c);
  await click('zzq'); s = await st();
  ok(s.ask === 'day 1 keep ' && /^5 photos · ⏎$/.test(s.say), 'taking it out mends the phrase', [s.ask, s.say]);
  await key('Enter', 300); await wait(900); c = await cr();
  ok(c.length > 0 && c.every(x => /:0:/.test(x)), 'once applied the crumbs are a record, not buttons', c);
  await key('Escape', 300); await key('Escape', 400);
  ok(errors.length === 0, 'crumbs: no page errors', errors);
  await ctx.close();
}

// ——— a loose sentence: the owner's own (2026-12-02)
{
  const { ctx, page, errors, key, st, type, wait, L } = await start(true);
  const shots = process.env.ASK_SHOTS, shot = async n => { if (shots) { await wait(400); await page.screenshot({ path: path.join(shots, n + '.png') }); } };
  await key('Slash', 300);
  await type('show me the the photos from day 2and order based on sharpness. is it the subject in any of them?'); let s = await st();
  ok(/4 photos · ⏎$/.test(s.say) && /not read: “is it the subject in any of them\?”/.test(s.glimpse) && same(s.ring, days(0, 4)), 'a run-on word, "order based on sharpness" and a question after it: day 2 is found, the question is named as not read', [s.say, s.glimpse, s.ring]);
  await shot('loose-1');
  const p = await L(() => [...document.querySelectorAll('[data-lumina="ask-ghost"] [data-k="unknown"]')].map(e => getComputedStyle(e).color));
  ok(!p.some(c => /255, 138, 122/.test(c)), 'no word is marked in red when the phrase can run', p);
  ok(errors.length === 0, 'loose sentence: no page errors', errors);
  await ctx.close();
}

fs.rmSync(tmp, { recursive: true, force: true });
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
