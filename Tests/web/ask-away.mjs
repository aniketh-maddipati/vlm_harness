// An ask he sent always finishes and always leaves a trace (owner 2026-12-03: "make prompts finish. sometimes i click away and they stop or disappear
//   and i dont know what"). Only Esc in the line or a × stops one. On the real Pick page, 9 photos, the image match and the model stubbed slow:
//   ⏎, then 300 ms later a click on a tile, a scroll, a Pick key, a click on the empty canvas, or the line losing focus. Each must end applied (one more
//   undo step) or parked as a chip (a done job, parked), never nothing; while it runs the line or its folded pill names it ("working on …" or the job's
//   own words); a failure is said in words; what was typed and not sent survives a click away.
//   node Tests/web/ask-away.mjs
import { askSetup } from './ask-lib.mjs';
const { ok, start, finish } = await askSetup('ask-away.mjs', 300);
const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW';
const SF = [1, 3, 4];
const prep = b => { b.siglip = {}; b.tags = {}; for (let i = 0; i < 9; i++) { b.siglip[rel(i)] = { storefronts: SF.includes(i) ? 0.6 : 0.001 }; b.tags[rel(i)] = { labels: SF.includes(i) ? ['storefront'] : ['street'], faces: 0, text: [] }; } };
const { page, L, key, type, wait, bridge } = await start(true, { prep });
await wait(1200);
await L(() => { const Wl = window.lumina, m0 = Wl.match; Wl.match = o => new Promise(r => setTimeout(() => r(m0(o)), 1500)); });
const reset = async () => { await L(() => { const l = __lumina.logic(); if (l.state.ask) l.askEnd(); l._jb = []; l._jbOn = null; l._amC = {}; l._amWt = {}; l._aRun = null; l._aQ = []; try { window.luminaCanvas.reset(); } catch (_) {} l.setView('cull'); l.setState({ undo: [] }); }); await wait(300); };
const state = () => L(() => { const l = __lumina.logic(), a = l.state.ask, J = window.luminaCanvas.jobs ? window.luminaCanvas.jobs().filter(j => !j.src) : [];
  const vis = document.body.innerText.replace(/\s+/g, ' ');
  return { undo: l.state.undo.length, why: a ? a.why || '' : '', done: !!(a && a.done), q: a ? a.q : null, min: !!(a && a.min), jobs: J.map(j => ({ s: j.state, p: !!j.parked, n: j.n })), toast: l.state.toast || '', vis }; });
const tileSel = await L(() => '[data-tile="' + __lumina.logic().data.order[7] + '"]');
const moves = {
  'a tile clicked': async () => { const h = await page.$(tileSel); if (h) await h.click({ force: true }).catch(() => {}); },
  'a scroll': async () => { await page.mouse.move(700, 450); await page.mouse.wheel(0, 600); },
  'a Pick key': async () => { await L(() => { const el = document.activeElement; if (el) el.blur(); }); await key('ArrowRight', 100); },
  'the empty canvas clicked': async () => { await page.mouse.click(1400, 880); },
  'the line losing focus': async () => { await L(() => { const el = document.activeElement; if (el) el.blur(); }); },
};
const trace = s => s.undo >= 1 || s.jobs.some(j => j.s === 'done' && j.p);
for (const [label, mv] of Object.entries(moves)) {
  // a find the image match is still looking for
  await reset(); await key('Slash', 250); await type('storefronts'); await key('Enter', 300);
  await mv(); await wait(200); const mid = await state();
  ok(/storefronts/.test(mid.vis), `${label} while a find runs: the ask is still named on screen`, mid);
  await wait(2600); const end = await state();
  ok(trace(end) && (end.undo >= 1 || /storefronts/.test(end.vis)), `${label}: the find ends applied, or parked as a chip that names it, never nothing`, end);
  // a reading by the Mac's model (slow), the line's own words unread
  await reset(); bridge.askModel = { steps: ['day 1'] }; bridge.askModelMs = 1200; await L(() => { __lumina.logic()._amOk = true; });
  await key('Slash', 250); await type('the zogwarts frames'); await key('Enter', 300);
  await mv(); await wait(3500); const m = await state(); bridge.askModelMs = 0; bridge.askModel = null;
  ok(trace(m) || (m.why && !/^\s*$/.test(m.why)), `${label}: a model reading ends applied, parked or said in words, never nothing`, m);
}
// typed, not sent: the words survive a click away
await reset(); await key('Slash', 250); await type('the blue doors'); { const h = await page.$(tileSel); if (h) await h.click({ force: true }).catch(() => {}); } await wait(3200);
{ const s = await state(); ok(s.q === 'the blue doors', 'typed and not sent: the words are still in the line after a click away', s); }
await finish();
