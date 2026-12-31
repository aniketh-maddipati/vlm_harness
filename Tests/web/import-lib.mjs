// The one Import's test ground: the real page, plumbing.js and a Node stand-in for ImportShelf and the AirDrop sorting, on made
// folders. import-page.mjs walks through it, import-edges.mjs tries to break it.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, open, LOGIC, deadline, Bridge, makeJpegs, makeShoot, tiff, list } from './lib.mjs';

deadline(path.basename(process.argv[1]), +process.env.LUMINA_WEB_LIMIT || 180);
export const fails = [];
export const ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (x !== undefined && !c ? '  ' + JSON.stringify(x).slice(0, 500) : '')); if (!c) fails.push(m); };
export const browser = await pw.chromium.launch(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-import-')), jpegs = await makeJpegs(browser, 12);
export const at = n => path.join(tmp, n), put = (d, ns) => { fs.mkdirSync(at(d), { recursive: true }); ns.forEach(n => fs.writeFileSync(path.join(at(d), n), 'x')); };
export const clips = n => Array.from({ length: n }, (_, i) => `C${String(i + 1).padStart(4, '0')}.MP4`);
for (const d of ['Kyoto', 'Untitled', 'Princeton', 'East River', 'Late']) makeShoot(at(d), jpegs);
put('Kyoto', clips(9)); put('Car cam', clips(6)); put('Notes', ['a.txt']); put('Locked', ['b.txt']); for (let i = 0; i < 34; i++) makeShoot(at('Day ' + (i + 1)), jpegs.slice(0, 6)); makeShoot(at('Downloads'), jpegs); fs.mkdirSync(at('Long')); for (let i = 0; i < 64; i++) fs.writeFileSync(path.join(at('Long'), `DSC0${2001 + i}.ARW`), tiff({ date: `2026:09:02 ${10 + Math.floor(i / 12)}:${String(i * 5 % 60).padStart(2, '0')}:00`, jpeg: jpegs[i % 12], orient: 1 }));
export const PICS = jpegs.map(b => 'data:image/jpeg;base64,' + b.toString('base64')), isClip = n => /\.(mp4|mov)$/i.test(n);

export let T0 = Date.now() - 36e5;
export class B extends Bridge {
  constructor(d) { super(d); this.shelfL = []; this.drops = []; this.sides = []; this.ops = []; this.out = new Set(); this.denied_ = new Set(); this.slow = 0; this.waitCard = null; this.fake = {}; this.off = {}; this.air = []; this.guests = 0; this.runs = {}; }
  // n AirDropped photos, sorted to a source or left with the phone
  airdrop(run, n, to, maybe) { const L = list(at('Downloads')).files.map(f => f.rel.split('/').pop()).filter(x => !this.air.some(a => a.name === x)).slice(0, n); L.forEach(name => this.air.push({ name, to, maybe: maybe || [], new: 1, run })); this.runs[run] = L.map(name => [name, to]); return L; }
  in(id) { return this.air.filter(a => a.to === id); }
  withAir(id, r) { const A = this.in(id); return { ...r, photos: r.photos + A.length, new: A.filter(a => a.new).length, pics: A.map(a => 'air:' + a.name).concat(r.pics), air: Object.fromEntries(A.map(a => ['air:' + a.name, { new: !!a.new, maybe: a.maybe }])) }; }
  on(...L) { L.forEach(n => this.shelfL.some(s => s.id === n) || this.shelfL.push({ added: T0 += 6e4, id: n, name: n === 'Untitled' ? 'Untitled' : n })); return this; }
  survey(id) { const L = list(at(id)), cut = L.name.length + 1; const f = L.files.map(x => x.rel.slice(cut)), v = L.others.filter(isClip).map(x => x.slice(cut)), k = this.fake[id]; return { types: { photos: f.reduce((o, x) => { const e = x.split('.').pop().toUpperCase(); o[e] = (o[e] || 0) + 1; return o; }, {}), video: { MP4: v.length } }, photos: k ? k[0] : f.length, clips: k ? k[1] : v.length, pics: f.slice(0, 24), vids: v.slice(0, k ? k[1] : 12) }; }
  async handle(m) {
    this.ops.push(m.op === 'shelf' ? 'shelf:' + m.act : m.op);
    if (m.op === 'phoneTether' && this.cable) { (this.cableAsks = this.cableAsks || []).push(m); if (m.choose) this.cable.needs = false; else if (m.on != null) this.cable.on = m.on; return { line: '', arrived: 0, waiting: 0, failed: 0, why: null, device: null, ready: false, ...this.cable }; }
    if (m.op === 'sideClips') { this.sides.push(m); return true; }
    if (m.op === 'closeShoot') { this.current = null; return true; }
    if (m.op === 'folderBeside') return { no: true };
    if (m.op === 'shelf') { const s = this.shelfL.find(x => x.id === m.id);
      switch (m.act) {
        case 'list': return { sources: this.shelfL.map(x => ({ id: x.id, name: x.name, card: x.name === 'Untitled', added: x.added, where: x.name === 'Untitled' ? 'SD card' : x.name === 'Car cam' ? 'T7/Trips' : '~/Pictures', kind: x.name === 'Untitled' ? 'card' : x.name === 'Car cam' ? 'drive' : 'system', volume: 'T7', there: !this.out.has(x.id), photos: x.photos == null ? null : x.photos + this.in(x.id).length, clips: x.clips ?? null, tether: this.cableInto === x.id, new: this.in(x.id).filter(a => a.new).length + ((this.came || {})[x.id] || 0), stale: !!(this.stale && this.stale.has(x.id)) })).concat(this.in('phone').length ? [{ id: 'phone', name: 'iPhone', card: false, kind: 'phone', there: true, photos: this.in('phone').length, clips: 0, new: this.in('phone').filter(a => a.new).length }] : []), card: this.waitCard, drive: !!this.drive, cards: this.cards, guests: this.guests };
        case 'facts': return m.id === 'Kyoto' ? { from: '2025-03-28', to: '2025-04-12', days: 9, cams: ['ILCE-7M3'], p: { from: '2025-03-28T09:12', to: '2025-04-12T18:40', days: 9, list: [] }, v: { from: '2025-04-01T07:05', to: '2025-04-01T11:30', days: 1, list: ['2025-04-01'] } } : { from: '2026-10-09', to: '2026-10-12', days: 4, cams: ['iPhone 16 Pro'] };
        case 'seen': if (this.came) delete this.came[m.id]; this.in(m.id).forEach(a => { a.new = 0; }); return true;
        case 'assign': this.assigned = m; m.names.forEach(n => { const a = this.air.find(a => 'air:' + a.name === n); a.to = m.id; a.maybe = []; }); return true;
        case 'airUndo': this.runs[m.run].forEach(([n]) => { this.air.find(a => a.name === n).to = 'phone'; }); return true;
        case 'airRedo': this.runs[m.run].forEach(([n, to]) => { this.air.find(a => a.name === n).to = to; }); return true;
        case 'letIn': this.guests = 0; return ['iPhone 12']; case 'shutOut': this.guests = 3; return true;
        case 'arrivals': { const A = this.air.filter(a => m.ids.includes(a.to) && !(m.have || []).includes(a.name)); this.arrived = { m, n: A.length }; if (!A.length) return null; const d = at('Downloads'), L = list(d), cut = L.name.length + 1, keep = f => A.some(a => a.name === f.rel.slice(cut)); if (m.alone) { const o = await super.handle({ op: 'openFolder', path: d }) || L; return { ...o, files: o.files.filter(f => A.some(a => f.rel.endsWith('/' + a.name))), names: A.map(a => a.name), source: 'iPhone' }; } const root = path.basename(this.current); this.roots[root + '/+iPhone'] = d; return { ...L, name: root, files: L.files.filter(keep).map(f => ({ ...f, rel: root + '/+iPhone/' + f.rel.slice(cut) })), xmp: [], others: [], add: true, source: 'iPhone', names: A.map(a => a.name) }; }
        case 'take': { const L = this.drops.map(d => path.basename(d)); this.drops = []; this.on(...L); return L; }
        case 'panel': this.on('Late'); return ['Late'];
        case 'cards': this.asksCards = (this.asksCards || 0) + 1; if (this.noCards) return { on: false }; this.cards = true; if (!this.waitCard) return { on: true, id: null }; this.waitCard = null; this.on('Untitled'); return { on: true, id: 'Untitled' };
        case 'card': this.waitCard = null; this.on('Untitled'); return 'Untitled';
        case 'look': if (m.id === 'phone') return this.withAir('phone', { photos: 0, clips: 0, pics: [], vids: [] }); if (this.slow) await new Promise(r => setTimeout(r, this.slow)); if (this.denied_.has(m.id)) return { why: 'denied' }; { const r = this.survey(m.id); s.photos = r.photos; s.clips = r.clips; if (this.stale) this.stale.delete(m.id); const w = this.withAir(m.id, r); w.new += (this.came || {})[m.id] || 0; return w; }
        case 'files': { if (this.slow) await new Promise(r => setTimeout(r, this.slow)); if (this.denied_.has(m.id)) return { why: 'denied' }; const A = this.in(m.id).map(a => 'air:' + a.name); if (m.id === 'phone') return { photos: A, clips: [] }; const L = list(at(m.id)), cut = L.name.length + 1; return { photos: L.files.map(f => f.rel.slice(cut)).concat(A), clips: L.others.filter(isClip).map(x => x.slice(cut)) }; }
        case 'pic': { const i = (parseInt((m.rel.match(/\d+/g) || [0]).pop(), 10) || 0) % 12; return { u: PICS[i], a: isClip(m.rel) ? 16 / 9 : 1.5, day: '2026-10-' + String(9 + i % 4).padStart(2, '0') }; }
        case 'remove': this.off[m.id] = s; this.shelfL = this.shelfL.filter(x => x !== s); return true;
        case 'restore': if (this.off[m.id]) this.shelfL.push(this.off[m.id]); return true;
        case 'order': this.ordered = m.ids; this.shelfL.sort((a, b) => m.ids.indexOf(a.id) - m.ids.indexOf(b.id)); return true;
        case 'cover': this.covered = m; return true;
        case 'open': this.opened = m; if (m.video) return m.ids.length; this.drops = m.ids.map(at); this.parts = m.only || {}; return m.ids.length; } }
    if (m.op === 'openFolder' && m.drop) { const d = this.drops.shift(); if (!d) return null; const part = (this.parts || {})[path.basename(d)], cutTo = L => { if (!part || !L || !L.files) return L; const n = L.name.length + 1; return { ...L, files: L.files.filter(f => part.includes(f.rel.slice(n))) }; }; if (!m.add) { this.pending = d; return cutTo(await super.handle(m)); }
      const L = cutTo(list(d)), root = path.basename(this.current), cut = L.name.length + 1, u = r => root + '/+' + path.basename(d) + '/' + r.slice(cut); this.roots[root + '/+' + path.basename(d)] = d;
      return { ...L, name: root, files: L.files.map(f => ({ ...f, rel: u(f.rel) })), xmp: [], others: L.others.map(u), add: true, source: path.basename(d) }; }
    return super.handle(m);
  }
  resolve(rel) { const m = /^([^/]+\/\+[^/]+)\/(.+)$/.exec(rel); return m && this.roots[m[1]] ? path.join(this.roots[m[1]], m[2]) : super.resolve(rel); }
}
export const bridge = new B(tmp), A = await open(browser, bridge, { app: true, size: [1440, 900] }), page = A.page, wait = ms => page.waitForTimeout(ms);
await page.addInitScript(`try{ localStorage.setItem('lumina-v4-toured','1'); localStorage.setItem('lumina-land-seen','1'); }catch(_){}
  window.luminaSwitch = { shared: true, shelf: true, current: 'photos', go: (to, ask) => { (window.__went = window.__went || []).push(to); } };`);
export const L = (f, a) => page.evaluate(f, a), shot = n => process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, n + '.png') }) : null;
export const st = () => L(() => { const s = LuminaImport.state(); delete s.frames; return s; }), still = async () => { await page.waitForFunction(() => !LuminaImport.state().moving, null, { timeout: 8000 }); };
export const fresh = async () => { await page.reload(); await page.waitForFunction(() => window.__lumina && __lumina.logic() && __lumina.logic().__luminaPlumbed, null, { timeout: 30000 }); await L(`window.__l = ${LOGIC}`); bridge.ops = []; bridge.sides = []; };
export const pics = () => page.waitForFunction(() => { const s = LuminaImport.state(); return s.parts.every(p => p.got >= p.shown); }, null, { timeout: 8000 }).then(() => wait(500)).then(still);
export const part = side => st().then(s => s.parts.find(p => p.side === side)), go = n => page.waitForFunction(n => LuminaImport.state().t.length === n, n, { timeout: 12000 });
export const READS = ['prefetch', 'signals', 'signalsQuery', 'tags', 'shootOpened', 'facesFill', 'near', 'openFolder'], read = () => bridge.ops.filter(o => READS.includes(o));
export const text = q => L(q => { const e = document.querySelector(q); return e ? e.innerText.replace(/\s+/g, ' ').trim() : null; }, q), row = id => `.li-r[data-id="${id}"]`;
// the middle of the picture of `rel` (or of the first picture of a folder), on the screen
export const pictures = () => L(() => { const s = LuminaImport.state(), H = document.querySelector('[data-lumina="import"]').getBoundingClientRect(); return s.parts.flatMap(p => p.rels.map(r => { const i = r.indexOf('/'); return { side: p.side, src: r.slice(0, i), rel: r.slice(i + 1) }; })); });
export const where = (side, k) => L(([side, k]) => { const s = LuminaImport.state().parts.find(p => p.side === side), b = document.querySelector('.li-box.' + (side === 'video' ? 'v' : 'p')).getBoundingClientRect(); const P = [...document.querySelectorAll(side === 'video' ? '.li-p.v' : '.li-p:not(.v)')].filter(e => +e.style.opacity > 0.9).map(e => e.getBoundingClientRect()).filter(r => r.x >= b.x - 2).sort((x, y) => Math.round((x.y - y.y) / 8) || x.x - y.x)[k]; return { x: P.x + P.width / 2, y: P.y + P.height / 2, rel: s.rels[k], w: P.width, h: P.height }; }, [side, k]);
// A picture pinched past the largest: it opens itself in Sort (a click shows what is inside its folder instead)
export const openPic = (x, y) => L(([x, y]) => { for (const [type, scale] of [['gesturestart', 1], ['gesturechange', 30], ['gestureend', 30]]) { const e = new Event(type, { bubbles: true, cancelable: true }); Object.assign(e, { scale, clientX: x, clientY: y }); (document.elementFromPoint(x, y) || document.body).dispatchEvent(e); } }, [x, y]);
export const note = () => L(() => (document.querySelector('[data-lumina="import-note"]') || {}).textContent || ''), sorted = n => page.waitForFunction(n => __l().state.view === 'cull' && (__l().real || []).length === n && !__l().state.realLoad, n, { timeout: 25000 });
export const back = async () => { await page.keyboard.press('Meta+1'); await page.waitForFunction(() => window.LuminaImport.on && LuminaImport.state().t.length > 0 && LuminaImport.state().parts.every(p => p.got >= p.shown), null, { timeout: 9000 }); await wait(300); await still(); };
// every frame from now on: is the picture on its way up, where Sort's large photo is, and which photo it is
export const watch = () => L(() => { window.__seen = []; window.__stop = 0; const f = () => { const V = document.getElementById('li-go'), G = document.querySelector('[data-lumina="large"] [data-lumina="large-view"] [style*="background-image"]'), l = window.__l(), c = l.data && l.data.byId && l.data.byId[l.state.cur]; __seen.push([Math.round(performance.now()), V && !V.classList.contains('out') ? 1 : 0, G ? (r => [r.x, r.y, r.width, r.height].map(Math.round).join())(G.getBoundingClientRect()) : 0, l.state.view, c ? c.path || c.name : '', l.state.realLoad ? l.state.realLoad.done : -1, (l.real || []).length]); if (!window.__stop) requestAnimationFrame(f); }; f(); });
export const seenAll = () => L(() => { window.__stop = 1; return __seen; });
export const done = async () => { await browser.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok'); process.exit(fails.length ? 1 : 0); };
