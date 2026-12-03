// Stage 1 of the cascade as an eval runner: today's grammar (lumina-ask.js, read only) on the same world, its plan ops turned
// into the effects a program would make. What the grammar can't read is a decline, as on the line.
import { createRequire } from 'node:module'; import path from 'path'; import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url));
const A = createRequire(import.meta.url)(path.join(here, '../../design/handoff/lumina-cull/lumina-ask.js'));

// the world as the page's askItems() gives it to the grammar
export function items(W) {
  const ri = r => +r.slice(1) - 1;
  return W.order.map(id => { const p = W.P[id]; return { id, kind: 'raw', kept: W.state.kept.includes(id), row: ri(p.row), date: p.t, body: p.body, lens: p.lens, sharp: p.sharp, lum: p.light, tall: p.tall,
    stack: p.stack, retake: !!p.stack && W.stacks[p.stack].kind === 'burst', alike: p.alike, tags: p.tags, faces: p.faces, people: p.faces > 0 || p.tags.includes('person'), sky: !!p.sky, text: p.text,
    sig: true, focus: p.focus, hi: p.hi === 'none' ? 'none' : p.hi === 'fixable' ? 'there' : p.hi, skyV: p.sky || null, shut: p.eyes === 'shut', cutOff: false, expo: p.expo, subSharp: p.subject }; });
}

const GROUP = { body: 'body', lens: 'lens', day: 'day', src: 'src', none: 'none', similar: 'similar', focus: 'focus', hi: 'hi' };
export function plan(W, ask) {
  const it = items(W), view = W.state.view || (W.state.last && W.state.last.length ? W.state.last : null), ctx = A.context(it, view ? { view: new Set(view) } : {});
  let one; try { one = A.chain(ask, it, ctx); } catch (e) { return { ok: false, why: 'grammar threw: ' + e.message, effects: [] }; }
  const p = one.plan; if (!p || !p.ok) return { ok: true, effects: [], cant: [p && p.why ? p.why : 'nothing'], says: [] };
  const E = [];
  for (const o of p.ops) {
    if (o.op === 'view') E.push({ op: 'view', on: o.ids.slice().sort(), args: {} });
    else if (o.op === 'group') E.push({ op: 'group', on: null, args: { by: GROUP[o.by] || o.by } });
    else if (o.op === 'order') E.push({ op: 'order', on: null, args: { by: o.by === 'time' && o.dir === 'desc' ? 'newest' : o.by, dir: o.by === 'time' && o.dir === 'desc' ? 'desc' : o.dir } });
    else if (o.op === 'keep' || o.op === 'unkeep') E.push({ op: o.op, on: o.ids.slice().sort(), args: {} });
    else if (o.op === 'look') E.push({ op: 'look', on: o.ids.slice().sort(), args: { key: o.key === 'temp' ? 'wb' : o.key, by: o.by } });
    else if (o.op === 'mark') E.push({ op: 'overlay', on: null, args: { what: o.what || 'none' } });
    else if (o.op === 'mode') E.push({ op: 'mode', on: null, args: { v: o.v || 'none' } });
    else if (o.op === 'lock') E.push({ op: 'lock', on: null, args: { v: o.v } });
    else if (o.op === 'tv') E.push({ op: 'tv', on: (view || W.card.screen).slice().sort(), args: { kind: o.kind } });
    else if (A.CVO && A.CVO.includes(o.op)) E.push({ op: o.op === 'stack1' ? 'stack' : o.op, on: o.ids ? o.ids.slice().sort() : null, args: Object.fromEntries(Object.entries(o).filter(([k]) => !['op', 'ids'].includes(k))) });
  }
  return { ok: true, effects: E, cant: [], says: [] };
}
