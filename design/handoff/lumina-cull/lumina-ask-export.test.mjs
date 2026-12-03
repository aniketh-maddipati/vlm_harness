// node lumina-ask-export.test.mjs
// The ask line over a step that writes files (LuminaAsk.surface('export')): stills' Save and Skim's Export. A phrase says which
// items, where and how; the plan is the step's own settings (scope, dest, option) and nothing else: it never starts a write,
// never names a place the step does not list, never moves or deletes.
import {createRequire} from 'node:module';
const P0=createRequire(import.meta.url)('./lumina-ask.js'), A=P0.surface('export');
let bad=0; const eq=(n,a,b)=>{ const ok=JSON.stringify(a)===JSON.stringify(b); console.log(ok?'ok  ':'FAIL',n); if(!ok){ bad++; console.log(' got ',JSON.stringify(a),'\n want',JSON.stringify(b)); } };

// Save (stills) as its page describes it: Picks or Everything, JPEGs and their size, Save to
const SAVE=x=>A.context([],Object.assign({at:'Save',unit:'photo',go:'⌘⏎',scope:'picks',scopes:[{v:'picks',t:'Picks',n:4},{v:'all',t:'Everything',n:9}],dest:{to:'ask'},can:{ask:true,raw:true},
  places:[{name:'T7',path:'/Volumes/T7'},{name:'Finals',path:'/Users/you/Pictures/Finals'},{name:'Client Selects',path:'/Users/you/Pictures/Client Selects'}],denied:[{name:'Backup',why:'Lumina has no access to Backup yet'},{name:'EOS_DIGITAL',why:'Nothing is saved on a camera card'}],
  opts:[{key:'jpg',t:'Finished JPEGs',v:true},{key:'jpgPx',t:'JPEG size',v:2048,vals:[2048,3000,'full'],needs:'jpg'},{key:'rate',t:'Rating files',v:true,fixed:'Save always writes the rating files'}]},x||{}));
// Export (Skim): Selected, + Maybes or Everything; the switches it shows for this shoot; a folder of its list for this export
const SKIM=x=>A.context([],Object.assign({at:'Export',unit:'clip',go:'⌘⏎',scope:'maybes',scopes:[{v:'picks',t:'Selected',n:5},{v:'maybes',t:'+ Maybes',n:8},{v:'all',t:'Everything',n:20}],dest:{to:'default'},can:{ask:true,def:true},
  places:[{name:'Exports',path:'/Users/you/Movies/Exports'},{name:'T7',path:'/Volumes/T7'}],denied:[{name:'A7S3',why:'Nothing is saved on a camera card.'}],absent:{openFc:'Final Cut Pro is not on this Mac'},
  opts:[{key:'rate',t:'Ratings',v:true},{key:'scenes',t:'Scenes as keywords',v:false},{key:'sorted',t:'Sorted timeline',v:true},{key:'lut',t:'Camera LUT',v:true},{key:'looks',t:'Looks',v:true},{key:'kw',t:'Maybe keyword',v:'maybe'}]},x||{}));
const S=SAVE(), K=SKIM(), st=(t,X)=>A.parse(t,X||S).st, pl=(t,X)=>A.chain(t,[],X||S).plan, ops=(t,X)=>pl(t,X).ops, why=(t,X)=>pl(t,X).why;

// the other lines are not changed by the surface
eq('pick: keep is still pick’s verb',P0.parse('day 2 keep',P0.context([])).st.verb,{k:'keep'});
eq('pick: no export words',P0.parse('lut',P0.context([])).st.unknown,['lut']);
eq('pick: then still makes steps',P0.clauses('day 2, then keep').length,2);
eq('skim: then still makes steps',P0.surface('skim').clauses('soft, then cut').length,2);
eq('skim: no export words',P0.surface('skim').parse('jpeg',{}).st.unknown,['jpeg']);

