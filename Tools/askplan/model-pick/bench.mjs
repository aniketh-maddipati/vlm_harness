// P2 model pick (2026-12-04): the Stills ask line's planner, scored per model with ask-reason's own prompt, schema and scorer.
// Measures only: never loads or unloads a model (run `lms ps` / `lms load` by hand, one candidate at a time), never touches the page.
//
//   node Tools/askplan/model-pick/bench.mjs --src <dir with one.mjs, signals.mjs, reason-eval.mjs> --model <id>
//        [--runner program|gloss] [--set dev|held|attr] [--passes 2] [--tag vl-loaded] [--out ~/LuminaEvidence/model-pick/runs]
//
// dev  = reason-eval.mjs CASES (35 asks ask-reason scored the 4B on), on shanghai-copy's items.
// held = loose-eval's attr items with split "held" (16 asks; their shoot's items; follow-ups carry the earlier turns as LAST).
// attr = every loose-eval attr item (48), held and dev, reported apart.
// Per ask: the leading step's signal and direction, the form (order / band / top), an extra "top" nobody asked for, nothing
// (no step), the reply line (computed by signals.run from the steps, compared with the reply of the expected program), and
// latency streamed: first token, model done, settled (model done + the local run that draws the canvas).
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import { execFile } from 'child_process';

const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i < 0 ? d : a[i + 1]; };
const SRC = path.resolve(opt('--src', os.homedir() + '/LuminaEvidence/model-pick/src'));
const MODEL = opt('--model'), RUNNER = opt('--runner', 'program'), SET = opt('--set', 'dev'), PASSES = +opt('--passes', 2), TAG = opt('--tag', '');
const NOTHINK = a.includes('--no-think');
// --variant compact (what it would take, measured not shipped): no "say" string (the reply is computed anyway), and "top" only when
// the ask names a count; everything else as ask-reason's prompt
const VARIANT = opt('--variant', '');
const GLOSS_ALWAYS = a.includes('--gloss-always'); // latency: the gloss call on every ask, even where the table reads it (the table still wins) // Qwen3 hybrid models: "/no_think" appended to the user turn (said in the run's name)
const URL = opt('--url', 'http://127.0.0.1:1234/v1/chat/completions');
const OUT = opt('--out', os.homedir() + '/LuminaEvidence/model-pick/runs');
const ITEMS = opt('--items', os.homedir() + '/LuminaEvidence/ask-reason/items');
const LOOSE = opt('--loose', os.homedir() + '/LuminaEvidence/ask-loose/items.jsonl');
if (!MODEL) { console.error('--model required'); process.exit(2); }

const imp = f => import(pathToFileURL(path.join(SRC, f)).href);
const { prompt, SCHEMA, toSteps, GLOSS_SCHEMA, GLOSS_SYSTEM } = await imp('one.mjs');
const { run, read } = await imp('signals.mjs');
const { CASES, score } = await imp('reason-eval.mjs');
const items = { shanghai: JSON.parse(fs.readFileSync(ITEMS + '/shanghai-copy.items.json')), mehendi: JSON.parse(fs.readFileSync(ITEMS + '/mehendi-copy.items.json')) };

// loose-eval's attribute keys → the catalogue's; "none" = no measure yet: the honest signal(s) accepted (tilt, busy, worth) or a
// visible order on a sensible proxy, never nothing. Blown highlights have no signal of their own: light high is accepted.
const KMAP = { noise: ['grain', 'iso'], bright: ['light'], warm: ['warm'], fl: ['focal'], close: ['close', 'focal'], sharp: ['sharp'], white: ['light'], colour: ['colour'], faces: ['faces'], fnum: ['aperture'] };
const NONE = { 'the tilted ones': [['tilt', 1]], 'crooked horizon ones': [['tilt', 1]], 'the busy cluttered ones': [['busy', 1]], 'calm minimal ones': [['busy', -1]],
  "the ones i'd regret deleting": [['worth', 1], ['stars', 1]], 'the boring ones': [['worth', -1], ['colour', -1]] };
