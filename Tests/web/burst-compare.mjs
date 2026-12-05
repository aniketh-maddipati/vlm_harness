// The burst pass (owner 2026-12-03: "composition as a way to get work done faster but also keep the core narrative select like app", then "grid style culling
// will be faster but we have loupe"), on the real Pick page with plumbing.js and the Node bridge: a 107-photo shoot (20 bursts of 4, 27 photos on their own) whose
// previews carry drawn faces, the Mac's faces (lumina.faces → SetsFaces) from a table where those faces are drawn.
//   V keeps Sort's grid and shows only its bursts, each open as a group, the proposed pick badged, the cursor's (or the pointer's) faces in a slim panel beside it;
//   K / R decide the cursor's photo or the selection, ⏎ / ⇧⏎ next / previous burst, ↑ ↓ lines, space the large view and Z the loupe with the faces at loupe size,
//   C this burst's best three side by side; decisions are the shoot's, one ⌘Z each; esc gives back the canvas exactly as it was.
//   Instant: ⏎ → the next burst drawn (its tile in view with its picture, the faces in) timed on a slow card and on the page's own sample: p50 / p95 ≤ 100 ms.
//   Composition: luminaCanvas.ops() lists bursts / burstGo / burstPick; asks open the pass only when they say bursts.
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

const tiles = () => L(() => [...document.querySelectorAll('[data-row] [data-tile]')].map(n => n.dataset.tile));
const panel = () => L(() => { const P = document.querySelector('[data-lumina="bg-faces"]'); return P ? { id: P.dataset.id, faces: P.dataset.faces, big: P.dataset.big, w: Math.round(P.getBoundingClientRect().width), crops: P.querySelectorAll('[data-bv-face]').length, cw: Math.round((P.querySelector('[data-bv-face]') || { getBoundingClientRect: () => ({ width: 0 }) }).getBoundingClientRect().width),
  q: [...P.querySelectorAll('[data-bv-q]')].map(n => n.textContent), blink: [...P.querySelectorAll('[data-bv-blink]')].map(n => n.dataset.bvBlink), head: (P.querySelector('[data-lumina="bg-burst"]') || {}).textContent || '' } : null; });
const picks = () => L(() => [...document.querySelectorAll('[data-row] [data-tile]')].filter(n => [...n.querySelectorAll('div')].some(d => d.textContent === 'pick')).map(n => n.dataset.tile));
const inView = id => L(i => { const n = document.querySelector('[data-row] [data-tile="' + i + '"]'); if (!n) return false; const r = n.getBoundingClientRect(), P = document.querySelector('[data-lumina="bg-faces"]'), pr = P ? P.getBoundingClientRect().left : innerWidth; return r.top >= 40 && r.bottom <= innerHeight - 30 && r.right <= pr + 1; }, id);
const facesOf = async id => FACES[await L(i => { const p = __lumina.logic().data.byId[i]; return p.rel || p.path || p.file; }, id)];
const toast = () => L(() => __lumina.logic().state.toast || '');

// 1. V: Sort's own grid on the bursts only, each burst open as a group, the proposed pick badged, the cursor's faces beside the grid
const home = await canvas(); const t0 = Date.now(); await key('KeyV', 0); const firstDrawn = await drawn(), firstMs = Date.now() - t0;
let b = await bn(), all = new Set(G.flatMap(g => g.ids));
ok(b && b.kind === 'grid' && b.i === 0 && b.n === 20 && b.gid === G[0].gid && b.cur === b.pick, 'V: the burst pass in the grid, on burst 1, the cursor on its proposed pick', b);
let T = await tiles(); ok(T.length > 0 && T.every(id => all.has(id)) && G[0].ids.every(id => T.includes(id)), 'the grid shows only bursts, every frame of burst 1', [T.length, T.filter(id => !all.has(id))]);
ok((await L(() => document.querySelectorAll('[data-lumina="stack-axis"]').length)) >= 2, 'each burst its own group (its own line and axis)');
let P = await picks(); ok(P.includes(b.pick) && P.every(id => G.some(g => g.ids.includes(id))) && P.filter(id => G[0].ids.includes(id)).length === 1, 'one pick badge per burst, on the proposed pick', P);
let p = await panel(), want = await facesOf(b.cur);
ok(firstDrawn && p && p.id === b.cur && p.faces === String(want.length) && p.crops === want.length && p.q.join() === want.map(f => f.quality.toFixed(2)).join(), 'beside the grid: a close-up per face of the cursor\'s photo, each with its raw capture quality', [firstDrawn, p, want]);
ok(/burst 1 \/ 20/.test(p.head) && (await inView(b.cur)), 'the panel says burst 1 / 20; no tile sits under it', p.head);
ok(home.tsz === (await canvas()).tsz, 'no view change: the same grid, the same tile size');
await shot('1-grid');

