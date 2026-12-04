// The signal catalogue and the local word → signal reasoning (P1 ask-reason, 2026-12-04).
// An attribute word ("grainy", "dark", "warm", "wide", "busy", "the ones I'd regret deleting") is reasoned onto the per-photo
// numbers that measure it, then combined freely: a filter (a band of the shoot), an order (least / most / -est first), or both.
// Never "none": an empty band falls back to the order, with the reason on the reply line.
//
// Items are the page's askItems() records (the shape at ask-integrate 992ebf6f): iso, exp (s), fnum, fl (mm), flash, lum (0…1),
// sharp (0…1), subSharp, lift (stops), expo, hi, faces, face {a, yaw, smile, eyes}, shut, col {w, h[12]}, tags, text, tall,
// stack, alike, kept, stars, seen, date, people. Optional, when the Mac's raw numbers are passed through: detail, streak, tilt.
// Pure: no DOM, no I/O. Ported into lumina-ask.js as the Release path (no model); the one-call planner sees CATALOGUE as tools.

const num = v => typeof v === 'number' && isFinite(v);
const hueSum = it => it.col && Array.isArray(it.col.h) ? it.col.h.reduce((a, b) => a + (+b || 0), 0) : null;
const shutterTxt = s => s >= 1 ? (Math.round(s * 10) / 10) + ' s' : '1/' + Math.round(1 / s) + ' s';
const r2 = v => Math.round(v * 100) / 100;

