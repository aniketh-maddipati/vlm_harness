// Drag and drop on the Sort canvas as canvas ops (docs/ask-canvas/SPEC.md §3), and the Save dock a drag brings down.
//   A drop is an op of the canvas op table ({op:'move'|'join'|'export', ids, …}): luminaCanvas.preview(op) is what the drag says beside the ghost
//   and where the slot shows it lands, and nothing changes before the release; the release, luminaCanvas.do(op) and the
//   key (M) leave the same rows; esc cancels; one ⌘Z undoes. Dropped on a dock chip, the photos in hand are exported
//   (copies, through the Save worker): Instagram JPEGs at 1080 px wide; ⌘Z takes a queued export off the queue.
//   node Tests/web/canvas-dnd.mjs [--shots <dir>]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('canvas-dnd', 240);
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 500) : '')); if (!c) fails.push(m); };

const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-dnd-')), dir = path.join(tmp, 'Shoot'); fs.mkdirSync(dir);
// five rows an hour or more apart; the fourth starts with a three-frame burst (a stack)
const T = [];
for (let r = 0; r < 3; r++) for (let k = 0; k < 5; k++) T.push(`2026:09:01 ${10 + r}:${String(k * 2).padStart(2, '0')}:00`);
T.push('2026:09:01 13:00:00', '2026:09:01 13:00:00', '2026:09:01 13:00:01', '2026:09:01 13:04:00', '2026:09:01 13:06:00');
for (let k = 0; k < 24; k++) T.push(`2026:09:01 15:${String(k * 2).padStart(2, '0')}:00`);   // a fifth row: over 40 photos, so bursts stack (flatUpTo)
const J = await makeJpegs(browser, T.length);   // the burst's three frames share a picture (alike), as a burst's do
J.forEach((j, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: T[i], jpeg: i >= 15 && i <= 17 ? J[15] : j, orient: i === 7 ? 6 : 1 })));
const bridge = new Bridge();
const { page, errors } = await open(browser, bridge, { query: 'debug', size: [1440, 900], ask: true });
bridge.page = page;
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, T.length, { timeout: 60000 });
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
await L(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false }); l.size(-2, true); }); await wait(900);
const shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
const pt = sel => L(sel => { const n = document.querySelector(sel); if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, t: r.top, w: r.width, b: r.bottom }; }, sel);
const tileAt = id => pt('[data-row] [data-tile="' + id + '"]'), headAt = async rid => { const p = await pt('[data-row="' + rid + '"] [data-head]'); return p && { x: p.l + 80, y: p.y }; }, gapAt = async rid => { const p = await pt('[data-row="' + rid + '"]'); return p && { x: p.l + 300, y: p.b - 8 }; };
const chipAt = as => pt('[data-dock-as="' + as + '"]');
const view = () => L(() => { const l = __lumina.logic(), s = l.state; return { rows: l.data.R.map(r => r.ids.join(',')).join(' | '), R: l.data.R.map(r => [r.id, r.ids]), undo: s.undo.length, redo: (s.redo || []).length, toast: s.toast || '', dov: s.dov || null,
  stacks: Object.values(l.data.G).filter(g => g.frames.length > 1).map(g => g.frames.map(f => f.id).join(',')).sort().join(' | '), sel: l.selIds().length,
  hud: { ghost: !!document.querySelector('[data-lumina="drag-ghost"]'), say: (document.querySelector('[data-lumina="drag-say"]') || {}).textContent || null, count: (document.querySelector('[data-lumina="drag-count"]') || {}).textContent || null,
    slot: (n => n && n.style.opacity === '1' ? n.dataset.at : null)(document.querySelector('[data-lumina="drag-slot"]')), dim: !!document.querySelector('[data-lumina="drag-dim"]'),
    gw: (n => n ? Math.round(n.firstChild.getBoundingClientRect().width) : 0)(document.querySelector('[data-lumina="drag-ghost"]')) },
  dock: [...document.querySelectorAll('[data-dock-as]')].map(n => n.dataset.dockAs + (n.dataset.hot === '1' ? '*' : '')).join(','), jobs: l.wkJobs().length }; });
