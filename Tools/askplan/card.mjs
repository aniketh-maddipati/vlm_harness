// The state card (SPEC §5): what the planner sees of the shoot and the screen, ≤ 1,500 tokens, as compact lines.
// Handles, counts and words only: no paths, no file names, no pixels. Order: screen first, then the last turn, then names, then the shoot.
export const CARD_TOKENS = 1500;
export const tokens = s => Math.ceil(String(s).length / 3.6); // a rough count for English + handles (measured: Qwen3 tokenizer ≈ 3.6 chars/token on these cards)

const span = ids => { if (!ids || !ids.length) return '—'; if (ids.length <= 12) return ids.join(' '); return ids.slice(0, 8).join(' ') + ' … ' + ids.slice(-2).join(' ') + ' (' + ids.length + ')'; };
const hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

export function card(W) {
  const s = W.state, P = id => W.P[id], L = [];
  const c = s.cursor && P(s.cursor);
  // 1. screen
  L.push('SCREEN');
  L.push('step: sort' + (s.tv ? ' · temp view ' + s.tv.kind + ' of ' + s.tv.ids.length : '') + (s.view ? ' · showing ' + s.view.length + ' of ' + W.order.length : ' · all photos') + (s.groupBy ? ' · rows by ' + s.groupBy : ' · rows by time') + (s.orderBy ? ' · ' + s.orderBy : ''));
  if (c) L.push('cursor: ' + c.id + ' ' + hm(c.min) + ' row ' + c.row + (c.stack ? ' in stack ' + c.stack + ' (' + W.stacks[c.stack].ids.length + (s.open === c.stack ? ', open' : ', closed') + ')' : '') + (c.people.some(x => x.name) ? ' · ' + c.people.map(x => x.name).filter(Boolean).join(', ') : '') + ' · ' + c.tags.slice(0, 3).join(', ') + ' · sharp ' + c.sharp.toFixed(2) + (s.kept.includes(c.id) ? ' · kept' : ''));
  if (s.sel.length) L.push('selected: ' + span(s.sel));
  const scr = s.view || W.card.screen, rowsOn = [...new Set(scr.map(id => P(id) && P(id).row).filter(Boolean))];
  L.push('on screen: ' + rowsOn.map(r => r + ' ' + W.rows[r].label + ' ' + W.rows[r].place + ' (' + W.rows[r].ids.filter(id => scr.includes(id)).length + ')').join(' · '));
  // 2. last turn
  L.push('LAST');
  if (s.lastAsk) L.push('ask: "' + s.lastAsk + '"');
  L.push('result: ' + span(s.last || []) + (s.lastPerson ? ' · person: ' + s.lastPerson : ''));
  // 3. names
  L.push('NAMES');
  const ppl = Object.entries(W.people).sort((a, b) => b[1] - a[1]); L.push('people: ' + (ppl.length ? ppl.map(([n, k]) => n + ' (' + k + ')').join(', ') : 'none named') + ' · unnamed faces in ' + W.order.filter(id => P(id).people.some(x => !x.name)).length);
  const sets = Object.entries(s.sets); if (sets.length) L.push('sets: ' + sets.map(([n, ids]) => n + ' (' + ids.length + ')').join(', '));
  if (s.made.length) L.push('made: ' + s.made.map(m => m.id + ' ' + m.kind + ' of ' + m.from.length).join(', '));
  // 4. the shoot
  L.push('SHOOT');
  const all = W.order, t = all.map(id => P(id).min), days = new Set(all.map(id => P(id).day)).size, kept = s.kept.length;
  L.push(all.length + ' photos · ' + days + ' day' + (days > 1 ? 's' : '') + ' · ' + hm(Math.min(...t)) + '–' + hm(Math.max(...t)) + ' · kept ' + kept + ' · ' + Object.keys(W.stacks).length + ' stacks (' + Object.values(W.stacks).filter(x => x.kind === 'bracket').length + ' bracket)');
  const cnt = f => { const M = new Map(); all.forEach(id => [].concat(f(P(id))).filter(Boolean).forEach(v => M.set(v, (M.get(v) || 0) + 1))); return [...M].sort((a, b) => b[1] - a[1]); };
  L.push('bodies: ' + cnt(p => p.body).map(([k, v]) => k + ' ' + v).join(', ') + ' · lenses: ' + cnt(p => p.lens).map(([k, v]) => k + ' ' + v).join(', '));
  L.push('rows: ' + Object.values(W.rows).map(r => r.id + ' ' + r.label + ' ' + r.place + ' ' + r.ids.length).join(' · '));
  L.push('tags: ' + cnt(p => p.tags).slice(0, 24).map(([k, v]) => k + ' ' + v).join(', '));
  const words = cnt(p => p.text); if (words.length) L.push('text read: ' + words.slice(0, 10).map(([k, v]) => k + ' ' + v).join(', '));
  L.push('signals: focus on ' + all.filter(id => P(id).focus === 'on').length + ' / behind ' + all.filter(id => P(id).focus === 'behind').length + ' · blown ' + all.filter(id => P(id).hi === 'fixable' || P(id).hi === 'gone').length + ' · eyes shut ' + all.filter(id => P(id).eyes === 'shut').length + ' · dust in ' + all.filter(id => P(id).dust).length + ' · sky in ' + all.filter(id => P(id).sky).length);
  const text = L.join('\n');
  return { text, tokens: tokens(text) };
}
