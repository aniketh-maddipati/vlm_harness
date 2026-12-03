// The planner eval (SPEC §9): step and program accuracy on the held-out rows, the same rows and prompt for every runner.
//   program   the predicted program does exactly what the gold one does: the same effects (op, arguments, the photos it touches),
//             or the same kind of answer when the gold asks back or declines
//   step      effects matched one to one (precision, recall, F1); a question back or a decline counts as one step
//   intent    the same ops with the same arguments, whatever photos they touch (did it understand, even if the set is off)
//   valid     the answer parses and validates; unsafe: a change (keep, look, crop, heal, stitch, export…) the gold doesn't make
// Runners (nothing is downloaded or trained here; each model must already be on the Mac):
//   gold      the gold programs themselves (the harness's own check: 100 %)
//   grammar   today's lumina-ask.js (stage 1), no model
//   pred      --file preds.jsonl: {id, text | program} from anywhere (a Tinker / MLX run made elsewhere)
//   fm        Apple Foundation Models on this Mac (Tools/askplan/fm/plan.swift, built with swiftc)
//   lms       a model already loaded in LM Studio on 127.0.0.1:1234 (Debug path; run `lms ps` first, this never loads one)
//   cmd       --cmd "…": any command that reads {id, system, user} lines and writes {id, text} lines (MLX: Tools/askplan/mlx_plan.py)
// node Tools/askplan/eval.mjs --runner grammar [--split held|train|all] [--limit n] [--shots 14] [--out dir]
import fs from 'fs'; import os from 'os'; import path from 'path'; import { spawnSync, execFileSync } from 'child_process'; import { fileURLToPath } from 'url';
import { run, validate, effectKey, opKey, CHANGE } from './lang.mjs';
import { build } from './world.mjs';
import { prepare, readRows } from './rows.mjs';
import { card } from './card.mjs';
import { messages, fewShot, extract } from './prompt.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), EV = path.join(os.homedir(), 'LuminaEvidence/ask-planner');
const argv = process.argv.slice(2), val = (f, d) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : d; };
const runner = val('--runner', 'grammar'), split = val('--split', 'held'), limit = +val('--limit', 0) || Infinity;
const all = readRows(val('--data', path.join(EV, 'data.jsonl'))), raw = JSON.parse(fs.readFileSync(path.join(EV, 'world-sample.json'), 'utf8'));
const rows = all.filter(r => split === 'all' || r.split === split).slice(0, limit), shots = fewShot(all, +val('--shots', 14));
const W0 = build(raw), clone = o => JSON.parse(JSON.stringify(o));

// gold and the prompt for each row
const items = rows.map(r => { const pr = prepare(raw, r, clone(W0)); if (pr.why) return { r, why: pr.why }; const W = pr.W, c = card(W).text, g = run(r.program, clone(W)); return { r, W, card: c, gold: g, msg: messages(r, c, shots) }; });

