// The wording of Skim's planner data set: how an editor might say each thing the reader's steps can do, loosely and not in the
// app's words. Every list is split T (may be trained on) / H (held out: a held row always uses an H frame, and H words never
// appear in a train row). All of it is made up here; none of it is the owner's (his own sentences are in legacy.mjs, held out).
const TH = (T, H) => ({T, H});

// clips named by what the Mac measures. step: the reader's word. adj: fits "the {a} ones"; np: whole noun phrases.
export const KINDS = {
  shaky: {adj:TH(['wobbly', 'jittery', 'bouncy', 'jerky', 'unsteady', 'jumpy', 'trembly', 'all over the place'], ['juddery', 'jiggly', 'seasick-making', 'rattly', 'earthquake-y']),
    np:TH(['the ones where the camera is jumping around', 'the ones where my hands were shaking', 'clips where i couldnt hold still', 'the ones that make you seasick'], ['the ones where i was walking and it bounces', 'anything that looks like i filmed it on a trampoline', 'the ones where the frame wont sit still'])},
  steady: {adj:TH(['rock solid', 'smooth', 'calm', 'not moving', 'locked down'], ['glassy smooth', 'dead still', 'tripod-solid']),
    np:TH(['the ones where the camera stays put', 'the ones i held still'], ['the ones that dont jiggle', 'clips where nothing wobbles'])},
  soft: {adj:TH(['fuzzy', 'mushy', 'smeary', 'not in focus', 'unfocused', 'blurry as hell', 'hazy'], ['smudgy', 'blurred to bits', 'vaseline-y', 'never in focus', 'foggy-looking']),
    np:TH(['the ones where focus missed', 'clips where the focus is off', 'the ones i didnt nail focus on'], ['the ones where it never found focus', 'anything where the focus hunted the whole time', 'the ones that look like i smeared the lens'])},
  sharp: {adj:TH(['crisp', 'tack sharp', 'in focus', 'razor sharp', 'crystal clear', 'nice and clear'], ['pin sharp', 'crispy', 'properly focused', 'sharp as a tack']),
    np:TH(['the ones where focus is bang on', 'the ones i nailed focus on'], ['the ones where you can count the eyelashes', 'clips where focus landed'])},
  dark: {adj:TH(['dim', 'murky', 'gloomy', 'too dark', 'way too dark', 'dingy', 'underlit'], ['pitch black', 'dark as a cave', 'shadowy', 'way under']),
    np:TH(['the ones where you cant see anything', 'the ones that came out too dark'], ['the ones where its basically black', 'clips i shot with not enough light'])},
  bright: {adj:TH(['blown out', 'too bright', 'overcooked', 'way too bright', 'nuked', 'glaring'], ['burnt out', 'blinding', 'white-hot', 'fried']),
    np:TH(['the ones where everything is white', 'the ones that came out too bright'], ['the ones where the highlights are toast', 'clips where everything is glowing white'])},
  crushed: {adj:TH([], []), np:TH(['the ones with no shadow detail', 'the ones where the blacks are gone', 'the inky ones'], ['the ones where the shadows are solid black blobs', 'the ones with clogged-up blacks'])},
  accidental: {adj:TH([], []), np:TH(['the pocket footage', 'the ones i filmed by mistake', 'the oops clips', 'the ones where i forgot to stop recording', 'the butt dials'], ['the whoops ones', 'the ones i didnt mean to film', 'clips where the camera was rolling by accident', 'the ones from when i forgot it was on'])},
  usable: {adj:TH(['good to go', 'workable', 'decent'], ['serviceable', 'fit to use']), np:TH(['the ones i can actually use', 'whatever is good enough to use'], ['the ones that pass muster'])},
  'the bad ones': {adj:TH([], []), np:TH(['the duds', 'the rubbish', 'the garbage', 'the stinkers', 'the no-hopers', 'the crap', 'the trash ones'], ['the write-offs', 'the lemons', 'the dross', 'the dead weight', 'the turkeys'])},
  undecided: {adj:TH([], []), np:TH(['the ones i havent decided on', 'whatever i havent looked at', 'the untouched ones', 'everything still up in the air', 'the ones with no verdict yet'], ['whats still to go through', 'the unsorted ones', 'ones i havent made my mind up about', 'the leftovers i never judged'])},
  kept: {adj:TH([], []), np:TH(['my picks', 'the ones i said yes to', 'my favourites', 'the winners', 'the ones im using', 'the ones i liked'], ['the yes pile', 'my selects', 'the ones that got the thumbs up', 'what i greenlit'])},
  maybes: {adj:TH([], []), np:TH(['the on-the-fence ones', 'my question marks', 'the not-sures', 'the ones i parked'], ['the fifty-fifty ones', 'the hmm pile', 'ones i was iffy on'])},
  cuts: {adj:TH([], []), np:TH(['the ones i binned', 'the rejects', 'the no pile', 'what i threw out'], ['the ones i axed', 'the discards', 'what got the chop'])},
  'long takes': {adj:TH([], []), np:TH(['the long ones', 'the marathon takes', 'the ones that go on forever', 'the lengthy clips', 'the big rambling takes'], ['the ones that drag on', 'the endless takes', 'the never-ending ones'])},
  short: {adj:TH([], []), np:TH(['the tiny clips', 'the quick little ones', 'the blink-and-you-miss-it ones', 'the little snippets', 'the super brief ones'], ['the itty bitty ones', 'the ones that barely last a second', 'the blips'])},
  'slow motion': {adj:TH([], []), np:TH(['the slowmo stuff', 'the 120 stuff', 'the high speed clips', 'the slowed down ones'], ['the overcranked ones', 'the ones shot for slow mo'])},
  vertical: {adj:TH([], []), np:TH(['the phone-style tall ones', 'the upright ones', 'the portrait clips', 'the ones shot the tall way'], ['the ones stood on end', 'the tall skinny clips'])},
  'best take': {adj:TH([], []), np:TH(['the best go of each shot', 'the winning take of each', 'the best attempt at each shot'], ['the pick of each repeat', 'the top try of every setup'])},
};
export const NPF = TH(['the {a} ones', 'the {a} clips', 'anything {a}', 'all the {a} stuff', 'whatever is {a}', 'every {a} one', 'the {a} shots', 'any {a} ones'], ['any that are {a}', 'everything that came out {a}', 'the {a} bunch', 'each {a} clip', 'the {a} lot']);
export const DAYF = TH(['day {n}', 'day {w}', 'the {o} day'], ['the {o} day of the trip', 'day number {n}']);
export const ALLX = TH(['everything', 'all of it', 'the whole lot', 'every clip', 'all the clips'], ['the entire shoot', 'the lot of them']);
export const THOSE = TH(['them', 'those', 'these', 'that lot'], ['that bunch', 'these ones']);

