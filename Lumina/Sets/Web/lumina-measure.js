// Shared pixel measurements for Lumina Cull. No models, no verdicts.
// measure(img, M, {masks}) -> {sharp, sx, sy, hi, hiAll, lo, grid(8×8, 1 = sharpest cell), hash, aniso, motionDir, subj, peak?, clip?, blown? (opt.blown)}
(function(){
  function measure(im, M, opt){ opt=opt||{}; const masks=opt.masks!==false;
    const W0=im.naturalWidth||im.width, H0=im.naturalHeight||im.height, sc=Math.min(1,M/Math.max(W0,H0)), W=Math.max(8,Math.round(W0*sc)), H=Math.max(8,Math.round(H0*sc));
    const cv=document.createElement('canvas'); cv.width=W; cv.height=H; const x=cv.getContext('2d',{willReadFrequently:true}); x.drawImage(im,0,0,W,H);
    const d=x.getImageData(0,0,W,H).data, N=W*H, L=new Float32Array(N), lap=new Float32Array(N);
    for(let i=0;i<N;i++) L[i]=0.2126*d[i*4]+0.7152*d[i*4+1]+0.0722*d[i*4+2];
    let sum=0,cnt=0,gx2=0,gy2=0;
    for(let y=1;y<H-1;y++) for(let q=1;q<W-1;q++){ const i=y*W+q, v=Math.abs(4*L[i]-L[i-1]-L[i+1]-L[i-W]-L[i+W]); lap[i]=v; sum+=v*v; cnt++; const dx=L[i+1]-L[i-1], dy=L[i+W]-L[i-W]; gx2+=dx*dx; gy2+=dy*dy; }
    const aniso=Math.abs(gx2-gy2)/Math.max(1,gx2+gy2), motionDir=gx2>gy2?'v':'h';
    const hist=new Uint32Array(256); for(let i=0;i<N;i++) hist[Math.min(255,lap[i]|0)]++; let acc=0,thr=255; for(let v=255;v>=0;v--){ acc+=hist[v]; if(acc>=N*0.03){ thr=v; break; } } thr=Math.max(thr,18);
    const G=8, cell=new Float32Array(G*G); let best=-1,bx=3,by=3;
    for(let gy=0;gy<G;gy++) for(let gx=0;gx<G;gx++){ const x0=Math.floor(gx*W/G),x1=Math.floor((gx+1)*W/G),y0=Math.floor(gy*H/G),y1=Math.floor((gy+1)*H/G); let t=0; for(let y=y0;y<y1;y++) for(let q=x0;q<x1;q++) t+=lap[y*W+q]; t/=Math.max(1,(x1-x0)*(y1-y0)); cell[gy*G+gx]=t; if(t>best){ best=t; bx=gx; by=gy; } }
    const thrC=best*0.45, seen=new Uint8Array(G*G), st=[by*G+bx]; seen[st[0]]=1; let x0=bx,x1=bx,y0=by,y1=by;
    while(st.length){ const k=st.pop(), cy=(k/G)|0, cx=k%G; x0=Math.min(x0,cx); x1=Math.max(x1,cx); y0=Math.min(y0,cy); y1=Math.max(y1,cy); [[cx+1,cy],[cx-1,cy],[cx,cy+1],[cx,cy-1]].forEach(([nx,ny])=>{ if(nx<0||ny<0||nx>=G||ny>=G) return; const nk=ny*G+nx; if(seen[nk]||cell[nk]<thrC) return; seen[nk]=1; st.push(nk); }); }
    const subj={x:x0/G*100,y:y0/G*100,w:(x1-x0+1)/G*100,h:(y1-y0+1)/G*100}, mean=sum/Math.max(1,cnt);
    let hi=0,lo=0,hiAll=0, peak='', clip='', blown='';
    if(masks){ const pk=x.createImageData(W,H), cl=x.createImageData(W,H), P=pk.data, C=cl.data;
      for(let i=0;i<N;i++){ const o=i*4; if(lap[i]>=thr){ P[o]=255; P[o+1]=36; P[o+2]=36; P[o+3]=255; } if(d[o]>=250||d[o+1]>=250||d[o+2]>=250){ hi++; if(d[o]>=250&&d[o+1]>=250&&d[o+2]>=250) hiAll++; C[o]=255; C[o+1]=36; C[o+2]=36; C[o+3]=235; } else if(L[i]<=6){ lo++; C[o]=36; C[o+1]=110; C[o+2]=255; C[o+3]=235; } }
      x.putImageData(pk,0,0); peak=cv.toDataURL('image/png'); x.putImageData(cl,0,0); clip=cv.toDataURL('image/png');
      if(opt.blown){ const bl=x.createImageData(W,H), Bd=bl.data; for(let i=0;i<N;i++){ const o=i*4; if(d[o]>=250||d[o+1]>=250||d[o+2]>=250){ Bd[o]=Bd[o+1]=Bd[o+2]=Bd[o+3]=255; } } x.putImageData(bl,0,0); blown=cv.toDataURL('image/png'); } /* blown only (opt.blown): a mask for the tile's stripes */ }
    else { for(let i=0;i<N;i++){ const o=i*4; if(d[o]>=250||d[o+1]>=250||d[o+2]>=250){ hi++; if(d[o]>=250&&d[o+1]>=250&&d[o+2]>=250) hiAll++; } else if(L[i]<=6) lo++; } }
    const hc=document.createElement('canvas'); hc.width=9; hc.height=8; const hx=hc.getContext('2d',{willReadFrequently:true}); hx.drawImage(im,0,0,9,8); const hd=hx.getImageData(0,0,9,8).data; let hash='';
    for(let y=0;y<8;y++) for(let q=0;q<8;q++){ const a=(y*9+q)*4; hash+=(hd[a]+hd[a+1]+hd[a+2])>(hd[a+4]+hd[a+5]+hd[a+6])?'1':'0'; }
    return {sharp:mean,sx:Math.round((bx+0.5)/G*100),sy:Math.round((by+0.5)/G*100),peak,clip,blown,hi:hi/N*100,hiAll:hiAll/N*100,lo:lo/N*100,grid:Array.from(cell,v=>best>0?v/best:0),G,hash,aniso,motionDir,subj,W,H}; }
  // Current thresholds used by Cull v2's displays. Harness reports agreement at these and sweeps alternatives.
  const T={ softRel:0.30, motionSome:0.15, motionStreak:0.40, blownPct:0.5, crushedPct:2.0 };
  function motionClass(a){ const m=Math.max(0,(a.aniso-T.motionSome)/(T.motionStreak-T.motionSome+1e-9)); return m<=0?'steady':m<1?'some':'streaked'; }
  // see: three cheap measures the ask line reasons over (ask-see, 2026-12-04), on the embedded preview as stored, no model.
  //   tilt    degrees, -12 … 12, + = the level lines rise to the right (turn clockwise to level); null when the photo has too few straight lines to say
  //   clutter 0 … 1, the share of pixels on an edge at 512 px, over 0.6 (0 = one thing on plain ground, ≥ 0.75 busy, < 0.35 clean); spread: share of a 6 × 6 grid holding edges
  //   grain   grey levels rms (0 … 255 scale; ≲ 0.8 clean, ≥ 0.9 grain shows in the preview): the fine residual on the flattest blocks (their 25th percentile); null when nothing is flat
  // seeL(L, W, H) is the maths on a luminance plane (0 … 255), testable without a canvas; see(img) draws the preview at its own size (≤ 2048 long edge).
  const SEE={ small:512, lineCoh:0.8, lineMag:24, tiltMax:12, tiltBin:0.25, tiltMinShare:0.004, tiltMinPeak:0.15, plumbShare:0.25, horizonPeak:0.35, edgeMag:48, edgeFull:0.60, cells:6, cellOn:0.06, block:16, flatMax:2.5, flatShare:0.2, flatMin:8, grainAt:0.25, v:1 };
  function down(L,W,H,M){ const f=Math.max(1,Math.ceil(Math.max(W,H)/M)), w=Math.floor(W/f), h=Math.floor(H/f), o=new Float32Array(w*h), k=1/(f*f);
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){ let t=0; for(let j=0;j<f;j++){ const r=(y*f+j)*W+x*f; for(let i=0;i<f;i++) t+=L[r+i]; } o[y*w+x]=t*k; } return {L:o,W:w,H:h}; }
  function box(a,W,H,r){ // separable box mean of radius r, edges clamped
    const t=new Float32Array(W*H), o=new Float32Array(W*H), n=2*r+1;
    for(let y=0;y<H;y++){ let s=0; const b=y*W; for(let i=-r;i<=r;i++) s+=a[b+Math.min(W-1,Math.max(0,i))]; for(let x=0;x<W;x++){ t[b+x]=s/n; s+=a[b+Math.min(W-1,x+r+1)]-a[b+Math.max(0,x-r)]; } }
    for(let x=0;x<W;x++){ let s=0; for(let i=-r;i<=r;i++) s+=t[Math.min(H-1,Math.max(0,i))*W+x]; for(let y=0;y<H;y++){ o[y*W+x]=s/n; s+=t[Math.min(H-1,y+r+1)*W+x]-t[Math.max(0,y-r)*W+x]; } }
    return o; }
  function seeL(L,W,H){ const S=SEE, d=down(L,W,H,S.small), l=d.L, w=d.W, h=d.H, N=w*h;
    const gx=new Float32Array(N), gy=new Float32Array(N), mag=new Float32Array(N);
    for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){ const i=y*w+x;
      const a=l[i-w-1],b=l[i-w],c=l[i-w+1],dd=l[i-1],f=l[i+1],g=l[i+w-1],hh=l[i+w],k=l[i+w+1];
      gx[i]=(c+2*f+k)-(a+2*dd+g); gy[i]=(g+2*hh+k)-(a+2*b+c); mag[i]=Math.hypot(gx[i],gy[i]); }
    // clutter: share of edge pixels (saturating at edgeFull) × share of a cells×cells grid holding edges
    const C=S.cells, cn=new Float32Array(C*C), ct=new Float32Array(C*C); let e=0;
    for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){ const c=Math.min(C-1,(y*C/h)|0)*C+Math.min(C-1,(x*C/w)|0); ct[c]++; if(mag[y*w+x]>S.edgeMag){ e++; cn[c]++; } }
    const edges=e/Math.max(1,(w-2)*(h-2)); let on=0; for(let c=0;c<C*C;c++) if(cn[c]/Math.max(1,ct[c])>S.cellOn) on++;
    const spread=on/(C*C), clutter=Math.min(1,edges/S.edgeFull); // the edge share alone: judged 2026-12-04 it follows the eye (ρ 0.82) better than edges × spread (0.69)
    // tilt: the structure tensor's orientation where it is line-like, folded onto ±45° (level and plumb lines count alike), the histogram's peak near 0
    const jxx=new Float32Array(N), jyy=new Float32Array(N), jxy=new Float32Array(N);
    for(let i=0;i<N;i++){ jxx[i]=gx[i]*gx[i]; jyy[i]=gy[i]*gy[i]; jxy[i]=gx[i]*gy[i]; }
    const Bxx=box(jxx,w,h,2), Byy=box(jyy,w,h,2), Bxy=box(jxy,w,h,2), nb=Math.round(2*S.tiltMax/S.tiltBin)+1, hV=new Float64Array(nb), hH=new Float64Array(nb); let lines=0, mV=0, mH=0;
    for(let y=2;y<h-2;y++) for(let x=2;x<w-2;x++){ const i=y*w+x; if(mag[i]<S.lineMag) continue; const xx=Bxx[i], yy=Byy[i], xy=Bxy[i], tr=xx+yy; if(tr<=0) continue;
      const coh=Math.sqrt((xx-yy)*(xx-yy)+4*xy*xy)/tr; if(coh<S.lineCoh) continue;
      const phi=0.5*Math.atan2(2*xy,xx-yy)*180/Math.PI; let dl=((phi+45)%90+90)%90-45; if(Math.abs(dl)>S.tiltMax) continue;
      const b=Math.round((dl+S.tiltMax)/S.tiltBin), wt=Math.sqrt(mag[i]); lines++;
      if(Math.abs(phi)<45){ const cw=wt*(1-0.7*Math.abs(x-w/2)/(w/2)); hV[b]+=cw; mV+=cw; } else { hH[b]+=wt; mH+=wt; } } // plumb lines (gradient across: |φ| < 45°) near the middle converge least when the camera looks up or down
    // plumb lines lead when there are enough of them: level lines in a photo also run into the distance (a railing, a road), so alone
    // they count only as a horizon, one line holding most of them (judged 2026-12-04: 0 of 5 tilts read off level lines were right, 7 of 7 off plumb lines)
    const useV=mV>=S.plumbShare*(mV+mH), hist=useV?hV:hH, mass=useV?mV:mH;
    let tilt=null, tiltConf=0;
    if(lines>=S.tiltMinShare*N && mass>0){ const sm=new Float64Array(nb), sg=3; // gaussian, σ = 3 bins (0.75°)
      for(let i=0;i<nb;i++){ let t=0; for(let k=-3*sg;k<=3*sg;k++){ const j=i+k; if(j>=0&&j<nb) t+=hist[j]*Math.exp(-k*k/(2*sg*sg)); } sm[i]=t; }
      let bi=0; for(let i=1;i<nb;i++) if(sm[i]>sm[bi]) bi=i;
      let pk=0; for(let k=-3;k<=3;k++){ const j=bi+k; if(j>=0&&j<nb) pk+=hist[j]; } tiltConf=pk/mass;
      // sub-bin: the centroid of the peak's own bins
      let cs=0,cw=0; for(let k=-4;k<=4;k++){ const j=bi+k; if(j>=0&&j<nb){ cs+=hist[j]*(j*S.tiltBin-S.tiltMax); cw+=hist[j]; } }
      if(tiltConf>=(useV?S.tiltMinPeak:S.horizonPeak)) tilt=Math.round(-(cw>0?cs/cw:bi*S.tiltBin-S.tiltMax)*10)/10; }
    // grain: on the full plane, the residual of a 3×3 mean on blocks whose 5×5-smoothed picture barely moves, mid-greys only
    const b3=box(L,W,H,1), b5=box(L,W,H,2), B=S.block, bw=Math.floor(W/B), bh=Math.floor(H/B), blocks=[];
    for(let by=0;by<bh;by++) for(let bx=0;bx<bw;bx++){ let s=0,s2=0,r2=0,m=0; const n=B*B;
      for(let y=by*B;y<by*B+B;y++) for(let x=bx*B;x<bx*B+B;x++){ const i=y*W+x, v=b5[i], r=L[i]-b3[i]; s+=v; s2+=v*v; r2+=r*r; m+=L[i]; }
      const mean=m/n, st=Math.sqrt(Math.max(0,s2/n-(s/n)*(s/n))); if(mean<16||mean>235) continue; blocks.push([st,Math.sqrt(r2/n/(8/9))]); }
    blocks.sort((a,b)=>a[0]-b[0]); const take=blocks.filter((b,k)=>b[0]<=S.flatMax||k<blocks.length*S.flatShare).filter(b=>b[0]<=S.flatMax*2).map(b=>b[1]).sort((a,b)=>a-b);
    const grain=take.length>=S.flatMin?Math.round(take[Math.floor(take.length*S.grainAt)]*100)/100:null; // a low quantile: noise is on every flat block, texture (a lawn, a step) only on some
    return {tilt,tiltBy:tilt==null?null:useV?'plumb':'level',tiltConf:Math.round(tiltConf*100)/100,clutter:Math.round(clutter*1000)/1000,edges:Math.round(edges*1000)/1000,spread:Math.round(spread*100)/100,grain,flat:take.length,v:S.v}; }
  function see(im,M){ M=M||2048; const W0=im.naturalWidth||im.width, H0=im.naturalHeight||im.height, sc=Math.min(1,M/Math.max(W0,H0)), W=Math.max(16,Math.round(W0*sc)), H=Math.max(16,Math.round(H0*sc));
    const cv=document.createElement('canvas'); cv.width=W; cv.height=H; const x=cv.getContext('2d',{willReadFrequently:true}); x.drawImage(im,0,0,W,H);
    const d=x.getImageData(0,0,W,H).data, L=new Float32Array(W*H); for(let i=0;i<W*H;i++) L[i]=0.2126*d[i*4]+0.7152*d[i*4+1]+0.0722*d[i*4+2];
    return seeL(L,W,H); }
  // seeMany([{id, src}], {each(id, r), stop()}) → Promise<{id: r | null}>: see() over many previews, one photo at a time, a macrotask
  // between photos (~45 ms each at 1616 px, so keys and scrolling never wait more than one photo), cached by src for the page's life.
  // null where the preview didn't load. Works with AI off and in every build: no model, no bridge op, the page's own image URLs.
  const seen=new Map();
  function seeMany(list,o){ o=o||{}; const out={}, todo=(Array.isArray(list)?list:[]).filter(x=>x&&x.src!=null);
    const load=src=>new Promise(res=>{ const im=new Image(); im.crossOrigin='anonymous'; im.onload=()=>res(im); im.onerror=()=>res(null); im.src=src; });
    let at=0; const next=()=>{ if(at>=todo.length||(o.stop&&o.stop())) return Promise.resolve(out); const x=todo[at++];
      const done=r=>{ out[x.id]=r; if(typeof o.each==='function'){ try{ o.each(x.id,r); }catch(_){} } return new Promise(res=>setTimeout(res,0)).then(next); };
      if(seen.has(x.src)) return done(seen.get(x.src));
      return load(x.src).then(im=>{ let r=null; if(im){ try{ r=see(im); }catch(_){ r=null; } } if(r) seen.set(x.src,r); return done(r); }); };
    return next(); }
  // fields(r): a see() result as the ask line's catalogue reads it on askItems (ask-reason's names): tilt (signed degrees, null = can't say),
  // clutter (0 … 1), noise (0 … 1: grain 0.4 → 0, 2.4 → 1; grainy ≥ 0.22, i.e. grain 0.85), seeConf {tilt, noise} (0 … 1). cached(src): the
  // fields of a preview seeMany already measured, else null (synchronous, for askItems).
  const fields=r=>r?{tilt:r.tilt,clutter:r.clutter,noise:r.grain==null?null:Math.round(Math.min(1,Math.max(0,(r.grain-0.4)/2))*1000)/1000,seeConf:{tilt:r.tilt==null?0:Math.min(1,r.tiltConf/0.5),noise:r.grain==null?0:Math.min(1,r.flat/200)}}:null;
  const cached=src=>fields(seen.get(src)||null);
  window.LuminaMeasure={measure,T,motionClass,see,seeL,seeMany,fields,cached,SEE};
})();
