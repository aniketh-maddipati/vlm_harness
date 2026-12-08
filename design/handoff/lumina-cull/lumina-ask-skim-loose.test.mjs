// node lumina-ask-skim-loose.test.mjs
// The loose reading of Skim's ask line (LuminaAsk.surface('skim').loose): anything typed comes back as one thing to do,
// never as a refusal. kind: 'marks' (a plan of markAs / select / lookBy / range ops), 'view' (bands for the grid, how:
// split / mark / rank / group, or none for the page's rule), 'find' (words with no measure, for the moment search),
// 'back' / 'home' / 'flip' (the views), 'none' (nothing to do, with a few words on why). The rules it holds:
// a mark is made only with a mark word and on clips it could read; a mark said about clips ("the ones i kept") never
// marks; "not" is never dropped; a question is answered and marks nothing; "those" and "the rest" are about the view up.
import {createRequire} from 'node:module';
const A=createRequire(import.meta.url)('./lumina-ask.js').surface('skim');
let bad=0; const eq=(n,a,b)=>{ const ok=JSON.stringify(a)===JSON.stringify(b); console.log(ok?'ok  ':'FAIL',n); if(!ok){ bad++; console.log(' got ',JSON.stringify(a),'\n want',JSON.stringify(b)); } };

// The made-up shoot of lumina-ask-skim.test.mjs, with sizes: 2 days × 6 clips. id 0–5 day 1, 6–11 day 2; chapters of three.
const HOURS=[7,9,12,16,19,22];
const mk=()=>{ const L=[]; for(let d=0;d<2;d++) for(let i=0;i<6;i++){ const id=d*6+i;
  L.push({id,date:new Date(2026,2,14+d,HOURS[i],5).getTime(),mark:id===0?'keep':id===7?'cut':id===8?'maybe':null,dur:[3,8,20,45,90,200][i],fps:id===4?119.88:id===10?59.94:23.976,
    w:id===5?2160:id===3?1920:3840,h:id===5?3840:id===3?1080:2160,tall:id===5,gamma:d===0?'S-Log3':id===11?null:'none',measured:id===11?null:true,bytes:(id+1)*1e6,
    sharp:id===11?null:[0.2,0.5,0.8,0.3,0.6,0.9][i],ev:id===11?null:[-1.5,0,0.4,1.2,0,-0.2][i],crush:id===11?null:i===0?12:1,shake:id===11?null:i===1?0.6:0.1,pan:id===11?null:i===2?150:10,motion:i===1?'shake':null,bump:id===9,chapter:Math.floor(id/3),
    accidental:id===11?null:id===0?'dark':id===6?'dark':false,take:id===1||id===2?{k:id,n:2,best:id===2}:id===7||id===8?{k:id-6,n:2,best:id===7}:false}); }
  return L; };
const C0=mk(), X=A.context(C0,{rate:23.976,sharpAt:0.35});
// one line per reading: kind [how] | bands or ops or words | note. A quiet band (clips it could not say) ends in ~.
const sum=r=>{ if(!r) return 'null'; let s=r.kind; if(r.how) s+=' '+r.how; if(r.bands) s+=' | '+r.bands.map(b=>b.name+(b.quiet?'~':'')+' ['+b.ids.join(',')+']').join(' | '); if(r.plan) s+=' | '+r.plan.ops.map(x=>x.op+(x.v!==undefined?':'+x.v:'')+(x.key?':'+x.key:'')+' ['+(x.ids||(x.parts||[]).map(p=>p.id)).join(',')+']').join(' | '); if(r.words) s+=' | '+r.words.join(' '); if(r.note) s+=' | '+r.note; return s; };
// N: the cursor on clip 5, the time grid. V: a view up that found clips 0 and 3.
const N={cur:5}, V={view:new Set([0,3]),cur:5};

eq('the page’s surface reads loosely; Pick’s line has no loose reader',[typeof A.loose,typeof createRequire(import.meta.url)('./lumina-ask.js').loose],['function','undefined']);

