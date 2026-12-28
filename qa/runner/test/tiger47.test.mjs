// 47 · Tiger in the Leaves: what node can check.
//   - the maths (experiments/47-tiger-leaves-math.mjs): paws planted on the ground through tempo changes and stops, the
//     legs' IK, the crossing (stop, turn, walk on), the 32-bar rule and the energy drop, the eyes opening slowly, the
//     kick's place moving, the springs, the layout and the density share
//   - three.js r187 running the scene in node against a stand-in WebGL2 context (no pixels; copied from cake42's test):
//     init, frames with kicks and hats, the buttons, the knob ends, a clock jump, dispose freeing every GL object, a
//     failed init and a stale compile leaving the context clean
//   - the conventions (clock time, seeded, three vendored, nothing fetched), CONTROLS, and the scene host's contract
// What node cannot check: what three draws (the shaders compile only in a browser), and so how much of the tiger a leaf
// hides on the screen; that is the box's run, experiments/47-tiger-leaves-check.mjs and tiger47-click.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/47-tiger-leaves-math.mjs';
import * as S from '../../../experiments/47-tiger-leaves.mjs';
import { createScene, MACROS, TRIGGERS, CONTROLS, DETAIL, HOST } from '../../../experiments/47-tiger-leaves.mjs';
import * as S41 from '../../../experiments/41-antelope-run.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';
import { checkControls } from '../../../experiments/host/map.js';
import { STRIP_PX, STRIP_ROWS, loadTiger, freeTiger, countsOf, texturesOf } from '../../../experiments/47-tiger-leaves-glb.mjs';
import { partsOf, makePlaceholder, PARTS } from '../../../experiments/47-tiger-placeholder.mjs';
import { Scene, WebGLRenderer, PerspectiveCamera, MeshStandardMaterial, Texture, DataTexture } from '../../../experiments/vendor/three.module.js';
import { trackGL, compileGuard } from '../../../experiments/host/three-kit.js';
import { GLTFLoader } from '../../../experiments/vendor/GLTFLoader.js';
import { BUDGET } from '../../../tools/blender/47-tiger/turntable.mjs';
import { LEAF_BUDGET } from '../../../tools/blender/47-tiger/leaf_turntable.mjs';
import { FRAME_BUDGET } from '../../../tools/blender/47-tiger/frame.mjs';
import { measure, where, differ } from '../../../tools/blender/47-tiger/turntable.mjs';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('47-tiger-leaves.mjs'), MATH = read('47-tiger-leaves-math.mjs'), PLACEHOLDER = read('47-tiger-placeholder.mjs');
const tick = () => new Promise(r => setTimeout(r, 15));

// a stand-in WebGL2 context good enough for three's WebGLRenderer (cake42.test.mjs's, copied): it answers the
// parameters three asks for, has only the float extensions, and counts every object made and deleted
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
const quiet = async f => { const w = console.warn, l = console.log; console.warn = () => {}; console.log = () => {}; try { return await f(); } finally { console.warn = w; console.log = l; } };
// n frames at bpm, 60 fps; the clock's kick on every beat and a hat on every off-beat, as the host passes them
// with no t0 / beats0 it carries on from where the last run on this scene stopped (no clock jump)
function run(sc, n, { t0 = sc._t ?? 0, beats0 = sc._b ?? 0, bpm = 120, g = 1, w = 1, energy = () => ({ kick: 0, level: 0, bands: {} }), ctl = {}, kicks = true } = {}) {
  const bpf = bpm / 60 / 60;
  for (let f = 0; f < n; f++) {
    const t = t0 + f / 60, beats = beats0 + f * bpf, prev = beats0 + (f - 1) * bpf;
    const k = f > 0 && Math.floor(beats) > Math.floor(prev) ? [0] : [];
    const h = f > 0 && Math.floor(beats + 0.5) > Math.floor(prev + 0.5) ? [0] : [];
    sc.frame({ t, beats, bpb: 4, bpm, now: t * 1000, kicks: kicks ? k : [], hats: kicks ? h : [], beatWeight: w, energy: energy(f),
      controls: { beatGain: g, density: 0.5, wind: 0.5, rain: 0.5, eyes: 0.5, tiger: 0.5, ...ctl } });
  }
  sc._t = t0 + n / 60; sc._b = beats0 + n * bpf;
  return sc.qa.metrics;
}
async function started(size = [960, 540]) {
  const F = fakeGL(size), sc = createScene();
  await quiet(async () => { sc.init(F.gl, { width: size[0], height: size[1], seed: 1 }); for (let i = 0; i < 40 && !sc.qa.compiled; i++) { run(sc, 1); await tick(); } });
  return { ...F, sc };
}

// ---------------------------------------------------------------- the walk
// the walk stepped frame by frame; each planted paw's world x (body x + its offset) at touch-down and every frame after
function walk(frames, bpsOf, goOf) {
  const G = M.gaitCreate(0);
  let worst = 0, prev = null, maxStep = 0, prevPose = null;
  for (let f = 0; f < frames; f++) {
    M.gaitStep(G, 1 / 60, bpsOf(f), goOf(f));
    const P = M.poseOf(G.ph, goOf(f)), now = P.legs.map(L => (L.down ? G.x + L.paw[0] : null));
    if (prev) now.forEach((x, k) => { if (x !== null && prev[k] !== null) worst = Math.max(worst, Math.abs(x - prev[k])); });
    if (prevPose) P.legs.forEach((L, k) => { for (const j of ['knee', 'paw']) maxStep = Math.max(maxStep, Math.hypot(L[j][0] - prevPose.legs[k][j][0], L[j][1] - prevPose.legs[k][j][1])); });
    prev = now; prevPose = P;
  }
  return { worst, maxStep, G };
}
test('47 walk: a paw on the ground never moves in the world, at 90, 120 and 174 bpm, through a tempo change and a stop', () => {
  for (const bpm of [90, 120, 174]) {
    const r = walk(60 * 20, () => bpm / 60, () => 1);
    assert.ok(r.worst < 1e-9, `${bpm} bpm: a planted paw moved ${r.worst}`);
    assert.ok(r.G.ph > 4, `${bpm} bpm: it walked (${r.G.ph.toFixed(1)} strides)`);
  }
  // the tempo jumps mid-stride, and the walk slows to a stop and starts again (the crossing's look at the room)
  const r = walk(60 * 30, f => (f < 600 ? 2 : f < 1200 ? 3 : 1.5), f => (f < 700 ? 1 : f < 760 ? 1 - (f - 700) / 60 : f < 900 ? 0 : Math.min(1, (f - 900) / 60)));
  assert.ok(r.worst < 1e-9, `tempo change and stop: a planted paw moved ${r.worst}`);
  // and no joint jumps: at 3 beats a second a paw swings at most ~0.1 tiger units a frame
  assert.ok(r.maxStep < 0.12, `a joint moved ${r.maxStep.toFixed(3)} in one frame`);
});
test('47 walk: one paw lands each beat, a stride is four beats; the ground speed comes from the stride', () => {
  const G = M.gaitCreate(0); let downs = 0, prev = M.poseOf(0).legs.map(L => L.down);
  for (let f = 0; f < 60 * 8 + 1; f++) {   // 8 s at 120 bpm: 16 beats (the 16th touch-down on the last frame)
    M.gaitStep(G, 1 / 60, 2, 1);
    const now = M.poseOf(G.ph).legs.map(L => L.down);
    now.forEach((d, k) => { if (d && !prev[k]) downs++; }); prev = now;
  }
  assert.equal(downs, 16, 'a touch-down a beat');
  assert.ok(Math.abs(G.x - G.ph * M.GAIT.STRIDE) < 1e-9 && G.ph > 4 && G.ph < 4.01, 'four strides, STRIDE each');
});
test('47 IK: the joint is its bones\' lengths from hip and paw; the hind joint (the hock) points behind, the fore joint (the wrist) ahead', () => {
  for (const L of M.LEGS) for (let k = 0; k < 64; k++) {
    const P = M.poseOf(k / 64).legs.find(x => x.name === L.name);
    const a = Math.hypot(P.knee[0] - P.hip[0], P.knee[1] - P.hip[1]), b = Math.hypot(P.paw[0] - P.knee[0], P.paw[1] - P.knee[1]), d = Math.hypot(P.paw[0] - P.hip[0], P.paw[1] - P.hip[1]);
    assert.ok(Math.abs(a - L.a) < 1e-6, `${L.name} upper ${a}`);
    if (d < L.a + L.b - 1e-3) assert.ok(Math.abs(b - L.b) < 1e-6, `${L.name} lower ${b}`);
    // which way it bends, said in x (the tiger faces +x): a bent hind leg's joint lies behind the middle of its hip
    // and paw, a bent foreleg's ahead of it (a cat's foreleg folds back at the wrist in the swing)
    if (d < L.a + L.b - 1e-3) {
      const side = P.knee[0] - (P.hip[0] + P.paw[0]) / 2, fore = L.name.startsWith('fore');
      assert.ok(fore ? side > 0 : side < 0, `${L.name} at ${k}/64: joint ${side.toFixed(3)} ${fore ? 'ahead' : 'behind'} expected`);
    }
  }
  // the wrist's flick: only in the swing, flat again before the paw lands
  assert.equal(M.pawAngle(0, true), 0); assert.ok(M.pawAngle(0.3, true) < -1.5); assert.ok(Math.abs(M.pawAngle(0.9, true)) < 1e-9);
});
test('47 crossing: it stops on its fourth bar, turns to the room over a beat, walks on; the stop is in the middle third at any tempo', () => {
  const s = M.CROSS.STOP_BAR * 4;
  assert.equal(M.crossOf(0).go, 1); assert.equal(M.crossOf(s + 1).go, 0); assert.equal(M.crossOf(s + M.CROSS.HOLD_BEATS - 0.01).go, 0);
  assert.equal(M.crossOf(s + M.CROSS.HOLD_BEATS + 2).go, 1);
  // the turn: from 0 to 1 over TURN_BEATS, never a snap (a 1/60 s step at 174 bpm moves it at most 0.08)
  for (let k = 0; k < 30; k += 174 / 60 / 60) assert.ok(Math.abs(M.crossOf(k + 174 / 3600).turn - M.crossOf(k).turn) < 0.08);
  assert.equal(M.crossOf(s + 1.5).turn, 1);
  for (const bpm of [90, 120, 174]) {
    const G = M.gaitCreate(0), bps = bpm / 60; let x = null, k = 0;
    for (let f = 0; k < s + 2; f++) { k = f / 60 * bps; M.gaitStep(G, 1 / 60, bps, M.crossOf(k).go); x = M.CROSS.X0 + G.x * M.CROSS.SCALE; }
    // where it looks at the room from: its head (1.2 tiger units ahead of its middle) in the frame's middle third
    const hw = M.halfW(M.TIGER_Z.DROP), head = x + 1.2 * M.CROSS.SCALE;
    assert.ok(Math.abs(head) < hw / 3, `${bpm} bpm: its head stopped at x ${head.toFixed(2)} (middle third: ±${(hw / 3).toFixed(2)})`);
  }
  // the stop is on the fourth bar in the clock's own bars: in 3/4 at beat 9, in 7/8 at beat 21
  assert.equal(M.crossOf(10.2, 3).go, 0); assert.equal(M.crossOf(10.2, 3).turn, 1); assert.equal(M.crossOf(10.2, 4).go, 1);
  assert.equal(M.crossOf(21.5, 7).go, 0); assert.equal(M.crossOf(18, 7).go, 1);
  // it enters from beyond the left edge and leaves beyond the right
  assert.ok(M.CROSS.X0 + 1.85 * M.CROSS.SCALE < -M.halfW(M.TIGER_Z.DROP) + 0.05, 'its nose starts at or past the left edge');
  assert.ok(M.CROSS.EXIT - 1.7 * M.CROSS.SCALE > M.halfW(M.TIGER_Z.DROP) - 1, 'it is gone by EXIT');
});
test('47 layer order: the tiger is opaque at its own depth among the leaves (hidden by them, never faded)', () => {
  assert.ok(M.TIGER_Z.DROP < M.LAYERS[2].z && M.TIGER_Z.DROP > M.LAYERS[3].z, 'the crossing between L2 and L3');
  assert.ok(M.TIGER_Z.VERSE < M.LAYERS[1].z && M.TIGER_Z.VERSE > M.LAYERS[2].z, 'the verse behind the two front layers');
  assert.equal(M.LAYERS[0].part && M.LAYERS[1].part && M.LAYERS[2].part, 1, 'the layers in front of it part');
  assert.ok(!/opacity|transparent: true|uAlpha|uFadeTiger/.test(SCENE.slice(SCENE.indexOf('const TIGER_FS'), SCENE.indexOf('const EYE_VS'))), 'the tiger shader has no fade');
  assert.ok(!/transparent: true|blending:/.test(SCENE), 'nothing is blended: cards are opaque with alpha-to-coverage');
});

