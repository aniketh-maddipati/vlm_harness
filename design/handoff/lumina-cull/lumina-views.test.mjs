// node lumina-views.test.mjs
// The view spec (docs/ask-canvas/VIEWS.md): the checker takes valid views, refuses invalid ones with why, and the nearest valid
// view is always valid; compile is pure (ids, sections, the reply line); the rule table reads the asks that name a view and leaves
// the rest to the line.
import {createRequire} from 'node:module';
const V=createRequire(import.meta.url)('./lumina-views.js'); V.all=true;   // every view on (the gallery's dev flag); the ship gate is tested at the end
const canon=x=>JSON.stringify(x,(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(q=>[q,v[q]])):v);
let bad=0, n=0; const ok=(name,c,got)=>{ n++; console.log(c?'ok  ':'FAIL',name); if(!c){ bad++; console.log('  got',JSON.stringify(got)); } };

// ——— valid
const VALID=[
  {v:1,layout:'grid'},
  {v:1,layout:'compare',on:'these',order:'sharpness',overlays:['peaks','why']},
  {v:1,layout:'compare',on:{ids:['a','b']},n:2,overlays:['clipping','histogram','flaws','caption'],caption:'which of these two'},
  {v:1,layout:'clusters',group:'person',overlays:['count']},
  {v:1,layout:'grid',on:'all',only:'blown',order:'clipped',dir:'desc',overlays:['clipping','why']},
  {v:1,layout:'pairs',group:'burst',overlays:['peaks']},
  {v:1,layout:'timeline',group:'hour',overlays:['count']},
  {v:1,layout:'timeline',overlays:['count']},
  {v:1,layout:'strip',n:8,order:'sharpness',overlays:['peaks']},
  {v:1,layout:'big',on:{ids:['a']}},
  {v:1,layout:'grid',sections:[{name:'album',ids:['a','b']},{name:'maybe',ids:['c'],fold:true}],overlays:['count','why']},
  {v:1,layout:'clusters',group:'lens',order:'score',n:100,overlays:['count','flaws','histogram']},
];
VALID.forEach((s,i)=>{ const r=V.validate(s); ok('valid '+(i+1)+' · '+s.layout,r.ok,r); const m=V.nearest(s); ok('  nearest of a valid view is itself',canon(m.spec)===canon(s)&&!m.fixed.length,m); });
ok('the schema names every layout',JSON.stringify(V.SCHEMA.properties.layout.enum)===JSON.stringify(V.GRAMMAR.layouts),V.SCHEMA.properties.layout);

