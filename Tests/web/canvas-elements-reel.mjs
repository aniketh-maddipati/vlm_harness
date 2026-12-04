// The canvas elements on a real shoot, for the owner: each element before → after (springs in, the canvas makes room, a 1 s hold on the
// final state), one video per element and a side-by-side still (before | after), at 1440 px wide. Evidence only: the photos never leave
// ~/LuminaEvidence and nothing here goes in the repo.
//   node Tests/web/canvas-elements-reel.mjs <shoot dir of ARWs> [out dir]   (default out: ~/LuminaEvidence/canvas-elements/reel)
// Not a suite (web_suites.sh NOT_SUITES): it needs a real shoot.
import fs from 'fs'; import os from 'os'; import path from 'path'; import { execFileSync } from 'child_process';
import { pw, open, deadline, Bridge } from './lib.mjs';

deadline('canvas-elements-reel.mjs', 600);
const shoot = process.argv[2]; if (!shoot || !fs.existsSync(shoot)) { console.error('usage: node Tests/web/canvas-elements-reel.mjs <shoot dir> [out]'); process.exit(2); }
const out = process.argv[3] || path.join(os.homedir(), 'LuminaEvidence/canvas-elements/reel'); fs.mkdirSync(out, { recursive: true });
const only = process.env.LUMINA_REEL_ONLY ? process.env.LUMINA_REEL_ONLY.split(',') : null;
const vdir = fs.mkdtempSync(path.join(out, '.video-')), W = 1440, H = 900;
const browser = await pw.chromium.launch(), bridge = new Bridge();
const t0 = Date.now();
const { page } = await open(browser, bridge, { ask: true, size: [W, H], video: { dir: vdir, size: { width: W, height: H } } });
const n = fs.readdirSync(shoot).filter(f => /\.arw$/i.test(f) && !f.startsWith('._')).length;
bridge.pending = shoot; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, n, { timeout: 180000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(2500);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), now = () => (Date.now() - t0) / 1000;
const el = async o => { const r = await L(o => window.luminaCanvas.el(o), o); if (!r || !r.ok) console.log('  refused', JSON.stringify(o).slice(0, 80), r && r.why); return r; };
const clear = async () => { await L(() => { const l = __lumina.logic(); if (l.state.tv) l.tvClose(true); l.elEsc && l.elEsc(); }); await wait(500); };
// the page draws only the rows near the scroll: put the cursor on the photo and let the page follow it (its own scroll), then centre it
const see = async id => { await L(id => new Promise(res => { const l = __lumina.logic(), c = l.cellIdOf(id) || id; l.setState({ cur: c }, () => { l.follow(true); setTimeout(() => { const t = document.querySelector('[data-tile="' + CSS.escape(c) + '"]'); if (t) t.scrollIntoView({ block: 'center' }); res(); }, 400); }); }), id); await wait(800); };

// the shoot as the core grouped it: stacks (bursts / alike), largest first, and lone photos
const D = await L(() => { const l = __lumina.logic(), G = Object.values(l.data.G); return { stacks: G.filter(g => g.frames.length > 1).sort((a, b) => b.frames.length - a.frames.length).map(g => ({ f: g.frames.map(f => f.id), pick: g.ranked[0].id })), order: l.data.order.slice() }; });
if (!D.stacks.length) { console.error('no stack in this shoot'); process.exit(2); }
const S0 = D.stacks[0], S1 = D.stacks[1] || S0, lone = D.order.filter(id => !D.stacks.some(s => s.f.includes(id)));
const pick = k => lone[k % Math.max(1, lone.length)] || D.order[k];
console.log(n + ' photos · ' + D.stacks.length + ' stacks (largest ' + S0.f.length + ') · ' + lone.length + ' on their own');

const scenes = [];
async function scene(name, anchor, run, hold = 1000) {
  if (only && !only.includes(name)) return;
  await clear(); if (anchor) await see(anchor);
  const pb = path.join(out, '.' + name + '-before.png'), pa = path.join(out, '.' + name + '-after.png');
  await page.screenshot({ path: pb });
  const a = now(); await wait(400); await run(); await wait(hold + 500);
  await page.screenshot({ path: pa }); const b = now();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', pb, '-i', pa, '-filter_complex', '[0]pad=iw+16:ih:0:0:color=0x0c0c0c[l];[l][1]hstack=inputs=2', path.join(out, name + '.png')]);
  fs.rmSync(pb); fs.rmSync(pa); scenes.push({ name, a, b }); console.log('→ ' + name);
}

