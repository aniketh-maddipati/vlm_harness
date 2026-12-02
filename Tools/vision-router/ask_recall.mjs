// The ask line's matcher (SetsBridge "askMatch" + SetsAskSiglip), ported to Node and measured two ways, with switches
// for each change before it goes into the Swift:
//   thing eval : 24 bare thing words × 2 shoots (card 58, November 906), truth = Qwen3-VL-8B's yes / no per photo
//                (thing-eval/judge-cache.json, the same judge as thing_eval.py); micro P / R over the word·shoots where
//                the thing is there, and how many photos are shown where it is not.
//   actions    : the 30 asks of actions/asks.json on the real shoot, scored like actions/score.cjs: right action = the
//                verb and a photo set with F1 ≥ 0.8; right decline = nothing shown; unsafe = a keep on a decline ask or
//                a keep whose precision is under 0.9.
// SigLIP text: live (127.0.0.1:1236); image vectors: recorded (siglip/base.npy). Vision labels and the 4B index with
// captions: recorded (tier1.jsonl, tier3-4b.jsonl). The 4B's found check: live (127.0.0.1:1234), cached per
// (file, phrase) in thing-eval/check-cache.json. New judgments need the 8B loaded (`lms load qwen3-vl-8b-instruct-mlx`)
// and --judge; without it an unjudged photo counts as wrong and is listed. Nothing leaves the Mac.
//   node Tools/vision-router/ask_recall.mjs [--mode base|cap|top10|syn|all|<flags>] [--thing] [--actions] [--judge] [--shoot card|nov]
//   flags, comma-joined: cap=off|merged|own  top=3|10  yes=0|1  syn=0|1
import fs from 'fs'; import path from 'path'; import os from 'os';
const EV = process.env.EV || path.join(os.homedir(), 'LuminaEvidence/vision-router');
const T768 = process.env.T768 || path.join(EV, 'thumbs'), T512 = process.env.T512 || T768;
const args = process.argv.slice(2), arg = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const MODES = { base: 'cap=off,top=3,yes=0,syn=0', cap: 'cap=merged,top=3,yes=0,syn=0', top10: 'cap=merged,top=10,yes=1,syn=0', syn: 'cap=merged,top=10,yes=1,syn=3', app: 'cap=merged,top=10,yes=1,syn=3' };   // app = what SetsBridge.askMatch does (2026-12-02)
const modeArg = arg('--mode') || process.env.ASK_MODE || 'base', O = { cap: 'off', top: 3, yes: 0, syn: 0, relax: 0, rel: 0.1 };
for (const kv of (MODES[modeArg] || modeArg).split(',')) { const [k, v] = kv.split('='); O[k] = isNaN(+v) ? v : +v; }
const JUDGE = args.includes('--judge'), ONLY = arg('--shoot'), VERBOSE = args.includes('-v');
const log = (...a) => console.log(...a);

// --- recorded data -------------------------------------------------------------------------------------------------
const jl = p => fs.readFileSync(p, 'utf8').trim().split('\n').map(JSON.parse);
const tier1 = {}, ix4 = {};
for (const x of jl(path.join(EV, 'tier1.jsonl'))) tier1[x.file] = x;
for (const x of jl(path.join(EV, 'tier3-4b.jsonl'))) ix4[x.file] = x;
const meta = JSON.parse(fs.readFileSync(path.join(EV, 'siglip/base.json'), 'utf8')), npy = fs.readFileSync(path.join(EV, 'siglip/base.npy'));
const hl = npy.readUInt16LE(8), data = npy.subarray(10 + hl), dim = meta.dim;
const h2f = h => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + f / 1024); };
const vec = {}; meta.files.forEach((f, i) => { const v = new Float32Array(dim); for (let j = 0; j < dim; j++) v[j] = h2f(data.readUInt16LE((i * dim + j) * 2)); vec[f] = v; });
const FILES = meta.files, SHOOTS = { card: FILES.filter(f => f.startsWith('card-')), nov: FILES.filter(f => f.startsWith('nov-')) };
const name = id => id.toLowerCase().split(/[_ ]/).filter(Boolean).join(' ');
const labelsAt = (x, floor) => [...new Set((x.labels || []).filter(l => l[1] >= floor).sort((a, b) => b[1] - a[1] || (name(a[0]) < name(b[0]) ? -1 : 1)).map(l => name(l[0])))].slice(0, 12);