export const SHOW = TH(['show me {X}', 'where are {X}', 'can i see {X}', 'pull up {X}', 'let me look at {X}', '{X}?', 'gimme {X}', 'i wanna see {X}', 'what about {X}', 'lets see {X}', 'bring up {X}', 'i need to look at {X}'],
  ['dig out {X}', 'fish out {X}', 'lemme have a peek at {X}', 'round up {X} for me', 'surface {X}', 'any chance i could look over {X}', 'point me at {X}']);
// a question about clips: it shows them and never changes them
export const ASKQ = TH(['which ones are {a}', 'are any of them {a}', 'how many came out {a}', 'should i bin {X}', 'is it worth keeping {X}', 'do i have a problem with {X}', 'how much of this is {a}'],
  ['would you chuck {X}', 'am i in trouble with {X}', 'how bad is the situation with {X}', 'reckon {X} are worth saving']);
export const ORD = {
  'longest first': TH(['longest at the top', 'by running time, longest leading', 'from the longest down to the shortest', 'biggest first lengthwise'], ['in order of how long they go on, long ones leading', 'with the marathon ones heading the list']),
  'shortest first': TH(['quickest at the top', 'from the shortest up to the longest', 'littlest first lengthwise'], ['briefest leading', 'tiny ones heading the list']),
  'newest first': TH(['latest at the top', 'most recent leading', 'backwards in time', 'last thing i shot at the top'], ['freshest leading', 'in reverse shooting order']),
  'sharpest first': TH(['crispest at the top', 'best focus leading', 'from the crispest down', 'ranked on focus, best at the top'], ['ranked by how in-focus they are', 'with the pin-sharp ones heading the list']),
  'softest first': TH(['fuzziest at the top', 'worst focus leading', 'mushiest at the top'], ['smudgiest leading', 'ranked by how out of focus they are, worst leading']),
  'steadiest first': TH(['smoothest at the top', 'calmest leading', 'least wobbly at the top'], ['rock-solidest leading', 'ranked by how still the camera is']),
  'shakiest first': TH(['wobbliest at the top', 'worst shake leading', 'jitteriest at the top'], ['most juddery leading', 'ranked by how much the camera bounces']),
  'brightest first': TH(['lightest at the top', 'most blown out leading'], ['most glaring leading']),
  'darkest first': TH(['dimmest at the top', 'murkiest leading'], ['gloomiest leading']),
  'by day': TH(['a section per day', 'each day in its own row', 'grouped by shooting day', 'one pile per day'], ['a separate strip for every day', 'bundled by which day it was']),
  'by length': TH(['grouped by how long they are', 'in piles by duration', 'bucketed by running time'], ['bundled by how long each one runs', 'a strip per length band']),
};
export const ORDF = TH(['{O}', '{X} {O}', 'line up {X} {O}', 'can you arrange {X} {O}', 'i want {X} {O}', 'put {X} {O}'], ['{X}, and make it {O}', 'lay out {X} {O}', '{O} for {X}', 'stack {X} {O}']);
export const MARK = {
  cut: TH(['get rid of {X}', 'bin {X}', 'trash {X}', 'lose {X}', 'chuck {X}', 'kill {X}', '{X} can go', 'i dont want {X}, bin them', 'delete {X}', 'nuke {X}', 'dump {X}', 'throw out {X}', '{X} need to go'],
    ['axe {X}', 'scrap {X}', 'send {X} packing', '{X} have got to go', 'weed out {X}', '86 {X}', 'bye bye {X}', 'sling {X}', 'give {X} the boot']),
  keep: TH(['hang on to {X}', 'hold onto {X}', 'save {X}', '{X} are keepers', 'i want {X} in, keep them', '{X} stay, keep them', 'yes to {X}, save those', 'keep hold of {X}'], ['lock in {X}', 'bank {X}', 'thumbs up on {X}, save them', '{X} make the final list, save them']),
  maybe: TH(['not sure about {X}, mark them maybe', 'put {X} down as maybe', '{X} are a maybe', 'park {X} as maybes', 'maybe pile for {X}'], ['on the fence about {X}, maybe them', '{X} get a maybe from me', 'stick {X} in the maybes']),
  unmark: TH(['clear the marks on {X}', 'undo what i decided about {X}', 'take the marks off {X}', 'remove my decision on {X}'], ['wipe my decisions on {X}', 'put {X} back to undecided', 'forget what i picked for {X}']),
};
export const LOOK = {
  warmer: TH(['warm up {X}', '{X} need more warmth', 'give {X} a more golden feel', '{X} look too cold, warm them', 'add some warmth to {X}', '{X} a touch more orange'], ['toast up {X} a little', '{X} could do with a sunnier tint', 'take the chill off {X}']),
  cooler: TH(['cool down {X}', '{X} are too orange, cool them', 'make {X} a bit bluer', 'take some warmth out of {X}', '{X} need to be colder'], ['ice {X} down a notch', '{X} are too yellow, pull that back', 'less toasty on {X}']),
  brighter: TH(['lift {X} a bit', 'brighten up {X}', '{X} need more light', 'open up {X}', 'bring up the exposure on {X}', '{X} look underexposed, fix that'], ['give {X} a bit more juice exposure-wise', 'bump {X} up a stop or so', '{X} could be lighter']),
  darker: TH(['bring down {X} a bit', 'darken {X}', '{X} are too hot, pull them down', 'take the exposure down on {X}', '{X} need to be a bit darker'], ['knock {X} back a little exposure-wise', 'dial {X} down, too bright', '{X} could be dimmer']),
};
export const HELP = TH(['take a first crack at this', 'help me make a dent in this', 'can you get me started', 'i dont know where to begin with this lot', 'this is a mess, help', 'have a go at this for me', 'give me a hand with this pile', 'do the grunt work for me', 'get the ball rolling on these', 'start me off'],
  ['triage this for me', 'im drowning here, help', 'knock this into shape', 'break the back of this for me', 'pre-sort this for me', 'take the first swing at it']);
