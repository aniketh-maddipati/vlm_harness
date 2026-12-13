// Layers in the Skim Viewer's Outline (docs/masking/OUTLINING.md, "Layers"): the web preview build in headless
// Chromium over clips made here with ffmpeg, with stand-ins for the app's lumina.video.masks, .promptReady, .prompt,
// .layers, .track / .trackPoll / .trackEnd, .remove, .matte and Export's .exportPlace / .exportChoose (the bridge's
// skimLayers, skimRemove, skimExportChoose, …). The layers stand-in answers a person first, then a plant that touches
// them, a thing far away and a second person. Bounded (LUMINA_WEB_LIMIT, 180 s).
//   1. S: the frame's layers are asked for once with the frame, then read as they come; each is a small picture in
//      the rail, people named.
//   2. Pointing at a layer and clicking picks it without asking the outliner; a layer's picture picks it too.
//   3. With a person picked, the plant that touches them "stays in front"; the other person is offered, not kept.
//   4. Remove with no Save to folder: a card on the picture says what is needed; esc closes it and nothing is removed.
//      Asked again, "Choose a folder…" opens the folder panel there, and the removal then goes on by itself, with the
//      kept layers; the line says how much was filled from around it.
//   node Tests/web/skim-outline-layers-browser.mjs        # needs ffmpeg and Playwright's Chromium; LUMINA_SHOTS=<dir> keeps a screenshot of the card
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-outline-layers-browser', 180);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-outline-layers-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
for (let i = 1; i <= 2; i++) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=2', '-vf', 'hue=h=' + i * 11,
  '-c:v', 'libvpx-vp9', '-b:v', '300k', path.join(dir, 'C000' + i + '.MP4')]);

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const disc = (cx, cy, r) => [Array.from({length:24}, (_, i) => [cx + r * Math.cos(i / 24 * 2 * Math.PI) * 9 / 16, cy + r * Math.sin(i / 24 * 2 * Math.PI)])];
const sq = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]]];
const SHAPES = [{id:'subject', kind:'subject', score:0.9, area:0.1, box:[0.4, 0.3, 0.2, 0.4], outline:disc(0.5, 0.5, 0.2)},
  {id:'background', kind:'background', score:1, area:0.9, box:[0, 0, 1, 1], outline:[[[0, 0], [1, 0], [1, 1], [0, 1]], disc(0.5, 0.5, 0.2)[0].slice().reverse()]}];
const R = 0.15, RX = R * 9 / 16;
const LAYERS = [
  {id:'layer-1', kind:'person', score:1, area:Math.PI * R * RX, box:[0.3 - RX, 0.5 - R, 2 * RX, 2 * R], outline:disc(0.3, 0.5, R)},
  {id:'layer-2', kind:'object', score:1, area:0.03, box:[0.36, 0.45, 0.1, 0.3], outline:sq(0.36, 0.45, 0.46, 0.75)},   // the plant: overlaps the person's right edge
  {id:'layer-3', kind:'object', score:1, area:0.01, box:[0.7, 0.2, 0.1, 0.1], outline:sq(0.7, 0.2, 0.8, 0.3)},       // far from them
  {id:'layer-4', kind:'person', score:1, area:Math.PI * 0.1 * 0.05625, box:[0.17 - 0.05625, 0.4, 0.1125, 0.2], outline:disc(0.17, 0.5, 0.1)}];   // someone beside them

