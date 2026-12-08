// Skim's planner data set: (the brief for a made-up shoot, what the editor typed) → {"steps":[…],"cant":[…]}.
//   node Tools/skim-planner/gen.mjs [--train 1500] [--held 420] [--seed 1]   → ~/LuminaEvidence/skim-planner/data/
//   node Tools/skim-planner/gen.mjs --suite 2 [--train 1500] [--held 360]    → …/data2/: the second set (phrases.mjs "suite 2": hands off,
//     thinking aloud, favours, opinions, ifs, somebody's word, afterthoughts, a changed action, talk that asks nothing, jargon), other
//     shoots, longer sentences; its held rows are a second test, and its train rows stay clear of both held sets
// A sentence is one to six parts (an action, a search, a question, a wish, a whole step), typed from tidy to broken, glued the
// way people run things together. It goes through the page's own splitter (steps) and reader (loose), and a row is made exactly
// where the page would ask the Mac's model: a sentence or a clause the reader answers with kind 'find'. Gold steps are run on the
// shoot (run.mjs): every one must read, none may move the views. Held rows use held frames and shoots; train rows never do.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { A, shoot, reader, rng, pick } from './world.mjs'; import { run, unsure } from './run.mjs'; import * as P from './phrases.mjs'; import { legacy } from './legacy.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SUITE = +arg('suite', 1), EV = path.join(os.homedir(), 'LuminaEvidence/skim-planner'), OUT = arg('out', path.join(EV, SUITE === 2 ? 'data2' : 'data')), NTRAIN = +arg('train', 1500), NHELD = +arg('held', SUITE === 2 ? 360 : 420), SEED = +arg('seed', 1);
if (fs.existsSync(path.join(os.homedir(), 'LuminaEvidence/.tests-off'))) { console.error('~/LuminaEvidence/.tests-off is present: not starting'); process.exit(75); }
const ORDW = {1:['one', 'first'], 2:['two', 'second'], 3:['three', 'third'], 4:['four', 'fourth']}, FLAWS = ['shaky', 'soft', 'dark', 'bright', 'accidental', 'crushed'];
const fill = (f, m) => f.replace(/\{(\w+)\}/g, (x, k) => m[k] != null ? m[k] : x), nrm = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const wp = (r, W) => { let x = r() * W.reduce((a, w) => a + w[1], 0); for (const w of W) if ((x -= w[1]) < 0) return w[0]; return W[0][0]; };

// what this shoot's brief offers, read from the brief itself
function vocab(W) { const B = W.brief, line = h => { const m = new RegExp(h + '([^\\n]*?)\\.(?: They|\\n|$)').exec(B); return m ? m[1].split(' · ') : []; };
  const who = line('Words that name clips: '), ord = line('Orders and groups, alone or after words that name clips: '), hm = /show the rough clips he has not decided on, "([^"]+)"/.exec(B), help = hm ? hm[1] : 'undecided';
  return {who:new Set(who), ord, help, rough:help.replace(/^undecided ?/, ''), days:who.filter(w => /^day \d$/.test(w)).map(w => +w.slice(4))}; }

