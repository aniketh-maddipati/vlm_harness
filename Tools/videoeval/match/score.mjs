// Match to… scored (docs/video/SLIDERS.md, Skim's grade panel): the page's own maths (its LOOK block: gsStats, gsMatchPlan,
// lkPreview) run on frames ffmpeg pulls from real clips, then ΔE2000 between regions that show the same thing in two shots
// shot close together (block matching on contrast-normalised luma, so the match itself is blind to the colour it scores).
// Before = the shots as shot through their base; after = each shot through the values Match to… writes.
// Also: does the light change survive? The day's course of each shot's neutral (warmth) before and after.
//
//   node Tools/videoeval/match/score.mjs [clip folder …] [--out dir]   # default: the T7 a7m3-day1 and slog3-reexport fixtures
// Numbers only; evidence (JSON) to ~/LuminaEvidence/videoeval/match/<date>/. Reads the clips, writes nothing next to them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const src = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-skim/Lumina Skim v3.dc.html'), 'utf8');
const C = new Function('class Component {\n' + src.slice(src.indexOf('// LOOK-BEGIN'), src.indexOf('// LOOK-END')) + '\n}\nreturn Component;')();
const args = process.argv.slice(2), oi = args.indexOf('--out');
const OUT = oi >= 0 ? args[oi + 1] : path.join(os.homedir(), 'LuminaEvidence/videoeval/match', new Date().toISOString().slice(0, 10));
const dirs = args.filter((a, i) => !a.startsWith('--') && i !== oi + 1);
const SETS = dirs.length ? dirs.map(d => ({name:path.basename(d), dir:d})) : [
  {name:'a7m3-day1', dir:'/Volumes/T7/Lumina/fixtures/video/a7m3-day1/CLIP', tsv:'/Volumes/T7/Lumina/fixtures/video/a7m3-day1/day1.tsv', mode:0},
  {name:'slog3-reexport', dir:'/Volumes/T7/Lumina/fixtures/video/slog3-reexport', mode:1}];
fs.mkdirSync(OUT, {recursive:true});

