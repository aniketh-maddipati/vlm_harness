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
// live91 mine-27: an ask that names no decision writes none
{ const c=run('find the night shots then compare the best two side by side and tell me which is sharper',items);
  eq('compare the best two, which is sharper: no keep, the two night shots shown sharpest first',[c.plan.ok,c.plan.ops.some(o=>o.op==='keep'),ids(c,'view'),(c.plan.ops.find(o=>o.op==='order')||{}).by],[true,false,['p0','p1'],'sharp']); }
eq('which one is darker: an order, never a look',run('which one is darker',items).plan.ops.map(o=>o.op+':'+(o.by||'')),['order:lum']);
eq('keep the best two: still a keep',ids(run('keep the best two',items),'keep').length,2);
// live91 hard-8: "but keep …" is an exception on the whole shoot, "even if soft" a concession, never a filter
{ const it=items.map(o=>({...o,kept:true})); const c=run('drop the dark ones but keep the sharp ones even if dark',it);
  eq('drop the dark ones but keep the sharp ones even if dark: the dark ones un-kept except the sharp two, which stay kept',[c.plan.ok,ids(c,'unkeep')],[true,['p2','p3','p4','p5']]); }
{ const c=run('not the dark ones but keep the sharp ones',items); eq('not the dark ones but keep the sharp ones: what shows is the bright ones and the sharp ones of the whole shoot; nothing kept (live91 18d35d2f)',[c.plan.ok,ids(c,'view'),c.plan.ops.some(o=>o.op==='keep'),c.plan.report],[true,['p0','p1','p6','p7','p8','p9'],false,'show not dark · 4 photos → and sharp · 6 photos']); }
// live91 hard-20: "not eyes closed" drops the frames read as shut, never the ones with no eyes read
{ const it=Array.from({length:9},(_,i)=>({id:'b'+i,date:Date.UTC(2026,0,1,10,0,i),stack:Math.floor(i/3),sharp:[0.9,0.5,0.4,0.8,0.7,0.1,0.6,0.3,0.2][i],shut:i===0?true:i===1?false:null,sig:{},kept:false}));
  eq('best of each burst but not eyes closed: one per burst (3), the shut frame passed over',ids(run('best of each burst but not eyes closed',it),'keep'),['b1','b3','b6']);
  eq('eyes closed / not eyes closed through SIG: the shut frame / the open one (an lt cut was read upside down)',['eyes closed','not eyes closed'].map(q=>A.SIG.run(A.SIG.read(q),it).ids),[['b0'],['b1']]); }
// live91 mine-20: split by hour is a row per hour, not similar groups
eq('split by hour / group by hour / split into hours: rows at 1 h',['split by hour','group by hour','split into hours'].map(q=>run(q,items).plan.ops.map(o=>o.op+':'+(o.sec||''))),[['breaks:3600'],['breaks:3600'],['breaks:3600']]);
// motion q01: a count question about decisions answers on the line and changes nothing (no filter, no undo step)
{ const it=items.map((o,i)=>({...o,kept:i<3})); const c=run('how many did I keep',it);
  eq('how many did I keep: answered (3), nothing filtered, no undo step',[c.plan.ok,c.plan.done,c.plan.why,c.plan.ops.length],[false,true,'3 photos · kept',0]);
  eq('how many keepers / how many kept: the same answer',['how many keepers','how many kept'].map(q=>run(q,it).plan.why),['3 photos · kept','3 photos · kept']);
  eq('show me the kept ones / what did i keep: still a view',['show me the kept ones','what did i keep'].map(q=>ids(run(q,it),'view')),[['p0','p1','p2'],['p0','p1','p2']]); }
