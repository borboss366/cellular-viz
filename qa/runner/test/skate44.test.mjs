// 44 · Skate Park Three: what node can check. The knot maths, the schedule worked out from the current section (19's
// trickSchedule looped from bar 0), the film effects that are maths (slow motion at the trick's peak, the dolly zoom),
// a clock jump, 60 against 120 Hz, the camera's limits, the buttons, the module's declarations for the host, and
// three.js against a stand-in context (no pixels): every render target checked, dispose frees everything, an init that
// throws leaves the context clean. What it draws compiles only in a browser: the strip, the box's run and the user's eye.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../../../experiments/44-skate-park-three-math.mjs';
import * as S from '../../../experiments/44-skate-park-three.mjs';
import * as S35 from '../../../experiments/35-strawberry-cake.mjs';
import { checkAdapter } from '../../../experiments/scene-host.js';
import { checkControls, suggested } from '../../../experiments/host/map.js';
import * as CC from '../lib/camera-checks.mjs';
import { Z_UP } from '../../../experiments/host/camera-kit.js';

// a stepper run at hz frames a second from beat b0 to beat b1 (120 bpm: 2 beats a second); at(s, b) before each frame
function play(b1, { hz = 60, b0 = 0, s = M.createStepper(), ctl = {}, at = () => {}, kicks = () => [] } = {}) {
  const out = [], n = Math.round((b1 - b0) / 2 * hz);
  for (let i = 0; i <= n; i++) { const b = b0 + i * 2 / hz; at(s, b); out.push({ b, ...s.step({ t: b / 2, beats: b, controls: { beatGain: 1, ...ctl }, kicks: kicks(b, i) }) }); }
  return { s, out, last: out[out.length - 1] };
}
const dist = (a, b) => Math.hypot(...M.sub3(a, b));

test('44 rail tube: every face turns outward, the closing seam included, and the arc length never runs backwards across a face', () => {
  for (const [p, q] of M.KNOTS) {
    const rail = M.buildRail(p, q), g = S.railGeometry(rail);
    const P = g.attributes.position.array, A = g.attributes.aS.array, I = g.index.array, faces = I.length / 3;
    const V = i => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
    let outward = 0, worstJump = 0, seamOut = 0, seamFaces = 0;
    const ringOf = i => Math.floor(i / (g.attributes.position.count / (rail.N + 1)));
    for (let f = 0; f < faces; f++) {
      const a = I[3 * f], b = I[3 * f + 1], c = I[3 * f + 2], va = V(a), vb = V(b), vc = V(c);
      const n = M.cross3(M.sub3(vb, va), M.sub3(vc, va)), mid = M.mul3(M.add3(M.add3(va, vb), vc), 1 / 3);
      // outward: away from the rail's centre line at the face's own ring
      const ctr = rail.pts[ringOf(a) % rail.N], out = M.dot3(n, M.sub3(mid, ctr)) > 0;
      if (out) outward++;
      if (ringOf(a) === rail.N - 1) { seamFaces++; if (out) seamOut++; }
      worstJump = Math.max(worstJump, Math.abs(A[a] - A[c]), Math.abs(A[b] - A[c]), Math.abs(A[a] - A[b]));
    }
    assert.equal(outward, faces, `(${p},${q}): ${faces - outward} of ${faces} faces turn inward`);
    assert.ok(seamFaces > 0 && seamOut === seamFaces, `(${p},${q}): the closing band, ${seamOut} of ${seamFaces} outward`);
    assert.ok(worstJump < 3 * rail.len / rail.N, `(${p},${q}): the arc length jumps ${worstJump.toFixed(2)} across a face`);
    // the closing ring meets the first: the same points, so no gap and no twist
    const R = g.attributes.position.count / (rail.N + 1);
    for (let j = 0; j < R; j++) assert.ok(dist(V(j), V(rail.N * R + j)) < 1e-4, `(${p},${q}): the seam is open at ${j}`);
  }
});

test('44 knots: each lies on the torus, closes, winds p round z and q round the tube; the rail keeps arc length', () => {
  for (const [p, q] of M.KNOTS) {
    const c = M.knotChecks(p, q);
    assert.ok(c.torusError < 1e-9, `(${p},${q}) off the torus by ${c.torusError}`); assert.ok(c.closure < 1e-9);
    assert.ok(Math.abs(c.p - p) < 1e-6 && Math.abs(c.q - q) < 1e-6, `(${p},${q}) winds ${c.p}, ${c.q}`);
    const rail = M.buildRail(p, q), ds = rail.len / 500;
    for (let i = 0; i < 500; i++) { const a = M.sampleRail(rail, i * ds).p, b = M.sampleRail(rail, (i + 1) * ds).p; assert.ok(Math.abs(dist(a, b) - ds) < ds * 0.02, 'arc length'); }
    // the rider's up always points out of the tube (19's pointed into it under the torus, and the camera went inside)
    for (let i = 0; i < rail.N; i += 7) assert.ok(M.dot3(rail.up[i], rail.out[i]) > 0.05, `(${p},${q}) up into the tube at ${i}`);
    // the knot parameter, unwrapped, runs on across turns of the knot
    assert.ok(Math.abs(M.railParam(rail, rail.len * 2.5) - 2 * Math.PI * 2.5) < 0.05);
    const beads = M.beadsOf(rail); assert.equal(beads.length, M.BEADS);
  }
});

test('44 schedule: one 8-bar trick at bar 6 of each section, worked out from the section; bar 10 000 costs what bar 0 does', () => {
  for (let k = 0; k < 4; k++) {
    for (let sb = 0; sb < 16; sb += 0.25) { const t = M.trickAt(k * 16 + sb); assert.equal(!!t, sb >= 6 && sb < 14, `section ${k} bar ${sb}`); if (t) assert.equal(t.bar0, k * 16 + 6); }
  }
  assert.deepEqual(M.trickAt(160006 + 4), { bar0: 160006, u: 0.5 });
  // a stepper started at bar 10 000 is where one stepped there would be (the rider and the trail are pure in the beats)
  const far = 4 * 10000 + 18.4, a = play(far, { b0: far - 8 }).last, b = M.createStepper().step({ t: far / 2, beats: far, controls: { beatGain: 1 } });
  assert.ok(dist(a.rider.pos, b.rider.pos) < 1e-9); assert.ok(dist(a.trail[100].p, b.trail[100].p) < 1e-9); assert.equal(a.knot, b.knot);
  // the knots in turn, a low 1-bar transfer at each section start
  const { out } = play(4 * 49, { hz: 30 });
  const at = bar => out.find(f => Math.abs(f.bars - bar) < 1e-6);
  assert.deepEqual([at(5).knot, at(21).knot, at(37).knot, at(53 - 4).knot], [0, 1, 2, 0]);
  for (const bar of [16.5, 32.5, 48.5]) assert.ok(at(bar).metrics.transfer, `transfer at ${bar}`);
  for (const bar of [0.5, 17.5, 33.5]) assert.ok(!at(bar).metrics.transfer, `no transfer at ${bar}`);
});

test('44 slow motion at the trick\'s peak (effect 4): rider and camera only; the clock never slows and the landing stays on its bar', () => {
  assert.equal(M.slowmo(0), 0); assert.ok(Math.abs(M.slowmo(1) - 1) < 1e-12);
  assert.ok(Math.abs(M.slowmoRate(0) - 1) < 1e-12 && Math.abs(M.slowmoRate(1) - 1) < 1e-12, 'no jolt going in or out');
  assert.ok(Math.abs(M.slowmoRate(0.5) - (1 - M.SLOWMO)) < 1e-12, 'slowest at the peak');
  for (let u = 0; u <= 1; u += 0.01) { assert.ok(M.slowmoRate(u) > 0, 'never backwards'); const h = 1e-6; assert.ok(Math.abs((M.slowmo(u + h) - M.slowmo(u - h)) / (2 * h) - M.slowmoRate(u)) < 1e-5); }
  const { out } = play(4 * 16, { hz: 60 });
  for (const f of out) assert.ok(Math.abs(f.beats - f.b) < 1e-12, 'the beats the scene reports are the clock\'s');
  // the landing: at bar 14 the rider is on the rail where the glide puts it, as if there had been no trick
  const land = out.find(f => Math.abs(f.bars - 14) < 1e-6), rail = M.buildRail(...M.KNOTS[land.knot]), on = M.sampleRail(rail, land.beats * M.glideOf(0.5));
  assert.ok(dist(land.rider.pos, M.add3(on.p, M.mul3(on.up, 0.1))) < 1e-6, 'lands on its bar, on the rail');
  assert.equal(land.metrics.trick, false);
  // in the hang the rider's own clock runs at 0.35 of the beats at the peak
  const peak = out.find(f => Math.abs(f.bars - 10) < 1e-6), next = out[out.indexOf(peak) + 1];
  assert.ok(Math.abs((next.rider.bw - peak.rider.bw) / (next.beats - peak.beats) - (1 - M.SLOWMO)) < 0.01);
  // the hang arcs over the glass: never inside the tube (19's straight line cut through it)
  for (const f of out) if (f.metrics.trick) assert.ok(M.torusSdf(f.rider.pos) > 0.15, `rider in the glass at ${f.bars}`);
});

