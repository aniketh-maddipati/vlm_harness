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

// live-check f2ced8aa (live91): best readings where the page's image match drew "none" from the words the line left
{ const it=items.map(o=>({...o})); const c=A.chain("hide everything ive already kept and show what's left sorted by focus with the subjects outlined",it,A.context(it));
  ok(c.plan.ok&&JSON.stringify(c.st.unknown)==='[]'&&c.plan.ops[0].op==='view'&&c.plan.ops[0].ids.length===27&&c.plan.ops.some(o=>o.op==='order'&&o.by==='sharp'),'mine-28: hide what i kept, the rest by focus: the 27 not kept, ranked; no word left for the image match',[c.plan.report,c.st.unknown]); }
{ const V2=['p0','p1','p2','p13','p14']; const c=run('people only',{view:new Set(V2)}), d=c.plan.ops.find(o=>o.op==='view'); ok(!d||d.ids.every(id=>V2.includes(id)),'hard-23: "people only" after a view narrows it, never the whole shoot',c.plan.ops); }
{ const V2=['p0','p1']; const c=run('night shots too',{view:new Set(V2)}), d=c.plan.ops.find(o=>o.op==='view'); ok(c.plan.ok&&d&&V2.every(id=>d.ids.includes(id))&&d.ids.length===12,'"night shots too" adds to what shows',c.plan.ops); }
{ const P=A.parse('how many have eyes shut',A.context(items)); ok(!P.st.unknown.length,'hard-17: "have" is no word for the image match',P.st.unknown); }
{ const c=run('show me the five best for instagram'); ok(c.plan.ok&&c.plan.ops[0].op==='view'&&c.plan.ops[0].ids.length===5&&!decided(c.plan).length,'mine-39: the five best = best 5, shown, nothing kept',c.plan.report); }
{ const c=run('show stars'), it2=items.map((o,i)=>({...o,stars:i<2?4:0})), c2=A.chain('show stars',it2,A.context(it2)); ok(c.plan.why==='no photo is rated yet'&&c2.plan.ok&&c2.plan.ops[0].ids.length===2,'mine-10: show stars = the rated ones (none rated: said)',[c.plan.why,c2.plan.report]); }
{ const c=run('why is this one bad',{cursor:{row:0,stack:null,id:'p0'}}); ok(c.plan.done&&/by the measures/.test(c.plan.why)&&!c.plan.ops.length,'caption: why is this one bad: what the measures say about it, nothing changed',c.plan.why); }

{ const P=A.parse('show me the five best for instagram from different places not all the tower',A.context(items)); ok(!P.st.unknown.includes('different')&&!P.st.unknown.includes('places')&&P.st.verb&&P.st.verb.k==='best'&&P.st.verb.n===5,'mine-39: "from different places" is no word for the image match; five best = best 5',[P.st.unknown,P.st.verb]); }

// live-check 60b4f95c (live91)
{ const it=items.map((o,i)=>({...o,seen:i<10})), c=A.chain('anything I missed?',it,A.context(it,{view:new Set(['p0','p1'])})), d=c.plan.ops.find(o=>o.op==='view');
  ok(c.plan.ok&&d&&d.ids.length===20,'hard-10: "anything I missed?" after a view is the whole shoot\'s unseen (20), never narrowed to what shows',c.plan.report); }
{ const it=items.map((o,i)=>({...o,tags:i<6?['tower']:['street']})), c=A.chain('not the blurry ones but keep the tower even if soft',it,A.context(it,{tags:['tower','street']})), d=c.plan.ops.find(o=>o.op==='view'), soft=it.filter(o=>o.sharp<0.55&&!(o.tags||[]).includes('tower')).map(o=>o.id);
  ok(c.plan.ok&&d&&['p0','p1','p2','p3','p4','p5'].every(id=>d.ids.includes(id))&&!d.ids.some(id=>soft.includes(id)),'hard-8: not the blurry ones, and the tower even if soft (a label): both',[c.plan.report,d&&d.ids]); }
{ const it=items.map((o,i)=>({...o,hi:i%3===0?'gone':'none',tags:i<6?['tower']:['street']})), c=A.chain('i want to see where the highlights are blown on the tower shots and put those last',it,A.context(it,{tags:['tower','street']}));
  const b=c.plan.ops.find(o=>o.op==='bands'); ok(c.plan.ok&&c.plan.ops[0].ids.length===6&&b&&/blown/.test(b.bands[b.bands.length-1].name),'mine-37: the tower shots, the blown ones in the last band',[c.plan.report,b&&b.bands.map(x=>x.name)]); }
