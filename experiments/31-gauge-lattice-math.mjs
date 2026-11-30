// 31 · Gauge Lattice: the maths, apart from the drawing (node runs this file; qa/runner/test/gaugelattice31.test.mjs
// checks it). An honest analogy, not a simulation of the strong force (as 12-mass-gap.html says of itself): one real
// scalar field on a 28x16 lattice obeying the lattice wave equation with a mass term (lattice Klein-Gordon),
//   φ_tt = c²·Δφ − m²·φ − γ·φ_t,   Δφ_i = Σ_neighbours φ_n − 4·φ_i   (fixed edges: φ = 0 outside the net)
// whose plane waves obey ω² = 4c²·(sin²(kx/2) + sin²(ky/2)) + m². With m = 0 slow ripples race away; with the gap on
// (m > 0) no wave rings below ω = m and long waves barely move (group speed c²·sin k / ω), so a lump rings in place.
// The rest is the picture's own rules, borrowed from the theory's vocabulary: a kick adds a whole lump or nothing
// ("lumps are whole", the gap as a threshold), sparks carry one of three colour charges and three different ones
// at a bead merge into one neutral spark, and a pulled pair snaps into two pairs. Nothing here is QCD.
// Also here: the beads' heights, the energy colour, the dust, the view (perspective, a slow drift with a turn cap),
// the beat gain's caps, the section arc of the gap and the no-beat activity. Nothing reads a clock or an unseeded
// random source: every value comes from the seed, the beat or the arguments.

export const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const D2R = Math.PI / 180;

