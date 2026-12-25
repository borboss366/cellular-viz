// 45 · Zeta Canyon, the maths (no GL): ζ on the critical line in double precision, its zeros, the flight that puts a zero on
// every downbeat, the drift of the camera and the hue on the flight's own bars, and the bounded ring glow.
// The CPU zeta is 11-riemann-show.html's (Borwein's η with 160 terms, θ from a complex log Γ), copied, not imported: that
// page is closed to changes.
export const clamp01 = x => Math.max(0, Math.min(1, x));
export const lerp = (a, b, u) => a + (b - a) * u;

// the terrain is baked for 0 ≤ t ≤ T_BAKE: the camera sees ~66 ahead of the last zero it flies to (t ≈ 101.3)
export const T_BAKE = 170, DT = 0.02, NB_CPU = 160, NB_GPU = 160;
export const LOOP_ZEROS = 30;
const LN2 = Math.log(2), SQRT2 = Math.SQRT2;

export function borweinCoeffs(n) {   // c_k = (d_k − d_n)/d_n
  const d = new Float64Array(n + 1);
  let term = 1 / n, sum = term;
  d[0] = n * sum;
  for (let i = 1; i <= n; i++) { term *= 4 * (n + i - 1) * (n - i + 1) / ((2 * i) * (2 * i - 1)); sum += term; d[i] = n * sum; }
  const c = new Float64Array(n);
  for (let k = 0; k < n; k++) c[k] = (d[k] - d[n]) / d[n];
  return c;
}
const C_CPU = borweinCoeffs(NB_CPU), W_CPU = new Float64Array(NB_CPU), L_CPU = new Float64Array(NB_CPU);
for (let k = 0; k < NB_CPU; k++) { L_CPU[k] = Math.log(k + 1); W_CPU[k] = (k % 2 ? -1 : 1) * C_CPU[k] * Math.exp(-0.5 * L_CPU[k]); }
export function zetaHalf(t) {
  let er = 0, ei = 0;
  for (let k = 0; k < NB_CPU; k++) { const a = t * L_CPU[k]; er += W_CPU[k] * Math.cos(a); ei -= W_CPU[k] * Math.sin(a); }
  er = -er; ei = -ei;
  const dr = 1 - SQRT2 * Math.cos(t * LN2), di = SQRT2 * Math.sin(t * LN2), q = dr * dr + di * di;
  return [(er * dr + ei * di) / q, (ei * dr - er * di) / q];
}
const LG = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
function lnGammaIm(zr, zi) {
  zr -= 1;
  let xr = LG[0], xi = 0;
  for (let k = 1; k < 9; k++) { const dr = zr + k, q = dr * dr + zi * zi; xr += LG[k] * dr / q; xi -= LG[k] * zi / q; }
  const tr = zr + 7.5, ti = zi, ltr = 0.5 * Math.log(tr * tr + ti * ti), lti = Math.atan2(ti, tr), ar = zr + 0.5, ai = zi;
  return ar * lti + ai * ltr - ti + Math.atan2(xi, xr);
}
export const theta = t => lnGammaIm(1.25, t / 2) - Math.atan2(t / 2, 0.25) - t / 2 * Math.log(Math.PI);
export const hardyZ = t => { const z = zetaHalf(t), th = theta(t); return Math.cos(th) * z[0] - Math.sin(th) * z[1]; };

// the zeros 10 < t ≤ T_BAKE, by a sign change of Z on a DT grid, then bisection
export function findZeros(tMax = T_BAKE) {
  const n = Math.round(tMax / DT), out = [];
  let prev = hardyZ(10);
  for (let i = Math.round(10 / DT) + 1; i <= n; i++) {
    const f = hardyZ(i * DT);
    if (Math.sign(f) !== Math.sign(prev)) {
      let lo = (i - 1) * DT, hi = i * DT, flo = prev;
      for (let k = 0; k < 50; k++) { const m = (lo + hi) / 2, fm = hardyZ(m); if (Math.sign(fm) === Math.sign(flo)) { lo = m; flo = fm; } else hi = m; }
      out.push((lo + hi) / 2);
    }
    prev = f;
  }
  return out;
}