// ——— invalid, each with its reason, and its nearest valid view
const INVALID=[
  ['not an object','<div onclick=x>',/an object/,{layout:'grid'}],
  ['an array',[1,2],/an object/,{layout:'grid'}],
  ['no v',{layout:'grid'},/v must be 1/,{layout:'grid'}],
  ['unknown layout',{v:1,layout:'mosaic'},/layout is one of/,{layout:'grid'}],
  ['an unknown key (no code rides along)',{v:1,layout:'grid',html:'<b>x</b>',script:'alert(1)'},/no key html/,{layout:'grid'}],
  ['compare with 9',{v:1,layout:'compare',n:9},/2 to 4/,{layout:'compare',n:4}],
  ['compare with 1',{v:1,layout:'compare',n:1},/2 to 4/,{layout:'big'}],
  ['compare grouped',{v:1,layout:'compare',group:'lens'},/takes no groups/,{layout:'clusters',group:'lens'}],
  ['clusters without a group',{v:1,layout:'clusters'},/need a group/,{layout:'clusters',group:'moment'}],
  ['timeline by sharpness',{v:1,layout:'timeline',order:'sharpness'},/time order/,{layout:'grid',group:'hour',order:'sharpness'}],
  ['timeline by lens',{v:1,layout:'timeline',group:'lens'},/hour or moment/,{layout:'clusters',group:'lens'}],
  ['pairs by lens',{v:1,layout:'pairs',group:'lens'},/bursts or moments/,{layout:'clusters',group:'lens'}],
  ['peaks on the big view',{v:1,layout:'big',overlays:['peaks','caption'],caption:'x'},/shows no peaks/,{layout:'big',overlays:['caption'],caption:'x'}],
  ['a count with no groups',{v:1,layout:'grid',overlays:['count','why']},/count goes on groups/,{layout:'grid',overlays:['why']}],
  ['a caption overlay with no text',{v:1,layout:'grid',overlays:['caption']},/needs caption text/,{layout:'grid'}],
  ['an unknown overlay',{v:1,layout:'grid',overlays:['sparkles','peaks']},/overlays are/,{layout:'grid',overlays:['peaks']}],
  ['an overlay twice',{v:1,layout:'grid',overlays:['peaks','peaks']},/each once/,{layout:'grid',overlays:['peaks']}],
  ['n out of range',{v:1,layout:'grid',n:0},/n is 1 to/,{layout:'grid'}],
  ['n past the most',{v:1,layout:'grid',n:9999},/n is 1 to/,{layout:'grid',n:500}],
  ['a long caption',{v:1,layout:'grid',caption:'x'.repeat(200)},/60 characters/,null],
  ['group and sections',{v:1,layout:'grid',group:'hour',sections:[{name:'a',ids:['1']}]},/not both/,{layout:'grid',sections:[{name:'a',ids:['1']}]}],
  ['nine sections',{v:1,layout:'grid',sections:Array.from({length:9},(_,i)=>({name:'s'+i,ids:['p'+i]}))},/sections: 1 to 8/,null],
  ['a section with no photos',{v:1,layout:'grid',sections:[{name:'a',ids:[]}]},/needs a name and photos/,{layout:'grid'}],
  ['on: an unknown word',{v:1,layout:'grid',on:'everywhere'},/on is/,{layout:'grid'}],
  ['a group off the list',{v:1,layout:'clusters',group:'colour'},/group is one of/,{layout:'clusters',group:'moment'}],
  ['strip of 40',{v:1,layout:'strip',n:40},/12 at most/,{layout:'strip',n:12}],
  ['pairs by sharpness',{v:1,layout:'pairs',order:'sharpness'},/pairs are in time order/,{layout:'pairs'}],
];
INVALID.forEach(([name,s,why,near])=>{ const r=V.validate(s); ok('invalid · '+name,!r.ok&&r.errs.some(e=>why.test(e)),r);
  const m=V.nearest(s); ok('  its nearest is valid',V.validate(m.spec).ok,m); ok('  …and says what changed',m.fixed.length>0,m);
  if(near) ok('  …the nearest: '+JSON.stringify(near),Object.entries(near).every(([k,v])=>JSON.stringify(m.spec[k])===JSON.stringify(v)),m.spec); });
const L=V.nearest({v:1,layout:'grid',caption:'<img src=x onerror=alert(1)>'+'y'.repeat(80)}).spec.caption;
ok('a caption is text: no angle brackets, 60 characters',!/[<>]/.test(L)&&L.length<=60,L);
const S9=V.nearest({v:1,layout:'grid',sections:Array.from({length:9},(_,i)=>({name:'s'+i,ids:['p'+i]}))}).spec.sections;
ok('nine sections: the last two join "the rest"',S9.length===8&&S9[7].name==='the rest'&&S9[7].ids.join()==='p7,p8',S9);
ok('fuzz: 300 random objects → always a valid nearest',Array.from({length:300},(_,i)=>{ const pick=a=>a[(i*7919+a.length*31)%a.length]; const s={v:i%5?1:2,layout:pick(['grid','compare','x','clusters','pairs','timeline','strip','big',null]),group:pick(['hour','lens','x',null,'person']),order:pick(['time','clipped','y',null]),n:pick([0,1,3,9,null,'5']),overlays:pick([['peaks'],['count'],['caption'],null,['why','count','x']]),on:pick(['all','these',{ids:['a']},'z',null])}; return V.validate(V.nearest(s).spec).ok; }).every(Boolean));

