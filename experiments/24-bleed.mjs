// 24 Paint Pour, paint that bleeds on a shaking surface (docs/done/CELLULAR_VIZ_BRIEF_PAINT_POUR_BLEED.md): the maths the
// scene runs on the CPU every frame, apart from drawing so node can test it. Display only: none of it touches an op's
// fields, the op log or the float64 trace (24-marble.mjs), so the area and topology truths never see it.
//
// Agitation: one number a drop carries, 0 when it goes live. Each frame it grows by
//   knob × (KICK_RATE × shake(t) × falloff(distance to the pour point) + AGE_RATE) × dt,
// capped at 1, and that number is the drop's bleed: the width its edge mixes over is bleed × BLEED_PX. shake(t) is the
// kick's envelope × the beat gain's capped term, so with the beat knob down only age bleeds the paint.
// The shake itself (per kick, around the pour point): a zero-mean wobble of the traced point (SHAKE_DISP) and a standing
// ripple in the height field (SHAKE_RIPPLE), both × shakeWave(age) and a Gaussian falloff of SHAKE_FALL.
// Colour: two paints mix in Oklab (Björn Ottosson's), so a blend never greys out as it does in RGB.

export const BLEED = {
  KNOB: 4,                    // knob 4 is free in the set (the slot renumbers it for slot B)
  KICK_RATE: 0.045,           // agitation a second at the pour point at the kick's envelope peak (x 0.15 s a kick: +0.0068)
  AGE_RATE: 0.005,            // agitation a second everywhere (0.16 over a 16-bar section at 120 bpm)
  FALL: 0.3,                  // the kicks' agitation falloff, screen heights (exp(-(d / FALL)^2))
  KICK_TAU: 0.15,             // the kick envelope the agitation integrates (the scene's own, exp(-age / 0.15))
  BLEED_PX: 30,               // the mixing width at bleed 1, px at 1440p (11 px at the 540p capture)
  BAKE_BLUR: 1.25,            // texels of blur a bake adds to the old base at knob 1 (it accumulates bake on bake)
  SHAKE_CAP: 1.5,             // the beat gain's cap on the shake: min(g, 1.5); g 0: still, g 1: the default
  SHAKE_T: 0.22,              // seconds: one shake per kick, over in a fifth of a second
  SHAKE_CYCLES: 3,            // cycles of the wobble within SHAKE_T
  SHAKE_DISP: 0.004,          // the wobble's peak, screen heights (5.8 px at 1440p, 2.2 px at 540p)
  SHAKE_DISP_WAVE: 0.06,      // the wobble's wavelength in space, screen heights
  SHAKE_RIPPLE: 0.3,          // the ripple's peak slope (the scene's ripples clamp at 0.5)
  SHAKE_RIPPLE_WAVE: 0.022,   // the ripple's wavelength, screen heights (12 px at 540p: above the 2 px shimmer floor)
  SHAKE_FALL: 0.2,            // the shake's falloff from the pour point, screen heights
  ONSET_HI: 0.5, ONSET_LO: 0.3,   // no-beat mode: an energy kick starts above HI after being under LO
};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const fin = (x, d = 0) => (Number.isFinite(x) ? x : d);

// the beat gain's term for the shake: min(g, SHAKE_CAP), g clamped to 0-3 as the scene's other terms
export const shakeGain = g => Math.min(BLEED.SHAKE_CAP, clamp(fin(g, 1), 0, 3));

// the shake over time (age in seconds since the kick): d/dt [W(t) sin(wt)] / w, W(t) = (t/T)(1 - t/T)^3 (0 at both
// ends). Its integral over [0, T] is [W sin(wt) / w] from 0 to T = 0 exactly, so the paint ends where it was; it
// starts at 0 (no step) and is 0 after T. Scaled so its peak is 1.
const W_OMEGA = 2 * Math.PI * BLEED.SHAKE_CYCLES / BLEED.SHAKE_T;
function waveRaw(t) {
  const T = BLEED.SHAKE_T, s = t / T, W = s * (1 - s) ** 3, dW = ((1 - s) ** 3 - 3 * s * (1 - s) ** 2) / T;
  return dW * Math.sin(W_OMEGA * t) / W_OMEGA + W * Math.cos(W_OMEGA * t);
}
const WAVE_PEAK = (() => { let m = 0; for (let i = 0; i <= 4000; i++) m = Math.max(m, Math.abs(waveRaw(BLEED.SHAKE_T * i / 4000))); return m; })();
export const shakeWave = ageS => (ageS > 0 && ageS < BLEED.SHAKE_T ? waveRaw(ageS) / WAVE_PEAK : 0);
// the kick envelope the agitation follows (the scene's exp(-age / 0.15)), 0 before the kick
export const kickEnv = ageS => (ageS >= 0 && Number.isFinite(ageS) ? Math.exp(-ageS / BLEED.KICK_TAU) : 0);

