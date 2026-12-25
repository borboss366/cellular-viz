// 13 Flow Lab as a set scene (the user, 29 Nov: kh, ink and vortex into the test set): the beat gain, the no-beat mix,
// the knobs, the seeded hits and the GL object tracker, apart from the page so node can test them; and (#366 hand-over)
// the GPU budget's band and the page's __qa.perf log. The fluid maths (the solver
// passes, their constants and order) stay in 13-flow-lab.html, unchanged.

// ---------------------------------------------------------------- the beat gain
// g = clock.beatGain(?beatKnob) (1 untouched, 0 knob down, 3 top: clock.js BEAT_GAIN_MAX) or ?beatGain. It multiplies
// only the recipe's beat terms, each with its own cap on the coefficient: the kick's dye pulse (sources ×(1 + 2.5·p),
// heat ×(1 + 4·p)), the display's kick (the obstacles' rims; since 25 Dec not the curve or a hat glint, which lifted
// the whole frame: the hat term is still worked out and reported in __qa.beat, nothing draws it), kh's interface nudge,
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
// Since stage 6 (#526) the knobs are Flow Lab's declared CONTROLS (13-flow-lab-controls.mjs says what each does; the
// old per-recipe table of curlKnob, fadeKnob and windKnob is gone: those options are now the controls curl, fade and
// wind's own *Knob options). What stays here is the pick-up a controller's knob goes through on an old line (no ?map).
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
// ---------------------------------------------------------------- seeded hits
// The hits' random numbers (kh's nudge wave, ink's splat places, angles and colours) were Math.random. Now each hit has
// its own stream, from the recipe's seed, the lane and the hit's quarter-beat, so a still can be reproduced. The same
// uniform numbers in [0, 1), so the same look.
const LANE_ID = { kick: 1, snare: 2, hat: 3, ekick: 4, esnare: 5, button: 6 };   // button: the splat button (stage 6)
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

// ---------------------------------------------------------------- the sim clock's rate
// sim-seconds per real second. The plain recipes run at BPM/120; a Strouhal inflow (vortex) at BPM/120/fNat, so its
// natural shedding fNat (per sim-second) lands on the beat, and at 1/kU of that with wind's inflow kU times as strong,
// so it still sheds on the beat. The scene's clock (13-flow-lab.mjs) and the hitch's measures use this one.
export const simRate = (bpm, fNat, kU, strouhal) => (strouhal ? 1 / fNat / kU : 1) * bpm / 120;

