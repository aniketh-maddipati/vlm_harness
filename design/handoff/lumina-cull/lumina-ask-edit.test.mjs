// node lumina-ask-edit.test.mjs
// The ask line over the look (LuminaAsk.surface('edit')): who (this photo unless said) · a region · what, read into the looks the
// photos end with: one `looks` op, so the page writes one undo step.
import {createRequire} from 'node:module';
const P0=createRequire(import.meta.url)('./lumina-ask.js'), A=P0.surface('edit');
let bad=0; const eq=(n,a,b)=>{ const ok=JSON.stringify(a)===JSON.stringify(b); console.log(ok?'ok  ':'FAIL',n); if(!ok){ bad++; console.log(' got ',JSON.stringify(a),'\n want',JSON.stringify(b)); } };

// A made-up shoot: six photos on two days. p2 p3 p4 are one burst; p2 and p3 are kept, so they share one look (lk g1).
// p1 already has contrast +5. The photo open is p2.
const mk=()=>[1,2,3,4,5,6].map(i=>({id:'p'+i,lk:i===2||i===3?'g1':'p'+i,look:i===1?{con:5}:{},wb0:5200,tint0:3,ar:1.5,kept:i<4,row:i<5?0:1,
  stack:i>=2&&i<=4?'g1':undefined,date:new Date(2026,8,i<5?1:2,10,i).getTime(),auto:i===2?{ev:0.4,wb:5350,hl:-20}:undefined}));
const I0=mk(), X0={cursor:{id:'p2',row:0,stack:'g1'},selection:['p1','p2'],clip:null,masks:['subject','sky']};
const cx=x=>A.context(I0,Object.assign({},X0,x||{})), ch=(t,x)=>A.chain(t+' ',I0,cx(x)).plan, looks=p=>(p.ops.find(o=>o.op==='looks')||{set:[]}).set, of=(p,id)=>(looks(p).find(x=>x.id===id)||{}).look;
const rd=t=>A.parse(t+' ',cx()).st.scope.filter(c=>c.k==='ed').map(c=>c.v);

// Pick's and Skim's lines are not changed by the surface
eq('pick: a look word is still pick’s verb',P0.parse('day 2 warmer',P0.context([])).st.verb,{k:'look',key:'temp',dir:1,amount:null});
eq('pick: the look op is as it was',P0.plan(P0.parse('warmer',P0.context(I0)).st,I0).ops[0],{op:'look',ids:['p1','p2','p3','p4','p5','p6'],key:'temp',by:400});
eq('pick: no edit words',P0.parse('shadows up',P0.context([])).st.unknown,['shadows']);
eq('skim: no edit words (warmer is Skim’s own now, over a clip’s look)',P0.surface('skim').parse('shadows ',P0.surface('skim').context([])).st.unknown,['shadows']);
eq('built once',P0.surface('edit'),A);

// reading: relative
eq('a bit warmer',rd('a bit warmer'),[{t:'set',key:'wb',dir:1,amt:0}]);
eq('much more contrast',rd('much more contrast'),[{t:'set',key:'con',dir:1,amt:2}]);
eq('shadows up',rd('shadows up'),[{t:'set',key:'sh',dir:1}]);
eq('highlights down a lot',rd('highlights down a lot'),[{t:'set',key:'hl',dir:-1,amt:2}]);
eq('lift the shadows 15',rd('lift the shadows 15'),[{t:'set',key:'sh',dir:1,by:15}]);
eq('warmer 300',rd('warmer 300'),[{t:'set',key:'wb',dir:1,by:300}]);
eq('contrast by -10',rd('contrast by -10'),[{t:'set',key:'con',dir:-1,by:-10}]);
eq('less noise raises noise reduction',rd('less noise'),[{t:'set',key:'nr',dir:1}]);
eq('more vignette darkens the corners',rd('more vignette'),[{t:'set',key:'vig',dir:-1}]);
// reading: absolute
eq('contrast to 20',rd('contrast to 20'),[{t:'set',key:'con',to:20}]);
eq('exposure +0.3',rd('exposure +0.3'),[{t:'set',key:'ev',to:0.3}]);
eq('temperature 5600k',rd('set the temperature to 5600k'),[{t:'set',key:'wb',to:5600}]);
eq('white balance is two words',rd('white balance 4800'),[{t:'set',key:'wb',to:4800}]);
eq('a minus sign as typed on a Mac',rd('highlights −30'),[{t:'set',key:'hl',to:-30}]);
// reading: regions and commands
eq('a region then what',rd('sky darker and subject brighter and sky punchier'),[{t:'region',r:'sky'},{t:'set',key:'ev',dir:-1},{t:'region',r:'subject'},{t:'set',key:'ev',dir:1},{t:'region',r:'sky'},{t:'set',key:'con',dir:1}]);
eq('people is the main person',rd('people brighter')[0],{t:'region',r:'person-1'});
eq('commands',rd('auto reset copy look paste look crop 4:5 crop square uncrop rotate left same'),[{t:'auto'},{t:'reset'},{t:'copy'},{t:'paste'},{t:'crop',r:'4:5'},{t:'crop',r:'1:1'},{t:'crop',r:'original'},{t:'rot',d:-1},{t:'same'}]);
eq('reset one slider, reset a region',rd('reset contrast reset sky'),[{t:'reset',key:'con'},{t:'reset',r:'sky'}]);
eq('crop 4:5 is not a clock time',A.parse('crop 4:5 ',cx()).st.scope.some(c=>c.k==='time'),false);

