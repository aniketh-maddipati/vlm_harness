// Pick's ask line at rest: the bar under the photo grid (Debug builds, window.luminaAsk). Always there in Cull, the grid's
//   edges, 88 px (the open card's line); / ⌘K or a click grows it into the card (also the grid's edges); × or ⇧⌘K hides it until the next / or ⌘K,
//   or another shoot; Space has none. ASK_SHOTS=<dir> saves screenshots.
//   node Tests/web/ask-bar.mjs
import { askSetup } from './ask-lib.mjs';
const { ok, start, days, same, shoot, finish, path } = await askSetup('ask-bar.mjs', 240);

// ——— the resting bar: always there, the card's width, opens with /, ⌘K or a click, and holds what the line held when it is put away
{
  const { ctx, page, errors, key, st, type, wait, L, bridge } = await start(true);
  const shots = process.env.ASK_SHOTS, shot = async n => { if (shots) { await wait(400); await page.screenshot({ path: path.join(shots, n + '.png') }); } };
  const pill = () => L(() => { const e = document.querySelector('[data-lumina="ask-rest"]'), a = document.querySelector('[data-lumina="ask-rest-act"]'), t = document.querySelector('[data-lumina="ask-rest-t"]'), r = e && e.getBoundingClientRect(), hit = q => { const n = document.querySelector(q), b = n && n.getBoundingClientRect(); return !!b && b.height > 0 && b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom; };
    return e ? { state: e.dataset.state, t: t.textContent, act: a ? a.textContent : '', w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), right: Math.round(innerWidth - r.right), want: Math.min(940, innerWidth - 40), grid: (() => { const g = document.querySelector('[data-screen-label="1 Cull"]'), q = g.getBoundingClientRect(), pad = Math.max(16, Math.min(40, innerWidth * 0.022)), t = [...document.querySelectorAll('[data-tile]')].map(x => x.getBoundingClientRect().left); return { l: Math.round(q.left + pad), r: Math.round(innerWidth - (q.left + g.clientWidth - pad)), tile: t.length ? Math.round(Math.min(...t)) : null }; })(), hide: !!document.querySelector('[data-lumina="ask-hide"]'), bar: hit('[data-lumina="keybar"]'), tray: hit('[data-lumina="keepers-tray"]') } : null; });
  let p = await pill(), s = await st();
  ok(p && p.state === 'rest' && /^Find or change photos/.test(p.t) && !p.act && p.h === 88 && Math.abs(p.left - p.grid.l) <= 1 && Math.abs(p.right - p.grid.r) <= 1 && Math.abs(p.left - p.grid.tile) <= 2 && p.hide && s.ask === null && !s.line, 'closed, the line rests as a slim bar: the photo grid\'s left and right edges, 88 px like the card\'s line, the placeholder and a hide button', p);
  ok(!p.bar && !p.tray, '…clear of the key bar and the tray', p);
  { const o = await L(() => { const e = document.querySelector('[data-lumina="ask-rest"]'), t = document.querySelector('[data-lumina="ask-rest-t"]'); return [getComputedStyle(e).opacity, getComputedStyle(t).color, getComputedStyle(t).fontSize]; }); ok(o[0] === '1' && o[1] === 'rgb(154, 149, 141)' && o[2] === '26px', '…at full strength, not dimmed: opacity 1, the placeholder in #9A958D at 26 px', o); }
  const grid = () => L(() => { const g = document.querySelector('[data-screen-label="1 Cull"]').getBoundingClientRect(), b = document.querySelector('[data-lumina="ask-rest"]'); return { bottom: Math.round(g.bottom), h: Math.round(g.height), bar: b ? Math.round(b.getBoundingClientRect().top) : null }; });
  { const g = await grid(); ok(g.bottom <= g.bar, 'the grid ends above the bar: no row is ever drawn under it', g); }
  ok(s.tagged === 0 && !s.focus, 'the resting bar takes no keys and rings no tile', s);
  await shot('pill-1-rest');
  await key('Enter', 250); s = await st();
  ok(s.kept === 1, 'with the bar resting the keys are Pick\'s (⏎ keeps)', s.kept);
  await key('Meta+KeyZ', 250);
  const g0 = await grid();
  await key('Meta+KeyK', 300); s = await st(); p = await pill();
  ok(s.line && s.focus && !p, '⌘K opens the card and the bar gives way to it', [s.line, s.focus, p]);
  { const g1 = await grid(); ok(g1.h === g0.h, '…and the grid keeps its height (no jump as the card opens)', [g0, g1]); }
  { const c = await L(() => { const e = document.querySelector('[data-lumina="ask-card"]').getBoundingClientRect(), g = document.querySelector('[data-screen-label="1 Cull"]'), q = g.getBoundingClientRect(), pad = Math.max(16, Math.min(40, innerWidth * 0.022)); return { l: Math.round(e.left), r: Math.round(innerWidth - e.right), gl: Math.round(q.left + pad), gr: Math.round(innerWidth - (q.left + g.clientWidth - pad)) }; });
    ok(Math.abs(c.l - c.gl) <= 1 && Math.abs(c.r - c.gr) <= 1, '…and the open card has the grid\'s edges too, as the bar does', c); }
  await key('Escape', 350); s = await st(); p = await pill();
  ok(!s.line && p && p.state === 'rest', 'esc on the empty line puts it back to the bar', [s.line, p]);
  await page.click('[data-lumina="ask-rest"]'); await wait(300); s = await st();
  ok(s.line && s.focus, 'a click on the bar opens the card', s);
  await type('day 1');
  await page.mouse.click(1200, 300); await wait(400); s = await st(); p = await pill();
  ok(!s.line && s.ask === 'day 1' && p && p.state === 'text' && p.t === 'day 1' && s.ring.length === 0, 'a click on the grid puts a half-typed phrase away in the bar, with no preview left on the tiles', [s.ask, p, s.ring]);
  await shot('pill-2-text');
  await key('Slash', 300); s = await st();
  ok(s.line && s.focus && s.ask === 'day 1' && s.ring.length === 5, '/ brings the phrase back as it was', s);
  await key('Enter', 250); await wait(3600); s = await st(); p = await pill();
  ok(!s.line && p && p.state === 'done' && /show day 1 · 5 photos/.test(p.t) && p.act === 'undo' && same(s.cells, days(5, 0)), 'after a step the card puts itself away: the bar says what was done and offers undo', [s.line, p]);
  await shot('pill-3-done');
  await page.click('[data-lumina="ask-rest-act"]'); await wait(400); s = await st(); p = await pill();
  ok(same(s.cells, days(5, 4)) && s.undo === 0 && !s.line && p && p.state === 'rest' && s.ask === null, 'undo on the bar takes the step back and the bar rests', [s.cells.length, s.undo, p]);
  await key('Slash', 250); await type('day 2'); await key('Enter', 250); await wait(3600); await wait(6300); s = await st(); p = await pill();
  ok(p && p.state === 'done' && /show day 2 · 4 photos/.test(p.t) && p.act === 'undo' && same(s.cells, days(0, 4)), 'the applied chip stays, with its undo, while that step is the last thing done', p);
  await key('Enter', 300); s = await st(); p = await pill();
  ok(s.kept === 1 && p && p.state === 'view' && p.t === 'showing 4 photos' && p.act === 'all' && same(s.cells, days(0, 4)), 'after the next edit the bar names the view that is still on, with a way back', [s.kept, p]);
  await shot('pill-4-view');
  await page.click('[data-lumina="ask-rest-act"]'); await wait(400); s = await st(); p = await pill();
  ok(same(s.cells, days(5, 4)) && p && p.state === 'rest' && s.ask === null, 'all on the bar shows every photo again', [s.cells.length, p]);
  await key('Space', 400); p = await pill(); s = await st();
  ok(s.large && !p, 'the large view (Space) has no bar', [s.large, p]);
  await key('Escape', 400);
  await page.click('[data-lumina="ask-hide"]'); await wait(300); p = await pill(); s = await st();
  ok(!p && !s.line && !s.focus, 'the bar\'s × hides it', p);
  const k0 = (await st()).kept; await key('Enter', 250); s = await st();
  ok(s.kept >= 1 && s.kept <= k0 + 1 && !s.line && !(await pill()), '…the keys stay Pick\'s (⏎ keeps, or moves past a keep) and it stays hidden', [k0, s.kept]);   /* since pro sim #3 a decision on the first photo of a view moves on even with the direction on back, so ⏎ here may keep the next one */ await key('Meta+KeyZ', 250);
  await key('Slash', 300); s = await st();
  ok(s.line && s.focus, '…until the next /, which opens the card', s);
  await key('Escape', 350); p = await pill();
  ok(p && p.state === 'rest', '…and closed, the bar is back', p);
  await key('Shift+Meta+KeyK', 300); p = await pill(); s = await st();
  ok(!p && !s.line, '⇧⌘K hides it too', p);
  await key('Meta+KeyK', 300); s = await st();
  ok(s.line && s.focus, '⌘K brings it back open', s);
  await key('Shift+Meta+KeyK', 300); p = await pill(); s = await st();
  ok(!p && !s.line && !s.focus, '⇧⌘K in the open line puts it away hidden', [p, s.line]);
  await key('Slash', 300); await key('Escape', 300);
  await shot('pill-1b-bar');
  await key('Slash', 300); await type('day 1 ke'); await key('Tab', 250); await shot('pill-5-open');
  // hidden is per shoot: another shoot opens with the bar back
  await key('Escape', 300); await key('Shift+Meta+KeyK', 300);
  ok(!(await pill()), 'hidden again before opening another shoot', null);
  { const d2 = await shoot('Other'); bridge.pending = d2; await L(() => __lumina.openFolder());
    await page.waitForFunction(() => { const l = __lumina.logic(); return l.real && l.real.length === 3 && !l.state.realLoad; }, null, { timeout: 60000 });
    await L(() => __lumina.logic().setView('cull')); await wait(500); p = await pill(); s = await st();
    ok(p && p.state === 'rest' && !s.line, 'another shoot opens with the bar back (hidden holds for one shoot only)', p); }
  ok(errors.length === 0, 'the bar: no page errors', errors);
  await ctx.close();
}

