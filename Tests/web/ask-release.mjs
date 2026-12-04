// The ask line in a Release app (2026-12-03 release check, build 1888): no model on the loopback (no askModel, askLocate,
//   askIndex, signals), the bundled image match and Vision's tags only. Held here:
//   - plumbing offers no lumina.askModel / locate / askIndex there (the host says loopback: false), match and tags stay;
//   - a word the line can't read goes to the image match as typed ("boats", "a red car" → “red car”), shown, one undo;
//   - a thing nothing looks like says so with its 0, nothing shown; "people" counts from Vision's tags, not "not measured";
//   - none of the Debug-only ops is ever called.
//   Release 1896's live misses (2026-12-03), held here on a card whose clock is off (night photos at 08:xx):
//   - the first ask while the models load waits ("loading…") and answers, no "not answering · ⏎ tries again";
//   - "a red car" is one phrase where Vision tagged a car (the scene map reads "car" as automobile, car, vehicle), not "car and red car";
//   - "night" is the line's own rule (dark photos, measured on the page), not the image match alone (0 · 46 can't tell);
//   - "highlights blown" says once, typing and on ⏎, that blown is not measured here; nothing goes to the match.
//   Owner's "storefront" (2026-12-03: 6 shop windows, the line said "nothing here looks like “storefront” · 6 can't tell"):
//   - a small can't-tell band at the top of the image ranking, no verifier to second it: "3 maybe “storefront”" typing, ⏎ shows those 3 (each tile
//     wears "maybe"), one undo, esc shows all; a band over the cap (ASK_MAYBE) or one a photo outside it outscores shows every photo, the closest first (owner 2026-12-03: never an empty result).
//   A Debug host (loopback absent) still sends a word it can't read to the model: ask-model.mjs, ask-match.mjs.
//   signals: false here is a host without SetsSignals; the Release app has them since 2026-12-03 (signals-release.mjs).
//   node Tests/web/ask-release.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, tiff, Bridge } from './lib.mjs';

deadline('ask-release.mjs', 180);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const N = 8, DK = 6, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askr-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const names = Array.from({ length: N }, (_, i) => 'DSC0' + (3001 + i) + '.ARW'), rel = i => 'Shoot/' + names[i];
// the first DK photos are night (dark on the page's measure), the rest daylight; the camera's clock says 08:xx for all of them
const p0 = await browser.newPage();
const jpegs = (await p0.evaluate(([n, dk]) => { const r = []; for (let i = 0; i < n; i++) { const c = document.createElement('canvas'); c.width = 640; c.height = 427; const x = c.getContext('2d');
  x.fillStyle = i < dk ? '#0a0a12' : '#c8c8c0'; x.fillRect(0, 0, 640, 427); for (let k = 0; k < 40; k++) { x.fillStyle = i < dk ? `hsl(${k * 29 % 360},80%,${k % 3 ? 8 : 60}%)` : `hsl(${k * 29 % 360},40%,70%)`; x.fillRect((k * 53 + i * 7) % 600, (k * 31) % 400, 8, 8); }
  r.push(c.toDataURL('image/jpeg', 0.9).split(',')[1]); } return r; }, [N, DK])).map(b => Buffer.from(b, 'base64')); await p0.close();
