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

const clamp01 = x => Math.max(0, Math.min(1, x));
const lerp = (a, b, k) => a + (b - a) * k;
export const sstep = (a, b, x) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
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
// a point kept at least m from every part of the rail (in a trick the camera flies past other loops of the knot;
// a rail closer than that fills the lens with a wide bright tube)
export function awayFromRail(P, rail, m = 0.5) {
  let best = Infinity, bi = 0;
  for (let i = 0; i < rail.N; i += 4) { const q = rail.pts[i], d = (q[0] - P[0]) ** 2 + (q[1] - P[1]) ** 2 + (q[2] - P[2]) ** 2; if (d < best) { best = d; bi = i; } }
  for (let i = bi - 4; i <= bi + 4; i++) { const q = rail.pts[(i + rail.N) % rail.N], d = (q[0] - P[0]) ** 2 + (q[1] - P[1]) ** 2 + (q[2] - P[2]) ** 2; if (d < best) { best = d; bi = (i + rail.N) % rail.N; } }
  const q = rail.pts[bi], d = sub3(P, q), l = Math.sqrt(best);
  return l >= m ? P : add3(q, mul3(l > 1e-6 ? mul3(d, 1 / l) : rail.up[bi], m));
}
// the solid tube's distance (the drawn torus is a little thinner than r, under the rail) and the test whether a straight
// line from a to b passes through it: the camera's view of the rider, and the lens streaks of hidden beads
export const TUBE_R = r - 0.12;
export const torusSdf = q => Math.hypot(Math.hypot(q[0], q[1]) - R, q[2]) - TUBE_R;
export function blocked(a, b, end = 0.18) {
  const d = sub3(b, a), L = Math.hypot(...d), u = mul3(d, 1 / (L || 1));
  for (let t = 0.05, i = 0; i < 48 && t < L - end; i++) { const sd = torusSdf(add3(a, mul3(u, t))); if (sd < 0.005) return true; t += Math.max(0.02, sd); }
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
// how far the camera falls back so the rider keeps its size as the view narrows
export const dollyScale = z => Math.tan(FOV * Math.PI / 360) / Math.tan(fovOf(z) * Math.PI / 360);
const ease = u => u * u * (3 - 2 * u);
export const TURN_MAX = 90 * Math.PI / 180;   // rad/s: the fastest the camera's look turns (43's rule for the box's rise gate)
const turn = (a, c, k) => { const th = Math.acos(Math.max(-1, Math.min(1, dot3(a, c)))); if (th < 1e-4 || k <= 0) return a; const s = Math.sin(th); return s < 1e-4 ? (k < 0.5 ? a : c) : norm3(add3(mul3(a, Math.sin((1 - k) * th) / s), mul3(c, Math.sin(k * th) / s))); };

// ---------------------------------------------------------------- the stepper: one per scene, fed each frame
export function createStepper() {
  let st;
  // the knot log: from each entry's bar on, section k shows knot (k + off), or the held knot. 'next knot', the hold switch
  // and a trick across a section start add entries; the past keeps its own, so the trail never jumps to another rail
  function reset(seed = st ? st.seed : 1, { keep = false } = {}) {
    const hold = keep && st.hold, last = keep ? st.log[st.log.length - 1] : { off: 0, held: null };
    st = { seed: Math.max(1, Math.round(+seed) || 1), prevB: null, lastT: null, hold, log: [{ bar: -Infinity, off: last.off, held: last.held }],
      skip: -1, asks: [], packets: [], cam: null, look: null, lift: null, kicks: 0, kicksFromEnergy: 0, ePrev: 0, eAt: -1e9, act: 0, pending: [] };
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
      roll = 2 * Math.PI * ease(clamp01((hang - 0.3) / 0.4));
    }
    return { pos, up, T: base.T, s, rail, knot: kn, air, roll, lift: air * (tk ? 1.6 : 1), transfer: tr ? tr.u : -1, from: tr ? tr.from : -1, trick: tk ? tk.u : -1, hang, bw };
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
      st.packets = []; st.cam = null; st.look = null; st.lift = null;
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
    const packets = st.packets.map(p => { const age = Math.max(0, b - p.b0); return { s: p.s0 + age * p.speed, age, width: p.width, amp: p.amp * (p.width > COMET_W ? sstep(0, 0.1, age) * (1 - sstep(0.75, 1, age / p.life)) : Math.exp(-age / 1.1) * sstep(0, 0.08, age)) }; });

    // --- the camera: low, close behind and a little to one side; smoothed in time (the same at 60 and 120 Hz); placed at
    // once after a seek. In a trick it follows the rider up, rolls with it, and dollies (the view narrows as it falls back)
    const { pos, up, air } = R0, s = R0.s;
    // in a transfer the camera's line glides from the old rail to the new one (a jump to the new rail swung it round)
    const onRails = d => { const n = sampleRail(rail, s + d); if (R0.transfer < 0) return n; const o = sampleRail(railOf(R0.from), s + d), e = ease(R0.transfer);
      return { p: lerp3(o.p, n.p, e), up: norm3(lerp3(o.up, n.up, e)), T: norm3(lerp3(o.T, n.T, e)) }; };
    const back = onRails(-camD), ahead = onRails(3.0);
    const side = norm3(cross3(R0.T, [0, 0, 1]));
    let eyeT = add3(add3(back.p, mul3(back.up, camH + 0.5 * air)), mul3(side, 0.3 * camD));
    if (air > 0) eyeT = lerp3(eyeT, add3(sub3(pos, mul3(R0.T, camD)), mul3(up, camH + 0.3)), air);
    const zoom = R0.trick >= 0 ? dollyOf(R0.hang) : 0;
    eyeT = add3(pos, mul3(sub3(eyeT, pos), dollyScale(zoom)));
    const atT = lerp3(lerp3(add3(ahead.p, mul3(ahead.up, 0.1)), pos, 0.3), pos, sstep(0, 0.3, air));   // in the air it looks at the rider
    const camUp = norm3(lerp3([0, 0, 1], up, 0.25));   // the horizon stays near level; the rider leans, the camera hardly rolls
    if (!st.cam) st.cam = { eye: eyeT, at: atT, up: camUp };
    else {
      const ke = 1 - Math.exp(-dt / 0.13), ka = 1 - Math.exp(-dt / 0.11), ku = 1 - Math.exp(-dt / 0.33);
      st.cam = { eye: lerp3(st.cam.eye, eyeT, ke), at: lerp3(st.cam.at, atT, ka), up: norm3(lerp3(st.cam.up, camUp, ku)) };
    }
    { // never closer to the rider than this: in a fast transfer hop at the knob's close end it passed 0.2 from the lens
      const d = sub3(st.cam.eye, pos), L = Math.hypot(...d), minD = 0.3 + 0.4 * camD;
      if (L < minD) st.cam.eye = add3(pos, mul3(L > 1e-6 ? mul3(d, 1 / L) : mul3(R0.T, -1), minD));
    }
    st.cam.eye = awayFromRail(outOfTube(st.cam.eye), rail);
    // the rider in view: a camera whose line to the rider passes through the glass rises on the rider's side until it sees
    // it. How far is found each frame and followed smoothly (switched on and off frame by frame, it shook the view)
    { const d = sub3(st.cam.eye, pos), L = Math.hypot(...d), dir = mul3(d, 1 / (L || 1)), at = k => outOfTube(add3(pos, mul3(norm3(add3(dir, mul3(up, k))), L)));
      let need = 0; while (need < 3 && blocked(at(need), pos, 0.3)) need += 0.1;
      st.lift = st.lift === null ? need : st.lift + (need - st.lift) * (1 - Math.exp(-dt / (need > st.lift ? 0.2 : 0.6)));
      if (st.lift > 1e-3) st.cam.eye = at(st.lift); }
    const f = norm3(sub3(st.cam.at, st.cam.eye));
    if (!st.look) st.look = f;
    else { const th = Math.acos(Math.max(-1, Math.min(1, dot3(st.look, f)))), cap = TURN_MAX * dt; st.look = th > cap ? turn(st.look, f, cap / th) : f; }
    let cu = norm3(sub3(st.cam.up, mul3(st.look, dot3(st.cam.up, st.look))));
    if (R0.roll) cu = norm3(add3(mul3(cu, Math.cos(R0.roll)), mul3(cross3(st.look, cu), Math.sin(R0.roll))));

    // --- the trail (effect 1, the long exposure): the rider's own path over the last TRAIL_BEATS, worked out from the
    // beats, never kept frame by frame
    const trail = [];
    for (let i = 0; i < TRAIL_N; i++) { const bb = b - TRAIL_BEATS * i / (TRAIL_N - 1), x = bb < 0 ? R0 : riderAt(bb, glide); trail.push({ p: x.pos, lift: x.lift }); }
    st.prevB = b;
    return {
      t: tNow, beats: b, bars, knot: R0.knot, rail, rider: R0, cam: { eye: st.cam.eye, look: st.look, up: cu, fov: fovOf(zoom), zoom }, packets, trail, act: st.act, w, gain,
      metrics: { knot: KNOTS[R0.knot].join(','), section: k, sb: bars - k * SECTION, trick: R0.trick >= 0, transfer: R0.transfer >= 0, hang: R0.hang, zoom, hold: st.hold,
        kicks: st.kicks, kicksFromEnergy: st.kicksFromEnergy, w, act: st.act, beat: { g: gain } },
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
