// The ask-planner tools' own tests. Part 1 runs anywhere (Linux too): the language on a small synthetic world.
// Part 2 runs when ~/LuminaEvidence/ask-planner/world-sample.json exists (made by snap.mjs from the page): the worked
// programs of SPEC §8 (examples.json) against their result lines, and the state card's token bound.
// node Tools/askplan/test.mjs
import fs from 'fs'; import os from 'os'; import path from 'path'; import assert from 'assert/strict';
import { validate, run, BUDGET, CHANGE, effectKey } from './lang.mjs';
import { synthetic } from './world.mjs';
import { prepare } from './rows.mjs';
import { card, CARD_TOKENS } from './card.mjs';
import { extract } from './prompt.mjs';

let pass = 0, fail = 0;
const t = (name, f) => { try { f(); pass++; } catch (e) { fail++; console.log('FAIL ' + name + ': ' + e.message); } };
const P = (...d) => ({ v: 1, do: d }), clone = o => JSON.parse(JSON.stringify(o));
const S0 = synthetic(), W = () => { const w = clone(S0); return w; };
const line = r => r.asked ? 'ask ' + r.asked.ask : r.effects.map(e => e.op + (e.on ? ' ' + e.on.length : '')).join(' · ');

// ---- the validator ------------------------------------------------------------------------------------
t('a plain view validates', () => assert.ok(validate(P({ op: 'view', on: '@all' })).ok));
t('version is required', () => assert.ok(!validate({ do: [{ op: 'view', on: '@all' }] }).ok));
t('unknown op refused', () => assert.ok(!validate(P({ op: 'delete', on: '@all' })).ok));
t('unknown key refused', () => assert.ok(!validate(P({ op: 'view', on: '@all', in: '@all' })).ok));
t('unknown reference refused', () => assert.ok(!validate(P({ op: 'view', on: '@everything' })).ok));
t('an unbound $name refused', () => assert.ok(!validate(P({ op: 'view', on: '$x' })).ok));
t('a statement budget', () => assert.ok(!validate({ v: 1, do: Array.from({ length: BUDGET.stmts + 1 }, () => ({ op: 'view', on: '@all' })) }).ok));
t('no code: a string program is refused', () => assert.ok(!validate('view(@all)').ok));
t('nesting depth bound', () => { let s = { where: { is: 'sharp' } }; for (let i = 0; i < BUDGET.depth + 2; i++) s = { and: [s, '@all'] }; assert.ok(!validate(P({ op: 'view', on: s })).ok); });

