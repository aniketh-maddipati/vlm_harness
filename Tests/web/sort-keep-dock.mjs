// Keepers snap into place by drag and drop (owner 2026-12-06: "we need a better snap in place docking for keepers and no stars").
//   A photo dragged from Sort onto the keepers tray: while it is over the tray the tray lights and an amber bar shows the slot it
//   will take (the tray is in shoot order); on release it is kept and the photo in hand flies into that slot on the settle spring
//   (lumina-motion.js), the slot's own tile hidden until it lands (no jump, no flash). Dragged back out of the tray (a plain press
//   and move, no ⌥) onto the photos or onto Removed it is un-kept; back on the tray nothing changes. A drop that misses flies back
//   to where it came from and changes nothing. One ⌘Z each. Also: the edge band scrolls only after the pointer rests in it, a drag
//   brings back hidden chrome, reduced motion moves nothing, and the pointer path stays cheap.
//   node Tests/web/sort-keep-dock.mjs [--shots <dir>] [--video <dir>]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('sort-keep-dock', 240);
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? path.resolve(process.argv[i + 1]) : null; };
const shots = arg('--shots'), video = arg('--video');
if (shots) fs.mkdirSync(shots, { recursive: true });
if (video) fs.mkdirSync(video, { recursive: true });
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 600) : '')); if (!c) fails.push(m); };

const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-keepdock-')), dir = path.join(tmp, 'Shoot'); fs.mkdirSync(dir);
const T = []; for (let r = 0; r < 5; r++) for (let k = 0; k < 12; k++) T.push(`2026:09:01 ${10 + r}:00:${String(k * 4).padStart(2, '0')}`);
const J = await makeJpegs(browser, T.length);
J.forEach((j, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: T[i], jpeg: j })));
const files0 = fs.readdirSync(dir).sort().join();
const bridge = new Bridge();
const { ctx, page, errors } = await open(browser, bridge, { query: 'debug', size: [1440, 900], video: video ? { dir: video, size: { width: 1440, height: 900 } } : null });
bridge.page = page; bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, T.length, { timeout: 60000 });
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
await L(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false }); }); await wait(700);
const shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
const st = () => L(() => { const l = __lumina.logic(), s = l.state, q = n => document.querySelector(n), tr = q('[data-lumina="keepers-tray"]'), sl = q('[data-lumina="tray-slot"]');
  return { kept: l.kept(), out: l.goneIds(), undo: s.undo.length, dov: s.dov || null, say: s.toast || '', picks: [...document.querySelectorAll('[data-tray]')].map(n => n.dataset.tray),
    trayH: tr ? Math.round(tr.getBoundingClientRect().height) : 0, ring: tr ? getComputedStyle(tr).boxShadow : '', count: (q('[data-lumina="tray-count"]') || {}).textContent || '',
    slot: sl && sl.style.opacity === '1' ? sl.dataset.at : null, ghost: (q('[data-lumina="drag-say"]') || {}).textContent || null, fly: !!q('[data-lumina="drag-fly"]'), top: l.scrollRef.current.scrollTop }; });
const at = sel => L(sel => { const n = document.querySelector(sel); if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, t: r.top, w: r.width, h: r.height }; }, sel);
const undo = async () => { await page.keyboard.press('Meta+z'); await wait(450); };
// press, move past the 6 px threshold, glide to the target; mid() runs while held; the release is read at once (the flight) and after it settles
const drag = async (from, to, o = {}) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 12, from.y - 12, { steps: 2 }); await wait(60); if (typeof to === 'function') to = await to();   /* a target that shows once the drag is on (Removed) */
  await page.mouse.move(to.x, to.y, { steps: o.steps || 10 }); await wait(o.hold || 150); const mid = o.mid ? await o.mid() : await st(); if (o.esc) await page.keyboard.press('Escape');
  await page.mouse.up(); if (o.fl) await wait(50); const fl = o.fl ? await o.fl() : null; await wait(o.after || 500); return { mid, fl }; };
const O = await L(() => __lumina.logic().data.order.slice());
const keep = id => L(id => __lumina.logic().commit({ [id]: 'keep' }, 'kept', false), id);
const midTile = (not = []) => L(not => { const l = __lumina.logic(), el = l.scrollRef.current, e = el.getBoundingClientRect(), gone = new Set(l.goneIds());
  const n = [...el.querySelectorAll('[data-row] [data-tile]')].find(n => { const r = n.getBoundingClientRect(), id = n.dataset.tile; return r.top > e.top + 70 && r.bottom < e.bottom - 70 && !gone.has(id) && l.state.marks[id] !== 'keep' && !not.includes(id) && n.dataset.lumina === 'tile'; }); return n ? n.dataset.tile : null; }, not);
