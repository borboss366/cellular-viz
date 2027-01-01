// 45 · Zeta Canyon: the maths on experiments/45-zeta-canyon-math.mjs (the zeros, the flight that puts a zero on every
// zero event, a clock jump, the loop's veil, hold, the bounded ring, the beat terms, the ranges' middles), the scene
// module against a stand-in WebGL2 context (dispose frees everything, an init that throws frees what it made), and the
// scene host's contract (bootHost with stand-ins, through the module's HOST). What needs a real GPU is in
// tools/canyon45-compare.mjs: the white share and the holes (new, old, stills), the light rows (light), the cost and
// the one-second load rule (cost), dispose, another scene after it, dirty state before it, an init that throws and the
// host's panic path (chrome); and in the box's run.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/45-zeta-canyon-math.mjs';
import * as S from '../../../experiments/45-zeta-canyon.mjs';
import { createScene, MACROS, TRIGGERS, CONTROLS, DETAIL, HOST } from '../../../experiments/45-zeta-canyon.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';
import { checkControls } from '../../../experiments/host/map.js';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('45-zeta-canyon.mjs'), MATH = read('45-zeta-canyon-math.mjs');
const ZEROS = M.findZeros();
const MAX_GAP = Math.max(...ZEROS.slice(0, M.LOOP_ZEROS + 1).map((z, i, a) => (i ? z - a[i - 1] : 0)));

// ---------------------------------------------------------------- the zeros
test('45 zeros: Z(t) changes sign at each, the first agree with the known values (and 11-riemann-show\'s list), 64 up to t = 170', () => {
  const known = [14.134725142, 21.022039639, 25.010857580, 30.424876126, 32.935061588, 37.586178159, 40.918719012, 43.327073281, 48.005150881, 49.773832478];
  known.forEach((z, i) => assert.ok(Math.abs(ZEROS[i] - z) < 1e-6, `zero ${i}: ${ZEROS[i]} against ${z}`));
  assert.equal(ZEROS.length, 64); assert.ok(ZEROS.at(-1) < M.T_BAKE && ZEROS.at(-1) > 169);
  for (const z of ZEROS) assert.ok(Math.sign(M.hardyZ(z - 1e-4)) !== Math.sign(M.hardyZ(z + 1e-4)), `a sign change at ${z}`);
  assert.ok(Math.abs(ZEROS[M.LOOP_ZEROS] - 103.7255) < 1e-3, 'the flight turns at zero 30, as the old page did');
});

// ---------------------------------------------------------------- the flight
// frames at fps for the given bars, the flight stepped each; each(frame, bars, result)
function fly(f, { bpm = 120, bars0 = 0, barsN = 64, speed = 0.5, held = () => false, each = null } = {}) {
  const perFrame = bpm / 60 / 4 / 60;
  let r = null;
  for (let i = 0; bars0 + i * perFrame <= bars0 + barsN + 1e-9; i++) {
    const bars = bars0 + i * perFrame;
    r = M.flightStep(f, bars, ZEROS, { speed, held: held(bars) });
    if (each) each(i, bars, r);
  }
  return r;
}
test('45 flight: a zero exactly under the camera on every downbeat (90, 120, 174 bpm), at flight 0 and 0.5; at flight 1 on every half bar too', () => {
  for (const bpm of [90, 120, 174]) for (const speed of [0, 0.5, 0.7, 1]) {
    const f = M.flightCreate(), rate = M.rateOf(speed), perFrame = bpm / 60 / 4 / 60;
    let hits = 0, prevEv = null, last = 0;
    fly(f, { bpm, speed, barsN: 64, each: (i, bars, r) => {
      // every event (a whole bar, or a half bar at rate 2): on the first frame at or after it, the camera is over its zero,
      // exactly when the frame lands on it and within the motion of the part of a frame past it otherwise (at 174 bpm
      // frames seldom land on a bar to 1e-7; each event is checked all the same)
      const ev = Math.floor(bars * rate + 1e-9);
      if (prevEv !== null && ev > prevEv) {
        const want = ZEROS[ev % M.LOOP_ZEROS], next = ZEROS[ev % M.LOOP_ZEROS + 1], past = (bars * rate - ev) / rate;
        const tol = past < 1e-9 ? 1e-9 : (next - want) * M.easeOf(speed, Math.min(1, past * rate)) + 1e-9;
        assert.ok(Math.abs(r.tc - want) <= tol, `${bpm} bpm, flight ${speed}, event ${ev} at bars ${bars.toFixed(5)}: tc ${r.tc}, zero ${want}`);
        assert.ok(past < perFrame + 1e-9, 'the first frame after the event');
        hits++;
      }
      prevEv = ev; last = bars;
    } });
    const all = Math.floor(last * rate + 1e-9);   // the events up to the last frame (at 174 bpm it falls just short of bar 64)
    assert.ok(all >= 64 * rate - 1); assert.equal(hits, all, `${bpm} bpm, flight ${speed}: every one of the ${all} zero events checked`);
    assert.equal(f.events, all); assert.equal(f.rate, rate);
  }
  assert.equal(M.rateOf(0.5), 1); assert.equal(M.rateOf(M.FLIGHT.TWO_AT), 2); assert.equal(M.rateOf(NaN), 1);
  // glide: rests on the zero (no motion at the ends), linear at 0.5
  assert.ok(M.easeOf(0, 0.02) < 0.001 && M.easeOf(0, 0.98) > 0.999); assert.equal(M.easeOf(0.5, 0.3), 0.3); assert.equal(M.easeOf(1, 0.3), 0.3);
});

