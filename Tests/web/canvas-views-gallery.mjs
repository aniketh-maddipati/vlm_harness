// The canvas views on a real shoot, for the owner to pick from: ~40 view specs (layout × group × order × overlays, docs/ask-canvas/VIEWS.md)
// rendered on Sort through LuminaViews.renderView, one screenshot each, then esc (the view must go in one press), and a contact sheet.
// Phrases go through the rule table (LuminaViews.fromText), the path the ask line takes with no model. Evidence only: the photos never
// leave ~/LuminaEvidence and nothing here goes in the repo.
//   node Tests/web/canvas-views-gallery.mjs <shoot dir of ARWs> [out dir] [faces.json]
//     default out: ~/LuminaEvidence/canvas-views/gallery; faces.json {file: faces} stands in for the Mac's face count (SetsTags), which
//     the Node bridge has not got (without it person views say "faces not read")
// Not a suite (it needs a real shoot).
import fs from 'fs'; import os from 'os'; import path from 'path'; import { pw, open, deadline, Bridge } from './lib.mjs';

deadline('canvas-views-gallery.mjs', 900);
const shoot = process.argv[2] || process.env.CV_SHOOT;
// web_suites runs every Tests/web/*.mjs with no arguments: with no shoot asked for, the gallery skips (exit 0), it is never a gate
if (!shoot) { console.log('SKIP canvas-views-gallery: no shoot given (node Tests/web/canvas-views-gallery.mjs <shoot dir> [out] [faces.json], or CV_SHOOT=<dir>)'); process.exit(0); }
if (!fs.existsSync(shoot)) { console.error('no such shoot: ' + shoot); process.exit(2); }
const out = process.argv[3] || path.join(os.homedir(), 'LuminaEvidence/canvas-views/gallery'); fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) if (/\.png$|\.json$/.test(f)) fs.rmSync(path.join(out, f));
const facesFile = process.argv[4] || [path.join(os.homedir(), 'LuminaEvidence/canvas-views/mehendi-tags.json'), path.join(os.homedir(), 'LuminaEvidence/canvas-views/mehendi-faces.json')].find(f => fs.existsSync(f));
// CV_ONLY=04,05,… (numbers or names) renders just those, CV_H=<px> a taller window, CV_ZOOM=<n> smaller tiles (a whole sorted view: CV_H=3200 CV_ZOOM=3), no contact sheet
const ONLY = process.env.CV_ONLY ? new Set(process.env.CV_ONLY.split(',').map(x => x.trim()).filter(Boolean)) : null;
const W = 1440, H = +process.env.CV_H || 900, browser = await pw.chromium.launch(), bridge = new Bridge();
const files = fs.readdirSync(shoot).filter(f => /\.arw$/i.test(f) && !f.startsWith('._')).sort();
if (facesFile && fs.existsSync(facesFile)) { const F = JSON.parse(fs.readFileSync(facesFile, 'utf8')), base = path.basename(shoot); bridge.tags = {};
  // {file: faces} or {file: {faces, labels}} (Vision's face rectangles and scene labels, as SetsTags gives them)
  for (const f of files) if (F[f] != null) { const o = typeof F[f] === 'number' ? { faces: F[f], labels: [] } : F[f]; bridge.tags[base + '/' + f] = { labels: o.faces > 0 ? [...new Set(o.labels.concat(['people']))] : o.labels, faces: o.faces, text: [] }; } }
const { page, errors } = await open(browser, bridge, { ask: true, size: [W, H] });
page.setDefaultTimeout(+process.env.CV_TIMEOUT || 30000);
await page.evaluate(() => { window.LUMINA_VIEWS_ALL = true; });   // every view, shipped or not (the dev flag: the build ships only the two sorts, VIEWS.md "What ships")   // CV_TIMEOUT=<ms>: at background priority on a busy Mac a screenshot can wait
bridge.pending = shoot; await page.evaluate(() => __lumina.openFolder());
await page.waitForFunction(n => { const l = __lumina.logic(); return l.real && l.real.length === n && !l.state.realLoad; }, files.length, { timeout: 240000 });
await page.evaluate(() => { const l = __lumina.logic(); l.setView('cull'); l.setState({ tour: null }); });
const L = (f, a) => page.evaluate(f, a), wait = ms => page.waitForTimeout(ms);
// let the page measure (sharpness, clipping) and read tags before the first view
await page.waitForFunction(() => { const l = __lumina.logic(); return l.data.order.filter(id => l.data.byId[id].sharp != null).length >= l.data.order.length * 0.9; }, null, { timeout: 240000 }).catch(() => console.log('  (not every photo measured yet)'));
await wait(3000);
// CV_ZOOM=<n>: the grid's − key n times first (smaller tiles: a whole sorted view in one tall picture)
for (let z = 0; z < (+process.env.CV_ZOOM || 0); z++) { await page.keyboard.press('Minus'); await wait(250); }
const D = await L(() => { const l = __lumina.logic(), G = Object.values(l.data.G), B = l.data.byId; return { order: l.data.order.slice(), stacks: G.filter(g => g.frames.length > 1).sort((a, b) => b.frames.length - a.frames.length).map(g => g.frames.map(f => f.id)),
  faces: Object.fromEntries((l.askItems() || []).map(a => [a.id, a.faces])), name: Object.fromEntries(l.data.order.map(id => [id, B[id].file])) }; });
