// Sound in Skim's Viewer (2026-12-06): where a clip's plain PCM sits in the file (pcmTable, from the moov box), the wave
// read from it (pcmWave), the level's maths (volGain, dbSay) and the clip's own level in the Reel's gain keys (reelGains'
// fourth argument). The plain functions are read out of the page and run on a file built here.
//
//   node --test Tests/web/skim-sound.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod } from './skim-export.mjs';

const src = fs.readFileSync(PAGE, 'utf8');
const SD = /static SD = (\{[^}]+\});/.exec(src); assert.ok(SD, 'static SD in the page');
const C = new Function('return class Component {\n static SD = ' + SD[1] + ';\n static RL = {near:0.6, duck:0.28, music:0.9};\n'
  + [['pcmTable', 'static pcmTable(mv) {'], ['pcmWave', 'static async pcmWave(f, T) {'], ['volGain', 'static volGain(db) {'], ['dbSay', 'static dbSay(db) {'], ['reelGains', 'static reelGains('],
    ['sndNorm', 'static sndNorm(v) {'], ['sndPlain', 'static sndPlain(N) {'], ['sndPack', 'static sndPack(N) {'], ['sndSame', 'static sndSame(a, b) {'], ['sndOff', 'static sndOff(p, t) {'], ['sndDb', 'static sndDb(N, t) {'], ['sndFade', 'static sndFade(N, t, a, b) {'], ['sndGain', 'static sndGain(N, t, a, b) {']].map(([n, sig]) => extractMethod(src, n, sig)).join('\n') + '\n}')();

// a box, and the boxes of a sound track: fmt 'twos' …, ch channels, bits a sample, `chunks` of `spc` frames each at `offs`
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; }, u16 = n => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const box = (t, ...kids) => { const body = Buffer.concat(kids); return Buffer.concat([u32(body.length + 8), Buffer.from(t, 'latin1'), body]); };
const full = (t, ...kids) => box(t, u32(0), ...kids);
const hdlr = kind => full('hdlr', u32(0), Buffer.from(kind, 'latin1'), Buffer.alloc(12), Buffer.from('h\0', 'latin1'));
const soundEntry = (fmt, ch, bits, rate, ...kids) => { const body = Buffer.concat([Buffer.alloc(6), u16(1), u16(0), u16(0), u32(0), u16(ch), u16(bits), u16(0), u16(0), u32(rate * 65536), ...kids]); return Buffer.concat([u32(body.length + 8), Buffer.from(fmt, 'latin1'), body]); };
const soundTrak = (o) => box('trak', box('mdia', hdlr('soun'), box('minf', box('stbl',
  full('stsd', u32(1), soundEntry(o.fmt, o.ch, o.bits, o.rate, ...(o.kids || []))),
  full('stsc', u32(1), u32(1), u32(o.spc), u32(1)),
  full(o.co64 ? 'co64' : 'stco', u32(o.offs.length), ...o.offs.map(x => o.co64 ? Buffer.concat([u32(0), u32(x)]) : u32(x))),
  full('stsz', u32(o.ch * o.bits / 8), u32(o.count != null ? o.count : o.spc * o.offs.length))))));
const videoTrak = () => box('trak', box('mdia', hdlr('vide'), box('minf', box('stbl', full('stsd', u32(0))))));
const moov = (...traks) => new Uint8Array(box('moov', full('mvhd', Buffer.alloc(96)), ...traks));

