// 36 · Paw Walk: the scene as a #85 module (init / resize / frame / press / release / dispose / reset, qa), hosted
// by scene-host.js with no page of its own: scene.html?s=36-paw-walk. Its adapter is the HOST export at the end.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1), from the user's ask of 8 Dec ("the background in pastel
// hues and paws appear to music as if a cat or a dog is walking to the music"):
//   reference  a picture book's trail of paw prints, stamped in ink across pastel paper: a cat (or a dog) walking
//              round the page to the music, one paw on each beat
//   palette    pastel paper, two hues in a slow gradient with paler clouds drifting over it, a new pair each section:
//              peach #ffd9c7 / lavender #dccdf5, mint #c8eedd / sky #c9e2f8, butter #fbefc0 / rose #f8cfdd, lilac
//              #e4d4f7 / aqua #c7f0ef. The prints are the section's deep ink (plum #6e3b63, slate #2f4f6e, cocoa
//              #6b4235, indigo #3f3a78); the accent is the ring's (pink #ff7fa8 …). NOT true black: the user asked for
//              a pastel background; the dusk knob takes the paper down to night (L 0.25) with pale glowing prints
//   light      flat soft paper light with a soft vignette; nothing is bright but the paper itself, which is what the
//              user asked for. The ink is darker at a print's edge, the way a stamp pools
//   motion     within a beat: a paw lands, stamps a little big and presses down; across a bar: four prints, left,
//              right, left, right, the walk wandering round the page and now and then crossing its own trail; across a section
//              (16 bars): the trail of the last bars fades behind, the paper turns to the next pastel pair, the clouds drift
//   kick       a ripple ring from the newest paw, in the accent colour; the stamp's press. No beat: the paws land on
//              the music's own kicks; silence: the animal stops, its trail lingers and fades, the paper keeps drifting
//   play       (the user, 8 Dec: "more joyful and active") on each kick the whole trail hops, a wave running back from
//              the newest print; on the snare the duck's feet wiggle. Paws kick out puffs of ink, the duck splashes,
//              hearts rise when the duck crosses behind the cat. On each drop the cat gets the zoomies or pounces (with
//              sparkles); busy music makes them trot. Now and then a visitor: a dinosaur strides across the page in five
//              giant prints, or a pirate goes round a corner, boot and peg (trigger C brings one now)
//   duck       (the user, 8 Dec: "duck footsteps together with the cat ones") a duck waddles beside the cat, a webbed
//              step on the off-beat of each paw's (the cat on the beat, the duck on the "and"), toed in, in the
//              section's ink a third of the way to the accent
// Drawing: one 2D pass (the paper, the clouds, up to 48 prints as distance fields, the rings) into a float target at
// the render scale, then the final pass (vignette, a soft clip, sRGB by hand, ±0.5/255 dither).
import * as M from './36-paw-walk-math.mjs';

const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

// 48 paws and a pounce's four landing at once, 40 duck feet, 24 visitors' prints; the rings; the particles. They go to
// the shader in one small float texture (a row each: prints' place, prints' look, rings, particles, particles' kind),
// not uniforms: 116 prints would not fit WebGL2's guaranteed 224 uniform vectors.
const NP = M.TRAIL.N + 4 + M.DUCK_TRAIL.N + M.VISIT.N, NR = M.RING.N + 2, NPART = M.PART.N, DW = 128, DH = 5;
const SCENE_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uFit, uDrift, uDusk, uAnimal, uSeed;
uniform vec3 uA, uB, uC, uInk, uRing, uDuck;
uniform int uN, uNR, uNS;
// row 0: x, y, heading, size with its press and hop (negative: a left foot)
// row 1: alpha, kind (0 a paw, 1 a duck's foot, 2 a dinosaur's, 3 a boot, 4 a peg), wet, jitter
// row 2: the rings (x, y, radius, alpha); row 3: the particles (x, y, radius, alpha); row 4: their kind, spin
uniform highp sampler2D uData;
out vec4 o;

// Dave Hoskins' hash (no sin), value noise
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
// an ellipse's distance, near enough at the edge (where the antialiasing reads it)
float sdEll(vec2 p, vec2 r) { float k = length(p / r); return (k - 1.0) * min(r.x, r.y); }
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x + s * p.y, -s * p.x + c * p.y); }

// one paw in its own units (the heading is +y; a right paw, mirrored for a left one): a pad with three lobes behind,
// four toes in an arc, and on a dog oval toes with a claw mark ahead of each
float paw(vec2 p, float side, float animal) {
  p.x *= side;
  float pad = sdEll(p - vec2(0.0, -0.2), vec2(0.4, 0.29));
  pad = smin(pad, length(p - vec2(-0.21, -0.4)) - 0.17, 0.12);
  pad = smin(pad, length(p - vec2(0.21, -0.4)) - 0.17, 0.12);
  pad = smin(pad, length(p - vec2(0.0, -0.46)) - 0.17, 0.12);
  vec2 tr = mix(vec2(0.15, 0.165), vec2(0.12, 0.19), animal);
  float claw = smoothstep(0.35, 0.9, animal);
  float d = pad;
  for (int k = 0; k < 4; k++) {
    float fk = float(k);
    // outer, inner, inner (leading), outer: the toes fan out from the pad
    float x = mix(-0.41, 0.41, fk / 3.0), y = (k == 0 || k == 3) ? 0.16 : 0.4;
    y += (k == 2 ? 0.05 : 0.0) + animal * (k == 0 || k == 3 ? 0.05 : 0.07);
    x *= mix(1.0, 0.92, animal);
    float a = -x * 0.9;
    vec2 c = vec2(x, y);
    d = min(d, sdEll(rot(p - c, a), tr));
    if (claw > 0.01) {
      vec2 dir = vec2(-sin(a), cos(a));
      d = min(d, sdEll(rot(p - c - dir * (tr.y + 0.1), a), vec2(0.045, 0.07) * claw));
    }
  }
  return d;
}

