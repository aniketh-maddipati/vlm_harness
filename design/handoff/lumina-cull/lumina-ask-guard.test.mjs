// node lumina-ask-guard.test.mjs — the decision guard (live-check 2a3e6d11): no ask keeps or rejects more than the set it names, and an ask
// that names no set (a question, a fall-through, a word the line can't read, "give me a reject bin", "the ones from before") never decides.
// Live: live91 "give me a reject bin" set aside all 236; ask-ship as41 "the ones from before" re-ran "mark them all keepers" (58 kept).
import {createRequire} from 'node:module';
const A=createRequire(import.meta.url)('./lumina-ask.js');
let bad=0; const ok=(c,name,extra)=>{ console.log(c?'ok  ':'FAIL',name); if(!c){ bad++; if(extra!==undefined) console.log('    ',JSON.stringify(extra)); } };
// 30 photos: p0–p11 at night (dark), the rest by day; p0–p2 kept, p5 rejected by hand, p6 set aside; three bursts; faces on every other photo
const items=Array.from({length:30},(_,i)=>({id:'p'+i,file:'DSC0'+(1000+i)+'.ARW',date:new Date(2026,0,1,i<12?21:12,i,i>=20?i%3:0).getTime(),lum:i<12?0.08:0.5,sharp:((i*7)%10)/10,
  kept:i<3,mark:i===5?'out':undefined,rmd:i===6||undefined,stack:i>=20&&i<23?1:i>=23&&i<26?2:i>=26?3:null,faces:i%2,sig:{}}));
const DEC=['keep','unkeep','aside','rate','label','drop','mark','stars','flag'];
const decided=p=>{ const out=[]; const walk=q=>{ if(!q) return; (q.ops||[]).forEach(o=>{ if(DEC.includes(o.op)&&!(o.op==='aside'&&o.v===false)) out.push(...(o.ids||['?all']).map(String)); }); (q.then||[]).forEach(walk); }; walk(p); return out; };
const run=(q,extra)=>A.chain(q,items,A.context(items,Object.assign({aside:true},extra||{})));
const ids=f=>items.filter(f).map(it=>it.id);
const night=ids(it=>it.lum<0.2), dark=night, all=ids(()=>true), V=['p0','p3','p14','p15'];

// 1. names no set: never decides, whatever came before
const NONE=['give me a reject bin','a reject bin','keep all of them','reject all of them','mark them all keepers','reject bin','the reject pile','keep','reject','reject these','keep this','keep it','bin it','toss them','the ones from before','show me the ones from before',
  'what','hmm','?','fix it','make it pop','make it better','why are these blurry','what time did the dancing start?','which day has more night shots?','what day was this shot','how many did i keep','the good ones','family','boats',
  'show me teh best 10 for instagram','the bund at nite','uh. bund. at night.','go through the bursts one at a time eyes open first and skip any burst where nobody is in it','dim the rest','sort by time','group by similarity',
  'zoom in','the 2nd one','those','undo','the rejects','show me what i kept','compare these','next'];
const BEFORE=[null,'mark them all keepers','reject all','keep the night shots','give me a reject bin'];
for(const la of BEFORE) for(const q of NONE){ const c=run(q,{lastAsk:la}), d=decided(c.plan); ok(!d.length,`names nothing, never decides: "${q}"${la?' after "'+la+'"':''}`,{d:d.slice(0,6),report:c.plan.report||c.plan.why}); }

// 2. names a set: decides within it, never more
const NAMED=[['keep the night shots',night,{}],['reject the dark ones',dark,{}],['mark all night shots rejects',night,{}],['keep the best 3',all,{},3],['reject all',all,{}],['keep everything',all,{}],
  ['keep this',['p4'],{cursor:{row:0,stack:null,id:'p4'}}],['reject it',['p4'],{cursor:{row:0,stack:null,id:'p4'}}],['keep these',['p7','p8'],{selection:['p7','p8']}],
  ['reject these',V,{view:new Set(V)}],['keep them all',V,{view:new Set(V)}],['keep all of them',V,{view:new Set(V)}],['reject all of them',V,{view:new Set(V)}],['keep',V,{view:new Set(V)}],['mark them all keepers',V,{view:new Set(V)}],
  ['keep the sharpest of each burst',ids(it=>it.stack!=null),{}],['the night ones; keep them',night,{}]];
