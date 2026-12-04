// The Skim page's own beat finder (Component.beatsOf in Lumina Skim v3), lifted out of the page and run on a manifest.
//   node page-beats.mjs MANIFEST [PAGE] > results.jsonl
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const [man, page = fileURLToPath(new URL('../../../design/handoff/lumina-skim/Lumina Skim v3.dc.html', import.meta.url))] = process.argv.slice(2);
const html = fs.readFileSync(page, 'utf8');
const at = html.indexOf('static beatsOf(x, rate) {');
if (at < 0) throw new Error('beatsOf not found in the page');
let i = html.indexOf('{', at), depth = 0, end = i;
for (; end < html.length; end++) { if (html[end] === '{') depth++; else if (html[end] === '}' && --depth === 0) break; }
const beatsOf = new Function('x', 'rate', html.slice(i + 1, end));
for (const line of fs.readFileSync(man, 'utf8').split('\n').filter(Boolean)) {
  const m = JSON.parse(line), buf = fs.readFileSync(m.path);
  const x = new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4);
  const t0 = performance.now(), r = beatsOf(x, 22050), ms = performance.now() - t0;
  console.log(JSON.stringify({id: m.id, bpm: r.bpm, beats: r.beats, downbeats: [], ms: Math.round(ms)}));
}
