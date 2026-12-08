// Built by Tools/videoeval/ask/build-browser.mjs from rules.mjs (a9b00b5ebded). Do not edit: change rules.mjs and rebuild.
(function () {
'use strict';
const STOP = new Set(["the","a","an","of","from","out","to","into","by","every","each","everything","anything","we","you","im","i","it","its","they","them","us","our","anyone","someone","some","any","all","my","me","with","in","on","at","where","that","which","is","are","there","theres","shot","shots","clip","clips","footage","moment","moments","one","ones","bit","bits","part","parts","stuff","thing","things","just","only","show","find"]);
const sing = w => w.length > 3 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && /(ss|us|is)$/.test(w) ? w : w.length > 3 && w.endsWith('es') && /(sh|ch|x|s)es$/.test(w) ? w.slice(0, -2) : w.length > 2 && w.endsWith('s') ? w.slice(0, -1) : w;
const phrase = s => String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w && !STOP.has(w)).map(sing).sort().filter((w, i, L) => L.indexOf(w) === i).join(' ');
// The rules fast path for video asks: keywords and patterns → a program in ops.json's language, or null.
// Written against the vocabulary and the train rows only (held rows are scored, never read while writing rules).
// The card (people, places, songs, branches) stands in for what the page knows about the shoot.

const CARD = { people: ['priya', 'arjun'], places: ['big bend', 'terlingua'], songs: ['holocene', 'river', 'lofi'], branches: ['main', 'short'],
  bodies: { a7s3: 'a7s3', a7siii: 'a7s3', 'a7 s3': 'a7s3', a7m3: 'a7m3', a7iii: 'a7m3' } };
const TL = '@timeline';
let ON_TL = false;  // the ask comes from the Reel (plan's ctx.surface 'timeline'): set by plan for one call
// A name in the text. A one-letter name (the Reel's lanes are a, b, c) counts only beside a naming word, so the article
// "a" is never branch a: "version b", "song b", "into b", "b version".
const NAMEW = { branch: ['version|branch|lane|reel|into|onto|use|show|keep|drop|fold|make', 'version|branch|lane|reel'], song: ['song|track|play|with', 'song|track'] };
const hasName = (n, c, kind = 'branch') => n.length > 1 ? new RegExp('\\b' + n + '\\b').test(c)
  : new RegExp('\\b(?:' + NAMEW[kind][0] + ') ' + n + '\\b|\\b' + n + ' (?:' + NAMEW[kind][1] + ')\\b').test(c);
const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5, second: 2 };
const num = s => s == null ? null : NUMW[s] ?? +s;