// ---------------------------------------------------------------- seeded numbers (as 30 Glyph Rain)
export function mulberry32(a) {
  let s = a >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const hash3 = (a, b, c) => (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(c | 0, 83492791)) >>> 0;
const rngOf = (seed, a, b) => mulberry32(hash3(seed, a, b));
// the same generator with its state in a plain number on an object, so a whole run can be compared with deepEqual
export function rnext(o) {
  o.r = (o.r + 0x6D2B79F5) >>> 0; let t = o.r;
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- the lattice
// 28x16 beads (set for the 960x540 capture: beads at least 6 px, threads at least 2, VIEW below); links join each
// bead to its right and upper neighbour: 27x16 + 28x15 = 852 threads
export const NX = 28, NY = 16;
export function linksOf(nx = NX, ny = NY) {
  const a = [], b = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i + 1 < nx; i++) { a.push(j * nx + i); b.push(j * nx + i + 1); }
  for (let j = 0; j + 1 < ny; j++) for (let i = 0; i < nx; i++) { a.push(j * nx + i); b.push((j + 1) * nx + i); }
  return { a: Int32Array.from(a), b: Int32Array.from(b), n: a.length };
}
export const LINKS = linksOf();
export function neighbours(k, nx = NX, ny = NY) {
  const i = k % nx, j = (k - i) / nx, out = [];
  if (i > 0) out.push(k - 1); if (i + 1 < nx) out.push(k + 1); if (j > 0) out.push(k - nx); if (j + 1 < ny) out.push(k + nx);
  return out;
}

// ---------------------------------------------------------------- the field
// time in sim units: SIM_RATE of them a second; fixed steps of H (velocity Verlet, so the energy holds); the damping
// GAMMA makes ripples fade (the tests run with none)
export const FIELD = { C: 1, H: 0.1, SIM_RATE: 12, GAMMA: 0.09, MAX_STEPS: 180 };
export const GAP = { M_MAX: 1.2, RAMP_BEATS: 1, DROP_BAR: 12, SECTION_BARS: 16 };

export function fieldCreate({ nx = NX, ny = NY, edge = 'fixed', c = FIELD.C } = {}) {
  const n = nx * ny;
  return { nx, ny, n, edge, c, phi: new Float64Array(n), pi: new Float64Array(n), f: new Float64Array(n), fM: null, t: 0 };
}
// the force c²Δφ − m²φ at every bead (fixed edges: a ghost φ = 0 beyond the net; periodic: wrapped)
export function forces(F, m, out = F.f) {
  const { nx, ny, phi } = F, c2 = F.c * F.c, m2 = m * m, per = F.edge === 'periodic';
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, p = phi[k];
    const l = i > 0 ? phi[k - 1] : per ? phi[k + nx - 1] : 0;
    const r = i < nx - 1 ? phi[k + 1] : per ? phi[k - nx + 1] : 0;
    const d = j > 0 ? phi[k - nx] : per ? phi[k + (ny - 1) * nx] : 0;
    const u = j < ny - 1 ? phi[k + nx] : per ? phi[k - (ny - 1) * nx] : 0;
    out[k] = c2 * (l + r + d + u - 4 * p) - m2 * p;
  }
  return out;
}
// one step of h: half kick, drift, half kick (the force cached for the next step), then the damping
export function fieldStep(F, h, m, gamma = 0) {
  const { phi, pi, f, n } = F;
  if (F.fM !== m) forces(F, m);
  for (let k = 0; k < n; k++) pi[k] += 0.5 * h * f[k];
  for (let k = 0; k < n; k++) phi[k] += h * pi[k];
  forces(F, m); F.fM = m;
  for (let k = 0; k < n; k++) pi[k] += 0.5 * h * f[k];
  if (gamma > 0) { const s = Math.exp(-gamma * h); for (let k = 0; k < n; k++) pi[k] *= s; }
  F.t += h;
}
export const touched = F => { F.fM = null; };   // φ changed from outside: the cached force is stale
// the conserved energy ½Σπ² + ½c²Σ_links(Δφ)² + ½m²Σφ² (fixed edges: the links to the ghosts count)
export function fieldEnergy(F, m) {
  const { nx, ny, phi, pi } = F, c2 = F.c * F.c, per = F.edge === 'periodic';
  let e = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, p = phi[k];
    e += 0.5 * pi[k] * pi[k] + 0.5 * m * m * p * p;
    const r = i < nx - 1 ? phi[k + 1] : per ? phi[k - nx + 1] : 0;
    const u = j < ny - 1 ? phi[k + nx] : per ? phi[k - (ny - 1) * nx] : 0;
    e += 0.5 * c2 * ((p - r) ** 2 + (p - u) ** 2);
    if (!per && i === 0) e += 0.5 * c2 * p * p;
    if (!per && j === 0) e += 0.5 * c2 * p * p;
  }
  return e;
}
// each bead's energy: its own ½π² + ½m²φ² and half of each of its four links (the colour of a bead and its threads)
export function nodeEnergy(F, m, out = new Float64Array(F.n)) {
  const { nx, ny, phi, pi } = F, c2 = F.c * F.c;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, p = phi[k];
    const l = i > 0 ? phi[k - 1] : 0, r = i < nx - 1 ? phi[k + 1] : 0, d = j > 0 ? phi[k - nx] : 0, u = j < ny - 1 ? phi[k + nx] : 0;
    out[k] = 0.5 * pi[k] * pi[k] + 0.5 * m * m * p * p + 0.25 * c2 * ((p - l) ** 2 + (p - r) ** 2 + (p - d) ** 2 + (p - u) ** 2);
  }
  return out;
}
// the lattice's dispersion relation, and the speed a packet with carrier k (along x) travels at
export const omegaOf = (kx, ky, m, c = FIELD.C) => Math.sqrt(4 * c * c * (Math.sin(kx / 2) ** 2 + Math.sin(ky / 2) ** 2) + m * m);
export const groupSpeed = (k, m, c = FIELD.C) => (c * c * Math.sin(k)) / omegaOf(k, 0, m, c);
// a travelling packet: φ = A·g·cos(k·d), π = A·ω·g·sin(k·d) (it moves along k); g a Gaussian of width sigma around
// (x0, y0), or a band across the net when band is 'x' (only x counts) or 'y'
export function addPacket(F, { x0, y0, sigma, kx, ky, amp, m, band = null }) {
  const w = omegaOf(kx, ky, m, F.c), s2 = 2 * sigma * sigma;
  for (let j = 0; j < F.ny; j++) for (let i = 0; i < F.nx; i++) {
    const dx = i - x0, dy = j - y0, r2 = band === 'x' ? dx * dx : band === 'y' ? dy * dy : dx * dx + dy * dy;
    if (r2 > 16 * s2) continue;
    const g = amp * Math.exp(-r2 / s2), ph = kx * dx + ky * dy, k = j * F.nx + i;
    F.phi[k] += g * Math.cos(ph); F.pi[k] += g * w * Math.sin(ph);
  }
  touched(F);
}

