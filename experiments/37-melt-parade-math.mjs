// 37 · Melt Parade: the maths a test can run in node (no GL). The march (where the feet are, the body's bob), the
// melt's schedule and shape, the eyes' pop, the beat terms and their caps, the knobs' mappings, the no-beat onsets,
// the colours. Lengths are in units of half the frame's height: the frame is ±1 high and ±16/9 wide (fitted).

export const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
export const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
const mod = (a, n) => ((a % n) + n) % n;
// integer hash (no sin): the same parade on every machine for the same seed
export const hash2 = (a, b) => {
  let x = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x846ca68b) >>> 0; x ^= x >>> 16;
  return x >>> 0;
};
export const unit = (a, b) => hash2(a, b) / 4294967296;

// ---------------------------------------------------------------- the cast
// Five everyday objects with legs, each our own drawing (no character, brand or logo). The order is the line's, and
// a melt turns a marcher into the next one in it (the teapot into the toaster).
export const TYPES = ['toaster', 'sneaker', 'cactus', 'tv', 'teapot'];
export const TYPE = Object.fromEntries(TYPES.map((n, i) => [n, i]));
export const nextType = k => mod(k + 1, TYPES.length);

// ---------------------------------------------------------------- the line
// The marchers stand in a line across the frame and march on the spot; the squiggle pattern scrolls under them the
// other way, so the line walks. Ground is the soles' line; a marcher's local frame has its feet at y = 0.
export const LINE = { N: 5, GAP: 0.7, GROUND: -0.62, SIZE: 1 };
export const slotX = (i, n = LINE.N) => (i - (n - 1) / 2) * LINE.GAP;

// ---------------------------------------------------------------- the march
// One step a beat at the default pace: a foot strikes on each beat, left, right. A foot's cycle is two steps: a step
// in stance (planted, sliding back with the ground from +H to -H) and a step in swing (lifted, knee up, eased forward
// to +H, landing on the next beat). The body is lowest just after a strike and highest mid-swing.
export const GAIT = { STRIDE: 0.17, LIFT: 0.11, HIP: 0.07, BOB: 0.025, SQUASH: 0.06, ARM: 0.6 };
export const paceRate = k => { const x = clamp01(k ?? 0.5); return x < 0.25 ? 0.5 : x < 0.75 ? 1 : 2; };
// one foot at a step phase s (in steps; the foot strikes at every even s): its x relative to its hip, its lift, and
// how bent its knee is (0 straight, 1 up)
export function footAt(s) {
  const c = mod(s, 2), H = GAIT.STRIDE / 2;
  if (c < 1) return { x: lerp(H, -H, c), y: 0, knee: 0, stance: true };
  const u = c - 1, e = u * u * (3 - 2 * u);
  const lift = Math.sin(Math.PI * u);
  return { x: lerp(-H, H, e), y: GAIT.LIFT * lift, knee: lift, stance: false };
}
// the whole pose at a step phase, with amp (0 standing still, 1 marching): both feet, the body's lift and squash, the
// arms' swing (opposite the legs)
export function poseAt(s, amp = 1) {
  const a = clamp01(amp), L = footAt(s), R = footAt(s + 1), u = mod(s, 1);
  const k = f => ({ x: f.x * a, y: f.y * a, knee: f.knee * a, stance: f.stance });
  const squash = GAIT.SQUASH * a * Math.exp(-u / 0.12) * smooth(0, 0.02, u + 0.02);
  return { left: k(L), right: k(R), lift: GAIT.BOB * a * Math.sin(Math.PI * u) - squash * 0.3, squash,
    arm: GAIT.ARM * a * Math.cos(Math.PI * mod(s, 2)) };
}
// the ground under the line moves by one stride a step, so the stance foot stays put on it
export const scrollOf = steps => steps * GAIT.STRIDE;

