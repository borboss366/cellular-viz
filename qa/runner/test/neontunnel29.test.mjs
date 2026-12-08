// 29 · Neon Tunnel (docs/CELLULAR_VIZ_BRIEF_NEON_TUNNEL.md, parts 1 and 3): the maths in experiments/29-neon-tunnel-math.mjs
// (the bend, the comfort caps, the ride on the beat, the path and the change knob, the kicks as electric impulses), the
// scene module run against a stand-in WebGL2 context (init, frames, dispose frees everything), and the page's wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../../../experiments/29-neon-tunnel-math.mjs';
import { createScene, MACROS, TRIGGERS } from '../../../experiments/29-neon-tunnel.mjs';

const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const PAGE = read('29-neon-tunnel.html'), SCENE = read('29-neon-tunnel.mjs'), MATH = read('29-neon-tunnel-math.mjs');
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const DT = 1 / 60;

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
function run(sc, n, { t0 = 0, beats0 = 0, g = 1, w = 1, speed = 0.5, turn = 0.6, change = M.CHANGE.DEFAULT, qaTarget = null, pointer = null, energy = () => ({ kick: 0, level: 0, bands: {} }) } = {}) {
  for (let f = 0; f < n; f++) {
    const t = t0 + f * DT, beats = beats0 + f / 30, prev = beats0 + (f - 1) / 30;
    const kicks = f > 0 && Math.floor(beats) > Math.floor(prev) ? [(beats - Math.floor(beats)) * 0.5] : [];
    const pt = typeof pointer === 'function' ? pointer(t) : pointer;
    sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks, beatWeight: w, energy: energy(f), controls: { beatGain: g, speed, turn, change, intensity: 1, qaTarget, pointer: pt } });
  }
  return sc.qa.metrics;
}

test('29 comfort caps are the brief\'s numbers', () => {
  assert.ok(close(M.COMFORT.ROLL_MAX, 15 * Math.PI / 180), 'roll at most 15 degrees');
  assert.ok(M.COMFORT.TURN_RATE_MAX <= 0.35 && M.COMFORT.TURN_ACC_MAX <= 0.6 && M.COMFORT.WIDEN_MAX <= 0.12 && M.COMFORT.WIDEN_RATE_MAX <= 0.06);
  assert.ok(close(M.rollTarget(1), -M.COMFORT.ROLL_MAX) && close(M.rollTarget(-1), M.COMFORT.ROLL_MAX), 'a hard turn banks to the cap, no further');
});

test('29 the bend: the far end lands on the target and stays in sight, near rings surround the viewer, the wall depth is found', () => {
  const asp = 16 / 9, F = M.TUN.F0, corners = [[asp, 1], [-asp, 1], [asp, -1], [-asp, -1]];
  for (const t of [{ x: 0, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0.85, y: 0.75 }, { x: 1, y: 1 }, { x: -1, y: -1 }, { x: -0.4, y: -0.6 }]) {
    const tq = M.toQ(t, asp), far = M.ringCentre(tq, 1e6, F);
    assert.ok(close(far[0], tq[0], 1e-3) && close(far[1], tq[1], 1e-3), 'far away the rings are centred on the target');
    for (const k of [0, 1, 2]) assert.equal(M.wallDepth(tq, tq, F, 1, k, k, 0), M.TUN.Z_MAX, `${M.SHAPES[k]}: at the target you look down the tunnel, never at a wall`);
    const c = M.ringCentre(tq, 0.4, F), r = M.ringRadius(0.4, F);
    for (const p of corners) assert.ok(Math.hypot(p[0] - c[0], p[1] - c[1]) < r, 'the rings within 0.4 R still surround the whole screen');
    let prev = -1; for (let z = 0.2; z < 60; z *= 1.3) { const f = M.bendF(z, Math.hypot(...tq), F); assert.ok(f >= prev); prev = f; }   // the rings nest toward the turn
  }
  assert.ok(M.bendF(2, 0.3, F) < 0.2, 'a gentle turn leaves the ring 2 R ahead nearly centred');
  const q = [1.2, 0.3], A0 = [0, 0];
  for (const k of [0, 1, 2]) {
    const z = M.wallDepth(q, A0, M.TUN.F0, 1, k, k, 0), exact = M.TUN.F0 / M.shapeNorm(q[0], q[1], k);
    assert.ok(Math.abs(z - exact) / exact < 0.01, `${M.SHAPES[k]}: depth ${z} vs ${exact}`);
  }
  for (const k of [0, 1, 2]) assert.ok(close(M.shapeNorm(2, 0, k) * 3, M.shapeNorm(6, 0, k)), 'the norm scales with the point');
});

test('29 the eased target never passes the turn caps, even for a pointer that jumps corner to corner', () => {
  let s = { x: 0, y: 0, vx: 0, vy: 0 }, maxV = 0, maxA = 0, maxStep = 0;
  for (let f = 0; f < 1200; f++) {
    const goal = f % 2 ? { x: 1, y: 1 } : { x: -1, y: -1 };   // the worst input: a jump every frame
    const n = M.easeTarget(s, goal, DT);
    maxV = Math.max(maxV, Math.hypot(n.vx, n.vy)); maxA = Math.max(maxA, Math.hypot(n.vx - s.vx, n.vy - s.vy) / DT);
    maxStep = Math.max(maxStep, Math.hypot(n.x - s.x, n.y - s.y)); s = n;
  }
  assert.ok(maxV <= M.COMFORT.TURN_RATE_MAX + 1e-9 && maxA <= M.COMFORT.TURN_ACC_MAX + 1e-6, `v ${maxV}, a ${maxA}`);
  assert.ok(maxStep <= M.COMFORT.TURN_RATE_MAX * DT + 1e-9, 'never a snap');
  s = { x: 0, y: 0, vx: 0, vy: 0 };
  for (let f = 0; f < 600; f++) s = M.easeTarget(s, { x: -1, y: 0 }, DT);
  assert.ok(Math.abs(s.x + 1) < 0.02 && Math.abs(s.y) < 1e-9, `reaches a held target (${s.x})`);
  // roll and view width under their caps
  let r = 0, rMax = 0, rStep = 0, wd = 0, wStep = 0;
  for (let f = 0; f < 900; f++) { const x = f < 450 ? 1 : -1, nr = M.rollStep(r, x, DT); rStep = Math.max(rStep, Math.abs(nr - r)); r = nr; rMax = Math.max(rMax, Math.abs(r)); const nw = M.widenStep(wd, f < 450 ? 1 : 0, DT); wStep = Math.max(wStep, Math.abs(nw - wd)); wd = nw; }
  assert.ok(rMax <= M.COMFORT.ROLL_MAX + 1e-12 && rStep <= M.COMFORT.ROLL_RATE_MAX * DT + 1e-12);
  assert.ok(wStep <= M.COMFORT.WIDEN_RATE_MAX * DT + 1e-12 && M.widenStep(0.5, 1, 100) <= M.COMFORT.WIDEN_MAX);
});

