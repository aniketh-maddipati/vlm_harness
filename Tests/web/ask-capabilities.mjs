// What a photographer culling a wedding asks, family by family (ask-capabilities, 2026-12-03: "i need more features to ask
//   more varied things"): a 24-photo wedding card with the signals the Mac gives (EXIF: lens, focal length, aperture, shutter,
//   ISO, flash, body; Vision's tags, text and faces; the eyes pass's faces with eyes, yaw and smile; sharpness), and ~100 asks,
//   each with what the right answer is, worked out from the card itself (ask-capabilities.json: q, fam, want).
//   A Debug host without a model on the loopback: the grammar, Vision's tags and text, the eyes pass, the signals, and an
//   image match stand-in that finds the things a photo has (nouns only: "rings", "the cake"); no planner. Each ask is typed,
//   ⏎, scored, undone. Fails on any miss unless --score (prints the score per family, exits 0).
//   node Tests/web/ask-capabilities.mjs [--score] [--only <n>] [--fam <family>] [--json out.json]
import fs from 'fs'; import { createRequire } from 'module'; import os from 'os'; import path from 'path'; import { fileURLToPath } from 'url';
import { pw, open, deadline, tiff, Bridge } from './lib.mjs';

deadline('ask-capabilities.mjs', 900);
const here = path.dirname(fileURLToPath(import.meta.url)), FX = JSON.parse(fs.readFileSync(path.join(here, 'ask-capabilities.json'), 'utf8'));
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const score = process.argv.includes('--score'), only = arg('--only') != null ? +arg('--only') : null, fam = arg('--fam'), jsonOut = arg('--json');

