// The video ask language: validate and canonicalise programs against ops.json (the stills grammar of
// Tools/askplan/lang.mjs with the video vocabulary). No world, no interpreter yet: the page's Statement model is
// not built, so this is the contract a planner's output must meet and the form exact-program scoring compares.
// Pure ES module (Node now, the page later).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SPEC = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'ops.json'), 'utf8'));
const B = SPEC.budget, CMP = SPEC.pred.num.op, CLOCK = /^([01]?\d|2[0-3]):[0-5]\d$/;
const LOOKD = new RegExp('^(?:(?:' + SPEC.look.join('|') + '):[+-]?\\d+(?:\\.\\d+)?(?:/[+-]?\\d+)?)(?: (?:' + SPEC.look.join('|') + '):[+-]?\\d+(?:\\.\\d+)?(?:/[+-]?\\d+)?)*$');
const NAME = /^[a-z0-9][a-z0-9 _'-]{0,39}$/;

export function validate(prog) {
  const errs = [], E = (p, m) => errs.push(p + ': ' + m);
  if (!prog || typeof prog !== 'object' || Array.isArray(prog)) return { ok: false, errs: ['program: not an object'] };
  for (const k of Object.keys(prog)) if (!['v', 'do'].includes(k)) E('program', 'unknown key ' + k);
  if (prog.v !== SPEC.v) E('program.v', 'must be ' + SPEC.v);
  if (!Array.isArray(prog.do) || !prog.do.length) { E('program.do', 'a non-empty list'); return { ok: false, errs }; }
  const vars = new Set(); let n = 0;
  const str = (s, p, max = B.textLen) => { if (typeof s !== 'string' || !s.trim() || s.length > max) E(p, 'a string of 1–' + max); };
  const only = (o, keys, p) => { for (const k of Object.keys(o)) if (!keys.includes(k)) E(p, 'unknown key ' + k); };
  const num = (v, lo, hi, p, int) => { if (typeof v !== 'number' || !isFinite(v) || v < lo || v > hi || (int && !Number.isInteger(v))) E(p, (int ? 'an integer ' : 'a number ') + lo + '..' + hi); };
  const by = (v, p) => { if (v && typeof v === 'object' && v.minutes != null) { only(v, ['minutes'], p); return num(v.minutes, 1, 1440, p + '.minutes', true); } if (!SPEC.by.enum.includes(v)) E(p, 'one of ' + SPEC.by.enum.join('|') + ' or {minutes}'); };
  const key = (v, p) => { if (!SPEC.key.enum.includes(v)) E(p, 'one of ' + SPEC.key.enum.join('|')); };
  const pred = (P, p, d) => {
    if (d > B.depth) return E(p, 'too deep');
    if (!P || typeof P !== 'object' || Array.isArray(P)) return E(p, 'a predicate is an object');
    const ks = Object.keys(P); if (ks.length !== 1) return E(p, 'one key per predicate, got ' + ks.join(','));
    const k = ks[0], v = P[k], S = SPEC.pred[k];
    if (!S) return E(p, 'unknown predicate ' + k);
    if (k === 'not') return pred(v, p + '.not', d + 1);
    if (k === 'all' || k === 'any') { if (!Array.isArray(v) || !v.length) return E(p + '.' + k, 'a non-empty list'); return v.forEach((x, i) => pred(x, `${p}.${k}[${i}]`, d + 1)); }
    if (S.enum) { if (!S.enum.includes(v)) E(p + '.' + k, 'one of ' + S.enum.join('|')); return; }
    if (S.type === 'str') return str(v, p + '.' + k, B.nameLen);
    if (k === 'day') return num(v, 1, 366, p + '.day', true);
    if (k === 'time') { if (!v || typeof v !== 'object') return E(p + '.time', '{from, to}'); only(v, ['from', 'to'], p + '.time'); if (v.from == null && v.to == null) E(p + '.time', 'from or to');
      for (const x of ['from', 'to']) if (v[x] != null && !CLOCK.test(v[x])) E(p + '.time.' + x, 'hh:mm'); return; }
    if (k === 'num') { if (!v || typeof v !== 'object') return E(p + '.num', '{k, op, v}'); only(v, ['k', 'op', 'v'], p + '.num');
      if (!S.k.includes(v.k)) E(p + '.num.k', 'one of ' + S.k.join('|')); if (!CMP.includes(v.op)) E(p + '.num.op', CMP.join(' ')); num(v.v, -1e6, 1e6, p + '.num.v'); return; }
    E(p, 'unknown predicate ' + k);
  };
  const expr = (X, p, d = 0) => {
    if (d > B.depth) return E(p, 'too deep');
    if (typeof X === 'string') { if (X.startsWith('$')) { if (!vars.has(X.slice(1))) E(p, 'unknown variable ' + X); return; } if (!(X in SPEC.refs)) E(p, 'unknown reference ' + X); return; }
    if (!X || typeof X !== 'object' || Array.isArray(X)) return E(p, 'an expression is a reference, a $variable or an object');
    const head = Object.keys(SPEC.expr).filter(k => k in X);
    if (head.length !== 1) return E(p, 'one of ' + Object.keys(SPEC.expr).join('|') + ', got ' + (head.join(',') || Object.keys(X).join(',')));
    const h = head[0]; only(X, SPEC.expr[h].keys, p);
    if ('in' in X) expr(X.in, p + '.in', d + 1);
    switch (h) {
      case 'where': return pred(X.where, p + '.where', d + 1);
      case 'match': str(X.match, p + '.match', B.phraseLen);
        if (X.aspect != null && !['frame', 'sound', 'speech', 'motion', 'any'].includes(X.aspect)) E(p + '.aspect', 'frame|sound|speech|motion|any');
        if (X.band != null && !['found', 'maybe'].includes(X.band)) E(p + '.band', 'found|maybe'); return;
      case 'best': key(X.best, p + '.best'); if (X.n != null) num(X.n, 1, 500, p + '.n', true); if (X.per != null) by(X.per, p + '.per'); return;
      case 'spread': num(X.spread, 1, 500, p + '.spread', true); if (X.per != null) by(X.per, p + '.per'); if (X.key != null) key(X.key, p + '.key'); return;
      case 'edge': if (!['first', 'last'].includes(X.edge)) E(p + '.edge', 'first|last'); if (X.n != null) num(X.n, 1, 500, p + '.n', true); return;
      case 'and': case 'or': if (!Array.isArray(X[h]) || X[h].length < 2) return E(p + '.' + h, 'a list of 2+'); return X[h].forEach((x, i) => expr(x, `${p}.${h}[${i}]`, d + 1));
      case 'minus': if (!Array.isArray(X.minus) || X.minus.length !== 2) return E(p + '.minus', '[a, b]'); return X.minus.forEach((x, i) => expr(x, `${p}.minus[${i}]`, d + 1));
      case 'groups': return by(X.groups, p + '.groups');
    }
  };
  const arg = (t, v, p) => {
    const req = t.endsWith('!'); t = req ? t.slice(0, -1) : t;
    const [ty, spec] = t.split(/:(.*)/s);
    if (ty === 'enum') { if (!spec.split('|').includes(v)) E(p, 'one of ' + spec); }
    else if (ty === 'int' || ty === 'num') { const [lo, hi] = spec.split('..').map(Number); num(v, lo, hi, p, ty === 'int'); }
    else if (ty === 'str') str(v, p, B.phraseLen);
    else if (ty === 'name') { if (typeof v !== 'string' || !NAME.test(v)) E(p, 'a name: lower case, ≤ 40'); }
    else if (ty === 'bool') { if (typeof v !== 'boolean') E(p, 'true|false'); }
    else if (ty === 'by') by(v, p);
    else if (ty === 'key') key(v, p);
    else if (ty === 'look') { if (!SPEC.look.includes(v)) E(p, 'one of ' + SPEC.look.join('|')); }
    else if (ty === 'toward') { const L = Array.isArray(v) ? v : [v]; if (!L.length || L.length > 3 || L.some(w => !SPEC.toward.includes(w))) E(p, 'one of ' + SPEC.toward.join('|') + ', or a list of up to 3'); }
    else if (ty === 'lookdelta') { if (typeof v !== 'string' || !LOOKD.test(v)) E(p, 'a look delta like "wb:+8 sat:-5"'); }
    else if (ty === 'ref') expr(v, p);
    else E(p, 'unknown arg type ' + ty);
  };
  const stmts = (L, p, d) => {
    if (!Array.isArray(L) || !L.length) return E(p, 'a non-empty list of statements');
    if (d > 3) return E(p, 'loops nest at most 3 deep');
    L.forEach((s, i) => {
      const q = `${p}[${i}]`; if (++n > B.stmts) return n === B.stmts + 1 && E(q, 'over ' + B.stmts + ' statements');
      if (!s || typeof s !== 'object' || Array.isArray(s)) return E(q, 'a statement is an object');
      if ('let' in s) { only(s, ['let', 'be'], q); if (typeof s.let !== 'string' || !/^[a-z][a-z0-9_]{0,15}$/.test(s.let)) E(q + '.let', 'a-z0-9_'); expr(s.be, q + '.be'); vars.add(s.let); return; }
      if ('for' in s) { only(s, ['for', 'in', 'do'], q); if (typeof s.for !== 'string' || !/^[a-z][a-z0-9_]{0,15}$/.test(s.for)) E(q + '.for', 'a-z0-9_'); expr(s.in, q + '.in'); vars.add(s.for); stmts(s.do, q + '.do', d + 1); return; }
      if ('ask' in s) { only(s, ['ask', 'choices'], q); str(s.ask, q + '.ask'); if (s.choices != null && (!Array.isArray(s.choices) || s.choices.length < 2 || s.choices.length > 4 || s.choices.some(c => typeof c !== 'string'))) E(q + '.choices', '2–4 strings'); return; }
      if ('cant' in s) { only(s, ['cant'], q); str(s.cant, q + '.cant', 60); return; }
      if ('op' in s) {
        const o = SPEC.ops[s.op]; if (!o) return E(q + '.op', 'unknown op ' + s.op);
        only(s, ['op', 'on', ...Object.keys(o.args)], q);
        if (o.target) { if (!('on' in s)) E(q, s.op + ' needs on'); else expr(s.on, q + '.on'); } else if ('on' in s) E(q, s.op + ' takes no on');
        for (const [k, t] of Object.entries(o.args)) { if (s[k] == null) { if (t.endsWith('!')) E(q + '.' + k, 'required'); } else arg(t, s[k], q + '.' + k); }
        if (o.oneOf) { const c = o.oneOf.filter(k => s[k] != null && s[k] !== false).length; if (c !== 1) E(q, s.op + ': one of ' + o.oneOf.join(', ')); }
        if (s.op === 'mask' && s.key != null && s.by == null) E(q, 'mask: key needs by');
        if ((s.op === 'outline' || s.op === 'front') && s.what === 'none' && (s.n != null || s.where != null || s.match != null)) E(q, s.op + ': none takes no n, where or match');
        return;
      }
      E(q, 'a statement is let | for | op | ask | cant');
    });
  };
  stmts(prog.do, 'do', 0);
  return { ok: !errs.length, errs };
}

// ---- canonical form (what exact-program scoring compares) ------------------------------------------------
const STOP = new Set(SPEC.canon.phraseStop);
const sing = w => w.length > 3 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && /(ss|us|is)$/.test(w) ? w : w.length > 3 && w.endsWith('es') && /(sh|ch|x|s)es$/.test(w) ? w.slice(0, -2) : w.length > 2 && w.endsWith('s') ? w.slice(0, -1) : w;
export const phrase = s => String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w && !STOP.has(w)).map(sing).sort().filter((w, i, L) => L.indexOf(w) === i).join(' ');
const PHRASE_KEYS = new Set(['match', 'follow']);  // the expression's match, mask's follow, outline / front's match
const sortKeys = o => Array.isArray(o) ? o.map(sortKeys) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map(k => [k, sortKeys(o[k])])) : o;

