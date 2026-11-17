// Canvas model: the smallest layout description a statement can write.
// It is an added layer, not a redesign: HOME is the page exactly as it is today, and at HOME this file does nothing.
// A phrase picks another arrangement of the same elements; esc returns to HOME.
// Plain data in, plain data out. No DOM, no clock, no randomness. The prototype embeds this file
// word for word (canvas-model.test.mjs checks it); the test runs it in Node.
const CanvasModel = (() => {
  // ——— the layout. Every field is a word the page already has a move for (see PRIMITIVES.md).
  const HOME = Object.freeze({
    scope: {},            // which photos: criteria ANDed. {} = the whole shoot. {key: value | true | false | {min, max}} for any key in CRIT, plus ids (an explicit list)
    group: 'time',        // rows: 'time' (the page's own rows: time breaks and your splits) | any key in CRIT | 'none'
    order: 'time',        // inside a row: any key in CRIT; '-key' turns it round
    rank: null,           // a ranked order with a soft cut line instead of a set: {by: 'like', q: words} (meaning) or {by: 'near', id} (like this photo); more: shifts the line
    size: 'm',            // tile size: 's' | 'm' | 'l'
    cols: 0,              // photos per row; 0 = as many as the size fits
    view: 'grid',         // 'grid' | 'side' (pinned side by side) | 'large' (one large + strip)
    stacks: 'folded',     // 'folded' | 'open'
    panels: { axis: true, tray: true },   // chrome shown beside the photos
  });
  const SIZES = ['s', 'm', 'l'];
  const clone = l => ({ ...l, scope: { ...l.scope }, rank: l.rank ? { ...l.rank } : null, panels: { ...l.panels } });
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // ——— criteria: one table, read by every role. A criterion can filter (scope), make rows (group) and order them (order).
  // kind: fact (from the file), measure (the app measured it), relation (to other photos). Meaning is not a column: it is a rank (see solve).
  // cuts: where a number splits into rows. desc: "first" means most. In the app each get() is a field the page already holds or a measure it already makes.
  const CRIT = {
    time: { kind: 'fact', get: p => p.t }, day: { kind: 'fact', get: p => p.day, say: v => 'day ' + v }, row: { kind: 'fact', get: p => p.row },
    body: { kind: 'fact', get: p => p.body }, lens: { kind: 'fact', get: p => p.lens, say: v => String(v).replace('mm', ' mm') }, focal: { kind: 'fact', get: p => p.focal, say: v => v + ' mm' },
    iso: { kind: 'fact', get: p => p.iso, cuts: [400, 1600], say: v => 'ISO ' + v, desc: true }, shutter: { kind: 'fact', get: p => p.shutter, cuts: [1 / 250, 1 / 60], say: v => '1/' + Math.round(1 / v) + ' s' },
    aperture: { kind: 'fact', get: p => p.aperture, say: v => 'f/' + v }, orient: { kind: 'fact', get: p => p.orient }, src: { kind: 'fact', get: p => p.src },
    sharp: { kind: 'measure', get: p => p.sharp, cuts: [40, 70], say: v => 'detail ' + v, desc: true }, exposure: { kind: 'measure', get: p => p.ev, cuts: [-0.5, 0.5], say: v => (v > 0 ? '+' : '') + v + ' EV', desc: true },
    clip: { kind: 'measure', get: p => p.clip, cuts: [1, 5], say: v => v + '% clipped', desc: true }, eyes: { kind: 'measure', get: p => p.eyes, yes: 'eyes open', no: 'eyes shut' },
    sky: { kind: 'measure', get: p => p.sky, yes: 'sky', no: 'no sky' }, people: { kind: 'measure', get: p => p.people, yes: 'people', no: 'no people' },
    kept: { kind: 'measure', get: p => p.kept, yes: 'kept', no: 'not kept' }, pass: { kind: 'measure', get: p => p.pass, say: v => 'pass ' + v, desc: true },
    stacked: { kind: 'relation', get: p => !!p.stack, yes: 'retakes', no: 'singles' }, stack: { kind: 'relation', get: p => p.stack }, person: { kind: 'relation', get: p => p.person },
  };
  const match = (p, k, want) => { const v = CRIT[k].get(p); return want === true ? !!v : want === false ? !v : want && typeof want === 'object' ? v != null && (want.min == null || v >= want.min) && (want.max == null || v <= want.max) : v === want; };
  const sayOf = (k, v) => { const c = CRIT[k]; return typeof v === 'boolean' || v == null ? (v ? c.yes || k : c.no || 'no ' + k) : c.say ? c.say(v) : String(v); };
  // a photo's row under a criterion: [sort, label]
  const bucket = (k, p) => { const c = CRIT[k], v = c.get(p); if (!c.cuts || v == null) return [typeof v === 'number' ? v : v == null || v === false ? 1e9 : 0, sayOf(k, v)];
    const i = c.cuts.findIndex(x => v <= x), n = i < 0 ? c.cuts.length : i; return [n, n === 0 ? 'up to ' + sayOf(k, c.cuts[0]) : i < 0 ? 'over ' + sayOf(k, c.cuts[n - 1]) : sayOf(k, c.cuts[n - 1]) + ' to ' + sayOf(k, c.cuts[n])]; };

  // ——— words. Longest first. Each writes fields; t: 'scope' words start from HOME, the rest refine what is on screen.
  const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  const LEX = [
    [/^side by side\b|^compare\b/, 'view', 'side by side', p => { p.view = 'side'; }],
    [/^(one|two|three|four|five|six|[1-6]) per row\b/, 'cols', m => (NUM[m[1]] || +m[1]) + ' per row', (p, m) => { p.cols = NUM[m[1]] || +m[1]; }],
    [/^like this( one| photo)?\b/, 'rank', 'like this photo', p => { p.rankNear = true; }],
    [/^like (.+)$/, 'rank', m => 'like ' + m[1].trim(), (p, m) => { p.rank = { by: 'like', q: m[1].trim(), more: 0 }; }],
    [/^(more|fewer)\b/, 'cut', m => m[1], (p, m) => { p.cutStep = m[1] === 'more' ? 3 : -3; }],
    [/^sharpest( first)?\b|^sharp first\b/, 'order', 'sharpest first', p => { p.order = 'sharp'; }],
    [/^(newest|oldest|highest iso|lowest iso|longest lens|widest lens|brightest|darkest|most clipped|least clipped)( first)?\b/, 'order', m => m[1] + ' first', (p, m) => { p.order = { newest: '-time', oldest: 'time', 'highest iso': 'iso', 'lowest iso': '-iso', 'longest lens': '-focal', 'widest lens': 'focal', brightest: 'exposure', darkest: '-exposure', 'most clipped': 'clip', 'least clipped': '-clip' }[m[1]]; }],
    [/^(upright|high iso|eyes open|clipped|soft|sharp)\b/, 'scope', m => m[1], (p, m) => { Object.assign(p.scope, { upright: { orient: 'upright' }, 'high iso': { iso: { min: 1600 } }, 'eyes open': { eyes: true }, clipped: { clip: { min: 5 } }, soft: { sharp: { max: 40 } }, sharp: { sharp: { min: 70 } } }[m[1]]); }],
    [/^time order\b/, 'order', 'time order', p => { p.order = 'time'; }],
    [/^by (time|day|lens|stack|camera|body|source|card|iso|orientation|aperture|shutter|focal length|exposure|sharpness|person|pass|nothing)\b/, 'group', m => 'by ' + m[1], (p, m) => { p.group = { camera: 'body', source: 'src', card: 'src', orientation: 'orient', 'focal length': 'focal', sharpness: 'sharp', nothing: 'none' }[m[1]] || m[1]; }],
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
    // a ranked order: one run of photos, best match first, with a line where the match gets weak. Any other arranging word ends it.
    if (patch.rank) { L.rank = { ...patch.rank }; L.view = 'grid'; L.cols = 0; if (!has('group')) L.group = 'none'; }
    else if (L.rank && patch.cutStep) L.rank = { ...L.rank, more: (L.rank.more || 0) + patch.cutStep };
    else if (has('group') || has('order') || has('view')) L.rank = null;
    if (patch.sizeStep) L.size = SIZES[Math.max(0, Math.min(2, SIZES.indexOf(L.size) + patch.sizeStep))];
    // words that only make sense in the grid bring the grid back; the two pinned views have no rows
    if (!has('view') && (has('group') || has('cols') || has('size')) && L.view !== 'grid') L.view = 'grid';
    if (L.view !== 'grid') { L.cols = has('cols') ? L.cols : 0; if (!has('group')) L.group = 'none'; }
    if (L.view === 'grid' && !has('cols') && has('view')) L.cols = 0;
    if (has('view') || has('group') || has('scope') || has('rank')) L.panels = { axis: L.view === 'grid' && (L.group === 'time' || L.group === 'day'), tray: L.view === 'grid' };
    Object.assign(L.panels, patch.panels || {});
    return L;
  }

  // ——— history: a list and a place in it, like a browser's. Nothing is thrown away by going back.
  const start = () => ({ steps: [{ phrase: '', layout: clone(HOME) }], at: 0 });
  const now = h => h.steps[h.at].layout;
  function apply(h, phrase, ctx) {   // ctx.cursor: the photo "this" means
    const parsed = parse(phrase);
    if (parsed.patch.rankNear) { if (ctx && ctx.cursor != null) parsed.patch.rank = { by: 'near', id: ctx.cursor, more: 0 }; else { parsed.unknown.push('this (no photo is under the cursor)'); return { history: h, parsed, changed: false }; } }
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
      else if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push([k, a[k], b[k]]);
    }
    return out;
  }

  // ——— solve: layout + photos → where every photo goes. Every photo appears exactly once: in a row, under a cover, or in the rest line.
  const inScope = (p, sc) => Object.keys(sc).every(k => k === 'ids' ? sc.ids.includes(p.id) : match(p, k, sc[k]));
  function scopeLabel(sc) {
    const w = Object.keys(sc).map(k => k === 'ids' ? sc.ids.length + ' chosen' : sc[k] === true || sc[k] === false ? sayOf(k, sc[k]) : typeof sc[k] === 'object' ? (sc[k].min != null ? sayOf(k, sc[k].min) + ' or more' : 'up to ' + sayOf(k, sc[k].max)) : sayOf(k, sc[k]));
    return w.join(' · ') || 'everything';
  }
  const rankLabel = r => r.by === 'near' ? 'like this photo' : 'like “' + r.q + '”';
  // opt.rank(rank, photos) → {id: score 0..1}: who answers "how like" is the caller's business (a measure the app has, or a model); the layout only holds the question.
  function solve(L, photos, opt) {
    const inn = photos.filter(p => inScope(p, L.scope)), rest = photos.filter(p => !inScope(p, L.scope)).map(p => p.id);
    const byTime = (a, b) => a.t - b.t, bySharp = (a, b) => b.sharp - a.sharp || a.t - b.t;
    const ok = L.order.replace(/^-/, ''), oc = CRIT[ok] || CRIT.time, sign = (oc.desc ? -1 : 1) * (L.order[0] === '-' ? -1 : 1), num = v => v == null ? Infinity : typeof v === 'number' ? v : v === true ? 0 : v === false ? 1 : String(v);
    const byOrder = (a, b) => { const x = num(oc.get(a)), y = num(oc.get(b)); return (x < y ? -1 : x > y ? 1 : 0) * sign || a.t - b.t; };
    if (L.rank) {   // every photo in scope, best match first; the line falls where the match drops under a half, moved by more / fewer
      const sc = (opt && opt.rank ? opt.rank(L.rank, photos) : {}) || {}, run = inn.slice().sort((a, b) => (sc[b.id] || 0) - (sc[a.id] || 0) || a.t - b.t);
      const cut = Math.max(0, Math.min(run.length, run.filter(p => (sc[p.id] || 0) >= 0.5).length + (L.rank.more || 0))), top = run.slice(0, cut), low = run.slice(cut), groups = [];
      groups.push({ key: 'rank', label: rankLabel(L.rank) + ' · ' + top.length, ids: top.map(p => p.id), under: {} });
      if (low.length) groups.push({ key: 'below', label: 'below the line · ' + low.length, ids: low.map(p => p.id), under: {}, dim: true });
      return { view: 'grid', size: L.size, cols: L.cols, order: 'rank', panels: { ...L.panels }, groups, rest, lead: null, n: inn.length, cut };
    }
    // units: a photo, or a folded stack (its cover on top, the other frames under it)
    const fold = L.stacks === 'folded' && L.view !== 'large', seen = new Map(), units = [];
    for (const p of inn.slice().sort(byTime)) {
      if (fold && p.stack) { let u = seen.get(p.stack); if (!u) { u = { frames: [] }; seen.set(p.stack, u); units.push(u); } u.frames.push(p); }
      else units.push({ frames: [p] });
    }
    for (const u of units) { const f = u.frames; u.cover = f.find(x => x.kept) || f.slice().sort(bySharp)[0]; u.under = f.filter(x => x !== u.cover).map(x => x.id); }
    const key = { time: u => 'row:' + u.cover.row, stack: u => u.cover.stack ? 'stack:' + u.cover.stack : 'singles', none: () => 'all' }[L.group] || (u => L.group + ':' + bucket(L.group, u.cover)[1]);
    const groups = [], at = new Map();
    for (const u of units) { const k = key(u); if (!at.has(k)) { at.set(k, { key: k, units: [] }); groups.push(at.get(k)); } at.get(k).units.push(u); }
    if (CRIT[L.group] && !['time', 'day', 'stack'].includes(L.group)) { const so = g => bucket(L.group, g.units[0].cover)[0]; groups.sort((a, b) => (so(a) < so(b) ? -1 : so(a) > so(b) ? 1 : 0)); }
    if (L.group === 'lens') groups.sort((a, b) => parseInt(a.key.slice(5)) - parseInt(b.key.slice(5)));
    if (L.group === 'stack') groups.sort((a, b) => (a.key === 'singles') - (b.key === 'singles'));
    const label = g => { const c = g.units[0].cover, n = g.units.reduce((a, u) => a + u.frames.length, 0), N = ' · ' + n;
      return g.key === 'all' ? scopeLabel(L.scope) + N : g.key === 'singles' ? 'singles' + N : L.group === 'time' ? c.date + ' · ' + photos.find(p => p.row === c.row).clock + N : L.group === 'day' ? c.date + ' · day ' + c.day + N : L.group === 'lens' ? c.lens.replace('mm', ' mm') + N : L.group === 'stack' ? 'retakes · ' + c.clock + N : bucket(L.group, c)[1] + N; };
    const out = groups.map(g => { const us = g.units.slice().sort((a, b) => (L.order === 'sharp' ? bySharp : L.order === 'time' ? byTime : byOrder)(a.cover, b.cover));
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
        tiles[id] = { x, y, w: tw, h: th, z: 5, o: g.dim ? 0.45 : 1, role: 'tile', n: u.length ? u.length + 1 : 0 };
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
        lens: LENS[(seed * 5 + d) % 3], focal: parseInt(LENS[(seed * 5 + d) % 3]), iso: [100, 200, 400, 800, 1600, 3200][(seed * 3 + d) % 6], aperture: [1.4, 2, 2.8, 4, 5.6][seed % 5], shutter: [1 / 2000, 1 / 500, 1 / 125, 1 / 60, 1 / 30][(seed * 2) % 5],
        orient: seed % 6 === 4 ? 'upright' : 'wide', eyes: seed % 4 === 1 ? seed % 3 !== 0 : null, ev: ((seed * 7) % 9 - 4) / 4, clip: (seed * 5) % 8, pass: KEPT.has(n) ? 1 : 0, person: seed % 4 === 1 ? 'person ' + (seed % 2 + 1) : null, sharp: 18 + (n * 37) % 80, sky: seed % 3 !== 0, people: seed % 4 === 1, kept: KEPT.has(n), stack: st, hue: HUE[d] + (seed * 11) % 24 });
    }
    return P;
  }

  // made-up answers to "how like", so the wireframe can show a ranked order. In the app: 'near' is the feature-print distance it already measures; 'like' needs a text-and-image measure the app does not have yet.
  function sampleRank(rank, photos) {
    const out = {}, cl = x => Math.max(0, Math.min(1, x)), warm = p => cl(1 - Math.abs(p.hue - 34) / 40), cool = p => cl(1 - Math.abs(p.hue - 215) / 40);
    if (rank.by === 'near') { const r = photos.find(p => p.id === rank.id); if (!r) return out;
      for (const p of photos) out[p.id] = p === r ? 1 : r.stack && p.stack === r.stack ? 0.97 : 0.9 * cl(0.22 * (p.day === r.day) + 0.2 * (p.sky === r.sky) + 0.2 * (p.people === r.people) + 0.13 * (p.lens === r.lens) + 0.25 * cl(1 - Math.abs(p.hue - r.hue) / 30)); return out; }
    const F = { golden: warm, warm, sunset: warm, light: warm, dusk: warm, blue: cool, water: cool, sea: cool, cool, people: p => +p.people, person: p => +p.people, portrait: p => +p.people, faces: p => +p.people, sky: p => +p.sky, open: p => +p.sky, sharp: p => p.sharp / 100, crisp: p => p.sharp / 100 };
    const fs = String(rank.q || '').split(/\s+/).map(w => F[w]).filter(Boolean); if (!fs.length) return out;
    for (const p of photos) out[p.id] = cl(fs.reduce((a, f) => a + f(p), 0) / fs.length * 0.92 + p.sharp / 1300); return out;
  }

  const EXAMPLES = ['day 2 by lens', 'compare the kept side by side', 'sharpest first, large', 'retakes together', 'just the sky ones, two per row',
    'people, larger', 'day 3 kept', 'by lens', 'everything by day, smaller', 'day 1 open stacks, hide tray'];

  return { HOME, CRIT, LEX, EXAMPLES, sampleRank, rankLabel, parse, write, start, now, apply, applyOps, go, back, forward, home, diff, solve, slots, scopeLabel, sampleShoot, clone, same };
})();
if (typeof module !== 'undefined') module.exports = CanvasModel;
