// Stills: every move has an inverse and no step is final.
//   = opens the large view at one per row, − closes it; Space on a stack and Esc leave the stack as it was;
//   a stack folds shut the way it opened; a new pass and start over are one ⌘Z each;
//   Esc backs out of Open and Edit; leaving Pick and coming back finds the large view where it was.
// Also checks the things taken out stay out: "0 automatic", Settings' tile size, Caps Lock, the ? sheet's social links.
//   node Tests/web/stills-reversible.mjs
import { pw, open, LOGIC, deadline } from './lib.mjs';

deadline('stills-reversible.mjs', 240);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };

const browser = await pw.chromium.launch();
const { ctx, page, errors } = await open(browser, null, { app: false, size: [1440, 900] });
await page.evaluate(`window.__l = ${LOGIC}`);
const L = (f, a) => page.evaluate(f, a);
const wait = ms => page.waitForTimeout(ms);
const key = async (k, ms = 120) => { await page.keyboard.press(k); await wait(ms); };
const st = () => L(() => { const l = __l(), s = l.state, c = l.curCell(); return { view: s.view, large: !!s.large, open: s.open || null, cur: s.cur, t: c && c.t, tsz: s.tsz, max: l.tszMax(), zl: s.zl || 1, passN: s.passN || 1, pass: s.pass || 1, seen: Object.keys(s.seen || {}).length, kept: l.kept().length, marks: Object.keys(s.marks).length }; });
await L(() => { __l().setView('cull'); __l().setState({ tour: null, glance: false, faq: false, prefsOn: false }); }); await wait(400);

// = at one per row opens the photo; − at Fit closes it; = and − zoom the photo in between
await L(() => __l().setState({ tsz: __l().tszMax() })); await wait(300);
const s0 = await st();
await key('Equal', 300);
let s = await st();
ok(s.large && s.cur === s0.cur, '= at one per row opens the photo', s);
await key('Equal', 300); s = await st();
ok(s.large && s.zl > 1.2, '= in the large view zooms in', s);
await key('Minus', 300); s = await st();
ok(s.large && s.zl === 1, '− zooms back out to Fit', s);
await key('Minus', 400); s = await st();
ok(!s.large && s.tsz === s.max && s.cur === s0.cur, '− at Fit goes back to the grid, one per row, same photo', s);
await key('Digit0', 300);

// Space on a closed stack opens it in the large view; Esc closes both
const gid = await L(() => { const l = __l(), c = l.layout().cells.find(x => x.t === 'stack'); l.setState({ cur: c.id, open: null }); return c.gid; }); await wait(300);
const sb = await st();
ok(sb.t === 'stack' && !sb.open, 'on a closed stack', sb);
await key('Space', 300); s = await st();
ok(s.large && s.open === gid, 'Space opens the stack in the large view', s);
await key('ArrowRight', 150);
await key('Escape', 400); s = await st();
ok(!s.large && !s.open && s.cur === sb.cur && s.t === 'stack', 'Esc closes the large view and the stack it opened, cursor back on the stack', [s, sb.cur]);

// a stack folds shut the way it unfolded
await key('Shift+ArrowRight', 400); s = await st();   // ↓ no longer opens a stack (it finishes the row, 2026-11-30); ⇧→ does
ok(s.open === gid, '⇧→ opens the stack', s);
const ghosts = await page.evaluate(async () => { const seen = []; const mo = new MutationObserver(r => r.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1 && n.getAttribute('aria-hidden') === 'true' && n.style.position === 'fixed') seen.push(n.childElementCount); }))); mo.observe(document.body, { childList: true }); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', code: 'ArrowUp', bubbles: true })); await new Promise(r => setTimeout(r, 300)); mo.disconnect(); return { seen, left: document.querySelectorAll('body > div[aria-hidden="true"]').length }; });
s = await st();
ok(!s.open, '↑ closes it', s);
ok(ghosts.seen.length === 1 && ghosts.seen[0] > 0, 'closing plays the frames folding away', ghosts);
await wait(500);
ok(await L(() => [...document.body.children].filter(n => n.getAttribute('aria-hidden') === 'true' && n.style.position === 'fixed').length) === 0, 'and the fold leaves nothing behind');

// a new pass is one undo step, and so is start over (seen rows come back with it)
await L(() => { const l = __l(), C = l.layout().cells.filter(c => c.t === 'single').slice(0, 3); const m = {}; C.forEach(c => m[c.id] = 'keep'); l.commit(m, 'kept 3'); }); await wait(200);
await L(() => { const l = __l(); l.setState({ seen: { [l.data.R[0].id]: true } }); }); await wait(200);
const sp = await st();
await key('Shift+KeyP', 400); s = await st();
ok(s.passN === sp.passN + 1 && s.pass === 2 && s.seen === 0, '⇧P starts the next pass', s);
await key('Meta+KeyZ', 400); s = await st();
ok(s.passN === sp.passN && s.pass === sp.pass && s.seen === sp.seen && s.kept === sp.kept, '⌘Z undoes the new pass, seen rows and all', [s, sp]);
await key('Meta+Shift+KeyZ', 400); s = await st();
ok(s.passN === sp.passN + 1 && s.pass === 2, '⇧⌘Z redoes it', s);
await key('Meta+KeyZ', 400);
await L(() => __l().setState({ pass: 1 })); await wait(200);
const so = await st();
await key('Meta+Alt+Backspace', 150); await key('Meta+Alt+Backspace', 300); s = await st();
ok(s.marks === 0 && s.seen === 0, '⌥⌘⌫ twice clears every decision', s);
await key('Meta+KeyZ', 400); s = await st();
ok(s.marks === so.marks && s.seen === so.seen, '⌘Z brings the decisions and the seen rows back', [s, so]);

// Open: Esc goes back to the shoot
const cur = (await st()).cur;
await key('Meta+Digit1', 300); s = await st();
ok(s.view === 'import', '⌘1 goes to Open', s);
await key('Escape', 400); s = await st();
ok(s.view === 'cull' && s.cur === cur, 'Esc on Open goes back to Pick, same photo', s);

// leaving Pick from the large view and coming back finds the large view
await key('Space', 300);
s = await st(); ok(s.large, 'large view open', s);
const lc = s.cur;
await key('Meta+Digit4', 400); s = await st();
ok(s.view === 'export' && !s.large, '⌘4 goes to Export', s);
await key('Meta+Digit2', 500); s = await st();
ok(s.view === 'cull' && s.large && s.cur === lc, 'back in Pick, the large view is still open on the same photo', s);
await key('Escape', 300);

// Edit: Esc with nothing open goes back to where Edit was opened from
await key('Meta+Digit3', 1500); s = await st();
ok(s.view === 'edit', '⌘3 goes to Edit', s);
for (let i = 0; i < 4 && (await st()).view === 'edit'; i++) await key('Escape', 400);
s = await st();
ok(s.view === 'cull', 'Esc in Edit backs out to Pick once nothing is open', s);

