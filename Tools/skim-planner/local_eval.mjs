// The held rows put to a model on this Mac exactly as the app's bridge does (SetsAskModel: LM Studio on the loopback, the json schema,
// temperature 0, 200 tokens), one at a time, so ms is what one ask costs. Loopback only: nothing leaves the Mac.
//   node Tools/skim-planner/local_eval.mjs --model qwen3-4b-instruct-2507-mlx --name before-local [--limit n]   → eval/<name>.preds.jsonl
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; }, EV = path.join(os.homedir(), 'LuminaEvidence/skim-planner');
if (fs.existsSync(path.join(os.homedir(), 'LuminaEvidence/.tests-off'))) { console.error('~/LuminaEvidence/.tests-off is present: not starting'); process.exit(75); }
const SCHEMA = arg('schema', 'on') !== 'off',   // --schema off: no response_format (the bridge sends it; a fine-tuned model may run away under the grammar)
  MODEL = arg('model', 'qwen3-4b-instruct-2507-mlx'), NAME = arg('name', 'local'), LIMIT = +arg('limit', 0), strings = {type:'array', items:{type:'string'}};
const rows = fs.readFileSync(arg('prompts', path.join(EV, 'data/held.jsonl')), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)), L = LIMIT ? rows.slice(0, LIMIT) : rows;
const body = r => ({model:MODEL, temperature:0, max_tokens:200, messages:[{role:'system', content:r.system}, {role:'user', content:r.user.slice(0, 400)}],
  ...(SCHEMA ? {response_format:{type:'json_schema', json_schema:{name:'ask', strict:true, schema:{type:'object', additionalProperties:false, required:['steps', 'cant'], properties:{steps:strings, cant:strings}}}}} : {})});
const ask = async r => { const t0 = Date.now(); let text = '', err = ''; try { const res = await fetch('http://127.0.0.1:1234/v1/chat/completions', {method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body(r)), signal:AbortSignal.timeout(90000)}); const j = await res.json(); text = j.choices[0].message.content; } catch (e) { err = String(e).slice(0, 120); } return {id:r.id, text, ms:Date.now() - t0, err}; };
fs.mkdirSync(path.join(EV, 'eval'), {recursive:true}); const out = path.join(EV, 'eval', NAME + '.preds.jsonl'), f = fs.openSync(out, 'w'), t0 = Date.now();
await ask({...L[0], id:'warm'});   // the first ask loads the model; it is not counted
for (const [i, r] of L.entries()) { if (fs.existsSync(path.join(os.homedir(), 'LuminaEvidence/.tests-off'))) { console.error('.tests-off appeared: stopping'); break; } const o = await ask(r); fs.writeSync(f, JSON.stringify(o) + '\n'); if (i % 50 === 0) console.log(i + ' / ' + L.length + ' · ' + o.ms + ' ms'); }
fs.closeSync(f); console.log(out + ' · ' + Math.round((Date.now() - t0) / 1000) + ' s');
