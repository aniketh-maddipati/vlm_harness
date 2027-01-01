// node lumina-ask.test.mjs
import {createRequire} from 'node:module';
const A=createRequire(import.meta.url)('./lumina-ask.js');
let bad=0; const eq=(n,a,b)=>{ const ok=JSON.stringify(a)===JSON.stringify(b); console.log(ok?'ok  ':'FAIL',n); if(!ok){ bad++; console.log(' got ',JSON.stringify(a),'\n want',JSON.stringify(b)); } };

// A made-up shoot: 3 days × 6 photos, local times so the test holds in any time zone.
// id 0–5 day 1, 6–11 day 2, 12–17 day 3. Two cameras, two lenses, a stack on day 2, one clip, one phone photo.
const HOURS=[7,9,12,16,19,22];
const mk=(over)=>{ const L=[]; for(let d=0;d<3;d++) for(let i=0;i<6;i++){ const id=d*6+i;
  L.push({id,date:new Date(2026,2,14+d,HOURS[i],5).getTime(),kind:id===17?'video':'raw',body:id===16?'iPhone 15':d===2?'ILCE-7SM3':'ILCE-7M4',lens:i<3?'FE 24-70':'FE 85',
    src:d<2?'CARD A':'CARD B',state:'new',copy:id===3?'bad':'ok',kept:id===0||id===7,row:d,stack:id===8||id===9?'s1':null,sky:i%2===0,people:i===1,sharp:(id*37%100)/100,retake:id===9}); }
  return over?L.map(over):L; };
const P=mk(), C=A.context(P);
const st=t=>A.parse(t,C).st, ids=t=>A.resolve(st(t),P,C).ids, pl=(t,x)=>A.plan(st(t),P,x?Object.assign({},C,x):C);

eq('context: days, cameras, lenses, sources',[C.days,C.bodies,C.lenses,C.sources],[3,['ILCE-7M4','ILCE-7SM3','iPhone 15'],['FE 24-70','FE 85'],['CARD A','CARD B']]);

// phrase → statement
eq('day 2 sky warmer',st('day 2 sky warmer'),{scope:[{k:'day',v:2,not:false},{k:'has',v:'sky',not:false}],verb:{k:'look',key:'temp',dir:1,amount:null},unknown:[]});
eq('word order does not matter',st('warmer sky day 2'),{scope:[{k:'has',v:'sky',not:false},{k:'day',v:2,not:false}],verb:{k:'look',key:'temp',dir:1,amount:null},unknown:[]});
eq('a place after a move verb: put these before 9:05',pl('put these before 9:05').ops,[{op:'move',to:{kind:'before',at:545}}]);
eq('…and a file: drag it after DSC01004',pl('drag it after dsc01004').ops,[{op:'move',to:{kind:'after',file:'dsc01004'}}]);
eq('without a move verb, after 14:00 is still a time',st('day 1 after 14:00').scope.some(c=>c.k==='time'),true);
eq('keep … up top / separate: where they go, never a keep',['keep people up top','keep the sky ones separate','keep people on top sharpest first','keep people together'].map(q=>st(q).verb.k),['show','show','show','show']);
eq('…a keep that chooses stays one',['keep people','keep people and put them on top'].map(q=>st(q).verb.k),['keep','keep']);
eq('scope alone means show',st('day 1').verb,{k:'show'});
eq('filler words are skipped',st('show me only the photos from day 3'),{scope:[{k:'kind',v:'photo',not:false},{k:'day',v:3,not:false}],verb:{k:'show'},unknown:[]});
eq('show never replaces a real verb',st('show day 2 keep').verb,{k:'keep'});
eq('best takes a count',st('best 5 day 1').verb,{k:'best',n:5});
eq('look takes an amount',st('kept brighter 0.5').verb,{k:'look',key:'ev',dir:1,amount:0.5});
eq('not negates the next word',st('day 2 not kept').scope,[{k:'day',v:2,not:false},{k:'keep',v:true,not:true}]);
eq('two-word phrases',st('this row already here').scope,[{k:'where',v:'row',not:false},{k:'state',v:'here',not:false}]);
eq('day2 and commas',st('day2, day3').scope,[{k:'day',v:2,not:false},{k:'day',v:3,not:false}]);
eq('cameras, lenses and sources by name',st('7m4 85 card b').scope,[{k:'body',v:'ILCE-7M4',not:false},{k:'lens',v:'FE 85',not:false},{k:'src',v:'CARD B',not:false}]);
eq('group by',st('day 2 by lens').verb,{k:'group',by:'lens'});
eq('unknown word is kept as unknown',st('day 3 zorbly ').unknown,['zorbly']); /* moody reads as dark since ask-reason (LuminaAsk.SIG) */
eq('a bare number is unknown',st('day 1 7 ').unknown,['7']);
eq('same chip twice is one chip',st('sky sky').scope.length,1);

// statement → photos
eq('day 2',ids('day 2'),[6,7,8,9,10,11]);
eq('day 2 sky',ids('day 2 sky'),[6,8,10]);
eq('same kind is or',ids('day 1 day 3 people'),[1,13]);
eq('not removes',ids('day 2 not sky'),[7,9,11]);
eq('kept',ids('kept'),[0,7]);
eq('morning',ids('morning day 1'),[0,1]);
eq('night wraps midnight',ids('night'),[5,11,17]);
eq('clips / phone / not copied',[ids('clips'),ids('phone'),ids('not copied')],[[17],[16],[3]]);
eq('this row needs the cursor',[ids('this row'),A.resolve(st('this row'),P,Object.assign({},C,{cursor:{row:1}})).ids],[[],[6,7,8,9,10,11]]);
eq('selected',A.resolve(st('selected'),P,Object.assign({},C,{selection:new Set([2,4])})).ids,[2,4]);
eq('running counts per crumb',A.resolve(st('day 2 sky sharp'),P,C).steps.map(s=>[s.text,s.n]),[['day 2',6],['with sky',3],['sharp',2]]);
eq('best 3: most detail, one per stack',ids('best 3 day 2'),[8,10,7]); // sharp: 6 .22 · 7 .59 · 8 .96 · 9 .33 (same stack as 8) · 10 .70 · 11 .07
eq('a measured word nobody measured is reported, not matched',A.resolve(st('sky'),mk(p=>({...p,sky:undefined})),C).missing,['sky']);

// statement → ordinary edits
eq('show is a view',pl('day 2 sky'),{ok:true,why:'',ops:[{op:'view',ids:[6,8,10]}],undo:[{op:'view',restore:true}],n:3,report:'show day 2, with sky · 3 photos'});
eq('keep touches only what is not kept',pl('day 2 keep').ops,[{op:'keep',ids:[6,8,9,10,11]}]);
eq('keep undoes exactly',pl('day 2 keep').undo,[{op:'unkeep',ids:[6,8,9,10,11]}]);
eq('drop',[pl('day 2 drop').ops,pl('day 2 drop').report],[[{op:'unkeep',ids:[7]}],'day 2 · un-keep · 1 photo']);
eq('best keeps',pl('best 3 day 2').ops,[{op:'keep',ids:[8,10]}]);
eq('look: the middle amount by default',pl('day 2 sky warmer'),{ok:true,why:'',ops:[{op:'look',ids:[6,8,10],key:'temp',by:400}],undo:[{op:'look',ids:[6,8,10],key:'temp',by:-400}],n:3,candidates:[200,400,800],report:'day 2, with sky · warmer +400 K · 3 photos'});
eq('look: ↑↓ picks another candidate',pl('day 2 sky cooler',{step:2}).ops[0].by,-800);
eq('look: a typed amount wins',pl('kept darker 0.2').ops,[{op:'look',ids:[0,7],key:'ev',by:-0.2}]);
eq('group, with and without a scope',[pl('by camera').ops,pl('day 2 by lens').ops],[[{op:'group',by:'body'}],[{op:'view',ids:[6,7,8,9,10,11]},{op:'group',by:'lens'}]]);
eq('an unknown word changes nothing',pl('keep camel '),{ok:false,why:'"camel" is not a word it knows',ops:[],undo:[],n:0,report:''});
eq('nothing to do is said',[pl('kept keep').why,pl('day 3 kept drop').why,pl('best day 1').report,pl('by').ok,pl('').why],['already kept','day 3 6 and kept 2 — no photo is both','show day 1 · 6 photos · ranked by focus',true,'']); // owner 2026-12-03: never "by what?": by alone groups by what looks alike
eq('unmeasured word refuses',A.plan(st('sky keep'),mk(p=>({...p,sky:undefined})),C).why,'sky has not been measured for this shoot yet');

