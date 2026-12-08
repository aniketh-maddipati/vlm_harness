// Validator rule, no model: a step that changes photos (keep, un-keep, best, a look) survives only if the person's own words
// ask for a change; an answer copied from the prompt's examples is dropped. node gate.mjs <result> → results/<result>+gate.jsonl
import {check, EVAL} from './lib.mjs';
import {EXAMPLES} from './prompt.mjs';
import {readFileSync, writeFileSync} from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname, m = process.argv[2];
export const CHANGE = /\b(keep|pick|choose|select|best|top|strongest|winners?|drop|reject|unpick|un-keep|unkeep|toss|bin|ditch|cull|brighten|brighter|lighter|darken|darker|lift|warm|warmer|cool|cooler|pop|punch|punchier|contrast|flatter|tone)\b/;
const EX = new Set(EXAMPLES.map(e => e[0]));  // an example request copied as a step (its answers are ordinary steps)
const say = Object.fromEntries(EVAL.map(i => [i.id, i.say.toLowerCase()]));
const rows = readFileSync(HERE + 'results/' + m + '.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)).map(r => {
  const steps = [], cant = [...(r.out?.cant || [])];
  for (const s of r.out?.steps || []) {
    if (EX.has(s)) { cant.push('(example copied) ' + s); continue; }
    const v = check(s).st.verb;
    if (v && ['keep', 'drop', 'best', 'look'].includes(v.k) && !CHANGE.test(say[r.id])) { cant.push('(change not asked) ' + s); continue; }
    steps.push(s); }
  return {...r, out: {steps, cant}}; });
writeFileSync(HERE + 'results/' + m + '+gate.jsonl', rows.map(r => JSON.stringify(r)).join('\n') + '\n');
