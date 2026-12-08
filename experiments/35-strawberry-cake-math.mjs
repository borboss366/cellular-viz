// 35 · Strawberry Cake: the maths, apart from the drawing (node runs it in qa/runner/test/strawberrycake35.test.mjs).
//
// One cycle is 80 beats (20 bars) and loops: beat 80 is beat 0. The clock's beats, taken modulo the cycle, say where
// the cake is, so a seek or a drop lands on the right picture and nothing is simulated per piece.
//   0-16  the whole cake bounces          16-20 cut in half (4 strokes)    20 drop: the halves open like a book
//   20-30 the halves hop in turn          30-33 they close                 34,35 cut to quarters, 36 drop
//   37-45 quarters hop, one a beat        45-47 close                      48,50 cut to 8ths, 52 drop
//   53-61 8ths hop on the eighths         61-63 close                      64-67 cut to 16ths, 68 drop
//   69-78 16ths hop on the sixteenths     78-80 everything jumps back together and lands on beat 0
// Lengths are model units: the cake has radius 1 and height 0.9, on a plate of radius 1.9.

export const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
export const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeOutBack = t => { const c = 1.7, u = clamp01(t); return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; };
const lerp = (a, b, t) => a + (b - a) * t;
// integer hash (no sin): the same layout on every machine for the same seed
export const hash2 = (a, b) => {
  let x = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x846ca68b) >>> 0; x ^= x >>> 16;
  return x >>> 0;
};
export const unit = (a, b) => hash2(a, b) / 4294967296;

// ---------------------------------------------------------------- the cycle
export const BEATS = 80, BARS = BEATS / 4;
export const cycleBeat = beats => { const b = Number.isFinite(beats) ? beats : 0; return ((b % BEATS) + BEATS) % BEATS; };
export const CHOPS = [16, 17, 18, 19, 34, 35, 48, 50, 64, 65, 66, 67];
export const CRASHES = [0, 20, 36, 52, 68];
export const DROPS = [20.25, 36, 52, 68];   // the pieces spring open (and crumbs fly)
export const STAGES = [2, 4, 8, 16];

// which cut the cake is in at cycle beat b; N switches only while the pieces are closed and on the plate
export function stageAt(b) {
  if (b < 33.5) return 2;
  if (b < 47.6) return 4;
  if (b < 63.6) return 8;
  return 16;
}

// Landings. who: 'all', or { n, k } for piece k of an n-piece stage; hop = height of the hop that ends here (0 none),
// amp = the squash when it lands.
export const EVENTS = (() => {
  const ev = [];
  const all = (b, amp, hop) => ev.push({ b, amp, hop, who: 'all' });
  const one = (n, k, b, amp, hop) => ev.push({ b, amp, hop, who: { n, k } });
  all(0, 0.6, 0);
  for (let b = 1; b <= 15; b++) all(b, 1, b === 1 ? 0.08 : 0.15);
  for (const b of [16, 17, 18, 19]) all(b, 0.3, 0);
  all(22.6, 0.25, 0);
  for (const b of [24, 26, 28]) one(2, 1, b, 1, 0.16);   // the left half (0.2 landed too hard for the box's rise row; #462 run 3)
  for (const b of [25, 27, 29]) one(2, 0, b, 1, 0.16);   // the right half
  all(33, 1, 0.14);
  all(34, 0.3, 0); all(35, 0.3, 0); all(36, 0.35, 0);
  for (let m = 0; m < 3; m++) for (let k = 0; k < 4; k++) { const b = 37 + k + 4 * m; if (b < 46) one(4, k, b, 0.9, 0.2); }
  all(47.2, 0.6, 0.1);
  all(48, 0.3, 0); all(50, 0.3, 0); all(52, 0.35, 0);
  for (let m = 0; m < 3; m++) for (let k = 0; k < 8; k++) { const b = 53 + 0.5 * k + 4 * m; if (b < 61.5) one(8, k, b, 0.9, 0.2); }
  all(63, 0.6, 0.1);
  for (const b of [64, 65, 66, 67]) all(b, 0.3, 0);
  all(68, 0.35, 0);
  for (let m = 0; m < 3; m++) for (let k = 0; k < 16; k++) { const b = 69 + 0.25 * k + 4 * m; if (b < 77.9) one(16, k, b, 0.9, 0.2); }
  all(80, 0.6, 0.3);   // the cake, whole again, lands: this is beat 0
  return ev.sort((a, z) => a.b - z.b);
})();
// each piece's own list (with the 'all' ones), built once
const EV_OF = new Map();
for (const n of STAGES) for (let k = 0; k < n; k++) EV_OF.set(`${n}/${k}`, EVENTS.filter(e => e.who === 'all' || (e.who.n === n && e.who.k === k)));