// ——— it grows with use: the bar's wording and its key hint (the line itself is the same at every level since 2026-12-02: the text, one ghost, one count; the crumbs only after ⏎)
{
  const { ctx, page, errors, key, st, type, wait, L } = await start(true, { askUses: 0 });
  const look = () => L(() => { const q = x => document.querySelector('[data-lumina="' + x + '"]'), g = [...document.querySelectorAll('[data-lumina="ask-ghost"] > span')].pop(); return { rest: q('ask-rest-t') ? q('ask-rest-t').textContent : null, keys: q('ask-rest-keys') ? q('ask-rest-keys').textContent : null, sug: document.querySelectorAll('[data-lumina="ask-sug-i"], [data-lumina="ask-go"]').length, up: q('ask-up') ? q('ask-up').dataset.open : null, crumbs: document.querySelectorAll('[data-lumina="ask-crumb"]').length, glimpse: q('ask-glimpse') ? q('ask-glimpse').textContent : '', say: q('ask-say') ? q('ask-say').textContent : '', ghost: g ? g.textContent : '', red: document.querySelectorAll('[data-lumina="ask-ghost"] [data-k="unknown"]').length, notes: (() => { try { return __lumina.logic().askCalc().gl; } catch (_) { return ''; } })() }; });
  let v = await look();
  if (process.env.ASK_SHOTS) { await wait(400); await page.screenshot({ path: path.join(process.env.ASK_SHOTS, 'new-1-rest.png') }); }
  ok(/^Ask for photos · try “sharpest of day 1”/.test(v.rest) && v.keys === '/ or ⌘K', 'new: the bar asks plainly, with an example, and says which key opens it', v);
  await key('Slash', 300); v = await look();
  ok(v.sug === 0 && v.up === '0' && v.ghost === '', 'new: the empty line offers nothing, nothing above it', v);
  await type('day 1'); v = await look();
  ok(v.up === '0' && v.crumbs === 0 && v.glimpse === '' && v.say === '5 photos', 'new: a phrase it reads shows only the count, nothing above the text', v);
  if (process.env.ASK_SHOTS) { await wait(400); await page.screenshot({ path: path.join(process.env.ASK_SHOTS, 'new-2-open.png') }); }
  await type(' zorp '); v = await look();
  ok(v.up === '0' && v.crumbs === 0 && v.red === 1 && v.say === '5 photos' && /not used: zorp/.test(v.notes), 'new: a word it can\'t read is marked in the text itself (red, wavy), the count stands, askCalc names it as not used', v);
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Meta+KeyA'); await type(i % 2 ? 'day 2' : 'day 1'); await key('Enter', 250); await wait(3600); await key('Slash', 300); }
  await page.keyboard.press('Meta+KeyA'); await type('day 1'); v = await look();
  ok(v.up === '0' && v.crumbs === 0 && v.glimpse === '' && v.say === '5 photos', 'after three steps: the same line', v);
  await key('Enter', 300); await wait(900); v = await look();
  ok(v.up === '0' && v.crumbs === 0 && /^5 · shown/.test(v.say), '…and after ⏎ the short note in the same one place (owner 2026-12-03: his words stay, no restating), nothing above the line (2026-12-03)', v);
  ok(errors.length === 0, 'grows with use: no page errors', errors);
  await ctx.close();
}
{
  const { ctx, errors, key, type, L } = await start(true, { askUses: 10 });
  const r = await L(() => document.querySelector('[data-lumina="ask-rest-keys"]').textContent);
  ok(r === '', 'after ten steps the bar drops its key hint', r);
  await key('Slash', 300); await type('day 1');
  const g = await L(() => ({ notes: __lumina.logic().askCalc().gl, glimpse: (document.querySelector('[data-lumina="ask-glimpse"]') || {}).textContent || '', say: document.querySelector('[data-lumina="ask-say"]').textContent }));
  ok(/day 1 is 1 Sep/.test(g.notes) && g.glimpse === '' && g.say === '5 photos', '…and how it read the phrase stays on askCalc; the line shows the count', g);
  ok(errors.length === 0, 'ten steps: no page errors', errors);
  await ctx.close();
}
// ——— the count outlives the app: the web view's storage dies with it, so the Mac keeps it in prefs (askUses) and the next launch reads it
{
  let saved;
  { const { ctx, errors, key, type, wait, L, bridge } = await start(true, { askUses: null, prefs: { rating: 3 } });
    ok(await L(() => /^Ask for photos/.test(document.querySelector('[data-lumina="ask-rest-t"]').textContent)), 'first launch: the newcomer\'s bar');
    for (let i = 0; i < 3; i++) { await key('Slash', 300); await type(i % 2 ? 'day 2' : 'day 1'); await key('Enter', 250); await wait(3600); }
    saved = bridge.prefs;
    ok(saved && saved.askUses === 3 && saved.rating === 3, 'each step applied is kept by the Mac in prefs (askUses), with the other prefs', saved);
    ok(await L(() => !('askUses' in __lumina.logic().state.prefs)), '…and is not one of the page\'s own prefs');
    ok(errors.length === 0, 'count: no page errors', errors);
    await ctx.close(); }
  { const { ctx, errors, L } = await start(true, { askUses: null, prefs: saved });
    const t = await L(() => [localStorage.getItem('lumina-ask-uses'), document.querySelector('[data-lumina="ask-rest-t"]').textContent]);
    ok(t[0] === '3' && /^Find or change photos/.test(t[1]), 'the next launch starts from that count: past the newcomer\'s line', t);
    ok(errors.length === 0, 'count, next launch: no page errors', errors);
    await ctx.close(); }
}
await finish();
