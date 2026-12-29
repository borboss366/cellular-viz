// 31 · Gauge Lattice (docs/done/CELLULAR_VIZ_BRIEF_GAUGE_LATTICE.md): the brief's maths checks on
// experiments/31-gauge-lattice-math.mjs, each with its tolerance (a plane wave's frequency against the dispersion
// relation; the energy held with no damping; a hit below the gap adds no lump, at or above exactly one; three
// different charges at a bead give one neutral spark; the same seed gives the same run), the view's caps and the
// size floors, the scene module against a stand-in WebGL2 context, and the scene host's contract as the other hosted
// scenes meet it (bootHost with stand-ins, through the module's HOST), as glyphrain30.test.mjs checks it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/31-gauge-lattice-math.mjs';
import * as G from '../../../experiments/31-gauge-lattice.mjs';
import { createScene, MACROS, TRIGGERS, DETAIL, HOST } from '../../../experiments/31-gauge-lattice.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('31-gauge-lattice.mjs'), MATH = read('31-gauge-lattice-math.mjs');
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ---------------------------------------------------------------- the field
// tolerances (stated here, and in the PR): the frequency within 0.5 % (velocity Verlet at H = 0.1 is off by about
// (ωH)²/24, 0.33 % at the highest wave tried); the energy within 0.5 % over 500 sim units (it measured 0.26 %)
const FREQ_TOL = 0.005, ENERGY_TOL = 0.005;

test('31 lattice: 28x16 beads, 852 threads, the neighbours on the net', () => {
  assert.equal(M.NX, 28); assert.equal(M.NY, 16); assert.equal(M.LINKS.n, 27 * 16 + 28 * 15);
  for (let l = 0; l < M.LINKS.n; l++) assert.ok(M.neighbours(M.LINKS.a[l]).includes(M.LINKS.b[l]));
  assert.deepEqual(M.neighbours(0).sort((a, b) => a - b), [1, 28]); assert.equal(M.neighbours(30).length, 4);
});

test('31 field: a plane wave oscillates at the frequency of ω² = 4c²(sin²(kx/2) + sin²(ky/2)) + m², within 0.5 %', () => {
  for (const [n, q, m] of [[1, 0, 0], [3, 2, 0], [5, 1, 0.6], [2, 3, 1.2], [0, 1, 1.2], [13, 7, 0.3], [7, 4, 0.9]]) {
    const F = M.fieldCreate({ edge: 'periodic' }), kx = 2 * Math.PI * n / M.NX, ky = 2 * Math.PI * q / M.NY, w = M.omegaOf(kx, ky, m);
    for (let j = 0; j < M.NY; j++) for (let i = 0; i < M.NX; i++) { const k = j * M.NX + i, ph = kx * i + ky * j; F.phi[k] = Math.cos(ph); F.pi[k] = w * Math.sin(ph); }
    // the wave's phase from its projections on cos and sin of k·x, unwrapped over 400 sim units
    let prev = 0, phase = 0;
    const steps = 4000;
    for (let s = 0; s < steps; s++) {
      M.fieldStep(F, M.FIELD.H, m, 0);
      let c = 0, sn = 0;
      for (let j = 0; j < M.NY; j++) for (let i = 0; i < M.NX; i++) { const k = j * M.NX + i, ph = kx * i + ky * j; c += F.phi[k] * Math.cos(ph); sn += F.phi[k] * Math.sin(ph); }
      const a = Math.atan2(sn, c); let d = a - prev;
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      phase += d; prev = a;
    }
    const measured = phase / (steps * M.FIELD.H);
    assert.ok(Math.abs(measured - w) / w <= FREQ_TOL, `k (${n}, ${q}) m ${m}: ω ${w.toFixed(5)}, measured ${measured.toFixed(5)}`);
  }
  // the gap: nothing rings below m (the longest wave on the net rings at m), and long waves barely move with it on
  assert.ok(close(M.omegaOf(0, 0, 1.2), 1.2)); assert.ok(M.omegaOf(0.1, 0, 1.2) > 1.2);
  assert.ok(close(M.groupSpeed(1e-6, 0), 1, 1e-6), 'no gap: long waves at the full speed');
  assert.ok(M.groupSpeed(M.LUMP.K_GAP, M.GAP.M_MAX) < 0.25 * M.groupSpeed(M.LUMP.K_FREE, 0), 'the gap on: a lump\'s carrier is slow');
});

