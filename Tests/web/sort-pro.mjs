// Sorting for pros (2026-12-03): stars and colour labels that round-trip through Lightroom / Capture One sidecars, the copy
// name template and credits (Settings ▸ Copies), and the Sort footer's progress line. The real page with plumbing.js and the
// Node stand-in for SetsBridge (lib.mjs), on synthetic ARWs; Save writes real .xmp files into a temp folder.
//   node Tests/web/sort-pro.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, ROOT, makeJpegs, makeShoot, Bridge, open, deadline } from './lib.mjs';

deadline('sort-pro.mjs', 240);
let fails = 0;
const ok = (c, m, extra) => { if (!c) fails++; console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  got ' + JSON.stringify(extra) : '')); };
const FX = path.join(ROOT, 'Tests/web/fixtures/sort-pro');
const LR = fs.readFileSync(path.join(FX, 'lightroom-classic.xmp'), 'utf8'), C1 = fs.readFileSync(path.join(FX, 'capture-one.xmp'), 'utf8');
const NAMES = JSON.parse(fs.readFileSync(path.join(FX, 'copy-names.json'), 'utf8'));

const browser = await pw.chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const tmp = fs.mkdtempSync(path.join(process.env.LUMINA_HARNESS_TMP || os.tmpdir(), 'lumina-sortpro-'));
const bridge = new Bridge();
const { page, errors } = await open(browser, bridge, { prefs: { rating: 3, tsz: 1, enter: true }, ask: true });
const jpegs = await makeJpegs(browser, 12);
const shoot = path.join(tmp, '2026-09-01');
// DSC01003: Lightroom Classic's sidecar (3★, Red, develop settings) · DSC01008: Capture One's (element form, 4★, Blue)
makeShoot(shoot, jpegs, { sidecars: { 'DSC01003.xmp': LR, 'DSC01008.xmp': C1 } });
bridge.pending = shoot; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(() => { const l = __lumina.logic(); return !!(l.real && l.real.length && !l.state.realLoad && l.state.realInfo); }, null, { timeout: 30000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull', true); l._landT = 0; l.setState({ tour: null, glance: false, prefsOn: false, faq: false, hideHints: false, readNote: null }); });   // _landT: the first keep right after an open lands the shoot (moves the cursor); not what is tested here
await page.waitForTimeout(300);

const L = (f, a) => page.evaluate(f, a);
const wait = ms => page.waitForTimeout(ms);
const key = async (k, ms = 120) => { await page.keyboard.press(k); await wait(ms); };
const id = f => L(f => __lumina.logic().data.order.find(i => __lumina.logic().data.byId[i].file.endsWith(f)), f);
const of = i => L(i => { const l = __lumina.logic(); return { stars: l.starsOf(i), label: l.labelOf(i), mark: l.state.marks[i] || null, undo: l.state.undo.length }; }, i);
const go = i => L(i => __lumina.logic().setState({ cur: __lumina.logic().cellIdOf(i), open: null, sel: {} }), i).then(() => wait(150));
const rate = n => L(n => __lumina.logic().rate(n), n).then(() => wait(120));   // stars have no key (owner 2026-12-06: "no stars"); the data path stays (sidecars, the ask line's rate)
const tile = i => L(i => { const n = document.querySelector('[data-tile="' + i + '"]'); return n ? { stars: n.dataset.stars, label: n.dataset.label, dot: !!n.querySelector('[data-lumina="tile-label"]'), text: (n.querySelector('[data-lumina="tile-stars"]') || {}).textContent || '' } : null; }, i);

// ——— Read back: what Lightroom and Capture One wrote shows on the tiles
const lr = await id('DSC01003.ARW'), c1 = await id('DSC01008.ARW'), plain = await id('DSC01010.ARW');
await go(lr);
let x = await of(lr), t = await tile(lr);
ok(x.stars === 3 && x.label === 'Red' && !x.mark, 'read: Lightroom Classic sidecar → 3★ red, not kept by that alone', x);
ok(t && t.stars === '3' && t.label === 'Red' && t.dot && t.text === '', 'read: the tile carries the rating as data, shows no star (no stars, 2026-12-06), and a red dot', t);
x = await of(c1);
ok(x.stars === 4 && x.label === 'Blue', 'read: Capture One sidecar (element form) → 4★ blue', x);

// ——— Stars by the data path (rate: keeps), the same again takes them off; digits rate nothing; Y / ⇧Y step the label; one ⌘Z each
await go(plain); const u0 = (await of(plain)).undo;
await key('Digit4'); x = await of(plain);
ok(x.stars === 0 && !x.mark && x.undo === u0, 'the 4 key rates nothing and keeps nothing (no stars)', x);
await rate(4); x = await of(plain);
ok(x.stars === 4 && x.mark === 'keep' && x.undo === u0 + 1, '4: four stars, kept, one undo step', x);
ok((await tile(plain)).text === '' && (await tile(plain)).stars === '4', '4: on the tile as data only, no star shown', await tile(plain));
await rate(2); x = await of(plain);
ok(x.stars === 2 && x.mark === 'keep', '2: two stars instead', x);
await rate(2); x = await of(plain);
ok(x.stars === 0 && x.mark === 'keep' && (await tile(plain)).text === '', '2 again: stars off, still kept, no stars on the tile', [x, await tile(plain)]);
await key('Meta+KeyZ', 150); x = await of(plain);
ok(x.stars === 2, '⌘Z: the two stars come back', x);
const m0 = (await of(plain)).mark, u3 = (await of(plain)).undo;
await key('KeyY'); x = await of(plain);
ok(x.label === 'Red' && (await tile(plain)).label === 'Red' && x.mark === m0 && x.undo === u3 + 1, 'Y: red label, the keep untouched, one undo step', [x, await tile(plain)]);
await key('KeyY'); await key('KeyY'); await key('KeyY'); x = await of(plain);
ok(x.label === 'Blue', 'Y Y Y: yellow, green, blue', x);
await key('KeyY'); x = await of(plain); const pu = x.label;
await key('KeyY'); x = await of(plain);
ok(pu === 'Purple' && x.label === '' && !(await tile(plain)).dot, 'Y after blue: purple, then none (no dot)', [pu, x, await tile(plain)]);
await key('Shift+KeyY'); x = await of(plain);
ok(x.label === 'Purple', '⇧Y: back to purple', x);
await key('Meta+KeyZ', 150); x = await of(plain);
ok(x.label === '', '⌘Z: none again', x);
await key('Shift+KeyY'); await key('Shift+KeyY'); x = await of(plain);
ok(x.label === 'Blue', '⇧Y ⇧Y from none: purple, blue', x);
await key('Digit7', 150); x = await of(plain);
ok(x.label === 'Blue' && x.stars === 2, '6–9 do nothing', x);
const say0 = await L(() => __lumina.logic().state.toast || '');
await key('Digit0', 150);
ok((await of(plain)).label === 'Blue', '0 is still zoom reset: no rating, no label change', say0);

// a label taken off a Lightroom photo: off here, Lightroom's red comes back with ⌘Z
await go(lr); await key('Shift+KeyY'); x = await of(lr);
ok(x.label === '' , '⇧Y on a red photo: the label comes off (none is before red)', x);
await key('Meta+KeyZ', 150); x = await of(lr);
ok(x.label === 'Red', '⌘Z: Lightroom\'s red again (read from the sidecar)', x);
await key('KeyY'); await key('KeyY'); await key('KeyY'); await rate(5);
x = await of(lr); ok(x.label === 'Blue' && x.stars === 5 && x.mark === 'keep', 'Y Y Y then 5 on the Lightroom photo: blue, 5★, kept', x);

// a selection: one press stars every selected photo, one undo
const two = await L(() => { const l = __lumina.logic(), C = l.layout().cells.filter(c => c.t === 'single' && !l.state.marks[c.id]).slice(0, 2).map(c => c.id); l.setState({ sel: Object.fromEntries(C.map(i => [i, true])) }); return C; });
await wait(150); const u1 = (await of(two[0])).undo;
await L(() => __lumina.logic().actSel('stars', 3)); await wait(120);
const sx = await Promise.all(two.map(of));
ok(two.length === 2 && sx.every(v => v.stars === 3 && v.mark === 'keep') && sx[0].undo === u1 + 1, 'selection of 2, then 3: both 3★ and kept, one undo step', sx);
await key('KeyY');
ok((await Promise.all(two.map(of))).every(v => v.label === 'Red') && await L(() => Object.keys(__lumina.logic().state.sel).length) === 2, 'selection, then Y: both red, still selected (a star and a label on one set)', await Promise.all(two.map(of)));
await L(() => __lumina.logic().setState({ sel: {} }));

// the large view takes the same keys
await go(c1); await key('Space', 300); await key('Digit1'); x = await of(c1);
ok(x.stars !== 1, 'large view: the 1 key rates nothing', x);
await rate(1); x = await of(c1);
ok(x.stars === 1 && x.mark === 'keep', 'large view, rate 1: one star on the photo shown', x);
await key('Escape', 300);

// ——— Save: the sidecars round-trip (Lightroom's settings untouched, xmp:Rating + xmp:Label as set)
const save = async () => {
  await L(() => { const l = __lumina.logic(); l.exSet({ result: null }); return l.runExport(); });
  await page.waitForFunction(() => { const r = __lumina.logic().state.ex; return r && r.result; }, null, { timeout: 8000 }).catch(() => {});
  return L(() => __lumina.logic().state.ex.result);
};
const read = n => { try { return fs.readFileSync(path.join(shoot, n), 'utf8'); } catch (_) { return null; } };
const res = await save();
ok(res && !res.bad, 'Save: no failures', res);
const shown = await L(ids => { const l = __lumina.logic(); return ids.map(i => l.hoStars(i)); }, [plain, lr]);
ok(shown[0] === '★★' && shown[1] === '★★★★★', 'Save lists each photo\'s own stars (★★, ★★★★★), not Settings\' 3★ on every keep', shown);
const tw = await L(() => { const l = __lumina.logic(); return [l.trayWords(22), l.trayWords(6)]; });
ok(tw[0].trayLab === '2 over target' && /22 kept · target 20/.test(tw[0].trayCta) && tw[1].trayLab === 'Picks', 'tray "22 / 20": the label says "2 over target", the tip names the target', tw);
const lrOut = read('DSC01003.xmp');
ok(lrOut && /xmp:Rating="5"/.test(lrOut) && /xmp:Label="Blue"/.test(lrOut) && !/xmp:Label="Red"/.test(lrOut), 'Save: Lightroom sidecar now 5★ Blue', lrOut && lrOut.slice(0, 200));
ok(lrOut && ['crs:Exposure2012="+0.35"', 'crs:Highlights2012="-41"', '<rdf:li>255, 255</rdf:li>', '<rdf:li>Family</rdf:li>', 'Second Shooter', 'xmpMM:OriginalDocumentID'].every(s => lrOut.includes(s)), 'Save: Lightroom\'s develop settings, keywords, creator and history untouched');
ok(fs.existsSync(path.join(shoot, 'DSC01003.xmp.lumina-bak')) && fs.readFileSync(path.join(shoot, 'DSC01003.xmp.lumina-bak'), 'utf8') === LR, 'Save: the Lightroom sidecar kept as .lumina-bak, byte for byte');
const c1Out = read('DSC01008.xmp');
ok(c1Out && /<xmp:Rating>1<\/xmp:Rating>/.test(c1Out) && /<xmp:Label>Blue<\/xmp:Label>/.test(c1Out) && c1Out.includes('<Iptc4xmpCore:CiAdrCity>Napa</Iptc4xmpCore:CiAdrCity>'), 'Save: Capture One sidecar keeps its element form: 1★, Blue kept, contact kept', c1Out);
const plOut = read('DSC01010.xmp');
ok(plOut && /xmp:Rating="2"/.test(plOut) && /xmp:Label="Blue"/.test(plOut), 'Save: a fresh sidecar carries 2★ and Blue', plOut);
const keptPlain = await L(() => { const l = __lumina.logic(); return l.data.order.filter(i => l.state.marks[i] === 'keep' && !l.starsOf(i)).map(i => l.data.byId[i].file); });
ok(keptPlain.every(f => /xmp:Rating="3"/.test(read(f.replace(/\.ARW$/, '.xmp')) || '')), 'Save: a keeper without stars of its own gets Settings\' rating (3★)', keptPlain);
// read back after a reopen: what Lumina wrote is what the tiles show
bridge.pending = shoot; await L(() => __lumina.openFolder());
await page.waitForFunction(() => { const l = __lumina.logic(); return !!(l.real && l.real.length && !l.state.realLoad && l.state.realInfo); }, null, { timeout: 30000 });
await L(() => { const l = __lumina.logic(); l.setView('cull', true); l.setState({ stars: {}, labels: {} }); }); await wait(300);   // the session's own values set aside: the sidecars alone
const back = await Promise.all([lr, c1, plain].map(of));
ok(back[0].stars === 5 && back[0].label === 'Blue' && back[1].stars === 1 && back[1].label === 'Blue' && back[2].stars === 2 && back[2].label === 'Blue', 'reopen: the sidecars Lumina wrote read back the same', back);

// ——— The ask line: "5 stars to the best of each burst", "label … blue"
await L(() => __lumina.logic().setState({ marks: {}, stars: {}, labels: {}, undo: [] })); await wait(200);
const ask = async q => { await L(q => { const l = __lumina.logic(); l.askOpen && l.askOpen(); }, q); await wait(250); await page.keyboard.type(q, { delay: 5 }); await wait(250); await key('Enter', 900); await key('Escape', 200); };
const best = await L(() => { const l = __lumina.logic(); return [...l.data.order].sort((a, b) => (l.data.byId[b].sharp || 0) - (l.data.byId[a].sharp || 0)).slice(0, 2); });
const u2 = await L(() => __lumina.logic().state.undo.length);
await ask('5 stars to the best 2');
let b2 = await Promise.all(best.map(of));
ok(b2.every(v => v.stars === 5 && v.mark === 'keep') && b2[0].undo === u2 + 1, 'ask "5 stars to the best 2": the two sharpest 5★ and kept, one ⌘Z', b2);
const pre = await Promise.all(best.map(of));
await key('Meta+KeyZ', 200);
ok((await Promise.all(best.map(of))).every((v, i) => !v.mark && v.stars !== 5), '⌘Z takes the whole ask back (stars back to what the sidecar says, nothing kept)', [pre, await Promise.all(best.map(of))]);
await ask('label the best 2 blue');
b2 = await Promise.all(best.map(of));
ok(b2.every(v => v.label === 'Blue' && !v.mark), 'ask "label the best 2 blue": blue; a label alone keeps nothing', b2);
// ("5 stars to the best of each burst" on a shoot with bursts: lumina-ask.test.mjs, the stand-in shoot here has none)

// ——— Progress line: "N of M · K kept · ~X min left", from the recent pace
const prog = await L(async () => {
  const l = __lumina.logic(), O = l.data.order, live = () => (document.querySelector('[data-lumina="live"]') || {}).textContent || '', tick = () => new Promise(r => setTimeout(r, 150));
  l.setState({ marks: {}, done: {}, armed: null }); l._pace = []; await tick();
  const a = live();
  l.setState({ marks: Object.fromEntries(O.slice(0, 3).map(i => [i, 'keep']).concat([[O[3], 'out']])) }); await tick();
  return { a, b: live(), n: O.length, anim: getComputedStyle(document.querySelector('[data-lumina="live"]')).animationName };
});
ok(prog.a.startsWith('0 of ' + prog.n), 'progress: "0 of N" before any decision', prog.a);
ok(prog.b.startsWith('4 of ' + prog.n) && !/left/.test(prog.b), 'progress: 4 decided, no estimate before 20 photos of pace', prog.b);
ok(prog.anim === 'none' || prog.anim === '', 'progress: quiet, no animation', prog.anim);
const pace = await L(() => { const l = __lumina.logic(), now = Date.now(), O = l.data.order, m = { [O[0]]: 'keep', [O[1]]: 'out' };
  l.state.marks = m; l._pace = [[now - 4 * 60000, -38]]; const fast = l.progressLine(false);          // 40 photos in the last 4 min
  l._pace = [[now - 30000, -38]]; const short = l.progressLine(false);                                    // 40 in 30 s: under a minute of pace
  l._pace = [[now - 9 * 60000, -38]]; const old = l.progressLine(false);                                  // 9 min ago: outside the 5 min window
  let idle = null; try { l._pace = [[now - 6 * 60000, 2]]; idle = l.progressLine(false); l._pace = [[now - 6 * 60000, 2]]; l.forceUpdate(); } catch (e) { idle = 'threw: ' + e.message; }   // 2 decided 6 min ago, none since: the only sample is older than the window
  return { fast, short, old, idle, pace: (l._pace || []).length, lead: l.progressLine(true), n: O.length }; });
ok(pace.fast === '2 of ' + pace.n + ' · 1 kept · ~1 min left', 'progress: 40 photos in 4 min, ' + pace.n + ' to go → "~1 min left"', pace);
ok(!/left/.test(pace.short) && !/left/.test(pace.old), 'progress: no estimate from under a minute of pace, or from a pace older than 5 min', pace);
ok(pace.idle === '2 of ' + pace.n + ' · 1 kept' && pace.pace === 1, 'progress: idle over 5 min (no decision since) keeps the last sample and says no estimate, no crash (a4fcedbd: renderVals threw on b[1])', pace);
ok(pace.lead === '2 of ' + pace.n + ' · ~1 min left' || (pace.lead.startsWith('2 of ') && !/ kept/.test(pace.lead)), 'progress: when the key bar\'s lead already says kept, the line leaves it out', pace.lead);

// screenshots for a person (LUMINA_SHOTS=<dir>): the grid with stars, labels and the progress line, then the Copies sheet
const SHOTS = process.env.LUMINA_SHOTS;
const shot = async n => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, n + '.png') }); };
if (SHOTS) { await L(() => { const l = __lumina.logic(), O = l.data.order, L5 = ['Red', 'Yellow', 'Green', 'Blue', 'Purple'];
  l.setState({ marks: Object.fromEntries(O.slice(0, 7).map((i, k) => [i, k === 4 ? 'out' : 'keep'])), stars: Object.fromEntries(O.slice(0, 6).map((i, k) => [i, (k % 5) + 1])), labels: Object.fromEntries(O.slice(1, 6).map((i, k) => [i, L5[k]])) });
  l._pace = [[Date.now() - 4 * 60000, -30]]; }); await wait(400); await shot('sort-pro-grid'); }

