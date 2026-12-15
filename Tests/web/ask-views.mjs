// Temporary views on a set (owner 2026-12-03: "a temp slideshow with like left menu of the photos and the larger view so i can cull between a small
// subset each time, those kinds of ops as well"), on the real Pick page with the ask line, a 9-photo shoot, Vision's tags and the image match stubbed:
//   each phrase opens its view on the right photos (strip, side by side, grid, full screen); decisions made in a view are the shoot's (luminaState.marks)
//   and the strip shows them; ⌘Z undoes one at a time and the view goes to that photo; esc backs out to the canvas exactly as it was (rows, tiles,
//   scroll, tile size, the find); window.luminaCanvas.view(kind, ids) opens the same views; "one by one" / "row by row" are no longer skipped words.
//   node Tests/web/ask-views.mjs [--shots <dir>]
import path from 'path'; import fs from 'fs';
import { askSetup } from './ask-lib.mjs';
let r, r0;
const { ok, start, finish } = await askSetup('ask-views.mjs', 300);
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW', id = i => 'DSC0' + (1001 + i);
// photos 1, 3, 4: storefronts (Vision's label and the image match agree); 6, 7: the river
const SF = [1, 3, 4], RV = [6, 7];
const prep = b => { b.siglip = {}; b.tags = {}; for (let i = 0; i < 9; i++) { b.siglip[rel(i)] = { storefront: SF.includes(i) ? 0.6 : 0.001, storefronts: SF.includes(i) ? 0.6 : 0.001, river: RV.includes(i) ? 0.6 : 0.001 }; b.tags[rel(i)] = { labels: SF.includes(i) ? ['storefront', 'street'] : RV.includes(i) ? ['river', 'water'] : ['street'], faces: 0, text: [] }; } };
const { page, L, key, type, wait } = await start(true, { prep });
await wait(1200);
const shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
const idsOf = I => I.map(i => L(x => __lumina.logic().data.order.find(o => __lumina.logic().data.byId[o].file.includes(x)), id(i)));
const SFid = await Promise.all(idsOf(SF)), RVid = await Promise.all(idsOf(RV));
const tv = () => L(() => window.luminaCanvas.viewNow());
const marks = () => L(() => window.luminaState().marks);
const canvas = () => L(() => { const l = __lumina.logic(), el = l.scrollRef.current, s = l.state;
  return { tiles: [...document.querySelectorAll('[data-row] [data-tile]')].map(n => { const r = n.getBoundingClientRect(); return n.dataset.tile + '@' + Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.width); }).join(' '),
    rows: [...document.querySelectorAll('[data-lumina="row"]')].map(n => n.dataset.key).join(' '), top: el ? el.scrollTop : null, tsz: s.tsz, cur: s.cur, askView: s.askView ? Object.keys(s.askView).sort().join() : null, askCv: s.askCv || 0, large: !!s.large }; });
const ask = async (q, ms = 900) => { await key('Slash', 300); await type(q); await wait(ms); await key('Enter', 900); };
const shown = () => L(() => [...document.querySelectorAll('[data-lumina="tv"] [data-tv-big]')].map(n => n.dataset.tvId));
const strip = () => L(() => [...document.querySelectorAll('[data-lumina="tv-strip"] [data-tv-thumb]')].map(n => n.dataset.tvId + ':' + (n.dataset.mark || '-')));

// 0. the words: one by one and row by row are a view now, not skipped
{ const r = await L(() => { const A = window.LuminaAsk, c = A.context(__lumina.logic().askItems()); return ['slideshow of these', 'go through the storefronts one by one', 'one at a time', 'review these', 'row by row', 'compare these side by side', 'just these in a grid', 'full screen this one'].map(q => { const st = A.parse(q, c).st; return q + '=' + ((st.arr || {}).view || ((st.arr || {}).canvas || []).map(x => x.k).join() || '-'); }); });
  ok(r.join('|') === 'slideshow of these=strip|go through the storefronts one by one=strip|one at a time=strip|review these=strip|row by row=strip|compare these side by side=compare|just these in a grid=grid|full screen this one=photo', 'each phrase reads as its view (full screen: the page’s own photo view)', r); }