// live-check b64bfc62 (live91): the page reads the whole line with parse (askTagQ) before the chain; only "tower" may go to the image match, which then cuts it out and runs the rest on its photos
{ const P=A.parse('i want to see where the highlights are blown on the tower shots and put those last',A.context(items)); ok(P.st.unknown.length===1&&P.st.unknown[0]==='tower','mine-37: the image match gets "tower" alone (not "where", "highlights")',P.st.unknown); }
{ const it=items.slice(0,10).map((o,i)=>({...o,hi:i%3===0?'gone':'none'})), c=A.chain('i want to see where the highlights are blown on the shots and put those last',it,A.context(it)), b=c.plan.ops.find(o=>o.op==='bands');
  ok(c.plan.ok&&c.plan.ops[0].ids.length===10&&b&&/blown/.test(b.bands[b.bands.length-1].name)&&!decided(c.plan).length,'mine-37 (page path, tower cut out): the 10 matched, the blown ones in the last band, nothing decided',[c.plan.report,b&&b.bands.map(x=>x.name)]); }
{ const it=items.slice(0,10).map(o=>({...o,hi:'none'})), c=A.chain('i want to see where the highlights are blown on the shots and put those last',it,A.context(it)), v=c.plan.ops.find(o=>o.op==='view');
  const b=c.plan.ops.find(o=>o.op==='bands'); ok(c.plan.ok&&v&&v.ids.length===10&&/none blown/.test(c.plan.report)&&b&&b.bands.length===1&&/none blown$/.test(b.bands[0].name)&&b.bands[0].ids.join()===it.map(o=>o.id).join()&&!decided(c.plan).length,'mine-37 (live: no tower shot is blown): the 10 show in their order, one band "none blown" says so',[c.plan.ok,c.plan.report||c.plan.why,b]); }
// live-check 3fd998a1 (live91, every photo read): hard-23 "blurry ones" → "people only" → "eyes closed": each turn narrows the one before, never the whole shoot's eyes shut
{ const it=items.map((o,i)=>({...o,people:i%3!==2,shut:i%2===0})), cx=v=>A.context(it,{view:v,aside:true}), vw=c=>{ const d=c.plan.ops.find(o=>o.op==='view'); return d?new Set(d.ids):null; };
  const v1=new Set(it.filter(o=>o.sharp<0.5).map(o=>o.id)), c2=A.chain('people only',it,cx(v1)), v2=vw(c2), c3=v2&&A.chain('eyes closed',it,cx(v2)), v3=c3&&vw(c3), want=it.filter(o=>v2&&v2.has(o.id)&&o.shut).map(o=>o.id);
  ok(v2&&[...v2].every(id=>v1.has(id))&&v3&&v3.size===want.length&&[...v3].every(id=>v2.has(id)),'hard-23: people only narrows the blurry ones, eyes closed narrows those (not the shoot\'s '+it.filter(o=>o.shut).length+')',[v2&&v2.size,v3&&v3.size,want.length]);
  for(const q of ['eyes shut','closed eyes','blinks','the blown ones','overexposed']){ const c=A.chain(q,it,cx(v2)), v=vw(c); ok(!v||[...v].every(id=>v2.has(id)),'"'+q+'" after a view stays in it',c.plan.report||c.plan.why); } }
