#!/usr/bin/env node
// prosim: simulated pro culling passes over real shoots, scored against the photographer's real keeps.
// What Lumina shows (rows, stacks, proposed picks, flags) is the page's own core on the real RAWs (load.mjs);
// what the ask line understands is what page-probe.mjs measured on the real page; the person is a cost
// model + a noisy eye (seeded). Numbers are a model: they rank features, they don't predict a stopwatch.
// Persona D (group → pick → sweep) and its what-ifs: dPass / dCeiling below.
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
    sectionAsk: { q: 'portraits one at a time', side: 'tall' },
    asks: [{ q: 'anything I missed?' }, { q: 'family formals, one at a time', rescue: 'portrait' }, { q: 'everyone with eyes open' }, { q: 'best of each burst', rescue: 'rowBest' }, { q: 'show me the 5 stars' }] },
  travel: { shoots: ['death-valley', 'pier'], scale: 1000,
    sectionAsk: { q: 'landscapes only', side: 'wide' },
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
  return { ...core, stacks, folds, folded, eyes };
}

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

function pass(sh, cond, persona, r) {
  const core = cond === 'B-scene' ? (sh.sceneCore ||= run(sh.list, cutsFor(sh.core, sh.truth.scene, sh.core.order)))
    : cond === 'B-fold' ? (sh.foldCore ||= foldCore(sh, { eyes: false })) : cond === 'B-fold-eyes' || cond === 'C-trust-fold-eyes' ? (sh.foldEyes ||= foldCore(sh, { eyes: true })) : sh.core;
  const { kept: K, list } = sh, byPath = new Map(list.map(p => [p.path, p]));
  const keep = new Set(); let t = 0, keys = 0, shown = 0, wait = 0, looks = 0; const split = { look: 0, keys: 0, wait: 0, asks: 0 };
  const T = (s, k = 0, w = 0, kind = 'look') => { t += s + k * COST.key + w; keys += k; wait += w; split.wait += w; if (kind === 'ask') split.asks += s + k * COST.key; else { split.look += s; split.keys += k * COST.key; if (s >= COST.look) looks++; } };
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
      T(a.q.length * COST.char, 2, WAIT.ask, 'ask');                // '/', the phrase, ⏎
      if (!p.works) { T(COST.read, 1, 0, 'ask'); continue; }        // reads "not a word it knows", esc
      let set = [];
      if (a.rescue === 'rowBest') { const rowsKept = new Set([...keep].map(id => core.row.get(id))); const best = new Map(); for (const s of core.stacks) { const id = s.pick || s.ids[0], rw = core.row.get(id); if (rowsKept.has(rw)) continue; const f = core.flags.get(id); if (!best.has(rw) || (f.rank ?? 9) < (core.flags.get(best.get(rw)).rank ?? 9) || (f.sharp || 0) > (core.flags.get(best.get(rw)).sharp || 0)) best.set(rw, id); } set = [...best.values()]; }
      else if (a.rescue === 'portrait') set = order.filter(id => !keep.has(id) && byPath.get(id).portrait);
      else if (a.rescue === 'wide') set = order.filter(id => !keep.has(id) && !byPath.get(id).portrait);
      T(0, 0, WAIT.view);
      for (const id of set) { shown++; T(COST.look, 1, WAIT.advance); if (!keep.has(id)) decide(id, 'look'); }
      T(0, 1, 0, 'ask');                                            // esc back to the canvas
    }
  }
  return { t, keys, shown, wait, split, keep, looks, rescued: [...keep].filter(id => !pre.has(id)).length };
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

