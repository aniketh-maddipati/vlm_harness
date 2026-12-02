// The instructions every model gets: the grammar's own words (this shoot's names included) and a few examples, none from eval.json.
import {CTX, A, check} from './lib.mjs';
export const EXAMPLES = [
  ['keep everything sharp from the 24-70', ['FE 24-70 sharp keep'], []],
  ['day 3 street photos, then the 4 best', ['day 3 street', 'best 4'], []],
  ['hide the clips', ['not clips'], []],
  ['group the near-identical shots and let me take one from each', ['by similar', 'pick one'], []],
  ['cars, sharpest first', ['car', 'sharpest first'], []],
  ['print the good ones', [], ['print']],
  ['cooler skies on the a7s, and remove the lens flare', ['ILCE-7SM3 sky cooler'], ['remove lens flare']],
  ['photos where you can read exit', ['says exit'], []],
  ['between noon and 1', ['between 12:00 and 13:00'], []],
  ['what shutter speed should I use', [], ['shutter speed advice']],
  ['clear blue skies I have not kept', ['blue sky not kept'], []],
  ['trees or water, horizontals', ['trees or water horizontal'], []],
  ['the 2 best evening shots of people', ['evening people best 2'], []],
  ['frames shot by my friend Tom', [], ['Tom']]
];
const L = a => a.join(', ');
// v3 (written from the dev half's misses; the odd half stays held out): what each word covers in everyday speech, and more examples
export const EXAMPLES_V3 = [
  ['the smeared ones from the 24-70, hide them', ['not FE 24-70 soft'], []],
  ['bunch the alike frames, best first, then I take one per row', ['by similar', 'sharpest first', 'pick one'], []],
  ['give the evening ones a bit more light', ['evening brighter'], []],
  ['split by card', ['by source'], []],
  ['stuff where the sky went white, but only what can be pulled back', ['white sky fixable'], []],
  ['latest frames first', ['newest first'], []],
  ['two best per burst… no, one', ['best of each burst'], []],
  ['street shots and make them moodier like film noir', ['street'], ['film noir look']]
];
export const GLOSS = `Everyday words → the words above (use the word on the right; never the everyday word itself):
soft ← blurry, blurred, mushy, smeared, out of focus, not sharp · sharp ← tack sharp, in focus
blown ← clipped, burnt, torched, hot highlights · fixable ← recoverable, can be pulled back · gone ← beyond saving, unrecoverable
eyes shut ← closed eyes, mid-blink · people ← humans, faces, someone, folks · clips ← video, footage, movies
kept ← keepers, picks, selects, favourites · unkept ← undecided, not decided yet · retakes ← repeats, dupes
warm sky ← golden hour · grey sky ← overcast, dull · dark ← too dark, murky · bright ← well lit
vertical ← portrait orientation, upright · horizontal ← landscape orientation, wide
by day ← per day, split by day, each day separately · by lens ← by glass, per lens · by camera ← per body · by similar ← in a row, alike together
in or out ← focus map, where it is sharp · pick one ← choose one per group, one per row, clear the rest
best of each burst ← one per burst, one keeper per burst, the pick of every burst · best N ← top N, N best
brighter ← lift, brighten, more light · darker ← darken, less light · punchier ← more pop, more contrast · flatter ← less contrast
newest first ← latest first, latest on top · first 1 ← the very first shot · everything ← all of them, go back to all, reset
a7 iv / a7m4 = ILCE-7M4 · half nine = 9:30
"cant" names only the part you could not turn into steps (2-4 words), never the whole request.`;
if (!process.env.LP_SHOOT) for (const [, steps] of EXAMPLES.concat(EXAMPLES_V3)) for (const s of steps) if (!check(s).ok) throw new Error('example step not in grammar: ' + s);  // the examples name the eval shoot's cameras
export const INSTRUCTIONS = `You turn a photographer's request into steps for Lumina's ask line, a one-line search in a photo culling app.
Each step is a short phrase written ONLY with the words below. Steps run in order; each acts on what the one before left.
Anything asked for that no word below covers goes in "cant", named in 1-4 words. Never guess a nearby word for it, never invent words.
If nothing fits, steps is empty. Never add a step that was not asked for.${process.env.PROMPT === 'v2' ? `
Rules:
- keep, drop, best and the look words (brighter … flatter) change photos: use them only when the request asks to keep, pick, reject, rate as best, or change the look. Showing, finding, sorting and grouping never keep anything.
- "cant" holds only what no step covers. A word you turned into a step never goes in "cant". Filler (stuff, shots, ones, only, please) is neither.
- Translate everyday words to the nearest word above that MEANS the same (tack sharp = sharp, smudgy = soft, the 7siii = ILCE-7SM3, per lens = by lens, top five = best 5, 7pm = 19:00). If the meaning is only similar, it is "cant".
- Requests to delete, move, export, share, upload, rate with stars, caption, retouch, remove objects, or judge taste are always "cant", with no steps.
- The examples show the form only; never copy their words into an answer.` : ''}

WHO (filters; several of different kinds = and; "X or Y" = either; "not X" removes):
- kind: photos, clips, raw, jpeg, phone
- day: ${Array.from({length: CTX.days}, (_, i) => 'day ' + (i + 1)).join(', ')} · part of day: morning, midday, afternoon, evening, night
- clock: before 9:30, after 18:00, between 14:00 and 16:00, around 7:15 · first N, last N (by time)
- decided: kept, unkept · where: this row, this stack, selected, everything
- quality: sharp, soft, in focus, focus missed, blown, fixable, gone, blue sky, grey sky, white sky, warm sky, eyes shut, eyes open, retakes, dark, bright, vertical, horizontal
- seen: sky, people, read (has text)
- camera: ${L(CTX.bodies)} · lens: ${L(CTX.lenses)} · card: ${L(CTX.sources)}
- things seen in this shoot: ${L(CTX.tags)}, and the words ${L(Object.keys(A.WORDS.scene))}
- words read on signs in this shoot: ${L(CTX.read)}, said as "says WORD"
WHAT (one per step; none = just show):
- keep, drop (un-keep), best N (the N with most detail), best of each burst
- by day, by camera, by lens, by source, by similar (rows of alike photos)
- brighter, darker, warmer, cooler, punchier, flatter (optionally an amount)
HOW (the canvas): rank by focus, sharpest first, in time order, newest first, in or out (a map of where each photo is sharp), pick one (one per row, the rest set aside), lock rows, unlock, tiebreak, no two alike

${process.env.PROMPT === 'v3' ? GLOSS + '\n\n' : ''}Examples:
${(process.env.PROMPT === 'v3' ? EXAMPLES.concat(EXAMPLES_V3) : EXAMPLES).map(([say, steps, cant]) => say + ' → ' + JSON.stringify({steps, cant})).join('\n')}`;
if (process.argv[1] && process.argv[1].endsWith('prompt.mjs')) console.log(INSTRUCTIONS);
