// 42 · Cake Three (#551): 35's strawberry cake built again with three.js. What node can check:
//   - the choreography (experiments/42-cake-three-math.mjs on 35's maths): the same cycle, cuts, hops, kicks, triggers,
//     knob ends and comfort numbers as 35, and the placement of a piece (the halves' hinge, the 16ths nesting)
//   - three.js r187 itself, running in node against a stand-in WebGL2 context (no pixels): init, a whole cycle of
//     frames, the triggers, dispose freeing every GL object three made (its own dispose leaves some; the scene's
//     tracker frees them), and another scene on the same context after it
//   - the conventions: clock time, seeded, three vendored and pinned (r187, its licence, relative imports only, nothing
//     fetched), the colour stated and set, no setAnimationLoop, setSize without touching the style; the #85 manifest
//     and HOST the same as 35's
//   - the scene host's contract through bootHost with stand-ins
// What node cannot check: what three draws (the shaders compile only in a browser). The look, the frame time and a real
// context after dispose are the box's run (qa/experiments/<PR>.json) and the checks written in the pull request.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/35-strawberry-cake-math.mjs';
import * as C from '../../../experiments/42-cake-three-math.mjs';
import * as S from '../../../experiments/42-cake-three.mjs';
import * as S35 from '../../../experiments/35-strawberry-cake.mjs';
import { createScene, MACROS, TRIGGERS, DETAIL, HOST } from '../../../experiments/42-cake-three.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('42-cake-three.mjs'), MATH = read('42-cake-three-math.mjs');
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const tick = () => new Promise(r => setTimeout(r, 15));

// a stand-in WebGL2 context good enough for three's WebGLRenderer: it answers the parameters three asks for, has only
// the float extensions, and counts every object made and deleted. Own properties win over the stand-in's methods, as
// on a real context instance (the scene's tracker shadows create*/delete* there).
function fakeGL(size = [960, 540], { fbStatus = () => 36053, attrsThrow = false, neverCompiles = false, framebuffers = Infinity } = {}) {
  const live = new Set(), calls = {};
  const canvas = { width: size[0], height: size[1], style: {}, addEventListener() {}, removeEventListener() {} };
  const P = { VERSION: 'WebGL 2.0 (stand-in)', SHADING_LANGUAGE_VERSION: 'WebGL GLSL ES 3.00', MAX_TEXTURE_IMAGE_UNITS: 16, MAX_VERTEX_TEXTURE_IMAGE_UNITS: 16,
    MAX_TEXTURE_SIZE: 8192, MAX_CUBE_MAP_TEXTURE_SIZE: 8192, MAX_VERTEX_ATTRIBS: 16, MAX_VERTEX_UNIFORM_VECTORS: 1024, MAX_VARYING_VECTORS: 30,
    MAX_FRAGMENT_UNIFORM_VECTORS: 1024, MAX_SAMPLES: 4, MAX_COMBINED_TEXTURE_IMAGE_UNITS: 32, SCISSOR_BOX: [0, 0, ...size], VIEWPORT: [0, 0, ...size],
    MAX_3D_TEXTURE_SIZE: 2048, MAX_ARRAY_TEXTURE_LAYERS: 2048 };
  const ids = { FRAMEBUFFER_COMPLETE: 36053, COMPILE_STATUS: 35713, LINK_STATUS: 35714, ACTIVE_UNIFORMS: 35718, TEXTURE0: 33984 };
  let n = 1, fbCalls = 0;
  const gl = new Proxy({}, {
    get(T, k) {
      if (Object.prototype.hasOwnProperty.call(T, k)) return T[k];
      if (typeof k !== 'string') return undefined;
      if (k === 'canvas') return canvas;
      if (k === 'drawingBufferWidth') return canvas.width;
      if (k === 'drawingBufferHeight') return canvas.height;
      if (/^[A-Z0-9_]+$/.test(k)) return (ids[k] ??= 20000 + n++);
      if (k.startsWith('create')) return () => {
        if (k === 'createFramebuffer' && framebuffers-- <= 0) return null;   // a framebuffer that could not be made
        const o = { kind: k.slice(6) }; live.add(o); return o;
      };
      if (k.startsWith('delete')) return o => { if (o) live.delete(o); };
      if (k === 'getParameter') return p => { const name = Object.keys(ids).find(x => ids[x] === p); return name in P ? P[name] : 0; };
      if (k === 'getContextAttributes') return () => { if (attrsThrow) throw new Error('stand-in: no attributes'); return { alpha: false, antialias: false, depth: true, stencil: false, premultipliedAlpha: true }; };
      if (k === 'getShaderPrecisionFormat') return () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
      if (k === 'getSupportedExtensions') return () => ['EXT_color_buffer_float'];
      if (k === 'getExtension') return name => (['EXT_color_buffer_float', 'OES_texture_float_linear', 'EXT_color_buffer_half_float'].includes(name) ? {}
        : neverCompiles && name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 37297 } : null);
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return (o, p) => (p === ids.ACTIVE_UNIFORMS || p === ids.ACTIVE_ATTRIBUTES ? 0 : p === 37297 ? !neverCompiles : true);
      if (k === 'checkFramebufferStatus') return () => fbStatus(fbCalls++);
      if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return () => '';
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k === 'getActiveUniform' || k === 'getActiveAttrib') return () => null;
      return () => { calls[k] = (calls[k] || 0) + 1; };
    },
  });
  return { gl, live, calls, canvas };
}
// three prints one line in node (no KHR_parallel_shader_compile on the stand-in); keep the test output quiet
const quiet = async f => { const w = console.warn, l = console.log; console.warn = () => {}; console.log = () => {}; try { return await f(); } finally { console.warn = w; console.log = l; } };
// n frames at 120 bpm, 60 fps; the clock's kick on every beat, as the host passes them
function run(sc, n, { t0 = 0, beats0 = 0, g = 1, w = 1, energy = () => ({ kick: 0, level: 0, bands: {} }), ctl = {}, kicks = true } = {}) {
  for (let f = 0; f < n; f++) {
    const t = t0 + f / 60, beats = beats0 + f / 30, prev = beats0 + (f - 1) / 30;
    const k = f > 0 && Math.floor(beats) > Math.floor(prev) ? [(beats - Math.floor(beats)) * 0.5] : [];
    sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: kicks ? k : [], beatWeight: w, energy: energy(f), controls: { beatGain: g, orbit: 0.5, spread: 0.5, colour: 0, intensity: 1, ...ctl } });
  }
  return sc.qa.metrics;
}
async function started(size) {
  const F = fakeGL(size), sc = createScene();
  await quiet(async () => { sc.init(F.gl, { width: size ? size[0] : 960, height: size ? size[1] : 540, seed: 1 }); for (let i = 0; i < 40 && !(run(sc, 1).compiled); i++) await tick(); });
  return { ...F, sc };
}

