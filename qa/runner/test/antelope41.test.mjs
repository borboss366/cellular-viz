// 41 · Antelope Run: the maths on experiments/41-antelope-run-math.mjs (the herd and its drift in the frame, the gallop
// tied to the tempo, the pronk's arc, the leap knob, the wind, the light across sections, the beat terms and their
// caps), the scene module against a stand-in WebGL2 context, and the scene host's contract (bootHost with stand-ins,
// through the module's HOST).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/41-antelope-run-math.mjs';
import * as S from '../../../experiments/41-antelope-run.mjs';
import { createScene, MACROS, TRIGGERS, CONTROLS, DETAIL, HOST } from '../../../experiments/41-antelope-run.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';
import { checkControls } from '../../../experiments/host/map.js';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('41-antelope-run.mjs'), MATH = read('41-antelope-run-math.mjs');
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ---------------------------------------------------------------- the herd
test('41 herd: ten antelopes in two rows, the far row smaller and higher, seeded; through their drift they stay in the frame', () => {
  const h = M.herdOf(1);
  assert.equal(h.length, M.HERD_N); assert.equal(M.HERD_N, 10);
  assert.deepEqual(h.map(a => a.row), [0, 0, 0, 0, 1, 1, 1, 1, 1, 1]);
  const far = h.filter(a => a.row === 0), near = h.filter(a => a.row === 1);
  assert.ok(Math.max(...far.map(a => a.s)) < Math.min(...near.map(a => a.s)), 'the far row is smaller');
  assert.ok(far[0].ground > near[0].ground, 'and higher up');
  assert.deepEqual(M.herdOf(5), M.herdOf(5)); assert.notDeepEqual(M.herdOf(5), M.herdOf(6));
  for (const seed of [1, 2, 3, 77]) for (const a of M.herdOf(seed)) for (let b = 0; b < 64; b += 0.25) {
    const x = a.x0 + M.driftOf(b, 4, a);
    // the body's length either side: 0.5 in its own units, at its scale
    assert.ok(Math.abs(x) + 0.5 * a.s < 16 / 9, `seed ${seed} antelope ${a.i} at beat ${b}: x ${x.toFixed(2)}`);
  }
  // the drift: over eight bars, forward and back, so they overtake each other
  const a = h[5];
  assert.ok(close(M.driftOf(0, 4, a), M.driftOf(32, 4, a), 1e-9), 'eight bars round');
  assert.ok(Math.abs(M.driftOf(8, 4, a) - M.driftOf(24, 4, a)) > 0.1);
});

test('41 gallop: one stride a beat at the run, so the herd runs faster when the song does; a walk in silence; the swing follows', () => {
  const a = M.herdOf(1)[0], G = M.gaitCreate(a), ph0 = G.ph;
  for (let f = 0; f < 120; f++) M.gaitStep(G, 1 / 60, 2, 1);   // 2 s at 120 bpm
  assert.ok(close(G.ph - ph0, 4, 1e-9), `four strides in four beats: ${G.ph - ph0}`);
  const F = M.gaitCreate(a);
  for (let f = 0; f < 120; f++) M.gaitStep(F, 1 / 60, 2.5, 1);
  assert.ok(close(F.ph - ph0, 5, 1e-9), '150 bpm: five strides');
  const W = M.gaitCreate(a);
  for (let f = 0; f < 300; f++) M.gaitStep(W, 1 / 60, 2, 0);
  assert.ok(close(W.amp, M.GAIT.WALK, 0.01), `silence: the legs barely swing (${W.amp.toFixed(3)})`);
  assert.ok(close(M.scrollSpeed(2, 1) / M.scrollSpeed(1, 1), 2, 1e-12), 'the ground goes by at the tempo');
  assert.ok(close(M.scrollSpeed(2, 0) / M.scrollSpeed(2, 1), M.GAIT.WALK, 1e-12));
  M.gaitStep(G, -1, 2, 1); M.gaitStep(G, NaN, 2, 1);
  assert.ok(Number.isFinite(G.ph), 'a bad frame is safe');
});

