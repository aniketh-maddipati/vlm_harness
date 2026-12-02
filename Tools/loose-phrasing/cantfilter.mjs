// Validator rule, no model: a "can't" the grammar reads in full (or that names only words already in the steps) is not a can't.
// node cantfilter.mjs <result> → results/<result>+cf.jsonl
import {check} from './lib.mjs';
import {readFileSync, writeFileSync} from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname, m = process.argv[2];
const FILL = new Set(['the','a','an','of','on','in','with','and','ones','stuff','shots','only','just','me','my','photos','show','from','to']);
const rows = readFileSync(HERE + 'results/' + m + '.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)).map(r => {
  const steps = r.out?.steps || [], have = new Set(steps.join(' ').toLowerCase().split(/\s+/));
  const cant = (r.out?.cant || []).filter(c => { const w = String(c).toLowerCase().split(/\s+/).filter(x => !FILL.has(x)); return w.length && !check(c).ok && !w.every(x => have.has(x)); });
  return {...r, out: {steps, cant}}; });
writeFileSync(HERE + 'results/' + m + '+cf.jsonl', rows.map(r => JSON.stringify(r)).join('\n') + '\n');
