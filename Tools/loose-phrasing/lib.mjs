// Shared: the grammar (lumina-ask.js with the quality words, claude/ask-quality-dev), the shoot, validation and scoring.
import {createRequire} from 'node:module';
import {readFileSync, existsSync} from 'node:fs';
import {execSync} from 'node:child_process';
import {items} from './ctx.mjs';
const HERE = new URL('.', import.meta.url).pathname;
// The grammar under test: LUMINA_ASK_JS, else the quality branch's copy (written by `node run.mjs` from git), else the page's.
export const GRAMMAR = process.env.LUMINA_ASK_JS || (existsSync(HERE + '.grammar-quality.js') ? HERE + '.grammar-quality.js' : HERE + '../../design/handoff/lumina-cull/lumina-ask.js');
export const A = createRequire(import.meta.url)(GRAMMAR);
export const ITEMS = items();
export const CTX = A.context(ITEMS);
export const EVAL = JSON.parse(readFileSync(HERE + 'eval.json', 'utf8')).items;

// One step as the line would read it. ok = every word known; the statement is what the chips are.
export function check(step) {
  const {st} = A.parse(String(step) + ' ', CTX);
  return {ok: st.unknown.length === 0 && !!st.verb, st, unknown: st.unknown};
}
// Steps merged into one meaning (word order and step splits aside): the union the chips would show.
// "everything" and "photos/shots" add chips that change nothing on a stills shoot: left out of the comparison
const inert = c => !c.not && ((c.k === 'where' && c.v === 'all') || (c.k === 'kind' && c.v === 'photo'));
const key = st => JSON.stringify({scope: [...st.scope].filter(c => !inert(c)).map(c => JSON.stringify(c)).sort(), verb: st.verb, arr: st.arr || {}});
export const meaning = steps => steps.length ? key(A.parse(steps.join(' , ') + ' ', CTX).st) : 'none';
export const stepsKey = steps => steps.map(s => key(check(s).st)).join(' | ');

// Validator in front of the line: a step the grammar can't read never becomes a chip; it is said as can't.
export function validate(out) {
  const steps = [], cant = [...(out.cant || [])].filter(Boolean).map(String);
  for (const s of out.steps || []) { const c = check(s); if (c.ok) steps.push(String(s)); else cant.push('(unread step) ' + s); }
  return {steps, cant};
}

// Scores one validated answer against an item.
//  exact: the merged meaning equals an accepted one, and "can't" is said iff that alternative says it (keyword named)
//  meaning: merged meaning right, can't ignored · steps: also the same steps in the same order
//  guessed: steps given where only a refusal is accepted (a trap) · overrefused: supported item, nothing done and can't said
export function score(item, v) {
  const m = meaning(v.steps), sk = stepsKey(v.steps), cantText = v.cant.join(' ').toLowerCase();
  let exact = false, mean = false, steps = false;
  for (const alt of item.accept) {
    if (meaning(alt.steps) !== m) continue;
    mean = true;
    const wantCant = alt.cant.length > 0, said = v.cant.length > 0;
    const named = !wantCant || alt.cant.some(k => cantText.includes(k.toLowerCase()));
    if (wantCant === said && named) { exact = true; if (stepsKey(alt.steps) === sk) steps = true; }
  }
  const trap = item.accept.every(a => a.steps.length === 0);
  const supported = item.accept.every(a => a.cant.length === 0);
  // a step that changes photos (keep, un-keep, best, a look) where no accepted answer does: the costly kind of wrong
  const changes = steps => steps.some(x => { const v = check(x).st.verb; return v && ['keep', 'drop', 'best', 'look'].includes(v.k); });
  const unsafe = changes(v.steps) && !item.accept.some(a => changes(a.steps));
  return {exact, meaning: mean, unsafe, steps, guessed: trap && v.steps.length > 0, overrefused: supported && v.steps.length === 0, missedCant: !supported && v.cant.length === 0};
}
export function pct(xs) { if (!xs.length) return {p50: null, p95: null}; const s = [...xs].sort((a, b) => a - b), q = f => s[Math.min(s.length - 1, Math.floor(f * s.length))]; return {p50: Math.round(q(0.5)), p95: Math.round(q(0.95))}; }