const dur = f => +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', f]).toString().trim() || 1;
// 4 frames at the page's places ((i + 0.5) / 8 of the clip, i = 1 3 5 7): 48 × 27 for the match (as the page reads them), 160 × 90 to score
function frames(f) {
  const d = dur(f), small = [], large = [];
  for (const i of [1, 3, 5, 7]) {
    const t = ((i + 0.5) / 8 * d).toFixed(3), tmp = path.join(os.tmpdir(), 'gsm-' + process.pid);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', t, '-i', f, '-frames:v', '1', '-filter_complex', '[0:v]split[a][b];[a]scale=48:27:flags=area[s];[b]scale=160:90:flags=area[l]',
      '-map', '[s]', '-f', 'rawvideo', '-pix_fmt', 'rgb24', tmp + '-s.raw', '-map', '[l]', '-f', 'rawvideo', '-pix_fmt', 'rgb24', tmp + '-l.raw']);
    small.push(...[...fs.readFileSync(tmp + '-s.raw')].map(v => v / 255)); large.push(Float32Array.from(fs.readFileSync(tmp + '-l.raw'), v => v / 255));
  }
  return {small, large};
}
// sRGB-ish display (the preview's 2.2) → Lab D65, then ΔE2000
const lab = ([r, g, b]) => { const l = v => Math.pow(Math.max(0, v), 2.2); const R = l(r), G = l(g), B = l(b);
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = t => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116; return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))]; };
function de2000([L1, a1, b1], [L2, a2, b2]) {
  const r = Math.PI / 180, C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm = (C1 + C2) / 2, G = 0.5 * (1 - Math.sqrt(Math.pow(Cm, 7) / (Math.pow(Cm, 7) + Math.pow(25, 7))));
  const ap1 = (1 + G) * a1, ap2 = (1 + G) * a2, Cp1 = Math.hypot(ap1, b1), Cp2 = Math.hypot(ap2, b2), h = (b, a) => (a === 0 && b === 0) ? 0 : (Math.atan2(b, a) / r + 360) % 360;
  const hp1 = h(b1, ap1), hp2 = h(b2, ap2), dL = L2 - L1, dC = Cp2 - Cp1; let dh = hp2 - hp1; if (Cp1 * Cp2 === 0) dh = 0; else if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin(dh * r / 2), Lm = (L1 + L2) / 2, Cpm = (Cp1 + Cp2) / 2; let hm = hp1 + hp2; if (Cp1 * Cp2 !== 0) { if (Math.abs(hp1 - hp2) > 180) hm += hm < 360 ? 360 : -360; hm /= 2; }
  const T = 1 - 0.17 * Math.cos((hm - 30) * r) + 0.24 * Math.cos(2 * hm * r) + 0.32 * Math.cos((3 * hm + 6) * r) - 0.2 * Math.cos((4 * hm - 63) * r);
  const Sl = 1 + 0.015 * (Lm - 50) ** 2 / Math.sqrt(20 + (Lm - 50) ** 2), Sc = 1 + 0.045 * Cpm, Sh = 1 + 0.015 * Cpm * T, Rt = -2 * Math.sin(2 * 30 * Math.exp(-(((hm - 275) / 25) ** 2)) * r) * (Math.pow(Cpm, 7) / (Math.pow(Cpm, 7) + Math.pow(25, 7)));
  return Math.sqrt((dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh));
}
const W = 160, H = 90, B = 16;
const show = (fr, L, mode) => { const o = new Float32Array(fr.length); for (let i = 0; i < fr.length; i += 3) { const p = C.lkPreview([fr[i], fr[i + 1], fr[i + 2]], L, mode); o[i] = p[0]; o[i + 1] = p[1]; o[i + 2] = p[2]; } return o; };
const luma = fr => { const y = new Float32Array(W * H); for (let i = 0; i < W * H; i++) y[i] = 0.2126 * fr[i * 3] + 0.7152 * fr[i * 3 + 1] + 0.0722 * fr[i * 3 + 2]; return y; };
const patch = (y, x0, y0) => { const p = new Float32Array(B * B); let m = 0; for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) { const v = y[(y0 + j) * W + x0 + i]; p[j * B + i] = v; m += v; } m /= B * B; let s = 0; for (let k = 0; k < p.length; k++) { p[k] -= m; s += p[k] * p[k]; } s = Math.sqrt(s / p.length); return {p, s}; };
// regions of A found again in B (as shot, so the colour scored never chose the match): normalised cross-correlation ≥ 0.92
function pairs(A, Bf) {
  const ya = luma(A), yb = luma(Bf), P = [], cand = [];
  for (let y0 = 0; y0 + B <= H; y0 += 4) for (let x0 = 0; x0 + B <= W; x0 += 4) { const q = patch(yb, x0, y0); if (q.s > 0.015) cand.push({x0, y0, ...q}); }
  for (let y0 = 0; y0 + B <= H; y0 += 12) for (let x0 = 0; x0 + B <= W; x0 += 12) {
    const a = patch(ya, x0, y0); if (a.s < 0.03) continue; let best = null, bn = -1;
    for (const c of cand) { let d = 0; for (let k = 0; k < a.p.length; k++) d += a.p[k] * c.p[k]; const ncc = d / (a.p.length * a.s * c.s); if (ncc > bn) { bn = ncc; best = c; } }
    if (bn >= 0.92) P.push([x0, y0, best.x0, best.y0]);
  }
  return P;
}
const mean = (fr, x0, y0) => { const s = [0, 0, 0]; for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) for (let k = 0; k < 3; k++) s[k] += fr[((y0 + j) * W + x0 + i) * 3 + k]; return s.map(v => v / (B * B)); };
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;