// how it read you
eq('glimpse',A.glimpse(st('day 2 sky warmer'),P,C),'day 2 is 15 Mar · sky seen in the photo · warmer moves white balance, solved per photo');
eq('glimpse: best',A.glimpse(st('best 5 day 1'),P,C),'day 1 is 14 Mar · best = most detail, one per stack');

// the statement back as words, and round again
for(const t of ['day 2 sky warmer','day 2 not kept keep','best 5 day 1','kept brighter 0.5','day 3 by lens','clips','by camera','card b 7sm3 drop'])
  eq('round trip · '+t,st(A.phrase(st(t))),st(t));
eq('phrase is the canonical wording',A.phrase(st('show me the pictures from day2, lighter')),'photos day 2 brighter');

// how each word was read, for the line to paint
const pk=t=>A.paint(t,C).filter(x=>x.k!=='space').map(x=>x.s+':'+x.k);
eq('paint: who, what, a joining word',pk('show me the day 2 keep'),A.paint('show me the day 2 keep',C).filter(x=>x.k!=='space').map(x=>x.s+':'+x.k));
eq('paint: day and its number are one who',pk('day 2 keep').slice(0,3),['day:scope','2:scope','keep:verb']);
eq('paint: a finished unknown word, and one still being typed',[pk('zzq ').pop(),pk('day 2 zzq').pop()],['zzq:unknown','zzq:live']);
eq('parse: each word knows the part it went into',(()=>{ const P=A.parse('show the day 2 not kept best 3 ',C); return P.words.map((w,i)=>w+':'+(P.own[i]<0?'-':P.toks[P.own[i]].t+(P.toks[P.own[i]].k||''))).join(' '); })(),'show:verbshow the:- day:scopeday 2:scopeday not:- kept:scopekeep best:verbbest 3:verbbest');
eq('paint: the pieces are the text, spaces kept',A.paint('  day 2,  keep ',C).map(x=>x.s).join(''),'  day 2,  keep ');
eq('paint: punctuation on a word keeps its kind',pk('day 2, keep')[1],'2,:scope');

// autocomplete
const co=t=>A.complete(t,C);
eq('empty line starts with who (offered in the list; no ghost word: the ghost only finishes a word being typed)',[co('').list,co('').ghost],[['day 1','day 2','day 3','photos','clips','raw'],'']);
eq('after who and what, no more who is offered unasked',[co('day 2 keep ').list.filter(w=>/^day \d|^raw$|^photos$/.test(w)),co('day 2 keep d').list.includes('day 1'),co('show ').list.includes('day 1')],[[],true,true]);
eq('ghost finishes the word',[co('day 2 sk').ghost,co('day 2 sk').tail],['y','sk']);
eq('a half-typed word is not an unknown',A.parse('day 2 sk',C).st,{scope:[{k:'day',v:2,not:false}],verb:{k:'show'},unknown:[]});
eq('after who comes what',co('day 2 ').list.slice(0,3),['show','keep','drop']);
eq('after who, a half-typed word finishes as the verb first',[co('day 2 ke').ghost,co('ke').ghost],['ep','pt']);
eq('one verb is enough',co('day 2 keep ').list.some(w=>['drop','warmer','best','show'].includes(w)),false);
eq('used words are not offered again',co('day 2 ').list.includes('day 2'),false);
eq('synonyms complete as typed',co('pic').list,['pictures','picks']);
eq('a part of a name that fits two is not guessed',st('card ').unknown,['card']);
eq('names from the shoot complete',co('ilce-7s').ghost,'m3');
eq('after by: what to group by',co('by ').list,['day','camera','body','lens','source','card']);
eq('by c',co('by c').list,['camera','card','clipping']);
eq('no ghost for a word it cannot finish',co('day 2 zz').ghost,'');
eq('multi-word completes',co('alr').ghost,'eady here');


// what Vision saw: labels, faces, words read in the photo
{ const T=mk(p=>({...p,tags:p.id%3===0?['dog','outdoor']:p.id%3===1?['food','street sign']:['outdoor'],text:p.id===4?['exit','gate 12']:[]})), CT=A.context(T);
  const st2=t=>A.parse(t,CT).st, ids2=t=>A.resolve(st2(t),T,CT).ids;
  eq('context: tags from the shoot',CT.tags,['dog','food','outdoor','street sign']);
  eq('a label finds its photos',ids2('day 1 dog'),[0,3]);
  eq('plural finds the label',st2('dogs').scope,[{k:'tag',v:'dog',not:false}]);
  eq('two-word label',ids2('day 1 street sign'),[1,4]);
  eq('not a label',ids2('day 1 not outdoor'),[1,4]);
  eq('labels of one kind are or',ids2('day 1 dog food'),[0,1,3,4]);
  eq('says finds text in the photo',[ids2('says exit'),ids2('says gate')],[[4],[4]]);
  eq('tag crumb and glimpse',[A.resolve(st2('dog'),T,CT).steps[0].text,A.glimpse(st2('dog says exit'),T,CT)],['dog','dog seen in the photo · “exit” read in the photo · a view, nothing is changed']);
  eq('round trip with tags and text',st2(A.phrase(st2('street sign not dog says exit keep'))),st2('street sign not dog says exit keep'));
  eq('labels autocomplete',[A.complete('stre',CT).ghost,A.complete('day 1 do',CT).list],['et sign',['dog']]);
  eq('without tags a label is an unknown word',[st('dog ').unknown,pl('dog keep').why],[['dog'],'"dog" is not a word it knows']);
  eq('untagged shoot: text refuses',A.plan(st('says exit keep'),P,C).why,'text in the photos has not been measured for this shoot yet');
  eq('partly tagged: untagged photos do not match',A.resolve(st2('dog'),T.map(p=>p.id<3?{...p,tags:undefined}:p),CT).ids.includes(0),false); }

