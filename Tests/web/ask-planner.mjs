// The ask planner in Debug builds (lumina.askPlanner: a fine-tuned local model through SetsAskPlannerLM on the Mac's loopback;
//   here a stub in the Node bridge). After ⏎ only: the line's own reading answers first and alone when it covers the whole ask
//   (the planner then runs as a shadow: logged beside it, never acted on); otherwise the line's answer shows at once with a
//   "refining…" chip and the planner's plan, gated (a change the ask doesn't name is dropped or refused), replaces it as one ⌘Z.
//   A kept ask comes back as a learned example (lumina.askExamples, src shoot) and answers the same ask without the planner.
//   The ask log labels each ask: kept, bad (⌘Z within the wait), rephrase (the kept plan on the first wording).
//   node Tests/web/ask-planner.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-planner.mjs', 240);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askp-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const times = ['2026:09:01 10:00:00', '2026:09:01 10:05:00', '2026:09:01 19:10:00', '2026:09:02 09:00:00', '2026:09:02 20:30:00'];
(await makeJpegs(browser, times.length)).forEach((j, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: times[i], jpeg: j })));

const WAIT = 1500;
const bridge = new Bridge();
bridge.planner = { program: { v: 1, do: [{ op: 'view', on: '@all' }] } };   // on: the warm finds it
const { page, errors } = await open(browser, bridge, { ask: true, config: { askLogWaitMs: WAIT, signals: false } });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length === 5 && !l.state.realLoad; }, null, { timeout: 60000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); });
await page.waitForTimeout(400);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 200) => { await page.keyboard.press(k); await wait(ms); };
const type = async t => { await page.keyboard.type(t, { delay: 10 }); await wait(200); };
const st = () => L(() => { const l = __lumina.logic(), s = l.state, C = window.luminaCanvas, cur = C && C.current ? C.current() : null;
  return { q: s.ask ? s.ask.q : null, why: s.ask ? s.ask.why || '' : '', undo: s.undo.length, kept: l.kept().length, shown: cur && cur.ids ? cur.ids.length : null,
    chip: !!document.querySelector('[data-lumina="ask-refining"]'), toast: s.toast || '' }; });
const home = async () => { await key('Escape'); await key('Escape'); await key('Escape', 300); await L(() => { try { window.luminaCanvas.reset(); } catch (_) {} }); await wait(200); };
const settle = () => wait(WAIT + 400);
const logs = () => bridge.askLogs || [];

ok(await L(() => ['askPlanner', 'askProgram', 'askPlannerOn', 'askPlannerWarm', 'askPlannerRan'].every(k => typeof window.lumina[k] === 'function')), 'plumbing offers the planner hooks (Debug)');
ok((bridge.plannerWarm || 0) >= 1 && await L(() => window.lumina.askPlannerOn()), 'the shoot opening readies the planner (askPlanWarm), and it is on', bridge.plannerWarm);

// 0. the first ask of the shoot (nothing to undo before it): the line reads part of it and applies that; the planner's plan replaces it
// "best per location" the line reads itself now (per location = per row, the pro phrases): an ask with a word it can't read
bridge.planner = { program: { v: 1, do: [{ op: 'view', on: { best: 'score', n: 1, per: 'loc' } }] } }; bridge.plannerMs = 600;
await key('Slash', 300); await type('best per outfit'); await key('Enter', 120); let s = await st();
ok(s.undo === 1 && s.chip, 'the line\'s partial answer applies at once (one undo step), with the chip', s);
await wait(900); s = await st();
ok(s.undo === 1 && s.shown === 1 && !s.chip, 'the planner\'s plan replaces it in that same one step (1 photo)', s);
await L(() => __lumina.logic().undo()); await wait(200); await home(); await settle(); bridge.plannerMs = 0;

