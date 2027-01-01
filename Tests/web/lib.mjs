// Shared by the Linux checks in Tests/web: the page in headless Chromium, served as the app's
// scheme handler serves it, with plumbing.js and a Node stand-in for SetsBridge.
import { createRequire } from 'module';
import { execSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
export let pw;
try { pw = require('playwright'); } catch (_) { pw = require(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }

// Every harness run ends: at its limit (LUMINA_WEB_LIMIT seconds changes it) it fails loudly and
// exits 124. Playwright closes the browsers it launched when the process exits, and on a signal.
export function deadline(name, seconds) {
  const s = +(process.env.LUMINA_WEB_LIMIT || seconds);
  setTimeout(() => { console.error(`FAIL  ${name} reached its limit of ${s} s and was stopped`); process.exit(124); }, s * 1000).unref();
}

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const WEB = path.join(ROOT, 'Lumina/Sets/Web');
export const PAGE = 'Lumina Sets v12.dc.html';
export const ORIGIN = 'http://lumina.test';
export const VENDOR = {
  'https://unpkg.com/react@18.3.1/umd/react.production.min.js': ORIGIN + '/vendor/react.production.min.js',
  'https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js': ORIGIN + '/vendor/react-dom.production.min.js',
};

// ——— synthetic ARWs
export function tiff({ date, exp = [1, 250], fl = [50, 1], iso = 400, model = 'ILCE-7M4', orient = 1, jpeg, pad = 300_000, fnum = null, lens = null, flash = null }) {
  // IFD0: Make/Model, Orientation, JPEGInterchangeFormat(+Length), ExifIFD. Exif IFD: ExposureTime, [FNumber], ISO, DateTimeOriginal, [Flash], FocalLength, [LensModel].
  const buf = Buffer.alloc(Math.max(pad, 4096 + jpeg.length + 16));
  buf.write('II', 0); buf.writeUInt16LE(42, 2); buf.writeUInt32LE(8, 4);
  const n1 = 4 + (fnum ? 1 : 0) + (flash != null ? 1 : 0) + (lens ? 1 : 0);
  const ifd0 = 8, n0 = 5, exif = ifd0 + 2 + n0 * 12 + 4, data = exif + 2 + n1 * 12 + 4;
  let dp = data;
  const put = (s) => { const o = dp; buf.write(s + '\0', o, 'latin1'); dp += s.length + 1; if (dp % 2) dp++; return o; };
  const rat = ([a, b]) => { const o = dp; buf.writeUInt32LE(a, o); buf.writeUInt32LE(b, o + 4); dp += 8; return o; };
  const ent = (base, i, tag, type, cnt, val) => { const e = base + 2 + i * 12; buf.writeUInt16LE(tag, e); buf.writeUInt16LE(type, e + 2); buf.writeUInt32LE(cnt, e + 4); if (type === 3 && cnt === 1) buf.writeUInt16LE(val, e + 8); else buf.writeUInt32LE(val, e + 8); };
  const mo = put(model), dto = put(date), eo = rat(exp), fo = rat(fl), no = fnum ? rat(fnum) : 0, lo = lens ? put(lens) : 0;
  const jo = 4096;
  buf.writeUInt16LE(n0, ifd0);
  ent(ifd0, 0, 0x0110, 2, model.length + 1, mo);
  ent(ifd0, 1, 0x0112, 3, 1, orient);
  ent(ifd0, 2, 0x0201, 4, 1, jo);
  ent(ifd0, 3, 0x0202, 4, 1, jpeg.length);
  ent(ifd0, 4, 0x8769, 4, 1, exif);
  buf.writeUInt32LE(0, ifd0 + 2 + n0 * 12);
  buf.writeUInt16LE(n1, exif);
  let k = 0;   // tags in ascending order, as TIFF wants
  ent(exif, k++, 0x829A, 5, 1, eo);
  if (fnum) ent(exif, k++, 0x829D, 5, 1, no);
  ent(exif, k++, 0x8827, 3, 1, iso);
  ent(exif, k++, 0x9003, 2, date.length + 1, dto);
  if (flash != null) ent(exif, k++, 0x9209, 3, 1, flash);
  ent(exif, k++, 0x920A, 5, 1, fo);
  if (lens) ent(exif, k++, 0xA434, 2, lens.length + 1, lo);
  buf.writeUInt32LE(0, exif + 2 + n1 * 12);
  jpeg.copy(buf, jo);
  return buf;
}

export async function makeJpegs(browser, n) {
  const p = await browser.newPage();
  const out = await p.evaluate(async n => {
    const r = [];
    for (let i = 0; i < n; i++) {
      const c = document.createElement('canvas'); c.width = 640; c.height = 427; const x = c.getContext('2d');
      x.fillStyle = `hsl(${(i * 37) % 360},50%,${30 + (i % 5) * 8}%)`; x.fillRect(0, 0, 640, 427);
      for (let k = 0; k < 60; k++) { x.fillStyle = `hsl(${(i * 13 + k * 29) % 360},70%,${(k * 7) % 100}%)`; x.fillRect((k * 53 + i * 11) % 600, (k * 31) % 400, 20 + (k % 5) * 6, 20 + (k % 3) * 9); }
      r.push(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
    }
    return r;
  }, n);
  await p.close();
  return out.map(b => Buffer.from(b, 'base64'));
}

// `exif(i)`: more of tiff()'s fields for the i-th photo (exp, iso, fnum).
export function makeShoot(dir, jpegs, { others = [], sidecars = {}, exif = null } = {}) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
  // Two rows 20 minutes apart; a 5-frame burst in the first.
  const times = ['10:00:00', '10:00:01', '10:00:01', '10:00:02', '10:00:02', '10:03:00', '10:07:30', '10:30:00', '10:31:00', '10:33:10', '10:35:00', '10:36:40'];
  jpegs.slice(0, times.length).forEach((j, i) => {
    const name = (i >= 10 ? 'sub/' : '') + 'DSC0' + (1001 + i) + '.ARW';
    fs.writeFileSync(path.join(dir, name), tiff({ date: '2026:09:01 ' + times[i], jpeg: j, orient: i === 6 ? 6 : 1, ...(exif ? exif(i) : {}) }));
  });
  for (const o of others) fs.writeFileSync(path.join(dir, o), 'x');
  for (const [n, t] of Object.entries(sidecars)) fs.writeFileSync(path.join(dir, n), t);
}

// A camera-sized preview (1616×1080, as an α7's embedded JPEG) full of fine detail (hairlines, text,
// foliage-like noise), so a soft or over-compressed thumbnail is measurable.
export async function makeBigJpegs(browser, n) {
  const p = await browser.newPage();
  const out = await p.evaluate(async n => {
    const r = [];
    for (let i = 0; i < n; i++) {
      const W = 1616, H = 1080, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, `hsl(${(i * 47) % 360},45%,72%)`); g.addColorStop(1, `hsl(${(i * 47 + 120) % 360},35%,28%)`);
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      let s = i * 9301 + 49297; const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
      for (let k = 0; k < 900; k++) { x.strokeStyle = `hsla(${(rnd() * 360) | 0},40%,${(rnd() * 60 + 10) | 0}%,0.9)`; x.lineWidth = rnd() * 2 + 0.5; const px = rnd() * W, py = H * 0.45 + rnd() * H * 0.55; x.beginPath(); x.moveTo(px, py); x.lineTo(px + (rnd() - 0.5) * 18, py - rnd() * 140); x.stroke(); }
      x.fillStyle = '#fff'; x.font = '22px sans-serif'; for (let k = 0; k < 14; k++) x.fillText('DSC0' + (1000 + i) + ' · 1/250 · f/8 · ISO 400 · 35 mm', 40, 60 + k * 30);
      for (let k = 0; k < 60; k++) { x.fillStyle = k % 2 ? '#000' : '#fff'; x.fillRect(W - 300 + k * 4, 40, 2, 200); }
      r.push(c.toDataURL('image/jpeg', 0.9).split(',')[1]);
    }
    return r;
  }, n);
  await p.close();
  return out.map(b => Buffer.from(b, 'base64'));
}

// n ARWs on one day: bursts of 5 one second apart, 2 min between bursts, a new row every 40 frames.
export function makeBigShoot(dir, jpegs, n) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  let t = 9 * 3600;
  for (let i = 0; i < n; i++) {
    t += i % 40 === 0 && i ? 20 * 60 : i % 5 === 0 ? 120 : 1;
    const hh = String(Math.floor(t / 3600)).padStart(2, '0'), mm = String(Math.floor(t / 60) % 60).padStart(2, '0'), ss = String(t % 60).padStart(2, '0');
    fs.writeFileSync(path.join(dir, 'DSC' + String(10001 + i).padStart(5, '0') + '.ARW'), tiff({ date: `2026:09:01 ${hh}:${mm}:${ss}`, jpeg: jpegs[i % jpegs.length], orient: i % 23 === 7 ? 6 : 1, pad: 4096 + jpegs[i % jpegs.length].length + 16 }));
  }
}