const CASES=[
// WHO: loose ways to name clips
 ["soft",N,"view | soft [0,3,6,9] | 4 clips · 1:36"],
 ["the soft ones",N,"view | soft [0,3,6,9] | 4 clips · 1:36"],
 ["anything out of focus",N,"view | soft [0,3,6,9] | 4 clips · 1:36"],
 ["which ones are too dark?",N,"view | dark [0,6] | 2 clips · 0:06"],
 ["what's left",N,"view | undecided [1,2,3,4,5,6,9,10,11] | 9 clips · 11:41"],
 ["show me what i haven't decided on yet",N,"view | undecided [1,2,3,4,5,6,9,10,11] | 9 clips · 11:41"],
 ["still undecided",N,"view | undecided [1,2,3,4,5,6,9,10,11] | 9 clips · 11:41"],
 ["the long ones",N,"view | over 1 min [4,5,10,11] | 4 clips · 9:40"],
 ["clips longer than a minute",N,"view | over 1 min [4,5,10,11] | 4 clips · 9:40"],
 ["under 5 seconds long",N,"view | under 5 s [0,6] | 2 clips · 0:06"],
 ["at least 30s",N,"view | over 30 s [3,4,5,9,10,11] | 6 clips · 11:10"],
 ["slow-mo",N,"view | slow motion [4,10] | 2 clips · 3:00"],
 ["stuff i shot at night",N,"view | night [5,11] | 2 clips · 6:40"],
 ["the darker clips",N,"view | dark [0,6] | 2 clips · 0:06"],
 ["anything good?",N,"view | sharp, not dark, not bright, not accidental [1,2,4,5,7,8,10] | 7 clips · 7:16"],
 ["first 3",N,"view | first 3 [0,1,2] | 3 clips · 0:31"],
 ["hide the cuts",N,"view | not cuts [0,1,2,3,4,5,6,8,9,10,11] | 11 clips · 12:04"],
 ["clips i didnt keep",N,"view | not kept [1,2,3,4,5,6,7,8,9,10,11] | 11 clips · 12:09"],
 ["shaky, or soft",N,"view | shaky or soft [0,1,3,6,7,9] | 6 clips · 1:52"],
 ["can you show me the shaky stuff from the afternoon please",N,"none | none shaky, afternoon"],
 ["wobbly handheld junk",N,"none | none shaky, accidental"],
 ["4k slog3 footage from day 2",N,"none | none 4K, S-Log3, day 2"],

// HOW: the words say on top or outlined
 ["the slo mo ones on top",N,"view split | slow motion [4,10] | 2 clips · 3:00"],
 ["highlight the kept ones",N,"view mark | kept [0] | 1 clip · 0:03"],
 ["where are the cuts",N,"view mark | cuts [7] | 1 clip · 0:08"],

// COUNT: a question is answered, nothing is marked
 ["how many are vertical?",N,"view | vertical [5] | 1 of 12 · 3:20"],
 ["how long is everything i kept",N,"view | everything, kept [0] | 1 of 12 · 0:03"],
 ["how many clips haven't i decided on",N,"view | not decided [1,2,3,4,5,6,9,10,11] | 9 of 12 · 11:41"],

// MARKS: a mark needs a mark word and clips it can read
 ["cut the soft ones",N,"marks | markAs:cut [0,3,6,9]"],
 ["get rid of the accidental ones",N,"marks | markAs:cut [0,6]"],
 ["delete everything under 5 seconds",N,"marks | markAs:cut [0,6]"],
 ["trash the short ones",N,"marks | markAs:cut [0,6]"],
 ["please trash the short ones",N,"marks | markAs:cut [0,6]"],
 ["can you just bin the soft ones",N,"marks | markAs:cut [0,3,6,9]"],
 ["the trash",N,"view | accidental [0,6] | 2 clips · 0:06"],
 ["keep the best take of each",N,"marks | markAs:keep [2,7]"],
 ["soft, then cut",N,"marks | markAs:cut [0,3,6,9]"],
 ["cut the short ones, keep the rest",N,"marks | markAs:cut [0,6] | markAs:keep [1,2,3,4,5,7,8,9,10,11]"],
 ["select the vertical ones",N,"marks | select [5]"],
 ["make the dark ones brighter",N,"marks | lookBy:ev [0,6]"],
 ["keep",N,"marks | markAs:keep [5]"],
 ["keep the 2 sharpest",N,"marks | markAs:keep [5,2]"],
 ["cut the two shortest",N,"marks | markAs:cut [0,6]"],
 ["keep the sharpest 3",N,"marks | markAs:keep [5,2,8]"],
 ["keep the best 3",N,"marks | markAs:keep [5,2,8]"],

// FIND: words with no measure go to the moment search, and never mark
 ["cut the dog clips",N,"find | dog"],
 ["clips of the river",N,"find | river"],
 ["the dog",N,"find | dog"],
 ["hello",N,"find | hello"],
 ["asdf qwer",N,"find | asdf qwer"],

// ORDER
 ["sort by length",N,"view rank | longest first [5,11,4,10,3,9,2,8,1,7,0,6] | longest first"],
 ["longest first",N,"view rank | longest first [5,11,4,10,3,9,2,8,1,7,0,6] | longest first"],
 ["sharpest first",N,"view rank | sharpest first [5,2,8,4,10,1,7,3,9,0,6] | not measured yet~ [11] | sharpest first"],
 ["rank them by sharpness",N,"view rank | sharpest first [5,2,8,4,10,1,7,3,9,0,6] | not measured yet~ [11] | sharpest first"],
 ["the 3 longest",N,"view split | the 3 longest [5,11,4] | the 3 longest"],
 ["longest one",N,"view mark | the longest [5] | the longest"],
 ["newest first",N,"view rank | newest first [11,10,9,8,7,6,5,4,3,2,1,0] | newest first"],
 ["in time order",N,"home | in time order"],
 ["by size",N,"view rank | biggest first [11,10,9,8,7,6,5,4,3,2,1,0] | biggest first"],
 ["sort by sharpness descending",N,"view rank | sharpest first [5,2,8,4,10,1,7,3,9,0,6] | not measured yet~ [11] | sharpest first"],
 ["darkest to brightest",N,"view rank | darkest first [0,6,5,1,4,7,10,2,8,3,9] | not measured yet~ [11] | darkest first"],
 ["best",N,"view rank | sharpest first [5,2,8,4,10,1,7,3,9,0,6] | sharpest first"],
 ["top 5",N,"view split | the 5 sharpest [5,2,8,4,10] | the 5 sharpest"],
 ["best 3",N,"view split | the 3 sharpest [5,2,8] | the 3 sharpest"],
 ["sort the kept by length",N,"view rank | kept · longest first [0] | longest first"],

// GROUPS
 ["group by day",N,"view group | day 1 · 14 Mar [0,1,2,3,4,5] | day 2 · 15 Mar [6,7,8,9,10,11] | by day · 2 groups"],
 ["by day",N,"view group | day 1 · 14 Mar [0,1,2,3,4,5] | day 2 · 15 Mar [6,7,8,9,10,11] | by day · 2 groups"],
 ["day by day",N,"view group | day 1 · 14 Mar [0,1,2,3,4,5] | day 2 · 15 Mar [6,7,8,9,10,11] | by day · 2 groups"],
 ["split by time of day",N,"view group | morning [0,1,6,7] | midday [2,8] | afternoon [3,9] | evening [4,10] | night [5,11] | by time of day · 5 groups"],
 ["group by mark",N,"view group | kept [0] | maybes [8] | undecided [1,2,3,4,5,6,9,10,11] | cuts [7] | by mark · 4 groups"],
 ["by focus",N,"view group | sharp [1,2,4,5,7,8,10] | soft [0,3,6,9] | not measured yet~ [11] | by focus · 3 groups"],
 ["by exposure",N,"view group | dark [0,6] | in between [1,2,4,5,7,8,10] | bright [3,9] | not measured yet~ [11] | by exposure · 4 groups"],
 ["by orientation",N,"view group | vertical [5] | horizontal [0,1,2,3,4,6,7,8,9,10,11] | by shape · 2 groups"],
 ["group them by frame rate",N,"view group | 24 fps [0,1,2,3,5,6,7,8,9,11] | 60 fps · slow motion [10] | 120 fps · slow motion [4] | by frame rate · 3 groups"],
 ["by profile",N,"view group | S-Log3 [0,1,2,3,4,5] | Rec.709 [6,7,8,9,10] | no profile~ [11] | by profile · 3 groups"],
 ["by length",N,"view group | under 5 s [0,6] | 5 s to 1 min [1,2,3,7,8,9] | over 1 min [4,5,10,11] | by length · 3 groups"],
 ["group by motion",N,"view group | shaky [1,7] | pans [2,8] | steady [0,3,4,5,6,9,10] | not measured yet~ [11] | by motion · 4 groups"],
 ["by takes",N,"view group | same view · 2 takes · from 09:05 [1,7] | same view · 2 takes · from 12:05 [2,8] | on their own~ [0,3,4,5,6,9,10,11] | by takes · 3 groups"],
 ["by scene",N,"view group | scene 1 [0,1,2] | scene 2 [3,4,5] | scene 3 [6,7,8] | scene 4 [9,10,11] | by scene · 4 groups"],
 ["soft ones by day",N,"view group | day 1 · 14 Mar [0,3] | day 2 · 15 Mar [6,9] | by day · 2 groups"],
 ["sharp vs soft",N,"view group | sharp [1,2,4,5,7,8,10] | soft [0,3,6,9] | sharp 7 · soft 4"],
 ["kept vs cut vs maybe",N,"view group | kept [0] | cuts [7] | maybes [8] | kept 1 · cuts 1 · maybes 1"],
 ["vertical and horizontal in two piles",N,"view group | vertical [5] | horizontal [0,1,2,3,4,6,7,8,9,10,11] | vertical 1 · horizontal 11"],
 ["separate the dark from the bright",N,"view group | dark [0,6] | bright [3,9] | dark 2 · bright 2"],
 ["day 1 vs day 2",N,"view group | day 1 [0,1,2,3,4,5] | day 2 [6,7,8,9,10,11] | day 1 6 · day 2 6"],

// VIEWS: back, home, the other way
 ["back",N,"back"],
 ["show everything",N,"home"],
 ["flip it",N,"flip"],

// THOSE: with no view up and nothing selected, "those" marks nothing (never just the clip under the cursor);
// with a view up (clips 0 and 3 found), "those" and "the rest" are about it
 ["cut those",N,"none | nothing is selected or found yet · nothing changed"],
 ["keep them",N,"none | nothing is selected or found yet · nothing changed"],
 ["keep this one",N,"marks | markAs:keep [5]"],
 ["cut those",V,"marks | markAs:cut [0,3]"],
 ["keep the rest",V,"marks | markAs:keep [1,2,4,5,6,7,8,9,10,11]"],
 ["the rest",V,"view | the rest [1,2,4,5,6,7,8,9,10,11] | 10 clips · 11:24"],
 ["those by day",V,"none | 2 clips · day 1 · 14 Mar"],

// NEVER REFUSED: what it cannot do it says, in a few words
 ["selected warmer",N,"none | none selected"],
 ["keep the sharp parts",N,"none | the picture along the clip has not been measured for these clips yet"],
 ["the first 10 seconds of the long ones",N,"view | first 10 s, over 1 min [4,5,10,11] | 4 clips · 9:40"],
];
for(const [q,env,want] of CASES) eq(q+(env===V?'  (a view up)':''),sum(A.loose(q,C0,X,env)),want);

