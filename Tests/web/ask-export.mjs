// Save's ask line (an added element, Debug builds): LuminaAsk.surface('export') mounted on the stills Save step.
//   Without the host flag Save is as it was: no line, / does nothing, lumina-ask.js is not asked for. With it: a phrase says
//   which photos, where and how; ⏎ sets Photos, Save to and Then exactly as their own controls do, Put back sets them as they
//   were. The line never saves (⌘⏎ in it does nothing), never names a place Save does not list as one it may save into, and
//   reads "delete" or "trash" only to refuse them. The Mac's side is a stand-in for SetsBridge's files ops.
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
const FINALS = '/Users/you/Pictures/Finals', T7 = '/Volumes/T7';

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
  for (let i = 0; i < 3; i++) { await key('Enter', 200); }            // three picks of six
  await page.evaluate(() => __lumina.command('stepSave')); await wait(1200);
  const st = () => page.evaluate(() => { const l = __lumina.logic(), q = x => document.querySelector('[data-lumina="' + x + '"]'), tx = x => q(x) ? q(x).textContent.trim() : null;
    return { view: l.state.view, kept: l.kept().length, line: !!q('save-ask'), q: q('save-ask-q') ? q('save-ask-q').value : null, focus: !!document.activeElement && document.activeElement.dataset.lumina === 'save-ask-q', say: tx('save-ask-say'), back: !!q('save-ask-back'),
      scope: l.hoOpt('scope', 'picks'), jpg: !!l.hoOpt('jpg', true), px: l.hoJpx(), dest: l.hoDest('xmp'), destLine: tx('save-dest'), primary: tx('handoff-primary'), prefs: localStorage.getItem('lumina-v4-handoff'), run: !!(l.state.ex.run), result: !!l.state.ex.result, has: !!window.LuminaAsk,
      shape: [...document.querySelectorAll('[data-screen-label="2 Handoff"] [data-lumina]')].map(e => e.dataset.lumina).filter(n => !/^save-ask/.test(n)) }; });
  const asked = await page.evaluate(() => performance.getEntriesByType('resource').map(e => e.name).filter(n => /lumina-ask\.js/.test(n)));
  const type = async t => { await page.keyboard.type(t, { delay: 15 }); await wait(250); };
  // a phrase into the line and ⏎; what the Mac was asked for meanwhile
  const say = async t => { const n = bridge.calls.length; await page.click('[data-lumina="save-ask-q"]'); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace'); await type(t); const before = await st(); await key('Enter', 400); return { before, after: await st(), calls: bridge.calls.slice(n) }; };
  return { ...o, page, bridge, F, asked, wait, key, st, type, say };
};
const WRITES = /export|write|sidecar|trash|copy|rename|putback|reveal|lightroom|move|delete/i, writes = calls => calls.filter(c => WRITES.test(c));

// ——— without the host flag: Save as it was
let shape0 = null;
{
  const { ctx, errors, asked, key, st } = await start(false);
  const s0 = await st(); shape0 = s0.shape;
  ok(s0.view === 'export' && s0.kept === 3, 'three picks, on Save', s0);
  ok(!s0.has && !asked.length && !s0.line, 'no host flag: no line on Save, lumina-ask.js is not asked for', [s0.has, asked, s0.line]);
  await key('Slash', 300); const s1 = await st();
  ok(same(s1, s0), 'no host flag: / changes nothing on Save', [s0, s1]);
  ok(errors.length === 0, 'no host flag: no page errors', errors);
  await ctx.close();
}

