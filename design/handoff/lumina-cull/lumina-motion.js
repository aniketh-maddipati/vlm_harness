// lumina-motion.js: the canvas's one motion formula (owner 2026-12-03: "manipulate stacks in spring like elastic fashion";
// "it feels jerkey and not very formulaic"). One damped spring, three named stiffnesses and nothing else:
//   snap    ≈ 120 ms   a press, a lift, a hover, a ring in or out: small things that answer the hand (the page's 120 ms before the springs)
//   settle  ≈ 240 ms   layout: tiles and rows moving to new places (FLIP), stacks fanning and folding, the sweep
//   soft    ≈ 240 ms   big or far things: a group sliding in, a pane, a band (was 320 / 450: the motion tokens hold every
//                      move to 120–250 ms, docs/motion/MOTION.md; soft keeps its name for the places that ask for it)
//   arrive  ≈ 180 ms   ζ = 1, no overshoot: a thumb or knob arriving at its place (the motion tokens' ease-out, which keeps
//                      its speed when redirected; docs/motion/MOTION.md)
// The others are ζ = 0.8 (≈ 1.5 % overshoot), each one's time the time to be within 0.2 % of the place. Interruptible: a new move starts
// from where the old one is, with its speed (retargeting, never stacking). Reduced motion: no movement, crossfades only.
// It runs on the compositor (Web Animations, a CSS linear() easing sampled from the spring, transform and opacity only).
// Nothing else on the canvas animates with its own duration or ease: use these.
//
//   M.SPRINGS                          {snap, settle, soft}: {ms, zeta, omega}
//   M.reduced()                        reduced motion (the Mac's setting, or window.luminaMotionOff)
//   M.at(t, o) → {x, v}                the spring 0 → 1 at t s: position and speed; o = {spring, v0 (distances per s)}
//   M.ms(o)                            its duration (o.spring, default settle)
//   M.easing(o)                        the linear() easing (cached per spring and starting speed)
//   M.css(prop, spring)                a CSS transition on the spring: 'height 320ms linear(…)'
//   M.move(node, dx, dy, o)            FLIP: from (dx, dy) px off to where it is. o: spring, v {x,y} px/s (default: the speed
//                                      its running move had), s [sx, sy] scale to start from, op opacity to start from, delay ms
//   M.enter(node, o) / M.exit(node, o) a new tile fades and scales in from 0.96; a removed one scales to 0.96 and fades out
//                                      (exit holds its end: the caller removes the node, or passes o.done)
//   M.lift(node, on)                   pressed: 1.02 and a shadow on snap; off: back
//   M.stagger(i, n)                    the delay of the i-th of n in a fan: 25 ms each, the whole at most 250 ms
//   M.speed(node) → {x, y}             the speed (px/s) of its running move now
//   M.stop(node)                       cancel its move (it is at its place)
//   M.rubber(over, limit, c)           rubber band: past the end a pull of `over` px shows as less and less
//   M.settle(pos, v, a, b)             release (a < b): a flick over 400 px/s goes its way; slower, the end its momentum nears
//   M.glide(o) → {stop, pos, speed}    a throw: from o.from at o.v px/s it slows with friction (o.k per s, default 4: a flick
//                                      of 1000 px/s travels 250 px) and rests; past o.min / o.max it stretches a little and comes
//                                      back on the arrive spring with the speed it had (2000 px/s past an end ≈ 15 px). o.set(x)
//                                      each frame, o.done(x) at rest; stop() leaves it where it is (a grab mid-glide).
//                                      Reduced motion: no glide, set at once where it would have come to rest.
//   M.tracker() → {add(x, t), v(now)}  a pointer's speed (px/s) over its last 100 ms; 0 if it was held still 60 ms before release
//   M.stats()                          {moves, interrupted, reduced}
(function (root) {
  'use strict';
  // ζ < 1: within 0.2 % when e^(−ζωt) = 1/500; ζ = 1: (1 + ωt)·e^(−ωt) < 0.2 % at ωt = 8.6
  const Z = 0.8, mk = (ms, zeta) => (zeta = zeta || Z, { ms, zeta, omega: zeta >= 1 ? 8.6 / (ms / 1000) : Math.log(500) / (zeta * ms / 1000) });
  const SPRINGS = { snap: mk(120), settle: mk(240), soft: mk(240), arrive: mk(180, 1) }, STEPS = 40;
  const live = new WeakMap(), cache = new Map(), st = { moves: 0, interrupted: 0 };
  const mq = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => !!(root.luminaMotionOff || (mq && mq.matches));
  const SP = o => SPRINGS[(o && o.spring) || 'settle'] || SPRINGS.settle;
  function at(t, o) { const p = SP(o), v0 = (o && o.v0) || 0, z = p.zeta, w = p.omega;
    if (z >= 1) { const B = w - v0, e = Math.exp(-w * t); return { x: 1 - e * (1 + B * t), v: e * (v0 + w * B * t) }; }   // critically damped
    const wd = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * t), c = Math.cos(wd * t), s = Math.sin(wd * t), B = (v0 - z * w) / wd;
    return { x: 1 - e * (c - B * s), v: z * w * e * (c - B * s) + e * (wd * s + B * wd * c) }; }
  const ms = o => SP(o).ms;
  function easing(o) { const name = (o && o.spring) || 'settle', v0 = Math.max(-40, Math.min(40, (o && o.v0) || 0)), key = name + '|' + v0.toFixed(1); let e = cache.get(key); if (e) return e;
    // points closer together at the start, where a spring that keeps a speed turns (a reversal on arrive takes ~3 ms)
    const T = ms(o) / 1000, pts = []; for (let i = 1; i <= STEPS; i++) { const f = Math.pow(i / STEPS, 1.6); pts.push(i === STEPS ? '1' : (Math.round(at(T * f, { spring: name, v0 }).x * 10000) / 10000) + ' ' + (Math.round(f * 10000) / 100) + '%'); }
    e = 'linear(0, ' + pts.join(', ') + ')'; if (cache.size > 300) cache.clear(); cache.set(key, e); return e; }
  const css = (prop, spring) => reduced() ? prop + ' 1ms' : prop + ' ' + ms({ spring }) + 'ms ' + easing({ spring });
  function speed(n) { const L = live.get(n); if (!L || !L.a || L.a.playState !== 'running' || !L.d) return { x: 0, y: 0 }; const t = Math.max(0, ((L.a.currentTime || 0) - L.delay) / 1000); if (t >= L.T) return { x: 0, y: 0 };
    const v = at(t, L.o).v; return { x: -L.dx * v, y: -L.dy * v }; }   // offset = d·(1 − x(t)) → speed = −d·x'(t)
  function stop(n) { const L = live.get(n); if (L && L.a) { if (L.a.playState === 'running') st.interrupted++; try { L.a.cancel(); } catch (_) {} } live.delete(n); }
  // a new move starts on this frame's clock, not the next frame's: the move it replaces was drawn at this time too, so no
  // frame holds still between them
  function run(n, kf, o, rec) { const a = n.animate(kf, { duration: ms(o), easing: easing(o), delay: o.delay || 0, fill: o.fill || (o.delay ? 'backwards' : 'none') }); st.moves++;
    const tl = root.document && root.document.timeline; if (tl && tl.currentTime != null) try { a.startTime = tl.currentTime; } catch (_) {}
    live.set(n, { a, T: ms(o) / 1000, delay: o.delay || 0, o, ...rec }); a.addEventListener('finish', () => { const L = live.get(n); if (L && L.a === a && !o.fill) live.delete(n); }); return a; }
  function move(n, dx, dy, o) { o = { ...(o || {}) }; if (!n || !n.animate) return null; const v = o.v || speed(n); stop(n); const dist = Math.hypot(dx, dy);
    if (reduced()) { if (o.op == null) return null; return run(n, [{ opacity: o.op }, { opacity: 1 }], { spring: 'snap' }, { d: false }); }   // reduced: no movement, a crossfade at most
    if (dist < 0.5 && !o.s && o.op == null) return null;
    o.v0 = dist > 0.5 ? -(v.x * dx + v.y * dy) / (dist * dist) : 0;   // its speed toward the place, in distances per second
    const f = { transform: 'translate(' + dx + 'px,' + dy + 'px)' + (o.s ? ' scale(' + o.s[0] + ',' + o.s[1] + ')' : '') }, t = { transform: 'none' };
    if (o.op != null) { f.opacity = o.op; t.opacity = 1; }
    return run(n, [f, t], o, { dx, dy, d: true }); }
  function enter(n, o) { o = o || {}; if (!n || !n.animate) return null; stop(n); return reduced() ? run(n, [{ opacity: 0 }, { opacity: 1 }], { spring: 'snap', delay: o.delay }, {}) : run(n, [{ opacity: 0, transform: 'scale(0.96)' }, { opacity: 1, transform: 'none' }], { spring: o.spring || 'settle', delay: o.delay }, {}); }
  function exit(n, o) { o = o || {}; if (!n || !n.animate) return null; stop(n); const a = reduced() ? run(n, [{ opacity: 1 }, { opacity: 0 }], { spring: 'snap', fill: 'forwards' }, {}) : run(n, [{ opacity: 1, transform: o.from || 'none' }, { opacity: 0, transform: (o.to ? o.to + ' ' : '') + 'scale(0.96)' }], { spring: o.spring || 'settle', delay: o.delay, fill: 'forwards' }, {});
    if (o.done) { a.onfinish = a.oncancel = o.done; } return a; }
  function lift(n, on) { if (!n || !n.animate || reduced()) return null; const L = live.get(n), cur = !!(L && L.lift);
    if (!!on === cur) return null; stop(n); const up = { transform: 'scale(1.02)', boxShadow: '0 6px 18px rgba(0,0,0,0.5)' }, dn = { transform: 'none', boxShadow: '0 0 0 rgba(0,0,0,0)' };
    return run(n, on ? [dn, up] : [up, dn], { spring: 'snap', fill: on ? 'forwards' : undefined }, { lift: !!on }); }
  const stagger = (i, n) => Math.round(i * Math.min(25, 250 / Math.max(1, n - 1)));
  function rubber(over, limit, c) { c = c || 0.55; const s = over < 0 ? -1 : 1, a = Math.abs(over); return s * limit * (1 - 1 / (a * c / limit + 1)); }
  function settle(pos, v, a, b) { v = v || 0; if (Math.abs(v) > 400) return v > 0 ? b : a; const proj = pos + v * 0.2; return Math.abs(proj - a) <= Math.abs(proj - b) ? a : b; }
  function glide(o) {
    const k = o.k || 4, lo = o.min == null ? -Infinity : o.min, hi = o.max == null ? Infinity : o.max, w = SPRINGS.arrive.omega, raf = root.requestAnimationFrame;
    let x = o.from, v = o.v || 0, last = 0, id = 0, back = null; const H = { stop() { if (id) root.cancelAnimationFrame(id); id = 0; }, pos: () => x, speed: () => v };
    const rest = () => { id = 0; o.set(x); if (o.done) o.done(x); return H; };
    if (reduced() || !raf) { x = Math.max(lo, Math.min(hi, x + v / k)); v = 0; return rest(); }
    // past an end: y = (y0 + (v0 + ω·y0)·t)·e^(−ωt), the offset from the end on the critically damped spring
    const over = () => { if (x < lo || x > hi) back = { to: x < lo ? lo : hi, y0: x - (x < lo ? lo : hi), v0: v, t: 0 }; };
    over();
    const step = t => { const dt = last ? Math.min(0.05, (t - last) / 1000) : 1 / 60; last = t;
      if (!back) { const e = Math.exp(-k * dt); x += v * (1 - e) / k; v *= e; over(); if (!back && Math.abs(v) < 8) return rest(); }
      if (back) { const b = back; b.t += dt; const B = b.v0 + w * b.y0, e = Math.exp(-w * b.t), y = (b.y0 + B * b.t) * e; v = (B - w * (b.y0 + B * b.t)) * e; x = b.to + y;
        if (Math.abs(y) < 0.3 && Math.abs(v) < 10) { x = b.to; v = 0; return rest(); } }
      o.set(x); id = raf(step); };
    id = raf(step); return H; }
  function tracker() { const S = []; return { add(x, t) { t = t == null ? Date.now() : t; S.push([x, t]); while (S.length > 2 && t - S[0][1] > 100) S.shift(); },
    v(now) { if (S.length < 2) return 0; const a = S[0], b = S[S.length - 1]; if (now != null && now - b[1] > 60) return 0; const dt = (b[1] - a[1]) / 1000; return dt > 0 ? (b[0] - a[0]) / dt : 0; } }; }
  // A pinch in past the smallest, in both Sorts: the grid shrinks and dims, and where it leads is named over it. q 0 … 1 (1: let go now and
  // you are there); null takes it away. The name is there only while the fingers are.
  let tw = null;
  function toward(host, inner, q, word) { const d = root.document; if (q == null || !(q > 0.02)) { if (tw) { const n = tw.n; if (tw.inner) tw.inner.style.opacity = ''; tw = null; if (n.animate && !reduced()) { const a = n.animate([{ opacity: +n.style.opacity }, { opacity: 0 }], { duration: 120 }); a.onfinish = a.oncancel = () => n.remove(); n.style.opacity = '0'; } else n.remove(); } return; }
    if (!tw) { const n = d.createElement('div'); n.setAttribute('data-lumina', 'toward'); n.setAttribute('role', 'status'); n.textContent = word; n.style.cssText = "position:fixed;z-index:60;pointer-events:none;transform:translate(-50%,-50%);font-family:'Iowan Old Style','Palatino',Georgia,serif;font-size:44px;letter-spacing:-0.01em;opacity:0"; d.body.appendChild(n); tw = { n }; }
    const r = host.getBoundingClientRect(), on = q >= 1; tw.inner = inner; tw.n.style.left = r.left + r.width / 2 + 'px'; tw.n.style.top = r.top + r.height / 2 + 'px'; tw.n.style.opacity = String(Math.min(1, 0.15 + q * 0.85)); tw.n.style.color = on ? '#FFD27A' : '#EFECE6'; tw.n.dataset.on = on ? '1' : '0'; inner.style.opacity = String(1 - 0.8 * Math.min(1, q)); }
  // the springs as CSS variables, for the page's own transitions: transition: transform var(--m-settle)
  function vars() { const d = root.document && root.document.documentElement; if (!d) return; for (const k in SPRINGS) { d.style.setProperty('--m-' + k, reduced() ? '1ms linear' : SPRINGS[k].ms + 'ms ' + easing({ spring: k })); d.style.setProperty('--m-' + k + '-e', reduced() ? 'linear' : easing({ spring: k })); } }
  vars(); if (mq && mq.addEventListener) mq.addEventListener('change', vars);
  root.LuminaMotion = { SPRINGS, at, ms, easing, css, move, enter, exit, lift, stagger, speed, stop, rubber, settle, glide, tracker, toward, reduced, stats: () => ({ ...st, reduced: reduced() }) };
})(typeof window !== 'undefined' ? window : globalThis);