// ——— persona D, "group → pick → sweep" (owner, 2026-12-03): no stars. Walk the shoot one group at a time (the core's stacks, G[gid];
// a single is a group of 1): one full look at the group side by side (1.2 s + 0.3 s per extra frame), then one of three one-key
// moves (coordinator, 2026-12-03): keep the pick and sweep the rest · keep several (+1 key per extra frame; a frame past the 5th
// costs an arrow too) · skip the group. Swept frames are not kept, not deleted. Where Lumina says there is a choice,
// G[gid].good.length ≥ 2, he looks again (one more full look) and judges every frame as well as the pick; elsewhere he looks at
// the pick and only glances at the rest (EYE.glance). D-good adds a "keep all good" key: where good ≥ 2 and he wants 2+ of
// them, one key keeps all of G.good (unwanted good frames stay kept: that's the sweep), +1 key per wanted frame outside it.
// D-1, the first charter: one pick per group, a second (+1 key) only where good ≥ 2, nowhere a third; a wrong pick is
// overridden only where good ≥ 2. D-ask: one ask first splits the shoot into sections (each row × the ask's side); a section
// of 3+ groups gets a glance at its strip (one full look + 1 key) and is swept whole when it holds nothing he'd keep; then D
// inside the sections he enters.
export const DEYE = { sectionEmptySwept: 0.70, sectionKeptSwept: 0.05, sectionMin: 3 };
const SIDE = 0.3, SLOTS = 5, PAGE = 6, HITS = [0.65, 0.73, 0.85];
// G[gid].good, best first: the core's own (its suggested keeps in its ranking); for a folded stack (no core G) the same rule
// over the core's per-photo flags: clean (not soft / blown / shaken / eyes shut) and ≥ 0.9 × the sharpest, the first clean always.
function groupsOf(core, sh) {
  const fl = id => core.flags.get(id) || {}, foc = id => fl(id).focus || 0, eyesOn = !!core.eyes; sh.byPath ||= new Map(sh.list.map(p => [p.path, p]));
  return core.stacks.map(s => {
    const ids = s.ids, pick = s.pick || ids[0];
    const ranked = [pick, ...ids.filter(x => x !== pick).sort((a, b) => s.kind === 'alike' ? foc(b) - foc(a) : (fl(a).rank ?? 0) - (fl(b).rank ?? 0))];
    let good;
    if (s.kind === 'alike') { const mx = Math.max(...ids.map(foc)), c = ranked.filter(id => { const f = fl(id); return !f.soft && !f.blown && !f.shake && !(eyesOn && shutOf(id) === true); }); good = c.length ? c.filter((id, i) => i === 0 || foc(id) >= 0.9 * mx) : [ranked[0]]; }
    else good = ranked.filter(id => (s.sug || []).includes(id));
    return { ids, n: ids.length, pick, ranked, good, row: core.row.get(pick), tall: !!(sh.byPath.get(pick) || {}).portrait };
  });
}
// The pick, replaced to hit a given rate (the ceiling rows): in a group of 2+ holding a real keep, a real keep with probability hit.
function withHit(g, K, hit, r) {
  if (hit == null || g.n < 2) return g; const ks = g.ranked.filter(id => K.has(id)), no = g.ranked.filter(id => !K.has(id)); if (!ks.length) return g;
  const pick = r() < hit || !no.length ? ks[0] : no[0]; return { ...g, pick, ranked: [pick, ...g.ranked.filter(x => x !== pick)] };
}
// D-moments: grouping-owner's measured rule (~/LuminaEvidence/culleval/moments-2026-12-03/moments.py): neighbouring units (core
// stacks and singles, time order) inside one core row join while the gap is ≤ gap s and the feature prints across the gap
// (last frame → next frame) are ≤ lim apart; chains allowed, never a bracket. As one flat group (D-mom…) the pick on top is
// eyes-open first, then focus; as a moment he opens (D-mr…) its stacks stay folded (see openMoment).
export function momentCore(sh, gap, lim) {
  const core = sh.core, F = new Map(sh.frames.map(f => [f.id, f])), fl = id => core.flags.get(id) || {}, foc = id => fl(id).focus || 0, t = id => F.get(id).t;
  const byLabel = new Map(core.stacks.map(s => [core.stack.get(s.ids[0]), s])), U = [];
  for (const id of core.order) { const lab = core.stack.get(id), last = U[U.length - 1]; if (last && last.lab === lab) { last.frames.push(id); continue; } U.push({ lab, st: byLabel.get(lab), frames: [id] }); }
  const stacks = [], sc = id => (shutOf(id) === true ? -1 : 0) + foc(id) / 1e6;
  for (let i = 0; i < U.length;) {
    let j = i + 1;
    while (j < U.length && U[j - 1].st.kind !== 'bracket' && U[j].st.kind !== 'bracket') { const x = U[j - 1].frames.at(-1), y = U[j].frames[0], v = dist(x, y); if (core.row.get(x) !== core.row.get(y) || Math.abs(t(y) - t(x)) > gap || v == null || v > lim) break; j++; }
    if (j - i < 2) stacks.push(U[i].st);
    else { const ids = U.slice(i, j).flatMap(u => u.frames); stacks.push({ ids, kind: 'alike', pick: ids.slice().sort((a, b) => sc(b) - sc(a))[0], sug: [] }); }
    i = j;
  }
  return { ...core, stacks, eyes: true };
}
export const MOMENTS = [[10, 0.6], [20, 0.6], [30, 0.6], [60, 0.6], [30, 0.9]];
// 'D', 'D-good', 'D-1', 'D-ask', 'D-fold-good', 'D-scene-1@73', … → { grp, mode, sections, hit }
// … + 'rows' (singles judged in strips of ≤ 6), 'rowsg' (the same, a strip frame only glanced), 'hint' (looks soft, skip?),
// 'mom30x0.9' (moments at 30 s, feature prints ≤ 0.9)
export const SOFT_SPOT_HINT = 1650;
export const dOpt = c => { const [b, h] = c.split('@'), L = b.split('-').slice(1), tk = new Set(L), m = L.find(x => /^mom/.test(x));
  const mr = L.find(x => /^mr/.test(x));
  return { mom: mr ? mr.slice(2).split('x').map(Number) : null, grp: mr ? 'core' : m ? m : tk.has('fold') ? 'fold' : tk.has('scene') ? 'scene' : 'core', mode: tk.has('1') ? 'one' : tk.has('good') ? 'good' : 'multi', sections: tk.has('ask'), hit: h ? +h / 100 : null,
    rows: tk.has('rows') || tk.has('rowsg'), stripEye: tk.has('rowsg') ? 'glance' : 'look', hint: tk.has('hint') ? SOFT_SPOT_HINT : null }; };
