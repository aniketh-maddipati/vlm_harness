// Vision tags for Pick's ask line (Debug builds): lumina.tags(paths) → what the Mac's Vision says is in each photo.
//   The page asks only with lumina-ask.js loaded, from the moment the shoot is read (line open or not), 16 photos at a time, and the items it hands the
//   grammar then carry tags / faces / people / sky / text; a photo not tagged yet carries none of them, and a phrase
//   that needs them says "tagged k of n" until all are in. Without the script no tags op is ever sent.
//   node Tests/web/ask-tags.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-tags.mjs', 240);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };

const browser = await pw.chromium.launch();
// 20 photos a minute apart: two batches (16 + 4)
const N = 20, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-ask-tags-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const names = Array.from({ length: N }, (_, i) => 'DSC0' + (1001 + i) + '.ARW');
(await makeJpegs(browser, N)).forEach((j, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:09:01 10:' + String(i).padStart(2, '0') + ':00', jpeg: j })));
const rel = i => 'Shoot/' + names[i];
// What "Vision" says: a dog on a beach, two faces, a person by label only, a sign, a sky; photo 5 can't be tagged; the rest have nothing in them.
const TABLE = {};
for (let i = 0; i < N; i++) TABLE[rel(i)] = { labels: [], faces: 0, text: [] };
TABLE[rel(0)] = { labels: ['dog', 'beach', 'outdoor'], faces: 0, text: [] };
TABLE[rel(1)] = { labels: ['outdoor'], faces: 2, text: [] };
TABLE[rel(2)] = { labels: ['adult', 'structure'], faces: 0, text: [] };
TABLE[rel(3)] = { labels: ['structure'], faces: 0, text: ['exit', 'café'] };
TABLE[rel(4)] = { labels: ['sky', 'blue sky'], faces: 0, text: [] };
delete TABLE[rel(5)];

const start = async (ask, delay = 0) => {
  const bridge = new Bridge(), o = await open(browser, bridge, { ask }), page = o.page;
  bridge.tags = TABLE; bridge.tagsDelayMs = delay;
  bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
  await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(600);
  const key = async (k, ms = 150) => { await page.keyboard.press(k); await page.waitForTimeout(ms); };
  const glimpse = () => page.evaluate(() => __lumina.logic().askCalc().gl || '');   // the reading notes (tagged k of n) live on askCalc since 2026-12-02; the line shows them only in the count's place while the count is 0
  const say = () => page.evaluate(() => { const e = document.querySelector('[data-lumina="ask-say"]'); return e ? e.textContent : ''; });
  // the items the page builds for the grammar, by file name, with only the fields the tags set
  const items = () => page.evaluate(() => { const l = __lumina.logic(), out = {}; for (const it of l.askItems()) { const p = l.data.byId[it.id]; out[p.path.split('/').pop()] = { tags: it.tags, faces: it.faces, people: it.people, sky: it.sky, text: it.text }; } return out; });
  return { ...o, page, bridge, key, glimpse, say, items };
};
const asks = b => (b.tagAsks || []).length;

// ——— without the script: no tags op, whatever the keys
{
  const { ctx, page, bridge, errors, key } = await start(false);
  await key('Slash', 400); await page.keyboard.type('people', { delay: 25 }); await page.waitForTimeout(600);
  const direct = await page.evaluate(r => lumina.tags([r, 'nowhere/DSC0.ARW']), rel(0));
  ok(asks(bridge) === 0, 'no ask script: no tags op is sent', bridge.tagAsks);
  ok(direct && direct[rel(0)] === null && direct['nowhere/DSC0.ARW'] === null, 'no ask script: lumina.tags answers null for each photo without asking the Mac', direct);
  ok(await page.evaluate(() => { const l = __lumina.logic(); return l._tg === undefined && l._tgKey === undefined && l._tgBusy === undefined; }), 'no ask script: the page keeps no tags');
  ok(errors.length === 0, 'no ask script: no page errors', errors);
  await ctx.close();
}

// ——— with the script
{
  // the Mac is slow: 2.5 s a batch, so the line is seen part-way
  const { ctx, page, bridge, errors, key, glimpse, say, items } = await start(true, 2500);
  ok(await page.evaluate(() => !!window.LuminaAsk && typeof lumina.tags === 'function'), 'the ask script is loaded and lumina.tags is there');
  ok(asks(bridge) === 1 && !(await page.evaluate(() => __lumina.logic().state.ask)), 'the shoot opened, line closed: the first batch is already asked for', bridge.tagAsks);
  let it = await items();
  ok(Object.keys(it).length === N && Object.values(it).every(o => o.tags === undefined && o.faces === undefined && o.people === undefined && o.sky === undefined && o.text === undefined), 'before any tags: no item has tags, faces, people, sky or text', it[names[0]]);
  await key('Slash', 300); await page.keyboard.type('people', { delay: 25 }); await page.waitForTimeout(300);
  let g = await glimpse();
  ok((/· tagged 0 of 20$/.test(g) || g === 'tagged 0 of 20') && (await say()) === 'tagged 0 of 20', 'a people phrase before any tags ends with "tagged 0 of 20", said in the count\'s place while no photo is found', [g, await say()]);
  ok(asks(bridge) === 1 && bridge.tagAsks[0].length === 16 && bridge.tagAsks[0].every((q, i) => q.p === rel(i) && +q.o > 0 && +q.l > 0 && +q.ori >= 1), 'the first batch: 16 photos in shoot order, each as its preview (path, byte range, orientation), one op in flight', bridge.tagAsks);
  await page.waitForFunction(() => /tagged 16 of 20$/.test(__lumina.logic().askCalc().gl || ''), null, { timeout: 15000 }).catch(() => {});
  g = await glimpse(); let s = await say();
  ok(/· tagged 16 of 20$/.test(g), 'partly tagged: the glimpse line ends with "· tagged 16 of 20"', g);
  ok(s === '2 photos', 'the count follows the tags as they arrive (two photos with people so far)', s);
  ok(asks(bridge) === 2 && bridge.tagAsks[1].length === 4 && bridge.tagAsks[1][0].p === rel(16), 'the second batch is the last four', bridge.tagAsks[1]);
  it = await items();
  ok(it[names[0]].tags && it[names[16]].tags === undefined && it[names[16]].people === undefined && it[names[16]].text === undefined, 'part-way: tagged photos carry tags, the rest carry none', [it[names[0]], it[names[16]]]);
  await page.waitForFunction(() => { const t = __lumina.logic().askCalc().gl || ''; return t && !/tagged/.test(t); }, null, { timeout: 15000 }).catch(() => {});
  g = await glimpse(); s = await say();
  ok(g && !/tagged/.test(g), 'all answered: the glimpse line no longer says tagged', g);
  ok(s === '2 photos', 'people = a face or a label of people / person / adult', s);
  await page.waitForTimeout(500);
  ok(asks(bridge) === 2, 'every photo is asked for once', asks(bridge));

  it = await items();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  ok(same(it[names[0]], { tags: ['dog', 'beach', 'outdoor'], faces: 0, people: false, sky: false, text: [] }), 'item: labels as tags, no faces, no people, no sky', it[names[0]]);
  ok(same(it[names[1]], { tags: ['outdoor'], faces: 2, people: true, sky: false, text: [] }), 'item: two faces are people', it[names[1]]);
  ok(it[names[2]].people === true && it[names[2]].faces === 0, 'item: a label of adult is people', it[names[2]]);
  ok(same(it[names[3]].text, ['exit', 'café']) && it[names[3]].people === false, 'item: the words read in the photo', it[names[3]]);
  ok(it[names[4]].sky === true && same(it[names[4]].tags, ['sky', 'blue sky']), 'item: a label of sky is sky', it[names[4]]);
  ok(same(it[names[5]], {}), 'item: a photo the Mac could not tag carries none of them', it[names[5]]);
  ok(same(it[names[19]], { tags: [], faces: 0, people: false, sky: false, text: [] }), 'item: a tagged photo with nothing in it has empty lists, not missing ones', it[names[19]]);

  // a phrase with no tag word never says tagged; closing the line and opening it asks for nothing again
  await key('Escape', 250); await page.keyboard.type('kept', { delay: 25 }); await page.waitForTimeout(300);
  ok(!/tagged/.test(await glimpse()), 'a phrase with no tag word does not say tagged');
  await key('Escape', 200); await key('Escape', 300); await key('Slash', 400); await page.waitForTimeout(400);
  ok(asks(bridge) === 2, 'opened again: nothing is asked twice', asks(bridge));
  ok(errors.length === 0, 'no page errors', errors);
  await ctx.close();
}

// ——— the line never opened: the whole shoot is tagged anyway, every photo once, so the first phrase answers at once
{
  const { ctx, page, bridge, errors, items } = await start(true, 300);
  await page.waitForFunction(() => { const l = __lumina.logic(), n = l.askTagN(); return n && n[0] === n[1]; }, null, { timeout: 15000 }).catch(() => {});
  ok(!(await page.evaluate(() => __lumina.logic().state.ask)), 'the line stayed closed');
  ok(asks(bridge) === 2, 'never opened: both batches asked, each photo once', asks(bridge));
  const it = await items();
  ok(it[names[0]].tags && it[names[19]].tags, 'never opened: first and last photo carry tags', [it[names[0]], it[names[19]]]);
  ok(errors.length === 0, 'no page errors', errors);
  await ctx.close();
}

fs.rmSync(tmp, { recursive: true, force: true });
await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok');
process.exit(fails.length ? 1 : 0);
