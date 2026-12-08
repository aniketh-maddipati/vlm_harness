// node lumina-ask-skim.test.mjs
// The ask line over clips (LuminaAsk.surface('skim')): the same phrase → statement → plan as Pick's, with Skim's words and marks.
import {createRequire} from 'node:module';
const P0=createRequire(import.meta.url)('./lumina-ask.js'), A=P0.surface('skim');
let bad=0; const eq=(n,a,b)=>{ const ok=JSON.stringify(a)===JSON.stringify(b); console.log(ok?'ok  ':'FAIL',n); if(!ok){ bad++; console.log(' got ',JSON.stringify(a),'\n want',JSON.stringify(b)); } };

// A made-up shoot: 2 days × 6 clips, local times. id 0–5 day 1, 6–11 day 2; chapters of three.
const HOURS=[7,9,12,16,19,22];
const mk=()=>{ const L=[]; for(let d=0;d<2;d++) for(let i=0;i<6;i++){ const id=d*6+i;
  L.push({id,date:new Date(2026,2,14+d,HOURS[i],5).getTime(),mark:id===0?'keep':id===7?'cut':id===8?'maybe':null,dur:[3,8,20,45,90,200][i],fps:id===4?119.88:id===10?59.94:23.976,
    w:id===5?2160:id===3?1920:3840,h:id===5?3840:id===3?1080:2160,tall:id===5,gamma:d===0?'S-Log3':id===11?null:'none',measured:id===11?null:true,
    sharp:id===11?null:[0.2,0.5,0.8,0.3,0.6,0.9][i],ev:id===11?null:[-1.5,0,0.4,1.2,0,-0.2][i],crush:id===11?null:i===0?12:1,shake:id===11?null:i===1?0.6:0.1,pan:id===11?null:i===2?150:10,motion:i===1?'shake':null,bump:id===9,chapter:Math.floor(id/3),
    // the page's bins (GROUPING.md 2 and 4): clip 0 is dark and crushed, clip 6 dark; clips 1+2 and 7+8 are takes of one view, 2 and 7 the best
    accidental:id===11?null:id===0?'dark':id===6?'dark':false,take:id===1||id===2?{k:id,n:2,best:id===2}:id===7||id===8?{k:id-6,n:2,best:id===7}:false}); }
  return L; };
const C0=mk(), X=A.context(C0,{rate:23.976,sharpAt:0.35});
const st=t=>A.parse(t,X).st, ids=t=>A.resolve(st(t),C0,X).ids, pl=(t,x)=>A.plan(st(t),C0,x?Object.assign({},X,x):X), ch=(t,x)=>A.chain(t,C0,x?Object.assign({},X,x):X).plan;

// Pick's line is not changed by the surface
eq('pick: keep is still pick’s verb',P0.parse('day 2 keep',P0.context([])).st.verb,{k:'keep'});
eq('pick: no skim words',P0.parse('handheld',P0.context([])).st.unknown,['handheld']); /* shaky is Pick's too since ask-reason (shake risk: shutter × focal length) */
eq('an unknown surface is null',P0.surface('nope'),null);

// who
eq('soft',ids('soft'),[0,3,6,9]);
eq('soft clips from day 2',ids('soft clips from day 2'),[6,9]);
eq('shaky',ids('shaky'),[1,7]);
eq('pans or shaky',ids('pans or shaky'),[1,2,7,8]);
eq('steady never takes an unmeasured clip',ids('steady'),[0,3,4,5,6,9,10]);
eq('dark, bright',[ids('dark'),ids('bright')],[[0,6],[3,9]]);
eq('crushed',ids('crushed'),[0,6]);
eq('bump',ids('bumped'),[9]);
eq('kept, maybes, cuts',[ids('kept'),ids('maybes'),ids('cuts')],[[0],[8],[7]]);
eq('undecided',ids('undecided').length,9);
eq('not decided is undecided',ids('not decided'),ids('undecided'));
eq('vertical',ids('vertical'),[5]);
eq('4k, hd',[ids('4k').length,ids('hd')],[11,[3]]);
eq('s-log3, log, no profile, rec709',[ids('s-log3'),ids('log'),ids('no profile'),ids('rec709').length],[[0,1,2,3,4,5],[0,1,2,3,4,5],[11],5]);
eq('slow motion: twice the shoot’s rate or more',ids('slow motion'),[4,10]);
eq('other rate',ids('other rate'),[4,10]);
eq('120fps finds 119.88',ids('120fps'),[4]);
eq('24 fps (two words) finds 23.976',ids('24 fps').length,10);
eq('60p',ids('60p'),[10]);
eq('1080p is a size, not a rate',st('1080p').scope,[{k:'res',v:1080,not:false}]);
eq('longer than 1 min',ids('longer than 1 min'),[4,5,10,11]);
eq('over 30s',ids('over 30s'),[3,4,5,9,10,11]);
eq('under 5 seconds',ids('under 5 seconds'),[0,6]);
eq('shorter than 0:10',ids('shorter than 0:10'),[0,1,6,7]);
eq('short, long takes',[ids('short'),ids('long takes')],[[0,6],[4,5,10,11]]);
eq('a length reads back',A.chipText(st('over 90s').scope[0]),'over 1:30');
eq('morning of day 1',ids('morning day 1'),[0,1]);
eq('after 6pm',ids('after 6pm'),[4,5,10,11]);
eq('first 2',ids('first 2'),[0,1]);
eq('this chapter needs the cursor',[ids('this chapter'),A.resolve(st('this chapter'),C0,Object.assign({},X,{cursor:{chapter:1}})).ids],[[],[3,4,5]]);
eq('selected',A.resolve(st('selected'),C0,Object.assign({},X,{selection:new Set([2,3])})).ids,[2,3]);

