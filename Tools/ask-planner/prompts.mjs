// Prompts (no targets) for any rows on the sample world, in held.jsonl's shape {id, system, user}: for tinker_plan.py / mlx_local.py.
import fs from 'fs'; import os from 'os'; import path from 'path';
import { build } from '../askplan/world.mjs'; import { prepare, readRows } from '../askplan/rows.mjs'; import { card } from '../askplan/card.mjs';
import { messages } from '../askplan/prompt.mjs'; import { plannerCard } from './card.mjs';
const EV = path.join(os.homedir(), 'LuminaEvidence/ask-planner'), SYS = JSON.parse(fs.readFileSync(new URL('./sys.json', import.meta.url), 'utf8')).system;
export function prompts(inFile, outFile) {
  const raw = JSON.parse(fs.readFileSync(path.join(EV, 'world-sample.json'), 'utf8')), W0 = build(raw), clone = o => JSON.parse(JSON.stringify(o)), L = [];
  for (const r of readRows(inFile)) { const pr = prepare(raw, r, clone(W0)); if (pr.why) continue; L.push({ id: r.id, system: SYS, user: messages(r, plannerCard(card(pr.W).text), []).user }); }
  fs.writeFileSync(outFile, L.map(o => JSON.stringify(o)).join('\n') + '\n'); console.log(L.length + ' prompts → ' + outFile);
}
