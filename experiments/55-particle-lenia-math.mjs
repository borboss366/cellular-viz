// 55 · Particle Lenia ("Living Rosette") — pure maths, the user's four October figures, multi-rosette seeding,
// envelopes, Oklab helpers and CPU reference solver. Node-runnable with zero DOM or WebGL dependencies.
//
// Physics (Mordvintsev, Niklasson, Randazzo, Mordvintsev 2022):
//   N points p_i on an open 2D plane. At any x:
//     U(x) = w_K * sum_j exp(-((|x - p_j| - mu_K) / sig_K)^2)
//     G(U) = exp(-((U - mu_G) / sig_G)^2)
//     R(x) = (c_rep / 2) * sum_j max(1 - |x - p_j|, 0)^2
//     E(x) = R(x) - G(U(x))
//   Overdamped gradient flow: dp_i / dt = -grad E(p_i), with a soft 16:9 stage-edge bowl so satellite rosettes
//   stay on the wall across long sets while remaining free to orbit and join when two drift close.

export const CENTER_N = 200;
export const SAT_N = 64;
export const MAX_SATS = 6;
export const MAX_N = CENTER_N + MAX_SATS * SAT_N; // 584 (even)
export const MAX_PIV_TEX = MAX_N >> 1;            // 292 RGBA32F texels (2 bead pivots packed per texel)
export const STEP_DT = 1 / 60;
export const WARM_STEPS = 240;
export const SECTION_BARS = 16;
export const MORPH_BEATS = 8;        // 2-bar smooth parameter walk into the next October figure
export const SPOKES = 16;            // bar turn: 1 spoke (2*pi / 16) per bar
export const PIVOT_ITERS = 4;        // 4 full consensus mean-shift passes (pipelined 1 pass/tick on GPU -> 1*N^2 taps/frame)
export const SAT_WARM_STEPS = 80;
// The GPU path spreads a crossing's SAT_WARM_STEPS over frames, this many SIM_FS passes a frame (#729). At 1080p
// (`node tools/lenia55-warm.mjs gpu --runs 3`) all 80 on the crossing frame cost 32.35..48.18 ms of GPU (medians,
// main); 8 a frame give a crossing frame of 5.45..7.68 ms. The new satellites are drawn on the 10th frame of the warm
// (satWarmFrames()), the one their last passes run on: 9 frames after the crossing frame, where main drew them.
export const SAT_WARM_PER_FRAME = 8;
export const satWarmFrames = (steps = SAT_WARM_STEPS, perFrame = SAT_WARM_PER_FRAME) => Math.ceil(steps / perFrame);
export const VIEW_OFFSET_TAU = 4.0;  // 4 s view-offset relaxation so burst (Z) and rosette joins never snap on screen
export const viewOffsetAlpha = (dt, tau = VIEW_OFFSET_TAU) => (dt > 0 && tau > 0 ? 1 - Math.exp(-dt / tau) : 0);
export const pivotSigmaOf = muK => 1.75 * Math.max(1.5, Number.isFinite(muK) ? muK : 3);

export const BEAT = Object.freeze({
  G_MAX: 3,
  KICK_CAP: 2.0,
  SNARE_CAP: 1.6,
  HAT_CAP: 1.6,
  KICK_REP: 1.45,      // kick -> short-range repulsion wave (c_rep * (1 + KICK_REP * kick))
  PAD_MUG: 0.026,      // slow bar breathing of mu_G
});

// The user's four October swipe-run picks (07-particle-lenia.html), density-matched to a fixed bead pool so at every
// 16-bar boundary the existing glass beads walk smoothly into the next figure without respawning.
export const FIGURE_NAMES = Object.freeze(['small-ring', 'hard-rep', 'dense', 'loose']);
export const FIGURES = Object.freeze({
  'small-ring': Object.freeze({ muK: 3.00, sigK: 0.70, wK: 0.0400, muG: 0.60, sigG: 0.15, rep: 1.00, dt: 0.125, steps: 4 }),
  'hard-rep':   Object.freeze({ muK: 3.85, sigK: 0.95, wK: 0.0235, muG: 0.60, sigG: 0.15, rep: 1.80, dt: 0.125, steps: 4 }),
  dense:        Object.freeze({ muK: 3.30, sigK: 0.82, wK: 0.0325, muG: 0.62, sigG: 0.15, rep: 0.95, dt: 0.125, steps: 4 }),
  loose:        Object.freeze({ muK: 3.85, sigK: 0.95, wK: 0.0235, muG: 0.45, sigG: 0.20, rep: 1.00, dt: 0.125, steps: 4 }),
});

export const figureOf = name => (Object.prototype.hasOwnProperty.call(FIGURES, name) ? FIGURES[name] : FIGURES['small-ring']);

export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
export const lerp = (a, b, t) => a + (b - a) * t;
const mid = v => (Number.isFinite(v) ? clamp01(v) : 0.5);
const smooth01 = t => { const u = clamp01(t); return u * u * (3 - 2 * u); };

