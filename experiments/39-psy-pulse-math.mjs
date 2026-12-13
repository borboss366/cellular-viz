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

// ---- the disc roams (the user, 12 Dec: "the center of it moves"): a slow Lissajous wander over the sky, its phase
// accumulated in float64 by the scene (continuous for a whole night), plus a small dip on the kick
export const ROAM = { AX: 0.55, AY: 0.1, RATE: 0.06, DIP: 0.035 };
export function discRoam(ph) {
  const p = Number.isFinite(ph) ? ph : 0;
  return { x: ROAM.AX * (0.75 * Math.sin(p) + 0.25 * Math.sin(2.3 * p + 1.1)), y: ROAM.AY * (0.7 * Math.sin(1.37 * p + 2.0) + 0.3 * Math.sin(3.1 * p)) };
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

// ======================================================================================= round 2 (the user, 12 Dec:
// "looks static: the wheel should move, the background should glow in gradient psychedelic colours, the mushrooms
// and trees on the outskirts active too; vultures from time to time; gnomes jumping on the front line; smoke puffs")

// ---- the extras knob (macro 5, "extras"): how busy the vultures, the gnomes and the puffs are. 0 sparse, 1 busy.
export const EXTRAS = [0.3, 1.8];
export const extrasOf = k => knobAt(k, EXTRAS);

// ---- the wheel turns for real: the spokes one way, the outer and inner tooth rings the other. The kick pushes the
// spin (a velocity that decays, so it coasts back), never the angle. The spokes breathe across the bar.
export const WHEEL = { BASE_RPS: 0.1, COUNTER: -0.75, KICK_RPS: 0.11, TAU_S: 0.8, CAP_RPS: 0.45 };
export const wheelCreate = (a = 0, b = 0) => ({ a, b, v: 0 });
export function wheelStep(Wh, dt, act = 1) {
  const d = Math.max(0, Number.isFinite(dt) ? dt : 0), base = WHEEL.BASE_RPS * (0.7 + 0.6 * clamp01(act));
  Wh.v *= Math.exp(-d / WHEEL.TAU_S);
  Wh.a += 2 * Math.PI * (base + Wh.v) * d;
  Wh.b += 2 * Math.PI * (WHEEL.COUNTER * base - 0.6 * Wh.v) * d;
  return Wh;
}
export function wheelKick(Wh, amp) { if (amp > 0) Wh.v = Math.min(WHEEL.CAP_RPS, Wh.v + WHEEL.KICK_RPS * amp); return Wh; }
// the spokes' breath: wide on the bar's middle, narrow on its downbeat; no beat: an 8 s breath of its own
export function breathOf(beats, bpb, w, tS) {
  const onBar = 0.5 - 0.5 * Math.cos(2 * Math.PI * beats / Math.max(1, bpb)), free = 0.5 - 0.5 * Math.cos(2 * Math.PI * tS / 8);
  return lerp(free, onBar, clamp01(w));
}

// ---- the sky: a domain-warped field picks a hue off a cyclic palette (Oklab); the whole palette turns once a section
export const SKY_STOPS = ['#F41E8C', '#7B2CF0', '#288CFF', '#10B4D2', '#4A3CE0', '#C8248C'];
export const SKY_AMBER = '#FFB82E';
export const linearToOklab = ([r, g, b]) => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
// the hue phase (0..1, cyclic: the palette's last stop runs into its first, so the wrap does not show)
export const skyHueOf = bars => { const x = (Number.isFinite(bars) ? bars : 0) / 16; return x - Math.floor(x); };

// ---- the outskirts: two trees and six mushrooms, each a damped spring (its bend) with its own frequency, gain and
// delay from the seed, a slow sway of its own on top, and (mushrooms) a squash on the kick. Not in lockstep.
export const OUTSKIRTS = ['tree', 'tree', 'mush', 'mush', 'mush', 'mush', 'mush', 'mush'];
export const SWAY = { IMPULSE: 0.8, DAMP: 0.16, CAP: 0.4, IDLE: 0.05, SQUASH_ATT_S: 0.03, SQUASH_REL_S: 0.22 };
export function outskirtsCreate(seed) {
  return OUTSKIRTS.map((kind, i) => ({
    kind, x: 0, v: 0, sq: 0, sqT: 0, pend: -1, pendAmp: 0,
    hz: lerp(0.65, 1.25, unit(seed * 41 + i, 700)), gain: lerp(0.55, 1.05, unit(seed * 41 + i, 701)) * (kind === 'tree' ? 0.7 : 1),
    delay: lerp(0, 0.14, unit(seed * 41 + i, 702)), idleHz: lerp(0.08, 0.2, unit(seed * 41 + i, 703)), idlePh: 6.283 * unit(seed * 41 + i, 704),
  }));
}
export function outskirtsKick(items, amp, n) {
  if (!(amp > 0)) return items;
  items.forEach((it, i) => { it.pend = it.delay; it.pendAmp = amp * (((n + i) % 2) ? 1 : -1); });
  return items;
}
export function outskirtsStep(items, dt) {
  const d = Math.max(0, Number.isFinite(dt) ? dt : 0);
  for (const it of items) {
    if (it.pend >= 0) { it.pend -= d; if (it.pend < 0) { it.v += SWAY.IMPULSE * it.gain * it.pendAmp; if (it.kind === 'mush') it.sqT = Math.min(1, Math.abs(it.pendAmp)); } }
    const w = 2 * Math.PI * it.hz, n = Math.max(1, Math.ceil(d / (1 / 240))), h = d / n;
    for (let k = 0; k < n; k++) { it.v += (-w * w * it.x - 2 * SWAY.DAMP * w * it.v) * h; it.x += it.v * h; }
    if (Math.abs(it.x) > SWAY.CAP) { it.x = Math.sign(it.x) * SWAY.CAP; it.v = 0; }
    it.sqT *= Math.exp(-d / 0.05);
    it.sq = follow(it.sq, it.sqT, d, SWAY.SQUASH_ATT_S, SWAY.SQUASH_REL_S);
  }
  return items;
}
// the bend the shader gets: the spring plus the slow sway (tS in float64 here)
export const bendOf = (it, tS) => it.x + SWAY.IDLE * Math.sin(2 * Math.PI * it.idleHz * tS + it.idlePh);

// ---- vultures: one flock per 12-bar cell, starting 0-4 bars into it (so 8 to 16 bars apart), 1 to 4 birds, gliding
// across the sky in 5 bars on a soaring arc, slow wingbeats between glides. Extras below 1 leave some cells empty;
// above 1 a second flock may come half a cell later. The button "flock" sends one now.
export const VULTURE = { CELL_BARS: 12, JITTER_BARS: 4, FLIGHT_BARS: 5, MAX: 8, XR: 16 / 9 + 0.3 };
export function flockOf(seed, key, start) {
  const u = j => unit(seed * 977 + key * 13 + 5, 800 + j);
  const n = 1 + Math.floor(4 * u(1)), dir = u(2) < 0.5 ? 1 : -1, y0 = lerp(0.35, 0.78, u(3)), arc = lerp(0.05, 0.16, u(4)) * (u(5) < 0.5 ? 1 : -1);
  const birds = [];
  for (let i = 0; i < n; i++) birds.push({ dx: i === 0 ? 0 : -(0.3 + 0.16 * u(10 + i)) * i, dy: i === 0 ? 0 : (u(20 + i) - 0.5) * 0.3, ph: 6.283 * u(30 + i), s: lerp(0.75, 1.15, u(40 + i)) });
  return { start, n, dir, y0, arc, birds, key };
}
export function flocksNear(seed, bars, extras = 1) {
  const b = Number.isFinite(bars) ? bars : 0, out = [], C = VULTURE.CELL_BARS;
  for (let k = Math.floor(b / C) - 1; k <= Math.floor(b / C); k++) {
    if (k < 0) continue;
    const start = k * C + VULTURE.JITTER_BARS * unit(seed * 977 + k, 799);
    if (unit(seed * 977 + k, 798) < Math.min(1, extras)) out.push(flockOf(seed, k, start));
    if (extras > 1 && unit(seed * 977 + k, 797) < extras - 1) out.push(flockOf(seed, k + 100000, start + C / 2));
  }
  return out.filter(f => b >= f.start && b < f.start + VULTURE.FLIGHT_BARS);
}
// one bird of a flock at a moment: where it is, its wing (-1 down … 1 up), its bank, its size and heading
export function birdAt(f, bird, bars) {
  const p = (bars - f.start) / VULTURE.FLIGHT_BARS, X = VULTURE.XR;
  const x = f.dir * (lerp(-X, X, p) + bird.dx);
  const y = f.y0 + bird.dy + f.arc * Math.sin(Math.PI * p) + 0.025 * Math.sin(2 * Math.PI * 1.3 * p * VULTURE.FLIGHT_BARS / 4 + bird.ph);
  // flaps come in short bursts (about a beat and a half each), glides between; a flap is slow (about 1.5 per bar)
  const burst = smooth(0.35, 0.6, Math.sin(2 * Math.PI * p * 1.6 + bird.ph));
  const glide = 0.35;
  const flap = lerp(glide, Math.sin(2 * Math.PI * bars * 1.5 + bird.ph), burst);
  const tilt = f.arc * Math.cos(Math.PI * p) * 0.9 * f.dir;
  return { x, y, flap, tilt, s: bird.s, dir: f.dir };
}
export function birdsAt(seed, bars, extras = 1, manual = []) {
  const fl = [...flocksNear(seed, bars, extras), ...manual.filter(f => bars >= f.start && bars < f.start + VULTURE.FLIGHT_BARS)], out = [];
  for (const f of fl) for (const b of f.birds) if (out.length < VULTURE.MAX) out.push(birdAt(f, b, bars));
  return out;
}

// ---- gnomes on the front line: each hops on its own period (1 or 2 beats) and phase, and every hop lands on a
// beat (a kick in four to the floor). Height and airtime from the seed. In each 4-bar cell a gnome hops or rests
// (seeded, more of them hop at a high extras), so a few hop at a time; a hop that started always lands.
export const GNOME_X = [-1.08, -0.8, -0.2, 0.54, 0.74];
export const GNOME = { CELL_BARS: 4, H: [0.05, 0.12], AIR: [0.45, 0.8], ON: 0.55, SQUASH_B: 0.18, CAP: 1.5 };
export function gnomesCreate(seed) {
  return GNOME_X.map((x, i) => {
    const u = j => unit(seed * 59 + i, 900 + j), period = u(1) < 0.55 ? 1 : 2;
    return { i, x, period, phase: period === 2 ? Math.floor(2 * u(2)) : 0, h: lerp(GNOME.H[0], GNOME.H[1], u(3)), air: lerp(GNOME.AIR[0], GNOME.AIR[1], u(4)) * period,
      s: lerp(0.85, 1.12, u(5)), face: u(6) < 0.5 ? -1 : 1 };
  });
}
export const gnomeActive = (seed, g, landBeat, bpb, extras = 1) =>
  unit(seed * 59 + g.i, 950 + Math.floor(landBeat / Math.max(1, bpb) / GNOME.CELL_BARS)) < Math.min(1, GNOME.ON * extras);
// lift (scene units), squash (0..1, the landing), air (0..1, mid-hop) at beat position b
export function gnomeHop(seed, g, b, bpb = 4, extras = 1) {
  const bb = Number.isFinite(b) ? b : 0, P = g.period;
  const land = g.phase + Math.ceil((bb - g.phase) / P) * P;          // the next landing at or after b: a beat
  const prev = land - P;
  let lift = 0, air = 0, squash = 0;
  const s = 1 - (land - bb) / g.air;
  if (s > 0 && s < 1 && gnomeActive(seed, g, land, bpb, extras)) { lift = g.h * 4 * s * (1 - s); air = Math.sin(Math.PI * s); }
  const since = bb - prev, landedAt = land === bb ? bb : prev;
  if (gnomeActive(seed, g, landedAt, bpb, extras)) squash = Math.exp(-(bb - landedAt) / GNOME.SQUASH_B) * (since >= 0 ? 1 : 0);
  return { lift, air, squash, land };
}

// ---- smoke puffs: each bar has three seeded slots; a slot puffs with a chance (0.5 at the default extras) at an
// eighth-note position (some on beats), somewhere in the frame, lives 2-6 beats, curls up and dissolves. The button
// "puff" blows one now.
export const PUFF = { SLOTS: 3, P: 0.5, LIFE: [2, 6], MAX: 8, RISE: 0.32 };
export function puffOf(seed, key, born) {
  const u = j => unit(seed * 613 + key, 1000 + j);
  return { born, x: lerp(-1.55, 1.55, u(1)), y: lerp(-0.62, 0.62, u(2)), size: lerp(0.2, 0.36, u(3)), life: lerp(PUFF.LIFE[0], PUFF.LIFE[1], u(4)), tint: Math.floor(6 * u(5)), ph: u(6) * 50, key };
}
export function puffsNear(seed, beats, bpb = 4, extras = 1, manual = []) {
  const B = Math.max(1, bpb), b = Number.isFinite(beats) ? beats : 0, bar = Math.floor(b / B), out = [];
  for (let k = bar - Math.ceil(PUFF.LIFE[1] / B); k <= bar; k++) {
    if (k < 0) continue;
    for (let j = 0; j < PUFF.SLOTS; j++) {
      if (unit(seed * 613 + k, 1100 + j) >= Math.min(0.95, PUFF.P * extras)) continue;
      const born = k * B + Math.floor(unit(seed * 613 + k, 1200 + j) * 2 * B) / 2;   // an eighth-note position in the bar
      out.push(puffOf(seed, k * 8 + j, born));
    }
  }
  return [...out, ...manual].map(p => ({ ...p, age: (b - p.born) / p.life })).filter(p => p.age >= 0 && p.age < 1).slice(-PUFF.MAX);
}
// what the shader gets for one puff: centre (it rises), radius (it grows), alpha (fast in, slow out)
export function puffLook(p) {
  const a = clamp01(p.age);
  return { x: p.x + 0.04 * Math.sin(p.ph + 3 * a), y: p.y + PUFF.RISE * p.size * 3 * a, r: p.size * (0.4 + 0.6 * Math.sqrt(a)), alpha: smooth(0, 0.08, a) * (1 - a) ** 1.5 };
}
