// node lumina-ask-range.test.mjs
// Parts of a clip from a phrase (Skim): "the first 10 s", "the sharp parts", "the longest steady part" → spans per clip → a `range` op.
import {createRequire} from 'node:module';
const A=createRequire(import.meta.url)('./lumina-ask.js').surface('skim');
let bad=0; const eq=(n,a,b)=>{ const ok=JSON.stringify(a)===JSON.stringify(b); console.log(ok?'ok  ':'FAIL',n); if(!ok){ bad++; console.log(' got ',JSON.stringify(a),'\n want',JSON.stringify(b)); } };

// a series every half second: f(t) gives the measures at t
const ser=(dur,f)=>{ const L=[]; for(let t=0.25;t<dur;t+=0.5) L.push(Object.assign({t},f(t))); return L; };
// 0: 20 s, sharp from 4 to 12 s and 15 to 18 s, moving until 6 s. 1: 8 s, soft all through, still. 2: 30 s, never measured along. 3: 3 s, sharp, dark in its last second.
const C=[
  {id:0,date:1,mark:null,dur:20,fps:24,measured:true,sharp:0.6,ev:0,series:ser(20,t=>({sharp:(t>4&&t<12)||(t>15&&t<18)?0.8:0.1,ev:0,move:t<0.5?null:t<6?0.08:0.005}))},
  {id:1,date:2,mark:null,dur:8,fps:24,measured:true,sharp:0.2,ev:0,series:ser(8,t=>({sharp:0.1,ev:0,move:t<0.5?null:0.004}))},
  {id:2,date:3,mark:'keep',dur:30,fps:24,measured:true,sharp:0.7,ev:0,series:null},
  {id:3,date:4,mark:null,dur:3,fps:24,measured:true,sharp:0.9,ev:0,series:ser(3,t=>({sharp:0.9,ev:t>2?-2:0,move:t<0.5?null:0.001}))}];
const X=A.context(C,{rate:24}), st=t=>A.parse(t,X).st, pl=t=>A.plan(st(t),C,X), ch=t=>A.chain(t,C,X).plan, parts=t=>pl(t).parts;

// reading
eq('the first 10s is a part',st('the first 10s').scope,[{k:'span',v:{how:'head',n:10},not:false}].map(c=>Object.assign({},st('the first 10s').scope[0],c)));
eq('first 10 seconds, last 5 s, middle 1 min',['first 10 seconds','last 5 s','middle 1 min'].map(t=>st(t).scope[0].v),[{how:'head',n:10},{how:'tail',n:5},{how:'mid',n:60}]);
eq('the first 10 is still ten clips',[st('the first 10').scope.length,st('the first 10').arr.edge],[0,{end:'first',n:10}]);
eq('the sharp parts',st('the sharp parts').scope[0].v,{how:'where',m:'sharp',one:false});
eq('the longest steady part',st('the longest steady part').scope[0].v,{how:'where',m:'steady',one:true});
eq('where it is steady',st('where it is steady').scope[0].v,{how:'where',m:'steady',one:false});
eq('steady alone is still the whole clip',st('steady').scope[0].k,'motion');
eq('sharp alone is still the whole clip',st('sharp').scope[0].k,'is');
eq('said back',[A.chipText(st('first 90s').scope[0]),A.chipText(st('the longest sharp part').scope[0]),A.chipText(st('blurry bits').scope[0])],['first 1:30','longest sharp part','soft parts']);
eq('nothing left unread',['keep the first 10s','cut the soft parts','show where it is steady','keep the longest sharp part of the kept'].map(t=>st(t).unknown.length),[0,0,0,0]);

// the parts
eq('show the first 10s: every clip, clamped to its length',parts('show the first 10s'),[{id:0,spans:[[0,10]]},{id:1,spans:[[0,8]]},{id:2,spans:[[0,10]]},{id:3,spans:[[0,3]]}]);
eq('last 5s',parts('show the last 5s').map(p=>p.spans[0]),[[15,20],[3,8],[25,30],[0,3]]);
eq('sharp parts: runs of moments that pass; a clip with none is left out',parts('show the sharp parts'),[{id:0,spans:[[4,12],[15,18]]},{id:3,spans:[[0,3]]}]);
eq('longest sharp part: one per clip',parts('show the longest sharp part'),[{id:0,spans:[[4,12]]},{id:3,spans:[[0,3]]}]);
eq('steady parts: the first moment moves as the next does',parts('show the steady parts'),[{id:0,spans:[[6,20]]},{id:1,spans:[[0,8]]},{id:3,spans:[[0,3]]}]);
eq('moving parts',parts('show the moving parts'),[{id:0,spans:[[0,6]]}]);
eq('two part words: where both hold',parts('show the sharp parts where it is steady'),[{id:0,spans:[[6,12],[15,18]]},{id:3,spans:[[0,3]]}]);
eq('first 10s of the sharp parts',parts('show the first 10s sharp parts')[0],{id:0,spans:[[4,10]]});
eq('dark parts: a second at the end',parts('show the dark parts'),[{id:3,spans:[[2,3]]}]);
eq('with a who: the kept clips only',parts('show the first 10s of the kept'),[{id:2,spans:[[0,10]]}]);
eq('a short gap does not split a part',(()=>{ const c={id:9,date:1,dur:6,measured:true,series:ser(6,t=>({sharp:t>2&&t<2.5?0.1:0.8,ev:0,move:0}))}; return A.plan(st('show the sharp parts'),[c],A.context([c])).parts; })(),[{id:9,spans:[[0,6]]}]);
eq('a part under a second is none',(()=>{ const c={id:9,date:1,dur:6,measured:true,series:ser(6,t=>({sharp:t>2&&t<2.5?0.8:0.1,ev:0,move:0}))}; return A.plan(st('show the sharp parts'),[c],A.context([c])).ok; })(),false);