test('44 dolly zoom through the trick (effect 3): the view narrows to 30 degrees at the peak and the camera falls back, the rider kept in view', () => {
  assert.equal(M.fovOf(M.dollyOf(0)), M.FOV); assert.ok(Math.abs(M.fovOf(M.dollyOf(0.5)) - M.DOLLY_FOV) < 1e-9);
  const { out } = play(4 * 15, { hz: 60 });
  const peak = out.find(f => Math.abs(f.bars - 10) < 1e-6), before = out.find(f => Math.abs(f.bars - 5.5) < 1e-6);
  assert.ok(Math.abs(peak.cam.fov - M.DOLLY_FOV) < 0.5, `fov ${peak.cam.fov} at the peak`);
  const size = f => 1 / (dist(f.cam.eye, f.rider.pos) * Math.tan(f.cam.fov * Math.PI / 360));   // the rider's size on screen
  const r = size(peak) / size(before); assert.ok(r > 0.6 && r < 1.7, `the rider's size changes ${r.toFixed(2)}x`);
  for (const f of out) if (f.metrics.trick) assert.ok(!M.blocked(f.cam.eye, f.rider.pos, 0.3), `the glass hides the rider at ${f.bars}`);
});

test('44 clock jump: forward or back, the rider and the camera are placed at once; no transfer, no swing, no old light', () => {
  // at camera 1 too, and back into a transfer the stepper has just ridden through (review 2: the camera's grid of
  // moments kept values worked out with that transfer, and the eye landed up to 0.49 off)
  for (const camera of [0.5, 1]) for (const [from, to] of [[20, 16.25], [20, 40.5], [20, 3.1], [16.6, 16.25], [32.7, 32.2]]) {
    const ctl = { beatGain: 1, camera }, s = M.createStepper(); play(4 * from, { s, hz: 30, ctl, kicks: (b, i) => (i % 15 === 0 ? [0] : []) });
    const f = s.step({ t: 1000, beats: 4 * to, controls: ctl }), fresh = M.createStepper().step({ t: 0, beats: 4 * to, controls: ctl });
    const at = `camera ${camera}, bar ${from} to ${to}`;
    assert.equal(f.metrics.transfer, false, `no transfer after the jump: ${at}`);
    assert.ok(dist(f.cam.eye, fresh.cam.eye) < 1e-9, `the camera placed, as at a first frame: ${at}, ${dist(f.cam.eye, fresh.cam.eye).toFixed(3)} off`); assert.equal(f.packets.length, 0);
    assert.ok(dist(f.rider.pos, fresh.rider.pos) < 1e-9);
  }
});

test('44 time, not frames: 60 and 120 Hz give the same ride, every frame of bars 0 to 49 at each camera (19 stepped the camera lag, the trail and the flash per frame)', () => {
  for (const camera of [0, 0.5, 1]) {
    const a = play(4 * 49, { hz: 60, ctl: { camera } }).out, b = play(4 * 49, { hz: 120, ctl: { camera } }).out;
    let worst = 0, at = 0;
    for (let i = 0; i < a.length; i++) {   // 120 Hz frame 2i is at the same beat as 60 Hz frame i
      const x = a[i], y = b[2 * i];
      assert.equal(x.b, y.b);
      assert.ok(dist(x.rider.pos, y.rider.pos) < 1e-9, `camera ${camera}: rider apart at bar ${x.bars}`);
      for (const j of [0, 50, 200, 255]) assert.ok(dist(x.trail[j].p, y.trail[j].p) < 1e-9, 'the trail is pure in the beats');
      // judged as it shows on screen: the gap against the eye's distance from the rider, never more than 0.02, every
      // frame, the cuts included (at camera 1 the glass takes the arm and gives it back: the eye jumps 3.6-3.8 units at
      // bars 25.09 and 25.20; a jump of the target inside a frame is placed at its moment, so both rates cut on the
      // same frame. Review 3: smeared over each rate's own frame, the lags parted and the cut at 25.19 fell a frame apart)
      const d = dist(x.cam.eye, y.cam.eye) / Math.max(1, dist(x.cam.eye, x.rider.pos)); if (d > worst) { worst = d; at = x.bars; }
      assert.ok(M.dot3(x.cam.look, y.cam.look) > Math.cos(3 * Math.PI / 180), `camera ${camera}: looks apart at bar ${x.bars}`);
    }
    assert.ok(worst < 0.02, `camera ${camera}: eyes ${worst.toFixed(4)} apart (per unit from the rider) at bar ${at.toFixed(2)}`);
  }
});

test('44 camera: never inside the glass, never against the rail, a level horizon outside tricks, the look turns at most TURN_MAX', () => {
  // the eye's distance from a rail's centre line, over its segments
  const railDist = (P, rail) => { let best = Infinity; for (let i = 0; i < rail.N; i++) { const a = rail.pts[i], ab = M.sub3(rail.pts[(i + 1) % rail.N], a);
    const t = Math.max(0, Math.min(1, M.dot3(M.sub3(P, a), ab) / (M.dot3(ab, ab) || 1))); best = Math.min(best, dist(P, M.add3(a, M.mul3(ab, t)))); } return best; };
  for (const camera of [0, 0.5, 1]) {
    const { s, out } = play(4 * 64, { hz: 30, ctl: { camera } });
    for (const f of out) {
      assert.ok(M.torusSdf(f.cam.eye) > 0.25, `camera ${camera}: in the glass at ${f.bars}`);
      // every frame, at least 0.5 from every rail drawn (review 3: 0.30 after the lift and the limits)
      for (const rl of f.rider.transfer >= 0 ? [f.rail, s.railOf(f.rider.from)] : [f.rail]) {
        const rd = railDist(f.cam.eye, rl); assert.ok(rd > 0.5 - 2e-3, `camera ${camera}: ${rd.toFixed(3)} from a rail at bar ${f.bars.toFixed(3)}`);
      }
      // and clear of the rider's own length, the rocket and its flame at rest (RIDER_SCALE 1.3 made it longer than the arm)
      { const g = M.riderSeg(f.rider), ab = M.sub3(g.b, g.a), t = Math.max(0, Math.min(1, M.dot3(M.sub3(f.cam.eye, g.a), ab) / M.dot3(ab, ab)));
        const rd = dist(f.cam.eye, M.add3(g.a, M.mul3(ab, t))); assert.ok(rd > M.RIDER_CLEAR - 2e-3, `camera ${camera}: ${rd.toFixed(3)} from the rider's length at bar ${f.bars.toFixed(3)}`); }
      assert.ok(dist(f.cam.eye, f.rider.pos) > 0.3 + 0.4 * M.camDistOf(camera) - 0.05 || f.metrics.trick, `camera ${camera}: ${dist(f.cam.eye, f.rider.pos).toFixed(2)} from the rider at ${f.bars}`);
    }
    // the camera's own rules (qa/runner/lib/camera-checks.mjs), every frame
    const cf = out.map(f => ({ t: f.bars, look: f.cam.look, up: f.cam.up, trick: f.metrics.trick }));
    // roll: the camera's up against world up seen along the look (pitch is not roll; looking steeply down there is no horizon to keep level)
    const rolled = CC.tiltedPast(cf, 35 * Math.PI / 180, Z_UP, f => !f.trick && Math.abs(f.look[2]) < 0.8);
    assert.ok(!rolled, rolled && `camera ${camera}: rolled at ${rolled.t}`);
    const turned = CC.lookFasterThan(cf, M.TURN_MAX / 30 * 1.001);
    assert.ok(!turned, turned && `camera ${camera}: turned ${turned.value} in a frame at ${turned.t}`);
    // no shake: the look's change hardly changes from frame to frame (a jerk now and then at a take-off or a transfer)
    let hidden = 0; const jerks = CC.jerks(cf);
    for (let i = 2; i < out.length; i++) if (M.blocked(out[i].cam.eye, out[i].rider.pos, 0.3)) hidden++;
    // (#601, measured: near 62, default 41, far 11 in 3841 frames; main 29 / 11 / 10: the default camera's bunch at the
    // transfers and the take-offs)
    assert.ok(jerks < out.length * 0.02, `camera ${camera}: ${jerks} jerks in ${out.length} frames`);
    assert.ok(hidden < out.length * 0.01, `camera ${camera}: the glass hides the rider in ${hidden} frames`);
  }
});

test('44 buttons: trick now, next knot, the hold switch; the past keeps its rail', () => {
  // trick now at bar 2.5: a trick from bar 3 to 11, and the section's own at bar 6 stands down
  const s = M.createStepper(); play(10, { s, hz: 30 }); s.press(1);
  let { out } = play(4 * 12, { s, hz: 30, b0: 10 });
  const t = out.filter(f => f.metrics.trick); assert.ok(Math.abs(t[0].bars - 3) < 0.01 && Math.abs(t[t.length - 1].bars - 11) < 0.05, `trick ${t[0].bars}..${t[t.length - 1].bars}`);
  // trick now at bar 12.5: 13 to 21 holds the knot across the section start, then moves on with its transfer at the landing
  play(50, { s, hz: 30, b0: 4 * 12 }); s.press(1);
  ({ out } = play(4 * 23, { s, hz: 30, b0: 50 }));
  const at = bar => out.find(f => Math.abs(f.bars - bar) < 0.01);
  assert.equal(at(18).knot, 0, 'the knot waits for the landing'); assert.ok(at(21.5).metrics.transfer, 'then the transfer'); assert.equal(at(22).knot, 1);
  // next knot: at the next bar, with its transfer; the trail behind it stays on the rail it was ridden on
  const n = M.createStepper(), first = play(4 * 3.6, { s: n, hz: 30 }).last;
  const trailBefore = first.trail.map(x => x.p);
  n.press(2); ({ out } = play(4 * 5, { s: n, hz: 30, b0: 4 * 3.6 }));
  const c = out.find(f => Math.abs(f.bars - 4.5) < 0.01); assert.equal(c.knot, 1); assert.ok(c.metrics.transfer);
  const after = M.nozzleOf(n.riderAt(first.beats - M.TRAIL_BEATS * 64 / (M.TRAIL_N - 1), M.glideOf(0.5))); assert.ok(dist(after, trailBefore[64]) < 1e-9, 'the past did not move');
  // hold: the knot stays across section starts, next knot still works, release goes on from there
  const h = M.createStepper(); h.setHold(true); ({ out } = play(4 * 40, { s: h, hz: 15 }));
  assert.ok(out.every(f => f.knot === 0), 'held'); assert.ok(out.every(f => !f.metrics.transfer));
  h.press(2); ({ out } = play(4 * 47, { s: h, hz: 15, b0: 4 * 40 }));   // bar 40 is in section 2's trick (38 to 46): the change waits for the landing
  assert.equal(out.find(f => Math.abs(f.bars - 45) < 0.1).knot, 0); assert.equal(out[out.length - 1].knot, 1, 'next knot while held'); assert.equal(out[out.length - 1].metrics.hold, true);
  assert.equal(h.press(3), false, 'hold is a switch, not a press'); assert.equal(h.press(4), false);
  h.reset(1, { keep: true }); assert.equal(h.hold, true, 'the Play button keeps the switch');
});

