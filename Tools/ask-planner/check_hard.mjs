// Hand-written programs for real phrasings (prosim's pro phrases, live-loop's ask failures) through the data set's checker,
// with the held-out guard: a phrase equal to, or within one word of, any held or spare ask is dropped (it stays a test, never
// training). node Tools/ask-planner/check_hard.mjs --in hard.src.jsonl --out hard.checked.jsonl
import fs from 'fs'; import os from 'os'; import path from 'path';
import { build } from '../askplan/world.mjs'; import { checkRow, readRows } from '../askplan/rows.mjs';
const EV = path.join(os.homedir(), 'LuminaEvidence/ask-planner'), argv = process.argv.slice(2), val = f => argv[argv.indexOf(f) + 1];
const norm = s => (String(s).toLowerCase().match(/[a-z0-9]+/g) || []);
const data = readRows(path.join(EV, 'data.jsonl')), unseen = data.filter(r => r.split !== 'train').map(r => new Set(norm(r.ask)));
const raw = JSON.parse(fs.readFileSync(path.join(EV, 'world-sample.json'), 'utf8')), W0 = build(raw), clone = o => JSON.parse(JSON.stringify(o));
const out = [];
for (const r of readRows(val('--in'))) {
  const w = new Set(norm(r.ask)), near = unseen.some(u => [...w].filter(x => !u.has(x)).length + [...u].filter(x => !w.has(x)).length <= 1);
  const c = checkRow(raw, r, clone(W0)), why = near ? 'near a held/spare ask' : c.verdict === 'reject' ? 'reject: ' + c.why : '';
  console.log((why ? 'drop ' : 'ok   ') + r.ask + (why ? '  (' + why + ')' : '  [' + c.verdict + ', ' + (c.r ? c.r.effects.map(e => e.op + ':' + (e.on ? e.on.length : '')).join(' ') : '') + ']'));
  if (!why) out.push({ ...r, verdict: c.verdict });
}
fs.writeFileSync(val('--out'), out.map(o => JSON.stringify(o)).join('\n') + '\n'); console.log(out.length + ' kept');
