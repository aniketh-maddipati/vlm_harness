// The first meaning ask after open, and after a page reload, with the image match's models cold (live-loop 47cd9865: "people
//   smiling" sat on "looking for “smiling”…" for 8 s after a reload; warm, 50–64 ms). Once a shoot is read plumbing asks the
//   Mac for the index (lumina.matchIndex after the read), and SetsAskMatch.warm loads and runs the models at .utility even when
//   the index is whole and no fill starts (the gap: SetsAskMatchTests.testAWholeIndexStillWarmsTheModelsForTheFirstAsk); here
//   the stub's load takes bridge.matchLoadMs from that ask. Held, in a Release-shaped app (no 4B index):
//   - the index is asked for once the shoot is read, before any ask;
//   - the first ask after the load settles in ≤ 1 s from ⏎ and never says "loading…";
//   - after a page reload (the Mac keeps its models, as SetsAskMatch does) the first ask settles in ≤ 1 s too.
//   node Tests/web/ask-warm.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, tiff, Bridge } from './lib.mjs';

deadline('ask-warm.mjs', 180);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const N = 6, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askw-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const names = Array.from({ length: N }, (_, i) => 'DSC0' + (4001 + i) + '.ARW'), rel = i => 'Shoot/' + names[i];
const p0 = await browser.newPage();
const jpegs = (await p0.evaluate(n => { const r = []; for (let i = 0; i < n; i++) { const c = document.createElement('canvas'); c.width = 640; c.height = 427; const x = c.getContext('2d');
  x.fillStyle = `hsl(${i * 53 % 360},40%,60%)`; x.fillRect(0, 0, 640, 427); for (let k = 0; k < 30; k++) { x.fillStyle = `hsl(${(k * 29 + i * 11) % 360},60%,${30 + k % 40}%)`; x.fillRect((k * 53 + i * 7) % 600, (k * 31) % 400, 10, 10); }
  r.push(c.toDataURL('image/jpeg', 0.9).split(',')[1]); } return r; }, N)).map(b => Buffer.from(b, 'base64')); await p0.close();
jpegs.forEach((j, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:11:01 14:' + String(10 + i) + ':00', jpeg: j })));

const bridge = new Bridge(); bridge.release = true;
bridge.tags = {}; for (let i = 0; i < N; i++) bridge.tags[rel(i)] = { labels: ['outdoor', 'sky'], faces: 0, text: [] };
bridge.siglip = {}; for (let i = 0; i < N; i++) bridge.siglip[rel(i)] = { boats: i < 2 ? 0.4 : 0.001, kites: i === 4 ? 0.3 : 0.001 };
bridge.matchLoadMs = 2500;   // a cold load (8 s live), from the first ask for the index
const { ctx, page, errors } = await open(browser, bridge, { ask: true, config: { loopback: false, signals: false } });
const L = (f, a) => page.evaluate(f, a);
const read = async () => { await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
  await L(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); };
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder()); await read();
const tRead = Date.now();
await page.waitForTimeout(300);
ok((bridge.siglipAsks || []).length >= 1 && !(bridge.matchAsks || []).length, 'the shoot read: its index is asked for before any ask (the warm-up)', { siglip: (bridge.siglipAsks || []).length, match: (bridge.matchAsks || []).length });

const shown = () => L(() => { const c = window.luminaCanvas, v = c && c.state ? c.state() : null; return v ? v.shown : null; });
const first = async (q, n, label) => {
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  await page.keyboard.press('Slash'); await page.waitForTimeout(150); await page.keyboard.type(q, { delay: 10 });
  const said = [];
  const t0 = Date.now(); await page.keyboard.press('Enter');
  let ms = null; while (Date.now() - t0 < 6000) { said.push(await L(() => { const s = __lumina.logic().state.ask; return s ? (s.why || '') + ' | ' + (s.done ? s.done.report || '' : '') : ''; }));
    if (await shown() === n) { ms = Date.now() - t0; break; } await page.waitForTimeout(25); }
  console.log('     ' + label + ': ⏎ → ' + n + ' shown in ' + ms + ' ms');
  ok(ms != null && ms <= 1000, label + ': settles in ≤ 1 s from ⏎', { ms, said: [...new Set(said)].slice(0, 6) });
  ok(!said.some(x => /loading…|waking/.test(x)), label + ': never "loading…"', [...new Set(said)]);
  await L(() => __lumina.logic().undo()); await page.waitForTimeout(300);
  return ms; };

// idle after open while the Mac warms (2.5 s here), then the first ask
await page.waitForTimeout(Math.max(0, 2500 + 400 - (Date.now() - tRead)));
const m1 = await first('boats', 2, 'the first ask after open');
// a page reload: the Mac keeps its models (the actor outlives the page); the page asks for the index again and the first ask is warm
await page.reload(); await page.waitForFunction(() => window.__lumina && __lumina.logic && __lumina.logic(), null, { timeout: 30000 });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder()); await read(); await page.waitForTimeout(400);
const m2 = await first('kites', 1, 'the first ask after a reload');
console.log('     first ask: open ' + m1 + ' ms · reload ' + m2 + ' ms');

ok(errors.length === 0, 'no page errors', errors);
await ctx.close(); await browser.close();
console.log(fails.length ? fails.length + ' FAIL' : 'all ok'); process.exit(fails.length ? 1 : 0);
