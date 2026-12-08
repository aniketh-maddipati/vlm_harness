// The Viewer's layer ops (outline, follow, erase, front, matte): the schema, the validator, canon and the rules path.
// No eval data is read here (the phrases are this file's own), so it runs anywhere.
//   node --test Tools/videoeval/ask/layer.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC, validate, canon, same, intent } from './vlang.mjs';
import { plan } from './rules.mjs';

const P = (...s) => ({ v: 1, do: s });
const ok = p => { const v = validate(p); assert.ok(v.ok, v.errs.join('; ')); };
const bad = (p, re) => { const v = validate(p); assert.ok(!v.ok, 'should not validate: ' + JSON.stringify(p)); if (re) assert.match(v.errs.join('; '), re); };

test('ops.json holds the five layer ops as the page names them', () => {
  for (const [op, change] of [['outline', false], ['follow', false], ['erase', true], ['front', false], ['matte', true]]) {
    const o = SPEC.ops[op];
    assert.ok(o, op);
    assert.deepEqual({ cat: o.cat, from: o.from, target: o.target, change: o.change }, { cat: 'layer', from: 'video', target: null, change });
  }
  assert.deepEqual(Object.keys(SPEC.ops.outline.args), ['what', 'n', 'where', 'match']);
  assert.deepEqual(Object.keys(SPEC.ops.front.args), ['what', 'n', 'where', 'match', 'v']);
  assert.deepEqual(SPEC.ops.follow.defaults, { v: true });
  assert.deepEqual(SPEC.ops.front.defaults, { v: true });
  assert.deepEqual(SPEC.ops.erase.args, {});
  assert.deepEqual(SPEC.ops.matte.args, {});
  assert.equal(SPEC.ops.mask.args.follow, 'str!', 'mask is as it was');
});

test('validate: every what, n, where and match; the compounds', () => {
  for (const what of ['person', 'thing', 'subject', 'sky', 'background', 'people', 'none']) ok(P({ op: 'outline', what }));
  for (const where of ['left', 'right', 'middle', 'top', 'bottom', 'biggest', 'smallest']) ok(P({ op: 'outline', what: 'person', where }));
  ok(P({ op: 'outline', what: 'person', n: 1 })); ok(P({ op: 'outline', what: 'person', n: 40 }));
  ok(P({ op: 'outline', what: 'thing', match: 'lamp', where: 'left', n: 2 }));
  ok(P({ op: 'follow' })); ok(P({ op: 'follow', v: false }));
  ok(P({ op: 'erase' })); ok(P({ op: 'matte' }));
  ok(P({ op: 'front', what: 'thing', match: 'lamp' })); ok(P({ op: 'front', what: 'person', where: 'right', v: false }));
  ok(P({ op: 'outline', what: 'person', where: 'left' }, { op: 'erase' }, { op: 'front', what: 'thing', match: 'lamp' }));
  ok(P({ op: 'outline', what: 'subject' }, { op: 'follow' }, { op: 'matte' }));
});

test('validate: what is refused', () => {
  bad(P({ op: 'outline' }), /what: required/);
  bad(P({ op: 'front', match: 'lamp' }), /what: required/);
  bad(P({ op: 'outline', what: 'dog' }), /one of/);
  bad(P({ op: 'outline', what: 'person', n: 0 })); bad(P({ op: 'outline', what: 'person', n: 41 })); bad(P({ op: 'outline', what: 'person', n: 1.5 }));
  bad(P({ op: 'outline', what: 'person', where: 'center' }), /one of/);
  bad(P({ op: 'outline', what: 'thing', match: '' }));
  bad(P({ op: 'outline', what: 'person', on: '@this' }), /takes no on/);
  bad(P({ op: 'erase', on: '@this' }), /takes no on/);
  bad(P({ op: 'erase', what: 'person' }), /unknown key/);
  bad(P({ op: 'matte', name: 'x' }), /unknown key/);
  bad(P({ op: 'follow', v: 'yes' }), /true\|false/);
  bad(P({ op: 'follow', what: 'person' }), /unknown key/);
  bad(P({ op: 'outline', what: 'none', n: 2 }), /none takes no/);
  bad(P({ op: 'front', what: 'none', match: 'lamp' }), /none takes no/);
  bad(P({ op: 'outline', what: 'person', v: true }), /unknown key/);
});

