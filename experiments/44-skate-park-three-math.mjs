// 44 · Skate Park Three: what node can check, apart from the drawing. The torus knot rail and its frame, the sections
// (a new knot each 16 bars, a low 1-bar transfer), the tricks (8 bars, worked out from the current section, never a
// loop from bar 0), the rider and the camera (both follow time, not frames; a seek places them at once), the kick's
// light packets along the rail, and the controls with both ends. World axes: z up, the torus round z (19's).
// No Math.random and no wall clock: everything comes from the beats, the host's t and the seed.

export const R = 4, r = 1.6, BEADS = 24, SECTION = 16, TRANSFER_BARS = 1, TRICK_BARS = 8, TRICK_AT = 6;
export const KNOTS = [[2, 3], [3, 5], [5, 8]];
export const RAIL_N = 2048;
export const TRAIL_BEATS = 16, TRAIL_N = 256;   // the long exposure: 4 bars of the rider's path
// each kick sends two lights along the rail: a comet from the rider (PACKET_SPEED units a beat, narrow) and a wide wave that
// goes once round the whole knot in WAVE_BEATS, lighting the far beads in turn (readable in one bar's stills)
export const PACKETS = 8, PACKET_SPEED = 3, PACKET_LIFE = 2.5, WAVE_BEATS = 2, COMET_W = 0.08, WAVE_W = 1.2;
// the wave's leading edge, in beats of its own travel: each point of the rail brightens over this long as it arrives
// (a front a unit wide crossing 2.5 units a frame lit a loop by the lens in one frame: the box's rise row, #591)
export const WAVE_LEAD = 0.3;
// the comet's build, in beats: a light that came on in 0.08 of a beat lit a stretch of rail near the lens in two frames
export const COMET_RISE = 0.2;

const clamp01 = x => Math.max(0, Math.min(1, x));
const lerp = (a, b, k) => a + (b - a) * k;
export const sstep = (a, b, x) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };
// The comet's and the kick light's envelopes over the comet's age in beats. The slower builds would lower their peaks
// (the comet's by 9 %, the kick light's by 30 %: review 3), so each is scaled to reach its old peak exactly: they rise
// slower, as high as before
const peakOf = f => { let m = 0; for (let a = 0; a <= 4; a += 1e-3) m = Math.max(m, f(a)); return m; };
const cometOld = a => Math.exp(-a / 1.1) * sstep(0, 0.08, a), cometSlow = a => Math.exp(-a / 1.1) * sstep(0, COMET_RISE, a);
const kickSlow = a => cometSlow(a) * sstep(0.05, 0.5, a);
export const COMET_PEAK = peakOf(cometOld);   // 0.913, the old comet's height
const COMET_K = COMET_PEAK / peakOf(cometSlow), KICK_K = COMET_PEAK / peakOf(kickSlow);
export const cometEnv = a => COMET_K * cometSlow(a);
// the kick light's, the same old peak (2.5 x amp x COMET_PEAK), building over half a beat
export const kickEnv = a => KICK_K * kickSlow(a);
export const oldEnvs = { comet: cometOld, kick: cometOld };   // for the test: the peaks before
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm3 = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
export { sub3, add3, mul3, dot3, cross3, norm3, lerp3, clamp01 };

// a seeded hash, the same on every machine
export function hash(n) { let a = (n | 0) + 0x6D2B79F5; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
export const unit = (seed, k) => hash(seed * 7919 + k * 104729);

// ---------------------------------------------------------------- the knot
export const knotPoint = (p, q, t) => [(R + r * Math.cos(q * t)) * Math.cos(p * t), (R + r * Math.cos(q * t)) * Math.sin(p * t), r * Math.sin(q * t)];
// on the torus, closes, winds p times round z and q times round the tube
export function knotChecks(p, q, N = 4000) {
  let err = 0, wz = 0, wt = 0, pa = null, pb = null;
  for (let i = 0; i <= N; i++) {
    const P = knotPoint(p, q, 2 * Math.PI * i / N), rho = Math.hypot(P[0], P[1]);
    err = Math.max(err, Math.abs((rho - R) ** 2 + P[2] ** 2 - r * r));
    const A = Math.atan2(P[1], P[0]), B = Math.atan2(P[2], rho - R);
    if (pa !== null) { wz += ((A - pa + 3 * Math.PI) % (2 * Math.PI)) - Math.PI; wt += ((B - pb + 3 * Math.PI) % (2 * Math.PI)) - Math.PI; }
    pa = A; pb = B;
  }
  return { torusError: err, p: wz / (2 * Math.PI), q: wt / (2 * Math.PI), closure: Math.hypot(...sub3(knotPoint(p, q, 0), knotPoint(p, q, 2 * Math.PI))) };
}
// the rail: points by arc length, the tangent, and an up between world up and out of the tube (19's), so the rider
// leans with the surface. A frame for the tube's rings is carried along it (no twist flips)
export function buildRail(p, q, N = RAIL_N) {
  const pts = [], cum = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) pts.push(knotPoint(p, q, 2 * Math.PI * i / N));
  for (let i = 1; i <= N; i++) cum[i] = cum[i - 1] + Math.hypot(...sub3(pts[i % N], pts[i - 1]));
  const len = cum[N];
  const T = pts.map((_, i) => norm3(sub3(pts[(i + 1) % N], pts[(i - 1 + N) % N])));
  const up = pts.map((P, i) => {
    const rho = Math.hypot(P[0], P[1]), c = [P[0] / rho * R, P[1] / rho * R, 0], out = norm3(sub3(P, c));
    let u = add3(mul3([0, 0, 1], 0.8), out); u = sub3(u, mul3(T[i], dot3(u, T[i])));   // always out of the tube (19's z + 0.5 out pointed into it under the torus)
    return Math.hypot(...u) < 1e-4 ? out : norm3(u);
  });
  const out = pts.map(P => { const rho = Math.hypot(P[0], P[1]), c = [P[0] / rho * R, P[1] / rho * R, 0]; return norm3(sub3(P, c)); });
  return { p, q, N, pts, cum, len, T, up, out };
}
export function sampleRail(rail, s) {
  const { N, len, cum, pts, T, up, out } = rail;
  s = ((s % len) + len) % len;
  let lo = 0, hi = N;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
  const f = (s - cum[lo]) / Math.max(1e-9, cum[lo + 1] - cum[lo]), b = (lo + 1) % N;
  return { p: lerp3(pts[lo], pts[b], f), T: norm3(lerp3(T[lo], T[b], f)), up: norm3(lerp3(up[lo], up[b], f)), out: norm3(lerp3(out[lo], out[b], f)), s };
}
// the knot parameter t at arc length s, unwrapped (whole turns of the knot counted), so angles p t and q t run on smoothly
export function railParam(rail, s) {
  const { N, len, cum } = rail, k = Math.floor(s / len), u = s - k * len;
  let lo = 0, hi = N;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= u) lo = m; else hi = m; }
  return 2 * Math.PI * (k + (lo + (u - cum[lo]) / Math.max(1e-9, cum[lo + 1] - cum[lo])) / N);
}
// a point h above the torus surface at angle phi round z and th round the tube
export const onTorus = (phi, th, h) => [(R + (r + h) * Math.cos(th)) * Math.cos(phi), (R + (r + h) * Math.cos(th)) * Math.sin(phi), (r + h) * Math.sin(th)];
// a point pushed out of the solid tube to at least m above its surface (the camera never sits inside the torus)
export function outOfTube(P, m = 0.3) {
  const rho = Math.hypot(P[0], P[1]) || 1e-9, c = [P[0] / rho * R, P[1] / rho * R, 0], d = sub3(P, c), l = Math.hypot(...d);
  return l >= r + m ? P : add3(c, mul3(l > 1e-9 ? mul3(d, 1 / l) : [0, 0, 1], r + m));
}
// an eye in the glass brought out toward the rider along the line between them, to the first point 0.3 clear of it
// (pushed out sideways instead, a far eye that crossed the tube's core flipped to the other side: 2 units in a frame);
// the sideways push only if no such point lies on the line
export function pullOut(P, pos, m = 0.3) {
  const need = r + m - TUBE_R; if (torusSdf(P) >= need) return P;
  const d = sub3(pos, P), L = Math.hypot(...d), u = mul3(d, 1 / (L || 1));
  for (let t = 0, i = 0; i < 200 && t < L; i++) { const q = add3(P, mul3(u, t)), sd = torusSdf(q); if (sd >= need) return q; t += Math.max(0.005, need - sd); }
  return outOfTube(P, m);
}
// a point kept at least m from every part of the rail (in a trick the camera flies past other loops of the knot;
// a rail closer than that fills the lens with a wide bright tube)
export function awayFromRail(P, rail, m = 0.5) {
  let best = Infinity, bi = 0;
  for (let i = 0; i < rail.N; i += 4) { const q = rail.pts[i], d = (q[0] - P[0]) ** 2 + (q[1] - P[1]) ** 2 + (q[2] - P[2]) ** 2; if (d < best) { best = d; bi = i; } }
  for (let i = bi - 4; i <= bi + 4; i++) { const q = rail.pts[(i + rail.N) % rail.N], d = (q[0] - P[0]) ** 2 + (q[1] - P[1]) ** 2 + (q[2] - P[2]) ** 2; if (d < best) { best = d; bi = (i + rail.N) % rail.N; } }
  // the nearest point on the segments either side of the nearest sample, not the sample itself: pushed off a sample,
  // the eye stepped from sample to sample (0.02 at a time) and 60 and 120 Hz saw different steps
  let q = rail.pts[bi], l = Math.sqrt(best), up = rail.up[bi];
  for (const j of [(bi + rail.N - 1) % rail.N, (bi + 1) % rail.N]) {
    const a0 = rail.pts[bi], ab = sub3(rail.pts[j], a0), t = Math.max(0, Math.min(1, dot3(sub3(P, a0), ab) / (dot3(ab, ab) || 1)));
    const c = add3(a0, mul3(ab, t)), dc = Math.hypot(...sub3(P, c)); if (dc < l) { l = dc; q = c; }
  }
  const d = sub3(P, q);
  return l >= m ? P : add3(q, mul3(l > 1e-6 ? mul3(d, 1 / l) : up, m));
}
// a point out of the glass (brought toward the rider at pos, as pullOut) and at least m from every rail given (the rails
// drawn: the current one, and in a transfer the one it leaves), in turns, since each push can undo the other; the rail's
// push comes last
export function clearOf(P, pos, rails, m = 0.5, seg = null) {
  for (let i = 0; i < 3; i++) { P = pullOut(P, pos); if (seg) P = awayFromSeg(P, seg); for (const rl of rails) P = awayFromRail(P, rl, m); }
  return P;
}
// a point kept at least seg.m from the segment a-b (the rider's own length, #skate-badger: at RIDER_SCALE 1.3 and up the rocket and
// its flame are longer than the camera's arm at the knob's close end), pushed straight away from it, or along seg.up
export function awayFromSeg(P, seg) {
  const ab = sub3(seg.b, seg.a), t = clamp01(dot3(sub3(P, seg.a), ab) / (dot3(ab, ab) || 1)), q = add3(seg.a, mul3(ab, t)), d = sub3(P, q), l = Math.hypot(...d);
  return l >= seg.m ? P : add3(q, mul3(l > 1e-6 ? mul3(d, 1 / l) : seg.up, seg.m));
}
// the solid tube's distance (the drawn torus is a little thinner than r, under the rail) and the test whether a straight
// line from a to b passes through it: the camera's view of the rider, and the lens streaks of hidden beads
export const TUBE_R = r - 0.12;
export const torusSdf = q => Math.hypot(Math.hypot(q[0], q[1]) - R, q[2]) - TUBE_R;
export function blocked(a, b, end = 0.18, clear = 0.005) {
  const d = sub3(b, a), L = Math.hypot(...d), u = mul3(d, 1 / (L || 1));
  for (let t = 0.05, i = 0; i < 48 && t < L - end; i++) { const sd = torusSdf(add3(a, mul3(u, t))) - clear + 0.005; if (sd < 0.005) return true; t += Math.max(0.02, sd); }
  return false;
}
// the beads: BEADS points evenly in the knot's parameter, with their arc length (the kick's packets light them)
export function beadsOf(rail) {
  return Array.from({ length: BEADS }, (_, n) => { const i = Math.round(n / BEADS * rail.N) % rail.N; return { p: rail.pts[i], s: rail.cum[i], out: rail.out[i] }; });
}