test('41 pronk: straight up and down in its time, the top in the middle; only from the ground; capped; inside the beat', () => {
  const P = M.pronkCreate();
  assert.ok(M.onGround(P)); assert.deepEqual(M.pronkPose(P), { lift: 0, w: 0 });
  assert.equal(M.pronkStart(P, 0, 0.4), false, 'no height, no leap');
  assert.equal(M.pronkStart(P, 0.6, 0.4), true); assert.ok(!M.onGround(P));
  assert.equal(M.pronkStart(P, 0.6, 0.4), false, 'not again in the air');
  let landed = false, top = 0, fullPose = 0;
  for (let f = 0; f < 30 && !landed; f++) {
    landed = M.pronkStep(P, 1 / 60);
    const p = M.pronkPose(P); top = Math.max(top, p.lift); fullPose = Math.max(fullPose, p.w);
  }
  assert.ok(landed && M.onGround(P), 'down again');
  assert.ok(close(top, 0.6, 0.01), `the top: ${top}`); assert.equal(fullPose, 1, 'the tucked pose held through the middle');
  const Q = M.pronkCreate(); M.pronkStart(Q, 9, 0.4);
  assert.equal(Q.h, M.PRONK.H_CAP, 'capped');
  for (const bpm of [60, 90, 120, 150, 180]) assert.ok(M.pronkDur(bpm) < 60 / bpm && M.pronkDur(bpm) <= M.PRONK.MAX_S, `${bpm} bpm: down before the next kick`);
  assert.equal(M.pronkDur(undefined), M.pronkDur(120));
});

test('41 leap knob: one a bar … two a kick and the herd every fourth downbeat (the default) … the herd every kick; by turns', () => {
  const N = M.HERD_N, at = k => [0, 1, 2, 3, 4, 8, 12, 16].map(b => M.leapPlan(k, b, 4));
  assert.deepEqual(at(0), [1, 0, 0, 0, 1, 1, 1, 1]);
  assert.deepEqual(at(0.5), [N, 2, 2, 2, 2, 2, 2, N]);
  assert.deepEqual(at(undefined), at(0.5));
  assert.deepEqual(at(1), [N, N, N, N, N, N, N, N]);
  assert.equal(M.leapPlan(0.5, -4, 4), 2, 'a negative beat is safe');
  const o = M.leapOrder(1);
  assert.deepEqual([...o].sort((a, b) => a - b), Array.from({ length: N }, (_, i) => i), 'every antelope once');
  assert.deepEqual(M.leapOrder(3), M.leapOrder(3)); assert.notDeepEqual(M.leapOrder(3), M.leapOrder(4));
});

test('41 beat terms: g 1 as built, g 0 nothing, capped up to g 3; no-beat onsets', () => {
  assert.deepEqual(M.beatTerms(1), { g: 1, kick: 1 });
  assert.deepEqual(M.beatTerms(0), { g: 0, kick: 0 });
  assert.equal(M.beatTerms(3).kick, M.BEAT.KICK_CAP); assert.equal(M.beatTerms(99).g, M.BEAT.G_MAX);
  assert.deepEqual(M.beatTerms(undefined), M.beatTerms(1));
  assert.ok(M.PRONK.H * M.BEAT.KICK_CAP >= M.PRONK.H_CAP, 'the top of the knob reaches the cap, not past it');
  const O = M.onsetCreate();
  assert.equal(M.energyOnset(O, 0.9, 0), true); assert.equal(M.energyOnset(O, 0.9, 0.05), false, 'held: one onset');
  M.energyOnset(O, 0, 0.1); assert.equal(M.energyOnset(O, 0.9, 0.12), false, 'too soon');
  M.energyOnset(O, 0, 0.3); assert.equal(M.energyOnset(O, 0.9, 0.35), true);
});

