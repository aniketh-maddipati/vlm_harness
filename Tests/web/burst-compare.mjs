// The burst pass (owner 2026-12-03: "personally i want to use composition as a way to get work done faster but also keep the core narrative select like app"),
// on the real Pick page with plumbing.js and the Node bridge: a 107-photo shoot (20 bursts of 4, 27 photos on their own) whose previews carry drawn faces, the
// Mac's faces (lumina.faces → SetsFaces) from a table where those faces are drawn.
//   V opens it on the first burst: the best three side by side, the proposed pick marked, a close-up of every face in the frame under the cursor with its
//   capture quality; ← → choose, K keeps, R not kept, ⏎ / ⇧⏎ next / previous burst, space one large; decisions are the shoot's (luminaState.marks, kept
//   after esc, saved with the session); one ⌘Z each, the pass going to that burst; esc gives back the canvas exactly as it was.
//   Instant: the next two bursts' previews and faces are warm; ⏎ → the next burst fully drawn (every picture decoded, faces in) is timed on a slow card
//   (40 ms a preview) and on the page's own 107-photo sample with every preview new to the browser: p50 / p95 ≤ 100 ms.
//   Composition: luminaCanvas.ops() lists bursts / burstGo / burstPick / faces with the contract; asks open the pass ("go through the bursts, eyes open
//   first", "only bursts with people", "the reception bursts, one at a time", "family formals, compare").
//   node Tests/web/burst-compare.mjs [--shots <dir>]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, tiff, Bridge, LOGIC } from './lib.mjs';
deadline('burst-compare.mjs', 300);
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null; if (shots) fs.mkdirSync(shots, { recursive: true });
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 500) : '')); if (!c) fails.push(m); };
const pct = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const browser = await pw.chromium.launch();

// ——— the shoot: 12 pictures, each with 0–3 faces drawn where the table says (emoji people on a scene), 1616 × 1080 like a Sony preview
const NF = [2, 1, 0, 3, 1, 2, 0, 1, 2, 3, 1, 0], W = 1616, H = 1080, faceAt = (k, j) => ({ x: 260 + j * 420 + (k % 3) * 40, y: 640 - (j % 2) * 80 });
const pics = await (async () => { const p = await browser.newPage(); const out = await p.evaluate(({ NF, W, H }) => {
  const r = []; for (let k = 0; k < NF.length; k++) { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, `hsl(${(k * 47) % 360},35%,70%)`); g.addColorStop(1, `hsl(${(k * 47 + 140) % 360},30%,26%)`); x.fillStyle = g; x.fillRect(0, 0, W, H);
    for (let q = 0; q < 400; q++) { x.fillStyle = `hsla(${(q * 29 + k * 13) % 360},40%,${(q * 7) % 80 + 10}%,0.5)`; x.fillRect((q * 97 + k * 31) % W, H * 0.6 + (q * 53) % (H * 0.4), 18, 6); }
    x.font = '240px "Apple Color Emoji","Noto Color Emoji",sans-serif'; for (let j = 0; j < NF[k]; j++) x.fillText('🧑', 260 + j * 420 + (k % 3) * 40, 640 - (j % 2) * 80);
    r.push(c.toDataURL('image/jpeg', 0.88).split(',')[1]); } return r; }, { NF, W, H }); await p.close(); return out.map(b => Buffer.from(b, 'base64')); })();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-bursts-')), dir = path.join(tmp, 'Wedding'); fs.mkdirSync(dir, { recursive: true });
