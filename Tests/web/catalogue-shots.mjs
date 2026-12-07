// Pictures for docs/ask-canvas/CATALOGUE.html: the canvas elements that are built, rendered by the real Pick page in headless Chromium
// over a synthetic 24-photo shoot (painted scenes, no one's photos). Planned elements are drawn as mocks inside the catalogue itself.
//   node Tests/web/catalogue-shots.mjs [out dir]   (default docs/ask-canvas/catalogue)
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, tiff, Bridge, ROOT } from './lib.mjs';

deadline('catalogue-shots.mjs', 240);
const out = process.argv[2] || path.join(ROOT, 'docs/ask-canvas/catalogue'); fs.mkdirSync(out, { recursive: true });
const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-cat-')), dir = path.join(tmp, 'Shoot'); fs.mkdirSync(dir, { recursive: true });

// painted scenes: sky, sun, hills, sometimes a figure; a burst repeats a scene with the figure moved
export async function paint(browser, n) {
  const p = await browser.newPage();
  const r = await p.evaluate(n => { const o = [];
    for (let i = 0; i < n; i++) { const c = document.createElement('canvas'); c.width = 640; c.height = 427; const x = c.getContext('2d'), s = Math.floor(i / 3), h = (s * 47) % 360;
      const g = x.createLinearGradient(0, 0, 0, 427); g.addColorStop(0, `hsl(${h},45%,${55 + (s % 3) * 8}%)`); g.addColorStop(1, `hsl(${(h + 40) % 360},40%,${78 - (s % 2) * 10}%)`); x.fillStyle = g; x.fillRect(0, 0, 640, 427);
      x.fillStyle = `hsl(${(h + 30) % 360},80%,85%)`; x.beginPath(); x.arc(120 + (s * 90) % 400, 110, 34, 0, 7); x.fill();
      for (let k = 0; k < 3; k++) { x.fillStyle = `hsl(${(h + 140 + k * 15) % 360},${30 + k * 8}%,${34 - k * 8}%)`; x.beginPath(); x.moveTo(0, 427); for (let X = 0; X <= 640; X += 32) x.lineTo(X, 260 + k * 45 + Math.sin(X / (70 + k * 30) + s + k) * 30); x.lineTo(640, 427); x.fill(); }
      if (s % 2 === 0) { const fx = 300 + (i % 3) * 26; x.fillStyle = '#2a2622'; x.beginPath(); x.arc(fx, 250, 15, 0, 7); x.fill(); x.fillRect(fx - 14, 266, 28, 62); }
      o.push(c.toDataURL('image/jpeg', 0.86).split(',')[1]); }
    return o; }, n);
  await p.close(); return r.map(b => Buffer.from(b, "base64"));
}
const N = 24, jp = await paint(browser, N), names = [];
for (let i = 0; i < N; i++) { const d = 1 + (i >= 14 ? 1 : 0), s = Math.floor(i / 3), m = (s * 11 + (i % 3)) % 60, h = 8 + Math.floor(s / 2), sec = i % 3;
  const nm = 'DSC0' + (1001 + i) + '.ARW'; names.push(nm);
  fs.writeFileSync(path.join(dir, nm), tiff({ date: `2026:09:0${d} ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:0${sec}`, jpeg: jp[i] })); }

const bridge = new Bridge(), { page } = await open(browser, bridge, { ask: true, scale: 2, size: [1280, 800] });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 90000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(800);
const wait = ms => page.waitForTimeout(ms), L = (f, a) => page.evaluate(f, a);
const box = async (sel, pad = 0, k = 0) => { const b = await L(([s, k]) => { const e = document.querySelectorAll(s)[k]; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }, [sel, k]); if (!b) return null; return { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: b.width + 2 * pad, height: b.height + 2 * pad }; };
const shot = async (name, clip) => { await page.screenshot({ path: path.join(out, name + '.jpg'), type: 'jpeg', quality: 80, ...(clip ? { clip } : {}) }); console.log('→ ' + name + '.jpg'); };


const ids = await L(() => __lumina.logic().data.order.slice());
const people = ids.filter((_, i) => Math.floor(i / 3) % 2 === 0).slice(0, 7);
await L(P => window.luminaCanvas.arrange({ bands: [{ name: 'people', ids: P }], label: 'people' }), people); await wait(600);
await L(() => window.luminaCanvas.do({ op: 'zoom', per: 6 })); await wait(900);
await shot('bands');
await L(() => { const e = document.querySelectorAll('[data-lumina="band-divider"]')[1]; if (e) e.scrollIntoView({ block: 'center' }); }); await wait(700);
const d = await box('[data-lumina="band-divider"]', 0, 1);
if (d) await shot('divider', { x: 0, y: Math.max(0, d.y - 110), width: 1280, height: d.height + 230 });
const rail = await box('[data-lumina="time-axis"]');
if (rail) await shot('band-rail', { x: rail.x, y: rail.y, width: rail.width + 420, height: Math.min(520, rail.height) });
await L(() => window.luminaCanvas.reset()); await wait(500);
await L(P => window.luminaCanvas.view && window.luminaCanvas.view('compare', P.slice(0, 4)), ids.slice(6)); await wait(900);
await shot('compare-grid');

