// The ask planner's program language (docs/ask-canvas/SPEC.md §4): a JSON AST, validated, then run by a small
// interpreter over a world (world.mjs). No eval, no network, no files: data in, a transaction out.
// The op table is the contract of SPEC §3 in its simulated form: can / preview / apply / undo / describe per op.
// Pure ES module: Node (checker, eval) and the page (later) can both load it.

export const V = 1;
export const BUDGET = { stmts: 64, calls: 512, iters: 1000, depth: 8, macPhotos: 200, nameLen: 16, textLen: 120 };

// ---- vocabularies ---------------------------------------------------------------------------------
export const REFS = ['@this', '@these', '@screen', '@last', '@all', '@here', '@kept', '@open', '@person'];
export const KINDS = ['photos', 'stacks', 'rows'];
export const REGION = ['face', 'person', 'sky', 'subject', 'background', 'dust', 'text', 'object'];
export const BY = ['scene', 'row', 'stack', 'hour', 'day', 'body', 'lens', 'src', 'person', 'similar', 'focus', 'hi', 'orientation', 'none', 'time', 'place'];
export const KEYS = ['sharp', 'subject', 'score', 'time', 'newest', 'light', 'faces', 'eyes', 'size'];
const ENUM = {
  is: ['sharp', 'soft', 'retake', 'dark', 'bright', 'tall', 'wide', 'kept', 'unkept', 'stacked', 'single', 'made'],
  has: ['sky', 'people', 'faces', 'text', 'dust', 'person'],
  focus: ['on', 'behind'], hi: ['blown', 'fixable', 'gone', 'none'], sky: ['blue', 'grey', 'white', 'warm', 'dark'],
  eyes: ['open', 'shut'], expo: ['lift', 'clean', 'grain', 'ok'], cut: ['off'],
  part: ['morning', 'midday', 'afternoon', 'evening', 'night'],
};
const NUMK = ['sharp', 'subject', 'light', 'faces', 'fl', 'iso', 'dust'];
const CMP = ['<', '<=', '>', '>=', '='];
const LOOKK = ['ev', 'wb', 'tint', 'con', 'hl', 'sh', 'wh', 'bl', 'vib', 'sat', 'clr', 'dhz', 'shp', 'nr', 'vig'];
const RATIO = /^\d{1,2}:\d{1,2}$/;
const CLOCK = /^([01]?\d|2[0-3]):[0-5]\d$/;

// ---- the op table (SPEC §3). target: what `on` must hold (null = no target). change: touches photos or the shoot (gated, one ⌘Z).
// cost: page (instant, in the page), mac (the Mac renders or measures: queued, budgeted), view (canvas only).
// args: name → type. Types: 'enum:a|b', 'int:lo..hi', 'num:lo..hi', 'str', 'bool', 'ratio', 'clock', 'by', 'key', 'look', 'region'.
const A = (t, req) => ({ t, req: !!req });
export const OPS = {
  // select
  view:     { cat: 'select', target: 'photos', change: false, cost: 'view', args: {} },
  select:   { cat: 'select', target: 'photos', change: false, cost: 'view', args: { row: A('enum:here|next|prev') } },
  cursor:   { cat: 'select', target: 'photos', change: false, cost: 'view', args: {} },
  goto:     { cat: 'select', target: null, change: false, cost: 'view', args: { at: A('clock', 1) } },
  back:     { cat: 'select', target: null, change: false, cost: 'view', args: {} },
  home:     { cat: 'select', target: null, change: false, cost: 'view', args: {} },
  // arrange
  group:    { cat: 'arrange', target: null, change: false, cost: 'view', args: { by: A('by', 1) } },
  order:    { cat: 'arrange', target: null, change: false, cost: 'view', args: { by: A('key', 1), dir: A('enum:asc|desc') } },
  breaks:   { cat: 'arrange', target: null, change: false, cost: 'view', args: { sec: A('int:1..86400'), v: A('enum:scene|auto|fine|coarse') } },
  zoom:     { cat: 'arrange', target: null, change: false, cost: 'view', args: { step: A('int:-6..6'), per: A('int:1..16'), reset: A('bool') } },
  stacks:   { cat: 'arrange', target: null, change: false, cost: 'view', args: { v: A('enum:open|fold', 1) } },
  stack:    { cat: 'arrange', target: 'photos', change: false, cost: 'view', args: { v: A('enum:open|fold', 1) } },
  move:     { cat: 'arrange', target: 'photos', change: true, cost: 'page', args: { to: A('enum:above|below|new', 1) } },
  join:     { cat: 'arrange', target: 'photos', change: true, cost: 'page', args: {} },
  split:    { cat: 'arrange', target: 'photos', change: true, cost: 'page', args: {} },
  lock:     { cat: 'arrange', target: null, change: false, cost: 'view', args: { v: A('bool', 1) } },
  mode:     { cat: 'arrange', target: null, change: false, cost: 'view', args: { v: A('enum:pickOne|first|none', 1) } },
  layout:   { cat: 'arrange', target: 'photos', change: false, cost: 'view', args: { by: A('by', 1), lanes: A('bool') } },
  // decide
  keep:     { cat: 'decide', target: 'photos', change: true, cost: 'page', args: {} },
  unkeep:   { cat: 'decide', target: 'photos', change: true, cost: 'page', args: {} },
  mark:     { cat: 'decide', target: 'photos', change: true, cost: 'page', args: { word: A('enum:maybe|none', 1) } },
  // view (temporary: esc comes back to the canvas as it was)
  tv:       { cat: 'view', target: 'photos', change: false, cost: 'view', args: { kind: A('enum:strip|compare|grid|full', 1), sec: A('num:0.5..30') } },
  overlay:  { cat: 'view', target: null, change: false, cost: 'view', args: { what: A('enum:focus|hi|dust|faces|none', 1) } },
  // transform (the look string: per photo, never the original)
  look:     { cat: 'transform', target: 'photos', change: true, cost: 'page', args: { key: A('look', 1), by: A('num:-10000..10000'), to: A('num:-10000..10000'), auto: A('bool') } },
  crop:     { cat: 'transform', target: 'photos', change: true, cost: 'page', args: { ratio: A('ratio'), fl: A('int:8..1200'), mm: A('str'), anchor: A('enum:subject|face|center|keep') } },
  straighten: { cat: 'transform', target: 'photos', change: true, cost: 'page', args: { deg: A('num:-45..45'), auto: A('bool') } },
  heal:     { cat: 'transform', target: 'regions', change: true, cost: 'mac', args: {} },
  remove:   { cat: 'transform', target: 'regions', change: true, cost: 'mac', args: {} },
  mask:     { cat: 'transform', target: 'regions', change: true, cost: 'mac', args: { key: A('look', 1), by: A('num:-10000..10000', 1) } },
  copylook: { cat: 'transform', target: 'photos', change: true, cost: 'page', args: { from: A('ref', 1) } },
  // compose (several photos → a new one)
  stitch:   { cat: 'compose', target: 'photos', change: true, cost: 'mac', args: { proj: A('enum:auto|cylinder|plane|sphere') } },
  hdr:      { cat: 'compose', target: 'photos', change: true, cost: 'mac', args: {} },
  // create
  set:      { cat: 'create', target: 'photos', change: true, cost: 'page', args: { name: A('str', 1) } },
  variant:  { cat: 'create', target: 'photos', change: true, cost: 'page', args: { name: A('str') } },
  export:   { cat: 'create', target: 'photos', change: true, cost: 'mac', args: { as: A('enum:jpeg|raw|xmp|instagram|web|print', 1), px: A('int:256..16000') } },
  tether:   { cat: 'create', target: null, change: true, cost: 'page', args: { to: A('str') } },  // the Save dock's destination (fable-dock-dnd)
  // query
  count:    { cat: 'query', target: 'photos', change: false, cost: 'view', args: {} },
  say:      { cat: 'query', target: null, change: false, cost: 'view', args: { text: A('str', 1) } },
  why:      { cat: 'query', target: 'photos', change: false, cost: 'view', args: {} },
};
export const CHANGE = new Set(Object.keys(OPS).filter(k => OPS[k].change));

