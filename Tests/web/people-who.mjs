// Who's who on Pick (Debug builds; owner 2026-12-03: "upload a photo of the bride or groom and any important people and name", names + matching, kept in the app's own
// shoot folder, one button deletes them). lumina.people → SetsAskPeople (Vision face prints on the Mac, PeopleMatch across the shoot); LuminaAsk.whoTiers / coupleAges.
//   - the words: the bride, the groom, the couple, the bride's / groom's family, a name the photographer gave;
//   - the view: asked for when a people word needs someone not named yet; stays until × or esc; never hides a photo;
//   - a photo per person: dropped on the slot, chosen, the photo you're on, or one that arrived by AirDrop; names kept (a fresh page shows them again);
//   - the asks in tiers (sure, maybe, the rest), and "aunts and uncles" read against the couple's own faces once they are named;
//   - every add, remove, rename and Delete all is one ⌘Z; esc puts the view away; no numbers outside Debug; Release has none of it.
//   node Tests/web/people-who.mjs [--shots <dir>]
import fs from 'fs'; import os from 'os'; import path from 'path'; import { createRequire } from 'module';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';
deadline('people-who.mjs', 300);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 600) : '')); if (!c) fails.push(m); };
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

// ——— 1. the words and the maths, without a page
const A = createRequire(import.meta.url)(path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../design/handoff/lumina-cull/lumina-ask.js'));
{ const it = [{ id: 1, kind: 'photo', date: 1 }]; it.people = ['Priya', 'Arjun Rao']; const cx = A.context(it);
  const words = { 'the bride': 'bride', 'photos of the groom': 'groom', 'the couple': 'couple', 'bride and groom': 'couple', "the bride's family": 'bride-family', 'bride’s side': 'bride-family', "the groom's family": 'groom-family', 'priya': 'Priya', 'arjun rao': 'Arjun Rao' };
  for (const [q, v] of Object.entries(words)) { const P = A.parse(q + ' ', cx).st; const w = P.scope.find(x => x.k === 'who'); ok(P.unknown.length === 0 && w && w.v === v, `"${q}" reads as who ${v}`, P); }
  const P0 = A.parse('priya ', A.context([{ id: 1, date: 1 }])).st; ok(!P0.scope.some(x => x.k === 'who'), 'a name nobody gave is not a person', P0.scope); }
{ const people = [{ id: 'b', name: 'Priya', role: 'bride' }, { id: 'g', name: 'Arjun', role: 'groom' }, { id: 'a', name: 'Asha', role: 'other', side: 'bride' }];
  const match = { r1: [{ who: 'b', tier: 1 }], r2: [{ who: 'b', tier: 2 }, { who: 'g', tier: 1 }], r3: [{ who: 'a', tier: 1 }], r4: [{ who: 'b', tier: 1 }, null], r5: [null] };
  const W = A.whoTiers(people, match, { tiers: { older: { r4: 1 } } });
  ok(W.r1.bride === 1 && W.r1.Priya === 1 && !W.r1.couple, 'whoTiers: the bride by role and by name', W.r1);
  ok(W.r2.couple === 2 && W.r2.groom === 1, 'the couple: both in the photo, maybe when one is maybe', W.r2);
  ok(W.r3['bride-family'] === 1 && W.r3.Asha === 1, "someone named on the bride's side is her family, sure as matched", W.r3);
  ok(W.r4['bride-family'] === 2 && !W.r5, "the bride beside an older face: her family, maybe; a photo with nobody named is the rest", [W.r4, W.r5]);
  ok(JSON.stringify(A.coupleAges(people, match, { r1: [{ age: 33 }], r2: [{ age: 30 }, { age: 34 }], r3: [{ age: 60 }] })) === '[33,34]', 'coupleAges: the couple\'s sure faces only', A.coupleAges(people, match, { r1: [{ age: 33 }], r2: [{ age: 30 }, { age: 34 }] })); }

// ——— 2. the page: 24 photos; the couple a few faces, their friends most of the shoot (the model ages both mid-thirties), relatives at 44
const browser = await pw.chromium.launch();
const N = 24, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-who-')), dir = path.join(tmp, 'Wedding'); fs.mkdirSync(dir, { recursive: true });
const names = Array.from({ length: N }, (_, i) => 'DSC0' + (8001 + i) + '.ARW'), rel = i => 'Wedding/' + names[i];
const clock = i => '15:' + String((i < 8 ? 0 : i < 16 ? 20 : 40) + (i % 8)).padStart(2, '0') + ':00';
const JP = await makeJpegs(browser, N); JP.forEach((j, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:11:28 ' + clock(i), jpeg: j })));
const box = [0.4, 0.2, 0.1, 0.15], F = (who, tier, age) => ({ who, tier, age });
const SHOOT = { 0: [F('bride', 1, 33)], 1: [F('bride', 2, 33)], 2: [F('groom', 1, 34)], 3: [F('bride', 1, 33), F('groom', 1, 34)], 20: [F('bride', 1, 33), F(null, 0, 44)], 21: [F('bride', 2, 33), F('groom', 1, 34)],
  12: [F('Asha', 1, 37)], 16: [F(null, 0, 44)], 17: [F(null, 0, 44)], 18: [F(null, 0, 45)], 19: [F(null, 0, 44)] };
for (const i of [4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15]) SHOOT[i] = [F(null, 0, i % 2 ? 37 : 38)];
const bridge = new Bridge(); bridge.tags = {}; bridge.ages = {}; bridge.who = { people: [], faces: {}, face: '', peek: {} };
for (let i = 0; i < N; i++) { const f = SHOOT[i] || []; bridge.tags[rel(i)] = { labels: ['people'], faces: f.length, text: [] }; bridge.ages[rel(i)] = f.map(x => ({ box, age: x.age, sure: 0.9 })); bridge.who.faces[rel(i)] = f.map(x => (x.who ? { who: x.who, tier: x.tier } : null)); }
const { page, errors } = await open(browser, bridge, { ask: true, query: 'debug', size: [1600, 1000] });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(800);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 250) => { await page.keyboard.press(k); await wait(ms); };
const type = async t => { await page.keyboard.type(t, { delay: 12 }); await wait(400); };
const shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
const blur = () => L(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
const idOf = await L(() => { const l = __lumina.logic(), o = {}; l.data.order.forEach(id => { o[l.data.byId[id].path] = id; }); return o; });
const ID = i => idOf[rel(i)], ids = a => a.map(ID).sort();
const view = () => L(() => { const l = __lumina.logic(), Lo = l.layout(), s = l.state, cur = window.luminaCanvas.current ? window.luminaCanvas.current() : null, el = document.querySelector('[data-lumina="people"]');
  return { rows: (() => { const R = Lo.rows.filter(r => !r.bar), dv = {}; document.querySelectorAll('[data-lumina="band-divider"]').forEach(e => { dv[e.getAttribute('data-band')] = e.textContent.trim(); }); if (!(cur && cur.bands)) return R.map(r => ({ label: r.r.m.time, ids: r.r.ids.slice(), hide: !!r.hide })); const out = []; cur.bands.forEach((b, k) => { const in_k = R.filter(r => r.r.m.band === k); if (b.rest) in_k.forEach(r => out.push({ label: r.r.m.time, ids: r.r.ids.slice(), hide: !!r.hide })); else out.push({ label: dv[k] || b.name, ids: in_k.flatMap(r => r.r.ids), hide: in_k.some(r => r.hide) }); }); return out; })(), cells: Lo.cells.length, askCv: s.askCv || 0, groupBy: cur && (cur.bands ? 'tier' : cur.groupBy) || null, /* tiers are the canvas's bands (hot/dev 8f353fdf): one row per named band, labelled by its divider; then the rest's own time rows */
    why: s.ask ? s.ask.why || '' : '', report: s.ask && s.ask.done ? s.ask.done.report : '', undo: s.undo.length,
    ppl: el ? { slots: [...el.querySelectorAll('[data-lumina="people-slot"]')].map(x => ({ role: x.getAttribute('data-role'), has: x.getAttribute('data-has') === 'true', name: x.querySelector('[data-lumina="people-name"]').value, found: (x.querySelector('[data-lumina="people-found"]') || {}).textContent || '', face: !!x.querySelector('[data-lumina="people-face"]') })),
      msg: (el.querySelector('[data-lumina="people-msg"]') || {}).textContent || '', arrivals: el.querySelectorAll('[data-lumina="people-arrival"]').length, del: !!el.querySelector('[data-lumina="people-delete"]') } : null }; });
const divIs = (got, want) => got === want || got === want + ' of ' + N;   // a band's divider: "name · n", or "name · n of N" (the canvas's wording)
const allThere = v => v.cells === N && new Set(v.rows.flatMap(r => r.ids)).size === N && !v.rows.some(r => r.hide);
const ask = async (q, ms = 800) => { await blur(); await key('Slash', 300); await type(q); await key('Enter', ms); return view(); };
const undoAsk = async () => { await blur(); await wait(100); const v = await view(); if (v.askCv > 0) { await page.keyboard.press('Meta+KeyZ'); await wait(500); } };
const slot = (role, k = 0) => page.locator(`[data-lumina="people"] [data-lumina="people-slot"][data-role="${role}"]`).nth(k);
const named = () => bridge.who.people.map(p => p.name + ':' + p.role).join(',');
const jpg = path.join(tmp, 'face.jpg'); fs.writeFileSync(jpg, JP[5]);   // a picture to stand for a face photo (the stand-in Mac finds its face)

bridge.who.face = fs.readFileSync(jpg).toString('base64'); bridge.who.peek['IMG_7.HEIC'] = 'data:image/jpeg;base64,' + bridge.who.face;
ok(await L(() => !!(window.lumina.people && typeof window.lumina.people.match === 'function')), 'plumbing offers lumina.people (Debug)');
let v = await view(); ok(v.ppl === null && allThere(v), 'home: no who’s who card, 24 photos');

// before anyone is named: "aunts and uncles" reads against the shoot's own guess (the friends are its young cohort: the relatives only maybe), and the view asks for the couple
v = await ask('aunts and uncles', 900);
await page.waitForFunction(() => (__lumina.logic().state.askCv || 0) > 0, null, { timeout: 8000 }).catch(() => {}); await wait(400); v = await view();
const guessTop = v.rows[0];
ok(v.groupBy === 'tier' && guessTop && /maybe/.test(guessTop.label) && JSON.stringify(guessTop.ids.slice().sort()) === JSON.stringify(ids([16, 17, 18, 19, 20])), 'nobody named: the relatives at 44 only maybe (the shoot’s young cohort is the friends at 37)', [v.rows.slice(0, 2), v.why]);
ok(v.ppl && v.ppl.slots.length === 3 && /bride and groom/.test(v.ppl.msg), 'the who’s who card opens and asks for the bride and groom: three slots', v.ppl);
ok(allThere(v), 'nothing hidden with the card open: all 24 photos in the layout', v.cells);
await shot('1-asks-for-couple');
await undoAsk(); v = await view(); ok(v.askCv === 0 && v.ppl, 'one ⌘Z puts the canvas back; the card stays', [v.askCv, !!v.ppl]);

// a name says nothing yet: the line says who to name, the card says it too, the canvas stays
v = await ask('the bride');
ok(/name the bride first/.test(v.why) && v.askCv === 0 && v.ppl && /name the bride first/.test(v.ppl.msg), '"the bride" with nobody named: "name the bride first", the canvas untouched', [v.why, v.ppl && v.ppl.msg]);
await key('Escape', 250); await blur();

// the bride: her name typed, a photo dropped on her slot
await slot('bride').locator('[data-lumina="people-name"]').click(); await page.keyboard.type('Priya', { delay: 10 }); await wait(150);
await L(async ({ b64 }) => { const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), f = new File([bin], 'priya.jpg', { type: 'image/jpeg' }), dt = new DataTransfer(); dt.items.add(f);
  const el = document.querySelector('[data-lumina="people-slot"][data-role="bride"]'); el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, { b64: fs.readFileSync(jpg).toString('base64') });
await wait(700); v = await view();
const a0 = (bridge.who.added || [])[0];
ok(a0 && a0.role === 'bride' && a0.name === 'Priya' && a0.from === 'file' && a0.src === 'image', 'a photo dropped on the bride’s slot goes to the Mac with her name', a0);
ok(v.ppl.slots[0].has && v.ppl.slots[0].face && v.ppl.slots[0].name === 'Priya', 'her slot shows her face and name', v.ppl.slots[0]);

// the groom: choose…
await slot('groom').locator('[data-lumina="people-name"]').click(); await page.keyboard.type('Arjun', { delay: 10 }); await wait(100);
{ const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 4000 }).catch(() => null), slot('groom').locator('[data-lumina="people-choose"]').click()]); if (fc) await fc.setFiles(jpg); }
await wait(700); const a1 = (bridge.who.added || [])[1];
ok(a1 && a1.role === 'groom' && a1.name === 'Arjun' && a1.from === 'file', 'choose… a photo of the groom', a1);

