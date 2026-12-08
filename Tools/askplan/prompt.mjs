// The planner's prompt (SPEC §6 stage 4): the language card (what a program may say), a few worked rows from the train split,
// the state card, the ask. The same prompt goes to every runner (Foundation Models, LM Studio, MLX), so their numbers compare.
import { OPS, REFS, REGION, BY, KEYS } from './lang.mjs';

export function languageCard() {
  const ops = Object.entries(OPS).map(([k, o]) => k + (o.target ? ' on' : '') + Object.entries(o.args).map(([a, t]) => ' ' + a + (t.req ? '' : '?') + ':' + t.t.replace(/^enum:/, '').replace(/^int:|^num:/, 'n ')).join('')).join('\n');
  return `You turn a photographer's ask about the photos in Lumina's Sort step into ONE program, as JSON, and nothing else.
A program: {"v":1,"do":[statement,…]}. Statements:
 {"let":"name","be":SET}  {"op":OP,"on":SET,…args}  {"for":"x","in":{"groups":BY,"in":SET},"do":[…]}
 {"if":{"empty":SET} or {"count":SET,"op":"<|<=|>|>=|=","v":n},"then":[…],"else":[…]}
 {"ask":"one short question","choices":["…","…"]}  (when it is truly unclear who or what; nothing else runs)
 {"cant":"what can't be done, ≤ 60 chars"}  (for any part no op does; never invent an op)
SET: a reference ${REFS.filter(r => r !== '@person').join(' ')} | "$name" | {"where":PRED,"in":SET?} | {"match":"what it looks like","in":SET?} (image match)
 | {"best":KEY,"n":N,"per":BY?,"in":SET?} | {"spread":N,"per":BY,"key":KEY,"in":SET?} | {"edge":"first|last","n":N,"in":SET?}
 | {"and":[SET,SET]} | {"or":[SET,SET]} | {"minus":[SET,SET]} | {"regions":"${REGION.join('|')}","who":"Name|@person"?,"in":SET?} | {"of":"photos|stacks|rows","in":SET}
 Without "in", a SET reads what the canvas shows.
PRED: {"is":"sharp|soft|retake|dark|bright|tall|wide|kept|unkept|stacked|single|made"} {"has":"sky|people|faces|text|dust|person"}
 {"tag":"vision label"} {"text":"words read in the photo"} {"person":"Name"|"@person"} {"focus":"on|behind"} {"hi":"blown|fixable|gone|none"}
 {"sky":"blue|grey|white|warm|dark"} {"eyes":"open|shut"} {"expo":"lift|clean|grain|ok"} {"time":{"from":"hh:mm","to":"hh:mm"}} {"part":"morning|midday|afternoon|evening|night"}
 {"body":"…"} {"lens":"…"} {"num":{"k":"sharp|subject|light|faces|fl|iso|dust","op":">","v":0.5}} {"not":PRED} {"all":[PRED,…]} {"any":[PRED,…]}
BY: ${BY.join('|')} | {"minutes":n}    KEY: ${KEYS.join('|')}
References: @this = the cursor's photo (a closed stack: all of it) · @these = the selection, else the last result, else what shows · @here = the cursor's row
 @last = the last turn's result · @kept = keepers · @screen = what shows · @person (only in person/who) = her/him/them, a person
OPS (on = a SET; ? = optional):
${ops}
Rules: use only these ops, keys and words. Words for what a photo shows go in "match". "by the hour" / "every 20 minutes" = breaks (sec).
"sharpest/best of each burst" = keep {"best":…,"per":"stack","in":{"where":{"is":"stacked"}}}. A look key: ev wb tint con hl sh wh bl vib sat clr dhz shp nr vig (wb in kelvin steps: warmer = +400).
Never keep, un-keep, change a look, crop, heal, remove, stitch or export unless the ask says so. Nothing leaves the Mac: email, upload, share, print orders = cant.
Answer with the JSON program only.`;
}

export function fewShot(rows, n = 14) {
  const pickCats = ['find', 'arrange', 'canvas', 'decide', 'view', 'transform', 'compose', 'create', 'query', 'chain', 'followup', 'clarify', 'decline'];
  const out = []; for (const c of pickCats) { const r = rows.find(r => r.split === 'train' && r.kind === 'seed' && r.cat === c && !r.turns); if (r) out.push(r); if (out.length >= n) break; }
  return out;
}

export function messages(row, stateCard, shots) {
  const ex = shots.map(r => 'ASK: ' + r.ask + (r.ctx ? '   (context: ' + JSON.stringify(r.ctx) + ')' : '') + '\n' + JSON.stringify(r.program)).join('\n\n');
  return { system: languageCard() + '\n\nEXAMPLES\n' + ex, user: 'STATE\n' + stateCard + '\n\nASK: ' + row.ask };
}

// the first JSON object in a model's text (fences, prose and thinking around it are dropped)
export function extract(text) {
  const t = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, ''); const i = t.indexOf('{'); if (i < 0) return null;
  let d = 0, inS = false, esc = false; for (let j = i; j < t.length; j++) { const c = t[j]; if (inS) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inS = false; continue; }
    if (c === '"') inS = true; else if (c === '{') d++; else if (c === '}' && --d === 0) { try { return JSON.parse(t.slice(i, j + 1)); } catch { return null; } } }
  return null;
}