// what the fresh-shoot run found (2026-11-30): or across kinds, an empty day, the clock behind morning / night
{ const T=mk(p=>({...p,tags:p.id===2?['food']:[],date:p.id>=6&&p.id<12?p.date+2*864e5:p.date})), CT=A.context(T); // day 2 empty: the middle six moved two days on
  const st2=t=>A.parse(t,CT).st, ids2=t=>A.resolve(st2(t),T,CT).ids;
  eq('or joins two kinds',ids2('people or food'),[1,2,7,13]);
  eq('or with a scope before it',ids2('day 1 people or food'),[1,2]);
  eq('without or, two kinds are and',ids2('people food'),[]);
  eq('or is written back',[A.phrase(st2('people or food')),A.resolve(st2('people or food'),T,CT).steps.map(s=>s.text)],['people or food',['with people','or food']]);
  eq('or round trip',st2(A.phrase(st2('day 1 people or not kept'))),st2('day 1 people or not kept'));
  eq('a dangling or is skipped',st2('people or').scope,[{k:'has',v:'people',not:false}]);
  eq('an empty day says so',A.plan(st2('day 2 people'),T,CT).why,'day 2 is 15 Mar: no photos that day');
  eq('a day past the end says so',A.plan(st2('day 9'),T,CT).why,'the shoot has 4 days');
  eq('empty days are not offered',A.complete('day',CT).list.filter(w=>/^day \d/.test(w)),['day 1','day 3','day 4']);
  eq('morning and night say their hours',A.glimpse(st2('night people'),T,CT),'night = 21:00–05:00 by the camera’s clock · people = a face or a person seen · a view, nothing is changed'); }

// arranging the result on the canvas: rank, focus marks, similar rows, pick one, lock (the owner's own sentence first)
{ const OWN="just give me rank by focus and if its show me whats in or out for each and you can tiebreak, then group the ones with similar subjects so i can just pick one and toss the rest. lock rows";
  const so=st(OWN);
  eq('the owner\'s sentence reads whole',[so.unknown,so.verb,so.arr],[[],{k:'group',by:'similar'},{orderBy:'sharp',tie:true,mark:'focus',mode:'pickOne',lock:true}]);
  eq('…and plans as ordinary canvas ops',pl(OWN).ops,[{op:'group',by:'similar'},{op:'order',by:'sharp',dir:'desc'},{op:'mark',what:'focus'},{op:'mode',v:'pickOne'},{op:'lock',v:true}]);
  eq('…undone in one step, canvas first',pl(OWN).undo,[{op:'order',restore:true},{op:'mark',what:null},{op:'mode',v:null},{op:'lock',v:false},{op:'group',restore:true}]);
  eq('…reported',pl(OWN).report,'by similar · ranked by focus, ties by time · focus marks · pick one per row · decided rows locked');
  eq('…in its canonical wording, and round again',[A.phrase(so),st(A.phrase(so))],['by similar rank by focus tiebreak in or out pick one lock rows',so]);
  eq('rank alone ranks by focus (never asks what by)',pl('rank').ops.some(o=>o.op==='order'&&o.by==='sharp'),true);
  eq('sharpest first',st('day 2 sharpest first').arr,{orderBy:'sharp'});
  eq('a scope with a rank is a view plus the order',pl('day 2 rank by focus').ops,[{op:'view',ids:[6,7,8,9,10,11]},{op:'order',by:'sharp',dir:'desc'}]);
  eq('canvas words alone, no scope: no view op',pl('in or out').ops,[{op:'mark',what:'focus'}]);
  eq('similar alone groups',st('similar').verb,{k:'group',by:'similar'});
  eq('keep with a lock',pl('day 2 keep lock').ops,[{op:'keep',ids:[6,8,9,10,11]},{op:'lock',v:true}]);
  eq('unlock',pl('unlock').ops,[{op:'lock',v:false}]);
  eq('after rank by: focus or time',co('rank by ').list,['focus','time']);
  eq('canvas words complete after who',co('day 2 pi').list.includes('pick one'),true);
  eq('glimpse names each step',A.glimpse(so,P,C),'similar = rows of photos that look alike · a view, nothing is changed · rank = most detail first, a tie goes to the earlier frame · in or out = where each photo is sharp · pick one: ⏎ keeps the photo and sets the rest of its row aside · lock: rows with every photo decided stop taking keys');
  eq('every canvas step is a crumb, in order',A.arrSteps(so),['rank by focus','ties by time','in or out','pick one','lock rows']);
  eq('no canvas steps, no crumbs',A.arrSteps(st('day 2 keep')),[]);
  eq('old statements carry no arr',Object.keys(st('day 2 sky warmer')),['scope','verb','unknown']); }

// what the SD card run found (2026-11-30): filler, best beside alike rows, row by row, the clock
{ eq('filler is skipped, shots are photos',[st('night shots, grouped').unknown,st('walk me through row by row and hide anything blurry').scope],[[],[{k:'is',v:'soft',not:true}]]);
  eq('row by row is not this row',st('row by row').scope,[]);
  eq('best 10 keeps its verb beside alike rows',[st('best 10 no two alike').verb,st('best 10 no two alike').arr],[{k:'best',n:10},{groupBy:'similar'}]);
  eq('…either order',[st('by similar best 3').verb,st('by similar best 3').arr],[{k:'best',n:3},{groupBy:'similar'}]);
  eq('…plans keep, then the rows',pl('best 3 day 2 no two alike').ops,[{op:'keep',ids:[8,10]},{op:'group',by:'similar'}]);
  eq('…crumbs and words',[A.arrSteps(st('best 3 no two alike')),A.phrase(st('best 3 no two alike'))],[['by similar'],'best 3 by similar']);
  eq('no two alike alone groups',st('no two alike').verb,{k:'group',by:'similar'});
  eq('a lone group stays the verb',st('day 2 by lens').verb,{k:'group',by:'lens'});
  // a night shoot whose clock reads morning: dark photos at 09:00–10:00
  const N=Array.from({length:10},(_,i)=>({id:i,date:new Date(2026,10,29,9+(i>6?1:0),i*5).getTime(),kind:'raw',lum:i<8?0.05:0.4})), CN=A.context(N);
  eq('dark and bright read how bright a photo is',[A.resolve(A.parse('dark',CN).st,N,CN).ids.length,A.resolve(A.parse('bright',CN).st,N,CN).ids.length],[8,2]);
  eq('the clock looks off',A.clockOff(N),'09:00–11:00');
  eq('night with an off clock finds the dark photos',[A.resolve(A.parse('night',CN).st,N,CN).ids.length,A.glimpse(A.parse('night',CN).st,N,CN)],[8,'night = dark photos or a night sky: the camera’s clock reads 09:00–11:00 on dark photos, so it is off · a view, nothing is changed']);
  eq('…and the glimpse too',A.glimpse(A.parse('morning',CN).st,N,CN),'morning = 05:00–11:00 by the camera’s clock · most dark photos are at 09:00–11:00: the clock may be off, try dark · a view, nothing is changed');
  eq('dark is a crumb by name',A.resolve(A.parse('dark',CN).st,N,CN).steps[0].text,'dark');
  eq('a grouping of nothing says why',A.plan(A.parse('evening by similar',CN).st,N,CN).ok,false);
  eq('a clock that agrees says nothing',A.clockOff(N.map(p=>({...p,date:p.date+12*36e5}))),null);
  eq('no brightness measured: no guess',A.clockOff(P),null); }