test('41 wind: still … a gale, the default between; the bar\'s gust crosses the frame right to left, the way they run; the bass pushes it', () => {
  assert.equal(M.windSway(0), 0); assert.equal(M.windSway(0.5), M.WIND.SWAY[1]); assert.equal(M.windSway(1), M.WIND.SWAY[2]);
  assert.equal(M.gustAmp(0), 0); assert.ok(M.gustAmp(1) > M.gustAmp(0.5));
  assert.ok(M.gustAmp(0.5, 1) > M.gustAmp(0.5, 0)); assert.equal(M.gustAmp(0.5, 5), M.gustAmp(0.5, 1), 'the bass capped');
  assert.ok(M.gustX(0, 4) > 16 / 9 && M.gustX(3.99, 4) < -16 / 9, 'off the right on the downbeat, off the left by the end');
  assert.ok(M.gustX(1, 4) > M.gustX(2, 4));
});

test('41 light: sunset, dusk, moonlight, a section each, crossfading over the last bar', () => {
  assert.equal(M.moodOf(0, 4), 0); assert.equal(M.moodOf(59.9, 4), 0, 'held until the last bar');
  assert.ok(M.moodOf(62, 4) > 0.3 && M.moodOf(62, 4) < 0.7, 'mid-fade');
  assert.equal(M.moodOf(64, 4), 1); assert.equal(M.moodOf(128, 4), 2); assert.equal(M.moodOf(192, 4), 0, 'round again');
  assert.equal(M.sectionOf(63.9, 4), 0); assert.equal(M.sectionOf(64, 4), 1);
});

test('41 now and then: a baobab in the frame from the start, going by to the right and another after a wait; a flock crossing the sky the way the herd runs, each wing beat on the beat', () => {
  const S_ = M.sceneryCreate(1);
  assert.ok(S_.tree && Math.abs(S_.tree.x) < 16 / 9, 'a baobab from the first frame');
  let x0 = S_.tree.x, gone = false, flockXs = [], maxBirds = 0;
  for (let f = 0; f < 120 * 60; f++) {
    M.sceneryStep(S_, 1 / 60, M.scrollSpeed(2, 1));
    if (S_.tree && f === 30) assert.ok(S_.tree.x > x0, 'it goes by to the right, as the herd runs left');
    if (!S_.tree) gone = true;
    if (S_.flock) { flockXs.push(S_.flock.x); maxBirds = Math.max(maxBirds, M.birdsOf(S_.flock, f / 30).length); }
  }
  assert.ok(gone && S_.trees >= 4 && S_.trees <= 14, `baobabs in two minutes at 120 bpm: ${S_.trees}`);
  assert.ok(S_.flocks >= 3 && S_.flocks <= 9, `flocks in two minutes: ${S_.flocks}`);
  assert.ok(flockXs[1] < flockXs[0], 'the birds fly to the left');
  assert.ok(maxBirds >= M.FLOCK.N[0] && maxBirds <= M.FLOCK.MAX);
  const F = { x: 0, y: 0.4, s: 0.03, n: 5, id: 2 };
  assert.ok(close(M.birdsOf(F, 3)[0].flap, M.birdsOf(F, 4)[0].flap, 1e-9), 'a wing beat a beat');
  assert.ok(M.birdsOf(F, 3).every(d => d.x >= F.x - 0.02), 'the leader in front');
  assert.deepEqual(M.birdsOf(null, 3), []);
  const A = M.sceneryCreate(4), B = M.sceneryCreate(4);
  for (let f = 0; f < 3000; f++) { M.sceneryStep(A, 1 / 60, 0.8); M.sceneryStep(B, 1 / 60, 0.8); }
  assert.deepEqual(A, B, 'seeded');
  M.sceneryStep(A, NaN, NaN); assert.ok(Number.isFinite(A.flockWait));
});

