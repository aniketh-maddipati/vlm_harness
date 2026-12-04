// node lumina-views.test.mjs
// The view spec (docs/ask-canvas/VIEWS.md): the checker takes valid views, refuses invalid ones with why, and the nearest valid
// view is always valid; compile is pure (ids, sections, the reply line); the rule table reads the asks that name a view and leaves
// the rest to the line.
import {createRequire} from 'node:module';
const V=createRequire(import.meta.url)('./lumina-views.js');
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
ok('nothing to show: no view, said so',c.empty&&/nothing changed/.test(c.say),c);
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
];
RT.forEach(([q,f])=>{ const s=/^these /.test(q)?(V.fromText(q,{these:['a','b','c']})||{}).spec:sp(q); ok('reads "'+q+'"',!!s&&f(s)&&V.validate(s).ok,s); });
['compare them','side by side','head to head'].forEach(q=>ok('"'+q+'" with nothing chosen asks which',(F(q)||{}).ask==='side by side: which ones?',F(q)));
ok('"group them" asks by what',(F('group them')||{}).choices.join()==='faces,hour,lens',F('group them'));
ok('"make a view" asks which',(F('make a view')||{}).specs.length===3&&F('make a view').specs.every(s=>V.validate(s).ok),F('make a view'));
ok('"compare" with nothing chosen asks which',(F('compare')||{}).ask==='side by side: which ones?'&&F('compare').specs.every(s=>V.validate(s).ok),F('compare'));
['keep the sharpest of each burst','storefronts','by the hour','undo that','slideshow of these','sharpest first','keep these','the bursts','2 per row'].forEach(q=>ok('leaves "'+q+'" to the line',F(q)===null,F(q)));
// follow-ups change the last view
const last={v:1,layout:'compare',order:'sharpness',overlays:['peaks','why']}, FU=q=>(V.fromText(q,{these:[],last})||{}).spec;
ok('follow-up "add histograms too"',(FU('add histograms too')||{}).overlays.includes('histogram'),FU('add histograms too'));
ok('follow-up "now by lens" → clusters by lens',(FU('now by lens')||{}).layout==='clusters'&&FU('now by lens').group==='lens',FU('now by lens'));
ok('follow-up "more" → one more side by side, at most 4',FU('more').n===4&&FU('less').n===3,[FU('more'),FU('less')]);
ok('follow-up "no overlays"',!FU('no overlays').overlays,FU('no overlays'));
ok('follow-up "as a grid"',FU('as a grid').layout==='grid',FU('as a grid'));
ok('follow-up "reverse"',FU('reverse').dir==='asc',FU('reverse'));
ok('follow-ups are valid after nearest',['add histograms too','now by lens','more','no overlays','as a grid','reverse','just 2','one at a time'].every(q=>V.validate(V.nearest(FU(q)).spec).ok));

console.log(bad?bad+' of '+n+' FAILED':'all '+n+' ok'); process.exit(bad?1:0);
