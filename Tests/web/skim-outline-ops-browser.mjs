// The Outline's op table in the Skim Viewer (OL_OPS, window.luminaCanvas.outline: do / can / preview / ops / run / state /
// program), on the Reel's contract (skim-canvas-browser.mjs): the web preview build in headless Chromium over clips made
// here with ffmpeg, with skim-outline-layers-browser's stand-ins for the app's lumina.video.* (a person, a plant that
// touches them, a thing far away and a second person), lumina-ask.js handed in as a Debug host does, and a stand-in
// for the video planner (window.LuminaVideoAsk.plan). Bounded (LUMINA_WEB_LIMIT, 240 s).
//   1. The hook is there; can says why not in a few words (outside Edit, a wrong argument, Outline off, nothing picked).
//   2. outline: with Outline off it turns it on, as S does; person n:2 is the pick a click on that layer's button
//      makes; where and the biggest resolve from the boxes; match alone asks which; none lets go. One ⌘Z each.
//   3. run: two steps (outline, front) are one ⌘Z; it stops at the first step that can't and says which.
//   4. front is one ⌘Z, by the op and by the button; follow asks the Mac once; inside moves where the look applies.
//   5. erase goes through the card the Remove button opens, and the Mac gets the same shapes to keep in front.
//   6. program: a mask statement is outline → follow → inside → its look there, one ⌘Z; matte saves once.
//   7. The ask line in Edit: a line the planner reads as outline steps runs them (one ⌘Z, the footer says what);
//      one it can't do says why on the line; any other line goes the way it went.
//   7b. A line typed with Outline off waits for the layers, then runs as typed (one ⌘Z); esc ends it.
//   7c. A thing named by a word ("the plant") is the layer the Mac names; a word no layer is says so.
//   8. program([outline person, erase]) asks the Mac to remove once.
//   node Tests/web/skim-outline-ops-browser.mjs        # needs ffmpeg and Playwright's Chromium; LUMINA_SHOTS=<dir> keeps screenshots
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-outline-ops-browser', 240);
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-outline-ops-')), page = path.join(T, 'preview.html'), dir = path.join(T, 'shoot');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
fs.mkdirSync(dir, {recursive:true});
for (let i = 1; i <= 3; i++) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=2', '-vf', 'hue=h=' + i * 11,
  '-c:v', 'libvpx-vp9', '-b:v', '300k', path.join(dir, 'C000' + i + '.MP4')]);
const ASK = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-cull/lumina-ask.js'), 'utf8');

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
await ctx.addInitScript('window.luminaAsk = true;\n' + ASK);
await ctx.addInitScript(([shapes, layers]) => {
  window.__prompts = []; window.__track = []; window.__remove = []; window.__matte = []; window.__chose = 0; window.__place = {ask:true, finalCut:false};
  const later = (v, ms) => new Promise(r => setTimeout(() => r(v), ms || 5));
  const frames = Array.from({length:48}, (_, k) => ({t:k / 24, box:layers[0].box, held:true, sure:'sure', outline:layers[0].outline}));
  const polls = {};
  window.lumina = {video:{
    masks:frame => later(/^\/9j\//.test(frame) ? shapes : null, 20),
    promptReady:() => Promise.resolve('ready'),
    prompt:(key, frame, points) => { window.__prompts.push({key, n:points.length}); return later(null, 30); },
    layers:(key, frame, from) => later(from === 0 ? {state:'run', n:1, layers:layers.slice(0, 1)} : {state:'done', n:layers.length, layers:layers.slice(from), ms:900}, 20),
    follow:() => later(null), followEnd:() => later(true),
    track:(id, path, start, t) => { window.__track.push({id, path, start, t}); polls[id] = 0; return later(true); },
    trackPoll:(id, from) => { const n = Math.min(48, (polls[id] = (polls[id] || 0) + 1) * 24), pg = frames.slice(from, Math.min(n, from + 24));
      return later({state:n >= 48 && from + pg.length >= 48 ? 'done' : 'run', done:n / 48, n, from, frames:pg, strip:n >= 48 ? [{t0:0, t1:47 / 24, sure:'sure'}] : undefined}); },
    trackEnd:() => later(true),
    remove:m => { window.__remove.push(m); return later({ok:true, path:'/Users/me/Export/patch.mov', name:'patch.mov', filled:0.1}); },
    matte:m => { window.__matte.push(m); return later({ok:true, path:'/Users/me/Export/matte.mov', name:'matte.mov', folder:'/Users/me/Export'}); },
    exportSave:() => later({ok:false, why:'not in this check'}), exportAsk:() => later(window.__place), exportPlace:() => later(window.__place),
    exportChoose:() => { window.__chose++; window.__place = {ask:false, path:'/Users/me/Export', name:'Export', finalCut:false}; return later(window.__place, 40); },
  }};
}, [SHAPES, LAYERS]);
const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e) + ' @ ' + String(e.stack || '').split('\n').slice(0, 3).join(' / ')));
await p.goto('file://' + page); await p.waitForTimeout(800);
// the planner's stand-in: what a line is read as (the real one is the planner's own to change)
await p.evaluate(() => { window.__plans = []; window.LuminaVideoAsk = {plan:t => { t = String(t).trim().toLowerCase(); window.__plans.push(t);
  if (t === 'pick the left person') return {v:1, do:[{op:'outline', on:'@this', what:'person', where:'left'}]};
  const m = /^outline the (plant|umbrella)$/.exec(t); if (m) return {v:1, do:[{op:'outline', on:'@this', what:'thing', match:m[1]}]};
  if (t === 'cut short') return {v:1, do:[{op:'mark', on:{dur:'short'}, v:'cut'}]};
  return null; }}; });