// someone important on the bride's side, from the photo you're on
await L(id => __lumina.logic().setState({ cur: id }), ID(12)); await wait(150);
const other = () => page.locator('[data-lumina="people"] [data-lumina="people-slot"][data-role="other"][data-has="false"]');
await other().locator('[data-lumina="people-name"]').click(); await page.keyboard.type('Asha', { delay: 10 }); await wait(100);
await other().locator('[data-lumina="people-side"]').click(); await wait(150);
await other().locator('[data-lumina="people-here"]').click(); await wait(700);
const a2 = (bridge.who.added || [])[2];
ok(a2 && a2.role === 'other' && a2.name === 'Asha' && a2.side === 'bride' && a2.from === 'shoot' && a2.src === rel(12), 'this photo: Asha, the bride’s side, from the photo you’re on', a2);

// AirDrop: a HEIC from a phone shows in the card; a click names the next empty slot
await L(() => { if (window.__lumina.phoneAirdrop) window.__lumina.phoneAirdrop({ raws: [], lossy: ['IMG_7.HEIC'] }); else __lumina.logic().pplArrived(['IMG_7.HEIC']); }); await wait(400);
v = await view(); ok(v.ppl.arrivals === 1, 'a photo that arrived by AirDrop shows in the card', v.ppl);
ok(!(await L(() => { const a = __lumina.logic().state.adNew; return a && ((a.lossyN || []).length || a.lossy); })), 'the card took it: no "came as HEIC" note on the Phone page for it');
await page.locator('[data-lumina="people-arrival"]').first().click(); await wait(700);
const a3 = (bridge.who.added || [])[3]; v = await view();
ok(a3 && a3.from === 'airdrop' && a3.src === 'IMG_7.HEIC' && a3.role === 'other' && !a3.side && bridge.who.people.length === 4, 'one click: the AirDropped photo names the next empty slot', [a3, named()]);
await shot('2-four-named');

