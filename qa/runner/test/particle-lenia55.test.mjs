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
  const C = { FRAMEBUFFER_COMPLETE: 36053, ACTIVE_UNIFORMS: 35718, LINK_STATUS: 35714, COMPILE_STATUS: 35713, SAMPLER_2D: 35678, FLOAT: 5126, INT: 5124, BOOL: 35670, FLOAT_VEC2: 35664, FLOAT_VEC3: 35665, FLOAT_VEC4: 35666, FRAMEBUFFER: 36160, READ_FRAMEBUFFER: 36008, DRAW_FRAMEBUFFER: 36009, COLOR_ATTACHMENT0: 36064, COLOR_ATTACHMENT1: 36065 };
  const dead = new Set(), live = new Set(), buf = { w: 192, h: 108 }, subUploads = [], counts = { draws: 0, instanced: [] };
  // Where each write lands (#729 round 1): the bound texture of an upload, the colour texture of the framebuffer a
  // pass draws into or a blit copies into, with its x range.
  const bound = { tex: null, read: null, draw: null, vx: 0, vw: 0 }, attached = new Map(), writes = [];
  let failAtCount = 0, failShaderAt = 0, failLinkAt = 0, id = 0;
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
    bindTexture: (_, o) => { checkLive(o); bound.tex = o; },
    bindFramebuffer: (k, o) => {
      checkLive(o);
      if (k !== C.DRAW_FRAMEBUFFER) bound.read = o;
      if (k !== C.READ_FRAMEBUFFER) bound.draw = o;
    },
    framebufferTexture2D: (_k, at, _tt, tex) => { if (at === C.COLOR_ATTACHMENT0) attached.set(bound.draw, tex); },
    viewport: (x, _y, w) => { bound.vx = x; bound.vw = w; },
    blitFramebuffer: (sx0, _a, sx1, _b, dx0, _c, dx1) => {
      writes.push({ kind: 'blit', tex: attached.get(bound.draw), from: attached.get(bound.read), x0: dx0, x1: dx1 });
    },
    bindVertexArray: o => checkLive(o),
    useProgram: o => checkLive(o),
    texSubImage2D: (_t, _l, xoff, _yoff, w) => {
      subUploads.push({ xoff, w });
      writes.push({ kind: 'upload', tex: bound.tex, x0: xoff, x1: xoff + w });
    },
    drawArrays: () => {
      counts.draws++;
      writes.push({ kind: 'draw', tex: attached.get(bound.draw), x0: bound.vx, x1: bound.vx + bound.vw });
    },
    drawArraysInstanced: (_m, _f, _c, n) => { counts.instanced.push(n); },
    getExtension: name => (floatExt && name === 'EXT_color_buffer_float' ? {} : null),
    getShaderParameter: () => !(failShaderAt && --failShaderAt === 0),
    getShaderInfoLog: () => 'injected shader error',
    getProgramParameter: (_, k) => (k === C.ACTIVE_UNIFORMS ? 0 : !(k === C.LINK_STATUS && failLinkAt && --failLinkAt === 0)),
    getProgramInfoLog: () => 'injected link error',
    checkFramebufferStatus: () => (failAtCount && --failAtCount === 0 ? 0 : C.FRAMEBUFFER_COMPLETE),
  };
  const gl = new Proxy({}, {
    get: (_, k) => (k === 'drawingBufferWidth' ? buf.w : k === 'drawingBufferHeight' ? buf.h : k in fns ? fns[k] : k in C ? C[k] : /^[A-Z0-9_]+$/.test(k) ? 1000 + k.length : () => {}),
  });
  return {
    gl,
    live,
    buf,
    subUploads,
    counts,
    writes,
    failAt: n => { failAtCount = n; },
    failShader: n => { failShaderAt = n; },
    failLink: n => { failLinkAt = n; },
  };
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

  // Partial MRT framebuffer failure during init cleanly frees partial sim targets and falls back to CPU sim
  const f3 = fakeGL({ floatExt: true }), sc3 = mod.createScene();
  f3.failAt(5);
  sc3.init(f3.gl, { width: 160, height: 90 });
  sc3.frame({ t: 0.016, beats: 0.1 });
  assert.equal(sc3.qa.view.gpuSim, false, 'falls back to CPU sim when MRT float FBO is incomplete');
  sc3.dispose();
  assert.equal(f3.live.size, 0, 'dispose frees every GL object after MRT fallback');

  sc.dispose();
  assert.equal(f.live.size, 0, 'dispose frees every GL object on primary instance');
});

