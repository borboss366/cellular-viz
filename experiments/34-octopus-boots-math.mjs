// 34 · Octopus in Boots: the maths, apart from the drawing (node runs it in qa/runner/test/octopusboots34.test.mjs).
// Positions are in screen heights from the bottom left (x 0..aspect, y 0..1, y up), as the shader reads them.
//
// The character is the user's own drawing (7 Dec): a purple octopus with a doubled blue outline, lavender undersides
// with suckers, red heeled boots. Four tentacles wear the boots and dance; the other four wear gloves, wave, and do one
// bit at a time with a prop: a cocktail, a cigarette, a fan, a phone, the sunglasses. Each section it changes its
// outfit the way an octopus changes colour: a ripple of colour spots spreads from the head down the tentacles.

export const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
export const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = t => { const x = clamp01(t); return x * x * (3 - 2 * x); };
// integer hash (no sin): the same choices on every machine for the same seed
export const hash2 = (a, b) => {
  let x = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x846ca68b) >>> 0; x ^= x >>> 16;
  return x >>> 0;
};
export const unit = (a, b) => hash2(a, b) / 4294967296;

// ---------------------------------------------------------------- the figure
// The head (mantle) and the skirt under it; the tentacles start on the skirt. FLOOR: where the boots stand.
export const FIG = { CX: 0.5, HEAD_Y: 0.66, HEAD_RX: 0.15, HEAD_RY: 0.17, SKIRT_Y: 0.47, SKIRT_RX: 0.15, SKIRT_RY: 0.07, FLOOR: 0.1 };
export const N_PTS = 10;            // points along a tentacle (9 segments)
export const R_ROOT = 0.042, R_TIP = 0.017;
// the tentacles, left to right: 4 legs (booted, dancing) and 4 arms (gloved, waving). root: offset from the skirt's
// centre; rest: where the tip rests (offset from the root); side: which way the underside faces (+1 right, -1 left)
export const LEGS = [
  { root: [-0.085, -0.03], rest: [-0.2, -0.3], side: 1 },
  { root: [-0.03, -0.05], rest: [-0.07, -0.33], side: 1 },
  { root: [0.03, -0.05], rest: [0.07, -0.33], side: -1 },
  { root: [0.085, -0.03], rest: [0.2, -0.3], side: -1 },
];
export const ARMS = [
  { root: [-0.13, 0.0], rest: [-0.32, 0.06], side: -1 },   // left, lower: the fan
  { root: [-0.12, 0.04], rest: [-0.28, 0.24], side: -1 },  // left, upper: the cigarette
  { root: [0.12, 0.04], rest: [0.28, 0.24], side: 1 },     // right, upper: the cocktail
  { root: [0.13, 0.0], rest: [0.32, 0.06], side: 1 },      // right, lower: the phone (and the sunglasses)
];
export const ARM_OF = { fan: 0, smoke: 1, drink: 2, phone: 3, glasses: 3 };

// ---------------------------------------------------------------- the dance
// The four legs step in two pairs: the outer left and inner right on one beat, the others on the next. A lifted leg
// rises on the off-beat and lands (the stomp) on its beat. The body bobs down and squashes on every beat.
export const DANCE = { LIFT: 0.055, LIFT_CAP: 0.08, STEP_X: 0.025, BOB: 0.022, BOB_CAP: 0.035, SQUASH: 0.06, SQUASH_CAP: 0.1, SWAY: 0.03,
  // without a beat: a slow underwater sway, every leg floating a little
  FLOAT: 0.015 };
export const PAIRS = [[0, 2], [1, 3]];   // legs that step together
/** leg l's tip offset from rest at beat b: { dx, dy, stomp (0..1, 1 at the landing) }; k: the dance knob (0 sway,
 *  1 full stomp), g: beat gain, w: beat weight */
