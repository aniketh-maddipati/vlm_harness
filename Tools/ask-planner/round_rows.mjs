// One training round's rows: the owner's own asks (export-log.mjs: {ask, program, label[, card]}) → chat rows for train.py /
// round.py, in prepare.mjs's shape. Text only; nothing here leaves the Mac.
//   kept / good / rephrase  → a row (the ask, and the program the owner kept)
//   wrong                   → a row on `meant` when it is a program that validates (the fix the owner gave), else left out
//   bad                     → left out of SFT (counted: what not to do is for RL, not here)
// Canonical form: a program may use only the keys, ops and by / key / kind values the data set's train split uses (its
// vocabulary, read from data.jsonl), so a round never teaches a second way to say what the planner already says one way
// (2026-12-04: {"place":"garden"} where the data set says {"match":"garden"} cost round 2 six points). Counted as noncanon.
// A row whose program keeps, un-keeps or marks is used only when the ask says so in so many words (keep, pick, unkeep,
// un-keep, unpick, mark, maybe): no decision is ever learned from softer words (owner's rule, 2026-12-04).
// The ready files are rolling sets: --seen <file> (rounds/trained.txt, one key per line) drops rows an adopted round
// already trained on, so a round's row count is its new rows only.
// Every program must validate (lang.mjs). An ask equal to, or within one word of, a held or spare ask is dropped, so the
// held-out 300 stay unseen. The prompt's planner card is the row's own `card` when the export carries one, else the sample
// world's (prepare.mjs's), the same as the data set's rows.
//   node Tools/ask-planner/round_rows.mjs --in ready-3.jsonl --out round-3/new.jsonl
import fs from 'fs'; import os from 'os'; import path from 'path';
import { build } from '../askplan/world.mjs'; import { prepare, readRows } from '../askplan/rows.mjs'; import { card } from '../askplan/card.mjs';
import { messages } from '../askplan/prompt.mjs'; import { validate } from '../askplan/lang.mjs'; import { plannerCard } from './card.mjs';

const EV = path.join(os.homedir(), 'LuminaEvidence/ask-planner'), argv = process.argv.slice(2), val = (f, d) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : d; };
const SYS = JSON.parse(fs.readFileSync(new URL('./sys.json', import.meta.url), 'utf8')).system;
const norm = s => String(s).toLowerCase().match(/[a-z0-9]+/g)?.join(' ') || '';
const data = readRows(path.join(EV, 'data.jsonl'));
const unseen = data.filter(r => r.split === 'held' || r.split === 'spare').map(r => new Set(norm(r.ask).split(' ')));
const nearUnseen = a => { const w = new Set(norm(a).split(' ')); return unseen.some(u => { let d = 0; for (const x of w) if (!u.has(x)) d++; for (const x of u) if (!w.has(x)) d++; return d <= 1; }); };
const raw = JSON.parse(fs.readFileSync(path.join(EV, 'world-sample.json'), 'utf8')), W0 = build(raw);
const pr = prepare(raw, { ctx: {} }, JSON.parse(JSON.stringify(W0))), sampleCard = plannerCard(card(pr.W).text);

// --held-check: count the rows whose ask IS one of the 300 held-out asks (round.py refuses such a file whole): "held <k>".
// Rows within one word of a held or spare ask are dropped below instead (they don't refuse the file).
if (argv.includes('--held-check')) { const H = new Set(data.filter(r => r.split === 'held').map(r => norm(r.ask))); const k = readRows(val('--in')).filter(r => H.has(norm(r.ask))).length; console.log('held ' + k); process.exit(0); }
const n = { read: 0, bad: 0, wrong: 0, invalid: 0, noncanon: 0, held: 0, softdecide: 0, dup: 0, trained: 0, rows: 0 }, seen = new Set(), out = [], keys = [];
const trained = new Set(val('--seen') && fs.existsSync(val('--seen')) ? fs.readFileSync(val('--seen'), 'utf8').split('\n').filter(Boolean) : []);
const VOCAB = (() => { const V = { key: new Set(), op: new Set(), by: new Set(), best: new Set(), kind: new Set() };
  const walk = x => { if (Array.isArray(x)) return x.forEach(walk); if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) {
    V.key.add(k); if (k in V && k !== 'key' && typeof v === 'string') V[k].add(v); if (k === 'key' && typeof v === 'string') V.best.add(v); walk(v); } };
  for (const r of data) if (r.split === 'train' && r.program) walk(r.program); return V; })();
const offVocab = prog => { const bad = []; const walk = x => { if (Array.isArray(x)) return x.forEach(walk); if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) {
    if (!VOCAB.key.has(k)) bad.push(k); else if (k in VOCAB && k !== 'key' && typeof v === 'string' && !v.startsWith('$') && !VOCAB[k].has(v)) bad.push(k + ':' + v);
    walk(v); } }; walk(prog); return bad; };
const DECIDE_WORDS = /\b(keep|keeps|kept|pick|picks|unkeep|un-keep|unpick|un-pick|mark|maybe)\b/i;
const decides = prog => JSON.stringify(prog).match(/"op":"(keep|unkeep|mark)"/) != null;
const asProgram = m => { if (typeof m === 'string') { try { m = JSON.parse(m); } catch { return null; } } return m && typeof m === 'object' ? m : null; };
for (let r of readRows(val('--in'))) {
  n.read++;
  if (r.label === 'bad') { n.bad++; continue; }
  if (r.label === 'wrong') { const m = asProgram(r.meant); if (!m || !validate(m).ok) { n.wrong++; continue; } r = { ...r, program: m }; }
  if (!r.program || !validate(r.program).ok) { n.invalid++; continue; }
  if (offVocab(r.program).length) { n.noncanon++; continue; }
  if (nearUnseen(r.ask)) { n.held++; continue; }
  if (decides(r.program) && !DECIDE_WORDS.test(r.ask)) { n.softdecide++; continue; }
  const k = norm(r.ask) + '|' + JSON.stringify(r.program); if (seen.has(k)) { n.dup++; continue; } seen.add(k);
  if (trained.has(k)) { n.trained++; continue; }
  keys.push(k);
  const user = messages({ ask: r.ask }, r.card ? plannerCard(r.card) : sampleCard, []).user;
  out.push({ id: 'o' + out.length, messages: [{ role: 'system', content: SYS }, { role: 'user', content: user }, { role: 'assistant', content: JSON.stringify(r.program) }] });
}
n.rows = out.length;
fs.mkdirSync(path.dirname(val('--out')), { recursive: true });
fs.writeFileSync(val('--out'), out.map(o => JSON.stringify(o)).join('\n') + (out.length ? '\n' : ''));
fs.writeFileSync(val('--out').replace(/\.jsonl$/, '') + '.keys', keys.join('\n') + (keys.length ? '\n' : ''));   // round.py adds them to --seen on adoption
console.log(JSON.stringify(n));