test('31 field: with no damping the energy is conserved within 0.5 %, with fixed and wrapped edges; damping only drains it', () => {
  for (const edge of ['fixed', 'periodic']) for (const m of [0, 0.6, 1.2]) {
    const F = M.fieldCreate({ edge });
    M.addPacket(F, { x0: 10, y0: 8, sigma: 1.5, kx: 1, ky: 0.3, amp: 1, m });
    M.addPacket(F, { x0: 1.5, y0: 0, sigma: 1.4, kx: 0.9, ky: 0, amp: 1, m, band: 'x' });
    const E0 = M.fieldEnergy(F, m);
    let worst = 0;
    for (let s = 0; s < 5000; s++) { M.fieldStep(F, M.FIELD.H, m, 0); worst = Math.max(worst, Math.abs(M.fieldEnergy(F, m) - E0) / E0); }
    assert.ok(worst <= ENERGY_TOL, `${edge} m ${m}: drift ${(100 * worst).toFixed(3)} %`);
  }
  const F = M.fieldCreate(); M.addPacket(F, { x0: 14, y0: 8, sigma: 1.5, kx: 1, ky: 0, amp: 1, m: 0 });
  let prev = M.fieldEnergy(F, 0);
  for (let s = 0; s < 600; s++) { M.fieldStep(F, M.FIELD.H, 0, M.FIELD.GAMMA); const e = M.fieldEnergy(F, 0); assert.ok(e <= prev * (1 + 2e-3), 'damped: no energy from nowhere'); prev = e; }
  assert.ok(prev < 0.01 * M.fieldEnergy((() => { const G2 = M.fieldCreate(); M.addPacket(G2, { x0: 14, y0: 8, sigma: 1.5, kx: 1, ky: 0, amp: 1, m: 0 }); return G2; })(), 0), 'ripples fade');
  // the bead energies add up to the field's energy (away from the edges, where the ghost links count once)
  const H2 = M.fieldCreate(); M.addPacket(H2, { x0: 14, y0: 8, sigma: 1.2, kx: 0.7, ky: 0.4, amp: 1, m: 0.8 });
  assert.ok(close(M.nodeEnergy(H2, 0.8).reduce((a, b) => a + b, 0), M.fieldEnergy(H2, 0.8), 1e-6));
});

// ---------------------------------------------------------------- lumps are whole
test('31 lumps are whole: a hit below the gap adds no lump (the field untouched), at or above it adds exactly one', () => {
  for (const m of [0, 0.3, 0.6, 0.9, 1.2]) {
    const thr = M.hitThreshold(m);
    assert.ok(thr >= M.HIT.MIN && thr <= M.HIT.MIN + M.HIT.SPAN + 1e-12);
    for (const s of [0, 0.5 * thr, thr - 1e-6]) {
      const W = M.worldCreate(4); W.m = m;
      const phi = [...W.F.phi], pi = [...W.F.pi];
      assert.equal(M.hitLump(W, s, 1), false, `m ${m} s ${s}`);
      assert.equal(W.lumps, 0); assert.equal(W.belowGap, 1); assert.deepEqual([...W.F.phi], phi); assert.deepEqual([...W.F.pi], pi);
      assert.equal(M.fieldEnergy(W.F, m), 0, 'no energy added');
    }
    for (const s of [thr, 0.5 * (thr + 1), 1]) {
      const W = M.worldCreate(4); W.m = m;
      assert.equal(M.hitLump(W, s, 1), true, `m ${m} s ${s}`);
      assert.equal(W.lumps, 1, 'exactly one');
      // a whole lump: never less than MIN_FRAC of a full one (the smallest is still most of a full lump's energy)
      const full = M.worldCreate(4); full.m = m; M.hitLump(full, 1, 1);
      const ratio = M.fieldEnergy(W.F, m) / M.fieldEnergy(full.F, m);
      assert.ok(ratio >= M.LUMP.MIN_FRAC ** 2 - 1e-9 && ratio <= 1 + 1e-9, `m ${m} s ${s}: ${ratio}`);
    }
  }
  // the gap raises the bar: a middling hit makes a lump with the gap off and only shimmer with it on
  const off = M.worldCreate(2), on = M.worldCreate(2); on.m = M.GAP.M_MAX;
  assert.equal(M.hitLump(off, 0.45, 1), true); assert.equal(M.hitLump(on, 0.45, 1), false);
  // g 0: the beat terms add nothing
  const z = M.worldCreate(2); assert.equal(M.hitLump(z, 1, M.beatTerms(0).lump), false); assert.equal(z.lumps, 0);
  // a different bead each time, at least MIN_APART from the last, inside the margin
  let prev = null;
  for (let n = 0; n < 400; n++) {
    const p = M.lumpBead(9, n, prev);
    assert.ok(p[0] >= 0 && p[0] < M.NX && p[1] >= 0 && p[1] < M.NY);
    if (prev) assert.ok(Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= M.LUMP.MIN_APART, `lump ${n}`);
    prev = p;
  }
});