// ---------------------------------------------------------------- the gap: the knob and the section arc
// the knob sets the gap at the two ends of the section: the build-up's (lo) and the drop's (hi). Knob 0: free
// ripples throughout (0, 0); the middle: free ripples in the build-up, the full gap at the drop (scene 12's arc);
// knob 1: ringing lumps throughout (M_MAX, M_MAX)
export const gapRange = k => { const x = clamp01(k); return { lo: GAP.M_MAX * Math.max(0, 2 * x - 1), hi: GAP.M_MAX * Math.min(1, 2 * x) }; };
// how far into the drop, 0..1, at beat b: on at bar DROP_BAR of each 16-bar section over RAMP_BEATS (not a step: the
// rise gate), and off again over the next section's first beat
export function dropEnv(b, bpb = 4) {
  const B = bpb > 0 ? bpb : 4, S = GAP.SECTION_BARS * B, R = GAP.RAMP_BEATS;
  if (!Number.isFinite(b)) return 0;
  const p = ((b % S) + S) % S;
  if (p >= GAP.DROP_BAR * B) return smooth(GAP.DROP_BAR * B, GAP.DROP_BAR * B + R, p);
  if (b >= S && p < R) return 1 - smooth(0, R, p);
  return 0;
}
export const massOf = (k, env) => { const g = gapRange(k); return g.lo + (g.hi - g.lo) * clamp01(env); };

// ---------------------------------------------------------------- the beat gain: lumps and fronts, each capped
// g = clock.beatGain(?beatKnob) (1 untouched, 0 knob down, 3 top) or ?beatGain; it scales only the lump's and the
// front's amplitude, each to its own cap. At g 1 the scene is as designed
export const BEAT = { G_MAX: 3, LUMP: 1.0, LUMP_CAP: 1.6, FRONT: 0.8, FRONT_CAP: 1.25 };
export function beatTerms(g) {
  const gg = Number.isFinite(g) ? clampN(g, 0, BEAT.G_MAX) : 1;
  return { g: gg, lump: Math.min(BEAT.LUMP_CAP, BEAT.LUMP * gg), front: Math.min(BEAT.FRONT_CAP, BEAT.FRONT * gg) };
}

// ---------------------------------------------------------------- lumps are whole
// a hit of strength s (0..1: the kick's beat weight, or the music's own kick in no-beat mode) adds one whole lump
// when s is at least the gap's threshold, else nothing but shimmer. A lump is never smaller than MIN_FRAC of a full
// one: no faint smear in between. Its carrier shortens as the gap opens, so with the gap on it rings in place
export const HIT = { MIN: 0.2, SPAN: 0.5 };
export const hitThreshold = m => HIT.MIN + HIT.SPAN * clamp01(m / GAP.M_MAX);
export const LUMP = { SIGMA: 1.5, K_FREE: 1.0, K_GAP: 0.25, MIN_FRAC: 0.6, MARGIN: 2, MIN_APART: 5 };
// the n-th lump's bead from the seed, never within MIN_APART of the last one (a different bead each time)
export function lumpBead(seed, n, prev) {
  const r = rngOf(seed, 5003, n), M = LUMP.MARGIN;
  const pick = () => [M + Math.floor(r() * (NX - 2 * M)), M + Math.floor(r() * (NY - 2 * M))];
  const far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) >= LUMP.MIN_APART;
  let p = pick();
  for (let i = 0; i < 16 && prev && !far(p, prev); i++) p = pick();
  if (prev && !far(p, prev)) p = [prev[0] < NX / 2 ? prev[0] + 9 : prev[0] - 9, NY - 1 - prev[1]];   // mirror: far away
  return p;
}

// ---------------------------------------------------------------- the world: the field and everything on it
export const SPARK = { MAX: 48, CHARGED_MIN: 3, CHARGED_MAX: 15, SPAWN_GAP: 0.6, V0: 0.12, VE: 0.9, V_MAX: 0.9, DWELL: 1.4, PULL: 1.5, SEEK: 2.5,
  WAIT_MAX: 10, NEUTRAL_LIFE: 30, ANTI_LIFE: 40, FADE: 6 };
export const CHARGE = { R: 0, G: 1, B: 2, NEUTRAL: 3, ANTI: 4 };   // 4, 5, 6: anti-red, anti-green, anti-blue
export const FLASH = { LIFE: 5 };
export const PAIR = { PULL: 22, SNAP: 10 };
export const DUST = { ON: 0.58, GAP: 4, MAX: 260, LIFE: 20, PER_STEP: 3, RISE: 0.035, SPREAD: 0.03 };
export const SHIMMER = { DECAY_S: 0.5, LEVEL_K: 0.6 };

