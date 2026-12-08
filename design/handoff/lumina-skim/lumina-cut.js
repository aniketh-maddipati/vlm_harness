// The film as one statement: the page's twin of Lumina/Sets/Video/CutStatement.swift (same text, same errors, same
// timeline). Shots (a clip with in and out, or a photo held N frames), audio lanes (a song pinned to bars, a shot's
// sound pinned to its shot), layers over a run of shots, branches standing in for a run when on. Times are whole
// millionths of a second (integers), fps a ratio. lumina-cut.test.mjs holds this and the Swift to the same cases.
// window.LuminaCut in the page, module.exports in node. No I/O, no globals besides that one.
(function (root) {
  'use strict';
  const VERSION = 1, MAX_ITEMS = 5000, MAX_LINE = 4096, MAX_BYTES = 1 << 20, LONGEST = 4 * 3600 * 1000000;
  const FILM = { num: 24000, den: 1001 };
  // Speed (2026-12-08): a clip's shot played slower or faster, in millionths (400000 is 40 %); 1 is not written.
  // On the film it lasts its length in the clip over its speed, to the nearest millionth of a second (halves up).
  const SLOWEST = 100000, FASTEST = 10000000;
  const played = s => s.speed == null ? s.out - s.in : Number((BigInt(s.out - s.in) * 2000000n + BigInt(s.speed)) / (2n * BigInt(s.speed)));

  const micros = s => Math.sign(s) * Math.round(Math.abs(s) * 1e6) || 0;
  const seconds = us => us / 1e6;
  function fixed(v) {
    const neg = v < 0, a = Math.abs(v), whole = Math.floor(a / 1e6), frac = a % 1e6;
    let s = (neg ? '-' : '') + String(whole);
    if (frac > 0) s += '.' + String(frac).padStart(6, '0').replace(/0+$/, '');
    return s;
  }
  function parseFixed(s) {
    const m = /^(-?)([0-9]{1,9})(?:\.([0-9]{1,6}))?$/.exec(s);
    if (!m) return null;
    const v = Number(m[2]) * 1e6 + (m[3] ? Number(m[3].padEnd(6, '0')) : 0);
    return m[1] ? -v : v;
  }
  const digits = s => /^[0-9]{1,15}$/.test(s) ? Number(s) : null;
  const isID = s => /^[A-Za-z0-9_-]{1,32}$/.test(s);
  const fail = (line, why) => ({ ok: false, line, why, error: 'line ' + line + ': ' + why });

  function frames(cut, us) {
    const a = BigInt(us) * BigInt(cut.fps.num) * 2n, b = BigInt(cut.fps.den) * 1000000n;
    return Number((a + b) / (2n * b));
  }
  function microsAtFrame(cut, f) {
    return Number((BigInt(f) * BigInt(cut.fps.den) * 2000000n + BigInt(cut.fps.num)) / (2n * BigInt(cut.fps.num)));
  }

  function quote(v) {
    let bare = v.length > 0;
    for (const ch of v) { const c = ch.codePointAt(0); if (c <= 0x20 || ch === '"' || ch === '\\' || c === 0x7f) { bare = false; break; } }
    if (bare) return v;
    let s = '"';
    for (const ch of v) {
      const c = ch.codePointAt(0);
      if (ch === '"') s += '\\"'; else if (ch === '\\') s += '\\\\'; else if (ch === '\n') s += '\\n';
      else if (ch === '\r') s += '\\r'; else if (ch === '\t') s += '\\t';
      else if (c < 0x20 || c === 0x7f) s += '\\u' + c.toString(16).padStart(4, '0');
      else s += ch;
    }
    return s + '"';
  }

  function tokens(line) {
    const u = Array.from(line), out = []; let i = 0;
    const skip = () => { while (i < u.length && u[i] === ' ') i++; };
    skip();
    while (i < u.length) {
      let key = '';
      while (i < u.length && u[i] !== ' ' && u[i] !== ':') key += u[i++];
      if (!key || key.includes('"')) return null;
      if (i < u.length && u[i] === ':') {
        i++;
        let v = '';
        if (i < u.length && u[i] === '"') {
          let raw = '"', closed = false; i++;
          while (i < u.length) {
            const c = u[i++]; raw += c;
            if (c === '\\') { if (i >= u.length) return null; raw += u[i++]; continue; }
            if (c === '"') { closed = true; break; }
          }
          if (!closed || !(i === u.length || u[i] === ' ')) return null;
          try { v = JSON.parse(raw); } catch (e) { return null; }
          if (typeof v !== 'string') return null;
        } else {
          while (i < u.length && u[i] !== ' ') v += u[i++];
          if (!v || v.includes('"')) return null;
        }
        out.push({ key, value: v });
      } else out.push({ key, value: null });
      skip();
    }
    return out;
  }

  function empty() { return { fps: { ...FILM }, shots: [], audio: [], layers: [], branches: [] }; }

  function print(c) {
    const L = ['cut v:' + VERSION + ' fps:' + c.fps.num + '/' + c.fps.den];
    for (const s of c.shots) {
      const t = ['shot', 'id:' + s.id];
      if (s.clip != null) t.push('clip:' + quote(s.clip), 'in:' + fixed(s.in), 'out:' + fixed(s.out));
      else t.push('photo:' + quote(s.photo), 'hold:' + s.hold);
      if (s.look != null) t.push('look:' + quote(s.look));
      if (s.branch != null) t.push('branch:' + s.branch);
      if (s.steady != null) t.push('steady:' + s.steady);
      if (s.speed != null) t.push('speed:' + fixed(s.speed));
      L.push(t.join(' '));
    }
    for (const a of c.audio) {
      const t = ['audio', 'id:' + a.id];
      if (a.song != null) {
        t.push('song:' + quote(a.song));
        if (a.in) t.push('in:' + fixed(a.in));
        t.push('at:' + fixed(a.at));
        if (a.bpm != null) t.push('bpm:' + fixed(a.bpm));
        if (a.beat != null) t.push('beat:' + fixed(a.beat));
      } else {
        t.push('shot:' + a.shot);
        if (a.lead) t.push('lead:' + fixed(a.lead));
        if (a.tail) t.push('tail:' + fixed(a.tail));
      }
      if (a.gain) t.push('gain:' + fixed(a.gain));
      if (a.mute) t.push('mute');
      L.push(t.join(' '));
    }
    for (const l of c.layers) L.push('layer id:' + l.id + ' ref:' + quote(l.ref) + ' from:' + l.from + ' to:' + l.to);
    for (const b of c.branches) L.push('branch id:' + b.id + ' over:' + b.from + '..' + b.to + (b.on ? ' on' : ''));
    return L.join('\n') + '\n';
  }

  function parse(text) {
    if (new TextEncoder().encode(text).length > MAX_BYTES) return fail(0, 'too long');
    const c = empty(), ids = {}; let seenHead = false;
    const lines = text.split('\n');
    for (let n0 = 0; n0 < lines.length; n0++) {
      const n = n0 + 1;
      let line = lines[n0]; if (line.endsWith('\r')) line = line.slice(0, -1);
      if (/^[ \t]*$/.test(line) || line.startsWith('#')) continue;
      if (new TextEncoder().encode(line).length > MAX_LINE) return fail(n, 'line too long');
      const tk = tokens(line);
      if (!tk || !tk.length || tk[0].value !== null) return fail(n, 'not understood');
      const head = tk.shift(), kv = new Map(), flags = new Set();
      for (const t of tk) {
        if (t.value !== null) { if (kv.has(t.key)) return fail(n, t.key + ' twice'); kv.set(t.key, t.value); }
        else { if (flags.has(t.key)) return fail(n, t.key + ' twice'); flags.add(t.key); }
      }
      const take = k => { if (!kv.has(k)) return null; const v = kv.get(k); kv.delete(k); return v; };
      const num = k => { const s = take(k); if (s === null) return { ok: true, v: null }; const v = parseFixed(s); return v === null ? { ok: false, v: null } : { ok: true, v }; };
      const flag = k => flags.delete(k);
      const leftover = () => {
        const ks = [...kv.keys()].sort(); if (ks.length) return 'unknown key ' + ks[0];
        const fs = [...flags].sort(); if (fs.length) return 'unknown flag ' + fs[0];
        return null;
      };
      const newID = kind => {
        const id = take('id'); if (id === null) return [null, 'no id'];
        if (!isID(id)) return [null, 'bad id'];
        const set = ids[kind] || (ids[kind] = new Set());
        if (set.has(id)) return [null, kind + ' ' + id + ' twice'];
        set.add(id); return [id, null];
      };
      if (!seenHead) {
        if (head.key !== 'cut') return fail(n, 'not a cut statement');
        const v = take('v'), vi = v === null ? null : digits(v);
        if (vi === null || vi < 1) return fail(n, 'no version');
        if (vi > VERSION) return fail(n, 'made by a newer Lumina (v' + vi + ')');
        const f = take('fps');
        if (f !== null) {
          const p = f.split('/'), a = p.length === 2 ? digits(p[0]) : null, b = p.length === 2 ? digits(p[1]) : null;
          if (a === null || b === null || a < 1 || a > 480000 || b < 1 || b > 480000 || a / b < 1 || a / b > 240) return fail(n, 'bad fps');
          c.fps = { num: a, den: b };
        }
        const w = leftover(); if (w) return fail(n, w);
        seenHead = true; continue;
      }
      if (head.key === 'shot') {
        const [id, e] = newID('shot'); if (!id) return fail(n, e);
        const s = { id };
        const clip = take('clip');
        if (clip !== null) {
          if (kv.has('photo')) return fail(n, 'clip and photo');
          const a = num('in'), b = num('out');
          if (!a.ok || !b.ok || a.v === null || b.v === null) return fail(n, 'clip needs in and out');
          if (a.v < 0 || b.v <= a.v || b.v > LONGEST) return fail(n, 'bad in or out');
          Object.assign(s, { clip, in: a.v, out: b.v });
        } else {
          const photo = take('photo');
          if (photo === null) return fail(n, 'shot needs clip or photo');
          const h = take('hold'), f = h === null ? null : digits(h);
          if (f === null || f < 1 || f > 1000000) return fail(n, 'photo needs hold');
          Object.assign(s, { photo, hold: f });
        }
        if (!(s.clip ?? s.photo)) return fail(n, 'empty path');
        const look = take('look'), br = take('branch');
        if (br !== null && !isID(br)) return fail(n, 'bad branch');
        const steady = take('steady');
        if (steady !== null && steady !== 'calm' && steady !== 'locked') return fail(n, 'bad steady');
        if (steady !== null && s.clip == null) return fail(n, 'steady on a photo');
        const sp = num('speed');
        if (!sp.ok || (sp.v !== null && (sp.v < SLOWEST || sp.v > FASTEST))) return fail(n, 'bad speed');
        if (sp.v !== null && s.clip == null) return fail(n, 'speed on a photo');
        const w = leftover(); if (w) return fail(n, w);
        if (look !== null) s.look = look;
        if (br !== null) s.branch = br;
        if (steady !== null) s.steady = steady;
        if (sp.v !== null && sp.v !== 1000000) s.speed = sp.v;
        c.shots.push(s);
      } else if (head.key === 'audio') {
        const [id, e] = newID('audio'); if (!id) return fail(n, e);
        const a = { id };
        const song = take('song');
        if (song !== null) {
          if (kv.has('shot')) return fail(n, 'song and shot');
          const i = num('in'), at = num('at'), bpm = num('bpm'), beat = num('beat');
          if (!i.ok || !at.ok || !bpm.ok || !beat.ok || at.v === null) return fail(n, 'song needs at');
          if ((i.v ?? 0) < 0 || at.v < 0 || (bpm.v ?? 1) <= 0 || (beat.v ?? 0) < 0 || !song) return fail(n, 'bad song');
          Object.assign(a, { song, in: i.v ?? 0, at: at.v, bpm: bpm.v, beat: beat.v });
        } else {
          const s = take('shot');
          if (s === null) return fail(n, 'audio needs song or shot');
          const l = num('lead'), t = num('tail');
          if (!isID(s) || !l.ok || !t.ok) return fail(n, 'bad shot pin');
          Object.assign(a, { shot: s, lead: l.v ?? 0, tail: t.v ?? 0 });
        }
        const g = num('gain'); if (!g.ok) return fail(n, 'bad gain');
        a.gain = g.v ?? 0; a.mute = flag('mute');
        const w = leftover(); if (w) return fail(n, w);
        c.audio.push(a);
      } else if (head.key === 'layer') {
        const [id, e] = newID('layer'); if (!id) return fail(n, e);
        const r = take('ref'), f = take('from'), t = take('to');
        if (r === null || f === null || t === null || !isID(f) || !isID(t)) return fail(n, 'layer needs ref, from and to');
        const w = leftover(); if (w) return fail(n, w);
        c.layers.push({ id, ref: r, from: f, to: t });
      } else if (head.key === 'branch') {
        const [id, e] = newID('branch'); if (!id) return fail(n, e);
        const o = take('over'), k = o === null ? -1 : o.indexOf('..');
        const f = k < 0 ? '' : o.slice(0, k), t = k < 0 ? '' : o.slice(k + 2);
        if (k < 0 || !isID(f) || !isID(t)) return fail(n, 'branch needs over:a..b');
        const on = flag('on');
        const w = leftover(); if (w) return fail(n, w);
        c.branches.push({ id, from: f, to: t, on });
      } else return fail(n, 'unknown item ' + head.key);
    }
    if (!seenHead) return fail(0, 'empty');
    const p = problem(c); if (p) return fail(0, p);
    return { ok: true, cut: c };
  }

  function active(c) {
    const out = [], main = c.shots.filter(s => s.branch == null);
    let i = 0;
    while (i < main.length) {
      const b = c.branches.find(b => b.on && b.from === main[i].id);
      const j = b ? main.findIndex((s, k) => k >= i && s.id === b.to) : -1;
      if (b && j >= 0) { for (const s of c.shots) if (s.branch === b.id) out.push(s); i = j + 1; }
      else out.push(main[i++]);
    }
    return out;
  }

  function timeline(c) {
    let at = 0;
    return active(c).map(s => {
      const n = s.clip != null ? Math.max(1, frames(c, played(s))) : s.hold;
      const p = { shot: s, start: at, frames: n }; at += n; return p;
    });
  }
  const length = c => { const t = timeline(c), l = t[t.length - 1]; return l ? l.start + l.frames : 0; };

  function problem(c) {
    for (const [n, k] of [[c.shots.length, 'shots'], [c.audio.length, 'audio lanes'], [c.layers.length, 'layers'], [c.branches.length, 'branches']])
      if (n > MAX_ITEMS) return 'too many ' + k;
    const shotIDs = new Set(c.shots.map(s => s.id)), branchIDs = new Set(c.branches.map(b => b.id));
    const main = c.shots.filter(s => s.branch == null).map(s => s.id);
    for (const s of c.shots) if (s.branch != null && !branchIDs.has(s.branch)) return 'shot ' + s.id + ' in unknown branch ' + s.branch;
    for (const a of c.audio) if (a.shot != null && !shotIDs.has(a.shot)) return 'audio ' + a.id + ' on unknown shot ' + a.shot;
    for (const l of c.layers) if (!shotIDs.has(l.from) || !shotIDs.has(l.to)) return 'layer ' + l.id + ' on unknown shot';
    const taken = new Set();
    for (const b of c.branches) {
      const i = main.indexOf(b.from), j = main.indexOf(b.to);
      if (i < 0 || j < 0 || i > j) return 'branch ' + b.id + ' over unknown run';
      if (!c.shots.some(s => s.branch === b.id)) return 'branch ' + b.id + ' has no shots';
      if (b.on) for (let k = i; k <= j; k++) { if (taken.has(k)) return 'branch ' + b.id + ' overlaps another'; taken.add(k); }
    }
    if (length(c) > frames(c, LONGEST)) return 'longer than four hours';
    return null;
  }

  const api = { VERSION, FILM, SLOWEST, FASTEST, played, micros, seconds, fixed, parseFixed, quote, parse, print, active, timeline, length, problem, frames, microsAtFrame, empty };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.LuminaCut = api;
})(typeof window !== 'undefined' ? window : globalThis);