test('45 flight: the camera never jumps along the valley in play; a rate change waits for the downbeat', () => {
  for (const speed of [0, 0.5, 1]) {
    const f = M.flightCreate(); let prev = null, prevVeil = 0;
    fly(f, { speed, barsN: 70, each: (i, bars, r) => {
      if (prev !== null && r.veil < 0.999 && prevVeil < 0.999) assert.ok(Math.abs(r.tc - prev) < 0.2, `flight ${speed}, bars ${bars.toFixed(3)}: tc ${prev} → ${r.tc}`);
      prev = r.tc; prevVeil = r.veil;
    } });
  }
  const f = M.flightCreate();
  fly(f, { speed: 0.5, barsN: 2.25 });
  M.flightStep(f, 2.26, ZEROS, { speed: 1 }); assert.equal(f.rate, 1, 'not mid-bar');
  M.flightStep(f, 2.6, ZEROS, { speed: 1 }); assert.equal(f.rate, 1, 'nor on the half bar while at rate 1');
  M.flightStep(f, 3.01, ZEROS, { speed: 1 }); assert.equal(f.rate, 2, 'on the downbeat');
});

test('45 flight: a clock jump (+470 bars, −3 bars, to mid-bar) keeps the zero count; the camera moves at most one gap; jumps counted', () => {
  const f = M.flightCreate();
  fly(f, { barsN: 5.25 });
  const k0 = f.k;
  for (const [to, name] of [[475.25 + 0.0001, '+470 bars'], [472.4, '−3 bars'], [480.6, 'to mid-bar, +8.2']]) {
    const before = M.flightStep(f, f.prevBars, ZEROS).tc;
    const r = M.flightStep(f, to, ZEROS);
    assert.equal(f.k, k0, `${name}: k kept`);
    assert.ok(Math.abs(r.tc - before) <= MAX_GAP + 1e-9, `${name}: moved ${Math.abs(r.tc - before).toFixed(3)} (a gap is at most ${MAX_GAP.toFixed(3)})`);
  }
  assert.equal(f.jumps, 3);
  // the drift (sway, roll, hue) on the flight's own bars, and the pits' flash, across each jump: never more than a frame's
  // normal step (the review: fb snapped by Δu, and a −3 bar jump made the flash 17.5)
  {
    const g = M.flightCreate(); fly(g, { barsN: 6.02 });
    const per = 120 / 60 / 4 / 60;
    let normal = 0, prevD = null, prevF = null;
    for (let i = 1; i <= 240; i++) {
      const r = M.flightStep(g, 6.02 + i * per, ZEROS), d = M.driftOf(r.flight, 1), fl = M.zeroFlash(r.sinceArrival, 4, 120);
      if (prevD) normal = Math.max(normal, Math.abs(d.sway - prevD.sway), Math.abs(d.roll - prevD.roll), Math.abs(d.pad - prevD.pad));
      prevD = d; prevF = fl;
    }
    let flashStep = 0; { let a = null; const h = M.flightCreate(); fly(h, { barsN: 8, each: (i, b, r) => { const x = M.zeroFlash(r.sinceArrival, 4, 120); if (a !== null) flashStep = Math.max(flashStep, Math.abs(x - a)); a = x; } }); }
    for (const to of [g.prevBars + 470.3, g.prevBars - 3, g.prevBars + 8.2, g.prevBars - 0.4]) {
      const before = M.flightStep(g, g.prevBars, ZEROS), d0 = M.driftOf(before.flight, 1), f0 = M.zeroFlash(before.sinceArrival, 4, 120);
      const r = M.flightStep(g, to, ZEROS), d1 = M.driftOf(r.flight, 1), f1 = M.zeroFlash(r.sinceArrival, 4, 120);
      for (const k of ['sway', 'roll', 'pad']) assert.ok(Math.abs(d1[k] - d0[k]) <= normal + 1e-12, `jump to ${to.toFixed(2)}: ${k} moved ${Math.abs(d1[k] - d0[k])} (a frame's normal step ${normal})`);
      assert.ok(f1 >= 0 && f1 <= 1, `jump to ${to.toFixed(2)}: flash ${f1}`);
      assert.ok(Math.abs(f1 - f0) <= flashStep + 1e-12, `jump to ${to.toFixed(2)}: flash ${f0} → ${f1}`);
    }
    // after a mid-bar jump the flight's bars catch up with the clock's (mod 4) within 4 bars, at most FB_CATCH faster or
    // slower than normal, so the 4-bar hue turn is back on the downbeats
    { const j = M.flightCreate(), per = 120 / 60 / 4 / 60; let b = 0;
      for (; b < 5.3; b += per) M.flightStep(j, b, ZEROS);
      const d = b + 8.2 - j.prevBars; b += 8.2; M.flightStep(j, b, ZEROS); assert.ok(Math.abs(j.fbErr - (d - 8)) < 1e-9, `off by ${j.fbErr}, the jump ${d}`);
      let pf = j.fb, pb = b;
      for (let i = 0; i < 4 * 120; i++) { b += per; const r = M.flightStep(j, b, ZEROS); const step = r.flight - pf, db = b - pb;
        assert.ok(step >= db * (1 - M.FB_CATCH) - 1e-12 && step <= db * (1 + M.FB_CATCH) + 1e-12, 'catching up gently'); pf = r.flight; pb = b; }
      const off = (((j.fb - b) % 4) + 4) % 4; assert.ok(Math.min(off, 4 - off) < 1e-9, `on the bars again: ${off}`); }
    // a stall of 1.5 s at 120 bpm (0.75 bar in one frame) is past the roll's per-frame cap: the drift stands still on
    // that frame (the roll moves less than its cap), it is counted as a stall (not a jump), the zero it crosses still
    // arrives (the camera never steps back a gap), and the drift is on the bars again within 4 bars
    { assert.ok(Math.abs(M.stallBars() - M.rollFrameCap() / M.rollSlope()) < 1e-15); assert.ok(M.stallBars() < 0.75);
      const st = M.flightCreate(), per = 120 / 60 / 4 / 60; let b = 0;
      for (; b < 5.6; b += per) M.flightStep(st, b, ZEROS);
      const r0 = M.flightStep(st, st.prevBars, ZEROS), k0 = st.k, jumps0 = st.jumps;
      b = st.prevBars + 0.75; const r1 = M.flightStep(st, b, ZEROS);
      const roll = fb => M.ROLL.AMP * Math.sin(fb * Math.PI) * (M.ROLL.BASE + M.BEAT.KICK_CAP);
      assert.ok(Math.abs(roll(r1.flight) - roll(r0.flight)) <= M.rollFrameCap() + 1e-12, `the roll moved ${Math.abs(roll(r1.flight) - roll(r0.flight))}`);
      assert.equal(st.stalls, 1); assert.equal(st.jumps, jumps0, 'a stall is not a jump');
      assert.equal(st.k, k0 + 1, 'the downbeat it crossed brought its zero'); assert.ok(r1.tc > r0.tc && r1.tc - r0.tc <= MAX_GAP, 'forward, never back');
      for (let i = 0; i < 4 * 120; i++) { b += per; M.flightStep(st, b, ZEROS); }
      const off = (((st.fb - b) % 4) + 4) % 4; assert.ok(Math.min(off, 4 - off) < 1e-9, `on the bars again: ${off}`);
      // a normal frame at the clock's top tempo (300 bpm) and 30 fps is still play
      const n = M.flightCreate(); M.flightStep(n, 3, ZEROS); M.flightStep(n, 3 + M.NORMAL_STEP_BARS, ZEROS); assert.equal(n.stalls, 0); }
    // just after an arrival, a jump back keeps the flash where it was (not 17.5)
    const h = M.flightCreate(); fly(h, { barsN: 4.01 }); const a = M.flightStep(h, h.prevBars, ZEROS), b = M.flightStep(h, h.prevBars - 3, ZEROS);
    assert.equal(M.zeroFlash(b.sinceArrival, 4, 120), M.zeroFlash(a.sinceArrival, 4, 120));
  }
  // play on after the jump: a zero on the next downbeat, the count one more
  const r = fly(f, { bars0: 480.6, barsN: 0.4 + 1e-9 });
  assert.equal(f.k, k0 + 1); assert.ok(Math.abs(r.tc - ZEROS[(k0 + 1) % M.LOOP_ZEROS]) < 1e-9);
  // the first frame starts where the clock is (the old page's camera at that bar)
  const g = M.flightCreate(); assert.ok(Math.abs(M.flightStep(g, 9.5, ZEROS).tc - (ZEROS[9] + 0.5 * (ZEROS[10] - ZEROS[9]))) < 1e-12);
});

