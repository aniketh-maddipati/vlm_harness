// Canvas elements (docs/ask-canvas/CATALOGUE.html), on the real Pick page with the ask line and the 9-photo shoot over two days:
//   the checker: el {kind, id, at, …} draws only kinds on the catalogue with the args their kind takes, and says why otherwise (nothing drawn);
//   caption (one line under a photo / a row / beside a band's divider) and count pill (a photo's corner, over a row, beside a divider):
//   anchored to what `at` names, never over another photo, ≤ 10 % of the canvas, the same id replaces, off takes away;
//   ⌘Z takes away the step that made one, ⇧⌘Z brings it back; an ask's program of several is one ⌘Z; esc takes every one away in one press first.
//   node Tests/web/canvas-elements.mjs        LUMINA_REC=<dir> [LUMINA_REC_NAME=<name>]: also a recording (<name>.mp4) of the run into <dir>
import fs from 'fs'; import path from 'path'; import { execFileSync } from 'child_process';
import { askSetup } from './ask-lib.mjs';
const { ok, start, finish } = await askSetup('canvas-elements.mjs', 240);
const REC = process.env.LUMINA_REC || null; if (REC) fs.mkdirSync(REC, { recursive: true });
const { page, L, key, wait } = await start(true, {});
// the recording: frames grabbed while the test runs (10 a second), made an mp4 at the end
let recOn = !!REC, frames = 0; const fdir = REC ? fs.mkdtempSync(path.join(REC, '.frames-')) : null;
const grab = async () => { while (recOn) { try { await page.screenshot({ path: path.join(fdir, String(frames++).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 80 }); } catch (_) {} await new Promise(r => setTimeout(r, 100)); } };
const grabbing = REC ? grab() : null;
await wait(800);
const ids = await L(() => { const d = __lumina.logic().data; return d.order.slice().sort((a, b) => d.byId[a].file.localeCompare(d.byId[b].file)); });
const el = o => L(o => window.luminaCanvas.el(o), o);
const els = () => L(() => window.luminaCanvas.els());
const nodes = () => L(() => [...document.querySelectorAll('[data-lumina="el"]')].filter(n => n.style.visibility !== 'hidden' && getComputedStyle(n).opacity !== '0').map(n => { const r = n.getBoundingClientRect(); return { id: n.dataset.el, kind: n.dataset.kind, t: n.textContent, x: r.x, y: r.y, w: r.width, h: r.height }; }));
const tile = id => L(id => { const n = document.querySelector('[data-tile="' + id + '"]'); if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom, r: r.right }; }, id);
const over = () => L(() => { const T = [...document.querySelectorAll('[data-tile]')].map(n => n.getBoundingClientRect()), hit = []; [...document.querySelectorAll('[data-lumina="el"]')].forEach(n => { if (n.style.visibility === 'hidden') return; const r = n.getBoundingClientRect(); if (n.dataset.kind === 'pill') return; /* a pill sits in its own photo's corner */ T.forEach(t => { if (r.left < t.right - 1 && r.right > t.left + 1 && r.top < t.bottom - 1 && r.bottom > t.top + 1) hit.push(n.dataset.el); }); }); return hit; });
const see = sel => L(sel => { const n = document.querySelector(sel); if (n) n.scrollIntoView({ block: 'center' }); }, sel).then(() => wait(350));
const blur = () => L(() => document.activeElement && document.activeElement.blur());

// 1. the catalogue and the checker
ok(JSON.stringify(await L(() => window.luminaCanvas.elements())) === JSON.stringify(['caption', 'pill', 'badge', 'pane', 'compare', 'ba', 'loupe', 'ask', 'shelf', 'pile', 'bin', 'scrub', 'pending']), 'the catalogue lists what is built: caption, pill, badge, pane, compare, ba, loupe, ask, shelf, pile, bin, scrub, pending');
const no = [[{ kind: 'balloon', at: ids[0] }, /not on the catalogue: balloon/], [{ kind: 'caption', at: ids[0], text: 'x', n: 3 }, /a caption takes no n/], [{ kind: 'caption', at: ids[0] }, /a caption needs text/],
  [{ kind: 'pill', at: ids[0] }, /a pill needs n or text/], [{ kind: 'pill', at: 'nope', n: 1 }, /nothing at nope/], [{ kind: 'pill', at: ids[0], n: 1, colour: 'red' }, /el takes no colour/], [{ at: ids[0], text: 'x' }, /el needs kind/], [{ kind: 'caption', at: ids[0], text: 7 }, /text is not str/], [{ kind: 'badge', at: ids[0] }, /a badge needs n/], [{ kind: 'badge', at: 'row:' + ids[0], n: 2 }, /a badge goes on a photo or a stack/], [{ kind: 'badge', at: ids[0], n: 2, text: 'x' }, /a badge takes no text/], [{ kind: 'pane' }, /a pane needs ids/], [{ kind: 'pane', ids: ['nope'] }, /a pane needs photos/], [{ kind: 'pane', ids: [ids[0]], at: ids[0] }, /a pane takes no at/], [{ kind: 'compare', ids: [ids[0]] }, /compare takes 2 to 4/], [{ kind: 'compare', ids: ids.slice(0, 5) }, /compare takes 4 at most/], [{ kind: 'ba', at: ids[0], look: 'warm' }, /shows the auto look/], [{ kind: 'ba', at: 'row:' + ids[0] }, /goes on a photo/], [{ kind: 'loupe', at: ids[0], on: 'toes' }, /a loupe looks at eyes/], [{ kind: 'loupe', at: ids[0], x: 0.2 }, /x and y together/], [{ kind: 'loupe', at: ids[0], z: 20 }, /z is not int:2..8/], [{ kind: 'ask', q: 'which?', choices: ['a'] }, /2 or 3 answers/], [{ kind: 'ask', q: 'which?', choices: ['a', 'b', 'c', 'd'] }, /2 or 3 answers/], [{ kind: 'ask', q: 'which?', choices: ['a', 'b'], then: { 0: [{ op: 'explode' }] } }, /then\[0\] is not a program/], [{ kind: 'ask', q: 'which?', choices: ['a', 'b'], at: ids[0] }, /a question takes no at/], [{ kind: 'pending', at: ids[0], job: 'j999' }, /no ask job j999/], [{ kind: 'pending', at: ids[0], then: { kind: 'ask' } }, /then is the element/]];
