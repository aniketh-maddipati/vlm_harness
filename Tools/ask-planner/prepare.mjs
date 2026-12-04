// Training text for the ask planner LoRA (Tinker): one chat per row of data.jsonl's train split.
//   system  SYS below (short: the LoRA learns the op set, so no op list in the prompt)
//   user    the eval harness's user message (Tools/askplan/prompt.mjs) with the planner card (card.mjs) in place of the full state card
//   target  JSON.stringify(row.program)
// held and spare rows are never written to train/val; held rows go to held.jsonl as prompts only (no target), for sampling.
// Val = whole families (every 20th train family), so val loss says something about unseen phrasings.
// node Tools/ask-planner/prepare.mjs [--out ~/LuminaEvidence/ask-planner/tinker/data] [--extra rows.checked.jsonl]
// Extra rows join the train side only (their families are train families; a val family's extra row goes to val, unseen by training).
import fs from 'fs'; import os from 'os'; import path from 'path';
import { build } from '../askplan/world.mjs'; import { prepare, readRows } from '../askplan/rows.mjs'; import { card, tokens } from '../askplan/card.mjs';
import { messages } from '../askplan/prompt.mjs'; import { plannerCard } from './card.mjs';
const SYS = JSON.parse(fs.readFileSync(new URL('./sys.json', import.meta.url), 'utf8')).system; // the same line at run time (tinker_plan.py)

const EV = path.join(os.homedir(), 'LuminaEvidence/ask-planner'), argv = process.argv.slice(2), val = (f, d) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : d; };
const out = val('--out', path.join(EV, 'tinker/data')); fs.mkdirSync(out, { recursive: true });
// --test <rows.jsonl>: write prompts for these rows only (as held: no target) to <out>/test.jsonl, nothing else
if (argv.includes('--test')) { const { prompts } = await import('./prompts.mjs'); prompts(val('--test'), path.join(out, 'test.jsonl')); process.exit(0); }
const extra = argv.includes('--extra') ? readRows(val('--extra')) : []; // check_extra.mjs output: train rows only
const rows = readRows(path.join(EV, 'data.jsonl')).concat(extra.filter(r => r.split === 'train')), raw = JSON.parse(fs.readFileSync(path.join(EV, 'world-sample.json'), 'utf8'));
const W0 = build(raw), clone = o => JSON.parse(JSON.stringify(o));
const fams = [...new Set(rows.filter(r => r.split === 'train').map(r => r.family))].sort(), valFam = new Set(fams.filter((f, i) => i % 20 === 7));
const T = { train: [], val: [], held: [] }, skip = [], toks = [];
for (const r of rows) {
  if (r.split === 'spare') continue;
  const pr = prepare(raw, r, clone(W0)); if (pr.why) { skip.push(r.id + ' ' + pr.why); continue; }
  const user = messages(r, plannerCard(card(pr.W).text), []).user; toks.push(tokens(SYS) + tokens(user));
  if (r.split === 'held') { T.held.push({ id: r.id, system: SYS, user }); continue; }
  T[valFam.has(r.family) ? 'val' : 'train'].push({ id: r.id, messages: [{ role: 'system', content: SYS }, { role: 'user', content: user }, { role: 'assistant', content: JSON.stringify(r.program) }] });
}
for (const [k, L] of Object.entries(T)) fs.writeFileSync(path.join(out, k + '.jsonl'), L.map(o => JSON.stringify(o)).join('\n') + '\n');
toks.sort((a, b) => a - b);
console.log(`train ${T.train.length} · val ${T.val.length} (${valFam.size} families) · held ${T.held.length} · skipped ${skip.length} · prompt tokens (≈) p50 ${toks[toks.length >> 1]} max ${toks[toks.length - 1]} → ${out}`);
if (skip.length) console.log(skip.slice(0, 5).join('\n'));
