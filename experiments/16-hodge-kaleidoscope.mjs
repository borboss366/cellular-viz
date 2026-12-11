// 16b · Hodge Kaleidoscope: the scene, lifted out of 16-hodge-kaleidoscope.html (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md,
// "Stage 2, made concrete", tier 3, step 1). The spec, the truths, the controls and the QA hooks were in that page's
// header (the page was deleted in stage 2's clean-up, 11 Dec; git show 66f5b9b:experiments/16-hodge-kaleidoscope.html).
// This file is the page's inline script, moved and not changed: the numbers, the shape clock, no-beat mode, the bands,
// the three programs and the draw, the numbers overlay, in the order the page had them. The page keeps its HTML, its
// controls, its keys, its URL options, the clock and audio-in, the frame loop and window.__qa; it creates them as
// before and hands this scene what the draw used to read from the page's globals:
//   init(gl, { width, height, overlay, hud, win, audioSrc })   the programs (as the page compiled them), the numbers
//                       canvas (a 2D canvas), the HUD element, the window (draw() writes its rows into win.__qa) and ?audio=
//   resize(w, h)        the drawing buffer's size (the page's canvas after its resize())
//   frame({ now, clock, audio, clockStart })   one draw: the rAF time, the shared clock, audio-in, the time ▶ Play was pressed
//   press(i) / release(i)   trigger 1 = next shape on the next beat (the page's T, Z and button); release does nothing
//   reset()             ▶ Play restarted the clock: the turn's phase starts on the beat again
//   dispose()           frees the GL objects (the page never calls it)
//   qa                  params (the page's controls write it), the logs, the QA hooks the page's __qa lists
// 16-dive.js stays a classic script on the page: this module reads its window.Dive. The port: the module imports it
// for its side effect too (UMD: it sets globalThis.Dive), so scene.html?s=16-hodge-kaleidoscope has it; the page keeps
// its <script src>. At the end: HOST, the scene host's adapter.
import './16-dive.js';

// ================================================================================================
// pure: the numbers, the shape clock, no-beat mode's lanes, the shaders (no state, no GL)
// ================================================================================================
const PRESET_NAMES = ['curve', 'k3', 'quintic', 'mirror', 'abelian'];
// auto: dimension changes every step, never the same preset twice in a row, never two curves in a row.
// The first 8 are the spec's order; the second pass brings in curve g0, g3, g5 and ends on a non-curve,
// so the wrap back to curve g1 keeps the rules (the spec's literal 8-step repeat would put g6 next to g1).
const AUTO = [['curve', 1], ['k3', 0], ['curve', 4], ['quintic', 0], ['abelian', 0], ['curve', 2], ['mirror', 0], ['curve', 6],
  ['k3', 0], ['curve', 0], ['quintic', 0], ['curve', 3], ['abelian', 0], ['curve', 5], ['mirror', 0]];
const HOLDS = [8, 4, 2, 1, 0.5];   // bars per shape; shapeRate 0 → 8 bars … 1 → ½ bar
const holdOf = rate => HOLDS[Math.max(0, Math.min(4, Math.round(rate * 4)))];

// ================================================================================================
// The numbers. Two independent write-ups: the Hodge numbers h^{p,q} by (p,q), and the spec's table
// (diamond rows bottom → top, left → right). QA checks they agree, plus both symmetries, Betti, Euler.
// ================================================================================================
function hodge(name, g = 2) {   // h[p][q] = h^{p,q}
  switch (name) {
    case 'curve':   return { n: 1, h: [[1, g], [g, 1]] };
    case 'k3':      return { n: 2, h: [[1, 0, 1], [0, 20, 0], [1, 0, 1]] };
    case 'quintic': return { n: 3, h: [[1, 0, 0, 1], [0, 1, 101, 0], [0, 101, 1, 0], [1, 0, 0, 1]] };
    case 'mirror':  return { n: 3, h: [[1, 0, 0, 1], [0, 101, 1, 0], [0, 1, 101, 0], [1, 0, 0, 1]] };
    case 'abelian': return { n: 2, h: [[1, 2, 1], [2, 4, 2], [1, 2, 1]] };
  }
  throw new Error('no preset ' + name);
}
const TITLE = { curve: g => `genus-${g} curve`, k3: () => 'K3 surface', quintic: () => 'quintic 3-fold',
  mirror: () => 'mirror quintic', abelian: () => 'abelian surface' };
// from the spec (#37 comment 6444942841), as written there
const TABLE = { curve: g => `1 / ${g} ${g} / 1`, k3: () => '1 / 0 0 / 1 20 1 / 0 0 / 1',
  quintic: () => '1 / 0 0 / 0 1 0 / 1 101 101 1 / 0 1 0 / 0 0 / 1',
  mirror: () => '1 / 0 0 / 0 101 0 / 1 1 1 1 / 0 101 0 / 0 0 / 1', abelian: () => '1 / 2 2 / 1 4 1 / 2 2 / 1' };
const BETTI = { curve: g => [1, 2 * g, 1], k3: () => [1, 0, 22, 0, 1], quintic: () => [1, 0, 1, 204, 1, 0, 1],
  mirror: () => [1, 0, 101, 4, 101, 0, 1], abelian: () => [1, 4, 6, 4, 1] };
const EULER = { curve: g => 2 - 2 * g, k3: () => 24, quintic: () => -200, mirror: () => 200, abelian: () => 0 };
// the cells of diamond row k, left → right on screen (x = (q−p)s grows to the right, so p falls)
function rowCells(n, k) { const out = []; for (let p = Math.min(k, n); p >= Math.max(0, k - n); p--) out.push([p, k - p]); return out; }
const rowSums = ({ n, h }) => Array.from({ length: 2 * n + 1 }, (_, k) => rowCells(n, k).reduce((s, [p, q]) => s + h[p][q], 0));

const BEAT_LANES = ['kick', 'snare', 'hat'];   // kick and snare light the gems, the hat is logged; all on the heard frame
// ---------- no-beat mode (apartment MVP Task 3; audio-in's beat weight and energy, #230) ----------
// Every beat-locked effect here is mix = w·beat + (1 − w)·energy, w = the beat weight frameStart stepped (0 = no confident beat; it
// ramps over one bar, never jumps). This page never calls audio.read(): audio.readEnergy() once per frame instead.
// The energy stand-ins come from the music itself (audio-in's band envelopes):
//   kick   E.kick, the audio's own low-band onsets (never the clock's hits); kickOnset: a fresh one this frame
//   snare  an onset envelope of mid + upperMid over their 0.4 s mean (τ 120 ms, the clock's snare tail)
//   hat    the same on presence + air (τ 40 ms)
//   low    sub + kick over their 1 s mean, −1..1: a bass pulse
//   swell  0..1: the loudness of the last 1.5 s against the last 12 s (0.5 = as loud as usual)
// NoBeat.phase(align): a counter that takes the beat value's steps at w = 1 and the energy rate at w = 0, so it never
// jumps when w moves; with align it slides back onto that grid while w rises to 1 (whole at w = 1).
const NoBeat = {
  mix: (w, beat, energy) => w * beat + (1 - w) * energy,
  lanes() {
    const clamp = (x, l, h) => Math.max(l, Math.min(h, x));
    const s = { w: 1, kick: 0, snare: 0, hat: 0, low: 0, swell: 0.5, level: 0, kickOnset: false, snareOnset: false,
      t: null, pk: 0, ps: 0, mS: 0, mH: 0, mL: 0, sh: 0, lg: 0 };
    s.step = (E, w, tSec) => {
      const b = E.bands, first = s.t === null, dt = first ? 0 : Math.max(0, Math.min(0.25, tSec - s.t));
      const v = x => (Number.isFinite(x) ? x : 0), mid = (v(b.mid) + v(b.upperMid)) / 2, hi = (v(b.presence) + v(b.air)) / 2, lo = (v(b.sub) + v(b.kick)) / 2;
      const lvl = v(E.level), a = tau => 1 - Math.exp(-dt / tau);
      s.t = tSec; s.w = Number.isFinite(w) ? Math.max(0, Math.min(1, w)) : 1; s.level = lvl;
      if (first) { s.mS = mid; s.mH = hi; s.mL = lo; s.sh = s.lg = lvl; }
      s.snare = Math.max(s.snare * Math.exp(-dt / 0.12), clamp(6 * (mid - s.mS - 0.02), 0, 1));
      s.hat = Math.max(s.hat * Math.exp(-dt / 0.04), clamp(6 * (hi - s.mH - 0.02), 0, 1));
      s.low = clamp(4 * (lo - s.mL), -1, 1);
      s.mS += (mid - s.mS) * a(0.4); s.mH += (hi - s.mH) * a(0.4); s.mL += (lo - s.mL) * a(1);
      s.sh += (lvl - s.sh) * a(1.5); s.lg += (lvl - s.lg) * a(12);
      s.swell = clamp(0.5 + 2.5 * (s.sh - s.lg), 0, 1);
      const k = v(E.kick); s.kickOnset = k > 0.35 && k > s.pk + 0.15; s.kick = k; s.pk = k;
      s.snareOnset = s.snare >= 0.5 && s.ps < 0.5; s.ps = s.snare;
      return s;
    };
    return s;
  },
  phase(align) {
    const p = { v: null, b: 0, w: 1 };
    p.step = (beatVal, eDelta, w) => {
      if (p.v === null || !Number.isFinite(p.v)) p.v = beatVal;
      else {
        p.v += w * (beatVal - p.b) + (1 - w) * eDelta;
        if (align && w > p.w && p.w < 1) { const off = p.v - beatVal, fr = off - Math.round(off / align) * align; p.v -= fr * Math.min(1, (w - p.w) / (1 - p.w)); }
      }
      p.b = beatVal; p.w = w; return p.v;
    };
    p.sync = () => { p.v = null; return p; };   // the next step starts on the beat value (▶ Play restarts the clock)
    return p;
  },
};