for (const [o, re] of no) { const r = await el(o); ok(r && r.ok === false && re.test(r.why), 'refused: ' + JSON.stringify(o) + ' → ' + (r && r.why), r); }
await wait(200);
ok((await els()).length === 0 && (await nodes()).length === 0, 'a refused element draws nothing');
const ops = await L(() => window.luminaCanvas.ops().find(o => o.name === 'el'));
ok(ops && ops.change === false && ops.cost === 'view', 'el is in the op table (planner sees it), a view step', ops);

// 2. caption under a photo, a count pill in a photo's corner
let r = await el({ kind: 'caption', id: 'c1', at: ids[3], text: 'eyes closed in this one' }); await wait(450);
ok(r.ok && r.crumb && /^caption/.test(r.crumb), 'a caption draws, its crumb says so', r);
let N = await nodes(), T = await tile(ids[3]); const c1 = N.find(n => n.id === 'c1');
ok(c1 && c1.t === 'eyes closed in this one' && c1.y >= T.b - 1 && c1.y <= T.b + 12 && Math.abs(c1.x - T.x) < 2, 'the caption sits right under its photo, left-aligned with it', [c1, T]);
await see('[data-tile="' + ids[5] + '"]'); r = await el({ kind: 'pill', id: 'p1', at: ids[5], n: 3, of: 9 }); await wait(450);
N = await nodes(); T = await tile(ids[5]); const p1 = N.find(n => n.id === 'p1');
ok(p1 && p1.t === '3 of 9' && p1.x >= T.x && p1.y >= T.y && p1.x + p1.w <= T.r && p1.y + p1.h <= T.b && p1.w * p1.h < T.w * T.h * 0.1, 'the pill sits in its photo\'s corner, small', [p1, T]);
r = await el({ kind: 'pill', id: 'p2', at: 'row:' + ids[5], text: 'burst · 3' }); await wait(450);
N = await nodes(); const p2 = N.find(n => n.id === 'p2');
ok(p2 && p2.t === 'burst · 3' && p2.y + p2.h <= T.y, 'a row\'s pill sits over its row', [p2, T]);
ok((await over()).length === 0, 'no caption lies over a photo', await over());
const pres = await L(() => { const f = k => { const n = document.querySelector('[data-lumina="el"][data-kind="' + k + '"]'); return n ? { fs: parseFloat(getComputedStyle(n).fontSize), h: n.offsetHeight } : null; }; return { caption: f('caption'), pill: f('pill') }; });
ok(pres.caption && pres.caption.fs >= 15 && pres.caption.h >= 28 && (!pres.pill || (pres.pill.fs >= 14 && pres.pill.h >= 26)), 'presence: a caption\'s words ≥ 15 px on a plate, a pill\'s number ≥ 14 px', pres);
const cur = await els();
ok(cur.length === 3 && cur.filter(e => e.shown && e.box).length >= 2 && cur.find(e => e.id === 'p1').shown, 'els() names what shows, with its box (out of the canvas: shown false)', cur);

// 3. the same id replaces; off takes one away, or a kind
await el({ kind: 'caption', id: 'c1', at: ids[3], text: 'sharpest of the row' }); await wait(450);
N = await nodes(); ok(N.filter(n => n.id === 'c1').length === 1 && N.find(n => n.id === 'c1').t === 'sharpest of the row', 'the same id replaces the element', N);
r = await el({ id: 'p1', off: true }); await wait(500);
ok(r.ok && !(await nodes()).some(n => n.id === 'p1') && (await els()).length === 2, 'off with an id takes that one away', await els());
r = await el({ id: 'zz', off: true }); ok(r.ok === false && /no element zz/.test(r.why), 'off on an id that is not there is refused', r);

// 4. ⌘Z / ⇧⌘Z: one step each
await blur(); await key('Meta+z', 500);
ok((await els()).some(e => e.id === 'p1'), '⌘Z brings back what off took away', await els());
await key('Meta+z', 500);
ok((await els()).find(e => e.id === 'c1').text === 'eyes closed in this one', '⌘Z again: the caption before it was replaced', await els());
await key('Meta+Shift+z', 500);
ok((await els()).find(e => e.id === 'c1').text === 'sharpest of the row', '⇧⌘Z redoes', await els());

