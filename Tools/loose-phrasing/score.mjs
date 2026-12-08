// node score.mjs [names…]: scores results/<name>.jsonl, prints a table, writes results/summary.json
import {EVAL, validate, score, pct} from './lib.mjs';
import {readFileSync, readdirSync, writeFileSync} from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname;
const names = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(HERE + 'results').filter(f => f.endsWith('.jsonl')).map(f => f.slice(0, -6));
const byId = Object.fromEntries(EVAL.map(i => [i.id, i])), out = {}, verbose = process.env.V;
const cats = [...new Set(EVAL.map(i => i.cat))];
console.log(['candidate', 'action ok', 'declined ok', 'exact', 'meaning', 'steps', 'traps ok', 'guessed', 'unsafe', 'overrefused', 'missed cant', 'invalid steps', 'p50 ms', 'p95 ms', ...cats].join('\t'));
for (const n of names) {
  const rows = readFileSync(HERE + 'results/' + n + '.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => byId[r.id] && (!process.env.HALF || (EVAL.indexOf(byId[r.id]) % 2) === (process.env.HALF === 'held' ? 1 : 0)));
  const S = rows.map(r => { const v = validate(r.out || {}); return {r, v, s: score(byId[r.id], v), invalid: (r.out?.steps || []).length - v.steps.length}; });
  const c = f => S.filter(f).length, traps = S.filter(x => byId[x.r.id].cat === 'trap');
  const per = Object.fromEntries(cats.map(k => { const g0 = S.filter(x => byId[x.r.id].cat === k); const g = g0; return [k, g.filter(x => x.s.exact).length + '/' + g.length]; }));
  const acts = S.filter(x => byId[x.r.id].cat !== 'trap');
  const lat = pct(rows.map(r => r.ms).filter(x => x != null));
  out[n] = {n: S.length, actionOk: acts.filter(x => x.s.exact).length + '/' + acts.length, exact: c(x => x.s.exact), meaning: c(x => x.s.meaning), steps: c(x => x.s.steps), trapsOk: traps.filter(x => x.s.exact).length + '/' + traps.length,
    guessed: c(x => x.s.guessed), unsafe: c(x => x.s.unsafe), overrefused: c(x => x.s.overrefused), missedCant: c(x => x.s.missedCant), invalid: S.reduce((a, x) => a + x.invalid, 0), ...lat, per,
    misses: S.filter(x => !x.s.exact).map(x => ({id: x.r.id, say: byId[x.r.id].say, got: x.v}))};
  const o = out[n];
  console.log([n, o.actionOk, o.trapsOk, o.exact + '/' + o.n, o.meaning, o.steps, o.trapsOk, o.guessed, o.unsafe, o.overrefused, o.missedCant, o.invalid, o.p50, o.p95, ...cats.map(k => per[k])].join('\t'));
  if (verbose) for (const m of o.misses) console.log('   ', m.id.padEnd(16), JSON.stringify(m.got));
}
writeFileSync(HERE + 'results/summary.json', JSON.stringify(out, null, 1));