test('44 the kick: two lights along the rail (a comet and a wave round the knot); no beat: the music\'s own kicks; silence: none', () => {
  const k = play(4 * 3, { hz: 30, kicks: (b, i) => (i % 15 === 0 && i ? [0] : []) }).last;
  assert.ok(k.packets.some(p => p.width === M.COMET_W) && k.packets.some(p => p.width === M.WAVE_W)); assert.ok(k.metrics.kicks > 10);
  // the wave goes round the whole knot in WAVE_BEATS
  const s = M.createStepper(); s.step({ t: 0, beats: 0.5, controls: { beatGain: 1 } });
  const f0 = s.step({ t: 0.01, beats: 0.52, controls: { beatGain: 1 }, kicks: [0] }), w0 = f0.packets.find(p => p.width === M.WAVE_W);
  const f1 = s.step({ t: 0.5, beats: 1.52, controls: { beatGain: 1 } }), w1 = f1.packets.find(p => p.width === M.WAVE_W);
  assert.ok(Math.abs((w1.s - w0.s) - f1.rail.len / M.WAVE_BEATS) < 1e-6);
  const g0 = play(4 * 3, { hz: 30, ctl: { beatGain: 0 }, kicks: (b, i) => (i % 15 === 0 ? [0] : []) }).last; assert.ok(g0.packets.every(p => p.amp === 0), 'beat strength 0: no light');
  // no beat: energy kicks send the light; silence sends nothing and the ride goes on
  const nb = M.createStepper(); let last;
  for (let i = 0; i < 600; i++) { const b = i / 30; last = nb.step({ t: b / 2, beats: b, controls: { beatGain: 1 }, beatWeight: 0, energy: { kick: i % 30 < 3 ? 0.9 : 0.05, level: 0.5 } }); }
  assert.ok(last.metrics.kicksFromEnergy >= 5, `${last.metrics.kicksFromEnergy} energy kicks`);
  const quiet = M.createStepper(); for (let i = 0; i < 600; i++) { const b = i / 30; last = quiet.step({ t: b / 2, beats: b, controls: { beatGain: 1 }, beatWeight: 0, energy: { kick: 0, level: 0 } }); }
  assert.equal(last.metrics.kicks, 0); assert.ok(last.rider.s > 9);
});

test('44 the kick\'s lights build slower but reach their old peaks (review 3: nothing dimmed by the slower builds)', () => {
  const peak = f => { let m = 0, at = 0; for (let a = 0; a <= 4; a += 1e-3) if (f(a) > m) { m = f(a); at = a; } return { m, at }; };
  const old = peak(M.oldEnvs.comet), comet = peak(M.cometEnv), kick = peak(M.kickEnv);
  assert.ok(Math.abs(comet.m - old.m) < 1e-3 && Math.abs(kick.m - old.m) < 1e-3, `peaks ${comet.m}, ${kick.m} against ${old.m}`);
  assert.ok(comet.at > old.at && kick.at > comet.at, 'later, not lower');
  // the comet the stepper sends reaches the old height
  const s = M.createStepper(); let top = 0;
  for (let i = 0; i <= 60; i++) { const b = 4 + i / 30, f = s.step({ t: b / 2, beats: b, controls: { beatGain: 1 }, kicks: i === 0 ? [0] : [] }); for (const p of f.packets) if (p.width === M.COMET_W) top = Math.max(top, p.amp / p.base); }
  assert.ok(Math.abs(top - old.m) < 0.01, `the comet's top ${top}`);
});

test('44 declarations: the host takes them; everything fits; seeded, nothing fetched; one copy of each heavy shader function', () => {
  assert.equal(checkAdapter(S.HOST), null); assert.equal(checkControls(S.CONTROLS), null);
  const L = suggested(S.CONTROLS); assert.ok(Object.values(L).includes('beat')); assert.ok(Object.values(L).includes('hold'));
  for (const [k, n] of Object.entries(S.HOST.knobs)) assert.ok(S.MACROS.some(m => m.name === k), `knob ${n}: ${k}`);
  for (const f of ['44-skate-park-three.mjs', '44-skate-park-three-math.mjs']) {
    const src = fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
    assert.ok(!/Math\.random\(|Date\.now\(|fetch\(|https?:\/\/|setAnimationLoop|requestAnimationFrame/.test(src), f);
  }
  const src = fs.readFileSync(new URL('../../../experiments/44-skate-park-three.mjs', import.meta.url), 'utf8');
  assert.match(src, /from '\.\/vendor\/three\.module\.js'/); assert.equal(S.THREE_REVISION, '187');
  for (const fn of ['vec3 railLight(', 'float pxLine(']) assert.equal(src.split(fn).length - 1, 1, `${fn} defined once`);
  // the hash and the dither come from the three.js kit (#554): its text once in the final pass, no copy of its own
  assert.match(src, /from '\.\/host\/three-kit\.js'/); assert.equal(src.split('float hash12(').length - 1, 0, 'no hash12 of its own');
  for (const k of ['${HASH12}', '${DITHER}']) assert.equal(src.split(k).length - 1, 1, `${k} once`);
  assert.equal(S.HOST.hud({}), ''); assert.equal(S.HOST.hud(undefined), '');
  // the track is one object; the colour knob's middle is the house palette, its ends the other two
  assert.equal(M.paletteAt(0.5).name, 'amber'); assert.equal(M.paletteAt(0).name, 'ice'); assert.equal(M.paletteAt(1).name, 'magenta');
  assert.equal(M.glideOf(0.5), 0.5); assert.ok(Math.abs(M.camDistOf(0.5) - 1.1) < 1e-12);
});

// ---------------------------------------------------------------- three.js in node, against the stand-in
// 43's stand-in WebGL2 context (shifter43.test.mjs, from cake42.test.mjs), with 42's attrsThrow: it answers what three
// asks for, has only the float extensions, and counts every object made and deleted. #554's kit would share it.
function fakeGL(size = [960, 540], { fbStatus = () => 36053, linkFails = false, attrsThrow = false } = {}) {
  const live = new Set(), calls = {};
  let fb = null;
  const C = k => (ids[k] ??= 20000 + n++);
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
      if (/^[A-Z0-9_]+$/.test(k)) return C(k);
      if (k.startsWith('create')) return () => { const o = { kind: k.slice(6) }; live.add(o); return o; };
      if (k.startsWith('delete')) return o => { if (o) live.delete(o); };
      if (k === 'getParameter') return p => { const name = Object.keys(ids).find(x => ids[x] === p); return name in P ? P[name] : 0; };
      if (k === 'getContextAttributes') return () => { if (attrsThrow) throw new Error('no attributes'); return { alpha: false, antialias: false, depth: true, stencil: false, premultipliedAlpha: true }; };
      if (k === 'getShaderPrecisionFormat') return () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
      if (k === 'getSupportedExtensions') return () => ['EXT_color_buffer_float'];
      if (k === 'getExtension') return name => (['EXT_color_buffer_float', 'OES_texture_float_linear', 'EXT_color_buffer_half_float'].includes(name) ? {} : null);
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return (o, p) => (p === ids.ACTIVE_UNIFORMS || p === ids.ACTIVE_ATTRIBUTES ? 0 : linkFails && p === ids.LINK_STATUS ? false : true);
      if (k === 'checkFramebufferStatus') return () => fbStatus(fbCalls++);
      if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return () => '';
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k === 'getActiveUniform' || k === 'getActiveAttrib') return () => null;
      if (k === 'bindFramebuffer') return (_, f) => { if (f !== null && !live.has(f)) throw new TypeError('bindFramebuffer: not a framebuffer of this context'); fb = f; };
      return () => { calls[k] = (calls[k] || 0) + 1; };
    },
  });
  return { gl, live, calls, canvas };
}
const quiet = async f => { const w = console.warn, l = console.log; console.warn = () => {}; console.log = () => {}; try { return await f(); } finally { console.warn = w; console.log = l; } };
const tick = () => new Promise(r => setTimeout(r, 15));
const opts = { width: 960, height: 540, seed: 1 };
const draw = (sc, n, b0 = 0, step = 1 / 30, ctl = {}) => { for (let i = 0; i < n; i++) { const b = b0 + i * step; sc.frame({ t: b / 2, beats: b, now: 0, controls: { beatGain: 1, ...ctl }, kicks: i % 30 === 0 ? [0] : [] }); } return sc.qa.metrics; };
const start = (sc, gl) => quiet(async () => { sc.init(gl, opts); for (let i = 0; i < 40 && !sc.qa.compiled; i++) await tick(); });
const clean = (F, what) => {
  assert.equal(F.live.size, 0, `${what}: left ${[...F.live].map(o => o.kind).join(', ')}`);
  assert.ok(!Object.prototype.hasOwnProperty.call(F.gl, 'createTexture'), `${what}: the context's own methods are back`);
};

