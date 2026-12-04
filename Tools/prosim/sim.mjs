#!/usr/bin/env node
// prosim: simulated pro culling passes over real shoots, scored against the photographer's real keeps.
// What Lumina shows (rows, stacks, proposed picks, flags) is the page's own core on the real RAWs (load.mjs);
// what the ask line understands is what page-probe.mjs measured on the real page; the person is a cost
// model + a noisy eye (seeded). Numbers are a model: they rank features, they don't predict a stopwatch.
//   node Tools/prosim/sim.mjs [--probe ~/LuminaEvidence/prosim/2026-12-03/page-probe.json] [--seeds 40] [--out <dir>]
import fs from 'node:fs';
import path from 'node:path';
import { loadShoot, home, EV } from './load.mjs';
import { run, cutsFor } from '../culleval/lib/core.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const OUT = home(arg('out', path.join(EV, '2026-12-03'))), SEEDS = +arg('seeds', 40);
const probe = JSON.parse(fs.readFileSync(home(arg('probe', path.join(OUT, 'page-probe.json'))), 'utf8'));
// The Mac's measures for the real fold (Debug's Sort at home, lumina-canvas.js cvRows): each photo's Vision feature print (SetsNear, revision 2,
// 512 px) and faces with eyes (SetsFaces.find), one JSON line per file name: { name, fp: base64 float32 × 768, faces: [{box, eyes, quality}] }.
// Made by the series-eyes harness (~/LuminaEvidence/series-eyes/README.md). Missing: the fold conditions are left out.
const FOLD_FILE = home(arg('fold', '~/LuminaEvidence/series-eyes/t7-100MSDCF-fp-faces.jsonl'));
const MAC = fs.existsSync(FOLD_FILE) ? new Map(fs.readFileSync(FOLD_FILE, 'utf8').split('\n').filter(Boolean).map(l => { const o = JSON.parse(l), b = Buffer.from(o.fp, 'base64');
  return [o.name, { fp: new Float32Array(b.buffer, b.byteOffset, b.length / 4), faces: o.faces || [] }]; })) : null;

// ——— the person (owner's brief, 2026-12-03) and Lumina's waits (advance: speed-at-scale's large-view p50, 2026-12-03; stack and ask not measured yet)
export const COST = { key: 0.2, look: 1.2, glance: 0.4, char: 0.3, read: 2.0 };
export const WAIT = JSON.parse(arg('waits', '{"advance":0.047,"openStack":0.15,"ask":0.4,"view":0.2}'));
// The eye: a full look decides well, a glance in a strip less so; a proposed pick pulls a "keep" (automation bias).
export const EYE = { look: { t: 0.92, f: 0.05 }, glance: { t: 0.70, f: 0.02 }, proposedF: 0.20 };

const PERSONAS = {
  wedding: { shoots: ['mehendi', 'bridal-shower', 'grad'], scale: 5000,
    // what this person would type for the exceptions, in order; class = which frames the rescue view re-shows
    asks: [{ q: 'anything I missed?' }, { q: 'family formals, one at a time', rescue: 'portrait' }, { q: 'everyone with eyes open' }, { q: 'best of each burst', rescue: 'rowBest' }, { q: 'show me the 5 stars' }] },
  travel: { shoots: ['death-valley', 'pier'], scale: 1000,
    asks: [{ q: 'best per location' }, { q: 'best of each row', rescue: 'rowBest' }, { q: 'anything I missed?' }, { q: 'panorama candidates' }, { q: 'landscapes only', rescue: 'wide' }, { q: 'rows with nothing kept' }] },
};

// What the real page did with each phrase (page-probe.json): a view or a scope it acts on = works; otherwise wasted.
const parsed = new Map(Object.values(probe.words).flat().map(r => { const st = JSON.parse(r.raw.endsWith('}') ? r.raw : '{}'); return [r.q, { works: !!(r.view || (st.scope && st.scope.length && !(st.unknown || []).length) || (st.verb && st.verb.k === 'best' && st.arr)), unknown: st.unknown || [], view: r.view }]; }));

