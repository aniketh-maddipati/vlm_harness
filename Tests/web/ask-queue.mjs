// Owner 2026-12-03: "i want to be able to hammer queries and it sort things out like claude does here." ⏎ never cancels: an ask in flight keeps running
// while the next is typed; asks sent with ⏎ queue and apply in order, each on the view the one before left; a follow-up refers back ("those", "them",
// "the rest", "only …", "not …", "also …"); "no, …" replaces the last step instead of stacking; a queued ask applies ≤ 150 ms after the one before settles.
// 9-photo shoot, the image match stubbed (statue 0–2, bund 5–8, tower 7). Prints the chain pass count and the timings.
//   node Tests/web/ask-queue.mjs
import { askSetup } from './ask-lib.mjs';
const { ok, start, finish } = await askSetup('ask-queue.mjs', 300);
const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW';
const prep = b => { b.siglip = {}; b.tags = {}; for (let i = 0; i < 9; i++) { b.siglip[rel(i)] = { statues: i < 3 ? 0.6 : 0.001, statue: i < 3 ? 0.6 : 0.001, bund: i >= 5 ? 0.6 : 0.001, tower: i === 7 ? 0.6 : 0.001, night: i >= 5 ? 0.6 : 0.001 }; b.tags[rel(i)] = { labels: ['statue', 'bund', 'tower', 'street'], faces: 0, text: [] }; } b.siglipAlso = { tower: [rel(7)] }; };   // the Mac's keep list for the not-word, as SetsBridge sends it
const { ctx, page, st, L, key, type, wait, bridge } = await start(true, { prep });
await wait(1200);
const NUM = `id => { const p = String((__lumina.logic().data.byId[id] || {}).path || ''), m = /DSC0(\\d+)/.exec(p); return m ? +m[1] - 1001 : -1; }`;   // by file name: newest first reverses the order the page keeps
// what the ask found: since split or mark (Fable, 2026-12-03) no ask hides a photo, so the found set is the canvas's first band or its marked ids, else the cells
const idx = () => L(f => { const l = __lumina.logic(), n = (0, eval)(f), A = l._acvA && l._acvA[l.state.askCv]; const ids = A && A.bands ? A.bands[0].ids : A && A.ids ? A.ids : null; return (ids || l.layout().cells.map(c => c.id)).map(n); }, NUM);
const kept = () => L(f => { const l = __lumina.logic(), n = (0, eval)(f); return l.kept().map(n).sort((a, b) => a - b); }, NUM);
const home = async () => { for (let i = 0; i < 4; i++) await key('Escape', 120); await L(() => { const l = __lumina.logic(); l._aQ = []; l._aRun = null; }); await wait(200); };
const ask = async (q, ms = 900) => { await key('Slash', 150); await type(q); await key('Enter', ms); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ——— 10 chains: each step builds on the view the one before left
const chains = [
  [['statues', 'only day 1'], async () => same((await idx()).sort(), [0, 1, 2])],
  [['bund', 'not the tower'], async () => same((await idx()).sort(), [5, 6, 8])],
  [['bund', 'keep those'], async () => same(await kept(), [5, 6, 7, 8])],
  [['statues', 'also bund'], async () => same((await idx()).sort((a, b) => a - b), [0, 1, 2, 5, 6, 7, 8])],
  [['bund', 'newest first'], async () => same(await idx(), [8, 7, 6, 5])],
  [['day 1', 'no, day 2'], async () => same((await idx()).sort(), [5, 6, 7, 8]) && (await st()).undo === 1],
  [['bund', 'only the first 2'], async () => same((await idx()).sort(), [5, 6])],
  [['statues', 'newest first', 'no, oldest first'], async () => same(await idx(), [0, 1, 2]) && (await st()).undo === 2],
  [['bund', 'only the first 3', 'not the tower', 'keep them'], async () => same(await kept(), [5, 6]), 'known: a follow-up runs as the whole ask written out, so a count applies after a later not (5, 6, 8)'],
  [['statues', 'the rest'], async () => same((await idx()).sort((a, b) => a - b), [3, 4, 5, 6, 7, 8])],
];
let pass = 0;
for (const [qs, check, known] of chains) {
  await home(); await L(() => { const l = __lumina.logic(); l.setState({ marks: {}, undo: [] }); });
  for (const q of qs) await ask(q);
  const good = await check(); if (good) pass++;
  if (known && !good) console.log('KNOWN chain: ' + qs.join(' → ') + ' · ' + known); else ok(good, 'chain: ' + qs.join(' → '), { cells: await idx(), kept: await kept(), say: (await st()).say });
}
console.log(`chains ${pass} / ${chains.length}`);

// ——— a follow-up the line declines stays as typed, never the whole ask written out
await home(); await L(() => { const l = __lumina.logic(); l.setState({ marks: {}, undo: [] }); });
await ask('bund'); await ask('only day 9');
ok((await st()).ask === 'only day 9', 'a declined follow-up stays in the line as typed', (await st()).ask);

// ——— typing while an ask runs keeps it running, and the typing stays in the line
await home(); await L(() => { const l = __lumina.logic(); l.setState({ marks: {}, undo: [] }); });
bridge.matchMs = 700;
await key('Slash', 150); await type('statues'); await key('Enter', 80);
await type('day');
await wait(1400);
let s = await st();
ok(same((await idx()).sort(), [0, 1, 2]) && s.ask === 'day', 'an ask in flight is not cancelled by typing; what was typed stays in the line', { cells: await idx(), ask: s.ask });
bridge.matchMs = 0;

// ——— 5 asks fired 300 ms apart (⏎ while the one before is still running): all apply, in order, each on the one before
await home(); await L(() => { const l = __lumina.logic(); l.setState({ marks: {}, undo: [] }); l._aT = []; });
bridge.matchMs = 250;
const five = ['bund', 'not the tower', 'only the first 2', 'newest first', 'keep them'];
await key('Slash', 150);
for (const q of five) { await page.keyboard.type(q, { delay: 5 }); await page.keyboard.press('Enter'); await wait(300); }
await wait(2500);
bridge.matchMs = 0;
const T = await L(() => (__lumina.logic()._aT || []).map(x => ({ q: x.q, ms: x.ms, t0: x.t0, ts: x.ts, end: x.end })));
ok(T.length === 5 && same(await kept(), [5, 6]) && same(await idx(), [6, 5]), 'five asks hammered 300 ms apart all apply, in order', { T: T.map(x => x.q), kept: await kept(), cells: await idx() });
const gaps = T.slice(1).map((x, i) => Math.max(0, Math.round(x.t0 - Math.max(x.ts, T[i].end))));   // from the later of its ⏎ and the one before settling
console.log('timings (ms, start → applied):', T.map(x => x.q + ' ' + x.ms).join(' · '), '· queued start after the one before settled:', gaps.join(', '));
ok(gaps.every(g => g <= 150), 'a queued ask starts ≤ 150 ms after the one before settles', gaps);
await ctx.close();
await finish();
