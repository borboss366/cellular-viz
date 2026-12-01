// 32 · Crab Walk: the maths, apart from the drawing (node runs this file; qa/runner/test/crabwalk32.test.mjs checks
// it). Brief: docs/CELLULAR_VIZ_BRIEF_CRAB_WALK.md. The crowd, the walk, the claws' timing and the knobs' meaning live
// here; nothing here reads a clock or an unseeded random source: every value comes from the seed, the beat or the
// arguments.
//
// ---------------------------------------------------------------- THE INTERFACE (agreed by the head, 1 Dec)
// The shader (32-crab-walk.mjs) draws what pack() gives it and computes none of it. Changing this block needs the
// head: the maths, the shader and the host are built against it in parallel.
//
//   crowdCreate(seed)              → W, the world: all CROWD.MAX crabs made once from the seed (row, x0, size, shape,
//                                    hueOff, phase, dir); the crowd knob shows the first n of them in a fixed order
//                                    that keeps every row filled at the lowest crowd.
//   worldStep(W, inp, knobs, trig) → advances W to inp.t; returns W.metrics.
//       inp   = { t, dt, beats, bpb, bpm, w, gain, energy, kicks }
//               t, dt in s; beats (float, the clock's); w the beat weight (0 no beat … 1 a beat to trust);
//               gain the beat gain (clock.beatGain, 0 … 3); energy as audio-in gives it (kick, bass, highs, level);
//               kicks: the host's 'kick' lane this frame, ages in s (the music's own kicks, for no-beat mode)
//       knobs = { beat, speed, crowd, colour }, each 0 … 1 (the knobs' meaning is in this file)
//       trig  = { turn, wave }, true on the frame a button is pressed
//   pack(W, out)                   → n, the crabs to draw; out (Float32Array, CROWD.MAX * CRAB_FLOATS) holds them
//                                    far row first (draw order), CRAB_FLOATS floats each, laid out as LAYOUT.
//   W.metrics                      → numbers for the HUD and the box's qa (METRICS names them).
//
// One crab, CRAB_FLOATS = 16 floats, four vec4 attributes:
//   a0  x      centre, 0 … 1 of the frame's width (wraps: a crab leaving one edge is drawn at the other too)
//       y      body centre, 0 … 1 of the frame's height, 0 at the top (far rows high, near rows low)
//       size   body width in pixels at 540 lines (about 40 far … 120 near; the shader scales by height / 540)
//       dir    walking direction, −1 left … +1 right; passes through 0 while the crab turns round
//   a1  leg    step phase 0 … 1: legs pair A swing in 0 … 0.5, pair B in 0.5 … 1, the other pair planted
//       bounce body lift in body widths, 0 … 0.08 (the bass, and the step)
//       eye    eye-stalk lean −1 … +1 (toward the walk, with the bob)
//       light  the crab's light, 0 … 1 (far rows dim)
//   a2  clawL  left claw opening, 0 shut … 1 wide (shut exactly at the beat it snaps on)
//       clawR  right claw, the same
//       sparkL spark at the left claw tip, 0 … 1 (1 at the snap, 0 a quarter beat later)
//       sparkR the same, right
//   a3  hue    0 … 1 along the shell palette (coral → hot pink → amber), the crowd's hue plus the crab's offset
//       shape  0 … 1, the crab's own shell shape (seeded, fixed for the crab)
//       raise  0 … 1, both claws raised (a crab that stops and looks; the wave)
//       glint  0 … 1, the highs along the shell's rim
export const CRAB_FLOATS = 16;
export const LAYOUT = Object.freeze({
  X: 0, Y: 1, SIZE: 2, DIR: 3,
  LEG: 4, BOUNCE: 5, EYE: 6, LIGHT: 7,
  CLAW_L: 8, CLAW_R: 9, SPARK_L: 10, SPARK_R: 11,
  HUE: 12, SHAPE: 13, RAISE: 14, GLINT: 15,
});
export const CROWD = Object.freeze({ MIN: 12, MAX: 80, ROWS: 5 });
export const PALETTE = Object.freeze({
  SAND: '#05070f', SHELLS: ['#ff5a4d', '#ff4fa3', '#ffb347'], RIM: '#3fe0ff', SPARK: '#f4fbff',
});
// W.metrics, by name (the host's qa exposes these; the maths fills every one each step)
export const METRICS = Object.freeze(['crabs', 'rows', 'snapping', 'share', 'sparks', 'stopped', 'turning', 'wave',
  'division', 'hue', 'w', 'gain', 'section']);
// ---------------------------------------------------------------- end of the interface
