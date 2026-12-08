// A9 · What distinguishes the 450 over-split "bursts by hand" groups, and one join-rule proposal.
// Reuses culleval caches (measure + exif). Does not change the page; scores join variants via cuts.
//   node Tools/culleval/oversplit.mjs [--out ~/LuminaEvidence/culleval] [--jobs 4]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { run } from './lib/core.mjs';
import { measureAll, keyOf } from './lib/measure.mjs';
import { seconds, truthGroups, inOrder, sameFraming } from './lib/truth.mjs';
import { pairwise, splits, members } from './lib/score.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const home = p => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);
const OUT = home(arg('out', '~/LuminaEvidence/culleval'));
const CONFIG = home(arg('config', path.join(OUT, 'shoots.json')));
const EXIFTOOL = arg('exiftool', fs.existsSync('/usr/local/bin/exiftool') ? '/usr/local/bin/exiftool' : 'exiftool');
const GAPS = { repeatGap: +arg('repeat-gap', 2), sceneGap: +arg('scene-gap', 10) };
const log = s => console.error(s);
const config = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
const shoots = config.shoots || config;

const walk = (dir, re) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.name.startsWith('.') ? [] : e.isDirectory() ? walk(path.join(dir, e.name), re) : re.test(e.name) ? [path.join(dir, e.name)] : []).sort();
const TAGS = ['DateTimeOriginal', 'SequenceImageNumber', 'ShutterCount', 'ExposureTime', 'FNumber', 'ISO', 'FocalLength', 'Orientation', 'LensModel'];
function exif(files) {
  const file = path.join(OUT, 'cache/exif.json'); let cache = {};
  try { cache = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) {}
  const keys = new Map(files.map(f => [f, keyOf(f)])), todo = files.filter(f => !cache[keys.get(f)]);
  if (todo.length) {
    log('exiftool: ' + todo.length);
    const args = path.join(OUT, 'cache/exiftool-args.txt'); fs.writeFileSync(args, todo.join('\n') + '\n');
    let out; try { out = execFileSync(EXIFTOOL, ['-fast', '-q', '-json', '-n', ...TAGS.map(t => '-' + t), '-@', args], { maxBuffer: 1 << 30 }); } catch (e) { out = e.stdout; if (!out?.length) throw e; }
    for (const r of JSON.parse(out.toString())) cache[keys.get(r.SourceFile)] = r;
    fs.rmSync(args); fs.writeFileSync(file, JSON.stringify(cache));
  }
  return new Map(files.map(f => [f, cache[keys.get(f)] || {}]));
}

const ham = (a, b) => {
  if (!a || !b) return null;
  const A = String(a), B = String(b); let n = 0;
  for (let i = 0; i < Math.min(A.length, B.length); i++) if (A[i] !== B[i]) n++;
  return n + Math.abs(A.length - B.length);
};
const day = d => (d || '').slice(0, 10).replace(/:/g, '-');
const stamp = d => (d || '').replace(/^(\d{4}):(\d{2}):/, '$1-$2-');

// Current page join predicate (lumina-core-v4 buildShoot start:), parameterized.
function wouldJoin(prev, cur, gap, { dhashMax = 6, gapMax = 2, noHashGap = 1, hardSplit = 28 } = {}) {
  const sq = cur.seqImage, ps = prev.seqImage;
  const h = ham(prev.dhash, cur.dhash);
  if (h != null && h >= hardSplit) return { join: false, why: 'dhash>=' + hardSplit, h, gap };
  if (sq != null && ps != null) return { join: sq === ps + 1 && gap <= gapMax, why: 'seq', h, gap };
  if (h != null) return { join: gap <= gapMax && h <= dhashMax, why: 'dhash', h, gap };
  return { join: gap <= noHashGap, why: 'nohash', h, gap };
}