const tileAt = id => at('[data-row] [data-tile="' + id + '"]');
// the flight, sampled on the frame after the release: the flier, its animation's spring, the slot's own tile hidden
const flight = () => L(() => { const f = document.querySelector('[data-lumina="drag-fly"]'), A = f ? f.getAnimations() : [], a = A[0], tm = a && a.effect.getTiming(), kf = a ? a.effect.getKeyframes() : [];
  const hide = document.querySelector('[data-lumina="drag-fly-hide"]'), hid = hide ? document.querySelector(hide.textContent.split('{')[0]) : null;
  return { on: !!f, ms: tm ? tm.duration : null, ease: tm ? String(tm.easing).slice(0, 7) : null, moves: kf.some(k => k.transform && k.transform !== 'none'), hidden: hid ? getComputedStyle(hid).visibility : null }; });

// a pick first (⇧K), so the tray is up
await L(id => __lumina.logic().setState({ cur: id }), O[0]); await page.keyboard.press('Shift+KeyK'); await wait(300);
let s = await st();
ok(s.kept.includes(O[0]) && s.picks.includes(O[0]) && s.trayH > 20, '⇧K keeps the cursor\'s photo; the tray shows it', s);
const SET = await L(() => window.LuminaMotion.ms({ spring: 'settle' }));

// 1. grid → tray: the tray accepts it (ring, "drop to keep", the slot it will take), then it snaps in on the spring and is kept; one ⌘Z
await L(id => { const n = document.querySelector('[data-row] [data-tile="' + id + '"]'); if (n) n.scrollIntoView({ block: 'center' }); }, O[20]); await wait(300);
const G1 = await midTile(), u1 = (await st()).undo;
let d = await drag(await tileAt(G1), await at('[data-lumina="tray-strip"]'), { mid: async () => { await shot('1-over-tray'); return st(); }, fl: flight, after: 80 });
ok(d.mid.dov === 'k:' && /255, 210, 122/.test(d.mid.ring) && d.mid.count === 'drop to keep' && /^keep /.test(d.mid.ghost || ''), 'over the tray: it lights, says "drop to keep", the ghost says "keep …"', d.mid);
ok(d.mid.slot === 'after:' + O[0], 'over the tray: an amber bar shows the slot it will take (after the earlier pick, shoot order)', d.mid.slot);
ok(d.fl.on && d.fl.moves && d.fl.ms === SET && d.fl.ease === 'linear(' && d.fl.hidden === 'hidden', 'released: the photo flies into its slot on the settle spring (' + SET + ' ms), the slot\'s tile hidden until it lands', d.fl);
await shot('2-flying'); await wait(450);
s = await st(); const fly1 = await L(() => __lumina.logic()._fly), tr1 = await at('[data-tray="' + G1 + '"]');
ok(s.kept.includes(G1) && s.picks.includes(G1) && s.undo === u1 + 1, 'dropped: kept, in the tray, one undo step', s);
ok(fly1 && fly1.why === 'keep' && fly1.landed && tr1 && Math.abs(fly1.to.x - Math.round(tr1.l)) <= 1 && Math.abs(fly1.to.y - Math.round(tr1.t)) <= 1, 'it landed exactly on its tile in the tray', { fly1, tr1 });
ok(!s.fly && !s.slot && !(await L(() => !!document.querySelector('[data-lumina="drag-fly-hide"],[data-lumina="drag-ghost"]'))), 'after the landing: no flier, no slot, no ghost, the tile shown', s);
ok(s.picks.indexOf(G1) === s.picks.indexOf(O[0]) + 1, 'the tray keeps shoot order: it sits where the bar said', s.picks);
await shot('3-landed');
await undo(); s = await st();
ok(!s.kept.includes(G1) && !s.picks.includes(G1), 'one ⌘Z: not kept, out of the tray', s);

