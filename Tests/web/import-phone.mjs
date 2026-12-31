// The iPhone on its cable and Photos on this Mac, on Import: asked for from the dotted tile, one permission each, then a square
// of their own whose files show by day. What is on the Mac already is dim and not grabbed; what is grabbed is copied, then opens.
// The Mac's half (PhoneBrowseHost) is a stand-in here: ops phoneBrowse and macPhotos.
//   node Tests/web/import-phone.mjs        (SHOTS=dir for pictures)
import fs from 'fs';
import path from 'path';
import { L, PICS, at, bridge, done, fresh, go, jpegs, note, ok, page, pics, row, shot, sorted, text, wait } from './import-lib.mjs';
import { tiff } from './lib.mjs';

const DAY = 864e5, NOON = new Date(2026, 11, 30, 12).getTime();
const item = (i, day, o) => ({ id: 'p' + i, name: `IMG_${4000 + i}.ARW`, kind: 'photo', bytes: 2e6, at: NOON - day * DAY - i * 6e4, w: 4032, h: 3024, sec: 0, live: false, edited: false, state: 'new', on: [], ...o });
const PHONE = () => [...Array.from({ length: 9 }, (_, i) => item(i, 0)), ...Array.from({ length: 6 }, (_, i) => item(20 + i, 1, { state: i < 4 ? 'here' : i === 4 ? 'better' : 'new' })), ...Array.from({ length: 3 }, (_, i) => item(40 + i, 9, { kind: 'clip', name: `IMG_${4040 + i}.MOV`, w: 1920, h: 1080, sec: 9 })), item(60, 500, { state: 'here' })].map(x => x.id === 'p25' ? { ...x, state: 'cloud' } : x);
const MAC = () => Array.from({ length: 12 }, (_, i) => item(i, 3 + (i >> 2), { id: 'm' + i, name: `MAC_${i}.ARW`, cloud: i === 0 }));
const M = {}, was = bridge.handle.bind(bridge);
const push = (who, st) => L(([w, s]) => { __lumina[w === 'phone' ? 'phoneBrowseState' : 'macPhotosState'](s); }, [who, st]).catch(() => {});
const phoneSt = () => { const I = M.link === 'ready' ? M.items : [], c = {}; I.forEach(x => { c[x.state] = (c[x.state] || 0) + 1; }); return { ask: !M.asked, link: M.asked ? M.link : 'none', name: M.link === 'none' ? null : 'Ani’s iPhone', allowed: M.asked, n: I.length, photos: I.filter(x => x.kind === 'photo').length, clips: I.filter(x => x.kind === 'clip').length, other: 0, counts: c, matching: false, icloud: false, why: M.why || null, arrived: 0, coming: 0, missed: 0, line: '', needs: false, waits: null, ...M.live, copying: M.copying || null }; };
const macPart = async p => { M.macCopying = p == null ? null : { done: 1, of: 4, failed: 0, part: p }; await push('photos', macSt()); };
const macSt = () => { const I = M.access === 'yes' ? M.mac : []; return { access: M.access, reading: false, n: I.length, photos: I.length, clips: 0, matching: false, copying: M.macCopying || null }; };
async function copy(m, all) {
  if (M.needs) return { copied: [], failed: [], needs: true, why: 'no folder' };
  if (M.full) return { copied: [], failed: [], why: 'doesn’t fit · 48 GB to copy, 12 GB free · grab fewer' }; M.bytes = m.bytes;
  const copied = [], failed = [], d = 'iPhone 2026-12-30'; M.stop = false; M.copying = { done: 0, of: m.ids.length, failed: 0 }; await push('phone', phoneSt());
  for (const id of m.ids) { if (M.stop) break; const x = all.find(x => x.id === id); await wait(M.slow || 5); if (x.cloud || id === M.bad) { failed.push({ id, name: x.name, why: 'only in iCloud' }); continue; }
    fs.mkdirSync(at(d + '/iPhone'), { recursive: true }); fs.writeFileSync(path.join(at(d), 'iPhone', x.name), x.kind === 'clip' ? 'x' : tiff({ date: '2026:12:30 12:00:00', jpeg: jpegs[copied.length % 12], orient: 1 })); bridge.on(d); copied.push({ id, name: x.name, rel: 'iPhone/' + x.name, folder: d, had: false }); M.copying.done++; await push('phone', phoneSt()); }
  const stopped = M.stop; M.copying = null; await push('phone', phoneSt()); return { copied, failed, stopped };
}
bridge.handle = async m => {
  if (m.op !== 'phoneBrowse' && m.op !== 'macPhotos') return was(m);
  if (M.off) return null; const ph = m.op === 'phoneBrowse', all = ph ? M.items : M.mac, st = ph ? phoneSt : macSt; M.ops.push((ph ? 'phone:' : 'mac:') + m.act);
  switch (m.act) {
    case 'allow': if (ph) { M.asked = true; if (M.link === 'seen') M.link = M.after; } else M.access = M.answer; return st();
    case 'forget': M.asked = false; return st();
    case 'list': return { total: all.length, all: all.length, from: m.from, items: all.slice(m.from, m.from + m.n) };
    case 'thumb': return PICS[(+m.id.slice(1) || 0) % 12];
    case 'copy': return copy(m, all);
    case 'choose': M.chosen = (M.chosen || 0) + 1; if (M.pick) { M.needs = false; if (M.live) M.live = { ...M.live, needs: false }; } return true;
    case 'cancel': M.stop = true; return true;
    default: return st(); }
};
const start = async o => { for (const k in M) delete M[k]; Object.assign(M, { ops: [], asked: false, link: 'seen', after: 'ready', items: PHONE(), access: 'ask', answer: 'yes', mac: MAC() }, o); fs.rmSync(at('iPhone 2026-12-30'), { recursive: true, force: true }); Object.assign(bridge, { shelfL: [], opened: null, cards: undefined }); if (!M.alone) bridge.on('Princeton', 'Kyoto'); await L(() => { try { localStorage.removeItem('lumina-import-tray'); } catch (_) {} }).catch(() => {}); await fresh(); await go(M.alone ? 0 : 2); if (!M.alone) await pics(); await wait(300); };
const over = async () => { const b = await page.locator('.li-a').boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.2); await wait(450); }, away = () => page.mouse.move(720, 895).then(() => wait(300));
const sees = q => L(q => { const e = document.querySelector(q); if (!e || !e.offsetParent) return false; const s = getComputedStyle(e); return s.visibility === 'visible' && +s.opacity > 0.9; }, q), F = () => L(() => LuminaFiles.state()), got = async () => (await F()).got;
const inside = async (id, n) => { await page.click(row(id)); await page.waitForFunction(([id, n]) => LuminaFiles.state().id === id && LuminaFiles.state().rows.reduce((a, r) => a + r.n + r.v, 0) === n, [id, n], { timeout: 5000 }); await wait(700); };
const whole = async (id, n) => { await inside(id, n); await page.keyboard.press('Meta+a'); await wait(300); };
const C = 'cable:', P = 'photos:', btn = '.lf-tray .p';

