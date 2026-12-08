// 38 · Singing Garden: the maths, apart from the drawing so node can test it (.claude/skills/webgl-scene, section 2).
// Units are the scene's: y from -1 (bottom) to +1 (top), x ±16/9 on a 16:9 frame. Time is in beats unless a name says s.

export const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
export const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
// an integer hash (no Math.random: a still must be reproducible from the seed)
export const hash2 = (a, b) => {
  let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
};
export const unit = (a, b) => hash2(a, b) / 4294967296;

// ---- the voice: what the mouths hear. Bass is the low bands, highs the top ones; each an envelope with a fast
// attack and a slow release, so a mouth snaps open on a note and closes over a beat or so, never flickers.
export const VOICE = { ATTACK_S: 0.03, RELEASE_S: 0.22, BASS_GAIN: 1.6, HIGH_GAIN: 2.2, FLOOR: 0.06 };
export function bandsOf(bands = {}) {
  const v = k => (Number.isFinite(bands[k]) ? bands[k] : 0);
  return { bass: (v('sub') + v('kick') + v('low')) / 3, high: (v('upperMid') + v('presence') + v('air')) / 3 };
}
// one envelope step towards x over dt seconds
export function follow(env, x, dt) {
  const tau = x > env ? VOICE.ATTACK_S : VOICE.RELEASE_S;
  return env + (x - env) * (1 - Math.exp(-Math.max(0, dt) / tau));
}
// the raw band level to a mouth's 0..1: a floor so the room's hiss does not hold mouths ajar, then a gain
export const voiceOf = (x, gain) => clamp01((x - VOICE.FLOOR) * gain);

// ---- the mouth. o: the bass, a round O; e: the highs, a wide E. Both at once: wide and open. Neither: a closed smile.
// Returns the mouth's half width and half height in head radii, and its bend (how far the corners turn up: a smile).
export const MOUTH = { W0: 0.15, H0: 0.012, O_W: 0.0, O_H: 0.2, E_W: 0.19, E_H: 0.075, O_NARROW: 0.04, BEND0: 0.9, BEND_E: 0.6, H_MAX: 0.24, W_MAX: 0.36 };
export function mouthShape(o, e) {
  const O = clamp01(o), E = clamp01(e);
  // an O pulls the corners in (round), an E pulls them out (wide); the height comes mostly from the O
  const w = Math.min(MOUTH.W_MAX, MOUTH.W0 + MOUTH.E_W * E - MOUTH.O_NARROW * O * (1 - E) + 0.06 * O);
  const h = Math.min(MOUTH.H_MAX, MOUTH.H0 + MOUTH.O_H * O + MOUTH.E_H * E * (1 - 0.5 * O));
  // a closed mouth smiles; an O is round, so its smile flattens; an E is a wide grin, a little bent
  const bend = MOUTH.BEND0 * (1 - O) * (1 - 0.6 * E) + MOUTH.BEND_E * E * (1 - O);
  return { w, h, bend, roundness: O * (1 - 0.5 * E), teeth: E * (1 - 0.6 * O) };
}

// ---- the kick: the whole garden bounces. A damped spring; the kick pushes its velocity, not its place (inertia).
// x is the squash (+ down, the stems compressed), v its velocity in squash per second.
export const BOUNCE = { IMPULSE: 5.8, FREQ_HZ: 3.2, DAMP: 0.42, CAP: 0.32 };
export const springCreate = () => ({ x: 0, v: 0 });
export function springStep(S, dt) {
  // semi-implicit Euler in small steps (a dropped frame must not blow the spring up)
  const w = 2 * Math.PI * BOUNCE.FREQ_HZ, n = Math.max(1, Math.ceil(Math.max(0, dt) / (1 / 240))), h = Math.max(0, dt) / n;
  for (let i = 0; i < n; i++) { S.v += (-w * w * S.x - 2 * BOUNCE.DAMP * w * S.v) * h; S.x += S.v * h; }
  S.x = clampN(S.x, -BOUNCE.CAP, BOUNCE.CAP);
  return S;
}
export function springKick(S, amp) { if (amp > 0) S.v += BOUNCE.IMPULSE * amp; return S; }

// ---- beat strength (?beatGain, clock.beatGain): only into the beat terms, each with its own cap. 1: unchanged.
export const BEAT = { G_MAX: 3, KICK: 1, KICK_CAP: 1.8, TWIST: 0.05, TWIST_CAP: 0.12 };
export function beatTerms(g) {
  const gg = Number.isFinite(g) ? clampN(g, 0, BEAT.G_MAX) : 1;
  return { g: gg, kick: Math.min(BEAT.KICK_CAP, BEAT.KICK * gg), twist: Math.min(BEAT.TWIST_CAP, BEAT.TWIST * gg) };
}
// no beat: the kicks come from the music's own low end (an onset on the energy envelope)
export const ENERGY = { ON: 0.35, GAP_S: 0.2 };
export const onsetCreate = () => ({ prev: 0, last: -1e9 });
export function energyOnset(O, kick, t) {
  const k = Number.isFinite(kick) ? kick : 0, on = k > ENERGY.ON && O.prev <= ENERGY.ON && t - O.last >= ENERGY.GAP_S;
  O.prev = k; if (on) O.last = t;
  return on;
}

