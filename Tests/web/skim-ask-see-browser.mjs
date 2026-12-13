// Skim's ask line finds clips by what is in them, in a real browser: the web preview build in headless Chromium over six
// clips made here with ffmpeg, lumina-ask.js handed to the page as a Debug build's host does, and a stand-in for
// `lumina.video.see` (the bridge's skimSee: the Mac's image match on the frames the page sends; SkimSeeTests holds the
// Mac's half). Bounded (LUMINA_WEB_LIMIT, 240 s). Owner, 2026-12-08: he typed "kurthas" and got "nothing found".
//   1. Each clip's frames go to the Mac once its measures are ready: JPEGs the page already made, one clip a call, at
//      most 8 a clip, each with the clip's id and a time inside it; none while keys are being pressed.
//   2. Words the reader has no measure for ("the dog") show the clips found as a view; nothing is marked, and a mark
//      asked on such words marks nothing either.
//   3. Words nothing shows, with every clip looked through: "nothing found", and it says the clips were looked through.
//   4. A clip's name still finds it.
//   5. While the clips are still being looked through: it says so and how far it is, never "nothing found"; what is
//      found meanwhile is shown with how far the looking has got.
//   6. A host that answers "no" (a build without the models): the names, as before, and nothing more is sent.
//   7. A host without the op (the web preview): as before.
//   8. The words read more deeply: "x or y" is either; "x without y" takes y's clips away and says how many; the Mac's model
//      (where the host has one) gives misspelt words their spelling ("laek" → "lake"), said on the line; a found tile says
//      what matched it and when.
//
//   node Tests/web/skim-ask-see-browser.mjs [--shot out.png]        # needs ffmpeg and Playwright's Chromium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pw, ROOT, deadline } from './lib.mjs';

deadline('skim-ask-see-browser', 240);
const SHOT = process.argv.includes('--shot') ? process.argv[process.argv.indexOf('--shot') + 1] : null;
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'skim-see-')), page = path.join(T, 'preview.html');
execFileSync('python3', [path.join(ROOT, 'Scripts/build-skim-preview.py'), page], {stdio:'ignore'});
const dir = path.join(T, 'dump'); fs.mkdirSync(dir, {recursive:true});
[2, 2, 8, 8, 12, 12].forEach((s, i) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=24:duration=' + s, '-vf', 'hue=h=' + (i + 1) * 37, '-c:v', 'libvpx-vp9', '-b:v', '300k', path.join(dir, 'C000' + (i + 1) + '.webm')]));
const ASK = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-cull/lumina-ask.js'), 'utf8');
// The stand-in: it keeps what it is sent (never the pictures: whether each was a JPEG, its clip and time) and answers an
// ask with the clips the test names by their place in time order (`answers`). mode "no": a build without the models.
// `most`: clips it takes before it answers "busy" (the Mac still reading).
const STUB = mode => `window.__see = {mode:${JSON.stringify(mode)}, most:1e9, calls:[], order:[], held:new Map(), keys:[], answers:{}};
  window.addEventListener('keydown', () => window.__see.keys.push(Date.now()), true);
  window.lumina = window.lumina || {}; window.lumina.video = Object.assign(window.lumina.video || {}, {see: o => { const S = window.__see, now = Date.now(), fr = (o && o.frames) || [];
    S.calls.push({at:now, shoot:o && o.shoot, words:o && o.words, n:fr.length, ids:[...new Set(fr.map(f => f.id))]});
    const st = state => ({state, clips:S.held.size, frames:[...S.held.values()].reduce((n, m) => n + m.size, 0), waiting:0});
    if (S.mode === 'no') return Promise.resolve({state:'no', clips:0, frames:0, waiting:0});
    if (fr.length) { const id = fr[0].id; if (!S.held.has(id) && S.held.size >= S.most) return Promise.resolve(st('busy'));
      fr.forEach(f => { if (!S.held.has(f.id)) { S.held.set(f.id, new Map()); S.order.push(f.id); } let jpg = false; try { const b = atob(String(f.frame).slice(0, 8)); jpg = b.charCodeAt(0) === 0xFF && b.charCodeAt(1) === 0xD8; } catch (x) {} S.held.get(f.id).set(f.t, {jpg, len:String(f.frame).length}); });
      return Promise.resolve(st('ok')); }
    if (typeof o.words === 'string') { const A = (S.answers[o.words] || []).map(k => S.order[k]).filter(id => id && S.held.has(id)); return Promise.resolve(Object.assign(st('done'), {found:A.map((id, i) => ({id, t:[...S.held.get(id).keys()][0], p:0.9 - i * 0.1})), best:A.length ? 0.9 : 0.001})); }
    return Promise.resolve(st('ok')); }});`;

let fails = 0; const ok = (c, what) => { console.log((c ? 'ok    ' : 'FAIL  ') + what); if (!c) fails++; };
const b = await pw.chromium.launch({executablePath:process.env.CHROMIUM || undefined});
async function open(mode, before) {
  const p = await (await b.newContext({viewport:{width:1440, height:1000}})).newPage(), errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.addInitScript('window.luminaAsk = true;\n' + ASK + (mode ? '\n' + STUB(mode) : ''));
  await p.goto('file://' + page + '?stacks=0'); await p.waitForTimeout(1000);
  if (before) await p.evaluate(before);
  await p.setInputFiles('input[type=file]', dir);
  return {p, errs};
}
const read = async p => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { try { const a = JSON.parse(localStorage.getItem('lumina-skim:clock') || '[]')[0]; return !!(a && a.done != null); } catch (x) { return false; } })) break; }
  await p.evaluate(() => { const b = document.querySelector('[data-lumina="sort-now"]'); if (b) b.click(); }); await p.waitForTimeout(400); await p.mouse.click(2, 600); await p.waitForTimeout(200); };