// Deterministic 32-bit integer hash -> [0, 1) (no Math.random, no sin).
export function rnd(seed, i, salt = 0) {
  let h = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(i | 0, 0x85ebca6b) ^ Math.imul(salt | 0, 0xc2b2ae35)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Smoothly walk between the four October figures every SECTION_BARS (16 bars), morphing over MORPH_BEATS (2 bars).
// When fixedFigure pins one of the four figures, figureOffset = 0 holds it steady across sections while X / Z steps from it.
export function figureAtBeats(beats, bpb = 4, figureOffset = 0, fixedFigure = 'auto') {
  if (fixedFigure && fixedFigure !== 'auto' && Object.prototype.hasOwnProperty.call(FIGURES, fixedFigure)) {
    const baseIdx = FIGURE_NAMES.indexOf(fixedFigure);
    const idx = ((baseIdx + (figureOffset | 0)) % FIGURE_NAMES.length + FIGURE_NAMES.length) % FIGURE_NAMES.length;
    const name = FIGURE_NAMES[idx];
    return { ...FIGURES[name], name, morph: 0 };
  }
  const secBeats = Math.max(4, SECTION_BARS * Math.max(1, bpb));
  const b = Math.max(0, Number.isFinite(beats) ? beats : 0);
  const idx = (Math.floor(b / secBeats) + (figureOffset | 0)) % FIGURE_NAMES.length;
  const curIdx = (idx + FIGURE_NAMES.length) % FIGURE_NAMES.length;
  const inSec = b - Math.floor(b / secBeats) * secBeats;
  // Hold the current figure steady, then walk over the first MORPH_BEATS of each new 16-bar section (bar 0 starts settled).
  const isFirstSection = b < secBeats && figureOffset === 0;
  if (isFirstSection || inSec >= MORPH_BEATS) {
    const name = FIGURE_NAMES[curIdx];
    return { ...FIGURES[name], name, morph: 0 };
  }
  const prevIdx = (curIdx + FIGURE_NAMES.length - 1) % FIGURE_NAMES.length;
  const A = FIGURES[FIGURE_NAMES[prevIdx]], B = FIGURES[FIGURE_NAMES[curIdx]];
  const k = smooth01(inSec / MORPH_BEATS);
  return {
    muK: lerp(A.muK, B.muK, k),
    sigK: lerp(A.sigK, B.sigK, k),
    wK: lerp(A.wK, B.wK, k),
    muG: lerp(A.muG, B.muG, k),
    sigG: lerp(A.sigG, B.sigG, k),
    rep: lerp(A.rep, B.rep, k),
    dt: B.dt,
    steps: B.steps,
    name: FIGURE_NAMES[curIdx],
    morph: k,
  };
}

// Timed smooth parameter morph triggered when X (figure) or Z (burst) steps to the next figure mid-section.
export function startFigureMorph(currentFig) {
  if (!currentFig) return null;
  const { muK, sigK, wK, muG, sigG, rep } = currentFig;
  return { from: { muK, sigK, wK, muG, sigG, rep }, elapsed: 0 };
}

export function stepFigureMorph(morphState, targetFig, dBeats, durationBeats = MORPH_BEATS) {
  if (!morphState || !morphState.from) return { fig: targetFig, morphState: null };
  const span = Math.max(1e-3, durationBeats);
  const nextElapsed = morphState.elapsed + Math.max(0, Number.isFinite(dBeats) ? dBeats : 0);
  if (nextElapsed >= span) return { fig: targetFig, morphState: null };
  const k = smooth01(nextElapsed / span);
  const A = morphState.from, B = targetFig;
  return {
    fig: {
      muK: lerp(A.muK, B.muK, k),
      sigK: lerp(A.sigK, B.sigK, k),
      wK: lerp(A.wK, B.wK, k),
      muG: lerp(A.muG, B.muG, k),
      sigG: lerp(A.sigG, B.sigG, k),
      rep: lerp(A.rep, B.rep, k),
      dt: B.dt,
      steps: B.steps,
      name: B.name,
      morph: k,
    },
    morphState: { from: A, elapsed: nextElapsed },
  };
}

// Knob mappings: every range has 0.5 as the kept Living Rosette look, and both 0 and 1 are stable and intended.
// open (0..1): how far the rosette opens (0 = tight jewel medallion, 0.5 = balanced spokes, 1 = wide airy cathedral tracery).
export function openBalance(v) {
  const u = mid(v), s = (u - 0.5) * 2;
  const repScale = s < 0 ? lerp(1.0, 0.62, -s) : lerp(1.0, 1.50, s);
  const muGScale = s < 0 ? lerp(1.0, 1.15, -s) : lerp(1.0, 0.90, s);
  const sigGScale = s < 0 ? lerp(1.0, 1.08, -s) : lerp(1.0, 0.95, s);
  return { repScale, muGScale, sigGScale };
}

// rosettes (0..1): company around the central wheel (0 -> 0 satellites / 1 solo rosette; 0.5 -> 4 satellites / 5 rosettes; 1 -> 6 satellites / 7 rosettes).
export function satelliteCountOf(v) {
  const u = mid(v);
  if (u < 0.17) return 0;
  if (u < 0.36) return 2;
  if (u < 0.68) return 4;
  if (u < 0.86) return 5;
  return 6;
}

export const activeBeadCount = satCount => CENTER_N + clamp(satCount | 0, 0, MAX_SATS) * SAT_N;

// pace (0..1): simulation walk & spoke turn rate, 0.45x at 0, 1.0x at 0.5, 2.0x at 1.
export function paceScale(v) {
  const u = mid(v), s = (u - 0.5) * 2;
  return s < 0 ? lerp(1.0, 0.45, -s) : lerp(1.0, 2.0, s);
}

// wire (0..1): gold wire filigree, ruby stained-glass fill & outer stone-ripple visibility (0.45 at 0, 1.05 at 0.5, 1.65 at 1).
export const wireScaleOf = v => 0.45 + 1.2 * mid(v);

// zoom (0..1): camera half-height multiplier (1.28 at 0 = wide cathedral wall, 1.0 at 0.5, 0.78 at 1 = central jewel macro).
export function zoomScaleOf(v) {
  const u = mid(v), s = (u - 0.5) * 2;
  return s < 0 ? lerp(1.0, 1.28, -s) : lerp(1.0, 0.78, s);
}

export const intensityOf = v => 0.6 + 0.8 * mid(v);

// Base vertical half-height of the 16:9 stage for a given satellite count and zoom multiplier.
export function stageHalfHeight(satCount, muK = 3, zoomScale = 1, repScale = 1) {
  const base = satCount <= 0 ? 8.8 : satCount <= 2 ? 13.6 : satCount <= 4 ? 15.4 : 17.6;
  const openGrow = 1 + 0.12 * Math.max(0, repScale - 1);
  return zoomScale * openGrow * (base + 0.35 * (muK - 3));
}

// Bar turn: one spoke (2*pi / 16) per bar, advanced by dBeats passed (never computed from modulo bar, so zero jump).
export const spokeTurnDelta = (dBeats, bpb = 4, pace = 1) => (2 * Math.PI / SPOKES) * (dBeats / Math.max(1, bpb)) * (0.65 + 0.35 * pace);

// Phrase breathing LFO in [0, 1] over 2 bars.
export function padAt(beats, bpb = 4, padBars = 2) {
  const b = Number.isFinite(beats) ? beats : 0;
  const span = Math.max(1, bpb * padBars);
  const phase = ((b % span) + span) % span / span;
  return 0.5 + 0.5 * Math.sin(2 * Math.PI * phase);
}

// Fast-attack, exponential-release envelope over hit ages (seconds); non-zero at age 0 so stepped on-beat frames show the hit.
export function hitEnv(ages, attack = 0.008, release = 0.14) {
  let e = 0;
  if (!Array.isArray(ages)) return 0;
  for (let i = 0; i < ages.length; i++) {
    const a = ages[i];
    if (!(a >= 0 && a < release * 8)) continue;
    const v = a < attack ? 0.86 + 0.14 * (a / attack) : Math.exp(-(a - attack) / release);
    if (v > e) e = v;
  }
  return clamp01(e);
}

export const kickEnv = ages => hitEnv(ages, 0.008, 0.21);
export const kickWaveRadius = age => clamp(0.35 + Math.max(0, Number.isFinite(age) ? age : 2) * 21.0, 0.35, 14.5);
export const snareEnv = ages => hitEnv(ages, 0.006, 0.16);
export const hatEnv = ages => hitEnv(ages, 0.004, 0.055);

// Biphasic per-rosette burst-and-reform envelope (age in seconds since Z / burst):
// 0..0.25 s scatters each rosette outward into a swirling 2D jewel cloud on screen (~2.0 max 1-frame step);
// 0.18..1.28 s gently gathers outer stragglers (rHeart > 4.2) back into Lenia's self-organisation basin.
export function burstEnvelopeAt(ageSec) {
  if (!(Number.isFinite(ageSec) && ageSec >= 0 && ageSec < 1.6)) return { out: 0, gather: 0 };
  const out = 2.90 * Math.exp(-ageSec / 0.072);
  const u = clamp01((ageSec - 0.18) / 1.10);
  const s = Math.sin(Math.PI * u);
  return { out, gather: 1.15 * s * s };
}

// Audio energy stand-ins for no-beat mode (below confidence 0.4, beatWeight fades 1 -> 0 over one bar).
export function createEnergyTracker() {
  return { mSnare: 0, mHat: 0, snare: 0, hat: 0, prevKick: 0, prevSnare: 0, init: false };
}

export function stepEnergyTracker(tr, energy, dt) {
  const b = (energy && energy.bands) || {};
  const num = x => (Number.isFinite(x) ? clamp01(x) : 0);
  const midBand = 0.5 * (num(b.mid) + num(b.upperMid));
  const hiBand = 0.5 * (num(b.presence) + num(b.air));
  const eKick = num(energy && energy.kick);
  const stepDt = clamp(Number.isFinite(dt) ? dt : STEP_DT, 0, 0.25);
  if (!tr.init) {
    tr.mSnare = midBand;
    tr.mHat = hiBand;
    tr.init = true;
  }
  const aMean = 1 - Math.exp(-stepDt / 0.4);
  tr.snare = Math.max(tr.snare * Math.exp(-stepDt / 0.12), clamp01(5.5 * (midBand - tr.mSnare - 0.02)));
  tr.hat = Math.max(tr.hat * Math.exp(-stepDt / 0.05), clamp01(5.5 * (hiBand - tr.mHat - 0.02)));
  tr.mSnare += (midBand - tr.mSnare) * aMean;
  tr.mHat += (hiBand - tr.mHat) * aMean;
  const kickOnset = eKick > 0.35 && eKick > tr.prevKick + 0.12;
  const snareOnset = tr.snare > 0.45 && tr.prevSnare <= 0.45;
  tr.prevKick = eKick;
  tr.prevSnare = tr.snare;
  return { kick: eKick, snare: tr.snare, hat: tr.hat, kickOnset, snareOnset };
}

export function mixBeatSignals({ g = 1, w = 1, clockKick = 0, clockSnare = 0, clockHat = 0, energy = {} }) {
  const gain = clamp(Number.isFinite(g) ? g : 1, 0, BEAT.G_MAX);
  const weight = clamp01(Number.isFinite(w) ? w : 1);
  const eK = clamp01(energy.kick || 0), eS = clamp01(energy.snare || 0), eH = clamp01(energy.hat || 0);
  return {
    g: gain,
    w: weight,
    kick: Math.min(BEAT.KICK_CAP, gain * (weight * clockKick + (1 - weight) * eK)),
    snare: Math.min(BEAT.SNARE_CAP, gain * (weight * clockSnare + (1 - weight) * eS)),
    hat: Math.min(BEAT.HAT_CAP, gain * (weight * clockHat + (1 - weight) * eH)),
  };
}

// Oklab colour conversions (Bjorn Ottosson).
export const srgbChannelToLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const linearChannelToSrgb = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * (c ** (1 / 2.4)) - 0.055);

