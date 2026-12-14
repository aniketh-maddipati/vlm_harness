// Video's half of the one Export (one-export.mjs has the page itself): the Final Cut file it hands the Mac is the clips selected now,
// checked, with a picture of each, whichever way the window leaves; ⌘4 goes to the one page, and Details opens this page's own sheet.
//   node Tests/web/skim-one-export-browser.mjs      # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';
deadline('skim-one-export-browser', 240);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-oneout-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot'); fs.mkdirSync(dir);
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
// name, picture, seconds after 10:00. C0003 to C0005 are one view seconds apart; C0007 is upright
const V = [['C0001', 'smptebars=s=320x180', 0], ['C0002', 'mandelbrot=s=320x180', 60], ['C0003', 'testsrc2=s=320x180', 1200], ['C0004', 'testsrc2=s=320x180', 1212], ['C0005', 'testsrc2=s=320x180', 1224], ['C0006', 'color=c=0x2266aa:s=320x180', 1300], ['C0007', 'testsrc=s=180x320', 4000], ['C0008', 'rgbtestsrc=s=320x180', 4060]];
V.forEach(([n, f, t]) => { const q = path.join(dir, n + '.webm'), d = new Date(2026, 6, 14, 10, 0, t); execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', f + ':r=24', '-t', '3', '-c:v', 'libvpx-vp9', '-b:v', '150k', '-pix_fmt', 'yuv420p', q]); fs.utimesSync(q, d, d); });
let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
const p = await (await b.newContext({viewport:{width:1440, height:900}})).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
const wait = ms => p.waitForTimeout(ms), shot = n => process.env.OUT && p.screenshot({path:path.join(process.env.OUT, n + '.png')});
await p.addInitScript(() => {
  const ask = v => new Promise(r => setTimeout(() => r(v), 5)); window.__log = [];
  window.luminaSwitch = {current:'video', shared:true, shelf:true, out:true, put:o => window.__log.push({put:JSON.parse(JSON.stringify(o))}), go:(to, a) => window.__log.push({go:to})};
  window.lumina = {video:{exportPlace:() => ask({ask:true, finalCut:true, clips:'/Users/sam/Movies/shoot'}), exportSave:() => ask({ok:false, why:'not here'}), exportCheck:() => ask(null)}};
});
await p.goto('file://' + page); await wait(900); await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 90; k++) { await wait(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await wait(700); await p.mouse.move(700, 760); await wait(200);
const log = () => p.evaluate(() => window.__log), puts = async () => (await log()).filter(x => x.put).map(x => x.put), last = async () => (await puts()).slice(-1)[0], clear = () => p.evaluate(() => { window.__log = []; });
const sheet = () => p.evaluate(() => !!document.querySelector('[data-lumina="export-sheet"]')), clipsIn = t => (t.match(/<asset /g) || []).length;
ok(!(await puts()).some(x => x.n), 'nothing selected: nothing is handed over');
const keep = async () => { await p.keyboard.press('ArrowRight'); await wait(120); await p.keyboard.press('k'); };
await keep(); await wait(250); await keep(); for (let i = 0; i < 40 && !((await last()) || {}).n; i++) await wait(200); await wait(500);
let o = await last(); ok(o && o.n === 2 && o.ok && /\.fcpxml$/.test(o.name) && clipsIn(o.text) === 2, 'two clips selected: their Final Cut file is ready, checked, without opening Export');
ok(o.text.includes('/Users/sam/Movies/shoot/'), 'it points at the clips where they are');
ok(o.pics.length === 2 && o.pics.every(x => x.u.startsWith('data:image/jpeg') && x.a > 1), 'with a picture of each');
ok(!JSON.stringify(o.note || {}).includes('undefined') && o.note && o.note.kind === 'fcpxml', 'and the note for the list of saved files');
const at2 = o.at; await clear(); await keep(); await wait(60); await p.keyboard.press('Meta+4'); for (let i = 0; i < 30 && !(await log()).some(x => x.go); i++) await wait(100);
let G = await log(), gi = G.findIndex(x => x.go === 'export'), before = G.slice(0, gi).filter(x => x.put).slice(-1)[0];
ok(gi > 0 && before && before.put.n === 3 && before.put.at !== at2, '⌘4 a moment after a third: the file with three goes first, then the window');
ok(!(await sheet()), 'this page shows no sheet of its own'); ok(await p.evaluate(() => sessionStorage.getItem('lumina-out-from')) === 'video', 'Export will know the way back');
await wait(1700); await clear(); await keep(); await p.evaluate(() => document.querySelector('[data-lumina="side-photos"]').click()); await wait(700); G = await log(); gi = G.findIndex(x => x.go === 'photos');
ok(gi > 0 && G.slice(0, gi).some(x => x.put && x.put.n === 4), 'the switch to Photos hands it over too'); await wait(1700);
await clear(); for (let i = 0; i < 4; i++) { await p.keyboard.press('Meta+z'); await wait(150); } await wait(200); await p.keyboard.press('Meta+1'); await wait(200); G = await log(); gi = G.findIndex(x => x.go === 'import'); { const q = G.slice(0, gi).filter(x => x.put).slice(-1)[0]; ok(q && q.put.n === 0, 'all taken back: nothing is left to export'); }
// Details
const kept = await p.evaluate(() => { sessionStorage.setItem('lumina-out-own', '1'); return window.luminaSkimKeep.take(); }); await p.reload(); await wait(900); p.on('filechooser', f => f.setFiles(dir)); await p.evaluate(k => window.luminaSkimKeep.reopen(k), kept); for (let i = 0; i < 60 && !(await sheet()); i++) await wait(200);
ok(await sheet(), 'Details opens this page’s own sheet'); await shot('skim-details');
ok(!errs.length, 'no errors' + (errs.length ? ': ' + errs[0] : '')); await b.close(); fs.rmSync(T, {recursive:true, force:true}); console.log(fails ? 'FAILED ' + fails : 'all ok'); process.exit(fails ? 1 : 0);