const plan = []; { let t = 14 * 3600, b = 0, s = 0; for (let u = 0; plan.length < 107; u++) { t += 90; if (u % 2 === 0 && b < 20) { for (let j = 0; j < 4; j++) plan.push({ t: t + j, k: b % 12, burst: b, j }); b++; t += 4; } else plan.push({ t, k: (s++ * 5) % 12, burst: null, j: 0 }); } }
const hms = t => [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map(n => String(n).padStart(2, '0')).join(':');
plan.forEach((p, i) => { p.rel = 'Wedding/DSC' + (20001 + i) + '.ARW'; fs.writeFileSync(path.join(dir, 'DSC' + (20001 + i) + '.ARW'), tiff({ date: '2026:06:13 ' + hms(p.t), jpeg: pics[p.k] })); });
// the faces the Mac finds: each drawn face's box, a capture quality that differs per frame (so "eyes open first" reorders), one blink flag (ready for the model's)
const FACES = {}; plan.forEach(p => { FACES[p.rel] = Array.from({ length: NF[p.k] }, (_, j) => { const a = faceAt(p.k, j); return { box: [(a.x + 40) / W, (a.y - 190) / H, 160 / W, 170 / H], quality: +(0.28 + 0.17 * ((p.j * 3 + j + (p.burst || 0)) % 4)).toFixed(2), ...(p.burst === 1 && p.j === 0 && j === 0 ? { blink: true } : {}) }; }); });
// the ask's finds: bursts 0–4 are the reception, 12–15 the family formals (Vision's labels and the image match agree)
const REC = new Set(plan.filter(p => p.burst != null && p.burst < 5).map(p => p.rel)), FAM = new Set(plan.filter(p => p.burst >= 12 && p.burst < 16).map(p => p.rel));

const bridge = new Bridge(); bridge.faces = FACES; bridge.tags = {}; bridge.siglip = {};
plan.forEach(p => { bridge.tags[p.rel] = { labels: REC.has(p.rel) ? ['reception', 'party'] : FAM.has(p.rel) ? ['family', 'group'] : ['wedding'], faces: NF[p.k], text: [] };
  bridge.siglip[p.rel] = { reception: REC.has(p.rel) ? 0.6 : 0.001, 'family formals': FAM.has(p.rel) ? 0.6 : 0.001, family: FAM.has(p.rel) ? 0.6 : 0.001, formals: FAM.has(p.rel) ? 0.6 : 0.001 }; });
const { page, errors } = await open(browser, bridge, { ask: true, size: [1600, 1000] });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length === 107 && !l.state.realLoad; }, null, { timeout: 90000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(800);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 120) => { await page.keyboard.press(k); await wait(ms); };
const shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
const bn = () => L(() => window.luminaCanvas.burstsNow());
const marks = () => L(() => window.luminaState().marks);
const drawn = () => page.waitForFunction(() => { const n = window.luminaCanvas.burstsNow(); return n && n.drawn; }, null, { timeout: 8000 }).then(() => true, () => false);
const canvas = () => L(() => { const l = __lumina.logic(), el = l.scrollRef.current, s = l.state; return { tiles: [...document.querySelectorAll('[data-row] [data-tile]')].map(n => { const r = n.getBoundingClientRect(); return n.dataset.tile + '@' + Math.round(r.left) + ',' + Math.round(r.top); }).join(' '),
  rows: [...document.querySelectorAll('[data-lumina="row"]')].map(n => n.dataset.key).join(' '), top: el ? el.scrollTop : null, tsz: s.tsz, cur: s.cur, open: s.open || null, unf: !!s.unf, askView: s.askView ? Object.keys(s.askView).length : 0, askCv: s.askCv || 0 }; });
const G = await L(() => { const l = __lumina.logic(); return Object.values(l.data.G).filter(g => g.kind === 'burst' && g.frames.length > 1).map(g => ({ gid: g.gid, ids: g.frames.map(f => f.id), ranked: g.ranked.map(f => f.id), rels: g.frames.map(f => f.rel || f.path || f.file) })); });
ok(G.length === 20 && G.every(g => g.ids.length === 4), 'the shoot has 20 bursts of 4', G.map(g => g.ids.length));