test('WebGL2 8-bit fallback without EXT_color_buffer_float runs cleanly, avoids double uploads, and frees everything on dispose', () => {
  const f = fakeGL({ floatExt: false }), sc = mod.createScene();
  sc.init(f.gl, { width: 160, height: 90, seed: 2, figure: 'loose' });
  sc.frame({ t: 0.016, beats: 0.25, kicks: [0.005], beatWeight: 0, energy: { kick: 0.7, bands: { mid: 0.4, presence: 0.5 } } });
  assert.equal(sc.qa.view.floatTargets, false);
  assert.equal(sc.qa.view.gpuSim, false);
  assert.equal(sc.qa.view.figure, 'loose');

  // Stepped frame uploads ptsTex, camTex and offTex once each (no redundant re-upload after stepViewOffsets)
  f.subUploads.length = 0;
  sc.frame({ t: 0.033, beats: 0.50 });
  assert.deepEqual(f.subUploads.map(u => u.w), [M.MAX_N, 1, M.MAX_PIV_TEX]);

  // Unstepped intermediate frame uploads only offTex
  f.subUploads.length = 0;
  sc.frame({ t: 0.038, beats: 0.58 });
  assert.deepEqual(f.subUploads.map(u => u.w), [M.MAX_PIV_TEX]);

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

test('round 1 (#723 items 1 & 8): figure (X) and burst (Z) morph parameters smoothly without jumping, and X steps pinned ?figure=<name>', () => {
  const f = fakeGL({ floatExt: true }), sc = mod.createScene();
  sc.init(f.gl, { width: 192, height: 108, seed: 1 });
  sc.frame({ t: 10.0, beats: 20.0 });
  assert.equal(sc.qa.view.figure, 'small-ring');
  assert.equal(sc.qa.metrics.muK, 3.0);

  // Press X (next figure): target name switches to hard-rep, while muK starts smoothly from 3.0 without jumping to 3.85
  assert.equal(sc.press(2), true);
  sc.frame({ t: 10.01, beats: 20.02 });
  assert.equal(sc.qa.view.figure, 'hard-rep');
  assert.ok(Math.abs(sc.qa.metrics.muK - 3.0) < 0.005, `muK ${sc.qa.metrics.muK} does not jump on X press`);

  // Step forward 4 beats (half-way through 8-beat morph) and then 4.5 more beats (completed)
  for (let i = 1; i <= 40; i++) sc.frame({ t: 10.01 + i * 0.05, beats: 20.02 + i * 0.1 });
  assert.ok(sc.qa.metrics.muK > 3.35 && sc.qa.metrics.muK < 3.50, `mid-morph muK ${sc.qa.metrics.muK}`);
  assert.ok(sc.qa.metrics.morph > 0.4 && sc.qa.metrics.morph < 0.6);
  for (let i = 41; i <= 85; i++) sc.frame({ t: 10.01 + i * 0.05, beats: 20.02 + i * 0.1 });
  assert.equal(sc.qa.metrics.muK, 3.85);
  assert.equal(sc.qa.metrics.morph, 0);

  // Press Z (burst): scatters and starts smooth morph from hard-rep (3.85) toward dense (3.30) without jumping
  assert.equal(sc.press(1), true);
  sc.frame({ t: 14.30, beats: 28.55 });
  assert.equal(sc.qa.view.figure, 'dense');
  assert.ok(Math.abs(sc.qa.metrics.muK - 3.85) < 0.01, `muK ${sc.qa.metrics.muK} does not jump on Z press`);
  sc.dispose();

  // Item 8: pinned ?figure=loose stays pinned across 16-bar boundaries, and X steps smoothly to the next figure
  const fp = fakeGL({ floatExt: true }), scp = mod.createScene();
  scp.init(fp.gl, { width: 192, height: 108, seed: 1, figure: 'loose' });
  scp.frame({ t: 0.0, beats: 0.0 });
  assert.equal(scp.qa.view.figure, 'loose');
  scp.frame({ t: 0.05, beats: 80.0 });
  assert.equal(scp.qa.view.figure, 'loose', 'pinned figure holds across section boundaries');
  assert.equal(scp.press(2), true);
  scp.frame({ t: 0.06, beats: 80.02 });
  assert.equal(scp.qa.view.figure, 'small-ring', 'X advances pinned figure to next figure');
  assert.ok(Math.abs(scp.qa.metrics.muK - 3.85) < 0.01, 'pinned X morph starts smoothly from loose muK 3.85');
  scp.dispose();
  assert.equal(fp.live.size, 0);
});

test('round 1 (#723 item 3): failed shader compile or link on the last program in init frees all earlier programs', () => {
  // 10 programs x 2 shaders = 20 shader compiles; fail shader #20 (fragment shader of final program #10)
  const f1 = fakeGL({ floatExt: true }), sc1 = mod.createScene();
  f1.failShader(20);
  assert.throws(() => sc1.init(f1.gl, { width: 160, height: 90 }), /final shader/);
  assert.equal(f1.live.size, 0, 'all 9 previously linked programs and shaders freed when 10th shader fails');

  // Fail link #10 (final program #10)
  const f2 = fakeGL({ floatExt: true }), sc2 = mod.createScene();
  f2.failLink(10);
  assert.throws(() => sc2.init(f2.gl, { width: 160, height: 90 }), /final link/);
  assert.equal(f2.live.size, 0, 'all 9 previously linked programs freed when 10th link fails');
});

test('round 1 (#723 item 4): moving the rosettes knob mid-set keeps the central rosette untouched and avoids full-cloud warm-up', () => {
  const f = fakeGL({ floatExt: true }), sc = mod.createScene();
  sc.init(f.gl, { width: 192, height: 108, seed: 2 });
  sc.frame({ t: 0.016, beats: 0.1, controls: { rosettes: 0.5 } }); // initial warm: 4 satellites (N=456)
  const stepsAfterInit = sc.qa.metrics.simSteps;
  f.subUploads.length = 0;

  // Turn rosettes down 4 -> 2: zero uploads, zero warm-up steps
  sc.frame({ t: 0.033, beats: 0.2, controls: { rosettes: 0.25 } });
  assert.equal(sc.qa.view.rosettes, 3);
  assert.equal(sc.qa.view.N, 328);
  assert.equal(f.subUploads.length, 0, 'decreasing satellites re-uploads nothing');
  assert.ok(sc.qa.metrics.simSteps - stepsAfterInit <= 15, 'no 240-step re-warm ran');

  // Turn rosettes up 2 -> 4 -> 6: uploads only touch satellite slots (xoff >= CENTER_N = 200), never the centre.
  // Added satellites are drawn once their warm, spread over frames (#729), is done.
  let t = 0.050;
  for (let i = 0; i < M.satWarmFrames(); i++, t += 1 / 60) sc.frame({ t, beats: t * 2, controls: { rosettes: 0.5 } });
  assert.equal(sc.qa.view.rosettes, 5);
  assert.ok(f.subUploads.length > 0 && f.subUploads.every(u => u.xoff === 328 && u.w === 128), '2->4 splices only slots 2..3');
  f.subUploads.length = 0;

  for (let i = 0; i < M.satWarmFrames(); i++, t += 1 / 60) sc.frame({ t, beats: t * 2, controls: { rosettes: 1.0 } });
  assert.equal(sc.qa.view.rosettes, 7);
  assert.ok(f.subUploads.length > 0 && f.subUploads.every(u => u.xoff >= M.CENTER_N), '4->6 never touches central rosette 0..199');
  sc.dispose();
});

test('round 1 (#723 item 6): stir maps accurately over turning satellites and shifted camera across a 16-bar turn', () => {
  const P = M.FIGURES['small-ring'];
  const cloud = M.createCpuCloud(4, 1);
  for (let k = 0; k < 120; k++) M.stepCpuCloud(cloud, P.dt, P);
  M.computeConsensusPivots(cloud.data, cloud.N, P.muK, cloud.pivots);
  // Shift camera off-origin and rotate view halfway through a 16-bar turn (ang = pi)
  cloud.cam.x = 2.4;
  cloud.cam.y = -1.6;
  cloud.cam.half = 15.2;
  const aspect = 16 / 9, ang = Math.PI;
  assert.equal('screenToWorld' in M, false, 'unused screenToWorld removed');

  const satIdx = M.CENTER_N;
  const wx0 = cloud.data[satIdx * 4], wy0 = cloud.data[satIdx * 4 + 1];
  const pivX = cloud.pivots[satIdx * 4], pivY = cloud.pivots[satIdx * 4 + 1];
  const vpBefore = M.rosetteViewPos(wx0, wy0, pivX, pivY, cloud.cam.x, cloud.cam.y, ang);
  const nx = vpBefore[0] / cloud.cam.half, ny = vpBefore[1] / cloud.cam.half;
  void aspect;

  // rosetteViewDeltaToWorld inverts any view-space displacement back into world space at every turn angle
  const dw = M.rosetteViewDeltaToWorld(1.75, -0.6, ang);
  const vpMoved = M.rosetteViewPos(wx0 + dw[0], wy0 + dw[1], pivX, pivY, cloud.cam.x, cloud.cam.y, ang);
  assert.ok(Math.hypot((vpMoved[0] - vpBefore[0]) - 1.75, (vpMoved[1] - vpBefore[1]) - (-0.6)) < 1e-6);

  // Dragging right (+dnx > 0, dny = 0) moves the satellite bead right in drawn view space even at ang = pi
  const noForces = { ...P, wK: 0, rep: 0 };
  M.stepCpuCloud(cloud, 0.0, noForces, {
    confine: false,
    viewAngle: ang,
    stir: { nx, ny, nr: 0.24, active: 1, dnx: 0.12, dny: 0 },
  });
  const vpAfter = M.rosetteViewPos(cloud.data[satIdx * 4], cloud.data[satIdx * 4 + 1], pivX, pivY, cloud.cam.x, cloud.cam.y, ang);
  assert.ok(vpAfter[0] - vpBefore[0] > 1.5, `satellite bead moved right on screen (${vpBefore[0]} -> ${vpAfter[0]})`);
  assert.ok(Math.abs(vpAfter[1] - vpBefore[1]) < 1e-4, 'vertical screen position stayed aligned with horizontal drag');
});

test('round 1 (#723 item 2): open=1 keeps steady stageHalfHeight camera breathing room across subsequent frames', () => {
  const f = fakeGL({ floatExt: true }), sc = mod.createScene();
  sc.init(f.gl, { width: 192, height: 108, seed: 1 });
  sc.frame({ t: 0.0, beats: 0.0, controls: { open: 1.0, rosettes: 0.5, zoom: 0.5 } });
  const h0 = sc.qa.metrics.stageHalf;
  assert.ok(Math.abs(h0 - 16.324) < 1e-3, `initial open=1 stageHalf ${h0} includes repScale breathing room`);
  for (let i = 1; i <= 90; i++) {
    sc.frame({ t: i / 60, beats: i / 30, controls: { open: 1.0, rosettes: 0.5, zoom: 0.5 } });
  }
  assert.equal(sc.qa.metrics.stageHalf, h0, 'open=1 stageHalf stays rock-steady instead of shrinking to 15.2');
  sc.dispose();
});

test('round 1 (#723 item 5): rosettes that drift close and join coalesce onto one consensus axle and turn together as one', () => {
  for (const name of ['SPLAT_VS', 'FAR_FS', 'BEAD_VS']) {
    assert.doesNotMatch(mod.SHADERS[name], /ANCHORS[46]/, `${name} has zero fixed-index anchor rotation`);
  }
  const P = M.FIGURES['small-ring'];
  const cloud = M.createCpuCloud(4, 1);
  for (let k = 0; k < 240; k++) M.stepCpuCloud(cloud, P.dt, P);

  // Push satellite 0 (200..263) and satellite 2 (328..391) together until they join into one left-wing rosette
  for (let i = 200; i < 264; i++) cloud.data[i * 4 + 1] -= 5.8;
  for (let i = 328; i < 392; i++) cloud.data[i * 4 + 1] += 5.8;
  for (let k = 0; k < 80; k++) M.stepCpuCloud(cloud, P.dt, P);
  M.computeConsensusPivots(cloud.data, cloud.N, P.muK, cloud.pivots);

  const joined = [];
  for (let i = 200; i < 264; i++) joined.push(i);
  for (let i = 328; i < 392; i++) joined.push(i);
  let mx = 0, my = 0;
  for (const i of joined) { mx += cloud.pivots[i * 4]; my += cloud.pivots[i * 4 + 1]; }
  mx /= joined.length; my /= joined.length;
  let maxSpread = 0;
  for (const i of joined) maxSpread = Math.max(maxSpread, Math.hypot(cloud.pivots[i * 4] - mx, cloud.pivots[i * 4 + 1] - my));
  assert.ok(maxSpread < 0.01, `all 128 beads of joined rosette share one pivot within ${maxSpread} units`);

  // Verify pairwise distances between beads from sat0 and sat2 stay rigid under a 180-degree (ang = pi) turn
  const a = 210, b = 340;
  const worldDist = Math.hypot(cloud.data[a * 4] - cloud.data[b * 4], cloud.data[a * 4 + 1] - cloud.data[b * 4 + 1]);
  const va = M.rosetteViewPos(cloud.data[a * 4], cloud.data[a * 4 + 1], cloud.pivots[a * 4], cloud.pivots[a * 4 + 1], 0, 0, Math.PI);
  const vb = M.rosetteViewPos(cloud.data[b * 4], cloud.data[b * 4 + 1], cloud.pivots[b * 4], cloud.pivots[b * 4 + 1], 0, 0, Math.PI);
  const viewDist = Math.hypot(va[0] - vb[0], va[1] - vb[1]);
  assert.ok(Math.abs(viewDist - worldDist) < 1e-3, `joined beads keep rigid distance (${worldDist} vs ${viewDist}) at 180 deg turn`);
});

test('round 1 (#723 item 7): kick repulsion wave starts physically in the rosette heart and runs outward ring by ring', () => {
  const P = M.FIGURES['small-ring'];
  const kicked = M.createCpuCloud(0, 1);
  for (let k = 0; k < 360; k++) M.stepCpuCloud(kicked, P.dt, P);
  M.computeConsensusPivots(kicked.data, kicked.N, P.muK, kicked.pivots);
  const pivX = kicked.pivots[0], pivY = kicked.pivots[1];
  const initR = new Float64Array(kicked.N);
  for (let i = 0; i < kicked.N; i++) initR[i] = Math.hypot(kicked.data[i * 4] - pivX, kicked.data[i * 4 + 1] - pivY);

  const unkicked = { ...kicked, data: new Float32Array(kicked.data), pivots: new Float32Array(kicked.pivots) };

  const stepBoth = (age) => {
    const kick = M.kickEnv([age]);
    const kickRadius = M.kickWaveRadius(age);
    for (let s = 0; s < P.steps; s++) {
      M.stepCpuCloud(kicked, P.dt, P, { kick, kickRadius });
      M.stepCpuCloud(unkicked, P.dt, P, { kick: 0, kickRadius });
    }
    let inExp = 0, inN = 0, outExp = 0, outN = 0;
    for (let i = 0; i < kicked.N; i++) {
      const rK = Math.hypot(kicked.data[i * 4] - pivX, kicked.data[i * 4 + 1] - pivY);
      const rU = Math.hypot(unkicked.data[i * 4] - pivX, unkicked.data[i * 4 + 1] - pivY);
      if (initR[i] < 3.6) { inExp += rK - rU; inN++; }
      else if (initR[i] > 6.2) { outExp += rK - rU; outN++; }
    }
    return { inner: inExp / Math.max(1, inN), outer: outExp / Math.max(1, outN) };
  };

  const f0 = stepBoth(0.01);
  assert.ok(f0.inner > 0.03 && f0.inner > Math.abs(f0.outer) * 10, `frame 0 starts in heart: inner=${f0.inner}, outer=${f0.outer}`);

  let peakInner = f0.inner, peakOuter = f0.outer, outerAt16 = 0, innerAt54 = 0, outerAt54 = 0;
  for (let f = 1; f <= 54; f++) {
    const cur = stepBoth(f / 60);
    if (cur.inner > peakInner) peakInner = cur.inner;
    if (cur.outer > peakOuter) peakOuter = cur.outer;
    if (f === 16) outerAt16 = cur.outer;
    if (f === 54) { innerAt54 = cur.inner; outerAt54 = cur.outer; }
  }
  assert.ok(outerAt16 > Math.abs(f0.outer) * 10 && outerAt16 > 0.04, `wave reaches outer crown later: f0=${f0.outer} -> f16=${outerAt16}`);
  assert.ok(innerAt54 < peakInner * 0.55, `inner ring steps back after wave passes: peak=${peakInner} -> f54=${innerAt54}`);
  assert.ok(outerAt54 < peakOuter * 0.25, `outer crown steps back after wave passes: peak=${peakOuter} -> f54=${outerAt54}`);
});

test('round 2 item 3 + review 3 item 3 (#723): GPU-path 4<->5 satellite layout change runs zero CPU warm loop, and the sim keeps wall-clock speed at any display rate', () => {
  const f = fakeGL({ floatExt: true }), sc = mod.createScene();
  sc.init(f.gl, { width: 192, height: 108, seed: 1 });
  sc.frame({ t: 0.0, beats: 0.0, controls: { rosettes: 0.5 } });

  // Item 3: 4 -> 5 layout crossing warms newly seeded satellites via GPU SIM_FS draws rather than blocking JS for 20-38 ms
  const t0 = performance.now();
  sc.frame({ t: 0.017, beats: 0.05, controls: { rosettes: 0.75 } }); // satCount 4 -> 5
  const elapsedMs = performance.now() - t0;
  for (let i = 1; i < M.satWarmFrames(); i++) sc.frame({ t: 0.017 + i / 60, beats: 0.05 + i / 30, controls: { rosettes: 0.75 } });
  assert.equal(sc.qa.view.rosettes, 6);
  assert.ok(elapsedMs < 8, `GPU-path 4->5 crossing took ${elapsedMs.toFixed(2)} ms in JS (< 8 ms)`);

  // Review 3: the sim keeps wall-clock speed at 60, 57.9, 50 and 40 Hz (ticks of P.steps substeps, at most 3 a frame)
  const subPerTick = M.FIGURES['small-ring'].steps;
  let nowT = 0.017 + (M.satWarmFrames() - 1) / 60;
  for (const dt of [1 / 60, 0.01727, 0.02, 0.025]) {
    const before = sc.qa.metrics.simSteps;
    for (let i = 1; i <= 120; i++) {
      nowT += dt;
      const s0 = sc.qa.metrics.simSteps;
      sc.frame({ t: nowT, beats: nowT * 2, controls: { rosettes: 0.5 } });
      assert.ok(sc.qa.metrics.simSteps - s0 <= 3 * subPerTick, `dt ${dt}: frame ${i} ran more than 3 ticks`);
    }
    const ticks = (sc.qa.metrics.simSteps - before) / subPerTick, want = (120 * dt) / M.STEP_DT;
    assert.ok(Math.abs(ticks - want) <= 1.5, `dt ${dt}: ${ticks} ticks over 120 frames, wall clock wants ${want.toFixed(1)}`);
  }
  sc.dispose();
});

test('round 2 (#723 items 1 & 2): incremental view-offset slew with 4 s relaxation keeps steady turn exact, bar-8 burst step ~2.0, and join slide <0.05/frame', () => {
  const P = M.FIGURES['small-ring'];
  const dt = M.STEP_DT;
  const dAng = M.spokeTurnDelta(2 / 60, 4, 1); // 120 bpm, 1 spoke per 4-beat bar

  // 1) Steady turn unchanged: across a full 16-bar turn around stationary pivots, incremental view offsets match rosetteViewPos
  const steady = M.createCpuCloud(4, 1);
  for (let k = 0; k < 240; k++) M.stepCpuCloud(steady, P.dt, P);
  M.computeConsensusPivots(steady.data, steady.N, P.muK, steady.pivots);
  M.initViewOffsets(steady.pivots, steady.N, 0, steady.viewOffsets);
  let ang = 0;
  for (let f = 0; f < 16 * 120; f++) {
    const nextAng = (ang + dAng) % (2 * Math.PI);
    M.stepViewOffsets(steady.viewOffsets, steady.pivots, steady.N, ang, nextAng, dt);
    ang = nextAng;
  }
  let maxSteadyDiff = 0;
  for (let i = 0; i < steady.N; i++) {
    const exact = M.rosetteViewPos(steady.data[i * 4], steady.data[i * 4 + 1], steady.pivots[i * 4], steady.pivots[i * 4 + 1], 0, 0, ang);
    const slewed = M.rosetteViewPosFromOffset(steady.data[i * 4], steady.data[i * 4 + 1], steady.viewOffsets[i * 4], steady.viewOffsets[i * 4 + 1], 0, 0, ang);
    maxSteadyDiff = Math.max(maxSteadyDiff, Math.hypot(exact[0] - slewed[0], exact[1] - slewed[1]));
  }
  assert.ok(maxSteadyDiff < 1e-5, `steady 16-bar turn stays exact within ${maxSteadyDiff}`);

  // 2) Item 1 — burst (Z) near bar 8 (ang = pi): largest drawn step is ~2.0 units (matching bar 0), never 8-23 units
  const measureSceneBurstMaxStep = framesBeforeBurst => {
    let lastPts = null, lastOff = null, lastCam = null;
    const base = fakeGL({ floatExt: false });
    const origSub = base.gl.texSubImage2D;
    const gl = new Proxy(base.gl, {
      get(target, k) {
        if (k === 'texSubImage2D') {
          return (tgt, lvl, xoff, yoff, w, h, fmt, typ, data) => {
            origSub(tgt, lvl, xoff, yoff, w, h, fmt, typ, data);
            if (w === M.MAX_N) lastPts = new Float32Array(data);
            else if (w === M.MAX_PIV_TEX && data) lastOff = new Float32Array(data);
            else if (w === 1 && data) lastCam = new Float32Array(data);
          };
        }
        return target[k];
      },
    });
    const sc = mod.createScene();
    sc.init(gl, { width: 192, height: 108, seed: 1 });
    let curAng = 0;
    for (let f = 0; f < framesBeforeBurst; f++) {
      sc.frame({ t: f / 60, beats: (f * 2) / 60 });
      curAng = (sc.qa.view.cameraBeats / 4) * (2 * Math.PI / M.SPOKES);
    }
    const readDrawn = a => {
      const N = sc.qa.view.N, cx = lastCam[0], cy = lastCam[1], out = [];
      for (let i = 0; i < N; i++) {
        const pair = i >> 1, ox = lastOff[pair * 4 + (i & 1) * 2], oy = lastOff[pair * 4 + (i & 1) * 2 + 1];
        out.push(M.rosetteViewPosFromOffset(lastPts[i * 4], lastPts[i * 4 + 1], ox, oy, cx, cy, a));
      }
      return out;
    };
    let prev = readDrawn(curAng);
    sc.press(1); // Z: burst & reform
    let worstStep = 0;
    for (let f = 0; f < 60; f++) {
      const idx = framesBeforeBurst + f;
      sc.frame({ t: idx / 60, beats: (idx * 2) / 60 });
      curAng = (sc.qa.view.cameraBeats / 4) * (2 * Math.PI / M.SPOKES);
      const cur = readDrawn(curAng);
      for (let i = 0; i < cur.length; i++) {
        worstStep = Math.max(worstStep, Math.hypot(cur[i][0] - prev[i][0], cur[i][1] - prev[i][1]));
      }
      prev = cur;
    }
    sc.dispose();
    return worstStep;
  };
  const burstBar0 = measureSceneBurstMaxStep(10);
  const burstBar8 = measureSceneBurstMaxStep(960); // bar 8 @ 120 bpm -> ang ~ pi
  assert.ok(burstBar8 > 1.7 && burstBar8 < 2.35, `bar-8 burst largest drawn step is ~2.0 (got ${burstBar8.toFixed(3)})`);
  assert.ok(Math.abs(burstBar8 - burstBar0) < 0.15, `bar-8 burst step (${burstBar8.toFixed(3)}) matches bar-0 (${burstBar0.toFixed(3)})`);

  // 3) Item 2 — join slide near bar 8 (ang = pi): two copies of satellite 0 narrowing 12.5 -> 9.5 units
  //    moves the shared pivot ~5.3 units, while per-frame screen slide stays < 0.05 units/frame
  let sx = 0, sy = 0;
  for (let i = 200; i < 264; i++) { sx += steady.data[i * 4]; sy += steady.data[i * 4 + 1]; }
  sx /= 64; sy /= 64;
  const two = new Float32Array(M.MAX_N * 4), piv = new Float32Array(M.MAX_N * 4), off = new Float32Array(M.MAX_N * 4);
  const setSep = sep => {
    for (let k = 0; k < 64; k++) {
      const rx = steady.data[(200 + k) * 4] - sx, ry = steady.data[(200 + k) * 4 + 1] - sy;
      two[k * 4] = -19.5 + rx; two[k * 4 + 1] = sep / 2 + ry;
      two[(64 + k) * 4] = -19.5 + rx; two[(64 + k) * 4 + 1] = -sep / 2 + ry;
    }
  };
  setSep(12.5);
  M.computeConsensusPivots(two, 128, P.muK, piv);
  const startPivY = piv[1];
  let joinAng = Math.PI - 30 * dAng;
  M.initViewOffsets(piv, 128, joinAng, off);
  const medCenterView = a => {
    let vx = 0, vy = 0;
    for (let i = 0; i < 64; i++) {
      const v = M.rosetteViewPosFromOffset(two[i * 4], two[i * 4 + 1], off[i * 4], off[i * 4 + 1], 0, 0, a);
      vx += v[0]; vy += v[1];
    }
    return [vx / 64, vy / 64];
  };
  let prevCenter = medCenterView(joinAng), prevWorldY = 12.5 / 2;
  let maxPivotSlidePerFrame = 0, maxScreenMovePerFrame = 0;
  const JOIN_FRAMES = 60;
  for (let f = 1; f <= JOIN_FRAMES; f++) {
    const sep = 12.5 - 3.0 * (f / JOIN_FRAMES);
    const dWorldY = sep / 2 - prevWorldY;
    prevWorldY = sep / 2;
    setSep(sep);
    M.computeConsensusPivots(two, 128, P.muK, piv);
    const nextAng = joinAng + dAng;
    M.stepViewOffsets(off, piv, 128, joinAng, nextAng, dt);
    const curCenter = medCenterView(nextAng);
    const physWalk = M.rosetteViewDeltaToWorld(0, dWorldY, -nextAng); // R(+nextAng) * (0, dWorldY)
    const pivotSlide = Math.hypot((curCenter[0] - prevCenter[0]) - physWalk[0], (curCenter[1] - prevCenter[1]) - physWalk[1]);
    const screenMove = Math.hypot(curCenter[0] - prevCenter[0], curCenter[1] - prevCenter[1]);
    maxPivotSlidePerFrame = Math.max(maxPivotSlidePerFrame, pivotSlide);
    maxScreenMovePerFrame = Math.max(maxScreenMovePerFrame, screenMove);
    prevCenter = curCenter;
    joinAng = nextAng;
  }
  const pivotShift = Math.abs(startPivY - piv[1]);
  assert.ok(pivotShift > 5.0, `consensus pivot moved ${pivotShift.toFixed(2)} units (> 5.0) across coalescence`);
  assert.ok(maxPivotSlidePerFrame < 0.05, `join pivot slide ${maxPivotSlidePerFrame.toFixed(4)}/frame stays < 0.05`);
  assert.ok(maxScreenMovePerFrame < 0.05, `join total medallion screen move ${maxScreenMovePerFrame.toFixed(4)}/frame stays < 0.05`);
});

test('#729: a rosettes crossing warms its new satellites over frames, at most SAT_WARM_PER_FRAME passes a frame, and draws them only once warmed', () => {
  const f = fakeGL({ floatExt: true }), sc = mod.createScene();
  sc.init(f.gl, { width: 192, height: 108, seed: 1 });
  let t = 0;
  const step = r => {
    f.counts.draws = 0;
    f.counts.instanced.length = 0;
    sc.frame({ t, beats: t * 2, controls: { rosettes: r } });
    t += 1 / 60;
    return { draws: f.counts.draws, inst: [...f.counts.instanced] };
  };
  // The live cloud's two bead textures: the two that the first frame's seed uploads whole (MAX_N wide, from x 0).
  step(0.5);
  const livePts = new Set(f.writes.filter(w => w.kind === 'upload' && w.x0 === 0 && w.x1 === M.MAX_N).map(w => w.tex));
  assert.equal(livePts.size, 2, 'init seeds the two live bead textures');
  for (let i = 0; i < 30; i++) step(0.5);
  // A steady frame's full-screen passes, sim ticks included (1 tick of P.steps substeps a frame at 60 Hz, 2 at most).
  const base = Math.max(...Array.from({ length: 12 }, () => step(0.5).draws));
  // The warm's passes and the splice's PIVOT_ITERS pivot passes are all a crossing frame may add.
  const bound = base + M.SAT_WARM_PER_FRAME + M.PIVOT_ITERS;
  assert.equal(M.satWarmFrames(), Math.ceil(M.SAT_WARM_STEPS / M.SAT_WARM_PER_FRAME));

  const cross = (from, to, nFrom, nTo) => {
    for (let i = 0; i < 30; i++) step(from);
    assert.equal(sc.qa.view.N, nFrom, `${nFrom}: settled before the crossing`);
    let frames = 0, most = 0;
    for (;;) {
      f.writes.length = 0;
      const r = step(to);
      const satSlots = w => w.x1 > M.CENTER_N;
      const intoLive = f.writes.filter(w => livePts.has(w.tex) && w.kind !== 'draw');
      // Warm passes: the narrow sim draws over satellite slots only; they must never land in the live cloud.
      const warmDraws = f.writes.filter(w => w.kind === 'draw' && w.x0 >= M.CENTER_N && w.x1 - w.x0 < M.MAX_N && (w.x1 - w.x0) % M.SAT_N === 0);
      assert.ok(warmDraws.every(w => !livePts.has(w.tex)), `${nFrom}->${nTo}: frame ${frames + 1}: a warm pass drew into the live cloud`);
      assert.equal(warmDraws.length, M.SAT_WARM_PER_FRAME, `${nFrom}->${nTo}: frame ${frames + 1} runs ${M.SAT_WARM_PER_FRAME} warm passes`);
      frames++;
      most = Math.max(most, r.draws);
      if (sc.qa.view.N === nTo) {
        assert.ok(r.inst.length > 0 && r.inst.every(n => n === nTo), `${nFrom}->${nTo}: drawn with the new beads from the splice frame`);
        assert.ok(intoLive.length === 2 && intoLive.every(w => w.kind === 'blit' && !livePts.has(w.from) && satSlots(w)),
          `${nFrom}->${nTo}: the splice copies the warmed satellites into both live textures, from the warm one`);
        break;
      }
      assert.deepEqual(intoLive.filter(satSlots), [], `${nFrom}->${nTo}: frame ${frames}: nothing reaches the live cloud's satellite slots before the warm ends`);
      assert.ok(r.inst.length > 0 && r.inst.every(n => n === nFrom), `${nFrom}->${nTo}: frame ${frames} draws only the ${nFrom} warmed beads`);
      assert.ok(frames < 40, `${nFrom}->${nTo}: the new satellites never came`);
    }
    assert.ok(most <= bound, `${nFrom}->${nTo}: a frame drew ${most} passes, a steady frame ${base} (at most ${bound}: ${M.SAT_WARM_PER_FRAME} warm passes a frame)`);
    assert.equal(frames, M.satWarmFrames(), `${nFrom}->${nTo}: the new satellites are drawn on the frame their ${M.SAT_WARM_STEPS} warm passes end`);
  };
  cross(0.5, 0.75, 456, 520);  // 4 -> 5: the 5..6 layout, all five seeded and warmed
  cross(0.75, 0.5, 520, 456);  // 5 -> 4: back to the 1..4 layout
  cross(0.75, 1.0, 520, 584);  // 5 -> 6: one satellite added
  cross(0.0, 0.25, 200, 328);  // 0 -> 2

  // Fewer satellites within a layout change at once, with no warm pass.
  for (let i = 0; i < 30; i++) step(0.5);
  const down = step(0.25);
  assert.equal(sc.qa.view.N, 328);
  assert.ok(down.draws <= base + M.PIVOT_ITERS, 'a 4 -> 2 change runs no warm pass');

  // The knob moved on during a warm: the warm starts again for the new count; moved back, it is dropped.
  for (let i = 0; i < 30; i++) step(0.5);
  for (let i = 0; i < 3; i++) step(0.75);
  assert.equal(sc.qa.view.N, 456, 'a 4 -> 5 warm under way draws the four');
  let frames = 0;
  while (sc.qa.view.N !== 584 && frames < 40) { step(1.0); frames++; }
  assert.equal(frames, M.satWarmFrames(), 'turned on to 6 mid-warm: a full warm for 6 from then');
  for (let i = 0; i < 30; i++) step(0.5);
  for (let i = 0; i < 3; i++) step(0.75);
  for (let i = 0; i < 5; i++) {
    const r = step(0.5);
    assert.equal(sc.qa.view.N, 456);
    assert.ok(r.draws <= base, 'turned back mid-warm: the warm is dropped');
  }
  // Turned down below where it was mid-warm (4 -> 5, then 2): the two kept satellites at once, the warm dropped.
  for (let i = 0; i < 3; i++) step(0.75);
  const down2 = step(0.25);
  assert.equal(sc.qa.view.N, 328, '4 -> 5 mid-warm, then 2: two satellites at once');
  assert.ok(down2.draws <= base + M.PIVOT_ITERS, 'and no warm pass');
  for (let i = 0; i < 5; i++) assert.ok(step(0.25).draws <= base, 'the dropped warm runs no more passes');
  // Disposed mid-warm: every GL object freed, the warm texture included, and a new init starts clean.
  for (let i = 0; i < 30; i++) step(0.5);
  for (let i = 0; i < 3; i++) step(0.75);
  assert.equal(sc.qa.view.N, 456, 'a warm is under way');
  sc.dispose();
  assert.equal(f.live.size, 0, 'dispose mid-warm frees everything');
  sc.init(f.gl, { width: 192, height: 108, seed: 1 });
  step(0.75);
  assert.equal(sc.qa.view.N, 520, 'after a new init the knob\'s count is seeded and warmed whole, no warm left over');
  sc.dispose();
  assert.equal(f.live.size, 0, 'dispose frees the warm targets too');
});
