// The 4B's index in Pick's ask line (Debug builds): lumina.askIndex(paths) → what a vision model on the Mac says each photo shows.
//   Its tags and subject become words the line reads ("torii gate", "heron", "train station"), next to Vision's; a word the line
//   already reads (night, photos) never becomes a tag; while the Mac is still indexing, a phrase with a tag says "indexed k of n".
//   node Tests/web/ask-index.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-index.mjs', 180);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const N = 6, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-aski-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const names = Array.from({ length: N }, (_, i) => 'DSC0' + (1001 + i) + '.ARW'), rel = i => 'Shoot/' + names[i];
(await makeJpegs(browser, N)).forEach((j, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:09:01 10:' + String(10 + i) + ':00', jpeg: j })));

const bridge = new Bridge();
bridge.tags = {}; for (let i = 0; i < N; i++) bridge.tags[rel(i)] = { labels: ['structure'], faces: 0, text: [] };
bridge.index4b = { [rel(0)]: { tags: ['torii gates', 'shrine', 'night'], subject: 'red torii gates' }, [rel(1)]: { tags: ['heron', 'river'], subject: 'grey heron' },
  [rel(2)]: { tags: ['train station', 'platform'], subject: 'train' }, [rel(3)]: { tags: ['photos'], subject: 'none' } };
bridge.indexHeld = 1;
const { ctx, page, errors } = await open(browser, bridge, { ask: true, query: 'debug' });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(800);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 200) => { await page.keyboard.press(k); await wait(ms); };
const type = async t => { await page.keyboard.type(t, { delay: 15 }); await wait(400); };
const tagsOf = () => L(() => { const l = __lumina.logic(), o = {}; for (const it of l.askItems()) o[l.data.byId[it.id].path] = it.tags || null; return o; });
const st = () => L(() => { const s = __lumina.logic().state, q = x => document.querySelector('[data-lumina="' + x + '"]'); return { why: s.ask ? s.ask.why || '' : '', glimpse: __lumina.logic().askCalc().gl || '', say: q('ask-say') ? q('ask-say').textContent : '' }; });

ok(await L(() => typeof window.lumina.askIndex === 'function'), 'plumbing offers lumina.askIndex');
ok((bridge.indexAsks || []).length >= 1 && bridge.indexAsks[0].items.length === N, 'the shoot opened: the whole shoot is asked for, by preview', (bridge.indexAsks || [])[0]);
ok(bridge.indexAsks[0].fill === false, 'the first ask only reads what the shoot holds: the fill waits for SigLIP and the signals', bridge.indexAsks[0].fill);
// SigLIP: no server (model false, done); signals: the stub answers at once, so every photo is measured within a second or two. Then the fill is asked for,
// naming the rows on screen first (all six here, in the layout's order, newest row first).
await page.waitForFunction(() => (__lumina.logic()._ixN || [0, 0])[1] > 0 && __lumina.logic().askSigN()[0] === 6, null, { timeout: 20000 }); await wait(2500);
const fillAsk = bridge.indexAsks.find(a => a.fill !== false);
ok(!!fillAsk && Array.isArray(fillAsk.first) && fillAsk.first.length === N && fillAsk.first.every(q => q && q.p && q.o > 0), 'once SigLIP (none here) and the signals are done, the fill is asked for with the rows on screen named first', fillAsk && { fill: fillAsk.fill, first: (fillAsk.first || []).length });
const screenOrder = await L(() => { const l = __lumina.logic(), B = l.data.byId; return l.layout().rows.filter(r => !r.hide).flatMap(r => r.r.ids).map(id => B[id].path); });
ok(!!fillAsk && JSON.stringify((fillAsk.first || []).map(q => q.p)) === JSON.stringify(screenOrder), 'first is in the rows\' order on screen', fillAsk && [(fillAsk.first || []).map(q => q.p), screenOrder]);
ok((bridge.siglipAsks || []).length >= 1, 'SigLIP\'s index was asked for (and started) before the 4B\'s', (bridge.siglipAsks || []).length);
let t = await tagsOf();
ok(t[rel(0)] && t[rel(0)].includes('torii gate') && t[rel(0)].includes('red torii gate') && t[rel(0)].includes('structure') && !t[rel(0)].includes('night'), 'what the 4B said joins Vision\'s tags, singular, as phrases; a word the line reads (night) is left out', t[rel(0)]);
await key('Slash', 300); await type('heron');
let s = await st();
ok(!/index(ed|ing)/.test(s.glimpse + ' ' + s.say), 'part-way: the 4B index is never said while asking (owner 2026-12-03: an ask answers from what is there now)', s);
bridge.indexHeld = null; await wait(4800);
t = await tagsOf(); s = await st();
ok(t[rel(1)] && t[rel(1)].includes('heron') && t[rel(1)].includes('grey heron') && !/indexed/.test(s.glimpse) && /^1 photo/.test(s.say), 'the rest arrive: "heron" names its photo, the count follows', [t[rel(1)], s]);
ok(t[rel(3)] && !t[rel(3)].includes('photo') && !t[rel(3)].includes('none'), 'a word the line reads (photos) and "none" never become tags', t[rel(3)]);
await key('Escape'); await key('Escape', 300); await key('Slash', 300); await type('train station');
s = await st(); ok(/^1 photo/.test(s.say), '"train station" reads as one thing and finds it', s);
ok(errors.length === 0, 'no page errors', errors);
await ctx.close(); await browser.close();
console.log(fails.length ? fails.length + ' FAIL' : 'all ok'); process.exit(fails.length ? 1 : 0);