test('31 the gap: the knob\'s ends, the section arc (on at bar 12 over a beat, off at the next section\'s first beat)', () => {
  assert.deepEqual(M.gapRange(0), { lo: 0, hi: 0 }); assert.deepEqual(M.gapRange(1), { lo: M.GAP.M_MAX, hi: M.GAP.M_MAX });
  assert.deepEqual(M.gapRange(0.5), { lo: 0, hi: M.GAP.M_MAX });
  for (const bpb of [3, 4]) {
    assert.equal(M.dropEnv(0, bpb), 0); assert.equal(M.dropEnv(12 * bpb - 0.01, bpb), 0); assert.equal(M.dropEnv(12 * bpb + 1, bpb), 1);
    assert.ok(M.dropEnv(12 * bpb + 0.5, bpb) > 0 && M.dropEnv(12 * bpb + 0.5, bpb) < 1, 'a ramp, not a step');
    assert.equal(M.dropEnv(16 * bpb - 0.01, bpb), 1); assert.equal(M.dropEnv(16 * bpb + 1, bpb), 0); assert.ok(M.dropEnv(16 * bpb + 0.5, bpb) < 1);
    let prev = M.dropEnv(0, bpb);
    for (let b = 0.01; b < 40 * bpb; b += 0.01) { const e = M.dropEnv(b, bpb); assert.ok(Math.abs(e - prev) < 0.05, `no step at ${b}`); prev = e; }
  }
  assert.equal(M.massOf(0.5, 0), 0); assert.equal(M.massOf(0.5, 1), M.GAP.M_MAX); assert.equal(M.massOf(0, 1), 0); assert.equal(M.massOf(1, 0), M.GAP.M_MAX);
});

// ---------------------------------------------------------------- the sparks
test('31 sparks: three different charges at one bead give one neutral spark (and a white flash); two, or two alike, do not', () => {
  const place = (W, k, c) => { const sp = { id: W.sparkIds++, a: k, b: k, prev: -1, u: -1, wait: 0, charge: c, age: 0, life: Infinity, r: 1 }; W.sparks.push(sp); return sp; };
  const W = M.worldCreate(5);
  place(W, 100, 0); place(W, 100, 1); place(W, 100, 2); place(W, 101, 0);
  assert.equal(M.resolveMeets(W), 1);
  assert.equal(W.meets, 1); assert.equal(W.sparks.filter(s => s.charge === M.CHARGE.NEUTRAL).length, 1, 'one neutral spark');
  assert.equal(W.sparks.find(s => s.charge === M.CHARGE.NEUTRAL).a, 100, 'at that bead');
  assert.deepEqual(W.sparks.filter(s => s.charge <= 2).map(s => [s.a, s.charge]), [[101, 0]], 'the three are gone, the other stays');
  assert.equal(W.flashes.length, 1); assert.equal(W.flashes[0].kind, 'meet'); assert.equal(W.flashes[0].k, 100);
  for (const cs of [[0, 1], [0, 0, 1], [1, 1, 1], [0, 1, M.CHARGE.ANTI + 2], [0, 1, M.CHARGE.NEUTRAL]]) {
    const V = M.worldCreate(5); cs.forEach(c => place(V, 50, c));
    assert.equal(M.resolveMeets(V), 0, JSON.stringify(cs)); assert.equal(V.sparks.length, cs.length);
  }
  // six at one bead (two of each): one merge per bead per step; the other three wait for the next
  const D = M.worldCreate(5); [0, 1, 2, 0, 1, 2].forEach(c => place(D, 60, c));
  assert.equal(M.resolveMeets(D), 1); assert.equal(D.sparks.filter(s => s.charge <= 2).length, 3);
  // a running world: the charges the colour knob asks for, and they meet (the field pushes, they seek each other)
  assert.equal(M.chargedFor(0), 3); assert.equal(M.chargedFor(1), 15); assert.equal(M.chargedFor(0.5) % 3, 0);
  const R = M.worldCreate(3);
  for (let f = 0; f < 3600; f++) { if (f % 30 === 0) M.hitLump(R, 1, 1); if (f % 120 === 0) M.addFront(R, 0.8); M.worldAdvance(R, 1 / 60, { charged: M.chargedFor(0.5) }); }
  assert.ok(R.meets >= 2, `meets in a minute: ${R.meets}`);
  assert.ok(R.sparks.filter(s => s.charge <= 2).length <= M.chargedFor(0.5), 'never more charges than asked');
  assert.ok(R.dustShed > 0, 'the fronts shed dust');
});

