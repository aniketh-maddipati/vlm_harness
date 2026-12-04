// The video ask eval: data.jsonl rows through a runner → exact program (canon), intent (op sequence), valid, latency.
//   node Tools/videoeval/ask/eval.mjs --runner gold|rules|lms|pred [--split held|train|all] [--model id] [--file preds.jsonl] [--shots 24]
// lms: LM Studio's local server (http://127.0.0.1:1234); the eval never loads a model (`lms ps` first, then `lms load`).
// Reports: ~/LuminaEvidence/videoeval/ask/<date>/eval-<runner>[-model]-<split>.json (+ .rows.jsonl).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { validate, canon, intent, extract, same } from './vlang.mjs';
import { system } from './prompt.mjs';
import { plan as rulesPlan } from './rules.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const EV = homedir() + '/LuminaEvidence/videoeval/ask';
const runner = arg('--runner', 'gold'), split = arg('--split', 'held'), model = arg('--model', ''), k = +arg('--shots', 24);
const rows = readFileSync(arg('--data', EV + '/data.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const todo = rows.filter(r => split === 'all' || r.split === split).slice(0, +arg('--limit', 1e9));
const date = new Date().toISOString().slice(0, 10);

async function lms(ask, sys) {
  const t = performance.now();
  const r = await fetch('http://127.0.0.1:1234/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, temperature: 0, max_tokens: 300, messages: [{ role: 'system', content: sys }, { role: 'user', content: ask }] }) });
  const j = await r.json();
  return { text: j.choices?.[0]?.message?.content || JSON.stringify(j).slice(0, 200), ms: performance.now() - t };
}

const preds = runner === 'pred' ? new Map(readFileSync(arg('--file'), 'utf8').trim().split('\n').map(l => JSON.parse(l)).map(p => [p.id, p])) : null;
const sys = runner === 'lms' ? system(rows, k) : null;
const out = [];
if (runner === 'lms') await lms('warm up', sys);  // the prefix cache: not counted
for (const r of todo) {
  let prog = null, ms = 0, text = '';
  if (runner === 'gold') { prog = r.program; }
  else if (runner === 'rules') { const t = performance.now(); prog = rulesPlan(r.ask); ms = performance.now() - t; }
  else if (runner === 'lms') { const o = await lms(r.ask, sys); text = o.text; ms = o.ms; prog = extract(text); }
  else if (runner === 'pred') { const p = preds.get(r.id) || {}; text = p.text || ''; ms = p.ms || 0; prog = p.program || extract(text); }
  const v = prog ? validate(prog) : { ok: false, errs: ['no program'] };
  out.push({ id: r.id, cat: r.cat, ask: r.ask, ok: !!prog && v.ok && same(prog, r.program), intent: JSON.stringify(intent(prog)) === JSON.stringify(intent(r.program)),
    valid: v.ok, ms: Math.round(ms * 10) / 10, gold: canon(r.program), got: prog && canon(prog), raw: prog || undefined, errs: v.ok ? undefined : v.errs.slice(0, 3), text: text && !prog ? text.slice(0, 200) : undefined });
  if (runner === 'lms' && out.length % 20 === 0) process.stderr.write(`${out.length}/${todo.length}\n`);
}
const pct = f => Math.round(1000 * out.filter(f).length / out.length) / 10;
const q = (L, p) => { const s = L.slice().sort((a, b) => a - b); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))] * 10) / 10 : null; };
const cats = {}; for (const o of out) { (cats[o.cat] ||= [0, 0]); cats[o.cat][0] += o.ok; cats[o.cat][1]++; }
const rep = { runner, model: model || undefined, split, rows: out.length, program: pct(o => o.ok), intent: pct(o => o.intent), valid: pct(o => o.valid),
  ms_p50: q(out.map(o => o.ms), 0.5), ms_p95: q(out.map(o => o.ms), 0.95), shots: runner === 'lms' ? k : undefined,
  cats: Object.fromEntries(Object.entries(cats).map(([c, [a, b]]) => [c, `${a}/${b}`])) };
const dir = `${EV}/${date}`; mkdirSync(dir, { recursive: true });
const name = `${dir}/eval-${runner}${model ? '-' + model.replace(/[^a-z0-9.-]+/gi, '_') : ''}${runner === 'pred' ? '-' + (arg('--name', 'pred')) : ''}-${split}`;
writeFileSync(name + '.json', JSON.stringify(rep, null, 1));
writeFileSync(name + '.rows.jsonl', out.map(o => JSON.stringify(o)).join('\n') + '\n');
console.log(JSON.stringify(rep));