// ---------------------------------------------------------------- sections, eyes, kicks, springs, layout
function sections(bars, levelOf, bpm = 120) {
  const S_ = M.sectionCreate(), out = []; const bps = bpm / 60;
  for (let f = 0; f < bars * 4 / bps * 60; f++) { const bar = f / 60 * bps / 4; if (M.sectionStep(S_, 1 / 60, bar, levelOf(bar), levelOf(bar))) out.push([Math.round(bar * 100) / 100, S_.why]); }
  return out;
}
test('47 sections: the tiger crosses on every 32nd bar whatever the music does (not on the first, so the jungle opens it)', () => {
  for (const [name, lv] of [['steady', () => 0.5], ['silence', () => 0]]) {
    const d = sections(130, lv);
    assert.deepEqual(d.map(x => Math.floor(x[0])), [32, 64, 96, 128], `${name}: ${JSON.stringify(d)}`);
    assert.ok(d.every(x => x[1] === 'bars'));
  }
  // a scene that comes in at bar 30 waits for 64 (8 bars at least), then every 32
  const S_ = M.sectionCreate(), got = [];
  for (let f = 0; f < 60 * 140; f++) { const bar = 30 + f / 120; if (M.sectionStep(S_, 1 / 60, bar, 0.4, 0.4)) got.push(Math.floor(bar)); }
  assert.deepEqual(got, [64, 96]);
});
test('47 sections: a clock jump onto a 32nd bar (#88\'s forceDrop, HOST.drop [32, 0]) crosses there at once', () => {
  for (const at of [32, 64, 96]) {
    const S_ = M.sectionCreate({ landed: true }); let got = null;
    for (let f = 0; f < 60 * 4 && got === null; f++) { const bar = at + f / 120; if (M.sectionStep(S_, 1 / 60, bar, 0.4, 0.4)) got = [bar, S_.why]; }
    assert.ok(got && got[0] - at < 0.05 && got[1] === 'bars', `landed on ${at}: ${JSON.stringify(got)}`);
  }
  // landed two bars before a grid line (bar 30): not on it, so the 8-bar wait holds and bar 32 is skipped
  { const S_ = M.sectionCreate({ landed: true }), got = [];
    for (let f = 0; f < 60 * 80; f++) { const bar = 30 + f / 120; if (M.sectionStep(S_, 1 / 60, bar, 0.4, 0.4)) got.push(Math.floor(bar)); }
    assert.deepEqual(got, [64], 'landed at bar 30'); }
  // landed off the grid: the next grid line, as usual (no crossing on landing)
  const S_ = M.sectionCreate({ landed: true }), got = [];
  for (let f = 0; f < 60 * 60; f++) { const bar = 40 + f / 120; if (M.sectionStep(S_, 1 / 60, bar, 0.4, 0.4)) got.push(Math.floor(bar)); }
  assert.deepEqual(got, [64]);
});
test('47 sections: an energy drop late in a 32-bar span does not skip the next 32nd bar', () => {
  // a jump at bar 24 (after a build from 16), the music staying loud: the energy drop there, and bar 32 still crosses
  const lv = bar => (bar < 16 ? 0.15 : bar < 24 ? 0.15 + 0.35 * (bar - 16) / 8 : 0.95);
  const d = sections(70, lv);
  assert.equal(d[0][1], 'energy'); assert.ok(d[0][0] > 23 && d[0][0] < 26, JSON.stringify(d));
  assert.deepEqual(d.filter(x => x[1] === 'bars').map(x => Math.floor(x[0])), [32, 64], JSON.stringify(d));
});
test('47 sections: a quiet verse, a build, then a jump: the build rises and the drop comes at the jump', () => {
  const lv = bar => (bar < 16 ? 0.15 : bar < 24 ? 0.15 + 0.35 * (bar - 16) / 8 : 0.95);
  const d = sections(30, lv);
  assert.equal(d.length, 1, JSON.stringify(d)); assert.equal(d[0][1], 'energy');
  assert.ok(d[0][0] >= 23.5 && d[0][0] < 25.5, `the drop at bar ${d[0][0]}`);
});
test('47 eyes: they open over a quarter beat at least, never in a step, and blink once inside the open', () => {
  for (const bpm of [90, 120, 174]) {
    const db = bpm / 3600; let first = null, full = null, prev = 0, maxStep = 0, dips = 0, wasUp = false;
    for (let b = 0; b < 8; b += db) {
      const o = M.eyeOpen(b, 0, 2.5);
      if (o > 0 && first === null) first = b; if (o >= 0.99 && full === null) full = b;
      maxStep = Math.max(maxStep, Math.abs(o - prev));
      if (wasUp && o < 0.5 && b < 2.5) dips++; wasUp = o > 0.9 ? true : o < 0.5 ? false : wasUp;
      prev = o;
    }
    assert.ok(full - first >= 0.25, `${bpm} bpm: opened over ${(full - first).toFixed(3)} beat`);
    assert.ok(maxStep < 0.35, `${bpm} bpm: a step of ${maxStep.toFixed(3)} in a frame`);
    assert.equal(dips, 1, `${bpm} bpm: one blink`);
  }
  assert.equal(M.eyesPerBar(0), 0); assert.equal(M.eyesPerBar(0.5), 1); assert.equal(M.eyesPerBar(1), 3); assert.ok(M.eyesPerBar(0.5, 1) > 1, 'more on the build');
});
test('47 kick: the place moves from kick to kick (never within 0.4 of the last, 20 seeds x 1000 kicks); the push turns tips away', () => {
  for (let s = 1; s <= 20; s++) { let p = M.kickPlace(s, 0); for (let n = 1; n < 1000; n++) { const q = M.kickPlace(s, n); assert.ok(Math.hypot(q[0] - p[0], q[1] - p[1]) >= 0.4, `seed ${s} kick ${n}`); p = q; } }
  // a leaf pointing up, right of the place: pushed to turn right (its angle falls) and moved right
  const leaf = { x: 1, y: 0, z: 0, ang: 0, len: 1 }, I = M.kickImpulse(leaf, [1, 0.5], 0, 0, 1);
  assert.ok(I.va < 0 && I.vx > 0, JSON.stringify(I));
  assert.deepEqual(M.kickImpulse(leaf, [1, 0.5], 0, 0, 0), { va: -0, vx: 0, vy: 0 }, 'amp 0: no push');
});
test('47 springs: a kicked leaf is back within 2 % in 2 s; the caps hold under a kick every frame', () => {
  const S_ = M.springCreate(); S_.va = 3; S_.vx = 0.6;
  let peak = 0; for (let f = 0; f < 120; f++) { M.springStep(S_, 1 / 60); peak = Math.max(peak, Math.abs(S_.a)); }
  assert.ok(peak > 0.05 && Math.abs(S_.a) < 0.02 * peak && Math.abs(S_.dx) < 0.01, `peak ${peak}, after 2 s ${S_.a}`);
  const T = M.springCreate(); for (let f = 0; f < 600; f++) { T.va += 5; T.vx += 2; M.springStep(T, 1 / 60); assert.ok(Math.abs(T.a) <= M.SPRING.MAX_A && Math.abs(T.dx) <= M.SPRING.MAX_D); }
});
test('47 layout: seeded, front to back, the density knob adds and takes leaves without moving the others', () => {
  const a = M.layoutOf(1), b = M.layoutOf(1), c = M.layoutOf(2);
  assert.deepEqual(a, b); assert.notDeepEqual(a.map(l => l.x), c.map(l => l.x));
  assert.equal(a.length, M.MAX_LEAVES);
  for (let i = 1; i < a.length; i++) assert.ok(a[i].layer >= a[i - 1].layer, 'front to back');
  const n = k => a.filter(l => M.visibleAt(l, k)).length;
  assert.ok(n(0) < n(0.5) && n(0.5) < n(1), `${n(0)} ${n(0.5)} ${n(1)}`);
  for (const l of a) if (M.visibleAt(l, 0)) assert.ok(M.visibleAt(l, 0.5) && M.visibleAt(l, 1), 'a leaf shown at less is shown at more');
  assert.ok(a.filter(l => l.russet).length > 0 && a.filter(l => l.russet).length < a.length * 0.1, 'a few russet leaves');
  assert.deepEqual([...new Set(a.map(l => l.kind))].sort(), [0, 1, 2, 3, 4, 5], 'all six kinds');
});
test('47 knobs: both ends and the middle', () => {
  assert.equal(M.windSway(0), 0); assert.equal(M.windSway(0.5), M.WIND.SWAY[1]); assert.equal(M.windSway(1), M.WIND.SWAY[2]);
  assert.equal(M.rainOf(0), 0); assert.equal(M.rainOf(0.5), 0.5); assert.equal(M.rainOf(1), 1);
  assert.equal(M.passGapBars(0), Infinity); assert.equal(M.passGapBars(0.5), 8); assert.equal(M.passGapBars(1), 2);
  assert.equal(M.densityOf(0), 0.6); assert.equal(M.densityOf(0.5), 1); assert.equal(M.densityOf(1), 1.5);
  assert.deepEqual(M.beatTerms(0), { g: 0, kick: 0 }); assert.deepEqual(M.beatTerms(1), { g: 1, kick: 1 }); assert.equal(M.beatTerms(3).kick, M.BEAT.KICK_CAP);
});

