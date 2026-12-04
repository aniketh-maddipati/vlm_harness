// Tables for report.md from the bench runs in ~/LuminaEvidence/model-pick/runs (the newest run per model / runner / set / tag /
// variant). Re-scores the saved steps so every run is judged the same way:
//   program right = lead signal + direction + form; flips = right signal, wrong direction; extra top = a "top N" nobody asked for;
//   nothing = no step, or a reply that starts "none"; "top dropped" = the same program with an unasked top removed (a fix the page
//   could make), scored again.
//   node Tools/askplan/model-pick/report.mjs [--runs dir] [--src dir]
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i < 0 ? d : a[i + 1]; };
const RUNS = opt('--runs', os.homedir() + '/LuminaEvidence/model-pick/runs'), SRC = opt('--src', os.homedir() + '/LuminaEvidence/model-pick/src');
const { score } = await import(pathToFileURL(path.join(SRC, 'reason-eval.mjs')).href);

const lead = st => st.find(s => s.op === 'order' && !s.within) || st.find(s => s.op === 'order') || st.find(s => s.op === 'where') || null;
const formOf = st => st.some(s => s.op === 'top') ? 'top' : st.some(s => s.op === 'order' && !s.within) ? 'order' : st.some(s => s.op === 'where') ? 'band' : 'none';
const counted = ask => /\b(\d+|one|two|three|four|five|ten)\b/.test(ask);
// the same judgement as bench.mjs (dev: reason-eval's score; loose attr: signal sets, "none" items by their accepted signals)
function judge(r, steps) {
  const w = r.want; if (r.id.startsWith('dev:')) return score([r.ask, w.sigs[0], w.dir, w.form], steps);
  const L = steps.length && lead(steps); if (!L) return { sig: false, dir: false, form: false };
  if (w.none) { const ok = w.none.some(([s, d]) => L.sig === s && L.dir === d); return { sig: ok || w.none.some(([s]) => L.sig === s), dir: ok, form: true }; }
  const sig = w.sigs.includes(L.sig), f = formOf(steps);
  return { sig, dir: sig && L.dir === w.dir, form: w.form === 'band' ? f === 'band' : f === 'order' || f === 'top' };
}
const files = fs.readdirSync(RUNS).filter(f => f.endsWith('.json') && !f.includes('smoke')).map(f => JSON.parse(fs.readFileSync(path.join(RUNS, f))));
const key = s => [s.model, s.runner, s.set, s.tag, s.variant || '', s.glossAlways ? 'always' : '', s.noThink ? 'nothink' : ''].join('|');
const latest = new Map(); for (const r of files) { const k = key(r.sum); if (!latest.has(k) || latest.get(k).sum.date < r.sum.date) latest.set(k, r); }
const q = (xs, p) => { const s = xs.filter(x => x != null).sort((x, y) => x - y); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]) : '–'; };
const pc = (n, d) => d ? Math.round(1000 * n / d) / 10 : '–';
function acc(rows) { const P = rows.filter(r => r.pass === 0), n = P.length; let ok = 0, fix = 0, flips = 0, extra = 0, nothing = 0, sig = 0, dir = 0, rr = 0, rn = 0;
  for (const r of P) { const st = (r.steps || []).map(s => ({ ...s })); const j = judge(r, st);
    const st2 = counted(r.ask) ? st : st.filter(s => s.op !== 'top'); const j2 = judge(r, st2);
    ok += j.dir && j.form ? 1 : 0; fix += j2.dir && j2.form ? 1 : 0; sig += j.sig ? 1 : 0; dir += j.dir ? 1 : 0; flips += j.sig && !j.dir ? 1 : 0;
    extra += st.some(s => s.op === 'top') && !counted(r.ask) ? 1 : 0; nothing += !st.length || /^none\b/.test(r.reply || '') ? 1 : 0;
    if (r.replyRight != null) { rn++; rr += r.replyRight ? 1 : 0; } }
  return { n, program: pc(ok, n), fixed: pc(fix, n), signal: pc(sig, n), direction: pc(dir, n), flips, extra, nothing, reply: rn ? pc(rr, rn) : '–' };
}
const lat = rows => { const m = rows.filter(r => !r.local && r.settled != null); return { calls: m.length, ttft: q(m.map(r => r.ttft), 0.5), p50: q(m.map(r => r.settled), 0.5), p95: q(m.map(r => r.settled), 0.95), tok: q(m.map(r => r.out), 0.5) }; };
const M = { 'qwen3-4b-instruct-2507-mlx': '4B (2507 instruct)', 'qwen3-8b-mlx': '8B' };
const L = [];
L.push('### Accuracy (temperature 0; pass 1)\n');
L.push('| model | path | set | n | program right | + unasked top dropped | signal | direction | flips | extra top | nothing | reply line right |');
L.push('|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const [k, r] of [...latest].sort()) { const s = r.sum; if (s.glossAlways || s.noThink || (s.tag !== 'vl-loaded')) continue;
  const name = M[s.model] || s.model, p = s.runner + (s.variant ? ' · ' + s.variant : '');
  const sets = s.set === 'attr' ? [['loose held', r.rows.filter(x => x.split === 'held')], ['loose dev', r.rows.filter(x => x.split !== 'held')]] : [['reason dev', r.rows]];
  for (const [nm, rows] of sets) { const x = acc(rows); L.push(`| ${name} | ${p} | ${nm} | ${x.n} | ${x.program} % | ${x.fixed} % | ${x.signal} % | ${x.direction} % | ${x.flips} | ${x.extra} | ${x.nothing} | ${x.reply} % |`); } }
L.push('\n### Latency, ms per ask (reason dev, 35 asks × 2 passes, warm; settled = model done + the local run)\n');
L.push('| model | path | VL-4B | calls | first token p50 | settled p50 | settled p95 | output tokens p50 |');
L.push('|---|---|---|---|---|---|---|---|');
for (const [k, r] of [...latest].sort()) { const s = r.sum; if (s.set !== 'dev' || s.noThink || (s.runner === 'gloss' && !s.glossAlways) || !['vl-loaded', 'vl-busy', 'alone'].includes(s.tag)) continue;
  const x = lat(r.rows); L.push(`| ${M[s.model] || s.model} | ${s.runner + (s.variant ? ' · ' + s.variant : '') + (s.glossAlways ? ' (every ask)' : '')} | ${s.tag === 'vl-busy' ? 'loaded, busy' : s.tag === 'alone' ? 'not loaded' : 'loaded, idle'} | ${x.calls} | ${x.ttft} | ${x.p50} | ${x.p95} | ${x.tok} |`); }
console.log(L.join('\n'));