// 1. V: the pass on the first burst, its best three side by side, the pick marked, faces close up
const home = await canvas(); const t0 = Date.now(); await key('KeyV', 0); const firstDrawn = await drawn(), firstMs = Date.now() - t0;
let b = await bn();
ok(b && b.kind === 'compare' && b.i === 0 && b.n === 20 && b.gid === G[0].gid, 'V opens the burst pass on the first burst (20 bursts)', b);
ok(b.ids.join() === G[0].ranked.slice(0, 3).join() && b.ids.includes(b.pick) && b.id === b.pick, 'its best three by focus, the cursor on the proposed pick', [b, G[0].ranked]);
const dom = () => L(() => ({ big: [...document.querySelectorAll('[data-lumina="bv"] [data-bv-big]')].map(n => n.dataset.bvId), pick: [...document.querySelectorAll('[data-lumina="bv"] [data-pick="1"] [data-bv-pick]')].length,
  cur: (document.querySelector('[data-lumina="bv"] [aria-current="true"]') || {}).dataset?.bvId, faces: (document.querySelector('[data-lumina="bv-faces"]') || {}).dataset?.faces,
  crops: [...document.querySelectorAll('[data-bv-face]')].length, q: [...document.querySelectorAll('[data-bv-q]')].map(n => n.textContent), blink: [...document.querySelectorAll('[data-bv-blink]')].map(n => n.dataset.bvBlink),
  rings: [...document.querySelectorAll('[data-lumina="bv"] [data-bv-ring]')].map(n => n.dataset.bvRing), foot: (document.querySelector('[data-lumina="bv-foot"]') || {}).textContent || '' }));
let d = await dom(); const rel0 = rel => FACES[rel];
const relOf = id => L(i => { const p = __lumina.logic().data.byId[i]; return p.rel || p.path || p.file; }, id);
let want = rel0(await relOf(b.id));
ok(firstDrawn && d.big.join() === b.ids.join() && d.pick === 1 && d.cur === b.id, 'three frames drawn, one pick badge, the cursor ring on it', [firstDrawn, d]);
ok(d.faces === String(want.length) && d.crops === want.length && d.q.join() === want.map(f => f.quality.toFixed(2)).join(), 'a close-up per face in the cursor frame, each with its raw capture quality', [d, want]);
ok(/burst 1 \/ 20/.test(d.foot) && /4 frames · best 3/.test(d.foot), 'the footer: burst 1 / 20 · 4 frames · best 3', d.foot);
await shot('1-burst-1');

// 2. keys: → moves, K keeps (green ring), R not kept (red), ⏎ / ⇧⏎ move between bursts, space one large
const m0 = await marks(); await key('ArrowRight'); b = await bn(); const k1 = b.id;
ok(k1 !== G[0].ranked[0] || b.ids.indexOf(k1) === 1, '→ moves the cursor to the next frame', b);
await key('KeyK', 200); let m = await marks(); d = await dom();
ok(m[k1] === 'keep' && Object.keys(m).length === Object.keys(m0).length + 1 && d.rings.includes('keep'), 'K keeps the frame under the cursor (green ring), nothing else changes', [m[k1], d.rings]);
await key('ArrowLeft'); const r1 = (await bn()).id; await key('KeyR', 200); d = await dom();
ok(!(await marks())[r1] && d.rings.includes('out'), 'R: not kept (red ring)', d.rings);
await key('ArrowLeft', 80); ok(/first frame/i.test(await L(() => __lumina.logic().state.toast || '')) || (await bn()).ids.indexOf((await bn()).id) === 0, '← stops at the first frame');
await shot('2-burst-1-decided');
await key('Enter', 0); await drawn(); b = await bn(); want = rel0(await relOf(b.id)); d = await dom();
ok(b.i === 1 && b.gid === G[1].gid && d.crops === want.length, '⏎: the next burst, its faces', [b.i, d.crops, want.length]);
ok(d.blink.includes('1'), 'a face that carries a blink flag shows it (ready for the model\'s)', d.blink);
await key('Shift+Enter', 0); await drawn(); b = await bn(); d = await dom();
ok(b.i === 0 && b.id === k1 && d.rings.includes('keep'), '⇧⏎: back to burst 1, on its kept frame', [b.i, b.id, k1]);
await key('Space', 150); b = await bn(); d = await dom();
ok(b.kind === 'one' && d.big.length === 1 && (await L(() => document.querySelectorAll('[data-bv-thumb]').length)) === 3, 'space: one large, the three below', [b.kind, d.big.length]);
await shot('3-one-large'); await key('Space', 150); ok((await bn()).kind === 'compare', 'space again: side by side');
// keys go nowhere else: Q would undo in the canvas, here nothing
const u0 = await L(() => __lumina.logic().state.undo.length); await key('KeyQ'); ok((await L(() => __lumina.logic().state.undo.length)) === u0 && (await bn()), 'other keys stay in the pass (Q undoes nothing)');

