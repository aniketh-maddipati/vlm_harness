// The owner's test (2026-12-02: "broad, any result, use bund and night phrases"): Bund and night phrasings on his
// Shanghai card (58 photos), read into plans (model on and off), the content matched by vision-router's SigLIP 2
// (siglip_match.py, branch claude/vision-router-research-d219f6), scored against vision-router's hand truth
// (~/LuminaEvidence/vision-router/truth.json: the Bund, clock tower, scooters). The measured filters (night, sharp)
// are judged as a reading only: the clock on this card is off, the page's own filter is not what is tested here.
//   VR_MATCH=<siglip_match.py> node bund.mjs        → results/bund.json + a table
import {A, CTX, ITEMS} from './lib.mjs';
import {vocab, askPlan, compile, offline, needsLook, askLook, move, CONTENT_KINDS} from './plan.mjs';
import {spawnSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
const HERE = new URL('.', import.meta.url).pathname, H = homedir();
const PY = H + '/LuminaEvidence/venv-siglip/bin/python', IDX = H + '/LuminaEvidence/vision-router/siglip/base', TAGS = H + '/LuminaEvidence/vision-router/tier3-4b.jsonl';
const truth = JSON.parse(readFileSync(H + '/LuminaEvidence/vision-router/truth.json', 'utf8'));
const CARD = JSON.parse(readFileSync(IDX + '.json', 'utf8')).files.filter(f => f.startsWith('card-'));
const T = k => new Set((truth[k] || []).filter(f => f.startsWith('card-')));
const CASES = [
  ['the Bund at night', ['night'], 'the Bund'], ['Bund skyline after dark', ['night'], 'the Bund'],
  ['night shots of the Bund, sharpest first', ['night sharpest first', 'night rank by focus'], 'the Bund'],
  ['the waterfront skyline lit up at night', ['night'], 'the Bund'], ['the towers across the river at night', ['night'], 'the Bund'],
  ['the Bund but only the sharp ones', ['sharp'], 'the Bund'], ['show me the Bund', [''], 'the Bund'],
  ['best 3 of the Bund at night', ['night best 3'], 'the Bund'], ['the Bund at night but not the blurry ones', ['night not soft'], 'the Bund'],
  ['keep the sharp Bund shots', ['sharp keep'], 'the Bund'],
  ['night photos with the clock tower, order by sharpness', ['night sharpest first', 'night rank by focus'], 'clock tower'],
  ['the clock tower after dark', ['night'], 'clock tower'], ['the old clock tower on the Bund', [''], 'clock tower'],
  ['scooters at night', ['night'], 'scooter or motorbike'],
  ['night street scenes, no Bund', ['night'], null], ['the Pearl Tower lit up', [''], null]];
const inert = c => !c.not && ((c.k === 'where' && c.v === 'all') || (c.k === 'kind' && c.v === 'photo'));
const fkey = line => { if (!line) return 'none'; try { const st = A.parse(line + ' ', CTX).st;
  return JSON.stringify({scope: st.scope.filter(c => !inert(c) && !CONTENT_KINDS.has(c.k)).map(c => JSON.stringify(c)).sort(), verb: st.verb && st.verb.k !== 'show' ? st.verb : null, arr: st.arr || {}}); } catch (_) { return '?'; } };
const V = vocab(), rows = [];
// the shoot in a line for the look: its most common seen words (Vision + the 4B index), most common first
const SHOOTW = (() => { const n = {}; for (const it of ITEMS) for (const t of it.tags || []) n[t] = (n[t] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([t]) => t).join(', '); })();
await askPlan('hide the clips', V);
for (const [say, lines, tk] of CASES) {
  const t = performance.now(), raw = await askPlan(say, V), on = compile(raw, V, say);
  for (const s of on.steps) if (s.content && needsLook(s.content, say)) s.look = await askLook(s.content, process.env.NOSHOOT ? '' : SHOOTW) || null;
  rows.push({say, lines, tk, on, off: offline(say), ms: performance.now() - t});
}
// one matcher call for every content phrase (model load ~5 s, then ~10 ms a phrase)
const reqs = [];
for (const r of rows) for (const which of ['on', 'off']) { const st = r[which].steps.find(s => s.content || s.without);
  r[which + 'Req'] = st ? reqs.push({content: st.content || st.without, ...(st.look ? {look: st.look} : {}), ...(st.content && st.without ? {without: st.without} : {}), ids: CARD}) - 1 : null; }
const p = spawnSync(PY, [process.env.VR_MATCH, 'google/siglip2-base-patch16-224', IDX, '-', TAGS], {input: JSON.stringify(reqs), maxBuffer: 64 << 20});
if (p.status !== 0) { console.error(String(p.stderr).slice(-2000)); process.exit(1); }
const out = JSON.parse(String(p.stdout));
// kept at the matcher's cut, and as the owner asked ("broad"): a looser cut, 0.1 · best instead of 0.25 · best
const kept = (o, rel) => { if (!o) return []; const cut = rel ? Math.max(0.003, rel * o.best) : o.cut; return Object.entries(o.scores).filter(([, v]) => v >= cut).map(([k]) => k); };
const pr = (ids, tr) => { if (!tr || !tr.size) return null; const hit = ids.filter(i => tr.has(i)).length; return {n: ids.length, p: ids.length ? hit / ids.length : 0, r: hit / tr.size}; };
const f2 = x => x == null ? '—' : x.toFixed(2);
const RELS = [null, 0.1, 0.05, 0.02], sum = {read: 0, readOff: 0, n: 0, found: 0, hasT: 0, at: RELS.map(() => ({P: [], R: [], n: []})), off: {P: [], R: []}};
console.log(['phrase', 'reading (model on)', 'reading (off)', 'content · look', 'found', ...RELS.map(r => 'n/P/R @' + (r || 'cut')), 'off n/P/R'].join('\t'));
for (const r of rows) {
  const lineOn = r.on.steps.map(s => s.line).filter(Boolean).join(' , '), lineOff = r.off.steps.map(s => s.line).filter(Boolean).join(' , ');
  const okOn = r.lines.some(l => fkey(l) === fkey(lineOn)), okOff = r.lines.some(l => fkey(l) === fkey(lineOff));
  const o = r.onReq != null ? out[r.onReq] : null, oo = r.offReq != null ? out[r.offReq] : null, tr = r.tk ? T(r.tk) : null, st = r.on.steps.find(s => s.content || s.without) || {};
  sum.n++; sum.read += okOn; sum.readOff += okOff; if (tr) { sum.hasT++; if (o && o.found) sum.found++; }
  const cells = RELS.map((rel, k) => { const v = pr(kept(o, rel), tr); if (tr) { sum.at[k].R.push(v ? v.r : 0); if (v && v.n) sum.at[k].P.push(v.p); sum.at[k].n.push(v ? v.n : 0); } return v ? v.n + '/' + f2(v.p) + '/' + f2(v.r) : (o ? kept(o, rel).length + '/·/·' : '—'); });
  const c = pr(kept(oo), tr); if (tr) { sum.off.R.push(c ? c.r : 0); if (c && c.n) sum.off.P.push(c.p); }
  console.log([r.say, (okOn ? 'ok ' : 'NO ') + (lineOn || '·'), (okOff ? 'ok ' : 'NO ') + (lineOff || '·'), (st.content || '') + (st.without ? ' / not ' + st.without : '') + (st.look ? ' · ' + st.look : ''), o ? o.found : '—', ...cells, c ? c.n + '/' + f2(c.p) + '/' + f2(c.r) : '—'].join('\t'));
}
const mean = xs => xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null;
console.log(`\nreading right: model on ${sum.read}/${sum.n}, model off ${sum.readOff}/${sum.n} · phrases with truth ${sum.hasT}, found ${sum.found}`);
RELS.forEach((rel, k) => console.log(`  cut ${rel ? rel + ' · best' : 'matcher\'s (0.25 · best)'}: mean kept ${f2(mean(sum.at[k].n))} · P ${f2(mean(sum.at[k].P))} · R ${f2(mean(sum.at[k].R))}`));
console.log(`  model off (whole phrase, matcher's cut): P ${f2(mean(sum.off.P))} R ${f2(mean(sum.off.R))} · truth: ${['the Bund', 'clock tower', 'scooter or motorbike'].map(k => k + ' ' + T(k).size).join(', ')} of ${CARD.length}`);
writeFileSync(HERE + 'results/bund.json', JSON.stringify({rows: rows.map(({on, off, ...r}) => ({...r, on, off, match: r.onReq != null ? {...out[r.onReq], scores: undefined} : null})), reqs: reqs.map(q => ({...q, ids: undefined}))}, null, 1));
