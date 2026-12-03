#!/usr/bin/env node
// Generates sample-ai.json and matching valid JPEG stills in <outDir>/uploads/ for Lumina's
// lumina-beta.pages.dev web preview, aligned 1:1 with LuminaV4.sample() (107 frames, 9 rows).
// Preview-only build helper: never bundled into the Mac app.
import { execFileSync } from 'child_process';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const outDir = path.resolve(process.argv[2] || '/tmp/lumina-beta-site/public');
const skipUploads = process.argv.includes('--no-uploads');
const skipAi = process.argv.includes('--no-ai');

// Load LuminaV4.sample() verbatim from design/handoff/lumina-cull/lumina-v4-data.js
const dataSrc = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-cull/lumina-v4-data.js'), 'utf8');
const sandbox = {};
new Function('window', dataSrc)(sandbox);
const sample = sandbox.LuminaV4.sample();

// Map each of the 9 sample rows (detected by time/lens transitions matching sample() rows) to a rich scene.
// Row boundaries in LuminaV4.sample():
//  0: 0..10  (11 frames, 24mm f/2 ISO 200)   - Coastal harbor & sailboats
//  1: 11..47 (37 frames, 24mm f/2 ISO 200)   - City skyline & downtown street (incl. red car)
//  2: 48..55 (8 frames,  85mm f/2 ISO 200)   - Street portraits & people (incl. 1 eyes-shut frame)
//  3: 56..62 (7 frames,  85mm f/2.8 portrait + 3-frame bracket) - Editorial portraits & architecture
//  4: 63..79 (17 frames, 85mm f/4 ISO 100 two bodies) - Clock tower & plaza (with COFFEE / EXIT signs)
//  5: 80..88 (9 frames,  24mm f/1.4 ISO 400, 1 dark frame) - Golden hour bridge & sunset water
//  6: 89..97 (9 frames,  24mm f/1.4 ISO 3200, 1 nopv) - Night street & neon signs
//  7: 98..103 (6 frames, 24mm f/1.4 ISO 3200) - Night market & food stalls
//  8: 104..106 (3 frames, iPhone 15 Pro DNG)  - Cafe coffee & pastries (BAKERY sign)
const ROW_SPANS = [
  { start: 0, end: 10, id: 'harbor', name: 'Coastal harbor & boats', palette: ['#204c7c', '#68a4d4', '#e8dfd1', '#c85a32'],
    labels: ['boat', 'boats', 'water', 'sky', 'blue sky', 'outdoor', 'harbor', 'reflection'], faces: 0, text: [], sky: 'blue', warmth: -0.15 },
  { start: 11, end: 47, id: 'skyline', name: 'City skyline & street', palette: ['#2f4968', '#7999b8', '#444b54', '#c94038'],
    labels: ['cityscape', 'skyline', 'building', 'street', 'outdoor', 'sky', 'car', 'automobile'], faces: 0, text: [], sky: 'blue', warmth: 0.05 },
  { start: 48, end: 55, id: 'portraits', name: 'Street portraits', palette: ['#3b332c', '#7b6352', '#d9b59a', '#f2cf9b'],
    labels: ['people', 'person', 'portrait', 'portraits', 'outdoor', 'street'], faces: 1, text: [], sky: null, warmth: 0.28 },
  { start: 56, end: 62, id: 'editorial', name: 'Vertical editorial portraits', palette: ['#2c3742', '#647687', '#d8b79e', '#e9c89d'],
    labels: ['people', 'person', 'portrait', 'portraits', 'building', 'architecture', 'outdoor'], faces: 1, text: [], sky: 'grey', warmth: 0.18 },
  { start: 63, end: 79, id: 'tower', name: 'Clock tower & plaza', palette: ['#2a4d78', '#7baad6', '#8b7765', '#d9cab8'],
    labels: ['clock tower', 'tower', 'building', 'architecture', 'street', 'crowd', 'sky', 'sign', 'storefront'], faces: 2, text: ['COFFEE', 'EXIT'], sky: 'blue', warmth: 0.08 },
  { start: 80, end: 88, id: 'sunset', name: 'Golden hour bridge', palette: ['#2a1f3d', '#9e4743', '#e88b45', '#ffd180'],
    labels: ['sunset', 'golden hour', 'bridge', 'water', 'reflection', 'sky', 'warm sky', 'outdoor'], faces: 0, text: [], sky: 'warm', warmth: 0.62 },
  { start: 89, end: 97, id: 'night', name: 'Night street & neon', palette: ['#0c1021', '#1a2342', '#ff3d81', '#38e8ff'],
    labels: ['night', 'night street', 'street', 'neon', 'sign', 'storefront', 'car', 'light', 'lamppost', 'reflection'], faces: 0, text: ['OPEN', 'BAR'], sky: null, warmth: -0.25 },
  { start: 98, end: 103, id: 'market', name: 'Night market & food', palette: ['#16111c', '#3d2224', '#ff7b3a', '#ffd36b'],
    labels: ['night', 'crowd', 'people', 'food', 'street', 'neon', 'light', 'sign'], faces: 2, text: ['RAMEN'], sky: null, warmth: 0.45 },
  { start: 104, end: 106, id: 'cafe', name: 'Cafe coffee & bakery', palette: ['#2b1f1a', '#6b4c3b', '#c9a682', '#f0e2cf'],
    labels: ['coffee', 'food', 'dish', 'indoor', 'interior shop', 'sign', 'storefront'], faces: 0, text: ['BAKERY'], sky: null, warmth: 0.38 },
];