// ---------------------------------------------------------------- the scene on a stand-in context
test('47 scene: three r187 on the given context; kicks push, hats drip, the crossing walks with planted paws; dispose frees all', async () => {
  const { gl, live, calls, sc, canvas } = await started();
  assert.ok(sc.qa.compiled); assert.deepEqual(sc.qa.view.render, [480, 270], 'half scale by default'); assert.equal(sc.qa.view.three, '187');
  const d0 = calls.drawElements || 0;
  let m = await quiet(() => run(sc, 60 * 4));
  assert.ok((calls.drawElements || 0) > d0, 'three drew');
  assert.ok(m.kicks >= 7 && m.pushes >= 7 && m.pushPeak > 0.02, JSON.stringify(m));
  assert.ok(m.hats >= 7 && m.drips >= 7, 'a drip on each hat');
  assert.ok(m.eyePairs >= 1, 'eyes on the downbeats');
  // the button: a crossing now, walked out to the end with no paw sliding
  assert.equal(sc.press(1, 0, 1), true);
  m = run(sc, 60 * 30);
  assert.equal(m.triggerCrossings, 1); assert.equal(m.crossings, 1, 'walked across and out'); assert.ok(m.turnPeak > 0.99, 'looked at the room');
  assert.ok(m.slip < 1e-6, `a planted paw moved ${m.slip}`);
  sc.press(2, 0, 2); m = run(sc, 30); assert.equal(m.triggerEyes, 1); assert.ok(m.eyesNow > 0.5, 'all eyes open');
  sc.press(3, 0, 3); m = run(sc, 60); assert.equal(m.triggerParts, 1); assert.ok(m.part > 0.9, 'parted');
  assert.equal(sc.press(7), false);
  // g 0: no push at all
  sc.reset(); m = run(sc, 120, { g: 0 }); assert.equal(m.pushPeak, 0); assert.equal(m.beat.kick, 0);
  assert.deepEqual(canvas.style, {}, 'the host owns the canvas');
  sc.setRenderScale(1); run(sc, 1); assert.deepEqual(sc.qa.view.render, [960, 540]);
  sc.dispose();
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  assert.ok(!Object.prototype.hasOwnProperty.call(gl, 'createTexture'), 'the context\'s own methods are back');
  // another scene on the same context: 41, raw WebGL2
  const b = S41.createScene(); b.init(gl, { width: 960, height: 540, seed: 1 });
  const a0 = calls.drawArrays || 0; run(b, 10); assert.ok((calls.drawArrays || 0) > a0, '41 draws after 47'); b.dispose(); assert.equal(live.size, 0);
});
test('47 scene: no beat (the music\'s own kicks push), the knob ends reach the metrics, a clock jump starts clean', async () => {
  const { sc } = await started();
  const pulse = f => ({ kick: f % 30 < 3 ? 0.8 : 0, level: 0.4, bands: {} });
  let m = run(sc, 60 * 4, { w: 0, energy: pulse, kicks: false });
  assert.ok(m.kicksFromEnergy >= 6 && m.pushPeak > 0.01, JSON.stringify(m));
  m = run(sc, 30, { ctl: { density: 0 } }); const lo = m.leaves;
  m = run(sc, 60, { ctl: { density: 1 } }); assert.ok(m.leaves > lo, `density: ${lo} → ${m.leaves}`);
  m = run(sc, 2, { ctl: { wind: 0, rain: 0 } }); assert.equal(m.sway, 0); assert.equal(m.rain, 0);
  m = run(sc, 2, { ctl: { wind: 1, rain: 1 } }); assert.equal(m.sway, M.WIND.SWAY[2]); assert.ok(m.rain >= 1, `rain ${m.rain}`);
  // the tiger knob at 0: no flanks; the eyes knob at 0: no eyes
  sc.reset(); m = run(sc, 60 * 60, { ctl: { tiger: 0, eyes: 0 } }); assert.equal(m.passes, 0); assert.equal(m.eyePairs, 0);
  // a clock jump: everything starts again
  const j0 = m.jumps; m = run(sc, 3, { t0: 90, beats0: 400 }); assert.equal(m.jumps, j0 + 1); assert.equal(m.crossStarts, 0);
  sc.dispose();
});
test('47 scene: the eyes button opens six pairs for 4 beats even at eyes 0, and no open pair snaps shut when it is pressed', async () => {
  const { sc } = await started();
  sc.reset(); let m = run(sc, 60 * 4, { ctl: { eyes: 0 } }); assert.equal(m.eyePairs, 0, 'eyes 0: none');
  sc.press(2, 0, 2); m = run(sc, 60, { ctl: { eyes: 0 } });
  assert.equal(m.triggerEyes, 1); assert.equal(m.eyePairs, M.EYES.MAX); assert.ok(m.eyesNow > 0.99, `open: ${m.eyesNow}`);
  m = run(sc, 60 * 3, { ctl: { eyes: 0 } }); assert.ok(m.eyesNow < 0.01, `closed again after 4 beats and the close: ${m.eyesNow}`);
  // at the top of the eyes knob, pressed while pairs are open: every frame's open values change by less than a step
  sc.reset(); run(sc, 60 * 2 + 10, { ctl: { eyes: 1 } });
  const at = () => new Map(sc.qa.view.eyeIds.map((id, j) => [id, sc.qa.view.open[j]]));
  const before = at();
  sc.press(2, 0, 2); run(sc, 1, { ctl: { eyes: 1 } });
  const after = at();
  assert.ok([...before.values()].some(o => o > 0.5), 'some pairs were open');
  // a pair still open keeps its card and its time; a closed one may make room
  for (const [id, o] of before) if (o > 0) assert.ok(after.has(id) && Math.abs(after.get(id) - o) < 0.2, `pair ${id}: ${o} -> ${after.get(id)}`);
  sc.dispose();
});
test('47 scene: no open pair of eyes ever vanishes: X pressed 2 and 3 times close together, at the default, at eyes 1 and on the build', async () => {
  const { sc } = await started();
  for (const [eyes, presses, gap] of [[0.5, 2, 60], [0.5, 3, 30], [1, 2, 60], [1, 3, 30]]) {
    sc.reset(); run(sc, 60 * 3, { ctl: { eyes } });
    let prev = new Map(), lost = [], made = 0;
    for (let f = 0; f < 60 * 12; f++) {
      if (f % gap === 0 && f / gap < presses) { sc.press(2, 0, 2); made++; }
      // a loud build from the second second: more pairs a bar
      run(sc, 1, { ctl: { eyes }, energy: () => ({ kick: 0, level: f > 60 ? 0.9 : 0.2, bands: { sub: 0.8, kick: 0.8 } }) });
      const now = new Map(sc.qa.view.eyeIds.map((id, j) => [id, sc.qa.view.open[j]]));
      for (const [id, o] of prev) if (o > 0.001 && !now.has(id)) lost.push(`${id} at ${o.toFixed(2)}`);
      prev = now;
    }
    assert.deepEqual(lost, [], `eyes ${eyes}, ${presses} presses ${gap} frames apart: open pairs dropped`);
    assert.equal(sc.qa.metrics.triggerEyes, made);
    assert.ok(sc.qa.view.eyeCount <= M.EYES.SLOTS);
  }
  sc.dispose();
});
test('47 scene: a crossing started mid-beat (Z) walks from the next beat: paws land on the beats, the stop on its bar\'s beat', async () => {
  const { sc } = await started();
  for (const bpm of [90, 120, 174]) {
    sc.reset(); run(sc, 30, { bpm, ctl: { tiger: 0 } });
    while (Math.abs(sc._b - Math.round(sc._b)) < 0.3) run(sc, 1, { bpm, ctl: { tiger: 0 } });   // the press lands between beats
    assert.ok(Math.abs(sc._b - Math.round(sc._b)) > 0.2, `pressed mid-beat (${sc._b.toFixed(2)})`);
    sc.press(1, 0, 1);
    const m = run(sc, 60 * 40, { bpm, ctl: { tiger: 0 } });
    assert.equal(m.crossings, 1, `${bpm} bpm: crossed`);
    const frame = bpm / 3600;   // a frame in beats: the most a landing seen on a frame can be off
    assert.ok(m.landOff <= frame + 1e-9, `${bpm} bpm: a paw landed ${m.landOff.toFixed(3)} beat off a beat`);
    assert.ok(m.stopOff <= frame + 1e-9, `${bpm} bpm: the stop ${m.stopOff.toFixed(3)} beat off a beat`);
  }
  sc.dispose();
});
test('47 scene: a drop during a verse pass: the flank (nearer) hurries out first, then the crossing walks; never both in the picture', async () => {
  const { sc } = await started();
  let m = run(sc, 60 * 12, { ctl: { tiger: 1 } });   // the first flank comes in after 2 bars at tiger 1
  let tries = 0; while (sc.qa.metrics.verseX === null && tries++ < 600) run(sc, 1, { ctl: { tiger: 1 } });
  assert.notEqual(sc.qa.metrics.verseX, null, 'a flank is passing');
  sc.press(1, 0, 1);
  let both = 0, waited = 0, crossed = false;
  for (let f = 0; f < 60 * 30; f++) {
    m = run(sc, 1, { ctl: { tiger: 1 } });
    const vIn = m.verseX !== null && Math.abs(m.verseX) < M.halfW(M.TIGER_Z.VERSE) + 2 * M.CROSS.SCALE, hIn = m.heroX !== null;
    if (vIn && hIn) both++;
    if (!hIn && !crossed) waited++; if (hIn) crossed = true;
  }
  assert.equal(both, 0, 'never both'); assert.ok(crossed, 'it crossed'); assert.ok(waited < 60 * 3, `waited ${waited} frames for the flank`);
  assert.equal(m.crossings, 1); assert.ok(m.slip < 1e-6);
  assert.ok(m.landOff <= 120 / 3600 + 1e-9 && m.stopOff <= 120 / 3600 + 1e-9, `after the wait, still on the beats: ${m.landOff} ${m.stopOff}`);
  sc.dispose();
});
const clean = (gl, live, what) => {
  assert.equal(live.size, 0, `${what}: left ${[...live].map(o => o.kind).join(', ')}`);
  assert.ok(!Object.prototype.hasOwnProperty.call(gl, 'createTexture'), `${what}: the context's own methods are back`);
};
test('47 failures: an incomplete target falls back to 8 bits or fails init cleanly; a throwing init and a stale compile leave the context clean', async () => {
  const a = fakeGL([960, 540], { fbStatus: i => (i === 0 ? 36054 : 36053) }), sa = createScene();
  await quiet(async () => { sa.init(a.gl, { width: 960, height: 540, seed: 1 }); for (let i = 0; i < 40 && !sa.qa.compiled; i++) await tick(); });
  run(sa, 2); assert.equal(sa.qa.view.floatTargets, false); sa.dispose(); clean(a.gl, a.live, 'after the fallback');
  const b = fakeGL([960, 540], { fbStatus: () => 36054 }), sb = createScene();
  await quiet(() => assert.throws(() => sb.init(b.gl, { width: 960, height: 540, seed: 1 }), /8-bit render target is incomplete/));
  clean(b.gl, b.live, 'after the failed init'); run(sb, 1); sb.dispose();
  const c = fakeGL([960, 540], { attrsThrow: true }), sc = createScene();
  await quiet(() => assert.throws(() => sc.init(c.gl, { width: 960, height: 540, seed: 1 }), /no attributes/));
  clean(c.gl, c.live, 'after the throw');
  const d = fakeGL(), sd = createScene();
  await quiet(async () => { sd.init(d.gl, { width: 960, height: 540, seed: 1 }); sd.dispose(); for (let i = 0; i < 10; i++) await tick(); });
  assert.equal(sd.qa.compiled, false, 'a disposed scene stays not ready'); clean(d.gl, d.live, 'disposed in flight');
});
test('47 conventions: clock time, seeded, three vendored, nothing fetched, the host owns the loop; the manifest and CONTROLS', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH], ['placeholder', PLACEHOLDER]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|https?:\/\/|TextureLoader|\.png|\.jpg/.test(src), `${name}: nothing downloaded`);
  }
  assert.ok(!/performance\.now/.test(MATH));
  assert.ok(!/setAnimationLoop|requestAnimationFrame/.test(SCENE)); assert.ok(!/\.style\b/.test(SCENE) && /R3\.setSize\(w, h, false\)/.test(SCENE));
  assert.match(SCENE, /new WebGLRenderer\(\{ canvas: gl\.canvas, context: gl/);
  assert.deepEqual([...SCENE.matchAll(/from '([^']+)'/g)].map(x => x[1]).sort(), ['./47-tiger-leaves-math.mjs', './47-tiger-placeholder.mjs', './host/three-kit.js', './vendor/three.module.js']);   // the kit: #554; the placeholder test (#609)
  assert.deepEqual([...PLACEHOLDER.matchAll(/from '([^']+)'/g)].map(x => x[1]).sort(), ['./47-tiger-leaves-math.mjs', './host/three-kit.js', './vendor/three.module.js']);   // on the kit (#635): its compileGuard
  assert.deepEqual([...MATH.matchAll(/from '([^']+)'/g)], [], 'the maths imports nothing (41\'s pieces are copied)');
  assert.equal(S.THREE_REVISION, '187'); assert.match(SCENE.slice(0, 1200), /three\.js r187/);
  assert.match(SCENE.slice(0, SCENE.indexOf('import {')), /output colour space/);
  assert.match(SCENE, /max\(c \+ \$\{DITHER\}, 0\.0\)/, 'dithered (the kit\'s ±0.5/255)'); assert.match(SCENE, /onShaderError/);
  // no names of people or works in the files (the brief's spirit is "a naive night-jungle painting")
  assert.match(SCENE, /a naive night-jungle painting/);
  assert.equal(checkControls(CONTROLS), null);
  assert.deepEqual(CONTROLS.map(c => c.name), ['beat', 'density', 'wind', 'rain', 'eyes', 'tiger', 'tigerNow', 'eyesOpen', 'part']);
  assert.ok(CONTROLS.find(c => c.name === 'density').amount, 'density is the amount (a fader)');
  assert.ok(CONTROLS.filter(c => c.kind === 'range').every(c => c.default === 0.5), 'the middle of every range is the normal look');
  assert.deepEqual(TRIGGERS.map(t => t.name), ['tigerNow', 'eyesOpen', 'part']); assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']);
  assert.equal(checkAdapter(HOST), null); assert.ok(!('47-tiger-leaves' in ADAPTERS));
  assert.deepEqual(HOST.drop, [32, 0], 'the drop hook on the 32-bar crossing'); assert.deepEqual(HOST.lanes, ['kick', 'hat']);
  const sc = createScene(); for (const k of ['init', 'resize', 'frame', 'press', 'release', 'dispose', 'reset', 'setRenderScale']) assert.equal(typeof sc[k], 'function', k);
});

// ---------------------------------------------------------------- the scene host's contract (cake42's stand-ins, copied)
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
async function boot(search) {
  const F = fakeGL([1920, 1080]);
  const win = fakeWin(`?s=47-tiger-leaves${search}`), doc = fakeDoc(F.gl, F.canvas);
  const host = await quiet(() => bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) }));
  for (let i = 0; i < 40 && !(win.__qa.tiger && win.__qa.tiger.compiled); i++) { await quiet(() => win.tick()); await tick(); }
  return { win, doc, host, ...F };
}
test('47 host: scene.html?s=47-tiger-leaves starts through bootHost with its own HOST; __qa.tiger, knobs, held states, dispose', async () => {
  const { win, doc, host, live } = await boot('&seed=3');
  assert.ok(!host.failed, String(host.errors)); assert.equal(host.scene, S.default);
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []);
  assert.equal(doc.title, '47 · Tiger in the Leaves');
  const q = win.__qa.tiger;
  assert.equal(q.compiled, true); assert.equal(q.three, '187'); assert.deepEqual(q.render, [960, 540], 'half scale');
  assert.deepEqual(q.knobs, { beat: 1, density: 2, wind: 3, rain: 4 });
  assert.match(doc.els.get('hud').textContent, /^47 tiger leaves · bar \d+\/16/);
  assert.equal(win.__qaNextDrop(3), 32);
  host.dispose(); assert.equal(win.pending, 0); assert.equal(live.size, 0);
  const h = await boot('&qaPhase=look&wind=0&beatGain=0');
  for (let i = 0; i < 3; i++) h.win.tick();
  assert.equal(h.win.__qa.tiger.part, 1); assert.ok(h.win.__qa.tiger.heroX !== null, 'the held look shows the tiger');
  assert.equal(h.win.__qa.tiger.sway, 0); assert.equal(h.win.__qa.beat.g, 0);
  h.host.dispose();
});