// 7 log bands, 40 Hz – 16 kHz; level from dB, attack 30 ms, release 180 ms (no strobe: tails ≥ 120 ms)
const BAND_EDGES = Array.from({ length: 8 }, (_, i) => 40 * Math.pow(16000 / 40, i / 7));

const VS = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const SCENE_FS = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uZoom, uAng, uBreath, uTime, uMode, uGold, uKick, uSnare, uLabels;
uniform float uBeatG;   // the beat gain g: scales the kick's glow (coefficient 1.0 at the middle, up to 1.6 at the top) and the snare's hue (at most 180 degrees)
uniform float uGlint, uSweep;   // the hat's glint: its amount (0 = off) and where the band is across the gem (0..1)
uniform float uNA, uNB, uAA, uAB; uniform float uRA[16], uRB[16], uWA[16], uWB[16];
out vec4 o;
const float SIG = 0.15, CUT = 0.45, PI = 3.14159265;
const vec3 GOLD = vec3(1.0, 0.784, 0.239), MAG = vec3(1.0, 0.122, 0.557), TAN = vec3(1.0, 0.549, 0.102),
           ACID = vec3(0.714, 1.0, 0.102), COB = vec3(0.122, 0.294, 1.0);
vec3 film(float d) { vec3 lam = vec3(650.0, 532.0, 450.0); return 0.5 - 0.5 * cos(4.0 * PI * 1.33 * d / lam); }
vec3 hue(float p, float q) { float k = abs(p - q); return k < 0.5 ? GOLD : k < 1.5 ? MAG : k < 2.5 ? TAN : ACID; }
float sdOct(vec2 p, float r) { const vec3 k = vec3(-0.9238795, 0.3826834, 0.4142135); p = abs(p);
  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy; p -= 2.0 * min(dot(vec2(-k.x, k.y), p), 0.0) * vec2(-k.x, k.y);
  p -= vec2(clamp(p.x, -k.z * r, k.z * r), r); return length(p) * sign(p.y); }
// one diamond (size n, gem radii R in units of s, glow weights W) at cell-local point loc (tile half-diagonal 1)
void diamond(vec2 loc, float n, float R[16], float W[16], float alpha, inout vec3 col, inout float glow) {
  if (n < 0.5) return;
  float s = 1.0 / (n + 0.7);
  float fp = (loc.y / s + n - loc.x / s) * 0.5, fq = (loc.y / s + n + loc.x / s) * 0.5;
  float p = floor(fp + 0.5), q = floor(fq + 0.5);
  if (p < 0.0 || q < 0.0 || p > n || q > n) return;
  vec2 c = vec2((q - p) * s, (p + q - n) * s), d = (loc - c) / s;
  int i = int(p) * 4 + int(q);
  float r = length(d), w = W[i], rad = R[i];
  if (r < CUT) glow += w * exp(-r * r / (2.0 * SIG * SIG));
  if (uMode > 0.5) return;
  vec3 base = hue(p, q) * (abs(p - q) < 0.5 ? (0.7 + 0.5 * uGold) : 1.0);
  // the glow, coloured
  if (r < CUT) col += base * w * exp(-r * r / (2.0 * SIG * SIG)) * 1.2;
  // a faint ring marks every cell of the diamond, so the zeros are visible
  col += base * 0.10 * alpha * smoothstep(0.012, 0.0, abs(r - 0.13));
  if (rad > 0.002) {
    float sd = sdOct(d, rad);
    if (sd < 0.0) {
      float a = atan(d.y, d.x), facet = floor(a / (2.0 * PI) * 8.0 + 0.5), rr = r / rad;
      float th = 320.0 + 220.0 * sin(facet * 1.7 + uTime * 0.3 + p * 1.3 + q * 0.7) + 260.0 * rr + min(180.0, 360.0 * uBeatG) * uSnare;
      float table = smoothstep(0.42, 0.38, rr);
      vec3 f = film(th);
      float light = mix(0.55 + 0.45 * cos(facet * 0.785 - uTime * 0.2), 0.95, table);
      vec3 g = base * (0.30 + 0.70 * f) * light * (1.0 + min(1.6, min(1.0, 1.4 * min(uBeatG, 1.0)) + 0.3 * max(uBeatG - 1.0, 0.0)) * uKick);
      if (uGlint > 0.0) {   // the hat's glint: a bright band sweeping across the facets, top left to bottom right
        float sx = (d.x - d.y) * 0.70710678 / max(rad, 1e-3);
        float band = exp(-pow((sx - (2.6 * uSweep - 1.3)) / 0.18, 2.0));
        g += vec3(1.0, 0.96, 0.88) * 0.6 * uGlint * band * (0.6 + 0.4 * f.g);
      }
      float edge = smoothstep(-0.03, 0.0, sd);
      col = mix(g, base * 1.6, edge * 0.6);
    } else {
      col += base * 0.35 * exp(-sd * 40.0);   // rim light
    }
  }
}
void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y * 2.0 * uZoom;
  vec3 col = vec3(0.0); float glow = 0.0;
  vec2 loc;
  float tile = 0.0;
  if (uMode > 0.5) { loc = p; }
  else {
    float ca = cos(uAng), sa = sin(uAng);
    p = mat2(ca, sa, -sa, ca) * p / uBreath;
    // p4m: rotate 45°, fold across the square cell's edges (half-side a), rotate back
    const float a = 0.70710678;
    vec2 uv = vec2(p.x + p.y, p.y - p.x) * 0.70710678;
    vec2 cell = floor((uv + a) / (2.0 * a));
    tile = max(abs(cell.x), abs(cell.y));
    vec2 f = abs(mod(uv - a, 4.0 * a) - 2.0 * a) - a;
    loc = vec2(f.x - f.y, f.x + f.y) * 0.70710678;
    // background: deep cobalt-violet with slow marbling
    float m = sin(3.0 * p.x + 1.7 * sin(2.3 * p.y + uTime * 0.21)) * sin(2.6 * p.y - 1.3 * sin(1.9 * p.x - uTime * 0.17));
    col = mix(vec3(0.020, 0.025, 0.11), vec3(0.09, 0.02, 0.14), 0.5 + 0.5 * m);
    // outer mirrors (decoration): the cell edges
    float e = min(abs(abs(f.x) - a), abs(abs(f.y) - a));
    col += COB * 0.25 * smoothstep(0.012, 0.0, e);
    // inner mirrors, only in the fundamental cell: Hodge (x = 0), both (y = 0), Serre (the centre point)
    if (tile < 0.5 && uLabels > 0.5) {
      col += GOLD * 0.18 * smoothstep(0.006, 0.0, abs(loc.x)) * step(0.5, fract(loc.y * 12.0));
      col += GOLD * 0.12 * smoothstep(0.006, 0.0, abs(loc.y)) * step(0.5, fract(loc.x * 12.0));
      col += GOLD * 0.5 * smoothstep(0.03, 0.015, length(loc));
    }
  }
  diamond(loc, uNA, uRA, uWA, uAA, col, glow);
  diamond(loc, uNB, uRB, uWB, uAB, col, glow);
  o = uMode > 0.5 ? vec4(glow, 0.0, 0.0, 1.0) : vec4(col, 1.0);
}`;
const FB_FS = `#version 300 es
precision highp float;
uniform sampler2D uCur, uPrev; uniform vec2 uRes; uniform float uDecay, uZoomFb, uTurn;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes, c = uv - 0.5; c.x *= uRes.x / uRes.y;
  float ca = cos(uTurn), sa = sin(uTurn);
  c = mat2(ca, -sa, sa, ca) * c / uZoomFb; c.x *= uRes.y / uRes.x;
  vec3 prev = texture(uPrev, c + 0.5).rgb * uDecay, cur = texture(uCur, uv).rgb;
  o = vec4(max(cur, prev), 1.0);
}`;
const SHOW_FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc; uniform vec2 uRes; uniform float uPrism;   // the snare's prism: R/B offset in px (0 = off)
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = texture(uSrc, uv).rgb;
  if (uPrism > 0.0) {   // chromatic dispersion: red pushed outward from the centre, blue inward (it shows on the gem edges)
    vec2 dir = normalize(gl_FragCoord.xy - 0.5 * uRes + vec2(1e-4)) * uPrism / uRes;
    c = vec3(texture(uSrc, uv + dir).r, c.g, texture(uSrc, uv - dir).b);
  }
  float m = max(max(c.r, c.g), c.b);
  if (m > 0.0) c *= min(0.97, 1.25 * m / (1.0 + m)) / m;   // max-channel tone map: hue and saturation kept, never above 0.97
  o = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}`;

const LOG_MAX = Math.log(102);   // gem radius = 0.48·log(1+h)/log(102) cells: h = 101 fills its cell
const radiusOf = h => 0.48 * Math.log(1 + h) / LOG_MAX;
const autoOrder = (n = 32) => Array.from({ length: n }, (_, i) => AUTO[i % AUTO.length]);

