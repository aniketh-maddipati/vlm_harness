// The Mac's input devices on the Stills page (owner's ask 2026-12-02): keyboards of other layouts, input methods,
// Fn and media keys, a trackpad (pinch, smart zoom, swipe, force click), a mouse (⌃-wheel, coarse wheels, line
// deltas, middle, right, back and forward buttons), a pen (Wacom, Sidecar), and a screen of another pixel ratio.
// One gesture per move: a pinch and a ⌃-wheel zoom the same way; the back button is esc.
// The real page with plumbing.js and the Node stand-in for SetsBridge (app mode), and the page alone (a tab).
//   node Tests/web/inputs.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, LOGIC, deadline, makeJpegs, makeShoot, Bridge } from './lib.mjs';

deadline('inputs.mjs', 300);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };

const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-inputs-')), dir = path.join(tmp, '2026-09-01'), jpegs = await makeJpegs(browser, 12);
makeShoot(dir, jpegs);
const bridge = new Bridge(); bridge.renderJpeg = jpegs[3];
const { ctx, page, errors } = await open(browser, bridge, { prefs: { rating: 4, adv: true, tsz: 1, enter: true, editIntro: true }, size: [1440, 900], ask: true });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(() => { const l = __lumina.logic(); return !!(l.real && l.real.length && !l.state.realLoad && l.state.realInfo); }, null, { timeout: 30000 });
await page.evaluate(`window.__l = ${LOGIC}`);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
await L(() => { const l = __l(); if (l.tourEnd) l.tourEnd(); l.setState({ gram: null, tour: null, glance: false }); l.setView('cull'); }); await wait(600);
const cdp = await ctx.newCDPSession(page);
// A key as a keyboard of another layout sends it: `key` is what the key says, `code` where it sits (US QWERTY names).
const press = async (key, code, { shift, alt, meta, ms = 250 } = {}) => {
  const modifiers = (alt ? 1 : 0) | (meta ? 4 : 0) | (shift ? 8 : 0), text = key.length === 1 && !meta ? key : undefined;
  const vk = /^[a-z]$/i.test(key) ? key.toUpperCase().charCodeAt(0) : { '-': 189, '+': 187, '=': 187 }[key];
  await cdp.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code, text, unmodifiedText: text, modifiers, windowsVirtualKeyCode: vk });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers, windowsVirtualKeyCode: vk });
  await wait(ms);
};
const st = () => L(() => { const l = __l(), s = l.state, E = window.luminaState && window.luminaState.__owner;
  return { view: s.view, cur: s.cur, large: !!s.large, tsz: s.tsz, zl: s.zl || 1, undo: s.undo.length, ask: s.ask ? (s.ask.q || '') : null, marks: JSON.stringify(s.marks || {}), sel: Object.keys(s.sel || {}).length,
    ev: E && E.p() ? E.val('ev') : null, zm: E ? (E.state.zm || 1) : null }; });