// ---- validation (no world needed) -------------------------------------------------------------------
export function validate(prog) {
  const errs = [], E = (p, m) => errs.push(p + ': ' + m);
  if (!prog || typeof prog !== 'object' || Array.isArray(prog)) return { ok: false, errs: ['program: not an object'] };
  for (const k of Object.keys(prog)) if (!['v', 'do'].includes(k)) E('program', 'unknown key ' + k);
  if (prog.v !== V) E('program.v', 'must be ' + V);
  if (!Array.isArray(prog.do) || !prog.do.length) E('program.do', 'a non-empty list');
  const vars = new Set(); let n = 0;
  const name = (s, p) => { if (typeof s !== 'string' || !/^[a-z][a-z0-9_]{0,15}$/.test(s)) E(p, 'a name is a-z0-9_, ≤ 16'); };
  const str = (s, p, max = BUDGET.textLen) => { if (typeof s !== 'string' || !s.trim() || s.length > max) E(p, 'a string of 1–' + max); };
  const only = (o, keys, p) => { for (const k of Object.keys(o)) if (!keys.includes(k)) E(p, 'unknown key ' + k); };
  const num = (v, lo, hi, p, int) => { if (typeof v !== 'number' || !isFinite(v) || v < lo || v > hi || (int && !Number.isInteger(v))) E(p, (int ? 'an integer ' : 'a number ') + lo + '..' + hi); };
  const pred = (P, p, d) => {
    if (d > BUDGET.depth) return E(p, 'too deep');
    if (!P || typeof P !== 'object' || Array.isArray(P)) return E(p, 'a predicate is an object');
    const ks = Object.keys(P); if (ks.length !== 1) return E(p, 'one key per predicate, got ' + ks.join(','));
    const k = ks[0], v = P[k];
    if (k === 'not') return pred(v, p + '.not', d + 1);
    if (k === 'all' || k === 'any') { if (!Array.isArray(v) || v.length < 1) return E(p + '.' + k, 'a non-empty list'); return v.forEach((x, i) => pred(x, p + '.' + k + '[' + i + ']', d + 1)); }
    if (ENUM[k]) { if (!ENUM[k].includes(v)) E(p + '.' + k, 'one of ' + ENUM[k].join('|')); return; }
    if (k === 'tag' || k === 'text' || k === 'looks' || k === 'body' || k === 'lens' || k === 'place') return str(v, p + '.' + k, 40);
    if (k === 'person') { if (v !== '@person') str(v, p + '.person', 40); return; }
    if (k === 'day') return num(v, 1, 366, p + '.day', true);
    if (k === 'time') { if (!v || typeof v !== 'object') return E(p + '.time', '{from, to}'); only(v, ['from', 'to'], p + '.time'); if (v.from == null && v.to == null) E(p + '.time', 'from or to');
      for (const x of ['from', 'to']) if (v[x] != null && !CLOCK.test(v[x])) E(p + '.time.' + x, 'hh:mm'); return; }
    if (k === 'num') { if (!v || typeof v !== 'object') return E(p + '.num', '{k, op, v}'); only(v, ['k', 'op', 'v'], p + '.num');
      if (!NUMK.includes(v.k)) E(p + '.num.k', 'one of ' + NUMK.join('|')); if (!CMP.includes(v.op)) E(p + '.num.op', CMP.join(' ')); num(v.v, -1e6, 1e6, p + '.num.v'); return; }
    if (k === 'in') return expr(v, p + '.in', d + 1); // membership in a set: {in: "$s"}
    E(p, 'unknown predicate ' + k);
  };
  const by = (v, p) => { if (typeof v === 'object' && v && v.minutes != null) { only(v, ['minutes'], p); return num(v.minutes, 1, 1440, p + '.minutes', true); } if (!BY.includes(v)) E(p, 'one of ' + BY.join('|') + ' or {minutes}'); };
  const key = (v, p) => { if (!KEYS.includes(v)) E(p, 'one of ' + KEYS.join('|')); };
  const expr = (X, p, d = 0) => {
    if (d > BUDGET.depth) return E(p, 'too deep');
    if (typeof X === 'string') { if (X.startsWith('$')) { if (!vars.has(X.slice(1))) E(p, 'unknown variable ' + X); return; } if (!REFS.includes(X)) E(p, 'unknown reference ' + X); return; }
    if (!X || typeof X !== 'object' || Array.isArray(X)) return E(p, 'an expression is a reference, a $variable or an object');
    const head = ['all', 'of', 'regions', 'where', 'match', 'best', 'spread', 'and', 'or', 'minus', 'edge', 'groups', 'id'].filter(k => k in X);
    if (head.length !== 1) return E(p, 'one of all|of|regions|where|match|best|spread|and|or|minus|edge|groups|id, got ' + (head.join(',') || Object.keys(X).join(',')));
    const h = head[0], inn = () => { if ('in' in X) expr(X.in, p + '.in', d + 1); };
    switch (h) {
      case 'all': only(X, ['all'], p); if (!KINDS.includes(X.all)) E(p + '.all', KINDS.join('|')); return;
      case 'id': only(X, ['id'], p); if (!Array.isArray(X.id) || !X.id.length || X.id.length > 200 || X.id.some(s => typeof s !== 'string' || !/^[psrng]\d{1,5}$/.test(s))) E(p + '.id', 'a list of handles p12 s3 r2 n1 g4'); return;
      case 'of': only(X, ['of', 'in'], p); if (!KINDS.includes(X.of)) E(p + '.of', KINDS.join('|')); if (!('in' in X)) E(p, 'of needs in'); inn(); return;
      case 'regions': only(X, ['regions', 'in', 'who'], p); if (!REGION.includes(X.regions)) E(p + '.regions', REGION.join('|')); if (X.who != null && X.who !== '@person') str(X.who, p + '.who', 40); inn(); return;
      case 'where': only(X, ['where', 'in'], p); pred(X.where, p + '.where', d + 1); inn(); return;
      case 'match': only(X, ['match', 'band', 'in'], p); str(X.match, p + '.match', 60); if (X.band != null && !['found', 'maybe'].includes(X.band)) E(p + '.band', 'found|maybe'); inn(); return;
      case 'best': only(X, ['best', 'n', 'in', 'per'], p); key(X.best, p + '.best'); if (X.n != null) num(X.n, 1, 500, p + '.n', true); if (X.per != null) by(X.per, p + '.per'); inn(); return;
      case 'spread': only(X, ['spread', 'in', 'per', 'key'], p); num(X.spread, 1, 500, p + '.spread', true); by(X.per == null ? 'scene' : X.per, p + '.per'); if (X.key != null) key(X.key, p + '.key'); inn(); return;
      case 'edge': only(X, ['edge', 'n', 'in'], p); if (!['first', 'last'].includes(X.edge)) E(p + '.edge', 'first|last'); num(X.n == null ? 1 : X.n, 1, 500, p + '.n', true); inn(); return;
      case 'and': case 'or': only(X, [h], p); if (!Array.isArray(X[h]) || X[h].length < 2) return E(p + '.' + h, 'a list of 2+'); X[h].forEach((x, i) => expr(x, p + '.' + h + '[' + i + ']', d + 1)); return;
      case 'minus': only(X, ['minus'], p); if (!Array.isArray(X.minus) || X.minus.length !== 2) return E(p + '.minus', '[a, b]'); X.minus.forEach((x, i) => expr(x, p + '.minus[' + i + ']', d + 1)); return;
      case 'groups': only(X, ['groups', 'in'], p); by(X.groups, p + '.groups'); inn(); return;
    }
  };
  const argOk = (t, v, p) => {
    const [ty, spec] = t.split(':');
    if (ty === 'enum') { if (!spec.split('|').includes(v)) E(p, 'one of ' + spec); }
    else if (ty === 'int' || ty === 'num') { const [lo, hi] = spec.split('..').map(Number); num(v, lo, hi, p, ty === 'int'); }
    else if (ty === 'str') str(v, p, 40);
    else if (ty === 'bool') { if (typeof v !== 'boolean') E(p, 'true|false'); }
    else if (ty === 'ratio') { if (typeof v !== 'string' || !RATIO.test(v)) E(p, 'w:h'); }
    else if (ty === 'clock') { if (typeof v !== 'string' || !CLOCK.test(v)) E(p, 'hh:mm'); }
    else if (ty === 'by') by(v, p);
    else if (ty === 'key') key(v, p);
    else if (ty === 'look') { if (!LOOKK.includes(v)) E(p, 'one of ' + LOOKK.join('|')); }
    else if (ty === 'ref') expr(v, p);
  };
  const stmts = (L, p, d) => {
    if (!Array.isArray(L) || !L.length) return E(p, 'a non-empty list of statements');
    if (d > 3) return E(p, 'loops nest at most 3 deep');
    L.forEach((s, i) => {
      const q = p + '[' + i + ']'; if (++n > BUDGET.stmts) return n === BUDGET.stmts + 1 && E(q, 'over ' + BUDGET.stmts + ' statements');
      if (!s || typeof s !== 'object' || Array.isArray(s)) return E(q, 'a statement is an object');
      if ('let' in s) { only(s, ['let', 'be'], q); name(s.let, q + '.let'); expr(s.be, q + '.be'); vars.add(s.let); return; }
      if ('for' in s) { only(s, ['for', 'in', 'do'], q); name(s.for, q + '.for'); expr(s.in, q + '.in'); vars.add(s.for); stmts(s.do, q + '.do', d + 1); return; }
      if ('if' in s) { only(s, ['if', 'then', 'else'], q); const c = s.if; if (!c || typeof c !== 'object') return E(q + '.if', '{empty: e} or {count: e, op, v}');
        if ('empty' in c) { only(c, ['empty'], q + '.if'); expr(c.empty, q + '.if.empty'); } else if ('count' in c) { only(c, ['count', 'op', 'v'], q + '.if'); expr(c.count, q + '.if.count'); if (!CMP.includes(c.op)) E(q + '.if.op', CMP.join(' ')); num(c.v, 0, 1e6, q + '.if.v', true); } else E(q + '.if', 'empty or count');
        stmts(s.then, q + '.then', d + 1); if (s.else != null) stmts(s.else, q + '.else', d + 1); return; }
      if ('ask' in s) { only(s, ['ask', 'choices'], q); str(s.ask, q + '.ask'); if (s.choices != null && (!Array.isArray(s.choices) || s.choices.length < 2 || s.choices.length > 4 || s.choices.some(c => typeof c !== 'string'))) E(q + '.choices', '2–4 strings'); return; }
      if ('cant' in s) { only(s, ['cant'], q); str(s.cant, q + '.cant', 60); return; }
      if ('op' in s) { const o = OPS[s.op]; if (!o) return E(q + '.op', 'unknown op ' + s.op);
        only(s, ['op', 'on', ...Object.keys(o.args)], q);
        if (o.target) { if (!('on' in s)) E(q, s.op + ' needs on'); else expr(s.on, q + '.on'); } else if ('on' in s) E(q, s.op + ' takes no on');
        for (const [k, t] of Object.entries(o.args)) { if (s[k] == null) { if (t.req) E(q + '.' + k, 'required'); } else argOk(t.t, s[k], q + '.' + k); }
        if (s.op === 'look' && (s.by != null) + (s.to != null) + (s.auto === true) !== 1) E(q, 'look: one of by, to, auto');
        if (s.op === 'crop' && (s.ratio != null) + (s.fl != null) + (s.mm != null) !== 1) E(q, 'crop: one of ratio, fl, mm');
        if (s.op === 'zoom' && (s.step != null) + (s.per != null) + (s.reset === true) !== 1) E(q, 'zoom: one of step, per, reset');
        if (s.op === 'breaks' && (s.sec != null) + (s.v != null) !== 1) E(q, 'breaks: one of sec, v');
        return; }
      E(q, 'a statement is let | for | if | op | ask | cant');
    });
  };
  stmts(prog.do, 'do', 0);
  return { ok: !errs.length, errs };
}