// 1. go through the storefronts one by one: a strip of the 3 storefronts, the first large; the canvas underneath untouched
const home = await canvas();
await ask('go through the storefronts one by one', 1400);
let t = await tv();
ok(t && t.kind === 'strip' && t.ids.slice().sort().join() === SFid.slice().sort().join(), '"go through the storefronts one by one" opens the strip on the 3 storefronts', [t, SFid]);
ok((await strip()).length === 3 && (await shown()).length === 1 && (await shown())[0] === t.ids[0], 'the strip lists the 3, the first one large', [await strip(), await shown()]);
ok(!(await L(() => !!__lumina.logic().state.ask)) && (await L(() => !!document.querySelector('[data-lumina="tv"]'))), 'the line closes; the view shows');
await shot('1-strip-storefronts');
// decide: K keeps the first (and stays), ↓, R on the second (not kept, and on to the third, as Sort's R: pro sim #7), ⇧⏎ keeps the third
await key('KeyK', 250); ok((await tv()).id === SFid[0], 'K keeps and stays', await tv());
await key('ArrowDown', 200); await key('KeyR', 250); ok((await tv()).id === SFid[2], 'R: not kept, next (one key per reject, as in Sort)', await tv());
await key('Shift+Enter', 300);
let m = await marks();
ok(m[SFid[0]] === 'keep' && !m[SFid[1]] && m[SFid[2]] === 'keep', 'K keeps, R passes, ⇧⏎ keeps: written to the shoot (luminaState.marks)', m);
ok((await strip()).join(' ') === `${SFid[0]}:keep ${SFid[1]}:out ${SFid[2]}:keep`, 'the strip shows each photo’s decision', await strip());
await key('ArrowUp', 200); await key('ArrowUp', 200); await shot('2-strip-decided');
// ⌘Z: one decision at a time, the view goes to that photo
await key('Meta+z', 300); m = await marks(); t = await tv();
ok(!m[SFid[2]] && m[SFid[0]] === 'keep' && t.id === SFid[2], '⌘Z undoes the last keep (⇧⏎ on the third) and the view goes to it', [m, t.id]);
await key('Meta+z', 300); t = await tv(); const gone1 = await L(id => __lumina.logic().goneIds().includes(id), SFid[1]);
ok(!gone1 && t && t.id === SFid[1], 'the next ⌘Z takes back the R (the photo leaves the Removed dock), the view on it', [gone1, t && t.id, SFid]);
await key('Meta+z', 300); m = await marks(); t = await tv();
ok(!m[SFid[0]] && t && t.id === SFid[0], 'and the next the first keep, the view on it', [m, t && t.id]);
await key('Meta+Shift+z', 300); m = await marks();
ok(m[SFid[0]] === 'keep', '⇧⌘Z redoes it', m);
// esc: the canvas exactly as it was
await key('Escape', 400); let back = await canvas();
ok((await tv()) === null && back.tiles === home.tiles && back.rows === home.rows && back.top === home.top && back.tsz === home.tsz && back.cur === home.cur && back.askView === home.askView && back.askCv === home.askCv, 'esc: the canvas as it was (tiles, rows, scroll, tile size, cursor, find)', [back, home]);
ok((await marks())[SFid[0]] === 'keep', 'the decision stays after esc');
await shot('3-canvas-after-esc');

// 2. on a find: "the river", then "slideshow of these" goes through what shows; esc comes back to the find
await ask('the river', 1200); const found = await canvas();
ok(found.askView || found.askCv, 'the river is found (a find on the canvas)', found);
await ask('slideshow of these', 600); t = await tv();
ok(t && t.kind === 'strip' && t.ids.slice().sort().join() === RVid.slice().sort().join(), '"slideshow of these" opens on what the find shows', [t, RVid]);
await key('Escape', 400); back = await canvas();
ok((await tv()) === null && back.tiles === found.tiles && back.askView === found.askView && back.askCv === found.askCv && back.top === found.top, 'esc comes back to the find exactly', [back, found]);
// selection: two selected, "review these"
await L(() => { const l = __lumina.logic(); l.setState({ askView: null, askCv: 0 }); }); await L(() => { try { window.luminaCanvas.reset(); } catch (_) {} }); await wait(400);
const sel = await L(() => { const l = __lumina.logic(), o = l.data.order; l.setState({ sel: { [o[0]]: true, [o[8]]: true } }); return [o[0], o[8]]; }); await wait(200);
await ask('review these', 600); t = await tv();
ok(t && t.kind === 'strip' && t.ids.join() === sel.join(), '"review these" with two selected goes through the selection', [t, sel]);
await key('Escape', 400);
await L(() => __lumina.logic().setState({ sel: {} })); await wait(200);