function maker(sh, W, V, r, split) {
  const F = L => pick(r, L[split]), X = L => split === 'H' ? (r() < 0.6 && L.H.length ? pick(r, L.H) : pick(r, L.T)) : pick(r, L.T);
  const has = s => { const R = W.read(s); return !!R && R.kind === 'view' && R.bands.some(b => b.ids.length); };
  const np = K => { const k = P.KINDS[K], useAdj = k.adj.T.length && r() < 0.55; return useAdj ? fill(X(P.NPF), {a:X(k.adj)}) : X(k.np); };
  const day = () => { if (!V.days.length) return null; const n = pick(r, V.days); return {n, text:fill(X(P.DAYF), {n, w:ORDW[n][0], o:ORDW[n][1]})}; };
  // a set of clips, named loosely: {step, text}; absent: the shoot has none (kept one time in four: the page then says "none …")
  const named = () => { for (let i = 0; i < 12; i++) { let K = pick(r, Object.keys(P.KINDS)), step = K, text = np(K);
      if (FLAWS.includes(K) && r() < 0.18) { const K2 = pick(r, FLAWS.filter(k => k !== K)); step = K + ' or ' + K2; text = text + pick(r, [' and ', ' or ', ' along with ']) + np(K2); }
      else if (r() < 0.3) { const d = day(); if (d) { step = 'day ' + d.n + ' ' + K; text = r() < 0.5 ? text + pick(r, split === 'H' ? [' off ', ' out of '] : [' from ', ' on ']) + d.text : d.text + pick(r, [': ', ', ']) + text; } }
      if (has(step) || r() < 0.2) return {step, text, K}; } return null; };
  const adjK = () => { const L = Object.keys(P.KINDS).filter(k => P.KINDS[k].adj.T.length && has(k)); return L.length ? pick(r, L) : null; };
  const order = () => { const L = V.ord.filter(o => P.ORD[o]); return L.length ? pick(r, L) : null; };
  const one = (intent, text, steps, cant, more) => ({intent, text, steps, cant:cant || [], ...(more || {})});
  const I = {
    show() { const N = named(); return N && one('show', fill(F(P.SHOW), {X:N.text}), [N.step]); },
    askq() { const f = F(P.ASKQ); if (/\{a\}/.test(f)) { const K = adjK(); return K && one('question', fill(f, {a:X(P.KINDS[K].adj)}), [K]); } const N = named(); return N && one('question', fill(f, {X:N.text}), [N.step]); },
    order() { const O = order(); if (!O) return null; const ph = X(P.ORD[O]); if (r() < 0.45) { const lead = split === 'H' ? pick(r, ['lay it all out {O}', '{O} would be ideal', 'have them {O}']) : pick(r, ['line them up {O}', 'can you put these {O}', '{O} please', 'i want it {O}', '{O}']); return one('order', fill(lead, {O:ph}), [O]); }
      const N = named(); if (!N || / or /.test(N.step) || /^by /.test(O) && !has(N.step + ' ' + O)) return null; return one('order', fill(pick(r, P.ORDF[split].filter(f => /\{X\}/.test(f))), {X:N.text, O:ph}), [N.step + ' ' + O]); },
    mark() { const act = wp(r, [['cut', 5], ['keep', 3], ['maybe', 1], ['unmark', 1]]), N = named(); return N && one('mark', fill(F(P.MARK[act]), {X:N.text}), [N.step, act + ' those']); },
    look() { const dir = pick(r, Object.keys(P.LOOK)), f = F(P.LOOK[dir]); if (r() < 0.4) return one('look', fill(f, {X:X(P.ALLX)}), ['all clips ' + dir]); const N = named(); return N && one('look', fill(f, {X:N.text}), [N.step, 'those ' + dir]); },
    help() { const d = r() < 0.35 ? day() : null; return d ? one('help', fill(F(P.HELPD), {D:d.text}), ['day ' + d.n + ' ' + (V.rough || 'undecided')]) : one('help', F(P.HELP), [V.help]); },
    best() { if (!V.who.has('usable')) return null; const d = r() < 0.25 ? day() : null; return d ? one('best', F(P.BEST) + pick(r, [' from ', ' on ']) + d.text, ['day ' + d.n + ' usable sharpest first']) : one('best', F(P.BEST), ['usable sharpest first']); },
    worst() { return V.who.has('the bad ones') ? one('worst', F(P.WORST), ['the bad ones']) : null; },
    over() { const s = V.days.length > 1 && V.ord.includes('by day') ? 'by day' : V.ord.includes('by length') ? 'by length' : null; return s && one('describe', F(P.OVER), [s]); },
    vs() { const p = pick(r, P.VSP), s = p[0] + ' vs ' + p[1]; return has(s) ? one('compare', fill(F(P.VS), {a:p[2], b:p[3]}), [s]) : null; },
    wishv() { const N = named(); return N && one('wish', fill(F(P.WISHV), {X:N.text}), [N.step]); },
    wisho() { const O = order(); return O && one('wish', fill(F(P.WISHO), {O:X(P.ORD[O])}), [O]); },
    thing() { const t = X(P.THING); return one('search', fill(F(P.THINGF), {t:t[0], t0:t[1]}), [], [t[0]]); },
    mood() { const m = X(P.MOOD); return one('search', fill(F(P.MOODF), {m}), [], [m]); },
    part() { const p = X(P.PART); return one('search', fill(F(P.PARTF), {p}), [], [p]); },
    style() { const s = X(P.STYLE); return one('beyond', fill(F(P.STYLEF), {s}), [], ['look like ' + s]); },
    tell() { const t = F(P.TELL); return one('describe', t, [], [t]); },
    beyond() { const t = F(P.BEYOND); return one('beyond', t, [], [t.replace(/^(?:i wish (?:this would just|it could)|wish it (?:could|would)|if only it could|wouldnt it be great if it) /, '')]); },
    pvon() { return one('rec709', F(P.PVON), ['rec709 on']); }, pvoff() { return one('rec709', F(P.PVOFF), ['rec709 off']); },
    prop() { return one('windows', F(P.PROP), ['propose windows']); }, wait() { return one('wait', F(P.WAIT), ['wait for me']); },
    fsd() { return one('folders', F(P.FSD), ['folders by selected then days']); }, fd() { return one('folders', F(P.FD), ['folders by day']); },
    follow() { const s = pick(r, Object.keys(P.FOLLOW)); return one('follow', F(P.FOLLOW[s]), [s], [], {follow:true}); },
    fix() { const N1 = named(), N2 = named(); if (!N1 || !N2 || N1.step === N2.step) return null; const act = r() < 0.6 ? pick(r, ['cut', 'keep']) : null;
      return one('change of mind', fill(act ? F(P.MARK[act]) : F(P.SHOW), {X:N1.text}) + F(P.FIX) + N2.text, act ? [N2.step, act + ' those'] : [N2.step]); },
  };
  Object.assign(I, {
    guard() { const N = named(); return N && one('hands off', fill(F(P.GUARD), {X:N.text}), [N.step]); },
    muse() { const N = named(); return N && one('thinking aloud', fill(F(P.MUSE), {X:N.text}), [N.step]); },
    polite() { const act = r() < 0.65 ? 'cut' : 'keep', N = named(); return N && one('favour', fill(F(P.POLITE[act]), {X:N.text}), [N.step, act + ' those']); },
    opinion() { const N = named(); return N && one('question', fill(F(P.OPINION), {X:N.text}), [N.step]); },
    cond() { const K = adjK(); if (!K) return null; const act = wp(r, [['cut', 5], ['keep', 2], ['show', 3]]); return one('if', fill(F(P.COND[act]), {a:X(P.KINDS[K].adj)}), act === 'show' ? [K] : [K, act + ' those']); },
    said() { const act = wp(r, [['cut', 4], ['keep', 2], ['show', 4]]), N = named(); return N && one('somebody said', fill(F(P.SAID[act]), {X:N.text}), act === 'show' ? [N.step] : [N.step, act + ' those']); },
    after() { const d = day(); if (!d) return null; for (let i = 0; i < 6; i++) { const K = pick(r, Object.keys(P.KINDS)), s = 'day ' + d.n + ' ' + K; if (!has(s)) continue; const act = wp(r, [['cut', 4], ['keep', 2], ['show', 4]]);
        return one('afterthought', fill(act === 'show' ? F(P.SHOW) : F(P.MARK[act]), {X:np(K)}) + fill(F(P.AFTER), {D:d.text, n:d.n}), act === 'show' ? [s] : [s, act + ' those']); } return null; },
    swap() { const N = named(), f = F(P.SWAP); return N && one('change of mind', fill(f[0], {X:N.text}), f[1] ? [N.step, f[1] + ' those'] : [N.step]); },
    chat() { return one('chat', F(P.CHAT), []); },
    tech() { for (let i = 0; i < 6; i++) { const f = F(P.TECH), s = f[1][0]; if (/^(?:rec709|propose|all clips)/.test(s) || (/ first$/.test(s) ? V.ord.includes(s) : has(s))) return one('jargon', f[0], f[1]); } return null; },
    diag() { const d = day(); if (!d) return null; const f = F(P.DIAG), s = 'day ' + d.n + ' ' + f[1]; return V.who.has(f[1]) && has(s) ? one('question', fill(f[0], {D:d.text}), [s]) : null; },
    buried() { const inner = I[pick(r, ['show', 'mark', 'look', 'order', 'thing', 'pvon', 'prop', 'polite', 'guard', 'tech'])](); return inner && one('buried', F(P.CHAT) + X(P.ANYWAY) + inner.text, inner.steps, inner.cant); },
  });
  const MIX2 = [['guard', 8], ['muse', 7], ['polite', 9], ['opinion', 7], ['cond', 8], ['said', 8], ['after', 7], ['swap', 8], ['chat', 7], ['tech', 9], ['diag', 4], ['buried', 9],
    ['show', 3], ['askq', 3], ['order', 4], ['mark', 6], ['look', 5], ['help', 3], ['best', 2], ['vs', 3], ['thing', 5], ['mood', 2], ['beyond', 3], ['pvon', 2], ['prop', 3], ['wait', 3], ['fsd', 3], ['fd', 2], ['fix', 2]];
  const MIX1 = [['show', 7], ['askq', 5], ['order', 8], ['mark', 14], ['look', 8], ['help', 6], ['best', 4], ['worst', 3], ['over', 3], ['vs', 7], ['wishv', 3], ['wisho', 2], ['thing', 9], ['mood', 3], ['part', 3], ['style', 2], ['tell', 2], ['beyond', 5], ['pvon', 4], ['pvoff', 2], ['prop', 5], ['wait', 3], ['fsd', 5], ['fd', 4], ['fix', 4]];
  const part = prev => { for (let i = 0; i < 8; i++) { const k = prev && prev.view && r() < 0.3 ? 'follow' : wp(r, SUITE === 2 ? MIX2 : MIX1), p = I[k](); if (p) return p; } return null; };
  return {part, F, X};
}

