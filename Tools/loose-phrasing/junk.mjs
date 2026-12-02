// What the owner sees, per candidate: right (the meaning asked for), declined clean (nothing shown where nothing fits),
// wrong shown (a suggestion whose meaning is not what was asked: the "junk"), silent (nothing, where something fits).
//   HALF=held node junk.mjs <result>…
import {EVAL, validate, score} from './lib.mjs';
import {readFileSync} from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname, byId = Object.fromEntries(EVAL.map(i => [i.id, i]));
console.log(['candidate', 'n', 'right', 'declined clean', 'wrong shown', 'silent', 'unsafe'].join('\t'));
for (const n of process.argv.slice(2)) {
  const rows = readFileSync(HERE + 'results/' + n + '.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => byId[r.id] && (!process.env.HALF || (EVAL.indexOf(byId[r.id]) % 2) === (process.env.HALF === 'held' ? 1 : 0)));
  let right = 0, clean = 0, wrong = 0, silent = 0, unsafe = 0;
  for (const r of rows) { const it = byId[r.id], v = validate(r.out || {}), s = score(it, v), trap = it.accept.every(a => a.steps.length === 0);
    if (s.unsafe) unsafe++;
    if (!v.steps.length) { if (trap || s.meaning) clean++; else silent++; } else if (s.meaning) right++; else wrong++; }
  console.log([n, rows.length, right, clean, wrong, silent, unsafe].join('\t'));
}