test('44 scene: runs on the given context through every knot and a trick, a new init starts clean, dispose frees every GL object, a raw scene runs after it', async () => {
  const F = fakeGL(), sc = S.createScene(); await start(sc, F.gl);
  assert.ok(sc.qa.compiled); draw(sc, 1); assert.deepEqual(sc.qa.view.render, [480, 270], 'half scale by default');
  const links = F.calls.linkProgram, d0 = F.calls.drawElements;
  const knots = new Set(); for (let b = 0; b < 4 * 40; b += 4) { const m = draw(sc, 8, b, 0.25); knots.add(m.knot); }
  assert.deepEqual([...knots].sort(), ['2,3', '3,5', '5,8']); assert.ok(F.calls.drawElements > d0 + 300);
  assert.equal(F.calls.linkProgram, links, 'no program made after the first picture, not at a knot change (a stall on a real GPU)');
  assert.equal(sc.qa.view.floatTargets, true); assert.equal(sc.qa.view.three, '187');
  for (const k of [0, 1]) for (const name of ['glide', 'camera', 'surface', 'colour']) draw(sc, 2, 200, 1 / 30, { [name]: k });
  sc.setHold(true); sc.press(1); let m = draw(sc, 2, 300); assert.equal(m.hold, true);
  sc.reset(); m = draw(sc, 2, 310); assert.equal(m.hold, true, 'Play keeps the hold');
  sc.dispose(); clean(F, 'after dispose');
  await start(sc, F.gl); m = draw(sc, 2); assert.equal(m.hold, false); assert.equal(m.knot, '2,3');
  sc.dispose(); sc.dispose(); clean(F, 'the second time');
  const b = S35.createScene(); b.init(F.gl, opts); b.dispose(); assert.equal(F.live.size, 0);
});
test('44 render targets: each checked; half-float falls back to 8 bits; 8 bits failing makes init throw and leaves the context clean', async () => {
  let n = 0; const G = fakeGL([960, 540], { fbStatus: i => { n = i + 1; return 36053; } }), g = S.createScene(); await start(g, G.gl); g.dispose();
  assert.ok(n >= 6, `${n} checks`);
  for (let bad = 0; bad < 6; bad++) {
    const F = fakeGL([960, 540], { fbStatus: i => (i === bad ? 36054 : 36053) }), sc = S.createScene();
    await start(sc, F.gl); draw(sc, 2); assert.equal(sc.qa.view.floatTargets, false, `check ${bad} failing falls back`);
    sc.dispose(); clean(F, `check ${bad} failed`);
  }
  for (let from = 0; from < 6; from++) {
    const F = fakeGL([960, 540], { fbStatus: i => (i >= from ? 36054 : 36053) }), sc = S.createScene();
    await quiet(() => assert.throws(() => sc.init(F.gl, opts), /8-bit .* incomplete/, `from check ${from}`)); clean(F, `nothing complete from ${from}`);
    draw(sc, 1); sc.dispose();   // the host may still call these: nothing happens
  }
});
test('44 init that throws: three\'s constructor failing puts the context back; the same scene starts on a good context after', async () => {
  const F = fakeGL([960, 540], { attrsThrow: true }), sc = S.createScene();
  await quiet(() => assert.throws(() => sc.init(F.gl, opts), /no attributes/)); clean(F, 'after the throw');
  const G = fakeGL(); await start(sc, G.gl); assert.equal(sc.qa.compiled, true); sc.dispose(); clean(G, 'the good context');
});
test('44 compile in flight: a dispose makes the answer stale; a program that does not link makes every frame throw', async () => {
  const F = fakeGL(), sc = S.createScene();
  await quiet(async () => { sc.init(F.gl, opts); sc.dispose(); for (let i = 0; i < 10; i++) await tick(); });
  assert.equal(sc.qa.compiled, false); clean(F, 'disposed in flight');
  const L = fakeGL([960, 540], { linkFails: true }), bad = S.createScene();
  await quiet(async () => { bad.init(L.gl, opts); for (let i = 0; i < 10; i++) await tick(); });
  for (let i = 0; i < 3; i++) assert.throws(() => draw(bad, 1), /shader/, `frame ${i + 1} throws`);
  bad.dispose(); clean(L, 'after the failed link');
});

// ---- the honey badger on a rocket (the user, 25 Dec): the rider's maths and its build
const rotAbout = (v, k, a) => M.add3(M.add3(M.mul3(v, Math.cos(a)), M.mul3(M.cross3(k, v), Math.sin(a))), M.mul3(k, M.dot3(k, v) * (1 - Math.cos(a))));
// a point of the hull: along the axis by x (build size), at angle ang round it from the rider's up (pi: straight down)
function hullPoint(R, x, rad, ang, roll = 0) {
  const a = M.riderAxes(R), S = M.RIDER_SCALE, c = M.add3(R.pos, M.mul3(a.u0, M.ROCKET.AXIS_H * S)), u = rotAbout(a.u, a.f, roll + ang);
  return M.add3(c, M.add3(M.mul3(a.f, x * S), M.mul3(u, rad * S)));
}
const RAIL_RADIUS = 0.075;   // the scene's rail tube

test('44 rider: the trail starts at the nozzle, on the rocket\'s axis TAIL behind its centre', () => {
  const s = M.createStepper(); let F;
  for (const b of [0, 6.3, 18, 40, 70]) F = s.step({ t: b / 2, beats: b, controls: { beatGain: 1 } });
  const a = M.riderAxes(F.rider), nz = M.nozzleOf(F.rider), c = M.add3(F.rider.pos, M.mul3(a.u0, M.ROCKET.AXIS_H * M.RIDER_SCALE));
  assert.ok(Math.abs(dist(nz, c) - M.ROCKET.TAIL * M.RIDER_SCALE) < 1e-9);
  assert.ok(M.dot3(M.norm3(M.sub3(c, nz)), a.f) > 1 - 1e-9, 'behind, along the axis');
  assert.ok(dist(F.trail[0].p, nz) < 1e-9, 'trail[0] is the nozzle');
  assert.ok(Math.abs(M.dot3(a.f, a.u)) < 1e-9 && Math.abs(M.dot3(a.f, a.x)) < 1e-9, 'axes square');
});

test('44 rider: the hull clears the rail at every rail point, at any bank up to BANK_MAX', () => {
  let worst = Infinity;
  for (const [p, q] of M.KNOTS) {
    const rail = M.buildRail(p, q);
    for (let i = 0; i < rail.N; i += 32) {
      const s = rail.cum[i], base = M.sampleRail(rail, s), R = { pos: M.add3(base.p, M.mul3(base.up, 0.1)), up: base.up, T: base.T };
      for (const bank of [-M.BANK_MAX, 0, M.BANK_MAX]) for (const [rad, x] of M.ROCKET.HULL) for (let k = -2; k <= 2; k++) {
        const P = hullPoint(R, x, rad, Math.PI + k * 0.4, bank);
        let d = Infinity; for (let j = -40; j <= 40; j++) d = Math.min(d, dist(P, M.sampleRail(rail, s + j * 0.01).p));
        worst = Math.min(worst, d - RAIL_RADIUS);
      }
    }
  }
  assert.ok(worst > 0.005, `the hull comes ${worst.toFixed(4)} from the rail's surface`);
});

test('44 rider: in every trick the hull and the flame stay out of the glass; the bank is bounded', () => {
  const { out } = play(4 * 48, { hz: 15 });
  let n = 0;
  for (const f of out) {
    const b = M.bankOf(f.rider.rail, f.rider.s); assert.ok(Number.isFinite(b) && Math.abs(b) <= M.BANK_MAX + 1e-12);
    if (!f.metrics.trick) continue; n++;
    for (const [rad, x] of [...M.ROCKET.HULL, [0, -M.FLAME_REST], [0, 0.2]]) for (let k = 0; k < 6; k++)
      assert.ok(M.torusSdf(hullPoint(f.rider, x, rad, k * Math.PI / 3, f.rider.roll)) > 0, `rider in the glass at bar ${f.bars.toFixed(2)}`);
  }
  assert.ok(n > 50, 'trick frames seen');
  const banks = out.map(f => M.bankOf(f.rider.rail, f.rider.s));
  assert.ok(Math.max(...banks.map(Math.abs)) > 0.05, 'it banks somewhere');
});

test('44 rider: the trick\'s roll is one turn after the peak, so the badger\'s back faces the camera at hang 0.5', () => {
  const { out } = play(4 * 14, { hz: 30, b0: 4 * 5 });
  for (const f of out) {
    if (!f.metrics.trick) { assert.equal(f.rider.roll, 0); continue; }
    if (f.rider.hang <= M.ROLL_FROM) assert.equal(f.rider.roll, 0, `rolled before ROLL_FROM at ${f.bars}`);
    if (f.rider.hang >= M.ROLL_TO) assert.ok(Math.abs(f.rider.roll - 2 * Math.PI) < 1e-9, `one whole turn by ROLL_TO at ${f.bars}`);
  }
  const peak = out.reduce((a, f) => (f.metrics.trick && Math.abs(f.rider.hang - 0.5) < Math.abs(a.rider.hang - 0.5) ? f : a), out.find(f => f.metrics.trick));
  const a = M.riderAxes(peak.rider), up = rotAbout(a.u, a.f, peak.rider.roll);
  assert.ok(M.dot3(M.norm3(M.sub3(peak.cam.eye, peak.rider.pos)), up) > 0.3, 'the camera looks down on the badger\'s back at the peak');
});