// hop (height) and squash (y scale) of piece k of n at cycle beat b; hopK and sqK scale the beat terms (g, w)
export const SQUASH = { DEPTH: 0.2, DECAY: 6, FREQ: 13, MIN: 0.6, MAX: 1.4 };
export function bounce(b, n, k, hopK = 1, sqK = 1) {
  const ev = EV_OF.get(`${n}/${k}`);
  let i = -1; while (i + 1 < ev.length && ev[i + 1].b <= b) i++;
  let hop = 0, sy = 1;
  if (i >= 0) { const tau = b - ev[i].b; sy -= SQUASH.DEPTH * ev[i].amp * sqK * Math.exp(-tau * SQUASH.DECAY) * Math.cos(tau * SQUASH.FREQ); }
  const nx = ev[i + 1];
  if (nx && nx.hop > 0 && hopK > 0) {
    const prev = i >= 0 ? ev[i].b : nx.b - 1;
    const start = Math.max(prev + 0.28 * (nx.b - prev), nx.b - 1);
    if (b > start) {
      const u = (b - start) / (nx.b - start);
      hop = 4 * u * (1 - u) * nx.hop * hopK;
      sy *= 1 + 0.12 * smooth(0.55, 1, u) * (nx.hop / 0.15) * Math.min(1, hopK);   // stretched just before it lands
    }
  }
  return [hop, clampN(sy, SQUASH.MIN, SQUASH.MAX)];
}

// how far the pieces have slid apart: 0 closed .. 1 open (with an overshoot)
// The pieces open with an eased start and a small overshoot. They sprang open (easeOutBack over 1.5 beats) and
// uncovered the white cut faces too fast for the box's rise row (0.33 in 100 ms on a 10-degree window; #462 run 3).
export const OPEN_BEATS = 2.2;
const easeOpen = u => { const x = clamp01(u); return smooth(0, 1, x) + 0.07 * Math.sin(Math.PI * x) ** 2 * (x > 0.5 ? 1 : 0); };
export function openness(b, n) {
  if (n === 2) return b < 20.25 ? 0 : easeOpen((b - 20.25) / 2.6) * (1 - smooth(30, 32.5, b));
  const [o, c0, c1] = { 4: [36, 45.5, 47], 8: [52, 61.5, 63], 16: [68, 78, 79.6] }[n];
  return b < o ? 0 : easeOpen((b - o) / OPEN_BEATS) * (1 - smooth(c0, c1, b));
}
export const SPREAD = { 4: 0.42, 8: 0.52, 16: 0.62 };
export const HALF = { SLIDE: 0.15, TURN: 0.6 };   // the halves open like a book: a slide and a turn about the back