export function legStep(l, b, k = 0.5, g = 1, w = 1) {
  const bb = Number.isFinite(b) ? b : 0, n = Math.floor(bb), f = bb - n;
  const mine = PAIRS[n % 2].includes(l) === false;   // this pair lifts during beat n and lands on beat n + 1
  const amp = Math.min(DANCE.LIFT_CAP, DANCE.LIFT * (0.25 + 0.75 * clamp01(k)) * clampN(g, 0, 3)) * clamp01(w);
  const lift = mine ? Math.sin(Math.PI * f) : 0;
  const dir = l < 2 ? -1 : 1;
  const fl = DANCE.FLOAT * (1 - clamp01(w)) * Math.sin(2 * Math.PI * (bb / 4 + l * 0.27));
  return { dx: dir * DANCE.STEP_X * amp / DANCE.LIFT * lift, dy: amp * lift + fl, stomp: mine ? 0 : Math.max(0, 1 - f * 4) * clamp01(w) };
}
/** the body at beat b: { dx, dy, sx, sy, tilt } */
export function bodyPose(b, k = 0.5, g = 1, w = 1) {
  const bb = Number.isFinite(b) ? b : 0, f = bb - Math.floor(bb), gg = clampN(g, 0, 3), ww = clamp01(w), kk = 0.3 + 0.7 * clamp01(k);
  const hit = Math.exp(-f * 6);   // down on the beat, back up over it
  const bob = Math.min(DANCE.BOB_CAP, DANCE.BOB * kk * gg) * ww * hit;
  const sq = Math.min(DANCE.SQUASH_CAP, DANCE.SQUASH * kk * gg) * ww * hit;
  const sway = DANCE.SWAY * kk * Math.sin(Math.PI * bb / 2);              // side to side over two beats
  const float = 0.012 * (1 - ww) * Math.sin(2 * Math.PI * bb / 8);       // no beat: a slow bob under water
  return { dx: sway, dy: -bob + float, sx: 1 + 0.8 * sq, sy: 1 - sq, tilt: -0.06 * kk * Math.sin(Math.PI * bb / 2) };
}

// ---------------------------------------------------------------- the bits
export const BITS = ['drink', 'smoke', 'fan', 'phone', 'glasses'];
// the bits knob: one bit every 4, 2 or 1 bars; a bit lasts at most BIT_BEATS beats, the rest is waving
export const BIT_EVERY = [16, 8, 4], BIT_BEATS = 6;
export const bitEvery = k => BIT_EVERY[Math.min(BIT_EVERY.length - 1, Math.floor(clamp01(k) * BIT_EVERY.length))];
/** the bit of slot n: each round of five slots plays every bit once in a seeded order, and a round never starts with
 *  the bit the last one ended with, so none comes twice in a row */
function roundOrder(seed, r) {
  const o = BITS.map((_, i) => i);
  for (let i = o.length - 1; i > 0; i--) { const j = hash2(seed, r * 31 + i) % (i + 1); [o[i], o[j]] = [o[j], o[i]]; }
  return o;
}
function roundFixed(seed, r) {
  const o = roundOrder(seed, r);
  if (r > 0) { const prev = roundOrder(seed, r - 1); if (o[0] === prev[prev.length - 1]) [o[0], o[1]] = [o[1], o[0]]; }
  return o;
}
export function bitOf(seed, n) {
  const k = Math.max(0, Math.floor(n)), r = Math.floor(k / BITS.length);
  return BITS[roundFixed(seed, r)[k - r * BITS.length]];
}
/** the bit at beat b: { n, bit, t (0..1 through it, or -1 between bits), beats (its length) } */
export function bitAt(seed, b, every = 8, presses = 0) {
  const bb = Number.isFinite(b) ? b : 0, n = Math.floor(bb / every) + presses, a = bb - Math.floor(bb / every) * every;
  const len = Math.min(every, BIT_BEATS), bit = bitOf(seed, n);
  return { n, bit, t: a < len ? a / len : -1, beats: len };
}
// a bit's shape: the arm reaches in (0 .. REACH), acts, returns (RETURN .. 1)
export const REACH = 0.2, RETURN = 0.8;
/** how far the arm is at the bit's spot (0 resting .. 1 there) */
export const reachOf = t => (t < 0 ? 0 : t < REACH ? smooth(t / REACH) : t < RETURN ? 1 : 1 - smooth((t - RETURN) / (1 - RETURN)));