function cases() {
  if (SET === 'dev') return CASES.map(c => ({ id: 'dev:' + c[0], shoot: 'shanghai', ask: c[0], turns: [], want: { sigs: [c[1]], dir: c[2], form: c[3] }, c, split: 'dev' }));
  const L = fs.readFileSync(LOOSE, 'utf8').trim().split('\n').map(l => JSON.parse(l)).filter(i => i.src === 'attr' && (SET === 'attr' || i.split === 'held'));
  const out = [];
  for (const it of L) it.turns.forEach((t, k) => { const e = t.exp.sig;
    const want = e.k === 'none' ? { none: NONE[t.q] || [] } : { sigs: KMAP[e.k], dir: e.dir === 'hi' ? 1 : -1, form: e.mode === 'filter' ? 'band' : 'order' };
    out.push({ id: it.id + (it.turns.length > 1 ? '#' + (k + 1) : ''), shoot: it.shoot, ask: t.q, turns: it.turns.slice(0, k).map(x => x.q), want, split: it.split, family: it.family }); });
  return out;
}
const lead = st => st.find(s => s.op === 'order' && !s.within) || st.find(s => s.op === 'order') || st.find(s => s.op === 'where') || null;
const formOf = st => st.some(s => s.op === 'top') ? 'top' : st.some(s => s.op === 'order' && !s.within) ? 'order' : st.some(s => s.op === 'where') ? 'band' : 'none';
function judge(c, steps) {
  if (c.c) return score(c.c, steps); // dev: ask-reason's own scorer, unchanged
  const L = steps && lead(steps); if (!L) return { sig: false, dir: false, form: false, none: true, extra: false };
  if (c.want.none) { const ok = c.want.none.some(([s, d]) => L.sig === s && L.dir === d); return { sig: ok || c.want.none.some(([s]) => L.sig === s), dir: ok, form: true, none: false, extra: steps.some(s => s.op === 'top') }; }
  const sig = c.want.sigs.includes(L.sig), f = formOf(steps);
  return { sig, dir: sig && L.dir === c.want.dir, form: c.want.form === 'band' ? f === 'band' : f === 'order' || f === 'top', none: false, extra: f === 'top' && !/\b(\d+|one)\b/.test(c.ask) };
}
// the expected program, run through the same signals.run: its reply is "the reply line right"
function wantReply(c, its) {
  if (c.c) { const r = read(c.ask); if (r) { const s = score(c.c, r.steps); if (s.dir && s.form) return run({ steps: r.steps.map(x => ({ ...x })) }, its); } }
  if (!c.want || !c.want.sigs) return null;
  const sig = c.want.sigs[0], st = c.want.form === 'band' ? [{ op: 'where', sig, dir: c.want.dir }, { op: 'order', sig, dir: c.want.dir, within: true }] : [{ op: 'order', sig, dir: c.want.dir }];
  if (c.want.form === 'top') st.push({ op: 'top', n: +((c.ask.match(/\d+/) || [1])[0]) });
  return run({ steps: st }, its);
}
// the reply line, less its first part (the words, which the table says as typed and the model as the catalogue's): count · range
const tail = r => String(r || '').split(' · ').slice(1).join(' · ');
const replyOk = (o, w) => !!(w && o.reply && o.ids && !/^none\b/.test(o.reply) && o.ids.slice(0, 10).join() === w.ids.slice(0, 10).join() && tail(o.reply) === tail(w.reply));

