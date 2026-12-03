// The world a program runs on (SPEC §1): shoot → rows → stacks → photos → regions, each with its signals.
// snapshot(): the page's own sample shoot, read headless through Tests/web/lib.mjs (rows, stacks, times, bodies, lenses, sharpness, light).
// overlay(): fixture signals for what the sample shoot has no measure of (Vision tags, faces and names, text, masks, dust, image-match
// scores). On the Mac these come from SetsTags, SetsMasks, LookDust, SetsAskSiglip; here they are written by rule, seeded on the
// photo, so every run is the same. They are labelled `fixture` in the snapshot and never stand for a measurement.
import fs from 'fs';

// one scene per row of the sample shoot (9 rows, 09:12–11:57, one day)
export const SCENES = [
  { light: 0.6, place: 'street', tags: ['street', 'storefront', 'sign', 'building'], text: ['open', 'westin'], match: { storefront: 0.24, storefronts: 0.24, shopfront: 0.2, 'shop window': 0.12, street: 0.2, sign: 0.15 } },
  { light: 0.55, place: 'garden', tags: ['person', 'adult', 'dress', 'garden', 'plant'], people: ['Priya'], match: { 'priya in the gown': 0.3, gown: 0.28, 'the gown': 0.28, 'red dress': 0.22, portrait: 0.2 } },
  { light: 0.65, place: 'rooftop', tags: ['cityscape', 'skyscraper', 'skyline', 'sky'], sky: true, pano: 3, match: { skyline: 0.3, 'the skyline': 0.3, towers: 0.18, city: 0.2 } },
  { light: 0.18, place: 'bar', tags: ['sign', 'storefront', 'light', 'interior room'], text: ['goodfellas'], match: { neon: 0.26, 'neon signs': 0.26, storefront: 0.11, bar: 0.2 } },
  { light: 0.7, place: 'park', tags: ['person', 'adult', 'sky', 'tree'], people: ['Priya', 'Arjun'], sky: true, match: { couple: 0.25, 'priya and arjun': 0.3, gown: 0.12, trees: 0.15 } },
  { light: 0.38, place: 'cafe', tags: ['food', 'cup', 'table', 'interior room'], match: { coffee: 0.28, food: 0.25, breakfast: 0.2 } },
  { light: 0.5, place: 'market', tags: ['crowd', 'people', 'street', 'stall'], faces: 3, match: { market: 0.27, crowd: 0.24, stalls: 0.2 } },
  { light: 0.75, place: 'river', tags: ['water', 'river', 'bridge', 'sky'], sky: true, blown: true, match: { river: 0.27, bridge: 0.22, reflections: 0.15 } },
  { light: 0.55, place: 'street', tags: ['automobile', 'car', 'street'], match: { cars: 0.25, car: 0.25, street: 0.18 } },
];

const hash = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10000) / 10000; };

// the page's sample shoot, as plain records (headless Chromium; no Mac, no photos leave anything)
export async function snapshot({ pw, open, LOGIC }) {
  const browser = await pw.chromium.launch();
  try {
    const { page, errors } = await open(browser, null, { app: false, query: 'debug', ask: true });
    await page.evaluate(`window.__l = ${LOGIC}`);
    await page.evaluate(() => { __l().setView('cull'); __l().setState({ tour: null, glance: false, faq: false, prefsOn: false }); });
    await page.waitForTimeout(600);
    const raw = await page.evaluate(() => { const l = __l(), d = l.data, it = l.askItems();
      return { items: it, rows: d.R.map(r => ({ id: r.id, time: r.m.time, light: r.m.light, ids: r.ids.slice() })),
        stacks: Object.values(d.G).filter(g => g.frames.length > 1).map(g => ({ gid: g.gid, kind: g.kind, ids: g.frames.map(f => f.id) })),
        extra: Object.fromEntries(d.order.map(id => { const p = d.byId[id]; return [id, { fl: p.fl, iso: p.iso, fnum: p.fnum, sec: p.sec, date10: p.date10, file: p.file, focus: p.focus, blown: p.blown, src: p.src ? 'card' : null }]; })) }; });
    return { raw, errors };
  } finally { await browser.close(); }
}