// the placeholder test (#609): the switch's parsing, and the parts at the budget's size (built in node: no GL call)
test('47 placeholder: ?placeholder= parsing; 299,570 triangles in 12 draws; the shadow map only when asked, off again on dispose', () => {
  assert.equal(partsOf(null), null); assert.equal(partsOf(''), null); assert.equal(partsOf('nope'), null);
  assert.deepEqual(partsOf('all'), PARTS); assert.deepEqual(partsOf('skin,nope,shadow'), ['skin', 'shadow']);
  const scene = new Scene(), renderer = { shadowMap: { enabled: false } };
  const ph = makePlaceholder(partsOf('all'), { scene, renderer });
  assert.equal(ph.counts.triangles, 0, 'nothing made until build() or warm()'); assert.equal(renderer.shadowMap.enabled, false);
  ph.build();
  assert.equal(60 * 1500 + 186 * 400 + 45056 + 90112 + 2, 299570, 'leaves front and deep, tiger, trunks, backdrop card');
  assert.equal(ph.counts.triangles, 299570); assert.equal(ph.counts.draws, 12); assert.equal(renderer.shadowMap.enabled, true);
  ph.update(1.5); ph.dispose();
  assert.equal(renderer.shadowMap.enabled, false); assert.equal(scene.children.length, 0);
  const noShadow = makePlaceholder(partsOf('leaves,skin,set,backdrop'), { scene, renderer }); noShadow.build();
  assert.equal(noShadow.counts.triangles, 299570); assert.equal(renderer.shadowMap.enabled, false);
  noShadow.dispose();
});
test('47 placeholder through the scene: ?placeholder=all warms, then draws at the budget, frees every GL object on dispose', async () => {
  const { gl, live, sc } = await started();
  run(sc, 2); assert.equal(sc.qa.view.placeholder, undefined, 'off: no placeholder key in the view');
  const ctl = { qa: { placeholder: ['leaves', 'skin', 'set', 'shadow', 'backdrop'] } };
  await quiet(async () => { for (let i = 0; i < 80 && !(sc.qa.view.placeholder && sc.qa.view.placeholder.ready); i++) { run(sc, 1, { ctl }); await tick(); } });
  run(sc, 3, { ctl });
  const v = sc.qa.view.placeholder;
  assert.equal(v.ready, true, 'warmed');
  assert.equal(v.triangles, 299570); assert.equal(v.draws, 12); assert.deepEqual(v.parts, ['leaves', 'skin', 'set', 'shadow', 'backdrop']);
  assert.ok(sc.qa.view.calls > 12, `the parts drawn (${sc.qa.view.calls} calls)`);
  await quiet(async () => { sc.dispose(); await tick(); });
  clean(gl, live, 'after the placeholder');
  assert.equal(sc.qa.glLive, 0);
});
test('47 placeholder, review 1 guarded: parts once and a new list; single-sided two-shell leaves; the seed moves the leaves', () => {
  assert.deepEqual(partsOf('leaves,leaves,skin'), ['leaves', 'skin']); assert.notEqual(partsOf('all'), PARTS); assert.deepEqual(partsOf('all'), PARTS);
  const leavesOf = seed => {
    const scene = new Scene(), ph = makePlaceholder(['leaves'], { scene, renderer: { shadowMap: { enabled: false } }, seed }); ph.build();
    const ims = scene.getObjectByName('placeholder').children.filter(o => o.isInstancedMesh);
    return { ph, ims, m: Array.from(ims[0].instanceMatrix.array) };
  };
  const a = leavesOf(1), b = leavesOf(2);
  assert.equal(a.ims.length, 2);
  for (const im of a.ims) {
    assert.equal(im.material.side, 0, 'FrontSide: single-sided (the skill, 1a)');
    const nz = im.geometry.attributes.normal.array, half = nz.length / 2;
    assert.ok(nz[2] === 1 && nz[half + 2] === -1, 'the front shell faces +z, the back -z');
    assert.equal(im.geometry.morphAttributes.position.length, 4);
  }
  assert.notDeepEqual(a.m, b.m, 'seed 2 places the leaves elsewhere than seed 1');
  assert.deepEqual(leavesOf(1).m, a.m, 'the same seed, the same places');
  a.ph.dispose(); b.ph.dispose();
});