// ——— the real fold (lumina-canvas.js cvRows at home, Debug): inside a row, neighbouring units (the core's stacks and singles, in time order)
// ≤ 10 s apart whose feature prints are at or under nearLimit × 1.5 fold into one stack; a joiner must also look like the stack's first photo
// (no chains); a blurred retake joins within 12 s up to 1.53 × the limit when under half as sharp. The pick on top: eyes shut go under (when
// eyes are used), then the page's focus. A core stack left alone keeps the core's ranking, its eyes-shut frames moved under.
const NEAR_LIMIT = 0.35, LIM = NEAR_LIMIT * 1.5, GAP = 10, SOFT_GAP = 12, SHUT = 0.15;
const base = id => path.basename(id);
function dist(a, b) { const x = MAC.get(base(a)), y = MAC.get(base(b)); if (!x || !y || !x.fp.length || x.fp.length !== y.fp.length) return null; let s = 0; for (let i = 0; i < x.fp.length; i++) { const d = x.fp[i] - y.fp[i]; s += d * d; } return Math.sqrt(s); }
function shutOf(id) { const m = MAC && MAC.get(base(id)); if (!m) return null; const big = m.faces.filter(f => Array.isArray(f.box) && f.box[2] * f.box[3] >= 0.004).sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3])[0]; return big && typeof big.eyes === 'number' ? big.eyes < SHUT : null; }
export function foldCore(sh, { eyes }) {
  const core = sh.core, F = new Map(sh.frames.map(f => [f.id, f])), P = new Map(sh.list.map(p => [p.path, p])), fl = id => core.flags.get(id) || {};
  const U = []; const byLabel = new Map(core.stacks.map(s => [core.stack.get(s.ids[0]), s]));
  for (const id of core.order) { const lab = core.stack.get(id); const last = U[U.length - 1]; if (last && last.lab === lab) continue; const st = byLabel.get(lab); U.push({ lab, kind: st.kind, ids: st.ids.slice().sort((a, b) => (fl(a).rank ?? 0) - (fl(b).rank ?? 0) || core.order.indexOf(a) - core.order.indexOf(b)), frames: core.order.filter(x => core.stack.get(x) === lab), row: core.row.get(id), pick: st.pick, st }); }
  const t = id => F.get(id).t, foc = id => fl(id).focus || 0, por = id => !!(P.get(id) || {}).portrait;
  const soft = (i, j, first) => { const a = U[i].frames, b = U[j].frames, x = a[a.length - 1], y = b[0], v = dist(x, y); if (v == null || v <= LIM || v > LIM * 1.53) return false; if (Math.abs(t(y) - t(x)) > SOFT_GAP || por(x) !== por(y)) return false; return (b.length === 1 && foc(y) < 0.5 * foc(x)) || (first === i && a.length === 1 && foc(x) < 0.5 * foc(y)); };
  const lk = (i, first) => { if (U[i - 1].row !== U[i].row || U[i - 1].kind === 'bracket' || U[i].kind === 'bracket') return false; const a = U[i - 1].frames, x = a[a.length - 1], y = U[i].frames[0]; if (Math.abs(t(y) - t(x)) > GAP) return soft(i - 1, i, first); const v = dist(x, y); return (v != null && v <= LIM) || soft(i - 1, i, first); };
  const an = (i, j) => { if (j === i + 1) return true; const v = dist(U[i].frames[0], U[j].frames[0]); return v != null && v <= (soft(j - 1, j, i) ? LIM * 1.53 : LIM); };
  const sc = id => (eyes && shutOf(id) === true ? -1 : 0) + foc(id) / 1e6;
  const stacks = []; let folds = 0, folded = 0;
  for (let i = 0; i < U.length;) {
    let j = i + 1; while (j < U.length && lk(j, i) && an(i, j)) j++;
    if (j - i < 2) { const u = U[i]; let pick = u.pick; if (eyes && u.kind !== 'bracket' && u.ids.length > 1 && shutOf(pick) === true) pick = u.ids.find(id => shutOf(id) !== true) || pick; stacks.push({ ...u.st, pick }); i = j; continue; }
    const ids = U.slice(i, j).flatMap(u => u.frames), ranked = ids.slice().sort((a, b) => sc(b) - sc(a) || foc(b) - foc(a));
    stacks.push({ ids, kind: 'alike', pick: ranked[0], sug: [] }); folds++; folded += ids.length; i = j;
  }
  return { ...core, stacks, folds, folded };
}

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