await p.setInputFiles('input[type=file]', dir);
for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
await p.waitForTimeout(800);
const O = (m, ...a) => p.evaluate(([m, a]) => window.luminaCanvas.outline[m](...a), [m, a]);
const S = () => O('state'), can = o => O('can', o), go = async (o, ms = 200) => { const r = await O('do', o); await p.waitForTimeout(ms); return r; };
const until = async test => { for (let k = 0; k < 60; k++) { if (await test()) return true; await p.waitForTimeout(125); } return false; };
const key = async (k, ms = 250) => { await p.keyboard.press(k); await p.waitForTimeout(ms); };
const chips = sel => p.evaluate(sel => [...document.querySelectorAll(sel)].map(b => (b.getAttribute('data-ly') || b.getAttribute('data-keep')) + ':' + b.getAttribute('aria-pressed')).join(' '), sel);
const count = name => p.evaluate(name => window[name].length, name);
const say = () => p.evaluate(() => (document.querySelector('[data-lumina="viewer-selections"]')?.innerText || '').split('\n')[0]);
const picks = s => s.layers.map(l => l.id + ':' + l.picked + ':' + l.front).join(' ');
const ready = async () => { await until(async () => { const s = await S(); return s.on && !s.finding && s.layers.length === 4; }); await p.waitForTimeout(150); };
const shot = async n => { if (process.env.LUMINA_SHOTS) await p.screenshot({path:path.join(process.env.LUMINA_SHOTS, 'skim-outline-ops-' + n + '.png')}); };

