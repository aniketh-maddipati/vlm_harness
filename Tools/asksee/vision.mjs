// vision.check(question, photos) against the vision model LM Studio already has loaded on the Mac's loopback (127.0.0.1:1234).
// The same request the app's Debug op `askSee` makes (SetsAskModel.see): one 768 px upright JPEG per request, `par` in flight,
// a yes/no + why (≤ 12 words) under a JSON schema. Never loads a model: `loaded()` asks /api/v0/models and the caller stops when
// the model isn't loaded. Measures only; nothing leaves the Mac.
import fs from 'fs';
export const MODEL = process.env.LUMINA_ASK_VISION_MODEL || 'qwen3-vl-4b-instruct-mlx';
const BASE = 'http://127.0.0.1:1234';
export async function loaded(model = MODEL) {
  try { const j = await (await fetch(BASE + '/api/v0/models')).json(); return (j.data || []).some(m => m.id === model && m.state === 'loaded'); } catch (_) { return false; }
}
export function prompt(q) {
  return `Answer about this photo, only from what is visible in it.\nQuestion: ${q}\nyes: true or false. why: at most 12 words, what in the photo decides it.`;
}
const schema = { type: 'object', additionalProperties: false, required: ['yes', 'why'], properties: { yes: { type: 'boolean' }, why: { type: 'string' } } };
export async function one(q, jpegPath, { model = MODEL, timeout = 8000 } = {}) {
  const b64 = fs.readFileSync(jpegPath).toString('base64'), t0 = performance.now(), ac = new AbortController(), to = setTimeout(() => ac.abort(), timeout);
  try {
    const r = await fetch(BASE + '/v1/chat/completions', { method: 'POST', signal: ac.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      model, temperature: 0, max_tokens: 60,
      messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64 } }, { type: 'text', text: prompt(q) }] }],
      response_format: { type: 'json_schema', json_schema: { name: 'see', strict: true, schema } } }) });
    const j = await r.json(), o = JSON.parse(j.choices[0].message.content);
    return { yes: !!o.yes, why: String(o.why || '').split(/\s+/).slice(0, 12).join(' '), ms: Math.round(performance.now() - t0) };
  } catch (e) { return { yes: null, why: '', ms: Math.round(performance.now() - t0), err: String(e.name || e) }; } finally { clearTimeout(to); }
}
// check(question, [{handle, path}]) → [{handle, yes, why, ms}] in the order given, `par` requests in flight
export async function check(q, items, { par = 2, ...o } = {}) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(par, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = { handle: items[k].handle, ...(await one(q, items[k].path, o)) }; } }));
  return out;
}
if (import.meta.url === 'file://' + process.argv[1]) {
  const [q, ...files] = process.argv.slice(2);
  if (!(await loaded())) { console.error(`${MODEL} is not loaded in LM Studio; not loading it`); process.exit(2); }
  const t0 = performance.now(), r = await check(q, files.map((p, k) => ({ handle: 'p' + k, path: p })));
  console.log(JSON.stringify(r, null, 1), '\nask ms', Math.round(performance.now() - t0));
}
