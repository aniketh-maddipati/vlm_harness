// The design's own ?selftest (lumina-selftest.js) in headless Chromium, as the probe runs it in WKWebView: every behaviour check
// passes. Its perf rows are printed, not gated (a shared CI box is no measure of a frame).
//   2026-12-03: "⏎ saves" failed in the app (2 tiles · 0 shown): off a card the Save strip is there before any save, and the check
//   pressed ⏎ only while there was no strip, so it never saved. It now presses ⏎ until the save runs (the first may only arm it).
//   node Tests/web/selftest.mjs
import { pw, open, deadline } from './lib.mjs';
deadline('selftest.mjs', 300);
const b = await pw.chromium.launch();
const { page, errors } = await open(b, null, { app: false, query: 'selftest' });
await page.waitForFunction(() => Array.isArray(window.luminaTestResults), null, { timeout: 240000 });
const r = await page.evaluate(() => window.luminaTestResults), perf = x => /^perf:/.test(x.n), bad = r.filter(x => !x.ok && !perf(x));
for (const x of r) console.log((x.ok ? 'ok   ' : perf(x) ? 'slow ' : 'FAIL ') + x.n + (x.d ? '  · ' + x.d : ''));
const save = r.find(x => /^⏎ saves/.test(x.n));
if (!save || !save.ok) bad.push(save || { n: '⏎ saves: missing' });
if (errors.length) { console.log('FAIL page errors', errors); bad.push({ n: 'page errors' }); }
await b.close();
console.log(bad.length ? `\n${bad.length} FAILED` : `\nall ok (${r.length - r.filter(x => !x.ok).length} / ${r.length})`); process.exit(bad.length ? 1 : 0);
