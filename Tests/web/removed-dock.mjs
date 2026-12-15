// The Removed dock (owner 2026-12-03: "a better way to see a dock of what they removed not in the same place"): the photos
// marked not kept (R) in their own place on the bottom bar, apart from the picks: a count, the newest first; a click goes to
// the photo where it is (⇧⏎ there keeps it); a drag onto the picks keeps it, a drag from the grid onto Removed takes it out;
// esc mid-drag changes nothing; one ⌘Z each. It never deletes or moves a file.
//   node Tests/web/removed-dock.mjs [--shots <dir>]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('removed-dock', 240);
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 500) : '')); if (!c) fails.push(m); };

const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-removed-')), dir = path.join(tmp, 'Shoot'); fs.mkdirSync(dir);
const T = []; for (let r = 0; r < 4; r++) for (let k = 0; k < 12; k++) T.push(`2026:09:01 ${10 + r}:00:${String(k * 4).padStart(2, '0')}`);
const J = await makeJpegs(browser, T.length);
J.forEach((j, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: T[i], jpeg: j })));
const files0 = fs.readdirSync(dir).sort().join();
const bridge = new Bridge();
const { page, errors } = await open(browser, bridge, { query: 'debug', size: [1440, 900] });
bridge.page = page; bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, T.length, { timeout: 60000 });
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
await L(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false }); }); await wait(700);
const shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
const st = () => L(() => { const l = __lumina.logic(), s = l.state, q = n => document.querySelector(n);
  return { cur: s.cur, out: l.goneIds(), kept: l.kept(),
    dock: [...document.querySelectorAll('[data-removed]')].map(n => n.dataset.removed), count: (q('[data-lumina="removed-count"]') || {}).textContent || '',
    picks: [...document.querySelectorAll('[data-tray]')].map(n => n.dataset.tray), say: s.toast || '', dov: s.dov || null }; });
const undo = async () => { await page.keyboard.press('Meta+z'); await wait(450); };
const at = sel => L(sel => { const n = document.querySelector(sel); if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
const drag = async (from, to, o = {}) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 12, from.y - 12); await wait(60); await page.mouse.move(to.x, to.y, { steps: 8 }); await wait(150); const mid = await st(); if (o.esc) await page.keyboard.press('Escape'); await page.mouse.up(); await wait(450); return mid; };
const O = await L(() => __lumina.logic().data.order.slice());

// a pick first, so the bar is up; then three photos out with R, one after another
await L(id => __lumina.logic().setState({ cur: id }), O[0]); await page.keyboard.press('Shift+Enter'); await wait(250);
const outs = [O[3], O[9], O[5]];
for (const id of outs) { await L(id => __lumina.logic().setState({ cur: id }), id); await wait(80); await page.keyboard.press('KeyR'); await wait(250); }
let s = await st();
ok(s.out.length === 3, 'R three times: three photos not kept', s.out);
ok(s.dock.join() === outs.slice().reverse().join(), 'the Removed dock shows them, the newest first', { dock: s.dock, want: outs.slice().reverse() });
ok(/^3 removed$/.test(s.count.trim()), 'its count: "3 removed"', s.count);
ok(!s.dock.some(id => s.picks.includes(id)) && s.picks.includes(O[0]), 'apart from the picks: the pick in the picks strip, none of the removed in it', s);
await shot('1-removed-dock');

// a click goes to the photo where it is in the grid; ⇧⏎ there keeps it; one ⌘Z
await page.click(`[data-removed="${O[9]}"]`); await wait(400); s = await st();
const vis = await L(id => { const n = document.querySelector('[data-row] [data-tile="' + id + '"]'), el = __lumina.logic().scrollRef.current; if (!n || !el) return false; const r = n.getBoundingClientRect(), e = el.getBoundingClientRect(); return r.top >= e.top - 1 && r.bottom <= e.bottom + 1; }, O[9]);
ok(s.cur === O[9] && vis, 'a click on a removed photo: the cursor on it, in its place in the grid, on screen', { cur: s.cur, vis });
await page.keyboard.press('Shift+Enter'); await wait(400); s = await st();
ok(s.kept.includes(O[9]) && !s.dock.includes(O[9]) && /^2 removed$/.test(s.count.trim()), '⇧⏎ there keeps it: out of the dock, "2 removed"', s);
await undo(); s = await st();
ok(s.out.includes(O[9]) && s.dock.includes(O[9]), 'one ⌘Z: removed again, back in the dock', s);

