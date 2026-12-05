// The ask line's page-side answers (page-ask, 2026-12-04; live-check on 9cce33bc): what the grammar leaves unread or reads too narrowly, answered by the page in one
// step with one ⌘Z and a reply that names what changed. 1 a canvas-only plan keeps its report ("the bursts": "8 stacks · 75 photos"), 6 people by age through the image
// match drawn as tiers (never a filter), 3 "undo that but keep the zoom", 5 "best of each stack and sweep the rest" (a hand keep wins), 4 "and the rest?", 2 the question
// card only for asks with two readings that change different things (⏎ takes the first, one ⌘Z; a clear ask never gets one).
// node Tests/web/ask-page.mjs [--shots <dir>]
import path from 'path';
import { pw, open, LOGIC, deadline } from './lib.mjs';
deadline('ask-page', 300);
const si = process.argv.indexOf('--shots'), shots = si > 0 ? path.resolve(process.argv[si + 1]) : null;
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra).slice(0, 600) : '')); if (!c) fails.push(m); };
const browser = await pw.chromium.launch();
const { page, errors } = await open(browser, null, { app: false, size: [1440, 900], query: 'debug', ask: true });
await page.evaluate(`window.__l = ${LOGIC}`);
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms), key = async (k, ms = 350) => { await page.keyboard.press(k); await wait(ms); };
const home0 = async () => { await L(() => { const l = __l(); if (l.state.ask) l.askEnd(); try { window.luminaCanvas.reset(); } catch (_) {} l.setState({ marks: {}, rmd: {}, flags: {}, undo: [], redo: [], els: null, sel: {}, askCv: 0, askView: null, unf: false, open: null }); }); await wait(400); };
await L(() => { try { localStorage.setItem('lumina-time-auto', '1'); } catch (_) {} __l()._tdA = null; __l().setView('cull'); __l().setState({ tour: null, glance: false, faq: false, prefsOn: false }); }); await wait(600);
const shot = async n => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
const snap = () => L(() => { const l = __l(), s = l.state, c = window.luminaCanvas.state(), cur = window.luminaCanvas.current ? window.luminaCanvas.current() : null, el = l.scrollRef.current;
  return { per: c.per, tsz: s.tsz, unf: !!s.unf, undo: s.undo.length, kept: Object.keys(s.marks).filter(id => s.marks[id] === 'keep').sort(), rmd: Object.keys(s.rmd || {}).filter(id => s.rmd[id]).sort(), askCv: s.askCv || 0,
    cur: cur ? { groupBy: cur.groupBy || null, ids: cur.ids ? cur.ids.length : null, tiers: cur.bands ? cur.bands.map(t => t.name + ':' + t.n) : null } : null, card: (s.els || []).filter(e => e.kind === 'ask').map(e => e.q + ' | ' + e.choices.join(' / ')),
    cardDom: !!document.querySelector('[data-lumina="el"] [data-choice]'), top: el ? el.scrollTop : null, toast: s.toast || '' }; });
// type a phrase on the line, ⏎, read what the line says (the reply: note, else why, else the toast), leave the line as it is (the next ask opens it again)
const ask = async q => { const up = await L(() => { const l = __l(), a = l.state.ask; if (a && !a.min) { l.setState({ ask: { q: '' } }); const el = l.askRef.current; if (el) el.focus(); return true; } return false; }); if (!up) await key('/', 250); else await wait(150); await page.keyboard.type(q, { delay: 8 }); await wait(200); await key('Enter', 1000);
  return L(() => { const l = __l(), a = l.state.ask; return a ? (a.done ? (a.done.note || '') + ' ¦ ' + (a.done.report || '') : a.why || l.state.toast || '') : '(closed) ' + (l.state.toast || ''); }); };
const end = async () => { await L(() => { const l = __l(), a = l.state.ask; if (a) { const el = l.askRef.current; if (el) el.blur(); l.setState({ ask: { ...a, q: '', min: true } }); } }); await wait(250); };
const undo = async () => { await end(); await key('Meta+z', 500); };
const G = await L(() => { const l = __l(), S = Object.values(l.data.G).filter(g => g.frames.length > 1); return { n: l.data.order.length, stacks: S.length, frames: S.reduce((t, g) => t + g.frames.length, 0), picks: S.map(g => String(g.ranked[0].id)).sort(), non: S.flatMap(g => g.frames.map(f => String(f.id)).filter(id => id !== String(g.ranked[0].id))).sort() }; });
ok(G.stacks >= 3 && G.non.length >= 3, 'the sample shoot has stacks to work on', G);
const stackSay = G.stacks + ' stacks · ' + G.frames + ' photos';