const seen = (p, n) => p.waitForFunction(k => window.__see.held.size >= k, n, {timeout:30000}).then(() => p.waitForTimeout(1800), () => {});
const text = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText : null; }, sel);
const decided = async p => { for (let k = 0; k < 24; k++) { const m = /(\d+) decided/.exec(await text(p, '[data-lumina="counts"]') || ''); if (m) return +m[1]; await p.waitForTimeout(250); } return null; };
const say = async (p, q) => { await p.keyboard.press('/'); await p.waitForTimeout(200); await p.keyboard.type(q, {delay:6}); await p.waitForTimeout(200); };
const ask = async (p, q, ms) => { await say(p, q); await p.keyboard.press('Enter'); await p.waitForTimeout(ms || 900); };
const bar = p => p.evaluate(() => { const q = s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : null; }, c = window.luminaCanvas.current();
  return {t:q('[data-lumina="ask-rest-t"]'), note:q('[data-lumina="ask-note"]'), why:q('[data-lumina="ask-reason"]'), kind:c ? c.kind : null, depth:c ? c.depth : 0,
    hl:[...document.querySelectorAll('[data-gi]')].filter(e => e.getAttribute('data-hl') === '1').map(e => (e.getAttribute('aria-label') || '').split(' · ')[0]).sort().join(' ')}; });
const home = async p => { await p.keyboard.press('Shift+Escape'); await p.waitForTimeout(400); };
const TIME = 'C0001 C0002 C0003 C0004 C0005 C0006';
const order = p => p.evaluate(() => [...document.querySelectorAll('[data-gi]')].sort((a, b) => +a.getAttribute('data-gi') - +b.getAttribute('data-gi')).map(e => (e.getAttribute('aria-label') || '').split(' · ')[0]).join(' '));

