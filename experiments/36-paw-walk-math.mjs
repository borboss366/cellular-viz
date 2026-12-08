// 36 · Paw Walk: the maths a test can run in node (no GL). The walker's path, its gait (where each paw lands), the
// trail's fade, the beat terms and their caps, the knobs' mappings, the no-beat onsets, the pastel palettes.
// Lengths are in units of half the frame's height: the frame is ±1 high and ±16/9 wide (narrower frames are fitted).

export const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
export const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
// integer hash (no sin): the same trail on every machine for the same seed
export const hash2 = (a, b) => {
  let x = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x846ca68b) >>> 0; x ^= x >>> 16;
  return x >>> 0;
};
export const unit = (a, b) => hash2(a, b) / 4294967296;

// ---------------------------------------------------------------- the path
// A wander: each step turns the heading a little, by a smooth seeded noise of the step's number, and steers back
// towards the middle near the frame's edges. So the walk never turns on the spot, curls and crosses its own trail
// now and then, and covers the whole page over a few sections.
export const WALK = { UNIT: 0.2, TURN: 0.3, TURN_MAX: 0.32, TURN_EDGE: 0.75, NOISE: 0.11, EDGE_X: [1.1, 1.45], EDGE_Y: [0.3, 0.6], STEER: 1, AHEAD: 0.5, PUSH: 2 };
// 1D value noise in -1..1, smooth, from the seed
export function noise1(seed, x) {
  const i = Math.floor(x), f = x - i, t = f * f * (3 - 2 * f);
  return lerp(unit(seed, 500 + i), unit(seed, 501 + i), t) * 2 - 1;
}
const wrapPi = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
export function walkerAt(seed = 1) {
  // it starts near the middle heading sideways, so its first steps (the trail laid on the first frame) stay inside
  const x = (unit(seed, 4) - 0.5) * 1.2, y = (unit(seed, 5) - 0.5) * 0.4;
  return { x, y, h: (unit(seed, 6) < 0.5 ? 0 : Math.PI) + (unit(seed, 7) - 0.5) * 0.6, side: 1, i: 0, n: 0 };
}
// the heading's turn for the next step: the wander, and near an edge a turn towards the heading with its outward part
// pushed back in (so it turns along the edge and back, the near way round, never across it)
export function turnOf(W, seed = 1) {
  const wander = WALK.TURN * noise1(seed, W.n * WALK.NOISE);
  // the edge as seen a little ahead, so the turn starts before the walker is there
  const ax = W.x + Math.cos(W.h) * WALK.AHEAD, ay = W.y + Math.sin(W.h) * WALK.AHEAD;
  const ex = smooth(WALK.EDGE_X[0], WALK.EDGE_X[1], Math.abs(ax)), ey = smooth(WALK.EDGE_Y[0], WALK.EDGE_Y[1], Math.abs(ay)), edge = Math.max(ex, ey);
  const vx = Math.cos(W.h) - WALK.PUSH * Math.sign(ax) * ex, vy = Math.sin(W.h) - WALK.PUSH * Math.sign(ay) * ey;
  let away = wrapPi(Math.atan2(vy, vx) - W.h);
  // nearly behind: turn the way that faces the middle sooner
  if (Math.abs(away) > 2.2) away = (Math.sin(W.h) * W.x - Math.cos(W.h) * W.y >= 0 ? 1 : -1) * Math.abs(away);
  const max = lerp(WALK.TURN_MAX, WALK.TURN_EDGE, edge);   // it turns tighter at the edge than in the open
  return clampN(wander * (1 - edge) + edge * WALK.STEER * away, -max, max);
}
// move the walker on by a distance, turning as it goes
export function walk(W, dist, seed = 1) {
  // turns are per distance (a curvature), so a dog's or a running stride turns as tightly as a cat's walk
  W.h = wrapPi(W.h + turnOf(W, seed) * dist / WALK.UNIT); W.n++;
  W.x += Math.cos(W.h) * dist; W.y += Math.sin(W.h) * dist;
  return W;
}

// ---------------------------------------------------------------- the gait
// The animal knob: 0 a cat (small round toes, a narrow line of prints), 1 a dog (oval toes with claw marks, bigger,
// a wider and longer stride). In between it is one animal growing into the other, still a paw.
export const CAT = { SIZE: 0.1, STRIDE: 0.2, GAP: 0.06 };
export const DOG = { SIZE: 0.125, STRIDE: 0.27, GAP: 0.085 };
export const gaitOf = k => { const a = clamp01(k); return { size: lerp(CAT.SIZE, DOG.SIZE, a), stride: lerp(CAT.STRIDE, DOG.STRIDE, a), gap: lerp(CAT.GAP, DOG.GAP, a) }; };
// The pace knob: steps per beat, half (one paw every other beat), one, or two (on the eighths)
export const paceRate = k => { const x = clamp01(k ?? 0.5); return x < 0.25 ? 0.5 : x < 0.75 ? 1 : 2; };
// Zoomies (trigger Z): three times the steps for two bars, a longer stride. Pounce (trigger X): four paws at once.
export const ZOOM = { BEATS: 8, RATE: 3, STRIDE: 1.35 };

