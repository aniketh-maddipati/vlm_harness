// Zoom to the answer (owner 2026-12-03: "not showing enough of the grid when something is asked to be done to whole, we need intelligent zoom out"), on the real
// Pick page with the ask line and a 60-photo shoot over three hours: bands asked for at big tiles open zoomed out, from the top, every band's divider on screen,
// tiles no smaller than 140 px; esc gives back his zoom and his place; small tiles show overlays as a short badge, no boxes.
//   node Tests/web/bands-zoom.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';
deadline('bands-zoom.mjs', 240);
const fails = []; const ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (x !== undefined && !c ? '  ' + JSON.stringify(x) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch(), N = 60, J = await makeJpegs(browser, 8), p2 = n => String(n).padStart(2, '0');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-bz-')), dir = path.join(tmp, 'Shoot'); fs.mkdirSync(dir, { recursive: true });
for (let i = 0; i < N; i++) { const s = 14 * 3600 + i * 180; fs.writeFileSync(path.join(dir, 'DSC' + (10001 + i) + '.ARW'), tiff({ date: '2026:09:01 ' + p2(Math.floor(s / 3600)) + ':' + p2(Math.floor(s / 60) % 60) + ':00', jpeg: J[i % 8], pad: 8000 })); }
const b = new Bridge(); const { page } = await open(browser, b, { ask: true }); b.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(800);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
await L(() => { const l = __lumina.logic(); l.setState({ tsz: l.tszMax() - 1 }); }); await wait(500);
await L(() => { const el = __lumina.logic().scrollRef.current; el.scrollTop = 400; }); await wait(600);
const before = await L(() => ({ tsz: __lumina.logic().state.tsz, top: __lumina.logic().scrollRef.current.scrollTop }));
await L(() => { const O = __lumina.logic().data.order; window.luminaCanvas.arrange({ bands: [{ name: 'people', ids: O.filter((_, i) => i % 5 === 0) }, { name: 'street', ids: O.filter((_, i) => i % 7 === 1) }] }); }); await wait(700);
const zin = await L(() => { const l = __lumina.logic(), el = l.scrollRef.current, er = el.getBoundingClientRect(), D = [...document.querySelectorAll('[data-lumina="band-divider"]')].map(d => d.getBoundingClientRect()), T = [...document.querySelectorAll('[data-tile]')].map(t => t.getBoundingClientRect().width); return { tsz: l.state.tsz, top: el.scrollTop, divs: D.length, allIn: D.length === 3 && D.every(r => r.top >= er.top - 1 && r.bottom <= er.bottom + 1), minW: Math.round(Math.min(...T)) }; });
ok(zin.tsz < before.tsz && zin.top === 0, 'bands asked at big tiles: zoomed out, shown from the top', [before, zin]);
ok(zin.allIn && zin.minW >= 139, 'every band\'s divider on screen, tiles no smaller than 140 px', zin);
await L(() => { const l = __lumina.logic(); (l.real || []).forEach(p => { p.af = [0.5, 0.5]; }); l._afR = null; l.ovSet({ af: true, sc: true }, true); }); await wait(400);
const thin = await L(() => { const t = document.querySelector('[data-tile]'), w = t.getBoundingClientRect().width; return { w: Math.round(w), af: !!t.querySelector('[data-what="af"]') }; });
ok(thin.w >= 200 ? thin.af : !thin.af, 'overlays: boxes on tiles of 200 px or more, a badge only below', thin);
await L(() => { __lumina.logic().ovSet({ af: false, sc: false }, true); document.activeElement && document.activeElement.blur(); });
await page.keyboard.press('Escape'); await wait(600);
const back = await L(() => ({ tsz: __lumina.logic().state.tsz, top: __lumina.logic().scrollRef.current.scrollTop, cur: window.luminaCanvas.current() }));
ok(back.tsz === before.tsz && Math.abs(back.top - before.top) <= 2 && !back.cur, 'esc: his zoom and his place back', [before, back]);
fs.rmSync(tmp, { recursive: true, force: true }); await browser.close(); console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok'); process.exit(fails.length ? 1 : 0);
