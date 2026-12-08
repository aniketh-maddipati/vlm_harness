// Made-up shoots for Skim's ask line, and the page's own reader over them. Nothing here is a real shoot: every clip is drawn from a seed.
//   shoot(seed) → {seed, facts, items}      reader(items) → {A, items, ctx, read(q, env), brief}      FIXED: the shoot brief-eval.mjs measured on (2026-12-07)
import { createRequire } from 'node:module'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const A = createRequire(import.meta.url)(path.join(HERE, '../../design/handoff/lumina-cull/lumina-ask.js')).surface('skim');
export const rng = seed => { let a = (seed >>> 0) || 1; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
export const pick = (r, L) => L[Math.floor(r() * L.length)];
const wpick = (r, W) => { let x = r() * W.reduce((a, w) => a + w[1], 0); for (const w of W) { if ((x -= w[1]) < 0) return w[0]; } return W[0][0]; };

export function shoot(seed) {
  const r = rng(seed * 7919 + 13), n = wpick(r, [[6 + Math.floor(r() * 10), 2], [16 + Math.floor(r() * 30), 5], [46 + Math.floor(r() * 60), 3]]);
  const days = wpick(r, [[1, 3], [2, 4], [3, 2], [4, 1], [5, 1]]), len = wpick(r, [['short', 2], ['mixed', 5], ['long', 3], ['flat', 1]]);
  const rough = wpick(r, [['none', 1], ['clean', 3], ['some', 4], ['rough', 2]]), P = {none:0, clean:0.06, some:0.18, rough:0.38}[rough];
  const log = wpick(r, [['S-Log3', 4], ['none', 3], ['mixed', 2], [null, 1]]), rate = pick(r, [23.976, 23.976, 25, 29.97]);
  const marks = wpick(r, [['none', 3], ['few', 3], ['mixed', 3], ['most', 1]]), slow = r() < 0.5, tall = r() < 0.3, takes = r() < 0.35, measured = r() < 0.9;
  const dur = () => len === 'short' ? 1 + Math.floor(r() * 11) : len === 'flat' ? 9 + Math.floor(r() * 3) : len === 'mixed' ? 2 + Math.floor(Math.pow(r(), 2) * 45) : 5 + Math.floor(Math.pow(r(), 2.5) * 320);
  const items = [], y = 2026, mo = Math.floor(r() * 12), d0 = 1 + Math.floor(r() * 20); let tk = 0;
  for (let id = 0; id < n; id++) { const day = Math.min(days - 1, Math.floor(id * days / n)), du = dur(), m = measured || r() < 0.6;
    const soft = r() < P, dark = r() < P * 0.6, bright = !dark && r() < P * 0.4, shaky = r() < P * 0.9, acc = r() < P * 0.3 ? pick(r, ['under 2 s', 'dark', 'blurred', 'dark and blurred']) : false, vert = tall && r() < 0.25;
    const mk = marks === 'none' ? null : marks === 'few' ? (r() < 0.12 ? 'keep' : null) : marks === 'mixed' ? wpick(r, [[null, 5], ['keep', 2], ['maybe', 1], ['cut', 2]]) : wpick(r, [[null, 1], ['keep', 4], ['maybe', 1], ['cut', 3]]);
    const g = log === 'mixed' ? pick(r, ['S-Log3', 'none']) : log;
    const it = {id, date:new Date(y, mo, d0 + day, 7 + Math.floor((id * days / n - day) * 12), id % 60).getTime(), mark:mk, dur:acc === 'under 2 s' ? 1 : du, fps:slow && r() < 0.15 ? rate * (r() < 0.5 ? 4 : 5) : rate, w:vert ? 2160 : 3840, h:vert ? 3840 : 2160, tall:vert, bytes:du * 1e6, measured:m, gamma:g,
      sharp:m ? (soft ? 0.05 + r() * 0.28 : 0.38 + r() * 0.6) : null, ev:m ? (dark ? -1 - r() * 1.5 : bright ? 1 + r() : -0.6 + r() * 1.2) : null, shake:m ? (shaky ? 1 + r() * 2 : r() * 0.6) : null, motion:m && shaky ? 'shake' : null, fix:m ? (shaky ? pick(r, ['steady', 'calmer', 'no']) : 'none') : null,
      crush:m ? (r() < P * 0.5 ? 6 + r() * 20 : r() * 3) : null, pan:m ? (r() < 0.08 ? 60 + r() * 60 : r() * 40) : null, accidental:m ? acc : null, take:false};
    items.push(it); }
  if (takes) for (let i = 0; i + 2 < n; i += 5 + Math.floor(r() * 9)) { const k = 2 + Math.floor(r() * 2), best = Math.floor(r() * k); tk++; for (let j = 0; j < k && i + j < n; j++) items[i + j].take = {k:tk, n:k, best:j === best}; }
  return {seed, facts:{n, days, len, rough, log, marks, slow, tall, takes, measured, rate}, items};
}
// the shoot brief-eval.mjs measured on, clip for clip
export function fixed() { const D = [2,3,8,14,12,6,3,20,6,9,4,15,2,7,11,5,18,4,9,3,13,6,2,16,31,37,4,9,22,5,12,7,28,6];
  return {seed:'fixed', facts:{n:34, days:2, rate:23.976}, items:D.map((dur, id) => ({id, date:new Date(2026, 10, id < 20 ? 14 : 15, 7 + (id % 12), id).getTime(), mark:id === 3 || id === 7 ? 'keep' : null, dur, fps:id % 9 === 0 ? 119.88 : 23.976, w:3840, h:2160, bytes:dur * 1e6, measured:true,
    sharp:[0.2, 0.5, 0.8, 0.3, 0.6, 0.9][id % 6], ev:[-1.5, 0, 0.4, 1.2, 0, -0.2][id % 6], shake:id % 5 === 1 ? 0.6 : 0.1, motion:id % 5 === 1 ? 'shake' : null, crush:id % 6 === 0 ? 12 : 1, pan:10, accidental:id % 11 === 0 ? 'dark' : false, take:false}))}; }
export function reader(sh) { const items = sh.items, ctx = A.context(items, {rate:sh.facts.rate || 23.976, sharpAt:0.35}), read = (q, env) => { try { return A.loose(q, items, ctx, env || {cur:0}); } catch (e) { return null; } };
  return {A, items, ctx, read, brief:A.brief(items, ctx, read)}; }