// The steady forecast (2026-12-07): the page's records carry fix ('none' not shaky · 'steady' Steady brings it under the line ·
// 'calmer' · 'no') and shakeTo (the shake Steady would leave). Clip 1 is fixable (0.6 → 0.05), clip 7 is not.
{ const C1=mk().map(it=>Object.assign(it,{fix:it.shake==null?null:it.motion==='shake'?(it.id===1?'steady':'no'):'none',shakeTo:it.shake==null?null:it.id===1?0.05:it.shake})), X1=A.context(C1,{rate:23.976,sharpAt:0.35});
  for(const [q,want] of [
    ["shaky but fixable","view | shaky, fixable [1] | 1 clip · 0:08"],
    ["the ones steady can fix","view | fixable [1] | 1 clip · 0:08"],
    ["can't be steadied","view | stays shaky [7] | 1 clip · 0:08"],
    ["too shaky to fix","view | stays shaky [7] | 1 clip · 0:08"],
    ["keep the fixable ones","marks | markAs:keep [1]"],
    ["group by motion","view group | shaky [7] | shaky · fixable [1] | pans [2,8] | steady [0,3,4,5,6,9,10] | not measured yet~ [11] | by motion · 5 groups"],
    ["steadiest after the fix","view rank | steadiest after Steady first [1,0,2,3,4,5,6,8,9,10,7] | not measured yet~ [11] | steadiest after Steady first"],
    ["steadiest first","view rank | steadiest first [0,2,3,4,5,6,8,9,10,1,7] | not measured yet~ [11] | steadiest first"],
  ]) eq(q+'  (forecast)',sum(A.loose(q,C1,X1,N)),want);
  eq('fixable, before any clip is forecast',sum(A.loose('fixable',C0,X,N)),'none | what Steady can do has not been measured for these clips yet'); }
