// node lumina-ask-set.test.mjs: one sentence for a whole shoot (LuminaAsk.set): read, choose, sort the rest, the look
import {createRequire} from 'node:module';
const A=createRequire(import.meta.url)('./lumina-ask.js'), X=A.set; let bad=0;
const ok=(n,c,x)=>{ console.log((c?'ok   ':'FAIL ')+n); if(!c){ bad++; if(x!==undefined) console.log('     ',JSON.stringify(x)); } }, eq=(n,a,b)=>ok(n,JSON.stringify(a)===JSON.stringify(b),{got:a,want:b});
const pick=(t,ks,p)=>{ const s=X.read(t,p); return s&&Object.fromEntries(ks.map(k=>[k,s[k]])); };
// the owner's own words, typos and all (2026-12-14)
const OWN='yeah for me it will be lets pick 10 photos that capture the end to end and put them up top and that includes .... and then for the others separate out into buckets based on focus quality and then apply auto but going from the warm 6600 white blaance and adjusting thigns accordingly to the objects nad settings sightly.';
eq('the owner’s sentence as typed',pick(OWN,['n','cover','must','not','bucket','auto','K','who','keep']),{n:10,cover:true,must:[],not:[],bucket:'focus',auto:true,K:6600,who:'all',keep:false});
eq('with the gap filled',pick(OWN.replace('....','people, a wide opener and two sunset shots'),['n','must','bucket','K']),{n:10,must:[{w:'people',n:1},{w:'wide opener',n:1},{w:'sunset',n:2}],bucket:'focus',K:6600});
eq('any order',pick('auto from 6.2k, buckets by sharpness for the rest, and pick twelve that tell the story of the day with people',['n','cover','must','bucket','K','auto']),{n:12,cover:true,must:[{w:'people',n:1}],bucket:'focus',K:6200,auto:true});
eq('short',pick('best 8 of the whole trip on top, no signs, rest in piles by focus',['n','not','bucket','auto']),{n:8,not:['signs'],bucket:'focus',auto:false});
eq('keep marks them',pick('keep 10 that cover the whole day',['n','keep','bucket','auto']),{n:10,keep:true,bucket:null,auto:false});
eq('a look alone',pick('apply auto starting from a warm 6600 white balance',['n','auto','K','who']),{n:null,auto:true,K:6600,who:'all'});
eq('only the rest gets the look',pick('pick 5 that sum up the day, then auto on the rest',['n','who']),{n:5,who:'rest'});
// not this: the line keeps reading these itself
for(const t of ['best 10','day 2 sky warmer','auto on the dunes','auto the keepers','sharpest first','split by people','group by focus','show 1080 sign','keep the sharp ones','people on top','pick sharpest','cover photo','12','more people','1200 photos']) ok('left to the line: "'+t+'"',X.read(t)===null,X.read(t));
// follow-ups
const P=Object.assign(X.read('pick 10 that tell the whole day with people, buckets by focus, auto from 6600'),{top:['a','b','c','d'],got:{people:3}});
eq('12',pick('12',['n','hold'],P),{n:12,hold:'all'}); eq('make it eight',pick('make it eight',['n','hold'],P),{n:8,hold:'all'});
eq('more people',pick('more people',['must'],P),{must:[{w:'people',n:4}]}); /* one more than the three showing */ eq('no people',pick('no people',['must','not'],P),{must:[],not:['people']});
eq('cooler, and more signs',pick('cooler, and more signs',['K','must'],P),{K:6300,must:[{w:'people',n:1},{w:'signs',n:1}]});
eq('6200',pick('6200',['K','n'],P),{K:6200,n:10}); eq('a bit darker',pick('a bit darker',['ev'],P),{ev:-0.15}); eq('as shot',pick('as shot',['K'],P),{K:null});
eq('swap the third',pick('swap the third',['ban','hold'],P),{ban:['c'],hold:'all'}); eq('swap the last',pick('swap the last',['ban'],P),{ban:['d']});
for(const t of ['keep them','undo','show me the dunes','newest first','these full screen']) ok('not a follow-up: "'+t+'"',X.read(t,P)===null,X.read(t,P));