function sceneOf(idx) {
  return ROW_SPANS.find(r => idx >= r.start && idx <= r.end) || ROW_SPANS[0];
}

// Deterministic pseudo-random in [0, 1)
function prng(seed) {
  let x = (seed * 1664525 + 1013904223) >>> 0;
  return () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; };
}

// Build precomputed sample-ai.json
if (!skipAi) {
  const photos = {};
  const queryScores = {};
  const addScore = (term, photoPath, score, by = 'image') => {
    const k = term.toLowerCase();
    if (!queryScores[k]) queryScores[k] = { scores: {}, by: {} };
    const prev = queryScores[k].scores[photoPath] || 0;
    if (score > prev) {
      queryScores[k].scores[photoPath] = Number(score.toFixed(4));
      queryScores[k].by[photoPath] = by;
    }
  };

  sample.forEach((p, idx) => {
    const sc = sceneOf(idx);
    const rnd = prng(idx + 17);
    const sharpNorm = p.nopv ? 0 : Math.max(0.12, Math.min(0.97, (p.focus || 200) / 435));
    const isSoft = !p.nopv && sharpNorm < 0.38;
    const isDark = p.lum != null && p.lum < 0.12;
    const isBlown = (p.clip || 0) > 1.0;
    const isEyesShut = sc.id === 'portraits' && (idx === 50 || idx === 53);
    const isRedCar = (sc.id === 'skyline' && idx >= 11 && idx <= 20) || (sc.id === 'night' && idx >= 91 && idx <= 94);
    const isTextFrame = sc.text.length > 0 && idx % 3 === 0;

    const labels = [...sc.labels];
    if (isRedCar) labels.push('red car');
    if (sc.id === 'harbor' && idx % 2 === 0) labels.push('sailboat', 'sailing');
    if (sc.id === 'skyline' && idx >= 35) labels.push('trees', 'park');
    if (sc.id === 'sunset' && idx % 2 === 0) labels.push('silhouette');
    const uniqLabels = [...new Set(labels)];

    const text = isTextFrame ? sc.text.slice() : [];
    const faces = sc.faces;

    // Build LookSignals-compatible object for focus/blown/eyes/sky/exposure queries
    const subSharp = isSoft ? Number((0.18 + rnd() * 0.14).toFixed(3)) : Number(sharpNorm.toFixed(3));
    const frameSharp = isSoft ? Number(Math.min(0.85, subSharp + 0.36).toFixed(3)) : subSharp;
    const high = isBlown ? 0.18 : 0.004;
    const exposure = isDark ? -1.9 : (sc.id === 'night' || sc.id === 'market') ? -0.7 : 0.0;
    const frame = {
      sharp: frameSharp,
      peak: isSoft ? 0.002 : 0.48,
      detail: isSoft ? 0.015 : 0.075,
      exposure,
      headroom: isDark ? 2.1 : isBlown ? 0.02 : 0.35,
      high,
      hot: isBlown ? 0.22 : 0.01,
      low: isDark ? 0.19 : 0.01,
      streak: (p.exp || 0.004) >= 0.05 ? 0.55 : 0.08,
      angle: 0,
      area: 1,
      warmth: sc.warmth,
      colour: sc.id === 'night' || sc.id === 'sunset' ? 0.65 : 0.38,
      blue: sc.sky === 'blue' ? 0.42 : 0.04,
      blown: isBlown ? { there: 0.13, rebuild: 0.03, gone: 0.02 } : { there: 0, rebuild: 0, gone: 0 },
    };

    const things = [];
    if (faces > 0) {
      things.push({
        id: 'person-1', kind: 'person', box: [0.28, 0.16, 0.44, 0.78], area: 0.34,
        sharp: subSharp, lead: isSoft ? -0.8 : 0.45, peak: isSoft ? 0.001 : 0.52,
        detail: 0.06, exposure, headroom: frame.headroom, high, hot: frame.hot, low: frame.low,
        streak: frame.streak, angle: 0, edges: [], cut: 0, centre: [0.5, 0.55], offCentre: 0.05,
      });
      things.push({
        id: 'face-1', kind: 'face', of: 'person-1', box: [0.39, 0.2, 0.2, 0.24], area: 0.048,
        sharp: subSharp, lead: isSoft ? -0.7 : 0.5, peak: isSoft ? 0.001 : 0.45,
        detail: 0.07, exposure, headroom: frame.headroom, high, hot: frame.hot, low: frame.low,
        streak: frame.streak, angle: 0, quality: 0.85, eyes: isEyesShut ? 0.07 : 0.42,
      });
    } else if (!p.nopv) {
      things.push({
        id: 'subject', kind: 'subject', box: [0.22, 0.22, 0.56, 0.54], area: 0.30,
        sharp: subSharp, lead: isSoft ? -0.9 : 0.35, peak: isSoft ? 0.001 : 0.5,
        detail: 0.065, exposure, headroom: frame.headroom, high, hot: frame.hot, low: frame.low,
        streak: frame.streak, angle: 0, edges: [], cut: 0, centre: [0.5, 0.49], offCentre: 0.02,
      });
    }
    if (sc.sky) {
      things.push({
        id: 'sky', kind: 'sky', box: [0, 0, 1, 0.38], area: 0.38,
        sharp: 0.15, lead: -0.5, peak: 0.05, detail: 0.01, exposure: 0.2, headroom: 0.25,
        high: sc.sky === 'white' ? 0.6 : high, hot: 0.02, low: 0, streak: 0, angle: 0,
        warmth: sc.sky === 'warm' ? 0.72 : -0.35, colour: sc.sky === 'grey' ? 0.08 : 0.48,
        blue: sc.sky === 'blue' ? 0.62 : 0.05,
      });
    }

    const signals = p.nopv ? null : {
      v: 1,
      size: [p.w || 1600, p.h || 1067],
      frame,
      grid: { columns: 4, rows: 3, sharp: Array.from({ length: 12 }, (_, gi) => Number((gi === 5 || gi === 6 ? subSharp : frameSharp * 0.7).toFixed(3))) },
      focusOn: faces > 0 ? 'face-1' : 'subject',
      things,
    };

    // Burst / scene group ID for near() visual similarity
    const burstTag = p.seqLength ? `${sc.id}:b${p.src}` : `${sc.id}:s${Math.floor(idx / 3)}`;

    photos[p.path] = {
      name: p.name,
      src: p.src,
      scene: sc.id,
      sceneName: sc.name,
      burstTag,
      labels: uniqLabels,
      faces,
      text,
      signals,
    };

    // Populate precomputed visual query scores (calibrated like SigLIP 2 sigmoid similarities ~0.12..0.46)
    const baseScore = 0.26 + sharpNorm * 0.16 + rnd() * 0.04;
    for (const lbl of uniqLabels) {
      addScore(lbl, p.path, baseScore, 'image');
    }
    // Common synonyms & multi-word visual concepts
    const aliases = {
      harbor: ['boats', 'boat', 'sailboats', 'harbor', 'water', 'ocean', 'sea', 'coast', 'blue sky', 'reflections'],
      skyline: ['city skyline', 'skyline', 'city', 'cityscape', 'buildings', 'architecture', 'street', 'urban', 'downtown'],
      portraits: ['portraits', 'portrait', 'people', 'person', 'faces', 'candid'],
      editorial: ['portraits', 'portrait', 'people', 'person', 'vertical portraits', 'architecture', 'buildings'],
      tower: ['clock tower', 'tower', 'architecture', 'buildings', 'plaza', 'crowd', 'people', 'signs', 'city'],
      sunset: ['sunset', 'golden hour', 'bridge', 'warm sky', 'water', 'reflections', 'evening', 'silhouette'],
      night: ['night', 'night street', 'neon', 'neon signs', 'street', 'city', 'lights', 'dark', 'evening', 'reflections'],
      market: ['night', 'night market', 'food', 'street food', 'crowd', 'people', 'neon', 'lanterns', 'lights'],
      cafe: ['coffee', 'cafe', 'food', 'bakery', 'indoor', 'pastries', 'table'],
    };
    for (const term of (aliases[sc.id] || [])) {
      addScore(term, p.path, baseScore, 'image');
    }
    if (isRedCar) {
      addScore('red car', p.path, 0.34 + rnd() * 0.08, 'image');
      addScore('car', p.path, 0.32 + rnd() * 0.08, 'image');
      addScore('cars', p.path, 0.32 + rnd() * 0.08, 'image');
    }
  });

  // Finalize query entries in SetsAskMatch shape
  const queries = {};
  for (const [term, q] of Object.entries(queryScores)) {
    const entries = Object.entries(q.scores).sort((a, b) => b[1] - a[1]);
    const best = entries.length ? entries[0][1] : 0;
    const cut = Number(Math.max(0.10, best * 0.55).toFixed(4));
    const keep = entries.filter(([, s]) => s >= cut).map(([p]) => p);
    const unsure = entries.filter(([, s]) => s < cut && s >= cut * 0.75).map(([p]) => p);
    queries[term] = { best, cut, found: keep.length > 0, keep, unsure, scores: q.scores, by: q.by };
  }

  const sampleAi = {
    version: 1,
    source: 'sample-precomputed',
    model: 'sample-precomputed-v1',
    shootName: 'SONY-A7M4',
    photoCount: sample.length,
    nearLimit: 0.35,
    starters: [
      { label: 'city skyline', q: 'city skyline', kind: 'visual' },
      { label: 'boats', q: 'boats', kind: 'visual' },
      { label: 'night street', q: 'night street', kind: 'visual' },
      { label: 'portraits · sharpest first', q: 'portraits sharpest first', kind: 'visual' },
      { label: 'clock tower', q: 'clock tower', kind: 'visual' },
      { label: 'sharpest of each row', q: 'best 1 of each row', kind: 'agentic' },
      { label: 'by lens', q: 'by lens', kind: 'agentic' },
      { label: 'eyes shut', q: 'eyes shut', kind: 'signals' },
      { label: 'brighten evening shots', q: 'give the evening shots a bit more light', kind: 'plan' },
    ],
    photos,
    queries,
  };

  fs.mkdirSync(outDir, { recursive: true });
  const aiPath = path.join(outDir, 'sample-ai.json');
  fs.writeFileSync(aiPath, JSON.stringify(sampleAi));
  console.log(`wrote ${aiPath} (${sample.length} photos, ${Object.keys(queries).length} queries, ${fs.statSync(aiPath).size} bytes)`);
}

