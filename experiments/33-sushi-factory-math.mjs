// 33 · Sushi Factory: the maths, apart from the drawing (node runs it in qa/runner/test/sushifactory33.test.mjs).
// Positions are in screen heights from the bottom left (x 0..aspect, y 0..1, y up), as the shader reads them.
//
// The line is an indexed transfer line: three belts in a zigzag, every part one slot apart, and the belts move one slot
// per step and then stand while the machines work. A step is a beat at the speed knob's middle (half a beat at the
// top, two beats at the bottom). Everything a part looks like follows from how far along the route it is, so nothing
// is simulated per part: part k entered at step k, so at belt offset O it is at route position O - k (slots).

export const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
export const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
// integer hash (no sin): the same parts on every machine for the same seed
export const hash2 = (a, b) => {
  let x = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x846ca68b) >>> 0; x ^= x >>> 16;
  return x >>> 0;
};
export const unit = (a, b) => hash2(a, b) / 4294967296;

// ---------------------------------------------------------------- the route
// Three belts, top to bottom, each SLOTS_PER_BELT slots wide; a part drops from the end of one to the start of the
// next in one slot (a chute). After the last belt it runs off the right edge.
export const BELT_Y = [0.71, 0.43, 0.15];
export const X_LEFT = 0.2, X_RIGHT = 1.58, SLOTS_PER_BELT = 8;
export const D = (X_RIGHT - X_LEFT) / (SLOTS_PER_BELT - 1);   // slot spacing, screen heights
export const BELT_SLOTS = BELT_Y.map((_, j) => j * SLOTS_PER_BELT);   // the route position of each belt's first slot
export const ROUTE_END = BELT_Y.length * SLOTS_PER_BELT - 1;         // the last belt's last slot
export const EXIT_SLOTS = 2;                                         // slots it takes to leave the frame
export const DROP_SWING = 0.07;                                      // how far a falling part swings out past the end

/** route position (slots, float) -> { x, y, belt, drop (0..1 while falling, else -1), dir (+1 right, -1 left) } */
export function routeXY(pos) {
  const p = Number.isFinite(pos) ? pos : 0;
  if (p < 0) return { x: X_LEFT + p * D, y: BELT_Y[0], belt: 0, drop: -1, dir: 1 };
  const j = Math.floor(p / SLOTS_PER_BELT), i = p - j * SLOTS_PER_BELT;
  if (j >= BELT_Y.length) {   // past the last belt: off to the right
    const dir = beltDir(BELT_Y.length - 1);
    return { x: X_RIGHT + (p - ROUTE_END) * D * dir, y: BELT_Y[BELT_Y.length - 1], belt: BELT_Y.length - 1, drop: -1, dir };
  }
  const dir = beltDir(j), x0 = dir > 0 ? X_LEFT : X_RIGHT;
  if (i <= SLOTS_PER_BELT - 1 || j === BELT_Y.length - 1) return { x: x0 + i * D * dir, y: BELT_Y[j], belt: j, drop: -1, dir };
  // the chute: from this belt's end down to the next belt's start, a short swing out and a fall that speeds up
  const t = i - (SLOTS_PER_BELT - 1), xe = dir > 0 ? X_RIGHT : X_LEFT;
  return { x: xe + dir * DROP_SWING * Math.sin(Math.PI * t), y: BELT_Y[j] - (BELT_Y[j] - BELT_Y[j + 1]) * t * t, belt: j, drop: t, dir };
}
export const beltDir = j => (j % 2 === 0 ? 1 : -1);

