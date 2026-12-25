// experiments/host/three-kit.js (#554, docs/CELLULAR_VIZ_BRIEF_CATCH_UP.md, package C): the house kit for three.js
// scenes, checked on its own with stand-ins. The scenes that use it are checked through it by their own tests (three
// r187 in node: cake42, traveller46, tiger47) and call for call by frozen-three.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { trackGL, targetComplete, floatTargets, makeTargets, fullScreenQuad, finalPass, compileGuard, FINAL_VS, HASH12, DITHER } from '../../../experiments/host/three-kit.js';
import { HalfFloatType, UnsignedByteType, ShaderMaterial } from '../../../experiments/vendor/three.module.js';

// a context whose create*/delete* live on its prototype, as a real WebGL2RenderingContext's do
function protoGL() {
  let n = 0;
  const proto = {
    createTexture() { return { k: 'tex', id: ++n }; }, deleteTexture(o) { this.deleted.push(o); },
    createBuffer() { return { k: 'buf', id: ++n }; }, deleteBuffer(o) { this.deleted.push(o); },
    createFramebuffer() { return null; }, deleteFramebuffer() {},   // one that could not be made is not tracked
  };
  const gl = Object.create(proto); gl.deleted = [];
  return { gl, proto };
}

test('kit trackGL: tracks what is made and not deleted, frees it on release, gives the context its own methods back', () => {
  const { gl, proto } = protoGL();
  const t = trackGL(gl);
  assert.ok(Object.prototype.hasOwnProperty.call(gl, 'createTexture'), 'shadowed on this instance');
  const a = gl.createTexture(), b = gl.createTexture(), c = gl.createBuffer();
  assert.equal(gl.createFramebuffer(), null);
  assert.equal(t.live, 3);
  gl.deleteTexture(a);
  assert.equal(t.live, 2);
  assert.equal(t.release(), 2);
  assert.deepEqual(gl.deleted, [a, b, c]);
  assert.equal(t.live, 0);
  for (const k of ['createTexture', 'deleteTexture', 'createBuffer', 'deleteBuffer']) {
    assert.ok(!Object.prototype.hasOwnProperty.call(gl, k), `${k} back to the prototype's`); assert.equal(gl[k], proto[k]);
  }
  // a method the instance had of its own is put back, not deleted
  const own = function () { return { own: true }; };
  const g2 = Object.create(proto); g2.deleted = []; g2.createTexture = own;
  trackGL(g2).release();
  assert.equal(g2.createTexture, own);
});

// a renderer stand-in: the framebuffers three would have made for each target, and the calls made on it
function stubs(status) {
  const log = [], props = new Map();
  const renderer = { setRenderTarget: t => log.push(['target', t && t.name]), resetState: () => log.push(['reset']), properties: { get: t => props.get(t) } };
  const gl = { FRAMEBUFFER: 1, FRAMEBUFFER_COMPLETE: 7, bindFramebuffer: (_, f) => log.push(['bind', f]), checkFramebufferStatus: () => status(log) };
  return { renderer, gl, log, props };
}

test('kit targetComplete: both framebuffers checked, none made is a failure, three\'s state reset after', () => {
  const S = stubs(() => 7);
  const ms = { name: 'ms' }, plain = { name: 'plain' }, none = { name: 'none' };
  S.props.set(ms, { __webglMultisampledFramebuffer: 'fbM', __webglFramebuffer: 'fb' }); S.props.set(plain, { __webglFramebuffer: 'fbP' }); S.props.set(none, {});
  assert.equal(targetComplete(S.renderer, S.gl, ms), true);
  assert.deepEqual(S.log, [['target', 'ms'], ['bind', 'fbM'], ['bind', 'fb'], ['target', null], ['reset']]);
  S.log.length = 0;
  assert.equal(targetComplete(S.renderer, S.gl, plain), true);
  assert.deepEqual(S.log.filter(x => x[0] === 'bind'), [['bind', 'fbP']]);
  assert.equal(targetComplete(S.renderer, S.gl, none), false);
  const bad = stubs(log => (log.filter(x => x[0] === 'bind').length === 1 ? 7 : 0));   // the resolve framebuffer is incomplete
  bad.props.set(ms, { __webglMultisampledFramebuffer: 'fbM', __webglFramebuffer: 'fb' });
  assert.equal(targetComplete(bad.renderer, bad.gl, ms), false);
  assert.deepEqual(bad.log.slice(-2), [['target', null], ['reset']], 'reset after a failure too');
});