// 1. the hook, and why not
{ const h = await p.evaluate(() => { const o = window.luminaCanvas && window.luminaCanvas.outline; return o ? ['do', 'can', 'preview', 'ops', 'run', 'state', 'program'].filter(k => typeof o[k] === 'function').join(' ') : null; });
  ok(h === 'do can preview ops run state program', 'window.luminaCanvas.outline: do / can / preview / ops / run / state / program (' + h + ')');
  const ops = await O('ops');
  ok(ops.map(x => x.name).join(' ') === 'outline follow erase front matte inside' && ops.every(x => typeof x.change === 'boolean' && /^(view|page|mac)$/.test(x.cost) && Array.isArray(x.need)), 'ops(): ' + ops.map(x => x.name + ':' + x.cost + (x.change ? ':change' : '')).join(' '));
  ok(Object.keys(ops[0].args).join(' ') === 'what n where match' && Object.keys(ops[3].args).join(' ') === 'what n where match v' && ops[0].need.join() === 'what' && ops[2].cost === 'mac' && ops[2].change === true && ops[4].cost === 'mac', 'outline {what, n, where, match}, front {…, v}, erase and matte on the Mac');
  ok(typeof (await p.evaluate(() => window.luminaCanvas.state().step)) === 'string', 'the Reel\'s own state() is still there');
  const s = await S(); ok(s.viewer === false && s.on === false && s.layers.length === 0, 'in the grid: state() says not in Edit (' + JSON.stringify({viewer:s.viewer, on:s.on}) + ')');
  const w = await can({op:'outline', what:'person'}); ok(w === 'in Edit only, with a clip open', 'in the grid, can says why not: ' + JSON.stringify(w));
  const r = await O('do', {op:'outline', what:'person'}); ok(r.ok === false && r.why === w, 'and do declines the same way');
  ok(await can({op:'nope'}) === 'not an outline step' && await can({op:'outline'}) === 'outline needs what' && await can({op:'outline', what:'person', foo:1}) === 'outline takes no foo', 'an unknown step, a missing and an unknown argument are said');
  ok(/^outline: what is not person, thing, subject, sky/.test(await can({op:'outline', what:'tree'})) && /^outline: n is not/.test(await can({op:'outline', what:'person', n:0})), 'a wrong value is said: ' + JSON.stringify(await can({op:'outline', what:'tree'}))); }
for (let k = 0; k < 4 && !(await p.$('[data-lumina="viewer-top"]')); k++) { await p.keyboard.press(await p.$('[data-lumina="fused"]') ? 'e' : 'Enter'); await p.waitForTimeout(600); }
await p.waitForTimeout(1200);
{ const s = await S(); ok(s.viewer === true && s.on === false, 'in Edit, Outline off: state() ' + JSON.stringify({viewer:s.viewer, on:s.on}));
  ok(await can({op:'follow'}) === 'Outline is off' && await can({op:'outline', what:'none'}) === 'Outline is off', 'Outline off: the other steps say so'); }

// 2. outline
{ const r = await O('do', {op:'outline', what:'person'});
  ok(r.ok === false && /still finding layers/.test(r.why) && (await S()).on === true, 'outline with Outline off turns it on, as S does, and says the layers are still being found: ' + JSON.stringify(r.why)); }
await ready();
{ const s = await S();
  ok(s.layers.map(l => l.name + '/' + l.kind + '/' + l.n).join(' ') === 'Person 1/person/1 Object 2/thing/1 Object 3/thing/2 Person 4/person/2', 'state(): the layers with names, kinds and n within a kind: ' + s.layers.map(l => l.name + '/' + l.kind + '/' + l.n).join(' '));
  ok(s.layers.every(l => l.picked === false && l.front === null && l.box.length === 4 && l.area > 0) && s.picked === null && s.follow === 'none' && s.inside === false && /\|/.test(s.frame), 'nothing picked, nothing in front, no follow, the frame named: ' + s.frame);
  ok(s.quick.join(' ') === 'subject background', 'the one-tap shapes this frame has: ' + s.quick.join(' '));
  const W = {}; for (const o of [{op:'follow'}, {op:'erase'}, {op:'matte'}, {op:'front', what:'thing'}, {op:'outline', what:'none'}]) W[o.op + (o.what === 'none' ? ':none' : '')] = await can(o);
  ok(Object.values(W).every(w => w === 'nothing is picked'), 'with nothing picked, can says so: ' + JSON.stringify(W));
  ok(await can({op:'outline', what:'sky'}) === 'no sky in this frame' && await can({op:'outline', what:'person', n:3}) === 'no layer like that in this frame' && await can({op:'inside'}) === 'nothing is followed yet', 'no sky, no third person, nothing followed: said');
  const pv = await O('preview', {op:'outline', what:'person', n:2});
  ok(pv.ok && pv.say === 'outline · person 2' && pv.change === true && pv.cost === 'page', 'preview: ' + JSON.stringify(pv)); }
