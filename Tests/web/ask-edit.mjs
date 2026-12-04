// Edit's ask line (an added element, Debug builds): lumina-ask.js loaded when the host sets window.luminaAsk.
//   Without the flag the Edit page shows no line and / does nothing. With it: / opens one line over the footer, a phrase is
//   said back with the numbers it will set, ⏎ writes the looks through the page's own look state (setLooks, beside setLook)
//   as ONE undo step, the canvas gets the look as it does for a slider, a word it can't read changes nothing, and typing
//   never reaches Edit's keys. The real page with plumbing.js and the Node stand-in for SetsBridge (the image path).
//   node Tests/web/ask-edit.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, makeShoot, Bridge } from './lib.mjs';

deadline('ask-edit.mjs', 300);
const fails = [];
const ok = (c, m, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + m + (extra !== undefined && !c ? '  ' + JSON.stringify(extra) : '')); if (!c) fails.push(m); };

const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-ask-edit-')), dir = path.join(tmp, '2026-09-01'), jpegs = await makeJpegs(browser, 12);
makeShoot(dir, jpegs);

const start = async ask => {
  const bridge = new Bridge(); bridge.renderJpeg = jpegs[3];
  const o = await open(browser, bridge, { ask, prefs: { rating: 4, adv: true, tsz: 1, enter: true, editIntro: true } }), page = o.page;
  bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
  await page.waitForFunction(() => { const l = __lumina.logic(); return !!(l.real && l.real.length && !l.state.realLoad && l.state.realInfo); }, null, { timeout: 30000 });
  await page.evaluate(() => { const l = __lumina.logic(); l.setState({ marks: Object.fromEntries(l.data.order.map(id => [id, 'keep'])) }); });
  await page.waitForTimeout(200);
  await page.evaluate(() => { const l = __lumina.logic(); if (l.tourEnd) l.tourEnd(); l.setState({ gram: null }); l.setView('edit'); });
  await page.waitForFunction(() => window.luminaState && window.luminaState.__owner && window.luminaState.__owner.p(), null, { timeout: 15000 });
  await page.evaluate(() => { const E = window.luminaState.__owner; E.closeIntro(); E.goId(E.order()[5].id); });
  await page.waitForTimeout(700);
  const E = (f, a) => page.evaluate(([f, a]) => new Function('E', 'a', f)(window.luminaState.__owner, a), [String(f), a]);
  const st = () => E(`const q = x => document.querySelector('[data-lumina="' + x + '"]'), O = E.order(), L = id => JSON.stringify(E.look(E.data.byId[id]));
    return { cur: E.state.cur, look: E.look(E.p()), wb: E.val('wb'), wb0: E.p().wbShot || 5500, con: E.val('con'), sh: E.val('sh'), undo: E.state.undo.length, redo: (E.state.redo || []).length, ask: E.state.ask ? E.state.ask.q : null, line: !!q('edit-ask'), focus: !!document.activeElement && document.activeElement.dataset.lumina === 'edit-ask-in',
      say: q('edit-ask-say') ? q('edit-ask-say').textContent : '', ghost: q('edit-ask-ghost') ? q('edit-ask-ghost').textContent : '', footer: E.state.footer, help: !!E.state.help, large: !!E.state.large, crop: !!E.state.crop, sec: E.state.sec, looks: O.map(p => L(p.id)), n: O.length, has: !!window.LuminaAsk, clip: E._clip || null }`);
  const asked = await page.evaluate(() => performance.getEntriesByType('resource').map(e => e.name).filter(n => /lumina-ask\.js/.test(n)));
  const wait = ms => page.waitForTimeout(ms), key = async (k, ms = 150) => { await page.keyboard.press(k); await wait(ms); }, type = async t => { await page.keyboard.type(t, { delay: 15 }); await wait(200); };
  const menu = async name => { await page.evaluate(n => window.__lumina.menu ? window.__lumina.menu(n) : window.luminaEdit[n](), name); await wait(300); }; // the app's Edit ▸ Undo / Redo: the page leaves ⌘Z to the menu in the app
  return { ...o, page, bridge, asked, E, st, wait, key, type, menu };
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ——— without the flag: no script, no line, / is nothing
{
  const { ctx, errors, asked, key, st } = await start(false);
  const s0 = await st();
  ok(!s0.has && !asked.length, 'no host flag: lumina-ask.js is not asked for and LuminaAsk is not defined', [s0.has, asked]);
  ok(!s0.line && s0.ask === null, 'no host flag: Edit shows no line');
  await key('Slash', 300); const s = await st();
  ok(same(s, s0), 'no host flag: / changes nothing', [s0, s]);
  ok(errors.length === 0, 'no host flag: no page errors', errors);
  await ctx.close();
}

// ——— with the flag
{
  const { ctx, page, bridge, errors, asked, E, key, st, type, wait, menu } = await start(true);
  await page.waitForFunction(() => !!window.LuminaAsk, null, { timeout: 10000 });
  const s0 = await st();
  ok(s0.has && asked.length <= 1 && (await page.evaluate(() => document.querySelectorAll('script[src="./lumina-ask.js"]').length)) === 1, 'host flag: lumina-ask.js is loaded once (by Pick; Edit does not load it again)', asked);
  ok(!s0.line && s0.ask === null && s0.n === 12, 'the line starts closed', s0);

  await key('Slash', 300); let s = await st();
  ok(s.line && s.focus && s.ask === '', '/ opens the line over the footer, focused', s);
  const box = await page.evaluate(() => { const a = document.querySelector('[data-lumina="edit-ask"]').getBoundingClientRect(), c = document.querySelector('[data-lumina="canvas"]').getBoundingClientRect(); return { top: a.top, bottom: a.bottom, cb: c.bottom, h: innerHeight }; });
  ok(box.top >= box.cb - 1 && Math.abs(box.bottom - box.h) <= 1, 'the line sits below the photo, never over it (nothing for the native canvas to cut out)', box);

  // typing: said back, never Edit's keys
  await type('a bit warmer'); s = await st();
  ok(s.ask === 'a bit warmer' && new RegExp('^temperature ' + (s0.wb + 200) + ' K · 1 photo · ⏎$').test(s.say), 'the phrase is said back with the number it will set', s.say);
  ok(s.undo === s0.undo && s.cur === s0.cur && same(s.look, s0.look) && !s.help && !s.large && !s.crop && s.sec === s0.sec, 'typing reaches none of Edit\'s keys and changes nothing', s);
  const rendersBefore = bridge.renders.length;
  await key('Enter', 400); s = await st();
  ok(s.wb === s0.wb + 200 && s.undo === s0.undo + 1 && s.ask === '', '⏎ sets it: the look changed, one undo step, the line cleared', s);
  ok(/^ask · temperature/.test(s.footer) && /done$/.test(s.say), 'the footer and the line say what was done', [s.footer, s.say]);
  await wait(900);
  const sent = bridge.renders.slice(rendersBefore).map(m => m.look);
  ok(sent.length >= 1 && new RegExp('wb:' + (s0.wb + 200) + '/').test(sent[sent.length - 1]), 'the canvas is asked for the new look (lumina://render), as for a slider move', sent);
  await menu('undo'); s = await st();
  ok(s.wb === s0.wb && same(s.look, s0.look) && s.undo === s0.undo && s.line, 'the menu\'s Undo, the line still open, puts it back: one step', s);

  // a word it can't read: named, nothing changes
  await type('glorp warmer'); await key('Enter', 250); s = await st();
  ok(!/not a word it knows/.test(s.say) && s.undo === s0.undo && same(s.look, s0.look) && s.ask === 'glorp warmer', 'a word it can\'t read changes nothing, and no sentence names it (owner 2026-12-03)', s);
  await key('Escape', 200); s = await st();
  ok(s.ask === '' && s.line, 'esc clears the line and keeps it open', s);
  await type('contrast'); await key('Enter', 250); s = await st();
  ok(/contrast how\?/.test(s.say) && s.undo === s0.undo, 'a slider with no direction asks how, and changes nothing', s.say);
  await key('Escape', 200);

  // tab finishes a word
  await type('shad'); s = await st();
  ok(s.ghost === 'tab · shadows', 'a word half typed shows what tab would finish', s.ghost);
  await key('Tab', 200); s = await st();
  ok(s.ask === 'shadows ' && s.focus, 'tab takes it', s);
  await key('Escape', 200);

  // steps, a region and other photos: one look change, ONE undo step
  // two other photos that take a look alone (kept frames of one burst share one edit: E.key), one each side of the current one
  const [ia, ib] = await E(`const O = E.order(), c = O.findIndex(q => q.id === E.state.cur), alone = i => i !== c && E.key(O[i]) === O[i].id && E.burstN(O[i]) === 1, I = O.map((_, i) => i);
    return [I.filter(i => i < c && alone(i)).pop(), I.find(i => i > c && alone(i))];`);
  await E(`const O = E.order(); E.selToggle(O[a[0]].id); E.selToggle(O[a[1]].id)`, [ia, ib]); await wait(200);
  await type('contrast to 20, then sky highlights down, then same on selected'); s = await st();
  ok(/^contrast \+20 → sky · highlights −20 → selected · same · 3 photos · ⏎$/.test(s.say), 'three steps are said back as one change', s.say);
  await key('Enter', 400); s = await st();
  const want = { con: 20, masks: [{ id: 'sky', hl: -20 }] };
  ok(s.undo === s0.undo + 1 && same(s.look, want) && [ia, 5, ib].every(i => s.looks[i] === JSON.stringify(want)) && s.looks.filter(x => x !== '{}').length === 3, '⏎ writes all three photos in one undo step', [s.undo, s.looks]);
  ok(await E(`return window.LuminaCore.lookString(E.look(E.p()))`) === 'con:+20 mask:sky/hl=-20', 'the look string carries the mask the way the Masks rail writes it', await E(`return window.LuminaCore.lookString(E.look(E.p()))`));
  await wait(600);
  const store = await page.evaluate(() => { const k = Object.keys(localStorage).find(k => /^lumina-edit\./.test(k)); return k ? JSON.parse(localStorage.getItem(k)).looks : null; });
  ok(!!store && Object.values(store).filter(v => JSON.stringify(v) === JSON.stringify({ con: 20, masks: [{ id: 'sky', hl: -20 }] })).length === 3, 'the page saves the three looks where it saves a slider move (its own Edit store)', store);
  await menu('undo'); s = await st();
  ok(s.undo === s0.undo && s.looks.every(x => x === '{}'), 'one ⌘Z puts every look back', s.looks);
  await menu('redo'); s = await st();
  ok(same(s.look, want) && s.looks.filter(x => x !== '{}').length === 3, '⇧⌘Z brings them again', s.looks);
  await menu('undo');

  // relative to where it is, copy and paste, reset
  await type('contrast to 20'); await key('Enter', 250); await type('contrast up, a bit brighter'); await key('Enter', 300); s = await st();
  ok(s.con === 32 && s.look.ev === 0.15, 'a relative move starts from the photo\'s own value', s.look);
  await type('copy look'); await key('Enter', 250); s = await st();
  ok(same(s.clip, { con: 32, ev: 0.15 }) && s.undo === s0.undo + 2, 'copy look copies, and is not an undo step', s);
  await type('paste on selected'); await key('Enter', 300); s = await st();
  ok([ia, ib].every(i => s.looks[i] === JSON.stringify({ con: 32, ev: 0.15 })) && s.undo === s0.undo + 3, 'paste on selected: the others take it, one step', s.looks);
  await type('everything reset'); await key('Enter', 300); s = await st();
  ok(s.looks.every(x => x === '{}') && s.undo === s0.undo + 4, 'everything reset: as shot, one step', s.looks);
  await type('crop 4:5'); await key('Enter', 300); s = await st();
  ok(s.look.crop && s.look.crop.ratio === '4:5' && /crop:/.test(await E(`return window.LuminaCore.lookString(E.look(E.p()))`)), 'crop 4:5 sets the page\'s crop', s.look);
  await menu('undo');

  // closing: the keys are Edit's again
  await key('Escape', 250); s = await st();
  ok(!s.line && s.ask === null, 'esc on the empty line closes it', s);
  const u = s.undo; await key('KeyA', 600); s = await st();
  ok(s.undo === u + 1, 'the keys are Edit\'s again (A is Auto)', [u, s.undo]);
  ok(errors.length === 0, 'no page errors', errors);
  await ctx.close();
}

await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(fails.length ? '\n' + fails.length + ' failed:\n  ' + fails.join('\n  ') : '\nall ok');
process.exit(fails.length ? 1 : 0);