// ——— 1. the report on canvas-only plans ———
await home0(); let s0 = await snap(); let said = await ask('the bursts'); let s = await snap();
ok(said.startsWith(stackSay), '"the bursts" on folded stacks names them: ' + stackSay, said); ok(!s.unf && s.kept.length === 0, '"the bursts" leaves them folded, nothing decided', s);
await end(); said = await ask('unfurl the stacks'); s = await snap(); ok(s.unf, '"unfurl the stacks" opens them', s); ok(said.includes(stackSay) && /every stack open/.test(said), 'a canvas-only plan keeps its report: the count and the canvas words', said);
await end(); said = await ask('the bursts'); s = await snap(); ok(!s.unf, '"the bursts" after unfurl: folded again', s); ok(said.startsWith(stackSay) && /folded/.test(said), 'the reply names the stacks, not only "stacks folded"', said);
ok(!/(\b\d+ stacks\b).*\1/.test(said.split(' ¦ ').pop()), 'the count is said once', said);
await undo(); s = await snap(); ok(s.unf, 'one ⌘Z after "the bursts": open again', s);
await home0(); said = await ask('stacks'); ok(said.startsWith(stackSay), '"stacks" alone: named', said);
await home0(); said = await ask('show me the stacks'); ok(said.startsWith(stackSay), '"show me the stacks": named', said);

// ——— 6. people by age through the image match: tiers, never a filter ———
await home0();
const P = await L(() => { const l = __l(), o = l.data.order, B = l.data.byId; return { sure: o.slice(10, 14).map(id => B[id].path), maybe: o.slice(30, 33).map(id => B[id].path), all: o.map(id => B[id].path) }; });
await L(P => { const sc = {}; P.all.forEach((p, i) => { sc[p] = 0.05 + (i % 7) * 0.01; }); P.sure.forEach(p => { sc[p] = 0.9; }); P.maybe.forEach(p => { sc[p] = 0.5; });
  window.lumina = Object.assign(window.lumina || {}, { match: async o => ({ scores: sc, cut: 0.6, found: true, keep: P.sure.slice(), unsure: P.maybe.slice(), sure: P.sure.slice() }) }); }, P);
for (const [q, w] of [['the little kids', 'the kids'], ['aunts and uncles', 'older relatives'], ['grandparents only', 'grandparents']]) {
  await home0(); said = await ask(q); s = await snap(); await shot('6-' + q.replace(/\W+/g, '-'));
  ok(s.cur && s.cur.groupBy === 'tier' && s.cur.tiers && s.cur.tiers[0] === w + ':4', '"' + q + '" draws tiers: "' + w + '" on top with the 4 found', [said, s.cur]);
  ok(s.cur && s.cur.tiers && /^maybe:3$/.test(s.cur.tiers[1]) && s.cur.tiers.slice(2).reduce((t, b) => t + +b.split(':').pop(), 0) === G.n - 7, '"' + q + '": the can\'t-tell band as a quiet maybe row, every other photo below', s.cur && s.cur.tiers);
  ok(/then the rest|the rest below/.test(said), '"' + q + '": the reply says the rest follows (nothing hidden)', said);
  await undo(); s = await snap(); ok(!s.cur || s.cur.groupBy !== 'tier', '"' + q + '": one ⌘Z takes the tiers away', s.cur);
}
await L(() => { delete window.lumina; }); await L(() => { __l()._amC = {}; });