// the falloff of the kicks' agitation with a drop's distance from the pour point (screen heights)
export const falloff = d => (Number.isFinite(d) ? Math.exp(-((Math.max(0, d) / BLEED.FALL) ** 2)) : 0);
// a drop's distance from the pour point: from the point to its disk (0 inside), in screen heights
export const dropDistance = (cx, cy, r, px, py, zoom = 1) => Math.max(0, Math.hypot(cx - px, cy - py) - Math.max(0, r)) / Math.max(1e-9, zoom);

// one frame of a drop's agitation: never decreases, never over 1, 0 at knob 0 (today's scene)
// knob 0-1 (the bleed knob), shake: this frame's kick envelope × the shake gain (0 with no kick or g 0), d: its distance
export function agitate(a, { dt, knob, shake, d }) {
  const k = clamp(fin(knob), 0, 1), s = Math.max(0, fin(shake)), step = Math.max(0, fin(dt));
  const add = k * (BLEED.KICK_RATE * s * falloff(d) + BLEED.AGE_RATE) * step;
  return Math.min(1, Math.max(fin(a), fin(a) + add));
}
// the mixing width in px at frame height fh
export const bleedPx = (bleed, fh) => clamp(fin(bleed), 0, 1) * BLEED.BLEED_PX * fh / 1440;
// the blur one bake adds (texels) at the knob
export const bakeBlur = knob => BLEED.BAKE_BLUR * clamp(fin(knob), 0, 1);

// no-beat mode: an energy kick's onset (hysteresis), the state { on, t } updated in place; true on an onset
export function energyOnset(stt, kick, tS) {
  const k = fin(kick);
  if (!stt.on && k > BLEED.ONSET_HI) { stt.on = true; stt.t = tS; return true; }
  if (stt.on && k < BLEED.ONSET_LO) stt.on = false;
  return false;
}

// ---------------------------------------------------------------- Oklab (linear sRGB in, the shader's mirror)
const cbrt = x => Math.sign(x) * Math.abs(x) ** (1 / 3);
export function oklab([r, g, b]) {
  const l = cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
export function linearOf([L, A, B]) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.2914855480 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
}
// two paints (linear RGB) mixed t of the way in Oklab, back to linear RGB (clamped to 0-1 as the shader does)
export function mixPaint(a, b, t) {
  const A = oklab(a), B = oklab(b), k = clamp(fin(t), 0, 1);
  return linearOf(A.map((x, i) => x + (B[i] - x) * k)).map(v => clamp(v, 0, 1));
}
// the mixing weight across a boundary dpx px away, with this boundary's width (px): 1/2 on the boundary, 0 at w
export const mixWeight = (dpx, w) => (w > 0 ? 0.5 * (1 - smoothstep(0, w, Math.abs(dpx))) : 0);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// the GLSL of the same mix (the shader's copy of oklab / linearOf above)
export const GLSL_OKLAB = `
vec3 toOklab(vec3 c) {
  vec3 lms = vec3(dot(c, vec3(0.4122214708, 0.5363325363, 0.0514459929)), dot(c, vec3(0.2119034982, 0.6806995451, 0.1073969566)), dot(c, vec3(0.0883024619, 0.2817188376, 0.6299787005)));
  lms = sign(lms) * pow(abs(lms), vec3(1.0 / 3.0));
  return vec3(dot(lms, vec3(0.2104542553, 0.7936177850, -0.0040720468)), dot(lms, vec3(1.9779984951, -2.4285922050, 0.4505937099)), dot(lms, vec3(0.0259040371, 0.7827717662, -0.8086757660)));
}
vec3 fromOklab(vec3 c) {
  vec3 lms = vec3(dot(c, vec3(1.0, 0.3963377774, 0.2158037573)), dot(c, vec3(1.0, -0.1055613458, -0.0638541728)), dot(c, vec3(1.0, -0.0894841775, -1.2914855480)));
  lms = lms * lms * lms;
  return vec3(dot(lms, vec3(4.0767416621, -3.3077115913, 0.2309699292)), dot(lms, vec3(-1.2684380046, 2.6097574011, -0.3413193965)), dot(lms, vec3(-0.0041960863, -0.7034186147, 1.7076147010)));
}
`;

// the shader's bleed code sits between these markers; stripBleed(src) is the source with every marked span removed,
// which is main's shader byte for byte (the scene compiles it under ?qaBleedOff=1, the proof's "bleed code off")
export const MARK_OPEN = '/*bleed{*/', MARK_CLOSE = '/*}bleed*/';
export function stripBleed(src) {
  let out = '', i = 0;
  for (;;) {
    const a = src.indexOf(MARK_OPEN, i);
    if (a < 0) return out + src.slice(i);
    const b = src.indexOf(MARK_CLOSE, a);
    if (b < 0) throw new Error('stripBleed: an open bleed mark with no close');
    out += src.slice(i, a); i = b + MARK_CLOSE.length;
  }
}