// the knife: a pass is an entry, strokes (each ends on its beat at y1), an exit; yaw lays the blade along the cut line
const DEG = Math.PI / 180;
export const PASSES = [
  { enter: [11.5, 15.4], exit: [20, 25], strokes: [[16, 0, 1.02, 0.79], [17, 0, 0.79, 0.56], [18, 0, 0.56, 0.33], [19, 0, 0.33, 0.055]] },
  { enter: [30.5, 33.4], exit: [35.2, 40.2], strokes: [[34, -90 * DEG, 1.02, 0.5], [35, -90 * DEG, 0.5, 0.055]] },
  { enter: [45.5, 47.4], exit: [50.2, 55.2], strokes: [[48, -45 * DEG, 1.02, 0.055], [50, 45 * DEG, 1.02, 0.055]] },
  { enter: [61.5, 63.4], exit: [67.2, 72.2], strokes: [[64, -67.5 * DEG, 1.02, 0.055], [65, -22.5 * DEG, 1.02, 0.055], [66, 22.5 * DEG, 1.02, 0.055], [67, 67.5 * DEG, 1.02, 0.055]] },
];
export const KNIFE_AWAY = 6;
export const STROKE_BEATS = 0.6;
/** cycle beat -> [blade bottom y, tilt, visible 0/1, yaw] */
export function knifeAt(b) {
  const P = PASSES.find(p => b >= p.enter[0] && b < p.exit[1]);
  if (!P) return [KNIFE_AWAY, 0, 0, 0];
  const S = P.strokes;
  let y, yaw = S[0][1], tilt = 0;
  if (b < S[0][0] - STROKE_BEATS) {
    y = lerp(KNIFE_AWAY, S[0][2], 1 - (1 - smooth(P.enter[0], P.enter[1], b)) ** 2);
    tilt = 0.04 * Math.sin(b * Math.PI);
  } else {
    y = S[0][2];
    for (let i = 0; i < S.length; i++) {
      const [end, yw, y0, y1] = S[i], prev = S[i - 1];
      if (prev && (prev[1] !== yw || y0 > prev[3])) {   // lift, turn, then come down for this stroke
        if (b >= prev[0] + 0.02) y = lerp(prev[3], y0, smooth(prev[0] + 0.02, prev[0] + 0.3, b));
        if (b >= prev[0] + 0.05) yaw = lerp(prev[1], yw, smooth(prev[0] + 0.05, end - 0.3, b));   // the turn runs on into the stroke: a quick turn swung the handle across the cake
      }
      // the stroke: an even cut over STROKE_BEATS (0.6 beat) that reaches its depth on the beat. It was a fifth of a beat, and
      // the blade and its shadow uncovering the white top that fast raised a 10-degree window's mean by 0.40 in
      // 100 ms (the box's rise row is 0.25; #462 run 3)
      const u = clamp01((b - (end - STROKE_BEATS)) / STROKE_BEATS);
      if (u > 0) y = lerp(y0, y1, smooth(0, 1, u));
    }
    const last = S[S.length - 1];
    // the way out: an even lift over five beats, never faster than 1.8 units a beat (it crossed the cake in about a third
    // of a beat, and uncovering the white top that fast raised a 10-degree window's mean by 0.38 in 100 ms; #462 run 3)
    if (b > P.exit[0]) y = lerp(last[3], KNIFE_AWAY, smooth(P.exit[0], P.exit[1], b));
  }
  return [y, tilt, 1, yaw];
}