// The shape clock. Pure (state in s), so QA runs the very same code on synthetic 60 fps frames
// (simulate) as on the live clock. Beats are clock beats; holds and the grid are in beats.
const newSched = () => ({ next: null, last: null, hold: null, pending: false, cause: 'auto' });
const gridOf = (holdBeats, bpb) => holdBeats >= bpb ? bpb : 1;     // hold ≥ 1 bar: downbeats, else beats
const alignUp = (x, g) => Math.ceil(x / g - 1e-6) * g;
// trigger: min(1 bar, hold/2) capped at 1 beat, so hits in a row never stack half-finished morphs
const morphLen = (holdBeats, bpb, cause) => Math.min(bpb, holdBeats / 2, cause === 'trigger' ? 1 : Infinity);
function schedStep(s, beats, holdBeats, bpb) {
  const g = gridOf(holdBeats, bpb);
  // first frame, the clock jumped back, or it jumped forward by more than a hold (a slot switch: the first frames run on
  // the page's own count until the shared clock's arrives, ~1890 beats later; without this, one change a frame caught
  // up, the Mac session's 20 Nov shake): a virtual change on the grid
  if (s.next === null || beats < s.last - 1e-6 || beats - s.next > holdBeats + 1e-6) {
    s.hold = holdBeats; s.cause = 'auto'; s.last = Math.floor(beats / g + 1e-6) * g; s.next = alignUp(s.last + holdBeats, g);
  }
  if (s.pending !== false) {   // trigger(): the next beat after the press
    const pressed = s.pending === true ? beats : s.pending;
    s.pending = false; s.next = Math.floor(pressed + 1e-6) + 1; s.cause = 'trigger';
  }
  if (holdBeats !== s.hold) {   // the rate moved: keep the grid, never land in the past
    s.hold = holdBeats;
    if (s.cause === 'auto') { s.next = alignUp(s.last + holdBeats, g); if (s.next < beats - 1e-6) s.next = alignUp(beats, g); }
  }
  if (beats + 1e-6 < s.next) return null;
  const ev = { beat: s.next, at: beats, cause: s.cause, hold: holdBeats, morphBeats: morphLen(holdBeats, bpb, s.cause) };
  s.last = s.next; s.next = alignUp(s.last + holdBeats, g); s.cause = 'auto';
  if (s.next <= beats + 1e-6) s.next = (Math.floor(beats / g + 1e-6) + 1) * g;   // still behind: the next grid line ahead, never a burst
  return ev;
}
function simulate({ hold = 2, bpm = 120, bpb = 4, seconds = 60, fps = 60, triggers = [], rates = [] } = {}) {
  const s = newSched(), out = [], tq = triggers.slice().sort((a, b) => a - b), rq = rates.slice().sort((a, b) => a.beat - b.beat);
  let h = hold * bpb;
  for (let f = 0; f <= seconds * fps; f++) {
    const beats = f / fps * bpm / 60;
    while (rq.length && rq[0].beat <= beats) h = rq.shift().hold * bpb;
    if (tq.length && tq[0] <= beats) { s.pending = tq.shift(); while (tq.length && tq[0] <= beats) tq.shift(); }
    const ev = schedStep(s, beats, h, bpb); if (ev) out.push(ev);
  }
  return out;
}
const ease = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);


