// What the 2026-12-03 live pass of the ask line found (~/LuminaEvidence/ask-line/live-2026-12-03), one check each, on a 9-photo shoot with the
// image match stubbed (bund, night, tower, statue as the Mac would keep them) and Vision's tags naming them:
//   2 a view's photos in a row folded as done still show (count 3 → 3 tiles)   3 "make them warmer" applies the look: Edit opens with it, ⌘Z takes it back
//   4 a "not" follow-up is named in the step's report                              5 nothing flashes above the line after ⏎ (no crumbs, no what-next chips)
//   6 / opens the line over the keys sheet, the tour and the large view, and keys typed before it has the focus are the line's
//   7 no ghost and ⇥ inert (owner 2026-12-03); "night", a time of day the clock can't place, is the image match's
//   8 "not the tower" drops the tower label alone, never the skyscrapers or the clock tower (2026-12-03)
//   node Tests/web/ask-live.mjs
import { askSetup } from './ask-lib.mjs';
const { ok, start, finish } = await askSetup('ask-live.mjs', 300);
const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW';
// photos 0–2: the statue; 5–8 (day 2): the bund at night, 7 of them with the tower
const prep = b => { b.siglip = {}; b.tags = {}; for (let i = 0; i < 9; i++) { b.siglip[rel(i)] = { statue: i < 3 ? 0.6 : 0.001, 'fox statue': i < 3 ? 0.6 : 0.001, bund: i >= 5 ? 0.6 : 0.001, night: i >= 5 ? 0.6 : 0.001, tower: i === 7 ? 0.6 : 0.001 }; b.tags[rel(i)] = { labels: ['statue', 'bund', 'tower', 'street'], faces: 0, text: [] }; } };
// a tile the ask lit: a set found in place (over 30 % of the shoot, the temp-view rule) dims the rest, which stay on screen
const lit = "[...document.querySelectorAll('[data-tile]')].filter(e => { const l = __lumina.logic(); return !(l.cvDim && l.cvDim(e.dataset.tile)); })";
const tiles = L => L(new Function('return ' + lit + '.length;'));
const up = L => L(() => ({ open: (document.querySelector('[data-lumina="ask-up"]') || {}).dataset?.open || null, crumbs: document.querySelectorAll('[data-lumina="ask-crumb"]').length, chips: document.querySelectorAll('[data-lumina="ask-chip"]').length }));

// ——— 2 + 5: a view whose photos sit in a folded row; nothing above the line after ⏎
{
  const { ctx, page, st, L, key, type, wait } = await start(true, { prep });
  await wait(1200);
  await key('ArrowDown', 400);   // the first row is done: folded to its bar
  const f = await L(() => { const l = __lumina.logic(); return { done: Object.keys(l.state.done || {}).length, bar: l.layout().rows[0].bar }; });
  ok(f.done === 1 && f.bar, '↓ folds the first row', f);
  await key('Slash', 300); await type('the fox statue'); await wait(900);
  ok((await st()).say === '3 photos', '"the fox statue" counts 3', (await st()).say);
  await key('Enter', 150);
  let worst = { open: null, crumbs: 0, chips: 0 };
  for (let i = 0; i < 12; i++) { const u = await up(L); if (u.open === '1' || u.crumbs || u.chips) worst = u; await wait(200); }
  ok(worst.open !== '1' && !worst.crumbs && !worst.chips, '5: for 2.4 s after ⏎ nothing shows above the line (no crumbs, no chips)', worst);
  const n = await tiles(L), rows = await L(() => __lumina.logic().layout().rows.filter(r => r.bar).length);
  ok(n === 3 && rows === 0, '2: the 3 photos show, the folded row opened for them', { tiles: n, bars: rows });
  await key('Meta+z', 400);
  ok(await L(() => __lumina.logic().layout().rows[0].bar) === true, '⌘Z: the view goes, the row is folded again');
  await ctx.close();
}

// ——— 4 + 7: "the bund at night", the ghost on "ni", then "not the tower"
{
  const { ctx, page, st, L, key, type, wait } = await start(true, { prep });
  await wait(1200);
  await key('Slash', 300); await type('the bund at ni'); await wait(300);
  const g = await st();
  ok(g.ghost === 'the bund at ni', '7: "the bund at ni": no ghost, only what was typed (owner 2026-12-03: "i dont like the auto complete")', g.ghost);
  await key('Tab', 300); await wait(300);
  ok((await st()).ask === 'the bund at ni', '⇥ takes nothing', (await st()).ask);
  await type('ght'); await wait(700);
  await key('Enter', 1500);
  let s = await st();
  ok(/^4 · shown/.test(s.say), 'the bund at night: 4', s.say);
  await type('not the tower'); await key('Enter', 1500);
  s = await st();
  ok(/^3 · shown/.test(s.say) && await L(() => document.querySelector('[data-lumina="ask"]').placeholder) === 'not the tower', '4: the not-step stays as typed, its note counts 3 (owner 2026-12-03: no restating)', s.say);
  await wait(3200);   // the line puts itself away 2.5 s after the step
  const pill = await L(() => (document.querySelector('[data-lumina="ask-rest"]') || {}).textContent || '');
  ok(/not “tower”/.test(pill), 'put away: the bar names it too', pill);
  await ctx.close();
}

