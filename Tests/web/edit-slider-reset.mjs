// Edit's slider row by pointer (I050): double-click on the thumb and on the track, from several values; esc mid-drag;
// ⌥ fine drag. Owner 2026-11-13 (#366): the first double-click gives Auto's value for that one slider, the next one
// gives exactly rest (the as-shot / reset value); each is one undo step. Real page + plumbing.js + the Node stand-in.
//   node Tests/web/edit-slider-reset.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, open, makeJpegs, makeShoot, Bridge, deadline } from './lib.mjs';

deadline('edit-slider-reset.mjs', 240);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };

const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-sreset-')), dir = path.join(tmp, '2026-09-01'), jpegs = await makeJpegs(browser, 6);
makeShoot(dir, jpegs);
const bridge = new Bridge(); bridge.renderJpeg = jpegs[2];
const { page, errors } = await open(browser, bridge, { prefs: { rating: 4, adv: true, tsz: 1, enter: true, editIntro: true } });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(() => { const l = __lumina.logic(); return !!(l.real && l.real.length && !l.state.realLoad && l.state.realInfo); }, null, { timeout: 30000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setState({ marks: Object.fromEntries(l.data.order.map(id => [id, 'keep'])) }); });
await page.waitForTimeout(200);
await page.evaluate(() => { const l = __lumina.logic(); if (l.tourEnd) l.tourEnd(); l.setState({ gram: null }); l.setView('edit'); });
await page.waitForFunction(() => window.luminaState && window.luminaState.__owner && window.luminaState.__owner.p(), null, { timeout: 15000 });
await page.evaluate(() => { const E = window.luminaState.__owner; E.closeIntro(); });
await page.waitForTimeout(600);
const E = (f, a) => page.evaluate(([f, a]) => new Function('E', 'a', f)(window.luminaState.__owner, a), [String(f), a]);
const st = k => E(`return { v: E.val(a), rest: E.def(a, E.p()), undo: E.state.undo.length, drag: E.state.dragging }`, k);
// the row's geometry: the thumb at the current value, the track's left edge, width and middle
const geo = k => page.evaluate(k => {
  const row = document.querySelector('[data-lumina="slider"][data-slider="' + k + '"]'); if (!row) return null;
  row.scrollIntoView({ block: 'center' });
  const tr = row.children[2].getBoundingClientRect(), th = row.querySelector('[data-lumina="slider-thumb"]').getBoundingClientRect();
  return { tx: th.left + th.width / 2, ty: th.top + th.height / 2, l: tr.left, w: tr.width, y: tr.top + tr.height / 2 };
}, k);
const settle = () => page.waitForTimeout(260);

for (const [k, vals] of [['ev', [1.659, 0.584, -2.3]], ['con', [37, -55]]]) {
  ok(!!(await geo(k)), k + ': the slider row is on screen');
  for (const v0 of vals) for (const where of ['thumb', 'track']) {
    await E(`E.setVal(a[0], a[1])`, [k, v0]); await settle();
    const s0 = await st(k);
    let g = await geo(k);
    const at = () => where === 'thumb' ? [g.tx, g.ty] : [g.l + g.w * (g.tx - g.l > g.w / 2 ? 0.15 : 0.85), g.y];
    await page.mouse.dblclick(...at()); await settle();
    const s1 = await st(k);
    ok(s1.undo === s0.undo + 1 && !s1.drag, `${k} ${v0} ${where}: a double-click is one undo step, no drag`, [s0, s1]);
    g = await geo(k);
    await page.mouse.dblclick(...at()); await settle();
    const s2 = await st(k);
    ok(s2.v === s2.rest, `${k} ${v0} ${where}: double-click again gives exactly rest`, [s1.v, s2.v, s2.rest]);
    ok(s2.undo === s1.undo + (s1.v === s1.rest ? 0 : 1), `${k} ${v0} ${where}: that is one undo step (none if already at rest)`, [s1.undo, s2.undo]);
    if (s1.v !== s1.rest) { await E(`E.undo()`); await settle(); ok((await st(k)).v === s1.v, `${k} ${v0} ${where}: ⌘Z returns to the first double-click's value`); }
    await E(`E.undo()`); await settle();
    const s3 = await st(k);
    ok(Math.abs(s3.v - s0.v) < 1e-9, `${k} ${v0} ${where}: ⌘Z again returns to ${v0}`, s3.v);
  }
}

// esc mid-drag: value and undo as before
{
  await E(`E.setVal('ev', 0.584)`); await settle();
  const s0 = await st('ev'), g = await geo('ev');
  await page.mouse.move(g.tx, g.y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(g.tx + i * 8, g.y);
  const mid = await st('ev');
  await page.keyboard.press('Escape'); await page.mouse.up(); await settle();
  const s1 = await st('ev');
  ok(mid.drag === 'ev' && mid.v > s0.v, 'esc: the drag was moving the value', [s0.v, mid.v]);
  ok(s1.v === s0.v && s1.undo === s0.undo && !s1.drag, 'esc mid-drag: value and undo as before', s1);
}

// ⌥ fine drag: the same pointer path moves the value a fraction as far, and runs through rest without snapping to it
{
  const run = async (alt, from) => {
    await E(`E.setVal('ev', a)`, from); await settle();
    const s0 = await st('ev'), g = await geo('ev');
    if (alt) await page.keyboard.down('Alt');
    await page.mouse.move(g.tx, g.y); await page.mouse.down();
    const seen = [];
    for (let i = 1; i <= 30; i++) { await page.mouse.move(g.tx + i * 6, g.y); seen.push((await st('ev')).v); }
    await page.mouse.up(); if (alt) await page.keyboard.up('Alt'); await settle();
    const s1 = await st('ev');
    return { d: s1.v - s0.v, undo: s1.undo - s0.undo, seen, v: s1.v };
  };
  const plain = await run(false, -1), fine = await run(true, -1);
  ok(plain.d > 0 && fine.d > 0 && fine.d < plain.d * 0.2, '⌥ drag moves the value a fraction of a plain drag', [plain.d, fine.d]);
  ok(plain.undo === 1 && fine.undo === 1, 'each drag is one undo step', [plain.undo, fine.undo]);
  const thru = await run(true, -0.04);
  const atRest = thru.seen.filter(v => v === 0).length;
  ok(thru.v > 0 && atRest <= 1, '⌥ drag runs through rest without the detent', { end: thru.v, atRest });
}

ok(!errors.length, 'no page errors', errors.slice(0, 3));
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\n${fails.length} FAIL` : '\nall ok');
process.exit(fails.length ? 1 : 0);