// ---- running ----------------------------------------------------------------------------------------
// A set: {k:'photo'|'stack'|'row'|'region', ids:[handle…]} in time order. Groups: {k:'groups', list:[{key, set}]}.
const S = (k, ids) => ({ k, ids: [...new Set(ids)] });
const clone = o => JSON.parse(JSON.stringify(o));
const hm = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const PARTR = { morning: [300, 660], midday: [660, 900], afternoon: [900, 1080], evening: [1080, 1260], night: [1260, 300] };

export function run(prog, W, opt = {}) {
  const v = validate(prog); if (!v.ok) return { ok: false, why: 'invalid', errs: v.errs, effects: [], says: [], cant: [] };
  const P = id => W.P[id], env = new Map(), out = { ok: true, why: '', effects: [], says: [], cant: [], asked: null, calls: 0, iters: 0, macPhotos: 0, empty: [] };
  const st0 = clone(W.state); let stop = false;
  const fail = why => { out.ok = false; out.why = why; stop = true; };
  const photosOf = s => s.k === 'photo' ? s.ids : s.k === 'stack' ? s.ids.flatMap(i => W.stacks[i].ids) : s.k === 'row' ? s.ids.flatMap(i => W.rows[i].ids) : s.k === 'region' ? s.ids.map(i => W.G[i].photo) : [];
  const timeSort = ids => ids.slice().sort((a, b) => P(a).t - P(b).t || a.localeCompare(b));
  const live = () => W.order.filter(id => !W.state.gone.includes(id)).concat(W.state.made.map(m => m.id));
  const ref = r => {
    const s = W.state, c = W.card;
    switch (r) {
      case '@all': return S('photo', live());
      case '@kept': return S('photo', live().filter(id => s.kept.includes(id)));
      case '@screen': return S('photo', s.view ? s.view : c.screen);
      case '@this': return s.cursor ? (P(s.cursor) && P(s.cursor).stack && s.open !== P(s.cursor).stack && !opt.frame ? S('photo', W.stacks[P(s.cursor).stack].ids) : S('photo', [s.cursor])) : null;
      case '@open': return s.open ? S('photo', W.stacks[s.open].ids) : null;
      case '@here': return s.cursor ? S('photo', W.rows[P(s.cursor).row].ids) : null;
      case '@last': return s.last && s.last.length ? S('photo', s.last) : null;
      case '@these': return s.sel.length ? S('photo', s.sel) : s.last && s.last.length ? S('photo', s.last) : S('photo', s.view ? s.view : c.screen);
      case '@person': return null; // a person, not a set: only inside {person}/{who}
    }
  };
  const person = name => {
    if (name !== '@person') { const k = Object.keys(W.people).find(n => n.toLowerCase() === String(name).toLowerCase()); return k || null; }
    const r = resolvePerson(W); if (r.ask) { out.asked = out.asked || r.ask; stop = true; return null; } return r.name;
  };
  const test = (id, Pr, scope) => {
    const p = P(id), k = Object.keys(Pr)[0], v = Pr[k];
    switch (k) {
      case 'not': return !test(id, v, scope);
      case 'all': return v.every(x => test(id, x, scope));
      case 'any': return v.some(x => test(id, x, scope));
      case 'is': return v === 'sharp' ? p.sharp >= 0.5 : v === 'soft' ? p.sharp < 0.35 : v === 'retake' ? !!p.stack && W.stacks[p.stack].kind === 'burst' : v === 'dark' ? p.light < 0.25 : v === 'bright' ? p.light > 0.7
        : v === 'tall' ? p.tall : v === 'wide' ? !p.tall : v === 'kept' ? W.state.kept.includes(id) : v === 'unkept' ? !W.state.kept.includes(id) : v === 'stacked' ? !!p.stack : v === 'single' ? !p.stack : v === 'made' ? !!p.made : false;
      case 'has': return v === 'sky' ? p.regions.some(g => W.G[g].kind === 'sky') : v === 'people' ? p.people.length > 0 || p.faces > 0 : v === 'faces' ? p.faces > 0 : v === 'text' ? p.text.length > 0 : v === 'dust' ? p.dust > 0 : v === 'person' ? p.people.some(x => x.name) : false;
      case 'tag': return p.tags.includes(String(v).toLowerCase());
      case 'text': return p.text.some(w => w.includes(String(v).toLowerCase()));
      case 'looks': return (p.match[String(v).toLowerCase()] || 0) >= W.matchCut;
      case 'place': return p.place === String(v).toLowerCase();
      case 'body': return String(p.body).toLowerCase().includes(String(v).toLowerCase());
      case 'lens': return String(p.lens).toLowerCase().includes(String(v).toLowerCase()) || (+String(v).replace(/mm$/, '') === p.fl);
      case 'person': { const n = person(v); return !!n && p.people.some(x => x.name === n); }
      case 'focus': case 'hi': case 'sky': case 'eyes': case 'expo': case 'cut': return p[k] === v;
      case 'part': { const m = p.min, [a, b] = PARTR[v]; return a < b ? m >= a && m < b : m >= a || m < b; }
      case 'day': return p.day === v;
      case 'time': { const m = p.min; return (v.from == null || m >= hm(v.from)) && (v.to == null || m < hm(v.to)); }
      case 'num': { const x = v.k === 'dust' ? p.dust : v.k === 'subject' ? p.subject : p[v.k]; if (x == null) return false; return v.op === '<' ? x < v.v : v.op === '<=' ? x <= v.v : v.op === '>' ? x > v.v : v.op === '>=' ? x >= v.v : x === v.v; }
      case 'in': { const s = ev(v); return !!s && photosOf(s).includes(id); }
    }
    return false;
  };
  const keyOf = (id, key) => { const p = P(id); return key === 'sharp' ? p.sharp : key === 'subject' ? (p.subject ?? p.sharp) : key === 'score' ? p.score : key === 'time' ? -p.t : key === 'newest' ? p.t : key === 'light' ? p.light : key === 'faces' ? p.faces : key === 'eyes' ? (p.eyes === 'open' ? 1 : 0) + p.sharp / 10 : key === 'size' ? p.size : 0; };
  const groupKey = (id, by) => { const p = P(id); if (typeof by === 'object') return String(Math.floor(p.min / by.minutes));
    return by === 'scene' || by === 'row' ? p.row : by === 'stack' ? (p.stack || id) : by === 'hour' ? String(Math.floor(p.min / 60)) : by === 'day' ? String(p.day) : by === 'body' ? p.body : by === 'lens' ? p.lens : by === 'src' ? p.src
      : by === 'person' ? (p.people.map(x => x.name).filter(Boolean).sort().join('+') || '—') : by === 'similar' ? (p.alike || id) : by === 'focus' ? (p.focus || '?') : by === 'hi' ? (p.hi || '?') : by === 'orientation' ? (p.tall ? 'tall' : 'wide') : by === 'place' ? (p.place || '—') : 'all'; };
  const groups = (ids, by) => { const M = new Map(); for (const id of timeSort(ids)) { const k = groupKey(id, by); if (!M.has(k)) M.set(k, []); M.get(k).push(id); } return [...M].map(([key, L]) => ({ key, set: S('photo', L) })); };
  const best = (ids, key, n) => ids.slice().sort((a, b) => keyOf(b, key) - keyOf(a, key) || P(a).t - P(b).t).slice(0, n);
  const ev = X => {
    if (stop) return null;
    if (typeof X === 'string') { if (X.startsWith('$')) return env.get(X.slice(1)) || null; const r = ref(X); if (!r) { fail('nothing is ' + X.slice(1) + ' right now'); return null; } return r; }
    const scope = () => { if (!('in' in X)) return W.state.view ? S('photo', W.state.view) : ref('@all'); return ev(X.in); }; // nobody said who: what the canvas shows (as the grammar does)
    if ('all' in X) return X.all === 'photos' ? S('photo', live()) : X.all === 'stacks' ? S('stack', Object.keys(W.stacks)) : S('row', Object.keys(W.rows));
    if ('id' in X) { const L = X.id.filter(h => P(h) || W.stacks[h] || W.rows[h] || W.G[h]); if (L.length !== X.id.length) { fail('no such handle ' + X.id.find(h => !L.includes(h))); return null; } const k = { p: 'photo', n: 'photo', s: 'stack', r: 'row', g: 'region' }[L[0][0]]; return S(k, L); }
    const base = scope(); if (!base || stop) return null; const ph = photosOf(base);
    if ('of' in X) return X.of === 'photos' ? S('photo', timeSort(ph)) : X.of === 'stacks' ? S('stack', ph.map(id => P(id).stack).filter(Boolean)) : S('row', ph.map(id => P(id).row));
    if ('regions' in X) { const who = X.who != null ? person(X.who) : null; if (X.who != null && !who) { if (!stop) fail('no one called ' + X.who); return null; }
      return S('region', ph.flatMap(id => P(id).regions.filter(g => W.G[g].kind === X.regions && (!who || W.G[g].name === who)))); }
    if ('where' in X) return S('photo', ph.filter(id => test(id, X.where)));
    if ('match' in X) { const q = X.match.toLowerCase(), band = X.band || 'found', sc = id => (P(id).match[q] ?? matchGuess(P(id), q)); return S('photo', ph.filter(id => band === 'maybe' ? sc(id) >= W.maybeCut : sc(id) >= W.matchCut)); }
    if ('best' in X) { const n = X.n || 1; if (X.per) return S('photo', timeSort(groups(ph, X.per).flatMap(g => best(g.set.ids, X.best, n)))); return S('photo', timeSort(best(ph, X.best, n))); }
    if ('spread' in X) { const G = groups(ph, X.per || 'scene'), key = X.key || 'score', want = X.spread, picked = []; let round = 0;
      const ranked = G.map(g => best(g.set.ids, key, g.set.ids.length)); while (picked.length < want && ranked.some(r => r.length > round)) { for (const r of ranked) if (r[round] && picked.length < want) picked.push(r[round]); round++; } return S('photo', timeSort(picked)); }
    if ('edge' in X) { const L = timeSort(ph), n = X.n || 1; return S('photo', X.edge === 'first' ? L.slice(0, n) : L.slice(-n)); }
    if ('and' in X || 'or' in X || 'minus' in X) { const L = (X.and || X.or || X.minus).map(ev); if (stop || L.some(x => !x)) return null; const A = L.map(photosOf);
      if (X.and) return S('photo', A.reduce((a, b) => a.filter(x => b.includes(x)))); if (X.or) return S('photo', timeSort(A.flat())); return S('photo', A[0].filter(x => !A[1].includes(x))); }
    if ('groups' in X) return { k: 'groups', list: groups(ph, X.groups) };
    return null;
  };
  const target = (o, s) => { const x = ev(s.on); if (!x || stop) return null; if (x.k === 'groups') { fail(s.op + ' on groups: use for'); return null; }
    if (o.target === 'regions') { if (x.k !== 'region') { fail(s.op + ' needs regions'); return null; } return x; }
    return S('photo', timeSort(photosOf(x))); };
  const call = s => {
    if (stop) return; if (++out.calls > BUDGET.calls) return fail('over ' + BUDGET.calls + ' op calls');
    const o = OPS[s.op], a = {}; for (const k of Object.keys(o.args)) if (s[k] != null) a[k] = s[k];
    let on = null; if (o.target) { on = target(o, s); if (!on) return; if (!on.ids.length) { out.empty.push(s.op); return fail(s.op + ': nothing to ' + s.op); } }
    if (o.cost === 'mac') { out.macPhotos += on ? photosOf(on).length : 0; if (out.macPhotos > BUDGET.macPhotos && !opt.confirmed) return fail('the Mac would work on ' + out.macPhotos + ' photos: say yes first'); }
    const c = CAN[s.op] ? CAN[s.op](W, on, a) : true; if (c !== true) return fail(s.op + ': ' + c);
    if (s.op === 'say') { out.says.push(a.text); return; }
    if (s.op === 'count') { out.says.push(on.ids.length + (on.ids.length === 1 ? ' photo' : ' photos')); W.state.last = on.ids.slice(); return; }
    if (s.op === 'copylook') { const f = ev(s.from); if (!f || stop) return; const fp = photosOf(f); if (fp.length !== 1) return fail('copylook: from one photo'); a.from = fp[0]; }
    const eff = { op: s.op, on: on ? on.ids.slice().sort() : null, args: a };
    APPLY(W, eff); out.effects.push(eff);
    if (on && on.k !== 'region') W.state.last = on.ids.slice();
  };
  const exec = L => { for (const s of L) { if (stop) return;
    if ('let' in s) { const x = ev(s.be); if (stop) return; if (!x) return fail('nothing for ' + s.let); env.set(s.let, x); if (x.k !== 'groups' && !x.ids.length) out.empty.push('$' + s.let); continue; }
    if ('for' in s) { const x = ev(s.in); if (!x || stop) return; const list = x.k === 'groups' ? x.list.map(g => g.set) : x.ids.map(id => S(x.k, [id]));
      for (const it of list) { if (++out.iters > BUDGET.iters) return fail('over ' + BUDGET.iters + ' loop turns'); env.set(s.for, it); exec(s.do); } continue; }
    if ('if' in s) { const c = s.if, x = ev(c.empty ?? c.count); if (stop) return; const n = !x ? 0 : x.k === 'groups' ? x.list.length : x.ids.length;
      const yes = 'empty' in c ? n === 0 : c.op === '<' ? n < c.v : c.op === '<=' ? n <= c.v : c.op === '>' ? n > c.v : c.op === '>=' ? n >= c.v : n === c.v; exec(yes ? s.then : (s.else || [])); continue; }
    if ('ask' in s) { out.asked = { ask: s.ask, choices: s.choices || null }; stop = true; return; }
    if ('cant' in s) { out.cant.push(s.cant); continue; }
    call(s); } };
  exec(prog.do);
  if (out.asked) { W.state = st0; out.effects = []; out.ok = true; out.why = 'asked'; }
  if (!out.ok) W.state = st0;
  out.undo = () => { W.state = clone(st0); };
  return out;
}