await scene('caption', S0.pick, () => el({ kind: 'caption', at: S0.pick, text: 'the sharpest of these ' + S0.f.length }));
await scene('count-pill', S1.pick, async () => { await el({ kind: 'pill', at: S1.pick, text: S1.f.length + ' frames' }); await wait(250); await el({ kind: 'pill', at: 'row:' + S1.pick, text: 'a burst · ' + S1.f.length + ' frames' }); });
await scene('badge', S0.pick, () => el({ kind: 'badge', at: S0.pick, n: 2, word: 'good' }));
await scene('pane', pick(0), () => el({ kind: 'pane', ids: D.order.filter((_, i) => i % 7 === 3).slice(0, 6), title: 'for a second look' }));
await scene('compare', S0.pick, () => el({ kind: 'compare', ids: S0.f.slice(0, 3), title: 'which of these three' }));
await scene('before-after', pick(1), async () => { await el({ kind: 'ba', id: 'ba', at: pick(1), split: 15 }); await wait(600);
  const r = await L(() => { const h = document.querySelector('[data-el="ba"] [data-lumina="el-wipe"]').getBoundingClientRect(), n = document.querySelector('[data-el="ba"]').getBoundingClientRect(); return { x: h.x + h.width / 2, y: h.y + h.height / 2, w: n.width }; });
  await page.mouse.move(r.x, r.y); await page.mouse.down(); await page.mouse.move(r.x + r.w * 0.55, r.y, { steps: 24 }); await page.mouse.up(); });
await scene('loupe', pick(2), () => el({ kind: 'loupe', at: pick(2), on: 'af', z: 3 }));
await scene('question', pick(3), () => el({ kind: 'ask', q: 'Keep one per burst, or every sharp one?', choices: ['one per burst', 'every sharp one'] }));
await scene('pending', pick(4), async () => { const j = await L(() => __lumina.logic().jbAdd({ q: 'eyes closed', kind: 'find' }).id);
  await el({ kind: 'pending', id: 'pd', at: pick(4), text: 'finding eyes…', job: j, then: { kind: 'caption', at: pick(4), text: 'eyes open in this one' } }); await wait(1800);
  await L(J => { const l = __lumina.logic(), x = l.jbAll().find(y => y.id === J); if (x) { x.state = 'done'; l.jbEmit('done', x); } }, j); });
await scene('shelf-pile-bin', pick(5), async () => { await el({ kind: 'shelf', id: 'sh', name: 'for the album', ids: D.order.filter((_, i) => i % 9 === 1).slice(0, 4) }); await wait(350);
  await el({ kind: 'pile', name: 'maybe', ids: S1.f.slice(0, 3) }); await wait(350); await el({ kind: 'bin', id: 'b', does: 'keep' }); await wait(600);
  await L(id => __lumina.logic().setState({ cur: id }), pick(5)); await wait(300); await L(() => document.querySelector('[data-el="sh"] [data-lumina="el-put"]').click()); });
await scene('scrubber', S0.pick, async () => { await el({ kind: 'scrub', at: S0.pick }); await wait(700);
  const b = await L(() => { const r = document.querySelector('[data-kind="scrub"] [data-lumina="el-ticks"]').getBoundingClientRect(); return { x: r.x, y: r.y + r.height / 2, w: r.width }; });
  const N = S0.f.length; for (let i = 0; i < N; i++) { await page.mouse.move(b.x + b.w * (i + 0.5) / N, b.y, { steps: 4 }); await wait(Math.max(180, 1600 / N)); } }, 1200);

await clear();
const vid = await page.video().path(); await page.context().close(); await browser.close();
for (const s of scenes) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(Math.max(0, s.a - 0.3)), '-to', String(s.b + 0.2), '-i', vid, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', path.join(out, s.name + '.mp4')]);
fs.rmSync(vdir, { recursive: true, force: true });
console.log('reel: ' + scenes.length + ' elements → ' + out);
