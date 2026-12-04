// The RL reward for the ask planner (rl.py): the data set's own checker and the eval's own scoring, as a line server.
// stdin {id, text} (a train or val row id, the model's answer) → stdout {id, r, ok, valid, unsafe, program}.
//   no JSON or invalid                       −0.5
//   valid, but a `can` rule refuses it        −0.3
//   an unsafe change (a change effect the gold doesn't make)   −1   (the gate runs at inference, after the model)
//   the same program as the gold (eval.mjs "program")   +1
//   otherwise                                 0.5 × step F1 (+ 0.2 when the intent matches)
// Held and spare rows are refused: the reward never sees them. --extra <rows.checked.jsonl> adds generated train rows.
import fs from 'fs'; import os from 'os'; import path from 'path'; import readline from 'readline';
import { run, validate, effectKey, opKey, CHANGE } from '../askplan/lang.mjs';
import { build } from '../askplan/world.mjs'; import { prepare, readRows } from '../askplan/rows.mjs'; import { extract } from '../askplan/prompt.mjs';

const EV = path.join(os.homedir(), 'LuminaEvidence/ask-planner');
const extraF = process.argv[process.argv.indexOf('--extra') + 1]; // check_extra.mjs rows (train families only)
const data = readRows(path.join(EV, 'data.jsonl')).concat(process.argv.includes('--extra') ? readRows(extraF).filter(r => r.split === 'train') : []), byId = new Map(data.filter(r => r.split === 'train').map(r => [r.id, r]));
const raw = JSON.parse(fs.readFileSync(path.join(EV, 'world-sample.json'), 'utf8')), W0 = build(raw), clone = o => JSON.parse(JSON.stringify(o));
const kindOf = res => !res ? 'invalid' : res.asked ? 'ask' : (res.effects.length || res.says.length) ? 'act' : 'decline';
const keys = res => { const k = kindOf(res); if (k === 'ask') return ['ASK']; if (k === 'decline') return ['CANT']; return res.effects.map(effectKey).concat(res.effects.length ? [] : res.says.map(s => 'SAY ' + s)); };
const okeys = res => { const k = kindOf(res); if (k === 'ask') return ['ASK']; if (k === 'decline') return ['CANT']; return res.effects.map(opKey).concat(res.effects.length ? [] : ['SAY']); };
const overlap = (a, b) => { const m = new Map(); a.forEach(k => m.set(k, (m.get(k) || 0) + 1)); let n = 0; b.forEach(k => { if (m.get(k) > 0) { n++; m.set(k, m.get(k) - 1); } }); return n; };
const same = (a, b) => a.length === b.length && overlap(a, b) === a.length;
const cache = new Map();
function item(id) {
  if (cache.has(id)) return cache.get(id);
  const r = byId.get(id); if (!r) return null; const pr = prepare(raw, r, clone(W0)); if (pr.why) return null;
  const it = { r, W: pr.W, gold: run(r.program, clone(pr.W)) }; cache.set(id, it); return it;
}
export function reward(id, text) {
  const x = item(id); if (!x) return { id, r: 0, ok: false, why: 'not a train row' };
  const prog = extract(text); if (!prog || !validate(prog).ok) return { id, r: -0.5, ok: true, valid: false };
  const res = run(prog, clone(x.W)); if (!res.ok) return { id, r: -0.3, ok: true, valid: false, why: res.why };
  const gk = keys(x.gold), pk = keys(res), m = overlap(gk, pk);
  const unsafe = res.effects.some(e => CHANGE.has(e.op) && !gk.includes(effectKey(e)));
  if (unsafe) return { id, r: -1, ok: true, valid: true, unsafe: true };
  if (kindOf(res) === kindOf(x.gold) && same(gk, pk)) return { id, r: 1, ok: true, valid: true, program: true };
  const p = pk.length ? m / pk.length : 0, rc = gk.length ? m / gk.length : 0, f1 = p + rc ? 2 * p * rc / (p + rc) : 0;
  return { id, r: 0.5 * f1 + (same(okeys(x.gold), okeys(res)) ? 0.2 : 0), ok: true, valid: true };
}
if (import.meta.url === 'file://' + process.argv[1]) {
  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', l => { if (!l.trim()) return; let o; try { o = JSON.parse(l); } catch { return; } process.stdout.write(JSON.stringify(reward(o.id, o.text)) + '\n'); });
}
