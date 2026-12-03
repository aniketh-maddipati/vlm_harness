#!/usr/bin/env node
// The owner's own asks → text-only training rows for the planner's next round (tinker-planner's weekly round). Read on the Mac,
// written to ~/LuminaEvidence, sent nowhere: a round uses them only with the owner's yes, each time.
//
// Reads SetsAskLog's records (shoots/<id>/asks.jsonl and asks.1.jsonl in each Lumina app's container, or --root <shoots dir>)
// and writes one row per labelled ask that carries a program:
//   {"ask": "…", "program": {"v":1,"do":[…]}, "label": "kept" | "good" | "bad" | "rephrase", "card"?: "…"}
//   card: the planner card the ask saw (Debug: handles, counts, words), so a training prompt carries the real shoot's world
//   kept      applied, no ⌘Z within 10 s and no rephrase (the ask and the program the owner kept)
//   bad       ⌘Z within 10 s (the program is what not to do for that ask)
//   rephrase  the first wording of an ask the owner retyped, labelled with the program they then kept
// Nothing else: no shoot, no photo handles, no file names or paths, no looks, no times. An ask that names a file or a path is
// left out whole. Asks in the held-out 300 (~/LuminaEvidence/ask-planner/data.jsonl, split "held") are left out, so the
// round's measure stays clean. Rows already in the output are not added twice.
//
//   node Tools/ask-planner/export-log.mjs                  # every Lumina container → ~/LuminaEvidence/ask-planner/log-rows/<date>.jsonl
//   node Tools/ask-planner/export-log.mjs --root <dir> --out <file> --dry-run
import fs from 'fs'; import os from 'os'; import path from 'path';

const HOME = os.homedir(), EV = path.join(HOME, 'LuminaEvidence/ask-planner');
const APPS = ['com.lumina.app', 'com.lumina.app.dev', 'com.aniketh.lumina'];
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const roots = [], dry = process.argv.includes('--dry-run');
for (let i = 2; i < process.argv.length; i++) if (process.argv[i] === '--root' && process.argv[i + 1]) roots.push(process.argv[++i]);
if (!roots.length) for (const a of APPS) roots.push(path.join(HOME, 'Library/Containers', a, 'Data/Library/Application Support/Lumina/shoots'));
const day = new Date().toISOString().slice(0, 10);
const out = arg('--out', path.join(EV, 'log-rows', day + '.jsonl'));
const heldFile = arg('--held', path.join(EV, 'data.jsonl'));

const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const held = new Set();
try { for (const l of fs.readFileSync(heldFile, 'utf8').split('\n')) { if (!l.trim()) continue; try { const r = JSON.parse(l); if (r.split === 'held' && typeof r.ask === 'string') held.add(norm(r.ask)); } catch (_) {} } }
catch (_) { console.error('no held-out list at ' + heldFile + ': refusing to export without it'); process.exit(2); }

// a file name or a path in the ask: the row is left out whole
const NAMED = /(^|[\s"'(])[\w.-]+\.(arw|cr2|cr3|nef|raf|dng|rw2|orf|jpe?g|heic|heif|png|tiff?|mov|mp4|m4v|xmp|json)\b|[~/\\][\w .-]+[/\\]|\bDSC_?\d{3,}|\bIMG_?\d{3,}|\bC\d{4}\b/i;
const program = p => { if (typeof p === 'string') { try { p = JSON.parse(p); } catch (_) { return null; } } return p && typeof p === 'object' && p.v === 1 && Array.isArray(p.do) ? p : null; };

const counts = { read: 0, labelled: 0, noProgram: 0, held: 0, named: 0, dup: 0, rows: 0 }, by = { kept: 0, good: 0, bad: 0, rephrase: 0 };
const have = new Set();
if (fs.existsSync(out)) for (const l of fs.readFileSync(out, 'utf8').split('\n')) if (l.trim()) { try { const r = JSON.parse(l); have.add(JSON.stringify([norm(r.ask), JSON.stringify(r.program), r.label])); } catch (_) {} }
const rows = [];
for (const root of roots) {
  let shoots = []; try { shoots = fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => path.join(root, d.name)); } catch (_) { continue; }
  for (const folder of shoots) for (const name of ['asks.1.jsonl', 'asks.jsonl']) {
    let text = ''; try { text = fs.readFileSync(path.join(folder, name), 'utf8'); } catch (_) { continue; }
    for (const l of text.split('\n')) {
      if (!l.trim()) continue; let r; try { r = JSON.parse(l); } catch (_) { continue; }
      counts.read++;
      if (!r || typeof r.q !== 'string' || !['kept', 'good', 'bad', 'rephrase'].includes(r.label)) continue;
      counts.labelled++;
      const p = program(r.program); if (!p) { counts.noProgram++; continue; }
      const ask = r.q.trim().slice(0, 400);
      if (held.has(norm(ask))) { counts.held++; continue; }
      if (NAMED.test(ask)) { counts.named++; continue; }
      const k = JSON.stringify([norm(ask), JSON.stringify(p), r.label]);
      if (have.has(k)) { counts.dup++; continue; }
      const row = { ask, program: p, label: r.label }; if (typeof r.card === 'string' && r.card && !NAMED.test(r.card)) row.card = r.card.slice(0, 6000);
      have.add(k); rows.push(row); by[r.label]++;
    }
  }
}
counts.rows = rows.length;
if (!dry && rows.length) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.appendFileSync(out, rows.map(r => JSON.stringify(r)).join('\n') + '\n'); }
console.log(JSON.stringify(Object.assign(counts, { by, out: dry ? null : out })));
console.log(dry ? 'dry run: nothing written' : rows.length ? rows.length + ' rows → ' + out + ' (sent nowhere; a training round uses them only with the owner\'s yes)' : 'no new rows');