export function worldCreate(seed = 1) {
  const s = Math.max(1, Math.round(+seed) || 1);
  return { seed: s, F: fieldCreate(), e: new Float64Array(NX * NY), m: 0, acc: 0, simT: 0, r: hash3(s, 77, 1),
    lumps: 0, lumpsFromEnergy: 0, belowGap: 0, lastLump: null, home: null, fronts: 0,
    sparks: [], sparkIds: 0, spawned: 0, spawnAt: -1e9, meets: 0, flashes: [],
    pair: null, pairs: 0, snaps: 0, dust: [], dustShed: 0, dustAt: new Float64Array(LINKS.n).fill(-1e9), dustScan: 0 };
}
// a hit: one whole lump at a seeded bead, or (below the gap's threshold) none. amp: the beat terms' lump (0 at g 0)
export function hitLump(W, s, amp, { fromEnergy = false } = {}) {
  const x = clamp01(s);
  if (!(x >= hitThreshold(W.m))) { W.belowGap++; return false; }
  const a = amp * Math.max(LUMP.MIN_FRAC, x);
  if (!(a > 0.02)) return false;
  const [i, j] = lumpBead(W.seed, W.lumps, W.lastLump);
  const ang = 2 * Math.PI * rngOf(W.seed, 5011, W.lumps)();
  const k = LUMP.K_FREE + (LUMP.K_GAP - LUMP.K_FREE) * clamp01(W.m / GAP.M_MAX);
  addPacket(W.F, { x0: i, y0: j, sigma: LUMP.SIGMA, kx: k * Math.cos(ang), ky: k * Math.sin(ang), amp: a, m: W.m });
  W.lastLump = [i, j]; W.home = j * NX + i; W.lumps++;
  if (fromEnergy) W.lumpsFromEnergy++;
  return true;
}
// a wave front from one side of the net (left, right, bottom, top; seeded, mostly along the long side), a band
export const FRONT = { SIGMA: 1.4, K: 0.9, START: 1.5 };
export function frontSide(seed, n) { const u = rngOf(seed, 6007, n)(); return u < 0.36 ? 0 : u < 0.72 ? 1 : u < 0.86 ? 2 : 3; }
export function addFront(W, amp, side = frontSide(W.seed, W.fronts)) {
  if (!(amp > 0.02)) return false;
  const k = FRONT.K, sd = side & 3;
  const o = sd === 0 ? { x0: FRONT.START, y0: 0, kx: k, ky: 0, band: 'x' } : sd === 1 ? { x0: NX - 1 - FRONT.START, y0: 0, kx: -k, ky: 0, band: 'x' }
    : sd === 2 ? { x0: 0, y0: FRONT.START, kx: 0, ky: k, band: 'y' } : { x0: 0, y0: NY - 1 - FRONT.START, kx: 0, ky: -k, band: 'y' };
  addPacket(W.F, { ...o, sigma: FRONT.SIGMA, amp, m: W.m });
  W.fronts++;
  return true;
}
// pull a pair: a charge and its anti-charge drawn apart along a row; at PAIR.SNAP cells the tube snaps (two pairs)
export function pullPair(W) {
  if (W.pair) return false;
  const r = rngOf(W.seed, 8009, W.pairs);
  W.pair = { i0: Math.floor(NX / 2) - 2 + Math.floor(r() * 5), j: 5 + Math.floor(r() * (NY - 10)), charge: Math.floor(r() * 3), age: 0 };
  W.pairs++;
  return true;
}
// the pair's two ends (fractional bead columns) and the tube's glow, 0..1
export function pairEnds(P) {
  const sep = 1 + (PAIR.SNAP - 1) * smooth(0, PAIR.PULL, P.age);
  return { left: P.i0 - sep / 2, right: P.i0 + sep / 2, tube: smooth(0, 0.3 * PAIR.PULL, P.age) };
}

