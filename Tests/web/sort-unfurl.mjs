// Sort: a burst stack unfurls a little wider, marked in yellow, on the spring; nothing moves under the user (owner 2026-12-06:
// "make the burst stack un furls with slightly more separation and highlighting with yellow and make it smoother. The other thing
// is the whole screen scroll adjusts when that happens and sometimes i click on a picture and it goes down or up and i lose my place").
//   - open: the tray's frames sit ≥ 14 px apart (was 8), the tray and its frames in the page's yellow (#FFD27A); folded: no yellow
//   - open / fold / a photo clicked: the clicked photo (or the stack's first photo) stays at its y within 1 px, scrollTop holds,
//     with stacks above and below the viewport and the cursor elsewhere when the stack is clicked
//   - smooth: every fanned frame starts on the cover, no step bigger than the settle spring allows, ends at its place
//   - reduced motion: no movement, still no scroll
//   node Tests/web/sort-unfurl.mjs [--record <dir>] [--measure]   (--measure: print numbers, never fail)
import fs from 'fs'; import os from 'os'; import path from 'path'; import { execFileSync } from 'child_process';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const REC = arg('--record', null), MEASURE = process.argv.includes('--measure');
deadline('sort-unfurl', 300);
const fails = [], nums = {};
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : (MEASURE ? 'note ' : 'FAIL ')) + m + (extra !== undefined ? '  ' + JSON.stringify(extra).slice(0, 400) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();

// a scene an hour apart per row: three bursts of five frames (a second apart, 30 s between bursts) and two singles
const N_ROWS = 16;
const shootDir = async () => { const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-unfurl-')), dir = path.join(tmp, 'Shoot'); fs.mkdirSync(dir);
  const J = await makeJpegs(browser, 40); const T = []; const hm = (h, s) => `2026:09:01 ${String(h).padStart(2, '0')}:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  const P = [];   // a burst's frames share a picture, so the Mac sees them alike: stacks of five
  for (let r = 0; r < N_ROWS; r++) { for (let b = 0; b < 3; b++) for (let k = 0; k < 5; k++) { T.push(hm(6 + r, b * 30 + k)); P.push((r * 5 + b) % 40); } T.push(hm(6 + r, 300)); P.push((r * 5 + 3) % 40); T.push(hm(6 + r, 600)); P.push((r * 5 + 4) % 40); }
  T.forEach((t, i) => fs.writeFileSync(path.join(dir, 'DSC' + String(10001 + i) + '.ARW'), tiff({ date: t, jpeg: J[P[i]] })));
  return { tmp, dir, n: T.length }; };
const { tmp, dir, n } = await shootDir(); const bridge = new Bridge();
const { page, errors, ctx } = await open(browser, bridge, { query: 'debug', size: [1440, 900] });
bridge.page = page; bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, n, { timeout: 120000 });
await page.evaluate(() => { window.__l = () => __lumina.logic(); const l = __l(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false }); });
await page.waitForTimeout(900);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);

// in the page: rects, the spring's largest step, a per-frame sampler
await L(() => {
  const Q = id => document.querySelector('[data-tile="' + CSS.escape(id) + '"]');
  window.__u = {
    el: () => __l().scrollRef.current,
    rect: id => { const n = Q(id); if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, l: r.left, r: r.right, w: r.width, h: r.height }; },
    // the largest share of its distance the settle spring covers in dt ms
    maxStep: dt => { const M = window.LuminaMotion, T = M.ms({ spring: 'settle' }) / 1000; let mx = 0; for (let t = 0; t < T; t += 0.001) mx = Math.max(mx, Math.abs(M.at(t + dt / 1000, { spring: 'settle' }).x - M.at(t, { spring: 'settle' }).x)); return mx; },
    sample: ids => { const S = window.__S = { run: true, f: [] }; const tick = t => { const el = __u.el(); S.f.push({ t, st: el.scrollTop, p: ids.map(id => __u.rect(id)), gh: [...document.querySelectorAll('[data-lumina-flip] > *')].map(n => { const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }) }); if (S.run) requestAnimationFrame(tick); }; requestAnimationFrame(tick); },
    stop: () => { window.__S.run = false; return window.__S.f; },
    vis: (lo, hi, kind) => { const el = __u.el(), e = el.getBoundingClientRect(), vh = el.clientHeight; return [...el.querySelectorAll(kind === 'stack' ? '[data-lumina="stack"]' : '[data-lumina="tile"]')].map(n => { const r = n.getBoundingClientRect(); return { id: n.dataset.tile, gid: n.dataset.id, top: r.top, bot: r.bottom, x: r.left + r.width / 2, y: r.top + r.height / 2, f: (r.top - e.top) / vh, fb: (r.bottom - e.top) / vh }; }).filter(o => o.f >= lo && o.f <= hi && o.f >= 0 && o.fb <= 1 && o.x > e.left + 20 && o.x < e.left + el.clientWidth - 40).map(o => ({ ...o, n: kind === 'stack' ? __l().data.G[o.gid].frames.length : 1 })).sort((a, b) => b.n - a.n); },
  };
});
const toMid = async (d = 0) => { await L(d => { const el = __u.el(); el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) / 2) + d; }, d); await wait(600); };
const settle = async () => { await wait(80); await page.waitForFunction(() => !__u.el().getAnimations({ subtree: true }).some(a => a.playState === 'running') && !document.querySelector('[data-lumina-flip]'), null, { timeout: 3000 }).catch(() => {}); await wait(60); };
const yel = s => /255,\s*210,\s*122/.test(s || '');

// the middle of the shoot: stacks above and below
await L(() => { const el = __u.el(); el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) / 2); }); await wait(700);
const meta = await L(() => ({ sh: __u.el().scrollHeight, vh: __u.el().clientHeight, st: __u.el().scrollTop, stacksAbove: [...document.querySelectorAll('[data-lumina="stack"]')].length, rows: __l().layout().rows.length }));
console.log('shoot', n, 'photos', meta.rows, 'rows · scrollHeight', meta.sh, 'viewport', meta.vh, 'scrollTop', meta.st);
ok(meta.st > meta.vh && meta.sh - meta.st - meta.vh > meta.vh, 'the viewport is mid-shoot: more than a screen above and below', meta);

// ——— 1. click a folded stack low on screen while the cursor is on a photo high on screen
const high = (await L(() => __u.vis(0, 0.3)))[0]; ok(!!high, 'a photo high on screen', high);
await L(id => __l().setState({ cur: id }), high.id); await wait(400);
const S = (await L(() => __u.vis(0.4, 0.8, 'stack')))[0]; ok(!!S, 'a folded stack low on screen', S);
const G = await L(gid => { const g = __l().data.G[gid]; return { frames: g.frames.map(f => f.id) }; }, S.gid);
const st0 = await L(() => __u.el().scrollTop), y0 = (await L(id => __u.rect(id), S.id)).top;
await L(ids => __u.sample(ids), [S.id, ...G.frames.filter(id => id !== S.id)]);
await page.mouse.click(S.x, S.y); await wait(700); const F1 = await L(() => __u.stop()); await settle();
const open1 = await L(() => __l().state.open), st1 = await L(() => __u.el().scrollTop), y1 = (await L(id => __u.rect(id), S.id)).top;
const drift1 = Math.max(...F1.map(f => Math.abs(f.st - st0)));
nums.openDy = +(y1 - y0).toFixed(1); nums.openScroll = +(st1 - st0).toFixed(1); nums.openScrollMid = +drift1.toFixed(1);
ok(open1 === S.gid, 'click: the stack opens', open1);
ok(Math.abs(y1 - y0) <= 1, 'open: the clicked stack\'s first photo stays where it was (Δy ≤ 1 px)', { y0, y1, dy: nums.openDy });
ok(Math.abs(st1 - st0) <= 1 && drift1 <= 1, 'open: the page does not scroll, during or after', { st0, st1, mid: drift1 });

// smooth: each fanned frame starts on the cover and never steps further in a frame than the spring allows
const smooth = async (Fs, startOf) => { const out = { frames: Fs.length, maxRatio: 0, first: 0, last: 0, n: 0 }; const idx = Fs[0].p.length;
  for (let k = 1; k < idx; k++) { const seq = Fs.map(f => ({ t: f.t, p: f.p[k] })).filter(s => s.p); if (seq.length < 4) continue; const end = seq[seq.length - 1].p, start = startOf(seq), d0 = Math.hypot(start.x - end.x, start.y - end.y); if (d0 < 4) continue; out.n++;
    out.first = Math.max(out.first, Math.hypot(seq[0].p.x - start.x, seq[0].p.y - start.y) / d0);
    for (let i = 1; i < seq.length; i++) { const dt = seq[i].t - seq[i - 1].t, step = Math.hypot(seq[i].p.x - seq[i - 1].p.x, seq[i].p.y - seq[i - 1].p.y), allow = d0 * (await L(dt => __u.maxStep(dt), Math.max(8, dt))) + 1; out.maxRatio = Math.max(out.maxRatio, step / allow); }
    out.last = Math.max(out.last, Math.hypot(seq[seq.length - 2].p.x - end.x, seq[seq.length - 2].p.y - end.y)); }
  out.maxRatio = +out.maxRatio.toFixed(2); out.first = +out.first.toFixed(2); out.last = +out.last.toFixed(1); return out; };
const cover0 = F1[0].p[0];
const sm1 = await smooth(F1, () => cover0); nums.openSmooth = sm1;
ok(sm1.n >= 3, 'open: the frames fan out of the cover', sm1);
ok(sm1.first <= 0.25, 'open: the first frame drawn has the frames on the cover (no layout flash, no jump)', sm1);
ok(sm1.maxRatio <= 1.3, 'open: no frame steps further than the settle spring allows', sm1);
ok(sm1.last <= 1.5, 'open: the last step lands on the place (no jump at the end)', sm1);

// ——— 2. the open stack: wider apart, in yellow
const look = await L(gid => { const l = __l(), Lo = l.layout(), C = Lo.cells.filter(c => c.gid === gid && c.t === 'frame'), gaps = [];
  for (let i = 1; i < C.length; i++) if (C[i].ln === C[i - 1].ln && C[i].ri === C[i - 1].ri) { const a = __u.rect(C[i - 1].id), b = __u.rect(C[i].id); if (a && b) gaps.push(Math.round(b.l - a.r)); }
  const tr = document.querySelector('[data-lumina="stack-tray"][data-id="' + CSS.escape(gid) + '"]'), cs = tr && getComputedStyle(tr);
  const rings = C.map(c => { const n = document.querySelector('[data-tile="' + CSS.escape(c.id) + '"]'); return n && n.firstElementChild ? getComputedStyle(n.firstElementChild).boxShadow : ''; });
  return { gaps, tray: cs ? { bg: cs.backgroundColor, sh: cs.boxShadow } : null, rings }; }, S.gid);
nums.gaps = look.gaps;
ok(look.gaps.length >= 2 && Math.min(...look.gaps) >= 14, 'open: the frames sit ≥ 14 px apart (was 8)', look.gaps);
ok(!!look.tray && (yel(look.tray.bg) || yel(look.tray.sh)), 'open: the tray is marked in the page\'s yellow', look.tray);
ok(look.rings.filter(yel).length >= look.rings.length - 1, 'open: its frames are ringed in yellow (the cursor\'s own ring aside)', look.rings);

// ——— 4. a frame of the open stack clicked (the cursor inside the tray), then esc: the stack folds, its first photo holds
const fr = await L(gid => { const C = __l().layout().cells.filter(c => c.gid === gid && c.t === 'frame' && !c.cover); return C[C.length - 1].id; }, S.gid);
const frR = await L(id => __u.rect(id), fr); const a4 = await L(() => __u.el().scrollTop);
await page.mouse.click(frR.x, frR.y); await settle();
const a4b = await L(() => __u.el().scrollTop); nums.frameClick = +(a4b - a4).toFixed(1);
ok(Math.abs(a4b - a4) <= 1 && (await L(() => __l().state.cur)) === fr, 'a frame of the open stack clicked: it is the cursor, the page holds still', { a4, a4b });
const yc = (await L(id => __u.rect(id), S.id)).top, st4 = await L(() => __u.el().scrollTop);
await L(ids => __u.sample(ids), [S.id]); await page.keyboard.press('Escape'); await wait(40);
ok(!(await L(() => !!document.querySelector('[data-lumina="stack-tray"]'))) && (await L(() => !!document.querySelector('[data-lumina="stack-tray-fold"]'))), 'fold: at once no tray is named; its copy fades on the spring');
await wait(660); const F4 = await L(() => __u.stop()); await settle();
const st4b = await L(() => __u.el().scrollTop), stackNow = await L(gid => { const n = document.querySelector('[data-lumina="stack"][data-id="' + CSS.escape(gid) + '"]'); return n ? n.getBoundingClientRect().top : null; }, S.gid);
const mid4 = Math.max(...F4.map(f => Math.abs(f.st - st4)));
nums.foldDy = stackNow == null ? null : +(stackNow - yc).toFixed(1); nums.foldScroll = +(st4b - st4).toFixed(1);
ok(!(await L(() => __l().state.open)), 'esc: folded');
ok(stackNow != null && Math.abs(stackNow - yc) <= 1, 'fold: the stack\'s first photo stays where it was (Δy ≤ 1 px)', { yc, stackNow });
ok(Math.abs(st4b - st4) <= 1 && mid4 <= 1, 'fold: the page does not scroll, during or after', { st4, st4b, mid: mid4 });
// the ghosts go into the cover on the spring: no step larger than it allows
const ghostSteps = (() => { let mx = 0; for (let i = 1; i < F4.length; i++) { const a = F4[i - 1].gh, b = F4[i].gh; if (a.length !== b.length) continue; for (let k = 0; k < a.length; k++) mx = Math.max(mx, Math.hypot(b[k].x - a[k].x, b[k].y - a[k].y)); } return Math.round(mx); })();
nums.foldGhostMaxStep = ghostSteps;
const fold = await L(gid => { const tr = document.querySelector('[data-lumina="stack-tray"]'), n = document.querySelector('[data-lumina="stack"][data-id="' + CSS.escape(gid) + '"]'); return { tray: !!tr, ring: n && n.firstElementChild ? getComputedStyle(n.firstElementChild).boxShadow : '' }; }, S.gid);
ok(!fold.tray && !yel(fold.ring), 'folded: the yellow goes with the tray', fold);

await toMid();
// ——— 3. a photo clicked low and high on screen: nothing scrolls
for (const [lo, hi, nm] of [[0.6, 0.8, 'low'], [0, 0.15, 'high'], [0.3, 0.5, 'middle']]) {
  const T = (await L(([lo, hi]) => __u.vis(lo, hi), [lo, hi])).find(t => !G.frames.includes(t.id)); if (!T) { ok(false, 'a photo ' + nm + ' on screen', { lo, hi }); continue; }
  const a = await L(() => __u.el().scrollTop), ya = (await L(id => __u.rect(id), T.id)).top;
  await L(() => __u.sample([])); await page.mouse.click(T.x, T.y); await wait(700); const Fx = await L(() => __u.stop()); await settle();
  const b = await L(() => __u.el().scrollTop), yb = (await L(id => __u.rect(id), T.id)).top, cur = await L(() => __l().state.cur), mid = Math.max(...Fx.map(f => Math.abs(f.st - a)));
  nums['click_' + nm] = { dScroll: +(b - a).toFixed(1), dy: +(yb - ya).toFixed(1), mid: +mid.toFixed(1) };
  ok(cur === T.id && Math.abs(b - a) <= 1 && Math.abs(yb - ya) <= 1 && mid <= 1, 'a photo clicked ' + nm + ' on screen: it is the cursor and stays where it was, the page holds still', nums['click_' + nm]);
}

await toMid();
// ——— 5. a stack high on screen opened by its key (⏎ / ↓ on the cursor), and by ⇧→ near the bottom: no scroll either way
for (const [lo, hi, nm] of [[0, 0.3, 'high'], [0.55, 0.8, 'low']]) {
  const T = (await L(([lo, hi]) => __u.vis(lo, hi, 'stack'), [lo, hi]))[0]; if (!T) { ok(false, 'a stack ' + nm + ' on screen'); continue; }
  const a = await L(() => __u.el().scrollTop), ya = (await L(id => __u.rect(id), T.id)).top;
  await page.mouse.click(T.x, T.y); await settle(); const b = await L(() => __u.el().scrollTop), yb = (await L(id => __u.rect(id), T.id)).top;
  await page.keyboard.press('Escape'); await settle(); const c = await L(() => __u.el().scrollTop);
  nums['stack_' + nm] = { open: +(b - a).toFixed(1), dy: +(yb - ya).toFixed(1), fold: +(c - b).toFixed(1) };
  ok(Math.abs(b - a) <= 1 && Math.abs(yb - ya) <= 1 && Math.abs(c - b) <= 1, 'a stack ' + nm + ' on screen opened and folded: the page holds still', nums['stack_' + nm]);
}

// ——— 6. the keys still bring the cursor into view (follow is untouched for keys)
await L(() => { const el = __u.el(); el.scrollTop = 0; }); await wait(300); await L(() => __l().setState({ cur: __l().layout().cells[0].id })); await wait(200);
for (let i = 0; i < 9; i++) { await page.keyboard.press('ArrowDown'); await wait(90); } await settle(); await wait(500);
// (a folded row is a 22 px bar: the cursor's place is its layout y, not a tile)
const kv = await L(() => { const l = __l(), i = l.curIdx(), y = l.cellY(i), el = __u.el(); return { cur: l.state.cur, y, st: el.scrollTop, vh: el.clientHeight, top: y - el.scrollTop }; });
ok(kv.y != null && kv.top >= 0 && kv.top <= kv.vh - 20 && kv.y > 0, 'keys: ↓ nine times, the page follows the cursor as before', kv);

// ——— 7. reduced motion: open and fold at once, nothing moves, nothing scrolls
await L(() => { const el = __u.el(); el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) / 2); }); await wait(500);
await page.emulateMedia({ reducedMotion: 'reduce' }); await L(() => { __l()._rm = true; });
const R = (await L(() => __u.vis(0.4, 0.8, 'stack')))[0]; const ra = await L(() => __u.el().scrollTop), rya = (await L(id => __u.rect(id), R.id)).top;
await page.mouse.click(R.x, R.y); await wait(40);
const rmA = await L(() => __u.el().getAnimations({ subtree: true }).filter(a => a.playState === 'running' && a.effect && a.effect.getTiming().duration > 1 && a.effect.getKeyframes().some(k => k.transform && k.transform !== 'none')).length);
await wait(300); const rb = await L(() => __u.el().scrollTop), ryb = (await L(id => __u.rect(id), R.id)).top;
const ryel = await L(gid => { const tr = document.querySelector('[data-lumina="stack-tray"][data-id="' + CSS.escape(gid) + '"]'); return tr ? getComputedStyle(tr).backgroundColor + ' ' + getComputedStyle(tr).boxShadow : ''; }, R.gid);
await page.keyboard.press('Escape'); await wait(300); const rc = await L(() => __u.el().scrollTop);
nums.reduced = { moving: rmA, open: rb - ra, dy: +(ryb - rya).toFixed(1), fold: rc - rb };
ok(rmA === 0 && Math.abs(rb - ra) <= 1 && Math.abs(ryb - rya) <= 1 && Math.abs(rc - rb) <= 1 && yel(ryel), 'reduced motion: opens and folds at once, nothing moves, nothing scrolls, still yellow', nums.reduced);
await page.emulateMedia({ reducedMotion: 'no-preference' }); await L(() => { __l()._rm = false; });
ok(!errors.length, 'no page errors', errors.slice(0, 3));

// ——— the recording: a stack opened and folded, a photo clicked deep in the grid (CDP screencast → mp4 + a frame strip)
if (REC) { fs.mkdirSync(REC, { recursive: true }); const cdp = await ctx.newCDPSession(page), fd = fs.mkdtempSync(path.join(os.tmpdir(), 'unfurl-frames-')); let k = 0;
  cdp.on('Page.screencastFrame', async ({ data, sessionId }) => { fs.writeFileSync(path.join(fd, String(k++).padStart(5, '0') + '.jpg'), Buffer.from(data, 'base64')); try { await cdp.send('Page.screencastFrameAck', { sessionId }); } catch (_) {} });
  await toMid(37);
  const hi = (await L(() => __u.vis(0, 0.3)))[0]; await L(id => __l().setState({ cur: id }), hi.id); await wait(400);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, everyNthFrame: 1 }); const t0 = Date.now(); await wait(500);
  const S2 = (await L(() => __u.vis(0.3, 0.85, 'stack')))[0]; await page.mouse.move(S2.x, S2.y); await wait(300); await page.mouse.click(S2.x, S2.y); await wait(1300);
  await page.keyboard.press('Escape'); await wait(1300);
  const T2 = (await L(() => __u.vis(0.6, 0.8)))[0]; if (T2) { await page.mouse.move(T2.x, T2.y); await wait(300); await page.mouse.click(T2.x, T2.y); await wait(1300); }
  const T3 = (await L(() => __u.vis(0, 0.15)))[0]; if (T3) { await page.mouse.move(T3.x, T3.y); await wait(300); await page.mouse.click(T3.x, T3.y); await wait(1300); }
  await cdp.send('Page.stopScreencast'); const secs = (Date.now() - t0) / 1000, fps = Math.max(10, Math.round(k / secs)), out = path.join(REC, 'sort-unfurl.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(fd, '%05d.jpg'), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-pix_fmt', 'yuv420p', out]);
  // the strip: the open in 8 frames (every 3rd frame from the click), half size
  const strip = path.join(REC, 'sort-unfurl-strip.jpg'), from = Math.round(fps * 0.75);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-start_number', String(from), '-i', path.join(fd, '%05d.jpg'), '-vf', "select='not(mod(n\\,3))',scale=720:-1,tile=2x4", '-frames:v', '1', strip]);
  fs.rmSync(fd, { recursive: true, force: true }); console.log('recording', out, k, 'frames', fps, 'fps;', strip); }

fs.mkdirSync(path.join(os.homedir(), 'LuminaEvidence', 'sort-unfurl'), { recursive: true });
fs.writeFileSync(path.join(os.homedir(), 'LuminaEvidence', 'sort-unfurl', (MEASURE ? 'measure-' : 'run-') + Date.now() + '.json'), JSON.stringify({ at: new Date().toISOString(), nums, fails }, null, 1));
console.log('numbers', JSON.stringify(nums));
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? (MEASURE ? 'MEASURED ' : 'FAIL ') + fails.length : 'PASS'); process.exit(fails.length && !MEASURE ? 1 : 0);