// what
eq('scope alone narrows the grid',pl('soft day 2'),{ok:true,why:'',ops:[{op:'narrow',ids:[6,9]}],undo:[{op:'narrow',restore:true}],n:2,report:'soft, day 2 · 2 clips · 0:48'});
eq('cut the soft ones',pl('cut the soft ones'),{ok:true,why:'',ops:[{op:'markAs',ids:[0,3,6,9],v:'cut'}],undo:[{op:'markAs',ids:[0],v:'keep'},{op:'markAs',ids:[3,6,9],v:null}],n:4,report:'soft · cut · 4 clips · 1:36'});
eq('mark shaky as maybe',pl('mark shaky as maybe').ops,[{op:'markAs',ids:[1,7],v:'maybe'}]);
eq('a clip that has the mark is left alone',pl('cut shaky').ops,[{op:'markAs',ids:[1],v:'cut'}]);
eq('nothing to change says so',[pl('keep kept').why,pl('keep kept').done],['already kept',true]);
eq('unmark the cuts',pl('unmark the cuts'),{ok:true,why:'',ops:[{op:'markAs',ids:[7],v:null}],undo:[{op:'markAs',ids:[7],v:'cut'}],n:1,report:'cuts · unmark · 1 clip · 0:08'});
eq('unmark everything',pl('unmark everything').ops,[{op:'markAs',ids:[0,7,8],v:null}]);
eq('a mark with no one named asks who',pl('cut').why,'which clips? say who first: soft, shaky, day 2, selected');
eq('…unless clips are selected (the page passes them as the view)',pl('cut',{view:new Set([2,3])}).ops,[{op:'markAs',ids:[2,3],v:'cut'}]);
eq('keep the sharpest 2 of day 1',pl('keep the sharpest 2 of day 1'),{ok:true,why:'',ops:[{op:'markAs',ids:[5,2],v:'keep'}],undo:[{op:'markAs',ids:[5,2],v:null}],n:2,report:'day 1 · keep the sharpest 2 · 2 clips · 3:40'});
eq('best with no count',pl('best day 1').why,'best how many? clips stay in the order they were shot');
eq('an unknown word stops a mark',pl('cut the wobbly ones').why,'"wobbly" is not a word it knows');
eq('…but not a selection',pl('show wobbly soft').ok,true);
eq('no match',pl('vertical shaky').why,'no clips match');
eq('a day the shoot lacks',pl('day 5').why,'the shoot has 2 days');
{ const U=C0.map(c=>Object.assign({},c,{sharp:null,ev:null,measured:null})); eq('nothing measured yet says so',A.plan(st('soft'),U,X).why,'sharpness has not been measured for these clips yet'); }

// steps in a row: one plan, the net mark per clip, one undo
eq('who, then what: said in two breaths, read as one statement',ch('day 2 soft, then cut'),{ok:true,why:'',ops:[{op:'markAs',ids:[6,9],v:'cut'}],undo:[{op:'markAs',ids:[6,9],v:null}],n:2,report:'day 2, soft · cut · 2 clips · 0:48'});
eq('two marks in one phrase',ch('cut the soft ones, keep the rest').ops.filter(o=>o.op==='markAs'),[{op:'markAs',ids:[0,3,6,9],v:'cut'},{op:'markAs',ids:[1,2,4,5,7,8,10,11],v:'keep'}]);
eq('…and its undo gives each clip the mark it had',ch('cut the soft ones, keep the rest').undo.filter(o=>o.op==='markAs'),[{op:'markAs',ids:[0],v:'keep'},{op:'markAs',ids:[1,2,3,4,5,6,9,10,11],v:null},{op:'markAs',ids:[7],v:'cut'},{op:'markAs',ids:[8],v:'maybe'}]);
eq('a step that changes nothing is done, not an error',ch('kept, then keep, then cut the rest').ok,true);
eq('narrowing step by step',ch('day 1, then 4k, then shaky, then maybe').ops.filter(o=>o.op==='markAs'),[{op:'markAs',ids:[1],v:'maybe'}]);
eq('a comma before a skim verb starts a step',A.clauses('soft, cut').length,2);
eq('the rest with nothing before it',ch('cut the rest').why,'the rest of what? say it after a step: soft, then cut the rest');

