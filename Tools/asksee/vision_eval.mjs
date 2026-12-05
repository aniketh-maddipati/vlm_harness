// P/R and latency of vision.check on hand-judged content asks.
// node Tools/asksee/vision_eval.mjs <asks.src.txt> <dir with <shoot>/DSC*.jpg> <out.json> [--par 2] [--only M01,S02]
// asks.src.txt: id|shoot|ask|question|yes stems|no stems (stems: the digits after DSC). One run, never a loop; stops if the model isn't loaded.
import fs from 'fs';
import { check, loaded, MODEL } from './vision.mjs';
const [src, dir, out] = process.argv.slice(2), arg = n => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : null; };
const par = +(arg('par') || 2), only = arg('only') ? new Set(arg('only').split(',')) : null;
const asks = fs.readFileSync(src, 'utf8').trim().split('\n').map(l => { const [id, shoot, ask, q, y, n] = l.split('|'); return { id, shoot, ask, q, yes: y.split(' '), no: n.split(' ') }; }).filter(a => !only || only.has(a.id));
if (!(await loaded())) { console.error(`${MODEL} is not loaded in LM Studio; not loading it`); process.exit(2); }
const rows = [];
for (const a of asks) {
  const items = [...a.yes.map(s => ({ s, t: true })), ...a.no.map(s => ({ s, t: false }))].sort((x, y) => x.s.localeCompare(y.s));
  const t0 = performance.now(), r = await check(a.q, items.map(i => ({ handle: i.s, path: `${dir}/${a.shoot}/DSC${i.s}.jpg` })), { par }), ms = Math.round(performance.now() - t0);
  const per = r.map((x, k) => ({ ...x, truth: items[k].t }));
  const tp = per.filter(x => x.yes === true && x.truth).length, fp = per.filter(x => x.yes === true && !x.truth).length, fn = per.filter(x => x.yes !== true && x.truth).length, err = per.filter(x => x.yes === null).length;
  rows.push({ ...a, ms, tp, fp, fn, err, per });
  console.log(`${a.id} ${a.ask.padEnd(34)} tp ${tp} fp ${fp} fn ${fn}${err ? ' err ' + err : ''}  ${ms} ms (${(ms / items.length).toFixed(0)} /photo)`);
}
const S = k => rows.reduce((s, r) => s + r[k], 0), P = S('tp') / Math.max(1, S('tp') + S('fp')), R = S('tp') / Math.max(1, S('tp') + S('fn'));
const all = rows.flatMap(r => r.per.map(x => x.ms)).sort((a, b) => a - b), q = p => all[Math.min(all.length - 1, Math.floor(p * all.length))];
const sum = { model: MODEL, par, asks: rows.length, photos: all.length, P: +P.toFixed(3), R: +R.toFixed(3), askExact: rows.filter(r => !r.fp && !r.fn).length, photoMs: { p50: q(0.5), p95: q(0.95) }, askMs: { p50: rows.map(r => r.ms).sort((a, b) => a - b)[rows.length >> 1] } };
console.log(JSON.stringify(sum));
fs.writeFileSync(out, JSON.stringify({ sum, rows }, null, 1));
