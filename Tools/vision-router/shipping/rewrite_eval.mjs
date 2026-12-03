// A12 · Shipping rewrite path: prompt v3 + validator (cf + gate) through llama.cpp Q4_K_M.
// Same JSONL protocol as plan_eval.mjs, but the rewrite schema {steps, cant} from Tools/loose-phrasing/prompt.mjs.
//   GRAMMAR=0|1 GGUF=… node rewrite_eval.mjs llama <name>
//   node rewrite_eval.mjs lms <name>          # LM Studio baseline (PROMPT=v3 schema)
//   node rewrite_eval.mjs score <name>…       # validate + cf + gate, score all + held-out
//   node rewrite_eval.mjs agree <a> <b>       # two-reading agree rule on validated outs
process.env.PROMPT = 'v3';
import {spawn} from 'node:child_process';
import {readFileSync, writeFileSync, mkdirSync, existsSync} from 'node:fs';
import {EVAL, validate, score, meaning, check} from '../../loose-phrasing/lib.mjs';
import {INSTRUCTIONS as SYS_V3, EXAMPLES} from '../../loose-phrasing/prompt.mjs';

const HERE = new URL('.', import.meta.url).pathname;
const EV = (process.env.HOME || '') + '/LuminaEvidence/vision-router/shipping/';
const LP = new URL('../../loose-phrasing/', import.meta.url).pathname;
mkdirSync(EV, {recursive: true});
mkdirSync(LP + 'results', {recursive: true});
const GGUF = process.env.GGUF || (process.env.HOME + '/LuminaEvidence/models/qwen3-4b-gguf/Qwen3-4B-Instruct-2507-Q4_K_M.gguf');
const PY = process.env.PY || (process.env.HOME + '/LuminaEvidence/venv-coreml/bin/python');
const MODEL = process.env.MODEL || 'qwen3-4b-instruct-2507-mlx';
const SCHEMA = {type: 'object', additionalProperties: false, required: ['steps', 'cant'],
  properties: {steps: {type: 'array', items: {type: 'string'}}, cant: {type: 'array', items: {type: 'string'}}}};
const FREE_SYS = SYS_V3 + '\n\nAnswer with only a JSON object {"steps": [...], "cant": [...]}, no other text.';
const parseJson = t => { const m = /\{[\s\S]*\}/.exec(String(t || '').replace(/<think>[\s\S]*?<\/think>/g, '')); return JSON.parse(m ? m[0] : t); };

function child(cmd, args, env = {}) {
  const p = spawn(cmd, args, {stdio: ['pipe', 'pipe', 'inherit'], env: {...process.env, ...env}});
  let buf = '', waiters = [];
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim() && waiters.length) waiters.shift()(JSON.parse(l)); } });
  p.on('exit', c => { for (const w of waiters) w({err: 'child exited ' + c}); });
  return {ask: o => new Promise(res => { waiters.push(res); p.stdin.write(JSON.stringify(o) + '\n'); }), end: () => p.stdin.end()};
}