// Before comparing: `let` is inlined ($name → its expression), `@last` after an earlier step is that step's target,
// the words of `cant` / `ask` / `say` are not compared (only that the program declines, asks or says), best / edge n
// defaults to 1.
function inline(prog) {
  if (!prog || !Array.isArray(prog.do)) return prog;
  const env = {}, outS = []; let prevOn = null;
  const sub = x => typeof x === 'string' && x.startsWith('$') && env[x.slice(1)] ? env[x.slice(1)]
    : typeof x === 'string' && x === '@last' && prevOn ? prevOn
    : Array.isArray(x) ? x.map(sub) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, sub(v)])) : x;
  for (const s of prog.do) {
    if (s && typeof s === 'object' && 'let' in s && !('for' in s)) { env[s.let] = sub(s.be); continue; }
    const t = sub(s);
    if (t && typeof t === 'object' && 'on' in t) prevOn = t.on;
    outS.push(t);
  }
  return { ...prog, do: outS };
}

// A word the enum does not hold but plainly means one it does (ops.json canon.alias: where center → middle): a model's
// answer is read with these before it is validated or compared.
const ALIAS = SPEC.canon.alias || {};
export function alias(x) {
  if (Array.isArray(x)) return x.map(alias);
  if (!x || typeof x !== 'object') return x;
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'string' && ALIAS[k] && ALIAS[k][v.trim().toLowerCase()] ? ALIAS[k][v.trim().toLowerCase()] : alias(v)]));
}

