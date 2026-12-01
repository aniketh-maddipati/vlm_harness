// AirDrop into Photos: the Phone photos page's Watch Downloads in the Mac app. The real page in headless Chromium
// with plumbing.js and a Node stand-in for SetsBridge's phoneAirdrop / phoneAirdropThumb / phoneAirdropOpen (what
// the Mac answers; the watcher and the listing themselves are PhoneAirdropTests and SetsDownloadsWatcherTests).
//   node Tests/web/phone-airdrop.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, makeJpegs, makeShoot, Bridge, list, open, deadline } from './lib.mjs';

deadline('phone-airdrop.mjs', 240);
let fails = 0;
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (c || extra === undefined ? '' : '  ' + JSON.stringify(extra))); if (!c) fails++; };

// The Mac's half, as SetsBridge answers it: one watched folder, arrivals by name, the shoot of arrivals growing.
class AirBridge extends Bridge {
  constructor(folder) { super(); this.folder = folder; this.ad = { on: false, saved: false, cancel: false, waiting: [], taken: new Set(), opens: [], thumbs: [] }; }
  state(why) { return { on: this.ad.on, folder: this.ad.on ? path.basename(this.folder) : null, waiting: this.ad.on ? this.ad.waiting : [], why: why || null }; }
  arrive(names, lossy = 0) {
    const raws = names.map(name => ({ name, size: fs.statSync(path.join(this.folder, name)).size }));
    this.ad.waiting.push(...raws);
    return this.page.evaluate(b => __lumina.phoneAirdrop(b), { raws, lossy });
  }
  async handle(msg) {
    switch (msg.op) {
      case 'phoneAirdrop':
        this.calls.push(msg.op); (this.ad.asks = this.ad.asks || []).push(msg.on);
        if (msg.on === false) { this.ad.on = false; this.ad.saved = false; this.ad.waiting = []; }
        else if (!this.ad.on && msg.on === true) { if (this.ad.cancel) return this.state(); this.ad.on = true; this.ad.saved = true; }   // the folder panel
        else if (!this.ad.on && this.ad.saved) this.ad.on = true;                                                                  // left on: no panel
        return this.state();
      case 'phoneAirdropThumb':
        this.calls.push(msg.op); this.ad.thumbs.push(msg.name);
        return this.ad.waiting.some(w => w.name === msg.name) ? 'data:image/jpeg;base64,/9j/2Q==' : null;
      case 'phoneAirdropOpen': {
        this.calls.push(msg.op); this.ad.opens.push(msg.names);
        if (!this.ad.on) return { why: 'Lumina isn’t watching for AirDrop any more.' };
        const names = msg.names.filter(n => this.ad.waiting.some(w => w.name === n) || this.ad.taken.has(n));
        if (!names.length) return { why: 'Those photos aren’t in Downloads any more.' };
        // The open shoot is one of arrivals: the new ones join it (SetsBridge.phoneAirdropOpen).
        if (this.current !== this.folder) this.ad.taken = new Set();
        names.forEach(n => this.ad.taken.add(n));
        this.ad.waiting = this.ad.waiting.filter(w => !names.includes(w.name));
        this.roots[path.basename(this.folder)] = this.folder; this.current = this.folder;
        const L = list(this.folder), base = path.basename(this.folder) + '/';
        L.files = L.files.filter(f => this.ad.taken.has(f.rel.slice(base.length)));
        L.xmp = []; L.others = [];
        return L;
      }
      default: return super.handle(msg);
    }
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

  // The Phone photos page offers Watch Downloads in the app, and says the folder is asked for once
  await page.evaluate(() => __lumina.logic().setState({ phonePage: true })); await page.waitForTimeout(150);
  let pp = await phonePage(page);
  ok(/Watch Downloads/.test(pp) && /asks for the folder once/.test(pp), 'Phone photos: Watch Downloads is offered, with the one-time folder step in words', pp);

  // The folder panel cancelled: not listening
  bridge.ad.cancel = true;
  await clickText(page, '[data-screen-label="Phone upload"]', 'Watch Downloads'); await page.waitForTimeout(200);
  ok(!(await S(page)).adOn && !bridge.ad.on, 'the panel cancelled: the page is not listening', await S(page));

  // Picked: listening
  bridge.ad.cancel = false;
  await clickText(page, '[data-screen-label="Phone upload"]', 'Watch Downloads'); await page.waitForTimeout(200);
  pp = await phonePage(page);
  ok((await S(page)).adOn && bridge.ad.on && /Watching Downloads/.test(pp), 'the folder picked: Watching Downloads', pp);
  await page.evaluate(() => __lumina.logic().setState({ phonePage: false })); await page.waitForTimeout(150);
  ok(/listening for AirDrop/.test(await text(page, '[data-lumina="open-phone"]')), 'Open: the Phone tile says listening for AirDrop');

  // Three RAWs and a HEIC arrive while the page is on Open
  await bridge.arrive(['DSC01001.ARW', 'DSC01002.ARW', 'DSC01003.ARW'], 1); await page.waitForTimeout(300);
  let s = await S(page);
  ok(s.files.length === 3 && s.lossy === 1, 'arrivals reach the page: 3 RAW, 1 HEIC or JPEG counted', s);
  ok(/3 RAWs arrived/.test(await text(page, '[data-lumina="open-phone"]')), 'Open: the Phone tile says 3 RAWs arrived', await text(page, '[data-lumina="open-phone"]'));
  ok(s.thumbs.length === 3 && bridge.ad.thumbs.length === 3, 'each arrival\'s tile picture comes from the Mac', s.thumbs);
  let strip = await text(page, '[data-lumina="phone-arrived"]');
  ok(/3 RAWs from phone/.test(strip) && /Open in Pick/.test(strip) && !/Add to shoot/.test(strip), 'the arrival strip offers Open in Pick', strip);
  // The same batch told twice (a reload's waiting list) is not doubled
  await page.evaluate(b => __lumina.phoneAirdrop(b), { raws: [{ name: 'DSC01001.ARW', size: 1 }], lossy: 0 }); await page.waitForTimeout(100);
  ok((await S(page)).files.length === 3, 'a name already waiting is not added twice');

  // The Phone photos page shows them and opens them in one click
  await page.evaluate(() => document.querySelector('[data-lumina="open-phone"]').click()); await page.waitForTimeout(200);
  pp = await phonePage(page);
  ok(/Open 3 in Pick/.test(pp) && /the files stay in Downloads/.test(pp) && /DSC01002\.ARW/.test(pp), 'Phone photos: the arrivals, "Open 3 in Pick", and where the files stay', pp);
  await clickText(page, '[data-screen-label="Phone upload"]', 'Open 3 in Pick');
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

  // Another folder opened: arrivals no longer join, they open as their own shoot
  const other = path.join(tmp, 'Card'); makeShoot(other, await makeJpegs(browser, 4));
  bridge.pending = other; await page.evaluate(() => __lumina.openFolder()); await loaded(page, 4); await page.waitForTimeout(300);
  await bridge.arrive(['DSC01006.ARW']); await page.waitForTimeout(300);
  strip = await text(page, '[data-lumina="phone-arrived"]');
  ok(!(await S(page)).same && /Open in Pick/.test(strip), 'with another shoot open the strip says Open in Pick, not Add to shoot', strip);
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

  // Parity mode (the pixel twins): no watcher, so the app twin's Phone page matches the prototype's
  const twin = await open(browser, new AirBridge(folder), { parity: true });
  ok(await twin.page.evaluate(() => typeof window.lumina.watchAirdrop === 'undefined'), 'parity mode: no lumina.watchAirdrop');
  await twin.ctx.close();

  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fails ? fails + ' FAIL' : 'all ok');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