// ---------------------------------------------------------------- the melt
// Each bar, one marcher melts into the next one in the line: the slot that melts goes along the line, one a bar. Over
// the bar it sags and drips into a puddle (the first 45 %), turns into the next object while it is a puddle, and rises
// back up as that (the last 45 %). The melt amount is 0 standing, 1 a puddle; morph is 0 the old object, 1 the new.
export const MELT = { DOWN: [0.0, 0.45], UP: [0.55, 1.0], MORPH: [0.38, 0.62], SQUASH: 0.86, WIDEN: 0.7, DRIPS: 4, DRIP: 0.16 };
export const meltSlotOf = (bar, n = LINE.N) => mod(bar, n);
export function meltAt(u) {
  const x = clamp01(u);
  return { melt: smooth(MELT.DOWN[0], MELT.DOWN[1], x) * (1 - smooth(MELT.UP[0], MELT.UP[1], x)), morph: smooth(MELT.MORPH[0], MELT.MORPH[1], x) };
}
// how many melts a slot has been through by a bar (its type is the start type plus that); bars < 0 count none
export function meltsBefore(slot, bar, n = LINE.N) {
  return bar - 1 < slot ? 0 : Math.floor((bar - 1 - slot) / n) + 1;
}
// every slot at a beat: its object now (a), the one it is turning into (b), the melt and the morph. Slot i starts as
// type i (the line reads toaster, sneaker, cactus, TV, teapot) and is a function of the clock alone, so a seek or a
// still lands on the same line. only: the stage-one build has one object; every slot is it.
export function lineAt(beats, bpb = 4, n = LINE.N, only = null) {
  const b = Number.isFinite(beats) ? beats : 0, bar = Math.floor(b / bpb), u = (b - bar * bpb) / bpb;
  const out = [];
  for (let i = 0; i < n; i++) {
    const done = meltsBefore(i, bar, n), melting = meltSlotOf(bar, n) === i && bar >= 0;
    const a = only !== null ? only : mod(i + done, TYPES.length);
    const m = melting ? meltAt(u) : { melt: 0, morph: 0 };
    out.push({ i, x: slotX(i, n), a, b: only !== null ? only : (melting ? nextType(a) : a), melt: m.melt, morph: m.morph, melting });
  }
  return out;
}
// The drips: a few narrow lobes hanging from the sagging body, seeded per marcher and per melt
export function dripsOf(seed, slot, bar) {
  const d = [];
  for (let k = 0; k < MELT.DRIPS; k++) d.push({ x: (k + 0.5) / MELT.DRIPS * 2 - 1 + (unit(seed, 900 + slot * 31 + bar * 7 + k) - 0.5) * 0.35,
    len: MELT.DRIP * (0.5 + unit(seed, 1900 + slot * 31 + bar * 7 + k)) });
  return d;
}

// ---------------------------------------------------------------- the eyes
// The kick pops the eyes: a fast swell and a little boing back (a spring), the pupils shrinking to pins. Times in beats.
export const EYE = { POP: 0.42, POP_CAP: 0.8, ATTACK: 0.03, DECAY: 0.32, BOING: 1.5, PUPIL: 0.45 };
// the envelope: 1 at its peak, a dip below 0 after (the boing), back to 0 within a beat or so
export function popEnv(t) {
  if (!(t >= 0)) return 0;
  const s = Math.max(0, t - EYE.ATTACK);
  return smooth(0, EYE.ATTACK, t) * Math.exp(-s / EYE.DECAY) * Math.cos(s * 2 * Math.PI * EYE.BOING);
}
// a blink now and then, from the seed and the second (not musical: it keeps them alive in silence)
export function blinkAt(seed, slot, tSec) {
  const n = Math.floor(tSec / 3.1 + slot * 0.37), f = tSec / 3.1 + slot * 0.37 - n;
  const at = 0.2 + 0.6 * unit(seed, 4000 + slot * 977 + n);
  const x = (f - at) * 3.1 / 0.16;   // 0.16 s a blink
  return x > 0 && x < 1 ? Math.sin(Math.PI * x) : 0;
}

