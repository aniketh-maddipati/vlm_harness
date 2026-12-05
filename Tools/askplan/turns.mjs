// Typed turns: the ask line's conversation memory (P3, folded into ask-reason 2026-12-04). Pure; the page holds one state.
//
// A turn keeps the words as typed and its own steps, run over a base set of photos:
//   new      "golden hour"                  base = every photo
//   refine   "only the ones with people"    base = the last turn's photos (only / just / and / also / of those / but / with …)
//   replace  "no, the warm ones"            the last turn is dropped; the new words run over ITS base ("no" / "actually" / "I meant")
//   adjust   "more" / "less" / "flip it"    the last turn's order, changed; no new words to read
//   back     "undo that" / "back"          the last turn is dropped
// Loop-proof by construction (loose-eval's React #185 on "golden hour" → "only the ones with people" → "and smiling"):
//   1. a follow-up is never written out as text and fed back to the reader; each turn reads only its own words, once;
//   2. dispatch(state, turn) with a seq already applied returns the same state object, so a re-render that dispatches again
//      changes nothing (React bails out on an identical state);
//   3. the chain is at most MAX turns deep; older turns fold into the base.
// read(words, baseItems) → {ids, reply, steps, ask?} | null (the line's other readers answer: content, a tag).

export const MAX = 8;
const FOLLOW = /^(only|just|and|also|plus|of (those|these|them)|among (those|these|them)|from (those|these)|but|with|without|except|not the|now|then|of which)\b/;
const REPLACE = /^(no|nope|nah|not that|actually|i meant|rather|instead|wait)\b[,.!]?\s*/;
const BACK = /^(undo that|undo|back|go back|never ?mind|scratch that)$/;
const ADJUST = { more: 'more', 'even more': 'more', 'tighter still': 'more', less: 'less', fewer: 'less', 'flip it': 'flip', 'reverse it': 'flip', 'the other way': 'flip', 'now flip it': 'flip', 'other way round': 'flip' };

export const empty = () => ({ seq: 0, turns: [] });
const norm = s => String(s || '').toLowerCase().replace(/[’']/g, '\'').replace(/\s+/g, ' ').trim();

export function kindOf(text, state) {
  const t = norm(text), has = state.turns.length > 0;
  if (!has) return { kind: 'new', words: text };
  if (BACK.test(t)) return { kind: 'back' };
  const adj = ADJUST[t.replace(/^(and |now |ok |okay )/, '')]; if (adj) return { kind: 'adjust', how: adj };
  const m = REPLACE.exec(t); if (m && t.length > m[0].length) return { kind: 'replace', words: t.slice(m[0].length) };
  if (FOLLOW.test(t) || /\b(those|these|them|of the ones)\b/.test(t)) return { kind: 'refine', words: t };
  return { kind: 'new', words: text };
}

// one dispatch = one turn. items: every photo; read: the reasoner.
export function dispatch(state, turn, items, read) {
  if (!turn || turn.seq == null || turn.seq <= state.seq) return state;          // already applied: the same object (no loop)
  const K = kindOf(turn.text, state), last = state.turns[state.turns.length - 1], byId = new Map(items.map(it => [it.id, it]));
  const baseOf = ids => ids ? ids.map(id => byId.get(id)).filter(Boolean) : items;
  let turns = state.turns, base, words = K.words, res;
  if (K.kind === 'back') { turns = turns.slice(0, -1); return { seq: turn.seq, turns }; }
  if (K.kind === 'adjust') {
    const st = (last.steps || []).map(s => s.op === 'order' ? { ...s, dir: K.how === 'flip' ? -s.dir : s.dir } : s);
    const top = st.find(s => s.op === 'top'); if (top && K.how !== 'flip') top.n = Math.max(1, Math.round(top.n * (K.how === 'more' ? 2 : 0.5)));
    res = read({ steps: st }, baseOf(last.base)); turns = turns.slice(0, -1); base = last.base; words = last.words;
    return fold({ seq: turn.seq, turns: turns.concat({ seq: turn.seq, text: turn.text, words, kind: 'adjust', base, steps: st, ids: res ? res.ids : last.ids, reply: res ? res.reply : last.reply }) });
  }
  if (K.kind === 'replace') { turns = turns.slice(0, -1); base = last.base; }
  else if (K.kind === 'refine') base = last.ids || last.base;
  else base = null;
  res = read(words, baseOf(base));
  if (!res) res = { ids: base, reply: 'kept: ' + (last ? last.reply : 'all'), steps: [], unread: true };   // nothing read: the canvas stays
  if (res.ask) return { ...state, seq: turn.seq, ask: { of: turn.seq, ...res.ask } };                     // the question card: no turn yet
  return fold({ seq: turn.seq, turns: turns.concat({ seq: turn.seq, text: turn.text, words, kind: K.kind, base, steps: res.steps, ids: res.ids, reply: res.reply }) });
}
// older turns fold into the base: the chain never grows past MAX
function fold(st) { if (st.turns.length <= MAX) return st; const T = st.turns.slice(-MAX); T[0] = { ...T[0], kind: 'new' }; return { ...st, turns: T }; }
export const current = st => st.turns[st.turns.length - 1] || null;
