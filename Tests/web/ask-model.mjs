// The ask line's model (Debug builds): a phrase the line can't read goes to lumina.askModel (SetsAskModel, a model on
//   the Mac's loopback; here a stub in the Node bridge). Its steps are checked against the grammar in plumbing and run on the
//   same ⏎, silently (owner 2026-12-03: "infer silently", no ⇥ offer, no rewrite shown, never "can't do … yet"): his words
//   stay in the line and the undo history; a keep the person didn't ask for is dropped; a phrase the line reads never asks
//   the model. What it can't read goes to the image match (closest first, never an empty result).
//   node Tests/web/ask-model.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-model.mjs', 180);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askm-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const times = ['2026:09:01 10:00:00', '2026:09:01 10:05:00', '2026:09:01 19:10:00', '2026:09:02 09:00:00', '2026:09:02 20:30:00'];
(await makeJpegs(browser, times.length)).forEach((j, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: times[i], jpeg: j })));

const bridge = new Bridge(), { ctx, page, errors } = await open(browser, bridge, { ask: true });
bridge.tags = { 'Shoot/DSC01004.ARW': { labels: ['cityscape', 'skyscraper'], faces: 0, text: [] }, 'Shoot/DSC01005.ARW': { labels: ['cityscape'], faces: 0, text: [] } };
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length === 5 && !l.state.realLoad; }, null, { timeout: 60000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); });
await page.waitForFunction(() => __lumina.logic().askItems().some(it => (it.tags || []).includes('cityscape')), null, { timeout: 30000 }); await page.waitForTimeout(300);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 200) => { await page.keyboard.press(k); await wait(ms); };
const type = async t => { await page.keyboard.type(t, { delay: 15 }); await wait(250); };
const st = () => L(() => { const l = __lumina.logic(), s = l.state, q = x => document.querySelector('[data-lumina="' + x + '"]');
  return { q: s.ask ? s.ask.q : null, mq: s.ask ? s.ask.mq || null : null, why: s.ask ? s.ask.why || '' : '', glimpse: q('ask-glimpse') ? q('ask-glimpse').textContent : '', undo: s.undo.length, kept: l.kept().length, view: l.state.askView ? Object.keys(l.state.askView).length : 0, typed: s.ask && s.ask.done ? s.ask.done.typed || null : null, note: s.ask && s.ask.done ? s.ask.done.note || '' : '', shown: (() => { const c = window.luminaCanvas, v = c && c.state ? c.state() : null; return v ? v.shown : null; })(), lab: (s.undo[s.undo.length - 1] || {}).label || null }; });
const asked = () => (bridge.asked || []).length;

ok(await L(() => typeof window.lumina.askModel === 'function'), 'plumbing offers lumina.askModel');
// a phrase the line reads: no model
await key('Slash', 300); await type('day 1'); await key('Enter', 400);
ok(asked() === 0, 'a phrase the line reads never asks the model', bridge.asked);
// the line opening wakes the Mac's model once per shoot (askWarm: 26.5 s cold vs 1.5 s warm, measured), in the shoot's own words; reopening doesn't again
{ const w = bridge.warmed || [];
  ok(w.length >= 1 && w.every(m => /^warm up the reader$/.test(m.user)) && w.some(m => /day 1 \(Tue 1 Sept?\)/.test(m.system || '')), 'opening the line wakes the model once, with the shoot\'s own words', w.map(m => m.user));
  const n = w.length; await key('Escape'); await key('Escape'); await key('Escape', 300); await key('Slash', 400);
  ok((bridge.warmed || []).length === n, 'opening it again doesn\'t wake it again', (bridge.warmed || []).length); }
await key('Escape'); await key('Escape'); await key('Escape', 300);

