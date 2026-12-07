// seeds.mjs (hand-written families, in ~/LuminaEvidence/videoeval/ask/) → data.jsonl {id, family, cat, ask, program, split}.
// Held-out: 20 % of families, stratified by cat, chosen by a hash of the family id (stable as families are added).
// Every program must validate against ops.json; the run fails otherwise.
//   node Tools/videoeval/ask/build.mjs [--seeds path] [--out path]
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { validate } from './vlang.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const EV = homedir() + '/LuminaEvidence/videoeval/ask';
const seeds = arg('--seeds', EV + '/seeds.mjs'), out = arg('--out', EV + '/data.jsonl');
const { FAMILIES } = await import(pathToFileURL(seeds).href);

const h = s => parseInt(createHash('sha1').update(s).digest('hex').slice(0, 8), 16);
const byCat = {};
for (const f of FAMILIES) (byCat[f[1]] ||= []).push(f[0]);
const held = new Set();
for (const ids of Object.values(byCat)) {
  const k = Math.max(ids.length >= 3 ? 1 : 0, Math.round(ids.length * 0.2));
  ids.slice().sort((a, b) => h('v1:' + a) - h('v1:' + b)).slice(0, k).forEach(id => held.add(id));
}
let bad = 0; const rows = [], seen = new Set();
for (const [family, cat, program, ...asks] of FAMILIES) {
  const v = validate(program);
  if (!v.ok) { bad++; console.error(family, v.errs.join('; ')); }
  if (seen.has(family)) { bad++; console.error('duplicate family', family); }
  seen.add(family);
  asks.forEach((ask, i) => rows.push({ id: `${family}#${i}`, family, cat, ask, program, split: held.has(family) ? 'held' : 'train' }));
}
const dupAsk = rows.map(r => r.ask.toLowerCase()).filter((a, i, L) => L.indexOf(a) !== i);
if (dupAsk.length) { bad++; console.error('duplicate asks:', dupAsk.join(' | ')); }
if (bad) process.exit(1);
writeFileSync(out, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
const n = s => rows.filter(r => r.split === s).length;
console.log(JSON.stringify({ families: FAMILIES.length, rows: rows.length, train: n('train'), held: n('held'), heldFamilies: held.size,
  cats: Object.fromEntries(Object.entries(byCat).map(([c, L]) => [c, L.length])), out }));