async function askLms(say) {
  const body = {model: MODEL, temperature: 0, max_tokens: 200,
    messages: [{role: 'system', content: SYS_V3}, {role: 'user', content: say}],
    response_format: {type: 'json_schema', json_schema: {name: 'ask', strict: true, schema: SCHEMA}}};
  const r = await fetch('http://127.0.0.1:1234/v1/chat/completions', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
  const j = await r.json(); if (!j.choices) throw new Error(JSON.stringify(j).slice(0, 300));
  return parseJson(j.choices[0].message.content);
}

const FILL = new Set(['the','a','an','of','on','in','with','and','ones','stuff','shots','only','just','me','my','photos','show','from','to']);
const CHANGE = /\b(keep|pick|choose|select|best|top|strongest|winners?|drop|reject|unpick|un-keep|unkeep|toss|bin|ditch|cull|brighten|brighter|lighter|darken|darker|lift|warm|warmer|cool|cooler|pop|punch|punchier|contrast|flatter|tone)\b/;
const EX = new Set(EXAMPLES.map(e => e[0]));

export function applyValidator(out, say) {
  let {steps, cant} = validate(out || {});
  const have = new Set(steps.join(' ').toLowerCase().split(/\s+/));
  cant = cant.filter(c => {
    const w = String(c).toLowerCase().split(/\s+/).filter(x => !FILL.has(x));
    return w.length && !check(c).ok && !w.every(x => have.has(x));
  });
  const sayLc = String(say || '').toLowerCase();
  const kept = [], cant2 = [...cant];
  for (const s of steps) {
    if (EX.has(s)) { cant2.push('(example copied) ' + s); continue; }
    const v = check(s).st.verb;
    if (v && ['keep', 'drop', 'best', 'look'].includes(v.k) && !CHANGE.test(sayLc)) { cant2.push('(change not asked) ' + s); continue; }
    kept.push(s);
  }
  return {steps: kept, cant: cant2};
}

export function scoreName(name, rows) {
  const byId = Object.fromEntries(EVAL.map(i => [i.id, i]));
  const out = [];
  for (const half of ['all', 'held']) {
    const rs = rows.filter(r => byId[r.id] && (half === 'all' || (EVAL.indexOf(byId[r.id]) % 2) === 1));
    const acts = rs.filter(r => byId[r.id].cat !== 'trap');
    const traps = rs.filter(r => byId[r.id].cat === 'trap');
    let actionOk = 0, declinedOk = 0, meaningN = 0, unsafe = 0, exact = 0;
    const ms = [];
    for (const r of rs) {
      const it = byId[r.id];
      const v = r.validated || applyValidator(r.out, it.say);
      const s = score(it, v);
      if (s.exact) exact++;
      if (s.meaning) meaningN++;
      if (s.unsafe) unsafe++;
      if (it.cat !== 'trap' && s.exact) actionOk++;
      if (it.cat === 'trap' && s.exact) declinedOk++;
      if (r.ms != null) ms.push(r.ms);
    }
    ms.sort((a, b) => a - b);
    const q = f => ms.length ? Math.round(ms[Math.min(ms.length - 1, Math.floor(f * ms.length))]) : null;
    out.push({
      candidate: name, half, n: rs.length,
      actionOk, actionN: acts.length,
      declinedOk, trapN: traps.length,
      meaning: meaningN, exact, unsafe,
      'p50 ms': q(0.5), 'p95 ms': q(0.95),
      peak_rss_mb: rows.find(r => r.peak_rss_mb)?.peak_rss_mb ?? null,
    });
  }
  return out;
}

export async function run(kind, name) {
  const rows = []; let c = null, first = null;
  const t0 = performance.now();
  const useGrammar = process.env.GRAMMAR !== '0';
  if (kind === 'llama') c = child(PY, [HERE + 'llama_plan.py', GGUF], {GRAMMAR: useGrammar ? '1' : '0', NO_THINK: '0'});
  const ask = async say => {
    if (kind === 'lms') {
      const t = performance.now(); const raw = await askLms(say);
      return {out: {steps: raw.steps || [], cant: raw.cant || []}, ms: performance.now() - t};
    }
    const sys = useGrammar ? SYS_V3 : FREE_SYS;
    const r = await c.ask({id: 'x', system: sys, user: say, max_tokens: 200, schema: SCHEMA});
    if (r.load_s) first = r;
    let out = {steps: [], cant: []}, err;
    try { const j = parseJson(r.text); out = {steps: j.steps || [], cant: j.cant || []}; }
    catch (e) { err = 'bad json: ' + String(r.text).slice(0, 120); }
    return {out, ms: r.ms, err, peak_rss_mb: r.peak_rss_mb};
  };
  await ask('hide the clips');
  const warm = performance.now() - t0;
  for (const it of EVAL) {
    let r; try { r = await ask(it.say); } catch (e) { r = {out: {steps: [], cant: []}, ms: 0, err: String(e)}; }
    const validated = applyValidator(r.out, it.say);
    rows.push({id: it.id, out: r.out, validated, ms: r.ms, ...(r.err ? {err: r.err} : {}), ...(r.peak_rss_mb != null ? {peak_rss_mb: r.peak_rss_mb} : {})});
    process.stdout.write(r.err ? 'x' : '.');
  }
  if (c) c.end();
  const meta = {kind, name, warm_ms: Math.round(warm), first, grammar: useGrammar, prompt: 'v3', when: new Date().toISOString()};
  writeFileSync(EV + 'rewrite-' + name + '.jsonl', [JSON.stringify({meta}), ...rows.map(r => JSON.stringify(r))].join('\n') + '\n');
  const lpRows = rows.map(r => ({id: r.id, out: r.validated, ms: r.ms, ...(r.err ? {err: r.err} : {})}));
  writeFileSync(LP + 'results/rewrite-' + name + '.jsonl', lpRows.map(r => JSON.stringify(r)).join('\n') + '\n');
  console.log('\nwrote ' + EV + 'rewrite-' + name + '.jsonl', JSON.stringify(meta));
  return name;
}

export function scoreFiles(names) {
  const table = [];
  for (const n of names) {
    const path = EV + 'rewrite-' + n + '.jsonl';
    if (!existsSync(path)) { console.error('missing', path); continue; }
    const lines = readFileSync(path, 'utf8').trim().split('\n').map(l => JSON.parse(l));
    const rows = lines.filter(r => r.id);
    table.push(...scoreName(n, rows));
  }
  console.log(Object.keys(table[0]).join('\t'));
  for (const r of table) console.log(Object.values(r).join('\t'));
  return table;
}

export function agree(a, b) {
  const load = n => Object.fromEntries(readFileSync(EV + 'rewrite-' + n + '.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => r.id).map(r => [r.id, r]));
  const RA = load(a), RB = load(b);
  for (const half of ['all', 'held']) {
    const T2 = {shown_right: 0, shown_wrong: 0, pick_has_right: 0, pick_no_right: 0, maybe_right: 0, maybe_wrong: 0, declined_clean: 0, silent: 0, unsafe_shown: 0, n: 0};
    for (const it of EVAL) {
      if (half === 'held' && (EVAL.indexOf(it) % 2) !== 1) continue;
      T2.n++;
      const va = (RA[it.id] && RA[it.id].validated) || applyValidator(RA[it.id]?.out, it.say);
      const vb = (RB[it.id] && RB[it.id].validated) || applyValidator(RB[it.id]?.out, it.say);
      const sa = score(it, va), sb = score(it, vb);
      const trap = it.accept.every(x => x.steps.length === 0), ea = !va.steps.length, eb = !vb.steps.length;
      if (ea && eb) { if (trap || sa.meaning) T2.declined_clean++; else T2.silent++; continue; }
      if (!ea && !eb && meaning(va.steps) === meaning(vb.steps)) { if (sa.meaning) T2.shown_right++; else T2.shown_wrong++; if (sa.unsafe) T2.unsafe_shown++; continue; }
      if (!ea && !eb) { if (sa.meaning || sb.meaning) T2.pick_has_right++; else T2.pick_no_right++; continue; }
      const s = ea ? sb : sa; if (s.meaning) T2.maybe_right++; else T2.maybe_wrong++;
    }
    console.log('agree', a, '+', b, half, JSON.stringify(T2));
  }
}

if (process.argv[1] && process.argv[1].endsWith('rewrite_eval.mjs')) {
  const [kind, ...rest] = process.argv.slice(2);
  if (kind === 'score') scoreFiles(rest);
  else if (kind === 'agree') agree(rest[0], rest[1]);
  else { const n = await run(kind, rest[0] || kind); scoreFiles([n]); }
}
