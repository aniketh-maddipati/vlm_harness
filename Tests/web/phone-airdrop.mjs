// AirDrop into Photos: the Phone photos page's Watch Downloads in the Mac app. The real page in headless Chromium
// with plumbing.js and a Node stand-in for SetsBridge's phoneAirdrop / phoneAirdropThumb / phoneAirdropOpen (what
// the Mac answers; the watcher and the listing themselves are PhoneAirdropTests and SetsDownloadsWatcherTests).
//   node Tests/web/phone-airdrop.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, makeJpegs, makeShoot, Bridge, open, deadline, tiff } from './lib.mjs';

deadline('phone-airdrop.mjs', 300);
let fails = 0;
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (c || extra === undefined ? '' : '  ' + JSON.stringify(extra))); if (!c) fails++; };

// The Mac's half, as SetsBridge answers it: one watched folder, arrivals by name, the shoot of arrivals growing.
class AirBridge extends Bridge {
  constructor(folder) { super(); this.folder = folder; this.ad = { on: false, saved: false, cancel: false, waiting: [], taken: new Set(), opens: [], thumbs: [] }; }
  state(why) { return { on: this.ad.on, folder: this.ad.on ? (this.ad.chosen || path.basename(this.folder)) : null, chosen: !!this.ad.chosen, waiting: this.ad.on ? this.ad.waiting : [], why: why || null }; }
  arrive(names, lossy = []) {
    const raws = names.map(name => ({ name, size: fs.existsSync(path.join(this.folder, name)) ? fs.statSync(path.join(this.folder, name)).size : 1 }));
    this.ad.waiting.push(...raws);
    return this.page.evaluate(b => __lumina.phoneAirdrop(b), { raws, lossy });
  }
  async handle(msg) {
    switch (msg.op) {
      case 'phoneAirdrop':
        this.calls.push(msg.op); (this.ad.asks = this.ad.asks || []).push(msg.change ? 'change' : msg.on);
        if (msg.change) { if (this.ad.cancel) return this.state(); this.ad.chosen = this.ad.pick || 'AirDrops'; this.ad.on = true; this.ad.saved = true; return this.state(); }   // the folder panel ("change…")
        if (msg.on === false) { this.ad.on = false; this.ad.saved = false; this.ad.waiting = []; }
        else if (!this.ad.on && msg.on === true) { this.ad.on = true; this.ad.saved = true; }   // AirDrop's landing site (~/Downloads, read only): no panel
        else if (!this.ad.on && this.ad.saved && this.ad.lost) { this.ad.saved = false; return this.state(this.ad.lost); }           // left on, the folder gone
        else if (!this.ad.on && this.ad.saved) this.ad.on = true;                                                                  // left on: no panel
        return this.state();
      case 'writeSidecars':   // AirDrop's landing site is read only (files.downloads.read-only): what SetsBridge says there
        if (this.ad.readOnly) return { n: 0, bak: 0, folder: 'Downloads', path: this.folder, errors: msg.files.map(f => ({ name: path.basename(f.name).replace(/\.[^.]+$/, ''), reason: 'read-only Downloads' })) };
        return super.handle(msg);
      case 'phoneAirdropThumb':
        this.calls.push(msg.op); this.ad.thumbs.push(msg.name);
        return this.ad.waiting.some(w => w.name === msg.name) && !/FAKE/.test(msg.name) ? 'data:image/jpeg;base64,/9j/2Q==' : null;
      case 'phoneAirdropOpen': {
        this.calls.push(msg.op); this.ad.opens.push(msg.names);
        if (!this.ad.on) return { why: 'Lumina isn’t watching for AirDrop any more.' };
        const names = msg.names.filter(n => this.ad.waiting.some(w => w.name === n) || this.ad.taken.has(n));
        if (!names.length) return { why: 'Those photos aren’t in Downloads any more.' };
        // Another shoot is open and the page asks to add: the arrivals are listed under it ("<shoot>/+<folder>/…").
        if (msg.add && this.current && this.current !== this.folder) {
            const root = path.basename(this.current), mount = '+' + path.basename(this.folder);
            names.forEach(n => this.ad.taken.add(n));
            this.ad.waiting = this.ad.waiting.filter(w => !names.includes(w.name));
            this.mounts = this.mounts || {}; this.mounts[root + '/' + mount] = this.folder;
            const files = names.filter(n => fs.existsSync(path.join(this.folder, n))).map(n => ({ rel: root + '/' + mount + '/' + n, size: fs.statSync(path.join(this.folder, n)).size }));
            return { name: root, files, xmp: [], others: [], workers: 4, onCard: false, skippedXmp: [], unreadableXmp: [], add: true, source: 'AirDrop', mount };
        }
        // The open shoot is one of arrivals: the new ones join it (SetsBridge.phoneAirdropOpen).
        if (this.current !== this.folder) this.ad.taken = new Set();
        names.forEach(n => this.ad.taken.add(n));
        this.ad.waiting = this.ad.waiting.filter(w => !names.includes(w.name));
        this.roots[path.basename(this.folder)] = this.folder; this.current = this.folder;
        // PhoneAirdrop.listing: the files named that are still there, at the top of the folder.
        const base = path.basename(this.folder);
        const files = [...this.ad.taken].sort().filter(n => fs.existsSync(path.join(this.folder, n))).map(n => ({ rel: base + '/' + n, size: fs.statSync(path.join(this.folder, n)).size }));
        if (!files.length) return { why: 'Those photos aren’t in Downloads any more.' };
        return { name: base, files, xmp: [], others: [], workers: 4, onCard: false, skippedXmp: [], unreadableXmp: [] };
      }
      case 'openFolder': if (msg.at) this.pending = msg.at; return super.handle(msg);   // a tether's folder: no panel
      default: return super.handle(msg);
    }
  }
  resolve(rel) {
    const g = rel.split('/'), m = g.length > 2 && this.mounts && this.mounts[g[0] + '/' + g[1]];
    if (m) { const q = path.resolve(m, g.slice(2).join('/')); return q.startsWith(m + path.sep) ? q : null; }
    return super.resolve(rel);
  }
}

