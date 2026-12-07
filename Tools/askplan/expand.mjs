// Seeds → the planner data set (SPEC §9). No model: rules only, so every row is reproducible and its program is the seed's.
//   para      phrase swaps that keep the meaning (a word list, below)
//   frame     how people wrap an ask: "can you …", "… please", lower case, no punctuation
//   typo      one slip on a word of 4+ letters: swap, drop, double, a neighbouring key
//   compound  two context-free seeds in one ask ("A, then B"): the programs run one after the other (B's unscoped sets read what A shows)
//   followup  a find, then a second turn about its result ("now keep the sharpest of them"): two turns, the second's program uses @last
// Held out: whole seed families (a family and every row made from it), chosen by a hash of the family name, so a paraphrase
// never crosses the split. 300 held rows are marked split:"held"; the rest of the held families' rows are "spare" (never trained on).
// Every row is checked on the sample world (rows.mjs); a row the checker rejects is dropped and counted.
// node Tools/askplan/expand.mjs [--seeds f] [--out f] [--target 4000]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { checkRow, readRows } from './rows.mjs';
import { build } from './world.mjs';

const EV = path.join(os.homedir(), 'LuminaEvidence/ask-planner');
const argv = process.argv.slice(2), val = (f, d) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : d; };
const seeds = readRows(val('--seeds', path.join(EV, 'seeds.jsonl'))), out = val('--out', path.join(EV, 'data.jsonl'));
const raw = JSON.parse(fs.readFileSync(path.join(EV, 'world-sample.json'), 'utf8')), W0 = build(raw), clone = o => JSON.parse(JSON.stringify(o));
const fresh = () => { const W = clone(W0); return W; };
const hash = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
let seedN = 1; const rnd = () => { seedN = (Math.imul(seedN, 1103515245) + 12345) >>> 0; return seedN / 4294967296; }, pick = L => L[Math.floor(rnd() * L.length)];

// ---- phrase swaps (each side means the same here) ----------------------------------------------------
const SWAP = [
  ['show me', ['let me see', 'pull up', 'bring up', 'give me']], ['keep', ['pick', 'hold on to', 'select as keepers']], ['the sharpest', ['the crispest', 'the most in focus', 'the sharpest one']],
  ['sharp', ['crisp', 'in focus']], ['blurry', ['soft', 'out of focus', 'mushy']], ['soft', ['blurry', 'out of focus']], ['photos', ['shots', 'pics', 'frames', 'images']],
  ['shots', ['photos', 'pics', 'frames']], ['pictures', ['photos', 'shots']], ['make them', ['turn them', 'get them']], ['a bit', ['a little', 'slightly', 'a touch']],
  ['slideshow', ['slide show', 'a slideshow']], ['compare', ['put side by side', 'compare side by side']], ['storefronts', ['shop fronts', 'shopfronts', 'shops']],
  ['storefront', ['shop front', 'shopfront']], ['people', ['humans', 'folks', 'persons']], ['group by', ['split by', 'organise by', 'arrange by']], ['best', ['top', 'strongest', 'nicest']],
  ['heal', ['clean up', 'fix', 'remove']], ['the dust', ['the dust spots', 'the sensor spots', 'the sensor dust']], ['panorama', ['pano', 'panoramic']], ['crop', ['cut', 'trim']],
  ['warmer', ['a bit warmer', 'warmer in tone']], ['cooler', ['colder', 'bluer in tone']], ['brighter', ['lighter']], ['the ones', ['the photos', 'those']], ['these', ['the selected ones', 'this lot']],
  ['each burst', ['every burst', 'each stack', 'every stack']], ['each row', ['every row']], ['each scene', ['every scene']], ['how many', ['how many photos', 'count']],
  ['export', ['save out', 'write out']], ['sort by', ['order by', 'rank by']], ['newest first', ['latest first', 'most recent first']], ['the keepers', ['my keepers', 'what I kept', 'the picks']],
  ['skyline', ['city skyline', 'skyline shots']], ['river', ['riverside', 'river bank']], ['market', ['market stalls']], ['the cars', ['the vehicles']], ['remove', ['erase', 'take out']],
  ['stack these', ['group these into a stack', 'make these one stack']], ['go to', ['jump to', 'scroll to']], ['one at a time', ['one by one', 'one after another']], ['full screen', ['fullscreen', 'big']],
];
const FRAMES = [[s => 'can you ' + s, 'can-you'], [s => s + ' please', 'please'], [s => 'please ' + s, 'please-'], [s => 'i want ' + s, 'i-want'], [s => "let's " + s, 'lets'], [s => 'ok, ' + s, 'ok'],
  [s => s + ' for me', 'for-me'], [s => s.toLowerCase().replace(/[.,?!;:]/g, ''), 'flat'], [s => s.charAt(0).toUpperCase() + s.slice(1) + '.', 'cap'], [s => 'hey ' + s, 'hey'], [s => 'could you ' + s + '?', 'could']];