test('Sony\'s sound (twos, 16-bit big-endian, two channels) is found by its table: format, rate, every chunk and its first frame', () => {
  const T = C.pcmTable(moov(videoTrak(), soundTrak({fmt:'twos', ch:2, bits:16, rate:48000, spc:24024, offs:[1000, 200000, 400000]})));
  assert.deepEqual({fmt:T.fmt, ch:T.ch, bytes:T.bytes, rate:T.rate, be:T.be, frames:T.frames}, {fmt:'twos', ch:2, bytes:2, rate:48000, be:true, frames:72072});
  assert.deepEqual(T.chunks, [{off:1000, n:24024, f0:0}, {off:200000, n:24024, f0:24024}, {off:400000, n:24024, f0:48048}]);
  assert.ok(Math.abs(T.dur - 1.5015) < 1e-9);
  const L = C.pcmTable(moov(soundTrak({fmt:'sowt', ch:1, bits:16, rate:44100, spc:100, offs:[64], co64:true})));
  assert.equal(L.be, false, 'sowt is little-endian'); assert.equal(L.chunks[0].off, 64, 'co64 offsets');
  const I = C.pcmTable(moov(soundTrak({fmt:'ipcm', ch:2, bits:24, rate:48000, spc:10, offs:[64], kids:[full('pcmC', Buffer.from([1, 24]))]})));
  assert.deepEqual([I.be, I.bytes], [false, 3], 'ipcm says its byte order in pcmC');
});

test('no sound track is said; compressed sound, and a table that does not add up, are left to the browser', () => {
  assert.deepEqual(C.pcmTable(moov(videoTrak())), {none:true});
  assert.equal(C.pcmTable(moov(videoTrak(), soundTrak({fmt:'mp4a', ch:2, bits:16, rate:48000, spc:1024, offs:[64]}))), null, 'AAC');
  assert.equal(C.pcmTable(moov(soundTrak({fmt:'twos', ch:2, bits:16, rate:48000, spc:100, offs:[64, 464], count:7}))), null, 'stsz counts something else');
  assert.equal(C.pcmTable(null), null); assert.equal(C.pcmTable(new Uint8Array(40)), null);
});

test('the wave is read from the file at those offsets: quiet where the samples are quiet, the peak where they peak', async () => {
  // 3 chunks of 4800 stereo frames: silence, a 0.5 square wave on the left only (7 frames a cycle: the reader takes every
  // other frame here, and must still meet both halves), a −0.25 level on both
  const spc = 4800, pcm = k => { const b = Buffer.alloc(spc * 4); for (let i = 0; i < spc; i++) { const l = k === 1 ? (i % 7 < 3 ? 0.5 : -0.5) : k === 2 ? -0.25 : 0, r = k === 2 ? -0.25 : 0; b.writeInt16BE(Math.round(l * 32767), i * 4); b.writeInt16BE(Math.round(r * 32767), i * 4 + 2); } return b; };
  const head = Buffer.alloc(100, 7), gap = Buffer.alloc(333, 9), bytes = Buffer.concat([head, pcm(0), gap, pcm(1), gap, pcm(2)]), offs = [100, 100 + spc * 4 + 333, 100 + 2 * (spc * 4 + 333)];
  const T = C.pcmTable(moov(soundTrak({fmt:'twos', ch:2, bits:16, rate:48000, spc, offs}))), W = await C.pcmWave(new Blob([bytes]), T);
  assert.equal(W.n, Math.min(C.SD.bins, Math.ceil(spc * 3 / 32)));
  const part = k => { let lo = 1, hi = -1; for (let b = Math.ceil(W.n * k / 3) + 1; b < Math.floor(W.n * (k + 1) / 3) - 1; b++) { lo = Math.min(lo, W.mn[b]); hi = Math.max(hi, W.mx[b]); } return [Math.round(lo * 100) / 100, Math.round(hi * 100) / 100]; };
  assert.deepEqual(part(0), [0, 0], 'silence'); assert.deepEqual(part(1), [-0.5, 0.5], 'the square wave (the louder channel)'); assert.deepEqual(part(2), [-0.25, -0.25], 'a level');
  assert.equal(await C.pcmWave(new Blob([bytes.subarray(0, 5000)]), T), null, 'a table that points past the end of the file: no wave');
});

test('the level: 0 dB is the clip as recorded, −30 is silent, +12 the most; said in words', () => {
  assert.equal(C.volGain(0), 1); assert.ok(Math.abs(C.volGain(-6) - 0.5012) < 1e-4); assert.ok(Math.abs(C.volGain(12) - 3.981) < 1e-3);
  assert.equal(C.volGain(C.SD.min), 0); assert.equal(C.volGain(-80), 0); assert.equal(C.volGain(NaN), 0);
  assert.deepEqual([0, 6, -6, 2.5, -0.5, -30].map(C.dbSay), ['0 dB', '+6 dB', '−6 dB', '+2.5 dB', '−0.5 dB', 'silent']);
  assert.deepEqual([C.SD.min, C.SD.max, C.SD.step], [-30, 12, 0.5]);
});