function pass(sh, cond, persona, r) {
  const core = cond === 'B-scene' ? (sh.sceneCore ||= run(sh.list, cutsFor(sh.core, sh.truth.scene, sh.core.order)))
    : cond === 'B-fold' ? (sh.foldCore ||= foldCore(sh, { eyes: false })) : cond === 'B-fold-eyes' || cond === 'C-trust-fold-eyes' ? (sh.foldEyes ||= foldCore(sh, { eyes: true })) : sh.core;
  const { kept: K, list } = sh, byPath = new Map(list.map(p => [p.path, p]));
  const keep = new Set(); let t = 0, keys = 0, shown = 0, wait = 0;
  const T = (s, k = 0, w = 0) => { t += s + k * COST.key + w; keys += k; wait += w; };
  const decide = (id, eye, bias = false) => { const p = K.has(id) ? EYE[eye].t : (bias ? EYE.proposedF : EYE[eye].f); if (r() < p) keep.add(id); };
  const flagged = id => { const f = core.flags.get(id); return f.soft || f.blown || f.shake; };
  const order = core.order, stackOf = new Map(core.stacks.map(s => [s.ids[0], s]));
  if (cond === 'A') {
    for (const id of order) { shown++; T(COST.look, 1, WAIT.advance); decide(id, 'look'); }
  } else {
    const trust = cond === 'C-trust' || cond === 'C-trust-fold-eyes';
    for (const s of core.stacks) {
      const n = s.ids.length, pick = s.pick || s.ids[0];
      if (n === 1) {
        shown++;
        if (trust) { T(COST.glance, 1, WAIT.advance); if (core.sug.has(pick)) decide(pick, 'glance', true); continue; }
        if (flagged(pick)) { T(COST.glance, 1, WAIT.advance); decide(pick, 'glance'); }
        else { T(COST.look, 1, WAIT.advance); decide(pick, 'look'); }
        continue;
      }
      shown += n;
      if (trust) { T(COST.glance, 1, WAIT.advance); decide(pick, 'glance', true); continue; }
      // closed stack shows its proposed pick; open it, glance the rest, fold
      T(COST.look + (n - 1) * COST.glance, 2, WAIT.openStack + WAIT.advance); decide(pick, 'look', true);
      for (const id of s.ids) if (id !== pick && K.has(id) && r() < EYE.glance.t) { keep.add(id); T(0, 2.5); }
    }
  }
  const pre = new Set(keep);
  if (cond === 'C' || cond === 'C-trust' || cond === 'C-trust-fold-eyes') {
    for (const a of persona.asks) {
      const p = parsed.get(a.q) || { works: false };
      T(a.q.length * COST.char, 2, WAIT.ask);                       // '/', the phrase, ⏎
      if (!p.works) { T(COST.read, 1); continue; }                  // reads "not a word it knows", esc
      let set = [];
      if (a.rescue === 'rowBest') { const rowsKept = new Set([...keep].map(id => core.row.get(id))); const best = new Map(); for (const s of core.stacks) { const id = s.pick || s.ids[0], rw = core.row.get(id); if (rowsKept.has(rw)) continue; const f = core.flags.get(id); if (!best.has(rw) || (f.rank ?? 9) < (core.flags.get(best.get(rw)).rank ?? 9) || (f.sharp || 0) > (core.flags.get(best.get(rw)).sharp || 0)) best.set(rw, id); } set = [...best.values()]; }
      else if (a.rescue === 'portrait') set = order.filter(id => !keep.has(id) && byPath.get(id).portrait);
      else if (a.rescue === 'wide') set = order.filter(id => !keep.has(id) && !byPath.get(id).portrait);
      T(0, 0, WAIT.view);
      for (const id of set) { shown++; T(COST.look, 1, WAIT.advance); if (!keep.has(id)) decide(id, 'look'); }
      T(0, 1);                                                      // esc back to the canvas
    }
  }
  return { t, keys, shown, wait, keep, rescued: [...keep].filter(id => !pre.has(id)).length };
}

