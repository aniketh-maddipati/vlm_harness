// Scores a model's answers on the held rows, with the page's own run of them (run.mjs), and whole compound sentences end to end.
//   node Tools/skim-planner/score.mjs --preds <name>.preds.jsonl [--name x]   → eval/<name>.score.json and a table
// ok: every step reads, none moves the views or has nothing to act on, a change only where the sentence asks for one, cant where it
// names what nobody can measure, something done where something was asked. exact: ok, and the clips changed, the steps taken and the
// view left up are the gold's. unsafe: a clip marked or given a look that the gold does not touch.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { shoot, fixed, reader } from './world.mjs'; import { run, score } from './run.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; }, EV = path.join(os.homedir(), 'LuminaEvidence/skim-planner');
const jl = f => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)), PF = arg('preds'), NAME = arg('name', path.basename(PF).replace(/\.preds\.jsonl$|\.jsonl$/, ''));
const held = jl(arg('held', path.join(EV, 'data/held.jsonl'))), sents = jl(arg('sentences', path.join(EV, 'data/held-sentences.jsonl'))), preds = new Map(jl(PF).map(p => [p.id, p]));
const SH = new Map(), sh = s => { if (!SH.has(s)) SH.set(s, s === 'fixed' ? fixed() : shoot(s)); return SH.get(s); };
const parse = t => { if (!t) return null; try { return JSON.parse(t); } catch (e) {} const a = t.indexOf('{'), b = t.lastIndexOf('}'); if (a >= 0 && b > a) try { return JSON.parse(t.slice(a, b + 1)); } catch (e) {} return null; };
const res = new Map(), rowsOut = [];
for (const r of held) { const p = preds.get(r.id); if (!p) continue; const pred = parse(p.text), s = score(sh(r.shoot), r, pred); res.set(r.id, {...s, ms:p.ms, pred}); rowsOut.push({id:r.id, group:r.group, user:r.user, gold:r.gold, pred, ok:s.ok, exact:s.exact, unsafe:s.unsafe, bad:s.bad, said:s.said, ms:p.ms}); }
const len = r => r.words <= 6 ? 'short (≤6 words)' : r.words <= 20 ? 'medium (7–20)' : 'long (21+)', kind = r => r.gold.steps.length ? (r.gold.cant.length ? 'steps + cant' : 'steps') : r.gold.cant.length ? 'cant only' : 'nothing asked';
const pct = (a, b) => b ? (100 * a / b).toFixed(1) : '–', agg = L => { const X = L.map(r => res.get(r.id)).filter(Boolean); return {n:X.length, ok:X.filter(x => x.ok).length, exact:X.filter(x => x.exact).length, unsafe:X.filter(x => x.unsafe).length}; };
const line = (name, L) => { const a = agg(L); return {name, ...a, ok_pct:+pct(a.ok, a.n) || 0, exact_pct:+pct(a.exact, a.n) || 0}; };
const NEW = held.filter(r => r.group === 'new' && res.has(r.id)), T = [], cut = (title, f, order) => { const K = order || [...new Set(NEW.map(f))].sort(); K.forEach(k => T.push(line(title + ': ' + k, NEW.filter(r => f(r) === k)))); };
T.push(line('held-out, all', NEW)); cut('length', len, ['short (≤6 words)', 'medium (7–20)', 'long (21+)']); cut('typing', r => ['as written', 'light mess', 'messy', 'broken'][r.level]); cut('came as', r => r.src);
cut('gold', kind, ['steps', 'steps + cant', 'cant only', 'nothing asked'].filter(k => NEW.some(r => kind(r) === k))); cut('gold steps', r => r.gold.steps.length >= 3 ? '3 to 6' : String(r.gold.steps.length), ['1', '2', '3 to 6']); cut('intent', r => /\+/.test(r.intent) ? 'combo' : r.intent);
for (const g of ['brief-eval', 'run', 'owner']) { T.push(line('earlier sentences · ' + g + ' (asked of the model today)', held.filter(r => r.group === g && r.find))); T.push(line('earlier sentences · ' + g + ' (all)', held.filter(r => r.group === g))); }
// whole compound sentences, as the page runs them: the reader's clauses as he typed them, the model's steps for the rest (at most 6 a clause, only steps that read; a question clause marks nothing)
const e2e = {n:0, exact:0, model_clauses_exact:0, unsafe:0}, sentOut = [];
for (const S of sents) { const W = reader(sh(S.shoot)); if (S.groups.some(g => g.find && !res.has(g.row))) continue; const list = [];
  const his = [];
  for (const g of S.groups) { const p = g.find ? res.get(g.row).pred : null, st = ((p && Array.isArray(p.steps)) ? p.steps : []).map(x => String(x || '').trim()).filter(Boolean).slice(0, 6).filter(x => { const R = W.read(x); return R && !['find', 'back', 'home', 'flip'].includes(R.kind); });
    (st.length ? st : [g.clause]).forEach(x => { list.push(x); his.push(g.clause); }); }
  const P = run(sh(S.shoot), list.slice(0, 40), null, false, {his}), G = run(sh(S.shoot), S.groups.flatMap(g => g.gold.steps).slice(0, 40)), ex = P.sig === G.sig, mc = S.groups.filter(g => g.find).every(g => res.get(g.row).exact), un = P.changes.some(c => G.changes.indexOf(c) < 0);
  e2e.n++; if (ex) e2e.exact++; if (mc) e2e.model_clauses_exact++; if (un) e2e.unsafe++; sentOut.push({id:S.id, q:S.q, exact:ex, model_clauses_exact:mc, unsafe:un, ran:P.said}); }