test('29 a stale pointer hands back to the path smoothly', () => {
  const own = { x: 0.3, y: -0.2 };
  assert.deepEqual(M.pickTarget({ x: -0.9, y: 0.9, t: 10 }, 11.9, own), { x: -0.9, y: 0.9, from: 'pointer' });
  assert.deepEqual(M.pickTarget({ x: -0.9, y: 0.9, t: 10 }, 12.1, own), { x: 0.3, y: -0.2, from: 'path' });
  assert.equal(M.pickTarget(null, 5, own).from, 'path'); assert.equal(M.pickTarget({ x: 5, y: 0, t: 5 }, 5, own).x, 1, 'clamped to the screen');
  let s = { x: -0.9, y: 0.9, vx: 0, vy: 0 }, maxStep = 0;
  for (let f = 0; f < 900; f++) { const t = 11 + f * DT, g = M.pickTarget({ x: -0.9, y: 0.9, t: 10 }, t, own), n = M.easeTarget(s, g, DT); maxStep = Math.max(maxStep, Math.hypot(n.x - s.x, n.y - s.y)); s = n; }
  assert.ok(maxStep <= M.COMFORT.TURN_RATE_MAX * DT + 1e-9 && Math.hypot(s.x - own.x, s.y - own.y) < 0.05, 'glides back, no jump');
});

test('29 one ring a beat at each speed, back on the grid after a change', () => {
  for (const [k, r] of [[0, 0.5], [0.5, 1], [1, 2]]) {
    assert.equal(M.rateOf(k), r);
    let s = { rate: r, phase: 0 };
    for (let f = 1; f <= 64 * 30; f++) s = M.rideStep(s, { dB: 1 / 30, dt: DT, beats: f / 30, w: 1, rateWant: r, act: 1 });
    assert.ok(Math.abs(s.phase - 64 * r) < 1e-6, `rate ${r}: ${s.phase} rings in 64 beats`);
  }
  let s = { rate: 1, phase: 0 };
  for (let f = 1; f <= 16 * 30; f++) s = M.rideStep(s, { dB: 1 / 30, dt: DT, beats: f / 30, w: 1, rateWant: f < 200 ? 1 : 2, act: 1 });
  const d = s.phase - (16 * 2); assert.ok(Math.abs(d - Math.round(d)) < 0.02, `on the grid again: ${s.phase}`);
  let n = { rate: 1, phase: 0 }; for (let f = 0; f < 600; f++) n = M.rideStep(n, { dB: 0, dt: DT, beats: 0, w: 0, rateWant: 1, act: 0 });
  assert.ok(n.phase > 1 && n.phase < 3, `no beat: a calm drift (${n.phase} rings in 10 s)`);
});

// part 3 changed this test: the kick's light no longer runs down the tunnel (the impulses replace it), so the running
// assertions became the impulse's: it stays on its ring, one rise and one fall, a fifth of a second
test('29 the kick: g scales it under its cap; an impulse stays on its ring, rises once and falls', () => {
  assert.deepEqual(M.beatTerms(1), { g: 1, kick: 0.9 }); assert.deepEqual(M.beatTerms(0), { g: 0, kick: 0 }); assert.equal(M.beatTerms(3).kick, 1.8);
  assert.equal(M.beatGainOf({}, 1, null), 1); assert.equal(M.beatGainOf({ beatGain: () => 2 }, 1, 0), 0);
  let peak = 0; for (let i = 0; i <= 2000; i++) peak = Math.max(peak, M.impulseEnv(i / 2000 * M.IMP.LIFE_S)); assert.ok(close(peak, 1, 1e-3));
  const I = M.impulsesCreate(); M.fireKick(I, { seed: 1, beat: 5, t0: 0, phase: 7.3, amp: 1, g: 1 });
  const k0 = M.firstRingAhead(7.3); assert.ok((k0 - 7.3) * M.TUN.L >= M.IMP.Z_START, 'counted from the first ring ahead');
  const a = M.impulseUniforms(I, 0.03, M.beatTerms(1), 0), b = M.impulseUniforms(I, 0.15, M.beatTerms(1), 0);
  assert.equal(a.u[0], b.u[0], 'the impulse stays on its ring'); assert.ok(b.u[1] < a.u[1], 'and fades');
  for (const g of [1, 3]) { const I2 = M.impulsesCreate(); M.fireKick(I2, { seed: 1, beat: 5, t0: 0, phase: 0, amp: 1, g }); let prev = Infinity; for (let f = 2; f < 20; f++) { const u = M.impulseUniforms(I2, f / 60, M.beatTerms(g), 0); assert.ok(u.peak < prev && u.peak <= 1.8 + 1e-9); prev = u.peak; } }
  const I0 = M.impulsesCreate(); M.fireKick(I0, { seed: 1, beat: 5, t0: 0, phase: 0, amp: 1, g: 0 }); M.fireSection(I0, 0, 0);
  const u0 = M.impulseUniforms(I0, 0.03, M.beatTerms(0), 0); assert.equal(u0.n, 1, 'g 0: no kick impulse'); assert.ok(u0.u[1] > 0.5, 'the section\'s bright ring is not the beat knob\'s');
});