// a made-up shoot: 60 photos, 6 scenes of 10; people in scene 1 and 4, 24 mm in scene 0, a sunset in scene 5, a burst, missed and soft frames
const I=Array.from({length:60},(_,i)=>{ const r=Math.floor(i/10); return {id:'p'+i,date:new Date(2026,1,8,9+r*2,i%10*3).getTime(),kind:'raw',row:r,faces:r===1||r===4?2:0,people:r===1||r===4,tags:['outdoor',['mountain','crowd','road','food','people','sunset'][r]],fl:r===0?24:50,det:i%10===7?0.2:1,sharp:i%10===7?0.1:i%10===9?0.5:0.5+(i*7%10)/25,focus:i%10===3?'behind':i%10===9?'unknown':'on',stack:i>=20&&i<24?'s1':undefined,lum:0.5}; });
const C=A.context(I), go=(t,p,c)=>{ const s=X.read(t,p); return Object.assign(X.plan(s,I,Object.assign({},C,c)),{s}); }, rows=T=>[...new Set(T.map(id=>I[+id.slice(1)].row))];
{ const R=go('pick 10 that capture the end to end up top, includes people and a wide opener, the rest in buckets by focus');
  eq('ten, in time order',[R.top.length,R.top.every((x,i)=>!i||+x.slice(1)>+R.top[i-1].slice(1))],[10,true]); eq('every scene is in it',rows(R.top).length,6); ok('none missed focus',R.top.every(id=>I[+id.slice(1)].focus!=='behind'),R.top);
  ok('opens on the wide opener',I[+R.top[0].slice(1)].row===0&&R.why[R.top[0]]==='wide opener',R); ok('one per burst at most',R.top.filter(id=>I[+id.slice(1)].stack).length<=1,R.top);
  eq('buckets hold every other photo once',R.bands.slice(1).reduce((a,b)=>a+b.ids.length,0),50); eq('their names',R.bands.map(b=>b.name),['the 10','in focus','a little soft','focus missed','can’t tell']); eq('missed are the missed',R.bands[3].ids.length,6);
  const p=Object.assign({},R.s,{top:R.top,why:R.why,got:R.got}), W=go('swap the third',p); eq('swap changes one photo only',[W.top.length,W.top.filter(x=>!R.top.includes(x)).length,W.top.includes(R.top[2])],[10,1,false]);
  const G=go('12',p); ok('12 keeps the ten',G.top.length===12&&R.top.every(x=>G.top.includes(x)),G.top); const M=go('more people',p); ok('more people: one more, one photo changed',M.got.people===R.got.people+1&&M.top.length===10&&M.top.filter(x=>!R.top.includes(x)).length===1,[R.got,M.got,R.top,M.top]); const E8=go('8',p); ok('8 takes two out',E8.top.length===8&&E8.top.every(x=>R.top.includes(x))&&E8.got.people>=1,E8.top);
  const Z=go('no people',p); ok('and what was not people stays',R.top.filter(id=>!I[+id.slice(1)].people).every(x=>Z.top.includes(x)),Z.top); eq('no people',Z.top.filter(id=>I[+id.slice(1)].people).length,0); }
{ const S=X.read('pick 5 that tell the whole story with a violin and sunset'); eq('only the picture can say: asked of the image match',X.want(S,I,C),['violin']); eq('none seen is said',X.plan(S,I,C).miss,['violin']); const R=X.plan(S,I,Object.assign({},C,{found:{violin:['p33','p31']}})); ok('found: it is in',R.top.includes('p33')||R.top.includes('p31'),R.top); ok('the sunset too',R.top.some(id=>I[+id.slice(1)].row===5)); }
{ const few=I.slice(0,4), S=X.read('pick 10 that cover the whole day'); eq('fewer photos than asked',X.plan(S,few,A.context(few)).top.length,4); const un=I.map(({id,date,kind,row})=>({id,date,kind,row})), R=X.plan(X.read('pick 10 of the whole day, buckets by focus'),un,A.context(un)); eq('nothing measured: can’t tell, not a guess',R.bands.map(b=>b.name),['the 10','can’t tell']); }
{ const S=X.read('auto from 6600'), a={ev:0.2,hl:-50}, L=(f)=>X.look(S,f,a); eq('the base',L({shot:5500}),{ev:0.2,hl:-50,wb:6600}); ok('a warm picture sits a little cooler, a blue one warmer',L({shot:5500,st:{r:.6,b:.4}}).wb<6600&&L({shot:5500,st:{r:.4,b:.6}}).wb>6600);
  ok('within 300 K',[.1,.9].every(r=>Math.abs(L({shot:5200,st:{r,b:1-r}}).wb-6600)<=300)); ok('people move less, and cooler',L({shot:5500,people:true,st:{r:.5,b:.5}}).wb===6500); ok('lamp light is not driven to 6600',L({shot:3000}).wb===3600,L({shot:3000})); }
{ const un=I.map(({focus,...o},i)=>({...o,det:i%20===3?0.02:i%20===8?0.2:1})), R=X.plan(X.read('pick 10 of the whole day, buckets by focus'),un,A.context(un)); eq('not measured yet: the preview’s blur',R.bands.slice(1).map(b=>b.name),['in focus','a little soft','focus missed']); ok('and it says so',/\(from previews\)/.test(R.say)&&!/from previews/.test(go('pick 10 of the whole day, buckets by focus').say),R.say); }
eq('what it heard',X.hear(X.read('pick 10 of the whole day with people, no signs, buckets by focus, auto from 6600')),'10 across the shoot · people · no signs · the rest by focus · auto from 6600 K');
console.log(bad?bad+' FAILED':'all ok'); process.exit(bad?1:0);