// select-in: S orders untouched rows sharpest first and S again is time order; D finishes a row, ⌘Z or ⇧D opens it;
// [ and ] set the target; ⇧T shows the keepers alone to trim, ⇧T or Esc goes back. Each move is a 120 ms transform / opacity snap.
const sel = () => L(() => { const l = __l(), s = l.state, Lo = l.layout(); return { cur: s.cur, done: Object.keys(s.done || {}).length, ord: Object.keys(s.ord || {}).length, aim: l.aimN(), pass: s.pass || 1, trim: !!s.trim, kept: l.kept().length, marks: JSON.stringify(Object.entries(s.marks).sort()), cells: Lo.cells.map(c => c.id).join(','), rows: Lo.rows.map(r => r.cells.map(c => c.id).join(',')), touched: Lo.rows.map(r => r.r.ids.some(id => s.marks[id])), bars: Lo.rows.filter(r => r.bar).length, undo: s.undo.length, flips: l._flipN || 0, last: l._flipLast || null }; });
const anims = () => L(() => document.getAnimations().filter(a => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('[data-screen-label="1 Cull"]') && a.effect.target.matches('[data-tile],[data-lumina="row"]')).map(a => ({ props: [...new Set(a.effect.getKeyframes().flatMap(k => Object.keys(k)).filter(k => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)))], ms: a.effect.getTiming().duration })));
// small tiles with the scene rows (time breaks by hand: below home they would otherwise widen with the zoom, grid-zoom.mjs)
await L(() => { const l = __l(); l.tdAutoSet(false); l.setState({ pass: 1, trim: false, open: null, large: false, done: {}, ord: {}, aim: 0, tsz: 2, cur: l.data.order[0] }); }); await wait(400);
const a0 = await sel();
// S steps the row under the cursor: as shot → sharpest first → least clipped first → as shot; ⇧S steps back; ⌥S does it to every row
const rowOf = () => L(() => { const l = __l(), Lo = l.layout(), c = l.curCell(); return { ids: Lo.rows[c.ri].cells.map(x => x.id).join(','), by: Lo.rows[c.ri].by || null, focus: Lo.rows[c.ri].cells.map(x => l.data.byId[x.id].focus), clip: Lo.rows[c.ri].cells.map(x => l.clipOf(l.data.byId[x.id])), chips: [...document.querySelectorAll('[data-lumina="tile-chips"]')].map(n => n.textContent), bars: document.querySelectorAll('[data-lumina="tile-measure"]').length }; });
await L(() => { const l = __l(), Lo = l.layout(), s = l.state; const row = Lo.rows.filter(r => r.cells.length >= 3 && !r.r.ids.some(id => s.marks[id])).sort((x, y) => y.cells.filter(c => c.t === 'single').length - x.cells.filter(c => c.t === 'single').length)[0]; l.setState({ cur: row.cells[0].id, open: null }); }); await wait(300);
const r0 = await rowOf(), c0 = (await sel()).cur;
ok(r0.by === null && r0.bars === 0 && r0.chips.length === 0, 'as shot, the cursor\'s row carries no words and no strip: the rail beside it holds the row\'s one bar (2026-12-02)', r0);
await page.keyboard.press('KeyS'); const sAn = await anims(); await wait(250); let r1 = await rowOf(); s = await sel();
ok(r1.by === 'sharp' && r1.ids.split(',').sort().join() === r0.ids.split(',').sort().join() && r1.focus.every((v, i) => !i || v <= r1.focus[i - 1]), 'S: the row sharpest first, same photos', r1.focus);
ok(s.ord === 1 && s.marks === a0.marks && s.cur === c0 && s.undo === a0.undo, 'only that row, nothing decided, cursor on its photo', s.ord);
ok(r1.chips.length === 0 && r1.bars === 0, 'no number on the tiles outside Debug (owner 2026-12-03: per-tile numbers are Debug only, on hover)', r1.chips);
ok(sAn.length > 0 && sAn.every(a => a.ms <= 350 && a.props.every(p => p === 'transform' || p === 'opacity')), 'the reorder slides on the spring (lumina-motion.js): settled within 350 ms, transform and opacity only', sAn.slice(0, 3));
// clipped is the large view's measure when the read has it (hi: any channel), else the old one
const hiSet = await L(() => { const l = __l(), Lo = l.layout(), c = l.curCell(), ids = Lo.rows[c.ri].r.ids; ids.forEach((id, k) => { l.data.byId[id].hi = (ids.length - k) * 3.5; }); return ids.length; });
await key('KeyS', 250); r1 = await rowOf();
ok(r1.clip[0] === 3.5 && r1.clip[r1.clip.length - 1] >= 3.5, 'least clipped first reads the any-channel measure', [r1.clip, hiSet]);
ok(r1.by === 'clip' && r1.clip.every((v, i) => !i || v >= r1.clip[i - 1]) && r1.chips.length === 0, 'S again: least clipped first, no number on the tiles outside Debug', [r1.clip, r1.chips]);
await key('Shift+KeyS', 250); r1 = await rowOf();
ok(r1.by === 'sharp', '⇧S steps back to sharpest first', r1.by);
await key('KeyS', 250); await page.keyboard.press('KeyS'); const sAn2 = await anims(); await wait(250); r1 = await rowOf(); s = await sel();
ok(r1.by === null && r1.ids === r0.ids && s.cells === a0.cells && s.ord === 0, 'S a third time: as shot, exactly as it was', r1.by);
await L(() => { const l = __l(); Object.values(l.data.byId).forEach(f => { delete f.hi; }); });
ok(sAn2.length > 0 && sAn2.every(a => a.ms <= 350), 'and the way back on the same spring', sAn2.length);
ok(!/nothing sharp|\bsoft\b|\bblown\b/.test(await L(() => document.querySelector('[data-screen-label="1 Cull"]').innerText)), 'no verdict words in the grid');
await key('Alt+KeyS', 250); s = await sel();
ok(s.ord > 1 && s.marks === a0.marks, '⌥S: every row sharpest first', s.ord);
ok(a0.touched.some(Boolean) && a0.touched.every((t, i) => !t || s.rows[i] === a0.rows[i]), 'rows with a decision in them stay as shot', a0.touched);
await key('Alt+Shift+KeyS', 250); s = await sel();
ok(s.ord === 0 && s.cells === a0.cells, '⌥⇧S: every row back as shot', s.ord);
await L(() => { const l = __l(), Lo = l.layout(), s = l.state; const row = Lo.rows.find(r => r.cells.length >= 2 && r.r.ids.some(id => s.marks[id])); l.setState({ cur: row.cells[0].id }); }); await wait(200);
await key('KeyS', 250); s = await sel();
ok(s.ord === 0 && s.cells === a0.cells, 'S on a row with a decision in it changes nothing', s.ord);
await L(() => { const l = __l(); l.setState({ cur: l.data.order[0] }); }); await wait(200);

