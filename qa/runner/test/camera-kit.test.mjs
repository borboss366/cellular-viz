// experiments/host/camera-kit.js and qa/runner/lib/camera-checks.mjs (#622, docs/CELLULAR_VIZ_BRIEF_CAMERA_KIT.md):
// each part on small made cases. 44 on the kit is proved to the bit by frozen-skate44-camera.test.mjs, and its rules
// every frame by skate44.test.mjs through the checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as K from '../../../experiments/host/camera-kit.js';
import * as CC from '../lib/camera-checks.mjs';
import { eyeOf as eyeOf42 } from '../../../experiments/42-cake-three-math.mjs';

const deg = d => d * Math.PI / 180;
const near = (a, b, eps = 1e-12) => a.every((x, i) => Math.abs(x - b[i]) < eps);
const ang = CC.angle;
// a z-up vector as the y-up world holds it: heading parts h[0], h[1] and the vertical moved to Y_UP's places
const toY = ([a, b, c]) => { const o = [0, 0, 0]; o[K.Y_UP.h[0]] = a; o[K.Y_UP.h[1]] = b; o[K.Y_UP.v] = c; return o; };
const dirOf = (az, el) => [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];

test('camera kit: plain maths, no three.js and no state of its own; nothing random, no clock', () => {
  const src = fs.readFileSync(new URL('../../../experiments/host/camera-kit.js', import.meta.url), 'utf8');
  assert.ok(!/^\s*import\b/m.test(src), 'imports nothing (a ray-marched scene can use it)');
  assert.ok(!/Math\.random\(|Date\.now\(|performance\.now\(|fetch\(/.test(src));
  assert.ok(!/^(let|var) /m.test(src), 'no module state');
  // the limits are there with their values (44's, #601; 43's clock, #602)
  assert.deepEqual([K.TURN_MAX, K.ROLL_MAX, K.PITCH_MAX, K.PITCH_SOFT, K.AZ_STEEP, K.EL_MAX].map(x => Math.round(x * 180 / Math.PI)), [90, 120, 60, 15, 60, 60]);
  assert.deepEqual([K.AZ_GRID, K.JUMP_LOOK, K.JUMP_MIN, K.JUMP_HALVINGS, K.CLOCK_JUMP_MIN, K.CLOCK_JUMP_RATE, K.TEMPO_EASE], [240, 0.3, 0.2, 14, 0.12, 7.5, 1.5]);
});

test('camera kit vectors: the seven helpers and dist3', () => {
  assert.deepEqual(K.add3([1, 2, 3], [4, 5, 6]), [5, 7, 9]); assert.deepEqual(K.sub3([4, 5, 6], [1, 2, 3]), [3, 3, 3]);
  assert.deepEqual(K.mul3([1, -2, 3], 2), [2, -4, 6]); assert.equal(K.dot3([1, 2, 3], [4, 5, 6]), 32);
  assert.deepEqual(K.cross3([1, 0, 0], [0, 1, 0]), [0, 0, 1]); assert.deepEqual(K.norm3([0, 3, 4]), [0, 0.6, 0.8]);
  assert.deepEqual(K.norm3([0, 0, 0]), [0, 0, 0], 'a zero vector stays finite'); assert.deepEqual(K.lerp3([0, 0, 0], [2, 4, 6], 0.5), [1, 2, 3]);
  assert.equal(K.dist3([1, 1, 1], [1, 4, 5]), 5);
});

test('camera kit axes: Z_UP and Y_UP; the y-up world gets the same answers, its axes moved', () => {
  assert.deepEqual(K.upOf(K.Z_UP), [0, 0, 1]); assert.deepEqual(K.upOf(K.Y_UP), [0, 1, 0]);
  // the cakes' heading: 0 looks from +z, turning toward +x (42's eyeOf)
  for (const [az, el, d, ty] of [[0, 0.3, 5, 1], [1.2, -0.4, 3, 0], [-2.5, 1.1, 7, 2]])
    assert.ok(near(K.orbitEye([0, ty, 0], az, el, d, K.Y_UP), eyeOf42([az, el, d, ty])), `orbitEye is 42's eyeOf at ${az}`);
  assert.ok(near(K.orbitEye([1, 2, 3], 0, 0, 2, K.Z_UP), [3, 2, 3]) && near(K.orbitEye([0, 0, 0], Math.PI / 2, 0, 1, K.Z_UP), [0, 1, 0]));
  const l = K.norm3([0.3, -0.5, 0.8]), f = K.norm3([-0.6, 0.2, -0.7]), u = K.norm3(K.cross3(K.cross3(l, [0, 0, 1]), l));
  assert.ok(near(toY(K.holdOffset([1, 2, 5], K.Z_UP)), K.holdOffset(toY([1, 2, 5]), K.Y_UP)));
  assert.ok(near(toY(K.panTilt(l, f, 0.1, K.Z_UP)), K.panTilt(toY(l), toY(f), 0.1, K.Y_UP)));
  assert.ok(near(toY(K.followUp(null, null, l, [0, 0, 1], 0.1, K.Z_UP)), K.followUp(null, null, toY(l), [0, 1, 0], 0.1, K.Y_UP)));
  assert.ok(near(toY(K.followUp(u, l, f, [0.2, 0, 1], 0.05, K.Z_UP)), K.followUp(toY(u), toY(l), toY(f), toY([0.2, 0, 1]), 0.05, K.Y_UP)));
  const hz = K.holdEye(null, [2, 1, 3], 1 / 60, K.Z_UP), hy = K.holdEye(null, toY([2, 1, 3]), 1 / 60, K.Y_UP);
  assert.ok(near(toY(hz.o), hy.o)); assert.ok(near(toY(K.holdEye(hz.state, [-2, 1, 0.5], 1 / 60, K.Z_UP).o), K.holdEye(hy.state, toY([-2, 1, 0.5]), 1 / 60, K.Y_UP).o));
  assert.ok(Math.abs(CC.tilt(l, u, K.Z_UP) - CC.tilt(toY(l), toY(u), K.Y_UP)) < 1e-12 && Math.abs(CC.pitch(l, K.Z_UP) - CC.pitch(toY(l), K.Y_UP)) < 1e-12);
});

test('camera kit clock (43, #602): play follows the clock; a jump runs on at the tempo, its size handed back to shift the marks', () => {
  let c = null; const dt = 1 / 60;
  for (let i = 0; i <= 120; i++) c = K.cameraClock(c, i * dt * 2, dt);   // 120 bpm, two seconds
  assert.equal(c.jump, false); assert.ok(Math.abs(c.bps - 2) < 1e-9, `tempo ${c.bps}`); assert.ok(Math.abs(c.cb - c.b) < 1e-9);
  for (const dB of [0.5, -1, 8]) {   // a quarter-bar fix forward, a step back, a seek
    const j = K.cameraClock(c, c.b + dB, dt);
    assert.equal(j.jump, true, `${dB}`); assert.ok(Math.abs(j.dC - dt * 2) < 1e-12, 'runs on at the tempo'); assert.equal(j.dB, j.dC, 'the camera never sees the jump');
    assert.ok(Math.abs(j.cb - (c.cb + dt * 2)) < 1e-12 && Math.abs(j.shift - (dB - dt * 2)) < 1e-12); assert.equal(j.bps, c.bps, 'a jump is no tempo');
  }
  // a fast frame is play under max(CLOCK_JUMP_MIN, dt x CLOCK_JUMP_RATE), 0.125 beats at 60 Hz: 0.1 is play, 0.13 a jump
  assert.equal(K.cameraClock(c, c.b + 0.1, dt).jump, false); assert.equal(K.cameraClock(c, c.b + 0.13, dt).jump, true);
  // a tempo change eases in over TEMPO_EASE: after TEMPO_EASE at 4 beats a second, about 1 - 1/e of the way
  let d = c; for (let i = 1; i <= 90; i++) d = K.cameraClock(d, c.b + i * dt * 4, dt);
  assert.ok(Math.abs((d.bps - 2) / 2 - (1 - Math.exp(-1))) < 0.01, `tempo ${d.bps}`);
  // a first frame: the camera's beats start at the clock's
  const f = K.cameraClock(null, 37, dt); assert.equal(f.cb, 37); assert.equal(f.jump, false); assert.equal(f.dC, 0);
});

test('camera kit clock, the pull (#622 stage 2): off by default (the same numbers as before); on, a jump comes back over seconds, at most PULL_MAX off the tempo, never backward, and lands exactly', () => {
  const dt = 1 / 60;
  // off: no option and pull 0 give the clock as it was, field for field, through play, jumps and a stand
  const seq = [0, 0, 0.03, 0.06, 0.6, 0.63, 0.66, 0.66, 0.4, 0.43, 8.43, 8.46];
  let a = null, b = null;
  for (const x of seq) { const na = K.cameraClock(a, x, dt), nb = K.cameraClock(b, x, dt, { pull: 0 }); assert.deepEqual(na, nb); assert.equal('pv' in na, false); a = na; b = nb; }
  // on: 120 bpm at 60 and 120 Hz, a jump of +1 beat at t = 2 s, a frame of both rates
  const ride = hz => { let c = null; const out = []; for (let i = 0; i <= hz * 20; i++) { const t = i / hz; c = K.cameraClock(c, 2 * t + (t >= 2 ? 1 : 0), 1 / hz, { pull: K.PULL }); out.push(c); } return out; };
  const r60 = ride(60), r120 = ride(120), j = 120;
  assert.equal(r60[j].jump, true); assert.equal(r60[j].shift, 0, 'no marks to move: the camera comes back');
  for (let i = j + 1; i < r60.length; i++) { const d = r60[i].cb - r60[i - 1].cb;
    assert.ok(d > 0 && Math.abs(d - 2 * dt) <= K.PULL_MAX * 2 * dt + 1e-12, `frame ${i}: the camera moved ${d} beats`); assert.equal(r60[i].dC, d, 'dC is what the camera moved'); }
  // starts from rest: on the jump's frame and the next the camera is barely off the tempo (0.4 % and 1.3 % here)
  for (const i of [j, j + 1]) assert.ok(Math.abs(r60[i].cb - r60[i - 1].cb - 2 * dt) < 0.05 * 2 * dt, `the pull starts from rest (frame ${i})`);
  assert.ok(r60[j + 60].b - r60[j + 60].cb > 0.5, 'after 1 s most of the beat is still to come back');
  const k = r60.findIndex((c, i) => i > j && c.cb === c.b);
  assert.ok(k > 0 && (k - j) * dt < 14 && r60.slice(k).every(c => c.cb === c.b && c.pv === 0), `exactly on the beats from ${((k - j) * dt).toFixed(1)} s after`);
  for (let i = 0; i < r60.length; i++) assert.ok(Math.abs(r60[i].cb - r120[2 * i].cb) < 1e-3, `60 and 120 Hz agree at ${i * dt} s`);
  // a jump far over the cap: the camera runs at 1.5 times the tempo, no faster, until it is near
  let c = null; for (let i = 0; i <= 120; i++) c = K.cameraClock(c, i * dt * 2, dt, { pull: K.PULL });
  c = K.cameraClock(c, c.b + 16, dt, { pull: K.PULL });
  let most = 0; for (let i = 1; i <= 600; i++) { const n = K.cameraClock(c, c.b + 2 * dt, dt, { pull: K.PULL }); most = Math.max(most, n.cb - c.cb); c = n; }
  assert.ok(Math.abs(most - (1 + K.PULL_MAX) * 2 * dt) < 1e-9, `the fastest frame ${most} beats`);
  // the landing is the same at 60 and 120 Hz (the snap's rate test is PULL_SNAP / pull, not per frame): within 1/60 s
  const landed = r => r.findIndex((x, i) => i > 0 && x.jump === false && x.cb === x.b && r.slice(i).every(y => y.cb === y.b));
  const l60 = landed(r60) / 60, l120 = landed(r120) / 120;
  assert.ok(l60 > 2 && Math.abs(l60 - l120) <= 1 / 60, `landed at ${l60} s (60 Hz) and ${l120} s (120 Hz)`);
  // a second jump in the middle of the pull: the pull goes on through its frame (no dip to the tempo, no kick after)
  let p = null; const ds = [];
  for (let i = 0; i <= 60 * 12; i++) { const t = i * dt, x = 2 * t + (t >= 2 ? 16 : 0) + (t >= 5 ? 2 : 0), n = K.cameraClock(p, x, dt, { pull: K.PULL }); if (p) ds.push(n.cb - p.cb); p = n; }
  const s5 = 5 * 60 - 1;
  assert.ok(Math.abs(ds[s5] - ds[s5 - 1]) < 1e-9 && Math.abs(ds[s5 + 1] - ds[s5]) < 1e-9, `the camera's beats a frame at the second jump: ${ds[s5 - 1]}, ${ds[s5]}, ${ds[s5 + 1]}`);
});

test('camera kit clock, the host\'s tempo (#622, review 1 of #660): taken once the clock moves; a clock that never moves keeps the camera still; off by default', () => {
  const dt = 1 / 60, o = { pull: K.PULL, tempo: 2 };
  let c = null; for (let i = 0; i <= 600; i++) c = K.cameraClock(c, 0, dt, o);
  assert.equal(c.bps, null); assert.equal(c.cb, 0, 'paused from the start: the camera stands');
  // the host's start: still frames, then a step; the tempo is the host's from the first frame the clock moves
  c = K.cameraClock(null, -0.027, 0.055, o); c = K.cameraClock(c, 0, 0.083, o); assert.equal(c.bps, 2);
  c = K.cameraClock(c, 0, 0.083, o); assert.ok(c.bps < 2 && c.bps > 1.8, `a still frame eases it a little: ${c.bps}`);
  // without the option the first moving frame's own rate is the tempo, as before
  let d = K.cameraClock(null, -0.027, 0.055); d = K.cameraClock(d, 0, 0.083); assert.ok(Math.abs(d.bps - 0.027 / 0.083) < 1e-12);
});

test('camera kit turnByBeats: advances by the beats passed, holds on a jump and when the clock stands or goes back, never wraps with a cycle', () => {
  assert.equal(K.turnByBeats(1, 0.5, 0.2, false), 1.1); assert.equal(K.turnByBeats(1, 0.5, 0.2, true), 1);
  assert.equal(K.turnByBeats(1, 0, 0.2, false), 1); assert.equal(K.turnByBeats(1, -0.5, 0.2, false), 1);
  // through a 16-bar cycle's end (48's cut, review 1 of #612): the angle goes on, it does not come back
  let a = 0, b0 = 63.9; for (let b = 63.9; b < 64.2; b += 0.05) { const n = K.turnByBeats(a, b - b0, 0.1, false); assert.ok(n >= a); a = n; b0 = b; }
  assert.ok(a > 0.025);
});

test('camera kit holdPitch and holdOffset: free under PITCH_MAX - PITCH_SOFT, eased toward PITCH_MAX and never past it; length and heading kept', () => {
  for (const e of [0, 0.3, -0.6, deg(44.9)]) assert.equal(K.holdPitch(e), e);
  let prev = -1;
  for (let e = deg(45); e < Math.PI / 2; e += 0.01) { const h = K.holdPitch(e); assert.ok(h < K.PITCH_MAX && h > prev && h <= e); assert.equal(K.holdPitch(-e), -h); prev = h; }
  assert.ok(K.holdPitch(deg(89), deg(30), deg(10)) < deg(30), 'a scene passes its own');
  const d = [1, 1, 10], h = K.holdOffset(d, K.Z_UP);
  assert.ok(Math.abs(Math.hypot(...h) - Math.hypot(...d)) < 1e-12 && Math.abs(Math.atan2(h[1], h[0]) - Math.PI / 4) < 1e-12);
  assert.ok(Math.asin(h[2] / Math.hypot(...h)) < K.PITCH_MAX);
  assert.deepEqual(K.holdOffset([0, 0, 2], K.Z_UP), [0, 0, 2], 'straight up has no heading: left as it is');
  assert.deepEqual(K.holdOffset([1, 0, 0.2], K.Z_UP), [1, 0, 0.2], 'level enough: the same array');
});

test('camera kit panTilt: at most cap a frame, and between two looks far apart in heading it pans and tilts, never through straight down', () => {
  const l = dirOf(0, deg(-50)), f = dirOf(Math.PI, deg(-50)), cap = deg(1.5);   // a great circle between these passes the nadir
  assert.deepEqual(K.panTilt(l, dirOf(0.01, deg(-50)), cap, K.Z_UP), dirOf(0.01, deg(-50)), 'within cap: the target');
  let x = l, steps = 0;
  while (ang(x, f) > 1e-9 && steps < 1000) { const n = K.panTilt(x, f, cap, K.Z_UP); assert.ok(ang(x, n) <= cap * (1 + 1e-6)); assert.ok(Math.abs(Math.asin(n[2]) - deg(-50)) < 1e-9, 'the pitch stays'); x = n; steps++; }
  // along the 50-degree circle: 180 deg of heading x cos 50 is 116 deg of turn, at 1.5 a frame
  assert.ok(steps >= 77 && steps <= 79, `${steps} frames to turn round`);
});

test('camera kit carry and followUp: no twist, at most cap a frame, and no flip where the look passes its reference (#601)', () => {
  const f0 = K.norm3([1, 0, 0.2]), u0 = K.norm3(K.sub3([0, 0, 1], K.mul3(f0, f0[2]))), f1 = K.norm3([0.8, 0.5, 0.1]);
  const c = K.carry(u0, f0, f1); assert.ok(Math.abs(K.dot3(c, f1)) < 1e-12 && Math.abs(Math.hypot(...c) - 1) < 1e-12);
  assert.deepEqual(K.carry(u0, f0, f0), u0);
  // the reference reached when within cap, turned toward by cap when not
  assert.ok(near(K.followUp(u0, f0, f0, [0, 0, 5], 0.1, K.Z_UP), u0));
  const r = K.norm3(K.cross3(f0, u0)), g = K.followUp(u0, f0, f0, r, 0.1, K.Z_UP);   // 90 degrees off: a tenth of a radian toward it
  assert.ok(Math.abs(ang(g, u0) - 0.1) < 1e-9 && ang(g, r) < ang(u0, r));
  // the look rises through its reference, straight up: projected afresh the up flips 180 degrees in one frame; followUp
  // turns at most cap each frame
  let up = null, prev = null; const ref = [0, 0, 1], cap = K.ROLL_MAX / 60;
  for (let i = 0; i <= 60; i++) { const look = dirOf(0, deg(80 + i * 0.4)), n = K.followUp(up, prev, look, ref, cap, K.Z_UP);
    if (up) assert.ok(ang(K.norm3(K.carry(up, prev, look)), n) <= cap + 1e-9, `turned ${ang(K.carry(up, prev, look), n)} at ${i}`);
    up = n; prev = look; }
  // no reference off the look and no up before: the axis's up off the look
  assert.ok(near(K.followUp(null, null, [1, 0, 0], [1, 0, 0], 0.1, K.Z_UP), [0, 0, 1]));
});

test('camera kit holdEye: the heading round the subject at most TURN_MAX level and AZ_STEEP steep, the elevation at most EL_MAX; 60 and 120 Hz take the same steps', () => {
  // the eye's wanted offset swings half round its subject in one frame, level, then steep
  for (const [el, rate] of [[0.2, K.TURN_MAX], [deg(70), K.AZ_STEEP]]) {
    let H = K.holdEye(null, K.mul3(dirOf(0, el), 3), 1 / 60, K.Z_UP); const a0 = H.state.az;
    for (let i = 1; i <= 30; i++) { const n = K.holdEye(H.state, K.mul3(dirOf(3, el), 3), 1 / 60, K.Z_UP);
      assert.ok(Math.abs(n.state.az - H.state.az) <= rate / 60 + 1e-9, `turned ${n.state.az - H.state.az}`); H = n; }
    assert.ok(Math.abs(H.state.az - a0 - rate / 2) < 1e-9, 'at its rate for half a second');
    assert.ok(Math.abs(Math.hypot(...H.o) - 3) < 1e-12, 'its distance kept');
  }
  let H = K.holdEye(null, K.mul3(dirOf(0, 0), 2), 1 / 60, K.Z_UP);
  for (let i = 0; i < 10; i++) { const n = K.holdEye(H.state, K.mul3(dirOf(0, deg(40)), 2), 1 / 60, K.Z_UP); assert.ok(n.state.el - H.state.el <= K.EL_MAX / 60 + 1e-12); H = n; }
  // a wanted heading turning faster than TURN_MAX, stepped at 60 and at 120 Hz: the same eye at the same moments (the
  // grid carries the raw heading linearly across a frame, so a target that turns steadily gives the same steps)
  const path = t => K.mul3(dirOf(4 * t, 0.3 * t), 2 + t);
  const run = hz => { const o = []; let S = null; for (let i = 0; i <= 2 * hz; i++) { const h = K.holdEye(S, path(i / hz), 1 / hz, K.Z_UP); S = h.state; o.push(h.o); } return o; };
  const a = run(60), b = run(120); let worst = 0;
  for (let i = 0; i < a.length; i++) worst = Math.max(worst, K.dist3(a[i], b[2 * i]));
  assert.ok(worst < 1e-9, `60 and 120 Hz ${worst} apart`);
  assert.equal(K.holdEye(null, [0, 0, 0], 1 / 60, K.Z_UP), null, 'no length: no heading');
  assert.equal(K.holdEye(null, [0, 0, 3], 1 / 60, K.Z_UP), null, 'straight up: no heading');
});

test('camera kit capAim and keepInView: within the angle, eased in; a point brought to the edge of its share of the view', () => {
  const eye = [0, 0, 0], at = [0, 0, 2], half = deg(24);
  assert.deepEqual(K.keepInView(eye, at, [0, 0.2, 1], half), at);
  const a2 = K.keepInView(eye, at, [0, 1, 0.2], half);
  assert.ok(Math.abs(ang(K.norm3(a2), K.norm3([0, 1, 0.2])) - half) < 1e-6 && Math.abs(Math.hypot(...a2) - 2) < 1e-9);
  assert.deepEqual(K.capAim(eye, at, [0, 0.05, 3], deg(12)), at);
  let prev = 0;
  for (let k = 0.01; k < 3; k += 0.01) { const c = K.capAim(eye, at, [0, Math.sin(k), Math.cos(k)], deg(12)), off = ang(K.norm3(c), [0, Math.sin(k), Math.cos(k)]);
    assert.ok(off <= deg(12) + 1e-9 && off >= prev - 1e-9, `${k}: ${off}`); assert.ok(Math.abs(Math.hypot(...c) - 2) < 1e-9); prev = off; }
  const c3 = K.capAim(eye, at, [0, 0, -3], deg(12)); assert.ok(c3.every(Number.isFinite) && K.dist3(c3, [0, 0, -2]) < 1e-9);
});

test('camera kit follow and jumpLag: exact for a straight-moving target; a jump inside a frame cut at its moment, at 60 and 120 Hz alike', () => {
  // two half steps along the same line give one whole step
  const x = [1, 2, 3], y0 = [0, 0, 0], y1 = [2, -1, 4], ym = K.lerp3(y0, y1, 0.5);
  assert.ok(near(K.follow(K.follow(x, y0, ym, 0.13, 0.01), ym, y1, 0.13, 0.01), K.follow(x, y0, y1, 0.13, 0.02), 1e-12));
  assert.deepEqual(K.follow(x, y0, y1, 0.13, 0), x.map((v, i) => y1[i] + (v - y0[i]) - (y1[i] - y0[i])), 'no time: no move');
  // a target that moves slowly and jumps 3 units at beat 1.03: lagged at each rate with the jump cut, the lags agree
  const raw = b => [0.2 * b + (b >= 1.03 ? 3 : 0), 0, 0];
  const run = hz => { const out = []; let L = null, P = null; const dt = 1 / hz;
    for (let i = 0; i <= 2 * hz; i++) { const b = i * 2 / hz, r = raw(b);
      if (!P) L = r; else L = K.jumpLag(L, P, { b, y: r, r }, dt, 0.13, raw) || K.follow(L, P.y, r, 0.13, dt);
      P = { b, y: r, r }; out.push(L); }
    return out; };
  const a = run(60), b = run(120); let worst = 0;
  for (let i = 0; i < a.length; i++) worst = Math.max(worst, K.dist3(a[i], b[2 * i]));
  assert.ok(worst < 1e-3, `60 and 120 Hz lags ${worst} apart`);
  // without the cut each rate smears the jump over its own frame
  const plain = hz => { const out = []; let L = null, y = null; for (let i = 0; i <= 2 * hz; i++) { const r = raw(i * 2 / hz); L = L ? K.follow(L, y, r, 0.13, 1 / hz) : r; y = r; out.push(L); } return out; };
  const pa = plain(60), pb = plain(120); let pw = 0; for (let i = 0; i < pa.length; i++) pw = Math.max(pw, K.dist3(pa[i], pb[2 * i]));
  assert.ok(pw > 10 * worst, `the cut helps: ${pw} without it`);
  // a frame with no jump, or a slow one, is the scene's own lag: null
  assert.equal(K.jumpLag([0, 0, 0], { b: 0, y: [0, 0, 0], r: [0, 0, 0] }, { b: 0.03, y: [0.1, 0, 0], r: [0.1, 0, 0] }, 1 / 60, 0.13, raw), null);
  assert.equal(K.jumpLag([0, 0, 0], { b: 0, y: [0, 0, 0], r: [0, 0, 0] }, { b: 0.03, y: [1, 0, 0], r: [1, 0, 0] }, 1 / 60, 0.13, bb => [bb / 0.03, 0, 0]), null, 'a fast straight move is no jump');
});

test('camera kit shake: one hit, one shake that dies away; nothing before the hit or after its length', () => {
  assert.equal(K.shake(-0.01, 1), 0); assert.equal(K.shake(0.6, 1), 0); assert.equal(K.shake(0, 1), 0);
  let peak = 0; for (let t = 0; t < 0.6; t += 0.001) peak = Math.max(peak, Math.abs(K.shake(t, 0.5)));
  assert.ok(peak > 0.3 && peak <= 0.5); assert.ok(Math.abs(K.shake(0.5, 0.5)) < 0.5 * Math.exp(-5));
  assert.equal(K.shake(0.123, 0.4), 0.4 * Math.exp(-0.123 * 10) * Math.sin(0.123 * 60), "42's own arithmetic");
});

test('camera checks: each rule finds the first frame that breaks it and names it; the clean case passes', () => {
  const lvl = (az, el = 0, t = 0) => ({ t, look: dirOf(az, el), up: K.norm3(K.sub3([0, 0, 1], K.mul3(dirOf(az, el), Math.sin(el)))) });
  const frames = Array.from({ length: 60 }, (_, i) => lvl(i * 0.01, 0.1, i));
  assert.equal(CC.steeperThan(frames, deg(60), K.Z_UP), null); assert.equal(CC.tiltedPast(frames, deg(1), K.Z_UP), null);
  assert.throws(() => CC.steeperThan(frames, deg(60)), TypeError, 'no axis: no default'); assert.throws(() => CC.tiltedPast(frames, deg(1)), TypeError);
  // a level up twists about a panning look by the pan x sin(pitch): 0.01 x sin 0.1 a frame
  assert.equal(CC.lookFasterThan(frames, 0.0101), null); assert.equal(CC.upFasterThan(frames, 0.0011), null); assert.equal(CC.upFasterThan(frames, 0.0009).i, 1);
  assert.equal(CC.jerks(frames), 0);
  const steep = frames.map((f, i) => (i === 33 ? lvl(0.33, deg(70), 33) : f));
  const s = CC.steeperThan(steep, deg(60), K.Z_UP); assert.equal(s.i, 33); assert.ok(Math.abs(s.value - deg(70)) < 1e-9);
  const rolled = frames.map((f, i) => (i >= 20 ? { ...f, up: K.norm3(K.add3(f.up, K.mul3(K.cross3(f.look, f.up), 0.5))) } : f));
  assert.equal(CC.tiltedPast(rolled, deg(10), K.Z_UP).i, 20); assert.equal(CC.tiltedPast(rolled, deg(10), K.Z_UP, f => f.t > 40).i, 41, 'only the frames kept');
  assert.equal(CC.upFasterThan(rolled, deg(5)).i, 20);
  assert.equal(CC.upFasterThan(rolled.map((f, i) => (i === 20 ? { ...f, jumped: true } : f)), deg(5)), null, 'a jump is not a turn');
  const snap = frames.map((f, i) => (i >= 10 ? lvl(i * 0.01 + 0.5, 0.1, i) : f));
  assert.equal(CC.lookFasterThan(snap, 0.02).i, 10); assert.ok(CC.jerks(snap) >= 1);
  // two rates: the frames paired, the worst angles apart and where
  const fast = Array.from({ length: 119 }, (_, i) => lvl(i * 0.005, 0.1, i / 2)), r = CC.apart(frames, fast);
  assert.ok(r.look < 1e-7 && r.up < 1e-7 && r.dt === 0, `${r.look} ${r.up}`);   // acos near 1 resolves to about 1e-8
  const off = CC.apart(frames, fast.map((f, i) => (i === 40 ? lvl(0.3, 0.1, 20) : f))); assert.ok(Math.abs(off.look - ang(frames[20].look, dirOf(0.3, 0.1))) < 1e-12 && off.at === 20, `${off.look} at ${off.at}`);
  // a NaN is a jerk, and a point seen through a NaN view is out of it (review 2 of #625)
  assert.equal(CC.jerks(frames.map((f, i) => (i === 30 ? { ...f, look: [NaN, 0, 0] } : f))), 3);
  { const cam0 = { eye: [0, 0, 0], look: [1, 0, 0], up: [0, 0, 1], fov: NaN }; assert.equal(CC.outOfView([cam0, { ...cam0, up: [NaN, 0, 1], fov: 60 }], () => [1, 0, 0.1]), 2); }
  // a NaN in either run is reported, not read as 0 apart, and stays the worst whatever follows (review 1 of #625)
  const bad = CC.apart(frames, fast.map((f, i) => (i === 20 ? { ...f, look: [NaN, 0, 0], up: [NaN, 0, 0] } : f)));
  assert.ok(Number.isNaN(bad.look) && Number.isNaN(bad.up) && bad.at === 10, `${bad.look} ${bad.up} at ${bad.at}`);
  // a point in view, at the view's edge, outside it, behind
  const cam = { eye: [0, 0, 0], look: [1, 0, 0], up: [0, 0, 1], fov: 60 }, t30 = Math.tan(deg(30));
  assert.equal(CC.viewPlace(cam, [1, 0, 0]), 0); assert.ok(Math.abs(CC.viewPlace(cam, [1, 0, t30]) - 1) < 1e-12);
  assert.ok(Math.abs(CC.viewPlace(cam, [1, t30 * 16 / 9, 0]) - 1) < 1e-12); assert.equal(CC.viewPlace(cam, [-1, 0, 0]), 9);
  assert.equal(CC.outOfView([cam, cam, { ...cam, look: [0, 1, 0] }], () => [1, 0, 0.1]), 1);
});