// 5. esc: every element away in one press, before the arrangement steps back; then esc goes on as before
const P = [ids[0], ids[2], ids[5]];
await L(P => window.luminaCanvas.arrange({ bands: [{ name: 'people', ids: P }] }), P); await wait(500);
await see('[data-lumina="band-divider"][data-band="0"]'); await el({ kind: 'pill', id: 'b0', at: 'band:0', n: 3 }); await el({ kind: 'caption', id: 'b1', at: 'band:1', text: 'no one in these' }); await wait(500);
const b0 = (await nodes()).find(n => n.id === 'b0'), dv0 = await L(() => { const d = document.querySelector('[data-lumina="band-divider"]'), r = d.getBoundingClientRect(), s = d.querySelector('span').getBoundingClientRect(); return { y: r.y, b: r.bottom, sr: s.right }; });
await see('[data-lumina="band-divider"][data-band="1"]'); N = await nodes(); const dv = await L(() => [...document.querySelectorAll('[data-lumina="band-divider"]')].map(d => { const r = d.getBoundingClientRect(), s = d.querySelector('span').getBoundingClientRect(); return { y: r.y, b: r.bottom, sr: s.right }; }));
const b1 = N.find(n => n.id === 'b1'); dv[0] = dv0;
ok(b0 && b1 && b0.x > dv[0].sr && b0.y >= dv[0].y && b0.y + b0.h <= dv[0].b + 4 && b1.x > dv[1].sr && b1.y >= dv[1].y - 2 && b1.y + b1.h <= dv[1].b + 4, 'a band\'s pill and caption sit on its divider, after its name', [b0, b1, dv]);
if (REC) await wait(1200);
await blur(); await key('Escape', 500);
ok((await els()).length === 0 && (await nodes()).length === 0, 'esc takes every element away in one press', await els());
ok(await L(() => !!(window.luminaCanvas.current() || {}).bands), 'that esc left the arrangement as it was');
await key('Escape', 400); await key('Escape', 400);
ok(await L(() => !window.luminaCanvas.current()), 'the next esc steps back as before');

// 6. an ask's program of several elements is one ⌘Z
await L(I => new Promise(res => { const l = __lumina.logic(); l.cvRun([{ op: 'el', kind: 'pill', at: I[0], n: 1, of: 2 }, { op: 'el', kind: 'caption', at: I[0], text: 'the keeper' }, { op: 'el', kind: 'pill', at: I[8], text: 'last' }], x => { l.undoJoin(x.u0, 'ask: mark them'); res(); }); }), ids); await wait(700);
ok((await els()).length === 3, 'a program draws its three elements', await els());
if (REC) await wait(1200);
await blur(); await key('Meta+z', 600);
ok((await els()).length === 0, 'one ⌘Z takes the whole program away', await els());

// 6b. the "2 good" badge: top right on a photo (a frame of a folded stack names its stack: the stack's cover tile), green for a good word
await see('[data-tile="' + ids[4] + '"]');
r = await el({ kind: 'badge', id: 'g1', at: ids[4], n: 2 }); await wait(450);
N = await nodes(); T = await tile(ids[4]); const g1 = N.find(n => n.id === 'g1');
ok(r.ok && r.crumb === '2 good' && g1 && g1.t === '2 good' && Math.abs(g1.x + g1.w - (T.r - 8)) <= 2 && Math.abs(g1.y - (T.y + 8)) <= 2, 'a badge sits top right on its photo, "2 good"', [r, g1, T]);
const col = await L(() => { const c = getComputedStyle(document.querySelector('[data-el="g1"]')); return { bg: c.backgroundColor, fs: parseFloat(c.fontSize), h: document.querySelector('[data-el="g1"]').offsetHeight }; });
ok(col.bg === 'rgb(158, 215, 176)' && col.fs >= 14 && col.h >= 26, 'a good word is a filled green chip, its words ≥ 14 px', col);
r = await el({ kind: 'badge', id: 'g2', at: ids[3], n: 1, word: 'blurred' }); await wait(450);
ok(r.ok && (await nodes()).find(n => n.id === 'g2').t === '1 blurred' && await L(() => getComputedStyle(document.querySelector('[data-el="g2"]')).color) !== 'rgb(158, 215, 176)', 'another word, not green', await nodes());
if (REC) await wait(1500);
await blur(); await key('Escape', 400);
ok((await nodes()).length === 0, 'esc takes the badges away');

// 6c. the pane: a side panel at the right with copies of a few photos; the canvas narrows beside it, so no photo is under it; a click goes to the photo
const before = await L(() => { const l = __lumina.logic(); return { aw: l.state.availW, n: l.layout().cells.length }; });
r = await el({ kind: 'pane', ids: [ids[0], ids[3], ids[5]], title: 'the walker' }); await wait(800);
const pn = await L(() => { const n = document.querySelector('[data-lumina="el"][data-kind="pane"]'), sc = document.querySelector('[data-screen-label="1 Cull"]'); if (!n) return null; const r = n.getBoundingClientRect(), b = sc.getBoundingClientRect(), T = [...document.querySelectorAll('[data-tile]')].map(t => t.getBoundingClientRect());
  return { x: r.x, r: r.right, w: r.width, h: r.height, scR: b.right, pad: getComputedStyle(sc).paddingRight, imgs: n.querySelectorAll('img[data-pane]').length, title: n.textContent, under: T.filter(t => t.right > r.x + 1 && t.left < r.right && t.bottom > r.y && t.top < r.bottom).length, aw: __lumina.logic().state.availW, n: __lumina.logic().layout().cells.length }; });