test('44 flame: kick and hats on top of a small flutter, scaled by the beat knob and capped; pure in its inputs', () => {
  for (let t = 0; t < 20; t += 0.37) {
    const q = M.flameOf({ t, gain: 0, kickAge: 0.1, hats: [0] });
    assert.ok(Math.abs(q.len - 1) <= M.FLAME.FLUTTER + 1e-9, 'gain 0: the flutter only');
    assert.deepEqual(M.flameOf({ t, kickAge: 0.3, hats: [0.02] }), M.flameOf({ t, kickAge: 0.3, hats: [0.02] }));
  }
  const k = a => M.flameOf({ kickAge: a, t: 0 }).kick;
  assert.equal(k(Infinity), 0); assert.equal(k(0), 0);
  assert.ok(k(0.15) > 0.6, 'up within a fifth of a beat'); assert.ok(k(3) < 0.01, 'down within three beats');
  const top = M.flameOf({ kickAge: 0.17, hats: [0, 0, 0], t: 1, gain: 3 });
  assert.ok(top.len <= 1 + 2 * (M.FLAME.KICK_LEN + M.FLAME.HAT_LEN) + M.FLAME.FLUTTER + 1e-9, 'the beat knob\'s top end is capped');
});

test('44 rider build: under 4 k triangles, a draw a material under each moving node (14: the head and forelegs move on their own, the paws grey), everything it makes freed by dispose; the hats lane declared', () => {
  const own = [], P = S.riderParts(x => (own.push(x), x));
  let tris = 0, meshes = 0;
  P.rider.traverse(o => { if (!o.isMesh) return; meshes++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    assert.ok(own.includes(g) && own.includes(o.material), 'every geometry and material kept for dispose'); });
  assert.ok(tris < 4000, `${tris} triangles`); assert.ok(meshes <= 14, `${meshes} draws`);
  assert.deepEqual(S.HOST.lanes, ['kick', 'hat']);
});

// the camera's frame, every frame, every view (no filter on the look), for the camera and glide knobs' ends and middles,
// with and without the box's forceDrop jumps (panic.js moves the clock to the next drop, bar 12 of a section)
const camRuns = () => { const runs = []; for (const camera of [0, 0.5, 1]) for (const glide of [0, 0.5, 1]) for (const drops of [[74, 175], []]) runs.push({ camera, glide, drops }); return runs; };
const nextDrop44 = b => { const bars = b / 4, k = Math.floor(bars / M.SECTION), d = 12; return 4 * (bars - k * M.SECTION < d ? k * M.SECTION + d : (k + 1) * M.SECTION + d); };
const unroll44 = (up, look, roll) => { const c = Math.cos(-roll), s = Math.sin(-roll), x = M.cross3(look, up); return M.add3(M.mul3(up, c), M.mul3(x, s)); };
const frameRuns = new Map();
function frameRun(run, hz = 60) {
  const key = JSON.stringify([run, hz]); if (!frameRuns.has(key)) frameRuns.set(key, frameRunOf(run, hz)); return frameRuns.get(key);
}
// a point's place in the drawn view: > 1 outside it (9 behind the camera): camera-checks' viewPlace
const inView44 = (F, p) => CC.viewPlace(F.cam, p);
function frameRunOf({ camera, glide, drops }, hz) {
  const s = M.createStepper(), out = []; let shift = 0, di = 0;
  for (let i = 0; i <= 64 * 4 * hz / 2; i++) { const song = i / (hz / 2); let jumped = false;
    if (di < drops.length && song + shift >= drops[di]) { const b = song + shift; shift += nextDrop44(b) - b; di++; jumped = true; }
    const b = song + shift, F = s.step({ t: song / 2, beats: b, controls: { beatGain: 1, camera, glide } });
    const look = M.norm3(F.cam.look); out.push({ b, t: b, jumped, look, up: unroll44(M.norm3(F.cam.up), look, F.rider.roll || 0), riderOut: inView44(F, F.rider.pos) > 1, nozzleOut: inView44(F, M.nozzleOf(F.rider)) > 1, headOut: inView44(F, M.headOf(F.rider)) > 1, tipOut: inView44(F, M.flameTipOf(F.rider)) > 1, restTipOut: inView44(F, M.flameTipOf(F.rider, 1)) > 1 }); }
  return out;
}

test('44 camera: never near straight up or down, a level horizon in every frame, the up and the look turning at most ROLL_MAX and TURN_MAX, at every camera and glide end, with and without the forceDrops (#601: main and review 1\'s fix rolled up to 180 deg where the look passed near straight down)', () => {
  // pitch: the look's own, held under PITCH_MAX (60) as the last step after the clearance and the framing, and the
  // tripod turn keeps it between two looks under it (the eye's elevation round the rider may pass 60: the clearance
  // comes after its hold, 87 at camera 0, glide 1; the look is what tips the horizon over). tilt: the up against the level up (world up off the look), the trick's own roll taken out; the
  // reference leans a quarter toward the rider's up (the approved "the camera hardly rolls"), so not 0: main reaches 38
  // at the default camera and 176 at camera 0, review 1's fix 180
  const PITCH = M.PITCH_MAX, TILT = 40 * Math.PI / 180, dt = 1 / 60;
  for (const run of camRuns()) {
    const tag = `camera ${run.camera}, glide ${run.glide}${run.drops.length ? '' : ', no drops'}`, out = frameRun(run), deg = x => x * 180 / Math.PI;
    // every frame, through the camera's checks (qa/runner/lib/camera-checks.mjs); a frame the clock jumped into is no turn
    const p = CC.steeperThan(out, PITCH + 1e-9, Z_UP);
    assert.ok(!p, p && `${tag}: the look ${deg(p.value).toFixed(1)} deg from level at beat ${p.t.toFixed(2)}`);
    const t = CC.tiltedPast(out, TILT, Z_UP);
    assert.ok(!t, t && `${tag}: the horizon tilted ${deg(t.value).toFixed(1)} deg at beat ${t.t.toFixed(2)}`);
    const u = CC.upFasterThan(out, M.ROLL_MAX * dt + 1e-6);
    assert.ok(!u, u && `${tag}: the up turned ${deg(u.value).toFixed(2)} deg in a frame at beat ${u.t.toFixed(2)}`);
    const l = CC.lookFasterThan(out, M.TURN_MAX * dt * 1.001);
    assert.ok(!l, l && `${tag}: the look turned ${deg(l.value).toFixed(2)} deg in a frame at beat ${l.t.toFixed(2)}`);
  }
});

test('44 camera: 60 and 120 Hz give the same look and up, every frame of 64 bars at every camera and glide (the ends and the middle)', () => {
  for (const run of camRuns().filter(r => !r.drops.length)) {
    const a = frameRun(run, 60), b = frameRun(run, 120), { look: wl, up: wu, at, dt } = CC.apart(a, b);
    assert.ok(dt < 1e-9);
    assert.ok(wl < 3 * Math.PI / 180 && wu < 3 * Math.PI / 180, `camera ${run.camera}, glide ${run.glide}: looks ${(wl * 180 / Math.PI).toFixed(2)} deg, ups ${(wu * 180 / Math.PI).toFixed(2)} deg apart (worst look at beat ${at.toFixed(2)})`);
  }
});

