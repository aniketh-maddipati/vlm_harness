// Every ask logged in Debug ("log everything i ask", owner 2026-12-03): one ⏎ → one line (SetsAskLog; here the Node bridge's
// askLogs) with its id, the keystrokes that made it (counts only), the paths that answered, ms per stage, how the result showed,
// and the outcome the owner's next moves give it: acted (a keep or reject inside the result, or Edit opened), refined (a
// follow-up stacked on it), undone (⌘Z / esc within 10 s), retyped (a new ask sharing half its words), ignored; wrong by ⇧⌘/
// with a note of what was meant. Labels: acted / refined good, undone / retyped / wrong bad. Release keeps its shorter record.
// The stream ("a stream so that we can train faster", 2026-12-03): the ⏎ itself goes out at once (askEvents: the unified log
// only), an acted ask settles as soon as the undo window has passed, a worked ask answers the same words again from the
// learned store (no planner), and a ⇧⌘/ note runs in place of the words it labels the next time (lumina.askMeant).
//   node Tests/web/ask-log-all.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-log-all.mjs', 240);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-asklog-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const times = ['2026:09:01 10:00:00', '2026:09:01 10:05:00', '2026:09:01 19:10:00', '2026:09:02 09:00:00', '2026:09:02 20:30:00'];
(await makeJpegs(browser, times.length)).forEach((j, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: times[i], jpeg: j })));

const WAIT = 2500, UNDO = 700;
const setup = async (bridge, config) => {
  const o = await open(browser, bridge, { ask: true, config: Object.assign({ askLogWaitMs: WAIT, askLogUndoMs: UNDO, signals: false }, config || {}) });
  bridge.pending = dir; await o.page.evaluate(() => __lumina.openFolder());
  await o.page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length === 5 && !l.state.realLoad; }, null, { timeout: 60000 });
  await o.page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); });
  await o.page.waitForTimeout(400); return o;
};
const bridge = new Bridge();
const { page, errors } = await setup(bridge);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 200) => { await page.keyboard.press(k); await wait(ms); };
const type = async t => { await page.keyboard.type(t, { delay: 15 }); await wait(200); };
const logs = () => bridge.askLogs || [];
const home = async () => { await L(() => { const l = __lumina.logic(); l.setState({ ask: null, askNote: null }); try { window.luminaCanvas.reset(); } catch (_) {} }); await wait(250); };
const ask = async (q, after = 500) => { await key('Slash', 300); await type(q); await key('Enter', after); };
const settle = () => wait(WAIT + 400);
const clearLine = async () => { await L(() => { const l = __lumina.logic(); l.setState({ ask: Object.assign({}, l.state.ask, { q: '' }) }); }); await wait(150); };

// 1. one ask → one line, with its outcome
let n0 = logs().length;
await key('Slash', 300); await type('day 11'); await key('Backspace', 80); await key('Enter', 400);
await settle(); let new1 = logs().slice(n0), r = new1[0] || {};
ok(new1.length === 1, 'one ask, one line', new1);
ok(r.q === 'day 1' && /^[a-z0-9]{4,16}$/.test(r.id || '') && r.outcome === 'ignored' && r.label === 'none' && r.applied === true, 'the line: the exact text, its id, ignored (nothing done inside the result), label none', r);
ok(r.keys && r.keys.typed === 6 && r.keys.deleted === 1 && r.keys.ms > 0, 'the keystrokes that made it: 6 typed, 1 deleted, ms', r.keys);
ok(Array.isArray(r.path) && r.path[0] === 'grammar' && r.stages && typeof r.stages.type === 'number' && typeof r.stages.apply === 'number' && r.n === 3, 'paths (grammar), ms per stage (type, apply), the result count (3)', r);
ok(['split', 'highlight', 'temp'].includes(r.shown), 'how the result showed', r.shown);
ok(typeof r.card === 'string' && /rows:|photos|STATE|\d/.test(r.card), 'the planner card the ask saw (for training rows)', r.card);
ok(!JSON.stringify(r).includes('DSC0') && !JSON.stringify(r).includes(tmp), 'no file names, no paths (the card included)', r);
await home();

// 2. acted: a keep inside the result
n0 = logs().length; await ask('day 2');
await wait(UNDO + 200); await L(() => { const l = __lumina.logic(), ids = window.luminaCanvas.current().ids; l.setState({ marks: Object.assign({}, l.state.marks, { [ids[0]]: 'keep' }) }); });
await settle(); r = logs().slice(n0).find(x => x.q === 'day 2') || {};
ok(r.outcome === 'acted' && r.label === 'good', 'a keep inside the result: acted, good', r);
await L(() => { const l = __lumina.logic(); l.setState({ marks: {} }); }); await home();

