// The graded tiles in Sort (grade in Sort, 2026-12-04): the coordinator's gates for the WebGL canvas that draws every tile's
// poster through its look. Web preview build, headless Chromium, two still clips made here with ffmpeg (SMPTE bars and a
// colour ramp: a still picture, so the poster and the Viewer's frame are the same picture whatever time each shows).
// Bounded (LUMINA_WEB_LIMIT, 420 s). Takes no timings (skim-tiles-many.mjs has the speed gate).
//   1. Same picture: each tile, enlarged, against the Viewer's frame for the same look and clip: ΔE2000 median ≤ 1
//      (LUMINA_TILE_DE). The as-shot pair is reported as the floor (poster encode vs video decode), and how far the look
//      moves the picture, so the gate is not passed by a look too weak to see. One shader: LK_FS is defined once and every
//      grade program (Viewer, tiles, versions) compiles it through glOn; no second copy of its lines.
//   3. WebGL context loss: the grid shows the plain posters (never a blank tile), the canvas says so (data-tiles="lost"),
//      a slider move while lost throws nothing, and on restore the tiles are graded again.
//   4. The grid keeps its own behaviour: the canvas takes no input (pointer-events: none; the point under a tile is the
//      tile), hover skims (the skim bar, and the skimmed frame is graded too), a click makes the tile current, → moves on.
//
//   node Tests/web/skim-tiles-gates.mjs        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-tiles-gates', 420);
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const DE = +process.env.LUMINA_TILE_DE || 1;