jpegs.forEach((j, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:11:01 08:' + String(10 + i) + ':00', jpeg: j })));

const bridge = new Bridge(); bridge.release = true;
// Vision's tags as Release now asks for them: faces on two photos, no label for a boat; a car on one (automobile, car, vehicle) and a vehicle on another
bridge.tags = {}; for (let i = 0; i < N; i++) bridge.tags[rel(i)] = { labels: ['outdoor', 'sky', 'structure', ...(i === 3 ? ['automobile', 'car', 'vehicle'] : i === 5 ? ['vehicle'] : [])], faces: i === 2 || i === 4 ? 1 : 0, text: [] };
bridge.siglip = {}; for (let i = 0; i < N; i++) bridge.siglip[rel(i)] = { boats: i < 2 ? 0.4 : 0.001, 'red car': i === 3 ? 0.3 : 0.001, car: i === 3 ? 0.3 : 0.001, giraffes: 0.0005, night: i < DK ? 0.05 : 0.001, highlights: 0.02 };
for (let i = 0; i < N; i++) Object.assign(bridge.siglip[rel(i)], { storefront: i < 3 ? 0.05 - i * 0.01 : 0.001, signs: i === 0 ? 0.05 : i === 1 ? 0.03 : 0.001 });
bridge.siglipUnsure = { night: Array.from({ length: DK }, (_, i) => rel(i)), storefront: [rel(0), rel(1), rel(2)], signs: [rel(1)] };
bridge.siglipAlso = { storefront: [], signs: [] };   // SetsBridge's shape in Release: keep (empty, nothing seconded), the band in unsure   // what the match alone said on the night card: nothing strong, all can't tell
bridge.matchLoadMs = 2500; bridge.matchWarm = false;   // the models still cold at the first ask (5.6 s live): the warm-up after open had not loaded them (ask-warm.mjs: it had)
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
const note = () => L(() => { const a = __lumina.logic().state.ask; return a && a.done ? a.done.note || '' : ''; });
const closest = async (w, m) => { const n = await note(), y = await why(), sh = await shown(); ok(!/^none\b/.test(y) && new RegExp('closest to ' + w + ' first').test(n) && sh === N, m, [y, n, sh]); await L(() => __lumina.logic().undo()); await page.waitForTimeout(400); };
const say = () => L(() => { const a = __lumina.logic().state.ask; if (!a) return ''; let c = null; try { c = __lumina.logic().askCalc(); } catch (_) {} return [a.why || '', c ? c.whyAll || c.note || '' : ''].join(' | '); });
const ask = async (q, enter = true) => {
  await page.keyboard.press('Escape'); await L(() => { const l = __lumina.logic(); l.setState({ askView: null, askCv: 0 }); }); await page.waitForTimeout(200);
  await page.keyboard.press('Slash'); await page.waitForTimeout(200); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace');
  await page.keyboard.type(q, { delay: 10 }); await page.waitForTimeout(400); if (enter) { await page.keyboard.press('Enter'); await page.waitForTimeout(1000); }
};

// a bare word nothing in the grammar reads: the image match, as typed
await page.waitForFunction(() => { __lumina.logic().askMReady(); return __lumina.logic()._amR && __lumina.logic()._amR.ok; }, null, { timeout: 15000 });
const qb = await L(() => __lumina.logic().askQ('boats'));
ok(qb && qb.content === 'boats' && qb.rest === '', 'askQ: "boats" is what the photos show', qb);
// the first ask after launch, the models still loading: it waits, says "loading…", and answers without a second ⏎
ok(await L(() => __lumina.logic()._amR.loaded) === false, 'the page knows the models are not loaded yet');
{ await ask('boats', false); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  const w0 = await why(); ok(/loading…/.test(w0) && !/not answering|tries again/.test(w0), 'first ask while the models load: "loading…"', w0);
  await page.waitForFunction(() => { const c = window.luminaCanvas, v = c && c.state ? c.state() : null; return v && v.shown === 2; }, null, { timeout: 8000 }).catch(() => {});
  ok(await shown() === 2 && !/not answering/.test(await why()), 'then it answers by itself: the 2 boats, no retry', [await shown(), await why()]);
  ok(await L(() => __lumina.logic()._amR.loaded) === true, 'and the page knows they are loaded');
  await L(() => __lumina.logic().undo()); await page.waitForTimeout(500); }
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
ok(!(bridge.matchAsks || []).some(x => /car and|^car$/.test(x.content)), 'a red car: never "car" on its own, never "car and red car" (Vision tagged a car)', (bridge.matchAsks || []).map(x => x.content));
await L(() => __lumina.logic().undo()); await page.waitForTimeout(400);
const qa = await L(() => [__lumina.logic().askQ('cars and bikes'), __lumina.logic().askQ('show red cars sharpest first'), __lumina.logic().askQ('boats not the tower')]);
ok(qa[0] && JSON.stringify(qa[0].groups) === '[["cars","bikes"]]', 'cars and bikes: either one', qa[0]);
ok(qa[1] && qa[1].content === 'red cars' && /sharpest first/.test(qa[1].rest), 'the line\'s own words stay the line\'s: sharpest first runs on what the match kept', qa[1]);
ok(qa[2] && qa[2].content === 'boats' && qa[2].without === 'tower', 'not the tower: the without, not a second thing', qa[2]);

// nothing looks like it: every photo, the closest first (owner 2026-12-03: never an empty result)
await ask('giraffes');
await closest('giraffes', 'giraffes: nothing looks like it: every photo, the closest first');

// night on a card whose clock is off: the line's own rule (dark photos), as 1888 answered it; never the image match alone
const nm0 = (bridge.matchAsks || []).length;
ok(await L(() => __lumina.logic().askQ('night')) === null, 'askQ: "night" is the line\'s own word here, not the image match');
await ask('night');
ok(await shown() === DK && !(bridge.matchAsks || []).slice(nm0).some(x => x.content === 'night'), 'night: the ' + DK + ' dark photos, no match asked', [await shown(), await why()]);
const nr = await L(() => (__lumina.logic().state.ask || {}).done ? __lumina.logic().state.ask.done.report : '');
ok(/night/.test(nr || '') && !/“night”/.test(nr || ''), 'the bar says night, the line\'s word, not “night” the match', nr);
await L(() => __lumina.logic().undo()); await page.waitForTimeout(400);

// highlights blown: blown is not measured in Release (focus and exposure are Debug's signals); one answer, typing and on ⏎, and no match on "highlights"
const hm0 = (bridge.matchAsks || []).length;
ok(await L(() => __lumina.logic().askQ('highlights blown')) === null, 'askQ: "highlights blown" does not go to the match');
{ await ask('highlights blown', false);
  const typing = await say(); await page.keyboard.press('Enter'); await page.waitForTimeout(1000); const after = await why();
  ok(/not been measured/.test(typing) && /not been measured/.test(after) && !/highlights”/.test(after), 'highlights blown: "not measured" typing and after ⏎', { typing, after });
  ok(!(bridge.matchAsks || []).slice(hm0).length && !(await L(() => __lumina.logic().state.askView)), 'highlights blown: nothing asked of the match, nothing shown', (bridge.matchAsks || []).slice(hm0).map(x => x.content)); }

// storefront: found nowhere (best 0.05 < 0.1), the Mac's can't-tell band is photos 0–2, the top of the ranking: offered as a maybe set
{ await ask('storefront', false); await page.waitForFunction(() => { const l = __lumina.logic(), a = l.state.ask; const M = a && l.askMatchOf(l.askQ(a.q)); return M && !M.busy; }, null, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(300);
  const typing = await L(() => document.querySelector('[data-lumina=ask-say]').textContent);
  ok(/^3 maybe “storefront”/.test(typing) && !/nothing here|can’t tell/.test(typing), 'storefront typing: "3 maybe “storefront”", no "nothing here", no can\'t tell', typing);
  const u0 = await L(() => __lumina.logic().state.undo.length);
  await page.keyboard.press('Enter'); await page.waitForTimeout(1000);
  ok(await shown() === 3, 'storefront ⏎: the 3 maybe photos are shown', await shown());
  const r = await L(() => { const l = __lumina.logic(), a = l.state.ask, d = a && a.done; return { rep: d ? d.report : '', say: document.querySelector('[data-lumina=ask-say]').textContent, u: l.state.undo.length,
    src: l.askWhyMap(true) || {}, why: l.askWhyMap() || {} }; });
  ok(/maybe “storefront”/.test(r.rep) && !/nothing here/.test(r.say) && /⌘Z/.test(r.say), 'the bar says maybe “storefront” · ⌘Z undoes', r);
  ok(r.u === u0 + 1, 'one step on the undo stack', [u0, r.u]);
  ok(Object.values(r.src).length === 3 && Object.values(r.src).every(x => x === 'maybe') && Object.values(r.why).every(w => w[0] === 'storefront'), 'each tile wears "storefront · maybe"', r);
  await L(() => __lumina.logic().undo()); await page.waitForTimeout(500);
  ok(await shown() === N, 'storefront: one undo, every photo again', await shown());
  await ask('storefront'); ok(await shown() === 3, 'storefront again: 3 shown', await shown());
  await L(() => { const el = document.activeElement; if (el) el.blur(); }); await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  ok(await shown() === N, 'esc shows all', await shown());
  if (await shown() !== N) { await L(() => __lumina.logic().undo()); await page.waitForTimeout(400); } }
// over the cap: no maybe set; every photo, the closest first
await L(() => { __lumina.logic().constructor.ASK_MAYBE = 2; __lumina.logic()._amC = {}; });
await ask('storefront');
await closest('storefront', 'a band over the cap (2 here, 24 in the app): no maybe set, every photo, the closest first');
await L(() => { __lumina.logic().constructor.ASK_MAYBE = 24; __lumina.logic()._amC = {}; });
// a band a photo outside it outscores is not the top of the ranking: no maybe set
await ask('signs');
await closest('signs', 'signs: a band under a photo it leaves out is no maybe set: every photo, the closest first');

// "people" in Release: Vision's tags, not "has not been measured"
await ask('people');
ok(!/not been measured/.test(await why()) && await shown() === 2, 'people: the 2 photos with a face, from Vision\'s tags', [await why(), await shown()]);

ok(!(bridge.refused || []).length, 'no Debug-only op was called', bridge.refused);
ok(errors.length === 0, 'no page errors', errors);
await ctx.close(); await browser.close();
console.log(fails.length ? fails.length + ' FAIL' : 'all ok'); process.exit(fails.length ? 1 : 0);
