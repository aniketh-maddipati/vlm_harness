// A local model served by LM Studio on loopback (127.0.0.1:1234, OpenAI-compatible), greedy.
// node lmstudio.mjs <model-id> <mode> [name]   mode: free (JSON asked for in words) | schema (JSON schema, strict) |
//   think (schema with a short "thinking" field written before the steps: a cheap think for instruct-only models)
// Load the model first: `lms ps`, then `lms load <id>`. PROMPT=v3 for the v3 instructions.
import {EVAL} from './lib.mjs';
import {INSTRUCTIONS} from './prompt.mjs';
import {writeFileSync} from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname;
const props = {steps: {type: 'array', items: {type: 'string'}}, cant: {type: 'array', items: {type: 'string'}}};
const SCHEMA = {type: 'object', additionalProperties: false, required: ['steps', 'cant'], properties: props};
const THINK = {type: 'object', additionalProperties: false, required: ['thinking', 'steps', 'cant'], properties: {thinking: {type: 'string', maxLength: 400}, ...props}};
const json = t => { const m = /\{[\s\S]*\}/.exec(t || ''); const o = JSON.parse(m ? m[0] : t); return {steps: o.steps || [], cant: o.cant || []}; };
export async function askLms(model, say, mode = 'schema') {
  const sys = INSTRUCTIONS + (mode === 'free' ? '\n\nAnswer with only a JSON object {"steps": [...], "cant": [...]}.' : mode === 'think' ? '\n\nFirst write "thinking": one or two short sentences mapping each part of the request to the words above, then the steps.' : '');
  const body = {model, temperature: 0, max_tokens: mode === 'think' ? 400 : 200, messages: [{role: 'system', content: sys}, {role: 'user', content: say}]};
  if (mode !== 'free') body.response_format = {type: 'json_schema', json_schema: {name: 'ask', strict: true, schema: mode === 'think' ? THINK : SCHEMA}};
  const r = await fetch('http://127.0.0.1:1234/v1/chat/completions', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
  const j = await r.json(); if (!j.choices) throw new Error(JSON.stringify(j).slice(0, 300));
  return json(j.choices[0].message.content);
}
if (process.argv[1] && process.argv[1].endsWith('lmstudio.mjs')) {
  const [model, mode = 'schema', name0] = process.argv.slice(2), name = name0 || model.replace(/[^a-z0-9.-]+/gi, '_') + '-' + mode;
  await askLms(model, 'hide the clips', mode); // load + prompt cache
  const rows = [];
  for (const it of EVAL) { const t = performance.now(); let out = {steps: [], cant: []}, err;
    try { out = await askLms(model, it.say, mode); } catch (e) { err = String(e); }
    rows.push({id: it.id, out, ms: performance.now() - t, ...(err ? {err} : {})}); process.stdout.write(err ? 'x' : '.'); }
  writeFileSync(HERE + 'results/' + name + '.jsonl', rows.map(r => JSON.stringify(r)).join('\n') + '\n'); console.log('\nwrote results/' + name + '.jsonl');
}