test('31 the pair: pulled apart with a tube between, it snaps into two pairs (four sparks, a flash), then can be pulled again', () => {
  const W = M.worldCreate(6);
  assert.equal(M.pullPair(W), true); assert.equal(M.pullPair(W), false, 'one at a time');
  const P = W.pair, e0 = M.pairEnds(P);
  assert.ok(e0.right - e0.left < 1.5 && e0.tube === 0);
  for (let s = 0; s < Math.round(0.5 * M.PAIR.PULL / M.FIELD.H); s++) M.worldStep(W, M.FIELD.H, { charged: 0 });
  const e1 = M.pairEnds(W.pair); assert.ok(e1.right - e1.left > 3 && e1.tube > 0.5, 'drawn apart, the tube lit');
  for (let s = 0; s < Math.round(0.6 * M.PAIR.PULL / M.FIELD.H); s++) M.worldStep(W, M.FIELD.H, { charged: 0 });
  assert.equal(W.pair, null); assert.equal(W.snaps, 1);
  const four = W.sparks.filter(s => s.charge === P.charge || s.charge === M.CHARGE.ANTI + P.charge);
  assert.equal(four.length, 4); assert.equal(four.filter(s => s.charge === P.charge).length, 2, 'two charges and two anti-charges');
  assert.ok(W.flashes.some(f => f.kind === 'snap'));
  assert.equal(M.pullPair(W), true);
});

// ---------------------------------------------------------------- the same seed, the same run
function scripted(seed, frames = 1800) {
  const W = M.worldCreate(seed);
  for (let f = 0; f < frames; f++) {
    W.m = M.massOf(0.5, M.dropEnv(f / 30, 4));
    if (f % 30 === 0) M.hitLump(W, f % 60 === 0 ? 1 : 0.5, 1);
    if (f % 120 === 0) M.addFront(W, 0.8);
    if (f === 600) M.pullPair(W);
    M.worldAdvance(W, 1 / 60, { charged: M.chargedFor(0.7) });
  }
  return W;
}
test('31 the same seed gives the same run (field, sparks, dust, counters); another seed another', () => {
  const a = scripted(7), b = scripted(7), c = scripted(8);
  assert.deepEqual(a, b);
  assert.notDeepEqual([...a.F.phi], [...c.F.phi]);
  assert.ok(a.lumps > 20 && a.fronts > 10 && a.snaps === 1, `${a.lumps} lumps, ${a.fronts} fronts, ${a.snaps} snaps`);
});

// ---------------------------------------------------------------- the beat gain, the view, the sizes
test('31 the beat gain: lumps and fronts scale with g, each under its cap; g 0 adds nothing; g 1 as designed', () => {
  assert.deepEqual(M.beatTerms(1), { g: 1, lump: M.BEAT.LUMP, front: M.BEAT.FRONT });
  for (const g of [undefined, null, NaN]) assert.equal(M.beatTerms(g).g, 1);
  assert.deepEqual(M.beatTerms(0), { g: 0, lump: 0, front: 0 });
  const T3 = M.beatTerms(9); assert.equal(T3.g, 3); assert.equal(T3.lump, M.BEAT.LUMP_CAP); assert.equal(T3.front, M.BEAT.FRONT_CAP);
  const W = M.worldCreate(1); assert.equal(M.addFront(W, 0), false); assert.equal(W.fronts, 0);
  // a bead's lift never passes its cap, whatever piles up
  for (const p of [-50, -2, 0, 2, 50]) assert.ok(Math.abs(M.LIFT.K * M.softLift(p)) <= M.COMFORT.LIFT_CAP + 1e-12);
});

