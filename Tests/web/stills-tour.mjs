// The in-app tour (Lumina/Sets/SetsTourRunner.swift, Debug only), its page side headless: the same script the Mac evaluates,
// taken from the Swift file, on the real Pick page with the ask line and a 12-photo shoot (two bursts, faces in them). Every step runs
// through the page's own handlers (window key events, the ask line's askGo, luminaCommand, bgHover), a screenshot after each as
// the Mac's snapshot, and at the end the decisions, undo, step, the ask history and "uses" are as the tour found them.
//   node Tests/web/stills-tour.mjs [--shots DIR]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, tiff, Bridge, ROOT } from './lib.mjs';
deadline('stills-tour.mjs', 240);
const fails = [], ok = (c, msg, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + msg + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(msg); };

// 12 photos, three bursts a second apart (0-2, 6-7, 9-10: one picture, shifted a little), faces in them
const browser = await pw.chromium.launch();
const N = 12, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-tour-')), dir = path.join(tmp, 'Mehendi');
fs.mkdirSync(dir, { recursive: true });
const names = Array.from({ length: N }, (_, i) => 'DSC0' + (7001 + i) + '.ARW'), rel = i => 'Mehendi/' + names[i];
const T = ['18:02:00', '18:02:01', '18:02:02', '18:10:00', '18:15:00', '18:20:00', '18:30:00', '18:30:01', '18:40:00', '18:45:00', '18:45:01', '18:58:00'];
const p0 = await browser.newPage();
const jpegs = (await p0.evaluate(n => { const base = [0, 0, 0, 3, 4, 5, 6, 6, 8, 9, 9, 11], r = []; for (let i = 0; i < n; i++) { const b = base[i], c = document.createElement('canvas'); c.width = 640; c.height = 427; const x = c.getContext('2d');
  x.fillStyle = `hsl(${b * 37 % 360},45%,${32 + (b % 4) * 7}%)`; x.fillRect(0, 0, 640, 427);
  for (let k = 0; k < 50; k++) { x.fillStyle = `hsl(${(b * 13 + k * 29) % 360},70%,${(k * 7) % 100}%)`; x.fillRect((k * 53 + b * 11) % 600 + (i - b) * 2, (k * 31) % 400, 18 + (k % 5) * 6, 18 + (k % 3) * 9); }
  r.push(c.toDataURL('image/jpeg', 0.9).split(',')[1]); } return r; }, N)).map(b => Buffer.from(b, 'base64')); await p0.close();