// ask-ship 18d35d2f: (1) as44 the hand keeps are all of the set: still left; (2) as37 a yes / no question answers; (3) as23 rainy is never "fixed" to grainy
{ const it=items.map(o=>({...o,kept:o.id==='p0'||o.id==='p1'||o.id==='p2'})), c=run('mark all night shots rejects',it.filter(o=>['p0','p1','p2'].includes(o.id)));
  eq('mark all … rejects when every one is kept by hand: none un-kept, said',[c.plan.ops.some(o=>o.op==='unkeep'),/3 kept by hand left as they are/.test(c.plan.why)],[false,true]); }
{ const it=items.map(o=>({...o,ageTier:o.id==='p0'||o.id==='p6'?{child:'sure'}:{adult:'sure'}})), c=run('Are any of the kids photos blurry?',it);
  eq('are any of the kids photos blurry?: answered on the line, nothing moves',[c.plan.ok,c.plan.done,c.plan.why,c.plan.ops.length],[false,true,'yes · 1 of 2 is soft',0]);
  eq('are any of the night ones blurry? / are any sharp?',[run('are any of the night ones blurry?',it).plan.why,run('are any sharp?',it).plan.why],['yes · 4 of 6 are soft','yes · 2 of 10 are sharp']);
  eq('any lanterns? (no quality named): not answered here',run('any lanterns?',it).plan.done,undefined); }
eq('rainy, snowy, foggy: never spelled into grainy or anything else',['the rainy ones','snowy','foggy shots'].map(q=>A.suggest(q,A.context(items))),[null,null,null]);
// live91 on 18d35d2f: "show me" never decides or saves; for instagram is a Save only when the ask says save, export or send
{ const ops=q=>run(q,items).plan.ops.map(o=>o.op+(o.by?':'+o.by:'')+(o.kind?':'+o.kind:'')+(o.as?':'+o.as:'')+(o.ids?'('+o.ids.length+')':''));
  eq('show me teh best 10 for instagram / show me the best 3: those shown, best first; no keep, no Save',[ops('show me teh best 10 for instagram'),ops('show me the best 3')],[['view(10)','order:sharp'],['view(3)','order:sharp']]);
  eq('show me the best 3: report says show',run('show me the best 3',items).plan.report.split(' · ')[0],'show the best 3');
  eq('save / export / send the best 3 for instagram: the keep and the Save, said',['save the best 3 for instagram','export the best 3 to instagram','send the best 3 to insta'].map(ops),Array(3).fill(['keep(3)','export:instagram']));
  eq('keep the best 3 for instagram: a keep, no Save',ops('keep the best 3 for instagram'),['keep(3)']);
  eq('the night ones for instagram: shown, no Save',ops('the night ones for instagram'),['view(6)']);
  eq('compare the best two side by side: still the view (no order added)',ops('compare the best two side by side'),['view(2)','tv:compare']); }
{ const it=items.map((o,i)=>({...o,people:i%3===0})), ops=(q,v)=>run(q,it,v).plan.ops.map(o=>o.op+(o.kind?':'+o.kind:'')+(o.ids?'('+o.ids.length+')':''));
  eq('compare these: side by side, on what shows (page)',[ops('compare these'),ops('compare these',['p1','p2'])],[['tv:compare'],['tv:compare']]);
  eq('people one at a time: the people, one at a time',ops('people one at a time'),['view(4)','tv:strip']); }
// full rerun on 18d35d2f: as45/h02 a hand R (rmd: set aside, never marked out) stays out of a bulk keep; hard-8 "but keep" after a filter is more of the view
{ const it=items.map(o=>o.id==='p1'||o.id==='p2'?{...o,rmd:true}:o); const c=run('keep all night shots',it);
  eq('keep all night shots: the 2 set aside by hand (R) stay out',[ids(c,'keep'),/2 you rejected left as they are/.test(c.plan.report)],[['p0','p3','p4','p5'],true]); }
{ const it=items.map(o=>({...o,tags:o.id==='p3'||o.id==='p7'?['tower']:['street']})), c=run('not the blurry ones but keep the tower',it);
  eq('not the blurry ones but keep the tower: the sharp ones and the tower shown; nothing kept',[ids(c,'view'),c.plan.ops.map(o=>o.op)],[['p0','p1','p3','p7'],['view']]); }
