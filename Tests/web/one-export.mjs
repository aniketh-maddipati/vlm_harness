// The one Export (lumina-export.js, owner 2026-12-11 "one import and one export page"): photos kept and clips selected on one page,
// one place for both, one ⏎. The real pages and plumbing.js; the Mac's hold on Video's Final Cut file (`sideOut`) is stood in for.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LOGIC } from './lib.mjs';
import { A, L, PICS, bridge, browser, fails, fresh, go, ok, page, pics, still, shot, wait, where } from './import-lib.mjs';

// the stand-in writes sidecars for real, so every place to save to is a folder made here
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'one-export-')), EXP = path.join(OUT, 'Exports'), ALB = path.join(OUT, 'Album'); fs.mkdirSync(EXP); fs.mkdirSync(ALB);
const side = { n: 5, at: '1-5', name: 'Kyoto.fcpxml', event: 'Kyoto', ok: true, why: '', card: false, clips: '/Users/you/Pictures/Long', pics: Array.from({ length: 5 }, (_, i) => ({ u: PICS[i + 3], name: 'C000' + (i + 1) + '.MP4', a: 16 / 9 })) };
const hold = { out: null, saves: [], slow: 0, fail: null }, was = bridge.handle.bind(bridge);
let places = null; const basePlaces = async () => places || (places = { drives: [{ name: 'T7', path: OUT, granted: 'some', free: 64e10, total: 1e12 }], places: [{ name: 'Long', path: '/Users/you/Pictures/Long', kind: 'shoot' }, { name: 'Exports', path: EXP, kind: 'kept', free: 64e10 }, { name: 'Album', path: ALB, kind: 'kept', free: 2e11 }], saveTo: null, ask: true, home: '/Users/you' });   // a new Mac asks where each time
bridge.handle = async m => {
  if (m.op === 'sideOut') { bridge.ops.push('sideOut:' + m.act); if (m.act === 'get') return hold.out; if (m.act === 'save') { hold.saves.push(m.dir); if (hold.slow) await wait(hold.slow); return hold.fail ? { ok: false, why: hold.fail } : { ok: true, path: (m.dir || side.clips) + '/Kyoto.fcpxml', name: 'Kyoto.fcpxml', folder: m.dir || side.clips, fc: true, why: '' }; } if (m.act === 'open') { hold.opened = true; return { ok: true }; } if (m.act === 'reveal') { hold.shown = true; return true; } }
  if (m.op === 'filesPlaces') return basePlaces();
  if (m.op === 'filesSaveToSet') { const p = await basePlaces(); p.saveTo = m.path === side.clips ? null : m.path; p.ask = false; return p; }
  if (m.op === 'filesPlaceAdd') { const p = await basePlaces(); p.places.push({ name: 'New place', path: path.join(OUT, 'New place'), kind: 'kept', free: 1e11 }); return { ...p, places: [...p.places] }; }
  return was(m);
};
await page.addInitScript(`window.luminaSwitch = Object.assign(window.luminaSwitch || {}, { out: true, put: () => {} });`);
const X = () => L(() => LuminaExport.state()), at = q => L(q => { const r = document.querySelector(q).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; }, q);
const calmX = () => page.waitForFunction(() => window.LuminaExport && LuminaExport.on && !LuminaExport.state().moving, null, { timeout: 8000 }).then(() => wait(250));
const there = () => page.waitForFunction(() => window.LuminaExport && LuminaExport.on && LuminaExport.state().go, null, { timeout: 10000 }).then(calmX);
const click = q => page.click(`[data-lumina="export"] ${q}`), boxes = () => L(() => [...document.querySelectorAll('[data-lumina="export"] .lx-part:not(.none)')].map(p => { const b = p.querySelector('.lx-pics').getBoundingClientRect(), T = [...p.querySelectorAll('.lx-p')].map(e => e.getBoundingClientRect()); return { b: [b.left, b.top, b.right, b.bottom], l: Math.min(...T.map(r => r.left)), t: Math.min(...T.map(r => r.top)), r: Math.max(...T.map(r => r.right)), m: Math.max(...T.map(r => r.bottom)), n: T.length, small: Math.min(...T.map(r => Math.min(r.width, r.height))) }; }));
const fills = B => B.every(b => Math.abs(b.l - b.b[0]) < 1.5 && Math.abs(b.t - b.b[1]) < 1.5 && Math.abs(b.r - b.b[2]) < 1.5 && Math.abs(b.m - b.b[3]) < 1.5);