// ——— the card: a wedding day, 14:05 to 20:45; the light goes at about 19:50
const L85 = 'FE 85mm F1.8', LZ = 'FE 24-70mm F2.8 GM II', LT = 'FE 70-200mm F2.8 GM OSS II', L35 = 'FE 35mm F1.4 GM', B2 = 'ILCE-7RM5';
// face: [area of the frame, eyes open (0.3 open, < 0.15 shut), yaw in degrees, smile 0 … 1]
const F = (a, eyes = 0.3, yaw = 0, smile = 0.2) => ({ a, eyes, yaw, smile });
export const CARD = [
  /* 0 */ { t: '14:05:00', lens: L85, fl: 85, f: 1.8, exp: [1, 250], iso: 400, tall: true, faces: [F(0.12, 0.32, 2, 0.9)], tags: ['people', 'adult', 'clothing', 'interior room'], hue: 0, mark: 'keep' },
  /* 1 */ { t: '14:05:01', lens: L85, fl: 85, f: 1.8, exp: [1, 250], iso: 400, tall: true, faces: [F(0.12, 0.06, 3, 0.8)], tags: ['people', 'adult', 'clothing', 'interior room'], hue: 0 },
  /* 2 */ { t: '14:05:02', lens: L85, fl: 85, f: 1.8, exp: [1, 250], iso: 400, tall: true, faces: [F(0.11, 0.3, 45, 0.1)], tags: ['people', 'adult', 'clothing', 'interior room'], hue: 0, mark: 'out' },
  /* 3 */ { t: '14:20:00', lens: L85, fl: 85, f: 2.8, exp: [1, 200], iso: 800, faces: [], tags: ['jewelry', 'ring'], hue: 45 },
  /* 4 */ { t: '14:40:00', lens: L35, fl: 35, f: 2, exp: [1, 320], iso: 400, faces: [], tags: ['flower', 'plant', 'bouquet'], hue: 320 },
  /* 5 */ { t: '15:30:00', lens: LZ, fl: 24, f: 4, exp: [1, 160], iso: 1600, faces: [F(0.002), F(0.002), F(0.002), F(0.002), F(0.002), F(0.002)], tags: ['people', 'crowd', 'interior room'], hue: 30 },
  /* 6 */ { t: '15:31:00', lens: LT, fl: 135, f: 2.8, exp: [1, 250], iso: 1600, faces: [F(0.02, 0.3, 5, 0.85), F(0.02, 0.3, -5, 0.8)], tags: ['people', 'adult', 'interior room'], hue: 30, mark: 'keep' },
  /* 7 */ { t: '15:45:00', lens: LT, fl: 200, f: 2.8, exp: [1, 500], iso: 2000, faces: [F(0.03, 0.2, 70, 0.3), F(0.03, 0.2, -70, 0.3)], tags: ['people', 'adult', 'interior room'], hue: 30 },
  /* 8 */ { t: '16:30:00', lens: LZ, fl: 35, f: 5.6, exp: [1, 250], iso: 200, body: B2, faces: Array.from({ length: 12 }, () => F(0.006, 0.3, 0, 0.7)), tags: ['people', 'crowd', 'outdoor'], hue: 100 },
  /* 9 */ { t: '16:30:04', lens: LZ, fl: 35, f: 5.6, exp: [1, 250], iso: 200, body: B2, faces: Array.from({ length: 12 }, (_, i) => F(0.006, i ? 0.3 : 0.05, 0, 0.5)), tags: ['people', 'crowd', 'outdoor'], hue: 100 },
  /* 10 */ { t: '17:00:00', lens: L85, fl: 85, f: 2, exp: [1, 500], iso: 200, faces: [F(0.03, 0.3, 10, 0.75), F(0.025, 0.3, -15, 0.2)], tags: ['child', 'people', 'outdoor'], hue: 100 },
  /* 11 */ { t: '17:30:00', lens: LZ, fl: 24, f: 8, exp: [1, 250], iso: 100, faces: [], tags: ['building', 'structure', 'sky', 'outdoor'], text: ['the', 'grand', 'hotel'], hue: 210 },
  /* 12 */ { t: '18:00:00', lens: L85, fl: 85, f: 1.8, exp: [1, 1000], iso: 100, tall: true, faces: [F(0.06, 0.3, 0, 0.95), F(0.05, 0.3, 8, 0.9)], tags: ['people', 'adult', 'outdoor'], hue: 0, mark: 'maybe' },
  /* 13 */ { t: '18:45:00', lens: L85, fl: 85, f: 1.8, exp: [1, 800], iso: 100, faces: [F(0.03, 0.3, 12, 0.6), F(0.03, 0.3, -10, 0.5)], tags: ['people', 'adult', 'sky', 'outdoor'], hue: 30, mark: 'keep' },
  /* 14 */ { t: '19:05:00', lens: L85, fl: 85, f: 2, exp: [1, 400], iso: 200, faces: [F(0.06, 0.3, 25, 0.2)], tags: ['people', 'adult', 'sky', 'outdoor'], hue: 30 },
  /* 15 */ { t: '19:25:00', lens: LZ, fl: 24, f: 8, exp: [1, 60], iso: 100, faces: [], tags: ['sky', 'sunset_sunrise', 'outdoor'], hue: 25 },
  /* 16 */ { t: '19:50:00', lens: LZ, fl: 24, f: 2.8, exp: [1, 30], iso: 3200, faces: [], tags: ['building', 'structure', 'outdoor'], hue: 225, dim: true },
  /* 17 */ { t: '20:10:00', lens: L35, fl: 35, f: 1.4, exp: [1, 60], iso: 6400, flash: true, faces: [F(0.01, 0.3, 5, 0.8), F(0.01, 0.3, 30, 0.8), F(0.01, 0.3, -10, 0.6)], tags: ['people', 'adult', 'party'], hue: 280 },
  /* 18 */ { t: '20:10:01', lens: L35, fl: 35, f: 1.4, exp: [1, 15], iso: 12800, faces: [F(0.01, 0.3, 5, 0.7), F(0.01, 0.3, 30, 0.7), F(0.01, 0.3, -10, 0.6)], tags: ['people', 'adult', 'party'], hue: 280, soft: true },
  /* 19 */ { t: '20:20:00', lens: L35, fl: 35, f: 2, exp: [1, 100], iso: 3200, flash: true, faces: [], tags: ['food', 'dish'], hue: 40 },
  /* 20 */ { t: '20:25:00', lens: L35, fl: 35, f: 2.8, exp: [1, 100], iso: 3200, faces: [], tags: ['food', 'cake', 'dessert'], hue: 50 },
  /* 21 */ { t: '20:30:00', lens: LT, fl: 200, f: 2.8, exp: [1, 200], iso: 6400, body: B2, faces: [F(0.02, 0.3, 20, 0.4)], tags: ['people', 'adult'], text: ['congratulations'], hue: 280 },
  /* 22 */ { t: '20:40:00', lens: L35, fl: 35, f: 1.4, exp: [1, 50], iso: 12800, body: B2, faces: [], tags: ['people'], hue: 280, dark: true },
  /* 23 */ { t: '20:45:00', lens: LZ, fl: 24, f: 2.8, exp: [1, 125], iso: 6400, faces: [F(0.015, 0.3, 5, 0.9), F(0.015, 0.3, -5, 0.85)], tags: ['people', 'adult', 'fireworks'], hue: 35 }
];
// what an image match finds (SigLIP on the Mac): the things in each photo, by name; never an attribute ("smiling", "backlit")
const NOUN = { ring: [3], rings: [3], jewelry: [3], flowers: [4], flower: [4], bouquet: [4], cake: [20], food: [19, 20], dessert: [20], venue: [11, 16], hotel: [11],
  sunset: [15], sparklers: [23], fireworks: [23], dance: [17, 18], dancing: [17, 18], 'dance floor': [17, 18, 22], speech: [21], toast: [21], kiss: [7], bride: [0, 1, 2], couple: [6, 7, 12, 13],
  kids: [10], children: [10], family: [8, 9], formals: [8, 9], guests: [5, 8, 9], ceremony: [5, 6, 7], reception: [17, 18, 19, 20, 21, 22], details: [3, 4], building: [11, 16], view: [11, 15] };