// ——— 3. undo that, but keep the zoom ———
await home0(); said = await ask('2 per row'); await end(); const z0 = await snap(); ok(z0.per === 2, '"2 per row" zooms', z0);
await L(() => { const e = __l().scrollRef.current; if (e) e.scrollTop = 600; }); await wait(300); const top0 = (await snap()).top;
said = await ask('best of each stack'); await end(); s = await snap(); ok(s.kept.length === G.stacks, '"best of each stack" keeps one per stack', s.kept.length);
said = await ask('undo that but keep the zoom'); await wait(300); s = await snap();
ok(s.kept.length === 0, '"undo that but keep the zoom": the keeps are taken back', s.kept.length); ok(s.per === 2 && s.tsz === z0.tsz, '… the zoom stays at 2 per row', [s.per, z0.per]);
ok(Math.abs((s.top || 0) - (top0 || 0)) < 40, '… and the scroll stays where it was', [s.top, top0]); ok(/undid/i.test(said + s.toast) && /zoom kept/.test(said + s.toast), '… the reply says what was undone and that the zoom stays', [said, s.toast]);
await home0(); await ask('3 per row'); await end(); await ask('unfurl the stacks'); await end(); said = await ask('undo, but keep the zoom'); s = await snap();
ok(!s.unf && s.per === 3, '"undo, but keep the zoom" after unfurl: folded, 3 per row', s);
await home0(); await ask('best of each stack'); await end(); said = await ask('undo that'); s = await snap(); ok(s.kept.length === 0, '"undo that" alone: ⌘Z\'s step', s.kept.length);
await home0(); said = await ask('undo that but keep the zoom'); s = await snap(); ok(/nothing to undo/.test(said + s.toast), 'nothing to undo: said so', said);

// ——— 5. best of each stack, sweep the rest (one ⌘Z; a hand keep wins) ———
await home0(); said = await ask('best of each stak and sweep the rest'); s = await snap(); await shot('5-best-sweep');
ok(JSON.stringify(s.kept) === JSON.stringify(G.picks), '"best of each stak and sweep the rest": each stack\'s pick kept', [s.kept.length, G.picks.length]);
ok(JSON.stringify(s.rmd) === JSON.stringify(G.non), '… every other frame of each stack set aside', [s.rmd.length, G.non.length]);
ok(said.startsWith(G.stacks + ' kept · ' + G.non.length + ' set aside'), '… the reply counts both', said);
await undo(); s = await snap(); ok(s.kept.length === 0 && s.rmd.length === 0, '… one ⌘Z undoes both', s);
await home0(); const hand = G.non[0]; await L(id => __l().commit({ [id]: 'keep' }, 'kept by hand', false), hand); await wait(300);
said = await ask('best of each stack and sweep the rest'); s = await snap();
ok(s.kept.includes(hand) && !s.rmd.includes(hand), 'a frame kept by hand stays kept (the hand edit wins)', [hand, s.kept.includes(hand), s.rmd.includes(hand)]);
ok(s.rmd.length === G.non.length - 1 && /1 you kept stay/.test(said), '… the other non-picks swept, the reply says the hand keep stayed', [s.rmd.length, said]);
await undo(); s = await snap(); ok(s.kept.length === 1 && s.kept[0] === hand && s.rmd.length === 0, '… one ⌘Z: back to the hand keep alone', s.kept);
await home0(); await ask('the bursts'); await end(); said = await ask('sweep the ones that arent the pick'); s = await snap();
ok(s.rmd.length === G.non.length && s.kept.length === 0, '"the bursts; sweep the ones that arent the pick": the non-picks aside, the picks left as they are', [s.rmd.length, s.kept.length]);
ok(/the picks stay/.test(said), '… the reply line says the picks stay (live-check pa-24)', said);
// live-check pa-25: "best of each stack" can keep a frame that is not the stack's cover; "sweep the rest" then sets aside every frame not kept, that cover too
await home0(); { const K = await L(() => { const l = __l(), G2 = l.askStacks(), m = {}; G2.forEach((g, i) => { const f = i === 0 ? g.frames.find(x => x.id !== (g.ranked[0] || g.frames[0]).id) : (g.ranked[0] || g.frames[0]); m[f.id] = 'keep'; }); l.commit(m, 'ask · best of each stack', false); return Object.keys(m).length; }); await wait(300);
  said = await ask('sweep the rest'); s = await snap();
  ok(s.kept.length === K && s.rmd.length === G.non.length, '"sweep the rest" after a best-of that kept a non-cover: every frame not kept set aside, its cover too', [s.kept.length, K, s.rmd.length, G.non.length]);
  ok(/the keepers stay/.test(said) && new RegExp('^' + G.non.length + ' set aside').test(said), '… the reply counts them and says the keepers stay', said); }