// one sentence → the rows the page would send to the model, and the sentence itself (for the end-to-end score)
function sentence(seed, split) {
  const r = rng(seed * 31 + (split === 'H' ? 7 : 3) + (SUITE === 2 ? 11 : 0)), sh = shoot((split === 'H' ? 100000 : 0) + (SUITE === 2 ? (split === 'H' ? 401 : 4001) : 1) + Math.floor(r() * (split === 'H' ? 400 : 4000))), W = reader(sh), V = vocab(W), M = maker(sh, W, V, r, split);
  const type = wp(r, SUITE === 2 ? [['single', 30], ['split', 28], ['runon', 42]] : [['single', 32], ['split', 30], ['runon', 38]]), n = type === 'single' ? 1 : type === 'split' ? wp(r, SUITE === 2 ? [[2, 20], [3, 28], [4, 24], [5, 16], [6, 12]] : [[2, 30], [3, 28], [4, 22], [5, 12], [6, 8]]) : wp(r, SUITE === 2 ? [[2, 14], [3, 26], [4, 32], [5, 28]] : [[2, 18], [3, 28], [4, 30], [5, 24]]), level = wp(r, [[0, 25], [1, 33], [2, 26], [3, 16]]), parts = []; let prev = null;
  for (let i = 0; i < n; i++) { const p = M.part(prev); if (!p) return null; p.view = !p.follow && p.steps.length === 1 && !/^(?:rec709|propose|wait|folders|all clips)/.test(p.steps[0]); parts.push(p); prev = p; }
  if (n === 1 && parts[0].follow) return null;
  // typed: each part at the sentence's level of mess; a lone part may get a lead-in, a ramble, a reason, an ending
  let texts = parts.map(p => P.mess(p.text, r, level));
  if (n === 1) { let t = texts[0]; if (r() < 0.14) t = M.X(P.RAMBLE) + ' ' + t; else if (r() < 0.28) t = M.X(P.PRE) + ' ' + t; if (r() < 0.12 && parts[0].intent !== 'question') t = t + ' ' + M.X(P.REASON); else if (r() < 0.2) t = t + ' ' + M.X(P.SUF); texts = [t]; }
  const groups = [[0]]; let q = texts[0];
  for (let i = 1; i < n; i++) { const cut = type === 'runon' ? false : parts[i].follow ? r() < 0.9 : r() < 0.75, g = cut ? M.X(P.SPLIT) : M.X(P.JOIN); q += g + texts[i]; if (cut) groups.push([i]); else groups[groups.length - 1].push(i); }
  if (n > 1) { const k = r(); if (k < 0.15) q = M.X(P.RAMBLE) + ' ' + q; else if (k < 0.35) q = M.X(P.PRE) + ' ' + q; if (type === 'runon' && r() < 0.12) q = q + ' ' + M.X(P.REASON); }
  q = q.trim(); if (q.length > 400) return null;
  const C = A.steps(q); if (C.length !== groups.length) return null;
  const gtext = g => g.map(i => texts[i]).join(' '), R0 = W.read(q), reads = C.map(c => W.read(c)), NEW = {pv:1, propose:1, folders:1, wait:1};
  for (let k = 0; k < C.length; k++) { const a = nrm(C[k]).split(' '), b = nrm(gtext(groups[k])).split(' '); if (Math.abs(a.length - b.length) > 5 || a.slice(-2).join(' ') !== b.slice(-2).join(' ')) return null; }
  const multi = C.length > 1 && (!R0 || R0.kind === 'none' || R0.kind === 'find' || reads.some(x => x && NEW[x.kind]));
  if (C.length > 1 && !multi) return null;   // the reader takes the whole sentence as one reading: the model is never asked
  const rows = [], gs = []; let before = [];
  for (let k = 0; k < C.length; k++) { const g = groups[k], gold = {steps:g.flatMap(i => parts[i].steps), cant:[...new Set(g.flatMap(i => parts[i].cant))]}, user = (C.length === 1 ? q : C[k]).slice(0, 400), kind = C.length === 1 ? R0 && R0.kind : reads[k] && reads[k].kind;
    const sofar = run(sh, before), shown = g.some(i => parts[i].follow) && sofar.shown ? sofar.shown : null, G = run(sh, gold.steps, shown);
    if (gold.steps.length > 6 || G.unread || G.nav) return null;
    const did = G.changes.length || G.moves.length || G.view != null, absent = G.empty > 0;
    if (gold.steps.length && (!did || absent) && !(absent && !G.changes.length && r() < 0.5)) return null;   // gold that does nothing here: only "none of those", sometimes
    if (g.some(i => parts[i].follow) && !shown) return null;
    const row = {user, gold, shown, absent, find:kind === 'find' || !kind || (SUITE === 2 && kind === 'marks' && unsure(user)),   // suite 2: the page as of 2026-12-08 puts a mark it is unsure of to the model
      intent:[...new Set(g.map(i => parts[i].intent))].join('+'), nparts:g.length, level, words:user.split(/\s+/).length, src:C.length === 1 ? (n === 1 ? 'single' : 'run-on') : 'clause', shoot:sh.seed, sys:W.brief};
    { const R1 = kind === 'marks' ? run(sh, [user], shown) : null; if (R1 && R1.changes.some(c => G.changes.indexOf(c) < 0)) wrong.push({user, intent:row.intent, reader:R1.said, gold:gold.steps, still:!row.find && run(sh, [user], shown, false, {his:[user]}).changes.some(c => G.changes.indexOf(c) < 0)}); }
    if (!row.find) row.same = run(sh, [user], shown, false, {his:[user]}).sig === G.sig;
    rows.push(row); gs.push({clause:C[k], gold, find:row.find}); before = before.concat(gold.steps); }
  return {q, shoot:sh.seed, level, nparts:n, rows, groups:gs};
}

