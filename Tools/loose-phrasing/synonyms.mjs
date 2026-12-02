// No model, a bigger word list: phrase rewrites written ONLY from the misses on the even-numbered eval items (dev half),
// then nearest-word. Scored on the odd half (held out) to see how far more words alone go. node synonyms.mjs → results/synonyms.jsonl
import {EVAL, check} from './lib.mjs';
import {writeFileSync} from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname;
export const REWRITE = [
  [/\bout of focus\b/g, 'focus missed'], [/\bmushy\b|\bsmudgy\b|\bsmeared\b/g, 'soft'], [/\b(highlights? )?(torched|nuked|cooked)\b/g, 'blown'],
  [/\bbeyond saving\b|\bcan'?t be saved\b/g, 'gone'], [/\bgolden hour\b/g, 'warm'], [/\blandscape orientation\b/g, 'horizontal'], [/\bportrait orientation\b/g, 'vertical'],
  [/\bhumans?\b|\bfolks\b/g, 'people'], [/\ba7 ?iv\b|\ba7m4\b/g, 'ILCE-7M4'], [/\bselects\b|\bkeeps\b/g, 'kept'],
  [/\bhalf (\w+)\b/g, (m, h) => { const n = ['one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'].indexOf(h) + 1; return n ? n + ':30' : m; }],
  [/\bearly\b|\bvery\b|\bstuff\b|\bon top\b|\bgo back to\b|\bfrom view\b/g, ''], [/\b(first|second|third) day\b/g, (m, d) => 'day ' + (['first','second','third'].indexOf(d) + 1)],
  [/\bfirst (shot|frame|photo)\b/g, 'first 1'], [/\blatest\b/g, 'newest first'],
  [/\btop (ten|five|three|two|\d+)\b/g, (m, n) => 'best ' + (isNaN(+n) ? ['two','three','five','ten'].map(x => x).indexOf(n) >= 0 ? {two:2,three:3,five:5,ten:10}[n] : n : n)],
  [/\bone (from|of|per) (every|each) (burst|stack)\b/g, 'best of each burst'], [/\bwhat we ate\b|\bmeals?\b/g, 'food'],
  [/\bby the (\w+)/g, 'the $1'], [/\b(split|separate)( it)?( up)? per (day|camera|lens)\b|\bper (day|camera|lens)\b/g, (m, ...g) => 'by ' + (g[3] || g[4])],
  [/\bglass\b/g, 'lens'], [/\borgani[sz]e by\b/g, 'by'], [/\bwhere (things|it) (is|are) sharp\b/g, 'in or out'],
  [/\bchoose one per (group|row)\b|\bone per group\b/g, 'pick one'], [/\blift\b/g, 'brighter'], [/\bmore pop\b|\bpop\b/g, 'punchier'],
  [/\bfrom (\d+) till (\d+) in the afternoon\b/g, 'between $1pm and $2pm'], [/\bshots?\b/g, 'photos']
];
const lev = (a, b) => { const d = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } } return d[b.length]; };
const FILLER = new Set(['ones','one','only','just','some','any','anything','my','the','a','an','of','for','to','on','in','with','and','please','em','them','what','which','that','this','those','these','me','i','get','give','show','find','let','up','out','off','bit','touch','little','frames','pics','takes','things','it','is','are']);
export function synonyms(say) {
  let t = say.toLowerCase(); for (const [re, to] of REWRITE) t = t.replace(re, to);
  const parts = t.split(/\s*(?:,|;|\bthen\b|\band then\b)\s*/).filter(Boolean), steps = [], cant = [];
  for (const p of parts) { let words = p.split(/\s+/).filter(Boolean);
    for (let pass = 0; pass < 8; pass++) { const c = check(words.join(' ')); if (c.ok || !c.st.unknown.length) break; const u = c.st.unknown[0], i = words.indexOf(u); if (i < 0) break; words.splice(i, 1); if (!FILLER.has(u)) cant.push(u); }
    const s = words.join(' ').trim(); if (s && check(s).ok) steps.push(s); }
  return {steps, cant};
}
const rows = EVAL.map(it => { const t = process.hrtime.bigint(), out = synonyms(it.say); return {id: it.id, out, ms: Number(process.hrtime.bigint() - t) / 1e6}; });
writeFileSync(HERE + 'results/synonyms.jsonl', rows.map(r => JSON.stringify(r)).join('\n') + '\n'); console.log('wrote results/synonyms.jsonl');
