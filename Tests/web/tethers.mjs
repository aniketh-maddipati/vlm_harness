// Open's tethers (the Mac app only): the cards and drives plugged in show as one-click chips with the date of their
// newest RAW; a click opens the survey (folders that hold RAWs, newest first); a click on a folder opens it in Pick;
// a drive Lumina has not been let into asks once. The prototype's twin in parity mode shows none.
//   node Tests/web/tethers.mjs            (TETHERS_SHOTS=<dir> also saves a screenshot)
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, Bridge, open, deadline, makeJpegs, tiff } from './lib.mjs';
deadline('tethers', +process.env.LUMINA_WEB_LIMIT || 120);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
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
      case 'filesPlaceAdd': this.asked.push(msg.at); (this.askedWhy = this.askedWhy || []).push(msg.why == null ? null : msg.why); this.let[msg.at] = true; return this.places();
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
  // Open owns Open (2026-12-02, the owner's finding): letting a drive in is access, never the export's panel; nothing on the Open
  // screen reaches Save to, and the dock's own calls do nothing while no shoot is open.
  ok(JSON.stringify(bridge.askedWhy) === '[null]' && !bridge.calls.some(c => /^files(SaveTo|CopyInto)|^writeInto|^writeSidecars/.test(c)), 'Open: the drive tile asks for access (filesPlaceAdd without why), never Save to, a copy or a write', [bridge.askedWhy, bridge.calls.filter(c => /^files|^write/.test(c))]);
  { const n = bridge.calls.length; await page.evaluate(() => { const l = __lumina.logic(); l.hoChoose(); l.hoSaveToSet('ask'); l.hoSaveToSet('set', '/Volumes/T7'); l.hoTether('/Volumes/T7'); l.hoNativeTo(''); }); await page.waitForTimeout(300);
    ok(bridge.calls.length === n && (await page.$$('[data-lumina="save-dock"]')).length === 0, 'Open: the dock\'s Choose…, Save to and tether calls do nothing with no shoot open; no dock on the Open screen', bridge.calls.slice(n)); }
  const sq = await page.$$eval('[data-lumina="tether-tile"], [data-lumina="open-phone"], [data-lumina="open-folder"]', a => a.map(e => { const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; }));
  ok(sq.length === 3 && sq.every(([w, h]) => w > 150 && Math.abs(w - h) <= 1), 'Open: the drive, the phone and the folder are square tiles', sq);
  ok(!/Drop\b/.test(await page.$eval('[data-lumina="open-folder"]', e => e.innerText.split('\n')[0])) && (await page.$eval('[data-screen-label="0 Open"]', e => e.getAttribute('data-screen-label'))) === '0 Open', 'Open: no Drop tile; the page itself takes the drop');
  ok(!errors.length, 'no page errors', errors);
  await ctx.close();
  const twin = await open(browser, new Drives(), { size: [1280, 860], parity: true });
  await twin.page.waitForTimeout(1500);
  ok((await twin.page.$$('[data-lumina="tether"]')).length === 0, 'parity twin: no tethers, as the prototype');
  await twin.ctx.close();

  // ——— Save's dock (2026-12-02): the shoot as a source, the destinations cached (kept folders, drives let in whole, beside the
  // RAWs), a click tethers one (the keeps flow there: the same native Save to call as before), ⌘Z puts it back, × untethers,
  // and a reopen finds the destination cached and the tether kept.
  const FINALS = '/Users/me/Pictures/Finals';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-dock-')), shoot = path.join(tmp, 'Shoot'); fs.mkdirSync(shoot);
  (await makeJpegs(browser, 3)).forEach((j, i) => fs.writeFileSync(path.join(shoot, 'DSC0' + (1001 + i) + '.ARW'), tiff({ date: '2026:09:0' + (1 + i) + ' 10:00:00', jpeg: j })));
  class Dock extends Drives {
    constructor() { super(); this.let['/Volumes/T7'] = true; this.F = { saveTo: null, ask: true, sets: [], asks: 0 }; this.revealedDock = []; }
    places() { const p = super.places(); p.drives = p.drives.map(d => Object.assign({}, d, d.path === '/Volumes/T7' ? { free: 1e11, total: 1e12 } : {}));
      p.places = [{ name: 'Shoot', path: shoot, kind: 'shoot' }, { name: 'Finals', path: FINALS, kind: 'kept', free: 2e11, total: 5e11 }].concat(this.F.saveTo && this.F.saveTo !== FINALS ? [{ name: path.basename(this.F.saveTo), path: this.F.saveTo, kind: 'saveTo' }] : []);
      p.saveTo = this.F.saveTo; p.ask = this.F.ask; return p; }
    async handle(msg) {
      if (msg.op === 'openFolder') return Bridge.prototype.handle.call(this, msg);   // Drives swallows it (Open's tiles); here the shoot opens
      if (msg.op === 'filesSaveToAsk') { this.calls.push(msg.op); this.F.asks++; this.F.saveTo = null; this.F.ask = true; return this.places(); }
      if (msg.op === 'filesSaveToSet') { this.calls.push(msg.op); this.F.sets.push(msg.path); if (msg.path === shoot) { this.F.saveTo = null; this.F.ask = false; } else if (msg.path === FINALS || msg.path === '/Volumes/T7') { this.F.saveTo = msg.path; this.F.ask = false; } return this.places(); }
      if (msg.op === 'filesReveal') { this.calls.push(msg.op); this.revealedDock.push(msg.paths); return true; }
      if (msg.op === 'writeInto' && msg.label === 'jpeg') (this.jw = this.jw || []).push({ dir: msg.dir, names: (msg.files || []).map(f => f.name), all: JSON.stringify(msg.files || []) });   // then the stand-in's own answer
      return super.handle(msg);
    }
  }
  const dock = new Dock(), o2 = await open(browser, dock, { size: [1280, 860] }), p2 = o2.page;
  dock.pending = shoot; await p2.evaluate(() => __lumina.openFolder());
  await p2.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length === 3 && !l.state.realLoad; }, null, { timeout: 60000 });
  await p2.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await p2.waitForTimeout(400);
  for (let i = 0; i < 2; i++) { await p2.keyboard.press('Enter'); await p2.waitForTimeout(200); }
  await p2.evaluate(() => __lumina.command('stepSave')); await p2.waitForTimeout(1000);
  const look = () => p2.evaluate(() => { const q = s => document.querySelector(s), tx = s => { const e = q(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, all = s => [...document.querySelectorAll(s)];
    return { line: tx('[data-lumina="export-line"]'), srcs: all('[data-lumina="source-tile"]').map(e => [e.dataset.src, e.dataset.on]), to: tx('[data-lumina="tether-to"]'), un: !!q('[data-lumina="untether"]'),
      dests: all('[data-lumina="dest-tile"]').map(e => [e.dataset.path, e.dataset.on, (e.querySelector('[data-lumina="dest-free"]') || {}).textContent || '', (e.querySelector('[data-lumina="dest-path"]') || {}).textContent || '']), finder: all('[data-lumina="dest-finder"]').length,
      tethers: localStorage.getItem('lumina-v4-tethers'), sum: tx('[data-lumina="dock-sum"]') }; });
  let d = await look();
  ok(/^2 keeps · ~[\d.]+ [KMG]?B · asks where each time$/.test(d.line || '') && JSON.stringify(d.srcs) === '[["Shoot","0"]]' && d.to === 'asks where' && !d.un, 'dock: the shoot is the one source, not tethered: the line says "2 keeps · size · asks where each time"', d);
  ok(JSON.stringify(d.dests.map(x => x[0])) === JSON.stringify(['', FINALS, '/Volumes/T7']) && d.dests.every(x => x[1] === 'false') && d.dests[1][2] === '200 GB free of 500 GB' && d.dests[2][2] === '100 GB free of 1 TB' && d.dests[1][3] === '~/Pictures/Finals' && d.finder === 3 && /click a place · the keeps go there/.test(d.sum || ''),
    'dock: beside the RAWs, the kept folder and the drive let in whole are the destinations cached, each with its free space, its path and Finder; the card and the Mac\'s own disk are not', d);
  await p2.click('[data-lumina="dest-tile"] >> nth=1 >> [data-lumina="dest-finder"]'); await p2.waitForTimeout(200);
  ok(JSON.stringify(dock.revealedDock) === JSON.stringify([[FINALS]]) && (await look()).to === 'asks where', 'dock: Finder on a destination shows that folder and tethers nothing', [dock.revealedDock, (await look()).to]);
  await p2.click('[data-lumina="dest-choose"]'); await p2.waitForTimeout(300);
  ok(JSON.stringify(dock.askedWhy) === JSON.stringify(['save']), 'dock: Choose… asks the Mac for a folder as a Save-to one (filesPlaceAdd why: save), so the panel says so', dock.askedWhy);
  await p2.click('[data-lumina="dest-tile"] >> nth=1'); await p2.waitForTimeout(400); d = await look();
  ok(d.to === 'Finals' && d.un && /· to Finals$/.test(d.line || '') && d.dests[1][1] === 'true' && JSON.stringify(dock.F.sets) === JSON.stringify([FINALS]) && JSON.parse(d.tethers).Shoot.to === FINALS, 'dock: a click tethers the shoot to Finals: the line says so, the Mac\'s Save to is set by the same call, the tether is kept on the page', [d, dock.F]);
  await p2.evaluate(() => __lumina.command('undo')); await p2.waitForTimeout(400); d = await look();
  ok(d.to === 'asks where' && !d.un && dock.F.asks === 1 && /· asks where each time$/.test(d.line || ''), 'dock: ⌘Z puts the tether back (asks where again, through the Mac\'s own call)', [d, dock.F]);
  await p2.click('[data-lumina="dest-tile"] >> nth=2'); await p2.waitForTimeout(400); d = await look();
  ok(d.to === 'T7' && d.dests[2][1] === 'true' && dock.F.saveTo === '/Volumes/T7', 'dock: the drive tethers too', [d, dock.F]);
  await p2.click('[data-lumina="untether"]'); await p2.waitForTimeout(400); d = await look();
  ok(d.to === 'asks where' && dock.F.asks === 2 && dock.F.ask, 'dock: × untethers', [d, dock.F]);
  await p2.click('[data-lumina="dest-tile"] >> nth=2'); await p2.waitForTimeout(400);
  const dests0 = (await look()).dests.map(x => x[0]);
  // reopen: the destinations are still there (cached on the Mac), the tether still holds
  await p2.evaluate(() => __lumina.closeShoot()); await p2.waitForTimeout(300);
  dock.pending = shoot; await p2.evaluate(() => __lumina.openFolder());
  await p2.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length === 3 && !l.state.realLoad; }, null, { timeout: 60000 });
  await p2.evaluate(() => __lumina.command('stepSave')); await p2.waitForTimeout(1000); d = await look();
  ok(JSON.stringify(d.dests.map(x => x[0])) === JSON.stringify(dests0) && d.to === 'T7' && /· to T7$/.test(d.line || ''), 'dock: on reopen the destinations are the ones cached and the tether still holds', [d, dests0]);
  // ——— the Phone place and the proof line (2026-12-07): Phone is a tile like the places, a switch (one ⌘Z puts it back); its set is
  // JPEGs at 2048 px in a Phone folder at the place the keeps go to; after a save one line says how many files the Mac wrote and checked.
  const ph = () => p2.evaluate(() => { const q = s => document.querySelector(s), tx = s => { const e = q(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; };
    return { on: (q('[data-lumina="dest-phone"]') || { dataset: {} }).dataset.on, sub: tx('[data-lumina="phone-sub"]'), line: tx('[data-lumina="export-line"]'), dis: (q('[data-lumina="handoff-primary"]') || { getAttribute: () => null }).getAttribute('aria-disabled'),
      result: tx('[data-lumina="result-line"]'), proof: tx('[data-lumina="proof-line"]'), btn: !!q('[data-lumina="result-phone"]'), last: (q('[data-lumina="save-dock"]').lastElementChild || { dataset: {} }).dataset.lumina, dests: document.querySelectorAll('[data-lumina="dest-tile"]').length }; });
  let f = await ph();
  ok(f.on === 'false' && f.sub === 'JPEGs sized for a phone' && !/Phone/.test(f.line || '') && f.last === 'handoff-bar' && f.dests === 3 && !f.proof, 'phone: the Phone tile is a place of its own, off; the places are as they were, the Export tile is last, the proof line is empty before a save', f);
  await p2.click('[data-lumina="dest-phone"]'); await p2.waitForTimeout(300); f = await ph();
  ok(f.on === 'true' && f.sub === '2 JPEGs · 2048 px · sRGB' && /· to T7 \+ Phone$/.test(f.line || ''), 'phone: a click switches it on: the tile says 2 JPEGs · 2048 px · sRGB, the line ends "to T7 + Phone"', f);
  await p2.evaluate(() => __lumina.command('undo')); await p2.waitForTimeout(300); f = await ph();
  ok(f.on === 'false' && /· to T7$/.test(f.line || ''), 'phone: ⌘Z puts it back (off, the tether untouched)', f);
  await p2.click('[data-lumina="dest-phone"]'); await p2.click('[data-lumina="kind-xmp"]'); await p2.click('[data-lumina="kind-jpg"]'); await p2.waitForTimeout(300); f = await ph();
  ok(f.on === 'true' && f.dis === 'false' && /^2 keeps · ~[\d.]+ [KMG]?B · to T7 \+ Phone$/.test(f.line || ''), 'phone: with every kind off the Phone set alone is something to export (⏎ is live, the line counts it)', f);
  await p2.click('[data-lumina="kind-jpg"]'); await p2.waitForTimeout(200);
  await p2.evaluate(() => __lumina.logic().runExport1()); await p2.waitForTimeout(600); f = await ph();
  const jw = dock.jw || [];
  ok(jw.length === 2 && jw.every(w => w.dir === '/Volumes/T7') && JSON.stringify(jw[0].names) === JSON.stringify(['JPEG/DSC01001.jpg', 'JPEG/DSC01002.jpg']) && JSON.stringify(jw[1].names) === JSON.stringify(['Phone/DSC01001.jpg', 'Phone/DSC01002.jpg']) && /"px":2048/.test(jw[1].all),
    'phone: the save writes the JPEGs, then the Phone set: the same keeps at 2048 px in a Phone folder at the tethered place', jw.map(w => [w.dir, w.names]));
  ok(/2 for the phone → \/Volumes\/T7\/Phone$/.test(f.result || '') && f.proof === '4 files written · each read back and checked' && f.btn, 'phone: the result names the Phone folder, the proof line counts the files written (4: two JPEGs, two for the phone), Phone set in Finder is offered', f);
  await p2.click('[data-lumina="result-phone"]'); await p2.waitForTimeout(200);
  ok(JSON.stringify(dock.revealedDock[dock.revealedDock.length - 1]) === JSON.stringify(['/Volumes/T7/Phone']), 'phone: Phone set in Finder shows that folder', dock.revealedDock);
  // ——— the export conversation (2026-12-07): four short questions under the tiles. An answer is a click or a typed word and only sets what the
  // chips and the pattern show; the pattern (a folder per day, date + number names) shapes the JPEGs the Mac is asked for; kept by name, one click after.
  const tk = () => p2.evaluate(() => { const q = s => document.querySelector(s), tx = s => { const e = q(s); return e ? e.textContent.replace(/[ \t]+/g, ' ').trim() : null; }, all = s => [...document.querySelectorAll(s)], l = __lumina.logic();
    return { open: (q('[data-lumina="export-talk"]') || { dataset: {} }).dataset.open, q: tx('[data-lumina="talk-q"]'), opts: all('[data-lumina="talk-opt"]').map(e => e.dataset.id), crumbs: all('[data-lumina="talk-crumb"]').map(e => e.textContent.trim()), note: tx('[data-lumina="talk-note"]'), tree: tx('[data-lumina="talk-tree"]'),
      hint: (q('[data-lumina="talk-input"]') || {}).placeholder, kinds: ['raw', 'jpg', 'xmp'].map(k => q('[data-lumina="kind-' + k + '"]').getAttribute('aria-checked')).join(), phone: q('[data-lumina="dest-phone"]').dataset.on, pat: l.hoPat(), say: tx('[data-lumina="ho-say"]'),
      pats: all('[data-lumina="pattern-chip"]').map(e => [e.dataset.name, e.dataset.on]), kept: localStorage.getItem('lumina-v4-patterns'), line: tx('[data-lumina="export-line"]'), result: tx('[data-lumina="result-line"]') }; });
  const type = async t => { await p2.fill('[data-lumina="talk-input"]', t); await p2.press('[data-lumina="talk-input"]', 'Enter'); await p2.waitForTimeout(300); };
  let t = await tk();
  ok(t.open === 'false' && t.q === null && !t.crumbs.length && t.hint === 'How do you want to export?' && !t.pats.length, 'talk: closed it is one line that asks "How do you want to export?"; no question, no crumbs, no patterns yet', t);
  await p2.focus('[data-lumina="talk-input"]'); await p2.waitForTimeout(300); t = await tk();
  ok(t.open === 'true' && t.q === 'How do you want to export?' && same(t.opts, ['lr', 'jpg', 'phone', 'all', 'same']) && /beside|\/Volumes\/T7\//.test(t.tree || ''), 'talk: the field opens the first question with its five answers and what lands', t);
  await p2.click('[data-lumina="talk-opt"][data-id="jpg"]'); await p2.waitForTimeout(300); t = await tk();
  ok(t.kinds === 'false,true,false' && t.phone === 'false' && t.q === 'Rearrange the folders?' && same(t.crumbs, ['Finished JPEGs']) && /· to T7$/.test(t.line || ''), 'talk: "Finished JPEGs" sets the chips (JPEG alone, Phone off) and asks about the folders; the answer is a crumb', t);
  await type('by day'); t = await tk();
  ok(t.pat.fold === 'day' && t.q === 'Rename the files?' && /2026-09-01 JPEG\/DSC01001\.jpg/.test(t.tree || '') && /2 JPEG folders, one per day/.test(t.tree || ''), 'talk: typed "by day" is By day (not One folder): what lands is a folder for each day shot', t);
  await type('banana'); t = await tk();
  ok(t.q === 'Rename the files?' && /^Not one of these/.test(t.note || '') && t.pat.name === 'keep', 'talk: a word that is no answer changes nothing and says so', t);
  await p2.click('[data-lumina="talk-opt"][data-id="full"]'); await p2.waitForTimeout(300); t = await tk();
  ok(t.pat.name === 'full' && t.q === 'Save this as a pattern?' && /2026-09-01 JPEG\/20260901_0001_DSC01001\.jpg/.test(t.tree || '') && /^Finished JPEGs · by day · renamed · to T7$/.test(t.note || ''), 'talk: the names follow (date, number, old name) and the last question sums the pattern up', t);
  await p2.click('[data-lumina="talk-opt"][data-id="yes"]'); await p2.waitForTimeout(300); t = await tk();
  const PAT = 'Finished JPEGs · by day · renamed';
  ok(t.open === 'false' && same(t.pats, [[PAT, 'true']]) && !t.crumbs.length && JSON.parse(t.kept)[0].name === PAT && JSON.parse(t.kept)[0].to === '/Volumes/T7' && new RegExp('^Saved “' + PAT + '”').test(t.say || ''), 'talk: Save it keeps the pattern by name (the kinds, the folders, the names, the place) as one chip, on', t);
  dock.jw = []; await p2.evaluate(() => __lumina.logic().runExport1()); await p2.waitForTimeout(600); t = await tk();
  ok(dock.jw.length === 1 && dock.jw[0].dir === '/Volumes/T7' && same(dock.jw[0].names, ['2026-09-01 JPEG/20260901_0001_DSC01001.jpg', '2026-09-02 JPEG/20260902_0002_DSC01002.jpg']) && /2026-09-01 JPEG \+ 1 more/.test(t.result || ''),
    'talk: the save asks the Mac for the JPEGs as the pattern names them: a folder per day, date + number + old name', [dock.jw.map(w => w.names), t.result]);
  await p2.evaluate(() => __lumina.command('undo')); await p2.waitForTimeout(300); t = await tk();
  ok(t.pat.name === 'keep' && t.pat.fold === 'day' && same(t.pats, [[PAT, 'false']]) && same(t.crumbs, ['Finished JPEGs', 'By day']), 'talk: ⌘Z puts the last answer back (the names kept again); the pattern chip is no longer on, the crumbs say what holds', t);
  await p2.click('[data-lumina="kind-xmp"]'); await p2.click('[data-lumina="pattern-chip"]'); await p2.waitForTimeout(400); t = await tk();
  ok(t.kinds === 'false,true,false' && t.pat.fold === 'day' && t.pat.name === 'full' && same(t.pats, [[PAT, 'true']]) && /^Using “/.test(t.say || ''), 'talk: a click on the saved pattern sets the chips, the folders and the names as saved', t);
  await p2.evaluate(() => __lumina.command('undo')); await p2.waitForTimeout(300); t = await tk();
  ok(t.kinds === 'false,true,true' && t.pat.name === 'keep' && t.pat.fold === 'day', 'talk: one ⌘Z puts a used pattern back (the chips and the names as they were)', t);
  await p2.focus('[data-lumina="talk-input"]'); await type('finished jpegs'); t = await tk();
  ok(t.open === 'false' && same(t.pats, [[PAT, 'true']]) && t.pat.name === 'full', 'talk: typing a saved pattern\'s name uses it', t);
  await p2.click('[data-lumina="pattern-forget"]'); await p2.waitForTimeout(300); t = await tk();
  ok(!t.pats.length && t.kept === '[]' && same(t.crumbs, ['By day', 'Date + number + old name']), 'talk: × forgets the pattern; what holds stays, as crumbs', t);
  await p2.click('[data-lumina="talk-crumb"] >> nth=0'); await p2.waitForTimeout(300); await p2.click('[data-lumina="talk-opt"][data-id="one"]'); await p2.waitForTimeout(300); await p2.click('[data-lumina="talk-opt"][data-id="keep"]'); await p2.waitForTimeout(300);
  await p2.press('[data-lumina="talk-input"]', 'Escape'); await p2.waitForTimeout(300); t = await tk();
  ok(t.open === 'false' && t.pat.fold === 'one' && t.pat.name === 'keep' && !t.crumbs.length && t.kinds === 'false,true,false', 'talk: a crumb opens its question again; One folder and Keep names put the pattern back to plain; esc closes, and the page\'s keys did not run while typing', t);
  ok(!dock.calls.some(c => /^files(DirList|DirSearch|DirMake|DirRename|CopyInto|Trash|PutBack)$/.test(c)), 'dock: nothing was listed, searched, made, renamed, copied or trashed', dock.calls.filter(c => /^files/.test(c)));
  ok(!o2.errors.length, 'dock: no page errors', o2.errors);
  await o2.ctx.close(); fs.rmSync(tmp, { recursive: true, force: true });
} finally { await browser.close(); }
console.log(failed ? `FAIL ${failed}` : 'all ok'); process.exit(failed ? 1 : 0);