// the SD card's second run (2026-12-01): tiebreak by time, toss, scene words, bursts the canvas found
{ const T=[{id:0,tags:['cityscape','night sky','skyscraper']},{id:1,tags:['storefront','sign','people']},{id:2,tags:['street sign','road']},{id:3,tags:['building']}].map(p=>({...p,date:new Date(2026,10,29,21).getTime(),kind:'raw',sharp:0.2+p.id/10})), CT=A.context(T);
  const s2=t=>A.parse(t,CT).st, i2=t=>A.resolve(s2(t),T,CT).ids;
  eq('tiebreak by time leaves nothing unknown',[st('rank by focus, tiebreak by time').unknown,st('rank by focus, tiebreak by time').arr],[[],{orderBy:'sharp',tie:true}]);
  eq('toss reads as not',st('people sharpest first, toss the soft ones').scope,[{k:'has',v:'people',not:false},{k:'is',v:'soft',not:true}]);
  eq('…toss the rest is still pick one',st('pick one and toss the rest').arr,{mode:'pickOne'});
  eq('skyline means the cityscape labels the shoot has',[s2('skyline').unknown,i2('skyline')],[[],[0]]);
  eq('city at night',[s2('city at night').unknown,i2('city')],[[],[0,3]]);
  eq('signs: sign, street sign, storefront',i2('signs'),[1,2]);
  eq('…as or chips that toss together',i2('toss the signs'),[0,3]);
  eq('a scene word with no label in the shoot is unknown',s2('mountains ').unknown,['mountains']);
  const B=[{id:0,sharp:.3,alike:'a'},{id:1,sharp:.8,alike:'a'},{id:2,sharp:.5,alike:'b'},{id:3,sharp:.4,alike:'b',stack:'s'},{id:4,sharp:.9}].map(p=>({...p,kind:'raw'})), CB=A.context(B);
  eq('each burst follows the canvas rows that look alike',A.resolve(A.parse('best of each burst',CB).st,B,CB).ids,[1,2]);
  // best of each stack = the stacks only (live-check 2026-12-04: 33 kept = 23 covers + 10 singles): the page sends alike only while Sort is grouped by it
  { const T=(i,o)=>({id:i,kind:'raw',row:0,date:Date.UTC(2026,4,19,20,i),sharp:(i*37%100)/100,...o}), S=[T(0,{stack:'g0'}),T(1,{stack:'g0'}),T(2,{stack:'g2'}),T(3,{stack:'g2'}),T(4),T(5),T(6)], CS=A.context(S), ps=(t,X,CX)=>A.plan(A.parse(t,CX||CS).st,X||S,CX||CS);
    eq('best of each stack keeps one per stack, no single',ps('best of each stack').ops,[{op:'keep',ids:[1,2]}]);
    const H=S.map(it=>it.id===2?{...it,rmd:true}:it), CH=A.context(H);
    eq('…a stack set aside by hand (R) stays so',ps('best of each stack',H,CH).ops,[{op:'keep',ids:[1]}]);
    eq('biggest first is an order, not the first photo',[A.parse('bursts only biggest first best one each',CS).st.arr.edge,A.parse('biggest stacks first',CS).st.arr],[undefined,undefined]);
    eq('…the first 5 is still an edge',A.parse('the first 5',CS).st.arr.edge,{end:'first',n:5});
    eq('the edge cut the bursts away: said so, never "none is in a burst"',[ps('best of each burst last photo').why,ps('best of each burst',S.slice(4),A.context(S.slice(4))).why],['the last photo is not in a burst · 4 of these 7 are','none of these 3 photos is in a burst']); }
  eq('signs and storefronts is a list: either one',i2('signs and storefronts'),[1,2]);
  eq('…and toss covers the whole list',i2('toss the signs and storefronts'),[0,3]);
  eq('…but people and sky still means both',s2('people and cityscape').scope.map(c=>!!c.or),[false,false,true]);
  eq('bursts missing from what the scope found say so',A.plan(s2('signs, best of each burst'),T,CT).why,'none of these 2 photos is in a burst'); }

// more words from the SD card (2026-11-30): but, it, except, read, sharpest, each burst
{ eq('but, it, except',[st('people but not blurry').scope,st('day 1 except kept').scope],[[{k:'has',v:'people',not:false},{k:'is',v:'soft',not:true}],[{k:'day',v:1,not:false},{k:'keep',v:true,not:true}]]);
  eq('sharpest of each burst keeps one per stack',[st('keep the sharpest of each burst').unknown,ids('keep the sharpest of each burst')],[[],[8]]); // stack s1 = 8 (.96) and 9 (.33)
  eq('…plans a keep',pl('keep the sharpest of each burst').ops,[{op:'keep',ids:[8]}]);
  eq('…round trip',st(A.phrase(st('sharpest of each burst'))),st('sharpest of each burst'));
  eq('sharpest alone ranks everything, best first (it keeps nothing)',[st('sharpest').verb,st('sharpest').arr],[{k:'show'},{orderBy:'sharp'}]);
  const T=mk(p=>({...p,tags:[],text:p.id===4?['exit']:[]})), CT=A.context(T);
  eq('read = photos with words in them',A.resolve(A.parse('signs i can read',CT).st,T,CT).ids,[4]);
  eq('read on an untagged shoot says so',pl('read').why,'text in the photos has not been measured for this shoot yet'); }

// names read on signs (2026-12-01): Vision's accurate text on the SD card read "goodfellas" as "ooddfellas" and "ooddielas"
{ const T=[{id:0,text:['ooddfellas','italian','restaurant']},{id:1,text:['ooddielas','italian','restaurant']},{id:2,text:['the','westin','bund','center','shanghai']},{id:3,text:['shanghai','the','bun']},{id:4,text:['dftllas']},{id:5,text:[]}].map(p=>({...p,kind:'raw',sharp:p.id/10})), CT=A.context(T);
  const s2=t=>A.parse(t,CT).st, i2=t=>A.resolve(s2(t),T,CT).ids;
  eq('a name on a sign is a word read in the photo',[s2('goodfellas').scope,i2('goodfellas')],[[{k:'text',v:'goodfellas',not:false}],[0,1]]);
  eq('…exact words too, and a word inside a longer one',[i2('westin'),i2('italian restaurant')],[[2],[0,1]]);
  eq('…a near word is not a different one (bund is not bun)',i2('bund'),[2]);
  eq('…a word read nowhere is still unknown',s2('sushi ').unknown,['sushi']);
  eq('…and toss works on it',i2('toss goodfellas'),[2,3,4,5]);
  const W=[{id:0,text:['goddfellas']},{id:1,text:['coddíelas']},{id:2,text:['cold','beer']},{id:3,text:['goldfish']}].map(p=>({...p,kind:'raw'})), CW=A.context(W);
  eq('…one sign read two ways in two frames (what the app read): both, accents folded',A.resolve(A.parse('goodfellas',CW).st,W,CW).ids,[0,1]);
  eq('…the second way alone is not close enough',A.resolve({scope:[{k:'text',v:'goodfellas',not:false}],verb:{k:'show'},unknown:[]},W.slice(1),A.context(W.slice(1))).ids,[]);
  eq('the sharpest westin is one; the best ones is not',[s2('keep the sharpest westin').verb,s2('keep the best ones').verb,s2('keep the best 3').verb,s2('keep the sharpest goodfellas').verb,s2('keep the best shots').verb],[{k:'best',n:1},{k:'show'},{k:'best',n:3},{k:'best',n:1},{k:'show'}]);
  { const U=[{id:0,people:true,text:[]},{id:1,people:false,text:['the','bund']},{id:2,people:true,text:[]}].map(p=>({...p,kind:'raw'})), CU=A.context(U);
    eq('no photo is both says what each part finds',A.plan(A.parse('people on the bund',CU).st,U,CU).why,'with people 2 and says “bund” 1 — no photo is both'); }
  eq('a list of things seen is either, a word of its own is not',s2('signs and people').scope.map(c=>!!c.or),[false]);
  eq('best one is best 1',s2('goodfellas, keep the best one').verb,{k:'best',n:1});
  eq('…but the best one of each burst is one per burst',[s2('keep the best one of each burst').verb,s2('keep the best one of each burst').arr],[{k:'best',n:null},{each:true}]);
  const O=[{id:0,tall:true},{id:1,tall:false},{id:2}].map(p=>({...p,kind:'raw'})), CO=A.context(O);
  eq('vertical, portrait, horizontal, landscape',['vertical','portrait shots','horizontal','landscape'].map(t=>A.resolve(A.parse(t,CO).st,O,CO).ids),[[0],[0],[1],[1]]);
  eq('…and an unmeasured shape says so',A.plan(A.parse('vertical',CT).st,T,CT).why,'tall has not been measured for this shoot yet');
  eq('four-word phrases: pick one per row',[s2('pick one per row').unknown,s2('pick one per row').arr],[[],{mode:'pickOne'}]); }

