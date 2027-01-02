// 45 · Zeta Canyon: the canyon of 11-riemann-show.html as a scene on the scene host: scene.html?s=45-zeta-canyon.
// The look is the old canyon's; what differs: the ring glow is bounded and the final pass rolls the brightest channel off
// keeping the hue (the white hills); the march cannot run out of steps over flat ground (the black streaks); no number
// labels; the shake is seeded on clock time; the flight keeps its own zero count (no jump on a clock jump) and a veil
// covers the restart; the phase is baked as cos/sin (no rainbow seam on the critical line); the terrain is baked to
// t = 170 (the view reached past the old bake's edge); no frame-wide downbeat flash, and the kick's light is on the ring
// crests and the pits, not a gain on the whole frame (the box's light rows: the old pump doubled the frame's mean L in
// 50 ms on every kick).
import * as M from './45-zeta-canyon-math.mjs';

const ZEROS = M.findZeros(M.T_BAKE);
const C_GPU = new Float32Array(M.borweinCoeffs(M.NB_GPU));
const LZ_W = 256, LZ_H = 2880, LZ_S0 = -1.5, LZ_S1 = 2.5;
const BUMP_W = 512, BUMP_H = 1024;
const f1 = x => x.toFixed(2);
export const LIGHT = { BROAD_K: 0.75, CREST_K: 2.4, HALO_CORE: 4.0, GROUND: 1.06, RING_IN: 0.5, BAR_IN: 0.5, NEAR0: 3.0, NEAR1: 14.0, FILL: 0.33, LIFT_NEAR0: 2.0, LIFT_NEAR1: 9.0 };