// ---------------------------------------------------------------- the machines
// Each stands over one slot of the route. FLAG: what a part has after the machine worked on it (when the menu uses it).
export const FLAG = { RICE: 1, PRESSED: 2, NORI: 4, WASABI: 8, FISH: 16, SLICED: 32, TORCHED: 64, ROE: 128, EYES: 256, CHECKED: 512 };
export const MACHINES = [
  { kind: 'hopper', slot: 1, flag: FLAG.RICE },
  { kind: 'press', slot: 3, flag: FLAG.PRESSED },
  { kind: 'nori', slot: 5, flag: FLAG.NORI },
  { kind: 'wasabi', slot: 6, flag: FLAG.WASABI },
  { kind: 'arm', slot: 9, flag: FLAG.FISH },
  { kind: 'slicer', slot: 11, flag: FLAG.SLICED },
  { kind: 'torch', slot: 13, flag: FLAG.TORCHED },
  { kind: 'roe', slot: 17, flag: FLAG.ROE },
  { kind: 'eyes', slot: 19, flag: FLAG.EYES },
  { kind: 'scanner', slot: 21, flag: FLAG.CHECKED },
];
export const KIND_ID = Object.fromEntries(['hopper', 'press', 'nori', 'wasabi', 'arm', 'slicer', 'torch', 'roe', 'eyes', 'scanner'].map((k, i) => [k, i]));

// ---------------------------------------------------------------- the menu
// The four menus; the machines a part's menu does not use stand idle as it passes. One is featured each section (16 bars).
export const MENUS = [
  { name: 'nigiri', uses: FLAG.RICE | FLAG.PRESSED | FLAG.WASABI | FLAG.FISH | FLAG.TORCHED | FLAG.EYES | FLAG.CHECKED },
  { name: 'maki', uses: FLAG.RICE | FLAG.PRESSED | FLAG.NORI | FLAG.WASABI | FLAG.FISH | FLAG.SLICED | FLAG.EYES | FLAG.CHECKED },
  { name: 'uramaki', uses: FLAG.RICE | FLAG.PRESSED | FLAG.NORI | FLAG.FISH | FLAG.SLICED | FLAG.EYES | FLAG.CHECKED },
  { name: 'gunkan', uses: FLAG.RICE | FLAG.PRESSED | FLAG.NORI | FLAG.ROE | FLAG.EYES | FLAG.CHECKED },
];
export const SECTION_BARS = 16;
/** the menu of section n: a seeded start, then each section the next one; presses of "next menu" add on */
export const menuOf = (seed, section, presses = 0) => (((hash2(seed, 77) % MENUS.length) + Math.max(0, Math.floor(section)) + presses) % MENUS.length + MENUS.length) % MENUS.length;

// The parts are mixed (the user, 7 Dec: "lets mix the types"): each part's type is drawn when it enters, seeded per
// part. The section's menu is the featured one, FEATURED of the parts; the other three share the rest equally.
export const FEATURED = 0.4;
export function partMenu(seed, k, featured) {
  const u = unit(seed, k * 7 + 3), f = ((featured % MENUS.length) + MENUS.length) % MENUS.length;
  if (u < FEATURED) return f;
  const i = Math.min(MENUS.length - 2, Math.floor((u - FEATURED) / (1 - FEATURED) * (MENUS.length - 1)));
  return (f + 1 + i) % MENUS.length;
}

// a machine is working (the menu uses it and a part stands under it); the flag lands at its action point in the dwell
export const uses = (menu, flag) => (MENUS[menu].uses & flag) !== 0;