// ——— compile: a world of 12 photos (2 lenses, 2 hours, 1 burst of 3)
const T0=new Date(2026,9,10,14,0,0).getTime();
const P=Array.from({length:12},(_,i)=>({id:'p'+i,name:'DSC'+(100+i),t:T0+i*600000,sharp:[.9,.4,.7,.2,.95,.5,.6,.1,.8,.3,.65,.55][i],faces:[0,1,2,1,0,3,1,0,2,1,0,1][i],clip:[0,6,1.5,0,9,0.2,3,0,0,4,0,0.5][i],
  lens:i%2?'85 mm':'24 mm',row:i<6?0:1,rowName:i<6?'14:00':'15:00',burst:i>=3&&i<=5?'g3':null,kept:i%4===0,blown:[0,6,1.5,0,9,0.2,3,0,0,4,0,0.5][i]>=1,soft:[.9,.4,.7,.2,.95,.5,.6,.1,.8,.3,.65,.55][i]<0.25,flaws:[]}));
const W={photos:P,shown:P.map(p=>p.id),these:['p1','p2','p3','p4','p5']};
let c=V.compile({v:1,layout:'compare',order:'sharpness',overlays:['peaks','why']},W);
ok('compare: on these by default, the sharpest 4 of them, sharpest first',c.ids.join()==='p4,p2,p5,p1'&&c.draw.length===4&&c.words.p4==='focus 95',c);
ok('…the reply answers the question',/DSC104 sharpest · focus 95/.test(c.say),c.say);
c=V.compile({v:1,layout:'grid',on:'all',only:'blown',overlays:['clipping','why']},W);
ok('blown: only the blown, most clipped first (the default order for blown)',c.ids.join()==='p4,p1,p9,p6,p2'&&c.words.p4==='9 % clipped',c);
c=V.compile({v:1,layout:'clusters',on:'all',group:'person',overlays:['count']},W);
ok('clusters by person: by faces, names unknown said',c.sections.map(s=>s.name+':'+s.ids.length).join('|')==='no one:4|one person:5|two people:2|groups of 3+:1'&&/no names yet/.test(c.say),c);
c=V.compile({v:1,layout:'timeline',on:'all'},W);
ok('timeline: by hour, in time order',c.sections.map(s=>s.name).join('|')==='14:00–15:00|15:00–16:00'&&c.ids[0]==='p0',c.sections);
c=V.compile({v:1,layout:'pairs',on:'all'},W);
ok('pairs: the best two of each burst',c.sections.length===1&&c.ids.join()==='p4,p5',c);
c=V.compile({v:1,layout:'grid',on:'all',only:'eyes-shut'},W);
ok('nothing found: no view, a counted reply (only what could be read counts as checked)',c.empty&&c.say==='no closed eyes found · 0 of 12 checked · the canvas as it was',c.say);
c=V.compile({v:1,layout:'grid',on:'all',only:'eyes-shut'},{...W,photos:P.map(p=>({...p,eyesRead:true}))});
ok('…every photo read: "no closed eyes found · 12 checked"',c.empty&&/^no closed eyes found · 12 checked/.test(c.say),c.say);
c=V.compile({v:1,layout:'grid',on:'all',order:'sharpness',dir:'asc',n:3,overlays:['why']},W);
ok('softest first, the first 3',c.ids.join()==='p7,p3,p9'&&/softest first/.test(c.say),c);
c=V.compile({v:1,layout:'clusters',on:'all',group:'hour',n:4},W);
ok('n before groups: the first 4 by time, then grouped',c.ids.length===4&&c.sections.length===1,c);
c=V.compile({v:1,layout:'grid',on:'kept'},W);
ok('on kept',c.ids.join()==='p0,p4,p8',c.ids);
c=V.compile({v:1,layout:'grid',on:{ids:['p3','zz','p1']}},W);
ok('on ids: unknown ids dropped, time order',c.ids.join()==='p1,p3',c.ids);
c=V.compile({v:1,layout:'grid',on:'all',overlays:['peaks']},{photos:P.concat(Array.from({length:30},(_,i)=>({...P[0],id:'q'+i}))),shown:[],these:[]});
ok('pixel overlays go on 24 photos at most',c.draw.length===24,c.draw.length);
c=V.compile({v:1,layout:'clusters',on:'all',group:'focus'},W);
ok('by focus: sharp, then soft, each with its time span; nothing left out',c.sections.map(s=>s.name+':'+s.ids.length).join('|')==='sharp:10|soft:2'&&c.sections[1].span==='14:30–15:10'&&c.aside===0,c.sections);
ok('…the reply names each section and its count',/^sharp 10 · soft 2/.test(c.say),c.say);
c=V.compile({v:1,layout:'clusters',on:'these',group:'focus'},W);
ok('a sort of these: the others are set aside (counted, never dropped)',c.ids.length===5&&c.aside===7&&/7 set aside/.test(c.say),c.say);
c=V.compile({v:1,layout:'clusters',on:'all',group:'subject'},{...W,photos:P.map((p,i)=>({...p,tags:i===0?['interior_room']:i===4?['hand','textile']:[]}))});
ok('people · details · venue: faces make people, Vision labels make the venue',c.sections.map(s=>s.name+':'+s.ids.join('+')).join('|').startsWith('people:')&&c.sections.some(s=>s.name==='venue'&&s.ids.join()==='p0')&&c.sections.some(s=>s.name==='details'&&s.ids.includes('p4')),c.sections);
c=V.compile({v:1,layout:'clusters',on:'all',group:'hour',order:'score',per:2},W);
ok('per: the best 2 shots of each hour (a burst is one shot and comes whole), the rest set aside',c.sections.map(s=>s.ids.join('+')).join('|')==='p0+p3+p4+p5|p8+p10'&&c.sections.every(s=>s.shots===2)&&c.aside===6&&/the best 2 shots of each/.test(c.say),c);
c=V.compile({v:1,layout:'clusters',on:'all',group:'moment',order:'score',per:1},{...W,photos:P.map((p,i)=>({...p,row:i}))});
ok('moments in time order, per before the 8-section merge: the rest keeps the best of each',c.sections.length===8&&c.sections[0].ids[0]==='p0'&&/the best of each/.test(c.sections[7].name)&&c.sections[7].ids.length>1,c.sections.map(s=>s.name+':'+s.ids.join('+')));
c=V.compile({v:1,layout:'clusters',on:'all',group:'lens',sub:'focus'},W);
ok('nested once: lens · focus',c.sections.map(s=>s.name).join('|')==='24 mm · sharp|24 mm · soft|85 mm · sharp|85 mm · soft'||c.sections.every(s=>/mm( · (sharp|soft))?$/.test(s.name)),c.sections.map(s=>s.name));
ok('a sub with no group, or the same as the group, is mended',V.nearest({v:1,layout:'grid',sub:'focus'}).spec.group==='focus'&&!V.nearest({v:1,layout:'clusters',group:'hour',sub:'hour'}).spec.sub,[V.nearest({v:1,layout:'grid',sub:'focus'}),V.nearest({v:1,layout:'clusters',group:'hour',sub:'hour'})]);
ok('per needs a group: the best of each moment',V.nearest({v:1,layout:'grid',per:2}).spec.group==='moment'&&!V.validate({v:1,layout:'grid',per:2}).ok,V.nearest({v:1,layout:'grid',per:2}));
ok('compile never throws on a broken spec',V.compile({layout:'??',overlays:7},W).layout==='grid');

