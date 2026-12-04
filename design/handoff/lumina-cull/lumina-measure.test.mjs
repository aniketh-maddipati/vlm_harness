// node lumina-measure.test.mjs
// LuminaMeasure.seeL: tilt (degrees), clutter (0 … 1), grain (grey levels rms) on synthetic luminance planes, no canvas.
// Judged on real previews in Tools/asksee/README.md (mehendi-copy + shanghai-copy, 20 photos a measure, held out).
import fs from 'node:fs';
import vm from 'node:vm';
const win={}; vm.runInNewContext(fs.readFileSync(new URL('./lumina-measure.js',import.meta.url),'utf8'),{window:win,document:{},Math,Float32Array,Float64Array,Uint32Array,Uint8Array,Array});
const M=win.LuminaMeasure;
let bad=0; const ok=(n,c,got)=>{ console.log(c?'ok  ':'FAIL',n,c?'':JSON.stringify(got)); if(!c) bad++; };
const W=1200,H=800;
// seeded normal noise
let s=7; const rnd=()=>{ s=(s*1664525+1013904223)>>>0; return s/4294967296; }, gauss=()=>Math.sqrt(-2*Math.log(rnd()+1e-12))*Math.cos(2*Math.PI*rnd());
const plane=f=>{ const L=new Float32Array(W*H); for(let y=0;y<H;y++) for(let x=0;x<W;x++) L[y*W+x]=Math.min(255,Math.max(0,f(x,y))); return L; };
const rad=d=>d*Math.PI/180;

// plumb lines (posts, door frames) leaning by a: the frame is turned by -a
for(const a of [0,1.5,4,-3,8]){ const c=Math.cos(rad(a)), sn=Math.sin(rad(a));
  const L=plane((x,y)=>{ const u=x*c+y*sn, d=((u%90)+90)%90-45; return 60+140*Math.exp(-d*d/72); }), r=M.seeL(L,W,H); // antialiased: a binary line is a staircase of plumb steps
  ok(`plumb lines leaning ${a}° read ${-a}° (from plumb lines)`,r.tilt!=null&&Math.abs(r.tilt+a)<=0.5&&r.tiltBy==='plumb',r); }
// lines thinner than a pixel at 512 px (string lights) lean toward the pixel grid: the sign holds, the size reads up to 20 % low
for(const a of [4,-8]){ const c=Math.cos(rad(a)), sn=Math.sin(rad(a));
  const r=M.seeL(plane((x,y)=>{ const u=x*c+y*sn, d=((u%90)+90)%90-45; return 60+140*Math.exp(-d*d/8); }),W,H);
  ok(`hair-thin lines leaning ${a}°: sign right, within 20 %`,r.tilt!=null&&Math.sign(r.tilt)===-Math.sign(a)&&Math.abs(r.tilt+a)<=0.2*Math.abs(a),r); }
// a horizon alone: one level line
for(const a of [2,-5]){ const t=Math.tan(rad(a));
  const L=plane((x,y)=>125-55*Math.tanh(((y-H/2-(x-W/2)*t)*Math.cos(rad(a)))/1.2)), r=M.seeL(L,W,H);
  ok(`a horizon falling ${a}° to the right reads ${-a}°`,r.tilt!=null&&Math.abs(r.tilt+a)<=0.5&&r.tiltBy==='level',r); }
// nothing straight: soft blobs → no tilt, little clutter
{ const L=plane((x,y)=>128+50*Math.sin(x/97)*Math.cos(y/71)), r=M.seeL(L,W,H);
  ok('soft blobs: tilt null, clutter < 0.1',r.tilt===null&&r.clutter<0.1,r); }
// one thing on plain ground vs edges everywhere
{ const one=M.seeL(plane((x,y)=>Math.hypot(x-600,y-400)<120?200:90),W,H);
  const busy=M.seeL(plane((x,y)=>((x>>3)+(y>>3))%2?40:210),W,H);
  ok('a disc on plain ground: clutter < 0.1',one.clutter<0.1,one);
  ok('a fine checkerboard: clutter ≥ 0.75',busy.clutter>=0.75,busy); }
// grain: flat grey plus noise of known σ reads about σ; flat with no noise reads ~0
for(const sg of [0,1,3]){ const L=plane((x,y)=>128+(sg?sg*gauss():0)), r=M.seeL(L,W,H);
  ok(`flat grey + noise σ ${sg} reads ${sg} ± 15 %`,r.grain!=null&&Math.abs(r.grain-sg)<=Math.max(0.1,0.15*sg),r); }
// grain ignores black and white: a clipped plane has nothing to read
{ const r=M.seeL(plane(()=>250),W,H); ok('a white plane: grain null',r.grain===null,r); }
// texture on part of the frame does not read as grain (a lawn beside a wall)
{ const L=plane((x,y)=>x<W*0.35?128+40*Math.sin(x*2.1)*Math.sin(y*1.7):128+0.6*gauss()), r=M.seeL(L,W,H);
  ok('texture on a third of the frame, the rest σ 0.6: grain < 1',r.grain!=null&&r.grain<1,r); }
// the catalogue's names (ask-reason): noise 0 … 1 from grain, tilt kept signed, null passes through
{ const f=M.fields({tilt:-2.3,tiltConf:0.3,clutter:0.81,grain:0.85,flat:400}), g=M.fields({tilt:null,tiltConf:0,clutter:0.1,grain:null,flat:0});
  ok('fields: tilt, clutter, noise (grain 0.85 → 0.225), seeConf',f.tilt===-2.3&&f.clutter===0.81&&f.noise===0.225&&f.seeConf.tilt===0.6&&f.seeConf.noise===1,f);
  ok('fields: nothing measured stays null',g.tilt===null&&g.noise===null&&g.seeConf.tilt===0&&M.fields(null)===null&&M.cached('nope')===null,g); }
console.log(bad?`${bad} FAILED`:'all ok'); process.exit(bad?1:0);
