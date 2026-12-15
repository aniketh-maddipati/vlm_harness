// The ask line drives the Sort canvas as a click, key or pinch would (owner 2026-12-03: "i want prompting to be able to manipulate the fluid canvas like clicking would").
// Each phrase is checked against the key or click that does the same: the same state after, and one ⌘Z puts the page back as it was.
// node Tests/web/ask-canvas.mjs [--shots <dir>]
import path from 'path';
import { pw, open, LOGIC, deadline } from './lib.mjs';
deadline('ask-canvas', 300);
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null;
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 600) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const { ctx, page, errors } = await open(browser, null, { app: false, size: [1440, 900], query: 'debug', ask: true });
await page.evaluate(`window.__l = ${LOGIC}`);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 350) => { await page.keyboard.press(k); await wait(ms); };
await L(() => { try { localStorage.setItem('lumina-time-auto', '1'); } catch (_) {} __l()._tdA = null; __l().setView('cull'); __l().setState({ tour: null, glance: false, faq: false, prefsOn: false }); }); await wait(600);
const shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
// what the canvas shows and holds: rows, cells in order, the zoom, the breaks, stacks, decisions, row splits, the cursor
const snap = () => L(() => { const l = __l(), s = l.state, c = window.luminaCanvas.state(), Lo = l.layout();
  return { per: c.per, tsz: c.tsz, td: c.td, tdAuto: c.tdAuto, unf: c.unf, open: c.open, large: c.large, at: c.at, rows: Lo.rows.filter(r => !r.hide).map(r => r.r.ids.length).join(','), cells: Lo.cells.map(x => x.t.slice(0, 2) + x.id).join(' '),
    cuts: JSON.stringify(s.cuts || {}), marks: JSON.stringify(s.marks), sel: Object.keys(s.sel || {}).sort().join(','), cur: s.cur, stacks: Object.values(l.data.G).filter(g => g.frames.length > 1).map(g => g.frames.map(f => f.id).join('+')).sort().join(' ') }; });
const diff = (a, b, keys) => (keys || Object.keys(a)).filter(k => a[k] !== b[k]).map(k => k + ': ' + String(a[k]).slice(0, 80) + ' ≠ ' + String(b[k]).slice(0, 80));
// type a phrase on the line, ⏎, wait for the canvas's steps, close the line (esc)
const ask = async (q, { close = true } = {}) => { await key('/', 250); await page.keyboard.type(q, { delay: 10 }); await wait(250); await key('Enter', 900);
  const said = await L(() => { const a = __l().state.ask; return a ? (a.done ? a.done.report : a.why || '') : '(closed)'; }); if (close) { await L(() => { if (__l().state.ask) __l().askEnd(); }); await wait(300); } return said; };
const undo = async () => { await key('Meta+z', 500); };

const home = await snap(); await shot('0-home');
const same = (a, b, m, keys) => { const d = diff(a, b, keys); ok(!d.length, m, d); };
const K = ['per', 'tsz', 'td', 'tdAuto', 'unf', 'open', 'large', 'rows', 'cells', 'cuts', 'marks', 'stacks'];
ok(home.stacks.split(' ').length >= 3 && home.rows.split(',').length >= 4, 'the sample shoot has stacks and rows to work on', home);