const N = CARD.length, names = CARD.map((_, i) => 'DSC0' + (7001 + i) + '.ARW'), rel = i => 'Wedding/' + names[i];
const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askcap-')), dir = path.join(tmp, 'Wedding');
fs.mkdirSync(dir, { recursive: true });
const p0 = await browser.newPage();
const jpegs = (await p0.evaluate(card => card.map((c, i) => { const cv = document.createElement('canvas'); cv.width = 640; cv.height = 427; const x = cv.getContext('2d');
  const L = c.dark ? 3 : c.dim ? 14 : 42, S = 55;
  x.fillStyle = `hsl(${c.hue},${S}%,${L}%)`; x.fillRect(0, 0, 640, 427);
  if (c.soft) x.filter = 'blur(6px)';
  for (let k = 0; k < 50; k++) { x.fillStyle = `hsl(${(c.hue + (k % 5) * 6) % 360},${S}%,${Math.max(1, L + ((k * 7) % 30) - 15)}%)`; x.fillRect((k * 53 + i * 11) % 600, (k * 31) % 400, 18 + (k % 5) * 6, 18 + (k % 3) * 9); }
  return cv.toDataURL('image/jpeg', 0.9).split(',')[1]; }), CARD)).map(b => Buffer.from(b, 'base64')); await p0.close();