// drag a removed photo onto the picks: kept; one ⌘Z
const pk = await at('[data-lumina="tray-strip"]'), r0 = await at(`[data-removed="${O[5]}"]`);
let mid = await drag(r0, pk); s = await st();
ok(mid.dov === 'k:', 'dragged over the picks: they light up', mid.dov);
ok(s.kept.includes(O[5]) && !s.dock.includes(O[5]) && s.picks.includes(O[5]), 'dropped on the picks: kept, in the picks, out of the dock', s);
await shot('2-dragged-to-picks');
await undo(); s = await st();
ok(s.out.includes(O[5]) && s.dock.includes(O[5]) && !s.picks.includes(O[5]), 'one ⌘Z: removed again', s);

// drag a photo from the grid onto Removed: not kept; esc mid-drag: nothing; one ⌘Z
await L(() => __lumina.logic().setState({ sel: {} }));
await L(id => { const n = document.querySelector('[data-row] [data-tile="' + id + '"]'); if (n) n.scrollIntoView({ block: 'center' }); }, O[1]); await wait(300); /* the drag starts mid-grid, away from its edge bands */
const G1 = await L(() => { const l = __lumina.logic(), el = l.scrollRef.current, e = el.getBoundingClientRect(), gone = new Set(l.goneIds());
  const n = [...el.querySelectorAll('[data-row] [data-tile]')].find(n => { const r = n.getBoundingClientRect(), id = n.dataset.tile; return r.top > e.top + 70 && r.bottom < e.bottom - 70 && !gone.has(id) && l.state.marks[id] !== 'keep' && n.dataset.lumina === 'tile'; }); return n ? n.dataset.tile : null; });
const g0 = await at(`[data-row] [data-tile="${G1}"]`), rd = await at('[data-lumina="removed-dock"]');
mid = await drag(g0, rd, { esc: true }); s = await st();
ok(mid.dov === 'r:' && !s.out.includes(G1), 'over Removed it lights up; esc before the release: nothing changes', { dov: mid.dov, out: s.out });
// held over the bar, the grid holds still (the edge band is the grid's own last 44 px, not the bar below it)
const g1 = await at(`[data-row] [data-tile="${G1}"]`), top = () => L(() => __lumina.logic().scrollRef.current.scrollTop);
await page.mouse.move(g1.x, g1.y); await page.mouse.down(); await page.mouse.move(g1.x + 12, g1.y - 12); await wait(60); await page.mouse.move(rd.x, rd.y, { steps: 8 }); await wait(120);
const t0 = await top(); await wait(600); const t1 = await top(); await page.keyboard.press('Escape'); await page.mouse.up(); await wait(300);
ok(t0 === t1, 'held over the bar for 0.6 s: the grid holds still', { t0, t1 });
const g2 = await at(`[data-row] [data-tile="${G1}"]`);
mid = await drag(g2, rd); s = await st();
ok(G1 && s.out.includes(G1) && s.dock[0] === G1 && /^4 removed$/.test(s.count.trim()), 'dropped on Removed: not kept, first in the dock, "4 removed"', s);
await shot('3-dropped-on-removed');
await undo(); s = await st();
ok(!s.out.includes(G1) && !s.dock.includes(G1), 'one ⌘Z: back as it was', s);

// the same op by the canvas's own words (luminaCanvas.do), as an ask runs it
const r = await L(id => window.luminaCanvas.do({ op: 'out', ids: [id] }), O[2]); await wait(400); s = await st();
ok(r && r.ok !== false && s.out.includes(O[2]), 'luminaCanvas.do({op:"out"}) = the same', r);
await undo();

// never a file deleted or moved; no bridge op that trashes
ok(fs.readdirSync(dir).sort().join() === files0, 'the shoot folder holds every file it had');
const ops = bridge.calls.map(x => typeof x === 'string' ? x : x.op || x.name || x[0] || '').join(' ');
ok(!/trash|delet|unlink|rename/i.test(ops), 'no trash, delete or rename asked of the Mac', ops.slice(0, 200));
ok(!errors.length, 'no page errors', errors.slice(0, 3));
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? 'FAIL ' + fails.length : 'all ok'); process.exit(fails.length ? 1 : 0);
