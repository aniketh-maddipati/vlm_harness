// node lumina-ask-stacks.test.mjs — live-check on 9cce33bc (2026-12-04): stacks by place and size (grouping.tsv) and the motion battery's
// follow-ups: "the bursts" names its count, "open the third stack", "fold it back", "biggest stacks first", "the 2nd of those",
// "how many stacks?"; "and the river too" adds to what is shown; "ppl w eyes shut"; "shopfronts and also crispest on top"
import {createRequire} from 'node:module';
const A=createRequire(import.meta.url)('./lumina-ask.js');
let bad=0; const eq=(name,got,want)=>{ const g=JSON.stringify(got), w=JSON.stringify(want); console.log(g===w?'ok  ':'FAIL',name); if(g!==w){ bad++; console.log(' got ',g,'\n want',w); } };
// twenty photos a minute apart; stacks: s0 = p2 p3, s1 = p6 p7, s2 = p9 p10 p11 (the biggest), s3 = p15 p16
const ST={2:'s0',3:'s0',6:'s1',7:'s1',9:'s2',10:'s2',11:'s2',15:'s3',16:'s3'};
const items=Array.from({length:20},(_,i)=>({id:'p'+i,file:'DSC0'+(8200+i)+'.ARW',date:new Date(2026,0,1,12,i).getTime() /* noon where the test runs: "night" comes from brightness alone (20:00 UTC was night east of UTC+2) */,stack:ST[i]??null,kept:false,lum:i<10?0.08:0.5,tags:i%4===0?['river']:i%5===0?['storefront']:['street'],sharp:(i%7)/7}));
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
// soft-walk: typed asks open the burst pass (V) and, inside it (the page says so: ctx.burst, the frames of the burst at the cursor), map to V's keys
eq('go thru the bursts / lemme go through the burts / burst pass, eyes open frist: V',['go thru the bursts','lemme go through the burts','burst pass, eyes open frist'].map(q=>op(run(q),'bursts')),[{op:'bursts',kind:'grid'},{op:'bursts',kind:'grid'},{op:'bursts',kind:'grid',order:'eyes'}]);
eq('bursts pls one by one / bursts, one by one, sharpest first: V, not the one-at-a-time view',['bursts pls one by one','bursts, one by one, sharpest first'].map(q=>run(q).plan.ops.map(o=>o.op+':'+(o.kind||''))),[['bursts:grid'],['bursts:grid']]);
eq('photos one by one: still the one-at-a-time view',run('photos one by one').plan.ops.some(o=>o.op==='tv'),true);
{ const V=q=>A.chain(q,items,A.context(items,{burst:{ids:['p9','p10','p11']}})).plan;
  eq('in V: next one / on to the next burst = burstGo +1; go back one / the one before = −1',['next one','on to the next burst','go back one','the one before'].map(q=>V(q).ops),[[{op:'burstGo',v:1}],[{op:'burstGo',v:1}],[{op:'burstGo',v:-1}],[{op:'burstGo',v:-1}]]);
  eq('in V: keep this one = K; keep all three = K on each; keep the sharpest of this burst',[V('keep this one').ops,V('keep all three').ops.map(o=>o.id),V('keep the sharpest of this burst').ops],[[{op:'burstPick',v:'keep'}],['p9','p10','p11'],[{op:'burstPick',v:'keep',id:'p11'}]]);
  eq('in V: compare this burst = C on this burst (a move, never an aside)',V('compare this burst').ops,[{op:'bursts',kind:'compare',ids:['p9','p10','p11']}]);
  eq('in V: is this burst blurry? a reply, nothing moves',[V('is this burst blurry?').ok,V('is this burst blurry?').done,V('is this burst blurry?').ops.length],[false,true,0]);
  eq('in V: anything else is the grammar\'s',V('keep the night shots').ops.some(o=>o.op==='burstPick'),false); }