// ---------- a shoot open, nothing from Video
bridge.shelfL = []; bridge.on('Long'); await fresh(); await go(1); await pics(); await still();
{ const t = await where('photos', 3); await page.mouse.click(t.x, t.y); await page.waitForFunction(() => __l().state.large, null, { timeout: 15000 }); await wait(500); await page.keyboard.press('Escape'); await wait(500); }
for (let i = 0; i < 9; i++) { await page.keyboard.press('k'); await wait(90); }
const kept = await L(() => __l().kept().length);
await page.keyboard.press('Meta+4'); await there(); let s = await X();
ok(kept > 0 && s.photos && s.photos.n === kept && !s.video, 'photos alone: one part, with the keeps counted', { kept, s });
ok(await L(() => !document.querySelector('[data-lumina="save-dock"]') && !document.querySelector('[data-lumina="ask-orb-dock"]')), 'the old tiles and the ask button are not there');
ok(fills(await boxes()), 'the keeps fill their part edge to edge', await boxes());
ok(/asks where the JPEGs go/.test(s.go.c[0]) && /^Sidecars only$/.test(s.places[0].c), 'beside the originals with JPEGs on: said before ⏎, the JPEGs will ask where', { go: s.go.c, p: s.places[0].c });
ok(s.places.length === 3 && s.places[0].on, 'a Mac that asks each time: here the folder the photos are in is the place to start with', s.places);
await shot('export-photos');

// ---------- both
hold.out = side; await L(() => __l().outRead()); await page.waitForFunction(() => LuminaExport.state().video); await calmX(); s = await X();
ok(s.video.n === 5 && s.video.on && s.photos.on, 'the clips selected in Video stand beside the keeps');
{ const P = await at('.lx-part.p'), V = await at('.lx-part.v'); ok(P.r < V.x && Math.abs(V.r - (1440 - 28)) < 1.5 && V.w >= 289, 'side by side, the window shared by how many', { P, V }); }
ok(fills(await boxes()) && (await boxes()).every(b => b.small > 30), 'both fill their parts', await boxes());
ok(s.lines.length === 2 && s.lines.every(l => !/dim/.test(l[1])), 'a line from each', s.lines);
ok(await L(() => [...document.querySelectorAll('[data-l="side-photos"],[data-lumina="side-photos"]')].every(e => e.getAttribute('aria-checked') !== 'true')), 'neither side is lit');
await shot('export-both');
const mid = async q => { const r = await at(q); return r.x + r.w / 2; }, ends = () => L(() => [...document.querySelectorAll('.lx-lines .l')].map(p => { const b = p.getPointAtLength(p.getTotalLength()); return b.x; }));
await click(`[data-l="place"][data-id="${EXP}"]`); await calmX(); s = await X();
{ const x = await mid(`[data-l="place"][data-id="${EXP}"]`), E = await ends(); ok(s.places[1].on && E.every(e => Math.abs(e - x) <= 10), 'a click on a place takes both lines to it', { x, E }); }
await page.keyboard.press('ArrowRight'); await calmX(); ok((await X()).places[2].on, '→ goes to the next place'); await page.keyboard.press('Meta+z'); await calmX(); ok((await X()).places[1].on, '⌘Z puts the place back', (await X()).places);

// ---------- what is saved, under each title
await click('[data-l="kind-fcp"]'); await calmX(); s = await X(); ok(!s.video.on && /dim/.test(s.lines.find(l => l[0] === 'line-v')[1]) && !/clip/.test(s.go.c[0]), 'Final Cut off: the clips stay out, their line fades', s.go); await click('[data-l="kind-fcp"]');
await click('[data-l="kind-raw"]'); await calmX(); ok((await X()).photos.kinds[0].on, 'RAW on'); await click('[data-l="kind-raw"]'); await calmX();
ok(await L(() => getComputedStyle(document.querySelector('[data-l="set-details"]')).opacity) === '0', 'Details waits for the pointer'); await page.hover('[data-lumina="export"] .lx-part.v .lx-tt'); await wait(350); ok(await L(() => getComputedStyle(document.querySelector('[data-l="set-details"]')).opacity) === '1', 'and comes with it'); await page.mouse.move(700, 60);