// ---------------------------------------------------------------- the controls (0..1, the middle is the normal look)
export const glideOf = k => 0.5 * 2 ** (2 * clamp01(k) - 1);                 // units a beat: 0.25, 0.5, 1
export const camDistOf = k => 1.1 * 2.6 ** (2 * clamp01(k) - 1);             // behind the rider: 0.42, 1.1, 2.9
export const camHeightOf = k => 0.3 + 0.3 * camDistOf(k);                  // a little higher as it falls back
export const surfaceOf = k => clamp01(k);                                    // 0 wire, 0.5 dark glass, 1 solid lacquer
// palettes, linear RGB: rail, rail's hot core, torus body, lattice, sky low, sky high, floor cells, accent
export const PALETTES = [
  { name: 'ice', rail: [0.25, 0.75, 1.0], core: [0.85, 0.97, 1.0], body: [0.010, 0.020, 0.055], lattice: [0.30, 0.45, 1.0], skyLo: [0.010, 0.030, 0.060], skyHi: [0.020, 0.012, 0.050], cell: [0.15, 0.55, 0.9], accent: [1.0, 0.55, 0.85] },
  { name: 'amber', rail: [1.0, 0.45, 0.12], core: [1.0, 0.85, 0.55], body: [0.030, 0.012, 0.070], lattice: [0.45, 0.32, 1.0], skyLo: [0.030, 0.012, 0.060], skyHi: [0.006, 0.010, 0.040], cell: [0.10, 0.75, 0.65], accent: [1.0, 0.95, 0.8] },
  { name: 'magenta', rail: [1.0, 0.18, 0.55], core: [1.0, 0.75, 0.9], body: [0.040, 0.006, 0.030], lattice: [1.0, 0.40, 0.20], skyLo: [0.045, 0.008, 0.030], skyHi: [0.008, 0.006, 0.030], cell: [0.95, 0.55, 0.15], accent: [0.6, 1.0, 0.9] },
];
export function paletteAt(k) {   // 0 ice, 0.5 amber (the normal look), 1 magenta; mixed between, each held near its place
  const x = clamp01(k) * 2, i = Math.min(1, Math.floor(x)), f = sstep(0.25, 0.75, x - i), A = PALETTES[i], B = PALETTES[i + 1];
  const out = { name: f < 0.5 ? A.name : B.name };
  for (const key of Object.keys(A)) if (key !== 'name') out[key] = lerp3(A[key], B[key], f);
  return out;
}