// 3. compare: side by side, 2–4 large, one zoom for all
await ask('the storefronts', 1200); const before = await canvas(); await ask('compare these side by side', 600); t = await tv();
ok(t && t.kind === 'compare' && t.shown.length === 3 && (await shown()).length === 3, '"compare these side by side": the 3 storefronts large, side by side', [t, await shown()]);
await key('Equal', 250); await key('Equal', 250);
const zs = await L(() => [...document.querySelectorAll('[data-lumina="tv-compare"] img')].map(n => n.style.transform));
ok(zs.length === 3 && zs.every(z => z === zs[0] && z !== 'none'), '= zooms every pane together (one zoom)', zs);
await key('ArrowRight', 200); await key('KeyK', 250);
ok((await marks())[t.ids[1]] === 'keep', '→ then K keeps the second of the three', await marks());
await shot('4-compare');
await key('Digit0', 200);
await key('Escape', 400); ok((await tv()) === null, 'esc closes side by side');
await ask('just these in a grid', 600); t = await tv();
ok(t && t.kind === 'grid' && (await L(() => document.querySelectorAll('[data-lumina="tv-grid"] [data-tv-id]').length)) === 3, '"just these in a grid": the 3 alone, big tiles', t);
await shot('5-grid');
{ const g = await L(() => { const l = __lumina.logic(), T = [...document.querySelectorAll('[data-lumina="tv-grid"] [data-tv-tile]')], img = T[0] && T[0].querySelector('img'), r = T.map(n => n.firstChild.getBoundingClientRect());
    return { n: T.length, w: Math.round(r[0].width), want: l.tvTile(), sameRow: Math.round(r[0].top) === Math.round(r[1].top), left: Math.round(r[1].left - r[0].right), fit: img && img.style.objectFit, name: T[0] && T[0].lastChild.textContent, u: l.state.undo.length, sortW: Math.max(0, ...[...document.querySelectorAll('[data-row] [data-tile]')].map(n => Math.round(n.getBoundingClientRect().width))) }; });
  ok(g.n === 3 && g.w === g.want && g.sameRow && g.left === 8 && g.fit === 'cover' && /\S/.test(g.name), 'the grid is the Sort grid on the set: the canvas\'s tile size, its 8 px gap, cover, a name under each (not compare\'s big panes)', g); }
// space: full screen on the photo the grid is on, esc back to the grid, esc back to the canvas
await key('ArrowRight', 200); await key('Space', 300); t = await tv();
ok(t && t.kind === 'full' && t.nested && t.id === SFid[1], 'space in the grid: that photo full screen', t);
await key('Escape', 300); t = await tv(); ok(t && t.kind === 'grid' && t.id === SFid[1], 'esc: back to the grid, on the same photo', t);
await key('Escape', 400); back = await canvas();
ok((await tv()) === null && back.tiles === before.tiles && back.top === before.top && back.askView === before.askView && back.askCv === before.askCv, 'esc again: the canvas, on the storefronts find exactly as it was (three views in between)', [back, before]);
await L(() => { const l = __lumina.logic(); l.askEnd(); }); await wait(400);

// 4. full screen this one: the page's own photo view on the photo under the cursor (one way to do it); a view's own full screen is space inside it
const cur = await L(() => __lumina.logic().state.cur), u0 = await L(() => __lumina.logic().state.undo.length);
await ask('full screen this one', 500);
ok((await tv()) === null && (await L(() => !!__lumina.logic().state.large)) && (await L(() => __lumina.logic().state.cur)) === cur, '"full screen this one": the photo view on the cursor’s photo', await L(() => ({ large: __lumina.logic().state.large, cur: __lumina.logic().state.cur })));
await shot('6-full');
await key('Escape', 400); ok(!(await L(() => !!__lumina.logic().state.large)) && (await L(() => __lumina.logic().state.cur)) === cur, 'esc: back, the cursor where it was');
ok((await L(() => __lumina.logic().state.undo.length)) === u0, 'a view opened and closed is no undo step: ⌘Z is not spent on it (live pass fd88b9c4 B2)', [u0, await L(() => __lumina.logic().state.undo.length)]);
r0 = await L(ids => window.luminaCanvas.view('full', ids, { at: 1 }), RVid); t = await tv();
ok(r0.ok && t.kind === 'full' && t.id === RVid[1] && (await L(() => { const r = document.querySelector('[data-lumina="tv"]').getBoundingClientRect(); return r.top === 0 && r.height === window.innerHeight; })), 'view("full", ids): the whole window', t);
await key('Escape', 400); ok((await tv()) === null, 'esc closes it');