// ---------------------------------------------------------------- the steps of a frame (the hitch, #523)
// The sim clock owes each frame its time x its rate (BPM/120; vortex / fNat / wind's kU). Whole fixed steps of dtSim
// made the frames beat against the steps: at 60 Hz a frame froze (0 steps) or jumped (2) 60 x |rate - round(rate)|
// times a second, vortex 10 a second at 120 BPM. So a frame pays what it owes in n = round(owed / dtSim) equal steps:
//   - a full frame (60 Hz or slower: `full`, dt >= FULL_DT) that owes anything takes at least one step, however small
//     (vortex at wind 1 and 100 BPM owes 0.49 of one; #578's review). A short frame (a 120 Hz display) carries what is
//     under half a step to the next frame;
//   - a step within SNAP of dtSim is dtSim exactly, so 120 BPM at exactly 1000/60 ms runs the numbers it always ran;
//   - h x P (the speed control) never passes MAX_H x dtSim, today's largest step (P 2) and the range the ends run
//     covers. Owing more than that by over SLACK, the frame takes another step, up to maxSteps; by less, it takes the
//     largest steps and carries the excess: at P 2 a real frame (Chrome's rAF: 16.6-16.8 ms) a hair over 1000/60 would
//     otherwise take two steps, twice the GPU's work on half the frames (#578's review). Past maxSteps the rest is
//     dropped, as before.
// Returns { n, h, acc (carried), dropped } in sim-seconds; the scene steps n times by h x P.
export const STEPS = { SNAP: 1e-9, MAX_H: 2, SLACK: 0.02, FULL_DT: 1 / 90 };
export function stepPlan(acc, owed, dtSim, P, maxSteps, full = false, S = STEPS) {
  const a = acc + owed, hMax = S.MAX_H * dtSim / P;
  const past = h => h > hMax * (1 + S.SNAP), farPast = h => h > hMax * (1 + S.SLACK);
  let n = Math.min(maxSteps, Math.round(a / dtSim));
  if (full && a > 0) n = Math.max(n, 1);
  if (n < 1) return { n: 0, h: 0, acc: a, dropped: 0 };
  while (n < maxSteps && farPast(a / n)) n++;
  if (!past(a / n)) return { n, h: Math.abs(a / n - dtSim) <= S.SNAP * dtSim ? dtSim : a / n, acc: 0, dropped: 0 };
  // the largest steps: the excess carried when within the slack, dropped past maxSteps' worth
  return farPast(a / n) ? { n, h: hMax, acc: 0, dropped: a - n * hMax } : { n, h: hMax, acc: a - n * hMax, dropped: 0 };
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

// ---------------------------------------------------------------- the long-run log (?qaLog=N, QA only)
// The user's audition (1 Dec): vortex fades to almost dark after some minutes, ink turns dirty, kh goes almost white.
// None of it shows in a 12 s run, so with ?qaLog=N (seconds, 1-60) the page notes every N s of real time what the
// frame and the fields look like, and __qa.qaLogStats(key) sums a key up over the run. Off by default: nothing is made,
// read or drawn without it. The frame is the display pass drawn again into a small RGBA8 target (QALOG.W x QALOG.H,
// its pixel centres a grid over the frame), the dye a small float copy, the velocity the whole sim grid.
// TREND_S: the trend is fitted from 2 minutes on: ink peaks at 50-70 s and settles (before and after its fix alike,
// viz-435-2), which is the start, not a drift
export const QALOG = { W: 320, H: 180, MAX: 720, FIRST_S: 60, LAST_S: 120, TREND_S: 120, SAT_LIT: 0.1, GREY_S: 0.35 };
export function qaLogEvery(v) { const n = parseFloat(v); return Number.isFinite(n) && n >= 1 && n <= 60 ? n : 0; }
// a frame read back as RGBA8: mean luminance (Rec. 709 weights on the 8-bit values, 0..1, as the box's lum rows), the
// mean saturation (max - min) / max of the lit pixels (max > SAT_LIT), the lit share, the share at L > 0.9
export function frameStats(px) {
  let lum = 0, n = 0, sat = 0, lit = 0, hi = 0;
  for (let i = 0; i + 3 < px.length; i += 4) {
    const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255, l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    lum += l; n++;
    if (mx > QALOG.SAT_LIT) { sat += (mx - mn) / mx; lit++; }
    if (l > 0.9) hi++;
  }
  return { lum: n ? lum / n : 0, sat: lit ? sat / lit : 0, lit: n ? lit / n : 0, hi: n ? hi / n : 0 };
}
// the dye (RGBA floats, amounts): mean of r + g + b, its largest, and the share of the amount whose colour is grey (a
// mix: saturation of the amounts under GREY_S; the palettes' own colours are 0.6 to 0.8)
export function dyeStats(px) {
  let sum = 0, max = 0, grey = 0, n = 0;
  for (let i = 0; i + 3 < px.length; i += 4) {
    const r = Math.max(0, px[i]), g = Math.max(0, px[i + 1]), b = Math.max(0, px[i + 2]), s = r + g + b, mx = Math.max(r, g, b);
    sum += s; n++; if (s > max) max = s;
    if (mx > 1e-6 && (mx - Math.min(r, g, b)) / mx < QALOG.GREY_S) grey += s;
  }
  return { dye: n ? sum / n : 0, dyeMax: max, grey: sum > 0 ? grey / sum : 0 };
}
// the velocity (RGBA floats on the w x h sim grid, cells per sim-second): the mean speed, and in a box (uv: x0, x1, y0,
// y1) the RMS of the sideways velocity v (a shedding wake swings v; a steady one has none). box null: wake null.
export function velStats(px, w, h, box) {
  let sp = 0, n = 0, v2 = 0, m = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = (j * w + i) * 4, u = px[k], v = px[k + 1];
    sp += Math.hypot(u, v); n++;
    if (box) { const x = (i + 0.5) / w, y = (j + 0.5) / h; if (x >= box[0] && x <= box[1] && y >= box[2] && y <= box[3]) { v2 += v * v; m++; } }
  }
  return { speed: n ? sp / n : 0, wake: box && m ? Math.sqrt(v2 / m) : null };
}
// a key over the log: min, max, the means over the first FIRST_S s and the last LAST_S s, drift (last / first - 1),
// and trend: the least-squares slope after the first TREND_S s, as a share of the mean per 10 minutes. null when the
// log has fewer than 3 entries of the key.
export function seriesStats(log, key = 'lum') {
  const pts = (log || []).filter(e => e && Number.isFinite(e[key]) && Number.isFinite(e.t)).map(e => [e.t, e[key]]);
  if (pts.length < 3) return null;
  const vs = pts.map(p => p[1]), T = pts[pts.length - 1][0];
  const mean = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
  const first = mean(pts.filter(p => p[0] <= pts[0][0] + QALOG.FIRST_S).map(p => p[1]));
  const last = mean(pts.filter(p => p[0] >= T - QALOG.LAST_S).map(p => p[1]));
  const after = pts.filter(p => p[0] > pts[0][0] + QALOG.TREND_S);
  let trend = null;
  if (after.length >= 3) {
    const mt = mean(after.map(p => p[0])), mv = mean(after.map(p => p[1]));
    let sxy = 0, sxx = 0; for (const [t, v] of after) { sxy += (t - mt) * (v - mv); sxx += (t - mt) * (t - mt); }
    trend = sxx > 0 && Math.abs(mv) > 1e-9 ? (sxy / sxx) * 600 / mv : 0;
  }
  const r = x => (x === null ? null : +x.toFixed(4));
  return { n: pts.length, min: r(Math.min(...vs)), max: r(Math.max(...vs)), first: r(first), last: r(last),
    drift: first ? r(last / first - 1) : null, floor: first ? r(Math.min(...vs) / first) : null, trend: r(trend) };
}
// the key as one line of numbers (3 decimals, a space between), for the report
export const seriesLine = (log, key = 'lum') => (log || []).map(e => (e && Number.isFinite(e[key]) ? e[key].toFixed(3) : '-')).join(' ');

