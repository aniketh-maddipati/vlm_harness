// Wide search on the ask line (Debug builds): a phrase the line can't read is also read as a plan (lumina.askModel
//   with plan: true); what the photos show comes back in quotes at the front ("“the Bund at night” night") and the
//   image match (lumina.match, SigLIP 2 on the Mac; a stub here) keeps the photos that look like it before the rest of
//   the line runs on them. Nothing found: every photo, the closest first; a question is answered with the best reading; "wider" / "fewer"
//   step how loose the match is; without lumina.match the line reads as before.
//   node Tests/web/ask-plan.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-plan.mjs', 180);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askp-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const times = ['2026:09:01 10:00:00', '2026:09:01 10:05:00', '2026:09:01 21:10:00', '2026:09:01 21:20:00', '2026:09:01 21:30:00'];
(await makeJpegs(browser, times.length)).forEach((j, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: times[i], jpeg: j })));

const bridge = new Bridge(), { page, errors } = await open(browser, bridge, { ask: true });
bridge.tags = { 'Shoot/DSC01002.ARW': { labels: ['automobile'], faces: 0, text: [] }, 'Shoot/DSC01003.ARW': { labels: ['automobile'], faces: 0, text: [] }, 'Shoot/DSC01004.ARW': { labels: ['cityscape'], faces: 0, text: [] }, 'Shoot/DSC01005.ARW': { labels: ['cityscape'], faces: 0, text: [] } };
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length === 5 && !l.state.realLoad; }, null, { timeout: 60000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); });
await page.waitForFunction(() => __lumina.logic().askItems().some(it => (it.tags || []).includes('cityscape')), null, { timeout: 30000 }); await page.waitForTimeout(300);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 200) => { await page.keyboard.press(k); await wait(ms); };
const type = async t => { await page.keyboard.type(t, { delay: 10 }); await wait(250); };
const st = () => L(() => { const l = __lumina.logic(), s = l.state, v = s.askView ? Object.keys(s.askView) : null, c = window.luminaCanvas && window.luminaCanvas.current && window.luminaCanvas.current();
  const ids = v && v.length ? v : c && c.ids ? c.ids : [];
  return { q: s.ask ? s.ask.q : null, mq: s.ask ? s.ask.mq || null : null, why: s.ask ? s.ask.why || '' : '', note: s.ask && s.ask.done ? s.ask.done.note || '' : '', typed: s.ask && s.ask.done ? s.ask.done.typed || '' : '', undo: s.undo.length, kept: l.kept().length, files: ids.map(id => String(l.data.byId[id].path).split('/').pop()).sort() }; });
const reset = async () => { await key('Escape'); await key('Escape'); await key('Escape', 300); };

// the stub model: the plan reading, the place question, and the rewrite
let plan = null;
bridge.askModel = m => m.plan ? plan : /place named places/.test(m.system) ? { steps: [], cant: [m.user] } : { steps: ['night'], cant: ['the Bund'] };
// the stub matcher: two photos look like the Bund
await L(() => { window.__matched = []; window.__found = true;
  window.lumina.match = o => { window.__matched.push(o); return Promise.resolve({ scores: { 'Shoot/DSC01004.ARW': 0.6, 'Shoot/DSC01005.ARW': 0.4, 'Shoot/DSC01002.ARW': 0.001 }, cut: 0.06, best: 0.6, found: window.__found, sure: [], kept: 2, ...(window.__found ? {} : { nearest: [{ phrase: 'clock tower', n: 3 }, { phrase: 'river', n: 2 }] }) }); };
  window.lumina.matchIndex = () => Promise.resolve({ indexed: 5, total: 5, running: false, model: 'stub' }); });
const matched = () => L(() => window.__matched);

plan = { request: 'do', plan: [{ content: 'the Bund', without: '', chips: [{ slot: 'part', value: 'night' }] }], cant: [] };
await key('Slash', 300); const u0 = (await st()).undo;
await type('the Bund at night'); await key('Enter', 900); let s = await st();
// owner 2026-12-03: a phrase the line can't read goes straight to the image match, no plan read first, nothing said, ⏎ shows them
ok(!(bridge.asked || []).some(m => m.plan), 'a noun phrase is not read as a plan first: it goes straight to the image match', (bridge.asked || []).map(m => m.user));
let mt = await matched();
ok(mt.length === 1 && /^Bund( at night)?$/.test(mt[0].content) && mt[0].look === 'index' && mt[0].rel === 0.1, 'its content goes to the image match as written, a name looked up in the index, the broad cut', mt);
ok(s.undo === u0 + 1 && s.files.length === 2 && s.files.every(f => f === 'DSC01004.ARW' || f === 'DSC01005.ARW'), '⏎ shows the matched photos at once, one undo step', s);
ok((await matched()).length === 1, 'the match is asked once per phrase', await matched());

