// 13 Flow Lab as a set scene (the user, 29 Nov: kh, ink and vortex into the test set): the beat gain, the no-beat mix,
// the knobs, the seeded hits and the GL object tracker, apart from the page so node can test them. The fluid maths
// (the solver passes, their constants and order) stay in 13-flow-lab.html, unchanged.

// ---------------------------------------------------------------- the beat gain
// g = clock.beatGain(?beatKnob) (1 untouched, 0 knob down, 3 top: clock.js BEAT_GAIN_MAX) or ?beatGain. It multiplies
// only the recipe's beat terms, each with its own cap on the coefficient: the kick's dye pulse (sources ×(1 + 2.5·p),
// heat ×(1 + 4·p)), the display's kick (the curve's gain 1.4 + 0.4·k and the rims) and hat glint, kh's interface nudge,
// the snare's vorticity burst, ink's splat push and curl's speed pulse. Not the dye a splat drops (the ink itself, as
// Paint Pour keeps its drops), the sources' steady rate, or vortex's wake lock (the Strouhal phase, fluid maths).
// At g 1 every term is today's number bit for bit (min(cap, 1) = 1, and x·1 = x).
export const BEAT = { G_MAX: 3, PULSE_CAP: 2, KICK_CAP: 2, HAT_CAP: 3, NUDGE_CAP: 2, CURL_CAP: 2, SPLAT_CAP: 2, SPEED_CAP: 2 };
const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const clamp01 = x => clampN(Number.isFinite(x) ? x : 0, 0, 1);
const clampG = g => clampN(g, 0, BEAT.G_MAX);
export function beatGainOf(clock, n, fixed) {   // fixed (?beatGain, a number) wins, else clock.beatGain(n), else 1
  if (fixed !== null && fixed !== undefined && fixed !== '' && Number.isFinite(+fixed)) return clampG(+fixed);
  if (!clock || typeof clock.beatGain !== 'function') return 1;
  let g = null; try { g = clock.beatGain(n); } catch (e) { g = null; }
  return g === null || g === undefined || !Number.isFinite(+g) ? 1 : clampG(+g);
}
// the coefficient of each term at gain g (multiplied into today's expression where the term is used)
export function beatTerms(g) {
  const gg = Number.isFinite(g) ? clampG(g) : 1;
  return { g: gg, pulse: Math.min(BEAT.PULSE_CAP, gg), kick: Math.min(BEAT.KICK_CAP, gg), hat: Math.min(BEAT.HAT_CAP, gg),
    nudge: Math.min(BEAT.NUDGE_CAP, gg), curl: Math.min(BEAT.CURL_CAP, gg), splat: Math.min(BEAT.SPLAT_CAP, gg), speed: Math.min(BEAT.SPEED_CAP, gg) };
}

// ---------------------------------------------------------------- no-beat mode
// audio-in's beat weight w (1 a confident clock, 0 below confidence 0.4 or the shared clock not locked, a smoothstep
// over one bar between). The clock's hits act at amplitude w and the music's own onsets (energy.kick for the kick's
// action, energy.bands.mid for the snare's) at 1 - w; the display's kick and hat envelopes mix the same way. Before
// Play, with no forced confidence, the page's own stand-in pattern keeps w 1, as the page was ("alive before Play").
export function weightOf(w, playing, forced) {
  if (!playing && (forced === null || forced === undefined)) return 1;
  return clamp01(w);
}
// a display envelope: the clock's at w, the energy's at 1 - w; at w 1 exactly the clock's (x + 0 = x)
export const envMix = (w, clockEnv, energyEnv) => w * (Number.isFinite(clockEnv) ? clockEnv : 0) + (1 - w) * (Number.isFinite(energyEnv) ? energyEnv : 0);
// an onset on an energy envelope crossing ON upwards, at most one per GAP_S (28 Aurora's energyOnset)
export const ONSET = { ON: 0.45, GAP_S: 0.2 };
export const onsetCreate = () => ({ prev: 0, lastAt: -1e9, fired: 0 });
export function onset(R, level, t) {
  const k = Number.isFinite(level) ? level : 0, on = k > ONSET.ON && R.prev <= ONSET.ON && t - R.lastAt >= ONSET.GAP_S;
  R.prev = k;
  if (on) { R.lastAt = t; R.fired++; }
  return on;
}

