// expand.py's rewordings → train rows: kept where, on the source row's shoot, the page would send it to the Mac's model as one piece
// (one clause, read as 'find'), the gold still runs, and it is not within one word of a held row.
//   node Tools/skim-planner/expand_check.mjs --in x1.jsonl --out x1.train.jsonl
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { A, shoot, reader } from './world.mjs'; import { run } from './run.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; }, EV = path.join(os.homedir(), 'LuminaEvidence/skim-planner');
const jl = f => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)), nrm = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const hk = jl(path.join(EV, 'data/held.jsonl')).map(r => nrm(r.user).split(' '));
const near = w => hk.some(h => { if (Math.abs(h.length - w.length) > 1) return false; let i = 0, j = 0, d = 0; while (i < h.length && j < w.length) { if (h[i] === w[j]) { i++; j++; } else { d++; if (d > 1) return false; if (h.length > w.length) i++; else if (w.length > h.length) j++; else { i++; j++; } } } return d + (h.length - i) + (w.length - j) <= 1; });
const META = new Map(jl(path.join(EV, 'data/train-meta.jsonl')).map(r => [r.id, r]));   // a rewording of a several-part ask that came out much shorter has dropped a part: its gold no longer fits
const WS = new Map(), world = s => { if (!WS.has(s)) { const sh = shoot(s); WS.set(s, {sh, W:reader(sh)}); } return WS.get(s); }, st = {in:0, split:0, read:0, held:0, gold:0, dup:0, short:0, kept:0}, seen = new Set(), out = [];
for (const r of jl(arg('in'))) { st.in++; const {sh, W} = world(r.shoot), q = r.user.trim().slice(0, 400);
  if (A.steps(q).length !== 1) { st.split++; continue; } const R = W.read(q); if (R && R.kind !== 'find') { st.read++; continue; }
  const m = META.get(r.from); if (m && (m.nparts > 1 || m.gold.steps.length + m.gold.cant.length > 2) && q.split(/\s+/).length < 0.6 * m.words) { st.short++; continue; }
  const k = nrm(q); if (seen.has(k)) { st.dup++; continue; } if (near(k.split(' '))) { st.held++; continue; }
  const G = run(sh, r.gold.steps, r.shown); if (G.unread || G.nav) { st.gold++; continue; }
  seen.add(k); st.kept++; out.push({messages:[{role:'system', content:W.brief}, {role:'user', content:q}, {role:'assistant', content:JSON.stringify(r.gold)}], id:r.id, intent:r.intent}); }
fs.writeFileSync(arg('out'), out.map(o => JSON.stringify(o)).join('\n') + '\n'); console.log(JSON.stringify(st));