test('29 the path, the colours and the knobs', () => {
  for (let b = 0; b < 200; b += 3.7) { const p = M.pathTarget(1, b, 0); assert.ok(Math.abs(p.x) < 1e-12 && Math.abs(p.y) < 1e-12, 'turn 0: a straight tunnel'); }
  const seen = new Set();
  for (let n = 0; n < 30; n++) { seen.add(M.sectionPlan(1, n).wp); if (n % 3 === 0) assert.equal(M.sectionPlan(1, n).wp, 0, 'every third section at the centre'); }
  assert.ok(seen.size >= 4, `the path visits ${seen.size} places`);
  for (let b = 0; b < 300; b += 1.3) { const p = M.pathTarget(1, b, 1); assert.ok(Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1); }
  assert.deepEqual(M.sectionPlan(4, 9), M.sectionPlan(4, 9), 'seeded');
  let o0 = 0, o1 = 0; for (let r = 0; r < 300; r++) { if (M.runColour(5, r, 0) === 2) o0++; if (M.runColour(5, r, 1) === 2) o1++; }
  assert.equal(o0, 0, 'colour knob 0: pink and cyan only'); assert.ok(o1 > 60 && o1 < 140, `colour knob 1: orange joins (${o1}/300)`);
  // part 3: the colour sets button 3 steps through
  const hues = set => { const c = [0, 0, 0]; for (let r = 0; r < 600; r++) c[M.runColourSet(5, r, set)]++; return c; };
  assert.equal(hues(1)[2], 0, 'set 1: pink and cyan only'); assert.equal(hues(3)[1], 0, 'set 3: no cyan');
  assert.ok(hues(0)[2] > 50 && hues(0)[2] < 150, `set 0: a little orange (${hues(0)[2]}/600), part 1's default`); assert.ok(hues(2).every(n => n > 150), 'set 2: all three');
  assert.equal(M.colourSetOf(4), 0, 'the button wraps round');
  assert.notDeepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(r => M.runColourSet(M.sectionPlan(1, 1).colourSeed, r, 2)), [0, 1, 2, 3, 4, 5, 6, 7].map(r => M.runColourSet(M.sectionPlan(1, 2).colourSeed, r, 2)), 'the runs change by themselves at sections');
  assert.ok(M.inBuild(12) && M.inBuild(15.5) && !M.inBuild(11.9) && !M.inBuild(16));
  const p = M.pickupCreate(), knobs = [0.2, 0.9, 0.1, 0.5, null, null, null, null];
  assert.equal(M.pickup(p, 3, knobs), null); knobs[2] = 0.4; assert.equal(M.pickup(p, 3, knobs), 0.4);
});

test('29 scene: init, frames on the beat, turns under the caps, g 0, no-beat, dispose frees every GL object', () => {
  const { gl, live, calls } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 1920, height: 1080, seed: 1 });
  assert.ok(live.size > 0);
  let m = run(sc, 600);
  assert.ok(Math.abs(m.ringsPerBeat - 1) < 0.1, `rings a beat ${m.ringsPerBeat}`);
  assert.equal(m.kicksStarted, 19); assert.ok(m.beat.now > 0 && m.beat.now <= 0.9 + 1e-9);
  assert.ok(m.maxTurn <= M.COMFORT.TURN_RATE_MAX + 1e-9 && m.maxRollDeg <= 15 + 1e-9 && m.maxWidenRate <= M.COMFORT.WIDEN_RATE_MAX + 1e-9);
  assert.equal(calls.drawArrays, 600 * 6, 'the tunnel, 4 downsamples and the final pass a frame');
  m = run(sc, 600, { t0: 10, beats0: 20, qaTarget: [-1, 0] });
  const v = sc.qa.view;
  assert.ok(Math.abs(v.target.x + 1) < 0.02 && Math.abs(v.farEnd.x - v.target.x) < 1e-9 && Math.abs(v.farEnd.y - v.target.y) < 1e-9, `hard left: ${JSON.stringify(v.target)}`);
  assert.ok(m.maxTurn <= M.COMFORT.TURN_RATE_MAX + 1e-9 && m.maxRollDeg <= 15 + 1e-9);
  m = run(sc, 120, { t0: 20, beats0: 40, g: 0 });
  assert.deepEqual([m.beat.kick, m.beat.now], [0, 0], 'g 0: no kick light');
  const before = m.kicksStarted;
  m = run(sc, 300, { t0: 22, beats0: 44, w: 0, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }) });
  assert.ok(m.kicksFromEnergy >= 9 && m.kicksStarted - before === m.kicksFromEnergy, `no-beat: ${m.kicksFromEnergy}`);
  m = run(sc, 600, { t0: 27, beats0: 54, w: 0 });
  assert.ok(m.glow < M.ACT.GLOW_MIN + 0.05 && m.glow >= M.ACT.GLOW_MIN, 'silence: still lit, at half light');
  assert.equal(sc.press(1, 0, 40000), true); assert.equal(sc.press(2, 0, 40000), true); assert.equal(sc.press(3, 0, 40000), true); assert.equal(sc.press(5, 0, 40000), false);
  const set0 = sc.qa.view.colourSet;
  run(sc, 1, { t0: 40, beats0: 80 });
  assert.deepEqual(sc.qa.triggerLog.slice(-4).map(e => e.fired), [true, true, true, false]);
  assert.equal(sc.qa.view.colourSet, (set0 + 1) % M.COLOUR_SETS.length, 'button 3: the next colour set');
  assert.equal(sc.qa.view.goal.x, 0, 'recentre'); assert.equal(sc.qa.view.morph < 1, true, 'the next shape morphs in');
  sc.dispose();
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  sc.dispose();
});

test('29 conventions: four knobs, clock time, seeded, capture, drop hook, #85 manifest', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH], ['page', PAGE]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
  }
  for (const s of ['panic.js', 'clock.js', 'audio-in.js']) assert.ok(PAGE.includes(`<script src="${s}"></script>`), s);
  assert.ok(PAGE.includes("getContext('webgl2', { antialias: false, alpha: false"));
  for (const [k, n] of [['beatKnob', 1], ['speedKnob', 2], ['turnKnob', 3], ['changeKnob', 4]]) assert.ok(PAGE.includes(`knobParam('${k}', ${n})`), k);
  assert.ok(!PAGE.includes("knobParam('colourKnob'"), 'part 3: the colour knob gave way');
  assert.ok(PAGE.includes('M.beatGainOf(clock, params.beatKnob, params.beatGain)'));
  assert.ok(PAGE.includes('window.__qaNextDrop = b => window.__qaSectionDrop(b, 16, 12)'));
  for (const s of ['audio.due(BEAT_LANES)', 'audio.frameStart(now)', 'audio.readEnergy()', 'window.__panicError', "__panic.calm('init error')"]) assert.ok(PAGE.includes(s), s);
  for (const s of ['checkFramebufferStatus', 'getShaderInfoLog', 'EXT_color_buffer_float']) assert.ok(SCENE.includes(s), s);
  assert.deepEqual(MACROS.map(m => m.name), ['speed', 'turn', 'change', 'intensity'], 'part 3: change takes colour\'s place');
  assert.deepEqual(TRIGGERS.map(t => t.key), ['Z', 'X', 'C'], 'not B or ` (panic.js); part 3: C the colour sets');
  const sc = createScene();
  for (const k of ['init', 'resize', 'frame', 'press', 'release', 'dispose', 'reset']) assert.equal(typeof sc[k], 'function', k);
});