// ================================================================================================
// the scene: its params, state, GL and draw (one per createScene)
// ================================================================================================
export function createScene() {
  // what the page's script read from its own globals: set by init() and frame()
  let gl = null, floatOk = false, sceneProg = null, fbProg = null, showProg = null, vao = null, HDR = null;
  let metronome = null, audio = null, AUDIO_SRC = 'clock', clockStart = 0, win = null, ov = null, octx = null, hud = null;
  const canvas = { width: 1, height: 1 };   // the drawing buffer's size (init, resize), read by draw() as the page read its canvas
  const params = { preset: 'auto', genus: 2, bpm: 120, bpb: 4, shapeRate: 1, autoTrigger: 0, spin: 1, tileRadius: 1.6, goldBoost: 1,
    trail: 0.96, floor: 0.3, bands: 'audio', labels: true, muted: false, bandGains: [1, 1, 1, 1, 1, 1, 1],
    kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' };

  function check(opts = {}) {
    const details = [];
    let tableOk = true, symmetric = true, bettiOk = true, eulerOk = true;
    const cases = [...[0, 1, 2, 3, 4, 5, 6].map(g => ['curve', g]), ['k3', 0], ['quintic', 0], ['mirror', 0], ['abelian', 0]];
    for (const [name, g] of cases) {
      const d = hodge(name, g), { n, h } = d, rows = TABLE[name](g).split('/').map(r => r.trim().split(/\s+/).map(Number));
      let t = rows.length === 2 * n + 1;
      if (t) rows.forEach((r, k) => { const cells = rowCells(n, k); if (r.length !== cells.length || cells.some(([p, q], j) => h[p][q] !== r[j])) t = false; });
      let sym = true;
      for (let p = 0; p <= n; p++) for (let q = 0; q <= n; q++) if (h[p][q] !== h[q][p] || h[p][q] !== h[n - p][n - q]) sym = false;
      const b = rowSums(d), be = BETTI[name](g), bOk = b.length === be.length && b.every((x, i) => x === be[i]);
      const chi = b.reduce((s, x, k) => s + (k % 2 ? -x : x), 0), eOk = chi === EULER[name](g);
      tableOk = tableOk && t; symmetric = symmetric && sym; bettiOk = bettiOk && bOk; eulerOk = eulerOk && eOk;
      details.push({ preset: name, genus: name === 'curve' ? g : undefined, table: t, symmetric: sym, betti: b, bettiOk: bOk, euler: chi, eulerOk: eOk });
    }
    const out = { tableOk, symmetric, bettiOk, eulerOk, details };
    if (opts.settled) {   // truth 11: every preset that has settled after a morph, re-checked (glow cached per preset)
      const presets = [...settledSeen].map(key => {
        const [name, g] = key.split(':');
        if (!glowCache.has(key)) glowCache.set(key, measureRowGlow(name, Number(g)).maxRelErr);
        return { preset: name, genus: Number(g), glowErr: glowCache.get(key) };
      });
      const glowErr = presets.reduce((m, x) => Math.max(m, x.glowErr), 0);
      out.settled = { presets, glowErr, nowSettled: st.prev === null };
      out.settledOk = presets.length > 0 && tableOk && symmetric && bettiOk && eulerOk && glowErr < 0.01;
    }
    return out;
  }
  const settledSeen = new Set(), glowCache = new Map();

  const heardAnalyser = () => {   // the shared analyser once the clock has its AudioContext (after ▶ Play or 🎤)
    if (!audio.attach() || !audio.analyser) return null;
    if (audio.analyser.smoothingTimeConstant !== 0) audio.analyser.smoothingTimeConstant = 0;   // as this page's own was
    return audio.analyser;
  };
  const nb = NoBeat.lanes();
  const spinPhase = NoBeat.phase(null);   // the tiling's turn, radians

  const bandLevel = new Float32Array(7);
  let fbuf = null;
  function readBands(dt) {
    const A = heardAnalyser();
    const raw = new Float32Array(7);
    if (A && (metronome.playing || AUDIO_SRC !== 'clock')) {
      if (!fbuf) fbuf = new Float32Array(A.frequencyBinCount);
      A.getFloatFrequencyData(fbuf);
      const hz = metronome.ctx.sampleRate / A.fftSize;
      for (let b = 0; b < 7; b++) {
        const i0 = Math.max(1, Math.floor(BAND_EDGES[b] / hz)), i1 = Math.max(i0 + 1, Math.ceil(BAND_EDGES[b + 1] / hz));
        let p = 0; for (let i = i0; i < i1 && i < fbuf.length; i++) p += Math.pow(10, fbuf[i] / 10);
        const db = 10 * Math.log10(p / (i1 - i0) + 1e-12);
        raw[b] = Math.min(1, Math.max(0, (db + 80) / 50));
      }
    }
    for (let b = 0; b < 7; b++) {
      const tau = raw[b] > bandLevel[b] ? 0.03 : 0.18;
      bandLevel[b] += (raw[b] - bandLevel[b]) * (1 - Math.exp(-dt / tau));
    }
  }

  function prog(fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < nu; i++) { const info = gl.getActiveUniform(p, i), name = info.name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, info.name); }
    return { p, u };
  }
  function target(w, h, ifmt = HDR.ifmt, type = HDR.type) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f, w, h };
  }
  let T = null;
  function targets(w, h) {
    if (T && T.w === w && T.h === h) return;
    if (T) for (const x of [T.cur, T.a, T.b]) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); }
    T = { w, h, cur: target(w, h), a: target(w, h), b: target(w, h) };
  }


  // ================================================================================================
  // state: preset morphs, uniforms
  // ================================================================================================
  function cellArrays(d, scale, levels, flat) {   // R and W, indexed p·4+q
    const R = new Float32Array(16), W = new Float32Array(16);
    if (!d) return { R, W };
    let wmax = 0;
    for (let p = 0; p <= d.n; p++) for (let q = 0; q <= d.n; q++) {
      const k = p + q, L = flat ? 1 : params.bandGains[k] * (params.floor + (1 - params.floor) * levels[k]);
      R[p * 4 + q] = radiusOf(d.h[p][q]) * scale; W[p * 4 + q] = d.h[p][q] * L; wmax = Math.max(wmax, d.h[p][q]);
    }
    // one shared scale for the glow: the biggest Hodge number of the diamond glows at ≈ 1
    const norm = wmax > 0 ? 1 / wmax : 0;
    for (let i = 0; i < 16; i++) W[i] *= norm * scale;
    return { R, W };
  }
  const st = { cur: null, prev: null, morphStart: -1e9, morphPerf: -1e9, morphBeats: 4, morph: 1, lastStep: -1, kickEnv: 0, snareEnv: 0,
    popEnv: 0, idx: 0, kicks: 0, rec: null, path: null };
  // no-beat mode's shape clock (w < 0.5): a change on the music's own kick once the hold has passed (hold in seconds at
  // the clock's tempo), or at twice the hold without a kick; trigger() lands on the next kick or within 0.5 s.
  // last: performance.now() of the last change from either path; pending: when trigger() was pressed, or false
  const esched = { last: null, pending: false };
  // the dive, the burst and the glints (16-dive.js): the dive's state, key D, the QA's stand-in knobs, the luminance probe
  const dive = Dive.create(), diveKey = { held: false }, qaKnobs = new Map(), luma = { on: false, log: [], buf: null, lut: null };
  const readKnob = n => (n ? (qaKnobs.has(n) ? qaKnobs.get(n) : Dive.knobOf(metronome, n)) : null);
  // the beat gain (16-dive.js): QA's stand-in g (null: the knob again), and this frame's terms
  let qaBeatG = null, beatNow = Dive.beatTerms(1, 0, 0, 0);
  Object.assign(st, { hatEnv: 0, hatAt: -1e9, prismEnv: 0, nbHatPrev: 0, qaBurstBar: null, diveView: null });
  function presetFor(k) {
    if (params.preset !== 'auto') return [params.preset, params.preset === 'curve' ? params.genus : 0];
    return AUTO[((k % AUTO.length) + AUTO.length) % AUTO.length];
  }

  const sched = newSched();
  // truths 6, 8, 9, 10 on the scheduler, at every step, frame-exact (±1 frame = bpm/60/fps beats)
  function rateTruths(bpm = 120, fps = 60) {
    const bpb = params.bpb, fb = bpm / 60 / fps + 1e-9, rows = [];
    let holdOk = true, gridOk = true, morphOk = true;
    for (const hold of HOLDS) {
      const ev = simulate({ hold, bpm, bpb, fps, seconds: hold * bpb * 6 * 60 / bpm + 1 });
      const gaps = ev.slice(1).map((e, i) => e.beat - ev[i].beat);
      const late = ev.reduce((m, e) => Math.max(m, e.at - e.beat), 0);
      const g = gridOf(hold * bpb, bpb);
      const hOk = gaps.length >= 4 && gaps.every(x => Math.abs(x - hold * bpb) < 1e-6) && late <= fb;
      const gOk = ev.every(e => Math.abs(e.beat / g - Math.round(e.beat / g)) < 1e-6);
      const mOk = ev.every(e => Math.abs(e.morphBeats - Math.min(bpb, hold * bpb / 2)) < 1e-9);
      holdOk = holdOk && hOk; gridOk = gridOk && gOk; morphOk = morphOk && mOk;
      rows.push({ hold, changes: ev.length, gaps: [...new Set(gaps)], lateFrames: late / (fb - 1e-9), morphBeats: ev[0] && ev[0].morphBeats, holdOk: hOk, gridOk: gOk, morphOk: mOk });
    }
    // trigger: 20 presses at uneven times, hold 8 bars so auto never fires in between
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const presses = []; for (let t = 3.3, i = 0; i < 20; i++) { presses.push(t); t += 1.5 + 3 * rnd(); }
    const tev = simulate({ hold: 8, bpm, bpb, fps, seconds: (presses[19] + 4) * 60 / bpm, triggers: presses }).filter(e => e.cause === 'trigger');
    const triggerOk = tev.length === presses.length && tev.every((e, i) => e.beat === Math.floor(presses[i] + 1e-6) + 1 && e.at - e.beat <= fb);
    // order: 32 changes, no preset twice in a row, no two curves next to each other, dimension changes every step
    const ord = autoOrder(33);
    const orderOk = ord.slice(1).every((x, i) => { const y = ord[i]; return x[0] !== y[0] && !(x[0] === 'curve' && y[0] === 'curve') && hodge(x[0], x[1]).n !== hodge(y[0], y[1]).n; });
    return { holdOk, gridOk, morphOk, triggerOk, orderOk, rows, triggers: tev.map((e, i) => ({ pressed: presses[i], beat: e.beat, at: e.at })) };
  }

  // live: the morph log (truths 6–9 on the real clock) and the change itself
  const morphs = [];
  function setPreset([name, g], ev, now) {
    const d = hodge(name, g); d.name = name; d.genus = g;
    if (!st.cur) { st.cur = d; settledSeen.add(`${name}:${g}`); return; }
    if (st.cur.name === name && st.cur.genus === g) return;
    st.prev = st.cur; st.cur = d; st.morphStart = ev.beat; st.morphPerf = now; st.morphBeats = ev.morphBeats; st.popEnv = 1;
    st.rec = { beat: ev.beat, at: ev.at, cause: ev.cause, hold: ev.hold, morphBeats: ev.morphBeats, to: name, genus: g, from: st.prev.name, end: null, perf: now, epoch: liveClock.epoch, path: ev.path || 'beat' };
    morphs.push(st.rec); if (morphs.length > 128) morphs.shift();
    if (ev.path === 'energy') return;   // no-beat mode: not on a beat, so not in the sync log (truth 7)
    logAt('morph', ev.beat / params.bpb, { to: name, genus: g, from: st.prev.name, cause: ev.cause, hold: ev.hold, morphBeats: ev.morphBeats, epoch: liveClock.epoch, settled: now - liveClock.since >= SETTLE_MS }, now);
  }
  // A clock epoch starts on the first frame and whenever the clock jumps back (▶ Play restarts the beats at 0).
  // QA #84 round 4: a change on the free-running clock before Play and the first one after it were compared as
  // one hold (gap 0 at 140 bpm → holdErr 2 beats), so the live truths compare changes within one epoch only.
  const liveClock = { epoch: 0, since: 0 }, SETTLE_MS = 1000;
  function morphSync() {   // truth 7: |drawn − heard| of each morph event, ms (settled: 1 s after the clock (re)started)
    const all = events.filter(e => e.type === 'morph'), ms = all.filter(e => e.settled !== false).map(e => Math.abs(e.perfDrawn - e.perfHeard));
    const msAll = all.map(e => Math.abs(e.perfDrawn - e.perfHeard));
    return { n: ms.length, maxMs: ms.length ? Math.max(...ms) : null, nAll: msAll.length, maxMsAll: msAll.length ? Math.max(...msAll) : null };
  }
  function liveTruths() {   // the same truths on the real clock: holds between auto changes, lateness and morph length in frames
    // the beat path's changes only (no-beat mode's energy changes are not on the beat grid; a hand-over starts a new epoch)
    const bpf = params.bpm / 60 / Math.max(30, fps || 60), onBeat = morphs.filter(r => r.path !== 'energy'), auto = onBeat.filter(r => r.cause === 'auto');
    const gaps = [];
    for (let i = 1; i < auto.length; i++) {
      const a = auto[i - 1], b = auto[i];
      if (a.hold === b.hold && a.epoch === b.epoch && !morphs.some(x => (x.cause === 'trigger' || x.path === 'energy') && x.beat > a.beat && x.beat <= b.beat)) gaps.push(b.beat - a.beat - b.hold);
    }
    const late = onBeat.reduce((m, r) => Math.max(m, (r.at - r.beat) / bpf), 0);
    const lens = onBeat.filter(r => r.end !== null).map(r => Math.abs(r.end - r.beat - r.morphBeats) / bpf);
    return { changes: morphs.length, energyChanges: morphs.length - onBeat.length, holdErrBeats: gaps.length ? Math.max(...gaps.map(Math.abs)) : null, lateFrames: late, morphErrFrames: lens.length ? Math.max(...lens) : null };
  }


  // ================================================================================================
  // QA: the glow layer of the fundamental cell with every L_k = 1, rendered into a float buffer
  // (before tone mapping) and integrated per row; ratios against the Betti numbers.
  // ================================================================================================
  function measureRowGlow(name, genus) {
    const which = name || (st.cur && st.cur.name) || 'k3';
    const d = hodge(which, genus === undefined ? (st.cur && st.cur.name === which ? st.cur.genus : params.genus) : genus);
    if (!floatOk) return { error: 'no float colour buffer (EXT_color_buffer_float)', maxRelErr: 1 };
    const N = 768, zoom = 1.05;
    const t = target(N, N, gl.RGBA32F, gl.FLOAT);
    const { R, W } = cellArrays(d, 1, null, true), Z = new Float32Array(16);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); gl.viewport(0, 0, N, N);
    gl.useProgram(sceneProg.p); const u = sceneProg.u;
    gl.uniform2f(u.uRes, N, N); gl.uniform1f(u.uZoom, zoom); gl.uniform1f(u.uAng, 0); gl.uniform1f(u.uBreath, 1);
    gl.uniform1f(u.uTime, 0); gl.uniform1f(u.uMode, 1); gl.uniform1f(u.uGold, 1); gl.uniform1f(u.uKick, 0); gl.uniform1f(u.uSnare, 0); gl.uniform1f(u.uLabels, 0); gl.uniform1f(u.uBeatG, 1);
    gl.uniform1f(u.uNA, d.n); gl.uniform1f(u.uNB, 0); gl.uniform1f(u.uAA, 1); gl.uniform1f(u.uAB, 0);
    gl.uniform1fv(u.uRA, R); gl.uniform1fv(u.uWA, W); gl.uniform1fv(u.uRB, Z); gl.uniform1fv(u.uWB, Z);
    gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    const px = new Float32Array(N * N * 4); gl.readPixels(0, 0, N, N, gl.RGBA, gl.FLOAT, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteTexture(t.t); gl.deleteFramebuffer(t.f);
    const s = 1 / (d.n + 0.7), rows = new Array(2 * d.n + 1).fill(0);
    for (let y = 0; y < N; y++) {
      const wy = (y + 0.5 - N / 2) / N * 2 * zoom, k = Math.round(wy / s + d.n);
      if (k < 0 || k > 2 * d.n) continue;
      for (let x = 0; x < N; x++) rows[k] += px[(y * N + x) * 4];
    }
    const b = rowSums(d), sb = b.reduce((a, x) => a + x, 0), sm = rows.reduce((a, x) => a + x, 0);
    const ratios = rows.map(x => x / sm), expected = b.map(x => x / sb);
    let maxRelErr = 0, zeroLeak = 0;
    expected.forEach((e, k) => { if (e > 0) maxRelErr = Math.max(maxRelErr, Math.abs(ratios[k] - e) / e); else zeroLeak = Math.max(zeroLeak, ratios[k]); });
    maxRelErr = Math.max(maxRelErr, zeroLeak * 100);   // a row that should be dark must stay below 1 % of the total
    return { preset: which, rows, ratios, expected, betti: b, maxRelErr, zeroLeak };
  }

  const triggerLog = [];
  function requestChange() { sched.pending = true; if (esched.pending === false) esched.pending = performance.now(); }   // both shape clocks
  function trigger() { requestChange(); triggerLog.push({ slot: 1, perf: performance.now() }); if (triggerLog.length > 128) triggerLog.shift(); }

  let frames = 0, fps = 0, lastFpsTime = performance.now(), lastHud = 0, lastNow = 0;   // (clockStart: the page's)
  const events = [];   // (errors: the page's)
  function logEvent(e, now) {
    if (!metronome.playing) return;
    e.tHeard = e.tBeat + metronome.latency();
    e.perfHeard = performance.now() + (e.tHeard - metronome.ctx.currentTime) * 1000;
    e.perfDrawn = now;
    events.push(e); if (events.length > 256) events.shift();
  }
  const stepTime = step => { const s = metronome.playing && metronome.steps.find(x => x.step === step); return s ? s.time : null; };
  function logAt(type, bar, extra, now) { const t = stepTime(Math.round(bar * params.bpb * 4)); if (t !== null) logEvent({ type, bar, ...extra, tBeat: t }, now); }
  let pingA = true;
  function draw(now) {
    const dt = Math.min(0.1, Math.max(0, (now - (lastNow || now)) / 1000)); lastNow = now;
    const L = metronome.read();   // the shared clock (the same beats and drum levels as the old metronome.read())
    audio.due(BEAT_LANES);   // the hits this frame reached, logged in __qa.beatLog
    const beats = Math.max(0, metronome.playing && L.beats >= 0 ? L.beats : (now - clockStart) / 1000 * params.bpm / 60);
    const bars = beats / params.bpb;
    readBands(dt);
    // no-beat mode: the weight and the music's own energy, once per frame (16b reads no audio.read())
    // the weight audio.frameStart() stepped at the top of this frame. Not audio.beatWeight(): that steps the fade a second
    // time on performance.now() mid-frame, so the step between two frames follows the draw's timing jitter, not the rAF
    // interval (the no-beat smoke saw 0.061 against the ramp's 0.060 on software WebGL, #231 @e9d7bbd)
    const w = audio.bw && Number.isFinite(audio.bw.w) ? audio.bw.w : audio.beatWeight(), E = audio.readEnergy();
    nb.step(E, w, now / 1000);
    const barS = audio.bw && audio.bw.barS > 0 ? audio.bw.barS : params.bpb * 60 / params.bpm;
    const path = w >= 0.5 ? 'beat' : 'energy';   // who changes shapes (a change is a morph, so the hand-over never pops)
    if (path !== st.path) { st.path = path; liveClock.epoch++; liveClock.since = now; }

    // drum hits of the heard step: events and soft envelopes (≥ 120 ms tails)
    const step = Math.floor(beats * 4);
    if (metronome.playing && step !== st.lastStep) {
      st.lastStep = step;
      const inBar = step % (params.bpb * 4);
      for (const lane of BEAT_LANES) if (params[lane][inBar % 16] === 'x') {
        logAt(lane, step / (params.bpb * 4), {}, now);
        if (lane === 'kick') { st.kickEnv = 1; st.kicks++; if (params.autoTrigger > 0 && st.kicks % params.autoTrigger === 0) trigger(); }
        if (lane === 'snare') { st.snareEnv = 1; st.prismEnv = 1; }
        if (lane === 'hat') { st.hatEnv = 1; st.hatAt = now; }
      }
    }
    if (path === 'energy' && nb.hat >= 0.5 && st.nbHatPrev < 0.5) st.hatAt = now;   // no-beat mode: a hat heard sweeps the glint
    st.nbHatPrev = nb.hat;
    st.hatEnv *= Math.exp(-dt / Dive.C.HAT_TAU); st.prismEnv *= Math.exp(-dt / Dive.C.PRISM_TAU);
    if (nb.kickOnset && path === 'energy') { st.kicks++; if (params.autoTrigger > 0 && st.kicks % params.autoTrigger === 0) trigger(); }
    st.kickEnv *= Math.exp(-dt / 0.15); st.snareEnv *= Math.exp(-dt / 0.14); st.popEnv *= Math.exp(-dt / 0.14);
    // the blend: the clock's drum envelopes at w = 1, the music's kick and snare stand-in at w = 0
    const kick = NoBeat.mix(w, st.kickEnv, nb.kick), snare = NoBeat.mix(w, st.snareEnv, nb.snare);

    // shapes: held shapeRate's hold on the beat grid, morph min(1 bar, hold/2) from the beat, +6 % pop
    if (!st.cur) setPreset(presetFor(st.idx), null, now);
    // read the shape clock half a frame ahead, so a change is drawn within ±½ frame of its beat instead of 0–1 frame
    // late (a 4K frame is ~17–20 ms; QA box measured 41 ms against the 40 ms limit)
    const ahead = beats + 0.5 * Math.min(dt || 1 / 60, 1 / 30) * params.bpm / 60;
    if (sched.next === null || ahead < sched.last - 1e-6 || ahead - sched.next > holdOf(params.shapeRate) * params.bpb + 1e-6) { liveClock.epoch++; liveClock.since = now; }   // the same test schedStep resets on
    // the beat path's shape clock steps every frame, so it is on its grid when the weight comes back
    const ev = schedStep(sched, ahead, holdOf(params.shapeRate) * params.bpb, params.bpb);
    if (esched.last === null) esched.last = now;
    let evE = null;
    if (path === 'energy') {   // no-beat mode: on the music's kick once the hold (s) has passed, or at twice the hold
      const hb = holdOf(params.shapeRate) * params.bpb, holdS = hb * barS / params.bpb, since = (now - esched.last) / 1000;
      const cause = esched.pending !== false && (nb.kickOnset || now - esched.pending >= 500) ? 'trigger'
        : (since >= holdS && nb.kickOnset) || since >= 2 * holdS ? 'energy' : null;
      if (cause) evE = { beat: beats, at: beats, cause, hold: hb, morphBeats: morphLen(hb, params.bpb, cause), path: 'energy' };
    }
    const take = path === 'beat' ? ev : evE;
    if (take) { if (params.preset === 'auto') st.idx++; setPreset(presetFor(st.idx), take, now); esched.last = now; esched.pending = false; }
    if (st.prev && path === 'beat' && beats < st.morphStart - 0.5 && !take) st.prev = null;   // the clock jumped back mid-morph: finish it (not the ½-frame look-ahead)
    // morph progress: in beats at w = 1, in seconds at the clock's tempo at w = 0 (a lost clock never stalls a morph)
    const clamp01 = x => Math.max(0, Math.min(1, x));
    const m = st.prev ? ease(NoBeat.mix(w, clamp01((beats - st.morphStart) / st.morphBeats), clamp01((now - st.morphPerf) / 1000 / (st.morphBeats * barS / params.bpb)))) : 1;
    if (st.prev && m >= 1) {
      if (st.rec) st.rec.end = beats;
      settledSeen.add(`${st.cur.name}:${st.cur.genus}`); st.prev = null;
    }
    st.morph = m;
    // the beat gain: g into the kick/snare terms only (4x since 20 Nov: g = 1 is 0.12 kick swell, 0.24 pop, 0.08 breath)
    const BT = beatNow = Dive.beatTerms(qaBeatG !== null ? qaBeatG : Dive.beatGainOf(metronome, params.beatKnob, params.beatGain), kick, snare, st.popEnv);
    const pop = 1 + BT.pop;
    const flat = params.bands === 'flat';
    const levels = Array.from(bandLevel);
    const A = cellArrays(st.cur, m * (1 + BT.kickSize) * pop, levels, flat);
    const B = cellArrays(st.prev, (1 - m) * (1 + BT.kickSize) * pop, levels, flat);
    // the turn: once per 32 bars on the clock; at w = 0 the same speed at the clock's tempo, × (0.5 + loudness)
    const ang = spinPhase.step(params.spin * 2 * Math.PI * bars / 32, params.spin * 2 * Math.PI / 32 * (dt / barS) * (0.5 + nb.level), w);
    // the breath: 1 ± 0.02 per bar on the clock; at w = 0 it follows the bass (sub + kick over their 1 s mean)
    const breath = NoBeat.mix(w, 1 + BT.breath * Math.sin(2 * Math.PI * bars), 1 + BT.breath * nb.low);
    // the dive and the burst (16-dive.js): at rest zoom × 1 and the trail zoom 1.002, as before
    if (params.burstEvery > 0) {   // QA stills: a burst every burstEvery bars
      const k = Math.floor(bars / params.burstEvery);
      if (st.qaBurstBar !== null && k !== st.qaBurstBar) Dive.schedule(dive, beats, 'qa');
      st.qaBurstBar = k;
    }
    const D = Dive.step(dive, { t: now / 1000, dt, beats, bpb: params.bpb, barS, knob: readKnob(params.diveKnob), keyHeld: diveKey.held,
      fixed: params.dive, low: (bandLevel[0] + bandLevel[1]) / 2, autoDrop: params.autoDrop });
    const zoom = params.tileRadius * D.zoom;
    // the glints: the hat's sweep and the snare's prism, scaled by ?glint (or its knob)
    const glintKnob = params.glintKnob ? readKnob(params.glintKnob) : null;
    const G = Dive.glints(glintKnob !== null ? glintKnob : params.glint, NoBeat.mix(w, st.hatEnv, nb.hat), (now - st.hatAt) / 1000,
      params.prismHold ? 1 : NoBeat.mix(w, st.prismEnv, nb.snare));
    st.diveView = { depth: D.depth, zoom: D.zoom, env: D.env, fbZoom: D.fbZoom, glint: G.glint, sweep: G.sweep, prism: G.prism, fired: D.fired };

    const W = canvas.width, H = canvas.height;
    targets(W, H);
    gl.bindVertexArray(vao);
    // scene → T.cur
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.cur.f); gl.viewport(0, 0, W, H);
    gl.useProgram(sceneProg.p); const u = sceneProg.u;
    gl.uniform2f(u.uRes, W, H); gl.uniform1f(u.uZoom, zoom); gl.uniform1f(u.uAng, ang); gl.uniform1f(u.uBreath, breath);
    gl.uniform1f(u.uTime, now / 1000); gl.uniform1f(u.uMode, 0); gl.uniform1f(u.uGold, params.goldBoost);
    gl.uniform1f(u.uKick, kick); gl.uniform1f(u.uSnare, snare); gl.uniform1f(u.uLabels, params.labels ? 1 : 0); gl.uniform1f(u.uBeatG, BT.g);
    gl.uniform1f(u.uGlint, G.glint); gl.uniform1f(u.uSweep, G.sweep);
    gl.uniform1f(u.uNA, st.cur.n); gl.uniform1f(u.uNB, st.prev ? st.prev.n : 0); gl.uniform1f(u.uAA, m); gl.uniform1f(u.uAB, 1 - m);
    gl.uniform1fv(u.uRA, A.R); gl.uniform1fv(u.uWA, A.W); gl.uniform1fv(u.uRB, B.R); gl.uniform1fv(u.uWB, B.W);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // oil feedback: max(new, old × decay), the old one zoomed 1.002 and turned 0.1°
    const src = pingA ? T.a : T.b, dst = pingA ? T.b : T.a; pingA = !pingA;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f);
    gl.useProgram(fbProg.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.cur.t); gl.uniform1i(fbProg.u.uCur, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, src.t); gl.uniform1i(fbProg.u.uPrev, 1);
    gl.uniform2f(fbProg.u.uRes, W, H); gl.uniform1f(fbProg.u.uDecay, params.trail); gl.uniform1f(fbProg.u.uZoomFb, D.fbZoom); gl.uniform1f(fbProg.u.uTurn, 0.1 * Math.PI / 180);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // tone map to the screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
    gl.useProgram(showProg.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dst.t); gl.uniform1i(showProg.u.uSrc, 0); gl.uniform2f(showProg.u.uRes, W, H);
    gl.uniform1f(showProg.u.uPrism, G.prism * Dive.C.PRISM_PX * H / 1080);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (luma.on) {   // QA: the frame's mean linear luminance (every 7th pixel), read right after the draw
      const n = W * H * 4; if (!luma.buf || luma.buf.length !== n) luma.buf = new Uint8Array(n);
      if (!luma.lut) luma.lut = Float32Array.from({ length: 256 }, (_, v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, luma.buf);
      const b = luma.buf, L = luma.lut; let s = 0, c = 0;
      for (let i = 0; i < n; i += 28) { s += 0.2126 * L[b[i]] + 0.7152 * L[b[i + 1]] + 0.0722 * L[b[i + 2]]; c++; }
      luma.log.push({ t: now, l: s / Math.max(1, c), depth: D.depth, env: D.env, glint: G.glint, prism: G.prism }); if (luma.log.length > 6000) luma.log.shift();
    }

    overlay(zoom, ang, breath, m);
    const rowGlow = rowSums(st.cur).map((b, kk) => b * (flat ? 1 : params.bandGains[kk] * (params.floor + (1 - params.floor) * levels[kk])));
    Object.assign(win.__qa, { preset: st.cur.name, genus: st.cur.genus, n: st.cur.n, morph: m, from: st.prev ? st.prev.name : null,
      bands: levels, flat, rowGlow, betti: rowSums(st.cur), bars, beats, floatOk, hold: holdOf(params.shapeRate), shapeRate: params.shapeRate,
      morphBeats: st.morphBeats, pop: st.popEnv, idx: st.idx,
      nobeat: { w, path, kick, snare, low: nb.low, swell: nb.swell, kickOnset: nb.kickOnset, ang, breath },
      beat: { g: BT.g, knob: params.beatKnob, fixed: params.beatGain, fake: qaBeatG, kickSize: BT.kickSize, pop: BT.pop, breath: BT.breath, glow: BT.glow, hueG: BT.hueG } });
    // #141 audio checks (#159 ruling): each row's glow per unit Betti number and gain, which should follow its band lane
    // (floor + (1 − floor)·L_k); 7 entries, null where the row has no cells (b_k = 0), its gain is 0, or a morph is running
    const betti = rowSums(st.cur);
    const rowNorm = Array.from({ length: 7 }, (_, k) => {
      const b = betti[k] || 0, g = flat ? 1 : params.bandGains[k];
      return st.prev || !(b > 0) || !(g > 0) ? null : rowGlow[k] / (b * g);
    });
    audio.logFrame({ rows: rowNorm, lanes: levels });
    frames++;
    if (now - lastFpsTime > 500) { fps = Math.round(frames * 1000 / (now - lastFpsTime)); frames = 0; lastFpsTime = now; }
    if (now - lastHud > 200) {
      lastHud = now;
      const s = metronome.playing ? '▶' : (metronome.ctx ? '■' : 'tap ▶ Play');
      hud.textContent = `Hodge Kaleidoscope · ${TITLE[st.cur.name](st.cur.genus)} · ${params.bpm} bpm · hold ${holdOf(params.shapeRate)} bar · ${s}\nbeat weight ${w.toFixed(2)} (${path}) · ${W}×${H} · ${fps} fps${floatOk ? '' : ' · no float buffers'}`;
    }
  }
  // numbers engraved on the fundamental cell, the corner label and the mirror labels
  function overlay(zoom, ang, breath, m) {
    const c = octx, OW = ov.width, OH = ov.height;
    c.clearRect(0, 0, OW, OH);
    const toScreen = (x, y) => {   // cell-local → overlay pixels (inverse of the shader's mapping)
      const ca = Math.cos(ang), sa = Math.sin(ang), wx = x * breath, wy = y * breath;
      const px = ca * wx + sa * wy, py = -sa * wx + ca * wy;   // the shader turned the screen by +ang (mat2(ca, sa, -sa, ca)), so turn back
      return [OW / 2 + px / (2 * zoom) * OH, OH / 2 - py / (2 * zoom) * OH];
    };
    const drawNums = (d, alpha) => {
      if (!d || alpha <= 0.01) return;
      const s = 1 / (d.n + 0.7);
      c.textAlign = 'center'; c.textBaseline = 'middle';
      for (let p = 0; p <= d.n; p++) for (let q = 0; q <= d.n; q++) {
        const [x, y] = toScreen((q - p) * s, (p + q - d.n) * s), h = d.h[p][q];
        const size = Math.max(10, OH / zoom * s * (h > 9 ? 0.16 : 0.2));
        c.font = `700 ${Math.round(size)}px ui-monospace, Menlo, monospace`;
        c.fillStyle = p === q ? `rgba(40,20,0,${0.85 * alpha})` : `rgba(255,248,235,${0.85 * alpha})`;
        if (h === 0) c.fillStyle = `rgba(230,220,255,${0.35 * alpha})`;
        c.fillText(String(h), x, y);
      }
    };
    drawNums(st.cur, m);
    drawNums(st.prev, 1 - m);
    const d = st.cur, b = rowSums(d), chi = b.reduce((s, x, k) => s + (k % 2 ? -x : x), 0);
    c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.font = `600 ${Math.round(OH / 30)}px ui-monospace, Menlo, monospace`; c.fillStyle = 'rgba(255,200,61,0.9)';
    c.fillText('16b · Hodge Kaleidoscope', OW * 0.03, OH * 0.07);
    c.font = `500 ${Math.round(OH / 44)}px ui-monospace, Menlo, monospace`; c.fillStyle = 'rgba(241,233,255,0.75)';
    c.fillText(`${TITLE[d.name](d.genus)} · Betti ${b.join(' ')} · χ = ${chi}`, OW * 0.03, OH * 0.115);
    c.textAlign = 'right'; c.fillStyle = 'rgba(182,255,26,0.8)'; c.fillText('exact', OW * 0.97, OH * 0.07);
    if (params.labels) {
      c.font = `500 ${Math.round(OH / 56)}px ui-monospace, Menlo, monospace`; c.fillStyle = 'rgba(255,200,61,0.7)';
      c.textAlign = 'center';
      let [x, y] = toScreen(0, 0.86); c.fillText('↔ Hodge symmetry  h^{p,q} = h^{q,p}', x, y);
      [x, y] = toScreen(0, -0.06); c.fillText('· 180° Serre duality  h^{p,q} = h^{n−p,n−q}', x, y + OH / 40);
      [x, y] = toScreen(0.74, 0.03); c.fillText('↕ both', x, y);
      c.fillStyle = 'rgba(120,150,255,0.6)'; [x, y] = toScreen(0, -0.86); c.fillText('outer mirrors: decoration (p4m tiling)', x, y);
    }
  }

  function init(g, opts = {}) {
    gl = g;
    ov = opts.overlay; octx = ov.getContext('2d'); hud = opts.hud || null; win = opts.win; AUDIO_SRC = opts.audioSrc || 'clock';
    canvas.width = opts.width; canvas.height = opts.height;
    floatOk = !!gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('OES_texture_float_linear');
    sceneProg = prog(SCENE_FS); fbProg = prog(FB_FS); showProg = prog(SHOW_FS);
    vao = gl.createVertexArray();
    HDR = floatOk ? { ifmt: gl.RGBA16F, type: gl.HALF_FLOAT } : { ifmt: gl.RGBA8, type: gl.UNSIGNED_BYTE };
  }
  function resize(w, h) { canvas.width = w; canvas.height = h; }
  function frame({ now, clock, audio: a, clockStart: t0 }) { metronome = clock; audio = a; clockStart = t0; draw(now); }
  // trigger 1 (bottom 1 / Z): next shape on the next beat; 2–4 are free
  function press(i) { if (i !== 1) return false; trigger(); return true; }
  const release = () => false;
  function reset() { spinPhase.sync(); }
  function dispose() {
    if (!gl) return;
    if (T) for (const x of [T.cur, T.a, T.b]) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); }
    for (const x of [sceneProg, fbProg, showProg]) if (x) gl.deleteProgram(x.p);
    if (vao) gl.deleteVertexArray(vao);
    T = null; gl = null;
  }

  const qa = {
    params, events, triggerLog, morphs, diveKey, check, measureRowGlow, rateTruths, morphSync, liveTruths, trigger, requestChange,
    // the dive and the glints (16-dive.js): state, stand-in knobs for tests, key D, the luminance probe
    get dive() { return { ...(st.diveView || {}), bursts: dive.bursts.map(b => ({ ...b })), pending: dive.pending ? { ...dive.pending } : null, armed: dive.armed,
      diveKnob: params.diveKnob, glintKnob: params.glintKnob, glintParam: params.glint, autoDrop: params.autoDrop }; },
    fakeKnob: (n, v) => { const k = Math.round(+n); if (!(k >= 1 && k <= 8)) return false; if (v === null || v === undefined) qaKnobs.delete(k); else qaKnobs.set(k, Math.max(0, Math.min(1, +v))); return true; },
    // the beat gain: a stand-in g for tests (null: clock.beatGain(?beatKnob) again)
    fakeBeatGain: g => { qaBeatG = g === null || g === undefined || !Number.isFinite(+g) ? null : Math.max(0, Math.min(Dive.C.G_MAX, +g)); return qaBeatG; },
    pressDive: () => { diveKey.held = true; return true; }, releaseDive: () => { diveKey.held = false; return true; },
    lumaProbe: on => { luma.on = !!on; if (on) luma.log = []; return luma.on; }, get lumaLog() { return luma.log; },
  };
  return { init, resize, frame, press, release, reset, dispose, qa };
}