// a phrase it can't read: the model's steps, checked, run on the same ⏎; its unasked keep dropped, nothing pushed back
bridge.askModel = { steps: ['evening', 'sharp keep', 'blurp zz'], cant: ['the vibe', 'evening'] };
await key('Slash', 300); const u0 = (await st()).undo, k0 = (await st()).kept;
await type('the after dark frames with the vibe'); await key('Enter', 600); let s = await st();
const m = (bridge.asked || [])[0] || {};
ok(asked() === 1 && m.user === 'the after dark frames with the vibe' && /day 1 \(Tue 1 Sept?\), day 2 \(Wed 2 Sept?\)/.test(m.system) && /weekday or date/.test(m.system) && /WHO/.test(m.system), 'an unread phrase asks once, with the shoot\'s own words in the prompt', [asked(), m.user]);
ok(!s.mq && !/⇥|can’t do/.test(s.why) && s.shown === 2, 'the model\'s step (evening) runs on the same ⏎: the 2 evening photos, no ⇥ offer, nothing pushed back', s);
ok(s.kept === k0, 'the keep nobody asked for is dropped', s);
ok(s.undo === u0 + 1 && s.typed === 'the after dark frames with the vibe' && s.lab === 'ask · the after dark frames with the vibe', 'one undo step, named as typed; the line keeps his words', s);
await key('Escape'); await key('Escape'); await key('Escape', 300);

// ⏎ twice on a suggestion takes it too; no model answer → the line's own reason
bridge.askModel = null; await key('Slash', 300);
await type('the frobnicated ones'); await key('Enter', 600); s = await st();
ok(!s.mq && !/not a word it knows/.test(s.why), 'no model answered: no "not a word it knows"', s); const uf = s.undo;
await key('Escape', 200); await key('Escape', 200); await key('Escape', 300);
bridge.askModel = { steps: ['day 2'], cant: [] }; await key('Slash', 300);
await type('second outing'); await key('Enter', 600); s = await st();
ok(s.shown === 2 && !s.mq && s.typed === 'second outing' && s.undo === uf + 1, 'second outing: day 2 runs (2 photos), his words stay', s);
await key('Escape'); await key('Escape'); await key('Escape', 300);

// a change the person asked for survives the check
bridge.askModel = { steps: ['evening keep'], cant: [] }; await key('Slash', 300);
await type('keep the after dark ones'); await key('Enter', 600); s = await st();
ok(s.kept === 2 && s.typed === 'keep the after dark ones', 'a keep the person asked for stays: the 2 evening photos kept', s);
await key('Escape'); await key('Escape', 300);

// the model's reading runs as checked; nothing comes back as ⇥ or "can't do … yet" (a word it dropped is not pushed back on him)
const tryIt = async (say, ans) => { if (ans !== undefined) bridge.askModel = ans; await key('Slash', 300); await type(say); await key('Enter', 600); const r = await st(); await key('Escape'); await key('Escape'); await key('Escape', 300); return r; };
s = await tryIt('the crisp ones from the second afternoon', { steps: ['afternoon sharp'], cant: [] });
ok(!s.mq && !/⇥|can’t do/.test(s.why) && /afternoon/.test(s.why), 'the model\'s reading (afternoon sharp) runs; no ⇥, no can\'t', s.why);
s = await tryIt('crisp ones from the second afternoon', { steps: ['day 2 afternoon sharp'], cant: [] });   // another request: the same one is one answer for 60 s (amLM)
ok(!s.mq && !/⇥|can’t/.test(s.why) && /day 2/.test(s.why), 'kept as a day: day 2 afternoon sharp runs', s.why);
s = await tryIt('shots of Priya after dark', { steps: ['night'], cant: [] });
ok(!s.mq && !/⇥|can’t do/.test(s.why), 'a name the rewrite dropped: the rest runs, nothing pushed back', s.why);
s = await tryIt('stuff before half nine ish', { steps: ['before 9:30'], cant: [] });
ok(!s.mq && !/can’t|⇥/.test(s.why) && s.shown === 1 && s.typed === 'stuff before half nine ish', '"half nine" is one number, met by one time: 1 photo', s);

// an order asked for that came back as a filter becomes the order
s = await tryIt('the night ones arranged by crispness', { steps: ['night', 'sharp'], cant: [] });
ok(!s.mq && !/can’t|⇥|sharp 5|both/.test(s.why), 'an order asked for runs as "sharpest first", not a sharp filter', s);
s = await tryIt('the night ones ordered by vibes', { steps: ['night'], cant: [] });
ok(!s.mq && !/⇥|can’t do/.test(s.why), 'an order with nothing to order by: the rest runs, nothing pushed back', s.why);

