// 29 · Neon Tunnel: the maths, apart from the drawing (node runs this file; qa/runner/test/neontunnel29.test.mjs checks
// it). The scene (29-neon-tunnel.mjs) draws what these say: the bent tunnel (near rings stay round the viewer, far
// rings slide to the turn and the far end stays in sight), the eased target with its comfort caps, the
// banking roll and the view width, the rings locked to the beat at each speed, the seeded path and the change knob,
// the kicks as electric impulses on a few rings, the colour runs and sets, the ring shapes and the knobs. No clock or
// unseeded random source here. Brief: docs/done/CELLULAR_VIZ_BRIEF_NEON_TUNNEL.md (#329), part 1 (the scene, its own path
// and the turn knob) and part 3 (the change knob, the impulses).

const TAU = 2 * Math.PI;
export const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// ---------------------------------------------------------------- the tunnel (units: its radius R = 1)
export const TUN = {
  L: 2,            // ring spacing
  F0: 1.35,        // focal length (screen half-height 1)
  Z_MAX: 60,       // the depth search stops here (the hole at the far end)
  NEAR: [1.5, 5],  // rings fade in between these depths, so nothing sweeps the frame's edge brightly
  FOG: 16,
  RUN: 4,          // rings per colour run
};

// ---------------------------------------------------------------- comfort (the brief's limits, as numbers)
// The target (x, y in -1..1, screen half-widths and half-heights) moves at most TURN_RATE_MAX a second and changes
// speed by at most TURN_ACC_MAX a second², whatever the input does. The view rolls into the turn by at most ROLL_MAX
// (15 degrees) and at most ROLL_RATE_MAX a second. The view widens (the build) by at most WIDEN_MAX, at most
// WIDEN_RATE_MAX a second. TURN_RATE_MAX is 0.35 again (1 Dec): #362 lowered it to 0.15 because at the fastest change
// step with the turn knob at the top the sweep of the rings failed the general flash gate (worst 51 %; 0.2 failed at
// 26.5 %, 0.15 passed at 18.5 %, measured on the box in #355 and #357). That setting is a knob end, and since #417
// knob ends are reported, not gated (the user's rule: light, flash and GPU gates bind at the middle setting only).
export const COMFORT = {
  TURN_RATE_MAX: 0.35, TURN_ACC_MAX: 0.6, TURN_TAU: 1.2,
  ROLL_MAX: 15 * Math.PI / 180, ROLL_RATE_MAX: 10 * Math.PI / 180, ROLL_GAIN: 0.3,
  WIDEN_MAX: 0.12, WIDEN_RATE_MAX: 0.06,
};
// one step of the eased target: s = { x, y, vx, vy }, goal { x, y }
export function easeTarget(s, goal, dt) {
  const d = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0));
  const gx = clampN(Number.isFinite(goal.x) ? goal.x : 0, -1, 1), gy = clampN(Number.isFinite(goal.y) ? goal.y : 0, -1, 1);
  let wx = (gx - s.x) / COMFORT.TURN_TAU, wy = (gy - s.y) / COMFORT.TURN_TAU;   // the velocity it would like
  const wl = Math.hypot(wx, wy);
  if (wl > COMFORT.TURN_RATE_MAX) { wx *= COMFORT.TURN_RATE_MAX / wl; wy *= COMFORT.TURN_RATE_MAX / wl; }
  let ax = wx - s.vx, ay = wy - s.vy;
  const al = Math.hypot(ax, ay), amax = COMFORT.TURN_ACC_MAX * d;
  if (al > amax) { ax *= amax / al; ay *= amax / al; }
  const vx = s.vx + ax, vy = s.vy + ay;
  return { x: clampN(s.x + vx * d, -1, 1), y: clampN(s.y + vy * d, -1, 1), vx, vy };
}
export const rollTarget = x => clampN(-COMFORT.ROLL_GAIN * (Number.isFinite(x) ? x : 0), -COMFORT.ROLL_MAX, COMFORT.ROLL_MAX);
export function stepToward(cur, target, rateMax, dt) {
  const d = Math.max(0, Number.isFinite(dt) ? dt : 0), m = rateMax * d;
  return cur + clampN(target - cur, -m, m);
}
export const rollStep = (roll, x, dt) => clampN(stepToward(roll, rollTarget(x), COMFORT.ROLL_RATE_MAX, dt), -COMFORT.ROLL_MAX, COMFORT.ROLL_MAX);
export const widenStep = (w, target, dt) => clampN(stepToward(w, clampN(target, 0, COMFORT.WIDEN_MAX), COMFORT.WIDEN_RATE_MAX, dt), 0, COMFORT.WIDEN_MAX);