// 5. the canvas op: a click and a key reach the same views
r = await L(ids => window.luminaCanvas.view('strip', ids), RVid); t = await tv();
ok(r.ok && r.n === 2 && t.kind === 'strip' && t.ids.join() === RVid.join(), 'luminaCanvas.view("strip", ids)', [r, t]);
await L(() => document.querySelectorAll('[data-lumina="tv-strip"] [data-tv-thumb]')[1].click()); await wait(200);
ok((await tv()).at === 1, 'a click on a strip photo goes to it');
ok((await L(() => window.luminaCanvas.view('compare', [__lumina.logic().data.order[0]]))).ok === false, 'side by side of one photo is refused, said why');
ok((await L(() => window.luminaCanvas.view(null))).ok === true && (await tv()) === null, 'view(null) backs out');
ok((await L(() => window.luminaCanvas.view('nope'))).ok === false, 'an unknown view is refused');
// the op table (SPEC §3): tv through luminaCanvas.do, its can words, no undo step
{ const u = await L(() => __lumina.logic().state.undo.length);
  ok((await L(() => window.luminaCanvas.can({ op: 'tv' }))) === 'which view? one at a time, side by side, grid, full screen', 'can: tv without a kind asks which');
  ok((await L(ids => window.luminaCanvas.can({ op: 'tv', kind: 'compare', ids: ids.slice(0, 1) }), RVid)) === 'side by side needs 2 photos or more', 'can: compare of one is refused in the view\'s own words');
  r = await L(ids => window.luminaCanvas.do({ op: 'tv', kind: 'grid', ids }), RVid); t = await tv();
  ok(r.ok && r.crumb === 'in a grid' && t && t.kind === 'grid' && t.ids.join() === RVid.join(), 'do({op: tv, kind: grid, ids}) opens the grid', [r, t]);
  r = await L(() => window.luminaCanvas.do({ op: 'tv', close: true })); ok(r.ok && (await tv()) === null && (await L(() => __lumina.logic().state.undo.length)) === u, 'do({op: tv, close}) backs out; no undo step either way'); }
// the line's word while the image match answers: loading… only while the models can still be loading, then what it is doing
{ const w = await L(() => { const l = __lumina.logic(), W = window.lumina, had = W.match; if (!had) W.match = () => Promise.resolve(null); const R0 = l._amR; l._amR = { loaded: false };
    const a = l.askMatchSay({ content: 'storefronts' }, { busy: true, t0: Date.now() }), b = l.askMatchSay({ content: 'storefronts' }, { busy: true, t0: Date.now() - 3000 }); l._amR = R0; if (!had) delete W.match; return [a, b]; });
  ok(w[0] === 'loading…' && w[1] === 'looking for “storefronts”…', 'the match\'s word: loading… at first, then looking for “storefronts”… (the 8 s was the 4B check, not loading)', w); }
// ⌘K and / open the line over a view (live pass 65c5fbf3: the view swallowed ⌘K and the next phrase reached it as keys)
// a full line of the grid reaches the view's right edge (live pass 12510e9b: the view covers the time rail too)
{ const u0 = await L(() => __lumina.logic().state.undo.length); await L(() => window.luminaCanvas.do({ op: 'zoom', per: 2 })); await wait(400);
  await L(ids => window.luminaCanvas.do({ op: 'tv', kind: 'grid', ids }), RVid); await wait(400);
  const e = await L(() => { const v = document.querySelector('[data-lumina="tv"]').getBoundingClientRect(), T = [...document.querySelectorAll('[data-lumina="tv-grid"] [data-tv-tile]')].map(n => n.getBoundingClientRect()); return { n: T.length, right: Math.round(T[T.length - 1].right), edge: Math.round(v.right - 20), left: Math.round(T[0].left), vl: Math.round(v.left + 20) }; });
  ok(e.n === 2 && Math.abs(e.right - e.edge) <= 2 && Math.abs(e.left - e.vl) <= 2, 'at 2 per row, the grid of 2 spans the view edge to edge (20 px sides)', e);
  await L(() => window.luminaCanvas.do({ op: 'tv', close: true })); await L(u0 => { const l = __lumina.logic(); if (l.state.undo.length > u0) l.undo(); }, u0); await wait(400); }