test('45 flight: the loop\'s restart is under the veil (1 at the restart, rising and falling over a whole segment); the veil is 0 elsewhere', () => {
  const f = M.flightCreate(); let atRestart = null, maxElsewhere = 0, seen = [];
  fly(f, { barsN: 62, each: (i, bars, r) => {
    const inBar = bars - Math.floor(bars), k = Math.floor(bars + 1e-9) % M.LOOP_ZEROS;
    if (Math.abs(bars - 30) < 1e-9 || Math.abs(bars - 60) < 1e-9) atRestart = r.veil;
    const near = (k === M.LOOP_ZEROS - 1 && inBar > 0) || (k === 0 && bars > 1 && inBar < 1);
    if (!near) maxElsewhere = Math.max(maxElsewhere, r.veil);
    if (Math.abs(bars - 29.5) < 1e-9 || Math.abs(bars - 30.5) < 1e-9) seen.push(r.veil);
  } });
  assert.equal(atRestart, 1); assert.equal(maxElsewhere, 0);
  assert.ok(seen.length === 2 && seen.every(v => Math.abs(v - 0.5) < 1e-9), `half a bar from the restart: ${seen}`);
  assert.equal(f.loops, 2);
});

test('45 kick alignment: on one clock the kick is on the beat (off 0: the picture as it was); after a drop-style jump of the picture\'s clock the ring births and the flash follow the kick', () => {
  // the metronome's kick lane read LEAD_S ahead (the host's beforeFrame), at 60 fps; shift: the picture's beats ahead of the clock's
  const lane = (audioBeats, bpm) => { const ph = audioBeats + M.KICK_ALIGN.LEAD_S * bpm / 60, x = ph - Math.floor(ph); return Math.exp(-(x * 60 / bpm) / 0.15); };
  const run = (bpm, shift, frames = 600) => { const a = M.kickAlignCreate(); let off = null;
    for (let i = 0; i < frames; i++) { const ab = i / 60 * bpm / 60 + 0.013; off = M.kickAlignStep(a, ab + shift, lane(ab, bpm), bpm); } return { off, onsets: a.onsets }; };
  for (const bpm of [120, 174]) { const r = run(bpm, 0); assert.equal(r.off, 0, `${bpm} bpm, one clock: off ${r.off}`); assert.ok(r.onsets > 10); }
  for (const o of [0.1, 0.2, 0.3, 0.4, 0.6, 0.7, 0.8, 0.9]) {
    const want = o, r = run(120, 53 + o);   // the kick at or after the beat: off in [0, 1)
    assert.ok(Math.abs(r.off - want) <= 0.02, `offset ${o}: off ${r.off}, want ${want}`);
  }
  // the flash: off 0 changes nothing; the kick after the downbeat delays it; the kick before it starts it before the next arrival, continuous through the arrival
  assert.equal(M.flashSince(0.3, 0, 4, true, 1), 0.3);
  assert.ok(Math.abs(M.flashSince(0.1, 0.4, 4, true, 1) - 0) < 1e-12);
  const before = M.flashSince(1 - 1e-6, -0.4, 4, true, 1), after = M.flashSince(0, -0.4, 4, true, 1);
  assert.ok(Math.abs(before - after) < 1e-5 && Math.abs(after - 0.1) < 1e-12, `${before} → ${after}`);
  assert.ok(Math.abs(M.flashSince(0.85, -0.4, 4, true, 1) - 0.95) < 1e-12, 'not yet a tenth of a bar before the next arrival: from the last one');
  // the scene: ring beats and flash from the kick (fakeGL; the lane in lead.kick)
  const { gl } = fakeGL(), sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  for (let i = 0; i < 240; i++) { const ab = i / 30; sc.frame({ t: i / 60, beats: ab + 0.3, bpb: 4, bpm: 120, controls: {}, lead: { kick: lane(ab, 120), snare: 0, hat: 0 } }); }
  assert.ok(Math.abs(sc.qa.metrics.kickOff - 0.3) <= 0.02, `scene off ${sc.qa.metrics.kickOff}`); sc.dispose();
});