const VS = `#version 300 es
out vec2 vUv;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const ZETA_GLSL = `
const float PI = 3.14159265, LN2 = 0.69314718, LNPI = 1.14472989;
uniform float uC[${M.NB_GPU}];
vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 cdiv(vec2 a, vec2 b) { return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / dot(b, b); }
vec2 cexp(vec2 z) { return exp(z.x) * vec2(cos(z.y), sin(z.y)); }
vec2 clog(vec2 z) { float m = max(abs(z.x), abs(z.y)); vec2 u = z / max(m, 1e-30); return vec2(log(m) + 0.5 * log(dot(u, u)), atan(z.y, z.x)); }
vec2 csin(vec2 z) { return vec2(sin(z.x) * cosh(z.y), cos(z.x) * sinh(z.y)); }
vec2 clogsin(vec2 z) {
  if (abs(z.y) <= 1.0) return clog(csin(z));
  float sg = sign(z.y); vec2 w = vec2(z.x, abs(z.y));
  vec2 e2 = cexp(vec2(-2.0 * w.y, 2.0 * w.x));
  vec2 r = vec2(w.y - 0.69314718, 1.57079633 - w.x) + clog(vec2(1.0, 0.0) - e2);
  return vec2(r.x, sg * r.y);
}
vec2 eta(vec2 s) {
  vec2 acc = vec2(0.0);
  for (int k = 0; k < ${M.NB_GPU}; k++) acc += (k % 2 == 0 ? 1.0 : -1.0) * uC[k] * cexp(-s * log(float(k + 1)));
  return -acc;
}
vec2 logZetaRight(vec2 s) { return clog(cdiv(eta(s), vec2(1.0, 0.0) - cexp((vec2(1.0, 0.0) - s) * LN2))); }
vec2 logGamma(vec2 z) {
  float c[9] = float[9](0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7);
  z -= vec2(1.0, 0.0);
  vec2 x = vec2(c[0], 0.0);
  for (int i = 1; i < 9; i++) x += cdiv(vec2(c[i], 0.0), z + vec2(float(i), 0.0));
  vec2 t = z + vec2(7.5, 0.0);
  return vec2(0.5 * log(2.0 * PI), 0.0) + cmul(z + vec2(0.5, 0.0), clog(t)) - t + clog(x);
}
vec2 logZeta(vec2 s) {
  if (s.x >= 0.5) return logZetaRight(s);
  vec2 r = vec2(1.0, 0.0) - s;
  return s * LN2 + (s - vec2(1.0, 0.0)) * LNPI + clogsin(s * (PI * 0.5)) + logGamma(r) + logZetaRight(r);
}`;

// the bake: log|ζ| and the phase as (cos, sin), so linear filtering never crosses a 2π jump (the old bake stored the
// angle; the left half's angle is a sum of logs on another branch, and the filter drew a rainbow seam along σ = ½)
const BAKE_FS = `#version 300 es
precision highp float;
${ZETA_GLSL}
in vec2 vUv;
out vec4 o;
void main() {
  vec2 s = vec2(mix(${f1(LZ_S0)}, ${f1(LZ_S1)}, vUv.x), vUv.y * ${M.T_BAKE.toFixed(1)});
  vec2 lz = logZeta(s);
  o = vec4(clamp(lz.x, -12.0, 12.0), cos(lz.y), sin(lz.y), 1.0);
}`;

const RIPPLE_GLSL = `
// shade false: the lift (the bump bake and the exact heights), at full weight from the beat; shade true: the glow at a
// shaded pixel, the rings growing in and their crests' sum (z), and the crest of this beat's ring alone (w: the one
// band the kick lights, #598)
vec4 ripple(vec2 xz, bool shade) {
  float beat = fract(uRingBeats), bar = fract(uRingBeats / 4.0), s = 0.0, c = 0.0, c1 = 0.0, dmin = 1e3;   // the beats from the kick at or after the beat (kickAlignStep)
  for (int k = 0; k < 8; k++) {
    float d = length(vec2(xz.x, xz.y - uZ[k]));
    dmin = min(dmin, d);
    if (d > 18.0) continue;
    float a1 = (d - 1.2 - beat * 6.0) * 2.2, a2 = (d - 1.2 - (beat + 1.0) * 6.0) * 2.2, a3 = (d - 1.2 - bar * 16.0) * 1.4;
    float w1 = 1.0 - 0.6 * beat, w2 = 0.4 * (1.0 - beat), w3 = 1.6 * (1.0 - bar);
    // the glow of a ring grows in as it leaves the pit (the box's light rows: lit at full strength from its first frame,
    // the beat's and the bar's rings lit a bright mound under the camera in two frames on every downbeat); the lift lands
    // on the beat (the brief's keep), so only the light is eased
    if (shade) { w1 *= smoothstep(0.0, ${LIGHT.RING_IN.toFixed(3)}, beat); w3 *= smoothstep(0.0, ${LIGHT.BAR_IN.toFixed(3)}, bar); }
    s += exp(-a1 * a1) * w1 + exp(-a2 * a2) * w2 + exp(-a3 * a3) * w3;
    if (shade) { a1 *= 2.6; a2 *= 2.6; a3 *= 2.6; c += exp(-a1 * a1) * w1 + exp(-a2 * a2) * w2 + exp(-a3 * a3) * w3; c1 += exp(-a1 * a1) * w1; }   // the same rings, their crests only
  }
  float ab = (dmin - 1.2 - uBigAge * 14.0) * 1.2;
  s += uBig * exp(-ab * ab) * 2.0;   // the button's big ring, from the nearest pit
  if (shade) { ab *= 2.6; c += uBig * exp(-ab * ab) * 2.0; }
  return vec4(s, dmin, c, c1);
}`;

const BUMP_FS = `#version 300 es
precision highp float;
uniform float uKick, uBeats, uRingBeats, uLift, uBig, uBigAge;
uniform float uZ[8];
uniform vec4 uBox;
in vec2 vUv;
out vec4 o;
${RIPPLE_GLSL}
void main() {
  vec3 r = ripple(uBox.xy + vUv * uBox.zw, false).xyz;
  o = vec4(uLift * r.x * (0.6 + uKick), smoothstep(0.0, 1.2, r.y), r.x, 1.0);
}`;

const CANYON_FS = `#version 300 es
precision highp float;
uniform sampler2D uLZ, uBump;
uniform vec4 uBox;
uniform vec3 uEye, uFwd, uRight, uUp;
uniform float uAspect, uKick, uPad, uFlash, uSnare, uHat, uBeats, uRingBeats, uLift, uBig, uBigAge, uVeil, uRingMax;
uniform float uZ[8];
uniform int uDebug;   // 1: the qa pass (misses, colour before the final pass), never in a show frame
in vec2 vUv;
out vec4 o;
const float SX = 4.0, PI = 3.14159265, BUMP_MAX = 1.8;
const float BROAD = 0.55, BROAD_MAX = 1.2;   // the share of the old broad ring light kept under the crests (look loop round 2: the ordinary frames' light)
// the kick off the whole frame (the box's light rows): the broad light is steady at its level over an average beat, the
// crests take the kick, the pits' halo core the kick and the downbeat, and GROUND keeps ordinary frames at the level they had
const float BROAD_K = ${LIGHT.BROAD_K.toFixed(3)}, CREST_K = ${LIGHT.CREST_K.toFixed(3)}, HALO_CORE = ${LIGHT.HALO_CORE.toFixed(3)}, GROUND = ${LIGHT.GROUND.toFixed(3)};
const float NEAR0 = ${LIGHT.NEAR0.toFixed(2)}, NEAR1 = ${LIGHT.NEAR1.toFixed(2)}, FILL = ${LIGHT.FILL.toFixed(3)};
const float LIFT_NEAR0 = ${LIGHT.LIFT_NEAR0.toFixed(2)}, LIFT_NEAR1 = ${LIGHT.LIFT_NEAR1.toFixed(2)};
${RIPPLE_GLSL}
float hash2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 lzAt(vec2 xz) {   // (log|ζ|, cos arg, sin arg)
  vec2 uv = vec2((xz.x / SX + 0.5 - ${f1(LZ_S0)}) / ${f1(LZ_S1 - LZ_S0)}, xz.y / ${M.T_BAKE.toFixed(1)});
  return texture(uLZ, uv).rgb;
}
// the rings lift the ground on the beat at full weight, from LIFT_NEAR1 out (ground distance from the eye); in front of
// the camera the lift comes in over LIFT_NEAR0..LIFT_NEAR1 (the box's rise row: ground a few metres away rising on the
// kick filled a 10-degree window, 0.34 in 100 ms). The pit under the camera (~5 out) keeps about 0.4 of its lift.
// Not the glow's near zone: that one is along the ray (NEAR0..NEAR1 of the ray's distance b).
float liftNear(vec2 xz) { return smoothstep(LIFT_NEAR0, LIFT_NEAR1, length(xz - uEye.xz)); }
float baseH(vec2 xz) { return clamp(lzAt(xz).x, -6.0, 3.0) * 0.7 * (1.0 + 0.12 * uKick); }
float H(vec2 xz) {
  vec3 r = ripple(xz, false).xyz;
  float goose = uHat * 0.06 * sin(xz.x * 9.0) * sin(xz.y * 9.0 + uBeats * 3.0);
  return baseH(xz) + min(BUMP_MAX, uLift * r.x * (0.6 + uKick) + goose) * smoothstep(0.0, 1.2, r.y) * liftNear(xz);
}
float Hmarch(vec3 p) {
  float b = baseH(p.xz);
  if (p.y - b > BUMP_MAX + 0.1) return b + BUMP_MAX;
  vec2 uv = (p.xz - uBox.xy) / uBox.zw;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return b;
  vec3 t = texture(uBump, uv).rgb;
  float goose = uHat * 0.06 * sin(p.x * 9.0) * sin(p.z * 9.0 + uBeats * 3.0);
  return b + min(BUMP_MAX, t.r + goose) * t.g * liftNear(p.xz);
}
vec3 hsv(float h, float s, float v) { vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v * mix(vec3(1.0), k, s); }
void main() {
  vec2 q = (vUv * 2.0 - 1.0) * vec2(uAspect, 1.0);
  vec3 rd = normalize(uFwd * 1.6 + uRight * q.x + uUp * q.y);
  vec3 sky = mix(vec3(0.02, 0.02, 0.06), vec3(0.08, 0.04, 0.14), clamp(rd.y * 2.0 + 0.5, 0.0, 1.0));
  float d = 0.05, hitD = -1.0, prevD = 0.05;
  vec3 p;
  // the old march: 180 steps of at least 0.03; a grazing ray over the flat right side used them all up before it got
  // to the ground (11-riemann-show: up to 4155 holes a frame, none with 720 steps). The least step grows with the
  // distance here (far detail is under a pixel), and a ray still under way at the end is taken as ground.
  for (int i = 0; i < 200; i++) {
    p = uEye + rd * d;
    float h = Hmarch(p);
    if (p.y < h) { hitD = d; break; }
    prevD = d;
    d += max(0.02 + 0.006 * d, (p.y - h) * 0.45);
    if (d > 70.0) break;
  }
  // a grazing ray out of steps goes on in coarse steps until it is under the ground, and the bisection below refines
  // it (it was shaded where it stopped, in mid-air); only one still under way after these is taken as ground. Rays
  // going up too (#592's box run, beat gain 3: a ray just above the horizon grazing the taller crests used its 200
  // steps and showed the sky under ground, a hole); one still under way going up stays sky, as before
  if (hitD < 0.0 && d <= 70.0) {
    for (int i = 0; i < 32; i++) {
      p = uEye + rd * d;
      float h = Hmarch(p);
      if (p.y < h) { hitD = d; break; }
      prevD = d;
      d += max(0.1 + 0.015 * d, (p.y - h) * 0.9);
      if (d > 70.0) break;
    }
  }
  bool ranOut = hitD < 0.0 && d <= 70.0;
  if (ranOut && rd.y < 0.0) { hitD = d; prevD = d; }
  vec3 col = sky;
  if (hitD > 0.0) {
    float a = prevD, b = hitD;
    for (int i = 0; i < 8; i++) { float m = 0.5 * (a + b); vec3 pm = uEye + rd * m; if (pm.y < H(pm.xz)) b = m; else a = m; }
    p = uEye + rd * b;
    vec2 e = vec2(0.04, 0.0);
    vec3 n = normalize(vec3(H(p.xz - e.xy) - H(p.xz + e.xy), 2.0 * e.x, H(p.xz - e.yx) - H(p.xz + e.yx)));
    vec4 rr = ripple(p.xz, true);
    vec3 lz = lzAt(p.xz);
    float ph = atan(lz.z, lz.y) / (2.0 * PI);
    float band = fract(lz.x / 0.6931);
    vec3 base = hsv(ph + uPad, 0.75, 0.55 + 0.35 * band);
    float diff = max(0.0, dot(n, normalize(vec3(0.4, 0.8, -0.3))));
    col = base * (0.18 + 0.82 * diff);
    float pit = smoothstep(-5.5, -2.0, lz.x);
    pit = 1.0 - pit;   // 1 deep in a pit (log|ζ| below −5.5), 0 above −2
    col += vec3(1.0, 0.75, 0.45) * pit * (1.2 + 2.5 * uKick + 3.0 * uFlash);
    // the pits' warm halo on the ground round them (they are narrow, and from the drone mostly hidden); the kick and the
    // downbeat light only its core, close to the pit: the broad halo under a zero that is under the camera filled the
    // lower frame on each downbeat (the box's 10-degree window, 0.88)
    float halo = exp(-rr.y * rr.y * 0.9), core = exp(-rr.y * rr.y * HALO_CORE);
    col += vec3(1.0, 0.62, 0.26) * (0.45 * halo + core * (0.8 * uKick + 1.2 * uFlash));
    // the ring crests: the glow follows the crests (narrow), bounded: up to one ring as it was, squashed above toward
    // RING.MAX (the old sum reached ~5 where the crests of several pits met, and the ridge went white)
    float crest = rr.z <= 1.0 ? rr.z : 1.0 + (uRingMax - 1.0) * (1.0 - exp(-(rr.z - 1.0) / (uRingMax - 1.0)));
    float broad = rr.x <= 1.0 ? rr.x : 1.0 + (BROAD_MAX - 1.0) * (1.0 - exp(-(rr.x - 1.0) / (BROAD_MAX - 1.0)));   // round 3: the bar's ring under the camera lit the whole near ground
    // the lines of light (the rings, the snare's bands) come in over the first metres from the eye: a line a few metres
    // away is a band across the lower frame, and a ring passing there lit a whole 10-degree window within 100 ms
    float near = smoothstep(NEAR0, NEAR1, b);
    // the rings' light on the slopes (steady) and their crests (steady); the kick lights only the crest of this beat's
    // ring, one band moving out from each pit (#598: CREST_K · kick on every crest lit much of the frame on each kick;
    // the old page multiplied both by (0.55 + 1.4 kick) and then the whole ground by (1 + 0.45 kick), a pump on the frame)
    float crest1 = min(1.0, rr.w);
    col += hsv(ph + uPad + 0.08, 0.6, 1.0) * (BROAD * broad * BROAD_K + crest * 0.55 + crest1 * CREST_K * uKick) * near
         + hsv(ph + uPad + 0.08, 0.6, 1.0) * FILL * (1.0 - near);   // near the eye, the rings' light as a steady fill at its usual level
    col += vec3(0.7, 0.8, 1.0) * uSnare * smoothstep(0.92, 1.0, sin(p.z * 1.3 - uBeats * 6.2832)) * 0.8 * near;
    col += vec3(1.0) * uHat * step(0.985, hash2(floor(p.xz * 14.0) + floor(uBeats * 4.0))) * 0.9;
    col *= GROUND;
    col = mix(sky, col, exp(-b * 0.028) * (1.0 - smoothstep(58.0, 70.0, b)));   // all sky at the far end, so the end of the view never shows
  }
  col = mix(col, sky, uVeil);
  // why the march stopped: 0 it hit, 1 it ran out going down (taken as ground), 2 it ran out going up (sky), 3 past the far end (sky)
  if (uDebug == 1) { o = vec4(max(col.r, max(col.g, col.b)), ranOut ? (rd.y < 0.0 ? 1.0 : 2.0) : (hitD > 0.0 ? 0.0 : 3.0), hitD > 0.0 ? 1.0 : 0.0, float(col.r >= 1.0) + float(col.g >= 1.0) + float(col.b >= 1.0)); return; }
  o = vec4(col, 1.0);
}`;

// the final pass: the old page wrote these colours straight to an 8-bit target (display values, no sRGB step), so this
// keeps them as they are and only rolls off what is above KNEE in the brightest channel, scaling all three together:
// a crest keeps its hue instead of going white. The old composite's vignette; ±0.5/255 dither.
const FINAL_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform vec2 uRes;
uniform float uFrame, uOpacity, uExposure;
out vec4 o;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
const float KNEE = 0.92;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = max(texture(uScene, uv).rgb, 0.0) * uExposure;   // the intensity range (1 at its middle: the picture as it was)
  float m = max(c.r, max(c.g, c.b));
  if (m > KNEE) c *= (KNEE + (1.0 - KNEE) * (1.0 - exp(-(m - KNEE) / (1.0 - KNEE)))) / m;
  float vig = 1.0 - smoothstep(0.35, 1.25, length(uv - 0.5) * 1.6);   // the old composite's vignette (its smoothstep had its edges reversed)
  c *= (0.55 + 0.45 * vig) * uOpacity;
  c += (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0;
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const norm3 = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function createScene() {
  let gl = null, W = 0, H = 0, progs = null, T = null, lz = null, bump = null, floatOk = false, scale = 0.5;
  const made = { tex: [], fbo: [] };
  const st = { seed: 1, flight: M.flightCreate(), align: M.kickAlignCreate(), frames: 0, big: { age: 9 }, lastT: null, pending: 0, held: false, bigRings: 0, view: null, metrics: {}, load: {}, triggerLog: [], debug: null, white: null };

  function compile(fs, name) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); gl.deleteProgram(p); throw new Error(`45 zeta canyon ${name} shader: ${log}`); }
      gl.attachShader(p, s); gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error(`45 zeta canyon ${name} link: ${log}`); }
    const u = {}, nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < nu; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
    return { p, u };
  }
  function target(w, h) {   // half float (init has made sure the context can render to it)
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); made.tex.push(t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const f = gl.createFramebuffer(); made.fbo.push(f); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, null);
    if (!ok) throw new Error(`45 zeta canyon: framebuffer ${w}x${h} incomplete`);
    return { t, f, w, h };
  }
  function free(x) { if (!x || !gl) return; gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); made.tex = made.tex.filter(t => t !== x.t); made.fbo = made.fbo.filter(f => f !== x.f); }
  function resize(w, h) {
    if (!gl || !(w > 0 && h > 0)) return;
    if (T && W === w && H === h && T.scale === scale) return;
    if (T) free(T.scene);
    W = w; H = h;
    T = { scene: target(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))), scale };
  }
  // clean state for every pass (scene skill section 2: another scene draws on the same context before and after this one)
  function cleanState() {
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
    gl.colorMask(true, true, true, true); gl.bindVertexArray(null);
  }
  function freeAll() {
    if (!gl) return;
    for (const t of made.tex) gl.deleteTexture(t);
    for (const f of made.fbo) gl.deleteFramebuffer(f);
    for (const p of Object.values(progs || {})) gl.deleteProgram(p.p);
    made.tex = []; made.fbo = []; progs = null; T = null; lz = null; bump = null;
    if (st.debug) st.debug.t = null;
    if (st.white) st.white.px = null;
  }
  function init(g, { width, height, seed = 1, renderScale = 0.5 }) {
    const tInit = performance.now();
    gl = g; st.seed = Math.max(1, Math.round(+seed) || 1); scale = Math.max(0.25, Math.min(1, +renderScale || 0.5));
    try {
      floatOk = !!gl.getExtension('EXT_color_buffer_float');
      if (!floatOk) throw new Error('45 zeta canyon: needs EXT_color_buffer_float for the terrain bake');
      progs = {};   // one at a time, so a later one that fails leaves the earlier ones where freeAll finds them
      for (const [k, src] of [['bake', BAKE_FS], ['bump', BUMP_FS], ['canyon', CANYON_FS], ['final', FINAL_FS]]) progs[k] = compile(src, k);
      // the terrain, once: log ζ over σ ∈ [−1.5, 2.5], t ∈ [0, T_BAKE]
      const t0 = performance.now(); st.load = { compile: t0 - tInit };
      lz = target(LZ_W, LZ_H);
      cleanState();
      gl.bindFramebuffer(gl.FRAMEBUFFER, lz.f); gl.viewport(0, 0, LZ_W, LZ_H);
      gl.useProgram(progs.bake.p); gl.uniform1fv(progs.bake.u.uC, C_GPU);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array(4));   // waits for the bake (a float target reads as FLOAT)
      st.load.bake = performance.now() - t0;
      bump = target(BUMP_W, BUMP_H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      resize(width, height);
      st.load.init = performance.now() - tInit; st.load.first = null;
    } catch (e) { freeAll(); gl = null; throw e; }   // the host skips dispose after an init that throws
    reset();
  }
  function dispose() { freeAll(); gl = null; W = H = 0; }
  function reset() { st.flight = M.flightCreate(); st.align = M.kickAlignCreate(); st.big = { age: 9 }; st.lastT = null; st.pending = 0; }
  const setHold = on => { st.held = !!on; return st.held; };
  function press(slot, holdMs = 0, now = performance.now()) {
    st.triggerLog.push({ t: now, slot: `trigger${slot}` }); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot === 2) { setHold(true); return true; }   // a hold: on while the button is down
    if (slot !== 1) return false;
    st.pending++; return true;
  }
  function release(slot) { if (slot === 2) setHold(false); return true; }

  function frame({ target: tgt = null, t, beats, bpb = 4, bpm = 120, controls: ctl = {}, now = performance.now(), beatWeight, energy, lead }) {
    if (!gl) return;
    const fw = tgt ? tgt.width : W, fh = tgt ? tgt.height : H;
    resize(fw, fh);
    const b = Number.isFinite(beats) ? beats : 0, bars = b / bpb;
    const w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    const tFrame = performance.now();
    const BL = M.beatLanes(ctl.beatGain, w, lead, energy && energy.kick), g = BL.g, kick = BL.kick, snare = BL.snare, hat = BL.hat;
    const fl = M.flightStep(st.flight, bars, ZEROS, { speed: ctl.speed, held: st.held || !!ctl.hold });
    const fb = fl.flight;   // the flight's own bars: continuous through a clock jump
    const off = M.kickAlignStep(st.align, b, lead && lead.kick, bpm), ringB = b - off;   // 0 on one clock: as it was
    const flash = M.zeroFlash(M.flashSince(fl.sinceArrival, off, bpb, fl.moving, fl.rate), bpb, bpm);
    const DR = M.driftOf(fb, ctl.colourTurn), pad = DR.pad;
    const camY = M.camHeight(ctl.camHeight);
    const sway = DR.sway;
    const eye = [sway + 0.04 * kick * M.shakeOf(b, st.seed, 0), camY + 0.25 * kick + M.VEIL.RISE * fl.veil, fl.tc - 5];
    const at = [0, -1.2, fl.tc + 4];
    const fwd = norm3(sub3(at, eye)), roll = DR.roll * (M.ROLL.BASE + kick);
    const right = norm3(cross3([Math.sin(roll), Math.cos(roll), 0], fwd)), up = cross3(fwd, right);
    const near = ZEROS.filter(z => z > fl.tc - 8).slice(0, 8); while (near.length < 8) near.push(-1000);
    const box = [-20, fl.tc - 8, 40, 72];
    if (st.pending > 0) { st.pending = 0; st.big.age = 0; st.bigRings++; }
    const bigAge = st.big.age, big = bigAge < 1.5 ? 1 - bigAge / 1.5 : 0;
    // the big ring ages by the frame's own time (t, seconds), not a frame count: 1.5 s at any frame rate (a jump of t, 0.1 s at most)
    st.big.age += Number.isFinite(t) && st.lastT !== null ? Math.max(0, Math.min(0.1, t - st.lastT)) : 1 / 60;
    st.lastT = Number.isFinite(t) ? t : null;
    const lift = M.ringLift(ctl.ringHeight);

    cleanState();
    // the rings, once a frame, into a world-space texture the march reads (the old page's bake: without it the frame rate halved)
    const bp = progs.bump; gl.bindFramebuffer(gl.FRAMEBUFFER, bump.f); gl.viewport(0, 0, BUMP_W, BUMP_H); gl.useProgram(bp.p);
    gl.uniform1f(bp.u.uKick, kick); gl.uniform1f(bp.u.uBeats, b); gl.uniform1f(bp.u.uRingBeats, ringB); gl.uniform1fv(bp.u.uZ, near); gl.uniform4fv(bp.u.uBox, box);
    gl.uniform1f(bp.u.uLift, lift); gl.uniform1f(bp.u.uBig, big); gl.uniform1f(bp.u.uBigAge, bigAge);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const cp = progs.canyon, cu = cp.u; gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f); gl.viewport(0, 0, T.scene.w, T.scene.h); gl.useProgram(cp.p);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, bump.t); gl.uniform1i(cu.uBump, 1);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, lz.t); gl.uniform1i(cu.uLZ, 0);
    gl.uniform4fv(cu.uBox, box); gl.uniform3fv(cu.uEye, eye); gl.uniform3fv(cu.uFwd, fwd); gl.uniform3fv(cu.uRight, right); gl.uniform3fv(cu.uUp, up);
    gl.uniform1f(cu.uAspect, T.scene.w / T.scene.h); gl.uniform1f(cu.uKick, kick); gl.uniform1f(cu.uPad, pad); gl.uniform1f(cu.uFlash, flash);
    gl.uniform1f(cu.uSnare, snare); gl.uniform1f(cu.uHat, hat); gl.uniform1f(cu.uBeats, b); gl.uniform1f(cu.uRingBeats, ringB); gl.uniform1fv(cu.uZ, near);
    gl.uniform1f(cu.uLift, lift); gl.uniform1f(cu.uBig, big); gl.uniform1f(cu.uBigAge, bigAge); gl.uniform1f(cu.uVeil, fl.veil); gl.uniform1f(cu.uRingMax, M.RING.MAX);
    gl.uniform1i(cu.uDebug, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (st.debug) debugPass(st.debug, b);
    gl.bindFramebuffer(gl.FRAMEBUFFER, tgt ? tgt.fbo : null); gl.viewport(0, 0, fw, fh);
    const fp = progs.final; gl.useProgram(fp.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.scene.t); gl.uniform1i(fp.u.uScene, 0);
    gl.uniform2f(fp.u.uRes, fw, fh); gl.uniform1f(fp.u.uFrame, st.frames % 1024); gl.uniform1f(fp.u.uOpacity, ctl.opacity ?? 1);
    const exposure = Number.isFinite(ctl.intensity) ? ctl.intensity : 1;
    gl.uniform1f(fp.u.uExposure, exposure);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (st.white) whitePass(st.white, fw, fh, b);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null); gl.useProgram(null);
    st.frames++;
    if (st.load.first === null) st.load.first = performance.now() - tFrame;
    st.view = { beats: b, bars, tc: fl.tc, k: fl.k, u: fl.u, veil: fl.veil, rate: fl.rate, moving: fl.moving, flight: fb, eye, render: [T.scene.w, T.scene.h], canvas: [fw, fh], floatTargets: floatOk };
    st.metrics = { w, g, kick, snare, hat, flash, jumps: st.flight.jumps, stalls: st.flight.stalls, events: st.flight.events, loops: st.flight.loops, held: st.held, bigRings: st.bigRings,
      lift, pad, camY, rate: fl.rate, big, exposure, kickOff: +off.toFixed(4), kickOnsets: st.align.onsets, beat: { g, kick } };
  }

  // the qa pass (?qaDebug=1, the checks; never at the show's defaults): the canyon drawn again into a float target of
  // its own with uDebug 1, read back. holes: pixels with no ground and ground above them in the same column (the old
  // page's black streaks); ranOut: rays that used every step and were taken as ground; clip2: ground pixels whose colour
  // before the final pass reaches 1 in two or more channels; over1: in any channel (the final pass rolls those off).
  function debugPass(D, beatsNow) {
    if (!D.t) D.t = target(T.scene.w, T.scene.h);
    if (D.t.w !== T.scene.w || D.t.h !== T.scene.h) { free(D.t); D.t = target(T.scene.w, T.scene.h); }
    const cp = progs.canyon; gl.useProgram(cp.p); gl.uniform1i(cp.u.uDebug, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, D.t.f); gl.viewport(0, 0, D.t.w, D.t.h);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, bump.t); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, lz.t);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.uniform1i(cp.u.uDebug, 0);
    const w = D.t.w, h = D.t.h, f = D.buf && D.buf.length === w * h * 4 ? D.buf : (D.buf = new Float32Array(w * h * 4));
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, f);
    let holes = 0, ranOut = 0, clip2 = 0, over1 = 0, hits = 0, maxC = 0; const why = [0, 0, 0, 0];
    for (let x = 0; x < w; x++) {
      let top = -1;
      for (let y = h - 1; y >= 0; y--) if (f[(y * w + x) * 4 + 2] > 0.5) { top = y; break; }
      for (let y = 0; y < h; y++) {
        const i = (y * w + x) * 4;
        if (f[i + 2] > 0.5) { hits++; if (f[i + 3] >= 2) clip2++; if (f[i + 3] >= 1) over1++; maxC = Math.max(maxC, f[i]); }
        else if (y < top) { holes++; why[Math.round(f[i + 1])]++; }
        if (f[i + 1] > 0.5 && f[i + 1] < 1.5) ranOut++;
      }
    }
    D.last = { frame: st.frames, beats: +beatsNow.toFixed(3), holes, holesWhy: { up: why[2], far: why[3] }, ranOut, clip2, over1, hits, maxC: +maxC.toFixed(3) };
    for (const k of ['holes', 'clip2', 'ranOut']) if (D.last[k] > D.worst[k]) { D.worst[k] = D.last[k]; D.worst[k + 'At'] = D.last.beats; if (k === 'holes') D.worst.holesWhy = D.last.holesWhy; }
    // the holes that show (the ray ran out going up, under ground in the same column), their own worst frame: a frame
    // with some under a far-only peak of the total is not hidden by it
    if (D.last.holesWhy.up > D.worst.up) { D.worst.up = D.last.holesWhy.up; D.worst.upAt = D.last.beats; }
    D.frames++;
  }
  // ?qaWhite=1, its own pass (not the qa pass's extra canyon draw, so the frame rate stays near the show's and single
  // kick frames are sampled): white as the gate means it, pixels of the finished frame (after the final pass) with all
  // three channels >= 245, % of the frame, every frame; frames sampled and the rate they came at, for the gate
  function whitePass(Wt, w, h, beatsNow) {
    const f = Wt.px && Wt.px.length === w * h * 4 ? Wt.px : (Wt.px = new Uint8Array(w * h * 4)), u = new Uint32Array(f.buffer);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, f);
    let n = 0;
    for (let i = 0; i < u.length; i++) { const v = u[i]; if ((v & 255) >= 245 && ((v >>> 8) & 255) >= 245 && ((v >>> 16) & 255) >= 245) n++; }
    const pct = 100 * n / (w * h), now = performance.now();
    if (Wt.t0 === null) Wt.t0 = now;
    Wt.frames++; Wt.last = +pct.toFixed(4); Wt.secs = (now - Wt.t0) / 1000;
    if (pct > Wt.worst) { Wt.worst = +pct.toFixed(4); Wt.worstAt = +beatsNow.toFixed(3); }
  }

  return {
    id: '45-zeta-canyon', title: '45 · Zeta Canyon',
    init, resize, frame, dispose, press, release, reset, setHold,
    setRenderScale(v) { if (Number.isFinite(v)) { scale = Math.max(0.25, Math.min(1, v)); if (gl && W && H) { const w = W, h = H; W = 0; resize(w, h); } } return scale; },
    trigger(name) { return name === 'bigRing' ? press(1) : false; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get frames() { return st.frames; }, get renderScale() { return scale; },
      get load() { return st.load; }, get debug() { return st.debug ? { last: st.debug.last, worst: st.debug.worst, frames: st.debug.frames } : null; },
      debugOn(on = true) { if (on && !st.debug) st.debug = { t: null, buf: null, last: null, worst: { holes: 0, clip2: 0, ranOut: 0, up: 0 }, frames: 0 }; if (!on && st.debug) { free(st.debug.t); st.debug = null; } return !!st.debug; },
      get white() { const Wt = st.white; return Wt ? { worst: Wt.worst, worstAt: Wt.worstAt, last: Wt.last, frames: Wt.frames, framesRun: st.frames - Wt.from, fps: Wt.secs > 0 ? +((Wt.frames - 1) / Wt.secs).toFixed(1) : null } : null; },
      whiteOn(on = true) { if (on && !st.white) st.white = { px: null, frames: 0, from: st.frames, t0: null, secs: 0, worst: 0, worstAt: null, last: null }; if (!on) st.white = null; return !!st.white; },
      get zeros() { return ZEROS; }, get triggerLog() { return st.triggerLog; } },
  };
}

export const MACROS = [
  { slot: 'macro1', name: 'speed', label: 'flight: glide … one zero a bar … two', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'ringHeight', label: 'ring height', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'colourTurn', label: 'colour turn', default: 0.5, quantise: 'none' },
  { slot: 'macro4', name: 'camHeight', label: 'camera height', default: 0.5, quantise: 'none' },
  { slot: 'macro5', name: 'intensity', label: 'intensity', default: 0.5, quantise: 'none' },   // as 40's: the final pass's exposure
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'bigRing', label: 'big ring', key: 'Z', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger2', name: 'hold', label: 'hold the flight', key: 'X', mode: 'hold', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  { name: 'speed', label: 'flight', kind: 'range', default: 0.5 },
  { name: 'ringHeight', label: 'ring height', kind: 'range', default: 0.5 },
  { name: 'colourTurn', label: 'colour turn', kind: 'range', default: 0.5 },
  { name: 'intensity', label: 'intensity', kind: 'range', default: 0.5 },   // the fourth range: knob4 (row 1), as on 40
  // the fifth range: the map's knob5 (row 2), as 40's drift (camera height was on knob4 until 25 Dec)
  { name: 'camHeight', label: 'camera height', kind: 'range', default: 0.5 },
  { name: 'bigRing', label: 'big ring', kind: 'action' },
  { name: 'hold', label: 'hold the flight', kind: 'switch', default: false, hold: true },   // a hold (mode 'hold'): on while the button is down
];
// intensity (the user, 25 Dec: "as on the hoop masks"): the host passes intensityOf(macro) as controls.intensity, the
// final pass's exposure before its roll-off: 0.6 (dimmer) … 1 at the middle, exactly (the picture as it was) … 1.4
export const intensityOf = m => 0.6 + 0.8 * M.clamp01(m);
export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.5, min: 0.25, max: 1 },
];
const scene = createScene();
export default {
  ...scene,
  inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL],
  pin: ['seed'], outputs: [],
  macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 1 },
};

export const HOST = {
  title: '45 · Zeta Canyon', hudName: '45 zeta canyon', surface: 'field',
  theme: { text: '#e8eef5', h3: '#ffbf73', label: '#9fb0c3', border: '#1a1430', button: '#08060f', on: '#20163a', onBorder: '#ffbf73', link: '#8fc8ff' },
  drop: [16, 0], lanes: ['kick', 'snare', 'hat'], knobs: { speed: 2, ringHeight: 3, colourTurn: 4 }, macroAliases: ['speed', 'ringHeight', 'colourTurn', 'camHeight', 'intensity'], detail: [],
  // the drums 40 ms ahead of the heard clock (the old page's canyonLead: its march was the heaviest pass)
  beforeFrame(input, { clock }) {
    const r = clock && clock.playing ? clock.read(0.040) : null;
    return { ...input, lead: r ? { kick: r.kick, snare: r.snare, hat: r.hat } : null };
  },
  // ?qaDebug=1: the qa pass every frame (holes, rays out of steps, clipping before the final pass), for the checks only
  // ?qaWhite=1: the white share of every finished frame, for the white gate
  setup({ num, scene: sc }) {
    if (num('qaDebug', 0, 1) === 1 && sc && sc.qa) sc.qa.debugOn(true);
    if (num('qaWhite', 0, 1) === 1 && sc && sc.qa) sc.qa.whiteOn(true);
    return () => ({});
  },
  // button 2 "hold" is a hold on the page too (as 39's freeze): held while the pointer is down, the X key's keyup releases it
  controls({ press, release }) {
    return {
      frame: c => c,
      event(ev) {
        if (ev.type === 'press' && ev.via === 'button' && ev.i === 2) return true;
        if (ev.type === 'down' && ev.i === 2) { if (ev.e && ev.e.preventDefault) ev.e.preventDefault(); press(2); return true; }
        if (ev.type === 'up' && ev.i === 2) { release(2); return true; }
        if (ev.type === 'keyup' && String(ev.key).toLowerCase() === 'x') { release(2); return true; }
        return false;
      },
    };
  },
  set(name, on, s) { if (name !== 'hold') return false; s.setHold(on); return true; },
  hud: (m, v) => ` · zero ${v.k}${m.held ? ' · held' : ''} · beat ${m.w.toFixed(2)} · kick ${m.kick.toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get canyon() {
      const m = S.metrics || {}, v = S.view || {};
      return { ...m, k: v.k, tc: v.tc, veil: v.veil, moving: v.moving, beats: v.beats, render: v.render, load: S.load, debug: S.debug, white: S.white, frames: S.frames, zeros: S.zeros.length,
        knobs: { beat: params.beatKnob, speed: params.speedKnob, ringHeight: params.ringHeightKnob, colourTurn: params.colourTurnKnob }, controls: state.ctlNow };
    },
  }),
};