const NB = { a: 'qs', b: 'vn', c: 'xv', d: 'sf', e: 'wr', f: 'dg', g: 'fh', h: 'gj', i: 'uo', j: 'hk', k: 'jl', l: 'k', m: 'n', n: 'bm', o: 'ip', p: 'o', q: 'w', r: 'et', s: 'ad', t: 'ry', u: 'yi', v: 'cb', w: 'qe', x: 'zc', y: 'tu', z: 'x' };
function typo(s) { const ws = s.split(' '), idx = ws.map((w, i) => /^[a-z]{4,}$/i.test(w) ? i : -1).filter(i => i >= 0); if (!idx.length) return null; const i = pick(idx), w = ws[i], k = 1 + Math.floor(rnd() * (w.length - 2)), how = Math.floor(rnd() * 4);
  ws[i] = how === 0 ? w.slice(0, k) + w[k + 1] + w[k] + w.slice(k + 2) : how === 1 ? w.slice(0, k) + w.slice(k + 1) : how === 2 ? w.slice(0, k) + w[k] + w.slice(k) : w.slice(0, k) + ((NB[w[k].toLowerCase()] || w[k])[0]) + w.slice(k + 1); return ws.join(' '); }
function paras(s) { const outs = []; for (const [a, B] of SWAP) { const re = new RegExp('\\b' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i'); if (re.test(s)) for (const b of B) outs.push(s.replace(re, b)); } return outs; }

// ---- rows ---------------------------------------------------------------------------------------------
const rows = [], seen = new Set(), stats = { rejected: 0, dup: 0, why: {} };
const add = r => { const k = (r.turns ? r.turns.map(t => t.ask).join(' ⟶ ') + ' ⟶ ' : '') + r.ask.toLowerCase().trim() + (r.ctx ? ' ' + JSON.stringify(r.ctx) : ''); if (seen.has(k)) { stats.dup++; return; }
  const c = checkRow(raw, r, fresh()); if (c.verdict === 'reject') { stats.rejected++; stats.why[c.why.split(':')[0]] = (stats.why[c.why.split(':')[0]] || 0) + 1; return; } seen.add(k); r.verdict = c.verdict; rows.push(r); };
const base = s => ({ family: s.family, seed: s.id, cat: s.cat, src: s.src, program: s.program, ...(s.ctx ? { ctx: s.ctx } : {}) });
for (const s of seeds) add({ id: s.id, kind: 'seed', ask: s.ask, ...base(s) });
for (const s of seeds) {
  const P = paras(s.ask); for (const [i, a] of P.slice(0, 5).entries()) add({ id: s.id + '.p' + i, kind: 'para', ask: a, ...base(s) });
  const F = FRAMES.slice().sort(() => rnd() - 0.5).slice(0, 3); for (const [f, n] of F) add({ id: s.id + '.f-' + n, kind: 'frame', ask: f(P.length && rnd() < 0.5 ? pick(P) : s.ask), ...base(s) });
  for (let k = 0; k < 3; k++) { const t = typo(k === 2 && P.length ? pick(P) : s.ask); if (t) add({ id: s.id + '.t' + k, kind: 'typo', ask: t, ...base(s) }); }
}
// compounds: a context-free find / arrange / decide / transform seed, then one of another kind
const free = seeds.filter(s => !s.ctx && !['clarify', 'decline', 'query', 'followup'].includes(s.cat) && !JSON.stringify(s.program).includes('"if"') && !JSON.stringify(s.program).includes('"for"'));
const second = free.filter(s => ['arrange', 'view', 'decide', 'transform', 'create'].includes(s.cat));
const rename = (prog, suf) => JSON.parse(JSON.stringify(prog).replace(/"let":"([a-z0-9_]+)"/g, (m, n) => '"let":"' + n + suf + '"').replace(/"\$([a-z0-9_]+)"/g, (m, n) => '"$' + n + suf + '"'));
const JOIN = [', then ', ' and then ', '; ', ' then ', ', and '];
for (let k = 0; k < 900 && rows.length < +val('--target', 4000); k++) { const a = pick(free.filter(s => ['find', 'arrange'].includes(s.cat))), b = pick(second); if (a.family === b.family) continue;
  const ask_ = (a.ask.replace(/[.?!]$/, '') + pick(JOIN) + b.ask.charAt(0).toLowerCase() + b.ask.slice(1));
  add({ id: 'c' + k + '.' + a.id + '+' + b.id, kind: 'compound', family: a.family + '+' + b.family, parts: [a.family, b.family], seed: a.id + '+' + b.id, cat: 'chain', src: 'compound', ask: ask_, program: { v: 1, do: [...rename(a.program, 'a').do, ...rename(b.program, 'b').do] } }); }
// follow-ups: turn 1 is a find seed with no context; turn 2 is about its result
const FU = [
  ['now keep the sharpest of them', { v: 1, do: [{ op: 'keep', on: { best: 'sharp', n: 1, in: '@last' } }] }, 'fu-keep1'],
  ['keep them all', { v: 1, do: [{ op: 'keep', on: '@last' }] }, 'fu-keepall'],
  ['show them one at a time', { v: 1, do: [{ op: 'tv', on: '@last', kind: 'strip' }] }, 'fu-strip'],
  ['compare the best two', { v: 1, do: [{ op: 'tv', on: { best: 'score', n: 2, in: '@last' }, kind: 'compare' }] }, 'fu-compare'],
  ['make them warmer', { v: 1, do: [{ op: 'look', on: '@last', key: 'wb', by: 400 }] }, 'fu-warmer'],
  ['crop them 4:5', { v: 1, do: [{ op: 'crop', on: '@last', ratio: '4:5', anchor: 'subject' }] }, 'fu-crop'],
  ['how many is that', { v: 1, do: [{ op: 'count', on: '@last' }] }, 'fu-count'],
  ['save them as a set called picks', { v: 1, do: [{ op: 'set', on: '@last', name: 'picks' }] }, 'fu-set'],
  ['just the sharp ones', { v: 1, do: [{ op: 'view', on: { where: { is: 'sharp' }, in: '@last' } }] }, 'fu-sharp'],
  ['now by camera', { v: 1, do: [{ op: 'view', on: '@last' }, { op: 'group', by: 'body' }] }, 'fu-bycam'],
  ['not the soft ones', { v: 1, do: [{ op: 'view', on: { where: { not: { is: 'soft' } }, in: '@last' } }] }, 'fu-notsoft'],
  ['best 3 of those', { v: 1, do: [{ op: 'view', on: { best: 'score', n: 3, in: '@last' } }] }, 'fu-best3'],
  ['sharpest first', { v: 1, do: [{ op: 'view', on: '@last' }, { op: 'order', by: 'sharp', dir: 'desc' }] }, 'fu-sharpfirst'],
  ['open their stacks', { v: 1, do: [{ op: 'view', on: '@last' }, { op: 'stacks', v: 'open' }] }, 'fu-unfurl'],
];
const finds = seeds.filter(s => s.cat === 'find' && !s.ctx && JSON.stringify(s.program).startsWith('{"v":1,"do":[{"op":"view"'));
for (let k = 0; k < 700 && rows.length < +val('--target', 4000) + 300; k++) { const a = pick(finds), [q, prog, fam] = pick(FU), qq = rnd() < 0.3 ? (paras(q)[0] || q) : q;
  add({ id: 'u' + k + '.' + a.id + '.' + fam, kind: 'followup', family: fam, parts: [a.family, fam], seed: a.id, cat: 'followup', src: 'followup', ask: qq, turns: [{ ask: a.ask, program: a.program }], program: prog }); }

// ---- the split ------------------------------------------------------------------------------------------
const fams = [...new Set(seeds.map(s => s.family).concat(FU.map(f => f[2])))].sort((a, b) => hash(a + 'split') - hash(b + 'split'));
const heldFam = new Set(), famOf = r => r.parts || [r.family];
// hold out families in hash order, within each kind of ask, until each kind gives its share; owner families are taken first in each kind
const byCat = new Map(); for (const s of seeds) { if (!byCat.has(s.cat)) byCat.set(s.cat, []); if (!byCat.get(s.cat).includes(s.family)) byCat.get(s.cat).push(s.family); }
const owner = new Set(seeds.filter(s => s.src === 'owner').map(s => s.family));
for (const [, F] of byCat) { const L = F.slice().sort((a, b) => (owner.has(b) - owner.has(a)) || hash(a + 'split') - hash(b + 'split')); L.slice(0, Math.max(1, Math.round(L.length * 0.2))).forEach(f => heldFam.add(f)); }
['fu-compare', 'fu-set', 'fu-notsoft'].forEach(f => heldFam.add(f));
const isHeld = r => famOf(r).some(f => heldFam.has(f)), H = rows.filter(isHeld).sort((a, b) => hash(a.id) - hash(b.id));
// 300 held: every held seed, then the rest spread over kinds
const heldIds = new Set(H.filter(r => r.kind === 'seed').map(r => r.id)); { const Q = ['compound', 'followup', 'para', 'frame', 'typo'].map(k => H.filter(r => r.kind === k)); for (let i = 0; heldIds.size < 300 && Q.some(q => q.length > i); i++) for (const q of Q) if (q[i] && heldIds.size < 300) heldIds.add(q[i].id); } // round robin over kinds
for (const r of H) { if (heldIds.size >= 300) break; heldIds.add(r.id); }
rows.forEach(r => { r.split = heldIds.has(r.id) ? 'held' : isHeld(r) ? 'spare' : 'train'; });
fs.writeFileSync(out, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
const cnt = k => rows.reduce((m, r) => (m[r[k]] = (m[r[k]] || 0) + 1, m), {});
console.log(JSON.stringify({ seeds: seeds.length, rows: rows.length, kind: cnt('kind'), split: cnt('split'), verdict: cnt('verdict'), heldFamilies: heldFam.size, families: fams.length, ...stats }));