// ---------- one ⏎ saves both
await wait(900); await page.keyboard.press('Enter'); await wait(200); s = await X(); ok(s.go.arm && /again/.test(s.go.w) && /not looked at/.test(s.go.c[0]) && !hold.saves.length, 'rows not looked at: the square says so, nothing is saved yet', s.go);
await wait(5300); ok(!(await X()).go.arm, 'and goes back to Export after 5 s');
hold.slow = 500; bridge.ops = []; await L(() => { __l().state.seen = Object.fromEntries(__l().data.R.map(r => [r.id, true])); });
await page.keyboard.press('Enter'); await wait(120); s = await X(); ok(/of|Saving/.test(s.go.n), 'the square says it is saving', s.go); await shot('export-run');
// a save is one piece: the square never says Export again between the clips and the photos, however slow the Mac is
await page.keyboard.press('Enter'); await page.waitForFunction(() => { const n = LuminaExport.state().go.n; (window.__said = window.__said || []).push(n); return /Done|Export/.test(n); }, null, { timeout: 20000 }); await calmX(); s = await X();
ok(hold.saves.length === 1 && hold.saves[0] === EXP, 'the Final Cut file went to the place chosen, once', hold.saves);
ok(s.go.n === 'Done' && s.photos.done && s.video.done && s.lines.every(l => /ok/.test(l[1])), 'Done, both lines green', { go: s.go, p: s.photos.why, v: s.video.why, r: await L(() => __l().state.ex.result) }); await shot('export-done');
ok(s.go.open.some(o => o.id === 'fc') && s.go.open.some(o => /Finder/.test(o.t)), 'Final Cut and Finder are one click away', s.go.open); await click('[data-l="open"][data-id="fc"]'); await wait(100); ok(hold.opened, 'Open in Final Cut asks the Mac');
await page.keyboard.press('Enter'); await wait(300); ok(hold.saves.length === 1, '⏎ on Done saves nothing again'); ok(await L(() => { const g = document.querySelector('.lx-go').getBoundingClientRect(); return [...document.querySelectorAll('.lx-go button')].every(b => { const r = b.getBoundingClientRect(); return r.bottom <= g.bottom && r.right <= g.right; }); }), 'everything on Done fits in its square');
await click(`[data-l="place"][data-id="${ALB}"]`); await calmX(); ok((await X()).go.n === 'Export', 'another place: Export again');

// ---------- what goes wrong
hold.slow = 0; hold.fail = 'The disk is full.'; await L(() => __l().hoKind('xmp', false)); await L(() => __l().hoKind('jpg', false)); await calmX(); s = await X(); ok(!s.photos.on && s.video.on, 'photos off: clips alone are saved', s);
await page.keyboard.press('Enter'); await wait(400); s = await X(); ok(s.video.why === 'The disk is full.' && s.go.n === 'Export', 'a save that failed says why, and Export is there again', s.video); hold.fail = null;
{ await L(() => __l().hoKind('xmp', true)); await calmX(); const keep = hold.slow; bridge.slowOps.writeSidecars = 0; const h0 = bridge.handle; bridge.handle = async m => { if (m.op === 'writeSidecars') throw new Error('gone'); return h0(m); };
  await page.keyboard.press('Enter'); await page.waitForFunction(() => LuminaExport.state().photos.why, null, { timeout: 8000 }).catch(() => {}); s = await X(); ok(/not saved|failed/i.test(s.photos.why) && s.go.n === 'Export' && s.video.done, 'the photos break off: said under their title, and the clips stay saved', { p: s.photos, v: s.video.why, go: s.go }); bridge.handle = h0; hold.slow = keep; await L(() => __l().hoKind('xmp', false)); await calmX(); }