ok(r.ok && r.crumb === 'the walker · 3' && pn && pn.imgs === 3 && /the walker/.test(pn.title) && Math.abs(pn.r - (pn.scR - 6)) <= 3 && pn.w + 12 === parseInt(pn.pad) && /^set aside · 3 photos/.test(pn.title), 'a pane at the right holds copies of the three photos, headed "set aside · 3 photos" and titled', [r, pn]);
const sideW = await L(() => __lumina.logic().elSideW());
ok(pn && pn.pad === sideW + 'px' && sideW >= 260 && sideW <= 380 && pn.aw < before.aw && pn.under === 0 && pn.n === before.n, 'the canvas narrows beside it: no photo under the pane, every photo still there', [before, pn]);
await L(I => document.querySelector('[data-lumina="el"][data-kind="pane"] img[data-pane="' + I[3] + '"]').click(), ids); await wait(500);
ok(await L(I => __lumina.logic().state.cur === I[3] || __lumina.logic().cellIdOf(I[3]) === __lumina.logic().state.cur, ids), 'a click on a photo in the pane moves the cursor to it');
r = await el({ kind: 'pane', ids: [ids[8]], title: 'last' }); await wait(500);
ok((await els()).filter(e => e.kind === 'pane').length === 1 && (await L(() => document.querySelectorAll('[data-kind="pane"]').length)) === 1, 'a new pane replaces the one showing', await els());
if (REC) await wait(1500);
await blur(); await key('Escape', 700);
const after = await L(() => ({ aw: __lumina.logic().state.availW, pad: getComputedStyle(document.querySelector('[data-screen-label="1 Cull"]')).paddingRight, n: document.querySelectorAll('[data-kind="pane"]').length }));
ok(after.n === 0 && after.pad === '0px' && after.aw === before.aw, 'esc: the pane goes, the canvas widens back', [before, after]);

// 6d. compare: 2–4 photos large on the right half, the canvas narrowed to the left half; it takes the pane's side (one at a time)
r = await el({ kind: 'pane', ids: [ids[0]] }); r = await el({ kind: 'compare', ids: [ids[5], ids[6], ids[7]], title: 'the burst' }); await wait(900);
const cg = await L(() => { const n = document.querySelector('[data-kind="compare"]'), sc = document.querySelector('[data-screen-label="1 Cull"]'); if (!n) return null; const r = n.getBoundingClientRect(), b = sc.getBoundingClientRect(), I = [...n.querySelectorAll('img[data-pane]')].map(i => i.getBoundingClientRect()), T = [...document.querySelectorAll('[data-tile]')].map(t => t.getBoundingClientRect());
  return { w: r.width, half: b.width / 2, x: r.x, scR: b.right, imgs: I.length, big: Math.min(...I.map(i => i.width)), under: T.filter(t => t.right > r.x + 1 && t.left < r.right && t.bottom > r.y && t.top < r.bottom).length, panes: document.querySelectorAll('[data-kind="pane"]').length, n: __lumina.logic().layout().cells.length }; });
ok(r.ok && r.crumb === 'the burst · 3 side by side' && cg && cg.imgs === 3 && cg.panes === 0 && Math.abs(cg.w - (cg.half - 12)) <= 4 && cg.big > 250, 'compare: three photos large on the right half, the pane it replaced gone', [r, cg]);
ok(cg && cg.under === 0 && cg.n === 9, 'nothing under it, every photo still on the canvas', cg);
await L(I => document.querySelector('[data-kind="compare"] img[data-pane="' + I[6] + '"]').click(), ids); await wait(400);
ok(await L(I => { const l = __lumina.logic(); return l.state.cur === I[6] || l.cellIdOf(I[6]) === l.state.cur; }, ids) && await L(I => [...document.querySelectorAll('[data-kind="compare"] img[data-pane]')].filter(i => i.style.boxShadow.includes('239, 236, 230')).map(i => i.dataset.pane).join() === I[6], ids), 'a click on one: the cursor goes to it, that one ringed in the grid');
if (REC) await wait(1500);
await blur(); await key('Escape', 700);
ok(await L(() => !document.querySelector('[data-kind="compare"]') && getComputedStyle(document.querySelector('[data-screen-label="1 Cull"]')).paddingRight === '0px'), 'esc: compare goes, the canvas is whole again');