const sets = {T:[], H:[]}, sents = [], seen = new Set(), stat = {tried:0, made:0}, wrong = [], ID = SUITE === 2 ? '2-' : '';
for (const split of ['H', 'T']) { const want = split === 'H' ? NHELD : NTRAIN, extra = []; let s = SEED * 1000003;
  while (sets[split].length < want && stat.tried < 400000) { stat.tried++; const S = sentence(s++, split); if (!S) continue; stat.made++; let any = false;
    for (const row of S.rows) { const key = nrm(row.user); if (seen.has(key)) continue;
      if (row.find && (sets[split].length < want * 0.82 || row.words > 20)) { seen.add(key); row.id = split + ID + sets[split].length; row.sent = split === 'H' && S.rows.length > 1 ? 's' + ID + sents.length : null; sets[split].push(row); any = true; }
      else if (split === 'T' && row.same && extra.length < want * 0.25 && sets[split].length % 3 === 0) { seen.add(key); extra.push(row); } }
    if (split === 'H' && any && S.rows.length > 1) sents.push({id:'s' + ID + sents.length, q:S.q, shoot:S.shoot, level:S.level, groups:S.groups.map((g, k) => ({...g, row:S.rows[k].id || null}))}); }
  if (split === 'T') extra.forEach((row, i) => { row.id = 'R' + ID + i; sets.T.push(row); }); }
