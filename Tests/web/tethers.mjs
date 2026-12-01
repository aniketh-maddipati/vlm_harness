// Open's tethers (the Mac app only): the cards and drives plugged in show as one-click chips with the date of their
// newest RAW; a click opens the survey (folders that hold RAWs, newest first); a click on a folder opens it in Pick;
// a drive Lumina has not been let into asks once. The prototype's twin in parity mode shows none.
//   node Tests/web/tethers.mjs            (TETHERS_SHOTS=<dir> also saves a screenshot)
import path from 'path';
import { pw, Bridge, open, deadline } from './lib.mjs';
deadline('tethers', +process.env.LUMINA_WEB_LIMIT || 120);
let failed = 0;
const ok = (c, name, extra) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${name}${c || extra === undefined ? '' : ' · ' + JSON.stringify(extra)}`); if (!c) failed++; };
const day = 86400, now = Math.floor(Date.now() / 1000);
class Drives extends Bridge {
  constructor() { super(); this.let = { '/Volumes/Untitled': true, '/Volumes/T7': false }; this.opened = []; this.asked = []; }
  places() {
    return { drives: [
      { name: 'Macintosh HD', path: '/', card: false, ejectable: false, readOnly: false, granted: 'some' },
      { name: 'Untitled', path: '/Volumes/Untitled', card: true, ejectable: true, readOnly: false, granted: this.let['/Volumes/Untitled'] },
      { name: 'T7', path: '/Volumes/T7', card: false, ejectable: true, readOnly: false, granted: this.let['/Volumes/T7'] }], places: [], saveTo: null, ask: false, home: '/Users/me' };
  }
  async handle(msg) {
    switch (msg.op) {
      case 'filesPlaces': return this.places();
      case 'filesPlaceAdd': this.asked.push(msg.at); this.let[msg.at] = true; return this.places();
      case 'filesRawSurvey':
        if (!this.let[msg.path]) return null;
        return msg.path === '/Volumes/Untitled'
          ? { folders: [{ path: '/Volumes/Untitled/DCIM/100MSDCF', rel: 'DCIM/100MSDCF', n: 58, last: now - day }], more: 0, done: true, volume: 'A' }
          : { folders: [{ path: '/Volumes/T7/Asia/day3', rel: 'Asia/day3', n: 412, last: now - 2 * day }, { path: '/Volumes/T7/Asia/day2', rel: 'Asia/day2', n: 380, last: now - 3 * day },
              { path: '/Volumes/T7/Lumina/fixtures', rel: 'Lumina/fixtures', n: 2000, last: now - 40 * day }], more: 7, done: true, volume: 'B' };
      case 'openFolder': if (msg.at) { this.opened.push(msg.at); return null; } this.panels = (this.panels || 0) + 1; return null;
      default: return super.handle(msg);
    }
  }
}
const browser = await pw.chromium.launch();
try {
  const bridge = new Drives();
  const { ctx, page, errors } = await open(browser, bridge, { size: [1280, 860], scale: 2 });
  await page.evaluate(() => { const l = __lumina.logic(); if (l.tourEnd) l.tourEnd(); });
  const text = sel => page.$$eval(sel, a => a.map(e => e.innerText.replace(/\s+/g, ' ').trim()));
  const chips = () => text('[data-lumina="tether"]'), rows = () => text('[data-lumina="tether-folder"]');
  await page.waitForFunction(() => document.querySelectorAll('[data-lumina="tether"]').length === 1 && !/Reading/.test(document.querySelector('[data-lumina="tether"]').innerText), null, { timeout: 20000 });
  const fmt = s => new Date(s * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  let c = await chips();
  ok(c.length === 1 && c[0] === 'Drive T7 Allow', 'tethers: the outside drive only: not the Mac\'s own disk, not the card (it has its own tile)', c);
  ok((await rows()).length === 0 && (await page.$$('[data-lumina="tether-more"]')).length === 0, 'tethers: no survey and no mark before the drive is let in');
  ok((await page.$$('[data-lumina="shoot"]')).length === 0 && !/Recent/.test(await page.evaluate(() => document.body.innerText)), 'Open lists no shoots opened before');
  await page.click('[data-lumina="tether"]');
  await page.waitForFunction(() => document.querySelectorAll('[data-lumina="tether-folder"]').length === 3, null, { timeout: 10000 });
  let r = await rows(); c = await chips();
  ok(bridge.asked[0] === '/Volumes/T7' && c[0] === 'Drive T7 day3 · ' + fmt(now - 2 * day), 'a drive not let in asks once (the panel opens at the drive), then names its newest folder and date', { asked: bridge.asked, c });
  ok(bridge.opened.length === 0, 'the first click only lets the drive in: nothing opens yet', bridge.opened);
  ok(r.map(x => x.split(' ')[0]).join() === 'Asia/day3,Asia/day2,Lumina/fixtures' && /412 RAW/.test(r[0]), 'survey: newest folder first, with its count', r);
  ok(/and 7 older folders/.test((await text('[data-lumina="tether-note"]'))[0] || ''), 'survey: says how many older folders it left out');
  const anim = await page.$$eval('[data-lumina="tether-folder"]', a => a.map(e => getComputedStyle(e).animationDelay));
  ok(anim[0] === '0s' && parseFloat(anim[2]) > parseFloat(anim[1]) && parseFloat(anim[1]) > 0, 'survey: rows rise in one after another', anim);
  if (process.env.TETHERS_SHOTS) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(process.env.TETHERS_SHOTS, 'tethers-open.png') }); }
  await page.click('[data-lumina="tether-more"]'); await page.waitForTimeout(200);
  ok((await rows()).length === 0, 'the mark folds the survey');
  await page.click('[data-lumina="tether"]'); await page.waitForTimeout(200);
  ok(bridge.opened.length === 1 && bridge.opened[0] === '/Volumes/T7/Asia/day3' && (await rows()).length === 0, 'one click on the tether goes straight into its newest folder', bridge.opened);
  await page.click('[data-lumina="tether-more"]'); await page.waitForSelector('[data-lumina="tether-folder"]');
  await page.click('[data-lumina="tether-folder"] >> nth=1'); await page.waitForTimeout(200);
  ok(bridge.opened[1] === '/Volumes/T7/Asia/day2', 'a click on a folder of the survey opens that one', bridge.opened);
  ok(!bridge.panels, 'no tether click asked for the folder panel', bridge.panels);
  const sq = await page.$$eval('[data-lumina="tether-tile"], [data-lumina="open-phone"], [data-lumina="open-folder"]', a => a.map(e => { const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; }));
  ok(sq.length === 3 && sq.every(([w, h]) => w > 150 && Math.abs(w - h) <= 1), 'Open: the drive, the phone and the folder are square tiles', sq);
  ok(!/Drop\b/.test(await page.$eval('[data-lumina="open-folder"]', e => e.innerText.split('\n')[0])) && (await page.$eval('[data-screen-label="0 Open"]', e => e.getAttribute('data-screen-label'))) === '0 Open', 'Open: no Drop tile; the page itself takes the drop');
  ok(!errors.length, 'no page errors', errors);
  await ctx.close();
  const twin = await open(browser, new Drives(), { size: [1280, 860], parity: true });
  await twin.page.waitForTimeout(1500);
  ok((await twin.page.$$('[data-lumina="tether"]')).length === 0, 'parity twin: no tethers, as the prototype');
  await twin.ctx.close();
} finally { await browser.close(); }
console.log(failed ? `FAIL ${failed}` : 'all ok'); process.exit(failed ? 1 : 0);
