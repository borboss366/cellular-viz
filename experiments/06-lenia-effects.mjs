// 06 · Lenia + effects: the scene, lifted out of 06-lenia-effects.html (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, stage 2,
// tier 3, step 1; the page was deleted in stage 2's clean-up, 11 Dec; git show
// 66f5b9b:experiments/06-lenia-effects.html). The code is the page's script, moved and not changed; the page's header
// said what the scene does and listed its URL options. The page keeps its HTML, its panel and keys, the shared clock
// and audio input, the HUD and the frame loop, and calls this module:
//   scene.init(gl, { size, lights, aStep, aFloor, aKick, aFall, aCut })   the GL setup (programs, state textures,
//                                     Auto's read-back target, the kernel texture); throws with the page's message
//   scene.seed(count)                 Orbiums on a fresh field (0 clears it); scene.resize(w, h) the trail textures
//   scene.frame({ now, clock, audio })   one frame: the lanes (clock.js and audio-in.js, blended by no-beat mode), the
//                                     mappings, Auto, the Lenia step, the bulge and the draw; then scene.qa.nobeat,
//                                     .beat and .lights hold this frame's __qa rows and scene.qa.view the HUD's numbers
//   scene.press(i) / release(i)       TRIGGERS: 1 the beat lights, 2 reset, 3 clear
//   scene.params, .auto, .maps, .pointer, .activePointers, .palDrift   the live settings the page's panel changes
//   scene.reset()                     ▶ Play: the palette drift starts on the beat again (the scene host's Play)
// 06-beat.js is a classic (UMD) script: imported here for its side effect, it sets globalThis.LeniaBeat, which this
// module reads (the page keeps its own <script src> too). scene.html?s=06-lenia-effects runs it through HOST below.
import './06-beat.js';

// kick → blob fires when the kick envelope rises past this. A downbeat (vel 1) stays above
// 0.75 for ~35 ms, so even a 30 fps frame catches it; other kicks (vel 0.7) peak at ~0.61.
const STRONG_KICK = 0.75;

// Bert Chan's Orbium unicaudatus, 20×20, for R 13 T 10 μ 0.15 σ 0.015.
const ORBIUM = [
  [0,0,0,0,0,0,0.1,0.14,0.1,0,0,0.03,0.03,0,0,0.3,0,0,0,0],
  [0,0,0,0,0,0.08,0.24,0.3,0.3,0.18,0.14,0.15,0.16,0.15,0.09,0.2,0,0,0,0],
  [0,0,0,0,0,0.15,0.34,0.44,0.46,0.38,0.18,0.14,0.11,0.13,0.19,0.18,0.45,0,0,0],
  [0,0,0,0,0.06,0.13,0.39,0.5,0.5,0.37,0.06,0,0,0,0.02,0.16,0.68,0,0,0],
  [0,0,0,0.11,0.17,0.17,0.33,0.4,0.38,0.28,0.14,0,0,0,0,0,0.18,0.42,0,0],
  [0,0,0.09,0.18,0.13,0.06,0.08,0.26,0.32,0.32,0.27,0,0,0,0,0,0,0.82,0,0],
  [0.27,0,0.16,0.12,0,0,0,0.25,0.38,0.44,0.45,0.34,0,0,0,0,0,0.22,0.17,0],
  [0,0.07,0.2,0.02,0,0,0,0.31,0.48,0.57,0.6,0.57,0,0,0,0,0,0,0.49,0],
  [0,0.59,0.19,0,0,0,0,0.2,0.57,0.69,0.76,0.76,0.49,0,0,0,0,0,0.36,0],
  [0,0.58,0.19,0,0,0,0,0,0.67,0.83,0.9,0.92,0.87,0.12,0,0,0,0,0.22,0.07],
  [0,0,0.46,0,0,0,0,0,0.7,0.93,1,1,1,0.61,0,0,0,0,0.18,0.11],
  [0,0,0.82,0,0,0,0,0,0.47,1,1,0.98,1,0.96,0.27,0,0,0,0.19,0.1],
  [0,0,0.46,0,0,0,0,0,0.25,1,1,0.84,0.92,0.97,0.54,0.14,0.04,0.1,0.21,0.05],
  [0,0,0,0.4,0,0,0,0,0.09,0.8,1,0.82,0.8,0.85,0.63,0.31,0.18,0.19,0.2,0.01],
  [0,0,0,0.36,0.1,0,0,0,0.05,0.54,0.86,0.79,0.74,0.72,0.6,0.39,0.28,0.24,0.13,0],
  [0,0,0,0.01,0.3,0.07,0,0,0.08,0.36,0.64,0.7,0.64,0.6,0.51,0.39,0.29,0.19,0.04,0],
  [0,0,0,0,0.1,0.24,0.14,0.1,0.15,0.29,0.45,0.53,0.52,0.46,0.4,0.31,0.21,0.08,0,0],
  [0,0,0,0,0,0.08,0.21,0.21,0.22,0.29,0.36,0.39,0.37,0.33,0.26,0.18,0.09,0,0,0],
  [0,0,0,0,0,0,0.03,0.13,0.19,0.22,0.24,0.24,0.23,0.18,0.13,0.05,0,0,0,0],
  [0,0,0,0,0,0,0,0,0.02,0.06,0.08,0.09,0.07,0.05,0.01,0,0,0,0,0],
];

