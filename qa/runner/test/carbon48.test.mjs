// 48 · Carousel Cake: unit and contract checks in node (no browser needed):
//   - pure choreography & palette maths (experiments/48-carousel-cake-math.mjs): the 16-bar (64-beat) cycle, seeded
//     determinism, clock jumps/seeks, triggers, g = 0, no-beat mode, silence, knob glide, middle = 0.5 normal look and
//     both ends (0 and 1) of every range control, periodic drip hemline, and comfort caps
//   - three.js r187 lifecycle on a stand-in WebGL2 context: init, full cycle of frames, triggers, resize, renderScale,
//     dispose freeing every GL object three created, a raw WebGL2 scene (35) running on the same context afterwards,
//     half-float fallback to 8-bit, incomplete 8-bit failing loudly and leaving the context clean, an init that throws
//     cleaning up and restoring gl's methods, and stale compileAsync completions dropped after dispose or re-init
//   - house conventions & scene-host contract through bootHost + checkControls
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/48-carousel-cake-math.mjs';
import * as S from '../../../experiments/48-carousel-cake.mjs';
import * as S35 from '../../../experiments/35-strawberry-cake.mjs';
import { createScene, MACROS, TRIGGERS, CONTROLS, DETAIL, HOST, intensityOf } from '../../../experiments/48-carousel-cake.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';
import { checkControls } from '../../../experiments/host/map.js';
import { loadFile } from '../experiment.mjs';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('48-carousel-cake.mjs'), MATH = read('48-carousel-cake-math.mjs');
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const tick = () => new Promise(r => setTimeout(r, 15));

function fakeGL(size = [960, 540], { fbStatus = () => 36053, attrsThrow = false, neverCompiles = false, framebuffers = Infinity } = {}) {
  const live = new Set(), calls = {};
  const canvas = { width: size[0], height: size[1], style: {}, addEventListener() {}, removeEventListener() {} };
  const P = {
    VERSION: 'WebGL 2.0 (stand-in)', SHADING_LANGUAGE_VERSION: 'WebGL GLSL ES 3.00',
    MAX_TEXTURE_IMAGE_UNITS: 16, MAX_VERTEX_TEXTURE_IMAGE_UNITS: 16,
    MAX_TEXTURE_SIZE: 8192, MAX_CUBE_MAP_TEXTURE_SIZE: 8192, MAX_VERTEX_ATTRIBS: 16,
    MAX_VERTEX_UNIFORM_VECTORS: 1024, MAX_VARYING_VECTORS: 30, MAX_FRAGMENT_UNIFORM_VECTORS: 1024,
    MAX_SAMPLES: 4, MAX_COMBINED_TEXTURE_IMAGE_UNITS: 32, SCISSOR_BOX: [0, 0, ...size], VIEWPORT: [0, 0, ...size],
    MAX_3D_TEXTURE_SIZE: 2048, MAX_ARRAY_TEXTURE_LAYERS: 2048,
  };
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
        if (k === 'createFramebuffer' && framebuffers-- <= 0) return null;
        const o = { kind: k.slice(6) }; live.add(o); return o;
      };
      if (k.startsWith('delete')) return o => { if (o) live.delete(o); };
      if (k === 'getParameter') return p => { const name = Object.keys(ids).find(x => ids[x] === p); return name in P ? P[name] : 0; };
      if (k === 'getContextAttributes') return () => {
        if (attrsThrow) throw new Error('stand-in: no attributes');
        return { alpha: false, antialias: false, depth: true, stencil: false, premultipliedAlpha: true };
      };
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

const quiet = async f => {
  const w = console.warn, l = console.log;
  console.warn = () => {}; console.log = () => {};
  try { return await f(); } finally { console.warn = w; console.log = l; }
};

function run(sc, n, { t0 = 0, beats0 = 0, g = 1, w = 1, energy = () => ({ kick: 0, level: 0, bands: {} }), ctl = {}, kicks = true } = {}) {
  for (let f = 0; f < n; f++) {
    const t = t0 + f / 60, beats = beats0 + f / 30, prev = beats0 + (f - 1) / 30;
    const k = f > 0 && Math.floor(beats) > Math.floor(prev) ? [(beats - Math.floor(beats)) * 0.5] : [];
    sc.frame({
      t, beats, bpb: 4, bpm: 120, now: t * 1000,
      kicks: kicks ? k : [], beatWeight: w, energy: energy(f),
      controls: { beatGain: g, lift: 0.5, spin: 0.5, colour: 0.5, intensity: 1, ...ctl },
    });
  }
  return sc.qa.metrics;
}

async function started(size) {
  const F = fakeGL(size), sc = createScene();
  await quiet(async () => {
    sc.init(F.gl, { width: size ? size[0] : 960, height: size ? size[1] : 540, seed: 1 });
    for (let i = 0; i < 40 && !(run(sc, 1).compiled); i++) await tick();
  });
  return { ...F, sc };
}

const clean = (gl, live, what) => {
  assert.equal(live.size, 0, `${what}: left ${[...live].map(o => o.kind).join(', ')}`);
  assert.ok(!Object.prototype.hasOwnProperty.call(gl, 'createTexture') && !Object.prototype.hasOwnProperty.call(gl, 'deleteProgram'),
    `${what}: the context's own methods are back`);
};