// ---------------------------------------------------------------- the knobs
// Knob 1 is the beat gain. Up to three more, each an existing slider of the recipe over the range 🎲 already draws from
// (RAND in the page, the lab's "safe ranges"), linear from the knob's bottom to its top. Until a knob moves (the
// pick-up: a knob left where the last scene had it does nothing) the recipe's own value stays, so the scene is as today.
// kh: vorticity and dye fade (no third: its bands, U and nudge are not sliders). ink: vorticity, dye fade and curl
// wind. vortex: dye fade (the street's trail) and vorticity on a narrower range (1 to 12: the street keeps its rows).
export const KNOB_DEFAULTS = { curlKnob: 2, fadeKnob: 3, windKnob: 4 };
export const KNOBS = {
  kh: [{ name: 'curlKnob', param: 'curl', lo: 1, hi: 25 }, { name: 'fadeKnob', param: 'dissipation', lo: 0.05, hi: 0.6 }],
  ink: [{ name: 'curlKnob', param: 'curl', lo: 1, hi: 25 }, { name: 'fadeKnob', param: 'dissipation', lo: 0.05, hi: 0.6 }, { name: 'windKnob', param: 'wind', lo: 0, hi: 80 }],
  vortex: [{ name: 'fadeKnob', param: 'dissipation', lo: 0.05, hi: 0.6 }, { name: 'curlKnob', param: 'curl', lo: 1, hi: 12 }],
};
// ?curlKnob=N etc. (1-8; the slot renumbers for slot B), else the default
export function knobNumbers(get) {
  const out = {};
  for (const [k, d] of Object.entries(KNOB_DEFAULTS)) { const n = parseInt(get(k), 10); out[k] = n >= 1 && n <= 8 ? n : d; }
  return out;
}
export const knobValue = (spec, v) => spec.lo + (spec.hi - spec.lo) * clamp01(v);
// the pick-up (29 Neon Tunnel's, on clock.knob(n)): the first value seen is the knob as the last scene left it; the
// knob takes over once it moves by more than PICK_EPS. null until then.
export const PICK_EPS = 0.02;
export const pickupCreate = () => ({ first: {}, live: {} });
export function pickup(p, n, v) {
  if (v === null || v === undefined || !Number.isFinite(+v)) return null;
  const x = clamp01(+v);
  if (p.live[n]) return x;
  if (!(n in p.first)) { p.first[n] = x; return null; }
  if (Math.abs(x - p.first[n]) > PICK_EPS) { p.live[n] = true; return x; }
  return null;
}
// the recipe's params with the moved knobs applied (a copy; the recipe itself is not changed). fake: QA's stand-in
// knob values by knob name (0..1, or null), which win over the controller.
export function applyKnobs(params, recipe, clock, picks, numbers, fake = {}) {
  const specs = KNOBS[recipe] || [], out = { ...params }, state = [];
  for (const s of specs) {
    const n = numbers[s.name];
    let raw = null; try { raw = clock && typeof clock.knob === 'function' ? clock.knob(n) : null; } catch (e) { raw = null; }
    const f = fake[s.name], v = f !== null && f !== undefined && Number.isFinite(+f) ? clamp01(+f) : pickup(picks, n, raw);
    if (v !== null) out[s.param] = knobValue(s, v);
    state.push({ name: s.name, knob: n, param: s.param, lo: s.lo, hi: s.hi, recipe: params[s.param], value: out[s.param], live: v !== null });
  }
  return { params: out, knobs: state };
}

// ---------------------------------------------------------------- seeded hits
// The hits' random numbers (kh's nudge wave, ink's splat places, angles and colours) were Math.random. Now each hit has
// its own stream, from the recipe's seed, the lane and the hit's quarter-beat, so a still can be reproduced. The same
// uniform numbers in [0, 1), so the same look.
const LANE_ID = { kick: 1, snare: 2, hat: 3, ekick: 4, esnare: 5 };
export function rngAt(seed, lane, q) {
  let h = Math.imul((Math.round(+seed) || 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((LANE_ID[lane] || 7), 0xc2b2ae35) ^ Math.imul((Math.round(+q) || 0) + 0x27d4eb2f, 0x165667b1);
  return () => {   // mulberry32
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- the GL objects
// Every object the page makes goes through the context's own create*; trackGL wraps those (and delete*) on the context
// itself, so dispose() can free whatever is still alive, whichever pass or reallocation made it.
const KINDS = ['Texture', 'Framebuffer', 'Program', 'Shader', 'Buffer', 'VertexArray', 'Query', 'Renderbuffer'];
export function trackGL(gl) {
  const live = new Map(), made = {}, freed = {};
  for (const k of KINDS) {
    const create = gl['create' + k], del = gl['delete' + k];
    if (typeof create !== 'function' || typeof del !== 'function') continue;
    made[k] = freed[k] = 0;
    gl['create' + k] = (...a) => { const o = create.apply(gl, a); if (o) { live.set(o, k); made[k]++; } return o; };
    gl['delete' + k] = o => { if (o && live.has(o)) { live.delete(o); freed[k]++; } return del.call(gl, o); };
  }
  return {
    get live() { return live.size; },
    counts() { return { made: { ...made }, freed: { ...freed }, live: live.size }; },
    disposeAll() {
      for (const [o, k] of [...live]) { try { gl['delete' + k](o); } catch (e) { live.delete(o); } }
      return live.size;
    },
  };
}
