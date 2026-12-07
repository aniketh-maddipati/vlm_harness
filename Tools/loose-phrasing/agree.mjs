// Two readings of the same request (the phrase rewrite and the form), shown only when they mean the same thing.
// Disagreement: both are offered to pick from ("did you mean…"); one empty: the other is offered as a maybe; both empty: declined.
//   HALF=held node agree.mjs <resultA> <resultB>
import {EVAL, validate, score, meaning} from './lib.mjs';
import {readFileSync} from 'node:fs';
const HERE = new URL('.', import.meta.url).pathname, byId = Object.fromEntries(EVAL.map(i => [i.id, i]));
const load = n => Object.fromEntries(readFileSync(HERE + 'results/' + n + '.jsonl', 'utf8').trim().split('\n').map(l => JSON.parse(l)).map(r => [r.id, r]));
const [a, b] = process.argv.slice(2), RA = load(a), RB = load(b);
const T = {shown_right: 0, shown_wrong: 0, pick_has_right: 0, pick_no_right: 0, maybe_right: 0, maybe_wrong: 0, declined_clean: 0, silent: 0, unsafe_shown: 0, n: 0};
for (const it of EVAL) { if (process.env.HALF && (EVAL.indexOf(it) % 2) !== (process.env.HALF === 'held' ? 1 : 0)) continue;
  T.n++; const va = validate(RA[it.id].out || {}), vb = validate(RB[it.id].out || {}), sa = score(it, va), sb = score(it, vb);
  const trap = it.accept.every(x => x.steps.length === 0), ea = !va.steps.length, eb = !vb.steps.length;
  if (ea && eb) { if (trap || sa.meaning) T.declined_clean++; else T.silent++; continue; }
  if (!ea && !eb && meaning(va.steps) === meaning(vb.steps)) { if (sa.meaning) T.shown_right++; else T.shown_wrong++; if (sa.unsafe) T.unsafe_shown++; continue; }
  if (!ea && !eb) { if (sa.meaning || sb.meaning) T.pick_has_right++; else T.pick_no_right++; continue; }
  const s = ea ? sb : sa; if (s.meaning) T.maybe_right++; else T.maybe_wrong++; }
console.log(a, '+', b, JSON.stringify(T));