// ---------------------------------------------------------------- the steps
// Speed knob: one step each 2, 1 or 1/2 beat. A change takes effect on the next even beat, where every rate is on a
// whole step, so the parts never jump.
export const RATES = [0.5, 1, 2];
export const rateOf = k => RATES[Math.min(RATES.length - 1, Math.floor(clamp01(k) * RATES.length))];
// The step's shape: the belt moves in the first MOVE of it, with a small overshoot that settles (back-out), and stands
// for the rest while the machines work.
export const STEP = { MOVE: 0.42, OVERSHOOT: 1.4 };
export function moveCurve(u) {
  const x = clamp01(u / STEP.MOVE), s = STEP.OVERSHOOT, y = x - 1;
  return 1 + (s + 1) * y * y * y + s * y * y;   // back-out: 0 at 0, 1 at 1, a little past 1 just before
}
/** the clock: { c (steps), rate, off, pending } advanced from beat b0 to b1; a jump resets it */
export const stepsCreate = (rate = 1) => ({ c: 0, rate, off: 0, pending: null, init: false });
export function stepsAdvance(S, b, wantRate) {
  if (!Number.isFinite(b)) return S;
  if (!S.init) { S.rate = wantRate; S.off = 0; S.c = b * S.rate; S.init = true; S.lastB = b; S.pending = null; return S; }
  if (wantRate !== S.rate) S.pending = wantRate; else S.pending = null;
  // the next even beat past the last frame: switch there, keeping the count continuous (an integer offset)
  if (S.pending !== null && Math.floor(b / 2) > Math.floor(S.lastB / 2)) {
    const edge = 2 * Math.floor(b / 2), cEdge = edge * S.rate + S.off;
    S.rate = S.pending; S.off = Math.round(cEdge - edge * S.rate); S.pending = null;
  }
  S.c = b * S.rate + S.off; S.lastB = b;
  return S;
}
/** the belt offset (slots) at step count c: stepped (w 1) or running smoothly (w 0), and the phase u of this step */
export function beltOffset(c, w) {
  const n = Math.floor(c), u = c - n, ww = clamp01(w);
  return { O: (1 - ww) * c + ww * (n + moveCurve(u)), u, n, dwell: u >= STEP.MOVE ? (u - STEP.MOVE) / (1 - STEP.MOVE) : -1 };
}
// where in the dwell each machine acts (0..1 of the dwell): its flag lands there
export const ACT_AT = 0.25;

// ---------------------------------------------------------------- the parts
export const CROWD = { MIN: 0.4 };   // at crowd 0, 40 % of the slots carry a part: dark, never empty
export const crowdFrac = k => CROWD.MIN + (1 - CROWD.MIN) * clamp01(k);
// a part enters at every step; whether that slot carries one is seeded per part, never per frame
export const partOn = (seed, k, frac) => unit(seed, k + 1000003) < frac;

/** how far machine work on a part at d slots past the machine has got (0..1, -1: not under it): stepped (w >= 0.5),
 *  the dwell of this step while the part stands there; smooth, how far it is through the half slot either side */
export function workPhase(d, u, w) {
  if (!(d > -0.5 && d < 0.5)) return -1;
  if (w < 0.5) return d + 0.5;
  return u >= STEP.MOVE ? (u - STEP.MOVE) / (1 - STEP.MOVE) : -1;
}
/** what part k at route position pos has (FLAG bits), for its menu; u: this step's phase, w: the step weight. A flag
 *  lands when the machine's work reaches ACT_AT (the press is down, the blade through), and stays */
export function partFlags(menu, pos, u, w) {
  let f = 0;
  for (const m of MACHINES) {
    if (!uses(menu, m.flag)) continue;
    const d = pos - m.slot;
    if (d >= 0.5 || workPhase(d, u, w) >= ACT_AT) f |= m.flag;
  }
  return f;
}

/** the parts in frame at belt offset O: [{ k, pos, x, y, menu, flags, drop, dir }]; menuOfPart(k) gives each its menu */
export function partsAt(seed, O, frac, menuOfPart, u = 0, w = 1, max = 40) {
  const out = [], hi = Math.floor(O), lo = Math.floor(O - (ROUTE_END + EXIT_SLOTS + 1));
  for (let k = hi; k >= lo && out.length < max; k--) {
    const pos = O - k;
    if (pos < -0.5 || pos > ROUTE_END + EXIT_SLOTS) continue;
    if (!partOn(seed, k, frac)) continue;
    const menu = menuOfPart(k), r = routeXY(pos);
    out.push({ k, pos, x: r.x, y: r.y, menu, flags: partFlags(menu, pos, u, w), drop: r.drop, dir: r.dir });
  }
  return out;
}

/** each machine's state: a part under it (within half a slot), working (its menu uses the machine), the work's phase */
export function machineStates(seed, O, frac, menuOfPart, u, w) {
  return MACHINES.map(m => {
    const k = Math.round(O - m.slot), d = O - k - m.slot, under = partOn(seed, k, frac);
    const menu = under ? menuOfPart(k) : null, dwell = under ? workPhase(d, u, w) : -1;
    const r = routeXY(m.slot);
    return { kind: m.kind, id: KIND_ID[m.kind], x: r.x, y: r.y, under, working: under && dwell >= 0 && uses(menu, m.flag), dwell, menu };
  });
}