async function loadShoot(sh) {
  const dir = home(sh.raws);
  if (!fs.existsSync(dir)) return null;
  const all = walk(dir, /\.arw$/i), ex = exif(all), seen = new Set();
  const inShoot = d => !(sh.dates && !sh.dates.includes(day(d))) && !(sh.datesExclude && sh.datesExclude.includes(day(d))) && !(sh.from && stamp(d) < sh.from) && !(sh.to && stamp(d) > sh.to);
  const files = all.filter(f => {
    const e = ex.get(f); if (!inShoot(e.DateTimeOriginal)) return false;
    const k = e.ShutterCount != null ? 's' + e.ShutterCount : f; if (seen.has(k)) return false; seen.add(k); return true;
  });
  if (!files.length) return null;
  const measured = await measureAll(files, path.join(OUT, 'cache/measure.json'), { jobs: +arg('jobs', 4), log });
  const list = files.map(f => measured.get(f)).filter(p => !p.err);
  const byPath = new Map(list.map(p => [p.path, p]));
  const frames = list.map(f => {
    const e = ex.get(f.path);
    return { id: f.path, name: path.basename(f.path), date: e.DateTimeOriginal, t: seconds(e.DateTimeOriginal),
      seq: e.SequenceImageNumber ?? null, shutter: e.ShutterCount ?? null, lens: e.LensModel || '', fl: e.FocalLength || 0,
      orient: e.Orientation || 1, exp: e.ExposureTime, fnum: e.FNumber, iso: e.ISO,
      dhash: f.dhash, focus: f.focus, seqImage: f.seqImage ?? e.SequenceImageNumber ?? null };
  });
  return { sh, list, byPath, frames, truth: truthGroups(frames, GAPS) };
}

function edgesInTruth(truthMap, frames) {
  // consecutive pairs (in capture order) that share a truth group label
  const F = inOrder(frames), out = [];
  for (let i = 1; i < F.length; i++) {
    const a = F[i - 1], b = F[i];
    if (truthMap.get(a.id) === truthMap.get(b.id)) out.push([a, b]);
  }
  return out;
}

function feature(a, b) {
  const gap = b.t - a.t;
  const h = ham(a.dhash, b.dhash);
  const focusDelta = (a.focus != null && b.focus != null) ? Math.abs(a.focus - b.focus) : null;
  const focusRatio = (a.focus && b.focus) ? Math.min(a.focus, b.focus) / Math.max(a.focus, b.focus) : null;
  const expRatio = (a.exp && b.exp) ? Math.max(a.exp, b.exp) / Math.min(a.exp, b.exp) : null;
  const isoDelta = (a.iso != null && b.iso != null) ? Math.abs(a.iso - b.iso) : null;
  const seqOk = a.seq != null && b.seq != null && b.seq === a.seq + 1;
  return { gap, h, focusDelta, focusRatio, expRatio, isoDelta, seqOk, same: sameFraming(a, b), count: 2 };
}

function summarize(edges) {
  const q = (arr, f) => { const a = arr.filter(x => x != null).sort((x, y) => x - y); if (!a.length) return null;
    return { n: a.length, p50: a[Math.floor(a.length * 0.5)], p90: a[Math.floor(a.length * 0.9)], mean: +(a.reduce((s, x) => s + x, 0) / a.length).toFixed(3) }; };
  return {
    n: edges.length,
    gap: q(edges.map(e => e.gap)),
    dhash: q(edges.map(e => e.h)),
    focusDelta: q(edges.map(e => e.focusDelta)),
    focusRatio: q(edges.map(e => e.focusRatio)),
    expRatio: q(edges.map(e => e.expRatio)),
    seqOk: edges.filter(e => e.seqOk).length,
    sameFraming: edges.filter(e => e.same).length,
    gap_le_2: edges.filter(e => e.gap <= 2).length,
    gap_le_2_h_gt_6: edges.filter(e => e.gap <= 2 && e.h != null && e.h > 6).length,
    gap_le_2_h_le_10: edges.filter(e => e.gap <= 2 && e.h != null && e.h <= 10).length,
    gap_le_2_h_le_12: edges.filter(e => e.gap <= 2 && e.h != null && e.h <= 12).length,
    gap_2_to_3: edges.filter(e => e.gap > 2 && e.gap <= 3).length,
  };
}