// The flight. The scene keeps its own zero count k. In normal play it steps by one at each zero event the clock crosses:
// every downbeat, and at flight's top end every half bar too (beat 3 in 4/4). The place between two events comes from
// the clock, so a zero is under the camera exactly on its event. A clock jump (a slot switch, a seek: more than one bar,
// or backwards) keeps k and takes only the new place, so the camera never jumps along the valley by more than one gap.
// The flight's own bars (fb) move with the clock in play and stand still across a jump, so the sway, the roll and the
// hue that run on them never jump either; the last arrival moves with a jump too, so the pits' flash neither flares nor
// cuts off (fix 5: a slot switch has no jump and no swing). While held, fb goes on with the clock (the drift goes on).
// After a jump fb is off the clock's bars (mod 4, the hue turn's period), so the 4-bar hue turn would sit off the
// downbeats: in the play after it fb catches up at most half its normal speed faster or slower (FB_CATCH), and is back
// on the bars within 4 bars. fb moves one per bar at every flight (9966a53's k + u moved two per bar at two zeros a bar:
// the hue turned every 2 bars there; here it turns every 4, as the look's section line says).
// Hold: the segment under way still arrives at its zero, then the camera stays there (k does not step) until a segment
// starts after the release. After LOOP_ZEROS zeros the flight starts again from the first; the veil (fog closing to the
// sky and the camera rising) covers the whole segment before the restart and the whole segment after it (#592's box
// run: over half a segment its reopening brightened a 10-degree window ~0.09 in 100 ms, and a kick on that slope went
// past the rise row's 0.25; over the whole segment the slope is half that, the same picture before and after it).
// The flight knob: 0 … 0.5 glide (the camera eases into each zero and rests there) … linear (the old page);
// 0.5 … 0.75 linear, one zero a bar; 0.75 … 1 two zeros a bar. A change of rate waits for the next downbeat.
export const VEIL = { SEG: 1, RISE: 2.5 };
export const FLIGHT = { TWO_AT: 0.75, FLASH_S: 0.333, FLASH_IN_S: 0.08 };
export const rateOf = speed => (Number.isFinite(speed) && speed >= FLIGHT.TWO_AT ? 2 : 1);
const smoother = u => u * u * u * (u * (6 * u - 15) + 10);
export function easeOf(speed, u) {
  const a = clamp01((Number.isFinite(speed) ? speed : 0.5) / 0.5);
  return lerp(smoother(u), u, a);
}
export function flightCreate() { return { k: 0, prevBars: null, rate: 1, moving: true, held: false, sinceWrap: 1, lastArrival: -1e9, fb: 0, fbErr: 0, stalls: 0, jumps: 0, events: 0, loops: 0 }; }
// the next zero event after bars b at rate r (bars)
const nextEvent = (b, r) => (r === 2 ? Math.floor(b * 2 + 1e-9) / 2 + 0.5 : Math.floor(b + 1e-9) + 1);
export const FB_CATCH = 0.5;
// A forward step within a bar is play, but one longer than any frame of normal play (a stall, a tab coming back) would
// swing the roll in one frame: the roll's largest normal step is its steepest slope (ROLL.AMP · π · (ROLL.BASE + the
// kick's cap)) over the longest normal frame step, the clock's top tempo (300 bpm) at 30 fps; a step past it is a
// stall: the drift treats it as a jump (it stands still, then catches up), the flight still counts the zeros it crossed.
export const ROLL = { AMP: 0.08, BASE: 0.3 };
export const NORMAL_STEP_BARS = 300 / 60 / 4 / 30;
export const rollSlope = () => ROLL.AMP * Math.PI * (ROLL.BASE + BEAT.KICK_CAP);
export const rollFrameCap = () => rollSlope() * NORMAL_STEP_BARS;
let STALL_BARS = NORMAL_STEP_BARS;   // = rollFrameCap() / rollSlope(), the step at which the roll's change reaches its cap
const wrap4 = x => (((x % 4) + 6) % 4) - 2;   // into [-2, 2): the shorter way round the 4-bar circle
export function flightStep(f, bars, zeros, { speed = 0.5, held = false } = {}) {
  const n = Math.min(LOOP_ZEROS, zeros.length - 1);
  f.held = !!held;
  if (f.prevBars === null) { f.rate = rateOf(speed); f.k = Math.floor(bars * f.rate + 1e-9); f.fb = bars; }   // start where the clock is, as the old page did
  else {
    const d = bars - f.prevBars;
    if (d >= 0 && d <= 1) {
      if (d > STALL_BARS) { f.stalls++; f.fbErr = wrap4(f.fbErr + d); }   // a stall: the zeros it crossed still arrive (no step back), the drift stands still and catches up
      else { const corr = Math.max(-FB_CATCH * d, Math.min(FB_CATCH * d, f.fbErr)); f.fb += d + corr; f.fbErr -= corr; }
      for (let e = nextEvent(f.prevBars, f.rate); e <= bars + 1e-9; e = nextEvent(e, f.rate)) {
        f.events++;
        if (f.moving) { f.k++; f.lastArrival = e; f.sinceWrap = f.k % n === 0 ? 0 : f.sinceWrap + 1; if (f.k % n === 0) f.loops++; }
        else f.sinceWrap++;
        f.moving = !f.held;
        if (Math.abs(e - Math.round(e)) < 1e-9) f.rate = rateOf(speed);   // a new rate on a downbeat only
      }
    } else { f.jumps++; f.lastArrival += d; f.fbErr = wrap4(f.fbErr + d); }   // the time since the last zero carries over; fb stands still and catches up
  }
  f.prevBars = bars;
  const r = f.rate, segStart = r === 2 ? Math.floor(bars * 2 + 1e-9) / 2 : Math.floor(bars + 1e-9);
  const u = clamp01((bars - segStart) * r), i = ((f.k % n) + n) % n;
  const tc = f.moving ? zeros[i] + easeOf(speed, u) * (zeros[i + 1] - zeros[i]) : zeros[i];
  const toEnd = f.moving && i === n - 1 ? 1 - u : Infinity, fromStart = i === 0 && f.sinceWrap === 0 ? u : Infinity;
  const e = Math.min(toEnd, fromStart) / VEIL.SEG;
  const veil = e < 1 ? 0.5 + 0.5 * Math.cos(Math.PI * e) : 0;
  return { tc, k: i, u, veil, rate: r, moving: f.moving, flight: f.fb, sinceArrival: bars - f.lastArrival };
}

