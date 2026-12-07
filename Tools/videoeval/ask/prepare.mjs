// data.jsonl → Tinker chat rows for the one planner (Photos + Video): the stills planner's shape (a system line, then
// STATE … ASK: in the user turn), with the video state card. Train rows get the gold program as the assistant turn; held
// rows are prompts only (never trained on).
//   node Tools/videoeval/ask/prepare.mjs [--out ~/LuminaEvidence/videoeval/ask/tinker]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';

export const SYSTEM = 'Lumina video ask planner. Answer with ONE program as compact JSON {"v":1,"do":[…]}, nothing else. Change nothing (keep, cut, add, drop, trim, grade, mask, song, caption, export) unless the ask says so. Ask back when what is unclear; cant for what no op does.';
// The state the page would show (the T7 day + the names the rules' card uses). The app's hook must build the same card.
export const STATE = ['STATE', 'SHOOT', '56 clips · 2 days · 19:27–21:40 · kept 0 · 6 takes', 'bodies: ILCE-7M3, ILCE-7SM3',
  'NAMES', 'people: Priya, Arjun · places: big bend, terlingua', 'SONGS', 'holocene · river · lofi',
  'TIMELINE', 'main (12 shots) · branches: short'].join('\n');
// Where the line was typed (2026-12-07): in Edit one clip's frame is on show and "erase it" means the picked thing; in the
// Reel it means clips. A layer ask and a mask are typed in Edit; any other ask is typed in either (one in four in Edit, by
// a hash of the row's id), so the words decide first and the view only where they don't.
export const VIEW = { edit: 'Edit · one clip, its frame on show', reel: 'Reel · the clips and the timeline' };
const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
export const surface = r => r.surface || (r.cat === 'layer' || JSON.stringify(r.program || '').includes('"op":"mask"') ? 'edit' : hash(r.id) % 4 === 0 ? 'edit' : 'reel');
export const user = (ask, view) => STATE + '\nVIEW\n' + (VIEW[view] || VIEW.reel) + '\n\nASK: ' + ask;

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
if (import.meta.url === 'file://' + process.argv[1]) {
  const EV = homedir() + '/LuminaEvidence/videoeval/ask', out = arg('--out', EV + '/tinker');
  const rows = readFileSync(EV + '/data.jsonl', 'utf8').trim().split('\n').map(JSON.parse);
  mkdirSync(out, { recursive: true });
  const train = rows.filter(r => r.split === 'train').map(r => ({ id: r.id, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user(r.ask, surface(r)) }, { role: 'assistant', content: JSON.stringify(r.program) }] }));
  const held = rows.filter(r => r.split === 'held').map(r => ({ id: r.id, system: SYSTEM, user: user(r.ask, surface(r)) }));
  writeFileSync(out + '/train.jsonl', train.map(r => JSON.stringify(r)).join('\n') + '\n');
  writeFileSync(out + '/held.jsonl', held.map(r => JSON.stringify(r)).join('\n') + '\n');
  console.log(JSON.stringify({ train: train.length, held: held.length, out }));
}