// ---------------------------------------------------------------- pure maths & choreography
test('48 choreography: 64-beat cycle visits all 4 acts, levitates smoothly, relays across all 4 beat candles, stays inside comfort caps', () => {
  const st = M.createStepper(); st.reset(1);
  const acts = new Set(), slots = new Set();
  let F;
  for (let f = 0; f <= M.BEATS * 30; f++) {
    const beats = f / 30, k = f > 0 && Math.floor(beats) > Math.floor((f - 1) / 30) ? [0] : [];
    F = st.step({ t: f / 60, beats, bpm: 120, kicks: k, beatWeight: 1, controls: {} });
    acts.add(F.S.act);
    slots.add(F.S.beatSlot);
  }
  assert.deepEqual([...acts].sort(), ['carousel', 'crown', 'levitate', 'waltz']);
  assert.deepEqual([...slots].sort((a, b) => a - b), [0, 1, 2, 3]);
  const m = F.metrics;
  assert.ok(m.kicks >= 63, `kicks ${m.kicks}`);
  assert.ok(m.liftPeak > 0.45 && m.liftPeak <= M.COMFORT.LIFT_MAX, `liftPeak ${m.liftPeak}`);
  assert.ok(m.squashMin >= M.COMFORT.SQUASH_MIN, `squashMin ${m.squashMin}`);
  assert.ok(m.maxMove > 0 && m.maxMove < M.COMFORT.MAX_MOVE, `maxMove ${m.maxMove}`);

  // Within a bar (beat 16.0, 17.0, 18.0, 19.0): each beat plucks its own cardinal crown candle tallest,
  // and on-beat (16.0) vs half-beat (16.5) switches accordion bounce from dip to crest smoothly
  for (let q = 0; q < 4; q++) {
    const onBeat = M.stateAt(16 + q, { open: 0.85, spin: 1 });
    const crownHeights = onBeat.candles.slice(0, 4).map(c => c.height);
    const tallest = crownHeights.indexOf(Math.max(...crownHeights));
    assert.equal(tallest, q, `beat ${q}: crown candle ${q} is tallest (${crownHeights.map(x => x.toFixed(2))})`);
  }
  const bOn = M.stateAt(16.0, { open: 0.85, spin: 1 }), bHalf = M.stateAt(16.5, { open: 0.85, spin: 1 });
  assert.ok(bHalf.tiers[2].y > bOn.tiers[2].y + 0.08, 'half-beat rebounds higher than on-beat compression');
  assert.ok(close(bHalf.tiers[2].tiltX, 0, 1e-6) && close(bHalf.tiers[2].tiltZ, 0, 1e-6), 'half-beat nod passes cleanly through zero');
});

test('48 maths: seeded determinism, periodic drip hemline, clock jump fade-in, triggers, g = 0, no-beat energy, silence', () => {
  // Seeded: identical seed gives identical state and sparks; different seed gives different orientation/sparks/drips
  const runSeed = s => {
    const st = M.createStepper(); st.reset(s);
    return st.step({ t: 4, beats: 18.25, bpm: 120, kicks: [], beatWeight: 1, controls: {} });
  };
  const a1 = runSeed(7), b1 = runSeed(7), a2 = runSeed(8);
  assert.deepEqual(a1.cam, b1.cam);
  assert.deepEqual([...a1.sparks], [...b1.sparks]);
  assert.notDeepEqual(a1.cam, a2.cam);
  assert.notDeepEqual([...a1.sparks], [...a2.sparks]);

  for (let idx = 0; idx < 3; idx++) {
    assert.ok(close(M.dripDrop(idx, 0, 5), M.dripDrop(idx, Math.PI * 2, 5), 1e-12), `tier ${idx} drip hemline is 2*pi periodic`);
    for (let k = 0; k < 32; k++) {
      const d = M.dripDrop(idx, (k / 32) * Math.PI * 2, 5);
      assert.ok(d > 0.02 && d < M.TIERS[idx].h, `tier ${idx} drip ${d} stays on tier wall`);
    }
  }

  // Triggers, g = 0, no-beat energy kicks, silence, and clock jump/seek
  const st = M.createStepper(); st.reset(3);
  const go = (n, o = {}) => {
    let F;
    for (let f = 0; f < n; f++) {
      const b = (o.b0 || 0) + f / 30;
      const k = o.kicks === false ? [] : (f > 0 && Math.floor(b) > Math.floor(b - 1 / 30) ? [0] : []);
      F = st.step({ t: (o.t0 || 0) + f / 60, beats: b, bpm: 120, kicks: k, beatWeight: o.w ?? 1, energy: o.energy ? o.energy(f) : undefined, controls: o.ctl || {} });
    }
    return F;
  };
  go(10);
  const e1 = {}, e2 = {};
  assert.equal(st.press(1, e1), true);
  assert.equal(st.press(2, e2), true);
  assert.equal(st.press(9, {}), false);
  let F = go(15, { t0: 1, b0: 10 });
  assert.equal(F.metrics.chimes, 1); assert.equal(F.metrics.sparks, 1);
  assert.equal(e1.fired, true); assert.equal(e2.fired, true);
  assert.ok(F.sparkAge >= 0 && F.sparkAge < 1);

  // beatGain = 0 zeroes all beat terms (and glides candle relay down toward 0)
  F = go(60, { t0: 3, b0: 12, ctl: { beatGain: 0 } });
  assert.equal(F.rim, 0);
  assert.equal(F.metrics.beat.bounce, 0);
  assert.equal(F.metrics.beat.nod, 0);
  assert.equal(F.metrics.beat.flame, 0);
  assert.ok(F.S.candles.every(c => c.relay < 0.03), 'g = 0 glides candle glow relay down');
  assert.ok(M.stateAt(16, { flameAmp: 0 }).candles.every(c => c.relay === 0), 'flameAmp = 0 has zero candle relay');

  // No-beat mode responds to audio energy kick onsets
  const e0 = F.metrics.kicksFromEnergy;
  F = go(300, { t0: 5, b0: 16, w: 0, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }) });
  assert.ok(F.metrics.kicksFromEnergy - e0 >= 8, `energy kicks: ${F.metrics.kicksFromEnergy - e0}`);

  // Silence in no-beat mode settles calm
  F = go(600, { t0: 20, b0: 30, w: 0, kicks: false });
  assert.ok(F.metrics.act < 0.1 && F.rim < 1e-3);

  // Clock jump (seek forward or backward) resets fadeIn smoothly from black and does not spike maxMove
  const moveBefore = F.metrics.maxMove;
  F = go(2, { t0: 35, b0: 2400 });
  assert.ok(F.fadeIn < 0.25, `seek fades in from black (fadeIn=${F.fadeIn})`);
  F = go(2, { t0: 36, b0: 4 });   // backward jump (Stop / restart)
  assert.ok(F.fadeIn < 0.25, 'backward jump also fades in from black');
  assert.ok(F.metrics.maxMove < M.COMFORT.MAX_MOVE && F.metrics.maxMove >= moveBefore);
});

