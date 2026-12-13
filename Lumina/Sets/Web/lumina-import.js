// lumina-import.js: the one Import page (the Lumina app; owner 2026-12-12, mock v11). Every folder and card is a tile with a
// fixed size and place: photos on the left, video on the right, new ones in the next free place below. The add button rests
// just under them, near the middle, and goes down to the edge as the page fills; new tiles spring out of it. Names and counts come first, pictures follow, and nothing is read or copied until a side is opened.
// The page mounts it (`impOn`), the Mac answers it (`window.lumina.shelf`, ImportShelf.swift). Motion is LuminaMotion's springs.
(function (root) {
  'use strict';
  if (root.LuminaImport) return;   // the page's head can run a script twice: the first one holds the tiles
  const V = '~v', ODD = 'odd' + V, TOP = 68, G = 24, GX = 26, DOCK = 96, HD = 40, BIG = 30000, LITTLE = 1300, SIZE_KEY = 'lumina-import-size';
  const cl = (x, a, b) => Math.min(b, Math.max(a, x)), num = n => Math.round(n).toLocaleString('en-US'), base = i => i.replace(V, ''), sideOf = id => id.endsWith(V) ? 'v' : 'p';
  const rub = (d, L) => Math.sign(d) * L * (1 - 1 / (Math.abs(d) * 0.55 / L + 1));
  const CSS = `
[data-imp="1"]{background:#181716!important;border-bottom-color:transparent!important}
[data-imp="1"] [data-lumina="steps"],[data-imp="1"] [data-lumina="sides"]{background:none!important;box-shadow:none!important}
[data-imp="1"] [data-l="steps-pill"]{opacity:0}[data-imp="1"] [data-lumina="steps"] [aria-selected="true"] span:first-child{border-bottom:1.5px solid #EFECE6;font-weight:500}[data-imp="1"] [data-lumina="beta"]{background:none!important;color:#8B867E!important;font-weight:400!important}
[data-lumina="import"]{position:absolute;inset:0;overflow:hidden;background:#181716;color:#EFECE6;touch-action:none;outline:none;font:14px/1.4 -apple-system,BlinkMacSystemFont,'SF Pro Text','Helvetica Neue',sans-serif;font-variant-numeric:tabular-nums;user-select:none;-webkit-user-select:none;--ph:#FFD27A;--vi:#86B6DC}
.li-s{font-family:'Iowan Old Style','Palatino',Georgia,serif;font-weight:400}
.li-rg{position:absolute;top:0;will-change:transform;pointer-events:none}
.li-tt{all:unset;box-sizing:border-box;position:absolute;left:0;top:12px;height:44px;display:flex;align-items:center;gap:12px;cursor:pointer;pointer-events:auto;border-radius:4px}
.li-tt b{font:400 34px/1 'Iowan Old Style','Palatino',Georgia,serif;font-variant-numeric:lining-nums tabular-nums}
.li-tt svg{width:21px;height:17px;fill:none;stroke:#8B867E;stroke-width:1.3;stroke-linejoin:round}.li-rg.v .li-tt svg{stroke:var(--vi)}.li-rg.v .li-tt .s{fill:var(--vi);stroke:none}
.li-tt i{font:400 17px -apple-system,sans-serif;color:#8B867E;transform:translateX(-4px);opacity:.75;transition:transform var(--m-snap),opacity var(--m-snap),color var(--m-snap)}.li-tt:hover i,.li-tt:focus-visible i{transform:none;opacity:1;color:#EFECE6}
.li-rg.none .li-tt{opacity:0;pointer-events:none}
.li-hello{position:absolute;left:0;right:0;top:0;display:grid;justify-content:center;text-align:center;gap:14px;pointer-events:none;transition:opacity var(--m-settle);opacity:0}.li-hello.on{opacity:1}.li-hello b{font:400 clamp(34px,4vw,58px)/1.1 'Iowan Old Style','Palatino',Georgia,serif}.li-hello span{font-size:16px;color:#8B867E}
.li-t{position:absolute;left:0;top:0;cursor:grab;outline:none}.li-t.up{cursor:grabbing}
.li-n{position:absolute;left:0;right:0;top:0;height:${HD}px;display:flex;align-items:baseline;gap:11px;pointer-events:none;white-space:nowrap}.li-n span{font-size:25px;line-height:34px;overflow:hidden;text-overflow:ellipsis;min-width:0;color:#EFECE6}.li-n em{flex:none;font:400 13px -apple-system,sans-serif;color:#8B867E}.li-n em:empty{display:none}.li-n .wh{margin-left:auto;padding-left:8px}
.li-t.vid .li-n em{color:var(--vi)}.li-t.vid .li-n span{font-size:19px;color:#B8B3AB}.li-t.vid .wh,.li-t.tight .wh{display:none}.li-t.tight .li-n{gap:8px}.li-n .say{color:#B8B3AB!important}
.li-t.sel .li-n span{text-decoration:underline;text-decoration-thickness:1.5px;text-underline-offset:6px;text-decoration-color:var(--ph);color:#EFECE6}.li-t.twin .li-n span{text-decoration:underline;text-decoration-thickness:1.5px;text-underline-offset:6px;text-decoration-color:rgba(239,236,230,.35)}
.li-t.off .li-n span,.li-t.off .li-n em{color:#6F6A62!important}.li-t.ask .li-n em{color:var(--ph)!important}.li-t.ask{cursor:pointer}
.li-t:focus-visible .li-n span{outline:2px solid var(--ph);outline-offset:3px;border-radius:2px}
.li-p{position:absolute;left:0;top:0;border-radius:2px;background-size:cover;background-position:50% 38%;background-color:#262421;pointer-events:none;will-change:transform,width,height;overflow:hidden;transition:filter var(--m-settle)}
.li-p.v::after{content:'';position:absolute;left:50%;top:50%;width:clamp(7px,9%,15px);aspect-ratio:.86;transform:translate(-38%,-50%);background:rgba(255,255,255,.92);clip-path:polygon(0 0,100% 50%,0 100%);filter:drop-shadow(0 1px 3px rgba(0,0,0,.7))}.li-p.v.wait::after{opacity:.16}
.li-p.seen{animation:li-seen .5s}@keyframes li-seen{from{filter:brightness(.2)}}.li-p.off{filter:grayscale(1) brightness(.42)}.li-p.dim{filter:brightness(.4)}.li-p.fly{box-shadow:0 18px 50px rgba(0,0,0,.6)}
.li-size{position:absolute;right:0;top:14px;height:38px;width:210px;display:flex;align-items:center;gap:12px;cursor:pointer;opacity:0;transition:opacity var(--m-settle);pointer-events:auto}.li-size.on{opacity:1}.li-size i{flex:none;border-radius:1.5px;background:#8B867E;width:7px;height:6px;pointer-events:none}.li-size i:last-child{width:17px;height:13px}.li-size div{flex:1;height:1.5px;background:rgba(239,236,230,.25);position:relative;pointer-events:none}.li-size u{position:absolute;left:0;top:50%;width:14px;height:14px;margin:-7px;border-radius:50%;background:#EFECE6}
.li-bar{position:absolute;width:2px;border-radius:1px;background:rgba(239,236,230,.35);z-index:29;opacity:0;transition:opacity var(--m-settle);pointer-events:none}
.li-dock{position:absolute;left:0;right:0;bottom:0;height:${DOCK}px;background:#181716;z-index:28;pointer-events:none}.li-dock::before{content:'';position:absolute;left:0;right:0;bottom:100%;height:26px;background:linear-gradient(transparent,#181716);opacity:0;transition:opacity var(--m-settle)}.li-dock.more::before{opacity:1}
.li-a{position:absolute;left:0;top:0;z-index:30;color:#8B867E;opacity:0;transition:color var(--m-settle),opacity var(--m-settle);will-change:transform,width,height}.li-a.in{opacity:1}.li-a.hot{color:#EFECE6}.li-a.take{color:var(--ph)}
.li-edge{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none;fill:none;stroke:rgba(239,236,230,.38);stroke-width:1.25;stroke-linecap:round;transition:stroke var(--m-settle)}.li-a.hot .li-edge{stroke:rgba(239,236,230,.8)}.li-a.take .li-edge{stroke:var(--ph);stroke-width:1.75}.li-a.take .li-edge rect{animation:li-march .7s linear infinite}@keyframes li-march{to{stroke-dashoffset:-14}}.li-calm .li-edge rect{animation:none!important}
.li-lit{position:absolute;inset:0;border-radius:14px;pointer-events:none;opacity:0;background:radial-gradient(220px circle at var(--mx,50%) var(--my,50%),rgba(255,240,214,.13),rgba(255,240,214,.03) 70%)}.li-a.take .li-lit{background:rgba(255,210,122,.1)}
.li-add{all:unset;box-sizing:border-box;position:absolute;inset:0;border-radius:14px;cursor:pointer}
.li-plus{position:absolute;left:50%;top:50%;width:34px;height:34px;margin:-17px;stroke:currentColor;stroke-width:1.15;fill:none;stroke-linecap:round;will-change:transform}
.li-say{position:absolute;left:50%;top:50%;font-size:17px;line-height:24px;margin-top:-12px;white-space:nowrap;opacity:0;pointer-events:none}.li-say kbd{font:inherit;color:#8B867E;margin-left:9px}.li-a.take kbd{display:none}
.li-phone{all:unset;box-sizing:border-box;position:absolute;left:8px;top:50%;margin-top:-24px;height:48px;min-width:48px;padding:0 15px;display:flex;align-items:center;gap:12px;border-radius:10px;cursor:pointer;color:#6F6A62;transition:color var(--m-snap),transform var(--m-settle)}.li-phone svg{width:17px;height:27px;fill:none;stroke:currentColor;stroke-width:1.7}.li-phone b{font:400 23px/1 'Iowan Old Style','Palatino',Georgia,serif;font-variant-numeric:lining-nums tabular-nums}.li-phone b:empty{display:none}.li-phone:hover,.li-phone:focus-visible{color:#EFECE6;transform:translateY(-2px)}.li-phone:active{transform:scale(.94)}.li-phone.on{color:var(--ph)}
.li-undo{all:unset;box-sizing:border-box;position:absolute;right:10px;top:50%;margin-top:-23px;height:46px;padding:0 20px 0 16px;display:flex;align-items:center;gap:10px;border-radius:10px;background:#2B2A28;color:#EFECE6;font-weight:500;font-size:15px;cursor:pointer;opacity:0;pointer-events:none;transform:translateX(14px) scale(.94);transition:opacity var(--m-settle),transform var(--m-settle),background var(--m-snap)}.li-undo.on{opacity:1;pointer-events:auto;transform:none}.li-undo:hover{background:#383633}.li-undo.on:active{transform:scale(.95)}.li-undo svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.li-tt:focus-visible,.li-add:focus-visible,.li-phone:focus-visible,.li-undo:focus-visible{outline:2px solid var(--ph);outline-offset:3px}
@media(max-width:859px){.li-tt b{font-size:28px}.li-n span{font-size:21px}.li-t.vid .li-n span{font-size:17px}}`;
  const IP = '<svg viewBox="0 0 17 14" aria-hidden="true"><rect x="1" y="1" width="15" height="12" rx="2"/><path d="M2 11l4-4 3 3 3-3 3 3"/></svg>', IC = '<svg viewBox="0 0 17 14" aria-hidden="true"><rect x="1" y="1" width="15" height="12" rx="2"/><path class="s" d="M7 4.2v5.6L11.4 7z"/></svg>';
  const SHELL = `<div class="li-hello"><b>Photos and video</b><span>Drop, plug in or AirDrop</span></div>
<div class="li-rg p none"><button class="li-tt" data-l="sort"><b></b>${IP}<i aria-hidden="true">›</i></button><div class="li-size" data-l="size" role="slider" aria-label="Preview size" aria-valuemin="0" aria-valuemax="100"><i></i><div><u></u></div><i></i></div></div>
<div class="li-rg v none"><button class="li-tt" data-l="cut"><b></b>${IC}<i aria-hidden="true">›</i></button></div><div class="li-bar"></div><div class="li-dock"></div>
<div class="li-a"><div class="li-lit"></div><svg class="li-edge" aria-hidden="true"><rect x=".5" y=".5" rx="14"/></svg>
<button class="li-add" data-l="add" aria-label="Add a folder or a card. Command O, or drop it here"><svg class="li-plus" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18"/></svg><span class="li-say"><span>Add folder</span><kbd>⌘O</kbd></span></button>
<button class="li-phone" data-l="phone"><svg viewBox="0 0 22 34" aria-hidden="true"><rect x="1.5" y="1.5" width="19" height="31" rx="4.5"/><path d="M8.5 5.5h5"/></svg><b></b></button>
<button class="li-undo" data-l="undo" aria-label="Undo, command Z"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7L4 12l5 5M4 12h10a6 6 0 010 12"/></svg>Undo</button></div>`;

  // ---------- springs: the app's own (LuminaMotion), stepped here because a hand can hold a tile in the middle of a move
  const spring = n => { const M = root.LuminaMotion, s = M ? M.SPRINGS[n || 'settle'] : { omega: 32, zeta: 0.8 }; return { k: s.omega * s.omega, c: 2 * s.zeta * s.omega }; };
  const S = (x, n) => ({ x, v: 0, t: x, ...spring(n || 'settle') });
  const calm = () => !!(root.LuminaMotion && root.LuminaMotion.reduced());
  function step(s, dt) { if (s.x === s.t && !s.v) return false; if (calm()) { s.x = s.t; s.v = 0; return true; } const a = -s.k * (s.x - s.t) - s.c * s.v; s.v += a * dt; s.x += s.v * dt; const u = Math.max(1, Math.abs(s.t)); if (Math.abs(s.x - s.t) < 0.0004 * u && Math.abs(s.v) < 0.004 * u) { s.x = s.t; s.v = 0; } return true; }

  // rows of pictures that fill a box: a few cuts are tried and the evenest one is taken
  function mosaic(A, W, H) { let best = null; const n = A.length, tot = A.reduce((s, a) => s + a, 0);
    for (const cut of [0.96, 0.8, 0.64]) for (let r = 1; r <= Math.min(n, 9); r++) { const R = []; let c = [], s = 0; A.forEach((a, i) => { c.push(i); s += a; if ((s >= tot / r * cut && R.length < r - 1) || i === n - 1) { R.push(c); c = []; s = 0; } }); if (R.length < r) continue;
      const hs = R.map(q => W / q.reduce((z, i) => z + A[i], 0)), sum = hs.reduce((a, b) => a + b, 0), cost = 1.6 * Math.abs(Math.log(sum / H)) + 0.75 * Math.log(Math.max(...hs) / Math.min(...hs)); if (!best || cost < best.cost) best = { cost, R, hs, sum }; }
    return best; }
  // a clip or three among a whole card's photos share one small tile instead of taking one each
  const stray = (n, v) => v > 0 && v <= 3 && n > 20;
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function days(L) { const D = L.filter(Boolean).sort(); if (!D.length) return ''; const [a, b] = [D[0], D[D.length - 1]].map(d => d.split('-').map(Number)), one = d => MON[d[1] - 1] + ' ' + d[2]; if (!a[1] || !b[1]) return ''; return D[0] === D[D.length - 1] ? one(a) : a[0] !== b[0] ? one(a) + ', ' + a[0] + ' – ' + one(b) + ', ' + b[0] : a[1] === b[1] ? one(a) + '–' + b[2] : one(a) + ' – ' + one(b); }
  const WHY = { denied: 'macOS won’t let Lumina look in here', tooManyFiles: 'Too big. Add a folder inside it', tooDeep: 'Too big. Add a folder inside it' };

  let el = null, api = null, T = {}, SRC = new Map(), ord = { p: [], v: [] }, RG = {}, sel = new Set(), cur = null, drag = null, scr = S(0), size = 0, U = [], pend = null, held = null, on = false, lt = 0, frames = [], seq = 0, gen = 0;
  let PAD = 28, SPLIT = 64;
  const $ = q => el && el.querySelector(q), VW = () => el.clientWidth, VH = () => el.clientHeight - DOCK, CELL = () => size || 4300, txt = (e, s) => { if (e && e.textContent !== s) e.textContent = s; };
  const say = t => api && api.say && api.say(t);
  try { size = cl(+localStorage.getItem(SIZE_KEY) || 0, 0, BIG); } catch (_) {}

  // ---------- the page: one size, one place
  // Equal columns from margin to margin. Photos take the left ones and video the rest; a side with nothing gives its columns
  // to the other, and a lopsided import (one card of photos, ten of clips) gets more columns where its sources are.
  let PL = { p: { x: 0, n: 1 }, v: { x: 0, n: 1 }, w: 100 };
  function metrics() { const w = VW(), np = ord.p.length, nv = ord.v.length; PAD = w < 620 ? 14 : 28; SPLIT = w < 620 ? 18 : w < 860 ? 32 : w < 1200 ? 40 : 64; el.style.setProperty('--pad', PAD + 'px');
    const W = w - 2 * PAD, both = np && nv, N = Math.max(both ? 2 : 1, Math.round(W / Math.max(420, TH() * 2))), rows = v => Math.max(Math.ceil(np / (N - v)), Math.ceil(nv / v)); let v = Math.max(1, Math.round(N * 0.34));
    if (both) { for (let i = 1; i < N; i++) if (rows(i) <= rows(v) - 2) v = i; } const pn = both ? N - v : N, vn = both ? v : N, cw = both ? (W - SPLIT - GX * (N - 2)) / N : (W - GX * (N - 1)) / N;
    PL = { p: { x: PAD, n: pn }, v: { x: both ? PAD + pn * cw + (pn - 1) * GX + SPLIT : PAD, n: vn }, w: cw }; }
  const region = s => ({ x: PL[s].x, w: PL[s].n * PL.w + (PL[s].n - 1) * GX });
  const cols = s => PL[s].n, TH = () => Math.max(172, (VH() - TOP - 2 * G - 10) / 3);
  function slot(s, i) { const c = cols(s), h = TH(); return { x: PL[s].x + (i % c) * (PL.w + GX), y: TOP + Math.floor(i / c) * (h + G), w: PL.w, h }; }
  const maxScroll = () => { const n = Math.max(...['p', 'v'].map(s => Math.ceil(ord[s].length / cols(s)))); return Math.max(0, TOP + 10 + n * TH() + (n - 1) * G - VH()); };
  function layout() { if (!el || !VW()) return; metrics(); for (const s of ['p', 'v']) { const r = region(s), e = RG[s]; e.style.left = r.x + 'px'; e.style.width = r.w + 'px'; e.classList.toggle('none', !ord[s].length);
      ord[s].forEach((id, i) => { const t = T[id], L = t.L = slot(s, i); if (!t.held) { t.s.x.t = L.x; t.s.y.t = L.y; } t.s.w.t = L.w; t.s.h.t = L.h; }); }
    scr.t = cl(scr.t, 0, maxScroll()); place(); for (const id in T) if (T[id].L) inner(T[id]);   // pictures are asked for now: a window behind another app draws no frames
    wake(); }

  // ---------- the add button: its place follows the tiles, its shape follows the hand
  let A = null;
  const mkAdd = () => ({ ptr: null, hot: 0, take: 0, down: 0, turn: 0, s: { x: S(0), y: S(0), w: S(0), h: S(0), dx: S(0, 'snap'), dy: S(0, 'snap'), z: S(1, 'snap'), near: S(0), open: S(0), turn: S(0), big: S(1) } });
  function bottom() { let b = 0; for (const s of ['p', 'v']) { const n = Math.ceil(ord[s].length / cols(s)); if (n) b = Math.max(b, TOP + n * TH() + (n - 1) * G); } return b; }
  function home() { const F = el.clientHeight, b = bottom(), low = F - 18 - 34, free = F - b; if (!b) return { y: Math.round(F * 0.55), w: Math.min(580, VW() - 2 * PAD), h: cl(F * 0.17, 110, 156) };
    return { y: Math.min(low, b + Math.min(free / 2, 104)), w: Math.min(640, VW() - 2 * PAD), h: free > 170 ? 92 : 68 }; }
  function place(now) { if (!A || !VW()) return; const H = home(), s = A.s, tame = calm(), cx = VW() / 2, q = A.ptr; let near = 0, dx = 0, dy = 0;
    if (q && !drag) { const ox = Math.max(0, Math.abs(q.x - cx) - H.w / 2), oy = Math.max(0, Math.abs(q.y - H.y) - H.h / 2), d = Math.hypot(ox, oy); near = cl(1 - d / 130, 0, 1); near *= near; A.hot = d === 0 ? 1 : 0; dx = cl((q.x - cx) / (H.w / 2), -1, 1) * 7 * near; dy = cl((q.y - H.y) / (H.h / 2), -1, 1) * 5 * near; } else A.hot = 0;
    const live = A.hot || A.key || A.take; s.x.t = cx; s.y.t = H.y; s.w.t = Math.min(VW() - 2 * PAD, H.w + near * 16 + (live ? 12 : 0) + (A.take ? 60 : 0)); s.h.t = H.h + near * 6 + (A.take ? (H.h < 80 ? 12 : 34) : 0);
    s.dx.t = tame || A.take ? 0 : dx; s.dy.t = tame || A.take ? 0 : dy; s.near.t = A.take ? 1 : Math.max(near, A.key ? 1 : 0); s.open.t = live ? 1 : 0; s.turn.t = A.turn + (A.take ? 180 : live ? 90 : 0); s.z.t = A.down ? 0.965 : 1; s.big.t = A.take ? 1.3 : b0() ? 1 : 1.35;
    const e = $('.li-a'); e.classList.toggle('hot', !!live); e.classList.toggle('take', !!A.take); txt(e.querySelector('.li-say span'), A.take ? 'Drop to add' : 'Add folder'); if (now) for (const k in s) { s[k].x = s[k].t; s[k].v = 0; } wake(); }
  const b0 = () => ord.p.length + ord.v.length;
  function kick(v) { if (A && !calm()) { A.s.z.v += v; wake(); } }
  function drawAdd() { const s = A.s, e = $('.li-a'), w = Math.max(60, s.w.x), h = Math.max(40, s.h.x), x = s.x.x - w / 2 + s.dx.x, y = s.y.x - h / 2 + s.dy.x, o = cl(s.open.x, 0, 1), n = cl(s.near.x, 0, 1); e.style.width = w + 'px'; e.style.height = h + 'px'; e.style.transform = `translate(${x}px,${y}px) scale(${s.z.x})`;
    const R = e.querySelector('rect'); R.setAttribute('width', w - 1); R.setAttribute('height', h - 1); R.style.strokeDasharray = A.take ? '8 6' : `${7 + 7 * o} ${7 - 7 * o}`;   // a hand on it closes the dashes into a line
    const L = $('.li-lit'); L.style.opacity = n; if (A.ptr) { L.style.setProperty('--mx', A.ptr.x - x + 'px'); L.style.setProperty('--my', A.ptr.y - y + 'px'); }
    const T0 = $('.li-say'), lw = A.lw || (A.lw = T0.offsetWidth), ww = lw + 46, room = w > 420; $('.li-plus').style.transform = `translate(${(room ? -o * (ww / 2 - 17) : 0) + s.dx.x * 0.8}px,${s.dy.x * 0.8}px) rotate(${s.turn.x}deg) scale(${s.big.x})`; T0.style.opacity = room ? cl(o * 1.6 - 0.6, 0, 1) : 0; T0.style.transform = `translateX(${-ww / 2 + 46 + (1 - o) * 18 + s.dx.x * 0.5}px)`;
    $('.li-hello').style.transform = `translateY(${s.y.x - h / 2 - 150}px)`; }

  // ---------- tiles and their pictures
  function mkTile(id, name, now) { const e = document.createElement('div'), v = sideOf(id) === 'v', s = sideOf(id), L = slot(s, ord[s].length); e.className = 'li-t' + (v ? ' vid' : ''); e.tabIndex = -1; e.dataset.id = id; e.setAttribute('role', 'option'); e.innerHTML = '<div class="li-n"><span class="li-s"></span><em></em><em class="wh"></em></div>'; el.append(e);
    ord[s].push(id); const t = T[id] = { id, src: base(id), vid: v, name, el: e, pics: [], s: { x: S(L.x), y: S(L.y), w: S(L.w), h: S(L.h), z: S(1), o: S(now ? 1 : 0, 'snap') } }; t.s.o.t = 1;
    if (!now && A && !calm()) { t.s.x.x = A.s.x.x - L.w / 2; t.s.y.x = A.s.y.x - L.h / 2 + scr.x; t.s.z.x = 0.16; const m = performance.now(); t.after = out = Math.max(m, out + 70); kick(1.6); }   // out of the add button, one after another
    return t; }
  let out = 0;
  function mkPic(t, src, rel) { const e = document.createElement('div'); e.className = 'li-p wait' + (t.vid ? ' v' : ''); el.append(e); const p = { el: e, id: ++seq, t, src, rel, a: t.vid ? 16 / 9 : 1.5, wait: 1, s: { x: S(0.3), y: S(0.3), w: S(0.3), h: S(0.3), o: S(0) }, born: 1 }; t.pics.push(p); return p; }
  function gone(id) { const t = T[id]; if (!t) return; t.el.remove(); t.pics.forEach(p => p.el.remove()); const s = sideOf(id); ord[s] = ord[s].filter(x => x !== id); delete T[id]; sel.delete(id); if (cur === id) cur = null; }
  function set(p, x, y, w, h, o) { if (p.held) return; const s = p.s; if (p.born && o) { p.born = 0; s.x.x = x; s.y.x = y; s.w.x = w; s.h.x = h; } s.x.t = x; s.y.t = y; s.w.t = w; s.h.t = h; s.o.t = o; if (o && !p.show) p.ask = 1; p.show = o; }
  function inner(t) { const w = Math.max(40, t.L.w), h = Math.max(30, t.L.h) - HD, L = t.pics, key = [w | 0, h | 0, L.map(p => p.id + ':' + p.a.toFixed(2)).join(), Math.round(CELL() / 60)].join('|'); if (t.key === key) return; t.key = key; if (!L.length) return; const g = 3;
    const rest = L => L.forEach(p => set(p, cl(p.s.x.t, 0, 0.9), cl(p.s.y.t, 0, 0.9), p.s.w.t, p.s.h.t, 0));
    // the box is always filled; a set that would leave a sliver shows fewer pictures instead
    const fill = (L, x0, y0, bw, bh) => { const A = L.map(p => cl(p.a, 0.62, 2.2)), thin = m => m.R.some((q, ri) => { const hh = (bh - g * (m.R.length - 1)) * m.hs[ri] / m.sum, sa = q.reduce((s, i) => s + A[i], 0); return hh < 30 || q.some(i => { const ww = (bw - g * (q.length - 1)) * A[i] / sa; return ww < 30 || ww / hh < 0.45 || ww / hh > 4; }); }); let n = L.length, m = mosaic(A, bw, bh); while (n > 1 && thin(m)) { n--; m = mosaic(A.slice(0, n), bw, bh); } rest(L.slice(n)); const gh = bh - g * (m.R.length - 1); let y = 0; m.R.forEach((q, ri) => { const hh = gh * m.hs[ri] / m.sum, sa = q.reduce((s, i) => s + A[i], 0), gw = bw - g * (q.length - 1); let x = 0; q.forEach(i => { const p = L[i], ww = gw * A[i] / sa; set(p, (x0 + x) / w, (y0 + y) / h, ww / w, hh / h, 1); x += ww + g; }); y += hh + g; }); };
    if (t.id === ODD) { const n = Math.min(L.length, 9); fill(L.slice(0, n), 0, 0, w, h); rest(L.slice(n)); pump(); return; }
    const c = CELL(), tall = w < h * 1.5, f = cl(0.64 * Math.pow(c / 4300, 0.22), 0.4, 0.7), solo = L.length < 2 || c >= 15000, la = cl(L[0].a, 0.66, 2.4), lw = solo || tall ? w : Math.min(w * f, h * la), lh = solo || !tall ? h : Math.min(h * f, w * 0.62), bx = tall ? 0 : lw + g, by = tall ? lh + g : 0, bw = w - bx, bh = h - by, R = L.slice(1); set(L[0], 0, 0, lw / w, lh / h, 1);
    const k = solo ? 0 : cl(Math.round(bw * bh / c), 1, R.length), show = R.slice(0, k);
    if (k) fill(show, bx, by, bw, bh);
    rest(R.slice(k)); pump(); }

  // pictures come a few at a time, the ones that show first, the sources on screen before the rest
  let busy = 0;
  function pump() { if (!el || busy >= 4) return; let best = null, bv = 1e9; for (const id in T) { const t = T[id]; t.pics.forEach((p, i) => { if (!p.ask || p.got) return; const c = SRC.get(p.src); if (!c || !c.there) return; const off = t.L.y > scr.t + VH() ? 1000 : 0, v = off + i; if (v < bv) { bv = v; best = p; } }); }
    if (!best) return; const p = best, g = gen; p.got = 1; busy++;
    Promise.resolve(api.pic(p.src, p.rel)).catch(() => null).then(r => { busy--; if (g !== gen) return pump(); const t = p.t; if (r && r.u) { p.a = cl(r.a || p.a, 0.5, 2.4); p.day = r.day; p.wait = 0; p.el.style.backgroundImage = `url(${r.u})`; p.el.classList.remove('wait'); p.el.classList.add('seen'); } else if (!(SRC.get(p.src) || {}).there) p.got = 0; else if (!p.again) { p.again = 1; setTimeout(() => { if (g === gen) { p.got = 0; pump(); } }, 1200); }   // a busy disk or decoder: once more
      else if (t.pics.length > 1) { p.el.remove(); t.pics = t.pics.filter(x => x !== p); } t.key = ''; words(); wake(); pump(); });
    pump(); }

  // ---------- sources: the Mac's list, shown
  function show(c, now) { // one source's tiles made, kept or taken away as its counts say
    const v = c.clips || 0, n = c.photos || 0, odd = stray(n, v), known = c.photos != null, put = (id, name, want, count, rels) => { let t = T[id]; if (!want) { if (t) gone(id); return null; } if (!t) t = mkTile(id, name, now); t.n = count; t.known = known; if (rels && rels.length) { const had = new Map(t.pics.map(p => [p.rel, p])); const L = rels.map(r => { const p = had.get(r); had.delete(r); return p || mkPic(t, c.id, r); }); t.pics.forEach(p => { if (!L.includes(p)) p.el.remove(); }); t.pics = L; t.key = ''; } else if (!t.pics.length && count) { for (let i = 0; i < Math.min(8, count); i++) { const p = mkPic(t, c.id, ''); p.got = 1; } t.key = ''; } t.ghost = !rels; return t; };
    put(c.id, c.name, n > 0 || !v, n, c.pics);
    if (odd) { gone(c.id + V); const t = T[ODD] || mkTile(ODD, 'Single clips', now); t.known = true; if (c.vids && !t.pics.some(p => p.src === c.id)) { c.vids.slice(0, v).forEach(r => mkPic(t, c.id, r)); t.key = ''; } } else put(c.id + V, c.name, v > 0, v, c.vids);
    oddCount(); }
  function oddCount() { const t = T[ODD]; if (!t) return; let n = 0; SRC.forEach(c => { if (stray(c.photos || 0, c.clips || 0)) n += c.clips; }); t.pics = t.pics.filter(p => { const c = SRC.get(p.src); if (c && stray(c.photos || 0, c.clips || 0)) return true; p.el.remove(); return false; }); t.n = n; if (!n) gone(ODD); }
  function look(c) { if (!c.there || c.asked) return; c.asked = 1; const g = gen; Promise.resolve(api.look(c.id)).catch(() => null).then(r => { if (g !== gen || SRC.get(c.id) !== c) return; if (!r) { c.asked = 0; return; } c.why = r.why || null; if (!r.why) { c.photos = r.photos; c.clips = r.clips; c.pics = r.pics || []; c.vids = r.vids || []; } c.done = 1; show(c); layout(); words(); if (api.changed) api.changed(); }); }
  function refresh(now, add) { if (!el) return Promise.resolve(); const g = gen; return Promise.resolve(api.list()).catch(() => null).then(r => { if (g !== gen || !r || !r.sources) return; const L = r.sources, ids = new Set(L.map(x => x.id)); waiting(r.card, now);
      [...SRC.keys()].forEach(i => { if (!ids.has(i)) { SRC.delete(i); gone(i); gone(i + V); } });
      L.forEach(x => { let c = SRC.get(x.id); if (!c) { c = { ...x }; SRC.set(x.id, c); } else { const was = c.there; Object.assign(c, { name: x.name, there: x.there, card: x.card }); if (!was && x.there) c.asked = 0; } show(c, now); look(c); });
      oddCount(); layout(); if (now) settle(); $('.li-a').classList.add('in'); words(); if (add && add.length) bring(add); pump(); if (api.changed) api.changed(); }); }
  function waiting(name) { pend = name || null; const id = 'card?'; if (!pend) return gone(id); if (!T[id]) mkTile(id, pend); T[id].name = pend; T[id].n = 0; }
  function bring(ids) { const t = T[ids[ids.length - 1]] || T[ids[ids.length - 1] + V]; if (t && t.L) { if (t.L.y + t.L.h + 10 > scr.t + VH()) { scr.t = cl(t.L.y + t.L.h + 10 - VH(), 0, maxScroll()); bar(); } wake(); } }

  // ---------- words
  function words() { if (!el) return; let a = 0, b = 0; for (const id in T) { const t = T[id], e = t.el.firstChild.children, c = SRC.get(t.src), ask = id === 'card?', out = !!c && !c.there, why = c && c.why; txt(e[0], t.name);
      const none = c && c.done && !why && !t.n; txt(e[1], ask ? 'Click to let Lumina in' : why ? WHY[why] || 'Can’t be read' : none ? 'No photos or video Lumina reads' : t.known ? num(t.n) : ''); e[1].classList.toggle('say', !!(why || none));
      txt(e[2], t.vid ? '' : days(t.pics.map(p => p.day))); t.el.classList.toggle('off', out); t.el.classList.toggle('ask', ask || why === 'denied'); t.pics.forEach(p => { const s = SRC.get(p.src); p.el.classList.toggle('off', !!s && !s.there); });
      t.el.classList.toggle('sel', sel.has(id)); t.el.setAttribute('aria-selected', sel.has(id)); t.el.classList.toggle('twin', !sel.has(id) && (sel.has(t.src) || sel.has(t.src + V))); t.el.setAttribute('aria-label', t.name + (ask ? ', a card. Click to let Lumina in' : (t.vid ? ', ' + num(t.n || 0) + ' clips' : ', ' + num(t.n || 0) + ' photos') + (out ? ', not connected' : ''))); if (!ask) t.vid ? b += t.n || 0 : a += t.n || 0; }
    const pick = s => [...sel].filter(i => sideOf(i) === s && T[i]), np = pick('p').reduce((z, i) => z + (T[i].n || 0), 0), nv = pick('v').reduce((z, i) => z + (T[i].n || 0), 0);
    txt(RG.p.querySelector('b'), np && np < a ? num(np) + ' of ' + num(a) : num(a)); txt(RG.v.querySelector('b'), nv && nv < b ? num(nv) + ' of ' + num(b) : num(b)); RG.p.firstChild.setAttribute('aria-label', 'Sort ' + num(np || a) + ' photos'); RG.v.firstChild.setAttribute('aria-label', 'Open ' + num(nv || b) + ' clips in Video'); RG.p.firstChild.title = 'Sort these · ⏎'; RG.v.firstChild.title = 'Open these in Video · ⏎';
    $('.li-hello').classList.toggle('on', !ord.p.length && !ord.v.length); RG.p.firstChild.style.visibility = a ? '' : 'hidden'; RG.v.firstChild.style.visibility = b ? '' : 'hidden';
    const ph = (api.phone && api.phone()) || {}, P = $('.li-phone'); P.classList.toggle('on', !!(ph.on || ph.n)); txt(P.querySelector('b'), ph.n ? num(ph.n) : ''); P.setAttribute('aria-label', ph.n ? num(ph.n) + ' arrived from iPhone' : ph.on ? 'iPhone, listening for AirDrop' : 'Add from iPhone'); P.title = P.getAttribute('aria-label'); }
  let ut; function undoable(f) { U.push(f); if (U.length > 60) U.shift(); const B = $('.li-undo'); B.classList.add('on'); clearTimeout(ut); ut = setTimeout(() => B.classList.remove('on'), 6000); }
  function undo() { const f = U.pop(); if (!f) return false; f(); $('.li-undo').classList.remove('on'); words(); wake(); return true; }

  // ---------- one frame
  function wake() { if (!on && el) { on = true; lt = performance.now(); requestAnimationFrame(frame); } }
  function frame(now) { if (!el) { on = false; return; } const gap = now - lt; lt = now; if (gap > 0) { frames.push(gap); if (frames.length > 600) frames.shift(); } let dt = cl(gap / 1000, 0.004, 0.034), mv = false; const n = Math.ceil(dt / 0.004); dt /= n;
    for (const id in T) if (T[id].L) inner(T[id]);
    for (let i = 0; i < n; i++) { mv = step(scr, dt) || mv; if (A) for (const q in A.s) mv = step(A.s[q], dt) || mv; for (const id in T) { const t = T[id]; if (t.after) { if (now < t.after) { mv = true; continue; } t.after = 0; } for (const q in t.s) mv = step(t.s[q], dt) || mv; for (const p of t.pics) for (const q in p.s) mv = step(p.s[q], dt) || mv; } }
    const H = VH(); if (A) drawAdd();
    for (const id in T) { const t = T[id], s = t.s, w = Math.max(20, s.w.x), h = Math.max(20, s.h.x), X = s.x.x, Y = s.y.x - scr.x, z = s.z.x, o = cl(s.o.x, 0, 1), seen = t.held || (Y < H + DOCK && Y + h > -40), st = t.el.style; st.display = seen ? '' : 'none'; if (seen) { st.width = w + 'px'; st.height = h + 'px'; st.transform = `translate(${X}px,${Y}px) scale(${z})`; st.opacity = o; st.zIndex = t.held ? 20 : 1; t.el.classList.toggle('tight', w < 250); }
      const iw = w, ih = h - HD; for (const p of t.pics) { const q = p.s, e = p.el.style, vis = seen && q.o.x > 0.01; e.display = vis ? '' : 'none'; if (!vis) continue; const pw = Math.max(1, q.w.x * iw), ph = Math.max(1, q.h.x * ih), cx = X + w / 2 + (q.x.x * iw + pw / 2 - w / 2) * z, cy = Y + h / 2 + (HD + q.y.x * ih + ph / 2 - h / 2) * z; p.el.classList.toggle('fly', !!p.held); e.zIndex = p.held ? 26 : t.held ? 21 : 2; e.width = pw + 'px'; e.height = ph + 'px'; e.transform = `translate(${cx - pw / 2}px,${cy - ph / 2}px) scale(${z})`; e.opacity = cl(q.o.x, 0, 1) * o; } }
    for (const s of ['p', 'v']) RG[s].style.transform = `translateY(${-scr.x}px)`; const mx = maxScroll(), B = $('.li-bar'); $('.li-dock').classList.toggle('more', mx > 0 && scr.x < mx - 4); if (mx > 0) { B.style.left = VW() - PAD * 0.5 - 1 + 'px'; B.style.height = H * H / (H + mx) + 'px'; B.style.top = scr.x / (H + mx) * H + 'px'; }
    if (mv || drag) requestAnimationFrame(frame); else on = false; }
  function settle() { place(true); for (const id in T) { const t = T[id]; if (t.L) inner(t); for (const q in t.s) { t.s[q].x = t.s[q].t; t.s[q].v = 0; } for (const p of t.pics) for (const q in p.s) { p.s[q].x = p.s[q].t; p.s[q].v = 0; } } scr.x = scr.t; scr.v = 0; wake(); }
  let bt; function bar() { if (maxScroll() <= 0) return; $('.li-bar').style.opacity = 1; clearTimeout(bt); bt = setTimeout(() => { const b = $('.li-bar'); if (b) b.style.opacity = 0; }, 900); }

  // ---------- opening: what is selected, else everything there is on that side
  function go(side, to) { const s = side === 'video' ? 'v' : 'p', P = [...sel].filter(i => sideOf(i) === s && T[i]), L = P.length ? P : ord[s], ids = []; L.forEach(i => { if (i === 'card?') return; if (i === ODD) SRC.forEach(c => { if (stray(c.photos || 0, c.clips || 0)) ids.push(c.id); }); else ids.push(base(i)); });
    // a source not listed yet goes along; one that is out, empty or refused can't
    const ok = [...new Set(ids)].filter(i => { const c = SRC.get(i); return c && c.there && !c.why && (!c.done || (s === 'v' ? c.clips : c.photos)); }); if (!ok.length) { say(ids.length && ids.some(i => !(SRC.get(i) || {}).there) ? 'not connected · plug it back in' : s === 'v' ? 'no clips here yet' : 'no photos here yet'); return false; } api.open(ok, side, to); return true; }
  function hit(id) { if (id === 'card?') { Promise.resolve(api.card()).then(i => refresh(false, i ? [i] : null)); return true; } const c = SRC.get(base(id)); if (c && c.why === 'denied' && api.settings) { api.settings(); c.asked = 0; return true; } return false; }
  const real = i => i !== 'card?' && i !== ODD;
  function remove() { const ids = [...new Set([...sel].filter(real).map(base))]; if (!ids.length) return false; const was = { p: [...ord.p], v: [...ord.v] }; ids.forEach(i => { api.remove(i); SRC.delete(i); gone(i); gone(i + V); }); oddCount(); sel.clear(); cur = null; layout(); words();
    undoable(() => { Promise.all(ids.map(i => api.restore(i))).then(() => refresh()).then(() => { for (const s of ['p', 'v']) ord[s].sort((a, b) => { const A = was[s].indexOf(a), B = was[s].indexOf(b); return (A < 0 ? 1e6 : A) - (B < 0 ? 1e6 : B); }); sel = new Set(ids.map(i => T[i] ? i : i + V).filter(i => T[i])); layout(); words(); }); }); return true; }
  const order = () => [...new Set([...ord.p, ...ord.v].filter(real).map(base))];
  function follow(s) { const o = s === 'p' ? 'v' : 'p', B = ord[s].map(base), M = ord[o].filter(x => B.includes(base(x))).sort((a, b) => B.indexOf(base(a)) - B.indexOf(base(b))); ord[o] = ord[o].map(x => B.includes(base(x)) ? M.shift() : x); }
  function cover(p) { const t = p.t, q = t.pics[0], sw = (a, b) => { const i = t.pics.indexOf(a), j = t.pics.indexOf(b); if (i < 0 || j < 0) return; [t.pics[i], t.pics[j]] = [b, a]; t.key = ''; wake(); }; if (p === q) return; sw(p, q); const side = t.vid ? 'video' : 'photos'; api.cover(p.src, side, p.rel); undoable(() => { sw(q, p); api.cover(p.src, side, q.rel); }); }

  // ---------- hands
  const here = e => { const b = el.getBoundingClientRect(); return { x: e.clientX - b.x, y: e.clientY - b.y }; }, inside = (q, r) => q.x > r.x && q.x < r.x + r.w && q.y > r.y && q.y < r.y + r.h;
  const at = p => { const s = p.t.s, w = s.w.x, h = s.h.x - HD; return { x: s.x.x + p.s.x.x * w, y: s.y.x - scr.x + HD + p.s.y.x * h, w: p.s.w.x * w, h: p.s.h.x * h }; };
  let zt, sizing = 0; function knob() { const f = Math.log(CELL() / LITTLE) / Math.log(BIG / LITTLE) * 100, u = $('.li-size u'); if (u) { u.style.left = f + '%'; $('.li-size').setAttribute('aria-valuenow', Math.round(f)); } }
  function showSize(ms) { $('.li-size').classList.add('on'); clearTimeout(zt); if (ms) zt = setTimeout(() => { const s = $('.li-size'); if (s) s.classList.remove('on'); }, ms); }
  function resize(c) { size = c ? cl(c, LITTLE, BIG) : 0; try { localStorage.setItem(SIZE_KEY, String(Math.round(size))); } catch (_) {} knob(); wake(); }
  function slide(e) { const r = $('.li-size div').getBoundingClientRect(); resize(LITTLE * Math.pow(BIG / LITTLE, cl((e.clientX - r.x) / r.width, 0, 1))); }
  function click(e, id) { const s = sideOf(id), o = ord[s]; if (hit(id)) return; if (e.shiftKey && cur && sideOf(cur) === s) { const [a, b] = [o.indexOf(cur), o.indexOf(id)].sort((x, y) => x - y); o.slice(a, b + 1).forEach(i => sel.add(i)); } else if (e.metaKey) { sel.has(id) ? sel.delete(id) : sel.add(id); cur = id; } else { const only = sel.size === 1 && sel.has(id); sel.clear(); if (!only) sel.add(id); cur = id; } words(); }
  function down(e) { if (e.button) return; const l = e.target.closest('[data-l]'), tag = l && l.dataset.l; if (tag === 'size') { el.setPointerCapture(e.pointerId); sizing = 1; drag = { size: 1 }; showSize(); slide(e); return; } if (tag === 'add') { A.down = 1; place(); } if (tag) return; const b = e.target.closest('.li-t'); if (!b) { if (sel.size) { sel.clear(); words(); } return; } el.setPointerCapture(e.pointerId); const t = T[b.dataset.id], q = here(e), pk = t.id !== ODD && t.pics.find((p, i) => p.show && i && !p.wait && inside(q, at(p))); drag = { t, pk, q0: pk && { x: q.x - at(pk).x, y: q.y - at(pk).y }, x: e.clientX, y: e.clientY, dx: q.x - t.s.x.x, dy: q.y - t.s.y.x + scr.x }; }
  function move(e) { if (A) { A.ptr = here(e); if (!drag) place(); } if (!drag) { const q = here(e), top = q.y < TOP && q.y > 0 && ord.p.length; if (top && q.x < region('p').x + region('p').w) showSize(); else if (!sizing && $('.li-size').classList.contains('on')) showSize(250); return; }
    const d = drag; if (d.size) return slide(e); if (!d.go && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return; const q = here(e), t = d.t, s = t.s;
    if (d.pk) { const p = d.pk, k = p.s; if (!d.go) { d.go = 1; p.held = 1; Object.assign(k.x, spring('snap')); Object.assign(k.y, spring('snap')); } k.x.t = (q.x - d.q0.x - s.x.x) / s.w.x; k.y.t = (q.y - d.q0.y - s.y.x + scr.x - HD) / (s.h.x - HD); const c = inside(q, at(t.pics[0])); if (d.c !== c) { d.c = c; t.pics[0].el.classList.toggle('dim', c); } return wake(); }
    if (!d.go) { if (t.id === 'card?') return; d.go = 1; d.was = { p: [...ord.p], v: [...ord.v] }; t.held = 1; t.el.classList.add('up'); s.z.t = 1.03; Object.assign(s.x, spring('snap')); Object.assign(s.y, spring('snap')); }
    s.x.t = q.x - d.dx; s.y.t = q.y - d.dy + scr.x; const side = sideOf(t.id), my = q.y + scr.x, o = ord[side], j = o.findIndex((id, i) => id !== t.id && inside({ x: q.x, y: my }, slot(side, i))); if (j >= 0 && d.j !== j) { d.j = j; o.splice(o.indexOf(t.id), 1); o.splice(j, 0, t.id); follow(side); layout(); } else if (j < 0) d.j = -1; wake(); }
  function up(e) { const d = drag; drag = null; if (A && A.down) { A.down = 0; place(); } if (!d) return; if (d.size) { sizing = 0; showSize(700); return; } const t = d.t;
    if (!T[t.id]) return; if (d.go && d.pk) { const p = d.pk; p.held = 0; Object.assign(p.s.x, spring()); Object.assign(p.s.y, spring()); t.pics[0].el.classList.remove('dim'); t.key = ''; if (d.c && e.type === 'pointerup') cover(p); return wake(); }
    if (d.go) { t.held = 0; t.el.classList.remove('up'); const s = t.s; Object.assign(s.x, spring()); Object.assign(s.y, spring()); s.z.t = 1; layout(); if (JSON.stringify(d.was) !== JSON.stringify({ p: ord.p, v: ord.v })) { const was = d.was; api.order(order()); undoable(() => { for (const s of ['p', 'v']) ord[s] = was[s].filter(i => T[i]).concat(ord[s].filter(i => !was[s].includes(i))); layout(); api.order(order()); }); } return; }
    if (e.type === 'pointerup') click(e, t.id); }
  let wt; function wheel(e) { e.preventDefault(); if (e.ctrlKey) { resize(CELL() * Math.exp(-e.deltaY * 0.018)); showSize(900); return; } const m = maxScroll(); if (!m) return; scr.raw = (scr.raw == null ? scr.t : scr.raw) + e.deltaY; const r = scr.raw; scr.t = r < 0 ? rub(r, 60) : r > m ? m + rub(r - m, 60) : r; if (r >= 0 && r <= m) { scr.x = scr.t; scr.v = 0; } bar(); wake(); clearTimeout(wt); wt = setTimeout(() => { scr.raw = null; scr.t = cl(scr.t, 0, maxScroll()); wake(); pump(); }, 110); }
  function tap(e) { const l = e.target.closest('[data-l]'); if (!l) return; const k = l.dataset.l; if (e.detail) l.blur(); if (k === 'add') { A.turn += 90; kick(1.2); place(); api.add(); } else if (k === 'phone') api.phonePage(); else if (k === 'undo') undo(); else if (k === 'sort') go('photos'); else if (k === 'cut') go('video'); }
  function twice(e) { const b = e.target.closest('.li-t'); if (!b || b.dataset.id === 'card?') return; sel = new Set([b.dataset.id]); words(); go(sideOf(b.dataset.id) === 'v' ? 'video' : 'photos'); }

  // ---------- keys (the page's onKey hands them over while Import is up). True: taken.
  let buf = '', bf;
  function reveal() { const L = T[cur] && T[cur].L; if (!L) return; if (L.y - TOP < scr.t) scr.t = Math.max(0, L.y - TOP); if (L.y + L.h + 10 > scr.t + VH()) scr.t = L.y + L.h + 10 - VH(); bar(); words(); wake(); pump(); }
  function pickOne(id, more) { if (!more) sel.clear(); sel.add(id); cur = id; reveal(); }
  function key(e, k, cmd, sh) { if (!el) return false; const stop = () => { if (e.preventDefault) e.preventDefault(); return true; }, all = [...ord.p, ...ord.v];
    if (cmd) { const c = String(k).toLowerCase(); if (c === 'a') { sel = new Set(all.filter(i => i !== 'card?')); words(); return stop(); } if (c === 'z') { if (!sh) undo(); return stop(); } return false; }
    if (e.altKey) return false;
    if (k === 'Escape') { if (!sel.size) return false; sel.clear(); words(); return stop(); }
    if (k === 'Enter') { buf = ''; if (e.repeat) return stop(); if (cur && sel.size === 1 && hit(cur)) return stop(); go(cur && sel.has(cur) ? (sideOf(cur) === 'v' ? 'video' : 'photos') : ord.p.length ? 'photos' : 'video'); return stop(); }
    if (k === 'Backspace' || k === 'Delete') { remove(); return stop(); }
    if (k === '=' || k === '+') { resize(CELL() * 1.6); showSize(900); return stop(); } if (k === '-' || k === '_') { resize(CELL() / 1.6); showSize(900); return stop(); } if (k === '0' && !buf) { resize(0); showSize(900); return stop(); }
    if (/^Arrow/.test(k)) { if (!all.length) return stop(); const s = cur && T[cur] ? sideOf(cur) : ord.p.length ? 'p' : 'v', o = ord[s], C = cols(s); let i = cur ? o.indexOf(cur) : -1; const d = k.slice(5); if (i < 0) return pickOne(o[0]), stop();
      if (d === 'Down') i = Math.min(o.length - 1, i + C); else if (d === 'Up') i = Math.max(0, i - C); else { const r = d === 'Right', c = i % C + (r ? 1 : -1); if (c < 0 && s === 'v' && ord.p.length) return pickOne(ord.p[Math.min(Math.floor(i / C) * cols('p') + cols('p') - 1, ord.p.length - 1)], sh), stop(); if ((c >= C || r && !o[i + 1]) && s === 'p' && ord.v.length) return pickOne(ord.v[Math.min(Math.floor(i / C) * cols('v'), ord.v.length - 1)], sh), stop(); if (c >= 0 && c < C && o[i + (r ? 1 : -1)]) i += r ? 1 : -1; } pickOne(o[i], sh); return stop(); }
    if (k.length === 1 && (/[\p{L}\d]/u.test(k) || (k === ' ' && buf))) { buf += k.toLowerCase(); clearTimeout(bf); bf = setTimeout(() => { buf = ''; }, 900); const id = all.find(i => T[i].name.toLowerCase().startsWith(buf)); if (id) pickOne(id); return stop(); }
    return false; }

  let ro = null;
  function mount(host, a) { if (el === host) return; if (el) unmount(); if (!document.getElementById('li-css')) { const s = document.createElement('style'); s.id = 'li-css'; s.textContent = CSS; document.head.append(s); }
    el = host; api = a; gen++; busy = 0; buf = ''; T = {}; A = mkAdd(); out = 0; SRC = new Map(); ord = { p: [], v: [] }; sel = new Set(); cur = null; drag = null; U = []; on = false; scr = S(0); el.innerHTML = SHELL; el.setAttribute('role', 'listbox'); el.setAttribute('aria-label', 'Folders and cards'); el.setAttribute('aria-multiselectable', 'true'); RG = { p: $('.li-rg.p'), v: $('.li-rg.v') }; metrics(); knob(); el.classList.toggle('li-calm', calm()); place(true); drawAdd();
    const B = $('.li-add'); B.addEventListener('focus', () => { if (A && B.matches(':focus-visible')) { A.key = 1; place(); } }); B.addEventListener('blur', () => { if (A) { A.key = 0; place(); } });
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', () => { if (A) { A.ptr = null; A.down = 0; place(); } if (!sizing && el) showSize(250); }); el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('click', tap); el.addEventListener('dblclick', twice);
    ro = new ResizeObserver(() => { if (el) { layout(); wake(); } }); ro.observe(el); words(); $('.li-hello').classList.remove('on'); return refresh(true); }
  function unmount() { if (!el) return; gen++; if (ro) ro.disconnect(); el.innerHTML = ''; el = null; A = null; on = false; clearTimeout(ut); clearTimeout(bt); clearTimeout(zt); }
  root.LuminaImport = { mount, unmount, refresh, go, key, undo, words, has: s => ord[s === 'video' ? 'v' : 'p'].some(i => T[i] && (T[i].n || 0) > 0), take: b => { if (!A || !!A.take === !!b) return; A.take = b ? 1 : 0; if (!b) kick(1.4); place(); },
    here: () => !!el && el.isConnected, get on() { return !!el; }, state: () => ({ pics: Object.values(T).reduce((n, t) => n + t.pics.length, 0), p: ord.p.map(i => ({ id: i, name: T[i].name, n: T[i].n, shown: T[i].pics.filter(p => p.show).length, got: T[i].pics.filter(p => !p.wait).length })), v: ord.v.map(i => ({ id: i, name: T[i].name, n: T[i].n, shown: T[i].pics.filter(p => p.show).length, got: T[i].pics.filter(p => !p.wait).length })), sel: [...sel], size: CELL(), add: A && { y: A.s.y.x, h: A.s.h.x, w: A.s.w.x, open: A.s.open.x, take: !!A.take }, scroll: scr.x, moving: on, frames: frames.slice() }) };
})(typeof window !== 'undefined' ? window : globalThis);