// 1. every stack open / folded: the page's own flat layout (a find's, a small shoot's); esc folds them; one ⌘Z
let said = await ask('unfurl the stacks'); let s = await snap(); await shot('1-unfurled');
const frames = await L(() => __l().data.order.length);
ok(s.unf && s.cells.split(' ').length === frames && !/(^| )st/.test(s.cells), '"unfurl the stacks": every frame of every stack on the canvas, none folded', [said, s.cells.split(' ').length, frames]);
ok(/every stack open/.test(said), 'the line says what the canvas did', said);
await undo(); same(await snap(), home, '⌘Z after "unfurl the stacks": the page as it was', K);
await ask('expand'); await key('Escape', 500); same(await snap(), home, 'esc folds every stack again (the key the ask\'s fold is)', K);
await ask('open all stacks'); said = await ask('fold them'); s = await snap(); same(s, home, '"fold them" after "open all stacks": as it was', K); ok(/stacks folded/.test(said), '"fold them" says stacks folded', said);
await ask('unfurl'); said = await ask('fold them back'); same(await snap(), home, '"fold them back" after "unfurl": as it was', K); ok(/stacks folded/.test(said), '"fold them back" says stacks folded', said);
// this stack: → on a stack, as the key opens it
await L(() => { const l = __l(), c = l.layout().cells.find(x => x.t === 'stack'); l.setState({ cur: c.id }); }); await wait(300); const onStack = await snap();
await key('ArrowRight', 400); const byKey = await snap(); await key('ArrowUp', 400);
await ask('open this stack'); s = await snap(); same(s, byKey, '"open this stack" = → on the stack', ['open', 'cells', 'cur']); await undo(); same(await snap(), onStack, '⌘Z closes it', ['open', 'cells']);

// 2. zoom: = and −, N per row, reset (0)
await key('Equal', 500); const eq = await snap(); await key('Minus', 500); same(await snap(), home, '(= then − by hand is home)', K);
said = await ask('bigger'); s = await snap(); same(s, eq, '"bigger" = the = key', K); ok(/per row/.test(said), '"bigger" says N per row', said);
await undo(); same(await snap(), home, '⌘Z after "bigger"', K);
await key('Minus', 500); const mi = await snap(); await key('Equal', 500);
await ask('smaller'); same(await snap(), mi, '"smaller" = the − key', K); await undo(); same(await snap(), home, '⌘Z after "smaller"', K);
said = await ask('3 per row'); s = await snap(); ok(s.per === 3, '"3 per row": three columns', [said, s.per]); await shot('2-three-per-row');
const byHand = await L(async () => { const l = __l(); let n = 0; while (window.luminaCanvas.state().per !== 3 && n++ < 12) { l.axisIn(); await new Promise(r => setTimeout(r, 120)); } return window.luminaCanvas.state().per; });
await wait(300); same(await snap(), s, '"3 per row" = = pressed until three per row', K);
await key('0', 500); same(await snap(), home, '(0 resets by hand)', K);
await ask('3 per row'); await ask('reset zoom'); same(await snap(), home, '"reset zoom" = 0', K);
await undo(); ok((await snap()).per === 3, '⌘Z after "reset zoom": three per row again'); await undo(); same(await snap(), home, '⌘Z again: home', K);
said = await ask('bigger bigger'); s = await snap(); await undo(); same(await snap(), home, '"bigger bigger" is one ⌘Z', K);

// 3. time breaks: by the hour (⌥− by hand), back to the zoom (⌥0)
said = await ask('by the hour'); s = await snap(); await shot('3-by-the-hour');
ok(s.td === -2 && !s.tdAuto && s.rows.split(',').length < home.rows.split(',').length, '"by the hour": rows at 1 h gaps, set by hand', [said, s.td, s.rows]); ok(/1 h gaps/.test(said), 'the line says rows at 1 h gaps', said);
await undo(); same(await snap(), home, '⌘Z after "by the hour": rows by scene, following the zoom again', K);
await key('Alt+Minus', 400); await key('Alt+Minus', 400); const tdH = await snap(); same(tdH, s, '"by the hour" = ⌥− twice', K);
await ask('breaks follow the zoom'); same(await snap(), home, '"breaks follow the zoom" = ⌥0', K); await undo(); same(await snap(), tdH, '⌘Z: by hand again', K); await key('Alt+Digit0', 400); same(await snap(), home, '(⌥0 by hand)', K);
said = await ask('every 20 minutes'); s = await snap(); ok(s.td === -1, '"every 20 minutes": rows at 20 min gaps', [said, s.td]); await undo(); same(await snap(), home, '⌘Z after "every 20 minutes"', K);

