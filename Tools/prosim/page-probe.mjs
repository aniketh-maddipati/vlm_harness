// prosim page probe: the real Pick page (Tests/web/ask-lib: Chromium, plumbing.js, the Node bridge, a 9-photo
// shoot with one 3-frame burst) asked what a pro's keys and words do. Measures, changes nothing in the repo.
//   1. keys: does K / R / ⏎ / 1–5 move on? (a key that decides but doesn't advance costs a second key per photo)
//   2. words: each persona phrase through window.LuminaAsk.parse — what it becomes (a view, a find, an op, nothing)
//   3. timing: '/' + phrase + ⏎ on the page → view / find shown (Chromium, not WKWebView: a floor, not the app)
//   node Tools/prosim/page-probe.mjs [--out ~/LuminaEvidence/prosim/2026-12-03/page-probe.json]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { askSetup } from '../../Tests/web/ask-lib.mjs';

const oi = process.argv.indexOf('--out'), OUT = oi > 0 ? process.argv[oi + 1] : path.join(os.homedir(), 'LuminaEvidence/prosim/2026-12-03/page-probe.json');
const { start, finish } = await askSetup('prosim-page-probe', 240);
const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW';
const prep = b => { b.siglip = {}; b.tags = {}; for (let i = 0; i < 9; i++) { b.siglip[rel(i)] = { people: i < 5 ? 0.6 : 0.01, family: i < 3 ? 0.5 : 0.01, rings: i === 4 ? 0.6 : 0.01, landscape: i >= 5 ? 0.6 : 0.01 }; b.tags[rel(i)] = { labels: i < 5 ? ['people', 'portrait'] : ['landscape', 'sky'], faces: i < 5 ? 3 : 0, text: [] }; } };
const { page, L, key, type, wait } = await start(true, { prep });
await wait(1000);
const out = { when: new Date().toISOString(), keys: {}, words: {}, timing: {} };

// 1. keys, from the first photo, one at a time, undoing each so the next starts clean
const at = () => L(() => { const l = __lumina.logic(), s = l.state; return { cur: s.cur, idx: l.data.order.indexOf(s.cur), marks: { ...s.marks }, stars: { ...(s.stars || {}) }, large: !!s.large, stack: s.open || null }; });
for (const k of ['KeyK', 'KeyR', 'Enter', 'Digit3', 'KeyY', 'ArrowRight', 'Space']) {
  await L(() => { const l = __lumina.logic(); l.setState({ cur: l.data.order[0], marks: {}, stars: {}, large: false }); }); await wait(200);
  const a = await at(); await key(k, 350); const b = await at();
  out.keys[k] = { moved: b.idx - a.idx, marked: JSON.stringify(b.marks) !== JSON.stringify(a.marks) ? Object.values(b.marks).join() : '', starred: JSON.stringify(b.stars) !== JSON.stringify(a.stars), large: b.large };
  await key('Escape', 150);
}

// 2. words: what the ask line makes of each persona's phrase
const PHRASES = {
  wedding: ['what\'s missing', 'anything I missed?', 'family formals, one at a time', 'the rings', 'the kiss', 'first dance', 'eyes closed', 'everyone with eyes open', 'best of each burst', 'people only', 'portraits one at a time', 'show me the 5 stars', 'keepers not starred yet', 'compare these side by side', 'how many kept'],
  travel: ['best per location', 'best of each row', 'anything I missed?', 'landscapes only', 'panorama candidates', 'golden hour', 'the sky', 'no people', 'one per scene', 'compare these side by side', 'sharpest of each stack', 'show the rejects', 'how many kept', 'rows with nothing kept'],
};
out.words = await L(P => { const A = window.LuminaAsk, c = A.context(__lumina.logic().askItems()); const R = {};
  for (const [who, qs] of Object.entries(P)) R[who] = qs.map(q => { let r; try { r = A.parse(q, c); } catch (e) { return { q, err: String(e.message || e) }; }
    const st = r && r.st || {}, arr = st.arr || {};
    return { q, view: arr.view || null, canvas: (arr.canvas || []).map(x => x.k), find: !!(st.find || st.set || st.q), skipped: (r.skip || st.skip || []).slice ? (r.skip || st.skip || []).slice(0, 8) : r.skip, keys: Object.keys(st).slice(0, 12), raw: JSON.stringify(st).slice(0, 240) }; });
  return R; }, PHRASES);

// 3. timing: the whole thing a person does, on the page
for (const q of ['anything I missed?', 'family formals, one at a time', 'best per location']) {
  await key('Escape', 200);
  await key('Slash', 250); await type(q); const t0 = await L(() => performance.now());
  await page.keyboard.press('Enter');
  const shown = await page.waitForFunction(() => window.luminaCanvas && (window.luminaCanvas.viewNow() || __lumina.logic().state.askView || __lumina.logic().state.askCv), null, { timeout: 4000 }).then(() => true, () => false);
  const t1 = await L(() => performance.now());
  out.timing[q] = { shown, ms: Math.round(t1 - t0), view: await L(() => { const v = window.luminaCanvas.viewNow(); return v ? v.kind + ':' + (v.ids || []).length : null; }), say: await L(() => { const n = document.querySelector('[data-lumina="ask-say"]'); return n ? n.textContent : ''; }) };
  await key('Escape', 300);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1).slice(0, 6000));
await finish();