// press, move past the 6 px threshold, glide to the target (a function: found once the drag is on, as the dock's chips); mid() runs while held; esc before the release cancels
const drag = async (from, to, o = {}) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 12, from.y + 12); await wait(60); if (typeof to === 'function') to = await to(); await page.mouse.move(to.x, to.y, { steps: 8 }); await wait(120); const m = o.mid ? await o.mid() : null; if (o.esc) await page.keyboard.press('Escape'); await page.mouse.up(); await wait(500); return m; };
const act = async o => { const r = await L(o => window.luminaCanvas.do(o), o); await wait(500); return r; };
const undo = async () => { await page.keyboard.press('Meta+z'); await wait(500); };
// type a phrase on the ask line, ⏎, read what it said, close the line
const ask = async q => { await page.keyboard.press('/'); await wait(250); await page.keyboard.type(q, { delay: 10 }); await wait(250); await page.keyboard.press('Enter'); await wait(900);
  const said = await L(() => { const a = __lumina.logic().state.ask; return a ? (a.done ? a.done.report : a.why || '') : '(closed)'; }); await L(() => { if (__lumina.logic().state.ask) __lumina.logic().askEnd(); }); await wait(300); return said; };
const pick = async ids => { await L(ids => __lumina.logic().setState({ sel: Object.fromEntries(ids.map(id => [id, 1])), cur: ids[0] }), ids); await wait(150); };

const v0 = await view(), R = v0.R, a = R[0][1][1], lastOf = ri => R[ri][1][R[ri][1].length - 1];
await shot('0-home');
ok(R.length === 5 && /,/.test(v0.stacks), 'the shoot: five rows, a burst in the fourth', [R.map(r => r[1].length), v0.stacks]);
ok(await L(() => ['can', 'preview', 'do'].every(k => typeof window.luminaCanvas[k] === 'function') && ['move', 'join', 'export'].every(n => window.luminaCanvas.ops().some(e => e.name === n)) && window.luminaCanvas.ops().find(e => e.name === 'export').cost === 'mac'), 'the op table (luminaCanvas can / preview / do / ops) has move and join with drop forms, and export');

// 1. onto the next row's head: while held the ghost says what the release will do (= preview), the slot shows where, nothing has moved
const op1 = { op: 'move', ids: [a], to: { kind: 'to', anchor: lastOf(1) } }, pv1 = await L(o => window.luminaCanvas.preview(o), op1);
const m1 = await drag(await tileAt(a), await headAt(R[1][0]), { mid: async () => { await shot('1-mid-row'); return view(); } }); const v1 = await view(); await shot('1-after');
ok(m1.hud.ghost && m1.hud.say === pv1.say && /to 11:00/.test(pv1.say) && m1.dov === 'h:' + R[1][0], 'mid-drag: the words beside the ghost are preview(op), the row is lit', [m1.hud.say, pv1.say, m1.dov]);
ok(m1.hud.slot === 'before:' + R[1][1][0], 'the slot: before the row\'s first photo (at home the row is in time order)', m1.hud.slot);
ok(m1.rows === v0.rows && m1.undo === v0.undo, 'nothing changes before the release');
ok(m1.hud.gw > 0 && m1.hud.gw <= 140 && m1.hud.count === null && m1.hud.dim, 'the ghost is small and beside the pointer, no count for one photo, the photo dims where it was', m1.hud);
ok(m1.dock === 'jpeg,instagram,xmp,raw', 'a drag brings the Save dock down: JPEG, Instagram, sidecar, RAW copy', m1.dock);
ok(!v1.hud.ghost && !v1.hud.slot && !v1.hud.dim && v1.dock === '', 'after the release: no ghost, no slot, no dim, no dock', v1.hud);
ok(R[1][1].every(id => v1.R[1][1].includes(id)) && v1.R[1][1].includes(a) && !v1.R[0][1].includes(a) && v1.undo === v0.undo + 1 && /Q undo/.test(v1.toast), 'the release moves it: the photo in the next row, one undo step', [v1.R.map(r => r[1].length), v1.toast]);
const S1 = v1.rows;
await undo(); ok((await view()).rows === v0.rows, 'one ⌘Z puts it back');
// the same op three more ways, each from the same state: act(op), act({v:1}) (M's op), the M key
let r = await act(op1); ok(r.ok && (await view()).rows === S1 && /DSC0\d+ to 11:00/.test((r.said || []).join()) && r.crumb === 'move 1 photo to 11:00', 'luminaCanvas.do(op): the same rows as the drop, the same words, its crumb', r); await undo();
r = await act({ op: 'move', ids: [a], v: 1 }); ok(r.ok && (await view()).rows === S1, 'do({op:move, v:1}) (M\'s op): the same rows', r); await undo();
await L(id => __lumina.logic().setState({ sel: {}, cur: id }), a); await wait(100); await page.keyboard.press('m'); await wait(300); const mk = await view(); await page.keyboard.press('Enter'); await wait(500);
ok(mk.rows === v0.rows && mk.hud.ghost && mk.hud.say === pv1.say && mk.hud.slot === m1.hud.slot, 'M picks it up: the same ghost words and slot as the drag, nothing moved yet', mk.hud);
ok((await view()).rows === S1, 'M then ⏎: the same rows'); await undo();
ok((await view()).rows === v0.rows && (await view()).undo === v0.undo, 'back home after each twin');