// ——— the Swift bridge, in Node (what SetsBridge answers)
export function list(root) {
  const name = path.basename(root), out = { name, files: [], xmp: [], others: [], workers: 4, onCard: false, skippedXmp: [], unreadableXmp: [] };
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(d, e.name), rel = name + '/' + path.relative(root, full).split(path.sep).join('/');
    if (e.isDirectory()) { walk(full); continue; }
    const ext = path.extname(e.name).toLowerCase();
    if (ext === '.arw') out.files.push({ rel, size: fs.statSync(full).size });
    // SetsIngest.list: a sidecar that is not UTF-8 text is named in unreadableXmp, without a text.
    else if (ext === '.xmp') { const text = utf8(fs.readFileSync(full)); if (text == null) out.unreadableXmp.push(rel); else out.xmp.push({ rel, text }); }
    else if (!e.name.endsWith('.lumina-bak')) out.others.push(rel);
  } };
  walk(root);
  return out;
}

// String(data:encoding: .utf8): the text, or null when the bytes are not UTF-8.
const utf8 = buf => { try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf); } catch (_) { return null; } };

// SetsFileOps.sidecarBase: the SHA-256 of the file's bytes, or "none" when there is no file.
const sidecarBase = file => fs.existsSync(file) ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : 'none';

export class Bridge {
  constructor(parent) {
    this.parent = parent; this.roots = {}; this.pending = null; this.calls = []; this.sessions = {}; this.index = []; this.prefs = null; this.revealed = []; this.gone = new Set(); this.denied = null;
    // The Edit canvas (no Metal here: the image path). What SetsBridge answers, and the renders lumina://render served.
    this.canvas = { path: 'image', entered: [], layouts: [], looks: [], drags: [], zooms: [], zoomRests: [], loupes: [], masks: [], statsCalls: 0, resets: 0, updates: 0 };
    this.header = { canvas: 'image', raw9: false, raw9Present: false, decoder: 8, newest: 8, offerUpdate: false, slowed: false, bodies: { 'ILCE-7M4': { supported: [7, 8], raw9: false, fastest: 8, developMs: { 7: 30, 8: 20 } } } };
    this.renders = []; this.renderDelayMs = 0; this.renderJpeg = null; this.renderSeq = {}; this.edited = []; this.editedKept = new Set(); this.editedDelayMs = 0; this.editedJpeg = null;
    // The failure report (SetsFailureReport, roadmap P4), as the Mac writes it: one line per event with its time
    // and duration. `slowOps[op] = ms` holds that op (the forced hang); over 2 s it is a `slow` line, as in the app.
    this.report = []; this.slowOps = {};
    this.reportLine('launch', null, 'Lumina stand-in (Node) · Debug');
  }
  reportLine(kind, ms, detail) {
    const d = new Date(), p2 = n => String(n).padStart(2, '0');
    const ts = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, '0')}`;
    const dur = ms == null ? '' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
    this.report.push(`${ts}  ${kind.padEnd(10)}  ${dur.padEnd(8)}  ${detail}`);
  }
  async handle(msg) {
    const t0 = Date.now(), op = msg.op;
    if (this.slowOps[op]) await new Promise(r => setTimeout(r, this.slowOps[op]));
    try { return await this.serve(msg); }
    finally {
      const ms = Date.now() - t0, files = ['files', 'items', 'paths', 'rels', 'list', 'frames'].map(k => msg[k]).find(Array.isArray);
      if (ms >= 2000) this.reportLine('slow', ms, `bridge op ${op}` + (files ? ` · ${files.length} file${files.length === 1 ? '' : 's'}` : ''));
    }
  }
  // lumina://render/<rel>?look=&px=&seq=&tier=: what SetsSchemeHandler + LookRenderer answer. 409 when a
  // newer seq for the same file was already asked for; else a JPEG (this.renderJpeg, any bytes will do).
  async render(rel, q) {
    // Sort's edited tiles (base=jpeg, SetsEditedTiles): the look on the embedded JPEG, kept per (rel, look, px) "with the shoot"
    // (this.editedKept survives a reopen, as shoots/<id>/edited/ does); this.editedJpeg, else renderJpeg.
    if (q.base === 'jpeg') {
      const k = rel + '|' + q.look + '|' + q.px, kept = this.editedKept.has(k);
      this.edited.push({ rel, look: q.look, px: +q.px, o: +q.o, l: +q.l, lane: q.lane || null, kept, t: Date.now() });
      if (!kept && this.editedDelayMs) await new Promise(r => setTimeout(r, this.editedDelayMs));
      if (!(+q.l > 0)) return { status: 400, body: 'no embedded preview range' };
      this.editedKept.add(k);
      return { status: 200, body: this.editedJpeg || this.renderJpeg || Buffer.from([0xff, 0xd8, 0xff, 0xd9]), contentType: 'image/jpeg' };
    }
    const seq = +q.seq || 0, lk = q.lane === 'thumb' ? rel + '#thumb' : rel, newest = this.renderSeq[lk] || 0;
    this.renderSeq[lk] = Math.max(newest, seq);
    this.renders.push({ rel, look: q.look, px: +q.px, seq, tier: q.tier || 'base', lane: q.lane || null, decoder: q.decoder != null ? +q.decoder : null, t: Date.now() });
    if (this.renderDelayMs) await new Promise(r => setTimeout(r, this.renderDelayMs));
    if (this.renderSeq[lk] > seq) return { status: 409, body: 'superseded by a newer request' };
    return { status: 200, body: this.renderJpeg || Buffer.from([0xff, 0xd8, 0xff, 0xd9]), contentType: 'image/jpeg' };
  }
  // What bridge.open(url) does natively: the page opens the pending folder. Playwright evaluates it
  // directly; the WebKit sandbox (webkit-server.mjs) lets the page pick it up.
  kick() { if (this.page) this.page.evaluate('__lumina.openFolder()'); else this.kicked = (this.kicked || 0) + 1; }
  resolve(rel) {
    const [n, ...rest] = rel.split('/'); const r = this.roots[n]; if (!r || !rest.length) return null;
    const p = path.resolve(r, rest.join('/')); return p.startsWith(r + path.sep) ? p : null;
  }
  async serve(msg) {
    const { op } = msg; this.calls.push(op); (this.last = this.last || {})[op] = msg;
    // A Release app (bridge.release): the Debug-only ops are not there, so the call fails as an unknown op does in SetsBridge.
    // signals / signalsQuery ship in Release since 2026-12-03 (Pick's first pass graduated); facesFill stays Debug.
    if (this.release && ['askModel', 'askLocate', 'askSee', 'askIndex', 'askPlanLoRA', 'askPlanWarm', 'askLabels', 'askAges', 'askPeople', 'facesFill'].includes(op)) { (this.refused = this.refused || []).push(op); throw new Error('unknown op ' + op); }
    switch (op) {
      case 'ready': this.readyMsg = msg; return !(msg.missing && msg.missing.length);
      case 'recents': return this.index.map(s => ({ id: s.id, d: s.d, n: s.n, dec: s.dec || 0, kp: s.kp || 0, last: s.last || '', where: s.path }));
      case 'openFolder': {
        const url = this.pending; this.pending = null; if (!url) return null;
        if (this.denied === url) return { denied: path.basename(url) };
        this.roots[path.basename(url)] = url; this.current = url; this.openedAt = Date.now(); return list(url);
      }
      case 'shootOpened': {
        const id = 'id-' + path.basename(this.current);
        this.index = [{ id, path: this.current, n: msg.n, d: (msg.date || '').slice(0, 10).replace(/:/g, '-') }].concat(this.index.filter(s => s.id !== id));
        this.bodies = msg.bodies || null;
        return { id, session: this.sessions[id] || null, header: this.header };
      }
      case 'shootHeader': return this.header;
      case 'decoderUpdate': this.canvas.updates++; this.header = Object.assign({}, this.header, { decoder: this.header.newest, offerUpdate: false }); return this.header;
      case 'canvasEnter': this.canvas.entered.push(msg); if (this.canvas.enterMs) await new Promise(r => setTimeout(r, this.canvas.enterMs)); this.canvas.answered = (this.canvas.answered || 0) + 1; if (this.canvas.refuse) throw new Error(this.canvas.refuse); return Object.assign({ decoderCanvas: 8, decoderRegion: 8 }, this.header, { canvas: this.canvas.path });
      // SetsBridge removal (Debug): the helper's state, the outline under the clicks, the outline on the canvas, the run.
      case 'removal': { const R = this.removal = this.removal || {}; (R.asks = R.asks || []).push(msg);
        if (msg.do === 'ready') return R.off ? null : Object.assign({ ready: true, pick: 'ready', job: '', tries: 0 }, R.state || {});
        if (msg.do === 'pick') return R.pick ? R.pick(msg) : null;
        if (msg.do === 'show') return this.canvas.path === 'native';
        if (msg.do === 'stop') { if (R.stop) R.stop({ stopped: true }); return true; }
        if (msg.do === 'run') return new Promise(done => { R.stop = done; R.finish = r => done(Object.assign({ id: msg.job, how: 'words', left: 0, tries: 1, ms: 50000 }, r || {})); });
        return null; }
      case 'dust': this.dustItems = msg.items; return this.dustAnswer || null;
      case 'canvasLeave': this.canvas.entered.push({ leave: true }); return true;
      case 'canvasLayout': this.canvas.layouts.push(msg); return { path: this.canvas.path };
      case 'canvasLook': this.canvas.looks.push(Object.assign({ answered: this.canvas.answered || 0 }, msg)); return this.canvas.looks.length;
      case 'canvasDrag': this.canvas.drags.push(msg.start); return true;
      case 'haptic': (this.haptics = this.haptics || []).push(msg.kind); return true;
      case 'canvasZoom': this.canvas.zooms.push(msg.roi || null); this.canvas.zoomRests.push(!!msg.rest); return true;
      case 'canvasLoupe': this.canvas.loupes.push(msg); return true;
      // SetsBridge canvasMask (Prompt 28 §3): the canvas draws the mask's outline; true only on the native path.
      case 'canvasMask': this.canvas.masks.push(msg.id === undefined ? 'missing' : msg.id); (this.canvas.maskStyles = this.canvas.maskStyles || []).push(msg.style); return this.canvas.path === 'native';
      case 'canvasStats': this.canvas.statsCalls++; if (msg.reset) this.canvas.resets++; return { path: this.canvas.path, facts: this.header, latencyMs: [], schedule: {}, bases: {}, tiles: {} };
      case 'writeInto': {
        // The Edit step's JPEGs (label 'jpeg'): what SetsBridge.writeInto answers after SetsExportJob ran the look items.
        if (msg.label !== 'jpeg') return null;
        this.jpegItems = msg.files;
        // SetsBridge tells the page each file as SetsExportJob finishes it (__lumina.exportProgress(done, total, label)).
        // Off unless a test sets exportStep(i, n): awaited before item i is reported, so a test can stop the job part-way.
        if (this.exportStep) for (let i = 0; i < msg.files.length; i++) { await this.exportStep(i, msg.files.length); await this.page.evaluate(([d, t]) => __lumina.exportProgress(d, t, 'jpeg'), [i + 1, msg.files.length]); }
        return { n: msg.files.length, bak: 0, folder: '/tmp/export', decoder: 'RAW 8', decoders: msg.files.map(() => 'raw 8'), fallbacks: [], renderMs: msg.files.map(() => 120) };
      }
      case 'saveSession': { this.sessions[msg.id] = msg.json; const s = this.index.find(x => x.id === msg.id); if (s) Object.assign(s, msg.summary || {}); this.saves = (this.saves || 0) + 1; return true; }
      case 'prefetch': if (this.prefetches) this.prefetches.push(...(msg.items || [])); return (msg.items || []).length;
      // SetsAuto: Auto's look from the RAW itself, null for anything it can't resolve or that is not a RAW.
      // Here: a fixed look (no white balance in it, as on the Mac).
      case 'auto': {
        (this.autos = this.autos || []).push(msg.rel);
        const ok = msg.rel && /\.arw$/i.test(msg.rel) && this.resolve(msg.rel) && !this.gone.has(String(msg.rel).split('/')[0]);
        return ok ? { ev: 0.35, hl: -70, sh: 54, wh: 13, bl: -20, con: 6, vib: 15 } : null;
      }
      // SetsNear: the distance between two photos' previews, null when either can't be measured
      // (card out, no preview range). Here: 0 for the same photo, else a fixed 0.25.
      case 'near': {
        (this.nears = this.nears || []).push({ a: msg.a, b: msg.b });
        const okP = q => q && q.p && +q.o > 0 && +q.l > 0 && this.resolve(q.p) && !this.gone.has(q.p.split('/')[0]);
        return okP(msg.a) && okP(msg.b) ? (msg.a.p === msg.b.p ? 0 : this.nearOf ? this.nearOf(msg.a.p, msg.b.p) : 0.25) : null;   // bridge.nearOf(relA, relB): a test's own distances
      }
      // SetsTags (Debug builds): what Vision says is in each preview named. Here: from the table a test
      // sets (bridge.tags = {rel: {labels, faces, text}}), null for a photo it does not name.
      case 'tags': {
        const rels = msg.rels || [], out = {};
        (this.tagAsks = this.tagAsks || []).push(rels);
        if (this.tagsDelayMs) await new Promise(r => setTimeout(r, this.tagsDelayMs));
        for (const q of rels) if (q && q.p) out[q.p] = (this.tags && this.tags[q.p]) || null;
        return out;
      }
      // SetsFaces (every build): the faces in one preview, for the burst pass. Here: from the table a test sets (bridge.faces =
      // {rel: [{box, quality}]}), [] for a readable photo it does not name, null for one that isn't; every ask kept in faceAsks.
      case 'faces': {
        const q = msg.preview; (this.faceAsks = this.faceAsks || []).push(q && q.p);
        if (this.facesDelayMs) await new Promise(r => setTimeout(r, this.facesDelayMs));
        if (!q || !q.p || !this.resolve(q.p) || this.gone.has(q.p.split('/')[0])) return null;
        return (this.faces && this.faces[q.p]) || [];
      }
      // SetsFaces.fill (Debug builds): items start the fill, hold holds it, since answers what landed after seq. Here: every
      // readable item is measured at once (or bridge.fillRate photos per answer), faces from bridge.eyes = {rel: [{box, eyes, quality}]}
      // (none: no face); every ask is kept in bridge.fillAsks.
      case 'facesFill': {
        (this.fillAsks = this.fillAsks || []).push(msg);
        const F = this.fill || (this.fill = { items: [], done: new Map(), seq: 0 });
        if (Array.isArray(msg.items)) F.items = msg.items.filter(q => q && q.p && this.resolve(q.p) && !this.gone.has(q.p.split('/')[0]));
        const held = +msg.hold > 0 && (this.fillHolds = (this.fillHolds || 0) + 1);
        if (!held || !this.fillHonoursHold) { let n = this.fillRate ?? Infinity; for (const q of F.items) { if (n <= 0) break; if (!F.done.has(q.p)) { F.done.set(q.p, ++F.seq); n--; } } }
        const since = msg.since == null ? Infinity : +msg.since, photos = {};
        for (const [p, k] of F.done) if (k > since) photos[p] = (this.eyes && this.eyes[p]) || [];
        return { measured: F.items.filter(q => F.done.has(q.p)).length, total: F.items.length, running: F.items.some(q => !F.done.has(q.p)), seq: F.seq, photos };
      }
      // SetsMasks: the selections found in a photo's preview, null when it can't be read. Here: a
      // subject and the background for any readable preview.
      // SetsAskWords (NaturalLanguage on the Mac): lemma by a plain suffix rule here, spelling by edit distance (SetsAskWords' limits),
      // near from bridge.askNear = {word: [{to, d}]}. Every ask is kept in bridge.wordAsks. hint: near[0] at d ≤ 0.5.
      case 'askWords': { (this.wordAsks = this.wordAsks || []).push(msg);
        const vocab = (msg.vocab || []).map(String), labels = (msg.labels || []).map(x => String(x).replace(/_/g, ' ')), known = new Set(vocab.concat(labels)), out = {};
        const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
          for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) { d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); } return d[a.length][b.length]; };
        for (const w0 of (msg.words || []).slice(0, 32)) { const w = String(w0).toLowerCase(); const l = w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.endsWith('ed') && known.has(w.slice(0, -2)) ? w.slice(0, -2) : w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
          const lim = w.length <= 4 ? 1 : w.length <= 7 ? 2 : 3, spell = w.length < 3 ? [] : [...new Set(labels.concat(vocab))].filter(v => v !== w).map(v => ({ to: v, d: lev(w, v) })).filter(h => h.d <= lim && (h.d <= 1 || h.to[0] === w[0])).sort((a, b) => a.d - b.d).slice(0, 3);
          const near = ((this.askNear || {})[l] || []).slice(0, msg.k || 3), fix = known.has(w) ? [w, 'known'] : known.has(l) ? [l, 'lemma'] : spell[0] ? [spell[0].to, 'spell'] : null;
          out[w] = { lemma: l, fix: fix ? fix[0] : null, how: fix ? fix[1] : null, hint: !fix && near[0] && near[0].d <= 0.5 ? near[0].to : null, spell, near }; }
        return { words: out, ms: 1 }; }
      // SetsAskExamples (level 2): bridge.examples = {ask: answer}; anything else: ready, nothing near
      case 'askExamples': { (this.exampleAsks = this.exampleAsks || []).push(msg); let a = (this.examples || {})[msg.ask];
        // Debug's learned store (SetsAskExamples.worked over every shoot's lines): an ask that worked answers the same words again
        if (!a && !this.release) { const n = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), L = this.askLogs || [], wrong = new Set(L.filter(r => r.flag === 'wrong' && r.id).map(r => r.id));
          const w = L.filter(r => ['acted', 'refined', 'kept'].includes(r.outcome) && r.applied && r.program && !r.flag && !wrong.has(r.id) && n(r.q) === n(msg.ask)).pop();
          if (w) a = { program: w.program, d: 0, examples: [{ ask: w.q, program: w.program, d: 0, domain: 'find', src: 'learned' }] }; }
        return Object.assign({ ready: true, program: null, d: null, domain: 'find', share: 0, ops: [], examples: [], ms: 1 }, a || {}); }
      // SetsAskPrompt / SetsAskPlanner: the small prompt and the planner (off unless bridge.plan is set: {program, valid, …} | (msg => answer)).
      case 'askPrompt': { (this.promptAsks = this.promptAsks || []).push(msg); return { system: 'OPS\n{"op":"view","on":SET}', user: 'STATE\n' + (msg.card || '') + '\n\nASK: ' + msg.ask, ops: ['view'], examples: [], tokens: Math.ceil(((msg.card || '').length + msg.ask.length + 40) / 3.6), ms: 1 }; }
      case 'askPlan': { (this.planAsks = this.planAsks || []).push(msg); const a = typeof this.plan === 'function' ? this.plan(msg) : this.plan;
        return a ? Object.assign({ available: true, model: 'stub', valid: true, errs: [], how: 'free', ops: ['view'], tokens: 100, ms: 3 }, a) : { available: false, why: 'off', ms: 0 }; }
      // the ask line's fine-tuned planner (Debug: SetsAskPlannerLM on the loopback): bridge.planner = {program} | text | (msg => either) | null;
      // bridge.plannerMs delays the answer (the model's ~0.5–1 s); every call kept in bridge.plannerAsks
      case 'askPlanLoRA': { (this.plannerAsks = this.plannerAsks || []).push(msg); const a = typeof this.planner === 'function' ? await this.planner(msg) : this.planner; if (a == null) return null;
        if (this.plannerMs) await new Promise(r => setTimeout(r, this.plannerMs));
        const text = typeof a === 'string' ? a : a.text != null ? String(a.text) : JSON.stringify(a.program); let program = null; try { program = JSON.parse(text); } catch (_) {}
        return { text, model: a.model || 'ask-planner-stub', ms: a.ms != null ? a.ms : this.plannerMs || 5, tokens: 20, program, valid: !!(program && Array.isArray(program.do)), errs: program ? [] : ['no JSON'] }; }
      case 'askPlanWarm': { if (msg && msg.ping) { this.pings = (this.pings || 0) + 1; return { ping: true, planner: this.planner != null ? 1 : undefined }; } this.plannerWarm = (this.plannerWarm || 0) + 1; return { ready: this.planner != null, model: 'ask-planner-stub', loaded: 'found', ms: 1 }; }
      // SetsAskLog: one ask and the owner's next move, appended to the open shoot's asks.jsonl. Here: kept in bridge.askLogs.
      // SetsAskLog: msg.ev (Debug) is the ⏎ to the stream only (askEvents); a record goes to the shoot's log (askLogs) and, Debug, the learned store
      case 'askLog': { const r = msg.rec; if (!r || typeof r.q !== 'string' || !r.outcome) return false;
        if (msg.ev) { if (this.release || r.outcome !== 'open') return false; (this.askEvents = this.askEvents || []).push(Object.assign({ at: Date.now() }, r)); return true; }
        if (r.outcome === 'open') return false; (this.askLogs = this.askLogs || []).push(r); return true; }
      // SetsAskExamples.labels over the learned store (Debug): asks marked wrong with a note, newest per ask; bridge.labels adds some from before
      case 'askLabels': { const m = new Map(); for (const r of (this.labels || []).concat(this.askLogs || [])) if (r && r.flag === 'wrong' && r.note) m.set(r.q.toLowerCase(), { q: r.q, meant: r.note }); else if (r && r.meant && r.q && !r.flag) m.set(r.q.toLowerCase(), { q: r.q, meant: r.meant }); return [...m.values()]; }
      // the ask line's model (Debug: SetsAskModel on the loopback): bridge.askModel = {steps, cant} | (msg => answer) | null
      case 'askModel': { if (/^warm up the reader$/.test(String(msg.user || '').trim())) { (this.warmed = this.warmed || []).push(msg); return { steps: [], cant: [], ms: 1, model: 'stand-in' }; }  // the page's askWarm, kept out of what the tests count
        (this.asked = this.asked || []).push(msg); if (this.askModelMs) await new Promise(r => setTimeout(r, this.askModelMs)); const a = typeof this.askModel === 'function' ? await this.askModel(msg) : this.askModel; return a ? Object.assign({ ms: 12, model: 'stub' }, a) : null; }
      // where a named thing is in one photo (Debug: SetsAskModel.locate on the loopback): bridge.locate = {rel: {seen, subject, box}} | (msg => answer); null for a photo it does not name
      case 'askSee': { (this.saw = this.saw || []).push(msg); if (this.seeDelayMs) await new Promise(r => setTimeout(r, this.seeDelayMs)); const q = msg.preview, a = typeof this.see === 'function' ? this.see(msg) : this.see && q && this.see[q.p]; return a ? Object.assign({ ms: 12, model: 'stub' }, a) : null; }
      case 'askLocate': { (this.located = this.located || []).push(msg); if (this.locateDelayMs) await new Promise(r => setTimeout(r, this.locateDelayMs)); const q = msg.preview, a = typeof this.locate === 'function' ? this.locate(msg) : this.locate && q && this.locate[q.p]; return a ? Object.assign({ ms: 12, model: 'stub' }, a) : null; }
      // the 4B's index (Debug: SetsAskIndex on the loopback): bridge.index4b = {rel: {tags, subject}}; bridge.indexHeld = how many it has done so far (all when
      // unset). msg.fill false reads only; msg.first names the photos to index before the rest (the page's rows on screen, then an ask's candidates).
      case 'askIndex': { (this.indexAsks = this.indexAsks || []).push(msg); if (!this.index4b) return null; const items = (msg.items || []).filter(q => q && q.p), photos = {}; let n = 0;
        for (const q of items) { const e = this.index4b[q.p]; if (e && (this.indexHeld == null || n < this.indexHeld)) { photos[q.p] = e; n++; } }
        return { photos, indexed: n, total: items.length, running: msg.fill !== false && this.indexHeld != null && n < items.length, ahead: 0, model: true }; }
      // each face's age (Debug: SetsAskAges on the loopback): bridge.ages = {rel: [{box, age, sure}]}; bridge.agesHeld = how many photos it has aged so far
      // (all when unset); bridge.agesModel false = no model answered. msg.fill false reads only.
      case 'askAges': { (this.agesAsks = this.agesAsks || []).push(msg); if (!this.ages) return null; const items = (msg.items || []).filter(q => q && q.p), photos = {}; let n = 0;
        for (const q of items) { if (this.agesHeld != null && n >= this.agesHeld) break; photos[q.p] = this.ages[q.p] || []; n++; }
        return { photos, measured: n, total: items.length, running: msg.fill !== false && n < items.length, model: this.agesModel !== false }; }
      // who is who (Debug: SetsAskPeople, Vision on the Mac): bridge.who = {people: [...], faces: {rel: [{who: role | name, tier} | null]}, held: photos matched so far (all when
      // unset), noFace: an added picture has no face}. People get ids p1, p2 …; a face names a person by role (bride, groom) or by name. Unset bridge.who: no such op (null).
      case 'askPeople': { (this.peopleAsks = this.peopleAsks || []).push(msg); const W = this.who; if (!W) return null; W.people = W.people || []; W.n = W.n || 0;
        const page = () => W.people.map(p => ({ ...p })), full = p => ({ ...p, print: Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0)) }), by = id => W.people.findIndex(p => p.id === id);
        switch (msg.do) {
          case 'add': { if (W.noFace) return { why: 'no face found in that picture' }; const from = msg.image ? 'file' : msg.airdrop ? 'airdrop' : msg.item ? 'shoot' : null; if (!from) return { why: 'that picture can’t be read' };
            (W.added = W.added || []).push({ role: msg.role, name: msg.name, side: msg.side, from, src: msg.image ? 'image' : msg.airdrop || (msg.item && msg.item.p) });
            const p = { id: 'p' + (++W.n), name: String(msg.name || ''), role: msg.role, side: msg.role === 'other' ? msg.side || null : msg.role, face: 'data:image/jpeg;base64,' + (W.face || ''), from };
            if (p.role !== 'other') W.people = W.people.filter(x => x.role !== p.role); W.people.push(p); return { person: full(p), people: page() }; }
          case 'remove': { const i = by(msg.id); if (i < 0) return { people: page() }; const [p] = W.people.splice(i, 1); return { removed: full(p), people: page() }; }
          case 'restore': { for (const p of (msg.people || [msg.person])) if (p && by(p.id) < 0) { const { print, ...q } = p; W.people.push(q); } return { people: page() }; }
          case 'rename': { const i = by(msg.id); if (i >= 0) { if ('name' in msg) W.people[i].name = msg.name; if ('side' in msg && W.people[i].role === 'other') W.people[i].side = msg.side; } return { people: page() }; }
          case 'clear': { const removed = W.people.map(full); W.people = []; return { removed, people: [] }; }
          case 'peek': return W.peek ? W.peek[msg.airdrop] || null : null;
          case 'match': { const items = (msg.items || []).filter(q => q && q.p), photos = {}; let n = 0;
            for (const q of items) { if (W.held != null && n >= W.held) break; photos[q.p] = (W.faces && W.faces[q.p] || []).map(f => { const p = f && W.people.find(x => x.role === f.who || x.name === f.who); return p ? { who: p.id, tier: f.tier } : null; }); n++; }
            return { photos, measured: n, total: items.length, running: n < items.length, people: page() }; }
          default: return { people: page(), airdrop: false };
        } }
      // wide search (Debug: SetsAskSiglip, SigLIP 2 on the loopback): bridge.siglip = {rel: {phrase: p}}; no bridge.siglip = no server
      case 'askSiglip': { (this.siglipAsks = this.siglipAsks || []).push(msg); const items = (msg.items || []).filter(q => q && q.p);
        if (!this.siglip) return { indexed: 0, total: items.length, running: false, model: false };
        // SetsAskMatch.warm: asking for the index loads the models in the background (bridge.matchWarm = false: an ask before that load)
        if (this.matchLoadMs && !this.matchLoaded && this.matchWarm !== false) this.matchLoading = this.matchLoading || new Promise(r => setTimeout(() => { this.matchLoaded = true; r(); }, this.matchLoadMs));
        // bridge.matchDown ('refused' | 'hung'): the server is down (SetsAskSiglipServer.connect fails at once, or after its 1 s health timeout once an ask
        // is waiting); the kept index still counts, and askSiglip says model false from the next call (SetsBridge reads noModel before the fill)
        const down = this.matchDown && (this.matchDown === 'refused' ? this.matchDownSeen : this.matchDownAt && Date.now() - this.matchDownAt >= 1000);
        return { indexed: items.filter(q => this.siglip[q.p]).length, total: items.length, running: false, model: down ? false : 'stub-siglip', loaded: down ? false : !this.matchLoadMs || !!this.matchLoaded }; }
      case 'askMatch': { (this.matchAsks = this.matchAsks || []).push(msg); if (!this.siglip) return null;
        if (this.matchDown === 'refused') { this.matchDownSeen = true; return null; }
        if (this.matchDown === 'hung') { this.matchDownAt = this.matchDownAt || Date.now(); await new Promise(r => setTimeout(r, 30000)); return null; }
        if (this.matchMs) await new Promise(r => setTimeout(r, this.matchMs));   // bridge.matchMs: every answer takes this long (ask-queue.mjs: typing while an ask runs)
        // bridge.matchLoadMs: the models are not in memory yet; every ask waits for the one load (SetsAskMatch.engine), none answers null
        if (this.matchLoadMs && !this.matchLoaded) { this.matchLoading = this.matchLoading || new Promise(r => setTimeout(() => { this.matchLoaded = true; r(); }, this.matchLoadMs)); await this.matchLoading; }
        const items = (msg.items || []).filter(q => q && q.p && this.siglip[q.p]); if (!items.length) return null;
        const qs = [msg.content, ...(Array.isArray(msg.look) ? msg.look : msg.look && msg.look !== 'index' ? [msg.look] : [])], scores = {};
        for (const q of items) scores[q.p] = Math.max(0, ...qs.map(t => this.siglip[q.p][t] || 0));
        const qk = msg.check === false && (this.siglipQuick || {})[msg.content]; if (qk) for (const q of items) scores[q.p] = qk[q.p] || 0;   // bridge.siglipQuick = {content: {rel: p}}: the quick answer (check false) differs from the checked one
        if (msg.check !== false && this.matchCheckMs) await new Promise(r => setTimeout(r, this.matchCheckMs));   // the checked answer takes this long
        const best = Math.max(...Object.values(scores)), rel = typeof msg.rel === 'number' ? msg.rel : 0.1, cut = Math.max(0.003, rel * best);
        const kept = Object.keys(scores).filter(k => scores[k] >= cut);
        const out = { scores, cut, best, found: best >= 0.1, check: 'words', sure: [], kept: kept.length, looks: qs.slice(1), rel, model: 'stub-siglip', ms: 1 };
        const also = (this.siglipAlso || {})[msg.content]; if (also) { out.keep = [...new Set((out.found ? kept : []).concat(also))]; out.found = out.keep.length > 0; out.by = Object.fromEntries(out.keep.map(r => [r, also.includes(r) && !(kept.includes(r) && best >= 0.1) ? 'label' : 'image'])); }   // SetsBridge: + Vision's sure labels and the 4B tags
        const unsure = (this.siglipUnsure || {})[msg.content]; out.unsure = unsure ? unsure.filter(r => !(out.keep || (out.found ? kept : [])).includes(r)) : [];   // what was kept but not found is the band, as in SetsBridge   // SetsBridge: the can't-tell band (kept on SigLIP alone, a label under 0.6), counted and never shown
        if (!out.found) out.nearest = this.siglipNearest || []; return out; }
      case 'masks': {
        (this.maskAsks = this.maskAsks || []).push(msg.preview);
        const q = msg.preview;
        if (!(q && q.p && +q.o > 0 && +q.l > 0 && this.resolve(q.p) && !this.gone.has(q.p.split('/')[0]))) return null;
        const sq = [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]];
        return [{ id: 'subject', kind: 'subject', score: 0.9, box: [0.25, 0.25, 0.5, 0.5], area: 0.25, outline: [sq] },
                { id: 'background', kind: 'background', score: 0.9, box: [0, 0, 1, 1], area: 0.75, outline: [[[0, 0], [1, 0], [1, 1], [0, 1]], sq.slice().reverse()] }];
      }
      // SetsSignals: what a photo measures, null when its preview can't be read. Here: a frame and
      // a sharp subject for any readable preview.
      case 'signals': {
        (this.signalAsks = this.signalAsks || []).push(msg.preview);
        const q = msg.preview;
        if (!(q && q.p && +q.o > 0 && +q.l > 0 && this.resolve(q.p) && !this.gone.has(q.p.split('/')[0]))) return null;
        const sh = this.sharpOf && this.sharpOf[q.p];   // bridge.sharpOf = {rel: 0 … 1}: a test's own sharpness per photo
        const m = { sharp: sh ?? 0.82, peak: 1, detail: 0.06, exposure: -0.4, headroom: 0.2, high: 0, hot: 0.02, low: 0.01, streak: 0.1, angle: 0, area: 1 };
        // with a box: the numbers inside it (SetsSignals.inside): bridge.boxes = {rel: {sharp, high, hot, blown?, edges, cut}}
        if (msg.box) { (this.boxAsks = this.boxAsks || []).push({ p: q.p, box: msg.box }); return (this.boxes && this.boxes[q.p]) || { ...m, lead: -0.1, area: msg.box[2] * msg.box[3], centre: [0.5, 0.5], offCentre: 0, edges: [], cut: 0 }; }
        return { v: 1, size: [1536, 1024], frame: m, grid: (this.grids && this.grids[q.p]) || { columns: 2, rows: 1, sharp: [0.8, null] }, focusOn: 'person-1',
                 things: [{ ...m, lead: 0.4, id: 'person-1', kind: 'person', box: [0.25, 0.25, 0.5, 0.5], area: 0.25, centre: [0.5, 0.5], offCentre: 0, edges: [], cut: 0 }]
                   .concat((this.faces && this.faces[q.p]) || []) }; // bridge.faces = {rel: [{id: 'face-1', kind: 'face', box, eyes, ...}]}
      }
      // SetsBridge's signalsQuery: every readable item passes, in order, half of them measured so far.
      case 'signalsQuery': {
        (this.queryAsks = this.queryAsks || []).push(msg);
        if (!(msg.query && typeof msg.query === 'object') || (msg.query.of && msg.query.of === 'nonsense')) return null;
        const items = (msg.items || []).filter(q => q && q.p && this.resolve(q.p));
        const rows = items.slice(0, Math.ceil(items.length / 2)).map(q => ({ path: q.p, of: 'subject', values: { sharp: 0.82 }, focus: 'on', highlights: 'none' }));
        return { rows, passed: rows.length, failed: 0, without: 0, unknown: 0, measured: rows.length, total: items.length };
      }
      case 'ingestStats': return { workers: 4, inFlight: 0, maxInFlight: 4, heads: 0, previews: 0, largestRead: 0, sensorReads: 0, largestSensorRead: 0, opensAfterGone: 0, failures: 0, gone: [...this.gone] };
      case 'setPrefs': this.prefs = msg.prefs; return true;
      case 'reveal': this.revealed.push(msg.path); return true;
      case 'cullCard': return false;
      case 'workingFiles': return 1234;
      // SetsCleanup: the shoot's container caches (a number a test sets) and the `.lumina-bak` files in the opened folders
      // older than this open; free deletes them (the Mac trashes). A root a test marks as a card (`this.cards`) is skipped.
      case 'workingFilesScan': case 'workingFilesFree': {
        const roots = Object.values(this.roots).filter(r => !(this.cards || new Set()).has(r)), baks = [];
        for (const r of roots) for (const n of fs.readdirSync(r)) { const p = path.join(r, n), st = fs.lstatSync(p); if (st.isFile() && n.endsWith('.lumina-bak') && st.mtimeMs < (this.openedAt || 0)) baks.push({ path: p, bytes: st.size }); }
        const caches = +this.cacheBytes || 0, bytes = caches + baks.reduce((a, b) => a + b.bytes, 0);
        if (msg.op === 'workingFilesScan') return { bytes, caches, baks: bytes - caches, n: baks.length, names: baks.map(b => path.basename(b.path)).slice(0, 12) };
        let freed = caches; this.cacheBytes = 0; (this.freed = this.freed || []).push(...baks.map(b => b.path));
        for (const b of baks) { fs.rmSync(b.path); freed += b.bytes; }
        return { freed, failed: 0 };
      }
      case 'removeShoot': delete this.sessions[msg.id]; this.index = this.index.filter(s => s.id !== msg.id); return true;
      case 'reopen': { const s = this.index.find(x => x.id === msg.id); if (!s) return false; this.pending = s.path; this.kick(); return true; }
      case 'reopenCurrent': this.pending = this.current; this.kick(); return true;
      case 'openSettings': this.settingsOpened = msg.what; return true;
      case 'checkAccess': return this.denied == null;
      case 'reopenDenied': return true;
      case 'readSidecars': {
        // Mirrors SetsFileOps.readSidecar: each sidecar as it is on disk now, and the base a write must match.
        const root = this.roots[msg.root]; if (!root) return null;
        return (msg.files || []).map(name => {
          const dest = path.resolve(root, name);
          if (!dest.startsWith(root + path.sep) || !/\.xmp$/i.test(dest)) return { name };
          return { name, text: fs.existsSync(dest) ? utf8(fs.readFileSync(dest)) : null, base: sidecarBase(dest) };   // not UTF-8: no text, still a base
        });
      }
      case 'writeSidecars': {
        // Mirrors SetsFileOps.writeSidecar: into the shoot folder, .xmp only, .lumina-bak first, verify.
        // Handoff's Save to: `dir` writes into that folder instead (PickFiles.writeSidecar, no RAW beside it needed);
        // `ask` is the folder panel, which this stand-in answers with Cancel.
        if (msg.ask) return { aborted: true };
        const root = msg.dir ? msg.dir : this.roots[msg.root]; if (!root) return null;
        // This stand-in writes for real: a folder a test names is one it made, in the temp folder, never a drive or the home folder of whoever runs it.
        if (msg.dir && ![os.tmpdir(), fs.realpathSync(os.tmpdir()), '/tmp', '/private/tmp'].some(t => path.resolve(root).startsWith(t + path.sep))) throw new Error('a test may only write in the temp folder, not ' + root);
        let n = 0, bak = 0; const errors = [];
        for (const f of msg.files) {
          const dest = path.resolve(root, f.name);
          if (!dest.startsWith(root + path.sep) || !/\.xmp$/i.test(dest)) { errors.push({ name: path.basename(f.name), reason: 'refused' }); continue; }
          // No sidecar for a RAW that is no longer beside it (renamed, moved or deleted since the read).
          const stem = path.basename(dest).replace(/\.[^.]+$/, '');
          if (msg.dir) fs.mkdirSync(path.dirname(dest), { recursive: true });
          else if (!fs.readdirSync(path.dirname(dest)).some(n => /\.arw$/i.test(n) && n.replace(/\.[^.]+$/, '') === stem)) { errors.push({ name: stem, reason: 'missing' }); continue; }
          const data = Buffer.from(f.b64, 'base64');
          if (this.beforeSidecar) this.beforeSidecar(dest);            // a test's chance to be the other app, writing at this instant
          // A sidecar that is not UTF-8 text is never replaced, whatever its base (SetsFileOps.sidecarUnreadable).
          if (fs.existsSync(dest) && utf8(fs.readFileSync(dest)) == null) { errors.push({ name: stem, reason: 'unreadable' }); continue; }
          // The file must still be what the merge was based on (SetsFileOps.sidecarBase), else it is left alone.
          if (f.base != null && sidecarBase(dest) !== f.base && !(fs.existsSync(dest) && fs.readFileSync(dest).equals(data))) { errors.push({ name: stem, reason: 'changed on disk' }); continue; }
          if (fs.existsSync(dest)) { if (!fs.existsSync(dest + '.lumina-bak')) { fs.copyFileSync(dest, dest + '.lumina-bak'); bak++; } }
          fs.writeFileSync(dest + '.tmp', data); fs.renameSync(dest + '.tmp', dest);
          if (!fs.readFileSync(dest).equals(data)) errors.push({ name: path.basename(f.name), reason: 'failed' }); else n++;
        }
        return { n, bak, folder: path.basename(root), path: root, errors };
      }
      // Help ▸ Acknowledgements: the app answers with its bundled THIRD-PARTY-NOTICES.txt.
      case 'notices': return 'React 18.3.1 · MIT\n';
      // Settings ▸ Failure report (SetsBridge report / reportNote): the text of this launch's report; Reveal goes the way ⌘R goes.
      case 'report': if (msg.what === 'reveal') { this.revealed.push('<report>'); return true; } return msg.what === 'text' ? this.report.join('\n') + '\n' : null;
      case 'reportNote': {
        if (msg.kind !== 'unreadable' || !msg.name) return false;
        const b = msg.bytes, size = b == null ? null : b < 1024 ? `${b} B` : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`;
        this.reportLine('unreadable', msg.ms, [path.basename(String(msg.name)), size, msg.reason].filter(Boolean).join(' · ')); return true;
      }
      // Esc on "Opening <name>…": the app stops the listing (SetsBridge openCancel).
      case 'openCancel': this.cancels = (this.cancels || 0) + 1; return true;
      // Save's Open in Lightroom (SetsBridge filesOpenInLightroom): the paths asked for, answered as the Mac does when both windows were placed.
      case 'filesOpenInLightroom': (this.lightroom = this.lightroom || []).push(msg.paths); return this.lightroomAnswer || { ok: true, app: 'Adobe Lightroom', side: 'both' };
      default: return null;
    }
  }
}

