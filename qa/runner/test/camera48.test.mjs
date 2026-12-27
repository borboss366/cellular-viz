// 48 Carousel Cake's camera on the camera kit (#622 stage 2, docs/CELLULAR_VIZ_BRIEF_CAMERA_KIT.md): it runs on
// cameraClock's beats with its own turn, so a jump of the beat clock moves nothing by itself; the tiers, candles and
// kicks stay on the beat clock. Before, 48's step called a frame a jump only when its beats went back or on more than 4,
// so a phase fix of up to 4 beats forward moved the eye (0.04 to 0.87 units in one frame, against a steady step of
// 0.005 to 0.015), and its sway read the clock's beat directly.
// On a steady clock the path is today's: tools/camera48-steady.mjs compares it with main's maths frame by frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../../experiments/48-carousel-cake-math.mjs';
import { Y_UP, TURN_MAX, ROLL_MAX, PITCH_MAX, PULL, PULL_MAX } from '../../../experiments/host/camera-kit.js';
import * as CC from '../lib/camera-checks.mjs';

const BPM = 120;
const norm = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
// A run of 48's stepper at hz frames a second, a kick on each beat; the clock jumps by jump beats at the first frame at
// or past beat jumpAt (of the steady clock). -> frames as camera-checks.mjs takes them, with the eye and the stepper's own
function run({ hz = 60, beats = 96, jumpAt = null, jump = 0, ctl = {}, seed = 1 } = {}) {
  const st = M.createStepper(); st.reset(seed);
  const out = [], n = Math.round(beats * 60 / BPM * hz);
  let off = 0;
  for (let f = 0; f <= n; f++) {
    const t = f / hz, b0 = t * BPM / 60, p0 = (f - 1) / hz * BPM / 60;
    if (jumpAt !== null && f > 0 && b0 >= jumpAt && p0 < jumpAt) off += jump;
    const k = f > 0 && Math.floor(b0) > Math.floor(p0) ? [0] : [];
    const F = st.step({ t, beats: b0 + off, bpm: BPM, now: t * 1000, kicks: k, beatWeight: 1, energy: { kick: 0, level: 0.5, bands: {} }, controls: { beatGain: 1, ...ctl } });
    const eye = M.eyeOf(F.cam), look = norm([-eye[0], F.cam[3] - eye[1], -eye[2]]);
    // the up three's lookAt makes from y: y taken off the look
    const up = norm([-look[0] * look[1], 1 - look[1] * look[1], -look[2] * look[1]]);
    const crown = F.S.tiers[M.CROWN_TIER];
    // jumped false: for 48 the rate rules hold on a jump's frame too (camera-checks skips a frame marked jumped)
    out.push({ t, b: b0, eye, look, up, fov: M.FOV, jumped: false, clockJumped: F.camera.jump, camBeats: F.camera.beats, clock: b0 + off, crownTop: [0, crown.y + M.TIERS[M.CROWN_TIER].h * crown.sy, 0] });
  }
  return out;
}
const steps = fr => fr.map((f, i) => (i ? Math.hypot(f.eye[0] - fr[i - 1].eye[0], f.eye[1] - fr[i - 1].eye[1], f.eye[2] - fr[i - 1].eye[2]) : 0));
const JUMPS = [0.5, 2, -1, 16];
// one place in each act of the 16-bar cycle (carousel, levitate, waltz, crown)
const PLACES = [12.3, 20.3, 30.7, 47.9, 62.2];

test('48 camera (#622): jumps of +0.5, +2, -1 and +16 beats do not make the eye jump, and it runs on smoothly after', () => {
  const steady = run({ beats: 80 }), sSteady = steps(steady), worstSteady = Math.max(...sSteady);
  for (const at of PLACES) for (const jump of JUMPS) {
    const fr = run({ beats: 80, jumpAt: at, jump }), s = steps(fr), i = fr.findIndex(f => f.b >= at);
    assert.ok(fr[i].clockJumped, `beat ${at}, jump ${jump}: the camera's clock saw the jump`);
    assert.ok(Math.abs(fr[i].clock - fr[i - 1].clock - (fr[i].b - fr[i - 1].b) - jump) < 1e-9, 'the clock jumped');
    const before = Math.max(...s.slice(i - 60, i));
    assert.ok(s[i] <= 1.25 * before + 1e-4, `beat ${at}, jump ${jump}: the eye stepped ${s[i].toFixed(4)} at the jump (steady ${before.toFixed(4)})`);
    // after it the pull runs the camera at most PULL_MAX off the tempo (and the lift eases onto the tiers')
    const after = Math.max(...s.slice(i + 1, i + 180));
    assert.ok(after <= (1 + PULL_MAX) * 1.25 * worstSteady, `beat ${at}, jump ${jump}: the eye's largest step in the 3 s after is ${after.toFixed(4)} (steady at most ${worstSteady.toFixed(4)})`);
  }
});