export function hexLinear(hex) {
  const h = String(hex).replace(/^#/, '');
  const n = parseInt(h, 16);
  return [
    srgbChannelToLinear(((n >> 16) & 255) / 255),
    srgbChannelToLinear(((n >> 8) & 255) / 255),
    srgbChannelToLinear((n & 255) / 255),
  ];
}

export function linearToOklab([r, g, b]) {
  const l = Math.cbrt(Math.max(0, 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b));
  const m = Math.cbrt(Math.max(0, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b));
  const s = Math.cbrt(Math.max(0, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b));
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

export function oklabToLinear([L, a, b]) {
  const l = L + 0.3963377774 * a + 0.2158037573 * b;
  const m = L - 0.1055613458 * a - 0.0638541728 * b;
  const s = L - 0.0894841775 * a - 1.2914855480 * b;
  const l3 = l * l * l, m3 = m * m * m, s3 = s * s * s;
  return [
    Math.max(0, +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3),
    Math.max(0, -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3),
    Math.max(0, -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3),
  ];
}

export function oklabMix(rgbA, rgbB, t) {
  const a = linearToOklab(rgbA), b = linearToOklab(rgbB), k = clamp01(t);
  return oklabToLinear([lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]);
}

// Living Rosette palette stops (sRGB hex, matching Section 2):
export const PALETTE = Object.freeze({
  ground: '#000000',
  gold: '#D9A441',
  ruby: '#C2183C',
  amber: '#FF9D2E',
  turquoise: '#38E0D0',
});

// Satellite rosette centres on the 16:9 stage, separated by >= 6.0 units clear outer-rim gap (> mu_K + 4*sig_K = 5.8)
// in both 4-sat and 6-sat layouts so separate medallions live separate lives until drifted or stirred together:
export const SAT_ANCHORS_4 = Object.freeze([
  [-19.8,  8.0],
  [ 19.8, -8.0],
  [-19.2, -8.2],
  [ 19.2,  8.2],
]);
export const SAT_ANCHORS_6 = Object.freeze([
  [-15.6,  11.2],
  [ 15.6, -11.2],
  [-15.6, -11.2],
  [ 15.6,  11.2],
  [-26.0,   0.0],
  [ 26.0,   0.0],
]);

export function anchorsFor(satCount) {
  return satCount >= 5 ? SAT_ANCHORS_6 : SAT_ANCHORS_4;
}

export function satelliteCenters(seed = 1, satCount = 4) {
  const list = anchorsFor(satCount);
  return list.map(([ax, ay], s) => [
    ax + (rnd(seed, s, 91) - 0.5) * 0.7,
    ay + (rnd(seed, s, 97) - 0.5) * 0.6,
  ]);
}

// Deterministic multi-rosette seeding:
//   0 .. CENTER_N-1: grand central rosette around (0, 0)
//   CENTER_N + s*SAT_N .. : satellite rosette s around its 16:9 wing anchor, spaced > mu_K + 4*sig_K from the centre
//   so each satellite self-organises into its own smaller jewel wheel and only joins if two drift close.
export function seedRosettes(satCount = 4, seed = 1) {
  const sats = clamp(satCount | 0, 0, MAX_SATS);
  const N = activeBeadCount(sats);
  const data = new Float32Array(MAX_N * 4);
  const centerSide = 12 * Math.sqrt(CENTER_N / 200);
  for (let i = 0; i < CENTER_N; i++) {
    data[i * 4] = (rnd(seed, i, 11) - 0.5) * centerSide;
    data[i * 4 + 1] = (rnd(seed, i, 29) - 0.5) * centerSide;
  }
  const centers = satelliteCenters(seed, sats);
  const satSide = 9.0 * Math.sqrt(SAT_N / 200);
  for (let s = 0; s < sats; s++) {
    const [cx, cy] = centers[s % centers.length];
    const base = CENTER_N + s * SAT_N;
    for (let k = 0; k < SAT_N; k++) {
      const idx = base + k;
      data[idx * 4] = cx + (rnd(seed, idx, 43) - 0.5) * satSide;
      data[idx * 4 + 1] = cy + (rnd(seed, idx, 61) - 0.5) * satSide;
    }
  }
  return { N, satCount: sats, data, centers };
}

// Satellites a rosettes-knob change keeps as they are: within one anchor layout (1..4 or 5..6) the lower slots; across
// layouts, or from or to 0, none (the new layout is seeded whole). The central rosette is always kept.
export function keptSatellites(oldSats, newSats) {
  const sameLayout = oldSats > 0 && newSats > 0 && ((oldSats >= 5) === (newSats >= 5));
  return newSats <= 0 ? 0 : sameLayout ? Math.min(oldSats, newSats) : 0;
}

// Deterministic un-warmed seeding for a contiguous satellite range [startSlot, endSlot), used by the GPU path so
// satellite warm-up runs in SIM_FS on the GPU, SAT_WARM_PER_FRAME passes a frame (#729).
export function seedSatelliteRange(satCount, startSlot, endSlot, seed = 1) {
  const sats = clamp(satCount | 0, 0, MAX_SATS);
  const lo = clamp(startSlot | 0, 0, sats);
  const hi = clamp(endSlot | 0, lo, sats);
  const slotCount = hi - lo;
  const beadCount = slotCount * SAT_N;
  const out = new Float32Array(beadCount * 4);
  if (slotCount <= 0) return { xOffset: CENTER_N + lo * SAT_N, beadCount: 0, data: out };

  const centers = satelliteCenters(seed, sats);
  const satSide = 9.0 * Math.sqrt(SAT_N / 200);
  for (let s = lo; s < hi; s++) {
    const [cx, cy] = centers[s % centers.length];
    const base = CENTER_N + s * SAT_N;
    const dst = (s - lo) * SAT_N * 4;
    for (let k = 0; k < SAT_N; k++) {
      const idx = base + k, o = dst + k * 4;
      out[o] = cx + (rnd(seed, idx, 43) - 0.5) * satSide;
      out[o + 1] = cy + (rnd(seed, idx, 61) - 0.5) * satSide;
    }
  }
  return { xOffset: CENTER_N + lo * SAT_N, beadCount, data: out };
}

// Fast CPU-fallback satellite warm-up: warms one canonical 64-bead medallion at the origin (translation- and
// rotation-invariant in free space, < 3 ms in Node) and places deterministically rotated copies at [startSlot, endSlot).
export function warmSatelliteRange(satCount, startSlot, endSlot, seed = 1, P = FIGURES['small-ring'], steps = SAT_WARM_STEPS) {
  const sats = clamp(satCount | 0, 0, MAX_SATS);
  const lo = clamp(startSlot | 0, 0, sats);
  const hi = clamp(endSlot | 0, lo, sats);
  const slotCount = hi - lo;
  const beadCount = slotCount * SAT_N;
  const out = new Float32Array(beadCount * 4);
  if (slotCount <= 0) return { xOffset: CENTER_N + lo * SAT_N, beadCount: 0, data: out };

  const centers = satelliteCenters(seed, sats);
  const satSide = 9.0 * Math.sqrt(SAT_N / 200);
  const sub = {
    N: SAT_N,
    satCount: 1,
    data: new Float32Array(SAT_N * 4),
    scratch: {
      sU: new Float64Array(SAT_N),
      gUx: new Float64Array(SAT_N),
      gUy: new Float64Array(SAT_N),
      gRx: new Float64Array(SAT_N),
      gRy: new Float64Array(SAT_N),
    },
    cam: { x: 0, y: 0, half: 15.4, speedRef: 0.22 },
  };
  for (let k = 0; k < SAT_N; k++) {
    sub.data[k * 4] = (rnd(seed, CENTER_N + k, 43) - 0.5) * satSide;
    sub.data[k * 4 + 1] = (rnd(seed, CENTER_N + k, 61) - 0.5) * satSide;
  }
  for (let stp = 0; stp < steps; stp++) stepCpuCloud(sub, P.dt, P, { confine: false });
  for (let s = lo; s < hi; s++) {
    const [cx, cy] = centers[s % centers.length];
    const ang = s === 0 ? 0 : rnd(seed, s, 73) * 2 * Math.PI;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const dst = (s - lo) * SAT_N * 4;
    for (let k = 0; k < SAT_N; k++) {
      const x = sub.data[k * 4], y = sub.data[k * 4 + 1];
      out[dst + k * 4] = cx + ca * x - sa * y;
      out[dst + k * 4 + 1] = cy + sa * x + ca * y;
      out[dst + k * 4 + 2] = sub.data[k * 4 + 2];
      out[dst + k * 4 + 3] = sub.data[k * 4 + 3];
    }
  }
  return { xOffset: CENTER_N + lo * SAT_N, beadCount, data: out };
}

function rotVec2(x, y, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [c * x - s * y, s * x + c * y];
}

export function packPivotPairs(srcFourPerBead, out = null) {
  const dst = out instanceof Float32Array && out.length >= MAX_PIV_TEX * 4 ? out : new Float32Array(MAX_PIV_TEX * 4);
  for (let k = 0; k < MAX_PIV_TEX; k++) {
    const i0 = (k * 2) * 4, i1 = (k * 2 + 1) * 4, o = k * 4;
    dst[o] = srcFourPerBead[i0] || 0;
    dst[o + 1] = srcFourPerBead[i0 + 1] || 0;
    dst[o + 2] = srcFourPerBead[i1] || 0;
    dst[o + 3] = srcFourPerBead[i1 + 1] || 0;
  }
  return dst;
}

// 4-pass compact quartic (1 - d^2 / cut^2)^4 consensus mean-shift over all active bead positions (pipelined 1 pass per
// simulation tick on GPU, zero transcendental exp()): isolated 4-sat rosettes converge within <= 1.7e-3 units
// (< 5e-5 on hard-rep / dense / loose; 6-sat <= 1.9e-3, loose 6-sat <= 0.75), and joined rosettes coalesce (< 1e-6).
export function computeConsensusPivots(data, N, muK = 3, out = null) {
  const piv = out instanceof Float32Array && out.length >= MAX_N * 4 ? out : new Float32Array(MAX_N * 4);
  const count = clamp(N | 0, 0, MAX_N);
  const sig = pivotSigmaOf(muK), cut2 = 4.84 * sig * sig, invCut2 = 1 / cut2;
  let px = new Float64Array(count), py = new Float64Array(count);
  let nx = new Float64Array(count), ny = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    px[i] = data[i * 4];
    py[i] = data[i * 4 + 1];
  }
  for (let it = 0; it < PIVOT_ITERS; it++) {
    for (let i = 0; i < count; i++) {
      const xi = px[i], yi = py[i];
      let wx = 0, wy = 0, ws = 0;
      for (let j = 0; j < count; j++) {
        const dx = xi - px[j], dy = yi - py[j];
        const d2 = dx * dx + dy * dy;
        if (d2 >= cut2) continue;
        const t = 1 - d2 * invCut2, t2 = t * t, w = t2 * t2;
        wx += w * px[j];
        wy += w * py[j];
        ws += w;
      }
      nx[i] = ws > 1e-6 ? wx / ws : xi;
      ny[i] = ws > 1e-6 ? wy / ws : yi;
    }
    [px, nx] = [nx, px];
    [py, ny] = [ny, py];
  }
  for (let i = 0; i < count; i++) {
    piv[i * 4] = px[i];
    piv[i * 4 + 1] = py[i];
    piv[i * 4 + 3] = 1;
  }
  return piv;
}

// JS mirror of VIEW_POS_GLSL: steady-state view position around piv, plus incremental per-bead view-offset helpers
// (off_i evolves by +(R(prevAng) - R(nextAng)) * piv_i with tau = 4 s relaxation toward (I - R(nextAng)) * piv_i).
export function rosetteViewPos(wx, wy, pivX, pivY, camX = 0, camY = 0, ang = 0) {
  const r = rotVec2(wx - pivX, wy - pivY, ang);
  return [pivX - camX + r[0], pivY - camY + r[1]];
}

export function rosetteViewPosFromOffset(wx, wy, offX, offY, camX = 0, camY = 0, ang = 0) {
  const r = rotVec2(wx, wy, ang);
  return [r[0] + offX - camX, r[1] + offY - camY];
}

export function initViewOffsetRange(pivots, startBead, beadCount, ang = 0, out = null) {
  const dst = out instanceof Float32Array && out.length >= MAX_N * 4 ? out : new Float32Array(MAX_N * 4);
  const lo = clamp(startBead | 0, 0, MAX_N);
  const hi = clamp(lo + (beadCount | 0), lo, MAX_N);
  for (let i = lo; i < hi; i++) {
    const px = pivots[i * 4], py = pivots[i * 4 + 1];
    const r = rotVec2(px, py, ang);
    dst[i * 4] = px - r[0];
    dst[i * 4 + 1] = py - r[1];
    dst[i * 4 + 3] = 1;
  }
  dst.angle = ang;
  return dst;
}

export function initViewOffsets(pivots, N, ang = 0, out = null) {
  return initViewOffsetRange(pivots, 0, N, ang, out);
}

export function stepViewOffsets(offsets, pivots, N, prevAng, nextAng, dt = STEP_DT, tau = VIEW_OFFSET_TAU) {
  const count = clamp(N | 0, 0, MAX_N);
  const alpha = viewOffsetAlpha(dt, tau);
  for (let i = 0; i < count; i++) {
    const px = pivots[i * 4], py = pivots[i * 4 + 1];
    const r0 = rotVec2(px, py, prevAng), r1 = rotVec2(px, py, nextAng);
    const turnedX = offsets[i * 4] + (r0[0] - r1[0]);
    const turnedY = offsets[i * 4 + 1] + (r0[1] - r1[1]);
    const targetX = px - r1[0], targetY = py - r1[1];
    offsets[i * 4] = turnedX + alpha * (targetX - turnedX);
    offsets[i * 4 + 1] = turnedY + alpha * (targetY - turnedY);
  }
  offsets.angle = nextAng;
  return offsets;
}

export function rosetteViewDeltaToWorld(dvx, dvy, ang = 0) {
  return rotVec2(dvx, dvy, -ang);
}

// Exact local potential & energy at (x, y) for finite-difference verification of the analytic gradient.
export function localFieldAt(data, N, x, y, P, skipIndex = -1) {
  const cut = P.muK + 4 * P.sigK, cut2 = cut * cut, inv = 1 / P.sigK;
  let sU = 0, sR = 0;
  for (let j = 0; j < N; j++) {
    if (j === skipIndex) continue;
    const dx = x - data[j * 4], dy = y - data[j * 4 + 1];
    const d2 = dx * dx + dy * dy;
    if (d2 <= cut2) {
      const r = Math.sqrt(d2) || 1e-6;
      const z = (r - P.muK) * inv;
      sU += Math.exp(-z * z);
    }
    if (d2 < 1) {
      const r = Math.sqrt(d2);
      const q = 1 - r;
      sR += 0.5 * q * q;
    }
  }
  const selfK = skipIndex >= 0 ? Math.exp(-((P.muK * inv) ** 2)) : 0;
  const U = P.wK * (sU + selfK);
  const zg = (U - P.muG) / P.sigG;
  const G = Math.exp(-zg * zg);
  const R = P.rep * sR;
  // Soft 16:9 stage-edge confinement potential outside elliptical radius 1.0 (half-axes 30.5 x 16.8):
  const ex = x / 30.5, ey = y / 16.8, er = Math.hypot(ex, ey);
  const wallE = er > 1 ? 0.09 * ((er - 1) ** 2) * (30.5 * 16.8 * 0.5) : 0;
  return { U, G, R, E: R - G, wallE };
}

export function createCpuCloud(satCount = 4, seed = 1) {
  const { N, data } = seedRosettes(satCount, seed);
  const pivots = computeConsensusPivots(data, N, 3);
  const viewOffsets = initViewOffsets(pivots, N, 0);
  return {
    N,
    satCount,
    data,
    pivots,
    viewOffsets,
    scratch: {
      sU: new Float64Array(MAX_N),
      gUx: new Float64Array(MAX_N),
      gUy: new Float64Array(MAX_N),
      gRx: new Float64Array(MAX_N),
      gRy: new Float64Array(MAX_N),
    },
    cam: { x: 0, y: 0, half: stageHalfHeight(satCount), speedRef: 0.22 },
    stats: { cx: 0, cy: 0, rms: 5, speed: 0, fit: 0 },
  };
}

export function stepCpuCloud(cloud, dt, P, extra = {}) {
  const { N, data, scratch, cam } = cloud;
  const { sU, gUx, gUy, gRx, gRy } = scratch;
  sU.fill(0, 0, N); gUx.fill(0, 0, N); gUy.fill(0, 0, N); gRx.fill(0, 0, N); gRy.fill(0, 0, N);
  const cut = P.muK + 4 * P.sigK, cut2 = cut * cut, inv = 1 / P.sigK;
  for (let i = 0; i < N; i++) {
    const xi = data[i * 4], yi = data[i * 4 + 1];
    let ui = 0, gxi = 0, gyi = 0, rxi = 0, ryi = 0;
    for (let j = i + 1; j < N; j++) {
      const dx = xi - data[j * 4], dy = yi - data[j * 4 + 1];
      const d2 = dx * dx + dy * dy;
      if (d2 > cut2) continue;
      const r = Math.sqrt(d2) || 1e-6;
      const z = (r - P.muK) * inv;
      const k = Math.exp(-z * z);
      ui += k; sU[j] += k;
      const dk = -2 * z * inv * k / r;
      gxi += dk * dx; gyi += dk * dy;
      gUx[j] -= dk * dx; gUy[j] -= dk * dy;
      if (r < 1) {
        const q = (1 - r) / r;
        rxi -= q * dx; ryi -= q * dy;
        gRx[j] += q * dx; gRy[j] += q * dy;
      }
    }
    sU[i] += ui; gUx[i] += gxi; gUy[i] += gyi; gRx[i] += rxi; gRy[i] += ryi;
  }
  const selfK = Math.exp(-((P.muK * inv) ** 2));
  const burst = extra.burst || 0, burstEnv = extra.burstEnv || null, stir = extra.stir || null, confine = extra.confine !== false;
  const viewAngle = Number.isFinite(extra.viewAngle) ? extra.viewAngle : 0;
  const kick = extra.kick || 0, kickRadius = Number.isFinite(extra.kickRadius) ? extra.kickRadius : 0.35;
  const pivots = cloud.pivots || null;
  for (let i = 0; i < N; i++) {
    let xi = data[i * 4], yi = data[i * 4 + 1];
    const pivX = pivots ? pivots[i * 4] : 0, pivY = pivots ? pivots[i * 4 + 1] : 0;
    const fhx = xi - pivX, fhy = yi - pivY, rHeart = Math.hypot(fhx, fhy);
    const uWave = (rHeart - kickRadius) / 1.32;
    const inRosette = smooth01((3.05 * P.muK - rHeart) / Math.max(0.85 * P.muK, 0.5));
    const kShell = kick > 1e-4 ? Math.exp(-(uWave * uWave)) * inRosette : 0;
    const kAmp = Math.min(kick, 1.25) * kShell;
    const localRep = P.rep * (1 + 0.95 * kAmp);
    const u = P.wK * (sU[i] + selfK);
    const zg = (u - P.muG) / P.sigG;
    const G = Math.exp(-zg * zg);
    const dG = -2 * zg / P.sigG * G;
    let vx = -localRep * gRx[i] + dG * P.wK * gUx[i];
    let vy = -localRep * gRy[i] + dG * P.wK * gUy[i];
    if (kAmp > 1e-4 && rHeart > 0.06) {
      const wavePush = kAmp * (0.52 * uWave);
      vx += (fhx / rHeart) * wavePush;
      vy += (fhy / rHeart) * wavePush;
    }
    if (confine) {
      const ex = xi / 30.5, ey = yi / 16.8, er = Math.hypot(ex, ey);
      if (er > 1) {
        const pull = 0.38 * (er - 1) / er;
        vx -= pull * ex;
        vy -= pull * ey;
      }
    }
    if (burstEnv && (burstEnv.out > 1e-5 || burstEnv.gather > 1e-5)) {
      const rl = Math.max(rHeart, 0.25);
      const ux = fhx / rl, uy = fhy / rl;
      const salt = (burstEnv.salt | 0) || 1;
      const h1 = rnd(salt, i, 97), h2 = rnd(salt, i, 131) - 0.5;
      const scatter = burstEnv.out * (0.38 + 0.86 * h1);
      const swirl = burstEnv.out * 0.65 * h2;
      const gather = burstEnv.gather * clamp01((rHeart - 4.2) / 5.0);
      vx += ux * (scatter - gather) - uy * swirl;
      vy += uy * (scatter - gather) + ux * swirl;
    } else if (burst !== 0) {
      const rx = xi - cam.x, ry = yi - cam.y, rl = Math.max(Math.hypot(rx, ry), 0.25);
      vx += burst * (rx / rl);
      vy += burst * (ry / rl);
    }
    xi += dt * vx;
    yi += dt * vy;
    if (stir && stir.active > 0) {
      if (stir.nx !== undefined) {
        const vo = cloud.viewOffsets;
        const useOff = vo && Number.isFinite(vo.angle) && Math.abs(vo.angle - viewAngle) < 0.05;
        const vp = useOff
          ? rosetteViewPosFromOffset(xi, yi, vo[i * 4], vo[i * 4 + 1], cam.x, cam.y, viewAngle)
          : rosetteViewPos(xi, yi, pivX, pivY, cam.x, cam.y, viewAngle);
        const stirX = stir.nx * cam.half, stirY = stir.ny * cam.half;
        const stirR = Math.max(stir.nr * cam.half, 1e-3);
        const dsx = vp[0] - stirX, dsy = vp[1] - stirY, rs = Math.hypot(dsx, dsy);
        if (rs < stirR) {
          const t = 1 - (rs / stirR) ** 2, w = t * t;
          const invR = 1 / Math.max(rs, 0.15);
          const dvx = (stir.dnx * cam.half) * w + dsx * invR * (0.05 * stir.active * w);
          const dvy = (stir.dny * cam.half) * w + dsy * invR * (0.05 * stir.active * w);
          const dw = rosetteViewDeltaToWorld(dvx, dvy, viewAngle);
          xi += dw[0];
          yi += dw[1];
        }
      } else {
        const dsx = xi - stir.x, dsy = yi - stir.y, rs = Math.hypot(dsx, dsy);
        if (rs < stir.r) {
          const t = 1 - (rs / stir.r) ** 2, w = t * t;
          const invR = 1 / Math.max(rs, 0.15);
          xi += stir.vx * w + dsx * invR * (0.05 * stir.active * w);
          yi += stir.vy * w + dsy * invR * (0.05 * stir.active * w);
        }
      }
    }
    data[i * 4] = xi;
    data[i * 4 + 1] = yi;
    data[i * 4 + 2] = Math.hypot(vx, vy);
    data[i * 4 + 3] = G;
  }
}

export function measureCpuCloud(cloud, stepDt = STEP_DT, muK = 3, zoomScale = 1, repScale = 1) {
  const { N, satCount, data, cam, stats } = cloud;
  if (cloud.pivots) computeConsensusPivots(data, N, muK, cloud.pivots);
  const cCount = Math.min(N, CENTER_N);
  let cx = 0, cy = 0, sp = 0, ft = 0;
  for (let i = 0; i < cCount; i++) { cx += data[i * 4]; cy += data[i * 4 + 1]; }
  cx /= cCount; cy /= cCount;
  for (let i = 0; i < N; i++) { sp += data[i * 4 + 2]; ft += data[i * 4 + 3]; }
  let r2 = 0;
  for (let i = 0; i < cCount; i++) {
    const dx = data[i * 4] - cx, dy = data[i * 4 + 1] - cy;
    r2 += dx * dx + dy * dy;
  }
  const rms = Math.sqrt(r2 / cCount) || 1;
  Object.assign(stats, { cx, cy, rms, speed: sp / N, fit: ft / N });
  const targetX = satCount > 0 ? cx * 0.35 : cx;
  const targetY = satCount > 0 ? cy * 0.35 : cy;
  const targetHalf = satCount > 0 ? stageHalfHeight(satCount, muK, zoomScale, repScale) : zoomScale * Math.max(5.2, 1.46 * rms + 0.48 * muK);
  const aPos = 1 - Math.exp(-3.6 * stepDt), aHalf = 1 - Math.exp(-2.0 * stepDt), aSpd = 1 - Math.exp(-6.0 * stepDt);
  cam.x = lerp(cam.x, targetX, aPos);
  cam.y = lerp(cam.y, targetY, aPos);
  cam.half = lerp(cam.half, targetHalf, aHalf);
  cam.speedRef = lerp(cam.speedRef, Math.max(0.06, 3.8 * stats.speed), aSpd);
  return stats;
}
