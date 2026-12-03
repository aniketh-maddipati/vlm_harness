// Owner 2026-12-03: "i dont like the queries translating into the ideal for the agent. i want to see what i wrote". After ⏎ the line keeps
// the text as typed (no canonical rewrite such as `show “statue” · 3 photos`), and what Lumina did is a short quiet note after it ("3 · shown",
// "none"); the undo history names the ask in the owner's words; Debug keeps the parsed program out of the line. Screenshots of the line after
// ⏎ go to ~/LuminaEvidence/ask-line/said (SAID_TAG names them: before / after).
//   node Tests/web/ask-said.mjs
import fs from 'fs'; import os from 'os'; import path from 'path';
import { askSetup } from './ask-lib.mjs';
const { ok, start, finish } = await askSetup('ask-said.mjs', 240);
const rel = i => 'Shoot/DSC0' + (1001 + i) + '.ARW';
const prep = b => { b.siglip = {}; b.tags = {}; for (let i = 0; i < 9; i++) { b.siglip[rel(i)] = { statue: i < 3 ? 0.6 : 0.001, statues: i < 3 ? 0.6 : 0.001, 'fox statue': i < 3 ? 0.6 : 0.001, bund: i >= 5 ? 0.6 : 0.001, night: i >= 5 ? 0.6 : 0.001 }; b.tags[rel(i)] = { labels: ['statue', 'bund', 'street'], faces: 0, text: [] }; } };
const out = path.join(os.homedir(), 'LuminaEvidence', 'ask-line', 'said'); fs.mkdirSync(out, { recursive: true });
const tag = process.env.SAID_TAG || 'after';
const { ctx, page, st, L, key, type, wait } = await start(true, { prep });
await wait(1200);
const line = () => L(() => { const i = document.querySelector('[data-lumina="ask"]'), a = (__lumina.logic().state.ask) || {}, say = document.querySelector('[data-lumina="ask-say"]');
  const vis = i ? (i.value || i.placeholder) : '', said = i && i.dataset ? i.dataset.said || '' : '', d = a.done || {};
  return { value: i ? i.value : null, ph: i ? i.placeholder : null, said, vis, note: d.note || null, report: d.report || null, say: say ? say.textContent : null, undo: (__lumina.logic().state.undo || []).map(u => u.label || u.lab || u.l || '').slice(-1)[0] || '' }; });
const shot = async nm => { const el = await page.$('[data-lumina="ask-dock"]'); const p = path.join(out, tag + '-' + nm + '.png'); if (el) await el.screenshot({ path: p }); else await page.screenshot({ path: p }); return p; };
const asks = [['statues', 'show me the statues please'], ['fox', 'the fox statue'], ['none', 'the zebras']];
for (const [nm, q] of asks) {
  await key('Slash', 300); await type(q); await key('Enter', 1500);
  const s = await line(); console.log(tag, nm, JSON.stringify(s)); console.log('  png', await shot(nm));
  if (tag === 'after') {
    ok(s.vis === q && (s.said === '1' || s.value === q), `"${q}": the line still shows what was typed after ⏎`, s);
    ok(!/[“”]|\bphotos?\b|^show\b/.test(s.note || ''), `"${q}": the note is short words, no restating (${s.note})`, s);
    ok(!/[“”]|looks like/.test(s.say || ''), `"${q}": what shows after the text quotes nothing back (${s.say})`, s);
    ok(s.undo === 'ask · ' + q || nm === 'none', `"${q}": the undo history names it as typed`, s.undo);
  }
  await key('Escape', 200); await key('Escape', 200); await key('Escape', 300);
}
await ctx.close();
await finish();
