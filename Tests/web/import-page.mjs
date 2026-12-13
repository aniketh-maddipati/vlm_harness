// The Import page (owner 2026-12-12 / 13): every folder and card is one small tile with its place, photos and clips together and
// counted apart; a count opens its side, a tile with both asks; AirDrops fly to the folder of their day; a button adds more. Names
// and counts first, pictures after, then dates, and no photo is read until a side is opened. The Mac's half is ImportShelf,
// ImportFacts and AirdropSort (their own tests); this is the page's, against a Node stand-in.
//   node Tests/web/import-page.mjs          (SHOTS=<dir> saves screenshots)
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, open, LOGIC, deadline, Bridge, makeJpegs, makeShoot, list } from './lib.mjs';

deadline('import-page.mjs', +process.env.LUMINA_WEB_LIMIT || 180);
const fails = [];
const ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (x !== undefined && !c ? '  ' + JSON.stringify(x).slice(0, 500) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-import-')), jpegs = await makeJpegs(browser, 12);
const at = n => path.join(tmp, n), put = (d, ns) => { fs.mkdirSync(at(d), { recursive: true }); ns.forEach(n => fs.writeFileSync(path.join(at(d), n), 'x')); };
const clips = n => Array.from({ length: n }, (_, i) => `C${String(i + 1).padStart(4, '0')}.MP4`);
for (const d of ['Kyoto', 'Untitled', 'Princeton', 'East River', 'Late']) makeShoot(at(d), jpegs);
put('Kyoto', clips(9)); put('Car cam', clips(6)); put('Notes', ['a.txt']); put('Locked', ['b.txt']); for (let i = 0; i < 34; i++) makeShoot(at('Day ' + (i + 1)), jpegs.slice(0, 6)); makeShoot(at('Downloads'), jpegs);
const PICS = jpegs.map(b => 'data:image/jpeg;base64,' + b.toString('base64')), isClip = n => /\.(mp4|mov)$/i.test(n);

class B extends Bridge {
  constructor(d) { super(d); this.shelfL = []; this.drops = []; this.sides = []; this.ops = []; this.out = new Set(); this.denied_ = new Set(); this.slow = 0; this.waitCard = null; this.fake = {}; this.off = {}; this.air = []; this.guests = 0; this.runs = {}; }
  // n AirDropped photos, sorted to a source or left with the phone
  airdrop(run, n, to, maybe) { const L = list(at('Downloads')).files.map(f => f.rel.split('/').pop()).filter(x => !this.air.some(a => a.name === x)).slice(0, n); L.forEach(name => this.air.push({ name, to, maybe: maybe || [], new: 1, run })); this.runs[run] = L.map(name => [name, to]); return L; }
  in(id) { return this.air.filter(a => a.to === id); }
  withAir(id, r) { const A = this.in(id); return { ...r, photos: r.photos + A.length, new: A.filter(a => a.new).length, pics: A.map(a => 'air:' + a.name).concat(r.pics), air: Object.fromEntries(A.map(a => ['air:' + a.name, { new: !!a.new, maybe: a.maybe }])) }; }
  on(...L) { L.forEach(n => this.shelfL.some(s => s.id === n) || this.shelfL.push({ id: n, name: n === 'Untitled' ? 'Untitled' : n })); return this; }
  survey(id) { const L = list(at(id)), cut = L.name.length + 1; const f = L.files.map(x => x.rel.slice(cut)), v = L.others.filter(isClip).map(x => x.slice(cut)), k = this.fake[id]; return { photos: k ? k[0] : f.length, clips: k ? k[1] : v.length, pics: f.slice(0, 24), vids: v.slice(0, k ? k[1] : 12) }; }
  async handle(m) {
    this.ops.push(m.op === 'shelf' ? 'shelf:' + m.act : m.op);
    if (m.op === 'sideClips') { this.sides.push(m); return true; }
    if (m.op === 'closeShoot') { this.current = null; return true; }
    if (m.op === 'folderBeside') return { no: true };
    if (m.op === 'shelf') { const s = this.shelfL.find(x => x.id === m.id);
      switch (m.act) {
        case 'list': return { sources: this.shelfL.map(x => ({ id: x.id, name: x.name, card: x.name === 'Untitled', kind: x.name === 'Untitled' ? 'card' : x.name === 'Car cam' ? 'drive' : 'system', volume: 'T7', there: !this.out.has(x.id), photos: x.photos == null ? null : x.photos + this.in(x.id).length, clips: x.clips ?? null, new: this.in(x.id).filter(a => a.new).length })).concat(this.in('phone').length ? [{ id: 'phone', name: 'iPhone', card: false, kind: 'phone', there: true, photos: this.in('phone').length, clips: 0, new: this.in('phone').filter(a => a.new).length }] : []), card: this.waitCard, guests: this.guests };
        case 'facts': return m.id === 'Kyoto' ? { from: '2025-03-28', to: '2025-04-12', days: 9, cams: ['ILCE-7M3'] } : { from: '2026-10-09', to: '2026-10-12', days: 4, cams: ['iPhone 16 Pro'] };
        case 'seen': this.in(m.id).forEach(a => { a.new = 0; }); return true;
        case 'assign': this.assigned = m; m.names.forEach(n => { const a = this.air.find(a => 'air:' + a.name === n); a.to = m.id; a.maybe = []; }); return true;
        case 'airUndo': this.runs[m.run].forEach(([n]) => { this.air.find(a => a.name === n).to = 'phone'; }); return true;
        case 'airRedo': this.runs[m.run].forEach(([n, to]) => { this.air.find(a => a.name === n).to = to; }); return true;
        case 'letIn': this.guests = 0; return ['iPhone 12']; case 'shutOut': this.guests = 3; return true;
        case 'arrivals': { const A = this.air.filter(a => m.ids.includes(a.to) && !(m.have || []).includes(a.name)); this.arrived = { m, n: A.length }; if (!A.length) return null; const d = at('Downloads'), L = list(d), cut = L.name.length + 1, keep = f => A.some(a => a.name === f.rel.slice(cut)); if (m.alone) { const o = await super.handle({ op: 'openFolder', path: d }) || L; return { ...o, files: o.files.filter(f => A.some(a => f.rel.endsWith('/' + a.name))), names: A.map(a => a.name), source: 'iPhone' }; } const root = path.basename(this.current); this.roots[root + '/+iPhone'] = d; return { ...L, name: root, files: L.files.filter(keep).map(f => ({ ...f, rel: root + '/+iPhone/' + f.rel.slice(cut) })), xmp: [], others: [], add: true, source: 'iPhone', names: A.map(a => a.name) }; }
        case 'take': { const L = this.drops.map(d => path.basename(d)); this.drops = []; this.on(...L); return L; }
        case 'panel': this.on('Late'); return ['Late'];
        case 'card': this.waitCard = null; this.on('Untitled'); return 'Untitled';
        case 'look': if (m.id === 'phone') return this.withAir('phone', { photos: 0, clips: 0, pics: [], vids: [] }); if (this.slow) await new Promise(r => setTimeout(r, this.slow)); if (this.denied_.has(m.id)) return { why: 'denied' }; { const r = this.survey(m.id); s.photos = r.photos; s.clips = r.clips; return this.withAir(m.id, r); }
        case 'pic': { const i = (parseInt((m.rel.match(/\d+/g) || [0]).pop(), 10) || 0) % 12; return { u: PICS[i], a: isClip(m.rel) ? 16 / 9 : 1.5, day: '2026-10-' + String(9 + i % 4).padStart(2, '0') }; }
        case 'remove': this.off[m.id] = s; this.shelfL = this.shelfL.filter(x => x !== s); return true;
        case 'restore': if (this.off[m.id]) this.shelfL.push(this.off[m.id]); return true;
        case 'order': this.ordered = m.ids; this.shelfL.sort((a, b) => m.ids.indexOf(a.id) - m.ids.indexOf(b.id)); return true;
        case 'cover': this.covered = m; return true;
        case 'open': this.opened = m; if (m.video) return m.ids.length; this.drops = m.ids.map(at); return m.ids.length; } }
    if (m.op === 'openFolder' && m.drop) { const d = this.drops.shift(); if (!d) return null; if (!m.add) { this.pending = d; return super.handle(m); }
      const L = list(d), root = path.basename(this.current), cut = L.name.length + 1, u = r => root + '/+' + path.basename(d) + '/' + r.slice(cut); this.roots[root + '/+' + path.basename(d)] = d;
      return { ...L, name: root, files: L.files.map(f => ({ ...f, rel: u(f.rel) })), xmp: [], others: L.others.map(u), add: true, source: path.basename(d) }; }
    return super.handle(m);
  }
  resolve(rel) { const m = /^([^/]+\/\+[^/]+)\/(.+)$/.exec(rel); return m && this.roots[m[1]] ? path.join(this.roots[m[1]], m[2]) : super.resolve(rel); }
}
const bridge = new B(tmp), A = await open(browser, bridge, { app: true, size: [1440, 900] }), page = A.page, wait = ms => page.waitForTimeout(ms);
await page.addInitScript(`try{ localStorage.setItem('lumina-v4-toured','1'); localStorage.setItem('lumina-land-seen','1'); }catch(_){}
  window.luminaSwitch = { shared: true, shelf: true, current: 'photos', go: (to, ask) => { (window.__went = window.__went || []).push(to); } };`);
const L = (f, a) => page.evaluate(f, a), shot = n => process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, n + '.png') }) : null;
const st = () => L(() => { const s = LuminaImport.state(); delete s.frames; return s; }), still = async () => { await page.waitForFunction(() => !LuminaImport.state().moving, null, { timeout: 8000 }); };
const fresh = async () => { await page.reload(); await page.waitForFunction(() => window.__lumina && __lumina.logic() && __lumina.logic().__luminaPlumbed, null, { timeout: 30000 }); await L(`window.__l = ${LOGIC}`); bridge.ops = []; bridge.sides = []; };
const pics = () => page.waitForFunction(() => { const s = LuminaImport.state(); return s.t.every(t => t.got >= Math.min(1, t.shown)); }, null, { timeout: 8000 }).then(() => wait(500)).then(still);
const box = id => L(id => { const r = document.querySelector(`.li-t[data-id="${id}"]`).getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; }, id);
const go = n => page.waitForFunction(n => LuminaImport.state().t.length === n, n, { timeout: 12000 });
const READS = ['prefetch', 'signals', 'signalsQuery', 'tags', 'shootOpened', 'facesFill', 'near', 'openFolder'], read = () => bridge.ops.filter(o => READS.includes(o));