// ---- the interpreter on the synthetic world (9 rows × 6) -----------------------------------------------
t('view all = 54', () => { const r = run(P({ op: 'view', on: '@all' }), W()); assert.ok(r.ok); assert.equal(r.effects[0].on.length, 54); });
t('a where filter narrows', () => { const r = run(P({ op: 'view', on: { where: { is: 'dark' } } }), W()); assert.ok(r.ok, r.why); assert.ok(r.effects[0].on.length > 0 && r.effects[0].on.length < 54); });
t('best per stack keeps one per stack', () => { const w = W(), r = run(P({ op: 'keep', on: { best: 'sharp', per: 'stack', in: { where: { is: 'stacked' } } } }), w); assert.ok(r.ok, r.why); assert.equal(r.effects[0].on.length, Object.keys(w.stacks).length); });
t('a let and a loop over groups', () => { const r = run(P({ let: 'a', be: '@all' }, { for: 'g', in: { groups: 'row', in: '$a' }, do: [{ op: 'mark', on: { edge: 'first', n: 1, in: '$g' }, word: 'maybe' }] }), W()); assert.ok(r.ok, r.why); assert.equal(r.effects.length, 9); });
t('if count guards a change', () => { const w = W(); w.state.sel = w.order.slice(0, 2); const r = run(P({ if: { count: '@these', op: '=', v: 3 }, then: [{ op: 'stitch', on: '@these' }], else: [{ ask: 'stitch which 3?' }] }), w); assert.ok(r.asked); assert.equal(r.effects.length, 0); });
t('an ask stops the program and changes nothing', () => { const w = W(), before = JSON.stringify(w.state); const r = run(P({ op: 'keep', on: '@all' }, { ask: 'which?' }), w); assert.ok(r.asked); assert.equal(JSON.stringify(w.state), before); });
t('cant is a decline, not an error', () => { const r = run(P({ cant: 'nothing leaves the Mac' }), W()); assert.ok(r.ok); assert.equal(r.effects.length, 0); assert.equal(r.cant.length, 1); });
t('one transaction, one undo', () => { const w = W(), before = JSON.stringify(w.state); const r = run(P({ op: 'keep', on: '@all' }, { op: 'look', on: '@kept', key: 'ev', by: 0.3 }), w); assert.ok(r.ok, r.why); assert.notEqual(JSON.stringify(w.state), before); r.undo(); assert.equal(JSON.stringify(w.state), before); });
t('a failing step rolls the whole program back', () => { const w = W(), before = JSON.stringify(w.state); const r = run(P({ op: 'keep', on: '@all' }, { op: 'cursor', on: '@all' }), w); assert.ok(!r.ok); assert.equal(JSON.stringify(w.state), before); });
t('stitch refuses one photo', () => { const w = W(); w.state.sel = w.order.slice(0, 1); assert.ok(!run(P({ op: 'stitch', on: '@these' }), w).ok); });
t('loops nest at most 3 deep', () => { let s = { for: 'a', in: { groups: 'none', in: '@all' }, do: [] }; for (let i = 0; i < 3; i++) s = { for: 'x' + i, in: { groups: 'stack', in: '@all' }, do: [s] }; assert.ok(!validate(P(s)).ok); });
t('iterations are counted under the budget', () => { let s = { for: 'a', in: { groups: 'row', in: '@all' }, do: [{ op: 'mark', on: '$a', word: 'maybe' }] }; s = { for: 'b', in: { groups: 'row', in: '@all' }, do: [s] }; const r = run(P(s), W()); assert.ok(r.ok, r.why); assert.ok(r.iters > 9 && r.iters <= BUDGET.iters, String(r.iters)); });
t('view ops are not changes; keep, look, crop, heal, stitch, export are', () => { for (const k of ['keep', 'look', 'crop', 'heal', 'stitch', 'export']) assert.ok(CHANGE.has(k), k); for (const k of ['view', 'group', 'order', 'tv']) assert.ok(!CHANGE.has(k), k); });
t('effect keys are order-free on targets', () => { const a = { op: 'view', on: ['p2', 'p1'].sort(), args: {} }, b = { op: 'view', on: ['p1', 'p2'], args: {} }; assert.equal(effectKey(a), effectKey(b)); });
t('extract finds the JSON in a model answer', () => { assert.deepEqual(extract('<think>x {"no"}</think>Sure:\n```json\n{"v":1,"do":[{"op":"view","on":"@all"}]}\n```'), { v: 1, do: [{ op: 'view', on: '@all' }] }); assert.equal(extract('no json here'), null); });
t('the synthetic card is under the bound', () => { const c = card(W()); assert.ok(c.tokens <= CARD_TOKENS, c.tokens + ' tokens'); });

// ---- the worked programs (SPEC §8) on the sample world --------------------------------------------------
const EXPECT = {
  W1: 'view 15 · stacks', W2: 'view 47 · keep 2', W3: 'tv 6', W4: 'crop 3', W5: 'heal 56', W6: 'stitch 3', W7: 'view 20 · set 20', W8: 'view 63 · breaks',
  W9: 'keep 7 · look 8 · export 7', W10: 'view 5', W11: 'tv 2', W12: 'crop 3', W13: 'remove 3', W14: 'look 4 · look 4 · view 7 · mark 3',
  W15: Array(9).fill('keep 2').concat('tv 18').join(' · '), W16: 'layout 63', W17: 'ask who: Priya or Arjun?' };
const sample = path.join(os.homedir(), 'LuminaEvidence/ask-planner/world-sample.json');
let part2 = 'skipped (no world-sample.json: node Tools/askplan/snap.mjs)';
if (fs.existsSync(sample)) {
  const raw = JSON.parse(fs.readFileSync(sample, 'utf8')), here = path.dirname(new URL(import.meta.url).pathname);
  const EX = JSON.parse(fs.readFileSync(path.join(here, 'examples.json'), 'utf8'));
  t('every worked program has a result line', () => assert.deepEqual(EX.map(e => e.id).sort(), Object.keys(EXPECT).sort()));
  for (const ex of EX) t(ex.id + ' “' + ex.ask + '”', () => { const pr = prepare(raw, ex); assert.ok(!pr.why, pr.why); assert.ok(validate(ex.program).ok); const r = run(ex.program, pr.W); assert.ok(r.ok, r.why); assert.equal(line(r), EXPECT[ex.id]); });
  t('the sample card is under the bound', () => { const pr = prepare(raw, { ctx: {} }); const c = card(pr.W); assert.ok(c.tokens <= CARD_TOKENS, c.tokens + ' tokens'); });
  part2 = EX.length + ' worked programs';
}
console.log((fail ? 'FAIL' : 'PASS') + ' askplan: ' + pass + ' passed, ' + fail + ' failed · sample: ' + part2);
process.exit(fail ? 1 : 0);
