// Open as the Import dock (the keep-sort wireframe in the Save dock's chrome, 2026-12-02): every source the Mac names
// funnels onto one Drop. A card that appears is a tile; a click or a drag onto the dock opens it in one gesture; while
// the Mac lists it, esc (or ⌘Z) cancels the listing (SetsBridge openCancel) and nothing opens; once in, the shoot's
// sources sit in the dock row tethered to this shoot, and ⏎ is Pick. A drive is a cached tether: a click (or a drag)
// asks the Mac for its newest folder. The real page in headless Chromium with plumbing.js and a Node stand-in for SetsBridge.
//   node Tests/web/import-dock.mjs            (IMPORT_SHOTS=<dir> also saves the screens: one source, three, mid-read, the Save dock)
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, Bridge, open, deadline, list, makeJpegs, makeShoot } from './lib.mjs';
deadline('import-dock', +process.env.LUMINA_WEB_LIMIT || 240);
let failed = 0;
const ok = (c, name, extra) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${name}${c || extra === undefined ? '' : ' · ' + JSON.stringify(extra)}`); if (!c) failed++; };
const day = 86400, now = Math.floor(Date.now() / 1000);
const tmp = fs.mkdtempSync(path.join(process.env.LUMINA_HARNESS_TMP || os.tmpdir(), 'lumina-import-')), CARD = path.join(tmp, 'Untitled', 'DCIM');
const SHOTS = process.env.IMPORT_SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

// The Mac's half: the card (cullCard lists its DCIM folder, as a "pending" open the page is kicked into), the drives let in
// (filesPlaces / filesRawSurvey), a listing that can be held so esc has something to cancel, and openCancel.
class Sensed extends Bridge {
  constructor() { super(); this.holdMs = 0; this.cancels = 0; this.release = null; this.drives = []; this.surveys = {}; this.adOn = false; }
  async handle(msg) {
    switch (msg.op) {
      case 'cullCard': this.calls.push(msg.op); if (msg.add) return false; this.pending = CARD; setTimeout(() => this.kick(), 0); return true;
      case 'openFolder': {
        this.calls.push(msg.op); (this.last = this.last || {})[msg.op] = msg;
        if (msg.at) return null;                                         // a tether's folder: asked, not listed here
        if (this.holdMs) {
          const r = await new Promise(res => { this.release = res; setTimeout(() => res('late'), this.holdMs); });
          this.release = null;
          if (r === 'cancel') { this.pending = null; return null; }      // SetsBridge: the listing stopped answers null
        }
        const L = await super.handle(msg); return L && Object.assign(L, { onCard: true });   // SetsIngest: the folder is on a card
      }
      case 'openCancel': this.calls.push(msg.op); this.cancels++; if (this.release) this.release('cancel'); return true;
      case 'filesPlaces': this.calls.push(msg.op); return { drives: this.drives, places: [], saveTo: null, ask: false, home: '/Users/me' };
      case 'filesRawSurvey': this.calls.push(msg.op); return this.surveys[msg.path] || null;
      case 'phoneAirdrop': this.calls.push(msg.op); this.adOn = msg.on !== false; return { on: this.adOn, folder: this.adOn ? 'Downloads' : null, waiting: [], why: null };
      default: return super.handle(msg);
    }
  }
}

const browser = await pw.chromium.launch();
try {
  const jpegs = await makeJpegs(browser, 12);
  makeShoot(CARD, jpegs);
  const bridge = new Sensed();
  const { ctx, page, errors } = await open(browser, bridge, { size: [1280, 860], scale: SHOTS ? 2 : 1 });
  const L = f => page.evaluate(f), text = sel => page.$$eval(sel, a => a.map(e => e.innerText.replace(/\s+/g, ' ').trim()));
  const one = async sel => (await text(sel))[0] || '';
  const read = n => page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad && !l._reading; }, n, { timeout: 60000 });
  const shot = async name => { if (SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
  await L(() => { const l = __lumina.logic(); if (l.tourEnd) l.tourEnd(); if (l.landGo) l.landGo(true); });
  await page.waitForTimeout(300);

  // Nothing sensed: the line says what to do; ⏎ Pick waits; the dock's words
  ok(await one('[data-lumina="import-line"]') === 'Drop a card, a drive, a phone or a folder', 'empty: the import line says what to drop', await one('[data-lumina="import-line"]'));
  ok(await L(() => document.querySelector('[data-lumina="import-primary"]').getAttribute('aria-disabled')) === 'true' && /Nothing in yet/.test(await one('[data-lumina="dock-empty"]')), 'empty: ⏎ Pick waits, the dock row says nothing is in');
  ok((await text('[data-lumina="dock-sources"] [role="button"]')).length === 2 && !(await page.$('[data-lumina="card"]')), 'empty: Phone and Folder are the only tiles');
  const dockWords = await L(() => [...document.querySelectorAll('[data-lumina="open-dock"] > div:first-child span')].map(e => e.textContent.trim()));
  ok(dockWords[0] === 'Drop' && /a card or drive that appears lands here/.test(dockWords[1]), 'the dock is named Drop and says a card or drive lands there on its own', dockWords);
  ok(/⏎\s*Pick\s*⌘\s*O\s*Folder$/.test(await one('[data-lumina="keybar"]')), 'the key bar reads like Save\'s: ⏎ Pick · ⌘O Folder', await one('[data-lumina="keybar"]'));

  // A card appears (SetsCardWatcher → __lumina.card): one tile in the dock's idiom, the line names it, ⏎ opens it
  await L(() => __lumina.card(true, { name: 'Untitled', path: '/Volumes/Untitled', photos: 12, bytes: 300000 * 12, sony: true, model: 'ILCE-7M4', range: '2026-12-02 10:00 → 10:36' }));
  await page.waitForTimeout(200);
  const cardT = await one('[data-lumina="card"]');
  ok(/^CARD Untitled 12 RAW · \d+ [MG]B ILCE-7M4 · 2026-12-02 10:00 → 10:36$/.test(cardT), 'the card is a tile: CARD · name · 12 RAW · size · body and times', cardT);
  ok(await one('[data-lumina="import-line"]') === '12 RAW · on Untitled' && await L(() => document.querySelector('[data-lumina="import-primary"]').getAttribute('aria-disabled')) === 'false', 'the line names the card, ⏎ Pick is live', await one('[data-lumina="import-line"]'));
  ok(await L(() => !!document.querySelector('[data-lumina="import-edit"]')), 'Edit (⌘3) sits beside Pick');
  await shot('1-open-one-source');

  // Dragged onto Drop: the dock lights, the drop opens the card. The Mac is slow to list it: "Opening Untitled…", esc cancels
  bridge.holdMs = 8000;
  await L(() => { const el = document.querySelector('[data-lumina="card"]'), dock = document.querySelector('[data-lumina="open-dock"]'); const dt = new DataTransfer(); window.__dt = dt;
    el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt })); dock.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt })); });
  await page.waitForTimeout(120);
  const hot = await L(() => document.querySelector('[data-lumina="open-dock"]').getAttribute('data-hot'));
  ok(hot === '1', 'a source tile dragged over the dock lights it', hot);
  await L(() => { const el = document.querySelector('[data-lumina="card"]'), dock = document.querySelector('[data-lumina="open-dock"]'); dock.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: window.__dt })); el.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: window.__dt })); });
  await page.waitForFunction(() => __lumina.logic().state.dropOn === false || !__lumina.logic().state.dropOn, null, { timeout: 2000 }).catch(() => {});
  await page.waitForTimeout(150);
  ok(bridge.calls.includes('cullCard') && bridge.calls.includes('openFolder'), 'the drop opens the card: cullCard, then the listing', bridge.calls.filter(c => /cullCard|openFolder/.test(c)));
  ok(await L(() => document.querySelector('[data-lumina="open-dock"]').getAttribute('data-hot')) === '0', 'the dock is quiet again after the drop');
  await L(() => window.luminaOpening({ name: 'Untitled', onCard: true }));                            // what the Mac says once the folder is picked
  await page.waitForTimeout(550);
  ok(await one('[data-lumina="import-line"]') === 'Opening Untitled…' && await one('[data-lumina="dock-empty"]') === 'reading…', 'while the Mac lists the card the line says Opening…', await one('[data-lumina="import-line"]'));
  ok(/esc\s*Cancel$/.test(await one('[data-lumina="keybar"]')), 'the key bar offers esc cancel', await one('[data-lumina="keybar"]'));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  ok(bridge.cancels === 1 && await L(() => __lumina.logic().state.opening) === null, 'esc during the listing: openCancel reaches the Mac, Opening… is gone', { cancels: bridge.cancels });
  ok(await L(() => __lumina.logic().state.view) === 'import' && await L(() => (__lumina.logic().real || []).length) === 0, 'nothing opened: Open stays, no photos');
  ok(await one('[data-lumina="import-line"]') === '12 RAW · on Untitled', 'the card is still there to open', await one('[data-lumina="import-line"]'));
  // ⌘Z while listing cancels too (the one dock move that can be put back here); with nothing listing it says so
  bridge.holdMs = 8000; await page.click('[data-lumina="card"]'); await page.waitForTimeout(100); await L(() => window.luminaOpening({ name: 'Untitled', onCard: true })); await page.waitForTimeout(100);
  await page.keyboard.press('Meta+z'); await page.waitForTimeout(300);
  ok(bridge.cancels === 2 && await L(() => __lumina.logic().state.opening) === null, '⌘Z while the Mac lists the card cancels it, like esc', { cancels: bridge.cancels });
  await page.keyboard.press('Meta+z'); await page.waitForTimeout(100);
  ok(/nothing to put back/i.test(await L(() => __lumina.logic().state.toast || '')), '⌘Z with nothing listing: "nothing to put back"', await L(() => __lumina.logic().state.toast));
  await L(() => __lumina.logic().setState({ toast: null }));

  // One click: the card opens and the read lands in Pick
  bridge.holdMs = 0;
  if (SHOTS) bridge.delayMs = 700;                                                                    // a slow card (reads land 8 at a time), so a mid-read screen exists
  await page.click('[data-lumina="card"]');
  if (SHOTS) { await page.waitForFunction(() => { const r = __lumina.logic().state.realLoad; return r && r.done >= 1 && r.done < 12; }, null, { timeout: 20000 }).catch(() => {}); await shot('3-open-mid-read'); }
  await read(12); await page.waitForTimeout(400);
  bridge.delayMs = 0;
  ok(await L(() => __lumina.logic().state.view) === 'cull' && await L(() => __lumina.logic().real.length) === 12, 'the click opens the card into Pick: 12 photos');
  await page.keyboard.press('Meta+1'); await page.waitForTimeout(400); await L(() => __lumina.logic().setState({ toast: null })); await page.waitForTimeout(150);
  const row = await text('[data-lumina="dock-row"] > *');
  ok(/^SHOOT DCIM 12 photos$/.test(row[0]) && row[1] === 'this shoot' && /^12 photos in this shoot$/.test(row[2]), 'back on Open: the shoot\'s source sits in the dock row, tethered to this shoot', row);
  ok(await one('[data-lumina="import-line"]') === '12 photos · from DCIM' && await one('[data-lumina="card-sub"]') === 'in this shoot' && await L(() => document.querySelector('[data-lumina="card"]').getAttribute('data-on')) === 'true', 'the line counts the shoot; the card tile is lit and says it is in', await one('[data-lumina="card-sub"]'));
  ok(/^⏎\s*Pick/.test(await one('[data-lumina="keybar"]')) && /esc\s*Pick$/.test(await one('[data-lumina="keybar"]')), 'the key bar: ⏎ Pick … esc Pick', await one('[data-lumina="keybar"]'));

  // Three sources: the card, a drive let in (a cached tether: its newest folder, one click or a drag), the phone listening
  bridge.drives = [{ name: 'Macintosh HD', path: '/', card: false, ejectable: false, readOnly: false, granted: 'some' }, { name: 'T7', path: '/Volumes/T7', card: false, ejectable: true, readOnly: false, granted: true }];
  bridge.surveys['/Volumes/T7'] = { folders: [{ path: '/Volumes/T7/Asia/day3', rel: 'Asia/day3', n: 412, last: now - 2 * day }, { path: '/Volumes/T7/Asia/day2', rel: 'Asia/day2', n: 380, last: now - 3 * day }], more: 0, done: true, volume: 'B' };
  await L(() => { const l = __lumina.logic(); l.teLoad(); return l.watchAirdrop(); });
  await page.waitForFunction(() => { const t = document.querySelector('[data-lumina="tether"]'); return t && /day3/.test(t.innerText) && /listening/.test(document.querySelector('[data-lumina="open-phone"]').innerText); }, null, { timeout: 10000 });
  const tiles = await text('[data-lumina="dock-sources"] [role="button"]');
  ok(tiles.length === 5 && /^DRIVE T7 day3 · /.test(tiles[1]) && /^PHONE listening for AirDrop/.test(tiles[3]) && /^FOLDER Choose…/.test(tiles[4]), 'three sources in one row: Card · Drive (newest folder) · Phone (listening) · Folder', tiles);
  ok(await one('[data-lumina="dock-sum"]') === 'click a source to add it to this shoot · or drag it onto Drop', 'with a shoot open the dock says a click adds', await one('[data-lumina="dock-sum"]'));
  await shot('2-open-three-sources');
  await L(() => { const el = document.querySelector('[data-lumina="tether"]'), dock = document.querySelector('[data-lumina="open-dock"]'); const dt = new DataTransfer();
    el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt })); dock.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt })); dock.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); el.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt })); });
  await page.waitForTimeout(300);
  const asked = bridge.last.openFolder;
  ok(asked && asked.at === '/Volumes/T7/Asia/day3' && asked.add === true, 'a drive dragged onto Drop asks the Mac for its newest folder, joining this shoot', asked);

  // The Save dock beside it, for the match (⌘4 from Pick: on Open, ⌘2 … ⌘4 all land in Pick first, as before)
  await page.keyboard.press('Meta+2'); await page.waitForTimeout(500); await page.keyboard.press('Meta+4'); await page.waitForTimeout(900);
  ok(await L(() => __lumina.logic().state.view) === 'export' && !!(await page.$('[data-lumina="save-dock"]')), 'Save shows its dock');
  await shot('4-save-dock');
  await page.keyboard.press('Meta+1'); await page.waitForTimeout(400);
  await page.keyboard.press('Enter'); await page.waitForTimeout(300);
  ok(await L(() => __lumina.logic().state.view) === 'cull', '⏎ on Open is Pick');
  ok(errors.length === 0, 'no page errors', errors);
  await ctx.close();
} finally { await browser.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `FAIL  ${failed} check(s)` : 'ok    import-dock: every check passed');
process.exit(failed ? 1 : 0);