export const HELPD = TH(['take a first crack at {D}', 'help me make a dent in {D}', 'get me started on {D}', '{D} is a mess, help', 'do the grunt work on {D}', 'have a go at {D}'], ['triage {D} for me', 'knock {D} into shape', 'break the back of {D}']);
export const BEST = TH(['whats my best stuff', 'show me the good stuff', 'what are the winners here', 'whats actually worth using', 'the cream of the crop', 'the money shots', 'what would you use from this', 'whats the best of this lot'], ['the pick of the bunch', 'top shelf stuff only', 'what are the bangers', 'which ones are gold']);
export const WORST = TH(['which of these are trash', 'what are the stinkers', 'which ones are hopeless', 'what should i not bother with', 'whats unusable here'], ['what are the write-offs', 'whats dead weight here', 'which ones should i be ashamed of']);
export const OVER = TH(['what have i got here', 'give me the lay of the land', 'talk me through this shoot', 'whats the overall picture', 'break down what i shot'], ['summarise this lot for me', 'whats the state of play', 'give me the big picture', 'what am i working with']);
export const VS = TH(['is it mostly {a} or {b}', 'how do {a} and {b} compare', 'i wish i could see {a} next to {b}', 'put {a} beside {b}', '{a} on one side {b} on the other'], ['wouldnt it be neat to have {a} in one strip and {b} in another', 'set {a} off from {b} so i can compare', '{a} alongside {b} please']);
export const VSP = [['sharp', 'soft', 'the sharp ones', 'the blurry ones'], ['shaky', 'steady', 'the shaky ones', 'the steady ones'], ['dark', 'bright', 'the dark ones', 'the bright ones'], ['kept', 'cuts', 'what i kept', 'what i cut'], ['long takes', 'short', 'the long takes', 'the short clips']];
// a wish for a view or a step the canvas has: it shows, it never changes a clip
export const WISHV = TH(['i wish i could just see {X} without all the noise', 'if only {X} would float up where i can see them', 'why cant i just have {X} in front of me', 'all i really want is {X} on screen'], ['in a perfect world {X} would just be right there', 'wouldnt it be lovely to have just {X} laid out', 'dream scenario: only {X} showing']);
export const WISHO = TH(['wouldnt it be nice if this was just {O}', 'i wish these were simply {O}', 'if only it was all {O}'], ['in a perfect world its {O}', 'dream scenario: {O}']);
// things nobody can measure: what is in the picture, a mood, a part of the film, a look by name, work the canvas does not do
export const THING = TH([['the dog', 'dog'], ['my mum', 'mum'], ['the kids', 'kids'], ['the car', 'car'], ['the beach', 'beach'], ['the waves', 'wave'], ['the mountain', 'mountain'], ['the food', 'food'], ['the cake', 'cake'], ['the bride', 'bride'], ['the boat', 'boat'], ['the city lights', 'city'], ['people dancing', 'dancing'], ['me talking to camera', 'talking'], ['the birds', 'bird'], ['the campfire', 'campfire'], ['the rain', 'rain'], ['the snow', 'snow'], ['the market', 'market'], ['the temple', 'temple'], ['the bikes', 'bike']],
  [['the cat', 'cat'], ['grandad', 'grandad'], ['the waterfall', 'waterfall'], ['the fireworks', 'firework'], ['the train', 'train'], ['the horses', 'horse'], ['someone waving', 'waving'], ['the bridge', 'bridge'], ['the tent', 'tent'], ['the coffee', 'coffee'], ['the lake', 'lake']]);