const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined}), ctx = await b.newContext({viewport:{width:1440, height:900}}), errs = [];
await ctx.addInitScript(([shapes, layers]) => {
  window.__prompts = []; window.__layers = []; window.__track = []; window.__remove = []; window.__chose = 0; window.__place = {ask:true, finalCut:false};
  const later = (v, ms) => new Promise(r => setTimeout(() => r(v), ms || 5));
  const frames = Array.from({length:48}, (_, k) => ({t:k / 24, box:layers[0].box, held:true, sure:'sure', outline:layers[0].outline}));
  let polls = 0;
  window.lumina = {video:{
    masks:frame => later(/^\/9j\//.test(frame) ? shapes : null, 20),
    promptReady:() => { window.__ready = (window.__ready || 0) + 1; return Promise.resolve('ready'); },
    prompt:(key, frame, points) => { window.__prompts.push({key, n:points.length}); const c = points[0], r = 0.05;
      return later({id:'pick', kind:'object', score:1, area:Math.PI * r * r * 9 / 16, box:[c.x - r * 9 / 16, c.y - r, r * 9 / 8, 2 * r], outline:[Array.from({length:24}, (_, i) => [c.x + r * Math.cos(i / 24 * 2 * Math.PI) * 9 / 16, c.y + r * Math.sin(i / 24 * 2 * Math.PI)])]}, 30); },
    layers:(key, frame, from, at) => { window.__layers.push({key, jpeg:/^\/9j\//.test(frame) && frame.length > 2000, from, at:at ? [at.x, at.y] : null});
      return later(from === 0 ? {state:'run', n:1, layers:layers.slice(0, 1)} : {state:'done', n:layers.length, layers:layers.slice(from), ms:900}, 20); },
    follow:() => later(null), followEnd:() => later(true),
    track:(id, path, start, t) => { window.__track.push({id, path, start, t}); polls = 0; return later(true); },
    trackPoll:(id, from) => { polls++; const n = Math.min(48, polls * 24), pg = frames.slice(from, Math.min(n, from + 24));
      return later({state:n >= 48 && from + pg.length >= 48 ? 'done' : 'run', done:n / 48, n, from, frames:pg, strip:n >= 48 ? [{t0:0, t1:47 / 24, sure:'sure'}] : undefined}); },
    trackEnd:() => later(true),
    remove:m => { window.__remove.push(m); return later({ok:true, path:'/Users/me/Export/C0001 patch.mov', name:'C0001 patch.mov', filled:0.37}); },
    matte:m => later({ok:true, path:'/Users/me/Export/C0001 matte.mov', name:'C0001 matte.mov', folder:'/Users/me/Export'}),
    exportSave:() => later({ok:false, why:'not in this check'}), exportAsk:() => later(window.__place), exportPlace:() => later(window.__place),
    exportChoose:() => { window.__chose++; window.__place = {ask:false, path:'/Users/me/Export', name:'Export', finalCut:false}; return later(window.__place, 40); },
  }};
}, [SHAPES, LAYERS]);
const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e)));
await p.goto('file://' + page); await p.waitForTimeout(800);
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.waitForTimeout(800);
for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await p.waitForTimeout(600); }
await p.waitForTimeout(1200);
const say = () => p.evaluate(() => (document.querySelector('[data-lumina="viewer-selections"]')?.innerText || '').split('\n')[0]);
const until = async test => { for (let k = 0; k < 40; k++) { if (await test()) return true; await p.waitForTimeout(125); } return false; };
const chips = sel => p.evaluate(sel => [...document.querySelectorAll(sel)].map(b => (b.getAttribute('data-ly') || b.getAttribute('data-keep')) + ':' + b.getAttribute('aria-pressed')).join(' '), sel);
const count = name => p.evaluate(name => window[name].length, name);