// raw page records + fixture signals → the world (handles: p1… in time order, r1… rows, s1… stacks, g1… regions)
export function build(raw) {
  const items = raw.items.slice().sort((a, b) => (a.date || 0) - (b.date || 0) || a.id.localeCompare(b.id));
  const H = new Map(items.map((it, i) => ['' + it.id, 'p' + (i + 1)])), rowH = new Map(raw.rows.map((r, i) => [r.id, 'r' + (i + 1)])), stH = new Map(raw.stacks.map((g, i) => [g.gid, 's' + (i + 1)]));
  const rowOf = new Map(); raw.rows.forEach(r => r.ids.forEach(id => rowOf.set('' + id, rowH.get(r.id))));
  const stOf = new Map(); raw.stacks.forEach(g => g.ids.forEach(id => stOf.set('' + id, stH.get(g.gid))));
  const day0 = items.find(i => i.date) ? new Date(items.find(i => i.date).date).setHours(0, 0, 0, 0) : 0;
  const W = { fixture: true, P: {}, order: [], rows: {}, stacks: {}, G: {}, people: {}, matchCut: 0.1, maybeCut: 0.03, state: null, card: { screen: [] } };
  let gN = 0; const region = (photo, kind, extra) => { const g = 'g' + (++gN); W.G[g] = Object.assign({ kind, photo }, extra || {}); return g; };
  items.forEach(it => {
    const h = H.get('' + it.id), x = raw.extra[it.id] || {}, row = rowOf.get('' + it.id), ri = +row.slice(1) - 1, sc = SCENES[ri % SCENES.length], u = hash(it.id), d = it.date ? new Date(it.date) : null;
    const p = { id: h, pid: '' + it.id, file: x.file || null, t: it.date || 0, min: d ? d.getHours() * 60 + d.getMinutes() : 0, day: d ? Math.round((new Date(it.date).setHours(0, 0, 0, 0) - day0) / 864e5) + 1 : 1,
      row, stack: stOf.get('' + it.id) || null, body: it.body || null, lens: it.lens || null, fl: x.fl || null, iso: x.iso || null, src: it.src || 'this shoot', tall: !!it.tall,
      sharp: it.sharp != null ? it.sharp : 0.5, light: it.lum != null && it.lum !== 0.5 ? it.lum : +(sc.light + 0.16 * (hash(it.id + 'l') - 0.5)).toFixed(3), place: sc.place, // the sample's light is unmeasured (0.5): the scene's, ±0.08 (fixture)
      tags: sc.tags.slice(), text: (sc.text && u < 0.6 ? sc.text.slice(0, 1 + (u < 0.3 ? 1 : 0)) : []), people: [], faces: 0, regions: [], match: {}, dust: 0, fixture: true };
    for (const [q, v] of Object.entries(sc.match || {})) p.match[q] = +(v * (0.7 + 0.6 * hash(it.id + q))).toFixed(3);
    if (sc.people) { const who = sc.people.length > 1 && u > 0.55 ? [sc.people[u > 0.8 ? 1 : 0]] : sc.people; who.forEach(n => { p.people.push({ name: n }); W.people[n] = (W.people[n] || 0) + 1; p.regions.push(region(h, 'face', { name: n }), region(h, 'person', { name: n })); }); p.faces = who.length; }
    if (sc.faces) { p.faces = sc.faces; for (let k = 0; k < sc.faces; k++) { p.people.push({ name: null }); p.regions.push(region(h, 'face'), region(h, 'person')); } }
    p.regions.push(region(h, 'subject'), region(h, 'background'));
    if (sc.sky || p.tags.includes('sky')) p.regions.push(region(h, 'sky'));
    if (p.text.length) p.regions.push(region(h, 'text', { words: p.text.slice() }));
    if (sc.tags.includes('automobile') || sc.tags.includes('stall')) p.regions.push(region(h, 'object', { label: sc.tags.includes('automobile') ? 'car' : 'stall' }));
    // dust belongs to a sensor: one body, the same two spots, seen where the background is smooth (sky)
    if (p.body === 'ILCE-7M4' && p.regions.some(g => W.G[g].kind === 'sky')) { p.dust = 2; p.regions.push(region(h, 'dust', { at: [0.31, 0.22] }), region(h, 'dust', { at: [0.72, 0.18] })); }
    // judged signals (the Mac's lumina.signals → LuminaAsk.judge): from the page's sharpness, varied by the photo
    p.subject = +(Math.min(1, p.sharp * (0.8 + 0.4 * u))).toFixed(3);
    p.focus = p.sharp >= 0.45 ? 'on' : u < 0.5 ? 'behind' : 'on';
    p.hi = sc.blown ? (u < 0.5 ? 'fixable' : 'gone') : u < 0.08 ? 'fixable' : 'none';
    if (p.regions.some(g => W.G[g].kind === 'sky')) p.sky = sc.blown ? 'white' : u < 0.6 ? 'blue' : 'grey';
    if (p.faces) p.eyes = u < 0.15 ? 'shut' : 'open';
    p.expo = p.light < 0.25 ? (u < 0.5 ? 'lift' : 'grain') : 'ok';
    p.size = p.people.length ? +(0.1 + 0.3 * u).toFixed(2) : 0;
    p.score = p.focus === 'behind' || p.hi === 'gone' || p.eyes === 'shut' ? 0 : +(p.subject + (p.eyes === 'open' ? 0.1 : 0)).toFixed(3);
    W.P[h] = p; W.order.push(h);
  });
  // a panorama run: the scene that has one makes its last N single frames upright, same focal length, seconds apart
  raw.rows.forEach((r, ri) => { const sc = SCENES[ri % SCENES.length]; if (!sc.pano) return; const L = r.ids.map(id => H.get('' + id)).filter(h => !W.P[h].stack).slice(-sc.pano); L.forEach(h => { W.P[h].tall = true; W.P[h].fl = W.P[L[0]].fl; W.P[h].pano = true; }); });
  // alike runs (lumina.near ≤ its limit): every stack, and neighbouring singles of one scene within 20 s
  let prev = null; W.order.forEach(h => { const p = W.P[h]; if (p.stack) p.alike = 'a' + p.stack; else if (prev && prev.row === p.row && !prev.stack && p.t - prev.t <= 20000) p.alike = prev.alike || (prev.alike = 'a' + prev.id); prev = p; });
  raw.rows.forEach(r => { const h = rowH.get(r.id), ids = r.ids.map(id => H.get('' + id)).filter(Boolean); W.rows[h] = { id: h, label: r.time, light: r.light, ids, place: SCENES[(+h.slice(1) - 1) % SCENES.length].place }; });
  raw.stacks.forEach(g => { const h = stH.get(g.gid); W.stacks[h] = { id: h, kind: g.kind, ids: g.ids.map(id => H.get('' + id)) }; });
  W.state = fresh(W);
  return W;
}