test('48 controls: 0.5 is the middle normal look, both ends (0 and 1) work and glide smoothly', () => {
  // Middle (0.5) defaults: liftRangeOf is openAt's single mapping
  assert.deepEqual(M.liftRangeOf(0.5), { floor: 0, peak: 1 });
  assert.equal(M.spinRateOf(0.5), 1);
  assert.equal(M.paletteAt(0.5).name, 'midnight');
  assert.equal(intensityOf(0.5), 1);

  // Low (0) and High (1) ends
  assert.deepEqual(M.liftRangeOf(0), { floor: 0, peak: 0 });
  assert.deepEqual(M.liftRangeOf(1), { floor: M.LIFT_OPEN.FLOOR_HI, peak: M.LIFT_OPEN.MAX });
  assert.equal(M.openAt(20, 0), 0, 'lift 0 keeps all tiers stacked even during levitate act');
  assert.ok(M.openAt(4, 1) >= M.LIFT_OPEN.FLOOR_HI && M.openAt(26, 1) > 1.32, 'lift 1 holds high exploded orrery');
  assert.equal(M.spinRateOf(0), 0);
  assert.equal(M.spinRateOf(1), M.SPIN_K.MAX);
  assert.equal(M.paletteAt(0).name, 'moonlit');
  assert.equal(M.paletteAt(1).name, 'ember');
  assert.ok(close(intensityOf(0), 0.65) && close(intensityOf(1), 1.35));

  // Rapid knob step glides without breaking maxMove comfort cap
  const st = M.createStepper(); st.reset(1);
  for (let f = 0; f < 30; f++) st.step({ t: f / 60, beats: 16 + f / 30, bpm: 120, kicks: [], beatWeight: 1, controls: { lift: 0, spin: 0 } });
  let F;
  for (let f = 0; f < 60; f++) F = st.step({ t: 0.5 + f / 60, beats: 17 + f / 30, bpm: 120, kicks: [], beatWeight: 1, controls: { lift: 1, spin: 1 } });
  assert.ok(F.metrics.maxMove < M.COMFORT.MAX_MOVE, `glide maxMove ${F.metrics.maxMove}`);
  assert.ok(F.S.open > 1.2, 'glided to high lift');
});

test('48 camera continuity (review 1 #612): camera azimuth and eye never cut across 16-bar (64-beat) boundaries', () => {
  for (const boundary of [64, 128, 192]) {
    const before = M.camAt(boundary - 1e-4, 0, 1), after = M.camAt(boundary + 1e-4, 0, 1);
    assert.ok(Math.abs(after[0] - before[0]) < 1e-4, `camAt continuous across beat ${boundary}`);
  }
  assert.ok(close(M.camAt(64, 0, 1)[0] - M.camAt(0, 0, 1)[0], 0.45 * Math.PI * 2, 1e-12), 'steady azimuth advances 162 deg per 16 bars without wrapping');

  for (const spinKnob of [0.5, 1]) {
    const st = M.createStepper(); st.reset(1);
    let prev = null;
    for (let f = 0; f <= 200 * 30; f++) {
      const F = st.step({ t: f / 60, beats: f / 30, bpm: 120, kicks: [], beatWeight: 1, controls: { spin: spinKnob } });
      const eye = M.eyeOf(F.cam);
      if (prev) {
        const dAz = Math.abs(F.cam[0] - prev.az);
        const dEye = Math.hypot(eye[0] - prev.eye[0], eye[1] - prev.eye[1], eye[2] - prev.eye[2]);
        assert.ok(dAz < 0.01, `spin=${spinKnob} beat=${(f / 30).toFixed(2)}: camera dAz ${dAz}`);
        assert.ok(dEye < 0.06, `spin=${spinKnob} beat=${(f / 30).toFixed(2)}: camera dEye ${dEye}`);
      }
      prev = { az: F.cam[0], eye };
    }
  }
});