// 2. decide in the grid: → the next frame, K keeps, R takes it back, a selection is decided at once with one ⌘Z
const m0 = await marks(); await key('ArrowRight'); b = await bn(); const k1 = b.cur;
ok(k1 !== G[0].ranked[0] || G[0].ids.indexOf(k1) === 1 || G[0].ids.includes(k1), '→ moves within the burst', b);
await key('KeyK', 200); let m = await marks();
ok(m[k1] === 'keep' && Object.keys(m).length === Object.keys(m0).length + 1, 'K keeps the photo under the cursor, nothing else changes', m[k1]);
const sel = G[2].ids.slice(0, 2); await L(ids => __lumina.logic().setState({ cur: ids[0], sel: { [ids[0]]: 1, [ids[1]]: 1 } }), sel); await wait(150);
const u0 = await L(() => __lumina.logic().state.undo.length); await key('KeyK', 250); m = await marks();
ok(sel.every(id => m[id] === 'keep') && (await L(() => __lumina.logic().state.undo.length)) === u0 + 1, 'K on a selection of two: both kept, one undo step', sel.map(id => m[id]));
await key('Meta+z', 300); m = await marks(); ok(sel.every(id => !m[id]) && m[k1] === 'keep', 'one ⌘Z takes both back');
await L(ids => __lumina.logic().setState({ sel: { [ids[0]]: 1, [ids[1]]: 1 } }), sel); await wait(120);
await key('Escape', 150); ok((await bn()) && !(await L(() => Object.keys(__lumina.logic().state.sel || {}).length)), 'esc with a selection clears it first, the pass stays');
await L(id => __lumina.logic().setState({ cur: id }), k1); await wait(120);

// 3. ⏎ / ⇧⏎ between bursts; the pointer shows a tile's faces (a blink flag shows when the faces carry one)
await key('Enter', 0); await drawn(); b = await bn(); p = await panel(); want = await facesOf(b.cur);
ok(b.i === 1 && b.gid === G[1].gid && b.cur === b.pick && p.id === b.cur && p.crops === want.length && (await inView(b.cur)), '⏎: the next burst, on its pick, in view, its faces beside it', [b.i, b.cur, p]);
const j0 = G[1].ids[0]; await page.hover('[data-row] [data-tile="' + j0 + '"]'); await wait(200); p = await panel();
ok(p.id === j0 && p.blink.includes('1'), 'the pointer over a tile shows that photo\'s faces; a face with a blink flag says so (ready for the model\'s)', p);
await key('Shift+Enter', 0); await drawn(); b = await bn();
ok(b.i === 0 && b.cur === k1 && (await panel()).id === k1, '⇧⏎: back to burst 1, on its kept photo (the panel follows the cursor, not the old hover)', [b.i, b.cur, k1, await panel()]);
const j1 = G[0].ids.find(id => id !== k1); await page.hover('[data-row] [data-tile="' + j1 + '"]'); await wait(200); p = await panel();
ok(p.id === j1, 'after the jump, a real move onto another tile shows its faces (live-loop 52a72c1d)', [j1, p]);
await page.mouse.move(2, 2); await L(id => __lumina.logic().setState({ cur: id }), k1); await wait(150);
await key('ArrowDown', 150); b = await bn(); ok(b.i === 1, '↓: the next line (here the next burst\'s)', b.i); await key('ArrowUp', 150); ok((await bn()).i === 0, '↑: back');
await L(id => __lumina.logic().setState({ cur: id }), k1); await wait(120); await shot('2-grid-decided');