// page-ask live check on 9aca24cb: pa-21 slang shortenings read as their words; mine-35 "then <a new set>" after a view starts fresh, "then just the …" narrows
{ const it=Array.from({length:12},(_,i)=>({id:'p'+i,date:Date.UTC(2026,0,1,10,i),sharp:0.5,kept:false,people:i<6,tags:i>=8?['street']:['market']})), C=q=>A.chain(q,it,A.context(it)), V=q=>(C(q).plan.ops.find(o=>o.op==='view')||{}).ids, U=q=>A.parse(q,A.context(it)).words;
  eq('lil / smol / pix / kiddos: the words they stand for (lil kids = little kids)',[U('show me the lil kids'),U('smol kiddos'),U('the pix plz')],[['show','me','the','little','kids'],['small','kids'],['the','pics','pls']]);
  eq('the pix with people: photos with people',V('the pix with people'),['p0','p1','p2','p3','p4','p5']);
  { const c=C('anything with people in it one at a time, then the empty streets as a grid after'), T=(c.plan.then||[])[0]||{ops:[]};
    eq('… one at a time, then the empty streets as a grid after: the people one at a time, then (plan.then) the streets in a grid, a new set',[c.plan.ok,V('anything with people in it one at a time, then the empty streets as a grid after'),c.plan.ops.filter(o=>o.op==='tv').map(o=>o.kind),(T.ops.find(o=>o.op==='view')||{}).ids,T.ops.filter(o=>o.op==='tv').map(o=>o.kind)],[true,['p0','p1','p2','p3','p4','p5'],['strip'],['p8','p9','p10','p11'],['grid']]); }
  eq('people one at a time then the streets in a grid: the streets next',(C('people one at a time then the streets in a grid').plan.then[0].ops.find(o=>o.op==='view')||{}).ids,['p8','p9','p10','p11']);
  eq('people one at a time, then just the market ones: narrows (the people at the market)',V('people one at a time, then just the market ones'),['p0','p1','p2','p3','p4','p5']);
  eq('people, then the street ones (no view before): narrows, as before',C('people, then the street ones').plan.why,'step 2: no photos match'); }
// as44 (48ed37bf): a reject the ask names sets aside what is not kept (R), where the page can (ctx.aside); the hand keeps stay
{ const it=items.map(o=>({...o,kept:o.id==='p0'||o.id==='p1'})), R=(q,c)=>A.chain(q,it,A.context(it,c)).plan;
  eq('mark all night shots rejects (page sets aside): un-keeps none kept by hand, sets the other 4 aside, one undo',[R('mark all night shots rejects',{aside:true}).ops,R('mark all night shots rejects',{aside:true}).undo],[[{op:'aside',ids:['p2','p3','p4','p5'],v:true}],[{op:'aside',ids:['p2','p3','p4','p5'],v:false}]]);
  eq('reject the night shots (no "all"): un-keep the kept, set aside the rest',R('reject the night shots',{aside:true}).ops,[{op:'unkeep',ids:['p0','p1']},{op:'aside',ids:['p2','p3','p4','p5'],v:true}]);
  eq('a page without set aside: as before',R('mark all night shots rejects',{}).why,'none of these are kept · 2 kept by hand left as they are');
  eq('un-keep the night shots: un-keep only, never aside',R('un-keep the night shots',{aside:true}).ops.map(o=>o.op),['unkeep']); }
// 23cdad2a: pa-21 "lil kids" reads as the kids (the age words, where the Mac has the age model; askAgeWord's reading elsewhere)
{ const I=items.slice(); I.ages=true; const c=A.context(I), sc=q=>A.parse(q,c).st; eq('show me the lil kids / the little ones / smol kiddos: the kids, nothing left over',['show me the lil kids','the little ones','smol kiddos','show me the kids'].map(q=>[JSON.stringify(sc(q).scope),sc(q).unknown.length]),Array(4).fill(['[{"k":"age","v":"child","not":false}]',0])); }
console.log(bad?bad+' FAILED':'all ok'); if(bad) process.exitCode=1;