test('48 camera (#622): the pull spreads a jump over seconds and ends exactly on the clock\'s beats', () => {
  for (const jump of JUMPS) {
    const fr = run({ beats: 120, jumpAt: 40.1, jump }), i = fr.findIndex(f => f.b >= 40.1);
    const gap = f => f.clock - f.camBeats;
    assert.ok(Math.abs(gap(fr[i]) - jump) < 0.01, `jump ${jump}: the camera did not take it (gap ${gap(fr[i])})`);
    // the camera's beats each frame: never backward, at most PULL_MAX off the tempo (2 beats a second, a frame 1/30)
    for (let k = i + 1; k < fr.length; k++) {
      const d = fr[k].camBeats - fr[k - 1].camBeats;
      assert.ok(d > 0 && Math.abs(d - 1 / 30) <= PULL_MAX / 30 + 1e-9, `jump ${jump}: the camera moved ${d} beats in a frame at ${fr[k].b.toFixed(2)}`);
    }
    // spread: after one second most of the gap is still there; within a hundredth of a beat after 8 s (16 beats: 22 s);
    // 0, exactly, after 14 s (16 beats: 28 s; the run goes on 40 s after the jump)
    const at1 = fr[i + 60], near = fr.findIndex((f, k) => k > i && fr.slice(k).every(x => Math.abs(gap(x)) < 0.01)), k0 = fr.findIndex((f, k) => k > i && gap(f) === 0);
    const [nearMax, exactMax] = Math.abs(jump) > 4 ? [22, 28] : [8, 14];
    assert.ok(Math.abs(gap(at1)) > 0.5 * Math.abs(jump), `jump ${jump}: ${gap(at1)} left of it after 1 s: not spread over seconds`);
    assert.ok(near > 0 && fr[near].t - fr[i].t < nearMax, `jump ${jump}: within 0.01 beat ${near > 0 ? (fr[near].t - fr[i].t).toFixed(1) + ' s' : 'never'} after`);
    assert.ok(k0 > 0 && fr[k0].t - fr[i].t < exactMax, `jump ${jump}: back on the beats ${k0 > 0 ? (fr[k0].t - fr[i].t).toFixed(1) + ' s' : 'never'} after`);
    assert.ok(fr.slice(k0).every(f => f.camBeats === f.clock), `jump ${jump}: exactly on the beats from then on`);
  }
  // the host's clock standing still for its first frames (#622: it left the camera 2.9 beats behind for good)
  const st = M.createStepper(); st.reset(1); let F;
  const feed = [[0.055, -0.027], [0.138, 0], [0.221, 0], [0.505, 0.312]];
  for (const [t, beats] of feed) F = st.step({ t, beats, bpm: BPM, kicks: [], beatWeight: 1, controls: {} });
  // 48 takes its camera's first tempo from the host's once the clock moves: at most 0.18 beat off, within 0.01 from
  // 4 s, exactly on the beats after 13 s (0.312 + f / 30 as fed); a guessed tempo left it 1.2 beats off, within 0.01
  // only after 12 s
  let worst = 0, late = 0;
  for (let f = 1; f <= 60 * 16; f++) { const t = 0.505 + f / 60, b = 0.312 + f / 30; F = st.step({ t, beats: b, bpm: BPM, kicks: [], beatWeight: 1, controls: {} });
    const g = Math.abs(b - F.camera.beats); worst = Math.max(worst, g); if (f >= 60 * 4) late = Math.max(late, g); }
  assert.ok(worst < 0.18 && late < 0.01, `after an uneven start the camera was up to ${worst} beats off, ${late} after 4 s`);
  assert.equal(F.camera.beats, 0.312 + 960 / 30, 'after an uneven start the camera is on the clock\'s beats, exactly');
  assert.equal(PULL, 1, 'the time constant the pull is said to take');
});

