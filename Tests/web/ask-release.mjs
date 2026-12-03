// The ask line in a Release app (2026-12-03 release check, build 1888): no model on the loopback (no askModel, askLocate,
//   askIndex, signals), the bundled image match and Vision's tags only. Held here:
//   - plumbing offers no lumina.askModel / locate / askIndex there (the host says loopback: false), match and tags stay;
//   - a word the line can't read goes to the image match as typed ("boats", "a red car" → “red car”), shown, one undo;
//   - a thing nothing looks like says so with its 0, nothing shown; "people" counts from Vision's tags, not "not measured";
//   - none of the Debug-only ops is ever called.
//   A Debug host (loopback absent) still sends a word it can't read to the model: ask-model.mjs, ask-match.mjs.
//   node Tests/web/ask-release.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-release.mjs', 180);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const N = 6, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askr-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const names = Array.from({ length: N }, (_, i) => 'DSC0' + (3001 + i) + '.ARW'), rel = i => 'Shoot/' + names[i];
(await makeJpegs(browser, N)).forEach((j, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:11:01 08:' + String(10 + i) + ':00', jpeg: j })));

const bridge = new Bridge(); bridge.release = true;
// Vision's tags as Release now asks for them: faces on two photos, no label for a boat or a car anywhere
bridge.tags = {}; for (let i = 0; i < N; i++) bridge.tags[rel(i)] = { labels: ['outdoor', 'sky', 'structure'], faces: i === 2 || i === 4 ? 1 : 0, text: [] };
bridge.siglip = {}; for (let i = 0; i < N; i++) bridge.siglip[rel(i)] = { boats: i < 2 ? 0.4 : 0.001, 'red car': i === 3 ? 0.3 : 0.001, giraffes: 0.0005 };
const { ctx, page, errors } = await open(browser, bridge, { ask: true, config: { loopback: false, signals: false } });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
await page.waitForTimeout(800);
const L = (f, a) => page.evaluate(f, a);

const has = await L(() => ['askModel', 'locate', 'askIndex', 'match', 'matchIndex', 'tags'].map(k => typeof window.lumina[k] === 'function'));
ok(JSON.stringify(has) === '[false,false,false,true,true,true]', 'Release: no askModel / locate / askIndex; match, matchIndex and tags are there', has);
await page.waitForFunction(() => Object.keys(__lumina.logic()._tg || {}).length > 0, null, { timeout: 15000 }).catch(() => {});
ok((bridge.tagAsks || []).length >= 1, 'Vision\'s tags are asked for in Release', bridge.tagAsks);

await L(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(400);
const shown = () => L(() => { const c = window.luminaCanvas, v = c && c.state ? c.state() : null; return v ? v.shown : null; });
const why = () => L(() => { const a = __lumina.logic().state.ask; return a ? a.why || '' : ''; });
const ask = async q => {
  await page.keyboard.press('Escape'); await L(() => { const l = __lumina.logic(); l.setState({ askView: null, askCv: 0 }); }); await page.waitForTimeout(200);
  await page.keyboard.press('Slash'); await page.waitForTimeout(200); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace');
  await page.keyboard.type(q, { delay: 10 }); await page.waitForTimeout(400); await page.keyboard.press('Enter'); await page.waitForTimeout(1000);
};

// a bare word nothing in the grammar reads: the image match, as typed
await page.waitForFunction(() => { __lumina.logic().askMReady(); return __lumina.logic()._amR && __lumina.logic()._amR.ok; }, null, { timeout: 15000 });
const qb = await L(() => __lumina.logic().askQ('boats'));
ok(qb && qb.content === 'boats' && qb.rest === '', 'askQ: "boats" is what the photos show', qb);
await ask('boats');
ok((bridge.matchAsks || []).some(x => x.content === 'boats'), 'boats: asked of the image match', (bridge.matchAsks || []).map(x => x.content));
ok(await shown() === 2, 'boats: the 2 photos that look like boats are shown', await shown());
const lab = await L(() => (__lumina.logic().state.ask || {}).done ? __lumina.logic().state.ask.done.report : null);
ok(/“boats”/.test(lab || '') && !/not a word/.test(await why()), 'the bar names “boats”, no "not a word it knows"', { lab, why: await why() });
await L(() => __lumina.logic().undo()); await page.waitForTimeout(500);
ok(await shown() === N, 'one undo: every photo again', await shown());

// two unread words next to each other are one phrase; the article stays out
const qr = await L(() => __lumina.logic().askQ('a red car'));
ok(qr && qr.content === 'red car' && qr.groups.length === 1, '"a red car" is one phrase, “red car”', qr);
await ask('a red car');
ok((bridge.matchAsks || []).some(x => x.content === 'red car') && await shown() === 1, 'a red car: 1 photo', [await shown(), (bridge.matchAsks || []).map(x => x.content)]);
const qa = await L(() => [__lumina.logic().askQ('cars and bikes'), __lumina.logic().askQ('show red cars sharpest first'), __lumina.logic().askQ('boats not the tower')]);
ok(qa[0] && JSON.stringify(qa[0].groups) === '[["cars","bikes"]]', 'cars and bikes: either one', qa[0]);
ok(qa[1] && qa[1].content === 'red cars' && /sharpest first/.test(qa[1].rest), 'the line\'s own words stay the line\'s: sharpest first runs on what the match kept', qa[1]);
ok(qa[2] && qa[2].content === 'boats' && qa[2].without === 'tower', 'not the tower: the without, not a second thing', qa[2]);

// nothing looks like it: said, with its 0; nothing shown
await ask('giraffes');
ok(/nothing here looks like “giraffes”/.test(await why()) && !(await L(() => __lumina.logic().state.askView)), 'giraffes: "nothing here looks like", nothing shown', await why());

// "people" in Release: Vision's tags, not "has not been measured"
await ask('people');
ok(!/not been measured/.test(await why()) && await shown() === 2, 'people: the 2 photos with a face, from Vision\'s tags', [await why(), await shown()]);

ok(!(bridge.refused || []).length, 'no Debug-only op was called', bridge.refused);
ok(errors.length === 0, 'no page errors', errors);
await ctx.close(); await browser.close();
console.log(fails.length ? fails.length + ' FAIL' : 'all ok'); process.exit(fails.length ? 1 : 0);