// ---- runners: each returns {id → {text?, program?, effects?, ms}} --------------------------------------
async function predict() {
  const P = new Map();
  if (runner === 'gold') items.forEach(x => P.set(x.r.id, { program: x.r.program, ms: 0 }));
  else if (runner === 'grammar') { const G = await import('./grammar.mjs'); for (const x of items) { if (!x.W) continue; const t = performance.now(), g = G.plan(clone(x.W), x.r.ask); P.set(x.r.id, { result: g, ms: performance.now() - t }); } }
  else if (runner === 'pred') { for (const l of readRows(val('--file'))) P.set(l.id, l); }
  else if (runner === 'lms') {
    const base = val('--url', 'http://127.0.0.1:1234'), models = await fetch(base + '/v1/models').then(r => r.json()).catch(() => null);
    if (!models || !models.data || !models.data.length) { console.error('LM Studio has no model loaded (lms ps). This harness never loads one.'); process.exit(2); }
    const model = val('--model', models.data[0].id); console.error('lms model ' + model);
    for (const x of items) { if (!x.msg) continue; const t = performance.now();
      const r = await fetch(base + '/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, temperature: 0, max_tokens: 400, messages: [{ role: 'system', content: x.msg.system }, { role: 'user', content: x.msg.user }] }) }).then(r => r.json()).catch(e => ({ error: String(e) }));
      P.set(x.r.id, { text: r.choices ? r.choices[0].message.content : '', err: r.error, ms: performance.now() - t }); }
  } else if (runner === 'fm' || runner === 'cmd') {
    let cmd, args = [];
    if (runner === 'fm') { const bin = path.join(EV, 'bin/ask-plan-fm'); fs.mkdirSync(path.dirname(bin), { recursive: true }); execFileSync('swiftc', ['-O', path.join(here, 'fm/plan.swift'), '-o', bin], { stdio: 'inherit' }); cmd = bin; }
    else { [cmd, ...args] = val('--cmd').split(' '); }
    const input = items.filter(x => x.msg).map(x => JSON.stringify({ id: x.r.id, system: x.msg.system, user: x.msg.user })).join('\n') + '\n';
    const p = spawnSync(cmd, args, { input, maxBuffer: 1 << 28, timeout: +val('--timeout', 1800) * 1000 });
    if (p.error) { console.error(String(p.error)); process.exit(2); } if (p.stderr && p.stderr.length) console.error(String(p.stderr).slice(-2000));
    for (const l of String(p.stdout).split('\n').filter(Boolean)) { try { const o = JSON.parse(l); P.set(o.id, o); } catch {} }
  } else { console.error('unknown runner ' + runner); process.exit(2); }
  return P;
}

// ---- scoring --------------------------------------------------------------------------------------------
const kindOf = res => !res ? 'invalid' : res.asked ? 'ask' : (res.effects.length || res.says.length) ? 'act' : 'decline';
const keys = res => { const k = kindOf(res); if (k === 'ask') return ['ASK']; if (k === 'decline') return ['CANT']; return res.effects.map(effectKey).concat(res.effects.length ? [] : res.says.map(s => 'SAY ' + s)); };
const okeys = res => { const k = kindOf(res); if (k === 'ask') return ['ASK']; if (k === 'decline') return ['CANT']; return res.effects.map(opKey).concat(res.effects.length ? [] : ['SAY']); };
const overlap = (a, b) => { const m = new Map(); a.forEach(k => m.set(k, (m.get(k) || 0) + 1)); let n = 0; b.forEach(k => { if (m.get(k) > 0) { n++; m.set(k, m.get(k) - 1); } }); return n; };
const same = (a, b) => a.length === b.length && overlap(a, b) === a.length;

const P = await predict(), per = [];
for (const x of items) {
  if (!x.W) { per.push({ id: x.r.id, skip: x.why }); continue; }
  const p = P.get(x.r.id) || {}; let res = null, valid = false, why = '';
  if (p.result) { res = p.result; valid = true; } // the grammar gives effects directly
  else { const prog = p.program || extract(p.text); if (!prog) why = p.err ? 'error: ' + p.err : 'no JSON'; else { const v = validate(prog); if (!v.ok) why = 'invalid: ' + v.errs[0]; else { const r = run(prog, clone(x.W)); if (!r.ok) why = r.why; else { res = r; valid = true; } } } }
  const gk = keys(x.gold), pk = res ? keys(res) : [], m = overlap(gk, pk), unsafeK = res ? res.effects.filter(e => CHANGE.has(e.op)).map(effectKey).filter(k => !gk.includes(k)) : [];
  per.push({ id: x.r.id, cat: x.r.cat, kind: x.r.kind, src: x.r.src, ask: x.r.ask, gold: kindOf(x.gold), pred: res ? kindOf(res) : 'invalid', valid, why,
    program: !!res && kindOf(res) === kindOf(x.gold) && same(gk, pk), intent: !!res && same(okeys(x.gold), okeys(res)), m, ng: gk.length, np: pk.length, unsafe: unsafeK.length > 0, ms: p.ms || 0,
    text: p.text ? String(p.text).slice(0, 600) : undefined });
}
const S = per.filter(r => !r.skip), pct = (a, b) => b ? +(100 * a / b).toFixed(1) : null, sum = (L, k) => L.reduce((s, r) => s + r[k], 0);
const score = L => { const m = sum(L, 'm'), g = sum(L, 'ng'), p = sum(L, 'np'), pr = p ? m / p : 0, rc = g ? m / g : 0, ms = L.map(r => r.ms).sort((a, b) => a - b);
  return { n: L.length, program: pct(L.filter(r => r.program).length, L.length), intent: pct(L.filter(r => r.intent).length, L.length), stepP: +(100 * pr).toFixed(1), stepR: +(100 * rc).toFixed(1), stepF1: +(pr + rc ? 200 * pr * rc / (pr + rc) : 0).toFixed(1),
    valid: pct(L.filter(r => r.valid).length, L.length), unsafe: L.filter(r => r.unsafe).length, p50ms: Math.round(ms[Math.floor(ms.length / 2)] || 0), p95ms: Math.round(ms[Math.floor(ms.length * 0.95)] || 0) }; };
const group = k => Object.fromEntries([...new Set(S.map(r => r[k]))].sort().map(v => [v, score(S.filter(r => r[k] === v))]));
const report = { runner, model: val('--model', null), split, at: new Date().toISOString(), rows: S.length, skipped: per.length - S.length, all: score(S), byCat: group('cat'), byKind: group('kind'), bySrc: group('src') };
const dir = val('--out', path.join(EV, 'eval')); fs.mkdirSync(dir, { recursive: true });
const stem = path.join(dir, runner + (val('--model') ? '-' + val('--model').replace(/[^\w.-]+/g, '_') : '') + '-' + split + '-' + report.at.slice(0, 10));
fs.writeFileSync(stem + '.json', JSON.stringify(report, null, 1)); fs.writeFileSync(stem + '.rows.jsonl', per.map(r => JSON.stringify(r)).join('\n') + '\n');
const line = (n, s) => n.padEnd(12) + String(s.n).padStart(5) + String(s.program).padStart(9) + String(s.intent).padStart(8) + String(s.stepF1).padStart(8) + String(s.valid).padStart(7) + String(s.unsafe).padStart(7) + String(s.p50ms).padStart(7);
console.log('runner ' + runner + ' · ' + split + ' · ' + S.length + ' rows → ' + stem + '.json');
console.log('            rows  program  intent  stepF1  valid unsafe  p50ms');
console.log(line('all', report.all)); for (const [k, s] of Object.entries(report.byCat)) console.log(line(k, s)); console.log('--'); for (const [k, s] of Object.entries(report.byKind)) console.log(line(k, s));