test('48 spin integration (review 1 #612): turning spin or lift late in a set changes speed, never position, for tiers, satellites and camera', () => {
  const st = M.createStepper(); st.reset(1);
  let f = 0;
  const advance = (frames, ctl, dB = 1 / 30) => {
    let F, prev = prevSnap;
    for (let k = 0; k < frames; k++, f++) {
      bCur += dB;
      F = st.step({ t: f / 60, beats: bCur, bpm: 120, kicks: [], beatWeight: 1, controls: { beatGain: 0, ...ctl } });
      if (prev) {
        for (let i = 0; i < M.TIERS.length; i++) {
          const dRot = F.S.tiers[i].rotY - prev.tiers[i];
          const maxStep = (M.TIERS[i].rate * M.SPIN_K.MAX * Math.max(dB, 0) / M.BEATS) * Math.PI * 2 + 1e-9;
          assert.ok(Math.abs(dRot) <= maxStep, `beat=${bCur.toFixed(2)} tier ${i} jumped ${dRot} rad (max ${maxStep})`);
          assert.ok(M.TIERS[i].dir * dRot >= -1e-12, `beat=${bCur.toFixed(2)} tier ${i} rewound backward (${dRot})`);
        }
        for (let s = 0; s < M.N_SATELLITES; s++) {
          const dSat = Math.abs(F.S.satellites[s].a - prev.sats[s]);
          const maxSat = ((M.TIERS[1].rate + 1) * M.SPIN_K.MAX * Math.max(dB, 0) / M.BEATS) * Math.PI * 2 + 1e-9;
          assert.ok(dSat <= maxSat, `beat=${bCur.toFixed(2)} satellite ${s} jumped ${dSat} rad (max ${maxSat})`);
        }
        assert.ok(Math.abs(F.cam[0] - prev.az) < 0.01, `beat=${bCur.toFixed(2)} camera az jumped ${F.cam[0] - prev.az}`);
      }
      prev = prevSnap = { tiers: F.S.tiers.map(t => t.rotY), sats: F.S.satellites.map(s => s.a), az: F.cam[0] };
    }
    return F;
  };

  // Run out to beat 1000 (late in a set) with tiers lifted so satellites are actively orbiting
  let bCur = 980, prevSnap = null;
  advance(600, { lift: 1, spin: 0.5 });   // reaches beat 1000.0
  assert.ok(close(bCur, 1000, 1e-6));

  // Slam spin 0.5 -> 1 at beat 1000, then 1 -> 0, then 0 -> 1, and slam lift 0 -> 1: no whirl or rewind on any frame
  advance(90, { lift: 1, spin: 1 });
  const fast0 = prevSnap.tiers[2];
  advance(30, { lift: 1, spin: 1 });      // 1 full beat at settled spin = 1
  const fastPerBeat = prevSnap.tiers[2] - fast0;
  const expectedFast = (M.TIERS[2].rate * M.SPIN_K.MAX / M.BEATS) * Math.PI * 2;
  assert.ok(Math.abs(fastPerBeat - expectedFast) < 0.005, `settled spin=1 top-tier speed ${fastPerBeat} vs ${expectedFast}`);

  advance(120, { lift: 1, spin: 0 });     // glides smoothly to a stop without rewinding
  const stop0 = prevSnap.tiers[2];
  advance(30, { lift: 1, spin: 0 });      // 1 full beat at settled spin = 0
  assert.ok(Math.abs(prevSnap.tiers[2] - stop0) < 1e-3, 'settled spin=0 comes to rest');

  advance(60, { lift: 0, spin: 0.5 });
  advance(60, { lift: 1, spin: 1 });      // simultaneous lift + spin change late in a set

  // Paused clock (dB = 0) at beat > 1000: turning spin 0 -> 1 changes angles by zero
  advance(30, { lift: 1, spin: 0 }, 0);
  const pausedBefore = { ...prevSnap, tiers: [...prevSnap.tiers], sats: [...prevSnap.sats] };
  advance(10, { lift: 1, spin: 1 }, 0);
  assert.deepEqual(prevSnap.tiers, pausedBefore.tiers);
  assert.deepEqual(prevSnap.sats, pausedBefore.sats);
  // the camera runs on its own beats (#622 stage 2: camera-kit's cameraClock), whose tempo follows the clock's over
  // TEMPO_EASE: at a pause it coasts to rest (every frame's step under 0.01 rad, checked in advance) and then stays
  advance(600, { lift: 1, spin: 1 }, 0);
  const restAz = prevSnap.az;
  advance(10, { lift: 1, spin: 1 }, 0);
  assert.ok(Math.abs(prevSnap.az - restAz) < 1e-4, `the camera at rest 10 s into a pause (moved ${prevSnap.az - restAz} rad in 10 frames)`);
});