// 6e. before / after: on the photo's own tile, the right side the auto look; drag the line
await see('[data-tile="' + ids[1] + '"]');
r = await el({ kind: 'ba', id: 'w', at: ids[1] }); await wait(900);
const ba = await L(I => { const n = document.querySelector('[data-kind="ba"]'), t = document.querySelector('[data-tile="' + I[1] + '"]'); if (!n) return null; const a = n.getBoundingClientRect(), b = t.getBoundingClientRect(), im = n.querySelector('[data-lumina="el-after"]');
  return { dx: Math.abs(a.x - b.x), dy: Math.abs(a.y - b.y), dw: Math.abs(a.width - b.width), dh: Math.abs(a.height - b.height), look: n.dataset.look, clip: im.style.clipPath, split: n.dataset.split, txt: n.textContent }; }, ids);
ok(r.ok && r.crumb === 'before / after' && ba && ba.dx < 2 && ba.dy < 2 && ba.dw < 2 && ba.dh < 2 && ba.split === '50' && /before/.test(ba.txt) && /after/.test(ba.txt), 'before / after lies on its photo, split in the middle, labelled', ba);
ok(ba && typeof ba.look === 'string' && ba.look.length > 0, 'the after side carries the auto look (' + (ba && ba.look) + ')', ba);
const hb = await L(() => { const h = document.querySelector('[data-lumina="el-wipe"]').getBoundingClientRect(); return { x: h.x + h.width / 2, y: h.y + h.height / 2, w: document.querySelector('[data-kind="ba"]').getBoundingClientRect().width, x0: document.querySelector('[data-kind="ba"]').getBoundingClientRect().x }; });
await page.mouse.move(hb.x, hb.y); await page.mouse.down(); await page.mouse.move(hb.x0 + hb.w * 0.25, hb.y, { steps: 6 }); await page.mouse.up(); await wait(300);
ok(await L(() => document.querySelector('[data-kind="ba"]').dataset.split) === '25', 'dragging the line moves the split', await L(() => document.querySelector('[data-kind="ba"]').dataset.split));
if (REC) await wait(1200);

// 6f. loupe: a circle on the spot, z times; a spot not found says so and looks at the centre
await blur(); await key('Escape', 400);
r = await el({ kind: 'loupe', id: 'lp', at: ids[1], x: 0.3, y: 0.4, z: 4 }); await wait(500);
const lp = await L(I => { const n = document.querySelector('[data-kind="loupe"]'), t = document.querySelector('[data-tile="' + I[1] + '"]').getBoundingClientRect(); if (!n) return null; const a = n.getBoundingClientRect(), im = n.querySelector('img'), ir = im.getBoundingClientRect();
  return { cx: a.x + a.width / 2, cy: a.y + a.height / 2, sx: t.x + 0.3 * t.width, sy: t.y + 0.4 * t.height, D: a.width, sc: (b => a.x >= b.x && a.right <= b.right && a.y >= b.y && a.bottom <= b.bottom)(document.querySelector('[data-screen-label="1 Cull"]').getBoundingClientRect()), iw: ir.width, tw: Math.max(t.width, 320), spotX: ir.x + 0.3 * ir.width, spotY: ir.y + 0.4 * ir.height, z: n.textContent }; }, ids);
ok(r.ok && lp && lp.sc && lp.D >= 170 && Math.abs(lp.cx - lp.sx) <= 2 && Math.abs(lp.cy - lp.sy) <= 2 && Math.abs(lp.iw - 4 * lp.tw) <= 2 && Math.abs(lp.spotX - lp.cx) <= 2 && Math.abs(lp.spotY - lp.cy) <= 2 && /4×/.test(lp.z), 'the loupe (≥ 170 px, inside the canvas) sits on the spot, the photo 4× under it with the spot at its middle', lp);
r = await el({ kind: 'loupe', id: 'lp', at: ids[1], on: 'eyes' }); await wait(500);
ok(r.ok && await L(() => document.querySelector('[data-kind="loupe"]').dataset.spot) === 'no eyes found · centre', 'no face measured: the loupe says so and looks at the centre', await L(() => document.querySelector('[data-kind="loupe"]').textContent));
if (REC) await wait(1200);
await blur(); await key('Escape', 400);
ok((await nodes()).length === 0, 'esc takes the wipe and the loupe away');

// 6g. the question card: top of the side column, the canvas narrowed beside it; ⏎ takes the first answer, 2 the second, each answer's program one ⌘Z; esc drops it
await L(() => { window.__elAns = []; window.addEventListener('luminaElAnswer', e => window.__elAns.push(e.detail)); });
const kept = I => L(I => I.map(id => __lumina.logic().state.marks[id] === 'keep'), I);
const Q = { kind: 'ask', q: 'Keep one per burst, or every sharp one?', choices: ['one per burst', 'every sharp one'], then: { 0: [{ op: 'keep', ids: [ids[0]] }], 1: [{ op: 'keep', ids: [ids[1]] }, { op: 'keep', ids: [ids[2]] }] } };
r = await el(Q); await wait(700);
const qc = await L(() => { const n = document.querySelector('[data-kind="ask"]'), sc = document.querySelector('[data-screen-label="1 Cull"]'); if (!n) return null; const a = n.getBoundingClientRect(), b = sc.getBoundingClientRect(), T = [...document.querySelectorAll('[data-tile]')].map(t => t.getBoundingClientRect());
  return { right: Math.abs(a.right - (b.right - 6)) <= 3, top: Math.abs(a.y - (b.y + 8)) <= 3, pad: getComputedStyle(sc).paddingRight, under: T.filter(t => t.right > a.x + 1 && t.left < a.right && t.bottom > a.y && t.top < a.bottom).length, btn: [...n.querySelectorAll('[data-choice]')].map(b => b.textContent) }; });