// 4. the rail: a time, as a click on its tick
const pick = await L(() => { const l = __l(), Lo = l.layout(), rs = Lo.rows.map((r, k) => [r, k]).filter(([r]) => !r.hide), [r, k] = rs[Math.floor(rs.length * 2 / 3)], p = l.data.byId[r.r.ids[0]]; return { ri: k, hm: p.sec.slice(0, 5), first: Lo.rows[k].cells[0].id }; });
said = await ask('go to ' + pick.hm.replace(/^0/, '')); s = await snap(); await wait(400); await shot('4-go-to');
await L(ri => { __l().setState({ cur: __l().layout().rows[0].cells[0].id }); }, pick.ri); await wait(300); await L(ri => __l().railGo(ri), pick.ri); await wait(300); const tick = await snap();
ok(s.cur === tick.cur && s.cur === pick.first, '"go to ' + pick.hm + '" = a click on its tick: the cursor on that row', [said, s.cur, tick.cur, pick.first]);
ok(new RegExp(pick.hm).test(said), 'the line names the row by its time', said);
await L(c => __l().setState({ cur: c }), home.cur); await wait(300);

// 5. moves: M / ⇧M, a row of their own (a drop under a row); one ⌘Z each
const mv = await L(() => { const l = __l(), Lo = l.layout(), rw = Lo.rows.filter(r => !r.hide)[2], c = rw.cells.find(x => x.t === 'single') || rw.cells[0]; return c.id; });
await L(id => __l().setState({ cur: id }), mv); await wait(300); const atMv = await snap();
await key('Shift+KeyM', 250); await key('Enter', 500); const mUp = await snap(); await undo(); same(await snap(), atMv, '(⇧M then ⌘Z by hand)', K);
said = await ask('move this to the row above'); s = await snap(); same(s, mUp, '"move this to the row above" = ⇧M', K); ok(/moved/.test(said), 'the line says moved … to …', said); await shot('5-moved-up');
await undo(); same(await snap(), atMv, '⌘Z after the move', K);
await key('KeyM', 250); await key('Enter', 500); const mDn = await snap(); await undo();
await ask('move it down a row'); same(await snap(), mDn, '"move it down a row" = M', K); await undo(); same(await snap(), atMv, '⌘Z', K);
said = await ask('put it in a row of its own'); s = await snap(); ok(s.rows.split(',').length === atMv.rows.split(',').length + 1 || s.rows.split(',').length === atMv.rows.split(',').length + 2, '"a row of its own": one more row (two when it split one)', [said, atMv.rows, s.rows]); await undo(); same(await snap(), atMv, '⌘Z', K);

// 6. stacks made and taken apart: a drop on a stack, B on each frame
const two = await L(() => { const l = __l(), Lo = l.layout(); for (const rw of Lo.rows) { const ss = rw.cells.filter(x => x.t === 'single'); if (ss.length >= 2) return [ss[0].id, ss[1].id]; } return null; });
await L(ids => { const l = __l(); l.setState({ cur: ids[0], sel: { [ids[0]]: true, [ids[1]]: true } }); }, two); await wait(300); const sel2 = await snap();
said = await ask('group these'); s = await snap(); await shot('6-grouped');
ok(s.stacks.split(' ').some(g => g.split('+').includes(two[0]) && g.split('+').includes(two[1])), '"group these" (two selected): one stack of the two', [said, two, s.stacks]);
await undo(); same(await snap(), home, '⌘Z after "group these"', ['rows', 'cells', 'cuts', 'stacks']);
const stk = await L(() => { const l = __l(), c = l.layout().cells.find(x => x.t === 'stack'); return { id: c.id, n: l.data.G[c.gid].frames.length }; });
await L(id => __l().setState({ cur: id, sel: {} }), stk.id); await wait(300);
said = await ask('ungroup'); s = await snap(); ok(s.stacks.split(' ').length === home.stacks.split(' ').length - 1, '"ungroup" on a stack: its frames on their own', [said, s.stacks]); await undo(); same(await snap(), home, '⌘Z after "ungroup"', ['rows', 'cells', 'cuts', 'stacks']);

