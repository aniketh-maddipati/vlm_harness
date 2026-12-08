// Sort ↔ Edit as one loop (owner 2026-12-06: "i dont really sort everything and edit after, i edit once i see something nice and then keep that").
//   From a photo in Sort, E opens it in Edit; in Edit ⇧K keeps it (and says so); Esc (or E) comes back to Sort with the same photo under
//   the cursor at the same height within 1 px and the same scroll, nothing re-centred, no smooth scroll after. Edit → keep → back is
//   three moves; the keep is one ⌘Z in Sort. Editing a photo does not keep it. No stars on the Sort page: digits rate nothing, no star
//   on a tile or in the large view's facts.
//   node Tests/web/sort-edit-loop.mjs [--shots <dir>] [--video <dir>]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('sort-edit-loop', 240);
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? path.resolve(process.argv[i + 1]) : null; };
const shots = arg('--shots'), video = arg('--video');
if (shots) fs.mkdirSync(shots, { recursive: true });
if (video) fs.mkdirSync(video, { recursive: true });
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 600) : '')); if (!c) fails.push(m); };

const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-sortedit-')), dir = path.join(tmp, 'Shoot'); fs.mkdirSync(dir);
const T = []; for (let r = 0; r < 6; r++) for (let k = 0; k < 12; k++) T.push(`2026:09:01 ${10 + r}:00:${String(k * 4).padStart(2, '0')}`);
const J = await makeJpegs(browser, T.length);
J.forEach((j, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: T[i], jpeg: j })));
const bridge = new Bridge();
const { ctx, page, errors } = await open(browser, bridge, { query: 'debug', size: [1440, 900], video: video ? { dir: video, size: { width: 1440, height: 900 } } : null });
bridge.page = page; bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, T.length, { timeout: 60000 });
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
await L(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false }); }); await wait(700);
const shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
const key = async (k, ms = 150) => { await page.keyboard.press(k); await wait(ms); };
// where the cursor's photo is: its id, its tile's top on screen, the grid's scroll
const place = () => L(() => { const l = __lumina.logic(), s = l.state, el = l.scrollRef.current, c = l.curCell(), n = c && el && el.querySelector('[data-row] [data-tile="' + c.id + '"]');
  return { view: s.view, cur: s.cur, y: n ? n.getBoundingClientRect().top : null, top: el ? el.scrollTop : null, kept: s.marks[s.cur] === 'keep', undo: s.undo.length, say: s.toast || '' }; });
