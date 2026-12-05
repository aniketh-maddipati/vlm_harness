// A running ask survives clicks (owner 2026-12-03: "if i click any button while a prompt is running it stops the prompt"), on the real Pick page with
// the ask line and a 9-photo shoot, the image match stubbed slow (2.5 s) and the planner stubbed slow:
//   ⏎ on a find still looking, then a click on a tile, a key-bar control and the steps tabs (away and back): the job keeps running and finishes; the
//   owner moved, so its result does not take the view: it waits as a chip (jobs(): done, parked), and job(id) opens it. With no click it shows itself.
//   Esc in the line cancels a running ask; a click does not. The planner's late answer after a click is parked the same way, not dropped.
//   A fast ask (the line's own grammar) answers at once while slow ones are still reading.
//   node Tests/web/ask-click.mjs
import { askSetup } from './ask-lib.mjs';
const { ok, start, finish } = await askSetup('ask-click.mjs', 300);
const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW';
const SF = [1, 3, 4];
const prep = b => { b.siglip = {}; b.tags = {}; for (let i = 0; i < 9; i++) { b.siglip[rel(i)] = { storefronts: SF.includes(i) ? 0.6 : 0.001, storefront: SF.includes(i) ? 0.6 : 0.001 }; b.tags[rel(i)] = { labels: SF.includes(i) ? ['storefront'] : ['street'], faces: 0, text: [] }; } };
const { page, L, key, type, wait } = await start(true, { prep });
await wait(1200);
const ids = await L(() => { const d = __lumina.logic().data; return d.order.slice().sort((a, b) => d.byId[a].file.localeCompare(d.byId[b].file)); });
const SFid = SF.map(i => ids[i]).sort().join();
await L(() => { const Wl = window.lumina, m0 = Wl.match; Wl.match = o => new Promise(r => setTimeout(() => r(m0(o)), 2500)); });
const reset = async () => { await L(() => { const l = __lumina.logic(); if (l.state.ask) l.askEnd(); l._jb = []; l._jbOn = null; l._amC = {}; l._amWP = {}; l._amWt = {}; try { window.luminaCanvas.reset(); } catch (_) {} l.setView('cull'); }); await wait(300); };
const jobs = () => L(() => window.luminaCanvas.jobs().filter(j => !j.src));
const cur = () => L(() => { const c = window.luminaCanvas.current(); return { view: __lumina.logic().state.view, ids: c && c.ids ? c.ids.slice().sort().join() : null, cur: __lumina.logic().state.cur }; });
const ask = async q => { await key('Slash', 250); await type(q); await wait(150); await key('Enter', 250); };
const clickSel = async sel => { const h = await page.$(sel); if (!h) return false; await h.click({ force: true }).catch(() => {}); await wait(250); return true; };

// 1. a find still looking, then clicks: it keeps running, finishes, and waits as a chip
await reset(); await ask('storefronts');
let J = await jobs(); ok(J.length === 1 && J[0].state === 'running', '⏎ on a find still looking: a running job', J);
const tile = await L(id => '[data-tile="' + id + '"]', ids[7]);
const c1 = await clickSel(tile), c2 = await clickSel('[data-lumina="keybar"] > *:last-child');
const c3 = await clickSel('[data-lumina="steps"] > *:nth-child(3)'); await wait(300); const c4 = await clickSel('[data-lumina="steps"] > *:nth-child(2)');
ok(c1 && c2 && c3 && c4, 'clicked a tile, a key-bar control and the steps tabs (away and back)', [c1, c2, c3, c4]);
J = await jobs(); ok(J[0] && J[0].state === 'running', 'after the clicks the ask is still running', J);
const before = await cur();
await wait(2800); J = await jobs(); const after = await cur();
ok(J[0] && J[0].state === 'done' && J[0].n === 3, 'it finishes with its count (3)', J);
ok(J[0] && J[0].parked === true, 'the owner moved meanwhile: its result waits as a chip (parked), not drawn over them', J);
ok(after.ids === before.ids && after.view === before.view, 'the view the owner moved to stays as it is', [before, after]);
await L(id => window.luminaCanvas.job(id), J[0] && J[0].id); await wait(500);
ok((await cur()).ids === SFid, 'job(id) (its chip) opens the result', [await cur(), SFid]);