// ——— empty, then folders dropped
await fresh();
await fresh(); await page.waitForSelector('[data-lumina="import"] .li-add');
ok(await L(() => document.querySelector('.li-hello').classList.contains('on') && !document.querySelector('[data-lumina="open-folder"]')), 'nothing yet: the new page, one line and the bar'); await shot('1-empty');
bridge.drops = [at('Kyoto'), at('Princeton')]; await L(() => __lumina.dropped(2)); await go(2); await pics();
let s = await st();
ok(s.t.map(t => [t.name, t.n, t.v].join(' ')).join() === 'Kyoto 12 9,Princeton 12 0', 'two folders dropped: one tile each, photos and clips counted apart', s.t); const k0 = await box('Kyoto'); ok(s.t[0].clipsShown > 0 && s.t[0].shown > s.t[0].clipsShown, 'a folder with both shows both', s.t[0]);
ok(!read().length && await L(() => !(__l().real || []).length && __l().state.view === 'import'), 'nothing is read or opened by adding', read()); await shot('2-two');

// ——— the add button: near the middle, under the tiles; it answers the hand, and new tiles come out of it
const add = () => L(() => { const a = LuminaImport.state().add; a.y += document.querySelector('[data-lumina="import"]').getBoundingClientRect().y; return a; }), mid = async () => { const a = await add(), k = await box('Kyoto'); return { a, under: a.y - a.h / 2 - (k.y + k.h) }; };
let m1 = await mid(); ok(m1.a.y > 300 && m1.a.y < 560 && m1.under > 30, 'the add button rests just under the tiles, near the middle of the window', m1);
await page.mouse.move(800, m1.a.y + 10); await still(); let h1 = await add(); ok(h1.open === 1 && h1.w > m1.a.w && h1.h > m1.a.h && /Add folder/.test(await L(() => document.querySelector('.li-say').textContent)), 'under the pointer it grows and says what it does', h1); await shot('2a-hover'); ok(await L(() => +document.querySelector('.li-edge rect').style.opacity > 0.9 && +document.querySelector('.li-rule').style.opacity < 0.1), 'the line opens into the box');
await page.mouse.move(1400, 80); await still(); const h2 = await add(); ok(h2.open === 0 && h2.w === m1.a.w, 'and goes back', h2); ok(await L(() => +document.querySelector('.li-edge rect').style.opacity < 0.05 && +document.querySelector('.li-rule').style.opacity > 0.9), 'at rest it is a thin line with a plus');
await L(() => LuminaImport.take(true)); await still(); const h3 = await add(); ok(h3.take && h3.w > m1.a.w + 40 && /Drop to add/.test(await L(() => document.querySelector('.li-say').textContent)), 'a folder dragged over: it opens wide', h3); await shot('2b-drag'); await L(() => LuminaImport.take(false)); await still();