// the #85 manifest in the newer scenes' shape. The page's own macro table (its MACROS: the param and its range) and
// its window.__modules stay on the page; these list the same four knobs, the trigger and the detail inputs
export const MACROS = [
  { slot: 'macro1', name: 'shapeRate', label: 'shape rate', default: 1, quantise: 'none' },            // snaps to the holds 8 · 4 · 2 · 1 · ½ bars
  { slot: 'macro2', name: 'spin', label: 'spin', default: (1 + 2) / 4, quantise: 'none' },              // -2 … 2 (1)
  { slot: 'macro3', name: 'tileRadius', label: 'tiles', default: (1.6 - 0.6) / (4 - 0.6), quantise: 'none' },   // 0.6 … 4 (1.6)
  { slot: 'macro4', name: 'trail', label: 'oil trails', default: 0.96 / 0.98, quantise: 'none' },       // 0 … 0.98 (0.96)
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'nextShape', label: 'next shape', key: 'Z', mode: 'tap', timing: 'beat', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
// controls, stage 1 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md; host/map.js reads it): what this scene can be told, as data.
// Beat first, then dive and glint (the page's own options, ?diveKnob and ?glintKnob), then MACROS as ranges and
// TRIGGERS as actions, under their names. The order is the scene's own layout: knob1-4 take the first four ranges
// unless the set's map says otherwise.
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  { name: 'dive', label: 'dive', kind: 'range', default: 0 },
  { name: 'glint', label: 'glints', kind: 'range', default: 0 },
  { name: 'shapeRate', label: 'shape rate', kind: 'range', default: 1 },
  { name: 'spin', label: 'spin', kind: 'range', default: 0.75 },
  { name: 'tileRadius', label: 'tiles', kind: 'range', default: 0.294118 },
  { name: 'trail', label: 'oil trails', kind: 'range', default: 0.979592 },
  { name: 'nextShape', label: 'next shape', kind: 'action' },
  // controls, stage 2: the page's D key (hold = dive in, release = burst) as a switch the host holds while the button is down
  { name: 'diveIn', label: 'dive (hold)', kind: 'switch', default: false, hold: true },
];
export const DETAIL = [
  { name: 'variant', type: 'long', values: ['auto', ...PRESET_NAMES], default: 'auto' },
  { name: 'genus', type: 'long', default: 2, min: 0, max: 6 },
  { name: 'goldBoost', type: 'float', default: 1, min: 0, max: 2 },
  { name: 'bandGains', type: 'float[7]', default: [1, 1, 1, 1, 1, 1, 1], min: 0, max: 2 },
];
export { PRESET_NAMES, AUTO, HOLDS, holdOf, hodge, TITLE, TABLE, BETTI, EULER, rowCells, rowSums, NoBeat, autoOrder, newSched, schedStep, simulate };
const scene = createScene();
export default {
  ...scene,
  inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL],
  macros: MACROS, triggers: TRIGGERS,
};