// D on a row with a keeper and on one with none; one ⌘Z each; ⇧D opens the last one
for (const withKeep of [true, false]) {
  const name = withKeep ? 'a row with a keeper' : 'a row with no keeper';
  const found = await L(w => { const l = __l(), s = l.state, Lo = l.layout(); const row = Lo.rows.find(r => r.cells.length && r.r.ids.some(id => s.marks[id] === 'keep') === w && Lo.rows.some(x => x !== r && x.cells.length)); if (!row) return false; l.setState({ cur: row.cells[0].id, open: null }); return true; }, withKeep); await wait(250);
  if (!found) { ok(false, 'found ' + name); continue; }
  const b0 = await sel();
  await page.keyboard.press('KeyD'); const dAn = await anims(); await wait(250); s = await sel();
  ok(s.done === b0.done + 1 && s.bars === b0.bars + 1 && s.marks === b0.marks && s.undo === b0.undo + 1, 'D finishes ' + name + ': it folds, nothing in it is decided, one undo step', s);
  ok(s.cur !== b0.cur && s.cells.split(',').includes(s.cur), 'and the cursor is on the next row', [s.cur, b0.cur]);
  ok(dAn.length > 0 && dAn.every(a => a.ms <= 350 && a.props.every(p => p === 'transform' || p === 'opacity')), 'the fold slides on the spring, transform and opacity only', dAn.slice(0, 3));
  await key('Meta+KeyZ', 250); s = await sel();
  ok(s.done === b0.done && s.cells === b0.cells && s.cur === b0.cur && s.marks === b0.marks, '⌘Z opens the row again, cursor back where it was', [s.done, s.cur, b0.cur]);
  await key('Meta+Shift+KeyZ', 250); s = await sel();
  ok(s.done === b0.done + 1, '⇧⌘Z finishes it again', s.done);
  await key('Shift+KeyD', 250); s = await sel();
  ok(s.done === b0.done && s.cells === b0.cells && s.marks === b0.marks, '⇧D opens the finished row', [s.done, s.cells === b0.cells]);
}
ok(await L(() => document.querySelectorAll('[data-lumina-flip]').length) === 0, 'the fold leaves no copies behind');

// keys pressed while a snap is still playing apply in order
const q0 = await sel();
for (const k of ['KeyD', 'KeyS', 'Shift+KeyS', 'KeyD', 'Meta+KeyZ', 'Meta+KeyZ']) await page.keyboard.press(k);
await wait(400); s = await sel();
ok(s.done === q0.done && s.ord === 0 && s.cells === q0.cells && s.marks === q0.marks, 'D S ⇧S D ⌘Z ⌘Z with no pause ends where it began', [s.done, s.ord, s.cells === q0.cells]);

// ⏎ ⌫ and ⇧⏎ ⇧⌫ are inverse pairs; R carries on in the direction the cursor last moved; Q brings a removed photo back
{ await L(() => { const l = __l(), Lo = l.layout(), s = l.state; const row = Lo.rows.filter(r => r.cells.length >= 4 && r.cells.every(c => c.t === 'single') && !r.r.ids.some(id => s.marks[id]))[0] || Lo.rows.filter(r => r.cells.filter(c => c.t === 'single').length >= 4)[0]; const C = row.cells.filter(c => c.t === 'single'); window.__run = C.slice(0, 4).map(c => c.id); l.setState({ cur: window.__run[0], open: null }); }); await wait(250);
  /* facing right: the scroll that brought the run into view may have run upward, and the cursor faces the way the grid last moved: let that scroll end first */ { const el = () => L(() => __l().scrollRef.current.scrollTop); let a = await el(); for (let i = 0; i < 30; i++) { await wait(60); const b = await el(); if (b === a) break; a = b; } } await L(() => { __l()._dir = 1; });
  const run = await L(() => window.__run), at = async () => (await sel()).cur, kept = id => L(i => __l().state.marks[i] === 'keep', id);
  const adjacent = await L(() => { const C = __l().layout().cells, i = C.findIndex(c => c.id === window.__run[0]); return window.__run.every((id, k) => C[i + k] && C[i + k].id === id); });
  if (!adjacent) ok(false, 'found four singles side by side', run); else {
    const m0 = (await sel()).marks;
    /* Sort's ⏎ and ⌫ (owner 2026-12-15): ⏎ on, ⌫ back, neither keeps; ⇧⏎ keeps then goes on, ⇧⌫ takes out of keeps then goes back */
    await key('Enter'); ok(!(await kept(run[0])) && await at() === run[1], '⏎ goes on to the next photo, nothing kept', await at());
    await key('Backspace'); ok(!(await kept(run[0])) && await at() === run[0], '⌫ is its inverse: back, nothing kept', await at());
    await key('Shift+Enter'); ok(await kept(run[0]) && await at() === run[1], '⇧⏎ keeps and goes on', await at());
    await key('Shift+Enter'); ok(await kept(run[1]) && await at() === run[2], '⇧⏎ again: the second kept, on to the third', await at());
    await key('Backspace'); ok(await at() === run[1] && await kept(run[1]), '⌫ back to the second: still kept', await at());
    await page.keyboard.press('Shift+Backspace'); const ring = await L(() => [...document.querySelectorAll('[data-lumina-ring] > div')].map(n => n.getAnimations().map(x => [x.effect.getTiming().duration, Object.keys(x.effect.getKeyframes()[0]).includes('opacity')])).flat()); await wait(250);
    ok(ring.length === 1 && ring[0][0] === 120 && ring[0][1], 'un-keep plays the kept ring out over 120 ms, as it came in', ring);
    ok(await L(() => document.querySelectorAll('[data-lumina-ring]').length) === 0, 'and leaves nothing behind');
    ok(!(await kept(run[1])) && await kept(run[0]) && await at() === run[0], '⇧⌫ takes the second out of keeps and goes back: the inverse of its ⇧⏎', await at());
    // R still carries on in the direction the cursor last moved: ← turns it round, → turns it forward; Q brings a removed photo back
    await key('ArrowRight'); await key('Shift+Enter'); await key('ArrowLeft'); ok(await kept(run[1]) && await at() === run[1], '→ ⇧⏎ ←: the second kept again, the cursor on it facing left', await at());
    await page.keyboard.press('KeyR'); await wait(250); ok(!(await kept(run[1])) && await at() === run[0], 'R un-keeps going left the same way', await at());
    await key('KeyQ'); ok(await kept(run[1]) && await at() === run[1], 'Q brings it back, cursor on it', await at());
    await key('ArrowRight'); await key('KeyR'); ok(!(await kept(run[2])) && await at() === run[3], '→ turns it forward: R marks the third not kept and moves right', await at());
    for (let i = 0; i < 12 && (await sel()).marks !== m0; i++) await key('Meta+KeyZ', 150);
    ok((await sel()).marks === m0, '⌘Z walks every one of those back'); }
  await L(() => { const l = __l(); l._dir = 1; l.setState({ cur: l.data.order[0] }); }); await wait(200); }