// the canvas elements (el {kind, …}, lumina-canvas.js), each drawn by the page on the painted shoot; a clip about the card's shape (1.8 : 1) around it.
// The painted shoot may group no stack: then el-scrub.jpg is a frame of canvas-elements.mjs's recording (LUMINA_REC), cropped.
await L(() => window.luminaCanvas.view && window.luminaCanvas.view(null)); await L(() => window.luminaCanvas.reset()); await L(() => window.luminaCanvas.do({ op: 'zoom', per: 4 })); await wait(800);
const VW = 1280, VH = 800, AR = 1.8;
const fit = (b, pad = 30) => { let w = Math.max(b.width + 2 * pad, (b.height + 2 * pad) * AR), h = w / AR; if (w > VW) { w = VW; h = w / AR; } if (h > VH) { h = VH; w = h * AR; } const cx = b.x + b.width / 2, cy = b.y + b.height / 2; return { x: Math.max(0, Math.min(VW - w, cx - w / 2)), y: Math.max(0, Math.min(VH - h, cy - h / 2)), width: Math.round(w), height: Math.round(h) }; };
const union = async sels => { const B = []; for (const s of sels) { const b = await box(s); if (b) B.push(b); } if (!B.length) return null; const x = Math.min(...B.map(b => b.x)), y = Math.min(...B.map(b => b.y)); return { x, y, width: Math.max(...B.map(b => b.x + b.width)) - x, height: Math.max(...B.map(b => b.y + b.height)) - y }; };
const T = id => '[data-tile="' + id + '"]';
const scene = async (name, at, specs, sels, side) => { await L(() => { const l = __lumina.logic(); l.elEsc && l.elEsc(); }); await wait(300);
  if (at) { await L(s => { const n = document.querySelector(s); if (n) n.scrollIntoView({ block: 'center' }); }, T(at)); await wait(500); }
  for (const o of specs) { const r = await L(o => window.luminaCanvas.el(o), o); if (!r || !r.ok) console.log('refused', name, r && r.why); }
  await wait(900); if (side) return shot(name, side === 'full' ? { x: 0, y: 0, width: VW, height: Math.round(VW / AR) } : { x: VW - 520, y: 50, width: 520, height: Math.round(520 / AR) });
  const u = await union(sels); if (u) await shot(name, fit(u)); else console.log('nothing to shoot for', name); };
await scene('el-caption-pill', ids[3], [{ kind: 'caption', at: ids[3], text: 'the sharpest of the three' }, { kind: 'pill', at: ids[3], n: 1, of: 3 }, { kind: 'pill', at: ids[4], n: 2, of: 3 }, { kind: 'pill', at: ids[5], n: 3, of: 3 }], [T(ids[3]), T(ids[4]), T(ids[5]), '[data-kind="caption"]']);
await scene('el-badge', ids[7], [{ kind: 'badge', at: ids[7], n: 2, word: 'good' }], [T(ids[6]), T(ids[7])]);
await scene('el-pane', ids[9], [{ kind: 'pane', ids: ids.slice(9, 15), title: 'the walker' }], [], 'side');
await scene('el-compare', ids[9], [{ kind: 'compare', ids: ids.slice(12, 15), title: 'which jump' }], [], 'full');
await scene('el-ba', ids[6], [{ kind: 'ba', at: ids[6], split: 50 }], [T(ids[6])]);
await scene('el-loupe', ids[0], [{ kind: 'loupe', at: ids[0], x: 0.5, y: 0.66, z: 3 }], [T(ids[0])]);
await scene('el-ask', ids[3], [{ kind: 'ask', q: 'Keep one per burst, or every sharp one?', choices: ['one per burst', 'every sharp one'] }], [], 'side');
const jid = await L(() => __lumina.logic().jbAdd({ q: 'eyes closed', kind: 'find' }).id);
await scene('el-pending', ids[9], [{ kind: 'pending', at: ids[9], text: 'finding eyes…', job: jid }], [T(ids[9])]);
await L(J => { const l = __lumina.logic(), j = l.jbAll().find(x => x.id === J); if (j) { j.state = 'done'; l.jbEmit('done', j); } }, jid);
await scene('el-shelf-pile-bin', ids[3], [{ kind: 'shelf', name: 'for the album', ids: [ids[0], ids[4], ids[8], ids[12]] }, { kind: 'pile', name: 'maybe', ids: [ids[15], ids[16], ids[17]] }, { kind: 'bin', does: 'keep' }], [], 'side');
const stk = await L(() => { const l = __lumina.logic(), g = Object.values(l.data.G).sort((a, b) => b.frames.length - a.frames.length)[0]; return g && g.frames.length > 1 ? g.ranked[0].id : null; });
if (stk) await scene('el-scrub', stk, [{ kind: 'scrub', id: 'sc', at: stk }], []);
const bar = await box('[data-kind="scrub"] [data-lumina="el-ticks"]');
if (bar) { const n = await L(() => document.querySelectorAll('[data-kind="scrub"] [data-tick]').length); await page.mouse.move(bar.x + bar.width * (n - 0.5) / n, bar.y + bar.height / 2); await wait(500);
  const u = await union([T(stk), '[data-kind="scrub"]']); if (u) await shot('el-scrub', fit(u)); }
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