function addSpark(W, k, charge, life = Infinity) {
  if (W.sparks.length >= SPARK.MAX) return null;
  const sp = { id: W.sparkIds++, a: k, b: k, prev: -1, u: -SPARK.DWELL, wait: 0, charge, age: 0, life, r: hash3(W.seed, 9001, W.sparkIds) };
  W.sparks.push(sp);
  return sp;
}
// the charged sparks the colour knob asks for: the field's colours alone at 0 (one triplet), many charges at 1
export const chargedFor = k => 3 * Math.round((SPARK.CHARGED_MIN + (SPARK.CHARGED_MAX - SPARK.CHARGED_MIN) * clamp01(k)) / 3);
const charged = sp => sp.charge <= CHARGE.B;
// the next bead for a spark at a: a neighbour (not straight back), weighted by its energy (the field pushes the
// sparks) and by being nearer the nearest spark of another charge (the charges seek each other out, so they meet)
const manhattan = (p, q) => Math.abs((p % NX) - (q % NX)) + Math.abs(Math.floor(p / NX) - Math.floor(q / NX));
function seekOf(W, sp) {
  let best = null, bd = Infinity;
  for (const o of W.sparks) if (o !== sp && charged(o) && o.charge !== sp.charge) { const d = manhattan(sp.a, o.a); if (d > 0 && d < bd) { bd = d; best = o.a; } }
  return best;
}
function nextBead(W, sp) {
  const nb = neighbours(sp.a), cand = nb.length > 1 ? nb.filter(n => n !== sp.prev) : nb;
  const goal = charged(sp) ? seekOf(W, sp) : null, d0 = goal === null ? 0 : manhattan(sp.a, goal);
  const wts = cand.map(n => 0.25 + SPARK.PULL * heatOf(W.e[n]) + (goal !== null && manhattan(n, goal) < d0 ? SPARK.SEEK : 0));
  let u = rnext(sp) * wts.reduce((x, y) => x + y, 0);
  for (let i = 0; i < cand.length; i++) { u -= wts[i]; if (u <= 0) return cand[i]; }
  return cand[cand.length - 1];
}
// a charged spark waits at its bead (up to WAIT_MAX) while another charge waits there with it or is on its way to it
function waitsFor(W, sp) {
  if (!charged(sp) || sp.wait >= SPARK.WAIT_MAX) return false;
  return W.sparks.some(o => o !== sp && charged(o) && o.charge !== sp.charge && ((o.a === sp.a && o.u < 0) || (o.b === sp.a && o.u >= 0)));
}
// three different charges waiting at one bead merge: one white flash and one neutral spark there
export function resolveMeets(W) {
  const at = new Map();
  for (const sp of W.sparks) if (charged(sp) && sp.u < 0) { const l = at.get(sp.a) || [null, null, null]; if (!l[sp.charge]) l[sp.charge] = sp; at.set(sp.a, l); }
  let n = 0;
  for (const [k, l] of at) {
    if (!(l[0] && l[1] && l[2])) continue;
    W.sparks = W.sparks.filter(sp => !l.includes(sp));
    addSpark(W, k, CHARGE.NEUTRAL, SPARK.NEUTRAL_LIFE);
    W.flashes.push({ k, t0: W.simT, kind: 'meet' });
    W.meets++; n++;
  }
  return n;
}
// sparks move along the threads: they wait DWELL at a bead, then run to the next one, faster where the field is hot
function sparksStep(W, h) {
  for (const sp of W.sparks) {
    sp.age += h;
    if (sp.u < 0) {
      sp.u = Math.min(0, sp.u + h);
      if (sp.u === 0) { if (waitsFor(W, sp)) { sp.wait += h; sp.u = -h; } else { sp.wait = 0; sp.b = nextBead(W, sp); } }
      continue;
    }
    const e = 0.5 * (heatOf(W.e[sp.a]) + heatOf(W.e[sp.b]));
    sp.u += h * Math.min(SPARK.V_MAX, SPARK.V0 + SPARK.VE * e);
    if (sp.u >= 1) { sp.prev = sp.a; sp.a = sp.b; sp.u = -SPARK.DWELL; }
  }
  W.sparks = W.sparks.filter(sp => sp.age < sp.life);
  resolveMeets(W);
}
function spawnCharged(W, want) {
  const have = W.sparks.filter(charged).length;
  if (have >= want || W.simT - W.spawnAt < SPARK.SPAWN_GAP) return;
  const r = rngOf(W.seed, 9101, W.spawned);
  const k = Math.floor(r() * NY) * NX + Math.floor(r() * NX);
  if (addSpark(W, k, W.spawned % 3)) { W.spawned++; W.spawnAt = W.simT; }
}
// the pair: pulled for PAIR.PULL sim units, then it snaps: a flash at the middle and four sparks (the two ends and a
// new anti-charge and charge where it broke), each of the two pieces a pair again
function pairStep(W, h) {
  const P = W.pair;
  if (!P) return;
  P.age += h;
  if (P.age < PAIR.PULL) return;
  const { left, right } = pairEnds(P), row = P.j * NX, mid = Math.round(P.i0);
  const col = x => clampN(Math.round(x), 0, NX - 1);
  addSpark(W, row + col(left), P.charge, SPARK.ANTI_LIFE);
  addSpark(W, row + clampN(mid - 1, 0, NX - 1), CHARGE.ANTI + P.charge, SPARK.ANTI_LIFE);
  addSpark(W, row + clampN(mid + 1, 0, NX - 1), P.charge, SPARK.ANTI_LIFE);
  addSpark(W, row + col(right), CHARGE.ANTI + P.charge, SPARK.ANTI_LIFE);
  W.flashes.push({ k: row + mid, t0: W.simT, kind: 'snap' });
  W.pair = null; W.snaps++;
}
// where a front passes at full strength, its threads shed amber dust that drifts off and fades
function dustStep(W, h) {
  W.dust = W.dust.filter(d => W.simT - d.t0 < d.life);
  for (const d of W.dust) { d.x += d.vx * h; d.y += d.vy * h; d.z += d.vz * h; }
  let budget = DUST.PER_STEP;
  const L = LINKS, n = L.n;
  for (let q = 0; q < n && budget > 0 && W.dust.length < DUST.MAX; q++) {
    const l = (W.dustScan + q) % n;
    const ht = heatOf(0.5 * (W.e[L.a[l]] + W.e[L.b[l]]));
    if (ht < DUST.ON || W.simT - W.dustAt[l] < DUST.GAP) continue;
    W.dustAt[l] = W.simT; budget--;
    const pa = beadXZ(L.a[l]), pb = beadXZ(L.b[l]), u = rnext(W);
    const y = LIFT.K * softLift(0.5 * (W.F.phi[L.a[l]] + W.F.phi[L.b[l]]));
    W.dust.push({ x: pa[0] + (pb[0] - pa[0]) * u, y, z: pa[1] + (pb[1] - pa[1]) * u, vx: DUST.SPREAD * (rnext(W) - 0.5), vy: DUST.RISE * (0.5 + rnext(W)),
      vz: DUST.SPREAD * (rnext(W) - 0.5), t0: W.simT, life: DUST.LIFE * (0.6 + 0.4 * rnext(W)), heat: ht });
    W.dustShed++;
  }
  W.dustScan = (W.dustScan + 97) % n;
}
// one fixed step of the whole world
export function worldStep(W, h, { gamma = FIELD.GAMMA, charged: want = chargedFor(0.5) } = {}) {
  fieldStep(W.F, h, W.m, gamma);
  W.simT += h;
  nodeEnergy(W.F, W.m, W.e);
  spawnCharged(W, want);
  sparksStep(W, h);
  pairStep(W, h);
  dustStep(W, h);
  W.flashes = W.flashes.filter(f => W.simT - f.t0 < FLASH.LIFE);
}
// real seconds dt: fixed steps of FIELD.H at SIM_RATE sim units a second (at most MAX_STEPS a frame)
export function worldAdvance(W, dt, opts) {
  W.acc += Math.max(0, Number.isFinite(dt) ? dt : 0) * FIELD.SIM_RATE;
  let n = 0;
  while (W.acc >= FIELD.H && n < FIELD.MAX_STEPS) { worldStep(W, FIELD.H, opts); W.acc -= FIELD.H; n++; }
  if (n === FIELD.MAX_STEPS) W.acc = 0;
  return n;
}
export const totalEnergy = W => fieldEnergy(W.F, W.m);

