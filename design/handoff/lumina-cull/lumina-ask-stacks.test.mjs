// node lumina-ask-stacks.test.mjs — live-check on 9cce33bc (2026-12-04): stacks by place and size (grouping.tsv) and the motion battery's
// follow-ups: "the bursts" names its count, "open the third stack", "fold it back", "biggest stacks first", "the 2nd of those",
// "how many stacks?"; "and the river too" adds to what is shown; "ppl w eyes shut"; "shopfronts and also crispest on top"
import {createRequire} from 'node:module';
const A=createRequire(import.meta.url)('./lumina-ask.js');
let bad=0; const eq=(name,got,want)=>{ const g=JSON.stringify(got), w=JSON.stringify(want); console.log(g===w?'ok  ':'FAIL',name); if(g!==w){ bad++; console.log(' got ',g,'\n want',w); } };
// twenty photos a minute apart; stacks: s0 = p2 p3, s1 = p6 p7, s2 = p9 p10 p11 (the biggest), s3 = p15 p16
const ST={2:'s0',3:'s0',6:'s1',7:'s1',9:'s2',10:'s2',11:'s2',15:'s3',16:'s3'};
const items=Array.from({length:20},(_,i)=>({id:'p'+i,file:'DSC0'+(8200+i)+'.ARW',date:Date.UTC(2026,0,1,20,i),stack:ST[i]??null,kept:false,lum:i<10?0.08:0.5,tags:i%4===0?['river']:i%5===0?['storefront']:['street'],sharp:(i%7)/7}));
const run=(q,view)=>A.chain(q,items,A.context(items,view?{view:new Set(view)}:{})), P=c=>c.plan, op=(c,k)=>c.plan.ops.find(o=>o.op===k);
const order=c=>{ const o=op(c,'order'); return items.map(i=>i.id).sort((a,b)=>(A.rank(items.find(i=>i.id===b),o.by)??-1e9)-(A.rank(items.find(i=>i.id===a),o.by)??-1e9)); };

// counts are named
eq('the bursts: stacks folded, the count named',[P(run('the bursts')).ok,op(run('the bursts'),'stacks'),P(run('the bursts')).report],[true,{op:'stacks',v:'fold'},'4 stacks · 9 photos']);
eq('teh bursts pls / burts: the same',[P(run('teh bursts pls')).report,P(run('burts')).report],['4 stacks · 9 photos','4 stacks · 9 photos']);
eq('how many stacks? / how many bursts are there?: answered, nothing changes',['how many stacks?','how many bursts are there?'].map(q=>[P(run(q)).ok,P(run(q)).done,P(run(q)).why]),[[false,true,'4 stacks · 9 photos'],[false,true,'4 stacks · 9 photos']]);
eq('how many photos are in stacks?',P(run('how many photos are in stacks?')).why,'9 photos in 4 stacks');
eq('which stack is the biggest?: named, not "none of these are kept"',P(run('which stack is the biggest?')).why,'the biggest: DSC08209–08211 (3 photos)');
eq("what's in the third stack?",P(run("what's in the third stack?")).why,'DSC08209–08211 (3 photos)');
// by place
eq('open the third stack / open 3rd stack: that stack, by its first frame',[op(run('open the third stack'),'stack1'),op(run('open 3rd stack'),'stack1')],[{op:'stack1',v:'open',ids:['p9']},{op:'stack1',v:'open',ids:['p9']}]);
eq('open the third stack; no, the fourth one: the fourth, one op',run('open the third stack; no, the fourth one').plan.ops.filter(o=>o.op==='stack1'),[{op:'stack1',v:'open',ids:['p15']}]);
eq('the bursts; the 2nd of those: the second stack open',op(run('the bursts; the 2nd of those'),'stack1'),{op:'stack1',v:'open',ids:['p6']});
eq('the bursts; just the first two: the first two stacks shown',op(run('the bursts; just the first two'),'view').ids,['p2','p3','p6','p7']);
eq('open the third stack; fold it back: open, then folded',run('open the third stack; fold it back').plan.ops.map(o=>o.op+':'+o.v),['stack1:open','stack1:fold']);
eq('fold em all up: every stack folded',op(run('fold em all up'),'stacks'),{op:'stacks',v:'fold'});
eq('there is no 7th stack: said',P(run('open the seventh stack')).why,'there are 4 stacks');
// by size
eq('biggest stacks first: the triple first, then the pairs in time order, then the photos on their own',order(run('biggest stacks first')).slice(0,10),['p9','p10','p11','p2','p3','p6','p7','p15','p16','p0']);
eq('stacks!!! biggest on top: the same',order(run('stacks!!! biggest on top'))[0],'p9');
eq('biggest stacks first; only the ones with 3',op(run('biggest stacks first; only the ones with 3'),'view').ids,['p9','p10','p11']);
eq('biggest stack first then open it',op(run('biggest stack first then open it'),'stack1'),{op:'stack1',v:'open',ids:['p9']});
// keep the bursts: the best of each burst, never every frame
eq('keep the bursts / keep each burst: one per stack, the sharpest (never all 20)',['keep the bursts','keep each burst'].map(q=>op(run(q),'keep').ids),[['p3','p6','p11','p16'],['p3','p6','p11','p16']]);
eq('keep the bursts then show them side by side: still the keep, the view beside it',[op(run('keep the bursts then show them side by side'),'keep').ids.length,!!op(run('keep the bursts then show them side by side'),'tv')],[4,true]);
eq('keep the best two side by side: a keep the ask names; compare the best two side by side: none',[!!op(run('keep the best two side by side'),'keep'),!!op(run('compare the best two side by side'),'keep')],[true,false]);
// anything else is the grammar's
eq('keep the sharpest of each burst: still the grammar',P(run('keep the sharpest of each burst')).ops.map(o=>o.op),['keep']);
// motion: more of the set, never only
{ const night=items.filter(i=>i.lum<0.1).map(i=>i.id), c=run('and the river too',night); eq('and the river too (after night): the night photos and the river photos',op(c,'view').ids,[...new Set(night.concat(['p12','p16']))].sort((a,b)=>+a.slice(1)-+b.slice(1))); }
eq('night and the river too: either, not both',op(run('night and the river too'),'view').ids.length,12);
eq('night and the river (no too): both, as before',op(run('night and the river'),'view').ids,['p0','p4','p8']);
eq('ppl w eyes shut: people with eyes shut',A.parse('ppl w eyes shut',A.context(items)).st.scope.map(c=>c.k+':'+c.v),['has:people','eyes:shut']);
{ const c=run('shopfronts and also crispest on top'); eq('shopfronts and also crispest on top: storefronts, sharpest first, no burst view',[op(c,'view').ids,op(c,'order').by,c.plan.ops.some(o=>o.op==='bursts'||o.op==='tv')],[['p5','p10','p15'],'sharp',false]); }
console.log(bad?bad+' FAILED':'all ok'); if(bad) process.exitCode=1;