CARD.forEach((c, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:06:20 ' + c.t, jpeg: jpegs[i], model: c.body || 'ILCE-7M4', lens: c.lens, fl: [c.fl, 1], fnum: [Math.round(c.f * 10), 10], exp: c.exp, iso: c.iso, flash: c.flash ? 1 : 16, orient: c.tall ? 6 : 1 })));

const bridge = new Bridge();
bridge.tags = {}; bridge.eyes = {}; bridge.sharpOf = {};
CARD.forEach((c, i) => {
  bridge.tags[rel(i)] = { labels: c.tags, faces: c.faces.length, text: c.text || [] };
  bridge.eyes[rel(i)] = c.faces.map((f, k) => { const s = Math.sqrt(f.a); return { box: [Math.min(0.9, 0.1 + k * 0.07), 0.2, s, s], eyes: f.eyes, quality: 0.6, yaw: f.yaw, roll: 0, smile: f.smile }; });
  bridge.sharpOf[rel(i)] = c.soft ? 0.12 : 0.82;
});
bridge.siglip = {};
for (let i = 0; i < N; i++) bridge.siglip[rel(i)] = new Proxy({}, { get: (_, q) => { if (typeof q !== 'string') return undefined; const t = q.toLowerCase();
  return Object.entries(NOUN).some(([w, ids]) => ids.includes(i) && new RegExp('\\b' + w + '\\b').test(t)) ? 0.3 : 0.001; } });
// what SetsBridge seconds beside the image (Vision's sure labels): the photos whose labels the asked word names (the line's own scene words: indoors → interior room)
const SCENE = createRequire(import.meta.url)(path.join(here, '../../design/handoff/lumina-cull/lumina-ask.js')).WORDS.scene;
bridge.siglipAlso = new Proxy({}, { get: (_, q) => { if (typeof q !== 'string') return undefined; const ws = q.toLowerCase().split(/\s+/), L = new Set(ws.flatMap(w => SCENE[w] || SCENE[w.replace(/s$/, '')] || [w, w.replace(/s$/, '')]));
  return CARD.map((c, i) => c.tags.some(t => L.has(t)) ? rel(i) : null).filter(Boolean); } });

const { ctx, page, errors } = await open(browser, bridge, { ask: true, config: { debug: true, loopback: false } });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
await page.waitForFunction(() => Object.keys(__lumina.logic()._tg || {}).length > 0, null, { timeout: 15000 }).catch(() => {});
await page.waitForFunction(() => { const C = __lumina.logic()._cvC; return C && C.ey && !C.ey.running; }, null, { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(800);
const L = (f, a) => page.evaluate(f, a);
const idx = await L(nm => { const l = __lumina.logic(), o = {}; l.data.order.forEach(id => { const p = l.data.byId[id]; o[id] = nm.findIndex(n => p.path && p.path.endsWith(n)); }); return o; }, names);
const idOf = {}; for (const [id, i] of Object.entries(idx)) idOf[i] = id;
const marks0 = {}; CARD.forEach((c, i) => { if (c.mark) marks0[idOf[i]] = c.mark; });
const setMarks = () => L(m => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null, marks: m, flags: {} }); }, marks0);
await setMarks(); await page.waitForTimeout(300);
await page.waitForFunction(() => { __lumina.logic().askMReady(); return __lumina.logic()._amR && __lumina.logic()._amR.ok; }, null, { timeout: 15000 }).catch(() => {});
const ix = ids => ids == null ? null : ids.map(id => idx[id]);
const look = () => L(() => { const l = __lumina.logic(), s = l.state, a = s.ask, c = window.luminaCanvas, cur = c && c.current ? c.current() : null, q = x => document.querySelector('[data-lumina="' + x + '"]');
  const st = l.cvNow ? l.cvNow() : null, band = st && st.bands ? st.bands.find(b => !b.rest && !b.quiet) : null;   /* a find shown as a split: the found band (cvRule), never hidden */
  return { why: a ? a.why || '' : '', rep: a && a.done ? a.done.report || '' : '', say: q('ask-say') ? q('ask-say').textContent : '', ids: cur && cur.ids ? cur.ids : band ? band.ids.slice() : null, nb: st && st.bands ? st.bands.length : 0, by: cur ? cur.groupBy : null,
    order: cur ? cur.orderBy || (cur.newest ? 'newest' : null) : null, bands: cur && cur.bands ? cur.bands : null, split: cur ? cur.split : null, kept: l.kept(), marks: s.marks }; });
const reset = async u0 => { for (let k = 0; k < 6; k++) { const u = await L(() => __lumina.logic().state.undo.length); if (u <= u0) break; await L(() => __lumina.logic().undo()); await page.waitForTimeout(200); }
  await L(() => { const el = document.activeElement; if (el) el.blur(); }); await page.keyboard.press('Escape'); await page.waitForTimeout(120); await page.keyboard.press('Escape');
  await L(() => { const l = __lumina.logic(); if (window.luminaCanvas) window.luminaCanvas.home(); l.setState({ ask: null, askView: null, askCv: 0 }); }); await setMarks(); await page.waitForTimeout(200); };
const ask = async q => { await page.keyboard.press('Slash'); await page.waitForTimeout(120); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace');
  await page.keyboard.type(q, { delay: 4 }); await page.waitForTimeout(350);
  await page.waitForFunction(() => { const l = __lumina.logic(), a = l.state.ask; let M = null; try { const Q = a && l.askQ(l.askEff(a.q)); M = Q && (l.askMatchOf(Q) || l.askMatchOf(Q, true)); } catch (_) {} return !M || !M.busy; }, null, { timeout: 6000 }).catch(() => {});
  const typing = await L(() => { const e = document.querySelector('[data-lumina="ask-say"]'); return e ? e.textContent : ''; });
  await page.keyboard.press('Enter'); await page.waitForTimeout(700);
  await page.waitForFunction(() => { const a = __lumina.logic().state.ask; return !a || !/looking for|loading…|reading…/.test(a.why || ''); }, null, { timeout: 6000 }).catch(() => {});
  await page.waitForTimeout(250); return typing; };

// the truth, from the card: a want's "where" names a test on a photo's card entry
const big = c => c.faces.filter(f => f.a >= 0.004).sort((a, b) => b.a - a.a)[0] || null;
const T = {
  people: c => c.faces.length > 0 || c.tags.includes('people'), nopeople: c => !(c.faces.length > 0 || c.tags.includes('people')),
  faces1: c => c.faces.length === 1, faces2: c => c.faces.length === 2, faces3: c => c.faces.length === 3, group: c => c.faces.length >= 5, faces5plus: c => c.faces.length > 5,
  shut: c => c.faces.some(f => f.a >= 0.004 && f.eyes < 0.15), open: c => !!big(c) && c.faces.filter(f => f.a >= 0.004).every(f => f.eyes >= 0.15),
  camera: c => !!big(c) && Math.abs(big(c).yaw) <= 20, away: c => !!big(c) && Math.abs(big(c).yaw) > 30,
  smile: c => !!big(c) && big(c).smile >= 0.6, nosmile: c => !!big(c) && big(c).smile < 0.6,
  closeup: c => !!big(c) && big(c).a >= 0.05,
  wideangle: c => c.fl <= 28, tele: c => c.fl >= 100, fl85: c => c.fl === 85, f18: c => c.f === 1.8, f8: c => c.f === 8,
  wideopen: c => { const m = /F(\d+(?:\.\d+)?)/.exec(c.lens); return !!m && Math.abs(c.f - +m[1]) < 0.05; }, stopped: c => c.f >= 5.6,
  slow: c => c.exp[1] / c.exp[0] <= 30, highiso: c => c.iso >= 6400, lowiso: c => c.iso <= 200, flash: c => !!c.flash, noflash: c => !c.flash,
  b2: c => c.body === B2, lensT: c => c.lens === LT, lens85: c => c.lens === L85,
  soft: c => !!c.soft, sharp: c => !c.soft, dark: c => !!c.dark, darkish: c => !!c.dark || !!c.dim,
  tall: c => !!c.tall, wide: c => !c.tall,
  golden: c => c.t >= '18:40' && c.t < '19:50', blue: c => c.t >= '19:40' && c.t < '20:05', last: c => c.t >= '19:45', first10: c => c.t < '14:15', before3: c => c.t < '15:00',
  afternoon: c => c.t >= '15:00' && c.t < '18:00', evening: c => c.t >= '18:00',
  kept: c => c.mark === 'keep', out: c => c.mark === 'out', maybe: c => c.mark === 'maybe', unmarked: c => !c.mark, notkept: c => c.mark !== 'keep',
  burst: c => ['14:05', '16:30', '20:10'].includes(c.t.slice(0, 5)),
  red: c => c.hue === 0, pink: c => c.hue === 320, green: c => c.hue >= 90 && c.hue <= 150, warm: c => c.hue <= 50, cool: c => c.hue >= 200 && c.hue <= 240,
  words: c => !!(c.text && c.text.length), sky: c => c.tags.includes('sky'), outdoor: c => c.tags.includes('outdoor'), indoor: c => c.tags.includes('interior room')
};
const truth = w => { const ps = String(w).split(/\s*&\s*/).map(k => { const n = k.startsWith('!'), t = T[n ? k.slice(1) : k] || (x => (NOUN[k] || []).includes(CARD.indexOf(x))); if (!T[n ? k.slice(1) : k] && !NOUN[k]) throw new Error('no truth ' + k); return c => n ? !t(c) : t(c); });
  return CARD.map((c, i) => ps.every(p => p(c)) ? i : -1).filter(i => i >= 0); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sorted = a => a == null ? null : [...a].sort((x, y) => x - y);

const res = []; const u0 = await L(() => __lumina.logic().state.undo.length);
for (const [n, A] of FX.asks.entries()) {
  if (only != null && n !== only) continue; if (fam && A.fam !== fam) continue;
  if (A.after) { await ask(A.after); }
  if (process.env.ASKCAP_DBG) console.log(JSON.stringify(await L(q => { const l = __lumina.logic(), it = l.askItems(); let o = {}; try { o.quote = l.askQuote(q); o.tagQ = l.askTagQ(q, it); o.Q = l.askQ(q, it); o.item0 = it[0]; } catch (e) { o.err = String(e); } return o; }, A.q)).slice(0, 1500));
  const typing = await ask(A.q), o = await look(), shown = ix(o.ids), W = A.want, miss = [];
  const words = [o.why, o.rep, o.say, typing].join(' | ');
  if (W.where) { const t = truth(W.where), alts = [t].concat((W.or || []).map(truth)); if (!alts.some(x => same(x, sorted(shown)))) miss.push('shown ' + JSON.stringify(sorted(shown)) + ' want ' + JSON.stringify(t)); }
  if (W.all && ((shown && shown.length !== N) || /of what\?|can.t|not a step/.test(words))) miss.push('not everything: ' + (shown ? shown.length : 'home') + ' · ' + words.slice(0, 80));
  if (W.first) { const t = truth(W.first); if (!shown || !shown.length || !t.includes(shown[0]) || !o.order) miss.push('order ' + (o.order || 'none') + ' first ' + (shown ? shown.slice(0, 3) : null) + ' want one of ' + JSON.stringify(t)); }
  if (W.order && o.order !== W.order) miss.push('order ' + o.order);
  if (W.group && !(o.by || o.nb > 1 || o.split)) miss.push('no group');
  if (W.groupBy && o.by !== W.groupBy) miss.push('group ' + o.by);
  if (W.say && !new RegExp(W.say, 'i').test(words)) miss.push('says ' + JSON.stringify(words.slice(0, 140)));
  if (W.keptMore && !(o.kept.length > 3)) miss.push('kept ' + o.kept.length);
  if (/is not a word it knows/.test(words)) miss.push('"not a word it knows"');
  res.push({ n, q: A.q, fam: A.fam, ok: !miss.length, gap: !!A.gap, miss, said: (o.rep || o.why || typing).slice(0, 140), shown: sorted(shown), order: o.order });
  console.log((miss.length ? (A.gap ? 'gap  ' : 'FAIL ') : 'ok   ') + String(n).padStart(3) + ' ' + A.fam.padEnd(12) + A.q.padEnd(48) + (miss.length ? miss.join('; ') + '  ← ' : '') + (o.rep || o.why || typing).slice(0, 100));
  await reset(u0);
}
const pass = res.filter(r => r.ok).length, by = {}; res.forEach(r => { const b = by[r.fam] = by[r.fam] || [0, 0]; b[1]++; if (r.ok) b[0]++; });
console.log('\nscore ' + pass + ' / ' + res.length + ' (' + Math.round(100 * pass / Math.max(1, res.length)) + ' %)  ' + Object.entries(by).map(([k, [a, b]]) => k + ' ' + a + '/' + b).join(' · '));
if (errors.length) console.log('page errors: ' + JSON.stringify(errors.slice(0, 3)));
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ pass, total: res.length, by, res }, null, 1));
await ctx.close(); await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
const gaps = res.filter(r => r.gap && !r.ok).length, closed = res.filter(r => r.gap && r.ok).map(r => r.q); // known gaps (want.gap in the JSON): scored and listed, never a red; one that now works says so
if (gaps) console.log(gaps + ' known gap' + (gaps > 1 ? 's' : '') + ' still open (gap in ask-capabilities.json)'); if (closed.length) console.log('gap closed, take its gap flag out: ' + JSON.stringify(closed));
process.exit(score ? 0 : res.every(r => r.ok || r.gap) && !errors.length ? 0 : 1);