// Generate crisp, scene-matched JPEG stills for all unique src images in LuminaV4.sample()
if (!skipUploads) {
  const uploadsDir = path.join(outDir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const uniqueSrcs = new Map();
  sample.forEach((p, idx) => {
    if (!p.src) return;
    const file = path.basename(p.src);
    if (!uniqueSrcs.has(file)) {
      uniqueSrcs.set(file, { file, idx, portrait: !!p.portrait, scene: sceneOf(idx), name: p.name, dark: p.lum != null && p.lum < 0.12, blown: (p.clip || 0) > 1.0, soft: (p.focus || 200) < 150 });
    }
  });
  const items = [...uniqueSrcs.values()];

  // Try Playwright Chromium canvas first for rich photographic compositions; fall back to ffmpeg
  let usedPlaywright = false;
  try {
    const require = createRequire(import.meta.url);
    let pw;
    try { pw = require('playwright'); } catch (_) {
      const candidates = [process.env.NODE_PATH, '/tmp/pw/node_modules'].filter(Boolean);
      for (const c of candidates) {
        const p = path.join(c, 'playwright');
        if (fs.existsSync(p)) { pw = require(p); break; }
      }
    }
    if (pw) {
      const browser = await pw.chromium.launch();
      const page = await browser.newPage();
      const rendered = await page.evaluate((list) => {
        const out = [];
        for (const it of list) {
          const W = it.portrait ? 480 : 720, H = it.portrait ? 720 : 480;
          const c = document.createElement('canvas'); c.width = W; c.height = H;
          const x = c.getContext('2d');
          let s = (it.idx + 11) * 9301 + 49297;
          const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
          const [c0, c1, c2, c3] = it.scene.palette;

          // Sky / backdrop gradient
          const g = x.createLinearGradient(0, 0, 0, H);
          g.addColorStop(0, c0);
          g.addColorStop(0.55, c1);
          g.addColorStop(1, c2);
          x.fillStyle = g;
          x.fillRect(0, 0, W, H);

          const id = it.scene.id;
          if (id === 'harbor') {
            // Water horizon + reflections + sailboats
            const wg = x.createLinearGradient(0, H * 0.52, 0, H);
            wg.addColorStop(0, '#2e6a99'); wg.addColorStop(1, '#12314d');
            x.fillStyle = wg; x.fillRect(0, H * 0.52, W, H * 0.48);
            // Distant hills
            x.fillStyle = 'rgba(28,54,82,0.55)';
            x.beginPath(); x.moveTo(0, H * 0.52);
            for (let px = 0; px <= W; px += 40) x.lineTo(px, H * 0.45 + Math.sin(px * 0.012 + it.idx) * 18);
            x.lineTo(W, H * 0.52); x.closePath(); x.fill();
            // Boats
            for (let b = 0; b < 3; b++) {
              const bx = W * (0.2 + b * 0.27 + (rnd() - 0.5) * 0.08), by = H * (0.55 + b * 0.06);
              const sc = 0.7 + b * 0.35;
              x.fillStyle = '#f5f2eb';
              x.beginPath(); x.moveTo(bx, by - 75 * sc); x.lineTo(bx + 36 * sc, by - 10 * sc); x.lineTo(bx, by - 8 * sc); x.closePath(); x.fill();
              x.fillStyle = b === 1 ? c3 : '#d8dde3';
              x.beginPath(); x.moveTo(bx - 3 * sc, by - 66 * sc); x.lineTo(bx - 26 * sc, by - 12 * sc); x.lineTo(bx - 3 * sc, by - 10 * sc); x.closePath(); x.fill();
              x.fillStyle = '#24303c';
              x.beginPath(); x.moveTo(bx - 32 * sc, by - 6 * sc); x.lineTo(bx + 42 * sc, by - 6 * sc); x.lineTo(bx + 30 * sc, by + 8 * sc); x.lineTo(bx - 24 * sc, by + 8 * sc); x.closePath(); x.fill();
            }
            // Water ripples
            x.strokeStyle = 'rgba(255,255,255,0.22)'; x.lineWidth = 1.5;
            for (let r = 0; r < 26; r++) { x.beginPath(); const ry = H * 0.56 + rnd() * H * 0.4, rx = rnd() * W; x.moveTo(rx, ry); x.lineTo(rx + 25 + rnd() * 60, ry); x.stroke(); }
          } else if (id === 'skyline' || id === 'tower') {
            // Urban skyline / clock tower
            const nB = 11;
            for (let b = 0; b < nB; b++) {
              const bw = W / nB + 14, bx = b * (W / nB) - 6, bh = H * (0.3 + rnd() * 0.42);
              x.fillStyle = b % 2 ? '#2c3540' : '#3a4654';
              x.fillRect(bx, H * 0.78 - bh, bw, bh + H * 0.22);
              x.fillStyle = 'rgba(245,236,214,0.28)';
              for (let wy = H * 0.78 - bh + 12; wy < H * 0.74; wy += 16)
                for (let wx = bx + 8; wx < bx + bw - 10; wx += 14)
                  if (rnd() > 0.3) x.fillRect(wx, wy, 7, 9);
            }
            if (id === 'tower') {
              // Central clock tower
              const tx = W * 0.44, tw = W * 0.14;
              x.fillStyle = '#bfa992'; x.fillRect(tx, H * 0.16, tw, H * 0.68);
              x.fillStyle = '#473c33'; x.beginPath(); x.moveTo(tx - 8, H * 0.16); x.lineTo(tx + tw / 2, H * 0.04); x.lineTo(tx + tw + 8, H * 0.16); x.closePath(); x.fill();
              x.fillStyle = '#faf5e8'; x.beginPath(); x.arc(tx + tw / 2, H * 0.30, tw * 0.34, 0, Math.PI * 2); x.fill();
              x.strokeStyle = '#222'; x.lineWidth = 2.5;
              x.beginPath(); x.moveTo(tx + tw / 2, H * 0.30); x.lineTo(tx + tw / 2, H * 0.23); x.moveTo(tx + tw / 2, H * 0.30); x.lineTo(tx + tw / 2 + 16, H * 0.30); x.stroke();
            } else {
              // Street + red car
              x.fillStyle = '#25282e'; x.fillRect(0, H * 0.76, W, H * 0.24);
              x.fillStyle = c3;
              const cx = W * (0.35 + (it.idx % 4) * 0.1), cy = H * 0.78;
              x.fillRect(cx, cy, 94, 28); x.fillRect(cx + 16, cy - 18, 56, 20);
              x.fillStyle = '#111'; x.beginPath(); x.arc(cx + 20, cy + 28, 10, 0, Math.PI * 2); x.arc(cx + 74, cy + 28, 10, 0, Math.PI * 2); x.fill();
            }
          } else if (id === 'portraits' || id === 'editorial') {
            // Soft bokeh background + warm portrait silhouette / figure
            for (let k = 0; k < 24; k++) {
              x.fillStyle = `rgba(255,220,165,${0.08 + rnd() * 0.14})`;
              x.beginPath(); x.arc(rnd() * W, rnd() * H, 18 + rnd() * 48, 0, Math.PI * 2); x.fill();
            }
            const cx = W * (0.48 + (rnd() - 0.5) * 0.08), hy = H * 0.34, hr = Math.min(W, H) * 0.13;
            x.fillStyle = '#2b2523';
            x.beginPath(); x.ellipse(cx, H * 0.84, hr * 2.1, H * 0.36, 0, 0, Math.PI * 2); x.fill();
            x.fillStyle = '#d4a688';
            x.beginPath(); x.ellipse(cx, hy, hr * 0.85, hr * 1.05, 0, 0, Math.PI * 2); x.fill();
            x.fillStyle = '#241b17';
            x.beginPath(); x.arc(cx, hy - hr * 0.22, hr * 0.92, Math.PI, Math.PI * 2); x.fill();
          } else if (id === 'sunset') {
            // Golden hour sun + suspension bridge + water reflection
            const sunX = W * 0.52, sunY = H * 0.44;
            const sg = x.createRadialGradient(sunX, sunY, 8, sunX, sunY, 160);
            sg.addColorStop(0, '#fff5d6'); sg.addColorStop(0.3, 'rgba(255,180,90,0.7)'); sg.addColorStop(1, 'rgba(255,120,60,0)');
            x.fillStyle = sg; x.fillRect(0, 0, W, H);
            x.fillStyle = '#221728'; x.fillRect(0, H * 0.58, W, H * 0.42);
            // Bridge silhouette
            x.strokeStyle = '#18101c'; x.fillStyle = '#18101c'; x.lineWidth = 4;
            x.fillRect(0, H * 0.55, W, 8);
            x.fillRect(W * 0.28, H * 0.26, 12, H * 0.34);
            x.fillRect(W * 0.72, H * 0.26, 12, H * 0.34);
            x.beginPath(); x.moveTo(0, H * 0.55); x.quadraticCurveTo(W * 0.14, H * 0.46, W * 0.286, H * 0.27);
            x.quadraticCurveTo(W * 0.50, H * 0.54, W * 0.726, H * 0.27);
            x.quadraticCurveTo(W * 0.86, H * 0.46, W, H * 0.55); x.stroke();
            // Sun reflection shimmer
            x.fillStyle = 'rgba(255,205,120,0.38)';
            for (let r = 0; r < 18; r++) x.fillRect(sunX - 50 + rnd() * 40, H * 0.6 + r * 11, 40 + rnd() * 50, 3);
          } else if (id === 'night' || id === 'market') {
            // Dark street + glowing neon signs + wet street reflections
            x.fillStyle = '#090d1a'; x.fillRect(0, 0, W, H);
            for (let b = 0; b < 8; b++) {
              x.fillStyle = b % 2 ? '#12182b' : '#181e33';
              x.fillRect(b * (W / 8), H * 0.1, W / 8 - 2, H * 0.62);
            }
            const neons = id === 'night' ? ['#ff3d81', '#38e8ff', '#ffd166', '#9b5de5'] : ['#ff7b3a', '#ffd36b', '#ff4d4d', '#ffa630'];
            for (let k = 0; k < 12; k++) {
              const nx = 40 + rnd() * (W - 120), ny = 60 + rnd() * (H * 0.45), nw = 36 + rnd() * 70, nh = 16 + rnd() * 28;
              const col = neons[k % neons.length];
              x.save(); x.shadowColor = col; x.shadowBlur = 22; x.fillStyle = col;
              x.fillRect(nx, ny, nw, nh); x.restore();
              x.fillStyle = col; x.globalAlpha = 0.22;
              x.fillRect(nx, H * 0.72 + rnd() * 50, nw * 0.8, 36);
              x.globalAlpha = 1;
            }
          } else {
            // Cafe wooden table + ceramic cup + warm light
            x.fillStyle = '#543a2b'; x.fillRect(0, H * 0.55, W, H * 0.45);
            x.fillStyle = '#f2eadf'; x.beginPath(); x.ellipse(W * 0.48, H * 0.62, 68, 28, 0, 0, Math.PI * 2); x.fill();
            x.fillStyle = '#3d2417'; x.beginPath(); x.ellipse(W * 0.48, H * 0.61, 52, 20, 0, 0, Math.PI * 2); x.fill();
            x.fillStyle = '#e8d7c0'; x.beginPath(); x.arc(W * 0.48, H * 0.61, 14, 0, Math.PI * 2); x.fill();
          }

          // Subtle camera exposure / softness / highlight cues matching sample() metadata
          if (it.dark) { x.fillStyle = 'rgba(0,0,0,0.68)'; x.fillRect(0, 0, W, H); }
          if (it.blown) {
            const bg = x.createRadialGradient(W * 0.7, H * 0.2, 10, W * 0.7, H * 0.2, 180);
            bg.addColorStop(0, 'rgba(255,255,255,0.96)'); bg.addColorStop(1, 'rgba(255,255,255,0)');
            x.fillStyle = bg; x.fillRect(0, 0, W, H);
          }
          if (it.soft) {
            // Gentle soften pass for low-focus frames
            x.globalAlpha = 0.45;
            x.drawImage(c, 3, 2); x.drawImage(c, -3, -2);
            x.globalAlpha = 1;
          }

          out.push({ file: it.file, b64: c.toDataURL('image/jpeg', 0.82).split(',')[1] });
        }
        return out;
      }, items);
      await browser.close();
      for (const r of rendered) fs.writeFileSync(path.join(uploadsDir, r.file), Buffer.from(r.b64, 'base64'));
      usedPlaywright = true;
      console.log(`rendered ${rendered.length} sample JPEG stills via Chromium into ${uploadsDir}`);
    }
  } catch (e) {
    console.warn('Chromium canvas render unavailable, falling back to ffmpeg:', e.message);
  }

  if (!usedPlaywright) {
    for (const it of items) {
      const W = it.portrait ? 480 : 720, H = it.portrait ? 720 : 480;
      const hex = it.scene.palette[1].replace('#', '0x');
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `color=c=${hex}:s=${W}x${H}:d=1`, '-frames:v', '1', '-q:v', '4', path.join(uploadsDir, it.file)], { stdio: 'ignore' });
    }
    console.log(`rendered ${items.length} sample JPEG stills via ffmpeg into ${uploadsDir}`);
  }
}