// ---------------------------------------------------------------- the picture of the field
// energy → heat 0..1 (cyan → amber → white-gold); the bead's lift rides φ with a soft cap
export const E_SCALE = 0.32;
export const heatOf = e => (e > 0 ? 1 - Math.exp(-e / E_SCALE) : 0);
export const LIFT = { K: 0.5, CAP: 1.6, BREATH: 0.12, BREATH_S: 7.5, SHIMMER: 0.07 };
export const softLift = p => LIFT.CAP * Math.tanh(p / LIFT.CAP);
// bead k's place on the floor of the net (x across, z in depth; the net's middle at 0)
export const beadXZ = k => { const i = k % NX, j = (k - i) / NX; return [i - (NX - 1) / 2, (NY - 1) / 2 - j]; };
// bead k's height: the field, the slow breath of the whole net (a wave across it, never in step everywhere), and the
// shimmer (quiet music, a hit below the gap) at each bead's own seeded rate
export function beadY(W, k, t, shimmer) {
  const [x, z] = beadXZ(k);
  const ph = 0.45 * x + 0.3 * z;
  const h = hash3(W.seed, 3301, k), f = 9 + (h % 997) / 997 * 7, p = ((h >>> 10) % 1000) / 1000 * 6.283;
  return LIFT.K * softLift(W.F.phi[k]) + LIFT.BREATH * Math.sin(2 * Math.PI * t / LIFT.BREATH_S + ph) + LIFT.SHIMMER * clamp01(shimmer) * Math.sin(f * t + p);
}

// ---------------------------------------------------------------- colour (Oklab mixing, as 28 Aurora / 30 Glyph Rain)
export const PALETTE = { CALM: '#35d6ff', HOT: '#ffb14a', WHITE_GOLD: '#fff1c9', BG: '#03070d', ACCENT: '#ffffff',
  CHARGES: ['#ff3d3d', '#3dff6e', '#3d6bff'] };
