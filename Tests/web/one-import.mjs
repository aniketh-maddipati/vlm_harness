// One Import for photos and video (owner 2026-12-11: "we should have one import … then intelligently separate video from photo.
// dont cache unless i start working on either"). Photos' Open is the page for both: a folder of photos opens here, a folder of
// clips goes to Video, and one with both shows two doors with nothing read until one is chosen. Video has none.
// The window's half is SetsWindowController (sideClips, importPage); this is the pages' half against a Node stand-in.
//   node Tests/web/one-import.mjs          (SHOTS=<dir> saves screenshots)
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, open, LOGIC, deadline, Bridge, makeJpegs, makeShoot, ORIGIN, list } from './lib.mjs';

deadline('one-import.mjs', +process.env.LUMINA_WEB_LIMIT || 180);
const fails = [];
const ok = (c, m, x) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (x !== undefined && !c ? '  ' + JSON.stringify(x).slice(0, 400) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-one-')), jpegs = await makeJpegs(browser, 12);
const at = n => path.join(tmp, n), put = (d, ns) => { fs.mkdirSync(at(d), { recursive: true }); ns.forEach(n => fs.writeFileSync(path.join(at(d), n), 'x')); };
const clips = n => Array.from({ length: n }, (_, i) => `C${String(i + 1).padStart(4, '0')}.MP4`);
for (const d of ['Both', 'Photos', 'Stray', 'Day2', 'Live']) makeShoot(at(d), jpegs);
put('Both', clips(5)); put('Stray', clips(1)); put('Clips', [...clips(4), 'C0001M01.XML', '._C0002.MP4']); put('Day2', clips(3));
list(at('Live')).files.forEach(f => fs.writeFileSync(path.join(tmp, f.rel).replace(/\.\w+$/, '.MOV'), 'x'));

class B extends Bridge {
  constructor(d) { super(d); this.sides = []; this.ops = []; this.drops = []; }
  async handle(m) {
    this.ops.push(m.op);
    if (m.op === 'sideClips') { this.sides.push(m); return true; }
    if (m.op === 'closeShoot') { this.current = null; return true; }
    if (m.op === 'openFolder' && m.drop) {
      const d = this.drops.shift(); if (!d) return null;
      if (!m.add) { this.pending = d; return super.handle(m); }
      const L = list(d), root = path.basename(this.current), cut = L.name.length + 1, u = r => root + '/+' + path.basename(d) + '/' + r.slice(cut);
      return { ...L, name: root, files: L.files.map(f => ({ ...f, rel: u(f.rel) })), xmp: [], others: L.others.map(u), add: true, source: path.basename(d) };
    }
    return super.handle(m);
  }
}
const bridge = new B(tmp), A = await open(browser, bridge, { app: true, size: [1280, 800] }), page = A.page, wait = ms => page.waitForTimeout(ms);
await page.addInitScript(`try{ localStorage.setItem('lumina-v4-toured','1'); localStorage.setItem('lumina-land-seen','1'); }catch(_){}
  window.luminaSwitch = { shared: true, current: /Lumina Skim /.test(decodeURIComponent(location.pathname)) ? 'video' : 'photos', go: (to, ask) => { (window.__went = window.__went || []).push(ask ? to + '+ask' : to); } };`);
const L = (f, a) => page.evaluate(f, a), shot = n => process.env.SHOTS ? page.screenshot({ path: path.join(process.env.SHOTS, n + '.png') }) : null;
const fresh = async () => { await page.reload(); await page.waitForFunction(() => window.__lumina && __lumina.logic() && __lumina.logic().__luminaPlumbed, null, { timeout: 30000 }); await page.evaluate(`window.__l = ${LOGIC}`); bridge.sides = []; bridge.ops = []; await wait(150); };
const go = d => { bridge.pending = at(d); bridge.kick(); };
const doors = () => page.waitForSelector('[data-l="door"]', { timeout: 5000 }).then(() => true, () => false);
const READS = ['head', 'preview', 'bytes', 'prefetch', 'signals', 'signalsQuery', 'tags', 'shootOpened', 'facesFill', 'near'];
const read = () => bridge.ops.filter(o => READS.includes(o)), count = () => L(() => (__l().real || []).length);

await fresh();
const sides = () => L(() => [...document.querySelectorAll('[data-lumina="sides"] [role=tab]')].map(e => e.getAttribute('aria-selected')).join());
ok(await sides() === 'false,false' && await L(() => getComputedStyle(document.querySelector('[data-lumina="sides-pill"]')).opacity) === '0', 'on Import neither side is lit', await sides());
ok(/Photos: ARW, DNG, HEIC\. Video: MP4/.test(await L(() => document.querySelector('[data-lumina="where"]').innerText)), 'Import names both kinds');
await page.click('[data-lumina="side-video"]'); await wait(300);
ok(await L(() => !window.__went && __l().state.view === 'import'), 'Video with no clips open: the window stays on Import');

go('Photos'); await page.waitForFunction(() => (__l().real || []).length === 12 && !__l().state.realLoad, null, { timeout: 20000 });
ok(!bridge.sides.length && !await L(() => __l().state.sidesAsk), 'photos only: they open, nothing is asked');
ok(await sides() === 'true,false' || await L(() => __l().state.view) === 'import', 'at work on them, Photos is lit');

await fresh(); go('Live'); await page.waitForFunction(() => (__l().real || []).length === 12, null, { timeout: 20000 });
ok(!bridge.sides.length, 'Live Photos\' movies are not clips');

await fresh(); go('Clips'); await wait(900);
ok(bridge.sides.length === 1 && bridge.sides[0].video === true && bridge.sides[0].photos === false && !await L(() => __l().state.sidesAsk), 'clips only: straight to Video', bridge.sides);

await fresh(); go('Both'); ok(await doors(), 'both: two doors'); await wait(400); await shot('both');
const txt = await L(() => [...document.querySelectorAll('[data-l="door"]')].map(e => e.innerText.replace(/\s+/g, ' ').trim()));
ok(txt.join('|') === 'Photos 12|Video 5', 'each door has its count', txt);
await wait(700); ok(!read().length && await count() === 0, 'nothing is read while it asks', read());
ok(await L(() => document.activeElement.getAttribute('data-lumina')) === 'side-door-photos', 'the larger share is ready for ⏎');
await page.keyboard.press('k'); await page.keyboard.press('ArrowRight');
ok(await L(() => document.activeElement.getAttribute('data-lumina')) === 'side-door-video', '→ goes to Video');
await page.keyboard.press('Enter'); await wait(400);
ok(bridge.sides.length === 1 && bridge.sides[0].video === true && bridge.sides[0].photos === true && !read().length && await count() === 0, '⏎: Video takes it, the photos wait unread', [bridge.sides, read()]);

await fresh(); go('Both'); await doors(); await page.click('[data-lumina="side-door-photos"]');
await page.waitForFunction(() => (__l().real || []).length === 12 && !__l().state.realLoad, null, { timeout: 20000 });
ok(bridge.sides.length === 1 && bridge.sides[0].video === false, 'Photos: they open and the clips wait for Video', bridge.sides);
await L(() => window.luminaWork({ photos: null, video: 'Both' })); await wait(200);
await page.click('[data-lumina="side-video"]'); await wait(500);
ok(await L(() => (window.__went || []).join()) === 'video', 'then Video is one click away', await L(() => window.__went));

await fresh(); go('Both'); await doors(); await page.keyboard.press('Escape'); await wait(300);
ok(!bridge.sides.length && bridge.ops.includes('closeShoot') && await count() === 0 && !await L(() => __l().state.sidesAsk) && await L(() => __l().state.view) === 'import', 'esc: neither opens, Import as it was');

await fresh(); go('Stray'); await doors(); await wait(400); await shot('stray');
const w = await L(() => [...document.querySelectorAll('[data-l="door"]')].map(e => e.getBoundingClientRect().width));
ok(w[0] > w[1] * 3 && w[1] >= 200, 'one stray clip: a narrow door beside a wide one', w);
await page.keyboard.press('Enter'); await page.waitForFunction(() => (__l().real || []).length === 12, null, { timeout: 20000 }); ok(true, '⏎ opens the photos');

await fresh(); bridge.drops = [at('Both'), at('Day2')]; await L(() => { __lumina.dropped(2); }); await doors(); await wait(200);
const two = await L(() => [...document.querySelectorAll('[data-l="door"]')].map(e => e.innerText.replace(/\s+/g, ' ').trim()).join('|'));
ok(two === 'Photos 24|Video 8' && !read().length, 'two folders dropped together: asked once, for both', two);
await page.keyboard.press('Escape'); await wait(200);

await fresh(); bridge.asked = 1; const h0 = bridge.handle.bind(bridge); bridge.handle = async m => { const r = await h0(m); return m.op === 'openFolder' && r ? { ...r, asked: true } : r; };
go('Both'); await page.waitForFunction(() => (__l().real || []).length === 12, null, { timeout: 20000 });
ok(!bridge.sides.length, 'photos that waited, or a recent: no second question'); bridge.handle = h0;

// Video's half: no Import of its own (owner 2026-12-14: "make this the universal import"). With nothing open it goes there by itself.
await page.setViewportSize({ width: 1280, height: 800 });
await page.goto(ORIGIN + '/' + encodeURIComponent('Lumina Skim v3.dc.html')); await page.waitForFunction(() => window.luminaSkimOpen && document.querySelector('[data-lumina="open-col"]'), null, { timeout: 30000 }); await wait(300);
const seen = await L(() => ['open-head', 'drop', 'report', 'resume', 'included', 'to-import'].filter(k => { const e = document.querySelector(`[data-lumina="${k}"]`); return e && e.offsetParent; }));
ok(!seen.length, 'Video shows no import screen of its own', seen); await shot('video-empty');
const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }), L(() => window.luminaSkimOpen())]);
ok(!!fc && !await L(() => window.__went), 'what Import hands over is asked for through the page\'s own input, before it would leave');
await page.keyboard.press('Meta+1'); await page.keyboard.press('Meta+o'); await wait(200);
ok(await L(() => (window.__went || []).join()) === 'import,import+ask', '⌘1 and ⌘O in Video go to Import', await L(() => window.__went));
await L(() => { window.__went = []; }); await page.waitForFunction(() => (window.__went || []).length, null, { timeout: 9000 }).catch(() => {}); ok(await L(() => __went.join()) === 'import', 'left with nothing in it, the window goes to Import', await L(() => window.__went));
ok(A.errors.length === 0, 'no page errors', A.errors.slice(0, 2));
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? `${fails.length} FAILED` : 'all passed'); process.exit(fails.length ? 1 : 0);
