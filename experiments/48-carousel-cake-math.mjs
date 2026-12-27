// 48 · Carousel Cake: pure choreography, geometry profiles, palettes and beat/no-beat state, apart from WebGL and
// three.js (node runs it directly in qa/runner/test/carbon48.test.mjs).
//
// A 16-bar (64-beat) section cycle loops seamlessly (beat 64 is beat 0):
//   0..16   (bars 1-4,  'carousel')  stacked counter-rotating patisserie carousel; seams warm and loosen in bar 4
//   16..32  (bars 5-8,  'levitate')  the drop: the three tiers levitate apart vertically, unveiling pistachio & cherry
//                                    inner cores, stretched ganache pillars and orbiting terrace cherry medallions
//   32..48  (bars 9-12, 'waltz')     floating gimballed orrery waltz: counter-precessing tier tilts and weaving satellites
//   48..64  (bars 13-16,'crown')     golden candle cascade and spark shower, settling smoothly back onto the pedestal
//
// Every control has 0.5 as its normal look, and both ends (0 and 1) are intended looks:
//   lift      0 stacked classic 3-tier gateau · 0.5 cycling levitation · 1 high exploded patisserie orrery
//   spin      0 poised cathedral stillness    · 0.5 music-box waltz    · 1 whirling carousel with trailing flames
//   colour    0 moonlit jade & silverberry    · 0.5 midnight amber/teal · 1 hearthside saffron & crimson ember
//   intensity 0 intimate low-key (0.65x)      · 0.5 normal (1.0x)      · 1 radiant showcase (1.35x)
import { cameraClock, turnByBeats, orbitEye, Y_UP, PULL } from './host/camera-kit.js';

export const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
export const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  if (a === b) return x >= b ? 1 : 0;
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// deterministic 32-bit integer hash (no sin: identical across GPUs and CPUs)
export const hash2 = (a, b) => {
  let x = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15; x = Math.imul(x, 0x846ca68b) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
};
export const unit = (a, b) => hash2(a, b) / 4294967296;

// ---------------------------------------------------------------- structure & seeded drip hemline
export const STAND_Y = 0.50;
export const PLATTER_R = 1.26;
export const TIERS = [
  { r: 1.04, h: 0.46, coreR: 0.63, dir: 1, rate: 1.0, drips: 11, liftK: 0.08 },
  { r: 0.73, h: 0.40, coreR: 0.37, dir: -1, rate: 1.4, drips: 9, liftK: 0.44 },
  { r: 0.45, h: 0.34, coreR: 0, dir: 1, rate: 1.85, drips: 7, liftK: 0.94 },
];
export const STACK_Y = (() => {
  const out = [];
  let y = STAND_Y;
  for (const t of TIERS) { out.push(y); y += t.h; }
  return out;
})();

export const CROWN_TIER = 2;    // crown tier whose 4 cardinal candles run the bar relay and whose drips catch the kick rim glint
export const N_CANDLES = 8;     // 0..3 crown cardinals (beats 1..4), 4..7 middle-terrace intercardinals
export const N_SATELLITES = 4;  // 4 cherry-on-macaron medallions on the middle terrace that lift into orbit
export const N_SPARKS = 56;     // 40 ambient gold-leaf room motes across 16:9 + 16 rising candle/burst sparks
export const nodScaleOf = i => 0.45 + 0.32 * i;

// How far below the top shoulder (0..tier.h) the mirror-glaze curtain hangs at angle a around tier idx.
// Strictly periodic in 2*pi and deterministic from seed.
export function dripDrop(idx, a, seed = 1) {
  const T = TIERS[idx] || TIERS[0];
  const s = Math.max(1, seed | 0);
  const p1 = unit(s, 40 + idx * 7) * Math.PI * 2;
  const p2 = unit(s, 41 + idx * 7) * Math.PI * 2;
  const p3 = unit(s, 42 + idx * 7) * Math.PI * 2;
  const w1 = 0.5 + 0.5 * Math.cos(T.drips * a + p1);
  const w2 = 0.5 + 0.5 * Math.cos(2 * T.drips * a + p2);
  const w3 = 0.5 + 0.5 * Math.cos(3 * a + p3);
  const lob = (0.62 * (w1 ** 2.2) + 0.23 * (w2 ** 3.0) + 0.15 * w3);
  return T.h * clampN(0.11 + 0.54 * lob, 0.09, 0.68);
}

// ---------------------------------------------------------------- the 16-bar (64-beat) cycle & controls
export const BEATS = 64, BARS = BEATS / 4;
export const DROP_BAR = 4, DROP_BEAT = DROP_BAR * 4;
export const cycleBeat = beats => { const b = Number.isFinite(beats) ? beats : 0; return ((b % BEATS) + BEATS) % BEATS; };

export function actAt(cb) {
  if (cb < 16) return 'carousel';
  if (cb < 32) return 'levitate';
  if (cb < 48) return 'waltz';
  return 'crown';
}