function score(sh, keep) {
  const S = sh.scope, tp = [...keep].filter(id => S.has(id) && sh.kept.has(id)).length, kp = [...keep].filter(id => S.has(id)).length, kt = [...sh.kept].filter(id => S.has(id)).length;
  // moments: truth "tries at one picture" groups holding a real keep; covered when the pass kept any frame of it
  const g = new Map(); for (const id of sh.ids) { const m = sh.truth.scene.get(id); if (!g.has(m)) g.set(m, []); g.get(m).push(id); }
  const want = [...g.values()].filter(ids => ids.some(id => sh.kept.has(id)));
  // locations: Lumina's rows holding a real keep
  const rows = new Map(); for (const id of sh.ids) { const rw = sh.core.row.get(id); if (!rows.has(rw)) rows.set(rw, []); rows.get(rw).push(id); }
  const wantR = [...rows.values()].filter(ids => ids.some(id => sh.kept.has(id)));
  return { tp, kp, kt, moments: want.length, momentsHit: want.filter(ids => ids.some(id => keep.has(id))).length, rows: wantR.length, rowsHit: wantR.filter(ids => ids.some(id => keep.has(id))).length };
}

const shoots = {}, out = { when: new Date().toISOString(), cost: COST, wait: WAIT, eye: EYE, seeds: SEEDS, personas: {} };
for (const [who, P] of Object.entries(PERSONAS)) {
  const sh = []; for (const id of P.shoots) { try { sh.push(shoots[id] ||= await loadShoot(id)); } catch (e) { console.error(id + ': ' + e.message); } }
  const N = sh.reduce((n, s) => n + s.ids.length, 0), KT = sh.reduce((n, s) => n + s.kept.size, 0);
  const stacks = sh.reduce((n, s) => n + s.core.stacks.filter(x => x.ids.length > 1).length, 0), inStacks = sh.reduce((n, s) => n + s.core.stacks.filter(x => x.ids.length > 1).reduce((m, x) => m + x.ids.length, 0), 0);
  const flaggedN = sh.reduce((n, s) => n + [...s.core.flags.values()].filter(f => f.soft || f.blown || f.shake).length, 0);
  const res = {};
  for (const cond of ['A', 'B', 'B-scene', ...(MAC ? ['B-fold', 'B-fold-eyes'] : []), 'C', 'C-trust', ...(MAC ? ['C-trust-fold-eyes'] : [])]) {
    const acc = { t: 0, keys: 0, shown: 0, wait: 0, tp: 0, kp: 0, kt: 0, moments: 0, momentsHit: 0, rows: 0, rowsHit: 0, rescued: 0 };
    for (let seed = 1; seed <= SEEDS; seed++) for (const s of sh) {
      const r = rng(seed * 7919 + s.ids.length), p = pass(s, cond, P, r), q = score(s, p.keep);
      for (const k of ['t', 'keys', 'shown', 'wait', 'rescued']) acc[k] += p[k] / SEEDS;
      for (const k of Object.keys(q)) acc[k] += q[k] / SEEDS;
    }
    const fc = cond === 'B-fold' ? 'foldCore' : cond === 'B-fold-eyes' || cond === 'C-trust-fold-eyes' ? 'foldEyes' : null;
    { const cs = s => fc ? s[fc] : cond === 'B' ? s.core : null; if (cs(sh[0])) { let w = 0, h = 0; for (const s of sh) for (const x of cs(s).stacks) if (x.ids.length > 1 && x.pick && x.ids.some(id => s.kept.has(id))) { w++; if (s.kept.has(x.pick)) h++; } res[cond + ':pickHit'] = w ? h / w : null; } }
    if (cond === 'B-fold-eyes') { let ch = 0, shutPick = 0, n = 0, faces = 0, shutAll = 0; for (const s of sh) { const a = s.foldCore || foldCore(s, { eyes: false }), b = s.foldEyes; a.stacks.forEach((x, i) => { if (x.ids.length < 2) return; n++; if (shutOf(x.pick) === true) shutPick++; if (b.stacks[i] && b.stacks[i].pick !== x.pick) ch++; }); for (const id of s.ids) { const v = shutOf(id); if (v != null) faces++; if (v === true) shutAll++; } } res['eyes:stats'] = { stacks: n, focusPickShut: shutPick, picksChanged: ch, photosWithEyes: faces, photosShut: shutAll }; }
    if (fc) res[cond + ':stacked'] = sh.reduce((n, s) => n + (s[fc] ? s[fc].stacks.filter(x => x.ids.length > 1).reduce((m, x) => m + x.ids.length, 0) : 0), 0) / N;
    res[cond] = { minPer1000: acc.t / N * 1000 / 60, minAtScale: acc.t / N * P.scale / 60, keysPer1000: acc.keys / N * 1000, shownPer1000: acc.shown / N * 1000, waitPct: acc.wait / acc.t,
      precision: acc.tp / acc.kp, recall: acc.tp / acc.kt, keptPer1000: acc.kp / N * 1000, moments: acc.momentsHit / acc.moments, rows: acc.rowsHit / acc.rows, rescued: acc.rescued };
  }
  const asks = P.asks.map(a => ({ q: a.q, ...(parsed.get(a.q) || {}) }));
  out.personas[who] = { shoots: sh.map(s => ({ id: s.id, frames: s.ids.length, kept: s.kept.size, rows: s.core.rows, stacks: s.core.stacks.filter(x => x.ids.length > 1).length })), frames: N, kept: KT, keepRate: KT / N, multiStacks: stacks, framesInStacks: inStacks, flagged: flaggedN, scale: P.scale, asks, res };
}
fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, 'sim.json'), JSON.stringify(out, null, 1));