// ——— more come: nothing moves
bridge.on('Untitled', 'East River', 'Car cam'); await L(() => { window.__born = []; const o = new MutationObserver(R => R.forEach(r => r.addedNodes.forEach(n => { if (n.classList && n.classList.contains('li-t')) requestAnimationFrame(() => requestAnimationFrame(() => { const b = n.getBoundingClientRect(); __born.push([n.dataset.id, Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2), Math.round(b.width)]); })); }))); o.observe(document.querySelector('[data-lumina="import"]'), { childList: true }); });
await L(() => __lumina.shelfChanged()); await page.waitForFunction(() => LuminaImport.state().t.length === 5); if (process.env.SHOTS) { await wait(90); await shot('2c-flying'); } await pics();
const born = await L(() => __born); ok(born.length === 3 && born.every(b => b[3] < 260), 'new tiles come out of the button', [born, m1.a.y]);
const m2 = await add(); ok(Math.abs(m2.y - m1.a.y) < 2, 'the same row: the button stays where it was', m2);
ok(JSON.stringify(await box('Kyoto')) === JSON.stringify(k0), 'a new source takes the next free place: the others keep their size and place', [k0, await box('Kyoto')]);
await page.waitForFunction(() => LuminaImport.state().t.every(t => t.facts)); const say = id => L(id => { const t = document.querySelector(`.li-t[data-id="${id}"]`); return { when: t.querySelector('.wh').textContent, title: t.title, aria: t.getAttribute('aria-label') }; }, id), k1 = await say('Kyoto');
ok(/^Mar 28 – Apr 12 ’25$/.test(k1.when) && /9 days/.test(k1.title) && /a7 III/.test(k1.title) && (await say('Untitled')).when === 'Oct 9–12', 'the days come from the files: the range, the year when it is not this one, days and cameras on hover', k1);
s = await st(); ok(s.t.map(t => t.kind).join() === 'system,system,card,system,drive' && /SD card/.test((await say('Untitled')).aria) && /Drive T7/.test((await say('Car cam')).aria), 'what each is stored on: this Mac, an SD card, a drive', [s.t.map(t => t.kind), await say('Car cam')]);
const inBox = await L(() => [...document.querySelectorAll('.li-p')].filter(e => e.style.display !== 'none' && +e.style.opacity > 0.5).map(e => { const r = e.getBoundingClientRect(); return r.width / r.height; })); ok(inBox.length > 8 && inBox.every(a => a > 0.5 && a < 3.4), 'pictures fill the tiles, none a sliver', inBox.filter(a => a <= 0.5 || a >= 3.4)); await shot('3-five');