export const THINGF = TH(['find the clips with {t}', 'anything with {t}', 'show me {t}', 'the {t0} shots', 'wheres {t}', 'do i have {t} anywhere', 'bin the {t0} clips', 'keep everything with {t}', '{t} at the top', 'search for {t}', 'look for {t}', 'all the ones of {t}'],
  ['got any {t}', 'whichever has {t} in it', 'the {t0} clips first', 'track down {t}', 'hunt for {t}', 'sling the {t0} ones']);
export const MOOD = TH(['calm', 'happy', 'epic', 'cinematic', 'dramatic', 'funny', 'cosy', 'romantic', 'energetic'], ['dreamy', 'tense', 'peaceful', 'chaotic', 'nostalgic']);
export const MOODF = TH(['something {m} to finish on', 'the {m} ones', 'anything that feels {m}', 'i need a {m} moment'], ['whichever feels most {m}', 'give me the {m} bits']);
export const PART = TH(['the intro', 'the ending', 'b-roll', 'a title shot', 'the opener', 'a transition', 'an establishing shot', 'cutaways'], ['the outro', 'the montage', 'a cold open', 'filler', 'the hook']);
export const PARTF = TH(['i need {p}', 'what could work as {p}', 'find me {p}', 'something for {p}'], ['what would make {p}', 'got anything for {p}']);
export const STYLE = TH(['a wes anderson film', 'a music video', 'vintage film', 'a documentary', 'teal and orange'], ['a perfume ad', 'an old home movie', 'a netflix show', 'film noir']);
export const STYLEF = TH(['make it look like {s}', 'give it that {s} look', 'grade it like {s}'], ['i want it to feel like {s}', 'can it have that {s} vibe']);
export const TELL = TH(['whats in these clips', 'tell me what each clip is about', 'what was i even filming here', 'describe whats happening in these'], ['caption these for me', 'whats going on in the long ones', 'give me a one-liner for each clip']);
export const BEYOND = TH(['i wish this would just cut itself to the music', 'wish it could add subtitles', 'if only it could remove the wind noise', 'wouldnt it be great if it made a trailer for me', 'export it for instagram', 'upload it to youtube', 'add a speed ramp', 'put a fade between them', 'sync it to the beat', 'make a highlight reel', 'match the colour to my phone footage'],
  ['wish it would stitch these into one film on its own', 'if only it could mute the swearing', 'i wish it could blur the faces', 'auto-caption everything', 'put a logo in the corner', 'wish it could tell me which song fits']);