// 3. ⌘Z per decision: keep a frame in burst 3 and burst 4, then ⌘Z twice
await key('Enter', 0); await key('Enter', 0); await drawn(); const k3 = (await bn()).id; await key('KeyK', 150);
await key('Enter', 0); await drawn(); const k4 = (await bn()).id; await key('KeyK', 150);
m = await marks(); ok(m[k3] === 'keep' && m[k4] === 'keep', 'kept a frame in burst 3 and one in burst 4');
await key('Enter', 0); await key('Enter', 0); await drawn();
await key('Meta+z', 300); m = await marks(); b = await bn();
ok(!m[k4] && m[k3] === 'keep' && b.i === 3 && b.id === k4, '⌘Z undoes the last keep, and the pass goes to that burst and frame', [m[k4], b.i, b.id, k4]);
await key('Meta+z', 300); m = await marks(); b = await bn();
ok(!m[k3] && m[k1] === 'keep' && b.i === 2 && b.id === k3, 'the next ⌘Z the one before (burst 3)', [b.i, b.id]);
await key('Meta+Shift+z', 300); ok((await marks())[k3] === 'keep', '⇧⌘Z redoes it');

// 4. esc: the canvas exactly as it was; the decisions stay and are saved with the session
await key('Escape', 400); let back = await canvas();
ok(!(await bn()) && back.tiles === home.tiles && back.rows === home.rows && back.top === home.top && back.tsz === home.tsz && back.cur === home.cur && back.open === home.open && back.unf === home.unf, 'esc: the canvas as it was (tiles, rows, scroll, tile size, cursor, stacks)', [back, home]);
m = await marks(); ok(m[k1] === 'keep' && m[k3] === 'keep', 'the decisions stay after esc (luminaState.marks)');
await wait(900); const saved = (bridge.sessions && Object.values(bridge.sessions).map(x => typeof x === 'string' ? x : JSON.stringify(x)).join('\n')) || '';
const fk = await L(i => __lumina.logic().data.byId[i].file, k1);
ok(saved.includes(fk.replace(/\.ARW$/i, '')), 'and saved with the shoot\'s session (the bridge holds the keep)', saved.slice(0, 200));
await key('KeyV', 0); await drawn(); d = await dom(); ok(d.rings.includes('keep'), 'V again: the kept frame shows kept'); await key('Escape', 300);
// a stack open in the canvas, then V, then esc: still open
await L(() => { const l = __lumina.logic(); const c = l.layout().cells.find(c => c.t === 'stack'); l.openStack(c.gid); }); await wait(300); const opened = await canvas();
await key('KeyV', 0); await drawn(); await key('Escape', 300); back = await canvas();
ok(opened.open && back.open === opened.open && back.tiles === opened.tiles && back.top === opened.top, 'with a stack open: esc comes back to it open', [opened.open, back.open]);
await L(() => __lumina.logic().closeStack()); await wait(300);

