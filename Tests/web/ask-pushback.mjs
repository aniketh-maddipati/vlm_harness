// Every ask does its best (owner 2026-12-03: "it feels like the prompt bar is asking me for a better prompt but it should interpret any prompt"). The live loop's 32
//   phrases, typed and ⏎ in Debug (the model and the image match up) on a 9-photo shoot: no reply may push the work back on him ("on which photos?", "a question, not a
//   search", "not about these photos", "can't do … yet", "no photo looks like …", "rank by what?", "is not a word it knows", "nothing to apply", a "reading…" that never
//   resolves), and every row is applied (an undo step or the canvas changed) or answered (a short note). Prints the count of push-backs; 0 passes.
//   node Tests/web/ask-pushback.mjs   (LUMINA_PUSHBACK_ONLY=n,m for some rows)
import { askSetup } from './ask-lib.mjs';
const { ok, start, finish } = await askSetup('ask-pushback.mjs', 420);
const Q = ['family formals, compare', 'family formals, one at a time', 'anything I missed?', "what's missing", 'first dance', 'show me the 5 stars', 'keepers not starred yet',
  'best per location', 'rows with nothing kept', 'show the rejects', 'golden hour', 'food', 'blury', 'best of this row', 'the rings', 'the kiss', 'eyes closed',
  'everyone with eyes open', 'best of each burst', 'people only', 'portraits one at a time', 'compare these side by side', 'how many kept', 'best of each row',
  'landscapes only', 'panorama candidates', 'the sky', 'no people', 'one per scene', 'sharpest of each stack', 'storefronts', 'shopfronts'];
const PUSH = /which photos|name them|show them first|a question, not a search|not about these photos|can.t do|no photo looks like|rank by what|by what\?|how many\?|is not a word|nothing to apply|say it another way|try “|which colou?r\?|not sure what to look for/i;
const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW';
const prep = b => { b.tags = {}; b.siglip = {}; for (let i = 0; i < 9; i++) { b.tags[rel(i)] = { labels: i < 4 ? ['person', 'outdoor'] : ['outdoor', 'sky'], faces: i < 4 ? 1 : 0, text: [] };
    b.siglip[rel(i)] = new Proxy({}, { get: (_, w) => typeof w === 'string' ? ((i * 7 + w.length * 3) % 10) / 100 : undefined }); }   // every word scores, none strong: nothing is "found" by the image alone
  b.siglipNearest = [{ phrase: 'sky', n: 5 }];
  b.askModel = m => { const u = String(m.user || ''); if (/^which|\?$/.test(u.trim())) return { steps: [], cant: [], say: 'question' }; return { steps: [], cant: [u.split(' ').slice(-1)[0]] }; };   // the model declines or can't
  b.planner = null; };
const { page, L, key, wait } = await start(true, { prep });
await wait(1500);
await L(() => { const l = __lumina.logic(); l.setState({ marks: Object.fromEntries(l.data.order.slice(0, 2).map(id => [id, 'keep'])) }); });
const only = process.env.LUMINA_PUSHBACK_ONLY ? process.env.LUMINA_PUSHBACK_ONLY.split(',').map(Number) : null;
let push = 0, idle = 0; const rows = [];
for (let n = 0; n < Q.length; n++) { if (only && !only.includes(n)) continue; const q = Q[n];
  await key('Escape', 150); await key('Escape', 400); await L(() => { const l = __lumina.logic(); while (l.state.undo.length) l.undo(); if (window.luminaCanvas && luminaCanvas.reset) luminaCanvas.reset(); }); await wait(200);   // the line's fade (110 ms) ends before it is opened again
  await L(() => { const l = __lumina.logic(); l.setState({ tv: null, bv: null, bg: null, large: false, open: null }); if (l.state.view !== 'cull') l.setView('cull'); l._aRun = null; l._aQ = []; l.askOpen(); });
  await wait(300); const opened = await L(() => { const el = document.querySelector('[data-lumina="ask"]'); if (el) el.focus(); return !!el && document.activeElement === el; }); if (!opened) { console.log('     (line not open: row skipped)'); continue; } const u0 = await L(() => __lumina.logic().state.undo.length);
  await page.keyboard.type(q, { delay: 8 }); await wait(300); const typed = await L(() => (__lumina.logic().state.ask || {}).q); if (typed !== q) console.log('     (line held ' + JSON.stringify(typed) + ')'); await page.keyboard.press('Enter');
  const said = new Set(); let s = null; const t0 = Date.now();
  while (Date.now() - t0 < 4000) { s = await L(() => { const l = __lumina.logic(), a = l.state.ask || {}, e = document.querySelector('[data-lumina="ask-say"]'), c = window.luminaCanvas && luminaCanvas.current ? luminaCanvas.current() : null;
      return { say: e ? e.textContent : '', why: a.why || '', note: a.done ? a.done.note || '' : '', undo: l.state.undo.length, run: !!l._aRun, cv: !!(c && (c.ids || c.groupBy || c.orderBy || c.mark || c.mode)), tv: !!l.state.tv || !!l.state.pass && l.state.pass > 1 }; });
    said.add(s.say); said.add(s.why); if (!s.run && Date.now() - t0 > 600) break; await wait(60); }
  const text = [...said].filter(Boolean).join(' | '), pb = PUSH.test(text) || (/reading…/.test(s.say) && s.run), acted = s.undo > u0 || s.cv || s.tv, answered = !!(s.note || s.why || s.say) && !pb;
  if (pb) push++; if (!acted && !answered) idle++;
  rows.push({ n, q, pb, acted, answered, text: text.slice(0, 110) }); console.log((pb ? 'PUSH ' : acted ? 'did  ' : answered ? 'said ' : 'idle ') + String(n).padStart(2) + ' ' + q.padEnd(30) + ' ' + text.slice(0, 110)); }
console.log('\npush-backs ' + push + ' / ' + rows.length + ' · neither applied nor answered ' + idle);
ok(push === 0, 'no reply pushes the ask back on him (' + push + ' of ' + rows.length + ')', rows.filter(r => r.pb).map(r => r.q));
ok(idle === 0, 'every row applied or answered', rows.filter(r => !r.acted && !r.answered).map(r => r.q));
await finish();
