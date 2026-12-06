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
//       knobs = { beat, speed, crowd, colour }, each 0 … 1 (the knobs' meaning is in this file);
//               knobs.twerk (added 3 Dec): the twerk's rate, 0 … 2, default 1 (the host's DETAIL 'twerk'). 1 = the
//               brief's rate (about one crab starts every two bars at the middle crowd); 0 = no twerk at all, and
//               then every float a crab gets is the same as before the twerk existed (no RAISE < 0)
//       trig  = { turn, wave, everybody }, true on the frame a button is pressed ('everybody', added 3 Dec: one bar
//               in which a third of the crowd turns and shakes together)
//   pack(W, out)                   → n, the crabs to draw; out (Float32Array, CROWD.MAX * CRAB_FLOATS) holds them
//                                    far row first (draw order), CRAB_FLOATS floats each, laid out as LAYOUT.
//   W.metrics                      → numbers for the HUD and the box's qa (METRICS names them).
//
// One crab, CRAB_FLOATS = 16 floats, four vec4 attributes (unchanged by the twerk: the head, 7 Dec, so that with the
// twerk's rate at 0 the GL calls are identical to before it, as the brief asks; the 3 Dec draft's fifth vec4 is gone):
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
//   The twerk (brief, "The twerk") rides in the same floats. A crab is twerking while RAISE < 0; then
//       RAISE   = −twBack, twBack 0 … 1: how far it has turned its back to the room (0 facing the room, 1 facing
//                 away; a crab at twBack exactly 0 is not twerking and has RAISE ≥ 0). The card turn: the shader
//                 squeezes the crab's width by |cos(π·twBack)| (with a floor so it never vanishes) and draws the FRONT
//                 for twBack < 0.5 and the BACK (no eyes, no claws, the back of the shell with its own marking, the legs
//                 bent wide) for twBack ≥ 0.5. The maths runs 0 → 1 over a quarter beat (TWERK.TURN_BEATS) and back the
//                 same way; twBack ≥ 0.5 for exactly the twerk's 2 or 4 beats
//       SPARK_L = twDrop 0 … 1, the rear's bounce: 0 up (rest), 1 at the lowest point. Exactly 1 at each beat and half
//                 beat of the shake (within a frame), back to 0 between them; 0 outside the shake (also in the turns)
//       EYE     = twTip −1 … +1, the shell's tip: left (−) on one bounce, right (+) on the next, sized with twDrop
//       SPARK_R = twBody 0 … 1, the body's follow-through: twDrop a little late (TWERK.LAG_BEATS), never above it at
//                 its peak
//   and the slots' own meanings are off: a twerking crab has no sparks (a crab that shakes does not clack), its eyes
//   are not drawn, CLAW_L/R stay at rest (the front view during the first and last half of the card turn shows
//   claws at rest, eyes level). The maths holds X, LEG and DIR still while it twerks (its feet stay where they are; it
//   walks on in its old direction after). "The neighbours notice" uses RAISE > 0 as before. BOUNCE keeps its meaning.
//   With the twerk's rate at 0 no crab ever has RAISE < 0: every float is what it was before the twerk existed.
//   The shader owns the sizes: how far twDrop lowers the rear, twTip tips it and twBody moves the body, in body
//   widths, with the feet fixed (only hips, knees and the body move), capped so the crab stays inside its quad's box.
export const CRAB_FLOATS = 16;
export const LAYOUT = Object.freeze({
  X: 0, Y: 1, SIZE: 2, DIR: 3,
  LEG: 4, BOUNCE: 5, EYE: 6, LIGHT: 7,
  CLAW_L: 8, CLAW_R: 9, SPARK_L: 10, SPARK_R: 11,
  HUE: 12, SHAPE: 13, RAISE: 14, GLINT: 15,
});
// where the twerk's four numbers ride (see above); the shader decodes them when RAISE < 0
export const TW_SLOT = Object.freeze({ BACK: LAYOUT.RAISE, DROP: LAYOUT.SPARK_L, TIP: LAYOUT.EYE, BODY: LAYOUT.SPARK_R });
export const CROWD = Object.freeze({ MIN: 12, MAX: 80, ROWS: 5 });
export const PALETTE = Object.freeze({
  SAND: '#05070f', SHELLS: ['#ff5a4d', '#ff4fa3', '#ffb347'], RIM: '#3fe0ff', SPARK: '#f4fbff',
});
// W.metrics, by name (the host's qa exposes these; the maths fills every one each step)
export const METRICS = Object.freeze(['crabs', 'rows', 'snapping', 'share', 'sparks', 'stopped', 'turning', 'wave',
  'division', 'hue', 'w', 'gain', 'section', 'twerking', 'twerkStarts', 'everybody']);
// twerking: shown crabs with twBack > 0 now; twerkStarts: twerks started so far; everybody: 1 during the button's bar
// The twerk's timing (the brief; the maths fills in the rest, the drawing relies on these): a twerk starts on a bar
// line B0 (a beat number) and lasts L = 2 or 4 beats (seeded); with u = beats − B0: turn away over [0, TURN_BEATS],
// shake over [TURN_BEATS, L], turn back over [L, L + TURN_BEATS], then walk on. At most CAP_SHARE of the shown crabs
// at once (random ones); the button turns EVERYBODY_SHARE of them for one bar
export const TWERK = Object.freeze({ TURN_BEATS: 0.25, LENGTHS: [2, 4], LAG_BEATS: 0.06, CAP_SHARE: 1 / 8, EVERYBODY_SHARE: 1 / 3 });
// ---------------------------------------------------------------- end of the interface

export const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const fin = (x, d) => (Number.isFinite(x) ? x : d);
const frac = x => x - Math.floor(x);
const smooth01 = x => { const u = clamp01(x); return u * u * (3 - 2 * u); };
// wrap a phase difference to (−h, h] for a period of 2h
const wrapTo = (d, h) => d - 2 * h * Math.floor((d + h) / (2 * h));

// every float a crab may hold, [lo, hi] (the test checks each of them every frame; the shader may rely on them)
export const RANGE = Object.freeze({
  X: [0, 1], Y: [0, 1], SIZE: [20, 70], DIR: [-1, 1], LEG: [0, 1], BOUNCE: [0, 0.08], EYE: [-1, 1], LIGHT: [0, 1],
  CLAW_L: [0, 1], CLAW_R: [0, 1], SPARK_L: [0, 1], SPARK_R: [0, 1], HUE: [0, 1], SHAPE: [0, 1], RAISE: [-1, 1], GLINT: [0, 1],   // RAISE < 0: the twerk (−twBack)
});