const S = page => page.evaluate(() => { const l = __lumina.logic(), s = l.state; return { view: s.view, adOn: !!s.adOn, adMsg: s.adMsg || '', phonePage: !!s.phonePage, n: l.data.order.length,
  files: ((s.adNew || {}).files || []).map(f => f.name), lossy: (s.adNew || {}).lossy || 0, marks: Object.keys(s.marks || {}).length, names: Object.values(l.data.byId).map(p => p.file || p.name).sort(),
  thumbs: Object.keys(l._adTh || {}).sort(), same: !!window.lumina.airdropShoot }; });
const text = (page, sel) => page.evaluate(sel => { const e = document.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
const phonePage = page => text(page, '[data-screen-label="Phone upload"]');
const clickText = (page, sel, t) => page.evaluate(([sel, t]) => { const e = [...document.querySelectorAll(sel + ' [role="button"]')].find(e => e.textContent.replace(/\s+/g, ' ').trim().startsWith(t)); if (!e) return false; e.click(); return true; }, [sel, t]);
const loaded = (page, n) => page.waitForFunction(n => { const l = __lumina.logic(); return !!(l.real && l.real.length === n && !l.state.realLoad && l.state.realInfo); }, n, { timeout: 30000 });

(async () => {
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  const tmp = fs.mkdtempSync(path.join(process.env.LUMINA_HARNESS_TMP || os.tmpdir(), 'lumina-airdrop-'));
  const folder = path.join(tmp, 'Downloads');
  makeShoot(folder, await makeJpegs(browser, 12), { others: ['invoice.pdf', 'IMG_0001.HEIC'] });   // DSC01001…DSC01010.ARW at the top, two more in sub/
  const bridge = new AirBridge(folder);
  let { ctx, page, errors } = await open(browser, bridge, { prefs: { rating: 4, adv: true, tsz: 1, enter: true } });
  await page.evaluate(() => __lumina.logic().setState({ glance: false, prefsOn: false, faq: false, hideHints: false }));

  // Nothing on yet
  ok(await page.evaluate(() => typeof window.lumina.watchAirdrop === 'function'), 'the app gives the page lumina.watchAirdrop');
  ok(bridge.ad.asks && bridge.ad.asks[0] === null, 'at start the page asks the Mac for the watch\'s state (on: null), no panel', bridge.ad.asks);
  ok(/AirDrop or cable/.test(await text(page, '[data-lumina="open-phone"]')), 'Open: the Phone tile says AirDrop or cable', await text(page, '[data-lumina="open-phone"]'));

  // The Phone photos page offers Watch Downloads in the app: AirDrop's own folder, no folder step
  await page.evaluate(() => __lumina.logic().setState({ phonePage: true })); await page.waitForTimeout(150);
  let pp = await phonePage(page);
  ok(/Watch Downloads/.test(pp) && /where AirDrop saves/.test(pp) && !/asks for the folder/.test(pp) && !/change…/.test(pp), 'Phone photos: Watch Downloads is offered, no folder step, no change… yet', pp);

  // One click: watching Downloads, no panel, with change… beside it
  await clickText(page, '[data-screen-label="Phone upload"]', 'Watch Downloads'); await page.waitForTimeout(200);
  pp = await phonePage(page);
  ok((await S(page)).adOn && bridge.ad.on && !bridge.ad.chosen && /Watching Downloads ?· ?change…/.test(pp), 'Watch Downloads: watching Downloads at once (no panel), "Watching Downloads · change…"', pp);
  await page.evaluate(() => __lumina.logic().setState({ phonePage: false })); await page.waitForTimeout(150);
  ok(/listening for AirDrop/.test(await text(page, '[data-lumina="open-phone"]')), 'Open: the Phone tile says listening for AirDrop');

  // Three RAWs and a HEIC arrive while the page is on Open
  await bridge.arrive(['DSC01001.ARW', 'DSC01002.ARW', 'DSC01003.ARW'], ['IMG_0001.HEIC']); await page.waitForTimeout(300);
  let s = await S(page);
  ok(s.files.length === 3 && s.lossy === 1, 'arrivals reach the page: 3 RAW, 1 HEIC or JPEG counted', s);
  ok(/3 RAWs arrived/.test(await text(page, '[data-lumina="open-phone"]')), 'Open: the Phone tile says 3 RAWs arrived', await text(page, '[data-lumina="open-phone"]'));
  ok(s.thumbs.length === 3 && bridge.ad.thumbs.length === 3, 'each arrival\'s tile picture comes from the Mac', s.thumbs);
  let strip = await text(page, '[data-lumina="phone-arrived"]');
  ok(/3 RAWs from phone/.test(strip) && /Open in Sort/.test(strip) && !/Add to shoot/.test(strip), 'the arrival strip offers Open in Sort', strip);
  // The same batch told twice (a reload's waiting list) is not doubled
  await page.evaluate(b => __lumina.phoneAirdrop(b), { raws: [{ name: 'DSC01001.ARW', size: 1 }], lossy: 0 }); await page.waitForTimeout(100);
  ok((await S(page)).files.length === 3, 'a name already waiting is not added twice');

  // The Phone photos page shows them and opens them in one click
  await page.evaluate(() => document.querySelector('[data-lumina="open-phone"]').click()); await page.waitForTimeout(200);
  pp = await phonePage(page);
  ok(/Open 3 in Sort/.test(pp) && /the files stay in Downloads/.test(pp) && /DSC01002\.ARW/.test(pp), 'Phone photos: the arrivals, "Open 3 in Sort", and where the files stay', pp);
  await clickText(page, '[data-screen-label="Phone upload"]', 'Open 3 in Sort');
  await loaded(page, 3); await page.waitForTimeout(400);
  s = await S(page);
  ok(JSON.stringify(bridge.ad.opens[0]) === JSON.stringify(['DSC01001.ARW', 'DSC01002.ARW', 'DSC01003.ARW']), 'the Mac is asked to open them by name', bridge.ad.opens);
  ok(s.n === 3 && s.view === 'cull' && !s.phonePage && !s.files.length, 'they are read into Pick: 3 photos, no panel, the Phone page closed', s);
  ok(!bridge.calls.includes('openFolder'), 'no folder panel: openFolder was never asked');
  ok(bridge.calls.lastIndexOf('shootOpened') > bridge.calls.lastIndexOf('phoneAirdropOpen') && s.same, 'the shoot is remembered as the shoot of arrivals', s);

  // A keep, then two more arrive: they join the shoot and the keep stays
  await page.evaluate(() => __lumina.logic().tourEnd()); await page.waitForTimeout(100);   // the first-run tour takes the keys
  await page.evaluate(() => { for (const t of ['keydown', 'keyup']) dispatchEvent(new KeyboardEvent(t, { key: 'p', code: 'KeyP', bubbles: true })); });
  await page.waitForTimeout(300);
  const kept = (await S(page)).marks;
  await bridge.arrive(['DSC01004.ARW', 'DSC01005.ARW']); await page.waitForTimeout(300);
  strip = await text(page, '[data-lumina="phone-arrived"]');
  ok(/2 RAWs from phone/.test(strip) && /Add to shoot/.test(strip), 'in the shoot of arrivals the strip offers Add to shoot', strip);
  await clickText(page, '[data-lumina="phone-arrived"]', 'Add to shoot');
  await loaded(page, 5); await page.waitForTimeout(400);
  s = await S(page);
  ok(s.n === 5 && s.names.length === 5, 'the two join: 5 photos', s);
  ok(kept > 0 && s.marks === kept, 'the decision made before they arrived is still there', { kept, now: s.marks });
  const savedAt = bridge.calls.indexOf('saveSession'), openedAt = bridge.calls.lastIndexOf('phoneAirdropOpen');
  ok(savedAt >= 0 && savedAt < openedAt, 'that decision was in the saved session before the larger shoot was asked for (the Mac carries it over)', { savedAt, openedAt });

  // Files that are gone: the page says why and the strip clears
  bridge.ad.waiting.push({ name: 'GONE.DNG', size: 5 });
  await page.evaluate(() => __lumina.phoneAirdrop({ raws: [{ name: 'GONE.DNG', size: 5 }], lossy: 0 })); await page.waitForTimeout(150);
  bridge.ad.waiting = [];
  await clickText(page, '[data-lumina="phone-arrived"]', 'Add to shoot'); await page.waitForTimeout(300);
  s = await S(page);
  ok(s.n === 5 && !s.files.length, 'arrivals that are gone are refused, the open shoot untouched', s);

  // Another folder opened: arrivals are offered to it (Open's sources add up; the join itself is tested below)
  const other = path.join(tmp, 'Card'); makeShoot(other, await makeJpegs(browser, 4));
  bridge.pending = other; await page.evaluate(() => __lumina.openFolder()); await loaded(page, 4); await page.waitForTimeout(300);
  await bridge.arrive(['DSC01006.ARW']); await page.waitForTimeout(300);
  strip = await text(page, '[data-lumina="phone-arrived"]');
  ok(!(await S(page)).same && /Add to shoot/.test(strip), 'with another shoot open the strip says Add to shoot', strip);
  await page.evaluate(() => __lumina.logic().setState({ adNew: null }));

  // Stop listening
  await page.evaluate(() => __lumina.logic().setState({ phonePage: true })); await page.waitForTimeout(150);
  await clickText(page, '[data-screen-label="Phone upload"]', 'Watching Downloads'); await page.waitForTimeout(200);
  ok(!(await S(page)).adOn && !bridge.ad.on, 'Watching Downloads clicked again: the watch is off');
  ok(errors.length === 0, 'no page errors', errors);
  await ctx.close();

  // Left on when the app quit: the next launch listens again by itself and shows what waits
  bridge.ad.saved = true; bridge.ad.on = false; bridge.ad.waiting = [{ name: 'DSC01007.ARW', size: 9 }]; bridge.current = null;
  ({ ctx, page, errors } = await open(browser, bridge));
  await page.waitForFunction(() => __lumina.logic().state.adOn && __lumina.logic().state.adNew, null, { timeout: 5000 }).catch(() => {});
  s = await S(page);
  ok(s.adOn && s.files.join() === 'DSC01007.ARW', 'left on: the next launch listens with no click and shows the RAW that waits', s);
  ok(/1 RAW arrived/.test(await text(page, '[data-lumina="open-phone"]')), 'Open: the Phone tile says 1 RAW arrived', await text(page, '[data-lumina="open-phone"]'));
  ok(errors.length === 0, 'no page errors after the relaunch', errors);
  await ctx.close();

  // ——— Scenarios (owner's list, 2026-11-30). Arrivals are simulated: the stand-in names files as the Mac would.
  {
    const dl = path.join(tmp, 'Scen', 'Downloads'); fs.mkdirSync(dl, { recursive: true });
    const jp = await makeJpegs(browser, 6);
    const raw = (name, model, i = 0) => fs.writeFileSync(path.join(dl, name), tiff({ date: '2026:11:29 12:34:5' + i, jpeg: jp[i], model }));
    raw('IMG_0001.DNG', 'iPhone 16 Pro', 0); raw('IMG_0001 2.DNG', 'iPhone 16 Pro', 1);
    const PIXEL = 'PXL_20261129_123456789.RAW-01.COVER.dng', PIXEL_JPG = 'PXL_20261129_123456789.RAW-02.ORIGINAL.jpg', SAMSUNG = '20261129_123456.dng', GENERIC = 'IMG_20261129_123456.dng';
    raw(PIXEL, 'Pixel 9 Pro', 2); raw(SAMSUNG, 'SM-S928B', 3); raw(GENERIC, 'moto g power', 4);
    fs.writeFileSync(path.join(dl, 'FAKE.DNG'), 'this is a text file with a RAW name');
    const b = new AirBridge(dl);
    const o = await open(browser, b, { prefs: { rating: 4, adv: true, tsz: 1, enter: true } });
    const pg = o.page;
    await pg.evaluate(() => { __lumina.logic().tourEnd(); try { localStorage.removeItem('lumina-phone-kind'); } catch (_) {} });
    const clear = async () => { b.ad.waiting = []; await pg.evaluate(() => __lumina.logic().setState({ adNew: null, phonePage: false })); await pg.waitForTimeout(80); };
    const strips = () => pg.evaluate(() => document.querySelectorAll('[data-lumina="phone-arrived"]').length);
    await pg.evaluate(() => window.lumina.watchAirdrop(true)); await pg.waitForTimeout(150);

    // 1. One DNG arrives while Lumina is on Open
    await b.arrive(['IMG_0001.DNG']); await pg.waitForTimeout(250);
    let t = await text(pg, '[data-lumina="open-phone"]');
    await pg.evaluate(() => __lumina.logic().setState({ phonePage: true })); await pg.waitForTimeout(150);
    let pt = await phonePage(pg);
    ok(/1 RAW arrived/.test(t) && /IMG_0001\.DNG/.test(pt) && /Open 1 in Sort/.test(pt), 'scenario 1: one DNG on Open shows on the Phone tile (1 RAW arrived) and the Phone photos page', { t, pt });
    await clear();

    // 2. Twenty over a few seconds, in four batches as the watcher would report them
    const twenty = Array.from({ length: 20 }, (_, i) => 'B' + String(i + 1).padStart(2, '0') + '.DNG');
    for (let k = 0; k < 4; k++) { await b.arrive(twenty.slice(k * 5, k * 5 + 5)); await pg.waitForTimeout(350); }
    await pg.evaluate(n => __lumina.phoneAirdrop({ raws: n.map(name => ({ name, size: 1 })), lossy: [] }), twenty.slice(0, 5));   // a batch told again
    await pg.waitForTimeout(200);
    let st = await S(pg), strip = await text(pg, '[data-lumina="phone-arrived"]');
    ok(st.files.length === 20 && new Set(st.files).size === 20 && (await strips()) === 1 && /20 RAWs from phone/.test(strip), 'scenario 2: 20 in four batches are one notice with the full count, no name twice', { n: st.files.length, strip });
    ok(/20 RAWs arrived/.test(await text(pg, '[data-lumina="open-phone"]')), 'scenario 2: the Phone tile says 20 RAWs arrived');
    await clear();

    // 4, 5. Mixed: a RAW, a HEIC, a JPEG (clips and documents are never named by the Mac: PhoneAirdropScenarioTests)
    await b.arrive(['IMG_0001.DNG'], ['IMG_0002.HEIC', 'IMG_0003.jpg']); await pg.waitForTimeout(200);
    await pg.evaluate(() => __lumina.phoneAirdrop({ raws: [], lossy: ['IMG_0002.HEIC'] })); await pg.waitForTimeout(150);         // told again
    st = await S(pg); strip = await text(pg, '[data-lumina="phone-arrived"]');
    ok(st.files.join() === 'IMG_0001.DNG' && st.lossy === 2 && /1 RAW from phone/.test(strip) && /2 came as HEIC\/JPEG/.test(strip), 'scenario 5: a mixed batch takes the RAW and counts the HEIC and JPEG once each', { st: st.lossy, strip });
    await pg.evaluate(() => __lumina.logic().setState({ phonePage: true })); await pg.waitForTimeout(150);
    pt = await phonePage(pg);
    ok(/IMG_0002\.HEIC/.test(pt) && /IMG_0003\.jpg/.test(pt) && /2 HEIC\/JPG not added/.test(pt) && /Open 1 in Sort/.test(pt), 'scenario 4: HEIC and JPEG are shown by name as not added', pt);
    await clear();
    await pg.evaluate(() => __lumina.phoneAirdrop({ raws: [], lossy: ['only.HEIC'] })); await pg.waitForTimeout(150);
    strip = await text(pg, '[data-lumina="phone-arrived"]');
    ok(/Nothing RAW arrived/.test(strip) && /All Photos Data/.test(strip), 'scenario 4: only a HEIC arrives: "Nothing RAW arrived", with the iPhone tip', strip);
    await clear();

    // 6. The same name twice, and the copy macOS renames
    await b.arrive(['IMG_0001.DNG']); await b.arrive(['IMG_0001 2.DNG']); await b.arrive(['IMG_0001.DNG']); await pg.waitForTimeout(250);
    st = await S(pg);
    ok(st.files.slice().sort().join('|') === 'IMG_0001 2.DNG|IMG_0001.DNG', 'scenario 6: "IMG_0001.DNG" and "IMG_0001 2.DNG" are two photos; the same name told again is one', st.files);

    // 15. Switching iPhone / Android with arrivals waiting
    await pg.evaluate(() => __lumina.logic().setState({ phonePage: true })); await pg.waitForTimeout(150);
    const tab = async name => { await pg.evaluate(name => [...document.querySelectorAll('[data-screen-label="Phone upload"] [role="tab"]')].find(e => e.textContent.trim() === name).click(), name); await pg.waitForTimeout(120); };
    await tab('Android'); await b.arrive([SAMSUNG]); await pg.waitForTimeout(200); await tab('iPhone'); await tab('Android');
    st = await S(pg);
    ok(st.files.length === 3 && st.adOn, 'scenario 15: switching iPhone / Android while files arrive loses nothing and keeps listening', st.files);

    // 14. The Android tab never mentions AirDrop, watching or not, and offers the watch
    pt = await phonePage(pg);
    ok(!/AirDrop/i.test(pt) && /by cable/.test(pt) && /Watching Downloads/.test(pt) && /RAWs that land in Downloads/.test(pt), 'scenario 14: Android tab while watching: no AirDrop in its words', pt);
    await clear();
    await pg.evaluate(() => window.lumina.watchAirdrop(false)); await pg.waitForTimeout(120);
    await pg.evaluate(() => __lumina.logic().setState({ phonePage: true, ppSteps: true })); await pg.waitForTimeout(150);
    pt = await phonePage(pg);
    ok(!/AirDrop/i.test(pt) && /Watch Downloads/.test(pt) && /copy them into Downloads/.test(pt) && /OpenMTP/.test(pt), 'scenario 14: Android tab not watching: cable steps, "or copy them into Downloads", Watch Downloads offered, no AirDrop', pt);
    await pg.evaluate(() => window.lumina.watchAirdrop(true)); await pg.waitForTimeout(150);

    // 13. Android names: taken, the JPEG twin left out with Android's own words, the body named by the page
    await b.arrive([PIXEL, SAMSUNG, GENERIC], [PIXEL_JPG]); await pg.waitForTimeout(250);
    await pg.evaluate(() => __lumina.logic().setState({ phonePage: false })); await pg.waitForTimeout(120);
    strip = await text(pg, '[data-lumina="phone-arrived"]');
    ok(/3 RAWs from phone/.test(strip) && /1 JPEG or HEIC not added/.test(strip) && !/All Photos Data/.test(strip), 'scenario 13: Pixel, Samsung and generic .dng names are taken; the JPEG beside them is not, without the iPhone tip', strip);
    await clickText(pg, '[data-lumina="phone-arrived"]', 'Open in Sort'); await loaded(pg, 3); await pg.waitForTimeout(300);
    const bodies = await pg.evaluate(() => Object.values(__lumina.logic().data.byId).map(p => p.model).sort());
    const named = await pg.evaluate(() => [['Google', 'Pixel 9 Pro'], ['samsung', 'SM-S928B'], ['motorola', 'moto g power'], ['Apple', 'iPhone 16 Pro']].map(([make, model]) => (LuminaCore.phoneOf({ make, model }) || {}).short || null));
    ok(JSON.stringify(b.ad.opens[b.ad.opens.length - 1].slice().sort()) === JSON.stringify([PIXEL, SAMSUNG, GENERIC].sort()) && bodies.includes('Pixel 9 Pro'), 'scenario 13: they open in Pick by their own names; the Pixel is named Pixel 9 Pro', bodies);
    ok(JSON.stringify(named) === JSON.stringify(['Pixel 9 Pro', 'Samsung SM-S928B', 'Motorola moto g power', 'iPhone 16 Pro']), 'scenario 13: the page\'s phoneOf names the bodies from make and model', named);
    await pg.evaluate(() => { try { localStorage.removeItem('lumina-phone-kind'); } catch (_) {} });

    // 7. An arrival while another folder is being read: the read is not disturbed, nothing is lost
    const card = path.join(tmp, 'Scen', 'Card'); makeShoot(card, await makeJpegs(browser, 12));
    b.delayMs = 250; b.pending = card; pg.evaluate(() => __lumina.openFolder()); await pg.waitForTimeout(250);
    const mid = await pg.evaluate(() => !!__lumina.inspect().reading);
    await b.arrive(['IMG_0001.DNG']); await pg.waitForTimeout(150);
    const opens0 = b.ad.opens.length;
    await pg.evaluate(() => __lumina.logic().addArrived()); await pg.waitForTimeout(150);          // ⇧⏎ during the read
    await loaded(pg, 12); await pg.waitForTimeout(300); b.delayMs = 0;
    st = await S(pg);
    ok(mid && st.n === 12 && st.files.join() === 'IMG_0001.DNG' && b.ad.opens.length === opens0, 'scenario 7: an arrival during a read waits; the read finishes whole (12 photos) and a click during it opens nothing', { mid, n: st.n, files: st.files });
    strip = await text(pg, '[data-lumina="phone-arrived"]');
    ok(/1 RAW from phone/.test(strip) && /Add to shoot/.test(strip), 'scenario 7: with a shoot open the arrival is offered in the strip', strip);

    // 10. A file that is a RAW only by its name, opened with a real one
    await b.arrive(['FAKE.DNG']); await pg.waitForTimeout(250);
    st = await S(pg);
    ok(st.files.length === 2 && st.thumbs.includes('IMG_0001.DNG') && !st.thumbs.includes('FAKE.DNG'), 'scenario 10: a text file named .DNG is listed as an arrival, with no picture', st);
    await clickText(pg, '[data-lumina="phone-arrived"]', 'Add to shoot'); await loaded(pg, 14); await pg.waitForTimeout(300);
    const read = await pg.evaluate(() => window.lumina.read);
    ok(read && read.total === 14 && read.read === 13 && read.unreadable === 1, 'scenario 10: added to the open shoot, the real RAW is read and the other is an unreadable tile, not a crash', read);

    // 9. The watched folder goes away while listening: the page stops listening and says why
    await b.arrive(['IMG_0001 2.DNG']); await pg.waitForTimeout(200);
    b.ad.on = false;
    await pg.evaluate(() => __lumina.phoneAirdropState({ on: false, folder: null, waiting: [], why: 'Lumina can’t read the folder it was watching any more. Choose Watch Downloads again.' }));
    await pg.waitForTimeout(150);
    st = await S(pg);
    await pg.evaluate(() => __lumina.logic().setState({ phonePage: true })); await pg.waitForTimeout(150);
    pt = await phonePage(pg);
    ok(!st.adOn && !st.files.length && /can’t read the folder it was watching/.test(pt) && /Watch Downloads/.test(pt), 'scenario 9: the folder gone: not listening, arrivals it can no longer open are off the page, and the page says why', pt);
    ok(o.errors.length === 0, 'scenarios: no page errors', o.errors);
    await o.ctx.close();

    // 9. Left on, and at the next launch the folder can't be read: said on the Phone photos page, no panel
    const lost = new AirBridge(dl); lost.ad.saved = true; lost.ad.lost = 'Lumina can’t read the folder it was watching any more. Choose Watch Downloads again.';
    const o2 = await open(browser, lost);
    await o2.page.waitForFunction(() => !!__lumina.logic().state.adMsg, null, { timeout: 5000 }).catch(() => {});
    await o2.page.evaluate(() => __lumina.logic().setState({ phonePage: true })); await o2.page.waitForTimeout(150);
    pt = await phonePage(o2.page);
    ok(!(await S(o2.page)).adOn && /can’t read the folder it was watching/.test(pt), 'scenario 9: access gone at launch: a plain line on the Phone photos page, not listening', pt);
    ok(o2.errors.length === 0, 'scenario 9: no page errors', o2.errors);
    await o2.ctx.close();
  }

  // Open's sources add up: with a folder's shoot open, arrivals join it (under "<shoot>/+Downloads/"), Open stays up,
  // what was kept stays kept, and a second batch joins the same way.
  {
    const trip = path.join(tmp, 'trip'), dl = path.join(tmp, 'add', 'Downloads');
    const jp = await makeJpegs(browser, 12); makeShoot(trip, jp); makeShoot(dl, jp);
    const b = new AirBridge(dl); b.ad.saved = true;
    const o = await open(browser, b, { prefs: { rating: 4, adv: true, tsz: 1, enter: true } });
    await o.page.evaluate(() => { const l = __lumina.logic(); if (l.tourEnd) l.tourEnd(); l.setState({ glance: false, prefsOn: false, faq: false }); });
    await o.page.evaluate(at => window.lumina.files.openAt(at, { stay: true }), trip);
    const n0 = await o.page.evaluate(() => new Promise(r => { const t = setInterval(() => { const l = __lumina.logic(); if (l.real && l.real.length && !l.state.realLoad && l.state.realInfo) { clearInterval(t); r(l.real.length); } }, 100); }));
    await o.page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); }); await o.page.waitForTimeout(300);
    await o.page.evaluate(() => { for (const t of ['keydown', 'keyup']) dispatchEvent(new KeyboardEvent(t, { key: 'p', code: 'KeyP', bubbles: true })); }); await o.page.waitForTimeout(300);
    const kept = (await S(o.page)).marks;
    await o.page.evaluate(() => __lumina.logic().setView('import')); await o.page.waitForTimeout(200);
    await b.arrive(['DSC01001.ARW', 'DSC01002.ARW']); await o.page.waitForTimeout(300);
    let strip = await text(o.page, '[data-lumina="phone-arrived"]');
    ok(/2 RAWs from phone/.test(strip) && /Add to shoot/.test(strip) && !/Open in Sort/.test(strip), 'a shoot is open: the arrival strip offers Add to shoot', strip);
    await clickText(o.page, '[data-lumina="phone-arrived"]', 'Add to shoot');
    await loaded(o.page, n0 + 2); await o.page.waitForTimeout(400);
    let st = await o.page.evaluate(() => { const l = __lumina.logic(); return { view: l.state.view, paths: l.real.map(q => q.path), pic: l.real.filter(q => /\/\+Downloads\//.test(q.path)).every(q => q.src && !q.unread) }; });
    ok(b.last && b.ad.opens.length === 1 && st.paths.filter(q => /^trip\/\+Downloads\/DSC0100[12]\.ARW$/.test(q)).length === 2 && st.paths.filter(q => !/\/\+/.test(q)).length === n0, 'the arrivals join the open shoot under +Downloads; its own photos stay', st.paths.slice(-3));
    ok(st.view === 'import', 'Open stays up', st.view);
    ok(st.pic, 'the added arrivals were read from the watched folder (they have their pictures)');
    ok(kept > 0 && (await S(o.page)).marks === kept, 'what was kept before they arrived is still kept', { kept, now: (await S(o.page)).marks });
    ok(!(await S(o.page)).files.length, 'the strip is cleared');
    await b.arrive(['DSC01003.ARW']); await o.page.waitForTimeout(300);
    await clickText(o.page, '[data-lumina="phone-arrived"]', 'Add to shoot');
    await loaded(o.page, n0 + 3); await o.page.waitForTimeout(300);
    st = await o.page.evaluate(() => { const l = __lumina.logic(); return { view: l.state.view, n: l.real.filter(q => /^trip\/\+Downloads\//.test(q.path)).length }; });
    ok(st.n === 3 && st.view === 'import', 'a second batch joins the same shoot', st);
    ok(/Downloads 3/.test(await text(o.page, '[data-lumina="open-shoot-line"]') || ''), 'Open counts the AirDrop source', await text(o.page, '[data-lumina="open-shoot-line"]'));
    ok(o.errors.length === 0, 'add to the open shoot: no page errors', o.errors);
    await o.ctx.close();
  }

  // The Phone photos page's own way out (top left, as other pages' crumbs), esc, a double-click on empty space; and
  // change…: the folder panel, cancel changes nothing, the folder picked is watched from then on
  {
    const b = new AirBridge(folder);
    const o = await open(browser, b);
    const pg = o.page, pon = () => pg.evaluate(() => !!__lumina.logic().state.phonePage);
    await pg.evaluate(() => { const l = __lumina.logic(); if (l.tourEnd) l.tourEnd(); l.setState({ glance: false, prefsOn: false, faq: false, tour: null }); }); await pg.waitForTimeout(100);
    const show = async () => { await pg.evaluate(() => __lumina.logic().setState({ phonePage: true })); await pg.waitForTimeout(150); };
    await show();
    const r = await pg.evaluate(() => { const e = document.querySelector('[data-lumina="phone-back"]'); if (!e) return null; const b = e.getBoundingClientRect(), t = [...document.querySelectorAll('[data-screen-label="Phone upload"] span')].find(x => x.textContent === 'Phone photos').getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, t: e.textContent.replace(/\s+/g, ' ').trim(), titleTop: t.top, bottomBack: [...document.querySelectorAll('[data-screen-label="Phone upload"] [role="button"]')].filter(x => x.textContent.trim() === 'Back').length }; });
    ok(r && r.x < 40 && r.y < 90 && r.h >= 36 && /Open/.test(r.t) && r.titleTop >= r.y + r.h, 'the back control sits top left, 36 px or taller, says where it goes (Open), above the title', r);
    ok(r && r.bottomBack === 0, 'no second Back at the bottom', r);
    await pg.click('[data-lumina="phone-back"]'); await pg.waitForTimeout(150);
    ok(!(await pon()), 'the back control closes the Phone photos page');
    await show();
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(150);
    ok(!(await pon()), 'esc closes the Phone photos page');
    await show();
    // A double-click on a button, a tab or a tile is not a way out
    await pg.dblclick('[data-screen-label="Phone upload"] [role="tab"]'); await pg.waitForTimeout(150);
    ok(await pon(), 'a double-click on the iPhone / Android tab leaves the page up');
    await b.arrive(['DSC01001.ARW']); await pg.waitForTimeout(300); await show();
    const tile = await pg.$('[data-lumina="phone-tile"]');
    if (tile) { await tile.dblclick(); await pg.waitForTimeout(150); }
    ok(tile && await pon(), 'a double-click on an arrived photo leaves the page up', !!tile);
    const empty = await pg.evaluate(() => { const p = document.querySelector('[data-screen-label="Phone upload"]').getBoundingClientRect(); return { x: p.left + 8, y: p.bottom - 90 }; });
    await pg.mouse.dblclick(empty.x, empty.y); await pg.waitForTimeout(150);
    ok(!(await pon()), 'a double-click on empty space closes the Phone photos page', empty);
    // change…
    await show();
    await clickText(pg, '[data-screen-label="Phone upload"]', 'Watch Downloads'); await pg.waitForTimeout(200);
    b.ad.cancel = true; await pg.click('[data-lumina="phone-change"]'); await pg.waitForTimeout(200);
    let pt = await phonePage(pg);
    ok(b.ad.asks.includes('change') && /Watching Downloads/.test(pt) && (await S(pg)).adOn, 'change… cancelled: still watching Downloads', pt);
    b.ad.cancel = false; b.ad.pick = 'AirDrops'; await pg.click('[data-lumina="phone-change"]'); await pg.waitForTimeout(200);
    pt = await phonePage(pg);
    ok(/Watching AirDrops ?· ?change…/.test(pt) && /RAWs that land in AirDrops/.test(pt) && (await S(pg)).adOn && (await pon()), 'change… picked: "Watching AirDrops · change…", the page stays up', pt);
    // Save on photos in the read-only Downloads folder: the reason survives plumbing and the page says the way out
    b.ad.readOnly = true;
    const sv = await pg.evaluate(async () => { const l = __lumina.logic(); const r = await l.writeInto([{ name: 'DSC01001.xmp', data: '<x:xmpmeta xmlns:x="adobe:ns:meta/"/>' }], 'xmp'); const e = (r && r.errors || [])[0]; return { reason: e && e.reason, says: e && l.constructor.REASON[e.reason] }; });
    ok(sv.reason === 'read-only Downloads' && /Downloads is read only · pick a folder with change…/.test(sv.says || ''), 'Save in read-only Downloads: "Downloads is read only · pick a folder with change… on Phone photos"', sv);
    ok(o.errors.length === 0, 'way out + change…: no page errors', o.errors);
    await o.ctx.close();
  }

  // Parity mode (the pixel twins): no watcher, so the app twin's Phone page matches the prototype's
  const twin = await open(browser, new AirBridge(folder), { parity: true });
  ok(await twin.page.evaluate(() => typeof window.lumina.watchAirdrop === 'undefined'), 'parity mode: no lumina.watchAirdrop');
  await twin.ctx.close();

  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? fails + ' FAIL' : 'all ok');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