// Natural section levitation envelope (0..1) across the 64-beat cycle, smooth and periodic at 0/64:
// subtle loosening in bar 4 (beats 11..16) rising into full levitation across bars 5..13, settling cleanly by beat 63.
export function cycleOpen(cb) {
  const pre = 0.18 * smooth(9, 13.5, cb) * (1 - smooth(13.5, 16, cb));
  const main = smooth(11.5, 16.2, cb) * (1 - smooth(53.5, 61.5, cb));
  const crest = 0.12 * Math.sin(Math.PI * clamp01((cb - 16) / 38)) ** 2;
  return clampN(pre + 0.86 * main + crest, 0, 1);
}

// Waltz gimbal precession envelope (bars 9..13)
export function waltzEnv(cb) {
  return smooth(30, 34.5, cb) * (1 - smooth(47, 52, cb));
}

// Finale crown-spark swell (bars 13..15)
export function crownEnv(cb) {
  return smooth(47.5, 50, cb) * (1 - smooth(57, 61.5, cb));
}

// Controls: every range defaults to 0.5 (the normal look), and both 0 and 1 are distinct, balanced looks.
// `liftRangeOf` is the single mapping used by `openAt` for the drawing and reported on `metrics.lift` for the gates:
//   lift 0 -> { floor: 0, peak: 0 } · lift 0.5 -> { floor: 0, peak: 1 } · lift 1 -> { floor: 0.82, peak: 1.4 }
export const LIFT_OPEN = { MIN: 0, MID: 1, FLOOR_HI: 0.82, MAX: 1.4 };
export function liftRangeOf(k = 0.5) {
  const x = clamp01(k ?? 0.5);
  if (x <= 0.5) return { floor: 0, peak: lerp(LIFT_OPEN.MIN, LIFT_OPEN.MID, 2 * x) };
  const hi = 2 * x - 1;
  return { floor: LIFT_OPEN.FLOOR_HI * hi, peak: lerp(LIFT_OPEN.MID, LIFT_OPEN.MAX, hi) };
}
export function openAt(cb, liftKnob = 0.5) {
  const { floor, peak } = liftRangeOf(liftKnob);
  return lerp(floor, peak, cycleOpen(cb));
}

export const SPIN_K = { MIN: 0, MID: 1, MAX: 2.6 };
export function spinRateOf(k = 0.5) {
  const x = clamp01(k ?? 0.5);
  return x <= 0.5 ? lerp(SPIN_K.MIN, SPIN_K.MID, 2 * x) : lerp(SPIN_K.MID, SPIN_K.MAX, 2 * x - 1);
}

export const intensityOf = (m = 0.5) => 0.65 + 0.70 * clamp01(m ?? 0.5);

// ---------------------------------------------------------------- beat terms, fade, comfort & no-beat energy
export const GLIDE_S = 0.28;
// the camera's vertical field of view (degrees) on a wide window
export const FOV = 31;
// the time constant (s) of the camera's ease onto the tiers' lift after a jump of the clock
export const CAM_OPEN_EASE = 0.8;
export const FADE_IN_S = 1.2;
export const fadeInOf = s => clamp01(s / FADE_IN_S) ** (1 / 2.4);

export const BEAT = {
  G_MAX: 3,
  BOUNCE: 0.062, BOUNCE_CAP: 0.11,
  SQUASH: 0.055, SQUASH_CAP: 0.095,
  NOD: 0.115, NOD_CAP: 0.195,
  RATCHET: 0.15, RATCHET_CAP: 0.25,
  FLAME: 1.25, FLAME_CAP: 2.05,
  RIM: 0.45, RIM_CAP: 0.85,
};
export function beatTerms(g) {
  const gg = Number.isFinite(g) ? clampN(g, 0, BEAT.G_MAX) : 1;
  return {
    g: gg,
    bounce: Math.min(BEAT.BOUNCE_CAP, BEAT.BOUNCE * gg),
    squash: Math.min(BEAT.SQUASH_CAP, BEAT.SQUASH * gg),
    nod: Math.min(BEAT.NOD_CAP, BEAT.NOD * gg),
    ratchet: Math.min(BEAT.RATCHET_CAP, BEAT.RATCHET * gg),
    flame: Math.min(BEAT.FLAME_CAP, BEAT.FLAME * gg),
    rim: Math.min(BEAT.RIM_CAP, BEAT.RIM * gg),
  };
}

export const ENERGY = { ON: 0.35, GAP_S: 0.2 };
export const onsetCreate = () => ({ prev: 0, last: -1e9 });
export function energyOnset(O, kick, t) {
  const k = Number.isFinite(kick) ? kick : 0;
  const on = k > ENERGY.ON && O.prev <= ENERGY.ON && t - O.last >= ENERGY.GAP_S;
  O.prev = k;
  if (on) O.last = t;
  return on;
}

