// One model call per ask (P1 ask-reason, 2026-12-04): the ask, the last turns, a compact state card with the signal catalogue's
// ranges on this shoot, and the canvas steps as the only things it may write. LM Studio response_format json_schema, so the answer
// always parses. The model picks steps; the reply line is computed from the data by signals.run (it never invents a number).
// Measures only. `lms ps` first; this never loads a model (LM Studio's JIT would: the runner refuses an unloaded model).
//
//   node Tools/askplan/one.mjs --items <items.json> [--model qwen3-4b-instruct-2507-mlx] "least grainy" "the 5 warmest" …
import fs from 'fs';
import { CATALOGUE, card, run, read } from './signals.mjs';

const SIG = Object.keys(CATALOGUE);
export const SCHEMA = {
  name: 'ask', strict: true,
  schema: { type: 'object', additionalProperties: false, required: ['steps', 'say'], properties: {
    say: { type: 'string', maxLength: 90 },
    steps: { type: 'array', maxItems: 3, items: { anyOf: [
      { type: 'object', additionalProperties: false, required: ['op', 'sig', 'dir'], properties: { op: { const: 'where' }, sig: { enum: SIG }, dir: { enum: ['high', 'low'] } } },
      { type: 'object', additionalProperties: false, required: ['op', 'sig', 'dir'], properties: { op: { const: 'order' }, sig: { enum: SIG }, dir: { enum: ['high', 'low'] } } },
      { type: 'object', additionalProperties: false, required: ['op', 'n'], properties: { op: { const: 'top' }, n: { type: 'integer', minimum: 1, maximum: 500 } } },
      { type: 'object', additionalProperties: false, required: ['op', 'phrase'], properties: { op: { const: 'match' }, phrase: { type: 'string', maxLength: 40 } } },
      { type: 'object', additionalProperties: false, required: ['op', 'question', 'choices'], properties: { op: { const: 'ask' }, question: { type: 'string', maxLength: 60 }, choices: { type: 'array', minItems: 2, maxItems: 3, items: { type: 'string', maxLength: 30 } } } }
    ] } } } }
};
// the fixed part first, so LM Studio's prefix cache holds it across asks (the shoot's card changes per shoot, the ask per turn)
export const SYSTEM = `You turn a photographer's ask about the photos on screen into at most 3 steps. Reply with JSON only.
Steps:
- where {sig, dir}: keep only the photos at the high or low end of a signal (its band on this shoot).
- order {sig, dir}: rank what is left, dir high = the high end first.
- top {n}: keep the first n after ordering.
- match {phrase}: photos whose content looks like the phrase (things, places, people), for words that are not a measurable quality.
- ask {question, choices}: only when the ask truly has 2-3 different meanings; never for a quality word.
Reason any quality word onto the signal that measures it: grainy/noisy = grain high, least grainy = order grain low, dark = light low,
wide shots = focal low, close-up = close high, busy = busy high, calm = busy low, tilted = tilt high, "ones I'd regret deleting" = worth high.
"least X" / "less X" turns the direction; "X-est" / "most X" / "X first" = order; a bare quality = where (then the page orders it).
Never answer with nothing: if unsure, order by the closest signal. say: under 12 words, plain, what you did.`;

export function prompt(ask, items, turns) {
  const n = items.length, kept = items.filter(i => i.kept).length;
  const state = `SHOOT ${n} photos · kept ${kept}\n` + card(items) + (turns && turns.length ? '\nLAST\n' + turns.map(t => 'ask: "' + t + '"').join('\n') : '');
  return [{ role: 'system', content: SYSTEM }, { role: 'user', content: state + '\nASK: "' + ask + '"' }];
}
// model steps → signals.run steps
export function toSteps(ans) {
  const st = []; for (const s of ans.steps || []) {
    if (s.op === 'where' || s.op === 'order') st.push({ op: s.op, sig: s.sig, dir: s.dir === 'high' ? 1 : -1 });
    else if (s.op === 'top') st.push({ op: 'top', n: s.n });
    else st.push(s); }
  if (st.length && !st.some(s => s.op === 'order')) { const w = [...st].reverse().find(s => s.op === 'where'); if (w) st.splice(st.indexOf(w) + 1, 0, { op: 'order', sig: w.sig, dir: w.dir, within: true }); }
  return st;
}
export async function call(ask, items, { model = 'qwen3-4b-instruct-2507-mlx', url = 'http://127.0.0.1:1234/v1/chat/completions', turns } = {}) {
  const t0 = Date.now();
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, messages: prompt(ask, items, turns), temperature: 0, max_tokens: 160, response_format: { type: 'json_schema', json_schema: SCHEMA } }) });
  const j = await r.json(), ms = Date.now() - t0; if (!j.choices) throw new Error(JSON.stringify(j).slice(0, 300));
  const ans = JSON.parse(j.choices[0].message.content), steps = toSteps(ans);
  const sig = steps.filter(s => s.op === 'where' || s.op === 'order' || s.op === 'top');
  const res = sig.length && !steps.some(s => s.op === 'ask' || s.op === 'match') ? run({ steps: sig }, items) : null;
  return { ask, ms, ans, steps, reply: res ? res.reply : ans.say, ids: res ? res.ids : null, usage: j.usage };
}

