// 13 · Flow Lab's stir (docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, "Stage 7, with controls stage 4: stir"; #526):
// experiments/13-flow-lab-stir.mjs as plain numbers. The scene on the host with the stroke: flowlab13.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStir, demoPoint, DEMO } from '../../../experiments/13-flow-lab-stir.mjs';
import { GESTURES } from '../../../experiments/13-flow-lab.mjs';
import { gesturesOf } from '../../../experiments/host/gestures.js';

test('stir: Flow Lab declares the one gesture as data', () => {
  assert.deepEqual(gesturesOf({ GESTURES }), [{ name: 'stir', label: 'stir' }]);
});

test('stir: start is a drop, moves are one push a frame to the latest point, end pushes the last bit and stops', () => {
  const s = createStir();
  assert.equal(s.event({ phase: 'start', x: 0.2, y: 0.3 }), true);
  assert.deepEqual(s.take(), [{ kind: 'drop', x: 0.2, y: 0.3 }]);
  assert.deepEqual(s.take(), [], 'a held stroke with no move owes nothing');
  for (const x of [0.25, 0.3, 0.4]) s.event({ phase: 'move', x, y: 0.3 });
  const [p] = s.take();
  assert.equal(p.kind, 'push'); assert.equal(p.x, 0.4); assert.ok(Math.abs(p.dx - 0.2) < 1e-12 && p.dy === 0, JSON.stringify(p));
  s.event({ phase: 'move', x: 0.4, y: 0.3 }); assert.deepEqual(s.take(), [], 'a move to where it was is no push');
  s.event({ phase: 'end', x: 0.4, y: 0.5 });
  const [e] = s.take(); assert.ok(e.kind === 'push' && Math.abs(e.dy - 0.2) < 1e-12 && e.dx === 0, JSON.stringify(e));
  assert.deepEqual({ ...s.view }, { active: 0, drops: 1, pushes: 2, ended: 1, dropped: 0 });
  assert.equal(s.event({ phase: 'move', x: 0.5, y: 0.5 }), false, 'a move after the end is dropped');
  assert.deepEqual(s.take(), []);
  // a start, moves and the end all in one frame: the drop, one push, ended
  s.event({ phase: 'start', id: 'a', x: 0, y: 0 }); s.event({ phase: 'move', id: 'a', x: 0.1, y: 0 }); s.event({ phase: 'end', id: 'a', x: 0.2, y: 0 });
  const ops = s.take(); assert.deepEqual(ops.map(o => o.kind), ['drop', 'push']); assert.ok(Math.abs(ops[1].dx - 0.2) < 1e-12);
  assert.equal(s.view.active, 0);
});

test('stir: every start gets its end; points clipped; junk dropped; clear() forgets what is held', () => {
  const s = createStir();
  assert.equal(s.event({ phase: 'end', x: 0.5, y: 0.5 }), false);
  assert.equal(s.event({ phase: 'start', x: NaN, y: 0.5 }), false);
  assert.equal(s.event(null), false); assert.equal(s.event({ phase: 'poke', x: 0, y: 0 }), false);
  assert.equal(s.view.dropped, 4);
  s.event({ phase: 'start', id: 1, x: -1, y: 2 }); assert.deepEqual(s.take(), [{ kind: 'drop', x: 0, y: 1 }], 'clipped to the picture');
  // a second start on a held id ends the first where it was, and starts anew
  s.event({ phase: 'start', id: 1, x: 0.5, y: 0.5 });
  assert.deepEqual(s.take(), [{ kind: 'drop', x: 0.5, y: 0.5 }]); assert.equal(s.view.ended, 1); assert.equal(s.view.active, 1);
  // two strokes at once, each its own push
  s.event({ phase: 'start', id: 2, x: 0.1, y: 0.1 }); s.take();
  s.event({ phase: 'move', id: 1, x: 0.6, y: 0.5 }); s.event({ phase: 'move', id: 2, x: 0.1, y: 0.2 });
  assert.equal(s.take().length, 2); assert.equal(s.view.active, 2);
  s.clear(); assert.equal(s.view.active, 0); assert.deepEqual(s.take(), []);
  assert.equal(s.event({ phase: 'move', id: 1, x: 0.7, y: 0.5 }), false, 'nothing held after clear()');
});

test('stir: ?stirDemo=1\'s stroke is one bar every DEMO.EVERY bars from DEMO.FROM, round the middle, the same each run', () => {
  assert.equal(demoPoint(0), null); assert.equal(demoPoint(DEMO.FROM - 0.01), null); assert.equal(demoPoint(NaN), null);
  const a = demoPoint(DEMO.FROM), b = demoPoint(DEMO.FROM + 0.5), c = demoPoint(DEMO.FROM + DEMO.EVERY + 0.25);
  assert.equal(a.id, 'demo0'); assert.equal(b.id, 'demo0'); assert.equal(c.id, 'demo1');
  assert.equal(demoPoint(DEMO.FROM + 1), null, 'off after one bar'); assert.equal(demoPoint(DEMO.FROM + DEMO.EVERY - 0.01), null);
  for (let u = 0; u < 1; u += 0.05) {
    const p = demoPoint(DEMO.FROM + u);
    assert.ok(p.x > 0.05 && p.x < 0.95 && p.y > 0.05 && p.y < 0.95, JSON.stringify(p));
    assert.ok(Math.abs(Math.hypot((p.x - 0.5) * DEMO.ASPECT, p.y - 0.5) - DEMO.R) < 1e-9, 'a circle on a 16:9 picture');
  }
  assert.deepEqual(demoPoint(DEMO.FROM + 0.3), demoPoint(DEMO.FROM + 0.3));
});

test('stir (review 1): an end followed by clear() or settle() counts as ended; settle() keeps a held stroke for its end', () => {
  const s = createStir();
  s.event({ phase: 'start', id: 1, x: 0.1, y: 0.1 }); s.take();
  s.event({ phase: 'end', id: 1, x: 0.2, y: 0.1 }); s.clear();
  assert.equal(s.view.ended, 1); assert.equal(s.view.active, 0);
  // settle (dispose): what is owed goes, a held stroke stays, and its later end is counted at the next settle
  s.event({ phase: 'start', id: 2, x: 0.5, y: 0.5 }); s.event({ phase: 'move', id: 2, x: 0.6, y: 0.5 });
  const drops = s.view.drops, pushes = s.view.pushes;
  s.settle(); assert.equal(s.view.active, 1); assert.deepEqual(s.take(), [], 'the drop and push owed were dropped');
  assert.equal(s.view.drops, drops); assert.equal(s.view.pushes, pushes);
  assert.equal(s.event({ phase: 'end', id: 2, x: 0.7, y: 0.5 }), true); s.settle();
  assert.equal(s.view.ended, 2); assert.equal(s.view.active, 0); assert.deepEqual(s.take(), [], 'nothing owed after settle');
});