await p.click('[data-ly="layer-4"]'); await p.waitForTimeout(250);
const byClick = {chips:await chips('[data-ly]'), pick:await p.evaluate(() => document.querySelector('[data-ol="pick"]')?.getAttribute('aria-pressed')), st:await S()};
ok(byClick.st.picked === 'Person 4' && /layer-4:true/.test(byClick.chips), 'a click on the second person\'s button picks them: ' + byClick.chips);
await key('Meta+z'); ok((await S()).picked === null, '⌘Z lets the click\'s pick go');
{ const p0 = await count('__prompts'), r = await go({op:'outline', what:'person', n:2}), s = await S();
  ok(r.ok && r.crumb === 'outline · person 2' && await chips('[data-ly]') === byClick.chips && picks(s) === picks(byClick.st) && s.picked === byClick.st.picked && await p.evaluate(() => document.querySelector('[data-ol="pick"]')?.getAttribute('aria-pressed')) === byClick.pick, 'outline person n:2 is the same pick as the click: ' + picks(s));
  ok(await count('__prompts') === p0, 'the op asked the outliner nothing: the layer is the pick as found');
  await go({op:'outline', what:'person', n:2}); ok((await S()).picked === 'Person 4', 'asked again, it stays picked (a second click would let it go)');
  await key('Meta+z'); ok((await S()).picked === null, 'one ⌘Z undoes the op'); }
{ const pick = async o => { const r = await go(o); return r.ok ? (await S()).picked : r.why; };
  ok(await pick({op:'outline', what:'person', where:'left'}) === 'Person 4', 'person, left: the one whose box is furthest left');
  ok(await pick({op:'outline', what:'person', where:'biggest'}) === 'Person 1' && await pick({op:'outline', what:'person'}) === 'Person 1', 'person, biggest, and with neither n nor where (two people): the biggest');
  ok(await pick({op:'outline', what:'thing'}) === 'Object 2' && await pick({op:'outline', what:'thing', where:'smallest'}) === 'Object 3', 'thing: the biggest; smallest: the other');
  ok(await pick({op:'outline', what:'thing', where:'right'}) === 'Object 3' && await pick({op:'outline', what:'thing', where:'bottom'}) === 'Object 2' && await pick({op:'outline', what:'thing', where:'top'}) === 'Object 3' && await pick({op:'outline', what:'person', where:'middle'}) === 'Person 1', 'right, bottom, top, middle from the boxes');
  const w = await can({op:'outline', what:'thing', match:'plant'});
  ok(w === 'can’t tell which layer is the plant yet: say which (left, biggest, 2nd)', 'match alone declines: ' + JSON.stringify(w));
  ok(await pick({op:'outline', what:'thing', match:'plant', where:'left'}) === 'Object 2' && await pick({op:'outline', what:'thing', match:'plant', n:2}) === 'Object 3', 'with where or n, match is passed over');
  ok(await pick({op:'outline', what:'subject'}) === 'Subject' && (await S()).layers.every(l => !l.picked), 'subject: the one-tap shape, as its button');
  ok(await pick({op:'outline', what:'subject'}) === 'Subject', 'asked again, it stays');
  const r = await go({op:'outline', what:'none'}); ok(r.ok && r.crumb === 'let go' && (await S()).picked === null, 'outline none lets go');
  await key('Meta+z'); ok((await S()).picked === 'Subject', '⌘Z brings it back');
  await go({op:'outline', what:'none'}); }

