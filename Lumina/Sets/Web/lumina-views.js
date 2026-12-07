// lumina-views.js: temporary views on the Sort canvas, written as a typed view spec (docs/ask-canvas/VIEWS.md).
// The ask line picks the view that suits the question, as a chat picks a chart: "which is sharpest?" → 2–4 side by side with focus
// peaks; "did I get everyone?" → clusters with a count on each; "what's blown?" → a grid of the blown ones, most clipped first, with
// the clipping map. A spec is JSON checked against the grammar below (never HTML, never code: every string it carries is shown as
// text). A view is temporary: one ⌘Z, esc goes back, a hand edit wins (a new arrangement by hand drops the view's overlays).
// It works with no model: the rule table (fromText) turns a typed phrase into the same spec a planner would emit.
//
//   LuminaViews.GRAMMAR / SCHEMA         the primitives and a JSON schema for constrained decoding
//   LuminaViews.validate(spec)           {ok, errs[]}: strict, changes nothing
//   LuminaViews.nearest(spec)            {spec, fixed[]}: the nearest valid view (always valid; {v:1, layout:'grid'} at worst)
//   LuminaViews.compile(spec, world)     {layout, ids, sections, draw, words, say, ...}: pure, no DOM (the fixture tests run it in node)
//   LuminaViews.fromText(text, ctx)      {spec} | {ask, choices, specs} | null: the AI-off path (a small rule table)
//   LuminaViews.renderView(spec)         on the page: luminaCanvas.do({op:'vw', spec})
// On the page it adds one canvas op (CV_OPS.vw), one canvas element kind (CV_ELEMS.view: the overlays) and four methods
// (vwRender, vwGo, vwEsc, vwCur, vwWorld) to the page's class through LuminaCanvas.install, so it needs no edit of its own there.
// Motion: lumina-motion.js's springs when loaded (soft for the view coming in, snap for its words), else a short fade.
(function (root) {
  'use strict';
  const LV = { all: false };   // LuminaViews, filled in at the end
  const LAYOUTS = ['grid', 'strip', 'compare', 'pairs', 'timeline', 'clusters', 'big'];
  const GROUPS = ['moment', 'burst', 'person', 'lens', 'hour', 'place', 'focus', 'exposure', 'subject'];
  const ORDERS = ['time', 'sharpness', 'faces', 'score', 'clipped', 'given'];
  const OVERLAYS = ['flaws', 'peaks', 'clipping', 'count', 'caption', 'histogram', 'why'];
  const ONLY = ['blown', 'soft', 'sharp', 'people', 'eyes-shut', 'kept', 'unkept', 'stacked'];
  const ON = ['shown', 'all', 'these', 'kept', 'unkept', 'here'];
  const KEYS = ['v', 'layout', 'on', 'only', 'group', 'sub', 'per', 'order', 'dir', 'n', 'overlays', 'caption', 'words', 'sections'];
  const LIMIT = { sections: 8, compareMin: 2, compareMax: 4, draw: 24, caption: 60, name: 40, ids: 2000, n: 500, pairs: 8, strip: 12, per: 4, word: 16 };
  // which overlays each layout can draw: tiles on the Sort grid and the side-by-side pane carry pixel overlays; the one-at-a-time views
  // (strip, big) are the page's own full views and take only words
  const PIXEL = ['flaws', 'peaks', 'clipping', 'histogram', 'why'];
  const CAN_OV = { grid: OVERLAYS, clusters: OVERLAYS, pairs: OVERLAYS, timeline: OVERLAYS, compare: ['flaws', 'peaks', 'clipping', 'histogram', 'why', 'caption'], strip: ['flaws', 'peaks', 'clipping', 'histogram', 'why', 'caption'], big: ['caption'] };
  const DEF_ORDER = { compare: 'score', pairs: 'time', timeline: 'time' };
  const GROUP_WORD = { moment: 'moment', burst: 'burst', person: 'faces', lens: 'lens', hour: 'hour', place: 'scene', focus: 'focus', exposure: 'exposure', subject: 'subject' };
  // groups whose sections have a fixed order (sharp before soft, people before details before venue); the others come in the order of their best photo
  const RANKED = ['focus', 'exposure', 'subject', 'person'];
  const ORDER_WORD = { given: 'in the order given', time: 'in time order', sharpness: 'sharpest first', faces: 'most faces first', score: 'best first', clipped: 'most clipped first' };
  const ORDER_UP = { given: 'the order given, reversed', time: 'newest first', sharpness: 'softest first', faces: 'fewest faces first', score: 'weakest first', clipped: 'least clipped first' };
  const orderWord = (o, d) => (o === 'time' || o === 'given' ? d === 'desc' : d === 'asc') ? ORDER_UP[o] : ORDER_WORD[o];
  const LAYOUT_WORD = { grid: 'a grid', strip: 'in a row', compare: 'side by side', pairs: 'in pairs', timeline: 'a timeline', clusters: 'in clusters', big: 'one large, a filmstrip beside' };

  const GRAMMAR = { layouts: LAYOUTS, groups: GROUPS, orders: ORDERS, overlays: OVERLAYS, only: ONLY, on: ON, keys: KEYS, limits: LIMIT, overlaysBy: CAN_OV };
  const SCHEMA = { type: 'object', description: 'A temporary view of the Sort canvas. It never keeps, rejects or removes a photo: what it leaves out is set aside, folded with a count; esc or one undo restores the canvas exactly.', additionalProperties: false, required: ['v', 'layout'], properties: {
    v: { const: 1 }, layout: { enum: LAYOUTS },
    on: { anyOf: [{ enum: ON }, { type: 'object', additionalProperties: false, required: ['ids'], properties: { ids: { type: 'array', maxItems: LIMIT.ids, items: { type: 'string', maxLength: 64 } } } }] },
    only: { enum: ONLY }, group: { enum: GROUPS }, sub: { enum: GROUPS }, per: { type: 'integer', minimum: 1, maximum: LIMIT.per }, order: { enum: ORDERS }, dir: { enum: ['asc', 'desc'] }, n: { type: 'integer', minimum: 1, maximum: LIMIT.n },
    overlays: { type: 'array', maxItems: OVERLAYS.length, uniqueItems: true, items: { enum: OVERLAYS } },
    caption: { type: 'string', maxLength: LIMIT.caption },
    words: { type: 'object', maxProperties: LIMIT.ids, additionalProperties: { type: 'string', maxLength: LIMIT.word } },
    sections: { type: 'array', maxItems: LIMIT.sections, items: { type: 'object', additionalProperties: false, required: ['name', 'ids'], properties: {
      name: { type: 'string', maxLength: LIMIT.name }, ids: { type: 'array', maxItems: LIMIT.ids, items: { type: 'string', maxLength: 64 } }, fold: { type: 'boolean' } } } } } };

  // what each key means, for a planner's tool list (luminaViews.schema): the words a model reads, not rules (validate holds those)
  const DESC = { v: 'always 1', layout: 'grid: tiles in time rows · compare: 2–4 large side by side · pairs: the best two of each burst or moment · timeline: sections by hour · clusters: one section per group · strip: a row, one at a time · big: one large with a filmstrip',
    on: 'which photos: shown (default), all, these (the selection), here (the cursor\'s row), kept, unkept, or {ids}', only: 'keep only photos that are …',
    group: 'one section per value, each under a divider with its name, count and time span; ranked groups (focus, exposure, subject, person) come in a fixed order',
    sub: 'split each group once more (one level of nesting at most)', per: 'show only the best N of each section by order; the others are set aside, folded, never removed',
    order: 'which photos come first (and which survive n / per); given = the order of on.ids / each section\'s ids, for a rank by a signal the enum lacks; inside a section the photos stay in time rows', dir: 'desc = most first (time: asc = oldest first)', n: 'at most n photos (compare: 2–4)',
    overlays: 'drawn over the photos: flaws (words), peaks (focus peaking), clipping (blown map), histogram, why (the number the order used), count, caption (needs caption)',
    words: 'the why word per photo, {id: text ≤ 16}: a planner\'s own number ("ISO 3200") instead of the order\'s', caption: 'one line of plain text', sections: 'named sections of ids instead of a group (at most 8)' };
  const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const str = (x, n) => typeof x === 'string' && x.length <= n;
  const clean = (x, n) => String(x).replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const isIds = a => Array.isArray(a) && a.length <= LIMIT.ids && a.every(v => (typeof v === 'string' && v.length <= 64) || (typeof v === 'number' && isFinite(v)));

  // ——— the checker: every rule a view must keep, each failure in a few words
  function validate(s) {
    const E = [];
    if (!isObj(s)) return { ok: false, errs: ['a view is an object'] };
    for (const k of Object.keys(s)) if (!KEYS.includes(k)) E.push('no key ' + String(k).slice(0, 20));
    if (s.v !== 1) E.push('v must be 1');
    if (!LAYOUTS.includes(s.layout)) E.push('layout is one of ' + LAYOUTS.join(', '));
    if (s.on != null && !(ON.includes(s.on) || (isObj(s.on) && Object.keys(s.on).length === 1 && isIds(s.on.ids)))) E.push('on is ' + ON.join(', ') + ' or {ids}');
    if (s.only != null && !ONLY.includes(s.only)) E.push('only is one of ' + ONLY.join(', '));
    if (s.group != null && !GROUPS.includes(s.group)) E.push('group is one of ' + GROUPS.join(', '));
    if (s.sub != null && !GROUPS.includes(s.sub)) E.push('sub is one of ' + GROUPS.join(', '));
    if (s.per != null && !(Number.isInteger(s.per) && s.per >= 1 && s.per <= LIMIT.per)) E.push('per is 1 to ' + LIMIT.per);
    if (s.order != null && !ORDERS.includes(s.order)) E.push('order is one of ' + ORDERS.join(', '));
    if (s.dir != null && s.dir !== 'asc' && s.dir !== 'desc') E.push('dir is asc or desc');
    if (s.n != null && !(Number.isInteger(s.n) && s.n >= 1 && s.n <= LIMIT.n)) E.push('n is 1 to ' + LIMIT.n);
    if (s.overlays != null) { if (!Array.isArray(s.overlays) || s.overlays.some(o => !OVERLAYS.includes(o)) || new Set(s.overlays).size !== s.overlays.length) E.push('overlays are ' + OVERLAYS.join(', ') + ', each once'); }
    if (s.words != null && !(isObj(s.words) && Object.keys(s.words).length <= LIMIT.ids && Object.values(s.words).every(v => str(v, LIMIT.word)))) E.push('words is {id: text of ' + LIMIT.word + ' characters at most}');
    if (s.caption != null && !str(s.caption, LIMIT.caption)) E.push('caption is text, ' + LIMIT.caption + ' characters at most');
    if (s.sections != null) {
      if (!Array.isArray(s.sections) || !s.sections.length || s.sections.length > LIMIT.sections) E.push('sections: 1 to ' + LIMIT.sections);
      else s.sections.forEach((x, i) => { if (!isObj(x) || Object.keys(x).some(k => !['name', 'ids', 'fold'].includes(k)) || !str(x.name, LIMIT.name) || !x.name.trim() || !isIds(x.ids) || !x.ids.length || (x.fold != null && typeof x.fold !== 'boolean')) E.push('section ' + (i + 1) + ' needs a name and photos'); });
    }
    if (E.length) return { ok: false, errs: E };
    // composition: what goes with what
    const L = s.layout, ov = s.overlays || [];
    if (s.group && s.sections) E.push('group or sections, not both');
    if (s.sub && !s.group) E.push('sub splits a group: it needs one');
    if (s.sub && s.sub === s.group) E.push('sub is another group than group');
    if (s.sub && (L === 'pairs' || L === 'timeline')) E.push(LAYOUT_WORD[L] + ' nests no groups');
    if (s.per != null && !s.group && !s.sections) E.push('per is the best of each group: it needs one');
    if (s.per != null && L === 'pairs') E.push('pairs are two of each already');
    if (L === 'clusters' && !s.group && !s.sections) E.push('clusters need a group or sections');
    if (L === 'pairs' && s.group && s.group !== 'burst' && s.group !== 'moment') E.push('pairs come from bursts or moments');
    if (L === 'pairs' && s.order && s.order !== 'time') E.push('pairs are in time order (the better of each first)');
    if ((L === 'compare' || L === 'strip' || L === 'big') && (s.group || s.sections)) E.push(LAYOUT_WORD[L] + ' takes no groups');
    if (L === 'compare' && s.n != null && (s.n < LIMIT.compareMin || s.n > LIMIT.compareMax)) E.push('side by side takes 2 to 4');
    if (L === 'strip' && s.n != null && s.n > LIMIT.strip) E.push('a row takes ' + LIMIT.strip + ' at most');
    if (L === 'timeline' && s.order && s.order !== 'time') E.push('a timeline is in time order');
    if (L === 'timeline' && s.group && s.group !== 'hour' && s.group !== 'moment') E.push('a timeline groups by hour or moment');
    ov.forEach(o => { if (!CAN_OV[L].includes(o)) E.push(LAYOUT_WORD[L] + ' shows no ' + o); });
    if (ov.includes('count') && !s.group && !s.sections && L !== 'timeline') E.push('a count goes on groups');
    if (ov.includes('caption') && !(typeof s.caption === 'string' && s.caption.trim())) E.push('the caption overlay needs caption text');
    return E.length ? { ok: false, errs: E } : { ok: true, errs: [] };
  }

  // ——— the nearest valid view: repair in a fixed order, say each repair; a hostile or broken spec becomes a plain grid
  function nearest(s0) {
    const F = [];
    if (!isObj(s0)) return { spec: { v: 1, layout: 'grid' }, fixed: ['not a view: a grid'] };
    const s = {};
    for (const k of Object.keys(s0)) if (!KEYS.includes(k)) F.push('dropped ' + String(k).slice(0, 20));
    s.v = 1; if (s0.v !== 1) F.push('v set to 1');
    s.layout = LAYOUTS.includes(s0.layout) ? s0.layout : (F.push('layout ' + String(s0.layout).slice(0, 20) + ' → grid'), 'grid');
    if (s0.on != null) { if (ON.includes(s0.on)) s.on = s0.on; else if (isObj(s0.on) && Array.isArray(s0.on.ids)) { const ids = s0.on.ids.filter(v => (typeof v === 'string' && v.length <= 64) || (typeof v === 'number' && isFinite(v))).map(String).slice(0, LIMIT.ids); if (ids.length) s.on = { ids }; else F.push('no photos named: what shows'); } else F.push('on → what shows'); }
    if (s0.only != null) { if (ONLY.includes(s0.only)) s.only = s0.only; else F.push('dropped only ' + String(s0.only).slice(0, 20)); }
    if (s0.group != null) { if (GROUPS.includes(s0.group)) s.group = s0.group; else F.push('dropped group ' + String(s0.group).slice(0, 20)); }
    if (s0.sub != null) { if (GROUPS.includes(s0.sub)) s.sub = s0.sub; else F.push('dropped sub ' + String(s0.sub).slice(0, 20)); }
    if (s0.per != null) { const n = Math.round(Number(s0.per)); if (isFinite(n) && n >= 1) { s.per = Math.min(LIMIT.per, n); if (s.per !== s0.per) F.push('per → ' + s.per); } else F.push('dropped per'); }
    if (s0.order != null) { if (ORDERS.includes(s0.order)) s.order = s0.order; else F.push('dropped order ' + String(s0.order).slice(0, 20)); }
    if (s0.dir === 'asc' || s0.dir === 'desc') s.dir = s0.dir; else if (s0.dir != null) F.push('dropped dir');
    if (s0.n != null) { const n = Math.round(Number(s0.n)); if (isFinite(n) && n >= 1) { s.n = Math.min(LIMIT.n, n); if (s.n !== s0.n) F.push('n → ' + s.n); } else F.push('dropped n'); }
    if (typeof s0.caption === 'string' && clean(s0.caption, LIMIT.caption)) { s.caption = clean(s0.caption, LIMIT.caption); if (s.caption !== s0.caption) F.push('caption cleaned to ' + LIMIT.caption + ' characters of text'); } else if (s0.caption != null) F.push('dropped caption');
    if (s0.words != null) { if (isObj(s0.words)) { const w = {}; let cut = false; Object.keys(s0.words).slice(0, LIMIT.ids).forEach(k => { const v = s0.words[k]; if (typeof v === 'string' || typeof v === 'number') { const c = clean(v, LIMIT.word); if (c) { w[String(k).slice(0, 64)] = c; if (c !== String(v)) cut = true; } else cut = true; } else cut = true; }); if (Object.keys(w).length) s.words = w; if (cut) F.push('words cleaned to ' + LIMIT.word + ' characters of text'); } else F.push('dropped words'); }
    if (Array.isArray(s0.overlays)) { const o = [...new Set(s0.overlays.filter(x => OVERLAYS.includes(x)))]; if (o.length !== s0.overlays.length) F.push('dropped unknown overlays'); if (o.length) s.overlays = o; }
    if (Array.isArray(s0.sections)) { const S = s0.sections.filter(x => isObj(x) && typeof x.name === 'string' && clean(x.name, LIMIT.name) && Array.isArray(x.ids)).map(x => ({ name: clean(x.name, LIMIT.name), ids: x.ids.filter(v => typeof v === 'string' || (typeof v === 'number' && isFinite(v))).map(String).slice(0, LIMIT.ids), ...(x.fold === true ? { fold: true } : {}) })).filter(x => x.ids.length);
      if (S.length > LIMIT.sections) { F.push('sections past ' + LIMIT.sections + ' joined into the last'); const rest = S.slice(LIMIT.sections - 1); S.length = LIMIT.sections - 1; S.push({ name: 'the rest', ids: rest.flatMap(x => x.ids) }); }
      if (S.length) s.sections = S; else F.push('dropped empty sections'); }
    // composition, the nearest that holds
    const L = s.layout;
    if (s.group && s.sections) { delete s.group; F.push('sections win over group'); }
    if ((L === 'compare' || L === 'strip' || L === 'big') && (s.group || s.sections)) { if (s.group) { s.layout = 'clusters'; F.push(LAYOUT_WORD[L] + ' takes no groups: clusters'); } else { s.on = { ids: s.sections.flatMap(x => x.ids) }; delete s.sections; F.push('sections joined: ' + LAYOUT_WORD[L] + ' shows one set'); } }
    if (s.sub && !s.group) { if (s.sections) { delete s.sub; F.push('sections nest no further'); } else { s.group = s.sub; delete s.sub; F.push('sub without a group: the group'); if (['compare', 'strip', 'big', 'grid'].includes(s.layout)) s.layout = 'clusters'; } }
    if (s.sub && s.sub === s.group) { delete s.sub; F.push('dropped sub: the same as group'); }
    if (s.layout === 'clusters' && !s.group && !s.sections) { s.group = 'moment'; F.push('clusters need a group: by moment'); }
    if (s.sub && (s.layout === 'pairs' || s.layout === 'timeline')) { F.push(LAYOUT_WORD[s.layout] + ' nests no groups: clusters'); s.layout = 'clusters'; }
    if (s.per != null && s.layout === 'pairs') { delete s.per; F.push('pairs are two of each already'); }
    if (s.per != null && !s.group && !s.sections) { s.group = 'moment'; if (['compare', 'strip', 'big', 'grid'].includes(s.layout)) s.layout = 'clusters'; F.push('the best of each: by moment'); }
    if (s.layout === 'pairs' && s.group && s.group !== 'burst' && s.group !== 'moment') { s.layout = 'clusters'; F.push('pairs come from bursts: clusters by ' + s.group); }
    if (s.layout === 'pairs' && s.order && s.order !== 'time') { delete s.order; F.push('pairs are in time order'); }
    if (s.layout === 'compare' && s.n != null && s.n > LIMIT.compareMax) { s.n = LIMIT.compareMax; F.push('side by side takes 4 at most: the first 4'); }
    if (s.layout === 'compare' && s.n === 1) { s.layout = 'big'; delete s.n; F.push('one photo: one large'); }
    if (s.layout === 'strip' && s.n != null && s.n > LIMIT.strip) { s.n = LIMIT.strip; F.push('a row takes ' + LIMIT.strip + ' at most'); }
    if (s.layout === 'timeline' && s.order && s.order !== 'time') { s.layout = 'grid'; s.group = s.group || 'hour'; F.push('a timeline is in time order: a grid by hour, ' + ORDER_WORD[s.order]); }
    if (s.layout === 'timeline' && s.group && s.group !== 'hour' && s.group !== 'moment') { s.layout = 'clusters'; F.push('a timeline groups by hour: clusters by ' + s.group); }
    if (s.overlays) {
      const ok = CAN_OV[s.layout], gone = s.overlays.filter(o => !ok.includes(o)); if (gone.length) { s.overlays = s.overlays.filter(o => ok.includes(o)); F.push(LAYOUT_WORD[s.layout] + ' shows no ' + gone.join(', ')); }
      if (s.overlays.includes('count') && !s.group && !s.sections && s.layout !== 'timeline') { s.overlays = s.overlays.filter(o => o !== 'count'); F.push('a count goes on groups'); }
      if (s.overlays.includes('caption') && !s.caption) { s.overlays = s.overlays.filter(o => o !== 'caption'); F.push('no caption text'); }
      if (!s.overlays.length) delete s.overlays;
    }
    const v = validate(s); if (!v.ok) return { spec: { v: 1, layout: 'grid' }, fixed: F.concat(v.errs.map(e => 'still: ' + e), ['a grid']) };
    return { spec: s, fixed: F };
  }

  // ——— the world a view is compiled against (plain data; the page builds it in vwWorld, the tests by hand):
  // {photos: [{id, t, name, sharp 0..1|null, faces n|null, clip % |null, score|null, lens, row, rowName, burst|null, kept, people, shut, soft, blown, flaws:[words]}] in page order,
  //  shown: [ids] what the canvas shows, these: [ids] the selection (or the cursor's stack), here: [ids] the cursor's row}
  const hourOf = t => { if (t == null) return null; const d = new Date(t); return d.getHours(); };
  const hh = h => (h < 10 ? '0' : '') + h + ':00';
  const clock = t => { if (t == null) return ''; const d = new Date(t); return (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes(); };
  const pct = v => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10) + ' %';
  const KEY = {
    given: p => p._at == null ? Infinity : p._at,
    time: p => p.t == null ? Infinity : p.t,
    sharpness: p => p.sharp == null ? -1 : p.sharp,
    faces: p => p.faces == null ? -1 : p.faces,
    score: p => p.score != null ? p.score : p.sharp != null ? p.sharp * 100 : -1,
    clipped: p => p.clip == null ? -1 : p.clip
  };
  const WHY = {
    time: p => clock(p.t), sharpness: p => p.sharp == null ? 'not measured' : 'focus ' + Math.round(p.sharp * 100),
    faces: p => p.faces == null ? 'faces ?' : p.faces === 1 ? '1 face' : p.faces + ' faces', score: p => p.score == null ? (p.sharp == null ? '' : 'focus ' + Math.round(p.sharp * 100)) : 'score ' + Math.round(p.score),
    clipped: p => p.clip == null ? 'not measured' : pct(p.clip) + ' clipped'
  };
  const ONLYF = { blown: p => !!p.blown, soft: p => !!p.soft, sharp: p => p.sharp != null && !p.soft, people: p => p.faces != null ? p.faces > 0 : !!p.people,   /* the same as the focus and subject sections */ 'eyes-shut': p => !!p.shut, kept: p => !!p.kept, unkept: p => !p.kept, stacked: p => p.burst != null };
  // an ask that finds nothing still answers, with a count of what was looked at (never a match it did not find): which photos a filter could judge
  const READ = { blown: p => p.clip != null || p.blown, soft: p => p.sharp != null || p.soft, sharp: p => p.sharp != null || p.soft, people: p => p.faces != null || p.people, 'eyes-shut': p => !!p.eyesRead || p.shut };
  const NONE = { blown: 'nothing blown found', soft: 'nothing soft found', sharp: 'nothing sharp found', people: 'no one found', 'eyes-shut': 'no closed eyes found', kept: 'no keepers yet', unkept: 'everything here is kept', stacked: 'no stacks found' };
  const ONLY_WORD = { blown: 'blown', soft: 'soft', sharp: 'sharp', people: 'with people', 'eyes-shut': 'eyes shut', kept: 'kept', unkept: 'not kept', stacked: 'in stacks' };
  function groupKey(g, p) {
    if (g === 'hour') { const h = hourOf(p.t); return h == null ? ['?', 'no time'] : [h, hh(h) + '–' + hh((h + 1) % 24)]; }
    if (g === 'lens') return [p.lens || '?', p.lens || 'lens not known'];
    if (g === 'burst') return p.burst != null ? ['b' + p.burst, 'burst · ' + clock(p.t)] : ['single', 'on their own'];
    if (g === 'place') return [p.row, p.rowName || 'scene'];
    if (g === 'moment') return [p.moment, 'moment · ' + clock(p.t)];
    if (g === 'focus') return p.soft ? [1, 'soft'] : p.sharp == null ? [2, 'focus not measured'] : [0, 'sharp'];
    if (g === 'exposure') return p.blown ? [0, 'blown'] : p.dark ? [1, 'dark'] : p.clip == null && p.sharp == null ? [3, 'not measured'] : [2, 'well exposed'];
    if (g === 'subject') { if (p.faces != null ? p.faces > 0 : p.people) return [0, 'people'];   /* a face, not Vision's people label (it names hands at work too: those are details) */ const T = p.tags || []; if (T.some(x => VENUE.test(x))) return [2, 'venue']; return T.length || p.faces === 0 ? [1, 'details'] : [3, 'not read yet']; }   /* no one in it, no scene word: a detail; one name per key, so the order never renames a section */
    if (g === 'person') { const f = p.faces; return f == null ? ['?', 'faces not read'] : f === 0 ? [0, 'no one'] : f === 1 ? [1, 'one person'] : f === 2 ? [2, 'two people'] : [3, 'groups of 3+']; }
    return ['all', 'all'];
  }
  // the scene words (Vision's labels) that make a photo with no one in it the venue rather than a detail
  const VENUE = /^(interior_room|room|hall|structure|building|architecture|brick|wall|ceiling|portal|tent|stage|outdoor|land|grass|path|fence|sky|tree|garden|street|house|venue|furniture|chandelier)$/;
  // moments without the Mac's FeaturePrint: photos in one row, each within 30 s of the one before (lumina-core's MOMENT.gap)
  function moments(P) { let m = 0, prev = null; P.forEach(p => { if (!prev || prev.row !== p.row || p.t == null || prev.t == null || p.t - prev.t > 30000) m++; p.moment = m; prev = p; }); }

  // one group's sections over ids (kept in the order given): ranked groups in their fixed order, hours by the clock, the rest by their first photo
  function groupBy(g, ids, byM, L, inner) { const M = new Map(); ids.forEach(id => { const [k, name] = groupKey(g, byM.get(id)); const key = String(k); if (!M.has(key)) M.set(key, { name, ids: [], k }); M.get(key).ids.push(id); });
    const G = [...M.values()]; const t0 = x => Math.min(...x.ids.map(id => KEY.time(byM.get(id)))); if (g === 'moment' || g === 'burst' || g === 'place') G.sort((a, b) => t0(a) - t0(b)); else if (g === 'hour' || L === 'timeline' || RANKED.includes(g)) G.sort((a, b) => (a.k === '?') - (b.k === '?') || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0));
    return G.map(x => ({ name: x.name, ids: x.ids })); }
  // a section's own time span: the break in the time axis says where each section sits in the day
  const spanOf = (ids, byM) => { const T = ids.map(id => byM.get(id).t).filter(t => t != null).sort((a, b) => a - b); if (!T.length) return ''; const a = clock(T[0]), b = clock(T[T.length - 1]); return a === b ? a : a + '–' + b; };
  function compile(spec0, W) {
    const R = nearest(spec0), s = R.spec, L = s.layout, P0 = (W && W.photos) || [], by = new Map(P0.map(p => [String(p.id), p]));
    const P = P0.map(p => ({ ...p })); moments(P); const byM = new Map(P.map(p => [String(p.id), p]));
    let on = s.on || (L === 'compare' && W.these && W.these.length >= 2 ? 'these' : 'shown'), base;
    if (isObj(on)) base = on.ids.filter(id => byM.has(id));
    else if (on === 'all') base = P.map(p => String(p.id));
    else if (on === 'these') base = (W.these && W.these.length ? W.these : W.shown || []).map(String).filter(id => byM.has(id));
    else if (on === 'here') base = (W.here && W.here.length ? W.here : W.shown || []).map(String).filter(id => byM.has(id));
    else if (on === 'kept' || on === 'unkept') base = P.filter(p => on === 'kept' ? p.kept : !p.kept).map(p => String(p.id));
    else base = (W.shown && W.shown.length ? W.shown : P.map(p => p.id)).map(String).filter(id => byM.has(id));
    let ids = base.slice();
    { const G = isObj(on) ? on.ids : s.sections ? s.sections.flatMap(x => x.ids) : null; const at = new Map((G || []).map((id, i) => [String(id), i])); byM.forEach((p, id) => { p._at = at.has(id) ? at.get(id) : null; }); }
    const looked = base.length, read = s.only && READ[s.only] ? base.filter(id => READ[s.only](byM.get(id))).length : looked;
    if (s.only) ids = ids.filter(id => ONLYF[s.only](byM.get(id)));
    const order = s.order || DEF_ORDER[L] || (s.only === 'blown' ? 'clipped' : 'time'), dir = s.dir || (order === 'time' || order === 'given' ? 'asc' : 'desc');
    const pos = new Map(ids.map((id, i) => [id, i]));
    ids.sort((a, b) => { const x = KEY[order](byM.get(a)), y = KEY[order](byM.get(b)); return x === y ? pos.get(a) - pos.get(b) : dir === 'asc' ? x - y : y - x; });
    let n = s.n; if (L === 'compare') n = Math.max(LIMIT.compareMin, Math.min(LIMIT.compareMax, n || LIMIT.compareMax)); if (L === 'strip') n = Math.min(LIMIT.strip, n || 8);
    if (n) ids = ids.slice(0, n);
    // sections: given, or from the group (in the order their best photo comes), at most 8: the smallest join "the rest"
    let sections = null;
    if (s.sections) { const seen = new Set(); sections = s.sections.map(x => ({ name: x.name, ids: x.ids.map(String).filter(id => byM.has(id) && !seen.has(id) && (seen.add(id), true)), fold: !!x.fold })).filter(x => x.ids.length); ids = sections.flatMap(x => x.ids); }
    else if (s.group && L !== 'pairs') { sections = groupBy(s.group, ids, byM, L);
      if (s.sub) sections = sections.flatMap(x => { const G = groupBy(s.sub, x.ids, byM, 'clusters', true); return G.length < 2 ? [x] : G.map(y => ({ name: x.name + ' · ' + y.name, ids: y.ids })); }); }
    // flip: a ranked sort's sections the other way round (soft before sharp), the ones not measured or read still last
    if (sections && RANKED.includes(s.group) && !s.sub && (order === 'time' ? s.dir === 'desc' : s.dir === 'asc')) { const z = x => /not measured|not read/.test(x.name); sections = sections.filter(x => !z(x)).reverse().concat(sections.filter(z)); }
    // per: the best few shots of each section (by the order). A burst is one shot: the page shows a stack whole, so its frames come
    // with it and are counted as shown; the others are set aside with the photos the view does not show
    if (sections && s.per && L !== 'pairs') { const BF = new Map(); P.forEach(p => { if (p.burst != null) { const k = String(p.burst); if (!BF.has(k)) BF.set(k, []); BF.get(k).push(String(p.id)); } });
      const better = (a, b) => { const u = KEY[order](byM.get(a)), w = KEY[order](byM.get(b)); return u === w ? 0 : dir === 'asc' ? u - w : w - u; };
      sections = sections.map(x => { const U = new Map(); x.ids.forEach(id => { const b = byM.get(id).burst, k = b != null ? 'b' + b : id; if (!U.has(k) || better(id, U.get(k).top) < 0) U.set(k, { top: id, ids: b != null ? BF.get(String(b)) : [id] }); });
        const take = [...U.values()].sort((a, b) => better(a.top, b.top)).slice(0, s.per), keep = new Set(take.flatMap(u => u.ids)); return { ...x, ids: x.ids.concat(take.flatMap(u => u.ids)).filter((id, j, A) => keep.has(id) && A.indexOf(id) === j).sort((a, b) => KEY.time(byM.get(a)) - KEY.time(byM.get(b))), shots: take.length }; }); }
    // at most 8 sections: the smallest join "the rest" (each keeping its own best few under per)
    if (sections && s.group && L !== 'pairs' && sections.length > LIMIT.sections) { const keep = new Set(sections.slice().sort((a, b) => b.ids.length - a.ids.length).slice(0, LIMIT.sections - 1)), rest = sections.filter(g => !keep.has(g)); sections = sections.filter(g => keep.has(g)); sections.push({ name: rest.length + ' more ' + GROUP_WORD[s.sub || s.group] + (rest.length === 1 ? '' : 's') + (s.per ? ' · the best of each' : ''), ids: rest.flatMap(g => g.ids) }); }
    if (sections && L !== 'pairs') ids = sections.flatMap(x => x.ids);
    if (L === 'pairs') { const g = s.group || 'burst', M = new Map(); ids.forEach(id => { const p = byM.get(id), k = g === 'moment' ? 'm' + p.moment : p.burst != null ? 'b' + p.burst : null; if (k == null) return; if (!M.has(k)) M.set(k, []); M.get(k).push(id); });
      const pr = [...M.values()].filter(a => a.length >= 2).slice(0, LIMIT.pairs).map((a, i) => { const two = a.slice().sort((x, y) => KEY.score(byM.get(y)) - KEY.score(byM.get(x))).slice(0, 2); return { name: 'pair ' + (i + 1) + ' · ' + clock(byM.get(two[0]).t), ids: two }; });
      sections = pr; ids = pr.flatMap(x => x.ids); }
    if (L === 'timeline' && !sections) sections = groupBy(s.group || 'hour', ids, byM, L);
    if (sections) sections.forEach(x => { x.span = spanOf(x.ids, byM); });
    // what the view leaves out is set aside, never hidden for good: folded under the view with its count (arranged views), back on esc
    const inView = new Set(sections ? sections.flatMap(x => x.ids) : ids), aside = L === 'compare' || L === 'big' ? 0 : P.filter(p => !inView.has(String(p.id))).length;
    const ov = s.overlays || [], draw = ov.some(o => PIXEL.includes(o)) ? (sections ? sections.flatMap(x => x.ids) : ids).slice(0, LIMIT.draw) : [];
    const words = {}; if (ov.includes('why')) draw.forEach(id => { words[id] = s.words && s.words[id] != null ? s.words[id] : order === 'given' ? '' : WHY[order](byM.get(id)) || ''; });
    const flaws = {}; if (ov.includes('flaws')) draw.forEach(id => { const f = (byM.get(id).flaws || []).slice(0, 2); if (f.length) flaws[id] = f.join(' · '); });
    // the reply line: what is shown, how, and the answer when the view answers a question (the first photo is the answer)
    const first = ids.length ? byM.get(ids[0]) : null, nm = p => p && p.name ? p.name : '';
    const head = L === 'pairs' ? sections.length + (sections.length === 1 ? ' pair' : ' pairs') + ' from ' + GROUP_WORD[s.group || 'burst'] + 's'
      : sections ? (sections.length <= 4 && (RANKED.includes(s.group) || s.sections) ? sections.map(x => x.name + ' ' + x.ids.length).join(' · ') : sections.length + (sections.length === 1 ? ' group' : ' groups') + (s.group ? ' by ' + GROUP_WORD[s.group] + (s.sub ? ', then ' + GROUP_WORD[s.sub] : '') : '') + ' · ' + ids.length + (ids.length === 1 ? ' photo' : ' photos')) + (s.per ? ' · the best ' + (s.per === 1 ? 'shot' : s.per + ' shots') + ' of each' : '')
      : ids.length + (ids.length === 1 ? ' photo' : ' photos') + (s.only ? ' ' + ONLY_WORD[s.only] : '') + ' · ' + LAYOUT_WORD[L];
    const ans = !first || L === 'pairs' ? '' : order === 'sharpness' && first.sharp != null ? nm(first) + (dir === 'asc' ? ' softest' : ' sharpest') + ' · focus ' + Math.round(first.sharp * 100)
      : order === 'clipped' && first.clip != null && dir === 'desc' ? nm(first) + ' most clipped · ' + pct(first.clip) : order === 'faces' && first.faces != null ? nm(first) + ' · ' + WHY.faces(first)
      : order === 'score' && L === 'compare' ? nm(first) + ' first' : '';
    const note = s.group === 'person' ? 'no names yet: by faces' : s.group === 'place' ? 'places by scene' : '';
    const say = !ids.length ? (s.only ? NONE[s.only] : 'no photos for this view') + ' · ' + (read === looked ? looked + ' checked' : read + ' of ' + looked + ' checked') + ' · the canvas as it was' : [head, (order !== 'time' || L === 'timeline' || dir === 'desc') && !(sections && L !== 'pairs' && !s.per) ? orderWord(order, dir) : '', sections ? '' : ans, note, s.only && read < looked ? (looked - read) + ' not read yet' : '', aside ? aside + ' set aside' : ''].filter(Boolean).join(' · ');   /* "only people" while faces are still being read: the count says how many it could not judge yet */
    return { spec: s, fixed: R.fixed, layout: L, ids, sections, order, dir, overlays: ov, draw, words, flaws, caption: s.caption || '', count: ov.includes('count'), aside, say, empty: !ids.length };
  }

  // ——— the AI-off path: a typed phrase → a view (or a question when it can mean two). Small and conservative: it reads only asks that
  // name a view (which…?, side by side, blown, everyone, by lens, timeline, pairs, peaks, histogram, …); everything else is the line's.
  const N_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, ten: 10, twelve: 12, twenty: 20 };
  function nOf(t) { const m = /\b(?:top|best|first|only|just)\s+(\d{1,3}|one|two|three|four|five|six|eight|ten|twelve|twenty)\b|\b(\d{1,3}|two|three|four|five|six|eight|ten|twelve|twenty)\s+(?:best|sharpest|photos|shots|ones|of them)\b/.exec(t); if (!m) return null; const w = m[1] || m[2]; return N_WORDS[w] || +w || null; }
  function ovOf(t) { const o = []; if (/\b(focus )?peak(s|ing)?\b|\bwhere it'?s sharp\b/.test(t)) o.push('peaks'); if (/\bclipping( map| warnings?)?\b|\bhighlight warnings?\b|\bblinkies\b/.test(t)) o.push('clipping');
    if (/\bhisto(gram)?s?\b/.test(t)) o.push('histogram'); if (/\bflaws?\b|\bwhat'?s wrong\b|\bproblems?\b/.test(t)) o.push('flaws'); if (/\bwhy\b|\bscores?\b|\bnumbers?\b/.test(t)) o.push('why'); if (/\bcounts?\b|\bhow many\b/.test(t)) o.push('count'); return o; }
  function onOf(t, ctx) { if (/\b(these|those|them|selected|selection)\b/.test(t)) return 'these'; if (/\b(keepers|kept|the keeps)\b/.test(t)) return 'kept'; if (/\b(the whole shoot|everything|all of (it|them)|all photos|the shoot)\b/.test(t)) return 'all'; if (/\bthis row\b|\bhere\b/.test(t)) return 'here'; if (/\b(this|this one|this stack|this burst)\b/.test(t) && ctx && ctx.these && ctx.these.length >= 2) return 'these'; return null; }
  function groupOf(t) { if (/\bby (the )?lens(es)?\b|\bper lens\b|\beach lens\b/.test(t)) return 'lens'; if (/\bby (the )?hour\b|\bper hour\b|\beach hour\b|\bhour by hour\b/.test(t)) return 'hour';
    if (/\bby (person|people|who)\b|\bper person\b|\beach person\b/.test(t)) return 'person'; if (/\bby moments?\b|\bper moment\b|\beach moment\b/.test(t)) return 'moment'; if (/\bby (burst|bursts)\b|\bper burst\b|\beach burst\b/.test(t)) return 'burst'; if (/\bby (place|scene|location)s?\b|\bper (place|scene)\b|\beach (place|scene)\b/.test(t)) return 'place';
    if (/\bby how sharp\b|\bby (sharp|in focus) (and|vs|or) (soft|blurry|out of focus)\b/.test(t)) return 'focus'; if (/\bby (exposure|brightness|how (bright|exposed))\b/.test(t)) return 'exposure'; if (/\bby (subject|what'?s in (it|them))\b/.test(t)) return 'subject'; return null; }
  const add = (a, b) => [...new Set([...(a || []), ...b])];
  // the half of "by X then Y" that names a group with no "by": focus, exposure, subject, faces, hour …
  function bare(x) { const t = ' ' + x.replace(/\b(by|into|split|group|sort|it|them|these)\b/g, ' ').trim() + ' ';
    return /\b(sharp(ness)?|focus|how sharp|blur)\b/.test(t) ? 'focus' : /\b(exposure|brightness|blown)\b/.test(t) ? 'exposure' : /\b(subject|people vs|details)\b/.test(t) ? 'subject' : /\b(person|people|faces?|who)\b/.test(t) ? 'person' : /\b(hour|time)\b/.test(t) ? 'hour' : /\bmoments?\b/.test(t) ? 'moment' : /\bbursts?\b/.test(t) ? 'burst' : /\blens(es)?\b/.test(t) ? 'lens' : /\b(scene|place)s?\b/.test(t) ? 'place' : null; }
  // an ask that sorts into sections by a quality: which group it names, or null
  function secOf(t) {
    if (/\b(sort|split|separate|divide|group|arrange|order|sections?)\b.*\b(by )?(how sharp|sharp(ness)?|focus|in focus)\b|\bsharp (ones )?(vs|versus|from|and|or) (the )?(soft|blurry)( ones)?\b|\bin focus (vs|versus|from|or) (out of focus|not)\b|\bsoft (ones )?(vs|versus) (the )?sharp\b/.test(t) && !/\bwhich\b|\bfirst\b/.test(t)) return 'focus';
    if (/\bwhich (ones |photos |of (these|them) )?(are|is) (sharp|in focus)\b.*\bwhich\b|\bhow many (of (these|them) )?(are|is) (sharp|in focus|soft|blurry)\b|\bhow sharp (are|is) (these|they|it|the shoot)\b/.test(t)) return 'focus';
    if (/\bpeople\b.*\bdetails?\b.*\bvenue\b|\bwhat'?s (people|venue|details?) and what'?s\b|\bhow (much|many) (of (this|these|it|them|the shoot) )?(is|are) (the )?(venue|details?|people)\b/.test(t)) return 'subject';
    if (/\bpeople (vs|versus|or|and|from|,) ?(the )?(details?|venue|decor|places?|things)\b|\bdetails? (vs|versus|and|or|from|,) ?(the )?(venue|people|decor)\b|\bvenue (vs|versus|and|or) (the )?(people|details?)\b|\bby (subject|what'?s in (it|them))\b|\b(sort|split|separate|group)\b.*\binto people\b/.test(t)) return 'subject';
    if (/\b(sort|split|separate|divide|group)\b.*\bby (exposure|brightness|how (bright|exposed))\b|\bblown (ones )?(vs|versus|from|and) (the )?(rest|fine|ok|good)( ones)?\b|\b(too )?(bright|dark) (vs|versus|and) (the )?(dark|bright|rest)\b/.test(t)) return 'exposure';
    return null; }
  function norm(text) { return ' ' + String(text || '').toLowerCase().replace(/[’`]/g, "'").replace(/\bwhats\b/g, "what's").replace(/\bwich\b|\bwhihc\b/g, 'which').replace(/\bsharpst\b|\bsharpes\b/g, 'sharpest').replace(/\bsidebyside\b|\bside-by-side\b/g, 'side by side').replace(/\bblwon\b|\bbloen\b/g, 'blown').replace(/\bevry\b|\bevery1\b/g, 'every').replace(/\bem\b/g, 'them').replace(/\bseperate\b/g, 'separate').replace(/\bsharpnes\b/g, 'sharpness').replace(/\bvenu\b/g, 'venue').replace(/\bppl\b/g, 'people').replace(/ (v|vs|v\.s|v\.|vs\.|v\.s\.) /g, ' vs ').replace(/\bhistogramm?s?\b/g, 'histogram').replace(/[!?.,;:]+/g, ' ').replace(/\s+/g, ' ') + ' '; }
  // follow-ups on the last view: change one thing, keep the rest
  function follow(t, last, ctx) {
    if (!last) return null; const s = JSON.parse(JSON.stringify(last)); let hit = false; const set = (k, v) => { s[k] = v; hit = true; };
    if (/^\s*(no|drop|hide|remove|without|clear|lose)( the)? (overlays?|marks|peaks|clipping|histograms?|words|scores|it)\s*$/.test(t)) { const o = ovOf(t); s.overlays = o.length ? (s.overlays || []).filter(x => !o.includes(x)) : []; if (!s.overlays.length) delete s.overlays; return { spec: s, follow: true }; }
    if (/^\s*(and |also |plus |add |with |now |show )*(the )?(focus peaks?|peaking|peaks|clipping( map)?|histograms?|flaws|scores|why|counts?)( too| as well| on (them|it|these))?\s*$/.test(t)) { set('overlays', add(s.overlays, ovOf(t))); }
    // a sort narrowed to one of its sections: "only the sharp ones", "just the soft", "only people"; the rest set aside
    { const m = (s.group === 'focus' || s.group === 'subject') && /^\s*(only|just|show( me)?|keep showing)( the)? (sharp|in focus|soft|blurry|out of focus|people|ones with people)( ones| photos| shots)?( please| pls)?\s*$/.exec(t);
      if (m) { const w = m[4]; s.only = /sharp|in focus/.test(w) ? 'sharp' : /soft|blurry|out of focus/.test(w) ? 'soft' : 'people'; return { spec: s, follow: true }; } }
    if ((s.group === 'focus' || s.group === 'subject') && s.only && /^\s*(all of them|everything|show (them )?all|all again|the rest too|show the rest)\s*$/.test(t)) { delete s.only; return { spec: s, follow: true }; }
    // a sorted view: "then by focus" nests once; "just the best one" / "best 2 of each" keeps the best few of each section
    if ((s.group || s.sections) && /^\s*(and |then |and then )+(split |sort |group )?(each |them |it )?(by |into )?\S/.test(t)) { const b = groupOf(t.replace(/^\s*(and |then |and then )+(split |sort |group )?(each |them |it )?(by |into )?/, ' by ')) || bare(t.replace(/^\s*(and |then |and then )+/, ''));
      if (b && s.group && b !== s.group && !s.sections) { s.sub = b; if (s.layout === 'pairs' || s.layout === 'timeline') s.layout = 'clusters'; return { spec: s, follow: true }; } }
    { const m = (s.group || s.sections) && s.layout !== 'pairs' ? /^\s*(just |only )?(the )?(best|top|sharpest) ?(one|two|three|four|\d)?( of (each|them|every one))?\s*$|^\s*(just |only )?(one|two|three|four|\d) (of|from) each\s*$/.exec(t) : null;
      if (m) { const w = m[4] || m[8]; s.per = Math.max(1, Math.min(LIMIT.per, w ? N_WORDS[w] || +w : 1)); if (!s.order || s.order === 'time') s.order = m[3] === 'sharpest' ? 'sharpness' : 'score'; delete s.n; return { spec: s, follow: true }; } }
    const g = groupOf(t); if (g && /^\s*(now |then |and |ok |instead )*(group |split |cluster )?(it |them |these )?by\b|^\s*(now |and )?(per|each) /.test(t)) { set('group', g); delete s.sections; if (['compare', 'strip', 'big', 'grid'].includes(s.layout)) s.layout = 'clusters'; if (s.layout === 'timeline' && g !== 'hour' && g !== 'moment') s.layout = 'clusters'; }
    if (/^\s*(as a |in a |make it a |just a )?grid( instead)?\s*$/.test(t)) { set('layout', 'grid'); delete s.group; delete s.sections; }
    if (/^\s*(side by side|compare( them)?)( instead)?\s*$/.test(t)) { set('layout', 'compare'); delete s.group; delete s.sections; }
    if (/^\s*(one at a time|as a strip)( instead)?\s*$/.test(t)) { set('layout', 'strip'); delete s.group; delete s.sections; s.overlays = (s.overlays || []).filter(o => o === 'caption'); if (!s.overlays.length) delete s.overlays; }
    if (/^\s*(more|show more|a few more)\s*$/.test(t)) set('n', Math.min(s.layout === 'compare' ? 4 : LIMIT.n, (s.n || (s.layout === 'compare' ? 4 : 12)) + (s.layout === 'compare' ? 1 : 12)));
    if (/^\s*(less|fewer|show fewer|not so many)\s*$/.test(t)) set('n', Math.max(s.layout === 'compare' ? 2 : 1, (s.n || (s.layout === 'compare' ? 4 : 24)) - (s.layout === 'compare' ? 1 : 12)));
    const n = /^\s*(just|only)( the)?( top| best| first)? (\d{1,3}|two|three|four|five|six|ten)\s*$/.exec(t); if (n) set('n', N_WORDS[n[4]] || +n[4]);
    if (/^\s*(sharpest first|by sharpness|by focus)( instead)?\s*$/.test(t)) { set('order', 'sharpness'); delete s.dir; if (s.layout === 'timeline') s.layout = 'grid'; }
    if (/^\s*(most faces first|by faces)( instead)?\s*$/.test(t)) { set('order', 'faces'); delete s.dir; if (s.layout === 'timeline') s.layout = 'grid'; }
    if (/^\s*(in time order|by time|oldest first)( instead)?\s*$/.test(t)) { set('order', 'time'); delete s.dir; }
    if (/^\s*(reverse( it)?|the other way( round)?|flip (it|the order))\s*$/.test(t)) set('dir', (s.dir || (s.order === 'time' || !s.order ? 'asc' : 'desc')) === 'asc' ? 'desc' : 'asc');
    return hit ? { spec: s, follow: true } : null;
  }
  function fromTextAll(text, ctx) {
    ctx = ctx || {}; const t = norm(text); if (t.trim().length < 3 || t.length > 220) return null;
    const f = follow(t, ctx.last, ctx); if (f) return f;
    const ov = ovOf(t), on = onOf(t, ctx), n = nOf(t), g = groupOf(t), sp = (o) => { const s = { v: 1, ...o }; if (on && !s.on) s.on = on; if (n && !s.n && s.layout !== 'compare') s.n = n; return { spec: s }; };
    // a sort into sections (owner 2026-12-04: "a non destructive … temp view with separations and break up the time axis"): sharp vs soft,
    // people vs details vs venue, blown vs the rest, the best of each moment; a second "then by …" nests once. Each section keeps its time rows.
    const act = /\b(keep|keeps|reject|delete|remove|bin|mark|flag|pick|star|rate|export|copy|move)\b/.test(t);   // a sort that also acts is the line's
    const sec = (g, o) => { const r = sp({ layout: 'clusters', group: g, ...o, overlays: add(add(['count'], (o && o.overlays) || []), ov.filter(x => x !== 'count')) }); if (o && o.per) delete r.spec.n; return r; };
    const thenM = !act && /^(.*)\bthen\b(.*)$/.exec(t); if (thenM) { const g1 = groupOf(thenM[1]) || secOf(thenM[1]) || bare(thenM[1]), g2 = groupOf(thenM[2]) || secOf(thenM[2]) || bare(thenM[2]); if (g1 && g2 && g1 !== g2) return sec(g1, { sub: g2 }); }
    // "are any of these soft?" / "anyone in these?": the sort narrowed to that section (or a counted "nothing … found")
    if (!act && /^\s*(are )?(there )?any (of (these|them|those) )?(soft|blurry|out of focus)( ones| photos)?( here| in (these|them|here))?\s*$/.test(t)) return sec('focus', { order: 'sharpness', only: 'soft' });
    if (!act && /^\s*(is there )?(anyone|any people|anybody) (in (these|them|those|here|this))\s*$/.test(t)) return sec('subject', { only: 'people' });
    if (!act) { const g1 = secOf(t); if (g1) return sec(g1, g1 === 'focus' ? { order: 'sharpness' } : {}); }
    if (!act) { const m = /\b(?:the )?(best|top|sharpest|strongest)(?: (\d|one|two|three|four))?(?: (?:one|ones|shot|shots|photo|photos|frame|frames))? (?:of|from|in|for) (?:each|every|the) (moment|burst|hour|scene|place|lens|person)s?\b/.exec(t);
      if (m) { const G = { moment: 'moment', burst: 'burst', hour: 'hour', scene: 'place', place: 'place', lens: 'lens', person: 'person' }[m[3]], k = m[2] ? N_WORDS[m[2]] || +m[2] : /\bside by side\b|\bcompare\b|\bnext to each other\b/.test(t) ? 3 : 1;
        return sec(G, { order: m[1] === 'sharpest' ? 'sharpness' : 'score', per: Math.max(1, Math.min(LIMIT.per, k)), overlays: add(['why'], ov.filter(x => x !== 'count')) }); } }
    // which is sharpest / in focus? → side by side, the sharpest first, peaks to show where
    if (/\bwhich\b.*\b(sharpest|sharp|in focus|best focus|crispest|least blurry)\b|\b(sharpest|crispest) (one|of (these|them|this|those))\b|\bcompare (the )?(focus|sharpness)\b/.test(t)) {
      const s = { layout: 'compare', order: 'sharpness', overlays: add(['peaks', 'why'], ov.filter(o => o !== 'count')) }; if (n) s.n = Math.max(2, Math.min(4, n));
      if (!on && !(ctx.these && ctx.these.length >= 2)) s.on = 'shown'; return sp(s); }
    if (/\bwhich\b.*\b(best|keeper|to keep|winner)\b/.test(t)) { const s = { layout: 'compare', order: 'score', overlays: add(['why', 'flaws'], ov.filter(o => o !== 'count')) }; if (n) s.n = Math.max(2, Math.min(4, n)); return sp(s); }
    // what's blown / clipped? → a grid of those, most clipped first, the clipping map
    if (/\b(blown|clipped|clipping|overexposed|over exposed|burnt out|burned out|blown out|highlights gone)\b/.test(t) && !/\bkeep|\bremove|\bfix|\brescue|\bdelete/.test(t))
      return sp({ layout: g ? 'clusters' : 'grid', only: 'blown', order: 'clipped', ...(g ? { group: g } : {}), overlays: add(['clipping', 'why'], ov.filter(o => g || o !== 'count')) });
    // did I get everyone / every aunt? → clusters by person with a count
    if (/\bdid i (get|miss|catch)\b.*\b(every|all|each|everyone|everybody)\b|\b(everyone|everybody|every (aunt|uncle|guest|person|cousin|kid|one))\b.*\?|\bwho('s| is| was) (in|there)\b|\bwho did i (shoot|get|photograph)\b|\b(group|cluster|split)( them| these| it)? by (person|people|who)\b/.test(t))
      return sp({ layout: 'clusters', group: 'person', order: 'score', overlays: add(['count'], ov) });
    // eyes shut / soft / faces
    if (/\beyes (shut|closed)\b|\bblink(s|ed|ing)?\b/.test(t) && /\b(which|any|show|what|who|find|where)\b/.test(t)) return sp({ layout: 'grid', only: 'eyes-shut', overlays: add(['flaws'], ov.filter(o => o !== 'count')) });
    if (/\b(which|what'?s|any|show)\b.*\b(soft|blurry|out of focus|missed focus|focus missed)\b/.test(t)) return sp({ layout: 'grid', only: 'soft', order: 'sharpness', dir: 'asc', overlays: add(['peaks', 'why'], ov.filter(o => o !== 'count')) });
    if (/\bmost faces\b|\b(faces|people) first\b|\bbiggest groups?\b|\bgroup (shots|photos)\b/.test(t)) return sp({ layout: 'grid', order: 'faces', overlays: add(['why'], ov.filter(o => o !== 'count')) });
    if (/\bpairs?\b|\bnear[ -]?duplicates?\b|\bretakes?\b.*\b(side by side|together|compare)\b|\bdoubles\b/.test(t)) return sp({ layout: 'pairs', group: 'burst', overlays: add(['why'], ov.filter(o => o !== 'count')) });
    // side by side with a pixel overlay (peaks, clipping, histograms) is a view; the plain one is the line's own compare
    if (/\bside by side\b|\bcompare\b|\bhead to head\b/.test(t) && ov.some(o => o === 'peaks' || o === 'clipping' || o === 'histogram')) { const s = { layout: 'compare', overlays: ov.filter(o => o !== 'count') }; if (n) s.n = Math.max(2, Math.min(4, n)); if (!on && !(ctx.these && ctx.these.length >= 2)) s.on = 'shown'; return sp(s); }
    // "compare these", "side by side", "group these" are the line's (its own compare view, its stacks); a bare "sort these" asks how
    if (/^\s*(sort|organi[sz]e|lay out|break up|section)( them| these| it| everything| the shoot)?( out| up| into (sections|groups))?\s*$|^\s*(sort|lay|break)( them| these| it)( out| up)\s*$/.test(t)) return { ask: 'sort them how?', choices: ['sharp · soft', 'people · details · venue', 'by moment'], specs: [{ v: 1, layout: 'clusters', group: 'focus', order: 'sharpness', overlays: ['count'] }, { v: 1, layout: 'clusters', group: 'subject', overlays: ['count'] }, { v: 1, layout: 'clusters', group: 'moment', overlays: ['count'] }].map(x => (on ? { ...x, on } : x)) };
    if (/^\s*(show me |make |give me |draw )?(a |some )?(view|layout|visual|overview)( of (it|this|them|the shoot))?\s*$/.test(t)) return { ask: 'which view?', choices: ['the sharpest side by side', 'by faces', "what's blown"], specs: [{ v: 1, layout: 'compare', on: 'shown', order: 'sharpness', overlays: ['peaks', 'why'] }, { v: 1, layout: 'clusters', group: 'person', overlays: ['count'] }, { v: 1, layout: 'grid', on: 'all', only: 'blown', order: 'clipped', overlays: ['clipping', 'why'] }] };
    if (/\btimeline\b|\bover the (day|evening|night)\b|\bhour by hour\b|\bthrough the day\b|\bhow the day went\b/.test(t)) return sp({ layout: 'timeline', group: g === 'moment' ? 'moment' : 'hour', overlays: add(['count'], ov.filter(o => o !== 'count')) });
    if (/\b(one|it) (big|large)\b|\bbig (frame|one|view)\b|\bwith a filmstrip\b|\bfilm ?strip\b/.test(t)) return sp({ layout: 'big' });
    if (g && /\b(show|group|split|cluster|lay|sort|arrange|view|see|by)\b/.test(t) && !/\bkeep|\bbest of\b|\bsharpest (of|in)\b/.test(t)) {
      if (g === 'hour' && !ov.length && !/\b(show|cluster|view)\b/.test(t)) return null;   // "by the hour" alone is the time axis (the line's breaks)
      return sp({ layout: 'clusters', group: g, overlays: add(['count'], ov.filter(o => o !== 'count')), ...(/\bsharp/.test(t) ? { order: 'sharpness' } : /\bbest\b/.test(t) ? { order: 'score' } : {}) }); }
    if (/\bmoments?\b/.test(t) && /\b(show|group|split|cluster|view|by|each|per)\b/.test(t)) return sp({ layout: 'clusters', group: 'moment', overlays: ['count'] });
    // an overlay asked for on its own: on what shows (or these), as a grid
    if (ov.some(o => o === 'peaks' || o === 'clipping' || o === 'histogram') && /\b(show|with|overlay|turn on|add|see|put|display|give)\b|^\s*(focus )?peak|^\s*histo|^\s*clipping/.test(t)) return sp({ layout: 'grid', overlays: ov.filter(o => o !== 'count'), ...(ov.includes('clipping') ? { order: 'clipped' } : {}) });
    return null;
  }

  // ——— what ships (owner 2026-12-04: "04 and 05 look right, ship those first"): sort these by how sharp (sharp · soft, by focus) and
  // people · details · venue. Every other view stays in the code, off: the rule table reads no phrase into it, the catalogue does not list
  // it, render refuses it. LuminaViews.all = true (or window.LUMINA_VIEWS_ALL, the gallery's dev flag) turns them all on.
  const SHIP = { layout: ['clusters'], group: ['focus', 'subject'], only: ['sharp', 'soft', 'people'], overlays: ['count', 'why'], order: ['sharpness', 'time'] };
  const allOn = () => !!(LV.all || root.LUMINA_VIEWS_ALL);
  function shipped(spec) { if (allOn()) return true; const s = nearest(spec).spec; return SHIP.layout.includes(s.layout) && SHIP.group.includes(s.group) && !s.sub && s.per == null && s.n == null && !s.sections && !s.caption && !s.words
      && (s.only == null || SHIP.only.includes(s.only)) && (s.order == null || SHIP.order.includes(s.order)) && (s.overlays || []).every(o => SHIP.overlays.includes(o)); }
  // the words a shipped sort is asked in. An ask with any other word names something to find or filter by ("the clock tower",
  // "the night photos", "the tower shots"): that is the line's (locate, filters), never the sort's, so the rule table reads nothing
  const SORT_WORDS = new Set(('sort sorts sorted sorting split separate divide group arrange order organise organize lay out break up section sections ' +
    'by how into the a an and or vs versus v from to with based on up them these those they it its this that all everything whole shoot ' +
    'photo photos pics pictures shots shot ones one images frames please pls me show can you could would i want let lets let\'s hmm ok okay so just now then ' +
    'which what what\'s how many much is are aren\'t arent isn\'t isnt any of in not out there anyone anybody here selected selection kept keepers keeps ' +
    'focus focused sharp sharpness crisp soft blurry blur blurred fuzzy people ppl person details detail decor venue place places things subject subjects').split(/\s+/));
  const onlySortWords = text => (norm(text).match(/[a-z]+(?:'[a-z]+)?/g) || []).every(w => SORT_WORDS.has(w));
  function fromText(text, ctx) { const r = fromTextAll(text, ctx); if (!r || allOn()) return r;
    if (!r.follow && !onlySortWords(text)) return null;
    if (r.spec) return shipped(r.spec) ? r : null;
    if (r.ask) { const k = r.specs.map((x, i) => shipped(x) ? i : -1).filter(i => i >= 0); if (k.length < 2) return k.length ? { spec: r.specs[k[0]] } : null; return { ...r, choices: k.map(i => r.choices[i]), specs: k.map(i => r.specs[i]) }; }
    return null; }

  // ——— the page: one op, one element kind, four methods (installed onto the page's class beside lumina-canvas.js's)
  const Mo = () => root.LuminaMotion;
  // the page's own words where the Mac has not judged a photo: lumina-measure's clip (% of the 360 px preview at 250+) and sharpness
  const BLOWN = 1, SOFT = 0.2;
  const spanOfIds = (pg, ids) => { const W = pg._vwW; if (!W) return ''; return spanOf(ids, W); };
  const pageFlaws = (p, a) => [(p.clip || 0) >= BLOWN ? 'clipped ' + pct(p.clip) : '', p.soft || (a.sharp != null && a.sharp < SOFT) ? 'soft' : ''].filter(Boolean);
  const P = {
    // the world: the page's own measures and the judged signals, nothing new is measured to compile a view
    vwWorld() { const s = this.state, d = this.data, B = d.byId, G = d.G, C = this.cvCache ? this.cvCache().S : new Map(), A = this.askItems ? this.askItems() : [], AI = new Map(A.map(a => [a.id, a])), LA = root.LuminaAsk;
      // while a view is up, what shows is the view's own (its sections, the rest set aside and dimmed): a follow-up or another sort reads the canvas as it
      // was before the first view, never the view's result ("just the soft" after a sort, "flip it", "all of them", a second sort replacing the first)
      const live = this.vwCur ? this.vwCur() : null, st = this.cvNow ? this.cvNow() : null, shown = live && live.base && live.base.shown ? live.base.shown.slice() : this.layout().cells.filter(c => !(this.cvDim && this.cvDim(c.id))).flatMap(c => { const g = G[(B[c.id] || {}).gid]; return c.t === 'stack' && g ? g.frames.map(f => f.id) : [c.id]; });
      const sel = Object.keys(s.sel || {}).filter(id => s.sel[id] && B[id]), cur = this.curCell && this.curCell(), cg = cur && B[cur.id] && G[B[cur.id].gid];
      const these = sel.length ? sel : live && live.base && live.base.these && live.base.these.length ? live.base.these.slice() : cg && cg.frames.length > 1 ? cg.frames.map(f => f.id) : [], row = cur && d.R[cur.ri], here = row ? row.ids.slice() : [];
      const photos = d.order.map(id => { const p = B[id], a = AI.get(id) || {}, j = C.get(id) || null, g = G[p.gid], t = Date.parse((p.date10 || '1970-01-01') + 'T' + (p.sec || '00:00:00')), r = d.R[p.mi];
        const words = j && LA && LA.judgeWords ? LA.judgeWords(j).filter(w => !w.on).map(w => w.t) : [];
        const sc = LA && LA.pickScore ? LA.pickScore({ ...a, ...(j ? { focus: j.focus, hi: j.hi, shut: j.shut, subSharp: j.s, expo: j.expo } : {}) }) : null;
        return { id, name: (root.LuminaV4 && LuminaV4.fmt ? LuminaV4.fmt.base(p.file) : p.file), t: p.notime || isNaN(t) ? null : t, sharp: a.sharp != null ? a.sharp : null, faces: a.faces != null ? a.faces : null, clip: p.nopv || p.unread ? null : p.clip != null ? p.clip : null,
          score: sc, lens: p.lens || (p.fl ? p.fl + ' mm' : null), row: p.mi, rowName: r && r.m ? String(r.m.time || '').slice(0, 40) : '', burst: g && g.frames.length > 1 ? p.gid : null, kept: s.marks[id] === 'keep' && !s.flags[id],
          people: !!a.people, eyesRead: !!(j && (j.shut === true || j.shut === false)), tags: a.tags || [], dark: !!(j && (j.expo === 'lift' || j.expo === 'grain')), shut: j ? j.shut === true : false, soft: !!(p.soft || (j && j.focus === 'behind') || (a.sharp != null && a.sharp < SOFT)), blown: !!((j && j.hi && j.hi !== 'none') || (!p.nopv && !p.unread && (p.clip || 0) >= BLOWN)), flaws: words.length ? words : pageFlaws(p, a) }; });
      return { photos, shown, these, here }; },
    // the view: an arrangement of the page (bands, or one ordered set), or its side-by-side pane, or its one-at-a-time view; and one element
    // with the overlays. One undo entry holds the arrangement and the elements as they were; esc takes the view away in one press.
    vwRender(spec) { const s = this.state; if (s.view !== 'cull' || !this.data.order.length) return { ok: false, why: 'views are on Sort' }; if (!shipped(spec)) return { ok: false, why: 'that view is not in this build yet', said: ['that view is not in this build yet'] }; if (s.tv) this.tvClose(true);
      const W = this.vwWorld(), plan = compile(spec, W); this._vwW = new Map(W.photos.map(p => [String(p.id), p])); if (plan.empty) { this.say(plan.say); return { ok: false, why: plan.say, said: [plan.say] }; }
      const prev = { cv: s.cv || { steps: [{ label: '', ids: null, by: null }], at: 0 }, els: s.els || null, unf: !!s.unf, sel: s.sel || {}, shown: W.shown.slice(), these: W.these.slice() }   /* cv: home spelled out, never null (⌘Z rebuilds the rows from it; null rebuilt the view's) */, tag = 'vw' + (++this._vwN || (this._vwN = 1)), L = plan.layout, EL = (s.els || []).filter(e => !String(e.id).startsWith('vw-'));
      const lab = describe(plan.spec), arranged = L !== 'compare' && L !== 'big';
      const live = this.vwCur(), base = live ? live.base : prev; if (live && live.arranged && !arranged) { const st0 = this.cvNow && this.cvNow(); if (st0 && st0._vw) this.cvGo(-1, true, true); }
      let ok = true; const els = [];
      if (L === 'big') { const r = this.tvOpen('strip', plan.ids, {}); ok = !!(r && r.ok); }
      else if (L === 'compare') { els.push({ op: 'el', kind: 'compare', id: 'vw-cmp', tag, ids: plan.ids, title: plan.caption || (plan.order === 'sharpness' ? 'which is sharpest' : plan.order === 'clipped' ? 'most clipped' : 'side by side') }); }
      // sections are the page's bands: each keeps its own time rows under a divider (its name and count), so the time axis breaks at each one
      // and is whole again on esc; a set the view picks out in time order is one band; the photos it leaves out fold into the last band, set aside
      const flat = !plan.sections && (L === 'strip' || plan.order !== 'time' || plan.dir !== 'asc'), bands = plan.sections ? plan.sections : !flat && plan.aside ? [{ name: lab, ids: plan.ids, span: spanOfIds(this, plan.ids) }] : null;
      if (L === 'big' || L === 'compare') {}
      else if (bands) ok = this.cvArrange({ bands: bands.map(x => ({ name: x.name, ids: x.ids, loud: true })), label: lab });
      else ok = this.cvArrange(!flat ? { ids: plan.ids, label: lab } : { ids: plan.ids, groupBy: 'none', orderBy: 'sharp', label: lab });
      let step = null; if (ok && arranged) { const c = this._cvP || this.state.cv; step = c && c.steps[c.at]; if (step) { Object.defineProperty(step, '_vw', { value: tag, configurable: true }); Object.defineProperty(step, '_vwOrd', { value: !bands, configurable: true });
        const B = step.bands, last = B && B[B.length - 1], off = {}; (bands || []).forEach((x, k) => { if (x.fold && B && B[k]) off[k] = true; }); if (last && last.rest) { last.name = 'set aside'; last.loud = true; off[B.length - 1] = true; }   /* loud in its quiet grey: seen at a glance, read as the rest */ if (Object.keys(off).length) { step.bandOff = { ...(step.bandOff || {}), ...off }; this.cvSet(this.state.cv, true); }
        if (step._z0) this.setState({ tsz: step._z0.tsz });   /* the hand's zoom stays: zoom-to-answer leaves a view at the tile size it was asked at */ } }
      if (!ok) { const why = 'that view does not fit here'; this.say(why); return { ok: false, why, said: [why] }; }
      if (bands) bands.slice(0, LIMIT.sections).forEach((x, k) => { if (x.span && !String(x.name).includes(x.span)) els.push({ op: 'el', kind: 'pill', id: 'vw-n' + k, tag, at: 'band:' + k, text: x.span }); });
      else if (flat && plan.aside && arranged) els.push({ op: 'el', kind: 'pill', id: 'vw-aside', tag, at: 'row:' + plan.ids[0], text: plan.aside + ' set aside · esc brings them back' });
      if (plan.caption && plan.overlays.includes('caption') && L !== 'compare') els.push({ op: 'el', kind: 'caption', id: 'vw-cap', tag, at: plan.sections ? 'band:0' : plan.ids[0], text: plan.caption });
      if (plan.draw.length) els.push({ op: 'el', kind: 'view', id: 'vw-ov', tag, ids: plan.draw, ov: plan.overlays.filter(o => PIXEL.includes(o)), words: plan.words, flaws: plan.flaws });
      this._elFor = this.real || this._sample || null; (this._vwT = this._vwT || {})[tag] = { tag, arranged, spec: plan.spec, layout: L, prev, base }; this._vwTv = L === 'big' ? tag : null;
      const c0 = arranged && this.cellIdOf ? this.cellIdOf(plan.ids[0]) || plan.ids[0] : null;
      this.setState(S => ({ els: EL.concat(els).length ? EL.concat(els) : null, sel: {}, ...(arranged ? { unf: !plan.spec.per /* per: a shot is one tile, a burst its folded stack */, open: null, ...(c0 ? { cur: plan.ids[0] } : {}) } : {}), undo: [...S.undo.slice(-99), { label: plan.say.slice(0, 60), st: { els: prev.els, cv: prev.cv, unf: prev.unf, sel: prev.sel } }], redo: [] }), () => { this.elTick && this.elTick(); if (arranged) { const el = this.scrollRef && this.scrollRef.current; if (el) el.scrollTop = 0; } });
      this.say(plan.say); return { ok: true, said: [plan.say], plan }; },
    // esc: the view goes in one press (its elements and its arrangement), before esc does anything else; not a step
    // the view on screen now, or null: by its elements' tag, else the arrangement's step, else the one-at-a-time view it opened
    vwCur() { const T = this._vwT || {}, s = this.state, e = (s.els || []).find(x => String(x.id).startsWith('vw-') && x.tag), st = this.cvNow && this.cvNow();
      const tag = e ? e.tag : st && st._vw ? st._vw : s.tv && this._vwTv ? this._vwTv : null; return tag && T[tag] ? T[tag] : null; },
    vwEsc() { const V = this.vwCur(); if (!V || (V.layout === 'big' && !(this.state.els || []).some(x => String(x.id).startsWith('vw-')))) return false;   // big: the page's own view, its own esc
      const st = this.cvNow && this.cvNow(), on = !!(st && st._vw);
      this.setState(S => { const r = (S.els || []).filter(e => !String(e.id).startsWith('vw-')); return { els: r.length ? r : null, unf: V.base.unf, sel: V.base.sel }; }, () => this.elTick && this.elTick());
      if (on) this.cvGo(-1, true, true); this.say('view taken away'); return true; },
    // the line: a phrase that names a view runs as one (after the line's own spelling); the rest is the line's
    vwGo(a) { const q = a && a.q; if (!q) return false; const s = this.state; if (s.view !== 'cull' || !this.data.order.length || s.large) return false;
      if (/^\s*(back|go back|step back|take it away|never mind)\s*[.!]?\s*$/i.test(q) && this.vwCur() && this.vwEsc()) { this._askLast = q.trim(); if (this.askHAdd) this.askHAdd(this._askLast); if (this.askUse) this.askUse(); this.setState({ ask: { q: '', done: { vw: true, crumbs: [], k: 0, n: 0, fin: true, report: 'view taken away · the canvas as it was', st: null, plan: null, u: Math.min(100, this.state.undo.length) } } }, () => this.askMin && this.askMin()); return true; }   /* the view goes whole (its pills, stacks, selection), not just the arrangement step */
      const W = this.vwWorld(), r = fromText(q, { these: W.these, last: (this.vwCur() || {}).spec || null }); if (!r) return false;
      // photos picked by hand (2 or more) are what a sort with no scope of its own sorts: "people vs details vs venue" after shift-clicking 40
      if (!r.follow && Object.keys(s.sel || {}).filter(id => s.sel[id]).length >= 2) { if (r.spec && r.spec.on == null) r.spec.on = 'these'; if (r.specs) r.specs.forEach(x => { if (x.on == null) x.on = 'these'; }); }
      const fin = rep => { this._askLast = q.trim(); if (this.askHAdd) this.askHAdd(this._askLast); if (this.askUse) this.askUse(); const el = this.askRef && this.askRef.current; if (el && document.activeElement === el) el.blur();
        this.setState({ ask: { q: '', done: { vw: true, crumbs: [], k: 0, n: 0, fin: true, report: rep, st: null, plan: null, u: Math.min(100, this.state.undo.length + 1) } } }, () => this.askMin && this.askMin()); };
      if (r.ask) { const res = this.cvOp({ op: 'el', kind: 'ask', id: 'vw-ask', q: r.ask, choices: r.choices, then: Object.fromEntries(r.specs.map((x, i) => [String(i), [{ op: 'vw', spec: x }]])) }); fin(res && res.ok !== false ? r.ask : (res && res.why) || r.ask); return true; }
      const res = this.cvOp({ op: 'vw', spec: r.spec }); fin(res && res.ok ? res.said[0] : (res && res.why) || 'that view does not fit here'); return true; }
  };
  // the overlay element: one node over the layer, a child per drawn photo, laid on its tile (or its image in the side-by-side pane)
  const MEAS = new Map(); let busy = 0; const Q = [];
  function measureOf(id, src, cb) { const k = id + '|' + src, m = MEAS.get(k); if (m) { if (m.ready) cb(m); else m.cbs.push(cb); return; } const e = { ready: false, cbs: [cb] }; MEAS.set(k, e); if (MEAS.size > 400) MEAS.delete(MEAS.keys().next().value); Q.push([e, src]); pump(); }
  function pump() { while (busy < 2 && Q.length) { const [e, src] = Q.shift(); busy++; const im = new Image(), done = r => { busy--; Object.assign(e, r || {}, { ready: true }); e.cbs.splice(0).forEach(f => { try { f(e); } catch (_) {} }); pump(); };
      im.decoding = 'async'; im.onerror = () => done({ err: true }); im.onload = () => { let r = { err: true }; try { const M = root.LuminaMeasure.measure(im, 360, { masks: true }); r = { peak: M.peak, clip: M.clip, hi: M.hi, lo: M.lo, hist: histOf(im) }; } catch (_) {} done(r); }; im.src = src; } }
  function histOf(im) { const c = document.createElement('canvas'), w = 96, h = Math.max(8, Math.round(96 * (im.naturalHeight || 2) / (im.naturalWidth || 3))); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data, H = new Array(32).fill(0); for (let i = 0; i < d.length; i += 4) H[Math.min(31, ((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 8) | 0)]++; const mx = Math.max(1, ...H); return H.map(v => v / mx); }
  const chip = (txt, pos, warn) => { const c = document.createElement('span'); c.textContent = txt; c.dataset.lumina = 'vw-word'; c.style.cssText = 'position:absolute;' + pos + ';font-size:13px;font-weight:600;line-height:22px;padding:0 9px;border-radius:11px;white-space:nowrap;max-width:calc(100% - 16px);overflow:hidden;text-overflow:ellipsis;color:' + (warn ? '#FFD27A' : '#EFECE6') + ';background:rgba(22,21,20,0.86)'; return c; };
  const ELEM = {
    args: ['ids', 'ov', 'words', 'flaws', 'tag'], need: ['ids'],
    can(o) { return Array.isArray(o.ids) && o.ids.length && o.ids.length <= LIMIT.draw ? true : 'overlays go on 1 to ' + LIMIT.draw + ' photos'; },
    say(o) { return 'overlays · ' + (o.ov || []).join(', '); },
    node(n, e) { n.dataset.lumina = 'el'; n.dataset.kind = 'view'; n.style.pointerEvents = 'none'; n.style.inset = '0'; n.style.overflow = 'hidden'; n._kids = new Map(); },
    place(n, e, box) { const o = e.o, V = (this._vwT || {})[o.tag]; // a hand arrangement after the view: the hand wins, the overlays go
      if (V && V.arranged) { const st = this.cvNow && this.cvNow(); if (!st || st._vw !== V.tag) { this.setState(S => { const r = (S.els || []).filter(x => !String(x.id).startsWith('vw-')); return { els: r.length ? r : null, unf: V.base.unf }; }); return; } }
      n.style.left = '0px'; n.style.top = '0px'; n.style.width = Math.round(box.width) + 'px'; n.style.height = Math.round(box.height) + 'px'; n.style.visibility = '';
      const B = this.data.byId, esc = x => root.CSS && CSS.escape ? CSS.escape(x) : x, ov = o.ov || [];
      (o.ids || []).forEach((id, i) => { const f = B[id]; if (!f) return; let k = n._kids.get(id);
        const pane = document.querySelector('[data-el="vw-cmp"] img[data-pane="' + esc(id) + '"]'), tile = pane ? null : document.querySelector('[data-tile="' + esc(String(this.cellIdOf ? this.cellIdOf(id) || id : id)) + '"]');
        const r0 = (pane || tile) ? (pane || tile).getBoundingClientRect() : null; if (!r0 || r0.bottom < box.top || r0.top > box.bottom || r0.width < 24) { if (k) k.style.visibility = 'hidden'; return; }
        let r = r0; if (pane && pane.naturalWidth) { const a = pane.naturalWidth / pane.naturalHeight, b = r0.width / r0.height, w = a > b ? r0.width : r0.height * a, h = a > b ? r0.width / a : r0.height; r = { left: r0.left + (r0.width - w) / 2, top: r0.top + (r0.height - h) / 2, width: w, height: h }; }
        if (!k) { k = document.createElement('div'); k.dataset.lumina = 'vw-photo'; k.dataset.id = id; k.style.cssText = 'position:absolute;pointer-events:none;border-radius:3px;overflow:hidden'; n.appendChild(k); n._kids.set(id, k);
          const M = Mo(); if (M && M.enter) M.enter(k, { spring: 'snap', delay: M.stagger ? M.stagger(i, o.ids.length) : 0 }); else if (k.animate) k.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
          if (o.words && o.words[id]) k.appendChild(chip(o.words[id], 'left:8px;top:8px'));
          if (o.flaws && o.flaws[id]) k.appendChild(chip(o.flaws[id], 'right:8px;top:8px', true));
          if (ov.some(x => x === 'peaks' || x === 'clipping' || x === 'histogram')) measureOf(id, f.lg || f.src || '', m => { if (m.err || !k.isConnected) return; k.dataset.measured = '1';
            const lay = (src, blend, kind) => { const im = document.createElement('img'); im.src = src; im.alt = ''; im.dataset.lumina = 'vw-' + kind; im.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:fill;mix-blend-mode:' + blend + ';opacity:0.95'; k.insertBefore(im, k.firstChild); };
            if (ov.includes('peaks') && m.peak) { lay(m.peak, 'normal', 'peaks'); k.firstChild.style.filter = 'hue-rotate(185deg) saturate(1.6) brightness(1.25)'; } if (ov.includes('clipping') && m.clip) { lay(m.clip, 'normal', 'clipping'); k.firstChild.style.opacity = '0.82'; }
            if (ov.includes('histogram') && m.hist) { const c = document.createElement('canvas'); c.width = 96; c.height = 32; c.dataset.lumina = 'vw-histogram'; c.style.cssText = 'position:absolute;left:8px;bottom:8px;width:96px;height:32px;border-radius:4px;background:rgba(22,21,20,0.8)'; const x = c.getContext('2d'); x.fillStyle = 'rgba(239,236,230,0.85)'; m.hist.forEach((v, j) => x.fillRect(j * 3, 32 - Math.max(1, v * 30), 2, Math.max(1, v * 30))); k.appendChild(c); } }); }
        Object.assign(k.style, { left: Math.round(r.left - box.left) + 'px', top: Math.round(r.top - box.top) + 'px', width: Math.round(r.width) + 'px', height: Math.round(r.height) + 'px', visibility: '' }); });
      n._kids.forEach((k, id) => { if (!(o.ids || []).includes(id)) { k.remove(); n._kids.delete(id); } }); }
  };
  function describe(s) { return ((s.layout === 'compare' ? 'side by side' : s.layout === 'pairs' ? 'pairs' : s.layout === 'timeline' ? 'timeline' : s.layout === 'strip' ? 'a row' : s.group ? 'by ' + GROUP_WORD[s.group] : s.only ? ONLY_WORD[s.only] : 'view')
    + (s.only && (s.group || ['compare', 'pairs', 'timeline', 'strip'].includes(s.layout)) ? ' · ' + ONLY_WORD[s.only] : '') + (s.order && s.order !== 'time' ? ' · ' + orderWord(s.order, s.dir || 'desc') : '')).slice(0, 40); }
  function install(C) {
    for (const k of Object.keys(P)) { if (Object.prototype.hasOwnProperty.call(C.prototype, k)) throw new Error('lumina-views.js: the page already has ' + k); C.prototype[k] = P[k]; }
    // internal: only the vw op lays it, so it is kept off the element catalogue the line and planners read (not enumerable)
    if (C.CV_ELEMS && !C.CV_ELEMS.view) Object.defineProperty(C.CV_ELEMS, 'view', { value: ELEM, enumerable: false, configurable: true });
    if (C.CV_OPS && !C.CV_OPS.vw) C.CV_OPS.vw = { target: null, change: false, cost: 'view', args: { spec: 'obj' }, need: ['spec'],
      can(o) { const s = this.state; return s.view !== 'cull' ? 'views are on Sort' : !this.data.order.length ? 'no photos' : true; },
      preview(o) { const p = compile(o.spec, this.vwWorld()); return { ids: p.ids, say: p.say, land: null }; },
      apply(o) { return this.vwRender(o.spec); }, describe(o) { return describe(nearest(o.spec).spec); } };
  }
  const LC = root.LuminaCanvas; if (LC && typeof LC.install === 'function' && !LC._views) { const base = LC.install; LC.install = function (C) { const r = base.apply(this, arguments); install(C); return r; }; LC._views = true; }
  Object.keys(SCHEMA.properties).forEach(k => { if (DESC[k]) SCHEMA.properties[k].description = DESC[k]; });
  // the views worth knowing by name: what a planner (ask-reason) puts beside the schema, and what the line's question cards offer
  const CATALOG = [
    { name: 'sharpest side by side', use: 'which is sharpest / in focus?', spec: { v: 1, layout: 'compare', order: 'sharpness', overlays: ['peaks', 'why'] } },
    { name: 'best side by side', use: 'which is best / the keeper?', spec: { v: 1, layout: 'compare', order: 'score', overlays: ['why', 'flaws'] } },
    { name: 'sharp · soft', use: 'sort these by how sharp; separate the soft ones', spec: { v: 1, layout: 'clusters', group: 'focus', order: 'sharpness', overlays: ['count'] } },
    { name: 'people · details · venue', use: 'people vs details vs venue', spec: { v: 1, layout: 'clusters', group: 'subject', overlays: ['count'] } },
    { name: 'blown · dark · well exposed', use: 'split by exposure; blown vs the rest', spec: { v: 1, layout: 'clusters', group: 'exposure', overlays: ['count'] } },
    { name: 'best of each moment', use: 'best of each moment side by side', spec: { v: 1, layout: 'clusters', group: 'moment', order: 'score', per: 3, overlays: ['count', 'why'] } },
    { name: 'by faces', use: 'did I get everyone? who is in it?', spec: { v: 1, layout: 'clusters', group: 'person', order: 'score', overlays: ['count'] } },
    { name: 'by faces, then focus', use: 'by person, then sharp vs soft', spec: { v: 1, layout: 'clusters', group: 'person', sub: 'focus', overlays: ['count'] } },
    { name: "what's blown", use: "what's blown / clipped?", spec: { v: 1, layout: 'grid', on: 'all', only: 'blown', order: 'clipped', overlays: ['clipping', 'why'] } },
    { name: "what's soft", use: 'which are soft / missed focus?', spec: { v: 1, layout: 'grid', only: 'soft', order: 'sharpness', dir: 'asc', overlays: ['peaks', 'why'] } },
    { name: 'eyes shut', use: 'any eyes shut?', spec: { v: 1, layout: 'grid', only: 'eyes-shut', overlays: ['flaws'] } },
    { name: 'retakes in pairs', use: 'the retakes / near duplicates side by side', spec: { v: 1, layout: 'pairs', group: 'burst', overlays: ['why'] } },
    { name: 'timeline', use: 'how the day went, hour by hour', spec: { v: 1, layout: 'timeline', group: 'hour', overlays: ['count'] } },
    { name: 'by lens', use: 'show them by lens', spec: { v: 1, layout: 'clusters', group: 'lens', overlays: ['count'] } },
    { name: 'one large', use: 'one big with a filmstrip', spec: { v: 1, layout: 'big' } }];
  const renderView = spec => root.luminaCanvas ? root.luminaCanvas.do({ op: 'vw', spec }) : { ok: false, why: 'no canvas' };
  const LuminaViews = LV; Object.assign(LV, { GRAMMAR, SCHEMA, CATALOG, validate, nearest, compile, fromText, fromTextAll, shipped, install, renderView });
  root.LuminaViews = LuminaViews;
  // the contract with the ask line's planner (ask-reason): it reads schema and catalog, checks a spec, renders it; it never builds a view itself
  root.luminaViews = { schema: SCHEMA, validate: spec => { const v = validate(spec), m = v.ok ? { spec, fixed: [] } : nearest(spec), on = shipped(m.spec); return { ok: v.ok && on, errs: on ? v.errs : v.errs.concat(['not in this build yet: the sorts by focus and by subject are']), nearest: on ? m.spec : null, fixed: m.fixed, shipped: on }; }, render: renderView, catalog: () => CATALOG.filter(x => shipped(x.spec)).map(x => ({ ...x, spec: JSON.parse(JSON.stringify(x.spec)) })) }; if (typeof module !== 'undefined' && module.exports) module.exports = LuminaViews;
})(typeof window !== 'undefined' ? window : globalThis);
