// Sort's ⏎ and ⌫ (owner 2026-12-15: "enter on sort should just go forward and delete goes back and shift hold on either should be
// actually putting it in keep or taking it out of keep").
//   - ⏎ goes to the next photo, ⌫ to the one before; neither changes a keep
//   - ⇧⏎ keeps the photo, then goes on; ⇧⌫ takes it out of keeps, then goes back; one ⌘Z each; ⇧⏎ on a kept photo leaves it kept
//   - the same in the large view; two or more selected: ⇧⏎ / ⇧⌫ decide them all in one step; a held ⇧⏎ keeps one photo, not a run
//   node Tests/web/sort-enter-keys.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';
deadline('sort-enter-keys', 120);
const fails = []; const ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (x !== undefined ? '  ' + JSON.stringify(x).slice(0, 300) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-sort-enter-')), dir = path.join(tmp, 'Shoot'); fs.mkdirSync(dir);
const J = await makeJpegs(browser, 24); let n = 0;
for (let k = 0; k < 24; k++) fs.writeFileSync(path.join(dir, 'DSC' + String(10001 + n++) + '.ARW'), tiff({ date: `2026:09:01 ${String(6 + Math.floor(k / 6)).padStart(2, '0')}:${String(k * 7 % 60).padStart(2, '0')}:00`, jpeg: J[k] }));
const bridge = new Bridge(), { page, errors } = await open(browser, bridge, { query: 'debug', size: [1440, 900] });
bridge.page = page; bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, n, { timeout: 60000 });
await page.evaluate(() => { window.__l = () => __lumina.logic(); const l = __l(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false }); });
const wait = ms => page.waitForTimeout(ms), L = (f, a) => page.evaluate(f, a), key = k => page.keyboard.press(k); await wait(1200);
const st = () => L(() => { const l = __l(), s = l.state; return { cur: s.cur, large: !!s.large, marks: Object.keys(s.marks).filter(k => s.marks[k] === 'keep').sort(), undo: s.undo.length }; });
const C = await L(() => __l().layout().cells.filter(c => c.t === 'single').map(c => c.id));
ok(C.length >= 12, 'a shoot of single photos', C.length);
const cells = await L(() => __l().layout().cells.map(c => c.id)), i0 = 3, A = cells[i0], B = cells[i0 + 1], Z = cells[i0 - 1];
await L(id => __l().setState({ cur: id }), A); await wait(150);

// the grid
await key('Enter'); await wait(250); let s = await st(); ok(s.cur === B && !s.marks.length && !s.undo, '⏎: the next photo, nothing kept', s);
await key('Backspace'); await wait(250); s = await st(); ok(s.cur === A && !s.marks.length && !s.undo, '⌫: back, nothing changed', s);
await key('Backspace'); await wait(250); s = await st(); ok(s.cur === Z && !s.marks.length, '⌫ again: back once more', s); await key('Enter'); await wait(250);
await key('Shift+Enter'); await wait(300); s = await st(); ok(s.cur === B && s.marks.join() === A && s.undo === 1, '⇧⏎: kept, then the next photo, one step', s);
await key('Backspace'); await wait(250); s = await st(); ok(s.cur === A && s.marks.join() === A, '⌫ back to it: still kept', s);
await key('Shift+Enter'); await wait(300); s = await st(); ok(s.cur === B && s.marks.join() === A && s.undo === 1, '⇧⏎ on a kept photo: still kept, on to the next, nothing new to undo', s);
await key('Backspace'); await wait(250); await key('Shift+Backspace'); await wait(300); s = await st(); ok(s.cur === Z && !s.marks.length && s.undo === 2, '⇧⌫: out of keeps, then back, one step', s);
await key('Meta+z'); await wait(250); s = await st(); ok(s.marks.join() === A, '⌘Z puts the keep back', s);
await key('Meta+z'); await wait(250); s = await st(); ok(!s.marks.length && !s.undo, '⌘Z again: as at the start', s);

// a held ⇧⏎ keeps one photo, not a run
await L(id => __l().setState({ cur: id }), A); await wait(150); await page.keyboard.down('Shift'); await page.keyboard.down('Enter'); for (let k = 0; k < 4; k++) { await page.keyboard.down('Enter'); await wait(40); } await page.keyboard.up('Enter'); await page.keyboard.up('Shift'); await wait(300);
s = await st(); ok(s.marks.join() === A && s.undo === 1, 'a held ⇧⏎: one keep', s); await key('Meta+z'); await wait(250);

// the large view
await L(id => __l().setState({ cur: id }), A); await wait(150); await key('Space'); await wait(400); s = await st(); ok(s.large && s.cur === A, 'Space: the large view', s);
await key('Enter'); await wait(300); s = await st(); ok(s.large && s.cur === B && !s.marks.length, 'large: ⏎ the next photo, nothing kept', s);
await key('Backspace'); await wait(300); s = await st(); ok(s.large && s.cur === A && !s.marks.length, 'large: ⌫ back', s);
await key('Shift+Enter'); await wait(300); s = await st(); ok(s.large && s.cur === B && s.marks.join() === A, 'large: ⇧⏎ keeps and goes on', s);
await key('Backspace'); await wait(300); await key('Shift+Backspace'); await wait(300); s = await st(); ok(s.large && s.cur === Z && !s.marks.length, 'large: ⇧⌫ takes it out and goes back', s);
await key('Escape'); await wait(400); await L(() => __l().setState({ marks: {}, undo: [], redo: [] })); await wait(150);

// a selection
const S = cells.slice(i0, i0 + 3); await L(S => __l().setState({ cur: S[0], sel: Object.fromEntries(S.map(id => [id, true])) }), S); await wait(200);
await key('Enter'); await wait(250); s = await st(); ok(!s.marks.length, 'three selected, ⏎: nothing kept', s);
await L(S => __l().setState({ cur: S[0] }), S); await key('Shift+Enter'); await wait(300); s = await st(); ok(s.marks.join() === S.slice().sort().join() && s.undo === 1, '⇧⏎: all three kept, one step', s);
await key('Shift+Backspace'); await wait(300); s = await st(); ok(!s.marks.length && s.undo === 2, '⇧⌫: all three out, one step', s);

ok(!errors.length, 'no page errors', errors.slice(0, 3));
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log(fails.length ? fails.length + ' FAILED' : 'all ok'); process.exit(fails.length ? 1 : 0);
