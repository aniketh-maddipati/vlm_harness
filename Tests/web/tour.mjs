// The in-app tour (Lumina/Sets/SetsTour.swift, Debug only), its page side headless: the same script the Mac evaluates,
// taken from the Swift file, on the real Pick page with the ask line, a 9-photo shoot (one burst of 3), Vision's tags and
// the image match stubbed. Every shot runs (keys as KeyboardEvents into the page, asks through the line's own ⏎ path,
// steps and ⌘Z through __lumina.command), the ones this shoot can show pass, and end() leaves undo, decisions, the step,
// the ask history and "uses" as they were.
//   node Tests/web/tour.mjs
import fs from 'fs'; import path from 'path';
import { askSetup } from './ask-lib.mjs';
import { ROOT } from './lib.mjs';
const { ok, start, finish } = await askSetup('tour.mjs', 240);

const swift = fs.readFileSync(path.join(ROOT, 'Lumina/Sets/SetsTour.swift'), 'utf8');
const m = /\/\/ BEGIN tour\.js\n([\s\S]*?)\/\/ END tour\.js/.exec(swift);
ok(!!m, 'the tour script is in SetsTour.swift between its markers');
ok(/^#if DEBUG\n/.test(swift) && /#endif\s*$/.test(swift), 'SetsTour.swift is Debug only (#if DEBUG around the whole file)');

const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW';
const prep = b => { b.siglip = {}; b.tags = {}; for (let i = 0; i < 9; i++) { b.siglip[rel(i)] = { people: i < 5 ? 0.6 : 0.001 }; b.tags[rel(i)] = { labels: i < 5 ? ['people'] : ['street'] }; } };
const { page, L, wait } = await start(true, { prep });
await wait(1200);
await L(s => { (0, eval)(s); }, m[1]);
const before = await L(() => { const l = __lumina.logic(), s = l.state; return { marks: JSON.stringify(s.marks), stars: JSON.stringify(s.stars || {}), labels: JSON.stringify(s.labels || {}), undo: s.undo.length, view: s.view,
  hist: localStorage.getItem('lumina-ask-history'), uses: localStorage.getItem('lumina-ask-uses') }; });
const list = await L(() => window.__luminaTour.begin({ shoot: 'test' }));
ok(list.length === 17 && list[0].id === '01' && list[list.length - 1].id === '09', '17 shots, 01 … 09', list.map(x => x.id));
const recs = [];
for (const x of list) { const r = await L(k => window.__luminaTour.shot(k), x.k); await L(k => window.__luminaTour.after(k), x.k); recs.push(r);
  console.log('     ' + [r.id, r.name, r.pass ? 'pass' : 'FAIL ' + r.why, r.ms + ' ms', r.answer ? '“' + r.answer + '”' : '', r.errors.join(' | ')].filter(Boolean).join(' · ')); }
const R = id => recs.find(r => r.id === id) || {};
ok(R('04a').pass || /no burst pass/.test(R('04a').why), 'burst pass: opens, or says why (this shoot has no burst the pass takes)', R('04a'));
for (const id of ['01', '02a', '02b', '03', '05', '07a', '07b', '08', '09']) ok(R(id).pass === true, 'shot ' + id + ' ' + R(id).name + ' passes', R(id));
ok(['06a', '06b', '06c', '06d', '06e'].every(id => R(id).answer != null && !/…$/.test(R(id).answer)), 'every ask answered', recs.filter(r => r.ask).map(r => [r.id, r.answer]));
ok(recs.every(r => typeof r.ms === 'number' && r.file === r.id + '-' + r.name), 'every shot has its time and file name');
ok(recs.every(r => !r.errors.length), 'no console errors', recs.flatMap(r => r.errors));
const end = await L(() => window.__luminaTour.end());
ok(end.pass && end.undoAtStart && end.decisionsAsFound && end.viewAsFound, 'end: undo, decisions and step as they were', end);
const after = await L(() => { const l = __lumina.logic(), s = l.state; return { marks: JSON.stringify(s.marks), stars: JSON.stringify(s.stars || {}), labels: JSON.stringify(s.labels || {}), undo: s.undo.length, view: s.view,
  hist: localStorage.getItem('lumina-ask-history'), uses: localStorage.getItem('lumina-ask-uses'), own: Object.prototype.hasOwnProperty.call(l, 'askHAdd') }; });
ok(after.marks === before.marks && after.stars === before.stars && after.labels === before.labels && after.undo === before.undo && after.view === before.view, 'the page: marks, stars, labels, undo depth, step unchanged', { before, after });
ok(after.hist === before.hist && after.uses === before.uses && !after.own, 'ask history and "uses" untouched, the page\'s methods back');
await finish();