// The ring glow, bounded: the old page's glow is the ring sum (up to ~5 where crests of several pits meet) × (0.55 +
// 1.4·kick) × 1.45, unbounded; the hills went white. Here a sum up to 1 (one ring) is kept as it was and a sum above it
// is squashed toward RING.MAX (the shader's crest term; this is its copy for the tests), and the final pass rolls the
// brightest channel off keeping the hue.
export const RING = { MAX: 1.6 };
export const ringBounded = rp => (rp <= 1 ? rp : 1 + (RING.MAX - 1) * (1 - Math.exp(-(rp - 1) / (RING.MAX - 1))));

// seeded camera shake on clock time: a smooth value noise of beats, no Math.random
const hash1 = n => { let x = Math.imul(n | 0, 0x27d4eb2d) ^ 0x9e3779b9; x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b); x ^= x >>> 13; return (x >>> 0) / 4294967296; };
export function shakeOf(beats, seed, lane) {
  const x = beats * 8, i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f);
  return lerp(hash1(i * 7 + seed * 131 + lane * 17), hash1((i + 1) * 7 + seed * 131 + lane * 17), s) - 0.5;
}

// beat strength (the host's beat value, clock.beatGain): only into the beat terms, each with its own cap; g 1 is the old page
export const BEAT = { G_MAX: 3, KICK_CAP: 2, SNARE_CAP: 2, HAT_CAP: 1 };
export function beatLanes(g, w, lead, energyKick) {
  const gg = Number.isFinite(g) ? Math.max(0, Math.min(BEAT.G_MAX, g)) : 1, ww = Number.isFinite(w) ? clamp01(w) : 1, L = lead || {};
  const v = x => (Number.isFinite(x) ? Math.max(0, x) : 0);
  return { g: gg,
    kick: Math.min(BEAT.KICK_CAP, gg * (ww * v(L.kick) + (1 - ww) * clamp01(v(energyKick)))),
    snare: Math.min(BEAT.SNARE_CAP, gg * ww * v(L.snare)),
    hat: Math.min(BEAT.HAT_CAP, Math.min(1, gg) * ww * v(L.hat)) };
}
// the ranges (0..1, 0.5 = the old page)
export const ringLift = v => 0.32 * 2 * (Number.isFinite(v) ? clamp01(v) : 0.5);
export const colourTurn = v => 0.25 * 2 * (Number.isFinite(v) ? clamp01(v) : 0.5);   // of the hue circle every 4 bars
// camera height: 2.4 (low, between the ridges; 1.6 put the camera into the ridge: strip, 24 Dec) … 3.2 … 6.4 (from above)
export const camHeight = v => { const x = Number.isFinite(v) ? clamp01(v) : 0.5; return x < 0.5 ? lerp(2.4, 3.2, x * 2) : lerp(3.2, 6.4, x * 2 - 1); };
// the drift on the flight's own bars: the sway, the roll (× (0.3 + kick) in the scene) and the hue turn, the old page's
export const driftOf = (fb, colourTurnV) => ({ sway: 0.5 * Math.sin(fb * 0.4), roll: ROLL.AMP * Math.sin(fb * Math.PI),
  pad: (0.5 - 0.5 * Math.cos(fb / 4 * Math.PI * 2)) * colourTurn(colourTurnV) });