ok(r.ok && /^asks · Keep one per burst/.test(r.crumb) && qc && qc.right && qc.top && qc.pad === sideW + 'px' && qc.under === 0 && qc.btn.length === 2 && /^one per burst⏎$/.test(qc.btn[0]) && /^every sharp one2$/.test(qc.btn[1]), 'the question sits at the top right, the canvas narrowed beside it, answers with their keys', [r, qc]);
await blur(); await key('Enter', 700);
ok(!(await els()).some(e => e.kind === 'ask') && JSON.stringify(await kept([ids[0], ids[1]])) === '[true,false]' && (await L(() => window.__elAns))[0].i === 0, '⏎ takes the first answer: its program ran, the card went, the asker was told', [await els(), await kept([ids[0], ids[1]])]);
await key('Meta+z', 600);
ok(JSON.stringify(await kept([ids[0]])) === '[false]' && !(await els()).some(e => e.kind === 'ask'), '⌘Z undoes the answer (the card stays gone)', await kept([ids[0]]));
await el(Q); await wait(500); await blur(); await key('Digit2', 700);
ok(JSON.stringify(await kept([ids[0], ids[1], ids[2]])) === '[false,true,true]', '2 takes the second answer: both its keeps', await kept([ids[0], ids[1], ids[2]]));
await key('Meta+z', 600);
ok(JSON.stringify(await kept([ids[1], ids[2]])) === '[false,false]', 'one ⌘Z undoes the whole answer', await kept([ids[1], ids[2]]));
await el(Q); await el({ kind: 'pane', ids: [ids[3], ids[4]], title: 'these' }); await wait(700);
const qp = await L(() => { const a = document.querySelector('[data-kind="ask"]').getBoundingClientRect(), p = document.querySelector('[data-kind="pane"]').getBoundingClientRect(); return { below: p.y >= a.bottom + 4, x: Math.abs(p.x - a.x) <= 1 }; });
ok(qp.below && qp.x, 'a pane shown with the question sits under it in the side column', qp);
if (REC) await wait(1500);
await blur(); await key('Escape', 600);
ok((await els()).length === 0 && JSON.stringify(await kept([ids[0], ids[1]])) === '[false,false]', 'esc drops the question and the pane; nothing ran', await els());

// 6h. pending: a dashed place and "measuring…" while an ask job runs; when it ends, the element it waited for takes its place
await see('[data-tile="' + ids[2] + '"]');
const jid = await L(() => __lumina.logic().jbAdd({ q: 'eyes closed', kind: 'find' }).id);
r = await el({ kind: 'pending', id: 'pd', at: ids[2], text: 'finding eyes…', job: jid, then: { kind: 'badge', at: ids[2], n: 2 } }); await wait(500);
const pd = await L(I => { const n = document.querySelector('[data-kind="pending"]'), t = document.querySelector('[data-tile="' + I[2] + '"]').getBoundingClientRect(); if (!n) return null; const a = n.getBoundingClientRect(); return { on: Math.abs(a.x - t.x) < 2 && Math.abs(a.width - t.width) < 2, txt: n.textContent, dash: getComputedStyle(n).borderTopStyle }; }, ids);
ok(r.ok && pd && pd.on && pd.txt === 'finding eyes…' && pd.dash === 'dashed', 'pending: a dashed outline on the photo and its words', pd);
await L(J => { const l = __lumina.logic(), j = l.jbAll().find(x => x.id === J); j.state = 'done'; j.n = 2; l.jbEmit('done', j); }, jid); await wait(700);
const af = await els();
ok(af.length === 1 && af[0].id === 'pd' && af[0].kind === 'badge' && (await nodes()).find(n => n.id === 'pd' && n.kind === 'badge' && n.t === '2 good'), 'the job ended: the badge it waited for takes its place (same id)', af);
if (REC) await wait(1200);
await blur(); await key('Escape', 400);