export const hexToSrgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
export const srgbToLinear = c => c.map(v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
export function linearToOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
export function oklabToLinear([L, A, B]) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.2914855480 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s].map(v => Math.max(0, v));
}
const LIN = h => srgbToLinear(hexToSrgb(h));
// the heat scale sampled at PAL_N points, mixed in Oklab: cyan at 0, amber at 0.6, white-gold at 1 (the shader
// interpolates between neighbouring samples). The colour knob shifts nothing here: the field stays cyan to amber
export const PAL_N = 9;
export function heatPalette() {
  const [c, a, w] = [PALETTE.CALM, PALETTE.HOT, PALETTE.WHITE_GOLD].map(h => linearToOklab(LIN(h)));
  const out = new Float32Array(3 * PAL_N);
  for (let i = 0; i < PAL_N; i++) {
    const x = i / (PAL_N - 1), lab = x < 0.6 ? c.map((v, q) => v + (a[q] - v) * smooth(0, 0.6, x)) : a.map((v, q) => v + (w[q] - v) * smooth(0.6, 1, x));
    out.set(oklabToLinear(lab), 3 * i);
  }
  return out;
}
export const CHARGE_LINEAR = PALETTE.CHARGES.map(LIN);
export const ACCENT_LINEAR = LIN(PALETTE.ACCENT);
export const WHITE_GOLD_LINEAR = LIN(PALETTE.WHITE_GOLD);
export const HOT_LINEAR = LIN(PALETTE.HOT);
export const BG_SRGB = hexToSrgb(PALETTE.BG);

// ---------------------------------------------------------------- the view
// the net seen in perspective from above: the view knob from nearly flat-on (ELEV_FLAT°) to a low grazing angle
// (ELEV_GRAZE°); a slow seeded drift of the yaw and the elevation; every change of angle is limited to TURN_CAP °/s.
// RIG: [elevation°, distance, aim z] found by a search so the net fills the width with its far edge as high as the
// angle allows (y 0.86 of the half-height flat-on; at the grazing end the far edge sits near y 0.4, dark air above
// with the dust in it: lower than that cannot fill the top, the horizon is there)
export const VIEW = { ELEV_FLAT: 78, ELEV_GRAZE: 16, YAW_DRIFT: 9, ELEV_DRIFT: 3, YAW_PERIOD_S: 53, ELEV_PERIOD_S: 37, TURN_CAP: 8, FOV: 40,
  RIG: [[16, 9, 2], [32, 11.5, 2], [47, 16, 1], [62, 18.5, 0.5], [78, 20.5, -0.5]], NEAR: 0.3, FAR: 200 };