test('canon: defaults filled, match reduced as a followed shape is, nothing of the match expression added', () => {
  assert.deepEqual(canon(P({ op: 'follow' })).do, [{ op: 'follow', v: true }]);
  assert.deepEqual(canon(P({ op: 'front', what: 'thing', match: 'The Lamps' })).do, [{ match: 'lamp', op: 'front', v: true, what: 'thing' }]);
  assert.deepEqual(canon(P({ op: 'outline', what: 'thing', match: 'the street lamps' })).do, [{ match: 'lamp street', op: 'outline', what: 'thing' }]);
  assert.deepEqual(canon(P({ op: 'outline', what: 'person', where: 'left' })).do, [{ op: 'outline', what: 'person', where: 'left' }]);
  assert.deepEqual(canon(P({ op: 'erase' })).do, [{ op: 'erase' }]);
  assert.ok(same(P({ op: 'outline', what: 'thing', match: 'street lamp' }), P({ match: 'the lamps on the street', what: 'thing', op: 'outline' })));
  assert.ok(!same(P({ op: 'follow' }), P({ op: 'follow', v: false })));
  assert.ok(same(P({ op: 'follow' }), P({ op: 'follow', v: true })));
  assert.ok(!same(P({ op: 'outline', what: 'person' }), P({ op: 'outline', what: 'person', n: 1 })), 'n is not a default');
  // the match expression keeps its own defaults, and mask its form
  assert.deepEqual(canon(P({ op: 'view', on: { match: 'the lamps' } })).do, [{ on: { aspect: 'frame', band: 'found', match: 'lamp' }, op: 'view' }]);
  assert.deepEqual(canon(P({ op: 'mask', on: '@this', follow: 'the lamp', toward: 'warm' })).do, [{ follow: 'lamp', n: 1, on: '@this', op: 'mask', toward: 'warm' }]);
  assert.deepEqual(intent(P({ op: 'outline', what: 'person' }, { op: 'erase' })), ['outline', 'erase']);
});

const L = (what, x = {}) => ({ op: 'outline', what, ...x }), E = { op: 'erase' }, F = { op: 'follow' };
const reads = (ask, ...steps) => { const p = plan(ask); assert.ok(p, ask + ': no program'); ok(p); assert.ok(same(p, P(...steps)), ask + ' → ' + JSON.stringify(p.do)); };

test('rules: a thing in the frame is a layer (L1, L3, L6)', () => {
  reads('outline the lamp', L('thing', { match: 'lamp' }));
  reads('select the man on the right', L('person', { where: 'right' }));
  reads('pick the third person', L('person', { n: 3 }));
  reads('grab person 4', L('person', { n: 4 }));
  reads('select everybody', L('people'));
  reads('grab the main subject', L('subject'));
  reads('pick the sky', L('sky'));
  reads('choose the backdrop', L('background'));
  reads('grab the largest one', L('thing', { where: 'biggest' }));
  reads('select the little one', L('thing', { where: 'smallest' }));
  reads('pick the lamp in the middle', L('thing', { match: 'lamp', where: 'middle' }));
  reads('select the kite near the top', L('thing', { match: 'kite', where: 'top' }));
  reads('outline the boy at the bottom', L('person', { where: 'bottom' }));
  reads('unselect', L('none'));
  reads('remove the lamp on the right', L('thing', { match: 'lamp', where: 'right' }), E);
  reads('erase the boy', L('person'), E);
  reads('get rid of everybody', L('people'), E);
  reads('paint out the kite', L('thing', { match: 'kite' }), E);
  reads('take the lamp out', L('thing', { match: 'lamp' }), E);
  reads('take that out', E);
  reads('get rid of it', E);
});

test('rules: front, follow and the matte (L2, L4, L7)', () => {
  reads('erase the boy but keep the lamp', L('person'), E, { op: 'front', what: 'thing', match: 'lamp' });
  reads('remove the man on the right, keep the kite', L('person', { where: 'right' }), E, { op: 'front', what: 'thing', match: 'kite' });
  reads('leave the lamp in front', { op: 'front', what: 'thing', match: 'lamp' });
  reads('not the kite', { op: 'front', what: 'thing', match: 'kite' });
  reads('take the lamp too', { op: 'front', what: 'thing', match: 'lamp', v: false });
  reads('erase the boy and the kite too', L('person'), E, { op: 'front', what: 'thing', match: 'kite', v: false });
  reads('track them', F);
  reads('follow the kite', L('thing', { match: 'kite' }), F);
  reads('track her', L('person'), F);
  reads('pick the boy and track him', L('person'), F);
  reads('select the kite through the clip', L('thing', { match: 'kite' }), F);
  reads('do not follow it', { op: 'follow', v: false });
  reads('export the matte', { op: 'matte' });
  reads('follow the kite then save the matte', L('thing', { match: 'kite' }), F, { op: 'matte' });
});