// times, first and last, keep N, everything but (2026-12-01)
{ const T=[...Array(10)].map((_,i)=>({id:i,date:new Date(2026,10,29,9,i*5).getTime(),kind:'raw',tags:i<4?['cityscape']:['lamppost']})), CT=A.context(T);
  const s2=t=>A.parse(t,CT).st, i2=t=>A.resolve(s2(t),T,CT).ids;
  eq('before, after, between, from … to: by the clock: before and after leave the minute out, between keeps both ends',[i2('before 9:10'),i2('after 9:40'),i2('between 9:20 and 9:30'),i2('from 9:20 to 9:30'),i2('after 9pm')],[[0,1],[9],[4,5,6],[4,5,6],[]]);
  eq('…and read back as said',['after 9:40','between 9:20 and 9:30','before 9:10'].map(t=>A.phrase(s2(t))),['after 9:40','between 9:20 and 9:30','before 9:10']);
  eq('a time on a photo with no date says so',A.plan(s2('after 9:40'),[{id:0,kind:'raw'}],A.context([{id:0,kind:'raw'}])).why,'date has not been measured for this shoot yet');
  eq('the first, the first 3, the last few',[i2('the first photo'),i2('the first 3'),i2('the last few')],[[0],[0,1,2],[7,8,9]]);
  eq('…a bare first is a view',A.plan(s2('the last 2'),T,CT).ops,[{op:'view',ids:[8,9]}]);
  eq('…and sharpest first is still a ranking',[s2('sharpest first').arr,s2('sharpest first').unknown],[{orderBy:'sharp'},[]]);
  eq('keep 2 of the skyline is the best 2',s2('keep 2 of the skyline').verb,{k:'best',n:2});
  eq('everything but the skyline',i2('everything but the skyline'),[4,5,6,7,8,9]);
  eq('lamp post, street lights',[s2('lamp post').unknown,i2('lamp posts'),i2('street lights')],[[],[4,5,6,7,8,9],[4,5,6,7,8,9]]); }

// newest first, questions, reset, per burst, around a time (2026-12-01)
{ const T=[...Array(12)].map((_,i)=>({id:i,date:new Date(2026,10,29,9,i*5).getTime(),kind:'raw',kept:i<3,sharp:i/12,stack:i<4?'a':null})), CT=A.context(T);
  const s2=t=>A.parse(t,CT).st, i2=t=>A.resolve(s2(t),T,CT).ids, p2=t=>A.plan(s2(t),T,CT);
  eq('newest first ranks by time, latest first',[p2('newest first').ops,p2('oldest first').ops,A.phrase(s2('newest first'))],[[{op:'order',by:'time',dir:'desc'}],[{op:'order',by:'time',dir:'asc'}],'rank by newest']);
  eq('a question about keeps shows them, it never keeps',['what did i keep','which ones did i keep','how many did i keep','what have i kept'].map(t=>[s2(t).verb,i2(t)]),[[{k:'show'},[0,1,2]],[{k:'show'},[0,1,2]],[{k:'show'},[0,1,2]],[{k:'show'},[0,1,2]]]);
  eq('how many are sharp is a view',[s2('how many are sharp').verb,i2('how many are sharp')],[{k:'show'},[7,8,9,10,11]]);
  eq('reset, clear and show all are everything',['reset','clear','show all'].map(t=>i2(t).length),[12,12,12]);
  eq('per burst is each burst',s2('the sharpest per burst').arr,{each:true});
  eq('around 9:30, 9:30ish, at 9:30: ten minutes either side',[i2('around 9:30'),i2('9:30ish'),i2('at 9:30'),A.phrase(s2('9:30ish'))],[[4,5,6,7,8],[4,5,6,7,8],[4,5,6,7,8],'around 9:30']);
  eq('the 9:20 row is the time, not this row',[s2('the 9:20 row').scope.map(c=>c.k),i2('the 9:20 row')],[['time'],[2,3,4,5,6]]);
  eq('a bare number is not a time',s2('best 3').verb,{k:'best',n:3});
  eq('newest first is its own chip',A.arrSteps(s2('newest first')),['newest first']);
  { const U=T.map(p=>({...p,kept:false})), CU=A.context(U); eq('what did i keep, with nothing kept',A.plan(A.parse('what did i keep',CU).st,U,CU).why,'nothing kept yet'); } }