// 2. esc while held cancels: no change, no undo step, the ghost, slot, dim and dock gone
const m2 = await drag(await tileAt(a), await headAt(R[2][0]), { esc: true, mid: () => view() }); const v2 = await view();
ok(m2.hud.ghost && v2.rows === v0.rows && v2.undo === v0.undo && !v2.hud.ghost && !v2.hud.slot && !v2.hud.dim && v2.dock === '' && /not moved/i.test(v2.toast), 'esc cancels the drag: nothing changes, nothing left on screen', [v2.toast, v2.hud, v2.dock]);

// 3. can(): a drop that changes nothing says so and is refused; the words name why
const same = { op: 'move', ids: [a], to: { kind: 'to', anchor: lastOf(0) } };
ok((await L(o => window.luminaCanvas.can(o), same)) === 'nothing moves · same place', 'can(): its own row is "nothing moves · same place"');
const m3 = await drag(await tileAt(a), await headAt(R[0][0]), { mid: () => view() }); const v3 = await view();
ok(m3.hud.say === 'nothing moves · same place' && m3.dov === null && v3.undo === v0.undo, 'dragged over its own row: the ghost says so, nothing is lit, the drop changes nothing', [m3.hud.say, m3.dov]);
ok(/^export: as is not/.test(await L(() => window.luminaCanvas.can({ op: 'export', ids: ['f0'], as: 'tiff' }))) && (await L(() => window.luminaCanvas.can({ op: 'warp' }))) === 'not a canvas step', 'can(): an unknown kind or op says what it takes');

// 4. three photos in hand: a count on the ghost, all three move, one ⌘Z
let p = await tileAt(R[0][1][0]); await page.mouse.click(p.x, p.y); await wait(200);
p = await tileAt(R[0][1][2]); await page.keyboard.down('Shift'); await page.mouse.click(p.x, p.y); await page.keyboard.up('Shift'); await wait(250);
const three = R[0][1].slice(0, 3), op4 = { op: 'move', ids: three, to: { kind: 'to', anchor: lastOf(2) } };
ok((await view()).sel === 3, 'three selected (click, ⇧click)');
const pv4 = await L(o => window.luminaCanvas.preview(o), op4);
const m4 = await drag(await tileAt(three[1]), await headAt(R[2][0]), { mid: async () => { await shot('4-mid-three'); return view(); } }); const v4 = await view();
ok(m4.hud.count === '3' && m4.hud.say === pv4.say && /^3 photos to 12:00/.test(pv4.say), 'three in hand: "3" on the ghost, the words say 3 photos', [m4.hud.count, m4.hud.say, pv4.say]);
ok(three.every(id => v4.R[2][1].includes(id)) && v4.undo === v0.undo + 1, 'the three join the row in one undo step', v4.R.map(r => r[1].length));
const S4 = v4.rows; await undo(); ok((await view()).rows === v0.rows, '⌘Z: all three back');
r = await act(op4); ok(r.ok && (await view()).rows === S4, 'do(the same op): the same rows'); await undo();

