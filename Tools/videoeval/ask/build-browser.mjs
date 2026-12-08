// The rules planner as one browser file: window.LuminaVideoAsk = {plan(ask, card) → program | null, setCard, version}.
//   node Tools/videoeval/ask/build-browser.mjs [--out FILE] [--check]
// No fs, no imports: rules.mjs with vlang's `phrase` (and the stop words it needs from ops.json) inlined. The page loads it
// as a plain script before support.js (the timeline worker's Reel). --check plans every eval row with the built file
// in a vm sandbox and with rules.mjs, and fails on any difference.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { homedir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const out = arg('--out', join(HERE, 'lumina-video-ask.js'));

const SPEC = JSON.parse(readFileSync(join(HERE, 'ops.json'), 'utf8'));
const vlang = readFileSync(join(HERE, 'vlang.mjs'), 'utf8');
const rules = readFileSync(join(HERE, 'rules.mjs'), 'utf8');
const grab = re => { const m = vlang.match(re); if (!m) throw new Error('vlang.mjs changed: ' + re); return m[0]; };
const phraseSrc = [grab(/^const sing = .*$/m), grab(/^export const phrase = .*$/m).replace(/^export /, '')].join('\n');
const body = rules.replace(/^import .*$/gm, '').replace(/^export (function|const)/gm, '$1');
const version = createHash('sha256').update(rules + phraseSrc + JSON.stringify(SPEC.canon.phraseStop)).digest('hex').slice(0, 12);
const src = `// Built by Tools/videoeval/ask/build-browser.mjs from rules.mjs (${version}). Do not edit: change rules.mjs and rebuild.
(function () {
'use strict';
const STOP = new Set(${JSON.stringify(SPEC.canon.phraseStop)});
${phraseSrc}
${body}
const api = { plan: (ask, card) => plan(String(ask || ''), card), setCard, version: '${version}' };
if (typeof window !== 'undefined') window.LuminaVideoAsk = api;
if (typeof globalThis !== 'undefined') globalThis.LuminaVideoAsk = api;
})();
`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, src);
console.log(JSON.stringify({ out, version, bytes: src.length }));

if (process.argv.includes('--check')) {
  const R = await import('./rules.mjs');
  const box = { window: {} }; vm.createContext(box); vm.runInContext(src, box);
  const rows = readFileSync(homedir() + '/LuminaEvidence/videoeval/ask/data.jsonl', 'utf8').trim().split('\n').map(JSON.parse);
  const extra = ['the elk shots, then the river at golden hour', 'try it with song B', 'fold into B', 'drop version a'];
  const card = { songs: ['a', 'b', 'holocene'], branches: ['main', 'a', 'b'], people: [], places: [], surface: 'timeline' };
  let bad = 0;
  for (const q of rows.map(r => r.ask)) if (JSON.stringify(box.window.LuminaVideoAsk.plan(q)) !== JSON.stringify(R.plan(q))) { bad++; console.log('differs:', q); }
  for (const q of extra) if (JSON.stringify(box.window.LuminaVideoAsk.plan(q, card)) !== JSON.stringify(R.plan(q, card))) { bad++; console.log('differs (card):', q); }
  console.log(JSON.stringify({ checked: rows.length + extra.length, differ: bad }));
  if (bad) process.exit(1);
}