// context tokens a data row may use instead of handles, so rows stay right if the sample shoot changes:
//   #pano (the panorama run) · #person:Name (first photo of Name alone) · #people:2 (first photo with two named people) · #stack:s2 (first photo of a stack)
//   #row:r3 (the photos of a row) · #match:phrase (the image match's found set) · #first:N (the first N photos)
export function token(W, v) {
  if (Array.isArray(v)) return v.flatMap(x => token(W, x));
  if (typeof v !== 'string' || !v.startsWith('#')) return v;
  const [k, a] = v.slice(1).split(':'), O = W.order, P = id => W.P[id];
  if (k === 'pano') return O.filter(id => P(id).pano);
  if (k === 'person') return O.find(id => P(id).people.length === 1 && P(id).people[0].name === a) || null;
  if (k === 'people') return O.find(id => P(id).people.filter(x => x.name).length >= +a) || null;
  if (k === 'stack') return (W.stacks[a] || { ids: [null] }).ids[0];
  if (k === 'row') return (W.rows[a] || { ids: [] }).ids.slice();
  if (k === 'match') return O.filter(id => (P(id).match[a] || 0) >= W.matchCut);
  if (k === 'first') return O.slice(0, +a);
  return null;
}
export function resolveCtx(W, ctx = {}) { const c = {}; for (const [k, v] of Object.entries(ctx || {})) { const r = token(W, v); c[k] = (k === 'cursor' && Array.isArray(r)) ? r[0] : (['sel', 'last', 'view', 'kept'].includes(k) && typeof r === 'string') ? [r] : r; } return c; }

// the state a turn starts from: nothing kept, home, the cursor on the first photo, the first two rows on screen
export function fresh(W, ctx = {}) {
  ctx = resolveCtx(W, ctx);
  const s = { kept: [], view: null, sel: [], cursor: W.order[0], open: null, last: null, lastPerson: null, groupBy: null, orderBy: null, breaks: null, zoom: 0, unf: false, lock: false, mode: null, layout: null,
    moves: [], joins: [], splits: [], marks: {}, tv: null, overlay: null, looks: {}, made: [], sets: {}, variants: [], exports: [], gone: [], at: null };
  W.card.screen = [...W.rows.r1.ids, ...W.rows.r2.ids].slice(0, 24);
  for (const k of ['kept', 'view', 'sel', 'cursor', 'open', 'last', 'lastPerson', 'lastAsk', 'groupBy', 'tv']) if (ctx[k] !== undefined) s[k] = Array.isArray(ctx[k]) ? ctx[k].slice() : ctx[k];
  if (ctx.screen) W.card.screen = ctx.screen.slice();
  return s;
}

export const load = f => JSON.parse(fs.readFileSync(f, 'utf8'));
export const save = (f, o) => fs.writeFileSync(f, JSON.stringify(o));

// a small world with no page: for tests on Linux and for the spec's examples
export function synthetic() {
  const t0 = new Date(2026, 8, 28, 9, 0, 0).getTime(), items = [], rows = [], stacks = []; let n = 0;
  SCENES.forEach((sc, ri) => { const ids = []; for (let k = 0; k < 6; k++) { const id = 'f' + n++; ids.push(id); items.push({ id, date: t0 + ri * 18 * 60000 + k * 4000, body: ri % 3 === 2 ? 'ILCE-7M3' : 'ILCE-7M4', lens: ri % 2 ? 'FE 85mm F1.4 GM' : 'FE 24mm F1.4 GM', sharp: +(0.2 + 0.7 * hash(id)).toFixed(2), lum: ri === 3 ? 0.2 : 0.5, tall: false }); }
    rows.push({ id: 'm' + ri, time: '', light: 'morning', ids }); if (ri % 2 === 1) stacks.push({ gid: 'g' + ri, kind: ri === 3 ? 'bracket' : 'burst', ids: ids.slice(0, 3) }); });
  const extra = Object.fromEntries(items.map(it => [it.id, { fl: it.lens.includes('85') ? 85 : 24 }]));
  return build({ items, rows, stacks, extra });
}