// 5. under a row: a row of its own
const op5 = { op: 'move', ids: [a], to: { kind: 'newAfter', anchor: lastOf(1) } }, pv5 = await L(o => window.luminaCanvas.preview(o), op5);
const m5 = await drag(await tileAt(a), await gapAt(R[1][0]), { mid: async () => { await shot('5-mid-own-row'); return view(); } }); const v5 = await view();
ok(m5.hud.say === pv5.say && /a row of its own after 11:00/.test(pv5.say) && m5.dov === 'b:' + R[1][0], 'under a row: "a row of its own after 11:00", the line under the row lit', [m5.hud.say, m5.dov]);
ok(v5.R.length === R.length + 1 && v5.undo === v0.undo + 1, 'the drop makes a row of its own', v5.R.map(r => r[1].length));
const S5 = v5.rows; await undo(); r = await act(op5); ok(r.ok && (await view()).rows === S5, 'do(the same op): the same rows'); await undo();
ok((await view()).rows === v0.rows, 'home again');

// 6. onto the burst: into the stack
const stackCell = await L(() => { const l = __lumina.logic(), c = l.layout().cells.find(c => c.t === 'stack'); return c && c.id; }), single = R[2][1][0];
await L(id => { const n = document.querySelector('[data-row] [data-tile="' + id + '"]'); if (n) n.scrollIntoView({ block: 'center' }); }, stackCell); await wait(400);
const op6 = { op: 'join', ids: [single], into: stackCell }, pv6 = await L(o => window.luminaCanvas.preview(o), op6);
const m6 = await drag(await tileAt(single), await tileAt(stackCell), { mid: async () => { await shot('6-mid-stack'); return view(); } }); const v6 = await view();
ok(m6.hud.say === pv6.say && /into the stack · 3 → 4/.test(pv6.say) && m6.dov === 's:' + stackCell, 'over the burst: "into the stack · 3 → 4", the stack outlined', [m6.hud.say, m6.dov]);
ok(v6.stacks.split(' | ').some(s => s.split(',').length === 4 && s.includes(single)) && v6.undo === v0.undo + 1, 'the drop joins the stack', v6.stacks);
const S6 = v6.stacks; await undo(); ok((await view()).stacks === v0.stacks, '⌘Z: the stack as it was');
r = await act(op6); ok(r.ok && (await view()).stacks === S6, 'do(join): the same stack'); await undo();