// 3. run: one ⌘Z for the program
{ const r = await O('run', [{op:'outline', what:'person', n:1}, {op:'front', what:'person'}], 'the person, the other kept'); await p.waitForTimeout(300);
  let s = await S();
  ok(r.ok && r.said.join(' | ') === 'outline · person 1 | keep in front · person' && r.crumb === 'the person, the other kept', 'run: two steps, said in order: ' + JSON.stringify(r));
  ok(picks(s) === 'layer-1:true:null layer-2:false:true layer-3:false:null layer-4:false:true' && await chips('[data-keep]') === 'layer-2:true layer-4:true', 'the person is picked and the other person stays in front too: ' + picks(s));
  await key('Meta+z'); s = await S();
  ok(s.picked === null && s.layers.every(l => l.front === null), 'one ⌘Z undoes both: nothing picked');
  await key('Meta+Shift+z'); s = await S();
  ok(picks(s) === 'layer-1:true:null layer-2:false:true layer-3:false:null layer-4:false:true', '⇧⌘Z does both again: ' + picks(s));
  await key('Meta+z'); await go({op:'outline', what:'person', n:1}); s = await S();
  ok(picks(s) === 'layer-1:true:null layer-2:false:true layer-3:false:null layer-4:false:false', 'picked again by itself, the other person is not kept: the undone switch is gone (' + picks(s) + ')');
  await key('Meta+z');
  const q = await O('run', [{op:'outline', what:'thing', where:'right'}, {op:'front', what:'thing'}, {op:'outline', what:'none'}]); await p.waitForTimeout(300); s = await S();
  ok(q.ok === false && q.at === 1 && q.why === 'nothing touches the pick' && q.said.length === 1 && s.picked === 'Object 3', 'a run stops at the first step that can\'t, and says which and why: ' + JSON.stringify({at:q.at, why:q.why}) + ', the first step stays');
  await key('Meta+z'); ok((await S()).picked === null, 'and what it did is one ⌘Z'); }

// 4. front, follow, inside
await go({op:'outline', what:'person', n:1});
{ const t0 = await count('__track');
  const f = await go({op:'follow'}, 50); await until(async () => (await S()).follow === 'done'); await p.waitForTimeout(700);
  ok(f.ok && f.crumb === 'follow' && (await count('__track')) === t0 + 1 && /^Followed/.test(await say()), 'follow asks the Mac once (the pick\'s own follow does not start a second): ' + JSON.stringify(await say()));
  const g = await go({op:'follow'}); ok(g.ok && g.said[0] === 'followed already' && (await count('__track')) === t0 + 1, 'follow again: followed already, nothing asked');
  ok(await can({op:'follow', v:false}) === 'nothing is being followed', 'follow v:false with nothing running says so');
  let r = await go({op:'front', what:'person'}); ok(r.ok && r.crumb === 'keep in front · person' && await chips('[data-keep]') === 'layer-2:true layer-4:true', 'front person: kept in front (' + await chips('[data-keep]') + ')');
  await key('Meta+z'); let s = await S();
  ok(await chips('[data-keep]') === 'layer-2:true layer-4:false' && s.picked === 'Person 1' && s.follow === 'done' && (await count('__track')) === t0 + 1, '⌘Z undoes front alone: the pick and its follow stay (' + await chips('[data-keep]') + ', ' + s.follow + ')');
  r = await go({op:'front', what:'thing', v:false}); ok(r.ok && r.crumb === 'not in front · thing' && await chips('[data-keep]') === 'layer-2:false layer-4:false', 'front thing v:false: the plant may be replaced');
  r = await go({op:'front', what:'thing', v:false}); await key('Meta+z');
  ok(await chips('[data-keep]') === 'layer-2:true layer-4:false', 'the same again changes nothing, so one ⌘Z still brings the plant back');
  ok(await can({op:'front', what:'thing', n:2}) === 'no layer like that touches the pick' && /^can’t tell which layer is the plant yet/.test(await can({op:'front', what:'thing', match:'plant'})), 'front: a layer that does not touch the pick, and match alone, are said');
  await p.click('[data-keep="layer-4"]'); await p.waitForTimeout(150); const on = await chips('[data-keep]'); await key('Meta+z');
  ok(on === 'layer-2:true layer-4:true' && await chips('[data-keep]') === 'layer-2:true layer-4:false', 'the button itself is one ⌘Z now');
  r = await go({op:'inside'}); ok(r.ok && r.crumb === 'inside the shape' && (await S()).inside === true, 'inside: the look applies inside the followed shape');
  r = await go({op:'inside', v:false}); ok(r.ok && (await S()).inside === false, 'inside v:false: the whole shot again'); }