// ---------------------------------------------------------------- the outfits
// The outfit pattern of the skin; each section the next one, a ripple of colour spots spreading from the head over
// CHANGE_BEATS beats. The boots and gloves change colour with it.
export const OUTFITS = ['drawing', 'sailor', 'polka', 'leopard', 'tuxedo', 'hawaii'];
export const SECTION_BARS = 16, CHANGE_BEATS = 4, FRONT_MAX = 0.75, FRONT_WIDTH = 0.12;
/** the outfit of section s: the drawing itself first, then the others in a seeded order, round again; presses (X)
 *  move it on */
export function outfitOrder(seed) {
  const rest = OUTFITS.map((_, i) => i).slice(1);
  for (let i = rest.length - 1; i > 0; i--) { const j = hash2(seed, 100 + i) % (i + 1); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  return [0, ...rest];
}
export const outfitOf = (seed, s, presses = 0) => { const o = outfitOrder(seed); return o[(Math.max(0, Math.floor(s)) + presses) % o.length]; };
/** the ripple: radius of the front (screen heights from the head's centre) a beats into the change */
export const frontAt = a => (a < 0 ? -1 : mix(-FRONT_WIDTH, FRONT_MAX + FRONT_WIDTH, smooth(a / CHANGE_BEATS)));

// ---------------------------------------------------------------- the tentacles
/** a tentacle as N_PTS points from root to tip: a curve bent sideways, with a wave travelling down it.
 *  bend: how far the middle bows out (screen heights, signed); wave: { amp, phase }. Returns [{ x, y, r, s }] with s the
 *  length along the tentacle so far. */
export function tentacle(root, tip, bend = 0.04, wave = { amp: 0, phase: 0 }, rRoot = R_ROOT, rTip = R_TIP) {
  const dx = tip[0] - root[0], dy = tip[1] - root[1], L = Math.hypot(dx, dy) || 1e-6, nx = -dy / L, ny = dx / L;
  const cx = (root[0] + tip[0]) / 2 + nx * bend, cy = (root[1] + tip[1]) / 2 + ny * bend;
  const out = []; let s = 0;
  for (let i = 0; i < N_PTS; i++) {
    const t = i / (N_PTS - 1), u = 1 - t;
    let x = u * u * root[0] + 2 * u * t * cx + t * t * tip[0], y = u * u * root[1] + 2 * u * t * cy + t * t * tip[1];
    const wv = wave.amp * Math.sin(2 * Math.PI * (t * 1.2 - wave.phase)) * 4 * t * u;
    x += nx * wv; y += ny * wv;
    if (i) s += Math.hypot(x - out[i - 1].x, y - out[i - 1].y);
    out.push({ x, y, r: mix(rRoot, rTip, t), s });
  }
  return out;
}

// ---------------------------------------------------------------- the smoke
// A puff blows a ring from the mouth: it rises, grows and fades over SMOKE_BEATS beats
export const SMOKE_BEATS = 6, SMOKE_MAX = 4;
export function ringAt(r0, b) {
  const a = (b - r0.b) / SMOKE_BEATS;
  if (!(a >= 0 && a < 1)) return null;
  return { x: r0.x + 0.06 * Math.sin(a * 5 + r0.b), y: r0.y + 0.32 * a, r: 0.018 + 0.05 * a, alpha: (1 - a) * smooth(a * 8) };
}

// ---------------------------------------------------------------- beat strength
export const BEAT = { G_MAX: 3 };
export const beatTerms = g => ({ g: Number.isFinite(g) ? clampN(g, 0, BEAT.G_MAX) : 1 });
export const ENERGY = { ON: 0.35, GAP_S: 0.2 };
export const onsetCreate = () => ({ prev: 0, last: -1e9 });
export function energyOnset(O, kick, t) {
  const k = Number.isFinite(kick) ? kick : 0, on = k > ENERGY.ON && O.prev <= ENERGY.ON && t - O.last >= ENERGY.GAP_S;
  O.prev = k; if (on) O.last = t;
  return on;
}

// comfort (the tests and the box check these): the body never drops more than BOB_CAP on a beat, a leg never lifts
// more than LIFT_CAP, an outfit change takes CHANGE_BEATS beats (a ripple, never a flash)
export const COMFORT = { BOB_CAP: DANCE.BOB_CAP, LIFT_CAP: DANCE.LIFT_CAP, CHANGE_BEATS };