// a phrase that applies with a word unread ("the ones from Saturday" = everything) asks the model once first
bridge.askModel = { steps: [], cant: ['saturday'] }; bridge.asked = [];
await key('Slash', 300); const u1 = (await st()).undo; await type('the ones from saturday'); await key('Enter', 700); s = await st();
ok(asked() === 1 && !/can’t do/.test(s.why), 'a phrase of nothing but an unread word still asks the model; nothing pushed back', s);
await key('Escape'); await key('Escape'); await key('Escape', 300);
bridge.askModel = { steps: ['evening'], cant: ['saturday'] }; bridge.asked = [];
await key('Slash', 300); const u2 = (await st()).undo; await type('the evening ones from saturday'); await key('Enter', 700); s = await st();
ok(asked() === 1 && !s.mq && !/can’t do/.test(s.why) && s.shown === 2 && s.undo === u2 + 1, 'a weekday not in the shoot: the rest (evening, 2 photos) runs, one undo step', s);
await key('Escape'); await key('Escape'); await key('Escape', 300);

// weekdays are the shoot's own days (day 1 is Tue 1 Sept, day 2 Wed 2 Sept), never the model's guess
s = await tryIt('the evening ones from wednesday', { steps: ['day 1 evening'], cant: [] });
ok(!s.mq && !/can’t/.test(s.why) && s.shown === 1 && s.typed === 'the evening ones from wednesday', 'a wrong day for a weekday is put right from the shoot\'s dates: day 2 evening, 1 photo', s);
s = await tryIt('the ones from saturday', { steps: ['day 2'], cant: [] });
ok(!s.mq && !/can’t do/.test(s.why) && s.lab !== 'ask · the ones from saturday', 'a weekday not in the shoot: the guessed day (day 2) never runs', s);
s = await tryIt('the evening ones arranged by focus', { steps: ['evening', 'by focus'], cant: [] });
ok(!s.mq && !/can’t/.test(s.why) && s.shown === 2 && /ranked/.test(s.note), '"arranged by focus" is a ranking, not rows: evening, ranked', s);

// ⏎ asks the model once per phrase; ⏎ again runs the line's own reading if it has one (a skipped word), never asks again
bridge.askModel = { steps: [], cant: ['nanjing'] }; bridge.asked = [];
await key('Slash', 300); const u3 = (await st()).undo; await type('the evening nanjing ones'); const can3 = await L(() => __lumina.logic().askCalc().can);
await key('Enter', 700); s = await st();
ok(asked() === 1 && !/can’t do/.test(s.why), 'a phrase with a word the line skips asks the model first; nothing pushed back', s);
await key('Escape'); await key('Escape'); await key('Escape', 300);

// a name the line skips beside a word it reads ("the Nanjing evening ones" = evening) asks the model first
bridge.askModel = { steps: ['evening'], cant: ['Nanjing'] }; bridge.asked = [];
await key('Slash', 300); const u4 = (await st()).undo; await type('the Nanjing evening ones'); await key('Enter', 700); s = await st();
ok(asked() >= 1 && !/can’t do/.test(s.why) && s.shown === 2 && s.undo === u4 + 1, 'a skipped name asks the model before anything runs; its reading (evening) runs', s);
await key('Escape'); await key('Escape'); await key('Escape', 300);

// a place by name: one narrow question, only the shoot's own seen words kept, put in the phrase's place, said in the note
bridge.askModel = m => /places/.test(m.system) ? { steps: ['Bund: cityscape, river, skyscraper', 'Bund: sky'], cant: [] } : { steps: [], cant: [] };
s = await tryIt('the Bund in the evening', undefined);
ok(!/⇥|can’t do/.test(s.why) && !/river|sky\b/.test(s.why + s.note), 'a place becomes the shoot\'s seen words (first answer, unknown words dropped), run silently', s);