export function rigOf(elev) {
  const R = VIEW.RIG, e = clampN(Number.isFinite(elev) ? elev : 47, R[0][0], R[R.length - 1][0]);
  for (let i = 1; i < R.length; i++) if (e <= R[i][0]) { const u = (e - R[i - 1][0]) / (R[i][0] - R[i - 1][0]); return { dist: R[i - 1][1] + (R[i][1] - R[i - 1][1]) * u, aimZ: R[i - 1][2] + (R[i][2] - R[i - 1][2]) * u }; }
  return { dist: R[R.length - 1][1], aimZ: R[R.length - 1][2] };
}
export const elevOf = k => VIEW.ELEV_FLAT + (VIEW.ELEV_GRAZE - VIEW.ELEV_FLAT) * clamp01(k);
export function viewTarget(k, t, seed = 1) {
  const r = rngOf(seed, 4409, 1), p1 = 2 * Math.PI * r(), p2 = 2 * Math.PI * r(), tt = Number.isFinite(t) ? t : 0;
  return { elev: elevOf(k) + VIEW.ELEV_DRIFT * Math.sin(2 * Math.PI * tt / VIEW.ELEV_PERIOD_S + p1), yaw: VIEW.YAW_DRIFT * Math.sin(2 * Math.PI * tt / VIEW.YAW_PERIOD_S + p2) };
}
// one frame of the view toward its target, no angle faster than TURN_CAP °/s (the first frame takes it at once)
export function viewStep(v, target, dt) {
  if (!v) return { elev: target.elev, yaw: target.yaw, rate: 0 };
  const cap = VIEW.TURN_CAP * Math.max(0, Number.isFinite(dt) ? dt : 0);
  const de = clampN(target.elev - v.elev, -cap, cap), dy = clampN(target.yaw - v.yaw, -cap, cap);
  return { elev: v.elev + de, yaw: v.yaw + dy, rate: dt > 0 ? Math.max(Math.abs(de), Math.abs(dy)) / dt : 0 };
}
// the camera for a view: eye, aim, and the view-projection matrix (column-major, as WebGL reads it)
export function camera({ elev, yaw }, aspect = 16 / 9) {
  const { dist, aimZ } = rigOf(elev), e = elev * D2R, y = yaw * D2R;
  const aim = [0, 0, aimZ];
  const eye = [aim[0] + dist * Math.cos(e) * Math.sin(y), aim[1] + dist * Math.sin(e), aim[2] + dist * Math.cos(e) * Math.cos(y)];
  const mvp = mul(perspective(VIEW.FOV * D2R, aspect, VIEW.NEAR, VIEW.FAR), lookAt(eye, aim, [0, 1, 0]));
  const focal = 1 / Math.tan(VIEW.FOV * D2R / 2);   // the projection's scale: half the frame height per unit at w 1
  return { eye, aim, dist, mvp, focal };
}
export function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
export function lookAt(eye, at, up) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const z = norm(sub(eye, at)), x = norm(cross(up, z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
}
export function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
  return o;
}
// a world point through the matrix: NDC x, y and the clip w (the depth the sizes divide by)
export function project(mvp, [x, y, z]) {
  const X = mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12], Y = mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13], Wc = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15];
  return { x: X / Wc, y: Y / Wc, w: Wc };
}
// sizes on screen, in pixels of a frame h pixels high: a bead's world diameter BEAD_D, a thread's world width
// THREAD_W, each with its floor (the 960x540 rule: 6 px and 2 px, scaled to the frame); a stretched thread thickens
export const SIZE = { BEAD_D: 0.36, BEAD_MIN_PX: 6, THREAD_W: 0.055, THREAD_MIN_PX: 2, THICK_PX: 2.5, SPARK_D: 0.3, SPARK_MIN_PX: 5, DUST_D: 0.07, DUST_MIN_PX: 2 };
export const pxAt = (worldD, w, focal, h) => (worldD * focal * h) / (2 * Math.max(1e-3, w));
export const beadPx = (w, focal, h) => Math.max(SIZE.BEAD_MIN_PX * h / 540, pxAt(SIZE.BEAD_D, w, focal, h));
export const threadPx = (w, focal, h, stretch = 0) => Math.max(SIZE.THREAD_MIN_PX * h / 540, pxAt(SIZE.THREAD_W, w, focal, h)) + SIZE.THICK_PX * clamp01(stretch) * h / 540;

// ---------------------------------------------------------------- silence and no-beat mode (as 28 Aurora / 30)
export const ACT = { ENERGY_K: 1.6, ATTACK_S: 0.4, RELEASE_S: 3.0 };
export const activityTarget = (w, level) => clamp01(w) + (1 - clamp01(w)) * clamp01((Number.isFinite(level) ? level : 0) * ACT.ENERGY_K);
export function activityStep(a, target, dt) {
  const x = clamp01(a), tg = clamp01(target), d = Math.max(0, Number.isFinite(dt) ? dt : 0);
  return x + (tg - x) * (1 - Math.exp(-d / (tg > x ? ACT.ATTACK_S : ACT.RELEASE_S)));
}
// no-beat mode: a hit on the music's own kick (audio-in's energy.kick crossing ENERGY_ON upwards)
export const ONSET = { ENERGY_ON: 0.45, GAP_S: 0.2 };
export const onsetCreate = () => ({ prevKick: 0, lastAt: -1e9 });
export function energyOnset(O, kick, t) {
  const k = Number.isFinite(kick) ? kick : 0, on = k > ONSET.ENERGY_ON && O.prevKick <= ONSET.ENERGY_ON && t - O.lastAt >= ONSET.GAP_S;
  O.prevKick = k;
  if (on) O.lastAt = t;
  return on;
}
// the highs make the sparks glint: up to GLINT more light on a spark, never on the whole frame
export const GLINT = 0.8;
export const glintOf = highs => GLINT * clamp01(highs);
export const smoothTo = (cur, target, dt, tau) => cur + (target - cur) * (1 - Math.exp(-Math.max(0, dt) / tau));

// what the comfort rules promise, in numbers (__qa.comfort)
export const COMFORT = { TURN_CAP_DEG_S: VIEW.TURN_CAP, LUMP_CAP: BEAT.LUMP_CAP, FRONT_CAP: BEAT.FRONT_CAP, BEAD_MIN_PX_540: SIZE.BEAD_MIN_PX,
  THREAD_MIN_PX_540: SIZE.THREAD_MIN_PX, LIFT_CAP: LIFT.K * LIFT.CAP, GAP_MAX: GAP.M_MAX };