// 3. undone: ⌘Z within 10 s (here UNDO ms)
n0 = logs().length; await ask('day 1', 300); await page.keyboard.press('Meta+z'); await wait(300); await settle();
r = logs().slice(n0).find(x => x.q === 'day 1') || {};
ok(r.outcome === 'undone' && r.label === 'bad', '⌘Z within 10 s: undone, bad', r);
// esc after the undo window ends nothing: the ask is still watched to the end
n0 = logs().length; await ask('day 1', UNDO + 300); await key('Escape', 100); await settle();
r = logs().slice(n0).find(x => x.q === 'day 1') || {};
ok(r.outcome === 'ignored', 'esc after the undo window: not undone (ignored at the end)', r);
await home();

// 4. refined: a follow-up stacked on it
n0 = logs().length; await ask('day 1', 600); await clearLine();
await type('and morning'); await key('Enter', 500); await settle();
r = logs().slice(n0).find(x => x.q === 'day 1') || {};
ok(r.outcome === 'refined' && r.label === 'good' && r.next === 'and morning', 'a follow-up after it: refined, good', logs().slice(n0));
await home();

// 5. retyped: a new ask sharing half its words
n0 = logs().length; await ask('evening frames', 500); await clearLine();
await type('the evening ones'); await key('Enter', 400); await settle();
r = logs().slice(n0).find(x => x.q === 'evening frames') || {};
ok(r.outcome === 'retyped' && r.label === 'bad' && r.next === 'the evening ones', 'a new ask sharing half the words: retyped, bad', logs().slice(n0));
await home();

// 6. wrong: ⇧⌘/ while the ask is open, with a note
n0 = logs().length; await ask('day 2', 300);
await page.keyboard.press('Meta+Shift+Slash'); await wait(300);
const box = await L(() => { const b = document.querySelector('[data-lumina="ask-note-box"]'), i = document.querySelector('[data-lumina="ask-note"]'); return { box: !!b, text: b ? b.textContent : '', focus: document.activeElement === i }; });
ok(box.box && /day 2/.test(box.text) && box.focus, '⇧⌘/ opens the note box on the last ask, focused', box);
await type('the second morning only'); await key('Enter', 300);
r = logs().slice(n0).find(x => x.q === 'day 2') || {};
ok(r.outcome === 'wrong' && r.flag === 'wrong' && r.label === 'bad' && r.note === 'the second morning only' && logs().slice(n0).length === 1, 'saved: one line, wrong, with the note', logs().slice(n0));
ok(!(await L(() => !!document.querySelector('[data-lumina="ask-note-box"]'))), 'the box closes');
await home();
// after the ask has settled: a line of its own names it by id; esc saves no note
n0 = logs().length; await ask('day 1', 300); await settle(); const first = logs().slice(n0).find(x => x.q === 'day 1') || {};
await page.keyboard.press('Meta+Shift+Slash'); await wait(250); await key('Escape', 250);
const fl = logs().slice(n0).find(x => x.via === 'flag') || {};
ok(first.id && fl.id === first.id && fl.outcome === 'wrong' && fl.q === 'day 1' && !fl.note, 'after it settled: a flag line naming it by id (esc: no note)', [first, fl]);
await home();

// 7. the planner's answer and the gate are named in the path (Debug)
bridge.planner = { program: { v: 1, do: [{ op: 'keep', on: { where: { part: 'evening' } } }] } }; await L(() => window.lumina.askPlannerWarm()); await wait(100);
n0 = logs().length; await ask('after sundown please', 900); await settle();
r = logs().slice(n0).find(x => x.q === 'after sundown please') || {};
ok(Array.isArray(r.path) && r.path.includes('planner') && r.path.includes('gate'), 'the planner refused by the gate: planner and gate in the path', r);
bridge.planner = null; await home();

// 8. the stream: the ⏎ at once, then its outcome line under the same id
n0 = logs().length; let e0 = (bridge.askEvents || []).length;
await ask('day 2', 150); const ev = (bridge.askEvents || []).slice(e0);
ok(ev.length === 1 && ev[0].q === 'day 2' && ev[0].outcome === 'open' && ev[0].id && ev[0].keys && ev[0].keys.typed === 5, 'the ⏎ goes to the stream at once (outcome open, its id, keystrokes)', ev);
await settle(); r = logs().slice(n0).find(x => x.q === 'day 2') || {};
ok(r.id === (ev[0] || {}).id && r.outcome === 'ignored' && logs().slice(n0).length === 1, 'its outcome line follows under the same id; the shoot\'s log has one line', [r, logs().slice(n0)]);
await home();

