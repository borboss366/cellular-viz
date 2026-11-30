// 13 Flow Lab as a set scene (the user, 29 Nov: kh, ink and vortex into the test set): the beat gain, the no-beat mix,
// the knobs, the seeded hits and the GL object tracker, apart from the page so node can test them; and (#366 hand-over)
// the GPU budget's band, the page's __qa.perf log and the display's kick per recipe. The fluid maths (the solver
// passes, their constants and order) stay in 13-flow-lab.html, unchanged.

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

// ---------------------------------------------------------------- the GPU budget (#366 hand-over, the user's (a))
// The box gates a scene at GPU p95 ≤ 7 ms and p99 ≤ 9 ms at 2560×1440 (two scenes share a frame in the show). Every
// 30 frames the page's own timer (an EMA of whole frames) moves the pressure iterations: +STEP below RAISE_BELOW ms,
// ×BACK above BACK_OFF_ABOVE ms, never under FLOOR or over CEIL. One SOR iteration costs ~0.17 ms per step on the box's
// 780M (qa/13-flow-lab/checks/2026-10-25-1604: kh 16 → 120 iterations, 8.3 → 44 ms at 2 steps a frame), the rest of a
// one-step frame ~3.5 ms (2026-10-25-1957: kh 46 iterations 11.3 ms). So STEP 6 is ~1 ms, under the band's 1.5 ms
// width (no hunting), and CEIL 32 is a one-step frame of ~9 ms (3.5 + 32 × 0.17): the p99 bar even if the EMA lags.
// FLOOR 16 is the old floor (the projection's least, QA box). Without a timer: min(slider, 40), as before.
export const GPU_BAND = { RAISE_BELOW: 5, BACK_OFF_ABOVE: 6.5, STEP: 6, BACK: 0.8, FLOOR: 16, CEIL: 32 };
export function tuneStep(iters, ms, B = GPU_BAND) {
  if (!Number.isFinite(ms)) return iters;
  if (ms < B.RAISE_BELOW) return Math.min(B.CEIL, iters + B.STEP);
  if (ms > B.BACK_OFF_ABOVE) return Math.max(B.FLOOR, Math.floor(iters * B.BACK));
  return iters;
}

// ---------------------------------------------------------------- __qa.perf (#366 hand-over)
// [{ module, method, gpuMs }]: gpuMs gets one number per timed frame, append only. The box notes gpuMs.length when it
// starts measuring and reads gpuMs.slice(thatLength) 60 s later, so a value, once at index i, must stay at index i.
// A plain array can't be bounded that way (dropping old values shifts every index). So gpuMs is a view: its length
// and indices count every value ever pushed, and only the newest values are kept. Past CAP kept values it drops all
// but the newest KEEP; their indices stay (base moves up), reading an older index gives undefined. KEEP 20 000 is
// > 60 s at up to 330 timed frames a second (one per frame at most), so whatever lies after an index the box took
// less than 60 s ago is never touched; with CAP 100 000 the first cut comes after ~28 min at 60 fps, never inside
// a box run (a fresh load, 2 min warm-up + 60 s). Array.isArray(gpuMs) is true; length, [i], slice, spread work.
export const PERF_LOG = { CAP: 100000, KEEP: 20000 };
export function perfLog(module, method, cap = PERF_LOG.CAP, keep = PERF_LOG.KEEP) {
  const kept = [];
  let base = 0;
  const index = k => (typeof k === 'string' && /^(0|[1-9]\d*)$/.test(k) ? +k : -1);
  const gpuMs = new Proxy(kept, {
    get(t, k) {
      if (k === 'length') return base + t.length;
      const i = index(k);
      return i < 0 ? Reflect.get(t, k) : i >= base ? t[i - base] : undefined;
    },
    has(t, k) { const i = index(k); return i < 0 ? Reflect.has(t, k) : i >= base && i - base < t.length; },
    set() { return false; },              // append only, through push() below
    deleteProperty() { return false; },
  });
  return {
    perf: [{ module, method, gpuMs }],
    push(ms) {
      kept.push(ms);
      if (kept.length > cap) { const drop = kept.length - keep; kept.splice(0, drop); base += drop; }
    },
    get base() { return base; },
  };
}

// ---------------------------------------------------------------- the display's kick, per recipe
// The display curve's gain is 1.4 + 0.4·uKick over the whole frame. A recipe may scale the kick it gets with
// `displayKick` (kh: 0.5, its flash, see the page's kh preset); a recipe without it gets exactly uKick (×1), so
// every other look is as before bit for bit. In a morph, the layers' weighted mean.
export function displayKickOf(layers) {
  if (!layers.some(([R]) => R && R.displayKick !== undefined)) return 1;
  return layers.reduce((s, [R, w]) => s + w * (R && Number.isFinite(R.displayKick) ? R.displayKick : 1), 0);
}
