// Pick's ask line (an added element, Debug builds): lumina-ask.js loaded by the page when the host sets window.luminaAsk.
//   Without it the page shows no line and / does nothing. With it: / opens the line in the key bar, a phrase rings the
//   photos it would touch and counts them, ⏎ applies it through the page's own edits as one undo step, esc gives the
//   full shoot and then the keys back, and typing never reaches Pick's keys. Closed or put away it rests as a slim bar where the card opens (⇧⌘K or × hides it until the next /).
//   node Tests/web/ask-line.mjs
//   The resting bar's checks are ask-bar.mjs.
import { askSetup } from './ask-lib.mjs';
const { ok, start, D1, D2, days, same, finish, path } = await askSetup('ask-line.mjs', 480);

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
  ok(s.ghost === 'day' && s.ask === 'da', 'ghost text ahead of the caret: the word being typed, never the number after it (owner 2026-12-03)', s);
  await key('Tab', 250); s = await st();
  ok(s.ask === 'day' && s.focus, 'tab takes the ghost', s);
  await type(' 1 '); s = await st();
  ok(same(s.ring, days(5, 0)) && s.tagged === 9, 'day 1 rings the five photos of day 1 and no other', s.ring);
  ok(s.say === '5 photos' && s.crumbs.length === 0 && s.up === '0' && s.parts[0] === 'day 15' && s.parts[s.parts.length - 1].endsWith('preview'), 'the count shows right of the text, nothing above it; the parts and their counts are askCalc()\'s', s);
  ok(s.dim === 0, 'no tile is dimmed by the preview', s.dim);
  ok(/day 1 is 1 Sep/.test(s.notes) && s.glimpse === '', 'how it read the phrase is on askCalc(), not on the surface', [s.notes, s.glimpse]);
  await key('Escape', 250); s = await st();
  ok(s.ask === '' && s.line && s.ring.length === 0 && s.up === '0', 'esc clears the line and keeps it open', s);
  await type('kr px u'); s = await st();
  ok(s.ask === 'kr px u' && s.marks === 0 && s.kept === 0 && s.cur === s0.cur && s.undo === 0 && s.pass === 1 && !s.large, 'typing letters reaches none of Pick\'s keys', s);
  await key('Enter', 250); s = await st();
  ok(s.marks === 0 && s.undo === 0 && !/not a word it knows/.test(s.say), '⏎ on a phrase it cannot read changes nothing, and never says "not a word it knows" (owner 2026-12-03)', s);
  await key('Escape', 200);

  // a view, then the full shoot again
  await type('day 1'); await key('Enter', 200); s = await st();
  ok(same(s.cells, days(5, 0)) && s.undo === 1 && s.marks === 0, '⏎ on "day 1" shows only day 1, as one undo step', s);
  ok(/^5 · shown/.test(s.say) && s.ask === '' && await L(() => document.querySelector('[data-lumina="ask"]').placeholder) === 'day 1', 'the line keeps what was typed and notes what it did (5 · shown)', s.say);
  await wait(900); s = await st();
  ok(!s.crumbs.length && s.up === '0' && /^5 · shown/.test(s.say), 'after ⏎ nothing shows above the line: the report is the one line (2026-12-03)', s);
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
  ok(same(s.ring, days(0, 4)) && s.say === '4 photos', '"day 2 keep" previews the four photos of day 2', s);
  let u1 = s.undo;
  await key('Enter', 300); s = await st();
  ok(s.kept === 4 && s.undo === u1 + 1 && same(s.cells, days(5, 4)), '⏎ keeps them: one undo step, the grid whole', s);
  ok(await L(() => { const l = __lumina.logic(); return l.kept().every(id => l.data.byId[id].date10 === '2026-09-02' && l.state.marks[id] === 'keep'); }), 'kept the way ⏎ keeps (marks = keep)');
  await type('kept'); s = await st();
  ok(same(s.ring, days(0, 4)) && s.parts[0] === 'kept4', '"kept" reads the page\'s kept set', s);
  await type(' drop'); await key('Enter', 300); s = await st();
  ok(s.kept === 0 && s.undo === u1 + 2, '"kept drop" un-keeps them in one step', s);
  await key('Escape', 200); await key('Escape', 300); s = await st();
  ok(!s.line, 'closed');
  await key('Meta+KeyZ', 300); s = await st();
  ok(s.kept === 4 && s.undo === u1 + 1, 'the page\'s ⌘Z brings the four back');
  await key('Meta+KeyZ', 300); s = await st();
  ok(s.kept === 0 && s.undo === u1, 'and ⌘Z again un-keeps them: each phrase was one step');

  // what this step does not do yet says so and changes nothing
  // a look goes to Edit, which owns looks (2026-12-03: it used to be declined, and "make them warmer" was never applied)
  await key('Slash', 250); await type('day 1 warmer'); await key('Enter', 800); s = await st();
  const lk = await L(() => { const E = window.luminaState && window.luminaState.__owner; return E && E.state ? Object.values(E.state.looks).map(x => x.wb) : null; });
  ok(s.view === 'edit' && s.undo === u1 && !!lk && lk.length === 5 && lk.every(w => w === 5900), 'a look word: Edit opens with day 1 warmer (+400 K on 5), Pick\'s undo untouched', { view: s.view, undo: s.undo, lk });
  await L(() => window.luminaEdit.undo()); await wait(200); await L(() => __lumina.logic().setView('cull')); await wait(400);
  await key('Slash', 250); await type('by day'); await key('Enter', 250); s = await st();
  // rows by something else are the canvas layer's (window.luminaCanvas, in every build that has the ask line)
  ok(await L(() => { const c = window.luminaCanvas && window.luminaCanvas.current(); return !!c && c.groupBy === 'day'; }) && !/not here yet/.test(s.say), 'by day: the canvas layer rows the photos by day', s.say);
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
  ok(!/not a word/.test(s.say) && /rank = most detail first/.test(s.notes), 'the whole sentence reads: no unknown word, askCalc names the steps', [s.say, s.notes]);
  ok(same(s.parts.map(t => t.replace(/\d+$/, '')), ['rank by focus · ties by time · in or out', 'by similar · pick one · lock rows', 'preview']) && s.crumbs.length === 0, 'a part for each step said (", then" splits them), in order, on askCalc; nothing above the text', [s.parts, s.crumbs]);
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
  ok(/pick one is not here yet/.test(s.say) && s.undo === u2, 'a canvas with no mode(): "pick one is not here yet"', s.say);
  await key('Escape', 200);
  await L(() => { delete window.luminaCanvas; });
  await type('rank by focus'); await key('Enter', 250); s = await st();
  ok(/ranking is not here yet/.test(s.say) && s.undo === u2, 'no canvas: "ranking is not here yet"', s.say);
  await key('Escape', 200); await key('Escape', 300);

  // steps in a row: one chip per step, one arrange, one undo step; then chips for what next; a word it doesn't know offers the nearest
  {
    await L(() => { window.__cv = []; let cur = null; window.luminaCanvas = { arrange: a => { __cv.push(['arrange', a]); cur = { ids: a.ids, groupBy: a.groupBy || null, orderBy: a.orderBy || null, dir: a.dir || null, mark: a.mark || null }; return true; }, reset: () => { cur = null; __cv.push(['reset']); return true; }, current: () => cur, mode: m => { __cv.push(['mode', m]); return true; }, propose: ids => { __cv.push(['propose', ids]); return true; }, lock: v => true }; });
    if (!(await st()).line) await key('Slash', 250);
    const k0 = (await st()).kept, u0 = (await st()).undo;
    await type('day 1 in a row, then sharpest first, then clear the rest'); let s = await st();
    ok(same(s.parts.map(t => t.replace(/\d+$/, '')), ['day 1 · one row', 'rank by focus', 'the rest · un-keep', 'preview']), 'a chain: one part per step', s.parts);
    await key('Enter', 400); let cv = await L(() => __cv); s = await st();
    const ar = cv.filter(x => x[0] === 'arrange').pop();
    ok(ar && ar[1].groupBy === 'none' && ar[1].orderBy === 'sharp' && same(await L(ids => ids.map(id => __lumina.logic().data.byId[id].date10), ar[1].ids), days(5, 0)), 'one arrange: day 1, one row, ranked', ar);
    ok(s.undo === u0 + 1, 'the chain is one undo step', [u0, s.undo]);
    await wait(1700); s = await st();
    ok(s.chips.length === 0 && s.crumbs.length === 0, 'after a view: nothing above the line, no what-next chips (2026-12-03)', [s.chips, s.crumbs]);
    const before = (await L(() => __cv.length));
    await type('keep these'); s = await st();
    ok(s.ask === 'keep these' && s.undo === u0 + 1 && s.kept === k0 && (await L(() => __cv.length)) === before, 'a change typed next waits for ⏎', s);
    ok(s.parts.some(t => /^these5$/.test(t)), '…on the photos on screen: these 5', s.parts);
    await key('Enter', 400); s = await st();
    ok(s.kept === k0 + 5 - (await L(() => __lumina.logic().kept().filter(id => __lumina.logic().data.byId[id].date10 !== '2026-09-01').length)) || s.kept >= 5, 'keep these keeps the 5 on screen', s.kept);
    ok(s.undo === u0 + 2, '…as one more undo step', s.undo);
    await key('Meta+KeyZ', 300); s = await st();
    ok(s.kept === k0, '⌘Z takes the keep back', [k0, s.kept]);
    await key('Escape', 200); if (!(await st()).line) await key('Slash', 250);
    await type('day 1'); await key('Enter', 300); await wait(1700);
    const n0 = (await L(() => __cv.length)); s = await st();
    await key('Slash', 250); await type('sharpest first'); await key('Enter', 400); s = await st();
    const last = (await L(() => __cv)).slice(n0).filter(x => x[0] === 'arrange').pop();
    ok(last && last[1].orderBy === 'sharp' && last[1].ids.length === 5, 'sharpest first next runs on the photos on screen', last);
    await key('Escape', 200); await key('Escape', 200); if (!(await st()).line) await key('Slash', 250);
    await type('by focus'); await key('Enter', 300);
    ok((await L(() => __cv)).filter(x => x[0] === 'arrange').pop()[1].groupBy === 'focus', 'by focus: rows by focus through the canvas');
    await key('Escape', 200); if (!(await st()).line) await key('Slash', 250);
    const u4 = (await st()).undo; await type('newest first'); await key('Enter', 300); s = await st();
    ok(/newest first is not here yet/.test(s.say) && s.undo === u4, 'newest first on a canvas without it: says so, no undo step', [s.say, s.undo, u4]);
    await key('Escape', 200); await key('Escape', 200); if (!(await st()).line) await key('Slash', 250);
    await type('keeprs day 1'); s = await st();
    ok(/not used: keeprs/.test(s.notes) && !/try “/.test(s.notes) && !s.chips.some(x => /^try/.test(x)) && s.say === '5 photos', 'a word it can\'t read beside a view: named as not used on askCalc, no other word offered, and the view can run', [s.notes, s.chips, s.say]);
    const u3 = s.undo; await key('Enter', 700); s = await st();
    // ⏎ reads a word one letter off a grammar word as that word (askSpellQ, live-loop 889a4b75): keepers of day 1, none here, nothing applied, the line keeps what was typed
    ok(s.undo === u3 && /kept 0 and day 1/.test(s.say) && s.ask === 'keeprs day 1', '…⏎ reads keeprs as keepers: none on day 1, nothing applied, the words stay', [s.undo, u3, s.say, s.ask]);
    await key('Meta+KeyZ', 300); await key('Escape', 200); await key('Escape', 200); if (!(await st()).line) await key('Slash', 250);
    await type('day 1 keeprs keep'); s = await st(); const u3b = s.undo; await key('Enter', 250); s = await st();
    ok(s.undo === u3b && !/not a word it knows/.test(s.say) && !/try “/.test(s.say), '…but beside a change to the picks it stops the phrase (no sentence about the word)', [s.undo, s.say]);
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

// ——— one ghost completion and the painted words (2026-12-02: the word row and the crumbs went; the text's colours, one grey ghost and one count carry it)
{
  const { ctx, page, errors, key, st, type, wait, L } = await start(true);
  const shots = process.env.ASK_SHOTS, shot = async n => { if (shots) { await wait(400); await page.screenshot({ path: path.join(shots, n + '.png') }); } };
  const paint = () => L(() => [...document.querySelectorAll('[data-lumina="ask-ghost"] [data-k]')].filter(e => e.dataset.k !== 'space').map(e => e.textContent + ':' + e.dataset.k + ':' + getComputedStyle(e).color));
  const ghost = () => L(() => { const g = [...document.querySelectorAll('[data-lumina="ask-ghost"] > span')].pop(); return g ? { t: g.textContent, c: getComputedStyle(g).color } : null; });
  const cands = () => L(() => __lumina.logic().askCalc().nx.map(x => x.w + ':' + x.kind + ':' + x.n));
  const above = () => L(() => ({ sug: document.querySelectorAll('[data-lumina="ask-sug"], [data-lumina="ask-sug-i"], [data-lumina="ask-go"]').length, up: document.querySelector('[data-lumina="ask-up"]').dataset.open, crumbs: document.querySelectorAll('[data-lumina="ask-crumb"]').length, chips: document.querySelectorAll('[data-lumina="ask-chip"]').length }));
  const fit = () => L(() => { const i = document.querySelector('[data-lumina="ask"]'), g = document.querySelector('[data-lumina="ask-ghost"]'), cs = getComputedStyle(i), one = document.createElement('span'); one.style.cssText = 'position:absolute;visibility:hidden;white-space:pre'; one.textContent = i.value; g.parentNode.appendChild(one); const whole = one.getBoundingClientRect().width; one.remove();
    const typed = [...g.querySelectorAll('[data-k]')].reduce((w, e) => w + e.getBoundingClientRect().width, 0); return { typed: Math.round(typed * 10) / 10, input: Math.round(whole * 10) / 10, color: cs.color, left: Math.round((g.getBoundingClientRect().left - i.getBoundingClientRect().left) * 10) / 10 }; });
  await key('Slash', 300);
  let s = await st(), v = await above();
  ok(s.ask === '' && s.ghost === '' && v.sug === 0 && v.up === '0' && v.crumbs === 0 && v.chips === 0, 'an empty line is the line: no word row, no ↑ button, nothing above, no ghost', [s.ghost, v]);
  await shot('ghost-0-empty');
  // prefix: the ghost is the word that fits what is typed, grey, after the caret; the candidates each carry how many photos the line would then name
  await type('da'); s = await st(); let g = await ghost(), c = await cands();
  ok(s.ghost === 'day' && g && g.t === 'y' && /rgb\(125, 121, 113\)/.test(g.c) && (await above()).up === '0', '"da": the ghost finishes the word as "day" (never adds "1"), grey, after the caret, nothing above the text', [s.ghost, g]);
  ok(c[0] === 'day 1:scope:5' && c[1] === 'day 2:scope:4' && !c.some(x => /^dark:/.test(x)) && c.includes('darker:verb:9'), 'the candidates: day 1 (5 photos) before day 2 (4), a word naming no photo (dark) not offered; darker, a look that runs since 2026-12-03, after them', c);
  await shot('ghost-1-prefix');
  // ⇥ takes it; ⇥ again, with the line untouched, swaps it for the next word that fit; ⇧⇥ goes back
  await key('Tab', 250); s = await st();
  ok(s.ask === 'day' && s.focus && s.ghost === 'day', '⇥ takes the word (no space: the day number is the owner\'s to type); ⇥ now cycles', [s.ask, s.ghost, s.ring]);
  const kb = () => L(() => (document.body.innerText.match(/next · [^\n]*/i) || [''])[0]);
  ok(/^next · darker/i.test(await kb()), 'the key bar says what ⇥ would swap it for (one "day" for day 1 and day 2)', await kb());
  await key('Tab', 250); s = await st();
  ok(s.ask === 'darker ', '⇥ again: the next word that fit', [s.ask, s.ring]);
  await key('Shift+Tab', 250); s = await st();
  ok(s.ask === 'day', '⇧⇥: back to day', s.ask);
  await key('Tab', 250); s = await st(); const dk = s.ask; await key('Tab', 250); s = await st();
  ok(dk === 'darker ' && s.ask === 'day', '⇥ past the last word that fit (darker) comes round to the first', [dk, s.ask]);
  await type(' 1 '); s = await st();
  ok(s.ask === 'day 1 ' && same(s.ring, days(5, 0)), 'the number typed: day 1, previewed', [s.ask, s.ring]);
  await shot('ghost-2-cycle');
  // owner ruling 2026-12-03: what the ghost and ⇥ offer completes only the word being typed: never a word not started, never a rewrite
  { const G = {}; for (const q of ['da', 'out', 'out of fo', 'foc', 'back', 'light', 'eyes', 'ke', 'day 1 ke', 'sh', 'in foc', 'blue s']) {
      await page.keyboard.press('Meta+KeyA'); await type(q); G[q] = await L(() => { const l = __lumina.logic(), g = l.askGhost(l.state.ask); return { cand: g && g.cand ? g.cand.to : null, list: g && g.list ? g.list.map(x => x.to) : [] }; }); }
    const bad = Object.entries(G).flatMap(([q, g]) => [g.cand, ...g.list].filter(Boolean).filter(to => !to.startsWith(q) || /\s/.test(to.slice(q.length).trim())).map(to => q + ' → ' + to));
    ok(!bad.length && G.da.cand === 'day' && Object.values(G).filter(g => g.cand).length >= 4, 'the ghost and ⇥ complete only the word being typed: never a new word, never a rewrite', { bad, G });
    await page.keyboard.press('Meta+KeyA'); await type('day 1 '); }
  // a verb is offered only while the line has none; typing ends the cycle and the next word's ghost shows
  await type('ke'); s = await st(); c = await cands();
  ok(s.ghost === 'day 1 keep' && c[0] === 'keep:verb:5' && !c.some(x => /^kept/.test(x)), '"day 1 ke": the ghost is keep (what comes before another who); kept, naming no photo yet, is not offered', [s.ghost, c]);
  await key('Tab', 250); s = await st(); c = await cands();
  ok(s.ask === 'day 1 keep ' && !c.some(x => /:verb:/.test(x)), '⇥ takes keep; with a verb in the line no other verb is offered', [s.ask, c]);
  let p = await paint();
  ok(p.length === 3 && /^day:scope:rgb\(239, 236, 230\)$/.test(p[0]) && /^1:scope:/.test(p[1]) && /^keep:verb:rgb\(255, 210, 122\)$/.test(p[2]), 'who is painted white and what gold, as typed', p);
  let f = await fit();
  ok(Math.abs(f.typed - f.input) < 0.3 && f.left === 0 && /rgba\(0, 0, 0, 0\)/.test(f.color), 'the painted words sit exactly under the see-through input', f);
  await shot('ghost-3-painted');
  await page.keyboard.press('Meta+KeyA'); await type('s'); c = await cands(); s = await st();
  ok(c.length > 1 && !c.some(x => /:verb:/.test(x) && !/^show/.test(x)) && s.ghost.length > 1 && c.every(x => +x.split(':')[2] > 0), '"s" alone: who-words first, each naming at least one photo; show is the only verb a bare line gets', c);
  await page.keyboard.press('Meta+KeyA'); await type('day 2 '); c = await cands();
  ok(c.length && c[0].split(':')[1] === 'verb' && c.slice(0, c.findIndex(x => !/:verb:/.test(x))).every((x, i, a) => i === 0 || +a[i - 1].split(':')[2] >= +x.split(':')[2]), 'after a who: the verbs first, the one naming the most photos first', c);
  await page.keyboard.press('Meta+KeyA'); await type('day 2 keep the zzq'); p = await paint();
  ok(p.some(x => /^the:fill:rgb\(154, 149, 141\)$/.test(x)) && p.some(x => /^zzq:live:/.test(x)), 'a joining word is dimmed; a word still being typed is not marked', p);
  await type(' now'); p = await paint();
  ok(p.some(x => /^zzq:unknown:rgb\(239, 236, 230\)$/.test(x)) && await L(() => !/underline/.test(getComputedStyle(document.querySelector('[data-lumina="ask-ghost"] [data-k="unknown"]')).textDecorationLine)), 'a word it does not know is never called out while typing: plain, no red, no underline (owner 2026-12-03)', p);
  await shot('ghost-4-unknown');
  s = await st();
  ok(s.marks === 0 && s.undo === 0, 'none of this changed a photo', [s.marks, s.undo]);
  await key('Escape', 250); await key('Escape', 350);
  ok(errors.length === 0, 'ghost: no page errors', errors);
  await ctx.close();
}

// ——— history (↑ ↓ through what was asked in this shoot); the empty line offers nothing (its starters went with the word row)
{
  const { ctx, page, errors, key, st, type, wait, L } = await start(true);
  const shots = process.env.ASK_SHOTS, shot = async n => { if (shots) { await wait(400); await page.screenshot({ path: path.join(shots, n + '.png') }); } };
  const ask = async t => { await key('Slash', 250); await type(t); await key('Enter', 300); await key('Escape', 300); await key('Escape', 400); };
  await key('Slash', 300); let s = await st();
  ok(s.ask === '' && s.ghost === '' && (await L(() => __lumina.logic().askCalc().nx.length)) === 0, 'a new shoot: the empty line offers nothing', [s.ghost]);
  await key('ArrowUp', 200); s = await st();
  ok(s.ask === '', '↑ with nothing asked before does nothing', s.ask);
  await key('Tab', 200); s = await st();
  ok(s.ask === '', '⇥ on the empty line does nothing', s.ask);
  await key('Escape', 350);
  await ask('day 1'); await ask('day 2'); await ask('day 1 keep');
  s = await st();
  ok(s.kept === 5 && !s.line, 'three phrases applied', [s.kept, s.line]);
  await key('Slash', 300); s = await st();
  ok(s.ask === '' && s.ghost === '', 'the empty line is still empty: what was asked waits on ↑', s.ghost);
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
  await key('ArrowUp', 200); await key('Enter', 300); s = await st();
  ok(s.ask === 'day 1 keep' && s.kept === 5 && same(s.cells, days(5, 4)), '↑ then ⏎ runs the phrase asked before (day 1 keep: nothing left to keep, so it stays, the grid whole)', [s.ask, s.cells.length, s.kept]);
  await key('Escape', 250); await key('Escape', 400);
  const stored = await L(() => JSON.parse(localStorage.getItem('lumina-ask-history') || '{}'));
  ok(same(Object.values(stored), [['day 1', 'day 2', 'day 1 keep']]) && Object.keys(stored)[0] === 'Shoot', 'the phrases are kept by the shoot\'s folder name, oldest first', stored);
  await page.reload(); await page.waitForFunction(() => window.__lumina && __lumina.logic && __lumina.logic(), null, { timeout: 30000 }).catch(() => {});
  ok(same(Object.values(await L(() => JSON.parse(localStorage.getItem('lumina-ask-history') || '{}'))), [['day 1', 'day 2', 'day 1 keep']]), 'and are still there after the page loads again');
  ok(errors.length === 0, 'history: no page errors', errors);
  await ctx.close();
}

// ——— the parts of a phrase, each with a way out (askCalc's crumbs: counted while typing, shown only after ⏎)
{
  const { ctx, page, errors, key, st, type, wait, L } = await start(true);
  const shots = process.env.ASK_SHOTS, shot = async n => { if (shots) { await wait(400); await page.screenshot({ path: path.join(shots, n + '.png') }); } };
  const cr = () => L(() => __lumina.logic().askCalc().crumbs.map(x => x.kind + ':' + (x.cut != null ? '1' : '0') + ':' + x.t + (x.n == null ? '' : x.n)));
  const dom = () => L(() => [...document.querySelectorAll('[data-lumina="ask-crumb"]')].map(e => e.dataset.kind + ':' + e.dataset.cut + ':' + e.textContent.replace(/^›/, '')));
  const cut = async t => { await L(t => { const l = __lumina.logic(), x = l.askCalc().crumbs.find(x => x.t.startsWith(t)); l.askType(x.cut); }, t); await wait(300); };
  await key('Slash', 300); await type('show the day 2 not kept keep '); let c = await cr(), s = await st();
  ok(c.filter(x => /:1:/.test(x)).length === 3 && c.some(x => /^state:0:/.test(x)) && (await dom()).length === 0, 'each part of the phrase is a crumb with a way out; the preview crumb has none; none shows while typing', c);
  await shot('crumb-1');
  await cut('not kept'); s = await st(); c = await cr();
  ok(s.ask === 'show the day 2 keep ' && s.focus && !c.some(x => /not kept/.test(x)), 'a part taken out leaves the phrase without it, its "not" with it, and the keys stay in the line', [s.ask, c]);
  ok(same(s.ring, days(0, 4)), 'and the preview follows', s.ring);
  await cut('keep'); s = await st();
  ok(s.ask === 'show the day 2 ' && s.marks === 0 && s.undo === 0, 'taking out what leaves who; nothing was applied', [s.ask, s.marks, s.undo]);
  await key('Escape', 250); await type('day 1 zzq keep '); c = await cr();
  ok(c.some(x => /^unk:1:zzq/.test(x)), 'a word it does not know is a crumb too', c);
  await cut('zzq'); s = await st();
  ok(s.ask === 'day 1 keep ' && s.say === '5 photos', 'taking it out mends the phrase', [s.ask, s.say]);
  await key('Enter', 300); await wait(900); c = await dom();
  ok(c.length === 0, 'once applied nothing shows above the line: the report is the one line (2026-12-03)', c);
  await shot('crumb-2-applied');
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
  ok(s.say === '4 photos' && /not read: “is it the subject in any of them\?”/.test(s.notes) && same(s.ring, days(0, 4)), 'a run-on word, "order based on sharpness" and a question after it: day 2 is found, the question is named as not read on askCalc', [s.say, s.notes, s.ring]);
  await shot('loose-1');
  const p = await L(() => [...document.querySelectorAll('[data-lumina="ask-ghost"] [data-k="unknown"]')].map(e => getComputedStyle(e).color));
  ok(!p.some(c => /255, 138, 122/.test(c)), 'no word is marked in red when the phrase can run', p);
  ok(errors.length === 0, 'loose sentence: no page errors', errors);
  await ctx.close();
}

await finish();
