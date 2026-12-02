// Every accepted step must be a phrase the grammar reads with no unknown word.
import {EVAL, check, GRAMMAR} from './lib.mjs';
let bad = 0;
for (const it of EVAL) for (const a of it.accept) for (const s of a.steps) { const c = check(s); if (!c.ok) { bad++; console.log('BAD', it.id, JSON.stringify(s), c.unknown, JSON.stringify(c.st.verb)); } }
console.log(EVAL.length, 'items;', bad, 'bad steps; grammar', GRAMMAR);
process.exit(bad ? 1 : 0);