// a thing word the model can't place (owner 2026-12-03: "food" over a bowl of fruit, "can't do food yet"): the image match, as typed, one ⏎
bridge.siglip = {}; for (let i = 0; i < 5; i++) bridge.siglip['Shoot/DSC0' + (1001 + i) + '.ARW'] = { food: i === 2 ? 0.3 : 0.001, 'make it pop': 0.001, pop: 0.001 };
bridge.askModel = { steps: [], cant: ['food'] }; await key('Escape', 200); await key('Escape', 200); await key('Escape', 300);
{ const u1 = (await st()).undo; await key('Slash', 300); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace'); await type('food'); await key('Enter', 1500); s = await st();
  const sh = await L(() => { const c = window.luminaCanvas; return c && c.state ? c.state().shown : null; }), rep = await L(() => { const a = __lumina.logic().state.ask; return a && a.done ? a.done.report : ''; });
  ok((bridge.matchAsks || []).some(x => x.content === 'food') && !/can’t do/.test(s.why) && s.undo === u1 + 1 && sh === 1, 'food: the model can\'t place it → the image match as typed, the photo shown, one undo, no "can\'t do food yet"', [s, sh, rep]);
  await L(() => __lumina.logic().undo()); await wait(300); }
// words the model leaves out of its reading, which names no photos ("family formals, one at a time" → a strip of everything, prosim 2026-12-03): they go to the image match, never dropped
for (let i = 0; i < 5; i++) bridge.siglip['Shoot/DSC0' + (1001 + i) + '.ARW']['family formals'] = i === 3 ? 0.3 : 0.001;
bridge.askModel = { steps: ['one at a time'] }; await key('Escape', 200); await key('Escape', 200); await key('Escape', 300);
{ const n0 = (bridge.matchAsks || []).length; await key('Slash', 300); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace'); await type('family formals, one at a time'); await key('Enter', 1500); s = await st();
  const asked = (bridge.matchAsks || []).slice(n0).map(x => x.content);
  const sh = await L(() => { const c = window.luminaCanvas, v = c && c.state ? c.state() : null, l = __lumina.logic(); return l.state.tv ? l.state.tv.ids.length : v ? v.shown : null; });
  ok(asked.includes('family formals') && !/can’t do/.test(s.why), 'words the model left out (family formals) go to the image match as one phrase, not dropped', [s, asked, sh]);   // the view then opens on what shows: a view's own question (canvas / views), not the line's
  await L(() => __lumina.logic().undo()); await wait(300); }
bridge.askModel = { steps: [], cant: ['make it pop'] }; await key('Escape', 200); await key('Escape', 200); await key('Escape', 300);
{ await key('Slash', 300); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace'); await type('make it pop'); await key('Enter', 900); s = await st();
  ok(!/can’t do/.test(s.why) && s.typed === 'make it pop' && s.shown === 5, 'a can\'t with words of its own: never pushed back; every photo, the closest first', s); }
// a first reading that waits on the model waking: after 2 s the line says so, then the answer replaces it
bridge.askModel = { steps: ['evening'] }; bridge.askModelMs = 3200; await L(() => { __lumina.logic()._amOk = false; }); await key('Escape', 200); await key('Escape', 200); await key('Escape', 300);
{ await key('Slash', 300); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace'); await type('the frames after supper'); await L(() => { __lumina.logic()._amOk = false; }); await key('Enter', 600); const s0 = await st();
  await wait(1900); const s1 = await st(); await wait(1500); const s2 = await st();
  ok(s0.why === 'reading…' && /reading… · the Mac’s model is waking up/.test(s1.why) && !/⇥/.test(s2.why) && s2.shown === 2 && s2.typed === 'the frames after supper', 'a slow first reading says the model is waking, then runs its answer (evening, 2 photos)', [s0.why, s1.why, s2]); }
bridge.askModelMs = 0;
// read ahead (plumbing askTyping, 2026-12-03): at the typing rest the unread phrase is asked already; ⏎ takes that answer, no second request
bridge.askModel = { steps: ['evening'], cant: [] }; await key('Escape', 200); await key('Escape', 200); await key('Escape', 300);
{ await key('Slash', 300); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace'); bridge.asked = [];
  await page.keyboard.type('which ones have the vibe?', { delay: 15 }); await wait(1200); const n1 = asked();
  await key('Enter', 900); s = await st(); const n2 = asked();
  ok(n1 >= 1 && n2 === n1 && (bridge.asked || []).every(m => m.user === 'which ones have the vibe?') && !/reading…/.test(s.why), 'the typing rest asks the model ahead (a word the line can\'t read after its rest); ⏎ takes that answer without asking again', [n1, n2, s]); }
ok(errors.length === 0, 'no page errors', errors);
await ctx.close(); fs.rmSync(tmp, { recursive: true, force: true }); await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
