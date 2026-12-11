// 39 · Psy Pulse: the maths, apart from the drawing so node can test it (.claude/skills/webgl-scene, section 2).
// Units are the scene's: y from -1 (bottom) to +1 (top), x ±16/9 on a 16:9 frame. Angles in radians from straight
// up, positive leaning right. Time is in beats unless a name says s.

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

// ---- the palette (look line 2), sRGB hex; the shader gets them in linear light
export const HEX = { sky: '#08102E', magenta: '#F41E8C', cobalt: '#288CFF', green: '#5CFF2E', cyan: '#2EE6FF', amber: '#FFB82E', star: '#E6DCFF' };
export const srgbToLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const hexToLinear = h => [1, 3, 5].map(i => srgbToLinear(parseInt(h.slice(i, i + 2), 16) / 255));

// ---- beat strength (?beatGain, clock.beatGain): only into the beat terms, each with its own cap. 1: unchanged.
export const BEAT = { G_MAX: 3, KICK: 1, KICK_CAP: 1.8, FLARE: 1, FLARE_CAP: 1.5, RING: 1, RING_CAP: 1.4 };
export function beatTerms(g) {
  const gg = Number.isFinite(g) ? clampN(g, 0, BEAT.G_MAX) : 1;
  return { g: gg, kick: Math.min(BEAT.KICK_CAP, BEAT.KICK * gg), flare: Math.min(BEAT.FLARE_CAP, BEAT.FLARE * gg), ring: Math.min(BEAT.RING_CAP, BEAT.RING * gg) };
}
// no beat: the kicks come from the music's own low end (an onset on the energy envelope)
export const ENERGY = { ON: 0.35, GAP_S: 0.2 };
export const onsetCreate = () => ({ prev: 0, last: -1e9 });
export function energyOnset(O, kick, t) {
  const k = Number.isFinite(kick) ? kick : 0, on = k > ENERGY.ON && O.prev <= ENERGY.ON && t - O.last >= ENERGY.GAP_S;
  O.prev = k; if (on) O.last = t;
  return on;
}

// ---- the knobs (0..1, 0.5 the default; each end its own look, see the PR)
// swing: how far the fans swing on the kick and how wide they drift. 0: a nod; 1: wide sweeps
// haze:  0 a clear night (crisp beams, faint cloud); 1 thick fog (soft broad beams, bright cloud)
// disc:  0 a small disc of 24 spokes; 1 a large one of 48
export const KNOB = { SWING: [0.3, 1.9], HAZE: [0.35, 1.7], DISC: [0.72, 1.3], SPOKES: [24, 48] };
const knobAt = (k, [lo, hi]) => { const x = Number.isFinite(k) ? clamp01(k) : 0.5; return x <= 0.5 ? lerp(lo, 1, 2 * x) : lerp(1, hi, 2 * x - 1); };
export const swingOf = k => knobAt(k, KNOB.SWING);
export const hazeOf = k => knobAt(k, KNOB.HAZE);
export const discScaleOf = k => knobAt(k, KNOB.DISC);
export const spokesOf = k => 2 * Math.round(lerp(KNOB.SPOKES[0], KNOB.SPOKES[1], Number.isFinite(k) ? clamp01(k) : 0.5) / 2);

// ---- the emitters on the bottom edge (four; the right side is rocks)
export const GROUND_Y = -0.8;
export const EMITTERS = [-1.3, -0.52, 0.26, 1.0].map((x, i) => ({ i, x, y: GROUND_Y + 0.035, lean: -0.22 * Math.sign(x - 0.05) || 0.1, k: [1.0, 0.85, 1.12, 0.94][i] }));

// ---- the fans' swing: one damped spring per emitter, in radians. The kick pushes its velocity (inertia), each kick
// the other way, so the fans swing out and back across a bar.
export const SWING = { IMPULSE: 2.6, FREQ_HZ: 1.3, DAMP: 0.3, CAP: 0.6 };
export const springCreate = () => ({ x: 0, v: 0 });
export function springStep(S, dt) {
  // semi-implicit Euler in small steps (a dropped frame must not blow the spring up)
  const w = 2 * Math.PI * SWING.FREQ_HZ, n = Math.max(1, Math.ceil(Math.max(0, dt) / (1 / 240))), h = Math.max(0, dt) / n;
  for (let i = 0; i < n; i++) { S.v += (-w * w * S.x - 2 * SWING.DAMP * w * S.v) * h; S.x += S.v * h; }
  if (Math.abs(S.x) > SWING.CAP) { S.x = Math.sign(S.x) * SWING.CAP; S.v = 0; }
  return S;
}
export function springKick(S, amp, dir = 1) { if (amp > 0) S.v += SWING.IMPULSE * amp * (dir < 0 ? -1 : 1); return S; }
// the direction of the n-th kick: alternating, so the fans swing one way, then back
export const kickDir = n => (n % 2 === 0 ? 1 : -1);

