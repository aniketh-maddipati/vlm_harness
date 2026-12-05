// ask-see: the two things the ask line reasons with beyond its tags.
//   1. LuminaMeasure.seeMany: tilt / clutter / grain on the page's own previews, in every build, AI off included (no model, no op).
//   2. lumina.see(rels, question): a yes/no + why per photo from the vision model on the Mac's loopback (Debug only: op askSee,
//      here a stub in the Node bridge); null per photo when no model answers; gone in a Release app (loopback: false).
//   node Tests/web/ask-see.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-see.mjs', 180);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const N = 4, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-asksee-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const names = Array.from({ length: N }, (_, i) => 'DSC0' + (2001 + i) + '.ARW'), rel = i => 'Shoot/' + names[i];
(await makeJpegs(browser, N)).forEach((j, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:09:01 21:' + String(10 + i) + ':00', jpeg: j })));
const loadShoot = async page => {
  await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
};

// Debug: the vision check
{
  const bridge = new Bridge();
  bridge.see = msg => (msg.preview && msg.preview.p === rel(0) ? { yes: true, why: 'wide smile, open mouth' } : msg.preview && msg.preview.p === rel(1) ? { yes: false, why: 'serious face' } : null);
  bridge.seeDelayMs = 50;
  const { page, errors } = await open(browser, bridge, { ask: true, query: 'debug' });
  bridge.pending = dir; await loadShoot(page);
  ok(await page.evaluate(() => typeof window.lumina.see === 'function'), 'Debug: plumbing offers lumina.see');
  const seen = [];
  await page.exposeFunction('__seeEach', (r, o) => seen.push([r, o]));
  const r = await page.evaluate(([rels, q]) => window.lumina.see(rels, q, (a, b) => window.__seeEach(a, b)), [[rel(0), rel(1), rel(2), 'Nope/DSC09999.ARW'], '  Is the person laughing?  ']);
  ok(r[rel(0)] && r[rel(0)].yes === true && r[rel(0)].why === 'wide smile, open mouth' && typeof r[rel(0)].ms === 'number', 'a yes with its why and ms', r[rel(0)]);
  ok(r[rel(1)] && r[rel(1)].yes === false, 'a no', r[rel(1)]);
  ok(r[rel(2)] === null, 'no answer from the model → null for that photo', r[rel(2)]);
  ok(r['Nope/DSC09999.ARW'] === null, 'a photo the page never read → null, nothing asked');
  ok((bridge.saw || []).length === 3 && bridge.saw.every(m => m.question === 'Is the person laughing?'), 'three asked (not the unknown one), question trimmed', (bridge.saw || []).map(m => m.question));
  ok(seen.length === 3, 'each() called as each answer lands', seen.length);
  const long = await page.evaluate(([rels]) => window.lumina.see(rels, 'x'.repeat(300)), [[rel(0)]]);
  ok(bridge.saw.at(-1).question.length === 120 && long[rel(0)], 'a question is cut to 120 characters');
  const empty = await page.evaluate(([rels]) => window.lumina.see(rels, '   '), [[rel(0)]]);
  ok(empty[rel(0)] === null && bridge.saw.length === 4, 'an empty question asks nothing');
  // the measures on the page's own previews (the same in every build)
  const m = await page.evaluate(() => { const l = __lumina.logic(); return LuminaMeasure.seeMany(l.data.order.slice(0, 4).map(id => ({ id, src: l.data.byId[id].lg || l.data.byId[id].src }))); });
  const vals = Object.values(m);
  ok(vals.length === N && vals.every(v => v && typeof v.clutter === 'number' && v.clutter >= 0 && v.clutter <= 1 && (v.tilt === null || Math.abs(v.tilt) <= 12) && (v.grain === null || v.grain >= 0)), 'seeMany measures every preview the page shows', vals);
  ok(!errors.length, 'no page errors', errors);
  await page.context().close();
}
// Release: no loopback, no lumina.see; the measures still run
{
  const bridge = new Bridge();
  const { page, errors } = await open(browser, bridge, { ask: true, config: { loopback: false, signals: false } });
  bridge.pending = dir; await loadShoot(page);
  ok(await page.evaluate(() => window.lumina.see === undefined), 'Release (loopback: false): no lumina.see');
  const m = await page.evaluate(() => { const l = __lumina.logic(), id = l.data.order[0]; return LuminaMeasure.seeMany([{ id, src: l.data.byId[id].lg || l.data.byId[id].src }]); });
  ok(Object.values(m).every(v => v && typeof v.clutter === 'number'), 'Release: the measures still run (AI off)', m);
  ok(!(bridge.refused || []).includes('askSee'), 'Release: askSee never sent');
  ok(!errors.length, 'no page errors', errors);
  await page.context().close();
}
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `${fails.length} FAILED` : 'all ok');
process.exit(fails.length ? 1 : 0);
