// Grammar first, model only when the grammar can't read the phrase: node hybrid.mjs <model-result> [name]
// (what shipping would do: a phrase the line already reads never waits for a model)
import {EVAL, check} from './lib.mjs';
import {readFileSync, writeFileSync} from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname, m = process.argv[2], name = process.argv[3] || 'grammar+' + m;
const M = Object.fromEntries(readFileSync(HERE + 'results/' + m + '.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)).map(r => [r.id, r]));
const rows = EVAL.map(it => check(it.say).ok ? {id: it.id, out: {steps: [it.say], cant: []}, ms: 0} : M[it.id]);
writeFileSync(HERE + 'results/' + name + '.jsonl', rows.map(r => JSON.stringify(r)).join('\n') + '\n');
console.log('wrote results/' + name + '.jsonl; model called on', rows.filter(r => r.ms > 0).length, 'of', rows.length);
