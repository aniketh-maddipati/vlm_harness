// Slice 4 of Skim's grade panel (docs/video/SLIDERS.md): how close do short asks get to a real grade? Uday's Saratoga edit
// (S-Log3 ProRes and his graded export, aligned frames, the sliders worker's `reach` frames and masks: uday_px.py) is the
// target. For each ask the page's own rules path (gsPlan → gsCands, its LOOK block) gives three candidates; each is rendered
// with the page's own preview maths (lkPreview, S-Log3 → Rec.709, mode 1) and scored ΔE2000 against his grade on frames of
// that shot. Reported per shot: the base (no look), the best of the three for one ask, the best ask for the shot (what trying
// a few asks gets), and one ask for the whole film; next to the sliders worker's reach (every slider fitted to the shot).
//
//   ~/LuminaEvidence/venv-parity/bin/python Tools/videoeval/grade/uday_px.py     # once: the pixel sample (private, evidence only)
//   node Tools/videoeval/grade/uday.mjs [--px file] [--every 3]
// Numbers only, to ~/LuminaEvidence/videoeval/grade-ask/<date>/uday.json. His footage is measured, never copied.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const src = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-skim/Lumina Skim v3.dc.html'), 'utf8');
const C = new Function('class Component {\n' + src.slice(src.indexOf('// LOOK-BEGIN'), src.indexOf('// LOOK-END')) + '\n}\nreturn Component;')();
const args = process.argv.slice(2), arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const EV = path.join(os.homedir(), 'LuminaEvidence/videoeval/grade-ask');
const day = fs.readdirSync(EV).filter(d => /^\d{4}-/.test(d) && fs.existsSync(path.join(EV, d, 'uday-px.f32'))).sort().pop();
const PX = arg('--px', day && path.join(EV, day, 'uday-px.f32')), every = +arg('--every', 3);
if (!PX || !fs.existsSync(PX)) { console.log('no pixel sample: run uday_px.py first'); process.exit(2); }
const OUT = path.join(EV, new Date().toISOString().slice(0, 10)); fs.mkdirSync(OUT, {recursive:true});

const R = new Float32Array(fs.readFileSync(PX).buffer.slice(0)), N = R.length / 8;
// the asks a person might type for a warm, filmic edit like his, and plain ones (short: one or two words)
const ASKS = ['warm', 'cool', 'golden', 'calm', 'soft', 'crisp', 'bright', 'dark', 'punchy', 'flat', 'faded', 'filmic', 'moody', 'clean',
  'teal and orange', 'golden, calm', 'warm, punchy', 'filmic, warm', 'moody, warm', 'faded, warm', 'less teal in the shadows', 'more orange in the highlights'];

