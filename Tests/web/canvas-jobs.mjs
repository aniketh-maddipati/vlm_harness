// Ask jobs (docs/ask-canvas/SPEC.md §7b): an ask that waits for the image match is a job and the line is free at once, on the real Pick
// page with the ask line, a 9-photo shoot and the image match stubbed with a delay per word:
//   two finds at once both finish, and the one not on screen keeps its set for job(id); a cancel leaves nothing changed; ⌘Z on a running
//   ask no longer stops it (Esc in the line does); of two layouts the latest wins; two writes apply in the order asked (the first one's match slower) and ⌘Z undoes the
//   second, then the first; typing more narrows the running find (no second job); the Save worker's queue is listed; jobs survive a reload.
//   node Tests/web/canvas-jobs.mjs
import { askSetup } from './ask-lib.mjs';
const { ok, start, finish } = await askSetup('canvas-jobs.mjs', 300);
const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW';
// photos 1, 3, 4: storefronts; 6, 7: the river
const SF = [1, 3, 4], RV = [6, 7];
const W = { storefront: SF, storefronts: SF, river: RV };
const prep = b => { b.siglip = {}; b.tags = {}; for (let i = 0; i < 9; i++) { b.siglip[rel(i)] = Object.fromEntries(Object.entries(W).map(([w, s]) => [w, s.includes(i) ? 0.6 : 0.001]));
  b.tags[rel(i)] = { labels: SF.includes(i) ? ['storefront', 'street'] : RV.includes(i) ? ['river', 'water'] : ['street'], faces: 0, text: [] }; } };
const { page, L, key, type, wait } = await start(true, { prep });
await wait(1200);
const idOf = i => L(x => __lumina.logic().data.order.find(o => __lumina.logic().data.byId[o].file.includes(x)), 'DSC0' + (1001 + i));
const ids = async I => Promise.all(I.map(idOf));
const SFid = await ids(SF), RVid = await ids(RV);
// the image match answers after D[word] ms; every ask starts from an empty match cache
await L(() => { const Wl = window.lumina, m0 = Wl.match; window.__D = {}; Wl.match = o => new Promise(r => setTimeout(() => r(m0(o)), window.__D[o.content] ?? 50)); });
const fresh = () => L(() => { const l = __lumina.logic(); l._amC = {}; l._amWP = {}; l._amWt = {}; });
const delay = D => L(D => { Object.assign(window.__D, D); }, D);
const jobs = () => L(() => window.luminaCanvas.jobs().filter(j => !j.src));
const st = () => L(() => { const s = __lumina.logic().state; const cur = window.luminaCanvas.current(); return { view: s.askView ? Object.keys(s.askView).sort().join() : cur && cur.ids ? cur.ids.slice().sort().join() : null, marks: JSON.stringify(s.marks), undo: s.undo.length, line: s.ask ? s.ask.q : null, focus: document.activeElement && document.activeElement.dataset.lumina }; });
const ask = async (q, ms = 150) => { if (!(await L(() => { const a = __lumina.logic().state.ask; return !!a && !a.min && document.activeElement === __lumina.logic().askRef.current; }))) await key('Slash', 250); await type(q); await wait(ms); await key('Enter', 250); };
const reset = async () => { await L(() => { const l = __lumina.logic(); if (l.state.ask) l.askEnd(); if (l.state.askView) l.setState({ askView: null }); l._jb = []; l._jbOn = null; }); await L(() => { try { window.luminaCanvas.reset(); } catch (_) {} }); await fresh(); await wait(300); };
const sorted = a => a.slice().sort().join();

// 1. two finds at once: the line is free after the first ⏎; both finish; the newest is on screen, the other keeps its set for job(id)
await reset(); await delay({ storefronts: 1500, river: 600 });
await ask('storefronts');
let s = await st(), J = await jobs();
ok(J.length === 1 && J[0].state === 'running' && J[0].kind === 'find' && s.line === '' && s.focus === 'ask', '⏎ on a find still looking: a job, and the line is free at once (empty, the caret in it)', [J, s]);
await ask('river');
J = await jobs(); ok(J.length === 2 && J.every(j => j.state === 'running'), 'a second find while the first looks: two jobs side by side', J);
await wait(2200); J = await jobs(); s = await st();
ok(J.every(j => j.state === 'done') && J.find(j => j.q === 'storefronts').n === 3 && J.find(j => j.q === 'river').n === 2, 'both finish, each with its count', J);
ok(s.view === sorted(RVid), 'the newest (river) is on screen; storefronts finished later and did not take the canvas', [s.view, RVid]);
const sfJob = J.find(j => j.q === 'storefronts');
await L(id => window.luminaCanvas.job(id), sfJob.id); await wait(500); s = await st();
ok(s.view === sorted(SFid), 'job(id) (a click on its chip) shows the storefronts set', [s.view, SFid]);

// 2. a cancel leaves nothing changed; ⌘Z on an ask still looking stops it
await reset(); await delay({ storefronts: 1200, river: 1200 });
let s0 = await st(); await ask('keep the storefronts');
J = await jobs(); ok(J.length === 1 && J[0].kind === 'write', '"keep the storefronts" while the match looks: a write job', J);
ok((await L(id => window.luminaCanvas.cancel(id), J[0].id)) === true, 'cancel(id)');
await wait(1600); s = await st(); J = await jobs();
ok(J[0].state === 'cancelled' && s.marks === s0.marks && s.undo === s0.undo, 'cancelled: nothing kept, no undo step', [J[0], s0, s]);
await fresh(); await ask('keep the river'); await wait(100); await L(() => { const el = __lumina.logic().askRef.current; if (el) el.focus(); }); await key('Escape', 300); await wait(1500); s = await st(); J = await jobs();
ok(J.find(j => j.q === 'keep the river').state === 'cancelled' && s.marks === s0.marks && s.undo === s0.undo, 'Esc in the line on a write still looking stops it: nothing kept (⌘Z and clicks never stop an ask, owner 2026-12-03)', [J, s]);

