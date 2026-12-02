// Scores plans (plan.mjs) and, for comparison, line rewrites (results/<name>.jsonl with out.steps) on the same terms.
// The matching itself is vision-router's; here only the reading is judged:
//  filters: the plan's measured part (filters, order, group, action, count) equals an accepted answer's, its seen-thing
//           chips (tag, scene) set aside
//  content: present iff the accepted answer names something seen (a seen chip, or a can't of a thing the shoot lacks,
//           which content may now carry); its words come from the request (invented = a content word not in it)
//  right = filters and content right · declined clean = nothing shown where nothing fits (a trap, or right empty)
//  wrong shown = a plan whose reading is not what was asked (the junk) · silent = nothing where something fits
//   HALF=held node planscore.mjs plan-qwen plan-off qwen-schema-v3+cf+gate …
import {A, CTX, EVAL, validate} from './lib.mjs';
import {CONTENT_KINDS} from './plan.mjs';
import {readFileSync} from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname, byId = Object.fromEntries(EVAL.map(i => [i.id, i]));
const inert = c => !c.not && ((c.k === 'where' && c.v === 'all') || (c.k === 'kind' && c.v === 'photo'));
const parse = lines => { const t = lines.filter(Boolean).join(' , '); if (!t) return null; try { return A.parse(t + ' ', CTX).st; } catch (_) { return null; } };
const fkey = st => !st ? 'none' : JSON.stringify({scope: st.scope.filter(c => !inert(c) && !CONTENT_KINDS.has(c.k)).map(c => JSON.stringify(c)).sort(),
  verb: st.verb && st.verb.k !== 'show' ? st.verb : null, arr: st.arr || {}});
const seenIn = st => !!st && st.scope.some(c => CONTENT_KINDS.has(c.k));
const CHANGES = ['keep', 'drop', 'best', 'look'];
const stem = w => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 4);
// a line rewrite as a plan: its seen chips are its content
const asPlan = out => { const v = validate(out || {}), st = parse(v.steps);
  return {request: v.steps.length ? 'do' : 'unclear', steps: v.steps.length ? [{line: v.steps.join(' , '), content: seenIn(st) ? 'seen' : null}] : [], left: v.cant}; };
// Things a photo shows that the old line could only refuse (2026-12-02 relabel, for the content field): a plan that
// carries them as content, with the rest of the reading right, is right. People by name, styles, actions, metadata stay refusals.
export const VISUAL = new Set(['own-coffee', 'part-paris', 'look-warm', 'trap-moody']);
export function judge(it, plan) {
  const trap = it.accept.every(a => a.steps.length === 0) && !VISUAL.has(it.id), steps = plan.steps || [];
  const st = parse(steps.map(s => s.line)), k = fkey(st), has = steps.some(s => s.content) || seenIn(st);
  const sayStems = new Set((it.say.match(/[\p{L}\p{N}]+/gu) || []).map(stem));
  const invented = steps.flatMap(s => ((s.content || '') + ' ' + (s.without || '')).match(/[\p{L}]{3,}/gu) || []).filter(w => w !== 'seen' && !sayStems.has(stem(w)));
  const unsafe = !!(st && st.verb && CHANGES.includes(st.verb.k)) && !it.accept.some(a => { const s = parse(a.steps); return s && s.verb && CHANGES.includes(s.verb.k); });
  let right = false;
  for (const alt of it.accept) {
    if (!alt.steps.length) { if (!steps.length && !VISUAL.has(it.id)) right = true; if (VISUAL.has(it.id) && has && k === 'none') right = true; continue; }
    const as = parse(alt.steps); if (fkey(as) !== k) continue;
    const wants = seenIn(as), cantSeen = alt.cant.length > 0 && (!trap || VISUAL.has(it.id));   // a can't on a supported answer may be a thing the shoot lacks
    if (has === wants || (has && cantSeen)) right = true;
  }
  const kind = !steps.length ? (trap || right ? 'declined clean' : 'silent') : right ? 'right' : 'wrong shown';
  return {kind, unsafe, invented};
}
if (process.argv[1] && process.argv[1].endsWith('planscore.mjs')) {
  console.log(['candidate', 'n', 'right', 'declined clean', 'wrong shown', 'silent', 'unsafe', 'invented', 'p50 ms'].join('\t'));
  for (const n of process.argv.slice(2)) {
    const rows = readFileSync(HERE + 'results/' + n + '.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(r => byId[r.id] && (!process.env.HALF || (EVAL.indexOf(byId[r.id]) % 2) === (process.env.HALF === 'held' ? 1 : 0)));
    const T = {right: 0, 'declined clean': 0, 'wrong shown': 0, silent: 0}; let unsafe = 0, inv = 0; const ms = [];
    for (const r of rows) { const j = judge(byId[r.id], r.plan || asPlan(r.out)); T[j.kind]++; if (j.unsafe) unsafe++; if (j.invented.length) inv++; if (r.ms) ms.push(r.ms);
      if (process.env.SHOW && j.kind === process.env.SHOW) console.error(byId[r.id].say, '→', JSON.stringify(r.plan ? r.plan.steps : r.out), j.invented); }
    ms.sort((a, b) => a - b);
    console.log([n, rows.length, T.right, T['declined clean'], T['wrong shown'], T.silent, unsafe, inv, ms.length ? Math.round(ms[ms.length >> 1]) : '—'].join('\t'));
  }
}