// ---------------------------------------------------------------- seeded numbers (as 30 and 31)
export function mulberry32(a) {
  let s = a >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const hash3 = (a, b, c) => (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(c | 0, 83492791)) >>> 0;
// one number 0 … 1 from (seed, a, b), with a salt per use so two uses of the same beat do not agree
export const u01 = (seed, salt, a, b = 0) => mulberry32(hash3(seed, a, b) ^ Math.imul(salt, 2654435761))();
// the same number as u01, without making a closure (the twerk's bar-line decisions make nothing per frame)
export function u01n(seed, salt, a, b = 0) {
  let t = ((hash3(seed, a, b) ^ Math.imul(salt, 2654435761)) + 0x6D2B79F5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- the rows: depth
// far row 0 at the top … near row ROWS−1 at the bottom. Sizes grow geometrically (perspective). SIZE is the BODY's
// width; a whole crab with legs and claws is about WHOLE body widths (the shader's crab, the head's ruling 1 Dec), so
// at 960x540 the near crabs are about 120 px whole (the brief) and the far ones about 60 (the brief's 40 whole does
// not read as a crab; the head takes that to the user); each crab within ±SIZE_JITTER of its row's
export const ROW = {
  Y_FAR: 0.14, Y_NEAR: 0.89,   // body centres of the far and near rows, 0 at the top: the rows fill the frame (dark,
                               // never empty) with the near feet and the far raised claws still on screen (FEET, CLAWS_UP)
  FEET: 0.7, CLAWS_UP: 1.1,    // body widths from the body's centre down to the feet, up to raised claw tips (the stills)
  Y_CURVE: 1.15,               // > 1: rows bunch toward the horizon (perspective)
  Y_JITTER: 0.012,             // each crab's own height off its row line (small: rows stay apart in draw order)
  SIZE_FAR: 28, SIZE_NEAR: 57, // body width in px at 540 lines (whole crab about 60 and 120 px)
  WHOLE: 2.1,                  // a whole crab's width in body widths (the shader's drawing)
  SIZE_JITTER: 0.1,            // ± fraction of the row's size
  LIGHT_FAR: 0.45, LIGHT_NEAR: 1, LIGHT_JITTER: 0.08, // far rows dim; each crab a little apart
  HUE_OFF: 0.06,               // ± each crab's hue offset along the palette
};
export const rowT = r => r / Math.max(1, CROWD.ROWS - 1);
export const rowY = r => ROW.Y_FAR + (ROW.Y_NEAR - ROW.Y_FAR) * Math.pow(rowT(r), ROW.Y_CURVE);
export const rowSize = r => ROW.SIZE_FAR * Math.pow(ROW.SIZE_NEAR / ROW.SIZE_FAR, rowT(r));
export const rowLight = r => ROW.LIGHT_FAR + (ROW.LIGHT_NEAR - ROW.LIGHT_FAR) * rowT(r);
// neighbouring rows walk in opposite directions (before any turn)
export const rowSign = r => (r % 2 === 0 ? 1 : -1);

// ---------------------------------------------------------------- the crowd knob
// crowd 0 … 1 → CROWD.MIN … CROWD.MAX crabs shown: the first n of W.crabs. A row's share of the crowd goes as
// 1 / its size (a row of small crabs holds more of them); the order is Sainte-Laguë's, so every prefix is near its
// share and the first CROWD.MIN have every row in them
export const crowdOf = k => Math.round(CROWD.MIN + (CROWD.MAX - CROWD.MIN) * clamp01(k));
export function crowdOrder(max = CROWD.MAX, rows = CROWD.ROWS) {
  const q = Array.from({ length: rows }, (_, r) => 1 / rowSize(r)), qs = q.reduce((a, b) => a + b, 0);
  const cnt = new Array(rows).fill(0), out = [];
  for (let i = 0; i < max; i++) {
    let best = 0, bv = Infinity;
    for (let r = 0; r < rows; r++) { const v = (cnt[r] + 0.5) / (q[r] / qs); if (v < bv) { bv = v; best = r; } }
    out.push(best); cnt[best]++;
  }
  return out;
}
const GOLDEN = 0.6180339887498949;   // the j-th crab of a row at frac(j·φ): any first few of a row stay spread out
const X_JITTER = 0.005;               // ± of the frame's width off that place (small: jitter made clumps)

// ---------------------------------------------------------------- the walk: legs and feet
// One leg cycle = two steps: pair A swings in leg 0 … 0.5 (pair B planted), pair B in 0.5 … 1. The body moves
// STRIDE body widths per cycle in the direction dir, always together with the leg phase (both come from the crab's
// cycle count), so a planted foot stays put on the sand: footWorldPx is constant while its pair is planted
export const LEGS = {
  STRIDE: 2 * 0.24,  // body widths walked per cycle (two steps). The shader plants a foot and slides it back by
                     // STRIDE = 0.24 body widths per half leg cycle (experiments/32-crab-walk.mjs:35, not importable
                     // here), so the body travels twice that per cycle; near crabs walk faster in pixels
  LIFT: 0.12,        // a swinging foot's height at mid-swing, body widths (for the shader: footLift × LIFT × size)
  STEP_BOB: 0.015,   // body lift on each step, body widths
  SILENT_CPS: 0.35,  // cycles per second in silence (a slow walk, 0.7 steps a second)
  PULL: 4,           // per second: how fast a crab's steps fall back onto the beat's divisions (after a knob change)
};
export const DIVISIONS = [1, 2, 4];   // steps per beat: quarter, eighth, sixteenth
export const divisionOf = k => DIVISIONS[Math.min(DIVISIONS.length - 1, Math.floor(clamp01(k) * DIVISIONS.length))];
// the foot of pair (0 A, 1 B) along the walk, in px at 540 lines, from its rest point under the body (the shader's)
export function footShiftPx(leg, dir, size, pair) {
  const D = LEGS.STRIDE * size, u = frac(leg - 0.5 * pair);
  if (u < 0.5) return dir * D * (-0.25 + 0.5 * smooth01(u / 0.5));   // swinging forward
  return -dir * D * (u - 0.75);                                        // planted: the body passes over it
}
export const footLift = (leg, pair) => { const u = frac(leg - 0.5 * pair); return u < 0.5 ? Math.sin(Math.PI * u / 0.5) : 0; };
export const footPlanted = (leg, pair) => frac(leg - 0.5 * pair) >= 0.5;
// the foot's place on the sand in px at 540 lines (the frame is 540·aspect wide); the rest offset is left out
export const footWorldPx = (x, leg, dir, size, pair, aspect = ASPECT) => x * 540 * aspect + footShiftPx(leg, dir, size, pair);
export const ASPECT = 16 / 9;   // the capture's 960x540; the scene may set W.aspect = width / height on resize
export const strideW = (size, aspect) => LEGS.STRIDE * size / (540 * aspect);   // frame widths per cycle

// ---------------------------------------------------------------- the claws: a snap lands on the beat
// The clock knows when the next beat comes: a snapping claw opens over the half beat before it (OPEN_BEATS), shuts
// in SHUT_S, is fully shut AT the beat, holds shut HOLD_S, and comes back to rest. With no beat (no-beat mode) the
// claws wait half open and the music's own kick shuts them in SHUT_S from the kick (it cannot be foreseen)
export const CLAW = {
  REST: 0.12,         // a claw at rest, slightly open
  OPEN: 0.85,         // fully opened before a snap
  OPEN_BEATS: 0.5,    // opening starts this many beats before the beat
  SHUT_S: 0.06,       // the shut, about 60 ms (the brief)
  SHUT_MAX_BEATS: 0.4, // never longer than this in beats (at very high tempi the shut is the opening's end)
  HOLD_S: 0.05,       // held shut after the snap (a crisp snap, and shut within a frame of the beat)
  RECOVER_BEATS: 0.3, // back to rest after the hold
  READY: 0.5,         // no-beat mode: claws wait this far open for the music's kick
  REOPEN_S: 0.3,      // no-beat mode: back to ready after a kick's snap
  SWAY: 0.18,         // silence: claws sway open and shut this much above rest
  SWAY_S: 2.6,        // silence: one sway, seconds (each crab its own phase)
};
// which claws a beat snaps. Beats are counted from 1 in the bar: beat 1 (the bar's first) both, odd beats (3, 5 …)
// the left claw, even beats (2, 4 …) the right. B is the clock's integer beat (0 = a bar's first beat)
const SIDE_LR = Object.freeze({ L: true, R: true }), SIDE_L = Object.freeze({ L: true, R: false }), SIDE_R = Object.freeze({ L: false, R: true });
export function sideOf(B, bpb = 4) {   // one of three frozen objects: worldStep calls it every frame and makes nothing
  const n = ((B % bpb) + bpb) % bpb + 1;
  return n === 1 ? SIDE_LR : n % 2 === 1 ? SIDE_L : SIDE_R;
}
export const shutBeats = bpm => Math.min(CLAW.SHUT_MAX_BEATS, CLAW.SHUT_S * fin(bpm, 120) / 60);
// a snapping claw near the beat B, at beats; base is the claw at rest (with its sway)
export function clawNearBeat(beats, B, bpm, base, open = CLAW.OPEN) {
  const ph = beats - B, sh = shutBeats(bpm), hold = CLAW.HOLD_S * fin(bpm, 120) / 60;
  if (ph < -CLAW.OPEN_BEATS) return base;
  if (ph < -sh) return base + (open - base) * smooth01((ph + CLAW.OPEN_BEATS) / (CLAW.OPEN_BEATS - sh));
  if (ph < 0) return open * (-ph / sh);
  if (ph < hold) return 0;
  if (ph < hold + CLAW.RECOVER_BEATS) return base * smooth01((ph - hold) / CLAW.RECOVER_BEATS);
  return base;
}
// a claw after a kick at age a seconds (no-beat mode); ready is the waiting opening
export function clawAfterKick(a, ready) {
  if (!(a >= 0)) return ready;
  if (a < CLAW.SHUT_S) return ready * (1 - a / CLAW.SHUT_S);
  if (a < CLAW.SHUT_S + CLAW.HOLD_S) return 0;
  return ready * smooth01((a - CLAW.SHUT_S - CLAW.HOLD_S) / CLAW.REOPEN_S);
}
// the spark: 1 at the snap, 0 a quarter beat later; local to the claw (the crab's light does not change with it)
export const SPARK = { BEATS: 0.25 };
export const sparkEnv = phBeats => (phBeats >= 0 && phBeats < SPARK.BEATS ? 1 - phBeats / SPARK.BEATS : 0);

// ---------------------------------------------------------------- the beat knob: how many join in
// The host's knob reaches the scene only as the beat gain (clock.js: gain = 3^(2k−1), 1 at the middle, 0 in the dead
// zone), so the scene passes knobs.beat = beatKnobOf(gain). share: 0 → a few (SHARE_MIN, at least FEW crabs), 0.5 →
// half, 1 → all; picked anew each beat, seeded by the beat number
export const SNAP = { SHARE_MIN: 0.08, FEW: 2 };
export const beatKnobOf = gain => (gain > 0 && Number.isFinite(gain) ? clamp01((Math.log(gain) / Math.log(3) + 1) / 2) : 0);
export const shareOf = k => { const x = clamp01(k); return x <= 0.5 ? SNAP.SHARE_MIN + (0.5 - SNAP.SHARE_MIN) * x / 0.5 : 0.5 + 0.5 * (x - 0.5) / 0.5; };
export const snapCount = (n, k) => Math.min(n, Math.max(SNAP.FEW, Math.round(shareOf(k) * n)));
// crab i's place in the beat's draw (the first snapCount shown crabs in this order snap)
export function snapOrder(seed, key, salt, max = CROWD.MAX) {
  const sc = Array.from({ length: max }, (_, i) => u01(seed, salt, key, i));
  return Array.from({ length: max }, (_, i) => i).sort((a, b) => sc[a] - sc[b]);
}
// membership (1 snaps) of the first n crabs for draw key on a share knob k
export function snapSet(order, n, k) {
  const m = new Uint8Array(order.length), want = snapCount(n, k);
  let got = 0;
  for (let j = 0; j < order.length && got < want; j++) if (order[j] < n) { m[order[j]] = 1; got++; }
  return m;
}
const SALT_BEAT = 101, SALT_KICK = 202, SALT_STOP = 303, SALT_STOP_AT = 304;
const SALT_TW_N = 401, SALT_TW_PICK = 402, SALT_TW_LEN = 403, SALT_TW_NB = 404, SALT_TW_EV = 405;

// ---------------------------------------------------------------- the beat gain: each beat term capped (as 31)
// g = the beat gain (0 … 3, 1 untouched); it scales only the snap's spark and its little hop, each to its own cap.
// The claws' opening is not a gain term: the beat knob's meaning is how many snap (the brief), and a crab that snaps
// snaps fully, also at the knob's low end
export const BEAT = { G_MAX: 3, SPARK: 1, SPARK_CAP: 1, HOP: 0.012, HOP_CAP: 0.025 };
const beatG = g => (Number.isFinite(g) ? clampN(g, 0, BEAT.G_MAX) : 1);
const beatSparkOf = gg => Math.min(BEAT.SPARK_CAP, BEAT.SPARK * gg), beatHopOf = gg => Math.min(BEAT.HOP_CAP, BEAT.HOP * gg);
export function beatTerms(g) {
  const gg = beatG(g);
  return { g: gg, spark: beatSparkOf(gg), hop: beatHopOf(gg) };
}

// ---------------------------------------------------------------- no-beat mode, silence and the energy
// Below W_ON the beat's snaps fade over a bar to the music's own kicks (the lane's, or an energy onset as 31);
// activity (as 31) runs the walk between the beat's pace and the silent slow walk, and the claws' sway
export const MODE = { W_ON: 0.4 };
export const ACT = { ENERGY_K: 1.6, ATTACK_S: 0.4, RELEASE_S: 3.0 };
export const activityTarget = (w, level) => clamp01(w) + (1 - clamp01(w)) * clamp01(fin(level, 0) * ACT.ENERGY_K);
export function activityStep(a, target, dt) {
  const x = clamp01(a), tg = clamp01(target), d = Math.max(0, fin(dt, 0));
  return x + (tg - x) * (1 - Math.exp(-d / (tg > x ? ACT.ATTACK_S : ACT.RELEASE_S)));
}
export const ONSET = { ENERGY_ON: 0.45, GAP_S: 0.2, SAME_S: 0.1 };   // SAME_S: an onset this near a lane kick is that kick
export const onsetCreate = () => ({ prevKick: 0, lastAt: -1e9 });
export function energyOnset(O, kick, t) {
  const k = fin(kick, 0), on = k > ONSET.ENERGY_ON && O.prevKick <= ONSET.ENERGY_ON && t - O.lastAt >= ONSET.GAP_S;
  O.prevKick = k;
  if (on) O.lastAt = t;
  return on;
}
// the highs make the shells glint along the rim; the bass bounces the bodies a little (energy terms, not beat terms)
export const ENV = { ATTACK_S: 0.03, RELEASE_S: 0.25, GLINT_K: 1.2, BASS: 0.045, BOUNCE_CAP: 0.08 };
export const envStep = (cur, x, dt) => cur + (x - cur) * (1 - Math.exp(-Math.max(0, dt) / (x > cur ? ENV.ATTACK_S : ENV.RELEASE_S)));

// ---------------------------------------------------------------- across a bar: one crab stops and looks
// Each bar, STOPS_PER crabs (one per that many shown, at least one) stop for a beat at a seeded time in the bar: the
// walk eases out over RAMP beats, holds, eases back in; the claws go up meanwhile. The lost walk is exactly one beat
// (the trapezoid's area), so the crab's steps stay on the beat's divisions. Eyes bob with the steps and lean to the walk
export const STOP = { PER: 25, RAMP: 0.25, HOLD: 0.75 };
export const EYE = { LEAN: 0.7, BOB: 0.25 };
const stopWidth = 2 * STOP.RAMP + STOP.HOLD;
const trapezoid = p => (p <= 0 || p >= stopWidth ? 0 : p < STOP.RAMP ? p / STOP.RAMP : p > stopWidth - STOP.RAMP ? (stopWidth - p) / STOP.RAMP : 1);
export const stopsPerBar = n => Math.max(1, Math.round(n / STOP.PER));
// the trapezoid's area from its start to p beats in
const trapInt = p => {
  if (p <= 0) return 0;
  if (p >= stopWidth) return STOP.RAMP + STOP.HOLD;
  if (p < STOP.RAMP) return p * p / (2 * STOP.RAMP);
  const b = stopWidth - STOP.RAMP;
  if (p <= b) return STOP.RAMP / 2 + (p - STOP.RAMP);
  const q = stopWidth - p;
  return STOP.RAMP + STOP.HOLD - q * q / (2 * STOP.RAMP);
};
// crab i's (of n shown) stops are drawn per bar: the j-th of a bar picks a crab and a start. A stop lasts less than a
// bar, so those touching beats start in its bar or the one before. Every frame asks for each crab, so these walk the
// draws in place with u01n (u01's number, no closure) and make nothing
const stopStartOf = (seed, i, n, b, j, bpb) =>
  (Math.floor(u01n(seed, SALT_STOP, b, j) * n) !== i ? null : b * bpb + u01n(seed, SALT_STOP_AT, b, j) * Math.max(0, bpb - stopWidth));
// how far crab i (of n shown) is stopped at beats, 0 … 1
export function stopAt(seed, i, n, beats, bpb = 4) {
  const bar = Math.floor(beats / bpb), per = stopsPerBar(n);
  let s = 0;
  for (let b = bar - 1; b <= bar; b++) for (let j = 0; j < per; j++) {
    const st = stopStartOf(seed, i, n, b, j, bpb);
    if (st !== null) s = Math.max(s, trapezoid(beats - st));
  }
  return s;
}
// the walk lost to stops between beats b0 and b1, in beats (exact, so a stop costs the crab exactly one beat of steps
// whatever the frame rate, and its steps stay on the beat's divisions). The stops near b0 and near b1, each once, in
// bar and draw order (b1 − b0 < a bar here, so the bars from b0's one before to b1's are one run)
export function stopLoss(seed, i, n, b0, b1, bpb = 4) {
  if (!(b1 > b0)) return 0;
  const per = stopsPerBar(n), last = Math.floor(b1 / bpb);
  let l = 0;
  for (let b = Math.floor(b0 / bpb) - 1; b <= last; b++) for (let j = 0; j < per; j++) {
    const st = stopStartOf(seed, i, n, b, j, bpb);
    if (st !== null) l += trapInt(b1 - st) - trapInt(b0 - st);
  }
  return Math.min(b1 - b0, l);
}

// ---------------------------------------------------------------- spacing in a row: a crab that closes in pauses
// Each crab walks at its own size (0.48 body widths a cycle), so in a row they drift into each other. A crab whose
// centre comes within GAP of the next shown crab ahead in its row pauses for one beat (the stop's trapezoid, claws
// down): that costs exactly one beat of steps, so it stays on the beat's divisions and its feet stay planted. GAP is
// WHOLE_K whole crabs, but never more than SHARE_K of the row's mean spacing (a full row would otherwise stand still)
export const PAUSE = { WHOLE_K: 1.1, SHARE_K: 0.6, COOL: 0.25 };   // COOL: beats after a pause before the next
export const pauseGapW = (size, aspect, perRow) => Math.min(PAUSE.WHOLE_K * ROW.WHOLE * size / (540 * aspect), PAUSE.SHARE_K / Math.max(1, perRow));
export const pauseAt = (start, beats) => (start === null ? 0 : trapezoid(beats - start));
export const pauseLoss = (start, b0, b1) => (start === null || !(b1 > b0) ? 0 : trapInt(b1 - start) - trapInt(b0 - start));

// ---------------------------------------------------------------- across a section: hue and the turn
// A section is SECTION_BARS bars. Colour knob at TOP or above: the hue steps coral → pink → amber → … by section,
// blended over HUE_BEATS at the section's start; below TOP it picks the hue along the palette. Every section, and
// on the turn button, every crab turns round: dir eases from its value to the other side over TURN_S, through 0,
// each crab after its own seeded lag (the turn ripples along the rows)
export const SECTION = { BARS: 16, HUE_BEATS: 4, HUES: [0, 0.5, 1] };
export const COLOUR = { TOP: 0.95 };
export const TURN = { S: 1.2, LAG_S: 0.8 };
export const sectionOf = (beats, bpb = 4) => Math.floor(beats / (SECTION.BARS * bpb));
export function hueOf(k, beats, bpb = 4) {
  const x = clamp01(k);
  if (x < COLOUR.TOP) return x / COLOUR.TOP;
  const s = sectionOf(beats, bpb), H = SECTION.HUES, L = H.length;
  const cur = H[((s % L) + L) % L], prev = H[(((s - 1) % L) + L) % L];
  const into = beats - s * SECTION.BARS * bpb;
  return prev + (cur - prev) * smooth01(into / SECTION.HUE_BEATS);
}

// ---------------------------------------------------------------- the wave button
// claws go up one after another across the frame, left to right by where each crab was when it was pressed, once:
// crab at x peaks at WAVE.S·x after the press, its claws up for ±HALF_S around that. A press during a wave is ignored
export const WAVE = { S: 2.4, HALF_S: 0.45 };
export const waveBump = d => (Math.abs(d) < WAVE.HALF_S ? 0.5 + 0.5 * Math.cos(Math.PI * d / WAVE.HALF_S) : 0);

// ---------------------------------------------------------------- the twerk: the pose (brief, "The twerk")
// twerkAt(u, L, out): the pose u beats after the twerk's bar line, for a twerk of L beats, written into out (no
// allocation; the caller keeps one out and reuses it). The card turn runs twBack 0 → 1 over [0, T] and 1 → 0 over
// [L, L + T] with the same symmetric ease, so it crosses 0.5 at T/2 and at L + T/2: twBack ≥ 0.5 for exactly L beats.
// The shake: the rear lands on every beat and half beat from 0.5 to L − 0.5 (twDrop exactly 1 there) and is up (0) at
// every quarter point between. Each half beat's bounce is a ball's bounce upside down, drop = (1 − d)² with d the
// distance to the landing in quarter beats: a sharp low on the clock (the eye reads the hit there, as with the claws'
// shut) and a soft top. The last landing is L − 0.5; the rear is up from L − T and holds there through the turn back,
// so nothing jumps where the turn begins. twTip carries the bounce to the left on the half beats (odd landings) and to
// the right on the beats (even ones): it changes side at the quarter points, where twDrop is 0, so it never jumps.
// twBody is twDrop LAG_BEATS late: the same height (never above twDrop's peak), so at each landing it is still lower
export function twerkDrop(u, L) {
  const T = TWERK.TURN_BEATS;
  if (!(u >= T) || !(u <= L - T)) return 0;
  const k = Math.round(2 * u), d = Math.abs(u - k / 2) / T;
  return d >= 1 ? 0 : (1 - d) * (1 - d);
}
export function twerkAt(u, L, out) {
  const T = TWERK.TURN_BEATS;
  out.back = 0; out.drop = 0; out.tip = 0; out.body = 0;
  if (!(u >= 0) || !(L > 0) || u > L + T) return out;
  out.back = u < T ? smooth01(u / T) : u <= L ? 1 : smooth01((L + T - u) / T);
  const drop = twerkDrop(u, L);
  out.drop = drop;
  out.tip = drop > 0 ? (Math.round(2 * u) % 2 === 1 ? -drop : drop) : 0;
  out.body = twerkDrop(u - TWERK.LAG_BEATS, L);
  return out;
}

// ---------------------------------------------------------------- the twerk: who and when
// Decided on bar lines only, one bar ahead: on the line into bar b the maths picks who starts on the line into b + 1,
// so the beat before it (its claws open over the half beat before) already knows who will be facing away.
// - Starts a bar: floor(PER_BAR · twerk knob · n / MID_CROWD + a seeded 0 … 1) tries, so PER_BAR a bar at the middle
//   crowd and knob 1, of which about 0.55 land (the rules below drop some): the brief's one every two bars. More with
//   a bigger crowd, none at knob 0.
// - Only a walking crab (not stopped, pausing, turning, mid-wave, or holding its claws up for a neighbour), never the
//   last one to start, at most max(1, ceil(n · CAP_SHARE)) random ones at once, none planned into a section's first
//   bar (every crab turns round on that line), none on a line while the button's bar is waiting or under way, none without a
//   clock (w < MODE.W_ON, or the beats not moving) and none in silence (energy level < SILENT_LEVEL); a planned start
//   whose line comes with no clock, in silence, at knob 0, or with the crab turning round, is dropped.
// - The walk: X, LEG and DIR are held from the bar line through the turn back (H = L + TURN_BEATS), then the walk
//   comes back in a linear RAMP: the loss is H + RAMP/2 = L + 1 whole beats, so the steps land back on the beat's
//   divisions at every speed (as the stop's one beat). A random crab is only picked if no stop of its own falls in
//   [B0, B0 + H + RAMP], and it starts no pause from being picked until the ramp ends, so the loss stays exact.
// - The neighbours: the nearest shown crab on each side in the same row, each with NB_ODDS (seeded), holds both claws
//   up while the twerker's back is turned (RAISE follows the twerker's twBack).
// - The button: on the next bar line a third of the shown crabs (per row, by a seeded draw, so the third is spread
//   over the rows) twerk for one bar (L = bpb) and turn back on the bar line after. Not capped; a press meanwhile, or
//   without a clock, or in silence, is ignored.
export const TW = { PER_BAR: 0.6, MID_CROWD: 46, KNOB_MAX: 2, RAMP: 1.5, NB_ODDS: 0.5, SILENT_LEVEL: 0.03 };
export const twHoldBeats = L => L + TWERK.TURN_BEATS;
// how much of the walk is held, u beats after the bar line: 1 through the turn back, then a linear ramp to 0
export const twHold = (u, L) => { const H = twHoldBeats(L); return !(u >= 0) ? 0 : u <= H ? 1 : u < H + TW.RAMP ? 1 - (u - H) / TW.RAMP : 0; };
// its integral from the bar line to u (the walk lost, in beats); L + 1 at the end
export const twHoldInt = (u, L) => {
  const H = twHoldBeats(L), R = TW.RAMP;
  if (!(u > 0)) return 0;
  if (u <= H) return u;
  if (u < H + R) { const p = u - H; return H + p - p * p / (2 * R); }
  return H + R / 2;
};
export const twerkCap = n => Math.max(1, Math.ceil(n * TWERK.CAP_SHARE));
// does crab i (of n shown) have a stop of its own overlapping beats [a, b]? (the stops' own seeded draw)
function stopOverlaps(seed, i, n, a, b, bpb) {
  const per = stopsPerBar(n);
  for (let bar = Math.floor((a - stopWidth) / bpb); bar <= Math.floor(b / bpb); bar++) for (let j = 0; j < per; j++) {
    if (Math.floor(u01n(seed, SALT_STOP, bar, j) * n) !== i) continue;
    const s = bar * bpb + u01n(seed, SALT_STOP_AT, bar, j) * Math.max(0, bpb - stopWidth);
    if (s < b && s + stopWidth > a) return true;
  }
  return false;
}
// is crab c away from the room on beat B (twerking over it: its back turned, or turning from it)? It does not snap on
// that beat and does not count among those facing the room. B0 ≤ B ≤ B0 + L
const awayOn = (c, B) => c.twB0 !== null && B >= c.twB0 && B <= c.twB0 + c.twL;
function twAdd(W, c, B0, L, ev) {
  c.twB0 = B0; c.twL = L; c.twEv = ev; c.nbB0 = null;
  W.twIdx[W.twN++] = c.i;
}
function twEnd(W, c) {
  c.twB0 = null; c.twL = 0; c.twEv = false; c.twHold = 0;
  for (let j = 0; j < W.twN; j++) if (W.twIdx[j] === c.i) { W.twIdx[j] = W.twIdx[--W.twN]; break; }
}
// a planned start dropped on its line: its neighbours put their claws down too (the same row, the same line)
function twCancel(W, c, n) {
  const B0 = c.twB0;
  if (!c.twEv) for (let i = 0; i < n; i++) { const o = W.crabs[i]; if (o.row === c.row && o.nbB0 === B0) { o.nbB0 = null; o.nbL = 0; } }
  twEnd(W, c);
}
function twClearAll(W) {
  for (const c of W.crabs) { c.twB0 = null; c.twL = 0; c.twEv = false; c.twHold = 0; c.nbB0 = null; c.nbL = 0; }
  W.twN = 0; W.evB0 = null; W.evL = 0;
}
// can crab c be picked for a random twerk starting on B0 for L beats?
function twEligible(W, c, n, B0, L, bpb) {
  return c.i < n && c.twB0 === null && c.nbB0 === null && c.i !== W.twLast && !c.turn && c.waveAt === null &&
    c.stop === 0 && c.pause === 0 && Math.abs(c.dir) > 0.5 &&
    !stopOverlaps(W.seed, c.i, n, B0, B0 + twHoldBeats(L) + TW.RAMP, bpb);
}
// on the line into bar `bar`: plan the random starts for the line into bar + 1
function twPlan(W, bar, n, kT, bpb) {
  const B0 = (bar + 1) * bpb, x = TW.PER_BAR * kT * n / TW.MID_CROWD;
  const starts = Math.floor(x + u01n(W.seed, SALT_TW_N, bar));
  for (let j = 0; j < starts; j++) {
    let away = 0;
    for (let q = 0; q < W.twN; q++) { const o = W.crabs[W.twIdx[q]]; if (!o.twEv && o.twB0 + twHoldBeats(o.twL) > B0) away++; }
    if (away >= twerkCap(n)) return;
    const L = u01n(W.seed, SALT_TW_LEN, bar, j) < 0.5 ? TWERK.LENGTHS[0] : TWERK.LENGTHS[1];
    let m = 0;
    for (let i = 0; i < n; i++) if (twEligible(W, W.crabs[i], n, B0, L, bpb)) m++;
    if (m === 0) return;
    let k = Math.floor(u01n(W.seed, SALT_TW_PICK, bar, j) * m), c = null;
    for (let i = 0; i < n && !c; i++) if (twEligible(W, W.crabs[i], n, B0, L, bpb) && k-- === 0) c = W.crabs[i];
    twAdd(W, c, B0, L, false);
    W.twLast = c.i;
    // the neighbours: the nearest shown crab on each side in the row, each may hold its claws up meanwhile
    let left = null, right = null, dl = Infinity, dr = Infinity;
    for (let i = 0; i < n; i++) {
      const o = W.crabs[i];
      if (o === c || o.row !== c.row) continue;
      const r = frac(o.x - c.x), l = frac(c.x - o.x);
      if (r < dr) { dr = r; right = o; }
      if (l < dl) { dl = l; left = o; }
    }
    for (let side = 0; side < 2; side++) {
      const o = side ? right : left;
      if (!o || (side && o === left) || o.twB0 !== null || o.nbB0 !== null) continue;
      if (u01n(W.seed, SALT_TW_NB, bar, 2 * j + side) < TW.NB_ODDS) { o.nbB0 = B0; o.nbL = L; }
    }
  }
}
// the button: a third of the shown crabs, the third taken in each row, on the line B0, for one bar
function twEverybody(W, B0, n, bpb) {
  const key = Math.round(B0), cnt = W.rowCnt;
  cnt.fill(0);
  for (let i = 0; i < n; i++) cnt[W.crabs[i].row]++;
  for (let i = 0; i < n; i++) {
    const c = W.crabs[i];
    if (c.twB0 !== null) continue;   // already twerking or planned: it shakes anyway
    const s = u01n(W.seed, SALT_TW_EV, key, i);
    let rank = 0;
    for (let q = 0; q < n; q++) {
      const o = W.crabs[q];
      const cand = o.twB0 === null || (o.twEv && o.twB0 === B0);   // a candidate, or one this press already took
      if (q !== i && o.row === c.row && cand && u01n(W.seed, SALT_TW_EV, key, q) < s) rank++;
    }
    if (rank < Math.round(cnt[c.row] * TWERK.EVERYBODY_SHARE)) twAdd(W, c, B0, bpb, true);
  }
  W.evB0 = B0; W.evL = bpb;
}
// the snap set on beat B among the crabs facing the room (into m; the first snapCount(facing, k) of the order)
function snapSetInto(m, order, n, k, W, B) {
  let away = 0;
  for (let q = 0; q < W.twN; q++) { const c = W.crabs[W.twIdx[q]]; if (c.i < n && awayOn(c, B)) away++; }
  const want = snapCount(n - away, k);
  m.fill(0);
  let got = 0;
  for (let j = 0; j < order.length && got < want; j++) { const i = order[j]; if (i < n && !awayOn(W.crabs[i], B)) { m[i] = 1; got++; } }
  return n - away;
}

// ---------------------------------------------------------------- the world
export const STEP = { DT_MAX: 0.1 };
const KICKS_MAX = 64;
const popcount = m => { let k = 0; for (; m; m &= m - 1) k++; return k; };   // kicks taken in one frame (the lane gives one or two)
const NO_ENERGY = Object.freeze({}), NO_KICKS = Object.freeze([]);

// one claw of crab c this frame (isL: the left), from the beat's snaps, the kicks' and their mix (W.fr); module
// functions, not closures made per crab per frame
function beatClaw(W, c, isL, rest) {
  const F = W.fr;
  if (W.setN[c.i] && (isL ? F.sideN.L : F.sideN.R) && F.phN >= -CLAW.OPEN_BEATS) return clawNearBeat(F.beats, F.Bn, F.bpm, rest);
  if (W.setP[c.i] && (isL ? F.sideP.L : F.sideP.R)) return clawNearBeat(F.beats, F.Bp, F.bpm, rest);
  return rest;
}
const kickClaw = (c, isL, kickAge, ready) => ((isL ? c.kickL : c.kickR) ? clawAfterKick(kickAge, ready) : ready);
const beatSpark = (W, c, isL) => (W.setP[c.i] && (isL ? W.fr.sideP.L : W.fr.sideP.R) ? sparkEnv(W.fr.phP) : 0);
const kickSpark = (W, c, isL, kickAge) => ((isL ? c.kickL : c.kickR) ? sparkEnv((kickAge - CLAW.SHUT_S) / W.fr.beatS) : 0);
function clawOf(W, c, isL, rest, kickAge, ready) {
  const mix = W.fr.mix;
  return mix >= 1 ? beatClaw(W, c, isL, rest) : mix <= 0 ? kickClaw(c, isL, kickAge, ready) : mix * beatClaw(W, c, isL, rest) + (1 - mix) * kickClaw(c, isL, kickAge, ready);
}
const sparkOf = (W, c, isL, kickAge) => W.fr.sparkG * (W.fr.mix * beatSpark(W, c, isL) + (1 - W.fr.mix) * kickSpark(W, c, isL, kickAge));
// snapSet into m (made once), for the kicks
function snapSetFill(m, order, n, k) {
  const want = snapCount(n, k);
  m.fill(0);
  let got = 0;
  for (let j = 0; j < order.length && got < want; j++) if (order[j] < n) { m[order[j]] = 1; got++; }
  return m;
}
const KNOB_DEFAULT = { beat: 0.5, speed: 0.5, crowd: 0.5, colour: 1 };
export function crowdCreate(seed = 1) {
  const rows = crowdOrder(), perRow = new Array(CROWD.ROWS).fill(0);
  const rowOff = Array.from({ length: CROWD.ROWS }, (_, r) => u01(seed, 11, r));
  const crabs = rows.map((r, i) => {
    const rnd = mulberry32(hash3(seed, 7919, i)), j = perRow[r]++;
    const size = rowSize(r) * (1 + ROW.SIZE_JITTER * (2 * rnd() - 1));
    const c = {
      i, row: r, size, y: clamp01(rowY(r) + ROW.Y_JITTER * (2 * rnd() - 1)),
      x0: frac(rowOff[r] + j * GOLDEN + X_JITTER * (2 * rnd() - 1)),
      shape: rnd(), hueOff: ROW.HUE_OFF * (2 * rnd() - 1), phase: rnd() < 0.5 ? 0 : 0.5,
      light: clamp01(rowLight(r) * (1 + ROW.LIGHT_JITTER * (2 * rnd() - 1))),
      swayPh: rnd(), turnLag: TURN.LAG_S * rnd(),
      dir0: rowSign(r),
      f: new Float32Array(CRAB_FLOATS),
    };
    c.x = c.x0; c.dir = c.dir0; c.cyc = c.phase;
    c.turn = null;            // { from, to, p } while turning
    c.kickAt = -1e9; c.kickL = false; c.kickR = false;
    c.waveAt = null; c.waveRaise = 0; c.stop = 0; c.pauseFrom = null; c.pause = 0;
    // the twerk: its bar line (null: none planned), length, from the button; the walk held now; a neighbour's raise
    c.twB0 = null; c.twL = 0; c.twEv = false; c.twHold = 0; c.nbB0 = null; c.nbL = 0;
    return c;
  });
  // draw order: far row first; within a row higher (farther) crabs first
  const drawOrder = crabs.map(c => c.i).sort((a, b) => crabs[a].row - crabs[b].row || crabs[a].y - crabs[b].y || a - b);
  const W = {
    seed, crabs, drawOrder, aspect: ASPECT, n: crowdOf(KNOB_DEFAULT.crowd),
    t: null, beats: null, beatMix: null, act: null, bass: 0, highs: 0, section: null, kicks: 0, lastKickAt: -1e9,
    onset: onsetCreate(), wave: null, orders: new Map(), metrics: {},
    // the twerk, all made here once: the crabs with a twerk planned or under way (twIdx[0 … twN−1]), the last random
    // one, starts so far, the button's bar line and length, the beat's snap sets, a row count, the pose's out
    twIdx: new Int16Array(CROWD.MAX), twN: 0, twLast: -1, twStarts: 0, twBar: null, evB0: null, evL: 0,
    setP: new Uint8Array(CROWD.MAX), setN: new Uint8Array(CROWD.MAX), rowCnt: new Int16Array(CROWD.ROWS),
    pose: { back: 0, drop: 0, tip: 0, body: 0 }, facing: 0,
    // worldStep's own working space, made once so a frame makes nothing: the frame's kicks, the rows sorted by x, and
    // the frame's beat numbers the claws read (FR)
    kickBuf: new Float64Array(KICKS_MAX), rowBuf: Array.from({ length: CROWD.ROWS }, () => new Array(CROWD.MAX).fill(null)),
    rowLen: new Int16Array(CROWD.ROWS), kickSet: new Uint8Array(CROWD.MAX),
    fr: { beats: 0, bpm: 120, Bp: 0, Bn: 1, phP: 0, phN: -1, sideP: SIDE_LR, sideN: SIDE_LR, mix: 1, sparkG: 1, beatS: 0.5 },
  };
  for (const c of crabs) writeFloats(W, c, CLAW.REST, CLAW.REST, 0, 0, hueOf(KNOB_DEFAULT.colour, 0), 0, 0, 0, 0);
  for (const k of METRICS) W.metrics[k] = 0;
  return W;
}
// positional, not an options object: worldStep writes every crab every frame and makes nothing doing it
function writeFloats(W, c, clawL, clawR, sparkL, sparkR, hue, glint, bounce, eye, raise) {
  const f = c.f, L = LAYOUT;
  f[L.X] = c.x; f[L.Y] = c.y; f[L.SIZE] = c.size; f[L.DIR] = c.dir;
  f[L.LEG] = frac(c.cyc); f[L.BOUNCE] = bounce; f[L.EYE] = eye; f[L.LIGHT] = c.light;
  f[L.CLAW_L] = clamp01(clawL); f[L.CLAW_R] = clamp01(clawR); f[L.SPARK_L] = clamp01(sparkL); f[L.SPARK_R] = clamp01(sparkR);
  f[L.HUE] = clamp01(hue + c.hueOff); f[L.SHAPE] = c.shape; f[L.RAISE] = clamp01(raise); f[L.GLINT] = clamp01(glint);
  if (f[L.LEG] >= 1) f[L.LEG] = 0;   // a Float32 rounding of 0.99999999 to 1
  if (f[L.X] >= 1) f[L.X] = 0;
}
// the beat's (or kick's) draw order, kept for the last few keys
function orderFor(W, salt, key) {
  const id = key * 1000 + salt;   // a number, not a string made each frame (key is a whole beat or kick count)
  let o = W.orders.get(id);
  if (!o) { o = snapOrder(W.seed, key, salt); W.orders.set(id, o); if (W.orders.size > 8) W.orders.delete(W.orders.keys().next().value); }
  return o;
}
// which of the shown crabs snap on beat B (1 snaps)
// which of the shown crabs snap on beat B (1 snaps): among those facing the room (a twerking crab never snaps)
export function snappersOn(W, B, k = KNOB_DEFAULT.beat) {
  const m = new Uint8Array(CROWD.MAX);
  snapSetInto(m, orderFor(W, SALT_BEAT, B), W.n, k, W, B);
  return m;
}
function flipAll(W) {
  for (const c of W.crabs) c.turn = { from: c.dir, to: c.turn ? -c.turn.to : -Math.sign(c.dir || c.dir0), p: -c.turnLag };
}

export function worldStep(W, inp = {}, knobs = {}, trig = {}) {
  const t = fin(inp.t, W.t ?? 0), dt = clampN(fin(inp.dt, 0), 0, STEP.DT_MAX);
  const beats = fin(inp.beats, 0), bpb = Math.max(1, Math.round(fin(inp.bpb, 4))), bpm = clampN(fin(inp.bpm, 120), 30, 300);
  const w = Number.isFinite(inp.w) ? clamp01(inp.w) : 1, gain = Number.isFinite(inp.gain) ? clampN(inp.gain, 0, BEAT.G_MAX) : 1;
  const E = inp.energy || NO_ENERGY, kicks = Array.isArray(inp.kicks) ? inp.kicks : NO_KICKS;
  const kB = clamp01(fin(knobs.beat, KNOB_DEFAULT.beat)), kS = clamp01(fin(knobs.speed, KNOB_DEFAULT.speed));
  const kC = clamp01(fin(knobs.crowd, KNOB_DEFAULT.crowd)), kH = clamp01(fin(knobs.colour, KNOB_DEFAULT.colour));
  const kT = clampN(fin(knobs.twerk, 1), 0, TW.KNOB_MAX);
  const n = (W.n = crowdOf(kC)), div = divisionOf(kS), btG = beatG(gain), btHop = beatHopOf(btG), aspect = W.aspect > 0 ? W.aspect : ASPECT;
  const beatS = 60 / bpm, barS = bpb * beatS, prevBeats = W.beats ?? beats;
  W.t = t; W.beats = beats;

  // the modes: the beat's weight fades over a bar (no-beat below W_ON); activity, the bass and the highs
  const mixGoal = w >= MODE.W_ON ? 1 : 0;
  W.beatMix = W.beatMix === null ? mixGoal : W.beatMix + clampN(mixGoal - W.beatMix, -dt / barS, dt / barS);
  const actGoal = activityTarget(w, E.level);
  W.act = W.act === null ? actGoal : activityStep(W.act, actGoal, dt);
  W.bass = envStep(W.bass, clamp01(E.bass), dt); W.highs = envStep(W.highs, clamp01(E.highs), dt);
  const mix = W.beatMix, act = W.act;

  // the section: every crab turns round (also on the button); the hue
  const section = sectionOf(beats, bpb);
  if (W.section !== null && section !== W.section) flipAll(W);
  W.section = section;
  if (trig.turn) flipAll(W);
  const hue = hueOf(kH, beats, bpb);

  // the wave button
  const crabs = W.crabs;
  if (trig.wave && !W.wave) { W.wave = { t0: t }; for (let i = 0; i < crabs.length; i++) crabs[i].waveAt = t + WAVE.S * crabs[i].x; }
  if (W.wave && t > W.wave.t0 + WAVE.S + WAVE.HALF_S) { W.wave = null; for (let i = 0; i < crabs.length; i++) crabs[i].waveAt = null; }

  // the twerk: decided on bar lines (and the button's press) only, into fields made in crowdCreate
  const dbTw = beats - prevBeats, bar = Math.floor(beats / bpb);
  const clock = w >= MODE.W_ON && Number.isFinite(inp.beats) && dbTw > 0, silent = !(fin(E.level, 0) >= TW.SILENT_LEVEL);
  if (dbTw < 0 || dbTw > 1) { if (W.twN || W.evB0 !== null || W.twBar !== null) twClearAll(W); W.twBar = null; }
  if (W.evB0 !== null && (beats > W.evB0 + twHoldBeats(W.evL) || (!clock && beats >= W.evB0 && prevBeats < W.evB0))) W.evB0 = null;
  if (trig.everybody && kT > 0 && W.evB0 === null && clock && !silent) twEverybody(W, (bar + 1) * bpb, n, bpb);
  if (W.twBar !== null && bar !== W.twBar && dbTw > 0 && kT > 0 && clock && !silent && (bar + 1) % SECTION.BARS !== 0 &&
      (W.evB0 === null || (bar + 1) * bpb > W.evB0 + twHoldBeats(W.evL))) twPlan(W, bar, n, kT, bpb);
  W.twBar = bar;

  // the music's own kicks: the lane's hits (ages), and energy onsets not already one of them
  // (their times sorted into W.kickBuf, an insertion sort: a frame has one or two)
  const kb = W.kickBuf;
  let nk = 0, near = false;
  for (let q = 0; q < kicks.length && nk < KICKS_MAX - 1; q++) {
    const a = kicks[q];
    if (!Number.isFinite(a)) continue;
    const tk = t - Math.max(0, a);
    let j = nk++;
    while (j > 0 && kb[j - 1] > tk) { kb[j] = kb[j - 1]; j--; }
    kb[j] = tk;
  }
  for (let q = 0; q < nk; q++) if (Math.abs(kb[q] - t) < ONSET.SAME_S) near = true;
  if (energyOnset(W.onset, E.kick, t) && !near && t - W.lastKickAt >= ONSET.SAME_S) kb[nk++] = t;
  for (let q = 0; q < nk; q++) {
    const tk = kb[q], c0 = W.kicks++, set = snapSetFill(W.kickSet, orderFor(W, SALT_KICK, c0), n, kB), sd = sideOf(c0, bpb);
    for (let i = 0; i < n; i++) if (set[i]) { const c = crabs[i]; c.kickAt = tk; c.kickL = sd.L; c.kickR = sd.R; }
    W.lastKickAt = tk; W.lastKickSet = set;
  }

  // the beat's snaps: the latest beat (its spark, its recovery) and the next one (its opening)
  const Bp = Math.floor(beats), Bn = Bp + 1;
  const setP = W.setP, setN = W.setN;
  W.facing = snapSetInto(setP, orderFor(W, SALT_BEAT, Bp), n, kB, W, Bp);
  snapSetInto(setN, orderFor(W, SALT_BEAT, Bn), n, kB, W, Bn);
  const F = W.fr;
  F.beats = beats; F.bpm = bpm; F.Bp = Bp; F.Bn = Bn; F.phP = beats - Bp; F.phN = beats - Bn; F.sideP = sideOf(Bp, bpb); F.sideN = sideOf(Bn, bpb);
  F.beatS = beatS; F.sparkG = beatSparkOf(btG);

  const db = beats - prevBeats;
  const cpsBeat = (bpm / 60) * div / 2, cps = LEGS.SILENT_CPS + (cpsBeat - LEGS.SILENT_CPS) * act;
  const gridGoal = beats * div / 2, pull = Math.min(1, LEGS.PULL * dt) * mix * act;
  let snapping = 0, sparks = 0, stopped = 0, turning = 0, waving = 0, twerking = 0, rowsMask = 0;
  // the gap to the next shown crab ahead in the row (frame widths), from where the crabs stand now. Each row's crabs
  // sorted by x in W.rowBuf: an insertion sort, stable as Array.sort was, so ties keep the crabs' order
  const rowLen = W.rowLen;
  rowLen.fill(0);
  for (let i = 0; i < n; i++) {
    const c = crabs[i], list = W.rowBuf[c.row];
    let j = rowLen[c.row]++;
    while (j > 0 && list[j - 1].x > c.x) { list[j] = list[j - 1]; j--; }
    list[j] = c;
  }
  for (let r = 0; r < CROWD.ROWS; r++) {
    const list = W.rowBuf[r], m = rowLen[r];
    for (let j = 0; j < m; j++) {
      const c = list[j];
      if (m < 2 || c.dir === 0) { c.ahead = Infinity; continue; }
      const o = list[(j + (c.dir > 0 ? 1 : m - 1)) % m];
      c.ahead = c.dir > 0 ? frac(o.x - c.x) : frac(c.x - o.x);
      c.perRow = m;
    }
  }
  F.mix = mix;
  for (let ci = 0; ci < crabs.length; ci++) {
    const c = crabs[ci], shown = c.i < n;
    // the twerk: u beats since its bar line; a planned start that meets no clock, silence or a turn is dropped
    let twU = -1, held = false;
    if (c.twB0 !== null) {
      twU = beats - c.twB0;
      const u0 = prevBeats - c.twB0;
      if (twU >= 0 && u0 < 0) {
        if (!clock || silent || kT === 0 || (!c.twEv && c.turn)) { twCancel(W, c, n); twU = -1; } else W.twStarts++;
      } else if (u0 > twHoldBeats(c.twL) + TW.RAMP) { twEnd(W, c); twU = -1; }   // after the frame that ends the ramp
      if (c.twB0 !== null) { c.twHold = twHold(twU, c.twL); held = twU >= 0 && twU <= twHoldBeats(c.twL); }
    }
    const inTw = twU >= 0;
    // turning (held still while it twerks: it walks on in its old direction, then turns)
    if (c.turn && !held) {
      c.turn.p += dt;
      c.dir = c.turn.from + (c.turn.to - c.turn.from) * smooth01(c.turn.p / TURN.S);
      if (c.turn.p >= TURN.S) { c.dir = c.turn.to; c.turn = null; }
    }
    // the walk: the body and the legs from one cycle count (planted feet stay put)
    c.stop = shown && !inTw ? stopAt(W.seed, c.i, n, beats, bpb) : 0;
    if (c.pauseFrom !== null && beats - c.pauseFrom > stopWidth + PAUSE.COOL) c.pauseFrom = null;
    if (shown && c.pauseFrom === null && c.twB0 === null && c.stop === 0 && Math.abs(c.dir) > 0.5 && c.ahead < pauseGapW(c.size, aspect, c.perRow)) c.pauseFrom = prevBeats;
    if (!shown || db < 0 || db > 1 || inTw) c.pauseFrom = null;   // hidden, the beats jumped (a seek), or twerking
    c.pause = pauseAt(c.pauseFrom, beats);
    const gate = inTw ? 1 - c.twHold : 1 - Math.max(c.stop, c.pause);
    // while it twerks the walk lost is the hold's integral (exact: L + 1 beats in all); held, nothing moves at all
    const walked = inTw
      ? (held && prevBeats >= c.twB0 ? 0 : db > 0 && db < 1 ? Math.max(0, 1 - (twHoldInt(twU, c.twL) - twHoldInt(prevBeats - c.twB0, c.twL)) / db) : gate)
      : db > 0 && db < 1 && shown
        ? Math.max(0, 1 - (stopLoss(W.seed, c.i, n, prevBeats, beats, bpb) + pauseLoss(c.pauseFrom, prevBeats, beats)) / db) : gate;
    const free = cps * dt * walked;   // then pulled toward the grid from where the free step lands
    // no pull while it twerks: the hold's exact loss brings it back onto the grid (the pull would pick the nearest step)
    const dc = free + wrapTo(gridGoal + c.phase - (c.cyc + free), 0.25) * pull * (inTw ? 0 : gate);
    c.cyc += dc;
    c.x = frac(c.x + c.dir * strideW(c.size, aspect) * dc);
    const leg = frac(c.cyc);
    // the claws: at rest with the silence's sway; the beat's snaps and the kicks' snaps, mixed by the beat's weight
    const sway = CLAW.SWAY * (1 - act) * (0.5 + 0.5 * Math.sin(2 * Math.PI * (t / CLAW.SWAY_S + c.swayPh)));
    const rest = CLAW.REST + sway, ready = rest + (CLAW.READY - CLAW.REST) * act;
    const kickAge = t - c.kickAt;
    // a crab that shakes does not clack: claws at rest, no spark, eyes ahead, while it is turned or turning
    const sL = held ? 0 : sparkOf(W, c, true, kickAge), sR = held ? 0 : sparkOf(W, c, false, kickAge);
    // the wave and the stop raise the claws; so does a twerking neighbour (while its back is turned)
    c.waveRaise = c.waveAt === null ? 0 : waveBump(t - c.waveAt);
    let raise = Math.max(c.stop, c.waveRaise);
    if (c.nbB0 !== null) {
      if (beats - c.nbB0 > twHoldBeats(c.nbL)) { c.nbB0 = null; c.nbL = 0; }
      else raise = Math.max(raise, twerkAt(beats - c.nbB0, c.nbL, W.pose).back);
    }
    const bounce = Math.min(ENV.BOUNCE_CAP, LEGS.STEP_BOB * (0.5 - 0.5 * Math.cos(4 * Math.PI * leg)) * gate * Math.abs(c.dir) +
      ENV.BASS * W.bass + btHop * Math.max(sL, sR));
    const eye = held ? 0 : clampN(EYE.LEAN * c.dir + EYE.BOB * Math.sin(4 * Math.PI * leg) * gate, -1, 1);
    writeFloats(W, c, held ? rest : clawOf(W, c, true, rest, kickAge, ready), held ? rest : clawOf(W, c, false, rest, kickAge, ready), sL, sR, hue, ENV.GLINT_K * W.highs, bounce, eye, raise);
    // the twerk rides in the 16 floats (the interface): RAISE = −twBack, and SPARK_L, EYE, SPARK_R its pose (no spark,
    // no eyes while it twerks). At twBack exactly 0 (its first frame, the end of the turn back) it is not twerking
    if (held) {
      const P = twerkAt(twU, c.twL, W.pose), f = c.f;
      if (P.back > 0) { f[TW_SLOT.BACK] = -P.back; f[TW_SLOT.DROP] = P.drop; f[TW_SLOT.TIP] = P.tip; f[TW_SLOT.BODY] = P.body; }
    }
    if (!shown) continue;
    if (c.f[LAYOUT.RAISE] < 0) twerking++;
    rowsMask |= 1 << c.row;
    if (sL > 0 || sR > 0) sparks++;
    if (c.stop > 0.5) stopped++;
    if (c.turn) turning = 1;
    if (c.waveRaise > 0) waving = 1;
    if (mix >= 0.5 ? setP[c.i] : (W.lastKickSet && W.lastKickSet[c.i] && !held)) snapping++;
  }
  const M = W.metrics;
  M.crabs = n; M.rows = popcount(rowsMask); M.snapping = snapping; M.share = W.facing ? snapping / W.facing : 0; M.sparks = sparks;
  M.stopped = stopped; M.turning = turning; M.wave = W.wave || waving ? 1 : 0; M.division = 4 * div; M.hue = hue;
  M.w = w; M.gain = gain; M.section = section;
  M.twerking = twerking; M.twerkStarts = W.twStarts; M.everybody = W.evB0 !== null ? 1 : 0;
  return M;
}

export function pack(W, out) {
  let k = 0;
  for (let q = 0; q < W.drawOrder.length; q++) { const i = W.drawOrder[q]; if (i >= W.n) continue; out.set(W.crabs[i].f, k * CRAB_FLOATS); k++; }
  return k;
}
