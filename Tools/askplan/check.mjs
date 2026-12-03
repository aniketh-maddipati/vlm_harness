// The planner data checker (SPEC §9): each row's program is validated and run on the sample world. Rejected:
//   invalid (validate), unresolved context, a failing op (can() / empty target / budget), and a program that does nothing
//   (no effect, no question, no decline, no words). With --page, the rows whose effects the page can run today (view, group,
//   order; and luminaCanvas.do's canvas steps where ask-canvas-ops has landed) are applied in headless Chromium on the page's
//   own sample shoot, and what the canvas shows is compared with the interpreter's set.
// node Tools/askplan/check.mjs [data.jsonl …] [--page] [--out report.json] [--quiet]
import fs from 'fs'; import os from 'os'; import path from 'path';
import { build } from './world.mjs';
import { checkRow } from './rows.mjs';

const EV = path.join(os.homedir(), 'LuminaEvidence/ask-planner');
const argv = process.argv.slice(2), flag = f => argv.includes(f), val = f => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; };
const files = argv.filter((a, i) => !a.startsWith('--') && !['--out'].includes(argv[i - 1]));
if (!files.length) files.push(path.join(EV, 'seeds.jsonl'));
const raw = JSON.parse(fs.readFileSync(val('--world') || path.join(EV, 'world-sample.json'), 'utf8'));
const rows = files.flatMap(f => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)));

const PAGE_GROUP = new Set(['day', 'body', 'lens', 'src', 'none', 'similar', 'focus', 'hi']);
const pageable = effects => effects.every(e => e.op === 'view' || (e.op === 'group' && PAGE_GROUP.has(e.args.by)) || (e.op === 'order' && ['sharp', 'time', 'newest'].includes(e.args.by)));

const out = []; const t0 = Date.now();
for (const row of rows) { const c = checkRow(raw, row); out.push({ id: row.id, family: row.family, split: row.split, cat: row.cat, verdict: c.verdict, why: c.why || '', effects: c.r ? c.r.effects.map(e => e.op + (e.on ? '×' + e.on.length : '')).join(' ') : '', _c: c, _row: row }); }

// the page: apply what it can run today and compare what shows
let page = null;
if (flag('--page')) {
  const { pw, open, LOGIC, deadline } = await import('../../Tests/web/lib.mjs'); deadline('askplan-check', 600);
  const browser = await pw.chromium.launch(); const { page: pg, errors } = await open(browser, null, { app: false, query: 'debug', ask: true });
  await pg.evaluate(`window.__l = ${LOGIC}`); await pg.evaluate(() => { __l().setView('cull'); __l().setState({ tour: null, glance: false, faq: false, prefsOn: false }); }); await pg.waitForTimeout(500);
  const hasDo = await pg.evaluate(() => typeof window.luminaCanvas.do === 'function');
  const W0 = build(raw), pid = h => W0.P[h] && W0.P[h].pid;
  page = { tried: 0, same: 0, differ: [], hasDo };
  for (const o of out) { if (o.verdict !== 'ok' || !pageable(o._c.r.effects)) continue;
    const E = o._c.r.effects, v = E.filter(e => e.op === 'view').pop(), g = E.filter(e => e.op === 'group').pop(), od = E.filter(e => e.op === 'order').pop();
    const a = { ids: v ? v.on.map(pid) : null, groupBy: g ? g.args.by : null, orderBy: od ? (od.args.by === 'newest' ? null : od.args.by) : null, newest: od && od.args.by === 'newest', label: 'check ' + o.id };
    if (a.ids && a.orderBy === 'time') a.orderBy = null;
    page.tried++;
    const res = await pg.evaluate(a => { const ok = window.luminaCanvas.arrange(a); const l = __l(), shown = new Set(); l.layout().cells.forEach(c => { if (c.t === 'stack') l.data.G[c.gid].frames.forEach(f => shown.add(f.id)); else shown.add(c.id); }); const st = window.luminaCanvas.state(); window.luminaCanvas.reset(); return { ok, shown: [...shown], rows: st.rows }; }, a);
    await pg.waitForTimeout(30);
    const want = new Set(a.ids || W0.order.map(pid)), stackOf = id => { const h = Object.keys(W0.P).find(k => W0.P[k].pid === id); return h && W0.P[h].stack; };
    const wantStacks = new Set([...want].map(stackOf).filter(Boolean)), extra = res.shown.filter(id => !want.has(id) && !wantStacks.has(stackOf(id))), missing = [...want].filter(id => !res.shown.includes(id));
    if (res.ok && !extra.length && !missing.length) page.same++; else page.differ.push({ id: o.id, ok: res.ok, extra: extra.length, missing: missing.length });
  }
  if (errors.length) page.errors = errors.slice(0, 5);
  await browser.close();
}

const n = out.length, by = k => out.filter(o => o.verdict === k).length, held = out.filter(o => o.split === 'held');
const summary = { rows: n, ok: by('ok'), ask: by('ask'), decline: by('decline'), reject: by('reject'), pass: +((n - by('reject')) / n).toFixed(4), held: held.length, heldPass: held.length ? +((held.length - held.filter(o => o.verdict === 'reject').length) / held.length).toFixed(4) : null, ms: Date.now() - t0, page };
if (!flag('--quiet')) for (const o of out.filter(o => o.verdict === 'reject')) console.log('REJECT ' + o.id + ' ' + o.why + '  “' + o._row.ask + '”');
console.log(JSON.stringify(summary));
if (val('--out')) fs.writeFileSync(val('--out'), JSON.stringify({ summary, rows: out.map(({ _c, _row, ...o }) => o) }, null, 1));
process.exit(by('reject') && flag('--strict') ? 1 : 0);