eq('next one outside V: not a move',run('next one').plan.ops.some(o=>o.op==='burstGo'),false);
// soft-41: soft bursts are the burst's own verdict (askItems' softStack, every frame of a burst the core calls soft), not each photo's focus
{ const it=items.map(o=>({...o,inStack:o.stack!=null||undefined,softStack:o.stack==='s1'||undefined,sharp:o.id==='p0'?0.01:0.6})), R=q=>A.chain(q,it,A.context(it)), V=q=>(R(q).plan.ops.find(o=>o.op==='view')||{}).ids;
  eq('which bursts are soft? / soft bursts / the soft stacks / those soft bursts: the soft burst only, no soft single',['which bursts are soft?','soft bursts','the soft stacks','those soft bursts'].map(V),[['p6','p7'],['p6','p7'],['p6','p7'],['p6','p7']]);
  eq('bursts that are not soft / sharp bursts: the other bursts, no photo on its own',['bursts that are not soft','sharp bursts'].map(V),[['p2','p3','p9','p10','p11','p15','p16'],['p2','p3','p9','p10','p11','p15','p16']]);
  eq('go through bursts and skip the soft ones: V on the bursts that are not soft, nothing set aside',[V('go through bursts and skip the soft ones').length,R('go through bursts and skip the soft ones').plan.ops.map(o=>o.op)],[7,['view','bursts']]);
  eq('soft photos: still each photo\'s focus',R('soft photos').st.scope.map(c=>c.k+':'+c.v),['is:soft','kind:photo']); }
// grp-25, grp-26 (18d35d2f): a follow-up typed as its own ask after a stack ask (the page names the ask before: ctx.lastAsk) picks stacks, not photos
{ const F=(last,q)=>A.chain(q,items,A.context(items,{lastAsk:last})).plan;
  eq('the bursts ⏎ just the first five / only the first two / those but only the first two: stacks',[F('the bursts','just the first five').ops,F('the bursts','only the first two').ops,F('the bursts','those but only the first two').report],[[{op:'view',ids:['p2','p3','p6','p7','p9','p10','p11','p15','p16']}],[{op:'view',ids:['p2','p3','p6','p7']}],'2 stacks · 4 photos']);
  eq('biggest stacks first ⏎ just the first two: the two biggest',F('biggest stacks first','just the first two').ops[0].ids,['p9','p10','p11','p2','p3']);
  eq('the bursts ⏎ open the second one',F('the bursts','open the second one').ops,[{op:'stack1',v:'open',ids:['p6']}]);
  eq('after an ask that is not about stacks: still the first photos',[F('the night ones','just the first two').ops[0].ids,F(null,'just the first two').ops[0].ids],[['p0','p1'],['p0','p1']]); }
// mine-23 (48ed37bf): "…, dim the rest" lights and dims, never decides; with stacks, "pick sharpest" is the sharpest of each stack (photos on their own stay lit)
{ const P=q=>run(q).plan, kinds=q=>P(q).ops.map(o=>o.op);
  eq('group by similarity, pick sharpest, dim the rest: the sharpest of each stack and the photos on their own lit, the rest dimmed; no keep',[kinds('group by similarity, pick sharpest, dim the rest'),op(run('group by similarity, pick sharpest, dim the rest'),'view').ids.filter(id=>ST[+id.slice(1)]),/the rest dimmed$/.test(P('group by similarity, pick sharpest, dim the rest').report)],[['view','group'],['p3','p11','p16'].concat(['p6']).sort((a,b)=>+a.slice(1)-+b.slice(1)),true]);
  eq('pick the sharpest, dim the rest: shown, not kept',kinds('pick the sharpest, dim the rest').includes('keep'),false);
  eq('keep the sharpest of each burst, dim the rest: the keep the ask names stays',kinds('keep the sharpest of each burst, dim the rest'),['keep']); }
// mine-23 as typed on 23cdad2a: "take … as the pick", "show me the rest dimmed so i can sweep": still a view; "group them by" is a grouping, never one stack
{ const q='group them by similarity, take the sharpest of each group as the pick and show me the rest dimmed so i can sweep', c=run(q);
  eq(q+': view + group by similar, no keep, no join',[c.plan.ops.map(o=>o.op+':'+(o.by||'')),/the rest dimmed$/.test(c.plan.report)],[['view:','group:similar'],true]);
  eq('group them by similarity: by similar; group them: one stack',[run('group them by similarity').plan.ops,run('group them').plan.ops.map(o=>o.op)],[[{op:'group',by:'similar'}],['join']]); }
console.log(bad?bad+' FAILED':'all ok'); if(bad) process.exitCode=1;
