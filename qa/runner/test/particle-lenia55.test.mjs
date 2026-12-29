// 55 Particle Lenia ("Living Rosette"): pure maths, physics gradients, 16-bar figure morph, multi-rosette seeding,
// shader safety, host contract, WebGL2 lifecycle and QA validation.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as M from '../../../experiments/55-particle-lenia-math.mjs';
import * as mod from '../../../experiments/55-particle-lenia.mjs';
import { checkAdapter } from '../../../experiments/host/adapters.js';
import { checkControls } from '../../../experiments/host/map.js';
import { gesturesOf } from '../../../experiments/host/gestures.js';
import { loadFile } from '../experiment.mjs';
import { classify } from '../test-set.mjs';

const require = createRequire(import.meta.url);
const SetLib = require('../../../experiments/set.js');
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('host adapter, controls, gestures and intensityOf pass house contract checks', () => {
  assert.equal(checkAdapter(mod.HOST), null);
  assert.equal(checkControls(mod.CONTROLS), null);
  assert.deepEqual(gesturesOf(mod), [{ name: 'stir', label: 'stir the beads' }]);
  assert.equal(mod.intensityOf(0), 0.6);
  assert.equal(mod.intensityOf(0.5), 1.0);
  assert.ok(Math.abs(mod.intensityOf(1) - 1.4) < 1e-12);
  assert.doesNotThrow(() => mod.HOST.hud({}, {}));
  assert.doesNotThrow(() => mod.HOST.hud(undefined, undefined));
});