test('45 hold: the segment under way arrives at its zero and the camera stays there; after the release it flies on from the next event', () => {
  const f = M.flightCreate(), held = b => b >= 4.5 && b < 7.3, track = [];
  fly(f, { barsN: 10, held, each: (i, bars, r) => track.push([bars, r.tc, r.moving]) });
  const at = b => track.find(([x]) => x >= b - 1e-9);
  assert.ok(at(4.75)[1] > ZEROS[4] && at(4.75)[1] < ZEROS[5], 'pressed mid-bar: the camera goes on to the zero');
  for (const b of [5, 5.5, 6, 7, 7.5, 7.99]) assert.ok(Math.abs(at(b)[1] - ZEROS[5]) < 1e-9, `held at bar ${b}: over zero 5 (${at(b)[1]})`);
  assert.ok(at(8.5)[1] > ZEROS[5] && at(8.5)[1] < ZEROS[6], 'released at 7.3: flies on from the downbeat of bar 8');
  assert.ok(Math.abs(at(9)[1] - ZEROS[6]) < 1e-9, 'and the next zero is on the next downbeat');
  let prev = null;
  for (const [, tc] of track) { if (prev !== null) assert.ok(Math.abs(tc - prev) < 0.2, 'never a jump'); prev = tc; }
  // the drift goes on while held: the flight's own bars move with the clock, never snapping back at a downbeat
  const g = M.flightCreate(); let pb = null, pf = null;
  fly(g, { barsN: 10, held, each: (i, bars, r) => { if (pf !== null) assert.ok(Math.abs((r.flight - pf) - (bars - pb)) < 1e-9, `bars ${bars.toFixed(3)}: fb ${pf} → ${r.flight}`); pb = bars; pf = r.flight; } });
});