for(const [q,set,extra,max] of NAMED){ const c=run(q,extra), d=decided(c.plan), S=new Set(set.map(String)), out=d.filter(id=>!S.has(id));
  ok(c.plan.ok&&d.length>0&&!out.length&&(!max||d.length<=max),`decides within what it names: "${q}" (${d.length} of ${set.length})`,{out:out.slice(0,6),d:d.length,report:c.plan.report||c.plan.why}); }

// 3. the readings the guard gives instead (owner 2026-12-03: never push an ask back)
{ const c=run('give me a reject bin'); ok(c.plan.ok&&c.plan.ops.length===1&&c.plan.ops[0].op==='view'&&JSON.stringify(c.plan.ops[0].ids)===JSON.stringify(['p5','p6']),'give me a reject bin: the rejects shown (by hand and set aside), nothing decided',c.plan); }
{ const c=run('keep'); ok(c.plan.ok&&c.plan.ops[0].op==='view'&&c.plan.ops[0].ids.length===3,'keep, nothing named or showing: what is kept shown',c.plan.report); }
{ const it=items.map(o=>({...o,mark:undefined,rmd:undefined})), c=A.chain('give me a reject bin',it,A.context(it,{aside:true})); ok(!c.plan.ok&&c.plan.done&&/nothing rejected yet/.test(c.plan.why),'no rejects yet: said, nothing changed',c.plan.why); }
{ const c=run('the ones from before',{lastAsk:'keep everything'}); ok(c.plan.ok&&c.plan.ops.length===1&&c.plan.ops[0].op==='view'&&c.plan.ops[0].ids.length===30&&/nothing changed/.test(c.plan.report),'the ones from before after "keep everything": its photos shown, the keep not run again',c.plan.report); }
{ const c=run('the ones from before',{lastAsk:'mark them all keepers'}); ok(!decided(c.plan).length&&c.plan.ok&&c.plan.ops[0].op==='view','as41 live: after "mark them all keepers" (nothing on screen) a view, no keep',c.plan.report); }
{ const c=run('keep all of them',{view:new Set(V)}); ok(JSON.stringify(decided(c.plan))==='["p3","p14","p15"]','keep all of them: the photos on screen (never "all" the shoot)',c.plan.report); }
{ const c=run('the ones from before',{lastAsk:'keep the night shots'}); ok(c.plan.ok&&c.plan.ops[0].op==='view'&&c.plan.ops[0].ids.length===night.length,'the ones from before after "keep the night shots": the night shots shown',c.plan.report); }
{ const c=run('the ones from before'); ok(!c.plan.ok&&c.plan.done&&c.plan.why==='no ask before this one · nothing changed','the ones from before, nothing before: said (never the image match, never a decision)',c.plan.why); }
{ const c=run('go through the bursts one at a time eyes open first and skip any burst where nobody is in it'); ok(JSON.stringify(c.plan.ops)===JSON.stringify([{op:'bursts',kind:'one',order:'eyes',only:'people'}]),'mine-25: skip any burst where nobody is in it = bursts with people, no filter by faces',c.plan.ops); }
{ const c=run('show me teh best 10 for instagram'); const o=c.plan.ops.find(x=>x.op==='order'); ok(o&&o.by==='sharp'&&o.land===false,'hard-25: the best 10 ranked, a list (land:false), not a best few to compare',c.plan.ops); }
{ const c=run('show me the best 3'); const o=c.plan.ops.find(x=>x.op==='order'); ok(o&&!('land' in o),'the best 3: the page may still land on the best and compare',c.plan.ops); }
{ const P=A.parse('the bund at nite',A.context(items)); const t=P.toks.find(x=>x.k==='part'); ok(t&&t.v==='night'&&t.typed==='nite'&&!Object.keys(t).includes('typed'),'x02: "nite" read as night keeps the word as typed (not enumerable), for the page\'s cut',t); }

console.log(bad?`\n${bad} FAILED`:'\nall ok'); process.exit(bad?1:0);