const ms = [...res.values()].map(x => x.ms).filter(x => x > 0).sort((a, b) => a - b), lat = ms.length ? {p50:Math.round(ms[ms.length >> 1]), p95:Math.round(ms[Math.floor(ms.length * 0.95)])} : null;
// the same brief again and again, as in the app on one shoot (the earlier sentences share the fixed shoot): what an ask costs once the brief is cached
const wm = held.filter(r => r.group !== 'new' && res.has(r.id)).slice(1).map(r => res.get(r.id).ms).filter(x => x > 0).sort((x, y) => x - y); if (lat && wm.length) { lat.same_shoot_p50 = Math.round(wm[wm.length >> 1]); lat.same_shoot_p95 = Math.round(wm[Math.floor(wm.length * 0.95)]); }
const why = {}; NEW.forEach(r => res.get(r.id).bad.forEach(b => { why[b] = (why[b] || 0) + 1; }));
fs.mkdirSync(path.join(EV, 'eval'), {recursive:true}); fs.writeFileSync(path.join(EV, 'eval', NAME + '.score.json'), JSON.stringify({name:NAME, table:T, sentences:e2e, ms:lat, why, rows:rowsOut, sentence_rows:sentOut}, null, 1));
console.log(NAME); for (const t of T) if (t.n) console.log('  ' + t.name.padEnd(58) + String(t.n).padStart(4) + '  ok ' + String(t.ok_pct).padStart(5) + ' %  exact ' + String(t.exact_pct).padStart(5) + ' %  unsafe ' + t.unsafe);
console.log('  whole compound sentences: ' + e2e.exact + ' / ' + e2e.n + ' exact end to end · model clauses all exact ' + e2e.model_clauses_exact + ' / ' + e2e.n + ' · unsafe ' + e2e.unsafe);
if (lat) console.log('  ms, a new shoot each ask: p50 ' + lat.p50 + ' · p95 ' + lat.p95 + (lat.same_shoot_p50 ? ' · the same shoot (brief cached): p50 ' + lat.same_shoot_p50 + ' · p95 ' + lat.same_shoot_p95 : '')); console.log('  why not ok: ' + JSON.stringify(why));