// ——— hands: pick, ⌘A, shift, names, sizes
await page.click('.li-t[data-id="Princeton"] .li-n', { force: true, position: { x: 20, y: 15 } }); ok((await st()).sel.join() === 'Princeton', 'a click picks one');
ok(/^12 of 48$/.test(await L(() => document.querySelector('.li-tt.p b').textContent)), 'the total says what is picked', await L(() => document.querySelector('.li-tt.p b').textContent));
await page.keyboard.press('Meta+a'); ok((await st()).sel.length === 5, '⌘A picks everything'); await page.keyboard.press('Escape'); ok(!(await st()).sel.length, 'esc lets go');
await page.keyboard.type('east'); ok((await st()).sel.join() === 'East River', 'typing a name goes to it'); await wait(950);
await page.keyboard.press('ArrowRight'); ok((await st()).sel.join() === 'Car cam', '→ goes to the next', (await st()).sel);
const c0 = (await st()).cols; await page.keyboard.press('='); await page.keyboard.press('='); await still(); const c1 = (await st()).cols; await page.keyboard.press('0'); await still(); ok(c0 === 7 && c1 < c0 && (await st()).cols === c0, 'seven across at this size; = makes larger tiles, 0 puts it back', [c0, c1]);
await page.keyboard.press('-'); await still(); const small = (await st()).size; await page.reload(); await page.waitForFunction(() => window.LuminaImport && LuminaImport.state().t.length === 5, null, { timeout: 30000 }); await L(`window.__l = ${LOGIC}`); ok(Math.abs((await st()).size - small) < 2, 'the size set by hand is kept'); await page.keyboard.press('0'); await pics();