// the plan
{ const p=pl('show the sharp parts'); eq('show: the grid shows the clips, marks nothing',[p.ok,p.ops,p.undo,p.n,p.report],[true,[{op:'narrow',ids:[0,3]}],[{op:'narrow',restore:true}],2,'sharp parts · 3 parts in 2 clips · 0:14']); }
{ const p=pl('keep the sharp parts'); eq('keep: one range op, the page puts back what was there',[p.ok,p.ops,p.undo,p.n,p.report],[true,[{op:'range',v:'keep',parts:[{id:0,spans:[[4,12],[15,18]]},{id:3,spans:[[0,3]]}]}],[{op:'range',restore:true,ids:[0,3]}],3,'sharp parts · keep · 3 parts in 2 clips · 0:14']); }
eq('cut the first 2s of the soft parts… cut the soft parts',pl('cut the soft parts').ops,[{op:'range',v:'cut',parts:[{id:0,spans:[[0,4],[12,15],[18,20]]},{id:1,spans:[[0,8]]}]}]);
eq('unmark the last 5s',pl('unmark the last 5s').ops[0].v,null);
eq('clip marks are not touched',pl('keep the first 10s').ops.map(o=>o.op),['range']);
eq('maybe is for a whole clip',[pl('maybe the sharp parts').ok,pl('maybe the sharp parts').why],[false,'a part is kept or cut: maybe is for a whole clip']);
eq('best is for whole clips',pl('best 2 sharp parts').ok,false);
eq('not a part: say the part',pl('keep not the sharp parts').why,'say the part itself: the soft parts, the last 5 s');
eq('no part anywhere',pl('keep the bright parts').why,'no clips match');
{ const D=C.map(c=>Object.assign({},c,{series:null})), XD=A.context(D,{rate:24}); eq('nothing measured along any clip says so',A.plan(st('keep the sharp parts'),D,XD).why,'the picture along the clip has not been measured for these clips yet');
  eq('an end of a clip needs no measure',A.plan(st('keep the first 2s'),D,XD).ok,true); }
eq('glimpse names the measure',/sharp parts = sharpness at or over 0\.35, measured every half second/.test(A.glimpse(st('keep the sharp parts'),C,X)),true);