// 5. erase: the card, then the Mac, as the Remove button
const card = () => p.evaluate(() => { const c = document.querySelector('[data-lumina="viewer-need"]'); return c ? {title:c.querySelector('[data-lumina="need-title"]').innerText, rows:[...c.querySelectorAll('[data-need]')].map(e => e.getAttribute('data-need') + ':' + e.getAttribute('data-ok') + ':' + e.innerText.replace(/\s+/g, ' ').trim())} : null; });
let K1 = null;
{ const r = await go({op:'erase'}, 50); await until(async () => !!(await p.$('[data-lumina="need-act"]')));
  const c = await card();
  ok(r.ok && r.crumb === 'remove' && !!c && c.title === 'Remove Person from the clip' && c.rows.length === 3 && /^follow:true/.test(c.rows[0]) && /^keep:true:✓ 1 layer stays in front/.test(c.rows[1]) && /^saveto:false/.test(c.rows[2]), 'erase opens the card the Remove button opens: ' + JSON.stringify(c));
  ok(await count('__remove') === 0 && await can({op:'erase'}) === 'still busy with the last one', 'nothing removed while a folder is missing; a second erase waits');
  await shot('card');
  await p.click('[data-lumina="need-act"]'); await until(async () => /^Removed ·/.test(await say()));
  const M = await p.evaluate(() => window.__remove); K1 = M[0] && M[0].keep;
  ok(M.length === 1 && !!M[0].track && /C0001\.MP4$/.test(M[0].path) && Array.isArray(K1) && K1.length === 1 && Math.abs(K1[0][0][0][0] - 0.36) < 1e-9 && K1[0][0].length === 4, 'the removal went on by itself with the plant kept in front: ' + JSON.stringify(M.map(m => ({track:!!m.track, keep:(m.keep || []).length}))));
  ok(await can({op:'erase'}) === 'removed already', 'erase again: removed already');
  const u = await S(); await key('Meta+z'); await p.waitForTimeout(200);
  ok(/Removed · patch\.mov/.test(await say()) && await count('__remove') === 1 && u.picked === 'Person 1', 'erase is no undo step: ⌘Z leaves the removal (' + JSON.stringify(await say()) + ')'); }

// 6. the next clip: a mask statement, matte, and the Remove button for the same shapes
const clip1 = (await S()).frame.split('|')[0];
await key('ArrowRight', 900); await ready();
{ const s = await S(); ok(s.on && s.picked === null && s.follow === 'none' && s.frame.split('|')[0] !== clip1, 'the next clip: Outline still on, nothing picked'); }
{ const look = () => p.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.indexOf('lumina-skim:looks:') === 0) { const m = JSON.parse(localStorage.getItem(k) || '{}'), id = Object.keys(m).find(x => x.indexOf('@in:') === 0); return id ? m[id] : null; } } return null; });
  let r = await O('program', [{op:'mask', on:'@this', follow:'sky', toward:'warm'}]); ok(r.ok === false && r.why === 'no sky in this frame', 'mask the sky, with no sky: ' + JSON.stringify(r.why));
  r = await O('program', [{op:'mask', on:'@this', follow:'car', key:'ev', by:1}]); ok(r.ok === false && /^can’t tell which layer is the car yet/.test(r.why), 'mask a thing by name: asks which (' + JSON.stringify(r.why) + ')');
  r = await O('program', [{op:'trim', to:'beats'}]); ok(r.ok === false && r.why === 'trim is not an outline step', 'a statement that is not the Outline\'s is refused whole: ' + JSON.stringify(r.why));
  const t0 = await count('__track');
  r = await O('program', [{op:'mask', on:'@this', follow:'the person', key:'ev', by:0.3}], 'brighten the person');
  ok(r.ok && r.said.slice(0, 2).join(' | ') === 'outline · person | follow' && (r.wait === 'follow' || r.said.length === 4), 'mask the person +0.3: outline, follow, then the rest once followed: ' + JSON.stringify(r));
  await until(async () => (await S()).inside === true); await p.waitForTimeout(700);
  let s = await S(); const L = await look();
  ok(s.picked === 'Person 1' && s.follow === 'done' && s.inside === true && (await count('__track')) === t0 + 1, 'followed once, and the look now applies inside the shape');
  ok(!!L && L.ev === 0.3, 'Exposure +0.3 inside the shape: ' + JSON.stringify(L));
  await key('Meta+z', 400); s = await S();
  ok(s.picked === null && (await look()) === null, 'one ⌘Z undoes the look and the outline together: ' + JSON.stringify({picked:s.picked, look:await look()}));
  await go({op:'inside', v:false});
  r = await O('program', [{op:'mask', on:'@this', follow:'the person', toward:'warm', n:3}]); await until(async () => (await S()).follow === 'done'); await p.waitForTimeout(700);
  s = await S();
  ok(r.ok && r.wait === 'follow' && s.picked === 'Person 1' && s.inside === true && (await look()) === null, 'a look named by a word: outlined, followed, inside; the look itself is left for now');
  r = await O('program', [{op:'mask', on:'@this', follow:'the person', toward:'warm'}]);
  ok(r.ok && r.todo === 'look' && r.said.join(' | ') === 'outline · person | followed already | inside the shape', 'asked again with the follow done: nothing waits, and it says the look is still to do: ' + JSON.stringify({said:r.said, todo:r.todo}));
  await go({op:'inside', v:false});
  // matte, then the button's removal for the shapes it keeps
  r = await go({op:'matte'}, 50); await until(async () => /^Matte saved/.test(await say()));
  ok(r.ok && r.crumb === 'save matte' && await count('__matte') === 1 && /^Matte saved · matte\.mov/.test(await say()), 'matte saves once: ' + JSON.stringify(await say()));
  await p.click('[data-lumina="follow-remove"]'); await until(async () => /^Removed ·/.test(await say()));
  const M = await p.evaluate(() => window.__remove);
  ok(M.length === 2 && JSON.stringify(M[1].keep) === JSON.stringify(K1) && !!M[1].track, 'the Remove button sends the Mac the same shapes to keep as erase did'); }