// which items: the step's own choices
eq('everything',pl('everything'),{ok:true,why:'',ops:[{op:'scope',v:'all'}],undo:[{op:'scope',v:'picks'}],n:9,report:'Everything · 9 photos'});
eq('picks, said many ways',['picks','kept','the keepers','keeps','only the selected ones'].map(t=>st(t).scope),Array(5).fill([{k:'set',v:'picks',not:false}]));
eq('what is set already says so, and is done',[pl('picks').why,pl('picks').done,pl('picks').ok],['already set: Picks · 4 photos',true,false]);
eq('save: maybes are not a choice here',why('keeps and maybes'),'Save takes Picks or Everything: the maybes go with Everything');
eq('skim: keeps and maybes',pl('keeps and maybes',SKIM({scope:'picks'})),{ok:true,why:'',ops:[{op:'scope',v:'maybes'}],undo:[{op:'scope',v:'picks'}],n:8,report:'+ Maybes · 8 clips'});
eq('skim: selected without the maybes',ops('selected, no maybes',K),[{op:'scope',v:'picks'}]);
eq('skim: just the kept',ops('just the kept',K),[{op:'scope',v:'picks'}]);
eq('skim: every clip',ops('every clip',K),[{op:'scope',v:'all'}]);
eq('everything but some: refused',why('everything but the maybes',K),'Everything is every clip: Export can’t leave some out');
eq('not the picks: refused',why('maybes not the picks',K),'Export always takes the picks');

// which items, finer than the step: read, and refused by name (nothing is done in part)
eq('a day',why('kept from day 2 to the T7'),'“day 2” narrows which photos, and Save takes Picks or Everything, nothing between');
eq('a quality',why('everything sharp as jpeg into Finals'),'“sharp” narrows which photos, and Save takes Picks or Everything, nothing between');
eq('a time',why('picks before 9:30'),'“before 9:30” narrows which photos, and Save takes Picks or Everything, nothing between');
eq('skim: a measure',why('shaky keeps',K),'“shaky” narrows which clips, and Export takes Selected or + Maybes or Everything, nothing between');
eq('skim: a mark it has no choice for',why('everything and the cuts',K),'“cuts” narrows which clips, and Export takes Selected or + Maybes or Everything, nothing between');
eq('the first few',why('first 3 to t7'),'Save takes Picks or Everything, nothing between: not the first 3');
eq('a count is Pick’s',why('keep 2'),'that picks photos, and Save only writes what is picked: say Picks or Everything, a place, an option');
eq('nothing said in part is done',[pl('everything sharp').ops,pl('everything day 2 jpeg off').ops],[[],[]]);

// where: only a place the step lists, by name
eq('to the T7',pl('kept to the T7'),{ok:true,why:'',ops:[{op:'dest',path:'/Volumes/T7',name:'T7'}],undo:[{op:'dest',to:'ask'}],n:4,report:'Picks · 4 photos · → T7'});
eq('into Finals',ops('into Finals'),[{op:'dest',path:'/Users/you/Pictures/Finals',name:'Finals'}]);
eq('a name of two words, whole',ops('to client selects'),[{op:'dest',path:'/Users/you/Pictures/Client Selects',name:'Client Selects'}]);
eq('…or a part that fits only one, after to',ops('to the client folder'),[{op:'dest',path:'/Users/you/Pictures/Client Selects',name:'Client Selects'}]);
eq('a whole name alone',ops('finals'),[{op:'dest',path:'/Users/you/Pictures/Finals',name:'Finals'}]);
eq('…but a part alone is not a place',why('client'),'"client" is not a word it knows');
eq('the place it is set to already',why('to t7',SAVE({dest:{path:'/Volumes/T7',name:'T7'}})),'already set: → T7');
eq('undo names the place it had',pl('to finals',SAVE({dest:{path:'/Volumes/T7',name:'T7'}})).undo,[{op:'dest',path:'/Volumes/T7',name:'T7'}]);
eq('a place that is not listed is never made up',why('to archive'),'“archive” is not a place Save lists (T7, Finals, Client Selects). The line never picks a new place: Save’s own button does');
eq('…nor a path',why('to /tmp/out'),'“/tmp/out” is not a place Save lists (T7, Finals, Client Selects). The line never picks a new place: Save’s own button does');
eq('a drive Lumina was not let into',why('everything to backup'),'Lumina has no access to Backup yet. The line never picks a new place: Save’s own button does');
eq('a camera card',why('to the eos_digital'),'Nothing is saved on a camera card. The line never picks a new place: Save’s own button does');
eq('a card, named alone',why('eos_digital'),'Nothing is saved on a camera card. The line never picks a new place: Save’s own button does');
eq('with no place listed',why('to t7',SAVE({places:[],denied:[]})),'“t7” is not a place Save lists. The line never picks a new place: Save’s own button does');
eq('two places with one name',why('to finals',SAVE({places:[{name:'Finals',path:'/a/Finals'},{name:'Finals',path:'/b/Finals'}]})),'two places are called Finals: /a/Finals and /b/Finals. Pick it with Save’s own button');
eq('next to each RAW',pl('ratings only, next to each raw'),{ok:true,why:'',ops:[{op:'dest',to:'raw'},{op:'option',key:'jpg',v:false}],undo:[{op:'dest',to:'ask'},{op:'option',key:'jpg',v:true}],n:4,report:'next to each RAW · Finished JPEGs off'});
eq('ask each time',ops('ask each time',SAVE({dest:{to:'raw'}})),[{op:'dest',to:'ask'}]);
eq('skim: no next to each RAW',why('next to each raw',K),'Export has no “next to each RAW”');
eq('skim: a folder of its list, the Save to folder, ask',[ops('to exports',K),ops('the save to folder',SKIM({dest:{path:'/Volumes/T7',name:'T7'}})),ops('ask where',K)],[[{op:'dest',path:'/Users/you/Movies/Exports',name:'Exports'}],[{op:'dest',to:'default'}],[{op:'dest',to:'ask'}]]);
eq('save: no Save to folder to go back to',why('default folder'),'Save has no “the Save to folder”');
eq('not somewhere',why('not to t7'),'say where it goes, not where it does not');