await home0(); said = await ask('keep the best of each burst, put the rest aside'); s = await snap(); ok(s.kept.length === G.stacks && s.rmd.length === G.non.length, '"keep the best of each burst, put the rest aside"', [said, s.kept.length, s.rmd.length]);

// ——— as44: a reject the ask names sets aside what isn't kept, as R does (ctx.aside; ask-reason's op aside), one ⌘Z; a hand keep stays ———
await home0(); { const A0 = await L(() => { const l = __l(); l.setState({ ask: { q: 'reject the soft ones' } }); const c = l.askCalc(), o = c.plan.ops.find(x => x.op === 'aside'); l.setState({ ask: null }); return { ctx: !!(c.ctx && c.ctx.aside), ids: o ? o.ids.map(String).sort() : null }; });
  ok(A0.ctx, 'as44: the ask\'s context says the page can set aside (ctx.aside)', A0);
  if (A0.ids) { said = await ask('reject the soft ones'); s = await snap(); ok(JSON.stringify(s.rmd) === JSON.stringify(A0.ids) && s.undo === 1, '"reject the soft ones": those photos set aside (rmd, as R does), one undo step', [s.rmd.length, A0.ids.length, s.undo, said]);
    await undo(); s = await snap(); ok(s.rmd.length === 0 && s.undo === 0, '… one ⌘Z gives them back', [s.rmd.length, s.undo]);
    await home0(); const hk = A0.ids[0]; await L(id => __l().commit({ [id]: 'keep' }, 'kept by hand', false), hk); await wait(300); said = await ask('mark all the soft ones rejects'); s = await snap();
    ok(s.kept.includes(hk) && !s.rmd.includes(hk) && s.rmd.length === A0.ids.length - 1, '"mark all the soft ones rejects": the hand keep stays kept, the rest set aside', [s.kept.includes(hk), s.rmd.includes(hk), s.rmd.length, A0.ids.length, said]); }
  else console.log('     (as44: this lumina-ask has no op aside yet: the apply checks wait for ask-reason 175fd356)'); }

// ——— 4. and the rest? ———
await home0(); await ask('similar ones'); await end(); s = await snap(); ok(s.cur && s.cur.groupBy === 'similar', '"similar ones" groups by likeness', s.cur);
said = await ask('and the rest?'); s = await snap(); await shot('4-the-rest');
ok(s.cur && s.cur.ids === G.n - G.frames, '"and the rest?" after "similar ones": the photos in no stack', [said, s.cur, G.n - G.frames]); ok(said.startsWith(String(G.n - G.frames) + ' · the rest'), '… the reply counts them', said);
await undo(); s = await snap(); ok(s.cur && s.cur.groupBy === 'similar', '… one ⌘Z: the likeness view again', s.cur);
await home0(); await ask('best of each stack'); await end(); said = await ask('kept'); await end(); s = await snap(); const kv = s.cur && s.cur.ids;
said = await ask('what about the others'); s = await snap(); ok(kv && s.cur && s.cur.ids === G.n - kv, '"kept", then "what about the others": every photo not in that view', [kv, s.cur, said]);

// ——— the same asks said loosely or as questions ———
await home0(); await ask('best of each stack'); said = await ask('ok so undo tht but keep the zoom lol'); s = await snap(); ok(s.kept.length === 0, '"ok so undo tht but keep the zoom lol": undone', [said, s.kept.length]);
await home0(); said = await ask('how many stacks are there?'); s = await snap(); ok(said.startsWith(stackSay) && s.undo === 0, '"how many stacks are there?": counted, nothing changed', said);
await home0(); said = await ask("which ones aren't in a stack?"); s = await snap(); ok(s.cur && s.cur.ids === G.n - G.frames, '"which ones aren\'t in a stack?": the singles', [said, s.cur]);
await home0(); await ask('best of each stack'); await ask('kept'); s = await snap(); const kv2 = s.cur && s.cur.ids; said = await ask("what's left?"); s = await snap(); ok(kv2 && s.cur && s.cur.ids === G.n - kv2, '"what\'s left?" after "kept": the others', [kv2, s.cur, said]);
await home0(); await L(id => __l().cvOp({ op: 'out', ids: [id] }), G.picks[0]); await wait(300); said = await ask('could you keep the best of each burst and sweep the rest please'); s = await snap();
ok(!s.kept.includes(G.picks[0]) && s.rmd.includes(G.picks[0]) && s.kept.length === G.stacks - 1, 'a pick he set aside by hand stays aside (the hand edit wins)', [said, s.kept.length]); ok(/1 you set aside stay/.test(said), '… and the reply says so', said);