// ---------------------------------------------------------------- the hero
// Every HERO.BEATS beats the line sends one finished piece to the centre: it flies up from the end of the line in a
// beat, then dances a routine of 3 beats: one full turn on the beat, then two beats of wiggle and flex to the music.
// A seeded coin per piece decides whether it dances the routine once more or flies off after the first; after one
// routine the line has 3 beats alone in the centre (the user, 7 Dec: "the sushi spins, it is a bit dizzying. let it
// spin once then wiggle and flex to the music for two beats then either fly away or repeat").
export const HERO = { BEATS: 8, IN: 1, SPIN: 1, WIGGLE: 2, OUT: 1, SCALE: 4.2, CX: 0.5, CY: 0.5, BOB: 0.012, REPEAT: 0.5,
  // the wiggle: a rock side to side on the eighths (radians), a lean into each beat (shear), a squash on each kick
  ROCK: 0.2, ROCK_CAP: 0.32, LEAN: 0.18, LEAN_CAP: 0.3, SQUASH: 0.16, SQUASH_CAP: 0.26, SQUASH_S: 0.16,
  // no beat: the turn takes 2 beats
  SPIN_NOBEAT: 2, SPIN_CAP: 4.5 };
export const ROUTINE = HERO.SPIN + HERO.WIGGLE;
/** does hero n dance its routine twice? In each pair of pieces (4 bars) one dances twice and one once, the order
 *  seeded, so the same kind never comes three times in a row */
export const heroRepeats = (seed, n) => ((n & 1) === 0) !== (unit(seed, Math.floor(n / 2) * 131 + 17) < HERO.REPEAT);
/** the hero's phase at beat b: { n, a (beats into it), stage 'in' | 'spin' | 'wiggle' | 'out' | 'gap', sa (beats into
 *  the stage), routine (0 or 1), repeats, outAt (beat of the 8 it leaves at) } */