// ---- the garden: five flowers across the frame, tall and short in turn so the short ones stand in front.
export const GARDEN = { N: 5, BASE_Y: -1.08, HEAD_R: 0.27, SPAN: 1.3, TALL: [1.36, 1.48], SHORT: [0.98, 1.1], SHORT_R: 0.92 };
export const PETAL_HUES = [[1.0, 0.36, 0.62], [1.0, 0.74, 0.16], [1.0, 0.48, 0.3], [0.7, 0.45, 1.0], [0.3, 0.75, 1.0]];   // sRGB
// returned in drawing order: the tall ones first, so a short flower's head is drawn over its neighbours' petals
export function gardenLayout(n = GARDEN.N, seed = 1) {
  const out = [], hue0 = Math.floor(unit(seed, 7) * PETAL_HUES.length);
  for (let i = 0; i < n; i++) {
    const u = k => unit(seed, 100 * i + k), tall = n === 1 || i % 2 === 0;
    const x = n === 1 ? 0 : lerp(-GARDEN.SPAN, GARDEN.SPAN, i / (n - 1)) + (u(1) - 0.5) * 0.08;
    out.push({
      i, x, base: x + (u(2) - 0.5) * 0.16, tall,
      height: n === 1 ? 1.25 : lerp(...(tall ? GARDEN.TALL : GARDEN.SHORT), u(3)),   // from the ground to the face's centre
      r: GARDEN.HEAD_R * (n === 1 ? 1.4 : (tall ? 1 : GARDEN.SHORT_R) * lerp(0.95, 1.05, u(4))),
      petals: [8, 10, 12, 9, 11][i % 5],
      // every flower its own colour: steps of two round the five, from a seeded start
      hue: (hue0 + 2 * i) % PETAL_HUES.length,
      phase: u(6) * Math.PI * 2,
      // a choir, not a unison: each flower leans a little more to the bass or the highs
      bassK: lerp(0.8, 1.15, u(7)), highK: lerp(0.8, 1.15, u(8)),
    });
  }
  return out.sort((a, b) => (b.tall - a.tall) || (a.i - b.i));
}
// the stems sway: one slow lean a bar, each flower a little behind the one on its left (a wave down the row)
export const SWAY = { AMP: 0.075, PER_BARS: 1, LAG: 0.07, SILENT: 0.5 };
export const swayOf = (beats, bpb, f, act = 1) =>
  SWAY.AMP * lerp(SWAY.SILENT, 1, clamp01(act)) * Math.sin(2 * Math.PI * (beats / (bpb * SWAY.PER_BARS)) - f.i * SWAY.LAG * 2 * Math.PI + f.phase * 0.2);
// the head on its stem: the bounce pushes it down (the stem compresses) and the sway leans it
export function headOf(f, sway, squash) {
  const h = f.height * (1 - 0.8 * squash);
  return { x: f.base + sway * h * 1.1, y: GARDEN.BASE_Y + h, tilt: -sway * 1.4, squash };
}
// the stem: a quadratic curve from the root to under the head; a squashed stem bows out sideways (a bendy spring)
export function stemOf(f, head, sway, squash) {
  const ax = f.base, ay = GARDEN.BASE_Y, bx = head.x, by = head.y - f.r * 0.55;
  const bow = 0.09 + 0.5 * Math.max(0, squash);
  const side = f.i % 2 ? -1 : 1;
  return { a: [ax, ay], c: [(ax + bx) / 2 + side * bow - sway * 0.6, (ay + by) / 2], b: [bx, by] };
}

// ---- blinking: now and then, seeded; never in time with anything
export const BLINK = { EVERY: [7, 15], BEATS: 0.35 };
export function blinkOf(beats, f, seed = 1) {
  // the k-th blink of this flower is at k*mean + a seeded jitter
  const mean = (BLINK.EVERY[0] + BLINK.EVERY[1]) / 2, k = Math.floor(beats / mean);
  for (const j of [k - 1, k]) {
    const at = j * mean + unit(seed, 9000 + 31 * f.i + j) * (BLINK.EVERY[1] - BLINK.EVERY[0]);
    const d = beats - at;
    if (d >= 0 && d < BLINK.BEATS) return Math.sin(Math.PI * d / BLINK.BEATS);
  }
  return 0;
}

// ---- the spiral behind: a slow log spiral of rainbow arms with black between them. It turns a little each beat
// (and gets a twist on the kick, as a velocity), its hues walk round the wheel across a section.
export const SPIRAL = { ARMS: 5, TWIST: 1.6, TURN_PER_BEAT: 0.03, RATE: [0.25, 3], HUE_PER_SECTION: 0.25, SECTION_BEATS: 64, DECAY_S: 0.5 };
export function spiralStep(S, dt, kickAmp) {
  S.spin = (S.spin || 0) + (SPIRAL.TURN_PER_BEAT * (S.bps || 2) * (S.rate ?? 1) + (S.kv || 0)) * Math.max(0, dt);
  S.kv = (S.kv || 0) * Math.exp(-Math.max(0, dt) / SPIRAL.DECAY_S) + (kickAmp > 0 ? kickAmp : 0);
  return S;
}
// the spin knob (0..1, 0.5 the default): a quarter of the speed … three times it, 1 at the middle (exponential)
export const spinRate = k => { const x = Number.isFinite(k) ? clamp01(k) : 0.5; return x <= 0.5 ? SPIRAL.RATE[0] ** (1 - 2 * x) : SPIRAL.RATE[1] ** (2 * x - 1); };
export const hueShiftOf = beats => (beats / SPIRAL.SECTION_BEATS) * SPIRAL.HUE_PER_SECTION;
export const srgbToLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const linearOf = rgb => rgb.map(srgbToLinear);
