// Edit's Auto follows the shoot (per-shoot carry, 2026-12-07): the photos of this shoot whose looks carry the
// recipe move the next Auto toward where those looks sit beyond it, the nearest most; resetting them takes it
// away again. The real page with plumbing.js and the Node stand-in for SetsBridge (its `auto` op answers one
// fixed look for every RAW, so every difference here is the carry), on 12 synthetic ARWs, in Chromium.
//   node Tests/web/edit-auto-carry.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, open, makeJpegs, makeShoot, Bridge, deadline } from './lib.mjs';

deadline('edit-auto-carry.mjs', 180);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };

const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-carry-')), dir = path.join(tmp, '2026-09-01'), jpegs = await makeJpegs(browser, 12);
// The last two photos are taken outdoors: seven stops more light than the rest (f/2.8, 1/250 s, ISO 400 → 1/8000 s, ISO 100).
makeShoot(dir, jpegs, { exif: i => (i >= 10 ? { fnum: [28, 10], exp: [1, 8000], iso: 100 } : { fnum: [28, 10], exp: [1, 250], iso: 400 }) });
const bridge = new Bridge(); bridge.renderJpeg = jpegs[3];
const { ctx, page, errors } = await open(browser, bridge, { prefs: { rating: 4, adv: true, tsz: 1, enter: true, editIntro: true } });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(() => { const l = __lumina.logic(); return !!(l.real && l.real.length && !l.state.realLoad && l.state.realInfo); }, null, { timeout: 30000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setState({ marks: Object.fromEntries(l.data.order.map(id => [id, 'keep'])) }); });
await page.waitForTimeout(200);
await page.evaluate(() => { const l = __lumina.logic(); if (l.tourEnd) l.tourEnd(); l.setState({ gram: null }); l.setView('edit'); });
await page.waitForFunction(() => window.luminaState && window.luminaState.__owner && window.luminaState.__owner.p(), null, { timeout: 15000 });
await page.evaluate(() => { const E = window.luminaState.__owner; E.closeIntro(); });
await page.waitForTimeout(400);
const E = (f, a) => page.evaluate(([f, a]) => new Function('E', 'a', 'return (async()=>{' + f + '})()')(window.luminaState.__owner, a), [String(f), a]);
// The photos used: one per look. Photos kept together in a stack share one look (Edit's `key`), so the test walks the
// shoot's distinct looks, in the shoot's order: N[0] … N[5] are next to each other, FAR is the last.
const distinct = await E(`const seen = new Set(), out = []; E.data.P.forEach((q, i) => { const k = E.key(q); if (!seen.has(k)) { seen.add(k); out.push(i); } }); return out;`);
ok(distinct.length >= 7, 'the shoot has seven looks to work with', distinct);
const N = distinct.slice(0, 6), FAR = distinct[distinct.length - 1];
// go to the i-th photo of the shoot, press A, and say what Auto set
const auto = i => E(`const P = E.data.P; E.goId(P[a].id); await new Promise(r => setTimeout(r, 120)); E._auto = null; const before = { ...E.look(E.p()) }; await E.auto(); await new Promise(r => setTimeout(r, 60));
  const L = E.look(E.p()); return { ev: L.ev, hl: L.hl, sh: L.sh, wh: L.wh, bl: L.bl, con: L.con, vib: L.vib, wb: L.wb, footer: E.state.footer, tag: E.state.tags[E.key(E.p())], before };`, i);
const edit = (i, o) => E(`const P = E.data.P; E.goId(P[a[0]].id); await new Promise(r => setTimeout(r, 120)); E.setLook(E.p(), { ...E.look(E.p()), ...a[1] }); await new Promise(r => setTimeout(r, 60)); return E.look(E.p());`, [i, o]);
const reset = i => E(`const P = E.data.P; E.goId(P[a].id); await new Promise(r => setTimeout(r, 120)); E.resetAll(); await new Promise(r => setTimeout(r, 60));`, i);

// 1. nothing edited yet: Auto is the Mac's recipe as it comes
const a3 = await auto(N[1]);
ok(a3.ev === 0.35 && a3.hl === -70 && a3.wh === 13 && a3.wb === undefined && a3.tag === 'auto', 'no edits yet: Auto is the recipe, white balance as shot', a3);
ok(/^Auto · /.test(a3.footer) && !/follows/.test(a3.footer), 'no edits yet: the footer says nothing about the shoot', a3.footer);