// what each op needs beyond a target (SPEC §3 can())
const CAN = {
  stitch: (W, on) => on.ids.length < 2 ? 'stitch needs 2 or more photos' : on.ids.length > 12 ? 'at most 12 photos in a panorama' : new Set(on.ids.map(id => W.P[id].fl)).size > 1 ? 'the photos are at different focal lengths' : true,
  hdr: (W, on) => on.ids.length < 2 ? 'needs a bracket of 2 or more' : on.ids.some(id => !W.P[id].stack || W.stacks[W.P[id].stack].kind !== 'bracket') ? 'only a bracket merges' : true,
  join: (W, on) => on.ids.length < 2 ? 'a stack is 2 or more photos' : true,
  split: (W, on) => on.ids.some(id => W.P[id].stack) ? true : 'none of these is in a stack',
  cursor: (W, on) => on.ids.length === 1 ? true : 'the cursor is on one photo (' + on.ids.length + ' named)',
  why: (W, on) => on.ids.length === 1 ? true : 'why takes one photo',
  copylook: () => true,
  crop: (W, on, a) => { if (!a.fl) return true; const wide = on.ids.filter(id => W.P[id].fl && W.P[id].fl > a.fl); return wide.length ? wide.length + ' shot at ' + W.P[wide[0]].fl + ' mm: a ' + a.fl + ' mm look needs a wider frame' : true; },
  heal: (W, on) => on.ids.every(g => ['dust', 'object', 'text'].includes(W.G[g].kind)) ? true : 'heal takes dust, small objects or text',
  remove: (W, on) => on.ids.every(g => ['person', 'object', 'text'].includes(W.G[g].kind)) ? true : 'remove takes people, objects or text',
  mask: (W, on) => on.ids.every(g => ['sky', 'subject', 'background', 'person', 'face'].includes(W.G[g].kind)) ? true : 'a mask is sky, subject, background, a person or a face',
  tv: (W, on, a) => a.kind === 'compare' && (on.ids.length < 2 || on.ids.length > 4) ? 'compare takes 2–4 photos (' + on.ids.length + ')' : a.kind === 'full' && on.ids.length !== 1 ? 'full screen is one photo' : true,
  keep: (W, on) => on.ids.some(id => !W.state.kept.includes(id)) ? true : 'already kept',
  unkeep: (W, on) => on.ids.some(id => W.state.kept.includes(id)) ? true : 'none of these is kept',
};