// quality words (2026-12-01): judge() is LookSignalQuery's verdicts in the page, the line and the canvas's tile words share it
{ const F=(o)=>Object.assign({sharp:0.6,high:0,exposure:0,blue:0,warmth:0,colour:0},o), S=(o)=>Object.assign({kind:'subject',id:'subject',area:0.1,sharp:0.8,peak:0.3},o);
  const G=[
    {frame:F({high:0.005}),things:[S({}),{kind:'sky',id:'sky',area:0.2,sharp:0.2,blue:0.6,high:0,exposure:0}]},            // in focus, nothing blown, blue sky
    {frame:F({high:0.05,blown:{there:0.01,rebuild:0.03,gone:0.01}}),things:[S({peak:0.01,sharp:0.5})]},                               // focus behind, rebuild
    {frame:F({high:0.05}),things:[{kind:'face',id:'face-1',area:0.01,sharp:0.7,eyes:0.1}]},                                  // no subject, white but no RAW read, eyes shut
    {frame:F({high:0.05,blown:{there:0.04,rebuild:0.01,gone:0}}),things:[S({area:0.02})]},                                   // subject too small, all there
    {frame:F({high:0.05,blown:{there:0,rebuild:0.02,gone:0.03}}),things:[S({}),{kind:'sky',id:'sky',area:0.3,high:0.6,sharp:0.1}]}, // gone, white sky
    {frame:{sharp:0.5,high:0}}];                                                                                            // an older measure: no colour
  const J=G.map(A.judge);
  eq('judge: focus on / behind / can\'t tell (no subject of size)',J.map(j=>j.focus),['on','behind',null,null,'on',null]);
  eq('judge: a subject that is sharp itself is never focus missed (a lake at 0.85, 2026-12-14)',A.judge({frame:F({}),things:[S({peak:0.01,sharp:0.85})]}).focus,'on');
  eq('judge: highlights none / rebuild / no RAW read / there / gone',J.map(j=>j.hi),['none','rebuild',null,'there','gone','none']);
  eq('judge: sky blue / none / white, and null on a measure without colour',J.map(j=>j.sky),['blue','none','none','none','white',null]);
  eq('judge: eyes shut only with a face',J.map(j=>j.shut),[null,null,true,null,null,null]);
  eq('judge: nothing to judge',[A.judge(null),A.judge({}),A.judge({frame:null})],[null,null,null]);
  eq('tile words come from the same verdicts',J.map(j=>A.judgeWords(j).map(w=>w.t)),[['in focus'],['focus missed','blown, fixable'],['sharp','eyes shut'],['sharp','blown, fixable'],['in focus','blown'],['sharp']]);
  const T=J.map((j,id)=>({id,kind:'raw',sig:true,focus:j.focus,hi:j.hi,skyV:j.sky,shut:j.shut,subSharp:j.s,sky:j.sky!=null&&j.sky!=='none',text:id<2?['bund']:[],sharp:0.5})), CT=A.context(T);
  const s2=t=>A.parse(t,CT).st, i2=t=>A.resolve(s2(t),T,CT).ids, p2=t=>A.plan(s2(t),T,CT);
  eq('in focus, focus missed: a photo that can\'t tell is neither',[i2('in focus'),i2('focus missed'),i2('not in focus')],[[0,4],[1],[1]]);
  eq('blown, fixable, gone, not blown: white with no RAW read is none of them',[i2('blown'),i2('fixable'),i2('gone'),i2('not blown'),i2('blown but fixable')],[[1,3,4],[1,3],[4],[0,5],[1,3]]);
  eq('blue sky, grey sky, skies that aren\'t blue: no sky can\'t say',[i2('blue sky'),i2('white sky'),i2('skies that aren\'t blue')],[[0],[4],[4]]);
  eq('eyes shut',[i2('eyes shut'),i2('eyes open')],[[2],[]]);
  eq('the words read back',['in focus','focus missed','blown','fixable','blue sky','eyes shut'].map(t=>A.phrase(s2(t))),['in focus','focus missed','blown','fixable','blue sky','eyes shut']);
  eq('best bund, if none in focus say so: the bund, best first',[s2('best bund, if none in focus say so').unknown,p2('best bund, if none in focus say so').report],[[],'show says “bund”, in focus · 1 photo · ranked by focus']);
  { const U=T.map(p=>p.id===0?{...p,focus:'behind'}:p), CU=A.context(U);
    eq('…and when none is: it says so, with what can\'t tell, never a fallback',A.plan(A.parse('best bund, if none in focus say so',CU).st,U,CU),{ok:false,why:'none in focus of the 2 says “bund”',ops:[],undo:[],n:0,report:''});
    eq('…none in focus at all, with the ones that can\'t tell counted',A.plan(A.parse('in focus',CU).st,U.filter(p=>p.focus!=='on'),A.context(U.filter(p=>p.focus!=='on'))).why,'none in focus · 3 can’t tell (no subject of size)'); }
  eq('best 3 not blown',[s2('best 3 not blown').verb,i2('best 3 not blown')],[{k:'best',n:3},[0,5]]);
  eq('a shoot not yet measured says so',A.plan(A.parse('in focus',A.context([{id:0,kind:'raw'}])).st,[{id:0,kind:'raw'}],A.context([{id:0,kind:'raw'}])).why,'focus and exposure has not been measured for this shoot yet');
  eq('soft is hedged once the Mac has measured',A.glimpse(s2('soft'),T,CT).includes('soft is a guess'),true); }

// steps in a row (chain), what to do next (next), the nearest word (suggest)
{ const G=[...Array(10).keys()].map(id=>({id,kind:'raw',date:new Date(2026,2,14,9,id).getTime(),sharp:id/10,kept:id===9||id===1,stack:null,text:id<4?['goodfellas']:[],tags:id>6?['tower','sky']:['street'],body:id<5?'A':'B'})), CG=A.context(G), ch=t=>A.chain(t,G,CG);
  eq('clauses: then, and then, ; and a comma before a verb; a comma inside a statement stays',['a, then b','a and then b; c','goodfellas, keep the best 2, drop the rest','best bund, if none in focus say so'].map(A.clauses),[['a','b'],['a','b','c'],['goodfellas','keep the best 2','drop the rest'],['best bund, if none in focus say so']]);
  const E=ch('put the goodfellas ones in a row, then sharpest first, then clear the rest');
  eq('the owner\'s chain: one chip per step',E.steps.map(x=>x.say),['says “goodfellas” · one row','rank by focus','the rest · un-keep']);
  eq('…one plan: the view, one row, ranked, the kept photo outside it un-kept',E.plan.ops,[{op:'view',ids:[0,1,2,3]},{op:'group',by:'none'},{op:'order',by:'sharp',dir:'desc'},{op:'unkeep',ids:[9]}]);
  eq('…undone in one step',E.plan.undo,[{op:'order',restore:true},{op:'group',restore:true},{op:'view',restore:true},{op:'keep',ids:[9]}]);
  eq('the rest of the best 2 is the other goodfellas, not the shoot',ch('goodfellas, keep the best 2, drop the rest').plan.ops,[{op:'keep',ids:[2,3]},{op:'unkeep',ids:[1]}]);
  eq('a later step that names some narrows: goodfellas, then camera B is none',ch('goodfellas then b').plan.ok,false);
  eq('…unless it says everything',ch('goodfellas then everything by camera').plan.ops,[{op:'view',ids:[0,1,2,3,4,5,6,7,8,9]},{op:'group',by:'body'}]);
  eq('keep these keeps the step before, never everything',ch('tower then keep these').plan.ops,[{op:'keep',ids:[7,8]}]);
  { const Q='show me the the photos with the towerand order based on sharpness. is it the subject in any of them?', c0=ch(Q);
    eq('the owner\'s phrase: found, ordered, and the question set aside',[c0.plan.ok,c0.plan.ops.map(o=>o.op).sort(),c0.skipped],[true,['order','view'],['is it the subject in any of them?']]);
    eq('a word it can\'t read never stops a view',[ch('tower wibble ').plan.ok,ch('tower sorted by sharpness wibble ').plan.ops.some(o=>o.op==='order')],[true,true]);
    eq('but it stops a change to the picks, and no sentence is set aside beside one',[ch('keep tower wibble ').plan.why,ch('wibble wobble. keep tower ').plan.ok],['"wibble" is not a word it knows',false]);
    eq('a word run into "and" reads as two',A.parse('towerand ',A.context(G)).words,['tower','and']);
    { const c1=ch('show me the the night photos with the clock towerand order based on sharpness. is it a subject any of them?'); eq('the owner\'s own sentence (2026-12-02): ordered by sharpness, no word stops it, the question named',[c1.parts.length,c1.st.arr&&c1.st.arr.orderBy,/not a word/.test(c1.plan.why),c1.skipped],[1,'sharp',false,['is it a subject any of them?']]); }
    eq('unread: a word standing alone, not one that qualifies the next word read',['show me the the night photos with the clock towerand order based on sharpness ','the evening ones from saturday ','tower wibble '].map(q=>A.unread(A.parse(q,CG))).concat([A.unread(A.parse('tower wibble',CG)),A.unread(A.parse('tower wibble',CG),true)]),[[],['saturday'],['wibble'],[],['wibble']]);
    eq('…after a number or a short word too, never a word it knows',[A.parse('day 2and ',A.context(G)).words,A.parse('band ',A.context(G)).words],[['day','2','and'],['band']]);
    eq('a sentence that reads stays with the one before (only then / ; / a comma before a verb make steps)',ch('tower ranked by focus. lock rows ').parts,['tower ranked by focus lock rows ']);
    eq('order / sort / rank, by / based on',['order based on sharpness ','sorted by focus ','rank by sharpest '].map(q=>ch('tower '+q).plan.ops.some(o=>o.op==='order'&&o.by==='sharp')),[true,true,true]); }
  eq('a step that fails says which',ch('tower then zorbly').plan.why,'step 2: "zorbly" is not a word it knows');
  { const c=ch('clear the rest'); eq('the rest with nothing before: every photo shown, nothing decided, never asked back (owner 2026-12-03; live91 pane-long)',[c.plan.ok,c.plan.ops.map(o=>o.op).join(),/nothing changed/.test(c.plan.report)],[true,'view',true]); }
  eq('clear the rest when nothing is left out: a step with nothing to do, the rest of the chain runs',ch('everything in a row, then clear the rest').plan.ops,[{op:'view',ids:[0,1,2,3,4,5,6,7,8,9]},{op:'group',by:'none'}]);
  eq('a chain that changes nothing says so',ch('kept, then keep these').plan.ok,false);
  eq('one clause is the plan as before',ch('day 1 tower').plan,A.plan(A.parse('day 1 tower',CG).st,G,CG));
  eq('in a row is one row',A.parse('tower in a row',CG).st.verb,{k:'group',by:'none'});
  eq('clear alone still goes home',A.parse('clear',CG).st.scope,[{k:'where',v:'all',not:false}]);
  const V=Object.assign({},CG,{view:new Set([0,1,2])});
  eq('with photos on screen, a step that names no one works on them',[A.chain('sharpest first',G,V).plan.n,A.chain('keep these',G,V).plan.ops],[3,[{op:'keep',ids:[0,2]}]]);
  eq('…the rest is what is not on screen',A.chain('the rest',G,V).plan.ops,[{op:'view',ids:[3,4,5,6,7,8,9]}]);
  const can={arrange:true,similar:true,mode:true};
  eq('next after a view: rank, alike, keep',A.next(ch('goodfellas').st,G,CG,can),['sharpest first','no two alike','keep these']);
  eq('next after ranked, alike rows: pick one, in or out',A.next(A.parse('no two alike sharpest first',CG).st,G,CG,can),['pick one','in or out','keep these']);
  eq('next after a keep: look at them',A.next(A.parse('tower keep',CG).st,G,CG,can),['show kept','kept sharpest first']);
  eq('next offers only what the canvas has',A.next(ch('goodfellas').st,G,CG,{}),['keep these']);
  eq('next: every chip it offers is a statement it reads',['sharpest first','no two alike','pick one','in or out','by camera','keep these','show kept','kept sharpest first'].map(t=>A.parse(t+' ',CG).st.unknown.length),[0,0,0,0,0,0,0,0]);
  eq('next after a chain reads what the whole chain put in place',A.next(E.st,G,CG,can,E.plan),['no two alike','in or out','keep these']);
  eq('rows by focus, by highlights (the canvas\'s quality rows)',[A.plan(A.parse('rows by focus',CG).st,G,CG).ops,A.plan(A.parse('tower by highlights',CG).st,G,CG).ops,A.plan(A.parse('by blown',CG).st,G,CG).report],[[{op:'group',by:'focus'}],[{op:'view',ids:[7,8,9]},{op:'group',by:'hi'}],'by highlights']);
  eq('…rank by focus is still a ranking',A.parse('rank by focus',CG).st.arr,{orderBy:'sharp'});
  eq('suggest: a typo → the label the shoot has',A.suggest('towr',CG),{q:'tower',word:'towr',to:'tower'});
  eq('suggest: a word beside a known one is dropped (pearl tower → tower)',A.suggest('pearl tower',CG),{q:'tower',word:'pearl',to:null});
  eq('suggest: a scene word only when the shoot has its labels',[A.suggest('fod',CG),A.suggest('stret',CG).q],[null,'street']);
  eq('suggest: nothing when every word is known',A.suggest('tower keep',CG),null);
  eq('suggest never changes the plan: the line still refuses',A.plan(A.parse('towr ',CG).st,G,CG).ok,false); }