// ---------------------------------------------------------------- the choreography
test('42 choreography: 35\'s cycle through the stepper: every stage, every crack, the kicks, no piece jumping', () => {
  const st = C.createStepper(); st.reset(1);
  const stages = new Set(); let F;
  for (let f = 0; f <= 80 * 30; f++) {
    const beats = f / 30, k = f > 0 && Math.floor(beats) > Math.floor((f - 1) / 30) ? [0] : [];
    F = st.step({ t: f / 60, beats, bpm: 120, kicks: k, beatWeight: 1, controls: {} });
    stages.add(F.S.n);
    // the picture is 35's at this beat (the knobs at their defaults, nothing gliding)
    if (f % 97 === 0) { const ref = M.stateAt(M.cycleBeat(beats), { hopK: 1, sqK: 1, spread: 1 }); assert.deepEqual([...F.S.pieces], [...ref.pieces], `beat ${beats}`); }
  }
  assert.deepEqual([...stages].sort((a, b) => a - b), [2, 4, 8, 16]);
  const m = F.metrics;
  assert.equal(m.chops, M.CHOPS.length); assert.ok(m.kicks >= 79, `kicks ${m.kicks}`);
  assert.ok(m.hopPeak > 0.15 && m.hopPeak <= M.COMFORT.HOP_MAX, `hops ${m.hopPeak}`); assert.ok(m.maxMove < 0.1, `largest move ${m.maxMove}`);
  assert.ok(m.squashMin >= M.SQUASH.MIN);
});

test('42 choreography: triggers, g 0, no-beat, silence, a seek, the knobs glide', () => {
  const st = C.createStepper(); st.reset(3);
  const go = (n, o = {}) => { let F; for (let f = 0; f < n; f++) { const b = (o.b0 || 0) + f / 30; F = st.step({ t: (o.t0 || 0) + f / 60, beats: b, bpm: 120, kicks: o.kicks === false ? [] : (f > 0 && Math.floor(b) > Math.floor(b - 1 / 30) ? [0] : []), beatWeight: o.w ?? 1, energy: o.energy ? o.energy(f) : undefined, controls: o.ctl || {} }); } return F; };
  go(10);
  const e = {}; assert.equal(st.press(1, e), true); assert.equal(st.press(5, {}), false);
  let F = go(20, { t0: 1, b0: 10.2 }); assert.equal(F.metrics.jumps, 1); assert.equal(e.fired, true);
  st.press(2, {}); F = go(10, { t0: 2, b0: 11 }); assert.equal(F.metrics.crumbs, 1); assert.ok(F.crumbT > 0 && F.crumbs.some(x => x > 0));
  F = go(60, { t0: 3, b0: 12, ctl: { beatGain: 0 } }); assert.equal(F.rim, 0); assert.equal(F.metrics.beat.hop, 0);
  const e0 = F.metrics.kicksFromEnergy;
  F = go(300, { t0: 5, b0: 14, w: 0, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }) });
  assert.ok(F.metrics.kicksFromEnergy - e0 >= 9);
  F = go(600, { t0: 20, b0: 30, w: 0, kicks: false }); assert.ok(F.metrics.act < 0.1 && F.rim < 1e-3);
  F = go(2, { t0: 40, b0: 4000 }); assert.ok(F.fadeIn < 0.2, 'a seek fades in from black');
  go(60, { t0: 50, b0: 70, ctl: { spread: 0 } });
  F = go(60, { t0: 51, b0: 72, ctl: { spread: 1 } }); assert.ok(F.metrics.maxMove < 0.1, `spread 0 -> 1: ${F.metrics.maxMove}`);
  assert.equal(F.metrics.spread, M.SPREAD_K.MAX);
  for (const [k, v] of [[0, 0], [1, 2]]) assert.equal(go(2, { t0: 60 + k, b0: 100, ctl: { orbit: k } }).metrics.orbit, v);
  assert.equal(go(1, { ctl: { colour: 1 } }).pal.name, 'candle');
});

