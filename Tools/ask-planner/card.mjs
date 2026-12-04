// The planner card: the state card (Tools/askplan/card.mjs, SPEC §5) cut to ≤ 400 Qwen tokens with the system line and ask.
// What goes: per-item counts and clock times in the shoot lines (rows, tags, bodies, lenses, text read), tags past 16, the
// signals line. What stays: the screen, the cursor, the selection, the last turn, names, sets, made, row ids and places.
// Measured on Qwen3.5's tokenizer: the full card's p50 is ~540 tokens; this one's ~260.
// The app's planner hook must apply the same cut to lumina.askCard() before it prompts the LoRA (the same lines, the same order).
const noCounts = s => s.split(/,\s*/).map(x => x.replace(/\s+\d+$/, '')).join(', ');
export function plannerCard(text) {
  return text.split('\n').map(l => {
    if (l.startsWith('rows: ')) return 'rows: ' + l.slice(6).split(' · ').map(r => r.replace(/^(\S+) \d\d:\d\d (.+) \d+$/, '$1 $2')).join(' · ');
    if (l.startsWith('on screen: ')) return 'on screen: ' + l.slice(11).split(' · ').map(r => r.replace(/^(\S+) \d\d:\d\d /, '$1 ')).join(' · ');
    if (l.startsWith('tags: ')) return 'tags: ' + noCounts(l.slice(6)).split(', ').slice(0, 16).join(', ');
    if (l.startsWith('text read: ')) return 'text read: ' + noCounts(l.slice(11));
    if (l.startsWith('bodies: ')) return l.split(' · ').map(p => { const i = p.indexOf(': '); return p.slice(0, i + 2) + noCounts(p.slice(i + 2)); }).join(' · ');
    if (l.startsWith('signals: ')) return null;
    return l;
  }).filter(l => l != null).join('\n');
}