// ---------------------------------------------------------------- part 3 (the brief's Part 3 checks)
const G_GRID = [0, 0.02, 0.1, 0.5, 1, 1.5, 2, 2.5, 3];
test('29 impulses: the count stays in 2..5 and follows the gain, 0 at gain 0, 2 or 3 at gain 1, 5 at the top; never every ring', () => {
  for (let beat = 0; beat < 2000; beat++) {
    assert.equal(M.kickPick(3, beat, 0).count, 0, 'g 0: none');
    const c1 = M.kickPick(3, beat, 1).count; assert.ok(c1 === 2 || c1 === 3, `g 1: ${c1}`);
    assert.equal(M.kickPick(3, beat, 3).count, 5, 'the top: five');
    for (const g of G_GRID.slice(2)) { const p = M.kickPick(3, beat, g); assert.ok(p.count >= 2 && p.count <= 5 && p.rings.length === p.count); assert.ok(p.count < M.IMP.SPAN, 'never every ring'); }
  }
  for (let i = 0; i < 200; i++) { const h = i / 200; let prev = 0; for (const g of G_GRID) { const c = M.impulseCount(g, h); assert.ok(c >= prev, `the count follows the gain (h ${h}, g ${g})`); prev = c; } }
  const mean = g => { let s = 0; for (let b = 0; b < 1000; b++) s += M.kickPick(1, b, g).count; return s / 1000; };
  assert.ok(mean(0.5) < mean(1) && mean(1) < mean(2) && mean(2) < mean(3), 'more rings as the knob goes up');
  assert.ok(M.IMP.TOP < M.IMP.SPAN && M.barChain(1, 3, 3).len < M.IMP.SPAN, 'never every ring, the chain neither');
});
test('29 impulses: the rings differ kick to kick, come from the seed and the beat, are never neighbours, spread along', () => {
  for (const seed of [1, 7, 4242]) for (const g of [0.5, 1, 2, 3]) {
    for (let beat = 1; beat < 1500; beat++) {
      const p = M.kickPick(seed, beat, g), q = M.kickPick(seed, beat - 1, g);
      assert.notDeepEqual(p.rings, q.rings, `seed ${seed} g ${g} beat ${beat}: a fresh pick`);
      assert.ok(!M.hasNeighbours(p.rings), `no neighbours: ${p.rings}`);
      assert.ok(p.rings.every((x, i) => x >= 0 && x < M.IMP.SPAN && (i === 0 || x > p.rings[i - 1])), 'inside the visible rings, ascending');
      p.rings.forEach((x, i) => assert.ok(x >= Math.floor(i * M.IMP.SPAN / p.count) && x < Math.floor((i + 1) * M.IMP.SPAN / p.count), `spread along the tunnel, one a stretch: ${p.rings}`));
    }
    assert.deepEqual(M.kickPick(seed, 77, g), M.kickPick(seed, 77, g), 'the same seed and beat, the same rings');
  }
  let differ = 0; for (let b = 0; b < 100; b++) if (JSON.stringify(M.kickPick(1, b, 1)) !== JSON.stringify(M.kickPick(2, b, 1))) differ++;
  assert.ok(differ > 80, 'another seed, other rings');
  // the scene's own record: no kick ever picked neighbours
  const I = M.impulsesCreate(); for (let b = 0; b < 400; b++) M.fireKick(I, { seed: 9, beat: b, t0: b / 2, phase: b, amp: 1, g: 1 + (b % 3) });
  assert.equal(I.neighbours, 0); assert.ok(I.perKickMin >= 2 && I.perKickMax <= 5);
});
test('29 impulses: the bar\'s first beat sends a chain down 3 or 4 rings in a row, in order', () => {
  const lens = new Set();
  for (let bar = 0; bar < 500; bar++) {
    const ch = M.barChain(5, bar, 1); lens.add(ch.len);
    assert.ok(ch.len === 3 || ch.len === 4);
    ch.rings.forEach((r, i) => { if (i) { assert.equal(r, ch.rings[i - 1] + 1, 'rings in a row'); assert.ok(ch.delays[i] > ch.delays[i - 1], 'one after the other'); } });
    assert.ok(ch.rings[ch.len - 1] < M.IMP.SPAN);
  }
  assert.deepEqual([...lens].sort(), [3, 4]); assert.equal(M.barChain(5, 3, 0).len, 0, 'g 0: no chain');
  const I = M.impulsesCreate(), n = M.fireKick(I, { seed: 5, beat: 8, bpb: 4, t0: 1, phase: 10, amp: 1, g: 1 });   // beat 8: a bar's first
  assert.equal(n, M.barChain(5, 2, 1).len); assert.equal(I.chains, 1);
  const ks = I.list.map(o => o.k), ts = I.list.map(o => o.t0);
  ks.forEach((k, i) => { if (i) { assert.equal(k, ks[i - 1] + 1); assert.ok(ts[i] > ts[i - 1]); } });
  // it fires in order: at a moment between two steps the earlier rings are lit and the later not yet
  const u = M.impulseUniforms(I, 1 + M.IMP.CHAIN_STEP_S * 1.5, M.beatTerms(1), 0);
  assert.ok(u.u[1] > 0 && u.u[5] > 0 && u.u[9] === 0, 'the chain runs ring by ring');
  assert.equal(M.fireKick(M.impulsesCreate(), { seed: 5, beat: 9, bpb: 4, t0: 1, phase: 10, amp: 1, g: 1 }) >= 2, true, 'other beats: the scatter');
});
test('29 impulses: one rise and one fall in about a fifth of a second, the arc racing round; sparks cover part of a ring', () => {
  const xs = []; for (let i = 0; i <= 400; i++) xs.push(M.impulseEnv(i / 1000));
  const top = xs.indexOf(Math.max(...xs));
  for (let i = 1; i <= top; i++) assert.ok(xs[i] >= xs[i - 1], 'rises'); for (let i = top + 1; i < xs.length; i++) assert.ok(xs[i] <= xs[i - 1], 'then falls, no flicker');
  assert.ok(top < 40 && xs[200] < 0.15 && xs[350] === 0, `peak at ${top} ms, ${xs[200]} at 0.2 s, gone by ${M.IMP.LIFE_S} s`);
  assert.ok(close(M.impulseFront(M.IMP.RACE_S), Math.PI) && M.impulseFront(0) === 0 && M.impulseFront(M.IMP.RACE_S / 2) < Math.PI, 'the arc races both ways to the far side');
  const I = M.impulsesCreate();
  for (let n = 0; n < 50; n++) assert.ok(M.fireSpark(I, { seed: 1, n, t0: 0, phase: 0, amp: 1, g: 1 }));
  for (const o of I.list) assert.ok(o.reach >= M.IMP.SPARK_REACH[0] && o.reach <= M.IMP.SPARK_REACH[1] && o.reach < Math.PI && o.amp < 1, 'a short, small arc');
  assert.equal(M.fireSpark(M.impulsesCreate(), { seed: 1, n: 0, t0: 0, phase: 0, amp: 1, g: 0 }), false, 'g 0: no sparks');
});
test('29 the change knob: each step its bars, a change on a bar line, the glide over half the gap', () => {
  assert.deepEqual(M.CHANGE.STEPS, [0, 16, 8, 4, 2, 1]);
  assert.deepEqual([0, 0.1, 0.2, 0.4, 0.55, 0.7, 0.9, 1].map(M.changeEvery), [0, 0, 16, 8, 4, 2, 1, 1], 'it snaps to the steps');
  assert.equal(M.changeEvery(M.CHANGE.DEFAULT), 16, 'untouched: every 16 bars, as part 1');
  for (const every of M.CHANGE.STEPS) {
    const C = M.changeCreate(); let lastAt = null;
    for (let f = 0; f <= 64 * 137; f++) {   // 137 frames a bar: frames never land on the bar line itself
      const bars = 0.3 + f / 137, p = M.changeStep(C, 1, bars, every);
      if (p.at !== lastAt && lastAt !== null) { assert.ok(Number.isInteger(p.at) && p.at % every === 0, `a change at bar ${p.at}`); assert.ok(bars - p.at < 1 / 137 + 1e-9, 'starts on that bar line'); }
      lastAt = p.at;
    }
    if (every === 0) assert.equal(C.n, 0, 'hold: the target holds');
    else { assert.ok(C.gaps.length >= 64 / every - 2 && C.gaps.every(g => g === every), `every ${every}: gaps ${[...new Set(C.gaps)]}`); assert.ok(C.offBarMax <= 1 / 137 + 1e-9); }
  }
  // the glide: from where it was to the new waypoint over half the gap
  for (const every of [16, 4, 1]) {
    const C = M.changeCreate(); M.changeStep(C, 2, every * 3 - 0.01, every); const a = M.changeStep(C, 2, every * 3, every), to = M.WAYPOINTS[a.wp];
    const mid = M.changeStep(C, 2, every * 3 + every * M.CHANGE.GLIDE * 0.5, every), end = M.changeStep(C, 2, every * 3 + every * M.CHANGE.GLIDE, every);
    assert.ok(Math.hypot(end.x - to[0], end.y - to[1]) < 1e-9, 'arrived (as a goal) at half the gap');
    assert.ok(Math.hypot(mid.x - to[0], mid.y - to[1]) > 1e-6 || Math.hypot(a.x - to[0], a.y - to[1]) < 1e-9, 'gliding on the way');
  }
  // at 16 a change falls on the section lines and goes to part 1's waypoint
  const C = M.changeCreate(); for (let b = 0; b < 100; b += 0.05) M.changeStep(C, 1, b, 16);
  assert.equal(C.to, M.sectionPlan(1, Math.floor(99.95 / 16)).wp); assert.equal(C.at % 16, 0);
  // a knob turned mid-way: the next change waits for a bar line of the new step; never between bars
  const D = M.changeCreate(); for (let b = 0; b < 17.5; b += 0.01) M.changeStep(D, 1, b, 16); const n0 = D.n;
  for (let b = 17.5; b < 18.6; b += 0.01) M.changeStep(D, 1, b, 1); assert.equal(D.n, n0 + 1); assert.equal(D.at, 18);
  // turn 0 still a straight tunnel; hold has no wobble
  for (let b = 0; b < 50; b += 1.7) { const p = M.changeTarget({ x: 0.85, y: 0.75 }, b, 0, 1); assert.ok(Math.abs(p.x) < 1e-12 && Math.abs(p.y) < 1e-12); }
  assert.deepEqual(M.changeTarget({ x: 0.5, y: -0.5 }, 3.3, 1, 0), { x: 0.5, y: -0.5 }, 'hold: still');
});
test('29 the change knob: the turning cap holds at the fastest step, targets in opposite corners; the caps unchanged', () => {
  assert.deepEqual(M.COMFORT, { TURN_RATE_MAX: 0.35, TURN_ACC_MAX: 0.6, TURN_TAU: 1.2, ROLL_MAX: 15 * Math.PI / 180, ROLL_RATE_MAX: 10 * Math.PI / 180, ROLL_GAIN: 0.3, WIDEN_MAX: 0.12, WIDEN_RATE_MAX: 0.06 }, 'part 1\'s caps, with the turn at 0.15/s (#357\'s flash measurement)');
  // every bar (2 s at 120 bpm) the goal glides corner to opposite corner over half a bar
  const barS = 2, corners = [[-1, -1], [1, 1]];
  let s = { x: 0, y: 0, vx: 0, vy: 0 }, maxV = 0, maxA = 0, maxStep = 0, maxRoll = 0, roll = 0, far = 0;
  for (let f = 0; f < 60 * 120; f++) {
    const t = f * DT, bar = Math.floor(t / barS), u = (t / barS - bar) / M.CHANGE.GLIDE, g = M.glide(corners[bar % 2], corners[(bar + 1) % 2], u);
    const n = M.easeTarget(s, { x: g[0], y: g[1] }, DT);
    maxV = Math.max(maxV, Math.hypot(n.vx, n.vy)); maxA = Math.max(maxA, Math.hypot(n.vx - s.vx, n.vy - s.vy) / DT); maxStep = Math.max(maxStep, Math.hypot(n.x - s.x, n.y - s.y));
    const nr = M.rollStep(roll, n.x, DT); maxRoll = Math.max(maxRoll, Math.abs(nr)); roll = nr; s = n; far = Math.max(far, Math.abs(s.x));
  }
  assert.ok(maxV <= M.COMFORT.TURN_RATE_MAX + 1e-9 && maxA <= M.COMFORT.TURN_ACC_MAX + 1e-6 && maxStep <= M.COMFORT.TURN_RATE_MAX * DT + 1e-9, `v ${maxV}, a ${maxA}`);
  assert.ok(maxRoll <= M.COMFORT.ROLL_MAX + 1e-12);
  assert.ok(far < 1, `the ride never reaches a corner before the next change comes (|x| up to ${far.toFixed(2)}): correct, the cap is not raised`);
  // the scheduler itself at its fastest step and the turn knob at the corners
  const C = M.changeCreate(); s = { x: 0, y: 0, vx: 0, vy: 0 }; maxV = 0;
  for (let f = 0; f < 60 * 120; f++) { const bars = f * DT / barS, p = M.changeStep(C, 3, bars, 1), g = M.changeTarget(p, bars, 1, 1), n = M.easeTarget(s, g, DT); maxV = Math.max(maxV, Math.hypot(n.vx, n.vy)); s = n; }
  assert.ok(C.n >= 59 && maxV <= M.COMFORT.TURN_RATE_MAX + 1e-9, `${C.n} changes, v ${maxV}`);
});
test('29 scene, part 3: impulses per kick, g 0 none, chains on the 1, no-beat fires from the music, silence fires nothing, the change knob and the pointer', () => {
  const { gl } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 960, height: 540, seed: 1 });
  let m = run(sc, 1200, { g: 1 });
  let I = m.impulses;
  assert.ok(I.kicks >= 38 && I.perKickMin >= 2 && I.perKickMax <= 4 && I.neighbours === 0, `g 1: ${JSON.stringify(I)}`);
  assert.ok(I.scatterMin >= 2 && I.scatterMax <= 3, 'g 1: two or three scattered rings a kick');
  assert.ok(I.chains >= 9 && I.chainMin >= 3 && I.chainMax <= 4, 'a chain each bar');
  assert.ok(I.sparks >= 30, `the off-beat hats throw sparks (${I.sparks})`);
  assert.ok(I.peak > 0 && I.peak <= 0.9 + 1e-9, `g 1: the light at most 0.9 (${I.peak})`);
  const k0 = I.kicks, s0 = I.sparks;
  m = run(sc, 300, { t0: 20, beats0: 40, g: 0 }); I = m.impulses;
  assert.equal(I.kicks, k0, 'g 0: no impulses'); assert.equal(I.sparks, s0, 'g 0: no sparks'); assert.equal(m.beat.now, 0);
  m = run(sc, 300, { t0: 25, beats0: 50, g: 3 }); I = m.impulses;
  assert.equal(I.perKickMax, 5, 'the top: five'); assert.equal(I.scatterMax, 5); assert.ok(I.peak <= M.BEAT.KICK_CAP + 1e-9);
  const k1 = I.kicks;
  m = run(sc, 300, { t0: 30, beats0: 60, w: 0, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }) }); I = m.impulses;
  assert.ok(I.fromEnergy >= 9 && I.kicks - k1 === I.fromEnergy - 0, `no-beat: the music's kicks fire the rings (${I.fromEnergy})`);
  const k2 = I.kicks, s2 = I.sparks;
  m = run(sc, 600, { t0: 35, beats0: 70, w: 0 }); I = m.impulses;
  assert.equal(I.kicks, k2, 'silence: nothing fires'); assert.equal(I.sparks, s2); assert.equal(m.impulses.lit, 0);
  // the change knob: every bar, hold
  m = run(sc, 30 * 4 * 12, { t0: 50, beats0: 100, change: 1, turn: 1 });
  assert.equal(m.change.every, 1); assert.ok(m.change.changes >= 10 && m.change.gapMin === 1 && m.change.gapMax === 1, JSON.stringify(m.change));
  assert.ok(m.maxTurn <= M.COMFORT.TURN_RATE_MAX + 1e-9 && m.maxRollDeg <= 15 + 1e-9, 'the caps hold');
  const n1 = m.change.changes;
  m = run(sc, 30 * 4 * 12, { t0: 80, beats0: 148, change: 0 });
  assert.equal(m.change.every, 0); assert.equal(m.change.changes, n1, 'hold: no change');
  // a pointer from outside: the change knob does nothing
  m = run(sc, 30 * 4 * 6, { t0: 110, beats0: 196, change: 1, turn: 1, pointer: t => ({ x: 0.4, y: -0.3, t }) });
  assert.equal(sc.qa.view.source, 'pointer'); assert.ok(Math.abs(sc.qa.view.goal.x - 0.4) < 1e-9 && Math.abs(sc.qa.view.goal.y + 0.3) < 1e-9, 'the pointer holds the goal');
  sc.dispose();
});
test('29 page, part 3: the change knob, the colour button, hats, __qa', () => {
  for (const s of ["params.changeKnob = knobParam('changeKnob', 4)", "change: M.knobOr(clock, picks, params.changeKnob, params.macro[2])", "const BEAT_LANES = ['kick', 'hat']",
    "$('t3').onclick = () => pressTrigger(3)", "'zxc'.indexOf", "['colourSet', 0, 3]", 'get impulses()', 'get change()', 'comfort: { ...M.COMFORT }', 'kicks, hats, beatWeight']) assert.ok(PAGE.includes(s), s);
  // the entry by its name: since 8 Dec it opens scene.html?s=29-neon-tunnel (stage 2), with the same knobs
  const set = JSON.parse(read('set.json')), neon = set.scenes.find(x => x.name === 'Neon Tunnel');
  assert.deepEqual(neon.query, { s: '29-neon-tunnel', speedKnob: '2', turnKnob: '3', changeKnob: '4' }, 'set.json: on the host, change on knob 4, speed 2, turn 3');
  assert.equal(TRIGGERS[2].name, 'colours');
});