// ---------------------------------------------------------------- the scene module
function fakeGL() {
  const live = new Set(), calls = {};
  const C = { COMPILE_STATUS: 1, LINK_STATUS: 2, ACTIVE_UNIFORMS: 3, FRAMEBUFFER_COMPLETE: 36053, TEXTURE0: 33984 };
  const gl = new Proxy({}, {
    get(_, k) {
      if (typeof k !== 'string') return undefined;
      if (k in C) return C[k];
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      if (k.startsWith('create')) return () => { const o = { kind: k.slice(6) }; live.add(o); return o; };
      if (k.startsWith('delete')) return o => { if (o) live.delete(o); };
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return (o, p) => (p === C.ACTIVE_UNIFORMS ? 0 : true);
      if (k === 'checkFramebufferStatus') return () => C.FRAMEBUFFER_COMPLETE;
      if (k === 'getExtension') return () => ({});
      if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return () => '';
      return () => { calls[k] = (calls[k] || 0) + 1; };
    },
  });
  return { gl, live, calls };
}
// n frames at 120 bpm, 60 fps; the clock's kick on every beat, as the host passes them
function run(sc, n, { t0 = 0, beats0 = 0, g = 1, w = 1, energy = () => ({ kick: 0, level: 0, bands: {} }), ctl = {}, kicks = true, each = null } = {}) {
  for (let f = 0; f < n; f++) {
    const t = t0 + f / 60, beats = beats0 + f / 30, prev = beats0 + (f - 1) / 30;
    const k = f > 0 && Math.floor(beats) > Math.floor(prev) ? [(beats - Math.floor(beats)) * 0.5] : [];
    sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: kicks ? k : [], beatWeight: w, energy: energy(f), controls: { beatGain: g, leap: 0.5, wind: 0.5, intensity: 1, ...ctl } });
    if (each) each(f);
  }
  return sc.qa.metrics;
}

test('41 scene: two leap on every kick and the herd every fourth downbeat, each lands before the next; a stride a beat; no-beat, silence slows to a walk, a seek is no kick; dispose frees every GL object', () => {
  const { gl, live, calls } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 960, height: 540, seed: 1 });
  assert.ok(live.size > 0); assert.equal(sc.qa.renderScale, 0.5);
  let m = run(sc, 64 * 30 + 1, { beats0: 0.5, each: () => {
    for (const x of sc.qa.view.xs) assert.ok(Math.abs(x) < 16 / 9, 'every antelope in the frame');
  } });
  assert.equal(calls.drawArrays, 2 * (64 * 30 + 1), 'the scene pass and the final pass');
  assert.equal(m.kicks, 64); assert.equal(m.herd, M.HERD_N);
  // beats 1..64: the downbeats of bars 4, 8, 12 and 16 send the whole herd; the other 60 kicks two each
  assert.equal(m.herdLeaps, 4); assert.equal(m.leaps, 4 * M.HERD_N + 60 * 2, `leaps ${m.leaps}`);
  assert.ok(m.landings >= m.leaps - M.HERD_N, `landings ${m.landings}`);
  assert.equal(m.airPeak, M.HERD_N, 'the whole herd in the air at once');
  assert.ok(m.liftPeak > 0.5 && m.liftPeak <= M.PRONK.H_CAP, `lift ${m.liftPeak}`);
  assert.ok(close(m.strideHz, 2, 0.01), `a stride a beat at 120 bpm: ${m.strideHz}`);
  assert.equal(m.moodTurns, 1, 'a new section at beat 64: the light moves on');
  // no-beat: the music's own kicks send them up
  const l0 = m.leaps;
  m = run(sc, 300, { t0: 40, beats0: 100, w: 0, kicks: false, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }) });
  assert.ok(m.kicksFromEnergy >= 9 && m.leaps - l0 >= 9, `energy kicks ${m.kicksFromEnergy}, leaps ${m.leaps - l0}`);
  // silence: no leaps, the herd slows to a walk
  const l1 = m.leaps;
  m = run(sc, 30 * 60, { t0: 60, beats0: 120, w: 0, kicks: false });
  assert.equal(m.leaps, l1, 'silence: nobody leaps');
  assert.ok(m.act < 0.05 && m.strideHz < 2 * M.GAIT.WALK + 0.05, `silence: a walk (${m.strideHz.toFixed(2)} strides a second)`);
  // a clock jump (forceDrop): no leap from it
  run(sc, 2, { t0: 100, beats0: 300, kicks: false }); const l2 = sc.qa.metrics.leaps; m = run(sc, 2, { t0: 101, beats0: 4000, kicks: false });
  assert.equal(m.leaps, l2, 'a seek is not a kick');
  sc.dispose();
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  sc.dispose();
});