// 7. pick the sharpest in each stack: one keep per stack, one ⌘Z
said = await ask('pick the sharpest in each stack'); s = await snap(); const nk = Object.keys(JSON.parse(s.marks)).length;
ok(nk === home.stacks.split(' ').length, '"pick the sharpest in each stack": one kept per stack', [said, nk, home.stacks.split(' ').length]); await undo(); same(await snap(), home, '⌘Z after the picks', ['marks']);

// 8. select, the large view, back = esc
await L(id => __l().setState({ cur: id, sel: {} }), home.cur); await wait(200);
said = await ask('select all'); s = await snap(); ok(s.sel.split(',').length === home.cells.split(' ').length, '"select all" = ⌘A', [said, s.sel.split(',').length]); await undo(); ok((await snap()).sel === '', '⌘Z clears it');
// a row selected (the page's extendRows: what a drag across rows selects), then one more; one ⌘Z each
const rowOf = await L(() => { const l = __l(), c = l.curCell(); return { here: l.rowCells(c.ri).map(x => x.id).sort().join(','), next: l.rowCells(c.ri).concat(l.rowCells(c.ri + 1)).map(x => x.id).sort().join(',') }; });
said = await ask('select this row'); s = await snap(); ok(s.sel === rowOf.here && /in play · 1 row/.test(said), '"select this row": the cursor\'s row, as extendRows selects it', [said, s.sel, rowOf.here]);
said = await ask('and the next row'); s = await snap(); ok(s.sel === rowOf.next && /2 rows/.test(said), '"and the next row": one more row in the selection', [said, s.sel]);
await undo(); ok((await snap()).sel === rowOf.here, '⌘Z: back to the one row'); await undo(); ok((await snap()).sel === '', '⌘Z: nothing selected');
said = await ask('open it'); s = await snap(); ok(s.large, '"open it": the large view (Space)', said); await key('Escape', 500); ok(!(await snap()).large, 'esc closes it, as after Space');
const deep = () => L(() => { window.luminaCanvas.apply([{ op: 'group', by: 'body' }], 'by camera'); window.luminaCanvas.apply([{ op: 'group', by: 'lens' }], 'by lens'); }).then(() => wait(600));
await deep(); ok((await snap()).at === 2, '(two arrangements deep)'); await key('Escape', 500); const escd = await snap(); await L(() => window.luminaCanvas.reset()); await wait(400); await deep();
said = await ask('back'); s = await snap(); same(s, escd, '"back" = esc', ['at', 'rows', 'cells']);
await L(() => window.luminaCanvas.reset()); await wait(400);

// 9. on what the ask found: those photos, their stacks open; one ⌘Z for both
const body = await L(() => { const I = window.luminaCanvas.items(), n = {}; I.forEach(i => { n[i.body] = (n[i.body] || 0) + 1; }); return Object.entries(n).sort((a, b) => b[1] - a[1])[0][0]; });
said = await ask((body || '').toLowerCase() + ', open their stacks', { close: false }); s = await snap(); await shot('9-found-then-unfurled');
const shownBodies = await L(() => { const l = __l(); return [...new Set(l.layout().cells.filter(c => !l.cvDim(c.id)).map(c => l.data.byId[c.id].model))]; });   // over 30 % of the shoot: in place, the other cameras dimmed (the temp-view rule)
ok(s.unf && shownBodies.length === 1 && !/(^| )st/.test(s.cells), '"<camera>, open their stacks": only that camera lit (in place, the rest dimmed), every stack open', [said, shownBodies, s.unf]);
await L(() => { if (__l().state.ask) __l().askEnd(); }); await wait(300); await undo(); const back9 = await snap(); same(back9, home, 'one ⌘Z: the find and the stacks both go', ['unf', 'rows', 'cells', 'marks']);