test('31 the view: the knob from nearly flat-on to grazing, the drift, no turn faster than the cap; the net fills the frame', () => {
  assert.equal(M.elevOf(0), M.VIEW.ELEV_FLAT); assert.equal(M.elevOf(1), M.VIEW.ELEV_GRAZE);
  for (const k of [0, 0.5, 1]) {
    let v = null, maxRate = 0;
    for (let f = 0; f < 60 * 120; f++) {
      const kk = f > 3000 && f < 3600 ? 1 - k : k;   // the knob thrown to the other end for ten seconds
      const nv = M.viewStep(v, M.viewTarget(kk, f / 60, 3), 1 / 60);
      if (v) maxRate = Math.max(maxRate, nv.rate);
      v = nv;
      assert.ok(Math.abs(v.yaw) <= M.VIEW.YAW_DRIFT + 1e-9);
    }
    assert.ok(maxRate <= M.VIEW.TURN_CAP + 1e-9, `turn ${maxRate} °/s`);
  }
  // the net across the frame at both ends and the middle; its far edge high in the frame (the grazing end as high
  // as the horizon allows); the beads at least 6 px and the threads 2 px at 960x540 (the floors), and the floor is
  // rarely needed for the beads (their own size is near 6 px at the farthest)
  for (const [k, top] of [[0, 0.8], [0.5, 0.7], [1, 0.35]]) {
    const cam = M.camera({ elev: M.elevOf(k), yaw: 0 }, 16 / 9);
    let x1 = -9, y0 = 9, y1 = -9, wmax = 0;
    for (let q = 0; q < M.NX * M.NY; q++) { const [x, z] = M.beadXZ(q), p = M.project(cam.mvp, [x, 0, z]); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); wmax = Math.max(wmax, p.w); }
    assert.ok(x1 >= 0.95 && y0 <= -1 && y1 >= top, `view ${k}: x to ${x1.toFixed(2)}, y ${y0.toFixed(2)}..${y1.toFixed(2)}`);
    assert.ok(M.beadPx(wmax, cam.focal, 540) >= 6 && M.threadPx(wmax, cam.focal, 540) >= 2);
    assert.ok(M.pxAt(M.SIZE.BEAD_D, wmax, cam.focal, 540) >= 5, `view ${k}: the farthest bead's own size`);
  }
  assert.equal(M.beadPx(1e6, 1, 1080), 12, 'the floor scales with the frame'); assert.equal(M.threadPx(1e6, 1, 540), 2);
  assert.ok(M.threadPx(1e6, 1, 540, 1) > M.threadPx(1e6, 1, 540, 0), 'a stretched thread thickens');
});

test('31 colour: the heat scale runs cyan → amber → white-gold (mixed in Oklab); the charges only on the sparks', () => {
  const lin = h => M.srgbToLinear(M.hexToSrgb(h)), P = M.heatPalette();
  assert.equal(P.length, 3 * M.PAL_N);
  [0, 1, 2].forEach(i => assert.ok(close(P[i], lin('#35d6ff')[i], 1e-4), 'cyan at 0'));
  [0, 1, 2].forEach(i => assert.ok(close(P[3 * (M.PAL_N - 1) + i], lin('#fff1c9')[i], 1e-4), 'white-gold at 1'));
  assert.ok(M.heatOf(0) === 0 && M.heatOf(1e9) <= 1 && M.heatOf(M.E_SCALE) > 0.6);
  assert.equal(M.PALETTE.BG, '#03070d'); assert.equal(M.PALETTE.HOT, '#ffb14a'); assert.equal(M.PALETTE.ACCENT, '#ffffff');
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
      return (...a) => { calls[k] = (calls[k] || 0) + 1; if (k === 'shaderSource') (calls.sources = calls.sources || []).push(a[1]); };
    },
  });
  return { gl, live, calls };
}
// n frames at 120 bpm, 60 fps; the clock's kick on every beat (ages in s), as the host passes them
function run(sc, n, { t0 = 0, beats0 = 0, g = 1, w = 1, energy = () => ({ kick: 0, level: 0, bands: {} }), ctl = {}, kicks = true } = {}) {
  for (let f = 0; f < n; f++) {
    const t = t0 + f / 60, beats = beats0 + f / 30, prev = beats0 + (f - 1) / 30;
    const k = f > 0 && Math.floor(beats) > Math.floor(prev) ? [(beats - Math.floor(beats)) * 0.5] : [];
    sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: kicks ? k : [], beatWeight: w, energy: energy(f), controls: { beatGain: g, gap: 0.5, view: 0.5, colour: 0.5, intensity: 1, ...ctl } });
  }
  return sc.qa.metrics;
}

