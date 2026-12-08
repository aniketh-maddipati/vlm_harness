// Hold A: Auto's three (darker, Auto, brighter), held as V's variations are (2026-12-07). A tap is Auto as before and a
// second tap undoes it; held, the three open, ← → or the pointer chooses, letting go takes one. A side one is the owner's
// own finish: the shoot's next Auto follows it (per-shoot carry). The real page with plumbing.js and the Node stand-in for
// SetsBridge (its `auto` op answers one fixed look for every RAW), on 12 synthetic ARWs, in Chromium, by the keyboard.
//   node Tests/web/edit-auto-three.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, open, makeJpegs, makeShoot, Bridge, deadline } from './lib.mjs';

deadline('edit-auto-three.mjs', 180);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };

const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-three-')), dir = path.join(tmp, '2026-09-01'), jpegs = await makeJpegs(browser, 12);
makeShoot(dir, jpegs);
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
const st = () => E(`const p = E.p(), L = E.look(p), sp = E.state.spec; return { ev: L.ev, hl: L.hl, wh: L.wh, n: Object.keys(L).length, tag: E.state.tags[E.key(p)] || '', footer: E.state.footer, spec: sp ? { auto: !!sp.auto, sel: sp.sel } : null, undo: !!(E._auto && E._auto.key === E.key(p)) };`);
const distinct = await E(`const seen = new Set(), out = []; E.data.P.forEach((q, i) => { const k = E.key(q); if (!seen.has(k)) { seen.add(k); out.push(i); } }); return out;`);
const go = async i => { await E(`E.goId(E.data.P[a].id);`, distinct[i]); await page.waitForTimeout(160); await E(`E.resetAll(); E._auto = null;`); await page.waitForTimeout(80); };
const tap = async () => { await page.keyboard.down('a'); await page.waitForTimeout(60); await page.keyboard.up('a'); await page.waitForTimeout(260); };

// 1. a tap is Auto, at once; a second tap undoes it; nothing opens
await go(2);
await page.keyboard.down('a'); await page.waitForTimeout(40);
const down = await st();
await page.keyboard.up('a'); await page.waitForTimeout(400);
const t1 = await st();
ok(down.ev === 0.35 && t1.ev === 0.35 && t1.tag === 'auto' && !t1.spec, 'tap A: Auto on the press, nothing opens', [down, t1]);
await tap();
const t2 = await st();
ok(t2.n === 0 && /Auto undone/.test(t2.footer) && !t2.spec, 'tap A again: undone', t2);

// 2. held: the three open on Auto, the middle one chosen; the cells are named
await page.keyboard.down('a'); await page.waitForTimeout(520);
const h1 = await st();
ok(h1.ev === 0.35 && h1.spec && h1.spec.auto && h1.spec.sel === 1, 'hold A: Auto is set and its three open, Auto chosen', h1);
const cells = await page.evaluate(() => { const E = window.luminaState.__owner, v = E.specView(); return v && { title: v.title, sub: v.sub, t: v.cells.map(c => c.t) }; });
ok(cells && /^Auto · darker, as set, brighter$/.test(cells.title) && cells.t.join() === 'darker,Auto,brighter' && /let go of A/.test(cells.sub), 'the three are named, and how to take one', cells);
if (process.env.LUMINA_SHOT) await page.screenshot({ path: process.env.LUMINA_SHOT });   // a picture of the three, for a person
const shown = await page.evaluate(() => document.body.innerText.includes('brighter') && document.body.innerText.includes('darker'));
ok(shown, 'they are on the page');
// → then let go: brighter is taken, as the owner's own finish
await page.keyboard.press('ArrowRight'); await page.waitForTimeout(60);
ok((await st()).spec.sel === 2, '→ moves to brighter');
await page.keyboard.up('a'); await page.waitForTimeout(400);
const h2 = await st();
ok(h2.ev === 0.65 && h2.hl === -70 && h2.tag === 'auto>0.35,-70,54,13,-20,6,15;pick=1' && !h2.spec, 'let go: brighter taken (+0.30 EV on Auto), the rest of Auto kept, no longer an untouched Auto: the tag keeps what Auto set and the pick', h2);
ok(/Auto, brighter/.test(h2.footer) && /follows/.test(h2.footer) && h2.undo, 'the footer says so, and A again still undoes the whole Auto', h2.footer);

// 3. the pick is a label: the next photo's Auto follows it
await E(`E.goId(E.data.P[a].id);`, distinct[3]); await page.waitForTimeout(160); await E(`E._auto = null;`);
await tap();
const n1 = await st();
ok(n1.ev === 0.5 && /follows 1 edit here/.test(n1.footer), 'next photo, tap A: Auto is brighter by the carry of that pick (+0.35 → +0.50)', n1);