// ---- the catalogue: one row per number the page or the Mac already has ------------------------------------------------
// id: the name programs use · say: words on the reply line · unit · src: where it is read · read(it) → number | null
// fmt(v): one value as the reply line writes it · hi / lo: the words for a high / low value (the reply's "least X first")
// cut: an absolute band where one is fitted or physical ({gt|lt, v, why}); none: the band is the shoot's own top third
export const CATALOGUE = {
  grain:   { say: 'grain', unit: 'ISO after lift', src: 'EXIF ISO × 2^lift (lift: Mac lumina.signals; ISO alone until it lands)', hi: 'grainy', lo: 'clean',
             read: it => num(it.iso) ? it.iso * Math.pow(2, Math.max(0, num(it.lift) ? it.lift : 0)) : null,
             fmt: v => 'ISO ' + Math.round(v), cut: { gt: 3200, why: 'past ISO 3200 once lifted' }, by: it => num(it.lift) ? 'by ISO and the lift each needs' : 'by ISO',
             note: 'LookSignalQuery.cleanIso, fitted on the owner\'s 30 lifted frames (P 0.84 / R 0.80). Preview-measured noise was tried: Spearman 0.19 / 0.21 against ISO on shanghai / mehendi (the camera JPEG is noise-reduced), so it is not used' },
  iso:     { say: 'ISO', unit: 'ISO', src: 'EXIF 0x8827 (lumina-core readOne)', hi: 'high ISO', lo: 'low ISO', read: it => num(it.iso) ? it.iso : null, fmt: v => 'ISO ' + Math.round(v) },
  shutter: { say: 'shutter', unit: 's', src: 'EXIF 0x829A', hi: 'slow shutter', lo: 'fast shutter', read: it => num(it.exp) ? it.exp : null, fmt: shutterTxt },
  aperture:{ say: 'aperture', unit: 'f-number', src: 'EXIF 0x829D', hi: 'stopped down', lo: 'wide open', read: it => num(it.fnum) ? it.fnum : null, fmt: v => 'f/' + r2(v) },
  focal:   { say: 'focal length', unit: 'mm', src: 'EXIF 0x920A', hi: 'long', lo: 'wide', read: it => num(it.fl) && it.fl > 0 ? it.fl : null, fmt: v => Math.round(v) + ' mm' },
  shake:   { say: 'shake risk', unit: 'shutter × mm', src: 'EXIF exp × fl (lumina-core: shake when exp > 2/fl)', hi: 'shaky', lo: 'steady',
             read: it => num(it.exp) && num(it.fl) && it.fl > 0 ? it.exp * it.fl : null, fmt: v => '×' + r2(v) + ' of 1/focal', cut: { gt: 2, why: 'slower than 2/focal' } },
  light:   { say: 'brightness', unit: '0…1 mean luma', src: 'page measure (lumina-core, 360 px)', hi: 'bright', lo: 'dark', read: it => num(it.lum) ? it.lum : null, fmt: v => Math.round(v * 100) + ' %' },
  lift:    { say: 'lift', unit: 'stops', src: 'Mac lumina.signals (LookSignals.lift)', hi: 'underexposed', lo: 'well exposed', read: it => num(it.lift) ? it.lift : null, fmt: v => (v >= 0 ? '+' : '') + v.toFixed(1) + ' EV', cut: { gt: 0.5, why: 'wants half a stop or more' } },
  sharp:   { say: 'focus', unit: '0…1', src: 'Mac subject sharpness (subSharp), else the page\'s Laplacian', hi: 'sharp', lo: 'soft', read: it => num(it.subSharp) ? it.subSharp : num(it.sharp) ? it.sharp : null, fmt: v => 'focus ' + Math.round(v * 100) },
  motion:  { say: 'streak', unit: '0…1', src: 'Mac frame.streak (one-directional detail), else shake', hi: 'motion blur', lo: 'still',
             read: it => num(it.streak) ? it.streak : num(it.exp) && num(it.fl) && it.fl > 0 ? Math.min(1, it.exp * it.fl / 4) : null, fmt: v => 'streak ' + Math.round(v * 100) },
  warm:    { say: 'warmth', unit: '−1…1 red − blue', src: 'page measure col.w', hi: 'warm', lo: 'cool', read: it => it.col && num(it.col.w) ? it.col.w : null, fmt: v => (v >= 0 ? '+' : '') + Math.round(v * 100) },
  colour:  { say: 'colour', unit: 'share of coloured pixels', src: 'page measure col.h (12 hue bins)', hi: 'colourful', lo: 'muted', read: hueSum, fmt: v => Math.round(v * 100) + ' % coloured' },
  faces:   { say: 'people', unit: 'faces', src: 'Mac Vision (lumina.tags faces)', hi: 'crowded', lo: 'empty', read: it => num(it.faces) ? it.faces : null, fmt: v => v + (v === 1 ? ' face' : ' faces') },
  close:   { say: 'face size', unit: 'share of frame', src: 'Mac eyes pass face.a (SetsFaces), else focal length', hi: 'close-up', lo: 'wide shot',
             read: it => it.face && num(it.face.a) ? it.face.a : null, fmt: v => 'face ' + Math.round(v * 100) + ' %', proxy: 'focal' },
  smile:   { say: 'smile', unit: '0…1', src: 'Mac eyes pass face.smile', hi: 'smiling', lo: 'serious', read: it => it.face && num(it.face.smile) ? it.face.smile : null, fmt: v => 'smile ' + Math.round(v * 100) },
  contact: { say: 'eye contact', unit: '−|yaw| degrees', src: 'Mac eyes pass face.yaw', hi: 'looking at the camera', lo: 'looking away', read: it => it.face && num(it.face.yaw) ? -Math.abs(it.face.yaw) : null, fmt: v => Math.round(-v) + '° off camera' },
  eyes:    { say: 'eyes', unit: '0…0.4 openness', src: 'Mac eyes pass face.eyes / judge shut', hi: 'eyes open', lo: 'eyes shut', read: it => it.face && num(it.face.eyes) ? it.face.eyes : it.shut === true ? 0 : it.shut === false ? 0.3 : null, fmt: v => 'eyes ' + r2(v), cut: { lt: 0.15, why: 'less open eye under 0.15' } },
  busy:    { say: 'clutter', unit: 'edge share, else things', src: 'ask-see clutter (edge share at 512 px; busy ≥ 0.75, calm < 0.35: 18/20 held out), else Mac frame.detail; colour stands in, said', hi: 'busy', lo: 'calm', proxy: 'colour', cut: { hi: 0.75, lo: 0.35, why: ['clutter 0.75 or more', 'clutter under 0.35'] },
             read: it => num(it.clutter) ? it.clutter : num(it.detail) ? it.detail : null, fmt: v => Math.round(v * 100) + ' % clutter' },
  tilt:    { say: 'tilt', unit: 'degrees off level', src: 'ask-see LuminaMeasure (page, every build): straight lines on the preview; null = none to read', hi: 'tilted', lo: 'level', read: it => num(it.tilt) ? Math.abs(it.tilt) : null, fmt: v => (Math.round(v * 10) / 10) + '°', cut: { gt: 2, why: '2° or more off level' } },
  time:    { say: 'time', unit: 'ms', src: 'EXIF DateTimeOriginal', hi: 'late', lo: 'early', read: it => num(it.date) ? it.date : null,
             fmt: v => { const d = new Date(v); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); } },
  twins:   { say: 'retakes', unit: 'frames in its stack', src: 'page stacks (bursts) + lumina.near alike', hi: 'retaken', lo: 'one-off', read: null, fmt: v => v + (v === 1 ? ' frame' : ' frames') },
  worth:   { say: 'worth', unit: '0…1', src: 'composite: focus, eyes, highlights, best of its stack, kept/stars', hi: 'worth keeping', lo: 'safe to delete', read: null, fmt: v => 'worth ' + Math.round(v * 100) },
  // tags are one signal among many: the best Vision label / SigLIP score for the phrase, with its confidence; read only for content asks
  tags:    { say: 'content', unit: 'match score 0…1', src: 'Vision labels (lumina.tags) + SigLIP (lumina.match): one signal, with confidence', hi: 'shows it', lo: 'does not', read: null, fmt: v => 'match ' + r2(v) },
  stars:   { say: 'stars', unit: '0…5', src: 'page state.stars', hi: 'starred', lo: 'unstarred', read: it => num(it.stars) ? it.stars : 0, fmt: v => v + '★' }
};
// what the reply says a word was read by (the assumption), when it is not plain from the word
const BY = { grain: null, iso: 'by ISO', shutter: 'by shutter', aperture: 'by aperture', focal: 'by focal length', shake: 'by shutter × focal length', light: 'by brightness', lift: 'by the lift each needs',
  sharp: 'by focus', motion: 'by streak', warm: 'by warmth', colour: 'by colour', faces: 'by faces', close: 'by face size', smile: 'by smile', contact: 'by eye contact', eyes: 'by eyes',
  busy: 'by clutter', tilt: 'by tilt', time: 'by time', twins: 'by retakes', worth: 'by focus, flaws and best of its stack', stars: 'by stars', tags: 'by what the photo shows' };
export const byOf = (sig, items, R) => { if (sig === 'grain' && R && R.grainBy === 'noise') return 'by measured noise'; const c = CATALOGUE[sig]; if (c && c.by) { const f = items.find(it => c.read && c.read(it) != null); return c.by(f || {}); } return BY[sig] || ''; };