// ——— Settings ▸ Copies: one template, credits; the example is named the way the Mac names copies
await L(() => __lumina.logic().setState({ prefsOn: true })); await wait(250);
const field = async (k, v) => { await page.fill('[data-lumina="copy-' + k + '"]', v); await wait(120); };
await field('copyTpl', '{date}_{seq}_{orig}');
let ex = await L(() => document.querySelector('[data-lumina="copy-example"]').textContent);
ok(ex === 'e.g. 20260901_0001_DSC01001.ARW', 'Copies: the example names the shoot\'s first photo', ex);
await field('copyTpl', '{date}_{nope}');
ex = await L(() => document.querySelector('[data-lumina="copy-example"]').textContent);
ok(ex === 'name: {nope} isn\'t a field', 'Copies: a wrong field is said, in the sheet', ex);
await field('copyTpl', '{date}_{seq}_{orig}'); await field('copyBy', 'Ana Ruiz'); await field('copyRights', '© 2026 Ana Ruiz'); await field('copyEmail', 'ana@example.com');
await shot('sort-pro-copies');
ok(bridge.prefs && bridge.prefs.copyTpl === '{date}_{seq}_{orig}' && bridge.prefs.copyBy === 'Ana Ruiz' && bridge.prefs.copyRights === '© 2026 Ana Ruiz' && bridge.prefs.copyEmail === 'ana@example.com', 'Copies: set once, kept by the Mac (lumina.setPrefs)', bridge.prefs);
await L(() => __lumina.logic().setState({ prefsOn: false }));
const names = await L(N => N.names.map(c => LuminaCore.copyName(c.tpl, { original: c.orig, captured: c.captured, seq: c.seq, camera: c.camera }) === c.want).concat(N.problems.map(c => LuminaCore.copyProblem(c.tpl) === c.want)), NAMES);
ok(names.every(Boolean), 'Copies: the page names copies as CopyMeta does (copy-names.json, ' + names.length + ' cases)', names.map((v, i) => v ? null : i).filter(v => v != null));

ok(errors.length === 0, 'no page errors', errors.slice(0, 3));
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails ? fails + ' FAIL' : 'all ok');
process.exit(fails ? 1 : 0);