export function heroPhase(b, start = 0, seed = 1) {
  const x = (Number.isFinite(b) ? b : 0) - start, n = Math.floor(x / HERO.BEATS), a = x - n * HERO.BEATS;
  const repeats = heroRepeats(seed, n), routines = repeats ? 2 : 1, outAt = HERO.IN + routines * ROUTINE;
  let stage, sa, routine = 0;
  if (a < HERO.IN) { stage = 'in'; sa = a; }
  else if (a < outAt) {
    const r = a - HERO.IN; routine = Math.floor(r / ROUTINE); const ra = r - routine * ROUTINE;
    if (ra < HERO.SPIN) { stage = 'spin'; sa = ra; } else { stage = 'wiggle'; sa = ra - HERO.SPIN; }
  } else if (a < outAt + HERO.OUT) { stage = 'out'; sa = a - outAt; }
  else { stage = 'gap'; sa = a - outAt - HERO.OUT; }
  return { n, a, stage, sa, routine, repeats, outAt };
}
const easeOut = t => 1 - (1 - t) ** 3, easeIn = t => t * t * t;
export const smooth = t => { const x = clamp01(t); return x * x * (3 - 2 * x); };
/** where the hero is: { x, y, s (scale), on }, aspect: the frame's width in screen heights */
export function heroPlace(seed, ph, aspect = 16 / 9) {
  const cx = HERO.CX * aspect, cy = HERO.CY;
  const start = routeXY(ROUTE_END);   // the end of the line
  if (ph.stage === 'gap') return { x: cx, y: cy, s: 0, on: false };
  if (ph.stage === 'in') {
    const t = easeOut(clamp01(ph.sa / HERO.IN));
    // an arc: up out of the line, over to the centre
    return { x: start.x + (cx - start.x) * t, y: start.y + (cy - start.y) * t + 0.18 * Math.sin(Math.PI * t), s: 1 + (HERO.SCALE - 1) * t, on: true };
  }
  if (ph.stage === 'spin' || ph.stage === 'wiggle') {
    const bob = HERO.BOB * Math.sin(Math.PI * (ph.a - HERO.IN));
    return { x: cx, y: cy + bob, s: HERO.SCALE, on: true };
  }
  // off out of the frame in a seeded direction (up-left, up, up-right), speeding up and shrinking into the distance (to
  // 0.4 of its size: at 0.65 the big piece swept into a dark window too fast, a rise of 0.248 in 100 ms, #457 round 1)
  const t = easeIn(clamp01(ph.sa / HERO.OUT));
  const ang = Math.PI * (0.15 + 0.7 * unit(seed, ph.n * 31 + 7));
  const dist = 1.6 * aspect;
  return { x: cx + Math.cos(ang) * dist * t, y: cy + Math.sin(ang) * dist * t, s: HERO.SCALE * (1 - 0.6 * t), on: true };
}
// Each turn goes one of four ways, seeded (the user, 7 Dec: "spin the sushi in random directions"): clockwise,
// counter-clockwise, a flip over sideways (around the upright axis) or a somersault (around the level axis). The two
// flips are drawn in 2D as the piece narrowing to its edge and back, a little darker while its back is to us. A
// piece that dances twice turns a different way the second time.
export const TURNS = ['cw', 'ccw', 'flipH', 'flipV'];
export function heroTurn(seed, n, routine = 0) {
  const t0 = Math.floor(unit(seed, n * 17 + 5) * TURNS.length) % TURNS.length;
  if (!routine) return TURNS[t0];
  return TURNS[(t0 + 1 + Math.floor(unit(seed, n * 17 + 6) * (TURNS.length - 1)) % (TURNS.length - 1)) % TURNS.length];
}
// Edge-on a piece shows its side, a third of its width: it has thickness. Narrowing to a sliver made the centre
// window go from dark to the whole lit piece in a tenth of a second (the box, #457 round 1: a rise of 0.2515 in
// 100 ms against the 0.25 gate). The bright face is unchanged.
export const EDGE_MIN = 0.33;
const edge = c => (c < 0 ? -1 : 1) * (EDGE_MIN + (1 - EDGE_MIN) * Math.abs(c));

/** the hero's pose: { angle (turns), sx, sy, shear, light, travel }. b: the beat (the rock and the lean ride it), g: the beat gain,
 *  w: the beat weight, squash: the kick envelope 0..1. The turn is one whole turn (it always ends upright), only with a
 *  beat gain; the rock, lean and squash are beat terms with their caps. */
export function heroPose(ph, b, g = 1, w = 1, squash = 0, turn = 'ccw') {
  const gg = Number.isFinite(g) ? clampN(g, 0, 3) : 1, ww = clamp01(w);
  let angle = 0, rock = 0, lean = 0;
  if (ph.stage === 'spin' && gg > 0.25) {
    // the turn starts on the beat; without a beat it is slower and spills into the wiggle's first beat
    const dur = HERO.SPIN + (HERO.SPIN_NOBEAT - HERO.SPIN) * (1 - ww);
    angle = smooth(ph.sa / dur);
  }
  if (ph.stage === 'wiggle') {
    const dur = HERO.SPIN_NOBEAT - HERO.SPIN;
    if (gg > 0.25 && ww < 1 && ph.sa < dur * (1 - ww)) angle = smooth((ph.sa + HERO.SPIN) / (HERO.SPIN + dur * (1 - ww)));
    // in and out of the wiggle over a quarter beat, so it never snaps
    const env = smooth(ph.sa / 0.25) * smooth((HERO.WIGGLE - ph.sa) / 0.25);
    const k = env * gg * (0.35 + 0.65 * ww);
    rock = Math.min(HERO.ROCK_CAP, HERO.ROCK * k) * Math.sin(2 * Math.PI * 2 * ph.sa);   // twice a beat
    lean = Math.min(HERO.LEAN_CAP, HERO.LEAN * k) * Math.sin(Math.PI * ph.sa + 0.5 * Math.PI);  // one way, then the other
  }
  const sq = Math.min(HERO.SQUASH_CAP, HERO.SQUASH * gg * clamp01(squash));
  // the turn's progress p (0..1) the way this turn goes
  const p = angle % 1, c = Math.cos(2 * Math.PI * p);
  const spin = turn === 'cw' ? -p : turn === 'ccw' ? p : 0;
  const fx = turn === 'flipH' ? edge(c) : 1, fy = turn === 'flipV' ? edge(c) : 1;
  return { angle: spin + rock / (2 * Math.PI), sx: (1 + 0.8 * sq) * fx, sy: (1 - sq) * fy, shear: lean,
    light: 0.6 + 0.4 * Math.abs(fx * fy),
    // how far it has turned, whichever way, plus the rock (turns): its rate is the comfort gate's number
    travel: p + rock / (2 * Math.PI) };
}
/** the kick envelope for the squash: a kick sets it to 1, it falls back in SQUASH_S */
export const squashStep = (e, dt, kicked) => (kicked ? 1 : e * Math.exp(-Math.max(0, dt) / HERO.SQUASH_S));

