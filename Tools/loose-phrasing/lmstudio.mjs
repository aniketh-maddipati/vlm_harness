// A local model served by LM Studio on loopback (127.0.0.1:1234, OpenAI-compatible), JSON-schema constrained, greedy.
// node lmstudio.mjs <model-id> [name]  → results/<name>.jsonl. Load the model first (`lms ps`, then `lms load`).
import {EVAL} from './lib.mjs';
import {INSTRUCTIONS} from './prompt.mjs';
import {writeFileSync} from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname, model = process.argv[2], name = process.argv[3] || model.replace(/[^a-z0-9.-]+/gi, '_');
const schema = {type: 'object', additionalProperties: false, required: ['steps', 'cant'], properties: {steps: {type: 'array', items: {type: 'string'}}, cant: {type: 'array', items: {type: 'string'}}}};
async function ask(say) {
  const r = await fetch('http://127.0.0.1:1234/v1/chat/completions', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({
    model, temperature: 0, max_tokens: 200, messages: [{role: 'system', content: INSTRUCTIONS}, {role: 'user', content: say}],
    response_format: {type: 'json_schema', json_schema: {name: 'ask', strict: true, schema}}})});
  const j = await r.json(); return JSON.parse(j.choices[0].message.content);
}
await ask('hide the clips'); // load + prompt cache
const rows = [];
for (const it of EVAL) { const t = performance.now(); let out = {steps: [], cant: []}, err;
  try { out = await ask(it.say); } catch (e) { err = String(e); }
  rows.push({id: it.id, out, ms: performance.now() - t, ...(err ? {err} : {})}); process.stdout.write('.'); }
writeFileSync(HERE + 'results/' + name + '.jsonl', rows.map(r => JSON.stringify(r)).join('\n') + '\n'); console.log('\nwrote results/' + name + '.jsonl');