test('42 placement: the halves open about the back hinge, the others slide on their bisector, the squash keeps the volume', () => {
  // closed: in place
  for (const n of M.STAGES) for (let k = 0; k < n; k++) { const p = C.placement(n, k, [0, 0, 0, 1]); assert.ok(close(p.x, 0) && close(p.z, 0) && close(p.ry, 0) && close(p.sy, 1)); }
  // a half turned: its back corner (0, 0, -1) stays at the hinge, its front moves outward
  for (const [k, sgn] of [[0, 1], [1, -1]]) {
    const p = C.placement(2, k, [0, sgn * 0.6, 0, 1]), c = Math.cos(p.ry), s = Math.sin(p.ry);
    const at = ([x, z]) => [x * c + z * s + p.x, -x * s + z * c + p.z];   // three's rotation about +y, then the position
    const back = at([0, C.HINGE_Z]), front = at([0, -C.HINGE_Z]);
    assert.ok(close(back[0], 0, 1e-12) && close(back[1], C.HINGE_Z, 1e-12), `half ${k}: the hinge stays`);
    assert.ok(Math.sign(front[0]) === sgn, `half ${k} opens outward (${front[0]})`);
  }
  const q = C.placement(4, 1, [0.4, 0, 0.1, 1.2]);
  assert.ok(close(Math.hypot(q.x, q.z), 0.4) && close(q.y, 0.1) && close(q.sx * q.sx * q.sy, 1));
  // the decorations: a 16th belongs to the piece that holds it in every stage, and piece k spans its own angle
  for (const n of M.STAGES) for (let j = 0; j < 16; j++) {
    const [a0, a1] = C.pieceSpan(16, j), [b0, b1] = C.pieceSpan(n, C.ownerOf(j, n));
    assert.ok(a0 >= b0 - 1e-12 && a1 <= b1 + 1e-12, `16th ${j} inside piece ${C.ownerOf(j, n)} of ${n}`);
  }
  assert.ok(close(C.pieceSpan(2, 0)[0], -Math.PI / 2), 'the first cut runs along x = 0, piece 0 the right half');
  const e = C.eyeOf([0.3, 0.5, 6, 0.5]); assert.ok(close(Math.hypot(e[0], e[1] - 0.5, e[2]), 6));
});

// ---------------------------------------------------------------- three.js in node, against the stand-in
test('42 scene: three r187 runs on the given context; a whole cycle, triggers, g 0; dispose frees every GL object; a raw scene runs after it', async () => {
  const { gl, live, calls, sc, canvas } = await started();
  assert.ok(sc.qa.metrics.compiled, 'compileAsync finished');
  assert.ok(live.size > 50, `three made its objects (${live.size})`);
  assert.deepEqual(sc.qa.view.render, [480, 270], 'half scale by default');
  assert.equal(sc.qa.view.three, '187');
  const draws0 = calls.drawElements || 0;
  let m = await quiet(() => run(sc, 80 * 30 + 1));
  assert.ok((calls.drawElements || 0) > draws0 + 80 * 30, 'three drew every frame');
  assert.deepEqual(Object.keys(m.stages).map(Number).sort((a, b) => a - b), [2, 4, 8, 16]);
  assert.equal(m.chops, M.CHOPS.length); assert.ok(m.maxMove < 0.1);
  sc.press(1, 0, 1); m = run(sc, 15, { t0: 100, beats0: 200.2 }); assert.equal(m.jumps, 1);
  sc.press(2, 0, 2); m = run(sc, 10, { t0: 101, beats0: 201 }); assert.equal(m.crumbs, 1);
  assert.equal(sc.press(5), false);
  m = run(sc, 60, { t0: 110, beats0: 225, g: 0 }); assert.equal(m.rim, 0); assert.equal(m.beat.hop, 0);
  // the host owns the canvas: three never set its style
  assert.deepEqual(canvas.style, {}); assert.deepEqual([canvas.width, canvas.height], [960, 540]);
  sc.setRenderScale(1); run(sc, 1); assert.deepEqual(sc.qa.view.render, [960, 540], 'setRenderScale (the __qa row) is honoured');
  sc.dispose();
  assert.ok(sc.qa.leftAtDispose > 0, 'three\'s own dispose left objects (the tracker freed them)');
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  assert.ok(!Object.prototype.hasOwnProperty.call(gl, 'createTexture'), 'the context\'s own methods are back');
  sc.dispose();
  // another scene on the same context: 35, raw WebGL2
  const b = S35.createScene(); b.init(gl, { width: 960, height: 540, seed: 1 });
  const d0 = calls.drawArrays || 0; run(b, 30); assert.ok((calls.drawArrays || 0) > d0, '35 draws after 42 on the same context');
  b.dispose(); assert.equal(live.size, 0);
});