// WORDS THE LIVE PASS FOUND (2026-12-07, 34 real clips of 4 to 37 s)
// "long" and "short" fit the shoot: where no clip reaches the fixed line (5 s, 1 min) it is the longest or shortest third,
// said by its own cut; "by length" uses the same lines, so its groups and the words agree. A shoot the fixed lines fit keeps them.
{ const D=[2,3,8,14,12,6,3,20,6,9,4,15,2,7,11,5,18,4,9,3,13,6,2,16], S=D.map((dur,id)=>({id,date:new Date(2026,2,14,7,id).getTime(),mark:id===3||id===7?'keep':null,dur,fps:23.976,w:3840,h:2160,bytes:dur*1e6,measured:true,sharp:0.5,ev:0,shake:0.1})), XS=A.context(S,{rate:23.976,sharpAt:0.35});
  const rd=(q,env)=>sum(A.loose(q,S,XS,env||{cur:0}));
  eq('lenFit: no clip over a minute, the longest third is long',A.lenFit(S),{short:5,long:11});
  eq('lenFit: a shoot the fixed lines fit keeps them',A.lenFit(C0),{short:5,long:60});
  eq('lenFit: no clip under 5 s, the shortest third is short',A.lenFit(S.map(it=>({...it,dur:it.dur+30}))),{short:35,long:41});
  eq('lenFit: clips all about one length, the fixed lines',A.lenFit(S.map(it=>({...it,dur:10+it.id%3}))),{short:5,long:60});
  eq('lenFit: clips tied at the longest are not over their own length',A.lenFit([2,2,8,8,12,12].map((dur,id)=>({id,dur}))),{short:5,long:8});
  eq('lenFit: every clip a few seconds, its own thirds',A.lenFit([1,2,3,4,5,6].map((dur,id)=>({id,dur}))),{short:3,long:5});
  eq('lenFit: two lengths only, the longer is long and none is short',A.lenFit([10,10,10,10,10,20].map((dur,id)=>({id,dur}))),{short:5,long:10});
  for(const [q,want] of [
   ["where are the long ones","view mark | over 11 s [3,4,7,11,16,20,23] | 7 clips · 1:48"],
   ["the long ones","view | over 11 s [3,4,7,11,16,20,23] | 7 clips · 1:48"],
   ["by length","view group | under 5 s [0,1,6,10,12,17,19,22] | 5 s to 11 s [2,5,8,9,13,14,15,18,21] | over 11 s [3,4,7,11,16,20,23] | by length · 3 groups"],
   // "first" at the end of a line is on top; "the first", "the first 3" are the shoot's first clips
   ["the long ones first","view split | over 11 s [3,4,7,11,16,20,23] | 7 clips · 1:48"],
   ["show me the really long ones first please","view split | over 11 s [3,4,7,11,16,20,23] | 7 clips · 1:48"],
   ["the first 3","view | first 3 [0,1,2] | 3 clips · 0:13"],
   ["longest first","view rank | longest first [7,16,23,11,3,20,4,14,9,18,2,13,5,8,21,15,10,17,1,6,19,0,12,22] | longest first"],
   // the dock calls a kept clip Selected: with nothing selected the word is that mark, for a look at them, never for a mark
   ["the selected ones","view | kept [3,7] | 2 clips · 0:34"],
   ["what did i pick","view | kept [3,7] | 2 clips · 0:34"],
   ["my choices","view | kept [3,7] | 2 clips · 0:34"],
   ["cut the selected ones","none | none selected"],
   ["selected warmer","none | none selected"],
  ]) eq('live · '+q,rd(q),want);
  eq('live · with clips selected the word is the selection',sum(A.loose('cut the selected ones',S,A.context(S,{rate:23.976,sharpAt:0.35,selection:new Set([1,2])}),{cur:0})).split(' | ').slice(0,2).join(' | '),'marks | markAs:cut [1,2]');
  // WHAT A READING STANDS ON (owner, 2026-12-07: "show reasoning but not use that as an autocorrect or keyword matcher"):
  // `why` is said after the answer, about how a word was read on this shoot; a reading on the usual lines has none.
  const why=(q,items,ctx)=>A.loose(q,items,ctx,{cur:0}).why||'';
  eq('why · "long" off its usual line says so',why('where are the long ones',S,XS),'no clip here reaches 1 min, so long is the longest third');
  eq('why · a shoot the fixed lines fit says nothing',why('the long ones',C0,X),'');
  eq('why · "selected" with nothing selected says which it took',why('the selected ones',S,XS),'nothing is selected in the grid, so selected is the Selected mark');
  eq('why · a plain order says nothing',why('longest first',S,XS),'');
  // THE BRIEF for the Mac's own model (lumina.video.askModel, loopback): this shoot's facts and only phrases the reader reads.
  const B=A.brief(S,XS,q=>A.loose(q,S,XS,{cur:0}));
  eq('brief · this shoot’s facts',[/This shoot: 24 clips/.test(B),/"long takes" is over 11 s/.test(B),/"short" is under 5 s/.test(B),/Marked now: /.test(B)],[true,true,true,true]);
  eq('brief · one day: no day words offered',/\bday 2\b/.test(B),false);
  eq('brief · the answer’s form is steps and cant',/"steps"/.test(B)&&/"cant"/.test(B),true);
  eq('brief · under the bridge’s 20 000 characters',B.length<20000,true);
  { const m=/Words that name clips: ([^\n]*)/.exec(B), W=m?m[1].split('. ')[0].split(' · ').map(w=>w.replace(/\.$/,'').trim()).filter(Boolean):[];
    eq('brief · every phrase it offers is a view with clips in it on this shoot',[W,W.filter(w=>{ const R=A.loose(w,S,XS,{cur:0}); return R.kind!=='view'||!R.bands.some(b=>b.ids.length); })],[['undecided','kept','long takes','short'],[]]); }
  eq('brief · the model is given no step that moves the views',/show everything|flip it|go back/.test(B),false);
  eq('brief · its joins use only words it offers',/soft or dark|undecided kept/.test(B),false);
  // a shoot with flaws (the made-up two days): the rule for a sentence that asks for help names its rough clips, and every example's steps read
  { const B2=A.brief(C0,X,q=>A.loose(q,C0,X,N)), st=[...B2.matchAll(/"steps":\[([^\]]*)\]/g)].flatMap(m=>m[1]?m[1].split('","').map(x=>x.replace(/"/g,'')):[]);
    eq('brief · help with no clips named shows the rough ones he has not decided on',/show the rough clips he has not decided on, "undecided accidental or soft or shaky", and change nothing/.test(B2),true);
    eq('brief · two days: the days are offered',/Words that name clips: day 1 · day 2 · /.test(B2),true);
    eq('brief · every example step is one the reader reads',[st.length>6,st.filter(x=>x!=='...'&&!/those/.test(x)&&A.loose(x,C0,X,N).kind!=='view')],[true,[]]); }
  // a day's number is the day's (2026-12-07: the model's "day 2 longest first" was read as the 2 longest), and a day said in words is that day
  for(const [q,want] of [["day 2 longest first","view rank | day 2 · longest first"],["day 1 sharpest first","view rank | day 1 · sharpest first"],["the 2 longest","view split | the 2 longest"],["day 2 the 2 longest","view split | day 2 · the 2 longest"],
    ["the second day","view | day 2"],["day two","view | day 2"],["the first day soft","view | day 1, soft"],["the first 3","view | first 3"]])
    eq('days · '+q,sum(A.loose(q,C0,X,N)).replace(/ \[[^\]]*\]/g,'').split(' | ').slice(0,2).join(' | '),want); }

// ONE SENTENCE, SEVERAL STEPS (2026-12-07, the owner's compound sentence, typos his): the reader splits it and reads each step; the page runs them
{ const SENT="rec709 and then keep it warm for all clips and order based on subject shaprness. draw the window on each clip dotted line where there arent any peripheral distrubances or obstructions and hten ill go. afterward save to folder system thats sorting the clips basedo n current keeps and then rest are day by day for my trip";
  const log=C0.map(c=>Object.assign({},c,{gamma:'S-Log3'})), XL=A.context(log,{rate:23.976}), st=A.steps(SENT), R=st.map(x=>A.loose(x,log,XL,N));
  eq('steps · his sentence is six steps, in his words',st,['rec709','keep it warm for all clips','order based on subject shaprness','draw the window on each clip dotted line where there arent any peripheral distrubances or obstructions','ill go','save to folder system thats sorting the clips basedo n current keeps and then rest are day by day for my trip']);
  eq('steps · what each is read as',R.map(r=>r.kind+(r.how?' '+r.how:'')),['pv','marks','view rank','propose','wait','folders']);
  eq('steps · rec709 is the view, on',[R[0].on,R[0].said],[true,'Rec.709 on']);
  eq('steps · "keep it warm for all clips" is a look on every clip, not a keep',[R[1].plan.ops.map(o=>o.op),R[1].plan.ops[0].ids.length],[['lookBy'],log.length]);
  eq('steps · the order is the sharpest first; the misspelt word and what sharpness is are said',[R[2].bands[0].name,/“shaprness” read as sharpness/.test(R[2].why||''),/whole frame/.test(R[2].why||'')],['sharpest first',true,true]);
  eq('steps · the windows are proposed, and what it can’t measure is said',[R[3].said,/no measure for what crosses the frame/.test(R[3].why||'')],['windows, dotted',true]);
  eq('steps · the folders: the selected, then the rest by day',[R[5].sel,R[5].days],[true,true]);
  eq('steps · "then the rest" stays in its step',A.steps('long ones first then the rest, then cut those'),['long ones first then the rest','cut those']);
  eq('steps · one step is one step',[A.steps('longest first'),A.steps('soft or shaky'),A.steps('keep the sharp and steady ones')],[['longest first'],['soft or shaky'],['keep the sharp and steady ones']]);
  for(const [q,want] of [['rec709 on','pv true'],['rec709 off','pv false'],['turn off the rec709 view','pv false'],['show it in rec709','pv true'],['propose windows','propose'],['suggest an in and out on every clip','propose'],['wait for me','wait'],["i'll take a look",'wait'],['let me look','wait'],
    ['folders by selected then days','folders true true'],['folders by day','folders false true'],['save the keeps to a folder','folders true false'],['put everything in folders by day','folders false true']]){ const r=A.loose(q,log,XL,N); eq('steps · '+q,[r.kind,r.kind==='pv'?r.on:null,r.kind==='folders'?r.sel:null,r.kind==='folders'?r.days:null].filter(x=>x!=null).join(' '),want); }
  // on a shoot with Rec.709 clips the bare word still names them; a window with a keep or a cut said is not a proposal
  { const mix=C0.map((c,i)=>Object.assign({},c,{gamma:i%2?'none':'S-Log3'})), XM=A.context(mix,{rate:23.976}); eq('steps · the bare word on a mixed shoot names the Rec.709 clips',A.loose('rec709',mix,XM,N).kind==='pv',false); eq('steps · said as a view it is the view',A.loose('rec709 on',mix,XM,N).kind,'pv'); }
  eq('steps · "keep the usable part" is not a proposal',A.loose('keep the usable part',log,XL,N).kind==='propose',false);
  eq('steps · a misspelt measure after "by": one slip, or two letters swapped',[A.loose('by lenght',log,XL,N).kind,A.loose('order by shaprness',log,XL,N).kind,A.loose('by sofa',log,XL,N).kind],['view','view','find']); }

// what every reading holds
{ const all=CASES.map(([q,env])=>[q,A.loose(q,C0,X,env)]);
  eq('every reading has a kind the page knows',all.filter(([,r])=>!r||!['marks','view','find','back','home','flip','none'].includes(r.kind)).map(([q])=>q),[]);
  eq('nothing it says back tells him what to type',all.filter(([,r])=>/\b(say|type|try|name them|did you mean)\b|not a word/i.test((r.note||'')+' '+((r.plan&&r.plan.why)||''))).map(([q])=>q),[]);
  eq('a view never leaves a band empty',all.filter(([,r])=>r.kind==='view'&&r.bands.some(b=>!b.ids.length)).map(([q])=>q),[]);
  eq('a find never comes with a plan',all.filter(([,r])=>r.kind==='find'&&r.plan).map(([q])=>q),[]);
  // a phrase with no mark word marks nothing: who, order, groups, counts
  const MARK=/\b(keep|cut|maybe|trash|bin|delete|get rid|select|brighter|warmer|then)\b/;
  eq('no mark word, no mark',all.filter(([q,r])=>r.kind==='marks'&&!MARK.test(q)).map(([q])=>q),[]); }

// it does not throw on anything
{ const junk=['','   ','?','!!!','////','by','vs','and and and','not','keep keep keep','sort','group','the','10','10 10 10','a'.repeat(400),'cut '.repeat(60),'día 2','夜の動画','🙂 soft 🙂','soft\nthen cut','((soft))','soft; drop table','<b>soft</b>'];
  const thrown=[]; for(const q of junk){ try{ const r=A.loose(q,C0,X,N); if(!r||!r.kind) thrown.push(q+' → no kind'); }catch(e){ thrown.push(q.slice(0,20)+' → '+e.message); } }
  eq('24 odd lines: each is read as something, none throws',thrown,[]);
  let t=null; try{ A.loose('soft',[],A.context([]),{}); A.loose('by day',[],A.context([]),{}); A.loose('cut those',[],A.context([]),{}); }catch(e){ t=e.message; } eq('an empty shoot',t,null); }

console.log(bad?'\n'+bad+' FAILED':'\nall ok'); process.exit(bad?1:0);