// the four whole steps
export const PVON = TH(['make it look normal', 'get rid of that grey flat look', 'why is everything so grey, fix it', 'un-log it', 'colour it properly', 'make the log footage look right', 'turn on the colour conversion', 'i cant judge anything with this flat picture, sort the colour'], ['can the footage not look so flat and milky', 'give me proper colour not this dishwater', 'de-log the lot', 'normalise the colour so it looks like real life']);
export const PVOFF = TH(['go back to the flat look', 'show me the raw log picture', 'turn the colour conversion off', 'undo the colour conversion', 'i want to see it flat again'], ['back to grey please', 'strip the 709 off', 'let me see it as the camera recorded it']);
export const PROP = TH(['mark out the good part of each clip', 'find the usable bit of every clip', 'rough in some trims', 'suggest where each clip should start and end', 'trim them for me', 'tighten each clip to its best stretch', 'pick the best few seconds of each one'], ['do the in and out points for me', 'guess the trims', 'top and tail each one for me', 'pre-trim everything']);
export const WAIT = TH(['let me eyeball them first', 'give me a sec to check', 'dont do anything else till i say', 'i wanna go over it myself', 'stop and let me look', 'i need a minute with these'], ['hold your horses while i look', 'dont carry on till i say so', 'wait for my ok', 'let me sanity check it']);
export const FSD = TH(['put my picks in one folder and the rest by date', 'save them out: keepers together, everything else per day', 'folder for favourites, then a folder a day for the rest', 'organise it on disk with selects first and then days'], ['box up the winners separately and split the leftovers into day folders', 'file my yeses in one folder, the others in a folder per day']);
export const FD = TH(['make a folder for each day', 'split them into folders by date', 'one folder per day please', 'sort them onto disk in day folders'], ['a directory per shooting day', 'day folders for the lot']);
// acting on what the step before showed
export const FOLLOW = {
  'cut those': TH(['chuck em', 'get shot of them', 'those can go', 'kill that lot', 'bin the lot of them'], ['sling that lot', 'give that bunch the boot']),
  'keep those': TH(['hang onto them', 'those are good, save em', 'keep hold of that lot'], ['that bunch stays, save them', 'bank that lot']),
  'maybe those': TH(['park em as maybes', 'put those down as maybe'], ['stick that bunch in the maybes']),
  'those warmer': TH(['warm em up a bit', 'give them a more golden feel', 'add some warmth to those'], ['toast that bunch up a little', 'take the chill off those']),
  'those cooler': TH(['cool em down a bit', 'make them a bit bluer'], ['ice that bunch down a notch']),
  'those brighter': TH(['lift em a bit', 'brighten those up', 'open them up a touch'], ['bump that bunch up a stop or so']),
  'those darker': TH(['bring em down a bit', 'darken those a touch'], ['knock that bunch back a little']),
};
// said around an ask: how it starts, how it ends, a ramble before it, a reason after it, a change of mind in the middle
export const PRE = TH(['ok so', 'right,', 'hey', 'um', 'so basically', 'alright listen', 'quick one -', 'ok real quick', 'i was thinking,', 'honestly', 'look,', 'sooo', 'yo'], ['righto,', 'ok here goes,', 'hmm', 'small thing:', 'listen up,']);
export const SUF = TH(['please', 'pls', 'thanks', 'if you can', 'cheers', 'ok?', 'for me', 'ta', 'when you get a sec', 'asap'], ['if thats alright', 'much appreciated', 'yeah?', 'sharpish']);
export const RAMBLE = TH(['ive been staring at this for an hour and my eyes hurt so', 'my editor is going to kill me if i send this as is so', 'we fly out tomorrow and i need this done tonight so', 'ok bear with me i dont really know the proper words for this but', 'i know this is a weird way to ask but', 'not sure if you can do this but here goes:', 'i always forget how to do this in other apps so just'],
  ['its three in the morning and i cant think straight so', 'my laptop fan sounds like a jet engine and i want to be done so', 'no idea what the technical term is but', 'this is probably obvious to everyone else but']);