// how: the controls the step shows
eq('jpeg off, three ways',[ops('jpeg off'),ops('no jpegs'),ops('turn off the jpegs'),ops('ratings only')],Array(4).fill([{op:'option',key:'jpg',v:false}]));
eq('jpeg on',ops('as jpeg',SAVE({opts:[{key:'jpg',t:'Finished JPEGs',v:false}]})),[{op:'option',key:'jpg',v:true}]);
eq('a size',pl('picks to the t7 full size').ops,[{op:'dest',path:'/Volumes/T7',name:'T7'},{op:'option',key:'jpgPx',v:'full'}]);
eq('a size in pixels',[ops('3000 px'),ops('3000px'),ops('jpeg 3000')],Array(3).fill([{op:'option',key:'jpgPx',v:3000}]));
eq('a size the step does not have',why('jpegs 1234'),'JPEG size is 2048 px, 3000 px or full size');
eq('a size turns JPEGs on, and says so',pl('full size',SAVE({opts:[{key:'jpg',t:'Finished JPEGs',v:false},{key:'jpgPx',t:'JPEG size',v:2048,vals:[2048,3000,'full'],needs:'jpg'}]})),
  {ok:true,why:'',ops:[{op:'option',key:'jpg',v:true},{op:'option',key:'jpgPx',v:'full'}],undo:[{op:'option',key:'jpg',v:false},{op:'option',key:'jpgPx',v:2048}],n:4,report:'Finished JPEGs on · JPEG size full size'});
eq('…but never against what was said',why('no jpegs, full size'),'JPEG size needs Finished JPEGs on');
eq('what is always written',[why('no ratings'),why('ratings')],['Save always writes the rating files','already set: Rating files on']);
eq('an option of the other step',[why('no lut'),why('scenes')],['Camera LUT is not an option on Save','Scenes as keywords is not an option on Save']);
eq('skim: with looks, no LUT',pl('keeps and maybes with looks, no LUT',K),{ok:true,why:'',ops:[{op:'option',key:'lut',v:false}],undo:[{op:'option',key:'lut',v:true}],n:8,report:'+ Maybes · 8 clips · Camera LUT off · Looks on'});
eq('skim: without looks or ratings',ops('without looks or ratings',K),[{op:'option',key:'rate',v:false},{op:'option',key:'looks',v:false}]);
eq('skim: lut off, scenes on',ops('lut off, scenes on',K),[{op:'option',key:'scenes',v:true},{op:'option',key:'lut',v:false}]);
eq('skim: two switches off',ops('lut off looks off',K),[{op:'option',key:'lut',v:false},{op:'option',key:'looks',v:false}]);
eq('skim: no timeline',ops('everything, no sorted timeline',K),[{op:'scope',v:'all'},{op:'option',key:'sorted',v:false}]);
eq('skim: the keyword',[ops('maybes tagged alt',K),ops('no keyword',K)],[[{op:'option',key:'kw',v:'alt'}],[{op:'option',key:'kw',v:''}]]);
eq('skim: a control the shoot does not show, with why',why('open in final cut',K),'Open in Final Cut is not an option on Export: Final Cut Pro is not on this Mac');
eq('skim: a control that is off, with the page’s why',why('no lut',SKIM({opts:[{key:'lut',t:'Camera LUT',v:true,off:'Camera LUT can’t change while a clip has its own LUT'}]})),'Camera LUT can’t change while a clip has its own LUT');
eq('skim: jpeg is the other step’s',why('as jpeg',K),'JPEGs is not an option on Export');
eq('off, of nothing',why('off'),'off what? say the option first: finished jpegs off');