// plans: this photo unless said; the looks each photo ends with; what it says back
let p=ch('a bit warmer');
eq('this photo by default',[p.ok,looks(p),p.report],[true,[{id:'p2',look:{wb:5400}}],'temperature 5400 K · 2 photos']); // p2 and p3 share the look
eq('the undo is the page’s own step',p.undo,[{op:'looks',restore:true}]);
eq('relative moves from where it is',of(ch('this photo contrast up',{cursor:{id:'p1',row:0}}),'p1'),{con:17});
eq('absolute sets it',[of(ch('contrast to 20',{cursor:{id:'p1',row:0}}),'p1'),ch('exposure +0.3').report],[{con:20},'exposure +0.30 · 2 photos']);
eq('a value back at its reset leaves the look',of(ch('contrast to 0',{cursor:{id:'p1',row:0}}),'p1'),{});
eq('clamped to the slider’s range',[of(ch('exposure +9'),'p2'),of(ch('sharpening down 500'),'p2')],[{ev:5},{shp:0}]);
eq('sharpening rests at 40',of(ch('sharper'),'p2'),{shp:60});
eq('several in one breath',of(ch('less noise and more vignette, a bit punchier'),'p2'),{nr:20,vig:-20,con:6});
// who
eq('selected',[looks(ch('selected brighter')).map(x=>[x.id,x.look]),ch('selected brighter').report],[[['p1',{con:5,ev:0.3}],['p2',{ev:0.3}]],'selected · exposure +0.30 · 3 photos']);
eq('a relative move that lands apart says each',ch('selected contrast up').report,'selected · contrast +12 each · 3 photos');
eq('kept',looks(ch('kept contrast to 10')).map(x=>x.id),['p1','p2']);
eq('the burst',looks(ch('warmer on the burst')).map(x=>x.id),['p2','p4']);
eq('this scene',looks(ch('this scene shadows up')).map(x=>x.id),['p1','p2','p4']);
eq('day 2',[looks(ch('day 2 cooler')).map(x=>[x.id,x.look.wb]),ch('day 2 cooler').report],[[['p5',4800],['p6',4800]],'day 2 · temperature 4800 K · 2 photos']);
eq('everything',ch('everything tint to 10').n,6);
eq('no selection says so',ch('selected warmer',{selection:null}).why,'no photos are selected: ⇧-click the strip');
eq('a photo on its own has no burst',ch('the burst warmer',{cursor:{id:'p1',row:0}}).why,'this photo is not in a burst');
eq('a day the shoot has not',ch('day 3 warmer').why,'no photos match day 3');
// regions: the page's mask layers, by role
p=ch('sky highlights -20');
eq('the example',[of(p,'p2'),p.report.replace(/ · \d+ photos?$/,'')],[{masks:[{id:'sky',hl:-20}]},'sky · highlights −20']);
eq('one photo says one photo',ch('sky highlights -20',{cursor:{id:'p5',row:1},masks:null}).report,'sky · highlights −20 · 1 photo');
eq('a second word in the same region',of(ch('sky darker and a bit punchier'),'p2'),{masks:[{id:'sky',ev:-0.3,con:6}]});
eq('a layer already there is kept',of(A.chain('sky darker ',mk().map(it=>it.id==='p5'?Object.assign(it,{look:{masks:[{id:'sky',hl:-10,amt:60}]}}):it),cx({cursor:{id:'p5',row:1},masks:null})).plan,'p5'),{masks:[{id:'sky',hl:-10,amt:60,ev:-0.3}]});
eq('a region takes the mask’s sliders only',ch('subject warmer').why,'a region can’t take temperature: it takes exposure, contrast, highlights, shadows, whites, blacks, vibrance, saturation, clarity');
eq('a region this photo has not',ch('background darker').why,'no background found in this photo');
eq('masks not asked for yet: the layer is written by role',of(ch('background darker',{masks:null}),'p2'),{masks:[{id:'background',ev:-0.3}]});
eq('reset a region',of(A.chain('reset sky ',mk().map(it=>it.id==='p5'?Object.assign(it,{look:{ev:1,masks:[{id:'sky',hl:-10}]}}):it),cx({cursor:{id:'p5',row:1}})).plan,'p5'),{ev:1});
// commands
eq('auto is the page’s own',[of(ch('auto'),'p2'),ch('auto').report],[{ev:0.4,wb:5350,hl:-20},'auto · 2 photos']);
eq('auto not measured says so',[ch('auto',{cursor:{id:'p1',row:0}}).why,ch('everything auto').why],['auto has not measured this photo yet: try again in a moment','auto has not measured 4 of these 5 photos yet']);
eq('reset is as shot',of(ch('reset',{cursor:{id:'p1',row:0}}),'p1'),{});
eq('reset one slider',of(A.chain('reset contrast ',mk().map(it=>it.id==='p1'?Object.assign(it,{look:{con:5,ev:1}}):it),cx({cursor:{id:'p1',row:0}})).plan,'p1'),{ev:1});
eq('copy look is an op of its own',ch('copy look',{cursor:{id:'p1',row:0}}),{ok:true,why:'',ops:[{op:'lookCopy',look:{con:5}}],undo:[],n:0,ns:[1],report:'copy look'});
eq('paste keeps the photo’s own crop and turn',of(A.chain('paste look ',mk().map(it=>it.id==='p5'?Object.assign(it,{look:{sat:9,rot:90}}):it),cx({cursor:{id:'p5',row:1},clip:{ev:0.5}})).plan,'p5'),{ev:0.5,rot:90});
eq('paste with nothing copied',ch('paste look').why,'copy a look first: copy look, then paste on the burst');
eq('copy, then paste on others: one plan',looks(ch('copy look, then paste on the burst',{cursor:{id:'p1',row:0,stack:'g1'}})).map(x=>[x.id,x.look]),[['p2',{con:5}],['p4',{con:5}]]);
eq('crop 4:5 on a 3:2 frame',of(ch('crop 4:5'),'p2'),{crop:{x:0.2333,y:0,w:0.5333,h:1,ang:0,ratio:'4:5'}});
eq('crop takes the page’s ratios',[ch('crop 5:7').why,ch('crop').why],['crop takes 1:1, 4:5, 3:2, 16:9 or original','crop takes 1:1, 4:5, 3:2, 16:9 or original']);
eq('rotate',[of(ch('rotate left'),'p2'),of(ch('rotate right, rotate left'),'p2')],[{rot:270},undefined]);