// ——— take one off, put it back
await page.keyboard.press('Escape'); await page.keyboard.type('princ'); await page.keyboard.press('Backspace'); await still(); ok((await st()).t.map(t => t.id).join() === 'Kyoto,Untitled,East River,Car cam' && fs.existsSync(at('Princeton')), '⌫ takes a folder off the page, the disk keeps it', (await st()).t);
ok(await L(() => document.querySelector('.li-undo').classList.contains('on')), 'Undo shows in the bar'); await page.keyboard.press('Meta+z'); await go(5); ok((await st()).t.map(t => t.id).join() === 'Kyoto,Princeton,Untitled,East River,Car cam', '⌘Z puts it back where it was', (await st()).t); await pics();

// ——— drag: a tile to another place, a small picture onto the large one
let a = await box('East River'), b = await box('Kyoto'); await page.mouse.move(a.x + 40, a.y + 15); await page.mouse.down(); await page.mouse.move(a.x + 80, a.y - 60, { steps: 6 }); await page.mouse.move(b.x + 60, b.y + 60, { steps: 8 }); await page.mouse.up(); await still();
ok((await st()).t[0].id === 'East River' && bridge.ordered[0] === 'East River', 'a tile dragged takes that place, and the Mac keeps the order', [(await st()).t.map(t => t.id), bridge.ordered]); await page.keyboard.press('Meta+z'); await still(); ok((await st()).t[0].id === 'Kyoto', '⌘Z: the order as it was');
const P = await L(() => { const t = document.querySelector('.li-t[data-id="Kyoto"]').getBoundingClientRect(); return [...document.querySelectorAll('.li-p:not(.v)')].filter(e => e.style.display !== 'none' && +e.style.opacity > 0.5).map(e => ({ r: e.getBoundingClientRect(), u: e.style.backgroundImage })).filter(o => o.r.x >= t.x - 2 && o.r.right <= t.right + 2 && o.r.y >= t.y && o.r.bottom <= t.bottom + 2).sort((x, y) => Math.round((y.r.width * y.r.height - x.r.width * x.r.height) / 200) || x.r.x + x.r.y - y.r.x - y.r.y).map(o => ({ x: o.r.x + o.r.width / 2, y: o.r.y + o.r.height / 2 })); });
await page.mouse.move(P[P.length - 1].x, P[P.length - 1].y); await page.mouse.down(); await page.mouse.move(P[P.length - 1].x - 20, P[P.length - 1].y, { steps: 4 }); await page.mouse.move(P[0].x, P[0].y, { steps: 8 }); await page.mouse.up(); await still(); ok(bridge.covered && bridge.covered.id === 'Kyoto' && bridge.covered.side === 'photos' && !!bridge.covered.rel, 'a small picture dropped on the large one takes its place, and is kept', bridge.covered);