const grid = () => L(() => { const el = __l().scrollRef.current, t = el && el.querySelector('[data-tile]'), r = t && t.getBoundingClientRect(); return t ? { id: t.dataset.tile, x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; });
const home = async () => { await L(() => { const l = __l(); l.setState({ large: false, zoom: false, zl: 1, zx: 0, zy: 0, ask: null }); if (l.state.view !== 'cull') l.setView('cull'); }); await wait(700); };

// ——— keyboards: a letter follows what the key says, wherever it sits
const kc = await L(() => { const K = __l().constructor.kcode || (e => e.code), T = [
  ['AZERTY a', { key: 'a', code: 'KeyQ' }, 'KeyA'], ['AZERTY q', { key: 'q', code: 'KeyA' }, 'KeyQ'], ['AZERTY m', { key: 'm', code: 'Semicolon' }, 'KeyM'],
  ['QWERTZ z', { key: 'z', code: 'KeyY' }, 'KeyZ'], ['QWERTZ +', { key: '+', code: 'BracketRight' }, 'Equal'], ['QWERTZ -', { key: '-', code: 'Slash' }, 'Minus'],
  ['Dvorak k', { key: 'k', code: 'KeyV' }, 'KeyK'], ['Dvorak E (shift)', { key: 'E', code: 'KeyD', shiftKey: true }, 'KeyE'], ['Dvorak c', { key: 'c', code: 'KeyI' }, 'KeyC'],
  ['AZERTY & (top-row 1)', { key: '&', code: 'Digit1' }, 'Digit1'], ['AZERTY shift 1', { key: '1', code: 'Digit1', shiftKey: true }, 'Digit1'],
  ['US ⌥S = ß', { key: 'ß', code: 'KeyS', altKey: true }, 'KeyS'], ['US ⌥E dead key', { key: 'Dead', code: 'KeyE', altKey: true }, 'KeyE'],
  ['Russian л', { key: 'л', code: 'KeyK' }, 'KeyK'], ['keypad 1', { key: '1', code: 'Numpad1' }, 'Numpad1'], ['keypad -', { key: '-', code: 'NumpadSubtract' }, 'NumpadSubtract'],
  ['mid-composition', { key: 'k', code: 'KeyV', isComposing: true }, 'KeyV'], ['Space', { key: ' ', code: 'Space' }, 'Space'], ['US K', { key: 'k', code: 'KeyK' }, 'KeyK']];
  return T.map(([n, e, want]) => [n, K(e), want]); });
for (const [n, got, want] of kc) ok(got === want, `layout: ${n} → ${want}`, got);

await press('ArrowRight', 'ArrowRight'); await press('ArrowRight', 'ArrowRight');
const g0 = await st();
await press('e', 'KeyD');                           // Dvorak: the key printed E sits where QWERTY has D
let s = await st();
ok(s.view === 'edit', 'Dvorak: the key printed E opens Edit (not QWERTY\'s D)', s);
await press('Escape', 'Escape', { ms: 900 });
s = await st();
ok(s.view === 'cull' && s.cur === g0.cur, 'Esc comes back to the grid on the same photo', s);
await L(() => __l().setState({ tsz: 5 })); await wait(700);
const z0 = (await st()).tsz;
await press('+', 'BracketRight', { shift: true }); // QWERTZ: + is its own key, right of Ü
s = await st();
ok(s.tsz === z0 + 1, 'QWERTZ: + zooms the grid in (not ] , which aims)', [z0, s.tsz]);
await press('-', 'Slash');                          // QWERTZ: − sits where US has /
s = await st();
ok(s.tsz === z0, 'QWERTZ: − zooms the grid out (not /, which opens the ask line)', [z0, s.tsz, s.ask]);
await press('e', 'KeyE');
ok((await st()).view === 'edit', 'US: E still opens Edit');
await press('Escape', 'Escape', { ms: 900 });

// ——— Fn and media keys change nothing
const before = await st();
for (const [k, c] of [['F1', 'F1'], ['F5', 'F5'], ['F11', 'F11'], ['F12', 'F12'], ['MediaPlayPause', 'MediaPlayPause'], ['AudioVolumeUp', 'AudioVolumeUp'], ['AudioVolumeMute', 'AudioVolumeMute'],
  ['MediaTrackNext', 'MediaTrackNext'], ['BrightnessUp', ''], ['Eject', ''], ['Fn', 'Fn'], ['CapsLock', 'CapsLock'], ['Unidentified', '']]) await press(k, c, { ms: 60 });
await wait(300);
const after = await st();
ok(JSON.stringify(before) === JSON.stringify(after), 'Fn, F-keys, media, Eject, Caps Lock: nothing in Pick changes', [before, after]);

// ——— input methods: a key that is part of a composition is the input method's
let gos = 0;
await L(() => { const l = __l(); l.__go = l.askGo; l.askGo = function () { window.__gos = (window.__gos || 0) + 1; }; l.askOpen(); }); await wait(300);
const askEl = await L(() => !!__l().askRef.current);
ok(askEl, 'the ask line opens');
const askKey = (init, code229) => L(([init, code229]) => { const el = __l().askRef.current; el.focus(); const ev = new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, init)); if (code229) Object.defineProperty(ev, 'keyCode', { value: 229 }); el.dispatchEvent(ev); return window.__gos || 0; }, [init, code229]);
await L(() => __l().askType('ねこ')); await wait(100);
gos = await askKey({ key: 'Enter', code: 'Enter', isComposing: true });
ok(gos === 0, 'IME: ⏎ that ends a kana composition does not run the ask line', gos);
gos = await askKey({ key: 'Enter', code: 'Enter' }, true);
ok(gos === 0, 'IME (WebKit): ⏎ with keyCode 229 after compositionend does not run it either', gos);
const asked = await st();
ok(asked.ask === 'ねこ', 'IME: the composed text stays on the line', asked.ask);
gos = await askKey({ key: 'Enter', code: 'Enter' });
ok(gos === 1, 'the next ⏎ runs it', gos);
await L(() => { const l = __l(); l.askGo = l.__go; l.setState({ ask: null }); document.activeElement && document.activeElement.blur && document.activeElement.blur(); }); await wait(300);
const b2 = await st();
await L(() => { const ev = new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', isComposing: true, bubbles: true, cancelable: true }); document.body.dispatchEvent(ev); }); await wait(300);
ok((await st()).marks === b2.marks && (await st()).undo === b2.undo, 'IME: a composing key in the grid keeps nothing');

// ——— trackpad pinch and the mouse's ⌃-wheel: the same zoom (the app's own path, not Chromium's)
const wheel = (o, at) => L(([o, at]) => { const el = __l().scrollRef.current, r = el.getBoundingClientRect(), x = at ? at.x : r.left + r.width / 2, y = at ? at.y : r.top + r.height / 2;
  const t = document.elementFromPoint(x, y) || el; const ev = new WheelEvent('wheel', Object.assign({ bubbles: true, cancelable: true, clientX: x, clientY: y }, o)); t.dispatchEvent(ev); return ev.defaultPrevented; }, [o, at]);
const gest = (type, scale) => L(([type, scale]) => { const el = __l().scrollRef.current, r = el.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) || el;
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }); Object.defineProperty(ev, 'scale', { value: scale }); t.dispatchEvent(ev); }, [type, scale]);
ok(await L(() => !!(window.lumina && window.lumina.app)), 'this run is the app (window.lumina.app)');
await home(); await L(() => __l().setState({ tsz: 4 })); await wait(700);
// a grid step is a number of columns (sizes that lay out as many per row are passed over): where k steps from tsz 4 land
const stepsFrom = async (t, d, k) => { await L(t => __l().setState({ tsz: t }), t); await wait(300); for (let i = 0; i < k; i++) { await L(d => __l().size(d), d); await wait(300); } const r = (await st()).tsz; await L(t => __l().setState({ tsz: t }), t); await wait(500); return r; };
const in2 = await stepsFrom(4, 1, 2), in1 = await stepsFrom(4, 1, 1);
await gest('gesturestart', 1); // the photos grow as far as the fingers spread (sort-pinch.mjs), so two sizes take the two sizes' ratio, not a fixed nudge each
const two = await L(([a, b]) => { const l = __l(); return Math.log(l.gzW(b) / l.gzW(a)); }, [4, in2]), half = Math.round(two / 2 * 100);
await gest('gesturechange', Math.exp(half / 100)); await wait(60); await gest('gesturechange', Math.exp(half / 50)); await wait(60); await gest('gestureend', Math.exp(half / 50)); await wait(400);
const zPinch = (await st()).tsz;
ok(zPinch === in2 && in2 > in1 && in1 > 4, 'pinch (WebKit gesture events): two steps in', [zPinch, in1, in2]);
await L(() => __l().setState({ tsz: 4 })); await wait(700);
const spin = async d => { for (let i = 0; i < 8; i++) { await wheel({ ctrlKey: true, deltaY: d * half / 4 }); await wait(16); } await wait(500); };
await spin(-1);
const zWheel = (await st()).tsz;
ok(zWheel === zPinch, 'the app: ⌃-wheel zooms the grid the same as the pinch (was ignored in the app)', [zPinch, zWheel]);
await spin(1);
{ const per = () => L(() => __l().layout().per), back = await per(); await L(() => __l().setState({ tsz: 4 })); await wait(400); const p4 = await per();
  ok(back === p4, '⌃-wheel the other way zooms back out (to the same columns)', [back, p4]); }