test('48 review 1 picks (#612): kick drives ratchet & nod (0 without kicks or at g0), motes fade at top/bottom wrap, lift1 & g0/g1 gates hold', () => {
  // 1. Kick-driven ratchet & nod: without kicks (`kicks: []`), nodPeak === 0 and ratchetAngle === 0 even at g = 1, w = 1,
  //    while beat-phase bounce still runs; with kicks, each kick impulses damped nod and advances ratchet with zero snap at age 0.
  const noKicks = M.createStepper(); noKicks.reset(1);
  let F0;
  for (let f = 0; f < 120; f++) {
    F0 = noKicks.step({ t: f / 60, beats: f / 30, bpm: 120, kicks: [], beatWeight: 1, controls: { beatGain: 1 } });
    assert.equal(F0.ratchetAngle, 0, 'no kicks -> zero ratchet advance');
    assert.equal(F0.nodX, 0); assert.equal(F0.nodZ, 0);
  }
  assert.equal(F0.metrics.nodPeak, 0);
  assert.ok(F0.metrics.bouncePeak > 0.05, 'beat-phase bounce still runs at g = 1');

  const withKicks = M.createStepper(); withKicks.reset(1);
  withKicks.step({ t: 0, beats: 0, bpm: 120, kicks: [], beatWeight: 1, controls: { beatGain: 1, spin: 0 } });
  const hitFrame = withKicks.step({ t: 0.5, beats: 1, bpm: 120, kicks: [0], beatWeight: 1, controls: { beatGain: 1, spin: 0 } });
  assert.equal(hitFrame.ratchetAngle, 0, 'inertia: zero ratchet jump on hit frame');
  assert.equal(hitFrame.nodX, 0, 'inertia: zero nod jump on hit frame');
  let Fk;
  for (let f = 1; f <= 30; f++) {
    Fk = withKicks.step({ t: 0.5 + f / 60, beats: 1 + f / 30, bpm: 120, kicks: [], beatWeight: 1, controls: { beatGain: 1, spin: 0 } });
  }
  assert.ok(Fk.metrics.nodPeak > 0.08, `kick drove nodPeak ${Fk.metrics.nodPeak}`);
  assert.ok(Fk.ratchetAngle > 0.08, `kick advanced ratchet tooth ${Fk.ratchetAngle}`);

  // At g = 0 (even with kicks arriving every beat), both bouncePeak and nodPeak hold at 0
  const g0St = M.createStepper(); g0St.reset(1);
  let Fg0;
  for (let f = 0; f <= 24 * 30; f++) {
    const b = f / 30, k = f > 0 && Math.floor(b) > Math.floor((f - 1) / 30) ? [0] : [];
    Fg0 = g0St.step({ t: f / 60, beats: b, bpm: 120, kicks: k, beatWeight: 1, controls: { beatGain: 0 } });
  }
  assert.equal(Fg0.metrics.bouncePeak, 0, 'g0 holds bouncePeak at 0');
  assert.equal(Fg0.metrics.nodPeak, 0, 'g0 holds nodPeak at 0');
  assert.equal(Fg0.metrics.rim, 0, 'g0 holds rim at 0');

  // At lift = 1 over 24 beats, liftPeak exceeds 1.15 (higher than g1's max ~1.01) while staying under COMFORT.LIFT_MAX
  const l1St = M.createStepper(); l1St.reset(1);
  let Fl1;
  for (let f = 0; f <= 24 * 30; f++) {
    const b = f / 30, k = f > 0 && Math.floor(b) > Math.floor((f - 1) / 30) ? [0] : [];
    Fl1 = l1St.step({ t: f / 60, beats: b, bpm: 120, kicks: k, beatWeight: 1, controls: { lift: 1 } });
  }
  assert.equal(Fl1.metrics.lift, M.LIFT_OPEN.MAX);
  assert.ok(Fl1.metrics.liftPeak > 1.15 && Fl1.metrics.liftPeak <= M.COMFORT.LIFT_MAX, `lift1 liftPeak ${Fl1.metrics.liftPeak}`);

  // 2. Ambient gold motes (first 40) fade smoothly to 0 before top/bottom wrap so no visible mote ever jumps vertically
  const S0 = M.stateAt(0);
  let prevSp = null;
  for (let f = 0; f <= 160 * 15; f++) {
    const b = f / 15;
    const sp = M.sparksAt(1, b, S0, -1);
    for (let i = 0; i < 40; i++) {
      const y = sp[4 * i + 1], sz = sp[4 * i + 3];
      if (y < M.MOTE_Y.BASE + 0.01 || y > M.MOTE_Y.BASE + M.MOTE_Y.SPAN - 0.01) {
        assert.ok(sz < 1e-4, `mote ${i} near wrap edge y=${y.toFixed(3)} faded to ${sz}`);
      }
      if (prevSp && Math.abs(y - prevSp[4 * i + 1]) > 1.0) {
        // Wrapped across top -> bottom between frames: size on both sides of the wrap is near zero
        assert.ok(sz < 5e-4 && prevSp[4 * i + 3] < 5e-4, `mote ${i} wrapped invisibly (${prevSp[4 * i + 3]} -> ${sz})`);
      }
    }
    prevSp = sp;
  }

  // 3. Steady whole-cake rim & pass order (review 2 #612): Lts.rim is fixed at 2.40 while only L.DRIP's dripRim pulses,
  //    and opaque L.DRIP draws before L.CAKE so transparent additive candle halos on L.CAKE never get painted over by drips
  assert.match(SCENE, /Lts\.rim\.intensity\s*=\s*2\.40\s*;/);
  assert.match(SCENE, /Lts\.dripRim\.intensity\s*=\s*2\.20\s*\*\s*F\.rim\s*;/);
  assert.match(SCENE, /const PASSES\s*=\s*\[L\.ROOM,\s*L\.DRIP,\s*L\.CAKE\]\s*;/);
  assert.equal(M.nodScaleOf(M.CROWN_TIER), 0.45 + 0.32 * M.CROWN_TIER);

  // 4. Lens clearance (#612 qa-ready t=80.43s fix): across 320 beats + forceDrops + spark bursts, no visible mote/spark
  //    comes near the lens or exceeds 8 px radius on check-shared's 640x360 analysis buffer
  const tanHalf = Math.tan((31 * Math.PI / 180) / 2);
  for (const seed of [1, 2, 7]) {
    const ls = M.createStepper(); ls.reset(seed);
    let b = 0;
    for (let f = 0; f < 110 * 60; f++) {
      if (f === 37 * 60 || f === Math.round(68.5 * 60)) {
        const k = Math.floor(b / 64);
        b = b - k * 64 < 16 ? k * 64 + 16 : (k + 1) * 64 + 16;
      } else {
        b += 1 / 30;
      }
      if (f === 15 * 60 || f === 50 * 60) ls.press(2);
      const F = ls.step({ t: f / 60, beats: b, bpm: 120, kicks: [], beatWeight: 1, controls: {} });
      const eye = M.eyeOf(F.cam);
      for (let i = 0; i < M.N_SPARKS; i++) {
        const sr = F.sparks[4 * i + 3];
        if (sr < 1e-4) continue;
        const d = Math.hypot(F.sparks[4 * i] - eye[0], F.sparks[4 * i + 1] - eye[1], F.sparks[4 * i + 2] - eye[2]);
        assert.ok(d > M.LENS_SAFE.NEAR, `seed=${seed} spark ${i} kept clear of lens (d=${d})`);
        const rPx = (sr / (d * tanHalf)) * 180;
        assert.ok(rPx <= 8, `seed=${seed} spark ${i} apparent radius ${rPx.toFixed(2)} px <= 8 px on 640x360`);
      }
    }
  }
});

