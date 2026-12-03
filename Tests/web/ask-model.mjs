// The ask line's model (Debug builds): a phrase the line can't read goes to lumina.askModel (SetsAskModel, a model on
//   the Mac's loopback; here a stub in the Node bridge). Its steps are checked against the grammar in plumbing, shown as
//   ⇥ "…" with what it can't do, taken with tab, and run with ⏎ like any phrase. Never applied by itself; a keep the
//   person didn't ask for is dropped; a phrase the line reads never asks the model.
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
  return { q: s.ask ? s.ask.q : null, mq: s.ask ? s.ask.mq || null : null, why: s.ask ? s.ask.why || '' : '', glimpse: q('ask-glimpse') ? q('ask-glimpse').textContent : '', undo: s.undo.length, kept: l.kept().length, view: l.state.askView ? Object.keys(l.state.askView).length : 0 }; });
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

// a phrase it can't read: the model's steps, checked, shown as ⇥ "…"; its unasked keep dropped, its can't said
bridge.askModel = { steps: ['evening', 'sharp keep', 'blurp zz'], cant: ['the vibe', 'evening'] };
await key('Slash', 300); const u0 = (await st()).undo, k0 = (await st()).kept;
await type('the after dark frames with the vibe'); await key('Enter', 600); let s = await st();
const m = (bridge.asked || [])[0] || {};
ok(asked() === 1 && m.user === 'the after dark frames with the vibe' && /day 1 \(Tue 1 Sept?\), day 2 \(Wed 2 Sept?\)/.test(m.system) && /weekday or date/.test(m.system) && /WHO/.test(m.system), 'an unread phrase asks once, with the shoot\'s own words in the prompt', [asked(), m.user]);
ok(s.mq === 'evening' && /⇥ “evening”/.test(s.why), 'the model\'s step shown as ⇥ "…"', s);
ok(/can’t do .*the vibe/.test(s.why) && /sharp keep/.test(s.why) && /blurp zz/.test(s.why) && !/can’t do[^·]*\bevening\b,/.test(s.why), 'what it can\'t do is said: the step the grammar can\'t read, the keep nobody asked for, the can\'t it named', s.why);
ok(s.undo === u0 && s.kept === k0 && s.view === 0, 'nothing applied by the answer', s);
await key('Tab', 300); s = await st();
ok(s.q === 'evening' && !s.mq && s.undo === u0, 'tab puts it in the line, still nothing applied', s);
await key('Enter', 500); s = await st();
ok(s.undo === u0 + 1, '⏎ then runs it like any phrase: one undo step', s);
await key('Escape'); await key('Escape'); await key('Escape', 300);

// ⏎ twice on a suggestion takes it too; no model answer → the line's own reason
bridge.askModel = null; await key('Slash', 300);
await type('the frobnicated ones'); await key('Enter', 600); s = await st();
ok(!s.mq && !/not a word it knows/.test(s.why) && s.undo === u0 + 1, 'no model answered: nothing applied, no "not a word it knows"', s);
await key('Escape', 200); await key('Escape', 200); await key('Escape', 300);
bridge.askModel = { steps: ['day 2'], cant: [] }; await key('Slash', 300);
await type('second outing'); await key('Enter', 600); await key('Enter', 300); s = await st();
ok(s.q === 'day 2' && !s.mq, '⏎ on a suggestion takes it into the line', s);
await key('Escape'); await key('Escape'); await key('Escape', 300);

// a change the person asked for survives the check
bridge.askModel = { steps: ['evening keep'], cant: [] }; await key('Slash', 300);
await type('keep the after dark ones'); await key('Enter', 600); s = await st();
ok(s.mq === 'evening keep', 'a keep the person asked for stays', s);
await key('Escape'); await key('Escape', 300);

// a word that narrows the set (a number, an ordinal, a name) the model dropped is said, not lost
const tryIt = async (say, ans) => { if (ans !== undefined) bridge.askModel = ans; await key('Slash', 300); await type(say); await key('Enter', 600); const r = await st(); await key('Escape'); await key('Escape'); await key('Escape', 300); return r; };
s = await tryIt('the crisp ones from the second afternoon', { steps: ['afternoon sharp'], cant: [] });
ok(s.mq === 'afternoon sharp' && /can’t do second yet/.test(s.why), 'an ordinal the rewrite dropped ("second") is said as can\'t', s.why);
s = await tryIt('the crisp ones from the second afternoon', { steps: ['day 2 afternoon sharp'], cant: [] });
ok(s.mq === 'day 2 afternoon sharp' && !/can’t/.test(s.why), 'kept as a day, nothing said', s.why);
s = await tryIt('shots of Priya after dark', { steps: ['night'], cant: [] });
ok(s.mq === 'night' && /can’t do priya yet/i.test(s.why), 'a name the rewrite dropped is said', s.why);
s = await tryIt('stuff before half nine ish', { steps: ['before 9:30'], cant: [] });
ok(s.mq === 'before 9:30' && !/can’t/.test(s.why), '"half nine" is one number, met by one time', s.why);

// an order asked for that came back as a filter becomes the order
s = await tryIt('the night ones arranged by crispness', { steps: ['night', 'sharp'], cant: [] });
ok(s.mq === 'night, then sharpest first' && !/can’t/.test(s.why), 'an order asked for comes back as "sharpest first", not a sharp filter', s);
s = await tryIt('the night ones ordered by vibes', { steps: ['night'], cant: [] });
ok(s.mq === 'night' && /can’t do ordered by vibes/.test(s.why), 'an order with nothing to order by is said', s.why);