console.log(files.length + ' photos · ' + D.stacks.length + ' stacks · faces read on ' + Object.values(D.faces).filter(v => v != null).length);
const four = D.order.filter((_, i) => i % 23 === 5).slice(0, 4), big = D.stacks[0] || four, people = D.order.filter(id => (D.faces[id] || 0) >= 2).slice(0, 4);

// the permutations: [name, spec | phrase, selection?]
const V = [
  // the brief's three, as the line reads them (no model)
  ['which-is-sharpest', 'which is sharpest?', big],
  ['every-aunt', 'did I get every aunt?'],
  ['whats-blown', "what's blown?"],
  // sorts into sections (owner 2026-12-04): non-destructive, a divider per section with its count and time span, the time axis broken per section, the rest set aside (folded)
  ['sort-by-how-sharp', 'sort these by how sharp', D.order.slice(0, 60)],
  ['people-details-venue', 'people vs details vs venue'],
  ['best-of-each-moment', 'best of each moment side by side'],
  ['blown-vs-the-rest', 'blown vs the rest'],
  ['sections-focus-all', { v: 1, layout: 'clusters', on: 'all', group: 'focus', order: 'sharpness', overlays: ['count'] }],
  ['sections-person-then-focus', { v: 1, layout: 'clusters', on: 'all', group: 'person', sub: 'focus', overlays: ['count'] }],
  ['sections-hour-best-2', { v: 1, layout: 'clusters', on: 'all', group: 'hour', order: 'score', per: 2, overlays: ['count', 'why'] }],
  ['sections-subject-peaks', { v: 1, layout: 'clusters', on: 'all', group: 'subject', overlays: ['count', 'peaks'] }],
  // compare 2–4
  ['compare-2-sharp-peaks', { v: 1, layout: 'compare', on: { ids: big }, n: 2, order: 'sharpness', overlays: ['peaks', 'why'] }],
  ['compare-3-score-flaws', { v: 1, layout: 'compare', on: { ids: four }, n: 3, order: 'score', overlays: ['why', 'flaws'] }],
  ['compare-4-clipping', { v: 1, layout: 'compare', on: { ids: four }, overlays: ['clipping', 'why'] }],
  ['compare-4-histogram', { v: 1, layout: 'compare', on: { ids: four }, order: 'sharpness', overlays: ['histogram', 'why'] }],
  ['compare-faces', { v: 1, layout: 'compare', on: 'all', only: 'people', order: 'faces', overlays: ['why'] }],
  // grid
  ['grid-blown-clipping', { v: 1, layout: 'grid', on: 'all', only: 'blown', order: 'clipped', overlays: ['clipping', 'why'] }],
  ['grid-sharpest-24-peaks', { v: 1, layout: 'grid', on: 'all', order: 'sharpness', n: 24, overlays: ['peaks', 'why'] }],
  ['grid-softest-peaks', { v: 1, layout: 'grid', on: 'all', order: 'sharpness', dir: 'asc', n: 24, overlays: ['peaks', 'why'] }],
  ['grid-faces-first', { v: 1, layout: 'grid', on: 'all', order: 'faces', n: 24, overlays: ['why'] }],
  ['grid-best-score', { v: 1, layout: 'grid', on: 'all', order: 'score', n: 24, overlays: ['why', 'flaws'] }],
  ['grid-histograms', { v: 1, layout: 'grid', on: 'all', n: 24, overlays: ['histogram'] }],
  ['grid-clipping-all', { v: 1, layout: 'grid', on: 'all', order: 'clipped', n: 24, overlays: ['clipping'] }],
  ['grid-stacked-time', { v: 1, layout: 'grid', on: 'all', only: 'stacked', overlays: ['why'] }],
  ['grid-people-caption', { v: 1, layout: 'grid', on: 'all', only: 'people', order: 'score', overlays: ['caption', 'why'], caption: 'everyone in frame, best first' }],
  // clusters
  ['clusters-person-count', { v: 1, layout: 'clusters', on: 'all', group: 'person', overlays: ['count'] }],
  ['clusters-person-score-why', { v: 1, layout: 'clusters', on: 'all', group: 'person', order: 'score', overlays: ['count', 'why'] }],
  ['clusters-lens', { v: 1, layout: 'clusters', on: 'all', group: 'lens', overlays: ['count'] }],
  ['clusters-hour-sharp', { v: 1, layout: 'clusters', on: 'all', group: 'hour', order: 'sharpness', overlays: ['count', 'why'] }],
  ['clusters-moment', { v: 1, layout: 'clusters', on: 'all', group: 'moment', overlays: ['count'] }],
  ['clusters-burst-peaks', { v: 1, layout: 'clusters', on: 'all', group: 'burst', order: 'sharpness', overlays: ['count', 'peaks'] }],
  ['clusters-place', { v: 1, layout: 'clusters', on: 'all', group: 'place', overlays: ['count'] }],
  ['clusters-blown-by-hour', { v: 1, layout: 'clusters', on: 'all', only: 'blown', group: 'hour', order: 'clipped', overlays: ['count', 'clipping'] }],
  ['sections-named', { v: 1, layout: 'grid', sections: [{ name: 'for the album', ids: D.order.slice(0, 6) }, { name: 'maybe', ids: D.order.slice(40, 46) }, { name: 'family', ids: people.length ? people : D.order.slice(80, 84) }], overlays: ['why'] }],
  // pairs, timeline
  ['pairs-bursts', { v: 1, layout: 'pairs', on: 'all', group: 'burst', overlays: ['why'] }],
  ['pairs-bursts-peaks', { v: 1, layout: 'pairs', on: 'all', group: 'burst', overlays: ['peaks', 'why'] }],
  ['pairs-moments', { v: 1, layout: 'pairs', on: 'all', group: 'moment', overlays: ['why', 'flaws'] }],
  ['timeline-hour', { v: 1, layout: 'timeline', on: 'all', group: 'hour', overlays: ['count'] }],
  ['timeline-moment', { v: 1, layout: 'timeline', on: 'all', group: 'moment', overlays: ['count'] }],
  // the one-at-a-time views
  ['strip-sharpest-8', { v: 1, layout: 'strip', on: 'all', order: 'sharpness', n: 8 }],
  ['big-filmstrip', { v: 1, layout: 'big', on: { ids: big } }],
  // phrases through the rule table
  ['say-side-by-side-these', 'these side by side with histograms', four],
  ['say-by-lens', 'show them by lens'],
  ['say-timeline', 'how the day went'],
  ['say-pairs', 'the retakes side by side'],
  ['say-eyes-shut', 'any eyes shut?'],
  ['say-soft', "what's soft?"],
  ['say-peaks', 'show focus peaks'],
  // the nearest valid view: a broken spec still draws something sensible, and says what it changed
  ['fallback-compare-9', { v: 1, layout: 'compare', on: 'all', n: 9, group: 'lens', overlays: ['peaks'] }],
  ['fallback-unknown', { v: 1, layout: 'mosaic', order: 'vibes', overlays: ['sparkles', 'clipping'], on: 'all' }],
];

