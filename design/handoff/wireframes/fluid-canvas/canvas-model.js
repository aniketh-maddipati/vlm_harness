// Canvas model: the smallest layout description a statement can write.
// It is an added layer, not a redesign: HOME is the page exactly as it is today, and at HOME this file does nothing.
// A phrase picks another arrangement of the same elements; esc returns to HOME.
// Plain data in, plain data out. No DOM, no clock, no randomness. The prototype embeds this file
// word for word (canvas-model.test.mjs checks it); the test runs it in Node.
const CanvasModel = (() => {
  // ——— the layout. Every field is a word the page already has a move for (see PRIMITIVES.md).
  const HOME = Object.freeze({
    scope: {},            // which photos: facts ANDed together. {} = the whole shoot. Keys: day, lens, kept, sky, people, stacked, ids (an explicit list)
    group: 'time',        // rows: 'time' (the page's own rows: time breaks and your splits) | 'day' | 'lens' | 'body' | 'src' | 'stack' | 'none'
    order: 'time',        // inside a row: 'time' | 'sharp'
    size: 'm',            // tile size: 's' | 'm' | 'l'
    cols: 0,              // photos per row; 0 = as many as the size fits
    view: 'grid',         // 'grid' | 'side' (pinned side by side) | 'large' (one large + strip)
    stacks: 'folded',     // 'folded' | 'open'
    panels: { axis: true, tray: true },   // chrome shown beside the photos
  });
  const SIZES = ['s', 'm', 'l'];
  const clone = l => ({ ...l, scope: { ...l.scope }, panels: { ...l.panels } });
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // ——— words. Longest first. Each writes fields; t: 'scope' words start from HOME, the rest refine what is on screen.
  const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  const LEX = [
    [/^side by side\b|^compare\b/, 'view', 'side by side', p => { p.view = 'side'; }],
    [/^(one|two|three|four|five|six|[1-6]) per row\b/, 'cols', m => (NUM[m[1]] || +m[1]) + ' per row', (p, m) => { p.cols = NUM[m[1]] || +m[1]; }],
    [/^sharp(est)?( first)?\b/, 'order', 'sharpest first', p => { p.order = 'sharp'; }],
    [/^time order\b/, 'order', 'time order', p => { p.order = 'time'; }],
    [/^by (time|day|lens|stack|camera|body|source|card)\b/, 'group', m => 'by ' + m[1], (p, m) => { p.group = { camera: 'body', source: 'src', card: 'src' }[m[1]] || m[1]; }],
    [/^together\b/, 'group', 'together', p => { p.group = 'stack'; p.stacks = 'open'; }],
    [/^(open|fold) stacks\b/, 'stacks', m => m[1] + ' stacks', (p, m) => { p.stacks = m[1] === 'open' ? 'open' : 'folded'; }],
    [/^(hide|show) (tray|axis)\b/, 'panel', m => m[1] + ' ' + m[2], (p, m) => { (p.panels = p.panels || {})[m[2]] = m[1] === 'show'; }],
    [/^day ([1-9])\b/, 'scope', m => 'day ' + m[1], (p, m) => { p.scope.day = +m[1]; }],
    [/^(\d\d)\s?mm\b/, 'scope', m => m[1] + ' mm', (p, m) => { p.scope.lens = m[1] + 'mm'; }],
    [/^(kept|keepers|picks)\b/, 'scope', 'kept', p => { p.scope.kept = true; }],
    [/^sky\b/, 'scope', 'sky', p => { p.scope.sky = true; }],
    [/^people\b/, 'scope', 'people', p => { p.scope.people = true; }],
    [/^(retakes|stacks|bursts)\b/, 'scope', 'retakes', p => { p.scope.stacked = true; }],
    [/^(everything|all)\b/, 'scope', 'everything', () => {}],
    [/^larger\b/, 'size', 'larger', p => { p.sizeStep = 1; }],
    [/^smaller\b/, 'size', 'smaller', p => { p.sizeStep = -1; }],
    [/^large\b/, 'view', 'large', p => { p.view = 'large'; }],
    [/^grid\b/, 'view', 'grid', p => { p.view = 'grid'; }],
    [/^(the|just|ones?|only|show|me|and|with|a|in|photos?|them|those)\b/, 'filler', '', () => {}],
  ];

  // phrase → { words: [{t, label}], unknown: [word], patch } . Nothing is guessed: a word it does not know changes nothing.
  function parse(phrase) {
    let s = String(phrase || '').toLowerCase().replace(/[,.;]/g, ' ').replace(/\s+/g, ' ').trim();
    const words = [], unknown = [], patch = { scope: {} };
    while (s) {
      let hit = null;
      for (const [re, t, label, write] of LEX) { const m = re.exec(s); if (m) { hit = { m, t, label, write }; break; } }
      if (!hit) { const w = s.split(' ')[0]; unknown.push(w); s = s.slice(w.length).trim(); continue; }
      hit.write(patch, hit.m);
      const label = typeof hit.label === 'function' ? hit.label(hit.m) : hit.label;
      if (hit.t !== 'filler' && !words.some(w => w.label === label)) words.push({ t: hit.t, label });
      s = s.slice(hit.m[0].length).trim();
    }
    return { words, unknown, patch };
  }

  // patch onto a layout. A phrase that names photos is a new question (starts from HOME); one that doesn't refines.
  function write(current, parsed) {
    const { words, patch } = parsed, has = t => words.some(w => w.t === t);
    const L = clone(has('scope') ? HOME : current);
    if (has('scope')) L.scope = { ...patch.scope };
    for (const k of ['group', 'order', 'cols', 'view', 'stacks']) if (k in patch) L[k] = patch[k];
    if (patch.sizeStep) L.size = SIZES[Math.max(0, Math.min(2, SIZES.indexOf(L.size) + patch.sizeStep))];
    // words that only make sense in the grid bring the grid back; the two pinned views have no rows
    if (!has('view') && (has('group') || has('cols') || has('size')) && L.view !== 'grid') L.view = 'grid';
    if (L.view !== 'grid') { L.cols = has('cols') ? L.cols : 0; if (!has('group')) L.group = 'none'; }
    if (L.view === 'grid' && !has('cols') && has('view')) L.cols = 0;
    if (has('view') || has('group') || has('scope')) L.panels = { axis: L.view === 'grid' && (L.group === 'time' || L.group === 'day'), tray: L.view === 'grid' };
    Object.assign(L.panels, patch.panels || {});
    return L;
  }

  // ——— history: a list and a place in it, like a browser's. Nothing is thrown away by going back.
  const start = () => ({ steps: [{ phrase: '', layout: clone(HOME) }], at: 0 });
  const now = h => h.steps[h.at].layout;
  function apply(h, phrase) {
    const parsed = parse(phrase);
    if (!parsed.words.length) return { history: h, parsed, changed: false };
    const next = write(now(h), parsed);
    if (same(next, now(h))) return { history: h, parsed, changed: false };
    return { history: { steps: [...h.steps.slice(0, h.at + 1), { phrase: parsed.words.map(w => w.label).join(' · '), layout: next }], at: h.at + 1 }, parsed, changed: true };
  }
  // the ask grammar's ops (lumina-ask.js plan()): {op:'view', ids} shows only those photos, {op:'group', by} sets the rows.
  // Its undo ops ({restore:true}) are one step back here: the history holds what was there.
  function applyOps(h, ops, label) {
    const mine = (ops || []).filter(o => o.op === 'view' || o.op === 'group');
    if (!mine.length) return { history: h, changed: false };
    if (mine.every(o => o.restore)) return { history: back(h), changed: h.at > 0 };
    const L = clone(now(h));
    for (const o of mine) { if (o.restore) continue;
      if (o.op === 'view') L.scope = { ids: o.ids.slice() };
      else { L.group = o.by; L.view = 'grid'; L.cols = 0; } }
    L.panels = { axis: L.view === 'grid' && (L.group === 'time' || L.group === 'day'), tray: L.view === 'grid' };
    if (same(L, now(h))) return { history: h, changed: false };
    return { history: { steps: [...h.steps.slice(0, h.at + 1), { phrase: label || 'ask', layout: L }], at: h.at + 1 }, changed: true };
  }
  const go = (h, i) => ({ steps: h.steps, at: Math.max(0, Math.min(h.steps.length - 1, i)) });
  function back(h) { return go(h, h.at - 1); }   // esc
  const forward = h => go(h, h.at + 1);     // esc's inverse
  const home = h => go(h, 0);               // "back to where I was": one key from any depth

  // the fields that differ, as [key, from, to]; scope and panels one level down
  function diff(a, b) {
    const out = [];
    for (const k of Object.keys(HOME)) {
      if (k === 'scope' || k === 'panels') { for (const j of new Set([...Object.keys(a[k]), ...Object.keys(b[k])])) if (a[k][j] !== b[k][j]) out.push([k + '.' + j, a[k][j], b[k][j]]); }
      else if (a[k] !== b[k]) out.push([k, a[k], b[k]]);
    }
    return out;
  }

  // ——— solve: layout + photos → where every photo goes. Every photo appears exactly once: in a row, under a cover, or in the rest line.
  const inScope = (p, sc) => (sc.day == null || p.day === sc.day) && (!sc.lens || p.lens === sc.lens) && (!sc.kept || p.kept) && (!sc.sky || p.sky) && (!sc.people || p.people) && (!sc.stacked || !!p.stack) && (!sc.ids || sc.ids.includes(p.id));
  function scopeLabel(sc) {
    const w = []; if (sc.day != null) w.push('day ' + sc.day); if (sc.lens) w.push(sc.lens.replace('mm', ' mm')); if (sc.kept) w.push('kept'); if (sc.sky) w.push('sky'); if (sc.people) w.push('people'); if (sc.stacked) w.push('retakes'); if (sc.ids) w.push(sc.ids.length + ' chosen');
    return w.join(' · ') || 'everything';
  }
  function solve(L, photos) {
    const inn = photos.filter(p => inScope(p, L.scope)), rest = photos.filter(p => !inScope(p, L.scope)).map(p => p.id);
    const byTime = (a, b) => a.t - b.t, bySharp = (a, b) => b.sharp - a.sharp || a.t - b.t;
    // units: a photo, or a folded stack (its cover on top, the other frames under it)
    const fold = L.stacks === 'folded' && L.view !== 'large', seen = new Map(), units = [];
    for (const p of inn.slice().sort(byTime)) {
      if (fold && p.stack) { let u = seen.get(p.stack); if (!u) { u = { frames: [] }; seen.set(p.stack, u); units.push(u); } u.frames.push(p); }
      else units.push({ frames: [p] });
    }
    for (const u of units) { const f = u.frames; u.cover = f.find(x => x.kept) || f.slice().sort(bySharp)[0]; u.under = f.filter(x => x !== u.cover).map(x => x.id); }
    const key = { time: u => 'row:' + u.cover.row, stack: u => u.cover.stack ? 'stack:' + u.cover.stack : 'singles', none: () => 'all' }[L.group] || (u => L.group + ':' + u.cover[L.group]);
    const groups = [], at = new Map();
    for (const u of units) { const k = key(u); if (!at.has(k)) { at.set(k, { key: k, units: [] }); groups.push(at.get(k)); } at.get(k).units.push(u); }
    if (L.group === 'lens') groups.sort((a, b) => parseInt(a.key.slice(5)) - parseInt(b.key.slice(5)));
    if (L.group === 'stack') groups.sort((a, b) => (a.key === 'singles') - (b.key === 'singles'));
    const label = g => { const c = g.units[0].cover, n = g.units.reduce((a, u) => a + u.frames.length, 0), N = ' · ' + n;
      return g.key === 'all' ? scopeLabel(L.scope) + N : g.key === 'singles' ? 'singles' + N : L.group === 'time' ? c.date + ' · ' + photos.find(p => p.row === c.row).clock + N : L.group === 'day' ? c.date + ' · day ' + c.day + N : L.group === 'lens' ? c.lens.replace('mm', ' mm') + N : L.group === 'stack' ? 'retakes · ' + c.clock + N : String(c[L.group]) + N; };
    const out = groups.map(g => { const us = g.units.slice().sort((a, b) => (L.order === 'sharp' ? bySharp : byTime)(a.cover, b.cover));
      return { key: g.key, label: label(g), ids: us.map(u => u.cover.id), under: Object.fromEntries(us.filter(u => u.under.length).map(u => [u.cover.id, u.under])) }; });
    const lead = L.view === 'large' && out.length ? out[0].ids[0] : null;
    return { view: L.view, size: L.size, cols: L.cols, order: L.order, panels: { ...L.panels }, groups: out, rest, lead, n: inn.length };
  }

  // ——— slots: solved layout + the canvas box → one slot per photo and per row header. The canvas is nothing but these.
  // A slot is where an element rests: x, y, w, h in px from the canvas's top left, z (depth), o (opacity), role.
  // Elements never change parent; they glide from the slot they are in to the next one, so any slot can overlap, shrink or sit under another.
  const TARGET = { s: 76, m: 118, l: 186 }, GAP = 8, HEAD = 25;
  function slots(S, box) {
    const W = box.w, left = box.left || 0, top = box.top || 0, tiles = {}, heads = [];
    const most = Math.max(1, ...S.groups.map(g => g.ids.length)), strip = S.view === 'large';
    const cols = strip ? 0 : S.cols || (S.view === 'side' ? Math.min(most, W >= 640 ? 4 : W >= 420 ? 3 : 2) : Math.max(1, Math.floor((W + GAP) / (TARGET[S.size] + GAP))));
    const tw = strip ? (W < 420 ? 46 : 60) : Math.floor((W - GAP * (cols - 1)) / cols), th = Math.round(tw / 1.5), per = strip ? Math.max(1, Math.floor((W + GAP) / (tw + GAP))) : cols;
    let y = top;
    if (S.lead != null) { const lw = Math.floor(Math.min(W, box.h * 0.56 * 1.5)), lh = Math.round(lw / 1.5); tiles[S.lead] = { x: left + Math.round((W - lw) / 2), y, w: lw, h: lh, z: 5, o: 1, role: 'lead', n: 0 }; y += lh + 12; }
    for (const g of S.groups) {
      heads.push({ key: g.key, label: g.label, x: left, y }); y += HEAD;
      let c = 0, any = false;
      for (const id of g.ids) { if (id === S.lead) continue; if (c === per) { c = 0; y += th + GAP; }
        const x = left + c * (tw + GAP), u = g.under[id] || [];
        tiles[id] = { x, y, w: tw, h: th, z: 5, o: 1, role: 'tile', n: u.length ? u.length + 1 : 0 };
        u.forEach((uid, k) => { const j = Math.min(3, k + 1); tiles[uid] = { x: x + 4 * j, y: y - 3 * j, w: tw, h: th, z: 4 - j, o: 1, role: 'under', n: 0 }; });
        c++; any = true; }
      y += (any ? th : 0) + 14;
    }
    if (S.rest.length) {   // out of scope: a thin line, still there
      heads.push({ key: 'rest', label: S.rest.length + ' others · folded · esc brings them back', x: left, y }); y += HEAD;
      const rw = 18, rh = 12, rg = 3, rper = Math.max(1, Math.floor((W + rg) / (rw + rg)));
      S.rest.forEach((id, i) => { tiles[id] = { x: left + (i % rper) * (rw + rg), y: y + Math.floor(i / rper) * (rh + rg), w: rw, h: rh, z: 1, o: 0.5, role: 'rest', n: 0 }; });
      y += Math.ceil(S.rest.length / rper) * (rh + rg) + 6;
    }
    return { tiles, heads, height: y, cols, tw };
  }

  // ——— a made-up shoot: 40 photos, 3 days, 6 rows (a morning and an afternoon each day), 5 stacks of retakes. Fixed numbers, no randomness.
  function sampleShoot() {
    const DATES = ['14 Mar', '15 Mar', '16 Mar'], LENS = ['24mm', '35mm', '85mm'], HUE = [32, 205, 18];
    const PER = [13, 15, 12], STACKS = { 3: 'a', 4: 'a', 5: 'a', 9: 'b', 10: 'b', 15: 'c', 16: 'c', 17: 'c', 18: 'c', 23: 'd', 24: 'd', 31: 'e', 32: 'e', 33: 'e' };
    const KEPT = new Set([1, 4, 7, 12, 16, 20, 25, 29, 32, 36, 38]), P = []; let n = 0;
    for (let d = 0; d < 3; d++) for (let i = 0; i < PER[d]; i++, n++) {
      const st = STACKS[n] || null, seed = st ? st.charCodeAt(0) * 7 : n, min = 9 * 60 + 20 + i * 23 + (i >= Math.ceil(PER[d] / 2) ? 150 : 0) + (seed % 5);
      P.push({ id: n, day: d + 1, row: (d + 1) + (i < Math.ceil(PER[d] / 2) ? 'a' : 'b'), body: seed % 4 === 2 ? 'A7C' : 'A7 IV', src: d === 2 ? 'card 2' : 'card 1', date: DATES[d], t: d * 1440 + min, clock: String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0'),
        lens: LENS[(seed * 5 + d) % 3], sharp: 18 + (n * 37) % 80, sky: seed % 3 !== 0, people: seed % 4 === 1, kept: KEPT.has(n), stack: st, hue: HUE[d] + (seed * 11) % 24 });
    }
    return P;
  }

  const EXAMPLES = ['day 2 by lens', 'compare the kept side by side', 'sharpest first, large', 'retakes together', 'just the sky ones, two per row',
    'people, larger', 'day 3 kept', 'by lens', 'everything by day, smaller', 'day 1 open stacks, hide tray'];

  return { HOME, LEX, EXAMPLES, parse, write, start, now, apply, applyOps, go, back, forward, home, diff, solve, slots, scopeLabel, sampleShoot, clone, same };
})();
if (typeof module !== 'undefined') module.exports = CanvasModel;