async function stream(body) {
  const t0 = performance.now(); let ttft = null, txt = '', usage = null;
  const r = await fetch(URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, model: MODEL, temperature: 0, stream: true, stream_options: { include_usage: true } }) });
  if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 300));
  const dec = new TextDecoder(); let buf = '';
  for await (const ch of r.body) { buf += dec.decode(ch, { stream: true }); let i;
    while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue; const d = line.slice(5).trim(); if (d === '[DONE]') continue;
      const j = JSON.parse(d); if (j.usage) usage = j.usage; const piece = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
      if (piece) { if (ttft == null) ttft = performance.now() - t0; txt += piece; } } }
  return { txt, ttft, done: performance.now() - t0, usage };
}
const SCHEMA_C = JSON.parse(JSON.stringify(SCHEMA)); delete SCHEMA_C.schema.properties.say; SCHEMA_C.schema.required = ['steps'];
const compact = m => VARIANT !== 'compact' ? m : m.map((x, i) => i ? x : { ...x, content: x.content.replace(/say: under 12 words, plain, what you did\.?/, 'Use top only when the ask names a count (a number, "the one", "the best 3"); never add it otherwise.') });
const nt = m => NOTHINK ? m.map((x, i) => i === m.length - 1 ? { ...x, content: x.content + ' /no_think' } : x) : m;
const strip = s => s.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
async function one(c) {
  const its = items[c.shoot]; const t0 = performance.now();
  if (RUNNER === 'program') {
    const s = await stream({ messages: nt(compact(prompt(c.ask, its, c.turns))), max_tokens: 160, response_format: { type: 'json_schema', json_schema: VARIANT === 'compact' ? SCHEMA_C : SCHEMA } });
    let ans = null, steps = null, reply = null, ids = null; try { ans = JSON.parse(strip(s.txt)); steps = toSteps(ans); } catch { steps = []; }
    const sig = steps.filter(x => x.op === 'where' || x.op === 'order' || x.op === 'top');
    if (sig.length && !steps.some(x => x.op === 'ask' || x.op === 'match')) { const R = run({ steps: sig.map(x => ({ ...x })) }, its); reply = R.reply; ids = R.ids; } else reply = ans ? ans.say : null;
    return { steps, ans, reply, ids, ttft: s.ttft, done: s.done, settled: performance.now() - t0, out: s.usage && s.usage.completion_tokens, inTok: s.usage && s.usage.prompt_tokens };
  }
  // gloss: the local table first; the model only when the table can't read the ask (ask-reason's Debug design)
  const r0 = GLOSS_ALWAYS ? null : read(c.ask); if (r0) { const R = run({ steps: r0.steps.map(x => ({ ...x })) }, its); return { steps: r0.steps, reply: R.reply, ids: R.ids, ttft: 0, done: 0, settled: performance.now() - t0, local: true }; }
  const s = await stream({ max_tokens: 80, response_format: { type: 'json_schema', json_schema: GLOSS_SCHEMA }, messages: nt([{ role: 'system', content: GLOSS_SYSTEM }, { role: 'user', content: 'ASK: "' + c.ask + '"' }]) });
  let g = { terms: [] }; try { g = JSON.parse(strip(s.txt)); } catch {}
  const learned = (g.terms || []).filter(x => x.word && x.word.length >= 3 && c.ask.toLowerCase().includes(x.word.toLowerCase().replace(/(iest|est|ier|er)$/, '')) && !read(x.word)).map(x => ({ word: x.word, sig: x.sig, dir: x.dir === 'high' ? 1 : -1 }));
  const r = read(c.ask, learned);
  const R = r ? run({ steps: r.steps.map(x => ({ ...x })) }, its) : null;
  return { steps: r ? r.steps : [], learned, reply: R ? R.reply : null, ids: R ? R.ids : null, ttft: s.ttft, done: s.done, settled: performance.now() - t0, out: s.usage && s.usage.completion_tokens };
}

// what else LM Studio is doing: `lms ps --json` every 300 ms; a call is "quiet" when no other model was busy during it
const busy = []; let polling = true;
(async () => { while (polling) { const t = Date.now(); await new Promise(res => execFile('lms', ['ps', '--json'], (e, out) => {
  try { const L = JSON.parse(out); busy.push({ t, others: L.filter(m => m.identifier !== MODEL && m.status && m.status !== 'idle').map(m => m.identifier + ':' + m.status), loaded: L.map(m => m.identifier) }); } catch {} res(); }));
  await new Promise(r => setTimeout(r, 300)); } })();
