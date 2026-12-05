// The attribute-ask eval: fixed prompts, the expected leading (signal, direction, form), one scorer for every runner, so the P2
// model run (Qwen3-8B / 30B-A3B) is scored exactly as the 4B was. Measures only; LM Studio runners never load a model (lms ps first).
//   node Tools/askplan/reason-eval.mjs --items <items.json> [--runner local|gloss|program] [--model id] [--out dir]
import fs from 'fs';
import { reason, read } from './signals.mjs';
import { call, gloss } from './one.mjs';

// [ask, signal, dir (+1 high first / in band), form: order | band | top]; dir is what the canvas must show first
export const CASES = [
  ['least grainy', 'grain', -1, 'order'], ['grainiest first', 'grain', 1, 'order'], ['grainy', 'grain', 1, 'band'], ['not grainy', 'grain', -1, 'band'],
  ['the 5 least grainy', 'grain', -1, 'top'], ['cleanest shots', 'grain', -1, 'order'], ['least noisy', 'grain', -1, 'order'], ['lest grainey pls', 'grain', -1, 'order'],
  ['darkest first', 'light', -1, 'order'], ['dark frames only', 'light', -1, 'band'], ['brightest', 'light', 1, 'order'],
  ['warmest', 'warm', 1, 'order'], ['cool tones', 'warm', -1, 'band'], ['wide angle frames', 'focal', -1, 'band'], ['widest', 'focal', -1, 'order'],
  ['longest lens ones', 'focal', 1, 'band'], ['fastest shutter', 'shutter', -1, 'order'], ['long exposures', 'shutter', 1, 'band'],
  ['shallowest depth of field', 'aperture', -1, 'order'], ['colourful', 'colour', 1, 'band'], ['muted', 'colour', -1, 'band'],
  ['busiest', 'busy', 1, 'order'], ['calmest', 'busy', -1, 'order'], ['tilted', 'tilt', 1, 'band'], ['close-ups', 'close', 1, 'band'],
  ['smiling first', 'smile', 1, 'order'], ['blinking', 'eyes', -1, 'band'], ['iso above 5000', 'iso', 1, 'band'],
  ['dark and least grainy', 'grain', -1, 'order'], ['least grainy of the dark ones', 'grain', -1, 'order'], ['gimme the cleanest 3', 'grain', -1, 'top'],
  ['the least grainy one', 'grain', -1, 'top'], ['most dramatic', 'light', -1, 'order'], ['least dramatic', 'light', 1, 'order'], ['the gloomiest', 'light', -1, 'order']
];
const lead = steps => { const o = steps.find(s => s.op === 'order' && !s.within) || steps.find(s => s.op === 'order') || steps.find(s => s.op === 'where'); return o || null; };
const formOf = steps => steps.some(s => s.op === 'top') ? 'top' : steps.some(s => s.op === 'order' && !s.within) ? 'order' : steps.some(s => s.op === 'where') ? 'band' : 'none';
export function score(c, steps) { const L = steps && lead(steps); if (!L) return { sig: false, dir: false, form: false, none: true };
  return { sig: L.sig === c[1], dir: L.sig === c[1] && L.dir === c[2], form: formOf(steps) === c[3], extra: steps.some(s => s.op === 'top') && c[3] !== 'top', none: false }; }

if (import.meta.url === 'file://' + process.argv[1]) {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i < 0 ? d : a[i + 1]; };
  const items = JSON.parse(fs.readFileSync(opt('--items'))), runner = opt('--runner', 'local'), model = opt('--model', 'qwen3-4b-instruct-2507-mlx');
  const rows = [];
  for (const c of CASES) { const t0 = Date.now(); let steps = null, ms = 0, extra = {};
    if (runner === 'local') { const r = read(c[0]); steps = r && r.steps; ms = Date.now() - t0; }
    else if (runner === 'gloss') { const g = read(c[0]) ? { learned: [], ms: 0 } : await gloss(c[0], null, { model }); const r = read(c[0], g.learned); steps = r && r.steps; ms = g.ms; extra = { learned: g.learned }; }
    else { const o = await call(c[0], items, { model }); steps = o.steps; ms = o.ms; extra = { raw: o.ans }; }
    rows.push({ ask: c[0], want: c.slice(1), ms, steps, ...score(c, steps), ...extra }); }
  const N = rows.length, pct = k => Math.round(100 * rows.filter(r => r[k]).length / N), ms = rows.map(r => r.ms).sort((x, y) => x - y), q = p => ms[Math.min(N - 1, Math.floor(p * N))];
  const sum = { runner, model: runner === 'local' ? null : model, n: N, signal: pct('sig'), direction: pct('dir'), form: pct('form'), extraTop: rows.filter(r => r.extra === true).length, none: rows.filter(r => r.none).length, p50: q(0.5), p95: q(0.95), date: new Date().toISOString() };
  console.log(JSON.stringify(sum)); for (const r of rows.filter(r => !r.dir || !r.form)) console.log('  ✗ ' + JSON.stringify(r.ask).padEnd(34) + ' want ' + r.want.join(' ') + ' got ' + JSON.stringify(r.steps && r.steps.map(s => s.op + ':' + (s.sig || s.n) + (s.dir ? (s.dir > 0 ? '+' : '-') : ''))));
  const out = opt('--out', process.env.HOME + '/LuminaEvidence/ask-reason'); fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(out + '/eval-' + runner + (runner === 'local' ? '' : '-' + model) + '-' + sum.date.slice(0, 16).replace(/:/g, '') + '.json', JSON.stringify({ sum, rows }, null, 1));
}