// 9. acted settles once the undo window has passed, not at the end of the wait
n0 = logs().length; await ask('day 2'); const t9 = Date.now();
await wait(UNDO); await L(() => { const l = __lumina.logic(), ids = window.luminaCanvas.current().ids; l.setState({ marks: Object.assign({}, l.state.marks, { [ids[0]]: 'keep' }) }); });
await wait(700);
r = logs().slice(n0).find(x => x.q === 'day 2') || {};
ok(r.outcome === 'acted' && Date.now() - t9 < WAIT, 'acted is written as soon as it is known (before the 30 s wait ends)', [r.outcome, Date.now() - t9]);
await L(() => { const l = __lumina.logic(); l.setState({ marks: {} }); }); await home();

// 10. learned at once: the planner answered, he acted on it; the same words again answer from the learned store, no planner
const ev2 = { v: 1, do: [{ op: 'view', on: { where: { part: 'evening' } } }] };
bridge.planner = { program: ev2 }; await L(() => window.lumina.askPlannerWarm()); await wait(100);
n0 = logs().length; await ask('the gloaming frames', 900);
await L(() => { const l = __lumina.logic(), ids = window.luminaCanvas.current().ids; l.setState({ marks: Object.assign({}, l.state.marks, { [ids[0]]: 'keep' }) }); }); await wait(UNDO + 500);
r = logs().slice(n0).find(x => x.q === 'the gloaming frames') || {};
ok(r.outcome === 'acted' && r.program && r.path.includes('planner'), 'the planner\'s answer, acted on: written with its program', r);
await L(() => { const l = __lumina.logic(); l.setState({ marks: {} }); }); await home();
await wait(5000);   // askPlanGo takes one planner per ⏎ of the same words within 5 s
const pa = (bridge.plannerAsks || []).length; n0 = logs().length; await ask('the gloaming frames', 700); await settle();
r = logs().slice(n0).find(x => x.q === 'the gloaming frames') || {};
ok(r.applied && r.n === 2 && r.level === 'example' && (bridge.plannerAsks || []).length === pa, 'the same words again: answered from the learned store (2 photos), the planner not asked', [r, (bridge.plannerAsks || []).length - pa]);
bridge.planner = null; await L(() => window.lumina.askPlannerWarm()); await home();

// 11. a label runs at once: "day 1" marked wrong, he meant "day 2"; "Day 1 please" then runs "day 2"; "day 11" is another ask
n0 = logs().length; await ask('day 1', 300); await page.keyboard.press('Meta+Shift+Slash'); await wait(300); await type('day 2'); await key('Enter', 300);
ok(await L(() => window.lumina.askMeant('day 1')) === 'day 2' && await L(() => window.lumina.askMeant('day 11')) === null && await L(() => window.lumina.askMeant('day 3')) === null, 'the note is a label at once: the same words mean "day 2", other numbers don\'t', null);
await home(); n0 = logs().length; await ask('Day 1 please', 600);
const line = await L(() => (__lumina.logic().state.ask || {}).q || null); await settle();
r = logs().slice(n0).find(x => x.q === 'Day 1 please') || {};
ok(r.applied && r.n === 2 && r.meant === 'day 2' && r.path.includes('label') && logs().slice(n0).length === 1, 'nearly the same words run what he meant (2 photos), logged as his words with meant and path label', [r, line, logs().slice(n0)]);
await home();

ok(!errors.length, 'no page errors', errors.slice(0, 3));

// 12. labels from before come back when the page opens (askLabels over the learned store)
{ const b3 = new Bridge(); b3.labels = [{ q: 'evening frames', flag: 'wrong', note: 'day 1' }]; const o3 = await setup(b3);
  ok(await o3.page.evaluate(() => window.lumina.askMeant('the evening frames')) === 'day 1', 'a label saved before is there when the page opens', null);
  await o3.page.close(); }

// 8. Release (no loopback): the shorter record as before, no flag
const rb = new Bridge(); rb.release = true; const o2 = await setup(rb, { loopback: false });
await o2.page.keyboard.press('Slash'); await o2.page.waitForTimeout(300); await o2.page.keyboard.type('day 1', { delay: 15 }); await o2.page.keyboard.press('Enter');
await o2.page.waitForTimeout(WAIT + 500); const rr = (rb.askLogs || [])[0] || {};
ok(rr.outcome === 'kept' && rr.label === 'kept' && !rr.id && !rr.keys && !rr.path, 'Release: kept after its wait, no id, keys or paths', rr);
ok(!(await o2.page.evaluate(() => 'askFlag' in window.lumina)), 'Release: no askFlag');

await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? fails.length + ' FAIL' : 'all ok'); process.exit(fails.length ? 1 : 0);