export const KICK_ENV = { ATTACK_S: 0.06, RELEASE_S: 0.18 };
const KICK_PEAK = (() => {
  const { ATTACK_S: a, RELEASE_S: d } = KICK_ENV, t = a * Math.log(1 + d / a);
  return (1 - Math.exp(-t / a)) * Math.exp(-t / d);
})();
export const kickEnvOf = s => (s >= 0 && s < 3 ? (1 - Math.exp(-s / KICK_ENV.ATTACK_S)) * Math.exp(-s / KICK_ENV.RELEASE_S) / KICK_PEAK : 0);

// Damped clockwork escapement tooth step driven by each kick: 0 and zero velocity at s = 0 (inertia, no snap),
// slight escapement recoil overshoot, settling to 1.0 so each kick advances the tiers by one damped tooth.
export function ratchetStepOf(s) {
  if (!(s > 0)) return 0;
  if (s >= 1.2) return 1;
  return 1 - Math.exp(-s / 0.075) * (Math.cos(s * 16) + (1 / (0.075 * 16)) * Math.sin(s * 16));
}

// ---------------------------------------------------------------- camera
// Framing adapts smoothly to `open` so both the turned bronze pedestal stem and the tallest crown flames stay inside 16:9.
// `b` is absolute beats so the steady azimuth turn is continuous across every 64-beat section boundary (no cut at beat 64),
// and `spinBeats` is the integrated spin phase (∫ spin db) so turning the spin knob changes speed, never position.
// The stepper passes the camera's own beats (camera-kit's cameraClock, #622), never the beat clock's: a jump of the
// clock then moves neither the sway nor the turn.
export function camAt(b, open = 0, spin = 1, spinBeats = spin * b) {
  const cb = cycleBeat(b);
  const swayAz = 0.22 * Math.sin(2 * Math.PI * cb / BEATS) + 0.08 * Math.sin(4 * Math.PI * cb / BEATS);
  const waltz = waltzEnv(cb);
  const op = clampN(open, 0, 1.45);
  const el = 0.21 + 0.055 * Math.sin(2 * Math.PI * (cb - 8) / BEATS) + 0.04 * waltz - 0.025 * clamp01(op - 0.65);
  const dist = 5.45 + 1.18 * op - 0.12 * Math.cos(2 * Math.PI * cb / BEATS);
  const ty = 1.25 + 0.48 * op;
  const steady = 0.45 * (2 * Math.PI * spinBeats / BEATS);
  return [swayAz + steady, el, dist, ty];
}
// the eye round the cake's axis at height ty (camera-kit's orbitEye, y up: heading 0 looks from +z, turning toward +x)
export const eyeOf = ([az, el, dist, ty]) => orbitEye([0, ty, 0], az, el, dist, Y_UP);

