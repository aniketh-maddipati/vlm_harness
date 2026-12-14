// Edit ▸ Retouch ▸ Remove an object (Debug builds): click it, its outline, a name, ⏎; it runs while you carry on and lands as
// one edit on the photo it was started on; ⌘Z, Put back, Stop, esc; copied looks never carry it; nothing of it without the
// Debug host. The real page with plumbing.js and the Node stand-in for SetsBridge (the helper itself: Tools/removal/test_removal.py).
//   node Tests/web/edit-remove.mjs            (screenshots → ~/LuminaEvidence/object-removal/page)
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, open, makeJpegs, makeShoot, Bridge, deadline } from './lib.mjs';

deadline('edit-remove.mjs', 240);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const SHOTS = process.env.LUMINA_REMOVE_SHOTS || path.join(os.homedir(), 'LuminaEvidence', 'object-removal', 'page');
fs.mkdirSync(SHOTS, { recursive: true });

async function edit(browser, dir, jpegs, { debug = true, native = false } = {}) {
  const bridge = new Bridge(); bridge.renderJpeg = jpegs[3]; if (native) bridge.canvas.path = 'native';
  const sq = (x, y, r) => [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]];
  // the stand-in outlines a square around each click that adds; nothing in the top tenth of the photo
  bridge.removal = { pick: m => { const a = m.points.filter(p => p.in !== false && p.y > 0.1); return a.length ? { id: 'pick', kind: 'object', area: 0.04, outline: a.map(p => sq(p.x, p.y, 0.1)) } : null; } };
  const { ctx, page, errors } = await open(browser, bridge, { ask: true, prefs: { rating: 4, adv: true, tsz: 1, enter: true, editIntro: true }, config: { debug } });
  bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(() => { const l = __lumina.logic(); return !!(l.real && l.real.length && !l.state.realLoad && l.state.realInfo); }, null, { timeout: 30000 });
  await page.evaluate(() => { const l = __lumina.logic(); l.setState({ marks: Object.fromEntries(l.data.order.map(id => [id, 'keep'])) }); });
  // Sort folds look-alikes a moment after the read, and a burst shares one look: wait until the groups stand still
  const groups = () => page.evaluate(() => JSON.stringify(Object.values(__lumina.logic().data.byId).map(p => p.gid || 0)));
  for (let g = '', same = 0; same < 6;) { const n = await groups(); same = n === g ? same + 1 : 0; g = n; await page.waitForTimeout(250); }
  await page.evaluate(() => { const l = __lumina.logic(); if (l.tourEnd) l.tourEnd(); l.setState({ gram: null }); l.setView('edit'); });
  await page.waitForFunction(() => window.luminaState && window.luminaState.__owner && window.luminaState.__owner.p(), null, { timeout: 15000 });
  await page.evaluate(() => { const E = window.luminaState.__owner, O = E.order(); E.goId(O[4].id); E.closeIntro(); E.setState({ sec: 'retouch' }); });
  await page.waitForTimeout(500);
  const E = (f, a) => page.evaluate(([f, a]) => new Function('E', 'a', f)(window.luminaState.__owner, a), [String(f), a]);
  const at = async (u, v) => { const r = await page.evaluate(() => { const b = document.querySelector('[data-lumina-img]').getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; }); return [r[0] + u * r[2], r[1] + v * r[3]]; };
  const click = async (u, v) => { await page.mouse.click(...await at(u, v)); await page.waitForTimeout(120); };
  const sub = () => page.evaluate(() => (document.querySelector('[data-lumina="remove-sub"]') || {}).textContent || '');
  const look = () => E(`return E.look(E.p())`), state = () => E(`return { undo: E.state.undo.length, rm: E.state.rm, footer: E.state.footer, zm: E.state.zm, cur: E.state.cur }`);
  const runs = () => bridge.removal.asks.filter(a => a.do === 'run');
  return { bridge, ctx, page, errors, E, click, sub, look, state, runs };
}