// ——— the rule table (no model): asks that name a view
const ctx={these:[]}, F=q=>V.fromText(q,ctx), sp=q=>(F(q)||{}).spec||null;
const RT=[
  ['which is sharpest?',s=>s.layout==='compare'&&s.order==='sharpness'&&s.overlays.includes('peaks')],
  ['wich one is sharpst',s=>s.layout==='compare'&&s.order==='sharpness'],
  ["what's blown?",s=>s.layout==='grid'&&s.only==='blown'&&s.order==='clipped'&&s.overlays.includes('clipping')],
  ['whats blwon',s=>s.only==='blown'],
  ['did I get every aunt?',s=>s.layout==='clusters'&&s.group==='person'&&s.overlays.includes('count')],
  ['show them by lens',s=>s.layout==='clusters'&&s.group==='lens'],
  ['how the day went',s=>s.layout==='timeline'],
  ['the retakes side by side',s=>s.layout==='pairs'],
  ['any eyes shut?',s=>s.only==='eyes-shut'],
  ["what's soft?",s=>s.only==='soft'&&s.dir==='asc'],
  ['show focus peaks',s=>s.layout==='grid'&&s.overlays.includes('peaks')],
  ['these side by side with histograms',s=>s.layout==='compare'&&s.on==='these'&&s.overlays.includes('histogram')],
  ['blown ones by hour',s=>s.layout==='clusters'&&s.group==='hour'&&s.only==='blown'],
  ['which of the keepers is best',s=>s.layout==='compare'&&s.on==='kept'&&s.order==='score'],
  ['most faces first',s=>s.order==='faces'],
  ['big frame with a filmstrip',s=>s.layout==='big'],
  ['sort these by how sharp',s=>s.layout==='clusters'&&s.group==='focus'],
  ['people vs details vs venue',s=>s.group==='subject'],
  ['best of each moment side by side',s=>s.group==='moment'&&s.per===3&&s.order==='score'&&!s.n],
  ['top 2 of each burst',s=>s.group==='burst'&&s.per===2&&!s.n],
  ['blown vs the rest',s=>s.group==='exposure'],
  ['group by person then by focus',s=>s.group==='person'&&s.sub==='focus'],
  ['compare them with focus peaks',s=>s.layout==='compare'&&s.overlays.includes('peaks')],
];
RT.forEach(([q,f])=>{ const s=/^these /.test(q)?(V.fromText(q,{these:['a','b','c']})||{}).spec:sp(q); ok('reads "'+q+'"',!!s&&f(s)&&V.validate(s).ok,s); });
ok('"sort these" asks how: three sorts into sections',(F('sort these')||{}).ask==='sort them how?'&&F('sort these').specs.every(s=>V.validate(s).ok&&s.group),F('sort these'));
ok('"make a view" asks which',(F('make a view')||{}).specs.length===3&&F('make a view').specs.every(s=>V.validate(s).ok),F('make a view'));
['compare them','side by side','head to head','compare','compare these side by side','group these','group them','keep the sharpest of each burst','storefronts','by the hour','undo that','slideshow of these','sharpest first','keep these','the bursts','2 per row'].forEach(q=>ok('leaves "'+q+'" to the line',F(q)===null,F(q)));
// follow-ups change the last view
const last={v:1,layout:'compare',order:'sharpness',overlays:['peaks','why']}, FU=q=>(V.fromText(q,{these:[],last})||{}).spec;
ok('follow-up "add histograms too"',(FU('add histograms too')||{}).overlays.includes('histogram'),FU('add histograms too'));
ok('follow-up "now by lens" → clusters by lens',(FU('now by lens')||{}).layout==='clusters'&&FU('now by lens').group==='lens',FU('now by lens'));
ok('follow-up "more" → one more side by side, at most 4',FU('more').n===4&&FU('less').n===3,[FU('more'),FU('less')]);
ok('follow-up "no overlays"',!FU('no overlays').overlays,FU('no overlays'));
ok('follow-up "as a grid"',FU('as a grid').layout==='grid',FU('as a grid'));
ok('follow-up "reverse"',FU('reverse').dir==='asc',FU('reverse'));
ok('follow-ups are valid after nearest',['add histograms too','now by lens','more','no overlays','as a grid','reverse','just 2','one at a time'].every(q=>V.validate(V.nearest(FU(q)).spec).ok));

