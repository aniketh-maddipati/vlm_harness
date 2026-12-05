// node lumina-ask-ship.test.mjs — live-check ask-ship on 9cce33bc (2026-12-04): a hand decision wins over a change to all of a set (as44, as45);
// "all" is how many, never the filter "everything" intersected away (as34, as44); a follow-up on "those" narrows what is on screen, never widens (as25)
import {createRequire} from 'node:module';
const A=createRequire(import.meta.url)('./lumina-ask.js');
let bad=0; const eq=(name,got,want)=>{ const g=JSON.stringify(got), w=JSON.stringify(want); console.log(g===w?'ok  ':'FAIL',name); if(g!==w){ bad++; console.log(' got ',g,'\n want',w); } };
// ten photos: p0–p5 at night (21:00), p6–p9 by day; p0, p1 sharp
const items=Array.from({length:10},(_,i)=>({id:'p'+i,date:new Date(2026,0,1,i<6?21:12,i).getTime(),lum:i<6?0.08:0.5,sharp:i<2?0.9:0.2,kept:false}));
const run=(q,its,view)=>{ const ctx=A.context(its,view?{view:new Set(view)}:{}); return A.chain(q,its,ctx); }, ids=(p,op)=>((p.plan.ops.find(o=>o.op===op)||{}).ids||[]);

// 3. a hand decision wins
{ const it=items.map(o=>o.id==='p1'||o.id==='p2'?{...o,mark:'out'}:o); const c=run('keep all night shots',it);
  eq('keep all night shots: the 2 rejected by hand stay out, the other night shots kept',[ids(c,'keep'),/2 you rejected left as they are/.test(c.plan.report)],[['p0','p3','p4','p5'],true]); }
{ const it=items.map(o=>o.id==='p1'||o.id==='p2'?{...o,mark:'out'}:o); eq('keep the rejects: named, so kept',ids(run('keep the rejects',it),'keep'),['p1','p2']); }
{ const it=items.map(o=>o.id==='p0'||o.id==='p3'?{...o,kept:true}:o); const c=run('mark all night shots rejects',it);
  eq('mark all night shots rejects: the 2 kept by hand stay kept (nothing else is kept to reject), said',[c.plan.ops.some(o=>o.op==='unkeep'),/2 kept by hand left as they are/.test(c.plan.why)],[false,true]); }
{ const it=items.map(o=>({...o,kept:o.id==='p0'||o.id==='p3'})); eq('reject these (no "all"): what is named is un-kept',ids(run('reject these',it,['p0','p3']),'unkeep'),['p0','p3']); }
// 4. all is how many
{ const it=items.map(o=>o.id==='p0'?{...o,kept:true}:o); const c=run('mark them all keepers',it,['p0','p1','p2']);
  eq('mark them all keepers: the photos on screen kept (not "everything and kept 0")',[c.plan.ok,ids(c,'keep')],[true,['p1','p2']]); }
eq('keep all night shots: all is not a filter',run('keep all night shots',items).st.scope.map(c=>c.k),['part','kind']);
eq('mark all dancing photos rejects: rejects is the verb',run('mark all night photos rejects',items).st.verb,{k:'drop',rej:true});
eq('show all: everything still',run('show all',items).st.scope,[{k:'where',v:'all',not:false}]);
// 5. a follow-up on those narrows
{ const c=run('those but only the sharp ones',items,['p0','p1','p2','p6']); eq('those but only the sharp ones: of the 4 on screen, never the whole shoot',[(ids(c,'view')),c.plan.n],[['p0','p1'],2]); }
{ const c=run('only the sharp ones',items,['p0','p1','p2','p6']); eq('only the sharp ones (no those): the line\'s own view rule, as before',c.plan.ok,true); }
console.log(bad?bad+' FAILED':'all ok'); if(bad) process.exitCode=1;