// remove, ⌘Z brings back; ⌘Z again takes back the AirDrop add: one ⌘Z each
await blur(); const u0 = (await view()).undo;
await page.locator('[data-lumina="people-slot"][data-role="other"][data-has="true"]').nth(1).locator('[data-lumina="people-remove"]').click(); await wait(500);
ok(bridge.who.people.length === 3 && (await view()).undo === u0 + 1, 'remove: three left, one undo step', named());
await blur(); await page.keyboard.press('Meta+KeyZ'); await wait(500);
ok(bridge.who.people.length === 4, '⌘Z: the one removed is back', named());
await page.keyboard.press('Meta+KeyZ'); await wait(500);
ok(bridge.who.people.length === 3 && !bridge.who.people.some(p => p.from === 'airdrop'), '⌘Z again: the AirDrop add taken back', named());

// rename, ⌘Z
await slot('bride').locator('[data-lumina="people-name"]').click(); await page.keyboard.press('End'); await page.keyboard.type(' R', { delay: 10 }); await page.keyboard.press('Enter'); await wait(500);
ok(bridge.who.people.find(p => p.role === 'bride').name === 'Priya R', 'rename: Priya R', named());
await blur(); await page.keyboard.press('Meta+KeyZ'); await wait(500);
ok(bridge.who.people.find(p => p.role === 'bride').name === 'Priya', '⌘Z: Priya again', named());

