// One data row run on a fresh sample world: shared by the checker, the expansion and the eval.
import { run } from './lang.mjs';
import { build, fresh, token } from './world.mjs';
import fs from 'fs';

// one row on a fresh world: what happened, and why it is rejected if it is
// the world as it stands just before the row's ask: its context, or the turn before it (its result is the last turn)
export function prepare(raw, row, W0) {
  const W = W0 || build(raw);
  for (const [k, v] of Object.entries(row.ctx || {})) { const r = token(W, v); if (r == null || (Array.isArray(r) && !r.length)) return { why: 'ctx ' + k + ' ' + v + ' resolves to nothing' }; }
  if (row.turns) {
    W.state = fresh(W, row.turns[0].ctx || {}); const r0 = run(row.turns[0].program, W); if (!r0.ok || r0.asked) return { why: 'turn 1: ' + (r0.why || 'asked') };
    W.state = Object.assign(W.state, { lastAsk: row.turns[0].ask, sel: [] });
  } else W.state = fresh(W, row.ctx || {});
  return { W };
}

export function checkRow(raw, row, W0) {
  const pr = prepare(raw, row, W0); if (pr.why) return { verdict: 'reject', why: pr.why }; const W = pr.W;
  const r = run(row.program, W);
  if (!r.ok) return { verdict: 'reject', why: r.why === 'invalid' ? 'invalid: ' + r.errs.slice(0, 3).join('; ') : r.why, r };
  if (r.asked) return { verdict: 'ask', r };
  if (!r.effects.length && !r.says.length && !r.cant.length) return { verdict: 'reject', why: 'does nothing', r };
  if (!r.effects.length && !r.says.length) return { verdict: 'decline', r };
  return { verdict: 'ok', r, W };
}


export const readRows = f => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