// never: a write, a move, a delete
eq('save, export, write are only words',[ops('save everything'),ops('export everything'),ops('write all')],Array(3).fill([{op:'scope',v:'all'}]));
// the two that do (2026-12-02): now / go / run is the step's own save, through the page's worker; free / clean up is its clean-up after a save
const GO=SAVE({can:{ask:true,raw:true,go:true,free:true}});
eq('now runs: the settings first, then go',pl('everything to finals now',GO),{ok:true,why:'',ops:[{op:'scope',v:'all'},{op:'dest',path:'/Users/you/Pictures/Finals',name:'Finals'},{op:'go'}],undo:[{op:'scope',v:'picks'},{op:'dest',to:'ask'}],n:9,report:'Everything · 9 photos · → Finals · saves now'});
eq('go alone, said many ways',['now','go','run','do it','save them','go ahead'].map(t=>ops(t,GO)),Array(6).fill([{op:'go'}]));
eq('…where the step can’t run, refused',why('everything now'),'Save can’t run now');
eq('…with the step’s own why',why('now',SAVE({can:{ask:true,go:false},goWhy:'Copy the folder to your Mac first'})),'Copy the folder to your Mac first');
eq('…and never with nothing to save',why('now',SAVE({can:{go:true},scope:'picks',scopes:[{v:'picks',t:'Picks',n:0},{v:'all',t:'Everything',n:9}]})),'0 photos to save: nothing to run');
eq('free, said many ways',['free','clean up','free memory','clear working memory','free working files','clear the cache'].map(t=>ops(t,GO)),Array(6).fill([{op:'free'}]));
eq('…before a save, refused',why('free up'),'nothing to free yet: a save first');
eq('…with the step’s own why',why('clean up',SAVE({freeWhy:'nothing to free'})),'nothing to free');
eq('now then free, in that order however said',ops('free, everything now',GO),[{op:'scope',v:'all'},{op:'go'},{op:'free'}]);
eq('not now / not free: refused',[why('not now',GO),why('no clean up',GO)],['say it when it should run','the line frees working files only when asked to']);
eq('the glimpse says what then runs',A.glimpse(st('everything now',GO),[],GO),'Picks → Everything · then saves now (the worker runs it)');
eq('…and free',A.glimpse(st('free',GO),[],GO),'then frees Lumina’s working files');
// the kinds (stills Save, 2026-12-02): RAW copies, JPEGs, sidecars as three switches; "only" is one on and the others off; the page's alias names sidecars by Skim's word
const KD=SAVE({alias:{rate:'xmp'},opts:[{key:'raw',t:'RAW copies',v:false,kind:true},{key:'jpg',t:'Finished JPEGs',v:true,kind:true},{key:'jpgPx',t:'JPEG size',v:2048,vals:[2048,3000,'full'],needs:'jpg'},{key:'xmp',t:'Sidecars',v:true,kind:true}]});
eq('raw copies on',[ops('raw copies',KD),ops('raw files',KD),ops('copy the raws',KD)],Array(3).fill([{op:'option',key:'raw',v:true}]));
eq('sidecars off, by either word',[ops('no sidecars',KD),ops('no ratings',KD),ops('xmp off',KD)],Array(3).fill([{op:'option',key:'xmp',v:false}]));
eq('sidecars only',pl('sidecars only',KD),{ok:true,why:'',ops:[{op:'option',key:'jpg',v:false}],undo:[{op:'option',key:'jpg',v:true}],n:4,report:'RAW copies off · Finished JPEGs off · Sidecars on'});
eq('raws only',ops('raws only',KD),[{op:'option',key:'raw',v:true},{op:'option',key:'jpg',v:false},{op:'option',key:'xmp',v:false}]);
eq('jpegs only, full size, to the t7, now',ops('jpegs only full size to the t7 now',SAVE({alias:{rate:'xmp'},can:{ask:true,go:true},opts:KD.opts})),[{op:'dest',path:'/Volumes/T7',name:'T7'},{op:'option',key:'jpgPx',v:'full'},{op:'option',key:'xmp',v:false},{op:'go'}]);
eq('trash, delete, move, erase: read and refused',['move the cut clips to trash','delete the rejects','everything, then empty the trash','put back','erase'].map(t=>why(t,K)),Array(5).fill('the line only fills Export in: it never moves, deletes or clears anything. That is yours to press'));
eq('…and nothing else in the phrase is done',pl('everything to t7, delete the rest',K).ops,[]);
{ const names=new Set(); for(const X of [S,K]) for(const t of ['everything to t7 full size','everything jpeg off','keeps and maybes with looks, no LUT, scenes, no ratings tagged alt to exports','ask each time','next to each raw','the save to folder','picks 3000 px']){ const p=pl(t,X); p.ops.concat(p.undo).forEach(o=>names.add(o.op)); }
  eq('the only setting ops there are',[...names].sort(),['dest','option','scope']); }
{ const taken=['view','group','order','mark','mode','lock','keep','unkeep','look','select','markAs']; eq('no op name of another surface',['scope','dest','option'].filter(n=>taken.includes(n)),[]); }
eq('an unknown word stops everything',[why('everything to t7 pronto'),pl('everything to t7 pronto').ops],['"pronto" is not a word it knows',[]]);