// 6i. shelf, pile and bin: the side column's holders, stacked under each other; + puts the cursor's photo in, elPut a list; a bin keeps or marks not kept as it takes
for (const [o, re] of [[{ kind: 'bin', id: 'b' }, /a bin needs does/], [{ kind: 'bin', does: 'delete' }, /a bin keeps, marks not kept, or collects/], [{ kind: 'shelf', ids: [ids[0]] }, /a shelf needs name/], [{ kind: 'shelf', name: 'x', ids: ['nope'] }, /none of these photos are here/]]) { const r = await el(o); ok(r && r.ok === false && re.test(r.why), 'refused: ' + JSON.stringify(o) + ' → ' + (r && r.why), r); }
await L(P => new Promise(res => { const l = __lumina.logic(); l.cvRun([{ op: 'el', kind: 'shelf', id: 'sh', name: 'for the album', ids: [P[0], P[1]] }, { op: 'el', kind: 'pile', id: 'pl', name: 'maybe', ids: [P[3], P[4], P[5]] }, { op: 'el', kind: 'bin', id: 'b', does: 'keep' }], x => { l.undoJoin(x.u0, 'ask: holders'); res(); }); }), ids); await wait(700);
const hc = await L(() => ['shelf', 'pile', 'bin'].map(k => { const n = document.querySelector('[data-kind="' + k + '"]'); if (!n) return null; const a = n.getBoundingClientRect(); return { k, x: a.x, y: a.y, b: a.bottom, n: n.querySelector('[data-lumina="el-count"]').textContent, im: n.querySelectorAll('img').length }; }));
const pad = await L(() => __lumina.logic().elPad()), cw = await L(() => document.querySelector('[data-screen-label="1 Cull"]').getBoundingClientRect().right);
ok(hc.every(Boolean) && hc[0].y < hc[1].y && hc[0].b <= hc[1].y && hc[1].b <= hc[2].y && hc.every(c => Math.abs(c.x - hc[0].x) <= 1 && c.x >= cw - pad) && hc[0].n === '2' && hc[0].im === 2 && hc[1].n === '3' && hc[2].n === '0', 'shelf, pile, bin stacked in the side column with their counts, the canvas narrowed beside them', [hc, pad, cw]);
ok((await over()).length === 0, 'no photo under the side column');
await L(I => __lumina.logic().setState({ cur: I[6] }), ids); await wait(200);
await L(() => document.querySelector('[data-kind="shelf"] [data-lumina="el-put"]').click()); await wait(500);
ok((await els()).find(e => e.id === 'sh').ids.length === 3 && await L(() => document.querySelector('[data-kind="shelf"] [data-lumina="el-count"]').textContent) === '3', '+ puts the photo under the cursor on the shelf');
await blur(); await key('Meta+z', 500);
ok((await els()).find(e => e.id === 'sh').ids.length === 2, '⌘Z takes it off the shelf again');
r = await L(I => window.luminaCanvas.elPut('b', [I[6], I[7]]), ids); await wait(500);
ok(r.ok && r.n === 2 && JSON.stringify(await kept([ids[6], ids[7]])) === '[true,true]' && await L(() => document.querySelector('[data-kind="bin"] [data-lumina="el-count"]').textContent) === '2', 'a keep bin keeps what is put in it (elPut, the seam a drop calls)', r);
await key('Meta+z', 500);
ok(JSON.stringify(await kept([ids[6], ids[7]])) === '[false,false]' && (await els()).find(e => e.id === 'b').ids.length === 0, 'one ⌘Z takes both out of the bin and undoes their keeps');
r = await L(() => window.luminaCanvas.elPut('nope', []));
ok(r.ok === false && /no shelf, pile or bin nope/.test(r.why), 'elPut into nothing is refused', r);
if (REC) await wait(1200);
await L(() => document.querySelector('[data-kind="pile"] [data-lumina="el-walk"]').click()); await wait(600);
const tv = await L(() => window.luminaCanvas.viewNow());
ok(tv && tv.kind === 'strip' && JSON.stringify(tv.ids) === JSON.stringify([ids[3], ids[4], ids[5]]), 'a click on the pile walks through it one at a time', tv);
if (REC) await wait(1200);
await blur(); await key('Escape', 500);
ok(!(await L(() => window.luminaCanvas.viewNow())) && (await els()).length === 3, 'esc leaves the walk first, the holders stay');
await key('Escape', 500);
ok((await els()).length === 0 && await L(() => __lumina.logic().elPad()) === 0, 'esc again takes them away, the canvas full width again');

// 6j. the scrubber: ticks under a stack's cover, one per frame in time order; sliding across shows that frame on the cover in place; a click goes to it
const stk = await L(() => { const l = __lumina.logic(), g = Object.values(l.data.G).find(g => g.frames.length > 2); return g ? { f: g.frames.map(f => f.id), pick: g.ranked[0].id, srcs: g.frames.map(f => f.lg || f.src) } : null; });
const lone = await L(() => { const l = __lumina.logic(); return Object.values(l.data.G).find(g => g.frames.length === 1).frames[0].id; });
r = await el({ kind: 'scrub', at: lone });
ok(r.ok === false && /a scrubber goes on a stack/.test(r.why), 'a scrubber on a lone photo is refused', r);
await see('[data-tile="' + stk.pick + '"]');
r = await el({ kind: 'scrub', id: 'sc', at: stk.f[stk.f.length - 1] }); await wait(500);
const sb = await L(P => { const n = document.querySelector('[data-kind="scrub"]'), t = document.querySelector('[data-tile="' + P + '"]').getBoundingClientRect(); if (!n) return null; const a = n.getBoundingClientRect(), T = [...n.querySelectorAll('[data-tick]')];
  return { under: a.y >= t.bottom && a.y - t.bottom <= 6 && Math.abs(a.x - t.x) <= 1 && Math.abs(a.width - t.width) <= 1, h: a.height, ticks: T.map(x => x.dataset.tick), tall: T.map(x => x.offsetHeight), l: n.querySelector('[data-lumina="el-scrub-at"]').textContent, bar: (b => ({ x: b.x, y: b.y + b.height / 2, w: b.width }))(n.querySelector('[data-lumina="el-ticks"]').getBoundingClientRect()), t: { x: t.x, y: t.y, w: t.width, h: t.height } }; }, stk.pick);