// ---------------------------------------------------------------- the user's asks of 29 Nov: a smoother morph, bigger jags
test('29 jag scale: 1× up to g 1, linear to 3× at the top of the knob, carried by each impulse from when it fired', () => {
  assert.equal(M.BEAT.G_MAX, 3, 'the top of clampG is 3');
  for (const g of [0, 0.5, 1]) assert.equal(M.jagScale(g), 1, `g ${g}`);
  assert.equal(M.jagScale(2), 2); assert.equal(M.jagScale(3), 3); assert.ok(close(M.jagScale(1.5), 1.5) && close(M.jagScale(2.5), 2.5), 'linear between');
  for (let g = -1; g <= 10; g += 0.05) assert.ok(M.jagScale(g) >= 1 && M.jagScale(g) <= 3, `never above 3 (g ${g})`);
  assert.equal(M.jagScale(NaN), 1); assert.ok(close(M.JAG.BASE * M.JAG.MAX, 0.39), '±0.39 at the top');
  // a kick at g 3 carries 3×, at g 1 1×: the scatter, the chain and the sparks; the section's ring is not the knob's
  const at = (g, beat) => { const I = M.impulsesCreate(); M.fireKick(I, { seed: 1, beat, t0: 0, phase: 0, amp: 1, g }); return I; };
  for (const [g, js] of [[3, 3], [1, 1], [2, 2]]) for (const beat of [5, 8]) {   // beat 8: a bar's first, the chain
    const I = at(g, beat), u = M.impulseUniforms(I, 0.03, M.beatTerms(g), 0);
    assert.ok(I.list.length >= 2 && I.list.every(o => o.js === js) && I.jagMax === js, `g ${g} beat ${beat}`);
    for (let i = 0; i < I.list.length; i++) assert.ok(close(u.u2[4 * i + 1], js, 1e-6), 'reaches the shader in uImp2[i].y');
  }
  const S = M.impulsesCreate(); M.fireSpark(S, { seed: 1, n: 0, t0: 0, phase: 0, amp: 1, g: 3 }); assert.equal(S.list[0].js, 3, 'sparks too');
  const F = M.impulsesCreate(); M.fireSection(F, 0, 0); assert.equal(F.list[0].js, 1); assert.equal(F.jagMax, 0, 'the section ring is not the beat knob\'s');
  // a later change of gain does not change an impulse already firing; the light is today's
  const I = at(3, 5), u1 = M.impulseUniforms(I, 0.02, M.beatTerms(3), 0), j1 = Array.from(u1.u2), u2 = M.impulseUniforms(I, 0.04, M.beatTerms(1), 0);
  for (let i = 0; i < I.list.length; i++) assert.equal(u2.u2[4 * i + 1], j1[4 * i + 1], 'still 3× after the knob went down');
  M.fireKick(I, { seed: 1, beat: 6, t0: 0.04, phase: 0, amp: 1, g: 1 });
  assert.deepEqual(I.list.map(o => o.js), [...Array(5).fill(3), ...Array(I.list.length - 5).fill(1)], 'old ones keep 3×, the new kick 1×');
  for (const g of [1, 3]) { const J = at(g, 5); assert.ok(M.impulseUniforms(J, 0.03, M.beatTerms(g), 0).peak <= Math.min(M.BEAT.KICK_CAP, M.BEAT.KICK * g) + 1e-9, 'the light under its caps, as before'); }
  assert.deepEqual(at(3, 5).list.map(o => [o.k, o.th, o.jag]), (() => { const I0 = M.impulsesCreate(); M.fireKick(I0, { seed: 1, beat: 5, t0: 0, phase: 0, amp: 1, g: 3 }); return I0.list.map(o => [o.k, o.th, o.jag]); })(), 'the picks unchanged');
  assert.ok(SCENE.includes('jag(th0, uImp2[i].x, uImp2[i].y)'), 'the shader reads it');
});