// 4. held on a photo Auto already set: no undo, the three open; ← and let go takes darker; a tap then undoes all of it
await page.keyboard.down('a'); await page.waitForTimeout(520);
const k1 = await st();
ok(k1.ev === 0.5 && k1.spec && k1.spec.auto, 'hold A on an Auto: it stays, the three open', k1);
await page.keyboard.press('ArrowLeft'); await page.keyboard.up('a'); await page.waitForTimeout(400);
const k2 = await st();
ok(k2.ev === 0.2 && /Auto, darker/.test(k2.footer), 'let go on darker: −0.30 EV', k2);
await tap();
const k3 = await st();
ok(/Auto undone/.test(k3.footer) && k3.ev !== 0.2, 'tap A: the whole Auto undone', k3);

// 5. held and let go on the middle: Auto as set, still an untouched Auto; esc closes with nothing changed
await go(5);
await page.keyboard.down('a'); await page.waitForTimeout(520); await page.keyboard.up('a'); await page.waitForTimeout(400);
const m1 = await st();
ok(m1.tag === 'auto' && !m1.spec && /Auto, as set/.test(m1.footer), 'let go on the middle: Auto as set', m1);
await page.keyboard.down('a'); await page.waitForTimeout(520); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Escape'); await page.waitForTimeout(80);
const m2 = await st();
await page.keyboard.up('a'); await page.waitForTimeout(400);
const m3 = await st();
ok(!m2.spec && m3.ev === m1.ev && m3.tag === 'auto', 'esc while held: closed, nothing changed, letting go does nothing', [m2, m3]);

// What was changed after Auto: the tag keeps what Auto set once the owner moves on, undo gives the untouched Auto back, and the
// shoot's log counts it (LuminaCore.autoLog through Edit's autoLog).
await go(5); await tap();
const before = await E(`return E.autoLog();`), set = await st();   // Auto here carries from the pick above: read what it set
await E(`E.setLook(E.p(), { ...E.look(E.p()), sh: 40, crop: [0, 0, 0.9, 0.9] });`); await page.waitForTimeout(80);
const e1 = await st(), log1 = await E(`const g = E.autoLog(), k = E.key(E.p()); return { n: g.n, kept: g.kept, changed: g.changed, picks: g.picks, row: g.rows.find(r => r.key === k), sh: g.lean.sh };`);
ok(set.tag === 'auto' && e1.tag === 'auto>' + set.ev + ',-70,54,13,-20,6,15' && log1.row && !log1.row.kept && log1.row.d.sh === -14 && Object.keys(log1.row.d).length === 1, 'a slider moved after Auto: the tag keeps what Auto set, the log says Shadows −14 and nothing else', [e1.tag, log1]);
ok(log1.n === before.n && log1.kept === before.kept - 1 && log1.changed === before.changed + 1, 'the shoot\'s count moves one photo from kept to changed', [before.n, before.kept, before.changed, log1.n, log1.kept, log1.changed]);
await E(`E.setLook(E.p(), { ...E.look(E.p()), sh: 54 });`); await page.waitForTimeout(80);
const e2 = await st(), log2 = await E(`const g = E.autoLog(); return g.rows.find(r => r.key === E.key(E.p()));`);
ok(e2.tag === e1.tag && log2.kept, 'moved back to what Auto set (the crop stays): kept again, the tag still Auto\'s', [e2.tag, log2]);
await E(`E.undo(); E.undo();`); await page.waitForTimeout(80);
ok((await st()).tag === 'auto', '⌘Z twice: the untouched Auto again');
const picks = await E(`return E.autoLog().picks;`);
ok(picks.brighter >= 1, 'the brighter pick taken earlier is in the log', picks);

// Help ▸ Save Auto Log…: the shoot's log as one file, through the page's own download (the app shows its save panel for it)
await page.waitForTimeout(500);                                   // Edit saves its looks 250 ms after a change
const file = await page.evaluate(() => __lumina.logic().autoLogFile());
const pickRow = file.rows.find(r => r.pick === 1);
ok(file.v === 1 && file.n === file.rows.length && file.n >= 2 && file.kept + file.changed === file.n && file.picks.brighter === 1, 'the log file: every Auto of the shoot, kept or changed, and the picks', { n: file.n, kept: file.kept, changed: file.changed, picks: file.picks });
ok(pickRow && /DSC0\d+\.ARW$/.test(pickRow.files[0]) && pickRow.auto.ev === 0.35 && pickRow.look.ev === 0.65 && pickRow.moved.ev === 0.3 && !pickRow.kept && pickRow.iso === 400 && Math.abs(pickRow.exp - 1 / 250) < 1e-9, 'a row names its file, what Auto set, what is there now, and the camera\'s exposure', pickRow);
const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => window.luminaCommand('autoLog'))]);
const saved = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
ok(dl.suggestedFilename() === 'lumina-auto-log.json' && saved.n === file.n && saved.rows.length === file.rows.length, 'the menu command saves it as lumina-auto-log.json', [dl.suggestedFilename(), saved.n]);

ok(errors.length === 0, 'no page errors', errors.slice(0, 3));
await ctx.close(); await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\nFAIL ${fails.length}` : '\nPASS');
process.exit(fails.length ? 1 : 0);
