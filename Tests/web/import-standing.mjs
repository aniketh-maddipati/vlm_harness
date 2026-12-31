// Import's standing sources: "Any SD card" beside Folder on the dotted tile (one permission, then it is gone), a drive that is no
// card called a drive, and what came since a source was last looked at: "+3" on its square, its files there without being asked.
//   node Tests/web/import-standing.mjs        (SHOTS=dir for pictures)
import { L, bridge, clips, done, fresh, go, note, ok, page, pics, put, row, shot, text, wait } from './import-lib.mjs';

const add = '.li-a', has = c => L(c => document.querySelector('.li-a').classList.contains(c), c), sees = q => L(q => { const e = document.querySelector(q), s = getComputedStyle(e); return s.visibility === 'visible' && +s.opacity > 0.9; }, q);
const away = async () => { await page.mouse.move(720, 895); await wait(350); }, over = async () => { const b = await page.locator(add).boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.25); await wait(500); return b; };
const plus = id => text(row(id) + ' .li-new'), changed = () => L(() => __lumina.shelfChanged());
put('Kyoto', clips(3).concat('DSC1.ARW', 'DSC2.ARW'));
const start = async o => { Object.assign(bridge, { shelfL: [], air: [], opened: null, waitCard: null, cards: undefined, drive: false, came: {}, stale: new Set(), asksCards: 0, noCards: false }, o); bridge.on('Princeton', 'Kyoto'); await fresh(); await go(2); await pics(); await away(); };

// 1. the dotted tile
await start({ cards: false }); ok(!await sees('.li-cards') && await text('.li-say') === 'Add folder', 'at rest the tile only says Add folder'); await shot('g1-rest');
let b = await over(); ok(await sees('.li-cards') && await text('.li-say') === 'Folder' && await text('.li-cards') === 'Any SD card', 'under the pointer it is two: any SD card, and a folder'); await shot('g2-two');
ok(await L(() => { const r = q => document.querySelector(q).getBoundingClientRect(), a = r('.li-cards'), f = r('.li-add'), t = r('.li-a'); return a.bottom <= f.top + 1 && a.height > 50 && f.height > 50 && f.bottom <= t.bottom + 1; }), 'the two halves fill the tile and don’t overlap');
await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.75); await wait(400); ok(!bridge.asksCards && bridge.ops.includes('shelf:panel'), 'the lower half adds a folder, as before'); await away();
bridge.noCards = true; b = await over(); await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.25); await wait(400); ok(bridge.asksCards === 1 && await has('two'), 'Cancel in the Mac’s panel: it can be asked again'); await away();
bridge.noCards = false; b = await over(); await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.25); await wait(600); ok(bridge.asksCards === 2 && !await has('two') && /by themselves/.test(await note()), 'let in once: the choice is gone and it says what happens now', await note());
await away(); await over(); ok(!await sees('.li-cards') && await text('.li-say') === 'Add folder', 'from then on the tile is Add folder, whole');
// 2. a card already waiting in the slot comes up at once
await start({ cards: false, waitCard: 'Untitled' }); b = await over(); await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.25); await go(3); ok((await L(() => LuminaImport.state().t.map(t => t.id))).includes('Untitled'), 'the card in the slot is on the page without another click');
// 3. an older Mac side that says nothing about cards; keys
await start({}); await over(); ok(!await has('two'), 'where the Mac has no such permission the tile is as it was');
await start({ cards: false }); await page.focus('.li-add'); await page.keyboard.press('Shift+Tab'); await wait(400); ok(await L(() => document.activeElement.className) === 'li-cards' && await sees('.li-cards'), 'the card half is reached by ⇧Tab from Add folder', await L(() => document.activeElement.className)); await page.keyboard.press('Enter'); await wait(500); ok(bridge.asksCards === 1 && !await has('two'), '⏎ on it asks');
// 4. a disk that is no card
await start({ waitCard: 'T7', drive: true }); ok(/T7, a drive/.test(await page.getAttribute(row('card:') + ', .li-r.ask', 'aria-label').catch(() => '') || ''), 'a drive waiting to be let in is called a drive');
// 5. what came since
await start({ cards: true }); const N = () => L(() => { const t = LuminaImport.state().t.find(t => t.id === 'Kyoto'); return t.n + t.v; }), n0 = await N(); ok(!await plus('Kyoto'), 'nothing is new in a folder just looked at');
put('Kyoto', ['DSC3.ARW', 'DSC4.ARW', 'DSC5.ARW']); bridge.came = { Kyoto: 3 }; bridge.stale.add('Kyoto'); await changed(); await wait(900);
ok(await plus('Kyoto') === '+3' && await N() === n0 + 3, 'three files copied in: the square says +3 and counts them, nothing clicked', await plus('Kyoto')); await shot('g3-new');
await page.click(row('Kyoto')); await page.waitForFunction(n => LuminaFiles.state().files.length === n, n0 + 3, { timeout: 5000 }); ok(!await plus('Kyoto') && bridge.ops.includes('shelf:seen'), 'shown: not new any more');
put('Kyoto', ['DSC6.ARW']); bridge.came = { Kyoto: 1 }; bridge.stale.add('Kyoto'); await changed(); await page.waitForFunction(n => LuminaFiles.state().files.length === n, n0 + 4, { timeout: 5000 });
ok((await L(() => LuminaFiles.state().got.length)) === n0 + 4 && !await plus('Kyoto'), 'one more while its files are open: it is there, grabbed with the rest', await L(() => LuminaFiles.state().got.length));
await done();
