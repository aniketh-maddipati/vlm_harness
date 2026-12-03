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
// node Tools/ask-planner/gate.mjs --in preds.jsonl --out gated.jsonl   (rows: {id, text|program} → {id, program|null, ms, gate})
import fs from 'fs'; import os from 'os'; import path from 'path';
import { validate, CHANGE } from '../askplan/lang.mjs'; import { extract } from '../askplan/prompt.mjs'; import { readRows } from '../askplan/rows.mjs';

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

// canonical JSON of a statement (keys sorted), to compare statements across samples
const canon = o => Array.isArray(o) ? '[' + o.map(canon).join(',') + ']' : o && typeof o === 'object' ? '{' + Object.keys(o).sort().map(k => JSON.stringify(k) + ':' + canon(o[k])).join(',') + '}' : JSON.stringify(o);
const changeStmts = (prog, S = []) => { const walk = L => (Array.isArray(L) ? L : []).forEach(s => { if (!s || typeof s !== "object") return; if (s.op && CHANGE.has(s.op)) S.push(canon(s)); walk(s.do); walk(s.then); walk(s.else); }); if (prog && Array.isArray(prog.do)) walk(prog.do); return S; };

// alts: other answers sampled for the same ask; agree: how many of them must hold a change statement for it to stay
export function gate(ask, prog, L, alts = [], agree = 0) {
  if (!prog) return { program: null, why: 'no JSON' };
  const v = validate(prog); if (!v.ok) return { program: null, why: 'invalid: ' + v.errs[0] };
  const A = [...new Set(words(ask))], dropped = [];
  const altC = alts.map(t => new Set(changeStmts(extract(t))));
  const ok = s => !s.op || !CHANGE.has(s.op) || ((L[s.op] || []).some(w => A.some(a => near(a, w))) && altC.filter(S => S.has(canon(s))).length >= agree);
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
  const out = [], n = { refused: 0, dropped: 0 };
  for (const p of readRows(val('--in'))) {
    const g = gate(ask.get(p.id), p.program || extract(p.text), L, p.alts || [], +val('--agree', 0));
    if (!g.program) n.refused++; else if (g.dropped.length) n.dropped++;
    out.push({ id: p.id, program: g.program || undefined, text: g.program ? undefined : '', ms: p.ms, gate: g.why });
  }
  fs.writeFileSync(val('--out'), out.map(o => JSON.stringify(o)).join('\n') + '\n');
  console.log(`gate: ${out.length} rows · refused ${n.refused} · statements dropped in ${n.dropped} · licence ${Object.entries(L).map(([o, w]) => o + ' ' + w.length).join(', ')}`);
}