// one step: the walker moves on and the next paw lands to its side (left, right, left …); a print toes out a little
// and every one differs a little, from the seed and its number
export function stepPrint(W, gait, seed = 1, strideK = 1) {
  walk(W, gait.stride * strideK, seed);
  W.side = -W.side; W.i++;
  const nx = Math.sin(W.h), ny = -Math.cos(W.h);   // the right-hand side of the heading
  const j = unit(seed, 1000 + W.i), k = unit(seed, 2000 + W.i);
  return { x: W.x + nx * gait.gap * W.side, y: W.y + ny * gait.gap * W.side, ang: W.h - W.side * 0.1 + (j - 0.5) * 0.16,
    size: gait.size * (0.95 + 0.1 * k), side: W.side, i: W.i };
}
// a pounce: both front paws side by side, both hind paws close behind them
export function pouncePrints(W, gait, seed = 1) {
  walk(W, gait.stride * 1.5, seed);
  const fx = Math.cos(W.h), fy = Math.sin(W.h), nx = fy, ny = -fx, out = [];
  for (const [ahead, side] of [[-0.9, -1], [-0.9, 1], [0, -1], [0, 1]]) {
    W.i++;
    out.push({ x: W.x + fx * gait.stride * ahead + nx * gait.gap * 1.7 * side, y: W.y + fy * gait.stride * ahead + ny * gait.gap * 1.7 * side,
      ang: W.h - side * 0.12, size: gait.size * (ahead < 0 ? 0.94 : 1.04), side, i: W.i });
  }
  return out;
}

// ---------------------------------------------------------------- the trail
// The newest 20 prints are full, older ones fade out by the 48th; a print also fades over 12 to 24 bars, so in
// silence (no steps) the trail lingers and then goes, leaving the pastel paper.
export const TRAIL = { N: 48, FULL: 20, AGE: [48, 96], APPEAR: 0.04 };
export const alphaOf = (rank, age) => (1 - smooth(TRAIL.FULL, TRAIL.N, rank)) * (1 - smooth(TRAIL.AGE[0], TRAIL.AGE[1], age)) * smooth(0, TRAIL.APPEAR, age + 1e-6);
// the stamp: a print lands a little big and presses down to its size within a quarter beat (k is the beat term)
export const PRESS = { AMP: 0.22, BEATS: 0.25 };
export const pressOf = (age, k) => 1 + k * (1 - smooth(0, PRESS.BEATS, age));
// a ripple ring from a paw on the kick: grows to 0.37, fades over two beats
export const RING = { R0: 0.05, GROW: 0.32, RATE: 3, FADE: 2.2, END: 2, N: 6 };
export const ringAt = (age, amp) => (age < 0 || age > RING.END ? null
  : { r: RING.R0 + RING.GROW * (1 - Math.exp(-age * RING.RATE)), a: amp * Math.exp(-age * RING.FADE) * (1 - smooth(RING.END * 0.6, RING.END, age)) });

// ---------------------------------------------------------------- beat strength, the no-beat kick
// g scales only the beat terms, each with its own cap; at g 1 the scene is as built. The steps are the clock's
// (like a cut on a beat), so at g 0 the animal still walks; it no longer stamps or sends rings.
export const BEAT = { G_MAX: 3, PRESS: PRESS.AMP, PRESS_CAP: 0.45, RING: 1, RING_CAP: 2 };
export function beatTerms(g) {
  const gg = Number.isFinite(g) ? clampN(g, 0, BEAT.G_MAX) : 1;
  return { g: gg, press: Math.min(BEAT.PRESS_CAP, BEAT.PRESS * gg), ring: Math.min(BEAT.RING_CAP, BEAT.RING * gg) };
}
export const ENERGY = { ON: 0.35, GAP_S: 0.2 };
export const onsetCreate = () => ({ prev: 0, last: -1e9 });
export function energyOnset(O, kick, t) {
  const k = Number.isFinite(kick) ? kick : 0, on = k > ENERGY.ON && O.prev <= ENERGY.ON && t - O.last >= ENERGY.GAP_S;
  O.prev = k; if (on) O.last = t;
  return on;
}

