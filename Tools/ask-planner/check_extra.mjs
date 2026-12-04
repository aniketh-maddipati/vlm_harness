// Generated train rows (expand_llm.py) through the data set's checker (Tools/askplan/rows.mjs checkRow) on the sample world:
// a row is kept only when its program still runs and gives the same verdict as its source row (ok / ask / decline).
// node Tools/ask-planner/check_extra.mjs --in rows.jsonl --out rows.checked.jsonl
import fs from 'fs'; import os from 'os'; import path from 'path';
import { build } from '../askplan/world.mjs'; import { checkRow, readRows } from '../askplan/rows.mjs';
const EV = path.join(os.homedir(), 'LuminaEvidence/ask-planner'), argv = process.argv.slice(2), val = f => argv[argv.indexOf(f) + 1];
const data = readRows(path.join(EV, 'data.jsonl')), byId = new Map(data.map(r => [r.id, r])), raw = JSON.parse(fs.readFileSync(path.join(EV, 'world-sample.json'), 'utf8'));
const W0 = build(raw), clone = o => JSON.parse(JSON.stringify(o)), held = new Set(data.filter(r => r.split !== 'train').map(r => r.family));
const out = [], why = {};
for (const r of readRows(val('--in'))) {
  const s = byId.get(r.from); let k;
  if (!s || s.split !== 'train' || held.has(r.family)) k = 'not from a train family';
  else { const c = checkRow(raw, r, clone(W0)); k = c.verdict === (s.verdict || 'ok') ? 'ok' : 'verdict ' + c.verdict + (c.why ? ': ' + c.why : ''); }
  why[k] = (why[k] || 0) + 1; if (k === 'ok') out.push({ ...r, verdict: s.verdict || 'ok' });
}
fs.writeFileSync(val('--out'), out.map(o => JSON.stringify(o)).join('\n') + '\n');
console.log('checked: ' + JSON.stringify(why));