export const REASON = TH(['because i cant use them anyway', 'theyre doing my head in', 'cos the client will never go for it otherwise', 'since nobody wants to sit through that', 'before i lose my mind', 'so i can actually think'], ['or ill be here all night', 'its driving me up the wall', 'so future me doesnt hate me']);
export const FIX = TH([', no wait, ', ' actually no, i mean ', ' - scratch that, '], [' - sorry, i meant ', ' er no, ']);
// between the parts of one long ask: glue the reader splits at (each part is then read on its own) and glue it does not
export const SPLIT = TH([' then ', '. ', ', then ', ' and then ', '. then ', ' after that ', '. next up ', '; ', ' afterwards ', '. finally '], [' once thats done ', '. lastly ', ' afterward ', '! ', ' hten ']);
export const JOIN = TH([' and also ', ' plus ', ' oh and ', ' & ', ' + ', ' as well as ', ', also ', ' and while youre at it '], [' not forgetting ', ' on top of that ', ' -- ', ' / ', ' while youre in there ']);

// ——— messiness: how it is typed. level 0 as written, 1 light, 2 messy, 3 broken
const NEAR = {a:'sq', b:'vn', c:'xv', d:'sf', e:'wr', f:'dg', g:'fh', h:'gj', i:'uo', j:'hk', k:'jl', l:'k', m:'n', n:'bm', o:'ip', p:'o', q:'w', r:'et', s:'ad', t:'ry', u:'yi', v:'cb', w:'qe', x:'zc', y:'tu', z:'x'};
const SLANG = [[/\byou\b/g, 'u'], [/\byour\b/g, 'ur'], [/\bplease\b/g, 'plz'], [/\bbecause\b/g, 'bc'], [/\bthem\b/g, 'em'], [/\bwant to\b/g, 'wanna'], [/\bgoing to\b/g, 'gonna'], [/\bkind of\b/g, 'kinda'], [/\bthough\b/g, 'tho'], [/\bwith\b/g, 'w/'], [/\band\b/g, 'n'], [/\bare\b/g, 'r'], [/\bto\b/g, '2'], [/\bfor\b/g, '4'], [/\bokay\b/g, 'k'], [/\bthe\b/g, 'teh']];
export function typo(w, r) { if (w.length < 4 || /[^a-z]/.test(w)) return w; const i = 1 + Math.floor(r() * (w.length - 2)), k = r();
  return k < 0.35 ? w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2) : k < 0.6 ? w.slice(0, i) + w.slice(i + 1) : k < 0.8 ? w.slice(0, i) + w[i] + w.slice(i) : w.slice(0, i) + (NEAR[w[i]] || w[i])[0] + w.slice(i + 1); }