ok(r.ok && sb && sb.under && sb.h <= 20 && JSON.stringify(sb.ticks) === JSON.stringify(stk.f) && sb.tall[stk.f.indexOf(stk.pick)] > Math.min(...sb.tall) && /^\d+ frames/.test(sb.l), 'a scrubber: one tick per frame in time order under the stack\'s cover, the pick\'s taller', [r, sb, stk]);
ok((await over()).length === 0, 'the scrubber covers no photo');
const NF = stk.f.length; let seen = [];
for (let i = 0; i < NF; i++) { await page.mouse.move(sb.bar.x + sb.bar.w * (i + 0.5) / NF, sb.bar.y); await wait(REC ? 450 : 120);
  seen.push(await L(t => { const n = document.querySelector('[data-kind="scrub"]'), pk = n.querySelector('[data-lumina="el-peek"]'), a = pk.getBoundingClientRect(); return { at: n.dataset.at, src: pk.getAttribute('src'), shown: pk.style.display !== 'none', on: Math.abs(a.x - t.x) <= 1 && Math.abs(a.y - t.y) <= 1 && Math.abs(a.width - t.w) <= 1, l: n.querySelector('[data-lumina="el-scrub-at"]').textContent }; }, sb.t)); }
ok(seen.every((v, i) => v.shown && v.on && v.at === String(i) && v.src === stk.srcs[i] && v.l.startsWith((i + 1) + ' / ' + NF)), 'sliding across shows each frame in turn on the cover, in place, with "i / N"', seen);
await page.mouse.move(sb.bar.x, sb.bar.y - 300); await wait(200);
ok(await L(() => document.querySelector('[data-kind="scrub"] [data-lumina="el-peek"]').style.display) === 'none', 'leaving the strip puts the cover back');
await page.mouse.click(sb.bar.x + sb.bar.w * 1.5 / NF, sb.bar.y); await wait(500);
const scCur = await L(() => __lumina.logic().state.cur);
ok(scCur === stk.f[1] || scCur === await L(id => __lumina.logic().cellIdOf(id), stk.f[1]), 'a click on the second tick goes to the second frame', [scCur, stk.f[1]]);
if (REC) await wait(1000);
await blur(); await key('Escape', 400);
ok(!(await els()).length, 'esc takes the scrubber away');

// 7. chrome ≤ 10 %: a pill on every photo and a caption under every row
await L(I => { I.forEach((id, k) => window.luminaCanvas.el({ kind: 'pill', at: id, n: k + 1, of: I.length })); }, ids);
const rows = await L(() => __lumina.logic().layout().rows.filter(r => !r.hide && r.cells.length).map(r => r.r.ids[0]));
await L(R => R.forEach(id => window.luminaCanvas.el({ kind: 'caption', at: id, text: 'a row of alike photos' })), rows); await wait(700);
const area = await L(() => { const sc = document.querySelector('[data-screen-label="1 Cull"]').getBoundingClientRect(); let a = 0; document.querySelectorAll('[data-lumina="el"]').forEach(n => { if (n.style.visibility === 'hidden') return; const r = n.getBoundingClientRect(); const w = Math.max(0, Math.min(r.right, sc.right) - Math.max(r.left, sc.left)), h = Math.max(0, Math.min(r.bottom, sc.bottom) - Math.max(r.top, sc.top)); a += w * h; }); return a / (sc.width * sc.height); });
ok(area > 0 && area <= 0.10, 'a pill on every photo and a caption under each row cover ≤ 10 % of the canvas (' + (area * 100).toFixed(1) + ' %)', area);
if (REC) await wait(1500);
await blur(); await key('Escape', 400);
ok((await nodes()).length === 0, 'esc clears them all');

// 8. elements follow the scroll; out of the canvas they hide
await L(I => window.luminaCanvas.el({ kind: 'caption', id: 'last', at: I[8], text: 'the last one' }), ids); await wait(400);
await see('[data-tile="' + ids[8] + '"]');
const s0 = (await els()).find(e => e.id === 'last'), t0 = await tile(ids[8]);
await L(() => { document.querySelector('[data-screen-label="1 Cull"]').scrollTop -= 120; }); await wait(400);
const s1 = (await els()).find(e => e.id === 'last'), t1 = await tile(ids[8]);
ok(t0 && t1 && s0.shown && s1.shown && Math.abs((s0.box.y - s1.box.y) - (t0.y - t1.y)) <= 2 && Math.abs(s1.box.y - t1.b) <= 6, 'a caption moves with its photo when the canvas scrolls', [s0, s1, t0, t1]);
const errs = await L(() => (window.__luminaErrors || []).length);
ok(!errs, 'no page errors');

if (REC) { recOn = false; await grabbing; const out = path.join(REC, (process.env.LUMINA_REC_NAME || 'canvas-elements') + '.mp4'); try { execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '10', '-i', path.join(fdir, '%05d.jpg'), '-vf', 'scale=1280:-2', '-pix_fmt', 'yuv420p', out]); console.log('recording → ' + out); } catch (e) { console.log('no recording: ' + e.message); } fs.rmSync(fdir, { recursive: true, force: true }); }
await finish();