// found across the shoot (Debug shows the counts)
v = await view(); ok(v.ppl.slots[0].found === '3 sure · 2 maybe' && v.ppl.slots[1].found === '3 sure · 0 maybe', 'Debug: each person’s photos found, sure and maybe', v.ppl.slots.map(x => x.found));

// esc puts the card away; "who's who" brings it back with the names kept
await blur(); await key('Escape', 300); v = await view(); ok(v.ppl === null && allThere(v), 'esc: the card goes, the canvas as it was', v.ppl);
v = await ask('who’s who', 500); ok(v.ppl && v.ppl.slots.filter(x => x.has).map(x => x.name).join(',') === 'Priya,Arjun,Asha', '"who’s who" opens it again: Priya, Arjun, Asha kept', v.ppl && v.ppl.slots);
await blur(); await key('Escape', 300);

// the asks, in tiers, nothing hidden
const tiers = async (q, sure, maybe, label) => { v = await ask(q, 900); const S = v.rows[0], M = v.rows[1];
  ok(v.groupBy === 'tier' && S && JSON.stringify(S.ids.slice().sort()) === JSON.stringify(ids(sure)) && (!maybe.length || (M && JSON.stringify(M.ids.slice().sort()) === JSON.stringify(ids(maybe)))) && (!label || divIs(S.label, label)) && allThere(v),
    `"${q}": sure ${sure.join(' ')}${maybe.length ? ', maybe ' + maybe.join(' ') : ''}, then the rest, nothing hidden`, [v.rows.slice(0, 2), v.why]); await undoAsk(); };