test('31 scene: init, kicks drop lumps, bars send fronts, the drop opens the gap, g 0, no-beat, silence, dispose frees every GL object', () => {
  const { gl, live, calls } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 960, height: 540, seed: 1 });
  assert.ok(live.size > 0); assert.equal(sc.qa.renderScale, 0.5);
  let m = run(sc, 300, { beats0: 0.001 });
  assert.equal(m.lumps, 9, '9 kicks in 5 s after the first frame, a lump each'); assert.equal(m.fronts, 2, 'bars 1 and 2: a front each');
  assert.equal(m.mass, 0, 'the build-up: no gap'); assert.ok(m.heatMax > 0.5, `the lumps are hot: ${m.heatMax}`);
  assert.equal(calls.drawArraysInstanced, 300 * 5, 'threads and beads twice (the reflection), the sprites');
  assert.equal(calls.drawArrays, 300 * 5, '4 downsamples, the final pass');
  assert.ok(m.beadPx >= 6 && m.threadPx >= 2, `sizes ${m.beadPx} ${m.threadPx}`);
  assert.deepEqual(sc.qa.view.render, [960, 540]); assert.deepEqual(sc.qa.view.grid, [28, 16]);
  // the drop (bar 12): the gap on, and a middling no-beat kick now only shimmers
  m = run(sc, 200, { t0: 5, beats0: 47 });
  assert.equal(m.mass, M.GAP.M_MAX); assert.equal(m.drop, 1);
  const l0 = m.lumps;
  m = run(sc, 120, { t0: 9, beats0: 52, w: 0, kicks: false, energy: f => ({ kick: 0.5 * Math.exp(-(f % 30) / 9), level: 0.3, bands: {} }) });
  assert.equal(m.lumps, l0, 'below the gap: no lump'); assert.ok(m.belowGap >= 3 && m.shimmer > 0, 'shimmer instead');
  // the next section: the gap off over its first beat
  m = run(sc, 120, { t0: 12, beats0: 64 });
  assert.equal(m.mass, 0);
  // g 0: kicks and bars add nothing
  const before = [sc.qa.metrics.lumps, sc.qa.metrics.fronts];
  m = run(sc, 240, { t0: 15, beats0: 70, g: 0 });
  assert.deepEqual([m.lumps, m.fronts], before); assert.equal(m.beat.lump, 0);
  // no-beat: the music's own kicks drop the lumps (strong ones, the gap off)
  m = run(sc, 300, { t0: 20, beats0: 76, w: 0, kicks: false, energy: f => ({ kick: 0.95 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }) });
  assert.ok(m.lumpsFromEnergy >= 9, `energy lumps ${m.lumpsFromEnergy}`);
  // silence: no lumps, no fronts, the net calms (it still breathes)
  const s0 = [m.lumps, m.fronts];
  m = run(sc, 900, { t0: 30, beats0: 90, w: 0, kicks: false });
  assert.deepEqual([m.lumps, m.fronts], s0); assert.ok(m.act < 0.1 && m.heatMax < 0.2, `calm: act ${m.act}, heat ${m.heatMax}`);
  // the buttons: a front now; pull a pair (it snaps a bar or so later)
  const f0 = m.fronts;
  sc.press(1, 0, 50000); sc.press(2, 0, 50000); run(sc, 1, { t0: 46, beats0: 200, w: 0, kicks: false });
  assert.equal(sc.qa.metrics.fronts, f0 + 1); assert.equal(sc.qa.triggerLog.at(-1).fired, true); assert.equal(sc.qa.metrics.pairs, 1);
  sc.press(2, 0, 50001); run(sc, 1, { t0: 46.02, beats0: 200.1, w: 0, kicks: false });
  assert.equal(sc.qa.triggerLog.at(-1).fired, false, 'one pair at a time');
  m = run(sc, 240, { t0: 47, beats0: 201, w: 0, kicks: false });
  assert.equal(m.snaps, 1);
  assert.ok(m.maxTurn <= M.VIEW.TURN_CAP + 1e-9);
  // the shaders: no 1-px lines, instanced, no text
  assert.ok(!calls.lineWidth); assert.ok(!/gl\.LINES|gl\.POINTS/.test(SCENE), 'threads are quads, never gl.LINES');
  sc.dispose();
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  sc.dispose();
});