// the target, and the trim view
await key('BracketRight'); s = await sel(); ok(s.aim === 21, '] raises the target', s.aim);
await key('BracketLeft'); s = await sel(); ok(s.aim === 20, '[ lowers it back', s.aim);
await L(() => __l().setState({ aim: 2 })); await wait(150);
const t0 = await sel();
ok(t0.kept > 2, 'more kept than the target', t0.kept);
const lead = await L(() => document.body.innerText.split('\n').filter(x => /\d+ \/ \d+/.test(x)).join(' | '));
ok(new RegExp('\\b' + t0.kept + ' / 2\\b').test(lead), 'kept / target is on screen', lead);
await key('Shift+KeyT', 300); s = await sel();
ok(s.pass === 2 && s.trim && s.cells.split(',').length === t0.kept && s.marks === t0.marks, '⇧T shows the keepers alone', s);
const t1 = s;
await page.keyboard.press('KeyR'); const rAn = await anims(); await wait(250); s = await sel();
ok(s.kept === t0.kept - 1 && s.cells.split(',').length === t0.kept - 1, 'R drops one', s.kept);
ok(rAn.every(a => a.ms <= 350 && a.props.every(p => p === 'transform' || p === 'opacity')), 'the others close up on the spring, transform and opacity only', rAn.slice(0, 3));
await key('Meta+KeyZ', 250); s = await sel();
ok(s.kept === t0.kept && s.cells === t1.cells && s.trim, '⌘Z brings it back in place', [s.kept, s.cells, t1.cells]);
await key('Shift+KeyT', 300); s = await sel();
ok(s.pass === 1 && !s.trim && s.cells === t0.cells && s.cur === t0.cur && s.marks === t0.marks, '⇧T again: all photos, cursor back where it was', [s.pass, s.cur, t0.cur]);
await key('Shift+KeyT', 300); await key('Escape', 300); s = await sel();
ok(s.pass === 1 && !s.trim && s.cells === t0.cells, 'Esc leaves the trim view too', s.pass);

// frames while finishing and reopening rows (reported, not gated: headless Chromium, the sample shoot)
const fr = await page.evaluate(async () => { const gaps = []; let last = performance.now(), on = true; const tick = t => { gaps.push(t - last); last = t; if (on) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  const press = (code, o = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key: o.key || code.replace('Key', '').toLowerCase(), code, bubbles: true, cancelable: true, ...o }));
  for (let i = 0; i < 12; i++) { press('KeyD'); await new Promise(r => setTimeout(r, 70)); press('KeyZ', { key: 'z', metaKey: true }); await new Promise(r => setTimeout(r, 70)); }
  for (let i = 0; i < 6; i++) { press('KeyS'); await new Promise(r => setTimeout(r, 70)); }
  await new Promise(r => setTimeout(r, 200)); on = false; const g = gaps.slice(2).sort((a, b) => a - b); return { frames: g.length, median: +g[g.length >> 1].toFixed(1), p95: +g[Math.floor(g.length * 0.95)].toFixed(1), max: +g[g.length - 1].toFixed(1), over25: g.filter(x => x > 25).length, over34: g.filter(x => x > 34).length }; });
console.log('note frames during 12 × (D, ⌘Z) + 6 × S at 70 ms: ' + JSON.stringify(fr));
s = await sel();
ok(s.done === 0 && s.ord === 0 && s.marks === t0.marks, 'after the storm: no row finished, time order, decisions untouched', [s.done, s.ord]);
await L(() => __l().setState({ aim: 0, done: {}, ord: {}, tsz: 5 })); await wait(200);

// the resting size follows the shoot: with short rows the tiles grow until a line holds the typical row, never fewer than three; 0 returns to it
{ const home = p => L(p => { const l = __l(); l._p75 = p; const n = l.tszHome(), Lo = (l.setState({ tsz: n }), null); return n; }, p);
  const base = await home(0); await wait(200); const perBase = await L(() => __l().layout().per);
  const h4 = await home(4); await wait(200); const per4 = await L(() => __l().layout().per);
  ok(perBase > 4 && h4 > base && per4 === 4, 'typical row of 4: tiles grow until a line holds 4', [base, perBase, h4, per4]);
  const h1 = await home(1); await wait(200); ok(await L(() => __l().layout().per) === 3, 'typical row of 1 or 2: never fewer than 3 to a line', h1);
  ok(await home(40) === base, 'long rows: the window\'s own size', base);
  await home(4); await wait(200); await key('Equal', 250); await key('Equal', 250); ok((await st()).tsz > h4, '= still zooms in from it');
  await key('Digit0', 300); ok((await st()).tsz === h4, '0 returns to the shoot\'s resting size', (await st()).tsz);
  await L(() => { const l = __l(); l._p75 = 0; l.setState({ tsz: l.tszHome() }); }); await wait(300); ok((await st()).tsz === base, 'and without a read it is as before', base); }

// an upright photo's tile has the photo's own width: no bars, nothing past the right edge, no two tiles overlapping
{ const flip = on => L(on => { const l = __l(), B = l.data.byId, Lo = l.layout(); const ids = Lo.rows.filter(r => r.cells.length >= 4)[0].cells.filter(c => c.t === 'single').slice(1, 4).map(c => c.id); window.__up = window.__up || ids; window.__up.forEach(id => { B[id].portrait = on; }); l._lk = null; l.forceUpdate(); return window.__up; }, on);
  const widths = () => L(() => [...__l().scrollRef.current.querySelectorAll('[data-tile]')].map(n => n.dataset.tile + ':' + Math.round(n.firstElementChild.getBoundingClientRect().width)).join(','));
  await L(() => __l().setState({ cur: __l().data.order[0], open: null })); await wait(300); const w0 = await widths(); const up = await flip(true); await wait(400);
  const g = await L(up => { const l = __l(), Lo = l.layout(), el = l.scrollRef.current, er = el.getBoundingClientRect(), T = [...el.querySelectorAll('[data-tile]')].map(n => ({ id: n.dataset.tile, r: n.firstElementChild.getBoundingClientRect() })).filter(t => t.r.bottom > er.top && t.r.top < er.bottom);
    const lap = []; T.forEach((a, i) => T.slice(i + 1).forEach(b => { if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) lap.push([a.id, b.id]); }));
    return { TW: Lo.TW, TH: Lo.TH, up: T.filter(t => up.includes(t.id)).map(t => [Math.round(t.r.width), Math.round(t.r.height)]), other: T.filter(t => !up.includes(t.id)).slice(0, 3).map(t => [Math.round(t.r.width), Math.round(t.r.height)]), past: T.filter(t => t.r.right > er.left + el.clientWidth + 1).length, lap: lap.length, dotted: [...el.querySelectorAll('[data-tile]')].filter(n => up.includes(n.dataset.tile) && [...n.querySelectorAll('div')].some(d => /dotted/.test(d.style.border))).length }; }, up);
  /* justified rows (2026-12-03): every tile keeps its photo's shape at its line's height; a line's height is the zoom's within a few % */
  ok(g.up.length >= 2 && g.up.every(([w, h]) => Math.abs(w / h - 2 / 3) < 0.03 && Math.abs(h - g.TH) / g.TH < 0.15) && g.other.every(([w, h]) => Math.abs(w / h - 1.5) < 0.05), 'upright tiles are 2:3 at their line\'s height, the others 3:2', g);
  ok(g.past === 0 && g.lap === 0 && g.dotted === 0, 'none runs past the right edge, none overlaps, no guide box left on them', g);
  await flip(false); await wait(300); ok(await widths() === w0, 'turned back, every tile is where and as wide as it was'); }

