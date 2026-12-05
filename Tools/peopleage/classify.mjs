// Age bands per face crop through the local Qwen3-VL-4B in LM Studio (127.0.0.1:1234, loopback only).
// node Tools/peopleage/classify.mjs <dir with faces.json + crops/> [--batch 6] [--lanes 2] [--out ages.json]
// Each answer: {age, band, sure}; band from the age (child ≤ 12, young 13–34, middle 35–59, older ≥ 60).
// The same prompt and parse live in SetsAskAges (Swift) and lumina-ages.js; change all three together.
import fs from 'node:fs'; import path from 'node:path';
const A = process.argv.slice(2), dir = A[0];
const opt = (k, d) => { const i = A.indexOf('--' + k); return i >= 0 ? A[i + 1] : d; };
const BATCH = +opt('batch', 6), LANES = +opt('lanes', 2), OUT = opt('out', 'ages.json'), ONLY = opt('only', '');
const MODEL = process.env.LUMINA_ASK_VISION_MODEL || 'qwen3-vl-4b-instruct-mlx';
const faces = JSON.parse(fs.readFileSync(path.join(dir, 'faces.json'), 'utf8')).faces
  .filter((f, i) => !ONLY || ONLY.split(',').includes(String(i + 1)));
export const PROMPT = n => `You see ${n} face photos, numbered 1 to ${n} in order. For each, estimate the person's age in years from the face, skin, hair and build. Answer only JSON: [{"i":1,"age":34,"sure":0.8}, …] with one entry per photo. "sure" is 0 to 1: low when the face is blurred, turned away, small or hidden.`;
export const band = a => a <= 12 ? 'child' : a <= 34 ? 'young' : a <= 59 ? 'middle' : 'older';
async function ask(batch) {
  const content = [{ type: 'text', text: PROMPT(batch.length) }];
  for (const f of batch) content.push({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + fs.readFileSync(path.join(dir, 'crops', f.crop)).toString('base64') } });
  const t = Date.now();
  const r = await fetch('http://127.0.0.1:1234/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, temperature: 0, max_tokens: 40 * batch.length + 40, messages: [{ role: 'user', content }] }) });
  const j = await r.json(), txt = j.choices?.[0]?.message?.content || '';
  let arr = []; try { arr = JSON.parse(txt.slice(txt.indexOf('['), txt.lastIndexOf(']') + 1)); } catch {}
  return { ms: Date.now() - t, arr, txt };
}
const out = [], t0 = Date.now(); let next = 0;
async function lane() {
  while (next < faces.length) {
    const b = faces.slice(next, next + BATCH); next += BATCH;
    const { ms, arr, txt } = await ask(b);
    b.forEach((f, k) => {
      const a = arr.find(x => +x.i === k + 1) || arr[k];
      const age = a && Number.isFinite(+a.age) ? Math.round(+a.age) : null;
      out.push({ crop: f.crop, file: f.file, i: f.i, px: f.px, quality: f.quality, age, band: age == null ? null : band(age), sure: a ? +a.sure : null, ms: ms / b.length });
    });
    if (!arr.length) console.error('unparsed:', txt.slice(0, 200));
    process.stderr.write(`\r${out.length}/${faces.length}`);
  }
}
await Promise.all(Array.from({ length: LANES }, lane));
const sec = (Date.now() - t0) / 1000;
fs.writeFileSync(path.join(dir, OUT), JSON.stringify({ model: MODEL, batch: BATCH, lanes: LANES, faces: out.length, seconds: sec, per100: sec / out.length * 100, ages: out }, null, 1));
console.error(`\n${out.length} faces ${sec.toFixed(1)} s → ${(sec / out.length * 100).toFixed(1)} s / 100 faces`);
