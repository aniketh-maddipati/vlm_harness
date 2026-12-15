// Save's ask line (an added element, Debug builds): LuminaAsk.surface('export') mounted on the stills Save step.
//   Since 2026-12-08 the line is the ask on the dock: a circle that opens to a line and, after ⏎, to the plan (the steps as Export
//   stands, each with its reason). Without the host flag it reads its own words only (a use, the folders, the names) and
//   lumina-ask.js is not asked for. With it: a phrase says which photos, where and how; ⏎ sets Photos, Save to and Then exactly
//   as their own controls do and shows the plan, Put back (or esc) sets them as they were, ⏎ again exports. The line never saves (⌘⏎ in it does nothing), never names a place Save does not list as one it may save into, and
//   reads "delete" or "trash" only to refuse them. Since 2026-12-02 the line drives Export too: the three kinds (RAW copies, JPEGs,
//   sidecars) are its options, "now" queues the save on the page's worker (the step's own guard first) and "free" its clean-up
//   after one; the worker runs one job at a time and shows the rest with ×. The Mac's side is a stand-in for SetsBridge's files ops.
//   node Tests/web/ask-export.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-export.mjs', 300);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-ask-export-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const times = ['2026:09:01 10:00:00', '2026:09:01 10:05:00', '2026:09:01 10:10:00', '2026:09:01 10:40:00', '2026:09:02 09:00:00', '2026:09:02 09:30:00'];
(await makeJpegs(browser, times.length)).forEach((j, i) => fs.writeFileSync(path.join(dir, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: times[i], jpeg: j })));
const FINALS = path.join(tmp, 'Finals'), T7 = '/Volumes/T7';   // Finals is real: the line's "now" writes there
fs.mkdirSync(FINALS);

const start = async ask => {
  const bridge = new Bridge(), base = bridge.handle.bind(bridge), F = { saveTo: null, ask: true, sets: [] };
  // what SetsBridge answers for Save's places: a drive let in whole, one not let in, a card, a folder let in; Save to as chosen
  const places = () => ({ drives: [{ name: 'Macintosh HD', path: '/', granted: 'some', free: 2e11, total: 5e11 }, { name: 'T7', path: T7, granted: true, free: 1e11, total: 1e12 }, { name: 'Backup', path: '/Volumes/Backup', granted: false, free: 1e12, total: 2e12 }, { name: 'EOS_DIGITAL', path: '/Volumes/EOS_DIGITAL', granted: true, card: true, free: 1e9, total: 6e10 }],
    places: [{ name: 'Shoot', path: dir, kind: 'shoot' }].concat(F.saveTo ? [{ name: path.basename(F.saveTo), path: F.saveTo, kind: 'saveTo' }] : [], F.saveTo === FINALS ? [] : [{ name: 'Finals', path: FINALS, kind: 'kept' }]), saveTo: F.saveTo, ask: F.ask, home: '/Users/you' });
  bridge.handle = async msg => {
    if (msg.op === 'filesPlaces') { bridge.calls.push(msg.op); return places(); }
    if (msg.op === 'filesSaveToAsk') { bridge.calls.push(msg.op); F.saveTo = null; F.ask = true; return places(); }
    if (msg.op === 'filesSaveToSet') { bridge.calls.push(msg.op); F.sets.push(msg.path); if (msg.path === dir) { F.saveTo = null; F.ask = false; } else if (msg.path === FINALS || msg.path === T7) { F.saveTo = msg.path; F.ask = false; } return places(); }   // as the Mac: only a folder it was let into, never a card
    return base(msg);
  };
  const o = await open(browser, bridge, { ask }), page = o.page;
  bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length === 6 && !l.state.realLoad; }, null, { timeout: 60000 });
  await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(500);
  const wait = ms => page.waitForTimeout(ms), key = async (k, ms = 150) => { await page.keyboard.press(k); await wait(ms); };
  for (let i = 0; i < 3; i++) { await key('Shift+Enter', 200); }      // three picks of six (⇧⏎ keeps, owner 2026-12-15)
  await page.evaluate(() => __lumina.command('stepSave')); await wait(1200);
  const st = () => page.evaluate(() => { const l = __lumina.logic(), q = x => document.querySelector('[data-lumina="' + x + '"]'), tx = x => q(x) ? q(x).textContent.trim() : null;
    return { view: l.state.view, kept: l.kept().length, line: !!q('ask-orb'), state: q('ask-orb') ? q('ask-orb').dataset.state : null, steps: [...document.querySelectorAll('[data-lumina="orb-step"]')].map(e => [e.dataset.v, (e.querySelector('[data-lumina="orb-what"]') || {}).textContent, (e.querySelector('[data-lumina="orb-why"]') || {}).textContent]), note: tx('orb-note'), left: tx('orb-left'), hoSay: tx('ho-say'), q: q('save-ask-q') ? q('save-ask-q').value : null, focus: !!document.activeElement && document.activeElement.dataset.lumina === 'save-ask-q', say: tx('save-ask-say'), back: !!q('save-ask-back'),
      scope: l.hoOpt('scope', 'picks'), jpg: !!l.hoOpt('jpg', true), px: l.hoJpx(), dest: l.hoDest('xmp'), destLine: tx('tether-to'), primary: tx('handoff-primary'), xl: tx('export-line'), prefs: localStorage.getItem('lumina-v4-handoff'), run: !!(l.state.ex.run), result: !!l.state.ex.result, has: !!window.LuminaAsk,
      shape: [...document.querySelectorAll('[data-screen-label="2 Handoff"] [data-lumina]')].map(e => e.dataset.lumina).filter(n => !/^save-ask/.test(n)) }; });
  const asked = await page.evaluate(() => performance.getEntriesByType('resource').map(e => e.name).filter(n => /lumina-ask\.js/.test(n)));
  const type = async t => { await page.keyboard.type(t, { delay: 15 }); await wait(250); };
  // a phrase into the line and ⏎; what the Mac was asked for meanwhile
  const say = async t => { const n = bridge.calls.length; await page.focus('[data-lumina="save-ask-q"]'); await wait(150); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace'); await type(t); const before = await st(); await key('Enter', 400); return { before, after: await st(), calls: bridge.calls.slice(n) }; };
  return { ...o, page, bridge, F, asked, wait, key, st, type, say };
};
const WRITES = /export|write|sidecar|trash|copy|rename|putback|reveal|lightroom|move|delete/i, writes = calls => calls.filter(c => WRITES.test(c));