// 7. the ask line in Edit
await key('ArrowRight', 900); await ready();
const footer = () => p.evaluate(() => document.body.innerText);
const ask = async q => { await p.keyboard.press('/'); await p.waitForTimeout(250); await p.keyboard.type(q, {delay:8}); await p.waitForTimeout(250); await p.keyboard.press('Enter'); await p.waitForTimeout(350); };
const shut = async () => { for (let k = 0; k < 3 && await p.$('[data-lumina="ask"]'); k++) { await p.keyboard.press('Escape'); await p.waitForTimeout(200); } };
{ ok(!!(await p.$('[data-lumina="ask-rest"]')), 'the ask line is there in Edit (a Debug host)');
  await ask('pick the left person');
  let s = await S();
  ok(s.picked === 'Person 4' && !(await p.$('[data-lumina="ask"]')), '"pick the left person" ⏎: the planner\'s outline step ran and the line closed (' + s.picked + ')');
  ok(/^Outline · person on the left/.test(await say()), 'the Outline\'s line says what it did: ' + JSON.stringify(await say()));
  await shot('ask');
  await key('Meta+z', 400); s = await S();
  ok(s.picked === null, 'one ⌘Z undoes the ask');
  await ask('outline the plant');
  const why = await p.evaluate(() => document.querySelector('[data-lumina="ask-why"]')?.innerText || '');
  ok(why === 'can’t tell which layer is the plant yet: say which (left, biggest, 2nd)' && (await S()).picked === null, 'a line it can\'t do says why on the line: ' + JSON.stringify(why));
  await shut();
  const before = await S(); await ask('cut short');
  const P = await p.evaluate(() => window.__plans);
  ok(P.includes('cut short') && JSON.stringify(await S()) === JSON.stringify(before), 'a line that is not outline steps goes the way it went: the Outline is as it was (' + P.join(', ') + ')');
  await shut(); await p.keyboard.press('Meta+z'); await p.waitForTimeout(300); }