export function mess(text, r, level) { let t = text; if (!level) return t;
  if (level >= 1) { if (r() < 0.5) t = t.replace(/'/g, ''); if (r() < 0.3) t = t + pickOf(r, ['.', '!', '?', '..', ' :)', '!!']); if (r() < 0.2) t = t[0].toUpperCase() + t.slice(1); }
  if (level >= 2) { const p = level === 2 ? 0.1 : 0.22; t = t.split(' ').map(w => r() < p ? typo(w, r) : w).join(' ');
    for (const [re, to] of SLANG) if (r() < (level === 2 ? 0.12 : 0.25)) t = t.replace(re, to);
    if (r() < 0.3) t = t.replace(/, /g, () => pickOf(r, [' ', ',, ', ' , ', ', '])); if (r() < 0.2) t = t.replace(/ /, '  '); }
  if (level >= 3) { const W = t.split(' ');
    if (W.length > 3 && r() < 0.5) { const i = Math.floor(r() * (W.length - 1)); if (W[i + 1].length > 1) { W[i] += W[i + 1][0]; W[i + 1] = W[i + 1].slice(1); } }   // the space a key late: "based on" → "basedo n"
    if (W.length > 3 && r() < 0.3) { const i = Math.floor(r() * (W.length - 1)); W.splice(i, 2, W[i] + W[i + 1]); }   // two words run together
    t = W.filter(Boolean).join(' '); const k = r(); if (k < 0.2) t = t.toUpperCase(); else if (k < 0.35) t = t.replace(/\b[a-z]/g, c => r() < 0.4 ? c.toUpperCase() : c);
    if (r() < 0.3) t = t.replace(/ (?=\w)/, pickOf(r, [' uh ', ' like ', ' um ', ' er '])); }
  return t.replace(/\s+$/, ''); }
function pickOf(r, L) { return L[Math.floor(r() * L.length)]; }

// ——— suite 2: how people talk to something that listens. Each family has a twin where the right answer is to change nothing.
// hands off: he says what not to do, and asks only to see
export const GUARD = TH(['dont delete anything, i just want to look at {X}', 'show me {X} but dont bin them yet', 'just {X} for now, hands off otherwise', 'no changes please, only pull up {X}', 'i only want to see {X}, dont mark anything', 'not deciding anything yet, let me see {X}', '{X}, look dont touch'],
  ['nothing gets binned yet, just surface {X}', 'hold fire on any marking, i only need eyes on {X}', 'purely a look at {X}, no verdicts', 'dig out {X} but keep your mitts off the marks']);
// thinking aloud: not an order
export const MUSE = TH(['im wondering whether {X} are even worth it', 'part of me wants to bin {X} but im not sure yet', 'thinking about losing {X}, havent decided', 'not sure how i feel about {X}', '{X} are bugging me', 'i keep going back and forth on {X}', 'hmm, {X}... dunno'],
  ['torn on {X} to be honest', 'cant make my mind up about {X}', 'on the fence whether {X} earn their place', '{X} are nagging at me']);
// an order said as a favour: it is still an order
export const POLITE = {
  cut: TH(['could you bin {X} for me', 'would you mind losing {X}', 'can we get rid of {X}', 'any chance you could chuck {X}', 'do me a favour and trash {X}', 'be a star and dump {X}'], ['might i trouble you to axe {X}', 'would it be a pain to scrap {X}', 'can you do the honours and sling {X}']),
  keep: TH(['could you hang on to {X} for me', 'can we save {X}', 'would you mind keeping hold of {X}', 'do me a favour and save {X}'], ['might i trouble you to bank {X}', 'can you do the honours and lock in {X}']),
};
// asking what it thinks: shown, never changed
export const OPINION = TH(['do you think i should lose {X}', 'would it be mad to keep {X}', 'is binning {X} the right call', 'am i wrong to want {X} gone', 'what would you do with {X}', 'be honest, are {X} any good'],
  ['talk me out of chucking {X}', 'is it crazy to hold on to {X}', 'whats your take on {X}', 'would a sane person keep {X}']);
export const COND = {
  cut: TH(['if any of them are {a}, bin them', 'anything {a}? if so get rid of it', 'bin whatever turns out to be {a}, if anything', 'if some came out {a} they can go'], ['should any prove {a}, axe them', 'supposing some are {a}, they have got to go']),
  keep: TH(['if any of them are {a}, save them', 'anything {a}? if so hang on to it'], ['should any prove {a}, bank them']),
  show: TH(['if any of them are {a} i want to see them', 'anything {a}? if so show me', 'in case some are {a}, pull them up'], ['supposing some are {a}, surface them', 'should any prove {a}, point me at them']),
};
// somebody else's word, passed on
export const SAID = {
  cut: TH(['my client says {X} have to go', 'the director wants {X} out', 'the boss said to lose {X}', 'apparently {X} are not allowed in the final, so bin them'], ['word from the producer is that {X} get the chop', 'my partner insists {X} have got to go']),
  keep: TH(['the client loves {X}, keep them', 'my editor asked me to hold on to {X}'], ['the couple adore {X}, bank them']),
  show: TH(['the director wants to see {X}', 'my client asked for {X}', 'the editor needs a look at {X}'], ['the producer is asking after {X}', 'my partner wants a peek at {X}']),
};
// a limit added after the ask
export const AFTER = TH([', just the day {n} ones though', ' - only from {D} mind', ', but only {D}', ' ... the {D} ones i mean'], [', {D} only that is', ' ... well, just the ones off {D}']);
// the action changes mid-sentence: [what he typed, the action that stands (none: only shown)]
export const SWAP = TH([['bin {X}, actually no just park them as maybes', 'maybe'], ['get rid of {X}, wait, keep them instead', 'keep'], ['save {X} - hmm no, on second thought bin them', 'cut'], ['bin {X}... actually dont, just show me them', null], ['keep {X}, no hang on, dont mark anything, just pull them up', null], ['lose {X} - no wait thats too harsh, maybe pile', 'maybe']],
  [['axe {X} - sorry, make that maybes', 'maybe'], ['bank {X}, er no, scrap them', 'cut'], ['scrap {X}, on reflection leave them be and just surface them', null], ['sling {X}... tell a lie, lock them in', 'keep']]);
// talk that asks for nothing (some of it names an action in passing)
export const CHAT = TH(['my last editor used to delete everything and it drove me nuts', 'ive had way too much coffee today', 'this trip was honestly the best week of my life', 'thanks for bearing with me', 'youre doing great by the way', 'sorry im all over the place today', 'i keep meaning to learn this properly', 'no rush on any of this', 'i nearly binned the whole project last week', 'my mate says i always keep too much', 'last time i cut too much and regretted it', 'thanks thats perfect', 'lol ok', 'nice one', 'hi there', 'good morning'],
  ['my old boss would have chucked half of this without looking', 'been at this since breakfast', 'you are a lifesaver by the way', 'apologies for the stream of consciousness', 'i always overshoot and regret it later', 'cheers that did the trick', 'haha fair enough', 'evening']);
export const ANYWAY = TH([' anyway ', ' but anyway ', ', long story short ', ' so yeah ', ' - anyhow '], [' be that as it may ', ', moving on, ', ' - where was i, ']);
// an editor's own jargon: [what he typed, the steps]
export const TECH = TH([['cull the oof clips', ['soft', 'cut those']], ['reject anything with camera shake', ['shaky', 'cut those']], ['filter to the selects', ['kept']], ['filter to unrated', ['undecided']], ['sort by duration descending', ['longest first']], ['sort by focus score desc', ['sharpest first']], ['push the underexposed takes up a stop', ['dark', 'those brighter']], ['pull the overexposed takes down', ['bright', 'those darker']], ['apply the display transform', ['rec709 on']], ['bypass the lut', ['rec709 off']], ['set in and out points on everything', ['propose windows']], ['show the hfr clips', ['slow motion']], ['show the 9:16 clips', ['vertical']], ['warm the white balance on everything', ['all clips warmer']]],
  [['ditch the out-of-focus takes', ['soft', 'cut those']], ['reject the handheld jitter', ['shaky', 'cut those']], ['isolate the unrated clips', ['undecided']], ['rank by clip length descending', ['longest first']], ['rank by sharpness descending', ['sharpest first']], ['lift the underexposed clips', ['dark', 'those brighter']], ['normalise the log to 709', ['rec709 on']], ['kill the viewing lut', ['rec709 off']], ['rough in ins and outs across the board', ['propose windows']], ['pull the high frame rate stuff', ['slow motion']], ['pull the portrait-orientation clips', ['vertical']], ['cool the white balance across the board', ['all clips cooler']]]);
// what a day gave him: [what he typed, the reader's word]
export const DIAG = TH([['what went wrong on {D}', 'the bad ones'], ['how bad is {D}', 'the bad ones'], ['is anything from {D} usable', 'usable'], ['what can i save from {D}', 'usable']], [['how much of {D} is beyond saving', 'the bad ones'], ['did {D} give me anything fit to use', 'usable']]);
