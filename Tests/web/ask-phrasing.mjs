// The ask line on realistic phrasing (owner 2026-12-03: "these dont really work"): ~40 asks a photographer types on a
//   Shanghai-like night card, each with what should happen (ask-phrasing.json). A Release host (no model on the loopback):
//   the grammar, Vision's tags and text, and the image match (a stand-in with SigLIP's shape: found ≥ 0.1, a can't-tell band).
//   Every ask: typed, ⏎, then what shows / what is kept / the canvas step / the line's words, scored against the fixture,
//   then undone. Fails on any miss (--score: prints the score, exits 0). Also: never "is not a word it knows", never
//   "nothing here" while photos are on screen.
//   node Tests/web/ask-phrasing.mjs [--score] [--only <n>]
import fs from 'fs'; import os from 'os'; import path from 'path'; import { fileURLToPath } from 'url';
import { pw, open, deadline, tiff, Bridge } from './lib.mjs';

deadline('ask-phrasing.mjs', 300);
const here = path.dirname(fileURLToPath(import.meta.url)), FX = JSON.parse(fs.readFileSync(path.join(here, 'ask-phrasing.json'), 'utf8'));
const score = process.argv.includes('--score'), oi = process.argv.indexOf('--only'), only = oi > 0 ? +process.argv[oi + 1] : null;
const browser = await pw.chromium.launch();
const N = 12, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askp-')), dir = path.join(tmp, 'Shanghai');
fs.mkdirSync(dir, { recursive: true });
const names = Array.from({ length: N }, (_, i) => 'DSC0' + (5001 + i) + '.ARW'), rel = i => 'Shanghai/' + names[i];
// the clock: two bursts (0-2, 6-7) a second apart, the rest minutes apart; 21:02 to 21:58
const T = ['21:02:00', '21:02:01', '21:02:02', '21:10:00', '21:15:00', '21:20:00', '21:30:00', '21:30:01', '21:40:00', '21:45:00', '21:50:00', '21:58:00'];
// a burst is one picture three times; 11 is dark
const p0 = await browser.newPage();
const jpegs = (await p0.evaluate(n => { const base = [0, 0, 0, 3, 4, 5, 6, 6, 8, 9, 10, 11], r = []; for (let i = 0; i < n; i++) { const b = base[i], c = document.createElement('canvas'); c.width = 640; c.height = 427; const x = c.getContext('2d');
  x.fillStyle = b === 11 ? '#060608' : `hsl(${b * 37 % 360},45%,${32 + (b % 4) * 7}%)`; x.fillRect(0, 0, 640, 427);
  for (let k = 0; k < 50; k++) { x.fillStyle = b === 11 ? `hsl(${k * 29 % 360},60%,${k % 4 ? 4 : 30}%)` : `hsl(${(b * 13 + k * 29) % 360},70%,${(k * 7) % 100}%)`; x.fillRect((k * 53 + b * 11) % 600 + (i - b) * 2, (k * 31) % 400, 18 + (k % 5) * 6, 18 + (k % 3) * 9); }
  r.push(c.toDataURL('image/jpeg', 0.9).split(',')[1]); } return r; }, N)).map(b => Buffer.from(b, 'base64')); await p0.close();