// pinching out below the home size widens the time breaks with it (rows only merge); Reset zoom takes both back
{ const tb = () => L(() => { const l = __l(); return { n: l.data.order.length, tsz: l.state.tsz, per: l.layout().per, td: l.td(), rows: l.data.R.length, auto: l.tdAuto() }; });
  await L(() => __l().zoomReset()); await wait(400); const h = await tb();
  for (let i = 0; i < 3; i++) { await wheel({ ctrlKey: true, deltaY: 12 }); await wait(60); await wheel({ ctrlKey: true, deltaY: 12 }); await wait(400); }
  const z = await tb();
  if (await L(() => __l().data.order.length <= 40)) ok(z.tsz === h.tsz && z.per === h.per, 'a small shoot laid flat: ⌃-wheel out past the smallest columns changes nothing (no step without a change)', [h, z]);
  else ok(z.per > h.per && z.auto && z.td <= h.td && z.rows <= h.rows, '⌃-wheel out below home: smaller tiles, the time breaks follow (rows only merge)', [h, z]);
  await L(() => __l().zoomReset()); await wait(400); const r = await tb();
  ok(r.tsz === h.tsz && r.td === h.td && r.rows === h.rows, 'Reset zoom: the home size and its rows', [h, r]);
  await L(() => __l().setState({ tsz: 4 })); await wait(500); }