// ---------------------------------------------------------------- the schedule, from the current section only
export const knotIndex = (k, off = 0) => (((k + off) % KNOTS.length) + KNOTS.length) % KNOTS.length;
// the section's own trick starts at bar k*S + TRICK_AT; the bars are worked out from the section, never by a loop from 0
export function trickOfSection(k) { return k * SECTION + TRICK_AT; }
// the trick at a bar: the asked ones first (the latest that has started), else the section's own unless an asked one
// overlaps it. asks: start bars, oldest first
export function trickAt(bars, asks = []) {
  for (let i = asks.length - 1; i >= 0; i--) { const a = asks[i]; if (bars >= a && bars < a + TRICK_BARS) return { bar0: a, u: (bars - a) / TRICK_BARS }; }
  const k = Math.floor(bars / SECTION), b0 = trickOfSection(k);
  if (!(bars >= b0 && bars < b0 + TRICK_BARS)) return null;
  if (asks.some(a => a < b0 + TRICK_BARS && a + TRICK_BARS > b0)) return null;   // an asked one stands in for it
  return { bar0: b0, u: (bars - b0) / TRICK_BARS };
}
// slow motion at the trick's peak (effect 4): the hang's own clock, f(u) with f(0) = 0, f(1) = 1, f' = 1 at both ends
// (no jolt going in or out), f' = 1 - SLOWMO at the peak (u = 0.5) and up to 1 + 0.56 SLOWMO either side, where it
// catches up. Only the rider and the camera read it; the beats, the clock and the landing bar are untouched
export const SLOWMO = 0.65;
export const slowmo = (u, a = SLOWMO) => u + a * (Math.sin(2 * Math.PI * u) / (4 * Math.PI) - Math.sin(4 * Math.PI * u) / (8 * Math.PI));
export const slowmoRate = (u, a = SLOWMO) => 1 + a * (Math.sin(2 * Math.PI * u) ** 2 - Math.sin(Math.PI * u) ** 2);
// the dolly zoom through the trick (effect 3): 0 at take-off and landing, 1 at the peak
export const dollyOf = u => Math.sin(Math.PI * clamp01(u)) ** 2;
export const FOV = 62, DOLLY_FOV = 30;
export const fovOf = z => FOV - (FOV - DOLLY_FOV) * z;
// the camera's least distance from the rider: 0.3 + 0.4 x the camera's distance (in a fast transfer hop at the knob's
// close end the lens came 0.2 from the rider), and further as the dolly narrows the view, so the rider never looks
// larger than at the normal angle (it flew up to the lens at 30 degrees and its lit board filled a 10-degree window:
// the box's rise row, #591)
const tanHalf = deg => Math.tan(deg * Math.PI / 360);
// In the air further still, by 0.3 + 0.5 x the camera's distance at full height: the glass shortened the arm and held
// the camera at the least distance through the trick, the rider's board 40 % of the view's width as it swung past
export const minDistOf = (camD, zoom, air = 0) => (0.3 + 0.4 * camD + air * (0.3 + 0.5 * camD)) * tanHalf(FOV) / tanHalf(fovOf(zoom));
// how far the camera falls back so the rider keeps its size as the view narrows
export const dollyScale = z => Math.tan(FOV * Math.PI / 360) / Math.tan(fovOf(z) * Math.PI / 360);
const ease = u => u * u * (3 - 2 * u);
export const LIFT_W = 0.5, LIFT_GRID = 16;   // the lift's reach in beats, and its grid (moments a beat)
export const TURN_MAX = 90 * Math.PI / 180;   // rad/s: the fastest the camera's look turns (43's rule for the box's rise gate)
// The camera's up (#601): carried from frame to frame onto the new look by the smallest rotation (no twist about the
// look, the same path at any frame rate), then turned about the look toward its reference, at most ROLL_MAX rad/s.
// Nothing in it can jump: the up projected afresh off each look flipped 180 deg in one frame where the look passed
// through the reference (bar 54.73 after the box's forceDrops: the picture upside down, a rise of 0.31)
export const ROLL_MAX = 120 * Math.PI / 180;
// PITCH_MAX: the steepest the camera looks up or down. As the look pans, the level up turns about it at the pan's rate
// x tan(pitch): near straight down it swings without limit, and a capped up came out of the dive rolled (review 1:
// upside down for 2 s). At 60 deg a full-speed pan asks 156 deg/s, over ROLL_MAX, so a fast steep pan can lag level
// briefly; the tilt test bounds it.
// The eye's elevation from the rider is held under it softly, from PITCH_MAX - PITCH_SOFT up
export const PITCH_MAX = 60 * Math.PI / 180, PITCH_SOFT = 15 * Math.PI / 180;
// AZ_STEEP: the fastest the eye's heading round the rider turns where its elevation is held (rad/s), and TURN_MAX where
// it is level (below PITCH_MAX - PITCH_SOFT). Unheld, an eye passing under or over the rider swings its heading half round
// in a few frames, which the look took through straight up or down. Capped at every elevation, so the heading never
// outruns the look: free where level, a heading held back while steep caught up in a few frames when the view levelled,
// the look ran at TURN_MAX and the flame swept across the frame (bar 54.9, a window's rise of 0.37)
export const AZ_STEEP = 60 * Math.PI / 180, AZ_GRID = 240;
// EL_MAX: the fastest the eye's elevation round the rider changes (rad/s), on the same grid. At a take-off the eye
// climbed from 15 to 49 deg over the rider in 0.3 s, the aim moved at 138 deg/s, past what the look can follow, and
// the badger's head left the frame (bar 7.0, 43 frames at the default camera)
export const EL_MAX = 60 * Math.PI / 180;
// a frame whose eye target moves more than JUMP_LOOK is halved to look for a jump inside it; one still JUMP_MIN after
// 14 halvings (a frame's motion is then 1/16384 of itself, under 0.001) is a jump
export const JUMP_LOOK = 0.3, JUMP_MIN = 0.2;
// the share of the half view (vertical, the narrower) the nozzle is kept within
export const FRAME_NOZZLE = 0.8;
// an elevation held softly under PITCH_MAX: unchanged to PITCH_MAX - PITCH_SOFT, then easing toward PITCH_MAX
export function holdPitch(el) {
  const a = Math.abs(el), k = PITCH_MAX - PITCH_SOFT;
  return a <= k ? el : Math.sign(el) * (k + PITCH_SOFT * Math.tanh((a - k) / PITCH_SOFT));
}
// an offset d with its elevation held (holdPitch): its length and its heading kept
export function holdOffset(d) {
  const L = Math.hypot(...d); if (L < 1e-9) return d;
  const el = Math.asin(Math.max(-1, Math.min(1, d[2] / L))), e2 = holdPitch(el);
  if (e2 === el) return d;
  const hl = Math.hypot(d[0], d[1]); if (hl < 1e-9) return d;
  const c = Math.cos(e2) * L / hl;
  return [d[0] * c, d[1] * c, Math.sin(e2) * L];
}
// a look turned toward f as a tripod head turns, in heading and pitch together (the pitch stays between the two),
// at most cap radians: a great circle between two looks far apart in heading passes near straight up or down even
// when both are level enough (#601: f under 55 deg, the drawn look at 76)
export function panTilt(l, f, cap) {
  const th = Math.acos(Math.max(-1, Math.min(1, dot3(l, f)))); if (th <= cap) return f;
  const az0 = Math.atan2(l[1], l[0]), el0 = Math.asin(Math.max(-1, Math.min(1, l[2])));
  let dAz = Math.atan2(f[1], f[0]) - az0; dAz -= 2 * Math.PI * Math.round(dAz / (2 * Math.PI));
  const dEl = Math.asin(Math.max(-1, Math.min(1, f[2]))) - el0;
  const at = k => { const a = az0 + k * dAz, e = el0 + k * dEl; return [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)]; };
  let k = cap / th;
  for (let i = 0; i < 4; i++) { const a = Math.acos(Math.max(-1, Math.min(1, dot3(l, at(k))))); if (a <= cap * (1 + 1e-9)) break; k *= cap / a; }
  return at(k);
}
// u carried from look f0 onto look f1 by the smallest rotation taking f0 to f1 (no twist about the look)
export function carry(u, f0, f1) {
  const ax = cross3(f0, f1), s = Math.hypot(...ax), c = dot3(f0, f1);
  if (s < 1e-12) return u;
  const n = mul3(ax, 1 / s);
  return add3(add3(mul3(u, c), mul3(cross3(n, u), s)), mul3(n, dot3(n, u) * (1 - c)));
}
// an aim point from eye moved, at its distance, so that the direction to p lies within half (radians) of the aim
export function keepInView(eye, at, p, half) {
  const d = sub3(at, eye), L = Math.hypot(...d), dir = mul3(d, 1 / (L || 1)), dn = norm3(sub3(p, eye));
  const ang = Math.acos(Math.max(-1, Math.min(1, dot3(dir, dn))));
  if (!(ang > half) || ang > Math.PI - 1e-3 || L < 1e-6) return at;
  return add3(eye, mul3(turn(dir, dn, (ang - half) / ang), L));
}
// v turned by angle a about the unit axis k (v perpendicular to k)
const spin = (v, k, a) => add3(mul3(v, Math.cos(a)), mul3(cross3(k, v), Math.sin(a)));
const turn = (a, c, k) => { const th = Math.acos(Math.max(-1, Math.min(1, dot3(a, c)))); if (th < 1e-4 || k <= 0) return a; const s = Math.sin(th); return s < 1e-4 ? (k < 0.5 ? a : c) : norm3(add3(mul3(a, Math.sin((1 - k) * th) / s), mul3(c, Math.sin(k * th) / s))); };

// ---------------------------------------------------------------- the stepper: one per scene, fed each frame
// the rider: a honey badger astride a rocket (the user, 25 Dec). The rocket's axis runs AXIS_H above the rider's point,
// its nose tilted up by TILT; the flame leaves its nozzle TAIL behind the axis's centre, and the trail starts there.
// The roll of a trick and the bank into a curve turn the rocket about its own axis, so the nozzle stays put
// RIDER_SCALE: the badger and rocket drawn larger than their build sizes, so the badger reads from across a room
export const RIDER_SCALE = 1.4;
// the flame keeps the size it had at RIDER_SCALE 1.3 (the user saw it in the first videos) while the badger and rocket
// grow. The knot switch at bar 16.55, a 10-degree window's rise in 100 ms (light-probe, limit 0.25): 0.249 so; 0.271
// with the flame grown with the rocket; 0.269 at 1.5 with the flame at its 1.3 size, 0.315 grown; 0.239 at 1.3
export const FLAME_SCALE = 1.3 / RIDER_SCALE;
export const ROCKET = { AXIS_H: 0.065, TILT: 8 * Math.PI / 180, TAIL: 0.225, LEN: 0.40, RADIUS: 0.055,
  // the hull's profile [radius, along the axis], tail to the nose's shoulder, at build size (the scene turns it on a lathe)
  HULL: [[0.034, -0.2], [0.044, -0.188], [0.051, -0.15], [0.055, -0.06], [0.055, 0.03], [0.051, 0.075], [0.046, 0.1]] };