// the first pass: one proposed pick per row, never a flaw you can't fix (2026-12-02)
{ const it=o=>({kind:'raw',sig:true,...o});
  const T=[it({id:0,row:0,focus:'on',hi:'none',subSharp:.7}),it({id:1,row:0,focus:'on',hi:'rebuild',subSharp:.9}),it({id:2,row:0,focus:'behind',subSharp:.95}),
    it({id:3,row:1,focus:'behind',subSharp:.8}),it({id:4,row:1,hi:'gone',subSharp:.9}),it({id:5,row:2,sharp:.4}),it({id:6,row:2,focus:null,subSharp:.6}),it({id:7,row:3,shut:true,subSharp:.9})], CT=A.context(T);
  const s2=t=>A.parse(t,CT).st, i2=t=>A.resolve(s2(t),T,CT).ids, p2=t=>A.plan(s2(t),T,CT);
  eq('pickScore: focus missed, gone and eyes shut never pick',[T[2],T[3],T[4],T[7]].map(A.pickScore),[null,null,null,null]);
  eq('propose: one per row, the sharpest that can be used; a row of only flaws is all duds',A.propose(T),{ids:[1,6],rows:4,duds:2});
  eq('first pass, best of each row, proposed picks, per scene',['first pass','best of each row','the proposed picks','one per scene'].map(t=>[s2(t).unknown,i2(t)]).slice(0,3),[[[],[1,6]],[[],[1,6]],[[],[1,6]]]);
  eq('…a view at once, read back as said',[p2('first pass').ops,A.phrase(s2('first pass'))],[[{op:'view',ids:[1,6]}],'first pass']);
  eq('…keep the first pass keeps them (a change: preview, then ⏎)',p2('keep the first pass').ops,[{op:'keep',ids:[1,6]}]);
  eq('…the first 3 is still the first by time, and sharpest first still ranks',[s2('the first 3').arr,s2('sharpest first').arr],[{edge:{end:'first',n:3}},{orderBy:'sharp'}]);
  eq('clear the deck is the first pass',[s2('clear the deck').arr,i2('clear the deck')],[{each:'row'},[1,6]]);
  eq('first pass, then keep these keeps the picks, not the pool',A.chain('first pass, then keep these',T,CT).plan.ops,[{op:'keep',ids:[1,6]}]);
  eq('…a later step narrows the picks, not the pool (not blown is 0 and 5, neither a pick)',A.chain('first pass, then not blown',T,CT).plan.ok,false);
  eq('…all duds says so',A.plan(A.parse('first pass',A.context([T[2],T[3]])).st,[T[2],T[3]],A.context([T[2],T[3]])).why,'every row is all duds: focus missed, blown and gone, or eyes shut'); }

// exposure (signals v3 from the exposure-lift session): ok / needs a lift / too dark, null without the ISO (2026-12-02)
{ const g=(lift,liftIso)=>({frame:{sharp:.6,high:0,blue:0},things:[],lift,liftIso}), J=[g(0.2,800),g(1.3,3200),g(1.9,12800),g(1.2,undefined),{frame:{sharp:.5,high:0}}].map(A.judge);
  eq('judge: exposure ok / lift / grain / can\'t tell without the ISO / an older measure',J.map(j=>j.expo),['ok','lift','grain',null,null]);
  eq('tile words: lift 1.3, and grain past ISO 3200',J.slice(0,3).map(j=>A.judgeWords(j).map(w=>w.t).filter(t=>/lift/.test(t))),[[],['lift 1.3'],['lift 1.9, grain']]);
  const it=o=>({kind:'raw',sig:true,...o}), T=[it({id:0,expo:'ok'}),it({id:1,expo:'lift',lift:1.3}),it({id:2,expo:'grain',lift:1.9}),it({id:3,expo:null})], CT=A.context(T), i2=t=>A.resolve(A.parse(t,CT).st,T,CT).ids;
  eq('needs a lift, underexposed, too dark, well exposed',['needs a lift','underexposed','grain','well exposed','not grainy','clean lift'].map(i2),[[1,2],[1,2],[2],[0],[0,1],[1]]);
  eq('grain is a note, not a fault: it costs a pick no more than a clean lift',[A.pickScore(it({sharp:.5,expo:'ok'}))>A.pickScore(it({sharp:.5,expo:'lift'})),A.pickScore(it({sharp:.5,expo:'grain'}))===A.pickScore(it({sharp:.5,expo:'lift'}))],[true,true]);
  eq('focus first: a sharper frame that needs a lift or has fixable highlights beats a softer clean one; a flaw only breaks a tie',
    [A.pickScore(it({subSharp:.81,expo:'grain',hi:'rebuild'}))>A.pickScore(it({subSharp:.80,expo:'ok',focus:'on'})),A.pickScore(it({subSharp:.80,expo:'ok'}))>A.pickScore(it({subSharp:.801,expo:'lift'}))],[true,true]); }

