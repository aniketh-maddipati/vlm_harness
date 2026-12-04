// The Photos / Video switch (Debug; owner 2026-12-03: "if videos are already open then of course stay on sort or edit or the current
// page you left off on"). Driven the way SetsWindowController.switchPage drives it: __lumina.closeShoot({ keepView: true }), the window
// loads Skim's page, then Pick's again, and reopens the shoot (here: the Node bridge's openFolder). Pick comes back on the same step,
// photo, large view and scroll; no landing on the way; switchBack() says 'waiting' until it is put back, then 'done'.
// The switch itself is the steps' control: a track and a pill that slides to the other side before the window changes page.
//   node Tests/web/side-switch.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, open, LOGIC, deadline, Bridge, makeBigJpegs, makeBigShoot, ORIGIN, PAGE } from './lib.mjs';

deadline('side-switch.mjs', 240);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 500) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-side-')), dir = path.join(tmp, 'Trip');
makeBigShoot(dir, await makeBigJpegs(browser, 6), 160);
const bridge = new Bridge(tmp);
const { page, errors } = await open(browser, bridge, { app: true, size: [1200, 720] });
await page.addInitScript(`try{ localStorage.setItem('lumina-v4-toured','1'); }catch(_){}`);   // a Mac that has seen the tour
await page.addInitScript(`window.luminaSwitch = { current: /Lumina Skim /.test(decodeURIComponent(location.pathname)) ? 'video' : 'photos', go: to => { window.__went = to; } };`);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
const logic = async () => { await page.waitForFunction(() => window.__lumina && __lumina.logic() && __lumina.logic().__luminaPlumbed, null, { timeout: 30000 }); await page.evaluate(`window.__l = ${LOGIC}`); };
await page.reload(); await logic();   // the switch script is there from the start, as in a Debug build
bridge.pending = dir; bridge.kick();
await page.waitForFunction(() => __l().data.order.length === 160 && !__l().state.realLoad, null, { timeout: 30000 });
await L(() => { const l = __l(); l.setState({ tour: null, glance: false }); if (l.state.view !== 'cull') l.setView('cull', true); }); await wait(600);

// the control: one family with the steps (track, sliding pill, the same font size)
const look = await L(() => { const a = document.querySelector('[data-lumina="sides"]'), b = document.querySelector('[data-lumina="steps"]'), pill = document.querySelector('[data-lumina="sides-pill"]'), cs = n => getComputedStyle(n);
  return a && b && pill ? { track: cs(a).backgroundColor === cs(b).backgroundColor && cs(a).borderRadius === cs(b).borderRadius, font: cs(a.querySelector('[role=tab]')).fontSize === cs(b.querySelector('[role=tab]')).fontSize, pill: cs(pill).backgroundColor, tr: cs(pill).transitionProperty, sel: [...a.querySelectorAll('[role=tab]')].map(n => n.getAttribute('aria-selected')).join(',') } : null; });
ok(look && look.track && look.font && look.pill === 'rgb(91, 88, 84)' && /transform/.test(look.tr) && look.sel === 'true,false', 'the switch is the steps\' control: same track and type, a pill that slides, Photos on', look);

const where = () => L(() => { const l = __l(), s = l.state, el = l.scrollRef.current, E = window.luminaState && window.luminaState.__owner;
  return { view: s.view, cur: (l.data.byId[s.cur] || {}).file || null, large: !!s.large, top: el ? Math.round(el.scrollTop) : null, edit: s.view === 'edit' && E && E.state ? (l.data.byId[E.state.cur] || {}).file || E.state.cur : null }; });
const away = async () => {
  await L(() => __lumina.closeShoot({ keepView: true }));   // what switchPage does before the window loads Skim
  await page.goto(ORIGIN + '/' + encodeURIComponent('Lumina Skim v3.dc.html')); await wait(800);
  const sk = await L(() => { const n = document.querySelector('[data-lumina="side-video"]'); return n && n.getAttribute('aria-selected'); });
  await page.goto(ORIGIN + '/' + encodeURIComponent(PAGE)); await logic();
  const s = await L(() => ({ land: !!document.querySelector('[data-lumina="landing"]'), back: __lumina.switchBack() }));
  bridge.pending = dir; bridge.kick();   // SetsWindowController.reopen(id)
  const t0 = Date.now();
  await page.waitForFunction(() => __lumina.switchBack() === 'done', null, { timeout: 15000 }).catch(() => {});
  await wait(400);
  return { skim: sk, ...s, ms: Date.now() - t0 };
};

// Sort: a photo far down, the grid scrolled to it
await L(() => { const l = __l(); l.setState({ cur: l.data.order[118] }); }); await wait(300);
await L(() => { const l = __l(), el = l.scrollRef.current; el.scrollTop = Math.round(el.scrollHeight * 0.55); }); await wait(500);
let b = await where();
ok(b.view === 'cull' && b.top > 300 && b.cur, 'Sort, scrolled down, a photo far into the shoot', b);
let r = await away(), a = await where();
ok(r.skim === 'true', 'the window went to Video (Skim\'s switch on Video)', r);
ok(!r.land && r.back === 'waiting', 'back on Photos: no landing, the kept view waits for its shoot', r);
ok(a.view === 'cull' && a.cur === b.cur && Math.abs(a.top - b.top) <= 2 && !a.large, 'back in Sort: same photo, same scroll', [b, a, r.ms]);

// Sort's large view on that photo
await page.keyboard.press('Space'); await wait(500);
b = await where();
ok(b.large, 'the large view is open', b);
r = await away(); a = await where();
ok(a.view === 'cull' && a.large && a.cur === b.cur, 'back in the large view on the same photo', [b, a]);
await page.keyboard.press('Escape'); await wait(300);

// Edit on another photo
await L(() => { const l = __l(); l.setState({ cur: l.data.order[42] }); }); await wait(300);
await page.keyboard.press('Meta+Digit3'); await wait(1800);
b = await where();
ok(b.view === 'edit' && b.edit, 'Edit, on a photo', b);
r = await away(); await wait(1200); a = await where();
ok(a.view === 'edit' && a.edit === b.edit, 'back in Edit on the same photo', [b, a]);

// nothing open on Photos: the way back is Open (or its landing), nothing kept
await L(() => __lumina.closeShoot()); await wait(300);
await L(() => __lumina.closeShoot({ keepView: true }));
await page.goto(ORIGIN + '/' + encodeURIComponent(PAGE)); await logic();
ok(await L(() => __lumina.switchBack()) === 'idle' && await L(() => __l().state.view) === 'import', 'nothing was open: Photos comes back on Open, nothing waits', await L(() => [__lumina.switchBack(), __l().state.view]));

// the pill slides to Video before the window is asked to change page
await L(() => __l().setState({ landed: true })); await wait(200);
await page.click('[data-lumina="side-video"]');
await wait(60);
const mid = await L(() => ({ x: getComputedStyle(document.querySelector('[data-lumina="sides-pill"]')).transform, went: window.__went || null, sel: document.querySelector('[data-lumina="side-video"]').getAttribute('aria-selected') }));
await wait(400);
const went = await L(() => window.__went || null);
ok(mid.sel === 'true' && mid.went === null && went === 'video', 'a click on Video: the pill moves first, then the window is asked to switch', [mid, went]);
ok(errors.length === 0, 'no page errors', errors.slice(0, 3));
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