const PRED = [  // [regex, predicate] — first match wins per span; spans are removed from the content
  [/\b(?:slow[ -]?mo(?:tion)?|slomo)\b/, { is: 'slowmo' }],
  [/\b(?:s-?log|log)\b/, { is: 'log' }],
  [/\b(?:havent used|haven't used|not on the timeline|unused)\b/, { is: 'unused' }],
  [/\b(?:used ones|are on the timeline)\b/, { is: 'used' }],
  [/\b(?:accidental|pocket shots?|junk|mistakes|accidents)\b/, { is: 'accidental' }],
  [/\b(?:underexposed|too dark|dark)\b/, { is: 'dark' }],
  [/\b(?:best takes?|best of each take|best take of each)\b/, { take: 'best' }],
  [/\b(?:other takes|retakes|dupes|duplicates)\b/, { take: 'other' }],
  [/\b(?:takes|repeated shots|same shot twice)\b/, { take: 'any' }],
  [/\b(?:maybes|maybe clips)\b/, { mark: 'maybe' }],
  [/\b(?:keepers|kept|i kept)\b/, { mark: 'keep' }],
  [/\b(?:undecided|havent marked|haven't marked)\b/, { mark: 'none' }],
  [/\b(?:shak(?:y|ey|e))\b/, { motion: 'shake' }],
  [/\b(?:pans|panning|where i pan|pan)\b/, { motion: 'pan' }],
  [/\b(?:walk and talk|walking|walk)\b/, { motion: 'walk' }],
  [/\b(?:steady|tripod)\b/, { motion: 'steady' }],
  [/\b(?:driving|while driving)\b/, { motion: 'drive' }],
  [/\b(?:static|locked off|nothing moves)\b/, { motion: 'still' }],
  [/\b(?:talking to (?:the )?camera)\b/, null],  // a content phrase, not speech
  [/\b(?:someone (?:is )?talking|someone talks|talking|speech)\b/, { sound: 'speech' }],
  [/\b(?:music playing|music)\b/, { sound: 'music' }],
  [/\b(?:hear (?:the )?(?:water|waves|ocean)|sound like the ocean)\b/, { sound: 'water' }],
  [/\b(?:windy|wind noise|wind)\b/, { sound: 'wind' }],
  [/\b(?:quiet|silent)\b/, { sound: 'quiet' }],
  [/\b(?:crowd noise|hear a crowd|crowd)\b/, { sound: 'crowd' }],
  [/\b(?:people laugh(?:ing)?|laughing|laughs?|laugh)\b/, { sound: 'laugh' }],
  [/\b(?:golden hour|magic hour)\b/, { light: 'golden' }],
  [/\b(?:blue hour)\b/, { light: 'blue' }],
  [/\b(?:at night|night)\b/, { light: 'night' }],
  [/\b(?:backlit|into the sun)\b/, { light: 'backlit' }],
  [/\b(?:harsh(?: midday)? light|harsh)\b/, { light: 'harsh' }],
  [/\b(?:indoor|inside)\b/, { light: 'indoor' }],
  [/\b(?:morning|midday|afternoon|evening)\b/, m => ({ part: m[0] })],
  [/\bday (\d+|two|three|one)\b|\bthe (second|third) day\b/, m => ({ day: num(m[1] || { second: 2, third: 3 }[m[2]]) })],
  [/\b(?:no ppl|without people|no people|nobody)\b/, '!people'],
  [/\b(?:people|ppl)\b/, { has: 'people' }],
  [/\b(?:faces?|a face)\b/, { has: 'faces' }],
];
const STOPV = /\b(?:with the camera|from the car while|from the car|in the background|nothing|nearly|im|tripod-|you|anyone|show me|show|find|give me|where is|where|the|a|an|clips?|shots?|ones?|stuff|pls|please|only|just|all|everything|anything|every|each|with|in it|in|of|from|on|that|which|are|is|there|theres|me|my|i|some|any|footage|bits?|parts?|and|or|but|no|without|\?+|,|\.|!)\b/g;

function clock(h, m, ampm) { h = +h; m = m ? +m : 0; if (ampm === 'am') { if (h === 12) h = 0; } else if (ampm === 'pm' || h < 12) { if (h < 12) h += 12; } return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0'); }

// The target of a clause: an expression or null. Returns {on, rest} where rest is the clause with the target removed.
function target(c) {
  let s = ' ' + c + ' ';
  const preds = [], neg = [];
  // references
  if (/\b(?:this one|this clip|this shot|this)\b/.test(s) && !/\b(?:like this|to this|copy this|this look)\b/.test(s)) return { on: '@this' };
  if (/\b(?:these|selected)\b/.test(s)) return { on: '@these' };
  // time / duration / fps
  let m;
  if ((m = s.match(/\b(?:under|shorter than|less than) (\d+(?:\.\d+)?) ?(?:s|sec|secs|seconds)?\b/))) { preds.push({ num: { k: 'dur', op: '<', v: +m[1] } }); s = s.replace(m[0], ' '); }
  if ((m = s.match(/\b(?:longer than|over|more than) (\d+(?:\.\d+)?) ?(?:s|sec|secs|seconds)?\b/))) { preds.push({ num: { k: 'dur', op: '>', v: +m[1] } }); s = s.replace(m[0], ' '); }
  if ((m = s.match(/\b(\d{2,3}) ?(?:p|fps)\b/))) { preds.push({ num: { k: 'fps', op: '>=', v: +m[1] } }); s = s.replace(m[0], ' ').replace(/\bor more\b/, ' '); }
  if ((m = s.match(/\b(?:between|from) (\d{1,2})(?::(\d\d))? ?(am|pm)? (?:and|to) (\d{1,2})(?::(\d\d))? ?(am|pm)?\b/))) { preds.push({ time: { from: clock(m[1], m[2], m[3] || m[6]), to: clock(m[4], m[5], m[6]) } }); s = s.replace(m[0], ' '); }
  if ((m = s.match(/\bafter (\d{1,2})(?::(\d\d))? ?(am|pm)?\b/))) { preds.push({ time: { from: clock(m[1], m[2], m[3]) } }); s = s.replace(m[0], ' '); }
  if ((m = s.match(/\bbefore (\d{1,2})(?::(\d\d))? ?(am|pm)?\b/))) { preds.push({ time: { to: clock(m[1], m[2], m[3]) } }); s = s.replace(m[0], ' '); }
  // speech / sound content
  if ((m = s.match(/\b(?:i say|say) "?([^"]+?)"?\s*$/)) || (m = s.match(/"([^"]+)"/))) { preds.push({ says: m[1].trim() }); s = s.replace(m[0], ' '); }
  let aspect = null;
  if ((m = s.match(/\b(?:talk|talking|conversation) about (.+)$/))) { aspect = 'speech'; s = s.replace(m[0], ' ' + m[1] + ' '); }
  else if (/\b(?:hear|sound|barking|barks|bells)\b/.test(s) && !preds.length) { const t = s.replace(/\b(?:where you can hear|you can hear|can hear|hear|sound|where)\b/g, ' '); if (!PRED.some(([re, p]) => p && re.test(t) && p.sound)) { aspect = 'sound'; s = t; } }
  // people, places, bodies from the card
  for (const n of CARD.people) if (new RegExp('\\b' + n + '\\b').test(s)) { preds.push({ person: n }); s = s.replace(new RegExp('\\b' + n + '\\b'), ' '); }
  for (const n of CARD.places) if (s.includes(n)) { preds.push({ place: n }); s = s.replace(n, ' '); }
  for (const [k, v] of Object.entries(CARD.bodies)) if (new RegExp('\\b' + k + '\\b').test(s)) { preds.push({ body: v }); s = s.replace(new RegExp('\\b' + k + '\\b'), ' '); }
  // fixed predicates
  if (aspect !== 'sound') for (const [re, p] of PRED) {
    const mm = s.match(re); if (!mm) continue;
    if (p === null) continue;
    s = s.replace(mm[0], ' ');
    if (p === '!people') neg.push({ has: 'people' }); else preds.push(typeof p === 'function' ? p(mm) : p);
  }
  // timeline scope
  let inTL = false;
  if (/\b(?:on the timeline|on the timline|the timeline|from the timeline|from the edit|the edit|in the edit|the whole thing|whole edit|everything in the edit)\b/.test(s)) { inTL = true; s = s.replace(/\b(?:on|from|in|to)? ?the (?:timeline|timline|edit|whole thing)\b|\bwhole edit\b/g, ' '); }
  const content = s.replace(/["'?]/g, ' ').replace(STOPV, ' ').replace(/\s+/g, ' ').trim().replace(/(?:^|\s)(?:at|in|on|of|with|from|during|by)$/, '').trim();
  const parts = [];
  if (content && phrase(content)) {
    const ors = content.split(/ (?:or|and) /);
    if (/ or /.test(' ' + c + ' ') && !/ or more/.test(c) || (ors.length > 1)) parts.push({ or: ors.map(x => ({ match: x, ...(aspect ? { aspect } : {}) })) });
    else parts.push({ match: content, ...(aspect ? { aspect } : {}) });
  }
  for (const p of preds) parts.push({ where: p });
  let on = parts.length === 0 ? null : parts.length === 1 ? parts[0] : { and: parts };
  if (on && on.or && on.or.length === 1) on = on.or[0];
  if (on && neg.length) on = { minus: [on, { where: neg[0] }] };
  else if (!on && neg.length) on = { where: { not: neg[0] } };
  if (inTL) on = on ? (on.match || on.where ? { ...on, in: TL } : { and: [on, TL] }) : TL;
  return { on };
}

// best / edge / spread wrappers around a target
function rank(c, on) {
  let m;
  const KEY = [[/\b(?:steadiest|most steady|steady)\b/, 'steady'], [/\b(?:sharpest|crispest|focus)\b/, 'sharp'], [/\b(?:longest)\b/, 'dur'], [/\bbest\b/, 'score']];
  const per = /\b(?:of each chapter|per chapter|each chapter)\b/.test(c) ? 'chapter' : null;
  if ((m = c.match(/\b(\d+|two|three|four|five|ten) clip story|(\d+|ten) clips that tell/))) return { spread: num(m[1] || m[2]), per: 'chapter' };
  if ((m = c.match(/\b(?:the )?(first|last) (\d+|five|ten|two|three)?\b/)) && !/\bfirst shot\b/.test(c)) return { edge: m[1], n: num(m[2]) || 1, ...(on && on !== '@all' ? { in: on } : {}) };
  if ((m = c.match(/\blast (?:clip|thing)\b/))) return { edge: 'last', n: 1 };
  for (const [re, k] of KEY) {
    if (!re.test(c)) continue;
    if (k !== 'score' && !/\b(?:best|\d+|two|three|five|one|the steadiest|the sharpest|which|of each)\b/.test(c)) return null;
    m = c.match(/\b(\d+|two|three|four|five|one)\b(?! ?(?:sec|s\b|seconds|options|versions|looks|grades|film))/);
    const n = m ? num(m[1]) : 1;
    return { best: k, n, ...(per ? { per } : {}), ...(on && on !== '@all' ? { in: on } : {}) };
  }
  return null;
}
const stripRank = c => c.replace(/\b(?:the )?(?:\d+|two|three|four|five|one) (?:best|steadiest|sharpest)\b|\b(?:best|steadiest|sharpest|most steady|crispest)\b(?: (?:\d+|two|three|four|five|one)\b)?|\b(?:of each chapter|per chapter|each chapter|one per chapter)\b|\bwhich\b/g, ' ').replace(/\b(?:the )?(?:first|last) (?:\d+|five|ten|two|three)\b|\blast (?:clip|thing)\b/g, ' ');

const TOWARD = [[/\bwarm(?:er)?\b|\bwarm (?:this|me)? ?up\b/, 'warm'], [/\bcool(?:er)?\b|\bcool down\b/, 'cool'], [/\bmood(?:y|ier)\b/, 'moody'], [/\bfilm(?:ic)?\b/, 'filmic'],
  [/\bblack and white\b|\bb ?& ?w\b|\bbw\b/, 'bw'], [/\bteal(?: and)? orange\b|\bteal\b/, 'tealorange'], [/\bnatural\b/, 'natural'], [/\bpunchy\b/, 'punchy'], [/\bfaded\b/, 'faded'],
  [/\bbright(?:en|er)\b/, 'bright'], [/\bdark(?:en|er)\b/, 'dark']];
const towardOf = c => { for (const [re, w] of TOWARD) if (re.test(c)) return w; return null; };
const optN = c => { const m = c.match(/\b(\d+|two|three|four|five|six) (?:options|versions|looks|grades|variants|warm|film|filmic|warmer|natural|teal)|\btry (\d+|two|three)\b|\b(\d+|three|two)(?: options)?$/); return m ? num(m[1] || m[2] || m[3]) : null; };
const LOOKK = { ev: 'ev', exposure: 'ev', wb: 'wb', sat: 'sat', saturation: 'sat', con: 'con', contrast: 'con', vib: 'vib', vibrance: 'vib' };

// ---- layers: the Viewer's Outline on the frame shown (docs/video/ask-ops.md, Layers L1–L7) -------------------------
// Read only off the Reel: with surface 'timeline' none of this runs, so the Reel's line plans as it did. A look word or
// number said of a thing is mask (L5), and shots / clips / "this one" / the timeline are the timeline's (L1).
const LOOKISH = /\b(?:desaturate|saturation|sat|ev|exposure|lift|contrast|wb|grades?|looks?|lighter)\b|[+-]\d/;
const hasLook = c => !!towardOf(c) || LOOKISH.test(c);
const CLIPISH = /\b(?:shots?|clips?|footage|takes|ones|timeline|edit|versions?|branch|lane|song|music|audio|sound|captions?|subtitles?|titles?|keepers|maybes|marks|these|selected|this (?:one|shot|clip))\b/;
const THRU = / through (?:the|this) (?:whole )?(?:clip|shot)\b/;
const ORDW = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, fifth: 5, '5th': 5 };
const WHERE = [[/\b(?:on|at|to|in) the left(?: side)?\b|\bleft(?:most)?\b/, 'left'], [/\b(?:on|at|to|in) the right(?: side)?\b|\bright(?:most)?\b/, 'right'],
  [/\bin the (?:middle|centre|center)\b|\b(?:middle|centre|center)\b/, 'middle'], [/\b(?:at|on|near) (?:the )?top\b|\btop\b/, 'top'], [/\b(?:at|on|near) (?:the )?bottom\b|\bbottom\b/, 'bottom'],
  [/\b(?:biggest|largest|big|large)\b/, 'biggest'], [/\b(?:smallest|tiniest|small|little|tiny)\b/, 'smallest']];
const NOTNAME = /^(?:it|that|this|them|those|these|me|us|you|and|or|then|too|out|up|off|here|there|everything|anything|something|nothing|more|less|go|goes|keep|in|on|at|front)$/;

// A noun phrase → the arguments outline and front share ({what, n?, where?, match?}), or null.
function layerOf(x) {
  let s = ' ' + x.trim() + ' ', where = null, n = null, m;
  for (const [re, w] of WHERE) if ((m = s.match(re))) { where = w; s = s.replace(m[0], ' '); break; }
  if ((m = s.match(/\b(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th)\b/))) { n = ORDW[m[1]]; s = s.replace(m[0], ' '); }
  else if ((m = s.match(/\b(?:number |no )?(\d{1,2})\b/))) { n = +m[1]; s = s.replace(m[0], ' '); }
  if (n != null && (n < 1 || n > 40)) return null;
  s = s.replace(/\b(?:the|that|a|an|all|of|side)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const more = { ...(n ? { n } : {}), ...(where ? { where } : {}) };
  if (/^(?:person|guy|man|woman|girl|boy|kid|someone|him|her|lady|dude|child)$/.test(s)) return { what: 'person', ...more };
  if (/^(?:everyone|everybody|people|persons)$/.test(s)) return { what: 'people', ...more };
  if (/^(?:subject|main thing|main subject|main one)$/.test(s)) return { what: 'subject', ...more };
  if (s === 'sky') return { what: 'sky', ...more };
  if (/^(?:background|backdrop|bg)$/.test(s)) return { what: 'background', ...more };
  if (/^(?:|things?|one|objects?)$/.test(s)) return n || where ? { what: 'thing', ...more } : null;
  const ws = s.split(' ');
  if (ws.length > 3 || ws.some(w => !/^[a-z][a-z-]*$/.test(w) || NOTNAME.test(w))) return null;
  return { what: 'thing', ...more, match: s };
}

// One part of a layer ask → its statements, or null. had: an outline or an erase came earlier in the same ask.
function layerPart(c, had) {
  let m, L;
  if (/\bmatte\b/.test(c) && /^(?:save|export|write|make|render)\b/.test(c) || /^(?:save|export|write)(?: out)? (?:the |a )?mask\b/.test(c)) return [{ op: 'matte' }];
  if (/^(?:let go|let it go|deselect|unselect|(?:clear|drop) the (?:outline|selection|pick))(?: of (?:it|that|him|her))?$/.test(c)) return [{ op: 'outline', what: 'none' }];
  if (/^(?:stop|dont|don't|do not|no more)\b.*\b(?:follow|track)/.test(c)) return [{ op: 'follow', v: false }];
  // front: it goes too (v false), or it stays in front of the removal
  if (((m = c.match(/^(?:and |but )?(?:take|remove|erase|get rid of|heal out|lose) (.+?) (?:too|as well|also)$/) || c.match(/^(?:and |but )?(.+?) (?:goes|go) (?:too|as well|also)$/)) || had && (m = c.match(/^(?:and |but )?(.+?) (?:too|as well|also)$/))) && (L = layerOf(m[1]))) return [{ op: 'front', ...L, v: false }];
  if ((m = c.match(/^(?:but )?(?:keep|leave) (.+?) in front$/) || c.match(/^(.+?) stays? in front$/) || c.match(/^but (?:keep|leave|not) (.+)$/) || c.match(/^not (.+)$/) || had && c.match(/^(?:keep|leave) (.+)$/)) && (L = layerOf(m[1]))) return [{ op: 'front', ...L }];
  // erase: the pick (it / that), or a thing named first
  if ((m = c.match(/^(?:remove|erase|take out|get rid of|heal out|paint out|delete|lose) (.+)$/) || c.match(/^(?:take|heal|paint) (.+) out$/))) {
    if (/^(?:it|that|them|those)$/.test(m[1])) return [{ op: 'erase' }];
    return (L = layerOf(m[1])) ? [{ op: 'outline', ...L }, { op: 'erase' }] : null;
  }
  // follow: the pick, or a thing named first
  if ((m = c.match(/^(?:follow|track) (.+)$/))) {
    const x = m[1].replace(THRU, '').trim();
    if (/^(?:it|that|them|those|this)$/.test(x) || had && /^(?:him|her)$/.test(x)) return [{ op: 'follow' }];
    return (L = layerOf(x)) ? [{ op: 'outline', ...L }, { op: 'follow' }] : null;
  }
  // outline
  if ((m = c.match(/^(?:outline|select|pick|grab|mask|choose) (.+)$/)) && (L = layerOf(m[1].replace(THRU, '')))) return [{ op: 'outline', ...L }, ...(THRU.test(c) ? [{ op: 'follow' }] : [])];
  return null;
}

// A whole ask about the frame's layers → statements, or null (then the clauses below read it as before).
function layer(c) {
  if (hasLook(c) || CLIPISH.test(c.replace(THRU, ' '))) return null;
  const out = [];
  for (const g of c.split(/\s*(?:,? and then |,? then |, | and | (?=but )| (?=not (?:the|that|a|him|her) ))\s*/).map(x => x.trim()).filter(Boolean)) {
    const st = layerPart(g, out.some(x => x.op === 'outline' || x.op === 'erase'));
    if (!st) return null;
    out.push(...st);
  }
  return out.length ? out : null;
}

// A look said of a thing in the frame that the mask rule's own list (sky, water, faces, car, me) does not hold: one of
// the kinds outline knows, or the noun after mask / follow / track (L5). Off the Reel only.
function lookOnThing(c) {
  if (ON_TL || !hasLook(c) || /\b(?:sky|water|faces?|person in red|car|me)\b/.test(c)) return null;
  const follow = (c.match(/^(?:mask|follow|track) (?:the )?([a-z]+)\b/) || [])[1] || (c.match(/\b(person|background|subject)\b/) || [])[1];
  if (!follow || NOTNAME.test(follow) || CLIPISH.test(follow)) return null;
  return maskSt(c, follow, c.replace(new RegExp('\\b' + follow + '\\b', 'g'), ' ').replace(/\b(?:make|more|less|bit|little|slightly|much|track|down|them|its)\b/g, ' '));
}
// The mask statement for a followed shape: a look key and number, or a look word with n options; on = the clips named
// in what is left of the clause, else this clip.
function maskSt(c, follow, from) {
  let m;
  const look = (m = c.match(/(?:\b(ev|sat|exposure)\s*([+-]\d+(?:\.\d+)?)|([+-]\d+(?:\.\d+)?) (exposure|ev)|\bby ([+-]?\d+(?:\.\d+)?)|\bdesaturate it (\d+))\b/));
  const rest = from.replace(/\b(?:mask|follow|the|sky|water|faces?|person in red|car|me|up|and|it|on|in|a bit|darken|darker|brighten|brighter|warm|warmer|teal|try|\d+|options|looks|keep|lift|by|exposure|desaturate|sat|cool|cooler|edit|everything|but)\b|[+-]?\d+(?:\.\d+)?|[:,]/g, ' ');
  const on = /\bthis\b/.test(c) ? '@this' : /\b(?:timeline|edit|everything)\b/.test(c) ? TL : target(rest).on || '@this';
  const st = { op: 'mask', on, follow };
  if (look) { st.key = LOOKK[look[1] || look[4]] || (look[6] ? 'sat' : 'ev'); st.by = look[6] ? -look[6] : +(look[2] || look[3] || look[5]); }
  else { st.toward = towardOf(c); const n = optN(c); if (n) st.n = n; }
  return [st];
}

function clause(c, ctx) {
  c = c.trim(); let m;
  if (!c) return [];
  // declines
  if (/\b(?:upload|youtube|instagram|post (?:this|it)|send it to)\b/.test(c)) return [{ cant: 'nothing leaves the Mac' }];
  if (/\b(?:voiceover|voice over|narration|record)\b/.test(c)) return [{ cant: 'no voiceover recording' }];
  // n options for the previous grade / mask
  if (/^(?:give me |try )?(\d+|two|three|four) (?:options|versions|looks)$|^try (\d+|two|three)$/.test(c) && ctx.last && /grade|mask/.test(ctx.last.op)) { ctx.last.n = num((c.match(/(\d+|two|three|four)/) || [])[1]); return []; }
  if (/^(?:give me |try )?(\d+|two|three|four) \w+ (?:options|looks|grades)$/.test(c) && ctx.last && /grade|mask/.test(ctx.last.op)) { ctx.last.n = num(c.match(/(\d+|two|three|four)/)[1]); if (!ctx.last.toward && !ctx.last.key) ctx.last.toward = towardOf(c); return []; }
  // pronoun-only ask
  if (/^(?:add|trim|put) (?:them|those|it)\b/.test(c) && !ctx.prevOn) return [{ ask: 'which clips?' }];
  if (/\b(?:get rid of) (?:the )?(?:junk|accidental|pocket)/.test(c)) return [{ op: 'mark', word: 'cut', on: { where: { is: 'accidental' } } }];
  if (/\btakes? together\b/.test(c)) return [{ op: 'group', by: 'take' }];
  // export
  if (/\b(?:final cut|fcpxml|fcp)\b/.test(c)) return [{ op: 'export', as: 'fcpxml' }];
  if (/\b(?:render|export|video file|mp4)\b/.test(c)) { const b = CARD.branches.find(n => n !== 'main' && hasName(n, c)); return [{ op: 'export', as: 'mp4', ...(b ? { name: b } : {}) }]; }
  // the Reel (timeline worker's asks): a shot named by this / that is dropped; a song or cut named in these two forms is
  // taken as named even when the card doesn't list it (the page answers "not loaded" / "no cut named …")
  if (ON_TL && (m = c.match(/^(?:drop|take out|remove|delete|pull|lose) (?:this|that|it)(?: (?:shot|clip|one))?$/))) return [{ op: 'drop', on: '@this' }];
  if (ON_TL && (m = c.match(/^(?:try|hear) (?:it|this|that|the cut) with (?:the )?(?:song |track )?([a-z0-9][\w-]*)(?: (?:song|track))?$/)) && !STOPW.has(m[1])) return [{ op: 'branch' }, { op: 'song', name: m[1] }];
  if (ON_TL && (m = c.match(/^fold (?:it |this |that )?(?:into|onto) (?:the )?(?:version |branch |cut )?([a-z0-9][\w-]*)$/))) return [{ op: 'fold', name: m[1], v: 'adopt' }];
  // off the Reel the removal verbs name a thing in the frame (layer, above); said of this shot / clip / one they stay drop (L1)
  if (!ON_TL && (/^(?:drop|remove|erase|delete|take out|get rid of|lose) this(?: (?:shot|clip|one))?(?: (?:from|off) the (?:timeline|edit))?$/.test(c) || /^take this(?: (?:shot|clip|one))? (?:out|off)(?: (?:of )?the (?:timeline|edit))?$/.test(c))) return [{ op: 'drop', on: '@this' }];
  // branches
  const bname = CARD.branches.find(n => hasName(n, c));
  if ((m = c.match(/^(?:try|hear) (?:it|this|that|the cut) with (?:the )?(?:song |track )?(\w+)(?: (?:song|track))?$/)) && CARD.songs.includes(m[1])) return [{ op: 'branch' }, { op: 'song', name: m[1] }];
  if ((m = c.match(/\bfold (?:it |this |that )?(?:into|onto) (?:the )?(\w+)\b/)) && CARD.branches.includes(m[1])) return [{ op: 'fold', name: m[1], v: 'adopt' }];
  if ((m = c.match(/\b(?:keep|make) (?:the )?(?:version |branch )?(\w+)(?: version)? (?:as )?(?:the )?main\b/)) && CARD.branches.includes(m[1])) return [{ op: 'fold', name: m[1], v: 'adopt' }];
  if ((m = c.match(/\b(?:drop|get rid of|fold) (?:the )?(?:version |branch )?(\w+)(?: version| branch)?/)) && CARD.branches.includes(m[1])) return [{ op: 'fold', name: m[1], v: 'drop' }];
  if (/\b(?:back to|switch to|go to|show (?:the )?main|show the \w+ version)\b/.test(c) && bname) return [{ op: 'use', name: bname }];
  const songs = CARD.songs.filter(n => hasName(n, c, 'song'));
  if (/\bversions\b/.test(c) && songs.length > 1) return songs.flatMap((s, i) => [{ op: 'branch', name: s, ...(i ? { from: 'main' } : {}) }, { op: 'song', name: s }]);
  const out = [];
  if (/\b(?:second version|another version|new version|branch|a version|\w+ version,)\b/.test(c) || /^a short version\b/.test(c)) {
    m = c.match(/\b(?:called|named|branch) (\w+)\b/) || c.match(/^a (\w+) version\b/);
    const nm = m && m[1] !== 'this' ? m[1] : null;
    out.push({ op: 'branch', ...(nm ? { name: nm } : {}) });
    c = c.replace(/\b(?:make|try|a|another|second|new) ?(?:version|branch)\b.*?(?=\bwith\b|$)|\bbranch(?: \w+)?\b|^a \w+ version\b/g, ' ').trim();
    c = c.replace(/^\s*(?:make|try|a|another|,)\s*/g, '').replace(/^\s*(?:make|try|a|another)\s*$/, '').trim();
    if (!c) return out;
    return out.concat(clause(c, ctx));
  }
  // song
  if (songs.length || /\b(?:song|track|music)\b/.test(c) && /\b(?:put|add|lane|on|as)\b/.test(c) && !/\bmusic playing|background\b/.test(c)) {
    if (!songs.length) return [{ ask: 'which song?' }];
    const lane = (m = c.match(/\blane (\d|two|three)\b/)) ? num(m[1]) : null;
    const to = CARD.branches.find(n => n !== 'main' && new RegExp('\\b(?:on|to) (?:the )?(?:version |branch )?' + n + '\\b').test(c));
    out.push({ op: 'song', name: songs[0], ...(lane ? { lane } : {}), ...(/\b(?:keep my cuts|follows the cuts)\b/.test(c) ? { pin: 'shots' } : {}), ...(to ? { to } : {}) });
    return out;
  }
  if (/\badd some music\b/.test(c)) return [{ ask: 'which song?' }];
  // copy look
  if (/\b(?:copy|paste) this (?:look|grade)\b/.test(c)) return [{ op: 'copylook', on: '@these', from: '@this' }];
  // sync / mute / speed
  if (/\b(?:sync|line up the audio|line them up)\b/.test(c)) {
    const t = /\btimeline\b/.test(c) ? TL : /\bthese\b/.test(c) ? '@these' : /\bthem\b|^sync$/.test(c) && ctx.prevOn ? '@last' : '@all';
    return [{ op: 'sync', on: t, ...(/\b(?:timecode|clock)\b/.test(c) ? { by: 'time' } : {}) }];
  }
  if (/\b(?:unmute|sound back)\b/.test(c)) return [{ op: 'mute', on: target(c).on || '@this', v: false }];
  if (/\b(?:mute|kill the audio)\b/.test(c)) { const t = target(c.replace(/\b(?:mute|kill the audio on)\b/g, ' ')).on; return [{ op: 'mute', on: t && t !== TL ? (t.where ? { ...t, in: TL } : t) : TL }]; }
  if ((m = c.match(/\b(?:half speed|50% speed|(\d+(?:\.\d+)?)x|double speed)\b/))) {
    const x = /half|50%/.test(m[0]) ? 0.5 : /double/.test(m[0]) ? 2 : +m[1];
    const t = target(c.replace(/\b(?:slow|speed up|the|to|at|half speed|50% speed|double speed|on|\d+x)\b/g, ' ')).on;
    return [{ op: 'speed', on: t && t.where ? { ...t, in: TL } : t || TL, x }];
  }
  // captions
  if (/\b(?:caption|captions|subtitle|subtitles|title|lower third)\b/.test(c)) {
    const q = c.match(/"([^"]+)"/);
    if (/\blower third\b/.test(c)) { const text = q ? q[1] : (c.match(/^put (.+?) as a lower third/) || [])[1]; return [{ op: 'caption', on: '@this', from: 'text', text, style: 'lower' }]; }
    if (/\btitle\b/.test(c) && !/\bsubtitle/.test(c)) { const text = q ? q[1] : (c.match(/\btitle (.+)$/) || [])[1]; return [{ op: 'caption', on: { edge: 'first', in: TL }, from: 'text', text: text && text.replace(/ on the first shot$/, ''), style: 'title' }]; }
    if (/\b(?:them|with captions)\b/.test(c) && ctx.prevOn) return [{ op: 'caption', on: '@last' }];
    const t = target(c.replace(/\b(?:add|caption|captions|subtitle|subtitles|from what i say|on|only where|the whole thing)\b/g, ' ')).on;
    return [{ op: 'caption', on: t === '@these' ? t : t && t.where ? { ...t, in: TL } : TL }];
  }
  // trim
  if (/\b(?:first|last) \d+ ?(?:s|sec|secs|seconds)\b/.test(c) && /\bthis\b/.test(c)) { const m2 = c.match(/\b(first|last) (\d+) ?(?:s|sec|secs|seconds)\b/); return [{ op: 'trim', on: '@this', sec: +m2[2], keep: m2[1] === 'first' ? 'head' : 'tail' }]; }
  if (/\b(?:trim|on the beat|land on beats|cut each one down|sec each|make all shots|seconds each|best \d+ sec|its best|cut to the beat|trimmed)\b/.test(c)) {
    if (/\bbeats?\b/.test(c)) return [{ op: 'trim', on: TL, to: 'beats' }];
    const sec = (m = c.match(/\b(\d+(?:\.\d+)?) ?(?:s|sec|secs|seconds)\b/)) ? +m[1] : null;
    const keep = /\bbest\b/.test(c) ? 'best' : /\bfirst\b/.test(c) ? 'head' : /\blast\b/.test(c) ? 'tail' : null;
    const self = /\bthis\b/.test(c) ? '@this' : ctx.prevOn && /\b(?:them|each)\b/.test(c) ? '@last' : TL;
    if (sec) return [{ op: 'trim', on: self, sec, ...(keep ? { keep } : {}) }];
    if (/\bcandidates|found bits|what you found\b/.test(c)) return [{ op: 'trim', on: TL, to: 'moments' }];
    if (ctx.prevOn && !/\b(?:timeline|edit)\b/.test(c)) return [{ op: 'trim', on: '@last', to: 'moments' }];
    const rest = c.replace(/\b(?:trim|trimmed|the shots|shots|down|to|where|just|cut each one|each one|parts|is|the)\b/g, ' ');
    const t = target(rest).on;
    return [{ op: 'trim', on: t ? (t.match || t.where ? { ...t, in: TL } : t) : TL, to: 'moments' }];
  }
  // mask: a region and a look word
  const lot = lookOnThing(c); if (lot) return lot;
  const REG = /\b(?:mask|follow)\b|\b(?:the )?(sky|water|faces?|person in red|car)\b|\bwarm me up\b|\bmask me\b/;
  if (REG.test(c) && (towardOf(c) || /\b(?:mask|follow|desaturate|sat|ev|exposure|lift)\b/.test(c)) && /\b(?:mask|follow|sky|faces?|water|person in red|car|me up|mask me)\b/.test(c)) {
    let follow = (c.match(/\b(sky|water|person in red|car)\b/) || [])[1] || (/\bfaces?\b/.test(c) ? 'face' : /\bme\b/.test(c) ? 'me' : null);
    if (!follow) return [];
    return maskSt(c, follow, ON_TL ? c : c.replace(/\b(?:ev|sat)\b/g, ' '));  // off the Reel a look key is never the clip's name
  }
  // grade / look
  const lk = [...c.matchAll(/\b(wb|sat|ev|con|vib)[: ]?([+-]\d+(?:\.\d+)?)\b|([+-]\d+(?:\.\d+)?) (ev|exposure)\b/g)];
  if (/\b(?:up half a stop|brighten .* by|drop sat by|saturation)\b/.test(c) || lk.length) {
    const t = target(c.replace(/\b(?:wb|sat|ev|con|vib|saturation|drop|by|up|half a stop|brighten|on|everything)\b|[+-]?\d+(?:\.\d+)?|:/g, ' ')).on;
    const on = t && t !== '@all' ? t : TL;
    if (lk.length > 1) return [{ op: 'grade', on, delta: lk.map(x => x[1] + ':' + x[2]).join(' ') }];
    if (lk.length === 1) { const x = lk[0]; return [{ op: 'look', on, key: x[1] || 'ev', by: +(x[2] || x[3]) }]; }
    if (/half a stop/.test(c)) return [{ op: 'look', on, key: 'ev', by: 0.5 }];
    if ((m = c.match(/by (\d+(?:\.\d+)?)/))) { const key = /sat/.test(c) ? 'sat' : 'ev'; return [{ op: 'look', on, key, by: key === 'sat' ? -m[1] : +m[1] }]; }
    if ((m = c.match(/saturation ([+-]\d+)/))) return [{ op: 'look', on, key: 'sat', by: +m[1] }];
  }
  if (/\b(?:match|like this|look like this)\b/.test(c) && /\b(?:this|grade|look)\b/.test(c)) return [{ op: 'grade', on: TL, like: '@this' }];
  const tw = towardOf(c);
  if (tw && /\b(?:grade|grades|warmer|warm|cooler|cool|moodier|moody|film|filmic|looks?|black and white|b ?& ?w|teal|natural|make|options|up|down)\b/.test(c) && !/\bdark clips|the dark ones\b/.test(c)) {
    const rest = c.replace(/\b(?:make|it|more|grade|grades|on|the|whole|edit|warmer|warm|cooler|cool|down|up|moodier|moody|try|film|filmic|looks?|give|me|options|versions|black and white|bw|b ?& ?w|teal|and|orange|natural|a bit|in|\d+|two|three|four|for|clips|this|one)\b|,/g, ' ');
    let on = /\bthis\b/.test(c) ? '@this' : /\b(?:them|on them)\b/.test(c) && ctx.prevOn ? '@last' : /\b(?:timeline|edit)\b/.test(c) ? '@timeline' : target(rest).on;
    if (!on) on = ctx.prevOn ? '@last' : TL;
    const st = { op: 'grade', on, toward: tw }; const n = optN(c); if (n) st.n = n;
    return [st];
  }
  // pronoun-only ask
  if (/^(?:add|trim|put) (?:them|those|it)\b/.test(c) && !ctx.prevOn) return [{ ask: 'which clips?' }];
  // count
  if (/\b(?:how many|count)\b/.test(c)) { const t = target(c.replace(/\b(?:how many|count|are there|have|has|in|on)\b/g, ' ')).on; return [{ op: 'count', on: t || '@all' }]; }
  // decide
  const dec = c.match(/^(cut|keep|maybe|mark|clear|unmark|get rid of)\b/) || c.match(/\b(cut it|cut them)$/);
  if (dec || /\bmark .* maybe\b/.test(c)) {
    const w = dec ? dec[1] : 'mark';
    const rest = c.replace(/^(?:cut|keep|maybe|mark|clear the marks on|clear|unmark|get rid of)\b|\b(?:cut it|cut them|maybe)$|\bmark\b/g, ' ').replace(/\b(?:all|the|everything|it|them|anything)\b/g, ' ');
    let on = target(rest).on || '@these'; const r = /\btakes?\b/.test(rest) ? null : rank(rest, on); if (r) on = r.best ? { ...r, in: target(stripRank(rest)).on || undefined } : r;
    if (on && on.in === undefined) delete on.in;
    if (/cut/.test(w)) return [{ op: 'mark', word: 'cut', on }];
    if (w === 'keep') return [{ op: 'keep', on }];
    if (/clear|unmark/.test(w)) return [{ op: 'mark', word: 'none', on }];
    return [{ op: 'mark', word: 'maybe', on }];
  }
  // timeline edits
  if (/\b(?:take .* off|remove .* from|drop .* from)\b/.test(c) || /^(?:take this off|remove this)\b/.test(c) || !ON_TL && /^(?:erase|delete|get rid of) .* (?:from|off) the (?:timeline|edit)$/.test(c)) {
    if (/\bthis\b/.test(c)) return [{ op: 'drop', on: '@this' }];
    const t = target(c.replace(ON_TL ? /\b(?:take|off|remove|drop|from|the timeline|the edit)\b/g : /\b(?:take|off|remove|drop|erase|delete|get rid of|from|the timeline|the edit)\b/g, ' ')).on;
    return [{ op: 'drop', on: t && (t.match || t.where) ? { ...t, in: TL } : TL }];
  }
  if (/\b(?:reorder|shooting order|chronologically)\b/.test(c) && /\b(?:timeline|edit)\b/.test(c)) return [{ op: 'reorder', on: TL, by: 'time' }];
  const isAdd = /\b(?:add|put|insert|open with|start with|on the timeline|on the timline|to the timeline|into the timeline|on the timeline|to timeline|as a layer|on lane|at the start|open on)\b/.test(c) && !/\b(?:which|show)\b/.test(c);
  if (isAdd) {
    const at = /\b(?:at the start|open with|open on|start with|at the beginning|beginning)\b/.test(c) ? 'start' : /\b(?:here|playhead)\b/.test(c) ? 'here' : null;
    const lane = (m = c.match(/\blane (\d)\b/)) ? +m[1] : /\b(?:layer|above)\b/.test(c) ? 1 : null;
    let rest = c.replace(/\b(?:add|put|insert|open with|open on|start with|at the start|at the beginning|the beginning|beginning|on the timeline|on the timline|to the timeline|into the timeline|to timeline|the timeline|timeline|on a layer above|as a layer over the story|as a layer|layer|on lane \d|here|at the playhead|playhead|pls|on|into|on)\b/g, ' ');
    if (/\b(?:this|these|selected)\b/.test(rest)) return [{ op: 'add', on: target(rest).on, ...(at ? { at } : {}) }];
    if (/\b(?:keepers|everything i kept|kept)\b/.test(rest)) return [{ op: 'add', on: { where: { mark: 'keep' } } }];
    const r = rank(rest, null); const tr = target(stripRank(rest)).on;
    let on = r ? (r.best ? { ...r, ...(tr ? { in: tr } : {}) } : r) : tr;
    if (on && on.edge && on.in === undefined && tr) on.in = tr;
    return [{ op: 'add', on: on || '@these', ...(at ? { at } : {}), ...(lane ? { lane } : {}) }];
  }
  // views
  if (/\b(?:compare|side by side)\b/.test(c)) { const rest = c.replace(/\b(?:compare|side by side|the|two|2)\b/g, ' '); const r = rank(rest + ' 2', null); return [{ op: 'tv', kind: 'compare', on: r ? { ...r, n: 2, in: target(stripRank(rest)).on } : target(rest).on }]; }
  if (/\b(?:play|full screen)\b/.test(c)) { const rest = c.replace(/\b(?:play|full screen|show me)\b/g, ' '); const r = rank(rest, null); return [{ op: 'tv', kind: 'full', on: r ? { ...r, in: target(stripRank(rest)).on } : target(rest).on }]; }
  if (/\bstrip\b/.test(c)) return [{ op: 'tv', kind: 'strip', on: target(c.replace(/\b(?:as a strip|in a strip|line up|strip)\b/g, ' ')).on }];
  // group
  const G = [[/\btakes? together|by take|retakes\b/, 'take'], [/\bchapters?\b/, 'chapter'], [/\bhour\b/, 'hour'], [/\blight\b/, 'light'], [/\bsound|what you hear\b/, 'sound'], [/\bcamera movement|pans walks\b/, 'motion'], [/\bplace|location\b/, 'place']];
  if (/\b(?:group|split|break it up|by|together|chunks|every \d+ minutes)\b/.test(c)) {
    if ((m = c.match(/\b(\d+) ?minute/))) return [{ op: 'group', by: { minutes: +m[1] } }];
    for (const [re, b] of G) if (re.test(c)) return [{ op: 'group', by: b }];
  }
  // order
  const ORD = [[/\b(?:steadiest|steadiness|how steady|steady)\b/, 'steady'], [/\b(?:sharpest|focus|sharpness)\b/, 'sharp'], [/\b(?:longest|length|duration)\b/, 'dur'],
    [/\b(?:oldest|order i shot|chronological)\b/, 'time'], [/\b(?:newest|latest)\b/, 'newest'], [/\b(?:loudest|how loud)\b/, 'loud']];
  const rk = rank(c, null);
  if (!rk) for (const [re, k] of ORD) if (re.test(c) && /\b(?:rank|sort|first|by|sorted)\b/.test(c)) {
    const rest = c.replace(re, ' ').replace(/\b(?:rank|sort|sorted|first|by|how|they are|in the|i shot them|order|chronological|oldest|newest|latest|most)\b|,/g, ' ');
    const t = target(rest).on;
    const o = { op: 'order', by: k, ...(k === 'time' ? { dir: 'asc' } : {}) };
    return t ? [{ op: 'view', on: t }, o] : [o];
  }
  // find
  if (rk) { const t = target(stripRank(c)).on; return [{ op: 'view', on: rk.best ? { ...rk, ...(t ? { in: t } : {}) } : rk.edge && t ? { ...rk, in: t } : rk }]; }
  const t = target(c).on;
  if (t) return [{ op: 'view', on: t }];
  return [];
}

// The names the page knows (people, places, its song library, branch names, bodies) replace the eval's card here.
// plan's second argument is one object for the page's names and the moment's context: {songs, branches, people,
// places, bodies, surface, ref, cursor}. Only the name lists are kept between asks.
const CARD_KEYS = ['people', 'places', 'songs', 'branches', 'bodies'];
function setCard(c) { for (const k of CARD_KEYS) if (c && c[k] != null) CARD[k] = c[k]; }
const STOPW = new Set(['the', 'a', 'an', 'some', 'music', 'song', 'track', 'this', 'that', 'it']);
const esc = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// card.surface 'timeline' (the page's Reel): a clause that only names clips, with no verb, adds them in order (the
// timeline worker's reading of "the elk shots, then the river at golden hour"); "show / find …" still only views.
function plan(ask, card) {
  if (card) setCard(card);
  const onTimeline = card && card.surface === 'timeline'; ON_TL = !!onTimeline;
  let s = ' ' + ask.toLowerCase().replace(/[“”]/g, '"').replace(/[’]/g, "'").replace(/\bpls\b|\bplease\b/g, ' ').replace(/\?{2,}/g, '?').trim() + ' ';
  s = s.replace(/\btimline\b/g, 'timeline').replace(/\bshakey\b/g, 'shaky').replace(/\bteh\b/g, 'the').replace(/\bppl\b/g, 'people');
  const parts = s.split(new RegExp(String.raw`\s*(?:,? and then |,? then | then |, (?=(?:give|try|warm|\d|put|add|cut|keep|trim|sync|caption|best|${CARD.songs.filter(n => n.length > 1).map(esc).join('|') || 'best'}|every|with|rank|three|two)\b)|\band (?=(?:trim|cut to|cut on|sync|caption|give|keep|put|try|warm|grade)\b))\s*`)).filter(Boolean);
  if (!onTimeline) {  // the frame's layers (Viewer), read whole; a look on a thing after mask / follow / track is one clause
    const c0 = s.trim().replace(/[.!?]+$/, '').trim(), L = layer(c0) || /^(?:mask|follow|track)\b/.test(c0) && lookOnThing(c0);
    if (L) return { v: 1, do: L };
  }
  const ctx = { prevOn: null, last: null }; const out = [];
  for (const p of parts) {
    let c = p.trim().replace(/[.!?]+$/, '').trim();
    let st = clause(c, ctx);
    if (onTimeline && st.length === 1 && st[0].op === 'view' && !/^(?:show|find|filter|only|just|which|where|search|look for|see)\b/.test(c)) st = [{ op: 'add', on: st[0].on }];
    for (const x of st) { if (x.on) ctx.prevOn = x.on; ctx.last = x; out.push(x); }
  }
  // "with captions" / "with lofi" tails
  if (!out.length) return null;
  return { v: 1, do: out };
}

const api = { plan: (ask, card) => plan(String(ask || ''), card), setCard, version: 'a9b00b5ebded' };
if (typeof window !== 'undefined') window.LuminaVideoAsk = api;
if (typeof globalThis !== 'undefined') globalThis.LuminaVideoAsk = api;
})();
