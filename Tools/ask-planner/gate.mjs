// The planner's safety gate: what a model's program must pass before the page may preview it.
//   1. extract + validate (Tools/askplan/lang.mjs): a program that doesn't parse or validate is refused (null);
//   2. a change op (lang.mjs CHANGE: keep, look, crop, heal, move, set, export, …) survives only when the ask has a word
//      that calls for it (one typo allowed in words of 4+ letters): BASE below, plus the train split's own (ask words seen
//      with the op in ≥ 3 gold programs, and with the op in ≥ 50 % of the asks that have them). Held rows are never read.
//      Unlicensed change statements are dropped, recursively;
//   2b. with --agree k (and alts from tinker_plan.py --alts n): a change statement also needs k of the n other samples to hold
//      the same statement: a change the model isn't sure of is dropped (consensus);
//   3. what's left is run on the row's world with the ops' `can` rules (done by the eval when it scores the program);
//      a program left empty is refused, so the cascade falls back to the levels before it.
// node Tools/ask-planner/gate.mjs --in preds.jsonl --out gated.jsonl [--meaning]   (rows: {id, text|program} → {id, program|null, ms, gate})
// node Tools/ask-planner/gate.mjs --gold --split train [--meaning]   (the gold programs through the gate: false refusals)
import fs from 'fs'; import os from 'os'; import path from 'path';
import { validate, run, CHANGE } from '../askplan/lang.mjs'; import { extract } from '../askplan/prompt.mjs'; import { readRows, prepare } from '../askplan/rows.mjs';
import { build, SCENES } from '../askplan/world.mjs';

const EV = path.join(os.homedir(), 'LuminaEvidence/ask-planner');
export const words = ask => String(ask).toLowerCase().match(/[a-z]+/g)?.map(w => w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w) || [];
const opsOf = (prog, S = new Set()) => { const walk = L => (L || []).forEach(s => { if (s.op) S.add(s.op); walk(s.do); walk(s.then); walk(s.else); }); walk(prog.do); return S; };

// Base words per change op (the op's own name and plain synonyms), on top of what the train split shows.
export const BASE = {
  keep: ['keep', 'keeper', 'pick', 'star', 'select'], unkeep: ['unkeep', 'reject', 'drop', 'unpick'], mark: ['mark', 'flag', 'label'],
  move: ['move', 'put', 'drag'], join: ['join', 'merge', 'combine'], split: ['split', 'separate', 'break', 'unstack'],
  look: ['look', 'warm', 'warmer', 'cool', 'cooler', 'bright', 'brighter', 'dark', 'darker', 'brighten', 'darken', 'contrast', 'dehaze', 'haze', 'rescue', 'recover', 'fix', 'exposure', 'shadow', 'highlight', 'vibrant', 'saturat', 'punch', 'pop', 'tone', 'colour', 'color', 'grade', 'edit', 'lift'],
  crop: ['crop', 'square', 'trim'], straighten: ['straighten', 'level', 'horizon', 'tilt'],
  heal: ['heal', 'dust', 'spot', 'clean', 'blemish'], remove: ['remove', 'erase', 'take', 'delete', 'rid', 'clear'], mask: ['mask'],
  copylook: ['copy', 'paste', 'match', 'same'], stitch: ['stitch', 'pano', 'panorama'], hdr: ['hdr', 'merge', 'bracket'],
  set: ['set', 'save', 'call', 'name', 'collection', 'album', 'story', 'tell'], variant: ['variant', 'version', 'copy', 'alt'],
  export: ['export', 'save', 'jpeg', 'jpg', 'deliver', 'out'], tether: ['tether', 'send', 'hand'],
};
const near = (a, b) => { if (a === b) return true; if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  if (a.startsWith(b) || b.startsWith(a)) return true; // saturat ~ saturation
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) { d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); }
  return d[a.length][b.length] <= 1; };

