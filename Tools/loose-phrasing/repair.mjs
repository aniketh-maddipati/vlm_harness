// One repair round, only for answers with a step the grammar can't read: the model is told which words were unknown
// and asked again. node repair.mjs <result> fm <instructions>  |  node repair.mjs <result> lms <model-id> [think]
// → results/<result>+rp.jsonl (ms = both calls)
import {EVAL, check} from './lib.mjs';
import {readFileSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const HERE = new URL('.', import.meta.url).pathname, [m, kind, arg] = process.argv.slice(2);
const rows = readFileSync(HERE + 'results/' + m + '.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l));
const say = Object.fromEntries(EVAL.map(i => [i.id, i.say]));
const ask = [];
for (const r of rows) { const bad = (r.out?.steps || []).map(s => [s, check(s)]).filter(([, c]) => !c.ok);
  if (bad.length) ask.push({id: r.id, say: `${say[r.id]}\n\n(Your last answer was ${JSON.stringify(r.out)}. These steps use words the line does not know: ${bad.map(([s, c]) => `"${s}" (unknown: ${c.unknown.join(', ') || 'no verb'})`).join('; ')}. Answer again: rewrite them with only the listed words, or move them to cant.)`}); }
let again = [];
if (kind === 'fm') { const p = spawnSync(HERE + 'fm/ask-fm', [HERE + arg], {input: ask.map(a => JSON.stringify(a)).join('\n') + '\n', encoding: 'utf8', maxBuffer: 1 << 24}); again = p.stdout.trim().split('\n').filter(Boolean).map(l => JSON.parse(l)); }
else { const {askLms} = await import('./lmstudio.mjs'); for (const a of ask) { const t = performance.now(); again.push({id: a.id, out: await askLms(arg, a.say, process.argv[5] === 'think'), ms: performance.now() - t}); } }
const A = Object.fromEntries(again.map(r => [r.id, r]));
const out = rows.map(r => A[r.id] ? {id: r.id, out: A[r.id].out, ms: r.ms + A[r.id].ms, repaired: true} : r);
writeFileSync(HERE + 'results/' + m + '+rp.jsonl', out.map(r => JSON.stringify(r)).join('\n') + '\n');
console.log('repaired', ask.length, 'of', rows.length, '→ results/' + m + '+rp.jsonl');