// signals nobody measures yet (ask-see adds tilt, clutter, noise; a vision check for content): what each would need
export const MISSING = [
  { sig: 'tilt', words: 'tilted, crooked, level', want: 'horizon angle, signed degrees (Vision VNDetectHorizonRequest)', owner: 'ask-see', field: 'tilt' },
  { sig: 'busy', words: 'busy, cluttered, calm, minimal', want: 'clutter 0…1: edge density + saliency spread', owner: 'ask-see', field: 'clutter' },
  { sig: 'grain', words: 'grainy (measured)', want: 'measured noise 0…1 beside ISO; preview high-pass tried: Spearman 0.19/0.21 vs ISO', owner: 'ask-see', field: 'noise' },
  { sig: 'text', words: '"the hotel sign", "the menu"', want: 'text boxes with their words + the object they sit on (sign, menu, shirt)', owner: 'ask-see', field: 'regions' },
  { sig: 'worth', words: '"the ones I\'d regret deleting"', want: 'uniqueness among near-alike frames (lumina.near) + the owner\'s keep history per kind of frame', owner: 'open', field: 'worth' },
  { sig: 'motion', words: 'motion blur, streaky', want: 'the Mac\'s frame.streak passed through askItems (measured, dropped today)', owner: 'ask-reason (askItems line)', field: 'streak' },
  { sig: 'framing', words: 'centred, rule of thirds, off-centre', want: 'subject box position', owner: 'open', field: 'subjectBox' }
];

// shoot-relative signals: the read needs the whole set (stack sizes, best of stack)
function readers(items) {
  const R = {}; for (const k in CATALOGUE) if (CATALOGUE[k].read) R[k] = CATALOGUE[k].read;
  const groupOf = it => it.alike != null ? 'a' + it.alike : it.stack != null ? 's' + it.stack : null, size = new Map();
  for (const it of items) { const g = groupOf(it); if (g) size.set(g, (size.get(g) || 0) + 1); }
  R.twins = it => { const g = groupOf(it); return g ? size.get(g) : 1; };
  const noisy = items.filter(it => num(it.noise)).length; R.grainBy = noisy >= Math.max(3, items.length / 3) ? 'noise' : 'iso';
  if (R.grainBy === 'noise') R.grain = it => num(it.noise) ? it.noise : null;
  const best = new Map(); for (const it of items) { const g = groupOf(it), s = R.sharp(it); if (!g || s == null) continue; const b = best.get(g); if (!b || s > b.s) best.set(g, { id: it.id, s }); }
  R.worth = it => { const s = R.sharp(it); if (s == null) return null; let v = 0.5 * s;
    if (it.shut === true || it.focus === 'behind' || it.hi === 'gone') v *= 0.3;
    const g = groupOf(it); v += !g || (best.get(g) || {}).id === it.id ? 0.25 : 0; // the one you'd lose: no better twin
    if (num(it.faces) && it.faces > 0) v += 0.1; if (it.kept) v += 0.1; if (num(it.stars)) v += 0.05 * it.stars;
    return Math.min(1, v); };
  return R;
}