// 7b. a line typed before the frame's layers are in (Outline off) waits for them, then runs as typed
{ await key('s', 300); ok((await S()).on === false, 'Outline off again (S)');
  await ask('pick the left person');
  const why = await p.evaluate(() => document.querySelector('[data-lumina="ask-why"]')?.innerText || '');
  ok(!(await p.$('[data-lumina="ask"]')) && !why, 'with Outline off the line closes with no refusal: it waits for the layers');
  ok(await until(async () => (await S()).picked === 'Person 4') && (await S()).on === true, 'Outline came on and, the layers in, the line ran as typed: ' + (await S()).picked);
  ok(/^Outline · person on the left/.test(await say()), 'the Outline\'s line says what it did: ' + JSON.stringify(await say()));
  await p.waitForTimeout(300); await key('Meta+z', 400);
  { const s = await S(); ok(s.picked === null && s.on === true, 'one ⌘Z undoes it; Outline stays on'); }
  await key('s', 300); await ask('pick the left person'); await key('Escape', 200); await p.waitForTimeout(1200);
  { const s = await S(); ok(s.picked === null, 'esc right after: nothing stays picked'); if (!s.on) await key('s', 300); }
  await ready(); }

// 7c. a thing named by a word: the Mac says which layer it is (lumina.video.layerNames), the line waits for the answer
{ await p.evaluate(() => { window.__names = []; window.lumina.video.layerNames = (key, frame, words) => { window.__names.push({key, frame:String(frame).slice(0, 4), words});
    return new Promise(r => setTimeout(() => r({state:'done', words:Object.fromEntries(words.map(w => [w, w === 'plant' ? {ids:['layer-3', 'layer-2'], p:0.31} : {ids:[], p:0}]))}), 120)); }; });
  await ask('outline the plant');
  ok(await until(async () => (await S()).picked === 'Object 3') && !(await p.$('[data-lumina="ask"]')), '"outline the plant": the layer the Mac names is picked (' + (await S()).picked + ')');
  ok(/^Outline · plant/.test(await say()), 'and said by its word: ' + JSON.stringify(await say()));
  let N = await p.evaluate(() => window.__names);
  ok(N.length === 1 && N[0].words.join() === 'plant' && N[0].frame === '/9j/', 'the Mac was asked once, with the frame and the word: ' + JSON.stringify(N));
  await p.waitForTimeout(300); await key('Meta+z', 400); ok((await S()).picked === null, 'one ⌘Z undoes it');
  await ask('outline the plant'); await until(async () => (await S()).picked === 'Object 3'); N = await p.evaluate(() => window.__names);
  ok((await S()).picked === 'Object 3' && N.length === 1, 'asked again on the same frame: picked, and the Mac is not asked twice');
  await p.waitForTimeout(300); await key('Meta+z', 400);
  await ask('outline the umbrella');
  ok(await until(async () => /^No umbrella in this frame/.test(await say())) && (await S()).picked === null, 'a word no layer is: the Outline\'s line says so, nothing is picked: ' + JSON.stringify(await say()));
  await p.evaluate(() => { delete window.lumina.video.layerNames; }); await p.waitForTimeout(3300); }

// 7d. front said after erase runs before it: what is kept is settled before the Mac is asked
{ const o = await p.evaluate(() => { const C = window.luminaCanvas.outline; return C.order ? C.order([{op:'outline', what:'person'}, {op:'erase'}, {op:'front', what:'thing', v:false}, {op:'matte'}]).map(x => x.op).join(' ') : null; });
  ok(o === 'outline front erase matte', 'outline, erase, front runs as outline, front, erase: ' + o); }

// 8. a program that removes: the Mac is asked once
{ let s = await S(); if (s.picked !== null) await go({op:'outline', what:'none'});
  const n0 = await count('__remove');
  const r = await O('program', [{op:'outline', what:'person'}, {op:'erase'}]);
  await until(async () => /^Removed ·/.test(await say())); await p.waitForTimeout(900);
  const M = await p.evaluate(() => window.__remove);
  ok(r.ok && r.said.join(' | ') === 'outline · person | remove' && M.length === n0 + 1 && /C0003\.MP4$/.test(M[n0].path) && JSON.stringify(M[n0].keep) === JSON.stringify(K1), 'program([outline person, erase]): followed by itself, the Mac asked to remove once, the plant kept (' + (M.length - n0) + ')'); }
ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
await b.close();
fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? 'skim-outline-ops-browser: ' + fails + ' FAILED' : 'skim-outline-ops-browser: all passed');
process.exit(fails ? 1 : 0);
