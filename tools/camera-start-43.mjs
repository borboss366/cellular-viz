// 43's camera at the host's uneven start (#622 stage 3): how far its camera's beats fall behind the clock's, and what
// that does to its orbit. The host's clock stands still for its first frames and then steps (the feed below is
// qa/runner/test/camera48.test.mjs's, the start #622 found for 48), then runs at 120 bpm. 43 calls the camera kit's
// cameraClock with no pull and no tempo, so whatever the start puts between the two stays for good, as 48's did before
// its pull. This prints the gap, and the heading round the shape it costs at each camera knob (43's orbit turns by the
// camera's beats: orbitOf(knob) turns in 8 bars), and in the phase of its distance's breathing (sin(pi x beats / 8), a
// 16-beat cycle, on the camera's beats too, as its elevation's noise). The morphs land on the clock's beats. A fact
// for the user, not a gate: nothing here changes 43.
// It drives the kit's cameraClock itself, not 43's stepper (which does not report its camera's beats), with 43's call
// copied: the beats floored at 0, dt from t (1/60 on a first frame, at most 0.1), no options. If 43's call changes, this
// copy must follow it.
//
//   node tools/camera-start-43.mjs
import { cameraClock } from '../experiments/host/camera-kit.js';
import * as M from '../experiments/43-shape-shifter-three-math.mjs';

const FEED = [[0.055, -0.027], [0.138, 0], [0.221, 0], [0.505, 0.312]], HZ = 60, BPS = 2, SECS = 60;

// the clock as 43's step feeds it: beats floored at 0, dt from t (1/60 on the first frame, at most 0.1)
function gapAfter(feed) {
  let clk = null, lastT = null, b = 0, t = 0;
  const step = (tt, bb) => { const dt = lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, tt - lastT)); lastT = tt; clk = cameraClock(clk, Math.max(0, bb), dt); };
  for (const [tt, bb] of feed) { step(tt, bb); t = tt; b = bb; }
  const at = {};
  for (let f = 1; f <= SECS * HZ; f++) { step(t + f / HZ, b + f * BPS / HZ); if (f % (HZ * 10) === 0) at[f / HZ] = (b + f * BPS / HZ) - clk.cb; }
  return at;
}

const uneven = gapAfter(FEED), steady = gapAfter([[0, 0]]);
console.log('the clock\'s beats less the camera\'s, by seconds after the start (120 bpm):');
console.log(`  steady from its first frame: ${Object.entries(steady).map(([s, g]) => `${s} s ${g.toFixed(3)}`).join(', ')}`);
console.log(`  the host's uneven start:     ${Object.entries(uneven).map(([s, g]) => `${s} s ${g.toFixed(3)}`).join(', ')}`);
const g = uneven[SECS];
for (const knob of [0, 0.5, 1]) {
  const perBeat = M.orbitOf(knob) * 2 * Math.PI / 32;
  console.log(`  camera ${knob}: the orbit ${(g * perBeat * 180 / Math.PI).toFixed(1)} deg behind where the clock's beats would put it (${(M.orbitOf(knob)).toFixed(2)} turns in 8 bars)`);
}
console.log(`  the distance's breathing (a 16-beat cycle): ${(g / 16 * 360).toFixed(0)} deg of its phase behind the clock's bars`);