// ---- the words: attribute → (signal, direction) -------------------------------------------------------------------------
// dir +1: the word means a high value. Forms: the bare word (a band), comparatives and superlatives (an order). Longest first.
const A = (sig, dir, words, opt) => ({ sig, dir, words, ...(opt || {}) });
export const ATTR = [
  A('grain', 1, ['grainy', 'grain', 'grainier', 'grainiest', 'noisy', 'noise', 'noisier', 'noisiest', 'speckly', 'speckled', 'mushy', 'high iso', 'high-iso', 'iso noise', 'gritty']),
  A('grain', -1, ['clean', 'cleaner', 'cleanest', 'noise free', 'noise-free', 'noiseless', 'least noise', 'smooth', 'smoothest', 'low iso', 'low-iso', 'base iso']),
  A('shutter', -1, ['fast shutter', 'fastest shutter', 'faster shutter', 'frozen', 'freeze', 'fastest', 'quickest shutter']),
  A('shutter', 1, ['slow shutter', 'slowest shutter', 'slower shutter', 'long exposure', 'long exposures', 'longest exposure', 'slowest', 'drag the shutter']),
  A('aperture', -1, ['wide open', 'shallow', 'shallowest', 'shallow depth', 'shallow dof', 'bokeh', 'blurry background', 'creamy background', 'fast aperture', 'brightest aperture']),
  A('aperture', 1, ['stopped down', 'deep focus', 'deep depth', 'everything sharp front to back', 'narrow aperture']),
  A('focal', -1, ['wide angle', 'wide-angle', 'wide shots', 'wide shot', 'wides', 'widest', 'wider', 'ultra wide', 'establishing']),
  A('focal', 1, ['telephoto', 'tele', 'long lens', 'zoomed in', 'zoomed', 'most zoomed', 'longest lens', 'compressed']),
  A('shake', 1, ['shaky', 'shake', 'camera shake', 'handheld blur', 'jittery', 'wobbly']),
  A('motion', 1, ['motion blur', 'motion', 'movement', 'moving', 'streaky', 'streaks', 'panning', 'blurred motion']),
  A('motion', -1, ['still', 'stillest', 'frozen motion']),
  A('light', -1, ['dark', 'darker', 'darkest', 'dim', 'dimmer', 'dimmest', 'low light', 'low-light', 'moody', 'shadowy', 'murky', 'night time']),
  A('light', 1, ['bright', 'brighter', 'brightest', 'well lit', 'well-lit', 'airy', 'light and airy', 'high key', 'high-key', 'sunny']),
  A('lift', 1, ['underexposed', 'under exposed', 'most underexposed', 'needs a lift', 'need a lift', 'needs lifting', 'too dark']),
  A('sharp', 1, ['sharp', 'sharper', 'sharpest', 'crisp', 'crisper', 'crispest', 'in focus', 'tack sharp', 'tack-sharp', 'focused', 'detailed']),
  A('sharp', -1, ['soft', 'softer', 'softest', 'blurry', 'blurrier', 'blurriest', 'blury', 'blurred', 'out of focus', 'fuzzy', 'fuzziest', 'mushiest']),
  A('warm', 1, ['warm', 'warmer', 'warmest', 'golden tones', 'golden toned', 'orangey', 'amber', 'tungsten', 'cozy', 'cosy', 'warm toned', 'warm tones']),
  A('warm', -1, ['cool', 'cooler', 'coolest', 'cold', 'colder', 'coldest', 'blue toned', 'blue tones', 'icy', 'cool toned', 'cool tones']),
  A('colour', 1, ['colourful', 'colorful', 'most colourful', 'most colorful', 'vivid', 'vibrant', 'saturated', 'punchy', 'neon', 'poppy']),
  A('colour', -1, ['muted', 'dull', 'drab', 'desaturated', 'washed out', 'monochrome', 'black and white', 'b&w', 'grey', 'gray', 'colourless', 'colorless']),
  A('faces', 1, ['crowded', 'busiest crowd', 'most people', 'more people', 'groups', 'group shots', 'group shot', 'packed', 'lots of people', 'full of people']),
  A('faces', -1, ['empty', 'emptiest', 'deserted', 'no people', 'fewest people', 'least people', 'nobody', 'unpeopled', 'quiet streets']),
  A('close', 1, ['close-up', 'close-ups', 'close up', 'close ups', 'closeup', 'closeups', 'closest', 'closer', 'tight', 'tighter', 'tightest', 'headshots', 'headshot', 'tight portraits', 'intimate']),
  A('smile', 1, ['smiling', 'smiley', 'smiles', 'happy', 'happiest', 'laughing', 'joyful', 'cheerful']),
  A('smile', -1, ['serious', 'stern', 'unsmiling', 'neutral faces', 'moodiest faces']),
  A('contact', 1, ['looking at the camera', 'looking at camera', 'eye contact', 'at the camera', 'facing the camera', 'facing camera', 'looking at me', 'looking at us']),
  A('contact', -1, ['looking away', 'candid', 'candids', 'not looking', 'looking off', 'profile', 'side on']),
  A('eyes', -1, ['eyes shut', 'eyes closed', 'closed eyes', 'blinking', 'blinks', 'blink', 'mid blink', 'sleepy']),
  A('eyes', 1, ['eyes open', 'open eyes', 'wide eyed', 'wide-eyed']),
  A('busy', 1, ['cluttered composition', 'busy', 'busier', 'busiest', 'cluttered', 'chaotic', 'messy', 'cluttery', 'complex', 'full frame of stuff', 'lots going on', 'hectic']),
  A('busy', -1, ['calm', 'calmer', 'calmest', 'clean composition', 'minimal', 'minimalist', 'simple', 'simplest', 'sparse', 'serene', 'peaceful', 'quiet', 'negative space']),
  A('tilt', 1, ['tilted', 'tilt', 'crooked', 'wonky', 'slanted', 'not level', 'off level', 'dutch angle', 'skewed', 'uneven horizon']),
  A('tilt', -1, ['level', 'straight', 'straightest', 'square', 'level horizon']),
  A('time', -1, ['earliest', 'early', 'first ones', 'oldest']),
  A('time', 1, ['latest', 'late', 'last ones', 'newest', 'most recent']),
  A('twins', 1, ['retakes', 'retaken', 'repeats', 'duplicates', 'dupes', 'near duplicates', 'redundant', 'most retaken']),
  A('twins', -1, ['one-offs', 'one offs', 'unique', 'singles', 'only one', 'one of a kind']),
  A('worth', 1, ['regret deleting', 'would regret deleting', 'i\'d regret deleting', 'id regret deleting', 'would miss', 'i\'d miss', 'must keep', 'can\'t lose', 'cant lose', 'irreplaceable', 'precious', 'worth keeping', 'keepers to be', 'hero shots', 'heroes', 'best ones', 'strongest', 'portfolio']),
  A('worth', -1, ['safe to delete', 'wouldn\'t miss', 'wouldnt miss', 'deletable', 'throwaways', 'throwaway', 'expendable', 'filler', 'weakest', 'worst']),
  A('stars', 1, ['highest rated', 'top rated', 'best rated', 'most stars']),
  // the measures named as nouns ("sort by focal length", "focal under 50", "iso above 5000"): low first unless a cut or a degree says
  A('focal', -1, ['focal length', 'focal', 'mm'], { noun: true }), A('shutter', -1, ['shutter speed', 'shutter'], { noun: true }), A('aperture', -1, ['aperture', 'f-stop', 'f stop', 'fstop', 'f-number'], { noun: true }),
  A('light', -1, ['brightness', 'exposure level', 'exposure', 'exposures'], { noun: true }), A('colour', 1, ['colour', 'color', 'colours', 'colors'], { noun: true }), A('busy', 1, ['clutter', 'complexity'], { noun: true }), A('sharp', 1, ['sharpness', 'how sharp', 'focus', 'detail level'], { noun: true }), A('close', 1, ['how close', 'closeness'], { noun: true }), A('warm', 1, ['warmth', 'white balance', 'wb', 'colour temperature', 'color temperature'], { noun: true }), A('grain', -1, ['noise level', 'grain level'], { noun: true }), A('iso', 1, ['iso'], { noun: true })
];
// a superlative or comparative form reads as an order; a degree word turns it; "first / on top / ranked" read as an order too
const SUPER = /(est|ier|er)$/;
const DEG_LESS = ['least', 'less', 'fewest', 'fewer', 'lowest', 'lower', 'minimum', 'min', 'not very', 'barely', 'hardly'];
const DEG_MORE = ['most', 'more', 'highest', 'higher', 'maximum', 'max', 'very', 'extremely', 'really', 'super'];
const ORDER_W = ['first', 'on top', 'at the top', 'ranked', 'rank', 'rank by', 'sort by', 'order by', 'sorted by', 'ordered by', 'by', 'top to bottom'];
const NOT_W = ['not', 'no', 'non', 'without', 'isn\'t', 'aren\'t', 'never'];
const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, dozen: 12, twenty: 20 };
// a word table, longest phrase first
const PHR = ATTR.flatMap(a => a.words.map(w => ({ w, a }))).sort((x, y) => y.w.length - x.w.length);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TYPO = { lest: 'least', leest: 'least', leat: 'least', lesat: 'least', mots: 'most', mosst: 'most', grainey: 'grainy', grany: 'grainy', graney: 'grainy', noisey: 'noisy', blury: 'blurry', blurr: 'blurry', colorfull: 'colorful', colourfull: 'colourful', darkist: 'darkest', brigthest: 'brightest', wram: 'warm', sharpst: 'sharpest', closups: 'close-ups', tiltd: 'tilted' };