// 1. the layers arrive by themselves
ok(await p.evaluate(() => window.__ready) === 1, 'the Viewer opening asks whether this Mac outlines (the Mac loads its model then), before O: ' + await p.evaluate(() => window.__ready));
await p.keyboard.press('s');
await until(async () => (await p.$$('[data-ly]')).length === 4);
ok(await chips('[data-ly]') === 'layer-1:false layer-2:false layer-3:false layer-4:false', 'four layers, each a button in the rail, none picked: ' + await chips('[data-ly]'));
{ const L = await p.evaluate(() => window.__layers);
  ok(L.length >= 2 && L[0].jpeg && L[0].from === 0 && L.slice(1).every(x => !x.jpeg && x.from >= 1) && L.every(x => x.key === L[0].key && x.key.length <= 64), 'asked once with the frame, then read as they come: ' + JSON.stringify(L));
  const pics = await p.evaluate(() => [...document.querySelectorAll('[data-ly]')].map(b => ({img:(b.querySelector('img')?.getAttribute('src') || '').slice(0, 22), text:b.innerText.trim()})));
  ok(pics.every(x => x.img === 'data:image/jpeg;base64') && pics.map(x => x.text).join('|') === 'Person|||Person', 'each a small picture cut from the frame, the people named: ' + JSON.stringify(pics.map(x => x.text)));
  ok(!(await p.$('[data-lumina="layers-say"]')), 'the search is over: no "finding" line');
  // motion: a layer's button comes in once (a pop) and rests; a later render does not play it again
  await p.waitForTimeout(400);
  const rest = () => p.evaluate(() => [...document.querySelectorAll('[data-ly]')].map(b => ({op:+getComputedStyle(b).opacity, tr:getComputedStyle(b).transform, run:b.getAnimations().filter(a => a.playState === 'running').length, name:getComputedStyle(b).animationName})));
  const m0 = await rest(); await p.mouse.move(40, 40); await p.mouse.move(60, 60); await p.waitForTimeout(60); const m1 = await rest();
  ok(m0.every(x => x.op === 1 && x.run === 0 && x.name === 'lmPop') && m1.every(x => x.op === 1 && x.run === 0), 'the layer buttons pop in once and rest: ' + JSON.stringify(m1[0])); }

// 2. pointing at a layer and clicking picks it; the outliner is not asked
const r = await (await p.$('[data-lumina="viewer-outlines"]')).boundingBox();
await p.waitForTimeout(400);
const asked = await count('__prompts');
await p.mouse.move(r.x + r.width * 0.75, r.y + r.height * 0.25); await p.waitForTimeout(350);
await p.mouse.click(r.x + r.width * 0.75, r.y + r.height * 0.25); await p.waitForTimeout(250);
ok(await count('__prompts') === asked, 'a layer under the pointer is the outline: the outliner was not asked (' + asked + ' → ' + await count('__prompts') + ')');
ok(/layer-3:true/.test(await chips('[data-ly]')) && /Outlined/.test(await p.evaluate(() => document.querySelector('[data-ol="pick"]')?.innerText || '')), 'the click picked that layer: ' + await chips('[data-ly]'));
ok(!(await p.$('[data-keep]')), 'nothing touches it: no "stays in front"');
await p.click('[data-ly="layer-1"]'); await p.waitForTimeout(250);
ok(/layer-1:true/.test(await chips('[data-ly]')) && /layer-3:false/.test(await chips('[data-ly]')), 'a layer\'s picture picks it instead: ' + await chips('[data-ly]'));
ok(await count('__prompts') === asked, 'still nothing asked of the outliner');

// 3. what stays in front
await until(async () => (await p.$$('[data-keep]')).length === 2);
ok(await chips('[data-keep]') === 'layer-2:true layer-4:false', 'the plant that touches the person stays in front; the person beside them is offered, not kept: ' + await chips('[data-keep]'));
await until(async () => /^Followed/.test(await say()));
ok(/^Followed/.test(await say()) && (await count('__track')) === 1, 'the pick is followed by itself: ' + JSON.stringify(await say()));
{ const t = (await p.evaluate(() => window.__track))[0]; ok(t.start.prompted === true && t.start.kind === 'person', 'followed as a person the outliner outlines: ' + JSON.stringify(t.start)); }

