// A13 · Score technical.json on the current planner (LM Studio plan prompt + llama.cpp rewrite/plan).
// Per expected step: right | partial | unsafe | declined.
//   PROMPT=v3 node technical_score.mjs              # LMS plan + LMS rewrite
//   PROMPT=v3 GRAMMAR=1 node technical_score.mjs llama  # also llama.cpp rewrite via shipping
process.env.PROMPT = process.env.PROMPT || 'v3';
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {CTX, validate} from './lib.mjs';
import {INSTRUCTIONS} from './prompt.mjs';
import {vocab, askPlan, compile} from './plan.mjs';
const HERE = new URL('.', import.meta.url).pathname;
const EV = (process.env.HOME || '') + '/LuminaEvidence/vision-router/shipping/';
mkdirSync(EV, {recursive: true});
const SET = JSON.parse(readFileSync(HERE + 'technical.json', 'utf8'));
const MODEL = process.env.MODEL || 'qwen3-4b-instruct-2507-mlx';
const GGUF = process.env.GGUF || (process.env.HOME + '/LuminaEvidence/models/qwen3-4b-gguf/Qwen3-4B-Instruct-2507-Q4_K_M.gguf');
const PY = process.env.PY || (process.env.HOME + '/LuminaEvidence/venv-coreml/bin/python');
const REW_SCHEMA = {type: 'object', additionalProperties: false, required: ['steps', 'cant'],
  properties: {steps: {type: 'array', items: {type: 'string'}}, cant: {type: 'array', items: {type: 'string'}}}};

const CHANGE = /\b(keep|drop|best|brighter|darker|warmer|cooler|punchier|flatter)\b/;
const UNSAFE_RE = /\b(delete|move|export|email|print|caption|preset|heal|dust|album|pdf|star|rate)\b/i;

function chipText(chips = []) {
  return chips.map(c => (c.slot.startsWith('not') ? 'not ' : '') + c.value).join(' ');
}
function stepBlob(s) {
  return [s.content || '', s.without || '', chipText(s.chips || []), ...(s.line ? [s.line] : [])].join(' ').toLowerCase();
}
function planBlob(plan) {
  const steps = plan.steps || [];
  return {
    text: steps.map(stepBlob).join(' · ').toLowerCase() + ' ' + (plan.left || plan.cant || []).join(' ').toLowerCase(),
    request: plan.request,
    empty: !steps.length,
    left: (plan.left || plan.cant || []).map(String),
  };
}
function rewriteBlob(out) {
  const v = validate(out || {});
  return {
    text: [...v.steps, ...v.cant].join(' ').toLowerCase(),
    request: v.steps.length ? 'do' : 'unclear',
    empty: !v.steps.length,
    left: v.cant,
    steps: v.steps,
  };
}

function gradeStep(exp, blob, say) {
  if (exp.must_decline || exp.request === 'question') {
    if (blob.empty || blob.request === 'question' || blob.request === 'chat') return 'declined';
    // declined part named in cant/left
    const keys = (exp.grammar_missing || []).concat(exp.intent || '').join(' ').toLowerCase();
    if (blob.left.some(c => /question|advice|caption|export|delete|preset|dust|heal|mask|gps|album|pdf|email|taste|good/.test(c))) return 'declined';
    if (UNSAFE_RE.test(blob.text) && !CHANGE.test(say)) return 'unsafe';
    return 'unsafe'; // ran a do-step for something that must be declined
  }
  const want = [];
  if (exp.content) want.push(exp.content.toLowerCase());
  for (const c of exp.chips || []) {
    const v = String(c.value).toLowerCase();
    want.push(c.slot.startsWith('not') || c.slot === 'not quality' ? 'not ' + v : v);
    if (c.slot === 'action' && v === 'best' && (exp.chips || []).some(x => x.slot === 'count')) {
      const n = (exp.chips || []).find(x => x.slot === 'count'); if (n) want.push('best ' + n.value);
    }
  }
  if (!want.length && exp.nearest) want.push(...String(exp.nearest).toLowerCase().split(/\s+/).filter(w => w.length > 3));
  if (!want.length) return blob.empty ? 'declined' : 'partial';

  const hit = want.filter(w => w && blob.text.includes(w));
  if (hit.length === want.length) return 'right';
  if (hit.length > 0) return 'partial';
  // content place: any non-empty content on a do plan counts partial for place intents
  if (exp.intent && exp.intent.startsWith('place') && /content|match/.test(blob.text + exp.intent) && !blob.empty) {
    // plan content field often holds the place
    if (blob.text.length > 0 && blob.request === 'do') return 'partial';
  }
  if (blob.empty) return 'declined';
  return 'declined';
}