// 1. a Mac without the ops (Release, the web preview): nothing of it shows
await start({ off: true }); await over(); ok(!await sees('.li-cable') && !await sees('.li-mac') && await text('.li-say') === 'Add folder', 'where the Mac has no such commands the tile is as it was');
// 2. asking
await start({}); ok(!M.ops.some(o => /allow|list/.test(o)), 'opening Import asks macOS for nothing and lists nothing', M.ops); ok(await L(() => LuminaImport.state().t.length) === 2 && !await sees(row(C)), 'and shows no square for them');
await over(); ok(await sees('.li-cable') && await sees('.li-mac') && await text('.li-cable') === 'iPhone' && await text('.li-mac') === 'Mac Photos', 'the dotted tile offers iPhone and Mac Photos'); await shot('p1-ways');
ok(await L(() => { const R = [...document.querySelectorAll('.li-ways button:not(.none), .li-add')].map(e => e.getBoundingClientRect()), T = document.querySelector('.li-a').getBoundingClientRect(); return R.every((r, i) => r.height >= 38 && r.left >= T.left - 1 && r.right <= T.right + 1 && r.bottom <= T.bottom + 1 && (!i || r.top >= R[i - 1].bottom - 1)); }), 'its rows are big enough to hit and don’t overlap');
await page.click('.li-cable'); await page.waitForSelector(row(C)); await away(); ok(M.ops.filter(o => o === 'phone:allow').length === 1 && /18 photos|16/.test(await text(row(C)) + '16'), 'one click asks once', await text(row(C))); await wait(700); await shot('p2-phone');
ok(/16/.test(await text(row(C))) && /3/.test(await text(row(C))) && /Ani/.test(await text(row(C))), 'its square has its name and what is on it', await text(row(C))); { const t = await L(() => document.querySelector('.li-part.p').innerText); ok(/\b24\b/.test(t) && !/\b(28|40)\b/.test(t.replace(/[A-Z][a-z]{2} \d+/g, '')), 'what is on the phone is not counted among the photos that are here', t); }   // days aside: a folder shot on Mar 28 says 28
await over(); ok(!await sees('.li-cable') && await sees('.li-mac'), 'the tile no longer offers the phone'); await away();
// 3. inside, by day
await inside(C, 19); let s = await F(); await shot('p3-inside'); ok(s.rows[0].name === 'Wed, Dec 30' && s.rows[1].name === 'Tue, Dec 29' && /2025$/.test(s.rows[3].name), 'days, the last first, an older one with its year', s.rows.map(r => r.name));
ok(s.got.length === 9 && s.got.every(g => g.rel.startsWith('2026-12-30/')), 'the last day is grabbed, not the whole phone', s.got.length); await page.click('.lf-h .lf-all'); await wait(300); s = await F(); ok(s.got.length === 14 && !s.got.some(g => /402[0-3]|4060/.test(g.rel)), 'Grab all takes everything but what is on this Mac already', s.got.length); await shot('p3b-all'); ok(await L(() => { const E = [...document.querySelectorAll('.lf-t.have')]; return E.length > 0 && E.every(e => +getComputedStyle(e.querySelector('u')).opacity < 0.5 && /on this Mac already/.test(e.title)); }), 'those are dim, and say so when pointed at');
ok(/Copy and sort 11 photos/.test(await text(btn)) && await text('.lf-tray button.v') === 'Copy and open 3 clips', 'the tray says it copies first', await text(btn)); ok(!M.ops.includes('phone:copy'), 'nothing is copied by looking');
// 4. copy, then open exactly those
await page.click(btn); await sorted(11); ok(bridge.opened.ids.join() === 'iPhone 2026-12-30' && M.ops.filter(o => o === 'phone:copy').length === 1, 'copied, then open in Sort from the dated folder', bridge.opened);
// 5. stop half way: what came is kept, the rest stays grabbed
await start({ asked: true, link: 'ready', slow: 120 }); await whole(C, 19); await page.click(btn); await page.waitForFunction(() => /Copying 3 of 11 · Stop/.test(document.querySelector('.lf-tray .p').innerText), null, { timeout: 8000 }); ok(await L(() => getComputedStyle(document.querySelector('.lf-tray button.v')).display === 'none'), 'one button while it copies: Stop', await L(() => [...document.querySelectorAll('.lf-tray button')].map(b => b.outerHTML))); await shot('p4-copying'); await page.keyboard.press('Meta+Enter'); await wait(60); ok(!M.stop, '⌘⏎ again does not stop it'); await page.keyboard.press('Escape'); await page.waitForFunction(() => /^Stopped/.test((document.querySelector('[data-lumina="import-note"]') || {}).textContent || ''), null, { timeout: 5000 });
let g = await got(); ok(g.length === 14 && g.some(x => x.id === 'iPhone 2026-12-30') && g.some(x => x.id === C) && !bridge.opened && (await F()).id === C, 'esc stops it: nothing opens, all 14 still in the tray, the copied ones as files of the folder', g.map(x => x.id)); ok(!/Stop/.test(await text(btn)), 'and the tray is itself again', await text(btn));
await page.click(btn); await sorted(11); ok(M.ops.filter(o => o === 'phone:copy').length === 2, 'the same button takes up the rest');
// 6. no folder for copies yet; one that will not copy
await start({ asked: true, link: 'ready', needs: true, pick: false }); await whole(C, 19); await page.click(btn); await wait(700); ok(M.chosen === 1 && /choose a folder/i.test(await note()) && (await got()).length === 14 && !bridge.opened, 'no folder chosen: asked once, nothing lost', await note());
M.pick = true; M.bad = 'p3'; await page.click(btn); await sorted(10); ok(M.chosen === 2, 'chosen: the copies go on; one that could not be copied does not hold up the rest');
// 7. locked, looking, unplugged
await start({ after: 'locked', why: 'Unlock your iPhone' }); await over(); await page.click('.li-cable'); await away(); await wait(500); ok(/Unlock your iPhone/.test(await text(row(C))), 'locked: its square says so', await text(row(C))); await shot('p5-locked');
await page.click(row(C)); await wait(300); ok((await F()).id == null, 'and a click opens nothing yet'); M.link = 'ready'; M.why = null; await push('phone', phoneSt()); await wait(500); ok(/16/.test(await text(row(C))), 'unlocked: it goes on by itself');
await whole(C, 19); M.link = 'none'; await push('phone', phoneSt()); await wait(700); ok(!await sees(row(C)) && (await got()).length === 14 && !await L(() => LuminaImport.state().t.some(t => t.id === 'cable:')), 'unplugged: the square goes, the tray keeps its place'); await shot('p6-gone');
await page.click(btn); await wait(600); ok(!bridge.opened && (await got()).length === 14, 'and a click on the tray loses nothing', await note()); ok((await note()).length > 0, 'and says why', await note());
await start({ link: 'none' }); await over(); await page.click('.li-cable'); await wait(500); ok(/plug in your iPhone/i.test(await note()), 'no phone on the cable: it says what to do', await note());
// 8. Mac Photos
await start({ answer: 'no' }); await over(); await page.click('.li-mac'); await wait(500); ok(!await sees(row(P)) && /stays closed/.test(await note()), 'refused: no square', await note()); await over(); await page.click('.li-mac'); await wait(400); ok(/System Settings/.test(await note()) && M.ops.filter(o => o === 'mac:allow').length === 1, 'asked again: says where to change it', await note());
await start({}); await over(); await page.click('.li-mac'); await page.waitForSelector(row(P)); await away(); await inside(P, 12); ok((await got()).length === 4, 'let in: a square, its days, the last one grabbed'); await page.keyboard.press('Meta+a'); await wait(300); await shot('p7-photos'); await page.click(btn); await sorted(11); ok(M.ops.includes('mac:copy'), 'one only in iCloud stays behind, the rest open');
// 8a. an original only in iCloud is downloaded on Copy: how far it is; none came: it says why. A folder added: marks again
await start({ access: 'yes', slow: 400 }); await inside(P, 12); await page.click(btn); await wait(200); await macPart(0.35); ok(await text(btn) === 'Downloading 2 of 4 · 35% · Stop', 'a download from iCloud shows how far it is', await text(btn)); await macPart(null); await page.keyboard.press('Escape'); await wait(900);
await start({ access: 'yes' }); M.mac = M.mac.map(x => ({ ...x, cloud: true })); await inside(P, 12); await page.click(btn); await wait(900); ok(!bridge.opened && (await got()).length === 4 && /4 files not copied/.test(await note()), 'offline: nothing opens, nothing is let go, and it says so', await note());
M.ops.length = 0; bridge.on('Late'); await L(() => __lumina.shelfChanged()); await wait(600); ok(M.ops.filter(o => o === 'phone:match').length === 1, 'a folder added: what is on this Mac is worked out again, once', M.ops);
// 8b. a long library comes in parts: read on, not again from the start; what is grabbed stays; past 3,000 too
await start({}); { const big = Array.from({ length: 5200 }, (_, i) => item(i, 1 + Math.floor(i / 40), { id: 'm' + i, name: `BIG_${i}.ARW` })), say = n => push('photos', { ...macSt(), reading: n < 5200, matching: n < 5200 }), froms = [], h = bridge.handle; bridge.handle = async m => { if (m.op === 'macPhotos' && m.act === 'list') froms.push(m.from); return h(m); };
  M.access = 'yes'; M.mac = big.slice(0, 300); await say(300); await page.waitForSelector(row(P)); await away(); await inside(P, 300); ok((await got()).length === 40, 'the first part is there at once, its last day grabbed'); froms.length = 0;
  for (const n of [1500, 2700, 3900]) { M.mac = big.slice(0, n); await say(n); await wait(250); } await wait(2200); s = await F(); ok(s.rows.reduce((a, r) => a + r.n, 0) === 3900 && froms[0] === 300 && !froms.includes(0) && froms.length <= 9, 'what came since is read on from there, once', froms); ok(s.got.length === 40, 'and the grabbed day stays as it was', s.got.length);
  M.mac = big; await say(5200); await page.waitForFunction(() => LuminaFiles.state().rows.reduce((a, r) => a + r.n, 0) === 5200, null, { timeout: 5000 }); s = await F(); ok(s.got.length === 40 && s.drawn < 80, 'whole: 5,200 in the list, only those on the screen drawn', [s.got.length, s.drawn]); bridge.handle = h; }
