// Layers in the Skim Viewer's Outline: which layers stay in front of a removal, and where a click on a layer's picture
// counts as landing. The page is the one implementation; the functions are read out of it the way
// skim-outlines.test.mjs reads its own. The page in a browser is skim-outline-layers-browser.mjs.
//
//   node --test Tests/web/skim-outline-layers.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGE, extractMethod } from './skim-export.mjs';

const src = fs.readFileSync(PAGE, 'utf8');
const C = {};
for (const [name, args] of [['olInside', 'loops, x, y'], ['lyPoint', 's'], ['lyCells', 's, gw, gh'], ['lyFront', 'pick, layers, gw, gh'], ['frKept', 'e, s']]) {
  const body = extractMethod(src, name, 'static ' + name + '(' + args + ') {').replace(/^static /, 'function ');
  C[name] = new Function('Component', 'return ' + body)(C);
}
const sq = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const shape = (id, kind, x0, y0, x1, y1, more) => ({id, kind, area:(x1 - x0) * (y1 - y0), box:[x0, y0, x1 - x0, y1 - y0], outline:[sq(x0, y0, x1, y1)].concat(more || [])});

test('what touches the pick and is a thing of its own stays in front', () => {
  const person = shape('layer-1', 'person', 0.30, 0.20, 0.45, 0.90);
  const plant = shape('layer-2', 'object', 0.42, 0.50, 0.60, 0.95);      // overlaps the person's right side
  const bag = shape('layer-3', 'object', 0.33, 0.55, 0.40, 0.70);        // inside the person: goes with them
  const far = shape('layer-4', 'object', 0.80, 0.10, 0.90, 0.20);
  const wall = shape('layer-5', 'object', 0.00, 0.00, 1.00, 0.80);       // most of the frame: the scene, not a thing in front
  const room = shape('layer-6', 'object', 0.20, 0.10, 0.70, 0.95);       // holds the person: not in front of them
  const beside = shape('layer-7', 'person', 0.45, 0.20, 0.55, 0.45);     // someone who touches them
  const same = {...person, id:'pick'};                                    // the pick is that layer's own outline
  const front = C.lyFront(same, [person, plant, bag, far, wall, room, beside]).map(s => s.id);
  assert.deepEqual(front, ['layer-2', 'layer-7']);
  assert.deepEqual(C.lyFront(null, [plant]), []);
  assert.deepEqual(C.lyFront({...person, outline:[]}, [plant]), [], 'a pick with no outline has nothing in front');
});

test('things start kept, people start not, a click switches either', () => {
  const e = {flip:{}};
  assert.equal(C.frKept(e, {id:'layer-2', kind:'object'}), true);
  assert.equal(C.frKept(e, {id:'layer-7', kind:'person'}), false);
  e.flip = {'layer-2':true, 'layer-7':true};
  assert.equal(C.frKept(e, {id:'layer-2', kind:'object'}), false);
  assert.equal(C.frKept(e, {id:'layer-7', kind:'person'}), true);
});

test('a click on a layer\'s picture lands inside the layer', () => {
  const block = shape('layer-1', 'object', 0.2, 0.2, 0.4, 0.6);
  assert.deepEqual(C.lyPoint(block), {x:0.30000000000000004, y:0.4});
  // a ring: the middle of its box is in the hole, so the point is found beside it
  const ring = shape('layer-2', 'object', 0.2, 0.2, 0.8, 0.8, [sq(0.3, 0.3, 0.7, 0.7).reverse()]);
  const p = C.lyPoint(ring);
  assert.equal(C.olInside(ring.outline, p.x, p.y), true, JSON.stringify(p));
  assert.equal(C.olInside(ring.outline, 0.5, 0.5), false);
});

test('the page asks for the layers with the frame and sends what stays in front with a removal', () => {
  assert.match(src, /this\.lyRead\(k, b64\);/, 'the frame\'s layers are asked for when it is read');
  assert.match(src, /api\.remove\(\{[^}]*keep:this\.keepShapes\(c\)\}\)/, 'Remove sends the kept shapes');
  assert.match(src, /data-lumina="viewer-need" role="dialog"/, 'the card that says what an action needs');
  const host = fs.readFileSync(new URL('../../Lumina/Sets/Core/SetsSchemeHandler.swift', import.meta.url), 'utf8');
  assert.match(host, /layers: \(key, frame, from, at\) => post\('skimLayers', \{ key: String\(key\), frame: [^}]*from: Number\(from\) \|\| 0, \.\.\.\(at && isFinite\(at\.x\) && isFinite\(at\.y\) \? \{ at: \[Number\(at\.x\), Number\(at\.y\)\] \} : \{\}\) \}\)/, 'the app\'s lumina.video.layers, the pointer with it');
  // latency: the poll is a tenth of a second, the pointer goes with it (what is under it is asked about first), and the
  // Viewer opening asks whether the Mac outlines, which loads the model before the first pointing
  assert.match(src, /static lyPollMs = 100;/); assert.match(src, /api\.layers\(Component\.prKey\(k\), frame, e\.list\.length, this\.olKey\(\) === k \? this\.hvPt : null\)/);
  assert.match(src, /const was = this\.lvWas; this\.lvWas = this\.state\.lv; if \(this\.state\.lv >= 2 && !\(was >= 2\) && this\.prState === undefined && this\.prApi\(\)\) this\.prCheck\(\);/);
  // motion, only where motion is wanted: the card rises in, a layer's button pops in, the "finding" line breathes
  const motion = src.slice(src.indexOf('@media (prefers-reduced-motion:no-preference){\n  [data-lumina=ws-options]'));
  for (const rule of ['[data-lumina=viewer-need]{transform-origin:bottom center;animation:lmNeed var(--t3)', '[data-ly],[data-keep]{animation:lmPop var(--t2) var(--ease) backwards}', '[data-lumina=layers-say]{animation:breathe 1.6s ease-in-out infinite}'])
    assert.ok(motion.slice(0, motion.indexOf('\n}')).includes(rule), rule);
  assert.match(src, /@keyframes lmNeed\{from\{opacity:0;transform:translateX\(-50%\) translateY\(10px\) scale\(0\.97\)\}to\{opacity:1;transform:translateX\(-50%\)\}\}/, 'the card keeps its own centring while it rises');
  assert.match(host, /remove: \(m\) => post\('skimRemove',[^\n]*keep: Array\.isArray\(m\.keep\) \? m\.keep : \[\]/, 'the app passes them on');
  const trust = fs.readFileSync(new URL('../../docs/release/TRUST.md', import.meta.url), 'utf8');
  assert.match(trust, /\| `skimLayers` \|[^\n]*nothing is written/, 'the TRUST row');
});