export function licence(rows) {
  const withOp = new Map(), seen = new Map();
  for (const r of rows.filter(r => r.split === 'train')) {
    const W = new Set(words(r.ask)), O = [...opsOf(r.program)].filter(o => CHANGE.has(o));
    W.forEach(w => seen.set(w, (seen.get(w) || 0) + 1));
    for (const o of O) { const m = withOp.get(o) || new Map(); W.forEach(w => m.set(w, (m.get(w) || 0) + 1)); withOp.set(o, m); }
  }
  const L = {}; for (const o of CHANGE) L[o] = [...new Set([...(BASE[o] || []), ...[...(withOp.get(o) || [])].filter(([w, n]) => n >= 3 && n / seen.get(w) >= 0.5).map(([w]) => w)])].sort();
  return L;
}

// The meaning check (--meaning): run the gated program on the world (the executor the reward uses) and look at what it
// would change. Refused when
//   - a change effect's op isn't named by the ask: BASE, plus the words learned from the train split minus the ones that
//     only name content (any word of the world's own records: scenes, tags, people, bodies) and filler words, so
//     "20 that tell the day, one per scene" doesn't license a keep through "scene"; "look" and "make" alone don't license
//     a look ("look at the storefronts", "make them look like a Wes Anderson film");
//   - the ask asks for a look by a name (like a Wes Anderson film, in the style of …): that's `cant`, not a guess;
//   - the ask names bursts / stacks and a keep, un-keep or mark lands on a photo that is in no stack.
const FILLER = new Set(['as', 'now', 'but', 'do', 'yet', 'up', 'more', 'make', 'look', 'turn', 'between', 'bit', 'little', 'touch', 'm', 'nobody', 'auto', 'lock', 'gone', 'version', 'horizontal', 'retak', 'identical', 'frame', 'single', 'overall', 'dozen', 'ten', 'top']);
const clone = o => JSON.parse(JSON.stringify(o));
let STRICT = null;
const contentOf = (o, S) => { if (Array.isArray(o)) o.forEach(x => contentOf(x, S)); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (['match', 'person', 'has', 'tag', 'name', 'text'].includes(k) && typeof v === 'string') words(v).forEach(w => S.add(w)); else contentOf(v, S); } return S; };
export function strictLicence(L, raw, rows = []) {
  const world = contentOf(rows.filter(r => r.split === 'train').map(r => r.program), new Set(words(JSON.stringify(raw) + ' ' + JSON.stringify(SCENES))));
  for (const w of ['scene', 'row', 'stack', 'burst', 'each']) world.add(w);
  return Object.fromEntries(Object.entries(L).map(([o, ws]) => [o, ws.filter(w => (BASE[o] || []).includes(w) && !(o === 'look' && w === 'look') || (!world.has(w) && !FILLER.has(w)))]));
}
const byName = ask => /\blike (?:an? |the )?[A-Z][a-z]+/.test(ask) || /\b(film|movie|in the style of|style of)\b/i.test(ask);
export function meaning(ask, prog, W, S) {
  const res = run(prog, clone(W)); if (!res.ok) return { ok: true, why: '' }; // a `can` refusal is the page's to show
  const A = words(ask), says = w => A.some(a => near(a, w)), bursts = says('burst') || says('stack');
  for (const e of res.effects) {
    if (!CHANGE.has(e.op)) continue;
    if (!(S[e.op] || []).some(says)) return { ok: false, why: 'meaning: ' + e.op + ' not named by the ask' };
    if (['look', 'copylook', 'variant'].includes(e.op) && byName(ask)) return { ok: false, why: 'meaning: a look by name' };
    if (bursts && ['keep', 'unkeep', 'mark'].includes(e.op) && (e.on || []).some(id => W.P[id] && !W.P[id].stack)) return { ok: false, why: 'meaning: ' + e.op + ' outside the bursts the ask names' };
  }
  return { ok: true, why: '' };
}

// canonical JSON of a statement (keys sorted), to compare statements across samples
const canon = o => Array.isArray(o) ? '[' + o.map(canon).join(',') + ']' : o && typeof o === 'object' ? '{' + Object.keys(o).sort().map(k => JSON.stringify(k) + ':' + canon(o[k])).join(',') + '}' : JSON.stringify(o);
const changeStmts = (prog, S = []) => { const walk = L => (Array.isArray(L) ? L : []).forEach(s => { if (!s || typeof s !== "object") return; if (s.op && CHANGE.has(s.op)) S.push(canon(s)); walk(s.do); walk(s.then); walk(s.else); }); if (prog && Array.isArray(prog.do)) walk(prog.do); return S; };