test('48 camera (#622, review 1 of #660): a clock paused from the start keeps the camera still; a second jump mid-pull does not stall the pull', () => {
  // paused: beats 0 every frame for 10 s while time runs (on main the camera stood still; the host's tempo is not taken
  // until the clock moves)
  const st = M.createStepper(); st.reset(1); let F, eye0 = null, most = 0;
  for (let f = 0; f <= 600; f++) { F = st.step({ t: f / 60, beats: 0, bpm: BPM, kicks: [], beatWeight: 1, controls: {} });
    const e = M.eyeOf(F.cam); if (!eye0) eye0 = e; most = Math.max(most, Math.hypot(e[0] - eye0[0], e[1] - eye0[1], e[2] - eye0[2])); }
  assert.equal(most, 0, `the camera moved ${most} on a clock paused from the start`);
  assert.equal(F.camera.beats, 0);
  // +16 at beat 40.1, +2 at 46.1 while the pull is at its cap: the camera's beats a frame never dip back toward the
  // tempo on the second jump's frame
  const st2 = M.createStepper(); st2.reset(1);
  const n = Math.round(120 / 2 * 60), d = [];
  let prevC = null;
  for (let f = 0; f <= n; f++) { const t = f / 60, b0 = 2 * t; const off = (b0 >= 40.1 ? 16 : 0) + (b0 >= 46.1 ? 2 : 0);
    const G = st2.step({ t, beats: b0 + off, bpm: BPM, kicks: [], beatWeight: 1, controls: {} }); if (prevC !== null) d.push([b0, G.camera.beats - prevC, G.camera.jump]); prevC = G.camera.beats; }
  const k = d.findIndex(x => x[0] >= 46.1 && x[2]);
  assert.ok(k > 0, 'the second jump was seen');
  assert.ok(Math.abs(d[k][1] - d[k - 1][1]) < 0.002 && Math.abs(d[k + 1][1] - d[k][1]) < 0.002, `the camera's beats a frame at the second jump: ${d[k - 1][1]}, ${d[k][1]}, ${d[k + 1][1]}`);
});

test('48 camera (#622): its beats are the clock\'s on a steady clock, and the turn holds at none of them', () => {
  for (const hz of [60, 120]) {
    const fr = run({ hz, beats: 512 });
    assert.ok(fr.every(f => f.camBeats === f.clock), `${hz} Hz: the camera's beats are the clock's, exactly`);
    assert.ok(!fr.some(f => f.clockJumped), `${hz} Hz: no jump on a steady clock`);
  }
});

test('48 camera (#622): 60 and 120 Hz give the same look and up, with and without jumps', () => {
  // the jump at beat 40.1 lands on a frame of both rates (t = 20.05 s)
  for (const jump of [0, ...JUMPS]) {
    const a = run({ hz: 60, beats: 128, jumpAt: 40.1, jump }), b = run({ hz: 120, beats: 128, jumpAt: 40.1, jump }), d = CC.apart(a, b);
    assert.equal(d.dt, 0, 'the runs are paired');
    assert.ok(d.look < 1e-3 && d.up < 1e-3, `jump ${jump}: 60 and 120 Hz ${d.look} rad apart in the look, ${d.up} in the up (worst at ${d.at})`);
  }
});

test('48 camera (#622): camera-checks.mjs on every frame: level, never steep, no faster than the limits, no jerks, the cake in view', () => {
  for (const ctl of [{}, { lift: 0, spin: 0 }, { lift: 1, spin: 1 }, { lift: 1, spin: 0 }]) for (const jump of [0, ...JUMPS]) {
    const fr = run({ beats: 256, jumpAt: 100.3, jump, ctl }), name = `${JSON.stringify(ctl)} jump ${jump}`;
    assert.equal(CC.steeperThan(fr, PITCH_MAX, Y_UP), null, `${name}: steeper than PITCH_MAX`);
    assert.equal(CC.tiltedPast(fr, 1e-6, Y_UP), null, `${name}: the horizon tilted`);
    assert.equal(CC.lookFasterThan(fr, TURN_MAX / 60), null, `${name}: the look turned faster than TURN_MAX`);
    assert.equal(CC.upFasterThan(fr, ROLL_MAX / 60), null, `${name}: the up turned faster than ROLL_MAX`);
    assert.equal(CC.jerks(fr), 0, `${name}: jerks in the look`);
    assert.equal(CC.outOfView(fr, () => [0, 0, 0]), 0, `${name}: the stand's foot out of view`);
    assert.equal(CC.outOfView(fr, f => f.crownTop), 0, `${name}: the crown's top out of view`);
  }
});