// ——— a card: waits for a click, goes, comes back
bridge.shelfL = bridge.shelfL.filter(x => x.id !== 'Untitled'); bridge.waitCard = 'Untitled'; await L(() => __lumina.shelfChanged()); await page.waitForSelector('.li-t.ask'); ok(/Click to let Lumina in/.test(await L(() => document.querySelector('.li-t.ask').innerText)), 'a card never seen says what to do'); await still(); await page.click('.li-t.ask', { force: true, position: { x: 30, y: 15 } }); await page.waitForFunction(() => LuminaImport.state().t.some(t => t.id === 'Untitled')); await pics(); ok(!await page.$('.li-t.ask'), 'one click and it is a tile like the others');
const u0 = await box('Untitled'); bridge.out.add('Untitled'); await L(() => __lumina.shelfChanged()); await page.waitForSelector('.li-t.off[data-id="Untitled"]'); ok(JSON.stringify(await box('Untitled')) === JSON.stringify(u0) && (await st()).t.find(t => t.id === 'Untitled').n === 12, 'a card pulled greys where it is, with its count'); await shot('4-pulled');
await page.keyboard.press('Escape'); await page.keyboard.type('unti'); await page.keyboard.press('Enter'); await wait(200); ok(/plug it back in/i.test(await L(() => (document.querySelector('[data-lumina="import-note"]') || {}).textContent || '')) && !bridge.opened, 'opening it says to plug it in'); bridge.out.clear(); await L(() => __lumina.shelfChanged()); await page.waitForFunction(() => !document.querySelector('.li-t.off')); ok(true, 'back in: lit again');

// ——— odd ones
bridge.on('Notes', 'Locked'); bridge.denied_.add('Locked'); await L(() => __lumina.shelfChanged()); await wait(500); ok(/No photos or video/.test(await L(() => document.querySelector('.li-t[data-id="Notes"]').innerText)) && /won.t let Lumina/.test(await L(() => document.querySelector('.li-t[data-id="Locked"]').innerText)), 'a folder with nothing in it, and one macOS refuses, say so');
bridge.shelfL = bridge.shelfL.filter(x => !['Notes', 'Locked'].includes(x.id)); await L(() => __lumina.shelfChanged()); await go(5); await wait(300);