// ---------------------------------------------------------------- pure frame state at beat b
// Beat-phase waves (accordion bounce, squash, 4-beat crown candle-flame relay) are C1-continuous across every beat,
// while the music-box escapement `ratchetAngle` and quadrant `nodX, nodZ` are driven by actual kick impulses from the stepper.
export function stateAt(b, {
  open = 0.5, spin = 1, spinBeats = spin * b, satBeats = smooth(0.12, 0.75, open) * spinBeats,
  bounceAmp = BEAT.BOUNCE, squashAmp = BEAT.SQUASH, nodX = 0, nodZ = 0, ratchetAngle = 0,
  flameAmp = BEAT.FLAME, energyBob = 0, chimeAge = -1, seed = 1,
} = {}) {
  const cb = cycleBeat(b);
  const u = ((b % 1) + 1) % 1;

  const waltz = waltzEnv(cb), crown = crownEnv(cb);
  const chimeWave = chimeAge >= 0 && chimeAge < 3.2 ? Math.exp(-chimeAge * 1.3) : 0;

  // 3 tiers: [y, rotY, tiltX, tiltZ, sx, sy, sz, gapBelow, bounceY]
  const tiers = [];
  for (let i = 0; i < TIERS.length; i++) {
    const T = TIERS[i];
    const phaseLag = i * 0.32;
    const accI = -Math.cos(2 * Math.PI * u - phaseLag);
    const chimeLift = chimeWave * 0.16 * Math.max(0, Math.sin((chimeAge * 4.2) - i * 0.75));
    const bounceY = (0.4 + 0.35 * i) * (bounceAmp * accI + energyBob);
    const liftY = T.liftK * open + bounceY + chimeLift;
    const y = Math.max(STAND_Y, STACK_Y[i] + liftY);
    const sy = clampN(1 + squashAmp * (-Math.cos(2 * Math.PI * u - phaseLag * 0.5)) * (0.7 + 0.2 * i) - 0.5 * energyBob, 0.78, 1.24);
    const s = 1 / Math.sqrt(sy);

    // Counter-rotation (`spinBeats` integrated) + kick-driven music-box escapement ratchet advance
    const turns = T.dir * T.rate * (spinBeats / BEATS) * 2 * Math.PI;
    const seedPhase = unit(seed, 10 + i) * Math.PI * 2;
    const rotY = seedPhase + turns + T.dir * ratchetAngle * (0.8 + 0.3 * i);

    // Kick-driven quadrant waltz-nod + Act-2 gimballed orrery waltz
    const nodScale = nodScaleOf(i);
    const waltzA = (2 * Math.PI * cb / 8) + i * 2.1;
    const waltzTilt = waltz * 0.13 * (0.4 + 0.35 * i) * Math.min(1.2, 0.35 + open);
    const tiltX = nodX * nodScale + waltzTilt * Math.cos(waltzA);
    const tiltZ = nodZ * nodScale + waltzTilt * Math.sin(waltzA);
    const prevTop = i === 0 ? STAND_Y : tiers[i - 1].y + TIERS[i - 1].h * tiers[i - 1].sy;
    tiers.push({ y, rotY, tiltX, tiltZ, sx: s, sy, sz: s, gapBelow: Math.max(0, y - prevTop), bounceY });
  }

  // 8 candles: 0..3 cardinal on crown (tier 2) run the 4-beat bar relay; 4..7 intercardinal on middle terrace (tier 1) burn evenly
  const barPos = ((b % 4) + 4) % 4;   // 0..4
  const relayOn = BEAT.FLAME > 0 ? clamp01(flameAmp / BEAT.FLAME) : 0;
  const candles = [];
  let litCandle = 0, bestRelay = -1;
  for (let c = 0; c < N_CANDLES; c++) {
    const slot = c % 4;
    const isCrown = c < 4;
    // wrapped signed beat distance d in [-2, 2) from this crown candle's beat slot
    let d = barPos - slot;
    if (d < -2) d += 4;
    if (d >= 2) d -= 4;
    // Asymmetric smooth bell: sharp rise just before beat (d in -0.45..0), graceful glowing curl across d in 0..1.15
    const attack = d < 0 ? Math.exp(-((d / 0.24) ** 2)) : Math.exp(-d * 1.85) * (0.65 + 0.35 * Math.cos(Math.PI * Math.min(1, d)));
    const rawRelay = isCrown ? Math.max(0, attack) : 0;
    if (isCrown && rawRelay > bestRelay) { bestRelay = rawRelay; litCandle = c; }
    const relay = rawRelay * relayOn;
    const chimeSweep = chimeWave * (0.5 + 0.5 * Math.cos(chimeAge * 7 - c * (Math.PI / 4)));
    const flicker = 0.08 * Math.sin(b * 3.7 + c * 1.9) + 0.05 * Math.cos(b * 5.3 + c * 2.7);
    const height = clampN(1 + flameAmp * rawRelay + 0.85 * crown + 1.1 * chimeSweep + Math.abs(energyBob) * 3.2 + flicker, 0.72, 3.4);
    const tierDir = isCrown ? TIERS[2].dir * TIERS[2].rate : TIERS[1].dir * TIERS[1].rate;
    const lean = clampN(-tierDir * spin * 0.21, -0.62, 0.62);
    const baseGlow = isCrown ? lerp(0.74, 0.60, relayOn) : 0.74;
    candles.push({ height, glow: clampN(baseGlow + 0.85 * relay + 0.5 * crown + 0.6 * chimeSweep + 0.25 * flicker, 0.4, 2.5), lean, relay });
  }

  // 4 floating cherry-macaron satellites around the middle terrace: seated when open == 0, orbiting outward when levitating
  const satellites = [];
  const satLift = smooth(0.12, 0.75, open);
  const satCentrifugal = satLift * 0.16 * clampN(spin - 0.3, 0, 2);
  for (let s = 0; s < N_SATELLITES; s++) {
    const baseA = s * (Math.PI / 2) + tiers[1].rotY;
    const orbitA = baseA - (satBeats / BEATS) * Math.PI * 2;
    const rad = 0.58 + satLift * 0.34 + satCentrifugal;
    const bob = satLift * (0.09 + 0.07 * Math.sin(2 * Math.PI * (b / 2) + s * 1.57));
    const y = tiers[1].y + TIERS[1].h * tiers[1].sy + bob;
    satellites.push({ a: orbitA, r: rad, y, tilt: satLift * 0.25 * Math.sin(b * 1.5 + s) });
  }

  return { cb, act: actAt(cb), open, waltz, crown, beatSlot: Math.floor(((b % 4) + 4) % 4), litCandle, tiers, candles, satellites };
}

