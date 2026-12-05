// Enter and leave an arrangement (owner 2026-12-03: "a little more polish in the temp view rendering and animation"), on the real Pick page, 9 photos:
//   entering bands and leaving them with esc keeps the same photo under the cursor at the same height; the slide is one move on the settle spring (lumina-motion.js, 320 ms) (no step
//   jumps), new tiles fade in; overlays an arrangement brings wait until it settles; with reduced motion nothing animates (an instant swap).
//   node Tests/web/view-motion.mjs
import { askSetup } from './ask-lib.mjs';
const { ok, start, finish } = await askSetup('view-motion.mjs', 240);
const { page, L, key, wait } = await start(true, {});
await wait(1000);
const ids = await L(() => { const d = __lumina.logic().data; return d.order.slice().sort((a, b) => d.byId[a].file.localeCompare(d.byId[b].file)); });
const P = [2, 5, 8].map(i => ids[i]);
const under = () => L(() => { const l = __lumina.logic(), el = l.scrollRef.current, er = el.getBoundingClientRect(), c = l.curCell(), n = c && document.querySelector('[data-tile="' + c.id + '"]'); return { cur: l.state.cur, y: n ? Math.round(n.getBoundingClientRect().top - er.top) : null }; });
const anims = () => L(() => document.getAnimations().filter(a => a.effect && a.effect.target && (a.effect.target.matches('[data-tile],[data-lumina="row"]'))).map(a => ({ ms: a.effect.getTiming().duration, ease: a.effect.getTiming().easing })));

// 1. the slide: one move on the settle spring (a tall window, the cursor on the first photo)
await L(id => __lumina.logic().setState({ cur: id, open: null }), ids[0]); await wait(300);
await L(P => window.luminaCanvas.arrange({ bands: [{ name: 'people', ids: P }] }), P); const A = await anims(); await wait(450);
const SET = await page.evaluate(() => window.LuminaMotion.ms({ spring: 'settle' }));
ok(A.length > 0 && A.every(a => a.ms === SET && /^linear\(/.test(a.ease)), 'one slide on the settle spring (' + SET + ' ms, rows and tiles together)', A.slice(0, 4));
await L(() => window.luminaCanvas.reset()); await wait(400);
// …and the cursor's photo stays where it is through enter and esc (a short window, so the grid scrolls)
await page.setViewportSize({ width: 900, height: 380 }); await wait(400);
await L(id => { const l = __lumina.logic(); l.setState({ cur: id, open: null }); }, ids[4]); await wait(500);
await L(id => { const l = __lumina.logic(), el = l.scrollRef.current, n = document.querySelector('[data-tile="' + id + '"]'); if (el && n) el.scrollTop += n.getBoundingClientRect().top - el.getBoundingClientRect().top - 40; }, ids[4]); await wait(400);
const u0 = await under();
await L(P => window.luminaCanvas.arrange({ bands: [{ name: 'people', ids: P }] }), P);
await wait(450); const u1 = await under();
ok(u1.cur === u0.cur && u0.y != null && Math.abs(u1.y - u0.y) <= 2, 'entering: the same photo under the cursor, at the same height', [u0, u1]);
await L(() => document.activeElement && document.activeElement.blur()); await key('Escape', 450); const u2 = await under();
ok(u2.cur === u0.cur && Math.abs(u2.y - u0.y) <= 2 && !(await L(() => window.luminaCanvas.current())), 'esc: home again, the same photo where it was', [u0, u2]);

// 2. overlays an arrangement brings wait for the slide; the keys' own toggles show at once
await page.setViewportSize({ width: 1440, height: 900 }); await wait(400);   /* tiles of 200 px or more draw overlay boxes */
await L(ids => { const l = __lumina.logic(); (l.real || []).forEach(p => { if (ids.some(id => l.data.byId[id].path === p.path)) p.af = [0.5, 0.4]; }); l._afR = null; }, ids);
await L(P => window.luminaCanvas.arrange({ bands: [{ name: 'people', ids: P }], ov: { af: true } }), P); await wait(60);
const dl = await L(() => { const n = document.querySelector('[data-lumina="tile-flaws"]'); return n ? n.style.animation || getComputedStyle(n).animationDelay : null; });
ok(new RegExp('(^|\\s)(' + SET + 'ms|' + SET / 1000 + 's)(\\s|$)').test(String(dl)), 'overlays brought by the arrangement fade in after its slide settles (' + SET + ' ms)', dl);
await key('i', 200); await key('i', 200);
const dl2 = await L(() => { const n = document.querySelector('[data-lumina="tile-flaws"]'); return n ? getComputedStyle(n).animationDelay : null; });
ok(dl2 === '0s', 'I toggled by hand: shown at once', dl2);
await L(() => { const l = __lumina.logic(); l.ovSet({ af: false, sub: false, sc: false }, true); window.luminaCanvas.reset(); }); await wait(400);

// 3. reduced motion: an instant swap
await page.emulateMedia({ reducedMotion: 'reduce' }); await L(() => { __lumina.logic()._rm = true; }); await wait(200);
await L(P => window.luminaCanvas.arrange({ bands: [{ name: 'people', ids: P }] }), P); const A2 = await anims();
ok(A2.every(a => a.ms <= 1), 'with reduced motion nothing slides (an instant swap)', A2.slice(0, 3));
await L(() => { __lumina.logic()._rm = false; window.luminaCanvas.reset(); }); await page.emulateMedia({ reducedMotion: 'no-preference' });
await finish();