// ---------------------------------------------------------------- the camera
// Keys [beat, azimuth, elevation, distance, target y]; the last equals the first one turn on. The azimuth is split
// into the keys' sway (periodic in the cycle) and a steady turn, which the orbit knob sets (default: one turn a cycle).
export const CAM = [
  [0, 0.9, 0.42, 6.0, 0.55], [4, 0.85, 0.42, 6.0, 0.55], [16, 0.62, 0.5, 5.0, 0.75], [20, 0.6, 0.5, 5.0, 0.72],
  [25, 0.1, 0.36, 5.4, 0.5], [30, -0.05, 0.38, 4.9, 0.5], [34, 0.3, 0.55, 5.3, 0.6], [39, 0.9, 0.8, 5.9, 0.35],
  [46, 1.6, 0.72, 5.9, 0.4], [49, 1.9, 0.6, 5.6, 0.55], [55, 2.4, 0.86, 6.3, 0.3], [62, 3.3, 0.8, 6.3, 0.35],
  [65, 3.6, 0.6, 5.7, 0.55], [71, 4.4, 0.95, 6.8, 0.25], [78, 6.2, 0.82, 6.6, 0.35], [80, 0.9 + 2 * Math.PI, 0.42, 6.0, 0.55],
];
export function camKeys(b) {
  let i = 0; while (i < CAM.length - 2 && CAM[i + 1][0] <= b) i++;
  const k0 = CAM[Math.max(0, i - 1)], k1 = CAM[i], k2 = CAM[i + 1], k3 = CAM[Math.min(CAM.length - 1, i + 2)];
  const u = clamp01((b - k1[0]) / (k2[0] - k1[0]));
  // Catmull-Rom with tangents scaled for the uneven key spacing, so the camera never stops dead at a key
  const out = [];
  for (let j = 1; j < 5; j++) {
    const m1 = ((k2[j] - k0[j]) / Math.max(1e-6, k2[0] - k0[0])) * (k2[0] - k1[0]);
    const m2 = ((k3[j] - k1[j]) / Math.max(1e-6, k3[0] - k1[0])) * (k2[0] - k1[0]);
    const u2 = u * u, u3 = u2 * u;
    out.push((2 * u3 - 3 * u2 + 1) * k1[j] + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * k2[j] + (u3 - u2) * m2);
  }
  return out;
}
/** [sway azimuth (periodic, no steady turn), elevation, distance, target y] at cycle beat b */
export function camAt(b) { const c = camKeys(b); c[0] -= 2 * Math.PI * b / BEATS; return c; }
// the orbit knob: turns a cycle, 0 .. 2 (1 at the default 0.5): 0 holds the view (the keys' sway only)
export const ORBIT_MAX = 2;
export const orbitRate = k => ORBIT_MAX * clamp01(k);
// the spread knob: how far the pieces part, 0.5 .. 1.3 of the built spread (1 at the default 0.5); at the top the
// 16ths' outer edge stays on the plate
// the time (s) a knob's new spread or a new hop strength takes to glide in (about 63 % of the way)
export const GLIDE_S = 0.12;
// after a seek the picture fades in from black over this many seconds (a cut to the white cake is a flash)
export const FADE_IN_S = 1.5;
// the fade's opacity (it multiplies the encoded sRGB): linear light rises in a straight line, so a white window's mean
// rises at most 1/15 of white in 100 ms (the box's rise row is 0.25 in 100 ms; a smoothstep in sRGB peaked near 0.36)
export const fadeInOf = s => clamp01(s / FADE_IN_S) ** (1 / 2.4);
export const SPREAD_K = { MIN: 0.5, MAX: 1.3 };
export const spreadOf = k => { const x = clamp01(k ?? 0.5); return x < 0.5 ? lerp(SPREAD_K.MIN, 1, 2 * x) : lerp(1, SPREAD_K.MAX, 2 * x - 1); };