test('44 badger actions: seeded, one a 2-bar slot, never two waves in a row, more waves in calm, none touching a trick or a transfer; paws grip the rocket in the air', () => {
  const count = (calm, seed) => { const c = { wave: 0, shake: 0, none: 0 }; let prev = 'none';
    for (let k = 0; k < 2000; k++) { const a = M.actionOf(k, seed, calm, prev); assert.ok(M.ACT_KINDS.includes(a)); c[a]++; assert.ok(!(a === 'wave' && prev === 'wave'), `seed ${seed}${calm ? ', calm' : ''}: two waves in a row at slot ${k}`); prev = a; } return c; };
  const L = count(false, 1), C = count(true, 1);
  assert.ok(L.wave > 450 && L.wave < 700, `locked: ${L.wave} waves in 2000 slots`); assert.ok(C.wave > L.wave * 1.3, `calm ${C.wave} waves, locked ${L.wave}`);
  // never two in a row where the calm changes between slots (review 1: the rule judged the slot before with this
  // slot's calm), chained and with the slot before not known (after a seek)
  for (const seed of [1, 2, 3]) { let prev = 'none';
    for (let k = 1; k < 4000; k++) { const calm = M.hash(seed * 7919 + k) < 0.5, a = M.actionOf(k, seed, calm, prev), cold = M.actionOf(k, seed, calm);
      for (const pc of [false, true]) { const before = M.actionOf(k - 1, seed, pc);
        assert.ok(!(cold === 'wave' && before === 'wave'), `seed ${seed}: a wave at slot ${k} after a seek, after a wave (calm ${pc} then ${calm})`); }
      assert.ok(!(a === 'wave' && prev === 'wave'), `seed ${seed}: two waves in a row at slot ${k} (calm ${calm})`); prev = a; } }
  // and in the stepper, the beat weight switching between calm and locked from slot to slot
  { const s = M.createStepper(), kinds = new Map(), calmAt = new Set();
    for (let i = 0; i <= 64 * 4 * 30; i++) { const b = i / 30, slot = Math.floor(b / M.ACT.SLOT), beatWeight = M.hash(slot * 31 + 5) < 0.5 ? 0 : 1;
      const F = s.step({ t: b / 2, beats: b, beatWeight, controls: { beatGain: 1 } }); if (F.badgerAct) kinds.set(F.badgerAct.slot, F.badgerAct.kind); if (!beatWeight) calmAt.add(slot); }
    assert.ok(calmAt.size > 5 && calmAt.size < 27, `${calmAt.size} calm slots of 32`);
    for (const [k, a] of kinds) assert.ok(!(a === 'wave' && kinds.get(k - 1) === 'wave'), `the stepper: two waves in a row at slot ${k}`);
    assert.ok([...kinds.values()].includes('wave')); }
  assert.deepEqual(count(false, 1), L, 'the same seed, the same actions'); assert.notDeepEqual(count(false, 2), L, 'another seed, other actions');
  // through 64 bars in the stepper: the pose is pure in its inputs, an action never in the air, the arms at rest when gripping
  const { out } = play(4 * 64, { hz: 30 });
  const seen = new Set();
  for (const f of out) {
    seen.add(f.pose.kind); assert.ok(M.POSE_KINDS.includes(f.pose.kind), f.pose.kind);
    assert.deepEqual(M.badgerPose({ b: f.b, act: f.badgerAct, w: 1, grip: Math.max(M.sstep(0, 0.2, f.rider.air), f.rider.transfer >= 0 ? M.sstep(0, 0.25, f.rider.transfer) * (1 - M.sstep(0.75, 1, f.rider.transfer)) : 0), seed: 1 }), f.pose);
    if (f.rider.air > 0.2) { assert.equal(f.pose.kind, 'none', `an action in the air at bar ${(f.b / 4).toFixed(2)}`);
      assert.deepEqual(f.pose.arms.map(a => a.map(x => +x.toFixed(9))), [[M.GRIP_ARM[0], M.GRIP_ARM[1]], [M.GRIP_ARM[0], -M.GRIP_ARM[1]]]); assert.equal(f.pose.nod, 0); }
    if (f.pose.look > 0) assert.equal(f.badgerAct.kind, "wave", 'the head turns to the camera only to wave');
  }
  for (const k of ['wave', 'shake', 'pump', 'none']) assert.ok(seen.has(k), `no ${k} in 64 bars`);
  // the wave goes back and forth once a bar (the user, 25 Dec), inside its slot
  assert.ok(Math.abs(M.ACT.WAVE_RATE - 1 / 4) < 1e-12 && M.ACT.AT + M.ACT.WAVE <= M.ACT.SLOT, 'the wave: one back-and-forth a bar, ending inside its slot');
  { const arm = ph => M.badgerPose({ b: 10 * M.ACT.SLOT + M.ACT.AT + ph, act: { kind: 'wave', slot: 10, side: 1 }, w: 0 }).arms[0][1];
    let ups = 0, prev = 1; for (let ph = M.ACT.IN; ph < M.ACT.WAVE - M.ACT.OUT; ph += 0.01) { const d = Math.sign(arm(ph + 0.005) - arm(ph - 0.005)); if (prev > 0 && d < 0) ups++; if (d) prev = d; }
    assert.equal(ups, 2, `${ups} back-and-forths in a wave`); }
  // no beat: no jam (no nod, no sway, no pump), only the actions
  for (let b = 0; b < 64; b += 0.1) { const p = M.badgerPose({ b, act: null, w: 0, grip: 0 }); assert.ok(p.nod === 0 && p.sway === 0 && p.pump === 0); }
  // the pose moves smoothly: no angle moves more than 0.4 rad in a 60 Hz frame (the fist pump is the fastest: up in 0.3 beat)
  const s = M.createStepper(); let prev = null, worst = 0;
  for (let i = 0; i <= 64 * 4 * 30; i++) { const b = i / 30, F = s.step({ t: b / 2, beats: b, controls: { beatGain: 1 } });
    const v = [...F.pose.arms.flat(), F.pose.nod, F.pose.sway, F.pose.look];
    if (prev) worst = Math.max(worst, ...v.map((x, j) => Math.abs(x - prev[j]))); prev = v; }
  assert.ok(worst < 0.4, `a pose angle jumped ${worst.toFixed(3)} in a frame`);
});

test('44 camera: the rider, its head and the nozzle (the flame, the brightest thing) stay in view: every frame at the default camera, the plume\'s tip at rest too and at a full kick no worse than before, and at the knob\'s ends no worse than the head before the rebuild (#601: at a take-off the nozzle came in across the lower edge, a rise of 0.33; plan 1 put the eye under the rider; the badger\'s head was cut at bar 38.3)', () => {
  const half = M.FRAME_NOZZLE * 30 * Math.PI / 180;
  // keepInView: a point already inside is left alone; one outside is brought to the cone's edge, at the aim's distance
  const eye = [0, 0, 0], at = [0, 0, 2];
  assert.deepEqual(M.keepInView(eye, at, [0, 0.2, 1], half), at);
  const a2 = M.keepInView(eye, at, [0, 1, 0.2], half), ang = Math.acos(M.dot3(M.norm3(a2), M.norm3([0, 1, 0.2])));
  assert.ok(Math.abs(ang - half) < 1e-6 && Math.abs(Math.hypot(...a2) - 2) < 1e-9, `${ang} ${half}`);
  // capAim: an aim near the rider is left alone; one far off is brought within AIM_ANG of it, its distance kept
  assert.deepEqual(M.capAim(eye, at, [0, 0.05, 3], M.AIM_ANG), at);
  const c2 = M.capAim(eye, at, [0, 3, 0], M.AIM_ANG), ca = Math.acos(M.dot3(M.norm3(c2), [0, 1, 0]));
  assert.ok(ca <= M.AIM_ANG + 1e-9 && Math.abs(Math.hypot(...c2) - 2) < 1e-9, `${ca}`);
  // and one straight away from the rider (no way round: sin(th) is 0) is put on it, finite, its distance kept
  const c3 = M.capAim(eye, at, [0, 0, -3], M.AIM_ANG);
  assert.ok(c3.every(Number.isFinite) && dist(c3, [0, 0, -2]) < 1e-9, `${c3}`);
  // frames out of view in 64 bars at 60 Hz, [the rider's centre, the nozzle, the head, the plume's tip at a full kick]:
  // at most the count of the head before the rebuild (aacbd12, measured with the same code, headOf and flameTipOf),
  // and the first three 0 at the default camera (aacbd12: the rider out 9 frames there, its head 43). Measured now:
  // camera 0 glide 0 0/0/35/4962, glide 0.5 0/19/80/4512, glide 1 496/321/421/3464; camera 0.5 glide 0 0/0/0/33,
  // glide 1 7/17/12/306; camera 1 glide 1 2/10/2/10; every other run 0 or nearly. The kick's tip is not 0 at the
  // default camera: 38 frames (bars 32.16-32.17 and 38.28-38.57, up to 1.5 of the half view out; aacbd12 996), where
  // the head and the tip span up to 71 deg and the view 61: the head wins, as the user asked. At rest the tip is in
  const LIMIT = { '0,0': [0, 0, 367, 5262], '0,0,nodrop': [0, 0, 334, 5100], '0,0.5': [123, 190, 476, 4944], '0,0.5,nodrop': [165, 215, 456, 4732], '0,1': [643, 685, 1031, 3496], '0,1,nodrop': [640, 663, 1005, 3358],
    '0.5,0': [0, 0, 0, 1118], '0.5,0,nodrop': [0, 0, 0, 891], '0.5,0.5': [0, 0, 0, 38], '0.5,0.5,nodrop': [0, 0, 0, 38], '0.5,1': [99, 296, 149, 875], '0.5,1,nodrop': [107, 296, 141, 805],
    '1,0': [0, 0, 0, 0], '1,0,nodrop': [0, 0, 0, 0], '1,0.5': [0, 0, 0, 112], '1,0.5,nodrop': [12, 9, 16, 64], '1,1': [121, 120, 132, 120], '1,1,nodrop': [162, 157, 163, 159] };
  for (const run of camRuns()) {
    const k = `${run.camera},${run.glide}${run.drops.length ? '' : ',nodrop'}`, out = frameRun(run);
    const got = [out.filter(f => f.riderOut).length, out.filter(f => f.nozzleOut).length, out.filter(f => f.headOut).length, out.filter(f => f.tipOut).length];
    assert.ok(got.every((v, i) => v <= LIMIT[k][i]), `camera ${run.camera}, glide ${run.glide}${run.drops.length ? '' : ', no drops'}: out of view, the rider ${got[0]} frames, the nozzle ${got[1]}, the head ${got[2]}, the kick's tip ${got[3]} (at most ${LIMIT[k]})`);
    if (run.camera === 0.5 && run.glide === 0.5) assert.equal(out.filter(f => f.restTipOut).length, 0, `the plume's tip at rest out of view at the default camera`);
  }
  // headOf is where the module draws the head (its centre, hp(0, 0.016, 0.114) on the neck joint): placed as the module
  // places the rider (its nod, turn and crouch at rest),
  // three's own transforms agree, the trick's roll and the bank included
  const own = [], P = S.riderParts(x => (own.push(x), x)), st = M.createStepper(); let gap = 0;
  for (let i = 0; i < 64 * 4 * 4; i++) { const b = i / 4, R = st.step({ t: b / 2, beats: b, controls: { beatGain: 1 } }).rider;
    P.rider.position.set(...R.pos); P.rider.up.set(...R.up); P.rider.lookAt(R.pos[0] + R.T[0], R.pos[1] + R.T[1], R.pos[2] + R.T[2]);
    P.roll.rotation.z = (R.roll || 0) + M.bankOf(R.rail, R.s) * (1 - R.air); P.rider.updateMatrixWorld(true);
    const v = P.head.localToWorld(P.rider.position.clone().set(0, 0.016, 0.114).sub(P.head.position)); gap = Math.max(gap, dist([v.x, v.y, v.z], M.headOf(R))); }
  for (const x of own) x.dispose && x.dispose();
  assert.ok(gap < 1e-6, `headOf is ${gap} from the head drawn`);
});