// ——— without the host flag: Save as it was
let shape0 = null;
{
  const { ctx, errors, asked, key, st, say } = await start(false);
  const s0 = await st(); shape0 = s0.shape;
  ok(s0.view === 'export' && s0.kept === 3, 'three picks, on Save', s0);
  ok(!s0.has && !asked.length && s0.line && s0.state === 'circle', 'no host flag: the ask is on Export as a circle, lumina-ask.js is not asked for', [s0.has, asked, s0.line, s0.state]);
  await key('Slash', 300); const s1 = await st();
  ok(s1.focus && s1.state === 'line' && same({ ...s1, focus: false, state: 'circle' }, s0), 'no host flag: / opens the line and changes nothing else', [s0, s1]);
  let r0 = await say('everything');
  ok(r0.after.scope === 'picks' && r0.after.state === 'plan' && r0.after.note === 'Nothing in that changes a step. The plan as it stands:' && r0.after.q === 'everything' && !r0.after.back && !r0.before.say, 'no host flag: the engine\'s words are not read: nothing is set, the plan as it stands is shown', r0.after);
  r0 = await say('for lightroom');
  ok(r0.before.say === 'sidecars for Lightroom · ⏎ sets it' && !r0.after.jpg && same(r0.after.steps.map(x => x[0]), ['take', 'write', 'send', 'check']) && /^Lightroom reads your ratings/.test(r0.after.steps[1][2]) && r0.after.left === 'No JPEGs: Lightroom develops the RAWs itself.' && r0.after.back, 'no host flag: its own words are: "for lightroom" is sidecars alone, with the reason and what was left out', r0);
  await key('Escape', 300); const s2 = await st(); await key('Escape', 300);
  ok(s2.jpg && s2.q === '' && s2.hoSay === 'Put back' && !(await st()).focus, 'no host flag: esc puts it back, esc again leaves the line', s2);
  ok(errors.length === 0, 'no host flag: no page errors', errors);
  await ctx.close();
}