export function canon(prog) {
  prog = inline(alias(prog));
  const walk = (x, parentKey) => {
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      if ('cant' in x && Object.keys(x).length === 1) return { cant: '*' };
      if ('ask' in x && !('op' in x)) return { ask: '*' };
      if (x.op === 'say') return { op: 'say', text: '*' };
    }
    if (Array.isArray(x)) return x.map(y => walk(y));
    if (x && typeof x === 'object') {
      const o = {};
      for (const [k, v] of Object.entries(x)) {
        if (v == null) continue;
        if (typeof v === 'string' && PHRASE_KEYS.has(k)) o[k] = phrase(v);
        else if ((k === 'toward' || k === 'away') && Array.isArray(v)) o[k] = v.length === 1 ? v[0] : v.slice().sort();  // a word list is a set
        else if (typeof v === 'string' && !k.startsWith('$')) o[k] = v.trim().toLowerCase();
        else o[k] = walk(v, k);
      }
      if (('best' in o || 'edge' in o) && o.n == null && !('op' in o)) o.n = 1;
      if ('match' in o && !('op' in o) && SPEC.expr.match.defaults) for (const [k, d] of Object.entries(SPEC.expr.match.defaults)) if (!(k in o)) o[k] = d;
      if (typeof o.op === 'string' && SPEC.ops[o.op]?.defaults) for (const [k, d] of Object.entries(SPEC.ops[o.op].defaults)) if (!(k in o)) o[k] = d;
      if (('and' in o || 'or' in o) && Array.isArray(o['and' in o ? 'and' : 'or'])) { const h = 'and' in o ? 'and' : 'or'; o[h] = o[h].slice().sort((a, b) => JSON.stringify(sortKeys(a)).localeCompare(JSON.stringify(sortKeys(b)))); }
      return o;
    }
    return x;
  };
  return sortKeys(walk(prog));
}
export const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
export const intent = p => (p?.do || []).flatMap(function f(s) { return s.op ? [s.op] : s.do ? s.do.flatMap(f) : s.ask ? ['ask'] : s.cant ? ['cant'] : []; });

// A program from model text: the first {...} that parses.
export function extract(text) {
  if (!text) return null;
  const t = String(text).replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(?:json)?/g, '');
  const i = t.indexOf('{'); if (i < 0) return null;
  let depth = 0, inS = false, esc = false;
  for (let j = i; j < t.length; j++) {
    const c = t[j];
    if (inS) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inS = false; continue; }
    if (c === '"') inS = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { try { return alias(JSON.parse(t.slice(i, j + 1))); } catch { return null; } }
  }
  return null;
}