const f1 = (x, d = 1) => (x == null || isNaN(x) ? '–' : x.toFixed(d)), pc = x => (x == null || isNaN(x) ? '–' : Math.round(100 * x) + ' %');
const lines = [];
for (const [who, p] of Object.entries(out.personas)) {
  lines.push(`\n### ${who} — ${p.shoots.map(s => `${s.id} ${s.frames}/${s.kept} kept`).join(', ')}; keep rate ${pc(p.keepRate)}; stacks of 2+: ${p.multiStacks} (${p.framesInStacks} frames, ${pc(p.framesInStacks / p.frames)}); flagged ${p.flagged}`);
  lines.push(`| cond | min / 1,000 | min @ ${p.scale} | keys / 1,000 | photos shown / 1,000 | Lumina wait | precision | recall | kept / 1,000 | moments covered | rows covered | rescued by asks |`, '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const [c, r] of Object.entries(p.res)) if (r && typeof r === 'object' && 'minPer1000' in r) lines.push(`| ${c} | ${f1(r.minPer1000)} | ${f1(r.minAtScale, 0)} | ${f1(r.keysPer1000, 0)} | ${f1(r.shownPer1000, 0)} | ${pc(r.waitPct)} | ${pc(r.precision)} | ${pc(r.recall)} | ${f1(r.keptPer1000, 0)} | ${pc(r.moments)} | ${pc(r.rows)} | ${f1(r.rescued)} |`);
  const st = Object.entries(p.res).filter(([k, v]) => k.endsWith(':stacked')); if (st.length) lines.push('', 'stacked share: B ' + pc(p.framesInStacks / p.frames) + ' · ' + st.map(([k, v]) => k.replace(':stacked', '') + ' ' + pc(v)).join(' · '));
  if (p.res['eyes:stats']) lines.push('', 'eyes: ' + JSON.stringify(p.res['eyes:stats']));
  const ph = Object.entries(p.res).filter(([k, v]) => k.endsWith(':pickHit')); if (ph.length) lines.push('', 'pick on top is a real keep (stacks of 2+ holding one): ' + ph.map(([k, v]) => k.replace(':pickHit', '') + ' ' + pc(v)).join(' · '));
  lines.push('', 'asks: ' + p.asks.map(a => `"${a.q}" ${a.works ? 'works' + (a.view ? ' (' + a.view + ')' : '') : 'FAILS (' + (a.unknown || []).join(', ') + ')'}`).join(' · '));
}
fs.writeFileSync(path.join(OUT, 'sim.md'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