// A query as plumbing.js must write it (encodeURIComponent): %XX decoded once, a '+' stays a '+'.
// Stricter than SetsSchemeHandler.query (which also reads '+' as a space) on purpose, so a URL built
// with URLSearchParams fails here: a folder named "Shoot 2026" would arrive as "Shoot+2026".
export const strictQuery = u => Object.fromEntries(u.search.slice(1).split('&').filter(Boolean).map(kv => {
  const i = kv.indexOf('='); return [decodeURIComponent(i < 0 ? kv : kv.slice(0, i)), decodeURIComponent(i < 0 ? '' : kv.slice(i + 1))];
}));

// app: plumbing.js + the stand-in bridge (as the app); false: the prototype as designed.
// clockBase: fixed wall clock, as the probe's (ms since epoch). parity: plumbing's test-only sample mode.
export async function open(browser, bridge, { prefs, app = true, size = [1440, 900], scale = 1, clockBase, query = '', parity = false, ready = true, ask = false, askUses = 99, config = null, video = null, debug = false } = {}) {   // video: Playwright's recordVideo ({dir, size}) for evidence recordings
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: scale, reducedMotion: 'no-preference', ...(video ? { recordVideo: video } : {}) });
  const page = await ctx.newPage();
  if (bridge) bridge.page = page;
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await ctx.route(ORIGIN + '/**', async route => {
    const u = new URL(route.request().url()), p = decodeURIComponent(u.pathname.slice(1));
    if (p.startsWith('render/')) {
      // The Edit preview (image path): what lumina://render answers.
      const rel = p.slice(7), q = strictQuery(u);
      if (!bridge || !bridge.resolve(rel)) return route.fulfill({ status: 404, body: 'not in an opened folder' });
      const r = await bridge.render(rel, q);
      return route.fulfill({ status: r.status, body: r.body, contentType: r.contentType || 'text/plain' });
    }
    if (p.startsWith('media/')) {
      if (bridge && bridge.delayMs) await new Promise(r => setTimeout(r, bridge.delayMs));   // a slow card
      const q = strictQuery(u), f = bridge && bridge.resolve(q.p || '');
      const [n] = (q.p || '').split('/');
      if (bridge && bridge.gone.has(n)) return route.fulfill({ status: 410, body: 'card removed' });
      if (!f || !fs.existsSync(f)) return route.fulfill({ status: 404, body: 'not in an opened folder' });
      // No /media/thumb here (no ImageIO stand-in): plumbing makes the tile in the page instead.
      if (p !== 'media/head' && p !== 'media/preview') return route.fulfill({ status: 404, body: 'unknown media' });
      const b = fs.readFileSync(f);
      const body = p === 'media/head' ? b.subarray(0, 262144) : b.subarray(+q.o, +q.o + +q.l);
      return route.fulfill({ status: 200, body, contentType: p === 'media/head' ? 'application/octet-stream' : 'image/jpeg' });
    }
    const file = p.startsWith('vendor/') ? path.join(WEB, p.slice(7)) : path.join(WEB, p);
    if (!fs.existsSync(file)) return route.fulfill({ status: 404 });
    return route.fulfill({ status: 200, body: fs.readFileSync(file), contentType: file.endsWith('.html') ? 'text/html' : 'text/javascript' });
  });
  await ctx.route(/^https?:\/\/(?!lumina\.test)/, r => r.abort());
  if (clockBase) await page.addInitScript(`(() => { const R = Date, t0 = R.now(), b = ${clockBase}; const now = () => b + (R.now() - t0);
    class D extends R { constructor(...a) { if (a.length === 0) super(now()); else super(...a); } static now() { return now(); } } window.Date = D; })();`);
  await page.addInitScript(`window.__resources=Object.assign(window.__resources||{},${JSON.stringify(VENDOR)});`);
  // Pick's ask line: what SetsPage.askScript sets in a Debug build. The page then loads lumina-ask.js itself.
  if (ask) await page.addInitScript('window.luminaAsk = true;');
  // the ask line shows more as it is used (askLvl): tests see all of it unless they ask for a newcomer's line (askUses: 0)
  if (ask && askUses != null) await page.addInitScript(`try{ if(localStorage.getItem('lumina-ask-uses')==null) localStorage.setItem('lumina-ask-uses','${askUses}'); }catch(_){}`);
  if (app) {
    await page.exposeFunction('__nativeCall', msg => bridge.handle(msg));
    await page.addInitScript(`window.__luminaConfig=${JSON.stringify(Object.assign({ debug, prefs: prefs || null, parity, nearLimit: 0.35 }, config || {}))};`);
    await page.addInitScript(`window.webkit={messageHandlers:{lumina:{postMessage:m=>window.__nativeCall(m)}}};`);
    await page.addInitScript(fs.readFileSync(path.join(WEB, 'plumbing.js'), 'utf8'));
  }
  await page.goto(ORIGIN + '/' + encodeURIComponent(PAGE) + (query ? '?' + query : ''));
  if (ready) await page.waitForFunction(app ? () => window.__lumina && __lumina.logic() && __lumina.logic().__luminaPlumbed
    : () => document.querySelector('[data-screen-label]') && window.luminaState, null, { timeout: 30000 });
  return { ctx, page, errors };
}

// The page's logic (as probe.js finds it), for either mode.
export const LOGIC = `(() => { for (const el of document.querySelectorAll('[data-screen-label], body *')) { const k = Object.keys(el).find(x => x.startsWith('__reactFiber$')); if (!k) continue;
  for (let f = el[k]; f; f = f.return) { const sn = f.stateNode; if (sn && sn.logic && typeof sn.logic.onKey === 'function' && sn.logic.state && 'view' in sn.logic.state) return sn.logic; } } return null; })`;