// display (sRGB) → Lab D65 → ΔE2000
const dec = v => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
const lab = (r, g, b) => { const R_ = dec(Math.max(0, Math.min(1, r))), G = dec(Math.max(0, Math.min(1, g))), B = dec(Math.max(0, Math.min(1, b)));
  const X = (0.4124 * R_ + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R_ + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R_ + 0.1192 * G + 0.9505 * B) / 1.08883;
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
const q = (a, p) => { const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const med = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

// pixels by shot (every `every`-th of the sample), with his grade in Lab once
const shots = new Map();
for (let i = 0; i < N; i += every) { const o = i * 8, k = R[o]; if (!shots.has(k)) shots.set(k, {og:[], tgt:[]});
  const s = shots.get(k); s.og.push([R[o + 2], R[o + 3], R[o + 4]]); s.tgt.push(lab(R[o + 5], R[o + 6], R[o + 7])); }
const score = (s, L) => { const d = new Float64Array(s.og.length); for (let i = 0; i < d.length; i++) { const p = C.lkPreview(s.og[i], L, 1); d[i] = de2000(lab(p[0], p[1], p[2]), s.tgt[i]); } return [q(d, 0.5), q(d, 0.95)]; };

const cands = Object.fromEntries(ASKS.map(a => [a, C.gsCands(C.gsPlan(a), {}, null)]));
const per = {}, t0 = Date.now();
for (const [k, s] of [...shots].sort((a, b) => a[0] - b[0])) {
  const row = {px:s.og.length, base:score(s, {}), asks:{}};
  for (const a of ASKS) { const sc = cands[a].map(c => ({t:c.t, d:score(s, c.L)})); const best = sc.reduce((x, y) => y.d[0] < x.d[0] ? y : x); row.asks[a] = {best:best.t, d:best.d, all:sc.map(x => [x.t, +x.d[0].toFixed(2)])}; }
  const ba = Object.entries(row.asks).reduce((x, y) => y[1].d[0] < x[1].d[0] ? y : x); row.bestAsk = {ask:ba[0], chip:ba[1].best, d:ba[1].d};
  per[k + 1] = row;
  console.log('shot ' + (k + 1) + ': base ' + row.base[0].toFixed(2) + ' · best ask "' + ba[0] + '" (' + ba[1].best + ') ' + ba[1].d[0].toFixed(2) + ' / p95 ' + ba[1].d[1].toFixed(2) + '  (' + ((Date.now() - t0) / 1000).toFixed(0) + ' s)');
}
const S = Object.values(per);
// one ask for the whole film: the ask whose best-of-3 has the lowest median over shots
const film = ASKS.map(a => [a, med(S.map(r => r.asks[a].d[0])), med(S.map(r => r.asks[a].d[1]))]).sort((x, y) => x[1] - y[1]);
// the sliders worker's reach, where it has run (reach-shot-<n>.json or its log)
const RD = path.join(os.homedir(), 'LuminaEvidence/videoeval/sliders'), reach = {};
for (const d of fs.existsSync(RD) ? fs.readdirSync(RD).filter(x => /^\d{4}-/.test(x)).sort() : []) {
  for (const f of fs.readdirSync(path.join(RD, d))) { let m = /^reach-shot-(\d+)\.json$/.exec(f); if (m) { const j = JSON.parse(fs.readFileSync(path.join(RD, d, f), 'utf8')); reach[m[1]] = {base:j.base[0], core10:j['shot core10'][0], all:j['shot all sliders'][0], shared:j.shared[0]}; } }
  const lg = path.join(RD, d, 'reach.log'); if (fs.existsSync(lg)) for (const l of fs.readFileSync(lg, 'utf8').split('\n')) { const m = /shot (\d+): base ([\d.]+) · shared ([\d.]+) .* shot core10 ([\d.]+) · shot all sliders ([\d.]+)/.exec(l); if (m && !reach[m[1]]) reach[m[1]] = {base:+m[2], shared:+m[3], core10:+m[4], all:+m[5]}; }
}
const out = {date:new Date().toISOString(), note:'ΔE2000 median / p95 per shot vs Uday\'s grade; candidates = the page\'s gsPlan → gsCands (rules path), rendered by its lkPreview (S-Log3 → Rec.709); best of three chips per ask. reach = the sliders worker\'s fits (native maths, every slider fitted to the shot: an upper bound for slider positions, not an ask).',
  px:PX, every, shots:S.length,
  median_over_shots:{base:+med(S.map(r => r.base[0])).toFixed(2), best_ask_per_shot:+med(S.map(r => r.bestAsk.d[0])).toFixed(2), one_ask_for_the_film:{ask:film[0][0], median:+film[0][1].toFixed(2), p95:+film[0][2].toFixed(2)}},
  film_asks:film.map(([a, m, p]) => ({ask:a, median:+m.toFixed(2), p95:+p.toFixed(2)})), reach, per_shot:per};
fs.writeFileSync(path.join(OUT, 'uday.json'), JSON.stringify(out, null, 1));
console.log('median over ' + S.length + ' shots: base ' + out.median_over_shots.base + ' · best ask per shot ' + out.median_over_shots.best_ask_per_shot + ' · one ask for the film "' + film[0][0] + '" ' + film[0][1].toFixed(2));
console.log('film asks: ' + film.slice(0, 6).map(([a, m]) => a + ' ' + m.toFixed(2)).join(' · '));
if (Object.keys(reach).length) console.log('reach (sliders worker): ' + Object.entries(reach).map(([k, r]) => 'shot ' + k + ' all sliders ' + r.all).join(' · '));
console.log('→ ' + path.join(OUT, 'uday.json'));