// Presets are grooves; the Lenia rule stays Orbium. Patterns are 16 steps of 16th
// notes, x = hit, anything else = rest; a bar of n beats uses the first 4n steps.
const PRESETS = {
  four:  { bpm: 120, bpb: 4, swing: 0,    kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' },
  break: { bpm: 96,  bpb: 4, swing: 0.15, kick: 'x.....x...x.....', snare: '....x.......x..x', hat: 'x.xxx.x.x.xxx.x.' },
  half:  { bpm: 140, bpb: 4, swing: 0,    kick: 'x.........x.....', snare: '........x.......', hat: 'x.x.x.x.x.x.x.x.' },
  waltz: { bpm: 90,  bpb: 3, swing: 0.1,  kick: 'x...............', snare: '....x...x.......', hat: 'x.x.x.x.x.x.....' },
};

const PALETTE = ['#040215', '#4c02a1', '#b52f8c', '#f68f44', '#f0f921'];   // plasma-like, dark → light

// Looks: all five effects at once. Starting guesses, to be ranked with qa/harness.html.
const LOOKS = {
  clean:  { fxBloom: 0,    fxBloomBeat: 0, fxEmboss: 0,   fxSheen: 0,   fxPal: 0, fxPalDrift: 0, fxZoom: 1,     fxDecay: 0,    fxBulge: 0 },
  glow:   { fxBloom: 0.6,  fxBloomBeat: 1, fxEmboss: 0,   fxSheen: 0,   fxPal: 1, fxPalDrift: 1, fxZoom: 1,     fxDecay: 0,    fxBulge: 0 },
  chrome: { fxBloom: 0.25, fxBloomBeat: 1, fxEmboss: 0.7, fxSheen: 0.6, fxPal: 2, fxPalDrift: 0, fxZoom: 1,     fxDecay: 0,    fxBulge: 0 },
  dream:  { fxBloom: 0.4,  fxBloomBeat: 1, fxEmboss: 0,   fxSheen: 0,   fxPal: 3, fxPalDrift: 1, fxZoom: 1.012, fxDecay: 0.96, fxBulge: 0 },
  pulse:  { fxBloom: 0.5,  fxBloomBeat: 1, fxEmboss: 0.3, fxSheen: 0.3, fxPal: 4, fxPalDrift: 1, fxZoom: 1.006, fxDecay: 0.9,  fxBulge: 0.5 },
};
const FX_FLAGS = ['fxBloomBeat', 'fxPalDrift'];   // 0/1 effects, toggled by buttons   // fill/thin: Auto's cover band, %
export const AUTO_URL = { aStep: 'sigmaStep', aFloor: 'sigmaFloor', aKick: 'fallKick', aFall: 'fallRate', aCut: 'cutRadius' };

const BEAT_LANES = ['kick', 'snare', 'hat'];   // kick → μ and blobs, snare → flash and light, hat → shimmer
// ---------- no-beat mode (apartment MVP Task 3; audio-in's beat weight and energy, #230) ----------
// Every beat-locked effect here is mix = w·beat + (1 − w)·energy, w = A.beatWeight from audio.read() (0 = no confident
// beat; it ramps over one bar, never jumps). The energy stand-ins come from the music itself (A.energy):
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

// Fullscreen triangle generated from gl_VertexID, so no vertex buffers are needed.
const VERT = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// One Lenia step, plus the finger brush (a capsule uBrush.xy → uBrush.zw) and the kick blob.
// State: r = A, g = trail (fading max of A, for looks), b = U (kept for the glow),
//        a = activity |ΔA| / dt from the rule alone (read back by Auto).
const SIM = `#version 300 es
precision highp float;
uniform sampler2D uState;
uniform sampler2D uKernel;  // (2R+1)² weights, already normalised to sum 1
uniform int uR;
uniform float uMu, uSigma, uDt;
uniform vec4 uBrush;        // finger segment endpoints in texels
uniform float uBrushR;      // finger brush radius in texels, 0 = not drawing
uniform float uErase;       // 1 = finger erases
uniform vec4 uBlob;         // kick blob: centre xy, radius, 0 = none
uniform vec4 uCut;          // Auto's hole when crowded: centre xy, radius, 0 = none
uniform float uSeed;        // changes every frame so painted noise differs
out vec4 outColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// Offset from c to the nearest copy of the point p on the torus.
vec2 torusDelta(vec2 p, vec2 c, vec2 size) {
  vec2 q = p - c;
  return q - size * round(q / size);
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 s = textureSize(uState, 0);
  vec2 size = vec2(s);
  vec2 c = texelFetch(uState, p, 0).rg;

  // U = K * A, skipping the corners of the square where the ring is zero.
  float u = 0.0;
  for (int dy = -uR; dy <= uR; dy++) {
    int w = int(sqrt(float(uR * uR - dy * dy)));
    for (int dx = -w; dx <= w; dx++) {
      float k = texelFetch(uKernel, ivec2(dx + uR, dy + uR), 0).r;
      u += k * texelFetch(uState, (p + ivec2(dx, dy) + s) % s, 0).r;
    }
  }

  // Polynomial growth: 2·max(0, 1 − (U−μ)²/(9σ²))⁴ − 1
  float d = (u - uMu) / uSigma;
  float bump = max(0.0, 1.0 - d * d / 9.0);
  float growth = 2.0 * bump * bump * bump * bump - 1.0;
  float a = clamp(c.r + uDt * growth, 0.0, 1.0);
  float activity = uDt > 0.0 ? abs(a - c.r) / uDt : 0.0;   // before brush and blob on purpose

  if (uBrushR > 0.0) {
    vec2 q = torusDelta(gl_FragCoord.xy, uBrush.xy, size);
    vec2 e = uBrush.zw - uBrush.xy;
    float h = clamp(dot(q, e) / max(dot(e, e), 1e-6), 0.0, 1.0);
    float inside = 1.0 - smoothstep(uBrushR * 0.6, uBrushR, length(q - e * h));
    if (uErase > 0.5) a *= 1.0 - inside;
    else a = max(a, inside * hash(gl_FragCoord.xy + uSeed));
  }

  if (uBlob.z > 0.0) {   // soft noisy disc: full noise in the middle, fading to the rim
    float r = length(torusDelta(gl_FragCoord.xy, uBlob.xy, size)) / uBlob.z;
    float inside = 1.0 - smoothstep(0.4, 1.0, r);
    a = max(a, inside * hash(gl_FragCoord.xy + uSeed + 17.0));
  }

  if (uCut.z > 0.0) {    // soft hole: empty in the middle, untouched past the rim
    float r = length(torusDelta(gl_FragCoord.xy, uCut.xy, size)) / uCut.z;
    a *= smoothstep(0.5, 1.0, r);
  }

  float trail = max(a, c.g * (uDt > 0.0 ? 0.9 : 1.0));
  outColor = vec4(a, trail, u, activity);
}`;

// Auto: average 4×4 blocks of the state into a (SIZE/4)² 8-bit texture we can read back.
// r = mean A, g = sqrt(mean activity) (sqrt keeps small values above 8-bit rounding),
// b = share of cells with A > 0.1 (cover).
const STATS = `#version 300 es
precision highp float;
uniform sampler2D uState;
out vec4 outColor;
void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * 4;
  vec3 sum = vec3(0.0);
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
    vec4 v = texelFetch(uState, base + ivec2(x, y), 0);
    sum += vec3(v.r, v.a, step(0.1, v.r));
  }
  sum /= 16.0;
  outColor = vec4(sum.x, sqrt(min(sum.y, 1.0)), sum.z, 1.0);
}`;

// Colour max(A, faded trail) through the gradient, then the lane effects and the
// five post effects. Draws into a feedback texture (for the trails), copied to screen.
// uKick..uPad are 0..1 lane levels already multiplied by their mapping toggles;
// uBeatPhase / uBarPhase are 0→1 saws, passed for mappings to come.
const DRAW = `#version 300 es
precision highp float;
uniform sampler2D uState;
uniform sampler2D uPrev;     // last frame, for the trails (8-bit, linear filtered)
uniform vec3 uPal[5];
uniform float uKick, uSnare, uHat, uPad, uBeatPhase, uBarPhase;
uniform float uTime;
uniform float uBloom;        // bloom strength, already pumped by the kick
uniform float uBloomBase;    // the same with no kick pump (fxBloom): the backbeat hold's "no pump" colour
uniform float uBackbeat;     // the backbeat hold's switch (06-beat.js backbeatStep): 1 on, 0 off (today's)
uniform float uEmboss, uSheen, uLight;   // uLight: light angle, radians
uniform float uPalId, uPalPhase;
uniform float uZoom, uDecay; // trails
uniform vec3 uSpot, uSpotCol; // beat lights: spot centre xy (uv) and amp; its colour (06-beat.js limits both)
in vec2 vUv;
out vec4 outColor;

vec3 fetchAt(ivec2 p) {
  ivec2 s = textureSize(uState, 0);
  return texelFetch(uState, (p + s) % s, 0).rgb;
}

// Manual bilinear filter (float textures are not always filterable on phones).
vec3 sampleAt(vec2 t) {
  t -= 0.5;
  ivec2 i = ivec2(floor(t));
  vec2 f = fract(t);
  vec3 v00 = fetchAt(i), v10 = fetchAt(i + ivec2(1, 0));
  vec3 v01 = fetchAt(i + ivec2(0, 1)), v11 = fetchAt(i + ivec2(1, 1));
  return mix(mix(v00, v10, f.x), mix(v01, v11, f.x), f.y);
}

vec3 palette(float t) {
  t = clamp(t, 0.0, 1.0) * 4.0;
  vec3 c = uPal[0];
  for (int i = 0; i < 4; i++) c = mix(c, uPal[i + 1], clamp(t - float(i), 0.0, 1.0));
  return c;
}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// Rotate a colour's hue by angle a (radians) around the grey axis.
vec3 hueRotate(vec3 c, float a) {
  vec3 k = vec3(0.57735);
  return c * cos(a) + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - cos(a));
}

// Cosine palettes (Inigo Quilez): a + b·cos(2π(c·t + d)). Faded to black near t = 0
// so the empty background stays dark.
vec3 cosPal(float t) {
  vec3 a = vec3(0.5), b = vec3(0.5), c = vec3(1.0), d;
  int id = int(uPalId + 0.5);
  if (id == 1)      d = vec3(0.00, 0.33, 0.67);                          // rainbow
  else if (id == 2) d = vec3(0.00, 0.10, 0.20);                          // steel
  else if (id == 3) { c = vec3(1.0, 1.0, 0.5); d = vec3(0.80, 0.90, 0.30); }   // candy
  else if (id == 4) { c = vec3(2.0, 1.0, 0.0); d = vec3(0.50, 0.20, 0.25); }   // acid
  else { a = vec3(0.8, 0.5, 0.4); b = vec3(0.2, 0.4, 0.2); c = vec3(2.0, 1.0, 1.0); d = vec3(0.0, 0.25, 0.25); }  // ember
  return (a + b * cos(6.2831853 * (c * t + d + uPalPhase))) * smoothstep(0.0, 0.2, t);
}
vec3 baseColour(float t) { return uPalId < 0.5 ? palette(t) : cosPal(t); }
// @BACKBEAT_GLSL

void main() {
  vec2 tc = vUv * vec2(textureSize(uState, 0));
  vec3 v = sampleAt(tc);
  float t = max(v.r, 0.35 * v.g);           // trail shows as faint mass
  vec3 col = baseColour(pow(t, 0.8));

  // 2 emboss + sheen: A as a height map, lit from angle uLight; sheen is the highlight.
  if (uEmboss > 0.0 || uSheen > 0.0) {
    float hx = sampleAt(tc + vec2(1.0, 0.0)).r - sampleAt(tc - vec2(1.0, 0.0)).r;
    float hy = sampleAt(tc + vec2(0.0, 1.0)).r - sampleAt(tc - vec2(0.0, 1.0)).r;
    vec3 n = normalize(vec3(-hx * 4.0, -hy * 4.0, 1.0));
    vec3 L = normalize(vec3(cos(uLight), sin(uLight), 1.2));
    float diff = dot(n, L);
    float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 20.0);
    col = mix(col, col * (0.45 + 0.75 * diff), uEmboss);
    col += uSheen * spec * (0.7 + 0.6 * uHat) * smoothstep(0.02, 0.2, t);
    vec2 e = vUv - 0.5;
    col *= 1.0 - uEmboss * 0.8 * dot(e, e);   // vignette
  }

  // 1 bloom: U (v.b) is A blurred by the ring kernel, so it doubles as a glow.
  vec3 noPump = col + baseColour(0.85) * smoothstep(0.03, 0.35, v.b) * uBloomBase * 0.6;
  col += baseColour(0.85) * smoothstep(0.03, 0.35, v.b) * uBloom * 0.6;

  // hat: fast sparkle on the mass, new noise every frame
  float n = hash(floor(tc * 2.0) + fract(uTime) * 100.0);
  float sparkle = 1.0 + uHat * 0.6 * (n - 0.5) * smoothstep(0.05, 0.4, t);
  col *= sparkle;
  noPump *= sparkle;

  // snare: brightness flash plus a glow from U (a ring-blurred copy of A, a free bloom)
  float glow = smoothstep(0.02, 0.3, v.b);
  vec3 pumpOnly = col;
  col = col * (1.0 + 0.5 * uSnare) + palette(0.8) * glow * 0.7 * uSnare;
  // a snare on a pumped bloom (the backbeat): the two add no more light than the larger alone (06-beat.js)
  if (uBackbeat > 0.0 && uSnare > 0.0 && uBloom > uBloomBase)
    col = backbeatHold(noPump, pumpOnly, noPump * (1.0 + 0.5 * uSnare) + palette(0.8) * glow * 0.7 * uSnare, col);

  // pad: slow hue drift, up to ±0.8 rad over the LFO
  col = hueRotate(col, (uPad - 0.5) * 1.6);

  // beat lights (?lights=1 or the switch, off in the set): a soft neon spot on the mass only, never the dark ground
  if (uSpot.z > 0.0) {
    vec2 d = vUv - uSpot.xy;
    float sw = uSpot.z * exp(-dot(d, d) / 0.045) * smoothstep(0.05, 0.35, t);
    col = mix(min(col, vec3(1.0)), uSpotCol * 0.85, sw);   // toward the spot colour, never above 0.85: no white
  }

  // 4 trails: the last frame, zoomed about the centre and faded, under the new one.
  vec3 echo = texture(uPrev, 0.5 + (vUv - 0.5) / uZoom).rgb * uDecay;
  col = max(clamp(col, 0.0, 1.0), echo);

  outColor = vec4(col, 1.0);
}`;

// Copies the feedback texture to the screen.
const COPY = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
in vec2 vUv;
out vec4 outColor;
void main() { outColor = vec4(texture(uSrc, vUv).rgb, 1.0); }`;

// 5 kick bulge: stretch the whole state outward from the centre by factor (1 + uK).
const WARP = `#version 300 es
precision highp float;
uniform sampler2D uState;
uniform float uK;
out vec4 outColor;
vec4 cell(ivec2 p) {
  ivec2 s = textureSize(uState, 0);
  return texelFetch(uState, (p + s) % s, 0);   // p is never below -1 here
}
void main() {
  vec2 size = vec2(textureSize(uState, 0));
  vec2 src = size * 0.5 + (gl_FragCoord.xy - size * 0.5) / (1.0 + uK) - 0.5;
  ivec2 i = ivec2(floor(src));
  vec2 f = fract(src);
  outColor = mix(mix(cell(i), cell(i + ivec2(1, 0)), f.x),
                 mix(cell(i + ivec2(0, 1)), cell(i + ivec2(1, 1)), f.x), f.y);
}`;


export function createScene() {
  let gl = null, SIZE = 256, BRUSH = 10, STATS_SIZE = 64;
  const canvas = { width: 1, height: 1 };   // the size the page's resize() gave (the draw's viewport)
  let metronome = null, audio = null, lights = null;   // the frame's clock and audio input, the page's beat lights
  const fail = msg => { throw new Error(msg); };
  const params = { preset: 'four', bpm: 120, bpb: 4, swing: 0, human: 0,
                   kick: '', snare: '', hat: '', padBars: 1, muted: false,
                   R: 13, T: 10, mu: 0.15, sigma: 0.015, paused: false,
                   fill: 10, thin: 40, refill: 3, hudShort: false,
                   look: 'glow', fxBloom: 0, fxBloomBeat: 0, fxEmboss: 0, fxSheen: 0,
                   fxPal: 0, fxPalDrift: 0, fxZoom: 1, fxDecay: 0, fxBulge: 0 };

  // Auto keeps the field alive (see the comment at the top). sigma is the base σ the rule uses.
  const AUTO = { hysteresis: 0.10,   // crowded stays on until cover drops 10 points
                 frozen: 0.025, frozenSecs: 3, smoothSecs: 2,   // frozen: still rings read ~1%
                 sigmaStep: 0.0002, sigmaFloor: 0.5,   // step per check (4×/s); floor: fraction of slider σ
                 fallKick: 0.1,   // falling: σ jumps up by this fraction of the slider σ
                 fallRate: 0.04,   // cover lost per second that counts as falling
                 cutRadius: 0.12, cutEverySecs: 2, checkEvery: 15 };   // cutRadius: fraction of the grid
  const auto = { on: true, sigma: 0.015, mass: 0, cover: 0, coverSmooth: 0, activity: 0,
                 crowded: false, cutting: false, frozenSince: null, sparseSince: null, lastCheck: 0, lastCut: 0, cuts: 0, drops: 0,
                 prevCover: -1, rate: 0, lastDrop: 0,   // rate: smoothed change of cover per second
                 pendingBlob: 0, pendingReseed: 0, pendingAt: 0, note: '', noteUntil: 0 };   // pending*: counts

  const maps = { mKickMu: false, mKickBlob: true, mSnareFlash: true,
                 mHatShimmer: true, mPadHue: true, mPadSigma: false };   // which mappings are on

  // What the visuals read: lane levels (audio-in), beat and bar phase and the pad LFO over padBars bars (the clock).
  const lanes = {
    read() {
      const C = metronome.read(), A = audio.read();   // beats and phase from the clock, lanes from audio-in
      const w = Number.isFinite(A.beatWeight) ? A.beatWeight : 1;   // no-beat mode (below)
      nb.step(A.energy || audio.energy, w, performance.now() / 1000);
      const out = { kick: A.kick, snare: A.snare, hat: A.hat, pad: 0, beatPhase: 0, barPhase: 0, clock: C, w };
      if (C.beats >= 0) {
        out.beatPhase = C.phase;
        out.barPhase = C.bars - Math.floor(C.bars);
        const bar = Math.floor(C.bars) % params.padBars;
        out.pad = 0.5 - 0.5 * Math.cos(2 * Math.PI * (bar + out.barPhase) / params.padBars);
      }
      // the blend: every mapping reads these, so each goes w·(the clock's lane) + (1 − w)·(the music's stand-in);
      // beat keeps the clock's own values (the palette's bar steps). beatPhase / barPhase reach no mapping yet.
      out.beat = { kick: out.kick, snare: out.snare, hat: out.hat, pad: out.pad };
      out.kick = NoBeat.mix(w, out.kick, nb.kick); out.snare = NoBeat.mix(w, out.snare, nb.snare);
      out.hat = NoBeat.mix(w, out.hat, nb.hat); out.pad = NoBeat.mix(w, out.pad, nb.swell);
      return out;
    },
  };

  // the beat gain (06-beat.js): QA's stand-in g (null: clock.beatGain(?beatKnob) again)
  let qaBeatG = null;
  const fakeBeatGain = g => { qaBeatG = g === null || g === undefined || !Number.isFinite(+g) ? null : Math.max(0, Math.min(LeniaBeat.C.G_MAX, +g)); return qaBeatG; };

  const nb = NoBeat.lanes();
  // palette drift: the pad plus a step on every bar on the clock; at w = 0 the same 0.17 per bar at the clock's tempo,
  // × (0.5 + loudness), without the steps, plus the swell's moves
  const palDrift = NoBeat.phase(null);

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) fail('Shader error:\n' + gl.getShaderInfoLog(s));
    return s;
  }

  function program(fragSrc) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fragSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) fail('Link error:\n' + gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(p, i).name.replace('[0]', '');
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u };
  }

  let simProg, drawProg, copyProg, warpProg, statsProg, sentBloomBase = null, sentBackbeat = 0;
  let backbeat = null;   // the backbeat hold's switch (06-beat.js), made at init
  let targets = null, precisionLabel = '', statsTarget = null, kernelTex = null;
  function makeTargets(internalFormat) {
    const list = [];
    for (let i = 0; i < 2; i++) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, SIZE, SIZE, 0, gl.RGBA, gl.FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null;
      list.push({ tex, fbo });
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return list;
  }

  let cur = 0;   // index of the texture holding the current state
  let seededAt = 0;   // when the field was last reseeded, for Copy setup

  let kernelR = 0;
  function buildKernel(R) {
    const n = 2 * R + 1;
    const w = new Float32Array(n * n);
    let sum = 0;
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const r = Math.hypot(x, y) / R;
      const k = (r > 0 && r < 1) ? Math.exp(4 - 1 / (r * (1 - r))) : 0;
      w[(y + R) * n + (x + R)] = k;
      sum += k;
    }
    for (let i = 0; i < w.length; i++) w[i] /= sum;
    gl.bindTexture(gl.TEXTURE_2D, kernelTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, n, n, 0, gl.RED, gl.FLOAT, w);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    kernelR = R;
  }

  // ---------- Seeding ----------
  // Calls put(x, y, value) for each Orbium cell, turned by a random multiple of 90° and maybe mirrored.
  function forEachOrbiumCell(put) {
    const n = ORBIUM.length;
    const turn = Math.floor(Math.random() * 4), flip = Math.random() < 0.5;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let [u, v] = [flip ? n - 1 - x : x, y];
      for (let t = 0; t < turn; t++) [u, v] = [n - 1 - v, u];   // rotate 90°
      put(u, v, ORBIUM[y][x]);
    }
  }

  // Auto: drop one Orbium at a random spot, overwriting that 20×20 patch.
  function dropOrbium() {
    const n = ORBIUM.length;
    const block = new Float32Array(n * n * 4);
    forEachOrbiumCell((u, v, a) => {
      const i = (v * n + u) * 4;
      block[i] = a; block[i + 1] = a;
    });
    const x = Math.floor(Math.random() * (SIZE - n)), y = Math.floor(Math.random() * (SIZE - n));
    gl.bindTexture(gl.TEXTURE_2D, targets[cur].tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, n, n, gl.RGBA, gl.FLOAT, block);
  }

  // Copies of Orbium in random cells of a 6×6 layout (12×12 at 512²), each turned and
  // mirrored at random. count is for 256² and grows with the area; 0 clears the field.
  function seed(count) {
    count = Math.round(count * (SIZE / 256) ** 2);
    const data = new Float32Array(SIZE * SIZE * 4);
    const put = (x, y, v) => {
      const i = (((y % SIZE) + SIZE) % SIZE * SIZE + ((x % SIZE) + SIZE) % SIZE) * 4;
      data[i] = Math.max(data[i], v);
    };
    const grid = SIZE === 512 ? 12 : 6;
    const slots = [...Array(grid * grid).keys()].sort(() => Math.random() - 0.5).slice(0, count);
    const cell = SIZE / grid, n = ORBIUM.length;
    for (const slot of slots) {
      const ox = Math.floor((slot % grid) * cell + Math.random() * (cell - n));
      const oy = Math.floor(Math.floor(slot / grid) * cell + Math.random() * (cell - n));
      forEachOrbiumCell((u, v, a) => put(ox + u, oy + v, a));
    }
    for (let i = 0; i < SIZE * SIZE; i++) { data[i * 4 + 1] = data[i * 4]; data[i * 4 + 3] = 1; }
    gl.bindTexture(gl.TEXTURE_2D, targets[cur].tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIZE, SIZE, gl.RGBA, gl.FLOAT, data);
    seededAt = performance.now();
    auto.sigma = params.sigma;
    auto.frozenSince = null; auto.sparseSince = null;
    auto.pendingReseed = 0; auto.pendingBlob = 0;
    auto.coverSmooth = -1;   // -1: take the next reading as is
    auto.prevCover = -1; auto.rate = 0; auto.cutting = false;
    auto.crowded = false;
  }

  // ---------- Touch / mouse drawing ----------
  // The first finger draws; while a second finger is down the brush erases.
  const pointer = { down: false, id: -1, x: 0, y: 0, lastX: 0, lastY: 0 };
  const activePointers = new Set();

  function hexToRgb(h) { return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255); }
  const paletteFlat = PALETTE.flatMap(hexToRgb);

  // "fx glow · bloom 0.60 (kick) · emboss 0.00 sheen 0.00 · pal 1 (drift) · trails 1.000/0.000 · bulge 0.00"
  function fxLine() {
    return `fx ${params.look} · bloom ${params.fxBloom.toFixed(2)}${params.fxBloomBeat ? ' (kick)' : ''} · ` +
      `emboss ${params.fxEmboss.toFixed(2)} sheen ${params.fxSheen.toFixed(2)} · ` +
      `pal ${params.fxPal}${params.fxPalDrift ? ' (drift)' : ''} · ` +
      `trails ${params.fxZoom.toFixed(3)}/${params.fxDecay.toFixed(3)} · bulge ${params.fxBulge.toFixed(2)}`;
  }

  // ---------- Auto ----------
  // Read the summary back, then nudge the base σ or drop in Orbiums.
  function autoCheck(now) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, statsTarget.fbo);
    gl.viewport(0, 0, STATS_SIZE, STATS_SIZE);
    gl.useProgram(statsProg.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, targets[cur].tex);
    gl.uniform1i(statsProg.u.uState, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const px = statsTarget.pixels;
    gl.readPixels(0, 0, STATS_SIZE, STATS_SIZE, gl.RGBA, gl.UNSIGNED_BYTE, px);

    let mass = 0, activity = 0;
    for (let i = 0; i < px.length; i += 4) {
      mass += px[i] / 255;
      const g = px[i + 1] / 255;
      activity += g * g;
    }
    const n = STATS_SIZE * STATS_SIZE;
    auto.mass = mass / n;
    auto.activity = activity / n;

    // Cover: group the summary texels (4×4 cells each) into 4×4 patches = 16×16 cells,
    // and count the patches where any cell is lit (blue channel > 0).
    const PATCH = 4, patchesPerSide = STATS_SIZE / PATCH;
    let occupied = 0;
    for (let py = 0; py < patchesPerSide; py++) for (let qx = 0; qx < patchesPerSide; qx++) {
      let any = false;
      for (let y = 0; y < PATCH && !any; y++) for (let x = 0; x < PATCH; x++) {
        if (px[((py * PATCH + y) * STATS_SIZE + qx * PATCH + x) * 4 + 2] > 0) { any = true; break; }
      }
      if (any) occupied++;
    }
    auto.cover = occupied / (patchesPerSide * patchesPerSide);

    // Smooth cover over ~2 s so the bump from each kick blob averages out.
    const dt = Math.min(1, (now - (auto.lastCheck || now)) / 1000);
    auto.lastCheck = now;
    const k = 1 - Math.exp(-dt / AUTO.smoothSecs);
    auto.coverSmooth = auto.coverSmooth < 0 ? auto.cover : auto.coverSmooth + k * (auto.cover - auto.coverSmooth);

    const ceiling = params.sigma, floor = params.sigma * AUTO.sigmaFloor;
    // The band from the two sliders; thin is kept at least 5 points above fill.
    const cover = auto.coverSmooth;
    const fill = params.fill / 100, thin = Math.max(params.thin, params.fill + 5) / 100;
    // Hysteresis: start thinning above "thin above", keep at it until 15 points lower.
    if (cover > thin) auto.crowded = true;
    if (cover < Math.max(fill, thin - AUTO.hysteresis)) auto.crowded = false;
    const crowded = auto.crowded;
    const stillNow = auto.activity < AUTO.frozen * Math.max(auto.mass, 1e-6);
    auto.frozenSince = stillNow ? (auto.frozenSince ?? now) : null;
    const frozen = auto.frozenSince !== null && now - auto.frozenSince > AUTO.frozenSecs * 1000;
    // Emptiness is judged on the current cover: the smoothed one lags ~2 s behind a fall.
    const raw = auto.cover;
    if (auto.prevCover >= 0 && dt > 0) auto.rate += Math.min(1, dt) * ((raw - auto.prevCover) / dt - auto.rate);
    auto.prevCover = raw;
    auto.cutting = crowded && raw > thin - AUTO.hysteresis / 2;   // stop cutting once it has really thinned
    const refillMs = 4000 / params.refill;   // speed 3 → every 1.3 s
    const sparse = raw < fill;
    const falling = raw < (fill + thin) / 2 && auto.rate < -AUTO.fallRate;
    const dropDue = now - auto.lastDrop > refillMs;

    if (dropDue && (sparse || (frozen && cover < thin / 2))) {   // too empty or stuck: new creatures
      auto.pendingReseed = params.refill * (raw < fill / 2 ? 3 : 2);   // frame() drops them on the next kick
      auto.pendingAt = now;
      auto.lastDrop = now;
      auto.sigma = ceiling;
      auto.frozenSince = null;
      auto.drops++;
      auto.note = 'reseeded';
      auto.noteUntil = now + 2000;   // keep it on screen long enough to read
    } else if (falling) {   // the soup is dying off: back σ off before it is gone
      auto.sigma = Math.min(ceiling, auto.sigma + AUTO.fallKick * ceiling);
      auto.note = 'catching';
    } else if (now < auto.noteUntil) {
      // leave the note up for a moment
    } else if (crowded || frozen) {
      auto.sigma = Math.max(floor, auto.sigma - AUTO.sigmaStep);
      auto.note = 'thinning';
    } else if (auto.sigma < ceiling) {
      auto.note = 'holding';   // in band: σ stays near where the soup stopped growing
    } else {
      auto.note = 'steady';
    }
  }

  // "auto σ 0.0131 · cover 45% · mass 12% · moving 8% · thinning · 3 cuts": what Auto sees and does.
  function autoLine() {
    if (!auto.on) return 'auto off';
    const moving = auto.mass > 1e-6 ? auto.activity / auto.mass : 0;
    return `auto σ ${auto.sigma.toFixed(4)} · cover ${(Math.max(0, auto.coverSmooth) * 100).toFixed(0)}% · ` +
           `mass ${(auto.mass * 100).toFixed(1)}% · moving ${(moving * 100).toFixed(1)}% · ` +
           `${auto.note} · band ${params.fill}–${params.thin}% · ${auto.cuts} cuts · ${auto.drops} reseeds`;
  }

  function mapsLabel() {
    const names = { mKickMu: 'kick→μ', mKickBlob: 'kick→blob', mSnareFlash: 'snare→flash',
                    mHatShimmer: 'hat→shimmer', mPadHue: 'pad→hue', mPadSigma: 'pad→σ' };
    const on = Object.keys(maps).filter(m => maps[m]).map(m => names[m]);
    return on.length ? on.join(' ') : 'none';
  }

  // ---------- Main loop ----------
  // Two 8-bit screen-sized textures for the trails, swapped every frame; rebuilt on resize.
  let feedback = [], fbCur = 0;
  function makeFeedback(w, h) {
    for (const f of feedback) { gl.deleteTexture(f.tex); gl.deleteFramebuffer(f.fbo); }
    feedback = [0, 1].map(() => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fbo };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  // 5 kick bulge: one warp pass over the state, stretching it outward by (1 + k).
  function bulge(k) {
    const next = 1 - cur;
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets[next].fbo);
    gl.viewport(0, 0, SIZE, SIZE);
    gl.useProgram(warpProg.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, targets[cur].tex);
    gl.uniform1i(warpProg.u.uState, 0);
    gl.uniform1f(warpProg.u.uK, k);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    cur = next;
  }

  // One step. When paused (dt 0) it still runs so the brush keeps working.
  function step(dt, mu, sigma, blob, cut) {
    if (kernelR !== params.R) buildKernel(params.R);
    const next = 1 - cur;
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets[next].fbo);
    gl.viewport(0, 0, SIZE, SIZE);
    gl.useProgram(simProg.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, targets[cur].tex);
    gl.uniform1i(simProg.u.uState, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, kernelTex);
    gl.uniform1i(simProg.u.uKernel, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(simProg.u.uR, params.R);
    gl.uniform1f(simProg.u.uMu, mu);
    gl.uniform1f(simProg.u.uSigma, sigma);
    gl.uniform1f(simProg.u.uDt, dt);
    gl.uniform4f(simProg.u.uBrush, pointer.lastX, pointer.lastY, pointer.x, pointer.y);
    gl.uniform1f(simProg.u.uBrushR, pointer.down ? BRUSH : 0);
    gl.uniform1f(simProg.u.uErase, activePointers.size > 1 ? 1 : 0);
    gl.uniform4f(simProg.u.uBlob, ...(blob || [0, 0, 0, 0]));
    gl.uniform4f(simProg.u.uCut, ...(cut || [0, 0, 0, 0]));
    gl.uniform1f(simProg.u.uSeed, Math.random() * 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    cur = next;
  }

  let blobs = 0;
  let prevKick = 0, autoFrame = 0, prevBarPhase = 0, barCount = 0, lastNow = 0, prevSwell = 0.5, lastBlobAt = 0;
  const qaNow = { nobeat: null, beat: null, lights: null }, view = {};

  function init(glIn, opts = {}) {
    gl = glIn;
    // the scene host (HOST below) gives the canvas size and ?lights as true / false; the page its lights object
    const hosted = opts.width !== undefined;
    SIZE = opts.size === 512 ? 512 : 256;   // grid is SIZE × SIZE, wrapping
    BRUSH = 10 * SIZE / 256;                // finger brush radius in texels
    lights = hosted ? LeniaBeat.lightsNew(false) : opts.lights;
    for (const [k, key] of Object.entries(AUTO_URL)) {   // tuning from the URL, for QA sweeps
      const v = parseFloat(opts[k]);
      if (Number.isFinite(v)) AUTO[key] = v;
    }

    simProg = program(SIM);
    // the backbeat hold's GLSL from 06-beat.js, put in here: LeniaBeat is a global only once the page runs, not at import
    drawProg = program(DRAW.replace('// @BACKBEAT_GLSL\n', LeniaBeat.BACKBEAT_GLSL + '\n'));
    gl.useProgram(drawProg.p);   // the backbeat hold's base, sent here and again only when it changes (a look, a slider)
    sentBloomBase = params.fxBloom; gl.uniform1f(drawProg.u.uBloomBase, sentBloomBase);
    sentBackbeat = 0; gl.uniform1f(drawProg.u.uBackbeat, 0); backbeat = LeniaBeat.backbeatNew();
    copyProg = program(COPY);
    warpProg = program(WARP);
    statsProg = program(STATS);
    gl.bindVertexArray(gl.createVertexArray());   // empty VAO: positions come from gl_VertexID

    // ---------- Ping-pong state textures ----------
    // Prefer 32-bit floats; fall back to 16-bit where the phone only supports those.
    const hasF32 = gl.getExtension('EXT_color_buffer_float');
    const hasF16 = gl.getExtension('EXT_color_buffer_half_float');
    targets = null; precisionLabel = '';
    for (const fmt of [hasF32 && gl.RGBA32F, (hasF32 || hasF16) && gl.RGBA16F].filter(Boolean)) {
      targets = makeTargets(fmt);
      if (targets) { precisionLabel = fmt === gl.RGBA32F ? 'f32' : 'f16'; break; }
    }
    if (!targets) fail('This device cannot render to float textures.');

    // Small 8-bit target for Auto's read-back (RGBA8 is always readable with readPixels).
    STATS_SIZE = SIZE / 4;
    statsTarget = (() => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, STATS_SIZE, STATS_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { tex, fbo, pixels: new Uint8Array(STATS_SIZE * STATS_SIZE * 4) };
    })();

    seededAt = performance.now();   // when the field was last reseeded, for Copy setup

    // ---------- Kernel texture ----------
    // Ring of radius R: weight exp(4 − 1/(r(1−r))) at r = distance/R, zero outside, sum 1.
    kernelTex = gl.createTexture();

    // hosted: the page's loadFromUrl tail (its params part is HOST.setup's) and the page's first resize, in its order
    if (hosted) { lights.on = opts.lights === true; seed(5); resize(opts.width, opts.height); }
  }

  // the canvas's new size: the two trail textures, rebuilt
  function resize(w, h) { canvas.width = w; canvas.height = h; makeFeedback(w, h); }

  function frame({ now, clock, audio: audioIn }) {
    metronome = clock; audio = audioIn;
    const L = lanes.read();   // the only place the visuals learn about the music (blended by the beat weight L.w)
    const due = audio.due(BEAT_LANES);   // the hits this frame reached, logged in __qa.beatLog
    const dt = lastNow ? Math.min(0.1, Math.max(0, (now - lastNow) / 1000)) : 0; lastNow = now;
    const barS = audio.bw && audio.bw.barS > 0 ? audio.bw.barS : params.bpb * 60 / params.bpm;
    const beatSide = L.w >= 0.5;   // no-beat mode: below ½ the blobs and cuts keep at most one per bar / per 2 s
    // the backbeat hold (06-beat.js): on from a kick + snare, off from a lone hit, off in no-beat mode or with the clock
    // stopped; the hits from the source the lanes follow (the clock's, or audio-in's onsets with a live input)
    const bbHits = LeniaBeat.backbeatHits(backbeat, audio.source, () => audio.events, due);
    const bbW = LeniaBeat.backbeatStep(backbeat, bbHits, beatSide && metronome.playing);
    // the beat gain (06-beat.js): g into the lanes' terms at their point of use (g = 1: today's, bit for bit)
    const BT = LeniaBeat.beatTerms(qaBeatG !== null ? qaBeatG : LeniaBeat.beatGainOf(metronome, params.beatKnob || 1, params.beatGain), L.kick, L.snare, L.hat);

    // Mappings: lane levels → rule tweaks and shader inputs.
    const muEff = params.mu + (maps.mKickMu ? 0.005 * L.kick : 0);
    const sigmaBase = auto.on ? auto.sigma : params.sigma;
    const sigmaEff = sigmaBase + (maps.mPadSigma ? 0.001 * (2 * L.pad - 1) : 0);
    const downbeat = !params.paused && L.kick >= STRONG_KICK && prevKick < STRONG_KICK;
    const anyKick = !params.paused && L.kick >= 0.5 && prevKick < 0.5;   // every kick peaks above 0.6
    prevKick = L.kick;
    // Auto's refill lands on the next kick, or right away when the metronome is stopped.
    if (auto.pendingReseed > 0 && !params.paused &&
        (anyKick || !metronome.playing || now - auto.pendingAt > 2000)) {   // 2 s: no kicks in the pattern
      for (let i = 0; i < auto.pendingReseed; i++) dropOrbium();
      auto.pendingBlob += Math.ceil(auto.pendingReseed / 2);   // one blob per frame from here
      auto.pendingReseed = 0;
    }
    // Crowded: cut a hole on the downbeat (every 2 s when the metronome is stopped) and skip the blob.
    const culling = auto.on && auto.cutting && !params.paused;
    let blob = null, cut = null;
    if (culling && ((downbeat && beatSide) || ((!metronome.playing || !beatSide) && now - auto.lastCut > AUTO.cutEverySecs * 1000))) {
      cut = [Math.random() * SIZE, Math.random() * SIZE, AUTO.cutRadius * SIZE, 1];
      auto.lastCut = now; auto.cuts++;
    } else if ((maps.mKickBlob && downbeat && !culling && (beatSide || now - lastBlobAt >= barS * 1000)) || auto.pendingBlob > 0) {
      blob = [Math.random() * SIZE, Math.random() * SIZE, params.R * (1 + 0.6 * Math.random()), 1];
      if (auto.pendingBlob > 0) auto.pendingBlob--; else { blobs++; lastBlobAt = now; }
    }

    if (!params.paused) {
      step(1 / params.T, muEff, sigmaEff, blob, cut);
      if (params.fxBulge > 0 && L.kick > 0.02 && BT.bulge > 0) bulge(params.fxBulge * L.kick * 0.02 * BT.bulge);
      if (auto.on && ++autoFrame % AUTO.checkEvery === 0) autoCheck(now);
    } else if (pointer.down) step(0, muEff, sigmaEff, null);
    pointer.lastX = pointer.x; pointer.lastY = pointer.y;

    // Effect inputs from the lanes.
    if (L.barPhase < prevBarPhase - 0.5) barCount++;   // the bar phase wrapped: a new bar
    prevBarPhase = L.barPhase;
    const bloomEff = params.fxBloom * (params.fxBloomBeat ? 1 + BT.bloomKick : 1);
    const lightAngle = 0.8 + BT.light + 0.1 * now / 1000;   // the snare swings the light
    const palV = palDrift.step(0.25 * L.beat.pad + 0.17 * barCount, 0.17 * dt / barS * (0.5 + nb.level) + 0.25 * (nb.swell - prevSwell), L.w);
    prevSwell = nb.swell;
    const palPhase = params.fxPalDrift ? palV : 0;
    const zoomEff = 1 + (params.fxZoom - 1) * (1 + BT.zoomKick);   // trails zoom harder on the kick
    const spot = LeniaBeat.lightsStep(lights, now, anyKick, BT.g);   // beat lights: flash-limited in 06-beat.js

    // Draw into the feedback texture (reading last frame's), then copy it to the screen.
    const fbPrev = feedback[fbCur], fbNext = feedback[1 - fbCur];
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbNext.fbo);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(drawProg.p);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, fbPrev.tex);
    gl.uniform1i(drawProg.u.uPrev, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, targets[cur].tex);
    gl.uniform1i(drawProg.u.uState, 0);
    gl.uniform1f(drawProg.u.uBloom, bloomEff);
    if (params.fxBloom !== sentBloomBase) { sentBloomBase = params.fxBloom; gl.uniform1f(drawProg.u.uBloomBase, sentBloomBase); }
    if (bbW !== sentBackbeat) { sentBackbeat = bbW; gl.uniform1f(drawProg.u.uBackbeat, bbW); }
    gl.uniform1f(drawProg.u.uEmboss, params.fxEmboss);
    gl.uniform1f(drawProg.u.uSheen, params.fxSheen);
    gl.uniform1f(drawProg.u.uLight, lightAngle);
    gl.uniform1f(drawProg.u.uPalId, params.fxPal);
    gl.uniform1f(drawProg.u.uPalPhase, palPhase);
    gl.uniform1f(drawProg.u.uZoom, zoomEff);
    gl.uniform1f(drawProg.u.uDecay, params.fxDecay);
    gl.uniform3fv(drawProg.u.uPal, paletteFlat);
    gl.uniform1f(drawProg.u.uKick, L.kick);
    gl.uniform1f(drawProg.u.uSnare, maps.mSnareFlash ? BT.snare : 0);
    gl.uniform1f(drawProg.u.uHat, maps.mHatShimmer ? BT.hat : 0);
    gl.uniform1f(drawProg.u.uPad, maps.mPadHue ? L.pad : 0.5);   // 0.5 = no hue shift
    gl.uniform1f(drawProg.u.uBeatPhase, L.beatPhase);
    gl.uniform1f(drawProg.u.uBarPhase, L.barPhase);
    gl.uniform1f(drawProg.u.uTime, now / 1000);
    gl.uniform3f(drawProg.u.uSpot, spot.x, spot.y, spot.amp);
    gl.uniform3f(drawProg.u.uSpotCol, spot.col[0], spot.col[1], spot.col[2]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(copyProg.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fbNext.tex);
    gl.uniform1i(copyProg.u.uSrc, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    fbCur = 1 - fbCur;
    qaNow.nobeat = { w: L.w, kick: L.kick, snare: L.snare, hat: L.hat, pad: L.pad, palPhase: palV, swell: nb.swell, kickOnset: nb.kickOnset };
    qaNow.beat = { ...BT, knob: params.beatKnob, fixed: params.beatGain, fake: qaBeatG, bloomEff, lightAngle, zoomEff };
    qaNow.lights = { on: lights.on, fired: lights.fired, skipped: lights.skipped, maxPerSec: lights.maxPerSec, maxJump: lights.maxJump, amp: spot.amp };
    Object.assign(view, { L, muEff, sigmaEff });
  }

  // TRIGGERS: 1 the beat lights on / off (the page's button and L key), 2 reset (Orbiums), 3 clear
  function press(i) {
    if (i === 1) { lights.on = !lights.on; return true; }
    if (i === 2) { seed(5); return true; }
    if (i === 3) { seed(0); return true; }
    return false;
  }
  function release() { return false; }
  // ▶ Play (the scene host's; the page calls palDrift.sync() itself)
  function reset() { palDrift.sync(); }

  function dispose() {
    if (!gl) return;
    for (const pr of [simProg, drawProg, copyProg, warpProg, statsProg]) if (pr) gl.deleteProgram(pr.p);
    for (const t of [...(targets || []), ...feedback, statsTarget].filter(Boolean)) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); }
    if (kernelTex) gl.deleteTexture(kernelTex);
    feedback = []; targets = null; gl = null;
  }

  return {
    id: '06-lenia-effects', title: '06 · Lenia + effects',
    init, resize, frame, press, release, reset, dispose, seed,
    params, auto, maps, pointer, activePointers, palDrift,
    fxLine, autoLine, mapsLabel,
    qa: {
      get nobeat() { return qaNow.nobeat; }, get beat() { return qaNow.beat; }, get lights() { return qaNow.lights; },
      get view() { return view; }, get blobs() { return blobs; }, get size() { return SIZE; },
      get precisionLabel() { return precisionLabel; }, get seededAt() { return seededAt; }, fakeBeatGain,
      setLights: on => { lights.on = !!on; return lights.on; },   // the page's __qa.setLights, for the host
    },
  };
}

// the #85 manifest: no macros (the beat gain is the clock's beat knob, ?beatKnob); the page's scene buttons as
// triggers; the URL options the scene's init reads
export { PRESETS, PALETTE, LOOKS, FX_FLAGS, NoBeat };
export const MACROS = [];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'lights', label: 'beat lights', key: 'L', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger2', name: 'reset', label: 'reset', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger3', name: 'clear', label: 'clear', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
// controls, stage 1 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md; host/map.js reads it): what this scene can be told, as data.
// Beat first (no MACROS), then TRIGGERS as actions (lights: a switch, on and off), under their names. The order is
// the scene's own layout: knob1-4 take the first four ranges unless the set's map says otherwise.
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  { name: 'lights', label: 'beat lights', kind: 'switch', default: false },
  { name: 'reset', label: 'reset', kind: 'action' },
  { name: 'clear', label: 'clear', kind: 'action' },
];
export const DETAIL = [
  { name: 'size', type: 'long', values: [256, 512], default: 256 },   // ?size=512 for 512²
  { name: 'aStep', type: 'float', default: 0.0002 },   // Auto's tuning for QA sweeps (the page's header)
  { name: 'aFloor', type: 'float', default: 0.5 },
  { name: 'aKick', type: 'float', default: 0.1 },
  { name: 'aFall', type: 'float', default: 0.04 },
  { name: 'aCut', type: 'float', default: 0.12 },
];
const scene = createScene();
export default {
  ...scene,
  inputs: DETAIL, macros: MACROS, triggers: TRIGGERS,
};

// ---------- the scene host's adapter (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, stage 2, tier 3; the shape host/adapters.js
// checks): scene.html?s=06-lenia-effects runs this module as 06-lenia-effects.html did. Everything here is copied from
// that page's script (the page went in stage 2's clean-up; frozen-lenia.test.mjs holds what the host drew then).
//   size      the page's 1024x1024 cap (maxSize): the browser stretches it to the stage, as on the page
//   seed      none: every Orbium, blob, cut and painted noise comes from Math.random, random on each load, as on the
//             page (?seed= is not read)
//   energy    the scene's own (ownEnergy): its audio.read() steps the energy once a frame, as on the page
//   drop      none: Lenia stays report-only (the user, 10 Dec): setup takes the host's drop hook away again
//   the clock's settings are the scene's params (the page hands its params to Clock.create): the host's params read
//   and write the groove fields through to them, so the BPM slider and Mute reach the scene as the page's do
const CLOCK_KEYS = ['bpm', 'bpb', 'swing', 'human', 'muted', 'kick', 'snare', 'hat'];
const SLIDERS = ['bpm', 'bpb', 'swing', 'human', 'T', 'mu', 'sigma', 'fill', 'thin', 'refill',
  'fxBloom', 'fxEmboss', 'fxSheen', 'fxPal', 'fxZoom', 'fxDecay', 'fxBulge'];   // the page's slider names
const GROOVE = ['bpm', 'bpb', 'swing', 'human'];
const cleanPattern = s => (String(s).toLowerCase().replace(/[^x]/g, '.') + '.'.repeat(16)).slice(0, 16);
const meter = v => '█'.repeat(Math.round(v * 8)).padEnd(8, '·');   // the page's HUD level meter
export const HOST = {
  title: '06 · Lenia + effects', hudName: '06 lenia effects', surface: 'lenia',
  theme: { text: '#e8eef5', h3: '#9fb0c3', label: '#9fb0c3', border: '#2a3647', button: '#121a26', on: '#24496b', onBorder: '#4f86b8', link: '#7fb4e6' },
  drop: [16, 0], lanes: BEAT_LANES, knobs: {}, macroAliases: [], maxSize: [1024, 1024],
  ownEnergy: true,   // the scene steps audio-in's energy itself (audio.read(), once a frame, as the page): the host does not
  // init's options: ?size and ?lights by the page's rules (setup), Auto's tuning as the page's text (init parses it)
  detail: [['size', 256, 512, 256], ['lights', false], ...Object.keys(AUTO_URL).map(k => [k, ''])],
  // the page's loadFromUrl, its params part (seed(5) is init's, after the GL setup, as on the page)
  setup({ q, win, params, scene: S }) {
    delete win.__qaNextDrop; if (win.__qa) delete win.__qa.forceDrop;   // report-only: no drop hook
    if (win.__qa) win.__qa.noDrop = true;   // no musical drop (no sections; Auto's orbium 'drops' are refills): the user, 10 Dec
    const P = S.params, has = k => q(k) !== null;
    params.size = q('size') === '512' ? 512 : 256; params.lights = q('lights') === '1';
    Object.assign(P, PRESETS[PRESETS[q('preset')] ? q('preset') : 'four'], { preset: PRESETS[q('preset')] ? q('preset') : 'four' });
    Object.assign(P, LOOKS[LOOKS[q('look')] ? q('look') : 'glow'], { look: LOOKS[q('look')] ? q('look') : 'glow' });
    let changed = false, fxChanged = false;
    for (const name of SLIDERS) {
      const v = parseFloat(q(name));
      if (Number.isNaN(v) || v === P[name]) continue;
      P[name] = v;
      if (GROOVE.includes(name)) changed = true;
      if (name.startsWith('fx')) fxChanged = true;
    }
    for (const name of FX_FLAGS) {
      if (!has(name)) continue;
      const flag = q(name) === '1' ? 1 : 0;
      if (flag !== P[name]) { P[name] = flag; fxChanged = true; }
    }
    if (fxChanged) P.look = 'custom';
    for (const lane of ['kick', 'snare', 'hat']) {
      if (!has(lane)) continue;
      const p = cleanPattern(q(lane));
      if (p !== P[lane]) { P[lane] = p; changed = true; }
    }
    if (q('padBars') === '4') P.padBars = 4;
    for (const name of Object.keys(S.maps)) if (has(name)) S.maps[name] = q(name) === '1';
    P.muted = q('muted') === '1';
    if (q('auto') === '0') S.auto.on = false;
    P.hudShort = q('hud') === 'short';
    { const n = parseInt(q('beatKnob'), 10), g = parseFloat(q('beatGain'));
      P.beatKnob = n >= 1 && n <= 8 ? n : 1; P.beatGain = Number.isFinite(g) ? Math.max(0, Math.min(LeniaBeat.C.G_MAX, g)) : null; }
    if (changed) P.preset = 'custom';
    for (const k of CLOCK_KEYS) Object.defineProperty(params, k, { get: () => P[k], set: v => { P[k] = v; }, enumerable: true, configurable: true });
    return null;
  },
  // the page's frame input: its rAF time, the clock, and audio-in as the scene calls it: read() first, then due(),
  // which hands back the hits the host just took (host/loop.js calls audio.due(lanes) before this)
  beforeFrame(input, { hits, audio, clock }) {
    return { now: input.now, clock, audio: { read: () => audio.read(), due: () => hits, get bw() { return audio.bw; }, get energy() { return audio.energy; },
      get source() { return audio.source; }, get events() { return audio.events; } } };   // source, events: the backbeat hold's hits (06-beat.js)
  },
  // controls, stage 2: the beat lights switch, set outright (the host keeps on / off; the L key and the page's button go through it too, #575)
  set(name, on, S) { if (name !== 'lights') return false; S.qa.setLights(on); return true; },
  hud: () => '',
  hudLine({ v, clock, fps }) {
    const P = scene.params, auto = scene.auto, { L, muEff, sigmaEff } = v;
    const state = clock.playing ? '▶' : (clock.ctx ? '■' : 'tap ▶ Play');
    return P.hudShort
      ? `${P.preset} · ${P.bpm} bpm · ${state} · ${fps} fps · ` +
        (auto.on ? `cover ${(Math.max(0, auto.coverSmooth) * 100).toFixed(0)}% · ${auto.note}` : 'auto off')
      :
      `metronome · ${P.preset} · ${P.bpm} bpm ${P.bpb}/4 · ${state} · beat weight ${L.w.toFixed(2)}\n` +
      `kick  ${meter(L.kick)} ${L.kick.toFixed(2)}   beat ${L.beatPhase.toFixed(2)}\n` +
      `snare ${meter(L.snare)} ${L.snare.toFixed(2)}   bar  ${L.barPhase.toFixed(2)}\n` +
      `hat   ${meter(L.hat)} ${L.hat.toFixed(2)}\n` +
      `pad   ${meter(L.pad)} ${L.pad.toFixed(2)}   ${scene.qa.blobs} blobs\n` +
      `R ${P.R} T ${P.T} μ ${muEff.toFixed(4)} σ ${sigmaEff.toFixed(4)}\n` +
      `${scene.qa.size}² ${scene.qa.precisionLabel} · ${fps} fps\n` +
      scene.autoLine() + '\n' +
      scene.fxLine();
  },
  // the page's own __qa rows: this frame's nobeat, beat and lights, setLights, and the beat gain's stand-in g
  qa: ({ S }) => ({
    get nobeat() { return S.nobeat; }, get beat() { return S.beat; }, get lights() { return S.lights; },
    setLights: on => S.setLights(on), fakeBeatGain: g => S.fakeBeatGain(g),
  }),
};
