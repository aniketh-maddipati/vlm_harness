// Photos taken while the iPhone is on the cable (Debug builds): there is no switch for it; the quiet "iPhone · N arrived" in the
// key bar, and the copies the Mac made into the shoot's iPhone/ folder joining the open shoot in time order beside the camera
// frames. The real page in headless Chromium with a stand-in for phoneBrowse (the Mac's half: PhoneBrowseTests).
//   node Tests/web/phone-tether.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, makeJpegs, makeShoot, Bridge, open, deadline, tiff } from './lib.mjs';

deadline('phone-tether.mjs', +process.env.LUMINA_WEB_LIMIT || 180);
let fails = 0;
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (c || extra === undefined ? '' : '  ' + JSON.stringify(extra))); if (!c) fails++; };

// A phone JPEG: an APP1 Exif block (Model, DateTimeOriginal, Orientation) in front of the picture.
const phoneJpeg = (jpeg, date, orient = 1) => {
  const t = tiff({ date, model: 'iPhone 15 Pro', jpeg: Buffer.alloc(0), pad: 0, orient }).subarray(0, 4096);
  const app1 = Buffer.concat([Buffer.from([0xFF, 0xE1, 0, 0]), Buffer.from('Exif\0\0', 'latin1'), t]);
  app1.writeUInt16BE(app1.length - 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)]);
};

class PhoneBridge extends Bridge {
  state(extra = {}) { return Object.assign({ ask: false, link: 'ready', name: 'iPhone', allowed: true, n: 0, photos: 0, clips: 0, counts: {}, arrived: 0, coming: 0, missed: 0, line: '', needs: false, waits: null, why: null, copying: null }, extra); }
  async handle(msg) { return msg.op === 'phoneBrowse' ? this.state() : super.handle(msg); }
}

const browser = await pw.chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const tmp = fs.mkdtempSync(path.join(process.env.LUMINA_HARNESS_TMP || os.tmpdir(), 'lumina-tether-'));
try {
  const shoot = path.join(tmp, 'Wedding');
  const jpegs = await makeJpegs(browser, 14);
  makeShoot(shoot, jpegs);                                   // DSC01001…DSC01012.ARW, 10:00:00 … 10:36:40
  const bridge = new PhoneBridge();
  const { page, errors } = await open(browser, bridge, { prefs: { rating: 4, adv: true, tsz: 1, enter: true } });
  await page.evaluate(() => { const l = __lumina.logic(); l.setState({ glance: false, prefsOn: false, faq: false }); if (l.tourEnd) l.tourEnd(); });
  await page.waitForTimeout(200);
  bridge.pending = shoot; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length === 12 && !l.state.realLoad && l.state.realInfo; }, null, { timeout: 30000 });

  await page.evaluate(() => __lumina.logic().setState({ phonePage: true })); await page.waitForTimeout(150);
  ok(await page.evaluate(() => !document.querySelector('[data-lumina="tether-iphone"]') && !/Tether/.test(document.body.innerText)), 'Phone photos: no Tether switch');
  await page.evaluate(() => __lumina.logic().setState({ phonePage: false })); await page.waitForTimeout(100);

  // A shot from the phone: copied into Wedding/iPhone/ by the Mac, then named to the page
  fs.mkdirSync(path.join(shoot, 'iPhone'));
  const shot = phoneJpeg(jpegs[13], '2026:09:01 10:31:30', 6);   // between DSC01009 (10:31:00) and DSC01010 (10:33:10)
  fs.writeFileSync(path.join(shoot, 'iPhone', 'IMG_4001.JPG'), shot);
  await page.evaluate(st => __lumina.phoneBrowseState(st), bridge.state({ line: 'iPhone · 1 arrived', arrived: 1 }));
  await page.evaluate(L => __lumina.phoneArrived(L), { name: 'Wedding', files: [{ rel: 'Wedding/iPhone/IMG_4001.JPG', size: shot.length }], xmp: [], others: [], onCard: false, skippedXmp: [], unreadableXmp: [], add: true, source: 'iPhone', workers: 4 });
  await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length === 13 && !l.state.realLoad; }, null, { timeout: 30000 });
  await page.waitForTimeout(300);
  const s = await page.evaluate(() => {
    const l = __lumina.logic(), ps = l.data.order.map(id => l.data.byId[id]), ph = ps.find(p => /IMG_4001/.test(p.name || p.file || ''));
    const sony6 = ps.find(p => p.name === 'DSC01007.ARW' || p.file === 'DSC01007.ARW');
    return { sony6: sony6 && sony6.portrait, n: ps.length, order: ps.map(p => p.name || p.file), ph: ph && { date: ph.date10 + ' ' + ph.sec, lg: ph.lg, nopv: !!ph.nopv, unread: !!ph.unread, model: ph.model, portrait: ph.portrait, src: !!ph.src } };
  });
  ok(s.n === 13 && s.ph, 'the shot joins the open shoot: 13 photos', s.n);
  ok(s.ph && !s.ph.nopv && !s.ph.unread && s.ph.src, 'the phone JPEG is read: a picture, not a grey tile', s.ph);
  ok(s.ph && /10:31:30/.test(s.ph.date) && /iPhone/.test(s.ph.model || ''), 'its Exif is read: the shutter time and the phone', s.ph);
  ok(s.ph && /ori=6/.test(s.ph.lg) && s.ph.portrait === s.sony6, 'Orientation 6 is honoured as for a camera frame turned the same way (DSC01007)', { ph: s.ph, sony6: s.sony6 });
  const i = s.order.indexOf('IMG_4001.JPG');
  ok(i > 0 && s.order[i - 1] === 'DSC01009.ARW' && s.order[i + 1] === 'DSC01010.ARW', 'in time order beside the camera frames (between 10:31:00 and 10:33:10)', s.order.slice(Math.max(0, i - 1), i + 2));

  // The quiet count in the key bar (once the read's own note has gone)
  await page.evaluate(() => __lumina.logic().setState({ readNote: false })); await page.waitForTimeout(200);
  const bar = await page.evaluate(() => { const e = document.querySelector('[data-lumina="live"]'); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; });
  ok(/iPhone · 1 arrived/.test(bar), 'the key bar says iPhone · 1 arrived', bar);

  // Unplugged before anything else: nothing to say
  await page.evaluate(st => __lumina.phoneBrowseState(st), bridge.state({ link: 'none' })); await page.waitForTimeout(200);
  ok(!/iPhone ·/.test(await page.evaluate(() => { const e = document.querySelector('[data-lumina="live"]'); return e ? e.textContent : ''; })), 'no line, no count');

  ok(!errors.length, 'no page errors', errors.slice(0, 3));
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(fails ? `phone-tether: ${fails} FAIL` : 'phone-tether: all ok');
process.exit(fails ? 1 : 0);
