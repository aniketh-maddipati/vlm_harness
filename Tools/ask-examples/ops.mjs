// Writes Lumina/Resources/ask-ops.json, the planner language's op table and words (docs/ask-canvas/SPEC.md §4) for the Mac
// (SetsAskProgram: the validator, the prompt's op lines, the planner's guided schema), from Tools/askplan/lang.mjs, the one
// source. The words lang.mjs keeps private (predicate enums, numeric keys, look keys, comparisons) are copied here; parity.mjs
// checks the Mac's validator against lang.mjs's on every program in the data set, so a drift fails there.
//   node Tools/ask-examples/ops.mjs [--check]
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { V, BUDGET, REFS, KINDS, REGION, BY, KEYS, OPS } from '../askplan/lang.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), out = path.join(here, '../../Lumina/Resources/ask-ops.json');
const ENUM = { is: ['sharp', 'soft', 'retake', 'dark', 'bright', 'tall', 'wide', 'kept', 'unkept', 'stacked', 'single', 'made'],
  has: ['sky', 'people', 'faces', 'text', 'dust', 'person'], focus: ['on', 'behind'], hi: ['blown', 'fixable', 'gone', 'none'],
  sky: ['blue', 'grey', 'white', 'warm', 'dark'], eyes: ['open', 'shut'], expo: ['lift', 'clean', 'grain', 'ok'], cut: ['off'],
  part: ['morning', 'midday', 'afternoon', 'evening', 'night'] };
const NUMK = ['sharp', 'subject', 'light', 'faces', 'fl', 'iso', 'dust'], CMP = ['<', '<=', '>', '>=', '='];
const LOOKK = ['ev', 'wb', 'tint', 'con', 'hl', 'sh', 'wh', 'bl', 'vib', 'sat', 'clr', 'dhz', 'shp', 'nr', 'vig'];
// lists, not objects, so the Mac keeps lang.mjs's order (the prompt's op lines read as SPEC.md writes them)
const ops = Object.entries(OPS).map(([name, o]) => ({ name, cat: o.cat, target: o.target, change: !!o.change, cost: o.cost,
  args: Object.entries(o.args).map(([a, t]) => ({ name: a, t: t.t, req: !!t.req })) }));
const doc = { v: V, budget: BUDGET, refs: REFS, kinds: KINDS, region: REGION, by: BY, keys: KEYS, enums: ENUM, numk: NUMK, cmp: CMP, look: LOOKK, ops };
const text = JSON.stringify(doc, null, 1) + '\n';
if (process.argv.includes('--check')) { const cur = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : ''; if (cur !== text) { console.log('FAIL ask-ops.json differs from lang.mjs: node Tools/ask-examples/ops.mjs'); process.exit(1); } console.log('ok ask-ops.json = lang.mjs'); }
else { fs.writeFileSync(out, text); console.log(ops.length + ' ops → ' + path.relative(process.cwd(), out) + ' (' + text.length + ' bytes)'); }
