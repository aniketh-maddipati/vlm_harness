#!/usr/bin/env node
// Every animation on Lumina's pages, mapped to a motion token (docs/motion/MOTION.md). Static: reads the page files, no browser.
//   node Tests/web/motion-inventory.mjs            the table (markdown) for every page file
//   node Tests/web/motion-inventory.mjs --json     the same as JSON
//   node Tests/web/motion-inventory.mjs --check    exit 1 if a page named in CHECKED has motion off the tokens
// A row: where (file:line), what moves (the data-lumina / selector), the value as written, its kind, and the token it maps to.
// Kinds: token (already var(--t*) / var(--m-*) / LuminaMotion), loop (a loading indicator, infinite), off (none / 1 ms),
// raw (a literal duration or curve: the token it should become is suggested), js (Web Animations / smooth scroll / rAF tween),
// dead (a transition the page's global kill switches off: it never runs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILES = [
  'design/handoff/lumina-skim/Lumina Skim v3.dc.html',
  'design/handoff/lumina-cull/Lumina Sets v12.dc.html',
  'design/handoff/lumina-cull/Lumina Edit v23.dc.html',
  'design/handoff/lumina-cull/lumina-canvas.js',
  'design/handoff/lumina-cull/lumina-views.js',
  'design/handoff/lumina-cull/lumina-files.js',
  'design/handoff/lumina-cull/lumina-import.js',
  'design/handoff/lumina-cull/lumina-motion.js',
];
// Pages whose motion is held to the tokens by --check (grows as each page moves onto them).
const CHECKED = (process.env.LUMINA_MOTION_CHECKED || '').split(',').filter(Boolean);

// Pages with a global transition kill (*{transition:none!important}): a transition there runs only when marked !important
const KILLS = new Set(['Lumina Skim v3.dc.html']);
const ms = s => { const m = /^([\d.]+)(m?s)$/.exec(s); return m ? (m[2] === 's' ? +m[1] * 1000 : +m[1]) : null; };
// The token a duration becomes: 120 / 180 / 240 (docs/motion/MOTION.md)
const toTok = d => d <= 150 ? 't1' : d <= 210 ? 't2' : 't3';