// 2. a drop that misses (the window's top bar): nothing changes, the photo flies back where it came from
await keep(O[1]); await wait(300); const u2 = (await st()).undo, G2 = await midTile();
const miss = await L(id => { const l = __lumina.logic(); for (const [x, y] of [[24, 420], [12, 600], [1430, 420], [720, 870]]) { const e = document.elementFromPoint(x, y); if (e && !e.closest('[data-screen-label="1 Cull"],[data-lumina="keepers-tray"],[data-dock-as]') && !l.cvTarget(x, y, [id], 'grid')) return { x, y }; } return null; }, G2);
ok(!!miss, 'a place on screen that takes no drop', miss);
d = await drag(await tileAt(G2), miss, { fl: flight });
s = await st(); const fly2 = await L(() => __lumina.logic()._fly), g2 = await tileAt(G2);
ok(s.undo === u2 && !s.kept.includes(G2), 'a drop that misses changes nothing', s);
ok(d.fl.on && fly2.why === 'back' && fly2.landed && Math.abs(fly2.to.x - Math.round(g2.l)) <= 1 && Math.abs(fly2.to.y - Math.round(g2.t)) <= 1, 'and flies back to its own tile on the spring', { fl: d.fl, fly2, g2 });

// 3. tray → photos: a plain drag (no ⌥) un-keeps it, into Removed; one ⌘Z keeps it again
await keep(G2); await wait(400); const u3 = (await st()).undo;
d = await drag(await at('[data-tray="' + G2 + '"]'), { x: 700, y: 300 }, { mid: async () => { await shot('4-out-of-tray'); return st(); } });
s = await st();
ok(d.mid.dov === 'g:' && /^not kept/.test(d.mid.ghost || ''), 'a pick dragged out over the photos: "not kept …"', d.mid);
ok(!s.kept.includes(G2) && s.out.includes(G2) && !s.picks.includes(G2) && s.undo === u3 + 1, 'dropped on the photos: un-kept, in Removed, one undo step', s);
ok((await L(() => __lumina.logic()._fly)).why === 'out', 'it flies back to its own tile in the grid');
await undo(); s = await st();
ok(s.kept.includes(G2) && s.picks.includes(G2), 'one ⌘Z: kept again', s);

// 4. tray → Removed: un-kept, first in the dock; ⌘Z
d = await drag(await at('[data-tray="' + G2 + '"]'), () => at('[data-lumina="removed-dock"]'));
s = await st(); const rm = await L(() => [...document.querySelectorAll('[data-removed]')].map(n => n.dataset.removed));
ok(d.mid.dov === 'r:' && !s.kept.includes(G2) && rm[0] === G2, 'a pick dragged onto Removed (shown by the drag while it is empty): lit, un-kept, first in the dock', { mid: d.mid.dov, rm });
await undo(); s = await st(); ok(s.kept.includes(G2), 'one ⌘Z: kept again');

// 5. tray → tray: nothing; esc mid-drag: nothing
const u5 = (await st()).undo, p5 = await at('[data-tray="' + G2 + '"]');
d = await drag(p5, { x: p5.x - 60, y: p5.y });
s = await st(); ok(s.undo === u5 && s.kept.includes(G2), 'a pick dropped back on the tray changes nothing', s);
d = await drag(await tileAt(await midTile()), await at('[data-lumina="tray-strip"]'), { esc: true });
s = await st(); ok(s.undo === u5 && !s.fly, 'esc mid-drag: nothing changes', s);

// 6. a selection of two dragged onto the tray: both kept, one ⌘Z
const two = [await midTile()]; two.push(await midTile(two)); await L(ids => __lumina.logic().setState({ sel: Object.fromEntries(ids.map(id => [id, true])), cur: ids[0] }), two); await wait(200);
const u6 = (await st()).undo; d = await drag(await tileAt(two[0]), await at('[data-lumina="tray-strip"]'));
s = await st(); ok(two.every(id => s.kept.includes(id)) && s.undo === u6 + 1, 'two selected, dropped on the tray: both kept, one undo step', s);
await undo(); s = await st(); ok(two.every(id => !s.kept.includes(id)), 'one ⌘Z: neither kept');
await L(() => __lumina.logic().setState({ sel: {} }));