// the pits' flash after a zero's arrival: up over FLASH_IN_S (it started at full: with the kick, the frame's window mean
// rose by more than 0.25 in 100 ms on the downbeat, the box's light row), down over FLASH_S; 0 before it (never a negative time)
export function zeroFlash(sinceArrivalBars, bpb, bpm) {
  if (!(sinceArrivalBars >= 0)) return 0;
  const sec = sinceArrivalBars * bpb * 60 / (bpm > 0 ? bpm : 120);
  return Math.min(1, sec / FLIGHT.FLASH_IN_S) * Math.max(0, 1 - sec / FLIGHT.FLASH_S);
}
// the kick's place against the beats (#592's box run, the user's word of 25 Dec: timing only, no dimming). The box's
// drop hook moves the picture's clock to a bar line and leaves the metronome, and so the kick lane, where it was; after
// it the kick fell a fraction of a beat off the downbeat, and its light stacked onto the downbeat flash or a ring growing
// in within 100 ms (the rise row, up to 0.32). The ring births and the downbeat flash start from the kick at or after
// the beat (the user, 25 Dec; from the nearest kick, which can come before the beat, the rise still failed at 0.26).
// Each kick onset (the lane read LEAD_S ahead: up through ON from under OFF; the hit is the middle of the frame it came
// up in, plus the lead) gives off, the beats from the beat to the hit (0 … 1; a hit within DEAD before a beat is on it),
// held until the next onset. Within DEAD of the beat (a show, one clock: the frame's own quantum) it is 0, and the
// picture is as it was.
export const KICK_ALIGN = { ON: 0.5, OFF: 0.3, DEAD: 0.05, LEAD_S: 0.040 };
export const kickAlignCreate = () => ({ prev: 0, prevB: null, off: 0, onsets: 0 });
export function kickAlignStep(a, beats, leadKick, bpm) {
  const v = Number.isFinite(leadKick) ? leadKick : 0, b = Number.isFinite(beats) ? beats : 0, step = a.prevB === null ? NaN : b - a.prevB;
  if (v >= KICK_ALIGN.ON && a.prev < KICK_ALIGN.OFF && step > 0 && step < 0.5) {
    const hit = b - 0.5 * step + KICK_ALIGN.LEAD_S * (bpm > 0 ? bpm : 120) / 60, d0 = hit - Math.floor(hit), d = d0 > 1 - KICK_ALIGN.DEAD ? d0 - 1 : d0;
    a.off = Math.abs(d) <= KICK_ALIGN.DEAD ? 0 : d; a.onsets++;
  }
  a.prev = v; a.prevB = b;
  return a.off;
}
// the flash's time from the kick at its arrival (bars): off > 0, the kick after the downbeat, it starts that much
// later; off < 0, the kick before it, it starts that much before the next arrival (while the flight is under way)
export function flashSince(sinceArrivalBars, offBeats, bpb, moving, rate) {
  const o = (Number.isFinite(offBeats) ? offBeats : 0) / (bpb > 0 ? bpb : 4);
  if (o === 0) return sinceArrivalBars;
  const s = sinceArrivalBars - o;
  if (o < 0 && moving) { const next = sinceArrivalBars - 1 / (rate > 0 ? rate : 1) - o; if (next >= 0) return next; }
  return s;
}
STALL_BARS = rollFrameCap() / rollSlope();
export const stallBars = () => STALL_BARS;