async function main() {
  const loaded = [];
  for (const sh of shoots) {
    log('load ' + sh.id);
    const s = await loadShoot(sh);
    if (s) loaded.push(s); else log('  skip ' + sh.id);
  }

  const splitEdges = [], joinEdges = [], allTruthEdges = [];
  let baseline = { truthGroups: 0, exact: 0, overSplit: 0, precision: null, recall: null };
  const idMaps = []; // per shoot: {core, truth, list, frames, byPath}

  for (const s of loaded) {
    const core = run(s.list);
    const ids = s.list.map(p => p.path);
    const pw = pairwise(core.stack, s.truth.repeat, ids);
    const sp = splits(core.stack, s.truth.repeat, ids);
    baseline.truthGroups += sp.truthGroups; baseline.exact += sp.exact; baseline.overSplit += sp.overSplit;
    idMaps.push({ ...s, core, ids, pw, sp });

    for (const [a, b] of edgesInTruth(s.truth.repeat, s.frames)) {
      const feat = feature(a, b);
      allTruthEdges.push(feat);
      const sameStack = core.stack.get(a.id) === core.stack.get(b.id);
      if (sameStack) joinEdges.push(feat); else splitEdges.push(feat);
    }
  }
  // recompute pooled precision/recall
  {
    let tp = 0, fp = 0, fn = 0;
    for (const s of idMaps) { tp += s.pw.tp; fp += s.pw.fp; fn += s.pw.fn; }
    baseline.precision = tp + fp ? tp / (tp + fp) : null;
    baseline.recall = tp + fn ? tp / (tp + fn) : null;
    baseline.tp = tp; baseline.fp = fp; baseline.fn = fn;
  }

  const analysis = {
    baseline,
    split_edges: summarize(splitEdges),
    kept_joined_edges: summarize(joinEdges),
    all_truth_edges: summarize(allTruthEdges),
  };

  // Propose variants: raise dhashMax while keeping gapMax=2; optional gapMax=3 with tight dhash
  const variants = [
    { name: 'baseline (dhash≤6, gap≤2s)', dhashMax: 6, gapMax: 2 },
    { name: 'dhash≤8, gap≤2s', dhashMax: 8, gapMax: 2 },
    { name: 'dhash≤10, gap≤2s', dhashMax: 10, gapMax: 2 },
    { name: 'dhash≤12, gap≤2s', dhashMax: 12, gapMax: 2 },
    { name: 'dhash≤6, gap≤3s', dhashMax: 6, gapMax: 3 },
    { name: 'dhash≤10, gap≤3s', dhashMax: 10, gapMax: 3 },
    { name: 'dhash≤10 or focusRatio≥0.85, gap≤2s', dhashMax: 10, gapMax: 2, focusRatioMin: 0.85 },
  ];

  const scored = [];
  for (const v of variants) {
    let tp = 0, fp = 0, fn = 0, exact = 0, overSplit = 0, truthGroups = 0, forced = 0;
    for (const s of idMaps) {
      // Build cuts: force-join when variant says join but baseline start would split
      const cuts = {};
      const F = inOrder(s.frames);
      const byId = new Map(); // path → core frame id
      // core run assigns ids; get them from a fresh run
      const probe = run(s.list);
      // Map path → page id via order in list / byId from core — use run's idOf
      const idOf = probe.idOf; // path → id
      for (let i = 1; i < F.length; i++) {
        const a = F[i - 1], b = F[i];
        const gap = b.t - a.t;
        const pa = s.byPath.get(a.id), pb = s.byPath.get(b.id);
        if (!pa || !pb) continue;
        const base = wouldJoin(pa, pb, gap, { dhashMax: 6, gapMax: 2 });
        let join = wouldJoin(pa, pb, gap, v).join;
        if (v.focusRatioMin != null && !join) {
          const fr = feature(a, b).focusRatio;
          if (gap <= v.gapMax && fr != null && fr >= v.focusRatioMin && (ham(pa.dhash, pb.dhash) ?? 99) < 28)
            join = true;
        }
        if (join && !base.join) {
          const id = idOf.get(b.id);
          if (id != null) { cuts[id] = false; forced++; }
        }
      }
      const core = Object.keys(cuts).length ? run(s.list, cuts) : probe;
      const pw = pairwise(core.stack, s.truth.repeat, s.ids);
      const sp = splits(core.stack, s.truth.repeat, s.ids);
      tp += pw.tp; fp += pw.fp; fn += pw.fn;
      exact += sp.exact; overSplit += sp.overSplit; truthGroups += sp.truthGroups;
    }
    const precision = tp + fp ? tp / (tp + fp) : null;
    const recall = tp + fn ? tp / (tp + fn) : null;
    scored.push({
      ...v, forced, truthGroups, exact, overSplit,
      precision, recall, f1: precision != null && recall != null && (precision + recall) ? 2 * precision * recall / (precision + recall) : null,
      tp, fp, fn,
    });
    log(v.name + ' · P ' + (precision == null ? '–' : (precision * 100).toFixed(1) + '%') + ' R ' + (recall == null ? '–' : (recall * 100).toFixed(1) + '%') + ' over-split ' + overSplit + ' forced ' + forced);
  }

  // Pick best with precision === 1 (or null fp=0) and max recall
  const safe = scored.filter(s => s.fp === 0 || s.precision === 1);
  const best = safe.slice().sort((a, b) => (b.recall || 0) - (a.recall || 0) || a.overSplit - b.overSplit)[0];

  const report = {
    when: new Date().toISOString(),
    level: 'bursts by hand (repeat)',
    analysis,
    variants: scored,
    proposal: best,
    rule_text: best && `Join when gap ≤ ${best.gapMax}s and dHash ≤ ${best.dhashMax}` + (best.focusRatioMin ? ` (or focus ratio ≥ ${best.focusRatioMin} within that gap, dHash < 28)` : '') + '; keep hard split at dHash ≥ 28; seq+1 within gap still joins.',
  };

  const dir = path.join(OUT, 'report/oversplit-' + new Date().toISOString().replace(/[:.]/g, '').slice(0, 15));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'oversplit.json'), JSON.stringify(report, null, 2));
  const md = [
    '# Culleval over-split (A9)', '',
    report.when, '',
    '## Baseline (page join: dHash ≤ 6, gap ≤ 2 s)', '',
    `- truth groups ${baseline.truthGroups} · exact ${baseline.exact} · over-split **${baseline.overSplit}**`,
    `- precision ${(baseline.precision * 100).toFixed(1)} % · recall ${(baseline.recall * 100).toFixed(1)} %`,
    '',
    '## Split edges inside truth groups (what the page failed to join)', '',
    '```json', JSON.stringify(analysis.split_edges, null, 2), '```', '',
    '## Joined edges (for contrast)', '',
    '```json', JSON.stringify(analysis.kept_joined_edges, null, 2), '```', '',
    '## Variants (precision must stay 100 %)', '',
    '| rule | precision | recall | F1 | over-split | forced joins |',
    '|---|---:|---:|---:|---:|---:|',
    ...scored.map(s => `| ${s.name} | ${s.precision == null ? '–' : (s.precision * 100).toFixed(1) + ' %'} | ${s.recall == null ? '–' : (s.recall * 100).toFixed(1) + ' %'} | ${s.f1 == null ? '–' : s.f1.toFixed(2)} | ${s.overSplit} | ${s.forced} |`),
    '',
    '## Proposal', '',
    report.rule_text || '(none kept precision)',
    '',
    best ? `Before → after over-split: ${baseline.overSplit} → ${best.overSplit}; recall ${(baseline.recall * 100).toFixed(1)} % → ${(best.recall * 100).toFixed(1)} %.` : '',
    '',
    'Page change (outside Argon): in `lumina-core-v4.js` stack `start` predicate, raise the dHash join ceiling from 6 to the proposed value.',
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'oversplit.md'), md + '\n');
  console.log(md);
  console.log('\nwrote ' + dir);
}

await main();