// #639's box run: built on its first drawn frame, the placeholder held the clock up 375 ms (a late click). Now it is
// made in small tasks while the picture stays black. Its first shown frame must make no more GL work than 47's own
// first shown frame does (47's final quad sends its buffers then): no compile, no texture storage, no mipmaps, and no
// more buffer data or new GL objects than 47 alone. Snapshot before each frame, so the first shown one is the one
// judged (review 4); with the warm's hidden frame taken out, this fails (the shadow map's programs and target)
const HEAVY = ['compileShader', 'linkProgram', 'texStorage2D', 'texImage2D', 'texStorage3D', 'texImage3D', 'generateMipmap', 'renderbufferStorage', 'bufferData'];
const drawsOf = calls => (calls.drawElements || 0) + (calls.drawArrays || 0) + (calls.drawElementsInstanced || 0) + (calls.drawArraysInstanced || 0);
// the frames until the first shown one (the view says so after the frame), each frame's GL work beside it
async function firstShown(sc, calls, live, ctl, shown) {
  const snap = () => ({ ...Object.fromEntries(HEAVY.map(k => [k, calls[k] || 0])), live: live.size, draws: drawsOf(calls) });
  const delta = (x, y) => Object.fromEntries(Object.keys(x).map(k => [k, y[k] - x[k]]));
  let frames = 0, drawnWhileWaiting = 0, first = null;
  await quiet(async () => {
    for (let i = 0; i < 160 && !first; i++) {
      const s0 = snap(); run(sc, 1, { ctl }); frames++;
      const d = delta(s0, snap());
      if (shown()) first = d; else drawnWhileWaiting += d.draws;   // ready flips between frames (a task), never inside one
      await tick();
    }
  });
  return { frames, drawnWhileWaiting, first };
}
test('47 placeholder, the load hitch (#639): warmed in tasks while black; its first shown frame makes no more GL work than 47 alone', async () => {
  const base = await started();   // started() stops on the last black frame: the next one is 47's first shown frame
  const b = await firstShown(base.sc, base.calls, base.live, {}, () => true);
  await quiet(async () => { base.sc.dispose(); await tick(); });
  const { gl, live, calls, sc } = await started();
  const ctl = { qa: { placeholder: ['leaves', 'skin', 'set', 'shadow', 'backdrop'] } };
  const r = await firstShown(sc, calls, live, ctl, () => !!(sc.qa.view.placeholder && sc.qa.view.placeholder.ready));
  const v = sc.qa.view.placeholder;
  assert.ok(r.first, `warmed within ${r.frames} frames`);
  assert.equal(r.drawnWhileWaiting, 0, 'black while it warms: no frame draws anything (the hidden frame is drawn in a task, not a frame)');
  assert.ok(r.first.draws >= 12 + b.first.draws, `the parts drawn on the first shown frame (${r.first.draws} draws, 47 alone ${b.first.draws})`);
  for (const k of ['compileShader', 'linkProgram', 'texStorage2D', 'texImage2D', 'texStorage3D', 'texImage3D', 'generateMipmap', 'renderbufferStorage'])
    assert.equal(r.first[k], 0, `the first shown frame: no ${k} (47 alone: ${b.first[k]})`);
  // 47's own scene sends its buffers on its first drawn frame; with the placeholder that frame was the hidden one
  assert.ok(r.first.bufferData <= b.first.bufferData, `buffer data on the first shown frame: ${r.first.bufferData}, 47 alone ${b.first.bufferData}`);
  assert.ok(r.first.live <= b.first.live, `new GL objects on the first shown frame: ${r.first.live}, 47 alone ${b.first.live}`);
  assert.deepEqual(v.warm.steps.slice(-6), ['compile', 'upload backdrop', 'upload morphs', 'upload morphs', 'upload bones', 'hidden frame'], 'the compile, the uploads, then the hidden frame, each its own task');
  const h0 = Object.fromEntries(HEAVY.map(k => [k, calls[k] || 0])), l0 = live.size;
  run(sc, 30, { ctl });
  assert.deepEqual(Object.fromEntries(HEAVY.map(k => [k, (calls[k] || 0) - h0[k]])), Object.fromEntries(HEAVY.map(k => [k, 0])), 'and none on the 30 frames after');
  assert.equal(live.size, l0);
  await quiet(async () => { sc.dispose(); await tick(); });
  clean(gl, live, 'after the placeholder');
});
// review 4: in r187 the bone and morph textures were not uploaded in their own tasks (a Skeleton has no isSkeleton; a
// morph texture at version 0 is skipped by initTexture), so all three landed in the hidden frame. Each upload task
// must allocate its texture's storage itself, and the hidden frame only the shadow map's
test('47 placeholder, the warm in r187: the backdrop, each morph texture and the bone texture upload in their own tasks', async () => {
  const F = fakeGL([960, 540]), tracked = trackGL(F.gl);
  const R = new WebGLRenderer({ canvas: F.canvas, context: F.gl }), scene = new Scene(), cam = new PerspectiveCamera(40, 16 / 9, 0.1, 100);
  const ph = makePlaceholder(PARTS, { scene, renderer: R });
  const per = [], storage = () => (F.calls.texStorage2D || 0) + (F.calls.texImage2D || 0);
  let last = storage(), name = null;
  const task = next => { if (name !== null) per.push([name, storage() - last]); last = storage(); name = next; return new Promise(r => setTimeout(r, 0)); };
  await quiet(() => ph.warm({ camera: cam, target: () => null, task }));
  per.push([name, storage() - last]);
  assert.equal(ph.ready, true);
  const of = n => per.filter(([k]) => k === n).map(([, c]) => c);
  assert.deepEqual(of('upload backdrop'), [1], 'the backdrop: its storage in its task');
  assert.deepEqual(of('upload morphs'), [1, 1], 'each leaf mesh\'s morph texture in its task');
  assert.deepEqual(of('upload bones'), [1], 'the bone texture in its task');
  assert.ok(of('hidden frame')[0] <= 2, `the hidden frame: the shadow map's target at most, its two textures (${of('hidden frame')[0]})`);
  ph.dispose(); R.dispose(); tracked.release();
});
test('47 placeholder, the load hitch: a dispose while it warms stops the warm; nothing is left', async () => {
  const { gl, live, sc } = await started();
  const ctl = { qa: { placeholder: ['leaves', 'skin', 'backdrop'] } };
  await quiet(async () => { run(sc, 1, { ctl }); await tick(); await tick(); sc.dispose(); for (let i = 0; i < 30; i++) await tick(); });
  clean(gl, live, 'disposed mid-warm');
  assert.equal(sc.qa.glLive, 0);
});

