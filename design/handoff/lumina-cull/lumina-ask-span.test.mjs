// node lumina-ask-span.test.mjs
// Spans: a part of a clip, in seconds (LuminaAsk.span). The maths under "the steady part", "5 s after the bump", "the first 10 s".
import {createRequire} from 'node:module';
const S=createRequire(import.meta.url)('./lumina-ask.js').span;
let bad=0; const eq=(n,a,b)=>{ const ok=JSON.stringify(a)===JSON.stringify(b); console.log(ok?'ok  ':'FAIL',n); if(!ok){ bad++; console.log(' got ',JSON.stringify(a),'\n want',JSON.stringify(b)); } };

// a 16 s clip measured at 8 moments, as Skim does today: 1, 3, … 15 s. Sharpness dips in the middle and at the end.
const M=[0.8,0.7,0.6,0.2,0.3,0.7,0.9,0.1].map((sharp,i)=>({t:1+2*i,sharp})), sharp=s=>s.sharp>=0.35, DUR=16;

eq('norm: sorted, joined, clamped, empties dropped',S.norm([[5,7],[-2,1],[6,9],[9,9],[20,30],[1,2]],16),[[0,2],[5,9]]);
eq('cells: each sample speaks to halfway to its neighbours and to the ends',S.cells(M,DUR),[[0,2],[2,4],[4,6],[6,8],[8,10],[10,12],[12,14],[14,16]]);
eq('runs: the sharp parts',S.runs(M,sharp,DUR),[[0,6],[10,14]]);
eq('runs: the soft parts are the rest',S.runs(M,s=>!sharp(s),DUR),S.not(S.runs(M,sharp,DUR),DUR));
eq('runs: a part too short to use is dropped',S.runs(M,sharp,DUR,{min:5}),[[0,6]]);
eq('runs: a short dip does not split a part',S.runs(M,s=>s.sharp>=0.25,DUR,{gap:3}),[[0,14]]);
eq('runs: …a long one does',S.runs(M,sharp,DUR,{gap:3}),[[0,6],[10,14]]);
eq('runs: pad comes off the measured edges, not the clip’s own ends',S.runs(M,sharp,DUR,{pad:0.5}),[[0,5.5],[10.5,13.5]]);
eq('runs: a sample not measured never passes',S.runs(M.map((s,i)=>i===1?{t:s.t,sharp:null}:s),s=>s.sharp==null?null:sharp(s),DUR),[[0,2],[4,6],[10,14]]);
eq('runs: nothing measured, or no length',[S.runs([],sharp,DUR),S.runs(M,sharp,0),S.runs(M,sharp,null)],[[],[],[]]);
eq('runs: one sample speaks for the whole clip',S.runs([{t:3,sharp:0.9}],sharp,8),[[0,8]]);
eq('and: sharp within the first 5 s',S.and(S.runs(M,sharp,DUR),S.head(DUR,5)),[[0,5]]);
eq('and: nothing in common',S.and([[0,2]],[[2,4]]),[]);
eq('and: many against many',S.and([[0,4],[6,10],[12,16]],[[3,7],[9,13]]),[[3,4],[6,7],[9,10],[12,13]]);
eq('or',S.or([[0,2],[8,9]],[[1,4]]),[[0,4],[8,9]]);
eq('not: of nothing is everything, of everything is nothing',[S.not([],DUR),S.not([[0,DUR]],DUR)],[[[0,16]],[]]);
eq('not twice is the same',S.not(S.not([[2,5],[7,9]],DUR),DUR),[[2,5],[7,9]]);
eq('head, tail, mid: never past the clip',[S.head(4,10),S.tail(4,10),S.mid(4,10),S.tail(16,5),S.mid(16,4)],[[[0,4]],[[0,4]],[[0,4]],[[11,16]],[[6,10]]]);
eq('around: 5 s after a moment, 2 s before it, clamped',[S.around(7,0,5,DUR),S.around(1,2,0,DUR),S.around(14,1,5,DUR)],[[[7,12]],[[0,1]],[[13,16]]]);
eq('the sharp part after the bump at 7 s',S.and(S.runs(M,sharp,DUR),S.around(7,0,8,DUR)),[[10,14]]);
eq('len, longest',[S.len([[0,6],[10,14]]),S.longest([[0,6],[10,14]]),S.longest([])],[10,[0,6],null]);
eq('frames: in rounds down, out rounds up, inside the clip',S.frames([[0,5.5],[10.52,13.49]],24,320),[{in:0,out:132},{in:252,out:320}]);
eq('frames: 23.976, exact on a frame edge',S.frames([[1,2]],24000/1001),[{in:23,out:48}]);
eq('frames: a span inside one frame is that frame',S.frames([[0.51,0.52]],24),[{in:12,out:13}]);
console.log(bad?'\n'+bad+' failed':'\nall ok'); process.exit(bad?1:0);