function dPass(sh, core, persona, r, { sections = false, hit = null, mode = 'multi', rows = false, stripEye = 'look', hint = null, mom = null } = {}) {
  const K = sh.kept, keep = new Set(); let t = 0, keys = 0, shown = 0, wait = 0, looks = 0; const split = { look: 0, keys: 0, wait: 0, asks: 0 }, moves = { skip: 0, pick: 0, several: 0, good: 0, strip: 0, hint: 0, unhint: 0, moment: 0, opened: 0 };
  const T = (s, k = 0, w = 0, kind = 'look') => { t += s + k * COST.key + w; keys += k; wait += w; split.wait += w; if (kind === 'ask') split.asks += s + k * COST.key; else { split.look += s; split.keys += k * COST.key; } };
  const one = g0 => {
    const g = withHit(g0, K, hit, r), extra = id => (g.ranked.indexOf(id) >= SLOTS ? 1 : 0); shown += g.n; looks++;
    if (g.n === 1) { T(COST.look, 1, WAIT.advance); const p = K.has(g.pick) ? EYE.look.t : EYE.look.f; if (r() < p) keep.add(g.pick); return; }
    // the side by side + the move's one key; ≤ 6 frames fit side by side, so a bigger group pages: each page of 6 is one more look
    const pages = Math.ceil(g.n / PAGE); looks += pages - 1; T(pages * COST.look + (g.n - pages) * SIDE, 1, WAIT.openStack + WAIT.advance + (pages - 1) * WAIT.advance);
    const ks = g.ranked.filter(id => K.has(id)), ov = g.good.length >= 2;
    if (ov) { T(COST.look); looks++; }
    if (mode === 'one') {
      let got = null;
      if (K.has(g.pick)) { if (r() < EYE.look.t) got = g.pick; }
      else if (ov && ks.length) { if (r() < EYE.look.t) { got = ks[0]; T(0, extra(got)); } }
      else if (r() < (ov ? EYE.look.f : EYE.proposedF)) keep.add(g.pick);   // a reject kept: the pick he trusted
      if (got) { keep.add(got); const nx = ks.find(id => id !== got); if (ov && nx && r() < EYE.look.t) { keep.add(nx); T(0, 1 + extra(nx)); } }
      return;
    }
    // three moves: what he wants from the side by side (the pick looked at, a reject pick pulls; the rest looked at only where good ≥ 2)
    const want = g.ranked.filter(id => r() < (id === g.pick ? (K.has(id) ? EYE.look.t : EYE.proposedF) : ov ? (K.has(id) ? EYE.look.t : EYE.look.f) : (K.has(id) ? EYE.glance.t : EYE.glance.f)));
    if (!want.length) { moves.skip++; return; }                                 // skip the group
    if (want.length === 1 && want[0] === g.pick) { moves.pick++; keep.add(g.pick); return; }   // keep the pick, sweep the rest
    const inGood = want.filter(id => g.good.includes(id));
    if (mode === 'good' && ov && inGood.length >= 2) {                         // keep all good, then the wanted ones outside it
      moves.good++; g.good.forEach(id => keep.add(id)); for (const id of want) if (!g.good.includes(id)) { keep.add(id); T(0, 1 + extra(id)); } return;
    }
    moves.several++; want.forEach((id, i) => { keep.add(id); T(0, (i ? 1 : 0) + extra(id)); });      // keep several: +1 key per extra frame
  };
  // D-rows: consecutive singles of one row judged together in strips of ≤ 6: one look (1.2 s + 0.3 s per frame), a key per keep or one "none" key
  const strip = gs => { looks++; shown += gs.length; T(COST.look + gs.length * SIDE, 0, WAIT.advance); let k = 0;
    for (const g of gs) if (r() < (K.has(g.pick) ? EYE[stripEye].t : EYE[stripEye].f)) { keep.add(g.pick); k++; } T(0, Math.max(1, k)); moves.strip = (moves.strip || 0) + 1; };
  // "looks soft, skip?": a group whose sharpest patch is under the cut comes pre-set to skip: a glance + 1 key; he takes it back
  // (and judges it as usual) when the glance shows something he'd keep
  const spot = g => Math.max(...g.ids.map(id => (core.flags.get(id) || {}).spot ?? Infinity)), soft = g => hint != null && spot(g) < hint;
  const hinted = g => { T(COST.glance, 1, WAIT.advance); moves.hint = (moves.hint || 0) + 1; const has = g.ids.some(id => K.has(id)); if (r() < (has ? EYE.glance.t : EYE.glance.f)) { moves.unhint = (moves.unhint || 0) + 1; one(g); } else shown += g.n; };
  const walk = gs => { let run = [];
    const flush = () => { for (let i = 0; i < run.length; i += PAGE) { const c = run.slice(i, i + PAGE); if (c.length === 1) one(c[0]); else strip(c); } run = []; };
    for (const g of gs) { if (soft(g)) { flush(); hinted(g); continue; } if (rows && g.n === 1) { if (run.length && run[0].row !== g.row) flush(); run.push(g); continue; } flush(); one(g); }
    flush(); };
  // D-mr (coordinator, 2026-12-03): the moment as a group he opens. One look at its tiles (a single, or a stack folded to its pick
  // with its "N good" badge; ≤ 6 tiles a look), then skip it whole (1 key) or keep several (1 key per kept tile). A tile is judged
  // on what it shows (a stack: wanted when it holds a keeper; a stack whose pick is a reject pulls like a proposed pick). A wanted
  // stack with good ≥ 2 is opened and judged as D's group (its side by side, its keys), or with -good kept whole by the badge's
// "keep all good" key, unopened (1 key); with good < 2 its pick is kept.
  const openMoment = ms => {
    if (ms.length === 1) return walk(ms);
    if (hint != null && Math.max(...ms.map(spot)) < hint) { T(COST.glance, 1, WAIT.advance); moves.hint = (moves.hint || 0) + 1; const has = ms.some(g => g.ids.some(id => K.has(id))); if (!(r() < (has ? EYE.glance.t : EYE.glance.f))) { shown += ms.reduce((n, g) => n + g.n, 0); return; } moves.unhint = (moves.unhint || 0) + 1; }
    const pages = Math.ceil(ms.length / PAGE); looks += pages; T(pages * COST.look + (ms.length - pages) * SIDE, 0, WAIT.openStack + pages * WAIT.advance);
    const want = ms.filter(g => r() < (g.ids.some(id => K.has(id)) ? EYE[stripEye].t : (g.n > 1 && !K.has(g.pick) ? Math.max(EYE[stripEye].f, EYE.proposedF) : EYE[stripEye].f)));
    if (!want.length) { T(0, 1); moves.skip++; shown += ms.reduce((n, g) => n + g.n, 0); return; }
    moves.moment = (moves.moment || 0) + 1;
    for (const g of ms) if (!want.includes(g)) shown += g.n;
    for (const g of want) {
      if (g.n > 1 && g.good.length >= 2 && mode === 'good') { moves.good++; T(0, 1); shown += g.n; g.good.forEach(id => keep.add(id)); continue; }   // the badge's key: keep all good, unopened
      if (g.n > 1 && g.good.length >= 2) { moves.opened = (moves.opened || 0) + 1; one(g); continue; }
      T(0, 1); shown += g.n; keep.add(g.pick); }
  };
  const momentsOf = (G, [gap, lim]) => { const F = new Map(sh.frames.map(f => [f.id, f])), t = id => F.get(id).t, out = [];
    for (const g of G) { const p = out.at(-1), q = p && p.at(-1), x = q && q.ids.at(-1), y = g.ids[0], v = x ? dist(x, y) : null;
      if (q && g.row === q.row && Math.abs(t(y) - t(x)) <= gap && v != null && v <= lim) p.push(g); else out.push([g]); }
    return out; };
  let nMoments = 0;
  const G = groupsOf(core, sh);
  const ask = persona.sectionAsk, works = sections && (parsed.get(ask.q) || {}).works;
  if (sections) { T(ask.q.length * COST.char, 2, WAIT.ask, 'ask'); if (!works) T(COST.read, 1, 0, 'ask'); }
  // with -rows, moments of one single go into the row's strips like D-rows' singles
  if (mom) { const M = momentsOf(G, mom); nMoments = M.length; let lone = []; const fl = () => { if (lone.length) walk(lone); lone = []; };
    for (const ms of M) { if (rows && ms.length === 1 && ms[0].n === 1) { lone.push(ms[0]); continue; } fl(); openMoment(ms); } fl(); }
  else if (!works) walk(G);
  else {
    const sec = new Map(); for (const g of G) { const k = g.row + '|' + (ask.side === 'tall' ? g.tall : !g.tall); if (!sec.has(k)) sec.set(k, []); sec.get(k).push(g); }
    T(0, 0, WAIT.view);
    for (const gs of sec.values()) {
      if (gs.length < DEYE.sectionMin) { walk(gs); continue; }
      T(COST.look, 1, WAIT.view); looks++;                        // the section's strip, then sweep it or go in
      const has = gs.some(g => g.ids.some(id => K.has(id)));
      if (r() < (has ? DEYE.sectionKeptSwept : DEYE.sectionEmptySwept)) { shown += gs.reduce((n, g) => n + g.n, 0); continue; }
      walk(gs);
    }
  }
  return { t, keys, shown, wait, split, keep, looks, moves, nMoments, rescued: 0 };
}
// The groups as they are (counts), and D-1's structural ceiling (a perfect eye, one pick, two where good ≥ 2): per group holding
// real keeps, what D-1 could keep at most and where the rest go. D (three moves) with a perfect eye keeps every real keep.
function dCeiling(sh, core, hit) {
  const S = sh.scope, K = new Set([...sh.kept].filter(id => S.has(id))); let total = 0, can = 0, wrongNoOv = 0, cap = 0, groups = 0, multi = 0, keepGroups = 0, multiKeep = 0, inMulti = 0, noKeep = 0, ov = 0;
  for (const g of groupsOf(core, sh)) {
    groups++; if (g.n > 1) multi++; if (g.good.length >= 2 && g.n > 1) ov++;
    const k = g.ids.filter(id => K.has(id)).length; if (!k) { if (g.n > 1) noKeep++; continue; } total += k; keepGroups++; if (k >= 2) multiKeep++, inMulti += k;
    if (g.n === 1) { can += 1; continue; }
    const o = g.good.length >= 2, pHit = hit == null ? (K.has(g.pick) ? 1 : 0) : (g.ids.length > k ? hit : 1);
    const got = o ? Math.min(k, 2) : pHit;
    can += got; if (!o) wrongNoOv += (1 - pHit) * k, cap += pHit * (k - 1); else cap += k - got;
  }
  return { total, ceiling: can / total, lostWrongPick: wrongNoOv / total, lostCap: cap / total, groups, multi, keepGroups, multiKeep, keepsInMulti: inMulti / total, noKeep, overrideGroups: ov };
}