// ---------------------------------------------------------------- stage 2a: the tiger's loader (#609)
// 47-tiger-leaves-glb.mjs is stage 4's module; 2a puts in the tiger's loader (the turntable uses it, the scene not yet).
// A small binary glTF (one triangle, one material, no image: node cannot decode one) stands in for export.py's tiger.glb
// a binary glTF as export.py writes one: a JSON chunk and a BIN chunk (a data: URI would go through three's FileLoader,
// which needs the browser's ProgressEvent)
const GLB = () => {
  const bin = Buffer.concat([Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer), Buffer.from(new Uint16Array([0, 1, 2, 0]).buffer)]);
  const json = Buffer.from(JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'tiger', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ name: 'tiger', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.75 }, emissiveFactor: [0.78, 0.78, 0.78] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
    buffers: [{ byteLength: bin.length }] }));
  const pad = (b, c) => Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4, c)]);
  const J = pad(json, 0x20), B = pad(bin, 0);
  const head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + J.length + 8 + B.length, 8);
  jh.writeUInt32LE(J.length, 0); jh.writeUInt32LE(0x4e4f534a, 4); bh.writeUInt32LE(B.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  const all = Buffer.concat([head, jh, J, bh, B]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
};
function glbStage() {
  const F = fakeGL([640, 400]), tracked = trackGL(F.gl);
  const renderer = new WebGLRenderer({ canvas: F.canvas, context: F.gl }), scene = new Scene(), camera = new PerspectiveCamera(30, 1.6, 0.05, 100);
  return { ...F, tracked, renderer, scene, camera, base: { url: '/t/tiger.glb', renderer, scene, camera, fetchBytes: async () => GLB() } };
}
// the stand-in parsed by three, then given the colour map node cannot decode from a JPEG: a 2x2 DataTexture in its place
const withMap = (then = () => {}) => async (bytes, base) => {
  const gltf = await new GLTFLoader().parseAsync(bytes, base);
  const tex = new DataTexture(new Uint8Array(16).fill(200), 2, 2); tex.name = 'tiger_col'; tex.needsUpdate = true;
  gltf.scene.traverse(o => { if (o.isMesh) { o.material.map = tex; o.material.emissiveMap = tex; } });
  then(); return gltf;
};
test('47 tiger glb (2a): loaded, then warmed one step a task (add, the uploads, compile, hidden frame); counted in three; freed to nothing', async () => {
  const S2 = glbStage(); const seen = [];
  const got = await quiet(() => loadTiger({ ...S2.base, task: name => { seen.push(name); return new Promise(r => setTimeout(r, 0)); } }));
  assert.deepEqual(got.stats.steps, ['add', 'compile', 'hidden frame'], 'no texture in the stand-in: no upload step');
  assert.deepEqual(seen, got.stats.steps, 'each step its own task');
  assert.equal(got.stats.stepMs.length, 3); assert.ok(got.stats.longestMs >= 0 && got.stats.ms >= got.stats.loadMs);
  assert.ok(got.root.visible && got.root.parent === S2.scene, 'shown, in the caller\'s scene');
  assert.deepEqual({ ...got.counts, textures: got.counts.textures.length }, { triangles: 1, vertices: 3, meshes: 1, bones: 0, materials: 1, textures: 0 });
  freeTiger(got.root); assert.equal(S2.scene.children.length, 0);
  S2.renderer.dispose(); S2.tracked.release(); assert.equal(S2.live.size, 0, 'every GL object freed');
});
test('47 tiger glb (2a): a texture is uploaded in its own task, before the compile (review 1)', async () => {
  const S2 = glbStage(); const uploads = [];
  const init = S2.renderer.initTexture.bind(S2.renderer); S2.renderer.initTexture = t => { uploads.push(t.name); init(t); };
  const got = await quiet(() => loadTiger({ ...S2.base, parse: withMap() }));
  assert.deepEqual(got.stats.steps, ['add', 'upload tiger_col', 'compile', 'hidden frame']);
  assert.deepEqual(uploads, ['tiger_col'], 'once, though two slots hold it');
  assert.deepEqual(got.counts.textures, [{ name: 'tiger_col', size: [2, 2] }]);
  freeTiger(got.root); S2.renderer.dispose(); S2.tracked.release(); assert.equal(S2.live.size, 0, 'every GL object freed');
});
// 2c's review 2: a 2048 px picture in one upload took 27-33 ms, up to 98 ms with Cycles on the GPU (frame.mjs --loads);
// a big one goes in strips, each its own task, its rows read on the CPU and uploaded from their bytes into a copy that
// takes its place (a plain object stands in for the ImageBitmap node does not have, a stand-in reader for the canvas)
test('47 tiger glb (2c): a big picture uploads in strips, a task each, into a copy that takes its place in every slot', async () => {
  const S2 = glbStage(); const copies = [], gens = [];
  const copy = S2.renderer.copyTextureToTexture.bind(S2.renderer);
  S2.renderer.copyTextureToTexture = (src, dst, region, pos) => { copies.push([src.isDataTexture && src.image.height, region, pos.y]); gens.push(dst.mipmapsAutoUpdate); return copy(src, dst, region, pos); };
  const big = (bytes, base) => withMap()(bytes, base).then(g => {
    const t = new Texture({ width: 2048, height: 2048 }); t.name = 'tiger_col'; t.flipY = false; t.colorSpace = 'srgb';
    g.scene.traverse(o => { if (o.isMesh) { o.material.map = t; o.material.emissiveMap = t; } }); return g; });
  const read = [];
  const readRows = (image, y, h) => { read.push([y, h]); return new Uint8Array(image.width * h * 4).fill(y >> 8); };
  const got = await quiet(() => loadTiger({ ...S2.base, parse: big, readRows }));
  assert.deepEqual(read, Array.from({ length: 8 }, (_, i) => [i * 256, 256]), 'each strip\'s rows read once, from the CPU');
  const rows = Array.from({ length: 8 }, (_, i) => `upload tiger_col rows ${i * STRIP_ROWS}-${(i + 1) * STRIP_ROWS}`);
  assert.equal(STRIP_ROWS, 256); assert.ok(STRIP_PX < 2048);
  assert.deepEqual(got.stats.steps, ['add', 'allocate tiger_col', ...rows, 'compile', 'hidden frame']);
  assert.deepEqual(copies, Array.from({ length: 8 }, (_, i) => [256, null, i * 256]), 'each strip uploaded from its bytes, in place');
  assert.deepEqual(gens, [false, false, false, false, false, false, false, true], 'the mip levels made with the last strip only');
  let m; got.root.traverse(o => { if (o.isMesh) m = o.material; });
  assert.ok(m.map.isDataTexture && m.map === m.emissiveMap, 'the copy in both slots');
  assert.equal(m.map.name, 'tiger_col'); assert.equal(m.map.colorSpace, 'srgb'); assert.equal(m.map.flipY, false);
  assert.deepEqual(got.counts.textures, [{ name: 'tiger_col', size: [2048, 2048] }]);
  freeTiger(got.root); S2.renderer.dispose(); S2.tracked.release(); assert.equal(S2.live.size, 0, 'every GL object freed');
});
// 2c's review 3: a big picture's bitmap is closed once its strips are up (unless the caller keeps it), on a drop or a
// throw, and freeTiger closes every bitmap it frees; a flipped picture's strips go up flipped, placed from the bottom
const picture = (width, height) => ({ width, height, closed: 0, close() { this.closed++; } });
const withPicture = (img, flipY = false, extra = null) => (bytes, base) => withMap()(bytes, base).then(g => {
  const t = new Texture(img); t.name = 'tiger_col'; t.flipY = flipY; t.colorSpace = 'srgb';
  g.scene.traverse(o => { if (o.isMesh) { o.material.map = t; o.material.emissiveMap = extra || t; } }); return g; });
const rowsOf = (image, y, h) => { const b = new Uint8Array(image.width * h * 4); for (let r = 0; r < h; r++) { b[r * image.width * 4] = (y + r) & 255; b[r * image.width * 4 + 1] = (y + r) >> 8; } return b; };
test('47 tiger glb (2c): every detached bitmap is closed: after its strips, on a drop, on a throw, and by freeTiger', async () => {
  { const S2 = glbStage(), img = picture(2048, 2048);
    const got = await quiet(() => loadTiger({ ...S2.base, parse: withPicture(img), readRows: rowsOf }));
    assert.equal(img.closed, 1, 'closed once its strips are up');
    freeTiger(got.root); S2.renderer.dispose(); S2.tracked.release(); assert.equal(S2.live.size, 0); }
  { const S2 = glbStage(), img = picture(2048, 2048);
    const got = await quiet(() => loadTiger({ ...S2.base, parse: withPicture(img), readRows: rowsOf, keepPictures: true }));
    let m; got.root.traverse(o => { if (o.isMesh) m = o.material; });
    assert.equal(img.closed, 0, 'kept for the caller'); assert.equal(m.map.userData.picture, img);
    freeTiger(got.root); assert.ok(img.closed >= 1, 'freeTiger closes the kept one'); S2.renderer.dispose(); S2.tracked.release(); }
  { const S2 = glbStage(), img = picture(2048, 2048), guard = compileGuard(), my = guard.next(); let n = 0;
    const got = await quiet(() => loadTiger({ ...S2.base, guard, my, parse: withPicture(img), readRows: rowsOf,
      task: name => { if (/rows 768/.test(name)) guard.drop(); n++; return new Promise(r => setTimeout(r, 0)); } }));
    assert.equal(got, null, 'dropped mid-strip'); assert.ok(img.closed >= 1, 'its bitmap closed (twice is harmless)'); assert.equal(S2.scene.children.length, 0);
    S2.renderer.dispose(); S2.tracked.release(); assert.equal(S2.live.size, 0, 'the half-filled copy freed'); }
  { const S2 = glbStage(), img = picture(2048, 2048); const init = S2.renderer.initTexture.bind(S2.renderer);
    S2.renderer.initTexture = t => { if (t.isDataTexture && t.name === 'tiger_col') throw new Error('allocate broke'); return init(t); };
    await assert.rejects(quiet(() => loadTiger({ ...S2.base, parse: withPicture(img), readRows: rowsOf })), /allocate broke/);
    assert.ok(img.closed >= 1, 'closed on the throw (twice is harmless)'); assert.equal(S2.scene.children.length, 0);
    S2.renderer.dispose(); S2.tracked.release(); assert.equal(S2.live.size, 0); }
  { const S2 = glbStage(), small = picture(512, 512);
    const got = await quiet(() => loadTiger({ ...S2.base, parse: withPicture(small) }));
    assert.equal(small.closed, 0, 'a small picture stays with its texture'); assert.ok(got.stats.steps.includes('upload tiger_col'));
    freeTiger(got.root); assert.ok(small.closed >= 1, 'freeTiger closes it'); S2.renderer.dispose(); S2.tracked.release(); }
});
test('47 tiger glb (2c): a flipped picture goes up in strips flipped on the CPU, placed from the bottom', async () => {
  const S2 = glbStage(), img = picture(2048, 512), up = [];
  const copy = S2.renderer.copyTextureToTexture.bind(S2.renderer);
  S2.renderer.copyTextureToTexture = (src, dst, region, pos) => {
    const d = src.image.data, w = src.image.width, row = r => d[r * w * 4] + 256 * d[r * w * 4 + 1];
    up.push([pos.y, row(0), row(src.image.height - 1)]); return copy(src, dst, region, pos);
  };
  const got = await quiet(() => loadTiger({ ...S2.base, parse: withPicture(img, true), readRows: rowsOf }));
  assert.deepEqual(up, [[256, 255, 0], [0, 511, 256]], 'the top strip at the bottom, each strip\'s rows reversed');
  let m; got.root.traverse(o => { if (o.isMesh) m = o.material; });
  assert.equal(m.map.flipY, false, 'the copy uploads its bytes as they are'); assert.equal(m.map.userData.flipped, true);
  const flat = await quiet(() => loadTiger({ ...glbStage().base, parse: withPicture(picture(2048, 512), false), readRows: rowsOf }));
  assert.ok(flat.root, 'an unflipped picture loads as before');
  freeTiger(got.root); S2.renderer.dispose(); S2.tracked.release();
});
test('47 tiger glb (2a): a throw at the upload, the compile or the frame frees what it made, gives the canvas back, and rethrows (review 1)', async () => {
  const breaks = {
    upload: r => { r.initTexture = () => { throw new Error('upload broke'); }; },
    'compile call': r => { r.compileAsync = () => { throw new Error('compile broke'); }; },
    'compile answer': r => { r.compileAsync = () => Promise.reject(new Error('compile broke late')); },
    frame: r => { r.render = () => { throw new Error('frame broke'); }; },
  };
  for (const [where, brk] of Object.entries(breaks)) {
    const S2 = glbStage(); brk(S2.renderer);
    const target = { isWebGLRenderTarget: true }; let set = [];
    const setRT = S2.renderer.setRenderTarget.bind(S2.renderer); S2.renderer.setRenderTarget = t => { set.push(t); if (!t) setRT(null); };
    await assert.rejects(quiet(() => loadTiger({ ...S2.base, parse: withMap(), target: () => target })), /broke/, where);
    assert.equal(S2.scene.children.length, 0, `nothing left in the scene (${where})`);
    assert.equal(set.at(-1) ?? null, null, `the canvas given back (${where})`);
    S2.renderer.dispose(); S2.tracked.release();
  }
});
test('47 tiger glb (2a): left during the parse, or by the caller\'s guard, the load is dropped (review 1)', async () => {
  { const S2 = glbStage(); let left = false;
    const got = await quiet(() => loadTiger({ ...S2.base, stale: () => left, parse: withMap(() => { left = true; }) }));
    assert.equal(got, null); assert.equal(S2.scene.children.length, 0); S2.renderer.dispose(); S2.tracked.release(); }
  for (const cut of [0, 1, 2, 3]) {
    const S2 = glbStage(), guard = compileGuard(), my = guard.next(); let n = 0;
    const got = await quiet(() => loadTiger({ ...S2.base, guard, my, parse: withMap(), task: () => { if (n++ === cut) guard.drop(); return new Promise(r => setTimeout(r, 0)); } }));
    assert.equal(got, null, `the guard dropped at step ${cut}`); assert.equal(S2.scene.children.length, 0);
    S2.renderer.dispose(); S2.tracked.release();
  }
});
test('47 tiger glb (2a): left while compileAsync is in flight, by stale() or the guard, dropped with no further task (review 2)', async () => {
  for (const how of ['stale', 'guard']) {
    const S2 = glbStage(), guard = compileGuard(), my = guard.next(); let left = false, answer, renders = 0;
    S2.renderer.compileAsync = () => new Promise(r => { answer = r; });
    const render = S2.renderer.render.bind(S2.renderer); S2.renderer.render = (...a) => { renders++; return render(...a); };
    const tasks = [];
    const going = quiet(() => loadTiger({ ...S2.base, guard, my, stale: () => left, parse: withMap(), task: name => { tasks.push(name); return new Promise(r => setTimeout(r, 0)); } }));
    while (!answer) await new Promise(r => setTimeout(r, 0));   // the compile asked for, its answer not yet in
    if (how === 'stale') left = true; else guard.drop();
    answer();
    assert.equal(await going, null, how);
    assert.equal(tasks.length, 3, `no task after the compile (${how}): add, upload, compile`);
    assert.equal(renders, 0, `no hidden frame drawn (${how})`); assert.equal(S2.scene.children.length, 0, `nothing left (${how})`);
    S2.renderer.dispose(); S2.tracked.release();
  }
});
test('47 tiger glb (2a): a load the caller has left is dropped at every step and leaves nothing in the scene', async () => {
  for (const cut of [0, 1, 2, 3, 'fetch']) {   // the four tasks (add, upload, compile, hidden frame), and the fetch
    const S2 = glbStage(); let n = 0, left = false;
    const got = await quiet(() => loadTiger({ ...S2.base, parse: withMap(), stale: () => left, task: () => { if (n++ === cut) left = true; return new Promise(r => setTimeout(r, 0)); },
      fetchBytes: async () => { if (cut === 'fetch') left = true; return GLB(); } }));
    assert.equal(got, null, `left at step ${cut}`); assert.equal(S2.scene.children.length, 0, `nothing left in the scene (step ${cut})`);
    S2.renderer.dispose(); S2.tracked.release();
  }
});
test('47 tiger glb (2a): the map slots it uploads; the budget the turntable holds the file to (the brief, as proposed on #609)', () => {
  const t1 = new Texture(), t2 = new Texture(), m = new MeshStandardMaterial({ map: t1, emissiveMap: t1, normalMap: t2 });
  assert.deepEqual(texturesOf(m), [t1, t1, t2]);
  assert.deepEqual(BUDGET, { triangles: 45000, bones: 48, texturePx: 2048, fileBytes: 5 * 1024 * 1024, taskMs: 50, loadMs: 1000 });
  const GLBSRC = read('47-tiger-leaves-glb.mjs');
  assert.deepEqual([...GLBSRC.matchAll(/from '([^']+)'/g)].map(x => x[1]).sort(), ['./47-tiger-leaves-math.mjs', './host/three-kit.js', './vendor/GLTFLoader.js', './vendor/three.module.js'], 'three itself for the strip upload\'s copy (2c review 2); 47\'s maths for the jungle (stage 4)');
  assert.ok(!/Math\.random\(|Date\.now\(/.test(GLBSRC));
  // stage 4: the scene imports it only with ?jungle=glb (a dynamic import), never at the top, so the default loads no file
  assert.ok(!/^import[^;]*47-tiger-leaves-glb/m.test(SCENE), 'no static import of the Blender path');
  assert.equal([...SCENE.matchAll(/import\('\.\/47-tiger-leaves-glb\.mjs'\)/g)].length, 1, 'one dynamic import, behind the switch');
  assert.match(SCENE, /if \(ready && Q\.jungle === 'glb' && !JG\)/, 'only with ?jungle=glb');
});
// the file itself lives on the side branch (the brief: the files of stages 2 and 3 are not on main): checked when it is here
const SIDE = new URL('../../../experiments/assets/47/tiger.json', import.meta.url);   // the shipped json (stage 4; review 1 of #691: out/ is not on the box)
test('47 tiger glb (2a): tiger.json within the budget, when the file is in this checkout', { skip: !fs.existsSync(SIDE) && 'experiments/assets/47/ is not here' }, () => {
  const J = JSON.parse(fs.readFileSync(SIDE, 'utf8'));
  assert.ok(J.triangles <= BUDGET.triangles && J.bones <= BUDGET.bones && J.bytes <= BUDGET.fileBytes, JSON.stringify({ t: J.triangles, b: J.bones, bytes: J.bytes }));
  for (const t of J.textures) assert.ok(Math.max(...t.size) <= BUDGET.texturePx, t.name);
  // the coat first; stage 3 adds the mouth's three flat materials (the cavity, the tongue, the teeth)
  assert.ok(['tiger', 'tiger,tiger_cavity,tiger_tongue,tiger_teeth'].includes(J.materials.join()), J.materials.join());
  const coat = J.materialDetail ? J.materialDetail.find(m => m.name === 'tiger') : J;
  assert.deepEqual(coat.emissiveFactor, [0.78, 0.78, 0.78]);
  assert.ok(J.attributes.includes('TANGENT'), 'tangents written: the normal map read in the space it was baked in (review 1)');
  assert.equal(J.doubleSided, false, 'single-sided (the webgl-scene skill, 1a; review 1)');
});

// ---------------------------------------------------------------- stage 2b: the leaves as models (#609)
test('47 tiger glb (2b): the budget the leaf turntable holds the leaves to (#609\'s proposal: two shells, four keys)', () => {
  assert.deepEqual(LEAF_BUDGET, { front: 1500, deep: 400, keys: ['curl', 'droop', 'gust', 'push'], textures: 2, texturePx: 2048, taskMs: 50, loadMs: 1000,
    fileBytes: 6 * 1024 * 1024, sceneBytes: 12 * 1024 * 1024 });
});
const LEAVES_JSON = new URL('../../../experiments/assets/47/leaves.json', import.meta.url);   // the shipped json (stage 4; review 1 of #691: out/ is not on the box)
test('47 tiger glb (2b): leaves.json, one leaf of each kind in two sizes, within the budget, when the file is here', { skip: !fs.existsSync(LEAVES_JSON) && 'experiments/assets/47/ is not here' }, () => {
  const J = JSON.parse(fs.readFileSync(LEAVES_JSON, 'utf8'));
  const kinds = ['banana', 'fan', 'monstera', 'sword', 'fern', 'round'];
  // stage 4 (#656): three variants of each kind, variant 0 without a suffix (leaf_model.node_name)
  assert.equal(J.variants, 3); assert.equal(J.translucency, 0.15, 'leaf_paint\'s share, the moon through the leaf');
  const vs = v => (v ? `_v${v}` : '');
  assert.deepEqual(J.nodes.slice().sort(), kinds.flatMap(k => [0, 1, 2].flatMap(v => [`leaf_${k}${vs(v)}`, `leaf_${k}_light${vs(v)}`])).sort());
  for (const k of kinds) for (const v of [0, 1, 2]) {
    assert.ok(J.nodeTriangles[`leaf_${k}${vs(v)}`] <= LEAF_BUDGET.front, k); assert.ok(J.nodeTriangles[`leaf_${k}_light${vs(v)}`] <= LEAF_BUDGET.deep, `${k} light`);
  }
  assert.deepEqual(J.shapeKeys, LEAF_BUDGET.keys);
  assert.deepEqual(J.textures.map(t => t.name), ['leaf_col', 'leaf_nrm'], 'one sheet for every kind and both sizes, and the beads\' normals (#656)'); assert.ok(J.bytes <= LEAF_BUDGET.fileBytes);
  // with the tiger's file, when it is here too: the scene's files within #638's 12 MB (review 2)
  if (fs.existsSync(SIDE)) { const T = JSON.parse(fs.readFileSync(SIDE, 'utf8')); assert.ok(J.bytes + T.bytes <= LEAF_BUDGET.sceneBytes, `${J.bytes + T.bytes} bytes`); }
  // the sheet's layout for stage 4, in glTF's UVs (review 1: the words had it upside down)
  assert.deepEqual(J.sheet, { fronts: { u: [0, 0.5], v: [0.5, 1] }, russetDv: -0.5, undersideDu: 0.5 });
  assert.ok(J.attributes.includes('_STEM'), 'how far each point is from the stem, for the tip\'s lag');
  assert.deepEqual(J.materials, ['leaf']); assert.equal(J.doubleSided, false, 'single-sided (the webgl-scene skill, 1a)');
  for (const t of J.textures) assert.ok(Math.max(...t.size) <= LEAF_BUDGET.texturePx, t.name);
});

// ---------------------------------------------------------------- stage 2c: the jungle's still parts and the frame (#609)
test('47 tiger glb (2c): the budget the frame is held to (#609\'s proposal: the whole frame at density 1, #638\'s files)', () => {
  assert.deepEqual(FRAME_BUDGET, { triangles: 300000, texturePx: 2048, taskMs: 50, loadMs: 1000, fileBytes: 6 * 1024 * 1024, sceneBytes: 12 * 1024 * 1024 });
});
test('47 tiger glb (2c): stage 1\'s measure (shared by compare.mjs and frame.mjs): black, orange, the darkest tenth', () => {
  // four pixels: black, luma 8 (grey 8), the tiger's orange, white; the darkest tenth of four is none, so 0 / 0
  const px = Buffer.from([0, 0, 0, 8, 8, 8, 232, 134, 42, 255, 255, 255]);
  const m = measure(px);
  assert.equal(m.black8, 50); assert.equal(m.black20, 50); assert.equal(m.orange, 25);
  const ten = Buffer.alloc(30); for (let i = 0; i < 10; i++) ten.fill(10 * i, 3 * i, 3 * i + 3);
  assert.ok(Math.abs(measure(ten).dark10 - 0) < 1e-6, 'the darkest tenth of ten greys 0..90 is the 0');
});
test('47 tiger glb (2c): where() splits every differing pixel, the frame\'s border too (review 1: outline + inside = differ)', () => {
  // 6x6 grey 100; three differs by 60 at a corner (0,0), an edge pixel (5,2), and the middle (2,2) darker; black at (5,4)
  const W = 6, H = 6, a = Buffer.alloc(W * H * 3, 100), b = Buffer.from(a);
  const set = (B, x, y, v) => B.fill(v, (y * W + x) * 3, (y * W + x) * 3 + 3);
  set(b, 0, 0, 160); set(b, 5, 2, 160); set(b, 2, 2, 40); set(a, 5, 4, 0); set(b, 5, 4, 0);
  const w = where(a, b, W, H);
  assert.equal(w.outline + w.inside, differ(a, b)); assert.equal(differ(a, b), 3);
  assert.equal(w.outline, 1, '(5,2) is within 2 px of the black (5,4)'); assert.equal(w.inside, 2); assert.equal(w.darker, 1);
});
const JUNGLE_JSON = new URL('../../../experiments/assets/47/jungle.json', import.meta.url);   // the shipped json (stage 4; review 1 of #691: out/ is not on the box)
test('47 tiger glb (2c): jungle.json, the trunks, vines, ground and the owl, within the budget, when the file is here', { skip: !fs.existsSync(JUNGLE_JSON) && 'experiments/assets/47/ is not here' }, () => {
  const J = JSON.parse(fs.readFileSync(JUNGLE_JSON, 'utf8'));
  assert.deepEqual(J.nodes.slice().sort(), ['jungle_ground', 'jungle_owl', 'jungle_trunk_0', 'jungle_trunk_1', 'jungle_trunk_2', 'jungle_vines']);
  assert.equal(Object.values(J.nodeTriangles).reduce((a, b) => a + b, 0), J.triangles);
  assert.deepEqual(J.materials, ['forest', 'watcher']); assert.deepEqual(J.shapeKeys, ['blink', 'blink_half', 'look_l', 'look_r', ...J.vines.keys], 'the owl\'s keys (the brief, section 6; the lids in two: review 1), and the vines\' swing (stage 4)');
  assert.ok(J.vines.keys.length >= 1 && J.vines.weights.every(w => w.length === J.vines.keys.length), 'each frame a weight a key');
  assert.equal(J.vines.weights.length, J.vines.fpb * J.vines.beats, 'the bar\'s frames');
  // every material's own reads, and every mesh with a normal-mapped material carries tangents (review 1: the first
  // test read the first material and the union of the meshes' attributes)
  for (const d of J.materialDetail) assert.equal(d.doubleSided, false, `${d.name} single-sided (the webgl-scene skill, 1a)`);
  assert.deepEqual(Object.fromEntries(J.materialDetail.map(d => [d.name, d.emissiveFactor])), { forest: [0, 0, 0], watcher: [1, 1, 1] }, 'the forest has no glow, the owl\'s map glows at 1');
  const normal = new Set(J.materialDetail.filter(d => d.normalMap).map(d => d.name));
  assert.ok(normal.has('forest'));
  for (const m of J.meshDetail) if (m.materials.some(n => normal.has(n))) assert.ok(m.attributes.includes('TANGENT'), `${m.name}: tangents for its normal map`);
  assert.equal(J.emissiveFactor, undefined, 'no file-wide emission for a file of two materials');
  // the lids, from the keys (jungle_model.lid_curve): open at rest, shut at the end, never inside the eyeball, and
  // no step of a tenth shuts more than a quarter of the eye (review 1: one 90-degree key snapped from open to 88 % shut)
  const C = J.lids.curve;
  assert.deepEqual(J.lids.keys, ['blink_half', 'blink']); assert.equal(C.length, 11);
  assert.equal(C[0].open, 1); assert.equal(C[C.length - 1].open, 0);
  for (let i = 1; i < C.length; i++) {
    assert.ok(C[i].open <= C[i - 1].open + 1e-9, `shut ${C[i].shut}: never opens again on the way`);
    assert.ok(C[i - 1].open - C[i].open <= 0.25, `shut ${C[i].shut}: ${C[i - 1].open} -> ${C[i].open}, no snap`);
  }
  for (const c of C) assert.ok(c.leastR >= 1, `shut ${c.shut}: a lid at ${c.leastR} eyeball radii, inside the eye`);
  for (const t of J.textures) assert.ok(Math.max(...t.size) <= FRAME_BUDGET.texturePx, t.name);
  assert.ok(Math.max(...J.backdrop.size) <= FRAME_BUDGET.texturePx); assert.ok(J.bytes <= FRAME_BUDGET.fileBytes);
  assert.equal(J.backdrop.card.z, -6); assert.equal(J.backdrop.card.gain, 0.22);
  // the whole frame at density 1 with 2b's leaves at 47's layout and 2a's tiger, when their files are here too
  if (fs.existsSync(SIDE) && fs.existsSync(LEAVES_JSON)) {
    const T = JSON.parse(fs.readFileSync(SIDE, 'utf8')), L = JSON.parse(fs.readFileSync(LEAVES_JSON, 'utf8'));
    const KINDS = ['banana', 'fan', 'monstera', 'sword', 'fern', 'round'];
    const leaves = M.layoutOf(1).filter(l => M.visibleAt(l, 1)).reduce((a, l) => a + L.nodeTriangles[`leaf_${KINDS[l.kind]}${l.layer <= 2 ? '' : '_light'}`], 0);
    assert.equal(leaves, 164400, '47\'s 246 leaves: 60 front size, 186 light');
    const all = T.triangles + leaves + J.triangles + 2;   // the backdrop's card is 2 (review 1)
    assert.ok(all <= FRAME_BUDGET.triangles, `${all} triangles`);
    assert.ok(T.bytes + L.bytes + J.bytes + J.backdrop.bytes <= FRAME_BUDGET.sceneBytes);
  }
});