const C = cases();
// warm-up: one call so the prefix cache and the kernels are warm (not scored)
await one(C[0]);
const rows = [];
for (let p = 0; p < PASSES; p++) for (const c of C) {
  const at = Date.now(); let o; try { o = await one(c); } catch (e) { o = { steps: [], err: String(e).slice(0, 200), settled: null }; }
  const j = judge(c, o.steps), wr = wantReply(c, items[c.shoot]);
  rows.push({ pass: p, id: c.id, split: c.split, family: c.family, ask: c.ask, want: c.want, steps: o.steps && o.steps.map(s => ({ op: s.op, sig: s.sig, dir: s.dir, n: s.n, within: s.within, phrase: s.phrase, question: s.question })),
    ...j, replyRight: wr ? replyOk(o, wr) : null, reply: o.reply, wantReply: wr ? wr.reply : null, nothing: !o.reply || /^none\b/.test(o.reply) || !(o.steps && o.steps.length),
    at, ttft: o.ttft, done: o.done, settled: o.settled, out: o.out, inTok: o.inTok, local: !!o.local, learned: o.learned, err: o.err });
}
polling = false;
for (const r of rows) { const w = busy.filter(b => b.t >= r.at - 300 && b.t <= r.at + (r.settled || 0)); r.othersBusy = [...new Set(w.flatMap(b => b.others))]; r.quiet = !r.othersBusy.length; }
const loadedSeen = [...new Set(busy.flatMap(b => b.loaded))];
const q = (xs, p) => { const s = xs.filter(x => x != null).sort((x, y) => x - y); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]) : null; };
function sum(R) { const P0 = R.filter(r => r.pass === 0), n = P0.length, pct = f => n ? Math.round(1000 * P0.filter(f).length / n) / 10 : null;
  const model = R.filter(r => !r.local);
  return { n, program: pct(r => r.dir && r.form), signal: pct(r => r.sig), direction: pct(r => r.dir), form: pct(r => r.form),
    flips: P0.filter(r => r.sig && !r.dir).length, extraTop: P0.filter(r => r.extra).length, nothing: P0.filter(r => r.nothing).length,
    replyRight: (() => { const k = P0.filter(r => r.replyRight != null); return k.length ? Math.round(1000 * k.filter(r => r.replyRight).length / k.length) / 10 + ' % of ' + k.length : null; })(),
    calls: model.length, ttft50: q(model.map(r => r.ttft), 0.5), ttft95: q(model.map(r => r.ttft), 0.95), done50: q(model.map(r => r.done), 0.5),
    settled50: q(R.map(r => r.settled), 0.5), settled95: q(R.map(r => r.settled), 0.95), modelSettled50: q(model.map(r => r.settled), 0.5), modelSettled95: q(model.map(r => r.settled), 0.95),
    outTok50: q(model.map(r => r.out), 0.5), quietCalls: model.filter(r => r.quiet).length,
    quietTtft50: q(model.filter(r => r.quiet).map(r => r.ttft), 0.5), quietSettled50: q(model.filter(r => r.quiet).map(r => r.settled), 0.5), quietSettled95: q(model.filter(r => r.quiet).map(r => r.settled), 0.95),
    tokPerS50: q(model.filter(r => r.out > 1 && r.done > r.ttft).map(r => 1000 * (r.out - 1) / (r.done - r.ttft)), 0.5), inTok50: q(model.map(r => r.inTok), 0.5), errors: R.filter(r => r.err).length }; }
const S = { model: MODEL, runner: RUNNER, set: SET, tag: TAG, noThink: NOTHINK, glossAlways: GLOSS_ALWAYS, variant: VARIANT, passes: PASSES, src: SRC, date: new Date().toISOString(), loadedSeen, all: sum(rows) };
if (SET === 'attr') { S.held = sum(rows.filter(r => r.split === 'held')); S.dev = sum(rows.filter(r => r.split !== 'held')); }
console.log(JSON.stringify(S));
for (const r of rows.filter(r => r.pass === 0 && (!r.dir || !r.form))) console.log('  ✗ ' + r.id.padEnd(22) + JSON.stringify(r.ask).padEnd(34) + ' got ' + JSON.stringify((r.steps || []).map(s => s.op + ':' + (s.sig || s.n || s.phrase || s.question) + (s.dir ? (s.dir > 0 ? '+' : '-') : '') + (s.within ? '(w)' : ''))) + (r.err ? ' ERR ' + r.err : ''));
fs.mkdirSync(OUT, { recursive: true });
const f = OUT + '/' + [MODEL, RUNNER, SET, TAG, NOTHINK ? 'nothink' : '', GLOSS_ALWAYS ? 'always' : '', VARIANT].filter(Boolean).join('-') + '-' + S.date.slice(0, 16).replace(/:/g, '') + '.json';
fs.writeFileSync(f, JSON.stringify({ sum: S, rows }, null, 1)); console.log('→ ' + f);