// the simulated apply: the world's state after the op (the page's own state when the op runs there)
function APPLY(W, e) {
  const s = W.state, a = e.args, ids = e.on || [];
  const look = (id, f) => { s.looks[id] = Object.assign({}, s.looks[id] || {}, f); };
  switch (e.op) {
    case 'view': s.view = ids.slice(); break;
    case 'select': s.sel = ids.slice(); break;
    case 'cursor': s.cursor = ids[0]; break;
    case 'goto': s.at = a.at; break;
    case 'back': s.view = null; s.tv = null; s.groupBy = null; break;
    case 'home': s.view = null; s.tv = null; s.groupBy = null; s.orderBy = null; s.sel = []; break;
    case 'group': s.groupBy = a.by; break;
    case 'order': s.orderBy = a.by + ':' + (a.dir || (a.by === 'time' ? 'asc' : 'desc')); break;
    case 'breaks': s.breaks = a.sec ?? a.v; break;
    case 'zoom': s.zoom = a.reset ? 'home' : a.per ? a.per + '/row' : (s.zoom || 0) + a.step; break;
    case 'stacks': s.unf = a.v === 'open'; break;
    case 'stack': s.open = a.v === 'open' ? W.P[ids[0]].stack : null; break;
    case 'move': s.moves.push({ ids, to: a.to }); break;
    case 'join': s.joins.push(ids); break;
    case 'split': s.splits.push(ids); break;
    case 'lock': s.lock = a.v; break;
    case 'mode': s.mode = a.v; break;
    case 'layout': s.layout = { by: a.by, lanes: !!a.lanes, ids }; break;
    case 'keep': ids.forEach(id => { if (!s.kept.includes(id)) s.kept.push(id); }); break;
    case 'unkeep': s.kept = s.kept.filter(id => !ids.includes(id)); break;
    case 'mark': ids.forEach(id => { s.marks[id] = a.word === 'none' ? undefined : a.word; }); break;
    case 'tv': s.tv = { kind: a.kind, ids }; break;
    case 'overlay': s.overlay = a.what === 'none' ? null : a.what; break;
    case 'look': ids.forEach(id => look(id, { [a.key]: a.auto ? 'auto' : a.to != null ? '=' + a.to : (+((s.looks[id] || {})[a.key] || 0) + a.by) })); break;
    case 'crop': ids.forEach(id => look(id, { crop: a.ratio || (a.fl ? a.fl + 'mm' : a.mm), anchor: a.anchor || 'subject' })); break;
    case 'straighten': ids.forEach(id => look(id, { rot: a.auto ? 'auto' : a.deg })); break;
    case 'heal': ids.forEach(g => { const id = W.G[g].photo; look(id, { heal: ((s.looks[id] || {}).heal || 0) + 1 }); }); break;
    case 'remove': ids.forEach(g => { const id = W.G[g].photo; look(id, { remove: ((s.looks[id] || {}).remove || 0) + 1 }); }); break;
    case 'mask': ids.forEach(g => { const r = W.G[g], id = r.photo; look(id, { ['mask:' + r.kind + ':' + a.key]: a.by }); }); break;
    case 'copylook': ids.forEach(id => { if (id !== a.from) s.looks[id] = Object.assign({}, s.looks[a.from] || {}); }); break;
    case 'stitch': case 'hdr': { const id = 'n' + (s.made.length + 1); s.made.push({ id, from: ids, kind: e.op }); W.P[id] = Object.assign({}, W.P[ids[0]], { id, made: true, stack: null, tall: e.op === 'stitch' ? false : W.P[ids[0]].tall }); e.made = id; break; }
    case 'set': s.sets[a.name] = ids.slice(); break;
    case 'variant': ids.forEach(id => s.variants.push({ of: id, name: a.name || '' })); break;
    case 'export': s.exports.push({ ids, as: a.as }); break;
    case 'why': break;
  }
}