// ---------------------------------------------------------------- the light and the beat
test('45 ring: one ring\'s sum as it was, more squashed toward RING.MAX (the old sum reached ~5 and the ridge went white)', () => {
  for (const x of [0, 0.3, 1]) assert.equal(M.ringBounded(x), x);
  assert.ok(M.ringBounded(5) < M.RING.MAX && M.ringBounded(5) > 1.5);
  for (let x = 0; x < 8; x += 0.01) assert.ok(M.ringBounded(x + 0.01) >= M.ringBounded(x), 'rising');
  assert.match(SCENE, /const float KNEE = 0\.92;/, 'the final pass rolls the brightest channel off above 0.92');
  assert.ok(!/uFlash \* 0\.25/.test(SCENE), 'no frame-wide downbeat flash (the user, 24 Dec: the pits keep theirs)');
});

test('45 beat terms: g 1 the old page, g 0 nothing, capped up to g 3; no-beat from the energy; the ranges\' middles are the old page', () => {
  const L = { kick: 0.8, snare: 0.6, hat: 0.5 };
  assert.deepEqual(M.beatLanes(1, 1, L, 0), { g: 1, kick: 0.8, snare: 0.6, hat: 0.5 });
  assert.deepEqual(M.beatLanes(0, 1, L, 0), { g: 0, kick: 0, snare: 0, hat: 0 });
  const t = M.beatLanes(3, 1, { kick: 1, snare: 1, hat: 1 }, 0);
  assert.equal(t.kick, M.BEAT.KICK_CAP); assert.equal(t.snare, M.BEAT.SNARE_CAP); assert.equal(t.hat, M.BEAT.HAT_CAP);
  assert.deepEqual(M.beatLanes(1, 0, L, 0.7), { g: 1, kick: 0.7, snare: 0, hat: 0 }, 'no beat: the music\'s own kick');
  assert.equal(M.beatLanes(undefined, undefined, null, undefined).kick, 0);
  assert.equal(M.ringLift(0.5), 0.32); assert.equal(M.colourTurn(0.5), 0.25); assert.equal(M.camHeight(0.5), 3.2);
  assert.equal(M.ringLift(0), 0); assert.equal(M.colourTurn(0), 0); assert.equal(M.camHeight(0), 2.4); assert.equal(M.camHeight(1), 6.4);
  // the flash: 0 at the arrival, up over FLASH_IN_S, down by FLASH_S; 0 for a negative time
  const bar = s => s / 2;   // seconds to bars at 120 bpm, 4/4
  assert.equal(M.zeroFlash(0, 4, 120), 0); assert.equal(M.zeroFlash(1, 4, 120), 0); assert.equal(M.zeroFlash(-2.75, 4, 120), 0);
  assert.ok(Math.abs(M.zeroFlash(bar(M.FLIGHT.FLASH_IN_S), 4, 120) - (1 - M.FLIGHT.FLASH_IN_S / M.FLIGHT.FLASH_S)) < 1e-12);
  assert.ok(M.zeroFlash(bar(0.04), 4, 120) > 0.4 && M.zeroFlash(bar(0.2), 4, 120) < M.zeroFlash(bar(0.1), 4, 120));
  assert.equal(M.shakeOf(3.3, 1, 0), M.shakeOf(3.3, 1, 0)); assert.notEqual(M.shakeOf(3.3, 1, 0), M.shakeOf(3.3, 2, 0));
  for (let b = 0; b < 8; b += 0.01) assert.ok(Math.abs(M.shakeOf(b, 1, 0)) <= 0.5);
});

// ---------------------------------------------------------------- the scene module
function fakeGL({ failShader = null, failFramebuffer = false } = {}) {
  const live = new Set(), calls = {};
  let shaders = 0;
  const C = { COMPILE_STATUS: 1, LINK_STATUS: 2, ACTIVE_UNIFORMS: 3, FRAMEBUFFER_COMPLETE: 36053, TEXTURE0: 33984 };
  const gl = new Proxy({}, {
    get(_, k) {
      if (typeof k !== 'string') return undefined;
      if (k in C) return C[k];
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      if (k.startsWith('create')) return () => { const o = { kind: k.slice(6), n: k === 'createShader' ? shaders++ : -1 }; live.add(o); return o; };
      if (k.startsWith('delete')) return o => { if (o) live.delete(o); };
      if (k === 'getShaderParameter') return o => !(failShader !== null && o.n === failShader);
      if (k === 'getProgramParameter') return (o, p) => (p === C.ACTIVE_UNIFORMS ? 0 : true);
      if (k === 'checkFramebufferStatus') return () => (failFramebuffer ? 0 : C.FRAMEBUFFER_COMPLETE);
      if (k === 'getExtension') return () => ({});
      if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return () => 'stand-in error';
      if (k === 'disable') return cap => { calls.disable = (calls.disable || 0) + 1; (calls.disabled || (calls.disabled = {}))[cap] = (calls.disabled[cap] || 0) + 1; };
      return () => { calls[k] = (calls[k] || 0) + 1; };
    },
  });
  return { gl, live, calls };
}
function run(sc, n, { beats0 = 0, ctl = {}, lead = b => ({ kick: Math.exp(-((b % 1) * 0.5) / 0.15), snare: 0, hat: 0 }), w = 1 } = {}) {
  for (let f = 0; f < n; f++) {
    const beats = beats0 + f / 30;
    sc.frame({ t: f / 60, beats, bpb: 4, bpm: 120, now: f * 1000 / 60, beatWeight: w, energy: { kick: 0 }, lead: lead(beats), controls: { beatGain: 1, ...ctl } });
  }
  return sc.qa.metrics;
}