// said back, typed ahead
eq('phrase',[A.phrase(st('cut the soft ones from day 2')),A.phrase(st('over 30s shaky maybe')),A.phrase(st('unmark cuts'))],['soft day 2 cut','over 30s shaky maybe','cuts unmark']);
eq('phrase round trip',st(A.phrase(st('mark 120fps clips longer than 10 s as keep'))),st('mark 120fps clips longer than 10 s as keep'));
eq('complete: an empty line starts with who',A.complete('',X).list.every(w=>!['cut','keep','maybe','show'].includes(w)),true);
eq('complete: shak → shaky',A.complete('shak',X).ghost,'y');
eq('complete: after who, what comes first',A.complete('soft ',X).list.slice(0,3).some(w=>w==='cut'||w==='keep'||w==='maybe'||w==='show'),true);
eq('glimpse names its measures',A.glimpse(st('soft slow motion'),C0,X),'soft = sharpness under 0.35, the lowest of the frames read · slow motion = 1.9 × the shoot’s 23.976 fps or more · the grid shows these, nothing is marked: keep, maybe or cut then marks what is shown · 1 not measured yet');
eq('suggest: a near word',A.suggest('shakey',X),{q:'shaky',word:'shakey',to:'shaky'});
eq('paint: every word of a read phrase has a kind',A.paint('cut the soft ones',X).filter(p=>p.k!=='space').map(p=>p.k),['verb','fill','scope','fill']);
// show narrows the grid, select selects; everything is the whole grid again
eq('select … is a selection',pl('select soft day 2').ops,[{op:'select',ids:[6,9]}]);
eq('glimpse: a selection says so',/a selection, nothing is marked: K M C mark it/.test(A.glimpse(st('select soft'),C0,X)),true);
eq('everything names every clip',pl('everything').ops[0].ids.length,C0.length);
eq('who, then a mark: one step, no view left behind',ch('soft day 2, then cut').ops,[{op:'markAs',ids:[6,9],v:'cut'}]);
eq('a mark with no one named is for the grid as narrowed',pl('keep',{view:new Set([6,9])}).ops,[{op:'markAs',ids:[6,9],v:'keep'}]);
// looks: the page's own values, a step when no number is said
eq('brighter',pl('day 2 soft brighter'),{ok:true,why:'',ops:[{op:'lookBy',ids:[6,9],key:'ev',by:0.3}],undo:[{op:'lookBy',ids:[6,9],key:'ev',by:-0.3}],n:2,report:'day 2, soft · exposure +0.3 stops · 2 clips'});
eq('darker by a number',pl('soft day 2 darker 0.5').ops,[{op:'lookBy',ids:[6,9],key:'ev',by:-0.5}]);
eq('warmer, cooler, punchier, flatter, muted',['warmer','cooler','punchier','flatter','muted'].map(w=>{ const o=pl('soft day 2 '+w).ops[0]; return o.key+' '+o.by; }),['temp 10','temp -10','con 12','con -12','sat -10']);
eq('a look with no one named asks who',pl('warmer').why,'which clips? say who first: soft, shaky, day 2, selected');
eq('who, then a look',ch('soft day 2, then brighter').ops,[{op:'lookBy',ids:[6,9],key:'ev',by:0.3}]);
eq('a look after a mark rides through the chain',ch('soft day 2 cut, then darker').ops,[{op:'markAs',ids:[6,9],v:'cut'},{op:'lookBy',ids:[6,9],key:'ev',by:-0.3}]);
eq('a look and a mark in one phrase',ch('soft day 2 warmer, then keep').ops.map(o=>o.op).sort(),['lookBy','markAs']);
eq('a look beside a word it can’t read does nothing',pl('wobbly brighter').ok,false);
eq('glimpse: a look names its value',/^brighter = exposure \+0\.3 stops on each clip’s look/.test(A.glimpse(st('selected brighter'),C0,X)),true);
eq('phrase: a look',A.phrase(st('make the soft ones brighter')),'soft brighter');
// what may follow
{ const nx=t=>{ const c=A.chain(t,C0,X); return A.next(c.st,C0,X,{},c.plan); };
  eq('next: after a view, a mark for what it shows',nx('soft'),['keep','maybe','cut']);
  eq('next: after a selection',nx('select soft'),['keep selected','maybe selected','cut selected']);
  eq('next: after a cut',nx('soft day 2 cut'),['undecided','keep undecided','cuts']);
  eq('next: after a keep',nx('soft day 2 keep'),['undecided','cut undecided','kept']);
  eq('next: after a look, nothing',nx('soft day 2 brighter'),[]);
  for(const w of ['keep','maybe','cut','keep selected','cut selected','undecided','keep undecided','cut undecided','kept','cuts','maybes']) eq('next: "'+w+'" is read',A.parse(w+' ',X).st.unknown,[]); }
