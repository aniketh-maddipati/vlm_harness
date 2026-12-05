// Keeps Qwen3-VL-4B working while a bench runs (the Debug setup when ask-see indexes): one image request at a time, until killed
// or --seconds pass. Loads nothing (the VL model must already be loaded). Prints requests done and their median time at the end.
//   node Tools/askplan/model-pick/vl-busy.mjs --image <jpg> [--seconds 600]
import fs from 'fs';
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i < 0 ? d : a[i + 1]; };
const img = 'data:image/jpeg;base64,' + fs.readFileSync(opt('--image')).toString('base64'), end = Date.now() + 1000 * +opt('--seconds', 600);
const ms = []; let stop = false; process.on('SIGTERM', () => { stop = true; }); process.on('SIGINT', () => { stop = true; });
while (!stop && Date.now() < end) { const t = Date.now();
  try { const r = await fetch('http://127.0.0.1:1234/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'qwen3-vl-4b-instruct-mlx', temperature: 0, max_tokens: 120,
    messages: [{ role: 'user', content: [{ type: 'text', text: 'List the things in this photo as short tags, comma separated.' }, { type: 'image_url', image_url: { url: img } }] }] }) }); await r.json(); ms.push(Date.now() - t); }
  catch (e) { console.error(String(e)); await new Promise(r => setTimeout(r, 1000)); } }
ms.sort((x, y) => x - y); console.log(JSON.stringify({ vlRequests: ms.length, vlMs50: ms[Math.floor(ms.length / 2)] || null }));