// ---------------------------------------------------------------- the wobble
// The outlines boil: redrawn on each sixteenth, a new wobble each time (a hand-drawn cartoon's line), on the clock
export const WOBBLE = { AMP: 0.008, WIDTH: 0.016 };
export const boilOf = beats => Math.floor((Number.isFinite(beats) ? beats : 0) * 4);
// macro: wobble 0 … 1 → amplitude ×0.3 … ×2.2 (1 at 0.5)
export const wobbleOf = k => { const x = clamp01(k ?? 0.5); return x < 0.5 ? lerp(0.3, 1, x * 2) : lerp(1, 2.2, (x - 0.5) * 2); };

// ---------------------------------------------------------------- the pattern
// A 1980s squiggle pattern on black: tiles of squiggles, zigzags, triangles and confetti dots in three hues. The
// pattern knob: 0 sparse and dim, 1 dense and bright (0.5 the default)
export const PATTERN = { CELL: 0.3, L: 0.2 };
export const patternOf = k => { const x = clamp01(k ?? 0.5); return { dens: lerp(0.45, 0.95, x), light: lerp(0.55, 1.35, x) }; };

// ---------------------------------------------------------------- beat strength
// g scales only the beat terms, each with its own cap; at g 1 the scene is as built. The steps are the clock's (like
// a cut on a beat), so at g 0 they still march; the eyes no longer pop and the strike no longer squashes.
export const BEAT = { G_MAX: 3, POP: EYE.POP, POP_CAP: EYE.POP_CAP, SQUASH: 1, SQUASH_CAP: 2 };
export function beatTerms(g) {
  const gg = Number.isFinite(g) ? clampN(g, 0, BEAT.G_MAX) : 1;
  return { g: gg, pop: Math.min(BEAT.POP_CAP, BEAT.POP * gg), squash: Math.min(BEAT.SQUASH_CAP, BEAT.SQUASH * gg) };
}
export const ENERGY = { ON: 0.35, GAP_S: 0.2 };
export const onsetCreate = () => ({ prev: 0, last: -1e9 });
export function energyOnset(O, kick, t) {
  const k = Number.isFinite(kick) ? kick : 0, on = k > ENERGY.ON && O.prev <= ENERGY.ON && t - O.last >= ENERGY.GAP_S;
  O.prev = k; if (on) O.last = t;
  return on;
}

// ---------------------------------------------------------------- colour
// Black ground. The pattern in three deep hues (teal, magenta, mustard), turning one place each section so the same
// shapes change colour. The marchers' fills, one an object; the outline cream; pupils black. Hex in sRGB.
export const SECTION = 64, FADE_BEATS = 4;
export const PATTERN_HUES = ['#1aa39b', '#d8337f', '#e7a91f'];
export const INK = '#fff1d2', PUPIL_C = '#0b0710', EYE_C = '#fffaf0', CHEEK = '#ff6f9c';
// each object: its body, its second colour (toast, laces, flower, screen, lid) and its feet
export const FILLS = {
  toaster: { body: '#58c7b8', second: '#d9954a', feet: '#e8457e' },
  sneaker: { body: '#ff5d8f', second: '#fff1d2', feet: '#4d8be8' },
  cactus: { body: '#4fbf5a', second: '#ff7fb0', feet: '#e7a91f' },
  tv: { body: '#8a6be8', second: '#2ad1e0', feet: '#ff5d8f' },
  teapot: { body: '#f2b632', second: '#d8337f', feet: '#1aa39b' },
};
export const srgbToLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const hexToLinear = h => [0, 2, 4].map(i => srgbToLinear(parseInt(h.slice(1 + i, 3 + i), 16) / 255));
export const sectionOf = b => Math.floor((Number.isFinite(b) ? b : 0) / SECTION);
// the pattern's three hues at a beat, rotated by the section, turning over the section's last bar (as linear RGB)
export function patternHues(beats) {
  const b = Number.isFinite(beats) ? beats : 0, s = sectionOf(b), t = smooth(SECTION - FADE_BEATS, SECTION, b - s * SECTION);
  const H = PATTERN_HUES.map(hexToLinear), n = H.length;
  return [0, 1, 2].map(k => { const A = H[mod(k + s, n)], B = H[mod(k + s + 1, n)]; return A.map((x, j) => lerp(x, B[j], t)); });
}
export const lumLinear = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