// 3. two writes apply in the order asked (the first one's match is the slower) and ⌘Z undoes the second, then the first
await reset(); await delay({ storefronts: 4000, river: 200 });   // the match starts while the words are typed (~1 s per ask)
s0 = await st();
await ask('keep the storefronts'); await ask('keep the river');
J = await jobs(); ok(J.length === 2 && J[1].state === 'queued', 'the second write waits its turn (queued)', J);
await wait(700); let m = JSON.parse((await st()).marks);
ok(!RVid.some(id => m[id] === 'keep'), 'the river\'s match answered first, but its keeps wait for the storefronts\'', m);
await wait(3200); m = JSON.parse((await st()).marks); J = await jobs();
ok(J.every(j => j.state === 'done') && SFid.every(id => m[id] === 'keep') && RVid.every(id => m[id] === 'keep'), 'both applied', [J, m]);
await key('Escape', 300); await key('Escape', 300);
await key('Meta+z', 400); m = JSON.parse((await st()).marks);
ok(SFid.every(id => m[id] === 'keep') && !RVid.some(id => m[id] === 'keep'), '⌘Z undoes the second (the river)', m);
await key('Meta+z', 400); m = JSON.parse((await st()).marks);
ok(!SFid.some(id => m[id] === 'keep') && (await st()).undo === s0.undo, '…then the first (the storefronts)', m);

// 4. typing more narrows the running find: the same match, the new words, no second job
await reset(); await delay({ storefronts: 1400 });
const nq = await L(() => { const l = __lumina.logic(), k = q => { const Q = l.askQ(q); return Q ? l.askMKey(Q) : null; }, a = k('storefronts'); return ['storefronts not kept', 'storefronts, sharpest first', 'storefronts kept'].find(q => k(q) === a) || null; });
await ask('storefronts'); await ask(nq || 'storefronts not kept');
J = await jobs(); ok(nq && J.length === 1 && J[0].q === nq, 'typing more while it looks narrows that job (one job, the new words)', [nq, J]);
await wait(1800); J = await jobs(); ok(J[0].state === 'done', '…and it finishes as the narrowed ask', J);

// 5. two layouts: the latest wins (the first, still measuring, is cancelled)
await reset();
await L(() => { const l = __lumina.logic(), Wl = window.lumina; window.__sgJ = Wl.signals; const fr = v => ({ sharp: v, exposure: 0, high: 0, hot: 0, low: 0, headroom: 0.2, streak: 0.1, angle: 0, detail: 0.05, area: 1 });
  Wl.signals = p => new Promise(r => setTimeout(() => r({ v: 1, size: [1536, 1024], frame: fr(0.5), grid: { columns: 1, rows: 1, sharp: [0.5] }, things: [] }), 120)); l._cvC = null; });
await L(() => window.luminaCanvas.arrange({ orderBy: 'sharp' })); await wait(150);
await L(() => window.luminaCanvas.arrange({ orderBy: 'sharp', mark: 'focus' })); await wait(2600);
J = (await jobs()).filter(j => j.kind === 'layout');
ok(J.length === 2 && J[0].state === 'cancelled' && J[1].state === 'done', 'two layouts: the older is cancelled, the latest finishes', J);
await L(() => { const Wl = window.lumina; if (window.__sgJ) Wl.signals = window.__sgJ; else delete Wl.signals; window.luminaCanvas.reset(); }); await wait(300);

// 6. the Save worker's queue is in jobs() as writes
{ const w = await L(() => { const l = __lumina.logic(); l._wk = [{ id: 'wtest', kind: 'export', n: 3, at: Date.now(), opt: {}, res() {} }]; const r = window.luminaCanvas.jobs().find(j => j.id === 'wtest'); l._wk = []; return r; });
  ok(w && w.kind === 'write' && w.state === 'queued' && w.q === 'save 3' && w.src === 'save', 'a queued save is a write job in jobs()', w); }

// 7. a find left running is run again at the next open; a write left waiting is offered again, stopped
await reset(); await delay({ storefronts: 5000, river: 5000 });
await ask('storefronts'); await ask('keep the river');
const kept = await L(() => localStorage.getItem(__lumina.logic().jbKey()));
ok(/storefronts/.test(kept) && /keep the river/.test(kept), 'unfinished jobs are kept for the shoot', kept);
await L(() => { const l = __lumina.logic(); l._jb = []; l._jbRes = null; window.__D.storefronts = 50; l._amC = {}; l._amWt = {}; l.jbResume(); }); await wait(800);
J = await jobs(); ok(J.find(j => j.q === 'storefronts' && j.state === 'done') && J.find(j => j.q === 'keep the river' && j.state === 'stopped'), 'the next open: the find runs again, the write waits, stopped', J);
s0 = await st(); await wait(300); ok((await st()).marks === s0.marks, '…and a stopped write applies nothing by itself');
await L(() => { const l = __lumina.logic(); l._jb = []; try { localStorage.removeItem(l.jbKey()); } catch (_) {} });
await finish();