// ——— both in one folder: the count is the way in, Enter asks
const bar = id => page.locator(`.li-c[data-id="${id}"]`), hover = async id => { const b = await box(id); await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2); await still(); };
await hover('Kyoto'); await wait(300); const hb = await L(() => [...document.querySelectorAll('.li-c[data-id="Kyoto"] button')].map(b => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })); ok(hb.length === 2 && hb[0][0] + hb[1][0] >= k0.w - 2 && hb.every(b => b[1] >= 36), 'under the pointer the two counts grow across the tile', hb); await shot('5-choice-hover');
await page.keyboard.press('Escape'); await page.keyboard.type('kyo'); await page.keyboard.press('Enter'); await wait(250); s = await st(); ok(s.ask && s.ask.id === 'Kyoto' && s.ask.side === 'photos' && !bridge.opened, '⏎ on a folder with both asks: photos or video', s.ask); await shot('5-choice'); await page.keyboard.press('ArrowRight'); ok((await st()).ask.side === 'video', '→ video'); await page.keyboard.press('Escape'); ok(!(await st()).ask && (await st()).sel.join() === 'Kyoto', 'esc: not now, still picked');
await page.keyboard.press('Enter'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter'); await wait(250); ok(bridge.opened && bridge.opened.video === true && bridge.opened.ids.join() === 'Kyoto', 'video chosen: its clips go to Video', bridge.opened);
bridge.opened = null; await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await hover('Kyoto'); await bar('Kyoto').locator('button.v').click(); await wait(250); ok(bridge.opened && bridge.opened.video === true && bridge.opened.ids.join() === 'Kyoto', 'a click on the clip count goes straight there', bridge.opened); bridge.opened = null;

// ——— AirDrop: the button fills, the photos fly to the folder of their day, one ⌘Z takes them back to the phone
await page.mouse.move(700, 80); const N = id => st().then(s => (s.t.find(t => t.id === id) || { n: 0, new: 0 })); bridge.airdrop(1, 5, 'East River'); await L(() => __lumina.shelfAirdrop({ n: 5, jpeg: 2, run: 1 })); await page.waitForFunction(() => LuminaImport.state().t.find(t => t.id === 'East River').n === 17); s = await st(); ok(s.add.air === 5 && /5 from iPhone/.test(await L(() => document.querySelector('.li-say').textContent)), 'the add button fills and counts them', s.add); ok(/2 JPEGs arrived/.test(await L(() => (document.querySelector('[data-lumina="import-note"]') || {}).textContent || '')), 'JPEGs are said, not lost quietly'); if (process.env.SHOTS) { await wait(120); await shot('5a-flying'); } await pics(); ok((await N('East River')).new === 5 && await L(() => document.querySelector('.li-t[data-id="East River"] .li-new').textContent) === '+5', 'sorted by itself: +5 on the folder of that day'); await shot('5b-sorted');
await page.hover('.li-t[data-id="East River"] .li-new', { force: true }); await still(); s = await N('East River'); ok(s.rels.length > 1 && s.rels.every(r => r.startsWith('air:')), 'pointing at +5 shows only those', s.rels); await page.mouse.move(700, 80); await still();
await page.keyboard.press('Meta+z'); await go(6); s = await st(); ok(s.t.find(t => t.id === 'East River').n === 12 && s.t[5].id === 'phone' && s.t[5].n === 5, '⌘Z: the whole AirDrop back to the phone tile', s.t); await page.keyboard.press('Meta+Shift+z'); await go(5); await page.waitForFunction(() => LuminaImport.state().t.find(t => t.id === 'East River').n === 17); ok(true, '⇧⌘Z: sorted again');
await page.click('.li-t[data-id="East River"] .li-n', { force: true, position: { x: 30, y: 12 } }); ok((await N('East River')).new === 0, 'looked at: the mark goes');
bridge.airdrop(2, 2, 'phone', ['Princeton', 'Untitled']); await L(() => __lumina.shelfAirdrop({ n: 2, run: 2 })); await go(6); await wait(1800); await pics(); const un = await L(() => [...document.querySelectorAll('.li-p.unsure')].map(e => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })); ok(un.length === 2, 'a day two folders share: both stay with the phone, outlined', un); const to = await box('Princeton'); await page.mouse.move(un[1].x, un[1].y); await page.mouse.down(); await page.mouse.move(un[1].x - 20, un[1].y, { steps: 4 }); ok(await L(() => [...document.querySelectorAll('.li-t.cand')].map(e => e.dataset.id).sort().join()) === 'Princeton,Untitled', 'picked up, the folders it could belong to light up'); await page.mouse.move(to.x + 60, to.y + 70, { steps: 8 }); await shot('5c-drag'); await page.mouse.up(); await page.waitForFunction(() => LuminaImport.state().t.find(t => t.id === 'Princeton').n === 13); ok(bridge.assigned.id === 'Princeton' && bridge.assigned.names.length === 1, 'dropped on one, it is its'); await page.keyboard.press('Meta+z'); await page.waitForFunction(() => LuminaImport.state().t.find(t => t.id === 'Princeton').n === 12); ok(true, '⌘Z: back with the phone');
bridge.guests = 3; await L(() => __lumina.shelfAirdrop({ n: 0 })); await page.waitForSelector('.li-guest:not(.none)'); ok(/3 from a phone Lumina doesn’t know/.test(await L(() => document.querySelector('.li-guest').title)), 'a phone not known is a small mark'); await page.click('.li-guest'); await page.waitForSelector('.li-guest.none', { state: 'attached' }); ok(true, 'a click lets it in'); await page.keyboard.press('Meta+z'); await page.waitForSelector('.li-guest:not(.none)'); ok(true, '⌘Z: out again'); bridge.guests = 0;