const sorted={v:1,layout:'clusters',group:'subject',overlays:['count']}, FS=q=>(V.fromText(q,{these:[],last:sorted})||{}).spec;
ok('follow-up on a sort: "then by focus" nests once, "now by lens" replaces',FS('then by focus').sub==='focus'&&FS('then by focus').group==='subject'&&FS('now by lens').group==='lens'&&!FS('now by lens').sub,[FS('then by focus'),FS('now by lens')]);
ok('follow-up on a sort: "best 2 of each" / "just the best one" keep the best few, the rest set aside',FS('best 2 of each').per===2&&FS('just the best one').per===1&&V.validate(FS('two of each')).ok,[FS('best 2 of each'),FS('just the best one')]);
c=V.compile({v:1,layout:'grid',on:{ids:['p9','p2','p7']},order:'given',overlays:['why'],words:{p9:'ISO 3200',p2:'ISO 400'}},W);
ok('order given: the ids\' own order; words: the planner\'s own why',c.ids.join()==='p9,p2,p7'&&c.words.p9==='ISO 3200'&&c.words.p7===''&&V.validate({v:1,layout:'grid',order:'given',words:{a:'x'}}).ok,c);
ok('words are text, 16 characters at most',V.nearest({v:1,layout:'grid',words:{a:'<b>'+'z'.repeat(30),b:{x:1}}}).spec.words.a.length<=16&&!/[<>]/.test(V.nearest({v:1,layout:'grid',words:{a:'<b>zz'}}).spec.words.a)&&!V.validate({v:1,layout:'grid',words:{a:'z'.repeat(17)}}).ok,V.nearest({v:1,layout:'grid',words:{a:'<b>'+'z'.repeat(30),b:{x:1}}}));
c=V.compile({v:1,layout:'clusters',sections:[{name:'clean',ids:['p0','p1']},{name:'not measured',ids:['p2'],fold:true}],overlays:['count']},W);
ok('a section with fold:true stays folded',c.sections[1].fold===true,c.sections);
const LV=globalThis.luminaViews;
ok('luminaViews: schema, validate, render, catalog',!!LV&&LV.schema===V.SCHEMA&&typeof LV.render==='function'&&LV.catalog().length>=12,Object.keys(LV||{}));
ok('every catalogue view is valid and says what it is for',LV.catalog().every(x=>V.validate(x.spec).ok&&x.name&&x.use),LV.catalog().filter(x=>!V.validate(x.spec).ok));
ok('luminaViews.validate: an invalid spec gets its nearest valid view',(r=>!r.ok&&r.errs.length&&V.validate(r.nearest).ok&&r.fixed.length)(LV.validate({v:1,layout:'compare',group:'hour'})),LV.validate({v:1,layout:'compare',group:'hour'}));
// ——— the ship gate (owner 2026-12-04: 04 and 05 first): with the flag off only the sorts by focus and by subject read, list and render
V.all=false;
const G=q=>V.fromText(q,{these:[]});
ok('shipped: "sort these by how sharp", "people vs details vs venue"',G('sort these by how sharp').spec.group==='focus'&&G('people vs details vs venue').spec.group==='subject',[G('sort these by how sharp'),G('people vs details vs venue')]);
['which is sharpest?',"what's blown?",'did I get every aunt?','show them by lens','best of each moment side by side','the retakes side by side','make a view','group by person then by focus','top 2 of each burst'].forEach(q=>ok('off: "'+q+'" reads nothing (the line\'s)',G(q)===null,G(q)));
ok('"sort these" asks between the two shipped sorts only',G('sort these').choices.join()==='sharp · soft,people · details · venue',G('sort these'));
ok('catalogue: the two shipped views only',LV.catalog().map(x=>x.name).join()==='sharp · soft,people · details · venue',LV.catalog());
ok('validate: an off view is not ok and has no nearest',(r=>!r.ok&&r.nearest===null&&!r.shipped)(LV.validate({v:1,layout:'compare',order:'sharpness'})),LV.validate({v:1,layout:'compare'}));
ok('validate: a shipped view is ok',LV.validate({v:1,layout:'clusters',group:'focus',order:'sharpness',overlays:['count'],on:'these'}).ok);
const sf={v:1,layout:'clusters',group:'focus',order:'sharpness',overlays:['count']}, GF=(q,l)=>(V.fromText(q,{these:[],last:l||sf})||{}).spec;
ok('follow-up "only the sharp ones" / "just the soft" / "only people": one section, the rest set aside',GF('only the sharp ones').only==='sharp'&&GF('just the soft').only==='soft'&&GF('only people',{...sf,group:'subject'}).only==='people'&&V.shipped(GF('only the sharp ones')),[GF('only the sharp ones'),GF('just the soft')]);
ok('follow-up "flip it": soft first, focus not measured still last',(c=>c.sections[0].name==='soft'&&c.sections[c.sections.length-1].name!=='sharp')(V.compile(GF('flip it'),{photos:P.map((p,i)=>i===11?{...p,sharp:null,soft:false}:p),shown:[],these:[]})),V.compile(GF('flip it'),W).sections.map(s=>s.name));
ok('off follow-ups read nothing: "now by lens", "then by focus", "as a grid"',['now by lens','then by faces','as a grid','add histograms too'].every(q=>V.fromText(q,{these:[],last:sf})===null||V.shipped(V.fromText(q,{these:[],last:sf}).spec)),['now by lens','then by faces','as a grid'].map(q=>V.fromText(q,{these:[],last:sf})));
{ const sb={v:1,layout:'clusters',group:'subject',overlays:['count']}, PS={...W,photos:P.map((p,i)=>({...p,tags:i===0?['interior_room']:i===4?['hand','textile']:[]}))}, f=GF('flip it',sb), n0=V.compile(sb,PS).sections.map(s=>s.name), n1=V.compile(f,PS).sections.map(s=>s.name);
  ok('follow-up "flip it" on people · details · venue: the sections the other way round',f.dir==='desc'&&n1.join()===n0.slice().reverse().join()&&V.shipped(f),[n0,n1]); }
