// The ask line's word fixes and real-ask log (2026-12-03), on the real page with plumbing and the Node stand-in for SetsBridge:
//   - lumina.askWords sends the words with the grammar's own vocabulary (LuminaAsk.WORDS) and the Vision labels tags() answered,
//     and hands back fix (lemma or spelling) and hint; a fix found is kept for the log;
//   - LuminaAsk.suggest reads ctx.fixes (the hook the parse wires): "shopfronts" → storefront, which its own edit distance can't reach;
//   - the log (SetsAskLog): one record per ask with what it was read as, its count and the next move: ⌘Z (undo), another ask
//     (retyped, with its text), Esc (esc), nothing for the wait (kept / none); the menu's Undo counts as ⌘Z.
//   node Tests/web/ask-words.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, tiff, Bridge } from './lib.mjs';

deadline('ask-words.mjs', 150);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const N = 6, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askw-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const names = Array.from({ length: N }, (_, i) => 'DSC0' + (4001 + i) + '.ARW'), rel = i => 'Shoot/' + names[i];
const p0 = await browser.newPage();
const jpegs = (await p0.evaluate(n => { const r = []; for (let i = 0; i < n; i++) { const c = document.createElement('canvas'); c.width = 640; c.height = 427; const x = c.getContext('2d');
  x.fillStyle = '#c8c8c0'; x.fillRect(0, 0, 640, 427); for (let k = 0; k < 30; k++) { x.fillStyle = `hsl(${(k * 37 + i * 11) % 360},50%,60%)`; x.fillRect((k * 53 + i * 7) % 600, (k * 31) % 400, 9, 9); }
  r.push(c.toDataURL('image/jpeg', 0.9).split(',')[1]); } return r; }, N)).map(b => Buffer.from(b, 'base64')); await p0.close();
jpegs.forEach((j, i) => fs.writeFileSync(path.join(dir, names[i]), tiff({ date: '2026:11:01 14:' + String(10 + i) + ':00', jpeg: j })));

const bridge = new Bridge(); bridge.release = true;
bridge.tags = {}; for (let i = 0; i < N; i++) bridge.tags[rel(i)] = { labels: ['outdoor', 'sky', ...(i < 2 ? ['storefront'] : [])], faces: i === 2 || i === 4 ? 1 : 0, text: [] };
bridge.siglip = {}; for (let i = 0; i < N; i++) bridge.siglip[rel(i)] = { storefront: i < 2 ? 0.3 : 0.001 };
bridge.askNear = { unfurl: [{ to: 'unfold', d: 0.625 }], crisp: [{ to: 'soft', d: 0.558 }], warm: [{ to: 'warmer', d: 0.345 }] };
const WAIT = 1500;
const { page, errors } = await open(browser, bridge, { ask: true, config: { loopback: false, signals: false, askLogWaitMs: WAIT } });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 60000 });
await page.waitForFunction(() => Object.keys(__lumina.logic()._tg || {}).length > 0, null, { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(600);
const L = (f, a) => page.evaluate(f, a);
await L(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); }); await page.waitForTimeout(400);

// ---- askWords ----
ok(await L(() => typeof window.lumina.askWords === 'function'), 'lumina.askWords is there (every build)');
const a = await L(() => window.lumina.askWords(['Storefronts', 'blury', 'unfurl', 'warm', 'asdf']));
const sent = (bridge.wordAsks || [])[0] || {};
ok(Array.isArray(sent.vocab) && ['sharpest', 'blurry', 'people', 'keep'].every(w => sent.vocab.includes(w)) && !sent.vocab.includes('the'), 'the grammar\'s own words go as the vocabulary, joining words left out', (sent.vocab || []).length);
ok(Array.isArray(sent.labels) && sent.labels.includes('storefront'), 'the Vision labels tags() answered go as labels', sent.labels);
ok(JSON.stringify(sent.words) === '["storefronts","blury","unfurl","warm","asdf"]', 'words go lowercased', sent.words);
ok(a && a.storefronts && a.storefronts.fix === 'storefront' && a.storefronts.how === 'lemma', 'storefronts → storefront (lemma)', a && a.storefronts);
ok(a && a.blury && a.blury.fix === 'blurry' && a.blury.how === 'spell', 'blury → blurry (spelling)', a && a.blury);
ok(a && a.unfurl && a.unfurl.fix === null && a.unfurl.hint === null && a.unfurl.near[0].to === 'unfold', 'unfurl: no fix, its nearest word only listed (0.625 is past the hint limit)', a && a.unfurl);
ok(a && a.warm && a.warm.fix === null && a.warm.hint === 'warmer', 'warm: hint warmer, never a fix', a && a.warm);
ok(a && a.asdf && a.asdf.fix === null && a.asdf.hint === null, 'asdf: nothing', a && a.asdf);
ok(JSON.stringify(await L(() => window.lumina.askWords([]))) === '{}', 'no words: {} and no call', (bridge.wordAsks || []).length);
// the hook: suggest reads ctx.fixes before its own nearest word
const sg = await L(() => { const A = window.LuminaAsk; return [A.suggest('show the shopfronts', { fixes: { shopfronts: 'storefront' }, tags: [] }), A.suggest('show the zzqx', { tags: [] })]; });
ok(sg[0] && sg[0].q === 'show the storefront' && sg[0].to === 'storefront', 'suggest: ctx.fixes is the word it offers (shopfronts → storefront, past its own edit distance)', sg[0]);
ok(sg[1] === null || sg[1].to === null, 'suggest without fixes: as before', sg[1]);

