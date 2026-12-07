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
// §9 end
process.exit(bad?1:0);