function context(lines, i, col) {
  const L = lines[i], before = L.slice(0, col);
  // inline style: the tag it sits in
  const tagStart = before.lastIndexOf('<');
  if (tagStart >= 0 && before.indexOf('>', tagStart) < 0) {
    const tag = L.slice(tagStart, L.indexOf('>', col) + 1 || undefined);
    const dl = /data-lumina="([^"]+)"/.exec(tag) || /data-screen-label="([^"]+)"/.exec(tag) || /data-([a-z]+)="/.exec(tag);
    return (dl ? dl[1] : tag.slice(1, tag.indexOf(' ') > 0 ? tag.indexOf(' ') : 12)) + ' (inline)';
  }
  // CSS: the selector before the nearest '{'
  const brace = before.lastIndexOf('{');
  if (brace >= 0) { const sel = before.slice(0, brace).split('}').pop().trim(); if (sel) return sel.slice(-70); }
  for (let k = i; k >= Math.max(0, i - 4); k--) { const m = /([^{}]+)\{\s*$/.exec(lines[k]); if (m && k < i) return m[1].trim().slice(-70); }
  // JS: the nearest property or method name
  const js = /([A-Za-z_$][\w$]*)\s*[:=(]\s*[^:=(]*$/.exec(before);
  return js ? js[1] + ' (js)' : '?';
}

function classify(val) {
  const v = val.trim();
  if (/^(none|unset|initial)\b/.test(v) || /\b1ms\b/.test(v) && !/\d{2,}ms/.test(v.replace('1ms', ''))) return { kind: 'off' };
  if (/infinite/.test(v)) return { kind: 'loop' };
  const durs = (v.match(/\b[\d.]+m?s\b/g) || []).map(ms).filter(x => x != null && x > 0);
  const usesTok = /var\(--(t[123]|m-[a-z]+|ease)\b/.test(v);
  if (!durs.length && usesTok) return { kind: 'token' };
  if (!durs.length) return { kind: 'other' };
  const d = durs[0], spring = /linear\(/.test(v);
  return { kind: 'raw', ms: d, to: spring ? 'release spring' : toTok(d) + (d > 260 ? ' (was ' + d + ' ms)' : '') };
}

const rows = [];
for (const rel of FILES) {
  const file = path.join(ROOT, rel); if (!fs.existsSync(file)) continue;
  const lines = fs.readFileSync(file, 'utf8').split('\n'), base = path.basename(rel);
  lines.forEach((L, i) => {
    // CSS (in <style>, inline style="", or CSS built in JS strings)
    for (const m of L.matchAll(/\b(animation|transition)(-duration|-timing-function|-name)?\s*:\s*([^;"}\n]*)/g)) {
      if (/\[style\*="$/.test(L.slice(0, m.index))) continue;   // a selector that matches an inline animation, not one
      const val = m[3].replace(/!important/, '').trim(); if (!val || /^\{\{/.test(val) && !/ms/.test(val)) { if (/\{\{/.test(val)) rows.push({ file: base, line: i + 1, what: context(lines, i, m.index), prop: m[1], val, kind: 'bound' }); continue; }
      const c = classify(val), imp = /!important/.test(m[3]);
      // Skim switches off every transition not marked !important (*{transition:none!important}): those never run
      if (KILLS.has(base) && m[1] === 'transition' && !imp && c.kind !== 'off') { rows.push({ file: base, line: i + 1, what: context(lines, i, m.index), prop: m[1] + (m[2] || ''), val: val.slice(0, 90), kind: 'dead' }); continue; }
      rows.push({ file: base, line: i + 1, what: context(lines, i, m.index), prop: m[1] + (m[2] || ''), val: val.slice(0, 90), ...c });
    }
    // animation values bound from JS ('rise 160ms ease-out')
    for (const m of L.matchAll(/'((?:fade|rise|lm[A-Z]\w*|breathe|press|cutIn|[a-z]+In|[a-z]+Out) [\d.]+m?s[^']*)'/g))
      rows.push({ file: base, line: i + 1, what: context(lines, i, m.index), prop: 'animation (js value)', val: m[1], ...classify(m[1]) });
    // Web Animations, smooth scrolls, LuminaMotion
    for (const m of L.matchAll(/\.animate\(/g)) rows.push({ file: base, line: i + 1, what: context(lines, i, m.index), prop: 'Element.animate', val: L.slice(m.index, m.index + 90).trim(), kind: /M\.|LuminaMotion|ms\(\{|easing\(|Component\.T\./.test(L) ? 'token' : 'js' });
    for (const m of L.matchAll(/behavior\s*:\s*'smooth'/g)) rows.push({ file: base, line: i + 1, what: context(lines, i, m.index), prop: 'smooth scroll', val: 'smooth', kind: 'js' });
    for (const m of L.matchAll(/\bM\.(move|enter|exit|lift|css)\(/g)) rows.push({ file: base, line: i + 1, what: context(lines, i, m.index), prop: 'LuminaMotion.' + m[1], val: L.slice(m.index, m.index + 70).trim(), kind: 'token' });
  });
}

const by = k => rows.reduce((o, r) => ((o[r[k]] = (o[r[k]] || 0) + 1), o), {});
if (process.argv.includes('--json')) console.log(JSON.stringify({ counts: by('kind'), rows }, null, 1));
else if (process.argv.includes('--check')) {
  const bad = rows.filter(r => CHECKED.includes(r.file) && (r.kind === 'raw' || r.kind === 'js'));
  for (const r of bad) console.log(`off the tokens: ${r.file}:${r.line} ${r.what} · ${r.prop}: ${r.val}`);
  console.log(bad.length ? `FAIL ${bad.length} motion declarations off the tokens` : `ok ${rows.length} rows, none off the tokens in ${CHECKED.join(', ') || '(no page checked)'}`);
  process.exitCode = bad.length ? 1 : 0;
} else table();
function table() {
const files = [...new Set(rows.map(r => r.file))];
console.log('| file | rows | token | raw | js | loop | off | bound | dead |\n|---|---|---|---|---|---|---|---|---|');
for (const f of files) { const c = rows.filter(r => r.file === f).reduce((o, r) => ((o[r.kind] = (o[r.kind] || 0) + 1), o), {}); console.log(`| ${f} | ${rows.filter(r => r.file === f).length} | ${c.token || 0} | ${c.raw || 0} | ${c.js || 0} | ${c.loop || 0} | ${c.off || 0} | ${c.bound || 0} | ${c.dead || 0} |`); }
for (const f of files) {
  console.log(`\n### ${f}\n\n| line | what | property | as written | kind | → token |\n|---|---|---|---|---|---|`);
  for (const r of rows.filter(r => r.file === f)) console.log(`| ${r.line} | ${String(r.what).replace(/\|/g, '\\|')} | ${r.prop} | \`${String(r.val).replace(/\|/g, '\\|').replace(/`/g, "'")}\` | ${r.kind} | ${r.to || (r.kind === 'token' ? '(on tokens)' : r.kind === 'loop' ? 'loop: stays, still under Reduce Motion' : '')} |`);
}
}