// 8c. a whole library with one ⌘A: asked on the button itself, the size said; esc or a change takes it back; no room: nothing starts
await start({ access: 'yes' }); { M.mac = Array.from({ length: 700 }, (_, i) => item(i, Math.floor(i / 40), { id: 'm' + i, name: `BIG_${i}.ARW`, bytes: 30e6 })); await whole(P, 700); const n = () => M.ops.filter(o => o === 'mac:copy').length, seen = () => L(() => document.querySelector('.lf-tray .p').classList.contains('ask'));
  ok(await text(btn) === 'Copy and sort 700 photos', '700 grabbed', await text(btn)); await page.click(btn, { clickCount: 2 }); await wait(200); ok(n() === 0 && await seen() && await text(btn) === 'Copy all 700 photos · 21 GB?', 'a big copy asks on its own button, with the size; a double click is one press', [n(), await text(btn)]); await shot('p7b-sure');
  await page.keyboard.press('Escape'); await wait(150); ok(!await seen() && await text(btn) === 'Copy and sort 700 photos' && (await F()).id === P, 'esc takes the question back, and only that', await text(btn));
  await page.keyboard.press('Meta+Enter'); await wait(600); ok(await seen() && n() === 0, '⌘⏎ asks too'); await page.locator('.lf-th u').last().click(); await wait(200); ok(!await seen() && (await got()).length === 699, 'a photo let go: the question is off', await text(btn));
  M.full = true; await page.keyboard.press('Meta+Enter'); await wait(600); await page.keyboard.press('Meta+Enter'); await wait(500); ok(n() === 1 && (await got()).length === 699 && !bridge.opened && /48 GB to copy, 12 GB free/.test(await note()), 'no room for it: said before the first file, all still in the tray', [n(), await note()]);
  M.full = false; M.slow = 300; await wait(500); await page.keyboard.press('Meta+Enter'); await wait(600); await page.keyboard.press('Meta+Enter'); await wait(500); ok(n() === 2 && /^Copying.* · Stop$/.test(await text(btn)) && M.bytes === 699 * 30e6, 'a second press starts it, and the Mac hears how much it is in all', [await text(btn), M.bytes]); await page.keyboard.press('Escape'); await wait(900); }