float sdSeg(vec2 p, vec2 a, vec2 b, out float h) { vec2 pa = p - a, ba = b - a; h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
// Inigo Quilez's triangle
float sdTri(vec2 p, vec2 p0, vec2 p1, vec2 p2) {
  vec2 e0 = p1 - p0, e1 = p2 - p1, e2 = p0 - p2, v0 = p - p0, v1 = p - p1, v2 = p - p2;
  vec2 q0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0), q1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0), q2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
  float s = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(min(vec2(dot(q0, q0), s * (v0.x * e0.y - v0.y * e0.x)), vec2(dot(q1, q1), s * (v1.x * e1.y - v1.y * e1.x))), vec2(dot(q2, q2), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}
// a duck's foot in its own units (the heading is +y; a right foot, mirrored for a left one): three long toes fanned
// from the heel, tapering, and the web between them with its front edge scalloped. Returns the toes; web gets the web.
float duckFoot(vec2 p, float side, out float web) {
  p.x *= side;
  vec2 heel = vec2(0.0, -0.5);
  float toes = length(p - heel) - 0.13, h;
  vec2 tip[3];
  for (int k = 0; k < 3; k++) {
    float a = (float(k) - 1.0) * 0.62, len = k == 1 ? 0.98 : (k == 0 ? 0.84 : 0.8);
    tip[k] = heel + len * vec2(sin(a), cos(a));
    float d = sdSeg(p, heel, tip[k], h);
    toes = min(toes, d - mix(0.12, 0.07, h * h));
  }
  web = sdTri(p, heel, tip[0] * 0.92 + heel * 0.08, tip[2] * 0.92 + heel * 0.08);
  web = smin(web, sdTri(p, heel, tip[0] * 0.92 + heel * 0.08, tip[1] * 0.88 + heel * 0.12), 0.02);
  web = smin(web, sdTri(p, heel, tip[1] * 0.88 + heel * 0.12, tip[2] * 0.92 + heel * 0.08), 0.02);
  for (int k = 0; k < 2; k++) {
    float a = (float(k) - 0.5) * 0.62;
    web = max(web, -(length(p - heel - 0.95 * vec2(sin(a), cos(a))) - 0.24));   // the scallop between two toes
  }
  return toes;
}

// a dinosaur's print: a heel pad and three thick toes tapering to claws
float dinoFoot(vec2 p, float side) {
  p.x *= side;
  float d = sdEll(p - vec2(0.0, -0.5), vec2(0.17, 0.2)), h;
  for (int k = 0; k < 3; k++) {
    float a = (float(k) - 1.0) * 0.52, len = k == 1 ? 1.08 : 0.86;
    vec2 base = vec2(0.0, -0.42), tip = base + len * vec2(sin(a), cos(a));
    // each toe a pad that narrows to a hooked claw point
    d = smin(d, sdSeg(p, base, tip, h) - mix(0.12, 0.01, pow(h, 1.5)) * (1.0 + 0.25 * sin(h * 9.0) * (1.0 - h)), 0.04);
  }
  return d;
}
// a boot's sole and its heel, apart
float bootPrint(vec2 p) {
  float sole = sdEll(p - vec2(0.0, 0.22), vec2(0.3, 0.45)), heel = sdEll(p - vec2(0.0, -0.62), vec2(0.26, 0.2));
  return min(sole, heel);
}
// Inigo Quilez's heart (point up, unit size) and a four-pointed sparkle
float sdHeart(vec2 p) {
  p.x = abs(p.x); p.y += 0.6;
  if (p.y + p.x > 1.0) return length(p - vec2(0.25, 0.75)) - 0.35355;
  vec2 a = p - vec2(0.0, 1.0), b = p - 0.5 * max(p.x + p.y, 0.0);
  return sqrt(min(dot(a, a), dot(b, b))) * sign(p.x - p.y);
}
float sdSpark(vec2 p) { p = abs(p); return min(max(p.x * 3.5, p.y), max(p.y * 3.5, p.x)) - 1.0; }
vec4 dat(int x, int y) { return texelFetch(uData, ivec2(x, y), 0); }

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y * 2.0 * uFit;   // ±1 high, ±16/9 wide (fitted)
  float px = 2.0 * uFit / uRes.y;                                      // one pixel, for the edges
  // the paper: two pastels in a slow turning gradient (mixed in a perceptual-ish space), clouds of the pale one
  float t = uDrift;
  vec2 gd = vec2(cos(t * 0.11 + uSeed), sin(t * 0.11 + uSeed));
  float g = smoothstep(-1.4, 1.4, dot(uv, gd) + 0.35 * sin(uv.y * 1.3 + t * 0.07));
  vec3 col = mix(sqrt(uA), sqrt(uB), g); col *= col;
  for (int k = 0; k < 5; k++) {
    float fk = float(k);
    vec2 c = vec2(1.5 * sin(t * (0.05 + 0.013 * fk) + fk * 1.7 + uSeed), 0.8 * sin(t * (0.043 + 0.011 * fk) + fk * 2.3));
    vec2 d = uv - c;
    col = mix(col, uC, 0.38 * exp(-dot(d, d) / (0.22 + 0.08 * fk)));
  }
  // the paper's grain: still, and three pixels or more across, so it does not shimmer
  col *= 1.0 + 0.03 * (vnoise(gl_FragCoord.xy / 3.0 + uSeed * 17.0) - 0.5) + 0.02 * (vnoise(uv * 6.0) - 0.5);

  // the prints, oldest first so a new one lands on top
  vec3 glow = vec3(0.0);
  for (int i = 0; i < ${NP}; i++) {
    if (i >= uN) break;
    vec4 P = dat(i, 0), Q = dat(i, 1);
    float s = abs(P.w);
    vec2 d = uv - P.xy;
    float bound = s * (Q.y > 1.5 && Q.y < 2.5 ? 1.05 : 0.95) + 0.1 * uDusk;
    if (Q.x < 0.004 || dot(d, d) > bound * bound) continue;
    vec2 h = vec2(cos(P.z), sin(P.z));
    vec2 lp = vec2(dot(d, vec2(h.y, -h.x)), dot(d, h)) / s;
    float dist, cover;
    if (Q.y > 1.5) {
      dist = (Q.y < 2.5 ? dinoFoot(lp, sign(P.w)) : Q.y < 3.5 ? bootPrint(lp) : length(lp) - 0.3) * s;
      cover = 1.0 - smoothstep(-px, px, dist);
    } else if (Q.y > 0.5) {
      float web = 1.0;
      float toes = duckFoot(lp, sign(P.w), web) * s;
      web *= s; dist = min(toes, web);
      // the toes press deep, the web a little lighter
      cover = max(1.0 - smoothstep(-px, px, toes), 0.85 * (1.0 - smoothstep(-px, px, web)));
    } else {
      dist = paw(lp, sign(P.w), uAnimal) * s;
      cover = 1.0 - smoothstep(-px, px, dist);
    }
    vec3 inkC = Q.y > 0.5 && Q.y < 1.5 ? uDuck : uInk;
    // a stamp: the ink pools at the edge, a little uneven inside, darker while it is wet
    float tex = 0.86 + 0.14 * vnoise(lp * 3.5 + Q.w * 40.0);
    float edge = smoothstep(-0.05 * s - px, -px, dist);
    vec3 ink = inkC * mix(1.0, 0.72, edge * (1.0 - uDusk)) * mix(1.0, 0.8, Q.z * (1.0 - uDusk));
    ink = mix(ink, inkC * (1.0 + 0.25 * edge), uDusk);
    col = mix(col, ink, cover * Q.x * tex * mix(0.9, 0.95, uDusk));
    // the glow fades out before the bound, so it never shows the bound's circle
    glow += inkC * (Q.x * uDusk * 0.2 * exp(-max(dist, 0.0) / 0.018) * (1.0 - cover) * (1.0 - smoothstep(0.55, 1.0, length(d) / bound)));
  }
  col += glow;
  // the rings: a line two and a half pixels wide or more
  for (int i = 0; i < ${NR}; i++) {
    if (i >= uNR) break;
    vec4 R = dat(i, 2);
    float w = max(0.012, 1.25 * px);
    float l = abs(length(uv - R.xy) - R.z);
    col = mix(col, uRing, R.w * (1.0 - smoothstep(w - px, w + px, l)));
  }
  // the particles: dots of ink, splashes of water, hearts and sparkles in the accent
  vec3 water = mix(vec3(0.05, 0.3, 0.6), vec3(0.45, 0.75, 1.0), uDusk);
  for (int i = 0; i < ${NPART}; i++) {
    if (i >= uNS) break;
    vec4 A = dat(i, 3), B = dat(i, 4);
    vec2 d = uv - A.xy;
    if (A.w < 0.004 || dot(d, d) > (A.z * 1.6 + 0.02) * (A.z * 1.6 + 0.02)) continue;
    float dist; vec3 c;
    if (B.x < 0.5) { dist = length(d) - A.z; c = mix(uInk, uDuck, 0.5); }
    else if (B.x < 1.5) { dist = sdHeart(rot(d, B.y) / A.z) * A.z; c = uRing; }
    else if (B.x < 2.5) { dist = sdSpark(rot(d, B.y) / A.z) * A.z / 3.5; c = mix(uRing, vec3(1.0, 0.9, 0.6), 0.35); }
    else { dist = abs(length(d) - A.z) - max(0.006, 0.8 * px); c = water; }
    col = mix(col, c, A.w * (1.0 - smoothstep(-px, px, dist)));
  }
  o = vec4(col, 1.0);
}`;

const FINAL_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform vec2 uRes;
uniform float uFrame, uOpacity, uVig, uExposure;
out vec4 o;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = texture(uScene, uv).rgb * uExposure;
  c *= 1.0 - uVig + uVig * pow(16.0 * uv.x * uv.y * (1.0 - uv.x) * (1.0 - uv.y), 0.3);   // a soft vignette
  // a soft clip, not ACES: the paper is flat light already in 0..1, and a filmic curve would grey the pastels
  c = mix(c, 0.85 + 0.15 * (1.0 - exp(-(c - 0.85) / 0.15)), step(0.85, c));
  c = srgb(c) * uOpacity;
  c += (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0;   // ±0.5/255: no banding
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export function createScene() {
  let gl = null, W = 0, H = 0, progs = null, T = null, floatOk = false, scale = 0.5;
  const DATA = new Float32Array(4 * DW * DH);
  let dataTex = null;
  const st = {
    vtrail: [], vqueue: [], visitAt: null, visits: 0, parts: [], partsMade: 0, hearts: 0, sparks: 0, splashes: 0, kickAt: -1e9, snareAt: -1e9,
    busy: false, busyLvl: 0, section: null, autoPlays: 0, hopPeak: 0, crossings: 0,
    seed: 1, walker: null, duck: null, trail: [], dtrail: [], duckClock: null, duckSteps: 0, rings: [], stepClock: null, prevBeats: null, lastT: null, act: 0, onset: M.onsetCreate(),
    zoomUntil: null, pending: [], triggerLog: [], triggerEnv: [0, 0, 0], frames: 0, metrics: {}, view: null,
    steps: 0, stepsFromEnergy: 0, kicks: 0, ringsMade: 0, lastRate: null, pounces: 0, zooms: 0, pressPeak: 1, ringPeak: 0, eventRingPeak: 0, minAlive: Infinity, maxAlive: 0, sections: {},
  };
  const nRings = () => st.rings.length;

  function compile(fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS_FULL], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); gl.deleteProgram(p); throw new Error('36 paw walk shader: ' + log); }
      gl.attachShader(p, s); gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error('36 paw walk link: ' + log); }
    const u = {}, nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < nu; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
    return { p, u };
  }
  function target(w, h) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    const make = fl => gl.texImage2D(gl.TEXTURE_2D, 0, fl ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, fl ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    make(floatOk);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    let ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (!ok && floatOk) { floatOk = false; gl.bindTexture(gl.TEXTURE_2D, t); make(false); ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; }   // 8 bits, dithered at the end
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, null);
    if (!ok) { gl.deleteFramebuffer(f); gl.deleteTexture(t); throw new Error(`36 paw walk: framebuffer ${w}x${h} incomplete`); }
    return { t, f, w, h };
  }
  function freeTargets() { if (T) { gl.deleteTexture(T.scene.t); gl.deleteFramebuffer(T.scene.f); } T = null; }
  // the paper and prints at the render scale (960x540 at 1080p by default, the capture size), upscaled by the final pass
  function resize(w, h) {
    if (!gl || !(w > 0 && h > 0)) return;
    if (T && W === w && H === h && T.scale === scale) return;
    freeTargets(); W = w; H = h;
    T = { scene: target(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))), scale };
  }
  function setRenderScale(s) { if (Number.isFinite(s)) { scale = Math.max(0.25, Math.min(1, s)); if (gl && W && H) { const w = W, h = H; W = 0; resize(w, h); } } return scale; }
  function init(g, { width, height, seed = 1, renderScale = 0.5 }) {
    gl = g; st.seed = Math.max(1, Math.round(+seed) || 1); scale = Math.max(0.25, Math.min(1, +renderScale || 0.5));
    floatOk = !!gl.getExtension('EXT_color_buffer_float');
    progs = { scene: compile(SCENE_FS), final: compile(FINAL_FS) };
    // the prints, rings and particles: 32-bit floats read with texelFetch (no filtering, so no extension is needed)
    dataTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, dataTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, DW, DH, 0, gl.RGBA, gl.FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    resize(width, height);
    reset();
  }
  function dispose() {
    if (!gl) return;
    freeTargets();
    if (dataTex) gl.deleteTexture(dataTex); dataTex = null;
    for (const p of Object.values(progs || {})) gl.deleteProgram(p.p);
    progs = null; gl = null; W = H = 0;
  }
  // Play pressed (or a new slot): a fresh walker where the seed puts it; its first frame lays a trail behind it
  function reset() {
    st.walker = M.walkerAt(st.seed); st.duck = M.duckAt(st.walker, st.seed); st.trail = []; st.dtrail = []; st.rings = []; st.stepClock = null; st.duckClock = null;
    st.prevBeats = null; st.lastT = null; st.onset = M.onsetCreate(); st.zoomUntil = null; st.pending = [];
    st.vtrail = []; st.vqueue = []; st.visitAt = null; st.parts = []; st.kickAt = -1e9; st.snareAt = -1e9; st.busy = false; st.busyLvl = 0; st.section = null;
  }

  // triggers: 1 "zoomies" (three times the steps for two bars); 2 "pounce" (four paws at once, a big ring);
  // 3 "visitor" (the dinosaur or the pirate, now)
  function press(slot, holdMs = 0, now = performance.now()) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: null, quantisedTo: now, fired: null };
    st.triggerLog.push(e); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot !== 1 && slot !== 2 && slot !== 3) { e.fired = false; return false; }
    st.pending.push({ slot, e });
    return true;
  }
  function release() { return true; }

  function spawn(list, born) {
    for (const p of list) { st.parts.push({ ...p, born }); st.partsMade++; }
    if (st.parts.length > NPART) st.parts.splice(0, st.parts.length - NPART);
  }
  // live: a step taken now (it kicks out a puff); not for the trail laid on the first frame
  function land(pr, born, live = false) {
    if (live) spawn(M.puffOf(pr, st.seed), born);
    st.trail.push({ ...pr, born, jit: M.unit(st.seed, 3000 + pr.i) });
    if (st.trail.length > M.TRAIL.N + 4) st.trail.splice(0, st.trail.length - (M.TRAIL.N + 4));
  }
  // a duck's step: phase is how far the cat is through its own step (0 when they step together)
  function waddle(gait, phase, born, k = 1, live = false) {
    const sgn = st.duck.sgn, pr = M.duckStep(st.duck, st.walker, gait.stride * k, phase);
    if (live) {
      spawn([M.splashOf(pr.x, pr.y)], born); st.splashes++;
      // the duck crosses over behind the cat: hearts between them
      if (st.duck.sgn !== sgn) { spawn(M.heartsOf((st.walker.x + st.duck.x) / 2, (st.walker.y + st.duck.y) / 2 + 0.05, st.seed, st.crossings), born); st.crossings++; st.hearts++; }
    }
    st.dtrail.push({ ...pr, born, jit: M.unit(st.seed, 5000 + pr.i) });
    if (st.dtrail.length > M.DUCK_TRAIL.N) st.dtrail.splice(0, st.dtrail.length - M.DUCK_TRAIL.N);
  }
  function visit(at) {
    const kind = M.visitorKind(st.seed, st.visits);
    st.vqueue.push(...M.visitorPrints(kind, st.seed, st.visits, at)); st.visits++;
  }
  function pounce(gait, b, BT) {
    const ps = M.pouncePrints(st.walker, gait, st.seed);
    for (const p of ps) land(p, b, true);
    const c = ps.reduce((a, p) => [a[0] + p.x / 4, a[1] + p.y / 4], [0, 0]);
    ring(c[0], c[1], b, Math.max(0.6, BT.ring) * 1.5, true); st.pounces++;
    spawn(M.sparksOf(c[0], c[1], st.seed, st.pounces), b); st.sparks++;
  }
  // a pounce's or a dinosaur's ring is an event, not a kick: it shows at beat 0 too, but never over the kick ring's cap
  function ring(x, y, born, amp, event = false) {
    if (!(amp > 0)) return;
    if (event) amp = Math.min(M.BEAT.RING_CAP, amp);
    st.rings.push({ x, y, born, amp }); st.ringsMade++; if (st.rings.length > NR) st.rings.shift();
    if (event) st.eventRingPeak = Math.max(st.eventRingPeak, amp); else st.ringPeak = Math.max(st.ringPeak, amp);
  }

  function frame({ target = null, t, beats, bpb = 4, bpm = 120, controls: ctl = {}, now = performance.now(), kicks, beatWeight, energy }) {
    if (!gl) return;
    const fw = target ? target.width : W, fh = target ? target.height : H;
    resize(fw, fh);
    const tNow = Number.isFinite(t) ? t : now / 1000;
    const dt = st.lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, tNow - st.lastT)); st.lastT = tNow;
    const b = Number.isFinite(beats) ? beats : 0;
    const dB = st.prevBeats === null ? 0 : b - st.prevBeats;
    const jumped = st.prevBeats !== null && !(dB >= 0 && dB <= 4);   // a seek, forceDrop or Stop: the trail stays, the clock follows
    const w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    const E = energy || { kick: 0, level: 0, bands: {} };
    const level = Number.isFinite(E.level) ? E.level : 0;
    st.act += (M.clamp01(w + (1 - w) * level * 1.6) - st.act) * (1 - Math.exp(-dt / 0.6));
    const BT = M.beatTerms(ctl.beatGain);
    const gait = M.gaitOf(ctl.animal ?? 0), pace = M.paceRate(ctl.pace ?? 0.5);
    // busy music: they trot (the level eased over a second or so, with two thresholds so it does not flicker)
    st.busyLvl += (level - st.busyLvl) * (1 - Math.exp(-dt / M.PLAY.BUSY_TAU));
    st.busy = w >= 0.5 && M.busyNext(st.busy, st.busyLvl);
    if (st.visitAt === null) st.visitAt = b + M.VISIT.FIRST;

    // the first frame: a trail of 16 steps behind the walker, already landed, so the page is never bare
    if (st.prevBeats === null && !st.trail.length) {
      for (let k = 0; k < 16; k++) {
        const born = b - (16 - k) / pace - 1;
        land(M.stepPrint(st.walker, gait, st.seed), born);
        for (let j = 0; j < M.DUCK.RATE; j++) waddle(gait, (j + 0.5) / M.DUCK.RATE, born + (j + 0.5) / (pace * M.DUCK.RATE));
      }
    }
    for (const { slot, e } of st.pending.splice(0)) {
      if (slot === 1) { st.zoomUntil = b + M.ZOOM.BEATS; st.zooms++; }
      else if (slot === 2) pounce(gait, b, BT);
      else visit(Math.ceil(b));
      e.fired = true; e.firedAt = now;
    }
    // they play by themselves: on each drop (the paper turning) zoomies, or a pounce with sparkles; now and then a visitor
    const section = Math.floor(b / M.SECTION);
    if (st.section !== null && section !== st.section && !jumped && w >= 0.5) {
      if (M.dropAction(section) === 'zoomies') { st.zoomUntil = b + M.ZOOM.BEATS; st.zooms++; } else pounce(gait, b, BT);
      st.autoPlays++;
    }
    st.section = section;
    if (jumped) st.visitAt = b + M.VISIT.FIRST;
    else if (b >= st.visitAt) { visit(Math.ceil(b)); st.visitAt = b + M.lerp(M.VISIT.GAP[0], M.VISIT.GAP[1], M.unit(st.seed, 7500 + st.visits)); }
    const zoom = st.zoomUntil !== null && b < st.zoomUntil;
    if (st.zoomUntil !== null && !zoom) st.zoomUntil = null;
    const rate = Math.min(M.PLAY.RATE_MAX, pace * (zoom ? M.ZOOM.RATE : 1) * (st.busy ? M.PLAY.TROT : 1));

    // the steps: on the clock (a paw on each beat at the default pace) when there is a beat; without one, on the
    // music's own kicks. A jump of the clock moves the step count with it and lands nothing.
    const sc = b * rate;
    // a jump of the clock, or the pace changing (a knob, zoomies): the count follows, nothing lands at once
    const dc = sc * M.DUCK.RATE + 0.5;   // half a duck step after the cat's: the off-beat
    if (st.stepClock === null || jumped || rate !== st.lastRate) { st.stepClock = sc; st.duckClock = dc; }
    st.lastRate = rate;
    const kStride = zoom ? M.ZOOM.STRIDE : 1;
    let stepped = null;
    if (w >= 0.5) {
      for (let n = 0; Math.floor(sc) > Math.floor(st.stepClock) && n < 8; n++) {
        st.stepClock = Math.floor(st.stepClock) + 1;
        const pr = M.stepPrint(st.walker, gait, st.seed, zoom ? M.ZOOM.STRIDE : 1);
        land(pr, st.stepClock / rate, true); st.steps++; stepped = pr;
      }
      st.stepClock = Math.max(st.stepClock, sc);
      // the duck after the cat (so on a beat they step together, the duck to where the cat just was)
      for (let n = 0; Math.floor(dc) > Math.floor(st.duckClock) && n < 16; n++) {
        st.duckClock = Math.floor(st.duckClock) + 1;
        const m = st.duckClock - 0.5;
        waddle(gait, (((m % M.DUCK.RATE) + M.DUCK.RATE) % M.DUCK.RATE) / M.DUCK.RATE, m / (rate * M.DUCK.RATE), kStride, true); st.duckSteps++;
      }
      st.duckClock = Math.max(st.duckClock, dc);
    } else { st.stepClock = sc; st.duckClock = dc; }
    const fromEnergy = !jumped && M.energyOnset(st.onset, E.kick, tNow) && w < 0.5;
    if (fromEnergy) { const pr = M.stepPrint(st.walker, gait, st.seed); land(pr, b, true); waddle(gait, 0.5, b, 1, true); st.duckSteps++; st.steps++; st.stepsFromEnergy++; stepped = pr; }

    // the kick: a ring from the newest paw (the clock's kicks this frame, else the beat crossing; no beat: the onset)
    let nk = 0;
    if (!jumped && w >= 0.5) {
      if (Array.isArray(kicks)) nk = kicks.length;
      else if (st.prevBeats !== null && Math.floor(b) > Math.floor(st.prevBeats)) nk = 1;
    }
    st.kicks += nk;
    const newest = st.trail[st.trail.length - 1];
    if (nk > 0 && newest) ring(newest.x, newest.y, b, BT.ring * w);
    if (fromEnergy && stepped) ring(stepped.x, stepped.y, b, BT.ring * (1 - w) * M.clamp01(E.kick));
    if (nk > 0 || fromEnergy) st.kickAt = b;
    if (!jumped && w >= 0.5 && st.prevBeats !== null && Math.floor(b) > Math.floor(st.prevBeats) && M.isSnare(Math.floor(b), bpb)) st.snareAt = Math.floor(b);
    if (jumped) { st.kickAt = -1e9; st.snareAt = -1e9; st.vqueue = []; }
    // the visitors' prints land on their beats: a dinosaur's with a big ring and a cloud of dust, a boot with a puff
    while (st.vqueue.length && st.vqueue[0].at <= b) {
      const v = st.vqueue.shift();
      st.vtrail.push({ ...v, born: v.at, jit: M.unit(st.seed, 13000 + v.i) });
      if (v.kind === M.VKIND.DINO) { ring(v.x, v.y, v.at, Math.max(0.6, BT.ring) * 1.4, true); spawn(M.puffOf(v, st.seed, 9, 2.4), v.at); }
      else if (v.kind === M.VKIND.BOOT) spawn(M.puffOf(v, st.seed, 3, 0.8), v.at);
    }
    st.vtrail = st.vtrail.filter(v => b - v.born < M.VISIT.AGE[1] && b >= v.born - 1e-6).slice(-M.VISIT.N);
    st.parts = st.parts.filter(p => b - p.born < p.life && b >= p.born - 1e-6);
    st.rings = st.rings.filter(r => b - r.born <= M.RING.END && b >= r.born - 1e-6);

    // what goes to the shader: the prints oldest first (rank 0 is the newest), the live rings
    // both trails, each faded by its own rank, merged oldest first so a newer print lands on top whichever it is
    const all = [];
    for (const [tr, T, kind] of [[st.trail, M.TRAIL, 0], [st.dtrail, M.DUCK_TRAIL, 1]]) {
      for (let k = 0; k < tr.length; k++) { const pr = tr[k], age = Math.max(0, b - pr.born); all.push({ pr, age, a: M.alphaOf(tr.length - 1 - k, age, T), kind }); }
    }
    for (const v of st.vtrail) { const age = Math.max(0, b - v.born); all.push({ pr: v, age, a: M.visitAlpha(age, v.kind), kind: v.kind }); }
    all.sort((u, v) => u.pr.born - v.pr.born);
    const n = Math.min(NP, all.length), skip = all.length - n;
    let alive = 0, duckAlive = 0, visitAlive = 0, pressNow = 1, hopNow = 0;
    DATA.fill(0);
    const tKick = b - st.kickAt, tSnare = b - st.snareAt;
    for (let k = 0; k < n; k++) {
      const { pr, age, a, kind } = all[skip + k], pz = M.pressOf(age, BT.press), rank = n - 1 - k;
      if (a > 0.05) { if (kind === 1) duckAlive++; else if (kind === 0) alive++; else visitAlive++; }
      pressNow = Math.max(pressNow, pz);
      // the dance: the kick's hop running back down the trail, the snare's wiggle of the duck's feet
      const hop = BT.hop * w * M.hopOf(tKick, rank), wig = kind === 1 ? BT.wiggle * w * M.wiggleOf(tSnare) : 0;
      hopNow = Math.max(hopNow, hop);
      const o = 4 * k, o1 = 4 * (DW + k);
      DATA[o] = pr.x; DATA[o + 1] = pr.y + M.DANCE.LIFT * hop * pr.size; DATA[o + 2] = pr.ang + wig; DATA[o + 3] = pr.size * pz * (1 + hop) * (pr.side < 0 ? -1 : 1);
      DATA[o1] = a; DATA[o1 + 1] = kind; DATA[o1 + 2] = Math.exp(-age * 1.5); DATA[o1 + 3] = pr.jit;
    }
    st.hopPeak = Math.max(st.hopPeak, hopNow);
    let ns = 0;
    for (const p of st.parts) {
      const q = M.partAt(p, b - p.born);
      if (!q || q.a < 0.004 || ns >= NPART) continue;
      const o = 4 * (3 * DW + ns), o1 = 4 * (4 * DW + ns);
      DATA[o] = q.x; DATA[o + 1] = q.y; DATA[o + 2] = q.r; DATA[o + 3] = q.a; DATA[o1] = p.kind; DATA[o1 + 1] = q.spin;
      ns++;
    }
    st.pressPeak = Math.max(st.pressPeak, pressNow);
    if (st.frames > 2) { st.minAlive = Math.min(st.minAlive, alive); st.maxAlive = Math.max(st.maxAlive, alive); }
    let nr = 0;
    for (const r of st.rings) { const g = M.ringAt(b - r.born, r.amp); if (g && g.a > 0.003 && nr < NR) { DATA.set([r.x, r.y, g.r, Math.min(1, g.a)], 4 * (2 * DW + nr)); nr++; } }
    const dusk = M.clamp01(ctl.dusk ?? 0), pal = M.paletteAt(b, dusk);
    st.sections[pal.name] = (st.sections[pal.name] || 0) + 1;
    st.prevBeats = b;

    // ======================= draw
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f); gl.viewport(0, 0, T.scene.w, T.scene.h);
    const sp = progs.scene, su = sp.u; gl.useProgram(sp.p);
    gl.uniform2f(su.uRes, T.scene.w, T.scene.h);
    gl.uniform1f(su.uFit, Math.max(1, (16 / 9) / (T.scene.w / T.scene.h)));
    gl.uniform1f(su.uDrift, (b % 4096) * 0.5);
    gl.uniform1f(su.uDusk, dusk); gl.uniform1f(su.uAnimal, M.clamp01(ctl.animal ?? 0));
    if (su.uSeed) gl.uniform1f(su.uSeed, (st.seed % 97) * 0.37);
    gl.uniform3fv(su.uA, pal.a); gl.uniform3fv(su.uB, pal.b); gl.uniform3fv(su.uC, pal.c); gl.uniform3fv(su.uInk, pal.ink); gl.uniform3fv(su.uRing, pal.ring); gl.uniform3fv(su.uDuck, pal.duck);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, dataTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, DW, DH, gl.RGBA, gl.FLOAT, DATA);
    gl.uniform1i(su.uData, 0);
    gl.uniform1i(su.uN, n); gl.uniform1i(su.uNR, nr); gl.uniform1i(su.uNS, ns);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null); gl.viewport(0, 0, fw, fh);
    const fp = progs.final, fu = fp.u; gl.useProgram(fp.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.scene.t); gl.uniform1i(fu.uScene, 0);
    gl.uniform2f(fu.uRes, fw, fh);
    gl.uniform1f(fu.uFrame, st.frames % 1024); gl.uniform1f(fu.uOpacity, ctl.opacity ?? 1);
    gl.uniform1f(fu.uVig, M.lerp(0.18, 0.5, dusk)); gl.uniform1f(fu.uExposure, ctl.intensity ?? 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // leave the GL state as found (#85 GL rules)
    gl.bindTexture(gl.TEXTURE_2D, null); gl.useProgram(null);
    st.frames++;
    st.view = { bar: Math.floor(b / bpb), beats: b, palette: pal.name, section: pal.section, prints: n, rings: nr, particles: ns, zoom, busy: st.busy,
      floatTargets: floatOk, render: [T.scene.w, T.scene.h], canvas: [fw, fh] };
    st.metrics = { act: st.act, w, steps: st.steps, stepsFromEnergy: st.stepsFromEnergy, duckSteps: st.duckSteps, duckAlive, kicks: st.kicks, rings: st.ringsMade, pounces: st.pounces, zooms: st.zooms,
      alive, minAlive: Number.isFinite(st.minAlive) ? st.minAlive : alive, maxAlive: st.maxAlive, pace, rate, animal: M.clamp01(ctl.animal ?? 0), dusk,
      size: gait.size, pressPeak: st.pressPeak, ringPeak: st.ringPeak, eventRingPeak: st.eventRingPeak, palettes: { ...st.sections },
      visits: st.visits, visitAlive, particles: ns, partsMade: st.partsMade, hearts: st.hearts, sparks: st.sparks, splashes: st.splashes, autoPlays: st.autoPlays,
      busy: st.busy, hopPeak: st.hopPeak, hop: hopNow,
      beat: { g: BT.g, press: BT.press, ring: BT.ring, now: pressNow - 1 } };
  }

  return {
    id: '36-paw-walk', title: '36 · Paw Walk',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger(name) { const i = ['zoomies', 'pounce', 'visitor'].indexOf(name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get triggerLog() { return st.triggerLog; }, get triggerEnv() { return st.triggerEnv; },
      get frames() { return st.frames; }, get renderScale() { return scale; }, get rings() { return nRings(); } },
  };
}

// the #85 manifest: macros, triggers, detail inputs (the host reads the same lists)
export const MACROS = [
  { slot: 'macro1', name: 'animal', label: 'cat … dog', default: 0, quantise: 'none' },
  { slot: 'macro2', name: 'pace', label: 'pace', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'dusk', label: 'day … dusk', default: 0, quantise: 'none' },
  { slot: 'macro4', name: 'intensity', label: 'intensity', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'zoomies', label: 'zoomies', key: 'Z', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger2', name: 'pounce', label: 'pounce', key: 'X', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger3', name: 'visitor', label: 'visitor', key: 'C', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.5, min: 0.25, max: 1 },
];
// macro 4 → the light (0.6 … 1.4 ×; 1 at the default 0.5)
export const intensityOf = m => 0.6 + 0.8 * M.clamp01(m);
const scene = createScene();
export default {
  ...scene,
  inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL],
  pin: ['seed'], outputs: [],
  macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 1 },
};

// the scene host's adapter (experiments/host/adapters.js has the shape). Knobs: beat on 1 (the host's), animal 2,
// pace 3, dusk 4; the paper turns to the next pastel pair every 16 bars, which is the drop
const knobsOf = (params, names) => Object.fromEntries([['beat', params.beatKnob], ...names.map(n => [n, params[n + 'Knob']])]);
export const HOST = {
  title: '36 · Paw Walk', hudName: '36 paw walk', surface: 'paper',
  theme: { text: '#fff1e6', h3: '#ff9ec4', label: '#e6dcef', border: '#3a2f45', button: '#151020', on: '#3a2440', onBorder: '#ff9ec4', link: '#9fd8f5' },
  drop: [16, 0], lanes: ['kick'], knobs: { animal: 2, pace: 3, dusk: 4 }, macroAliases: ['animal', 'pace', 'dusk'], detail: [],
  hud: (m, v) => ` · ${v.prints} prints${v.zoom ? ' · zoomies' : ''}${v.busy ? ' · trot' : ''} · ${m.rate} a beat · ${v.palette} · beat ${m.w.toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get paws() {
      const m = S.metrics || {}, v = S.view || {};
      return { act: m.act, w: m.w, steps: m.steps, stepsFromEnergy: m.stepsFromEnergy, duckSteps: m.duckSteps, duckAlive: m.duckAlive, kicks: m.kicks, rings: m.rings, pounces: m.pounces, zooms: m.zooms,
        alive: m.alive, minAlive: m.minAlive, maxAlive: m.maxAlive, pace: m.pace, rate: m.rate, animal: m.animal, dusk: m.dusk, size: m.size,
        pressPeak: m.pressPeak, ringPeak: m.ringPeak, eventRingPeak: m.eventRingPeak, palettes: m.palettes, palette: v.palette, beats: v.beats,
        visits: m.visits, visitAlive: m.visitAlive, particles: m.particles, partsMade: m.partsMade, hearts: m.hearts, sparks: m.sparks, splashes: m.splashes,
        autoPlays: m.autoPlays, busy: m.busy, hopPeak: m.hopPeak,
        knobs: knobsOf(params, ['animal', 'pace', 'dusk']), controls: state.ctlNow };
    },
    comfort: { PRESS_MAX: 1 + M.BEAT.PRESS_CAP, RING_MAX: M.BEAT.RING_CAP * 1.5, HOP_MAX: M.DANCE.HOP_CAP },
  }),
};
