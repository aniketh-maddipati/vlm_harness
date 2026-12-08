// The Mac's validator (SetsAskProgram) against lang.mjs's on every program of the planner's data set and of the bundled
// examples, plus mutations of each (a wrong op, a dropped required arg, an unknown key, a bad enum, an out-of-range number,
// a deep nest, an unknown variable): writes {i, program, ok} lines for parity.swift, or with --compare reads its answers.
//   bash Tools/ask-examples/parity.sh
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { validate } from '../askplan/lang.mjs';
const data = process.env.ASK_DATA || path.join(os.homedir(), 'LuminaEvidence/ask-planner/data.jsonl');
const progs = fs.readFileSync(data, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l).program);
for (const e of JSON.parse(fs.readFileSync(new URL('../../Lumina/Resources/ask-examples.json', import.meta.url), 'utf8'))) progs.push(e.program);
const clone = o => JSON.parse(JSON.stringify(o));
const muts = [
  p => { const q = clone(p); const s = q.do.find(s => s.op); if (s) s.op = s.op + 'x'; return q; },
  p => { const q = clone(p); const s = q.do.find(s => s.op === 'look' || s.op === 'group' || s.op === 'set' || s.op === 'export'); if (s) { delete s.key; delete s.by; delete s.name; delete s.as; } return q; },
  p => { const q = clone(p); q.do[0].zz = 1; return q; },
  p => { const q = clone(p); const s = q.do.find(s => s.on && typeof s.on === 'object' && s.on.where); if (s) { const k = Object.keys(s.on.where)[0]; s.on.where[k] = 'nope'; } return q; },
  p => { const q = clone(p); const s = q.do.find(s => s.on && typeof s.on === 'object' && 'n' in s.on); if (s) s.on.n = 9999; return q; },
  p => { const q = clone(p); let e = '@screen'; for (let i = 0; i < 10; i++) e = { where: { is: 'sharp' }, in: e }; q.do.push({ op: 'view', on: e }); return q; },
  p => { const q = clone(p); q.do.push({ op: 'view', on: '$nobody' }); return q; },
  p => { const q = clone(p); q.v = 2; return q; },
  p => { const q = clone(p); const s = q.do.find(s => s.op); if (s) s.on = s.on == null ? '@this' : undefined; return JSON.parse(JSON.stringify(q)); },
  p => { const q = clone(p); const s = q.do.find(s => s.op === 'zoom' || s.op === 'look' || s.op === 'breaks' || s.op === 'crop'); if (s) Object.assign(s, { step: 1, by: 1, sec: 60, ratio: '1:1' }); return q; },
];
if (process.argv[2] === '--compare') {
  const mac = new Map(fs.readFileSync(process.argv[3], 'utf8').split('\n').filter(Boolean).map(l => { const o = JSON.parse(l); return [o.i, o]; }));
  const rows = fs.readFileSync(process.argv[4], 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
  let same = 0, ok = 0; const diff = [];
  for (const r of rows) { const m = mac.get(r.i); if (m && m.ok === r.ok) same++; else diff.push({ i: r.i, js: r.errs, mac: m && m.errs, program: r.program }); if (r.ok) ok++; }
  console.log(`${same} / ${rows.length} agree (${ok} valid in lang.mjs, ${rows.length - ok} invalid)`); diff.slice(0, 5).forEach(d => console.log(JSON.stringify(d)));
  process.exit(diff.length ? 1 : 0);
}
let i = 0; const seen = new Set();
for (const p of progs) for (const m of [x => x, ...muts]) { let q; try { q = m(p); } catch { continue; } const k = JSON.stringify(q); if (seen.has(k)) continue; seen.add(k); const v = validate(q); console.log(JSON.stringify({ i: i++, program: q, ok: v.ok, errs: v.errs.slice(0, 3) })); }