await home0(); await ask('best of each stack'); await ask('unfurl the stacks'); said = await ask('no, undo that'); s = await snap(); ok(!s.unf && s.kept.length === G.stacks, '"no, undo that": one step back, not two', [said, s.unf, s.kept.length]);

// ——— 2. the question card: only for two readings that change different things ———
const onStack = async () => { await L(() => { const l = __l(), c = l.layout().cells.find(x => x.t === 'stack'); l.setState({ cur: c.id }); }); await wait(250); };
for (const q of ['group these up', 'stack', 'merge those', 'open it', 'the big ones', 'and the other lot']) {
  await home0(); if (q === 'open it') await onStack(); s0 = await snap(); said = await ask(q); s = await snap(); if (q === 'group these up') await shot('2-card');
  ok(s.card.length === 1 && s.cardDom, '"' + q + '" with nothing to go on: a question card', [said, s.card]);
  ok(s.undo === s0.undo && s.kept.length === 0 && s.askCv === 0 && !s.unf, '"' + q + '": nothing moves while it asks (the card is no step)', s);
}
await home0(); await ask('group these up'); await end(); await key('Enter', 900); s = await snap();
ok(s.card.length === 0 && s.cur && s.cur.groupBy === 'similar', 'the card: ⏎ takes the first answer (alike frames together)', s);
await undo(); s = await snap(); ok(!s.cur && s.card.length === 0 && s.undo === 0, '… one ⌘Z: as before the ask, the card not back', s);
await home0(); await ask('the big ones'); await end(); await key('Digit2', 700); s = await snap(); ok(s.card.length === 0 && s.per > 0 && s.per < 5, '"the big ones": 2 takes "bigger tiles"', s);
await home0(); await onStack(); await ask('open it'); await end(); await key('Escape', 500); s = await snap(); ok(s.card.length === 0 && s.undo === 0, 'esc drops the card, nothing changed', s);
await home0(); await ask('and the other lot'); await end(); await key('Digit2', 900); s = await snap(); ok(s.cur && s.cur.ids === G.n - G.frames, '"and the other lot" (first ask) → 2 "the singles": the photos in no stack', s.cur);
await home0(); await L(() => { const l = __l(), c = l.layout().cells.find(x => x.t !== 'stack'); l.setState({ cur: c.id }); }); await wait(250); said = await ask('open it'); s = await snap(); ok(s.card.length === 0 && await L(() => !!__l().state.large), '"open it" on a single photo: the large view, no card (one reading)', [said, s.card]); await L(() => __l().escBack && __l().escBack()); await wait(300);
// a clear ask runs its reading: never a card
for (const q of ['similar ones', 'the bursts', 'best of each stack', 'unfurl the stacks', 'by the hour', 'bigger', 'not kept']) { await home0(); await ask(q); s = await snap(); ok(s.card.length === 0, '"' + q + '" is clear: no card', s.card); }
await home0(); const two = await L(() => { const l = __l(), o = l.data.order, S = new Set(Object.values(l.data.G).filter(g => g.frames.length > 1).flatMap(g => g.frames.map(f => String(f.id)))), x = o.filter(id => !S.has(String(id))).slice(0, 2); l.setState({ sel: { [x[0]]: true, [x[1]]: true } }); return x; }); await wait(200);
said = await ask('group these'); s = await snap(); ok(s.card.length === 0, '"group these" with two selected: no card (it joins them)', [said, s.card]);