// nothing resizes by itself: when a read ends the tiles stay the size they are, and 0 / Reset zoom is what goes to the shoot's size
{ const snap = () => L(() => { const l = __l(), Lo = l.layout(), n = document.querySelector('[data-tile]').firstElementChild.getBoundingClientRect(); return { tsz: l.state.tsz, TW: Lo.TW, per: Lo.per, w: Math.round(n.width), home: l.tszHome(), reset: !!document.querySelector('[data-lumina="zoom-reset"]') }; });
  await L(() => { const l = __l(); l._p75 = 0; l.setState({ tsz: l.tszHome(), realLoad: { done: 1, total: 2, t0: Date.now() } }); }); await wait(300);
  const during = await snap();
  await L(() => { const l = __l(); l.shootP75 = () => 3; l.setState({ realLoad: null }); }); await wait(500);
  const after = await snap();
  ok(after.tsz === during.tsz && after.w === during.w && after.per === during.per, 'a read ends: the tiles keep their size', [during, after]);
  ok(after.home !== after.tsz && after.reset, 'the shoot\'s size is offered by Reset zoom', after);
  await key('Digit0', 400); const went = await snap();
  ok(went.tsz === went.home && went.per === 3 && !went.reset, '0 goes to it', went);
  await L(() => { const l = __l(); delete l.shootP75; l._p75 = 0; l.setState({ tsz: l.tszHome() }); }); await wait(300); }

// the large view shows the whole photo whichever way the camera was held: the stored size is landscape, the photo upright
{ const box = async (portrait, pw, ph) => { await L(([po, w, h]) => { const l = __l(), f = l.data.byId[l.data.order[0]]; f.portrait = po; f.pw = w; f.ph = h; l.setState({ cur: l.cellIdOf(f.id), open: null, large: true, zl: 1, zx: 0, zy: 0 }); }, [portrait, pw, ph]); await wait(400);
    return L(() => { const st = document.querySelector('[data-lumina="large-stage"]'), d = st && [...st.querySelectorAll('div')].find(x => /url/.test(x.style.backgroundImage) && x.style.backgroundSize === 'contain' && x.style.boxShadow), r = d.getBoundingClientRect(), sr = st.getBoundingClientRect(), b = __l().pickBox(); return { w: r.width, h: r.height, inside: r.top >= sr.top - 1 && r.bottom <= sr.bottom + 1 && r.left >= sr.left - 1 && r.right <= sr.right + 1, bw: b.bw, bh: b.bh }; }); };
  const keep = await L(() => { const f = __l().data.byId[__l().data.order[0]]; return [!!f.portrait, f.pw, f.ph]; });
  for (const [name, po, w, h, want] of [['upright, stored landscape (orientation 6 / 8)', true, 6000, 4000, 2 / 3], ['upright, stored upright', true, 4000, 6000, 2 / 3], ['landscape', false, 6000, 4000, 1.5], ['upright, size unknown', true, null, null, 2 / 3], ['4:3 upright', true, 4000, 3000, 0.75]]) {
    const b = await box(po, w, h);
    ok(Math.abs(b.w / b.h - want) < 0.02 && b.inside && Math.abs(b.bw / b.bh - want) < 0.02, 'large view, ' + name + ': the whole photo, in its own shape, inside the stage', b); }
  // no view before Edit cuts into a photo: the filmstrip, the picks tray, the grid tile and the large picture all show it whole
  await box(true, 6000, 4000);
  const cut = await L(() => { const l = __l(), B = l.data.byId, bad = [], st = document.querySelector('[data-lumina="large-stage"]');
    const F = [...document.querySelectorAll('[data-lumina="large-frame"]')]; F.forEach(n => { const r = n.getBoundingClientRect(), f = B[n.dataset.id], cs = getComputedStyle(n.firstElementChild); if (cs.backgroundSize !== 'contain' || Math.abs(r.width / r.height - l.arOf(f)) > 0.04) bad.push(['strip', n.dataset.id, cs.backgroundSize, +(r.width / r.height).toFixed(2), +l.arOf(f).toFixed(2)]); });
    [...st.querySelectorAll('img')].forEach(im => { if (getComputedStyle(im).objectFit !== 'contain') bad.push(['large img', getComputedStyle(im).objectFit]); });
    [...st.querySelectorAll('div')].filter(d => d.style.backgroundImage && d.style.backgroundImage !== 'none' && /url/.test(d.style.backgroundImage)).forEach(d => { if (d.style.backgroundSize !== 'contain') bad.push(['large box', d.style.backgroundSize]); });
    return { bad, strip: F.length, heights: [...new Set(F.map(n => Math.round(n.getBoundingClientRect().height)))], upright: F.filter(n => n.getBoundingClientRect().height > n.getBoundingClientRect().width).length }; });
  ok(cut.strip > 1 && !cut.bad.length && cut.heights.length === 1 && cut.upright >= 1, 'large view: every filmstrip tile has its photo\'s own shape at one height, nothing cut', cut);
  await L(([po, w, h]) => { const l = __l(), f = l.data.byId[l.data.order[0]]; f.portrait = po; f.pw = w; f.ph = h; l.setState({ large: false, zoom: false }); }, keep); await wait(300);
  const cut2 = await L(() => { const bad = []; document.querySelectorAll('[data-screen-label="1 Cull"] [data-tile] img, [data-lumina="keepers-tray"] img').forEach(im => { if (getComputedStyle(im).objectFit !== 'contain') bad.push(im.closest('[data-tile]') ? 'tile' : 'tray'); }); return { bad, tiles: document.querySelectorAll('[data-screen-label="1 Cull"] [data-tile] img').length, tray: document.querySelectorAll('[data-lumina="keepers-tray"] img').length }; });
  ok(cut2.tiles > 0 && !cut2.bad.length, 'grid tiles and the picks tray fit the whole photo', cut2); }