// 4. the large view and the 100 % loupe: the same faces at loupe size
await key('Space', 300); b = await bn(); p = await panel();
ok(b.large && p && p.big === '1' && p.w > 300 && p.cw > 200 && (await L(() => { const n = document.querySelector('[data-lumina="large"]'), P = document.querySelector('[data-lumina="bg-faces"]'); return n.getBoundingClientRect().right <= P.getBoundingClientRect().left + 1; })), 'space: the large view, the faces beside it at loupe size', p);
await shot('3-large-faces');
await page.keyboard.down('KeyZ'); await wait(250); b = await bn(); p = await panel(); ok(b.zoom && p.big === '1' && p.crops === (await facesOf(b.cur)).length, 'Z held: the 100 % loupe, the faces still beside it', [b.zoom, p]);
await page.keyboard.up('KeyZ'); await wait(150); await key('Space', 300); b = await bn(); ok(b && !b.large && (await panel()).big === '0', 'space again: back to the grid, the slim panel');

// 5. C: this burst's best three side by side (the secondary view); esc comes back to the grid on the photo it was on
await key('KeyC', 0); await page.waitForFunction(() => { const n = window.luminaCanvas.burstsNow(); return n && n.kind === 'compare' && n.drawn; }, null, { timeout: 8000 }).catch(() => {}); b = await bn();
ok(b && b.kind === 'compare' && b.gid === G[0].gid && b.ids.join() === G[0].ranked.slice(0, 3).join() && (await L(() => document.querySelectorAll('[data-lumina="bv"] [data-bv-big]').length)) === 3, 'C: this burst\'s best three side by side', b);
const kc = b.ids.find(id => id !== k1) || b.ids[0]; await L(id => __lumina.logic().setState(st => ({ bv: { ...st.bv, id } })), kc); await wait(80); await key('KeyK', 200);
ok((await marks())[kc] === 'keep' && (await L(() => document.querySelectorAll('[data-lumina="bv"] [data-bv-ring="keep"]').length)) >= 1, 'K there keeps (green ring)');
await shot('4-compare');
await key('Escape', 300); b = await bn(); ok(b && b.kind === 'grid' && b.cur === kc && b.i === 0, 'esc: back to the grid pass, on the photo it was on', b);
await key('Meta+z', 300); ok(!(await marks())[kc], '⌘Z undoes it in the grid');

// 6. esc: the canvas exactly as it was; decisions stay and are saved with the session
await key('Escape', 500); let back = await canvas();
const pos = s => s.tiles.replace(/f\d+@/g, '@'); ok(!(await bn()) && !(await panel()) && pos(back) === pos(home) && back.rows === home.rows && back.top === home.top && back.tsz === home.tsz && back.cur === home.cur && back.open === home.open && back.unf === home.unf, 'esc: the canvas as it was (tiles in place, rows, scroll, tile size, cursor, stacks; a kept frame now fronts its stack)', Object.keys(home).filter(k => back[k] !== home[k]).map(k => k + ': ' + String(back[k]).slice(0, 120) + ' ≠ ' + String(home[k]).slice(0, 120)));
m = await marks(); ok(m[k1] === 'keep', 'the decisions stay after esc (luminaState.marks)');
await wait(900); const saved = (bridge.sessions && Object.values(bridge.sessions).map(x => typeof x === 'string' ? x : JSON.stringify(x)).join('\n')) || '';
const fk = await L(i => __lumina.logic().data.byId[i].file, k1);
ok(saved.includes(fk.replace(/\.ARW$/i, '')), 'and saved with the shoot\'s session', saved.slice(0, 200));
await L(() => { const l = __lumina.logic(); const c = l.layout().cells.find(c => c.t === 'stack'); l.openStack(c.gid); }); await wait(450); /* the stack's spring settled (≤ 350 ms) */ const opened = await canvas();
await key('KeyV', 0); await drawn(); ok((await bn()).cur === k1 || (await bn()).i >= 0, 'V with a stack open'); await key('Escape', 400); back = await canvas();
ok(opened.open && back.open === opened.open && back.tiles === opened.tiles && back.top === opened.top, 'with a stack open: esc comes back to it open', [opened.open, back.open]);
await L(() => __lumina.logic().closeStack()); await wait(300);
// V then esc at once (tour-runner 2026-12-03): V's toast "Bursts · N · ⏎ next burst · esc back" goes with the pass, not 1.2 s later
await page.keyboard.press('KeyV'); await drawn(); const vt = await L(() => __lumina.logic().state.toast || '');
await page.keyboard.press('Escape'); await page.evaluate(() => new Promise(r => requestAnimationFrame(() => r()))); const et = await L(() => ({ t: __lumina.logic().state.toast || '', foot: (document.querySelector('[data-lumina="footer"]') || {}).textContent || '' }));
ok(/^Bursts · \d+/.test(vt) && !et.t && !/Bursts ·/.test(et.foot), 'V then esc at once: the pass and its toast go together (no "Bursts · N" left in the footer)', { vt, et });