// ---------------------------------------------------------------- the bend
// On screen (q units: x times the aspect, y as is) the ring at depth z is centred at c(z) = tq·f(z) with radius F·R/z.
// f(z) = 1 − 1/√(1 + u²), u = z·|tq| / (BEND_M·F): 0 at the viewer, rising smoothly to 1 far away, so the rings nest
// off-centre toward the turn and the far end sits on the target. It is also the least bend that keeps the far end in
// sight: |tq − c(z)| = |tq|/√(1 + u²) < BEND_M·F/z for every z, inside every ring (BEND_M < 1/1.155 keeps that true
// for the hexagon too). A straight bend into a corner would hide it behind the near wall.
export const BEND_M = 0.8;
export const toQ = (t, aspect) => [t.x * aspect, t.y];
export function bendF(z, tqLen, F) { const u = Math.max(0, z) * Math.max(0, tqLen) / (BEND_M * F); return 1 - 1 / Math.sqrt(1 + u * u); }
export const ringCentre = (tq, z, F) => { const f = bendF(z, Math.hypot(tq[0], tq[1]), F); return [tq[0] * f, tq[1] * f]; };
export const ringRadius = (z, F, R = 1) => F * R / Math.max(1e-6, z);
// the cross-section's norm (homogeneous of degree 1): 0 circle, 1 rounded square, 2 hexagon; morph mixes two
export const SHAPES = ['circle', 'rounded square', 'hexagon'];
export function shapeNorm(x, y, k) {
  const ax = Math.abs(x), ay = Math.abs(y);
  if (k === 1) return Math.pow(Math.pow(ax, 5) + Math.pow(ay, 5), 1 / 5);
  if (k === 2) return Math.max(ax * 0.8660254 + ay * 0.5, ay) / 0.8660254;
  return Math.hypot(ax, ay);
}
export const normMix = (x, y, a, b, m) => shapeNorm(x, y, a) * (1 - m) + shapeNorm(x, y, b) * m;
// ---------------------------------------------------------------- the shape morph
// A new ring shape morphs in over MORPH_BARS bars, eased by smootherstep (zero slope and zero acceleration at both
// ends): the user asked for smoother (29 Nov; it was one bar, linear, and a shape due mid-morph jumped back to the old
// one). Still a blend of two shapes (normMix). The progress comes from the clock's bars, so it is the same at any
// frame rate. A shape that comes due mid-morph (a section, button 2, QA) waits until the morph has finished, then
// morphs in from where the picture is: the drawn shape never steps back.
export const MORPH_BARS = 4;
export const smoother01 = u => { const x = clamp01(u); return x * x * x * (x * (6 * x - 15) + 10); };
export const morphCreate = (shape = 0) => ({ a: shape, b: shape, at: -Infinity, m: 1, want: shape, dueAt: -Infinity, lastBars: null, n: 0, started: null, dur: [] });
// one frame at `bars` wanting shape `want` (`due`: the bar it came due, e.g. the section line; default now). On a seek
// (back, or ahead by more than a bar) the morph keeps its progress: its start moves with the clock.
export function morphStep(S, bars, want, due = bars) {
  const b = Number.isFinite(bars) ? bars : 0, w = SHAPES[want] !== undefined ? want : S.want;
  if (S.lastBars !== null) {
    const d = b - S.lastBars;
    if (d < 0 || d > 1) { S.at += d; S.dueAt += d; if (S.started !== null) S.started += d; }
  }
  S.lastBars = b;
  // a due point more than half a bar back (after a seek) counts from now, so a morph never starts half done
  if (w !== S.want) { S.want = w; S.dueAt = Number.isFinite(due) && due <= b && b - due < 0.5 ? due : b; }
  const end = S.at + MORPH_BARS;
  if (b >= end && S.started !== null) { S.dur.push(b - S.started); if (S.dur.length > 16) S.dur.shift(); S.started = null; }   // as measured in frames
  if (b >= end && S.want !== S.b) {
    // the next morph starts where the last one ended or where its shape came due, whichever is later
    S.a = S.b; S.b = S.want; S.at = Math.max(end, S.dueAt); S.started = b; S.n++;
  }
  S.m = Number.isFinite(S.at) ? smoother01((b - S.at) / MORPH_BARS) : 1;
  return S;
}
export const morphing = S => S.m < 1;