// 5. instant: ⏎ → the next burst fully drawn on a slow card (40 ms a preview read, 30 ms a faces answer)
bridge.delayMs = 40; bridge.facesDelayMs = 30;
await L(() => { const l = __lumina.logic(); l.setState({ cur: l.data.order[0] }); }); await wait(200);
const cold0 = Date.now(); await key('KeyV', 0); await drawn(); const coldOpen = Date.now() - cold0;
const step = sh => L(async sh => { const i0 = window.luminaCanvas.burstsNow().i, t0 = performance.now(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', shiftKey: sh, bubbles: true }));
  return await new Promise(res => { const tick = () => { const n = window.luminaCanvas.burstsNow(); if (n && n.i !== i0 && n.drawn) return res(performance.now() - t0); if (performance.now() - t0 > 5000) return res(-1); requestAnimationFrame(tick); }; requestAnimationFrame(tick); }); }, sh);
const warmOk = []; const times = [];
for (let i = 0; i < 19; i++) { const n = await bn(); const next2 = [1, 2].map(k => G[n.i + k]).filter(Boolean).map(g => g.ranked.slice(0, 3)).flat(); await wait(260); /* a look: the photographer's own pause */
  warmOk.push(next2.every(id => n.warm.includes(id)) || (await bn()).warm.length >= next2.length); times.push(await step(false)); }
ok(warmOk.every(Boolean), 'the next two bursts\' frames are warmed while one shows', warmOk);
const p50 = pct(times, 0.5), p95 = pct(times, 0.95);
console.log(`     ⏎ → next burst drawn, slow card (40 ms / preview): n ${times.length} · p50 ${p50.toFixed(1)} ms · p95 ${p95.toFixed(1)} ms · first open (cold, V) ${coldOpen} ms`);
ok(times.every(t => t > 0) && p50 <= 100 && p95 <= 100, `⏎ → next burst fully drawn: p50 ${p50.toFixed(0)} ms, p95 ${p95.toFixed(0)} ms (≤ 100)`, times.map(t => Math.round(t)));
await key('Escape', 300); bridge.delayMs = 0; bridge.facesDelayMs = 0;
const timing = { card: { n: times.length, p50, p95, coldOpen } };

// 6. composition: the ops and their contract; asks open the pass
const ops = await L(() => window.luminaCanvas.ops().filter(o => ['bursts', 'burstGo', 'burstPick', 'faces'].includes(o.name)));
ok(ops.length === 4 && ops.find(o => o.name === 'burstPick').change === true && ops.find(o => o.name === 'faces').cost === 'mac', 'luminaCanvas.ops() lists bursts, burstGo, burstPick, faces', ops);
ok((await L(() => window.luminaCanvas.can({ op: 'burstGo', v: 1 }))) === 'no burst pass open' && (await L(() => window.luminaCanvas.can({ op: 'bursts', kind: 'sideways' }))) !== true, 'can(): says why not (no pass open, a bad kind)');
const pv = await L(() => window.luminaCanvas.preview({ op: 'bursts', order: 'eyes' })); ok(pv.ok && /eyes open first/.test(pv.say) && !(await bn()), 'preview(): the crumb, nothing opens', pv);
let r = await L(() => window.luminaCanvas.do({ op: 'bursts', kind: 'one' })); b = await bn(); ok(r.ok && b && b.kind === 'one', 'do({op: bursts}) opens it', r);
r = await L(() => window.luminaCanvas.do({ op: 'burstGo', v: 1 })); ok(r.ok && (await bn()).i === b.i + 1, 'do({op: burstGo}) moves on');
const before = Object.keys(await marks()).length; r = await L(() => window.luminaCanvas.do({ op: 'burstPick' })); const kp = (await bn()).id;
ok(r.ok && (await marks())[kp] === 'keep' && Object.keys(await marks()).length === before + 1, 'do({op: burstPick}) keeps the cursor frame', r);
await key('Meta+z', 300); ok(!(await marks())[kp], 'and one ⌘Z takes it back'); await key('Escape', 300);

const ask = async (q, ms = 900) => { await key('Slash', 300); await page.keyboard.type(q, { delay: 15 }); await wait(ms); await key('Enter', 1200); };
await ask('go through the bursts, eyes open first'); b = await bn();
const eyesOk = b && b.order === 'eyes' && await L(({ ids, rels }) => true, {});
ok(b && b.kind === 'compare' && b.order === 'eyes' && b.n === 20, '"go through the bursts, eyes open first": the pass, eyes first', b);
{ await drawn(); b = await bn(); const g = G[b.i], qs = await Promise.all(b.ids.map(async id => { const L0 = FACES[await relOf(id)]; return L0.length ? Math.min(...L0.map(f => f.quality)) : 0; }));
  ok(qs.every((q, i) => i === 0 || q <= qs[i - 1]), 'its frames ordered by their faces (lowest face quality, highest first)', [b.ids, qs]); }
await shot('4-eyes-first'); await key('Escape', 300);
await ask('only bursts with people', 1200); await page.waitForFunction(() => window.luminaCanvas.burstsNow(), null, { timeout: 8000 }).catch(() => {}); b = await bn();
const withPeople = G.filter(g => NF[plan.find(p => p.rel === g.rels[0]).k] > 0).length;
ok(b && b.only === 'people' && b.n === withPeople, `"only bursts with people": ${withPeople} of 20`, [b && b.n, withPeople]); await key('Escape', 300);
await ask('the reception bursts, one at a time', 1500); b = await bn();
ok(b && b.kind === 'one' && b.n === 5 && b.gid === G[0].gid, '"the reception bursts, one at a time": 5 bursts, one large', b); await shot('5-reception-one'); await key('Escape', 300);
await ask('family formals, compare', 1500); b = await bn();
ok(b && b.kind === 'compare' && b.n === 4 && b.gid === G[12].gid, '"family formals, compare": the 4 family bursts side by side', b); await key('Escape', 300);
await L(() => { try { window.luminaCanvas.reset(); } catch (_) {} __lumina.logic().setState({ askView: null, askCv: 0 }); });

// 7. the page's own 107-photo sample (browser only): every preview new to the browser, served after 40 ms; the Mac's faces stubbed (30 ms)
{ const { ctx, page: p2 } = await open(browser, null, { app: false, size: [1600, 1000], query: 'debug' });
  const jpg = pics[0]; await p2.route('**/big/**', async r => { await new Promise(z => setTimeout(z, 40)); r.fulfill({ status: 200, contentType: 'image/jpeg', body: jpg }); });
  await p2.route('**/uploads/**', r => r.fulfill({ status: 200, contentType: 'image/jpeg', body: pics[3] }));
  await p2.evaluate(`window.__l = ${LOGIC}`);
  await p2.evaluate(() => { const l = __l(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false, prefsOn: false }); window.lumina = window.lumina || {}; window.lumina.faces = rel => new Promise(r => setTimeout(() => r([{ box: [0.2, 0.3, 0.1, 0.15], quality: 0.5 }]), 30)); });
  await p2.waitForTimeout(500);
  const nb = await p2.evaluate(() => Object.values(__l().data.G).filter(g => g.kind === 'burst' && g.frames.length > 1).length);
  const T = [];
  for (let c = 0; c < 4; c++) { await p2.evaluate(c => { const l = __l(); l.data.order.forEach(id => { l.data.byId[id].lg = 'http://lumina.test/big/' + c + '/' + id + '.jpg'; }); l._fc = {}; l.setState({ cur: l.data.order[0] }); }, c); await p2.waitForTimeout(100);
    await p2.keyboard.press('KeyV'); await p2.waitForFunction(() => { const n = window.luminaCanvas.burstsNow(); return n && n.drawn; }, null, { timeout: 8000 });
    for (let i = 0; i < nb - 1; i++) { await p2.waitForTimeout(260); T.push(await p2.evaluate(async () => { const i0 = window.luminaCanvas.burstsNow().i, t0 = performance.now(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      return await new Promise(res => { const tick = () => { const n = window.luminaCanvas.burstsNow(); if (n && n.i !== i0 && n.drawn) return res(performance.now() - t0); if (performance.now() - t0 > 5000) return res(-1); requestAnimationFrame(tick); }; requestAnimationFrame(tick); }); })); }
    await p2.keyboard.press('Escape'); await p2.waitForTimeout(150); }
  const q50 = pct(T, 0.5), q95 = pct(T, 0.95); timing.sample = { bursts: nb, n: T.length, p50: q50, p95: q95 };
  console.log(`     ⏎ → next burst drawn, 107-photo sample (${nb} bursts, previews new each pass, 40 ms each): n ${T.length} · p50 ${q50.toFixed(1)} ms · p95 ${q95.toFixed(1)} ms`);
  ok(T.every(t => t > 0) && q50 <= 100 && q95 <= 100, `107-photo sample: p50 ${q50.toFixed(0)} ms, p95 ${q95.toFixed(0)} ms (≤ 100)`, T.map(t => Math.round(t)));
  await ctx.close(); }

ok(!errors.length, 'no page errors', errors.slice(0, 3));
if (shots) fs.writeFileSync(path.join(shots, 'timing.json'), JSON.stringify(timing, null, 1));
fs.rmSync(tmp, { recursive: true, force: true }); await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok'); process.exit(fails.length ? 1 : 0);