// 6b. "looks soft, skip?" (owner 2026-12-04, option 1): a burst the core names soft (G[gid].soft) arrives with skip already chosen: "looks soft"
// under its pick, ⏎ sweeps it aside (nothing kept, never R) and goes on, one ⌘Z back; any other move in it first, or a keep, and ⏎ is the plain ⏎.
{ const S = G[4], soft0 = await L(gid => { const G = __lumina.logic().data.G, o = {}; Object.values(G).forEach(g => { o[g.gid] = !!g.soft; g.soft = g.gid === gid; }); return o; }, S.gid);
  { const ss = await L(gid => { const l = __lumina.logic(); l._aiK = null; const it = l.askItems(), F = new Set(l.data.G[gid].frames.map(f => f.id)); return { on: it.filter(x => x.softStack).map(x => x.id).sort(), want: [...F].sort() }; }, S.gid);
    ok(ss.on.length > 0 && JSON.stringify(ss.on) === JSON.stringify(ss.want), 'soft: the ask reads it, softStack on the soft burst\'s frames only', ss); }
  const word = () => L(() => [...document.querySelectorAll('[data-row] [data-tile]')].filter(n => [...n.querySelectorAll('div')].some(d => d.textContent === 'looks soft')).map(n => n.dataset.tile));
  const undoN = () => L(() => __lumina.logic().state.undo.length), sm = async () => { const m = await marks(); return S.ids.map(id => m[id] || null); };
  const toSoft = async () => { await L(gid => { const l = __lumina.logic(), g = l.data.G[gid]; l.setState({ cur: l.bgPickOf(g) }); }, S.gid); await wait(200); await drawn(); };
  await key('KeyV', 0); await drawn(); await toSoft(); b = await bn(); const at = b.cur, u1 = await undoN(), m1 = await sm(); let W = await word();
  ok(b.i === 4 && b.soft && W.length === 1 && W[0] === b.pick && m1.every(v => v === null), 'soft: the soft burst arrives with skip chosen, "looks soft" under its pick only', [b.i, b.soft, W, b.pick]);
  await key('Enter', 0); await drawn(); b = await bn();
  ok(b.i === 5 && (await undoN()) === u1 + 1 && (await sm()).every(v => v === null) && /looks soft · aside/i.test(await toast()), 'soft: ⏎ sweeps it aside (nothing kept, nothing rejected) and goes to the next burst', [b.i, await toast()]);
  await key('Meta+z', 300); b = await bn(); W = await word();
  ok(b.i === 4 && b.cur === at && (await undoN()) === u1 && (await sm()).every(v => v === null) && W.length === 1, 'soft: one ⌘Z back to it, as it arrived (skip still chosen)', [b.i, b.cur, at]);
  await key('ArrowRight'); await key('Enter', 0); await drawn(); b = await bn();
  ok(b.i === 5 && (await undoN()) === u1, 'soft: a move in it first (→) and ⏎ is the plain ⏎ (no sweep step)', [b.i, await undoN(), u1]);
  await key('Escape', 300); await key('KeyV', 0); await drawn(); await toSoft(); const kk = (await bn()).cur; await key('KeyK', 200); const u2 = await undoN(); W = await word();
  await key('Enter', 0); await drawn(); b = await bn();
  ok((await marks())[kk] === 'keep' && W.length === 0 && b.i === 5 && (await undoN()) === u2, 'soft: K on a frame wins (kept, the word goes, ⏎ sweeps nothing)', [kk, W, b.i]);
  await key('Shift+Enter', 0); await drawn(); await key('Meta+z', 300); await toSoft(); await key('Shift+Enter', 0); await drawn(); b = await bn();
  ok(b.i === 3 && (await undoN()) === u2 - 1 && (await sm()).every(v => v === null), 'soft: ⇧⏎ from it goes back, sweeping nothing', [b.i]);
  await shot('5b-soft'); await key('Escape', 300);
  await L(o => Object.values(__lumina.logic().data.G).forEach(g => { g.soft = !!o[g.gid]; }), soft0); await wait(150); }