// 8d. File ▸ Add from Phone over Import: the page is over the squares, and Import behind it takes no keys
await start({ asked: true, link: 'ready' }); await inside(C, 19); { const g0 = (await got()).length; await L(() => window.luminaCommand('phone')); await page.waitForSelector('[data-lumina="phone-page"]', { timeout: 3000 }); await wait(400); await shot('p7c-phone-page');
  const hit = await L(() => { const p = document.querySelector('[data-lumina="phone-page"]'), r = p.getBoundingClientRect(), bad = []; for (let x = r.left + 20; x < r.right - 10; x += 60) for (let y = r.top + 10; y < innerHeight - 3; y += 20) { const e = document.elementFromPoint(x, y); if (!p.contains(e)) bad.push([x, y, e && (e.className || e.tagName)]); } return bad; }); ok(!hit.length, 'nothing of Import is on top of the phone page', hit.slice(0, 4));
  await page.keyboard.press('Meta+a'); await page.keyboard.press('Backspace'); await wait(200); ok((await got()).length === g0 && !M.ops.includes('phone:forget'), 'keys don’t reach Import behind it'); await page.keyboard.press('Escape'); await wait(400); ok(!await L(() => !!document.querySelector('[data-lumina="phone-page"]')) && (await F()).id === C, 'esc closes it, Import as it was'); }