test('41 scene: the leap knob\'s ends, the herd button, g 0 no leaps, ?qaPronk holds the herd mid-leap, ?qaMood, another size', () => {
  const { gl } = fakeGL();
  let sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  let m = run(sc, 16 * 30, { beats0: 0.5, ctl: { leap: 0 } });
  assert.equal(m.leaps, 4, 'leap 0: one a bar'); assert.equal(m.plan, 0); sc.dispose();
  sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  m = run(sc, 8 * 30, { beats0: 0.5, ctl: { leap: 1 } });
  assert.equal(m.leaps, 8 * M.HERD_N, 'leap 1: the whole herd on every kick'); assert.equal(m.herdLeaps, 8);
  run(sc, 30, { kicks: false, t0: 10, beats0: 9 });   // all down again: the button sends those on the ground
  assert.equal(sc.press(1), true); assert.equal(sc.press(2), false);
  m = run(sc, 40, { kicks: false, t0: 20, beats0: 50 });
  assert.equal(m.triggerLeaps, 1); assert.equal(m.leaps, 9 * M.HERD_N, 'the button: the whole herd');
  assert.equal(sc.trigger('herdLeap'), true); sc.dispose();
  sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  m = run(sc, 8 * 30, { g: 0, beats0: 0.5 });
  assert.equal(m.leaps, 0); assert.equal(m.liftPeak, 0); assert.equal(m.beat.g, 0); sc.dispose();
  sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  m = run(sc, 8 * 30, { g: 3, beats0: 0.5 }); assert.equal(m.beat.kick, M.BEAT.KICK_CAP); assert.ok(m.liftPeak <= M.PRONK.H_CAP + 1e-12); sc.dispose();
  sc = createScene(); sc.init(gl, { width: 1920, height: 1080, seed: 3 });
  m = run(sc, 30, { ctl: { qaPronk: 0.5, qaMood: 2 }, kicks: false });
  assert.equal(m.mood, 2, '?qaMood holds the light, and the metrics say so (review #548)');
  assert.equal(run(sc, 2, { beats0: 24, ctl: { qaMood: 1 } }).mood, 1, 'the box\'s dusk variant');
  assert.ok(m.liftPeak > 0.5, `?qaPronk: the herd held in the air (${m.liftPeak})`);
  for (const [wind, s] of [[0, 0], [1, M.WIND.SWAY[2]], [0.5, M.WIND.SWAY[1]]]) assert.equal(run(sc, 2, { ctl: { wind } }).sway, s);
  assert.deepEqual(sc.qa.view.render, [960, 540], 'drawn at the render scale');
  sc.setRenderScale(1); run(sc, 1); assert.deepEqual(sc.qa.view.render, [1920, 1080]);
  sc.dispose();
});