test('29 the morph: 4 bars, smootherstep (monotonic, flat at both ends)', () => {
  assert.equal(M.MORPH_BARS, 4);
  let prev = -1; for (let i = 0; i <= 1000; i++) { const y = M.smoother01(i / 1000); assert.ok(y >= prev); prev = y; }
  assert.equal(M.smoother01(0), 0); assert.equal(M.smoother01(1), 1); assert.ok(close(M.smoother01(0.5), 0.5));
  const h = 1e-4, slope = u => (M.smoother01(u + h) - M.smoother01(u - h)) / (2 * h);
  assert.ok(M.smoother01(h) / h < 1e-6 && (1 - M.smoother01(1 - h)) / h < 1e-6, 'zero slope at both ends');
  assert.ok(close(slope(0.5), 1.875, 1e-6), 'the steepest in the middle, 15/8');
  // it takes 4 bars from the bar it came due
  const S = M.morphCreate(0), walk = (to, want) => { for (let x = S.lastBars + 0.01; x < to - 1e-9; x += 0.01) M.morphStep(S, x, want); M.morphStep(S, to, want); };
  M.morphStep(S, 10, 0); walk(11, 0); M.morphStep(S, 11, 2); assert.deepEqual([S.a, S.b, S.m], [0, 2, 0]);
  walk(13, 2); assert.ok(close(S.m, 0.5));
  walk(14.999, 2); assert.ok(S.m < 1 && M.morphing(S)); M.morphStep(S, 15, 2); assert.equal(S.m, 1); assert.ok(!M.morphing(S));
  // a section line: the morph counts from the line, not from the frame that saw it
  const T = M.morphCreate(0); M.morphStep(T, 15.99, 0); M.morphStep(T, 16.01, 1, 16); assert.ok(close(T.at, 16) && close(T.m, M.smoother01(0.01 / 4)));
  // a seek keeps the progress (no jump either way)
  const U = M.morphCreate(0); M.morphStep(U, 4, 0); M.morphStep(U, 5, 1); M.morphStep(U, 5.5, 1); M.morphStep(U, 6, 1); const m0 = U.m;
  M.morphStep(U, 1, 1); assert.ok(close(U.m, m0), 'a seek back'); M.morphStep(U, 40, 1); assert.ok(close(U.m, m0), 'a seek ahead');
});

