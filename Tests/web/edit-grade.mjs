// Edit's Grade section (docs/editing/COLOUR-GRADING.md §4): the tone strip, the wheel under the finger, Balance and
// Blending, the wheels behind one line, and the look string every change sends. The real page with plumbing.js and the
// Node stand-in for SetsBridge on 12 synthetic ARWs (the design's sample shoot is refused by canvasEnter, so no look
// would reach the bridge), in Chromium and in Playwright's WebKit. The section shows only where the page's work in
// progress does (a Debug build, ?debug, or the ask line's host): on here through `ask`, and checked absent without it.
//   node Tests/web/edit-grade.mjs            (LUMINA_ENGINES=chromium,webkit; screenshots → ~/LuminaEvidence/grade/page)
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, open, makeJpegs, makeShoot, Bridge, deadline } from './lib.mjs';

deadline('edit-grade.mjs', 300);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const engines = (process.env.LUMINA_ENGINES || 'chromium,webkit').split(',');
const SHOTS = process.env.LUMINA_GRADE_SHOTS || path.join(os.homedir(), 'LuminaEvidence', 'grade', 'page');
fs.mkdirSync(SHOTS, { recursive: true });
// a token the Mac would misread: a sign on a hue, an amount, Blending, Lift or a switch (grade.rel:+1 is off to it)
const SIGNED = /grade\.(rel|skin|blend|lift|(sh|mid|hi|all)\.[hs]):[+-]/;

// Edit on photo 8 of the shoot with every photo kept, the intro closed, the Grade task open.
async function edit(browser, dir, jpegs, { ask = true, native = false, query = '' } = {}) {
  const bridge = new Bridge(); bridge.renderJpeg = jpegs[3]; if (native) bridge.canvas.path = 'native';
  const { ctx, page, errors } = await open(browser, bridge, { ask, query, prefs: { rating: 4, adv: true, tsz: 1, enter: true, editIntro: true } });
  bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(() => { const l = __lumina.logic(); return !!(l.real && l.real.length && !l.state.realLoad && l.state.realInfo); }, null, { timeout: 30000 });
  await page.evaluate(() => { const l = __lumina.logic(); l.setState({ marks: Object.fromEntries(l.data.order.map(id => [id, 'keep'])) }); });
  await page.waitForTimeout(200);
  await page.evaluate(() => { const l = __lumina.logic(); if (l.tourEnd) l.tourEnd(); l.setState({ gram: null }); l.setView('edit'); });
  await page.waitForFunction(() => window.luminaState && window.luminaState.__owner && window.luminaState.__owner.p(), null, { timeout: 15000 });
  await page.evaluate(() => { const E = window.luminaState.__owner, O = E.order(); E.goId(O[7].id); E.closeIntro(); });
  await page.waitForTimeout(500);
  await page.locator('[data-lumina="rail"] [data-task="grade"]').click(); await page.waitForTimeout(300);
  const E = (f, a) => page.evaluate(([f, a]) => new Function('E', 'a', f)(window.luminaState.__owner, a), [String(f), a]);
  return { bridge, ctx, page, errors, E };
}