// ---------------------------------------------------------------- colour
// Four pastel papers, one a section (16 bars), each turning into the next over the section's last bar: two pastels
// for the paper's slow gradient (a, b), a paler one for the drifting clouds (c), the ink of the prints and the ring's
// accent. The dusk knob takes the paper down to the same hues at night, and the prints become pale and glow.
export const SECTION = 64, FADE_BEATS = 4;
export const PALETTES = [
  { name: 'peach', a: '#ffd9c7', b: '#dccdf5', c: '#fff1e6', ink: '#6e3b63', ring: '#ff7fa8' },
  { name: 'mint', a: '#c8eedd', b: '#c9e2f8', c: '#effbf6', ink: '#2f4f6e', ring: '#45aee0' },
  { name: 'butter', a: '#fbefc0', b: '#f8cfdd', c: '#fffaf0', ink: '#6b4235', ring: '#ff9a4d' },
  { name: 'lilac', a: '#e4d4f7', b: '#c7f0ef', c: '#f7f2ff', ink: '#3f3a78', ring: '#8f7cff' },
];
// The day paper is the same hues at Oklab L 0.78 (clouds 0.82) with a little more chroma: a dusty pastel. The box's
// light gates (frame mean L <= 0.60, a 10-degree window <= 0.80, linear luminance) failed the full pastels at 0.77
// and 0.86 (#463 run 1); the user chose a darker default over a ruling on the gate (8 Dec).
export const DAY = { L_PAPER: 0.78, L_CLOUD: 0.82, CHROMA: 1.25 };
export const DUSK = { L_PAPER: 0.25, L_CLOUD: 0.31, CHROMA: 1, L_INK: 0.9 };
export const srgbToLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const hexToLinear = h => [0, 2, 4].map(i => srgbToLinear(parseInt(h.slice(1 + i, 3 + i), 16) / 255));
export function linearToOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export function oklabToLinear([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
    .map(x => Math.max(0, x));
}
const mixLab = (A, B, t) => A.map((x, i) => x + (B[i] - x) * t);
const withL = ([, a, b], L, chroma = 1) => [L, a * chroma, b * chroma];
// a palette's five colours in Oklab, at dusk 0 (day) and 1 (night)
function labOf(P, dusk) {
  const raw = Object.fromEntries(['a', 'b', 'c', 'ink', 'ring'].map(k => [k, linearToOklab(hexToLinear(P[k]))]));
  const lab = { ...raw, a: withL(raw.a, DAY.L_PAPER, DAY.CHROMA), b: withL(raw.b, DAY.L_PAPER, DAY.CHROMA), c: withL(raw.c, DAY.L_CLOUD, DAY.CHROMA) };
  const night = { a: withL(lab.a, DUSK.L_PAPER, DUSK.CHROMA), b: withL(lab.b, DUSK.L_PAPER, DUSK.CHROMA), c: withL(lab.c, DUSK.L_CLOUD, 1.6),
    ink: withL(raw.a, DUSK.L_INK, 1.4), ring: lab.ring };
  // the ink turns pale before the paper is dark, so halfway the prints are light on a mid paper, not grey on grey
  const d = clamp01(dusk), di = smooth(0.1, 0.55, d);
  return Object.fromEntries(Object.keys(lab).map(k => [k, mixLab(lab[k], night[k], k === 'ink' ? di : d)]));
}
export const sectionOf = b => { const s = Math.floor(b / SECTION); return ((s % PALETTES.length) + PALETTES.length) % PALETTES.length; };
// the palette at a beat: this section's, turning into the next one over the last bar of the section
export function paletteAt(beats, dusk = 0) {
  const b = Number.isFinite(beats) ? beats : 0, s = sectionOf(b), inS = b - Math.floor(b / SECTION) * SECTION;
  const t = smooth(SECTION - FADE_BEATS, SECTION, inS);
  const A = labOf(PALETTES[s], dusk), B = labOf(PALETTES[(s + 1) % PALETTES.length], dusk);
  const out = { name: t < 0.5 ? PALETTES[s].name : PALETTES[(s + 1) % PALETTES.length].name, section: s, fade: t };
  for (const k of ['a', 'b', 'c', 'ink', 'ring']) out[k] = oklabToLinear(mixLab(A[k], B[k], t));
  return out;
}
// Rec. 709 luma of a linear colour, encoded to sRGB (the box's light rows read it the same way)
export const lumLinear = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
export const lumaSrgb = c => { const e = x => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055); const [r, g, b] = c.map(e); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