// the drawn shape as weights of circle, rounded square, hexagon
const weights = S => { const w = [0, 0, 0]; w[S.a] += 1 - S.m; w[S.b] += S.m; return w; };
test('29 the morph: a shape due mid-morph waits, the drawn mix never steps back', () => {
  const S = M.morphCreate(0), per = 137;   // frames a bar
  let prevW = weights(S), prevM = 1, prevAB = '0,0', maxStep = 0;
  for (let f = 0; f <= 20 * per; f++) {
    const bars = 15 + f / per;
    // the section at bar 16 brings hexagon; mid-morph at bar 17.3 a section change (or button 2) brings rounded square
    const want = bars < 16 ? 0 : bars < 17.3 ? 2 : 1;
    M.morphStep(S, bars, want, bars >= 16 && bars - 1 / per < 16 ? 16 : bars);
    const w = weights(S), ab = `${S.a},${S.b}`;
    maxStep = Math.max(maxStep, ...w.map((x, i) => Math.abs(x - prevW[i])));
    if (ab === prevAB) assert.ok(S.m >= prevM - 1e-12, `bar ${bars}: the mix never moves back (${prevM} → ${S.m})`);
    else assert.ok(prevM > 1 - 1e-5 && S.a === +prevAB.split(',')[1], `bar ${bars}: a new morph starts only from a finished one, from where the picture is`);
    if (bars > 16 && bars < 20) assert.deepEqual([S.a, S.b], [0, 2], 'the waiting shape does not cut in');
    prevW = w; prevM = S.m; prevAB = ab;
  }
  assert.ok(maxStep < 2 / per, `no jump: at most ${maxStep} of a shape a frame`);
  assert.ok(close(S.at, 20), 'the waiting shape starts where the first morph ended, bar 20'); assert.deepEqual([S.a, S.b, S.m], [2, 1, 1]);
  assert.equal(S.n, 2); assert.ok(S.dur.every(d => Math.abs(d - 4) < 1.01 / per), `each morph took 4 bars: ${S.dur}`);
});

