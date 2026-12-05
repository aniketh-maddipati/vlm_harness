// The burst pass's typed asks in a Release app (live-check page-ask 48ed37bf, pa-48–50: "next one", "keep this one", "keep the sharpest of this burst" did nothing).
// Release has no lumina.askModel, so a word the line can't read without the pass ("next") went to the image match ahead of the burst reading and answered "none";
// and the next burst, a move with no undo step, had its reply hidden. Here: the Release bridge (Debug ops refused), the image match on, Vision tags naming nothing.
//   node Tests/web/ask-page-release.mjs
import { askSetup } from './ask-lib.mjs';
const { ok, start, finish } = await askSetup('ask-page-release.mjs', 200);
const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW';
const prep = b => { b.release = true; b.tags = {}; b.siglip = {};
  for (let i = 0; i < 9; i++) { b.tags[rel(i)] = { labels: i < 2 ? ['outdoor', 'street'] : ['outdoor'], faces: 0, text: [] }; b.siglip[rel(i)] = new Proxy({}, { get: (_, w) => typeof w === 'string' ? 0.1 : undefined }); } };
const { page, L, key, wait } = await start(true, { prep, config: { debug: false, loopback: false, signals: true } });
await wait(1500);
const st = () => L(() => { const l = __lumina.logic(), s = l.state, e = document.querySelector('[data-lumina="ask-say"]');
  return { say: (e ? e.textContent : '') + ((s.ask || {}).why ? ' | ' + s.ask.why : ''), bg: s.bg ? l.bgIdx() : null, n: s.bg ? s.bg.gids.length : 0, cur: s.cur, kept: Object.keys(s.marks).filter(k => s.marks[k] === 'keep'), undo: s.undo.length,
    burst: s.bg ? l.data.G[s.bg.gids[Math.max(0, l.bgIdx())]].frames.map(f => String(f.id)) : [], matched: !!l._amLastQ }; });
const ask = async q => { await L(() => { const l = __lumina.logic(); l._amLastQ = null; l.askOpen(); }); await wait(250); await L(() => document.querySelector('[data-lumina="ask"]').focus());
  await page.keyboard.type(q, { delay: 8 }); await wait(250); await page.keyboard.press('Enter'); await wait(1500); const r = await st(); await key('Escape', 200); return r; };
const openV = async () => { await key('Escape', 150);
  await L(() => { const l = __lumina.logic(); while (l.state.undo.length) l.undo(); l.setState({ bg: null, bv: null, tv: null, marks: {}, rmd: {} }); l.setState({ cur: l.data.order[0] }); });
  await wait(200); await key('v', 600); return st(); };

ok(await L(() => typeof window.lumina.askModel !== 'function' && typeof window.lumina.match === 'function'), 'a Release host: no lumina.askModel, the image match on');
let v = await openV(); ok(v.bg === 0 && v.burst.length === 3, 'V opens on the burst', v);
let r = await ask('next one'); ok(!r.matched && /last burst/.test(r.say) && !/⌘Z/.test(r.say), '"next one" in V: the pass\'s move, not the image match; on the last burst it says so (no ⌘Z: a move)', r);
v = await openV(); r = await ask('keep this one');
ok(!r.matched && r.kept.length === 1 && r.kept[0] === v.cur && r.undo === 1 && /kept/.test(r.say), '"keep this one" in V: the cursor\'s frame kept, one undo step', [r, v.cur]);
v = await openV(); r = await ask('keep the sharpest of this burst');
ok(!r.matched && r.kept.length === 1 && v.burst.includes(r.kept[0]) && /kept/.test(r.say), '"keep the sharpest of this burst": one frame of the burst kept', [r, v.burst]);
r = await ask('do that for all of them'); ok(r.kept.length === 1 && /1 burst · /.test(r.say), '"do that for all of them": answered for the one burst ("1 burst", not "1 bursts")', r);
// live-check mine-35: "one at a time" left "time" to the image match (Q "streets and time"); an idiom's words are never what the photos show
await key('Escape', 150); await L(() => { const l = __lumina.logic(); l.setState({ bg: null }); });
const Q35 = await L(() => __lumina.logic().askQ('anything with people in it one at a time, then the empty streets as a grid after'));
ok(!Q35 || !(Q35.groups || []).flat().includes('time'), '"… one at a time, then …": no "time" sent to the image match', Q35);
const Q36 = await L(() => __lumina.logic().askQ('show me the streets at once')); ok(!Q36 || !(Q36.groups || []).flat().some(w => w === 'once' || w === 'at'), '"at once": no idiom word to the image match', Q36);
await finish();