// ---- the section (look line 4): every 16 bars the frame moves between layouts. 0 portal (disc large, beams faint),
// 1 open sky (fans wide, disc small), 0.5 the default (the picked frame). Cycle: default, open sky, default, portal.
export const SECTION = { BARS: 16, TURN_BARS: 2, CYCLE: [0.5, 1, 0.5, 0], AMBER_BARS: 1.5 };
export function layoutOf(bars) {
  const b = Number.isFinite(bars) ? bars : 0, n = SECTION.CYCLE.length;
  const k = Math.floor(b / SECTION.BARS), into = b - k * SECTION.BARS;
  if (k <= 0) return SECTION.CYCLE[0];   // the scene opens on the default layout (no turn into it)
  const cur = SECTION.CYCLE[((k % n) + n) % n], prev = SECTION.CYCLE[(((k - 1) % n) + n) % n];
  return lerp(prev, cur, smooth(0, SECTION.TURN_BARS, into));
}
export const sectionOf = bars => Math.floor((Number.isFinite(bars) ? bars : 0) / SECTION.BARS);
// the small amber bloom at each turn: up fast at the section's first bar, gone in a bar and a half
export function turnGlowOf(bars) {
  const b = Number.isFinite(bars) ? bars : 0, into = b - Math.floor(b / SECTION.BARS) * SECTION.BARS;
  if (b < SECTION.BARS) return 0;   // the first section opens the scene: no turn yet
  return smooth(0, 0.15, into) * (1 - smooth(0.15, SECTION.AMBER_BARS, into));
}
// the trigger "turn": move the schedule so the next section starts now (continuous: the new section opens from the
// layout the old one held)
export function turnOffset(bars, offset) {
  const pos = bars + offset, next = (Math.floor(pos / SECTION.BARS) + 1) * SECTION.BARS;
  return next - bars;
}
// what each layout means for the picture
export function layoutLook(p) {
  const x = clamp01(p);
  return {
    discR: lerp(0.52, 0.2, x), discY: lerp(0.24, 0.52, x),          // portal: large and low; open sky: small and high
    beams: lerp(0.38, 1.15, x),                                       // beam brightness
    spread: lerp(0.2, 0.62, x),                                       // the angle between a fan's two beams
    lasers: lerp(0.55, 1.0, x),
  };
}

// ---- the fan of one emitter: its two wash beams (cobalt, magenta) and its two lasers, as angles
export function fanAngles(e, { swingX = 0, drift = 0, spread = 0.4, swing = 1 }) {
  const c = e.lean + swingX * e.k + 0.16 * swing * Math.sin(drift + e.i * 1.7);
  return { cobalt: c - spread / 2, magenta: c + spread / 2 };
}
// the lasers: crossing lines. Each snare steps every laser to a new angle (seeded), eased so it slides, not jumps.
// Lasers of the left emitters lean right and the other way round, so they cross over the middle.
export const LASER = { TAU_S: 0.07, MIN: 0.18, MAX: 0.85, DRIFT: 0.08 };
export function laserTarget(seed, step, e, k) {
  const side = e.x < 0.1 ? 1 : -1, u = unit(seed * 131 + e.i * 7 + k, 5000 + step);
  return k === 0 ? side * lerp(LASER.MIN, LASER.MAX, u) : -side * lerp(0.05, 0.45, u);
}
export const easeTo = (x, target, dt, tau) => x + (target - x) * (1 - Math.exp(-Math.max(0, dt) / tau));
// green and cyan trade dominance every two beats; 1: green leads. Smooth turns, so the swap is a cross-fade.
export const greenShareOf = beats => 0.5 + 0.5 * Math.tanh(3 * Math.cos(Math.PI * (Number.isFinite(beats) ? beats : 0) / 2));