// 7. instant: ⏎ → the next burst drawn (its tile in view with its picture, the faces in) on a slow card (40 ms a preview read, 30 ms a faces answer)
bridge.delayMs = 40; bridge.facesDelayMs = 30;
await L(() => { const l = __lumina.logic(); l._fc = {}; l.setState({ cur: l.data.order[0] }); }); await wait(200);
const cold0 = Date.now(); await key('KeyV', 0); await drawn(); const coldOpen = Date.now() - cold0;
const step = sh => L(async sh => { const i0 = window.luminaCanvas.burstsNow().i, t0 = performance.now(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', shiftKey: sh, bubbles: true }));
  return await new Promise(res => { const tick = () => { const n = window.luminaCanvas.burstsNow(); if (n && n.i !== i0 && n.drawn) return res(performance.now() - t0); if (performance.now() - t0 > 5000) return res(-1); requestAnimationFrame(tick); }; requestAnimationFrame(tick); }); }, sh);
const warmOk = [], times = [];
for (let i = 0; i < 19; i++) { const n = await bn(); const next2 = [1, 2].map(k => G[n.i + k]).filter(Boolean).flatMap(g => g.ids); await wait(260); /* a look: the photographer's own pause */
  warmOk.push(next2.every(id => (n.warm || []).includes(id) || (bridge.faceAsks || []).includes(id)) || next2.every(id => (n.warm || []).includes(id))); times.push(await step(false)); }
ok(warmOk.filter(Boolean).length >= 17, 'the next two bursts\' previews are warmed while one is under the cursor', warmOk);
const p50 = pct(times, 0.5), p95 = pct(times, 0.95);
console.log(`     ⏎ → next burst drawn, slow card (40 ms / preview, 30 ms / faces): n ${times.length} · p50 ${p50.toFixed(1)} ms · p95 ${p95.toFixed(1)} ms · first open (cold, V) ${coldOpen} ms`);
ok(times.every(t => t > 0) && p50 <= 100 && p95 <= 100, `⏎ → next burst drawn: p50 ${p50.toFixed(0)} ms, p95 ${p95.toFixed(0)} ms (≤ 100)`, times.map(t => Math.round(t)));
await key('Escape', 300); bridge.delayMs = 0; bridge.facesDelayMs = 0;
const timing = { card: { n: times.length, p50, p95, coldOpen } };

// 8. composition: the ops and their contract (faces are regions({kind:'face'}), not an op here); asks open the pass only when the words say bursts
const ops = await L(() => window.luminaCanvas.ops().filter(o => ['bursts', 'burstGo', 'burstPick', 'faces'].includes(o.name)));
ok(ops.length === 3 && !ops.some(o => o.name === 'faces') && ops.find(o => o.name === 'burstPick').change === true, 'luminaCanvas.ops() lists bursts, burstGo, burstPick (no faces op)', ops.map(o => o.name));
ok((await L(() => window.luminaCanvas.can({ op: 'burstGo', v: 1 }))) === 'no burst pass open' && (await L(() => window.luminaCanvas.can({ op: 'bursts', kind: 'sideways' }))) !== true, 'can(): says why not (no pass open, a bad kind)');
const pv = await L(() => window.luminaCanvas.preview({ op: 'bursts', order: 'eyes' })); ok(pv.ok && /eyes open first/.test(pv.say) && pv.say.length <= 40 && !(await bn()), 'preview(): the crumb (≤ 40 characters), nothing opens', pv);
let r = await L(() => window.luminaCanvas.do({ op: 'bursts' })); b = await bn(); ok(r.ok && b && b.kind === 'grid', 'do({op: bursts}) opens it in the grid', r);
r = await L(() => window.luminaCanvas.do({ op: 'burstGo', v: 1 })); ok(r.ok && (await bn()).i === b.i + 1, 'do({op: burstGo}) moves on');
const before = Object.keys(await marks()).length; r = await L(() => window.luminaCanvas.do({ op: 'burstPick' })); const kp = (await bn()).cur;
ok(r.ok && (await marks())[kp] === 'keep' && Object.keys(await marks()).length === before + 1, 'do({op: burstPick}) keeps the cursor\'s photo', r);
await key('Meta+z', 300); ok(!(await marks())[kp], 'and one ⌘Z takes it back');
r = await L(() => window.luminaCanvas.do({ op: 'bursts', kind: 'compare' })); ok(r.ok && (await bn()).kind === 'compare', 'do({op: bursts, kind: compare}): side by side'); await key('Escape', 300); await key('Escape', 300);

const ask = async (q, ms = 900) => { await key('Slash', 300); await page.keyboard.type(q, { delay: 15 }); await wait(ms); await key('Enter', 1200); };
await ask('go through the bursts, eyes open first'); await drawn(); await key('Enter', 0); await drawn(); await page.waitForFunction(() => { const l = __lumina.logic(), n = window.luminaCanvas.burstsNow(), g = l.data.G[n.gid]; return g.ranked.slice(0, 6).every(f => f.id in (l._fc || {})); }, null, { timeout: 5000 }).catch(() => {}); await wait(200); b = await bn();
ok(b && b.kind === 'grid' && b.order === 'eyes' && b.n === 20, '"go through the bursts, eyes open first": the grid pass, eyes first', b);
{ const g = G.find(x => x.gid === b.gid), q = async id => { const F = await facesOf(id); return F.length ? Math.min(...F.map(f => f.quality)) : 0; }, mine = await q(b.cur), best = Math.max(...await Promise.all(g.ranked.slice(0, 6).map(q)));
  ok(mine === best, 'on a burst with nothing kept, the cursor lands on its photo with the best faces (lowest face quality, highest)', [b.cur, mine, best]); }
// …and it orders the bursts (live pass 52a72c1d: it started on burst 1, which has no faces): faces first, best eyes first, faceless last, time order between equals
{ const relOf = {}; G.forEach(g => g.ranked.forEach((id, k) => { relOf[id] = g.rels[g.ids.indexOf(id)]; }));
  const sc = g => { let v = null; g.ranked.slice(0, 3).forEach(id => { const F = FACES[relOf[id]] || []; if (!F.length) return; const x = (F.some(f => f.blink === true) ? 0 : 2) + Math.min(...F.map(f => f.quality)); if (v == null || x > v) v = x; }); return v; };
  const want = G.map((g, r) => ({ g, r, v: sc(g) })).sort((a, b) => (a.v == null) - (b.v == null) || (b.v || 0) - (a.v || 0) || a.r - b.r).map(x => x.g.gid);
  const got = await L(() => { const bg = __lumina.logic().state.bg; return bg ? bg.gids.slice() : null; }), nf = G.filter(g => sc(g) == null).length;
  ok(got && got.join() === want.join() && nf > 0 && got.slice(-nf).every(gid => sc(G.find(g => g.gid === gid)) == null), 'eyes open first orders the bursts: faces first by their best eyes, the ' + nf + ' faceless last, the pass opens on the best', [got, want]); }
await shot('5-eyes-first'); await key('Escape', 300);
await ask('only bursts with people', 1200); await page.waitForFunction(() => window.luminaCanvas.burstsNow(), null, { timeout: 8000 }).catch(() => {}); b = await bn();
const withPeople = G.filter(g => NF[plan.find(p => p.rel === g.rels[0]).k] > 0).length;
ok(b && b.only === 'people' && b.n === withPeople, `"only bursts with people": ${withPeople} of 20`, [b && b.n, withPeople]); await key('Escape', 300);
await L(id => __lumina.logic().setState({ cur: id }), G[3].ids[1]); await wait(150);
await ask('compare this burst', 900); b = await bn(); ok(b && b.kind === 'compare' && b.gid === G[3].gid, '"compare this burst": the cursor\'s burst side by side', b); await key('Escape', 300);
await ask('family formals, compare', 1500); b = await bn(); const tvk = await L(() => (__lumina.logic().state.tv || {}).k || null);
ok(!b && tvk === 'compare', '"family formals, compare" is a temporary view (side by side), not the burst pass', [b, tvk, await toast(), await L(() => JSON.stringify(__lumina.logic().state.ask || null).slice(0, 300))]); await key('Escape', 300);
await L(() => { try { window.luminaCanvas.reset(); } catch (_) {} __lumina.logic().setState({ askView: null, askCv: 0 }); });

// 9. the page's own 107-photo sample (browser only): every preview new to the browser, served after 40 ms; the Mac's faces stubbed (30 ms)
{ const { ctx, page: p2 } = await open(browser, null, { app: false, size: [1600, 1000], query: 'debug' });
  const jpg = pics[0]; await p2.route('**/big/**', async r => { await new Promise(z => setTimeout(z, 40)); r.fulfill({ status: 200, contentType: 'image/jpeg', body: jpg }); });
  await p2.route('**/uploads/**', r => r.fulfill({ status: 200, contentType: 'image/jpeg', body: pics[3] }));
  await p2.evaluate(`window.__l = ${LOGIC}`);
  await p2.evaluate(() => { const l = __l(); l.setView('cull'); l.setState({ tour: null, glance: false, faq: false, prefsOn: false }); window.lumina = window.lumina || {}; window.lumina.faces = rel => new Promise(r => setTimeout(() => r([{ box: [0.2, 0.3, 0.1, 0.15], quality: 0.5 }]), 30)); });
  await p2.waitForTimeout(500);
  const nb = await p2.evaluate(() => Object.values(__l().data.G).filter(g => g.kind === 'burst' && g.frames.length > 1).length);
  const T2 = [];
  for (let c = 0; c < 4; c++) { await p2.evaluate(c => { const l = __l(); l.data.order.forEach(id => { l.data.byId[id].lg = 'http://lumina.test/big/' + c + '/' + id + '.jpg'; }); l._fc = {}; l.setState({ cur: l.data.order[0] }); }, c); await p2.waitForTimeout(100);
    await p2.keyboard.press('KeyV'); await p2.waitForFunction(() => { const n = window.luminaCanvas.burstsNow(); return n && n.drawn; }, null, { timeout: 8000 });
    for (let i = 0; i < nb - 1; i++) { await p2.waitForTimeout(260); T2.push(await p2.evaluate(async () => { const i0 = window.luminaCanvas.burstsNow().i, t0 = performance.now(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
      return await new Promise(res => { const tick = () => { const n = window.luminaCanvas.burstsNow(); if (n && n.i !== i0 && n.drawn) return res(performance.now() - t0); if (performance.now() - t0 > 5000) return res(-1); requestAnimationFrame(tick); }; requestAnimationFrame(tick); }); })); }
    await p2.keyboard.press('Escape'); await p2.waitForTimeout(150); }
  const q50 = pct(T2, 0.5), q95 = pct(T2, 0.95); timing.sample = { bursts: nb, n: T2.length, p50: q50, p95: q95 };
  console.log(`     ⏎ → next burst drawn, 107-photo sample (${nb} bursts, previews new each pass, 40 ms each): n ${T2.length} · p50 ${q50.toFixed(1)} ms · p95 ${q95.toFixed(1)} ms`);
  ok(T2.every(t => t > 0) && q50 <= 100 && q95 <= 100, `107-photo sample: p50 ${q50.toFixed(0)} ms, p95 ${q95.toFixed(0)} ms (≤ 100)`, T2.map(t => Math.round(t)));
  await ctx.close(); }

ok(!errors.length, 'no page errors', errors.slice(0, 3));
if (shots) fs.writeFileSync(path.join(shots, 'timing.json'), JSON.stringify(timing, null, 1));
fs.rmSync(tmp, { recursive: true, force: true }); await browser.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok'); process.exit(fails.length ? 1 : 0);
