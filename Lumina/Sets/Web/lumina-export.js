// The one Export (owner 2026-12-11: "we should have one import and one export page"; drawn 2026-12-14): Import upside down.
// The photos kept and the clips selected on top, sharing the window by how many there are; under each title what it is saved
// as; one line from each down to the one place both go to; the last square saves everything. Mounted by Photos' page where
// the app has both sides (`luminaSwitch.out`). It draws what it is told (draw) and calls back; it writes nothing itself.
(root => {
  if (root.LuminaExport) return;   // the page's head can run again once the page is up; the one that is mounted stays
  const GAP = 4, MAX = 40, cl = (v, a, b) => Math.max(a, Math.min(b, v)), num = n => Number(n || 0).toLocaleString('en-US');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const CSS = `
[data-lumina="export"]{position:absolute;inset:0;overflow:hidden;background:#181716;color:#EFECE6;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','Helvetica Neue',sans-serif;font-size:13px;font-variant-numeric:tabular-nums;user-select:none;-webkit-user-select:none;--ph:#FFD27A;--vi:#86B6DC}
:where([data-lumina="export"]) button{all:unset;box-sizing:border-box;cursor:pointer}[data-lumina="export"] button:focus-visible{box-shadow:0 0 0 2px var(--ph)}[data-lumina="export"] .none{display:none!important}
.lx-part{position:absolute;left:0;top:0}.lx-tt{display:flex!important;align-items:baseline;gap:.26em;height:1.12em;line-height:1.12em;font-family:'Iowan Old Style','Palatino',Georgia,serif;font-variant-numeric:lining-nums tabular-nums;white-space:nowrap;border-radius:6px}
.lx-tt span{color:#6F6A62;transition:color var(--m-settle)}.lx-tt b{font-weight:400}.v .lx-tt span{color:#54738B}.v .lx-tt b{color:var(--vi)}.lx-tt i{font:400 .5em -apple-system,sans-serif;color:#8B867E;align-self:center;opacity:0;transform:translateX(-6px);transition:transform var(--m-settle),opacity var(--m-settle)}.lx-tt:hover i,.lx-tt:focus-visible i{opacity:1;transform:none}.lx-tt:hover span{color:#A8A297}.v .lx-tt:hover span{color:#7FA3BF}
.lx-kinds{display:flex;align-items:center;gap:8px;height:30px;margin-top:8px;white-space:nowrap}.lx-k{height:30px;padding:0 13px;border-radius:15px;display:flex!important;align-items:center;font-size:14px;color:#8B867E;box-shadow:inset 0 0 0 1px rgba(239,236,230,.14);transition:background var(--m-snap),color var(--m-snap)}.lx-k:hover{color:#EFECE6}.lx-k[aria-checked="true"]{background:#34322E;color:#EFECE6;box-shadow:none}.v .lx-k[aria-checked="true"]{background:#24384A;color:#CFE4F5}
.lx-k.eph{opacity:0;transition:opacity var(--m-snap)}.lx-part:hover .eph,.lx-part:focus-within .eph{opacity:1}.lx-why{font-size:13.5px;color:#FFB4A2;overflow:hidden;text-overflow:ellipsis;min-width:0}
.lx-pics{position:absolute;left:0;transition:opacity var(--m-settle)}.lx-part.off .lx-pics{opacity:.28}.lx-p{position:absolute!important;border-radius:2px;background:#262421 center 38%/cover no-repeat;transition:filter var(--m-settle)}.lx-p.wait{filter:brightness(.34)}.lx-p:hover{filter:brightness(1.1)}.lx-p.wait:hover{filter:brightness(.34)}
.lx-lines{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;fill:none;stroke-linecap:round;stroke-width:2.5}.lx-lines .halo{stroke:#181716;stroke-width:9}.lx-lines .p{stroke:#B8B3AB}.lx-lines .v{stroke:var(--vi)}.lx-lines .l{transition:stroke var(--m-settle),opacity var(--m-settle)}.lx-lines .dim{opacity:.22}.lx-lines .ok{stroke:#8FCB8B}
.lx-strip{position:absolute;display:flex;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;overscroll-behavior:contain}.lx-strip::-webkit-scrollbar{display:none}
.lx-s{position:relative;box-sizing:border-box;flex:none;height:100%;border-radius:16px;background:#232220;box-shadow:inset 0 0 0 1px rgba(239,236,230,.1);padding:13px 16px;display:flex!important;flex-direction:column;overflow:hidden;white-space:nowrap;transition:background var(--m-snap),box-shadow var(--m-snap)}.lx-s:hover{background:#2B2A28;box-shadow:inset 0 0 0 1px rgba(239,236,230,.26)}.lx-s>*{overflow:hidden;text-overflow:ellipsis;max-width:100%}
.lx-s .w{font-size:12px;line-height:18px;color:#9A958D}.lx-s .n{font:400 21px/27px 'Iowan Old Style','Palatino',Georgia,serif;margin-top:3px}.lx-s .c{margin-top:auto;font-size:13px;line-height:19px;color:#8B867E}.lx-s.sel{background:#2E2A22;box-shadow:inset 0 0 0 1.5px var(--ph)}.lx-s.sel .c{color:#EFECE6}.lx-s.ok{background:#202A20;box-shadow:inset 0 0 0 1.5px rgba(143,203,139,.6)}[data-lumina="export"] .lx-s:focus-visible{box-shadow:inset 0 0 0 2px var(--ph)}
.lx-s.mid{align-items:center;justify-content:center;gap:7px;font-size:15px;font-weight:500}.lx-s.mid svg{fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;flex:none}.lx-s.mid em{font-style:normal;font-weight:400;font-size:12.5px;color:#8B867E}
.lx-s.add{background:none;box-shadow:none;flex:1 0 auto;color:#C9C4BB}.lx-s.add:hover{color:#fff}.lx-s.add .edge{position:absolute;pointer-events:none;inset:0;width:100%;height:100%;max-width:none}.lx-s.add rect{stroke:rgba(239,236,230,.42);stroke-width:2.25;stroke-dasharray:.1 7.5;transition:stroke var(--m-settle)}.lx-s.add:hover rect{stroke:rgba(239,236,230,.72)}
.lx-add,.lx-go{position:absolute}.lx-go .n{font-size:30px;line-height:36px;margin:0}.lx-go.hot{background:var(--ph);color:#1E1D1B;box-shadow:none}.lx-go.hot:hover{background:#FFDC95}.lx-go.hot .w,.lx-go.hot .c{color:#5C4A20}.lx-go.no{cursor:default!important}.lx-go.no:not(.fin){opacity:.5}.lx-go.fin,.lx-go.fin:hover{background:#202A20;box-shadow:inset 0 0 0 1.5px rgba(143,203,139,.6)}.lx-go .w button{color:#8B867E}.lx-go .w button:hover{color:#EFECE6}
.lx-open{display:flex;gap:6px;margin-top:auto;flex-wrap:wrap;white-space:nowrap}.lx-open button{font-size:13px;line-height:20px;color:#C9C4BB;width:100%}.lx-open button:hover{color:#fff;text-decoration:underline;text-underline-offset:3px}
.lx-none{position:absolute;left:0;right:0;display:grid;justify-items:center;gap:10px;text-align:center}.lx-none b{font:400 clamp(30px,3.4vw,48px)/1.1 'Iowan Old Style','Palatino',Georgia,serif}.lx-none span{font-size:15px;color:#8B867E}
@media (prefers-reduced-motion:reduce){[data-lumina="export"] *{transition-duration:1ms!important}}`;
  const PH = '<svg width="22" height="34" viewBox="0 0 22 34" aria-hidden="true"><rect x="1.5" y="1.5" width="19" height="31" rx="4.5"/><path d="M8.5 5.5h5"/></svg>', PLUS = '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M3 12h18"/></svg>';
  const part = (k, w) => `<section class="lx-part ${k}" data-l="part-${k}" aria-label="${w}"><button class="lx-tt" data-l="title-${k}"><span>${w}</span><b></b><i>›</i></button><div class="lx-kinds"></div><div class="lx-pics"></div></section>`;

  let el = null, api = null, M = null, on = false, ro = null, raf = 0, X = { p: null, v: null, ph: null }, drawn = {}, lt = 0;
  const $ = q => el.querySelector(q), put = (n, k, html) => { if (drawn[k] !== html) { drawn[k] = html; n.innerHTML = html; } };
  const calm = () => !!(root.LuminaMotion && root.LuminaMotion.reduced());

  // rows of pictures that fill a box edge to edge: every number of rows is tried, the evenest one is taken and eased to the height
  function rows(A, W, H) {
    let best = null; const n = A.length, tot = A.reduce((s, a) => s + a, 0);
    for (let r = 1; r <= Math.min(n, 12); r++) {
      const R = [[]]; let s = 0;
      A.forEach((a, i) => { if (R.length < r && R[R.length - 1].length && s + a / 2 > tot / r * R.length) R.push([]); R[R.length - 1].push(i); s += a; });
      if (R.length < r) continue;
      const hs = R.map(q => (W - GAP * (q.length - 1)) / q.reduce((z, i) => z + A[i], 0)), sum = hs.reduce((a, b) => a + b, 0), k = (H - GAP * (r - 1)) / sum;
      const cost = Math.abs(Math.log(k)) * 1.6 + 0.5 * Math.log(Math.max(...hs) / Math.min(...hs));
      if (k > 0 && (!best || cost < best.cost)) best = { cost, R, hs, k };
    }
    return best;
  }
  // As many pictures as still read at this size, spread evenly over the whole set.
  function some(L, W, H) { const n = Math.min(L.length, MAX, Math.max(1, Math.floor(W * H / (96 * 144)))); return n >= L.length ? L.map((p, i) => [p, i]) : Array.from({ length: n }, (_, i) => Math.floor(i * L.length / n)).map(i => [L[i], i]); }

  function side(k, S, x, y, w, h, fs) {
    const n = $('.lx-part.' + k); n.classList.toggle('none', !S); if (!S) return;
    n.style.cssText = `transform:translate(${x}px,${y}px);width:${w}px;height:${h}px`; n.classList.toggle('off', !S.on);
    const tt = n.querySelector('.lx-tt'); tt.style.fontSize = fs + 'px'; tt.querySelector('b').textContent = num(S.n); tt.setAttribute('aria-label', S.aria);
    put(n.querySelector('.lx-kinds'), k + 'k', S.kinds.map(c => c.eph ? `<button class="lx-k eph" data-l="${esc(c.id)}" title="${esc(c.tip || '')}">${esc(c.t)}</button>` : `<button class="lx-k" role="switch" data-l="${esc(c.id)}" aria-checked="${!!c.on}" title="${esc(c.tip || '')}">${esc(c.t)}</button>`).join('') + (S.why ? `<span class="lx-why" role="status">${esc(S.why)}</span>` : ''));
    const top = Math.round(fs * 1.12 + 8 + 30 + 12), bh = Math.max(40, h - top), P = some(S.pics, w, bh), A = P.map(([p]) => cl(p.a || 1.5, 0.56, 2.4)), B = P.length ? rows(A, w, bh) : null, box = n.querySelector('.lx-pics'); box.style.cssText = `top:${top}px;width:${w}px;height:${bh}px`;
    let html = ''; const at = [];
    if (B) { let yy = 0; B.R.forEach((q, j) => { let xx = 0; const rh = B.hs[j] * B.k; q.forEach(i => { const ww = A[i] * B.hs[j]; at.push([i, xx, yy, ww, rh]); xx += ww + GAP; }); yy += rh + GAP; }); }
    at.forEach(([i, xx, yy, ww, hh]) => { const p = P[i][0]; html += `<button class="lx-p" tabindex="-1" data-l="pic" data-side="${k}" data-i="${p.i == null ? P[i][1] : p.i}" aria-label="${esc(p.name || '')}" title="${esc(p.name || '')}" style="left:${xx.toFixed(1)}px;top:${yy.toFixed(1)}px;width:${ww.toFixed(1)}px;height:${hh.toFixed(1)}px;background-image:url(${esc(p.u || '')})"></button>`; });
    put(box, k + 'p', html);
    box.querySelectorAll('.lx-p').forEach(b => b.classList.toggle('wait', S.got != null && +b.dataset.i >= S.got));
  }

  // ---------- the lines: each slides along to the place that is picked, on the app's own spring
  const spring = () => { const m = root.LuminaMotion, s = m ? m.SPRINGS.settle : { omega: 32, zeta: 0.8 }; return [s.omega * s.omega, 2 * s.zeta * s.omega]; };
  function aim(k, x) { if (x == null) { X[k] = null; return; } if (!X[k]) X[k] = { x, v: 0, t: x }; X[k].t = x; if (calm()) { X[k].x = x; X[k].v = 0; } }
  function bend(xa, xb, y0, ym, y1) { const d = Math.sign(xb - xa), r = Math.min(10, Math.abs(xb - xa) / 2); return r < 1 ? `M${xb} ${y0}V${y1}` : `M${xa} ${y0}V${ym - r}q0 ${r} ${d * r} ${r}H${xb - d * r}q${d * r} 0 ${d * r} ${r}V${y1}`; }
  function lines() {
    const g = M && M.geo; if (!g) return; let s = '';
    const one = (k, from, ym, cls) => { const q = X[k]; if (!q || from == null) return; const d = bend(+from.toFixed(1), +q.x.toFixed(1), g.y0, ym, g.y1); s += `<path class="halo" d="${d}"/><path class="l ${cls}" data-l="line-${k}" d="${d}"/>`; };
    const c = S => (S.on ? '' : ' dim') + (S.done ? ' ok' : '');
    if (M.photos && g.px != null) { one('p', g.px, g.y0 + g.dy * 0.36, 'p' + c(M.photos)); if (M.phone && M.phone.on) one('ph', g.px, g.y0 + g.dy * 0.36, 'p' + c(M.photos)); }
    if (M.video && g.vx != null) one('v', g.vx, g.y0 + g.dy * 0.68, 'v' + c(M.video));
    $('.lx-lines').innerHTML = s;
  }
  function tick(t) { raf = 0; if (!on) return; const dt = Math.min(0.032, lt ? (t - lt) / 1000 : 0.016), [k, c] = spring(); let more = false; lt = t;
    for (const q of Object.values(X)) { if (!q || (q.x === q.t && !q.v)) continue; for (let i = 0; i < 4; i++) { q.v += (-k * (q.x - q.t) - c * q.v) * dt / 4; q.x += q.v * dt / 4; } if (Math.abs(q.x - q.t) < 0.3 && Math.abs(q.v) < 4) { q.x = q.t; q.v = 0; } else more = true; }
    lines(); if (more) raf = requestAnimationFrame(tick); else lt = 0; }
  const run = () => { if (!raf) raf = requestAnimationFrame(tick); };

  let seen = '';
  function draw(m) {
    if (!on) return; if (m) M = m; if (!M) return;
    const W = el.clientWidth, H = el.clientHeight; if (!W || !H) return;
    const pad = W < 620 ? 14 : 28, g = W < 620 ? 8 : 14, narrow = W < 700, Z = Math.round(cl(H * 0.18, 92, 156)), y1 = H - 24 - Z, dy = Math.round(cl(H * 0.072, 40, 62)), y0 = y1 - dy, T = Math.round(cl(H * 0.022, 10, 20)), fs = cl(W / 32, 30, 46), P = M.photos, V = M.video, G = 32;
    const pn = P ? P.n : 0, vn = V ? V.n : 0, both = P && V, bw = W - 2 * pad - (both && !narrow ? G : 0), bh = y0 - 8 - T;
    // the share of the window is the share of what is saved, never so thin that its title and kinds don't fit
    const sh = both ? cl(pn / Math.max(1, pn + vn * 1.6), narrow ? 0.36 : Math.max(0.28, 330 / bw), narrow ? 0.64 : 1 - Math.max(0.24, 290 / bw)) : P ? 1 : 0, gy = 20;
    const pw = narrow ? bw : bw * sh, ph = narrow && both ? (bh - gy) * sh : bh, vx = !both || narrow ? pad : pad + pw + G, vy = narrow && both ? T + ph + gy : T;
    side('p', P, pad, T, pw, ph, fs); side('v', V, vx, vy, narrow || !both ? bw : bw - pw, narrow && both ? bh - gy - ph : bh, fs);
    const none = $('.lx-none'); none.classList.toggle('none', !!(P || V)); none.style.top = Math.round(bh * 0.4) + 'px'; none.querySelector('b').textContent = M.empty || 'Nothing kept yet'; none.querySelector('span').textContent = M.emptySub || '';
    // the squares: places, the phone, Add; the last one saves
    const gw = cl(W * 0.16, 132, 220), st = $('.lx-strip'), n = M.places.length + (M.phone ? 1 : 0), room = W - 2 * pad - gw - g, aw = cl(W * 0.11, 92, 150), sw = cl((room - aw - g * n) / Math.max(1, n), 112, Z * 1.3);
    st.style.cssText = `left:${pad}px;top:${y1}px;width:${Math.max(0, Math.min(n * (sw + g) - g, room - aw - g))}px;height:${Z}px;gap:${g}px`;
    put(st, 's', M.places.map(p => `<button class="lx-s ${p.ok ? 'ok' : p.on ? 'sel' : ''}" role="radio" aria-checked="${!!p.on}" data-l="place" data-id="${esc(p.id)}" title="${esc(p.tip || '')}" aria-label="${esc(p.aria || p.n)}" style="width:${sw}px"><span class="w">${esc(p.w)}</span><span class="n">${esc(p.n)}</span><span class="c">${esc(p.c)}</span></button>`).join('')
      + (M.phone ? `<button class="lx-s mid ${M.phone.on ? 'sel' : ''}" role="switch" aria-checked="${!!M.phone.on}" data-l="phone" title="${esc(M.phone.tip || '')}" style="width:${sw}px">${PH}<span>iPhone</span><em>${esc(M.phone.c)}</em></button>` : '')
    );
    // the place chosen is in sight when the page opens, the window changes or another is chosen; a scroll by hand is left alone
    const sel = M.places.find(p => p.on), k = (sel ? sel.id : '') + '|' + W + '|' + n, b = k !== seen && st.querySelector('[data-l="place"][aria-checked="true"]'); seen = k;
    if (b) { const l = b.offsetLeft, r = l + b.offsetWidth; if (l < st.scrollLeft) st.scrollLeft = l; else if (r > st.scrollLeft + st.clientWidth) st.scrollLeft = r - st.clientWidth; }
    const add = $('.lx-add'), used = Math.min(n * (sw + g), room - aw), ax = pad + (n ? used : 0); add.style.cssText = `left:${ax}px;top:${y1}px;width:${pad + room - ax}px;height:${Z}px`;
    put(add, 'a', `<button class="lx-s mid add" data-l="add" style="width:100%"><svg class="edge" aria-hidden="true"><rect x="1.5" y="1.5" rx="15" style="width:calc(100% - 3px);height:calc(100% - 3px)"/></svg>${PLUS}<span>Add folder</span></button>`);
    const go = $('.lx-go'), o = M.go; go.className = 'lx-s lx-go ' + (o.hot ? 'hot ' : '') + (o.off ? 'no ' : '') + (o.open ? 'fin' : ''); go.style.cssText = `left:${W - pad - gw}px;top:${y1}px;width:${gw}px;height:${Z}px`; go.setAttribute('role', o.open ? 'group' : 'button'); go.tabIndex = o.open ? -1 : 0; go.setAttribute('aria-disabled', String(!!o.off && !o.open)); go.setAttribute('aria-label', o.aria || o.n); go.title = o.tip || '';
    put(go, 'g', `<span class="w">${o.open ? '<button data-l="open" data-id="again">Export again</button>' : esc(o.w)}</span><span class="n">${esc(o.n)}</span>` + (o.open && o.open.length ? `<div class="lx-open">${o.open.map(b => `<button data-l="open" data-id="${esc(b.id)}">${esc(b.t)}</button>`).join('')}</div>` : `<span class="c">${(o.c || []).map(esc).join('<br>')}</span>`));
    // where the lines end: the middle of the square, held inside the row when it has scrolled away
    const at = q => { const b = st.querySelector(q); if (!b) return null; const r = b.getBoundingClientRect(), e = el.getBoundingClientRect(); return cl(r.left - e.left + r.width / 2, pad + 12, pad + room - aw - g - 12); };
    const to = at('[data-l="place"][aria-checked="true"]'), tph = at('[data-l="phone"]'), two = both && P.on && V.on;
    M.geo = { y0, y1, dy, px: P ? pad + 12 : null, vx: V ? (narrow && both ? W - pad - 12 : vx + 12) : null };
    aim('p', P ? to == null ? null : to - (two ? 9 : 0) : null); aim('v', V ? to == null ? null : to + (two ? 9 : 0) : null); aim('ph', P ? tph : null); lines(); run();
  }
  const step = d => { const L = M.places, i = L.findIndex(p => p.on), j = cl(i < 0 ? 0 : i + d, 0, L.length - 1); if (L[j] && j !== i) { api.place(L[j].id); } };

  function click(e) { const b = e.target.closest('[data-l]'); if (!b || !el.contains(b)) return; const l = b.dataset.l;
    if (l === 'go') return void (M.go.off || api.go()); if (l === 'open') { e.stopPropagation(); return api.open(b.dataset.id); }
    if (l === 'place') return api.place(b.dataset.id); if (l === 'phone') return api.phone(); if (l === 'add') return api.add();
    if (l === 'title-p') return api.side('photos'); if (l === 'title-v') return api.side('video'); if (l === 'pic') return api.pic(b.dataset.side === 'v' ? 'video' : 'photos', +b.dataset.i); if (l.indexOf('kind-') === 0 || l.indexOf('set-') === 0) return api.kind(l); }

  root.LuminaExport = {
    get on() { return on; }, here: () => !!el && el.isConnected,
    mount(node, a) { if (el === node) { api = a; return; } if (el) this.unmount(); el = node; api = a; on = true; drawn = {}; X = { p: null, v: null, ph: null };
      if (!document.getElementById('lx-css')) { const s = document.createElement('style'); s.id = 'lx-css'; s.textContent = CSS; document.head.appendChild(s); }
      el.innerHTML = `<svg class="lx-lines" aria-hidden="true"></svg>${part('p', 'Photos')}${part('v', 'Video')}<div class="lx-none none" role="status"><b></b><span></span></div><div class="lx-strip" role="radiogroup" aria-label="Save to"></div><div class="lx-add"></div><div class="lx-s lx-go" role="button" tabindex="0" data-l="go"></div>`;
      el.addEventListener('click', click); $('.lx-strip').addEventListener('scroll', () => draw(), { passive: true });
      ro = new ResizeObserver(() => draw()); ro.observe(el); if (M) draw(); },
    unmount() { if (!el) return; on = false; cancelAnimationFrame(raf); raf = 0; lt = 0; if (ro) ro.disconnect(); el.removeEventListener('click', click); el.innerHTML = ''; el = null; api = null; M = null; },
    draw, step,
    state: () => ({ places: M ? M.places : [], photos: M && M.photos, video: M && M.video, go: M && M.go, moving: Object.values(X).some(q => q && q.x !== q.t), lines: el ? [...el.querySelectorAll('.lx-lines .l')].map(p => [p.dataset.l, p.getAttribute('class')]) : [] }),
  };
})(typeof window !== 'undefined' ? window : globalThis);