// 7. the edge band: passing through it on the way to the tray scrolls nothing; resting in it scrolls
const G7 = await midTile(), t7 = (await st()).top;
d = await drag(await tileAt(G7), await at('[data-lumina="tray-strip"]'), { steps: 6, esc: true });
ok(d.mid.top === t7, 'a drag passing the grid\'s bottom edge on its way to the tray: the grid holds still', { t7, mid: d.mid.top });
const band = await L(() => { const r = __lumina.logic().scrollRef.current.getBoundingClientRect(); return { x: r.left + 300, y: r.bottom - 20 }; });
await page.mouse.move((await tileAt(G7)).x, (await tileAt(G7)).y); await page.mouse.down(); await page.mouse.move(band.x, band.y - 80, { steps: 4 }); await wait(60); await page.mouse.move(band.x, band.y, { steps: 2 });
const b0 = (await st()).top; await wait(100); const b1 = (await st()).top; await wait(500); const b2 = (await st()).top; await page.keyboard.press('Escape'); await page.mouse.up(); await wait(300);
ok(b1 === b0 && b2 > b0, 'resting in the edge band: still for 180 ms, then it scrolls', { b0, b1, b2 });
await L(id => { const n = document.querySelector('[data-row] [data-tile="' + id + '"]'); if (n) n.scrollIntoView({ block: 'center' }); }, O[20]); await wait(300);

// 8. hidden chrome: a drag brings the tray back, so it can be hit
await L(() => __lumina.logic().setState({ chromeOff: true })); await wait(450);
const h0 = (await st()).trayH, G8 = await midTile(), g8 = await tileAt(G8);
await page.mouse.move(g8.x, g8.y); await page.mouse.down(); await page.mouse.move(g8.x + 14, g8.y + 14, { steps: 2 }); await wait(450);
const h1 = (await st()).trayH; await page.mouse.move(...Object.values(await at('[data-lumina="tray-strip"]')).slice(0, 2), { steps: 6 }); await wait(150); await page.mouse.up(); await wait(500);
s = await st(); ok(h0 <= 1 && h1 > 20 && s.kept.includes(G8), 'chrome hidden: a drag brings the tray back; dropped there, kept', { h0, h1, kept: s.kept.includes(G8) });
await undo(); await L(() => __lumina.logic().chromeShow());

// 9. reduced motion: kept the same, nothing moves (a crossfade in place at most)
await page.emulateMedia({ reducedMotion: 'reduce' }); await wait(100);
const G9 = await midTile(); d = await drag(await tileAt(G9), await at('[data-lumina="tray-strip"]'), { fl: flight });
s = await st(); ok(s.kept.includes(G9) && !d.fl.moves, 'reduced motion: kept, and the flight does not move', d.fl);
await undo(); await page.emulateMedia({ reducedMotion: 'no-preference' });

// 10. the pointer path: what one move costs (hit test, preview, ghost, slots)
const G10 = await midTile(), g10 = await tileAt(G10), tray = await at('[data-lumina="tray-strip"]');
await L(() => { const l = __lumina.logic(), f = l.cvDragMv.bind(l); window.__mv = []; l.cvDragMv = ev => { const t = performance.now(); f(ev); window.__mv.push(performance.now() - t); }; });
await page.mouse.move(g10.x, g10.y); await page.mouse.down(); await page.mouse.move(g10.x + 12, g10.y + 12, { steps: 2 });
for (let i = 0; i < 60; i++) { const k = i / 59; await page.mouse.move(g10.x + (tray.x - g10.x) * k, g10.y + (tray.y - g10.y) * k); }
await page.keyboard.press('Escape'); await page.mouse.up(); await wait(300);
const mv = (await L(() => { const l = __lumina.logic(); delete l.cvDragMv; return window.__mv; })).sort((a, b) => a - b), p95 = mv[Math.floor(mv.length * 0.95)] || 0, p50 = mv[Math.floor(mv.length / 2)] || 0;
console.log('     pointer move during a drag: p50 ' + p50.toFixed(2) + ' ms, p95 ' + p95.toFixed(2) + ' ms over ' + mv.length + ' moves');
ok(mv.length >= 50 && p95 < 8, 'a drag\'s pointer move costs under 8 ms at p95 (half a frame)', { p50, p95, n: mv.length });

// never a file touched
ok(fs.readdirSync(dir).sort().join() === files0, 'the shoot folder holds every file it had');
ok(!errors.length, 'no page errors', errors.slice(0, 3));
await ctx.close(); if (video) { const v = fs.readdirSync(video).filter(f => f.endsWith('.webm')).map(f => path.join(video, f)); console.log('     video: ' + v.join(', ')); }
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? 'FAIL ' + fails.length : 'all ok'); process.exit(fails.length ? 1 : 0);