// live-check e418d537: never ask back (owner 2026-12-03); split by hour is a row per clock hour; ask-ship rows the line owns
{ const it=items.map(o=>({...o})), R=(q,ex)=>A.chain(q,it,A.context(it,Object.assign({aside:true},ex||{}))), V=new Set(['p0','p1','p2']);
  const pl=R("can i have the 5 photos of the tower on the side somewhere while i scroll the rest, dont move them just show them");
  ok(!/the rest of what/.test(pl.plan.why||'')&&!decided(pl.plan).length&&JSON.stringify(A.parse("can i have the 5 photos of the tower on the side somewhere while i scroll the rest, dont move them just show them ",A.context(it)).st.unknown)==='["tower"]','pane-long: no "the rest of what?", only "tower" left for the image match, nothing decided',[pl.plan.why,pl.plan.report]);
  for(const q of ['keep the rest','drop the rest','the rest','reject the rest','keep the rest then the sharpest first']){ const c=R(q); ok(c.plan.ok&&!/of what/.test(c.plan.why||'')&&!decided(c.plan).length,'"'+q+'" with nothing before: every photo shown, never asked back, nothing decided',c.plan.report||c.plan.why); }
  { const c=R('keep the rest',{view:V}), k=c.plan.ops.find(o=>o.op==='keep'); ok(c.plan.ok&&k&&k.ids.every(id=>!V.has(id)),'"keep the rest" after a view keeps what the view leaves out (a named set)',c.plan.report); }
  { const c=R('show me teh blurry ones from day 2'), v=c.plan.ops.find(o=>o.op==='view'); ok(c.plan.ok&&v&&/the shoot has 1 day/.test(c.plan.report),'as16 (after the page\'s spelling pass): "the blurry ones from day 2" on a one-day shoot: the soft ones, said',c.plan.report||c.plan.why); }
  { const c=R('at night and also put rejects at the bottom'), b=c.plan.ops.find(o=>o.op==='bands'); ok(c.plan.ok&&b&&/rejected/.test(b.bands[b.bands.length-1].name)&&!decided(c.plan).length,'as21: the night photos, then the rejects in the last band: both halves, nothing decided',[c.parts,c.plan.report||c.plan.why]); }
  { const ck=Array.from({length:30},(_,i)=>({id:'c'+i,date:new Date(2026,0,1,8,i*4,0).getTime(),lum:i%2?0.06:0.5,sig:{}})), c=A.chain('those after 6pm',ck,A.context(ck)), v=c.plan.ops.find(o=>o.op==='view');
    ok(c.plan.ok&&v&&v.ids.length===15&&/clock is off/.test(c.plan.report),'as32: "after 6pm" on a shoot whose clock is off: the dark ones, said',c.plan.report||c.plan.why); }
  // 7304953e as21 / as32 (sig-shanghai-copy's shape: 58 photos on a clock that says 07:54–10:18, 44 of them dark, nothing kept or marked)
  { const sh=Array.from({length:58},(_,i)=>({id:'s'+i,date:new Date(2026,10,29,7,54+Math.round(i*2.5),0).getTime(),lum:i%4===3?0.3:0.06,sig:{}})), C=q=>A.chain(q,sh,A.context(sh)), nm=c=>{ const b=c.plan.ops.find(o=>o.op==='bands'); return b?b.bands.map(x=>x.name+'/'+x.ids.length):[]; };
    for(const q of ['at night and also put rejects at the bottom','at and also put rejects at the bottom','pudong at night and also put rejects at the bottom']){ const c=C(q), b=nm(c);
      ok(c.plan.ok&&b.length===1&&/no rejects\/\d+$/.test(b[0])&&!b.some(x=>/^rejected/.test(x))&&!decided(c.plan).length,'as21 "'+q+'": nothing is rejected: one band says "no rejects", the order kept, no band of the others called "rejected"',[b,c.plan.report||c.plan.why]); }
    { const c=C('at night and also put rejects at the bottom'), b=nm(c); ok(/^night · no rejects\/44$/.test(b[0]||''),'as21: the band is titled by the set it holds (night · no rejects)',b); }
    { const k=sh.map((o,i)=>i<5?{...o,kept:true}:o), c=A.chain('rejects last',k,A.context(k)), b=nm(c); ok(c.plan.ok&&b.length===2&&b[1]==='rejected/53','a shoot with keeps and no marks: rejects = the ones not kept (unchanged)',b); }
    for(const q of ['those after 6pm','day 2/those after 6pm','day 2 those after 6pm']){ const c=C(q), v=c.plan.ops.find(o=>o.op==='view');
      ok(c.plan.ok&&v&&v.ids.length===44&&/^after 18:00 = the dark ones \(the camera’s clock is off/.test(c.plan.report),'as32 "'+q+'": the dark ones, the clock said off first (the page titles the band by the first part; a / typed into the line is a space)',c.plan.report||c.plan.why); } }
  { const g=['split by hour','rows by the hour','hourly','group by hour'].map(q=>R(q).plan.ops.map(o=>o.op+':'+(o.by||o.sec||'')).join()); ok(g.every(x=>x==='group:hour'),'mine-20/mine-38: split by hour = a row per clock hour (the canvas\'s by-hour rows), never breaks at hour-long gaps',g); } }
// live-check 3fd998a1 (live91): rows where nothing happened. The page reads the whole line with parse first (askTagQ): only the words for what the photos show may be left over
{ const it=items.map((o,i)=>({...o,stack:i>=20&&i<23?1:i>=23&&i<27?2:null})), U=q=>A.parse(q+' ',A.context(it)).st.unknown;
  ok(JSON.stringify(U('compare the two westin shots'))==='["westin"]','hard-13: "the two westin shots" sends "westin" alone to the image match',U('compare the two westin shots'));
  ok(JSON.stringify(U('neon signs'))==='["neon","signs"]'&&JSON.stringify(U('the neon lit signs'))==='["neon","lit","signs"]'&&!U('the neon ones').length,'mine-12: "neon signs" is one phrase for the image match, as "the neon lit signs"; "the neon ones" is still the colourful measure',[U('neon signs'),U('the neon ones')]);
  for(const q of ['split by hour and inside each hour stack the near duplicates and open the biggest stack','rank by smiles inside each row and put a score chip on every photo so i can see whats in and out','show me the verticals that could be phone wallpapers sharpest first and dim everything else']) ok(!U(q).length,'"'+q.slice(0,50)+'…": no word left for the image match (mine-38, mine-26, mine-33)',U(q));
  ok(JSON.stringify(U('rank all of them by how dramatic the sky is but keep the time order inside each section'))==='["dramatic"]','mine-36: only "dramatic" is left for the image match (the time order inside each section is what rows keep)',U('rank all of them by how dramatic the sky is but keep the time order inside each section'));
  const c=A.chain('split by hour and inside each hour stack the near duplicates and open the biggest stack',it,A.context(it)), O=c.plan.ops, op=k=>O.find(o=>o.op===k), big=op('stack1');
  ok(c.plan.ok&&op('group')&&op('group').by==='hour'&&op('stacks')&&big&&big.v==='open'&&big.ids[0]==='p23'&&!decided(c.plan).length,'mine-38: rows by the hour, the near duplicates stacked, the biggest stack (4) open',[c.plan.report||c.plan.why,O]);
  const r=A.chain('rank by smiles inside each row',it,A.context(it)), o=r.plan.ops.find(x=>x.op==='order'); ok(r.plan.ok&&o&&o.by==='smile'&&!r.plan.ops.some(x=>x.op==='view'&&x.ids.length<it.length),'mine-26: "rank by smiles inside each row" orders, never one photo per row',r.plan.report||r.plan.why);
  const m=A.chain('rank by smiles inside each row and put a score chip on every photo so i can see whats in and out',it,A.context(it)); ok(m.plan.ok&&m.plan.ops.some(x=>x.op==='order'&&x.by==='smile')&&!decided(m.plan).length,'mine-26: the ranking runs (the score chip is the page\'s)',m.plan.report||m.plan.why); }

{ const it=items.slice(0,10).map(o=>({...o,hi:'none'})), c=A.chain('keep the blown ones',it,A.context(it)); ok(!c.plan.ok&&!decided(c.plan).length,'a one-step ask on an empty set still says none (no view stands in)',c.plan.why); }

console.log(bad?`\n${bad} FAILED`:'\nall ok'); process.exit(bad?1:0);
