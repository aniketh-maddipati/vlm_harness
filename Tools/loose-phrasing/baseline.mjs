// No-model baselines (the line with AI off). Writes results/<name>.jsonl: {id, out:{steps,cant}, ms}.
//  grammar  : the phrase as typed, through the grammar; any unknown word → nothing done, that word is "can't"
//  nearest  : unknown words fixed to the nearest known word (edit distance ≤ 1, 5+ letters) or dropped and named as "can't"
import {A, CTX, EVAL, check} from './lib.mjs';
import {mkdirSync, writeFileSync} from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname;
const STOPX = new Set(['ones','one','stuff','shots','shot','pics','takes','only','just','some','any','anything','all','my','i','me','the','a','an','of','for','to','on','in','by','with','and','then','please','em','them','what','which','would','could','like','get','give','make','show','find','let','up','out','off','down','bit','touch','little','really','very','that','this','those','these','were','was','be','are','is']);
const lev = (a, b) => { const d = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } } return d[b.length]; };
const VOCAB = [...new Set([...A.WORDS.scope.flatMap(e => e.w), ...A.WORDS.verb.flatMap(e => e.w), ...A.WORDS.arr.flatMap(e => e.w), ...Object.keys(A.WORDS.scene), ...CTX.tags].filter(w => !w.includes(' ')))];
function grammar(say) { const c = check(say); return c.ok ? {steps: [say], cant: []} : {steps: [], cant: c.st.unknown.length ? c.st.unknown : [say]}; }
function nearest(say) {
  const parts = say.toLowerCase().split(/\s*(?:,|;|\bthen\b|\band then\b)\s*/).filter(Boolean), steps = [], cant = [];
  for (const p of parts) {
    let words = p.split(/\s+/);
    for (let pass = 0; pass < 8; pass++) { const c = check(words.join(' ')); if (c.ok || !c.st.unknown.length) break;
      const u = c.st.unknown[0], i = words.indexOf(u); if (i < 0) break;
      const fix = u.length >= 5 ? VOCAB.find(v => lev(u, v) <= 1) : null;
      if (fix) words[i] = fix; else { words.splice(i, 1); if (!STOPX.has(u)) cant.push(u); } }
    const s = words.join(' ').trim(); if (s && check(s).ok) steps.push(s);
  }
  return {steps, cant};
}
mkdirSync(HERE + 'results', {recursive: true});
for (const [name, f] of [['grammar', grammar], ['nearest', nearest]]) {
  const rows = EVAL.map(it => { const t = process.hrtime.bigint(), out = f(it.say); return {id: it.id, out, ms: Number(process.hrtime.bigint() - t) / 1e6}; });
  writeFileSync(HERE + 'results/' + name + '.jsonl', rows.map(r => JSON.stringify(r)).join('\n') + '\n');
}
console.log('wrote results/grammar.jsonl results/nearest.jsonl');