// ——— 3: a look after a view, in one ⏎, undone with ⌘Z
{
  const { ctx, page, st, L, key, type, wait } = await start(true, { prep });
  await key('Slash', 300); await type('day 1'); await key('Enter', 900);
  await type('make them warmer'); await wait(600);
  let s = await st();
  const red = await L(() => [...document.querySelectorAll('[data-lumina="ask-line"] span')].filter(e => /wavy/.test(e.style.textDecoration)).map(e => e.textContent));
  ok(!red.length && s.say === '5 photos', '"make them warmer" after day 1: no word marked unknown, 5 photos', { red, say: s.say });
  await key('Enter', 1500);
  const e = await L(() => { const E = window.luminaState && window.luminaState.__owner, t = E && E.state, l = __lumina.logic(); return { view: l.state.view, looks: t ? JSON.stringify(t.looks) : null, footer: t ? t.footer : '', cur: t && t.cur }; });
  const L1 = e.looks ? JSON.parse(e.looks) : {}, wbs = Object.values(L1).map(x => x.wb);
  ok(e.view === 'edit' && wbs.length === 5 && wbs.every(w => w === 5900), '3: one ⏎ opens Edit with the 5 photos warmer (+400 K)', e);
  ok(/make them warmer · ⌘Z undoes it/.test(e.footer), 'Edit names the ask as typed', e.footer);
  await wait(300); await L(() => window.luminaEdit.undo()); await wait(400);   // ⌘Z in the app: the menu's Undo goes to Edit while Edit is the step
  const back = await L(() => Object.keys(window.luminaState.__owner.state.looks).length);
  ok(back === 0, '⌘Z (the menu\'s Undo, Edit\'s) takes the 5 looks back', back);
  await ctx.close();
}

// ——— 6: / always opens the line
{
  const { ctx, page, st, L, key, wait } = await start(true);
  for (const [nm, set] of [['the keys sheet', { glance: true }], ['the tour', { tour: 0 }], ['the large view', { large: true }]]) {
    await L(x => __lumina.logic().setState(x), set); await wait(300);
    await key('Slash', 400);
    const s = await st();
    ok(s.ask === '' && s.focus && !s.glance && !s.large, '6: / over ' + nm + ' opens the line, focused', s);
    await key('Escape', 300); await key('Escape', 300);
  }
  // keys that arrive before the line has the focus (the same task as the /) are the line's, not Pick's
  const k0 = await L(() => __lumina.logic().state.undo.length);
  await L(() => { for (const k of ['/', 'n', 'i', 'g', 'h', 't']) window.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k === '/' ? 'Slash' : 'Key' + k.toUpperCase(), bubbles: true, cancelable: true })); });
  await wait(600);
  const s = await st();
  ok(s.ask === 'night' && s.focus && (await L(() => __lumina.logic().state.undo.length)) === k0, '6: "/night" typed in one burst lands in the line, nothing in Pick', s);
  await ctx.close();
}
// ——— 8: "not the tower" is exact (ruled 2026-12-02, trimmed 2026-12-03): on Vision's tags (the image match not up), the bund shots of day 2
// carry tower (7), clock tower (6) and skyscraper (8); the not drops the tower alone
{
  const prep8 = b => { b.tags = {}; const L8 = { 5: ['bund'], 6: ['bund', 'clock tower'], 7: ['bund', 'tower'], 8: ['bund', 'skyscraper'] }; for (let i = 0; i < 9; i++) b.tags[rel(i)] = { labels: L8[i] || ['street'], faces: 0, text: [] }; };
  const { ctx, st, L, key, type, wait } = await start(true, { prep: prep8 });
  await wait(1500);
  await key('Slash', 300); await type('bund'); await wait(500);
  ok((await st()).say === '4 photos', '8: bund counts 4 on the tags', (await st()).say);
  await key('Enter', 900);
  await type('not the tower'); await wait(500);
  const s = await st(), sc = await L(() => (window.LuminaAsk.parse('not the tower', window.LuminaAsk.context(__lumina.logic().askItems())).st.scope || []).map(x => x.v));
  ok(JSON.stringify(sc) === '["tower"]', '8: "not the tower" reads as the tower label alone (no skyscraper, no clock tower)', sc);
  await key('Enter', 900);
  const v = await L(() => { const l = __lumina.logic(), B = l.data.byId; return [...document.querySelectorAll('[data-tile]')].filter(e => !(l.cvDim && l.cvDim(e.dataset.tile))).map(e => B[e.dataset.tile]).filter(Boolean).map(p => p.path.split('/').pop()).sort(); });
  ok(v.length === 3 && !v.includes('DSC01008.ARW') && v.includes('DSC01007.ARW') && v.includes('DSC01009.ARW'), '8: bund, then not the tower: 3 tiles — the clock tower and the skyscraper stay', [s.say, v]);
  await ctx.close();
}
await finish();
