// One prompt for the model runners (LM Studio, Tinker): the language card from ops.json, worked train rows, the ask.
// Text only. The card is generated, so it follows ops.json.
import { SPEC } from './vlang.mjs';

export function card() {
  const ops = Object.entries(SPEC.ops).map(([k, o]) => {
    const a = Object.entries(o.args).map(([n, t]) => n + (t.endsWith('!') ? '' : '?') + ':' + t.replace('!', '').replace(/^enum:/, '')).join(' ');
    return `${k}${o.target ? ' on' : ''} ${a}`.trim() + (o.oneOf ? `  (one of ${o.oneOf.join('|')})` : '');
  }).join('\n');
  const preds = Object.entries(SPEC.pred).filter(([k]) => !['not', 'all', 'any'].includes(k))
    .map(([k, p]) => `${k}:${p.enum ? p.enum.join('|') : k === 'num' ? `{k:${p.k.join('|')},op,v}` : p.type}`).join('  ');
  return [
    'Lumina video ask planner. Answer with ONE program as compact JSON {"v":1,"do":[…]}, nothing else.',
    'Stmt: {"op":…,"on":Expr,…args} | {"let":name,"be":Expr} | {"ask":"…?"} when what or which is unclear | {"cant":"…"} for what no op does (nothing leaves the Mac).',
    'Expr: ' + Object.keys(SPEC.refs).join(' ') + ' | {"match":"phrase","aspect"?:"frame|sound|speech|motion|any","in"?} (what is in frame / heard / said) | {"where":Pred,"in"?} | {"best":Key,"n"?,"per"?,"in"?} | {"spread":n,"per"?} | {"edge":"first|last","n"?,"in"?} | {"and":[…]} | {"or":[…]} | {"minus":[a,b]}',
    'Pred: ' + preds + '  | {"not":P} {"all":[P]} {"any":[P]}',
    'Key: ' + SPEC.key.enum.join('|') + '   By: ' + SPEC.by.enum.join('|') + '|{"minutes":n}',
    'look keys: ' + SPEC.look.join(' ') + '   toward: ' + SPEC.toward.join('|') + '   delta: "wb:+8 sat:-5"',
    'Ops:\n' + ops,
    'Rules: a word in a Pred enum is that Pred (walking → motion:walk, waves heard → sound:water, golden hour → light:golden); other content is match. "the timeline"/"the edit"/"everything"(of an edit) = @timeline. A vague look word (warmer, moodier) is grade toward; look key/by only with a number. Add only what the ask says; never invent names.',
    'Layers (the frame shown in the Viewer): outline picks a thing in the frame (the guy on the left → what person, where left; the second person → n 2; the plant → what thing, match plant; let go → what none). remove / erase / take out + a thing in the frame is outline then erase; with shots, clips, "this one" or "from the timeline" it is drop. "but keep the plant" / "not the plant" after a removal is front; "take the bag too" is front v false. follow / track it is follow; save the matte is matte. A look word or number on a thing (warmer on the person) is mask.',
  ].join('\n');
}

// k worked rows from train, one per family, spread across cats (fixed order: stable prompt, cacheable prefix).
export function shots(rows, k = 24) {
  const byCat = {}; for (const r of rows) if (r.split === 'train') (byCat[r.cat] ||= new Map()).set(r.family, r);
  const lists = Object.values(byCat).map(m => [...m.values()]), out = [];
  for (let i = 0; out.length < k && lists.some(l => l.length > i); i++) for (const l of lists) if (l[i] && out.length < k) out.push(l[i]);
  return out;
}
export const system = (rows, k) => card() + '\nExamples:\n' + shots(rows, k).map(r => r.ask + ' → ' + JSON.stringify(r.program)).join('\n');