test('41 conventions: clock time, seeded, nothing downloaded, loud errors, #85 manifest, CONTROLS, its own HOST', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|url\(|\.png|\.jpg/.test(src), `${name}: nothing downloaded`);
  }
  assert.ok(!/sin\(\s*dot/.test(SCENE), 'no sin hash');
  // GLSL ES 3.00 leaves smoothstep undefined when edge0 >= edge1 (review #547, round 2): every literal pair rises
  for (const [, a, b] of SCENE.matchAll(/smoothstep\((-?[0-9.]+), (-?[0-9.]+),/g)) assert.ok(+a < +b, `smoothstep(${a}, ${b}, …) has its edges reversed`);
  assert.match(SCENE, /checkFramebufferStatus/); assert.match(SCENE, /getShaderInfoLog/); assert.match(SCENE, /EXT_color_buffer_float/);
  assert.deepEqual(MACROS.map(m => m.name), ['leap', 'wind', 'intensity']);
  assert.deepEqual(TRIGGERS.map(t => t.name), ['herdLeap']);
  assert.equal(checkControls(CONTROLS), null);
  assert.deepEqual(CONTROLS.map(c => c.name), ['beat', 'leap', 'wind', 'intensity', 'herdLeap']);
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']);
  assert.equal(S.intensityOf(0.5), 1);
  const sc = createScene();
  for (const k of ['init', 'resize', 'frame', 'press', 'release', 'dispose', 'reset', 'setRenderScale']) assert.equal(typeof sc[k], 'function', k);
  assert.equal(checkAdapter(HOST), null, 'HOST has an adapter\'s shape');
  assert.ok(!('41-antelope-run' in ADAPTERS));
  assert.deepEqual(HOST.knobs, { leap: 2, wind: 3 }); assert.deepEqual(HOST.macroAliases, ['leap', 'wind']);
  assert.deepEqual(HOST.drop, [16, 0]); assert.deepEqual(HOST.lanes, ['kick']);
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
function fakeDoc(gl, client = [1920, 1080]) {
  const els = new Map();
  for (const id of ['wrap', 'hud', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut']) fakeEl(id, els);
  const canvas = fakeEl('c', els); canvas.clientWidth = client[0]; canvas.clientHeight = client[1]; canvas.width = 300; canvas.height = 150; canvas.getContext = () => gl;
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
  const { gl, live, calls } = fakeGL();
  const win = fakeWin(`?s=41-antelope-run${search}`), doc = fakeDoc(gl);
  const host = await bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) });
  return { win, doc, host, live, calls };
}

test('41 host: scene.html?s=41-antelope-run starts through bootHost with its own HOST; __qa rows, knobs, HUD, drop, dispose', async () => {
  const { win, doc, host, live, calls } = await boot('&seed=7');
  assert.ok(!host.failed, String(host.errors)); assert.equal(host.scene, S.default);
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []); assert.deepEqual(win.calm, []);
  assert.ok(calls.drawArrays > 0, 'drew');
  assert.equal(doc.title, '41 · Antelope Run'); assert.equal(doc.documentElement.style.props['--h3'], '#e0702a');
  for (const k of [...QA_COMMON, 'herd', 'comfort']) assert.ok(k in win.__qa, `__qa.${k}`);
  const q = win.__qa.herd;
  assert.deepEqual(q.knobs, { beat: 1, leap: 2, wind: 3 }); assert.equal(q.herd, M.HERD_N); assert.equal(q.plan, 2); assert.equal(q.sway, M.WIND.SWAY[1]);
  assert.ok(Number.isFinite(q.w) && Number.isFinite(q.act) && Number.isFinite(q.speed));
  assert.equal(win.__qa.beat.g, 1);
  assert.match(doc.els.get('hud').textContent, /^41 antelope run · bar \d+\/16 · (sunset|dusk|moonlight) · leaps /);
  assert.equal(win.__qaNextDrop(3), 16);
  win.__qa.pressTrigger(1); win.tick();
  assert.equal(win.__qa.herd.triggerLeaps, 1, 'the page\'s button 1 sends the herd up');
  host.dispose();
  assert.equal(win.pending, 0); assert.equal(win.count('keydown'), 0); assert.equal(live.size, 0, 'dispose freed every GL object');
});

test('41 host: ?leap / ?wind aliases, ?beatGain, ?qaPronk and ?qaMood, no-beat (?qaConfidence=0)', async () => {
  const a = await boot('&leap=1&wind=0&beatGain=0&qaPronk=0.5&qaMood=2');
  assert.deepEqual(a.host.params.macro, [1, 0, 0.5]);
  for (let i = 0; i < 20; i++) a.win.tick();
  const q = a.win.__qa.herd;
  assert.equal(q.plan, M.HERD_N); assert.equal(q.sway, 0); assert.equal(a.win.__qa.beat.g, 0);
  assert.ok(q.liftPeak > 0.5, `the herd held mid-leap: ${q.liftPeak}`);
  assert.equal(q.mood, 2, '?qaMood=2: moonlight');
  a.host.dispose();
  const n = await boot('&qaConfidence=0');
  for (let i = 0; i < 3; i++) n.win.tick();
  assert.ok(n.win.__qa.herd.w < 0.05, `no-beat: w ${n.win.__qa.herd.w}`); assert.deepEqual(n.win.__qa.errors, []);
  n.host.dispose();
});