test('42 scene: another size, the knob ends reach the metrics, the colour knob turns the palette', async () => {
  const { sc } = await started([1920, 1080]);
  assert.deepEqual(sc.qa.view.render, [960, 540]);
  for (const [ctl, k, v] of [[{ orbit: 0 }, 'orbit', 0], [{ orbit: 1 }, 'orbit', 2], [{ spread: 0 }, 'spread', M.SPREAD_K.MIN], [{ spread: 1 }, 'spread', M.SPREAD_K.MAX]])
    assert.equal(run(sc, 2, { ctl })[k], v, JSON.stringify(ctl));
  run(sc, 1, { ctl: { colour: 1 } }); assert.equal(sc.qa.view.palette, 'candle');
  sc.resize(1280, 720); run(sc, 1); assert.deepEqual(sc.qa.view.render, [640, 360]);
  sc.dispose();
});

// ---------------------------------------------------------------- loud and clean when things go wrong (review #552)
const clean = (gl, live, what) => {
  assert.equal(live.size, 0, `${what}: left ${[...live].map(o => o.kind).join(', ')}`);
  assert.ok(!Object.prototype.hasOwnProperty.call(gl, 'createTexture') && !Object.prototype.hasOwnProperty.call(gl, 'deleteProgram'), `${what}: the context's own methods are back`);
};
test('42 render target: an incomplete half-float target falls back to 8 bits; an incomplete 8-bit one fails init loudly and leaves the context clean', async () => {
  // the first check (the half-float target) says incomplete, every later one complete
  const a = fakeGL([960, 540], { fbStatus: i => (i === 0 ? 36054 : 36053) }), sa = createScene();
  await quiet(async () => { sa.init(a.gl, { width: 960, height: 540, seed: 1 }); for (let i = 0; i < 40 && !sa.qa.compiled; i++) await tick(); });
  run(sa, 2);
  assert.equal(sa.qa.view.floatTargets, false, 'fell back to 8 bits'); assert.deepEqual(sa.qa.view.render, [480, 270]);
  sa.dispose(); clean(a.gl, a.live, 'after the fallback');
  // nothing complete: init throws (the host's panic path), and frees what three made
  const b = fakeGL([960, 540], { fbStatus: () => 36054 }), sb = createScene();
  await quiet(() => assert.throws(() => sb.init(b.gl, { width: 960, height: 540, seed: 1 }), /8-bit render target is incomplete/));
  clean(b.gl, b.live, 'after the failed init');
  run(sb, 1); sb.dispose();   // the host may still call these: nothing happens
});

test('42 init: an error after the tracker (three\'s constructor failing) puts the context back and frees what was made', async () => {
  const F = fakeGL([960, 540], { attrsThrow: true }), sc = createScene();
  await quiet(() => assert.throws(() => sc.init(F.gl, { width: 960, height: 540, seed: 1 }), /no attributes/));
  clean(F.gl, F.live, 'after the throw');
  // the same scene starts fine on a good context afterwards
  const G = fakeGL();
  await quiet(async () => { sc.init(G.gl, { width: 960, height: 540, seed: 1 }); for (let i = 0; i < 40 && !sc.qa.compiled; i++) await tick(); });
  assert.equal(sc.qa.compiled, true); sc.dispose(); clean(G.gl, G.live, 'the good context');
});

test('42 compile in flight: a dispose, or a new init, makes the old compile\'s answer stale; it never marks a dead or newer scene ready', async () => {
  // dispose while compiling
  const A = fakeGL(), sc = createScene();
  await quiet(async () => { sc.init(A.gl, { width: 960, height: 540, seed: 1 }); sc.dispose(); for (let i = 0; i < 10; i++) await tick(); });
  assert.equal(sc.qa.compiled, false, 'a disposed scene stays not ready'); clean(A.gl, A.live, 'disposed in flight');
  // init again while the first compile runs: the second context's programs never finish, so only the first's answer
  // could set ready, and it must not
  const B = fakeGL(), C = fakeGL([960, 540], { neverCompiles: true });
  await quiet(async () => { sc.init(B.gl, { width: 960, height: 540, seed: 1 }); sc.init(C.gl, { width: 960, height: 540, seed: 1 }); for (let i = 0; i < 10; i++) await tick(); });
  assert.equal(sc.qa.compiled, false, 'the first init\'s compile did not mark the second ready');
  clean(B.gl, B.live, 'the first context, after the second init');
  run(sc, 3); assert.equal(sc.qa.metrics.compiled, false, 'black until its own programs are ready');
  sc.dispose(); clean(C.gl, C.live, 'the second context');
});