// taken out
await L(() => { const l = __l(); l.setState({ cur: l.data.order[0] }); }); await key('Shift+Enter', 300);
// the kept count is shown once: in the picks tray while it shows, in the footer when it doesn't (2026-11-30)
const foot = await L(() => ['[data-lumina="tray-count"]', '[data-lumina="bar-lead"]', '[data-lumina="live"]'].map(q => (document.querySelector(q) || {}).textContent || '').filter(Boolean).join(' | '));
ok(/\d/.test(foot) && !/automatic|picks only/.test(foot), 'the kept count (tray or footer) has no "0 automatic" or "⇧P picks only"', foot);
await L(() => __l().setState({ prefsOn: true })); await wait(300);
const prefs = await L(() => (document.querySelector('[data-lumina="settings"]') || document.body).textContent);
ok(!/Tile size/.test(prefs), 'Settings has no tile size', prefs.slice(0, 200));
await L(() => __l().setState({ prefsOn: false, glance: true })); await wait(300);
const sheet = await L(() => document.body.textContent);
ok(!/LinkedIn|@aniketh745/.test(sheet) && !/Caps Lock/.test(sheet), 'the ? sheet has no social links and no Caps Lock line');
await L(() => __l().setState({ glance: false }));
await page.keyboard.down('CapsLock'); await page.keyboard.up('CapsLock');
ok(await L(() => __l().adv()), 'Caps Lock does not stop auto-advance');