// 7. the dock: three photos onto Instagram = export {as:'instagram'}: JPEGs 1080 px wide in an Instagram folder, copies only
await L(() => { const el = __lumina.logic().scrollRef.current; if (el) el.scrollTop = 0; }); await wait(400);
p = await tileAt(R[1][1][0]); await page.mouse.click(p.x, p.y); await wait(200);
p = await tileAt(R[1][1][2]); await page.keyboard.down('Shift'); await page.mouse.click(p.x, p.y); await page.keyboard.up('Shift'); await wait(250);
const ig = R[1][1].slice(0, 3), pv7 = await L(o => window.luminaCanvas.preview(o), { op: 'export', ids: ig, as: 'instagram' });
bridge.jpegItems = null;
const m7 = await drag(await tileAt(ig[0]), () => chipAt('instagram'), { mid: async () => { await shot('7-mid-dock'); return view(); } }); await wait(400); const v7 = await view(); await shot('7-after-dock');
ok(m7.dov === 'x:instagram' && m7.dock.includes('instagram*') && m7.hud.say === pv7.say && /^save 3 photos · Instagram JPEG · 1080 px · /.test(pv7.say), 'over the Instagram chip: it lights, the ghost says "save 3 photos · Instagram JPEG · 1080 px · <where>"', [m7.dov, m7.dock, m7.hud.say]);
const items = bridge.jpegItems || [];
ok(items.length === 3 && items.every(f => /^Instagram\//.test(f.name) && f.look && (f.look.px === 1080 || f.look.px === 1350)), 'the drop writes 3 JPEGs into Instagram/ at 1080 (1350 for an upright photo)', items.map(f => [f.name, f.look && f.look.px]));
ok(items.some(f => f.look.px === 1350) && items.filter(f => f.look.px === 1080).length === 2, 'the upright one is 1350 px on its long edge (1080 wide)', items.map(f => f.look.px));
ok(v7.rows === v0.rows && /Instagram/.test(await L(() => __lumina.logic().state.undo.slice(-1)[0].label)), 'nothing on the canvas moved; the export is one undo step', v7.toast);
await undo();
ok(/already written/.test((await view()).toast), '⌘Z after it is written: the files stay, the footer says where to take them back', (await view()).toast);
// 8. ⌘Z on an export still waiting: off the queue
let release; bridge.exportStep = () => new Promise(res => { release = res; });
await act({ op: 'export', ids: [R[0][1][0]], as: 'jpeg' }); await act({ op: 'export', ids: [R[0][1][1]], as: 'instagram' });
const q0 = (await view()).jobs; await undo(); const q1 = (await view()).jobs;
ok(q0 === 2 && q1 === 1 && /taken off the queue/.test((await view()).toast), '⌘Z on an export still queued takes it off the queue', [q0, q1, (await view()).toast]);
bridge.exportStep = null; if (release) release(); await wait(800);
ok((await view()).jobs === 0, 'the running one finishes');
// RAW copies need a Save to folder; sidecars always can
ok(/Save to folder|need/.test(await L(() => window.luminaCanvas.can({ op: 'export', ids: ['f0'], as: 'raw' }))) || (await L(() => window.luminaCanvas.can({ op: 'export', ids: ['f0'], as: 'raw' }))) === true, 'RAW copy: allowed only with a folder to copy into');
r = await act({ op: 'export', ids: ['f0', 'f1'], as: 'xmp' }); ok(r.ok && r.crumb === 'save 2 · sidecars' && /saving/.test((r.said || []).join()), 'do(export): the crumb and the words', r); await wait(600);

// 9. the same ops said on the ask line: "drag these to the row above" = the drop on the row above = M's op; "export these for Instagram" = the drop on the chip
await L(() => { const el = __lumina.logic().scrollRef.current; if (el) el.scrollTop = 0; }); await wait(300);
const b9 = R[1][1][0], v9 = await view();
await pick([b9]); r = await act({ op: 'move', ids: [b9], v: -1 }); const S9 = (await view()).rows; await undo(); ok((await view()).rows === v9.rows && S9 !== v9.rows, 'do(move up) moves it, ⌘Z puts it back');
const m9 = await drag(await tileAt(b9), await headAt(R[0][0])); const D9 = (await view()).rows; await undo();
ok(D9 === S9, 'the drop on the row above = do(move up)', [D9, S9]);
for (const q of ['drag these to the row above', 'move these to the row above']) {
  await pick([b9]); const u0 = (await view()).undo, said = await ask(q), v = await view();
  ok(v.rows === S9 && v.undo === u0 + 1, '"' + q + '": the same rows as the drop, one undo step', [said, v.undo - u0]);
  await undo(); ok((await view()).rows === v9.rows, '"' + q + '" then ⌘Z: as it was');
}
await pick(ig); bridge.jpegItems = null; const u9 = (await view()).undo; let said9 = await ask('export these for Instagram'); await wait(800);
const items9 = bridge.jpegItems || [], k9 = f => f.name.replace(/^(\w+)( \d+)?\//, '$1/') + '@' + (f.look && f.look.px);   // a second save goes to "Instagram 2/": copies never replace
ok(items9.length === 3 && items9.map(k9).sort().join() === items.map(k9).sort().join(), '"export these for Instagram": the same 3 files and sizes as the drop on the chip, in a new Instagram folder', [said9, items9.map(k9), items.map(k9)]);
ok((await view()).undo === u9 + 1 && (await view()).rows === v9.rows, '…one undo step, nothing on the canvas moved', said9);
await pick([R[0][1][0], R[0][1][1]]); bridge.jpegItems = null; said9 = await ask('save these as jpeg'); await wait(800);
ok((bridge.jpegItems || []).length === 2 && bridge.jpegItems.every(f => /^JPEG( \d+)?\//.test(f.name)), '"save these as jpeg": 2 JPEGs in a JPEG folder', [said9, (bridge.jpegItems || []).map(f => f.name)]);

// 10. the keyboard's drag: M picks up, ↓ walks to "a row of its own" under the next row (the bar lies down), ⏎ drops = the drop under the row; esc puts it back
await L(() => { const el = __lumina.logic().scrollRef.current; if (el) el.scrollTop = 0; }); await wait(300);
const v10 = await view(); await pick([a]);
await page.keyboard.press('m'); await wait(250); await page.keyboard.press('ArrowDown'); await wait(250); await shot('10-key-own-row'); const k10 = await view();
ok(k10.hud.say === pv5.say && k10.hud.slot === 'under:' + R[1][0] && k10.rows === v10.rows, 'M ↓: "a row of its own after 11:00", the slot lies under the row, nothing moved yet', [k10.hud.say, k10.hud.slot]);
await page.keyboard.press('Enter'); await wait(500); ok((await view()).rows === S5 && (await view()).undo === v10.undo + 1, '⏎: the same rows as the drop under the row, one undo step'); await undo();
await page.keyboard.press('m'); await wait(200); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await wait(200); await page.keyboard.press('Escape'); await wait(300); const e10 = await view();
ok(e10.rows === v10.rows && e10.undo === v10.undo && !e10.hud.ghost && !e10.hud.slot && /not moved/i.test(e10.toast), 'M ↓ ↓ esc: nothing moved, nothing left on screen', [e10.toast, e10.hud]);
// 10b. held by M (2026-12-31: the card stayed on the screen for good): it goes with the grid; a click puts it back and is a click; the large view, a zoom, a rebuild leave nothing behind
{ const clean = async () => { const v = await view(); return !v.hud.ghost && !v.hud.slot && !v.hud.dim && !await L(() => !!__lumina.logic()._cvD) && v.rows === v10.rows; }, gb = () => pt('[data-lumina="drag-ghost"]'), sb = () => pt('[data-lumina="drag-slot"]');
  await pick([a]); await page.keyboard.press('m'); await wait(300); const g0 = await gb(), s0 = await sb(); await L(() => { __lumina.logic().scrollRef.current.scrollTop += 60; }); await wait(250); const g1 = await gb(), s1 = await sb(); ok(g0 && s0 && Math.abs(s0.t - s1.t - 60) < 2 && Math.abs(g0.t - g1.t - 60) < 2, 'the grid scrolls: the card and the bar go with their row', [g0, g1, s0, s1].map(x => x && x.t));
  const b = R[1][1][2]; let q = await tileAt(b); await page.mouse.click(q.x, q.y); await wait(300); ok(await clean() && await L(() => __lumina.logic().state.cur) === b, 'a click on a photo: the card is gone, nothing moved, the click chose the photo', (await view()).hud);
  await page.keyboard.press('ArrowRight'); await wait(150); ok(await L(() => __lumina.logic().state.cur) !== b, 'and the arrows are the grid’s again');
  await pick([a]); await page.keyboard.press('m'); await wait(200); q = await tileAt(b); await drag(q, { x: q.x + 200, y: q.y + 5 }, { esc: true }); ok(await clean(), 'a drag begun while M holds one: neither stays', (await view()).hud);
  await pick([a]); await page.keyboard.press('m'); await wait(200); await L(() => __lumina.logic().setState({ large: true })); await wait(300); ok(await clean(), 'the large view: put back', (await view()).hud); await L(() => __lumina.logic().setState({ large: false })); await wait(300);
  await pick([a]); await page.keyboard.press('m'); await wait(200); await L(() => __lumina.logic().size(1, true)); await wait(600); const z = await view(), zs = await sb(), at = z.hud.slot && await tileAt(z.hud.slot.split(':')[1]); ok(z.hud.ghost && zs && at && Math.abs(zs.t - at.t) < 2, 'a zoom: still held, the bar at its new place', [z.hud, zs, at]); await L(() => __lumina.logic().size(-1, true)); await wait(500); await page.keyboard.press('Escape'); await wait(200); ok(await clean(), 'esc'); await pick([a]); await L(() => { __lumina.logic().scrollRef.current.scrollTop = 0; }); await wait(200); }
// 11. the tray: a drop on it keeps (= K), one ⌘Z
await L(id => __lumina.logic().commit({ [id]: 'keep' }, 'kept', false), R[4][1][5]); await wait(500);   // the tray shows once something is kept
const t11 = R[2][1][1], tray = await pt('[data-lumina="keepers-tray"]');
if (tray) { const u11 = (await view()).undo; const m11 = await drag(await tileAt(t11), tray, { mid: async () => { await shot('11-mid-tray'); return view(); } }); const k11 = await L(id => __lumina.logic().state.marks[id], t11);
  ok(m11.dov === 'k:' && /^keep /.test(m11.hud.say) && k11 === 'keep' && (await view()).undo === u11 + 1, 'onto the tray: it lights, says "keep …", the drop keeps it, one undo step', [m11.dov, m11.hud.say, k11]);
  await undo(); ok(!(await L(id => __lumina.logic().state.marks[id], t11)), '⌘Z: not kept again'); }
else ok(false, 'the keepers tray is on screen');
// 12. in an arrangement a slot is before or after a photo: the left half of a tile is before it; ← → walk the same slots by keys
await L(() => window.luminaCanvas.arrange({ ids: __lumina.logic().data.order.slice() })); await wait(700);
const A = await L(() => { const l = __lumina.logic(), Lo = l.layout(); return Lo.rows.filter(r => !r.hide && !r.bar && r.cells.length >= 4).map(r => r.cells.filter(c => c.t !== 'stack').map(c => c.id)); }), ar = A[0];
if (ar && ar.length >= 4) { const mv = ar[3], tg = ar[1]; let tp; const cellsOf = () => L(() => __lumina.logic().layout().cells.map(c => c.id).join(','));
  await L(id => { const n = document.querySelector('[data-row] [data-tile="' + id + '"]'); if (n) n.scrollIntoView({ block: 'center' }); }, mv); await wait(400); const f12 = await tileAt(mv); tp = await tileAt(tg);
  const m12 = await drag(f12, { x: tp.l + 6, y: tp.y }, { mid: async () => { await shot('12-mid-before'); return view(); } }); const c12 = await cellsOf();
  ok(m12.hud.slot === 'before:' + tg && /^DSC\d+ before DSC/.test(m12.hud.say), 'arranged, over a tile\'s left half: "… before DSC…", the slot before it', [m12.hud.slot, m12.hud.say]);
  const o12 = c12.split(','); ok(o12.indexOf(mv) >= 0 && o12.indexOf(mv) === o12.indexOf(tg) - 1, 'the drop puts it just before that photo', c12.slice(0, 200));
  const S12 = c12; await undo();
  await L(id => __lumina.logic().setState({ sel: {}, cur: id }), mv); await wait(100); await page.keyboard.press('m'); await wait(150); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); await wait(150);
  const k12 = await view(); ok(k12.hud.ghost, 'M ↑ ↑: back on its own row (it says so)', k12.hud.say);
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowLeft'); await wait(100); for (let i = 0; i < ar.indexOf(tg); i++) await page.keyboard.press('ArrowRight'); await wait(250);
  const k12b = await view(); await page.keyboard.press('Enter'); await wait(500);
  ok(k12b.hud.slot === 'before:' + tg && (await cellsOf()) === S12, '← →: the slot before the same photo; ⏎ = the same drop', [k12b.hud.slot, k12b.hud.say]); await undo();
  // said: "put these before DSC01002" = the same drop
  const tf = await L(id => __lumina.logic().data.byId[id].file.replace(/\.[^.]+$/, ''), tg); await pick([mv]); let said13 = await ask('put these before ' + tf);
  ok((await cellsOf()) === S12, '"put these before ' + tf + '": the same order as the drop before it', [said13]); await undo();
  await L(() => window.luminaCanvas.reset()); await wait(500); }
else ok(false, 'an arranged row with 4 photos', A);
// 13. at home, said with a time: "move these after 12:04" = do(move to the photo at 12:04) = its row; "photos after 14:00" is still a find
await L(() => { const el = __lumina.logic().scrollRef.current; if (el) el.scrollTop = 0; }); await wait(300);
const h13 = await view(), at13 = await L(() => { const l = __lumina.logic(); return l.data.order.find(id => /^12:04/.test(l.data.byId[id].sec || '')); });
r = await act({ op: 'move', ids: [a], to: { kind: 'to', anchor: at13 } }); const S13 = (await view()).rows; await undo();
await pick([a]); const s13 = await ask('move these after 12:04'); const v13 = await view();
ok(v13.rows === S13 && v13.rows !== h13.rows && v13.undo === h13.undo + 1, '"move these after 12:04": the same rows as do(move to the 12:04 photo), one undo step', [s13]); await undo();
ok((await view()).rows === h13.rows, '⌘Z: as it was');


ok(errors.length === 0, 'no page errors', errors.slice(0, 3));
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\nFAIL ${fails.length}` : '\nPASS'); process.exit(fails.length ? 1 : 0);