// 10. a word for the canvas it does not have is still declined in a line, never acted on
said = await ask('unfurl the clouds', { close: false }); ok(!/not a word it knows/.test(said) && !(await snap()).unf, 'an unknown word beside a canvas word: nothing moves, no sentence names it (owner 2026-12-03)', said);
await L(() => { if (__l().state.ask) __l().askEnd(); }); await wait(200);

// 11. B4 (live pass 65c5fbf3): ⌘K right after an ask puts the caret in the line, and keys typed while the line is open never decide a photo,
//     even when the field has lost the caret (the web view moved focus): letters and ⏎ are the line's, esc closes it
{ let r0; const mk = () => L(() => JSON.stringify(__l().state.marks)), st = () => L(() => { const a = __l().state.ask, el = document.activeElement; return { q: a ? a.q : null, done: !!(a && a.done), focus: !!el && el.dataset.lumina === 'ask' }; });
  const m0 = await mk();
  await key('Meta+k', 300); await page.keyboard.type('3 per row', { delay: 10 }); await wait(250); await key('Enter', 900);
  await key('Meta+k', 300); let a = await st(); ok(a.focus && a.q !== null, '⌘K right after an ask: the caret is in the line', a);
  await page.keyboard.type('krp', { delay: 10 }); await wait(250); await key('Enter', 900);
  ok(await mk() === m0, 'ask, ⌘K, type, ⏎: no decision changed', [m0, await mk()]);
  await L(() => { if (__l().state.ask) __l().askEnd(); }); await wait(250);
  await key('Meta+k', 300); await page.keyboard.type('3 per row', { delay: 10 }); await wait(250); await key('Enter', 900);
  await L(() => document.activeElement && document.activeElement.blur()); await wait(100);
  a = await st(); ok(a.focus && a.q !== null && !(await L(() => __l().state.ask.min)), 'a blur no click made (⌘K in WebKit): the caret comes back, the line stays open', a);
  await page.keyboard.type('kr', { delay: 10 }); await wait(250); a = await st();
  ok(a.focus && a.q === 'kr' && await mk() === m0, '…letters typed then are the line\'s, no decision', [a, m0, await mk()]);
  await key('Enter', 900); ok(await mk() === m0, '…and ⏎ is the line\'s ⏎, not keep', [m0, await mk()]);
  // the backstop: a key that still reaches the page while the line is open goes into the line (askLineKey), never to the canvas
  await L(() => { const l = __l(); l.setState({ ask: { q: 'x' } }); }); await wait(150);
  r0 = await L(() => { const l = __l(), r = []; for (const k of ['k', 'r', 'Enter']) r.push(l.askLineKey({ key: k, code: k === 'Enter' ? 'Enter' : 'Key' + k.toUpperCase(), shiftKey: false, altKey: false, metaKey: false, repeat: false, preventDefault() {}, stopPropagation() {} }, k, false)); return r; }); await wait(900);
  ok(r0.every(Boolean) && await mk() === m0, 'askLineKey takes k, r and ⏎ for the line while it is open: no decision', [r0, m0, await mk()]);
  await key('Escape', 400); await key('Escape', 400);
  ok(await mk() === m0, 'esc closes the line; still no decision', await st());
  await L(() => { if (__l().state.ask) __l().askEnd(); }); await wait(200); }

// 12. pro sim #3: a fresh shoot whose opening scroll went up leaves the reading direction on back; on the first photo ⇧⏎ still keeps and moves on (owner 2026-12-15: ⏎ / ⌫ never read the direction)
{ const first = await L(() => { const l = __l(), C = l.layout().cells.filter(c => c.t === 'single'); l.setState({ cur: C[0].id, open: null }); l._dir = -1; return [C[0].id, C[1].id, C[0].i]; }); await wait(300);
  const bar = await L(() => document.body.innerText.includes('keep · back'));
  await key('Shift+Enter', 500); const a = await L(() => ({ cur: __l().state.cur, m: __l().state.marks }));
  ok(first[2] === 0 && !bar && a.m[first[0]] === 'keep' && a.cur === first[1], '⇧⏎ on the first photo with the direction on back: kept, and the cursor moves on (the bar says next)', [first, bar, a.cur]);
  await undo(); await L(() => { __l()._dir = 1; }); }