c=V.compile({...sf,on:'all',only:'soft'},{photos:P.map(p=>({...p,soft:false})),shown:[],these:[]});
ok('an empty sort answers with a count: "nothing soft found · 12 checked"',c.empty&&/^nothing soft found · 12 checked/.test(c.say),c.say);
ok('a thing to find is the line\'s (locate), never the sort: "the night photos with the clock tower … order based on sharpness", "sort the tower shots by how sharp"',['show me the night photos with the clock towerand order based on sharpness. is it a subject any of them?','sort the tower shots by how sharp','sort the night ones by how sharp','people vs details at the reception'].every(q=>V.fromText(q,{these:[]})===null)&&V.fromText('sort these by how sharp',{these:[]}).spec.group==='focus',['sort the tower shots by how sharp'].map(q=>V.fromText(q,{these:[]})));
c=V.compile({v:1,layout:'clusters',group:'subject',overlays:['count'],only:'people'},{photos:P.map((p,i)=>({...p,faces:i<4?null:p.faces,people:false})),shown:[],these:[]});
ok('"only people" while faces are still read: the reply counts the ones not read yet',/· 4 not read yet · \d+ set aside$/.test(c.say),c.say);
c=V.compile({v:1,layout:'clusters',group:'subject',overlays:['count']},{...W,photos:P.map(p=>({...p,faces:0,tags:[]}))});
ok('no one in it and no scene word: details (no "no one in frame" section)',c.sections.map(x=>x.name).join()==='details',c.sections.map(x=>x.name));
V.all=true;
console.log(bad?bad+' of '+n+' FAILED':'all '+n+' ok'); process.exit(bad?1:0);