// ——— with it
{
  const { ctx, page, errors, asked, bridge, F, key, st, type, say, wait } = await start(true);
  const s0 = await st();
  ok(s0.has && asked.length === 1 && s0.line && s0.q === '' && !s0.back && !s0.say, 'host flag: the line is on Save, empty, with nothing said and no Put back', s0);
  ok(same(s0.shape, shape0), 'the rest of Save is the same elements in the same order', [shape0, s0.shape]);
  ok(s0.scope === 'picks' && s0.jpg && s0.px === 2048 && s0.dest === null && s0.destLine === '→ asks where' && /Save 3 finished photos/.test(s0.primary), 'Save starts on Picks, JPEGs at 2048 px, asking where', s0);
  await key('Slash', 250);
  ok((await st()).focus, '/ puts the caret in the line');

  // which photos: read as typed, set on ⏎, put back
  let r = await say('everything');
  ok(r.before.scope === 'picks' && /^Picks → Everything · fills Save in and writes nothing: ⌘⏎ saves$/.test(r.before.say), 'typing changes nothing; the line says what ⏎ would set, and that nothing is written', r.before);
  ok(r.after.scope === 'all' && /Save 6 finished photos/.test(r.after.primary) && r.after.say === 'Everything · 6 photos · ⌘⏎ saves' && r.after.q === '' && r.after.back, '⏎ sets Photos to Everything: the button counts 6, the line says so and offers Put back', r.after);
  ok(!r.after.run && !r.after.result && !writes(r.calls).length, '…and nothing is saved', r.calls);
  await page.click('[data-lumina="save-ask-back"]'); await wait(300); let s = await st();
  ok(s.scope === 'picks' && /Save 3 finished photos/.test(s.primary) && !s.back && s.say === 'Put back', 'Put back sets Photos as it was', s);

  // the same as the controls: the line's settings are the ones the radio and the switch write
  r = await say('everything, jpeg off'); const viaLine = { scope: r.after.scope, jpg: r.after.jpg, px: r.after.px, prefs: r.after.prefs, primary: r.after.primary, destLine: r.after.destLine };
  await page.click('[data-lumina="save-ask-back"]'); await wait(300);
  ok(same(JSON.parse((await st()).prefs), { ...JSON.parse(viaLine.prefs), scope: 'picks', jpg: true }), 'Put back sets both as they were (one step)', [(await st()).prefs, viaLine.prefs]);
  await page.click('[data-lumina="options-fold"]'); await wait(500); await page.click('[data-lumina="ho-scope-all"]'); await wait(150); await page.click('[data-lumina="ho-jpg"]'); await wait(300);
  s = await st(); const viaHand = { scope: s.scope, jpg: s.jpg, px: s.px, prefs: s.prefs, primary: s.primary, destLine: s.destLine };
  ok(same(viaLine, viaHand) && viaLine.scope === 'all' && viaLine.jpg === false, 'the line leaves Save exactly as the Photos radio and the JPEG switch do', [viaLine, viaHand]);
  await page.click('[data-lumina="ho-scope-picks"]'); await wait(150); await page.click('[data-lumina="ho-jpg"]'); await wait(200); await page.click('[data-lumina="options-fold"]'); await wait(300);

  // how
  r = await say('ratings only, next to each raw');
  ok(!r.after.jpg && r.after.dest === '' && same(F.sets, [dir]) && same(r.calls.filter(c => /SaveTo/.test(c)), ['filesSaveToSet']) && /next to each RAW · Finished JPEGs off/.test(r.after.say) && /Save 3 picks/.test(r.after.primary), 'ratings only, next to each raw: JPEGs off, Save to set through the same call as its own button', [r.after, F.sets, r.calls]);
  r = await say('full size');
  ok(r.after.jpg && r.after.px === null && r.after.say === 'Finished JPEGs on · JPEG size full size · ⌘⏎ saves', 'a size turns JPEGs back on, and says so', r.after);
  r = await say('jpegs 1234');
  ok(r.after.px === null && /^JPEG size is 2048 px, 3000 px or full size$/.test(r.after.say) && r.after.q === 'jpegs 1234', 'a size Save does not have is refused, the phrase stays to be mended', r.after);

  // where: only a place Save lists and may save into
  r = await say('to finals 3000px');
  ok(r.after.dest === FINALS && r.after.px === 3000 && F.saveTo === FINALS && /→ Finals/.test(r.after.say), 'to finals: a folder Lumina was let into', [r.after, F]);
  r = await say('kept to the T7');
  ok(r.after.dest === T7 && F.saveTo === T7 && /^Picks · 3 photos · → T7 · ⌘⏎ saves$/.test(r.after.say), 'to the T7: a drive let in whole', [r.after, F]);
  const sets = F.sets.length;
  r = await say('everything to backup');
  ok(r.after.dest === T7 && r.after.scope === 'picks' && F.sets.length === sets && /^Lumina has no access to Backup yet\. The line never picks a new place/.test(r.after.say), 'a drive Lumina was not let into: refused, nothing in the phrase is set, the Mac is not asked', [r.after, r.calls]);
  r = await say('to the eos_digital');
  ok(r.after.dest === T7 && F.sets.length === sets && /^Nothing is saved on a memory card/.test(r.after.say), 'a card: refused', r.after);
  r = await say('to archive');
  ok(r.after.dest === T7 && F.sets.length === sets && /^“archive” is not a place Save lists \(T7, Finals\)\. The line never picks a new place/.test(r.after.say) && !r.calls.some(c => /Choose|SaveTo/.test(c)), 'a place Save does not list: refused, no folder panel is opened', [r.after, r.calls]);
  r = await say('to /private/tmp');
  ok(r.after.dest === T7 && F.sets.length === sets, 'a path typed in is not a place', r.after);
  r = await say('ask each time');
  ok(r.after.dest === null && F.ask && same(r.calls.filter(c => /SaveTo/.test(c)), ['filesSaveToAsk']) && r.after.destLine === '→ asks where', 'ask each time: the same call as its own button', [r.after, r.calls]);

  // never: a narrower set, a move, a delete, a save
  r = await say('kept from day 2');
  ok(/^“day 2” narrows which photos, and Save takes Picks or Everything, nothing between$/.test(r.after.say) && r.after.scope === 'picks', 'a day is refused by name: Save takes Picks or Everything', r.after);
  r = await say('everything, then delete the rejects');
  ok(/^The line only fills Save in: it never moves, deletes or clears anything/.test(r.after.say) && r.after.scope === 'picks' && !writes(r.calls).length, 'delete is read and refused, and nothing else in the phrase is set', [r.after, r.calls]);
  const all = bridge.calls.length; await page.click('[data-lumina="save-ask-q"]'); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace'); await type('save everything now'); await key('ControlOrMeta+Enter', 500); s = await st();
  ok(s.scope === 'picks' && !s.run && !s.result && !writes(bridge.calls.slice(all)).length && s.q === 'save everything now', '⌘⏎ with the caret in the line does nothing: not the phrase, not a save', [s, bridge.calls.slice(all)]);
  await key('Enter', 400); s = await st();
  ok(s.scope === 'all' && !s.run && !s.result && !writes(bridge.calls.slice(all)).length, '"save everything now" + ⏎ sets Everything and still saves nothing', [s, bridge.calls.slice(all)]);
  ok(!writes(bridge.calls).length, 'in all of it the Mac was never asked to write, move, copy or show a file', writes(bridge.calls));

  // the page drops what the plan may not hold
  const before = await st(), n = bridge.calls.length;
  await page.evaluate(() => { const l = __lumina.logic(); l.xaApply([{ op: 'dest', path: '/etc' }, { op: 'dest', path: '/Volumes/Backup' }, { op: 'keep', ids: [1] }, { op: 'option', key: 'trash', v: true }, { op: 'option', key: 'jpgPx', v: 99 }, { op: 'scope', v: 'maybes' }, { op: 'export' }], l.xaCtx()); }); await wait(300);
  ok(same(await st(), before) && bridge.calls.length === n, 'an op that is not scope / dest / option, a place not listed, a value the controls lack: dropped by the page too', [before, await st(), bridge.calls.slice(n)]);

  await page.click('[data-lumina="save-ask-q"]'); await type('everyth'); await key('Tab', 200); const tab = (await st()).q; await key('Escape', 150); const e1 = await st(); await key('Escape', 150); const e2 = await st();
  ok(tab === 'everything ' && e1.q === '' && e1.focus && !e2.focus && e2.view === 'export', 'tab finishes a word; esc empties the line, then leaves it; Save stays', [tab, e1.q, e1.focus, e2.focus, e2.view]);
  ok(errors.length === 0, 'no page errors', errors);
  await ctx.close();
}

fs.rmSync(tmp, { recursive: true, force: true });
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