// ---------------------------------------------------------------- three.js lifecycle & error paths
test('48 scene: three r187 runs full cycle, triggers, resize & renderScale; dispose frees every GL object; raw WebGL scene runs after', async () => {
  const { gl, live, calls, sc, canvas } = await started();
  assert.ok(sc.qa.metrics.compiled, 'compileAsync finished');
  assert.ok(live.size > 40, `three created GL objects (${live.size})`);
  assert.deepEqual(sc.qa.view.render, [480, 270], 'half scale by default');
  assert.equal(sc.qa.view.three, '187');

  const draws0 = calls.drawElements || 0;
  let m = await quiet(() => run(sc, M.BEATS * 30 + 1));
  assert.ok((calls.drawElements || 0) > draws0 + M.BEATS * 30, 'three drew every frame');
  assert.deepEqual(Object.keys(m.acts).sort(), ['carousel', 'crown', 'levitate', 'waltz']);
  assert.ok(m.maxMove < M.COMFORT.MAX_MOVE);

  assert.equal(sc.trigger('chime'), true);
  assert.equal(sc.trigger('sparks'), true);
  assert.equal(sc.trigger('unknown'), false);
  m = run(sc, 10, { t0: 80, beats0: 140 });
  assert.equal(m.chimes, 1); assert.equal(m.sparks, 1);

  for (const [ctl, key, val] of [
    [{ lift: 0 }, 'lift', 0], [{ lift: 0.5 }, 'lift', 1], [{ lift: 1 }, 'lift', M.LIFT_OPEN.MAX],
    [{ spin: 0 }, 'spin', 0], [{ spin: 0.5 }, 'spin', 1], [{ spin: 1 }, 'spin', M.SPIN_K.MAX],
  ]) {
    assert.equal(run(sc, 2, { t0: 90, beats0: 150, ctl })[key], val, JSON.stringify(ctl));
  }
  run(sc, 1, { t0: 95, beats0: 155, ctl: { colour: 0 } }); assert.equal(sc.qa.view.palette, 'moonlit');
  run(sc, 1, { t0: 96, beats0: 156, ctl: { colour: 0.5 } }); assert.equal(sc.qa.view.palette, 'midnight');
  run(sc, 1, { t0: 97, beats0: 157, ctl: { colour: 1 } }); assert.equal(sc.qa.view.palette, 'ember');

  assert.deepEqual(canvas.style, {}, 'setSize never touches canvas.style');
  sc.setRenderScale(1); run(sc, 1, { t0: 98, beats0: 158 });
  assert.deepEqual(sc.qa.view.render, [960, 540]);
  sc.resize(1280, 720); sc.setRenderScale(0.5); run(sc, 1, { t0: 99, beats0: 159 });
  assert.deepEqual(sc.qa.view.render, [640, 360]);

  sc.dispose();
  assert.ok(sc.qa.leftAtDispose > 0, 'tracker freed leftover three scratch objects');
  clean(gl, live, 'after dispose');
  sc.dispose();   // idempotent second dispose

  // Another scene (35, raw WebGL2) draws cleanly on the exact same context
  const b = S35.createScene();
  b.init(gl, { width: 960, height: 540, seed: 1 });
  const d0 = calls.drawArrays || 0;
  run(b, 20);
  assert.ok((calls.drawArrays || 0) > d0, 'raw WebGL2 scene draws after 48 dispose');
  b.dispose();
  assert.equal(live.size, 0);
});

