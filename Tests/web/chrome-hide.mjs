// The bottom chrome while culling (owner 2026-12-03: "dock need some hiding functionality and nice polish to in and out when
// scrolled off. they take too much of the screen"): the Picks dock is compact (40 px thumbs); the wheel scrolling down slides
// the docks and the key bar away on the settle spring, scrolling up, the bottom edge or a keep brings them back; a key's
// follow (a program's scroll) never hides them; the chrome takes ≤ 10 % of the window while culling with the docks up and
// nothing once hidden. Key hints show for a session's first 3 minutes, or while ⌘ is held.
//   node Tests/web/chrome-hide.mjs [--shots <dir>]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('chrome-hide', 180);
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 500) : '')); if (!c) fails.push(m); };

const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-chrome-')), dir = path.join(tmp, 'Shoot'); fs.mkdirSync(dir);
const T = []; for (let r = 0; r < 24; r++) for (let k = 0; k < 12; k++) T.push(`2026:09:01 ${10 + r}:${String(k * 3).padStart(2, '0')}:00`);
const J = await makeJpegs(browser, T.length);
J.forEach((j, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: T[i], jpeg: j })));
const bridge = new Bridge();
const W = 1440, H = 900;
const { page, errors } = await open(browser, bridge, { query: 'debug', size: [W, H] });
bridge.page = page; bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, T.length, { timeout: 60000 });
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
await L(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false }); }); await wait(700);
const shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
const O = await L(() => __lumina.logic().data.order.slice());
const hs = () => L(() => { const h = sel => { const n = document.querySelector(sel); return n ? Math.round(n.getBoundingClientRect().height) : 0; };
  const th = document.querySelector('[data-lumina="keepers-tray"] [data-tray]'), el = __lumina.logic().scrollRef.current;
  return { tray: h('[data-lumina="keepers-tray"]'), bar: h('[data-lumina="keybar"]'), ask: h('[data-lumina="ask-rest-dock"]'), thumb: th ? Math.round(th.getBoundingClientRect().height) : 0,
    off: !!__lumina.logic().state.chromeOff, top: el ? el.scrollTop : 0, hint: (document.querySelector('[data-lumina="keybar"]') || {}).textContent || '' }; });

// a pick, so the Picks dock is up
await L(id => __lumina.logic().setState({ cur: id }), O[0]); await page.keyboard.press('Shift+Enter'); await wait(500);
let s = await hs();
ok(s.thumb > 0 && s.thumb <= 40, 'the Picks dock is compact: 40 px thumbs', s);
const chrome = s.tray + s.bar + s.ask;
ok(chrome <= 0.1 * H + 1, 'docks up: the bottom chrome ≤ 10 % of the window (' + chrome + ' px of ' + H + ')', s);
await shot('1-up');

// a key's follow scrolls the grid: nothing hides
for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowRight'); await wait(500); s = await hs();
ok(!s.off && s.tray > 0 && s.bar > 0 && s.top > 0, 'keys scroll the grid: the chrome stays', s);

// the wheel down hides it on the settle spring
await page.mouse.move(W / 2, H / 3);
const t0 = await L(() => performance.now());
for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 40); await wait(16); }
await wait(60); const midway = await hs();
await wait(500); s = await hs();
ok(s.off && s.tray <= 1 && s.bar <= 1 && s.ask === 0, 'the wheel scrolling down: the docks and the key bar slide away', s);
ok(midway.tray > 0 || midway.bar > 0, 'on a spring, not at once (mid-way: tray ' + midway.tray + ', bar ' + midway.bar + ')', midway);
const tr = await L(() => getComputedStyle(document.querySelector('[data-lumina="keybar"]')).transitionTimingFunction);
ok(/linear\(/.test(tr), 'the settle spring\'s curve (a CSS linear() from lumina-motion.js)', tr);
await shot('2-hidden');

// the wheel up brings it back
for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, -30); await wait(16); }
await wait(500); s = await hs();
ok(!s.off && s.tray > 0 && s.bar > 0, 'the wheel scrolling up: back', s);

// hidden again, then the bottom edge brings it back
await wait(800); for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 40); await wait(16); } await wait(500); s = await hs();
ok(s.off, 'hidden again by the wheel', s);
await page.mouse.move(W / 2, H - 6, { steps: 4 }); await wait(500); s = await hs();
ok(!s.off && s.tray > 0, 'the pointer at the bottom edge: back', s);

// hidden, then a keep brings it back
await page.mouse.move(W / 2, H / 3); await wait(800); for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 40); await wait(16); } await wait(500);
await page.keyboard.press('Shift+Enter'); await wait(500); s = await hs();
ok(!s.off && s.tray > 0, 'a keep (⇧⏎): back', s);

// key hints: shown in the session's first minutes, hidden after, back while ⌘ is held
await wait(4000); await page.keyboard.press('ArrowRight'); await wait(300); s = await hs(); const hintOn = /Keep · /.test(s.hint);
await L(() => { const l = __lumina.logic(); l._t0 = Date.now() - 200000; }); await page.keyboard.press('ArrowRight'); await wait(300); s = await hs();
const hintLater = /Keep · /.test(s.hint);
await page.keyboard.down('Meta'); await wait(200); const held = await hs(); await page.keyboard.up('Meta'); await wait(200); const up = await hs();
ok(!hintLater, 'after the first 3 minutes the key hints go', s.hint);
ok(/Keep · /.test(held.hint) && !/Keep · /.test(up.hint), '⌘ held shows them, let go hides them', { held: held.hint, up: up.hint });
ok(hintOn, 'in the first minutes the key hints show', s.hint);

// reduced motion: no spring, the chrome is just gone
await page.emulateMedia({ reducedMotion: 'reduce' }); await L(() => { const l = __lumina.logic(); l._spT = null; l.setState({ chromeOff: false }); }); await wait(300);
ok(errors.length === 0, 'no page errors', errors);
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\n${fails.length} FAIL` : '\nall ok'); process.exit(fails.length ? 1 : 0);
