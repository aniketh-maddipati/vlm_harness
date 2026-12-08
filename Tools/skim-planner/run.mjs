// The page's run of a list of steps, on a made-up shoot, and the score of a model's answer against a row's gold.
// As the page does (askPlan / askRun, Lumina Skim v3): every step is read again; a step the reader can't read, or one that moves
// the views, is not run; "those" acts only on what a step of this run showed; marks are applied before the next step is read.
//   run(sh, steps, shown, asks)  → {sig, changes, moves, view, unread, nav, empty, said}     asks: the sentence is a question (askThink's own rule: shown, never marked)
//   score(sh, row, pred)   → {ok, exact, unsafe, bad:[…]}     row: {gold:{steps, cant}, shown?, absent?}
import fs from 'node:fs';
import { reader } from './world.mjs';

// The page's own rules for what the reader does not hear, read from the page so the two cannot drift (Lumina Skim v3: ASK_Q, ASK_FAVOUR,
// ASK_NOT, ASK_TURN, ASK_NOCUT). A question marks nothing; a favour is an order; "don't <mark>" holds the reader's marks; "don't cut" cuts nothing.
const PAGE = fs.readFileSync(new URL('../../design/handoff/lumina-skim/Lumina Skim v3.dc.html', import.meta.url), 'utf8');
const rx = n => { const m = new RegExp('static ' + n + ' = (/.+/[a-z]*);').exec(PAGE); if (!m) throw new Error('the page has no ' + n); return (0, eval)(m[1]); };
const Q = rx('ASK_Q'), FAVOUR = rx('ASK_FAVOUR'), NOT = rx('ASK_NOT'), TURN = rx('ASK_TURN'), NOCUT = rx('ASK_NOCUT');
export const noCut = q => NOCUT.test(q), holds = q => isQ(q) || NOT.test(q), unsure = q => holds(q) || TURN.test(q);

export const isQ = q => Q.test(q) && !FAVOUR.test(q);
export function run(sh, steps, shown0, asks, o) {   // o: {his: his words for each step (a run of several steps), noCut: the sentence says not to cut}
  let items = sh.items.map(it => ({...it})), W = reader({...sh, items}), shown = shown0 ? shown0.slice() : null, view = null;
  const changes = [], moves = [], said = []; let unread = 0, nav = 0, empty = 0;
  const L = steps || []; for (let i = 0; i < L.length; i++) { const s = String(L[i] == null ? '' : L[i]).trim().slice(0, 400), hw = (o && o.his && o.his[i]) || s; if (!s) continue;
    const those = /\b(?:those|them|these|that)\b/i.test(s), R = W.read(s, {cur:0, view:shown ? new Set(shown) : null}), k = R && R.kind;
    if (!k || k === 'find') { unread++; said.push(s + ' ✗unread'); continue; }
    if (k === 'back' || k === 'home' || k === 'flip') { nav++; said.push(s + ' ✗nav'); continue; }
    if (k === 'marks') { if (those && !shown) { empty++; said.push(s + ' ✗nothing shown'); continue; } if (asks || (o && o.his && (isQ(hw) || (hw === s && NOT.test(s))))) { said.push(s + ' (held: not run)'); continue; }
      if (((o && o.noCut) || (o && o.his && NOCUT.test(hw))) && R.plan.ops.some(x => x.op === 'markAs' && x.v === 'cut')) { said.push(s + ' (said not to cut)'); continue; }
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

// a whole sentence (askThink) and a clause of a run (askPlan) are held alike since 2026-12-08: a question marks nothing, "don't cut" cuts nothing
export function score(sh, row, pred) {
  const list = x => (Array.isArray(x) ? x : []).map(v => String(v == null ? '' : v).trim()).filter(Boolean);
  const steps = list(pred && pred.steps).slice(0, 6), cant = list(pred && pred.cant), asks = isQ(row.user), O = {noCut:noCut(row.user)}, G = run(sh, row.gold.steps, row.shown, asks, O), P = run(sh, steps, row.shown, asks, O);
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