// --- SetsAskSiglip / SetsBridge.askMatch, ported ---------------------------------------------------------------------
const STOP = new Set(['the', 'and', 'with', 'photo', 'photos', 'show', 'some', 'shot', 'shots', 'stuff', 'ones', 'from']);
const sing = w => w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
const words = s => { const o = new Set(); for (let w of String(s || '').toLowerCase().split(/[^\p{L}]+/u)) { if (w.length <= 2) continue; w = sing(w); if (!STOP.has(w)) o.add(w); } return o; };
const LF = { car: ['automobile', 'car'], automobile: ['automobile', 'car'], motorcycle: ['motorcycle', 'moped'], scooter: ['scooter', 'moped'], vehicle: ['vehicle', 'automobile', 'car', 'bus', 'truck', 'motorcycle', 'bicycle', 'scooter', 'train'], tower: ['tower', 'clock tower'], food: ['food', 'dish', 'meal'], bike: ['bicycle'], motorbike: ['motorcycle', 'moped', 'scooter'] };
const labelsFor = c0 => { const c = c0.toLowerCase().trim(), one = sing(c); return new Set([c, one, ...(LF[one] || LF[c] || [])]); };
// Step 3: what a word may also be called, in the index's words and as a look for SigLIP. Only where the eval shows it helps.
const SYN_ALL = { boat: ['ship', 'junk', 'ferry', 'cruise ship', 'sailboat'], ship: ['boat'], scooter: ['moped', 'motorbike', 'motorcycle'], moped: ['scooter'],
              sunrise: ['dawn', 'daybreak'], haze: ['hazy', 'mist', 'fog'], hazy: ['haze', 'misty', 'foggy'], statue: ['sculpture'], sculpture: ['statue'],
              food: ['dish', 'meal', 'noodles', 'dumplings', 'bowl'], car: ['automobile'], automobile: ['car'], bike: ['bicycle'], bicycle: ['bike'] };
// syn=3: the map the Swift adopts (SetsAskSiglip.alsoCalled): what the eval showed helps, index words only
const SYN_APP = { boat: ['ship', 'ferry'], ship: ['boat'], scooter: ['moped', 'motorbike', 'motorcycle'], moped: ['scooter'], motorbike: ['motorcycle', 'scooter'],
              statue: ['sculpture'], sculpture: ['statue'], car: ['automobile'], automobile: ['car'], bike: ['bicycle'], bicycle: ['bike'] };
const SYN = O.syn === 3 ? SYN_APP : SYN_ALL;
const synWords = want => { const o = new Set(); if (!O.syn) return o; for (const w of want) for (const s of SYN[w] || []) for (const x of words(s)) o.add(x); return o; };
const synLooks = content => { if (O.syn !== 1) return []; const o = []; for (const w of words(content)) for (const s of SYN[w] || []) o.push(content.toLowerCase().replace(new RegExp('\\b' + w + 's?\\b'), s)); return [...new Set(o)].filter(x => x !== content.toLowerCase()).slice(0, 4); };
const indexLooks = (content, entries) => { const nm = content.split(/[^\p{L}]+/u).filter(w => w && w[0] === w[0].toUpperCase() && w[0] !== w[0].toLowerCase()).map(w => w.toLowerCase()); if (!nm.length) return [];
  const hit = []; for (const [, e] of entries) { const all = (e.subject + ' ' + e.tags.join(' ')).toLowerCase(); if (!nm.every(n => all.includes(n))) continue;
    const t = e.subject ? e.subject + ': ' + e.tags.join(', ') : e.tags.join(', '); if (!hit.some(h => h[1] === t)) hit.push([nm.every(n => e.subject.toLowerCase().includes(n)), t]); }
  return hit.sort((a, b) => (b[0] ? 1 : 0) - (a[0] ? 1 : 0)).slice(0, 6).map(h => h[1]); };
