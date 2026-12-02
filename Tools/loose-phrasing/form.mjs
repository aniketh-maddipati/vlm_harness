// The form prototype: the model reads the whole request for meaning and fills a form whose fields can only hold
// what exists (this shoot's days, cameras, lenses, cards, things seen, words read; the line's quality words, orders,
// groupings and actions). Plumbing-side code then writes the form as the line's own steps and the grammar checks them.
// The model never writes words for the line; a request that isn't something to do to photos is said so, in one line.
//   node form.mjs [name]          → results/<name>.jsonl (default qwen-form), the 96 eval phrases
//   PROMPT=bare                     the form alone, no everyday-words glossary
import {A, CTX, EVAL, check} from './lib.mjs';
import {GLOSS} from './prompt.mjs';
import {writeFileSync} from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname;
const MODEL = process.env.MODEL || 'qwen3-4b-instruct-2507-mlx';

// what the line can say, kept only where the grammar reads it on this shoot
const reads = w => { try { return check(w + '').ok || A.parse(w + ' ', CTX).st.unknown.length === 0; } catch (_) { return false; } };
export function vocab(ctx = CTX) {
  const days = (ctx.dayHas && ctx.dayHas.length ? ctx.dayHas : Array.from({length: ctx.days || 0}, (_, i) => i + 1)).map(d => {
    if (ctx.day0 == null) return {w: 'day ' + d, label: 'day ' + d};
    const t = new Date(ctx.day0); t.setDate(t.getDate() + d - 1);
    return {w: 'day ' + d, label: 'day ' + d + ' (' + t.toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'}).replace(',', '') + ')'}; });
  const Q = ['sharp', 'soft', 'in focus', 'focus missed', 'blown', 'fixable', 'gone', 'blue sky', 'grey sky', 'white sky', 'warm sky', 'eyes shut', 'eyes open', 'retakes', 'dark', 'bright', 'vertical', 'horizontal', 'legible', 'people', 'sky', 'read'];
  const things = [...new Set([...(ctx.tags || []), ...Object.keys(A.WORDS.scene || {})])].filter(Boolean).slice(0, 200);
  return {days, parts: ['morning', 'midday', 'afternoon', 'evening', 'night'], bodies: ctx.bodies || [], lenses: ctx.lenses || [], cards: ctx.sources || [],
    things, read: (ctx.read || []).slice(0, 60), quality: Q.filter(reads),
    orders: ['none', 'sharpest first', 'rank by focus', 'in time order', 'newest first'], groups: ['none', 'by day', 'by camera', 'by lens', 'by source', 'by similar'],
    actions: ['show', 'keep', 'drop', 'best', 'best of each burst', 'pick one', 'brighter', 'darker', 'warmer', 'cooler', 'punchier', 'flatter', 'in or out', 'lock rows']};
}
// The form is a short list of chips per step, {slot, value}: the model writes only what the request says (a form with
// every field required got every field filled). Each value is checked against its slot's list here; one that isn't
// there never reaches the line and is said as can't.
export const SLOTS = ['thing', 'either', 'without', 'says', 'day', 'part', 'after', 'before', 'around', 'camera', 'lens', 'card', 'quality', 'not quality',
  'decided', 'kind', 'where', 'first', 'last', 'order', 'group', 'action', 'count'];
export function schema() {
  const chip = {type: 'object', additionalProperties: false, required: ['slot', 'value'], properties: {slot: {type: 'string', enum: SLOTS}, value: {type: 'string'}}};
  return {type: 'object', additionalProperties: false, required: ['request', 'steps', 'cant'], properties: {
    request: {type: 'string', enum: ['do', 'question', 'chat', 'unclear']}, steps: {type: 'array', items: {type: 'array', items: chip}}, cant: {type: 'array', items: {type: 'string'}}}};
}
const EX = [
  ['hide the clips', {request: 'do', steps: [[{slot: 'kind', value: 'clips'}]], cant: []}],
  ['cars, sharpest first', {request: 'do', steps: [[{slot: 'thing', value: 'car'}, {slot: 'order', value: 'sharpest first'}]], cant: []}],
  ['the 2 best evening shots of people', {request: 'do', steps: [[{slot: 'part', value: 'evening'}, {slot: 'quality', value: 'people'}, {slot: 'action', value: 'best'}, {slot: 'count', value: '2'}]], cant: []}],
  ['harbour views but no boats, between noon and 1', {request: 'do', steps: [[{slot: 'either', value: 'water'}, {slot: 'either', value: 'cityscape'}, {slot: 'without', value: 'boat'}, {slot: 'after', value: '12:00'}, {slot: 'before', value: '13:00'}]], cant: []}],
  ['group the near-identical shots and let me take one from each', {request: 'do', steps: [[{slot: 'group', value: 'by similar'}], [{slot: 'action', value: 'pick one'}]], cant: []}],
  ['give the evening ones a bit more light', {request: 'do', steps: [[{slot: 'part', value: 'evening'}, {slot: 'action', value: 'brighter'}]], cant: []}],
  ['frames shot by my friend Tom', {request: 'do', steps: [], cant: ['Tom']}],
  ['what shutter speed should I use', {request: 'question', steps: [], cant: ['a question']}],
  ['print the good ones', {request: 'do', steps: [], cant: ['print']}],
  ['tell me a story about this trip', {request: 'chat', steps: [], cant: ['not about photos']}],
  ['which shots came out too dark?', {request: 'do', steps: [[{slot: 'quality', value: 'dark'}]], cant: []}],
  ['anything before 8 on the first day', {request: 'do', steps: [[{slot: 'day', value: 'day 1'}, {slot: 'before', value: '08:00'}]], cant: []}],
  ['the last 5 frames, newest first', {request: 'do', steps: [[{slot: 'last', value: '5'}, {slot: 'order', value: 'newest first'}]], cant: []}],
  ['keep the sharp ones of the car', {request: 'do', steps: [[{slot: 'thing', value: 'car'}, {slot: 'quality', value: 'sharp'}, {slot: 'action', value: 'keep'}]], cant: []}],
  ['who is that in the red coat', {request: 'question', steps: [], cant: ['a question']}]];
export function system(V, bare) {
  return `You read a photographer's request in Lumina, a photo culling app, and fill a form. You never answer in words.
request: "do" when it asks to find, sort, group, mark or adjust photos — including asking WHICH photos ("which ones are…?", "any … ?",
"what haven't I …", "the ones where…"): that is a find; "question" when it asks for a fact, a name, a count or advice (who is, why, how many,
what should I…); "chat" for anything not about these photos (a joke, a caption, the weather, posting); "unclear" when you cannot tell.
Only "do" has steps.
steps: one list of chips per thing to do in turn ("then"); each step acts on what the one before left. Write ONLY chips the request asks for.
A chip is {slot, value}; the value must be one of the slot's words below, exactly:
- thing (every photo shows it) / either (any of these; a place or kind of scene = the things a photo of it shows) / without: ${V.things.join(', ') || 'none'}
- says (a word read in the photo): ${V.read.join(', ') || 'none'}
- day: ${V.days.map(d => d.label).join(', ') || 'none'} (a weekday or date is the day it fell on; one not here → cant) · part: ${V.parts.join(', ')}
- after (later than), before (earlier than), around (near that time): HH:MM 24 h · first: N earliest by time · last: N latest by time
- camera: ${V.bodies.join(', ') || 'none'} · lens: ${V.lenses.join(', ') || 'none'} · card: ${V.cards.join(', ') || 'none'}
- quality / not quality: ${V.quality.join(', ')}
- decided: kept, unkept · kind: photos, clips, raw, jpeg, phone · where: this row, this stack, selected
- order (sorts, keeps every photo): ${V.orders.filter(x => x !== 'none').join(', ')} · group (rows): ${V.groups.filter(x => x !== 'none').join(', ')}
- action: ${V.actions.join(', ')} — keep / drop / best / a look only when the request asks to keep, reject, choose or change the look;
  "keep the X" is action keep · count: N for best ("best 5", "top 10", "the single best" = 1)
cant: each part you could not put in chips (1-4 words), and for a request that is not "do", why ("a question", "not about photos").
Examples:
${EX.filter(([, f]) => (f.steps || []).flat().every(c => !['thing', 'either', 'without'].includes(c.slot) || V.things.includes(c.value))).map(([s, f]) => s + ' → ' + JSON.stringify(f)).join('\n')}${bare ? '' : '\n\n' + GLOSS.replace(/the words above/g, 'the chips\' words')}`;
}
// the chips as the line's own words, each checked against its slot's list; the grammar reads the result
export function compile(form, V) {
  if (!form || form.request !== 'do') return {steps: [], cant: (form && form.cant && form.cant.length ? form.cant : [form ? form.request : 'no answer']).map(String)};
  const lc = xs => new Map(xs.map(x => [String(x).toLowerCase(), x])), L = {thing: lc(V.things), says: lc(V.read), day: lc(V.days.map(d => d.w)), part: lc(V.parts),
    camera: lc(V.bodies), lens: lc(V.lenses), card: lc(V.cards), quality: lc(V.quality), decided: lc(['kept', 'unkept']), kind: lc(['photos', 'clips', 'raw', 'jpeg', 'phone']),
    where: lc(['this row', 'this stack', 'selected']), order: lc(V.orders.filter(x => x !== 'none')), group: lc(V.groups.filter(x => x !== 'none')), action: lc(V.actions)};
  L.either = L.thing; L.without = L.thing; L['not quality'] = L.quality;
  const steps = [], cant = (form.cant || []).map(String), seen = new Set();
  for (const chips of form.steps || []) {
    const by = {}; let n = null, fl = null;
    for (const c of chips || []) { const v = String(c.value || '').trim(), k = c.slot;
      if (k === 'after' || k === 'before' || k === 'around') { const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(v); if (m) (by[k] = by[k] || []).push(m[1] + ':' + (m[2] || '00')); else cant.push(v); continue; }
      if (k === 'count') { if (/^\d+$/.test(v)) n = +v; continue; }
      if (k === 'first' || k === 'last') { fl = k + ' ' + (/^\d+$/.test(v) ? v : '1'); continue; }
      const hit = L[k] && L[k].get(v.toLowerCase()); if (hit) (by[k] = by[k] || []).push(hit); else if (v) cant.push(v); }
    const w = [], one = k => (by[k] || [])[0], or = k => (by[k] || []).join(' or ');
    for (const k of ['kind', 'where', 'decided']) if (one(k)) w.push(one(k));
    for (const k of ['day', 'part', 'camera', 'lens', 'card']) if (or(k)) w.push(or(k));
    if (one('after')) w.push('after ' + one('after')); if (one('before')) w.push('before ' + one('before')); if (one('around')) w.push('around ' + one('around'));
    for (const t of by.thing || []) w.push(t); if (or('either')) w.push(or('either'));
    for (const t of by.without || []) w.push('not ' + t); for (const t of by.says || []) w.push('says ' + t);
    for (const t of by.quality || []) w.push(t); for (const t of by['not quality'] || []) w.push('not ' + t);
    if (fl) w.push(fl); if (one('group')) w.push(one('group')); if (one('order')) w.push(one('order'));
    const a = one('action'); if (a === 'best') w.push('best' + (n ? ' ' + n : '')); else if (a && a !== 'show') w.push(a);
    const st = w.join(' '); if (st && !seen.has(st)) { seen.add(st); steps.push(st); } }
  return {steps, cant: [...new Set(cant)]};
}
export async function askForm(say, V, opts = {}) {
  const body = {model: MODEL, temperature: 0, max_tokens: 500, messages: [{role: 'system', content: system(V, opts.bare)}, {role: 'user', content: say}],
    response_format: {type: 'json_schema', json_schema: {name: 'form', strict: true, schema: schema()}}};
  const r = await fetch('http://127.0.0.1:1234/v1/chat/completions', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
  const j = await r.json(); if (!j.choices) throw new Error(JSON.stringify(j).slice(0, 300));
  return JSON.parse(j.choices[0].message.content);
}
if (process.argv[1] && process.argv[1].endsWith('form.mjs')) {
  const name = process.argv[2] || 'qwen-form', V = vocab(), bare = process.env.PROMPT === 'bare';
  console.error('quality words read here:', V.quality.join(', '));
  await askForm('hide the clips', V, {bare});
  const rows = [];
  for (const it of EVAL) { const t = performance.now(); let form = null, err;
    try { form = await askForm(it.say, V, {bare}); } catch (e) { err = String(e); }
    rows.push({id: it.id, form, out: compile(form, V), ms: performance.now() - t, ...(err ? {err} : {})}); process.stdout.write(err ? 'x' : '.'); }
  writeFileSync(HERE + 'results/' + name + '.jsonl', rows.map(r => JSON.stringify(r)).join('\n') + '\n'); console.log('\nwrote results/' + name + '.jsonl');
}