test('42 render target: no framebuffer made at all is a failure, not a pass', async () => {
  // the renderer's own three scratch framebuffers are made; the targets' are not
  const F = fakeGL([960, 540], { framebuffers: 3 }), sc = createScene();
  await quiet(() => assert.throws(() => sc.init(F.gl, { width: 960, height: 540, seed: 1 }), /incomplete or was not made/));
  clean(F.gl, F.live, 'after the failed init');
});

test('42 render scale: init takes it (half scale by default), each init starts from its own, the __qa row still sets it', async () => {
  const F = fakeGL([1920, 1080]), sc = createScene();
  await quiet(() => sc.init(F.gl, { width: 1920, height: 1080, seed: 1, renderScale: 1 }));
  run(sc, 1); assert.deepEqual(sc.qa.view.render, [1920, 1080]); assert.equal(sc.qa.renderScale, 1);
  await quiet(() => sc.init(F.gl, { width: 1920, height: 1080, seed: 1 }));
  run(sc, 1); assert.deepEqual(sc.qa.view.render, [960, 540], 'a new init without renderScale is half scale again'); assert.equal(sc.qa.renderScale, 0.5);
  await quiet(() => sc.init(F.gl, { width: 1920, height: 1080, seed: 1, renderScale: 9 }));
  assert.equal(sc.qa.renderScale, 1, 'clamped to 1');
  sc.setRenderScale(0.25); run(sc, 1); assert.deepEqual(sc.qa.view.render, [480, 270]);
  sc.dispose(); clean(F.gl, F.live, 'after the inits');
});

test('42 bokeh: their layout comes from the seed, the same for the same seed', async () => {
  const at = async seed => { const F = fakeGL(), sc = createScene(); await quiet(() => sc.init(F.gl, { width: 960, height: 540, seed })); const b = sc.qa.bokeh; sc.dispose(); return b; };
  const a1 = await at(1), b1 = await at(1), a2 = await at(2);
  assert.ok(a1.length >= 12); assert.deepEqual(a1, b1, 'seed 1 twice: the same');
  assert.notDeepEqual(a1, a2, 'seed 2: another layout');
  // [x, y, depth, size] in camera space: across the frame's width, in its upper part, soft discs of a real size
  for (const p of [...a1, ...a2]) assert.ok(Math.abs(p[0]) <= 12 && p[1] >= -0.6 && p[1] <= 5.4 && p[2] > 0.8 && p[2] < 1.2 && p[3] >= 1.6, `in the upper frame: ${p}`);
});