await tiers('the bride', [0, 3, 20], [1, 21], 'the bride · 3');
await shot('3-the-bride');
await tiers('priya', [0, 3, 20], [1, 21]);
await tiers('the couple', [3], [21]);
await tiers("the bride's family", [12], [20]);
v = await ask("the groom's family"); ok(/no photos of the groom's family/.test(v.why) && v.askCv === 0, "nobody named on the groom's side and no older face with him: said, the canvas stays", v.why); await key('Escape', 200);

// "aunts and uncles" now reads against the couple's own faces: the relatives at 44 are sure
v = await ask('aunts and uncles', 900); await page.waitForFunction(() => (__lumina.logic().state.askCv || 0) > 0, null, { timeout: 8000 }).catch(() => {}); await wait(300); v = await view();
const co = await L(() => { const c = __lumina.logic()._ag && __lumina.logic()._ag.co; return c && { anchored: c.anchored, young: c.young, say: c.say }; });
ok(co && co.anchored === 6 && co.young.median === 33.5 && /the couple, 6 faces/.test(co.say), 'the cohort is anchored on the couple: their six sure faces, median 33.5', co);
ok(v.rows[0] && divIs(v.rows[0].label, 'older relatives · 5') && JSON.stringify(v.rows[0].ids.slice().sort()) === JSON.stringify(ids([16, 17, 18, 19, 20])) && allThere(v), 'aunts and uncles: the relatives at 44 sure now (were maybe), nothing hidden', [guessTop, v.rows[0]]);
await shot('4-anchored');
await undoAsk();

// Delete all from this Mac, ⌘Z
v = await ask('who’s who', 400); await blur();
await page.locator('[data-lumina="people-delete"]').click(); await wait(500);
ok(bridge.who.people.length === 0 && (bridge.who.n || 0) >= 4, 'Delete all: nobody named on the Mac', named());
v = await view(); ok(v.ppl.slots.length === 3 && !v.ppl.slots.some(x => x.has) && !v.ppl.del, 'the card is empty again', v.ppl);
await blur(); await page.keyboard.press('Meta+KeyZ'); await wait(600);
ok(bridge.who.people.map(p => p.name).sort().join(',') === 'Arjun,Asha,Priya', '⌘Z: all three back', named());

// not Debug: no numbers
await L(() => { window.__dbgWas = [location.search, window.lumina.debug]; history.replaceState(null, '', location.pathname); window.lumina.debug = false; __lumina.logic().forceUpdate(); }); await wait(300);
v = await view(); ok(v.ppl && v.ppl.slots[0].found === 'found in the shoot' && !v.ppl.slots.some(x => /\d/.test(x.found)), 'not Debug: “found in the shoot”, no counts', v.ppl.slots.map(x => x.found));
await blur(); await key('Escape', 200);
v = await ask('the bride', 900); ok(v.rows[0] && /^the bride( · \d+( of \d+)?)?$/.test(v.rows[0].label) && v.rows[1] && v.rows[1].label === 'maybe' && !/\d/.test(v.report), 'not Debug: "the bride", then a quiet "maybe" with no count, no numbers on the line', [v.rows.slice(0, 2).map(r => r.label), v.report]);
await undoAsk();
await L(() => { history.replaceState(null, '', location.pathname + window.__dbgWas[0]); window.lumina.debug = window.__dbgWas[1]; });
ok(errors.length === 0, 'no page errors', errors);
await page.context().close();

// a fresh page on the same shoot: the names come back from the Mac
{ const { page: p2, errors: e2 } = await open(browser, bridge, { ask: true, query: 'debug', size: [1600, 1000] });
  bridge.pending = dir; await p2.evaluate(() => __lumina.openFolder());
  await p2.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
  await p2.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); l.pplOpen(''); }); await p2.waitForTimeout(800);
  const got = await p2.evaluate(() => [...document.querySelectorAll('[data-lumina="people-slot"][data-has="true"] [data-lumina="people-name"]')].map(x => x.value));
  ok(got.join(',') === 'Priya,Arjun,Asha', 'a fresh page: Priya, Arjun, Asha shown again (kept by the Mac)', got);
  ok(e2.length === 0, 'no page errors (fresh page)', e2); await p2.context().close(); }

// Release: no lumina.people, no card, the words don't open it
{ const rb = new Bridge(); rb.release = true; const { page: p3, errors: e3 } = await open(browser, rb, { ask: true, size: [1400, 900], config: { loopback: false, debug: false } });
  rb.pending = dir; await p3.evaluate(() => __lumina.openFolder());
  await p3.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
  const r = await p3.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); return { has: !!(window.lumina && window.lumina.people), open: l.pplOpen('') }; }); await p3.waitForTimeout(300);
  ok(!r.has && !r.open && !(await p3.$('[data-lumina="people"]')) && !(rb.refused || []).includes('askPeople'), 'Release: no lumina.people, no card, the op never asked', [r, rb.refused]);
  ok(e3.length === 0, 'no page errors (Release)', e3); await p3.context().close(); }

await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\n${fails.length} failed` : '\nall ok'); process.exit(fails.length ? 1 : 0);
