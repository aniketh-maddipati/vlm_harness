// The two readings, combined: the line rewrite (good at the measured filters) and the plan (says what kind of request
// it is, and carries what the photos show as written). A request the plan reads as a question or chat is declined.
// Otherwise the shown plan is the rewrite's filters + the plan's content; it is shown when both readings mean the same
// filters, offered beside the plan's own when they differ, a maybe when only one has steps, declined when neither does.
//   HALF=held node planagree.mjs <rewrite result> <plan result>
import {EVAL, validate} from './lib.mjs';
import {judge} from './planscore.mjs';
import {A, CTX} from './lib.mjs';
import {CONTENT_KINDS} from './plan.mjs';
import {readFileSync} from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname;
const load = n => Object.fromEntries(readFileSync(HERE + 'results/' + n + '.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)).map(r => [r.id, r]));
const [ra, rb] = process.argv.slice(2), RA = load(ra), RB = load(rb);
const inert = c => !c.not && ((c.k === 'where' && c.v === 'all') || (c.k === 'kind' && c.v === 'photo'));
const fkey = lines => { const t = lines.filter(Boolean).join(' , '); if (!t) return 'none'; try { const st = A.parse(t + ' ', CTX).st;
  return JSON.stringify({scope: st.scope.filter(c => !inert(c) && !CONTENT_KINDS.has(c.k)).map(c => JSON.stringify(c)).sort(), verb: st.verb && st.verb.k !== 'show' ? st.verb : null, arr: st.arr || {}}); } catch (_) { return '?'; } };
const T = {n: 0, 'agree right': 0, 'agree wrong': 0, 'pick has right': 0, 'pick no right': 0, 'maybe right': 0, 'maybe wrong': 0, 'declined clean': 0, silent: 0, unsafe: 0};
for (const it of EVAL) {
  if (process.env.HALF && (EVAL.indexOf(it) % 2) !== (process.env.HALF === 'held' ? 1 : 0)) continue;
  T.n++; const a = validate(RA[it.id].out || {}), p = RB[it.id].plan;
  // the rewrite referees content: a request it read in full, naming nothing seen, leaves nothing for the vision index to search
  let st0 = null; try { st0 = a.steps.length ? A.parse(a.steps.join(' , ') + ' ', CTX).st : null; } catch (_) {}
  const readAll = a.steps.length && !a.cant.length && !(st0 && st0.scope.some(c => CONTENT_KINDS.has(c.k)));
  const content = readAll && !process.env.NOREF ? null : (p.steps || []).map(s => s.content).filter(Boolean).join(' · ') || null, without = readAll && !process.env.NOREF ? null : (p.steps || []).map(s => s.without).filter(Boolean).join(' · ') || null;
  const shown = p.request !== 'do' ? {steps: []} : {steps: a.steps.length || content ? [{line: a.steps.join(' , '), content, without}] : []};
  const js = judge(it, shown), jp = judge(it, p);
  const fa = fkey(a.steps), fp = fkey((p.steps || []).map(s => s.line));
  const sEmpty = !shown.steps.length, pEmpty = !(p.steps || []).length;
  let kind;
  if (sEmpty && pEmpty) kind = js.kind === 'declined clean' ? 'declined clean' : 'silent';
  else if (!sEmpty && !pEmpty && fa === fp) { kind = js.kind === 'right' ? 'agree right' : 'agree wrong'; if (js.unsafe) T.unsafe++; }
  else if (!sEmpty && !pEmpty) kind = js.kind === 'right' || jp.kind === 'right' ? 'pick has right' : 'pick no right';
  else { const j = sEmpty ? jp : js; kind = j.kind === 'right' ? 'maybe right' : 'maybe wrong'; }
  T[kind]++;
  if (process.env.SHOW && kind === process.env.SHOW) console.error(it.say, '→ rewrite', JSON.stringify(a.steps), '| plan', JSON.stringify(p.steps), '| content', content);
}
console.log(ra, '+', rb, JSON.stringify(T));