test('45 scene: three passes a frame; a zero on each downbeat; the button\'s big ring; hold; another size and render scale; dispose frees every GL object', () => {
  const { gl, live, calls } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 1920, height: 1080, seed: 1 });
  assert.ok(live.size > 0); assert.equal(sc.qa.renderScale, 0.5);
  const bake = calls.drawArrays;
  assert.equal(bake, 1, 'the terrain is baked once, at init');
  // clean state before the bake and every frame (another scene may have left depth, blend, scissor, culling or a VAO)
  for (const cap of ['DEPTH_TEST', 'BLEND', 'SCISSOR_TEST', 'CULL_FACE', 'STENCIL_TEST']) assert.equal(calls.disabled[cap], 1, `init disables ${cap}`);
  assert.equal(calls.bindVertexArray, 1, 'init binds no VAO');
  run(sc, 8 * 120 + 1);
  assert.equal(calls.drawArrays - bake, 3 * (8 * 120 + 1), 'the rings, the canyon, the final pass');
  for (const cap of ['DEPTH_TEST', 'BLEND', 'SCISSOR_TEST', 'CULL_FACE']) assert.equal(calls.disabled[cap], 1 + 8 * 120 + 1, `every frame disables ${cap}`);
  assert.equal(calls.bindVertexArray, 1 + 8 * 120 + 1);
  assert.equal(sc.qa.view.floatTargets, true, 'the HUD reads float targets');
  assert.deepEqual(sc.qa.metrics.beat, { g: 1, kick: sc.qa.metrics.kick }, 'metrics.beat, which the host\'s __qa.beat reads');
  assert.deepEqual(sc.qa.view.render, [960, 540]);
  assert.ok(Math.abs(sc.qa.view.tc - ZEROS[8]) < 1e-9, 'bar 8: zero 8');
  assert.equal(sc.qa.metrics.events, 8);
  assert.equal(sc.press(1), true); run(sc, 2, { beats0: 33 }); assert.equal(sc.qa.metrics.bigRings, 1);
  // the big ring ages by t: 1.5 s is 45 frames at 30 fps (it was 90 frames, 1/60 a frame)
  { sc.frame({ t: 100 - 1 / 30, beats: 33.05, bpb: 4, bpm: 120, beatWeight: 1, controls: { beatGain: 1 } }); sc.press(1); let big = [];
    for (let f = 0; f < 50; f++) { sc.frame({ t: 100 + f / 30, beats: 33.1 + f / 15, bpb: 4, bpm: 120, beatWeight: 1, controls: { beatGain: 1 } }); big.push(sc.qa.metrics.big); }
    assert.equal(big[0], 1); assert.ok(Math.abs(big[22] - (1 - 22 / 30 / 1.5)) < 1e-9, `half way: ${big[22]}`); assert.equal(big[45], 0); }
  assert.equal(sc.trigger('bigRing'), true);
  assert.equal(sc.press(2), true); assert.equal(sc.qa.metrics.held, false, 'held from the next frame');
  run(sc, 1, { beats0: 33.2 }); assert.equal(sc.qa.metrics.held, true);
  sc.release(2); run(sc, 1, { beats0: 33.3 }); assert.equal(sc.qa.metrics.held, false);
  assert.equal(sc.setHold(true), true); sc.setHold(false);
  assert.equal(sc.press(3), false);
  sc.setRenderScale(1); run(sc, 1, { beats0: 34 }); assert.deepEqual(sc.qa.view.render, [1920, 1080]);
  sc.resize(2560, 1440); run(sc, 1, { beats0: 34.1 }); assert.deepEqual(sc.qa.view.render, [2560, 1440]);
  const m = run(sc, 30, { beats0: 40, ctl: { beatGain: 0 } }); assert.equal(m.kick, 0); assert.equal(m.g, 0);
  // the qa pass: its own worst frame for the holes that show, and the white share of the finished frame
  sc.qa.debugOn(true); run(sc, 3, { beats0: 41 });
  const D = sc.qa.debug; assert.equal(D.frames, 3); assert.equal(D.worst.up, 0);
  sc.qa.whiteOn(true); run(sc, 4, { beats0: 42 });
  const Wt = sc.qa.white; assert.equal(Wt.frames, 4); assert.equal(Wt.worst, 0); assert.equal(Wt.last, 0);
  assert.match(SCENE, /if \(D\.last\.holesWhy\.up > D\.worst\.up\)/, 'the holes that show keep their own worst frame');
  sc.dispose();
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  sc.dispose();
});

