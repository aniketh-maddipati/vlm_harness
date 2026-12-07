// The ask line's text model without LM Studio: each candidate reads the 96 phrasings (Tools/loose-phrasing/eval.json)
// into loose-phrasing's plan (plan.mjs: the same system prompt, schema and compile), scored by planscore's judge on all
// and on the held-out half (odd items). Rows go to ~/LuminaEvidence/vision-router/shipping/plan-<name>.jsonl, never the repo.
//   node plan_eval.mjs lms [name]      LM Studio on 127.0.0.1:1234 (the Debug app's route today): the baseline
//   node plan_eval.mjs mlx [name]      Qwen3-4B 4-bit through mlx-lm (mlx_plan.py), the weights LM Studio holds; CACHE=0 for no prefix cache
//   node plan_eval.mjs fm  [name]      Apple Foundation Models (fm_plan, built from fm_plan.swift); FM_PROMPT=short drops the glossary
//   node plan_eval.mjs llama [name]    Qwen3-4B Q4_K_M GGUF through llama.cpp (llama_plan.py), the schema as a grammar; GRAMMAR=0 for plain JSON
//   node plan_eval.mjs score <name>…   score saved rows
import {spawn} from 'node:child_process';
import {readFileSync, writeFileSync, existsSync, mkdirSync} from 'node:fs';
import {vocab, schema, system, compile} from '../../loose-phrasing/plan.mjs';
import {EVAL} from '../../loose-phrasing/lib.mjs';
import {judge} from '../../loose-phrasing/planscore.mjs';
const HERE = new URL('.', import.meta.url).pathname, EV = (process.env.HOME || '') + '/LuminaEvidence/vision-router/shipping/';
mkdirSync(EV, {recursive: true});
const V = vocab(), SYS = system(V), byId = Object.fromEntries(EVAL.map(i => [i.id, i]));
const MODEL = process.env.MODEL || 'qwen3-4b-instruct-2507-mlx';
const MLX_PATH = process.env.MLX_PATH || (process.env.HOME + '/.lmstudio/models/lmstudio-community/Qwen3-4B-Instruct-2507-MLX-4bit');
const GGUF = process.env.GGUF || (process.env.HOME + '/LuminaEvidence/models/qwen3-4b-gguf/Qwen3-4B-Instruct-2507-Q4_K_M.gguf');
const PY = process.env.PY || (process.env.HOME + '/LuminaEvidence/venv-coreml/bin/python');
const parseJson = t => { const m = /\{[\s\S]*\}/.exec(t || ''); return JSON.parse(m ? m[0] : t); };

async function lms(say) {
  const body = {model: MODEL, temperature: 0, max_tokens: 500, messages: [{role: 'system', content: SYS}, {role: 'user', content: say}],
    response_format: {type: 'json_schema', json_schema: {name: 'plan', strict: true, schema: schema()}}};
  const r = await fetch('http://127.0.0.1:1234/v1/chat/completions', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
  const j = await r.json(); if (!j.choices) throw new Error(JSON.stringify(j).slice(0, 300));
  return {raw: JSON.parse(j.choices[0].message.content), usage: j.usage};
}
// a line-oriented child: one JSON request per line, one JSON answer per line, in order
function child(cmd, args, env = {}) {
  const p = spawn(cmd, args, {stdio: ['pipe', 'pipe', 'inherit'], env: {...process.env, ...env}});
  let buf = '', waiters = [];
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim() && waiters.length) waiters.shift()(JSON.parse(l)); } });
  p.on('exit', c => { for (const w of waiters) w({err: 'child exited ' + c}); });
  return {ask: o => new Promise(res => { waiters.push(res); p.stdin.write(JSON.stringify(o) + '\n'); }), end: () => p.stdin.end()};
}
const MLX_SYS = SYS + '\n\nAnswer with only one JSON object, no other text, of the form {"request": "do"|"question"|"chat"|"unclear", "steps": [{"content": string, "without": string, "chips": [{"slot": string, "value": string}]}], "cant": [string]}.';
const FM_SYS = process.env.FM_PROMPT === 'short' ? SYS.split('\nEveryday words →')[0] : SYS;