// 13. pro sim #4: a phrase typed with no line open runs as keys; if it reaches Save, its ⏎ never saves (a ⏎ within 1.5 s of a letter is not a save)
{ await L(() => { const l = __l(); window.__sv = []; l.__rx = l.runExport; l.__sg = l.saveGuard; l.__wk = l.wkAdd; l.runExport = () => window.__sv.push('run'); l.saveGuard = () => (window.__sv.push('guard'), false); l.wkAdd = k => window.__sv.push('wk:' + k); l.setView('export'); }); await wait(1000);
  await page.keyboard.type('ow', { delay: 30 }); await key('Enter', 300); const a = await L(() => window.__sv.slice());
  await wait(1600); await key('Enter', 300); const b = await L(() => window.__sv.slice());
  ok(a.length === 0 && b.length === 1, 'Save: ⏎ right after typed letters does nothing; ⏎ again later is the save', [a, b]);
  await L(() => { const l = __l(); l.runExport = l.__rx; l.saveGuard = l.__sg; l.wkAdd = l.__wk; delete l.__rx; delete l.__sg; delete l.__wk; l.setView('cull'); }); await wait(600); }

// 14. pro sim #8: "best of this row" lands on the best (measured), forward, and opens the best few side by side to compare and pick
{ const R = await L(() => { const l = __l(), La = l.layout(), rw = La.rows.find(r => !r.hide && r.cells.filter(c => c.t === 'single').length >= 3); const ids = rw.cells.filter(c => c.t === 'single').map(c => c.id);
    const key = f => (f.fileObj && f.fileObj.webkitRelativePath) || f.path || f.file || f.id, by = {}; l.data.order.forEach(id => { by[key(l.data.byId[id])] = id; });
    const sh = {}; ids.forEach((id, k) => { sh[id] = 0.3 + 0.5 * ((k * 7) % ids.length) / ids.length; }); const best = ids.slice().sort((a, b) => sh[b] - sh[a])[0];
    const fr = v => ({ sharp: v, exposure: 0, high: 0, hot: 0, low: 0, headroom: 0.2, streak: 0.1, angle: 0, detail: 0.05, area: 1 });
    window.lumina = window.lumina || {}; window.__sg8 = window.lumina.signals; window.lumina.signals = p => new Promise(res => setTimeout(() => { const v = sh[by[p]] ?? 0.5; res({ v: 1, size: [1536, 1024], frame: fr(v), grid: { columns: 1, rows: 1, sharp: [v] }, things: [{ ...fr(v), id: 'subject', kind: 'subject', box: [0.3, 0.3, 0.4, 0.4], area: 0.2, lead: 0.5, cut: 0, edges: [] }] }); }, 10));
    l._cvC = null; l.setState({ cur: ids[ids.length - 1], open: null }); return { ids, best, last: ids[ids.length - 1] }; }); await wait(300);
  await ask('best of this row', { close: false }); await wait(1500);
  const a = await L(() => { const l = __l(), t = window.luminaCanvas.viewNow && window.luminaCanvas.viewNow(); return { cur: l.state.cur, dir: l._dir, tv: t && { kind: t.kind, first: t.ids[0], n: t.ids.length } }; });
  ok(a.tv && a.tv.kind === 'compare' && a.tv.first === R.best && a.tv.n >= 2 && a.tv.n <= 4 && a.dir === 1, 'best of this row: the best few side by side, the best first, reading forward', [a, R.best]);
  await key('Escape', 400); const c = await L(() => __l().state.cur);
  ok(c === R.best, '…and back on the canvas the cursor is on the best, not the last frame', [c, R.best, R.last]);
  await L(() => { const l = __l(); if (l.state.ask) l.askEnd(); if (window.__sg8) window.lumina.signals = window.__sg8; else delete window.lumina.signals; delete window.__sg8; l._cvC = null; window.luminaCanvas.reset(); }); await wait(400); }

