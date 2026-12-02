// Wide search in Pick (Debug builds): lumina.matchIndex() / lumina.match({content, look, without, rel, ids}) → SigLIP 2 on the Mac.
//   The index is asked for once the shoot is read, for every photo by preview; match sends the content phrase, its looks,
//   without, rel and the found check through as asked, defaults rel to the Mac's (absent), and passes the Mac's answer back.
//   No server (no bridge.siglip): matchIndex says model false and match resolves null.
//   node Tests/web/ask-match.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-match.mjs', 180);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const N = 5, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askm-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const names = Array.from({ length: N }, (_, i) => 'DSC0' + (2001 + i) + '.ARW'), rel = i => 'Shoot/' + names[i];
(await makeJpegs(browser, N)).forEach((j, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:11:01 20:' + String(10 + i) + ':00', jpeg: j })));

const bridge = new Bridge();
bridge.tags = {}; for (let i = 0; i < N; i++) bridge.tags[rel(i)] = { labels: ['automobile', 'street'], faces: 0, text: [] };   // Vision calls every street an automobile
const { ctx, page, errors } = await open(browser, bridge, { ask: true, query: 'debug' });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
await page.waitForTimeout(500);
const L = (f, a) => page.evaluate(f, a);

ok(await L(() => typeof window.lumina.match === 'function' && typeof window.lumina.matchIndex === 'function'), 'plumbing offers lumina.match and lumina.matchIndex');
ok((bridge.siglipAsks || []).length >= 1 && bridge.siglipAsks[0].items.length === N && bridge.siglipAsks[0].items.every(q => q.p && 'o' in q && 'l' in q), 'the shoot read: its index is asked for, every photo by preview', (bridge.siglipAsks || [])[0]);
let ix = await L(() => window.lumina.matchIndex());
ok(ix && ix.model === false && ix.indexed === 0 && ix.total === N, 'no server: matchIndex says model false', ix);
ok(await L(() => window.lumina.match({ content: 'boats' })) === null, 'no server: match is null');

bridge.siglip = { [rel(0)]: { 'buildings lit up at night': 0.7, 'the Bund': 0.01 }, [rel(1)]: { 'buildings lit up at night': 0.2 }, [rel(2)]: { 'buildings lit up at night': 0.05 }, [rel(3)]: { 'buildings lit up at night': 0.001 } };
ix = await L(() => window.lumina.matchIndex());
ok(ix && ix.indexed === 4 && ix.total === N && ix.model === 'stub-siglip', 'matchIndex: indexed k of n and the model', ix);
let m = await L(() => window.lumina.match({ content: ' buildings lit up at night ' }));
let sent = bridge.matchAsks.at(-1);
ok(sent.content === 'buildings lit up at night' && sent.items.length === N && !('rel' in sent) && !('look' in sent) && !('check' in sent), 'match sends the trimmed content and every photo; rel and the check left to the Mac', sent);
ok(m && m.scores[rel(0)] === 0.7 && m.kept === 2 && Math.abs(m.cut - 0.07) < 1e-9 && m.found === true && m.rel === 0.1, "the Mac's answer comes back as it is (cut 0.1 × best: 2 kept)", m);
m = await L(r => window.lumina.match({ content: 'the Bund', look: 'index', without: 'people', rel: 0.25, check: false, ids: [r] }), rel(0));
sent = bridge.matchAsks.at(-1);
ok(sent.look === 'index' && sent.without === 'people' && sent.rel === 0.25 && sent.check === false && sent.items.length === 1 && sent.items[0].p === rel(0), 'look, without, rel, the check and ids go through as asked', sent);
await L(() => window.lumina.match({ content: 'x', look: ['a tall white tower', 3] }));
ok(JSON.stringify(bridge.matchAsks.at(-1).look) === '["a tall white tower","3"]', 'a list of looks goes as strings', bridge.matchAsks.at(-1));
bridge.siglipNearest = [{ phrase: 'stream', n: 5 }, { phrase: 'canal', n: 6 }];
m = await L(() => window.lumina.match({ content: 'boats' }));
ok(m && m.found === false && JSON.stringify(m.nearest) === '[{"phrase":"stream","n":5},{"phrase":"canal","n":6}]', 'nothing found: nearest names what is here instead, as the Mac said', m);
ok(await L(() => window.lumina.match({ content: '   ' })) === null && await L(() => window.lumina.match(null)) === null, 'no content: null, nothing asked');
// on the page: a quoted phrase nothing looks like says so, names the closest, and ⏎ offers the first in the line
await L(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(500);
await page.keyboard.press('Slash'); await page.waitForTimeout(300);
await page.keyboard.type('“boats”', { delay: 15 }); await page.waitForTimeout(300); await page.keyboard.press('Enter'); await page.waitForTimeout(800);
const why = () => L(() => { const a = __lumina.logic().state.ask; return { why: a ? a.why || '' : '', q: a ? a.q : '', mq: a ? a.mq || '' : '' }; });
let w = await why();
ok(/nothing here looks like “boats”/.test(w.why) && /closest: “stream” \(5\), “canal” \(6\)/.test(w.why), 'the line says nothing looks like it and names the closest', w);
await page.keyboard.press('Enter'); await page.waitForTimeout(500); w = await why();
ok(/^“stream”/.test(w.q), '⏎ puts the closest in the line, not run yet', w);
// a bare thing word ("show automobile"): with the match up it goes to the match, not Vision's label on every photo
bridge.siglip[rel(0)].automobile = 0.3; for (const i of [1, 2, 3]) bridge.siglip[rel(i)].automobile = 0.001;
await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace'); await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace'); await page.waitForTimeout(300);
await page.keyboard.type('show automobile', { delay: 15 }); await page.waitForTimeout(400); await page.keyboard.press('Enter'); await page.waitForTimeout(900);
await page.keyboard.type('show automobile', { delay: 15 }); await page.waitForTimeout(400);
const cr = await L(() => { const l = __lumina.logic(); return { q: l.state.ask && l.state.ask.q, crumbs: l.askCalc().crumbs.map(x => x.t) }; });
ok(cr.q === 'show automobile' && cr.crumbs[0] === '“automobile”' && !cr.crumbs.includes('everything') && !cr.crumbs.includes('show only these'), 'the line keeps what was typed; the crumbs name “automobile”, no everything', cr);
await page.keyboard.press('Enter'); await page.waitForTimeout(900);
const sentA = (bridge.matchAsks || []).filter(x => x.content === 'automobile');
ok(sentA.length >= 1, 'a bare thing word is asked of the image match', (bridge.matchAsks || []).map(x => x.content));
const shown = await L(() => { const c = window.luminaCanvas, v = c && c.state ? c.state() : null; return v ? v.shown : null; });
const rest = await L(() => { const a = __lumina.logic().state.ask; return a && a.done ? a.done.report : null; });
ok(/“automobile”/.test(rest || '') && !/everything/.test(rest || ''), 'the bar at rest names what the photos show', rest);
await page.waitForTimeout(400); const pill = await L(() => document.body.innerText);
ok(/“automobile”/.test(pill), 'the bar keeps naming “automobile” while its photos are shown', pill.slice(-300));
ok(shown === 1, 'only the photo that looks like an automobile is shown, not every photo Vision labelled', shown);
ok(errors.length === 0, 'no page errors', errors);
await ctx.close(); await browser.close();
console.log(fails.length ? fails.length + ' FAIL' : 'all ok'); process.exit(fails.length ? 1 : 0);