// ---- ?rider=glb (#609 stage 3): the Blender-made badger in the scene
// riderMix: the file's actions, each one's time and weight, from the schedule. Over runs at the three beat weights the
// stepper's own way (seeks included: a pure function of the beat), the weights add up to 1, each in 0..1 and each time
// inside its action; never two overlays at once, each where the pose says (a wave by its paw, a shake, the pump); the
// proposals where they are proposed (hang only in a trick's rise, look_back only on the rail in a slot with no action)
test('44 rider glb: riderMix gives every action a time inside it and weights that add up to 1, each overlay where the pose has it', () => {
  const OVER = ['wave_l', 'wave_r', 'shake', 'pump', 'look_back'];
  let seen = new Set();
  for (const w of [0, 0.5, 1]) {
    const s = M.createStepper(); s.reset(1);
    for (let f = 0; f <= 64 * 4 * 30; f += 3) {
      const beats = f / 30, t = beats / 2, F = s.step({ t, beats, bpm: 120, controls: {}, now: t * 1000, kicks: f % 30 === 0 ? [0] : [], beatWeight: w });
      const grip = M.gripOf(F.rider), mix = M.riderMix({ b: F.beats, act: F.badgerAct, w: F.w, grip, seed: 1, hang: F.rider.hang, trick: F.rider.trick });
      assert.deepEqual(Object.keys(mix).sort(), Object.keys(M.RIDER_ACTIONS).sort());
      let sum = 0;
      for (const [k, v] of Object.entries(mix)) {
        assert.ok(v.w >= 0 && v.w <= 1 + 1e-12, `${k} weight ${v.w}`); assert.ok(v.t >= 0 && v.t < M.RIDER_ACTIONS[k], `${k} at ${v.t} of ${M.RIDER_ACTIONS[k]}`);
        sum += v.w; if (v.w > 0.01) seen.add(k);
      }
      assert.ok(Math.abs(sum - 1) < 1e-9, `beat ${beats}: the weights add up to ${sum}`);
      const on = OVER.filter(k => mix[k].w > 0);
      assert.ok(on.length <= 1, `beat ${beats}: ${on.join(' and ')} at once`);
      const P = F.pose;
      if (P.kind === 'wave') assert.deepEqual(on, [F.badgerAct.side > 0 ? 'wave_l' : 'wave_r'], 'the wave by its paw');
      if (P.kind === 'shake') assert.deepEqual(on, ['shake']);
      if (P.kind === 'pump') assert.deepEqual(on, ['pump']);
      if (on[0] === 'look_back') assert.ok(F.badgerAct.kind === 'none' && grip < 1, 'the look back in a slot with no action, on the rail');
      if (mix.hang.w > 0) assert.ok(F.rider.trick >= 0 && F.rider.hang < M.HANG_RISE[2], 'hang only in a trick\'s rise');
      // a seek lands on the same mix: the stepper's pose there from a new stepper
      if (f % 900 === 0 && f) {
        const s2 = M.createStepper(); s2.reset(1); const G = s2.step({ t, beats, bpm: 120, controls: {}, now: t * 1000, kicks: [], beatWeight: w });
        if (G.badgerAct.kind === F.badgerAct.kind) assert.deepEqual(M.riderMix({ b: G.beats, act: G.badgerAct, w: G.w, grip: M.gripOf(G.rider), seed: 1, hang: G.rider.hang, trick: G.rider.trick }), mix, `beat ${beats} after a seek`);
      }
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(M.RIDER_ACTIONS).sort(), 'every action is reached in 64 bars');
});

// look_back is the glide's: never in a trick (the slots a trick touches have no action, so 'none' alone let it in at
// the take-off, beat 89.5 with seeds 1-10, review 1 of #631); and it fades in and out as the other overlays do
test('44 rider glb: look_back only in the glide, never at a trick, and it fades in and out', () => {
  let full = 0;   // runs with a whole look in them (seed 2 at no beat has its one look slot on a transfer, held in the grip)
  for (let seed = 1; seed <= 10; seed++) for (const w of [0, 1]) {
    const s = M.createStepper(); s.reset(seed); let most = 0;
    for (let f = 0; f <= 64 * 4 * 30; f++) {
      const beats = f / 30, t = beats / 2, F = s.step({ t, beats, bpm: 120, controls: {}, now: t * 1000, kicks: f % 30 === 0 ? [0] : [], beatWeight: w });
      const mix = M.riderMix({ b: F.beats, act: F.badgerAct, w: F.w, grip: M.gripOf(F.rider), seed, hang: F.rider.hang, trick: F.rider.trick });
      if (mix.look_back.w > 0) { most = Math.max(most, mix.look_back.w); assert.ok(F.rider.trick < 0, `seed ${seed} w ${w}: look_back ${mix.look_back.w.toFixed(3)} at beat ${beats.toFixed(2)}, in a trick`); }
    }
    if (most > 0.99) full++;
  }
  assert.ok(full >= 18, `a whole look_back in only ${full} of the 20 runs`);
  const lb = lp => M.riderMix({ b: 5 * M.ACT.SLOT + M.LOOK.AT + lp, act: { kind: 'none', slot: 5, side: 1 }, w: 0, seed: 1 }).look_back.w;
  // seed 1 looks back in slot 5 (asserted, so the fade below is measured on a look)
  assert.ok(lb(M.LOOK.LEN / 2) > 0.99, `full weight mid-look: ${lb(M.LOOK.LEN / 2)}`);
  assert.ok(lb(0) < 1e-9 && lb(1 / 30) < 0.05 && lb(M.LOOK.LEN - 1 / 30) < 0.05, `no snap at the look's ends: ${lb(1 / 30)}, ${lb(M.LOOK.LEN - 1 / 30)}`);
});

// the file's own bones and shape keys, mixed as the scene mixes them, move smoothly: through 64 bars at 60 Hz (look_back
// and hang start and end in it), no bone turns more than 44's 0.4 rad in a frame and no shape key moves more than 0.4
// (blink left out: the clips close the eyes in a few frames on purpose, 0.8 a 60 Hz frame inside look_back at full weight)
test('44 rider glb: the mixed pose moves smoothly frame to frame, the look_back and hang starts and ends included', async () => {
  const { AnimationMixer, LoopRepeat } = await import('../../../experiments/vendor/three.module.js');
  const gltf = await riderGltf(), root = gltf.scene.getObjectByName('badger_rider'), mixer = new AnimationMixer(root), A = {};
  for (const k of Object.keys(M.RIDER_ACTIONS)) { const a = mixer.clipAction(gltf.animations.find(c => c.name === k)); a.setLoop(LoopRepeat, Infinity); a.play(); A[k] = a; }
  const bones = [], morphs = []; root.traverse(o => { if (o.isBone) bones.push(o); if (o.morphTargetInfluences) morphs.push(o); });
  const keyed = morphs.flatMap(o => Object.keys(o.morphTargetDictionary).sort((a, b) => o.morphTargetDictionary[a] - o.morphTargetDictionary[b]).map(n => n !== 'blink'));
  assert.ok(keyed.length > 0 && keyed.some(x => !x), 'the shape keys, blink among them');
  for (const w of [0, 1]) {
    const s = M.createStepper(); s.reset(1); let prev = null, worst = { bone: 0, morph: 0 }, at = {}, starts = { look_back: 0, hang: 0 }, was = { look_back: 0, hang: 0 };
    for (let f = 0; f <= 64 * 4 * 30; f++) {
      const beats = f / 30, t = beats / 2, F = s.step({ t, beats, bpm: 120, controls: {}, now: t * 1000, kicks: f % 30 === 0 ? [0] : [], beatWeight: w });
      const mix = M.riderMix({ b: F.beats, act: F.badgerAct, w: F.w, grip: M.gripOf(F.rider), seed: 1, hang: F.rider.hang, trick: F.rider.trick });
      for (const k in mix) { A[k].time = mix[k].t; A[k].setEffectiveWeight(mix[k].w); }
      mixer.update(0);
      for (const k in starts) { if (mix[k].w > 0 && !was[k]) starts[k]++; was[k] = mix[k].w > 0; }
      const now = { q: bones.map(b => b.quaternion.clone()), m: morphs.flatMap(o => [...o.morphTargetInfluences]) };
      if (prev) {
        bones.forEach((b, i) => { const d = 2 * Math.acos(Math.min(1, Math.abs(now.q[i].dot(prev.q[i])))); if (d > worst.bone) { worst.bone = d; at.bone = `${b.name} at beat ${beats.toFixed(2)}`; } });
        now.m.forEach((x, i) => { if (!keyed[i]) return; const d = Math.abs(x - prev.m[i]); if (d > worst.morph) { worst.morph = d; at.morph = `beat ${beats.toFixed(2)}`; } });
      }
      prev = now;
    }
    assert.ok(starts.look_back > 0 && starts.hang > 0, `w ${w}: the run has look_back ${starts.look_back} and hang ${starts.hang} times`);
    assert.ok(worst.bone < 0.4, `w ${w}: a bone turned ${worst.bone.toFixed(3)} rad in a frame (${at.bone})`);
    assert.ok(worst.morph < 0.4, `w ${w}: a shape key moved ${worst.morph.toFixed(3)} in a frame (${at.morph})`);
  }
  mixer.stopAllAction(); mixer.uncacheRoot(root); S.freeRiderGlb(root);
});

// the file as three's GLTFLoader gives it, in node: the real badger.glb with its images left out (node has none to
// decode); everything else, the skin and the actions, as the browser gets it. One stub texture stands in for the
// images: its ImageBitmap (a stand-in with close()) on the fur's map, so the free is seen to dispose and close it
const stubBitmap = () => ({ width: 1, height: 1, closed: 0, close() { this.closed++; } });
async function riderGltf() {
  const gltf = await parseRiderGltf(), { Texture } = await import('../../../experiments/vendor/three.module.js');
  let fur = null; gltf.scene.traverse(o => { if (o.isMesh && !fur) for (const m of [].concat(o.material)) if (m.name !== 'accent' && m.name !== 'port') { fur = m; break; } });
  const tex = new Texture(stubBitmap()); tex.disposed = 0; tex.addEventListener('dispose', () => tex.disposed++);
  fur.map = tex; gltf.stub = tex;
  return gltf;
}
async function parseRiderGltf() {
  const { GLTFLoader } = await import('../../../experiments/vendor/GLTFLoader.js');
  const b = fs.readFileSync(new URL('../../../experiments/assets/44/badger.glb', import.meta.url)), jl = b.readUInt32LE(12), J = JSON.parse(b.toString('utf8', 20, 20 + jl));
  delete J.images; delete J.textures; delete J.samplers;
  for (const m of J.materials) { const p = m.pbrMetallicRoughness || {}; delete p.baseColorTexture; delete p.metallicRoughnessTexture; delete m.normalTexture; delete m.occlusionTexture; delete m.emissiveTexture; }
  let js = Buffer.from(JSON.stringify(J)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
  const out = Buffer.concat([Buffer.alloc(20), js, b.subarray(20 + jl)]);
  out.write('glTF', 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8); out.writeUInt32LE(js.length, 12); out.write('JSON', 16);
  return new Promise((r, j) => new GLTFLoader().parse(out.buffer.slice(out.byteOffset, out.byteOffset + out.length), '', r, j));
}
const startGlb = (sc, gl) => quiet(async () => { sc.init(gl, { ...opts, rider: 'glb' }); for (let i = 0; i < 80 && !sc.qa.compiled; i++) await tick(); });
test('44 rider glb: the file in place of the code-built rider, the flame kept, the rail colour on its accent and port, its actions set from the schedule; dispose frees it', async () => {
  const gltf = await riderGltf(), root = gltf.scene.getObjectByName('badger_rider'), F = fakeGL(), sc = S.createScene({ loadGlb: () => Promise.resolve(gltf) });
  await startGlb(sc, F.gl);
  assert.equal(sc.qa.compiled, true); assert.equal(sc.qa.model.state, 'ready', sc.qa.model.error);
  const roll = root.parent;
  assert.deepEqual(roll.children.map(o => o.name || (o.material && o.material.type)), ['ShaderMaterial', 'ShaderMaterial', 'badger_rider'], 'under roll: the two flames and the file, nothing code-built');
  assert.equal(roll.parent.rotation.x, -M.ROCKET.TILT); assert.equal(roll.parent.parent.scale.x, M.RIDER_SCALE, 'at build size under 44\'s nodes');
  let accent, port; root.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) { if (m.name === 'accent') accent = m; if (m.name === 'port') port = m; } });
  for (const c of [0, 1]) {
    draw(sc, 1, 20, 1 / 30, { colour: c }); const pal = M.paletteAt(c);
    assert.deepEqual(accent.emissive.toArray(), pal.rail, `the accent takes the rail's colour at colour ${c}`);
    assert.deepEqual(port.emissive.toArray(), M.lerp3(pal.core, pal.lattice, 0.5), `the port as the code-built one at colour ${c}`);
  }
  assert.equal(sc.qa.metrics.model.state, 'ready', 'in the metrics for the gates');
  // the pose comes from the schedule: a wave of the right paw (beat 74, no beat) lifts paw.R off its place at rest, and
  // the same beat reached again after a seek elsewhere gives the same pose
  const paw = root.getObjectByName('pawR'),   // three's loader takes the dot out of a node's name
    rest = paw.getWorldPosition(paw.position.clone().set(0, 0, 0)).clone();
  const at = b => { sc.frame({ t: b / 2, beats: b, now: 0, controls: {}, kicks: [], beatWeight: 0 }); root.updateMatrixWorld(true); return paw.getWorldPosition(rest.clone()); };
  let p; for (let b = 58; b <= 74; b += 1 / 30) p = at(b);
  const local = q => roll.worldToLocal(q.clone());
  assert.equal(sc.qa.metrics.action, 'wave');
  const up = local(p).y - local(at(56)).y; assert.ok(up > 0.02, `the waving paw is ${up.toFixed(3)} higher than in the ride`);
  for (let b = 58; b <= 74; b += 1 / 30) p = at(b);
  const again = local(p); for (let b = 140; b <= 150; b += 1 / 30) at(b); for (let b = 58; b <= 74; b += 1 / 30) p = at(b);
  assert.ok(local(p).distanceTo(again) < 1e-6, 'the same pose at the same beat, whatever came before');
  // a seek straight there: one frame at beat 150, then the next frame at 74, with no run-in
  at(150); assert.ok(local(at(74)).distanceTo(again) < 1e-6, 'a direct seek lands on the same pose as the stepped run');
  sc.dispose(); clean(F, 'the file freed');
  assert.equal(gltf.stub.disposed, 1, 'the texture disposed'); assert.equal(gltf.stub.image.closed, 1, 'its ImageBitmap closed');
});
// the file is warmed before it shows (#631: on the box its first frame made its textures, the skin's bone texture and
// the shape keys' morph texture, a 350 ms gap and the clock's one late click at camera 0): by the time the scene says
// it is compiled, and before any frame, the file's texture is uploaded and the scene drawn once out of sight. (This fake
// context reports no uniforms, so three binds no texture in its draws: the first frame's own cost is seen in Chrome,
// the loop in #631; here, that the warm-up ran.)
test('44 rider glb: warmed before it shows: its texture uploaded and the scene drawn once while the picture is black', async () => {
  const gltf = await riderGltf(), root = gltf.scene.getObjectByName('badger_rider'); gltf.stub.needsUpdate = true;   // a texture with an image to upload
  const F = fakeGL(), sc = S.createScene({ loadGlb: () => Promise.resolve(gltf) });
  await startGlb(sc, F.gl);
  assert.equal(sc.qa.model.state, 'ready');
  assert.ok(sc.qa.renderer.properties.get(gltf.stub).__webglTexture, 'the file\'s texture uploaded before the first frame');
  const skins = []; root.traverse(o => { if (o.isSkinnedMesh) skins.push(o); });
  assert.ok(skins.length && skins.every(o => o.skeleton.boneTexture), 'each skin drawn once (its bone texture made) before the first frame');
  assert.equal(sc.qa.frames, 0, 'and no frame shown yet');
  sc.dispose(); clean(F, 'the file freed');
});
test('44 rider glb: the default loads no file; a file that does not load leaves the code-built rider; a dispose while it loads keeps nothing', async () => {
  let asked = 0; const F = fakeGL(), sc = S.createScene({ loadGlb: () => { asked++; return riderGltf(); } });
  await start(sc, F.gl); draw(sc, 2);
  assert.equal(asked, 0, 'the default asks for no file'); assert.equal(sc.qa.model, null); assert.equal(sc.qa.metrics.model, undefined, 'and its metrics are as before');
  sc.dispose(); clean(F, 'the default');
  const G = fakeGL(), bad = S.createScene({ loadGlb: () => Promise.reject(new Error('fetch for "badger.glb" responded with 404: Not Found')) });
  await startGlb(bad, G.gl); draw(bad, 2);
  assert.equal(bad.qa.compiled, true); assert.equal(bad.qa.model.state, 'stand-in'); assert.match(bad.qa.model.error, /404/);
  bad.dispose(); clean(G, 'the stand-in');
  const odd = await riderGltf(); odd.animations = odd.animations.filter(a => a.name !== 'hang');
  const H = fakeGL(), refused = S.createScene({ loadGlb: () => Promise.resolve(odd) });
  await startGlb(refused, H.gl); assert.equal(refused.qa.model.state, 'stand-in'); assert.match(refused.qa.model.error, /no action hang/);
  refused.dispose(); clean(H, 'a refused file');
  let release; const late = new Promise(r => { release = r; }), file = await riderGltf();
  const L = fakeGL(), gone = S.createScene({ loadGlb: () => late });
  await quiet(async () => { gone.init(L.gl, { ...opts, rider: 'glb' }); gone.dispose(); release(file); for (let i = 0; i < 10; i++) await tick(); });
  assert.equal(gone.qa.compiled, false); assert.equal(file.scene.getObjectByName('badger_rider').parent, file.scene, 'never attached'); clean(L, 'disposed while it loaded');
  assert.equal(file.stub.disposed, 1, 'the late file freed: its texture disposed'); assert.equal(file.stub.image.closed, 1, 'and its ImageBitmap closed');
});