// a phrase that applies with a word unread ("the ones from Saturday" = everything) asks the model once first
bridge.askModel = { steps: [], cant: ['saturday'] }; bridge.asked = [];
await key('Slash', 300); const u1 = (await st()).undo; await type('the ones from saturday'); await key('Enter', 700); s = await st();
ok(asked() === 1 && /can’t do saturday yet/.test(s.why) && s.undo === u1, 'a phrase of nothing but an unread word still asks the model', s);
await key('Escape'); await key('Escape'); await key('Escape', 300);
bridge.askModel = { steps: ['evening'], cant: ['saturday'] }; bridge.asked = [];
await key('Slash', 300); const u2 = (await st()).undo; await type('the evening ones from saturday'); await key('Enter', 700); s = await st();
ok(asked() === 1 && s.mq === 'evening' && /can’t do saturday yet/.test(s.why) && s.undo === u2, 'a weekday not in the shoot: the rest suggested, the day said as can\'t, nothing applied', s);
await key('Escape'); await key('Escape'); await key('Escape', 300);

// weekdays are the shoot's own days (day 1 is Tue 1 Sept, day 2 Wed 2 Sept), never the model's guess
s = await tryIt('the evening ones from wednesday', { steps: ['day 1 evening'], cant: [] });
ok(s.mq === 'day 2 evening' && !/can’t/.test(s.why), 'a wrong day for a weekday is put right from the shoot\'s dates', s);
s = await tryIt('the ones from saturday', { steps: ['day 2'], cant: [] });
ok(!s.mq && /can’t do saturday yet/.test(s.why), 'a weekday not in the shoot: the guessed day dropped, the weekday said', s);
s = await tryIt('the evening ones arranged by focus', { steps: ['evening', 'by focus'], cant: [] });
ok(s.mq === 'evening, then rank by focus' && !/can’t/.test(s.why), '"arranged by focus" is a ranking, not rows ("sorted by focus" the line reads itself)', s);

// ⏎ asks the model once per phrase; ⏎ again runs the line's own reading if it has one (a skipped word), never asks again
bridge.askModel = { steps: [], cant: ['nanjing'] }; bridge.asked = [];
await key('Slash', 300); const u3 = (await st()).undo; await type('the evening nanjing ones'); const can3 = await L(() => __lumina.logic().askCalc().can);
await key('Enter', 700); s = await st();
ok(asked() === 1 && /can’t do nanjing yet/.test(s.why) && s.undo === u3, 'a phrase with a word the line skips asks the model first, nothing applied', s);
await key('Enter', 600); s = await st();
ok(asked() === 1 && s.undo === u3 + (can3 ? 1 : 0), '⏎ again: no second ask; the line\'s own reading runs when it has one', [asked(), can3, s.undo - u3]);
await key('Escape'); await key('Escape'); await key('Escape', 300);

// a name the line skips beside a word it reads ("the Nanjing evening ones" = evening) asks the model first
bridge.askModel = { steps: ['evening'], cant: ['Nanjing'] }; bridge.asked = [];
await key('Slash', 300); const u4 = (await st()).undo; await type('the Nanjing evening ones'); await key('Enter', 700); s = await st();
ok(asked() >= 1 && /can’t do Nanjing yet/.test(s.why) && s.undo === u4, 'a skipped name asks the model before anything runs', s);
await key('Escape'); await key('Escape'); await key('Escape', 300);

// a place by name: one narrow question, only the shoot's own seen words kept, put in the phrase's place, said in the note
bridge.askModel = m => /places/.test(m.system) ? { steps: ['Bund: cityscape, river, skyscraper', 'Bund: sky'], cant: [] } : { steps: [], cant: [] };
s = await tryIt('the Bund in the evening', undefined);
ok(/⇥ “the .*in the evening”/.test(s.why) && /read as Bund = /.test(s.why) && !/river|sky\b/.test(s.why), 'a place becomes the shoot\'s seen words (first answer, unknown words dropped), and says so', s.why);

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
  ok(/can’t do make it pop yet/.test(s.why) && s.q === 'make it pop', 'a can\'t with words of its own stays said', s); }
// a first reading that waits on the model waking: after 2 s the line says so, then the answer replaces it
bridge.askModel = { steps: ['evening'] }; bridge.askModelMs = 3200; await L(() => { __lumina.logic()._amOk = false; }); await key('Escape', 200); await key('Escape', 200); await key('Escape', 300);
{ await key('Slash', 300); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace'); await type('the frames after supper'); await key('Enter', 600); const s0 = await st();
  await wait(1900); const s1 = await st(); await wait(1500); const s2 = await st();
  ok(s0.why === 'reading…' && /reading… · the Mac’s model is waking up/.test(s1.why) && /⇥ “evening”/.test(s2.why), 'a slow first reading says the model is waking, then shows its answer', [s0.why, s1.why, s2.why]); }
bridge.askModelMs = 0;
ok(errors.length === 0, 'no page errors', errors);
await ctx.close(); fs.rmSync(tmp, { recursive: true, force: true }); await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