hold.out = { ...side, at: '2-5', ok: false, why: 'C0003 is missing.' }; await L(() => __l().outRead()); await wait(300); s = await X(); ok(!s.video.on && s.video.why === 'C0003 is missing.' && s.go.off, 'a file that failed its check is never saved', s.video);
hold.out = { ...side, at: '3-5' }; await L(() => __l().outRead()); await L(() => { __l().hoKind('jpg', true); }); await wait(200);
await click('[data-l="add"]'); await calmX(); s = await X(); ok(s.places.some(p => p.n === 'New place' && p.on), 'Add folder: the folder chosen is the place', s.places);

// ---------- every size
for (const [w, h] of [[1920, 1080], [1024, 700], [900, 1000], [640, 900]]) { await page.setViewportSize({ width: w, height: h }); await wait(200); await calmX(); const B = await boxes(), V = await L(() => { const R = q => document.querySelector(q).getBoundingClientRect(), g = R('.lx-go'), ad = R('[data-l="add"]'), st = R('.lx-strip'), K = [...document.querySelectorAll('.lx-part:not(.none)')].map(p => { const b = p.getBoundingClientRect(), k = [...p.querySelectorAll('.lx-k:not(.eph)')].pop().getBoundingClientRect(); return k.right <= b.right + 1; }); return { go: g.right <= innerWidth && g.bottom <= innerHeight, apart: st.right <= ad.left && ad.right <= g.left && ad.width >= 90, K }; });
  ok(await L(() => { const s = document.querySelector('.lx-strip').getBoundingClientRect(), b = document.querySelector('[data-l="place"][aria-checked="true"]').getBoundingClientRect(); return b.left >= s.left - 1 && b.right <= s.right + 1; }), `${w}: the place chosen is in sight`); ok(fills(B) && V.go && V.apart && V.K.every(Boolean), `${w} × ${h}: filled, nothing cut off`, { B, V }); await shot('export-' + w); }
await page.setViewportSize({ width: 1440, height: 900 });

// ---------- to each side and back
await click('[data-l="title-v"]'); await wait(400); ok((await L(() => window.__went)).slice(-1)[0] === 'video', 'the title of Video goes there'); await wait(1600);
await page.keyboard.press('Escape'); await wait(400); ok(await L(() => __l().state.view) === 'cull', 'esc: back to Sort'); await page.keyboard.press('Meta+4'); await there();
await click('.lx-part.p .lx-p >> nth=1'); await wait(500); ok(await L(() => __l().state.view === 'cull' && __l().state.large), 'a picture opens in Sort');

// ---------- from Video, with no photos open
await L(() => sessionStorage.setItem('lumina-out-from', 'video')); bridge.ops = []; await page.reload(); await there(); await L(`window.__l = ${LOGIC}`); s = await X();
ok(s.video && !s.photos && !bridge.ops.includes('openFolder'), 'from Video with no photos: the page opens on Export, clips only, nothing read', { s, ops: bridge.ops }); ok(fills(await boxes()), 'and the clips fill it'); await shot('export-video');
hold.saves = []; await wait(900); await page.keyboard.press('Enter'); await page.waitForFunction(() => LuminaExport.state().go.n === 'Done', null, { timeout: 5000 }).catch(() => {}); s = await X(); ok(hold.saves.length === 1 && hold.saves[0] === '' && s.go.n === 'Done', 'beside the originals, to start with', { saves: hold.saves, s: s.go });
await page.keyboard.press('Escape'); await wait(400); ok((await L(() => window.__went || [])).slice(-1)[0] === 'video', 'esc goes back to Video');
hold.out = { ...side, at: '4-5', card: true }; await L(() => __l().outRead()); await wait(300); s = await X(); ok(!s.places.some(p => p.id === ''), 'clips on a card: beside them is never offered', s.places);
ok(!A.errors.length, 'no errors on the page', A.errors);
fs.rmSync(OUT, { recursive: true, force: true }); await browser.close(); console.log(fails.length ? `FAILED ${fails.length}` : 'all ok'); process.exit(fails.length ? 1 : 0);
