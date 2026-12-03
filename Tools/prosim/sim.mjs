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

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

function pass(sh, cond, persona, r) {
  const core = cond === 'B-scene' ? (sh.sceneCore ||= run(sh.list, cutsFor(sh.core, sh.truth.scene, sh.core.order))) : sh.core;
  const { kept: K, list } = sh, byPath = new Map(list.map(p => [p.path, p]));
  const keep = new Set(); let t = 0, keys = 0, shown = 0, wait = 0;
  const T = (s, k = 0, w = 0) => { t += s + k * COST.key + w; keys += k; wait += w; };
  const decide = (id, eye, bias = false) => { const p = K.has(id) ? EYE[eye].t : (bias ? EYE.proposedF : EYE[eye].f); if (r() < p) keep.add(id); };
  const flagged = id => { const f = core.flags.get(id); return f.soft || f.blown || f.shake; };
  const order = core.order, stackOf = new Map(core.stacks.map(s => [s.ids[0], s]));
  if (cond === 'A') {
    for (const id of order) { shown++; T(COST.look, 1, WAIT.advance); decide(id, 'look'); }
  } else {
    const trust = cond === 'C-trust';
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
  if (cond === 'C' || cond === 'C-trust') {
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
  for (const cond of ['A', 'B', 'B-scene', 'C', 'C-trust']) {
    const acc = { t: 0, keys: 0, shown: 0, wait: 0, tp: 0, kp: 0, kt: 0, moments: 0, momentsHit: 0, rows: 0, rowsHit: 0, rescued: 0 };
    for (let seed = 1; seed <= SEEDS; seed++) for (const s of sh) {
      const r = rng(seed * 7919 + s.ids.length), p = pass(s, cond, P, r), q = score(s, p.keep);
      for (const k of ['t', 'keys', 'shown', 'wait', 'rescued']) acc[k] += p[k] / SEEDS;
      for (const k of Object.keys(q)) acc[k] += q[k] / SEEDS;
    }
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
  for (const [c, r] of Object.entries(p.res)) lines.push(`| ${c} | ${f1(r.minPer1000)} | ${f1(r.minAtScale, 0)} | ${f1(r.keysPer1000, 0)} | ${f1(r.shownPer1000, 0)} | ${pc(r.waitPct)} | ${pc(r.precision)} | ${pc(r.recall)} | ${f1(r.keptPer1000, 0)} | ${pc(r.moments)} | ${pc(r.rows)} | ${f1(r.rescued)} |`);
  lines.push('', 'asks: ' + p.asks.map(a => `"${a.q}" ${a.works ? 'works' + (a.view ? ' (' + a.view + ')' : '') : 'FAILS (' + (a.unknown || []).join(', ') + ')'}`).join(' · '));
}
fs.writeFileSync(path.join(OUT, 'sim.md'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