await gest('gesturestart', 1); const pre = (await st()).tsz;
await wheel({ ctrlKey: true, deltaY: -12 }); await wait(300); await gest('gestureend', 1);
ok((await st()).tsz === pre, 'a ⌃-wheel during a WebKit pinch is the same pinch: not counted twice', [pre, (await st()).tsz]);
await wait(300); await L(() => __l().setState({ tsz: 4 })); await wait(700);
await wheel({ ctrlKey: true, deltaY: -100 }); await wait(400);
ok((await st()).tsz === in1, 'a coarse wheel (Logitech-style, 100 px a notch): one notch is one step', [(await st()).tsz, in1]);
await wheel({ ctrlKey: true, deltaY: -3, deltaMode: 1 }); await wait(400);
ok((await st()).tsz === in2, 'a wheel in lines (deltaMode 1): one notch is one step', [(await st()).tsz, in2]);
await home();
await L(() => __l().setState({ large: true, zl: 1 })); await wait(700);
await wheel({ ctrlKey: true, deltaY: -100 }); await wait(300);
const zl1 = (await st()).zl;
ok(zl1 > 1 && zl1 <= 1.5, 'the open photo: one coarse ⌃-wheel notch zooms one step, not ×2.7', zl1);
await home();

// ——— two-finger / Magic Mouse horizontal swipe and force click, in the app
await L(() => __l().setState({ large: true, zl: 1 })); await wait(800);
let c0 = (await st()).cur;
for (let i = 0; i < 4; i++) { await wheel({ deltaX: 12 }); await wait(16); }
await wait(300);
ok((await st()).cur !== c0, 'the app: a horizontal swipe on the open photo steps to the next (was ignored in the app)', [c0, (await st()).cur]);
c0 = (await st()).cur; await wait(700);
await wheel({ deltaX: 3, deltaMode: 1 }); await wait(300);
ok((await st()).cur !== c0, 'a horizontal wheel in lines (a tilt wheel) steps once per notch', [c0, (await st()).cur]);
await home();
const t1 = await grid();
await L(t => { const el = document.elementFromPoint(t.x, t.y); el.dispatchEvent(new MouseEvent('webkitmouseforcedown', { bubbles: true, clientX: t.x, clientY: t.y })); }, t1); await wait(400);
s = await st();
ok(s.large && s.cur === t1.id, 'the app: force click on a tile opens it while pressed (was ignored in the app)', [s, t1.id]);
await L(() => window.dispatchEvent(new MouseEvent('webkitmouseforceup', { bubbles: true }))); await wait(400);
ok(!(await st()).large, 'letting go goes back to the grid');
await home();