// ---- the reasoning: text → steps ------------------------------------------------------------------------------------------
// returns null when no attribute word is in the text (the line's other readers answer), else
// {steps: [{op:'where', sig, dir, cut, not} | {op:'order', sig, dir} | {op:'top', n}], terms: [{sig, dir, word, form}], rest}
export function read(text, learned) {
  let t = ' ' + String(text || '').toLowerCase().replace(/[’']/g, '\'').replace(/[^a-z0-9&'\- ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  for (const k in TYPO) t = t.replace(new RegExp(' ' + esc(k) + ' ', 'g'), ' ' + TYPO[k] + ' ');
  t = t.replace(/ (not|no|isn't|aren't) (too|very|so|that|overly|super) /g, ' not ');
  const terms = []; let rest = t;
  const phr = learned && learned.length ? [...learned.map(l => ({ w: String(l.word).toLowerCase(), a: { sig: l.sig, dir: l.dir }, stem: true })), ...PHR].sort((x, y) => y.w.length - x.w.length) : PHR;
  for (const { w, a, stem } of phr) {
    const b0 = w.replace(/(y|e)$/, ''), base = stem ? esc(w.replace(/(iest|est|ier|er|y|e)$/, '')) + '[a-z]*'
      : / /.test(w) || w.length < 4 || SUPER.test(w) ? esc(w) : '(?:' + esc(w) + '|' + esc(b0) + '(?:er|est|ier|iest|r|st))'; // punchy → punchier, punchiest
    const re = new RegExp('(^| )((?:(?:' + [...DEG_LESS, ...DEG_MORE, ...NOT_W].map(esc).join('|') + ') )?)(' + base + ')(?= )', 'g');
    let m; while ((m = re.exec(rest))) {
      const said = m[3], deg = m[2].trim(), last = said.split(' ').pop(), sup = SUPER.test(last) && !/^(under|over|water|letter|chapter|silver|amber|super|cover)$/.test(last) && last.length > 4 && (!stem || last !== w || /(est|ier)$/.test(last));
      const lessD = DEG_LESS.includes(deg), moreD = DEG_MORE.includes(deg), notD = NOT_W.includes(deg);
      const after = rest.slice(m.index + m[0].length), cm = /^ (?:above|over|more than|greater than|at least|past|>) ?(\d+(?:\.\d+)?)|^ (?:under|below|less than|at most|<) ?(\d+(?:\.\d+)?)/.exec(after);
      const cutN = cm ? { v: +(cm[1] || cm[2]), gt: !!cm[1] } : null;
      terms.push({ noun: !!a.noun, sig: a.sig, dir: cutN ? (cutN.gt ? 1 : -1) : a.dir * (lessD ? -1 : 1), word: said, deg, not: notD, form: cutN ? 'band' : lessD || moreD || sup ? 'order' : 'band', at: m.index, cutN });
      if (cm) rest = rest.slice(0, m.index + m[0].length) + ' '.repeat(cm[0].length) + rest.slice(m.index + m[0].length + cm[0].length);
      rest = rest.slice(0, m.index) + ' ' + ' '.repeat(m[0].length - 1) + rest.slice(m.index + m[0].length);
    }
  }
  // "make them warmer", "a bit brighter": a look move, the grammar's; "the warmer ones", "warmer first" stay here
  const LOOKC = /^(warmer|cooler|colder|brighter|darker|sharper|softer|punchier|flatter|cleaner)$/;
  for (let i = terms.length - 1; i >= 0; i--) { const x = terms[i]; if (LOOKC.test(x.word) && !x.deg && (/ (make|turn|go|bit|little|slightly|tad|push|pull|lot) /.test(t) || !/ (the|ones?|photos?|shots?|first|than|which|are) /.test(t))) terms.splice(i, 1); }
  if (!terms.length) return null;
  terms.sort((x, y) => x.at - y.at);
  for (let i = terms.length - 1; i > 0; i--) { const j = terms.findIndex((x, k) => k < i && x.sig === terms[i].sig && x.dir === -terms[i].dir); if (j >= 0) { terms[j].form = 'order'; terms.splice(i, 1); } } // dark and bright, darkest to brightest: the axis
  const ordered = ORDER_W.some(w => new RegExp(' ' + esc(w) + ' ').test(t)) && !/ by (hour|day|scene|camera|lens|time) /.test(t);
  // "the 5 least grainy", "top 3 sharpest", "the least grainy one": a count
  let n = null; const mN = / (?:the |top |best |first )?(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|dozen|twenty) /.exec(' ' + rest.replace(/ {2,}/g, '  ') + ' '); /* a number a cut took is not a count */
  if (mN) n = /\d/.test(mN[1]) ? +mN[1] : NUMW[mN[1]];
  if (n == null && / the (least|most) [a-z\- ]+ (one|photo|shot|frame|pic) /.test(t)) n = 1;
  const steps = [];
  // the last order-form term orders; earlier order-form terms and every band term filter. With "first" every term may order: the first one leads
  const ord = terms.filter(x => x.form === 'order');
  const lead = ord.length ? ord[ord.length - 1] : ordered ? terms[terms.length - 1] : null;
  for (const x of terms) if (x !== lead) steps.push({ op: 'where', sig: x.sig, dir: x.dir * (x.not ? -1 : 1), word: x.word, not: x.not, cutN: x.cutN });
  if (lead) steps.push({ op: 'order', noun: lead.noun, sig: lead.sig, dir: lead.dir * (lead.not ? -1 : 1), word: lead.word, deg: lead.form === 'order' && lead.deg && !lead.not ? lead.deg : '' });
  else { const last = steps[steps.length - 1]; steps.push({ op: 'order', sig: last.sig, dir: last.dir, word: last.word, within: true }); } // a band is shown ordered by its own signal
  if (n != null) steps.push({ op: 'top', n });
  return { steps, terms, rest: rest.trim() };
}

// a band of the shoot for one signal: the absolute cut where one exists, else the top third of the measured values (ties kept)
function band(vals, sig, dir, R) {
  const C = CATALOGUE[sig], cut = sig === 'grain' && R && R.grainBy === 'noise' ? { gt: 0.22, why: 'measured grain 0.22 or more' } : C.cut;
  if (cut && cut.hi != null) return dir > 0 ? { test: v => v >= cut.hi, why: cut.why[0] } : { test: v => v < cut.lo, why: cut.why[1] };
  if (cut) { const hiSide = cut.gt != null; const thr = hiSide ? cut.gt : cut.lt; const inHigh = v => hiSide ? v > thr : v >= thr;
    return { test: v => dir > 0 === hiSide ? inHigh(v) : !inHigh(v), why: dir > 0 === hiSide ? cut.why : 'not ' + cut.why }; }
  const s = vals.filter(num).sort((a, b) => a - b); if (s.length < 3) return { test: () => true, why: 'too few measured' };
  const q = dir > 0 ? s[Math.floor(s.length * 2 / 3)] : s[Math.ceil(s.length / 3) - 1];
  return { test: v => dir > 0 ? v >= q && v > s[0] : v <= q && v < s[s.length - 1], why: (dir > 0 ? 'top' : 'bottom') + ' third of this shoot' };
}
const NOISEFMT = v => 'grain ' + Math.round(v * 100);
const fmtOf = (sig, R) => sig === 'grain' && R && R.grainBy === 'noise' ? NOISEFMT : CATALOGUE[sig].fmt;
const rangeTxt = (sig, vals, R) => { const s = vals.filter(num).sort((a, b) => a - b); if (!s.length) return ''; const f = fmtOf(sig, R), a = f(s[0]), b = f(s[s.length - 1]);
  if (a === b) return a; const u = a.split(' ')[0]; return a.startsWith(u + ' ') && b.startsWith(u + ' ') && /^[A-Za-z]/.test(u) ? u + ' ' + a.slice(u.length + 1) + '–' + b.slice(u.length + 1) : a + '–' + b; };
const wordFor = (sig, dir) => dir > 0 ? CATALOGUE[sig].hi : CATALOGUE[sig].lo;

// run the steps on a set of items: {ids (in the order shown), lit (the band, when one filtered), reply, steps, missing}
// words with two senses: the question card only when this shoot has real spread on both (coordinator D, 2026-12-04);
// otherwise the sense the shoot supports, said on the reply line ("assumed less noise")
export const AMBIG = {
  clean: [{ sig: 'grain', dir: -1, say: 'less noise' }, { sig: 'busy', dir: -1, say: 'less clutter' }],
  cleanest: [{ sig: 'grain', dir: -1, say: 'least noise' }, { sig: 'busy', dir: -1, say: 'least clutter' }],
  soft: [{ sig: 'sharp', dir: -1, say: 'soft focus' }, { sig: 'colour', dir: -1, say: 'soft colours' }],
  quiet: [{ sig: 'busy', dir: -1, say: 'calm composition' }, { sig: 'faces', dir: -1, say: 'few people' }],
  empty: [{ sig: 'faces', dir: -1, say: 'no people' }, { sig: 'busy', dir: -1, say: 'little in the frame' }],
  simple: [{ sig: 'busy', dir: -1, say: 'uncluttered' }, { sig: 'colour', dir: -1, say: 'few colours' }],
  best: [{ sig: 'worth', dir: 1, say: 'best overall' }, { sig: 'sharp', dir: 1, say: 'sharpest' }, { sig: 'grain', dir: -1, say: 'cleanest' }]
};
const spread = (R, sig, items) => { const rd = R[sig]; if (!rd) return false; const v = items.map(rd).filter(num); if (v.length < Math.max(3, items.length / 3)) return false; return Math.max(...v) > Math.min(...v); };
// intent: find / show me → a filter; sort / compare / survey / "which is best" / "what do I have" → a view (sections by the deciding
// signal, order inside, the signal shown on the tiles); both when needed. The view spec is provisional until luminaViews.schema
// (canvas-views) arrives: {sections: {by, cuts, names}, order: {by, dir}, overlay, time}
const VIEW_W = / (sort|sorted|sort (?:them |it )?out|compare|comparing|survey|overview|lay (?:them |it )?out|layout|break (?:them |it )?down|breakdown|split|separate|spread (?:them )?out|grade|which (?:one |ones )?(?:is|are) (?:the )?best|what do i have|how do they compare|grade|tier|tiers|bucket) /;
const FIND_W = / (show|find|only|just|give me|where are|pull up|filter) /;
export function intent(text) { const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  return VIEW_W.test(t) ? (FIND_W.test(t) ? 'both' : 'view') : 'filter'; }
function viewOf(sig, dir, items, R, text) {
  const C = CATALOGUE[sig], rd = R[sig], v = items.map(rd).filter(num).sort((a, b) => a - b); if (!v.length) return null;
  const cuts = C.cut ? [C.cut.gt != null ? C.cut.gt : C.cut.lt] : [v[Math.floor(v.length / 3)], v[Math.floor(v.length * 2 / 3)]];
  const names = C.cut ? (C.cut.gt != null ? [C.lo, C.hi] : [C.hi, C.lo]) : [C.lo, 'between', C.hi];
  const time = / (over (the )?time|through the day|by time|time split|across the day) /.test(' ' + String(text).toLowerCase() + ' ') ? 'split' : null;
  return { sections: { by: sig, cuts, names: dir > 0 ? names.slice().reverse() : names }, order: { by: sig, dir: dir > 0 ? 'desc' : 'asc' }, overlay: sig, time };
}
// a view as canvas-views' spec v1 (luminaViews.schema at fec4b788; validated and rendered by window.luminaViews): sections of ids by the
// deciding signal, ranked (order 'given'; inside a section the page keeps time rows, the rank decides what survives n / per), unmeasured
// folded last, each photo's own number as its why word, the reply as caption
export function viewSpec(v, items, R, reply, onIds) {
  const sig = v.sections.by, C = CATALOGUE[sig], rd = R[sig]; if (!rd) return null; const cuts = v.sections.cuts, asc = v.order.dir === 'asc';
  const bin = x => { let k = 0; while (k < cuts.length && x > cuts[k]) k++; return k; };
  const last = v.sections.names.length - 1, pool = onIds ? onIds.map(id => items.find(it => it.id === id)).filter(Boolean) : items;
  const val = new Map(pool.map(it => [it.id, rd(it)])), ranked = pool.filter(it => val.get(it.id) != null).sort((a, b) => asc ? val.get(a.id) - val.get(b.id) : val.get(b.id) - val.get(a.id));
  // each section's name carries its signal and span ("grainy · ISO 4000–12800"): a section is keyed by its name only
  const S = v.sections.names.map(name => ({ name, ids: [] })); for (const it of ranked) { const k = bin(val.get(it.id)); S[asc ? k : last - k].ids.push(it.id); }
  for (const x of S) if (x.ids.length) x.name = (x.name + ' · ' + rangeTxt(sig, x.ids.map(id => val.get(id)), R)).slice(0, 40);
  const sections = S.filter(x => x.ids.length), none = pool.filter(it => val.get(it.id) == null).map(it => it.id);
  if (none.length) sections.push({ name: 'not measured', ids: none, fold: true });
  const words = {}; for (const it of ranked.slice(0, 2000)) words[it.id] = String(fmtOf(sig, R)(val.get(it.id))).slice(0, 16);   // the why word: this photo's own number
  const spec = { v: 1, layout: 'clusters', sections: sections.slice(0, 8), order: 'given', overlays: ['why', 'count'], words, caption: String(reply).slice(0, 60) };
  if (onIds && onIds.length !== items.length) spec.on = { ids: onIds.slice(0, 2000) };
  return spec;
}
// the views the owner approved to ship first (coordinator 2026-12-04): canvas-views' catalog entries, pinned as they are. Every other
// sort / survey ask falls back to filter + order with its reply line; viewSpec (sections by any signal) stays for later
export const SHIP_VIEWS = {
  sharp: { name: 'sharp · soft', spec: { v: 1, layout: 'clusters', group: 'focus', order: 'sharpness', overlays: ['count'] }, say: 'sharp · soft · set aside, by focus' },
  subject: { name: 'people · details · venue', spec: { v: 1, layout: 'clusters', group: 'subject', overlays: ['count'] }, say: 'people · details · venue' }
};
const SUBJECT_W = / (people (?:vs?\.?|versus|and|,|or) (?:the )?details|details (?:vs?\.?|versus|and|,|or) (?:the )?(?:venue|people)|people,? details,? (?:and |& )?(?:the )?venue|by subject|by what(?:'s| is) in (?:them|it)|split (?:by|into) (?:people|subject)) /;
export function shipView(text, ids, n) { const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9' ,.]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  if (!SUBJECT_W.test(t)) return null; const V = SHIP_VIEWS.subject, spec = { ...V.spec, caption: V.say }; if (ids && ids.length !== n) spec.on = { ids: ids.slice(0, 2000) };
  return { intent: 'view', view: V.name, spec, reply: V.say, ids, steps: [], terms: [] }; }
export function reason(text, items, learned) {
  { const sv = shipView(text, null, items.length); if (sv) return { ...sv, ids: items.map(it => it.id) }; }
  const R0 = read(text, learned); if (!R0) return null; const R = readers(items);
  for (const tm of R0.terms) { const A = AMBIG[tm.word]; if (!A) continue; const ok = A.filter(a => spread(R, a.sig, items));
    if (ok.length >= 2 && !(intent(text) !== 'filter' && A.some(a => SHIP_VIEWS[a.sig]))) return { ask: { question: '“' + tm.word + '”: ' + ok.slice(0, 3).map(a => a.say).join(' or ') + '?', choices: ok.slice(0, 3).map(a => a.say) }, reply: '“' + tm.word + '”: ' + ok.slice(0, 3).map(a => a.say).join(' or ') + '?', ids: null, steps: [], terms: R0.terms };
    const pick = intent(text) !== 'filter' && A.find(a => SHIP_VIEWS[a.sig]) || ok[0] || A[0]; for (const st of R0.steps) if (st.word === tm.word) { st.sig = pick.sig; st.dir = pick.dir * (tm.not ? -1 : 1) * (tm.dir < 0 && A[0].dir > 0 ? -1 : 1); }
    R0.assumed = (R0.assumed || []).concat('assumed ' + pick.say); }
  const out = run(R0, items); if (R0.assumed) out.reply += ' · ' + R0.assumed.join(' · ');
  const it = intent(text); out.intent = it;
  if (it !== 'filter') { const o = R0.steps.find(s => s.op === 'order');
    if (o && o.sig === 'sharp') { const V = SHIP_VIEWS.sharp, filtered = out.ids.length !== items.length && R0.steps.some(s => s.op === 'where' && !s.empty);
      out.view = V.name; out.reply = V.say + (filtered ? ' · ' + out.ids.length + ' of ' + items.length : '');
      out.spec = { ...V.spec, caption: out.reply.slice(0, 60), ...(filtered ? { on: { ids: out.ids.slice(0, 2000) } } : {}) }; }
    out.viewWanted = !out.spec; }  // any other sort: the filter + order already on the canvas, its reply line kept
  if (false) { const o = R0.steps.find(s => s.op === 'order'); const v = o && viewOf(o.sig, o.dir, items, R, text);
    if (v) { out.view = v; out.reply = v.sections.names.join(' · ') + ', ' + (out.via ? out.via.join(', ') + ' (a stand-in)' : byOf(o.sig, items, R) || 'by ' + CATALOGUE[o.sig].say) + (v.time ? ' · time split' : '') + (it === 'both' && out.ids.length !== items.length ? ' · ' + out.ids.length + ' of ' + items.length : '') + (out.range ? ' · ' + out.range : '');
      out.spec = viewSpec(v, items, R, out.reply, it === 'both' || R0.steps.some(s => s.op === 'where' && !s.empty) ? out.ids : null); } }
  return out;
}
// run steps (from read, or from the one-call planner: {steps:[{op:'where'|'order'|'top', sig, dir, n, word?}]}) on the items
export function run(R0, items) {
  R0.steps = R0.steps.map(s => ({ ...s, word: s.word || (s.sig && CATALOGUE[s.sig] ? (s.dir > 0 ? CATALOGUE[s.sig].hi : CATALOGUE[s.sig].lo) : '') }));
  const R = readers(items), out = { steps: R0.steps, terms: R0.terms, missing: 0 };
  let set = items.slice(); const said = [];
  const measured = k => R[k] ? items.filter(it => R[k](it) != null).length : 0;
  for (const s of R0.steps) if (s.sig && measured(s.sig) < Math.max(3, items.length / 3) && CATALOGUE[s.sig].proxy && measured(CATALOGUE[s.sig].proxy) >= 3) { s.via = CATALOGUE[s.sig].proxy; out.via = [...new Set((out.via || []).concat('by ' + CATALOGUE[s.via].say))]; s.sig = s.via; }
  for (const s of R0.steps) if (s.sig && !measured(s.sig)) { out.unmeasured = [...new Set((out.unmeasured || []).concat(CATALOGUE[s.sig].say))]; }
  for (const s of R0.steps) {
    if (s.op === 'where') { const rd = R[s.sig]; if (!rd) continue; const vals = set.map(rd), B = s.cutN ? { test: v => s.cutN.gt ? v > s.cutN.v : v < s.cutN.v, why: (s.cutN.gt ? 'over ' : 'under ') + s.cutN.v } : band(vals, s.sig, s.dir, R), next = set.filter((it, i) => vals[i] != null && B.test(vals[i]));
      if (next.length) { said.push((s.not ? 'not ' : '') + s.word + ' (' + B.why + ')'); set = next; }
      else { said.push('none ' + (s.not ? 'not ' : '') + s.word + ' (' + B.why + '), so ordered'); s.empty = true; out.fallback = true; } }
  }
  const ordS = R0.steps.find(s => s.op === 'order'), top = R0.steps.find(s => s.op === 'top');
  if (ordS) { const rd = R[ordS.sig]; if (rd) { const v = new Map(set.map(it => [it.id, rd(it)]));
    out.missing = set.filter(it => v.get(it.id) == null).length;
    set.sort((a, b) => { const x = v.get(a.id), y = v.get(b.id); if (x == null) return y == null ? 0 : 1; if (y == null) return -1; return ordS.dir > 0 ? y - x : x - y; });
    out.range = rangeTxt(ordS.sig, [...v.values()], R); if (ordS.sig === 'grain' && R.grainBy === 'noise') out.range += ' · ' + rangeTxt('iso', set.map(R.iso)); } }
  // with a band that emptied, the order runs over everything: never "none"
  if (out.fallback && ordS && ordS.within) { const rd = R[ordS.sig]; set = items.slice().sort((a, b) => { const x = rd(a), y = rd(b); if (x == null) return 1; if (y == null) return -1; return ordS.dir > 0 ? y - x : x - y; }); out.range = rangeTxt(ordS.sig, items.map(rd), R); }
  if (top) set = set.slice(0, top.n);
  out.ids = set.map(it => it.id);
  // the reply line: what it did · how many · the range it ordered over · what was not measured. Never "none".
  const ordW = ordS ? (ordS.within ? '' : ordS.noun && !ordS.deg ? (ordS.dir > 0 ? CATALOGUE[ordS.sig].hi : CATALOGUE[ordS.sig].lo) + ' first' : (ordS.deg ? ordS.deg + ' ' : '') + ordS.word + ' first') : '';
  out.by = ordS ? byOf(ordS.sig, items, R) : '';
  const cnt = top ? top.n + ' of ' + items.length : set.length !== items.length && !out.fallback ? set.length + ' of ' + items.length : '';
  if (out.unmeasured) { out.reply = out.unmeasured.join(', ') + ' not measured on this shoot yet · as shot'; out.ids = items.map(it => it.id); return out; }
  out.reply = [...said, ordW, ordW && !out.via ? out.by : '', cnt, out.range, out.via ? out.via.join(', ') : '', out.missing ? out.missing + ' not measured yet' : ''].filter(Boolean).join(' · ');
  return out;
}

// the state card's SIGNALS block: each signal's range on this shoot (what the one-call planner sees)
export function card(items) {
  const R = readers(items), L = [];
  for (const k in CATALOGUE) { const rd = R[k]; if (!rd) continue; const v = items.map(rd).filter(num); if (!v.length) continue;
    L.push(k + ': ' + rangeTxt(k, v) + (v.length < items.length ? ' (' + v.length + '/' + items.length + ')' : '') + ' · ' + CATALOGUE[k].lo + ' ↔ ' + CATALOGUE[k].hi); }
  return 'SIGNALS (name: range on this shoot · low ↔ high word)\n' + L.join('\n');
}
