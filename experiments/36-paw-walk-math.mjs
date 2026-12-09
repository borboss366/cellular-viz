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
  return { x, y, h: (unit(seed, 6) < 0.5 ? 0 : Math.PI) + (unit(seed, 7) - 0.5) * 0.6, side: 1, i: 0, n: 0, arc: 0, path: [{ x, y, arc: 0 }] };
}
const PATH_N = 64;
// the point on the walker's recent path at a distance along it (clamped to what is kept), and the path's direction there
export function pathAt(W, arc) {
  const P = W.path;
  if (P.length < 2) return { x: P[0].x, y: P[0].y, h: W.h };
  const s = clampN(arc, P[0].arc, P[P.length - 1].arc);
  let k = 1; while (k < P.length - 1 && P[k].arc < s) k++;
  const A = P[k - 1], B = P[k], f = B.arc > A.arc ? (s - A.arc) / (B.arc - A.arc) : 1;
  return { x: lerp(A.x, B.x, f), y: lerp(A.y, B.y, f), h: Math.atan2(B.y - A.y, B.x - A.x) };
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
// move the walker on by a distance, turning as it goes; the walker keeps its recent path (for the duck)
export function walk(W, dist, seed = 1) {
  const turn = turnOf(W, seed);
  // turns are per distance (a curvature), so a dog's or a running stride turns as tightly as a cat's walk
  W.h = wrapPi(W.h + turn * dist / WALK.UNIT); W.n++;
  W.x += Math.cos(W.h) * dist; W.y += Math.sin(W.h) * dist;
  W.arc += dist; W.path.push({ x: W.x, y: W.y, arc: W.arc }); if (W.path.length > PATH_N) W.path.shift();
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
// The duck (the user, 8 Dec: "duck footsteps together with the cat ones"): it waddles beside the cat, a step to each
// of the cat's, on the off-beat (the cat on the beat, the duck on the "and"), its webbed feet toed in. It walks the cat's own path
// a little behind it and off to one side, the side facing the middle of the frame (so near an edge it is never pushed
// out); when that side changes it crosses over behind the cat. So the two stay together whatever the cat does.
export const DUCK = { SIZE: 0.11, GAP: 0.06, TOE_IN: 0.22, RATE: 1, SIDE: 0.22, BEHIND: 0.24, CROSS: 0.07, HYST: 0.55, INNER: 0.3,
  CATCH: [0.5, 1.4], BOX: [1.5, 0.86], SEED: 7919 };
export function duckAt(C, seed = 1) {
  const D = { arc: Math.max(C.path[0].arc, C.arc - DUCK.BEHIND), off: DUCK.SIDE, eff: undefined, sgn: 1, x: 0, y: 0, h: C.h, side: 1, i: 0, seed: seed + DUCK.SEED };
  D.sgn = inwardOf(C, D.arc, 1); D.off = DUCK.SIDE * D.sgn;
  Object.assign(D, duckSpot(C, D));
  return D;
}
// which side of the path faces the middle (+1 its left), keeping the side it has until the other is clearly better
function inwardOf(C, arc, sgn) {
  const p = smoothAt(C, arc), lx = -Math.sin(p.h), ly = Math.cos(p.h);
  const inward = -(lx * p.x / 1.45 + ly * p.y / 0.8);   // the left normal against where it is, the frame squeezed to round
  return Math.abs(inward) > DUCK.HYST ? Math.sign(inward) : sgn;
}
// its spot: off the path to its side; in a tight turn it keeps closer in, so on the inside it never walks backwards
// and on the outside it never has to run (its steps stay within about 0.7 and 1.3 of the path's).
// The path is a line of strides with corners at the paws, so it is read smoothed: the mean of three points along it,
// the direction of the chord across them.
const SMOOTH = 0.1;
function smoothAt(C, arc) {
  const a = pathAt(C, arc - SMOOTH), b = pathAt(C, arc), c = pathAt(C, arc + SMOOTH);
  const cx = c.x - a.x, cy = c.y - a.y;   // no chord yet (a path of one point): the walker's heading
  return { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3, h: Math.hypot(cx, cy) > 1e-6 ? Math.atan2(cy, cx) : b.h };
}
function duckSpot(C, D) {
  const p = smoothAt(C, D.arc), lx = -Math.sin(p.h), ly = Math.cos(p.h);
  const k = wrapPi(smoothAt(C, D.arc + 0.1).h - smoothAt(C, D.arc - 0.1).h) / 0.2;   // the path's curvature, + turning left
  const want = Math.sign(D.off) * Math.min(Math.abs(D.off), DUCK.INNER / Math.max(1e-6, Math.abs(k)));
  // eased, a little a step, so a turn's change of side does not jump it sideways
  const off = D.eff === undefined ? want : D.eff + clampN(want - D.eff, -DUCK.CROSS, DUCK.CROSS);
  const lean = 0.5 * Math.atan2(off - (D.eff ?? off), Math.max(0.02, D.base ?? 0.1));   // crossing over: it heads across a little
  D.eff = off;
  return { x: clampN(p.x + lx * off, -DUCK.BOX[0], DUCK.BOX[0]), y: clampN(p.y + ly * off, -DUCK.BOX[1], DUCK.BOX[1]), h: p.h + lean };
}
// one step, to where the cat was a little before (phase: how far the cat is through its own step, 0..1, so the two
// steps between the cat's are even); after a jump or a pounce it catches up over a few steps. Its feet point along the
// path, leaning across it while it crosses over.
export function duckStep(D, C, catStride, phase = 0) {
  const base = catStride / DUCK.RATE, want = C.arc + catStride * clamp01(phase) - DUCK.BEHIND;
  D.arc = Math.min(C.arc - 0.02, D.arc + clampN(want - D.arc, base * DUCK.CATCH[0], base * DUCK.CATCH[1]));
  D.sgn = inwardOf(C, D.arc, D.sgn);
  D.off += clampN(DUCK.SIDE * D.sgn - D.off, -DUCK.CROSS, DUCK.CROSS);
  D.base = base;
  const q = duckSpot(C, D);
  D.h = q.h; D.x = q.x; D.y = q.y; D.side = -D.side; D.i++;
  const nx = Math.sin(D.h), ny = -Math.cos(D.h), j = unit(D.seed, 1000 + D.i), k = unit(D.seed, 2000 + D.i);
  return { x: D.x + nx * DUCK.GAP * D.side, y: D.y + ny * DUCK.GAP * D.side, ang: D.h + D.side * DUCK.TOE_IN + (j - 0.5) * 0.12,
    size: DUCK.SIZE * (0.95 + 0.1 * k), side: D.side, i: D.i, duck: true };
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
// the duck's: as long as the cat's, a little shorter
export const DUCK_TRAIL = { N: 40, FULL: 18, AGE: TRAIL.AGE, APPEAR: TRAIL.APPEAR };
export const alphaOf = (rank, age, T = TRAIL) => (1 - smooth(T.FULL, T.N, rank)) * (1 - smooth(T.AGE[0], T.AGE[1], age)) * smooth(0, T.APPEAR, age + 1e-6);
// the stamp: a print lands a little big and presses down to its size within a quarter beat (k is the beat term)
export const PRESS = { AMP: 0.22, BEATS: 0.25 };
export const pressOf = (age, k) => 1 + k * (1 - smooth(0, PRESS.BEATS, age));
// a ripple ring from a paw on the kick: grows to 0.37, fades over two beats
export const RING = { R0: 0.05, GROW: 0.32, RATE: 3, FADE: 2.2, END: 2, N: 6 };
export const ringAt = (age, amp) => (age < 0 || age > RING.END ? null
  : { r: RING.R0 + RING.GROW * (1 - Math.exp(-age * RING.RATE)), a: amp * Math.exp(-age * RING.FADE) * (1 - smooth(RING.END * 0.6, RING.END, age)) });

// ---------------------------------------------------------------- the dance (the user, 8 Dec: "more joyful and active")
// On each kick every print on the page hops: it swells a little and lifts, the newest first and the wave running back
// down the trail (a quarter beat to reach the 20th). On the snare (beats 2 and 4) the duck's feet wiggle.
export const DANCE = { HOP: 0.14, HOP_CAP: 0.3, LIFT: 0.22, WAVE: 0.0125, ATTACK: 0.05, DECAY: 0.18, WIGGLE: 0.32, WIGGLE_CAP: 0.6, WIGGLE_HZ: 3, WIGGLE_DECAY: 0.3 };
// a hop's envelope at t beats after it starts: a fast attack, a slow fall (no snap)
export const hopEnv = t => (t < 0 ? 0 : smooth(0, DANCE.ATTACK, t) * Math.exp(-Math.max(0, t - DANCE.ATTACK) / DANCE.DECAY));
// a print of rank r (0 the newest) t beats after the kick
export const hopOf = (t, rank) => hopEnv(t - rank * DANCE.WAVE);
export const wiggleOf = t => (t < 0 ? 0 : Math.sin(t * 2 * Math.PI * DANCE.WIGGLE_HZ) * Math.exp(-t / DANCE.WIGGLE_DECAY) * smooth(0, 0.04, t));
export const isSnare = (beat, bpb = 4) => { const k = ((Math.floor(beat) % bpb) + bpb) % bpb; return k === 1 || k === 3; };

// ---------------------------------------------------------------- puffs, splashes, hearts, sparkles
// Particles live for a beat or two in a pool of 64. A landing paw kicks out a few dots of ink, a duck's foot splashes
// a small ring of water, the cat and the duck crossing paths send up hearts, a pounce and a drop sparkles.
export const PART = { N: 64, PUFF: 5, PUFF_DIST: 0.075, PUFF_R: 0.013, PUFF_LIFE: 0.6, SPLASH_R: [0.025, 0.1], SPLASH_LIFE: 0.9,
  HEARTS: 3, HEART_R: 0.045, HEART_RISE: 0.22, HEART_LIFE: 2.2, SPARKS: 7, SPARK_R: 0.04, SPARK_DIST: 0.3, SPARK_LIFE: 1.4 };
export const KIND = { DOT: 0, HEART: 1, SPARK: 2, SPLASH: 3 };
// the dots kicked out by a landing foot (seeded by its number): out to the sides and ahead, never back under it
export function puffOf(pr, seed = 1, n = PART.PUFF, scale = 1) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const u = unit(seed, 9000 + pr.i * 7 + k), v = unit(seed, 9500 + pr.i * 7 + k);
    const a = pr.ang + (k / Math.max(1, n - 1) - 0.5) * 2.6 + (u - 0.5) * 0.4, d = PART.PUFF_DIST * scale * (0.7 + 0.6 * v);
    const r0 = pr.size * 0.45 * scale;
    out.push({ kind: KIND.DOT, x: pr.x + Math.cos(a + Math.PI / 2) * r0, y: pr.y + Math.sin(a + Math.PI / 2) * r0, dx: Math.cos(a + Math.PI / 2) * d, dy: Math.sin(a + Math.PI / 2) * d,
      r: PART.PUFF_R * scale * (0.7 + 0.6 * u), life: PART.PUFF_LIFE * (0.8 + 0.4 * v) });
  }
  return out;
}
export const splashOf = (x, y) => ({ kind: KIND.SPLASH, x, y, dx: 0, dy: 0, r: PART.SPLASH_R[0], life: PART.SPLASH_LIFE });
export function heartsOf(x, y, seed = 1, i = 0) {
  return Array.from({ length: PART.HEARTS }, (_, k) => {
    const u = unit(seed, 11000 + i * 5 + k);
    return { kind: KIND.HEART, x: x + (k - 1) * 0.07, y: y + (u - 0.5) * 0.04, dx: (k - 1) * 0.04, dy: PART.HEART_RISE * (0.8 + 0.4 * u), r: PART.HEART_R * (0.8 + 0.4 * u), life: PART.HEART_LIFE, phase: u * 6.28 };
  });
}
export function sparksOf(x, y, seed = 1, i = 0) {
  return Array.from({ length: PART.SPARKS }, (_, k) => {
    const u = unit(seed, 12000 + i * 9 + k), a = (k / PART.SPARKS) * 2 * Math.PI + u;
    return { kind: KIND.SPARK, x, y, dx: Math.cos(a) * PART.SPARK_DIST * (0.7 + 0.5 * u), dy: Math.sin(a) * PART.SPARK_DIST * (0.7 + 0.5 * u), r: PART.SPARK_R * (0.7 + 0.6 * u), life: PART.SPARK_LIFE, phase: u * 6.28 };
  });
}
// where a particle is age beats after it was made: it flies out and slows (an ease-out), and fades over its last 60%;
// a splash ring grows, a heart sways as it rises, a sparkle turns and shrinks
export function partAt(p, age) {
  const t = age / p.life;
  if (t < 0 || t >= 1) return null;
  const e = 1 - (1 - t) * (1 - t), a = smooth(0, 0.06, t) * (1 - smooth(0.4, 1, t));
  if (p.kind === KIND.SPLASH) return { x: p.x, y: p.y, r: lerp(PART.SPLASH_R[0], PART.SPLASH_R[1], e), a: a * 0.8, spin: 0 };
  if (p.kind === KIND.HEART) return { x: p.x + p.dx * e + 0.025 * Math.sin(age * 4 + p.phase), y: p.y + p.dy * e, r: p.r * (0.6 + 0.4 * smooth(0, 0.15, t)), a, spin: 0.25 * Math.sin(age * 3 + p.phase) };
  if (p.kind === KIND.SPARK) return { x: p.x + p.dx * e, y: p.y + p.dy * e, r: p.r * (1 - 0.6 * t), a, spin: p.phase + age * 2 };
  return { x: p.x + p.dx * e, y: p.y + p.dy * e, r: p.r * (1 - 0.4 * t), a: a * 0.85, spin: 0 };
}

// ---------------------------------------------------------------- they play by themselves
// On each drop (the paper turning, every 16 bars) the cat gets the zoomies, or on every other one pounces with a
// burst of sparkles. When the music gets busy they trot (twice the steps); a beat's rate is never above 4 steps.
export const PLAY = { BUSY_ON: 0.6, BUSY_OFF: 0.42, BUSY_TAU: 1.2, TROT: 2, RATE_MAX: 4 };
export const dropAction = section => (section % 2 === 0 ? 'zoomies' : 'pounce');
export function busyNext(busy, level) { return busy ? level > PLAY.BUSY_OFF : level > PLAY.BUSY_ON; }

// ---------------------------------------------------------------- visitors (the user: "randomly something like a giant
// dinosaur footprint appear, or a pirate with a wooden leg walking around in the corner")
// Now and then someone else passes: a dinosaur strides across the page in five giant prints, one every two beats, each
// landing with a big ring; or a pirate walks round a corner, boot, peg, boot, peg, on the beat. The first comes 4 bars
// in, then one every 24 to 40 bars; which one is the seed's.
export const VISIT = { FIRST: 16, GAP: [96, 160], N: 24, AGE: [32, 64], DINO: { N: 5, SIZE: 0.36, STRIDE: 0.82, GAP: 0.2, EVERY: 2 },
  PIRATE: { N: 12, BOOT: 0.11, PEG: 0.08, R: 0.62, GAP: 0.06, EVERY: 1 }, APPEAR: 0.3 };
export const VKIND = { DINO: 2, BOOT: 3, PEG: 4 };
export const visitorKind = (seed, n) => (unit(seed, 7000 + n) < 0.5 ? 'dino' : 'pirate');
// a giant print comes in over a third of a beat, not at once: at dusk it is a large pale shape, and the box's flash
// rows count how fast a 10-degree window brightens
export const visitAlpha = (age, kind = VKIND.DINO) => (1 - smooth(VISIT.AGE[0], VISIT.AGE[1], age)) * smooth(0, kind === VKIND.DINO ? VISIT.APPEAR : TRAIL.APPEAR, age + 1e-6);
// a visitor's prints, each with the beat it lands on (from `at`)
export function visitorPrints(kind, seed, n, at) {
  const u = k => unit(seed, 7100 + n * 13 + k);
  if (kind === 'dino') {
    const D = VISIT.DINO, dir = u(0) < 0.5 ? 1 : -1, h = (dir > 0 ? 0 : Math.PI) + (u(1) - 0.5) * 0.4, y0 = (u(2) - 0.5) * 0.6;
    // y0 is where it crosses the middle, so a slanted stride still keeps inside the frame's height
    const fx = Math.cos(h), fy = Math.sin(h), mid = (D.N - 1) / 2, out = [];
    for (let k = 0; k < D.N; k++) {
      const side = k % 2 ? 1 : -1, cx = fx * D.STRIDE * (k - mid), cy = y0 + fy * D.STRIDE * (k - mid);
      out.push({ kind: VKIND.DINO, x: cx + fy * D.GAP * side, y: cy - fx * D.GAP * side, ang: h - side * 0.12, size: D.SIZE * (0.96 + 0.08 * u(3 + k)), side, i: 100000 + n * 100 + k, at: at + k * D.EVERY });
    }
    return out;
  }
  // the pirate: round a corner, in from one edge and out at the other, a quarter circle about the corner
  const P = VISIT.PIRATE, sx = u(0) < 0.5 ? 1 : -1, sy = u(1) < 0.5 ? 1 : -1, cx = sx * 16 / 9, cy = sy * 1, out = [];
  // from the point on the bottom/top edge to the point on the side edge, the way round that is chosen
  const a0 = Math.atan2(0, -sx), a1 = Math.atan2(-sy, 0), dirA = u(2) < 0.5 ? 1 : -1;
  const from = dirA > 0 ? a0 : a1, to = dirA > 0 ? a1 : a0, span = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  for (let k = 0; k < P.N; k++) {
    const f = (k + 0.5) / P.N, a = from + span * f, side = k % 2 ? 1 : -1;
    const px = cx + Math.cos(a) * P.R, py = cy + Math.sin(a) * P.R, h = a + Math.sign(span) * Math.PI / 2;
    const nx = Math.sin(h), ny = -Math.cos(h), peg = side > 0;
    out.push({ kind: peg ? VKIND.PEG : VKIND.BOOT, x: px + nx * P.GAP * side, y: py + ny * P.GAP * side, ang: h + (peg ? 0 : -side * 0.06), size: peg ? P.PEG : P.BOOT, side, i: 200000 + n * 100 + k, at: at + k * P.EVERY });
  }
  return out;
}

// ---------------------------------------------------------------- beat strength, the no-beat kick
// g scales only the beat terms, each with its own cap; at g 1 the scene is as built. The steps are the clock's
// (like a cut on a beat), so at g 0 the animal still walks; it no longer stamps or sends rings.
export const BEAT = { G_MAX: 3, PRESS: PRESS.AMP, PRESS_CAP: 0.45, RING: 1, RING_CAP: 2 };
export function beatTerms(g) {
  const gg = Number.isFinite(g) ? clampN(g, 0, BEAT.G_MAX) : 1;
  return { g: gg, press: Math.min(BEAT.PRESS_CAP, BEAT.PRESS * gg), ring: Math.min(BEAT.RING_CAP, BEAT.RING * gg),
    hop: Math.min(DANCE.HOP_CAP, DANCE.HOP * gg), wiggle: Math.min(DANCE.WIGGLE_CAP, DANCE.WIGGLE * gg) };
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
export const DUCK_INK = 0.4;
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
  const out = Object.fromEntries(Object.keys(lab).map(k => [k, mixLab(lab[k], night[k], k === 'ink' ? di : d)]));
  // the duck's ink: the section's ink a third of the way to the accent, so the two trails tell apart and stay dark by day
  out.duck = mixLab(out.ink, withL(out.ring, out.ink[0]), DUCK_INK);
  return out;
}
export const sectionOf = b => { const s = Math.floor(b / SECTION); return ((s % PALETTES.length) + PALETTES.length) % PALETTES.length; };
// the palette at a beat: this section's, turning into the next one over the last bar of the section
export function paletteAt(beats, dusk = 0) {
  const b = Number.isFinite(beats) ? beats : 0, s = sectionOf(b), inS = b - Math.floor(b / SECTION) * SECTION;
  const t = smooth(SECTION - FADE_BEATS, SECTION, inS);
  const A = labOf(PALETTES[s], dusk), B = labOf(PALETTES[(s + 1) % PALETTES.length], dusk);
  const out = { name: t < 0.5 ? PALETTES[s].name : PALETTES[(s + 1) % PALETTES.length].name, section: s, fade: t };
  for (const k of ['a', 'b', 'c', 'ink', 'ring', 'duck']) out[k] = oklabToLinear(mixLab(A[k], B[k], t));
  return out;
}
// Rec. 709 luma of a linear colour, encoded to sRGB (the box's light rows read it the same way)
export const lumLinear = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
export const lumaSrgb = c => { const e = x => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055); const [r, g, b] = c.map(e); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
