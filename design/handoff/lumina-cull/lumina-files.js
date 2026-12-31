// lumina-files.js: what is inside one of Import's sources, file by file, and the tray of what was grabbed (owner 2026-12-30:
// "i just want to be able to grab out of the file and see the import ... showing what i've selected").
// A click on a square opens it in place: its folders as a tree that unfolds where it stands, its files as pictures. A click grabs a
// file, a drag grabs all it crosses and goes on as the page scrolls, ⇧ takes the run between, and the same on a grabbed one lets go.
// What is grabbed stands in the tray along the bottom, from any source, until it is opened in Sort or Video. Nothing is copied here.
// Camera folders are read by their layout (DCIM/100MSDCF, PRIVATE/M4ROOT/CLIP …): the wrappers go, what is left has a name.
// lumina-import.js mounts it and hands over its keys; `describe` and `tree` are plain functions (lumina-files.test.mjs).
(function (root) {
  'use strict';
  if (root.LuminaFiles) return;

  // ---------- the layouts cameras write (DCF: three digits and five letters; the video trees of Sony, Panasonic, Canon)
  const WRAP = /^(DCIM|PRIVATE|M4ROOT|XDROOT|AVCHD|BDMV|STREAM|CONTENTS|MP_ROOT|SONY)$/i;
  const MAKER = [[/^MSDCF$/, 'Sony'], [/^(CANON|EOS|.*EOS)/, 'Canon'], [/^(NIKON|N[CDZ])/, 'Nikon'], [/FUJI$/, 'Fujifilm'], [/PANA$/, 'Panasonic'], [/^(OLYMP|OMSYS)$/, 'Olympus'],
    [/^LEICA$/, 'Leica'], [/^RICOH$/, 'Ricoh'], [/^PENTX$/, 'Pentax'], [/^SIGMA$/, 'Sigma'], [/^HASBL$/, 'Hasselblad'], [/^GOPRO$/, 'GoPro'], [/^APPLE$/, 'iPhone'], [/^(MEDIA|DJI.*)$/, 'DJI']];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // One folder's name → {wrap} (say nothing), {maker, tag} (a camera's), {proxy} or {} (a person's own name for it)
  function folder(name, before) {
    const up = name.toUpperCase(), inside = re => before.some(b => re.test(b));
    if (WRAP.test(name)) return { wrap: 1 };
    if (up === 'CLIP') return inside(/^(M4ROOT|XDROOT)$/i) ? { maker: 'Sony' } : { maker: 'Camera' };
    if (up === 'SUB' && inside(/^(M4ROOT|XDROOT)$/i)) return { maker: 'Sony', proxy: 1 };
    let m = /^(20\d\d)(0[1-9]|1[0-2])_[_A-Z]$/i.exec(name); if (m) return { maker: 'iPhone', tag: MON[m[2] - 1] + ' ' + m[1] };
    m = /^DJI_(\d{3})/i.exec(name); if (m) return { maker: 'DJI', tag: m[1] };
    m = /^(\d{3})([A-Z0-9_]{5})$/i.exec(name); if (!m || +m[1] < 100) return {};
    const known = MAKER.find(k => k[0].test(m[2].toUpperCase().replace(/^_/, ''))); if (known) return { maker: known[1], tag: m[1] };
    return inside(/^DCIM$/i) ? { maker: 'Camera', tag: m[1] } : {};
  }
  // A file's path inside its source → the folders worth saying, each with the path it stands for
  function describe(rel) {
    if (/^air:/.test(rel)) return [{ key: 'air:', name: 'From iPhone' }];
    const s = rel.split('/').slice(0, -1), out = [];
    s.forEach((name, i) => { const f = folder(name, s.slice(0, i)); if (!f.wrap) out.push({ key: s.slice(0, i + 1).join('/'), name, ...f }); });
    return out;
  }
  const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare, base = r => r.replace(/^air:/, '').split('/').pop();
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  // "2026-12-30" → "Wed, Dec 30", with the year when it is not this one
  function when(s, now) { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s); return !m ? s : DAYS[new Date(+m[1], m[2] - 1, +m[3]).getDay()] + ', ' + MON[m[2] - 1] + ' ' + +m[3] + (+m[1] === (now || new Date()).getFullYear() ? '' : ', ' + m[1]); }
  // `far`: a phone or a library, by day, the last day and the last shot first, as it gives them; `have`: what is on this Mac already.
  function tree(photos, clips, far, have) {
    const has = new Set(have || []), top = { key: '', kids: new Map(), files: [], n: 0, v: 0 };
    const add = (rel, vid) => { let at = top; const f = { rel, vid, have: has.has(rel) ? 1 : 0 }, way = [top]; for (const d of describe(rel)) { let k = at.kids.get(d.key); if (!k) { k = { ...d, kids: new Map(), files: [], n: 0, v: 0 }; at.kids.set(d.key, k); } at = k; way.push(k); if (d.proxy) f.proxy = 1; } at.files.push(f); way.forEach(k => { if (vid) k.v++; else k.n++; }); };
    photos.forEach(r => add(r, 0)); clips.forEach(r => add(r, 1));
    const done = k => { k.files.sort((a, b) => byName(base(a.rel), base(b.rel))); let L = [...k.kids.values()].map(done);
      // a folder that holds one folder and nothing else is one line: "Trips / Kyoto"
      L = L.map(c => { while (!c.files.length && c.kids.length === 1 && !c.maker && !c.kids[0].maker) { const g = c.kids[0]; c = { ...g, name: c.name + ' / ' + g.name }; } return c; });
      k.kids = L.sort((a, b) => (a.proxy || 0) - (b.proxy || 0) || byName(a.name, b.name)); return k; };
    if (far) { const L = [...top.kids.values()].sort((a, b) => (/^\d/.test(b.name) - /^\d/.test(a.name)) || (a.name < b.name ? 1 : -1)); L.forEach(k => { k.name = when(k.name); k.kids = []; }); return { ...top, kids: L, far: 1 }; }
    return done(top);
  }
  const label = k => k.proxy ? k.maker + ' proxies' : !k.maker ? k.name : k.n && k.v ? k.maker : k.maker + (k.v ? ' clips' : ' photos');
  const every = k => k.files.concat(...k.kids.map(every));
  // everything of a folder that a "take all" means: a proxy is a small copy of a clip that is there already
  const real = k => k.proxy ? every(k) : every(k).filter(f => !f.proxy && !f.have);
  // The rows a width shows: folders, and the files of the open ones in even rows. Pure, so what a drag crosses is known off the screen too.
  const FH = 60, GAP = 6, CAP = 22, IND = 26;
  function rows(top, open, W, size) {
    const R = [], flat = []; let y = 0;
    const grid = (files, d) => { if (!files.length) return; const x0 = d * IND, w0 = W - x0, n = Math.max(1, Math.round((w0 + GAP) / (size * 1.5 + GAP))), w = (w0 + GAP) / n - GAP, h = w / 1.5, cap = w >= 150 ? CAP : 0;
      for (let i = 0; i < files.length; i += n) { const F = files.slice(i, i + n).map((f, j) => { const c = { f, i: flat.length, x: x0 + j * (w + GAP), y, w, h }; flat.push(c); return c; }); R.push({ t: 'g', y, h: h + cap + GAP, F, cap }); y += h + cap + GAP; } y += 10; };
    const walk = (k, d) => { grid(k.files, d); for (const c of k.kids) { R.push({ t: 'f', y, h: FH, k: c, d }); y += FH; if (open(c)) walk(c, d + 1); } };
    walk(top, 0); return { R, flat, H: y };
  }
  root.LuminaFiles = { describe, tree, label, rows, every, real, when };
  if (typeof document === 'undefined') { if (typeof module !== 'undefined') module.exports = root.LuminaFiles; return; }

  // ---------- the page's half
  const cl = (x, a, b) => Math.min(b, Math.max(a, x)), num = n => Math.round(n).toLocaleString('en-US'), many = (n, w) => num(n) + ' ' + w + (n === 1 ? '' : 's');
  const LOW = 56, TOPS = 380, KEY = 'lumina-import-tray', SIZE = 'lumina-files-size', SEP = '\n', TRAY = 84, BAR = 46;
  const CSS = `
[data-lumina="import"].li-files .li-part,[data-lumina="import"].li-files .li-box,[data-lumina="import"].li-files .li-p,[data-lumina="import"].li-files .li-lines,[data-lumina="import"].li-files .li-size,[data-lumina="import"].li-files .li-hello{display:none!important}
.li-r.inside{background:#2E2A22;box-shadow:inset 0 0 0 1.5px var(--ph)}
.lf{position:absolute;z-index:6;display:flex;flex-direction:column;overflow:hidden}
.lf-h{flex:none;height:${BAR}px;display:flex;align-items:baseline;gap:16px;white-space:nowrap}.lf-h b{font:400 28px/1.3 'Iowan Old Style','Palatino',Georgia,serif;overflow:hidden;text-overflow:ellipsis}.lf-h span{color:#A8A297;font-size:14px}.lf-h span i{font-style:normal;color:var(--vi)}
.lf button,.lf-tray button{all:unset;cursor:pointer;white-space:nowrap}.lf button:focus-visible,.lf-tray button:focus-visible{outline:2px solid var(--ph);outline-offset:3px;border-radius:6px}
.lf .lf-all{color:#8B867E;font-size:13.5px;opacity:0;transition:opacity var(--m-snap),color var(--m-snap)}.lf .lf-h:hover .lf-all,.lf .lf-f:hover .lf-all,.lf .lf-all:focus-visible{opacity:1}.lf .lf-all:hover{color:var(--ph)}
.lf-s{flex:1;min-height:0;position:relative;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#4A4741 transparent}.lf-c{position:relative}
.lf-f{position:absolute;left:0;right:0;top:0;height:${FH - 8}px;box-sizing:border-box;display:flex;align-items:center;gap:12px;padding-right:12px;border-radius:12px;cursor:pointer;white-space:nowrap;transition:background var(--m-snap)}.lf-f:hover{background:#232220}.lf-f.at{box-shadow:inset 0 0 0 1.5px rgba(255,210,122,.7)}
.lf-f svg{flex:none;width:11px;height:11px;fill:none;stroke:#8B867E;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;transition:transform var(--m-settle)}.lf-f.open svg{transform:rotate(90deg)}
.lf-f .n{font-size:16px;overflow:hidden;text-overflow:ellipsis}.lf-f .t{color:#6F6A62;font-size:13px}.lf-f .c{color:#A8A297;font-size:13.5px}.lf-f .c i{font-style:normal;color:var(--vi);margin-left:10px}.lf-f .got{color:var(--ph);font-size:13.5px}
.lf-f .s{margin-left:auto;display:flex;gap:3px;height:38px;overflow:hidden;border-radius:6px;opacity:1;transition:opacity var(--m-settle)}.lf-f.open .s{opacity:0}.lf-f .s u{display:block;width:57px;height:38px;background:#262421 50% 40%/cover}
.lf-t{position:absolute;left:0;top:0;cursor:pointer}.lf-t u{position:absolute;inset:0;border-radius:4px;background:#262421 50% 40%/cover;transition:filter var(--m-snap)}.lf-t.mv,.lf-f.mv{transition:transform var(--m-settle)}.lf-t em{position:absolute;left:1px;right:1px;top:100%;height:${CAP}px;line-height:${CAP}px;font-style:normal;font-size:12px;color:#8B867E;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lf-t.have u{opacity:.34}.lf-t.have em{opacity:.6}.lf-t:hover u{filter:brightness(1.12)}.lf-t.on u{box-shadow:0 0 0 3px var(--ph)}.lf-t.on em{color:var(--ph)}.lf-t.at::after{content:"";position:absolute;inset:0;border-radius:4px;box-shadow:inset 0 0 0 2px #FFF6E4;pointer-events:none}.lf-t .v{position:absolute;left:7px;bottom:7px;width:17px;height:14px;fill:none;stroke:#fff;stroke-width:1.3;filter:drop-shadow(0 1px 2px rgba(0,0,0,.7))}.lf-t .v path{fill:#fff;stroke:none}
.lf-m{position:absolute;z-index:3;pointer-events:none;border:1px solid rgba(255,210,122,.8);background:rgba(255,210,122,.09);border-radius:3px}
.lf-big{position:absolute;inset:0;z-index:50;background:rgba(18,17,16,.96);display:grid;place-items:center;cursor:pointer;animation:lf-in var(--m-snap)}.lf-big u{position:absolute;inset:24px 40px 64px;background:50% 50%/contain no-repeat}.lf-big span{position:absolute;bottom:20px;left:0;right:0;text-align:center;font-size:14px;color:#A8A297}.lf-big.on span b{color:var(--ph);font-weight:500}.lf-big span b{font-weight:500;color:#EFECE6}@keyframes lf-in{from{opacity:0}}
.lf-tray{position:absolute;z-index:20;left:0;right:0;bottom:0;height:${TRAY}px;box-sizing:border-box;padding:0 var(--pad);display:flex;align-items:center;gap:22px;background:#211F1C;border-top:1px solid rgba(255,210,122,.35);transform:translateY(130%);visibility:hidden;transition:transform var(--m-settle),visibility 0s .3s}.lf-tray.on{transform:none;visibility:visible;transition:transform var(--m-settle)}
.lf-th{flex:1;min-width:0;display:flex;gap:4px;overflow-x:auto;scrollbar-width:none}.lf-th::-webkit-scrollbar{display:none}.lf-th u{flex:none;width:84px;height:56px;border-radius:4px;background:#2E2C29 50% 40%/cover;cursor:pointer;transition:filter var(--m-snap),opacity var(--m-snap);animation:lf-in var(--m-settle)}.lf-th u.v{box-shadow:inset 0 -3px 0 var(--vi)}.lf-th u.out{opacity:.35}.lf-th u:hover{filter:brightness(.45)}
.lf-tray button{height:44px;padding:0 20px;border-radius:12px;background:var(--ph);color:#2A2723;font-size:15px;font-weight:600}.lf-tray button.v{background:var(--vi);color:#14202B}.lf-tray button.ask{background:transparent;color:var(--ph);box-shadow:inset 0 0 0 2px var(--ph)}.lf-tray button.v.ask{color:var(--vi);box-shadow:inset 0 0 0 2px var(--vi)}.lf-tray button:hover{filter:brightness(1.08)}.lf-tray .none,.lf.none,.lf-m.none{display:none!important}`;
  const PLAY = '<svg class="v" viewBox="0 0 17 14" aria-hidden="true"><rect x="1" y="1" width="15" height="12" rx="2"/><path d="M7 4.2v5.6L11.4 7z"/></svg>', CHEV = '<svg viewBox="0 0 11 11" aria-hidden="true"><path d="M3.500 1.500l4 4-4 4"/></svg>';
  const SHELL = '<div class="lf none" data-lumina="files"><div class="lf-h"><b></b><span></span><button class="lf-all" data-f="all" tabindex="-1"></button></div><div class="lf-s"><div class="lf-c"></div><div class="lf-m none"></div></div></div><div class="lf-tray" data-lumina="import-tray" role="group" aria-label="Grabbed"><div class="lf-th"></div><button class="p" data-f="photos"></button><button class="v" data-f="video"></button></div>';

  let el = null, h = null, id = null, T = null, L = { R: [], flat: [], H: 0 }, size = 120, W = 0, cur = -1, from = -1, drag = null, big = null, gen = 0, why = '', asked = 0, at = null, fresh = 0;
  let got = new Map(), opened = new Map(), ROW = new Map(), LIST = new Map();
  try { size = cl(+localStorage.getItem(SIZE) || 120, LOW, TOPS); got = new Map(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch (_) {}
  const $ = q => el && el.querySelector(q), k2 = (i, rel) => i + SEP + rel, keep = () => { try { localStorage.setItem(KEY, JSON.stringify([...got])); } catch (_) {} };
  const calm = () => !!(root.LuminaMotion && root.LuminaMotion.reduced()), css = (e, u) => { if (e.u !== u) { e.u = u; e.style.backgroundImage = u ? `url(${u})` : ''; } };

  // ---------- pictures: what is on the screen first, four at a time, the last 500 kept
  const PIC = new Map(); let busy = 0, want = [];
  const have = k => { const p = PIC.get(k); if (p) { PIC.delete(k); PIC.set(k, p); } return p; };
  function pump() { while (busy < 4 && want.length) { const [i, rel] = want.shift(), k = k2(i, rel); if (PIC.has(k)) continue; busy++; const g = gen; PIC.set(k, ''); Promise.resolve(h.pic(i, rel)).catch(() => null).then(r => { busy--; if (g !== gen) return; if (r && r.u) PIC.set(k, r.u); while (PIC.size > 500) PIC.delete(PIC.keys().next().value); paint(); pump(); }); } }
  function paint() { if (!el) return; el.querySelectorAll('[data-pic]').forEach(e => { const u = PIC.get(e.dataset.pic); if (u) css(e, u); }); }

  // ---------- what is grabbed
  const mine = () => [...got.entries()].filter(([k]) => k.startsWith(id + SEP)).length;
  function set(next) { const was = got; got = next; keep(); words(); draw(); const a = was, b = next; h.step(() => put(a), () => put(b)); }
  function put(m) { got = m; keep(); words(); draw(); }
  function change(files, on) { const m = new Map(got); files.forEach(f => { const k = k2(id, f.rel); if (on) m.set(k, f.vid ? 1 : 0); else m.delete(k); }); return m; }
  const isOn = f => got.has(k2(id, f.rel));
  function toggle(files) { if (files.length) set(change(files, !files.every(isOn))); }
  function click(i, sh) { const c = L.flat[i]; if (!c) return; if (sh && from >= 0 && L.flat[from]) { const [a, b] = [from, i].sort((x, y) => x - y); set(change(L.flat.slice(a, b + 1).map(x => x.f), true)); } else toggle([c.f]); cur = from = i; draw(); }

  // ---------- drawing: only the rows on the screen are there
  const openIs = c => { const k = k2(id, c.key), o = opened.get(k); return o == null ? !c.proxy && T.n + T.v <= 300 : o; };
  function lay() { if (!T) return; const S = $('.lf-s'); W = S.clientWidth - 10; L = rows(T, openIs, Math.max(80, W), size); $('.lf-c').style.height = L.H + 'px'; }
  function draw(mv) { if (!el || !id) return; const S = $('.lf-s'), C = $('.lf-c'), a = S.scrollTop - 300, b = S.scrollTop + S.clientHeight + 300, live = new Set(), W2 = [];
    const node = (k, make) => { live.add(k); let e = ROW.get(k); if (!e) { e = make(); ROW.set(k, e); C.append(e); } else if (mv && !calm()) { e.classList.add('mv'); setTimeout(() => e.classList.remove('mv'), 320); } return e; };
    for (const r of L.R) { if (r.y + r.h < a) continue; if (r.y > b) break;
      if (r.t === 'f') { const c = r.k, e = node('f' + c.key, () => { const e = document.createElement('div'); e.className = 'lf-f'; e.innerHTML = CHEV + '<span class="n"></span><span class="t"></span><span class="c"></span><span class="got"></span><button class="lf-all" data-f="all" tabindex="-1"></button><span class="s"></span>'; e.dataset.dir = c.key; e.setAttribute('role', 'treeitem'); return e; });
        e.k = c; const F = real(c), n = F.filter(isOn).length, o = openIs(c), q = s => e.querySelector(s), t = (s, v) => { const x = q(s); if (x.textContent !== v) x.textContent = v; }; e.style.transform = `translateY(${r.y}px)`; e.style.paddingLeft = 12 + r.d * IND + 'px'; e.classList.toggle('open', o); e.setAttribute('aria-expanded', o); e.setAttribute('aria-level', r.d + 1); e.title = c.key === 'air:' ? '' : c.key;
        t('.n', label(c)); t('.t', c.tag || ''); if (e.c !== c.n + '|' + c.v) { e.c = c.n + '|' + c.v; q('.c').innerHTML = (c.n ? many(c.n, 'photo') : '') + (c.v ? `<i style="${c.n ? '' : 'margin:0'}">${many(c.v, 'clip')}</i>` : ''); } t('.got', n ? num(n) + ' grabbed' : ''); if (T.far) { const a = c.n + c.v - F.length; t('.t', !a ? '' : a === c.n + c.v ? 'on this Mac' : num(a) + ' on this Mac'); } t('.lf-all', !F.length ? '' : n && n === F.length ? 'Let go' : 'Grab all');
        const s = q('.s'); if (!s.k) { s.k = 1; const m = Math.min(6, F.length); for (let i = 0; i < m; i++) { const u = document.createElement('u'); u.dataset.pic = k2(id, F[Math.round(i * (F.length - 1) / Math.max(1, m - 1))].rel); s.append(u); } } if (!o) s.querySelectorAll('u').forEach(u => { const p = have(u.dataset.pic); if (p) css(u, p); else W2.push(u.dataset.pic.split(SEP)); });
      } else for (const c of r.F) { const e = node('t' + c.f.rel, () => { const e = document.createElement('div'); e.className = 'lf-t'; e.innerHTML = '<u></u>' + (c.f.vid ? PLAY : '') + '<em></em>'; e.firstChild.dataset.pic = k2(id, c.f.rel); e.setAttribute('role', 'option'); e.title = e.lastChild.textContent = base(c.f.rel); if (c.f.have) { e.classList.add('have'); e.title += ' · on this Mac already'; } return e; });
        e.i = c.i; const s = e.style; s.transform = `translate(${c.x}px,${c.y}px)`; s.width = c.w + 'px'; s.height = c.h + 'px'; e.lastChild.style.display = r.cap ? '' : 'none'; const on = isOn(c.f); e.classList.toggle('on', on); e.setAttribute('aria-selected', on); e.classList.toggle('at', c.i === cur); const p = have(k2(id, c.f.rel)); if (p) css(e.firstChild, p); else W2.push([id, c.f.rel]); } }
    for (const [k, e] of ROW) if (!live.has(k)) { e.remove(); ROW.delete(k); }
    want = W2.concat(trayWants()); pump(); }
  const trayWants = () => { const O = []; if (el) el.querySelectorAll('.lf-th u').forEach(u => { const p = have(u.dataset.pic); if (p) css(u, p); else if (!u.classList.contains('out')) O.push(u.dataset.pic.split(SEP)); }); return O; };
  function words() { if (!el) return; if (sure && sure.got !== got) sure = null; const P = [...got].filter(x => !x[1]).length, V = got.size - P, B = $('.lf-tray'), was = B.classList.contains('on'), bp = B.querySelector('button.p'), bv = B.querySelector('button.v'), H = $('.lf-th');
    B.classList.toggle('on', got.size > 0); bp.classList.toggle('none', !P); bv.classList.toggle('none', !V); const far = [...got].filter(([k]) => (h.source(k.split(SEP)[0]) || {}).far), fp = far.some(x => !x[1]), fv = far.some(x => x[1]), C = h.copying && h.copying(); if (P) bp.textContent = fp ? 'Copy and sort ' + many(P, 'photo') : 'Sort ' + many(P, 'photo'); if (V) bv.textContent = fv ? 'Copy and open ' + many(V, 'clip') : 'Open ' + many(V, 'clip'); B.classList.toggle('busy', !!C); bp.classList.toggle('ask', !!sure && !C && sure.side !== 'video'); bv.classList.toggle('ask', !!sure && !C && sure.side === 'video'); if (sure && !C) (sure.side === 'video' ? bv : bp).textContent = 'Copy all ' + many(sure.n, sure.side === 'video' ? 'clip' : 'photo') + (sure.bytes ? ' · ' + gb(sure.bytes) : '') + '?'; if (C) { const b = C.side === 'video' ? bv : bp; bp.classList.toggle('none', b !== bp); bv.classList.toggle('none', b !== bv); b.textContent = (C.part == null ? 'Copying' : 'Downloading') + (C.of ? ' ' + num(Math.min(C.of, C.done + 1)) + ' of ' + num(C.of) : '') + (C.part > 0 && C.part < 1 ? ' · ' + Math.round(C.part * 100) + '%' : '') + ' · Stop'; }
    bp.title = 'Open these in Sort' + ' · ⌘⏎'; bv.title = 'Open these in Video' + (P ? '' : ' · ⌘⏎');
    const show = [...got].slice(-60), ks = new Set(show.map(x => x[0])), kids = new Map([...H.children].map(u => [u.dataset.pic, u])); kids.forEach((u, k) => { if (!ks.has(k)) u.remove(); });
    const last = H.lastChild; show.forEach(([k, v]) => { if (!kids.has(k)) { const u = document.createElement('u'); u.dataset.pic = k; u.className = v ? 'v' : ''; H.append(u); } }); [...H.children].forEach(u => { const [i, r] = u.dataset.pic.split(SEP), c = h.source(i); u.classList.toggle('out', !!c && !c.there); u.title = base(r) + (c ? ' · ' + c.name : '') + ' · click lets go'; }); if (H.lastChild !== last) H.scrollLeft = 1e7;
    if (was !== (got.size > 0)) h.relayout();
    if (id) { const c = h.source(id) || {}, F = T ? real(T) : [], n = mine(); $('.lf-h b').textContent = c.name || ''; $('.lf-h span').innerHTML = !T ? (why ? '' : 'Looking…') : (T.n ? many(T.n, 'photo') : '') + (T.n && T.v ? ' · ' : '') + (T.v ? `<i>${many(T.v, 'clip')}</i>` : '') + (T.n + T.v ? '' : 'No photos or video Lumina reads'); if (why) $('.lf-h span').textContent = why; $('.lf-h .lf-all').textContent = !F.length ? '' : n && F.every(isOn) ? 'Let go' : 'Grab all'; }
    el.querySelectorAll('.li-r').forEach(e => e.classList.toggle('inside', e.dataset.id === id)); want = trayWants().concat(want); pump(); }

  // ---------- open and shut
  function show(i, rect, rel) { if (!el || !i) return false; if (i === id) return hide(); const first = !id; id = i; at = rel || null; fresh = 1; T = LIST.get(i) || null; why = ''; cur = from = -1; closeBig(); clear(); el.classList.add('li-files'); $('.lf').classList.remove('none'); h.relayout(); $('.lf-s').scrollTop = 0; ready(); load(i);
    const b = $('.lf'), R = b.getBoundingClientRect(); if (first && rect && !calm()) b.animate([{ clipPath: `inset(0 ${Math.max(0, R.right - rect.right)}px ${Math.max(0, R.height - 60)}px ${Math.max(0, rect.left - R.left)}px round 16px)`, opacity: 0.2 }, { clipPath: 'inset(0 0 0 0 round 0px)', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.9,.3,1)' }); }
  // Its files are here: all of them are grabbed when none was (owner 2026-12-30: "select by default the whole folder"), of a phone
  // or a library, which would be copied first, the last day that has anything new; and the
  // picture that was clicked stands in view, its folders open.
  function ready() { if (T) { if (fresh && !mine()) got = change(T.far ? real(T.kids.find(k => real(k).length) || T) : real(T), true); fresh = 0; keep(); if (at) { const w = k => k.files.some(f => f.rel === at) || k.kids.some(c => w(c) && (opened.set(k2(id, c.key), true), true)); w(T); } } lay(); words(); lay(); if (T && at) { cur = from = L.flat.findIndex(c => c.f.rel === at); at = null; const c = L.flat[cur]; if (c) $('.lf-s').scrollTop = Math.max(0, c.y - 80); } draw(); }
  function hide() { if (!id) return false; id = null; closeBig(); clear(); T = null; $('.lf').classList.add('none'); el.classList.remove('li-files'); words(); h.relayout(); return true; }
  function clear() { L = { R: [], flat: [], H: 0 }; ROW.forEach(e => e.remove()); ROW.clear(); }
  function load(i) { const g = gen, a = ++asked; Promise.resolve(h.files(i)).catch(() => null).then(r => { if (g !== gen || a !== asked || i !== id) return; if (!r || r.why) { why = r && r.why ? 'Can’t be read. Add a folder inside it' : 'Can’t be read'; if (r && r.why === 'denied') why = 'macOS won’t let Lumina look in here'; words(); return; } T = tree(r.photos || [], r.clips || [], (h.source(i) || {}).far, r.have); const known = LIST.get(i), old = known && new Set(every(known).map(f => f.rel)), whole = known && real(known).length && real(known).every(isOn); LIST.set(i, T); if (whole) got = change(real(T).filter(f => !old.has(f.rel)), true); clear(); ready(); }); }
  function fold(c, to) { if (!c) return; const S = $('.lf-s'), y = (L.R.find(r => r.k === c) || {}).y, at = y == null ? 0 : y - S.scrollTop; opened.set(k2(id, c.key), to == null ? !openIs(c) : to); cur = from = -1; lay(); const r = L.R.find(r => r.k === c); if (r && r.y - at >= 0 && y != null) S.scrollTop = r.y - at; draw(true); }
  // The page's box for it: under the squares, over the tray
  function layout(b) { if (!el || !id) return; const s = $('.lf').style; s.left = b.x + 'px'; s.top = b.y + 'px'; s.width = b.w + 'px'; s.height = Math.max(120, b.h) + 'px'; const c = L.flat[cur] && L.flat[cur].f; lay(); cur = c ? L.flat.findIndex(x => x.f === c) : -1; draw(); }

  // ---------- one picture large
  function openBig(i) { const c = L.flat[i]; if (!c) return; cur = i; if (!big) { big = document.createElement('div'); big.className = 'lf-big'; big.innerHTML = '<u></u><span><b></b> <em style="font-style:normal"></em></span>'; big.addEventListener('click', e => { e.stopPropagation(); closeBig(); }); el.append(big); } const e = big, k = k2(id, c.f.rel); e.i = i; css(e.firstChild, PIC.get(k) || ''); sayBig(); reveal(); draw(); Promise.resolve(h.pic(id, c.f.rel, true)).catch(() => null).then(r => { if (big === e && e.i === i && r && r.u) css(e.firstChild, r.u); }); }
  function sayBig() { if (!big) return; const c = L.flat[big.i], on = c && isOn(c.f); if (!c) return; big.classList.toggle('on', on); big.querySelector('b').textContent = base(c.f.rel); big.querySelector('em').textContent = on ? '· grabbed' : ''; }
  function closeBig() { if (!big) return false; big.remove(); big = null; return true; }
  function reveal() { const c = L.flat[cur], S = $('.lf-s'); if (!c) return; if (c.y < S.scrollTop) S.scrollTop = c.y - 8; else if (c.y + c.h + CAP > S.scrollTop + S.clientHeight) S.scrollTop = c.y + c.h + CAP + 8 - S.clientHeight; }

  // ---------- hands: a drag from anywhere; it goes on past the edge, and while the wheel turns
  const spot = e => { const b = $('.lf-s').getBoundingClientRect(), S = $('.lf-s'); return { x: e.clientX - b.x, y: e.clientY - b.y + S.scrollTop }; };
  function down(e) { e.stopPropagation(); if (e.button || !e.target.closest('.lf-s') || e.target.closest('button')) return; const t = e.target.closest('.lf-t'), q = spot(e); drag = { x: q.x, y: q.y, px: e.clientX, py: e.clientY, was: got, on: !(t && isOn(L.flat[t.i].f)), t }; $('.lf-s').setPointerCapture(e.pointerId); }
  function move(e) { e.stopPropagation(); const d = drag; if (!d) return; d.e = { clientX: e.clientX, clientY: e.clientY }; if (!d.go) { if (Math.hypot(e.clientX - d.px, e.clientY - d.py) < 5) return; d.go = 1; edge(); } sweep(); }
  function sweep() { const d = drag; if (!d || !d.go) return; const q = spot(d.e), x1 = Math.min(d.x, q.x), x2 = Math.max(d.x, q.x), y1 = Math.min(d.y, q.y), y2 = Math.max(d.y, q.y), m = $('.lf-m'); m.classList.remove('none'); m.style.cssText = `left:${Math.max(0, x1)}px;top:${Math.max(0, y1)}px;width:${Math.min(W, x2) - Math.max(0, x1)}px;height:${Math.min(L.H, y2) - Math.max(0, y1)}px`;
    const hit = L.flat.filter(c => c.x < x2 && c.x + c.w > x1 && c.y < y2 && c.y + c.h > y1).map(c => c.f), k = hit.length + '|' + (hit[0] || {}).rel + '|' + (hit[hit.length - 1] || {}).rel; if (d.k === k) return; d.k = k; got = d.was; got = change(hit, d.on); words(); draw(); }
  function edge() { const d = drag; if (!d || !d.go) return; const S = $('.lf-s'), b = S.getBoundingClientRect(), y = d.e.clientY, v = y < b.y + 36 ? y - b.y - 36 : y > b.bottom - 36 ? y - b.bottom + 36 : 0; if (v) { S.scrollTop += cl(v * 0.35, -38, 38); sweep(); } requestAnimationFrame(edge); }
  function up(e) { e.stopPropagation(); const d = drag; drag = null; if (!d) return; $('.lf-m').classList.add('none'); if (d.go) { const now = got; got = d.was; if (e.type === 'pointercancel') { words(); draw(); } else if (now !== d.was) set(now); d.done = 1; ate = performance.now(); return; } if (e.type === 'pointercancel') return; if (d.t) click(d.t.i, e.shiftKey); else { const f = document.elementFromPoint(e.clientX, e.clientY), r = f && f.closest('.lf-f'); if (r && r.k) fold(r.k); } ate = performance.now(); }
  let ate = 0;
  function tap(e) { e.stopPropagation(); const b = e.target.closest('[data-f]'), u = e.target.closest('.lf-th u'); if (u) { const m = new Map(got); m.delete(u.dataset.pic); set(m); return; } if (!b) return; b.blur(); const f = b.dataset.f; if (f === 'all') { const r = b.closest('.lf-f'); toggle(real(r ? r.k : T)); } else go(f); }
  // Copied files stand in the tray as what they are now: files of the folder they went to
  function swap(pairs) { const m = new Map(got); pairs.forEach(([i, r, j, s]) => { const k = k2(i, r), v = m.get(k); if (v == null) return; m.delete(k); m.set(k2(j, s), v); }); got = m; keep(); if (el) { words(); draw(); } }
  function go(side) { if (h.copying && h.copying()) { h.stop(); return true; } const only = {}; let n = 0, out = 0; got.forEach((v, k) => { if (!!v !== (side === 'video')) return; const [i, r] = k.split(SEP), c = h.source(i); if (!c || !c.there) { out++; return; } (only[i] = only[i] || []).push(r); n++; }); if (!n) { h.say('not connected · plug it back in'); return false; } if (big1(only, side)) return true; if (out) h.say(many(out, 'file') + ' left in the tray · not connected'); h.open(only, side); return true; }
  // A copy that would take long or fill the disk is asked about on its own button: the same press again (or ⌘⏎) starts it; esc, or
  // anything grabbed or let go, takes the question back. The Mac itself refuses one that does not fit.
  const MANY = 500, LOTS = 20e9, gb = b => b >= 1e12 ? (b / 1e12).toFixed(1) + ' TB' : b >= 1e10 ? Math.round(b / 1e9) + ' GB' : b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB'; let sure = null;
  function big1(only, side) { let n = 0, bytes = 0; for (const i in only) if ((h.source(i) || {}).far) { n += only[i].length; bytes += (h.size && h.size(i, only[i])) || 0; } if (n <= MANY && bytes <= LOTS) return false; if (sure && sure.got === got && sure.side === side) { if (performance.now() - sure.t < 450) return true; sure = null; return false; } sure = { got, side, n, bytes, t: performance.now() }; words(); return true; }
  // a pinch: the pictures grow under the fingers; past the largest the one there opens, past the smallest the folders close
  let pz = null, pt = 0, over = 0;
  function pinchOn(e) { if (pz || drag || !T) return; const q = spot(e); let c = null, d = Infinity; for (const x of L.flat) { const k = Math.hypot(q.x - x.x - x.w / 2, q.y - x.y - x.h / 2); if (k < d) { d = k; c = x; } } pz = { s: size, z: 1, c: c && c.f, fx: c ? (q.y - c.y) / c.h : 0, sy: q.y - $('.lf-s').scrollTop }; }
  function pinch(z) { if (!pz) return; pz.z = z; const raw = pz.s * z; if (raw > TOPS * 1.3 && pz.c) { const i = L.flat.findIndex(x => x.f === pz.c); pinchOff(); over = performance.now(); return openBig(i); } if (raw < LOW * 0.65) { pinchOff(); over = performance.now(); size = 120; return foldAll(); } resize(raw); }
  function pinchOff() { if (!pz) return; pz = null; clearTimeout(pt); try { localStorage.setItem(SIZE, String(Math.round(size))); } catch (_) {} }
  function resize(raw) { size = cl(raw, LOW, TOPS); const f = cur >= 0 && L.flat[cur] ? L.flat[cur].f : null, a = from >= 0 && L.flat[from] ? L.flat[from].f : null; lay(); cur = f ? L.flat.findIndex(x => x.f === f) : -1; from = a ? L.flat.findIndex(x => x.f === a) : -1; if (pz && pz.c) { const c = L.flat.find(x => x.f === pz.c); if (c) $('.lf-s').scrollTop = c.y + pz.fx * c.h - pz.sy; } draw(); }
  function foldAll() { const w = k => { k.kids.forEach(c => { opened.set(k2(id, c.key), false); w(c); }); }; w(T); cur = from = -1; lay(); draw(true); }
  function wheel(e) { e.stopPropagation(); if (!e.ctrlKey) { if (e.target.closest('.lf-tray')) $('.lf-th').scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? 0 : e.deltaY; if (drag && drag.go) { e.preventDefault(); $('.lf-s').scrollTop += e.deltaY; } return; } e.preventDefault(); if (performance.now() - over < 250) { over = performance.now(); return; } if (big) { if (e.deltaY > 0) { over = performance.now(); closeBig(); } return; } pinchOn(e); if (pz) pinch(pz.z * Math.exp(-cl(e.deltaY, -40, 40) * 0.009)); clearTimeout(pt); pt = setTimeout(pinchOff, 180); }
  const GEST = { gesturestart: e => { pinchOff(); if (!big) pinchOn(e); }, gesturechange: e => { const z = +e.scale || 1; if (big) { if (z < 0.8 && performance.now() - over > 400) closeBig(); } else pinch(z); }, gestureend: pinchOff };

  // ---------- keys. True: taken.
  function key(e, k, cmd, sh) { if (!el) return false; const stop = () => { if (e.preventDefault) e.preventDefault(); return true; };
    if (cmd && k === 'Enter') { if (!got.size) return false; if (!e.repeat && !(h.copying && h.copying())) go([...got.values()].some(v => !v) ? 'photos' : 'video'); return stop(); }
    if (k === 'Escape' && !big && h.copying && h.copying()) { if (!e.repeat) h.stop(); return stop(); }   // esc stops a copy before it closes anything
    if (k === 'Escape' && !big && sure) { sure = null; words(); return stop(); }
    if (!id) return false;
    if (cmd) { if (String(k).toLowerCase() === 'a' && T) { const F = real(T); if (!F.every(isOn)) set(change(F, true)); return stop(); } return false; }
    if (e.altKey) return false;
    if (k === 'Escape') { if (!closeBig()) hide(); draw(); return stop(); }
    if (k === ' ') { if (e.repeat) return stop(); if (!closeBig()) openBig(cur < 0 ? 0 : cur); return stop(); }
    if (k === 'Enter') { if (!e.repeat && L.flat[cur]) { toggle([L.flat[cur].f]); from = cur; sayBig(); } return stop(); }
    if (k === '=' || k === '+') { if (!big) resize(size * 1.25); return stop(); } if (k === '-' || k === '_') { if (!big) resize(size / 1.25); return stop(); }
    if (/^Arrow/.test(k)) { const n = L.flat.length; if (!n) return stop(); const was = cur; if (cur < 0) cur = 0; else if (k === 'ArrowRight') cur = Math.min(n - 1, cur + 1); else if (k === 'ArrowLeft') cur = Math.max(0, cur - 1); else { const c = L.flat[cur], dn = k === 'ArrowDown', y = (dn ? L.flat.slice(cur).find(x => x.y > c.y + 1) : L.flat.slice(0, cur).reverse().find(x => x.y < c.y - 1) || {}); if (y && y.y != null) cur = L.flat.filter(x => x.y === y.y).reduce((a, x) => Math.abs(x.x + x.w / 2 - c.x - c.w / 2) < Math.abs(a.x + a.w / 2 - c.x - c.w / 2) ? x : a).i; }
      if (sh && was >= 0) { const [a, b] = [was, cur].sort((x, y) => x - y); set(change(L.flat.slice(a, b + 1).map(x => x.f), true)); } from = cur; if (big) openBig(cur); else { reveal(); draw(); } return stop(); }
    return false; }

  function mount(host, hooks) { if (!document.getElementById('lf-css')) { const s = document.createElement('style'); s.id = 'lf-css'; s.textContent = CSS; document.head.append(s); }
    gen++; el = host; h = hooks; id = null; sure = null; T = null; drag = null; big = null; pz = null; ROW.clear(); LIST.clear(); busy = 0; want = []; for (const [k, v] of PIC) if (!v) PIC.delete(k); el.classList.remove('li-files'); el.insertAdjacentHTML('beforeend', SHELL);
    for (const q of ['.lf', '.lf-tray']) { const n = $(q); n.addEventListener('pointerdown', down); n.addEventListener('pointermove', move); n.addEventListener('pointerup', up); n.addEventListener('pointercancel', up); n.addEventListener('click', tap); n.addEventListener('dblclick', e => e.stopPropagation()); n.addEventListener('wheel', wheel, { passive: false }); for (const g in GEST) n.addEventListener(g, e => { e.preventDefault(); e.stopPropagation(); if (q === '.lf') GEST[g](e); }, { passive: false }); }
    $('.lf-s').addEventListener('scroll', () => { sweep(); draw(); }, { passive: true }); }
  function unmount() { gen++; el = null; id = null; T = null; big = null; drag = null; clear(); }
  // The Mac's list changed: a source taken off lets go of its files, one that is out shuts, one that came back or grew is read again
  function sources(list, moved) { if (!el) return; const ids = new Set(list.map(x => x.id)); const on = k => { const i = k.split(SEP)[0]; return ids.has(i) || /:$/.test(i); };   // a phone that is not plugged in keeps its place
    if ([...got.keys()].some(k => !on(k))) { got = new Map([...got].filter(([k]) => on(k))); keep(); } if (id) { const c = list.find(x => x.id === id); if (!c || !c.there) hide(); else if (moved && moved.has(id)) load(id); } if (moved) moved.forEach(i => { if (i !== id) LIST.delete(i); }); words(); }
  Object.defineProperty(root.LuminaFiles, 'open', { get: () => id });
  Object.assign(root.LuminaFiles, { mount, unmount, show, hide, layout, key, sources, words, swap, foot: () => el && got.size ? TRAY - 20 : 0,
    state: () => ({ id, size, cur, big: big ? big.i : null, got: [...got].map(([k, v]) => { const [i, rel] = k.split(SEP); return { id: i, rel, vid: !!v }; }), rows: L.R.filter(r => r.t === 'f').map(r => ({ key: r.k.key, name: label(r.k), tag: r.k.tag || '', n: r.k.n, v: r.k.v, d: r.d, open: openIs(r.k) })), files: L.flat.map(c => c.f.rel), drawn: ROW.size, H: L.H }) });
})(typeof window !== 'undefined' ? window : globalThis);