// ——— with it
{
  const { ctx, page, errors, asked, bridge, F, key, st, type, say, wait } = await start(true);
  const s0 = await st();
  ok(s0.has && asked.length === 1 && s0.line && s0.state === 'circle' && s0.q === '' && !s0.back && !s0.say && !s0.steps.length, 'host flag: the ask is on Save as a circle, empty, with nothing said, no plan and no Put back', s0);
  ok(same(s0.shape, shape0), 'the rest of Save is the same elements in the same order', [shape0, s0.shape]);
  ok(s0.scope === 'picks' && s0.jpg && s0.px === 2048 && s0.dest === null && s0.destLine === 'asks where' && /^3 keeps · /.test(s0.xl) && s0.primary === '⏎Export', 'Save starts on Picks (3 keeps), JPEGs at 2048 px, asking where', s0);
  await key('Slash', 250);
  ok((await st()).focus, '/ puts the caret in the line');

  // which photos: read as typed, set on ⏎, put back
  let r = await say('everything');
  ok(r.before.scope === 'picks' && /^Picks → Everything · fills Save in and writes nothing: ⏎ saves$/.test(r.before.say), 'typing changes nothing; the line says what ⏎ would set, and that nothing is written', r.before);
  ok(r.after.scope === 'all' && /^6 photos · /.test(r.after.xl) && r.after.state === 'plan' && same(r.after.steps[0], ['take', 'every photo: 6', 'You said everything: every photo, kept or not.']) && r.after.steps[r.after.steps.length - 1][0] === 'check' && r.after.q === 'everything' && r.after.back, '⏎ sets Photos to Everything: the export line counts 6 photos, the plan says so with the reason, his words stay and Put back is offered', r.after);
  ok(!r.after.run && !r.after.result && !writes(r.calls).length, '…and nothing is saved', r.calls);
  await page.click('[data-lumina="save-ask-back"]'); await wait(300); let s = await st();
  ok(s.scope === 'picks' && /^3 keeps · /.test(s.xl) && !s.back && s.hoSay === 'Put back' && s.q === '' && !s.steps.length, 'Put back sets Photos as it was; the plan goes', s);

  // the same as the controls: the line's settings are the ones the radio and the switch write
  r = await say('everything, jpeg off'); const viaLine = { scope: r.after.scope, jpg: r.after.jpg, px: r.after.px, prefs: r.after.prefs, primary: r.after.primary, destLine: r.after.destLine };
  await page.click('[data-lumina="save-ask-back"]'); await wait(300);
  ok(same(JSON.parse((await st()).prefs), { ...JSON.parse(viaLine.prefs), scope: 'picks', jpg: true }), 'Put back sets both as they were (one step)', [(await st()).prefs, viaLine.prefs]);
  await page.evaluate(() => __lumina.logic().hoPref({ scope: 'all' })); await page.click('[data-lumina="kind-jpg"]'); await wait(300);
  s = await st(); const viaHand = { scope: s.scope, jpg: s.jpg, px: s.px, prefs: s.prefs, primary: s.primary, destLine: s.destLine };
  ok(same(viaLine, viaHand) && viaLine.scope === 'all' && viaLine.jpg === false, 'the line leaves Save exactly as the JPEG chip does (Photos has no control of its own: the line is it)', [viaLine, viaHand]);
  await page.evaluate(() => __lumina.logic().hoPref({ scope: 'picks' })); await page.click('[data-lumina="kind-jpg"]'); await wait(300);

  // how
  r = await say('ratings only, next to each raw');
  ok(!r.after.jpg && r.after.dest === '' && same(F.sets, [dir]) && same(r.calls.filter(c => /SaveTo/.test(c)), ['filesSaveToSet']) && same(r.after.steps.map(x => x[0]), ['take', 'write', 'send', 'check']) && r.after.steps[2][2] === 'You said where.' && /^3 keeps · /.test(r.after.xl), 'ratings only, next to each raw: JPEGs off, Save to set through the same call as its own button', [r.after, F.sets, r.calls]);
  r = await say('full size');
  ok(r.after.jpg && r.after.px === null && same(r.after.steps.find(x => x[0] === 'render'), ['render', 'JPEGs, full size, your edits in them', 'You said full size.']), 'a size turns JPEGs back on, and the plan says so', r.after);
  r = await say('jpegs 1234');
  ok(r.after.px === null && /^JPEG size is 2048 px, 3000 px or full size\. The plan as it stands:$/.test(r.after.note) && !r.after.back && r.after.q === 'jpegs 1234', 'a size Save does not have is refused, the phrase stays to be mended', r.after);

  // where: only a place Save lists and may save into
  r = await say('to finals 3000px');
  ok(r.after.dest === FINALS && r.after.px === 3000 && F.saveTo === FINALS && /Finals/.test((r.after.steps.find(x => x[0] === 'send') || [])[1] || ''), 'to finals: a folder Lumina was let into', [r.after, F]);
  r = await say('kept to the T7');
  ok(r.after.dest === T7 && F.saveTo === T7 && same(r.after.steps[0], ['take', '3 keeps', 'What Sort kept.']) && same(r.after.steps.find(x => x[0] === 'send'), ['send', 'to T7', 'You said where.']), 'to the T7: a drive let in whole', [r.after, F]);
  const sets = F.sets.length;
  r = await say('everything to backup');
  ok(r.after.dest === T7 && r.after.scope === 'picks' && F.sets.length === sets && /^Lumina has no access to Backup yet\. The line never picks a new place/.test(r.after.note), 'a drive Lumina was not let into: refused, nothing in the phrase is set, the Mac is not asked', [r.after, r.calls]);
  r = await say('to the eos_digital');
  ok(r.after.dest === T7 && F.sets.length === sets && /^Nothing is saved on a memory card/.test(r.after.note), 'a card: refused', r.after);
  r = await say('to archive');
  ok(r.after.dest === T7 && F.sets.length === sets && /^“archive” is not a place Save lists \(T7, Finals\)\. The line never picks a new place/.test(r.after.note) && !r.calls.some(c => /Choose|SaveTo/.test(c)), 'a place Save does not list: refused, no folder panel is opened', [r.after, r.calls]);
  r = await say('to /private/tmp');
  ok(r.after.dest === T7 && F.sets.length === sets, 'a path typed in is not a place', r.after);
  r = await say('ask each time');
  ok(r.after.dest === null && F.ask && same(r.calls.filter(c => /SaveTo/.test(c)), ['filesSaveToAsk']) && r.after.destLine === 'asks where', 'ask each time: the same call as its own button', [r.after, r.calls]);

  // never: a narrower set, a move, a delete, a save
  r = await say('kept from day 2');
  ok(/^“day 2” narrows which photos, and Save takes Picks or Everything, nothing between\. The plan as it stands:$/.test(r.after.note) && r.after.scope === 'picks', 'a day is refused by name: Save takes Picks or Everything', r.after);
  r = await say('everything, then delete the rejects');
  ok(/^The line only fills Save in: it never moves, deletes or clears anything/.test(r.after.note) && r.after.scope === 'picks' && !writes(r.calls).length, 'delete is read and refused, and nothing else in the phrase is set', [r.after, r.calls]);
  const all = bridge.calls.length; await page.focus('[data-lumina="save-ask-q"]'); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace'); await type('save everything now'); await key('ControlOrMeta+Enter', 500); s = await st();
  ok(s.scope === 'picks' && !s.run && !s.result && !writes(bridge.calls.slice(all)).length && s.q === 'save everything now', '⌘⏎ with the caret in the line does nothing: not the phrase, not a save', [s, bridge.calls.slice(all)]);
  await key('Enter', 400); s = await st();
  ok(s.scope === 'all' && !s.run && !s.result && !writes(bridge.calls.slice(all)).length, '"save everything now" + ⏎ sets Everything and still saves nothing', [s, bridge.calls.slice(all)]);
  ok(!writes(bridge.calls).length, 'so far the Mac was never asked to write, move, copy or show a file', writes(bridge.calls));

  // the kinds: the chips are the line's options; "only" is one on, the others off; Put back is one step
  r = await say('raw copies');
  const chips = () => page.$$eval('[data-lumina="export-kinds"] [role=switch]', a => a.map(e => e.getAttribute('aria-checked')));
  ok(same(await chips(), ['true', 'true', 'true']) && /RAW copies: off → on/.test(r.before.say) && same(r.after.steps.find(x => x[0] === 'copy'), ['copy', 'RAWs, as shot', 'You asked for them.']), 'raw copies: the chip goes on, the plan says so', [await chips(), r]);
  await page.click('[data-lumina="save-ask-back"]'); await wait(300);
  ok(same(await chips(), ['false', 'true', 'true']), 'Put back: the chip goes off again', await chips());
  r = await say('sidecars only');
  ok(same(await chips(), ['false', 'false', 'true']) && same(r.after.steps.map(x => x[0]), ['take', 'write', 'send', 'check']) && !r.after.jpg, 'sidecars only: JPEGs off, RAW copies off, sidecars on', [await chips(), r.after]);
  r = await say('no ratings'); ok(same(await chips(), ['false', 'false', 'false']) && same(r.after.steps.map(x => x[0] + ' ' + x[1]), ['take every photo: 6', 'write nothing yet']), 'no ratings: Skim\'s word for the sidecars (alias)', [await chips(), r.after]);
  r = await say('jpegs and sidecars'); ok(same(await chips(), ['false', 'true', 'true']), 'jpegs and sidecars: both on again', await chips());

  // the two that do: free before a save is refused; now queues the save on the worker and it runs; free after it frees
  r = await say('free up');
  ok(/^Nothing to free yet: a save first\. The plan as it stands:$/.test(r.after.note) && !r.after.result && !writes(r.calls).length, 'free before any save: refused, nothing done', [r.after.say, r.calls]);
  await page.evaluate(() => { const l = __lumina.logic(); l.setState({ seen: Object.fromEntries(l.data.R.map(x => [x.id, true])) }); });   // every row looked at: Save's guard lets ⏎ through
  const w0 = bridge.calls.length;
  r = await say('everything to finals now');
  ok(/then saves now \(the worker runs it\)$/.test(r.before.say) && !r.after.steps.length && r.after.q === '' && r.after.scope === 'all' && r.after.dest === FINALS, 'everything to finals now: the settings, then the save, said before and after', [r.before.say, r.after]);
  await page.waitForFunction(() => { const l = __lumina.logic(); return !!l.state.ex.result && !(l.state.ex.run && l.state.ex.run.busy); }, null, { timeout: 15000 }).catch(() => {});
  const res = await page.evaluate(() => { const l = __lumina.logic(); return { ids: (l.state.ex.result || {}).ids, bad: (l.state.ex.result || {}).bad, where: (l.state.ex.result || {}).where, jobs: l.wkJobs().length }; });
  const w1 = writes(bridge.calls.slice(w0));
  ok(res.ids && res.ids.length === 6 && !res.bad && res.where === FINALS && res.jobs === 0 && w1.includes('writeSidecars') && w1.includes('writeInto') && fs.readdirSync(FINALS).filter(f => /\.xmp$/.test(f)).length === 6,
    'now: the worker ran the save: 6 sidecars in Finals, the JPEGs asked of the Mac, the queue empty after', [res, w1, fs.readdirSync(FINALS)]);
  await page.waitForFunction(() => { const c = __lumina.logic().state.ex.cu; return c && c.b > 0; }, null, { timeout: 3000 }).catch(() => {});
  r = await say('free');
  await page.waitForFunction(() => { const c = __lumina.logic().state.ex.cu; return c && c.done; }, null, { timeout: 3000 }).catch(() => {});
  const cu = await page.evaluate(() => __lumina.logic().state.ex.cu);
  ok(!r.after.steps.length && cu && cu.done && cu.freed > 0 && bridge.calls.includes('workingFilesFree'), 'free after the save: the worker ran the clean-up (workingFilesFree)', [r.after.say, cu]);
  r = await say('clean up'); ok(/^Freed already\./.test(r.after.note), 'free twice: nothing left, said', r.after.note);

  // the worker's queue: a save held on the Mac, a second ⏎ queues one more (shown with ×), × takes it off, the first still finishes
  let goOn2; bridge.exportStep = i => i === 0 ? new Promise(r => { goOn2 = r; }) : Promise.resolve();
  await page.evaluate(() => __lumina.logic().hoPref({ scope: 'picks' }));
  await page.keyboard.press('Escape'); await wait(100); await page.keyboard.press('Escape'); await wait(200);   // out of the line (it holds the caret after ⏎)
  await page.keyboard.press('Meta+Enter'); await wait(300);   // ⌘⏎ on Export (File ▸ Save is ⌘S now, Sort's local save)
  await page.keyboard.press('Enter'); await wait(300);   // a real ⏎ (a React keydown, its setState batched): the queue must see it at once
  const wk = await page.evaluate(() => { const l = __lumina.logic(), q = s => document.querySelector(s); return { jobs: l.wkJobs().map(j => [j.kind, !!j.run, j.n]), line: q('[data-lumina="work-line"]') ? q('[data-lumina="work-line"]').textContent.replace(/\s+/g, ' ').trim() : null, x: !!q('[data-lumina="work-cancel"]') }; });
  ok(same(wk.jobs, [['export', true, 3], ['export', false, 3]]) && /^saving… · then\s*save · 3 photos\s*×\s*esc stops$/.test(wk.line || '') && wk.x, 'worker: one save running, the second queued on the work line with ×, esc offered', wk);
  await page.click('[data-lumina="work-cancel"]'); await wait(200);
  const wk2 = await page.evaluate(() => ({ jobs: __lumina.logic().wkJobs().map(j => [j.kind, !!j.run]), line: !!document.querySelector('[data-lumina="work-line"]') }));
  if (goOn2) goOn2(); bridge.exportStep = null;
  await page.waitForFunction(() => { const l = __lumina.logic(); return !(l.state.ex.run && l.state.ex.run.busy) && !l.wkJobs().length; }, null, { timeout: 15000 }).catch(() => {});
  const wk3 = await page.evaluate(() => { const l = __lumina.logic(); return { jobs: l.wkJobs().length, ids: (l.state.ex.result || {}).ids, line: !!document.querySelector('[data-lumina="work-line"]') }; });
  ok(same(wk2.jobs, [['export', true]]) && !wk2.line && wk3.jobs === 0 && wk3.ids && wk3.ids.length === 3 && !wk3.line, 'worker: × takes the queued save off (the line goes), the running one finishes with its 3 photos', [wk2, wk3]);

  // the page drops what the plan may not hold
  const before = await st(), n = bridge.calls.length;
  await page.evaluate(() => { const l = __lumina.logic(); l.xaApply([{ op: 'dest', path: '/etc' }, { op: 'dest', path: '/Volumes/Backup' }, { op: 'keep', ids: [1] }, { op: 'option', key: 'trash', v: true }, { op: 'option', key: 'jpgPx', v: 99 }, { op: 'scope', v: 'maybes' }, { op: 'export' }, { op: 'go' }, { op: 'free' }], { ...l.xaCtx(), can: { ask: true, raw: true, go: false, free: false } }); }); await wait(300);
  { const after = await st(), diff = Object.keys(after).filter(k => k !== 'state' && k !== 'focus' && !same(after[k], before[k])).map(k => [k, before[k], after[k]]); ok(!diff.length && !bridge.calls.slice(n).filter(c => !/^(filesSavedCheck|saveSession|workingFiles)$/.test(c)).length && !(await page.evaluate(() => __lumina.logic().wkJobs().length)), /* the page's own session save and re-check of the saved files may tick meanwhile */ 'an op that is not one the plan makes, a place not listed, a value the controls lack, go / free where the step can\'t: dropped by the page too', [diff, bridge.calls.slice(n)]); }

  await page.focus('[data-lumina="save-ask-q"]'); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace'); await wait(150); await type('everyth'); await key('Tab', 200); const tab = (await st()).q; await key('Escape', 150); const e1 = await st(); await key('Escape', 150); const e2 = await st();
  ok(tab === 'everyth' && e1.q === '' && e1.focus && !e2.focus && e2.view === 'export', 'tab completes nothing (owner 2026-12-03: no autocomplete); esc empties the line, then leaves it; Save stays', [tab, e1.q, e1.focus, e2.focus, e2.view]);
  ok(errors.length === 0, 'no page errors', errors);
  await ctx.close();
}

fs.rmSync(tmp, { recursive: true, force: true });
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