test('kit makeTargets: half float when complete; 8 bits when not; null when 8 bits is incomplete too; floatTargets asks for the extension', () => {
  const run = (float, okFor) => {
    const S = stubs(() => 0), types = [], freed = [];
    let made = [];
    S.gl.checkFramebufferStatus = () => (okFor.includes(types.at(-1)) ? 7 : 0);
    const r = makeTargets(S.renderer, S.gl, float, type => {
      types.push(type); made = [{ name: `a${types.length}` }, { name: `b${types.length}` }];
      for (const t of made) S.props.set(t, { __webglFramebuffer: t.name });
      return made;
    }, () => freed.push(made.map(t => t.name)));
    return { r, types, freed };
  };
  assert.deepEqual(run(true, [HalfFloatType, UnsignedByteType]), { r: { float: true }, types: [HalfFloatType], freed: [] });
  assert.deepEqual(run(true, [UnsignedByteType]), { r: { float: false }, types: [HalfFloatType, UnsignedByteType], freed: [['a1', 'b1']] });
  assert.deepEqual(run(true, []), { r: null, types: [HalfFloatType, UnsignedByteType], freed: [['a1', 'b1'], ['a2', 'b2']] });
  assert.deepEqual(run(false, [HalfFloatType, UnsignedByteType]), { r: { float: false }, types: [UnsignedByteType], freed: [] });
  assert.equal(floatTargets({ getExtension: n => (n === 'EXT_color_buffer_float' ? {} : null) }), true);
  assert.equal(floatTargets({ getExtension: () => null }), false);
});

test('kit final pass: a full-screen quad in its own scene, no depth test or write; the shared GLSL', () => {
  const fin = finalPass({ fragmentShader: 'void main() {}', uniforms: { uFrame: { value: 0 } } });
  assert.ok(fin.material instanceof ShaderMaterial);
  assert.equal(fin.material.vertexShader, FINAL_VS); assert.equal(fin.material.depthTest, false); assert.equal(fin.material.depthWrite, false);
  assert.equal(fin.quad.material, fin.material); assert.equal(fin.quad.geometry, fin.geometry); assert.equal(fin.quad.frustumCulled, false);
  assert.deepEqual(fin.scene.children, [fin.quad]);
  assert.deepEqual([fin.camera.left, fin.camera.right, fin.camera.top, fin.camera.bottom], [-1, 1, 1, -1]);
  assert.deepEqual([...fin.geometry.attributes.position.array].filter((_, i) => i % 3 !== 2).map(Math.abs), new Array(8).fill(1), 'the quad spans -1..1');
  const q = fullScreenQuad(null);
  assert.deepEqual(Object.keys(q).sort(), ['camera', 'geometry', 'quad', 'scene']);
  assert.match(FINAL_VS, /varying vec2 vUv;[\s\S]*vUv = uv;/);
  assert.match(HASH12, /^float hash12\(vec2 p\)/); assert.doesNotMatch(HASH12, /sin\(/, 'no sin: the same on every GPU');
  assert.match(DITHER, /hash12\(gl_FragCoord\.xy \+ fract\(uFrame \* 0\.618\) \* 97\.0\) - 0\.5\) \/ 255\.0$/, '±0.5/255, moved each frame');
});

test('kit compileGuard: an answer after a dispose, a new init or with the renderer gone is dropped; the current one lands', async () => {
  const g = compileGuard(), got = [];
  const answer = (my, alive = true, fail = false) => g.settle(fail ? Promise.reject(new Error('link')) : Promise.resolve(), my, () => alive, () => got.push(['ready', my]), e => got.push(['failed', my, e]));
  const a = g.next(); const pa = answer(a);
  g.drop();                                   // dispose while it compiles
  const b = g.next(); const pb = answer(b);   // a new init
  const c = g.next(); const pc = answer(c, true, true), pd = answer(c, false);
  await Promise.all([pa, pb, pc, pd]);
  assert.deepEqual(got, [['failed', c, 'link']], 'only the current generation, alive, is heard; a failure gives its message');
  const p = answer(c); await p;
  assert.deepEqual(got.at(-1), ['ready', c]);
});