// ---------------------------------------------------------------- beat strength, activity, the no-beat kick
export const BEAT = { G_MAX: 3, STRIP: 0.35, STRIP_CAP: 0.7, DUST: 1, DUST_CAP: 2 };
export function beatTerms(g) {
  const gg = Number.isFinite(g) ? clampN(g, 0, BEAT.G_MAX) : 1;
  return { g: gg, strip: Math.min(BEAT.STRIP_CAP, BEAT.STRIP * gg), dust: Math.min(BEAT.DUST_CAP, BEAT.DUST * gg) };
}
export const ENERGY = { ON: 0.35, GAP_S: 0.2 };
export const onsetCreate = () => ({ prev: 0, last: -1e9 });
export function energyOnset(O, kick, t) {
  const k = Number.isFinite(kick) ? kick : 0, on = k > ENERGY.ON && O.prev <= ENERGY.ON && t - O.last >= ENERGY.GAP_S;
  O.prev = k; if (on) O.last = t;
  return on;
}

// ---------------------------------------------------------------- colour
// The colour knob: izakaya neon (0) to a cold factory (1). Each palette in linear light; mixed in Oklab.
export const srgbToLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const hexToLinear = h => [0, 2, 4].map(i => srgbToLinear(parseInt(h.slice(1 + i, 3 + i), 16) / 255));
export function linearToOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export function oklabToLinear([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(x => Math.max(0, x));
}
export const mixOklab = (a, b, t) => { const A = linearToOklab(a), B = linearToOklab(b), k = clamp01(t); return oklabToLinear(A.map((x, i) => x + (B[i] - x) * k)); };
export const PALETTES = [
  { name: 'izakaya', steel: '#1b2a3a', wall: '#0a0610', strip: '#8cff5a', flame: '#ffb030', lamp: '#ff4f7a' },
  { name: 'factory', steel: '#2a3644', wall: '#04080e', strip: '#a8e8ff', flame: '#ffc070', lamp: '#4fb8ff' },
];
export const FOOD = { rice: '#f2ead8', salmon: '#ff7a4d', nori: '#1f3b2a', wasabi: '#8fd14f', roe: '#ff5a1f', fat: '#ffd9c4' };
/** the palette at colour k (0 izakaya .. 1 factory), each entry in linear light */
export function paletteAt(k) {
  const [A, B] = PALETTES, t = clamp01(k), out = {};
  for (const key of ['steel', 'wall', 'strip', 'flame', 'lamp']) out[key] = mixOklab(hexToLinear(A[key]), hexToLinear(B[key]), t);
  return out;
}

// what a frame may do to comfort (checked in the tests and by the box): the hero never turns faster than SPIN_CAP turns
// a second; the strips' kick pulse is capped; the belts never jump more than a slot in a frame
export const COMFORT = { SPIN_CAP: HERO.SPIN_CAP, STRIP_CAP: BEAT.STRIP_CAP, MAX_SLOTS_PER_FRAME: 1 };