const vis = () => L(() => { const el = document.activeElement, r = el && el.getBoundingClientRect(), at = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(r && r.width > 0 && at && (at === el || (at.closest && at.closest('[data-lumina="ask-card"]')))); });
for (const kind of ['strip', 'grid']) { await L(([ids, kind]) => window.luminaCanvas.do({ op: 'tv', kind, ids }), [RVid, kind]); await wait(400); await key('Meta+k', 400);
  ok(await vis(), '⌘K over the ' + kind + ': the line is drawn on top, its field under the pointer (live pass 12510e9b)', await L(() => (document.activeElement || {}).tagName));
  await L(() => { const l = __lumina.logic(); if (l.state.ask) l.askEnd(); }); await wait(250); await L(() => window.luminaCanvas.do({ op: 'tv', close: true })); await wait(300); }
await L(ids => window.luminaCanvas.do({ op: 'tv', kind: 'grid', ids }), RVid); await wait(400);
for (const k of ['Meta+k', 'Slash']) { const m0 = JSON.stringify(await marks()); await key(k, 400);
  const f = await L(() => { const el = document.activeElement; return { ask: !!__lumina.logic().state.ask, focus: !!el && el.getAttribute('aria-label') === 'ask' || (el && el.dataset.lumina === 'ask'), tv: !!__lumina.logic().state.tv }; });
  await type('kr'); await wait(200); const m1 = JSON.stringify(await marks());
  ok(f.ask && f.focus && f.tv && m0 === m1, k + ' over the grid opens the line with the caret; letters typed then are the line\'s, not keep / remove', f);
  await L(() => { const l = __lumina.logic(); if (l.state.ask) l.askEnd(); }); await wait(300); }
await L(() => window.luminaCanvas.do({ op: 'tv', close: true })); await wait(300);
// …and on the line itself after ⏎ (live pass 65c5fbf3: the line kept "loading…" for 9 s, the word was written into it once)
{ await L(() => { const W = window.lumina, m = W.match; W.__m0 = m; W.match = o => new Promise(r => setTimeout(() => r(m(o)), 3500)); const l = __lumina.logic(); l._amC = {}; l._amWP = {}; if (l._amR) l._amR.loaded = false; });
  await key('Slash', 300); await type('storefronts, one at a time'); await wait(200); await L(() => { const l = __lumina.logic(); if (l._amR) l._amR.loaded = false; }); await key('Enter', 300);
  const w0 = await L(() => (__lumina.logic().state.ask || {}).why); await wait(1900); const w1 = await L(() => (__lumina.logic().state.ask || {}).why);
  ok(/^loading…( · ask the next)?$/.test(w0) && /^looking for “storefronts”…( · ask the next)?$/.test(w1), 'after ⏎ the line says loading…, then looking for “storefronts”… while the answer is still coming (the line free meanwhile: · ask the next)', [w0, w1]);
  await wait(2500); await L(() => { window.lumina.match = window.lumina.__m0; delete window.lumina.__m0; }); await key('Escape', 400); await key('Escape', 400); }
// another shoot: the line and its view start empty (pro sim 2026-12-03: the last shoot's "arranged · all" stayed on the bar)
{ await ask('storefronts', 1400); const v0 = await L(() => { const s = __lumina.logic().state; return !!s.askView || (s.askCv || 0) > 0; });
  await L(() => { const l = __lumina.logic(); l._askSh = 'the-last-shoot'; l.forceUpdate(); }); await wait(500);
  const v1 = await L(() => { const s = __lumina.logic().state; return { ask: !!s.ask, view: !!s.askView, cv: s.askCv || 0 }; });
  ok(v0 && !v1.ask && !v1.view && !v1.cv, 'a find on screen, then another shoot: no view, no line, no "arranged"', [v0, v1]); }
// nothing in a view is saved as a set or kept in the session
ok(!/strip|compare|tv/.test(JSON.stringify(await L(() => Object.keys(window.luminaState())))), 'luminaState carries no view');
await finish();