// one statement, however it is said
eq('then is not a step here',A.clauses('everything, then jpeg off').length,1);
eq('…and reads as one',pl('everything, then jpeg off; to finals'),{ok:true,why:'',ops:[{op:'scope',v:'all'},{op:'dest',path:'/Users/you/Pictures/Finals',name:'Finals'},{op:'option',key:'jpg',v:false}],undo:[{op:'scope',v:'picks'},{op:'dest',to:'ask'},{op:'option',key:'jpg',v:true}],n:9,report:'Everything · 9 photos · → Finals · Finished JPEGs off'});
eq('order said does not matter',[ops('to finals jpeg off everything'),ops('jpeg off. Everything. To Finals.')],Array(2).fill([{op:'scope',v:'all'},{op:'dest',path:'/Users/you/Pictures/Finals',name:'Finals'},{op:'option',key:'jpg',v:false}]));
eq('undo puts back exactly what was there',(()=>{ const p=pl('everything to t7 full size'); return p.undo; })(),[{op:'scope',v:'picks'},{op:'dest',to:'ask'},{op:'option',key:'jpgPx',v:2048}]);
eq('an empty line plans nothing',[pl('').ok,pl('').why,pl('   ').ops],[false,'',[]]);

// said back, typed ahead
eq('phrase',[A.phrase(st('save everything as jpeg into Finals')),A.phrase(st('keeps and maybes with looks, no LUT',K)),A.phrase(st('ratings only, next to each raw')),A.phrase(st('turn off the lut',K))],['everything jpeg to finals','picks maybes looks not lut','ratings only next to each raw','off lut']);
eq('phrase reads back to the same plan',['everything as jpeg into Finals full size','ratings only next to each raw','to the client folder 3000px'].map(t=>pl(A.phrase(st(t)))),['everything as jpeg into Finals full size','ratings only next to each raw','to the client folder 3000px'].map(t=>pl(t)));
eq('glimpse: each change, from → to, and that nothing is written',A.glimpse(st('everything to finals full size'),[],S),'Picks → Everything · Save to: asks where each time becomes → Finals · JPEG size: 2048 px → full size · fills Save in and writes nothing: ⌘⏎ saves');
eq('glimpse: nothing to change',A.glimpse(st('picks'),[],S),'already set: Picks · 4 photos');
eq('glimpse: a refusal has none (the line shows its why)',A.glimpse(st('to archive'),[],S),'');
eq('chips',st('everything to finals no jpeg 3000px').scope.map(A.chipText),['everything','→ Finals','not JPEGs','3000 px']);
eq('complete: an empty line offers what the step takes',A.complete('',S).list.slice(0,3),['picks','maybes','everything']);
eq('complete: ful → full size',A.complete('ful',S).ghost,'l size');
eq('suggest: a near word',A.suggest('everthing',S),{q:'everything',word:'everthing',to:'everything'});
eq('paint: every word of a read phrase has a kind',A.paint('save everything to the t7',S).filter(p=>p.k!=='space').map(p=>p.k),['fill','scope','scope','scope','scope']);
console.log(bad?'\n'+bad+' failed':'\nall ok'); process.exit(bad?1:0);
