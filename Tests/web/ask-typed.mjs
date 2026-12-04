// The line holds only what was typed (owner 2026-12-03: "i dont like the auto complete", "i still see spell correct", "thats the thing i want my original query").
//   No ghost or inline completion while typing, ⇥ completes nothing, and after ⏎ the line still shows the words as typed, whatever read them: the grammar, the Mac's one-letter
//   spelling fix (askSpellQ), the learned store (askMeant), the model's reading (askModel), the planner. What Lumina did is the result and the short note, never a rewrite.
//   Every animation frame from the first key to 1.5 s after ⏎ is read: the text painted over the field equals the field, the field is always a start of what was typed (or empty),
//   and an empty field after ⏎ shows the typed words; the note beside it never offers a ⏎ / ⇥ step, a simpler ask or a corrected word ("get rid of press enter to simplify query"). Also: "rank by smiles" ranks every photo, most smiling first, none hidden, the note "smiling first".
//   node Tests/web/ask-typed.mjs
import { askSetup } from './ask-lib.mjs';
const { ok, start, finish } = await askSetup('ask-typed.mjs', 300);
const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW', SM = [0.05, 0.9, 0.2, 0.7, 0.01, 0.5, 0.3, 0.02, 0.8];
const prep = b => { b.tags = {}; b.siglip = {}; for (let i = 0; i < 9; i++) { b.tags[rel(i)] = { labels: ['person', 'outdoor'], faces: 1, text: [] }; b.siglip[rel(i)] = { 'a person smiling': SM[i] }; }
  b.labels = [{ q: 'the good ones', flag: 'wrong', note: 'keepers' }];   // the learned store: "the good ones" meant keepers
  b.askModel = m => /gloaming/.test(String(m.user || '')) ? { steps: ['day 1'], cant: [] } : null;   // the model reads "the gloaming frames" as day 1
  b.planner = { text: '{"do":[]}' }; };
const { page, L, key, wait } = await start(true, { prep });
await wait(1200);
await L(() => { window.__seen = []; const f = () => { const el = document.querySelector('[data-lumina="ask"]'), ov = document.querySelector('[data-lumina="ask-ghost"]'), sy = document.querySelector('[data-lumina="ask-say"]');
  if (el) window.__seen.push({ v: el.value, ov: ov ? ov.textContent : '', ph: el.placeholder, said: el.dataset.said || '', say: sy ? sy.textContent : '' }); requestAnimationFrame(f); }; requestAnimationFrame(f); });

const ask = async (q, tabAt) => {
  await key('Escape'); await key('Escape'); await key('Slash', 250); await L(() => { window.__seen = []; });
  for (let i = 0; i < q.length; i++) { if (i === tabAt) { await page.keyboard.press('Tab'); await wait(60); } await page.keyboard.type(q[i]); await wait(35); }
  await wait(400); await key('Enter', 1500);
  const seen = await L(() => window.__seen), bad = [];
  for (const f of seen) { if (f.ov !== f.v) bad.push(['painted', f]); else if (f.v && !q.startsWith(f.v)) bad.push(['field', f]); else if (!f.v && f.said === '1' && f.ph !== q) bad.push(['after ⏎', f]); else if (/⏎|⇥|simplif|did you mean|try “/i.test(f.say)) bad.push(['hint', f]); }
  ok(seen.length > 20 && !bad.length, `"${q}": only the typed words in the line, ${seen.length} frames`, bad.slice(0, 3));
  const s = await L(() => { const a = __lumina.logic().state.ask || {}; return { why: a.why || '', note: a.done ? a.done.note : '', typed: a.done ? a.done.typed : null }; });
  return s; };

{ const s = await ask('rank by smiles', 4); ok(s.typed === 'rank by smiles' && /smiling first/.test(s.note), '"rank by smiles": the note says smiling first', s);
  const ids = await L(() => { const c = window.luminaCanvas && luminaCanvas.current(); return c && c.ids; }), paths = await L(ids => ids ? ids.map(id => __lumina.logic().data.byId[id].path) : null, ids);
  const want = SM.map((v, i) => [v, rel(i)]).sort((a, b) => b[0] - a[0]).map(x => x[1]);
  ok(paths && paths.length === 9 && JSON.stringify(paths) === JSON.stringify(want), 'rank by smiles: every photo, most smiling first, none hidden', paths);
  await key('Meta+z', 300); }
await L(() => { const l = __lumina.logic(); l.setState({ marks: Object.fromEntries(l.data.order.slice(0, 2).map(id => [id, 'keep'])) }); }); await wait(200);
{ const s = await ask('keeprs'); ok(s.typed === 'keeprs' && !/keepers/.test(s.why + s.note), '"keeprs": read as keepers, never shown corrected', s); }
{ const s = await ask('the good ones'); ok(s.typed === 'the good ones', '"the good ones": the learned store runs keepers, the line keeps the words', s); }
{ const s = await ask('the gloaming frames'); ok(!/day 1|⇥/.test(s.why + s.note) && s.typed === 'the gloaming frames' && s.note, '"the gloaming frames": a best reading runs (the model\'s, or the closest to his own word first), no ⇥ offer, no rewrite in the note, his words stay', s); }
{ await key('Escape'); await key('Escape'); await key('Slash', 250); await page.keyboard.type('da', { delay: 30 }); await key('Tab', 200); await key('ArrowRight', 200);
  const v = await L(() => document.querySelector('[data-lumina="ask"]').value); ok(v === 'da', '⇥ and → complete nothing', v); }
await finish();
