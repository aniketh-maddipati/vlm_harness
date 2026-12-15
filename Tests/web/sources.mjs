// Open's sources add up (the Mac app): the first tile's folder opens the shoot and Open stays up; the next folder
// joins that shoot (its photos under "<shoot>/+<name>/…", read by the Mac from their own folder); what was kept
// stays kept; Sort is asked for with its button. Two folders holding the same file names stay apart.
//   node Tests/web/sources.mjs            (SOURCES_SHOTS=<dir> also saves a screenshot)
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, Bridge, open, deadline, list, makeJpegs, makeShoot } from './lib.mjs';
deadline('sources', +process.env.LUMINA_WEB_LIMIT || 180);
let failed = 0;
const ok = (c, name, extra) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${name}${c || extra === undefined ? '' : ' · ' + JSON.stringify(extra)}`); if (!c) failed++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-sources-')), A = path.join(tmp, 'T7', 'tripA'), B = path.join(tmp, 'T7', 'tripB'), C = path.join(tmp, 'card', 'DCIM'), D = path.join(tmp, 'disk', 'tripD');
const now = Math.floor(Date.now() / 1000);
// SetsBridge's `openFolder { at, add }` and SetsIngest's mounts: an added folder is listed under the open shoot's name.
class Sources extends Bridge {
  constructor() { super(); this.mounts = {}; this.adds = []; this.panels = 0; this.cardAsks = []; this.panelAdds = []; this.pick = null; this.drops = []; this.dropAsks = []; }
  async handle(msg) {
    switch (msg.op) {
      case 'filesPlaces': return { drives: [{ name: 'T7', path: path.join(tmp, 'T7'), card: false, ejectable: true, readOnly: false, granted: true }], places: [], saveTo: null, ask: false, home: '/Users/me' };
      case 'filesRawSurvey': return { folders: [{ path: A, rel: 'tripA', n: 12, last: now - 3600 }, { path: B, rel: 'tripB', n: 12, last: now - 90000 }], more: 0, done: true, volume: 'T' };
      case 'folderBeside': if (!this.finderCan) return { no: true }; this.finderOn = !this.finderOn; return { on: this.finderOn };
      case 'closeShoot': this.calls.push('closeShoot'); this.current = null; this.mounts = {}; return true;
      case 'cullCard': {
        this.calls.push('cullCard'); this.cardAsks.push(!!msg.add);
        if (!msg.add || !this.current) return false;
        const L = list(C), root = path.basename(this.current), name = '+' + path.basename(C), cut = L.name.length + 1, under = r => root + '/' + name + '/' + r.slice(cut);
        this.mounts[root + '/' + name] = C;
        return Object.assign({}, L, { name: root, files: L.files.map(f => ({ rel: under(f.rel), size: f.size })), xmp: [], others: L.others.map(under), onCard: true, add: true, source: path.basename(C), mount: name });
      }
      case 'openFolder':
        if (!msg.at && msg.drop) {      // SetsBridge: the next folder dropped on the window, in place of the panel
          const at = this.drops.shift(); this.dropAsks.push(!!msg.add); if (!at) return null;
          if (!msg.add || !this.current) { this.pending = at; return super.handle(msg); }
          const L = list(at), root = path.basename(this.current), name = '+' + path.basename(at), cut = L.name.length + 1, under = r => root + '/' + name + '/' + r.slice(cut);
          this.mounts[root + '/' + name] = at;
          return Object.assign({}, L, { name: root, files: L.files.map(f => ({ rel: under(f.rel), size: f.size })), xmp: [], others: L.others.map(under), add: true, source: path.basename(at), mount: name });
        }
        if (!msg.at) {
          this.panels++; this.panelAdds.push(!!msg.add);
          // The panel (SetsBridge: `add` with no `at`): the folder picked joins the open shoot; Cancel answers null.
          const at = this.pick; this.pick = null; if (!at || !msg.add || !this.current) return null;
          const L = list(at), root = path.basename(this.current), name = '+' + path.basename(at), cut = L.name.length + 1, under = r => root + '/' + name + '/' + r.slice(cut);
          this.mounts[root + '/' + name] = at;
          return Object.assign({}, L, { name: root, files: L.files.map(f => ({ rel: under(f.rel), size: f.size })), xmp: [], others: L.others.map(under), add: true, source: path.basename(at), mount: name });
        }
        if (msg.add && this.current) {
          const L = list(msg.at), root = path.basename(this.current), name = '+' + path.basename(msg.at), cut = L.name.length + 1, under = r => root + '/' + name + '/' + r.slice(cut);
          this.mounts[root + '/' + name] = msg.at; this.adds.push(msg.at); this.calls.push('openFolder'); (this.last = this.last || {}).openFolder = msg;
          return Object.assign({}, L, { name: root, files: L.files.map(f => ({ rel: under(f.rel), size: f.size })), xmp: L.xmp.map(x => ({ rel: under(x.rel), text: x.text })), others: L.others.map(under), add: true, source: path.basename(msg.at), mount: name });
        }
        this.pending = msg.at; return super.handle(msg);
      default: return super.handle(msg);
    }
  }
  resolve(rel) {
    const g = rel.split('/'), m = g.length > 2 && this.mounts[g[0] + '/' + g[1]];
    if (m) { const p = path.resolve(m, g.slice(2).join('/')); return p.startsWith(m + path.sep) ? p : null; }
    return super.resolve(rel);
  }
}
const browser = await pw.chromium.launch();
try {
  const jpegs = await makeJpegs(browser, 12);
  makeShoot(A, jpegs); makeShoot(B, jpegs); makeShoot(C, jpegs); makeShoot(D, jpegs);
  const bridge = new Sources();
  const { ctx, page, errors } = await open(browser, bridge, { size: [1280, 860], scale: 2 });
  const L = f => page.evaluate(f), text = sel => page.$$eval(sel, a => a.map(e => e.innerText.replace(/\s+/g, ' ').trim()));
  const read = n => page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad && !l._reading; }, n, { timeout: 60000 });
  await L(() => { const l = __lumina.logic(); if (l.tourEnd) l.tourEnd(); });
  await page.waitForFunction(() => { const t = document.querySelector('[data-lumina="tether"]'); return t && /tripA/.test(t.innerText); }, null, { timeout: 20000 });
  await page.click('[data-lumina="tether"]'); await read(12); await page.waitForTimeout(300);
  ok(await L(() => __lumina.logic().state.view) === 'import', 'the first source opens the shoot and Open stays up');
  ok(/^12 photos in this shoot$/.test((await text('[data-lumina="open-shoot-line"]'))[0] || ''), 'Open says what the shoot holds', await text('[data-lumina="open-shoot-line"]'));
  ok(/in this shoot/.test((await text('[data-lumina="tether"]'))[0] || ''), 'the drive\'s tile says it is in the shoot', await text('[data-lumina="tether"]'));
  // Keep one photo in Sort, then come back to Open for the next source.
  await page.click('[data-lumina="open-shoot-pick"]'); await page.waitForTimeout(400);
  ok(await L(() => __lumina.logic().state.view) === 'cull', 'Sort is asked for with its button');
  await page.keyboard.press('Shift+Enter'); await page.waitForTimeout(400);
  const kept1 = await L(() => { const l = __lumina.logic(); return l.kept().map(id => l.data.byId[id].path).sort(); });
  ok(kept1.length === 1 && /^tripA\/DSC0/.test(kept1[0]), 'a photo of the first source is kept', kept1);
  await L(() => __lumina.logic().setView('import')); await page.waitForTimeout(400);
  await page.click('[data-lumina="tether-more"]'); await page.waitForSelector('[data-lumina="tether-folder"]');
  await page.click('[data-lumina="tether-folder"] >> nth=1'); await read(24); await page.waitForTimeout(500);
  const st = await L(() => { const l = __lumina.logic(); return { view: l.state.view, paths: l.real.map(p => p.path), kept: l.kept().map(id => l.data.byId[id].path).sort() }; });
  ok(bridge.adds.length === 1 && bridge.adds[0] === B && bridge.last.openFolder.add === true, 'the second folder is asked for as an addition', bridge.adds);
  ok(st.view === 'import', 'adding a source leaves Open up', st.view);
  ok(st.paths.filter(p => /^tripA\/\+tripB\//.test(p)).length === 12 && st.paths.filter(p => !/\/\+/.test(p)).length === 12 && new Set(st.paths).size === 24, 'both folders are in one shoot; the same file names stay apart', st.paths.slice(0, 3));
  ok(JSON.stringify(st.kept) === JSON.stringify(kept1), 'what was kept before the addition is still kept', st.kept);
  ok(/^tripA 12 \+ tripB 12 · 24 photos in one shoot$/.test((await text('[data-lumina="open-shoot-line"]'))[0] || ''), 'Open counts each source', await text('[data-lumina="open-shoot-line"]'));
  const pv = await L(async () => { const l = __lumina.logic(), p = l.real.find(q => /\/\+tripB\//.test(q.path)); return { src: !!(p && p.src), unread: !!(p && p.unread) }; });
  ok(pv.src && !pv.unread, 'an added photo was read from its own folder (it has its picture)', pv);
  await page.click('[data-lumina="tether-folder"] >> nth=1'); await page.waitForTimeout(1500); await read(24);
  ok(await L(() => __lumina.logic().real.length) === 24 && bridge.adds.length === 2, 'the same folder added again adds nothing twice');
  if (process.env.SOURCES_SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(process.env.SOURCES_SHOTS, 'sources-open.png') }); }
  // The card joins the shoot that is open: its tile says Add to shoot, Open stays up, then the tile goes to Sort.
  await L(() => __lumina.card(true, { name: 'Untitled', photos: 12, bytes: 1e6, sony: true, path: '/Volumes/Untitled', model: 'ILCE-7M4', range: '' })); await page.waitForTimeout(300);
  const cardBtn = () => text('[data-lumina="card"] [role="button"]');
  ok(JSON.stringify(await cardBtn()) === JSON.stringify(['⏎ Add to shoot']), 'with a shoot open the Card tile offers Add to shoot (no Edit)', await cardBtn());
  // Going to Sort never adds the card (live-loop ccbb80ac: Sort on Open added a 58-photo card to a 236-photo shoot):
  // the shoot line's Sort, ⌘2 and the Sort step all return to the shoot exactly as it was.
  {
    const was = await L(() => { const l = __lumina.logic(); return { n: l.real.length, kept: l.kept().length }; });
    const back = () => L(() => __lumina.logic().setView('import')).then(() => page.waitForTimeout(250));
    const same = async how => {
      await page.waitForTimeout(600);
      const now = await L(() => { const l = __lumina.logic(); return { view: l.state.view, n: l.real.length, kept: l.kept().length, inS: !!window.lumina.cardInShoot }; });
      ok(now.view === 'cull' && now.n === was.n && now.kept === was.kept && !now.inS && !bridge.cardAsks.length, how + ' with a card in: Sort, the shoot as it was, the card not asked for', { was, now, asks: bridge.cardAsks });
    };
    await page.click('[data-lumina="open-shoot-pick"]'); await same('the shoot line\'s Sort'); await back();
    await page.keyboard.press('Meta+2'); await same('⌘2'); await back();
    await L(() => __lumina.logic().impStart('cull')); await same('the Sort step (impStart)'); await back();
    await L(() => __lumina.logic().impStart()); await same('impStart()'); await back();
  }
  await page.click('[data-lumina="card"] [role="button"]'); await read(36); await page.waitForTimeout(500);
  const cs = await L(() => { const l = __lumina.logic(); return { view: l.state.view, card: l.real.filter(p => /^tripA\/\+DCIM\//.test(p.path)).length, pic: l.real.filter(p => /\/\+DCIM\//.test(p.path)).every(p => p.src && !p.unread), kept: l.kept().map(id => l.data.byId[id].path).sort(), inS: window.lumina.cardInShoot }; });
  ok(bridge.cardAsks.length === 1 && bridge.cardAsks[0] === true && cs.card === 12, 'the card is asked for as an addition and its 12 photos join', { asks: bridge.cardAsks, cs });
  ok(cs.view === 'import' && cs.pic && cs.inS, 'Open stays up; the card\'s photos have their pictures', cs);
  ok(JSON.stringify(cs.kept) === JSON.stringify(kept1), 'what was kept is still kept', cs.kept);
  ok(/\+ DCIM 12 .*· 36 photos in one shoot$/.test((await text('[data-lumina="open-shoot-line"]'))[0] || ''), 'Open counts the card', await text('[data-lumina="open-shoot-line"]'));
  ok(JSON.stringify(await cardBtn()) === JSON.stringify(['⏎ Sort']) && /in this shoot/.test((await text('[data-lumina="card"]'))[0]), 'the Card tile says it is in this shoot', await text('[data-lumina="card"]'));
  await page.click('[data-lumina="card"] [role="button"]'); await page.waitForTimeout(400);
  ok(await L(() => __lumina.logic().state.view) === 'cull' && bridge.cardAsks.length === 1 && await L(() => __lumina.logic().real.length) === 36, 'its button now goes to Sort; the card is not read again');
  // ⌘Z takes the card back out: the shoot as it was before the add, what was kept still kept, the tile offers Add again.
  await page.keyboard.press('Meta+z'); await read(24); await page.waitForTimeout(400);
  const un = await L(() => { const l = __lumina.logic(); return { n: l.real.length, card: l.real.filter(p => /\/\+DCIM\//.test(p.path)).length, kept: l.kept().map(id => l.data.byId[id].path).sort(), inS: !!window.lumina.cardInShoot, say: l.state.toast || l.state.msg || '' }; });
  ok(un.n === 24 && un.card === 0 && !un.inS && JSON.stringify(un.kept) === JSON.stringify(kept1), '⌘Z takes the card out: 24 photos, none from the card, what was kept still kept', un);
  await L(() => __lumina.logic().setView('import')); await page.waitForTimeout(300);
  ok(JSON.stringify(await cardBtn()) === JSON.stringify(['⏎ Add to shoot']), 'after ⌘Z the Card tile offers Add to shoot again', await cardBtn());
  await page.click('[data-lumina="card"] [role="button"]'); await read(36); await page.waitForTimeout(500);
  ok(bridge.cardAsks.length === 2 && await L(() => __lumina.logic().real.length) === 36, 'added again: 36');
  ok(!bridge.panels, 'no click here asked for the folder panel', bridge.panels);
  // The Folder tile and ⌘O, with a shoot open: the folder picked in the panel joins it; Cancel changes nothing.
  await L(() => __lumina.logic().setView('import')); await page.waitForTimeout(300);
  ok(/adds to this shoot/.test((await text('[data-lumina="open-folder-sub"]'))[0] || ''), 'the Folder tile says it adds to this shoot', await text('[data-lumina="open-folder-sub"]'));
  bridge.pick = D; await page.click('[data-lumina="open-folder"]'); await read(48); await page.waitForTimeout(500);
  const fs2 = await L(() => { const l = __lumina.logic(); return { view: l.state.view, d: l.real.filter(p => /^tripA\/\+tripD\//.test(p.path)).length, kept: l.kept().map(id => l.data.byId[id].path).sort() }; });
  ok(bridge.panelAdds.length === 1 && bridge.panelAdds[0] === true && fs2.d === 12 && fs2.view === 'import', 'the Folder tile\'s pick joins the shoot and Open stays up', { adds: bridge.panelAdds, fs2 });
  ok(JSON.stringify(fs2.kept) === JSON.stringify(kept1), 'what was kept is still kept', fs2.kept);
  await L(() => __lumina.logic().openFolder(true)); await page.waitForTimeout(600);       // ⌘O, the panel cancelled
  ok(bridge.panelAdds.length === 2 && bridge.panelAdds[1] === true && await L(() => __lumina.logic().real.length) === 48 && await L(() => __lumina.logic().state.view) === 'import', '⌘O asks to add too; cancelled, nothing changes');
  // New shoot: the open one is saved and closed, Open is empty again, and the next source starts a shoot alone.
  const saves0 = bridge.calls.filter(c => c === 'saveSession').length;
  await page.click('[data-lumina="open-shoot-new"]'); await page.waitForTimeout(300);
  if (await L(() => !!(__lumina.logic().real || []).length)) {   // picks not saved: said beside the button, asked twice
    const w = (await text('[data-lumina="open-shoot-warn"]'))[0] || '', bt = (await text('[data-lumina="open-shoot-new"]'))[0] || '';
    ok(/\d+ picks? (is|are) not saved yet/.test(w) && /Close anyway/.test(bt), 'picks not saved: Open says so beside the button, which now reads Close anyway', { w, bt });
    await page.click('[data-lumina="open-shoot-new"]'); await page.waitForTimeout(300);
  }
  await page.waitForFunction(() => !(__lumina.logic().real || []).length, null, { timeout: 5000 });
  ok(bridge.calls.includes('closeShoot') && bridge.calls.filter(c => c === 'saveSession').length >= saves0 && !(await page.$('[data-lumina="open-shoot"]')) && await L(() => __lumina.logic().state.view) === 'import', 'New shoot closes the shoot and leaves Open empty');
  ok(/or drop anywhere/.test((await text('[data-lumina="open-folder-sub"]'))[0] || '') && !/in this shoot/.test((await text('[data-lumina="tether"]'))[0] || ''), 'the tiles no longer say they are in a shoot', await text('[data-lumina="tether"]'));
  if (!(await page.$('[data-lumina="tether-folder"]'))) await page.click('[data-lumina="tether-more"]');
  await page.waitForSelector('[data-lumina="tether-folder"]');
  await page.click('[data-lumina="tether-folder"] >> nth=1'); await read(12); await page.waitForTimeout(400);
  const adds0 = bridge.adds.length;
  const ns = await L(() => { const l = __lumina.logic(); return { paths: l.real.map(p => p.path), kept: l.kept().length, view: l.state.view }; });
  ok(ns.paths.every(p => /^tripB\/(?!\+)/.test(p)) && bridge.adds.length === adds0 && ns.view === 'import', 'the next source opens alone, as a new shoot', ns);
  // Folders dropped on the window (the Mac tells the page how many): with a shoot open each joins it; with none
  // the first opens a shoot and the rest join. Open stays up, and the panel is never asked for.
  const panels0 = bridge.panels;
  bridge.drops = [D]; await L(() => __lumina.dropped(1)); await read(24); await page.waitForTimeout(400);
  let dr = await L(() => { const l = __lumina.logic(); return { view: l.state.view, d: l.real.filter(p => /^tripB\/\+tripD\//.test(p.path)).length }; });
  ok(bridge.dropAsks.length === 1 && bridge.dropAsks[0] === true && dr.d === 12 && dr.view === 'import', 'a folder dropped with a shoot open joins it; Open stays up', { asks: bridge.dropAsks, dr });
  await page.click('[data-lumina="open-shoot-new"]'); await page.waitForTimeout(300);
  if (await L(() => !!(__lumina.logic().real || []).length)) { await page.click('[data-lumina="open-shoot-new"]'); await page.waitForTimeout(300); }
  await page.waitForFunction(() => !(__lumina.logic().real || []).length, null, { timeout: 5000 });
  bridge.drops = [A, D]; await L(() => __lumina.dropped(2)); await read(24); await page.waitForTimeout(400);
  dr = await L(() => { const l = __lumina.logic(); return { view: l.state.view, a: l.real.filter(p => /^tripA\/(?!\+)/.test(p.path)).length, d: l.real.filter(p => /^tripA\/\+tripD\//.test(p.path)).length }; });
  ok(dr.a === 12 && dr.d === 12 && dr.view === 'import' && JSON.stringify(bridge.dropAsks.slice(1)) === '[false,true]', 'two folders dropped with no shoot open: the first opens it, the second joins, Open stays up', { asks: bridge.dropAsks, dr });
  ok(bridge.panels === panels0, 'a drop never asks for the folder panel');
  ok(!errors.length, 'no page errors', errors);
  // The Folder tile where the Mac can place its folder panel beside Lumina: no sheet asked of the page; said on the
  // tile, closed by a second click or by the Mac after a drop.
  {
    const panels0 = bridge.panels; bridge.finderCan = true;
    await page.click('[data-lumina="open-folder"]'); await page.waitForTimeout(300);
    ok(bridge.finderOn === true && bridge.panels === panels0 && /click to close/.test((await text('[data-lumina="open-folder-sub"]'))[0] || ''), 'Folder tile: the panel opens beside Lumina, no sheet, the tile says how to close it', await text('[data-lumina="open-folder-sub"]'));
    await page.click('[data-lumina="open-folder"]'); await page.waitForTimeout(300);
    ok(bridge.finderOn === false && !/click to close/.test((await text('[data-lumina="open-folder-sub"]'))[0] || ''), 'a second click closes it');
    await page.click('[data-lumina="open-folder"]'); await page.waitForTimeout(300);
    await L(() => __lumina.folderBeside(false)); await page.waitForTimeout(200);
    ok(!/click to close/.test((await text('[data-lumina="open-folder-sub"]'))[0] || ''), 'the Mac closing it after a drop clears the tile');
    bridge.finderCan = false;
  }
  await ctx.close();
} finally { await browser.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `FAIL ${failed}` : 'all ok'); process.exit(failed ? 1 : 0);