// ---- the wash (look line 4, bar scale): magenta to cobalt and back across a bar. 0 magenta, 1 cobalt.
// No beat: a slow breath of its own (about 8 s), its depth on the energy envelope.
export function washOf(beats, bpb, w, tS, level) {
  const onBar = 0.5 - 0.5 * Math.cos(2 * Math.PI * beats / Math.max(1, bpb));
  const free = 0.5 - 0.5 * Math.cos(2 * Math.PI * tS / 8) * lerp(0.6, 1, clamp01(level * 2));
  return lerp(free, onBar, clamp01(w));
}

// ---- rings off the disc: one per kick, out from the rim over a beat and a half, fading
export const RING = { LIFE: 1.5, MAX: 4, GROW: 1.15 };
export function ringsStep(rings, beats) { return rings.filter(r => beats - r.born >= 0 && beats - r.born < RING.LIFE); }
export function ringOf(r, beats, discR) {
  const a = clamp01((beats - r.born) / RING.LIFE);
  return { radius: discR * (1.02 + RING.GROW * Math.sqrt(a)), alpha: r.amp * (1 - a) * (1 - a) };
}

// ---- envelopes: a fast attack and a slow release
export const FLARE = { ATTACK_S: 0.02, RELEASE_S: 0.28 };
export function follow(env, x, dt, att = FLARE.ATTACK_S, rel = FLARE.RELEASE_S) {
  const tau = x > env ? att : rel;
  return env + (x - env) * (1 - Math.exp(-Math.max(0, dt) / tau));
}
// the disc turns slowly, a little faster with the music
export const DISC = { TURN_PER_S: 0.06 };

// ---- the shader's time, continuous for a whole night. float32 holds seconds to about 0.1 ms only up to a few
// thousand s, so the shader gets time wrapped at TIME.WRAP_S, and every motion that reads it runs at a whole number
// of turns per wrap: at the wrap each phase is back where it started and nothing jumps. The haze's drift is not a
// cycle, so it does not read the wrapped time at all: it goes round a wide circle in noise space (TIME.DRIFT_R
// units), its angle taken modulo a turn here in float64, so the offsets the shader gets stay small and precise.
export const TIME = { WRAP_S: 600, DRIFT_R: 40 };
export const TIME_W0 = 2 * Math.PI / TIME.WRAP_S;   // one turn per wrap, rad/s
// a rate (rad/s) rounded to a whole number of turns per wrap; the shader does the same sum (see twinkleRate)
export const wrapRate = w => TIME_W0 * Math.max(1, Math.round(w / TIME_W0));
export const wrapTime = tS => { const t = Number.isFinite(tS) ? tS : 0; return t - Math.floor(t / TIME.WRAP_S) * TIME.WRAP_S; };
// the twinkle of a star with hash h: 1.3 to 3.5 rad/s, on the wrap's grid
export const twinkleRate = h => wrapRate(1.3 + 2.2 * h);
// the rim's hue drift
export const RIM_RATE = wrapRate(0.15);
// the haze: [hx, hy] moves the cloud field (about 0.022, 0.007 units/s as before), [cx, cy] the cloud inside it
// (about 0.01 units/s). Each goes round its own circle; only its direction turns, over hours.
const DRIFTS = [{ v: Math.hypot(0.022, 0.007), a0: Math.atan2(0.007, 0.022) }, { v: 0.01, a0: Math.PI / 2 }];
export function hazeDrift(tS) {
  const t = Number.isFinite(tS) ? tS : 0, R = TIME.DRIFT_R, out = [];
  for (const { v, a0 } of DRIFTS) {
    const w = v / R, th = (w * t) % (2 * Math.PI);
    // the tangent at t = 0 points along a0: the drift starts as it did before
    out.push(R * (Math.sin(th + a0) - Math.sin(a0)), R * (Math.cos(a0) - Math.cos(th + a0)));
  }
  return out;
}

// ---- the bloom: LEVELS halvings of the render target (960x540 → 15x8), up again with a tent; K of the top level is
// added back. The up chain sums the six levels, so K is about the old 0.5 shared over six; 0.075 keeps the strip's
// mean luma across a bar where the old 4-level chain had it (44.9 of 255), no brighter, no dimmer.
export const BLOOM = { LEVELS: 6, K: 0.075 };