// ---------------------------------------------------------------- sparks & drifting gold-leaf motes
// First 40 are steady seeded patisserie-room motes (spread across both 16:9 wings so the room is dark, never empty),
// kept inside r <= 3.80 (well clear of the camera orbit at r >= 5.15, with an explicit near-lens taper when `eye` is
// given so no foreground mote ever balloons across a 10-deg window) and smoothly faded at the top/bottom vertical wrap;
// last 16 are rising candle sparks from the active candles + celebratory bursts on trigger / crown finale.
export const MOTE_Y = { BASE: 0.12, SPAN: 3.5, FADE: 0.14 };
export const LENS_SAFE = { NEAR: 2.2, FULL: 3.4 };
export function sparksAt(seed, b, S, sparkAge = -1, eye = null) {
  const out = new Float32Array(N_SPARKS * 4);   // [x, y, z, size]
  const lensOf = (x, y, z) => (eye ? smooth(LENS_SAFE.NEAR, LENS_SAFE.FULL, Math.hypot(x - eye[0], y - eye[1], z - eye[2])) : 1);
  const AMBIENT = 40;
  for (let i = 0; i < AMBIENT; i++) {
    const u0 = unit(seed, 300 + 5 * i), u1 = unit(seed, 301 + 5 * i), u2 = unit(seed, 302 + 5 * i), u3 = unit(seed, 303 + 5 * i);
    const baseR = 1.55 + 2.25 * (u0 ** 0.8);
    // Stratified azimuth around (0, 0) so neither 16:9 wing ever goes bare for any seed or camera azimuth
    const ang = ((i + u1) / AMBIENT) * Math.PI * 2 + b * (0.04 + 0.035 * u2) * (i % 2 ? 1 : -1);
    const yPhase = ((((u2 + b * (0.045 + 0.035 * u3) / MOTE_Y.SPAN) % 1) + 1) % 1);
    const x = baseR * Math.cos(ang), y = MOTE_Y.BASE + yPhase * MOTE_Y.SPAN, z = baseR * Math.sin(ang);
    const wrapFade = smooth(0, MOTE_Y.FADE, yPhase) * (1 - smooth(1 - MOTE_Y.FADE, 1, yPhase));
    const sz = (0.017 + 0.023 * (u3 ** 1.35)) * (0.72 + 0.28 * Math.sin(b * 1.4 + i * 2.1)) * wrapFade * lensOf(x, y, z);
    out.set([x, y, z, sz], i * 4);
  }
  const crownTop = S.tiers[2].y + TIERS[2].h * S.tiers[2].sy + 0.30;
  const burstOn = sparkAge >= 0 && sparkAge < 4;
  for (let j = 0; j < N_SPARKS - AMBIENT; j++) {
    const idx = AMBIENT + j;
    const u0 = unit(seed, 600 + 4 * j), u1 = unit(seed, 601 + 4 * j), u2 = unit(seed, 602 + 4 * j);
    if (burstOn) {
      const a = j * 2.39996 + u0 * 6.283 + sparkAge * 1.1;
      const r = 0.25 + (0.45 + 0.65 * u1) * sparkAge;
      const y = Math.max(0.06, crownTop - 0.2 + (0.9 + 0.8 * u2) * sparkAge - 0.28 * sparkAge * sparkAge);
      const x = r * Math.cos(a), z = r * Math.sin(a);
      const fade = (1 - smooth(2.4, 4.0, sparkAge)) * lensOf(x, y, z);
      out.set([x, y, z, (0.022 + 0.02 * u0) * fade], idx * 4);
    } else {
      // Continuous local candle-ember curl rising above whichever crown candle is active on this beat
      const life = (((b * 0.65 + j / (N_SPARKS - AMBIENT) + u0) % 1) + 1) % 1;
      const cIdx = j % 4;
      const cAng = cIdx * (Math.PI / 2) + S.tiers[2].rotY;
      const cGlow = S.candles[cIdx].relay + S.crown * 0.8;
      const curlR = 0.28 + 0.14 * life + 0.05 * Math.sin(life * 9 + j);
      const a = cAng + life * 1.6 * (u1 - 0.3);
      const x = curlR * Math.cos(a), y = crownTop + life * (0.75 + 0.45 * u2), z = curlR * Math.sin(a);
      const sz = (0.012 + 0.018 * u0) * Math.sin(Math.PI * life) * clampN(0.35 + 1.1 * cGlow, 0, 1.35) * lensOf(x, y, z);
      out.set([x, y, z, sz], idx * 4);
    }
  }
  return out;
}

