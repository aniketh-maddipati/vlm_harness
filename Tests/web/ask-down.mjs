// The image match down (coordinator 2026-12-03: in Lumina Dev the SigLIP server had been down since a reboot and the first asks sat on
//   "looking for …" for 8 s). The line says so at once: "no image match running", and the ask settles so the next one runs.
//   - refused (nothing listening): the Mac answers the ask with nothing and says model false; the line says so in ≤ 1 s;
//   - hung (a server that takes the connection and never answers): the Mac's health check gives up in 1 s and says model false;
//     the line says so in ≤ 2.5 s, not after the ask's own timeout;
//   - the server up again: the same word is found.
//   node Tests/web/ask-down.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, tiff, Bridge } from './lib.mjs';

deadline('ask-down.mjs', 180);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const N = 6, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askd-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const names = Array.from({ length: N }, (_, i) => 'DSC0' + (5001 + i) + '.ARW'), rel = i => 'Shoot/' + names[i];
const p0 = await browser.newPage();
const jpegs = (await p0.evaluate(n => { const r = []; for (let i = 0; i < n; i++) { const c = document.createElement('canvas'); c.width = 640; c.height = 427; const x = c.getContext('2d');
  x.fillStyle = `hsl(${i * 53 % 360},40%,60%)`; x.fillRect(0, 0, 640, 427); r.push(c.toDataURL('image/jpeg', 0.9).split(',')[1]); } return r; }, N)).map(b => Buffer.from(b, 'base64')); await p0.close();
jpegs.forEach((j, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:11:01 14:' + String(10 + i) + ':00', jpeg: j })));

const bridge = new Bridge();
bridge.tags = {}; for (let i = 0; i < N; i++) bridge.tags[rel(i)] = { labels: ['outdoor', 'sky'], faces: 0, text: [] };
bridge.siglip = {}; for (let i = 0; i < N; i++) bridge.siglip[rel(i)] = { boats: i < 2 ? 0.4 : 0.001, kites: i === 4 ? 0.3 : 0.001, dogs: i === 5 ? 0.3 : 0.001 };
const { ctx, page, errors } = await open(browser, bridge, { ask: true, config: { loopback: false, signals: false } });
const L = (f, a) => page.evaluate(f, a);
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
await L(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(500);

const ask = async (q, want, limit, label) => {
  await page.keyboard.press('Escape'); await page.waitForTimeout(150); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  await page.keyboard.press('Slash'); await page.waitForTimeout(150); await page.keyboard.type(q, { delay: 10 });
  const t0 = Date.now(); await page.keyboard.press('Enter'); const said = []; let ms = null, s = null;
  while (Date.now() - t0 < limit + 3000) { s = await L(() => { const l = __lumina.logic(), a = l.state.ask || {}; return { why: a.why || '', note: a.done ? a.done.note : '', run: !!l._aRun, undo: l.state.undo.length }; });
    said.push(s.why); if (want.test(s.why + ' ' + s.note) && !s.run) { ms = Date.now() - t0; break; } await page.waitForTimeout(25); }
  console.log('     ' + label + ': ' + ms + ' ms');
  ok(ms != null && ms <= limit, label + ': the line says it in ≤ ' + limit + ' ms and the ask settles', { ms, said: [...new Set(said)].slice(0, 6), s });
  return s; };

bridge.matchDown = 'refused';
await ask('boats', /no image match running/, 1000, 'refused');
bridge.matchDown = 'hung';
await ask('kites', /no image match running/, 2500, 'hung');
bridge.matchDown = null; bridge.matchDownSeen = false; bridge.matchDownAt = 0;
await page.waitForTimeout(4200);   // a "none" is asked again after 4 s (askMatchOf)
const u = await L(() => __lumina.logic().state.undo.length);
const s = await ask('dogs', /\b1\b|shown/, 1500, 'up again');
ok(s && s.undo === u + 1, 'up again: the word is found and shown, one undo step', s);

ok(errors.length === 0, 'no page errors', errors);
await ctx.close(); await browser.close();
console.log(fails.length ? fails.length + ' FAIL' : 'all ok'); process.exit(fails.length ? 1 : 0);