// 2. the owner finishes that photo brighter, with more Whites: the next photo's Auto goes part of the way
await edit(N[1], { ev: 0.75, wh: 30 });
const a4 = await auto(N[2]);
ok(a4.ev === 0.55 && a4.wh === 21, 'one edit next door: Auto moves under half way toward it (+0.40 EV → +0.20, Whites +17 → +8)', a4);
ok(a4.hl === -70 && a4.sh === 54 && a4.bl === -20 && a4.con === 6 && a4.vib === 15 && a4.wb === undefined, 'the sliders the owner left alone stay the recipe', a4);
ok(/follows 1 edit here/.test(a4.footer), 'the footer says Auto follows one edit', a4.footer);

// 3. A again undoes it whole (the photo arrived with its scene's look: that is what comes back)
const un = await E(`await E.auto(); await new Promise(r => setTimeout(r, 60)); return { look: E.look(E.p()), footer: E.state.footer };`);
ok(JSON.stringify(un.look) === JSON.stringify(a4.before) && /Auto undone/.test(un.footer), 'A again: the photo is as it was', [un, a4.before]);
// an untouched Auto and a scene's copy are not the owner's finish: they carry nothing
const a2 = await auto(N[0]);
ok(a2.ev === 0.55 && /follows 1 edit here/.test(a2.footer), 'an untouched Auto next door does not count as an edit', a2);

// 4. a second finished photo on the other side: both count, Auto moves further
await auto(N[3]); await edit(N[3], { ev: 0.75, wh: 30 });
const b4 = await auto(N[2]);
ok(b4.ev === 0.6 && b4.wh === 24 && /follows 2 edits here/.test(b4.footer), 'two edits, one on each side: further (+0.25 EV, Whites +11)', b4);

// 5. a far photo with the opposite taste does not outvote the near ones
await auto(FAR); await edit(FAR, { ev: -0.45, wh: 0 });
const c4 = await auto(N[2]);
ok(c4.ev >= 0.55 && /follows 3 edits here/.test(c4.footer), 'a third edit far along the shoot, darker: the near two still lead', c4);

// 6. one slider's own Auto (double-click) carries too
await E(`E.goId(E.data.P[a].id); await new Promise(r => setTimeout(r, 120)); E.resetAll(); E._autoK = null; await E.autoK('wh'); await new Promise(r => setTimeout(r, 60));`, N[4]);
const k6 = await E(`const L = E.look(E.p()); return { wh: L.wh, keys: Object.keys(L), footer: E.state.footer };`);
ok(k6.wh > 13 && k6.keys.length === 1, 'double-click on Whites: that slider alone, with the shoot\'s carry', k6);

// 7. the carry is read from the looks as they are: reset the edits and Auto is the recipe again
for (const i of [N[1], N[3], N[4], FAR]) await reset(i);
const d4 = await auto(N[2]);
ok(d4.ev === 0.35 && d4.wh === 13 && !/follows/.test(d4.footer), 'edits reset: Auto is the plain recipe again', d4);

// 8. light: a finished photo in other light counts as further away, a stop of light as one photo
for (const i of [N[2]]) await reset(i);
const at = await E(`const P = E.data.P, f = n => P.findIndex(q => q.file.includes(n)); const ix = ['1008', '1009', '1010', '1011', '1012'].map(f); return { ix, lv: ix.map(i => i < 0 ? null : +(+P[i].lv).toFixed(2)), keys: new Set(ix.map(i => i < 0 ? i : E.key(P[i]))).size };`);
ok(at.ix.every(i => i >= 0) && at.keys === 5 && JSON.stringify(at.lv) === '[8.94,8.94,8.94,15.94,15.94]', 'the photos carry their light value: three indoors, the last two seven stops brighter', at);
const [I8, I9, I10, I11, I12] = at.ix;
await auto(I9); await edit(I9, { ev: 0.75, wh: 30 }); await auto(I10); await edit(I10, { ev: 0.75, wh: 30 });   // indoors: finished brighter
await auto(I12); await edit(I12, { ev: -0.05, wh: 13 });                                                    // outdoors: finished darker
const out = await auto(I11), ind = await auto(I8);
ok(out.ev === 0.15 && out.wh === 13 && /follows 3 edits here/.test(out.footer), 'outdoors, between two indoor edits and one outdoor edit: the outdoor one leads (darker)', out);
ok(ind.ev === 0.6 && ind.wh === 24 && /follows 3 edits here/.test(ind.footer), 'indoors, beside the same three: the indoor two lead (brighter)', ind);
for (const i of [I9, I10, I11, I12, I8]) await reset(i);

ok(errors.length === 0, 'no page errors', errors.slice(0, 3));
await ctx.close(); await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\nFAIL ${fails.length}` : '\nPASS');
process.exit(fails.length ? 1 : 0);
