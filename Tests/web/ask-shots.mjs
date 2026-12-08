// Screenshots of the ask line, off-screen (headless Chromium, the harness's shoot and stub matcher), for the owner to see:
//   the line mid-word with its ghost, the line with its count, and a decline. node Tests/web/ask-shots.mjs <out dir>
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pw, open, deadline, makeJpegs, tiff, Bridge } from './lib.mjs';

deadline('ask-shots.mjs', 240);
const out = process.argv[2] || path.join(os.homedir(), 'LuminaEvidence', 'ask-line', 'shots-' + new Date().toISOString().slice(0, 10)); fs.mkdirSync(out, { recursive: true });
const browser = await pw.chromium.launch();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-askp-')), dir = path.join(tmp, 'Shoot');
fs.mkdirSync(dir, { recursive: true });
const N = 58, TAGS = ['cityscape', 'bund', 'automobile', 'boat', 'tower', 'people', 'bund', 'river', 'scooter', 'bicycle', 'statue', 'food'];
const jp = await makeJpegs(browser, 12), names = [];
for (let i = 0; i < N; i++) { const d = 1 + Math.floor(i / 30), h = 7 + Math.floor((i % 30) / 3), m = (i * 7) % 60; const nm = 'DSC0' + (1001 + i) + '.ARW'; names.push(nm);
  fs.writeFileSync(path.join(dir, nm), tiff({ date: `2026:11:2${d + 7} ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`, jpeg: jp[i % 12], model: i % 3 ? 'ILCE-7M4' : 'ILCE-7RM5' })); }
const bridge = new Bridge(); bridge.tags = Object.fromEntries(names.map((nm, i) => ['Shoot/' + nm, { labels: [TAGS[i % TAGS.length], TAGS[(i * 5) % TAGS.length]], faces: i % 4 === 0 ? 1 : 0, text: i % 9 === 0 ? ['BUND'] : [] }]));
bridge.askModel = m => /^(which|what|is|are|do|does)\b/i.test(m.user || '') || /\?\s*$/.test(m.user || '') ? { request: 'question', plan: [], cant: ['a question'] } : { request: 'do', plan: [{ content: String(m.user || '').replace(/^show\s+/, ''), without: '', chips: [] }], cant: [] };   // a question is declined; anything else is what the photos show, for the matcher
const { page } = await open(browser, bridge, { ask: true, scale: 2 });
bridge.pending = dir; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, N, { timeout: 90000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); });
await page.waitForFunction(() => __lumina.logic().askItems().filter(it => (it.tags || []).length).length >= 50, null, { timeout: 60000 }); await page.waitForTimeout(400);
await page.evaluate(names => { const S = { bund: names.filter((_, i) => i % 3 === 0), night: names.filter((_, i) => i % 2 === 0), boats: names.filter((_, i) => i % 7 === 0), automobile: names.filter((_, i) => i % 5 === 0), scooter: names.filter((_, i) => i % 11 === 0), zebra: [] };
  window.lumina.match = o => { const f = (S[o.content.toLowerCase()] || []).map(x => 'Shoot/' + x); return new Promise(r => setTimeout(() => r({ scores: Object.fromEntries(f.map(x => [x, 0.5])), cut: 0.05, best: 0.5, found: f.length > 0, sure: [], kept: f.length, keep: f, unsure: [] }), 30)); };
  window.lumina.matchIndex = () => Promise.resolve({ indexed: names.length, total: names.length, running: false, model: 'stub' }); }, names);
const wait = ms => page.waitForTimeout(ms), key = async (k, ms = 200) => { await page.keyboard.press(k); await wait(ms); };
const shot = async (name, note) => { await wait(500); const card = await page.$('[data-lumina="ask-card"]'); const b = (card && await card.boundingBox()) || { x: 24, y: 24, width: 1392, height: 852 };   /* the line put away after ⏎: the whole window */ const clip = { x: Math.max(0, b.x - 24), y: Math.max(0, b.y - 24), width: Math.min(1440 - Math.max(0, b.x - 24), b.width + 48), height: Math.min(900 - Math.max(0, b.y - 24), b.height + 48 + 60) };
  await page.screenshot({ path: path.join(out, name + '.png'), clip }); await page.screenshot({ path: path.join(out, name + '-full.png') });
  const say = await page.evaluate(() => (document.querySelector('[data-lumina=ask-say]') || {}).textContent || ''), g = await page.evaluate(() => { const s = [...document.querySelectorAll('[data-lumina=ask-ghost] > span')].pop(); return s ? s.textContent : ''; });
  console.log(`${name}.png · ${note} · line “${await page.evaluate(() => (__lumina.logic().state.ask || {}).q || '')}” ghost “${g}” says “${say}”`); };
await key('Slash', 300); await page.keyboard.type('x'); await key('Backspace', 1200); await key('Escape', 300);
await key('Slash', 300); await page.keyboard.type('the bund at ni', { delay: 30 }); await shot('1-typed', 'mid-word: only what was typed, no ghost');
await page.keyboard.type('ght', { delay: 30 }); await wait(900); await shot('2-count', 'the count right of the text');
await key('Escape', 300); await page.keyboard.type('day 1 ', { delay: 30 }); await shot('3-after-who', 'after a who: nothing offered');
await key('Escape', 300); await page.keyboard.type('show zebra', { delay: 30 }); await key('Enter', 1200); await shot('4-closest-first', 'nothing looks like it: every photo, the closest first');
await key('Escape', 300); await page.keyboard.type('which of these have boats', { delay: 30 }); await key('Enter', 1500); await shot('5-question', 'a question: the best reading runs');
await key('Escape', 300); await page.keyboard.type('the bund at night', { delay: 30 }); await key('Enter', 1500); await shot('6-after-enter', 'after ⏎: the ask showing, its chips');
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true }); console.log('→ ' + out);