// ——— smart zoom (two-finger double tap, from the Mac) = a double-click where the pointer is
const t2 = await grid();
await page.mouse.move(t2.x, t2.y); await wait(100);
await L(() => window.luminaGesture('smart')); await wait(500);
s = await st();
ok(s.large && s.cur === t2.id, 'smart zoom on a tile opens it, as a double-click does', [s, t2.id]);

// ——— the mouse's back button (from the Mac) = esc; buttons 3 and 4 never reach the page as clicks
await L(() => window.luminaGesture('back')); await wait(500);
ok(!(await st()).large, 'back button on the open photo goes back to the grid, as esc does');
await press('e', 'KeyE', { ms: 1200 });
ok((await st()).view === 'edit', 'in Edit');
await L(() => window.luminaGesture('back')); await wait(900);
ok((await st()).view === 'cull', 'back button in Edit comes back to Pick, as esc does', (await st()).view);
await home();
const btn = (b, type) => L(([b, type, t]) => { const el = document.elementFromPoint(t.x, t.y); const ev = new MouseEvent(type, { bubbles: true, cancelable: true, button: b, clientX: t.x, clientY: t.y }); el.dispatchEvent(ev); return ev.defaultPrevented; }, [b, type, t2]);
await L(() => __l().setState({ large: true })); await wait(500);
const pd = [await btn(3, 'mousedown'), await btn(3, 'mouseup'), await btn(4, 'mousedown'), await btn(4, 'mouseup')];
await wait(300);
ok(pd.every(Boolean), 'buttons 3 and 4: the page keeps them (no history navigation)', pd);
ok((await st()).large, 'the app: button 3 as the page sees it does nothing (the Mac sends back, once)');
await home();
const m0 = await st();
await page.mouse.click(t2.x, t2.y, { button: 'middle' }); await wait(400);
const m1 = await st();
ok(m1.cur === m0.cur && !m1.large && m1.marks === m0.marks && m1.sel === m0.sel, 'middle click on a tile changes nothing', [m0, m1]);
await page.mouse.click(t2.x, t2.y, { button: 'right' }); await wait(300); await page.keyboard.press('Escape'); await wait(300);
const m2 = await st();
ok(m2.marks === m0.marks && !m2.large && m2.view === 'cull', 'right click on a tile keeps nothing and opens nothing', [m0, m2]);

// ——— pen: a pen resting on a slider is not a long press; pressure changes nothing
await press('e', 'KeyE', { ms: 1500 });
const ptr = (type, o) => L(([type, o]) => { const el = document.querySelector('[data-slider="ev"]'), r = el.getBoundingClientRect();
  const ev = new PointerEvent(type, Object.assign({ bubbles: true, cancelable: true, pointerId: 7, isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }, o, { clientX: r.left + r.width / 2 + (o.dx || 0) }));
  (type === 'pointerdown' ? el : window).dispatchEvent(ev); }, [type, o]);
const setEv = v => L(v => { const E = window.luminaState.__owner; E.setVal('ev', v); }, v);
const evNow = async () => (await st()).ev;
await setEv(0.5); await wait(200);
await ptr('pointerdown', { pointerType: 'pen', pressure: 0.3 }); await wait(750); await ptr('pointerup', { pointerType: 'pen', pressure: 0 }); await wait(200);
ok(Math.abs((await evNow()) - 0.5) < 1e-6, 'pen: resting on the slider 0.75 s before moving leaves it at +0.50 (was a long-press reset)', await evNow());
await ptr('pointerdown', { pointerType: 'touch', pressure: 0.5 }); await wait(750); await ptr('pointerup', { pointerType: 'touch', pressure: 0 }); await wait(200);
ok(Math.abs(await evNow()) < 1e-6, 'touch: a long press still resets (unchanged)', await evNow());
const drag = async (type, pressures) => { await setEv(0); await wait(150); await ptr('pointerdown', { pointerType: type, pressure: pressures[0] });
  for (let i = 1; i <= 6; i++) { await ptr('pointermove', { pointerType: type, pressure: pressures[i % pressures.length], dx: i * 10 }); await wait(16); }
  await ptr('pointerup', { pointerType: type, pressure: 0, dx: 60 }); await wait(250); return evNow(); };