// ---------------------------------------------------------------- beat strength, activity, the no-beat kick
// g scales only the beat terms, each with its own cap; at g 1 the scene is as built
export const BEAT = { G_MAX: 3, HOP_CAP: 1.8, SQUASH_CAP: 1.6, RIM: 0.5, RIM_CAP: 0.9, BOKEH: 1, BOKEH_CAP: 2, SHAKE: 0.012, SHAKE_CAP: 0.024, CRASH: 1.2 };
export function beatTerms(g) {
  const gg = Number.isFinite(g) ? clampN(g, 0, BEAT.G_MAX) : 1;
  return { g: gg, hop: Math.min(BEAT.HOP_CAP, gg), squash: Math.min(BEAT.SQUASH_CAP, gg), rim: Math.min(BEAT.RIM_CAP, BEAT.RIM * gg),
    bokeh: Math.min(BEAT.BOKEH_CAP, BEAT.BOKEH * gg), shake: Math.min(BEAT.SHAKE_CAP, BEAT.SHAKE * gg) };
}
export const ENERGY = { ON: 0.35, GAP_S: 0.2 };
export const onsetCreate = () => ({ prev: 0, last: -1e9 });
export function energyOnset(O, kick, t) {
  const k = Number.isFinite(kick) ? kick : 0, on = k > ENERGY.ON && O.prev <= ENERGY.ON && t - O.last >= ENERGY.GAP_S;
  O.prev = k; if (on) O.last = t;
  return on;
}
// the squash a kick of the music gives without a beat: the same wobble as a landing, from its age in beats
export const kickWobble = tau => (tau >= 0 && tau < 3 ? -SQUASH.DEPTH * Math.exp(-tau * SQUASH.DECAY) * Math.cos(tau * SQUASH.FREQ) : 0);
// the crash on each section's first beat: the bokeh lights only (never the whole frame), a slow release
// the crash's flare builds over 0.35 beat (it was instant, and lit the whole background in one frame: #462 run 3)
export const CRASH_RISE = 0.35;
export function crashAt(b) { let c = 0; for (const x of CRASHES) if (b >= x) c = Math.max(c, smooth(0, CRASH_RISE, b - x) * Math.exp(-Math.max(0, b - x - CRASH_RISE) * 1.4)); return c; }
// the kick's light (rim, bokeh): a 60 ms attack and a 150 ms release, at the same peak as the instant pulse it replaces
export const KICK_ENV = { ATTACK_S: 0.06, RELEASE_S: 0.15 };
const KICK_PEAK = (() => { const { ATTACK_S: a, RELEASE_S: d } = KICK_ENV, t = a * Math.log(1 + d / a); return (1 - Math.exp(-t / a)) * Math.exp(-t / d); })();
export const kickEnvOf = s => (s >= 0 && s < 3 ? (1 - Math.exp(-s / KICK_ENV.ATTACK_S)) * Math.exp(-s / KICK_ENV.RELEASE_S) / KICK_PEAK : 0);

// the "jump" trigger: every piece hops and lands on a beat (the next one at least half a beat away)
export const JUMP = { HEIGHT: 0.24, AMP: 1 };
export const jumpLand = beats => Math.ceil(beats + 0.5);
export function jumpAt(J, beats) {
  if (!J) return { hop: 0, sq: 0 };
  if (beats < J.land) { const u = clamp01((beats - J.from) / (J.land - J.from)); return { hop: 4 * u * (1 - u) * JUMP.HEIGHT, sq: 0 }; }
  return { hop: 0, sq: JUMP.AMP * kickWobble(beats - J.land) };
}

/**
 * Everything the picture needs at cycle beat b.
 * o: { hopK, sqK (the beat terms times the beat weight), spread (spreadOf), wob (extra squash, -..+: the music's own
 *      kick without a beat, and the jump trigger), jumpHop }
 * -> { n, pieces (Float32Array 64: per piece slide, turn, hop, y scale), open, knife, cam (sway) }
 */