// wider: the same phrase, matched looser
await key('Slash', 300); await reset(); await key('Slash', 300); await type('wider'); await key('Enter', 900); s = await st();
mt = await matched();
ok(mt.length === 2 && mt[1].rel === 0.05, '"wider" matches the last phrase again, looser', mt.map(x => x.rel));
await reset();

// nothing here looks like it: every photo, the closest first (owner 2026-12-03: never an empty result, never a push-back)
await L(() => { window.__found = false; });
plan = { request: 'do', plan: [{ content: 'the Pearl Tower', without: '', chips: [] }], cant: [] };
bridge.askModel = m => m.plan ? plan : /place named places/.test(m.system) ? { steps: [], cant: [m.user] } : { steps: [], cant: ['the Pearl Tower'] };
await key('Slash', 300); await type('the Pearl Tower lit up'); await key('Enter', 900); s = await st();
ok(!/^none/.test(s.why) && /closest to [^·]*Pearl Tower[^·]* first/.test(s.note) && s.typed === 'the Pearl Tower lit up' && !s.mq, 'found false: every photo, the closest to the Pearl Tower first; the line keeps his words, no ⇥ offer', s);
const u1 = (await st()).undo; await key('Tab', 300); s = await st();
ok(s.undo === u1, 'tab takes nothing', s);
await reset();

// a bare tag word: it stays in the line as typed (what it keeps is ask-match.mjs's)
await L(() => { window.__found = true; });
await key('Slash', 300); await type('only automobile'); await wait(600);
let ac = await L(() => { const c = __lumina.logic().askCalc(); return { line: (c.paint || []).map(x => x.s).join(''), crumbs: c.crumbs.map(x => x.t) }; });
ok(ac.line.replace(/\s+/g, ' ').trim() === 'only automobile' && ac.crumbs.some(t => /automobile/.test(t)), 'a bare tag word stays in the line as typed', ac);
await reset();

// a question: never declined (owner 2026-12-03): the line's best reading runs
plan = { request: 'question', plan: [], cant: ['a question'] };
bridge.askModel = m => m.plan ? plan : { steps: [], cant: [] };
await key('Slash', 300); await type('why are these blurry Bund ones'); await key('Enter', 900); s = await st();
ok(!s.mq && !/a question, not a search|rephrase/.test(s.why) && (s.note || s.why), 'a question is not declined: the best reading runs and says what it did', s);
await reset();
// a question built on a word the line knows: the model is asked, nothing declined
let s0 = await st(); const nq = (bridge.asked || []).filter(m => m.plan).length;
await key('Slash', 300); await type('which of these have cityscape'); await key('Enter', 900); s = await st();
ok((bridge.asked || []).filter(m => m.plan).length === nq + 1 && !s.mq && !/a question, not a search/.test(s.why), 'a question with a known word goes to the model and is not declined', { s, s0 });
await reset();

// no matcher: the line as before (the plan is not asked)
await L(() => { delete window.lumina.match; delete window.lumina.matchIndex; });
const n0 = (bridge.asked || []).filter(m => m.plan).length;
bridge.askModel = m => m.plan ? plan : /place named places/.test(m.system) ? { steps: [], cant: [m.user] } : { steps: ['night'], cant: ['the Bund'] };
await key('Slash', 300); await type('the Bund after dark'); await key('Enter', 900); s = await st();
ok((bridge.asked || []).filter(m => m.plan).length === n0 && !s.mq && s.typed === 'the Bund after dark' && s.undo > 0, 'without lumina.match no plan is asked; the rewrite runs silently, the line keeps his words', s);
await reset();

ok(!errors.length, 'no page errors', errors);
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? '\n' + fails.length + ' failed' : '\nall ok'); process.exit(fails.length ? 1 : 0);