const shoots = {}, out = { when: new Date().toISOString(), cost: COST, wait: WAIT, eye: EYE, seeds: SEEDS, personas: {} };
for (const [who, P] of Object.entries(PERSONAS)) {
  const sh = []; for (const id of P.shoots) { try { sh.push(shoots[id] ||= await loadShoot(id)); } catch (e) { console.error(id + ': ' + e.message); } }
  const N = sh.reduce((n, s) => n + s.ids.length, 0), KT = sh.reduce((n, s) => n + s.kept.size, 0);
  const stacks = sh.reduce((n, s) => n + s.core.stacks.filter(x => x.ids.length > 1).length, 0), inStacks = sh.reduce((n, s) => n + s.core.stacks.filter(x => x.ids.length > 1).reduce((m, x) => m + x.ids.length, 0), 0);
  const flaggedN = sh.reduce((n, s) => n + [...s.core.flags.values()].filter(f => f.soft || f.blown || f.shake).length, 0);
  const res = {};
  const H = c => HITS.map(h => c + '@' + Math.round(h * 100));
  const DC = ['D', 'D-good', 'D-1', 'D-ask', ...H('D'), ...H('D-1'), 'D-scene', 'D-scene-good', 'D-scene-1', ...(MAC ? ['D-fold', 'D-fold-good', 'D-fold-1', 'D-fold-ask', ...H('D-fold'), ...H('D-fold-1')] : [])];
  // round 3 (coordinator): rows of singles, moments, the soft hint, and their combos per grouping
  const GRPS = ['D', ...(MAC ? ['D-fold', ...MOMENTS.map(([g, l]) => `D-mom${g}x${l}`)] : [])], MODS = ['', '-rows', '-good-rows', '-hint', '-rows-hint', '-good-rows-hint', '-rowsg-hint'];
  const MR = MAC ? MOMENTS.map(([g, l]) => `D-mr${g}x${l}`) : [], MRMODS = ['', '-good', '-good-rows', '-hint', '-good-hint', '-good-rows-hint', '-rowsg', '-rowsg-good'];
  const COMBOS = [...GRPS.flatMap(g => MODS.map(m => g + m)), ...MR.flatMap(g => MRMODS.map(m => g + m))].filter(c => !DC.includes(c)); DC.push(...COMBOS);
  const dCore = (s, c) => { const g = dOpt(c).grp; if (g.startsWith('mom')) { const [gap, lim] = g.slice(3).split('x').map(Number); return ((s.mom ||= {})[g] ||= momentCore(s, gap, lim)); } return g === 'fold' ? (s.foldEyes ||= foldCore(s, { eyes: true })) : g === 'scene' ? (s.sceneCore ||= run(s.list, cutsFor(s.core, s.truth.scene, s.core.order))) : s.core; };
  for (const cond of ['A', 'B', 'B-scene', ...(MAC ? ['B-fold', 'B-fold-eyes'] : []), 'C', 'C-trust', ...(MAC ? ['C-trust-fold-eyes'] : []), ...DC]) {
    const acc = { t: 0, keys: 0, shown: 0, wait: 0, looks: 0, tp: 0, kp: 0, kt: 0, moments: 0, momentsHit: 0, rows: 0, rowsHit: 0, rescued: 0, look: 0, keysT: 0, waitT: 0, asks: 0, skip: 0, pick: 0, several: 0, good: 0, strip: 0, hint: 0, unhint: 0, moment: 0, opened: 0 };
    for (let seed = 1; seed <= SEEDS; seed++) for (const s of sh) {
      const r = rng(seed * 7919 + s.ids.length), q0 = cond.startsWith('D');
      const p = q0 ? dPass(s, dCore(s, cond), P, r, dOpt(cond)) : pass(s, cond, P, r), q = score(s, p.keep);
      if (p.moves) for (const k in p.moves) acc[k] += p.moves[k] / SEEDS;
      for (const k of ['t', 'keys', 'shown', 'wait', 'rescued', 'looks', 'nMoments']) acc[k] = (acc[k] || 0) + (p[k] || 0) / SEEDS;
      acc.look += p.split.look / SEEDS; acc.keysT += p.split.keys / SEEDS; acc.waitT += p.split.wait / SEEDS; acc.asks += p.split.asks / SEEDS;
      for (const k of Object.keys(q)) acc[k] += q[k] / SEEDS;
    }
    const fc = cond === 'B-fold' ? 'foldCore' : cond === 'B-fold-eyes' || cond === 'C-trust-fold-eyes' ? 'foldEyes' : null;
    { const cs = s => fc ? s[fc] : cond === 'B' ? s.core : null; if (cs(sh[0])) { let w = 0, h = 0; for (const s of sh) for (const x of cs(s).stacks) if (x.ids.length > 1 && x.pick && x.ids.some(id => s.kept.has(id))) { w++; if (s.kept.has(x.pick)) h++; } res[cond + ':pickHit'] = w ? h / w : null; } }
    if (cond === 'B-fold-eyes') { let ch = 0, shutPick = 0, n = 0, faces = 0, shutAll = 0; for (const s of sh) { const a = s.foldCore || foldCore(s, { eyes: false }), b = s.foldEyes; a.stacks.forEach((x, i) => { if (x.ids.length < 2) return; n++; if (shutOf(x.pick) === true) shutPick++; if (b.stacks[i] && b.stacks[i].pick !== x.pick) ch++; }); for (const id of s.ids) { const v = shutOf(id); if (v != null) faces++; if (v === true) shutAll++; } } res['eyes:stats'] = { stacks: n, focusPickShut: shutPick, picksChanged: ch, photosWithEyes: faces, photosShut: shutAll }; }
    if (fc) res[cond + ':stacked'] = sh.reduce((n, s) => n + (s[fc] ? s[fc].stacks.filter(x => x.ids.length > 1).reduce((m, x) => m + x.ids.length, 0) : 0), 0) / N;
    if (cond.startsWith('D') && !dOpt(cond).sections && dOpt(cond).mode !== 'good') { const h = dOpt(cond).hit, c = sh.map(s => dCeiling(s, dCore(s, cond), h)), T = c.reduce((n, x) => n + x.total, 0), w = k => c.reduce((n, x) => n + x[k] * x.total, 0) / T, sm = k => c.reduce((n, x) => n + x[k], 0);
      res[cond + ':ceiling'] = { keeps: T, ceiling: w('ceiling'), lostWrongPick: w('lostWrongPick'), lostCap: w('lostCap'), keepsInMulti: w('keepsInMulti'), groups: sm('groups'), multi: sm('multi'), keepGroups: sm('keepGroups'), multiKeep: sm('multiKeep'), noKeep: sm('noKeep'), overrideGroups: sm('overrideGroups') }; }
    if (cond.startsWith('D')) res[cond + ':moves'] = { skip: acc.skip, pick: acc.pick, several: acc.several, good: acc.good, strip: acc.strip, hint: acc.hint, unhint: acc.unhint, moment: acc.moment, opened: acc.opened };
    res[cond] = { moments500: acc.nMoments / N * 500, minPer1000: acc.t / N * 1000 / 60, minPer500: acc.t / N * 500 / 60, looksPer500: acc.looks / N * 500, split: { look: acc.look / N * 500 / 60, keys: acc.keysT / N * 500 / 60, wait: acc.waitT / N * 500 / 60, asks: acc.asks / N * 500 / 60 }, minAtScale: acc.t / N * P.scale / 60, keysPer1000: acc.keys / N * 1000, shownPer1000: acc.shown / N * 1000, waitPct: acc.wait / acc.t,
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
  // persona D (group → pick → sweep), per 500
  const R = p.res, D = R.D;
  if (D) {
    lines.push('', `#### ${who}: D (group → pick → sweep) per 500 — section ask "${PERSONAS[who].sectionAsk.q}" ${(parsed.get(PERSONAS[who].sectionAsk.q) || {}).works ? 'works' : 'FAILS'}`);
    lines.push('| cond | groups | min / 500 | recall | precision | full looks / 500 | looking | keys | waiting | asks |', '|---|---|---|---|---|---|---|---|---|---|');
    const WI = { D: 'three moves', 'D-good': '+ keep all good', 'D-1': 'one pick (charter v1)', 'D-ask': 'three moves, ask sections', 'D-scene': 'three moves', 'D-scene-good': '+ keep all good', 'D-scene-1': 'one pick', 'D-fold': 'three moves', 'D-fold-good': '+ keep all good', 'D-fold-1': 'one pick', 'D-fold-ask': 'three moves, ask sections' };
    const GR = c => c.startsWith('D') ? { core: 'core stacks', fold: 'Debug fold (what-if)', scene: 'his real tries (what-if)' }[dOpt(c).grp] : 'every photo';
    for (const c of ['A', 'C', 'D', 'D-good', 'D-1', 'D-ask', 'D-fold', 'D-fold-good', 'D-fold-1', 'D-fold-ask', 'D-scene', 'D-scene-good', 'D-scene-1']) { const x = R[c]; if (x) lines.push(`| ${c}${WI[c] ? ' · ' + WI[c] : ''} | ${GR(c)} | ${f1(x.minPer500)} | ${pc(x.recall)} | ${pc(x.precision)} | ${f1(x.looksPer500, 0)} | ${f1(x.split.look)} | ${f1(x.split.keys)} | ${f1(x.split.wait)} | ${f1(x.split.asks)} |`); }
    lines.push('', 'moves per run (three moves; keep all good where offered): ' + ['D', 'D-good', 'D-fold', 'D-fold-good'].filter(c => R[c + ':moves']).map(c => { const m = R[c + ':moves']; return `${c} skip ${f1(m.skip, 0)} · pick ${f1(m.pick, 0)} · several ${f1(m.several, 0)}${m.good ? ' · all good ' + f1(m.good, 0) : ''}`; }).join(' | '));
    for (const c of ['D', 'D-fold', 'D-scene']) { const y = R[c + ':ceiling']; if (y) lines.push('', `${GR(c)}: ${y.groups} groups, ${y.multi} of 2+ (${y.noKeep} of them hold no real keep); ${y.keepGroups} hold a real keep, ${y.multiKeep} hold 2+, and those hold ${pc(y.keepsInMulti)} of his ${y.keeps} keeps; ${y.overrideGroups} have good ≥ 2`); }
    lines.push('', '| groups, pick is a real keep | D min / 500 | D recall | D-1 recall | D-1 ceiling (perfect eye) | D-1 lost: wrong pick, good < 2 | D-1 lost: one pick (two where good ≥ 2) |', '|---|---|---|---|---|---|---|');
    for (const g of ['', '-fold']) for (const h of ['', ...HITS.map(x => '@' + Math.round(x * 100))]) { const x = R['D' + g + h], x1 = R['D' + g + '-1' + h], y = R['D' + g + '-1' + h + ':ceiling']; if (!x || !x1) continue;
      lines.push(`| ${g ? 'fold' : 'core'}, ${h ? h.slice(1) + ' %' : 'as ' + (g ? 'the fold' : 'the core') + ' picks (' + pc(R[g ? 'B-fold-eyes:pickHit' : 'B:pickHit']) + ')'} | ${f1(x.minPer500)} | ${pc(x.recall)} | ${pc(x1.recall)} | ${pc(y.ceiling)} | ${pc(y.lostWrongPick)} | ${pc(y.lostCap)} |`); }
    const perLook = D.minPer500 * 60 / D.looksPer500, c0 = R['D:ceiling'];
    lines.push('', `to reach 5 min / 500 at D's cost per full look (${f1(perLook, 2)} s, keys and waits included) D may take ${f1(300 / perLook, 0)} full looks; it takes ${f1(D.looksPer500, 0)} (${c0.groups} groups over ${p.frames} frames → ${f1(c0.groups / p.frames * 500, 0)} groups / 500)`);
  }
  // round 3: rows of singles, moments, the soft hint
  if (R['D-rows']) {
    const GN = g => g === 'D' ? 'core stacks' : g === 'D-fold' ? 'Debug fold' : 'moments ≤ ' + g.slice(5).replace('x', ' s, FP ≤ ');
    const grpN = g => { const y = R[g + ':ceiling']; return y ? y.groups / p.frames * 500 : null; };
    lines.push('', `#### ${who}: D-rows · D-moments · "looks soft, skip?" (spot < ${SOFT_SPOT_HINT}) per 500`);
    lines.push('| groups | groups / 500 | of them single | D min | D recall | + rows | + rows + keep all good | + hint | + rows + hint | + rows + hint + keep all good | rows + hint, strip glanced (pessimistic) |', '|---|---|---|---|---|---|---|---|---|---|---|');
    const cell = c => R[c] ? `${f1(R[c].minPer500)} @ ${pc(R[c].recall)}` : '–';
    for (const g of ['D', 'D-fold', ...MOMENTS.map(([x, l]) => `D-mom${x}x${l}`)]) { const y = R[g + ':ceiling']; if (!y) continue;
      lines.push(`| ${GN(g)} | ${f1(grpN(g), 0)} | ${f1((y.groups - y.multi) / p.frames * 500, 0)} | ${f1(R[g].minPer500)} | ${pc(R[g].recall)} | ${cell(g + '-rows')} | ${cell(g + '-good-rows')} | ${cell(g + '-hint')} | ${cell(g + '-rows-hint')} | ${cell(g + '-good-rows-hint')} | ${cell(g + '-rowsg-hint')} |`); }
    lines.push('', `moments he opens (the measured rule: one core row, gap, FP across the gap ≤ limit; stacks folded to pick + "N good"):`);
    lines.push('| rule | moments / 500 | open | + keep all good | + keep all good + rows | + hint | + hint + keep all good | + hint + keep all good + rows | tiles glanced | glanced + keep all good |', '|---|---|---|---|---|---|---|---|---|---|');
    for (const [x, l] of MOMENTS) { const g = `D-mr${x}x${l}`; if (!R[g]) continue; lines.push(`| ≤ ${x} s, FP ≤ ${l} | ${f1(R[g].moments500, 0)} | ${cell(g)} | ${cell(g + '-good')} | ${cell(g + '-good-rows')} | ${cell(g + '-hint')} | ${cell(g + '-good-hint')} | ${cell(g + '-good-rows-hint')} | ${cell(g + '-rowsg')} | ${cell(g + '-rowsg-good')} |`); }
    const all = Object.keys(R).filter(k => /^D/.test(k) && !k.includes(':') && R[k].minPer500 != null && !dOpt(k).hit && !dOpt(k).sections && dOpt(k).stripEye === 'look' && dOpt(k).mode !== 'one' && dOpt(k).grp !== 'scene');
    const under = all.filter(k => R[k].minPer500 <= 5).sort((x, y) => R[y].recall - R[x].recall), at90 = all.filter(k => R[k].recall >= 0.9).sort((x, y) => R[x].minPer500 - R[y].minPer500);
    const show = k => { const x = R[k]; return `**${k}** ${f1(x.minPer500)} min @ ${pc(x.recall)} recall, ${pc(x.precision)} precision (looking ${f1(x.split.look)} · keys ${f1(x.split.keys)} · waiting ${f1(x.split.wait)}; ${f1(x.looksPer500, 0)} full looks)`; };
    lines.push('', 'best at ≤ 5 min: ' + (under.length ? show(under[0]) : 'none reaches 5 min') + ' · fastest at ≥ 90 % recall: ' + (at90.length ? show(at90[0]) : 'none'));
    if (!under.length) { const best = all.slice().sort((x, y) => R[x].minPer500 - R[y].minPer500)[0]; lines.push('', 'fastest at all: ' + show(best)); }
    for (const k of [under[0], at90[0]].filter(Boolean)) { const mv = R[k + ':moves']; if (mv) lines.push('', k + ' moves per run: ' + Object.entries(mv).filter(([, v]) => v).map(([k, v]) => `${k} ${f1(v, 0)}`).join(' · ')); }
  }
  lines.push('', 'asks: ' + p.asks.map(a => `"${a.q}" ${a.works ? 'works' + (a.view ? ' (' + a.view + ')' : '') : 'FAILS (' + (a.unknown || []).join(', ') + ')'}`).join(' · '));
}
fs.writeFileSync(path.join(OUT, 'sim.md'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
