// Pick's first pass in a Release app (2026-12-03, graduated): the host sends signals: true, so plumbing keeps lumina.signals /
// lumina.query and the Mac's SetsSignals answers. Held here on the real page with plumbing.js and the Node bridge as Release
// (bridge.release: the Debug-only ops refuse): first pass measures every photo on the Mac, the tiles carry the Mac's words,
// S ranks a row by the Mac's subject focus, and no Debug-only op is called (no eyes pass, no model).
//   node Tests/web/signals-release.mjs [--shots <dir>]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, tiff, makeJpegs, Bridge } from './lib.mjs';
deadline('signals-release.mjs', 180);
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 500) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const N = 48, jpegs = await makeJpegs(browser, N);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-sigrel-')), dir = path.join(tmp, 'Walk'); fs.mkdirSync(dir, { recursive: true });
const hms = t => [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map(n => String(n).padStart(2, '0')).join(':');
const rels = [], grp = new Map(), sharpOf = {};
for (let i = 0; i < N; i++) { const name = 'DSC' + (40001 + i) + '.ARW', rel = 'Walk/' + name, t = 10 * 3600 + (i < 5 ? i * 3 : 60 + i * 20);
  fs.writeFileSync(path.join(dir, name), tiff({ date: '2026:06:21 ' + hms(t), jpeg: jpegs[i] })); rels.push(rel); grp.set(rel, i < 5 ? 'A' : 'S' + i); sharpOf[rel] = +(0.2 + ((i * 37) % 23) / 30).toFixed(3); }
const bridge = new Bridge(); bridge.release = true; bridge.sharpOf = sharpOf; bridge.nearOf = (a, b) => (grp.get(a) === grp.get(b) ? 0.2 : 0.9);
const { ctx, page, errors } = await open(browser, bridge, { size: [1440, 900], ask: true, config: { debug: false, loopback: false, signals: true } });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); });
await page.waitForTimeout(600);
const L = f => page.evaluate(f);
ok(await L(() => typeof window.lumina.signals === 'function' && typeof window.lumina.query === 'function'), 'Release host with signals: plumbing keeps lumina.signals and lumina.query');
ok(await L(() => typeof window.lumina.facesFill !== 'function' && !window.lumina.debug), 'the eyes pass stays Debug: no lumina.facesFill');
// first pass: every photo measured on the Mac, one at a time
ok(await L(() => window.luminaCanvas.mode('first')) === true, 'first pass turns on in Release');
const all = await page.waitForFunction(n => { const l = __lumina.logic(); return l.data.order.every(id => window.luminaCanvas.judged(id) !== undefined); }, N, { timeout: 20000 }).then(() => true, () => false);
ok(all && (bridge.signalAsks || []).length >= N, 'first pass: every photo measured by the Mac (lumina.signals)', (bridge.signalAsks || []).length);
const js = await L(() => __lumina.logic().data.order.map(id => { const j = window.luminaCanvas.judged(id); return j && j.s; }));
ok(js.every(s => typeof s === 'number'), 'every verdict carries the Mac\'s subject sharpness', js.slice(0, 6));
// the tiles carry the Mac's words (marked for focus, as the ask line's "in focus" does): "subject soft" is the Mac's judgement, the page alone says sharp / soft
ok(await L(() => window.luminaCanvas.arrange({ mark: 'focus' })) === true, 'mark focus');
await page.waitForFunction(() => [...document.querySelectorAll('[data-row] [data-lumina="tile-chips"]')].some(n => /subject|face|sharpest|missed/.test(n.textContent)), null, { timeout: 6000 }).catch(() => {});
const words = await L(() => [...document.querySelectorAll('[data-row] [data-lumina="tile-chips"]')].map(n => n.textContent));
ok(words.length > 5 && words.some(w => /subject soft|face soft|focus missed|sharpest/.test(w)), 'tiles carry the Mac\'s words (judged on the subject, not the page\'s sharp / soft)', words.slice(0, 5));
if (shots) await page.screenshot({ path: path.join(shots, 'signals-release.png') });
await L(() => window.luminaCanvas.reset()); await L(() => window.luminaCanvas.mode(null)); await page.waitForTimeout(400);
// S on a row: ranked by the Mac's subject focus (every photo of the row is measured)
const r = await L(async () => { const l = __lumina.logic(), R = l.data.R, ri = R.reduce((b, r, i) => (r.ids.length > R[b].ids.length ? i : b), 0); l.go(R[ri].ids[0]); await new Promise(r => setTimeout(r, 200));
  l.orderStep(1); await new Promise(r => setTimeout(r, 500)); const o = (l.state.ord || {})[R[ri].ids[0]]; return { n: R[ri].ids.length, by: o && o.by, ids: o ? o.ids : null, f: o ? o.ids.map(id => l.focusN(l.data.byId[id])) : null }; });
ok(r.by === 'sharp' && r.n > 2 && Array.isArray(r.f) && r.f.every(v => v != null) && r.f.every((v, k) => k === 0 || r.f[k - 1] >= v), 'S: the row runs sharpest first by the Mac\'s focus', r);
ok(!(bridge.refused || []).length && !(bridge.fillAsks || []).length, 'no Debug-only op was called', bridge.refused);
ok(!errors.length, 'no page errors', errors);
await ctx.close(); await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\n${fails.length} FAIL` : '\nall ok'); process.exit(fails.length ? 1 : 0);