// ——— Selecting (Finder's grammar), in the grid and in the picks tray: every move has its inverse.
//   drag = a dotted box that selects what it touches (growing adds, shrinking releases); ⏎ keeps the selection, R un-keeps it,
//   one ⌘Z each; ⌘A selects the row and keeps nothing; ⇧-click a range, ⌘-click one; Esc clears; a header click folds the row;
//   the tray mirrors it: select picks, R takes them out, ⌘Z brings them back; ⌥-drag moves between the two.
const SHOTS = process.env.LUMINA_SHOTS || '';
await L(() => { const l = __l(); l.setView('cull'); l.setState({ marks: {}, flags: {}, done: {}, undo: [], redo: [], sel: {}, tsel: {}, selIn: null, pass: 1, passN: 1, depth: {}, trim: false, undec: false, trayHide: false, large: false, zoom: false, open: null, shown: null, tour: null, glance: false, prefsOn: false, armed: null }); l.zoomReset(); }); await wait(500);
await L(() => { window.__ds = 0; window.addEventListener('dragstart', () => { window.__ds++; }, true); });
const pick = () => L(() => { const l = __l(), s = l.state; return { sel: Object.keys(s.sel || {}).sort(), tsel: Object.keys(s.tsel || {}).sort(), kept: l.kept().slice().sort(), undo: s.undo.length, cur: s.cur, done: Object.keys(s.done || {}), box: !!s.box, lead: (document.querySelector('[data-lumina="bar-lead"]') || {}).textContent || '', ds: window.__ds }; });
// three single photos side by side in one line, on screen
const trio = await L(() => { const l = __l(), C = l.layout().cells; for (let i = 0; i + 2 < C.length; i++) { const a = C[i], b = C[i + 1], c = C[i + 2]; if ([a, b, c].every(x => x.t === 'single' && x.ri === a.ri && x.ln === a.ln) && a.ri > 0) return [a.id, b.id, c.id]; } return null; });
ok(!!trio, 'the sample shoot has three single photos side by side', trio);
await L(id => { const l = __l(); l.setState({ cur: id, sel: {} }, () => l.follow(true)); }, trio[0]); await wait(500);
const mid = id => L(id => { const n = document.querySelector('[data-screen-label="1 Cull"] [data-tile="' + id + '"]'), r = n.firstElementChild.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, id);
const [pa, pb, pc] = [await mid(trio[0]), await mid(trio[1]), await mid(trio[2])];
const cur0 = (await pick()).cur;
await page.mouse.move(pa.x, pa.y); await page.mouse.down(); await page.mouse.move(pb.x, pb.y, { steps: 6 }); await page.mouse.move(pc.x, pc.y, { steps: 6 }); await wait(120);
s = await pick();
const boxCss = await L(() => { const b = document.querySelector('[data-lumina="select-box"]'); return b ? getComputedStyle(b).borderTopStyle + ' ' + Math.round(b.getBoundingClientRect().width) : 'none'; });
ok(JSON.stringify(s.sel) === JSON.stringify(trio.slice().sort()) && s.box && /^dotted /.test(boxCss), 'a drag that starts on a photo draws a dotted box and selects the three photos it touches, live', { s, boxCss });
ok(/^3 selected/.test(s.lead), 'the key bar says "3 selected" while the box is drawn', s.lead);
if (SHOTS) await page.screenshot({ path: SHOTS + '/pick-drag-select.png' });
await page.mouse.move(pb.x, pb.y, { steps: 6 }); await wait(120); s = await pick();
const boxCss2 = await L(() => { const b = document.querySelector('[data-lumina="select-box"]'); return b ? Math.round(b.getBoundingClientRect().width) : 0; });
ok(JSON.stringify(s.sel) === JSON.stringify([trio[0], trio[1]].sort()) && boxCss2 < +boxCss.split(' ')[1], 'shrinking the box releases the photo it no longer touches', { s, boxCss, boxCss2 });
await page.mouse.move(pc.x, pc.y, { steps: 6 }); await page.mouse.up(); await wait(200); s = await pick();
ok(JSON.stringify(s.sel) === JSON.stringify(trio.slice().sort()) && !s.box && s.ds === 0 && s.cur === cur0 && !s.kept.length, 'on release the three stay selected: no system drag started, the cursor did not move, nothing was kept', s);
const u0 = s.undo;
await key('Shift+Enter', 250); s = await pick();
ok(JSON.stringify(s.kept) === JSON.stringify(trio.slice().sort()) && s.undo === u0 + 1 && s.sel.length === 3 && s.cur === cur0, '⇧⏎ keeps exactly the selected photos as one step; the selection and the cursor stay', s);
if (SHOTS) await page.screenshot({ path: SHOTS + '/pick-selection-kept.png' });
await key('KeyR', 250); s = await pick();
ok(!s.kept.length && s.undo === u0 + 2 && s.sel.length === 3, 'R un-keeps the same three as one step', s);
await key('Shift+Enter', 250); await key('Meta+KeyZ', 250); s = await pick();
ok(!s.kept.length, 'one ⌘Z un-keeps the three ⇧⏎ kept', s);
// ⌘A: the row, then every photo shown; it keeps nothing; Esc clears
await L(id => __l().setState({ cur: id, sel: {} }), trio[0]); await wait(150);
const rowIds = await L(() => { const l = __l(), c = l.curCell(); return { row: l.rowCells(c.ri).map(x => x.id).sort(), all: l.layout().cells.length }; });
await key('Meta+KeyA', 200); s = await pick();
ok(JSON.stringify(s.sel) === JSON.stringify(rowIds.row) && !s.kept.length, '⌘A selects the cursor\'s row and keeps nothing', { n: s.sel.length, row: rowIds.row.length, kept: s.kept.length });
await key('Meta+KeyA', 200); s = await pick();
ok(s.sel.length === rowIds.all && !s.kept.length, '⌘A again selects every photo shown', { n: s.sel.length, all: rowIds.all });
await key('Escape', 200); s = await pick();
ok(!s.sel.length && s.cur === trio[0], 'Esc clears the selection and nothing else', s);
// ⇧-click a range, ⌘-click one out and in again
await page.mouse.click(pa.x, pa.y); await wait(150);
await page.keyboard.down('Shift'); await page.mouse.click(pc.x, pc.y); await page.keyboard.up('Shift'); await wait(150); s = await pick();
ok(JSON.stringify(s.sel) === JSON.stringify(trio.slice().sort()) && s.cur === trio[2], '⇧-click selects from the photo clicked before to this one', s);
await page.keyboard.down('Meta'); await page.mouse.click(pb.x, pb.y); await wait(120); s = await pick(); const less = s.sel.slice();
await page.mouse.click(pb.x, pb.y); await page.keyboard.up('Meta'); await wait(120); s = await pick();
ok(JSON.stringify(less) === JSON.stringify([trio[0], trio[2]].sort()) && s.sel.length === 3, '⌘-click takes one photo out of the selection, ⌘-click again puts it back', { less, s });
await page.mouse.click(pa.x, pa.y); await wait(150); s = await pick();
ok(!s.sel.length && s.cur === trio[0], 'a plain click goes back to one photo: the cursor, no selection', s);
// a row's header folds it; ⌘Z, or a click on the folded line, opens it
const head = () => L(id => { const l = __l(), c = l.layout().cells[l.layout().at[id]], r = l.data.R[c.ri], n = document.querySelector('[data-row="' + r.id + '"] [data-head]'), q = n.getBoundingClientRect(); return { x: q.left + 60, y: q.top + q.height / 2, key: r.ids[0], rid: r.id }; }, trio[0]);
let hd = await head(); const u1 = (await pick()).undo;
await page.mouse.click(hd.x, hd.y); await wait(500); s = await pick();
ok(s.done.includes(hd.key) && s.undo === u1 + 1, 'a click on a row\'s header folds the row, one step', s);
await key('Meta+KeyZ', 400); s = await pick();
ok(!s.done.length, '⌘Z opens the folded row again', s);
hd = await head(); await page.mouse.click(hd.x, hd.y); await wait(600);
const line = await L(rid => { const n = document.querySelector('[data-lumina="row"][data-id="' + rid + '"]'), q = n && n.getBoundingClientRect(); return q ? { x: q.left + 80, y: q.top + q.height / 2, h: Math.round(q.height) } : null; }, hd.rid);
ok(line && line.h <= 32, 'the folded row is one line', line);   /* 32: its small pictures (2026-12-15) */
await page.mouse.click(line.x, line.y); await wait(500); s = await pick();
ok(!s.done.length, 'a click on the folded line opens the row', s);
// ⌥-click: every other row folds; again on the only open row: all open; each is one ⌘Z
await L(id => { const l = __l(); l.setState({ cur: id }, () => l.follow(true)); }, trio[0]); await wait(400);
hd = await head(); const nRows = await L(() => __l().data.R.length);
await page.keyboard.down('Alt'); await page.mouse.click(hd.x, hd.y); await page.keyboard.up('Alt'); await wait(600); s = await pick();
ok(s.done.length === nRows - 1 && !s.done.includes(hd.key), '⌥-click on a header folds every other row', { done: s.done.length, nRows });
if (SHOTS) await page.screenshot({ path: SHOTS + '/pick-rows-folded.png' });
hd = await head(); await page.keyboard.down('Alt'); await page.mouse.click(hd.x, hd.y); await page.keyboard.up('Alt'); await wait(600); s = await pick();
ok(!s.done.length, '⌥-click on the only open row opens them all', s);
await key('Meta+KeyZ', 400); s = await pick(); const backFolded = s.done.length;
await key('Meta+KeyZ', 400); s = await pick();
ok(backFolded === nRows - 1 && !s.done.length, 'each ⌥-click is one ⌘Z', { backFolded, now: s.done.length });
// the tray mirrors the grid: ⇧⏎ from a grid selection puts photos in, R from a tray selection takes them out
await L(id => { const l = __l(); l.setState({ cur: id }, () => l.follow(true)); }, trio[0]); await wait(400);
const [qa, qc] = [await mid(trio[0]), await mid(trio[2])];
await page.mouse.move(qa.x, qa.y); await page.mouse.down(); await page.mouse.move(qc.x, qc.y, { steps: 8 }); await page.mouse.up(); await wait(200);
await key('Shift+Enter', 400); s = await pick();
const tray = () => L(() => [...document.querySelectorAll('[data-tray]')].map(n => { const r = n.getBoundingClientRect(); return { id: n.dataset.tray, x: r.left + r.width / 2, y: r.top + r.height / 2, sel: n.getAttribute('aria-selected') }; }));
let T = await tray();
ok(s.kept.length === 3 && T.length === 3, 'grid → tray: ⇧⏎ on the selection lands the three in the picks tray', { kept: s.kept.length, tray: T.length });
await page.mouse.click(T[0].x, T[0].y); await wait(200);
await page.keyboard.down('Meta'); await page.mouse.click(T[1].x, T[1].y); await page.keyboard.up('Meta'); await wait(1400); /* the toast from ⇧⏎ has gone */ s = await pick(); T = await tray();
ok(s.tsel.length === 2 && !s.sel.length && T.filter(t => t.sel === 'true').length === 2 && /^2 picks selected/.test(s.lead), 'tray: click one pick, ⌘-click another: two selected there, none in the grid', s);
if (SHOTS) await page.screenshot({ path: SHOTS + '/pick-tray-selection.png' });
const u2 = s.undo, gone = s.tsel.slice();
await key('Shift+Enter', 200); s = await pick();
ok(s.kept.length === 3 && s.undo === u2 && s.tsel.length === 2, 'tray: ⇧⏎ on selected picks changes nothing (they are kept already)', s);
await key('KeyR', 400); s = await pick();
ok(s.kept.length === 1 && s.undo === u2 + 1 && !s.tsel.length && gone.every(id => !s.kept.includes(id)) && s.sel.length === 2, 'tray → grid: R takes the two selected picks out as one step; they are now the grid\'s selection', s);
await key('Meta+KeyZ', 400); s = await pick();
ok(s.kept.length === 3, 'one ⌘Z brings the two back into the tray', s);
// and the pair the other way round: R from the tray, ⇧⏎ from the grid puts them back
T = await tray(); await page.mouse.click(T[0].x, T[0].y); await page.keyboard.down('Shift'); await page.mouse.click(T[2].x, T[2].y); await page.keyboard.up('Shift'); await wait(200); s = await pick();
ok(s.tsel.length === 3, 'tray: ⇧-click selects the range of picks', s);
await key('Escape', 200); s = await pick();
ok(!s.tsel.length && s.kept.length === 3, 'tray: Esc clears the selection, the picks stay', s);
T = await tray(); await page.mouse.move(T[0].x - 4, T[0].y); await page.mouse.down(); await page.mouse.move(T[1].x, T[1].y, { steps: 6 }); await wait(120);
const tbox = await L(() => { const b = document.querySelector('[data-lumina="select-box"]'); return b ? getComputedStyle(b).borderTopStyle : 'none'; });
await page.mouse.up(); await wait(200); s = await pick();
ok(tbox === 'dotted' && s.tsel.length === 2 && s.ds === 0, 'tray: a drag over the thumbnails draws the same dotted box and selects them', { tbox, s });
await key('Meta+KeyA', 200); s = await pick();
ok(s.tsel.length === 3 && !s.sel.length, 'tray: ⌘A selects every pick', s);
await key('Backspace', 400); s = await pick();
ok(!s.kept.length && s.sel.length === 3, 'tray: ⌫ takes the selected picks out, as R does', s);
await key('Shift+Enter', 400); s = await pick();
ok(s.kept.length === 3, 'grid: ⇧⏎ on what R took out of the tray keeps them again', s);
await key('Escape', 200);
// ⌥-drag moves a photo between the two: a pick out of the tray onto the grid un-keeps it, a photo onto the tray keeps it
T = await tray(); const out1 = T[0].id, gm = await mid(trio[1]); let u3 = (await pick()).undo;
await page.keyboard.down('Alt'); await page.mouse.move(T[0].x, T[0].y); await page.mouse.down(); await page.mouse.move(T[0].x + 6, T[0].y - 30, { steps: 4 }); await page.mouse.move(gm.x, gm.y - 200, { steps: 10 }); await page.mouse.up(); await page.keyboard.up('Alt'); await wait(500); s = await pick();
ok(s.kept.length === 2 && !s.kept.includes(out1) && s.undo === u3 + 1 && s.ds === 1, '⌥-drag a pick from the tray onto the grid un-keeps it, one step', s);
const gp = await mid(out1), strip = await L(() => { const r = document.querySelector('[data-lumina="keepers-tray"]').getBoundingClientRect(); return { x: r.left + r.width * 0.7, y: r.top + r.height / 2 }; });
await page.keyboard.down('Alt'); await page.mouse.move(gp.x, gp.y); await page.mouse.down(); await page.mouse.move(gp.x + 8, gp.y + 20, { steps: 4 }); await page.mouse.move(strip.x, strip.y, { steps: 10 }); await page.mouse.up(); await page.keyboard.up('Alt'); await wait(500); s = await pick();
ok(s.kept.length === 3 && s.kept.includes(out1) && s.undo === u3 + 2 && s.ds === 2, '⌥-drag the photo from the grid onto the tray keeps it again, one step', s);
await key('Meta+KeyZ', 300); await key('Meta+KeyZ', 300); s = await pick();
ok(s.kept.length === 3 && s.undo === u3, 'each ⌥-drag is one ⌘Z', s);

// ↓ finishes the row and ↑ takes it back: fold, cursor, seen and scroll as they were; ⇧↓ / ⇧↑ move and fold nothing
{
await key('Escape', 200);
await L(() => { const l = __l(); l.setState({ done: {}, sel: {}, tsel: {}, open: null, cur: l.data.order[0] }); l.scrollRef.current.scrollTop = 0; }); await wait(400);
const rs = () => L(() => { const l = __l(), s = l.state, c = l.curCell(), el = l.scrollRef.current; return { cur: s.cur, ri: c && c.ri, done: Object.keys(s.done || {}).sort().join(','), seen: Object.keys(s.seen || {}).sort().join(','), marks: JSON.stringify(s.marks), top: Math.round(el.scrollTop), undo: s.undo.length, bars: document.querySelectorAll('[data-lumina="row"]:not([data-row])').length }; });
const same = (a, b, k = ['cur', 'ri', 'done', 'seen', 'marks', 'top', 'bars']) => k.every(x => a[x] === b[x]);
for (let i = 0; i < 3; i++) await key('Shift+ArrowDown', 700);
const r0 = await rs();
ok(r0.ri === 3 && r0.done === '' && r0.top > 0, '⇧↓ ×3 moves three rows down, folds nothing, and the shoot scrolls under the cursor', r0);
await key('ArrowDown', 600); const r1 = await rs();
ok(r1.ri === r0.ri + 1 && r1.done.split(',').filter(Boolean).length === 1 && r1.bars === r0.bars + 1 && r1.undo === r0.undo + 1, '↓ marks the row done, folds it to its line and lands in the next row, one undo step', [r0, r1]);
await key('ArrowUp', 600); const r2 = await rs();
ok(same(r0, r2) && r2.undo === r1.undo + 1, '↑ is ↓\'s inverse: fold, cursor, seen marks and scroll are as before', [r0, r2]);
await key('ArrowDown', 600); const r3 = await rs();
await key('Meta+KeyZ', 600); const r4 = await rs();
ok(same(r1, r3) && same(r0, r4), '⌘Z after ↓ restores the cursor, the fold and the scroll', [r0, r4]);
await key('Shift+ArrowDown', 700); const r5 = await rs();
await key('Shift+ArrowUp', 700); const r6 = await rs();
ok(r5.ri === r0.ri + 1 && r5.done === r0.done && r5.bars === r0.bars && same(r0, r6, ['ri', 'done', 'marks', 'top', 'bars']), '⇧↓ then ⇧↑: a row down and back, nothing folded, the scroll where it was', [r0, r5, r6]);
// a row folded some other way (D) opens on its last photo with ↑
await key('KeyD', 600); const r7 = await rs(); await L(() => { __l()._downs = {}; });
await key('ArrowUp', 600); const r8 = await L(() => { const l = __l(), c = l.curCell(), rc = l.rowCells(c.ri); return { ri: c.ri, last: rc[rc.length - 1].id === c.id, done: Object.keys(l.state.done || {}).length }; });
ok(r7.ri === r0.ri + 1 && r8.ri === r0.ri && r8.last && r8.done === 0, '↑ onto a row folded some other way opens it and lands on its last photo', [r7, r8]);
if (SHOTS) await page.screenshot({ path: SHOTS + '/pick-rail.png' });
}

ok(!errors.length, 'no page errors', errors);
await ctx.close(); await browser.close();
console.log(fails.length ? fails.length + ' failed' : 'all ok');
process.exit(fails.length ? 1 : 0);