export async function run(kind, name) {
  const rows = []; let c = null, first = null;
  const t0 = performance.now();
  if (kind === 'mlx') c = child(PY, [HERE + 'mlx_plan.py', MLX_PATH]);
  if (kind === 'fm') c = child(EV + 'fm_plan', []);
  if (kind === 'llama') c = child(PY, [HERE + 'llama_plan.py', GGUF]);
  const ask = async say => {
    if (kind === 'lms') { const t = performance.now(); const r = await lms(say); return {raw: r.raw, ms: performance.now() - t, usage: r.usage}; }
    if (kind === 'mlx') { const r = await c.ask({id: 'x', system: MLX_SYS, user: say, max_tokens: 500}); if (r.load_s) first = r; let raw = null, err; try { raw = parseJson(r.text); } catch (e) { err = 'bad json: ' + String(r.text).slice(0, 120); } return {raw, ms: r.ms, err, tokens: {prompt: r.prompt_tokens, new: r.new_tokens, cached: r.cached_tokens}, mem: {active: r.active_mb, peak: r.peak_mb}}; }
    if (kind === 'llama') { const r = await c.ask({id: 'x', system: process.env.GRAMMAR === '0' ? MLX_SYS : SYS, user: say, max_tokens: 500, schema: schema()}); if (r.load_s) first = r; let raw = null, err; try { raw = parseJson(r.text); } catch (e) { err = 'bad json: ' + String(r.text).slice(0, 120); } return {raw, ms: r.ms, err, tokens: {prompt: r.prompt_tokens, new: r.new_tokens}, mem: {peak_rss: r.peak_rss_mb}}; }
    if (kind === 'fm') { const r = await c.ask({id: 'x', system: FM_SYS, user: say}); return {raw: r.out && r.out.request ? r.out : null, ms: r.ms, err: r.err, retried: r.retried || 0}; }
  };
  const w = await ask('hide the clips'); const warm = performance.now() - t0;   // load + prompt cache
  for (const it of EVAL) { let r; try { r = await ask(it.say); } catch (e) { r = {raw: null, ms: 0, err: String(e)}; }
    rows.push({id: it.id, raw: r.raw, plan: r.raw ? compile(r.raw, V, it.say) : {request: 'unclear', steps: [], left: [], source: 'model'}, ms: r.ms, ...(r.err ? {err: r.err} : {}), ...(r.tokens ? {tokens: r.tokens} : {}), ...(r.mem ? {mem: r.mem} : {}), ...(r.retried ? {retried: r.retried} : {})});
    process.stdout.write(r.err ? 'x' : '.'); }
  if (c) c.end();
  const meta = {kind, name, warm_ms: Math.round(warm), first, prompt_chars: (kind === 'fm' ? FM_SYS : SYS).length, when: new Date().toISOString()};
  writeFileSync(EV + 'plan-' + name + '.jsonl', [JSON.stringify({meta}), ...rows.map(r => JSON.stringify(r))].join('\n') + '\n');
  console.log('\nwrote ' + EV + 'plan-' + name + '.jsonl', JSON.stringify(meta));
  return name;
}
export function score(names) {
  const out = [];
  for (const n of names) {
    const lines = readFileSync(EV + 'plan-' + n + '.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l));
    const meta = lines[0].meta || {}, rows = lines.filter(r => r.id && byId[r.id]);
    for (const half of ['all', 'held']) {
      const rs = rows.filter(r => half === 'all' || (EVAL.indexOf(byId[r.id]) % 2) === 1);
      const T = {right: 0, 'declined clean': 0, 'wrong shown': 0, silent: 0}; let unsafe = 0, inv = 0, errs = 0; const ms = [];
      for (const r of rs) { const j = judge(byId[r.id], r.plan); T[j.kind]++; if (j.unsafe) unsafe++; if (j.invented.length) inv++; if (r.err) errs++; if (r.ms) ms.push(r.ms); }
      ms.sort((a, b) => a - b); const q = f => ms.length ? Math.round(ms[Math.min(ms.length - 1, Math.floor(f * ms.length))]) : '—';
      out.push({candidate: n, half, n: rs.length, right: T.right, 'declined clean': T['declined clean'], 'wrong shown': T['wrong shown'], silent: T.silent, unsafe, invented: inv, errors: errs, 'p50 ms': q(0.5), 'p95 ms': q(0.95), 'warm ms': meta.warm_ms});
    }
  }
  console.log(Object.keys(out[0]).join('\t')); for (const r of out) console.log(Object.values(r).join('\t'));
  return out;
}
if (process.argv[1] && process.argv[1].endsWith('plan_eval.mjs')) {
  const [kind, ...rest] = process.argv.slice(2);
  if (kind === 'score') score(rest); else { const n = await run(kind, rest[0] || kind); score([n]); }
}