jpegs.forEach((j, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:11:29 ' + T[i], jpeg: j })));
const bridge = new Bridge();
bridge.faces = {}; for (const i of [0, 1, 2, 6, 7, 9, 10]) bridge.faces[rel(i)] = [{ id: 'face-1', kind: 'face', box: [0.4, 0.3, 0.15, 0.2], eyes: i === 1 ? 0.2 : 0.9 }];
bridge.tags = {}; for (let i = 0; i < N; i++) bridge.tags[rel(i)] = { labels: ['people'], faces: bridge.faces[rel(i)] ? 1 : 0, text: [] };
const { page } = await open(browser, bridge, { ask: true });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
// the cursor on a single photo, arrived at by → (the page's first ⏎ after a cursor set from code keeps without moving on, with real keys too)
await page.evaluate(n => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null, cur: l.data.order.find(id => l.data.byId[id].path.endsWith(n)) }); }, names[2]);
await page.waitForTimeout(200);
await page.evaluate(() => { for (const t of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(t, { key: 'ArrowRight', code: 'ArrowRight', bubbles: true })); });
await page.waitForTimeout(300);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
const finish = async () => { fs.rmSync(tmp, { recursive: true, force: true }); await browser.close(); console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok'); process.exit(fails.length ? 1 : 0); };

const swift = fs.readFileSync(path.join(ROOT, 'Lumina/Sets/SetsTourRunner.swift'), 'utf8');
const m = /\/\/ BEGIN tour\.js\n([\s\S]*?)\/\/ END tour\.js/.exec(swift);
ok(!!m, 'the tour script is in SetsTourRunner.swift between its markers');
ok(/^#if DEBUG\n/.test(swift) && /#endif\s*$/.test(swift), 'SetsTourRunner.swift is Debug only (#if DEBUG around the whole file)');
const root = fs.readFileSync(path.join(ROOT, 'Lumina/Sets/SetsRootView.swift'), 'utf8');
const dbg = root.split('#if DEBUG').slice(1).map(x => x.split('#endif')[0]);
ok(dbg.some(x => /SetsTourRunner\.shared\.attach/.test(x)) && !/SetsTourRunner/.test(dbg.reduce((t, x) => t.replace(x, ''), root)), 'SetsRootView attaches the tour inside #if DEBUG only');

await wait(1200);
await L(s => { (0, eval)(s); }, m[1]);
ok(await L(() => ['begin', 'step', 'end', 'run', 'paint'].every(k => typeof window.__luminaTour[k] === 'function')), 'window.__luminaTour has begin, step, end, run, paint');

const si = process.argv.indexOf('--shots'), shots = si > 0 ? process.argv[si + 1] : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const before = await L(() => { const l = __lumina.logic(), s = l.state; return { dec: JSON.stringify([s.marks, s.stars || {}, s.labels || {}, s.flags || {}, s.cuts || {}]), undo: s.undo.length, view: s.view, cur: s.cur, hist: localStorage.getItem('lumina-ask-history'), uses: localStorage.getItem('lumina-ask-uses') }; });
const t0 = Date.now();
const b = await L(() => window.__luminaTour.begin());
ok(!b.error && b.steps.length === 17 && b.photos === N, 'begin: 17 steps on the 12-photo shoot', b);
const rows = [];
for (let i = 0; i < (b.steps || []).length; i++) {
  rows.push(await L(i => window.__luminaTour.step(i), i));
  if (shots) await page.screenshot({ path: path.join(shots, b.steps[i] + '.png') });
}
const end = await L(() => window.__luminaTour.end());
const ms = Date.now() - t0;
for (const r of rows) console.log('     ' + [r.id, r.pass ? 'pass' : 'FAIL', r.ms + ' ms', r.view, r.note, r.line ? '“' + r.line + '”' : ''].filter(Boolean).join(' · '));
const row = id => rows.find(r => r.id === id) || {};
ok(rows.every(r => typeof r.ms === 'number' && 'line' in r && 'footer' in r), 'every step: ms, line and footer text');
// the tour drives the page (each key reached it, each view came up); whether a step matches live-loop's expectation is the
// page's business and goes into tour.json as pass / fail, so only the steps whose outcome this shoot fixes are held here
for (const id of ['01-sort', '02b-out-next', '03-stars-label', '04a-burst-pass', '04c-hover-frame', '05-esc', '07a-temp-view', '07b-temp-esc', '08-save-sheet', '09-undo-all'])
  ok(row(id).pass === true, id + ' passes on the page', row(id));
ok(/kept true/.test(row('02a-keep-next').note), '02a: ⏎ reached the page (the photo is kept)', row('02a-keep-next'));
ok(/^faces \d/.test(row('04b-next-burst').note) && /Bursts/.test(row('04b-next-burst').footer), '04b: ⏎ in the burst pass, faces read for the burst on screen', row('04b-next-burst'));
ok(rows.every(r => typeof r.pass === 'boolean' && typeof r.note === 'string' && r.id), 'every step says pass or fail, with a note');
ok(rows.filter(r => /^06/.test(r.id)).every(r => r.kind && r.kind !== 'no answer in 8 s'), 'every ask (06a–e) answered', rows.filter(r => /^06/.test(r.id)).map(r => [r.id, r.kind]));
ok(!rows.some(r => /threw|page error/.test(r.note || '')), 'no step threw, no page error screen', rows.map(r => r.note));
ok(end.restored && end.decisionsSame && end.undoSame && end.viewSame, 'end: decisions, undo and step as found', end);
const after = await L(() => { const l = __lumina.logic(), s = l.state; return { dec: JSON.stringify([s.marks, s.stars || {}, s.labels || {}, s.flags || {}, s.cuts || {}]), undo: s.undo.length, view: s.view, cur: s.cur, hist: localStorage.getItem('lumina-ask-history'), uses: localStorage.getItem('lumina-ask-uses'), own: Object.prototype.hasOwnProperty.call(l, 'askHAdd') || Object.prototype.hasOwnProperty.call(l, 'askUse'), ask: s.ask, tv: !!s.tv, bg: !!s.bg }; });
ok(after.dec === before.dec && after.undo === before.undo && after.view === before.view && after.cur === before.cur, 'the page: decisions, undo depth, step and cursor unchanged', { before, after });
ok(after.hist === before.hist && after.uses === before.uses && !after.own, 'the ask history and "uses" untouched, the page\'s own methods back');
ok(!after.ask && !after.tv && !after.bg, 'the line at rest, no temp view, no burst pass');
ok(ms < 60000, 'the whole tour in under 60 s (' + ms + ' ms)');
ok((await L(() => window.__luminaTour.end())).restored === false, 'end() twice: says it was not begun');

// 02a with the cursor on a photo already kept (e1331df4's live run): ⏎ adds no keeper, the photo under the cursor stays kept
const pre = await L(() => { const l = __lumina.logic(), id = l.data.order[3], m = l.state.marks; const was = m[id]; l.setState({ marks: Object.assign({}, m, { [id]: 'keep' }), cur: id }); return { id, was: was === undefined ? null : was }; });
await wait(150);
const b2 = await L(() => window.__luminaTour.begin());
await L(() => window.__luminaTour.step(0));
const k2 = await L(() => window.__luminaTour.step(1));
await L(() => window.__luminaTour.end());
ok(k2.pass === true && /\(was kept\)/.test(k2.note), '02a passes when the cursor starts on a photo already kept', k2);
await L(p => { const l = __lumina.logic(), m = Object.assign({}, l.state.marks); if (p.was == null) delete m[p.id]; else m[p.id] = p.was; l.setState({ marks: m }); }, pre);
const pt = await L(() => window.__luminaTour.paint(1500));
ok(pt.raf === true && typeof pt.tiles === 'number' && pt.ms <= 1700, 'paint(): two frames came, the tiles in view decoded, within its limit', pt);
await finish();
