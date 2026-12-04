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
bridge.tags = {}; for (let i = 0; i < N; i++) bridge.tags[rel(i)] = { labels: ['automobile', 'street', 'motorcycle', 'scooter'], faces: 0, text: [] };   // Vision calls every street an automobile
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
const why = () => L(() => { const l = __lumina.logic(), a = l.state.ask; return { why: a ? a.why || '' : '', q: a ? a.q : '', note: a && a.done ? a.done.note || '' : '', undo: l.state.undo.length }; });
let w = await why();
ok(!/^none\b/.test(w.why) && /closest to boats first/.test(w.note) && w.undo >= 1, 'nothing looks like it: every photo, the closest first, one undo step (owner 2026-12-03: never an empty result)', w);
await L(() => __lumina.logic().undo()); await page.waitForTimeout(300);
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
await page.waitForTimeout(400); const pill = await L(() => (document.querySelector('[data-lumina="ask"]') || {}).placeholder || '');
ok(pill === 'show automobile', 'the bar keeps the words as typed while its photos are shown', pill);
ok(shown === 1, 'only the photo that looks like an automobile is shown, not every photo Vision labelled', shown);
// several words: each matched on its own; a word nothing looks like counts 0 and lets nobody in; each tile names the word that let it in
for (let i = 0; i < 4; i++) { bridge.siglip[rel(i)].motorcycle = 0.002; bridge.siglip[rel(i)].scooter = i === 1 ? 0.4 : 0.001; }
await L(() => { const l = __lumina.logic(); l.setState({ askView: null, askCv: 0 }); }); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
await page.keyboard.press('Slash'); await page.waitForTimeout(300);
await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace');
await page.keyboard.type('show automobile, or motorcycle, or scooter', { delay: 10 }); await page.waitForTimeout(400); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
const words = (bridge.matchAsks || []).slice(-3).map(x => x.content).sort().join(',');
ok(words === 'automobile,motorcycle,scooter', 'each word is asked of the match on its own', words);
await page.keyboard.type('show automobile, or motorcycle, or scooter', { delay: 10 }); await page.waitForTimeout(500);
const cr3 = await L(() => __lumina.logic().askCalc().crumbs.map(x => x.t + (x.n != null ? ' ' + x.n : '')));
ok(cr3[0] === '“automobile” 1' && cr3[1] === 'or “motorcycle” 0' && cr3[2] === 'or “scooter” 1', 'one crumb per word with its own count; the word nothing looks like says 0', cr3);
await page.keyboard.press('Enter'); await page.waitForTimeout(900);
const shown3 = await L(() => { const c = window.luminaCanvas, v = c && c.state ? c.state() : null; return v ? v.shown : null; });
ok(shown3 === 2, 'automobile or scooter: 2 photos, motorcycle lets nobody in', shown3);
const whyM = await L(() => __lumina.logic().askWhyMap());
ok(whyM && Object.values(whyM).map(w => w.join()).sort().join('|') === 'automobile|scooter', 'each photo is named by the word that let it in', whyM);
const chip = await L(() => document.body.innerText.includes('scooter'));
ok(chip, 'the tile wears its word');
// "… not the tower": a trailing phrase after not goes to the match as without, tag or no tag; "not soft" stays grammar
for (let i = 0; i < 4; i++) bridge.siglip[rel(i)].tower = i === 1 ? 0.5 : 0.001;
const nq = await L(() => { const l = __lumina.logic(); return [l.askQ('show automobile, or scooter not the tower'), l.askQ('show automobile not soft')]; });
ok(nq[0] && nq[0].without === 'tower' && !/tower|not/.test(nq[0].rest) && nq[1] && !nq[1].without && /not soft/.test(nq[1].rest), 'not <phrase> becomes without; not soft stays grammar', nq);
await page.keyboard.press('Escape'); await page.waitForTimeout(200); await L(() => { const l = __lumina.logic(); l.setState({ askView: null, askCv: 0, large: false }); });
await page.keyboard.press('Slash'); await page.waitForTimeout(300); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace');
await page.keyboard.type('show automobile, or scooter not the tower', { delay: 10 }); await page.waitForTimeout(400); await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
await page.keyboard.type('show automobile, or scooter not the tower', { delay: 10 }); await page.waitForTimeout(400); await page.keyboard.press('Enter'); await page.waitForTimeout(900);
const shownW = await L(() => { const c = window.luminaCanvas, v = c && c.state ? c.state() : null; return v ? v.shown : null; });
ok(shownW === 1 && (bridge.matchAsks || []).some(x => x.content === 'tower'), 'the scooter photo that looks like the tower is dropped: 1 left', shownW);
await page.keyboard.press('Escape'); await L(() => { const l = __lumina.logic(); l.setState({ askView: null, askCv: 0 }); }); await page.waitForTimeout(200);
await page.keyboard.press('Slash'); await page.waitForTimeout(200); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace');
await page.keyboard.type('show automobile, or motorcycle, or scooter', { delay: 10 }); await page.waitForTimeout(300); await page.keyboard.press('Enter'); await page.waitForTimeout(900);
await page.keyboard.type('show automobile, or motorcycle, or scooter', { delay: 10 }); await page.waitForTimeout(300); await page.keyboard.press('Enter'); await page.waitForTimeout(900);
// the Mac's keep (SigLIP + Vision's sure labels + the 4B tags): a photo only the labels name is shown, and a word SigLIP alone misses is found
bridge.siglipAlso = { truck: [rel(2), rel(3)] }; for (let i = 0; i < 4; i++) bridge.siglip[rel(i)].truck = 0.001;
const mt = await L(() => new Promise(res => { const l = __lumina.logic(), Q = { content: 'truck', without: null, rest: 'show', head: '', bare: true, groups: [['truck']] }; l.askMatchGo(Q, () => res(l.askMatchOf(Q))); }));
ok(mt && mt.found && mt.n === 2, 'keep from the Mac: 2 photos the labels and tags name, though SigLIP alone found nothing', mt && { n: mt.n, found: mt.found });
ok(mt && Object.values(mt.src || {}).join() === 'vision,vision', 'where only Vision named it, the tile says so', mt && mt.src);
bridge.locate = { [rel(1)]: { seen: 'yes', box: [0.2, 0.3, 0.4, 0.3], subject: true } };
await L(r => { const l = __lumina.logic(), id = l.data.order.find(i => l.data.byId[i].path === r); l.setState({ cur: id, large: true }); }, rel(1)); await page.waitForTimeout(800);
const box = await L(() => [...document.querySelectorAll('div')].filter(d => d.style.border === '2px solid rgb(255, 210, 122)' && d.textContent === 'scooter').map(d => [d.style.left, d.style.top, d.style.width])[0] || null);
ok(box && box[0] === '20%' && box[1] === '30%' && box[2] === '40%', 'Space: the scooter outlined where the vision model finds it, named', box);
// "can't tell" is counted, as it is for the quality words: the Mac's unsure band (kept on SigLIP alone, a label under 0.6) is
//   on the chip after the count, never shown, and a "not" never takes it. "none in focus" is never "all out of focus": "street" 0 · 2 can't tell.
bridge.siglipUnsure = { automobile: [rel(1)], street: [rel(0), rel(2)] }; for (let i = 0; i < 4; i++) bridge.siglip[rel(i)].street = 0.002;   // street: a label on every photo, a faint image match on each, found nowhere
await page.keyboard.press('Escape'); await L(() => { const l = __lumina.logic(); l._amC = {}; l.setState({ askView: null, askCv: 0 }); }); await page.waitForTimeout(200);
await page.keyboard.press('Slash'); await page.waitForTimeout(200); await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace');
await page.keyboard.type('show street', { delay: 10 }); await page.waitForTimeout(300); await page.keyboard.press('Enter'); await page.waitForTimeout(900);
const fx = await L(() => { const l = __lumina.logic(), a = l.state.ask; return { why: a && a.why || '', say: document.querySelector('[data-lumina=ask-say]').textContent, crumbs: l.askCalc().crumbs.map(x => x.t + (x.n == null ? '' : x.n) + (x.u ? ' · ' + x.u + ' can’t tell' : '')) }; });
ok(/closest to street first/.test(fx.say) && fx.crumbs[0] === '“street”0 · 2 can’t tell', 'nothing found: every photo, the closest first (never an empty result); askCalc keeps 0 on the part with its can’t-tell count', fx);
await L(() => __lumina.logic().undo()); await page.waitForTimeout(300);
await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace'); await page.waitForTimeout(200);
await page.keyboard.type('show automobile not street', { delay: 10 }); await page.waitForTimeout(800);
const gl0 = await L(() => __lumina.logic().askCalc().gl || '');
await page.keyboard.press('Enter'); await page.waitForTimeout(900);
const nf = await L(() => { const c = window.luminaCanvas, v = c && c.state ? c.state() : null; const d = (__lumina.logic().state.ask || {}).done; return { shown: v ? v.shown : null, crumbs: (d ? d.crumbs : []).map(x => x.t + (x.n == null ? '' : x.n) + (x.u ? ' · ' + x.u + ' can’t tell' : '')) }; });   // the step's record (2026-12-03: kept, not shown above the line)
ok(nf.shown === 1 && /^“automobile”1 · 1 can’t tell/.test(nf.crumbs[0]) && /^not “street”0 · 1 can’t tell/.test(nf.crumbs[1] || ''), '"not street": the shown photo street can’t tell about stays, counted on the not chip, never dropped silently', nf);
ok(/1 can’t tell \(a faint likeness/.test(gl0), 'askCalc counts them while typing', gl0);
ok(errors.length === 0, 'no page errors', errors);
await ctx.close(); await browser.close();
console.log(fails.length ? fails.length + ' FAIL' : 'all ok'); process.exit(fails.length ? 1 : 0);
