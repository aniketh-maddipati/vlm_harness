// Held out, never trained on: the sentences measured before this data set existed, on the shoot they were measured on (world.fixed),
// with gold written by hand. 'owner': his own sentence of 2026-12-07, verbatim, whole and clause by clause (the reader reads every
// clause today, so the model is only asked these if the reader ever stops). 'brief-eval': brief-eval.mjs's dev and held sentences.
// 'run': the other four compound sentences of run-model.json.
import { A, fixed, reader } from './world.mjs'; import { run } from './run.mjs';
const HELP = 'undecided accidental or soft or shaky', OWN = 'rec709 and then keep it warm for all clips and order based on subject shaprness. draw the window on each clip dotted line where there arent any peripheral distrubances or obstructions and hten ill go. afterward save to folder system thats sorting the clips basedo n current keeps and then rest are day by day for my trip';
const OWNG = [['rec709 on'], ['all clips warmer'], ['sharpest first'], ['propose windows'], ['wait for me'], ['folders by selected then days']];
const BE = [
  ['tidy this up for me', [HELP]], ['what should open the film', [], ['open the film']], ['the dog running on the beach', [], ['the dog', 'the beach']], ['help me get through these faster', [HELP]], ['make a first pass', [HELP]],
  ["ditch everything that's out of focus or wobbly", ['soft or shaky', 'cut those']], ['where do i even start', [HELP]], ['weed out the duds', ['the bad ones', 'cut those']],
  ['clean up day one for me', ['day 1 accidental or soft or shaky']], ["what's my strongest material", ['usable sharpest first']], ['anything with people laughing', [], ['people laughing']], ['sort out the second day', ['day 2 accidental or soft or shaky']],
  ['i need b-roll for the intro', [], ['b-roll', 'the intro']], ['surprise me', [], ['surprise me']], ['do the boring part for me', [HELP]], ['which ones would embarrass me', ['the bad ones']], ['give me a head start on day two', ['day 2 accidental or soft or shaky']],
  ['lose the wobbly and blurry footage from the first day', ['day 1 soft or shaky', 'cut those']], ['anything with the sunset', [], ['the sunset']], ['chuck whatever is too shaky to fix', ['shaky', 'cut those']]];
const RUN = [
  ['switch on the proper colours, give everything a bit of warmth, then put the crispest stuff at the top. sketch me an in and out on each one and hold on while i check. after that file them: my picks in one place and everything else per day', [['rec709 on'], ['all clips warmer'], ['sharpest first'], ['propose windows'], ['wait for me'], ['folders by selected then days']]],
  ["first get rid of the wobbly junk, then line up what's left by how long it runs, then let me have a look, then folders by day", [['shaky', 'cut those'], ['longest first'], ['wait for me'], ['folders by day']]],
  ['normal colour please, then show me my strongest material, pencil in the good bits and wait, finally tidy it all into folders', [['rec709 on'], ['usable sharpest first'], ['propose windows'], ['wait for me'], ['folders by selected then days']]],
  ['make it look like the log is gone and cool everything down a touch then the dog clips first', [['rec709 on'], ['all clips cooler'], []], [[], [], ['the dog']]]];
export function legacy() { const sh = fixed(), W = reader(sh), rows = [], sentences = [];
  const row = (user, steps, cant, group, id) => { const R = W.read(user), G = run(sh, steps); if (G.unread || G.nav) throw new Error('legacy gold does not read: ' + user);
    const r = {id, user, gold:{steps, cant:cant || []}, shown:null, absent:false, find:!R || R.kind === 'find', intent:'legacy', nparts:1, level:null, src:'legacy', shoot:'fixed', sys:W.brief, group}; rows.push(r); return r; };
  BE.forEach((b, i) => row(b[0], b[1], b[2], 'brief-eval', 'L' + i));
  row(OWN, OWNG.flat(), [], 'owner', 'Lown');
  const sent = (q, G, Cn, id, group) => { const C = A.steps(q); if (C.length !== G.length) throw new Error('legacy sentence splits into ' + C.length + ', gold has ' + G.length + ': ' + q);
    sentences.push({id, q, shoot:'fixed', level:null, group, groups:C.map((c, k) => { const r = row(c, G[k], Cn && Cn[k], group, id + '.' + k); return {clause:c, gold:r.gold, find:r.find, row:r.id}; })}); };
  sent(OWN, OWNG, null, 'sOwn', 'owner'); RUN.forEach((x, i) => sent(x[0], x[1], x[2], 'sRun' + i, 'run'));
  return {rows, sentences}; }