// 1. a whole ask: the line answers alone; the planner runs as a shadow, its answer logged, nothing replaced
let n0 = (bridge.plannerAsks || []).length, s0 = await st();
bridge.planner = { program: { v: 1, do: [{ op: 'view', on: { where: { part: 'evening' } } }] } };   // disagrees on purpose
await key('Slash', 300); await type('day 1'); await key('Enter', 900); s = await st();
const pa = (bridge.plannerAsks || [])[n0] || {};
ok((bridge.plannerAsks || []).length === n0 + 1 && /^Lumina ask planner\./.test(pa.system) && /\nASK: day 1$/.test(pa.user) && /^STATE\nSCREEN\n/.test(pa.user) && !/DSC0|Shoot\//.test(pa.user), 'a whole ask asks the planner once in the background, with its trained prompt and no file names', pa);
ok(s.shown === 3 && s.undo === s0.undo + 1 && !s.chip, 'the line\'s own answer stands (day 1: 3 photos, one undo step), no chip', s);
await settle(); let rec = logs().filter(r => r.q === 'day 1').pop();
ok(rec && rec.shadow && rec.shadow.ok === true && rec.shadow.agree === false && rec.shadow.n === 2 && rec.outcome === 'ignored' && rec.label === 'none', 'the log has the shadow answer (2 photos, disagrees); nothing done in the result: ignored', rec);
await home();

// 2. an ask the line can't read: its answer at once, the chip while the planner works, then the planner's plan, one ⌘Z
bridge.planner = { program: { v: 1, do: [{ op: 'view', on: { where: { part: 'evening' } } }] } }; bridge.plannerMs = 900;
s0 = await st(); await key('Slash', 300); await type('the after dark frames'); await key('Enter', 250); s = await st();
ok(s.chip && s.shown == null, 'while the planner works: the "refining…" chip, the line\'s own answer (nothing found)', s);
await wait(1300); s = await st();
ok(!s.chip && s.shown === 2 && s.undo === s0.undo + 1, 'the planner\'s plan replaces it: the 2 evening photos, one undo step', s);
await key('Escape', 300); await L(() => __lumina.logic().undo()); await wait(300); s = await st();
ok(s.undo === s0.undo && s.shown == null, 'one ⌘Z takes the whole ask back', s);
await home(); await settle();
// 2b. the chip goes when its ask does (live loop on 113e12dd: "refining…" under the emptied line after a ⏎ keep): a decision
// made by key after the line's answer, or another ask typed; the planner's late plan doesn't replace a step the owner made since
bridge.plannerMs = 1500; await wait(5200);
await key('Slash', 300); await type('the after dark frames'); await key('Enter', 250); s = await st();
ok(s.chip, 'the chip while the planner works', s);
await L(() => { const l = __lumina.logic(); l.setState({ ask: Object.assign({}, l.state.ask || {}, { q: 'day 2' }) }); }); await wait(150); s = await st();
ok(!s.chip, 'another ask typed: the chip is gone', s);
await wait(1700); await key('Escape', 200); await key('Escape', 200); await home(); await settle();
s0 = await st(); await wait(5200);
await key('Slash', 300); await type('the dusky frames'); await key('Enter', 250);
await L(() => { const l = __lumina.logic(), id = l.data.order[0]; l.apply({ marks: Object.assign({}, l.state.marks, { [id]: 'keep' }) }, 'keep', false); }); await wait(150); s = await st();
ok(!s.chip, 'a keep after the line\'s answer: the chip is gone', s);
await wait(1700); s = await st();
ok(!s.chip && s.undo === s0.undo + 2, 'the planner\'s late plan doesn\'t replace the keep (the line\'s answer and the keep, two steps)', s);
await L(() => { const l = __lumina.logic(); l.undo(); l.undo(); }); await wait(200); bridge.plannerMs = 900; await home(); await settle();
await settle(); rec = logs().filter(r => r.q === 'the after dark frames').pop();
ok(rec && rec.level === 'planner' && rec.program && rec.program.do[0].op === 'view', 'the log names the planner and its program', rec);
await home(); bridge.plannerMs = 0;

// 3. the gate: a keep the ask doesn't call for is dropped; a program of nothing but that is refused and the line's answer stays
s0 = await st(); bridge.planner = { program: { v: 1, do: [{ op: 'view', on: { where: { part: 'evening' } } }, { op: 'keep', on: '@last' }] } };
await key('Slash', 300); await type('after sundown please'); await key('Enter', 900); s = await st();
ok(s.shown === 2 && s.kept === s0.kept, 'an unasked keep is dropped by the gate; the view still runs', s);
rec = await L(() => window.lumina.askProgram('the after dark ones now', { v: 1, do: [{ op: 'view', on: { where: { part: 'evening' } } }, { op: 'keep', on: '@last' }] }));
ok(rec && !rec.ok && /keep not named/.test(rec.why), 'a keep the gate lets through ("now" licenses keep in training) is still refused by the meaning check', rec);
await home(); s0 = await st();
bridge.planner = { program: { v: 1, do: [{ op: 'keep', on: { where: { part: 'evening' } } }] } };
await key('Slash', 300); await type('the after dark frames now'); await key('Enter', 900); s = await st();
ok(s.kept === s0.kept && s.undo === s0.undo, 'a program that only changes what the ask didn\'t name is refused: nothing kept, nothing applied', s);
const dk = await L(() => window.lumina.askProgram('the after dark ones please', { v: 1, do: [{ op: 'view', on: { where: { part: 'evening' } } }, { op: 'keep', on: '@last' }] }));
ok(dk && dk.ok && dk.gate === 'dropped keep' && dk.steps.every(x => x.k !== 'keep'), 'a learned licence word must match exactly ("dark" is not "park"): the keep is dropped, the view runs', dk);
const g = await L(() => window.lumina.askProgram('keep the sharpest of each burst', { v: 1, do: [{ op: 'keep', on: { where: { is: 'single' } } }] }));
ok(g && !g.ok && /outside the bursts/.test(g.why), 'the meaning check: a keep outside the bursts the ask names is refused', g);
const k2 = await L(() => window.lumina.askProgram('keep the evening ones', { v: 1, do: [{ op: 'keep', on: { where: { part: 'evening' } } }] }));
ok(k2 && k2.ok && k2.steps.length === 1 && k2.steps[0].k === 'keep' && k2.steps[0].ids.length === 2, 'an asked keep passes as the page\'s own step', k2);
const nm = await L(() => window.lumina.askProgram('make them look like a Wes Anderson film', { v: 1, do: [{ op: 'look', on: '@all', key: 'wb', by: 400 }] }));
ok(nm && !nm.ok && /a look by name/.test(nm.why), 'a look by name is refused', nm);
await home();

// 4. a newer ask before the planner answered: its plan is dropped
s0 = await st(); bridge.planner = { program: { v: 1, do: [{ op: 'view', on: { where: { part: 'morning' } } }] } }; bridge.plannerMs = 1200;
await key('Slash', 300); await type('the early birds'); await key('Enter', 300); await key('Escape', 150); await key('Escape', 150);
await key('Slash', 300); await type('day 2'); await key('Enter', 400); bridge.plannerMs = 0; await wait(1500); s = await st();
ok(s.shown === 2, 'a planner answer that comes after another ask is dropped (day 2 stays: 2 photos)', s);
await home(); await settle();

// 5. instant learning: a kept ask with a program comes back as an example and answers without the planner
const prog = { v: 1, do: [{ op: 'view', on: { where: { part: 'evening' } } }] };
bridge.examples = { 'after dark please': { program: JSON.stringify(prog), d: 0.04, examples: [{ ask: 'the after dark frames', program: prog, d: 0.04, domain: 'find', src: 'shoot' }] } };
n0 = (bridge.plannerAsks || []).length; await key('Slash', 300); await type('after dark please'); await key('Enter', 600); s = await st();
ok(s.shown === 2 && (bridge.plannerAsks || []).length === n0, 'a learned example answers the ask (2 photos) and the planner isn\'t asked', [s, (bridge.plannerAsks || []).length - n0]);
await settle(); rec = logs().filter(r => r.q === 'after dark please').pop();
ok(rec && rec.level === 'example' && rec.path.includes('example') && rec.outcome === 'ignored', 'logged as answered by an example', rec);
await home(); bridge.examples = {};

// 6. labels: ⌘Z within the wait → bad; a rephrase then kept → the kept plan on the first wording
bridge.planner = null; await L(() => window.lumina.askPlannerWarm()); await wait(100);
ok(!(await L(() => window.lumina.askPlannerOn())), 'no planner loaded: off, so the line asks it nothing', null);
await key('Slash', 300); await type('day 2'); await key('Enter', 500); await page.keyboard.press('Meta+z'); await wait(300); await settle();
rec = logs().filter(r => r.q === 'day 2').pop();
ok(rec && rec.outcome === 'undone' && rec.label === 'bad', '⌘Z within 10 s: undone, labelled bad', rec);
await home();
bridge.planner = { program: prog }; await L(() => window.lumina.askPlannerWarm()); await wait(100);
await key('Slash', 300); await type('the gloaming frames'); await key('Enter', 500); s = await st();
await L(() => { const l = __lumina.logic(); l.setState({ ask: { q: '' } }); }); await type('the after dark frames'); await key('Enter', 900);
await L(() => { const l = __lumina.logic(), ids = window.luminaCanvas.current().ids; l.setState({ marks: Object.assign({}, l.state.marks, { [ids[0]]: 'keep' }) }); }); await settle();
await L(() => __lumina.logic().setState({ marks: {} }));
const first = logs().filter(r => r.q === 'the gloaming frames'), reph = first.find(r => r.via === 'rephrase');
ok(first.some(r => r.outcome === 'retyped') && reph && reph.label === 'rephrase' && reph.next === 'the after dark frames' && reph.program && reph.outcome === 'acted', 'a rephrase then acted on: the first wording gets the plan he used (via rephrase)', first);
await home();

// 6b. reading ahead (ask-latency): opening the line wakes the Mac's models (askPlanWarm {ping}, at most once in 20 s); the typing
// rest asks the planner for an ask the line doesn't read whole, and ⏎ uses that answer instead of asking again (one request)
await home();
{ await L(() => { const l = __lumina.logic(); l._apQ = null; }); const n0 = (bridge.plannerAsks || []).length;
  await key('Slash', 300); await type('the moonlit frames'); await wait(900);
  const n1 = (bridge.plannerAsks || []).length, pre = (bridge.plannerAsks || []).slice(n0).map(m => m.user);
  await key('Enter', 900); const n2 = (bridge.plannerAsks || []).length;
  ok(n1 === n0 + 1 && /ASK: the moonlit frames$/.test(pre[0] || '') && n2 === n1, 'the typing rest asks the planner once; ⏎ reuses its answer (no second request)', { n0, n1, n2, all: (bridge.plannerAsks || []).slice(n0).map(m => m.user) });
  ok((bridge.pings || 0) >= 1 && await L(() => window.lumina.askWarmNow() === false), 'the line opening wakes the models; again within 20 s it does not', bridge.pings);
  const n3 = (bridge.plannerAsks || []).length; await home(); await key('Slash', 300); await type('day 2'); await wait(900);
  ok((bridge.plannerAsks || []).length === n3, 'an ask the line reads whole is not read ahead', (bridge.plannerAsks || []).slice(n3).map(m => m.user)); }
await home();

// 7. the Release host: no planner at all
const r2 = new Bridge(); r2.release = true; const o2 = await open(browser, r2, { ask: true, config: { loopback: false } });
ok(await o2.page.evaluate(() => ['askPlanner', 'askProgram', 'askPlannerOn', 'askPlannerWarm', 'askWarmNow', 'askTyping'].every(k => !(k in window.lumina))), 'a host with no loopback (Release) has no planner hooks');

ok(!errors.length, 'no page errors', errors.slice(0, 3));
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? fails.length + ' FAIL' : 'all ok'); process.exit(fails.length ? 1 : 0);
