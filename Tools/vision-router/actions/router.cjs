// Asks → ask-line steps or a one-line decline, on the real shoot. The grammar (lumina-ask.js) does all the reading;
// the models only add per-photo facts to the items it reads: tags it can match, and a subject box for "<thing> sharpest first".
//   node router.cjs <lumina-ask.js> <evidence dir> <asks.json> <mode: t1 | t1+4b | t1+4b+box> [verify.json] > results.jsonl
// Never prose: every answer is the grammar's own plan (ops + report) or its refusal.
const fs = require('fs'), path = require('path');
const [askJs, ev, asksP, mode, verifyP] = process.argv.slice(2);
const A = require(path.resolve(askJs));
const jl = p => fs.readFileSync(p, 'utf8').trim().split('\n').map(JSON.parse);
// The signals of each preview set, as prefix=path pairs: VR_SIGNALS='nov=<signals.jsonl>,card=<out.jsonl>' (paths in ~/LuminaEvidence).
const sig = {};
for (const pair of (process.env.VR_SIGNALS || '').split(',').filter(Boolean)) { const [pre, p] = pair.split('='); for (const r of jl(p)) sig[pre + '-' + r.file.replace('.ARW', '.jpg')] = r; }
const t1 = jl(ev + '/tier1.jsonl'), t3 = {}; for (const r of jl(ev + '/tier3-4b.jsonl')) t3[r.file] = r;
const t8 = {}; if (mode.includes('+8b')) for (const r of jl(ev + '/tier3-8b.jsonl')) t8[r.file] = r;
const verify = verifyP ? JSON.parse(fs.readFileSync(verifyP, 'utf8')) : null;   // {tag: [files the 4B said yes to]}
// a question or a request for words is not something to do to photos: one line, no steps (AI off too)
const CHAT = /^(what|what's|whats|who|whom|why|how|when|where|is|are|can you|could you|tell|write|explain|describe|caption|translate|summari[sz]e|give me a (caption|title|story|poem))\b/i;
const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'with', 'in', 'on', 'at', 'to', 'for', 'from', 'by', 'its', 'is', 'are', 'some', 'very']);
const grams = s => { const w = s.toLowerCase().replace(/[^a-z0-9' -]/g, ' ').split(/\s+/).filter(Boolean), o = [];
  for (let n = 1; n <= 3; n++) for (let i = 0; i + n <= w.length; i++) { const g = w.slice(i, i + n); if (STOP.has(g[0]) || STOP.has(g[n - 1])) continue; o.push(g.map(sing).join(' ')); } return o; };
const sing = w => w.length > 3 && /s$/.test(w) && !/(ss|us|is)$/.test(w) ? w.replace(/(ches|shes|xes)$/, m => m.slice(0, -2)).replace(/s$/, '') : w;
// the grammar's own words: an index word it already reads (night, best, photos, sharp…) never becomes a tag
const base = A.context([{ id: 0, kind: 'photo', date: 1, tags: [], text: [] }]);
const known = g => A.parse(g + ' ', base).st.unknown.length === 0;
const items = t1.map((r, i) => {
  const s = sig[r.file], tags = new Set(r.labels.filter(([, c]) => c >= 0.3).map(([k]) => k.replace(/_/g, ' ')));
  for (const X of mode === 't1' ? [] : [t3, t8]) if (X[r.file]) for (const t of [...(X[r.file].tags || []), X[r.file].subject || '']) for (const g of grams(t)) tags.add(g);
  return { id: i, file: r.file, kind: 'photo', date: Date.UTC(2026, 10, 1) + i * 60000, sharp: s ? s.frame.sharp : null, lum: null,
           tags: [...tags], text: r.text.map(x => x.toLowerCase()) };
});
// a word on more than 30 % of the shoot says nothing about which photos; a word the grammar knows stays the grammar's
const df = {}; for (const it of items) for (const t of it.tags) df[t] = (df[t] || 0) + 1;
const drop = new Set(Object.keys(df).filter(t => df[t] > 0.3 * items.length || (mode !== 't1' && known(t))));
for (const it of items) it.tags = it.tags.filter(t => !drop.has(t));
let ctx = A.context(items);
// +sig: an embedding search (SigLIP 2) for the words the grammar can't read, Immich-style. SIG = free-text scores
// ({scores: {text: [p per file]}, files}); a text counts as seen when its best photo reaches SIGF, and the photos at
// or above max(0.003, SIGR × best) carry it as a tag for that ask only. Nothing else changes: the grammar still reads
// the ask, the gate and the 4B check before a keep still apply.
const SIG = mode.includes('+sig') ? JSON.parse(fs.readFileSync(process.env.SIG, 'utf8')) : null;
const SIGF = +(process.env.SIGF || 0.01), SIGR = +(process.env.SIGR || 0.25);
const { free } = require(path.join(__dirname, 'free.cjs'));
const sigAt = SIG ? Object.fromEntries(SIG.files.map((f, i) => [f, i])) : null;
// sharpness of the named thing: tier 1's grid inside the 4B subject box, when the 4B's subject is that thing
function boxSharp(it, tag) {
  const r = t3[it.file], s = sig[it.file]; if (!r || !s || !r.box || !(r.box[2] > r.box[0])) return null;
  if (!grams(r.subject || '').includes(tag)) return null;
  const g = s.grid, C = g.columns, R = g.rows, b = r.box.map(v => v / 1000), cells = [];
  for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) { const v = g.sharp[y * C + x], cx = (x + .5) / C, cy = (y + .5) / R;
    if (v != null && cx >= b[0] && cx <= b[2] && cy >= b[1] && cy <= b[3]) cells.push(v); }
  return cells.length ? Math.max(...cells) : null;
}
for (const a of JSON.parse(fs.readFileSync(asksP, 'utf8'))) {
  const t0 = process.hrtime.bigint();
  if (mode.includes('+gate') && CHAT.test(a.ask.trim())) { process.stdout.write(JSON.stringify({ id: a.id, ask: a.ask, ok: false, why: "can't do that on photos", report: '', unknown: [], verb: null, files: [], note: 'chat gate', ms: 0 }) + '\n'); continue; }
  let added = [], sigNote = '';
  if (SIG) { const ft = free(a.ask), sc = ft && SIG.scores[ft];
    if (sc) { const mx = Math.max(...sc), cut = Math.max(0.003, SIGR * mx), tag = ft.toLowerCase();
      if (mx >= SIGF) { for (const it of items) { const i = sigAt[it.file]; if (i != null && sc[i] >= cut && !it.tags.includes(tag)) { it.tags.push(tag); added.push(it); } } sigNote = `SigLIP "${ft}": ${added.length} (best ${mx.toFixed(3)}) · `; }
      else sigNote = `SigLIP "${ft}": nothing (best ${mx.toFixed(3)}) · `; }
    ctx = A.context(items); }
  const p = A.parse(a.ask.replace(/[’']/g, "'") + ' ', ctx), plan = A.plan(p.st, items, ctx);
  const out = { id: a.id, ask: a.ask, ok: !!plan.ok, why: plan.why || '', report: plan.report || '', unknown: p.st.unknown || [], verb: null, files: [], note: '' };
  if (plan.ok) {
    const view = plan.ops.find(o => o.op === 'view'), keep = plan.ops.find(o => o.op === 'keep'), ord = plan.ops.find(o => o.op === 'order');
    out.verb = keep ? 'keep' : ord ? 'rank' : view ? 'show' : plan.ops[0] && plan.ops[0].op;
    let ids = (keep || view || {}).ids || [];
    const tag = (p.st.scope.find(c => c.k === 'tag' && !c.not) || {}).v;
    if (verify && keep && p.st.scope.some(c => c.k === 'text' && !c.not) && !/\b(says|say|reads|read|written|sign)\b/i.test(a.ask)) { ids = []; out.ok = false; out.why = 'a word read in a photo needs "says": keep nothing'; }
    else if (verify && tag && keep) { const yes = new Set([...(verify[tag] || []), ...(verify[A.parse ? tag.replace(/s$/, '') : tag] || [])]); const before = ids.length; ids = ids.filter(i => yes.has(items[i].file)); out.note += `keep only what the 4B checked: ${ids.length} of ${before} · `; if (!ids.length) { out.ok = false; out.why = `nothing the 4B could confirm as ${tag}`; } }
    else if (false && verify && tag && verify[tag]) { const yes = new Set(verify[tag]); const before = ids.length; ids = ids.filter(i => yes.has(items[i].file)); out.note += `4B checked: ${ids.length} of ${before} · `; }
    if (mode.includes('+box') && ord && ord.by === 'sharp' && tag) {
      const named = ids.map(i => [i, boxSharp(items[i], tag)]), n = named.filter(([, v]) => v != null).length;
      ids = named.sort((x, y) => (y[1] ?? items[y[0]].sharp ?? 0) - (x[1] ?? items[x[0]].sharp ?? 0)).map(([i]) => i);
      out.note += `ranked by the ${tag} itself on ${n} of ${named.length}; the frame on the rest`;
    }
    out.files = ids.map(i => items[i].file);
  }
  out.note = sigNote + out.note; for (const it of added) it.tags.pop();
  out.ms = Number(process.hrtime.bigint() - t0) / 1e6;
  process.stdout.write(JSON.stringify(out) + '\n');
}