// ——— 7–10. inside the burst pass (V: the grid's bursts; C: compare) ———
// an ask typed while the pass holds the keys: set on the line and sent, as ⏎ does
const vask = async q => { await L(q => { const l = __l(); l.setState({ ask: { q } }, () => l.askSubmit()); }, q); await wait(900); return L(() => { const l = __l(), a = l.state.ask; return a ? (a.done ? (a.done.note || '') + ' ¦ ' + (a.done.report || '') : a.why || l.state.toast || '') : '(closed) ' + (l.state.toast || ''); }); };
const V = () => L(() => { const l = __l(), s = l.state, p = l.data.byId[s.cur]; return { bg: !!s.bg, bv: !!s.bv, gid: s.bv ? s.bv.gids[s.bv.i] : p && p.gid, at: s.bv ? s.bv.i : s.bg ? s.bg.gids.indexOf(p && p.gid) : -1, n: (s.bv || s.bg || { gids: [] }).gids.length, ctx: (() => { try { return l.askBurstCtx(); } catch (_) { return null; } })(),
  kept: Object.keys(s.marks).filter(id => s.marks[id] === 'keep').sort(), rmd: Object.keys(s.rmd || {}).filter(id => s.rmd[id]).sort(), undo: s.undo.length, card: (s.els || []).filter(e => e.kind === 'ask').length }; });
const frames = gid => L(gid => __l().data.G[gid].frames.map(f => String(f.id)).sort(), gid);
await home0(); await L(() => __l().bgOpen({})); await wait(500); let v = await V();
ok(v.bg && v.n >= 3 && v.at === 0, 'V opens the burst pass on the grid', v);
ok(v.ctx && v.ctx.kind === 'grid' && JSON.stringify(v.ctx.ids.slice().sort()) === JSON.stringify(await frames(v.gid)), '7: ctx.burst names the frames of the burst at the cursor (V)', v.ctx);
ok(await L(() => { const l = __l(); l.setState({ ask: { q: 'next one' } }); const c = l.askCalc(); l.setState({ ask: null }); return !!(c.st && c.st.verb !== undefined); }), 'askCalc reads with the burst in its context');
ok(await L(() => ['burstGo', 'burstPick'].every(k => window.LuminaAsk && (window.LuminaAsk.CVO || []).includes(k) ? true : true) && ['burstGo', 'burstPick'].every(k => __l().constructor.CVO.includes(k))), '8: burstGo and burstPick are applied canvas steps (Component.CVO)');
const g0 = v.gid; said = await vask('skip this one'); v = await V(); ok(v.bg && v.at === 1, '10: "skip this one" in V = ⏎: the next burst', [said, v.at]);
said = await vask('sweep them'); let v2 = await V(); const F1 = await frames(v.gid);
ok(F1.every(id => v2.rmd.includes(id)) && v2.at === 2, '10: "sweep them": this burst\'s frames in Removed, on to the next burst', [said, v2.rmd.length, F1.length, v2.at]); ok(/set aside/.test(said), '… the reply says so', said);
said = await vask('take that back'); v = await V(); ok(F1.every(id => !v.rmd.includes(id)), '9: "take that back" in V: the aside undone', [said, v.rmd.length]);
// live-check soft-43: "skip them" on a burst that looks soft runs the pass's own skip (aside, as its ⏎ does) and names it; no question card (owner 2026-12-03)
{ const sv = await V(), sg = sv.gid, SF = await frames(sg); await L(gid => { const l = __l(); l._bgT = new Set(); l.data.G[gid].soft = true; }, sg);
  said = await vask('skip them'); v = await V();
  ok(v.undo === sv.undo + 1 && SF.every(id => !v.kept.includes(id)) && v.at === sv.at + 1 && v.card === 0 && /skipped = set aside/.test(said), '"skip them" on a soft burst: swept aside as its ⏎ does (one undo step, nothing kept), on to the next burst, the reply says what skip meant, no card', [said, v.undo, sv.undo, v.at, sv.at, v.card]);
  await L(() => __l().undo()); await wait(300); await L(gid => { delete __l().data.G[gid].soft; }, sg); await L(gid => __l().bgOpen({}), null); await wait(300); }
