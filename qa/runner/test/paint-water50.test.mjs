// 50 Paint Water: the maths (experiments/50-paint-water-math.mjs) and the module's shape for the scene host
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../../experiments/50-paint-water-math.mjs';
import * as mod from '../../../experiments/50-paint-water.mjs';
import { checkAdapter } from '../../../experiments/host/adapters.js';
import { checkControls } from '../../../experiments/host/map.js';

test('the host takes its adapter and its controls', () => { assert.equal(checkAdapter(mod.HOST), null); assert.equal(checkControls(mod.CONTROLS), null); assert.equal(mod.intensityOf(0.5), 1); });
test('a source keeps area: a ring of paint keeps its area when more is laid inside it', () => {
  const A = 0.3, s = [0.2, -0.1];
  for (const R of [0.5, 1, 2]) { const b = M.sourceInverse([s[0] + R, s[1]], s, A); assert.ok(Math.abs(Math.PI * R * R - A - Math.PI * (b[0] - s[0]) ** 2) < 1e-9); }
  assert.equal(M.sourceInverse([0.21, -0.1], s, A), null);
});
test('the pour: lands on the phrase downbeat, stops before the next, stays in the pool, never jumps while it is in the air', () => {
  for (const bpm of [60, 120, 180]) for (let i = 0, prev = null; i < 64 * 30; i++) {
    const p = M.pourAt(i / 30, 3, { bpm });
    assert.ok(Math.abs(p.x) < 1.4 && p.z > -0.7 && p.z < 1);
    if (i % 480 === 0) assert.ok(p.on && p.lo === 0 && p.visible);
    if (prev && prev.visible && p.visible && prev.n !== p.n) assert.fail(`the stream jumped at beat ${i / 30}, ${bpm} bpm`);
    prev = p;
  }
});
test('drops fall on beats 2 and 4 only, the same for the same seed', () => { for (let k = 0; k < 64; k++) { assert.equal(M.dropAt(k, 7) !== null, k % 2 === 1); assert.deepEqual(M.dropAt(k, 7), M.dropAt(k, 7)); } });
test('mixing is pigment: yellow and cyan make green', () => {
  const D = M.DENSITIES[0], m = D[1].map((d, i) => Math.exp(-(d + D[2][i]) / 2)); assert.ok(m[1] > m[0] && m[1] > m[2]);
});
test('every range is finite, and its middle is the default', () => {
  for (const f of [M.pourRate, M.fadeTau, M.stirSpeed, M.lightOf, M.cameraPitch]) { for (const v of [0, 0.5, 1]) assert.ok(Number.isFinite(f(v))); assert.equal(f(undefined), f(0.5)); }
  const c = M.cameraAt(0.5), p = M.toPool(c, 0.5, 0.5, 16 / 9); assert.ok(Math.hypot(p[0], p[1] - 0.12) < 1e-6);
});