eq('suggest: a near word in a phrase',A.suggest('cut the sofy ones',X),{q:'cut the soft ones',word:'sofy',to:'soft'});
// the video words (P7.4): the page's bins as scopes, each a step or a one-line decline
eq('accidental',ids('accidental'),[0,6]);
eq('junk, pocket shots are the same word',[ids('junk'),ids('pocket shots')],[[0,6],[0,6]]);
eq('takes, best take, other takes',[ids('takes'),ids('best take'),ids('other takes')],[[1,2,7,8],[2,7],[1,8]]);
eq('cut the accidental ones: one step, the kept one goes back to keep',pl('cut the accidental ones'),{ok:true,why:'',ops:[{op:'markAs',ids:[0,6],v:'cut'}],undo:[{op:'markAs',ids:[0],v:'keep'},{op:'markAs',ids:[6],v:null}],n:2,report:'accidental · cut · 2 clips · 0:06'});
eq('keep the best take of each: 7 is cut, so it is the one kept',pl('keep the best take of each'),{ok:true,why:'',ops:[{op:'markAs',ids:[2,7],v:'keep'}],undo:[{op:'markAs',ids:[2],v:null},{op:'markAs',ids:[7],v:'cut'}],n:2,report:'best take · keep · 2 clips · 0:28'});
eq('cut the other takes',pl('cut the other takes').ops,[{op:'markAs',ids:[1,8],v:'cut'}]);
eq('best takes of day 2',ids('best takes day 2'),[7]);
eq('cut everything under 2 seconds: nothing that short',pl('cut everything under 2 seconds').why,'no clips match');
eq('slow-mo only',pl('slow-mo only').ops,[{op:'narrow',ids:[4,10]}]);
eq('dark clips from the afternoon: the 16:05 clips are bright, so none',[st('dark clips from the afternoon').scope,pl('dark clips from the afternoon').why],[[{k:'is',v:'dark',not:false},{k:'part',v:'afternoon',not:false}],'no clips match']);
eq('dark clips from the morning',ids('dark clips from the morning'),[0,6]);
eq('shaky ones',pl('shaky ones').ops,[{op:'narrow',ids:[1,7]}]);
eq('shaky ones with motion not measured declines in one line',pl('shaky ones',{noMotion:true}).why,'motion is not measured yet: shaky, pans and steady name no clips');
{ const L=C0.map(it=>Object.assign({},it,{take:false})), XL=A.context(L,{rate:23.976});
  eq('no takes: the page’s own words',A.plan(A.parse('keep the best take of each',XL).st,L,XL).why,'no takes: no two clips in a row show the same view'); }
{ const L=C0.map(it=>Object.assign({},it,{accidental:it.measured?false:null})), XL=A.context(L,{rate:23.976});
  eq('nothing accidental says so',A.plan(A.parse('cut the accidental ones',XL).st,L,XL).why,'no clip looks accidental: none under 2 s, dark or blurred throughout'); }
{ const L=C0.map(it=>Object.assign({},it,{accidental:null})), XL=A.context(L,{rate:23.976});
  eq('accidental before any clip is measured',A.plan(A.parse('cut the accidental ones',XL).st,L,XL).why,'brightness and sharpness has not been measured for these clips yet'); }
eq('glimpse: accidental and best take name their rules',[/^accidental = under 2 s/.test(A.glimpse(st('accidental'),C0,X)),/^best take = the sharpest of clips in a row/.test(A.glimpse(st('keep the best take of each'),C0,X))],[true,true]);
eq('long takes is still a length',st('long takes').scope,[{k:'dur',v:[60,1e9],not:false}]);
eq('paint: the bins are scope words',A.paint('cut the accidental ones',X).filter(p=>p.k!=='space').map(p=>p.k),['verb','fill','scope','fill']);
eq('next after keeping the best takes',(()=>{ const c=A.chain('keep the best take of each',C0,X); return A.next(c.st,C0,X,{},c.plan); })(),['undecided','cut undecided','kept']);
console.log(bad?'\n'+bad+' failed':'\nall ok'); process.exit(bad?1:0);