// stars and colour labels (Pick, sort-pro 2026-12-03): written to the sidecar as xmp:Rating / xmp:Label
{ const o=t=>pl(t).ops, w=t=>pl(t).why;
  eq('5 stars to the best of each burst: keeps the sharpest, then 5★',o('5 stars to the best of each burst').map(x=>[x.op,x.ids,x.n]),[['keep',[8],undefined],['rate',[8],5]]);
  eq('…the same said three ways',['give the best of each burst 5 stars','5-star the sharpest of each burst'].map(t=>o(t).filter(x=>x.op==='rate').map(x=>x.n)),[[5],[5]]);
  eq('a label alone keeps nothing',o('label the best of each burst blue').map(x=>[x.op,x.v]),[['label','Blue']]);
  eq('unstar / no label',[o('unstar the best of each burst').map(x=>[x.op,x.n]),o('the best of each burst, no label').map(x=>[x.op,x.v])],[[['rate',0]],[['label','']]]);
  eq('label without a colour asks which',w('label the best of each burst'),'which colour? red, yellow, green, blue or purple');
  eq('blue sky is a thing, not a label',o('blue sky').some(x=>x.op==='label'),false);
  eq('stars with nothing named show the photos with those stars (never "on which photos?")',/on which photos/.test(w('5 stars')||'')||o('5 stars').some(x=>x.op==='rate'),false); }

// the canvas's focus marks ride through steps in a row (its op is 'mark'; Skim's marks are 'markAs', a different op)
{ const p=A.chain('day 2 in or out, then lock rows',P,C).plan; eq('chain: focus marks and a lock in two steps',[p.ok,p.ops.filter(o=>o.op==='mark'||o.op==='lock')],[true,[{op:'mark',what:'focus'},{op:'lock',v:true}]]); }
// realistic phrasing (owner 2026-12-03, "these dont really work"): synonyms, contractions, multi-word nots, the stacks, clocks without am / pm, minutes
eq('phrasing: rejects are the ones marked out (not kept when nothing is); hide them is the keepers',[st('hide the rejects').scope,st('the ones i haven\'t kept').scope],[[{k:'dec',v:'out',not:true}],[{k:'keep',v:true,not:true}]]);
eq('phrasing: get rid of / filter out / other than are a not',['get rid of the dark ones','filter out the soft ones','everything other than day 2'].map(t=>st(t).scope.map(c=>(c.not?'!':'')+c.k).join(' ')),['!is','!is','where !day']);
eq('phrasing: mark … as a keeper is keep; pick the best 3 is best 3; unstar takes stars off (the keep stays: owner 2026-12-03)',[st('mark day 2 as a keeper').verb,st('pick the best 3').verb,st('unstar day 1').arr.rate,st('un-star day 1').arr.rate],[{k:'keep'},{k:'best',n:3},0,0]);
eq('phrasing: pronouns lead into who',st('show me her photos from day 3').unknown,[]);
eq('phrasing: unfurl / expand / fold the stacks are the canvas\'s stacks step',['unfurl the stacks','expand the bursts','open up all the stacks','fold all of them back','unfurl all the stacks','collapse the stacks'].map(t=>{ const c=(st(t).arr||{}).canvas; return c&&c.length===1&&c[0].k==='stacks'?c[0].v:null; }),['open','open','open','fold','open','fold']);
eq('phrasing: open alone is not the stacks',st('eyes open').scope,[{k:'eyes',v:'open',not:false}]);
eq('phrasing: sort / order words',[st('newest on top').arr,st('best first').arr,st('in sequence').arr],[{orderBy:'newest'},{orderBy:'sharp'},{orderBy:'time'}]);
{ const N=[0,1,2,3,4,5].map(i=>({id:i,date:new Date(2026,10,29,21,i*10).getTime(),row:0})), CN=A.context(N);
  eq('phrasing: a clock without am / pm on a night shoot is pm',[A.parse('after 9:30',CN).st.scope[0].v,A.parse('between 9:10 and 9:20',CN).st.scope[0].v,A.parse('after 9:30am',CN).st.scope[0].v],[[1291,1440],[1270,1281],[571,1440]]);
  eq('phrasing: a day shoot keeps 9:30 as 9:30',st('after 9:30').scope[0].v,[571,1440]);
  eq('phrasing: the last 20 minutes, the first hour, the last half hour',['the last 20 minutes','the first hour','the last half hour'].map(t=>{ const s2=A.parse(t,CN).st; return [s2.arr.edge,A.resolve(s2,N,CN).ids]; }),[[{end:'last',min:20},[4,5]],[{end:'first',min:60},[0,1,2,3,4,5]],[{end:'last',min:30},[3,4,5]]]);
  eq('phrasing: minutes said back',A.plan(A.parse('the last 20 minutes',CN).st,N,CN).report,'show last 20 min · 2 photos'); }
{ // prosim 2026-12-03: a pro's words; the ghost only finishes a word
  const IT=[{id:'a',row:0,kept:true,seen:true},{id:'b',row:0,seen:true},{id:'c',row:1,seen:false},{id:'d',row:1,seen:false}], CX=A.context(IT), ids=q=>A.resolve(A.parse(q+' ',CX).st,IT,CX).ids.join(',');
  eq('pro: anything I missed = the rows not seen',[ids('anything I missed?'),ids("what's missing")],['c,d','c,d']);
  eq('pro: rows with nothing kept',ids('rows with nothing kept'),'c,d');
  eq('pro: the rejects = not kept',ids('show the rejects'),'b,c,d');
  eq('pro: best per location = best of each row',JSON.stringify(A.parse('best per location ',CX).st.arr),JSON.stringify({each:'row'}));
  eq('pro: first dance is a phrase, the first 3 is not',[A.parse('first dance ',CX).st.unknown.join(' '),A.parse('the first 3 ',CX).st.arr.edge.n,A.parse('first pass ',CX).st.arr.each],['first dance',3,'row']);
  eq('pro: everyone / candidates are filler',[A.parse('everyone with eyes open ',CX).st.unknown.length,A.parse('panorama candidates ',CX).st.unknown.join(' ')],[0,'panorama']);
  eq('pro: seen whole says so',A.plan(A.parse('anything I missed ',CX).st,IT.map(x=>({...x,seen:true})),A.context(IT.map(x=>({...x,seen:true})))).why,'nothing missed · every row seen');
  eq('ghost: never adds a word after a space',[A.complete('sharp ',CX).ghost,A.complete('',CX).ghost,A.complete('sha',CX).ghost.length>0],['','',true]); }
console.log(bad?'\n'+bad+' FAILED':'\nall ok'); process.exit(bad?1:0);