const edit = () => L(() => { const E = window.luminaState && window.luminaState.__owner; return E && E.state ? { cur: E.state.cur, keep: E.state.keep || {}, say: E.state.msg || E.state.say || E.state.toast || '' } : null; });
const inEdit = () => page.waitForFunction(() => __lumina.logic().state.view === 'edit' && !!(window.luminaState && window.luminaState.__owner && window.luminaState.__owner.state && window.luminaState.__owner.state.cur), null, { timeout: 15000 });
const back = async () => { await page.waitForFunction(() => __lumina.logic().state.view === 'cull', null, { timeout: 5000 }); await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))); };
// the cursor on a photo low on the screen (not in the middle: a re-centre would show), by a click, as the hand does
const pickAt = async frac => { const id = await L(frac => { const l = __lumina.logic(), el = l.scrollRef.current, e = el.getBoundingClientRect(), want = e.top + e.height * frac;
  const n = [...el.querySelectorAll('[data-row] [data-tile]')].filter(n => n.dataset.lumina === 'tile' && l.state.marks[n.dataset.tile] !== 'keep').map(n => [n, n.getBoundingClientRect()]).filter(([, r]) => r.top > e.top + 10 && r.bottom < e.bottom - 10).sort((a, b) => Math.abs(a[1].top - want) - Math.abs(b[1].top - want))[0]; return n ? n[0].dataset.tile : null; }, frac);
  const r = await L(id => { const r = document.querySelector('[data-row] [data-tile="' + id + '"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 3 }; }, id);
  await page.mouse.click(r.x, r.y); await wait(400); return id; };

// scroll into the middle of the shoot, the cursor low on screen
await L(() => { const el = __lumina.logic().scrollRef.current; el.scrollTop = Math.round(el.scrollHeight / 3); }); await wait(500);
const id1 = await pickAt(0.72); const p0 = await place();
ok(p0.cur === id1 && p0.y != null && !p0.kept, 'Sort: the cursor on a photo low on the screen (not kept)', p0);
await shot('1-sort');

// E: into Edit on that photo, timed
const t0 = Date.now(); await key('KeyE', 0); await inEdit(); const tE = Date.now() - t0; await wait(300);
let e = await edit();
console.log('     E → Edit mounted on the photo: ' + tE + ' ms');
ok(e && e.cur === id1, 'E opens the same photo in Edit (' + tE + ' ms)', e);
ok(tE < 1500, 'and it is quick (< 1.5 s headless)', tE);
await shot('2-edit');

// ⇧K in Edit keeps it and says so
await key('Shift+KeyK', 250); e = await edit();
const said = await L(() => document.body.innerText.includes('Kept DSC'));
ok(e.keep[id1] === true && said, '⇧K in Edit keeps the photo and says "Kept …"', { keep: e.keep[id1], said });
await shot('3-edit-kept');

// Esc: back in Sort, the same photo at the same height, the same scroll, kept; nothing scrolls after
await key('Escape', 0); await back(); const p1 = await place();
const drift = []; for (let i = 0; i < 12; i++) { await wait(40); drift.push((await place()).top); }
ok(p1.view === 'cull' && p1.cur === id1, 'Esc: back in Sort on the same photo', p1);
ok(Math.abs(p1.y - p0.y) <= 1 && Math.abs(p1.top - p0.top) <= 1, 'at the same height within 1 px (' + (p1.y - p0.y).toFixed(1) + ' px) and the same scroll', { p0, p1 });
ok(drift.every(t => Math.abs(t - p1.top) <= 1), 'no scroll after it (no re-centre, no smooth follow)', drift);
ok(p1.kept && p1.undo === p0.undo + 1, 'the photo is kept in Sort, one undo step', p1);
await shot('4-back-in-sort');
await key('Meta+z', 400); ok(!(await place()).kept, 'one ⌘Z in Sort un-keeps it');

// editing alone does not keep: E, a look change (A: auto), Esc → not kept
const id2 = await pickAt(0.35); const q0 = await place();
await key('KeyE', 0); await inEdit(); await wait(300);
const lk0 = await L(() => JSON.stringify(window.luminaState.__owner.state.looks || {})); await key('KeyA', 400); const lk1 = await L(() => JSON.stringify(window.luminaState.__owner.state.looks || {}));
await key('Escape', 0); await back(); const q1 = await place();
ok(lk1 !== lk0, 'in Edit, A changed the look', null);
ok(q1.cur === id2 && !q1.kept && Math.abs(q1.y - q0.y) <= 1, 'editing a photo does not keep it; back at the same height', { q0, q1 });

// E to come back works the same as Esc; the loop twice in a row stays put
const id3 = await pickAt(0.55); const r0 = await place();
for (let i = 0; i < 2; i++) { await key('KeyE', 0); await inEdit(); await wait(250); await key('Shift+KeyK', 200); await key('KeyE', 0); await back(); }
const r1 = await place();
ok(r1.cur === id3 && r1.kept && Math.abs(r1.y - r0.y) <= 1 && Math.abs(r1.top - r0.top) <= 1, 'E in Edit also comes back; twice round the loop, the photo has not moved', { r0, r1 });

// no stars on the Sort page
const st0 = await L(() => { const l = __lumina.logic(); return { stars: JSON.stringify(l.state.stars || {}), marks: JSON.stringify(l.state.marks), undo: l.state.undo.length }; });
for (const k of ['Digit1', 'Digit3', 'Digit5']) await key(k, 120);
const st1 = await L(() => { const l = __lumina.logic(); return { stars: JSON.stringify(l.state.stars || {}), marks: JSON.stringify(l.state.marks), undo: l.state.undo.length }; });
ok(st1.stars === st0.stars && st1.marks === st0.marks && st1.undo === st0.undo, 'digits 1–5 rate nothing and keep nothing', { st0, st1 });
await L(() => { const l = __lumina.logic(), id = l.state.cur; l.setState({ stars: { [id]: 4 } }); }); await wait(300);   /* a rating the session holds (as a sidecar's would be) */
const noStar = await L(() => !document.querySelector('[data-lumina="tile-stars"]') && ![...document.querySelectorAll('[data-screen-label="1 Cull"] [data-tile]')].some(n => /★/.test(n.textContent)));
ok(noStar, 'a photo with a rating shows no star on its tile');
await key('Space', 500); const bigTxt = await L(() => (document.querySelector('[data-lumina="large"]') || document.body).innerText);
ok(!/★/.test(bigTxt), 'nor in the large view\'s facts', bigTxt.slice(0, 200)); await key('Escape', 300);
ok(await L(() => __lumina.logic().starsOf(__lumina.logic().state.cur) === 4), 'the rating itself is kept (data layer: starsOf, the sidecar on Save)');

ok(!errors.length, 'no page errors', errors.slice(0, 3));
await ctx.close(); if (video) { const v = fs.readdirSync(video).filter(f => f.endsWith('.webm')).map(f => path.join(video, f)); console.log('     video: ' + v.join(', ')); }
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? 'FAIL ' + fails.length : 'all ok'); process.exit(fails.length ? 1 : 0);