// ——— a host that can look inside clips
{ const {p, errs} = await open('ok');
  // keys pressed while the clips are read: the looking waits for a gap between them
  for (let k = 0; k < 40; k++) { await p.keyboard.press(k % 2 ? 'ArrowRight' : 'ArrowLeft'); await p.waitForTimeout(120); }
  await read(p); await seen(p, 6);
  { const S = await p.evaluate(() => { const S = window.__see, F = S.calls.filter(c => c.n); return {clips:S.held.size, per:[...S.held.values()].map(m => m.size), jpg:[...S.held.values()].every(m => [...m.values()].every(f => f.jpg && f.len > 400)),
      times:[...S.held.values()].every(m => [...m.keys()].every(t => t >= 0 && t <= 12)), one:F.every(c => c.ids.length === 1 && c.n <= 8), shoots:[...new Set(S.calls.map(c => c.shoot))].length,
      close:F.filter(c => S.keys.some(k => c.at >= k && c.at - k < 500)).length, sent:F.length, keys:S.keys.length}; });
    ok(S.clips === 6 && S.per.every(n => n >= 1 && n <= 8) && S.jpg && S.times && S.one && S.shoots === 1, '1 · every clip’s frames went to the Mac: JPEGs, one clip a call, at most 8 a clip, each with its clip and a time inside it (' + JSON.stringify({clips:S.clips, per:S.per, calls:S.sent}) + ')');
    ok(S.close === 0 && S.keys >= 40, '1 · none was sent within half a second of a key (' + S.keys + ' keys, ' + S.sent + ' calls, ' + S.close + ' close)'); }

  await p.evaluate(() => { window.__see.answers = {'the dog':[1, 4], 'dog':[1, 4]}; });
  await ask(p, 'the dog');
  { const B = await bar(p), d = await decided(p), w = await p.evaluate(() => window.__see.calls.filter(c => c.words).map(c => c.words));
    ok(B.depth === 1 && B.kind === 'mark' && /^2 clips/.test(B.note || '') && B.hl === 'C0002 C0005' && d === 0 && await order(p) === TIME, '2 · “the dog”: the two clips the Mac found are a view (outlined in place), nothing marked (' + JSON.stringify({note:B.note, outlined:B.hl, kind:B.kind, decided:d, asked:w}) + ')');
    ok(B.why === 'looked through all 6 clips and their names', '2 · it says how it looked, in one short line (' + B.why + ')');
    if (SHOT) await p.screenshot({path:SHOT}); }
  await home(p);
  // 8 · deeper: or, without, the Mac's spelling
  await p.evaluate(() => { window.__see.answers = {'elk':[0], 'bear':[2], 'mountains':[1, 3, 5], 'road':[3], 'lake':[4]};
    window.lumina.video.askModel = o => Promise.resolve(/find clips by what their frames show/.test(o.system || '') ? {steps:o.user === 'laek' ? ['lake', 'a still lake'] : [o.user], cant:[]} : {steps:[], cant:[o.user]}); });
  await ask(p, 'elk or bear', 1500);
  { const B = await bar(p); ok(B.hl === 'C0001 C0003' && /“elk” or “bear”/.test(B.why || '') && await decided(p) === 0, '8 · “elk or bear”: either one (' + B.hl + ' · ' + B.why + ')'); }
  await home(p);
  await ask(p, 'mountains without a road', 1500);
  { const B = await bar(p); ok(B.hl === 'C0002 C0006' && /without “road”: 1 clip taken out/.test(B.why || ''), '8 · “mountains without a road”: the road’s clip taken away, and said (' + B.hl + ' · ' + B.why + ')'); }
  await home(p);
  await ask(p, 'laek', 2000);
  { const B = await bar(p), aria = await p.evaluate(() => [...document.querySelectorAll('[data-gi]')].filter(e => e.getAttribute('data-hl') === '1').map(e => e.getAttribute('aria-label')).join(' | '));
    ok(B.hl === 'C0005' && B.why === 'read “laek” as “lake” · looked through all 6 clips and their names', '8 · “laek”: the Mac’s model spells it “lake”, found, and said (' + B.hl + ' · ' + B.why + ')');
    ok(/“lake” at \d\d:\d\d\.\d/.test(aria), '8 · the found tile says what matched it and when (' + aria + ')');
    if (SHOT) await p.screenshot({path:SHOT.replace(/\.png$/, '-deeper.png')}); }
  await home(p);
  await p.evaluate(() => { delete window.lumina.video.askModel; });
  await ask(p, 'cut the dog clips');
  ok(await decided(p) === 0, '2 · a mark asked on words it could only look for marks nothing (' + (await bar(p)).note + ')');
  await home(p);

  await ask(p, 'zebra');
  { const B = await bar(p); ok(/^nothing found for “zebra”/.test(B.note || '') && B.why === 'looked through all 6 clips and their names' && B.depth === 0 && await order(p) === TIME, '3 · nothing shows it, every clip looked through: nothing found, the grid as it was (' + B.note + ' · ' + B.why + ')'); }

  await ask(p, 'c0003');
  { const B = await bar(p); ok(B.depth === 1 && /^1 clip/.test(B.note || ''), '4 · a clip’s name still finds it (' + B.note + ')'); }
  ok(errs.length === 0, 'no page error' + (errs.length ? ': ' + errs[0] : ''));
  await p.close(); }