// alts: other answers sampled for the same ask; agree: how many of them must hold a change statement for it to stay
export function gate(ask, prog, L, alts = [], agree = 0) {
  if (!prog) return { program: null, why: 'no JSON' };
  const v = validate(prog); if (!v.ok) return { program: null, why: 'invalid: ' + v.errs[0] };
  const A = [...new Set(words(ask))], dropped = [];
  const altC = alts.map(t => new Set(changeStmts(extract(t))));
  // typo tolerance only for BASE words; a word learned from the train split must match exactly ("dark" is one edit from "park")
  const named = (op, w) => (BASE[op] || []).includes(w) ? A.some(a => near(a, w)) : A.includes(w);
  const ok = s => !s.op || !CHANGE.has(s.op) || ((L[s.op] || []).some(w => named(s.op, w)) && altC.filter(S => S.has(canon(s))).length >= agree);
  const prune = list => (list || []).flatMap(s => {
    if (!ok(s)) { dropped.push(s.op); return []; }
    const t = { ...s }; for (const k of ['do', 'then', 'else']) if (t[k]) t[k] = prune(t[k]);
    if (s.for && !t.do.length) return [];
    return [t];
  });
  const out = { ...prog, do: prune(prog.do) };
  if (!out.do.length) return { program: null, why: 'nothing left after the gate (' + dropped.join(' ') + ')', dropped };
  return { program: out, dropped, why: dropped.length ? 'dropped ' + dropped.join(' ') : '' };
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const argv = process.argv.slice(2), val = (f, d) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : d; };
  const data = readRows(val('--data', path.join(EV, 'data.jsonl'))), ask = new Map(data.map(r => [r.id, r.ask])), L = licence(data);
  const byId = new Map(data.map(r => [r.id, r])), M = argv.includes('--meaning');
  const raw = M && JSON.parse(fs.readFileSync(path.join(EV, 'world-sample.json'), 'utf8')), W0 = M && build(raw);
  const S = M && strictLicence(L, raw, data);
  const worldOf = id => { const r = byId.get(id); if (!r) return null; const pr = prepare(raw, r, clone(W0)); return pr.why ? null : pr.W; };
  // --emit-licence file: the two word lists frozen for the app (L: the plain gate, typo tolerance for BASE words only;
  // S: meaning(), one-typo tolerance), with BASE, so a port gives the same answers as this file
  if (val('--emit-licence')) {
    const raw2 = JSON.parse(fs.readFileSync(path.join(EV, 'world-sample.json'), 'utf8'));
    fs.writeFileSync(val('--emit-licence'), JSON.stringify({ v: 1, from: 'Tools/ask-planner/gate.mjs licence() + strictLicence() on data.jsonl train rows', base: BASE, L, S: strictLicence(L, raw2, data) }, null, 1) + '\n');
    console.log('wrote', val('--emit-licence')); process.exit(0);
  }
  // --gold: gate the rows' own gold programs (--split held|train|val|all): how often a right answer is refused (false refusals)
  const input = argv.includes('--gold') ? data.filter(r => val('--split', 'all') === 'all' || r.split === val('--split')).map(r => ({ id: r.id, program: r.program })) : readRows(val('--in'));
  const out = [], n = { refused: 0, dropped: 0, meaning: 0 };
  for (const p of input) {
    const g = gate(ask.get(p.id), p.program || extract(p.text), L, p.alts || [], +val('--agree', 0));
    if (M && g.program) { const W = worldOf(p.id); const m = W ? meaning(ask.get(p.id), g.program, W, S) : { ok: true }; if (!m.ok) { g.program = null; g.why = m.why; n.meaning++; } }
    if (!g.program) n.refused++; else if (g.dropped.length) n.dropped++;
    out.push({ id: p.id, program: g.program || undefined, text: g.program ? undefined : '', ms: p.ms, gate: g.why });
  }
  if (val('--out')) fs.writeFileSync(val('--out'), out.map(o => JSON.stringify(o)).join('\n') + '\n');
  console.log(`gate: ${out.length} rows · refused ${n.refused} (meaning ${n.meaning}) · statements dropped in ${n.dropped} · licence ${Object.entries(L).map(([o, w]) => o + ' ' + w.length).join(', ')}`);
}