for (const eng of engines) {
  let browser;
  try { browser = await pw[eng].launch(); } catch (e) { if (eng === 'chromium') ok(false, eng + ': launches', String(e).slice(0, 120)); else console.log('SKIP ' + eng + ': not installed here (npx playwright install ' + eng + ')'); continue; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-grade-')), dir = path.join(tmp, '2026-09-01'), jpegs = await makeJpegs(browser, 12);
  makeShoot(dir, jpegs);
  const tag = eng + ': ', shot = n => path.join(SHOTS, n + (eng === 'chromium' ? '' : '-' + eng) + '.png');

  // ——— the gate on (the ask line's host), the image path
  {
    const { bridge, ctx, page, errors, E } = await edit(browser, dir, jpegs);
    const look = () => E(`return E.look(E.p())`), str = () => E(`return E.lookStr(E.look(E.p()))`);
    const st = () => E(`return { undo: E.state.undo.length, drag: E.state.dragging, hdrag: !!E.state.hdrag, pk: E.state.pk, w: E.state.grW, footer: E.state.footer, zm: E.state.zm, cur: E.state.cur }`);
    const box = sel => page.evaluate(sel => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; }, sel);
    const bg = () => page.evaluate(() => { const el = document.querySelector('[data-lumina="grade-strip"]'); return el ? getComputedStyle(el).backgroundImage : null; });
    const marks = () => page.evaluate(() => { const s = document.querySelector('[data-lumina="grade-strip"]').getBoundingClientRect(); return [...document.querySelectorAll('[data-lumina="grade-mark"]')].map(m => +(((m.getBoundingClientRect().left + 1 - s.left) / s.width).toFixed(3))); });
    const readout = () => page.evaluate(() => (document.querySelector('[data-lumina="grade-readout"]') || {}).textContent || '');
    const rows = () => page.evaluate(() => [...document.querySelectorAll('[data-slider]')].map(e => e.getAttribute('data-slider')));
    const seen = () => bridge.renders.filter(r => r.lane !== 'thumb');
    // a drag of `n` steps along (ux, uy) px from (x, y); the mouse stays down
    const pull = async (x, y, ux, uy, n) => { await page.mouse.move(x, y); await page.mouse.down(); for (let i = 1; i <= n; i++) { await page.mouse.move(x + ux * i, y + uy * i); await page.waitForTimeout(16); } };

    // the section at rest
    const strip = await box('[data-lumina="grade-strip"]');
    ok(await E(`return E.gradeOn() && E.task() === 'grade' && E.state.sec === 'grade'`) && !!strip, tag + 'Grade opens with its tone strip', strip);
    ok((await rows()).join() === 'grade.blend,grade.bal', tag + 'two rows: Blending and Balance', await rows());
    const m0 = await marks();
    ok(m0.length === 3 && Math.abs(m0[0] - 0.25) < 0.006 && Math.abs(m0[1] - 0.55) < 0.006 && Math.abs(m0[2] - 0.85) < 0.006, tag + 'three marks at the regions’ centres', m0);
    const bg0 = await bg();
    ok(/^linear-gradient\(90deg, rgb\(0, 0, 0\)/.test(bg0) && /rgb\(255, 255, 255\)\)$/.test(bg0) && (bg0.match(/rgb\(/g) || []).length === 33 && (bg0.match(/rgb\((\d+), \1, \1\)/g) || []).length === 33, tag + 'no grade: the strip is grey from black to white, 33 stops');
    ok(!(await page.evaluate(() => /Coming next/.test(document.querySelector('[data-screen-label="Controls"]').textContent))), tag + 'the "coming next" note is gone');
    ok((await str()) === '' && !(await page.locator('[data-lumina="grade-wheel"]').count()), tag + 'nothing set, no wheel');
    await page.screenshot({ path: shot('01-rest') });

    // esc mid-drag: the look and undo as they were
    const sx = strip.x + strip.w * 0.15, sy = strip.cy, s0 = await st(), r0 = seen().length;
    await pull(sx, sy, -3.464, 2, 10);                                           // toward 210°, 40 px
    let s1 = await st(), l1 = await look();
    ok(s1.drag === 'grade' && l1['grade.sh.s'] > 30 && s1.undo === s0.undo + 1, tag + 'a drag in the shadows sets the shadows', l1);
    await page.keyboard.press('Escape'); await page.waitForTimeout(80);
    s1 = await st();
    ok(JSON.stringify(await look()) === '{}' && s1.undo === s0.undo && !s1.drag && !s1.w && (await bg()) === bg0 && /Shadows unchanged/.test(s1.footer), tag + 'esc mid-drag restores: look, undo, strip, and the wheel is gone', [await look(), s1]);
    await page.mouse.up(); await page.waitForTimeout(80);
    ok(JSON.stringify(await look()) === '{}' && (await st()).undo === s0.undo, tag + 'letting go after esc changes nothing');

    // the drag: a wheel under the finger, hue from the direction, amount from the distance (0.8 px a unit)
    await page.mouse.move(sx, sy); await page.mouse.down(); await page.waitForTimeout(60);
    const wheel0 = await box('[data-lumina="grade-wheel"]');
    ok(!!wheel0 && Math.abs(wheel0.x - sx) <= 1 && Math.abs(wheel0.y - sy) <= 1 && (await st()).undo === s0.undo, tag + 'press: the wheel opens centred under the pointer, nothing changed yet', wheel0);
    for (let i = 1; i <= 8; i++) { await page.mouse.move(sx - 3.464 * i, sy + 2 * i); await page.waitForTimeout(30); }   // 32 px toward 210°
    await page.waitForTimeout(250);
    s1 = await st(); l1 = await look();
    ok(Math.abs(l1['grade.sh.h'] - 210) <= 2 && l1['grade.sh.s'] === 40 && Number.isInteger(l1['grade.sh.h']), tag + '32 px toward 210°: shadows 210° 40, whole numbers', l1);
    ok(s1.drag === 'grade' && s1.pk && s1.pk.label === 'Shadows' && /^2\d\d° 40$/.test(s1.pk.value) && /^Shadows\s*2\d\d° 40$/.test(await readout()), tag + 'the puck and the read-out say which region and what', [s1.pk, await readout()]);
    const dim = await page.evaluate(() => getComputedStyle(document.querySelector('[data-screen-label="Controls"]')).opacity);
    ok(+dim === 1, tag + 'the panel stays lit while its strip is dragged', dim);
    const dot = await box('[data-lumina="grade-wheel"] [data-lumina="grade-dot"]'), ring = await page.evaluate(() => { const w = document.querySelector('[data-lumina="grade-wheel"]'); const r = w.children[1].getBoundingClientRect(), cs = getComputedStyle(w.children[1]); return { d: r.width, bg: cs.backgroundImage.slice(0, 14), mask: (cs.maskImage || cs.webkitMaskImage || '').slice(0, 15) }; });
    ok(dot && Math.abs(dot.cx - (sx - 3.464 * 8)) <= 2 && Math.abs(dot.cy - (sy + 16)) <= 2, tag + 'the wheel’s dot is under the finger', dot);
    ok(ring.d === 160 && ring.bg === 'conic-gradient' && ring.mask === 'radial-gradient', tag + 'the wheel is a hue ring, 80 px to the full amount', ring);
    const bg1 = await bg();
    ok(bg1 !== bg0 && /rgb\(0, 0, 0\)/.test(bg1) && (bg1.match(/rgb\((\d+), \1, \1\)/g) || []).length < 33, tag + 'the strip’s gradient changes: the shadows take the colour');
    const dark = await page.evaluate(() => { const m = getComputedStyle(document.querySelector('[data-lumina="grade-strip"]')).backgroundImage.match(/rgb\([^)]+\)/g)[8].match(/\d+/g).map(Number); return m; });
    ok(dark[2] > dark[0] + 8 && dark[1] > dark[0], tag + 'at tone 0.25 the grey has turned blue-cyan (210°)', dark);
    const sent = seen().slice(r0).map(r => r.look || '');
    ok(sent.filter(l => /grade\.sh\.h:\d+( |$)/.test(l) && /grade\.sh\.s:\d+( |$)/.test(l)).length >= 2, tag + 'looks reach the bridge through the drag with grade.sh.h: and grade.sh.s:', sent.slice(-2));
    ok(!sent.some(l => SIGNED.test(l)) && !sent.some(l => /grade\.rel/.test(l)), tag + 'no signed hue, amount or switch in any of them');
    ok(seen().slice(r0).some(r => r.tier === 'small'), tag + 'drag frames render at the drag tier');
    await page.screenshot({ path: shot('02-drag') });
    await page.mouse.up(); await page.waitForTimeout(400);
    let s2 = await st();
    ok(!s2.drag && !s2.w && !s2.pk && s2.undo === s0.undo + 1 && /^Shadows 2\d\d° 40$/.test(s2.footer), tag + 'release: wheel and puck gone, one undo step, the footer says it', s2);
    const rest = seen().slice(-1)[0];
    ok(rest && rest.tier === 'base' && /grade\.sh\.h:2\d\d grade\.sh\.s:40/.test(rest.look), tag + 'at rest the full render has the grade', rest && rest.look);
    const full = await str();

    // ⌘Z: one step takes the grade keys away (the menu's Undo calls luminaEdit.undo)
    await page.evaluate(() => window.luminaEdit.undo()); await page.waitForTimeout(150);
    ok((await str()) === '' && (await st()).undo === s0.undo && (await bg()) === bg0, tag + '⌘Z after the drag removes the grade keys in one step', await str());
    await page.evaluate(() => window.luminaEdit.redo()); await page.waitForTimeout(150);
    ok((await str()) === full, tag + '⇧⌘Z brings them back', await str());

    // a second drag carries on from the value: the wheel is placed so the dot starts under the finger
    await page.mouse.move(sx, sy); await page.mouse.down(); await page.waitForTimeout(60);
    const wheel1 = await box('[data-lumina="grade-wheel"]');
    for (let i = 1; i <= 4; i++) { await page.mouse.move(sx - 2 * i, sy); await page.waitForTimeout(16); }                 // 8 px left: 10 more toward 180°
    const l2 = await look();
    await page.mouse.up(); await page.waitForTimeout(120);
    ok(wheel1 && wheel1.x > sx + 20 && wheel1.y < sy - 10 && l2['grade.sh.s'] >= 45 && l2['grade.sh.s'] <= 52 && l2['grade.sh.h'] < 210 && l2['grade.sh.h'] > 195, tag + 'a second drag starts from where the region is, no jump', [wheel1, l2]);
    // ⇧ fine: a quarter of the way
    const f0 = (await look())['grade.sh.s'];
    await page.keyboard.down('Shift'); await page.mouse.move(sx, sy); await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(sx - 4 * i, sy); await page.waitForTimeout(16); }
    await page.mouse.up(); await page.keyboard.up('Shift'); await page.waitForTimeout(120);
    const f1 = (await look())['grade.sh.s'];
    ok(f1 - f0 >= 6 && f1 - f0 <= 12, tag + '⇧ is fine: 32 px adds about 10, not 40', [f0, f1]);

    // a press in the highlights edits the highlights; double-click resets only that region
    const hx = strip.x + strip.w * 0.9;
    await pull(hx, sy, 2.3, -1.93, 8); await page.mouse.up(); await page.waitForTimeout(120);                               // toward 40°, 24 px
    const l3 = await look();
    ok(Math.abs(l3['grade.hi.h'] - 40) <= 3 && l3['grade.hi.s'] === 30 && l3['grade.sh.s'] === f1, tag + 'a press in the highlights edits the highlights', l3);
    const u3 = (await st()).undo;
    await page.mouse.dblclick(sx, sy); await page.waitForTimeout(200);
    const l4 = await look();
    ok(l4['grade.sh.h'] == null && l4['grade.sh.s'] == null && l4['grade.hi.s'] === 30 && (await st()).undo === u3 + 1 && /Shadows reset/.test((await st()).footer), tag + 'double-click resets the region under it, in one step', l4);

    // Balance: the marker under the strip, and its row
    const bal = await box('[data-lumina="grade-balance"]');
    ok(bal && Math.abs(bal.cx - (strip.x + strip.w * 0.55)) <= 2 && bal.y >= strip.y + strip.h - 1, tag + 'the Balance marker sits under the strip at the midtones’ centre', bal);
    const u4 = (await st()).undo;
    await pull(bal.cx, bal.cy, -5, 0, 8); await page.waitForTimeout(60);
    const sb = await st(), lb = await look();
    await page.mouse.up(); await page.waitForTimeout(150);
    ok(lb['grade.bal'] > 20 && lb['grade.hi.s'] === 30 && sb.drag === 'grade.bal' && sb.pk && sb.pk.label === 'Balance' && (await st()).undo === u4 + 1, tag + 'dragging the marker left raises Balance (more of the photo is highlights), one step, nothing else moves', [lb, sb.pk]);
    const m1 = await marks(), bal1 = await box('[data-lumina="grade-balance"]');
    ok(m1[0] < m0[0] && m1[1] < m0[1] && m1[2] < m0[2] && Math.abs(bal1.cx - (bal.cx - 40)) <= 3, tag + 'the marks and the marker follow', [m1, bal1.cx - bal.cx]);
    ok(new RegExp('grade\\.bal:\\+' + String(lb['grade.bal']).replace('.', '\\.') + '( |$)').test(await str()), tag + 'grade.bal is written signed', await str());
    await page.mouse.dblclick(bal1.cx, bal1.cy); await page.waitForTimeout(200);
    ok((await look())['grade.bal'] == null, tag + 'double-click on the marker resets Balance', await look());

    // Blending: scroll over the strip, a pinch over it (Chromium: ⌃-wheel; WebKit: gesture events), and its row
    const u5 = (await st()).undo, z5 = (await st()).zm;
    await page.mouse.move(strip.cx, strip.cy);
    for (let i = 0; i < 5; i++) { await page.mouse.wheel(0, -20); await page.waitForTimeout(30); }
    const lw = await look();
    ok(lw['grade.blend'] > 50 && (await st()).undo === u5 + 1 && (await st()).zm === z5, tag + 'scroll ↑ over the strip raises Blending, one undo step for the gesture, no zoom', lw);
    ok(new RegExp('grade\\.blend:' + lw['grade.blend'] + '( |$)').test(await str()) && !SIGNED.test(await str()), tag + 'grade.blend is written unsigned', await str());
    await page.waitForTimeout(450);
    for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, 20); await page.waitForTimeout(30); }
    ok((await look())['grade.blend'] < lw['grade.blend'], tag + 'scroll ↓ lowers it', await look());
    await page.waitForTimeout(450);
    const b6 = await E(`return E.val('grade.blend')`);
    await page.evaluate(([x, y]) => { const el = document.querySelector('[data-lumina="grade-strip"]'); for (let i = 0; i < 4; i++) el.dispatchEvent(new WheelEvent('wheel', { deltaY: -4, ctrlKey: true, clientX: x, clientY: y, bubbles: true, cancelable: true })); }, [strip.cx, strip.cy]);
    await page.waitForTimeout(80);
    ok((await E(`return E.val('grade.blend')`)) > b6 && (await st()).zm === z5, tag + 'a ⌃-wheel pinch over the strip is Blending, not the photo’s zoom', [b6, await E(`return E.val('grade.blend')`)]);
    await E(`E.setVal('grade.blend', 50)`); await page.waitForTimeout(450);
    await page.evaluate(() => { const g = (t, o) => { const e = new Event(t, { bubbles: true, cancelable: true }); Object.assign(e, o); document.querySelector('[data-lumina="grade-strip"]').dispatchEvent(e); }; g('gesturestart', { scale: 1 }); g('gesturechange', { scale: 1.5 }); g('gesturechange', { scale: 2 }); });
    await page.waitForTimeout(80);
    ok((await E(`return E.val('grade.blend')`)) === 100 && (await st()).zm === z5, tag + 'a trackpad pinch that starts on the strip: spread to 2× takes Blending to 100, no zoom', await E(`return E.val('grade.blend')`));
    const wide = await bg();
    await E(`E.resetK('grade.blend')`); await page.waitForTimeout(100);
    ok((await bg()) !== wide, tag + 'Blending changes the strip’s picture');
    const row = await box('[data-slider="grade.bal"]');
    await pull(row.cx, row.y + row.h - 8, 6, 0, 6); await page.mouse.up(); await page.waitForTimeout(120);
    ok((await look())['grade.bal'] > 0, tag + 'the Balance row is an ordinary slider', await look());
    await E(`E.resetK('grade.bal')`); await page.waitForTimeout(80);

    // the wheels, behind one line
    ok(!(await page.locator('[data-lumina="grade-disc"]').count()) && !(await page.locator('[data-lumina="grade-skin"]').count()), tag + 'wheels closed: no discs, no switch');
    await page.getByText('Wheels ▸').click(); await page.waitForTimeout(250);
    const discs = await page.evaluate(() => [...document.querySelectorAll('[data-lumina="grade-disc"]')].map(d => d.getAttribute('data-region') + ':' + d.textContent));
    ok(discs.length === 4 && discs.map(d => d.split(':')[0]).join() === 'sh,mid,hi,all' && /Highlights\d+° 30/.test(discs[2]) && /Shadows–/.test(discs[0]), tag + 'Wheels: four discs, Shadows · Midtones · Highlights · Global, each with its value', discs);
    ok((await rows()).join() === 'grade.blend,grade.bal,grade.sh.l,grade.mid.l,grade.hi.l,grade.all.l,grade.lift', tag + 'a lightness row for each, and Lift', await rows());
    ok((await page.locator('[data-lumina="grade-skin"]').getAttribute('aria-checked')) === 'true', tag + 'Keep skin tones is on');
    const gd = await box('[data-lumina="grade-disc"][data-region="all"]'), u7 = (await st()).undo;
    await pull(gd.cx, gd.y + 26, 0, 3, 8); await page.waitForTimeout(60);                                                // 24 px down: 270°, 30
    const sd = await st(), wd = await box('[data-lumina="grade-wheel"]');
    await page.mouse.up(); await page.waitForTimeout(150);
    const l7 = await look();
    ok(l7['grade.all.h'] === 270 && l7['grade.all.s'] === 30 && sd.pk && sd.pk.label === 'Global' && !!wd && (await st()).undo === u7 + 1, tag + 'a drag on the Global disc: the same wheel, the same grammar', [l7, sd.pk]);
    const ddot = await page.evaluate(() => { const d = document.querySelector('[data-lumina="grade-disc"][data-region="all"]'), b = d.firstElementChild.getBoundingClientRect(), q = d.querySelector('[data-lumina="grade-dot"]').getBoundingClientRect(); return [+(q.left + q.width / 2 - (b.left + b.width / 2)).toFixed(1), +(q.top + q.height / 2 - (b.top + b.height / 2)).toFixed(1)]; });
    ok(Math.abs(ddot[0]) <= 0.6 && Math.abs(ddot[1] - 6.6) <= 0.6, tag + 'the disc’s dot sits at hue / amount (270°, 30 of a 22 px radius)', ddot);
    const lr = await box('[data-slider="grade.sh.l"]');
    await pull(lr.cx, lr.y + lr.h - 6, -6, 0, 6); await page.mouse.up(); await page.waitForTimeout(150);
    const l8 = await look();
    ok(l8['grade.sh.l'] < 0 && /grade\.sh\.l:-\d/.test(await str()), tag + 'Shadows lightness is a slider row, written signed', await str());
    await E(`E.setVal('grade.lift', 12)`); await page.waitForTimeout(80);
    ok(/grade\.lift:12( |$)/.test(await str()), tag + 'Lift is written unsigned', await str());
    await page.mouse.move(strip.cx, strip.cy + 300); await page.waitForTimeout(150);
    await page.screenshot({ path: shot('03-wheels') });

    // keep skin
    await page.locator('[data-lumina="grade-skin"]').click(); await page.waitForTimeout(150);
    ok((await look())['grade.skin'] === false && / grade\.skin:0$/.test(await str()) && (await page.locator('[data-lumina="grade-skin"]').getAttribute('aria-checked')) === 'false', tag + 'Keep skin tones off writes grade.skin:0', await str());
    await page.locator('[data-lumina="grade-skin"]').click(); await page.waitForTimeout(150);
    ok(!('grade.skin' in (await look())) && !/grade\.skin/.test(await str()), tag + 'on again writes nothing', await str());
    await page.mouse.dblclick(gd.cx, gd.y + 26); await page.waitForTimeout(200);
    ok((await look())['grade.all.s'] == null && (await look())['grade.all.h'] == null, tag + 'double-click on a disc resets its region', await look());

    // the grade goes where a slider's value goes: the session, copy / paste, Before, reset
    const lookNow = await str();
    await page.waitForTimeout(500);
    const kept = await page.evaluate(() => { const l = __lumina.logic(), E = window.luminaState.__owner, st = l.editStore(); return { stored: !!(st && st.looks && Object.values(st.looks).some(o => o['grade.hi.s'] === 30)), save: l.lookFor(E.state.cur, st) }; });
    ok(kept.stored && kept.save === lookNow, tag + 'the grade is kept with the photo’s other settings, and Save reads the same look string', kept);
    await E(`E.setLook(E.p(), { ...E.look(E.p()), 'grade.rel': true })`); await page.waitForTimeout(80);
    ok(/ grade\.rel:1( |$)/.test(await str()) && !SIGNED.test(await str()), tag + 'a look that carries grade.rel keeps it, as a bare 1', await str());
    await E(`const L = { ...E.look(E.p()) }; delete L['grade.rel']; E.setLook(E.p(), L)`);
    await E(`E.copyLook()`); await E(`const p = E.p(), O = E.order(), q = O.find(x => x.ri !== p.ri) || O[0]; E.goId(q.id)`); await page.waitForTimeout(400);   // another scene (row), wherever the grouping puts one: a photo in the same one arrives with the scene's look
    { const own = await E(`const p = E.p(), s = E.state; return { look: E.lookStr(s.looks[E.key(p)] || {}), ri: p.ri, offer: s.offer ? s.offer.from : null }`);
      // where the page offers the last look on arrival (a preview until it is taken), the photo still has none of its own
      ok(!/grade\./.test(own.look), tag + 'a photo in another scene has no grade of its own', own); }
    await E(`E.paste()`); await page.waitForTimeout(200);
    ok((await str()) === lookNow && (await bg()) !== bg0, tag + '⌘C / ⌘V carries the grade to another photo', await str());
    const graded = await bg();
    await E(`E.setState({ before: true })`); await page.waitForTimeout(120);
    ok((await bg()) === bg0, tag + 'Before: the strip shows no grade');
    await E(`E.setState({ before: false })`); await page.waitForTimeout(120);
    ok((await bg()) === graded, tag + 'and after, it is back');
    ok(await page.evaluate(() => !!document.querySelector('[data-lumina="rail"] [data-task="grade"] span + span') || document.querySelector('[data-lumina="rail"] [data-task="grade"]').children.length > 1), tag + 'the rail marks Grade as changed');
    await page.getByText('Reset grade').click(); await page.waitForTimeout(200);
    ok((await str()) === '' && (await bg()) === bg0, tag + 'Reset grade clears every grade key', await str());
    await page.evaluate(() => window.luminaEdit.undo()); await page.waitForTimeout(150);
    ok((await str()) === lookNow, tag + 'and ⌘Z brings them back');
    await E(`E.resetAll()`); await page.waitForTimeout(150);
    ok((await str()) === '', tag + '⇧0 (as shot) clears it too');

    // the other tasks are as they were
    await page.locator('[data-lumina="rail"] [data-task="light"]').click(); await page.waitForTimeout(150);
    ok(await E(`return E.list().map(x => x[0]).join() === 'ev,wb,con,hl,sh,sat'`) && !(await page.locator('[data-lumina="grade"]').count()), tag + 'Light keeps its six rows and has no strip');
    ok(!errors.length, tag + 'no page errors', errors);
    await ctx.close();
  }

  // ——— the native path: every frame of the drag is a canvasLook
  {
    const { bridge, ctx, page, errors } = await edit(browser, dir, jpegs, { native: true });
    const strip = await page.evaluate(() => { const r = document.querySelector('[data-lumina="grade-strip"]').getBoundingClientRect(); return { x: r.left, w: r.width, cy: r.top + r.height / 2 }; });
    const k0 = bridge.canvas.looks.length, d0 = bridge.canvas.drags.length, sx = strip.x + strip.w * 0.15;
    await page.mouse.move(sx, strip.cy); await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(sx - 3.464 * i, strip.cy + 2 * i); await page.waitForTimeout(40); }
    await page.waitForTimeout(120);
    const mid = bridge.canvas.looks.slice(k0);
    await page.mouse.up(); await page.waitForTimeout(400);
    const all = bridge.canvas.looks.slice(k0), last = all[all.length - 1];
    ok(mid.length >= 3 && mid.every(l => l.drag === true) && mid.slice(1).every(l => /grade\.sh\.h:\d+ grade\.sh\.s:\d+/.test(l.look)), tag + 'native: the look goes to the canvas each frame of the drag, with grade.sh.h: and grade.sh.s:', [mid.length, mid.slice(-1)[0] && mid.slice(-1)[0].look]);
    ok(!all.some(l => SIGNED.test(l.look)) && !all.some(l => /grade\.rel/.test(l.look)), tag + 'native: no signed hue, amount or switch');
    ok(last && last.drag === false && /grade\.sh\.h:2\d\d grade\.sh\.s:40/.test(last.look), tag + 'native: the look at rest is the grade', last && last.look);
    ok(bridge.canvas.drags.slice(d0).join() === 'true,false', tag + 'native: one drag start and one end', bridge.canvas.drags.slice(d0));
    ok(!errors.length, tag + 'native: no page errors', errors);
    await ctx.close();
  }

  // ——— the gate: ?debug shows it too; without either the page is as it was
  {
    const { ctx, page, errors } = await edit(browser, dir, jpegs, { ask: false, query: 'debug' });
    ok((await page.locator('[data-lumina="grade-strip"]').count()) === 1, tag + '?debug shows the section too');
    ok(!errors.length, tag + '?debug: no page errors', errors);
    await ctx.close();
  }
  {
    const { ctx, page, errors, E } = await edit(browser, dir, jpegs, { ask: false });
    const off = await page.evaluate(() => ({ grade: document.querySelectorAll('[data-lumina^="grade"]').length, sliders: document.querySelectorAll('[data-slider]').length, note: /Grade by tone, under the finger\. Coming next/.test(document.querySelector('[data-screen-label="Controls"]').textContent), wheels: /Wheels/.test(document.querySelector('[data-screen-label="Controls"]').textContent) }));
    ok(await E(`return !E.gradeOn() && E.task() === 'grade' && E.list().length === 0`), tag + 'gate off: Grade is still a task, with no rows');
    ok(off.grade === 0 && off.sliders === 0 && off.note && !off.wheels, tag + 'gate off: no strip, no wheels, the "coming next" note as before', off);
    ok(!errors.length, tag + 'gate off: no page errors', errors);
    await ctx.close();
  }
  await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(fails.length ? `\n${fails.length} failed` : '\nall ok');
process.exit(fails.length ? 1 : 0);