test('48 errors & init throw: half-float fallback to 8-bit, incomplete 8-bit throws loudly, throwing init frees GL and restores methods, stale compile dropped', async () => {
  // 1. Half-float incomplete -> falls back to 8-bit cleanly
  const a = fakeGL([960, 540], { fbStatus: i => (i === 0 ? 36054 : 36053) }), sa = createScene();
  await quiet(async () => { sa.init(a.gl, { width: 960, height: 540, seed: 1 }); for (let i = 0; i < 40 && !sa.qa.compiled; i++) await tick(); });
  run(sa, 2);
  assert.equal(sa.qa.view.floatTargets, false);
  sa.dispose(); clean(a.gl, a.live, 'after 8-bit fallback');

  // 2. 8-bit also incomplete -> init throws loudly and frees everything
  const b = fakeGL([960, 540], { fbStatus: () => 36054 }), sb = createScene();
  await quiet(() => assert.throws(() => sb.init(b.gl, { width: 960, height: 540, seed: 1 }), /8-bit render target or its glow is incomplete/));
  clean(b.gl, b.live, 'after incomplete 8-bit throw');
  run(sb, 1); sb.dispose();

  // 3. Constructor throwing after trackGL -> frees objects and restores context methods; scene can still init on good GL later
  const c = fakeGL([960, 540], { attrsThrow: true }), sc = createScene();
  await quiet(() => assert.throws(() => sc.init(c.gl, { width: 960, height: 540, seed: 1 }), /no attributes/));
  clean(c.gl, c.live, 'after constructor throw');

  const d = fakeGL();
  await quiet(async () => { sc.init(d.gl, { width: 960, height: 540, seed: 1 }); for (let i = 0; i < 40 && !sc.qa.compiled; i++) await tick(); });
  assert.equal(sc.qa.compiled, true);
  sc.dispose(); clean(d.gl, d.live, 'good init after failed init');

  // 4. Null framebuffer creation -> fails loudly and leaves context clean
  const e = fakeGL([960, 540], { framebuffers: 3 }), se = createScene();
  await quiet(() => assert.throws(() => se.init(e.gl, { width: 960, height: 540, seed: 1 }), /incomplete or was not made/));
  clean(e.gl, e.live, 'after null framebuffer throw');

  // 5. Stale compileAsync after dispose or second init is dropped
  const f1 = fakeGL(), f2 = fakeGL([960, 540], { neverCompiles: true }), sf = createScene();
  await quiet(async () => {
    sf.init(f1.gl, { width: 960, height: 540, seed: 1 });
    sf.init(f2.gl, { width: 960, height: 540, seed: 1 });
    for (let i = 0; i < 10; i++) await tick();
  });
  assert.equal(sf.qa.compiled, false, 'stale compile from first init did not mark second ready');
  clean(f1.gl, f1.live, 'first context after re-init');
  sf.dispose(); clean(f2.gl, f2.live, 'second context disposed');
});