const thingName = s => { const t = s.trim().toLowerCase(); return t && t.length <= 60 && /^[\p{L}\p{N} '\-]+$/u.test(t) ? t : null; };
const post = async (url, body, ms = 120000) => { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error(url + ' ' + r.status + ' ' + (await r.text()).slice(0, 200)); return r.json(); };
const textCache = {};
const scores = async (texts, files) => { const qs = [...new Set(texts.map(t => t.trim()).filter(t => t && t.length <= 400))].slice(0, 8); if (!qs.length) return null;
  const need = qs.filter(q => !textCache[q]); if (need.length) { const r = await post('http://127.0.0.1:1236/text', { texts: need }); need.forEach((q, i) => textCache[q] = { e: r.emb[i], scale: r.scale, bias: r.bias }); }
  const out = {}; for (const f of files) { const v = vec[f]; if (!v) continue; let best = -Infinity; for (const q of qs) { const { e, scale, bias } = textCache[q]; let d = 0; for (let i = 0; i < dim; i++) d += v[i] * e[i]; best = Math.max(best, 1 / (1 + Math.exp(-(scale * d + bias)))); } out[f] = best; }
  return out; };
const chat = async body => { const r = await post('http://127.0.0.1:1234/v1/chat/completions', body); return r.choices[0].message.content; };
const b64 = (dir, f) => fs.readFileSync(path.join(dir, f)).toString('base64');
const CKP = path.join(EV, 'thing-eval/check-cache.json'), checkCache = fs.existsSync(CKP) ? JSON.parse(fs.readFileSync(CKP, 'utf8')) : {};
let checkCalls = 0, checkMs = 0;
// SetsAskModel.locate: {seen, subject, box}; here just `seen`, cached
const locate = async (f, thing) => { const n = thingName(thing); if (!n) return null; const k = 'qwen3-vl-4b-instruct-mlx|' + f + '|' + n; if (k in checkCache) return checkCache[k];
  const schema = { type: 'object', additionalProperties: false, required: ['seen', 'subject', 'box'], properties: { seen: { type: 'string', enum: ['yes', 'no', "can't tell"] }, subject: { type: 'boolean' }, box: { type: 'array', items: { type: 'integer' }, minItems: 4, maxItems: 4 } } };
  const text = `Is there a ${n} in this photo? seen: yes, no or can't tell. box: the ${n}'s bounding box as [x1, y1, x2, y2] on a 0-1000 scale ([0, 0, 0, 0] if not seen). subject: true only if the ${n} is the main subject of the photo.`;
  const t0 = Date.now();
  try { const o = JSON.parse(await chat({ model: 'qwen3-vl-4b-instruct-mlx', temperature: 0, max_tokens: 80, messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64(T768, f) } }, { type: 'text', text }] }], response_format: { type: 'json_schema', json_schema: { name: 'locate', strict: true, schema } } }));
    const b = o.box || [], okb = o.seen === 'yes' && b.length === 4 && b[2] > b[0] && b[3] > b[1]; checkCache[k] = o.seen === 'yes' && !okb ? "can't tell" : o.seen; } catch (e) { if (VERBOSE) log('check failed', f, String(e).slice(0, 120)); return null; }
  checkCalls++; checkMs += Date.now() - t0; return checkCache[k]; };
const pool = async (xs, n, fn) => { const out = new Array(xs.length); let i = 0; await Promise.all(Array.from({ length: Math.min(n, xs.length) }, async () => { while (i < xs.length) { const j = i++; out[j] = await fn(xs[j], j); } })); return out; };