const vMouse = await drag('mouse', [0.5]), vPen = await drag('pen', [0.1, 0.9, 0.3, 1, 0.05, 0.6, 0.4]);
ok(vMouse > 0 && Math.abs(vPen - vMouse) < 0.02, 'pen: a drag of the same length moves the slider as far as the mouse does, whatever the pressure', [vMouse, vPen]);
await setEv(0);

// ——— Edit: one coarse ⌃-wheel notch is one zoom step
const cv = await L(() => { const el = document.querySelector('[data-lumina="canvas"]'), r = el && el.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; });
ok(!!cv, 'the Edit canvas is there');
const zm0 = (await st()).zm;
await L(c => { const el = document.elementFromPoint(c.x, c.y); el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -100, clientX: c.x, clientY: c.y })); }, cv); await wait(400);
const zm1 = (await st()).zm;
ok(zm1 > zm0 && zm1 <= zm0 * 1.5, 'Edit: one coarse ⌃-wheel notch zooms one step (was ×4.5)', [zm0, zm1]);

// ——— another screen: the canvas is laid out again at the new pixel ratio
const nLay = bridge.canvas.layouts.length;
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false }); await wait(800);
const lays = bridge.canvas.layouts.slice(nLay);
ok(lays.some(x => x.dpr === 2 && x.visible), 'moved to a 2× screen: canvasLayout again at dpr 2 (Chromium also fires resize here; a WebKit window moved between screens does not)', lays.map(x => [x.dpr, x.visible]));
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }); await wait(800);
ok(bridge.canvas.layouts.slice(nLay).some(x => x.dpr === 1 && x.visible), 'and back to 1× again', bridge.canvas.layouts.slice(nLay).map(x => x.dpr));
await cdp.send('Emulation.clearDeviceMetricsOverride');
await press('Escape', 'Escape', { ms: 900 });
ok(!errors.length, 'app: no page errors', errors);
await ctx.close();

// ——— a tab (the Stills web preview): the back button arrives as button 3; the page never leaves itself
{
  const { ctx, page, errors } = await open(browser, null, { app: false, size: [1440, 900] });
  await page.evaluate(`window.__l = ${LOGIC}`);
  await page.evaluate(() => { const l = __l(); if (l.tourEnd) l.tourEnd(); l.setState({ gram: null, tour: null, glance: false }); l.setView('cull'); }); await page.waitForTimeout(600);
  const ob = await page.evaluate(() => [getComputedStyle(document.documentElement).overscrollBehaviorX, getComputedStyle(document.body).overscrollBehaviorX]);
  ok(ob[0] === 'none' && ob[1] === 'none', 'tab: no swipe-back navigation or rubber band at the page\'s edges', ob);
  const us = await page.evaluate(() => ['[data-screen-label="1 Cull"]', '[data-tile] img'].map(q => { const e = document.querySelector(q); return e ? getComputedStyle(e).webkitUserSelect : null; }));
  ok(us.every(v => v === 'none'), 'a double-click on a tile selects nothing (WebKit reads -webkit-user-select only)', us);
  await page.evaluate(() => __l().setState({ large: true })); await page.waitForTimeout(500);
  const b = await page.evaluate(() => { const r = [], fire = (n, type) => { const ev = new MouseEvent(type, { bubbles: true, cancelable: true, button: n }); document.body.dispatchEvent(ev); r.push(ev.defaultPrevented); };
    fire(4, 'mousedown'); fire(4, 'mouseup'); fire(4, 'auxclick'); return r; });
  await page.waitForTimeout(300);
  ok(b.every(Boolean) && await page.evaluate(() => !!__l().state.large), 'tab: forward button is kept by the page and does nothing', b);
  await page.evaluate(() => { const fire = type => document.body.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 3 })); fire('mousedown'); fire('mouseup'); fire('auxclick'); }); await page.waitForTimeout(500);
  ok(await page.evaluate(() => !__l().state.large), 'tab: back button on the open photo goes back to the grid, once');
  ok(!errors.length, 'tab: no page errors', errors);
  await ctx.close();
}
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\n${fails.length} FAIL` : '\nall ok');
process.exit(fails.length ? 1 : 0);