// the held rows stay unseen: a train row within one word of a held one is dropped
const L = SUITE === 2 ? {rows:[], sentences:[]} : legacy(), heldAll = sets.H.concat(L.rows), other = SUITE === 2 ? fs.readFileSync(path.join(EV, 'data/held.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [], hk = heldAll.concat(other).map(r => nrm(r.user).split(' '));
const near = w => hk.some(h => { if (Math.abs(h.length - w.length) > 1) return false; let i = 0, j = 0, d = 0; while (i < h.length && j < w.length) { if (h[i] === w[j]) { i++; j++; } else { d++; if (d > 1) return false; if (h.length > w.length) i++; else if (w.length > h.length) j++; else { i++; j++; } } } return d + (h.length - i) + (w.length - j) <= 1; });
const train0 = sets.T.filter(r => !near(nrm(r.user).split(' '))), rs = rng(SEED + 99), order = train0.map(r => [rs(), r]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
const val = order.slice(0, Math.min(120, order.length >> 3)), train = order.slice(val.length);
const chat = r => ({messages:[{role:'system', content:r.sys}, {role:'user', content:r.user}, {role:'assistant', content:JSON.stringify(r.gold)}], id:r.id, intent:r.intent});
const held = r => ({id:r.id, system:r.sys, user:r.user, gold:r.gold, shown:r.shown || null, absent:!!r.absent, find:r.find !== false, intent:r.intent, nparts:r.nparts || 1, level:r.level == null ? null : r.level, words:r.user.split(/\s+/).length, src:r.src, shoot:r.shoot, sent:r.sent || null, group:r.group || 'new'});
fs.mkdirSync(OUT, {recursive:true}); const w = (f, Lx) => fs.writeFileSync(path.join(OUT, f), Lx.map(o => JSON.stringify(o)).join('\n') + '\n');
w('train.jsonl', train.map(chat)); w('val.jsonl', val.map(chat)); w('held.jsonl', heldAll.map(held)); w('held-sentences.jsonl', sents.concat(L.sentences)); w('train-meta.jsonl', train.map(r => ({...held(r), system:undefined})));
const by = (Lx, f) => { const m = {}; Lx.forEach(r => { const k = f(r); m[k] = (m[k] || 0) + 1; }); return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1])); }, len = r => r.words <= 6 ? 'short' : r.words <= 20 ? 'medium' : r.words <= 45 ? 'long' : 'very long';
const S = {...stat, train:train.length, val:val.length, held:sets.H.length, legacy:L.rows.length, sentences:sents.length + L.sentences.length, dropped_near_held:sets.T.length - train0.length,
  train_by:{intent:by(train, r => r.intent.split('+').length > 1 ? 'combo' : r.intent), length:by(train, len), level:by(train, r => r.level), src:by(train, r => r.src), find:by(train, r => r.find), cant:by(train, r => r.gold.steps.length ? (r.gold.cant.length ? 'steps+cant' : 'steps') : r.gold.cant.length ? 'cant' : 'nothing asked'), nsteps:by(train, r => r.gold.steps.length)},
  held_by:{intent:by(sets.H, r => r.intent.split('+').length > 1 ? 'combo' : r.intent), length:by(sets.H, len), level:by(sets.H, r => r.level), src:by(sets.H, r => r.src), cant:by(sets.H, r => r.gold.steps.length ? (r.gold.cant.length ? 'steps+cant' : 'steps') : r.gold.cant.length ? 'cant' : 'nothing asked'), nsteps:by(sets.H, r => r.gold.steps.length)},
  reader_changes_what_gold_does_not:{before_page_change:wrong.length, after:wrong.filter(w => w.still).length, by:by(wrong, w => w.intent.split('+').length > 1 ? 'combo' : w.intent), still_by:by(wrong.filter(w => w.still), w => w.intent.split('+').length > 1 ? 'combo' : w.intent)},
  sys_chars_p50:train.map(r => r.sys.length).sort((a, b) => a - b)[train.length >> 1]};
fs.writeFileSync(path.join(OUT, 'stats.json'), JSON.stringify(S, null, 1)); w('reader-wrong.jsonl', wrong); console.log(JSON.stringify(S, null, 1));