// ---- askExamples (level 2) ----
bridge.examples = { 'stitch these into one panorama': { program: { v: 1, do: [{ op: 'stitch', on: '@these' }] }, d: 0.07, domain: 'edit', share: 0.9, ops: ['stitch', 'view'], examples: [{ ask: 'stitch these', program: { v: 1, do: [{ op: 'stitch', on: '@these' }] }, d: 0.07, domain: 'edit', src: 'spec' }] } };
{ const e = await L(() => window.lumina.askExamples('  stitch these into one panorama ', { k: 3 }));
  ok(e && e.program && e.program.do[0].op === 'stitch' && e.domain === 'edit' && e.examples.length === 1, 'askExamples: the nearest example\'s program, domain and examples', e);
  ok(bridge.exampleAsks && bridge.exampleAsks[0].ask === 'stitch these into one panorama' && bridge.exampleAsks[0].k === 3, 'the ask trimmed, k sent', bridge.exampleAsks);
  ok(await L(() => window.lumina.askExamples('')) === null, 'no ask: null'); }

// ---- the log ----
const logs = () => bridge.askLogs || [];
const line = async q => { await page.keyboard.press('Meta+A'); await page.keyboard.press('Backspace'); await page.keyboard.type(q, { delay: 10 }); await page.waitForTimeout(350); await page.keyboard.press('Enter'); await page.waitForTimeout(900); };
const openLine = async () => { await page.keyboard.press('Slash'); await page.waitForTimeout(250); };

// applied, then ⌘Z
await openLine(); await line('people');
ok(logs().length === 0, 'nothing sent while the next move is unknown', logs());
await page.keyboard.press('Meta+z'); await page.waitForTimeout(300);
{ const r = logs()[0] || {};
  ok(r.q === 'people' && r.applied === true && r.outcome === 'undo' && r.n === 2 && r.of === N, 'people: applied, 2 of 6, then ⌘Z → undo', r);
  ok(r.parsed && r.parsed.verb && r.parsed.verb.k === 'show' && r.parsed.scope.some(c => c.k === 'has' && c.v === 'people'), 'what it was read as: show · has people', r.parsed);
  ok(typeof r.after === 'number' && r.after > 0 && r.after < 5000 && r.surface === 'pick' && r.view === 'cull', 'after (ms), surface, view', r);
  ok(r.level === 'grammar' && typeof r.ms === 'number' && r.ms >= 0 && r.ms <= r.after, 'level grammar, ms to apply', r);
  ok(Array.isArray(r.ops) && r.ops.length && r.ops.every(o => typeof o.op === 'string') && r.ops.flatMap(o => o.on || []).every(h => /^p\d+$/.test(h)) && !JSON.stringify(r).includes('DSC0'), 'ops by name, photos by handle only (no file names)', r.ops); }
await page.keyboard.press('Escape'); await page.waitForTimeout(200);
ok(logs().length === 1, 'Esc with no ask waiting sends nothing', logs().length);

// not read, then another ask within the wait: retyped, with its text; the fix the line asked the Mac for rides along
await L(() => window.lumina.askWords(['peple']));
await openLine(); await line('peple');
{ const w = await L(() => (__lumina.logic().state.ask || {}).why || ''); const sh = await L(() => { const c = window.luminaCanvas, v = c && c.state ? c.state() : null; return v ? v.shown : null; });
  ok(!/⇥|not a word/.test(w) && sh === 2, 'peple: ⏎ runs people silently (owner 2026-12-03: infer silently), never says it is not a word', [w, sh]); }
await line('people');
{ const r = logs()[1] || {};
  ok(r.q === 'peple' && r.applied === true && r.n === 2 && r.outcome === 'retyped' && r.next === 'people', 'peple: one record, his words, applied (2), then retyped → people', r);
  ok(!/⇥/.test(r.why || '') && r.parsed && r.parsed.unknown.includes('peple'), 'the grammar\'s unknown word is kept; no ⇥ offer in the record', r);
  ok(r.level === 'word' && !(bridge.matchAsks || []).some(x => x.content === 'peple'), 'level word (the Mac\'s fix ran), peple was not sent to the image match', [r.level, (bridge.matchAsks || []).map(x => x.content)]);
  ok(r.fixes && r.fixes.peple === 'people', 'the fix the Mac found for it is in the record', r.fixes); }