jpegs.forEach((j, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:11:29 ' + T[i], jpeg: j })));

const bridge = new Bridge(); bridge.release = true;
// Vision as it reads such a card: no "storefront" label on the shop window (the owner's miss), signs, text on the Westin and the Coca-Cola sign, faces
const V = { 0: ['interior shop', 'structure'], 1: ['interior shop', 'structure'], 2: ['interior shop', 'structure'], 3: ['street', 'road'], 4: ['sign', 'light'], 5: ['sign', 'interior shop'],
  6: ['sign', 'building'], 7: ['sign', 'building'], 8: ['cityscape', 'skyscraper'], 9: ['crowd', 'people'], 10: ['tower', 'structure'], 11: ['street'] };
const FACES = { 0: 1, 1: 1, 2: 1, 5: 1, 9: 3 }, TEXT = { 4: ['coca-cola'], 5: ['huangpu', 'yandian'], 6: ['westin', 'bund', 'center'], 7: ['westin', 'bund', 'center'] };
bridge.tags = {}; for (let i = 0; i < N; i++) bridge.tags[rel(i)] = { labels: ['outdoor', ...V[i]], faces: FACES[i] || 0, text: TEXT[i] || [] };
// the image match: what SigLIP scores each phrase (found ≥ 0.1 at best); storefront is the owner's case: best 0.05, a band of 6 can't tell;
// a word written on a sign (westin) scores nothing here: Vision's text reads it
const S = {}; const set = (w, m) => { for (let i = 0; i < N; i++) (S[i] = S[i] || {})[w] = m[i] != null ? m[i] : 0.001; };
const sf = { 0: 0.05, 1: 0.046, 2: 0.044, 5: 0.045, 6: 0.03, 7: 0.031 };
for (const w of ['storefront', 'storefronts', 'storefronts without people', 'store front', 'shop front', 'shopfront']) set(w, sf);
set('hotel', { 6: 0.3, 7: 0.28 }); set('signs', { 4: 0.3, 5: 0.25, 6: 0.2, 7: 0.2 }); set('skyline', { 8: 0.3 }); set('tower', { 10: 0.3 }); set('crowd', { 9: 0.25 }); set('hotel sign', { 6: 0.3, 7: 0.28 }); set('statues', { 0: 0.3, 1: 0.29, 2: 0.28 }); set('neon', { 4: 0.3, 5: 0.15 });
set('shops', { 0: 0.2, 1: 0.2, 2: 0.2, 5: 0.25 }); set('shop signs', { 4: 0.2, 5: 0.3 }); set('shop', { 0: 0.2, 1: 0.2, 2: 0.2, 5: 0.25 });
set('blue gown', {}); set('her in the blue gown', {}); set('portraits of her in the blue gown', {}); set('gown', {});
set('buddha', { 0: 0.3, 1: 0.28, 2: 0.27 }); set('lanterns', { 4: 0.3 }); set('stuff', {}); set('rings', { 5: 0.3 }); set('kiss', { 9: 0.3 }); set('first dance', { 3: 0.3 }); set('panorama', { 8: 0.3 }); set('golden hour', { 8: 0.3 }); set('family formals', { 9: 0.3 });
set('a person smiling', { 0: 0.05, 1: 0.9, 2: 0.2, 3: 0.7, 4: 0.01, 5: 0.5, 6: 0.3, 7: 0.02, 8: 0.8, 9: 0.6, 10: 0.1, 11: 0.4 });   // rank by smiles (the line asks the match for a smiling face)
bridge.siglip = {}; for (let i = 0; i < N; i++) bridge.siglip[rel(i)] = S[i];
const band = Object.keys(sf).map(i => rel(+i));
bridge.siglipUnsure = { storefront: band, storefronts: band, 'store front': band, 'shop front': band, shopfront: band };
bridge.siglipAlso = new Proxy({}, { get: () => [] });   // Release: keep holds what the Mac seconds (nothing here), the band in unsure

const { ctx, page, errors } = await open(browser, bridge, { ask: true, config: { loopback: false, signals: false } });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
await page.waitForFunction(() => Object.keys(__lumina.logic()._tg || {}).length > 0, null, { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(800);
const L = (f, a) => page.evaluate(f, a);
// keepers 9 and 10, as the photographer left them
await L(nm => { const l = __lumina.logic(), m = {}; l.data.order.forEach(id => { const p = l.data.byId[id]; if (nm.some(n => p.path && p.path.endsWith(n))) m[id] = 'keep'; }); l.setView('cull'); l.setState({ tour: null, marks: Object.assign({}, l.state.marks, m) }); }, [names[9], names[10]]);
// rows of photos 0-5 seen (the page's unseen, ⇧U): "anything I missed?" is the rest
await L(nm => { const l = __lumina.logic(), on = new Set(l.data.order.filter(id => nm.some(n => (l.data.byId[id].path || '').endsWith(n)))), sn = {}; l.data.R.forEach(r => { if (r.ids.length && r.ids.every(id => on.has(id))) sn[r.id] = true; }); l.setState({ seen: sn }); }, names.slice(0, 6));
await page.waitForTimeout(400);
await page.waitForFunction(() => { __lumina.logic().askMReady(); return __lumina.logic()._amR && __lumina.logic()._amR.ok; }, null, { timeout: 15000 }).catch(() => {});
const idx = await L(nm => { const l = __lumina.logic(), o = {}; l.data.order.forEach(id => { const p = l.data.byId[id]; o[id] = nm.findIndex(n => p.path && p.path.endsWith(n)); }); return o; }, names);
const ix = ids => ids == null ? null : [...new Set(ids.map(id => idx[id]))].sort((a, b) => a - b);
const look = () => L(() => { const l = __lumina.logic(), s = l.state, a = s.ask, c = window.luminaCanvas, cur = c && c.current ? c.current() : null, st = c && c.state ? c.state() : null, q = x => document.querySelector('[data-lumina="' + x + '"]');
  return { why: a ? a.why || '' : '', rep: a && a.done ? a.done.report || '' : '', say: q('ask-say') ? q('ask-say').textContent : '', ids: (() => { const A = (s.askCv || 0) > 0 && l._acvA ? l._acvA[s.askCv] : null; if (A && A.bands && A.bands[0]) return A.bands[0].ids; return cur && cur.ids ? cur.ids : null; })(),   /* split (Fable 2026-12-03): what the ask found is its first band */ by: cur ? cur.groupBy : null, bands: (() => { const A = (s.askCv || 0) > 0 && l._acvA ? l._acvA[s.askCv] : null; return A && A.bands ? A.bands.map(x => x.ids.length) : null; })(), order: cur ? cur.orderBy || (cur.newest ? 'newest' : null) : null,
    steps: st ? st.at : 0, unf: st ? !!st.unf : null, kept: l.kept(), undo: s.undo.length, view: s.askView || null }; });
const reset = async u0 => { for (let k = 0; k < 6; k++) { const u = await L(() => __lumina.logic().state.undo.length); if (u <= u0) break; await L(() => __lumina.logic().undo()); await page.waitForTimeout(250); }
  await L(() => { const el = document.activeElement; if (el) el.blur(); }); await page.keyboard.press('Escape'); await page.waitForTimeout(150); await page.keyboard.press('Escape');
  await L(() => { const l = __lumina.logic(); if (window.luminaCanvas) window.luminaCanvas.home(); l.setState({ ask: null, askView: null, askCv: 0 }); }); await page.waitForTimeout(250); };
const ask = async q => { await page.keyboard.press('Slash'); await page.waitForTimeout(150); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace');
  await page.keyboard.type(q, { delay: 8 }); await page.waitForTimeout(500);
  await page.waitForFunction(() => { const l = __lumina.logic(), a = l.state.ask; let M = null; try { const Q = a && l.askQ(l.askEff(a.q)); M = Q && (l.askMatchOf(Q) || l.askMatchOf(Q, true)); } catch (_) {} return !M || !M.busy; }, null, { timeout: 6000 }).catch(() => {});
  const typing = await L(() => { const e = document.querySelector('[data-lumina="ask-say"]'); return e ? e.textContent : ''; });
  await page.keyboard.press('Enter'); await page.waitForTimeout(900);
  await page.waitForFunction(() => { const a = __lumina.logic().state.ask; return !a || !/looking for|loading…/.test(a.why || ''); }, null, { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(300); return typing; };

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const res = []; const u0 = await L(() => __lumina.logic().state.undo.length), k0 = ix(await L(() => __lumina.logic().kept()));
for (const [n, A] of FX.asks.entries()) {
  if (only != null && n !== only) continue;
  const typing = await ask(A.q), o = await look(), shown = ix(o.ids), kept = ix(o.kept), W = A.want, miss = [];
  const words = [o.why, o.rep, o.say, typing].join(' | ');
  if (W.ids) { const alts = Array.isArray(W.ids[0]) ? W.ids : [W.ids]; if (!alts.some(x => same(x, shown)) && !(W.orSay && !shown && new RegExp(W.orSay, 'i').test(words))) miss.push('shown ' + JSON.stringify(shown)); }
  if (W.unseenRows || W.rowsNoKeep) { const want = ix(await L(w => { const l = __lumina.logic(), s = l.state, out = []; l.data.R.forEach(r => { if (!r.ids.length) return; if (w.unseenRows ? !(s.seen || {})[r.id] : !r.ids.some(id => s.marks[id] === 'keep')) out.push(...r.ids); }); return out; }, W));
    if (want.length ? want.length === N || !same(want, shown) : shown || !/every row (seen|has a keeper)/.test(words)) miss.push('shown ' + JSON.stringify(shown) + ' want ' + JSON.stringify(want)); }   // a small card is seen whole: then the line says so
  if (W.than) { const want = ix(await L(t => { const l = __lumina.logic(), it = l.askItems().filter(o => o[t.f] != null), v = it.map(o => o[t.f]).sort((x, y) => x - y), h = v.length >> 1, m = v.length ? (v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2) : null; return it.filter(o => t.below ? o[t.f] < m : o[t.f] > m).map(o => o.id); }, W.than));
    if (!want.length || want.length === N || !same(want, shown)) miss.push('shown ' + JSON.stringify(shown) + ' want ' + JSON.stringify(want)); }
  if (W.rank) { const r = await L(([rk, ids]) => { const l = __lumina.logic(), [f, d] = rk.split(' '), V = Object.fromEntries(l.askItems().map(o => [o.id, o[f]])), vs = (ids || []).map(id => V[id]).filter(x => x != null); for (let k = 1; k < vs.length; k++) if (d === 'asc' ? vs[k] < vs[k - 1] : vs[k] > vs[k - 1]) return { ok: false, vs }; return { ok: vs.length > 1, vs }; }, [W.rank, o.ids]);
    if (!r.ok) miss.push('not ranked ' + W.rank + ' ' + JSON.stringify(r.vs.map(x => +(+x).toFixed(3)))); }
  if (W.kept && !same(W.kept, kept)) miss.push('kept ' + JSON.stringify(kept));
  if (W.keptN != null && kept.length !== W.keptN) miss.push('kept ' + kept.length);
  if (W.keptMore && !(kept.length > k0.length)) miss.push('kept ' + kept.length);
  if ('unf' in W && (o.unf !== W.unf || /looks like/.test(words))) miss.push('stacks ' + (o.unf ? 'open' : 'folded') + (/looks like/.test(words) ? ', sent to the image match' : ''));
  if (W.step === 'group' && !o.by) miss.push('no group');
  if (W.step === 'order' && !o.order) miss.push('no order');
  if (W.step === 'bands' && !(o.bands && o.bands.length >= 2)) miss.push('no bands');   // since the canvas draws bands (7dd35c77) the split is shown, not only said
  if (W.smiles) { const want = [1, 8, 3, 9, 5, 11, 6, 2, 10, 0, 7, 4], got = (o.ids || []).map(id => idx[id]); if (got.length !== N || !same(got, want)) miss.push('not every photo most smiling first ' + JSON.stringify(got)); }   // every photo, none hidden
  if (W.say && !new RegExp(W.say, 'i').test(words)) miss.push('says ' + JSON.stringify(words.slice(0, 160)));
  if (W.say && !W.ids && !W.kept && !W.keptN && !W.step && !W.same && (shown || !same(kept, k0))) miss.push('changed something');
  if (W.say && !W.ids && !W.same && !W.match && /looks like|(^|\| )none\b/.test(words)) miss.push('sent to the image match');   // the match's not-found note is "none" (owner 2026-12-03)
  if (/is not a word it knows/.test(words)) miss.push('"not a word it knows"');
  if (/nothing here/.test(words) && shown && shown.length) miss.push('"nothing here" above photos');
  res.push({ n, q: A.q, kind: A.kind, ok: !miss.length, miss, said: (o.rep || o.why || typing).slice(0, 120) });
  console.log((miss.length ? 'FAIL ' : 'ok   ') + String(n).padStart(2) + ' ' + A.q.padEnd(52) + (miss.length ? miss.join('; ') + '  ← ' : '') + (o.rep || o.why || typing).slice(0, 110));
  await reset(u0);
  const k = ix(await L(() => __lumina.logic().kept())); if (!same(k, k0)) { console.log('     (keepers not restored: ' + JSON.stringify(k) + ')'); await L(nm => { const l = __lumina.logic(), m = {}; l.data.order.forEach(id => { const p = l.data.byId[id]; if (nm.some(n => p.path && p.path.endsWith(n))) m[id] = 'keep'; }); l.setState({ marks: m }); }, [names[9], names[10]]); }
}
// the live loop's two (2026-12-03): B1 the count while typing is the count ⏎ shows; B3 Esc after a find leaves the line at rest, not "arranged · all"
const live = [];
if (only == null) {
  const lv = (c, m, x) => { live.push(c ? null : m); console.log((c ? 'ok   ' : 'FAIL ') + m + (c ? '' : '  ' + JSON.stringify(x))); };
  // B1 + speed (owner 2026-12-03: "lets make queries faster"): the typed count is the count ⏎ shows. A quick answer (check false) that finds the thing is shown on ⏎ at once
  // and no closer look is asked; a hard ask (the quick answer found nothing) waits for the closer look, saying so, and shows what it found
  for (const w of ['kite', 'kites']) { for (const i of [3, 4, 11]) bridge.siglip[rel(i)][w] = 0.3; (bridge.siglipQuick = bridge.siglipQuick || {})[w] = { [rel(3)]: 0.3 }; } bridge.matchCheckMs = 1500;
  const sayNow = () => L(() => { const e = document.querySelector('[data-lumina="ask-say"]'); return e ? e.textContent : ''; });
  const B1 = async early => { await L(() => { const l = __lumina.logic(); l._amC = {}; l._amWP = {}; }); const n0 = (bridge.matchAsks || []).length; await page.keyboard.press('Slash'); await page.waitForTimeout(150); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace');
    await page.keyboard.type('kites', { delay: 8 }); let typed = '';
    let mid = null, wait = null; if (early) { await page.waitForTimeout(700); mid = await sayNow(); } else { await page.waitForFunction(() => { const l = __lumina.logic(), a = l.state.ask, Q = a && l.askQ(l.askEff(a.q)), M = Q && l.askMatchNow(Q); return M && !M.busy && !(l.askMatchOf(Q) || {}).busy; }, null, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(400); typed = await sayNow(); }
    const t0 = Date.now(); await page.keyboard.press('Enter'); if (early) { await page.waitForTimeout(200); wait = await sayNow(); }
    await page.waitForFunction(() => { const c = window.luminaCanvas, cur = c && c.current ? c.current() : null; return cur && cur.ids; }, null, { timeout: 8000, polling: 10 }).catch(() => {}); const ms = Date.now() - t0; await page.waitForTimeout(400);
    const o = await look(), checked = (bridge.matchAsks || []).slice(n0).filter(m => m.content === 'kites' && m.check !== false).length; return { typed, mid, wait, ms, checked, shown: ix(o.ids), why: o.rep || o.why }; };
  let r = await B1(false); lv(/\b1 photo\b/.test(r.typed) && same(r.shown, [3]) && r.checked === 0, 'B1: the quick answer found it: typing says 1 photo, ⏎ shows the same 1, no closer look asked', r); await reset(u0);
  r = await B1(true); lv(same(r.shown, [3]) && r.ms < 400 && r.checked === 0, 'speed: ⏎ on a found quick answer shows it at once (no 1.5 s check)', r); await reset(u0);
  for (const w of ['kite', 'kites']) bridge.siglipQuick[w] = { [rel(3)]: 0.05 };   // a hard ask: the quick answer finds nothing
  r = await B1(false); lv(/\b3 photos\b/.test(r.typed) && same(r.shown, [3, 4, 11]) && r.checked === 1, 'B1, hard ask: typing settles on the closer look\'s 3, ⏎ shows the same 3', r); await reset(u0);
  r = await B1(true); lv(same(r.shown, [3, 4, 11]) && /looking for “kites”|loading/.test(r.wait || '') && r.checked === 1, 'B1, hard ask: ⏎ before the closer look is in says it is looking, then shows its 3', r); await reset(u0);
  for (const w of ['kite', 'kites']) bridge.siglipQuick[w] = { [rel(3)]: 0.3 };
  // live loop 1bb37249 (d): a slow lookup, then new text: the old phrase's "looking for" is gone at the next keystroke
  bridge.matchCheckMs = 3000; await L(() => { const l = __lumina.logic(); l._amC = {}; l._amWP = {}; });
  await page.keyboard.press('Slash'); await page.waitForTimeout(150); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace'); await page.keyboard.type('kites', { delay: 8 }); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace'); await page.keyboard.type('dark', { delay: 8 }); await page.waitForTimeout(250);
  let st = await L(() => { const a = __lumina.logic().state.ask, e = document.querySelector('[data-lumina="ask-say"]'); return { q: a && a.q, why: a && a.why || '', say: e ? e.textContent : '' }; });
  lv(st.q === 'dark' && !/kites/.test(st.why + st.say), '(d) new text: the old lookup\'s "looking for “kites”…" is gone', st); await page.waitForTimeout(3200); await reset(u0);
  bridge.matchCheckMs = 0;
  // (c) ⌘A in the ask line: the app's menu takes ⌘A (Select Row) and sends luminaCommand('keepRow'); in the line it selects the text
  await page.keyboard.press('Slash'); await page.waitForTimeout(150); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace'); await page.keyboard.type('shopfronts', { delay: 8 });
  await L(() => window.luminaCommand('keepRow')); await page.keyboard.type('blury', { delay: 8 }); await page.waitForTimeout(200);
  st = await L(() => ({ q: __lumina.logic().state.ask && __lumina.logic().state.ask.q, kept: __lumina.logic().kept().length }));
  lv(st.q === 'blury' && st.kept === k0.length, '(c) ⌘A in the ask line selects its text (no row kept): "blury" replaces "shopfronts"', st);
  // (a) owner 2026-12-03 "i still see spell correct": "blury" is never shown corrected, ⇥ and → take nothing, ⏎ reads it as blurry and the line keeps "blury"
  await page.waitForTimeout(600); st = await L(() => { const e = document.querySelector('[data-lumina="ask-say"]'); return { say: e ? e.textContent : '' }; });
  await page.keyboard.press('Tab'); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(200); const q2 = await L(() => __lumina.logic().state.ask && __lumina.logic().state.ask.q);
  await page.keyboard.press('Enter'); await page.waitForTimeout(900); const dn = await L(() => { const a = __lumina.logic().state.ask; return a && a.done ? { typed: a.done.typed, report: a.done.report || '' } : null; });
  lv(!/blurry|⇥/.test(st.say) && q2 === 'blury' && dn && dn.typed === 'blury', '(a) "blury": nothing shown corrected, ⇥ / → take nothing, ⏎ reads it and the line keeps "blury"', { ...st, q2, dn }); await reset(u0);
  // B3: a find, then Esc (the line not focused): the canvas goes home and the line is at rest, no "arranged", no "all"
  await ask('statues'); const f = await look(); await L(() => { const el = document.activeElement; if (el) el.blur(); }); await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  const rest = await L(() => { const e = document.querySelector('[data-lumina="ask-rest"]'), d = document.querySelector('[data-lumina="ask-rest-dock"]'), i = document.querySelector('[data-lumina="ask"]'), a = __lumina.logic().state.ask, c = window.luminaCanvas, cur = c && c.current ? c.current() : null;
    return { state: e ? e.dataset.state : null, text: (d ? d.textContent : '') + ' ' + (i ? i.value : ''), q: a ? a.q : null, ids: cur && cur.ids ? cur.ids.length : null }; });
  lv(same(ix(f.ids), [0, 1, 2]) && rest.ids == null && (rest.state === 'rest' || rest.q === '') && !/arranged|\ball\b|statues/.test(rest.text || ''), 'B3: Esc after a find leaves the line empty (at rest or open): no "arranged", no "all", no leftover text', { found: ix(f.ids), rest }); await reset(u0);
}
const pass = res.filter(r => r.ok).length, by = {}; res.forEach(r => { const b = by[r.kind] = by[r.kind] || [0, 0]; b[1]++; if (r.ok) b[0]++; });
console.log('\nscore ' + pass + ' / ' + res.length + '  ' + Object.entries(by).map(([k, [a, b]]) => k + ' ' + a + '/' + b).join(' · '));
if (errors.length) console.log('page errors: ' + JSON.stringify(errors.slice(0, 3)));
if (process.env.LUMINA_PHRASING_OUT) fs.writeFileSync(process.env.LUMINA_PHRASING_OUT, JSON.stringify(res, null, 1));
await ctx.close(); await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
process.exit(score ? 0 : pass === res.length && !live.some(Boolean) && !errors.length ? 0 : 1);