// 2. without a click, the result shows itself
await reset(); await ask('storefronts'); await wait(2900); J = await jobs();
ok(J[0] && J[0].state === 'done' && !J[0].parked && (await cur()).ids === SFid, 'no click meanwhile: the result shows itself', [J, await cur()]);

// 3. Esc in the line cancels a running ask
await reset(); await ask('storefronts'); await wait(200);
await L(() => { const el = __lumina.logic().askRef.current; if (el) el.focus(); }); await key('Escape', 300);
J = await jobs(); ok(J[0] && J[0].state === 'cancelled', 'Esc in the line cancels the running ask', J);
await wait(2600); ok(!(await cur()).ids, '…and nothing shows when its match lands', await cur());

// 4. the planner's late answer after a click is kept as a chip, not dropped
await reset();
const planned = await L(async ids => { const l = __lumina.logic(), Wl = window.lumina; Wl.askPlannerOn = () => true; Wl.askExamples = () => null;
  Wl.askPlanner = q => new Promise(r => setTimeout(() => r({ ok: true, n: 2, ids: ids.slice(0, 2), steps: [{ k: 'arrange', ids: ids.slice(0, 2) }], program: 'find(x)' }), 1500));
  l.askWhole = () => false; l.setState({ ask: { q: 'the quiet ones by the window' } }); await new Promise(r => setTimeout(r, 50)); l.askPlanGo({ q: 'the quiet ones by the window' });
  await new Promise(r => setTimeout(r, 200)); document.querySelector('[data-tile="' + ids[6] + '"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); l.setState({ cur: ids[6] });
  await new Promise(r => setTimeout(r, 1700)); const j = window.luminaCanvas.jobs().filter(x => !x.src).pop(); return { j, cur: window.luminaCanvas.current() }; }, ids);
ok(planned.j && planned.j.state === 'done' && planned.j.parked, 'the planner answered after a click: a parked job, not dropped', planned);
ok(!planned.cur || !planned.cur.ids, '…and it did not take the view', planned.cur);
await L(id => id && window.luminaCanvas.job(id), planned.j && planned.j.id); await wait(400);
ok(((await cur()).ids || '') === ids.slice(0, 2).sort().join(), 'its chip opens the planner\'s answer', await cur());
// 5. two slow asks in flight (the model reading both), then a fast one (the line's own grammar, no model): it answers at once, and nothing runs into anything
await reset();
await L(() => { const Wl = window.lumina; window.__mq = []; Wl.askModel = q => { window.__mq.push(q); return new Promise(r => setTimeout(() => r({ q: null, cant: [], say: null }), 5000)); }; });
await ask('the quiet ones'); await ask('those by the window');
const fast = await L(async () => { const l = __lumina.logic(); l.askType('rows with nothing kept'); await new Promise(r => setTimeout(r, 60)); const t0 = performance.now(); l.askGo(); let a = l.state.ask; while (!(a && a.done) && performance.now() - t0 < 1000) { await new Promise(r => setTimeout(r, 5)); a = l.state.ask; } return { ms: Math.round(performance.now() - t0), rep: a && a.done ? a.done.report : null, mq: window.__mq.slice(), jobs: window.luminaCanvas.jobs().filter(j => !j.src).map(j => [j.q, j.state]) }; });
ok(fast.rep && fast.ms <= 100, 'two slow asks reading, then "rows with nothing kept": answered in ≤ 100 ms (' + fast.ms + ' ms)', fast);
ok(/not kept|nothing kept/.test(fast.rep) && fast.jobs.every(j => !/quiet ones.*window|window.*quiet ones|ones(rows|those)/.test(j[0])) && fast.mq.every(q => !/quiet ones.*window/.test(q)), 'no ask runs into another\'s words (each job, and each reading, is one ask)', fast);
await L(() => { delete window.lumina.askModel; });
await reset();
await finish();
