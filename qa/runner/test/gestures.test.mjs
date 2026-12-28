// Gestures, the controls brief's stage 4 (#514): host/gestures.js, the inbox between a source (the monitor's mouse) and
// a scene's gesture(name, ev). The brief's rules: a click is a start and an end; at most one move per frame and
// stroke, the latest; every start gets its end; x, y 0..1, clipped. The host's wiring is in scene-host.test.mjs, the
// monitor's in stage-monitor.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGestures, gesturesOf } from '../../../experiments/host/gestures.js';

const scene = () => { const got = []; return { got, gesture: (name, ev) => { got.push({ name, ...ev }); return true; } }; };
const brief = got => got.map(e => `${e.phase}:${e.id}:${e.x},${e.y}@${e.t}`);

test('gesturesOf: the scene\'s declared gestures (data), none for junk; no inbox without GESTURES or gesture()', () => {
  assert.deepEqual(gesturesOf({ GESTURES: [{ name: 'wind', label: 'wind' }, { name: '' }, null, { name: 'poke' }] }), [{ name: 'wind', label: 'wind' }, { name: 'poke', label: 'poke' }]);
  assert.deepEqual(gesturesOf({}), []); assert.deepEqual(gesturesOf({ GESTURES: 'wind' }), []);
  assert.equal(createGestures({ mod: {}, scene: scene() }), null);
  assert.equal(createGestures({ mod: { GESTURES: [{ name: 'wind' }] }, scene: {} }), null, 'no gesture() on the scene');
});

test('a click (start and end in one frame) reaches the scene as both, in order; ten moves in a frame give one, the last; the first declared gesture', () => {
  const s = scene(), g = createGestures({ mod: { GESTURES: [{ name: 'wind' }, { name: 'other' }] }, scene: s });
  g.event({ phase: 'start', id: 'm', x: .3, y: .4 }); g.event({ phase: 'end', id: 'm', x: .3, y: .4 });
  g.flush(1.5);
  assert.deepEqual(brief(s.got), ['start:m:0.3,0.4@1.5', 'end:m:0.3,0.4@1.5']); assert.ok(s.got.every(e => e.name === 'wind'));
  s.got.length = 0;
  g.event({ phase: 'start', id: 'm', x: .1, y: .1 }); g.flush(2);
  for (let i = 1; i <= 10; i++) g.event({ phase: 'move', id: 'm', x: i / 20, y: .5 });
  g.flush(2.1); g.flush(2.2);
  assert.deepEqual(brief(s.got), ['start:m:0.1,0.1@2', 'move:m:0.5,0.5@2.1'], 'one move, the latest; an empty frame gives nothing');
  // a move and the end in one frame: the end carries the latest point, no extra move
  g.event({ phase: 'move', id: 'm', x: .6, y: .5 }); g.event({ phase: 'end', id: 'm', x: .7, y: .5 }); g.flush(2.3);
  assert.deepEqual(brief(s.got).slice(2), ['end:m:0.7,0.5@2.3']);
  assert.deepEqual(g.view, { active: 0, started: 2, moves: 1, ended: 2, dropped: 0 });
});

test('every start gets its end: a move or end with no start is dropped; a second start ends the first; releaseAll ends what the scene saw start', () => {
  const s = scene(), g = createGestures({ mod: { GESTURES: [{ name: 'wind' }] }, scene: s });
  assert.equal(g.event({ phase: 'move', id: 1, x: .5, y: .5 }), false); assert.equal(g.event({ phase: 'end', id: 1, x: .5, y: .5 }), false);
  g.event({ phase: 'start', id: 1, x: .2, y: .2 }); g.flush(1); g.event({ phase: 'move', id: 1, x: .3, y: .2 });
  g.event({ phase: 'start', id: 1, x: .8, y: .8 }); g.flush(2);
  assert.deepEqual(brief(s.got), ['start:1:0.2,0.2@1', 'end:1:0.3,0.2@2', 'start:1:0.8,0.8@2'], 'the old stroke ends where it last was, then the new one starts');
  assert.equal(g.event({ phase: 'end', id: 1, x: .9, y: .9 }), true); assert.equal(g.event({ phase: 'move', id: 1, x: .9, y: .9 }), false, 'after its end, nothing');
  g.flush(3); s.got.length = 0;
  // releaseAll: held strokes end at once (no frame needed), a stroke the scene never saw start is forgotten
  g.event({ phase: 'start', id: 'a', x: .1, y: .1 }); g.flush(4); g.event({ phase: 'move', id: 'a', x: .4, y: .1 });
  g.event({ phase: 'start', id: 'b', x: .5, y: .5 });
  g.releaseAll(4.5);
  assert.deepEqual(brief(s.got), ['start:a:0.1,0.1@4', 'end:a:0.4,0.1@4.5']); assert.equal(g.view.active, 0);
  g.flush(5); assert.equal(s.got.length, 2, 'nothing after');
  g.releaseAll(6); assert.equal(s.got.length, 2, 'twice is once');
});

test('x and y are clipped to the picture; junk is dropped and counted; a scene that throws still has its stroke ended; the size r passes', () => {
  const s = scene(), g = createGestures({ mod: { GESTURES: [{ name: 'wind' }] }, scene: s });
  g.event({ phase: 'start', x: -0.5, y: 1.7, r: 2 }); g.flush(1);
  assert.deepEqual([s.got[0].id, s.got[0].x, s.got[0].y, s.got[0].r], [0, 0, 1, 2], 'id 0 by default');
  for (const bad of [null, {}, { phase: 'wave', x: .5, y: .5 }, { phase: 'move', x: NaN, y: .5 }, { phase: 'start', x: .5 }]) assert.equal(g.event(bad), false);
  assert.equal(g.view.dropped, 5);
  let n = 0; const boom = createGestures({ mod: { GESTURES: [{ name: 'wind' }] }, scene: { gesture() { n++; throw new Error('scene fault'); } } });
  boom.event({ phase: 'start', x: .5, y: .5 }); boom.flush(1); boom.event({ phase: 'end', x: .5, y: .5 }); boom.flush(2);
  assert.equal(n, 2); assert.equal(boom.view.active, 0); assert.equal(boom.view.ended, 1);
  // review 1: the fault is reported (the host puts it in __qa.errors and the console), once per throw
  const seen = [], rep = createGestures({ mod: { GESTURES: [{ name: 'wind' }] }, scene: { gesture() { throw new Error('scene fault'); } }, onError: e => seen.push(e.message) });
  rep.event({ phase: 'start', x: .5, y: .5 }); rep.event({ phase: 'end', x: .5, y: .5 }); rep.flush(1);
  assert.deepEqual(seen, ['scene fault', 'scene fault']); assert.equal(rep.view.active, 0);
  const bad = createGestures({ mod: { GESTURES: [{ name: 'wind' }] }, scene: { gesture() { throw new Error('x'); } }, onError: () => { throw new Error('reporter'); } });
  bad.event({ phase: 'start', x: .5, y: .5 }); assert.doesNotThrow(() => bad.flush(1), 'a reporter that throws changes nothing');
});