// ---------------------------------------------------------------- conventions, host & experiment JSON
test('48 conventions & experiment file: vendored three r187 only, seeded, CONTROLS valid with 0.5 defaults, experiment JSON valid with no testSet', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`);
    assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|https?:\/\/|TextureLoader|\.png|\.jpg|\.hdr/.test(src), `${name}: nothing downloaded`);
  }
  assert.ok(!/performance\.now/.test(MATH), 'maths reads only given time');
  assert.ok(!/setAnimationLoop|requestAnimationFrame/.test(SCENE), 'host owns the loop');
  assert.ok(!/\.style\b/.test(SCENE) && /R3\.setSize\(w, h, false\)/.test(SCENE), 'setSize leaves canvas style alone');
  assert.ok(!/DoubleSide/.test(SCENE), 'single-sided outward-wound geometries only');
  assert.ok(!/uPulse/.test(SCENE), 'alcove background never breathes with the beat');
  const imports = [...SCENE.matchAll(/from '([^']+)'/g)].map(x => x[1]).sort();
  assert.deepEqual(imports, ['./48-carousel-cake-math.mjs', './host/three-kit.js', './vendor/three.module.js']);
  assert.equal(S.THREE_REVISION, '187');
  const head = SCENE.slice(0, SCENE.indexOf('import {'));
  assert.match(head, /three\.js r187 \(npm three@0\.187\.0\)/);
  assert.match(head, /output colour space is SRGBColorSpace/);
  assert.match(head, /ACESFilmicToneMapping/);
  assert.match(SCENE, /#include <tonemapping_fragment>[\s\S]*#include <colorspace_fragment>/);
  // dithered with the kit's DITHER and its HASH12 (#636), neither written here
  assert.equal(SCENE.split('${DITHER}').length - 1, 1, 'dithered, with the kit\'s DITHER');
  assert.equal(SCENE.split('${HASH12}').length - 1, 1, 'the kit\'s HASH12 in the final pass');
  const kitImport = SCENE.match(/import \{([^}]*)\} from '\.\/host\/three-kit\.js'/)?.[1] ?? '';
  assert.match(kitImport, /\bHASH12\b/, 'HASH12 from the kit');
  assert.match(kitImport, /\bDITHER\b/, 'DITHER from the kit');
  assert.equal(SCENE.split('float hash12(').length - 1, 0, 'no hash12 of its own');

  assert.equal(checkControls(CONTROLS), null);
  for (const m of MACROS) assert.equal(m.default, 0.5, `${m.name} middle is 0.5`);
  for (const c of CONTROLS.filter(x => x.kind === 'range')) assert.equal(c.default, 0.5, `control ${c.name} middle is 0.5`);
  assert.equal(checkAdapter(HOST), null);
  assert.ok(!('48-carousel-cake' in ADAPTERS));
  assert.deepEqual(HOST.detail, [['renderScale', 0.25, 1, 0.5, 'real']]);

  const expUrl = new URL('../../experiments/612.json', import.meta.url);
  const { errors, exp } = loadFile(expUrl);
  assert.deepEqual(errors, []);
  assert.equal(exp.id, '48-carousel-cake');
  assert.equal(exp.testSet, null, 'no testSet opt-in');
});

function fakeEl(id, all) {
  const listeners = {};
  const el = {
    id, tagName: 'DIV', children: [], textContent: '', value: '', className: '', style: {},
    classList: { toggle() {}, contains() { return false; } },
    appendChild(c) { el.children.push(c); return c; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    click() { for (const f of [...(listeners.click || [])]) f({ target: el }); },
  };
  if (all && id) all.set(id, el);
  return el;
}
function fakeDoc(gl, glCanvas) {
  const els = new Map();
  for (const id of ['wrap', 'hud', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut']) fakeEl(id, els);
  const canvas = Object.assign(glCanvas, fakeEl('c', els), { clientWidth: 1920, clientHeight: 1080, width: 300, height: 150, getContext: () => gl });
  els.set('c', canvas);
  const createElement = () => {
    const e = fakeEl('', null); let id = '';
    Object.defineProperty(e, 'id', { get: () => id, set: v => { id = v; if (v) els.set(v, e); } });
    return e;
  };
  return { title: '', documentElement: { style: { props: {}, setProperty(k, v) { this.props[k] = v; } } }, getElementById: id => els.get(id) || null, createElement, els };
}
function fakeWin(search) {
  let T = 1000, id = 0;
  const rafs = new Map(), listeners = {}, calm = [];
  return {
    performance: { now: () => T }, location: { search }, devicePixelRatio: 1, console: { error() {} },
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    count: t => (listeners[t] || []).length, __panic: { calm: r => calm.push(r) }, __panicError() {},
    __qaSectionDrop: (b, S_, d) => { const k = Math.floor(b / S_); return b - k * S_ < d ? k * S_ + d : (k + 1) * S_ + d; },
    tick(dt = 1000 / 60) { T += dt; const fs_ = [...rafs.values()]; rafs.clear(); for (const f of fs_) f(T); },
    get pending() { return rafs.size; }, get calm() { return calm; },
  };
}
async function boot(search = '') {
  const F = fakeGL([1920, 1080]);
  const win = fakeWin(`?s=48-carousel-cake${search}`), doc = fakeDoc(F.gl, F.canvas);
  const host = await quiet(() => bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) }));
  for (let i = 0; i < 40 && !(win.__qa.cake && win.__qa.cake.compiled); i++) { await quiet(() => win.tick()); await tick(); }
  return { win, doc, host, ...F };
}

test('48 host: scene.html?s=48-carousel-cake boots cleanly, exposes __qa.cake & __qa.comfort, honours URL options and frees GL on dispose', async () => {
  const { win, doc, host, live, calls } = await boot('&seed=5');
  assert.ok(!host.failed, String(host.errors));
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []);
  assert.deepEqual(win.calm, []);
  assert.ok(calls.drawElements > 0);
  assert.equal(doc.title, '48 · Carousel Cake');
  const q = win.__qa.cake;
  assert.equal(q.compiled, true);
  assert.equal(q.three, '187');
  assert.deepEqual(q.render, [960, 540]);
  assert.equal(q.lift, 1); assert.equal(q.spin, 1); assert.equal(q.palette, 'midnight');
  assert.equal(win.__qaNextDrop(2), 4);
  host.dispose();
  assert.equal(win.pending, 0);
  assert.equal(live.size, 0);

  const b = await boot('&lift=1&spin=0&colour=0&beatGain=0&renderScale=1&qaConfidence=0');
  for (let i = 0; i < 3; i++) b.win.tick();
  assert.equal(b.win.__qa.cake.lift, M.LIFT_OPEN.MAX);
  assert.equal(b.win.__qa.cake.spin, 0);
  assert.equal(b.win.__qa.cake.palette, 'moonlit');
  assert.deepEqual(b.win.__qa.cake.render, [1920, 1080]);
  assert.equal(b.win.__qa.beat.g, 0);
  assert.ok(b.win.__qa.cake.w < 0.05);
  b.host.dispose();
});