// ---------------------------------------------------------------- conventions
test('42 conventions: clock time, seeded, three vendored and pinned, colour stated and set, the host owns loop and canvas', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|https?:\/\/|TextureLoader|\.png|\.jpg|\.hdr/.test(src), `${name}: nothing downloaded`);
  }
  assert.ok(!/performance\.now/.test(MATH), 'the choreography reads the clock it is given');
  assert.ok(!/setAnimationLoop|requestAnimationFrame/.test(SCENE), 'the host owns the loop');
  assert.ok(!/\.style\b/.test(SCENE) && /R3\.setSize\(w, h, false\)/.test(SCENE), 'setSize leaves the canvas style alone');
  assert.match(SCENE, /new WebGLRenderer\(\{ canvas: gl\.canvas, context: gl/);
  // the imports: three from the vendored copy only, and the house kit (#554), which imports nothing but three
  const imports = [...SCENE.matchAll(/from '([^']+)'/g)].map(x => x[1]);
  assert.deepEqual(imports.sort(), ['./42-cake-three-math.mjs', './host/three-kit.js', './vendor/three.module.js']);
  // ?cake=glb (#609): the loader imported only on that path, from the vendored copy; the file from the repo, beside the scene
  assert.deepEqual([...SCENE.matchAll(/import\('([^']+)'\)/g)].map(x => x[1]), ['./vendor/GLTFLoader.js']);
  assert.match(SCENE, /new URL\('\.\/assets\/42\/cake\.glb', import\.meta\.url\)/);
  assert.deepEqual([...read('host/three-kit.js').matchAll(/from '([^']+)'/g)].map(x => x[1]), ['../vendor/three.module.js'], 'the kit imports only three');
  const lib = read('vendor/three.module.js'), core = read('vendor/three.core.js');
  assert.deepEqual([...new Set([...lib.matchAll(/from '([^']+)'/g)].map(x => x[1]))], ['./three.core.js'], 'three.module.js imports only its core');
  assert.ok(!/from '/.test(core), 'three.core.js imports nothing');
  assert.match(core, /const REVISION = '187';/); assert.equal(S.THREE_REVISION, '187');
  assert.match(SCENE.slice(0, 600), /three\.js r187 \(npm three@0\.187\.0\)/, 'the version in the header');
  assert.match(read('vendor/three.LICENSE'), /The MIT License[\s\S]*three\.js authors/i);
  // colour: stated in the header, set in the code
  const head = SCENE.slice(0, SCENE.indexOf('import {'));
  assert.match(head, /output colour space is SRGBColorSpace/); assert.match(head, /ACESFilmicToneMapping/);
  assert.match(SCENE, /R3\.outputColorSpace = SRGBColorSpace; R3\.toneMapping = ACESFilmicToneMapping/);
  assert.match(SCENE, /#include <tonemapping_fragment>[\s\S]*#include <colorspace_fragment>/, 'the final pass tone maps and encodes');
  assert.match(SCENE, /gl_FragColor\.rgb = max\(gl_FragColor\.rgb \+ \$\{DITHER\}, 0\.0\)/, 'dithered (the kit\'s ±0.5/255)');
  // loud errors, and the 35 manifest
  assert.match(SCENE, /onShaderError/); assert.match(SCENE, /floatOk = floatTargets\(gl\);/, 'half float when the kit finds EXT_color_buffer_float');
  assert.deepEqual(MACROS, S35.MACROS); assert.deepEqual(TRIGGERS, S35.TRIGGERS);
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']); assert.equal(DETAIL[1].default, 0.5, 'half scale, as 35');
  assert.equal(S.intensityOf(0.5), 1);
  const sc = createScene();
  for (const k of ['init', 'resize', 'frame', 'press', 'release', 'dispose', 'reset', 'setRenderScale']) assert.equal(typeof sc[k], 'function', k);
  assert.equal(checkAdapter(HOST), null); assert.ok(!('42-cake-three' in ADAPTERS));
  for (const k of ['knobs', 'macroAliases', 'drop', 'lanes', 'theme', 'surface']) assert.deepEqual(HOST[k], S35.HOST[k], `HOST.${k} as 35's`);
  assert.deepEqual(HOST.detail, [['renderScale', 0.25, 1, 0.5, 'real'], ['cake', 'code', ['code', 'glb']]], 'half scale unless the address says; ?cake=glb the Blender-made cake (#609)');
});

// ---------------------------------------------------------------- the scene host's contract
function fakeEl(id, all) {
  const listeners = {};
  const el = { id, tagName: 'DIV', children: [], textContent: '', value: '', className: '', style: {}, classList: { toggle() {}, contains() { return false; } },
    appendChild(c) { el.children.push(c); return c; }, addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); }, click() { for (const f of [...(listeners.click || [])]) f({ target: el }); },
    count: t => (listeners[t] || []).length };
  if (all && id) all.set(id, el);
  return el;
}
function fakeDoc(gl, glCanvas) {
  const els = new Map();
  for (const id of ['wrap', 'hud', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut']) fakeEl(id, els);
  // the page's canvas is the context's canvas, as in a browser
  const canvas = Object.assign(glCanvas, fakeEl('c', els), { clientWidth: 1920, clientHeight: 1080, width: 300, height: 150, getContext: () => gl });
  els.set('c', canvas);
  const createElement = () => { const e = fakeEl('', null); let id = ''; Object.defineProperty(e, 'id', { get: () => id, set: v => { id = v; if (v) els.set(v, e); } }); return e; };
  return { title: '', documentElement: { style: { props: {}, setProperty(k, v) { this.props[k] = v; } } }, getElementById: id => els.get(id) || null, createElement, els };
}
function fakeWin(search) {
  let T = 1000, id = 0;
  const rafs = new Map(), listeners = {}, calm = [];
  return { performance: { now: () => T }, location: { search }, devicePixelRatio: 1, console: { error() {} },
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    count: t => (listeners[t] || []).length, __panic: { calm: r => calm.push(r) }, __panicError() {},
    __qaSectionDrop: (b, S_, d) => { const k = Math.floor(b / S_); return b - k * S_ < d ? k * S_ + d : (k + 1) * S_ + d; },
    tick(dt = 1000 / 60) { T += dt; const fs_ = [...rafs.values()]; rafs.clear(); for (const f of fs_) f(T); }, get pending() { return rafs.size; }, get calm() { return calm; } };
}
const QA_COMMON = ['errors', 'setMacro', 'pressTrigger', 'releaseTrigger', 'triggers', 'clock', 'beats', 'bars', 'bpm', 'beat', 'fakeBeatGain',
  'view', 'metrics', 'macros', 'triggerLog', 'triggerEnv', 'setRenderScale', 'frame', 'forceConfidence'];
async function boot(search) {
  const F = fakeGL([1920, 1080]);
  const win = fakeWin(`?s=42-cake-three${search}`), doc = fakeDoc(F.gl, F.canvas);
  const host = await quiet(() => bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) }));
  for (let i = 0; i < 40 && !(win.__qa.cake && win.__qa.cake.compiled); i++) { await quiet(() => win.tick()); await tick(); }
  return { win, doc, host, ...F };
}

test('42 host: scene.html?s=42-cake-three starts through bootHost with its own HOST; __qa rows, knobs, HUD, drop, dispose', async () => {
  const { win, doc, host, live, calls } = await boot('&seed=7');
  assert.ok(!host.failed, String(host.errors)); assert.equal(host.scene, S.default);
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []); assert.deepEqual(win.calm, []);
  assert.ok(calls.drawElements > 0, 'three drew');
  assert.equal(doc.title, '42 · Cake Three'); assert.equal(doc.documentElement.style.props['--h3'], '#ff4d9e');
  for (const k of [...QA_COMMON, 'cake', 'comfort']) assert.ok(k in win.__qa, `__qa.${k}`);
  assert.deepEqual(win.__qa.comfort, { ...M.COMFORT });
  const q = win.__qa.cake;
  assert.equal(q.compiled, true); assert.equal(q.three, '187');
  assert.deepEqual(q.knobs, { beat: 1, orbit: 2, spread: 3, colour: 4 }); assert.equal(q.orbit, 1); assert.equal(q.spread, 1); assert.equal(q.palette, 'party');
  assert.ok(Number.isFinite(q.w) && Number.isFinite(q.act) && q.n === 2);
  assert.deepEqual(q.render, [960, 540], 'half scale: HOST.detail makes the default 0.5, as 35');
  assert.deepEqual(Object.keys(q.controls), ['orbit', 'spread', 'colour', 'intensity', 'beatGain']);
  assert.match(doc.els.get('hud').textContent, /^42 cake three · bar \d+\/16 · 2 pieces/);
  assert.deepEqual(doc.els.get('triggers').children.map(b => b.textContent), ['Z jump', 'X crumbs']);
  assert.equal(win.__qaNextDrop(3), 5);
  host.dispose();
  assert.equal(win.pending, 0); assert.equal(win.count('keydown'), 0); assert.equal(live.size, 0, 'dispose freed every GL object');
});

test('42 host: URL knobs and aliases, ?beatGain, ?startBar, ?renderScale, no-beat (?qaConfidence=0)', async () => {
  const a = await boot('&orbit=1&spread=0&colour=1&beatGain=0&startBar=18');
  assert.deepEqual(a.host.params.macro, [1, 0, 1, 0.5]);
  for (let i = 0; i < 3; i++) a.win.tick();
  const q = a.win.__qa.cake;
  assert.equal(q.orbit, 2); assert.equal(q.spread, M.SPREAD_K.MIN); assert.equal(q.palette, 'candle'); assert.equal(q.n, 16);
  assert.equal(a.win.__qa.beat.g, 0);
  a.host.dispose();
  const h = await boot('&renderScale=1');
  for (let i = 0; i < 2; i++) h.win.tick();
  assert.deepEqual(h.win.__qa.cake.render, [1920, 1080], '?renderScale=1 is full scale'); assert.equal(h.host.params.renderScale, 1);
  h.host.dispose();
  const n = await boot('&qaConfidence=0');
  for (let i = 0; i < 3; i++) n.win.tick();
  assert.ok(n.win.__qa.cake.w < 0.05, `no-beat: w ${n.win.__qa.cake.w}`); assert.deepEqual(n.win.__qa.errors, []);
  n.host.dispose();
});

// ---------------------------------------------------------------- ?cake=glb at run time (#609), against the stand-in
// The file comes through createScene's loadGlb (the browser's GLTFLoader needs images, which node has not): a file
// that does not load, a file that arrives after a dispose, and a small file of 16 wedges and a plate built here in
// GLTFLoader's shape (named nodes, named materials, one texture whose image has a close(), as an ImageBitmap has).
const T = await import('../../../experiments/vendor/three.module.js');
function fakeFile() {
  const closed = { n: 0 }, data = new Uint8Array(4 * 4 * 4).fill(255);
  const tex = new T.DataTexture(data, 4, 4); tex.image.close = () => { closed.n++; }; tex.needsUpdate = true;
  const mat = name => Object.assign(new T.MeshStandardMaterial({ map: tex }), { name });
  const scene = new T.Group();
  for (let j = 0; j < 16; j++) {
    const w = new T.Group(); w.name = `wedge${String(j).padStart(2, '0')}`; scene.add(w);
    for (const n of ['frost', 'sponge', 'cream', 'jam']) w.add(new T.Mesh(new T.BoxGeometry(0.1, 0.1, 0.1), mat(n)));
    const r = new T.Mesh(new T.SphereGeometry(0.05, 6, 4), mat('frost')); r.name = `rosette${String(j).padStart(2, '0')}`; w.add(r);
    if (j % 4 === 1) { const b = new T.Mesh(new T.SphereGeometry(0.1, 6, 4), mat('berry')); b.name = `berry${(j - 1) / 4}`; w.add(b); }
  }
  const plate = new T.Mesh(new T.CylinderGeometry(1.9, 1.85, 0.05, 12), mat('plate')); plate.name = 'plate'; scene.add(plate);
  return { gltf: { scene }, closed };
}
const deferred = () => { let ok, no; const p = new Promise((a, b) => { ok = a; no = b; }); return { p, ok, no }; };
async function untilCompiled(sc) { for (let i = 0; i < 60 && !run(sc, 1).compiled; i++) await tick(); return sc.qa.metrics; }

test('42 ?cake=glb: the file placed, drawn through a cycle; dispose frees every GL object and closes its image bitmap', async () => {
  const F = fakeGL(), file = fakeFile(), sc = createScene({ loadGlb: () => Promise.resolve(file.gltf) });
  let m;
  await quiet(async () => { sc.init(F.gl, { width: 960, height: 540, seed: 1, cake: 'glb' }); m = await untilCompiled(sc); });
  assert.equal(m.model.state, 'ready', JSON.stringify(m.model)); assert.equal(m.model.error, null);
  m = await quiet(() => run(sc, 80 * 30 + 1));
  assert.deepEqual(Object.keys(m.stages).map(Number).sort((a, b) => a - b), [2, 4, 8, 16], 'the wedges move through every stage');
  assert.ok(m.maxMove < 0.1);
  assert.equal(file.closed.n, 0);
  sc.dispose();
  assert.equal(F.live.size, 0, `left after dispose: ${[...F.live].map(o => o.kind).join(', ')}`);
  assert.equal(file.closed.n, 1, 'the file\'s image bitmap closed (three\'s dispose does not)');
});

test('42 ?cake=glb: a file that does not load: 42\'s own cake stands in, the model row says so, no error', async () => {
  const F = fakeGL(), sc = createScene({ loadGlb: () => Promise.reject(new Error('fetch for "cake.glb" responded with 404: Not Found')) });
  let m;
  await quiet(async () => { sc.init(F.gl, { width: 960, height: 540, seed: 1, cake: 'glb' }); m = await untilCompiled(sc); });
  assert.ok(m.compiled, 'the stand-in compiled and drew');
  assert.equal(m.model.state, 'stand-in'); assert.match(m.model.error, /404/);
  m = await quiet(() => run(sc, 20 * 30)); assert.ok(m.hopPeak > 0.1, 'the stand-in hops as 42 does');
  sc.dispose();
  assert.equal(F.live.size, 0);
});

test('42 ?cake=glb: disposed while the file loads: the late file is freed (bitmap closed), nothing left, no error; a new init starts clean', async () => {
  const F = fakeGL(), file = fakeFile(), d = deferred(), loads = [d.p];
  const sc = createScene({ loadGlb: () => loads.shift() });
  const unhandled = []; const onUn = e => unhandled.push(e); process.on('unhandledRejection', onUn);
  try {
    await quiet(async () => { sc.init(F.gl, { width: 960, height: 540, seed: 1, cake: 'glb' }); run(sc, 3); });
    assert.equal(sc.qa.metrics.model.state, 'loading');
    sc.dispose();
    assert.equal(F.live.size, 0, 'nothing left at dispose');
    d.ok(file.gltf); for (let i = 0; i < 5; i++) await tick();
    assert.equal(file.closed.n, 1, 'the file that arrived after the dispose: its bitmap closed');
    assert.equal(F.live.size, 0, 'and nothing made on the context for it');
    // a second init on the same context, the default cake: unaffected
    await quiet(async () => { sc.init(F.gl, { width: 960, height: 540, seed: 1 }); await untilCompiled(sc); });
    assert.ok(sc.qa.metrics.compiled); assert.equal(sc.qa.metrics.model, undefined, 'the default reports no model');
    sc.dispose(); assert.equal(F.live.size, 0);
    assert.deepEqual(unhandled, [], 'no unhandled rejection');
  } finally { process.off('unhandledRejection', onUn); }
});

test('42 ?cake=glb: a malformed file (no plate; a material 42 does not know) is refused before anything changes, freed whole, and the error is loud', async () => {
  for (const [what, spoil, msg] of [
    ['no plate', g => g.scene.getObjectByName('plate').removeFromParent(), /16 wedges and a plate/],
    ['an unknown material', g => { g.scene.getObjectByName('wedge15').children[0].material.name = 'icing'; }, /no material for "icing"/],
  ]) {
    const F = fakeGL(), file = fakeFile(); spoil(file.gltf);
    const fileMats = new Set(); file.gltf.scene.traverse(o => { if (o.isMesh) fileMats.add(o.material); });
    const own = new Map([...fileMats].map(m => [m, 0])); for (const m of fileMats) m.addEventListener('dispose', () => own.set(m, own.get(m) + 1));
    const holds = new Map(); file.gltf.scene.traverse(o => { if (o.isMesh) holds.set(o, o.material); });
    const sc = createScene({ loadGlb: () => Promise.resolve(file.gltf) });
    let thrown = null;
    await quiet(async () => {
      sc.init(F.gl, { width: 960, height: 540, seed: 1, cake: 'glb' });
      for (let i = 0; i < 20 && !thrown; i++) { await tick(); try { run(sc, 1); } catch (e) { thrown = e; } }
    });
    assert.match(String(thrown && thrown.message), msg, `${what}: the frame throws, for the host's panic path`);
    for (const [o, m] of holds) assert.equal(o.material, m, `${what}: no mesh of the refused file had its material swapped`);
    for (const [m, n] of own) assert.equal(n, 1, `${what}: the file's material "${m.name}" freed once`);
    assert.equal(file.closed.n, 1, `${what}: the refused file's bitmap closed`);
    sc.dispose();
    assert.equal(F.live.size, 0, `${what}: nothing left after dispose`);
    assert.equal(file.closed.n, 1, `${what}: and not closed twice`);
  }
});
