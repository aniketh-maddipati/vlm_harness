// node lumina-core-v4.test.mjs
import fs from 'node:fs'; import {createRequire} from 'node:module';
const LC=createRequire(import.meta.url)('./lumina-core-v4.js'), fx=JSON.parse(fs.readFileSync(new URL('./lumina-core-v4.fixtures.json',import.meta.url)));
let bad=0; const eq=(n,a,b)=>{ const ok=JSON.stringify(a)===JSON.stringify(b); console.log(ok?'ok  ':'FAIL',n); if(!ok){ bad++; console.log(' got ',JSON.stringify(a),'\n want',JSON.stringify(b)); } };
{ const r=LC.sweep(fx.sweep.premarked,fx.sweep.ids,fx.sweep.kept,{}), v=Object.values(r.marks);
  eq('sweep 31 · mark 2',{keep:v.filter(x=>x==='keep').length,out:v.filter(x=>x==='out').length,label:r.undo.label},fx.sweep.expect);
  eq('undo restores exactly',LC.undoSweep(r.marks,r.undo),fx.sweep.premarked);
  const fl=LC.sweep({},fx.sweep.ids,['f0'],{f1:true}); eq('flagged frame untouched by sweep',fl.marks.f1,undefined); }
const sum=d=>d.M.map(m=>m.fr.length+(m.reason?'('+m.reason+')':''));
for(const k of Object.keys(fx.rows)) eq('rows '+k,sum(LC.buildShoot(fx.rows[k].input,{})),fx.rows[k].expect);
const kinds=d=>d.M.flatMap(m=>m.groups.map(g=>g.kind+':'+g.frames.length));
eq('stacks from Sony sequence numbers',kinds(LC.buildShoot(fx.stacks.input,{})),fx.stacks.expect);
eq('α7 III whole seconds · 10 stays 10',kinds(LC.buildShoot(fx.a7iii.input,{})),fx.a7iii.expect);
eq('B splits a row',sum(LC.buildShoot(fx.split.input,fx.split.cutsRow)),fx.split.expectRow);
eq('⇧B merges rows',sum(LC.buildShoot(fx.split.input,fx.split.cutsJoin)),fx.split.expectJoin);
eq('burst then singles stays one row',sum(LC.buildShoot(fx.afterBurst.input,{})),fx.afterBurst.expect);
eq('drop onto a row header moves photos',sum(LC.buildShoot(fx.moves.input,fx.moves.to)),fx.moves.expectTo);
{ // time detail: finer levels only add breaks, coarser only remove them, stacks never split, B still wins
  const mk=(sec,i)=>({path:'D/A'+(1000+i)+'.ARW',name:'A'+(1000+i)+'.ARW',date:'2024:05:01 '+String(10+Math.floor(sec/3600)).padStart(2,'0')+':'+String(Math.floor(sec%3600/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0'),focus:50,clip:0});
  const secs=[0,1,2,40,100,400,401,1500,5000,5001,5002,9000], L=secs.map(mk), rows=d=>d.M.map(m=>m.fr.length), stk=d=>Object.values(d.G).filter(g=>g.kind==='burst').map(g=>g.frames.length);
  const lv={}; for(let n=-3;n<=5;n++) lv[n]=LC.buildShoot(L,{},{detail:n});
  eq('time detail: 0 matches no option',rows(lv[0]),rows(LC.buildShoot(L,{})));
  let mono=true; for(let n=-3;n<5;n++) if(lv[n].M.length>lv[n+1].M.length) mono=false; eq('time detail: rows grow as detail grows',mono,true);
  eq('time detail: 10 s breaks',rows(lv[5]),[3,1,1,2,1,3,1]);
  eq('time detail: 3 h is one row',rows(lv[-3]),[12]);
  eq('time detail: bursts never split',[stk(lv[5]),stk(lv[-3])],[stk(lv[0]),stk(lv[0])]);
  eq('time detail: seconds under a minute',lv[5].M[1].time,'10:00:40');
  eq('time detail: B split survives coarse',rows(LC.buildShoot(L,{f4:'row'},{detail:-3})),[4,8]);
  eq('time detail: out of range clamps',rows(LC.buildShoot(L,{},{detail:99})),rows(lv[5])); }
eq('drop between rows makes a row',sum(LC.buildShoot(fx.moves.input,fx.moves.newAfter)),fx.moves.expectNew);
eq('dragged boundary says you moved this',sum(LC.buildShoot(fx.moves.input,fx.moves.moved)),fx.moves.expectMoved);
eq('drop onto a stack merges',kinds(LC.buildShoot(fx.stacks.input,fx.stackMerge.cuts)),fx.stackMerge.expect);
{ const d=LC.buildShoot(fx.peak.input,{}), pk=Object.values(d.byId).find(f=>f.peak); eq('motion peak in a stack',pk&&pk.file,fx.peak.expect); }
{ const d=LC.buildShoot(fx.dark.input,{}); eq('dark flag under 8 %',d.order.map(id=>d.byId[id].dark),fx.dark.expect); }
{ const d=LC.buildShoot(fx.twoBody.input,{}); eq('two bodies: serial, then file number',d.order.map(id=>d.byId[id].file),fx.twoBody.expect); }
{ const r=LC.rowDone(fx.rowDone.marks,fx.rowDone.ids,'keep',fx.rowDone.flags); eq('row double-click keeps undecided, skips flagged',{marks:r.marks,label:r.undo.label},fx.rowDone.expect); eq('row undo restores',LC.undoSweep(r.marks,r.undo),fx.rowDone.marks); }
{ const r=LC.paint(fx.paint.marks,fx.paint.ids,fx.paint.verb,fx.paint.flags); eq('paint rejects, skips flagged',{marks:r.marks,label:r.undo.label},fx.paint.expect); eq('paint undo restores',LC.undoSweep(r.marks,r.undo),fx.paint.marks); }
// §9 begin (CHANGES-v0.02 §9 + v0.03 look string)
{ const tiff=E=>{ const out=new Uint8Array(4096), dv=new DataView(out.buffer); out[0]=out[1]=0x49; dv.setUint16(2,42,true); dv.setUint32(4,8,true); let end=8; const alloc=n=>{ const o=end; end+=n+(n&1); return o; };
    const ifd=L=>{ const off=alloc(2+L.length*12+4); dv.setUint16(off,L.length,true); L.forEach(([tag,type,v],i)=>{ const e=off+2+i*12; dv.setUint16(e,tag,true); dv.setUint16(e+2,type,true);
        if(v&&v.ifd){ dv.setUint32(e+4,1,true); dv.setUint32(e+8,ifd(v.ifd),true); return; }
        if(v instanceof Uint8Array){ dv.setUint32(e+4,v.length,true); if(v.length<=4) out.set(v,e+8); else { const p=alloc(v.length); out.set(v,p); dv.setUint32(e+8,p,true); } return; }
        const a=[].concat(v), sz=type===3?2:4; dv.setUint32(e+4,a.length,true); let p=e+8; if(a.length*sz>4){ p=alloc(a.length*sz); dv.setUint32(e+8,p,true); } a.forEach((x,k)=>sz===2?dv.setUint16(p+k*2,x,true):dv.setUint32(p+k*4,x,true)); });
      dv.setUint32(off+2+L.length*12,0,true); return off; };
    ifd(E); return out.slice(0,end); };
  const head=E=>LC.parseHead(tiff(E),1e6);
  const mn=seq=>{ const b=new Uint8Array(18), d=new DataView(b.buffer); d.setUint16(0,1,true); d.setUint16(2,0xB04A,true); d.setUint16(4,3,true); d.setUint32(6,1,true); d.setUint16(10,seq,true); return b; };
  eq('head under 8 bytes → null',LC.parseHead(new Uint8Array(7),7),null);
  { const m=head([[0x00FE,4,1],[0x0100,4,640],[0x0101,4,480],[0x0103,3,7],[0x0142,4,256],[0x0143,4,256],[0x0144,4,[10000,20000,30000,40000,50000,60000]],[0x0145,4,[5000,5000,5000,5000,5000,5000]]]);
    eq('tiled preview → pvParts',m&&m.pvParts&&{tiled:m.pvParts.tiled,n:m.pvParts.parts.length,w:m.pvParts.w,h:m.pvParts.h,preview:m.preview},{tiled:true,n:6,w:640,h:480,preview:null}); }
  { const m=head([[0x00FE,4,1],[0x0100,4,640],[0x0101,4,480],[0x0103,3,7],[0x0111,4,[10000,20000,30000]],[0x0116,4,160],[0x0117,4,[4000,4000,4000]]]);
    eq('multi-strip preview → pvParts',m&&m.pvParts&&{tiled:m.pvParts.tiled,n:m.pvParts.parts.length,rps:m.pvParts.rps},{tiled:false,n:3,rps:160}); }
  { const m=head([[0x00FE,4,1],[0x0100,4,160],[0x0101,4,120],[0x0102,3,[8,8,8]],[0x0103,3,1],[0x0106,3,2],[0x0111,4,10000],[0x0115,3,3],[0x0116,4,120],[0x0117,4,57600]]);
    eq('pixel-rgb-thumb → pvRGB',m&&m.pvRGB&&{w:m.pvRGB.w,h:m.pvRGB.h,spp:m.pvRGB.spp},{w:160,h:120,spp:3}); }
  { const m=head([[0x0110,2,new Uint8Array([73,76,67,69,0])],[0x8769,4,{ifd:[[0x927C,7,mn(3)]]}]]); eq('SONY-less MakerNote is read · frame 3 of 5 → seqImage 3',m&&m.seqImage,3); }
  { const m=head([[0x0110,2,new Uint8Array([73,76,67,69,0])],[0x8769,4,{ifd:[[0x927C,7,mn(0)]]}]]); eq('single shot → seqImage null',m&&m.seqImage,null); eq('no Creative Style tag → style null',m&&m.style,null); }
  { const st=()=>{ const b=new Uint8Array(18), d=new DataView(b.buffer); d.setUint16(0,1,true); d.setUint16(2,0xB020,true); d.setUint16(4,2,true); d.setUint32(6,3,true); b.set([66,87,0],10); return b; };
    const m=head([[0x0110,2,new Uint8Array([73,76,67,69,0])],[0x8769,4,{ifd:[[0x927C,7,st()]]}]]); eq('Creative Style from the MakerNote (0xB020)',m&&m.style,'BW'); } }
{ const base=(i,o)=>({name:'DSC'+(10000+i)+'.ARW',path:'s/'+i,date:'2026:09:26 15:00:'+String(o.sec??i*3).padStart(2,'0'),exp:0.004,fl:50,ev:null,iso:100,lens:'FE 50',lum:0.5,focus:300,clip:0,portrait:false,src:'',lg:'',...o}), fl=(d,k)=>d.order.map(id=>d.byId[id][k]);
  eq('a single alone in its row is never soft',fl(LC.buildShoot([base(0,{focus:5,spot:1})],{}),'soft'),[false]);
  eq('single far under its row with nothing sharp → soft',fl(LC.buildShoot([0,1,2,3].map(i=>base(i,{focus:i===3?40:300,spot:i===3?20:900})),{}),'soft'),[false,false,false,true]);
  eq('single far under its row with a sharp patch (shallow focus, fog) → not soft',fl(LC.buildShoot([0,1,2,3].map(i=>base(i,{focus:i===3?40:300,spot:900})),{}),'soft'),[false,false,false,false]);
  eq('single with nothing sharp but near its row (a soft scene) → not soft',fl(LC.buildShoot([0,1,2,3].map(i=>base(i,{focus:i===3?200:300,spot:i===3?20:900})),{}),'soft'),[false,false,false,false]);
  eq('soft single is not a suggested keep',(d=>d.sugKeep[d.order[3]]||false)(LC.buildShoot([0,1,2,3].map(i=>base(i,{focus:i===3?40:300,spot:i===3?20:900})),{})),false);
  eq('burst frame under 0.45× its sharpest is soft',fl(LC.buildShoot([0,1,2].map(i=>base(i,{sec:0,seqImage:i+1,focus:[300,100,290][i]})),{}),'soft'),[false,true,false]);
  eq('a bracket is never blown',fl(LC.buildShoot([0,1,2].map(i=>base(i,{sec:0,releaseMode2:2,clip:[20,0,1][i]})),{}),'blown'),[false,false,false]);
  eq('single at 6 % clip, row median 1 % → blown',fl(LC.buildShoot([0,1,2,3,4].map(i=>base(i,{clip:i===4?6:1})),{}),'blown')[4],true);
  eq('single at 6 % clip, row median 4 % → not blown',fl(LC.buildShoot([0,1,2,3,4].map(i=>base(i,{clip:i===4?6:4})),{}),'blown')[4],false); }
{ // A15: the measured burst rule and the stable group contract consumed outside the core
  const z='0000000000000000', bits=n=>(BigInt(2)**BigInt(n)-1n).toString(16).padStart(16,'0');
  const f=(i,o={})=>({name:'DSC'+(11000+i)+'.ARW',path:'a15/'+i,date:'2026:12:03 10:00:'+String(o.sec??i).padStart(2,'0'),exp:0.004,fl:50,ev:null,iso:100,lens:'FE 50',lum:0.5,focus:100,clip:0,portrait:false,src:'',lg:'',dhash:z,...o});
  const pair=(a,b,cuts={})=>LC.buildShoot([f(0,a),f(1,b)],cuts), grouped=d=>d.autoGroups.length===1&&d.autoGroups[0].memberIds.length===2;
  const visual=pair({focus:100},{focus:50,dhash:bits(10)});
  eq('A15 joins dHash 10 in 2 s',grouped(visual),true);
  { // live-check 2026-12-04 (shanghai DSC01648–51): a single, a stack whose cover is its second frame, a single after; dropping both other frames onto the cover keeps the single before out
    const L=[f(0,{sec:0,dhash:bits(40)}),f(1,{sec:27,focus:80}),f(2,{sec:28,focus:100}),f(3,{sec:50,dhash:bits(60)})], st=d=>Object.values(d.G).filter(g=>g.frames.length>1).map(g=>g.frames.map(x=>x.id).join('+'));
    eq('drop onto a stack: the stack as it was',st(LC.buildShoot(L,{})),['f1+f2']);
    eq('…its first frame and a single dropped onto the cover: 3, never the photo before',st(LC.buildShoot(L,{f1:{stack:'f2'},f3:{stack:'f2'}})),['f1+f2+f3']); }
  eq('A15 visual join contract',visual.autoGroups[0].joins,[{fromId:'f0',toId:'f1',reason:'visual-match',strength:1-10/28,gapSeconds:1,dHash:10,focusRatio:0.5}]);
  const focus=pair({focus:100},{focus:85,dhash:bits(11)});
  eq('A15 joins focus ratio 0.85 in 2 s',grouped(focus),true);
  eq('A15 focus join reason',focus.autoGroups[0].joins[0].reason,'focus-match');
  eq('A15 below both thresholds splits',grouped(pair({focus:100},{focus:84,dhash:bits(11)})),false);
  eq('A15 three-second gap splits',grouped(pair({focus:100},{sec:3,focus:100,dhash:z})),false);
  eq('A15 camera sequence joins',pair({focus:100,seqImage:4},{focus:20,dhash:bits(27),seqImage:5}).autoGroups[0].joins[0].reason,'camera-sequence');
  eq('A15 dHash 28 hard-splits camera sequence',grouped(pair({focus:100,seqImage:4},{focus:100,dhash:bits(28),seqImage:5})),false);
  eq('A15 focus alone cannot bypass an unknown hard split',grouped(pair({focus:100,dhash:null},{focus:90,dhash:null})),false);
  const contract=pair({focus:100},{focus:200,dhash:bits(2)}).autoGroups[0];
  eq('A15 autoGroups membership and pick',{id:contract.id,rowId:contract.rowId,kind:contract.kind,memberIds:contract.memberIds,bestPick:contract.bestPick,suggestedKeepIds:contract.suggestedKeepIds},{id:'g0',rowId:'m0',kind:'burst',memberIds:['f0','f1'],bestPick:{id:'f1',reason:'clean-sharpest',strength:1},suggestedKeepIds:['f1']});
  const bracket=LC.buildShoot([f(0,{releaseMode2:2}),f(1,{releaseMode2:2}),f(2,{releaseMode2:2})],{}).autoGroups[0];
  eq('A15 bracket keeps every frame and has no best pick',{kind:bracket.kind,bestPick:bracket.bestPick,suggestedKeepIds:bracket.suggestedKeepIds},{kind:'bracket',bestPick:null,suggestedKeepIds:['f0','f1','f2']});
  { // the pick in a stack: eyes shut last, then face quality, then focus; G.good = the frames worth keeping (2+ → "N good")
    const face=(q,eyes,a=0.1)=>[{box:[0.4,0.3,a,a],quality:q,eyes}], three=o=>LC.buildShoot([0,1,2].map(i=>f(i,{dhash:z,...o[i]})),{}), g0=d=>Object.values(d.G)[0];
    eq('no faces: the sharpest first, as before',g0(three([{focus:100},{focus:300},{focus:200}])).ranked.map(x=>x.id),['f1','f2','f0']);
    const shut=three([{focus:100,faces:face(0.5,0.3)},{focus:300,faces:face(0.6,0.1)},{focus:200,faces:face(0.5,0.3)}]);
    eq('eyes shut never picked, even the sharpest',[g0(shut).ranked[0].id,g0(shut).ranked[2].id],['f2','f1']);
    eq('eyes shut is not good',g0(shut).good.includes('f1'),false);
    eq('the better face wins over a little more focus',g0(three([{focus:100,faces:face(0.7,0.3)},{focus:105,faces:face(0.4,0.3)},{focus:50}])).ranked.map(x=>x.id),['f0','f1','f2']);
    eq('a tiny face (under 0.4 % of the frame) counts for nothing',g0(three([{focus:100,faces:face(0.9,0.05,0.05)},{focus:200},{focus:150}])).ranked[0].id,'f1');
    const good=g0(three([{focus:100},{focus:95},{focus:60}]));
    eq('good: clean and ≥ 0.9 × the sharpest',good.good,['f0','f1']);
    eq('good is in autoGroups as goodIds and is the suggested keeps',(d=>[d.autoGroups[0].goodIds,d.autoGroups[0].suggestedKeepIds])(three([{focus:100},{focus:95},{focus:60}])),[['f0','f1'],['f0','f1']]);
    eq('best face is the pick reason',three([{focus:100,faces:face(0.7,0.3)},{focus:105},{focus:50}]).autoGroups[0].bestPick.reason,'clean-best-face');
    eq('a single: good is itself when clean',LC.buildShoot([f(0,{})],{}).G.g0.good,['f0']);
    // "looks soft, skip?": a burst stack whose max spot is under the shoot's 10th percentile of frame spots; singles never
    eq('soft: pctOf interpolates linearly between ranks',[LC.pctOf([10,20,30,40,50],0.1),LC.pctOf([40,10,30,20],0.5),LC.pctOf([7],0.1),LC.pctOf([],0.1),LC.pctOf([null,5,NaN,15],0)],[14,25,7,null,5]);
    const far='ffffffffffffffff', shoot=sp=>LC.buildShoot(sp.map((v,i)=>f(i,{dhash:i<3?z:(i%2?far:z),spot:v})),{}), burst=d=>Object.values(d.G).find(g=>g.kind==='burst');
    // f0–f2 a burst; f3… singles (each dHash far from the one before). Spots 100,200,300 | 1000…: p10 of all frames sits above or below the burst's max 300
    // 23 frames: p10 index 2.2 → 300 + 0.2 × 700 = 440 > 300
    const lo=shoot([100,200,300,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000,1000]);
    eq('soft: max spot under the shoot p10 → soft, in autoGroups.soft too',[burst(lo).frames.map(x=>x.id),burst(lo).soft,lo.autoGroups.find(g=>g.kind==='burst').soft],[['f0','f1','f2'],true,true]);
    // 21 frames: p10 index 2.0 → exactly 300, the burst's max: not under the cut. One frame more: index 2.1 → 300.1, soft.
    const sp21=[100,200,300,...Array(18).fill(301)], sp22=[...sp21,301];
    eq('soft: the boundary (max spot equal to the cut) is not soft, just past it is',[LC.pctOf(sp21,0.1),burst(shoot(sp21)).soft,+LC.pctOf(sp22,0.1).toFixed(3),burst(shoot(sp22)).soft],[300,false,300.1,true]);
    const bl=shoot([1000,1000,1000,5,6,...Array(18).fill(1000)]); // two singles the blurriest of the shoot, far under its p10
    eq('soft: singles are never soft, however blurry',[LC.pctOf(bl.autoGroups.flatMap(g=>g.memberIds).map(id=>bl.byId[id].spot),0.1)>6,Object.values(bl.G).filter(g=>g.kind==='single').length,Object.values(bl.G).some(g=>g.soft)],[true,20,false]);
    eq('soft: one frame, or no spot measured, names nothing',[LC.buildShoot([f(0,{spot:5})],{}).G.g0.soft,g0(three([{},{},{}])).soft,LC.buildShoot([],{}).autoGroups],[false,false,[]]); }
  { // moments: consecutive groups of a row within MOMENT.gap s and FP ≤ MOMENT.fp; unmeasured pairs split and are asked for
    const far='ffffffffffffffff', d=LC.buildShoot([f(0,{sec:0}),f(1,{sec:1}),f(2,{sec:10,dhash:far}),f(3,{sec:50,dhash:z}),f(4,{sec:55,dhash:far})],{});
    const gs=d.M.flatMap(m=>m.groups.map(g=>g.frames.map(x=>x.id)));
    eq('moments: the shoot as built (a stack, then singles)',gs,[['f0','f1'],['f2'],['f3'],['f4']]);
    const D={'f1|f2':0.5,'f3|f4':0.95}, near=(a,b)=>D[a+'|'+b];
    const mo=LC.moments(d,near);
    eq('moments: ≤ 30 s and FP ≤ 0.9 join; 40 s apart splits unmeasured; FP 0.95 splits',mo.list.map(x=>x.memberIds),[['f0','f1','f2'],['f3'],['f4']]);
    eq('moments: ids from the first frame, gids and byGid',[mo.list[0].id,mo.list[0].gids.length,mo.byGid[d.byId.f2.gid],mo.MO['mo-f3'].memberIds],['mo-f0',2,'mo-f0',['f3']]);
    eq('moments: nothing left to measure',mo.need,[]);
    const un=LC.moments(d,()=>null);
    eq('moments: an unmeasured pair splits and is asked for',[un.list.length,un.need],[4,[['f1','f2'],['f3','f4']]]);
    eq('moments: a failed pair (Infinity) splits, not asked again',LC.moments(d,()=>Infinity).need,[]);
    eq('moments: same distances, same moments',JSON.stringify(LC.moments(d,near)),JSON.stringify(mo));
    eq('moments: the rule is MOMENT (30 s, 0.9)',LC.MOMENT,{gap:30,fp:0.9}); }
  eq('A15 forced join says manual',pair({focus:100},{sec:3,focus:100},{f1:false}).autoGroups[0].joins[0].reason,'manual'); }
{ const f=LC.freshXmp(3,'',null,'Lumina pass 2');
  eq('freshXmp writes dc:subject + lr:hierarchicalSubject',[f.includes('<dc:subject><rdf:Bag><rdf:li>Lumina pass 2</rdf:li>'),f.includes('<lr:hierarchicalSubject><rdf:Bag><rdf:li>Lumina|pass 2</rdf:li>')],[true,true]);
  const src='<x:xmpmeta><rdf:RDF><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:lr="http://ns.adobe.com/lightroom/1.0/" xmp:Rating="2"><dc:subject><rdf:Bag><rdf:li>Lumina pass 1</rdf:li><rdf:li>Family</rdf:li></rdf:Bag></dc:subject><lr:hierarchicalSubject><rdf:Bag><rdf:li>Lumina|pass 1</rdf:li><rdf:li>People|Family</rdf:li></rdf:Bag></lr:hierarchicalSubject></rdf:Description></rdf:RDF></x:xmpmeta>', m=LC.mergeXmp(src,3,null,'Lumina pass 3');
  eq('mergeXmp replaces the old Lumina pass keyword, keeps others',[m.includes('Lumina pass 3'),m.includes('Lumina pass 1'),m.includes('Family'),m.includes('Lumina|pass 3'),m.includes('Lumina|pass 1'),m.includes('People|Family')],[true,false,true,true,false,true]);
  const s=LC.mergeXmp('<x:xmpmeta><rdf:RDF><rdf:Description rdf:about="" xmp:Rating="1"/></rdf:RDF></x:xmpmeta>',2,null,'Lumina pass 2');
  eq('mergeXmp on a bare sidecar adds both bags',[s.includes('<rdf:li>Lumina pass 2</rdf:li>'),s.includes('<rdf:li>Lumina|pass 2</rdf:li>'),s.includes('xmp:Rating="2"')],[true,true,true]); }
{ const spots=[{x:0.25,y:0.5,r:0.01},{x:0.9,y:0.1,r:0.004},{x:NaN,y:0.1,r:0.01}];
  const bare=LC.freshXmp(3,null,null,null), d=LC.retouchXmp(bare,spots);
  eq('retouchXmp: one heal per good spot, dabs as stored fractions',[(d.match(/crs:SpotType="heal"/g)||[]).length,d.includes('<rdf:li>d 0.250000 0.500000</rdf:li>'),d.includes('crs:Radius="0.004000"'),d.includes('xmp:Rating="3"')],[2,true,true,true]);
  eq('retouchXmp: a ratings-only sidecar gets a current process and settings',[d.includes('crs:ProcessVersion="15.4"'),d.includes('crs:HasSettings="True"'),(d.match(/xmlns:crs=/g)||[]).length],[true,true,1]);
  const lr=bare.replace('xmp:Rating="3"','xmp:Rating="3" crs:ProcessVersion="11.0" crs:HasSettings="True"').replace('/>','><crs:RetouchAreas><rdf:Seq><rdf:li/></rdf:Seq></crs:RetouchAreas></rdf:Description>');
  eq('retouchXmp: Lightroom\'s own retouching is left alone',LC.retouchXmp(lr,spots),lr);
  const pv=LC.retouchXmp(bare.replace('xmp:Rating="3"','xmp:Rating="3" crs:ProcessVersion="11.0"'),spots);
  eq('retouchXmp: keeps the photo\'s process version',[pv.includes('crs:ProcessVersion="11.0"'),pv.includes('15.4')],[true,false]);
  eq('retouchXmp: no spots, no change',LC.retouchXmp(bare,[]),bare);
  eq('retouchXmp: mergeXmp after it keeps the heals',LC.mergeXmp(d,4,null,null).includes('crs:RetouchAreas'),true); }
{ const ex='ev:+0.70 wb:5200/+3 con:+12 hl:-40 sh:+25 wh:0 bl:-8 vib:+10 sat:0 clr:+15 shp:30 vig:0', srt=o=>JSON.stringify(Object.keys(o).sort().map(k=>[k,o[k]]));
  eq('look string: roadmap example parse → format is identical',LC.lookString(LC.parseLook(ex)),ex);
  const L={ev:0.35,wb:5600,tint:-4,crop:{x:0.1,y:0,w:0.8,h:1,ang:1.5,ratio:'4:5'},curve:[[0,0],[0.5,0.55],[1,1]],sat_red:-10,bw:true}, s=LC.lookString(L);
  eq('look string: Edit keys round-trip (crop, curve, sat_<colour>, bw)',srt(LC.parseLook(s)),srt(L)); eq('look string: parse → format → parse is stable',LC.lookString(LC.parseLook(s)),s);
  eq('look string: fix keeps removal ids in order, once each, and nothing else',[LC.lookString({dust:true,fix:'0123456789abcdef,89abcdef,89abcdef,../x'}),LC.parseLook('fix:0123456789abcdef,89abcdef').fix,LC.lookString({fix:''}),'fix' in LC.parseLook('fix:nope')],['dust:1 fix:0123456789abcdef,89abcdef','0123456789abcdef,89abcdef','',false]);
  eq('look string: dust:1 round-trips, off writes nothing',[LC.lookString({ev:0.3,dust:true}),LC.parseLook('ev:+0.30 dust:1').dust,LC.lookString({dust:false})],['ev:+0.30 dust:1',true,'']);
  eq('look string: canonical order and signs',LC.lookString({sh:25,ev:-0.3,hl:0,wb:5200}),'ev:-0.30 wb:5200/ hl:0 sh:+25'); eq('as-shot look → empty string',LC.lookString({}),'');
  eq('profile: Camera (the default) writes nothing, Adobe Color writes prof:adobe',[LC.lookString({prof:'camera'}),LC.lookString({prof:'adobe',ev:0.3})],['','ev:+0.30 prof:adobe']);
  eq('masks: the Swift form (sliders off 0, then inv / amt / off), order kept, a mask at reset writes nothing',
    LC.lookString({ev:0.2,masks:[{id:'sky',ev:-0.4,hl:-20.4,inv:true,amt:60,off:true},{id:'person-1',sh:15,amt:100},{id:'subject',ev:0,inv:true}]}),
    'ev:+0.20 mask:sky/ev=-0.40,hl=-20,inv=1,amt=60,off=1 mask:person-1/sh=+15');
  eq('masks: parse → format is identical',LC.lookString(LC.parseLook('sh:+5 mask:subject/ev=+0.30,con=+10 mask:background/sat=-20,amt=40')),'sh:+5 mask:subject/ev=+0.30,con=+10 mask:background/sat=-20,amt=40');
  eq('masks: parsed as a list',LC.parseLook('mask:sky/ev=-0.40,inv=1').masks,[{id:'sky',ev:-0.4,inv:true}]);
  eq('profile survives parse → format',LC.lookString(LC.parseLook('prof:adobe sh:+10')),'sh:+10 prof:adobe'); }
{ const b=(i,o)=>({name:'DSC'+(10000+i)+'.ARW',path:'s/DSC'+(10000+i)+'.ARW',date:'2026:09:26 15:'+String(10+i).padStart(2,'0')+':00',exp:0.004,fl:50,ev:null,iso:100,lens:'FE 50',lum:0.5,focus:300,clip:0,portrait:false,src:'',lg:'',...o});
  const d=LC.buildShoot([b(0,{}),b(1,{}),b(2,{date:'',unread:true,nopv:true,focus:0}),b(3,{}),b(4,{date:'2026:09:26 18:00:00'})],{});
  eq('no capture time → after the nearest lower file number, same row, never 00:00',d.M.map(m=>[m.time,m.fr.map(f=>f.file)]),[['15:10',['DSC10000.ARW','DSC10001.ARW','DSC10002.ARW','DSC10003.ARW']],['18:00',['DSC10004.ARW']]]);
  eq('unreadable photo is always a single',Object.values(d.G).filter(g=>g.frames.some(f=>f.unread)).map(g=>g.kind),['single']); }
// auto look (Edit's A, Pick's "with auto"): the fitted recipe. White balance is never set; a darker frame gets more Exposure; Highlights
// come down and Shadows open on every camera photo; a phone DNG keeps the older rule; lookCss is none at rest. The picture is built by
// formula, and Tools/parity/tests/test_auto.py holds the numpy copy of the stats (auto_features.py) to the same numbers.
{ const px=(v,n=400)=>{ const d=new Uint8ClampedArray(n*4); for(let i=0;i<n;i++){ d[i*4]=d[i*4+1]=d[i*4+2]=v; d[i*4+3]=255; } return d; };
  const dark=LC.autoLook(LC.autoStatsOf(px(40))), mid=LC.autoLook(LC.autoStatsOf(px(118))), bright=LC.autoLook(LC.autoStatsOf(px(215)));
  eq('auto: a darker frame gets more exposure',dark.ev>mid.ev&&mid.ev>bright.ev&&dark.ev>=0.3&&bright.ev<0,true);
  eq('auto: white balance is left as shot',['wb','tint'].filter(k=>k in dark||k in mid||k in bright),[]);
  eq('auto: the recipe',[mid.hl<0,mid.sh>0,mid.bl<0,mid.wh,mid.con,mid.vib],[true,true,true,13,6,15]);
  const pic=(W=160,H=107)=>{ const d=new Uint8ClampedArray(W*H*4); let s=12345; const rnd=()=>{ s=(s*16807)%2147483647; return s/2147483647; }; for(let y=0;y<H;y++) for(let x=0;x<W;x++){ const i=(y*W+x)*4, t=x/(W-1), u=y/(H-1), v=t*t*0.85+0.1*u; [1.08,1,0.86].forEach((k,c)=>{ d[i+c]=Math.floor(255*Math.min(1,v*k+0.04*rnd())+0.5); }); d[i+3]=255; } return d; };
  const AUTO_STATS=[0.05491,0.07676,0.12856,0.28513,0.55448,0.8485,0.92278], AUTO_LOOK={"ev":0.2,"hl":-69,"sh":54,"wh":13,"bl":-20,"con":6,"vib":15};
  const st=LC.autoStatsOf(pic()), r5=v=>+v.toFixed(5);
  eq('auto: stats of the formula picture',['p05','p10','p25','med','p75','p95','p99'].map(k=>r5(st[k])),AUTO_STATS);
  eq('auto: look of the formula picture',LC.autoLook(st),AUTO_LOOK);
  const ph=LC.autoLook(LC.autoStatsOf(px(118)),{dng:true}); eq('auto: a phone DNG keeps the older rule',[ph.ev,ph.hl,ph.sh,'con' in ph,'wb' in ph],[0,0,0,false,false]);
  eq('auto: autoWb is neutral on grey',LC.autoWb(LC.autoStatsOf(px(118)),5200),{wb:5200,tint:0});
  // per-shoot carry: the numbers Tools/parity/tests/test_auto.py holds the numpy copy to
  const R={ev:0.2,hl:-70,sh:54,wh:13,bl:-20,con:6,vib:15}, E=(d,o)=>({d,look:{...R,...o},rec:R}), r4=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,+v.toFixed(4)]));
  eq('carry: nothing edited, nothing carried',LC.autoCarry([]),{n:0,off:{}});
  eq('carry: a look counts when it carries the recipe',[LC.autoCarries(R),LC.autoCarries({ev:0.5,crop:[0,0,1,1]}),LC.autoCarries(null)],[true,false,false]);
  const one=LC.autoCarry([E(1,{ev:0.6})]); eq('carry: one edit moves Auto under half way',r4(one.off),{ev:0.1801,hl:0,sh:0,wh:0,bl:0,con:0,vib:0});
  const run=LC.autoCarry([E(1,{ev:0.6,wh:30}),E(2,{ev:0.55,wh:30}),E(3,{ev:0.6,wh:28}),E(4,{ev:-0.4,vib:40}),E(5,{ev:0.65,wh:30})]);
  eq('carry: a run of edits, the odd one out ignored',[run.n,r4(run.off)],[5,{ev:0.2962,hl:0,sh:0,wh:12.5902,bl:0,con:0,vib:0}]);
  eq('carry: on a recipe',LC.autoAdd(R,run.off),{ev:0.5,hl:-70,sh:54,wh:26,bl:-20,con:6,vib:15});
  eq('light value: f/2.8 at 1/250 s and ISO 400 is 8.94; nothing without all three',[+LC.lightValue({fnum:2.8,exp:1/250,iso:400}).toFixed(2),LC.lightValue({fnum:16,exp:1/100,iso:100}).toFixed(2),LC.lightValue({exp:1/250,iso:400}),LC.lightValue(null)],[8.94,'14.64',null,null]);
  // the same light: as before. Three brighter edits next door in other light (6 stops) against two darker ones further off in this light
  const mixed=[{...E(1,{ev:0.7}),light:6},{...E(2,{ev:0.7}),light:6},{...E(3,{ev:0.7}),light:6},{...E(4,{ev:-0.1}),light:0},{...E(5,{ev:-0.1}),light:0}];
  eq('carry: edits in this light lead over nearer ones in other light',[r4(LC.autoCarry(mixed.map(x=>({...x,light:0}))).off).ev,r4(LC.autoCarry(mixed).off).ev],[0.3703,-0.1766]);
  // what Auto set, kept in the tag once the owner moves on; the shoot's log read from looks and tags
  eq('auto log: the tag holds Auto\'s seven and the pick',[LC.autoWas(R),LC.autoWas(R,1),LC.autoWasOf(LC.autoWas(R,-1)),LC.autoWasOf('auto'),LC.autoWasOf('auto>1,2')],['auto>0.2,-70,54,13,-20,6,15','auto>0.2,-70,54,13,-20,6,15;pick=1',{auto:R,pick:-1},null,null]);
  { const g=LC.autoLog({a:R,b:{...R,ev:0.5,crop:[0,0,1,1]},c:{...R,ev:0.5,wh:25},d:{...R,ev:-0.1},e:{...R,ev:0.6},f:{ev:1}},{a:'auto',b:LC.autoWas(R,1),c:LC.autoWas(R),d:LC.autoWas(R,-1),e:'scene:DSC1',f:'shot',z:'auto'});
    eq('auto log: kept, changed, the three, and how far each slider moved',[g.n,g.kept,g.changed,g.picks,g.move.ev,g.lean.ev,g.move.wh,g.move.hl,g.rows.map(r=>r.key+(r.kept?'=':'≠')).join(' ')],[4,1,3,{darker:1,auto:2,brighter:1},0.3,0.1,4,0,'a= b≠ c≠ d≠']); }
  eq('carry: the nearest edits weigh most',LC.autoCarry([E(1,{ev:0.7}),E(1,{ev:0.7}),E(8,{ev:-0.3}),E(9,{ev:-0.3}),E(10,{ev:-0.3})]).off.ev>0.25,true);
  eq('look: Denoise is written either side of 0 and read back',[LC.lookString({nr:30}),LC.lookString({nr:-40}),LC.parseLook('nr:-40').nr,LC.parseLook('nr:30').nr],['nr:30','nr:-40',-40,30]);
  eq('auto: lookCss at rest',LC.lookCss({ev:0,wb:5500},5500),'none'); eq('auto: lookCss brightens',/^brightness\(1\.\d+\)/.test(LC.lookCss(dark,5500)),true); }
// §10 the AF point: Sony 0x2027 FocusLocation (sensor width, height, x, y as stored) → 0–1, turned upright with the photo; 0x204A only where 0x2027 is missing
{ const head=(orient,tags)=>{ const u=new Uint8Array(4096), dv=new DataView(u.buffer), w16=(o,v)=>dv.setUint16(o,v,true), w32=(o,v)=>dv.setUint32(o,v,true), ent=(e,t,ty,c,v)=>{ w16(e,t); w16(e+2,ty); w32(e+4,c); if(ty===3&&c===1) w16(e+8,v); else w32(e+8,v); };
    u.set([0x49,0x49],0); w16(2,42); w32(4,8); w16(8,2); ent(10,0x0112,3,1,orient); ent(22,0x8769,4,1,100); w32(34,0);
    w16(100,1); ent(102,0x927C,7,200,200); w32(114,0);
    u.set([...'SONY DSC '].map(c=>c.charCodeAt(0)),200); w16(212,tags.length); tags.forEach(([t,v],i)=>{ const d=600+i*8; ent(214+i*12,t,3,4,d); v.forEach((x,k)=>w16(d+k*2,x)); }); w32(214+tags.length*12,0); return u; };
  const af=(o,t)=>LC.parseHead(head(o,t),4096).af, L=[[0x2027,[3936,2624,2656,1568]]];
  eq('af: 0x2027 as stored (1)',af(1,L),[0.6748,0.5976]); eq('af: turned 180 (3)',af(3,L),[0.3252,0.4024]); eq('af: turned 90 CW (6)',af(6,L),[0.4024,0.6748]); eq('af: turned 270 CW (8)',af(8,L),[0.5976,0.3252]);
  eq('af: 0x2027 wins over 0x204A',af(1,[[0x2027,[100,100,10,20]],[0x204A,[100,100,90,90]]]),[0.1,0.2]); eq('af: 0x204A alone',af(1,[[0x204A,[100,100,90,90]]]),[0.9,0.9]);
  eq('af: none, or out of the frame',[af(1,[[0x201B,[0,0,0,0]]]),af(1,[[0x2027,[100,100,150,20]]])],[null,null]); }
// colour grading: the look string's grade keys, and the Mac's `grade` stage pictured on greys (Edit's tone strip)
{ const full='grade.all.h:300 grade.all.l:-4 grade.all.s:12 grade.bal:-50 grade.blend:75 grade.hi.h:40 grade.hi.l:+8 grade.hi.s:30 grade.lift:20 grade.mid.l:+3 grade.mid.s:5 grade.rel:1 grade.sh.h:210 grade.sh.l:-10 grade.sh.s:40 grade.skin:0';
  eq('grade: every key parse → format is identical',LC.lookString(LC.parseLook(full)),full);
  eq('grade: parsed as numbers and two switches',[LC.parseLook(full)['grade.sh.h'],LC.parseLook(full)['grade.hi.l'],LC.parseLook(full)['grade.rel'],LC.parseLook(full)['grade.skin']],[210,8,true,false]);
  eq('grade: hue and amount whole and unsigned, lightness and Balance signed, after the look order',LC.lookString({'grade.sh.h':210.4,'grade.sh.s':40,'grade.sh.l':12.5,'grade.bal':-20,'grade.blend':65,'grade.lift':8,ev:0.3}),'ev:+0.30 grade.bal:-20 grade.blend:65 grade.lift:8 grade.sh.h:210 grade.sh.l:+12.5 grade.sh.s:40');
  eq('grade: a key at its reset writes nothing',LC.lookString({'grade.sh.h':0,'grade.sh.s':0,'grade.sh.l':0,'grade.blend':50,'grade.bal':0,'grade.lift':0,'grade.rel':false,'grade.skin':true}),'');
  eq('grade: the switches are a bare 1 and a bare 0',[LC.lookString({'grade.rel':true}),LC.lookString({'grade.skin':false}),LC.lookString({'grade.rel':true,'grade.skin':false,'grade.sh.s':5})],['grade.rel:1','grade.skin:0','grade.rel:1 grade.sh.s:5 grade.skin:0']);
  eq('grade: rel is on only from a bare 1, skin off only from a bare 0',[LC.parseLook('grade.rel:+1')['grade.rel'],LC.parseLook('grade.rel:0')['grade.rel'],LC.parseLook('grade.skin:1')['grade.skin'],LC.parseLook('grade.skin:+0')['grade.skin'],LC.lookString(LC.parseLook('grade.rel:+1 grade.skin:1 grade.sh.s:5'))],[undefined,undefined,undefined,undefined,'grade.sh.s:5']);
  eq('grade: a hue wraps, the rest keep to their range',LC.lookString({'grade.hi.h':370,'grade.mid.h':360,'grade.sh.h':-30,'grade.hi.s':140,'grade.hi.l':-250,'grade.bal':300,'grade.blend':-5}),'grade.bal:+100 grade.blend:0 grade.hi.h:10 grade.hi.l:-100 grade.hi.s:100 grade.sh.h:330');
  eq('grade: other keys are as they were beside it',LC.lookString(LC.parseLook('ev:+0.30 hl:-20 bw:1 grade.sh.h:210 grade.sh.s:40 sat_red:-10')),'ev:+0.30 hl:-20 bw:1 grade.sh.h:210 grade.sh.s:40 sat_red:-10');
  // the copied coefficients against the Mac's rules (skipped where the handoff travels without the app)
  let rules=null; try{ rules=JSON.parse(fs.readFileSync(new URL('../../../Lumina/Sets/Look/rules-v1.json',import.meta.url))); }catch(_){}
  if(rules&&rules.stages&&rules.stages.grade) eq('grade: GRADE_K is rules-v1.json stages.grade',LC.GRADE_K,rules.stages.grade.coefficients);
  eq('grade: fixed centres',LC.gradeCentres(),[0.25,0.55,0.85]);
  // gradeTone and gradeWeights against the numpy copy (Tools/parity/lookmath.py: grade(t³ grey, grade_form(look, grade_fixed_centres)) → srgb_encode,
  // and grade_weights), 2026-12-07. Rows: [t, r, g, b, shadows, midtones, highlights]. The last look reaches the gamut roll-off.
  const NP=[
  [{"grade.sh.h":210,"grade.sh.s":40,"grade.hi.h":40,"grade.hi.s":30},[[0.03,6.9e-05,0.000413,0.000673,1.0,0.0,0.0],[0.15,0.012632,0.050017,0.07074,1.0,0.0,0.0],[0.3,0.112176,0.191818,0.229397,0.933013,0.066987,0.0],[0.5,0.382991,0.390005,0.393594,0.066987,0.933013,0.0],[0.7,0.636022,0.618929,0.587395,0.0,0.5,0.5],[0.9,0.884007,0.868437,0.839714,0.0,0.0,1.0],[0.98,0.976856,0.973404,0.967032,0.0,0.0,1.0]]],
  [{"grade.sh.h":210,"grade.sh.s":100,"grade.all.h":300,"grade.all.s":60,"grade.blend":80,"grade.bal":-40},[[0.03,2.6e-05,0.000257,0.001891,1.0,0.0,0.0],[0.15,0.006142,0.035263,0.13304,1.0,0.0,0.0],[0.3,0.090413,0.167624,0.348263,0.940781,0.059219,0.0],[0.5,0.372134,0.365951,0.544077,0.498149,0.501851,0.0],[0.7,0.687145,0.580664,0.688341,0.027446,0.682581,0.289973],[0.9,0.903526,0.851785,0.899137,0.0,0.09678,0.90322],[0.98,0.98131,0.969745,0.980257,0.0,0.00097,0.99903]]],
  [{"grade.sh.l":-30,"grade.mid.l":20,"grade.hi.l":10,"grade.all.l":-5,"grade.mid.h":120,"grade.mid.s":50,"grade.bal":35,"grade.blend":20},[[0.03,0.000158,0.000158,0.000158,1.0,0.0,0.0],[0.15,0.020351,0.020351,0.020351,1.0,0.0,0.0],[0.3,0.147651,0.172129,0.145029,0.625798,0.374202,0.0],[0.5,0.346763,0.441374,0.337408,0.0,1.0,0.0],[0.7,0.631393,0.633211,0.631182,0.0,0.022058,0.977942],[0.9,0.87134,0.87134,0.87134,0.0,0.0,1.0],[0.98,0.974061,0.974061,0.974061,0.0,0.0,1.0]]],
  [{"grade.lift":60,"grade.hi.h":60,"grade.hi.s":80,"grade.sh.h":240,"grade.sh.s":70},[[0.03,0.004272,0.010466,0.036797,1.0,0.0,0.0],[0.15,0.040865,0.077926,0.158155,1.0,0.0,0.0],[0.3,0.144675,0.2011,0.319274,0.933013,0.066987,0.0],[0.5,0.393396,0.398947,0.409787,0.066987,0.933013,0.0],[0.7,0.627043,0.632077,0.539181,0.0,0.5,0.5],[0.9,0.873564,0.878651,0.794229,0.0,0.0,1.0],[0.98,0.974437,0.975748,0.957117,0.0,0.0,1.0]]],
  [{"grade.sh.h":120,"grade.sh.s":100,"grade.mid.h":180,"grade.mid.s":100,"grade.hi.h":180,"grade.hi.s":100,"grade.all.h":15,"grade.all.s":35},[[0.03,0.000264,0.000432,1e-06,1.0,0.0,0.0],[0.15,0.032994,0.052594,0.000265,1.0,0.0,0.0],[0.3,0.146341,0.202656,0.010967,0.933013,0.066987,0.0],[0.5,0.18009,0.442465,0.378388,0.066987,0.933013,0.0],[0.7,0.450903,0.672543,0.624158,0.0,0.5,0.5],[0.9,0.800795,0.894726,0.87149,0.0,0.0,1.0],[0.98,0.958875,0.979346,0.974064,0.0,0.0,1.0]]],
  ];
  let worst=0, ww=0, sum1=0; NP.forEach(([look,R])=>R.forEach(([t,r,g,b,...w])=>{ const c=LC.gradeTone(look,t), q=LC.gradeWeights(look,t); [r,g,b].forEach((v,i)=>{ worst=Math.max(worst,Math.abs(c[i]-v)); }); w.forEach((v,i)=>{ ww=Math.max(ww,Math.abs(q[i]-v)); }); sum1=Math.max(sum1,Math.abs(q[0]+q[1]+q[2]-1)); }));
  eq('grade: gradeTone is the numpy copy on greys (5 looks × 7 tones, within 1e-4 of an sRGB channel; 1/255 is 3.9e-3)',worst<1e-4,true); if(!(worst<1e-4)) console.log(' worst sRGB difference',worst);
  eq('grade: gradeWeights is the numpy copy and sums to 1',[ww<1e-5,sum1<1e-12],[true,true]);
  const grey=t=>{ const c=LC.gradeTone({},t); return c[0]===c[1]&&c[1]===c[2]?+c[0].toFixed(4):c; };
  eq('grade: no grade, the strip is grey from black to white',[grey(0),grey(0.5),grey(1)],[0,+(1.055*Math.pow(0.125,1/2.4)-0.055).toFixed(4),1]);
  eq('grade: a hue with no amount, Blending and Balance alone do nothing',[LC.gradeTone({'grade.sh.h':210,'grade.blend':90,'grade.bal':-60},0.3),LC.gradeStrip({'grade.hi.h':40},5)],[LC.gradeTone({},0.3),LC.gradeStrip({},5)]);
  eq('grade: colour is nothing at black and white; only Lift raises black',[LC.gradeStrip({'grade.sh.h':210,'grade.sh.s':100,'grade.hi.h':40,'grade.hi.s':100},3).filter((_,i)=>i!==1),LC.gradeTone({'grade.lift':50},0)[0]>0.002],[['rgb(0,0,0)','rgb(255,255,255)'],true]);
  const big=(L,t)=>{ const w=LC.gradeWeights(L,t); return w.indexOf(Math.max(...w)); };
  eq('grade: the region under a tone, and Balance moving it',[big({},0.1),big({},0.55),big({},0.95),big({},0.42),big({'grade.bal':-100},0.42),big({'grade.bal':100},0.42)],[0,1,2,1,0,1]);
  eq('grade: the strip has n colours',LC.gradeStrip({'grade.sh.h':210,'grade.sh.s':40},33).length,33); }
// §9 end
process.exit(bad?1:0);