export const BANK_MAX = 22 * Math.PI / 180, BANK_GAIN = 0.35;
// the rider's axes from its point, up and tangent: f forward along the rocket (tilted), u up off it, x to its side
export function riderAxes(R0) {
  const T = R0.T, u0 = norm3(sub3(R0.up, mul3(T, dot3(R0.up, T)))), c = Math.cos(ROCKET.TILT), sn = Math.sin(ROCKET.TILT);
  const f = norm3(add3(mul3(T, c), mul3(u0, sn))), u = norm3(sub3(mul3(u0, c), mul3(T, sn)));
  return { f, u, x: cross3(u, f), u0, T };
}
export function nozzleOf(R0) {
  const a = riderAxes(R0), centre = add3(R0.pos, mul3(a.u0, ROCKET.AXIS_H * RIDER_SCALE));
  return add3(centre, mul3(a.f, -ROCKET.TAIL * RIDER_SCALE));
}
// the flame's tip: the plume (0.2 long in the rider's units, from 0.028 behind the hull's tail) at its length after a
// kick at beat gain 1 (FLAME_FRAME_LEN of its rest length), FLAME_SCALE and RIDER_SCALE applied, as the module draws it
export const FLAME_PLUME = 0.2, FLAME_GAP = 0.028;
export function flameTipOf(R0, len = FLAME_FRAME_LEN) {
  const a = riderAxes(R0), centre = add3(R0.pos, mul3(a.u0, ROCKET.AXIS_H * RIDER_SCALE));
  return add3(centre, mul3(a.f, -(ROCKET.LEN / 2 + FLAME_GAP + FLAME_PLUME * FLAME_SCALE * len) * RIDER_SCALE));
}
// the badger's head, as the module places it: astride the hull (its seat Rh + 0.03 over the axis, 0.01 ahead), the
// head's centre 0.016 over the seat and 0.114 ahead in the badger's frame, in the rocket's frame tilted nose up and rolled about its axis (the trick's
// roll and the bank into a bend); the nod and the turn to the camera left out (a few millimetres)
export const HEAD_AT = { UP: ROCKET.RADIUS + 0.046, AHEAD: 0.124 };   // from the rocket's axis, at build size
export function headOf(R0) {
  const a = riderAxes(R0), centre = add3(R0.pos, mul3(a.u0, ROCKET.AXIS_H * RIDER_SCALE));
  const phi = (R0.roll || 0) + bankOf(R0.rail, R0.s) * (1 - (R0.air || 0)), uR = sub3(mul3(a.u, Math.cos(phi)), mul3(a.x, Math.sin(phi)));
  return add3(centre, mul3(add3(mul3(a.f, HEAD_AT.AHEAD), mul3(uR, HEAD_AT.UP)), RIDER_SCALE));
}
// the whole flame and the badger's head kept in view (#601, the user's word): the nozzle, the head and the plume's tip
// within half (radians) of the aim, so the brightest thing stays off the frame's edges and corners (the plume's tip
// swept into a corner window at bar 54.9, a rise of 0.39) and the head is never cut (bar 38.3: pulled toward the tip,
// the badger's head left the top edge). The nozzle and the head last, so they win where all three don't fit; two
// passes, as tipping toward one can push another out
export function keepFlame(eye, at, R0, half) {
  const n = nozzleOf(R0), t = flameTipOf(R0), h = headOf(R0);
  for (let i = 0; i < 2; i++) at = keepInView(eye, keepInView(eye, keepInView(eye, at, t, half), h, half), n, half);
  return at;
}
// the aim drawn at most ang (radians) off the rider as seen from the eye, turned toward it with its distance kept.
// Plan 1 held the eye's pitch about the lagging aim, which trails 1.0-1.5 below the rider at a take-off: that carried
// the eye under the rider, and the rider left the frame (bar 54.34, 21 frames). A pure cap on the drawn copy, so no lag
// is kept that could let go at once
export function capAim(eye, at, pos, ang) {
  const a = sub3(at, eye), r = sub3(pos, eye), La = Math.hypot(...a), Lr = Math.hypot(...r);
  if (La < 1e-9 || Lr < 1e-9) return at;
  const ua = mul3(a, 1 / La), ur = mul3(r, 1 / Lr), th = Math.acos(Math.max(-1, Math.min(1, dot3(ua, ur))));
  const soft = ang / 3, knee = ang - soft;   // eased in over the last third, so the look gets no kick where it engages
  if (th <= knee) return at;
  // an aim straight away from the rider has no way round to it: it is put on the rider, as turn does past halfway
  if (Math.sin(th) < 1e-4) return add3(eye, mul3(ur, La));
  const t2 = knee + soft * Math.tanh((th - knee) / soft);
  const k = Math.sin(th - t2) / Math.sin(th), j = Math.sin(t2) / Math.sin(th);   // slerp from the rider toward the aim
  return add3(eye, mul3(add3(mul3(ur, k), mul3(ua, j)), La));
}
// AIM_ANG: the rider's centre at most this far from the middle of the view (half the view's height is about 20 deg at
// the default zoom); the flame is then kept within FRAME_NOZZLE of the half view by keepFlame
export const AIM_ANG = 12 * Math.PI / 180;
// the length the camera keeps clear of: from the flame's tip at rest to the nose, along the rocket's axis, RIDER_CLEAR round it
// RIDER_CLEAR grows with the rider (0.35 at 1.3: at 1.5 with 0.35 the take-off's flame swung into a corner of the view,
// a window's rise of 0.33 at bar 6.64, light-probe)
export const FLAME_REST = 0.43, NOSE = 0.2, RIDER_CLEAR = 0.27 * RIDER_SCALE;
export function riderSeg(R0) {
  const a = riderAxes(R0), c = add3(R0.pos, mul3(a.u0, ROCKET.AXIS_H * RIDER_SCALE));
  return { a: add3(c, mul3(a.f, -FLAME_REST * RIDER_SCALE)), b: add3(c, mul3(a.f, NOSE * RIDER_SCALE)), m: RIDER_CLEAR, up: a.u0 };
}
// the trick's roll: one turn about the rocket's axis over this part of the hang, after the peak, so that at the peak
// (hang 0.5) the badger's back is toward the camera (the user, 25 Dec); the camera rolls by the same angle
export const ROLL_FROM = 0.56, ROLL_TO = 0.8;
// the bank into a bend of the rail: the rail's turn rate to the rider's side, over a stretch of d each way
export function bankOf(rail, s, d = 0.4) {
  const a = sampleRail(rail, s - d), b = sampleRail(rail, s + d), m = sampleRail(rail, s);
  const side = norm3(cross3(m.up, m.T)), k = dot3(sub3(b.T, a.T), side) / (2 * d);
  return Math.max(-BANK_MAX, Math.min(BANK_MAX, -k * BANK_GAIN));
}
// the flame: its length and glow over time, a pure function of the newest kick light's age (in beats, so the no-beat
// path's own kicks swell it too), the hats' ages (s) and t; the same at 60 and 120 Hz. A kick stretches it with a fast
// attack and a slow release, a hat makes it tremble, and a slow seeded flutter keeps it alive in silence
export const FLAME = { KICK_LEN: 0.45, KICK_GLOW: 0.3, HAT_LEN: 0.12, HAT_GLOW: 0.08, FLUTTER: 0.07 };
export const FLAME_FRAME_LEN = 1 + FLAME.KICK_LEN;   // the plume's length the camera frames: a kick at beat gain 1
const vnoise1 = (x, seed) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return lerp(unit(seed, i), unit(seed, i + 1), u) * 2 - 1; };
export function flameOf({ kickAge = Infinity, hats = [], t = 0, gain = 1, seed = 1 }) {
  const k = Number.isFinite(kickAge) && kickAge >= 0 ? (1 - Math.exp(-kickAge / 0.04)) * Math.exp(-kickAge / 0.6) : 0;
  const h = Math.min(1, hats.reduce((a, age) => a + (age >= 0 ? Math.exp(-age / 0.06) : 0), 0));
  const fl = 0.6 * vnoise1(t * 9, seed * 31 + 5) + 0.4 * vnoise1(t * 23, seed * 31 + 6);
  const g = Math.min(gain, 2);
  return { len: 1 + g * (FLAME.KICK_LEN * k + FLAME.HAT_LEN * h) + FLAME.FLUTTER * fl, glow: 1 + g * (FLAME.KICK_GLOW * k + FLAME.HAT_GLOW * h) + 0.5 * FLAME.FLUTTER * fl, kick: k, hat: h };
}
// The badger's actions (the user, 25 Dec: "wave the paw to the camera, shake paws, jam a bit"): movement only, on the
// beats and seeded. Every 2-bar slot gets at most one action, chosen once when the slot is first reached (with the beat
// weight of that moment, so a change of weight never starts one half way): a wave of one paw to the camera (its head
// turned to the camera), or both paws shaken; none in a slot that a trick or a transfer touches (it grips the rocket).
// More waves in no-beat calm; never two waves in a row, calm or not, whatever the calm was a slot before. Between them its paws grip the rocket. On top, while the beat
// is locked, it jams: a nod on each beat, a sway across the bar, now and then a fist pump on a downbeat
// WAVE_RATE: the wave's back-and-forths a beat: one a bar (the user, 25 Dec; it was 2 a beat, then 2/3). The wave lasts
// 6.5 beats (as before: longer, it reaches more tricks and fewer waves are left), so it goes back and forth about twice (1.6 times; two peaks, at 1 and 5 beats in)
export const ACT = { SLOT: 8, AT: 1, WAVE: 6.5, WAVE_RATE: 1 / 4, SHAKE: 3, IN: 0.6, OUT: 0.8, WAVE_P: 0.4, WAVE_CALM: 0.75, SHAKE_P: 0.35, SHAKE_CALM: 0.2, PUMP_P: 0.3 };
export const ACT_KINDS = ['none', 'wave', 'shake'];   // what actionOf gives a slot (the fist pump is the jam's, not a slot's)
export const POSE_KINDS = [...ACT_KINDS, 'pump'];   // what badgerPose reports as pose.kind
// the action a slot gets from its hash: r < waveP a wave, the next shakeP a shake; never a wave after a wave. prev: the
// kind the slot before got (the stepper's), or, not known (after a seek), the one its hash would give, whatever its calm
export function actionOf(slot, seed, calm, prev = null) {
  const pick = n => { const r = unit(seed * 13 + 3, n), wp = calm ? ACT.WAVE_CALM : ACT.WAVE_P, sp = calm ? ACT.SHAKE_CALM : ACT.SHAKE_P; return r < wp ? 'wave' : r < wp + sp ? 'shake' : 'none'; };
  const k = pick(slot);
  if (k !== 'wave') return k;
  const p = prev ?? (unit(seed * 13 + 3, slot - 1) < Math.max(ACT.WAVE_P, ACT.WAVE_CALM) ? 'wave' : 'none');
  return p === 'wave' ? 'none' : k;
}
// the pose at beats b: act { kind, slot, side } (side 1: its left paw, -1: its right), w the beat weight, grip 0..1 (1
// in the air or a transfer: both paws on the rocket, no jam). Angles in radians, in the badger's own axes (+z ahead,
// +y up): each arm [x, z] about its shoulder; nod (+: nose down) and sway (about +z); look 0..1 (head to the camera)
export const GRIP_ARM = [0.5, 0.55];
export function badgerPose({ b, act = null, w = 1, grip = 0, seed = 1 }) {
  const free = 1 - clamp01(grip), arms = [[GRIP_ARM[0], GRIP_ARM[1]], [GRIP_ARM[0], -GRIP_ARM[1]]];   // [left, right]
  let look = 0, kind = 'none', e = 0;
  if (act && act.kind !== 'none') {
    const len = act.kind === 'wave' ? ACT.WAVE : ACT.SHAKE, ph = b - (act.slot * ACT.SLOT + ACT.AT);
    e = ph < 0 || ph > len ? 0 : ease(clamp01(ph / ACT.IN)) * (1 - ease(clamp01((ph - (len - ACT.OUT)) / ACT.OUT)));
    e *= free; kind = e > 0 ? act.kind : 'none';
    if (act.kind === 'wave' && e > 0) {   // one paw up beside the head, back and forth WAVE_RATE times a beat (once a bar)
      const i = act.side > 0 ? 0 : 1, sx = act.side > 0 ? 1 : -1, wv = 0.38 * Math.sin(2 * Math.PI * ACT.WAVE_RATE * ph);
      arms[i] = [lerp(arms[i][0], -0.25, e), lerp(arms[i][1], sx * (Math.PI - 0.4 + wv), e)];
      look = e;
    } else if (act.kind === 'shake' && e > 0) {   // both paws held out ahead and shaken fast, out of step with each other
      for (const [i, sx] of [[0, 1], [1, -1]]) { const sh = 0.3 * Math.sin(2 * Math.PI * 4 * ph + (sx > 0 ? 0 : Math.PI));
        arms[i] = [lerp(arms[i][0], -1.25 + sh, e), lerp(arms[i][1], sx * (0.35 + 0.5 * Math.abs(sh)), e)]; }
    }
  }
  // the jam, locked beat only, weaker under an action: a nod on each beat (down fast, up over the beat), a sway across
  // the bar, a fist pump on the downbeat of some bars (seeded) in a slot with no action
  const jam = clamp01(w) * free, f = b - Math.floor(b), bar = Math.floor(b / 4), inBar = b - 4 * bar;
  const nod = jam * (1 - 0.5 * e) * 0.16 * sstep(0, 0.08, f) * Math.exp(-f * 3.5);
  const sway = jam * 0.09 * Math.sin(2 * Math.PI * b / 4);
  let pump = 0;
  if ((!act || act.kind === 'none') && unit(seed * 17 + 9, bar) < ACT.PUMP_P && inBar < 1.2) {   // only in a slot with no action
    pump = jam * sstep(0, 0.3, inBar) * (1 - sstep(0.55, 1.2, inBar));
    const i = bar % 2 ? 0 : 1, sx = i === 0 ? 1 : -1;
    arms[i] = [lerp(arms[i][0], -0.15, pump), lerp(arms[i][1], sx * (Math.PI - 0.25), pump)];
  }
  return { arms, nod, sway, look, kind: pump > 0.01 && kind === 'none' ? 'pump' : kind, e, pump, bob: 0.004 * nod / 0.16 };
}
export function createStepper() {
  let st;
  // the knot log: from each entry's bar on, section k shows knot (k + off), or the held knot. 'next knot', the hold switch
  // and a trick across a section start add entries; the past keeps its own, so the trail never jumps to another rail
  function reset(seed = st ? st.seed : 1, { keep = false } = {}) {
    const hold = keep && st.hold, last = keep ? st.log[st.log.length - 1] : { off: 0, held: null };
    st = { seed: Math.max(1, Math.round(+seed) || 1), prevB: null, lastT: null, hold, log: [{ bar: -Infinity, off: last.off, held: last.held }],
      skip: -1, asks: [], packets: [], cam: null, look: null, acts: null, kicks: 0, kicksFromEnergy: 0, ePrev: 0, eAt: -1e9, act: 0, pending: [] };
  }
  reset(1);
  const rails = new Map();
  const railOf = i => { if (!rails.has(i)) rails.set(i, buildRail(...KNOTS[i])); return rails.get(i); };

  // slot 1 trick now, 2 next knot. Hold is a switch: setHold, told on or off, never a press
  function press(slot, e) { if (!(slot >= 1 && slot <= 2)) return false; st.pending.push({ slot, e }); return true; }

  const entryAt = bars => { let e = st.log[0]; for (const x of st.log) if (x.bar <= bars) e = x; return e; };
  function knotAt(bars) { const e = entryAt(bars); return e.held !== null ? e.held : knotIndex(Math.floor(bars / SECTION), e.off); }
  const offFor = (knot, bars) => knot - Math.floor(bars / SECTION);
  function addEntry(bar, x) { st.log = st.log.filter(e => e.bar < bar); st.log.push({ bar, ...x }); }
  // a transfer: the first bar after a section start or a log entry where the knot changes (not the one a seek landed in)
  function transferAt(bars) {
    let a = Math.floor(bars / SECTION) * SECTION;
    for (const e of st.log) if (e.bar <= bars && e.bar > a) a = e.bar;
    if (bars - a >= TRANSFER_BARS || a === st.skip || a <= 0) return null;
    const from = knotAt(a - 1e-6), to = knotAt(a);
    return from === to ? null : { bar0: a, u: (bars - a) / TRANSFER_BARS, from };
  }
  // the rider at beats bb: on the rail, in a trick's slow hang (with its slow motion), or in the low transfer
  function riderAt(bb, glide) {
    const bars = bb / 4, kn = knotAt(bars), rail = railOf(kn), tr = transferAt(bars), tk = tr ? null : trickAt(bars, st.asks);
    let bw = bb, hang = -1;
    if (tk) { const B0 = tk.bar0 * 4, L = TRICK_BARS * 4; hang = slowmo(tk.u); bw = B0 + L * hang; }
    const s = bw * glide, base = sampleRail(rail, s);
    let pos = add3(base.p, mul3(base.up, 0.1)), up = base.up, air = 0, roll = 0;
    if (tr) {
      const from = sampleRail(railOf(tr.from), tr.bar0 * 4 * glide), e = ease(tr.u);
      air = 0.5 * Math.sin(Math.PI * tr.u); up = norm3(lerp3(from.up, base.up, e));
      pos = add3(lerp3(add3(from.p, mul3(from.up, 0.1)), pos, e), mul3(up, air));
    } else if (tk) {
      // the hang arcs over the glass in the torus's own angles (a straight line between two rail points cuts through
      // the tube): from the take-off point's knot parameter to the rider's, unwrapped, at a height that rises and falls
      const s0 = tk.bar0 * 4 * glide, t0 = railParam(rail, s0), t1 = railParam(rail, s), e = ease(hang);
      air = Math.sin(Math.PI * hang);
      const tt = t0 + (t1 - t0) * e, phi = rail.p * tt, th = rail.q * tt, h = 0.1 + 1.6 * air;
      const P = onTorus(phi, th, h), O = onTorus(phi, th, -r);   // O: the tube's core under it
      // the small difference between the rail's own lift (0.1 along up) and this one, faded in and out, so the ends meet
      const fromP = add3(sampleRail(rail, s0).p, mul3(sampleRail(rail, s0).up, 0.1));
      const dFrom = sub3(fromP, onTorus(rail.p * t0, rail.q * t0, 0.1)), dTo = sub3(pos, onTorus(rail.p * t1, rail.q * t1, 0.1));
      pos = add3(P, lerp3(dFrom, dTo, e));
      up = norm3(add3(mul3([0, 0, 1], 0.8), norm3(sub3(P, O))));
      roll = 2 * Math.PI * ease(clamp01((hang - ROLL_FROM) / (ROLL_TO - ROLL_FROM)));
    }
    return { pos, up, T: base.T, s, rail, knot: kn, air, roll, lift: air * (tk ? 1.6 : 1), transfer: tr ? tr.u : -1, from: tr ? tr.from : -1, trick: tk ? tk.u : -1, hang, bw };
  }

  // the camera's aim at a beat, a pure function of it: the eye it wants (low, close behind, a little to one side; in
  // the air behind and above the rider; dollied in a trick), kept out of the glass and off the rail, and the lifted
  // eyes at(k) that swing it up on the rider's side. Never closer to the rider than minD (in a fast transfer hop at the
  // knob's close end the lens came 0.2 from it). The clamps act here, before the lag, so nothing done after the lag is
  // kept: applied to the lagged eye and kept, they fed back and 60 and 120 Hz drifted apart by up to 1.8 units
  function aimAt(bb, glide, camD, camH, R0 = riderAt(bb, glide)) {
    const { pos, up, air } = R0, s = R0.s, rail = R0.rail;
    const drawn = R0.transfer >= 0 ? [rail, railOf(R0.from)] : [rail];   // the rails on screen: the camera keeps clear of all
    const seg = riderSeg(R0);   // and of the rider's own length
    // in a transfer the camera's line glides from the old rail to the new one (a jump to the new rail swung it round)
    const onRails = d => { const n = sampleRail(rail, s + d); if (R0.transfer < 0) return n; const o = sampleRail(railOf(R0.from), s + d), e = ease(R0.transfer);
      return { p: lerp3(o.p, n.p, e), up: norm3(lerp3(o.up, n.up, e)), T: norm3(lerp3(o.T, n.T, e)) }; };
    const back = onRails(-camD), ahead = onRails(3.0);
    const side = norm3(cross3(R0.T, [0, 0, 1]));
    let eyeT = add3(add3(back.p, mul3(back.up, camH + 0.5 * air)), mul3(side, 0.3 * camD));
    if (air > 0) eyeT = lerp3(eyeT, add3(sub3(pos, mul3(R0.T, camD)), mul3(up, camH + 0.3)), air);
    const zoom = R0.trick >= 0 ? dollyOf(R0.hang) : 0;
    eyeT = add3(pos, mul3(sub3(eyeT, pos), dollyScale(zoom)));
    const minD = minDistOf(camD, zoom, air), d = sub3(eyeT, pos), L = Math.hypot(...d);
    if (L < minD) eyeT = add3(pos, mul3(L > 1e-6 ? mul3(d, 1 / L) : mul3(R0.T, -1), minD));
    // how much of the arm the glass takes: an eye in the glass is brought toward the rider (pullOut)
    const raw = eyeT, Lr = Math.hypot(...sub3(raw, pos)), short = Lr > 1e-6 ? clamp01(1 - Math.hypot(...sub3(pullOut(raw, pos), pos)) / Lr) : 0;
    // the eye for a given shortening of the arm, and the lifted eyes at(k) that swing it up on the rider's side
    const build = sh => {
      // clear of every rail drawn: in a transfer the one it leaves too (a loop of it passed 0.3 from the lens, #591)
      let e0 = clearOf(add3(pos, mul3(sub3(raw, pos), 1 - sh)), pos, drawn, 0.5, seg);
      const d1 = sub3(e0, pos), L1 = Math.hypot(...d1), dir = mul3(d1, 1 / (L1 || 1));
      return { pos, at: k => k > 0 ? clearOf(add3(pos, holdOffset(mul3(norm3(add3(dir, mul3(up, k))), L1))), pos, drawn, 0.5, seg) : e0 };
    };
    const atT = lerp3(lerp3(add3(ahead.p, mul3(ahead.up, 0.1)), pos, 0.3), pos, sstep(0, 0.3, air));   // in the air it looks at the rider
    // the horizon stays near level; the rider leans, the camera hardly rolls. The lerp never reaches zero length: world up
    // weighs 0.75 against a unit up, so norm3 is safe
    const camUp = norm3(lerp3([0, 0, 1], up, 0.25));
    return { pos, up, zoom, short, build, atT, camUp };
  }
  // the least lift (to 0.01) at which the rider is in view, with 0.15 to spare: the lagged eye trails its target by up
  // to about 0.2, and with no room to spare a line that only grazed the glass was hidden behind it
  function needOf0(A) {
    const hid = k => blocked(A.at(k), A.pos, 0.3, 0.15);
    if (!hid(0)) return 0;
    let lo = 0, hi = 0.25; while (hi < 3 && hid(hi)) { lo = hi; hi += 0.25; }
    while (hi - lo > 0.01) { const m = (lo + hi) / 2; if (hid(m)) lo = m; else hi = m; }
    return hi;
  }
  function step({ t, beats, controls: ctl = {}, now = 0, kicks, beatWeight, energy, bpm = 120 }) {
    const tNow = Number.isFinite(t) ? t : now / 1000, b = Number.isFinite(beats) ? Math.max(0, beats) : 0;
    const dt = st.lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, tNow - st.lastT)); st.lastT = tNow;
    const dB = st.prevB === null ? 0 : b - st.prevB;
    const seek = st.prevB !== null && !(dB >= 0 && dB <= 2);
    const bars = b / 4, k = Math.floor(bars / SECTION);
    const val = (n, d) => (Number.isFinite(ctl[n]) ? ctl[n] : d);
    const gain = Math.max(0, Math.min(3, Number.isFinite(ctl.beatGain) ? ctl.beatGain : 1));
    const glide = glideOf(val('glide', 0.5)), camD = camDistOf(val('camera', 0.5)), camH = camHeightOf(val('camera', 0.5));
    const w = Number.isFinite(beatWeight) ? clamp01(beatWeight) : 1, E = energy || { kick: 0, level: 0 };
    if (seek || st.prevB === null) {   // a first frame, a slot switch or a seek: the rider and the camera are placed at once;
      // no transfer (the one it lands in is skipped), no swing, no old packets
      if (seek) {
        const last = st.log[st.log.length - 1];
        st.log = [{ bar: -Infinity, off: last.off, held: last.held }];
        st.asks = st.asks.filter(a => a <= bars && bars < a + TRICK_BARS);
      }
      st.packets = []; st.cam = null; st.look = null; st.upC = null; st.eyeAz = null; st.needSig = null;
      st.skip = -1; const tr = transferAt(bars); if (tr) st.skip = tr.bar0;
    }
    // the hold switch: on keeps the knot it is on; off lets the sections go on from it
    const held = entryAt(bars).held !== null;
    if (st.hold && !held) addEntry(bars, { off: 0, held: knotAt(bars) });
    if (!st.hold && held) { const kn = knotAt(bars); addEntry(bars, { off: offFor(kn, bars), held: null }); }
    const inTrick = bb => trickAt(bb, st.asks);
    for (const { slot, e } of st.pending.splice(0)) {
      if (slot === 1) {   // trick now: from the next bar (after a transfer); a section start inside it waits for the landing
        let a = Math.ceil(bars + 1e-6); if (transferAt(a)) a += TRANSFER_BARS;
        if (!inTrick(bars)) {
          st.asks.push(a);
          const s0 = Math.ceil(a / SECTION) * SECTION;
          if (s0 > a && s0 < a + TRICK_BARS) {   // keep this knot till the landing, then move on
            const kn = knotAt(a), nx = knotAt(s0), end = a + TRICK_BARS, e0 = entryAt(s0);
            addEntry(s0, { off: offFor(kn, s0), held: e0.held !== null ? kn : null });
            st.log.push({ bar: end, off: offFor(nx, end), held: e0.held !== null ? e0.held : null });
          }
        }
      } else if (slot === 2) {   // next knot: at the next bar, or at the landing of a trick in the air
        let a = Math.ceil(bars + 1e-6); const tk = inTrick(bars); if (tk) a = Math.max(a, tk.bar0 + TRICK_BARS);
        const nx = (knotAt(a) + 1) % KNOTS.length, e0 = entryAt(a);
        addEntry(a, e0.held !== null ? { off: 0, held: nx } : { off: offFor(nx, a), held: null });
      }
      if (e) { e.fired = true; e.firedAt = now; }
    }
    st.asks = st.asks.filter(a => bars < a + TRICK_BARS + SECTION);
    if (st.log.length > 8) st.log = [{ bar: -Infinity, off: st.log[st.log.length - 8].off, held: st.log[st.log.length - 8].held }, ...st.log.slice(-7)];

    const R0 = riderAt(b, glide), rail = R0.rail;
    // the badger's action for this 2-bar slot, chosen once (a seek chooses again); none where a trick or a transfer
    // touches its time
    if (!st.acts || seek || st.prevB === null) st.acts = new Map();
    const slot = Math.floor(b / ACT.SLOT);
    if (!st.acts.has(slot)) {
      const before = st.acts.get(slot - 1);
      let kind = actionOf(slot, st.seed, w < 0.5, before ? before.kind : null);
      const end = slot * ACT.SLOT + ACT.AT + (kind === 'wave' ? ACT.WAVE : ACT.SHAKE);   // the action's own time, inside its slot
      for (let x = slot * ACT.SLOT; kind !== 'none' && x <= end + 1e-9; x = Math.min(x + 0.5, x < end ? end : x + 1)) if (trickAt(x / 4, st.asks) || transferAt(x / 4)) kind = 'none';
      st.acts.set(slot, { kind, slot, side: unit(st.seed * 19 + 1, slot) < 0.5 ? 1 : -1 });
      for (const key of st.acts.keys()) if (key < slot - 1) st.acts.delete(key);
    }
    const act = st.acts.get(slot), tu = R0.transfer;
    const grip = Math.max(sstep(0, 0.2, R0.air), tu >= 0 ? sstep(0, 0.25, tu) * (1 - sstep(0.75, 1, tu)) : 0);
    const pose = badgerPose({ b, act, w, grip, seed: st.seed });

    // --- the kicks: the clock's hits as beat positions; with no beat, the music's own kicks
    const bps = (bpm || 120) / 60;
    let ks = Array.isArray(kicks) ? kicks.map(a => b - a * bps) : [];
    let amp = w;
    const ek = Number.isFinite(E.kick) ? E.kick : 0;
    if (w < 0.6 && ek > 0.35 && ek > st.ePrev + 0.08 && tNow - st.eAt > 0.22) { ks = [b]; amp = 1 - w; st.eAt = tNow; st.kicksFromEnergy++; }
    st.ePrev += (ek - st.ePrev) * (1 - Math.exp(-dt * 12));
    st.act += (clamp01(w + (1 - w) * (E.level || 0) * 1.6) - st.act) * (1 - Math.exp(-dt / 0.6));
    for (const kb of ks) {   // a packet of light leaves the rider and runs ahead along the rail
      st.kicks++;
      const a = amp * Math.min(2, gain);
      st.packets.unshift({ b0: kb, s0: R0.s, knot: R0.knot, amp: a * 0.6, speed: R0.rail.len / WAVE_BEATS, width: WAVE_W, life: WAVE_BEATS },
                         { b0: kb, s0: R0.s, knot: R0.knot, amp: a, speed: PACKET_SPEED, width: COMET_W, life: PACKET_LIFE });
      st.packets.length = Math.min(PACKETS, st.packets.length);
    }
    st.packets = st.packets.filter(p => b - p.b0 < p.life && p.knot === R0.knot);
    const packets = st.packets.map(p => { const age = Math.max(0, b - p.b0); return { s: p.s0 + age * p.speed, age, width: p.width, lead: p.width > COMET_W ? p.speed * WAVE_LEAD : 0, travel: age * p.speed, amp: p.amp * (p.width > COMET_W ? sstep(0, WAVE_LEAD, age) * (1 - sstep(0.75, 1, age / p.life)) : cometEnv(age)), base: p.amp }; });

    // --- the camera: low, close behind and a little to one side; smoothed in time (the same at 60 and 120 Hz); placed at
    // once after a seek. In a trick it follows the rider up, rolls with it, and dollies (the view narrows as it falls back)
    const A = aimAt(b, glide, camD, camH, R0), { pos, up, zoom, camUp } = A;
    // how far the glass shortens the arm and how far the camera swings up to see past it: pure functions of the beats,
    // the most any moment within LIFT_W beats needs, fading linearly with the distance in beats, from a fixed grid of
    // moments (the same at any frame rate). Taken frame by frame, both started and stopped in jumps of 2 to 4 units
    // (the far eye passing behind a section of the tube), which 60 and 120 Hz caught at different moments; this way the
    // camera starts moving before the glass would block it and settles after
    // everything the grid's values depend on: the ride (controls, knot log, asked tricks) and the transfer a seek skips
    const sig = `${glide},${camD},${JSON.stringify(st.log)},${st.asks.join()},${st.skip}`;
    if (st.needSig !== sig) { st.needSig = sig; st.need = new Map(); }
    const gridOf = j => {
      if (!st.need.has(j)) {
        const bb = j / LIFT_GRID; let v = { short: 0, need: 0 };
        if (bb >= 0) { const G = aimAt(bb, glide, camD, camH), need = needOf0(G.build(G.short));
          v = { short: G.short, need }; }
        if (st.need.size > 4096) st.need.clear();
        st.need.set(j, v);
      }
      return st.need.get(j);
    };
    const liftAt = bb => { let short = 0, lift = 0;
      for (let j = Math.ceil((bb - LIFT_W) * LIFT_GRID); j <= Math.floor((bb + LIFT_W) * LIFT_GRID); j++) {
        const v = gridOf(j), wgt = 1 - Math.abs(bb - j / LIFT_GRID) / LIFT_W;
        short = Math.max(short, v.short * wgt); lift = Math.max(lift, v.need * wgt);
      }
      return { short, lift }; };
    // the eye it wants before its heading and elevation are held: a pure function of the beats
    const rawEye = (bb, G = aimAt(bb, glide, camD, camH)) => { const l = liftAt(bb); return G.build(l.short).at(l.lift); };
    const { short, lift } = liftAt(b);
    // the eye's offset from the rider, its elevation held (holdPitch) and its heading round the rider turning at most
    // AZ_STEEP where held (TURN_MAX where level), its elevation changing at most EL_MAX: time-based, kept in st.eyeAz
    // and st.eyeEl
    let eyeT = A.build(short).at(lift);
    const eyeR = eyeT;
    { const o = sub3(eyeT, pos), L = Math.hypot(...o), hl = Math.hypot(o[0], o[1]);
      if (L > 1e-9 && hl > 1e-9) {
        const el = Math.asin(Math.max(-1, Math.min(1, o[2] / L))), az = Math.atan2(o[1], o[0]), w = sstep(PITCH_MAX - PITCH_SOFT, PITCH_MAX, Math.abs(el));
        let a = az, e2 = holdPitch(el);
        // stepped on a fixed 240 Hz grid, the raw heading and the hold's weight carried linearly across the frame, so
        // 60 and 120 Hz take the same steps (a clamp stepped per frame parted them by 6 deg)
        if (st.eyeAz != null && !seek) {
          const wrap = x => x - 2 * Math.PI * Math.round(x / (2 * Math.PI)), n = Math.max(1, Math.round(dt * AZ_GRID));
          const z0 = st.eyeAz + wrap(st.eyeAzRaw - st.eyeAz), z1 = z0 + wrap(az - z0), w0 = st.eyeAzW;
          const y0 = st.eyeElRaw, y1 = e2, ce = EL_MAX * (dt / n); let e = st.eyeEl;
          a = st.eyeAz;
          for (let i = 1; i <= n; i++) { const k = i / n, cap = lerp(TURN_MAX, AZ_STEEP, lerp(w0, w, k)) * (dt / n), d = wrap(lerp(z0, z1, k) - a); a += Math.max(-cap, Math.min(cap, d));
            e += Math.max(-ce, Math.min(ce, lerp(y0, y1, k) - e)); }
          e2 = e;
        }
        st.eyeAz = a; st.eyeAzRaw = az; st.eyeAzW = w; st.eyeEl = e2; st.eyeElRaw = holdPitch(el);
        eyeT = add3(pos, [Math.cos(a) * Math.cos(e2) * L, Math.sin(a) * Math.cos(e2) * L, Math.sin(e2) * L]);
      } }
    // the nozzle kept in view: the aim tips toward it, just enough, when it would lie more than FRAME_NOZZLE of the half
    // view from the centre (#601: the flame, the brightest thing, came in across the frame's lower edge at a take-off,
    // 16 px a frame, a window's rise of 0.33). On the targets, before the lag, so 60 and 120 Hz agree
    const atT = keepFlame(eyeT, A.atT, R0, FRAME_NOZZLE * fovOf(zoom) * Math.PI / 360);
    // the lag, exact for a target that moves in a straight line between frames (x' = (y - x)/τ solved over dt): plain
    // lerp toward this frame's target lagged a fast target by a frame's worth, so 60 and 120 Hz parted in a trick
    const follow = (x, y0, y1, tau, h = dt) => { const e = Math.exp(-h / tau), g = h > 0 ? tau / h * (1 - e) : 1;
      return add3(add3(y1, mul3(sub3(x, y0), e)), mul3(sub3(y1, y0), -g)); };
    // a jump in the eye's target inside a frame (the glass taking the arm, or giving it back: 3.8 units at camera 1,
    // bar 25.09) is no straight line, and each rate smeared it over its own frame: the lags parted by 0.16, still 0.035
    // a tenth of a bar on, and the clearance's cut of the drawn eye fell a frame apart (review 3). Its moment found by
    // halving the frame on the pure target, the lag runs to it, the target jumps, and the lag runs on from there
    let eyeL = null;
    if (st.cam && st.cam.eyeR && st.prevB !== null && b > st.prevB && dist3(eyeR, st.cam.eyeR) > JUMP_LOOK) {
      let lo = st.prevB, hi = b, rLo = st.cam.eyeR, rHi = eyeR;
      for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2, rm = rawEye(m); if (dist3(rm, rLo) > dist3(rHi, rm)) { hi = m; rHi = rm; } else { lo = m; rLo = rm; } }
      if (dist3(rHi, rLo) > JUMP_MIN) {
        const h0 = dt * ((lo + hi) / 2 - st.prevB) / (b - st.prevB);
        const yA = add3(st.cam.eyeT, sub3(rLo, st.cam.eyeR)), yB = add3(eyeT, sub3(rHi, eyeR));
        eyeL = follow(follow(st.cam.eye, st.cam.eyeT, yA, 0.13, h0), yB, eyeT, 0.13, dt - h0);
      }
    }
    if (!st.cam) st.cam = { eye: eyeT, at: atT, up: camUp, eyeT, atT, upT: camUp, eyeR };
    else st.cam = { eye: eyeL || follow(st.cam.eye, st.cam.eyeT, eyeT, 0.13), at: follow(st.cam.at, st.cam.atT, atT, 0.11),
      up: norm3(follow(st.cam.up, st.cam.upT, camUp, 0.33)), eyeT, atT, upT: camUp, eyeR };
    // the lag can cut a corner toward the rider or into the glass: the eye drawn is pushed back out, as a copy that is
    // never kept, so it cannot feed back into the lag
    let eye = st.cam.eye;
    { const minD = minDistOf(camD, zoom, R0.air), d = sub3(eye, pos), L = Math.hypot(...d); if (L < minD && L > 1e-6) eye = add3(pos, mul3(d, minD / L)); }
    // its elevation about the rider held (the lag can steepen it past the targets' hold), then last, clear of the glass,
    // of every rail drawn (review 3: after the lift and the limits the eye came 0.30 from a rail) and of the rider's
    // length: the hard rules, never kept
    eye = clearOf(add3(pos, holdOffset(sub3(eye, pos))), pos, R0.transfer >= 0 ? [rail, railOf(R0.from)] : [rail], 0.5, riderSeg(R0));
    // the aim drawn: its lag capped (capAim) and the flame kept in view, as a copy (st.cam.at keeps its exact lag); the
    // rider first: at the knob's close end (0.42 behind) the badger, the nozzle and the plume's tip don't all fit, and
    // framing the tip took the badger out of the view
    const half = FRAME_NOZZLE * fovOf(zoom) * Math.PI / 360;
    const atD = capAim(eye, keepFlame(eye, capAim(eye, st.cam.at, pos, AIM_ANG), R0, half), pos, half);
    // and the look's own pitch held (holdOffset on the direction): the clearance and the flame's framing come after the
    // eye's hold, and at the knob's close end they steepened the look to 88 deg, the horizon turning over
    const f = norm3(holdOffset(norm3(sub3(atD, eye))));
    if (!st.look) st.look = f;
    else st.look = panTilt(st.look, f, TURN_MAX * dt);
    // the up (ROLL_MAX): last frame's up carried onto this look, then turned about it toward the reference (the lagged
    // camUp off the look), at most ROLL_MAX * dt. Where the reference lies along the look it has no direction, and the up
    // is only carried
    const refL = sub3(st.cam.up, mul3(st.look, dot3(st.cam.up, st.look))), rl = Math.hypot(...refL);
    let cu = st.upC ? carry(st.upC, st.prevLook, st.look) : (rl > 1e-6 ? mul3(refL, 1 / rl) : null);
    if (!cu) cu = norm3(sub3([0, 0, 1], mul3(st.look, dot3([0, 0, 1], st.look))));
    cu = norm3(sub3(cu, mul3(st.look, dot3(cu, st.look))));
    if (rl > 1e-6) { const r = mul3(refL, 1 / rl), th = Math.acos(Math.max(-1, Math.min(1, dot3(cu, r)))), cap = ROLL_MAX * dt;
      cu = th > cap ? norm3(spin(cu, st.look, (dot3(cross3(cu, r), st.look) >= 0 ? 1 : -1) * cap)) : r; }
    st.upC = cu; st.prevLook = st.look;
    if (R0.roll) cu = norm3(add3(mul3(cu, Math.cos(R0.roll)), mul3(cross3(st.look, cu), Math.sin(R0.roll))));

    // --- the trail (effect 1, the long exposure): the rider's own path over the last TRAIL_BEATS, worked out from the
    // beats, never kept frame by frame
    const trail = [];
    for (let i = 0; i < TRAIL_N; i++) { const bb = b - TRAIL_BEATS * i / (TRAIL_N - 1), x = bb < 0 ? R0 : riderAt(bb, glide); trail.push({ p: nozzleOf(x), lift: x.lift }); }
    st.prevB = b;
    return {
      t: tNow, beats: b, bars, knot: R0.knot, rail, rider: R0, cam: { eye, look: st.look, up: cu, fov: fovOf(zoom), zoom }, badgerAct: act, pose, packets, trail, act: st.act, w, gain,
      metrics: { knot: KNOTS[R0.knot].join(','), section: k, sb: bars - k * SECTION, trick: R0.trick >= 0, transfer: R0.transfer >= 0, hang: R0.hang, zoom, hold: st.hold,
        action: pose.kind, kicks: st.kicks, kicksFromEnergy: st.kicksFromEnergy, w, act: st.act, beat: { g: gain } },
    };
  }

  return { get log() { return st.log; }, reset, press, step, railOf, riderAt, knotAt, transferAt, setHold(v) { st.hold = !!v; }, get seed() { return st.seed; }, get hold() { return st.hold; }, get asks() { return st.asks.slice(); } };
}

// the city below (19's, from 17): the points of y^2 = x^3 - 25x mod p, a new good prime each bar
export const CITY_A = -25;
export const PRIMES = (() => { const n = 128, s = new Uint8Array(n), o = []; for (let i = 2; i < n; i++) { if (s[i]) continue; o.push(i); for (let j = i * i; j < n; j += i) s[j] = 1; } return o; })()
  .filter(p => p >= 23 && p <= 97 && (4 * CITY_A ** 3) % p !== 0);
export function cityCells(bar) {
  const p = PRIMES[((Math.floor(bar) % PRIMES.length) + PRIMES.length) % PRIMES.length];
  const roots = Array.from({ length: p }, () => []); for (let y = 0; y < p; y++) roots[(y * y) % p].push(y);
  const am = ((CITY_A % p) + p) % p, out = [];
  for (let x = 0; x < p; x++) for (const y of roots[((x * x % p) * x % p + am * x % p) % p]) out.push(x, y);
  return { p, cells: out };
}
