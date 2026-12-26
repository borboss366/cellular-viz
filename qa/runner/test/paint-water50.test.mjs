// 50 Paint Water: the maths (experiments/50-paint-water-math.mjs) and the module's shape for the scene host
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../../experiments/50-paint-water-math.mjs';
import * as mod from '../../../experiments/50-paint-water.mjs';
import { checkAdapter } from '../../../experiments/host/adapters.js';
import { checkControls } from '../../../experiments/host/map.js';

test('the host takes its adapter and its controls', () => { assert.equal(checkAdapter(mod.HOST), null); assert.equal(checkControls(mod.CONTROLS), null); assert.equal(mod.intensityOf(0.5), 1); });
test('a source keeps area: a ring of paint keeps its area when more is laid inside it, in every direction', () => {
  const A = 0.3, s = [0.2, -0.1];
  for (let k = 0; k < 8; k++) for (const R of [0.5, 1, 2]) {
    const an = k * Math.PI / 4, b = M.sourceInverse([s[0] + R * Math.cos(an), s[1] + R * Math.sin(an)], s, A), r = Math.hypot(b[0] - s[0], b[1] - s[1]);
    assert.ok(Math.abs(Math.PI * R * R - A - Math.PI * r * r) < 1e-9);
    assert.ok(Math.abs(Math.atan2(b[1] - s[1], b[0] - s[0]) - Math.atan2(Math.sin(an), Math.cos(an))) < 1e-9, 'it moves paint straight out from the source');
  }
  assert.equal(M.sourceInverse([0.21, -0.1], s, A), null);
});
test('the pour: lands on the phrase downbeat, stops before the next, stays in the pool, never jumps while it is in the air', () => {
  const len = M.PHRASE_BARS * 4;
  for (const bpm of [60, 120, 180]) for (let i = 0, prev = null; i < 64 * 30; i++) {
    const b = i / 30, p = M.pourAt(b, 3, { bpm });
    assert.ok(Math.abs(p.x) < 1.4 && p.z > -0.7 && p.z < 1);
    if (i % 480 === 0) assert.ok(p.on && p.lo === 0 && p.visible && p.n === i / 480, `the phrase ${i / 480} pours from its downbeat`);
    const inP = b % len;
    if (inP < len - M.GAP_BEATS) assert.ok(p.on && p.n === Math.floor(b / len), `it pours through its phrase (beat ${b}, ${bpm} bpm)`);
    else assert.ok(!p.on && p.n === Math.floor(b / len) + 1, `it has stopped ${M.GAP_BEATS} beats before the next phrase (beat ${b}, ${bpm} bpm)`);
    if (Math.abs(inP - (len - M.GAP_BEATS + 0.1)) < 1e-9) assert.ok(!p.visible, `no paint in the air just after it stops (beat ${b}, ${bpm} bpm)`);
    if (prev && prev.visible && p.visible && prev.n !== p.n) assert.fail(`the stream jumped at beat ${b}, ${bpm} bpm`);
    prev = p;
  }
});
test('drops fall on beats 2 and 4 only, the same for the same seed', () => { for (let k = 0; k < 64; k++) { assert.equal(M.dropAt(k, 7) !== null, k % 2 === 1); assert.deepEqual(M.dropAt(k, 7), M.dropAt(k, 7)); } });
test('mixing is pigment: yellow and cyan make green', () => {
  const D = M.DENSITIES[0], m = D[1].map((d, i) => Math.exp(-(d + D[2][i]) / 2)); assert.ok(m[1] > m[0] && m[1] > m[2]);
});
test('every range is finite, and its middle is the default', () => {
  for (const f of [M.pourRate, M.fadeTau, M.stirSpeed, M.lightOf, M.cameraPitch, mod.intensityOf]) { for (const v of [0, 0.5, 1]) assert.ok(Number.isFinite(f(v))); assert.equal(f(undefined), f(0.5)); assert.equal(f(NaN), f(0.5)); }
  assert.equal(mod.intensityOf(0), 0.6); assert.equal(mod.intensityOf(0.5), 1); assert.ok(Math.abs(mod.intensityOf(1) - 1.4) < 1e-12);
  const c = M.cameraAt(0.5), at = c.eye.map((e, i) => e + c.fwd[i] * c.dist); assert.ok(Math.hypot(at[0], at[1], at[2] - 0.12) < 1e-6, 'the camera looks at the middle of the pool');
});
// a WebGL2 stand-in that counts what is alive and fails a framebuffer on demand (review 1 of #634: resize on an error)
function fakeGL() {
  const C = { FRAMEBUFFER_COMPLETE: 36053, ACTIVE_UNIFORMS: 35718 }, dead = new Set(), live = new Set(), buf = { w: 160, h: 90 }; let fail = 0, n = 0;
  const made = () => { const o = { id: ++n }; live.add(o); return o; };
  const kill = o => { if (o) { live.delete(o); dead.add(o); } };
  const use = o => { if (o && dead.has(o)) throw new Error('a freed object was bound'); };
  const fns = {
    createTexture: made, createFramebuffer: made, createProgram: made, createShader: made, deleteTexture: kill, deleteFramebuffer: kill, deleteProgram: kill, deleteShader: kill,
    bindTexture: (_, o) => use(o), bindFramebuffer: (_, o) => use(o), getExtension: () => ({}), getShaderParameter: () => true,
    getProgramParameter: (_, k) => (k === C.ACTIVE_UNIFORMS ? 0 : true), checkFramebufferStatus: () => (fail && --fail === 0 ? 0 : C.FRAMEBUFFER_COMPLETE),
  };
  const gl = new Proxy({}, { get: (_, k) => (k === 'drawingBufferWidth' ? buf.w : k === 'drawingBufferHeight' ? buf.h : k in fns ? fns[k] : k in C ? C[k] : /^[A-Z0-9_]+$/.test(k) ? 1000 + k.length : () => {}) });
  return { gl, live, buf, failAt: k => { fail = k; } };
}
test('resize: a framebuffer that fails keeps the old targets and throws; the next frame draws on live ones only', () => {
  const f = fakeGL(), sc = mod.createScene();
  sc.init(f.gl, { width: 160, height: 90 });
  const before = f.live.size;
  f.failAt(4);   // the fourth new target of the resize fails
  assert.throws(() => sc.resize(320, 180), /incomplete/);
  assert.equal(f.live.size, before, 'what the failed resize made is freed, the old targets stay');
  sc.frame({ t: 0.1, beats: 0.2 });   // the old size, the old targets: nothing freed is bound
  sc.resize(320, 180); assert.equal(f.live.size, before, 'a resize that works swaps one set for another');
  sc.frame({ t: 0.2, beats: 0.4 });
  sc.dispose(); assert.equal(f.live.size, 0, 'dispose frees everything');
});
test('the HUD line can be drawn before the first frame', () => { assert.doesNotThrow(() => mod.HOST.hud({}, {})); assert.doesNotThrow(() => mod.HOST.hud(undefined, undefined)); });
test('resize: after a failure every frame tries again and throws (the host reports it), until it works', () => {
  // the host sets the canvas to its new size and calls resize() once; the scene must not stay on the old size quietly
  const f = fakeGL(), sc = mod.createScene();
  sc.init(f.gl, { width: 160, height: 90 });
  sc.frame({ t: 0.1, beats: 0.2 }); assert.deepEqual(sc.qa.view.render, [120, 68]);
  const before = f.live.size;
  f.buf.w = 320; f.buf.h = 180; f.failAt(4);
  assert.throws(() => sc.resize(320, 180), /incomplete/);
  for (let i = 0; i < 3; i++) { f.failAt(2); assert.throws(() => sc.frame({ t: 0.2 + i / 60, beats: 0.4 }), /incomplete/, `frame ${i + 1} after the failure retries`); assert.equal(f.live.size, before); }
  sc.frame({ t: 0.3, beats: 0.6 }); assert.deepEqual(sc.qa.view.render, [240, 135], 'the next frame that can, draws at the new size');
  assert.equal(f.live.size, before); sc.dispose();
});