const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-remove-')), dir = path.join(tmp, '2026-09-01'), jpegs = await makeJpegs(browser, 12);
makeShoot(dir, jpegs);
{
  const { bridge, ctx, page, errors, E, click, sub, look, state, runs } = await edit(browser, dir, jpegs);
  const go = page.locator('[data-lumina="remove-go"]'), name = page.locator('[data-lumina="remove-name"]');
  ok(await go.count() === 1 && /Click something/.test(await sub()), 'Retouch offers Remove an object', await sub());
  await E(`E.setVal('ev', 0.5)`); await page.waitForTimeout(50);
  const s0 = await state();

  // choose it: click, nothing there, click, add, take back
  await go.click(); await page.waitForTimeout(80);
  ok((await state()).rm && /Click what should go/.test(await sub()), 'Choose it waits for a click on the photo');
  await page.screenshot({ path: path.join(SHOTS, '01-choose.png') });
  bridge.removal.state = { pick: 'download' }; await page.keyboard.press('Escape'); await go.click(); await page.waitForTimeout(80);
  const pick0 = bridge.removal.pick; bridge.removal.pick = m => new Promise(d => setTimeout(() => d(pick0(m)), 400));
  await click(0.5, 0.05); ok(/first time only/.test(await sub()), 'the first click ever says the outliner is being fetched', await sub());
  await page.waitForTimeout(450); bridge.removal.pick = pick0; bridge.removal.state = null;
  let s = await state();
  ok(s.rm && !s.rm.out && s.rm.pts.length === 0 && /Nothing to outline/.test(s.footer) && !await name.count(), 'a click on nothing says so and keeps waiting', s.footer);
  await click(0.5, 0.5); s = await state();
  ok(s.rm.out && s.rm.out.length === 1 && s.zm === 1 && await page.locator('[data-lumina="mask-overlay"]').count() === 1, 'a click outlines it on the photo (and does not zoom)');
  await click(0.8, 0.5); s = await state();
  ok(s.rm.out.length === 2 && s.rm.pts[1].in === true, 'another click adds');
  await click(0.8, 0.5); s = await state();
  ok(s.rm.pts.length === 3 && s.rm.pts[2].in === false, 'a click inside takes back');
  await page.screenshot({ path: path.join(SHOTS, '02-outlined.png') });
  await page.keyboard.press('Escape'); await page.waitForTimeout(80); s = await state();
  ok(!s.rm && s.undo === s0.undo && !runs().length && await page.locator('[data-lumina="mask-overlay"]').count() === 0, 'esc puts it all away, nothing changed');

  // the name, ⏎, and carry on elsewhere while it runs
  const first = s.cur, bridgeLook = () => E(`return E.lookStr(E.look(E.data.byId[a]))`, first);
  await go.click(); await click(0.5, 0.5); await name.fill('black swan'); await name.press('Enter'); await page.waitForTimeout(150);
  const r = runs()[0];
  ok(runs().length === 1 && r.name === 'black swan' && /^[0-9a-f]{16}$/.test(r.job) && r.outline.length === 1 && /ev:\+0\.50/.test(r.look) && r.rel.endsWith('.ARW'), '⏎ sends the outline, the name and the look to the Mac', r && { ...r, outline: r.outline.length });
  ok(/Removing black swan/.test(await sub()) && !(await state()).rm && (await go.textContent()) === 'Stop', 'it says it is removing it, and can be stopped', await sub());
  bridge.removal.state = { job: r.job, tries: 2, how: 'paint', step: 1 }; await page.waitForTimeout(1200);
  ok(/trying another way/.test(await sub()), 'a second try is said', await sub());
  await page.screenshot({ path: path.join(SHOTS, '03-removing.png') });
  await E(`const p = E.p(); E.goId(E.order().find(q => E.key(q) !== E.key(p)).id)`); await page.waitForTimeout(150);
  const other = (await state()).cur, u1 = (await state()).undo, look1 = JSON.stringify(await look());
  bridge.removal.finish(); await page.waitForTimeout(200); s = await state();
  ok(s.cur === other && JSON.stringify(await look()) === look1 && (await bridgeLook()).includes('fix:' + r.job) && (await bridgeLook()).includes('ev:+0.50') && s.undo === u1 + 1 && /Black swan removed from/.test(s.footer), 'it lands on the photo it was started on, beside its sliders, as one edit', [await bridgeLook(), s.footer]);
  await E(`E.undo()`); await page.waitForTimeout(80);
  ok(!(await bridgeLook()).includes('fix:'), '⌘Z puts it back');
  await E(`E.redo()`); await E(`E.goId(a)`, first); await page.waitForTimeout(150);
  ok((await look()).fix === r.job && /1 removed/.test(await sub()), '⇧⌘Z takes it out again', await sub());
  await page.screenshot({ path: path.join(SHOTS, '04-removed.png') });

  // a burst shares one look: its other frames don't count this one's removal as theirs
  const sib = await E(`const p = E.p(), q = E.order().find(q => q.id !== p.id && E.key(q) === E.key(p)); return q && { n: E.rmRow(q, E.look(q)).rmBackOn, mine: E.rmRow(p, E.look(p)).rmBackOn }`);
  ok(!sib || (sib.n === false && sib.mine === true), 'the next frame of the burst has nothing of its own to put back', sib);

  // copied looks: the photo keeps its own, and never gets another's
  await E(`E.copyLook(); E.goId(a)`, other); await E(`E.paste()`); await page.waitForTimeout(80);
  ok((await look()).ev === 0.5 && !(await look()).fix, 'a pasted look carries the sliders, not the removal', await look());
  await E(`E.setVal('ev', -0.25); E.copyLook(); E.goId(a)`, first); await E(`E.paste()`); await page.waitForTimeout(80);
  ok((await look()).ev === -0.25 && (await look()).fix === r.job, 'pasting over a photo keeps what was taken out of it', await look());
  await E(`E._last = { ev: 1, fix: 'ffffffffffffffff' }; E.same()`); ok((await look()).fix === r.job && (await look()).ev === 1, '= keeps it too');
  await E(`E.undo(); E.undo()`);

  // a second one on the same photo, then Put back
  await go.click(); await click(0.3, 0.6); await page.locator('[data-lumina="remove-do"]').click(); await page.waitForTimeout(120);
  const r2 = runs()[1]; ok(r2 && r2.name === '' && r2.look.includes('fix:' + r.job) && r2.job !== r.job && r2.job.slice(0, 8) === r.job.slice(0, 8), 'the next one starts from the photo without the first');
  bridge.removal.finish({ left: 24 }); await page.waitForTimeout(150);
  ok((await look()).fix === r.job + ',' + r2.job && /some of it may be left/.test((await state()).footer), 'two removals, in order; a rest that may be left is said', (await state()).footer);
  await page.locator('[data-lumina="remove-back"]').click(); await page.waitForTimeout(80);
  ok((await look()).fix === r.job, 'Put back takes the last one back');

  // stop, a failure, the helper off
  await go.click(); await click(0.3, 0.6); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
  await go.click(); await page.waitForTimeout(150);
  ok((await look()).fix === r.job && /Stopped/.test((await state()).footer) && runs().length === 3, 'Stop stops it, nothing changed');
  await go.click(); await click(0.3, 0.6); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
  bridge.removal.finish({ id: undefined, error: 'the removal helper stopped answering' }); await page.waitForTimeout(150);
  ok(/Couldn’t remove it: the removal helper stopped answering/.test(await sub()) && (await look()).fix === r.job, 'a failure is said', await sub());
  bridge.removal.off = true; await go.click(); await page.waitForTimeout(150);
  ok(!(await state()).rm && /helper isn’t running/.test(await sub()), 'no helper: it says so and waits for nothing', await sub());
  bridge.removal.off = false;

  // it finishes while Edit is closed: it lands when Edit opens
  await go.click(); await click(0.3, 0.6); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
  const r5 = runs().at(-1), before5 = await bridgeLook(); await page.evaluate(() => __lumina.logic().setView('cull')); await page.waitForTimeout(400);
  bridge.removal.finish(); await page.waitForTimeout(200);
  await page.evaluate(() => __lumina.logic().setView('edit')); await page.waitForTimeout(700);
  ok((await bridgeLook()) === before5 + ',' + r5.job, 'one that finished while Edit was closed lands when it opens', await bridgeLook());
  ok(!errors.length, 'no page errors', errors.slice(0, 3));
  await ctx.close();
}
{ // the native canvas draws the outline; the page doesn't
  const { bridge, ctx, page, click } = await edit(browser, dir, jpegs, { native: true });
  await page.locator('[data-lumina="remove-go"]').click(); await click(0.5, 0.5); await page.waitForTimeout(100);
  const shows = bridge.removal.asks.filter(a => a.do === 'show');
  ok(shows.at(-1).outline && await page.locator('[data-lumina="mask-overlay"]').count() === 0, 'on the native canvas the Mac draws the outline');
  await page.keyboard.press('Escape'); await page.waitForTimeout(80);
  ok(bridge.removal.asks.filter(a => a.do === 'show').at(-1).outline === null, 'esc hides it there');
  await ctx.close();
}
{ // Release: none of it
  const { bridge, ctx, page } = await edit(browser, dir, jpegs, { debug: false });
  ok(await page.locator('[data-lumina="remove"]').count() === 0 && await page.evaluate(() => !window.lumina.removal) && !(bridge.removal.asks || []).length, 'without the Debug host there is no such control, hook or ask');
  await ctx.close();
}
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall passed'); process.exit(fails.length ? 1 : 0);