// the wall's depth for a pixel q (as the shader finds it): the first z where z·N(q − c(z)) reaches F·R
export function wallDepth(q, tq, F, R = 1, a = 0, b = 0, m = 0) {
  const h = z => { const c = ringCentre(tq, z, F); return z * normMix(q[0] - c[0], q[1] - c[1], a, b, m) - F * R; };
  let z0 = 0.3, prev = z0;
  if (h(z0) >= 0) return z0;
  for (let k = 1; k <= 15; k++) {
    const z = 0.3 * Math.pow(TUN.Z_MAX / 0.3, k / 15);
    if (h(z) >= 0) { let lo = prev, hi = z; for (let i = 0; i < 7; i++) { const mid = 0.5 * (lo + hi); if (h(mid) >= 0) hi = mid; else lo = mid; } return 0.5 * (lo + hi); }
    prev = z;
  }
  return TUN.Z_MAX;
}

// ---------------------------------------------------------------- where the target comes from (part 1: path and knob)
// The seeded path visits the centre, the sides, the top and the corners: one waypoint a section, a slow wobble inside
// it. The turn knob scales it: 0 a straight tunnel, 1 the corners. A pointer (part 2: { x, y, t }) younger than
// POINTER_STALE_S wins; older, the ride glides back to its own path (the easing above does the gliding).
export const WAYPOINTS = [[0, 0], [-0.85, 0], [0.85, 0], [0, 0.75], [0, -0.6], [-0.85, 0.75], [0.85, 0.75], [-0.85, -0.6], [0.85, -0.6]];
export const SECTION_BARS = 16, BUILD_BARS = 4, POINTER_STALE_S = 2;
export function mulberry32(a) {
  let s = a >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const hash3 = (a, b, c) => (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(c | 0, 83492791)) >>> 0;
export function sectionPlan(seed, n) {   // the section's waypoint, ring shape and colour seed
  const r = mulberry32(hash3(seed, n, 2711));
  const wp = n % 3 === 0 ? 0 : 1 + Math.floor(r() * (WAYPOINTS.length - 1));   // every third section comes back to the centre
  const shape = r() < 0.5 && n > 0 ? Math.floor(r() * SHAPES.length) : 0;
  return { wp, shape, colourSeed: Math.floor(r() * 1e6) };
}
export function pathTarget(seed, bars, turn) {
  const b = Number.isFinite(bars) ? Math.max(0, bars) : 0, n = Math.floor(b / SECTION_BARS), p = WAYPOINTS[sectionPlan(seed, n).wp];
  const k = clamp01(turn), wob = 0.08 * k;
  return { x: clampN(k * p[0] + wob * Math.sin(TAU * b / 7.3), -1, 1), y: clampN(k * p[1] + wob * Math.sin(TAU * b / 11.1 + 1.3), -1, 1) };
}
export function pickTarget(pointer, tNow, own) {
  if (pointer && Number.isFinite(pointer.x) && Number.isFinite(pointer.y) && Number.isFinite(pointer.t) && tNow - pointer.t <= POINTER_STALE_S && tNow >= pointer.t)
    return { x: clampN(pointer.x, -1, 1), y: clampN(pointer.y, -1, 1), from: 'pointer' };
  return { x: own.x, y: own.y, from: 'path' };
}
export const inBuild = bars => { const b = ((Math.floor(bars) % SECTION_BARS) + SECTION_BARS) % SECTION_BARS; return b >= SECTION_BARS - BUILD_BARS; };

// ---------------------------------------------------------------- the ride on the beat
// The speed knob picks rings per beat: 0.5, 1 or 2, so the ride stays on the grid. The ride's phase (rings travelled)
// follows the beats and is pulled back onto the grid (phase ≡ beats × rate) whenever the beat is confident; with no
// beat it drifts calmly in seconds.
export const RATES = [0.5, 1, 2];
export const rateOf = k => RATES[Math.min(2, Math.floor(clamp01(k) * 3))];
export const RIDE = { RATE_TAU: 0.4, ALIGN_TAU: 0.5, DRIFT: 0.6 };
const wrapHalf = x => x - Math.round(x);
export function rideStep(st, { dB, dt, beats, w, rateWant, act }) {
  const d = Math.max(0, Number.isFinite(dt) ? dt : 0), ww = clamp01(w);
  const rate = st.rate + (rateWant - st.rate) * (1 - Math.exp(-d / RIDE.RATE_TAU));
  let phase = st.phase + ww * rate * Math.max(0, dB) + (1 - ww) * RIDE.DRIFT * (0.3 + 0.7 * clamp01(act)) * d;
  // back onto the grid once the speed has settled (while it eases, beats × rate turns too fast to follow)
  if (ww > 0.5 && Number.isFinite(beats) && Math.abs(rate - rateWant) < 0.01) phase -= wrapHalf(phase - beats * rateWant) * Math.min(1, d / RIDE.ALIGN_TAU);
  return { rate, phase };
}

// ---------------------------------------------------------------- the change knob (part 3)
// The ride's own path takes a new target every CHANGE.STEPS bars (0: hold where it is); knob 4 snaps to the six steps.
// A change starts on a bar line that is a multiple of its step (so at 16 it falls on the section lines, today's path),
// and the goal glides from where it was to the new waypoint over GLIDE × the gap (smoothstep). The easing and its
// comfort caps above still sit between that goal and the view: at the fast end the ride may not arrive before the next
// change, by design. A pointer from outside wins over all of it (pickTarget), so then the knob does nothing.
export const CHANGE = { STEPS: [0, 16, 8, 4, 2, 1], GLIDE: 0.5, DEFAULT: 0.25, CATCH_UP: 64 };
export const changeIndex = k => Math.min(CHANGE.STEPS.length - 1, Math.floor(clamp01(k) * CHANGE.STEPS.length));
export const changeEvery = k => CHANGE.STEPS[changeIndex(k)];
// the waypoint a change at bar `bar` goes to: on a section line the section's own (part 1's path), else a seeded other one
export function changeWaypoint(seed, bar, prevWp) {
  if (bar % SECTION_BARS === 0) return sectionPlan(seed, bar / SECTION_BARS).wp;
  const r = mulberry32(hash3(seed, bar, 4409)), n = WAYPOINTS.length;
  let wp = Math.floor(r() * n);
  if (wp === prevWp) wp = (wp + 1 + Math.floor(r() * (n - 1))) % n;
  return wp;
}
export const smooth01 = u => { const x = clamp01(u); return x * x * (3 - 2 * x); };
export const glide = (from, to, u) => { const s = smooth01(u); return [from[0] + (to[0] - from[0]) * s, from[1] + (to[1] - from[1]) * s]; };
export const changeCreate = () => ({ at: null, from: null, to: null, gap: SECTION_BARS, lastBar: null, lastBars: null, n: 0, gaps: [], offBarMax: 0, lastAt: null });
function changePoint(C, b) { return glide(C.from, WAYPOINTS[C.to], (b - C.at) / Math.max(1e-9, C.gap * CHANGE.GLIDE)); }
// one frame of the schedule at `bars` with a step of `every` bars (0 hold); returns the unscaled goal and the change
export function changeStep(C, seed, bars, every) {
  const b = Number.isFinite(bars) ? Math.max(0, bars) : 0, bar = Math.floor(b), ev = CHANGE.STEPS.includes(every) ? every : SECTION_BARS;
  if (C.to === null || b < C.lastBars - 1e-9 || bar - C.lastBar > CHANGE.CATCH_UP) {   // a fresh start, a seek back or far ahead
    const g = ev || SECTION_BARS, at = Math.floor(bar / g) * g;
    Object.assign(C, { at, to: changeWaypoint(seed, at, -1), gap: g, lastBar: bar, lastAt: null });
    C.from = WAYPOINTS[C.to].slice();
  } else if (bar > C.lastBar && ev > 0) {
    // the newest bar line of this step since the last frame; more than one bar skipped is a seek: change, but the
    // gap and the lateness are not the schedule's
    const L = Math.floor(bar / ev) * ev, seek = bar - C.lastBar > 1;
    if (L > C.lastBar) {
      const from = changePoint(C, L);
      if (!seek && C.lastAt !== null && C.gap === ev) { C.gaps.push(L - C.lastAt); if (C.gaps.length > 64) C.gaps.shift(); }
      if (!seek) C.offBarMax = Math.max(C.offBarMax, b - L);
      Object.assign(C, { from, to: changeWaypoint(seed, L, C.to), at: L, gap: ev, lastAt: seek ? null : L }); C.n++;
    }
    C.lastBar = bar;
  } else C.lastBar = Math.max(C.lastBar, bar);
  C.lastBars = b;
  const p = changePoint(C, b);
  return { x: p[0], y: p[1], wp: C.to, at: C.at, every: ev };
}
// the goal the turn knob scales (0 straight, 1 the corners), with part 1's slow wobble while the ride changes at all
export function changeTarget(point, bars, turn, every) {
  const b = Number.isFinite(bars) ? Math.max(0, bars) : 0, k = clamp01(turn), wob = every > 0 ? 0.08 * k : 0;
  return { x: clampN(k * point.x + wob * Math.sin(TAU * b / 7.3), -1, 1), y: clampN(k * point.y + wob * Math.sin(TAU * b / 11.1 + 1.3), -1, 1) };
}

// ---------------------------------------------------------------- the beat gain
// g = clock.beatGain(?beatKnob) (1 untouched, 0 the knob down, 3 its top) or ?beatGain: it scales the impulses' light
// (0.9 at g 1, capped at 1.8; the cap limits the coefficient, the envelope multiplies it: no flat top) and their count.
export const BEAT = { G_MAX: 3, KICK: 0.9, KICK_CAP: 1.8 };
const clampG = g => clampN(g, 0, BEAT.G_MAX);
export function beatGainOf(clock, n, fixed) {
  if (fixed !== null && fixed !== undefined && fixed !== '' && Number.isFinite(+fixed)) return clampG(+fixed);
  if (!clock || typeof clock.beatGain !== 'function') return 1;
  let g = null; try { g = clock.beatGain(n); } catch (e) { g = null; }
  return g === null || g === undefined || !Number.isFinite(+g) ? 1 : clampG(+g);
}
// the impulse's jag (how far the arc's zig-zag strays from its ring, ±0.13 of the ring spacing in the shader) grows with
// g above 1: 1× up to g 1, linearly to 3× (±0.39) at the top of the knob, g 3 (the user, 29 Nov: "3× bigger on the max
// knob value"). Taken when an impulse fires and carried with it; the light, the counts and the caps do not change.
export const JAG = { BASE: 0.13, MAX: 3 };
export const jagScale = g => { const gg = Number.isFinite(g) ? clampG(g) : 1; return Math.min(JAG.MAX, Math.max(1, 1 + (JAG.MAX - 1) * (gg - 1) / (BEAT.G_MAX - 1))); };
export const beatTerms = g => { const gg = Number.isFinite(g) ? clampG(g) : 1; return { g: gg, kick: Math.min(BEAT.KICK_CAP, BEAT.KICK * gg) }; };

// ---------------------------------------------------------------- the beat as electric impulses (part 3)
// On each kick a few of the SPAN rings ahead fire (positions counted from the first ring past Z_START): 2 to 5 of them,
// spread along the tunnel (one per equal stretch of it, the last slot of each stretch left out, so no two are
// neighbours), picked from the seed and the beat number, never the same pattern as the beat before. The first beat of
// a bar fires a chain instead: 3 or 4 rings in a row, one after the other. Hats and highs throw sparks: part of one ring.
// An impulse is an arc from one point racing both ways round its ring: one rise and one fall, about a fifth of a second.
export const IMP = {
  SPAN: 16, Z_START: 4, MAX: 14, MIN: 2, TOP: 5, G_ON: 0.02,
  ATTACK_S: 0.012, DECAY_S: 0.055, GLOW: 0.18, GLOW_S: 0.14, LIFE_S: 0.35, RACE_S: 0.09,
  CHAIN: [3, 4], CHAIN_STEP_S: 0.05, CHAIN_FROM: 6,
  SPARK: 0.45, SPARK_REACH: [0.35, 0.9], SPARK_RACE_S: 0.04,
  ENERGY_ON: 0.45, ENERGY_GAP_S: 0.2, HIGHS_ON: 0.35, HIGHS_GAP_S: 0.12,
};
const impRaw = age => (age >= 0 && Number.isFinite(age) ? (1 - Math.exp(-age / IMP.ATTACK_S)) * ((1 - IMP.GLOW) * Math.exp(-age / IMP.DECAY_S) + IMP.GLOW * Math.exp(-age / IMP.GLOW_S)) : 0);
const IMP_PEAK = (() => { let p = 0; for (let i = 0; i <= 4000; i++) p = Math.max(p, impRaw(i * IMP.LIFE_S / 4000)); return p; })();
export const impulseEnv = age => (age >= 0 && age < IMP.LIFE_S ? impRaw(age) / IMP_PEAK : 0);
// the arc's half-width: from 0 to `reach` radians (π: the whole ring) in raceS, decelerating
export const impulseFront = (age, reach = Math.PI, raceS = IMP.RACE_S) => { const u = clamp01(age / raceS); return reach * (1 - (1 - u) * (1 - u)); };
// the absolute index of the first ring ahead of the viewer beyond z, at ride phase p (rings travelled)
export const firstRingAhead = (p, z = IMP.Z_START) => Math.ceil(p + z / TUN.L);
// how many rings a kick fires at gain g (h in 0..1 from the hash): 0 at g 0, 2 or 3 at g 1, 5 at the top
export function impulseCount(g, h) {
  const gg = Number.isFinite(g) ? clampG(g) : 1;
  if (!(gg > IMP.G_ON)) return 0;
  const e = gg <= 1 ? 2 + 0.5 * gg : 2.5 + 1.25 * (gg - 1);
  return clampN(Math.floor(e + clamp01(h) * 0.999999), IMP.MIN, IMP.TOP);
}
const countHash = (seed, beat) => mulberry32(hash3(seed, beat, 5501))();
function pickRaw(seed, beat, c, salt, S) {
  const r = mulberry32(hash3(seed, beat, 7717 + 131 * salt)), out = [];
  for (let i = 0; i < c; i++) { const lo = Math.floor(i * S / c), hi = Math.floor((i + 1) * S / c); out.push(lo + Math.floor(r() * Math.max(1, hi - 1 - lo))); }
  return out;
}
const sameRings = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const PICK_TRIES = 6;
// the rings one kick fires (positions 0..SPAN-1 ahead, ascending): { count, rings }
export function kickPick(seed, beat, g, S = IMP.SPAN) {
  const c = impulseCount(g, countHash(seed, beat));
  if (c === 0) return { count: 0, rings: [] };
  const cp = impulseCount(g, countHash(seed, beat - 1)), prev = [];
  if (cp === c) for (let s = 0; s < PICK_TRIES; s++) prev.push(pickRaw(seed, beat - 1, cp, s, S));
  for (let s = 0; s < PICK_TRIES; s++) { const p = pickRaw(seed, beat, c, s, S); if (!prev.some(q => sameRings(p, q))) return { count: c, rings: p }; }
  const p = pickRaw(seed, beat, c, 0, S); p[c - 1] += 1;   // the last stretch never yields its last slot, so this is new
  return { count: c, rings: p };
}
// the bar's chain: len rings in a row from `start`, each CHAIN_STEP_S after the one before
export function barChain(seed, bar, g) {
  if (!(clampG(Number.isFinite(g) ? g : 1) > IMP.G_ON)) return { start: 0, len: 0, rings: [], delays: [] };
  const r = mulberry32(hash3(seed, bar, 3313)), len = r() < 0.5 ? IMP.CHAIN[0] : IMP.CHAIN[1], start = Math.floor(r() * (IMP.CHAIN_FROM - 1));
  return { start, len, rings: Array.from({ length: len }, (_, i) => start + i), delays: Array.from({ length: len }, (_, i) => i * IMP.CHAIN_STEP_S) };
}
export const hasNeighbours = rings => rings.some((x, i) => i > 0 && x - rings[i - 1] < 2);
export const impulsesCreate = () => ({ list: [], kicks: 0, rings: 0, perKickMin: null, perKickMax: 0, scatterMin: null, scatterMax: 0, neighbours: 0, chains: 0, chainMin: null, chainMax: 0,
  sparks: 0, jagMax: 0, fromEnergy: 0, prevKick: 0, lastEnergyAt: -1e9, prevHighs: 0, lastHighsAt: -1e9, energyN: 0, peak: 0 });
function impPush(I, o) { I.list.push(o); if (!o.fixed) I.jagMax = Math.max(I.jagMax, o.js); while (I.list.length > IMP.MAX) I.list.shift(); }
// a kick at t0 (beat number `beat`, `bpb` beats a bar) with weight amp: the scatter, or on a bar's first beat the chain
export function fireKick(I, { seed, beat, bpb = 4, t0, phase, amp, g }) {
  const a = clamp01(amp), k0 = firstRingAhead(phase);
  if (!(a > 0.02) || !Number.isFinite(t0) || !Number.isFinite(beat)) return 0;
  const r = mulberry32(hash3(seed, beat, 9001)), down = ((beat % bpb) + bpb) % bpb === 0;
  let n = 0; const js = jagScale(g);
  if (down) {
    const ch = barChain(seed, Math.floor(beat / bpb), g); let th = r() * TAU;
    ch.rings.forEach((p, i) => { impPush(I, { t0: t0 + ch.delays[i], k: k0 + p, amp: a, th, reach: Math.PI, race: IMP.RACE_S, jag: r() * 97, js }); th += 0.6 + 0.8 * r(); });
    n = ch.len; if (n) { I.chains++; I.chainMin = I.chainMin === null ? n : Math.min(I.chainMin, n); I.chainMax = Math.max(I.chainMax, n); }
  } else {
    const pk = kickPick(seed, beat, g);
    for (const p of pk.rings) impPush(I, { t0, k: k0 + p, amp: a, th: r() * TAU, reach: Math.PI, race: IMP.RACE_S, jag: r() * 97, js });
    n = pk.count; if (hasNeighbours(pk.rings)) I.neighbours++;
    if (n) { I.scatterMin = I.scatterMin === null ? n : Math.min(I.scatterMin, n); I.scatterMax = Math.max(I.scatterMax, n); }
  }
  if (n) { I.kicks++; I.rings += n; I.perKickMin = I.perKickMin === null ? n : Math.min(I.perKickMin, n); I.perKickMax = Math.max(I.perKickMax, n); }
  return n;
}
// a hat or a burst of highs: a short arc on one ring
export function fireSpark(I, { seed, n, t0, phase, amp, g }) {
  const a = clamp01(amp);
  if (!(a > 0.02) || !Number.isFinite(t0) || !(clampG(Number.isFinite(g) ? g : 1) > IMP.G_ON)) return false;
  const r = mulberry32(hash3(seed, n, 6143)), [r0, r1] = IMP.SPARK_REACH;
  impPush(I, { t0, k: firstRingAhead(phase) + Math.floor(r() * IMP.SPAN), amp: a * IMP.SPARK, th: r() * TAU, reach: r0 + (r1 - r0) * r(), race: IMP.SPARK_RACE_S, jag: r() * 97, js: jagScale(g) });
  I.sparks++;
  return true;
}
// the section's one bright ring (part 1's, kept): a whole-ring impulse on the first ring ahead, not the beat knob's
export function fireSection(I, t0, phase) { impPush(I, { t0, k: firstRingAhead(phase), amp: 1, th: 0, reach: Math.PI, race: IMP.RACE_S, jag: 11, js: 1, fixed: true }); }
export function energyOnset(I, kick, t) {
  const k = Number.isFinite(kick) ? kick : 0, on = k > IMP.ENERGY_ON && I.prevKick <= IMP.ENERGY_ON && t - I.lastEnergyAt >= IMP.ENERGY_GAP_S;
  I.prevKick = k; if (on) I.lastEnergyAt = t;
  return on;
}
export function highsOnset(I, highs, t) {
  const h = Number.isFinite(highs) ? highs : 0, on = h > IMP.HIGHS_ON && I.prevHighs <= IMP.HIGHS_ON && t - I.lastHighsAt >= IMP.HIGHS_GAP_S;
  I.prevHighs = h; if (on) I.lastHighsAt = t;
  return on;
}
// the impulses as the shader reads them: MAX × [ring (relative to kBase), brightness, origin angle, arc half-width]
// and MAX × [jag seed, jag scale (from the gain when it fired), 0, 0]
export function impulseUniforms(I, t, terms, kBase, out = new Float32Array(4 * IMP.MAX), out2 = new Float32Array(4 * IMP.MAX)) {
  I.list = I.list.filter(o => t - o.t0 < IMP.LIFE_S);
  out.fill(0); out2.fill(0);
  let peak = 0, lit = 0;
  I.list.forEach((o, i) => {
    const age = t - o.t0, e = age < 0 ? 0 : (o.fixed ? 1 : terms.kick) * impulseEnv(age) * o.amp;
    out[4 * i] = o.k - kBase; out[4 * i + 1] = e; out[4 * i + 2] = o.th; out[4 * i + 3] = age < 0 ? 0 : impulseFront(age, o.reach, o.race);
    out2[4 * i] = o.jag; out2[4 * i + 1] = o.js ?? 1;
    if (e > 0.01) lit++;
    peak = Math.max(peak, e);
  });
  I.peak = Math.max(I.peak, peak);
  return { u: out, u2: out2, peak, lit, n: I.list.length };
}

// ---------------------------------------------------------------- colour: runs of rings, the colour sets (button 3)
// pink #ff2e88, cyan #22e6ff, orange #ff8a1f; accent white-blue #dff6ff (the far glow and the impulses' cores); walls
// violet-black #07030f. Part 3: the colour knob gave way to the change knob; button 3 steps through COLOUR_SETS (the
// hue weights of a run: pink, cyan, orange). Set 0 is part 1's default look (the knob in the middle: orange a sixth).
// The runs still change by themselves at every section (a new colour seed).
export const HEX = { pink: '#ff2e88', cyan: '#22e6ff', orange: '#ff8a1f', accent: '#dff6ff', wall: '#07030f' };
export const lin = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
export function runColour(colourSeed, run, colourKnob) {   // 0 pink, 1 cyan, 2 orange (part 1's knob, kept for set 0)
  const r = mulberry32(hash3(colourSeed, run, 97)), a = r(), b = r();
  if (b < clamp01(colourKnob) / 3) return 2;
  return a < 0.5 ? 0 : 1;
}
export const COLOUR_SETS = [
  { name: 'pink and cyan, a little orange', w: [5, 5, 2] },
  { name: 'pink and cyan', w: [1, 1, 0] },
  { name: 'all three', w: [1, 1, 1] },
  { name: 'pink and orange', w: [1, 0, 1] },
];
export const colourSetOf = i => ((Math.round(Number.isFinite(i) ? i : 0) % COLOUR_SETS.length) + COLOUR_SETS.length) % COLOUR_SETS.length;
export function runColourSet(colourSeed, run, set) {
  const w = COLOUR_SETS[colourSetOf(set)].w, sum = w[0] + w[1] + w[2], x = mulberry32(hash3(colourSeed, run, 197))() * sum;
  return x < w[0] ? 0 : x < w[0] + w[1] ? 1 : 2;
}

// ---------------------------------------------------------------- silence, no-beat, knobs (as 28 and 18 b)
export const ACT = { ENERGY_K: 1.6, ATTACK_S: 0.4, RELEASE_S: 3.0, GLOW_MIN: 0.5 };
export const activityTarget = (w, level) => clamp01(w) + (1 - clamp01(w)) * clamp01((Number.isFinite(level) ? level : 0) * ACT.ENERGY_K);
export function activityStep(a, target, dt) {
  const x = clamp01(a), tg = clamp01(target), d = Math.max(0, Number.isFinite(dt) ? dt : 0);
  return x + (tg - x) * (1 - Math.exp(-d / (tg > x ? ACT.ATTACK_S : ACT.RELEASE_S)));
}
export const glowOf = a => ACT.GLOW_MIN + (1 - ACT.GLOW_MIN) * clamp01(a);
export const PICK_EPS = 0.02;
export const pickupCreate = () => ({ snap: null, live: {} });
export function pickup(p, n, knobs) {
  const k = Math.round(+n);
  if (!p || !(k >= 1 && k <= 8) || !Array.isArray(knobs)) return null;
  const val = x => (x !== null && x !== undefined && Number.isFinite(+x) ? clamp01(+x) : null);
  if (p.snap === null) { if (!knobs.some(x => val(x) !== null)) return null; p.snap = Array.from({ length: 8 }, (_, i) => val(knobs[i])); }
  const v = val(knobs[k - 1]);
  if (p.live[k]) return v;
  if (v === null) return null;
  const v0 = p.snap[k - 1];
  if (v0 === null || Math.abs(v - v0) > PICK_EPS) { p.live[k] = true; return v; }
  return null;
}
export function knobOr(clock, p, n, fallback) {
  const k = Math.round(+n);
  if (k >= 1 && k <= 8 && clock) {
    let all = null;
    try { all = Array.isArray(clock.knobs) ? clock.knobs : null; } catch (e) { all = null; }
    const v = all ? pickup(p, k, all) : null;
    if (v !== null && v !== undefined) return v;
  }
  return clamp01(fallback);
}