// then Esc
await page.keyboard.press('Escape'); await page.waitForTimeout(300);
{ const r = logs()[2] || {}; ok(r.q === 'people' && r.applied === true && r.outcome === 'esc', 'people, then Esc → esc', r); }
// applied and left alone for the wait: kept
await page.keyboard.press('Escape'); await page.waitForTimeout(200);
await openLine(); await line('people'); await page.waitForTimeout(WAIT + 300);
{ const r = logs()[3] || {}; ok(r.q === 'people' && r.outcome === 'kept' && r.applied === true, 'people, left alone → kept', r); }
// the menu's Undo (Edit ▸ Undo, a ⌘ key the page never sees) counts as ⌘Z
await page.keyboard.press('Escape'); await page.waitForTimeout(200);
await openLine(); await line('people');
ok(await L(() => window.lumina.askNote({ level: 'example', ms: 42, program: { v: 1, do: [{ op: 'view', on: { where: { has: 'people' } } }] } })) === true, 'askNote: a later stage says it answered');
await L(() => window.__lumina.command('undo')); await page.waitForTimeout(300);
{ const r = logs()[4] || {}; ok(r.q === 'people' && r.outcome === 'undo', 'Edit ▸ Undo → undo', r); ok(r.level === 'example' && r.ms === 42 && r.program && r.program.do[0].op === 'view', 'askNote\'s level, ms and program are in the record', r); }
ok(await L(() => window.lumina.askNote({ level: 'planner' })) === false, 'askNote with no ask being logged: false');
// not read and left: every photo, the closest first (owner 2026-12-03: never an empty result), kept
await page.keyboard.press('Escape'); await page.waitForTimeout(200);
await openLine(); await line('flurb'); await page.waitForTimeout(WAIT + 300);
{ const r = logs()[5] || {}; ok(r.q === 'flurb' && r.outcome === 'kept' && r.applied === true && r.level === 'match', 'flurb: the closest first, nothing after → kept', r); }
ok(logs().length === 6, 'one record per ask', logs().map(r => r.q + ':' + r.outcome));
// ---- levels 3–4: the state card, the small prompt, the planner (off by default), what was read ----
{ const c = await L(() => window.lumina.askCard());
  ok(c && /^SCREEN\n/.test(c.text) && /\nLAST\n/.test(c.text) && /\nSHOOT\n/.test(c.text) && c.tokens <= 1500, 'askCard: SCREEN / LAST / SHOOT, at most 1,500 tokens', c && c.text);
  ok(c && !/DSC|\.ARW|\.JPG|\//i.test(c.text.replace(/ · |–/g, ' ')), 'askCard: no file names, no paths', c && c.text);
  ok(c && /"flurb" → .* · kept/.test(c.text) && /"people" → \d+ photos.* · undo/.test(c.text), 'askCard: the last three asks as op lines with their outcome', c && c.text.split('\n').filter(l => l.startsWith('"')));
  ok(c && /cursor: p\d+ \d\d:\d\d/.test(c.text) && /rows: r\d+ \d\d:\d\d \d+/.test(c.text), 'askCard: the cursor and the rows by handle', c && c.text); }
{ const p = await L(() => window.lumina.askPrompt('unfurl the stacks'));
  const sent = bridge.promptAsks && bridge.promptAsks.slice(-1)[0];
  ok(p && p.system && p.ops.includes('view') && sent && sent.ask === 'unfurl the stacks' && /^SCREEN/.test(sent.card), 'askPrompt: the ask and the page\'s state card go to the Mac', sent); }
{ const off = await L(() => window.lumina.askPlan('unfurl the stacks'));
  ok(off && off.available === false && off.why === 'off', 'askPlan: off by default', off);
  bridge.plan = { program: { v: 1, do: [{ op: 'stacks', v: 'open' }] } };
  const on = await L(() => window.lumina.askPlan('unfurl the stacks'));
  ok(on && on.available && on.valid && on.program.do[0].op === 'stacks', 'askPlan: the planner\'s checked program when it is on', on); bridge.plan = null; }
bridge.askNear = Object.assign(bridge.askNear || {}, { sparkly: [{ to: 'bright', d: 0.62 }] });
{ const r = await L(() => window.lumina.askRead('show the blury sparkly ones'));
  ok(r && r.fixed.blury === 'blurry' && r.unknown.includes('sparkly') && /^read: show.* · blurry ✓ · ‘sparkly’ \?$/.test(r.line), 'askRead: known words, fixes ✓ and unread words ?', r); }
{ const r = await L(() => window.lumina.askRead('people'));
  ok(r && r.line === 'read: people' && !r.unknown.length, 'askRead: an ask the grammar reads whole', r); }
ok(!errors.length, 'no page errors', errors);
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? fails.length + ' FAIL' : 'all ok'); process.exit(fails.length ? 1 : 0);