test('no Math.random or wall-clock Date.now in 55-particle-lenia modules', () => {
  for (const rel of ['experiments/55-particle-lenia-math.mjs', 'experiments/55-particle-lenia.mjs']) {
    const src = fs.readFileSync(path.join(REPO, rel), 'utf8');
    assert.doesNotMatch(src, /Math\.random\s*\(/, `${rel} must be seeded`);
    assert.doesNotMatch(src, /Date\.now\s*\(/, `${rel} must read clock time`);
  }
});

test('shaders follow GLSL portability rules: no sin() hash, no reversed numeric smoothstep, guarded pow()', () => {
  for (const [name, src] of Object.entries(mod.SHADERS)) {
    assert.doesNotMatch(src, /43758\.5453/, `${name}: no sin hash`);
    for (const m of src.matchAll(/smoothstep\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,/g)) {
      const a = Number(m[1]), b = Number(m[2]);
      assert.ok(a < b, `${name}: smoothstep(${a}, ${b}, ...) must have a < b`);
    }
    for (const m of src.matchAll(/pow\(\s*([^,]+),/g)) {
      assert.match(m[1], /max\(/, `${name}: pow(${m[1]}, ...) base must be clamped non-negative with max()`);
    }
  }
});

test('closed-form Particle Lenia gradient matches central finite differences of local energy E_i = R_i - G(U_i)', () => {
  const P = M.FIGURES['small-ring'];
  const cloud = M.createCpuCloud(0, 7);
  cloud.N = 40;
  for (let i = 0; i < cloud.N; i++) {
    cloud.data[i * 4] *= 0.45;
    cloud.data[i * 4 + 1] *= 0.45;
  }
  const snap = new Float32Array(cloud.data);
  const dt = 1e-3, eps = 1e-5;
  M.stepCpuCloud(cloud, dt, P, { confine: false });
  for (let i = 0; i < cloud.N; i++) {
    const x0 = snap[i * 4], y0 = snap[i * 4 + 1];
    const vx = (cloud.data[i * 4] - x0) / dt;
    const vy = (cloud.data[i * 4 + 1] - y0) / dt;
    const exPlus = M.localFieldAt(snap, cloud.N, x0 + eps, y0, P, i).E;
    const exMinus = M.localFieldAt(snap, cloud.N, x0 - eps, y0, P, i).E;
    const eyPlus = M.localFieldAt(snap, cloud.N, x0, y0 + eps, P, i).E;
    const eyMinus = M.localFieldAt(snap, cloud.N, x0, y0 - eps, P, i).E;
    const fdVx = -(exPlus - exMinus) / (2 * eps);
    const fdVy = -(eyPlus - eyMinus) / (2 * eps);
    assert.ok(Math.hypot(vx - fdVx, vy - fdVy) < 2e-3, `particle ${i} analytic -grad E matches finite difference`);
  }
});

test('seeded Living Rosette constellation (1 central + 4 satellite rosettes) self-organises cleanly and deterministically', () => {
  const P = M.FIGURES['small-ring'];
  const a = M.createCpuCloud(4, 1), b = M.createCpuCloud(4, 1), c = M.createCpuCloud(4, 2);
  assert.equal(a.N, 456);
  for (let k = 0; k < M.WARM_STEPS; k++) {
    M.stepCpuCloud(a, P.dt, P);
    M.stepCpuCloud(b, P.dt, P);
  }
  assert.deepEqual(a.data, b.data, 'same seed produces bit-identical particle state');
  assert.notDeepEqual(a.data.slice(0, 16), c.data.slice(0, 16), 'different seeds produce distinct constellations');
  const st = M.measureCpuCloud(a, 1, P.muK, 1);
  assert.ok(st.rms > 2.5 && st.rms < 8.5, `central rosette RMS radius ${st.rms} stays bounded`);
  assert.ok(st.fit > 0.55, `mean growth fitness ${st.fit} confirms formed rosettes`);
  assert.ok(a.data.slice(0, a.N * 4).every(Number.isFinite), 'all bead values stay finite');
});

test('16-bar figure schedule walks smoothly across the four October figures without discontinuities', () => {
  assert.equal(M.figureAtBeats(0, 4).name, 'small-ring');
  assert.equal(M.figureAtBeats(0, 4).morph, 0);
  const midMorph = M.figureAtBeats(64 + 4, 4); // half-way through 8-beat morph at bar 16
  assert.equal(midMorph.name, 'hard-rep');
  assert.ok(midMorph.morph > 0.4 && midMorph.morph < 0.6);
  assert.ok(midMorph.rep > 1.2 && midMorph.rep < 1.6, 'repulsion smoothly interpolates from 1.0 to 1.8');
  assert.equal(M.figureAtBeats(128 + 12, 4).name, 'dense');
  assert.equal(M.figureAtBeats(192 + 12, 4).name, 'loose');
  assert.equal(M.figureAtBeats(20, 4, 0, 'loose').name, 'loose');
});

test('every range mapping is finite across [0, 0.5, 1] and defaults cleanly on undefined / NaN', () => {
  for (const fn of [M.satelliteCountOf, M.paceScale, M.wireScaleOf, M.zoomScaleOf, M.intensityOf]) {
    for (const v of [0, 0.5, 1]) assert.ok(Number.isFinite(fn(v)));
    assert.equal(fn(undefined), fn(0.5));
    assert.equal(fn(NaN), fn(0.5));
  }
  assert.deepEqual(M.openBalance(undefined), M.openBalance(0.5));
  assert.equal(M.openBalance(0.5).repScale, 1);
  assert.equal(M.satelliteCountOf(0), 0);
  assert.equal(M.satelliteCountOf(0.5), 4);
  assert.equal(M.satelliteCountOf(1), 6);
  assert.equal(M.paceScale(0.5), 1);
  assert.equal(M.zoomScaleOf(0.5), 1);
  for (const name of M.FIGURE_NAMES) {
    const f = M.figureOf(name);
    assert.ok(f.muK > 0 && f.sigK > 0 && f.wK > 0 && f.sigG > 0);
  }
});

test('Oklab conversions round-trip Living Rosette palette hex stops cleanly', () => {
  for (const hex of Object.values(M.PALETTE)) {
    const lin = M.hexLinear(hex);
    const back = M.oklabToLinear(M.linearToOklab(lin));
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(lin[i] - back[i]) < 1e-5, `${hex} channel ${i}`);
  }
  const midMix = M.oklabMix(M.hexLinear(M.PALETTE.amber), M.hexLinear(M.PALETTE.turquoise), 0.5);
  assert.ok(midMix.every(v => Number.isFinite(v) && v >= 0));
});

test('beatGain multiplies only into beat terms, caps cleanly, and fades to audio energy in no-beat mode', () => {
  const g0 = M.mixBeatSignals({ g: 0, w: 1, clockKick: 0.9, clockSnare: 0.8, clockHat: 0.7, energy: { kick: 0.6 } });
  assert.deepEqual([g0.kick, g0.snare, g0.hat], [0, 0, 0]);
  const g1 = M.mixBeatSignals({ g: 1, w: 1, clockKick: 0.8, clockSnare: 0.5, clockHat: 0.4, energy: { kick: 0.1 } });
  assert.ok(Math.abs(g1.kick - 0.8) < 1e-9 && Math.abs(g1.snare - 0.5) < 1e-9);
  const g3 = M.mixBeatSignals({ g: 3, w: 1, clockKick: 0.9, clockSnare: 0.9, clockHat: 0.9 });
  assert.equal(g3.kick, M.BEAT.KICK_CAP);
  assert.equal(g3.snare, M.BEAT.SNARE_CAP);
  assert.equal(g3.hat, M.BEAT.HAT_CAP);
  const nobeat = M.mixBeatSignals({ g: 1, w: 0, clockKick: 1.0, energy: { kick: 0.65, snare: 0.3, hat: 0.2 } });
  assert.ok(Math.abs(nobeat.kick - 0.65) < 1e-9);
});

function fakeGL({ floatExt = true } = {}) {
  const C = { FRAMEBUFFER_COMPLETE: 36053, ACTIVE_UNIFORMS: 35718, SAMPLER_2D: 35678, FLOAT: 5126, INT: 5124, BOOL: 35670, FLOAT_VEC2: 35664, FLOAT_VEC3: 35665, FLOAT_VEC4: 35666 };
  const dead = new Set(), live = new Set(), buf = { w: 192, h: 108 };
  let failAtCount = 0, id = 0;
  const make = kind => () => { const o = { kind, id: ++id }; live.add(o); return o; };
  const kill = o => { if (o) { live.delete(o); dead.add(o); } };
  const checkLive = o => { if (o && dead.has(o)) throw new Error(`bound freed ${o.kind} #${o.id}`); };
  const fns = {
    createTexture: make('tex'),
    createFramebuffer: make('fbo'),
    createProgram: make('prog'),
    createShader: make('shd'),
    createVertexArray: make('vao'),
    deleteTexture: kill,
    deleteFramebuffer: kill,
    deleteProgram: kill,
    deleteShader: kill,
    deleteVertexArray: kill,
    bindTexture: (_, o) => checkLive(o),
    bindFramebuffer: (_, o) => checkLive(o),
    bindVertexArray: o => checkLive(o),
    useProgram: o => checkLive(o),
    getExtension: name => (floatExt && name === 'EXT_color_buffer_float' ? {} : null),
    getShaderParameter: () => true,
    getProgramParameter: (_, k) => (k === C.ACTIVE_UNIFORMS ? 0 : true),
    checkFramebufferStatus: () => (failAtCount && --failAtCount === 0 ? 0 : C.FRAMEBUFFER_COMPLETE),
  };
  const gl = new Proxy({}, {
    get: (_, k) => (k === 'drawingBufferWidth' ? buf.w : k === 'drawingBufferHeight' ? buf.h : k in fns ? fns[k] : k in C ? C[k] : /^[A-Z0-9_]+$/.test(k) ? 1000 + k.length : () => {}),
  });
  return { gl, live, buf, failAt: n => { failAtCount = n; } };
}

test('WebGL2 lifecycle: GPU float path, triggers, stir gesture, fallback recovery and clean dispose', () => {
  const f = fakeGL({ floatExt: true }), sc = mod.createScene();
  sc.init(f.gl, { width: 192, height: 108, seed: 3 });
  sc.frame({ t: 0.016, beats: 0.1, kicks: [0.002], snares: [0.001], hats: [0.001], beatWeight: 1 });
  assert.equal(sc.qa.view.floatTargets, true);
  assert.equal(sc.qa.view.gpuSim, true);
  assert.equal(sc.qa.view.rosettes, 5);
  assert.equal(sc.qa.view.N, 456);
  assert.deepEqual(sc.qa.view.render, [144, 81]);
  assert.equal(sc.qa.metrics.beat.g, 1);

  assert.equal(sc.gesture('stir', { phase: 'start', id: 1, x: 0.4, y: 0.5 }), true);
  assert.equal(sc.gesture('stir', { phase: 'move', id: 1, x: 0.6, y: 0.5 }), true);
  sc.frame({ t: 0.033, beats: 0.2 });
  assert.equal(sc.gesture('stir', { phase: 'end', id: 1, x: 0.6, y: 0.5 }), true);
  sc.frame({ t: 0.049, beats: 0.25 });
  assert.equal(sc.qa.metrics.stir.drops, 1);
  assert.equal(sc.qa.metrics.stir.moves, 1);
  assert.equal(sc.qa.metrics.stir.ended, 1);
  assert.equal(sc.qa.metrics.stir.active, 0);

  // Triggers: burst (advances figure + radial scatter), next figure, reseed
  assert.equal(sc.press(1), true);
  sc.frame({ t: 0.066, beats: 0.3 });
  assert.equal(sc.qa.view.figure, 'hard-rep');
  assert.equal(sc.press(2), true);
  sc.frame({ t: 0.083, beats: 0.35 });
  assert.equal(sc.qa.view.figure, 'dense');
  assert.equal(sc.press(3), true);
  sc.frame({ t: 0.100, beats: 0.4 });

  // Partial half-float failure on resize cleanly frees partial targets and falls back to 8-bit
  const f2 = fakeGL({ floatExt: true }), sc2 = mod.createScene();
  sc2.init(f2.gl, { width: 160, height: 90 });
  sc2.frame({ t: 0.016, beats: 0.1 });
  const liveBefore = f2.live.size;
  f2.failAt(4);
  sc2.resize(320, 180);
  assert.equal(f2.live.size, liveBefore, 'partial half-float targets freed when falling back to 8-bit');
  sc2.dispose();
  assert.equal(f2.live.size, 0, 'dispose frees every GL object');

  sc.dispose();
  assert.equal(f.live.size, 0, 'dispose frees every GL object on primary instance');
});

test('WebGL2 8-bit fallback without EXT_color_buffer_float runs cleanly and frees everything on dispose', () => {
  const f = fakeGL({ floatExt: false }), sc = mod.createScene();
  sc.init(f.gl, { width: 160, height: 90, seed: 2, figure: 'loose' });
  sc.frame({ t: 0.016, beats: 0.25, kicks: [0.005], beatWeight: 0, energy: { kick: 0.7, bands: { mid: 0.4, presence: 0.5 } } });
  assert.equal(sc.qa.view.floatTargets, false);
  assert.equal(sc.qa.view.gpuSim, false);
  assert.equal(sc.qa.view.figure, 'loose');
  sc.dispose();
  assert.equal(f.live.size, 0);
});

test('qa/experiments file for 55-particle-lenia validates and qualifies for test-set auto-merge', () => {
  const dir = path.join(REPO, 'qa/experiments');
  const files = fs.readdirSync(dir).filter(n => n.endsWith('.json') && n !== 'example.json');
  const hit = files.find(n => {
    const j = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
    return j && j.id === '55-particle-lenia';
  });
  assert.ok(hit, 'experiment JSON for 55-particle-lenia exists in qa/experiments/');
  const fullPath = path.join(dir, hit);
  const { errors } = loadFile(fullPath);
  assert.deepEqual(errors, [], `${hit} passes experiment.mjs loadFile validation`);

  const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  const mainSet = JSON.parse(fs.readFileSync(path.join(REPO, 'experiments/set.json'), 'utf8'));
  const prNum = 999;
  const prFiles = [
    { status: 'added', path: 'experiments/55-particle-lenia.mjs' },
    { status: 'added', path: 'experiments/55-particle-lenia-math.mjs' },
    { status: 'added', path: 'experiments/stills/55-particle-lenia.jpg' },
    { status: 'added', path: `qa/experiments/${prNum}.json` },
    { status: 'added', path: 'qa/runner/test/particle-lenia55.test.mjs' },
    { status: 'added', path: 'qa/runner/test/particle-lenia55-values.test.mjs' },
  ];
  const modes = new Map(prFiles.map(x => [x.path, '100644']));
  const mainFiles = fs.readdirSync(path.join(REPO, 'experiments'))
    .filter(n => !n.startsWith('55-') && /\.(mjs|html)$/.test(n))
    .map(n => `experiments/${n}`);
  const verdict = classify({
    pr: prNum,
    files: prFiles,
    set: mainSet,
    qaJson: raw,
    validate: s => SetLib.validate(s),
    sizes: new Map(),
    mainFiles,
    modes,
  });
  assert.equal(verdict.ok, true, `test-set classify: ${(verdict.reasons || []).join('; ')}`);
});