test('31 scene: the knob ends (gap, view, colour) reach the metrics; another size, another render', () => {
  const { gl } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 1920, height: 1080, seed: 3 });
  for (const [ctl, k, v] of [[{ gap: 0 }, 'mass', 0], [{ gap: 1 }, 'mass', M.GAP.M_MAX], [{ view: 0 }, 'chargedWant', M.chargedFor(0.5)], [{ colour: 0 }, 'chargedWant', 3], [{ colour: 1 }, 'chargedWant', 15]]) {
    const m = run(sc, 2, { ctl }); assert.equal(m[k], v, JSON.stringify(ctl));
  }
  const fresh = createScene(); fresh.init(fakeGL().gl, { width: 960, height: 540 });
  assert.ok(Math.abs(run(fresh, 1, { ctl: { view: 0 } }).elev - M.VIEW.ELEV_FLAT) <= M.VIEW.ELEV_DRIFT + 1e-9, 'the first frame takes the knob\'s angle at once');
  const g2 = createScene(); g2.init(fakeGL().gl, { width: 960, height: 540 });
  assert.ok(Math.abs(run(g2, 1, { ctl: { view: 1 } }).elev - M.VIEW.ELEV_GRAZE) <= M.VIEW.ELEV_DRIFT + 1e-9);
  assert.deepEqual(sc.qa.view.render, [1920, 1080]);
  sc.setRenderScale(0.25); run(sc, 1); assert.deepEqual(sc.qa.view.render, [960, 540], 'the net at twice the render scale');
  sc.dispose(); fresh.dispose(); g2.dispose();
});

test('31 conventions: clock time, seeded, nothing downloaded, loud errors, the honest-analogy header, #85 manifest, its own HOST', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|FontFace|fillText|url\(/.test(src), `${name}: nothing downloaded, no text drawn`);
  }
  assert.match(SCENE, /checkFramebufferStatus/); assert.match(SCENE, /getShaderInfoLog/); assert.match(SCENE, /EXT_color_buffer_float/);
  assert.match(SCENE, /drawArraysInstanced/); assert.match(SCENE, /vertexAttribDivisor/);
  assert.match(SCENE, /honest analogy, not a simulation of the strong force/); assert.match(MATH, /honest analogy, not a simulation of the strong force/);
  assert.deepEqual(MACROS.map(m => m.name), ['gap', 'view', 'colour', 'intensity']);
  assert.deepEqual(TRIGGERS.map(t => t.key), ['Z', 'X'], 'not B or ` (panic.js)');
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']);
  const sc = createScene();
  for (const k of ['init', 'resize', 'frame', 'press', 'release', 'dispose', 'reset', 'setRenderScale']) assert.equal(typeof sc[k], 'function', k);
  assert.equal(checkAdapter(HOST), null, 'HOST has an adapter\'s shape');
  assert.ok(!('31-gauge-lattice' in ADAPTERS), 'not in the host\'s table: it brings its own');
  assert.deepEqual(HOST.knobs, { gap: 2, view: 3, colour: 4 }); assert.deepEqual(HOST.macroAliases, MACROS.slice(0, 3).map(m => m.name));
  assert.deepEqual(HOST.drop, [16, 12]); assert.deepEqual(HOST.lanes, ['kick']);
  assert.equal(typeof G.intensityOf, 'function');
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
    __qaSectionDrop: (b, S, d) => { const k = Math.floor(b / S); return b - k * S < d ? k * S + d : (k + 1) * S + d; },
    tick(dt = 1000 / 60) { T += dt; const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(T); }, get pending() { return rafs.size; }, get calm() { return calm; } };
}
const QA_COMMON = ['errors', 'setMacro', 'pressTrigger', 'releaseTrigger', 'triggers', 'clock', 'beats', 'bars', 'bpm', 'beat', 'fakeBeatGain',
  'view', 'metrics', 'macros', 'triggerLog', 'triggerEnv', 'setRenderScale', 'frame', 'forceConfidence'];
async function boot(search, extra = {}) {
  const { gl, live, calls } = fakeGL();
  const win = fakeWin(`?s=31-gauge-lattice${search}`), doc = fakeDoc(gl);
  Object.assign(win, extra);
  const host = await bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) });
  return { win, doc, host, live, calls };
}