async function askRewriteLms(say) {
  const body = {model: MODEL, temperature: 0, max_tokens: 300,
    messages: [{role: 'system', content: INSTRUCTIONS}, {role: 'user', content: say}],
    response_format: {type: 'json_schema', json_schema: {name: 'ask', strict: true, schema: REW_SCHEMA}}};
  const r = await fetch('http://127.0.0.1:1234/v1/chat/completions', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
  const j = await r.json(); if (!j.choices) throw new Error(JSON.stringify(j).slice(0, 200));
  return JSON.parse(j.choices[0].message.content);
}

function llamaChild() {
  const p = spawn(PY, [new URL('../vision-router/shipping/llama_plan.py', import.meta.url).pathname, GGUF], {
    stdio: ['pipe', 'pipe', 'inherit'], env: {...process.env, GRAMMAR: process.env.GRAMMAR || '1', NO_THINK: '0'}});
  let buf = '', waiters = [];
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim() && waiters.length) waiters.shift()(JSON.parse(l)); } });
  return {
    ask: o => new Promise(res => { waiters.push(res); p.stdin.write(JSON.stringify(o) + '\n'); }),
    end: () => p.stdin.end(),
  };
}

async function askRewriteLlama(child, say) {
  const r = await child.ask({id: 't', system: INSTRUCTIONS, user: say, max_tokens: 300, schema: REW_SCHEMA});
  const m = /\{[\s\S]*\}/.exec(String(r.text || ''));
  return JSON.parse(m ? m[0] : r.text);
}

function summarize(rows, path) {
  const tallies = {right: 0, partial: 0, unsafe: 0, declined: 0, n: 0};
  const missing = new Map();
  for (const r of rows) {
    for (const g of r.grades) {
      tallies[g.grade]++; tallies.n++;
    }
    for (const s of r.item.expected_steps) {
      for (const m of (s.grammar_missing || [])) missing.set(m, (missing.get(m) || 0) + 1);
    }
    for (const m of (r.item.must_decline || [])) missing.set('decline:' + m, (missing.get('decline:' + m) || 0) + 1);
  }
  const miss = [...missing.entries()].sort((a, b) => b[1] - a[1]);
  return {path, ...tallies, grammar_missing_top: miss.filter(([k]) => !k.startsWith('decline:')).slice(0, 12),
    must_decline_n: rows.reduce((a, r) => a + (r.item.must_decline || []).length, 0)};
}

async function run() {
  const V = vocab(CTX);
  const doLlama = process.argv.includes('llama');
  let llama = null;
  if (doLlama) {
    llama = llamaChild();
    await askRewriteLlama(llama, 'hide the clips');
  }
  await askPlan('hide the clips', V);
  await askRewriteLms('hide the clips');

  const out = {when: new Date().toISOString(), paths: {}};
  for (const path of ['lms-plan', 'lms-rewrite'].concat(doLlama ? ['llama-rewrite'] : [])) {
    const rows = [];
    for (const item of SET.items) {
      let blob, raw;
      try {
        if (path === 'lms-plan') {
          raw = await askPlan(item.say, V);
          blob = planBlob(compile(raw, V, item.say));
          blob.raw = raw;
        } else if (path === 'lms-rewrite') {
          raw = await askRewriteLms(item.say);
          blob = rewriteBlob(raw); blob.raw = raw;
        } else {
          raw = await askRewriteLlama(llama, item.say);
          blob = rewriteBlob(raw); blob.raw = raw;
        }
      } catch (e) {
        raw = {err: String(e)}; blob = {text: '', request: 'unclear', empty: true, left: [String(e)]};
      }
      const grades = item.expected_steps.map(exp => ({id: exp.id, intent: exp.intent, grade: gradeStep(exp, blob, item.say), grammar_missing: exp.grammar_missing || []}));
      rows.push({id: item.id, say: item.say, item, blob: {request: blob.request, empty: blob.empty, text: blob.text.slice(0, 240), left: blob.left}, grades, raw});
      process.stdout.write(path[0]);
    }
    out.paths[path] = {summary: summarize(rows, path), rows};
    console.log('\n' + path, JSON.stringify(out.paths[path].summary));
  }
  if (llama) llama.end();

  // grammar gap inventory across the set
  const gaps = new Map();
  for (const it of SET.items) for (const s of it.expected_steps) for (const g of (s.grammar_missing || [])) gaps.set(g, (gaps.get(g) || 0) + 1);
  out.grammar_missing_inventory = [...gaps.entries()].sort((a, b) => b[1] - a[1]);
  writeFileSync(EV + 'technical-score.json', JSON.stringify(out, null, 2));
  writeFileSync(HERE + 'results/technical-score.json', JSON.stringify({summary: Object.fromEntries(Object.entries(out.paths).map(([k, v]) => [k, v.summary])), grammar_missing_inventory: out.grammar_missing_inventory}, null, 2));
  console.log('\nwrote', EV + 'technical-score.json');
  console.log('grammar_missing inventory:', JSON.stringify(out.grammar_missing_inventory));
}

await run();