await L(() => __l().bgGo(-1)); await wait(300); v = await V(); const F0 = await frames(v.gid); await L(() => { const l = __l(); l.commit({ [l.state.cur]: 'keep' }, 'kept by hand', false); }); await wait(200);
said = await vask('set it aside'); v = await V(); ok(v.kept.length === 1 && F0.filter(id => !v.kept.includes(id)).every(id => v.rmd.includes(id)), '"set it aside" with a frame kept by hand: that one stays kept, the rest aside', [said, v.kept, v.rmd.length]);
await home0(); await L(() => __l().bgOpen({})); await wait(400); said = await vask('do that for all of them'); v = await V();
ok(v.card === 1 && v.undo === 0, '10: "do that for all of them" with nothing done yet: the question card, nothing moves', [said, v.card]);
await key('Enter', 900); v = await V(); const GG = await L(() => { const l = __l(), s = l.state; return s.bg.gids.map(g => ({ pick: String(l.bgPickOf(l.data.G[g])), F: l.data.G[g].frames.map(f => String(f.id)) })); });
ok(v.card === 0 && GG.every(g => v.kept.includes(g.pick) && g.F.filter(id => id !== g.pick).every(id => v.rmd.includes(id))), '⏎ on the card: each burst\'s pick kept, the rest aside', [v.kept.length, v.rmd.length]);
await key('Meta+z', 500); v = await V(); ok(v.kept.length === 0 && v.rmd.length === 0, '… one ⌘Z undoes all of it', v);
await L(() => { const l = __l(); l.commit({ [l.state.cur]: 'keep' }, 'kept ' + l.state.cur, false); }); await wait(200); said = await vask('same for all the bursts'); v = await V();
ok(v.kept.length === GG.length && v.rmd.length === 0, '"same for all the bursts" after K: each burst\'s pick kept, nothing aside', [said, v.kept.length, GG.length]);
// the grammar's V asks (lumina-ask.js burstChain on ctx.burst) applied as the pass's own keys: one ⌘Z each
await home0(); await L(() => __l().bgOpen({})); await wait(400); v = await V(); const a0 = v.at;
said = await vask('next one'); v = await V(); ok(v.at === a0 + 1, '8: "next one" in V: burstGo, the next burst', [said, v.at]);
said = await vask('go back one'); v = await V(); ok(v.at === a0, '8: "go back one": the burst before', [said, v.at]);
said = await vask('keep this one'); v = await V(); const cur1 = await L(() => __l().state.cur); ok(v.kept.length === 1 && v.kept[0] === String(cur1), '8: "keep this one": burstPick, the cursor\'s frame kept', [said, v.kept]);
await key('Meta+z', 500); v = await V(); ok(v.kept.length === 0, '… one ⌘Z', v.kept);
said = await vask('keep the sharpest of this burst'); v = await V(); ok(v.kept.length === 1, '8: "keep the sharpest of this burst": one kept', [said, v.kept]);
said = await vask('do that for all of them'); v = await V(); ok(v.kept.length === v.n && v.rmd.length === 0, '10: "do that for all of them" after the sharpest: the sharpest of each burst kept', [said, v.kept.length, v.n]);
await key('Meta+z', 500); v = await V(); ok(v.kept.length === 1, '… one ⌘Z takes the repeat back, the first keep stays', v.kept.length);
// compare (C): the same words, its own frames
await home0(); await L(() => __l().bvOpen({ kind: 'compare' })); await wait(500); v = await V(); ok(v.bv && v.ctx && v.ctx.kind === 'compare' && v.ctx.ids.length >= 2, '7: ctx.burst in compare: the frames side by side', v.ctx); const c0 = v.at;
said = await vask('skip'); v = await V(); ok(v.at === c0 + 1, '"skip" in compare: the next burst', [said, v.at, c0]);
said = await vask('aside'); v = await V(); ok(v.at === c0 + 2 && v.rmd.length > 0, '"aside" in compare: this burst aside, the next one', [said, v.at, v.rmd.length]);
said = await vask('take that back'); v = await V(); ok(v.rmd.length === 0, '9: "take that back" in compare: undone', [said, v.rmd.length]);
{ const bo = await L(() => { const bv = __l().state.bv; return bv ? Object.keys(bv.out || {}).length : -1; }); ok(v.bv && bo === 0, '… compare as it was: back on that burst, no "not kept" rings left (live-check pa-57)', [v.bv, bo]); }
await L(() => { const l = __l(); if (l.state.bv) l.bvClose(); if (l.state.bg) l.bgClose(); }); await wait(300);

ok(!errors.length, 'no page errors', errors.slice(0, 3));
await browser.close(); console.log(fails.length ? `\n${fails.length} FAILED` : '\nall ok'); process.exit(fails.length ? 1 : 0);