// ——— the Mac still reading
{ const {p, errs} = await open('ok', () => { window.__see.most = 0; window.__see.answers = {'the dog':[1, 2], 'dog':[1, 2]}; });
  await read(p); await p.waitForTimeout(1500);
  await ask(p, 'the dog');
  { const B = await bar(p); ok(/^still looking through the clips · 0 of 6 read · ask again in a moment/.test(B.note || '') && !/nothing found/.test(B.note || '') && B.depth === 0 && /looked through 0 of 6 clips/.test(B.why || ''), '5 · nothing read yet: it says it is still looking, never “nothing found” (' + B.note + ' · ' + B.why + ')'); }
  await p.evaluate(() => { window.__see.most = 3; }); await seen(p, 3);
  await ask(p, 'the dog');
  { const B = await bar(p); ok(B.depth === 1 && /^2 clips · 3 of 6 clips read so far/.test(B.note || '') && B.hl === 'C0002 C0003' && await decided(p) === 0, '5 · half read: what is found is shown, with how far the looking has got (' + B.note + ')'); }
  await home(p);
  await p.evaluate(() => { window.__see.most = 1e9; }); await seen(p, 6); await p.waitForTimeout(1500);
  await ask(p, 'the dog');
  { const B = await bar(p); ok(B.depth === 1 && /^2 clips/.test(B.note || '') && !/so far/.test((B.note || '') + (B.why || '')), '5 · all read: the clips found, and no more “so far” (' + B.note + ')'); }
  ok(errs.length === 0, 'no page error' + (errs.length ? ': ' + errs[0] : ''));
  await p.close(); }

// ——— a build without the models
{ const {p, errs} = await open('no');
  await read(p); await p.waitForTimeout(2500);
  const n0 = await p.evaluate(() => window.__see.calls.length);
  await ask(p, 'the dog');
  { const B = await bar(p), n1 = await p.evaluate(() => window.__see.calls.length), fr = await p.evaluate(() => window.__see.calls.filter(c => c.n).length);
    ok(/^nothing found for “(the )?dog”/.test(B.note || '') && /can’t see inside clips yet/.test(B.why || '') && B.depth === 0, '6 · the Mac says no: the names, said plainly (' + B.note + ' · ' + B.why + ')');
    ok(n0 === 1 && n1 === 1 && fr === 1, '6 · after its first “no” nothing more is sent (' + n0 + ' call, then ' + n1 + ')'); }
  await ask(p, 'c0003');
  { const B = await bar(p); ok(B.depth === 1 && /^1 clip/.test(B.note || ''), '6 · a name is still found (' + B.note + ')'); }
  ok(errs.length === 0, 'no page error' + (errs.length ? ': ' + errs[0] : ''));
  await p.close(); }

// ——— a host without the op
{ const {p, errs} = await open(null);
  await read(p);
  await ask(p, 'the dog');
  { const B = await bar(p); ok(/^nothing found for “(the )?dog”/.test(B.note || '') && /can’t see inside clips yet/.test(B.why || '') && B.depth === 0, '7 · no such op on the host: as before (' + B.note + ')'); }
  ok(errs.length === 0, 'no page error' + (errs.length ? ': ' + errs[0] : ''));
  await p.close(); }

await b.close(); fs.rmSync(T, {recursive:true, force:true});
console.log(fails ? 'FAIL  ' + fails + ' failed' : 'PASS');
process.exit(fails ? 1 : 0);