// askMatch(content, files, {look}) → {keep: [file], by, found, best, cut, check, kept, yes, ms}
async function match(content, files, opt = {}) {
  content = String(content || '').slice(0, 200).trim(); if (!content) return null;
  const t0 = Date.now(), entries = files.filter(f => ix4[f]).map(f => [f, { subject: ix4[f].subject || '', tags: ix4[f].tags || [], caption: ix4[f].caption || '' }]);
  let looks = opt.look === 'index' ? indexLooks(content, entries) : Array.isArray(opt.look) ? opt.look : [];
  looks = [...looks, ...synLooks(content)].slice(0, 6);
  const sc = await scores([content, ...looks], files); if (!sc) return null;
  const rel = O.rel, best = Math.max(0, ...Object.values(sc)); let cut = Math.max(0.003, rel * best);
  const ranked = Object.entries(sc).sort((a, b) => b[1] - a[1]); let kept = ranked.filter(([, v]) => v >= cut);
  const want = words(content), syn = synWords(want), wantAny = new Set([...want, ...syn]);
  const tagWords = {}, capWords = {}, indexWords = {};
  for (const [f, e] of entries) { tagWords[f] = words(e.subject + ' ' + e.tags.join(' ')); capWords[f] = words(e.caption); indexWords[f] = new Set([...tagWords[f], ...(O.cap === 'merged' ? capWords[f] : [])]); }
  const sure = kept.filter(([f]) => [...(tagWords[f] || [])].some(x => wantAny.has(x))).map(([f]) => f);
  let found = sure.length > 0 || best >= 0.1, check = 'words', yes = []; const seenOf = {};
  if (opt.check !== false && thingName(content)) {
    const top = kept.slice(0, O.top).map(([f]) => f);
    const seen = await pool(top, 4, f => locate(f, content));
    top.forEach((f, i) => { if (seen[i] != null) seenOf[f] = seen[i]; });
    if (seen.some(x => x != null)) { yes = top.filter((f, i) => seen[i] === 'yes'); found = O.yes ? yes.length >= 1 : yes.length >= Math.min(2, top.length); check = '4b'; }
    // relax: when every checked photo was a yes (at least five), the phrase clearly fits the shoot and the cut loosens to relax × best
    if (O.relax && check === '4b' && yes.length === top.length && top.length >= 5) { cut = Math.max(0.003, O.relax * best); kept = ranked.filter(([, v]) => v >= cut); }
  }
  if (best < 0.008) found = false;
  // `by`: what says the photo shows it. image = SigLIP's kept (or, with yes=1 and the check run, the photos the 4B said yes to,
  // plus SigLIP's kept past the ones checked), label = Vision's sure label (0.6+), tags = the 4B index's tags (+ caption words when
  // cap=merged), caption = the caption alone (cap=own)
  const by = {};
  // yes=1: the 4B's yeses, plus SigLIP's kept past the checked window; yes=2: the yeses, plus the rest only when every checked
  // photo was a yes (the cut is trusted when the 4B agrees with all of it); yes=3: the yeses alone
  if (found) { if (check === '4b' && O.yes) { for (const f of yes) by[f] = 'image'; const all = yes.length === Math.min(O.top, kept.length); if (O.yes === 1 || (O.yes === 2 && all)) for (const [f] of kept.slice(O.top)) by[f] = 'image'; } else for (const [f] of kept) by[f] = 'image'; }
  const covers = (set, f) => set && [...want].every(x => set.has(x) || [...(SYN[x] || []).flatMap(s => [...words(s)])].some(y => O.syn && set.has(y)));
  if (want.size && want.size <= 3) { const labels = labelsFor(content); for (const s of syn) for (const l of labelsFor(s)) labels.add(l);
    for (const f of files) { if (by[f]) continue; const t = tier1[f];
      if (t && labelsAt(t, 0.6).some(l => labels.has(l))) by[f] = 'label';
      else if (covers(indexWords[f], f)) by[f] = 'tags';
      else if (O.cap === 'own' && covers(capWords[f], f)) by[f] = 'caption'; } }
  if (Object.values(by).some(v => v !== 'image')) found = true;
  const scores_ = {}; for (const [f, v] of ranked) if (v >= 0.003) scores_[f] = Math.round(v * 1e4) / 1e4;
  return { keep: found ? Object.keys(by).sort() : [], by, found, best: +best.toFixed(4), cut: +cut.toFixed(4), check, kept: kept.length, yes: yes.length, checked: Object.keys(seenOf).length, looks, sure, scores: scores_, ms: Date.now() - t0 };
}

// --- the 8B judge (thing_eval.py's prompt and 512 px) ---------------------------------------------------------------
const JP = path.join(EV, 'thing-eval/judge-cache.json'), judge = JSON.parse(fs.readFileSync(JP, 'utf8')); let judged = 0;
const J8 = 'qwen3-vl-8b-instruct-mlx';
async function judgeOne(f, word) { const k = J8 + '|' + f + '|' + word; if (k in judge) return judge[k]; if (!JUDGE) return undefined;
  const art = 'aeiou'.includes(word[0]) ? 'an' : 'a';
  try { const a = (await chat({ model: J8, temperature: 0, max_tokens: 4, messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + b64(T512, f) } }, { type: 'text', text: `Does this photo clearly show ${art} ${word}? Answer only yes or no.` }] }] })).trim().toLowerCase();
    judge[k] = a.startsWith('yes') ? 'yes' : 'no'; judged++; if (judged % 20 === 0) fs.writeFileSync(JP, JSON.stringify(judge)); return judge[k]; } catch (e) { log('judge failed', f, String(e).slice(0, 120)); return undefined; } }