// steps: one plan, one looks op
p=ch('sky highlights down, then subject brighter, then same on the burst');
eq('then … then same on the burst',[p.ok,p.ops.length,looks(p).map(x=>[x.id,x.look]),p.report],[true,1,[['p2',{masks:[{id:'sky',hl:-20},{id:'subject',ev:0.3}]}],['p4',{masks:[{id:'sky',hl:-20},{id:'subject',ev:0.3}]}]],'sky · highlights −20 → subject · exposure +0.30 → the burst · same · 3 photos']);
eq('same does not move a photo twice',of(ch('warmer, then same on selected'),'p2'),{wb:5600});
eq('same reaches the others',of(ch('warmer, then same on selected'),'p1'),{con:5,wb:5600});
eq('a step that says no one works on the photos before',looks(ch('selected brighter, then punchier')).map(x=>x.look),[{con:17,ev:0.3},{ev:0.3,con:12}]);
eq('a later step builds on the one before',of(ch('contrast to 20; contrast up'),'p2'),{con:32});
eq('who first, what after',looks(ch('the burst, then warmer')).map(x=>x.id),['p2','p4']);
eq('the steps the line shows',A.chain('sky darker, then same on the burst ',I0,cx()).steps.map(s=>[s.say,s.n]),[['sky · exposure down',1],['the burst · same',3]]);
eq('same with nothing before',ch('same on the burst').why,'same as what? say a change first: sky darker, then same on the burst');
eq('a step that fails names itself, nothing is planned',[ch('warmer, then subject cooler').why.slice(0,7),ch('warmer, then subject cooler').ops],['step 2:',[]]);

// a word it can't read is named and nothing changes
eq('unknown word',[ch('frobnicate warmer').why,ch('frobnicate warmer').ops],['"frobnicate" is not a word it knows',[]]);
eq('unknown in a later step',ch('warmer, then glorp').why,'step 2: "glorp" is not a word it knows');
eq('a slider with no direction',ch('contrast').why,'contrast how? say up, down, or a number: contrast up, contrast to 20');
eq('who alone',ch('selected').why,'say what to change: warmer, shadows up, contrast to 20, auto, reset');
eq('nothing would change',ch('contrast to 5',{cursor:{id:'p1',row:0}}).why,'nothing changes: contrast +5 is already so');
eq('an empty line plans nothing, quietly',[ch('').ok,ch('').why],[false,'']);
eq('a word still being typed is not yet unknown',[A.chain('warmer conx',I0,cx()).plan.ok,A.chain('warmer conx ',I0,cx()).plan.ok],[true,false]);
// the line's helpers
eq('tab finishes a word',[A.complete('shad',cx()).ghost,A.complete('warmer on the bu',cx()).ghost,A.complete('day',cx()).list],['ows','rst',['day 1','day 2']]);
eq('paint: every word has a kind',A.paint('make the sky a bit darker ',cx()).filter(x=>x.k!=='space').map(x=>x.k),['fill','fill','scope','scope','scope','scope']);
eq('glimpse',A.glimpse(A.parse('sky darker ',cx()).st,I0,cx()),'a region is the mask the Mac finds in each photo, by role · a bit, a lot or a number after the word sets how far · one step: ⌘Z puts every look back');
console.log(bad?'\n'+bad+' failed':'\nall ok'); process.exit(bad?1:0);