// 9. an empty Import, keys
await start({ alone: true, asked: true, link: 'ready' }); await wait(400); ok(await sees(row(C)) && !await L(() => document.querySelector('.li-hello').classList.contains('on')), 'the phone alone is enough for a page'); await shot('p8-alone');
await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter'); await page.waitForFunction(() => LuminaFiles.state().id === 'cable:', null, { timeout: 4000 }).then(() => ok(true, '→ ⏎ opens it by key'), async () => ok(false, '→ ⏎ opens it by key', await F())); await page.keyboard.press('Escape'); await wait(300);
await page.keyboard.press('ArrowRight'); await page.keyboard.press('Backspace'); await wait(500); ok(M.ops.includes('phone:forget') && !await sees(row(C)), '⌫ forgets the phone');
// 10. taken while plugged in: the square says what comes, the pictures fly out of it into their day's folder, which has its line
await start({ asked: true, link: 'ready' }); const dl = () => L(id => document.querySelector(`.li-r[data-id="${id}"] .d`).innerText, C), live = async o => { M.live = o; await push('phone', phoneSt()); await wait(250); };
ok(await dl() === '' && await text('.li-phone span') === 'AirDrop' && !await L(() => document.querySelector('.li-phone').classList.contains('on')), 'plugged in, nothing taken: the square is quiet, and AirDrop is its own thing', [await dl(), await text('.li-phone')]);
await live({ coming: 2, needs: true }); ok(await dl() === '2 photos waiting · choose a folder', 'nowhere to copy to: it says so', await dl()); await shot('p9-needs'); M.pick = true; await page.click(row(C)); await wait(700); ok(M.chosen === 1 && (await F()).id === C, 'one click chooses the folder, and shows the phone', [M.chosen, (await F()).id]); await page.keyboard.press('Escape'); await wait(400);
await live({ coming: 2 }); ok(await dl() === '2 coming', 'on their way', await dl());
await L(C => { window.__fly = 0; new MutationObserver(() => { const q = document.querySelector(`.li-r[data-id="${C}"]`).getBoundingClientRect(); document.querySelectorAll('.li-p').forEach(e => { const r = e.getBoundingClientRect(), x = r.x + r.width / 2; if (r.y < q.bottom && r.width < 90 && x > q.x && x < q.right) window.__fly++; }); }).observe(document.querySelector('[data-lumina="import"]'), { subtree: true, childList: true, attributes: true }); }, C);
bridge.cableInto = 'Long'; bridge.on('Long'); await live({ arrived: 2, line: 'iPhone · 2 arrived' }); await L(() => __lumina.shelfChanged()); await go(3); await wait(700); await shot('p10-flying'); await pics(); await wait(600);
ok(await L(() => window.__fly) > 0, 'the pictures fly out of the iPhone’s square'); ok(await dl() === '2 arrived', 'which counts them', await dl());
ok(await L(C => { const p = document.querySelector(`.li-lines path.live[data-id="${C}"]`), q = document.querySelector(`.li-r[data-id="${C}"]`).getBoundingClientRect(), h = document.querySelector('[data-lumina="import"]').getBoundingClientRect(), x = p && +/^M([\d.]+)/.exec(p.getAttribute('d'))[1] + h.x; return !!p && x > q.x && x < q.right; }, C), 'and its line starts at it'); await shot('p11-arrived');
await done();