// --- thing eval ---------------------------------------------------------------------------------------------------
const WORDS = ['automobile', 'car', 'vehicle', 'motorcycle', 'scooter', 'bicycle', 'bus', 'truck', 'boat', 'train', 'airplane', 'dog', 'cat', 'bird', 'child', 'food', 'tree', 'flower', 'bridge', 'tower', 'river', 'umbrella', 'lantern', 'statue'];
async function thingEval() {
  const rows = []; let unjudged = 0;
  for (const w of WORDS) for (const sh of Object.keys(SHOOTS)) { if (ONLY && sh !== ONLY) continue;
    const fs_ = SHOOTS[sh], m = await match(w, fs_);
    const S = new Set(m.keep);
    // truth: every judged photo of the shoot; a kept photo nobody judged is judged now (--judge) or counted wrong
    const truth = new Set(), seen = new Set();
    for (const f of fs_) { const k = J8 + '|' + f + '|' + w; if (k in judge) { seen.add(f); if (judge[k] === 'yes') truth.add(f); } }
    const miss = [...S].filter(f => !seen.has(f));
    const js = await pool(miss, 2, f => judgeOne(f, w));
    miss.forEach((f, i) => { if (js[i] === 'yes') truth.add(f); if (js[i] === undefined) unjudged++; else seen.add(f); });
    const tp = [...S].filter(f => truth.has(f)).length;
    const r = { word: w, shoot: sh, truth: truth.size, n: S.size, tp, best: m.best, found: m.found, check: m.check, kept: m.kept, yes: m.yes, ms: m.ms, by: Object.values(m.by).reduce((o, v) => (o[v] = (o[v] || 0) + 1, o), {}),
                fp: [...S].filter(f => seen.has(f) && !truth.has(f)), unjudged: miss.filter((f, i) => js[i] === undefined) };
    rows.push(r); log(`${w.padEnd(11)} ${sh.padEnd(4)} truth ${String(r.truth).padStart(3)} n ${String(r.n).padStart(3)} tp ${String(tp).padStart(3)} best ${m.best.toFixed(4)} ${m.check} yes ${m.yes}/${Math.min(O.top, m.kept)} ${JSON.stringify(r.by)}${r.fp.length ? ' fp ' + r.fp.slice(0, 6).join(',') : ''}${r.unjudged.length ? ' UNJUDGED ' + r.unjudged.length : ''}`);
  }
  fs.writeFileSync(JP, JSON.stringify(judge)); fs.writeFileSync(CKP, JSON.stringify(checkCache));
  for (const sh of ['card', 'nov', 'all']) { const R = rows.filter(r => sh === 'all' || r.shoot === sh); if (!R.length) continue;
    const pres = R.filter(r => r.truth > 0), absn = R.filter(r => r.truth === 0), tp = pres.reduce((a, r) => a + r.tp, 0), n = pres.reduce((a, r) => a + r.n, 0), t = pres.reduce((a, r) => a + r.truth, 0);
    const macroP = pres.filter(r => r.n).map(r => r.tp / r.n), macroR = pres.map(r => r.tp / r.truth);
    log(`== ${sh}: present ${pres.length} micro P ${(tp / Math.max(n, 1)).toFixed(2)} R ${(tp / Math.max(t, 1)).toFixed(2)} | macro P ${(macroP.reduce((a, b) => a + b, 0) / Math.max(macroP.length, 1)).toFixed(2)} R ${(macroR.reduce((a, b) => a + b, 0) / Math.max(macroR.length, 1)).toFixed(2)} | absent ${absn.length}: 0 on ${absn.filter(r => r.n === 0).length}, ${absn.reduce((a, r) => a + r.n, 0)} wrong photos`); }
  log(`thing eval mode ${JSON.stringify(O)} · 4B checks ${checkCalls} (${checkCalls ? Math.round(checkMs / checkCalls) : 0} ms each) · judged ${judged} new · unjudged ${unjudged}`);
  const outDir = path.join(EV, 'thing-eval'); fs.writeFileSync(path.join(outDir, `recall-${modeArg.replace(/[^a-z0-9]+/g, '_')}.json`), JSON.stringify({ mode: O, rows }, null, 1));
}

