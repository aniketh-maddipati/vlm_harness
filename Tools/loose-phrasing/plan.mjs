// The plan reader (owner's split, 2026-12-02): any ask → a plan of filters on what Lumina already measures (time,
// camera, lens, focus, exposure, sky, decided, stacks), order and count, the action, and a free-text CONTENT phrase
// passed through as written for vision-router's index to match. Content is never checked against the shoot's words,
// so the line is no narrower than what the photos show. Format: side-session-notes ask-plan-format.md.
//   node plan.mjs [name]      → results/plan-<name>.jsonl over the 96 eval phrasings (Qwen3-4B, LM Studio)
//   node plan.mjs off         → the model-off plan (the grammar's own read; seen and unread words become content)
import {A, CTX, EVAL, ITEMS} from './lib.mjs';
import {GLOSS} from './prompt.mjs';
import {writeFileSync} from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname;
const MODEL = process.env.MODEL || 'qwen3-4b-instruct-2507-mlx';
const reads = w => { try { return A.parse(w + ' ', CTX).st.unknown.length === 0; } catch (_) { return false; } };

export function vocab(ctx = CTX) {
  const days = (ctx.dayHas && ctx.dayHas.length ? ctx.dayHas : Array.from({length: ctx.days || 0}, (_, i) => i + 1)).map(d => {
    if (ctx.day0 == null) return {w: 'day ' + d, label: 'day ' + d};
    const t = new Date(ctx.day0); t.setDate(t.getDate() + d - 1);
    return {w: 'day ' + d, label: 'day ' + d + ' (' + t.toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'}).replace(',', '') + ')'}; });
  const Q = ['sharp', 'soft', 'in focus', 'focus missed', 'blown', 'fixable', 'gone', 'blue sky', 'grey sky', 'white sky', 'warm sky', 'eyes shut', 'eyes open', 'retakes', 'dark', 'bright', 'vertical', 'horizontal', 'legible', 'people', 'sky', 'read'];
  return {days, parts: ['morning', 'midday', 'afternoon', 'evening', 'night'], bodies: ctx.bodies || [], lenses: ctx.lenses || [], cards: ctx.sources || [],
    read: (ctx.read || []).slice(0, 60), quality: Q.filter(reads),
    orders: ['sharpest first', 'rank by focus', 'in time order', 'newest first', 'best match first'], groups: ['by day', 'by camera', 'by lens', 'by source', 'by similar'],
    actions: ['show', 'keep', 'drop', 'best', 'best of each burst', 'pick one', 'brighter', 'darker', 'warmer', 'cooler', 'punchier', 'flatter', 'in or out', 'lock rows']};
}
export const SLOTS = ['says', 'day', 'part', 'after', 'before', 'around', 'camera', 'lens', 'card', 'quality', 'not quality',
  'decided', 'kind', 'where', 'first', 'last', 'order', 'group', 'action', 'count'];
export function schema() {
  const chip = {type: 'object', additionalProperties: false, required: ['slot', 'value'], properties: {slot: {type: 'string', enum: SLOTS}, value: {type: 'string'}}};
  const step = {type: 'object', additionalProperties: false, required: ['content', 'without', 'chips'], properties: {content: {type: 'string'}, without: {type: 'string'}, chips: {type: 'array', items: chip}}};
  return {type: 'object', additionalProperties: false, required: ['request', 'steps', 'cant'], properties: {
    request: {type: 'string', enum: ['do', 'question', 'chat', 'unclear']}, steps: {type: 'array', items: step}, cant: {type: 'array', items: {type: 'string'}}}};
}
const S = (content, chips = [], without = '') => ({content, without, chips: chips.map(([slot, value]) => ({slot, value}))});
const EX = [
  ['hide the clips', {request: 'do', steps: [S('', [['kind', 'clips']])], cant: []}],
  ['cars, sharpest first', {request: 'do', steps: [S('cars', [['order', 'sharpest first']])], cant: []}],
  ['buildings lit up at night', {request: 'do', steps: [S('buildings lit up', [['part', 'night']])], cant: []}],
  ['the 2 best evening shots of people', {request: 'do', steps: [S('', [['part', 'evening'], ['quality', 'people'], ['action', 'best'], ['count', '2']])], cant: []}],
  ['harbour views but no boats, between noon and 1', {request: 'do', steps: [S('harbour views', [['after', '12:00'], ['before', '13:00']], 'boats')], cant: []}],
  ['group the near-identical shots and let me take one from each', {request: 'do', steps: [S('', [['group', 'by similar']]), S('', [['action', 'pick one']])], cant: []}],
  ['give the evening ones a bit more light', {request: 'do', steps: [S('', [['part', 'evening'], ['action', 'brighter']])], cant: []}],
  ['the misty mountain ones that came out soft', {request: 'do', steps: [S('misty mountains', [['quality', 'soft']])], cant: []}],
  ['frames shot by my friend Tom', {request: 'do', steps: [], cant: ['shot by Tom']}],
  ['Tom laughing', {request: 'do', steps: [S('Tom laughing')], cant: []}],
  ['what shutter speed should I use', {request: 'question', steps: [], cant: ['a question']}],
  ['print the good ones', {request: 'do', steps: [], cant: ['print']}],
  ['tell me a story about this trip', {request: 'chat', steps: [], cant: ['not about photos']}],
  ['which shots came out too dark?', {request: 'do', steps: [S('', [['quality', 'dark']])], cant: []}],
  ['anything before 8 on the first day', {request: 'do', steps: [S('', [['day', 'day 1'], ['before', '08:00']])], cant: []}],
  ['the last 5 frames, newest first', {request: 'do', steps: [S('', [['last', '5'], ['order', 'newest first']])], cant: []}],
  ['keep the sharp ones of the red car', {request: 'do', steps: [S('the red car', [['quality', 'sharp'], ['action', 'keep']])], cant: []}],
  ['who is that in the red coat', {request: 'question', steps: [], cant: ['a question']}],
  // A14 (2026-12-02 live): "which of these have…" is a question (Tests/web/ask-plan.mjs), never a find and never a continuation of what is showing
  ['which of these have boats', {request: 'question', steps: [], cant: ['a question']}],
  ['not the tower', {request: 'do', steps: [S('', [], 'the tower')], cant: []}]];
export function system(V) {
  return `You read a photographer's request in Lumina, a photo culling app, and fill a plan. You never answer in words.
request: "do" when it asks to find, sort, group, mark or adjust photos — including a quality find ("which ones are soft?", "any that came out dark?",
"the ones where…"); "question" when it asks for a fact, a name, a count or advice (who is, why, how many, what should I…), or asks which photos HAVE a thing
("which of these have…?", "do any have…?", "which ones have…?") — even as a follow-up while something is already showing: that is a question, not a plan and not a continuation;
"chat" for anything not about these photos (a joke, a caption, the weather, posting); "unclear" when you cannot tell. Only "do" has steps.
steps: one per thing to do in turn ("then"); each acts on what the one before left. A step has:
- content: what the photos SHOW (things, places, people by name, scenes, moods), copied from the request in its own words, short.
  Leave out words you put in chips. Empty when the request names nothing seen. Never translate it into other words.
- without: what the photos must NOT show, copied from the request in its own words, or empty. Never translate into other words or expand into synonyms
  (tower stays "tower" / "the tower", never skyscraper, clock tower, building, or an "or" list).
- chips: what Lumina measures itself, {slot, value}, the value exactly one of the slot's words:
  - says (a word read on a sign in the photo): ${V.read.join(', ') || 'none'}
  - day: ${V.days.map(d => d.label).join(', ') || 'none'} (a weekday or date is the day it fell on; one not here → cant) · part: ${V.parts.join(', ')}
  - after (later than), before (earlier than), around (near that time): HH:MM 24 h · first: N earliest · last: N latest
  - camera: ${V.bodies.join(', ') || 'none'} · lens: ${V.lenses.join(', ') || 'none'} · card: ${V.cards.join(', ') || 'none'}
  - quality / not quality: ${V.quality.join(', ')}
  - decided: kept, unkept · kind: photos, clips, raw, jpeg, phone · where: this row, this stack, selected
  - order (sorts, keeps every photo): ${V.orders.join(', ')} · group (rows): ${V.groups.join(', ')}
  - action: ${V.actions.join(', ')} — keep / drop / best / a look only when the request asks to keep, reject, choose or change the look;
    count: N for best ("best 5", "top 10", "the single best" = 1)
cant: each part that is neither something seen nor a chip (an action Lumina can't do, who took a photo), 1-4 words.
Examples:
${EX.map(([s, f]) => s + ' → ' + JSON.stringify(f)).join('\n')}

${GLOSS.replace(/the words above/g, 'the chips\' words')}`;
}
// The plan, chips written as the line's own words (the page's filters run them); content and without stay as written.
export const CONTENT_KINDS = new Set(['tag', 'scene']);
// everyday word → the line's word, from the glossary ("soft ← blurry, mushy, out of focus"): a content or without
// phrase that only says what a chip measures is that chip, not a search (it would narrow twice, or not at all)
const EVERYDAY = (() => { const m = new Map();
  for (const seg of GLOSS.split('\n').slice(1).join(' · ').split(/\s+·\s+/)) { const [to, from] = seg.split(/\s*←\s*/); if (!from) continue;
    for (const f of from.replace(/\([^)]*\)/g, '').split(/\s*,\s*/)) if (f.trim()) m.set(f.trim().toLowerCase(), to.trim()); }
  return m; })();
const GENERIC = new Set(['shots', 'shot', 'stuff', 'ones', 'one', 'photos', 'photo', 'pics', 'pictures', 'frames', 'images', 'the', 'a', 'an', 'or', 'and', 'with', 'of', 'in', 'from', 'that', 'are', 'were', 'very', 'really', 'all', 'any', 'already', 'i', 'my', 'skies', 'sky', 'highlights']);
// the line words a phrase means, if every word of it is a line word, an everyday word for one, or generic; else null
function lineWords(phrase, Q) {
  let rest = ' ' + phrase.toLowerCase().replace(/[^\p{L}\p{N}:' -]+/gu, ' ') + ' '; const got = [];
  const known = [...EVERYDAY.keys(), ...Q.keys(), 'kept', 'unkept', 'keepers', 'morning', 'midday', 'afternoon', 'evening', 'night'].sort((a, b) => b.length - a.length);
  for (const k of known) { const re = new RegExp(' ' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' ', 'g'); if (re.test(rest)) { got.push(EVERYDAY.get(k) || Q.get(k) || k); rest = rest.replace(re, ' '); } }
  const left = rest.split(/\s+/).filter(w => w && !GENERIC.has(w));
  return left.length ? null : got; }
export function compile(form, V, say = '') {
  if (!form || form.request !== 'do') return {request: form ? form.request : 'unclear', steps: [], left: (form && form.cant) || [], source: 'model'};
  const lc = xs => new Map(xs.map(x => [String(x).toLowerCase(), x])), L = {says: lc(V.read), day: lc(V.days.map(d => d.w)), part: lc(V.parts),
    camera: lc(V.bodies), lens: lc(V.lenses), card: lc(V.cards), quality: lc(V.quality), decided: lc(['kept', 'unkept']), kind: lc(['photos', 'clips', 'raw', 'jpeg', 'phone']),
    where: lc(['this row', 'this stack', 'selected']), order: lc(V.orders), group: lc(V.groups), action: lc(V.actions)};
  L['not quality'] = L.quality;
  const steps = [], left = (form.cant || []).map(String);
  for (const s of form.steps || []) {
    const by = {}; let n = null, fl = null;
    for (const c of s.chips || []) { const v = String(c.value || '').trim(), k = c.slot;
      if (k === 'after' || k === 'before' || k === 'around') { const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(v); if (m) (by[k] = by[k] || []).push(m[1] + ':' + (m[2] || '00')); else if (v) left.push(v); continue; }
      if (k === 'count') { if (/^\d+$/.test(v)) n = +v; continue; }
      if (k === 'first' || k === 'last') { fl = k + ' ' + (/^\d+$/.test(v) ? v : '1'); continue; }
      const hit = L[k] && L[k].get(v.toLowerCase()); if (hit) (by[k] = by[k] || []).push(hit); else if (v) left.push(v); }
    const w = [], one = k => (by[k] || [])[0], or = k => (by[k] || []).join(' or ');
    for (const k of ['kind', 'where', 'decided']) if (one(k)) w.push(one(k));
    for (const k of ['day', 'part', 'camera', 'lens', 'card']) if (or(k)) w.push(or(k));
    for (const k of ['after', 'before', 'around']) if (one(k)) w.push(k + ' ' + one(k));
    for (const t of by.says || []) w.push('says ' + t);
    for (const t of by.quality || []) w.push(t); for (const t of by['not quality'] || []) w.push('not ' + t);
    let content = String(s.content || '').trim(), without = String(s.without || '').trim();
    // content that only says what a chip measures (people, "gloomy sky", "night shots") is that chip; without likewise is "not X"
    const line0 = w.join(' ').toLowerCase(), measured = x => { try { return A.parse(x + ' ', CTX).st.unknown.length === 0; } catch (_) { return false; } };
    if (content) { const lw = lineWords(content, L.quality); if (lw && lw.every(measured)) { for (const x of lw) if (!line0.includes(x.toLowerCase())) w.push(x); content = ''; } }
    if (without) { const lw = lineWords(without, L.quality); if (lw && lw.every(x => measured('not ' + x))) { for (const x of lw) w.push(x === 'kept' || x === 'keepers' ? 'unkept' : 'not ' + x); without = ''; } }
    if (fl) w.push(fl); if (one('group')) w.push(one('group'));
    const ord = one('order'), a = one('action');
    if (ord && ord !== 'best match first') w.push(ord);
    if (a === 'best') w.push('best' + (n ? ' ' + n : '')); else if (a && a !== 'show') w.push(a);
    content = visible(content); without = visible(without);
    if (!w.length && !content && !without) continue;
    // the time of day stays in the content as written ("buildings lit up at night"): it helps the image match
    // (vision-router: best 0.52 → 0.70) and the part-of-day filter has already run
    if (content && by.part) { const m = say.match(new RegExp('\\b(?:at|in the|by|during the)\\s+(?:' + by.part.join('|') + ')\\b', 'i')); if (m && !content.toLowerCase().includes(m[0].toLowerCase())) content += ' ' + m[0]; }
    steps.push({line: w.join(' '), content: content || null, look: null, without: without || null, order: ord === 'best match first' ? 'content' : null});
  }
  // a thing the line itself reads as seen in this shoot ("clock tower" is a tag here) that the model left out of every
  // step is put back into the content: a dropped thing would widen the set without a word
  if (say && steps.length) { let st0 = null; try { st0 = A.parse(say + ' ', CTX).st; } catch (_) {}
    const all = steps.map(x => (x.content || '') + ' ' + (x.without || '') + ' ' + x.line).join(' ').toLowerCase();
    for (const c of (st0 ? st0.scope : []).filter(c => CONTENT_KINDS.has(c.k) && !c.or)) { const v = String(c.v).toLowerCase();
      if (!all.includes(v) && say.toLowerCase().includes(v)) { const t = steps.find(x => x.content) || steps[0]; t.content = t.content ? t.content + ' with ' + c.v : String(c.v); } } }
  return {request: 'do', steps, left: [...new Set(left)], source: 'model'};
}
// Model off: the grammar's own read; what it reads as a seen thing, and every word it can't read, becomes content.
const FILL = new Set(['the', 'a', 'an', 'of', 'on', 'in', 'with', 'and', 'ones', 'one', 'stuff', 'shots', 'shot', 'only', 'just', 'me', 'my', 'photos', 'photo', 'pics', 'show', 'from', 'to', 'some', 'any', 'all', 'that', 'those', 'these', 'are', 'is', 'where', 'which', 'frames', 'please', 'get', 'find', 'give', 'i', 'want', 'see', 'pictures', 'images', 'for', 'at', 'by', 'it', 'them', 'there', 'what', 'have', 'has', 'can', 'you', 'let', 'em']);
export function offline(say, ctx = CTX) {
  let st; try { st = A.parse(say + ' ', ctx).st; } catch (_) { return {request: 'unclear', steps: [], left: [], source: 'line'}; }
  const unk = new Set((st.unknown || []).map(w => String(w).toLowerCase())), seenV = st.scope.filter(c => CONTENT_KINDS.has(c.k)).map(c => String(c.v).toLowerCase());
  const ws = say.toLowerCase().replace(/[^\p{L}\p{N}:\s'-]+/gu, ' ').split(/\s+/).filter(Boolean);
  // the whole phrase goes to the image match, not the words left over (vision-router: fragments like "fronts", "hour"
  // were declined where the whole phrase is found); only when something in it is unread or seen
  const content = ws.some(w => (unk.has(w) || seenV.includes(w)) && !FILL.has(w)) ? say.trim() : '';
  const rest = ws.filter(w => !unk.has(w) && !seenV.includes(w)).join(' ');
  let line = ''; try { const r = A.parse(rest + ' ', ctx).st; if (!r.unknown.length && (r.scope.some(c => !CONTENT_KINDS.has(c.k) && !(c.k === 'where' && c.v === 'all') && !(c.k === 'kind' && c.v === 'photo')) || Object.keys(r.arr || {}).length || (r.verb && r.verb.k !== 'show'))) line = rest; } catch (_) {}
  return {request: 'do', steps: line || content ? [{line, content: content || null, without: null, order: null}] : [], left: [], source: 'line'};
}
// A look for a name (vision-router: "Kyoto Tower" alone 9 right of 107 kept; with a look 18 of 21): one narrow question,
// asked only when the content has a capitalised word past the request's first, so the plan's own prompt stays as it was.
// vision-router (0d6db585): a wrong look costs more than none; a name the index already knows (a tag or subject) is matched
// on its tags, so a look goes only to names the shoot's index lacks
export const needsLook = (content, say, items = ITEMS) => { if (!named(content, say)) return false;
  const name = content.toLowerCase().replace(/^the\s+/, '').replace(/\s+at\s+(?:night|morning|evening|dusk|dawn)$/, '').trim();
  return items.filter(it => (it.tags || []).some(t => String(t).toLowerCase() === name)).length < 5; };
// content as the visible thing alone (vision-router: its 4B check says no to "coffee stops essay", "day 1 people"):
// generic and filler words, day numbers, counts and words the line measures itself (sharp, kept, blown) go; what a
// photo shows stays, the time of day included ("at night")
export function visible(content, ctx = CTX) {
  const ws = String(content || '').split(/\s+/).filter(Boolean), out = [];
  for (let i = 0; i < ws.length; i++) { const w = ws[i], lw = w.toLowerCase().replace(/[^\p{L}\p{N}'-]/gu, '');
    if (!lw || GENERIC.has(lw) && !['the', 'of', 'in', 'with', 'and', 'or', 'a', 'an'].includes(lw) || /^\d+$/.test(lw)) continue;
    if (lw === 'day' && /^\d+$/.test(ws[i + 1] || '')) { i++; continue; }
    let st = null; try { st = A.parse(lw + ' ', ctx).st; } catch (_) {}
    if (st && !st.unknown.length && st.scope.length && st.scope.every(c => !CONTENT_KINDS.has(c.k) && !['part', 'has'].includes(c.k))) continue;
    if (st && !st.unknown.length && !st.scope.length && st.verb && st.verb.k !== 'show') continue;
    out.push(w); }
  return out.join(' ').replace(/\s+(?:for|from|to)\s+(?:a|an|the)?\s*$/i, '').replace(/^(?:(?:the|of|in|with|and|or|a|an)\s+)+|(?:\s+(?:the|of|in|with|and|or|a|an))+$/gi, '').trim();
}
export const named = (content, say) => (say.match(/[\p{L}][\p{L}'’-]*/gu) || []).some((w, i) => i > 0 && /^\p{Lu}/u.test(w) && w !== 'I' && content.includes(w));
export async function askLook(content, shoot = '') {
  const sys = `You describe how a named place, landmark, building, shop or sign looks in a photo, in plain visual words (8-15 words):
shapes, materials, colours, setting, as it would appear in THIS shoot. No names in the description. A person, or a name you don't know: answer with an empty look.${shoot ? `
This shoot's photos show: ${shoot}. Describe it as these photos would show it (their place, time of day, light).` : ''}
Big Ben → {"look": "a tall gothic stone clock tower beside a river and a long parliament building"}
my friend Tom → {"look": ""}`;
  const body = {model: MODEL, temperature: 0, max_tokens: 60, messages: [{role: 'system', content: sys}, {role: 'user', content}],
    response_format: {type: 'json_schema', json_schema: {name: 'look', strict: true, schema: {type: 'object', additionalProperties: false, required: ['look'], properties: {look: {type: 'string'}}}}}};
  const r = await fetch('http://127.0.0.1:1234/v1/chat/completions', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
  const j = await r.json(); return j.choices ? String(JSON.parse(j.choices[0].message.content).look || '').trim() : '';
}
// Moves on whatever is on screen (owner: "any result"): read from the words, model or not. broaden / narrow change how
// loose the match is (and, with no content, drop / tighten the last filter); also adds what follows to the view; except
// takes it out ("not these" = the selected photos); like = more like the selected photos. The rest of the phrase, if
// any, is read as usual and is what the move adds or takes out.
const MOVES = [
  ['like', /^(?:show me |find |get )?(?:more|others?|ones?|some) like (?:this|these|that|those|it|them)\b/i],
  ['broaden', /^(?:broaden|widen|loosen|go wider|wider|more of (?:these|them|those)|show more|a bit (?:wider|looser)|less strict|not so strict|relax(?: it)?|more$)\b/i],
  ['narrow', /^(?:narrow(?: (?:it|that|these))?(?: down)?|fewer|tighter|stricter|tighten(?: it| that)?|only the (?:closest|best matches)|just the (?:closest|best matches)|be stricter|less$)\b/i],
  ['also', /^(?:also|and also|plus|include|and|add the)\s+(?:the\s+)?/i],
  ['except', /^(?:not (?:these|those|this|that|them)|except(?: for)?|minus|without|drop these|remove these|take out)\b/i]];
export function move(say) {
  const t = say.trim().replace(/[.!]+$/, '');
  for (const [k, re] of MOVES) { const m = t.match(re); if (m) { const rest = t.slice(m[0].length).replace(/^[\s,:-]+/, '').trim(); return {move: k, rest}; } }
  return null;
}
export async function askPlan(say, V) {
  const body = {model: MODEL, temperature: 0, max_tokens: 500, messages: [{role: 'system', content: system(V)}, {role: 'user', content: say}],
    response_format: {type: 'json_schema', json_schema: {name: 'plan', strict: true, schema: schema()}}};
  const r = await fetch('http://127.0.0.1:1234/v1/chat/completions', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
  const j = await r.json(); if (!j.choices) throw new Error(JSON.stringify(j).slice(0, 300));
  return JSON.parse(j.choices[0].message.content);
}
if (process.argv[1] && process.argv[1].endsWith('plan.mjs')) {
  const name = process.argv[2] || 'qwen', V = vocab(), rows = [];
  if (name === 'recompile') { const {readFileSync} = await import('node:fs'); for (const l of readFileSync(HERE + 'results/plan-qwen.jsonl', 'utf8').trim().split('\n')) { const r = JSON.parse(l); rows.push({...r, plan: compile(r.raw, V, (EVAL.find(i => i.id === r.id) || {}).say || '')}); } }
  else if (name === 'looks') {   // the plan as read (plan-qwen), compiled again, + a look for each content that names something
    const {readFileSync} = await import('node:fs');
    for (const l of readFileSync(HERE + 'results/plan-qwen.jsonl', 'utf8').trim().split('\n')) { const r = JSON.parse(l), say = (EVAL.find(i => i.id === r.id) || {}).say || '';
      const plan = compile(r.raw, V, say); let ms = 0;
      for (const s of plan.steps) if (s.content && needsLook(s.content, say)) { const t = performance.now(); s.look = await askLook(s.content) || null; ms += performance.now() - t; }
      rows.push({...r, plan, lookMs: ms}); }
  } else if (name === 'off') { for (const it of EVAL) rows.push({id: it.id, plan: offline(it.say), ms: 0}); }
  else {
    await askPlan('hide the clips', V);
    for (const it of EVAL) { const t = performance.now(); let raw = null, err;
      try { raw = await askPlan(it.say, V); } catch (e) { err = String(e); }
      rows.push({id: it.id, raw, plan: compile(raw, V, it.say), ms: performance.now() - t, ...(err ? {err} : {})}); process.stdout.write(err ? 'x' : '.'); }
  }
  writeFileSync(HERE + 'results/plan-' + name + '.jsonl', rows.map(r => JSON.stringify(r)).join('\n') + '\n'); console.log('\nwrote results/plan-' + name + '.jsonl');
}