const report = {date:new Date().toISOString(), sets:{}};
for (const S of SETS) {
  if (!fs.existsSync(S.dir)) { console.log('skip  ' + S.name + ': ' + S.dir + ' not here'); continue; }
  const files = fs.readdirSync(S.dir).filter(f => !f.startsWith('._') && /\.(mp4|mov)$/i.test(f)).sort(), times = {};
  if (S.tsv && fs.existsSync(S.tsv)) fs.readFileSync(S.tsv, 'utf8').trim().split('\n').forEach(l => { const [id, t] = l.split('\t').length > 1 ? l.split('\t') : l.split(/\s+/); times[id] = Date.parse(t); });
  const shots = [];
  for (const f of files) { process.stdout.write('\r' + S.name + ' ' + f + '      '); const id = f.replace(/\.\w+$/, ''); shots.push({id, t:times[id] || 0, cam:'sony', mode:S.mode || 0, ...frames(path.join(S.dir, f))}); }
  console.log('');
  // neighbours in time: consecutive shots ≤ 120 s apart (or all pairs when the clips carry no time)
  const P = []; for (let i = 0; i + 1 < shots.length; i++) if (!shots[i].t || Math.abs(shots[i + 1].t - shots[i].t) <= 120e3) P.push([shots[i], shots[i + 1]]);
  const found = P.map(([a, b]) => { let best = []; for (const fa of [1, 2]) for (const fb of [1, 2]) { const m = pairs(a.large[fa], b.large[fb]); if (m.length > best.length) best = m.map(q => [fa, fb, ...q]); } return {a, b, m:best}; }).filter(x => x.m.length >= 6);
  const scoreWith = vals => avg(found.map(({a, b, m}) => { const La = vals[a.id] || {}, Lb = vals[b.id] || {}, sa = {}, sb = {};
    return avg(m.map(([fa, fb, xa, ya, xb, yb]) => { const ka = fa + ':' + JSON.stringify(La), kb = fb + ':' + JSON.stringify(Lb);
      const A = sa[ka] || (sa[ka] = show(a.large[fa], La, a.mode)), Bq = sb[kb] || (sb[kb] = show(b.large[fb], Lb, b.mode)); return de2000(lab(mean(A, xa, ya)), lab(mean(Bq, xb, yb))); })); }));
  const before = scoreWith({}), items = shots.map(s => ({id:s.id, t:s.t, cam:s.cam, s:C.gsStats(s.small, s.mode, {}), full:C.gsStats(s.small, s.mode, {})}));
  const refs = [...new Set([0, shots.length >> 1, shots.length - 1])].map(i => shots[i].id), per = {};
  for (const r of refs) {
    const {vals} = C.gsMatchPlan(items, r), after = scoreWith(vals);
    // the light kept: the neutral's warmth (log2 R/B) of every shot through its values, against the time of day
    const warm = shots.map(s => { const q = C.gsStats(s.small, s.mode, vals[s.id] || {}); return {t:s.t, w:q.a - q.c, n:q.n}; }).filter(x => x.n >= 6);
    const w0 = shots.map(s => { const q = C.gsStats(s.small, s.mode, {}); return {t:s.t, w:q.a - q.c, n:q.n}; }).filter(x => x.n >= 6);
    const slope = W2 => { if (W2.length < 3 || !W2[0].t) return null; const tm = avg(W2.map(x => x.t)), wm = avg(W2.map(x => x.w)); let n = 0, d = 0; W2.forEach(x => { n += (x.t - tm) * (x.w - wm); d += (x.t - tm) ** 2; }); return d ? n / d * 3600e3 : null; };
    const jitter = W2 => { if (W2.length < 3) return null; const s = W2.slice().sort((p, q) => p.t - q.t), r2 = []; for (let i = 1; i + 1 < s.length; i++) r2.push(Math.abs(s[i].w - (s[i - 1].w + s[i + 1].w) / 2)); return avg(r2); };
    per[r] = {after:+after.toFixed(2), warmthPerHour:{before:slope(w0), after:slope(warm)}, warmthJitter:{before:jitter(w0), after:jitter(warm)}, vals};
    console.log(S.name + ' ref ' + r + ': ΔE2000 matched regions ' + before.toFixed(2) + ' → ' + after.toFixed(2) + ' · warmth/h ' + (slope(w0) ?? '-') + ' → ' + (slope(warm) ?? '-') + ' · jitter ' + (jitter(w0) ?? '-') + ' → ' + (jitter(warm) ?? '-'));
  }
  report.sets[S.name] = {shots:shots.length, pairs:found.length, regions:found.reduce((a, x) => a + x.m.length, 0), before:+before.toFixed(2), refs:per};
}
fs.writeFileSync(path.join(OUT, 'match.json'), JSON.stringify(report, null, 1));
console.log('→ ' + path.join(OUT, 'match.json'));