// ---------------------------------------------------------------- vortex's base flow (the user's audition, 1 Dec)
// "After some minutes the base flow fades to almost dark; flow made by clicks stays fine." On the box (viz-434-1/-2)
// the base flow is near-black from the first second and stays so: mean L ~0.005, 1.5 % of pixels lit, with the street
// shedding all along (wake RMS ~100 cells/s). The inflow (219 cells/s) sweeps the sources' dye out in ~2 s, so the
// street carries little; a stroke's dye is what lit the frame, and it fades. Frame mean L, lit share and dye all scale
// with the sources' rate (x1 0.0056 / x2 0.0087 / x4 0.0145): SRC_GAIN is vortex's srcGain, its steady sources' dye
// x SRC_GAIN. The display (exposure, curve, kick) is unchanged.
export const VORTEX = { SRC_GAIN: 10 };

// ---------------------------------------------------------------- ink's clean colour (the user's audition, 1 Dec)
// "When all colours have mixed it looks dirty. Old dye should fade faster so new colour stays clean." Mixed dye is
// grey: the saturation (max - min) / max of its amounts drops from the palette's 0.64-0.82 (ink) to ~0.15 when its
// colours cancel. The dye pass fades at dissipation x (1 + mixFade x w), w = 1 - smoothstep(S0, S1, sat): a full
// extra fade below S0, none above S1. INK is ink's mixFade: at the fade knob's default (dissipation 0.12) a clean
// colour fades in ~8 s as before and a grey mix in ~1.4 s. mixFade 0 (every other recipe, or ?mixFade=0): as before.
// KH is kh's (the user, 2 Dec: "goes almost white after some minutes"): its orange #ffb14a and blue #4a7dff are
// complements, saturation 0.71 each, and their even mix is (1.29, 1.18, 1.29), saturation 0.09: white under the
// display curve. With dissipation 0.05 (~20 s) and closed walls the mix builds up for minutes. At KH the mix fades
// 13 x as fast (~1.5 s), the layers' own colours as before. viz-437-2 at 5: mean L 0.92 -> 0.60, the grey share
// 0.96 -> 0.2-0.48 (creeping up), peaks to 0.65; 12 takes more of the mix that sets that level.
export const MIX = { S0: 0.25, S1: 0.5, INK: 5, KH: 12 };
export function mixFadeRate(dissipation, mixFade, rgb) {   // the JS twin of the pass's fade, for the tests
  const [r, g, b] = rgb.map(x => Math.max(0, x)), mx = Math.max(r, g, b), sat = mx > 1e-5 ? (mx - Math.min(r, g, b)) / mx : 1;
  const t = Math.max(0, Math.min(1, (sat - MIX.S0) / (MIX.S1 - MIX.S0))), w = 1 - t * t * (3 - 2 * t);
  return dissipation * (1 + Math.max(0, mixFade) * w);
}