test('31 host: scene.html?s=31-gauge-lattice starts through bootHost with its own HOST; __qa rows, knobs, HUD, drop, dispose', async () => {
  const { win, doc, host, live, calls } = await boot('&seed=7');
  assert.ok(!host.failed, String(host.errors)); assert.equal(host.scene, G.default);
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []); assert.deepEqual(win.calm, []);
  assert.ok(calls.drawArraysInstanced > 0 && calls.drawArrays > 0, 'drew');
  assert.equal(doc.title, '31 · Gauge Lattice'); assert.equal(doc.documentElement.style.props['--h3'], '#35d6ff');
  for (const k of [...QA_COMMON, 'lattice', 'comfort']) assert.ok(k in win.__qa, `__qa.${k}`);
  assert.deepEqual(win.__qa.comfort, { ...M.COMFORT });
  const q = win.__qa.lattice;
  assert.deepEqual(q.knobs, { beat: 1, gap: 2, view: 3, colour: 4 });
  assert.ok(Number.isFinite(q.w) && Number.isFinite(q.act) && Number.isFinite(q.mass) && Number.isFinite(q.elev));
  assert.ok(q.beadPx >= 6 && q.threadPx >= 2);
  assert.deepEqual(Object.keys(q.controls), ['gap', 'view', 'colour', 'intensity', 'beatGain']);
  assert.equal(win.__qa.beat.g, 1); assert.equal(win.__qa.beat.knob, 1);
  assert.deepEqual(Object.keys(win.__modules), ['31-gauge-lattice']);
  assert.deepEqual(win.__modules['31-gauge-lattice'].triggers, TRIGGERS.map(t => ({ slot: t.slot, name: t.name })));
  assert.deepEqual(win.__qa.macros.map(m => m.value), MACROS.map(m => m.default));
  assert.match(doc.els.get('hud').textContent, /^31 gauge lattice · bar \d+\/16 · gap [\d.]+ · \d+ lumps · \d+ fronts · \d+ charges · \d+ meets · view \d+° · beat/);
  assert.deepEqual(doc.els.get('triggers').children.map(b => b.textContent), ['Z wave front now', 'X pull a pair']);
  assert.equal(win.__qaNextDrop(5), 12, 'the drop: bar 12 of the section');
  host.dispose();
  assert.equal(win.pending, 0); assert.equal(win.count('keydown'), 0); assert.equal(live.size, 0, 'dispose freed every GL object');
});

test('31 host: URL knobs and aliases, ?beatGain, no-beat (?qaConfidence=0) and capture (Play redone once)', async () => {
  const a = await boot('&gap=1&view=0&colour=1&gapKnob=5&beatGain=0');
  assert.deepEqual(a.host.params.macro, [1, 0, 1, 0.75]); assert.equal(a.host.params.gapKnob, 5);
  for (let i = 0; i < 3; i++) a.win.tick();
  assert.equal(a.win.__qa.lattice.mass, M.GAP.M_MAX); assert.equal(a.win.__qa.lattice.chargedWant, 15); assert.equal(a.win.__qa.beat.g, 0); assert.equal(a.win.__qa.beat.lump, 0);
  assert.ok(Math.abs(a.win.__qa.lattice.elev - M.VIEW.ELEV_FLAT) <= M.VIEW.ELEV_DRIFT + 1e-9);
  a.host.dispose();
  const n = await boot('&qaConfidence=0');
  for (let i = 0; i < 3; i++) n.win.tick();
  assert.ok(n.win.__qa.lattice.w < 0.05, `no-beat: w ${n.win.__qa.lattice.w}`); assert.deepEqual(n.win.__qa.errors, []);
  n.host.dispose();
  // capture: a stand-in clock (the real one needs an AudioContext to play)
  const clock = { playing: false, started: 0, knobs: Array(8).fill(null), read: () => ({ beats: 0 }), beatGain: () => null, start() { clock.playing = true; clock.started++; }, stop() { clock.playing = false; }, setMuted() {} };
  const { gl } = fakeGL(), win = fakeWin('?s=31-gauge-lattice&capture=1'), doc = fakeDoc(gl);
  win.__capture = { on: true, played: true };
  const c = await bootHost({ window: win, document: doc, Clock: { create: () => clock }, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) });
  assert.ok(!c.failed, String(c.errors)); assert.equal(clock.started, 1, 'Play pressed once after the dynamic import');
  win.tick(); assert.deepEqual(win.__qa.errors, []);
  c.dispose();
});
