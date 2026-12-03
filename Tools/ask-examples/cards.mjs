// The state card (Tools/askplan/card.mjs, SPEC §5) for each held row, on the sample world as the eval prepares it:
// {id, ask, card} lines for plan.swift. Also prints the token counts of fable's full prompt for the same rows (stderr).
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { build } from '../askplan/world.mjs'; import { prepare, readRows } from '../askplan/rows.mjs'; import { card, tokens } from '../askplan/card.mjs';
import { messages, fewShot } from '../askplan/prompt.mjs';
const EV = path.join(os.homedir(), 'LuminaEvidence/ask-planner'), all = readRows(path.join(EV, 'data.jsonl'));
const raw = JSON.parse(fs.readFileSync(path.join(EV, 'world-sample.json'), 'utf8')), W0 = build(raw), shots = fewShot(all, 14);
const clone = o => JSON.parse(JSON.stringify(o)); const full = [];
for (const r of all.filter(r => r.split === (process.argv[2] || 'held'))) {
  const pr = prepare(raw, r, clone(W0)); if (pr.why) continue;
  const c = card(pr.W).text, m = messages(r, c, shots); full.push(tokens(m.system) + tokens(m.user));
  console.log(JSON.stringify({ id: r.id, ask: r.ask, card: c }));
}
full.sort((a, b) => a - b); process.stderr.write(`full prompt (prompt.mjs, 14 shots): p50 ${full[full.length >> 1]} tokens, max ${full[full.length - 1]}\n`);