// two moments in a clip: the bump (the frame whose brightness jumps) and the jump (the picture changed far more than usual)
{ const S=createRequire(import.meta.url)('./lumina-ask.js').span, L=ser(10,t=>({move:t===4.25?0.2:t===4.75?0.12:t===8.25?0.15:0.01}));
  eq('peaks: the moments that stand out, two close ones are one',S.peaks(L,s=>s.move,{floor:0.03,times:4,gap:1}),[4.25,8.25]);
  eq('peaks: a clip that moves all through has none',S.peaks(ser(10,()=>({move:0.2})).map((s,i)=>Object.assign(s,{move:0.2+(i%2)*0.01})),s=>s.move,{floor:0.03,times:4,gap:1}),[]);
  eq('peaks: under the floor is none',S.peaks(ser(10,t=>({move:t===4.25?0.02:0.001})),s=>s.move,{floor:0.03,times:4,gap:1}),[]);
  eq('peaks: too few moments',S.peaks([{t:0,move:1}],s=>s.move,{}),[]); }
{ const B=[ // 0: knocked at 4.25 s and 8.25 s. 1: nothing. 2: no series, the chips found a jump at 2 s. 3: series and a jump at the same moment.
    {id:0,date:1,mark:null,dur:10,fps:24,measured:true,series:ser(10,t=>({sharp:0.8,ev:0,move:t===4.25?0.2:t===8.25?0.15:0.01}))},
    {id:1,date:2,mark:null,dur:10,fps:24,measured:true,series:ser(10,()=>({sharp:0.8,ev:0,move:0.01}))},
    {id:2,date:3,mark:null,dur:6,fps:24,measured:true,bump:true,bumpAt:2,series:null},
    {id:3,date:4,mark:null,dur:6,fps:24,measured:true,bump:true,bumpAt:3,series:ser(6,t=>({sharp:0.8,ev:0,move:t===3.25?0.3:0.01}))}];
  const XB=A.context(B,{rate:24}), pb=t=>A.plan(A.parse(t,XB).st,B,XB), sp=t=>pb(t).parts;
  // the bump: the frame whose brightness jumps, from the frames the chips read. Never a guess from movement.
  eq('read: 5s after the bump',A.parse('5s after the bump',XB).st.scope[0].v,{how:'bump',side:'after',n:5});
  eq('read: up to the first bump',A.parse('up to the first bump',XB).st.scope[0].v,{how:'bump',side:'before',n:null,which:'first'});
  eq('read: 2s after the jump is the other measure',A.parse('2s after the jump',XB).st.scope[0].v,{how:'bump',side:'after',n:2,what:'jump'});
  eq('read: after 9:30 is still a time',A.parse('after 9:30',XB).st.scope[0].k,'time');
  eq('said back',['3 s before the bump','after the last bump','2s around the jump'].map(t=>A.chipText(A.parse(t,XB).st.scope[0])),['3 s before the bump','after the last bump','2 s around the jump']);
  eq('bumped clips: the chips’ own, a jump in the series is not a bump',A.resolve(A.parse('bumped',XB).st,B,XB).ids,[2,3]);
  eq('2s after the bump',sp('show 2s after the bump'),[{id:2,spans:[[2,4]]},{id:3,spans:[[3,5]]}]);
  eq('before the bump, after the bump',[sp('show before the bump').map(p=>p.spans),sp('show after the bump').map(p=>p.spans)],[[[[0,2]],[[0,3]]],[[[2,6]],[[3,6]]]]);
  eq('1s around the bump: half each side',sp('show 1s around the bump').map(p=>p.spans),[[[1.5,2.5]],[[2.5,3.5]]]);
  eq('cut 1s around the bump',pb('cut 1s around the bump').ops[0],{op:'range',v:'cut',parts:[{id:2,spans:[[1.5,2.5]]},{id:3,spans:[[2.5,3.5]]}]});
  // the jump: a moment the picture changed far more than the clip usually does (its series)
  eq('2s after the jump: after each one',sp('show 2s after the jump'),[{id:0,spans:[[4.25,6.25],[8.25,10]]},{id:3,spans:[[3.25,5.25]]}]);
  eq('3s before the jump',sp('show 3s before the jump')[0],{id:0,spans:[[1.25,4.25],[5.25,8.25]]});
  eq('before the jump: up to the first; after: from the last',[sp('show before the jump')[0].spans,sp('show after the jump')[0].spans],[[[0,4.25]],[[8.25,10]]]);
  eq('after the first jump',sp('show after the first jump')[0].spans,[[4.25,10]]);
  eq('around the jump: a second each side',sp('show around the jump')[0].spans,[[3.25,5.25],[7.25,9.25]]);
  eq('with another part: the steady parts after the jump (half a second of movement does not split a steady part)',sp('show the steady parts after the jump')[0].spans,[[8.25,10]]);
  eq('glimpse says which measure',[/bump = the brightness jumps on one of the frames read/.test(A.glimpse(A.parse('cut 1s around the bump',XB).st,B,XB)),/jump = the picture changes 4 × what the clip usually does/.test(A.glimpse(A.parse('cut 1s around the jump',XB).st,B,XB))],[true,true]);
  { const N=[B[1]], XN=A.context(N); eq('no bump, no jump: each says so',[A.plan(A.parse('cut 1s around the bump',XN).st,N,XN).why,A.plan(A.parse('cut 1s around the jump',XN).st,N,XN).why],['no bump on the frames read in these clips','no jump in these clips']); }
  { const N=[Object.assign({},B[1],{series:null})], XN=A.context(N); eq('a jump needs the measure along the clip',A.plan(A.parse('cut 1s around the jump',XN).st,N,XN).why,'the picture along the clip has not been measured for these clips yet'); } }

// steps
{ const p=ch('kept, then keep the first 10s'); eq('a who, then a part',[p.ok,p.ops],[true,[{op:'narrow',ids:[2]},{op:'range',v:'keep',parts:[{id:2,spans:[[0,10]]}]}]]); }
{ const p=ch('keep the sharp parts, then cut the soft parts'); eq('two part steps: both ranges, in order, one plan (the second step looks inside what the first found)',[p.ok,p.ops.map(o=>[o.op,o.v,o.parts.map(x=>x.id)]),p.undo.length,p.n],[true,[['range','keep',[0,3]],['range','cut',[0]]],2,6]); }
{ const p=ch('the sharp parts, then keep'); eq('the part said first, the verb after',[p.ok,p.ops.filter(o=>o.op==='range').map(o=>o.parts)],[true,[[{id:0,spans:[[4,12],[15,18]]},{id:3,spans:[[0,3]]}]]]); }
{ const p=ch('soft, then cut, then keep the longest steady part'); eq('clip marks and parts in one plan',[p.ok,p.ops.map(o=>o.op).sort()],[true,['markAs','range']]); }

console.log(bad?bad+' FAILED':'all ok'); process.exit(bad?1:0);
