// node lumina-ask-sig.test.mjs — attribute words on Pick's line (LuminaAsk.SIG, ask-reason 2026-12-04): the words the grammar can't
// read are reasoned onto measured numbers (a band, an order, a count), never "none"; the grammar's own readings are left as they were
import {createRequire} from 'node:module';
const A=createRequire(import.meta.url)('./lumina-ask.js');
let bad=0; const eq=(name,got,want)=>{ const g=JSON.stringify(got), w=JSON.stringify(want); console.log(g===w?'ok  ':'FAIL',name); if(g!==w){ bad++; console.log(' got ',g,'\n want',w); } };
// twelve photos: ISO rises with the id, warmth falls, focal lengths 24 … 200
const items=Array.from({length:12},(_,i)=>({id:'p'+i,iso:100*(i+1)*(i+1),lum:0.1+i*0.05,col:{w:(6-i)/20,h:Array(12).fill(0.01*i)},fl:[24,24,35,35,50,50,85,85,135,135,200,200][i],exp:1/(50*(i+1)),fnum:1.4+i,sharp:0.5,date:Date.UTC(2026,0,1,10,i)}));
const ctx=A.context(items), ch=q=>A.chain(q,items,ctx), ord=c=>{ const o=c.plan.ops.find(x=>x.op==='order'), v=c.plan.ops.find(x=>x.op==='view'), ids=(v?v.ids:items.map(i=>i.id)).slice(); if(!o) return ids; const r=id=>A.rank(items.find(i=>i.id===id),o.by); return ids.sort((a,b)=>(r(b)??-1e9)-(r(a)??-1e9)); };

eq('least grainy: every photo, the cleanest first, said with what it was read by',[ch('least grainy').plan.ok,ord(ch('least grainy')).slice(0,3),A.glimpse(ch('least grainy').st,items,ctx).split(' · ').slice(0,3)],[true,['p0','p1','p2'],['least grainy first','by ISO','ISO 100–14400']]);
eq('a typo and padding read the same',ord(ch('lest grainey pls')).slice(0,2),['p0','p1']);
eq('grainy: the band past ISO 3200, grainiest first',ord(ch('grainy')),['p11','p10','p9','p8','p7','p6','p5']);
eq('the 3 least grainy: three',ord(ch('the 3 least grainy')),['p0','p1','p2']);
eq('warmest / widest / fastest shutter: an order each',[ord(ch('warmest'))[0],ord(ch('widest'))[0],ord(ch('fastest shutter'))[0]],['p0','p0','p11']);
eq('iso above 5000: a cut (p6 is ISO 4900)',ord(ch('iso above 5000')),['p11','p10','p9','p8','p7']);
eq('sort by focal length: low first, no focus order',ch('sort by focal length').plan.ops.map(o=>o.op+':'+(o.by||'')),['order:sig:focal:-1:']);
eq('an empty band still answers, ordered, and says why',[ch('tilted').plan.ok,/tilt not measured/.test(A.glimpse(ch('tilted').st,items,ctx))],[true,true]);
eq('cool tones: the cool third, coolest first',ord(ch('cool tones')).slice(0,2),['p11','p10']);
// the grammar keeps what it reads
eq('sharpest, darkest first, keep the sharpest are the grammar’s',[ch('sharpest').plan.ops.map(o=>o.by),ch('darkest first').plan.ops.map(o=>o.by),A.parse('keep the sharpest westin',A.context([])).st.verb],[['sharp'],['lum'],{k:'best',n:1}]);
eq('the best ones still means best first (a word still being typed is not taken)',A.parse('keep the best ones',A.context([])).st.verb,{k:'show'});
eq('dark and least grainy: the grammar’s dark, SIG’s order',[ch('dark and least grainy').st.scope.map(c=>c.k+':'+c.v),ch('dark and least grainy').plan.ops.find(o=>o.op==='order').by],[['is:dark'],'sig:grain:-1:iso']);
eq('the words paint as read',A.paint('least grainy',ctx).map(x=>x.k),['scope','space','scope']);
eq('an unknown word is still unknown',ch('zorbly').st.unknown,['zorbly']);
// the second reading (SIG over every word, when the grammar's fails) only when it does something and reads every word (ask-pushback, ask-planner)
eq('eyes closed with no eyes read: the grammar\'s why, not an empty "nothing to apply"',[ch('eyes closed').plan.ok,/measured/.test(ch('eyes closed').plan.why)],[false,true]);
{ const mid=items.map(o=>({...o,lum:0.5})), c=A.chain('the after dark frames',mid,A.context(mid)); eq('the after dark frames, nothing dark: a word it can\'t read stays the planner\'s, no SIG answer over it',[c.plan.ok,c.st.unknown],[false,['after']]); }
console.log(bad?bad+' FAILED':'all ok'); if(bad) process.exitCode=1;
