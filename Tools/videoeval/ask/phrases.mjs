// The eval set as a checklist for live runs on the ask line: phrase → expected program → what should be visible.
//   node Tools/videoeval/ask/phrases.mjs [--split held|train|all] [--json]
// Reads ~/LuminaEvidence/videoeval/ask/data.jsonl. Ops the page can't run yet (no timeline / grade panel) say so.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const split = arg('--split', 'held');
const rows = readFileSync(homedir() + '/LuminaEvidence/videoeval/ask/data.jsonl', 'utf8').trim().split('\n').map(JSON.parse)
  .filter(r => split === 'all' || r.split === split);

const PAGE_NOW = new Set(['view', 'order', 'group', 'tv', 'keep', 'mark', 'count']);  // Skim's grid has these today
const pred = p => { const [k, v] = Object.entries(p)[0];
  if (k === 'not') return 'not ' + pred(v); if (k === 'all' || k === 'any') return v.map(pred).join(k === 'all' ? ' and ' : ' or ');
  if (k === 'num') return `${v.k} ${v.op} ${v.v}${v.k === 'dur' ? ' s' : ''}`; if (k === 'time') return `shot ${v.from ? 'after ' + v.from : ''}${v.from && v.to ? ' and ' : ''}${v.to ? 'before ' + v.to : ''}`;
  if (k === 'says') return `saying “${v}”`; return `${k} ${v}`; };
const ex = e => {
  if (typeof e === 'string') return { '@all': 'every clip', '@these': 'the selected clips', '@this': 'the clip under the cursor', '@timeline': 'the timeline’s shots', '@last': 'what the step before touched', '@screen': 'what the grid shows', '@here': 'from the playhead' }[e] || e;
  if (e.match) return `moments ${e.aspect && e.aspect !== 'frame' ? (e.aspect === 'sound' ? 'that sound like' : e.aspect === 'speech' ? 'where someone talks about' : e.aspect) : 'showing'} “${e.match}”${e.in ? ' in ' + ex(e.in) : ''}`;
  if (e.where) return `clips with ${pred(e.where)}${e.in ? ' in ' + ex(e.in) : ''}`;
  if (e.best) return `the ${e.n && e.n > 1 ? e.n + ' ' : ''}${e.best === 'score' ? 'best' : e.best === 'steady' ? 'steadiest' : e.best === 'sharp' ? 'sharpest' : 'top by ' + e.best}${e.per ? ' per ' + e.per : ''}${e.in ? ' of ' + ex(e.in) : ''}`;
  if (e.spread) return `${e.spread} clips spread across ${e.per || 'scenes'}`;
  if (e.edge) return `the ${e.edge} ${e.n || 1}${e.in ? ' of ' + ex(e.in) : ''}`;
  if (e.and) return e.and.map(ex).join(' that are also '); if (e.or) return e.or.map(ex).join(' or ');
  if (e.minus) return `${ex(e.minus[0])} except ${ex(e.minus[1])}`;
  return JSON.stringify(e);
};
const layer = s => [s.where && { biggest: 'the biggest', smallest: 'the smallest' }[s.where], s.n ? 'number ' + s.n + ' of' : '', s.what === 'thing' ? (s.match ? '“' + s.match + '”' : 'the things') : s.what === 'people' ? 'all the people' : 'the ' + s.what,
  s.where && !/est$/.test(s.where) ? (s.where === 'middle' ? 'in the middle' : s.where === 'top' || s.where === 'bottom' ? 'at the ' + s.where : 'on the ' + s.where) : ''].filter(Boolean).join(' ');
const see = s => {
  if (s.cant) return `one line declines: ${s.cant}`; if (s.ask) return `the line asks back (${s.ask})`;
  const on = s.on ? ex(s.on) : '';
  switch (s.op) {
    case 'view': return `grid narrows to ${on}`; case 'order': return `grid ranked by ${s.by}${s.dir === 'asc' ? ', oldest / lowest first' : ''}`;
    case 'group': return `grid grouped by ${typeof s.by === 'object' ? s.by.minutes + ' min' : s.by}`; case 'tv': return `${s.kind} view of ${on}`;
    case 'keep': return `${on} marked keep`; case 'mark': return `${on} marked ${s.word}`; case 'count': return `the line says how many: ${on}`;
    case 'add': return `${on} added to the timeline${s.at && s.at !== 'end' ? ' at the ' + s.at : ''}${s.lane ? ' on lane ' + s.lane : ''}`;
    case 'drop': return `${on} taken off the timeline`; case 'trim': return `${on} trimmed ${s.to ? 'to the ' + s.to : 'to ' + s.sec + ' s' + (s.keep ? ' (' + s.keep + ')' : '')}`;
    case 'reorder': return `timeline reordered by ${s.by}`; case 'speed': return `${on} at ${s.x}×`; case 'branch': return `a new branch${s.name ? ' “' + s.name + '”' : ''}${s.from ? ' from ' + s.from : ''}, shown`;
    case 'use': return `the “${s.name}” timeline shown`; case 'fold': return `branch “${s.name}” ${s.v === 'adopt' ? 'becomes main' : 'dropped'}`;
    case 'song': return `song “${s.name}” on audio lane ${s.lane || 1}${s.pin === 'shots' ? ', following the cuts' : ''}${s.to ? ' of ' + s.to : ''}`;
    case 'sync': return `${on} audio lined up by ${s.by || 'sound'}`; case 'mute': return `${on} ${s.v === false ? 'unmuted' : 'muted'}`;
    case 'grade': return `${s.n || 1} grade candidate${(s.n || 1) > 1 ? 's' : ''} on ${on}: ${s.toward ? 'toward ' + [].concat(s.toward).join(' + ') : s.away ? 'away from ' + s.away : s.delta ? s.delta : 'like ' + ex(s.like)}${s.zone ? ' in the ' + {sh: 'shadows', mid: 'midtones', hi: 'highlights'}[s.zone] : ''}`;
    case 'look': return `${on}: ${s.key} ${s.by > 0 ? '+' : ''}${s.by}`; case 'copylook': return `${on} take the look of ${ex(s.from)}`;
    case 'mask': return `${s.follow} followed in ${on}, ${s.key ? s.key + ' ' + s.by : (s.n || 1) + '× toward ' + s.toward}`;
    case 'caption': return `captions on ${on}${s.text ? ': “' + s.text + '” (' + s.style + ')' : ' from speech'}`;
    case 'export': return `${s.as} written${s.name ? ' of ' + s.name : ''}`;
    case 'outline': return s.what === 'none' ? 'the pick let go (Viewer)' : `${layer(s)} picked in the Viewer’s frame`;
    case 'follow': return s.v === false ? 'the pick no longer followed' : 'the pick followed through the clip';
    case 'erase': return 'the pick removed through the clip (the Viewer’s Remove)';
    case 'front': return `${layer(s)} ${s.v === false ? 'goes with the removal' : 'stays in front of the removal'}`;
    case 'matte': return 'the followed pick’s matte saved';
  }
  return JSON.stringify(s);
};
const out = rows.map(r => ({ id: r.id, ask: r.ask, program: r.program, visible: r.program.do.map(see).join('; then '),
  page_now: r.program.do.every(s => !s.op || PAGE_NOW.has(s.op)) }));
if (process.argv.includes('--json')) console.log(out.map(o => JSON.stringify(o)).join('\n'));
else for (const o of out) console.log(`${o.page_now ? '  ' : '· '}${o.ask}\n      → ${o.visible}`);