// 15. owner 2026-12-15 "delete goes back and shift hold on either should be … taking it out of keep": ⌫ goes back, ⇧⌫ takes out of keeps and goes back (one ⌘Z), in Sort and in a strip; never while the line has the caret
{ await L(() => { if (window.luminaCanvas.viewNow()) window.luminaCanvas.viewClose(true); }); await wait(300);
  const P = await L(() => { const l = __l(), La = l.layout(), C = La.cells.filter(c => c.t === 'single'); const a = C[1], b = C[2]; l.setState({ open: null, marks: { ...l.state.marks, [a.id]: 'keep', [b.id]: 'keep' } }); l.go(a.id); l._dir = 1; return { a: a.id, b: b.id, pv: La.cells[a.i - 1].id, u: l.state.undo.length }; }); await wait(300);
  await key('Backspace', 300); let r0 = await L(id => ({ m: __l().state.marks[id] || null, cur: __l().state.cur, u: __l().state.undo.length }), P.a);
  ok(r0.m === 'keep' && r0.cur === P.pv && r0.u === P.u, 'Sort: ⌫ goes back, the keep stays', [r0, P]); await L(id => __l().go(id), P.a); await wait(300);
  await key('Shift+Backspace', 300); let r = await L(id => { const l = __l(); return { m: l.state.marks[id] || null, cur: l.state.cur, u: l.state.undo.length, last: (l.state.undo[l.state.undo.length - 1] || {}).label, say: l.state.say || l.state.msg || null, ask: l.state.ask, sel: l.state.sel && Object.keys(l.state.sel).length }; }, P.a);
  ok(r.m === null && r.cur === P.pv && r.u === P.u + 1, 'Sort: ⇧⌫ takes the photo out of keeps and goes back, one undo step', [r, P]);
  await key('Meta+z', 300); r = await L(id => __l().state.marks[id] || null, P.a); ok(r === 'keep', '…one ⌘Z keeps it again', r);
  await L(id => __l().go(id), P.a); await key('Slash', 300); await page.keyboard.type('river', { delay: 25 }); await wait(250); await key('Backspace', 200); await key('Backspace', 200);
  r = await L(id => { const l = __l(), a = l.state.ask; return { m: l.state.marks[id] || null, q: a && a.q }; }, P.a);
  ok(r.m === 'keep' && r.q === 'riv', 'with the caret in the ask line ⌫ edits the words, nothing is taken out', r);
  await L(() => __l().askEnd()); await wait(300);
  await L(ids => window.luminaCanvas.view('strip', ids), [P.a, P.b]); await wait(400);
  const sv = () => L(([a, b]) => { const l = __l(), t = window.luminaCanvas.viewNow(); return { a: l.state.marks[a] || null, b: l.state.marks[b] || null, at: t && t.ids[t.at] }; }, [P.a, P.b]);
  await key('Enter', 300); r = await sv(); ok(r.a === 'keep' && r.b === 'keep' && r.at === P.b, 'strip: ⏎ goes on, nothing changes', r);
  await key('Shift+Backspace', 300); r = await sv();
  ok(r.a === 'keep' && r.b === null && r.at === P.a, 'strip: ⇧⌫ takes it out of keeps and goes back', r);
  await key('Escape', 300); await key('Meta+z', 300); r = await L(id => __l().state.marks[id] || null, P.b); ok(r === 'keep', '…one ⌘Z', r);
  const kb = await page.waitForFunction(() => /⇧\s*⌫\s*not kept · back/i.test(document.querySelector('[data-lumina-root]').innerText), null, { timeout: 8000 }).then(() => true, () => false);
  ok(kb, 'the key bar names ⇧⌫ (once the footer\'s word is gone)');  }

ok(!errors.length, 'no page errors', errors);
await ctx.close(); await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok'); process.exit(fails.length ? 1 : 0);
