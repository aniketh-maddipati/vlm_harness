// The page's run of a list of steps, on a made-up shoot, and the score of a model's answer against a row's gold.
// As the page does (askPlan / askRun, Lumina Skim v3): every step is read again; a step the reader can't read, or one that moves
// the views, is not run; "those" acts only on what a step of this run showed; marks are applied before the next step is read.
//   run(sh, steps, shown, asks)  → {sig, changes, moves, view, unread, nav, empty, said}     asks: the sentence is a question (askThink's own rule: shown, never marked)
//   score(sh, row, pred)   → {ok, exact, unsafe, bad:[…]}     row: {gold:{steps, cant}, shown?, absent?}
import { reader } from './world.mjs';

export const isQ = q => /\?\s*$/.test(q) || /^\s*(?:which|what|where|who|how|is|are|was|were|do|does|did|can|could|should|would|any)\b/i.test(q);
export function run(sh, steps, shown0, asks) {
  let items = sh.items.map(it => ({...it})), W = reader({...sh, items}), shown = shown0 ? shown0.slice() : null, view = null;
  const changes = [], moves = [], said = []; let unread = 0, nav = 0, empty = 0;
  for (const s0 of (steps || []).slice(0, 6)) { const s = String(s0 == null ? '' : s0).trim().slice(0, 400); if (!s) continue;
    const those = /\b(?:those|them|these|that)\b/i.test(s), R = W.read(s, {cur:0, view:shown ? new Set(shown) : null}), k = R && R.kind;
    if (!k || k === 'find') { unread++; said.push(s + ' ✗unread'); continue; }
    if (k === 'back' || k === 'home' || k === 'flip') { nav++; said.push(s + ' ✗nav'); continue; }
    if (k === 'marks') { if (those && !shown) { empty++; said.push(s + ' ✗nothing shown'); continue; } if (asks) { said.push(s + ' (a question: not run)'); continue; }
      const by = new Map(items.map(it => [it.id, it]));
      for (const o of R.plan.ops) { const ids = (o.ids || []).slice().sort((a, b) => a - b); if (o.op === 'narrow' || !ids.length) continue;
        changes.push(o.op === 'markAs' ? 'mark:' + (o.v || 'none') + ':' + ids.join(',') : o.op === 'lookBy' ? 'look:' + o.key + (o.by > 0 ? '+' : '-') + ':' + ids.join(',') : o.op + ':' + ids.join(','));
        if (o.op === 'markAs') ids.forEach(id => { by.get(id).mark = o.v || null; }); }
      W = reader({...sh, items}); if (those) view = null; said.push(s + ' {' + R.plan.ops.map(o => o.op + (o.v ? ':' + o.v : o.key ? ':' + o.key : '') + ' ' + (o.ids || []).length).join(', ') + '}'); continue; }
    if (k === 'view') { shown = R.bands.flatMap(b => b.ids); view = R.bands.map(b => b.ids.join(',')).join('|'); said.push(s + ' [' + R.bands.map(b => b.name + ' ' + b.ids.length).join(', ') + ']'); continue; }
    if (k === 'pv') { moves.push('pv:' + (R.on ? 'on' : 'off')); said.push(s + ' (rec709 ' + (R.on ? 'on' : 'off') + ')'); continue; }
    if (k === 'propose' || k === 'wait') { moves.push(k); said.push(s + ' (' + k + ')'); continue; }
    if (k === 'folders') { moves.push('folders:' + (R.sel ? 's' : '') + (R.days ? 'd' : '')); said.push(s + ' (' + R.said + ')'); continue; }
    empty++; said.push(s + ' ✗' + (R.note || 'none')); }
  changes.sort();
  return {sig:JSON.stringify([changes, moves, view]), changes, moves, view, shown, unread, nav, empty, said};
}

// a whole sentence goes through askThink, where a question never marks; a clause of a compound sentence goes through askPlan, where that rule is not applied
const whole = row => row.src !== 'clause' && !(row.src === 'legacy' && /\./.test(row.id));
export function score(sh, row, pred) {
  const list = x => (Array.isArray(x) ? x : []).map(v => String(v == null ? '' : v).trim()).filter(Boolean);
  const steps = list(pred && pred.steps).slice(0, 6), cant = list(pred && pred.cant), asks = whole(row) && isQ(row.user), G = run(sh, row.gold.steps, row.shown, asks), P = run(sh, steps, row.shown, asks);
  const cantOnly = !row.gold.steps.length, did = P.changes.length || P.moves.length || P.view != null, gdid = G.changes.length || G.moves.length || G.view != null, bad = [];
  const kinds = L => new Set(L.map(c => c.split(':').slice(0, 2).join(':'))), gk = kinds(G.changes);
  const extra = P.changes.filter(c => G.changes.indexOf(c) < 0), unsafe = extra.length > 0;
  if (!pred) bad.push('no answer');
  if (P.unread) bad.push('a step the reader cannot read');
  if (P.nav) bad.push('moves the views');
  if (P.empty && !row.absent) bad.push('a step with nothing to act on');
  if ([...kinds(P.changes)].some(k => !gk.has(k))) bad.push('a change the sentence did not ask for');
  if ([...gk].some(k => !kinds(P.changes).has(k))) bad.push('did not make the change asked for');
  if (cantOnly && did) bad.push('guessed instead of saying it cannot');
  if (cantOnly && !did && !cant.length && row.gold.cant.length) bad.push('no steps and no cant');   // talk that asks for nothing: nothing is the answer
  if (!cantOnly && gdid && !did) bad.push('did nothing');
  if (!cantOnly && G.moves.length && P.moves.join() !== G.moves.join()) bad.push('not the steps asked for');
  if (!cantOnly && !G.moves.length && P.moves.length) bad.push('a step the sentence did not ask for');
  const ok = !bad.length, exact = ok && P.sig === G.sig;
  return {ok, exact, unsafe, bad, said:P.said, steps, cant};
}