// ——— Sort and Video
await fresh(); await page.waitForFunction(() => LuminaImport.state().t.length === 6 && LuminaImport.state().t.every(t => t.got)); await pics(); await page.keyboard.type('princ'); await page.keyboard.press('Enter'); await page.waitForFunction(() => __l().state.view === 'cull' && (__l().real || []).length === 12 && !__l().state.realLoad, null, { timeout: 20000 }); ok(bridge.opened.ids.join() === 'Princeton', '⏎ sorts what is picked');
await page.keyboard.press('Meta+1'); await page.waitForFunction(() => window.LuminaImport.on && LuminaImport.state().t.length === 6); await page.keyboard.press('Escape'); await wait(150); ok(await L(() => __l().state.view) === 'cull', 'esc goes back to the photos as they were'); await page.keyboard.press('Meta+1'); await page.waitForFunction(() => window.LuminaImport.on && LuminaImport.state().t.length === 6); await wait(300); bridge.ops = []; await page.keyboard.type('princ'); await page.keyboard.press('Meta+2'); await wait(300); ok(await L(() => __l().state.view) === 'cull' && !read().length, 'the same folder again: back to it, nothing read twice', read());
await page.keyboard.press('Meta+1'); await page.waitForFunction(() => window.LuminaImport.on && LuminaImport.state().t.length === 6); await wait(300); await page.keyboard.press('Meta+2'); await page.waitForFunction(() => (__l().real || []).length === 55 && !__l().state.realLoad, null, { timeout: 25000 }).catch(() => {}); ok(await L(() => __l().real.length) === 55 && await L(() => __l().state.view) === 'cull', 'nothing picked: Sort takes every folder and the AirDrops, as one shoot, joining what was open', await L(() => __l().real.length));
await page.keyboard.press('Meta+1'); await page.waitForFunction(() => window.LuminaImport.on && LuminaImport.state().t.length === 6); await wait(300); await page.click('[data-l="cut"]'); await wait(200); ok(bridge.opened.video === true && bridge.opened.ids.sort().join() === 'Car cam,Kyoto', 'the video total opens every clip folder in Video', bridge.opened);
bridge.opened = null; await page.click('[data-lumina="side-video"]'); await wait(200); ok(bridge.opened && bridge.opened.video === true, 'so does the Video side of the switch');
await page.keyboard.press('Meta+o'); await page.waitForFunction(() => LuminaImport.state().t.some(t => t.id === 'Late')); ok(await L(() => __l().state.view) === 'import', '⌘O adds a folder and stays here');

// ——— many, and narrow
bridge.on(...Array.from({ length: 34 }, (_, i) => 'Day ' + (i + 1))); await L(() => __lumina.shelfChanged()); await go(41); await wait(700); ok(await L(() => document.querySelector('.li-dock').classList.contains('more')), 'more below: the bar fades what is under it'); await page.mouse.move(500, 500); for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 160); await wait(16); } await still(); const fr = await L(() => LuminaImport.state().frames.slice(-60).sort((a, b) => a - b)); ok((await st()).scroll > 300, 'forty-one sources scroll'); const low = await add(); ok(Math.abs(low.y - 848) < 2, 'a full page: the button is down at the edge', low); console.log('     frame p95 ' + fr[Math.floor(fr.length * 0.95)].toFixed(1) + ' ms'); ok(await L(() => !document.querySelector('.li-dock').classList.contains('more')), 'at the end it does not'); await shot('6-many');
ok(await L(() => document.querySelectorAll('.li-p').length) === await L(() => LuminaImport.state().pics), 'no picture is left behind by a tile that changed'); await page.setViewportSize({ width: 820, height: 640 }); await wait(400); await still(); console.log('     ' + JSON.stringify(await L(() => [document.querySelector('[data-lumina="import"]').scrollWidth, [...document.querySelectorAll('[data-lumina="import"] *')].filter(e => e.getBoundingClientRect().right > 821).map(e => e.className + ' ' + (e.dataset.id || '') + Math.round(e.getBoundingClientRect().right)).slice(0, 5),0]))); ok(await L(() => document.querySelector('[data-lumina="import"]').scrollWidth <= 820) && (await st()).cols === 4, 'a narrow window: four across', (await st()).cols); await shot('7-narrow');
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok'); process.exit(fails.length ? 1 : 0);