export function stateAt(b, { hopK = 1, sqK = 1, spread = 1, wob = 0, jumpHop = 0 } = {}) {
  const n = stageAt(b), open = openness(b, n);
  const pieces = new Float32Array(64);
  for (let k = 0; k < n; k++) {
    const [hop, sy] = bounce(b, n, k, hopK, sqK);
    const off = n === 2 ? HALF.SLIDE * open * spread : SPREAD[n] * open * spread;
    const rot = n === 2 ? (k === 0 ? 1 : -1) * HALF.TURN * open * Math.min(1.2, spread) : 0;
    pieces.set([off, rot, hop + jumpHop, clampN(sy + wob, SQUASH.MIN, SQUASH.MAX)], k * 4);
  }
  return { n, pieces, open, knife: knifeAt(b), cam: camAt(b) };
}
// seconds since the last drop (the crumbs fly from it), or -1 before the first one of the cycle
export function sinceDrop(b, bpm) {
  let last = -1; for (const d of DROPS) if (b >= d) last = d;
  return last < 0 ? -1 : (b - last) * 60 / (bpm > 0 ? bpm : 120);
}
export const CRUMB_S = 4;   // a burst lasts 4 s, the crumbs shrinking away over its last second
export const N_CRUMBS = 12, PLATE_R = 1.9, BASE_Y = 0.05;
/** the crumbs t seconds into a burst: N_CRUMBS x [x, y, z, radius] (radius 0: gone); seeded, they fly out and settle */
export function crumbsAt(seed, t) {
  const out = new Float32Array(4 * N_CRUMBS);
  if (!(t > 0 && t < CRUMB_S)) return out;
  for (let i = 0; i < N_CRUMBS; i++) {
    const r0 = unit(seed, 3 * i + 101), r1 = unit(seed, 3 * i + 102), r2 = unit(seed, 3 * i + 103);
    const ca = i * 2.39996 + r2 * 6.2832, dx = Math.cos(ca), dz = Math.sin(ca);
    const p0 = [dx * 0.5 * r0, BASE_Y + 0.15 + r1 * 0.6, dz * 0.5 * r0], v = [dx * (0.7 + r0 * 1.1), 1 + r1 * 1.4, dz * (0.7 + r0 * 1.1)];
    const rad = (0.018 + 0.02 * r0) * (1 - smooth(CRUMB_S - 1, CRUMB_S, t));
    let c = [p0[0] + v[0] * t, p0[1] + v[1] * t - 4.9 * t * t, p0[2] + v[2] * t];
    const floorY = (Math.hypot(c[0], c[2]) < PLATE_R - 0.05 ? BASE_Y : 0) + rad * 0.7;
    if (c[1] < floorY) c = [p0[0] + v[0] * t * 0.6, floorY, p0[2] + v[2] * t * 0.6];   // landed: it slides a little
    out.set([c[0], c[1], c[2], rad], 4 * i);
  }
  return out;
}

// ---------------------------------------------------------------- colour
// The colour knob: a party (pink rim, blue fill) to candlelight (amber rim, ember fill). Linear light, mixed in Oklab.
export const srgbToLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const hexToLinear = h => [0, 2, 4].map(i => srgbToLinear(parseInt(h.slice(1 + i, 3 + i), 16) / 255));
export function linearToOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export function oklabToLinear([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
export const mixOklab = (a, b, t) => { const A = linearToOklab(a), B = linearToOklab(b), k = clamp01(t); return oklabToLinear(A.map((x, i) => x + (B[i] - x) * k)); };
// rim, fill and key are the lights' colours (their strength is in the shader); bokeh are the lights behind; the room
export const PALETTES = [
  { name: 'party', rim: '#ff4d9e', fill: '#4fa0ff', key: '#fff1dc', bokeh: ['#ff5c9a', '#5cb8ff', '#ffd08a'], room: '#160a22' },
  { name: 'candle', rim: '#ffa040', fill: '#b03a2e', key: '#ffe0b0', bokeh: ['#ffb347', '#ff7a3a', '#fff0c0'], room: '#1c0d06' },
];
export function paletteAt(k) {
  const t = clamp01(k), [A, B] = PALETTES, mix = (a, b) => mixOklab(hexToLinear(a), hexToLinear(b), t).map(x => Math.max(0, x));
  return { name: t < 0.5 ? A.name : B.name, rim: mix(A.rim, B.rim), fill: mix(A.fill, B.fill), key: mix(A.key, B.key),
    bokeh: A.bokeh.map((c, i) => mix(c, B.bokeh[i])), room: mix(A.room, B.room) };
}

// what the box's gates read: the hop and squash caps, and that pieces move smoothly
export const COMFORT = { HOP_MAX: 0.3 * BEAT.HOP_CAP + JUMP.HEIGHT, SQUASH_MIN: SQUASH.MIN, ORBIT_MAX };