const rows = [];
let i = 0;
for (const [name, what, sel] of V) {
  i++; const nn = String(i).padStart(2, '0'); if (ONLY && !ONLY.has(nn) && !ONLY.has(name)) continue;
  await L(() => { const l = __lumina.logic(); if (l.state.tv) l.tvClose(true); if (l.vwEsc) l.vwEsc(); if (l.elEsc) l.elEsc(); try { window.luminaCanvas.reset(); } catch (_) {} l.setState({ sel: {}, ov: null }); }); await wait(400);
  if (sel && sel.length) await L(ids => { const l = __lumina.logic(); l.setState({ sel: Object.fromEntries(ids.map(id => [id, true])), cur: l.cellIdOf(ids[0]) || ids[0] }); }, sel);
  const r = await L(([what]) => { const LV = window.LuminaViews, l = __lumina.logic();
    let spec = what, via = 'spec'; if (typeof what === 'string') { const W = l.vwWorld(), f = LV.fromText(what, { these: W.these, last: null }); via = 'phrase'; if (!f) return { via, none: true }; if (f.ask) return { via, ask: f.ask }; spec = f.spec; }
    const n = LV.nearest(spec), res = LV.renderView(spec); return { via, spec: n.spec, fixed: n.fixed, ok: !!(res && res.ok), say: res && (res.said && res.said[0] || res.why) }; }, [what]);
  const heavy = r.spec && (r.spec.overlays || []).some(o => ['peaks', 'clipping', 'histogram'].includes(o));
  await wait(1200);
  if (heavy) await page.waitForFunction(() => { const k = [...document.querySelectorAll('[data-lumina="vw-photo"]')].filter(x => x.style.visibility !== 'hidden'); return k.length && k.every(x => x.dataset.measured); }, null, { timeout: 12000 }).catch(() => {});
  await wait(500);
  const st = await L(() => { const l = __lumina.logic(), c = window.luminaCanvas.current(); return { bands: c && c.bands ? c.bands.length : 0, tv: !!l.state.tv, els: (l.state.els || []).map(e => e.kind), drawn: document.querySelectorAll('[data-lumina="vw-photo"]').length, measured: document.querySelectorAll('[data-lumina="vw-photo"][data-measured]').length }; });
  const file = nn + '-' + name + '.png'; await page.screenshot({ path: path.join(out, file) });
  // esc: the view goes in one press
  await L(() => document.activeElement && document.activeElement.blur()); await page.keyboard.press('Escape'); await wait(450);
  const back = await L(() => { const l = __lumina.logic(), c = window.luminaCanvas.current(); return !l.state.tv && !(l.state.els || []).some(e => String(e.id).startsWith('vw-')) && !(c && c.label && /^view · /.test(c.label)); });
  rows.push({ n: nn, name, via: r.via, spec: r.spec || null, fixed: r.fixed || [], ok: r.ok, say: r.say || r.ask || (r.none ? 'no view read' : ''), ...st, escBack: back, file });
  console.log(nn + ' ' + name.padEnd(28) + (r.ok ? 'ok ' : '-- ') + (back ? 'esc ok  ' : 'ESC LEFT ') + (r.say || r.ask || (r.none ? 'no view read' : '')).slice(0, 90) + (r.fixed && r.fixed.length ? '  [' + r.fixed.join('; ') + ']' : ''));
}
if (ONLY) { console.log(rows.length + ' views · ' + rows.map(r => path.join(out, r.file)).join('\n  ')); await browser.close(); process.exit(0); }
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ shoot: path.basename(shoot), photos: files.length, at: new Date().toISOString(), rows, errors }, null, 1));
// the contact sheet: 5 across, each with its number, name and the line's reply, drawn by the browser (this ffmpeg has no text)
const cell = r => `<figure><img src="${r.file}"><figcaption><b>${r.n} ${r.name}</b><br>${String(r.say || '').replace(/[<>&]/g, '')}</figcaption></figure>`;
fs.writeFileSync(path.join(out, '.sheet.html'), `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:8px;background:#0c0c0c;font:13px -apple-system,Helvetica,sans-serif;color:#EFECE6;display:grid;grid-template-columns:repeat(5,1fr);gap:8px}
figure{margin:0;background:#1a1918;border-radius:6px;overflow:hidden}img{width:100%;display:block}figcaption{padding:6px 8px 8px;line-height:17px;color:#B8B3AA}b{color:#EFECE6}</style>${rows.map(cell).join('')}`);
const sc = await browser.newContext({ viewport: { width: 2400, height: 900 } }), sp = await sc.newPage();
await sp.goto('file://' + path.join(out, '.sheet.html')); await sp.waitForTimeout(1500);
await sp.screenshot({ path: path.join(out, 'contact-sheet.png'), fullPage: true }); await sc.close(); fs.rmSync(path.join(out, '.sheet.html'));
const okN = rows.filter(r => r.ok).length, escN = rows.filter(r => r.escBack).length;
console.log(`${okN} / ${rows.length} drawn · esc back in one press ${escN} / ${rows.length} · page errors ${errors.length}` + (errors.length ? '\n  ' + errors.slice(0, 5).join('\n  ') : ''));
console.log('contact sheet: ' + path.join(out, 'contact-sheet.png'));
await browser.close(); process.exit(0);