// ---------- the scene host's adapter (scene.html?s=16-hodge-kaleidoscope; host/adapters.js has the shape) ----------
// Copied from 16-hodge-kaleidoscope.html (deleted in stage 2's clean-up; frozen-hodge.test.mjs): its URL options (into
// the scene's params, as the page reads them), the numbers overlay (#ov), the keys [ ] T D, its macro table and its own
// __qa rows. The scene keeps its own params, its HUD line (it writes the HUD itself) and its beats; the host's params
// share the clock's settings with it (bpm, bpb, muted, labels, the drum patterns), so the clock, the BPM slider and
// Mute read and write the scene's. One host per page, so the page's state lives here, set by setup and read by the
// seams. No seed: nothing is random.
let page = null;
// the page's #85 macro table: macro N → the param and its range
const PAGE_MACROS = { macro1: ['shapeRate', 0, 1], macro2: ['spin', -2, 2], macro3: ['tileRadius', 0.6, 4], macro4: ['trail', 0, 0.98] };
const PAGE_SLIDERS = { genus: 0, tileRadius: 2, spin: 2, goldBoost: 2, trail: 2, floor: 2, shapeRate: 2, bpm: 0 };
const SHARED_SETTINGS = ['bpm', 'bpb', 'muted', 'labels', 'kick', 'snare', 'hat'];
// the host's macro sliders show the scene's four params (the page's sync)
function pageSync() {
  if (!page || !page.ctx) return;
  const { params } = page;
  Object.keys(PAGE_MACROS).forEach((key, i) => { const [name, lo, hi] = PAGE_MACROS[key]; page.hostParams.macro[i] = Math.max(0, Math.min(1, (params[name] - lo) / (hi - lo))); });
  page.ctx.sync();
}
// setMacro(1..4 or 'macro1'..'macro4', v 0–1) → the param's new value (the page's #85 knob QA hook)
function pageSetMacro(m, v) {
  const params = page.params;
  const key = typeof m === 'number' ? `macro${m}` : m; if (!PAGE_MACROS[key]) return null;
  const [name, lo, hi] = PAGE_MACROS[key]; params[name] = lo + (hi - lo) * Math.max(0, Math.min(1, v)); pageSync(); return params[name];
}
const pageMacroValue = key => { const [name, lo, hi] = PAGE_MACROS[key]; return (page.params[name] - lo) / (hi - lo); };
export const HOST = {
  title: '16b · Hodge Kaleidoscope', hudName: '16b hodge kaleidoscope', surface: 'kaleidoscope',
  theme: { text: '#f1e9ff', h3: '#c7b6e8', label: '#c7b6e8', border: '#3b2a5c', button: '#191233', on: '#5b2a6b', onBorder: '#ff1f8e', link: '#ffc83d' },
  drop: [16, 0], lanes: BEAT_LANES, knobs: {}, macroAliases: [], detail: [],
  // the scene reads audio.readEnergy() itself once a frame (as the page did): the host loop must not step it again (#482)
  ownEnergy: true,
  setup({ q, win, doc, params: hostParams, scene }) {
    // no musical drop (the user, 10 Dec: the box gates a hosted page as a new scene): the burst comes from the dive knob
    // or ?autoDrop's low-band return, nothing at a section bar, and __qaShift moves nothing it draws. So no
    // __qaNextDrop and no __qa.forceDrop (panic.js's rAF attach then finds none; with both a hook and noDrop the box
    // would keep the hook), and __qa.noDrop = true: the drop row reads "not measured"
    delete win.__qaNextDrop; win.__qa = win.__qa || {}; delete win.__qa.forceDrop; win.__qa.noDrop = true;
    const S = scene.qa, params = S.params;
    // the page's URL options, as the page reads them (into the scene's params)
    const pick = q('variant') || q('preset');
    if (pick && (pick === 'auto' || PRESET_NAMES.includes(pick))) params.preset = pick;
    if (HOLDS.includes(parseFloat(q('hold')))) params.shapeRate = HOLDS.indexOf(parseFloat(q('hold'))) / 4;
    if (parseInt(q('autoTrigger'), 10) > 0) params.autoTrigger = parseInt(q('autoTrigger'), 10);
    for (const key of Object.keys(PAGE_MACROS)) { const v = parseFloat(q(key)); if (Number.isFinite(v)) { const [name, lo, hi] = PAGE_MACROS[key]; params[name] = lo + (hi - lo) * Math.max(0, Math.min(1, v)); } }   // ?macro1=0..1
    for (const key of Object.keys(PAGE_SLIDERS)) { const v = parseFloat(q(key)); if (Number.isFinite(v)) params[key] = v; }
    params.genus = Math.max(0, Math.min(6, Math.round(params.genus)));
    if (q('bands') === 'flat') params.bands = 'flat';
    if (q('labels') === '0') params.labels = false;
    if (q('bandGains')) { const g = q('bandGains').split(',').map(Number); if (g.length === 7 && g.every(Number.isFinite)) params.bandGains = g; }
    params.muted = q('muted') === '1';
    // the dive and the glints (all off by default)
    const knobArg = k => { const n = parseInt(q(k), 10); return n >= 1 && n <= 8 ? n : 0; }, unit = k => { const v = parseFloat(q(k)); return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0; };
    Object.assign(params, { diveKnob: knobArg('diveKnob'), glintKnob: knobArg('glintKnob'), dive: unit('dive'), glint: unit('glint'), autoDrop: q('autoDrop') === '1',
      prismHold: q('prismHold') === '1', burstEvery: Math.max(0, parseInt(q('burstEvery'), 10) || 0) });
    // the beat gain: ?beatKnob=N (default 1) for clock.beatGain(N), ?beatGain=0..3 a fixed g (stills)
    params.beatKnob = knobArg('beatKnob') || 1;
    params.beatGain = Number.isFinite(parseFloat(q('beatGain'))) ? Math.max(0, Math.min(Dive.C.G_MAX, parseFloat(q('beatGain')))) : null;
    // the clock's settings are the host's params: these read and write the scene's, as the page's clock did
    for (const k of SHARED_SETTINGS) Object.defineProperty(hostParams, k, { get: () => params[k], set: v => { params[k] = v; }, configurable: true, enumerable: true });
    // the numbers overlay: a 2D canvas over the scene's (the page's <canvas id="ov">, pointer-events: none), and the
    // HUD element: the scene draws both, so init gets them, the window and ?audio=, as the page passed them
    const canvas = doc.getElementById('c'), wrap = doc.getElementById('wrap'), hud = doc.getElementById('hud');
    const ov = doc.createElement('canvas'); ov.id = 'ov'; ov.style.pointerEvents = 'none';
    if (wrap) { if (hud && typeof wrap.insertBefore === 'function') wrap.insertBefore(ov, hud); else wrap.appendChild(ov); }
    const init = scene.init, audioSrc = q('audio') || 'clock';
    scene.init = (gl, o) => init(gl, { ...o, overlay: ov, hud, win, audioSrc });
    page = { win, params, hostParams, scene, S, canvas, ov, hud, ctx: null };
    // shape rate one step slower / faster, T (Z is the host's trigger key), D held: the page's keys
    const { trigger, diveKey } = S;
    const stepRate = d => { params.shapeRate = Math.max(0, Math.min(4, Math.round(params.shapeRate * 4) + d)) / 4; pageSync(); };
    win.addEventListener('keydown', e => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target && (e.target.tagName === 'TEXTAREA' || (e.target.tagName === 'INPUT' && e.target.type === 'text'))) return;
      if (e.key === '[') { e.preventDefault(); stepRate(-1); }
      else if (e.key === ']') { e.preventDefault(); stepRate(1); }
      else if (e.key === 't' || e.key === 'T') { e.preventDefault(); trigger(); }
      else if (e.key === 'd' && !e.shiftKey) { e.preventDefault(); diveKey.held = true; }   // D: hold = dive in, release = burst (B is panic.js's blackout; Shift+D is the clock's x2)
    });
    win.addEventListener('keyup', e => { if (e.key === 'd' || e.key === 'D') diveKey.held = false; });
    win.addEventListener('blur', () => { diveKey.held = false; });
    return null;
  },
  // controls, stage 2: the held dive on a controller button, as the D key holds it
  set(name, on) { if (name !== 'diveIn') return false; if (on) page.S.pressDive(); else page.S.releaseDive(); return true; },
  // the macro sliders (and the host's setMacro) set the page's params through its macro table
  controls(ctx) {
    page.ctx = ctx;
    pageSync();
    return { event(ev) { if (ev.type === 'macro') { pageSetMacro(ev.i, ev.v); return true; } return false; } };
  },
  // the page's frame: its resize() sized the overlay (the host has sized the canvas), then the scene's frame with the
  // clock, audio-in and the time ▶ Play was pressed
  beforeFrame(input, { clock, audio, state }) {
    const { win, canvas, ov } = page;
    const dpr = Math.min(win.devicePixelRatio || 1, 2);
    // the numbers overlay is redrawn every frame: at most 1920 px wide (CSS scales it), a 4K 2D canvas cost slow frames
    const os = Math.min(Math.min(dpr, 1.5), 1920 / Math.max(1, canvas.clientWidth));
    const ow = Math.round(canvas.clientWidth * os), oh = Math.round(canvas.clientHeight * os);
    if (ov.width !== ow || ov.height !== oh) { ov.width = ow; ov.height = oh; }
    return { now: input.now, clock, audio, clockStart: state.clockStart };
  },
  // the scene writes the HUD line itself (as on the page): the host's write keeps it
  hud: () => '',
  hudLine: () => page.hud.textContent,
  qa: () => ({}),
  // the page's own rows, after the host's (the same names: the page's win); bars, beats and beat are the scene's,
  // written by its draw (Object.assign: plain fields, not the host's getters)
  qaTail: ({ S }) => {
    const { params, triggerLog, trigger, check, measureRowGlow, rateTruths, morphs, morphSync, liveTruths } = S;
    return {
      bars: undefined, beats: undefined, beat: undefined,
      presets: PRESET_NAMES, hodge, table: TABLE, betti: BETTI, euler: EULER, check, measureRowGlow, rowSums,
      holds: HOLDS, auto: AUTO, autoOrder, trigger, setShapeRate: v => { params.shapeRate = Math.max(0, Math.min(1, v)); pageSync(); return holdOf(params.shapeRate); },
      setMacro: pageSetMacro, setKnob: pageSetMacro,
      get macros() { return Object.fromEntries(Object.entries(PAGE_MACROS).map(([m, [name, lo, hi]]) => [m, { name, min: lo, max: hi, value: pageMacroValue(m), param: params[name] }])); },
      get knobs() { return this.macros; },
      press: b => { if (b === 1 || b === 'button1' || b === 'trigger') { trigger(); return true; } return false; },
      triggers: [{ slot: 1, name: 'next shape', key: 'Z', does: 'next shape on the next beat' }], triggerLog,
      pressTrigger: (i, holdMs = 0) => { if (i !== 1) return false; trigger(); return true; },
      simulate, rateTruths, morphs, morphSync, liveTruths,
      rowBands: [0, 1, 2, 3, 4, 5, 6],
      get dive() { return S.dive; }, fakeKnob: S.fakeKnob, fakeBeatGain: S.fakeBeatGain, pressDive: S.pressDive, releaseDive: S.releaseDive,
      lumaProbe: S.lumaProbe, get lumaLog() { return S.lumaLog; },
    };
  },
};
