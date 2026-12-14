// Lumina core: pure logic shared by the design prototype and the app. No UI.
// Browser-only: measure() needs a canvas, zip() returns a Blob. Edit here; the prototype loads this file.
(function(g){
let _crcT=null;

// ARW / DNG (TIFF) header → capture time, exposure, focal length, EV comp, ISO, orientation,
// and the largest embedded JPEG preview [offset, length].
function parseHead(u8,size){ if(!u8||u8.length<8) return null; const dv=new DataView(u8.buffer,u8.byteOffset,u8.byteLength), le=u8[0]===0x49&&u8[1]===0x49; if(!le&&!(u8[0]===0x4d&&u8[1]===0x4d)) return null;
    const g16=o=>dv.getUint16(o,le), g32=o=>dv.getUint32(o,le), in_=o=>o>=0&&o+4<=u8.length; const seen=new Set(), jpgs=[], parts=[], rgbs=[], o={};
    const arr=(type,cnt,vo)=>{ const sz=type===3?2:4, p=cnt*sz>4?g32(vo):vo, out=[]; if(cnt>4096) return null; for(let k=0;k<cnt;k++){ const q=p+k*sz; if(q+sz>u8.length) return null; out.push(sz===2?g16(q):g32(q)); } return out; };
    const str=(p,n)=>{ let s=''; for(let i=0;i<n&&p+i<u8.length;i++){ const c=u8[p+i]; if(!c) break; s+=String.fromCharCode(c); } return s.trim(); };
    const rat=(p,signed)=>in_(p+4)?(signed?dv.getInt32(p,le)/dv.getInt32(p+4,le):g32(p)/g32(p+4)):null;
    const walk=(off,d)=>{ if(!off||seen.has(off)||d>6||off+2>u8.length) return; seen.add(off); const n=g16(off); if(n===0||n>1000||off+2+n*12+4>u8.length) return; let jo=0,jl=0,cmp=0,nst=-1,so=0,sl=0,soA=null,slA=null,toA=null,tlA=null,tw=0,th=0,iw=0,ih=0,spp=0,bps=0,pm=0,rps=0; const subs=[];
      for(let i=0;i<n;i++){ const e=off+2+i*12, tag=g16(e), type=g16(e+2), cnt=g32(e+4), vo=e+8, val=()=>(type===3&&cnt===1)?g16(vo):g32(vo), sp=()=>cnt>4?g32(vo):vo;
        if(tag===0x0201) jo=val(); else if(tag===0x0202) jl=val(); else if(tag===0x8769) subs.push(val()); else if(tag===0x014A){ if(cnt===1) subs.push(g32(vo)); else { const p=g32(vo); for(let k=0;k<cnt&&k<8&&in_(p+k*4);k++) subs.push(g32(p+k*4)); } } else if(tag===0x0103) cmp=val(); else if(tag===0x00FE) nst=val(); else if(tag===0x0111&&cnt===1) so=val(); else if(tag===0x0117&&cnt===1) sl=val(); else if(tag===0x010F&&!o.make) o.make=str(sp(),cnt); else if(tag===0xA405&&!o.fl35) o.fl35=val(); else if(tag===0xC612) o.dng=true;
        else if(tag===0x9003&&!o.date) o.date=str(sp(),cnt); else if(tag===0x829A) o.exp=rat(g32(vo)); else if(tag===0x920A) o.fl=rat(g32(vo)); else if(tag===0x9204) o.ev=rat(g32(vo),true); else if(tag===0x8827) o.iso=val(); else if(tag===0xA434&&!o.lens) o.lens=str(sp(),cnt); else if(tag===0xA431&&!o.serial) o.serial=str(sp(),cnt); else if(tag===0x8822) o.program=val(); else if(tag===0xA403) o.wb=val(); else if(tag===0x9209) o.flash=val()&1; else if(tag===0x0112&&!o.orient) o.orient=val(); else if(tag===0x927C&&!o._mn) o._mn=[sp(),cnt]; else if(tag===0x829D&&!o.fnum) o.fnum=rat(g32(vo)); else if(tag===0x0110&&!o.model) o.model=str(sp(),cnt); else if(tag===0xA002&&!o.w) o.w=val(); else if(tag===0xA003&&!o.h) o.h=val();
        if(tag===0x0111) soA=arr(type,cnt,vo); else if(tag===0x0117) slA=arr(type,cnt,vo); else if(tag===0x0144) toA=arr(type,cnt,vo); else if(tag===0x0145) tlA=arr(type,cnt,vo); else if(tag===0x0142) tw=val(); else if(tag===0x0143) th=val(); else if(tag===0x0100) iw=val(); else if(tag===0x0101) ih=val(); else if(tag===0x0115) spp=val(); else if(tag===0x0102) bps=cnt===1?val():((arr(type,cnt,vo)||[0])[0]); else if(tag===0x0106) pm=val(); else if(tag===0x0116) rps=val(); }
      // previews in pieces (tiled or multi-strip JPEG) and uncompressed 8-bit RGB thumbnails (Android DngCreator IFD0)
      const fit=L=>L.every(([a,b])=>a&&b&&a+b<=size);
      if((cmp===6||cmp===7)&&nst===1&&iw&&ih){ if(toA&&tlA&&toA.length===tlA.length&&tw&&th){ const L=toA.map((x,i)=>[x,tlA[i]]); if(fit(L)) parts.push({parts:L,w:iw,h:ih,tw,th,tiled:true}); } else if(soA&&slA&&soA.length>1&&soA.length===slA.length){ const L=soA.map((x,i)=>[x,slA[i]]); if(fit(L)) parts.push({parts:L,w:iw,h:ih,rps:rps||Math.ceil(ih/soA.length),tiled:false}); } }
      if(cmp===1&&nst===1&&pm===2&&(spp===3||spp===4)&&bps===8&&iw&&ih&&soA&&slA&&soA.length===slA.length){ const L=soA.map((x,i)=>[x,slA[i]]); if(fit(L)) rgbs.push({parts:L,w:iw,h:ih,spp}); }
      if(jo&&jl&&jo+jl<=size&&(!in_(jo)||u8[jo]===0xFF&&u8[jo+1]===0xD8)) jpgs.push([jo,jl]); if((cmp===6||cmp===7)&&nst===1&&so&&sl&&so+sl<=size&&(!in_(so)||u8[so]===0xFF&&u8[so+1]===0xD8)) jpgs.push([so,sl]); subs.forEach(s=>walk(s,d+1)); walk(g32(off+2+n*12),d+1); };
    walk(g32(4),0); jpgs.sort((a,b)=>b[1]-a[1]); o.preview=jpgs[0]||null; o.previews=jpgs.slice(0,4); const area=x=>x.w*x.h; parts.sort((a,b)=>area(b)-area(a)); rgbs.sort((a,b)=>area(b)-area(a)); o.pvParts=o.preview?null:parts[0]||null; o.pvRGB=o.preview?null:rgbs[0]||null;
    o.bytes=size||null; ['fnum','model','make','fl35','w','h','lens','serial','program','wb','flash','ev','dng'].forEach(k=>{ if(o[k]===undefined) o[k]=null; }); Object.assign(o,{releaseMode2:null,seqImage:null,seqLength:null,shotSincePower:null,focusMode:null,seqNumber:null,style:null,af:null}); if(o._mn) try{ sonyMN(u8,dv,le,o._mn[0],o); }catch(_){} delete o._mn; return o; }
// Preview from pieces (pvParts) or, failing that, the uncompressed RGB thumbnail (pvRGB, low-res stand-in) → JPEG Blob. Browser only.
async function assemblePreview(f,m){ const rd=async(o,l)=>new Uint8Array(await f.slice(o,o+l).arrayBuffer()), out=c=>new Promise(r=>c.toBlob(r,'image/jpeg',0.9));
  if(m.pvParts) try{ const P=m.pvParts, c=document.createElement('canvas'); c.width=P.w; c.height=P.h; const x=c.getContext('2d'), across=P.tiled?Math.ceil(P.w/P.tw):1;
    for(let i=0;i<P.parts.length;i++){ const [o,l]=P.parts[i], b=await rd(o,l); if(b[0]!==0xFF||b[1]!==0xD8) throw 0; const bm=await createImageBitmap(new Blob([b],{type:'image/jpeg'})); x.drawImage(bm,P.tiled?(i%across)*P.tw:0,P.tiled?Math.floor(i/across)*P.th:i*P.rps); bm.close(); }
    return {blob:await out(c),low:false}; }catch(_){}
  if(m.pvRGB){ const R=m.pvRGB, n=R.w*R.h, buf=new Uint8Array(n*R.spp); let p=0; for(const [o,l] of R.parts){ if(p>=buf.length) break; const b=await rd(o,Math.min(l,buf.length-p)); buf.set(b,p); p+=b.length; } if(p<buf.length) return null;
    const c=document.createElement('canvas'); c.width=R.w; c.height=R.h; const x=c.getContext('2d'), id=x.createImageData(R.w,R.h); for(let i=0;i<n;i++){ const s=i*R.spp, d=i*4; id.data[d]=buf[s]; id.data[d+1]=buf[s+1]; id.data[d+2]=buf[s+2]; id.data[d+3]=255; } x.putImageData(id,0,0); return {blob:await out(c),low:true}; }
  return null; }
// Sony MakerNote (with or without the "SONY DSC " header; IFD at +12 or +0). 0x9400 layout is checked on the stored first byte. 0x9400 SequenceImageNumber counts from 0 (+1 here, null for singles); 0xB04A counts from 1 (0 = single). Plain tags: 0xB049 ReleaseMode, 0xB04A SequenceNumber, 0x201B FocusMode. Enciphered 0x9400 (Tag9400c layout, bodies from ~2017):
// 0x09 ReleaseMode2, 0x0A ShotNumberSincePowerUp, 0x12 SequenceImageNumber, 0x1E SequenceLength. Anything that doesn't sanity-check stays null.
let _sonyDec=null;
function sonyMN(u8,dv,le,mo,o){ if(mo+14>u8.length) return; const hdr=String.fromCharCode(...u8.subarray(mo,mo+4))==='SONY'; const ifd=hdr?mo+12:mo, g16=p=>dv.getUint16(p,le), g32=p=>dv.getUint32(p,le), n=g16(ifd); if(!n||n>400||ifd+2+n*12>u8.length) return;
  for(let i=0;i<n;i++){ const e=ifd+2+i*12, tag=g16(e), type=g16(e+2), cnt=g32(e+4), vo=e+8, v16=()=>type===3?g16(vo):type===4?g32(vo):u8[vo];
    if(tag===0xB04A) o.seqNumber=v16(); else if(tag===0x201B) o.focusMode=u8[vo]; else if((tag===0x2027||tag===0x204A&&!o._af)&&type===3&&cnt===4){ const p=g32(vo); if(p+8<=u8.length){ const w=g16(p),h=g16(p+2),x=g16(p+4),y=g16(p+6); if(w>0&&h>0&&x<=w&&y<=h) o._af=[x/w,y/h]; } } else if(tag===0xB020&&type===2&&cnt>1&&cnt<=64){ const p=cnt<=4?vo:g32(vo); if(p+cnt<=u8.length){ const s=String.fromCharCode(...u8.subarray(p,p+cnt)).replace(/\0[\s\S]*$/,'').trim(); if(s) o.style=s; } } else if(tag===0x9400&&cnt>=0x20){ const p=g32(vo); if(p+0x20>u8.length) continue;
      if(!_sonyDec){ _sonyDec=new Uint8Array(256); for(let c=0;c<256;c++) _sonyDec[c]=c; for(let c=0;c<249;c++) _sonyDec[(c*c*c)%249]=c; }
      const d=Array.from(u8.subarray(p,p+0x20),x=>_sonyDec[x]), u32=k=>(le?d[k]|d[k+1]<<8|d[k+2]<<16|d[k+3]<<24:d[k]<<24|d[k+1]<<16|d[k+2]<<8|d[k+3])>>>0;
      if([0x23,0x24,0x26,0x28,0x31,0x32,0x33].includes(u8[p])){ const si=u32(0x12), sl=d[0x1E], sp=u32(0x0A);
        o.releaseMode2=d[0x09]<64?d[0x09]:null; o.seqImage=sl>1&&si<100000?si+1:null; o.seqLength=sl>0?sl:null; o.shotSincePower=sp>0&&sp<1e7?sp:null; } } }
  if(o.seqImage==null&&o.seqNumber!=null&&o.seqNumber<65535) o.seqImage=o.seqNumber||null;
  // 0x2027 FocusLocation (0x204A FocusLocation2 where it is missing): the sensor's width, height and the AF point's x, y, as stored; here 0–1 and turned upright with the photo
  if(o._af){ const [x,y]=o._af, r=v=>Math.round(v*10000)/10000, t=o.orient===3?[1-x,1-y]:o.orient===6?[1-y,x]:o.orient===8?[y,1-x]:[x,y]; o.af=[r(t[0]),r(t[1])]; } delete o._af; }

// Preview bitmap → mean luminance 0–1, Laplacian variance (focus), % clipped pixels (clip: all three channels at 250 or more;
// hi: any channel, the measure the large view reports as 'clipped').
// The sharpest-patch level under which a single frame has nothing sharp (measure's spot, luma 0-255, 360 px wide).
const SOFT_SPOT=250;
// Faces in a frame (a list item's optional faces: [{box:[x,y,w,h] 0-1, quality 0-1, eyes}], as lumina.faces gives them):
// the faces of size (box area ≥ FACE_MIN of the frame), whether any has its eyes shut (the less open eye's height over
// width under EYES_SHUT) and their mean Vision capture quality. null when the frame has no face of size or none was read.
const FACE_MIN=0.004, EYES_SHUT=0.15;
function eyesOf(F){ const L=(Array.isArray(F)?F:[]).filter(x=>x&&Array.isArray(x.box)&&(+x.box[2]||0)*(+x.box[3]||0)>=FACE_MIN); if(!L.length) return null;
  return {n:L.length,shut:L.some(x=>typeof x.eyes==='number'&&isFinite(x.eyes)&&x.eyes<EYES_SHUT),q:L.reduce((t,x)=>t+(+x.quality||0),0)/L.length}; }
// A stack's frames that look worth keeping (G[gid].good, best first): clean (not soft, blown, shaken, eyes shut) and at least
// GOOD_FOCUS of the stack's sharpest. The first clean frame always is. Measured on culleval 2026-12-03 (A15 stacks).
const GOOD_FOCUS=0.9;
// A burst stack looks soft ("looks soft, skip?", G[gid].soft, autoGroups[].soft) when even its sharpest patch (max spot) is
// under the shoot's STACK_SOFT_PCT percentile of every measured frame's spot: relative to the shoot, since one absolute cut
// (1650) named a third of Death Valley. culleval 2026-12-04, per burst stack: 12 named, 1 with a keep. Singles never.
const STACK_SOFT_PCT=0.1;
// p-th quantile (0..1) of a list, linear interpolation between the closest ranks (numpy's default); null when empty.
function pctOf(xs,p){ const a=xs.filter(v=>v!=null&&isFinite(v)).sort((x,y)=>x-y); if(!a.length) return null; const h=(a.length-1)*Math.max(0,Math.min(1,p)), lo=Math.floor(h); return lo+1<a.length?a[lo]+(h-lo)*(a[lo+1]-a[lo]):a[lo]; }
function measure(bmp){ const W=bmp.width,H=bmp.height, c=document.createElement('canvas'); c.width=W; c.height=H; const x=c.getContext('2d',{willReadFrequently:true}); x.drawImage(bmp,0,0); const d=x.getImageData(0,0,W,H).data, g=new Float32Array(W*H); let sum=0,clip=0,hi=0,rb=0; const hb=new Float64Array(12);
    for(let i=0,j=0;i<d.length;i+=4,j++){ const r=d[i],gg=d[i+1],b=d[i+2], y=0.299*r+0.587*gg+0.114*b; g[j]=y; sum+=y; rb+=r-b; if(r>=250||gg>=250||b>=250){ hi++; if(r>=250&&gg>=250&&b>=250) clip++; }
      const mx=Math.max(r,gg,b), mn=Math.min(r,gg,b); if(mx>=40&&mx-mn>=0.3*mx){ const c=mx-mn, h=mx===r?((gg-b)/c+6)%6:mx===gg?(b-r)/c+2:(r-gg)/c+4; hb[Math.floor(((h*60+15)%360)/30)]++; } }
    // col: the colours, for asks ("red", "warm tones", "rank by warmth"): w = mean red minus blue (−1 … 1), h = the share of the
    // frame in each 30° hue (0 = red, centred on 0°, 30°, …), counting clearly coloured pixels only (not dark, not grey).
    // spot: the edge detail of the sharpest patch (98th percentile over 24 px tiles). A frame with
    // shallow focus or fog still has a sharp patch; a missed or accidental frame has none.
    const T=24, TW=Math.max(1,Math.floor(W/T)), TH=Math.max(1,Math.floor(H/T)), ts=new Float64Array(TW*TH), ts2=new Float64Array(TW*TH), tn=new Uint32Array(TW*TH);
    let m=0,m2=0,k=0; for(let yy=1;yy<H-1;yy++) for(let xx=1;xx<W-1;xx++){ const j=yy*W+xx, l=4*g[j]-g[j-1]-g[j+1]-g[j-W]-g[j+W]; m+=l; m2+=l*l; k++; const ti=Math.min(TH-1,(yy/T)|0)*TW+Math.min(TW-1,(xx/T)|0); ts[ti]+=l; ts2[ti]+=l*l; tn[ti]++; }
    const tv=[]; for(let i=0;i<ts.length;i++) if(tn[i]) tv.push(ts2[i]/tn[i]-(ts[i]/tn[i])**2); tv.sort((a,b)=>a-b); const spot=tv.length?tv[Math.min(tv.length-1,Math.floor(tv.length*0.98))]:null;
    const mean=m/k, hc=document.createElement('canvas'); hc.width=9; hc.height=8; const hx=hc.getContext('2d',{willReadFrequently:true}); hx.drawImage(bmp,0,0,9,8); const hd=hx.getImageData(0,0,9,8).data; let bits=''; for(let y=0;y<8;y++) for(let xx=0;xx<8;xx++){ const a=(y*9+xx)*4, b=a+4, la=hd[a]*.299+hd[a+1]*.587+hd[a+2]*.114, lb=hd[b]*.299+hd[b+1]*.587+hd[b+2]*.114; bits+=la>lb?'1':'0'; } let dh=''; for(let i=0;i<64;i+=4) dh+=parseInt(bits.slice(i,i+4),2).toString(16); const hist=new Array(16).fill(0); for(let j=0;j<g.length;j++) hist[Math.min(15,g[j]>>4)]++; for(let i=0;i<16;i++) hist[i]/=g.length; const r3=v=>Math.round(v*1000)/1000, col={w:r3(rb/(W*H)/255),h:Array.from(hb,v=>r3(v/(W*H)))}; return {dhash:dh,hist,col,lum:sum/(W*H)/255, focus:m2/k-mean*mean, spot, clip:100*clip/(W*H), hi:100*hi/(W*H), canvas:c}; }

function crc32(u8){ let T=_crcT; if(!T){ T=new Uint32Array(256); for(let n=0;n<256;n++){ let c=n; for(let k=0;k<8;k++) c=c&1?0xEDB88320^(c>>>1):c>>>1; T[n]=c>>>0; } _crcT=T; } let c=0xFFFFFFFF; for(let i=0;i<u8.length;i++) c=T[(c^u8[i])&0xFF]^(c>>>8); return (c^0xFFFFFFFF)>>>0; }

// Stored (uncompressed) zip. files: [{name, data:Uint8Array}]
function zip(files){ const enc=new TextEncoder(), parts=[], cen=[]; let off=0;
    for(const f of files){ const nm=enc.encode(f.name), crc=crc32(f.data), sz=f.data.length, h=new DataView(new ArrayBuffer(30));
      h.setUint32(0,0x04034b50,true); h.setUint16(4,20,true); h.setUint16(12,0x21,true); h.setUint32(14,crc,true); h.setUint32(18,sz,true); h.setUint32(22,sz,true); h.setUint16(26,nm.length,true); parts.push(new Uint8Array(h.buffer),nm,f.data);
      const c=new DataView(new ArrayBuffer(46)); c.setUint32(0,0x02014b50,true); c.setUint16(4,20,true); c.setUint16(6,20,true); c.setUint16(14,0x21,true); c.setUint32(16,crc,true); c.setUint32(20,sz,true); c.setUint32(24,sz,true); c.setUint16(28,nm.length,true); c.setUint32(42,off,true); cen.push(new Uint8Array(c.buffer),nm); off+=30+nm.length+sz; }
    const cs=cen.reduce((a,b)=>a+b.length,0), e=new DataView(new ArrayBuffer(22)); e.setUint32(0,0x06054b50,true); e.setUint16(8,files.length,true); e.setUint16(10,files.length,true); e.setUint32(12,cs,true); e.setUint32(16,off,true);
    return new Blob([...parts,...cen,new Uint8Array(e.buffer)],{type:'application/zip'}); }

// Set rating + label in an existing XMP; everything else (Lightroom edits) untouched.
// kw: one Lumina pass keyword; earlier Lumina pass keywords are replaced, other keywords stay.
function mergeXmp(src,rating,final,kw){ let x=src; const setA=(name,val)=>{ const re=new RegExp('(<(?:[\\w-]+:)?'+name.replace(':','\\:')+'>)[^<]*(</)'), ra=new RegExp(name.replace(':','\\:')+'\\s*=\\s*"[^"]*"');
      if(ra.test(x)) x=x.replace(ra,name+'="'+val+'"'); else if(re.test(x)) x=x.replace(re,'$1'+val+'$2'); else x=x.replace(/<rdf:Description\b/,m=>m+' '+name+'="'+val+'"'); };
    const d=/<rdf:Description\b[^>]*>/.exec(x); if(d&&!/xmlns:xmp\s*=/.test(x)) x=x.replace(/<rdf:Description\b/,m=>m+' xmlns:xmp="http://ns.adobe.com/xap/1.0/"');
    setA('xmp:Rating',rating); if(final) setA('xmp:Label',final); if(kw) x=addKw(x,kw); return x; }
// Stars and colour labels as Lightroom, Capture One and Photo Mechanic keep them: xmp:Rating (−1 … 5) and xmp:Label ("Red" … "Purple"),
// attribute or element form. xmpRead gives what a sidecar holds; labelXmp sets the label ('' takes it out), everything else untouched.
const LABELS=['Red','Yellow','Green','Blue','Purple'];
function xmpVal(x,name){ if(!x) return null; const a=new RegExp('\\s'+name.replace(':','\\:')+'\\s*=\\s*"([^"]*)"').exec(x)||new RegExp('<'+name.replace(':','\\:')+'>([^<]*)</').exec(x); return a?a[1]:null; }
function xmpRead(x){ const r=xmpVal(x,'xmp:Rating'), n=r==null?null:parseInt(r,10), l=xmpVal(x,'xmp:Label'), lt=l==null?'':l.replace(/&amp;/g,'&').trim();
  return {rating:n!=null&&n>=-1&&n<=5?n:null,label:lt?(LABELS.find(L=>L.toLowerCase()===lt.toLowerCase())||lt):null}; }
function labelXmp(src,label){ let x=src; const ra=/\s*xmp:Label\s*=\s*"[^"]*"/, re=/\s*<xmp:Label>[^<]*<\/xmp:Label>|\s*<xmp:Label\s*\/>/;
  if(!label){ return x.replace(ra,'').replace(re,''); }
  const v=String(label).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;');
  if(ra.test(x)) return x.replace(/(xmp:Label\s*=\s*")[^"]*(")/,'$1'+v+'$2'); if(/<xmp:Label>[^<]*<\/xmp:Label>/.test(x)) return x.replace(/(<xmp:Label>)[^<]*(<\/xmp:Label>)/,'$1'+v+'$2');
  if(!/xmlns:xmp\s*=/.test(x)) x=x.replace(/<rdf:Description\b/,m=>m+' xmlns:xmp="http://ns.adobe.com/xap/1.0/"');
  return x.replace(/<rdf:Description\b/,m=>m+' xmp:Label="'+v+'"'); }
// The copy's file name from the one template set in Settings (Copies): {date} {time} {year} {month} {day} {seq} {seq:N} {orig} {camera}.
// The same rules as the Mac's CopyMeta.name (Tests/web/fixtures/sort-pro/copy-names.json holds both): a template with a problem gives the original name.
const COPY_TOKENS=['date','time','seq','orig','camera','year','month','day'];
function copyProblem(t){ t=String(t==null?'':t); if(!t.trim()) return 'empty'; let rest=t, any=false;
  for(;;){ const o=rest.indexOf('{'); if(o<0) break; const c=rest.indexOf('}',o); if(c<0) return 'a { without }'; const body=rest.slice(o+1,c), parts=body.split(':'), nm=parts[0];
    if(!COPY_TOKENS.includes(nm)) return '{'+body+'} isn\'t a field'; if(parts.length>1){ const w=parts.slice(1).join(':'); if(nm!=='seq'||!/^[1-9]$/.test(w)) return '{'+body+'}: only {seq:1} … {seq:9}'; }
    if(nm==='orig'||nm==='seq') any=true; rest=rest.slice(c+1); }
  if(rest.includes('}')) return 'a } without {'; return any?null:'needs {orig} or {seq}'; }
function copyName(t,f){ f=f||{}; const orig=String(f.original||''), dot=orig.lastIndexOf('.'), ext=dot>0?orig.slice(dot+1):'', stem=dot>0?orig.slice(0,dot):orig; if(copyProblem(t)) return orig;
  const m=/^(\d{4})\D(\d{2})\D(\d{2})(?:\D(\d{2})\D(\d{2})\D(\d{2}))?/.exec(String(f.captured||'')), d=m&&m[1]!=='0000'?m:null;
  const out=String(t).replace(/\{([a-z]+)(?::(\d))?\}/g,(_,k,w)=>k==='date'?(d?d[1]+d[2]+d[3]:'nodate'):k==='year'?(d?d[1]:'nodate'):k==='month'?(d?d[2]:'00'):k==='day'?(d?d[3]:'00'):k==='time'?(d&&d[4]?d[4]+d[5]+d[6]:'000000'):k==='seq'?String(Math.max(0,f.seq|0)).padStart(w?+w:4,'0'):k==='orig'?stem:k==='camera'?(f.camera||'camera'):'');
  const safe=s=>s.replace(/[\u0000-\u001f\u007f/:\\]/g,'-').replace(/^[. ]+/,'').replace(/[ .]+$/,'');
  let st=safe(out); if(!st) st=safe(stem); if(!st) st='photo'; const tail=ext?'.'+ext:''; const enc=new TextEncoder(); while(st&&enc.encode(st+tail).length>200) st=st.slice(0,-1); return st+tail; }
function addKw(x,kw){ x=x.replace(/<rdf:li>Lumina pass \d+<\/rdf:li>/g,'').replace(/<rdf:li>Lumina\|pass \d+<\/rdf:li>/gi,'');
  if(!/xmlns:dc\s*=/.test(x)) x=x.replace(/<rdf:Description\b/,m=>m+' xmlns:dc="http://purl.org/dc/elements/1.1/"');
  if(!/xmlns:lr\s*=/.test(x)) x=x.replace(/<rdf:Description\b/,m=>m+' xmlns:lr="http://ns.adobe.com/lightroom/1.0/"');
  const li='<rdf:li>'+kw+'</rdf:li>', hli='<rdf:li>Lumina|'+kw.replace(/^Lumina /,'')+'</rdf:li>';
  if(/<dc:subject>\s*<rdf:Bag>/.test(x)) x=x.replace(/(<dc:subject>\s*<rdf:Bag>)/,'$1'+li);
  else { const block='<dc:subject><rdf:Bag>'+li+'</rdf:Bag></dc:subject>'; if(/<rdf:Description\b[^>]*\/>/.test(x)) x=x.replace(/(<rdf:Description\b[^>]*?)\s*\/>/,'$1>'+block+'</rdf:Description>'); else x=x.replace(/(<rdf:Description\b[^>]*>)/,'$1'+block); }
  // v0.03: lr:hierarchicalSubject gets Lumina|pass N too (BRIDGE §6); v0.02 only removed the old one
  if(/<lr:hierarchicalSubject>\s*<rdf:Bag>/.test(x)) x=x.replace(/(<lr:hierarchicalSubject>\s*<rdf:Bag>)/,'$1'+hli);
  else x=x.replace(/(<\/dc:subject>)/,'$1<lr:hierarchicalSubject><rdf:Bag>'+hli+'</rdf:Bag></lr:hierarchicalSubject>');
  return x; }

// Canonical look string (BRIDGE-v0.03 §4 = DESIGN-ASKS Prompt 1 §2 grammar, extended with Edit's own keys).
// Space-separated key:value. Order: ev wb con hl sh wh bl vib sat clr shp nr vig bw crop, then every other key A→Z.
// ev two decimals with a sign · integers with a sign (0 unsigned) · shp / nr unsigned · wb as K/tint (either side may be empty)
// · bw:1 · dust:1 · crop:x,y,w,h/angle (fractions, 4 decimals) + cropRatio:<preset> · anything else (curve points, strings) as
// '~' + encodeURIComponent(JSON). Null values are dropped. '' is the neutral look.
// Colour grading (the Mac's Look.Grade): grade.<sh|mid|hi|all>.<h|s|l>, grade.blend, grade.bal, grade.lift, grade.rel, grade.skin, each
// written only when off its reset (0; Blending 50; rel off; skin on). Hue (0…359, wraps) and amount are whole, Blending and Lift to a tenth
// (a slider's own step), all unsigned; lightness and Balance signed. The switches are grade.rel:1 and grade.skin:0 and nothing else: the Mac reads rel as on
// only from a bare 1, and skin as off only from a bare 0.
// masks (Edit's Masks, prompt 14): [{id, ev, con, hl, sh, wh, bl, vib, sat, clr, inv, amt, off}] → one
// mask:<id>/k=v,… token each, last, in order, as LookString.swift's format writes them: the sliders off 0
// (ev 2 places, the others whole, signed), then inv=1, amt=<0…100> under 100, off=1; a mask with no slider
// off 0 writes nothing. The id names a role found again on each photo (subject, person-1, sky, background).
const LOOK_ORDER=['ev','wb','con','hl','sh','wh','bl','vib','sat','clr','shp','nr','vig','bw','crop'];
const MASK_KEYS=['ev','con','hl','sh','wh','bl','vib','sat','clr','blu'];
function maskToken(m){ if(!m||!/^[a-z0-9-]{1,64}$/.test(String(m.id||''))) return ''; const kv=[];
  MASK_KEYS.forEach(k=>{ const v=+m[k]; if(!isFinite(v)) return; const t=k==='ev'?(+v.toFixed(2)?(v>0?'+':'')+v.toFixed(2):''):(Math.round(v)?(v>0?'+':'')+Math.round(v):''); if(t) kv.push(k+'='+t); });
  if(!kv.length) return ''; if(m.inv) kv.push('inv=1'); const a=m.amt==null?100:Math.max(0,Math.min(100,Math.round(+m.amt))); if(a<100) kv.push('amt='+a); if(m.off) kv.push('off=1');
  return 'mask:'+m.id+'/'+kv.join(','); }
function parseMask(v){ const [id,rest]=v.split('/'); if(!/^[a-z0-9-]{1,64}$/.test(id||'')) return null; const m={id};
  (rest||'').split(',').filter(Boolean).forEach(p=>{ const [k,x]=p.split('='), n=+x; if(!isFinite(n)) return; if(k==='inv') m.inv=n>=0.5; else if(k==='off') m.off=n>=0.5; else if(k==='amt') m.amt=Math.max(0,Math.min(100,Math.round(n))); else if(MASK_KEYS.includes(k)) m[k]=n; });
  return m; }
const GRADE_KEY=/^grade\.((sh|mid|hi|all)\.[hsl]|blend|bal|lift|rel|skin)$/;
function gradeToken(k,v){ if(k==='grade.rel') return v===true||v===1?'grade.rel:1':''; if(k==='grade.skin') return v===false||v===0?'grade.skin:0':'';
  const n=typeof v==='number'?v:NaN; if(!isFinite(n)) return ''; const part=k.slice(k.lastIndexOf('.')+1), lim=(x,a,b)=>Math.max(a,Math.min(b,x)), sg=x=>(x>0?'+':'')+x;
  if(part==='h'){ const h=((Math.round(n)%360)+360)%360; return h?k+':'+h:''; }
  if(part==='l'||part==='bal'){ const x=lim(+n.toFixed(3),-100,100); return x?k+':'+sg(x):''; }
  const x=lim(part==='s'?Math.round(n):+n.toFixed(1),0,100); return x!==(part==='blend'?50:0)?k+':'+x:''; }
// objects removed from the photo (Edit's Retouch): the ids of the patches the Mac keeps, in order, as 'id,id'; anything else is left out
function fixIds(v){ return [...new Set(String(v||'').split(',').filter(x=>/^[0-9a-f]{8,32}$/.test(x)))].slice(0,64); }
function lookString(L){ if(!L) return ''; const o=[], has=k=>L[k]!=null&&L[k]!=='', sg=v=>v>0?'+'+v:String(v), num=v=>Number.isInteger(v)?sg(v):sg(+v.toFixed(3)), r4=v=>String(+(+v).toFixed(4));
  const keys=Object.keys(L).filter(k=>has(k)&&k!=='tint'&&k!=='cropRatio'&&k!=='masks'), rest=keys.filter(k=>!LOOK_ORDER.includes(k)).sort(); if(!has('wb')&&has('tint')) keys.push('wb');
  [...LOOK_ORDER.filter(k=>keys.includes(k)),...rest].forEach(k=>{ const v=L[k];
    if(k==='ev'){ const e=+(+v).toFixed(3); o.push('ev:'+(v>0?'+':'')+e.toFixed(Math.abs(e*100-Math.round(e*100))>1e-6?3:2)); }
    else if(k==='wb') o.push('wb:'+(has('wb')?Math.round(L.wb):'')+'/'+(has('tint')?num(+(+L.tint).toFixed(1)):''));
    else if(k==='shp'||k==='nr') o.push(k+':'+Math.round(v));
    else if(k==='bw'){ if(v) o.push('bw:1'); }
    else if(k==='dust'){ if(v) o.push('dust:1'); }
    else if(k==='fix'){ const t=fixIds(v).join(','); if(t) o.push('fix:'+t); }
    else if(k==='prof'){ if(v==='adobe') o.push('prof:adobe'); }
    else if(GRADE_KEY.test(k)){ const t=gradeToken(k,v); if(t) o.push(t); }
    else if(k==='crop'&&v&&typeof v==='object'){ o.push('crop:'+[v.x,v.y,v.w,v.h].map(x=>r4(x||0)).join(',')+'/'+r4(v.ang||0)); if(v.ratio!=null) o.push('cropRatio:'+encodeURIComponent(String(v.ratio))); }
    else if(typeof v==='number'&&isFinite(v)) o.push(k+':'+num(v));
    else o.push(k+':~'+encodeURIComponent(JSON.stringify(v))); });
  if(Array.isArray(L.masks)){ const seen=new Set(); L.masks.forEach(m=>{ const t=maskToken(m); if(t&&!seen.has(m.id)){ seen.add(m.id); o.push(t); } }); }
  return o.join(' '); }
function parseLook(s){ const o={}; if(!s) return o; let ratio=null; String(s).trim().split(/\s+/).forEach(tok=>{ const j=tok.indexOf(':'); if(j<1) return; const k=tok.slice(0,j), v=tok.slice(j+1);
    try{ if(k==='wb'){ const [K,T]=v.split('/'); if(K!=='') o.wb=+K; if(T!=null&&T!=='') o.tint=+T; }
      else if(k==='bw') o.bw=v==='1';
      else if(k==='dust') o.dust=v==='1';
      else if(k==='fix'){ const t=fixIds(v).join(','); if(t) o.fix=t; }
      else if(k==='prof'){ if(v==='adobe') o.prof='adobe'; }
      else if(k==='grade.rel'){ if(v==='1'||v==='true') o[k]=true; }
      else if(k==='grade.skin'){ if(v==='0'||v==='false') o[k]=false; }
      else if(k==='crop'){ const [xywh,ang]=v.split('/'), n=xywh.split(',').map(Number); o.crop={x:n[0],y:n[1],w:n[2],h:n[3],ang:+(ang||0)}; }
      else if(k==='cropRatio') ratio=decodeURIComponent(v);
      else if(k==='mask'){ const m=parseMask(v); if(m) (o.masks=o.masks||[]).push(m); }
      else if(v.startsWith('~')) o[k]=JSON.parse(decodeURIComponent(v.slice(1)));
      else o[k]=+v; }catch(_){} });
  if(o.crop&&ratio!=null) o.crop.ratio=ratio; return o; }

// Photos → rows (weighted change score, see rowScore; cuts[id]='row' | 'join' override), stacks
// (gap ≤ 2 s and Sony SequenceImageNumber consecutive, dHash distance ≤ 10, or focus ratio ≥ 0.85;
// dHash ≥ 28 always splits), brackets (ReleaseMode2 2/3, or 3+ frames spanning −/+ EV), cuts[id]=true|false stack override,
// flags (soft / blown / shake), ranks, suggested keeps, navigation nodes.
// Time detail (opt.detail, -3 … 5): 0 = rows by scene (rowScore). Above 0 a gap at least as long as the level's also
// starts a row (5 min … 10 s; bursts sit ≤ 2 s apart, so stacks never split); below 0 only such a gap does (20 min … 3 h).
// B / ⇧B overrides still win. Levels under a minute show seconds in the row time.
const TIME_DETAIL={min:-3,max:5,gap:{'-3':10800,'-2':3600,'-1':1200,1:300,2:120,3:60,4:30,5:10}};
function gapTxt(gap){ return gap>=5400?Math.round(gap/3600)+' h gap':gap>=60?Math.round(gap/60)+' min gap':Math.round(gap)+' s gap'; }
function buildShoot(list,cuts,opt){ const td=Math.max(TIME_DETAIL.min,Math.min(TIME_DETAIL.max,Math.round(+((opt&&opt.detail)||0))||0)), tdG=TIME_DETAIL.gap[td]||0, tdSec=td>0&&tdG<60; const light=h=>h<11?'morning':h<15?'midday':h<18?'afternoon':'evening';
    const ts=p=>{ const m=/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(p.date||''); return m?Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5],+m[6]):0; };
    const fno=p=>{ const m=/(\d+)(?!.*\d)/.exec(p.name||p.path||''); return m?+m[1]:0; };
    // v0.04 (Prompt 3 A4): a photo without a capture time sits right after the photo with the nearest lower file number
    const P0=list.map(p=>({...p,t:ts(p)})), dated=P0.filter(p=>p.t).sort((a,b)=>fno(a)-fno(b)); P0.forEach(p=>{ if(p.t) return; const n=fno(p); let anc=null; for(const d of dated){ if(fno(d)<=n) anc=d; else break; } anc=anc||dated[0]||null; p._nt=true; p.t=anc?anc.t+0.5:0; });
    const P=P0.sort((a,b)=>a.t-b.t||String(a.serial||'').localeCompare(String(b.serial||''))||fno(a)-fno(b)||String(a.path).localeCompare(String(b.path)));
    const stackEdge=(a,b,gap)=>{ const h=a.dhash&&b.dhash?ham(a.dhash,b.dhash):null, fr=a.focus>0&&b.focus>0?Math.min(a.focus,b.focus)/Math.max(a.focus,b.focus):null, detail={gapSeconds:+gap.toFixed(3),dHash:h,focusRatio:fr};
      if(h!=null&&h>=28||gap>2) return {start:true,join:null};
      if((a.releaseMode2===2||a.releaseMode2===3)&&(b.releaseMode2===2||b.releaseMode2===3)) return {start:false,join:{reason:'camera-sequence',strength:1,...detail}};
      if(a.seqImage!=null&&b.seqImage!=null){ if(b.seqImage===a.seqImage+1) return {start:false,join:{reason:'camera-sequence',strength:1,...detail}}; if(h==null) return {start:true,join:null}; }
      if(h!=null&&h<=10) return {start:false,join:{reason:'visual-match',strength:1-h/28,...detail}};
      if(h!=null&&fr!=null&&fr>=0.85) return {start:false,join:{reason:'focus-match',strength:fr,...detail}};
      return {start:true,join:null}; };
    const fs=P.map(p=>p.focus).slice().sort((a,b)=>a-b), pct=v=>{ let lo=0,hi=fs.length; while(lo<hi){ const m=(lo+hi)>>1; if(fs[m]<v) lo=m+1; else hi=m; } return Math.round(100*lo/Math.max(1,fs.length-1)); };
    const byId={}, G={}, M=[], edgeById={}, timeById={}; let cur=null, n=0;
    const gaps=[]; let lastD=null; P.forEach((q,idx)=>{ const prev=P[idx-1], pd=q._nt?null:lastD, gap=pd?(q.t-pd.t)/1000:prev?0:1e9; let rs=!prev?null:q._nt?{start:false}:pd?rowScore(pd,q,gap,gaps):{start:false}; if(rs&&pd&&tdG){ if(gap>=tdG) rs={start:true,reason:gapTxt(gap)}; else if(td<0) rs={start:false}; } if(pd&&gap>2) gaps.push(gap); if(!q._nt) lastD=q; const rc=cuts['f'+n]; if(rs&&(rc==='row'||rc==='moved')) rs={start:true,reason:rc==='moved'?'you moved this':'you split here'}; else if(rs&&rc==='join') rs={start:false}; if(!cur||rs.start){ const d=new Date(q.t), hh=d.getUTCHours(); cur={hh,time:String(hh).padStart(2,'0')+':'+String(d.getUTCMinutes()).padStart(2,'0')+(tdSec?':'+String(d.getUTCSeconds()).padStart(2,'0'):''),fr:[],reason:rs?rs.reason:''}; M.push(cur); }
      const id='f'+n, hh=new Date(q.t).getUTCHours(), fl=q.fl||0, shake=!!(q.exp&&fl&&q.exp>2/fl);
      const d2=new Date(q.t), p2=x=>String(x).padStart(2,'0');
      const edge=!prev||q._nt||q.unread||prev._nt||prev.unread?{start:true,join:null}:stackEdge(prev,q,gap);
      const p={exp:q.exp??null,iso:q.iso??null,model:q.model||null,make:q.make||null,wbK:q.wbK??null,wbTint:q.wbTint??null,fnum:q.fnum||null,pw:q.w||null,ph:q.h||null,bytes:q.bytes||null,seqLen:q.seqLength??null,evc:q.ev??null,sec:q._nt?'':p2(d2.getUTCHours())+':'+p2(d2.getUTCMinutes())+':'+p2(d2.getUTCSeconds()),date10:d2.getUTCFullYear()+'-'+p2(d2.getUTCMonth()+1)+'-'+p2(d2.getUTCDate()),dark:!q.nopv&&q.lum!=null&&q.lum<0.08,nopv:!!q.nopv,path:q.path,lens:q.lens||null,serial:q.serial||null,program:q.program??null,wb:q.wb??null,flash:q.flash??null,dhash:q.dhash||null,hist:q.hist||null,col:q.col||null,id,n,jpg:!!q.jpg,mi:M.length-1,fileObj:q.fileObj,xpath:q.xpath,xmp:q.xmp||null,lrEd:!!q.lrEd,portrait:!!q.portrait,src:q.src,srcPx:q.srcPx||null,sm:q.sm||null,smPx:q.smPx||null,lg:q.lg,zsrc:q.lg,ev:0,time:cur.time,hh,light:light(hh),h:q.lum,sharp:pct(q.focus),focus:q.focus,spot:q.spot??null,faces:Array.isArray(q.faces)?q.faces:null,style:q.style||null,fx:q.focusLoc?Math.round(q.focusLoc.x*100):50,fy:q.focusLoc?Math.round(q.focusLoc.y*100):50,subj:q.focusLoc||null,seq:q.seqImage??null,rm2:q.releaseMode2??null,unread:!!q.unread,notime:!!q._nt,start:!prev||cur.fr.length===0||edge.start,bk:false,evs:q.ev,seed:0,sug:null,bl:0,clip:+q.clip.toFixed(1),hi:q.hi!=null?+(+q.hi).toFixed(1):null,blown:false,lowpv:!!q.lowpv,shake,ss:q.exp?(q.exp>=1?q.exp.toFixed(1)+'s':'1/'+Math.round(1/q.exp)):'',fl:fl?Math.round(fl):0,file:q.name};
      byId[id]=p; edgeById[id]=edge.join; timeById[id]=q.t; cur.fr.push(p); n++; });
    // Manual moves (drag tiles onto a row header / a stack / between rows): cuts[id] = {to|stack|newAfter: anchor frame id}.
    const mv=Object.entries(cuts).filter(([,v])=>v&&typeof v==='object');
    if(mv.length){ const rowOf=new Map(); M.forEach(m=>m.fr.forEach(p=>rowOf.set(p.id,m))); const news=[];
      mv.forEach(([id,v])=>{ const p=byId[id], anc=byId[v.to||v.stack||v.newAfter]; if(!p||!anc||anc===p) return; const src=rowOf.get(id); let dst=rowOf.get(anc.id); if(!src||!dst) return;
        if(v.newAfter){ let nr=news.find(x=>x.after===dst); if(!nr){ nr={hh:p.hh,time:p.time,fr:[],reason:'you moved this',after:dst}; news.push(nr); } dst=nr; }
        if(dst!==src){ src.fr=src.fr.filter(x=>x!==p); dst.fr.push(p); rowOf.set(id,dst); p._moved=true; } if(v.stack) p._stackTo=anc.id; });
      news.forEach(nr=>{ M.splice(M.indexOf(nr.after)+1,0,nr); }); M.forEach(m=>{ m.fr.sort((a,b)=>a.n-b.n); if(m.fr[0]){ m.time=m.fr[0].time; m.hh=m.fr[0].hh; } });
      for(let i=M.length-1;i>=0;i--) if(!M[i].fr.length) M.splice(i,1); }
    M.forEach((m,mi)=>{ m.mi=mi; m.reason=m.reason||''; m.id='m'+mi; m.light=light(m.hh); m.fr.forEach(p=>{ p.mi=mi; });
      const cs=m.fr.map(f=>f.clip).sort((a,b)=>a-b), rowClip=Math.max(5,(cs[cs.length>>1]||0)*2.5), fs=m.fr.map(f=>f.focus||0).sort((a,b)=>a-b), rowFocus=fs[fs.length>>1]||0;
      // a photo stacked onto another by hand (_stackTo) leaves the sequence and joins its anchor's group last; the edge before it (start) passes to the photo after it,
      // whose own start was measured against the one that left: a stack's first frame dropped onto its cover must not join the stack to the photo before it
      const gs=[], late=[]; let carry=false; m.fr.forEach((p,i)=>{ if(p._stackTo&&m.fr.some(x=>x.id===p._stackTo)){ late.push(p); carry=carry||!!p.start; return; } const cv=cuts[p.id], pv=m.fr[i-1];
        const st=!gs.length?true:typeof cv==='boolean'?cv:(p._moved||(pv&&pv._moved))?!(pv&&pv.n===p.n-1&&!p.start&&!!pv._moved===!!p._moved):(p.start||carry); carry=false; if(st) gs.push([]); gs[gs.length-1].push(p); });
      late.forEach(p=>{ const g=gs.find(x=>x.some(f=>f.id===p._stackTo)); if(g){ g.push(p); g.sort((a,b)=>a.n-b.n); } else gs.push([p]); });
      let groups=gs.map(g=>{ const evs=g.map(f=>f.evs), br=g.length>=2&&g.every(f=>f.rm2===2||f.rm2===3)||g.length>=3&&evs.every(v=>v!=null)&&new Set(evs.map(v=>v.toFixed(1))).size===g.length&&Math.min(...evs)<0&&Math.max(...evs)>0;
        const kind=g.length<2?'single':br?'bracket':'burst'; g.forEach(f=>{ f.bk=kind==='bracket'; });
        // 8g: soft against a sharper frame in the same stack; blown only against a cleaner frame in the stack, or (singles) the row's typical clipping. No 'slight'.
        // A single is soft when its edge detail is under 0.45 of its row's typical frame and no patch of it is sharp (spot under SOFT_SPOT): nothing sharp.
        if(kind==='burst'){ const mx=Math.max(...g.map(f=>f.focus)), mc=Math.min(...g.map(f=>f.clip)); g.forEach(f=>{ f.soft=f.focus<mx*0.45; f.nothingSharp=false; f.slight=false; f.blown=f.clip>=3&&f.clip>mc+3; }); } else g.forEach(f=>{ f.nothingSharp=kind==='single'&&m.fr.length>=3&&f.spot!=null&&f.focus<rowFocus*0.45&&f.spot<SOFT_SPOT; f.soft=f.nothingSharp; f.slight=false; f.blown=kind==='single'&&f.clip>=3&&f.clip>rowClip; });
        g.forEach(f=>{ if(f.nopv||f.lowpv){ f.soft=false; f.nothingSharp=false; f.slight=false; f.blown=false; f.shake=false; } f.peak=false; }); const pk=kind==='burst'?peakOf(g):null; if(pk) pk.peak=true;
        g.forEach(f=>{ f.eyes=eyesOf(f.faces); }); /* in a stack: eyes shut last, then the best faces (Vision's capture quality), then the sharpest */ const rk=f=>(f.eyes&&f.eyes.shut?-1e9:0)+(f.eyes?1e6*f.eyes.q:0)+(f.focus||0)*1e-6;
        const ranked=kind==='bracket'?[...g]:[...g].sort((a,b)=>rk(b)-rk(a)); ranked.forEach((f,r)=>{ f.rank=r+1; f.bn=g.length; f.kind=kind; }); const gid='g'+g[0].n; g.forEach(f=>f.gid=gid); return G[gid]={gid,frames:g,ranked,kind}; });
      const subs=[]; groups.forEach(g=>{ if(g.kind==='single'){ const L=subs[subs.length-1]; if(L&&L.kind==='singles') L.frames.push(g.frames[0]); else subs.push({kind:'singles',frames:[g.frames[0]]}); } else subs.push({kind:g.kind,gid:g.gid,frames:g.frames}); });
      subs.forEach(sb=>{ sb.id=sb.gid||('r'+sb.frames[0].id); sb.ids=sb.frames.map(f=>f.id); }); m.groups=groups; m.subs=subs; m.time=m.time; });
    const R=M.map(m=>({id:m.id,m,groups:m.groups.map(x=>x.frames.length<2?{frames:x.frames}:{burst:true,bracket:x.kind==='bracket',frames:x.frames})}));
    R.forEach(r=>r.ids=r.m.subs.flatMap(x=>x.ids));
    const N=[], sub={}, sugKeep={}; R.forEach(r=>{ N.push({id:r.id,type:'moment',mi:r.m.mi,ids:r.ids}); r.m.subs.forEach(sb=>{ N.push({id:sb.id,type:'sub',mi:r.m.mi,ids:sb.ids,kind:sb.kind}); sb.ids.forEach(i=>sub[i]=sb.id); }); });
    Object.values(G).forEach(g=>{ if(g.kind==='bracket') g.frames.forEach(f=>sugKeep[f.id]=true); else if(g.kind==='burst'){ const mx=Math.max(...g.frames.map(f=>f.focus||0)), c=g.ranked.filter(f=>!f.blown&&!f.shake&&!f.soft&&!(f.eyes&&f.eyes.shut)); (c.length?c.filter((f,i)=>i===0||(f.focus||0)>=GOOD_FOCUS*mx):[g.ranked[0]]).forEach(f=>sugKeep[f.id]=true); } else { const f=g.frames[0]; if(!f.soft&&!f.blown&&!f.shake) sugKeep[f.id]=true; }
      g.good=g.ranked.filter(f=>sugKeep[f.id]).map(f=>f.id); });
    const softCut=pctOf(Object.values(G).flatMap(g=>g.frames.map(f=>f.spot)),STACK_SOFT_PCT);
    Object.values(G).forEach(g=>{ const sp=g.frames.map(f=>f.spot).filter(v=>v!=null&&isFinite(v)); g.soft=g.kind==='burst'&&softCut!=null&&sp.length>0&&Math.max(...sp)<softCut; });
    const autoGroups=M.flatMap(m=>m.groups.map(g=>{ const joins=g.frames.slice(1).map((to,i)=>{ const from=g.frames[i], auto=to.n===from.n+1&&!from._moved&&!to._moved&&!to._stackTo&&edgeById[to.id]; if(auto) return {fromId:from.id,toId:to.id,...auto};
        const gap=Math.abs((timeById[to.id]||0)-(timeById[from.id]||0))/1000, h=from.dhash&&to.dhash?ham(from.dhash,to.dhash):null, fr=from.focus>0&&to.focus>0?Math.min(from.focus,to.focus)/Math.max(from.focus,to.focus):null;
        return {fromId:from.id,toId:to.id,reason:'manual',strength:1,gapSeconds:+gap.toFixed(3),dHash:h,focusRatio:fr}; });
      const clean=g.kind==='bracket'?null:g.ranked.find(f=>!f.blown&&!f.shake&&!f.soft&&!(f.eyes&&f.eyes.shut)), best=g.kind==='bracket'?null:(clean||g.ranked[0]), mx=Math.max(...g.frames.map(f=>f.focus||0));
      return {id:g.gid,rowId:m.id,kind:g.kind,memberIds:g.frames.map(f=>f.id),joins,bestPick:best?{id:best.id,reason:clean?(clean.eyes?'clean-best-face':'clean-sharpest'):'sharpest-fallback',strength:mx?best.focus/mx:1}:null,suggestedKeepIds:g.frames.filter(f=>sugKeep[f.id]).map(f=>f.id),goodIds:G[g.gid].good,soft:G[g.gid].soft}; }));
    return {M,G,R,byId,N,sub,sugKeep,autoGroups,timeById,order:R.flatMap(r=>r.ids)}; }
// Moments: what the group walk steps by (owner, 2026-12-03; prosim round 3: ≤ 30 s / FP ≤ 0.9 with the "N good" key was the one combo
// under 5 min per 500 on the wedding, 4.7 min at 89 % recall). Inside one core row, consecutive groups (stacks and singles, as data.G
// has them) join when the gap between them is ≤ MOMENT.gap s and the FeaturePrint distance across it (the earlier group's last frame
// → the later one's first; lumina.near, the Mac's Vision distance) is ≤ MOMENT.fp. A row boundary always splits. A pair within the gap
// that near() has not answered (null / undefined) splits and is listed in `need`: the page measures those and only then shows the
// moments, once, as the series fold settles. Same photos and the same distances give the same moments; a moment's id is its first
// frame's ('mo-' + id), so it holds across opens. near(aId, bId) → number | null; a pair that failed (Infinity, NaN) splits.
// Returns {list: [{id, rowId, gids, memberIds}] in order, MO: id → moment, byGid: gid → moment id, need: [[aId, bId]]}.
const MOMENT={gap:30,fp:0.9};
function moments(d,near,opt){ const gap=opt&&opt.gap!=null?+opt.gap:MOMENT.gap, lim=opt&&opt.fp!=null?+opt.fp:MOMENT.fp, T=(d&&d.timeById)||{}, list=[], byGid={}, need=[];
  ((d&&d.M)||[]).forEach(m=>{ let cur=null, prev=null; (m.groups||[]).forEach(g=>{ if(!g||!g.frames||!g.frames.length) return; const a=prev&&prev.frames[prev.frames.length-1], b=g.frames[0]; let join=false;
      if(a&&Math.abs((T[b.id]||0)-(T[a.id]||0))/1000<=gap){ const v=typeof near==='function'?near(a.id,b.id):null; if(v==null) need.push([a.id,b.id]); else join=isFinite(v)&&v<=lim; }
      if(!join||!cur){ cur={id:'mo-'+b.id,rowId:m.id,gids:[],memberIds:[]}; list.push(cur); }
      cur.gids.push(g.gid); g.frames.forEach(f=>cur.memberIds.push(f.id)); byGid[g.gid]=cur.id; prev=g; }); });
  const MO={}; list.forEach(x=>{ MO[x.id]=x; }); return {list,MO,byGid,need}; }


// New sidecar. dev = {Exposure, Contrast, Highlights, Shadows, Temp} or null for ratings only.
function freshXmp(rating,label,dev,kw){
  let a='xmp:Rating="'+rating+'"'+(label?' xmp:Label="'+label+'"':'');
  if(dev){ const f=(v,d=2)=>(v>=0?'+':'')+(+v).toFixed(d); a+=' crs:Version="15.0" crs:ProcessVersion="11.0" crs:HasSettings="True" crs:Exposure2012="'+f(dev.Exposure||0)+'" crs:Contrast2012="'+f(dev.Contrast||0,0)+'" crs:Highlights2012="'+f(dev.Highlights||0,0)+'" crs:Shadows2012="'+f(dev.Shadows||0,0)+'"'+(dev.Temp?' crs:WhiteBalance="Custom" crs:Temperature="'+Math.round(dev.Temp)+'" crs:Tint="+0"':''); }
  return '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>\n<x:xmpmeta xmlns:x="adobe:ns:meta/">\n <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">\n  <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:lr="http://ns.adobe.com/lightroom/1.0/" '+a+(kw?'>\n   <dc:subject><rdf:Bag><rdf:li>'+kw+'</rdf:li></rdf:Bag></dc:subject>\n   <lr:hierarchicalSubject><rdf:Bag><rdf:li>Lumina|'+kw.replace(/^Lumina /,'')+'</rdf:li></rdf:Bag></lr:hierarchicalSubject>\n  </rdf:Description>':'/>')+'\n </rdf:RDF>\n</x:xmpmeta>\n<?xpacket end="w"?>\n'; }

// Dust spots as Lightroom spot heals (crs:RetouchAreas: one heal per spot, a single round Mask/Paint
// dab, the source left for Lightroom to choose). spots: [{x,y,r}] as fractions of the RAW as stored
// (sensor orientation, as Lightroom's crop is) and before any crop, r a fraction of the stored width
// (checked in Lightroom across orientations 1, 3, 6 and 8, a crop, and corner spots). A sidecar that
// already has retouching keeps it untouched and gets none (Lightroom's own heals win). The heal
// carries the photo's process version when it has one, else Lightroom's current one, so a ratings-only
// sidecar doesn't fall back to an old process.
function retouchXmp(src,spots){ if(!src||!spots||!spots.length||/crs:RetouchAreas|crs:RetouchInfo/.test(src)) return src;
  const n=v=>(+v).toFixed(6), li=s=>'<rdf:li><rdf:Description crs:SpotType="heal" crs:SourceState="sourceAutoComputed" crs:Opacity="1" crs:Feather="0.5" crs:Seed="0"><crs:Masks><rdf:Seq><rdf:li><rdf:Description crs:What="Mask/Paint" crs:MaskActive="true" crs:MaskBlendMode="0" crs:MaskInverted="false" crs:MaskValue="1" crs:Radius="'+n(s.r)+'" crs:Flow="1" crs:CenterWeight="1"><crs:Dabs><rdf:Seq><rdf:li>r '+n(s.r)+'</rdf:li><rdf:li>d '+n(s.x)+' '+n(s.y)+'</rdf:li></rdf:Seq></crs:Dabs></rdf:Description></rdf:li></rdf:Seq></crs:Masks></rdf:Description></rdf:li>';
  const block='<crs:RetouchAreas><rdf:Seq>'+spots.filter(s=>[s.x,s.y,s.r].every(v=>isFinite(v))&&s.r>0).map(li).join('')+'</rdf:Seq></crs:RetouchAreas>';
  let x=src; if(!/xmlns:crs\s*=/.test(x)) x=x.replace(/<rdf:Description\b/,m=>m+' xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"');
  if(!/crs:ProcessVersion/.test(x)) x=x.replace(/<rdf:Description\b/,m=>m+' crs:ProcessVersion="15.4"');
  if(!/crs:HasSettings/.test(x)) x=x.replace(/<rdf:Description\b/,m=>m+' crs:HasSettings="True"');
  if(/<rdf:Description\b[^>]*\/>/.test(x)) x=x.replace(/(<rdf:Description\b[^>]*?)\s*\/>/,'$1>'+block+'</rdf:Description>'); else x=x.replace(/(<rdf:Description\b[^>]*>)/,'$1'+block);
  return x; }

// Existing sidecar already has develop settings (edited in Lightroom / Camera Raw)?
function hasDevelop(x){ return !!(x&&(/crs:HasSettings\s*=\s*"True"/i.test(x)||/<crs:HasSettings>True</i.test(x)||/crs:(Exposure2012|Temperature|Contrast2012|Highlights2012|Shadows2012)/.test(x))); }

// Export folder layout. target: 'lr' | 'c1' | 'raw' | 'jpg' | 'both'.
// items: [{file:'DSC01234.ARW', xmp:'DSC01234.xmp' (original case kept), rel:'sub/DSC01234.xmp'}]
function exportPlan(target,shoot,items){
  if(target==='lr'||target==='c1') return items.map(it=>({path:it.rel||it.xmp,kind:'xmp'}));
  const out=[], raw=target==='both'?shoot+'/RAW/':shoot+'/', jpg=target==='both'?shoot+'/JPEG/':shoot+'/';
  if(target==='raw'||target==='both') items.forEach(it=>{ out.push({path:raw+it.file,kind:'raw'}); out.push({path:raw+it.xmp,kind:'xmp'}); });
  if(target==='jpg'||target==='both') items.forEach(it=>out.push({path:jpg+it.file.replace(/\.[^.]+$/,'')+'.jpg',kind:'jpg'}));
  return out; }

// The look of an edit. Prototype applies this as a CSS filter; the app must apply the SAME maths
// to the RAW render (default settings) for 100% view and JPEG export, so export = what Edit showed.
// brightness(b) = multiply RGB by b · contrast(c) = (x-0.5)*c+0.5 · sepia/hue-rotate = CSS Filter Effects spec matrices.
// Input: {Exposure, Contrast, Highlights, Shadows, Temp}. Output: CSS filter string.
function editFilter(r){ if(!r) return 'none'; const E=r.Exposure||0,C=r.Contrast||0,Hi=r.Highlights||0,Sh=r.Shadows||0,T=r.Temp??6500, f=[];
    const b=Math.pow(2,E*0.6+Sh*0.002+Hi*0.0008), c=1+C/100-Sh*0.002; f.push('brightness('+(b*(1+(r._e||0))).toFixed(3)+')','contrast('+c.toFixed(3)+')');
    const dT=(T-6500)/1500; f.push(dT>0?'sepia('+Math.min(0.5,dT*0.45).toFixed(3)+')':'hue-rotate('+(dT*18).toFixed(1)+'deg)'); if(r._b) f.push('blur('+r._b+'px)'); return f.join(' '); }
// JPEG → the TIFF block inside its APP1 Exif segment (same layout parseHead reads). null if none.
function jpegTiff(u8){ if(u8[0]!==0xFF||u8[1]!==0xD8) return null; let p=2;
  while(p+4<u8.length){ if(u8[p]!==0xFF) return null; const mk=u8[p+1], len=(u8[p+2]<<8)|u8[p+3];
    if(mk===0xE1&&u8[p+4]===0x45&&u8[p+5]===0x78&&u8[p+6]===0x69&&u8[p+7]===0x66) return u8.subarray(p+10,p+2+len);
    if(mk===0xDA) return null; p+=2+len; } return null; }
// Motion peak inside a stack of ≥ 6: the frame at the maximum of the smoothed consecutive dHash distance,
// when that maximum is ≥ 2× the stack's median distance. null otherwise.
function peakOf(g){ if(g.length<6||!g.every(f=>f.dhash)) return null; const d=g.map((f,i)=>i?ham(g[i-1].dhash,f.dhash):0).slice(1), sm=d.map((v,i)=>0.5*v+0.25*(d[i-1]??v)+0.25*(d[i+1]??v));
  const med=d.slice().sort((a,b)=>a-b)[Math.floor(d.length/2)], mi=sm.indexOf(Math.max(...sm)); return sm[mi]>=2*Math.max(1,med)?g[mi+1]:null; }
function ham(a,b){ let d=0; for(let i=0;i<a.length&&i<b.length;i++){ let x=parseInt(a[i],16)^parseInt(b[i],16); while(x){ d+=x&1; x>>=1; } } return d; }
// Row boundary: weighted change score. Gap is scaled by the local shooting rate: median of the last 10 gaps between
// separate moments (gaps ≤ 2 s inside bursts are left out), never below 10 s, so a pause after a burst doesn't split the row.
function rowScore(a,b,gap,gaps){ const recent=gaps.slice(-10).slice().sort((x,y)=>x-y), med=recent.length?Math.max(10,recent[Math.floor(recent.length/2)]):30;
  const lensCh=!!(a.lens&&b.lens&&a.lens!==b.lens), flCh=!!(a.fl&&b.fl&&Math.max(a.fl,b.fl)/Math.min(a.fl,b.fl)>=1.5), flTxt=a.fl&&b.fl&&Math.round(a.fl)!==Math.round(b.fl)?Math.round(a.fl)+' → '+Math.round(b.fl)+' mm':'lens change';
  const parts=[[Math.min(1.2,(gap/med)/10),gapTxt(gap)],
    [lensCh?0.6:flCh?0.5:0,flTxt],
    [a.portrait!=null&&b.portrait!=null&&!!a.portrait!==!!b.portrait?0.9:0,a.portrait?'portrait → landscape':'landscape → portrait'],
    [a.program!=null&&b.program!=null&&a.program!==b.program?0.3:0,'exposure mode change'],
    [a.wb!=null&&b.wb!=null&&a.wb!==b.wb?0.2:0,'white balance change'],
    [!a.flash&&b.flash?0.3:0,'flash on'],
    [a.iso&&b.iso&&Math.abs(Math.log2(b.iso/a.iso))>=2?0.3:0,'ISO '+a.iso+' → '+b.iso]];
  const score=parts.reduce((s,p)=>s+p[0],0), top=parts.slice().sort((x,y)=>y[0]-x[0])[0];
  return {start:gap>=600||(gap>5&&score>=1),reason:top[1],score}; }
// One undoable decision for a whole stack. group: {frames:[{id}]} or an id array. kept ids -> keep, the rest -> out.
// Flagged frames are untouched. Returns {marks, undo}; undo = {label, prev:{id: previous mark or null}}.
function sweep(marks,group,kept,flags){ const ids=Array.isArray(group)?group:group.frames.map(f=>f.id), m={...marks}, K=new Set(kept), prev={}; let k=0,x=0;
  ids.forEach(id=>{ if(flags&&flags[id]) return; const v=K.has(id)?'keep':'out'; prev[id]=marks[id]||null; m[id]=v; v==='keep'?k++:x++; });
  return {marks:m,undo:{label:'kept '+k+' · rejected '+x+' · Sort',prev,kept:k,rejected:x}}; }
// Row header double-click: every undecided, unflagged frame in the row → verb ('keep' | 'out').
function rowDone(marks,ids,verb,flags){ const m={...marks}, prev={}; let n=0; ids.forEach(id=>{ if(marks[id]||(flags&&flags[id])) return; prev[id]=null; m[id]=verb; n++; });
  return {marks:m,undo:{label:(verb==='keep'?'kept ':'rejected ')+n+' · row',prev}}; }
// Paint drag: ids → verb, flagged frames untouched.
function paint(marks,ids,verb,flags){ const m={...marks}, prev={}; let n=0; ids.forEach(id=>{ if(flags&&flags[id]||marks[id]===verb) return; prev[id]=marks[id]||null; m[id]=verb; n++; });
  return {marks:m,undo:{label:(verb==='keep'?'kept ':'rejected ')+n+' · painted',prev}}; }
function undoSweep(marks,undo){ const m={...marks}; Object.entries(undo.prev).forEach(([id,v])=>{ if(v==null) delete m[id]; else m[id]=v; }); return m; }
// Phone or camera, from EXIF Make/Model only — never from the file extension (DNG also comes from Leica, Pentax, Ricoh, DJI, converters).
// Unknown make → not a phone. Returns null for cameras, else {short, zoom} where zoom is the phone's own label (0.5× / 1× / 3×…) from the 35 mm-equivalent focal length.
function phoneOf(m){ const mk=(m&&m.make||'').trim(), md=(m&&m.model||'').trim(); if(!mk&&!md) return null;
  const ph=(/^(apple|google|xiaomi|redmi|poco|oneplus|oppo|vivo|realme|huawei|honor|motorola|nothing|fairphone|zte|nubia|tecno|infinix|hmd)\b/i.test(mk))||/^samsung/i.test(mk)&&!/^(NX|WB|EX|ST|PL|ES)\d/i.test(md)||/^sony/i.test(mk)&&/^(XQ-|SO-|Xperia)/i.test(md)||/^asus/i.test(mk)&&/^(ASUS_|ROG|Zenfone)/i.test(md)||/\b(iPhone|iPad|Pixel)\b/i.test(md);
  if(!ph) return null; const short=/^apple|^google/i.test(mk)||md.toLowerCase().startsWith(mk.toLowerCase())?md:(mk.charAt(0).toUpperCase()+mk.slice(1).toLowerCase()+' '+md);
  let zoom=''; if(m.fl35){ const r=m.fl35/24, Z=[0.5,1,2,3,5,10]; let best=Z[0]; Z.forEach(z=>{ if(Math.abs(Math.log(r/z))<Math.abs(Math.log(r/best))) best=z; }); zoom=best+'×'; } return {short,zoom}; }
// Auto look from the pixels of a preview (Edit's A, and Pick's "with auto" preview, Debug). autoStats reads a drawn image
// (an <img>, bitmap or canvas) at 160 px wide; autoLook turns the stats into the look Edit's Auto applies without a RAW recipe.
// Since 2026-12-06 it is the owner's own recipe, fitted to their finished Lightroom edits (199 edits on 11 capture days, scored
// leaving one day out, then on a held-out shoot; Tools/parity/auto_fit.py prints AUTO_FIT): white balance is left as shot (it
// was in 62 to 76 % of the edits, so Auto sets no wb and no tint), Highlights come down by the bright end (p95), Shadows open by
// the dark end (p10), Blacks by p05, Whites / Contrast / Vibrance are the recipe's constants, and Exposure follows the upper
// mid-tones (p75). With the owner's own Exposure that tone recipe lands within 0.3 to 0.5 ΔE2000 of their own sliders; Exposure is
// the part still off (about a quarter stop). A phone DNG's preview is already tone-mapped and has no edits to fit: it keeps the
// older rule (autoTails: a small exposure nudge on a clear miss, Highlights / Shadows only when a tail is clipped).
// autoWb is the grey-world estimate Auto used to apply; it is kept only to carry a look between two scenes (Edit's match).
// lookCss is a CSS stand-in for that look on a display-referred preview (Pick's tiles; never exported).
function autoStats(im){ const W=160, w0=im.naturalWidth||im.width, h0=im.naturalHeight||im.height; if(!w0||!h0) return null; const H=Math.max(1,Math.round(W*h0/w0)), c=document.createElement('canvas'); c.width=W; c.height=H; const x=c.getContext('2d',{willReadFrequently:true}); x.drawImage(im,0,0,W,H); return autoStatsOf(x.getImageData(0,0,W,H).data); }
function autoStatsOf(d){ const N=d.length>>2, Y=new Float32Array(N); let r=0,g=0,b=0,n=0;
  for(let i=0;i<N;i++){ const R=d[i*4]/255,G=d[i*4+1]/255,B=d[i*4+2]/255, y=0.2126*R+0.7152*G+0.0722*B; Y[i]=y; if(y>0.15&&y<0.85&&Math.max(R,G,B)<0.97){ r+=R; g+=G; b+=B; n++; } }
  const S=Array.from(Y).sort((a,b)=>a-b), q=f=>S[Math.min(N-1,Math.floor(f*N))]; let hi=0,lo=0; for(let i=0;i<N;i++){ if(S[i]>=0.985) hi++; if(S[i]<=0.02) lo++; }
  return {med:q(0.5),p01:q(0.01),p05:q(0.05),p10:q(0.10),p25:q(0.25),p75:q(0.75),p95:q(0.95),p99:q(0.99),clipHi:hi/N,clipLo:lo/N,r:n?r/n:0.5,g:n?g/n:0.5,b:n?b/n:0.5}; }
// slider = a + b · stat (encoded 0 … 1), kept inside the range the edits cover (their 2nd to 98th percentile); a bare number is a constant of the recipe
const AUTO_FIT={ev:[1.4275,-2.2188,'p75',-1.25,1.25],hl:[-27.8764,-48.1315,'p95',-90,-35],sh:[56.07,-28.9935,'p10',25,75],bl:[-17.701,-41.7373,'p05',-50,-10],wh:13,con:6,vib:15};
function autoTails(st,dng){ const lin=v=>v<=0.04045?v/12.92:Math.pow((v+0.055)/1.055,2.4), mL=Math.max(0.002,lin(st.med)), hiL=Math.max(0.002,lin(st.p99)); // the preview is already exposed by the camera: treat it as the baseline and only nudge clear misses
  let ev=0; if(st.med<0.30) ev=Math.min(dng?0.4:0.6,Math.log2(0.18/mL)*0.5, Math.max(0,Math.log2(0.995/hiL))+0.2); else if(st.med>0.62&&st.clipHi>0.01) ev=-Math.min(0.5,Math.log2(mL/0.18)*0.5); ev=Math.max(-0.5,Math.min(0.6,ev)); if(Math.abs(ev)<0.1) ev=0;
  const hl=st.clipHi>0.003||st.p99>0.97?-Math.round(Math.min(60,20+st.clipHi*800)):0, sh=st.clipLo>0.01||st.p05<0.05?Math.round(Math.min(40,10+st.clipLo*400)):0;
  return {ev:+(Math.round(ev/0.05)*0.05).toFixed(2),hl,sh}; }
function autoWb(st,wb0){ wb0=wb0||5500; if(!st) return {wb:wb0,tint:0}; const rb=Math.log(Math.max(0.02,st.b)/Math.max(0.02,st.r)), wb=Math.round(Math.max(2500,Math.min(10000,wb0*(1+Math.max(-0.3,Math.min(0.3,rb*0.55)))))/50)*50, gm=st.g-(st.r+st.b)/2, tint=Math.round(Math.max(-40,Math.min(40,-gm*300))); return {wb,tint}; }
function autoLook(st,o){ o=o||{}; if(!st) return {ev:0,hl:0,sh:0}; if(o.dng||st.p75==null) return autoTails(st,!!o.dng);
  const F=AUTO_FIT, at=k=>Math.max(F[k][3],Math.min(F[k][4],F[k][0]+F[k][1]*st[F[k][2]]));
  return {ev:+(Math.round(at('ev')/0.05)*0.05).toFixed(2),hl:Math.round(at('hl')),sh:Math.round(at('sh')),wh:F.wh,bl:Math.round(at('bl')),con:F.con,vib:F.vib}; }
// Per-shoot carry (2026-12-07): Auto follows the shoot. Every photo of the shoot whose look carries the recipe says where the
// owner's finished look sits beyond it: look − Auto's recipe for that photo, per slider. The carry is the weighted median of those
// (weight e^(−d / 5), d = how many edited photos away, 1 = the nearest on that side), pulled toward 0 by one photo's worth of
// doubt (× W / (W + 1)), so one edit moves Auto a little and a run of edits moves it most of the way. Measured on the owner's own
// edits in capture order (Tools/parity/auto_fit.py carry, the mehendi day held out): Exposure off by 0.29 → 0.19 stops, Whites
// 14.9 → 9.7, Blacks 5.6 → 5.3, Contrast 1.6 → 1.7, the rest as they were. pairs: [{d, look, rec, light}]. autoAdd puts a carry on a recipe (Exposure in 0.05 steps, the rest whole).
// Light (2026-12-07): a finished photo taken in other light counts as further away: `light` is how many stops its light value
// (lightValue: aperture, shutter and ISO from the file, what exiftool calls LightValue) is from this photo's, and each stop is one
// photo further (CARRY_LIGHT). So the edits made in this light lead when a shoot moves between sun and shade or indoors and out.
// The same replay (auto_fit.py carry --exif): Highlights 8.0 → 7.8, Shadows 8.9 → 8.8; held-out day Highlights 13.8 → 13.0,
// Shadows 11.4 → 11.0, Whites 9.0 → 8.8; Exposure and the held-out pixels unchanged (3.40 / 8.37 → 3.41 / 8.43). The light value
// as an input to the recipe itself was measured and does not hold on a new shoot (Whites 10.4 → 13.5 on the held-out day).
const AUTO_KEYS=['ev','hl','sh','wh','bl','con','vib'], CARRY_SCALE=5, CARRY_DOUBT=1, CARRY_LIGHT=1;
function lightValue(f){ const N=+(f&&f.fnum), t=+(f&&f.exp), s=+(f&&f.iso); return N>0&&t>0&&s>0?2*Math.log2(N)-Math.log2(t)-Math.log2(s/100):null; }
function autoCarries(L){ return !!L&&AUTO_KEYS.filter(k=>+L[k]).length>=4; }
function autoCarry(pairs){ const P=(pairs||[]).filter(x=>x&&x.look&&x.rec&&x.d>0), off={}; if(!P.length) return {n:0,off};
  const w=P.map(x=>Math.exp(-(x.d+CARRY_LIGHT*Math.abs(+x.light||0))/CARRY_SCALE)), W=w.reduce((a,b)=>a+b,0);
  AUTO_KEYS.forEach(k=>{ const r=P.map((x,i)=>[(+x.look[k]||0)-(+x.rec[k]||0),w[i]]).sort((a,b)=>a[0]-b[0]); let c=0, m=r[r.length-1][0]; for(const [v,wi] of r){ c+=wi; if(c>=W/2){ m=v; break; } } off[k]=m*W/(W+CARRY_DOUBT); });
  return {n:P.length,off}; }
// What Auto set, remembered once the owner moves on from it (2026-12-07). An untouched Auto is the tag 'auto'; the first change after
// it turns the tag into autoWas: 'auto>' + Auto's seven sliders (AUTO_KEYS' order) + ';pick=±1' when the change was one of Auto's
// three. autoLog reads a shoot's looks and tags: how many Autos were kept as set, how many were changed, which of the three was
// taken, and how far each slider was moved from what Auto set (mean |move| over the changed ones, and the mean signed move: where
// Auto keeps landing wrong). Nothing leaves the page: the tags are saved, undone and redone with the looks they belong to.
function autoWas(L,pick){ return 'auto>'+AUTO_KEYS.map(k=>+(L&&L[k])||0).join(',')+(pick?';pick='+(pick>0?1:-1):''); }
function autoWasOf(tag){ if(typeof tag!=='string'||!tag.startsWith('auto>')) return null; const [v,...r]=tag.slice(5).split(';'), n=v.split(',').map(Number); if(n.length!==AUTO_KEYS.length||n.some(x=>!isFinite(x))) return null;
  const pk=r.map(x=>/^pick=(-?1)$/.exec(x)).find(Boolean); return {auto:Object.fromEntries(AUTO_KEYS.map((k,i)=>[k,n[i]])),pick:pk?+pk[1]:0}; }
function autoLog(looks,tags){ const out={n:0,kept:0,changed:0,picks:{darker:0,auto:0,brighter:0},move:{},lean:{},rows:[]}, sum={}, sgn={};
  Object.keys(tags||{}).sort().forEach(key=>{ const t=tags[key], L=(looks||{})[key]; if(!L) return; if(t==='auto'){ out.n++; out.kept++; out.picks.auto++; out.rows.push({key,kept:true,pick:0,d:{}}); return; }
    const w=autoWasOf(t); if(!w) return; const d={}; AUTO_KEYS.forEach(k=>{ const v=+((+L[k]||0)-w.auto[k]).toFixed(2); if(v) d[k]=v; }); const kept=!Object.keys(d).length; out.n++;
    out.picks[w.pick>0?'brighter':w.pick<0?'darker':'auto']++; if(kept) out.kept++; else { out.changed++; AUTO_KEYS.forEach(k=>{ sum[k]=(sum[k]||0)+Math.abs(d[k]||0); sgn[k]=(sgn[k]||0)+(d[k]||0); }); } out.rows.push({key,kept,pick:w.pick,d}); });
  AUTO_KEYS.forEach(k=>{ out.move[k]=out.changed?+(sum[k]/out.changed).toFixed(2):0; out.lean[k]=out.changed?+(sgn[k]/out.changed).toFixed(2):0; }); return out; }
function autoAdd(look,off){ const o={...look}; AUTO_KEYS.forEach(k=>{ if(!off||!off[k]) return; const v=(+o[k]||0)+off[k]; o[k]=k==='ev'?+(Math.round(v/0.05)*0.05).toFixed(2):Math.round(v); }); return o; }
// Edit's "match" stand-in (cssF0 with the tone map off) for the keys Auto sets. wb0 = the white balance the preview was shot at.
function lookCss(L,wb0){ if(!L) return 'none'; const ev=L.ev||0, hl=L.hl||0, sh=L.sh||0, tint=L.tint||0, b=Math.pow(2,ev*0.7+sh*0.0025+hl*0.001), c=(1-sh*0.0015+hl*0.001)*(1+(L.con||0)*0.004), f=[];
  if(Math.abs(b-1)>0.002) f.push('brightness('+b.toFixed(3)+')'); if(Math.abs(c-1)>0.002) f.push('contrast('+c.toFixed(3)+')');
  if(L.vib) f.push('saturate('+(1+L.vib*0.005).toFixed(3)+')'); const d=L.wb&&wb0?Math.log(L.wb/wb0)/Math.log(1.6):0; if(d>0.005) f.push('sepia('+Math.min(0.6,d*0.5).toFixed(3)+')'); else if(d<-0.005) f.push('hue-rotate('+(d*22).toFixed(1)+'deg) saturate('+(1+d*0.2).toFixed(3)+')'); if(tint) f.push('hue-rotate('+(tint*0.25).toFixed(1)+'deg)');
  return f.length?f.join(' '):'none'; }

// Colour grading, pictured. The Mac's `grade` stage (LookMath.grade; numpy `grade` in Tools/parity/lookmath.py; form and numbers in
// rules-v1.json stages.grade) gives every tone a colour; these are that stage's maths on a neutral grey, for Edit's tone strip.
// GRADE_K is a copy of rules-v1.json's coefficients: the fixtures hold the two equal, and gradeTone equal to the numpy copy on greys.
// Tone t is Oklab L, 0…1 (a grey's linear value is t³). Regions: t^g, g = 2^(−bal/100·balanceStops), through two raised-cosine steps
// between the centres, Blending their width; weights (shadows, midtones, highlights) sum to 1. Colour: the wheels' (a, b) offsets by
// those weights plus the global wheel, times the envelope (4L(1−L))^γ. Lightness: one monotone cubic through the centres. Lift raises
// black. Wheel degrees 0/60/…/300 are sRGB's red/yellow/green/cyan/blue/magenta, mapped to their Oklab angles.
// Left out: skin protection (it needs chroma to act on, and a grey has none) and grade.rel (the regions at the photo's own tones:
// the page does not know them, so the picture is of the fixed regions). The gamut roll-off is kept: a strong wheel carries a dark
// grey to the edge of sRGB, where the stage rolls it off (hue and L kept) instead of clamping a channel.
const GRADE_K={shadowsAt:0.25,midtonesAt:0.55,highlightsAt:0.85,minGap:0.08,blendAt0:0.1,blendAt50:1,blendAt100:2.5,balanceStops:1,chromaPerUnit:0.001,shadowsChroma:1,midtonesChroma:1,highlightsChroma:1,globalChroma:1,envelopeGamma:1,luminancePerUnit:0.005,liftPerUnit:0.0012,liftPower:3,skinProtect:0.8,skinChromaLo:0.02,skinChromaHi:0.05,gamutKnee:0.8,hueAt0:29.23,hueAt60:109.77,hueAt120:142.5,hueAt180:194.77,hueAt240:264.05,hueAt300:328.36};
const GRADE_REGIONS=[['sh','shadows'],['mid','midtones'],['hi','highlights'],['all','global']];
function gradeNum(L,k,d,lo,hi){ const v=L?L[k]:null; return typeof v==='number'&&isFinite(v)?Math.max(lo,Math.min(hi,v)):d; }
// the wheel's degrees → an Oklab hue angle in degrees, linear between the six hues' own
function gradeHue(w){ const K=GRADE_K, v=[K.hueAt0,K.hueAt60,K.hueAt120,K.hueAt180,K.hueAt240,K.hueAt300], x=((((+w||0)%360)+360)%360)/60, i=Math.min(5,Math.floor(x)), lo=v[i], hi=i===5?v[0]+360:v[i+1]; return lo+(hi-lo)*(x-i); }
// the regions' centres (Oklab L): inside 0.05 … 0.97, in order, at least minGap apart
function gradeCentres(){ const K=GRADE_K, gap=Math.min(0.2,Math.max(0.02,K.minGap)), a=[K.shadowsAt,K.midtonesAt,K.highlightsAt].sort((x,y)=>x-y), lo=Math.min(0.95-2*gap,Math.max(0.05,a[0])), hi=Math.min(0.97,Math.max(lo+2*gap,a[2])); return [lo,Math.min(hi-gap,Math.max(lo+gap,a[1])),hi]; }
// the monotone cubic (Fritsch–Carlson) through points whose y are kept in 0…1 and made non-decreasing; flat beyond the ends
function gradeSpline(P){ const n=P.length, xs=P.map(q=>q[0]), ys=[], d=[], m=new Array(n).fill(0); P.forEach((q,i)=>{ const y=Math.max(0,Math.min(1,q[1])); ys.push(i?Math.max(ys[i-1],y):y); });
  for(let i=0;i<n-1;i++) d.push((ys[i+1]-ys[i])/Math.max(1e-6,xs[i+1]-xs[i])); m[0]=d[0]; m[n-1]=d[n-2]; for(let i=1;i<n-1;i++) m[i]=d[i-1]*d[i]<=0?0:(d[i-1]+d[i])/2;
  for(let i=0;i<n-1;i++){ if(d[i]===0){ m[i]=m[i+1]=0; continue; } const a=m[i]/d[i], b=m[i+1]/d[i], q=a*a+b*b; if(q>9){ const t=3/Math.sqrt(q); m[i]=t*a*d[i]; m[i+1]=t*b*d[i]; } }
  return x=>{ if(x<=xs[0]) return ys[0]; if(x>=xs[n-1]) return ys[n-1]; let i=0; while(i<n-2&&x>xs[i+1]) i++; const h=xs[i+1]-xs[i], t=(x-xs[i])/h, t2=t*t, t3=t2*t;
    return Math.max(0,Math.min(1,(2*t3-3*t2+1)*ys[i]+(t3-2*t2+t)*h*m[i]+(-2*t3+3*t2)*ys[i+1]+(t3-t2)*h*m[i+1])); }; }
// the stage's numbers for one look (LookMath.GradeForm), fixed regions
function gradeForm(L){ const K=GRADE_K, c=gradeCentres(), b=gradeNum(L,'grade.blend',50,0,100), wide=Math.max(0.02,b<=50?K.blendAt0+(K.blendAt50-K.blendAt0)*b/50:K.blendAt50+(K.blendAt100-K.blendAt50)*(b-50)/50), lp=Math.max(1,K.liftPower);
  const f={centres:c,edge1:(c[0]+c[1])/2,inv1:1/Math.max(1e-3,wide*(c[1]-c[0])),edge2:(c[1]+c[2])/2,inv2:1/Math.max(1e-3,wide*(c[2]-c[1])),gamma:Math.pow(2,-gradeNum(L,'grade.bal',0,-100,100)/100*K.balanceStops),env:Math.max(0.05,K.envelopeGamma),liftPower:lp,lift:Math.min(0.9/lp,Math.max(0,gradeNum(L,'grade.lift',0,0,100)*K.liftPerUnit)),knee:Math.min(0.98,Math.max(0.5,K.gamutKnee)),lum:null};
  let runs=f.lift>0; GRADE_REGIONS.forEach(([r,name])=>{ const s=gradeNum(L,'grade.'+r+'.s',0,0,100), amount=s*K.chromaPerUnit*Math.max(0,K[name+'Chroma']), h=gradeHue(gradeNum(L,'grade.'+r+'.h',0,-Infinity,Infinity))*Math.PI/180; f[r]=[amount*Math.cos(h),amount*Math.sin(h)]; if(s||gradeNum(L,'grade.'+r+'.l',0,-100,100)) runs=true; });
  const la=gradeNum(L,'grade.all.l',0,-100,100), lums=['sh','mid','hi'].map(r=>gradeNum(L,'grade.'+r+'.l',0,-100,100)+la);
  if(lums.some(Boolean)){ const xs=c.map(x=>Math.pow(x,1/f.gamma)); f.lum=gradeSpline([[0,0],...xs.map((x,i)=>[x,Math.pow(x,Math.pow(2,-lums[i]*K.luminancePerUnit))]),[1,1]]); }
  f.runs=runs; return f; }
function gradeStep(x){ return 0.5-0.5*Math.cos(Math.PI*Math.max(0,Math.min(1,x+0.5))); }
function gradeW(f,t){ const u=Math.pow(Math.max(0,Math.min(1,t)),f.gamma), s1=gradeStep((u-f.edge1)*f.inv1), s2=gradeStep((u-f.edge2)*f.inv2); return [1-s1,s1*(1-s2),s1*s2]; }
// how much of shadows, midtones and highlights a tone is (never negative, summing to 1); the largest is the region under a press there
function gradeWeights(L,t,f){ return gradeW(f||gradeForm(L),+t||0); }
function gradeLin(l,a,b){ const x=Math.pow(l+0.3963377774*a+0.2158037573*b,3), y=Math.pow(l-0.1055613458*a-0.0638541728*b,3), z=Math.pow(l-0.0894841775*a-1.2914855480*b,3); return [4.0767416621*x-3.3077115913*y+0.2309699292*z,-1.2684380046*x+2.6097574011*y-0.3413193965*z,-0.0041960863*x-0.7034186147*y+1.7076147010*z]; }
// the colour the stage gives a neutral grey of tone t: [r, g, b], sRGB-encoded, 0…1. f: a gradeForm(L) to reuse across a strip.
function gradeTone(L,t,f){ f=f||gradeForm(L); t=Math.max(0,Math.min(1,+t||0)); const enc=v=>{ v=Math.max(0,Math.min(1,v)); return v<=0.0031308?12.92*v:1.055*Math.pow(v,1/2.4)-0.055; }, grey=()=>{ const v=enc(t*t*t); return [v,v,v]; }; if(!f.runs) return grey();
  const w=gradeW(f,t), L1=f.lum&&t>0&&t<1?f.lum(t):t, c1=Math.max(0,Math.min(1,L1)), L2=f.lift>0?L1+f.lift*Math.pow(1-c1,f.liftPower):L1, Lc=Math.max(0,Math.min(1,L2)), e=Math.pow(Math.max(0,4*Lc*(1-Lc)),f.env);
  const a=(f.all[0]+w[0]*f.sh[0]+w[1]*f.mid[0]+w[2]*f.hi[0])*e, b=(f.all[1]+w[0]*f.sh[1]+w[1]*f.mid[1]+w[2]*f.hi[1])*e; if(a===0&&b===0&&L2===t) return grey();
  const inside=q=>Math.min(...gradeLin(L2,a*q,b*q))>=0; let s=1;
  if(Math.hypot(a,b)>1e-9&&!inside(1/f.knee)){ let lo=0, hi=1/f.knee; for(let i=0;i<12;i++){ const mid=(lo+hi)/2; if(inside(mid)) lo=mid; else hi=mid; } const u=1/Math.max(1e-6,lo); s=lo*(f.knee+(1-f.knee)*(1-Math.exp(-(u-f.knee)/(1-f.knee)))); }
  return gradeLin(L2,a*s,b*s).map(enc); }
// the strip: n CSS colours, black to white, each the graded grey at its tone
function gradeStrip(L,n){ const f=gradeForm(L), o=[]; n=Math.max(2,n|0||32); for(let i=0;i<n;i++) o.push('rgb('+gradeTone(L,i/(n-1),f).map(v=>Math.round(v*255)).join(',')+')'); return o; }

const LuminaCore={TIME_DETAIL,phoneOf,ham,peakOf,rowScore,sweep,undoSweep,rowDone,paint,jpegTiff,editFilter,parseHead,assemblePreview,measure,crc32,zip,mergeXmp,freshXmp,retouchXmp,xmpRead,labelXmp,LABELS,copyName,copyProblem,hasDevelop,buildShoot,STACK_SOFT_PCT,pctOf,MOMENT,moments,exportPlan,lookString,parseLook,autoStats,autoStatsOf,autoLook,autoWb,AUTO_KEYS,autoCarries,autoCarry,autoAdd,lightValue,autoWas,autoWasOf,autoLog,lookCss,GRADE_K,gradeCentres,gradeWeights,gradeTone,gradeStrip};
g.LuminaCore=LuminaCore; if(typeof module!=='undefined'&&module.exports) module.exports=LuminaCore;
})(typeof window!=='undefined'?window:globalThis);