// 4. Remove with no Save to folder: the card
await p.click('[data-lumina="follow-remove"]');
await until(async () => !!(await p.$('[data-lumina="viewer-need"]')));
const card = () => p.evaluate(() => { const c = document.querySelector('[data-lumina="viewer-need"]'); return c ? {title:c.querySelector('[data-lumina="need-title"]').innerText, rows:[...c.querySelectorAll('[data-need]')].map(e => e.getAttribute('data-need') + ':' + e.getAttribute('data-ok') + ':' + e.innerText.replace(/\s+/g, ' ').trim())} : null; });
{ const c = await card();
  ok(!!c && c.title === 'Remove Person from the clip', 'a card on the picture says what the removal needs: ' + JSON.stringify(c));
  ok(!!c && c.rows.length === 3 && /^follow:true/.test(c.rows[0]) && /^keep:true:✓ 1 layer stays in front/.test(c.rows[1]) && /^saveto:false:• A folder to save into Choose a folder…/.test(c.rows[2]), 'followed, 1 kept, a folder missing: ' + JSON.stringify(c && c.rows));
  const box = await (await p.$('[data-lumina="viewer-need"]')).boundingBox();
  ok(box.x >= r.x && box.x + box.width <= r.x + r.width + 1 && box.y >= r.y && box.y + box.height <= r.y + r.height + 1, 'the card is on the picture');
  const top = await p.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y), c = document.querySelector('[data-lumina="viewer-need"]'), cs = getComputedStyle(c); return {inCard:!!e && c.contains(e), tag:e && (e.getAttribute('data-lumina') || e.tagName), op:cs.opacity, vis:cs.visibility, z:cs.zIndex}; }, [box.x + box.width / 2, box.y + 12]);
  await p.waitForTimeout(400);
  const anim = await p.evaluate(() => { const c = document.querySelector('[data-lumina="viewer-need"]'), cs = getComputedStyle(c); return {name:cs.animationName, run:c.getAnimations().filter(a => a.playState === 'running').length, op:+cs.opacity}; });
  ok(anim.name === 'lmNeed' && anim.run === 0 && anim.op === 1, 'the card rises in once and rests (it does not start again with each render): ' + JSON.stringify(anim));
  ok(top.inCard, 'and nothing covers it: ' + JSON.stringify(top) + ' ' + JSON.stringify(box)); }
ok(await count('__remove') === 0, 'nothing is removed while something is missing');
await p.keyboard.press('Escape'); await p.waitForTimeout(250);
ok(!(await p.$('[data-lumina="viewer-need"]')) && /layer-1:true/.test(await chips('[data-ly]')) && await count('__remove') === 0, 'esc closes the card and keeps the pick');
await p.click('[data-keep="layer-4"]'); await p.waitForTimeout(150);
ok(await chips('[data-keep]') === 'layer-2:true layer-4:true', 'a click keeps the other person too: ' + await chips('[data-keep]'));
await p.click('[data-lumina="follow-remove"]');
await until(async () => !!(await p.$('[data-lumina="need-act"]')));
ok(/2 layers stay in front/.test(((await card()) || {rows:[]}).rows.join(' ')), 'the card counts them: ' + JSON.stringify((await card() || {}).rows));
if (process.env.LUMINA_SHOTS) await p.screenshot({path:path.join(process.env.LUMINA_SHOTS, 'skim-outline-layers-card.png')});   // the card, the layers and what stays in front, for a look
{ const before = await p.evaluate(() => document.querySelector('[data-ol="pick"]')?.getAttribute('aria-pressed'));
  await p.click('[data-lumina="need-act"]');
  await until(async () => /^Removed ·/.test(await say()));
  ok(await p.evaluate(() => window.__chose) === 1, 'the folder panel was opened from the card, once');
  ok(!(await p.$('[data-lumina="viewer-need"]')), 'the card is gone');
  const M = await p.evaluate(() => window.__remove);
  ok(M.length === 1 && M[0].track && /C0001\.MP4$/.test(M[0].path) && Array.isArray(M[0].keep) && M[0].keep.length === 2, 'the removal went on by itself, with what stays in front: ' + JSON.stringify(M.map(m => ({track:!!m.track, keep:(m.keep || []).length}))));
  ok(M.length === 1 && Math.abs(M[0].keep[0][0][0][0] - 0.36) < 1e-9 && M[0].keep[0][0].length === 4, 'the plant goes as its outline in the frame');
  ok(/^Removed · C0001 patch\.mov · 37% never shows in the clip, filled from around it: worth a look/.test(await say()), 'the line says how much was filled: ' + JSON.stringify(await say()));
  ok(before === 'true' && !(await p.$('[data-lumina="follow-remove"]')), 'removed once'); }
ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
await b.close();
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? 'skim-outline-layers-browser: ' + fails + ' FAILED' : 'skim-outline-layers-browser: all passed');
process.exit(fails ? 1 : 0);
