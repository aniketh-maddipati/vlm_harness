// The ask phrase runner (Lumina/Sets/SetsAskRunner.swift, Debug only), its page side headless: the same script the Mac
// evaluates, taken from the Swift file, on the real Pick page with the ask line, a 9-photo shoot, Vision's tags and the image
// match stubbed. The phrase list parses (markdown numbered lines, "·" lists, tiers; JSONL; JSON); run() drives the line's
// own ⏎ path with no key events and reports per phrase the typed count and the count after ⏎, the kind, times, a "not a word
// it knows" note, errors; between phrases and at the end the decisions, undo, view, history and "uses" are as it found them.
//   node Tests/web/ask-runner.mjs [--dump result.json]
import fs from 'fs'; import path from 'path';
import { askSetup } from './ask-lib.mjs';
import { ROOT } from './lib.mjs';
const { ok, start, finish } = await askSetup('ask-runner.mjs', 240);

const swift = fs.readFileSync(path.join(ROOT, 'Lumina/Sets/SetsAskRunner.swift'), 'utf8');
const m = /\/\/ BEGIN askrun\.js\n([\s\S]*?)\/\/ END askrun\.js/.exec(swift);
ok(!!m, 'the runner script is in SetsAskRunner.swift between its markers');
ok(/^#if DEBUG\n/.test(swift) && /#endif\s*$/.test(swift), 'SetsAskRunner.swift is Debug only (#if DEBUG around the whole file)');
const script = m[1];

const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW';
const SF = [1, 3, 4];
const prep = b => { b.siglip = {}; b.tags = {}; for (let i = 0; i < 9; i++) { b.siglip[rel(i)] = { storefront: SF.includes(i) ? 0.6 : 0.001, storefronts: SF.includes(i) ? 0.6 : 0.001 }; b.tags[rel(i)] = { labels: SF.includes(i) ? ['storefront', 'street'] : ['street'] }; }
  b.siglipQuick = { storefronts: { [rel(1)]: 0.6 } }; };   // the quick count finds 1, the checked one 3: ⏎ shows the quick 1 (no 4B check on a found answer)
const S = await start(true, { prep }), { page, L, wait } = S;
await wait(1200);
await L(s => { (0, eval)(s); }, script);
ok(await L(() => typeof window.__luminaAskRun.run === 'function' && typeof window.__luminaAskRun.parse === 'function'), 'window.__luminaAskRun has parse and run');

// 1. the phrase list
const md = `# Ask fast lane — phrase list\nShoot: x (236; view only). Per phrase: time, count.\n\n## Tier A (owner live failures)\n1. family formals, compare\n2. anything I missed?\n14. best of this row\n\n## Tier B (prosim)\nthe rings · the kiss · eyes closed ·\nshopfronts\n`;
const P = await L(t => window.__luminaAskRun.parse(t), md);
ok(JSON.stringify(P.map(p => p.q)) === JSON.stringify(['family formals, compare', 'anything I missed?', 'best of this row', 'the rings', 'the kiss', 'eyes closed']), 'markdown: numbered lines and a "·" list, nothing else', P.map(p => p.q));
ok(P[0].tier === 'Tier A' && P[3].tier === 'Tier B', 'markdown: the ## heading is the tier', P.map(p => p.tier));
const J = await L(t => window.__luminaAskRun.parse(t), '{"q":"storefronts","tier":"A"}\n"show the rejects"\n{"phrase":"golden hour"}');
ok(JSON.stringify(J.map(p => p.q)) === '["storefronts","show the rejects","golden hour"]' && J[0].tier === 'A', 'JSONL: objects and strings', J);
ok((await L(t => window.__luminaAskRun.parse(t), '["a b", {"q":"c"}]')).length === 2, 'JSON array');

// 2. a run
const before = await L(() => { const l = __lumina.logic(), s = l.state; return { marks: JSON.stringify(s.marks), undo: s.undo.length, view: s.view, hist: localStorage.getItem('lumina-ask-history'), uses: localStorage.getItem('lumina-ask-uses'), ask: s.ask }; });
const list = ['storefronts', 'keep the storefronts', 'zorblax quuxes', 'compare these side by side', 'show the rejects', 'by day'].join('\n') ;
const t0 = Date.now();
const R = await L(t => window.__luminaAskRun.run(t, {}), list.split('\n').map(q => JSON.stringify(q)).join('\n'));
const ms = Date.now() - t0;
const di = process.argv.indexOf('--dump'); if (di > 0) fs.writeFileSync(process.argv[di + 1], JSON.stringify(R));   // the result as the Mac logs it (Tools/askrun/ask_run.py's input)
ok(!R.error && R.rows.length === 6, 'run: one row per phrase', R.error || R.rows.length);
const row = q => R.rows.find(r => r.q === q) || {};
for (const r of R.rows) console.log('     ' + [r.i, r.q, r.kind, 'typed ' + r.typedN, '⏎ ' + r.goN, r.firstMs + '/' + r.settledMs + ' ms', r.notWord ? 'not-a-word' : '', r.errors.length ? r.errors.join(' | ') : '', '“' + r.text + '”'].join(' · '));
// ⏎ shows the quick match's answer at once (the speed rule, 2026-12-03): the count typed is the count shown, so no B1
ok(['view', 'arrange'].includes(row('storefronts').kind) && row('storefronts').goN === 1, 'storefronts: a view of what the quick match found (the canvas arranges it)', row('storefronts'));
ok(row('storefronts').typedN === row('storefronts').goN && row('storefronts').b1 === false, 'storefronts: the count typed is the count ⏎ shows: no B1', row('storefronts'));
ok(row('keep the storefronts').kind === 'keep' && row('keep the storefronts').changed === 1, 'keep the storefronts: a keep of what was shown', row('keep the storefronts'));
ok(row('zorblax quuxes').notWord === false && !/not a word it knows|can.t/.test(row('zorblax quuxes').text) && ['arrange', 'view'].includes(row('zorblax quuxes').kind), 'an unknown word: never "not a word it knows", never empty: every photo, the closest first (owner 2026-12-03)', row('zorblax quuxes'));
ok(row('compare these side by side').kind === 'temp view' && row('compare these side by side').sub === 'compare', 'compare these side by side: a temporary view', row('compare these side by side'));
ok(R.rows.every(r => r.restored), 'every phrase taken back before the next (decisions, undo, step)', R.rows.filter(r => !r.restored).map(r => r.q));
ok(R.rows.every(r => typeof r.firstMs === 'number' && r.settledMs >= r.firstMs && !r.timeout), 'every phrase answered, first ≤ settled, no timeout', R.rows.map(r => [r.q, r.firstMs, r.settledMs, r.timeout]));
ok(R.summary.errors === 0 && R.rows.every(r => !r.errors.length), 'no console errors', R.rows.flatMap(r => r.errors));
ok(R.rows.every(r => typeof r.visibleMs === 'number' && r.visibleMs <= r.firstMs) && typeof R.summary.visibleP95Ms === 'number' && R.summary.hidden === false, 'visible: every ⏎ changed what the line shows, no later than its first answer; p95 and the window state in the summary', R.rows.map(r => [r.q, r.visibleMs, r.firstMs]));
ok(row('storefronts').stages.some(c => /^match /.test(c.stage) && typeof c.ms === 'number') && row('zorblax quuxes').stages.some(c => c.stage === 'match checked' && typeof c.ms === 'number') && R.rows.every(r => r.stages.every(c => typeof c.stage === 'string' && typeof c.ms === 'number')), 'stages: the Mac calls per phrase, named and timed (the quick answer that found storefronts shows at once; zorblax is checked before the closest first)', R.rows.map(r => [r.q, r.stages]));
{ const own = await L(() => [Object.prototype.hasOwnProperty.call(__lumina.logic(), 'setState'), /STAGE_FNS|rec.stage|mine.push/.test(String(window.lumina.match)), /sh0|vis == null/.test(String(__lumina.logic().setState))]); ok(!own[1] && !own[2], 'the page\'s setState and lumina.match are their own again after the run', own); }
ok(R.summary.decisionsSame && R.summary.undoSame && R.summary.viewSame, 'summary: decisions, undo and step as they were', R.summary);
const after = await L(() => { const l = __lumina.logic(), s = l.state; return { marks: JSON.stringify(s.marks), undo: s.undo.length, view: s.view, hist: localStorage.getItem('lumina-ask-history'), uses: localStorage.getItem('lumina-ask-uses'), ask: s.ask, own: Object.prototype.hasOwnProperty.call(l, 'askHAdd') || Object.prototype.hasOwnProperty.call(l, 'askUse') }; });
ok(after.marks === before.marks && after.undo === before.undo && after.view === before.view, 'the page: marks, undo depth and step unchanged', { before, after });
ok(after.hist === before.hist && after.uses === before.uses && !after.own, 'the ask history and the "uses" count untouched, the page\'s own methods back', { before: [before.hist, before.uses], after: [after.hist, after.uses, after.own] });
ok(!after.ask, 'the line is at rest', after.ask);
ok(ms < 6 * 4000, '6 phrases in under 24 s (' + ms + ' ms)');
// 3. the planner (Debug): a row settles on its answer, not on the line's first one; a planner that never answers is cut at 3 s
{ const { bridge } = S; const ev = { v: 1, do: [{ op: 'view', on: { where: { part: 'evening' } } }] };
  bridge.planner = { program: ev }; bridge.plannerMs = 900; await L(() => window.lumina.askPlannerWarm()); await wait(100);
  const P1 = await L(t => window.__luminaAskRun.run(t, {}), JSON.stringify('the gloaming frames'));
  const p1 = (P1.rows || [])[0] || {};
  ok(p1.planner === 'answered' && p1.settledMs >= 850 && p1.firstMs < 850, 'the planner\'s answer: the row waits for it (first answer before, settled after the planner\'s 900 ms)', p1);
  bridge.plannerMs = 6000;
  const P2 = await L(t => window.__luminaAskRun.run(t, {}), JSON.stringify('the dusky frames'));
  const p2 = (P2.rows || [])[0] || {};
  ok(p2.planner === 'planner timeout' && !p2.timeout && p2.settledMs < 4500, 'a planner that doesn\'t answer: cut at 3 s, the row says "planner timeout"', p2);
  bridge.planner = null; bridge.plannerMs = 0; await L(() => window.lumina.askPlannerWarm()); await wait(6500); }
// 4. no shoot → said, not thrown
ok((await L(t => window.__luminaAskRun.run(t), '')).error === 'no phrases in the list', 'an empty list is said');
await finish();