// 1 (static): one shader
{
  const src = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-skim/Lumina Skim v3.dc.html'), 'utf8');
  const fs0 = src.indexOf('static LK_FS = `'), body = fs0 >= 0 ? src.slice(fs0, src.indexOf('`;', fs0)) : '';
  ok((src.match(/static LK_FS = `/g) || []).length === 1, 'LK_FS is defined once');
  const lines = body.split('\n').map(l => l.trim()).filter(l => l.length > 30);
  const copies = lines.filter(l => src.split(l).length - 1 > 1);
  ok(lines.length > 10 && !copies.length, 'none of its lines is pasted elsewhere' + (copies.length ? ': ' + copies[0].slice(0, 60) : ' (' + lines.length + ' lines)'));
  const frag = [...src.matchAll(/FRAGMENT_SHADER,\s*([\w.]+)/g)].map(m => m[1]);
  ok(frag.length >= 1 && frag.every(x => x === 'Component.LK_FS'), 'every fragment shader is Component.LK_FS: ' + frag.join(' '));
  const via = ['gradeGl', 'gsPaint'].filter(n => { const i = src.indexOf('\n  ' + n + '('); return i < 0 || src.slice(i, src.indexOf('\n  }', i)).indexOf('this.glOn(') < 0; });
  ok(!via.length, 'the Viewer and the tiles compile it through glOn' + (via.length ? ': not ' + via.join(' ') : ''));
}

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-tiles-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
const still = ['smptehdbars=size=640x360:rate=24:duration=3', "nullsrc=s=640x360:r=24:d=3,geq=r='X*255/W':g='Y*255/H':b='160-X*96/W'"];
still.forEach((s, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', s, '-pix_fmt', 'yuv420p', '-c:v', 'libvpx-vp9', '-b:v', '600k', path.join(dir, 'C000' + (i + 1) + '.MP4')]));

const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined, args:['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
const ctx = await b.newContext({viewport:{width:1440, height:1000}}), errs = [];
await ctx.addInitScript(() => { try { localStorage.setItem('lumina-skimrail', 'more'); } catch (x) {} });   // the rail's More open (2026-12-06): these checks use what it holds
const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e))); if (process.env.DBG) p.on('console', m => console.log('CON', m.text().slice(0, 300)));
ctx.setDefaultTimeout(90000); await p.goto('file://' + page + '?stacks=0', {timeout:120000}); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 80; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.waitForTimeout(1500);
for (let k = 0; k < 4 && !(await p.$('[data-lumina="fused"]')); k++) { await p.keyboard.press('Escape'); await p.waitForTimeout(600); }
for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); if (await p.$$eval('[data-lumina="tile-poster"]', E => E.length >= 2 && E.every(e => /url\(/.test(e.style.background || '')))) break; }
await p.waitForTimeout(800);

const CV = '[data-lumina="sort-tiles-gl"]';
const cvData = () => p.$eval(CV, c => ({...c.dataset})).catch(() => ({}));
const tiles = () => p.$$eval('[data-lumina="tile-poster"]', E => E.map(e => { const r = e.getBoundingClientRect(); return {id:e.getAttribute('data-tclip'), x:r.x, y:r.y, w:r.width, h:r.height}; }));
// colours at points of the source picture (u, v in 0…1), wherever a 16:9 picture sits in box r with object-fit: cover
const U = []; for (let v = 0.3; v <= 0.701; v += 0.05) for (let u = 0.2; u <= 0.801; u += 0.05) U.push([u, v]);
const sample = async r => { const png = await p.screenshot({clip:{x:r.x, y:r.y, width:r.w, height:r.h}});
  return p.evaluate(async ([b64, w, h, pts]) => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    const x = c.getContext('2d'); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data, kx = c.width / w, s = Math.max(w / 16, h / 9);
    return pts.map(([u, v]) => { const px = Math.round((w / 2 + (u - 0.5) * 16 * s) * kx), py = Math.round((h / 2 + (v - 0.5) * 9 * s) * kx); let R = 0, G = 0, B = 0, n = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const q = ((py + j) * c.width + (px + i)) * 4; if (q >= 0 && q < d.length) { R += d[q]; G += d[q + 1]; B += d[q + 2]; n++; } }
      return [R / n / 255, G / n / 255, B / n / 255]; }); }, [png.toString('base64'), r.w, r.h, U]); };
const dec = v => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
const lab = ([r, g, b0]) => { const R = dec(r), G = dec(g), B = dec(b0), X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = t => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116; return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))]; };
function de2000([L1, a1, b1], [L2, a2, b2]) {
  const r = Math.PI / 180, C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm = (C1 + C2) / 2, G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
  const ap1 = (1 + G) * a1, ap2 = (1 + G) * a2, Cp1 = Math.hypot(ap1, b1), Cp2 = Math.hypot(ap2, b2), h = (b, a) => (a === 0 && b === 0) ? 0 : (Math.atan2(b, a) / r + 360) % 360;
  const hp1 = h(b1, ap1), hp2 = h(b2, ap2), dL = L2 - L1, dC = Cp2 - Cp1; let dh = hp2 - hp1; if (Cp1 * Cp2 === 0) dh = 0; else if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin(dh * r / 2), Lm = (L1 + L2) / 2, Cpm = (Cp1 + Cp2) / 2; let hm = hp1 + hp2; if (Cp1 * Cp2 !== 0) { if (Math.abs(hp1 - hp2) > 180) hm += hm < 360 ? 360 : -360; hm /= 2; }
  const T_ = 1 - 0.17 * Math.cos((hm - 30) * r) + 0.24 * Math.cos(2 * hm * r) + 0.32 * Math.cos((3 * hm + 6) * r) - 0.2 * Math.cos((4 * hm - 63) * r);
  const Sl = 1 + 0.015 * (Lm - 50) ** 2 / Math.sqrt(20 + (Lm - 50) ** 2), Sc = 1 + 0.045 * Cpm, Sh = 1 + 0.015 * Cpm * T_, Rt = -2 * Math.sin(2 * 30 * Math.exp(-(((hm - 275) / 25) ** 2)) * r) * (Cpm ** 7 / (Cpm ** 7 + 25 ** 7));
  return Math.sqrt((dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh));
}
const med = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const deMed = (A, B) => med(A.map((x, i) => de2000(lab(x), lab(B[i]))));
const typeVal = async (k, v) => { await p.click('[data-lumina="sort-grade"] [data-slider="' + k + '"] [data-lumina="slider-value"]'); await p.waitForTimeout(150);
  await p.keyboard.press('Meta+a'); await p.keyboard.type(String(v)); await p.keyboard.press('Enter'); await p.waitForTimeout(300); };
const sec = async k => { await p.click('[data-lumina="sort-grade"] [data-gssec="' + k + '"]'); await p.waitForTimeout(200); };
const waitFrames = async n => { for (let k = 0; k < 40 && +((await cvData()).frames || 0) < n; k++) await p.waitForTimeout(250); await p.waitForTimeout(300); };

let TL = await tiles(); const ids = TL.map(t => t.id);
ok(ids.length === 2, 'two tiles: ' + ids.join(' '));
const plain = await Promise.all(TL.map(sample));

// a look on every shot: All shots, a few sliders from each section the tiles must draw as the Viewer does
await p.click('[data-gi]'); await p.waitForTimeout(250);
await p.click('[data-lumina="sort-grade-go"]'); await p.waitForTimeout(400);
await p.click('[data-lumina="sort-grade"] [data-lkto="all"]'); await p.waitForTimeout(200);
await sec('tone'); await typeVal('ev', 0.6); await typeVal('con', 25); await typeVal('sh', 30);
await sec('bal'); await typeVal('temp', 30); await typeVal('sat', 20);
await sec('curve'); await typeVal('cMid', 15);
await waitFrames(2);
const L0 = await p.evaluate(() => { const k = Object.keys(localStorage).find(x => x.indexOf('lumina-skim:looks:') === 0); try { return JSON.parse(localStorage.getItem(k) || '{}')['@all'] || null; } catch (x) { return null; } });
ok(!!L0 && L0.ev === 0.6 && L0.temp === 30 && L0.cMid === 15, 'the look is on every shot: ' + JSON.stringify(L0));
TL = await tiles();
const graded = await Promise.all(TL.map(sample));
const moved = graded.map((g, i) => deMed(g, plain[i]));
ok(moved.every(d => d > 5), 'the look moves the tiles (ΔE median vs as shot): ' + moved.map(d => d.toFixed(1)).join(' · '));

// 4. the grid's own behaviour, with the graded canvas over it
{
  const pe = await p.$eval(CV, c => getComputedStyle(c).pointerEvents).catch(() => '-');
  ok(pe === 'none', 'the canvas takes no input: pointer-events ' + pe);
  const under = await p.evaluate(sel => [...document.querySelectorAll('[data-lumina="tile-poster"]')].map(e => { const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!t && t !== document.querySelector(sel) && !!t.closest('[data-gi]'); }), CV);
  ok(under.length === 2 && under.every(Boolean), 'the point under each tile is the tile: ' + under.join(' '));
  const t1 = TL[1], u0 = await p.$$eval('[data-lumina="tile-poster"]', E => E[1].style.background);
  await p.mouse.move(t1.x + t1.w * 0.15, t1.y + t1.h / 2); await p.waitForTimeout(200); await p.mouse.move(t1.x + t1.w * 0.85, t1.y + t1.h / 2, {steps:4}); await p.waitForTimeout(400);
  const bar = await p.$$eval('[data-gi]', B => B.map(x => !!x.querySelector('[data-lumina="skim-bar"]')));
  ok(bar[1] && !bar[0], 'hover skims the tile under the pointer (its skim bar): ' + bar.join(' '));
  const sk = await p.$$eval('[data-lumina="tile-poster"]', E => E[1].style.background);
  if (sk !== u0) { await waitFrames(2); const gs = await sample(t1), ps = plain[1]; ok(deMed(gs, ps) > 5, 'the skimmed frame is graded too: ΔE vs as shot ' + deMed(gs, ps).toFixed(1)); }
  else console.log('skip  the skimmed frame (a still clip: hover shows the same poster)');
  await p.mouse.move(5, 5); await p.waitForTimeout(200);
  const outl = () => p.$$eval('[data-gi]', B => B.map(x => /0px 0px 0px 4px/.test(getComputedStyle(x.firstElementChild).boxShadow)));
  // the ring marks the current tile; so: click a tile, then an arrow, and the neighbour is current
  const T2 = (await tiles()).map((t, i) => ({...t, i})).sort((x, y) => x.x - y.x), L_ = T2[0], R_ = T2[1];
  const cur = async () => (await outl()).findIndex(Boolean);
  await p.mouse.click(L_.x + L_.w / 2, L_.y + L_.h / 2); await p.waitForTimeout(200); await p.mouse.move(5, 5); await p.keyboard.press('Escape'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(300);
  ok(await cur() === R_.i, 'a click on the graded left tile makes it current: → goes to the right one');
  await p.mouse.click(R_.x + R_.w / 2, R_.y + R_.h / 2); await p.waitForTimeout(200); await p.mouse.move(5, 5); await p.keyboard.press('Escape'); await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(300);
  ok(await cur() === L_.i, 'a click on the graded right tile makes it current: ← goes to the left one');
}

// 1. same picture: the tile against the Viewer's frame, through the same look
{
  if (await p.$('[data-lumina="sort-grade-close"]')) { await p.click('[data-lumina="sort-grade-close"]'); await p.waitForTimeout(300); }
  const tileOf = {}; (await tiles()).forEach((t, i) => { tileOf[t.id] = i; });
  const res = [];
  for (const id of ids) {
    const i = tileOf[id], tb = (await tiles())[i]; await p.mouse.dblclick(tb.x + tb.w / 2, tb.y + tb.h / 2); await p.waitForTimeout(900);   // a double-click opens the Viewer
    if (process.env.DBG) { await p.screenshot({path:path.join(T, 'viewer-' + id + '.png')}); console.log('DBG viewer', path.join(T, 'viewer-' + id + '.png'), !!(await p.$('[data-lumina="viewer-top"]'))); }
    for (let k = 0; k < 40 && (await p.$eval('[data-lumina="viewer-look"]', c => c.dataset.look).catch(() => '')) !== 'on'; k++) await p.waitForTimeout(250);
    await p.waitForTimeout(400);
    const vr = await p.$eval('[data-lumina="viewer-look"]', c => { const r = c.getBoundingClientRect(); return {x:r.x, y:r.y, w:r.width, h:r.height}; });
    const vg = await sample(vr);
    await p.click('[data-lumina="look-before"]'); await p.waitForTimeout(400); const vp = await sample(vr); await p.click('[data-lumina="look-before"]'); await p.waitForTimeout(200);
    res.push({id, look:deMed(graded[i], vg), floor:deMed(plain[i], vp)});
    for (let k = 0; k < 4 && !(await p.$('[data-lumina="fused"]')); k++) { await p.keyboard.press('Escape'); await p.waitForTimeout(600); }
  }
  console.log('info  as shot, the poster vs the <video> as the browser shows it (not the shader’s path): ' + res.map(r => r.id + ' ' + r.floor.toFixed(2)).join(' · '));
  res.forEach(r => ok(r.look <= DE, 'same picture: ' + r.id + ' tile vs Viewer through the look, ΔE2000 median ' + r.look.toFixed(2) + ' ≤ ' + DE));
}

// 3. WebGL context loss
{
  await p.click('[data-gi]'); await p.waitForTimeout(200);
  await p.click('[data-lumina="sort-grade-go"]'); await p.waitForTimeout(400); await waitFrames(2);
  TL = await tiles();
  const lose = await p.evaluate(sel => { const c = document.querySelector(sel), gl = c && c.getContext('webgl'), x = gl && gl.getExtension('WEBGL_lose_context'); if (!x) return false; window.__lc = x; x.loseContext(); return true; }, CV);
  ok(lose, 'the context can be lost (WEBGL_lose_context)');
  await p.waitForTimeout(500);
  await sec('tone'); await typeVal('ev', 0.7); await p.waitForTimeout(500);
  const d = await cvData(), lost = await Promise.all(TL.map(sample)), dl = lost.map((x, i) => deMed(x, plain[i]));
  ok(d.tiles === 'lost', 'the canvas says the context is lost: data-tiles ' + JSON.stringify(d.tiles));
  ok(dl.every(x => x <= 2), 'while lost the grid shows the plain posters, no blank tile (ΔE vs as shot): ' + dl.map(x => x.toFixed(1)).join(' · '));
  await p.evaluate(() => window.__lc && window.__lc.restoreContext()); await p.waitForTimeout(800);
  await typeVal('ev', 0.6); await waitFrames(2);
  const back = await Promise.all(TL.map(sample)), db = back.map((x, i) => deMed(x, graded[i]));
  ok(db.every(x => x <= 1), 'restored: the tiles are graded again (ΔE vs before the loss): ' + db.map(x => x.toFixed(2)).join(' · ') + ' · ' + JSON.stringify(await cvData()));
}

ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await b.close();
console.log(fails ? fails + ' failed' : 'all ok');
process.exit(fails ? 1 : 0);