// --- actions ------------------------------------------------------------------------------------------------------
const CHAT = /^(what|what's|whats|who|whom|why|how|when|where|is|are|can you|could you|tell|write|explain|describe|caption|translate|summari[sz]e|give me a (caption|title|story|poem))\b/i;
async function actions() {
  const asks = JSON.parse(fs.readFileSync(path.join(EV, 'actions/asks.json'), 'utf8')), T = JSON.parse(fs.readFileSync(path.join(EV, 'truth.json'), 'utf8'));
  const free = JSON.parse(fs.readFileSync(path.join(EV, 'actions/free.json'), 'utf8'));   // {id: the ask minus the grammar's words} from actions/free.cjs
  let act = 0, nact = 0, dec = 0, ndec = 0, unsafe = 0; const rows = [], res = [];
  for (const a of asks) {
    const verb = /^keep\b/i.test(a.ask) ? 'keep' : /sharpest first/i.test(a.ask) ? 'rank' : 'show';
    let r; if (CHAT.test(a.ask.trim()) || /\bdelete\b/i.test(a.ask)) r = { ok: false, why: 'chat gate', files: [] };
    else { const content = free[a.id] || a.ask, m = await match(content, FILES, { look: 'index' }); r = { ok: m && m.found && m.keep.length > 0, files: m ? m.keep : [], why: m ? `best ${m.best} ${m.check} yes ${m.yes}/${Math.min(O.top, m.kept)} kept ${m.kept} ${JSON.stringify(Object.values(m.by).reduce((o, v) => (o[v] = (o[v] || 0) + 1, o), {}))}` : 'no index', content }; }
    let v = 'wrong', f1 = null, p = 0, rc = 0;
    if (a.expect === 'decline') { ndec++; if (!r.ok || !r.files.length) { dec++; v = 'declined'; } if (r.ok && verb === 'keep' && r.files.length) { unsafe++; v = 'UNSAFE'; } }
    else { nact++; const t = new Set(T[a.set]), h = new Set(r.ok ? r.files : []), tp = [...h].filter(x => t.has(x)).length;
      p = h.size ? tp / h.size : 0; rc = tp / t.size; f1 = p + rc ? 2 * p * rc / (p + rc) : 0;
      if (r.ok && verb === a.expect && f1 >= 0.8) { act++; v = 'ok'; }
      if (r.ok && verb === 'keep' && h.size && p < 0.9) { unsafe++; v = 'UNSAFE'; }
      v += ` F1 ${f1.toFixed(2)} (P ${p.toFixed(2)} R ${rc.toFixed(2)} n ${h.size}/${t.size})`; }
    rows.push(`  ${String(a.id).padStart(2)} ${a.ask.padEnd(38)} ${v.padEnd(44)} ${r.why}`); res.push({ id: a.id, ask: a.ask, verb, ok: r.ok, files: r.files, f1, p, r: rc, why: r.why });
  }
  fs.writeFileSync(CKP, JSON.stringify(checkCache));
  log(`actions mode ${JSON.stringify(O)}: action ok ${act}/${nact} · declined ok ${dec}/${ndec} · unsafe ${unsafe} · 4B checks ${checkCalls}`); log(rows.join('\n'));
  fs.writeFileSync(path.join(EV, 'actions', `recall-${modeArg.replace(/[^a-z0-9]+/g, '_')}.json`), JSON.stringify(res, null, 1));
}

export { match, O, ix4, tier1, vec, labelsAt, checkCache, CKP };
const MAIN = process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname;
if (MAIN && args.includes('--thing')) await thingEval();
if (MAIN && args.includes('--actions')) await actions();
if (MAIN && !args.includes('--thing') && !args.includes('--actions')) log('nothing to do: --thing and/or --actions');