// ---------------------------------------------------------------- Oklab 3-stop palette (0.5 = normal look)
export const srgbToLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const hexToLinear = h => [0, 2, 4].map(i => srgbToLinear(parseInt(h.slice(1 + i, 3 + i), 16) / 255));
export function linearToOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}
export function oklabToLinear([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
}
export const mixOklab = (a, b, t) => {
  const A = linearToOklab(a), B = linearToOklab(b), k = clamp01(t);
  return oklabToLinear(A.map((x, i) => x + (B[i] - x) * k)).map(x => Math.max(0, x));
};

export const PALETTES = [
  {
    name: 'moonlit',
    key: '#dce9ff', rim: '#3ee6b8', fill: '#5b7cfa', alcove: '#11162a',
    cream: '#d8eadc', glaze: '#1a1018', cherry: '#a6174c', pistachio: '#7ec49a',
    gold: '#e4deaa', stand: '#555c6e', flameCore: '#f2fcff', flameOuter: '#4ce8d8',
  },
  {
    name: 'midnight',
    key: '#fff0d4', rim: '#2ab7b0', fill: '#3b6ea8', alcove: '#1c110b',
    cream: '#ead6b8', glaze: '#220e09', cherry: '#b8122a', pistachio: '#94b85c',
    gold: '#f0b832', stand: '#664a2c', flameCore: '#fff9e0', flameOuter: '#ff9d2e',
  },
  {
    name: 'ember',
    key: '#ffdca4', rim: '#ff9428', fill: '#c83b2b', alcove: '#260b06',
    cream: '#f2cc9c', glaze: '#2b1008', cherry: '#d61e22', pistachio: '#b8a248',
    gold: '#ffc940', stand: '#784822', flameCore: '#fff5cc', flameOuter: '#ff6418',
  },
];

const PAL_KEYS = ['key', 'rim', 'fill', 'alcove', 'cream', 'glaze', 'cherry', 'pistachio', 'gold', 'stand', 'flameCore', 'flameOuter'];
export function paletteAt(k = 0.5) {
  const t = clamp01(k ?? 0.5);
  const [A, B, u] = t <= 0.5 ? [PALETTES[0], PALETTES[1], 2 * t] : [PALETTES[1], PALETTES[2], 2 * t - 1];
  const out = { name: t < 0.25 ? A.name : t > 0.75 ? PALETTES[2].name : PALETTES[1].name };
  for (const key of PAL_KEYS) out[key] = mixOklab(hexToLinear(A[key]), hexToLinear(B[key]), u);
  return out;
}

export const COMFORT = {
  LIFT_MAX: TIERS[2].liftK * LIFT_OPEN.MAX + BEAT.BOUNCE_CAP * 1.1 + 0.16,
  SQUASH_MIN: 0.78,
  SPIN_MAX: SPIN_K.MAX,
  MAX_MOVE: 0.1,
};

// ---------------------------------------------------------------- frame-to-frame stepper
export function createStepper() {
  const st = {
    seed: 1, azOffset: 0, kickEnv: 0, kickAt: null, kickList: [], lastKickSlot: -1, ratchetBase: 0,
    eKickAt: null, eAmp: 0, onset: onsetCreate(),
    chimeAt: null, sparkAt: null, prevBeats: null, lastT: null, act: 0, fadeAt: null,
    openS: null, spinS: null, spinBeats: null, satBeats: null, bounceS: null, nodS: null, ratchetS: null, flameS: null,
    kicks: 0, kicksFromEnergy: 0, chimes: 0, sparks: 0, acts: {},
    liftPeak: 0, bouncePeak: 0, nodPeak: 0, squashMin: 1, flamePeak: 0, maxMove: 0, maxMoveAt: null, prevY: null,
    pending: [],
    camClk: null, camSpin: null, camOwnOpen: null, camOpenR: 0, camOpenV: 0, camJumps: 0,
  };

  function reset(seed = st.seed) {
    st.seed = Math.max(1, Math.round(+seed) || 1);
    st.azOffset = (unit(st.seed, 17) - 0.5) * 0.65;
    st.kickEnv = 0; st.kickAt = null; st.kickList = []; st.lastKickSlot = -1; st.ratchetBase = 0;
    st.eKickAt = null; st.eAmp = 0; st.onset = onsetCreate();
    st.chimeAt = null; st.sparkAt = null; st.prevBeats = null; st.lastT = null; st.fadeAt = null;
    st.openS = null; st.spinS = null; st.spinBeats = null; st.satBeats = null;
    st.bounceS = null; st.nodS = null; st.ratchetS = null; st.flameS = null;
    st.prevY = null; st.pending = [];
    st.camClk = null; st.camSpin = null; st.camOwnOpen = null; st.camOpenR = 0; st.camOpenV = 0;
  }

  // slot 1: 'chime' (flame & tier wave), slot 2: 'sparks' (gold spark burst)
  function press(slot, e) {
    if (slot !== 1 && slot !== 2) return false;
    st.pending.push({ slot, e });
    return true;
  }

  function step({ t, beats, bpm = 120, controls: ctl = {}, now = 0, kicks, beatWeight, energy }) {
    const tNow = Number.isFinite(t) ? t : now / 1000;
    const dt = st.lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, tNow - st.lastT));
    st.lastT = tNow;
    const b = Number.isFinite(beats) ? beats : 0, cb = cycleBeat(b);
    const dB = st.prevBeats === null ? 0 : b - st.prevBeats;
    const jumped = st.prevBeats !== null && !(dB >= 0 && dB <= 4);
    if (jumped) { st.chimeAt = null; st.sparkAt = null; st.eKickAt = null; st.kickList = []; st.lastKickSlot = -1; }
    if (jumped || st.fadeAt === null) st.fadeAt = tNow;
    const fadeIn = fadeInOf(tNow - st.fadeAt);

    const w = Number.isFinite(beatWeight) ? clamp01(beatWeight) : 1;
    const E = energy || { kick: 0, level: 0, bands: {} };
    const level = Number.isFinite(E.level) ? E.level : 0;
    st.act += (clamp01(w + (1 - w) * level * 1.6) - st.act) * (1 - Math.exp(-dt / 0.6));

    const BT = beatTerms(ctl.beatGain), tempo = bpm > 0 ? bpm : 120;
    for (const { slot, e } of st.pending.splice(0)) {
      if (slot === 1) { st.chimeAt = b; st.chimes++; }
      else { st.sparkAt = b; st.sparks++; }
      if (e) { e.fired = true; e.firedAt = now; }
    }

    let nk = 0;
    if (!jumped) {
      if (Array.isArray(kicks)) nk = kicks.length;
      else if (st.prevBeats !== null && Math.floor(b) > Math.floor(st.prevBeats)) nk = 1;
    }
    st.kicks += nk;
    if (nk > 0) st.kickAt = tNow;
    st.kickEnv = st.kickAt === null ? 0 : kickEnvOf(tNow - st.kickAt);

    const fromEnergy = energyOnset(st.onset, E.kick, tNow) && w < 0.98;
    if (fromEnergy) { st.kicksFromEnergy++; st.eKickAt = b; st.eAmp = clamp01(E.kick); }
    const eAge = st.eKickAt === null ? -1 : b - st.eKickAt;
    const energyBob = eAge >= 0 && eAge < 3 ? (1 - w) * Math.min(1, BT.g) * st.eAmp * 0.065 * Math.exp(-eAge * 3.5) * Math.sin(eAge * 9) : 0;
    const eEnv = eAge >= 0 && eAge < 3 ? st.eAmp * Math.exp(-eAge * 4.5) : 0;

    // Glide knob & beat-weight transitions so flicking a knob never teleports a floating tier in one frame
    const openTarget = openAt(cb, ctl.lift ?? 0.5), spinTarget = spinRateOf(ctl.spin ?? 0.5);
    const bounceT = BT.bounce * w, nodT = BT.nod * w, ratchetT = BT.ratchet * w, flameT = BT.flame * w;
    const glide = 1 - Math.exp(-dt / GLIDE_S);
    if (st.openS === null || jumped) {
      st.openS = openTarget; st.spinS = spinTarget;
      st.bounceS = bounceT; st.nodS = nodT; st.ratchetS = ratchetT; st.flameS = flameT;
    } else {
      st.openS += (openTarget - st.openS) * glide;
      st.spinS += (spinTarget - st.spinS) * glide;
      st.bounceS += (bounceT - st.bounceS) * glide;
      st.nodS += (nodT - st.nodS) * glide;
      st.ratchetS += (ratchetT - st.ratchetS) * glide;
      st.flameS += (flameT - st.flameS) * glide;
    }

    // Record actual kicks for the damped escapement ratchet advance and quadrant waltz-nod
    if (nk > 0) {
      const hits = Math.min(nk, 4);
      for (let h = 0; h < hits; h++) {
        let slot = ((Math.round(b) % 4) + 4) % 4;
        if (slot === st.lastKickSlot && st.kickList.length > 0 && tNow - st.kickList[st.kickList.length - 1].t < 0.35) {
          slot = (slot + 1) % 4;
        }
        st.lastKickSlot = slot;
        st.kickList.push({ t: tNow, ang: slot * (Math.PI / 2) + 0.35, nod: st.nodS, ratchet: st.ratchetS * 0.75 });
      }
    }
    while (st.kickList.length > 0 && tNow - st.kickList[0].t >= 2.0) {
      st.ratchetBase += st.kickList.shift().ratchet;
    }
    let nodX = 0, nodZ = 0, ratchetAngle = st.ratchetBase;
    for (const k of st.kickList) {
      const age = tNow - k.t;
      const e = kickEnvOf(age) * k.nod;
      nodX += e * Math.cos(k.ang);
      nodZ += e * Math.sin(k.ang);
      ratchetAngle += ratchetStepOf(age) * k.ratchet;
    }
    const nodMag = Math.hypot(nodX, nodZ);
    if (nodMag > BEAT.NOD_CAP) { const sc = BEAT.NOD_CAP / nodMag; nodX *= sc; nodZ *= sc; }

    const open = st.openS;
    const satLift = smooth(0.12, 0.75, open);
    if (st.spinBeats === null) {
      st.spinBeats = st.spinS * b;
      st.satBeats = satLift * st.spinS * b;
    } else if (!jumped) {
      st.spinBeats += st.spinS * dB;
      st.satBeats += satLift * st.spinS * dB;
    }
    const chimeAge = st.chimeAt === null ? -1 : (b - st.chimeAt) * 60 / tempo;
    const sparkAge = st.sparkAt === null ? -1 : (b - st.sparkAt) * 60 / tempo;
    const S = stateAt(b, {
      open, spin: st.spinS, spinBeats: st.spinBeats, satBeats: st.satBeats,
      bounceAmp: st.bounceS, squashAmp: BT.squash * w, nodX, nodZ, ratchetAngle,
      flameAmp: st.flameS, energyBob, chimeAge, seed: st.seed,
    });

    st.acts[S.act] = (st.acts[S.act] || 0) + 1;
    const topLift = S.tiers[CROWN_TIER].y - STACK_Y[CROWN_TIER];
    st.liftPeak = Math.max(st.liftPeak, topLift);
    st.bouncePeak = Math.max(st.bouncePeak, Math.abs(S.tiers[CROWN_TIER].bounceY));
    st.nodPeak = Math.max(st.nodPeak, nodScaleOf(CROWN_TIER) * Math.hypot(nodX, nodZ));
    for (const tr of S.tiers) st.squashMin = Math.min(st.squashMin, tr.sy);
    for (const cd of S.candles) st.flamePeak = Math.max(st.flamePeak, cd.height);

    const curY = S.tiers.map(x => x.y);
    if (st.prevY && !jumped && dB > 1e-4) {
      for (let i = 0; i < curY.length; i++) {
        const mv = Math.abs(curY[i] - st.prevY[i]) / (dB * 30);
        if (mv > st.maxMove) { st.maxMove = mv; st.maxMoveAt = { cb: +cb.toFixed(3), tier: i }; }
      }
    }
    st.prevY = curY;

    // The camera (#622 stage 2): on its own beats (camera-kit's cameraClock), with its own turn advanced by them. The
    // tiers, candles and kicks stay on the beat clock: their own jump rule (dB outside 0..4) let a phase fix of up to 4
    // beats forward through, and the camera's turn and sway moved with it. The camera's beats are pulled back onto the
    // clock's (PULL, 2 s; the user, #622, 27 Dec): a jump is spread over seconds, the host's uneven first frames are
    // made good, and on a steady clock they are the clock's beats exactly, so the path is today's.
    // The lift it frames for is the tiers' (openAt with the same glide) taken at its own beats, plus what the tiers' open
    // differs from that, followed critically damped over CAM_OPEN_EASE: after a jump the eye eases onto the tiers as they
    // are, from rest. Once the camera's beats are the clock's and the two agree, it is the tiers' open itself
    const clk = cameraClock(st.camClk, b, dt, { pull: PULL }); st.camClk = clk;
    // its tempo seeded from the host's on the first frame (the state is the scene's to keep): the clock's first frames
    // stand still and then step, and a tempo guessed from them (0.3 beats a second) left the camera 1.2 beats behind
    if (clk.bps === null && st.camSpin === null) clk.bps = tempo / 60;
    if (clk.jump) st.camJumps++;
    st.camSpin = st.camSpin === null ? st.spinS * clk.cb : turnByBeats(st.camSpin, clk.dC, st.spinS, false);   // dC never jumps: nothing to hold
    const ownTarget = openAt(cycleBeat(clk.cb), ctl.lift ?? 0.5);
    st.camOwnOpen = st.camOwnOpen === null ? ownTarget : st.camOwnOpen + (ownTarget - st.camOwnOpen) * glide;
    {   // the exact step of r'' = w^2 (x - r) - 2w r' for x held over the frame, so 60 and 120 Hz agree
      const x = open - st.camOwnOpen, w0 = 1 / CAM_OPEN_EASE, e = Math.exp(-w0 * dt), r0 = st.camOpenR - x, v0 = st.camOpenV, c = v0 + w0 * r0;
      st.camOpenR = x + (r0 + c * dt) * e; st.camOpenV = (v0 - w0 * c * dt) * e;
    }
    if (clk.cb === b && Math.abs(open - st.camOwnOpen) < 1e-9 && Math.abs(st.camOpenR) < 1e-9 && Math.abs(st.camOpenV) < 1e-9) {
      st.camOwnOpen = open; st.camOpenR = st.camOpenV = 0;
    }
    const cam = camAt(clk.cb, st.camOwnOpen + st.camOpenR, st.spinS, st.camSpin);
    cam[0] += st.azOffset;
    const eye = eyeOf(cam);
    const rim = BT.rim * (w * st.kickEnv + (1 - w) * eEnv);
    const pal = paletteAt(ctl.colour ?? 0.5);
    const sparks = sparksAt(st.seed, b, S, sparkAge, eye);
    const liftVal = liftRangeOf(ctl.lift ?? 0.5).peak;
    st.prevBeats = b;

    return {
      // camera: its clock this frame (the beats it ran on, whether the clock jumped into it, the jumps so far)
      camera: { beats: clk.cb, jump: clk.jump, jumps: st.camJumps },
      cb, S, cam, rim, ratchetAngle, nodX, nodZ, pal, fadeIn, sparks, sparkAge,
      metrics: {
        act: st.act, phase: S.act, w, open: S.open, lift: liftVal, spin: spinTarget,
        acts: { ...st.acts }, kicks: st.kicks, kicksFromEnergy: st.kicksFromEnergy,
        chimes: st.chimes, sparks: st.sparks, beatSlot: S.beatSlot,
        liftPeak: st.liftPeak, bouncePeak: st.bouncePeak, nodPeak: st.nodPeak,
        squashMin: st.squashMin, flamePeak: st.flamePeak,
        maxMove: st.maxMove, maxMoveAt: st.maxMoveAt, rim,
        beat: { g: BT.g, bounce: BT.bounce, nod: BT.nod, ratchet: BT.ratchet, flame: BT.flame, rim: BT.rim, now: rim },
      },
    };
  }

  return { reset, press, step, get seed() { return st.seed; } };
}