test('rules: shots, clips and looks are not layers (L1, L5)', () => {
  reads('remove the kite shots from the timeline', { op: 'drop', on: { match: 'kite', in: '@timeline' } });
  reads('erase the kite clips from the edit', { op: 'drop', on: { match: 'kite', in: '@timeline' } });
  reads('delete this shot', { op: 'drop', on: '@this' });
  reads('take this one out', { op: 'drop', on: '@this' });
  reads('keep the kite clips', { op: 'keep', on: { match: 'kite' } });
  reads('cut the kite shots', { op: 'mark', word: 'cut', on: { match: 'kite' } });
  reads('show me the kite', { op: 'view', on: { match: 'kite' } });
  reads('cooler on the subject', { op: 'mask', on: '@this', follow: 'subject', toward: 'cool' });
  reads('brighten the background', { op: 'mask', on: '@this', follow: 'background', toward: 'bright' });
  reads('mask the kite and cool it down', { op: 'mask', on: '@this', follow: 'kite', toward: 'cool' });
  reads('darken the sky in the canyon clips', { op: 'mask', on: { match: 'canyon' }, follow: 'sky', toward: 'dark' });
});

test('rules: the Reel reads none of it (surface timeline plans as before)', () => {
  const reel = { songs: [], branches: ['main'], people: [], places: [], surface: 'timeline' };
  const ops = q => (plan(q, { ...reel }) || { do: [] }).do.map(s => s.op);
  for (const q of ['erase the boy', 'select the kite', 'follow the kite', 'export the matte', 'not the kite', 'take the lamp too', 'unselect', 'brighten the background'])
    assert.ok(!ops(q).some(o => ['outline', 'follow', 'erase', 'front', 'matte'].includes(o)), q + ' → ' + ops(q));
  assert.deepEqual(plan('remove that', { ...reel }).do, [{ op: 'drop', on: '@this' }]);
  assert.deepEqual(plan('remove that', { songs: ['holocene', 'river', 'lofi'], branches: ['main', 'short'], people: ['priya', 'arjun'], places: ['big bend', 'terlingua'] }).do, [{ op: 'erase' }]);
});

test('a model\'s near-miss word is read as the enum\'s own (canon.alias): center is middle', async () => {
  const { extract, alias } = await import('./vlang.mjs');
  const p = extract('{"v":1,"do":[{"op":"outline","what":"person","where":"center"}]}');
  assert.equal(p.do[0].where, 'middle'); assert.ok(validate(p).ok);
  assert.ok(same(P({ op: 'front', what: 'thing', where: 'largest' }), P({ op: 'front', what: 'thing', where: 'biggest' })));
  assert.deepEqual(alias({ where: { dur: 'short' } }), { where: { dur: 'short' } });   // an expression's where is a Pred, left alone
});

test('the state card says where the line was typed: a layer ask and a mask in Edit, others in either', async () => {
  const { user, surface, VIEW } = await import('./prepare.mjs');
  assert.equal(surface({ id: 'a#0', cat: 'layer', program: P({ op: 'erase' }) }), 'edit');
  assert.equal(surface({ id: 'b#0', cat: 'layer-not', program: { v: 1, do: [{ op: 'mask', on: '@this', follow: 'sky', toward: 'warm' }] } }), 'edit');
  const S = Array.from({ length: 200 }, (_, i) => surface({ id: 'f-' + i + '#0', cat: 'find', program: { v: 1, do: [{ op: 'view', on: '@all' }] } }));
  const e = S.filter(x => x === 'edit').length; assert.ok(e > 25 && e < 80, 'about one in four in Edit: ' + e);
  assert.match(user('erase it', 'edit'), /\nVIEW\nEdit · .*\n\nASK: erase it$/); assert.match(user('cut short'), new RegExp('\nVIEW\n' + VIEW.reel.slice(0, 4)));
});