// "her", "him", "them" (a person): on screen first (the cursor's photo, then the selection), then the last turn's person, then the shoot's only named person.
// Never by a guessed gender: Lumina knows names, not pronouns. Two or more at a level: one question.
export function resolvePerson(W) {
  const s = W.state, P = id => W.P[id], named = ids => [...new Set(ids.flatMap(id => (P(id) ? P(id).people : []).map(x => x.name).filter(Boolean)))];
  const one = L => { const n = named(L); return n.length === 1 ? { name: n[0] } : n.length > 1 ? { ask: { ask: 'who: ' + n.slice(0, 3).join(' or ') + '?', choices: n.slice(0, 4) } } : null; };
  const r = (s.cursor && one([s.cursor])) || (s.sel.length && one(s.sel)) || (s.lastPerson && { name: s.lastPerson }) || (s.last && s.last.length && one(s.last)); if (r) return r;
  const all = Object.keys(W.people); if (all.length === 1) return { name: all[0] };
  return { ask: { ask: all.length ? 'who: ' + all.slice(0, 3).join(' or ') + '?' : 'no one is named in this shoot yet', choices: all.length > 1 ? all.slice(0, 4) : null } };
}

// image match where the fixture holds no score for a phrase: the words of the phrase against the photo's tags (a stand-in for SigLIP)
function matchGuess(p, q) { const w = q.split(/\s+/).filter(x => x.length > 2); if (!w.length) return 0; const hit = w.filter(x => p.tags.some(t => t === x || t === x.replace(/s$/, '') || t.startsWith(x.replace(/s$/, '')))).length; return hit === w.length ? 0.3 : hit ? 0.06 : 0.005; }

// ---- effects as the eval compares them --------------------------------------------------------------
export function effectKey(e) { const a = Object.keys(e.args || {}).sort().map(k => k + '=' + (typeof e.args[k] === 'object' ? JSON.stringify(e.args[k]) : e.args[k])).join(','); return e.op + '(' + a + ')' + (e.on ? '[' + e.on.join(',') + ']' : ''); }
export function opKey(e) { const a = Object.keys(e.args || {}).filter(k => !['from'].includes(k)).sort().map(k => k + '=' + (typeof e.args[k] === 'object' ? JSON.stringify(e.args[k]) : e.args[k])).join(','); return e.op + '(' + a + ')'; }