test('29 scene: the morph is the same at 30 and 144 fps, a section change and button 2 queue, never a step back', () => {
  assert.notEqual(M.sectionPlan(6, 1).shape, M.sectionPlan(6, 0).shape, 'seed 6: section 1 brings a new shape');
  const rec = fps => {
    const { gl } = fakeGL(), sc = createScene(); sc.init(gl, { width: 960, height: 540, seed: 6 });
    const out = new Map(); let prevW = null, prevM = 1, prevAB = null, maxStep = 0, pressed = false;
    for (let f = 0; f <= 24 * fps; f++) {
      const t = f / fps, beats = 56 + 2 * t, bars = beats / 4;   // bars 14 to 26 at 120 bpm
      if (!pressed && bars >= 17.5) { pressed = true; assert.equal(sc.press(2, 0, t * 1000), true, 'button 2 is queued, not refused'); }
      sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, beatWeight: 1, energy: { kick: 0, level: 0.5, bands: {} }, controls: { beatGain: 1, speed: 0.5, turn: 0.6, change: M.CHANGE.DEFAULT, intensity: 1 } });
      const s = sc.qa.metrics.shape, A = M.SHAPES.indexOf(s.a), B = M.SHAPES.indexOf(s.b), w = weights({ a: A, b: B, m: s.morph }), ab = `${A},${B}`;
      if (prevW) maxStep = Math.max(maxStep, ...w.map((x, i) => Math.abs(x - prevW[i])));
      if (ab === prevAB) assert.ok(s.morph >= prevM - 1e-12, 'never back'); else if (prevAB !== null) assert.ok(prevM > 1 - 1e-5, `a new morph only after the last one finished (${prevM})`);
      prevW = w; prevM = s.morph; prevAB = ab;
      if (Math.abs(t * 6 - Math.round(t * 6)) < 1e-9) out.set(Math.round(t * 6), [ab, s.morph]);   // every 1/6 s, on both frame grids
    }
    const m = sc.qa.metrics.shape; sc.dispose();
    return { out, maxStep, m };
  };
  const a = rec(30), b = rec(144);
  assert.equal(a.out.size, b.out.size);
  for (const [k, [ab, m]] of a.out) { const o = b.out.get(k); assert.equal(o[0], ab, `t ${k / 6}: the same shapes`); assert.ok(Math.abs(o[1] - m) < 1e-9, `t ${k / 6}: the same mix (${m} vs ${o[1]})`); }
  const p = s => a.out.get(s * 6);   // bars 14 + t/2
  assert.deepEqual(p(6)[0].split(',').map(Number), [0, 2], 'bar 17: the section\'s hexagon morphs in');
  assert.ok(close(p(8)[1], 0.5, 1e-9), 'bar 18: half way, two bars in');
  assert.deepEqual(p(14)[0].split(',').map(Number), [2, 0], 'bar 21: button 2\'s shape waited for bar 20, then morphs in');
  assert.equal(a.m.morphs, 2); assert.equal(a.m.morphBars, 4); assert.ok(a.m.durMin > 3.9 && a.m.durMax <= 4 + 1e-9, `measured ${a.m.durMin}..${a.m.durMax} bars`);
  assert.ok(a.maxStep < 0.02 && b.maxStep < 0.005, `no jump (${a.maxStep}, ${b.maxStep} a frame)`);
});

test('29 page: ?qaShape, the jag and the shape in __qa', () => {
  for (const s of ["q('qaShape')", "num('qaShapeAt', 0, 3600)", 'qaShape: qaS !== null', 'get shape()']) assert.ok(PAGE.includes(s), s);
  const { gl } = fakeGL(), sc = createScene(); sc.init(gl, { width: 960, height: 540, seed: 1 });
  let m = run(sc, 60, { g: 3 }); assert.equal(m.beat.jag, 3); assert.equal(m.impulses.jagMax, 3);
  m = run(sc, 60, { t0: 1, beats0: 2, g: 1 }); assert.equal(m.beat.jag, 1);
  const sc2 = createScene(); sc2.init(fakeGL().gl, { width: 960, height: 540, seed: 1 });
  for (let f = 0; f <= 30 * 6; f++) { const t = f / 30; sc2.frame({ t, beats: 2 * t, bpb: 4, bpm: 120, now: t * 1000, beatWeight: 1, energy: { kick: 0, level: 0, bands: {} }, controls: { beatGain: 1, qaShape: t >= 2 ? 2 : null } }); }
  const s = sc2.qa.metrics.shape; assert.deepEqual([s.a, s.b, s.morphs], ['circle', 'hexagon', 1]); assert.ok(s.morph > 0.4 && s.morph < 0.6, `?qaShape at 2 s: half way at 6 s (${s.morph})`);
  sc.dispose(); sc2.dispose();
});