// ---- gloss: the one call only teaches the local reasoner the words it doesn't know --------------------------------------------
// {terms: [{word, sig, dir}] ≤ 3} for quality words (the local read composes degree / band / order / count), {match} for content,
// {ask, choices} for a real two-way reading. ~15 output tokens; cached per (word, shoot).
export const GLOSS_SCHEMA = { name: 'gloss', strict: true, schema: { type: 'object', additionalProperties: false, required: ['terms', 'match'], properties: {
  terms: { type: 'array', maxItems: 3, items: { type: 'object', additionalProperties: false, required: ['word', 'sig', 'dir'], properties: { word: { type: 'string', maxLength: 30 }, sig: { enum: SIG }, dir: { enum: ['high', 'low'] } } } },
  match: { type: 'string', maxLength: 40 } } } };
export const GLOSS_SYSTEM = `A photographer typed an ask about their photos. Some words in it name a quality a number measures. For each such word,
give the word exactly as typed and the signal and end (high or low) it means. Leave out words like least, most, first, the, ones, photos.
Put words that name things or places (neon, skyline, food, people's names) in match as a short phrase, else "".
Signals (low end ↔ high end):
` + Object.entries(CATALOGUE).map(([k, c]) => k + ': ' + c.lo + ' ↔ ' + c.hi).join('\n') + `
Examples: "least grainy" → grainy: grain high. "moody ones" → moody: light low. "print big" → print big: sharp high.
"dramatic" → dramatic: light low. "crowded streets" → crowded: faces high, match "streets". JSON only.`;
export async function gloss(ask, unknown, { model = 'qwen3-4b-instruct-2507-mlx', url = 'http://127.0.0.1:1234/v1/chat/completions' } = {}) {
  const t0 = Date.now();
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, temperature: 0, max_tokens: 80, response_format: { type: 'json_schema', json_schema: GLOSS_SCHEMA },
    messages: [{ role: 'system', content: GLOSS_SYSTEM }, { role: 'user', content: 'ASK: "' + ask + '"' + (unknown ? '\nwords not known: ' + unknown : '') }] }) });
  const j = await r.json(); const g = JSON.parse(j.choices[0].message.content);
  return { ms: Date.now() - t0, learned: g.terms.filter(x => x.word && x.word.length >= 3 && ask.toLowerCase().includes(x.word.toLowerCase().replace(/(iest|est|ier|er)$/, '')) && !read(x.word)) /* the local table wins where it knows the word */.map(x => ({ word: x.word, sig: x.sig, dir: x.dir === 'high' ? 1 : -1 })), match: g.match, out: j.usage && j.usage.completion_tokens };
}

if (process.argv.includes('--gloss') && import.meta.url === 'file://' + process.argv[1]) {
  const a = process.argv.slice(2).filter(x => x !== '--gloss'), i = a.indexOf('--items'), items = JSON.parse(fs.readFileSync(a[i + 1])); a.splice(i, 2);
  const { reason } = await import('./signals.mjs');
  for (const q of a) { const loc = reason(q, items); const g = await gloss(q); const r = reason(q, items, g.learned);
    console.log(String(g.ms).padStart(5) + ' ms ' + JSON.stringify(q).padEnd(34) + ' learned ' + JSON.stringify(g.learned.map(l => l.word + '→' + l.sig + (l.dir > 0 ? '+' : '-'))) + (g.match ? ' match "' + g.match + '"' : '') + ' (' + g.out + ' tok)\n' + ' '.repeat(42) + '→ ' + (r ? r.reply : '—') + (loc ? '   [local alone: ' + loc.reply + ']' : '')); }
  process.exit(0);
}
if (import.meta.url === 'file://' + process.argv[1]) {
  const a = process.argv.slice(2), opt = k => { const i = a.indexOf(k); if (i < 0) return null; const v = a[i + 1]; a.splice(i, 2); return v; };
  const items = JSON.parse(fs.readFileSync(opt('--items'))), model = opt('--model') || 'qwen3-4b-instruct-2507-mlx';
  for (const q of a) { const o = await call(q, items, { model }); const loc = read(q) ? run(read(q), items) : null;
    console.log(String(o.ms).padStart(5) + ' ms ' + JSON.stringify(q).padEnd(32) + ' model: ' + o.reply + '  ' + JSON.stringify(o.ans.steps) + '\n' + ' '.repeat(42) + 'local: ' + (loc ? loc.reply : '—')); }
}
