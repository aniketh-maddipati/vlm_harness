// Camera shake in the Skim page (roadmap P7.1): the Mac's measure (SkimShake, through lumina.video.shake) as the facts carry
// it, the words the facts line says, the chip and the ask line's records. The plain functions are read out of the page.
//
//   node --test Tests/web/skim-shake.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PAGE, extractMethod } from './skim-export.mjs';

const PAGE_PATH = typeof PAGE === 'string' ? PAGE : fileURLToPath(PAGE), src = fs.readFileSync(PAGE_PATH, 'utf8'), DIR = path.dirname(PAGE_PATH);
const C = {SHAKE_SEC:300, ACC:{short:2, dark:-3, crush:50, blur:0.15}};
for (const [name, args] of [['shakeFacts', 'm'], ['keepShake', 'prev, f'], ['shakeSay', 'f, measuring'], ['accidental', 'c'], ['askItems', 'clips, marks, gOf, by']]) {
  const body = extractMethod(src, name, 'static ' + name + '(' + args + ') {').replace(/^static /, 'function ');
  C[name] = new Function('Component', 'return ' + body)(C);
}
const A = createRequire(import.meta.url)(path.join(DIR, '../lumina-cull/lumina-ask.js')).surface('skim');

// the Mac's answer (SkimShake.Measure.json) for a 3 s clip
const mac = (shake, shaky, extra) => ({fps:23.98, dur:3, frames:72, capped:false, shake, worst:Math.max(shake, 1.2), pan:extra && extra.pan != null ? extra.pan : 8, shaky,
  sec:{t:[0, 1, 2], n:[23, 24, 24], jumps:[0, 0, 1], pan:[5, 8, 2], shake:[shake, 1.2, shake], sharp:[0.9, 0.4, null], luma:[0.5, 0.5, 0.1]}, ...(extra || {})});

test('the Mac’s answer becomes the facts: the flag only where the Mac calls the clip shaky, the numbers always', () => {
  const steady = C.shakeFacts(mac(0.12, false));
  assert.equal(steady.motion, null);
  assert.deepEqual({clip:steady.shake.clip, worst:steady.shake.worst, pan:steady.shake.pan, capped:steady.shake.capped, more:steady.shake.more}, {clip:0.12, worst:1.2, pan:8, capped:false, more:false});
  assert.deepEqual(steady.shake.sec, {pan:[5, 8, 2], shake:[0.12, 1.2, 0.12], sharp:[0.9, 0.4, null], luma:[0.5, 0.5, 0.1]});
  assert.equal(C.shakeFacts(mac(0.8, true)).motion, 'shaky');
  assert.equal(C.shakeFacts(null), null); assert.equal(C.shakeFacts({why:'the clip is not in the opened folder'}), null); assert.equal(C.shakeFacts({sec:{}}), null, 'no pan number is no measure');
  const whip = C.shakeFacts(mac(null, false, {pan:388.4, worst:null}));
  assert.equal(whip.motion, null); assert.equal(whip.shake.clip, null); assert.equal(whip.shake.pan, 388.4, 'a clip that whips from end to end: no shake number, its pan');
});

test('a long clip’s seconds are cut for the saved cover, and the facts say so', () => {
  const long = Array.from({length:600}, (_, i) => i / 100);
  const f = C.shakeFacts({fps:24, dur:600, frames:14400, capped:true, shake:0.2, worst:3, pan:40, shaky:false, sec:{t:long.map((_, i) => i), pan:long, shake:long, sharp:long, luma:long}});
  assert.equal(f.shake.sec.shake.length, 300); assert.equal(f.shake.more, true); assert.equal(f.shake.capped, true);
  assert.match(C.shakeSay(f, true), / · the first 10 min$/);
});

test('facts made again from the frames keep the shake', () => {
  const prev = {state:'ready', sharp:0.5, ...C.shakeFacts(mac(0.8, true))}, again = C.keepShake(prev, {state:'ready', sharp:0.6});
  assert.equal(again.sharp, 0.6); assert.equal(again.motion, 'shaky'); assert.equal(again.shake.clip, 0.8);
  assert.deepEqual(C.keepShake({state:'ready'}, {state:'ready', sharp:0.6}), {state:'ready', sharp:0.6});
  assert.deepEqual(C.keepShake(null, {state:'ready'}), {state:'ready'});
});

test('the facts line: the number with the word, the worst second when it differs, a fast pan; before the answer, what is going on', () => {
  assert.equal(C.shakeSay({...C.shakeFacts(mac(0.12, false))}, true), 'steady · 0.12 % of the frame a frame · worst second 1.20 %');
  assert.equal(C.shakeSay({...C.shakeFacts(mac(1.2, true))}, true), 'shaky · 1.20 % of the frame a frame');
  assert.equal(C.shakeSay({...C.shakeFacts(mac(0.5, true, {pan:388.4}))}, true), 'shaky · 0.50 % of the frame a frame · worst second 1.20 % · pans up to 388 % a second');
  assert.equal(C.shakeSay({...C.shakeFacts(mac(null, false, {pan:388.4, worst:null}))}, true), 'pans up to 388 % a second · no steady second to read');
  assert.equal(C.shakeSay({state:'ready'}, true), 'being measured', 'the app: the Mac has not answered yet');
  assert.equal(C.shakeSay({state:'ready'}, false), '—', 'a browser: nothing measures it');
  assert.match(src, /SHAKE_TIP = 'Shake: how far the picture jitters from one frame to the next once the camera/);
});

test('the ask line’s records: shaky from the flag, the shake and pan numbers, nothing before the Mac answers', () => {
  const ready = {id:'a', t:'2026-07-14T16:20:00', dur:12, fps:23.976, w:3840, h:2160, profile:{gamma:'S-Log3'}, facts:{state:'ready', ev:0, crush:1, sharp:0.8, ...C.shakeFacts(mac(0.8, true, {pan:120}))}};
  const steady = {...ready, id:'b', facts:{state:'ready', ev:0, crush:1, sharp:0.8, ...C.shakeFacts(mac(0.1, false, {pan:5}))}};
  const waiting = {...ready, id:'c', facts:{state:'ready', ev:0, crush:1, sharp:0.8}};
  const whip = {...ready, id:'d', facts:{state:'ready', ev:0, crush:1, sharp:0.8, ...C.shakeFacts(mac(null, false, {pan:388, worst:null}))}};
  const items = C.askItems([ready, steady, waiting, whip], {}, {});
  assert.deepEqual(items.map(it => [it.motion, it.shake, it.pan]), [['shake', 0.8, 120], [null, 0.1, 5], [null, null, null], [null, null, 388]]);
  const X = A.context(items, {rate:23.976, noMotion:!items.some(it => it.pan != null)});
  const ids = q => A.resolve(A.parse(q, X).st, items, X).ids;
  assert.deepEqual(ids('shaky'), ['a']); assert.deepEqual(ids('pans'), ['a', 'd']); assert.deepEqual(ids('steady'), ['b'], 'a clip the Mac has not measured is never steady, nor is a whip');
  assert.ok(A.chain('cut the shaky ones', items, X).plan.ok);
  const none = C.askItems([waiting], {}, {}), X0 = A.context(none, {rate:23.976, noMotion:!none.some(it => it.pan != null)});
  assert.match(A.chain('shaky', none, X0).plan.why, /^motion is not measured yet/);
});