test('45 scene: an init that throws (a shader error, a framebuffer that is not complete) frees what it made', () => {
  for (const [name, opts] of [['shader', { failShader: 3 }], ['framebuffer', { failFramebuffer: true }]]) {
    const { gl, live } = fakeGL(opts), sc = createScene();
    assert.throws(() => sc.init(gl, { width: 960, height: 540 }), /45 zeta canyon/, name);
    assert.equal(live.size, 0, `${name}: left after the throw: ${[...live].map(o => o.kind).join(', ')}`);
    sc.frame({ beats: 1 }); sc.dispose();   // safe after a failed init
  }
});

test('45 conventions: clock time, seeded, nothing downloaded, loud errors, no labels, #85 manifest, CONTROLS, its own HOST', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|url\(|\.png|\.jpg/.test(src), `${name}: nothing downloaded`);
  }
  assert.ok(!/sin\(\s*dot/.test(SCENE), 'no sin hash');
  for (const [, a, b] of SCENE.matchAll(/smoothstep\((-?[0-9.]+), (-?[0-9.]+),/g)) assert.ok(+a < +b, `smoothstep(${a}, ${b}, …) has its edges reversed`);
  assert.ok(!/fillText|getContext\('2d'\)/.test(SCENE), 'no number labels, no 2D overlay');
  // the rings' grow-in eases the glow only: the lift (the bump bake and the exact heights) lands on the beat (the brief's keep)
  assert.match(SCENE, /if \(shade\) \{ w1 \*= smoothstep/);
  // the lift's near fade: ground distance from the eye, over LIFT_NEAR0..LIFT_NEAR1 (2..9: the pit under the camera, ~5 out, keeps ~0.4), in both height functions
  assert.equal(S.LIGHT.LIFT_NEAR0, 2); assert.equal(S.LIGHT.LIFT_NEAR1, 9);
  assert.equal((SCENE.match(/\* liftNear\(/g) || []).length, 2); assert.match(SCENE, /smoothstep\(LIFT_NEAR0, LIFT_NEAR1, length\(xz - uEye\.xz\)\)/); assert.match(SCENE, /ripple\(uBox\.xy \+ vUv \* uBox\.zw, false\)/); assert.match(SCENE, /vec3 r = ripple\(xz, false\)\.xyz;/);
  // #598: the kick lights only this beat's ring crest (ripple's w), not every crest
  assert.match(SCENE, /crest \* 0\.55 \+ crest1 \* CREST_K \* uKick/); assert.match(SCENE, /float crest1 = min\(1\.0, rr\.w\);/);
  assert.match(SCENE, /c1 \+= exp\(-a1 \* a1\) \* w1;/, 'crest1 is this beat\'s ring (a1) alone'); assert.match(SCENE, /return vec4\(s, dmin, c, c1\);/); assert.doesNotMatch(SCENE, /crest \* \(0\.55 \+ CREST_K \* uKick\)/);
  assert.match(SCENE, /cos\(lz\.y\), sin\(lz\.y\)/, 'the phase is baked as cos and sin (no seam on the critical line)');
  assert.equal(M.T_BAKE, 170); assert.equal(M.NB_GPU, 160);
  assert.match(SCENE, /checkFramebufferStatus/); assert.match(SCENE, /getShaderInfoLog/); assert.match(SCENE, /EXT_color_buffer_float/);
  assert.deepEqual(MACROS.map(m => m.name), ['speed', 'ringHeight', 'colourTurn', 'camHeight', 'intensity']);
  assert.ok(MACROS.every(m => m.default === 0.5), 'the middle of every range is the old page');
  assert.deepEqual(TRIGGERS.map(t => t.name), ['bigRing', 'hold']); assert.equal(TRIGGERS[1].mode, 'hold');
  assert.equal(checkControls(CONTROLS), null);
  assert.deepEqual(CONTROLS.map(c => c.name), ['beat', 'speed', 'ringHeight', 'colourTurn', 'intensity', 'camHeight', 'bigRing', 'hold']);
  assert.equal(CONTROLS.at(-1).kind, 'switch'); assert.equal(CONTROLS.at(-1).hold, true);
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']);
  assert.equal(checkAdapter(HOST), null, 'HOST has an adapter\'s shape');
  assert.ok(!('45-zeta-canyon' in ADAPTERS));
  assert.deepEqual(HOST.knobs, { speed: 2, ringHeight: 3, colourTurn: 4 });
  assert.deepEqual(HOST.lanes, ['kick', 'snare', 'hat']);
  // the drums 40 ms ahead (the old page's canyonLead)
  const r = HOST.beforeFrame({ a: 1 }, { clock: { playing: true, read: s => ({ kick: s * 10, snare: 0.1, hat: 0.2 }) } });
  assert.deepEqual(r, { a: 1, lead: { kick: 0.4, snare: 0.1, hat: 0.2 } });
  assert.equal(HOST.beforeFrame({}, { clock: { playing: false } }).lead, null);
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
function fakeDoc(gl) {
  const els = new Map();
  for (const id of ['wrap', 'hud', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut']) fakeEl(id, els);
  const canvas = fakeEl('c', els); canvas.clientWidth = 1920; canvas.clientHeight = 1080; canvas.width = 300; canvas.height = 150; canvas.getContext = () => gl;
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
  const { gl, live, calls } = fakeGL();
  const win = fakeWin(`?s=45-zeta-canyon${search}`), doc = fakeDoc(gl);
  const host = await bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) });
  return { win, doc, host, live, calls };
}

test('45 host: scene.html?s=45-zeta-canyon starts through bootHost with its own HOST; __qa.canyon, knobs, HUD, the hold switch, dispose', async () => {
  const { win, doc, host, live, calls } = await boot('&seed=7');
  assert.ok(!host.failed, String(host.errors)); assert.equal(host.scene, S.default);
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []); assert.deepEqual(win.calm, []);
  assert.ok(calls.drawArrays > 0, 'drew');
  assert.equal(doc.title, '45 · Zeta Canyon');
  const q = win.__qa.canyon;
  assert.deepEqual(q.knobs, { beat: 1, speed: 2, ringHeight: 3, colourTurn: 4 });
  assert.equal(q.zeros, 64); assert.equal(q.g, 1); assert.equal(q.debug, null, 'no qa pass unless ?qaDebug=1');
  assert.match(doc.els.get('hud').textContent, /^45 zeta canyon · .*zero \d+/);
  assert.equal(HOST.set('hold', true, host.scene), true); win.tick(); assert.equal(win.__qa.canyon.held, true);
  HOST.set('hold', false, host.scene); win.tick(); assert.equal(win.__qa.canyon.held, false);
  assert.equal(HOST.set('other', true, host.scene), false);
  host.dispose();
  assert.equal(win.pending, 0); assert.equal(live.size, 0, 'dispose freed every GL object');
});

test('45 intensity (as 40\'s): 0.5 changes nothing (exposure exactly 1, the final pass multiplies by it before the roll-off); 0 dimmer, 1 brighter', async () => {
  assert.equal(S.intensityOf(0.5), 1); assert.equal(S.intensityOf(0), 0.6); assert.equal(S.intensityOf(1), 1.4); assert.equal(S.intensityOf(7), 1.4);
  assert.match(SCENE, /texture\(uScene, uv\)\.rgb, 0\.0\) \* uExposure;/, 'the exposure before the roll-off');
  // on knob4 (row 1) in the scene's own layout, as on 40; camera height on knob5 (row 2)
  const ranges = CONTROLS.filter(c => c.kind === 'range' && c.name !== 'beat').map(c => c.name);
  assert.equal(ranges.indexOf('intensity') + 1, 4, 'intensity on knob4'); assert.equal(ranges.indexOf('camHeight') + 1, 5, 'camera height on knob5');
  // a scene with no intensity in its controls draws with 1, as before
  { const { gl } = fakeGL(), sc = createScene(); sc.init(gl, { width: 960, height: 540 }); run(sc, 2); assert.equal(sc.qa.metrics.exposure, 1);
    run(sc, 1, { ctl: { intensity: S.intensityOf(0.5) } }); assert.equal(sc.qa.metrics.exposure, 1); sc.dispose(); }
  // through the host: the default is the middle (exposure 1, as before), ?intensity=0 and =1 the ends
  for (const [q, want] of [['', 1], ['&intensity=0', 0.6], ['&intensity=1', 1.4]]) {
    const h = await boot(q); for (let i = 0; i < 3; i++) h.win.tick();
    assert.equal(h.win.__qa.canyon.exposure, want, `${q || 'default'}: exposure ${h.win.__qa.canyon.exposure}`); h.host.dispose();
  }
});

test('45 host: ?speed / ?ringHeight / ?colourTurn / ?camHeight aliases, ?beatGain, no-beat (?qaConfidence=0)', async () => {
  const a = await boot('&speed=1&ringHeight=0&colourTurn=1&camHeight=0&beatGain=0');
  for (let i = 0; i < 5; i++) a.win.tick();
  const q = a.win.__qa.canyon;
  assert.equal(q.lift, 0); assert.equal(q.camY, 2.4); assert.equal(q.g, 0); assert.equal(q.kick, 0); assert.equal(q.rate, 2);
  a.host.dispose();
  const n = await boot('&qaConfidence=0');
  for (let i = 0; i < 3; i++) n.win.tick();
  assert.ok(n.win.__qa.canyon.w < 0.05, `no-beat: w ${n.win.__qa.canyon.w}`); assert.deepEqual(n.win.__qa.errors, []);
  n.host.dispose();
});