test('the Reel\'s clip gain keys carry each clip\'s own level; without one they are as before', () => {
  const S = [{id:'a', at:0, a:0, len:2}, {id:'b', at:2, a:0, len:2}], voice = () => false;
  const plain = C.reelGains(S, voice, false), lv = C.reelGains(S, voice, false, s => s.id === 'b' ? 0.5 : 1);
  assert.ok(plain.clip.every(k => k.v === 1)); assert.deepEqual(C.reelGains(S, voice, false, () => 1), plain);
  const at = (K, t) => { let v = K[0].v; for (const k of K) if (k.t <= t) v = k.v; return v; };
  assert.equal(at(lv.clip, 1), 1); assert.equal(at(lv.clip, 3.5), 0.5, 'the second shot at half');
  const mu = C.reelGains(S, voice, true, s => s.id === 'b' ? 2 : 1);
  assert.ok(Math.abs(at(mu.clip, 1) - 0.55) < 1e-9, 'under music, no voice: 0.55'); assert.ok(Math.abs(at(mu.clip, 3.5) - 1.1) < 1e-9, '× the clip\'s own 2');
});

test('the page wires it: the Viewer plays at the level, the Reel multiplies by it, Render gets it, one undo step a drag', () => {
  assert.match(src, /this\.sdApply\(\);[^\n]*\n\s*Promise\.resolve\(v\.play\(\)\)\.then\(ok, \(\) => \{ if \(v\.muted\) return no\(\); v\.muted = true;/, 'play: at the level, and without sound where the browser refuses it');
  assert.match(src, /c:\(mu \? \(voice \? 1 : 0\.55\) : 1\) \* this\.sdGainAt\(this\.rlOn\.rlShot \|\| s, ct\)/, 'the Reel: the shot\'s sound at its clip\'s time');
  assert.match(src, /sdGainAt\(s, ct\) \{ return Component\.sndGain\(this\.sndOf\(s\.id\), ct, s\.a, Component\.clipEnd\(s\)\); \}/, 'fades at the shot\'s own ends (its clip\'s seconds, whatever its speed)');
  assert.match(src, /Component\.reelGains\(S, \(s, ct\) => this\.rlVoice\(s, ct\), !!\(mu && mu\.file\), s => \{ const N = this\.sndOf\(s\.id\); return Component\.sndPlain\(N\) \? Component\.volGain\(N\.g\) : 1; \}, \(s, ct\) => \{ const N = this\.sndOf\(s\.id\); return Component\.sndPlain\(N\) \? 1 : this\.sdGainAt\(s, ct\); \}\)/, 'Render: a plain level as before, points and fades as a shape');
  assert.match(src, /v\.currentTime; this\.olPaint\(\); this\.fgPaint\(\); this\.sbHead\(\); this\.sdApply\(\);/, 'the Viewer: set again each frame it plays');
  assert.match(src, /closest\('\[data-lumina="sound"\]'\); if \(sl\) \{ e\.preventDefault\(\); return this\.sdWheel\(e, sl\); \}/, 'two fingers on the lane are the lane\'s');
  assert.match(src, /undo\(\) \{[^\n]*if \(this\.sdWh\) \{ this\.sdWhEnd\(true\); return setTimeout\(\(\) => this\.undo\(\), 0\); \}/, '⌘Z while the fingers still rest: the scroll is a step first');
  assert.match(src, /if \(step\.k === 'vol'\) \{/, 'undo');
  assert.match(src, /el\.muted = true; el\.playsInline = true;/, 'a new <video> starts silent: scrubbing makes no sound');
  // habits (the fold, Sound off) are not marks: the page drops every lumina-skim:* key but the clock on a new visit
  assert.match(src, /localStorage\.getItem\('lumina-skimrail'\) === 'more'/); assert.match(src, /localStorage\.getItem\('lumina-skimhear'\) !== 'off'/);
  assert.ok(!/lumina-skim:(rail|hear)/.test(src), 'neither is kept under the marks\' prefix');
});

// 345: points and fades
test('a clip\'s sound as kept: a number while only the level is set, else level, fades and points', () => {
  assert.deepEqual(C.sndNorm(undefined), {g:0, fi:0, fo:0, p:[]}); assert.deepEqual(C.sndNorm(6), {g:6, fi:0, fo:0, p:[]}); assert.equal(C.sndNorm(99).g, 12); assert.equal(C.sndNorm('x').g, 0);
  const N = C.sndNorm({g:-3, fi:0.5, p:[[4, -6], [1, 0], ['x', 1], [2]]});
  assert.deepEqual(N, {g:-3, fi:0.5, fo:0, p:[[1, 0], [4, -6]]}, 'points in time order, the broken ones dropped');
  assert.equal(C.sndPack(C.sndNorm(6)), 6); assert.equal(C.sndPack(C.sndNorm(0)), 0, 'nothing set: nothing kept');
  assert.deepEqual(C.sndPack(N), {g:-3, fi:0.5, p:[[1, 0], [4, -6]]}); assert.deepEqual(C.sndNorm(C.sndPack(N)), N, 'there and back');
  assert.ok(C.sndPlain(C.sndNorm(6)) && !C.sndPlain(N)); assert.ok(C.sndSame(C.sndNorm(6), {g:6, fi:0, fo:0, p:[]}) && !C.sndSame(N, C.sndNorm(-3)));
});

test('the level over the clip\'s time: points ride on the level, held before the first and after the last', () => {
  const N = C.sndNorm({g:-3, p:[[1, 0], [4, -6]]});
  assert.deepEqual([0, 1, 2.5, 4, 9].map(t => C.sndDb(N, t)), [-3, -3, -6, -9, -9]);
  assert.equal(C.sndDb(C.sndNorm({g:10, p:[[1, 6]]}), 1), 12, 'never past +12'); assert.equal(C.sndDb(C.sndNorm({g:-20, p:[[1, -20]]}), 1), -30);
  assert.equal(C.sndGain(C.sndNorm({g:-20, p:[[1, -20]]}), 1), 0, 'a point at the foot is silence');
  assert.equal(C.sndOff([], 3), 0); assert.equal(C.sndOff([[2, 4]], 0), 4, 'one point: the whole line');
});

test('fades: from the ends of the part that is heard, straight, never past its middle', () => {
  const N = C.sndNorm({g:0, fi:1, fo:2});
  assert.deepEqual([10, 10.5, 11, 15, 18, 19, 20].map(t => C.sndFade(N, t, 10, 20)), [0, 0.5, 1, 1, 1, 0.5, 0]);
  assert.equal(C.sndFade(N, 10.25, 10, 11), 0.5, 'a 1 s part: half a second each way at most'); assert.equal(C.sndFade(N, 10.75, 10, 11), 0.5);
  assert.equal(C.sndFade(C.sndNorm(6), 10, 10, 20), 1); assert.equal(C.sndGain(N, 10.5, 10, 20), 0.5); assert.equal(C.sndGain(N, 10.5), 1, 'no part given: no fade');
  assert.ok(Math.abs(C.sndGain(C.sndNorm({g:6, fi:1}), 0.5, 0, 4) - C.volGain(6) / 2) < 1e-9, 'level × fade');
});

test('the Reel\'s clip keys with a shape: read through the fades and points, straight runs as two keys', () => {
  const S = [{id:'a', at:0, a:5, len:2}, {id:'b', at:2, a:0, len:2}], voice = () => false, lin = (K, t) => { let p = K[0]; for (const k of K) { if (k.t > t) return p.v + (k.v - p.v) * (t - p.t) / (k.t - p.t || 1); p = k; } return p.v; };
  const plain = C.reelGains(S, voice, false, () => 1);
  assert.deepEqual(C.reelGains(S, voice, false, () => 1, () => 1), plain, 'no shot with a shape: the keys as before');
  const Nb = C.sndNorm({g:0, fi:1, fo:0.5}), G = C.reelGains(S, voice, false, () => 1, (s, ct) => s.id === 'b' ? C.sndGain(Nb, ct, s.a, s.a + s.len) : 1);
  for (let i = 1; i < G.clip.length; i++) assert.ok(G.clip[i].t > G.clip[i - 1].t, 'keys in time order');
  assert.ok(G.clip.length <= 8, 'four straight runs, not a key every 0.05 s (' + G.clip.length + ')');
  for (const [t, v] of [[1, 1], [1.99, 1], [2, 0], [2.5, 0.5], [3, 1], [3.4, 1], [3.75, 0.5], [4, 0]]) assert.ok(Math.abs(lin(G.clip, t) - v) < 0.03, 'at ' + t + ' s: ' + lin(G.clip, t) + ' for ' + v);
  // under music the dip and the shape multiply
  const M = C.reelGains(S, voice, true, () => 1, (s, ct) => s.id === 'b' ? C.sndGain(Nb, ct, s.a, s.a + s.len) : 1);
  assert.ok(Math.abs(lin(M.clip, 1) - 0.55) < 1e-6 && Math.abs(lin(M.clip, 2.5) - 0.275) < 0.02 && M.music.length === plain.music.length + C.reelGains(S, voice, true).music.length);
  // a level point mid shot: a ramp between the points, at the clip's own time (shot a starts 5 s into its clip)
  const Na = C.sndNorm({g:0, p:[[5.5, 0], [6.5, -30]]}), P = C.reelGains(S, voice, false, () => 1, (s, ct) => s.id === 'a' ? C.sndGain(Na, ct, s.a, s.a + s.len) : 1);
  assert.ok(Math.abs(lin(P.clip, 0.25) - 1) < 0.02 && lin(P.clip, 1.6) < 0.01 && Math.abs(lin(P.clip, 2.5) - 1) < 0.02, 'full, then down to silence, the next shot full again');
});

test('the lane: 88 px, a closer view to 16 ×, the wave read finely enough for it', () => {
  assert.deepEqual([C.SD.h, C.SD.zmax, C.SD.bins, C.SD.wpx, C.SD.fstep], [88, 16, 4800, 16, 0.05]);
  // 367: the dock is the Viewer grid's own child, full width where the info's panel still fits in the room that leaves it
  assert.match(src, /<sc-if value="\{\{ sdOn \}\}" hint-placeholder-val="\{\{ false \}\}"><div data-lumina="sound"[^>]*style="grid-column:\{\{ sdCol \}\};grid-row:\{\{ sdRow \}\};align-self:end;min-width:0;position:relative;height:\{\{ sdH \}\}px;/, 'the lane is a child of the Viewer\'s grid');
  assert.ok(!/it\.sd(On|H|Db|DbC|Say|Tip|Now)\b/.test(src), 'no clip in the row carries the lane');
  assert.match(src, /this\.sdFoot = 0; const sdV = this\.sdVals\(c\), sr = sdV\.sdOn \? 1 : 0, wide = side && !!sr && this\.gsRoom\(\) - \(Component\.SD\.h \+ 20\) >= Component\.SD\.rail; this\.sdFoot = wide \? Component\.SD\.h \+ 20 : 0;/, 'full width where the dense panel still fits');
  assert.match(src, /- Component\.GS\.chrome - bar - \(st\.lv >= 2 \? this\.sdFoot \|\| 0 : 0\); \}/, 'what the dock takes goes off the panel\'s room');
  assert.equal(C.SD.rail, 600);
  assert.match(src, /onPointerDown="\{\{ sdDown \}\}" onPointerMove="\{\{ sdOver \}\}" onPointerLeave="\{\{ sdOut \}\}" onDoubleClick="\{\{ sdDbl \}\}"/);
  assert.ok(!/sound-level|sdLnRef/.test(src), 'the level line is drawn with the wave now');
  assert.match(src, /vh - 424\], under = \[Math\.max\(280, vw - 2 \* padX\), vh - 524\]/, 'the Viewer gives the lane its 44 px');
});
