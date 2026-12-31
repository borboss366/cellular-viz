// 55 · Particle Lenia ("Living Rosette"): 07-particle-lenia.html rebuilt as a GPU shader scene on the scene host,
// scene.html?s=55-particle-lenia. Raw WebGL2 (a particle-field scene: .claude/skills/webgl-scene/SKILL.md, section 1a).
// The look (.claude/skills/webgl-scene/SKILL.md, section 1; the scene's page, docs/scenes/55-particle-lenia.md):
//   reference  a living cathedral rose window of 3D glass beads and spun gold wire, self-organised by Particle Lenia's
//              four October figures—one grand central rosette flanked by smaller satellite rosettes across the wall
//   palette    true black #000000 ground; spun gold wire #D9A441, deep stained-glass ruby #C2183C and warm amber
//              #FF9D2E on settled glass beads; electric turquoise #38E0D0 accent strictly on fast-moving beads
//   light      upper-left key light giving each glass bead a lit hemisphere, internal refracted caustic crescent, gold
//              Fresnel rim and linear-HDR specular glint; gold wire threads between beads and faint ripples to the edges
//   motion     beat: a repulsion wave opens the rosette rings outward and back; bar: view turns smoothly by one spoke;
//              16 bars: parameters morph over 2 bars to the next October figure and the beads walk into the new shape
//   kick       starts a radial repulsion wave from the heart (inner beads surge turquoise #38E0D0) while snares run a
//              glint along one spoke, never raising whole-screen brightness; no-beat mode breathes and turns smoothly
//
// The GPU passes:
//   sim        ping-pong MAX_N x 1 RGBA32F: exact closed-form -grad E pair loop + soft 16:9 bowl, burst and stir
//   piv        MRT MAX_PIV_TEX x 1 RGBA32F: pipelined 4-pass consensus rosette pivots (out 0) + 4 s view offsets (out 1)
//   cam        ping-pong 1 x 1 RGBA32F: central rosette centre, RMS radius and mean speed -> dt-smoothed framing
//   splat      additive instanced bead kernels into 480x270 RGBA16F potential target (U, R, U*speed, bead density)
//   far        additive instanced stone-ripple kernels into 160x90 RGBA16F target (interference rings to 16:9 edges)
//   field      linear-light ruby stained-glass pockets, fwidth-antialiased gold wire #D9A441 filigree & spoke light
//   beads      instanced 3D glass spheres (lit side, caustic belly, Fresnel rim, HDR glint; Oklab #FF9D2E/#C2183C -> #38E0D0)
//   down / up  quarter-res 3-level Dual-Kawase soft-knee downsample and 4-tap bilinear tent upsample bloom chain (RGBA16F)
//   final      hue-preserving shoulder tone map, corner vignette to true black, linear->sRGB, +-0.5/255 Hoskins dither
import * as M from './55-particle-lenia-math.mjs';
import { cameraClock, PULL } from './host/camera-kit.js';

const QUAD_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const GLSL_COMMON = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
float sq(float x) { return x * x; }
float h21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 rot2(vec2 p, float a) {
  float c = cos(a), s = sin(a);
  return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}
vec3 linearToOklab(vec3 c) {
  float l = pow(max(0.41222147 * c.r + 0.53633254 * c.g + 0.05144599 * c.b, 0.0), 1.0 / 3.0);
  float m = pow(max(0.21190350 * c.r + 0.68069955 * c.g + 0.10739696 * c.b, 0.0), 1.0 / 3.0);
  float s = pow(max(0.08830246 * c.r + 0.28171884 * c.g + 0.62997870 * c.b, 0.0), 1.0 / 3.0);
  return vec3(
    0.21045426 * l + 0.79361779 * m - 0.00407205 * s,
    1.97799850 * l - 2.42859221 * m + 0.45059371 * s,
    0.02590404 * l + 0.78277177 * m - 0.80867577 * s
  );
}
vec3 oklabToLinear(vec3 lab) {
  float l = lab.x + 0.39633778 * lab.y + 0.21580376 * lab.z;
  float m = lab.x - 0.10556135 * lab.y - 0.06385417 * lab.z;
  float s = lab.x - 0.08948418 * lab.y - 1.29148555 * lab.z;
  float l3 = l * l * l, m3 = m * m * m, s3 = s * s * s;
  return max(vec3(
     4.07674166 * l3 - 3.30771159 * m3 + 0.23096993 * s3,
    -1.26843800 * l3 + 2.60975740 * m3 - 0.34131940 * s3,
    -0.00419609 * l3 - 0.70341861 * m3 + 1.70761470 * s3
  ), 0.0);
}
vec3 oklabMix(vec3 a, vec3 b, float t) {
  return oklabToLinear(mix(linearToOklab(a), linearToOklab(b), clamp(t, 0.0, 1.0)));
}
`;

// View-space spoke turn: rotates every rosette in place by +uAngle (1 spoke per bar) using each bead's incrementally
// slewed view offset (PIVOT_FS MRT out 1, 4 s relaxation toward (I - R(ang)) * piv_i), so steady spoke turns keep rate,
// wing medallions stay framed on 16:9, joined rosettes turn as one wheel, and burst (Z) / joins never snap near ang = pi.
const VIEW_POS_GLSL = `
vec2 fetchPairVec2(sampler2D pairTex, int idx) {
  vec4 p = texelFetch(pairTex, ivec2(idx >> 1, 0), 0);
  return (idx & 1) == 0 ? p.xy : p.zw;
}
vec2 rosetteViewPos(vec2 worldPos, vec2 viewOff, vec2 camPos, float ang) {
  return rot2(worldPos, ang) + viewOff - camPos;
}
vec2 rosetteViewDeltaToWorld(vec2 deltaView, float ang) {
  return rot2(deltaView, -ang);
}
`;

// Packed 2-beads-per-texel (MAX_PIV_TEX x 1 RGBA32F) fused consensus pivot + incremental view-offset MRT pass:
//   oPiv (location 0): compact quartic (1 - d^2 / cut^2)^4 mean-shift (2 bead pivots/fragment, 4x fewer fetches on stages 1-3).
//   oOff (location 1): per-bead view offset evolved by +(R(uPrevAngle) - R(uAngle)) * piv_i with 4 s relaxation toward
//                      (I - R(uAngle)) * piv_i, avoiding a separate render pass while keeping steady spoke turns unchanged
//                      and eliminating screen snaps on bar-8 burst (Z) or rosette joins.
// uOffMode: 0 = step oOff from uPubPiv (stages 0..2), 1 = step oOff from newPiv (stage 3 publish),
//           2 = pivot-only warm pass (oOff unused), 3 = snap oOff >= uStartPair to newPiv, 4 = offset-only step (unstepped frame).
// the modes by name, for the JS calls and the shader alike (#723 short review of d9c4f16b)
const OFF = { FROM_PUB: 0, FROM_NEW: 1, PIVOT_ONLY: 2, SNAP: 3, OFFSET_ONLY: 4 };
const PIVOT_FS = GLSL_COMMON + `
uniform sampler2D uPiv, uPubPiv, uOff;
uniform int uN, uFromPts, uOffMode, uStartPair;
uniform float uInvCut2, uCut2, uPrevAngle, uAngle, uAlpha;
layout(location = 0) out vec4 oPiv;
layout(location = 1) out vec4 oOff;
vec2 stepOneOffset(vec2 prevOff, vec2 piv, bool snap) {
  vec2 r1 = rot2(piv, uAngle);
  vec2 target = piv - r1;
  if (snap) return target;
  vec2 r0 = rot2(piv, uPrevAngle);
  vec2 turned = prevOff + (r0 - r1);
  return mix(turned, target, uAlpha);
}
void main() {
  int k = int(gl_FragCoord.x);
  int i0 = k << 1, i1 = i0 + 1;
  if (i0 >= uN) { oPiv = vec4(0.0); oOff = vec4(0.0); return; }
  if (uOffMode == ${OFF.OFFSET_ONLY}) {
    vec4 prev = texelFetch(uOff, ivec2(k, 0), 0);
    vec4 pubPiv = texelFetch(uPubPiv, ivec2(k, 0), 0);
    oPiv = pubPiv;
    oOff = vec4(
      stepOneOffset(prev.xy, pubPiv.xy, false),
      stepOneOffset(prev.zw, pubPiv.zw, false)
    );
    return;
  }
  vec2 p0, p1;
  if (uFromPts != 0) {
    p0 = texelFetch(uPiv, ivec2(i0, 0), 0).xy;
    p1 = texelFetch(uPiv, ivec2(min(i1, uN - 1), 0), 0).xy;
  } else {
    vec4 pair = texelFetch(uPiv, ivec2(k, 0), 0);
    p0 = pair.xy;
    p1 = pair.zw;
  }
  vec2 acc0 = vec2(0.0), acc1 = vec2(0.0);
  float ws0 = 0.0, ws1 = 0.0;
  if (uFromPts != 0) {
    for (int j = 0; j < ${M.MAX_N}; j++) {
      if (j >= uN) break;
      vec2 pj = texelFetch(uPiv, ivec2(j, 0), 0).xy;
      vec2 d0 = p0 - pj; float d20 = dot(d0, d0);
      if (d20 < uCut2) { float t = 1.0 - d20 * uInvCut2; float t2 = t * t; float w = t2 * t2; acc0 += w * pj; ws0 += w; }
      vec2 d1 = p1 - pj; float d21 = dot(d1, d1);
      if (d21 < uCut2) { float t = 1.0 - d21 * uInvCut2; float t2 = t * t; float w = t2 * t2; acc1 += w * pj; ws1 += w; }
    }
  } else {
    int nPairs = uN >> 1;
    for (int j = 0; j < ${M.MAX_PIV_TEX}; j++) {
      if (j >= nPairs) break;
      vec4 pj = texelFetch(uPiv, ivec2(j, 0), 0);
      vec2 qa = pj.xy, qb = pj.zw;
      vec2 d0a = p0 - qa; float d20a = dot(d0a, d0a);
      if (d20a < uCut2) { float t = 1.0 - d20a * uInvCut2; float t2 = t * t; float w = t2 * t2; acc0 += w * qa; ws0 += w; }
      vec2 d0b = p0 - qb; float d20b = dot(d0b, d0b);
      if (d20b < uCut2) { float t = 1.0 - d20b * uInvCut2; float t2 = t * t; float w = t2 * t2; acc0 += w * qb; ws0 += w; }
      vec2 d1a = p1 - qa; float d21a = dot(d1a, d1a);
      if (d21a < uCut2) { float t = 1.0 - d21a * uInvCut2; float t2 = t * t; float w = t2 * t2; acc1 += w * qa; ws1 += w; }
      vec2 d1b = p1 - qb; float d21b = dot(d1b, d1b);
      if (d21b < uCut2) { float t = 1.0 - d21b * uInvCut2; float t2 = t * t; float w = t2 * t2; acc1 += w * qb; ws1 += w; }
    }
  }
  vec4 newPiv = vec4(ws0 > 1e-6 ? acc0 / ws0 : p0, ws1 > 1e-6 ? acc1 / ws1 : p1);
  oPiv = newPiv;
  if (uOffMode == ${OFF.PIVOT_ONLY}) {
    oOff = vec4(0.0);
    return;
  }
  vec4 prev = texelFetch(uOff, ivec2(k, 0), 0);
  if (uOffMode == ${OFF.SNAP}) {
    oOff = k < uStartPair
      ? prev
      : vec4(stepOneOffset(prev.xy, newPiv.xy, true), stepOneOffset(prev.zw, newPiv.zw, true));
    return;
  }
  vec4 effPiv = uOffMode == ${OFF.FROM_NEW} ? newPiv : texelFetch(uPubPiv, ivec2(k, 0), 0);
  oOff = vec4(
    stepOneOffset(prev.xy, effPiv.xy, false),
    stepOneOffset(prev.zw, effPiv.zw, false)
  );
}`;

// GPU Particle Lenia step: one texel per bead (i = int(gl_FragCoord.x)).
const SIM_FS = GLSL_COMMON + VIEW_POS_GLSL + `
uniform sampler2D uPts, uPiv, uOff, uCam;
uniform int uN;
uniform float uDt, uMuK, uSigK, uWK, uMuG, uSigG, uRep, uAngle, uKick, uKickRadius;
uniform vec3 uBurst;   // (outward scatter speed, outer-halo gather speed, deterministic hash salt)
uniform vec4 uStir;    // view-normalized (x*aspect, y, radius/camHalf, active)
uniform vec2 uStirV;   // view-normalized delta/camHalf this step
out vec4 o;
void main() {
  int i = int(gl_FragCoord.x);
  if (i >= uN) { o = vec4(0.0); return; }
  vec4 pi = texelFetch(uPts, ivec2(i, 0), 0);
  vec2 xi = pi.xy;
  float cut = uMuK + 4.0 * uSigK, cut2 = cut * cut, inv = 1.0 / uSigK;
  float sU = 0.0;
  vec2 gU = vec2(0.0), gR = vec2(0.0);
  for (int j = 0; j < ${M.MAX_N}; j++) {
    if (j >= uN) break;
    if (j == i) continue;
    vec2 d = xi - texelFetch(uPts, ivec2(j, 0), 0).xy;
    float d2 = dot(d, d);
    if (d2 > cut2) continue;
    float invR = inversesqrt(max(d2, 1e-12));
    float r = d2 * invR;
    float z = (r - uMuK) * inv;
    float k = exp(-z * z);
    sU += k;
    float dk = (-2.0 * inv) * z * k * invR;
    gU += dk * d;
    if (r < 1.0) {
      float q = invR - 1.0;
      gR -= q * d;
    }
  }
  vec2 piv = fetchPairVec2(uPiv, i);
  vec2 fromHeart = xi - piv;
  float rHeart = length(fromHeart);
  float uWave = (rHeart - uKickRadius) / 1.32;
  float inT = clamp((3.05 * uMuK - rHeart) / max(0.85 * uMuK, 0.5), 0.0, 1.0);
  float inRosette = inT * inT * (3.0 - 2.0 * inT);
  float kShell = uKick > 1e-4 ? exp(-uWave * uWave) * inRosette : 0.0;
  float kAmp = min(uKick, 1.25) * kShell;
  float localRep = uRep * (1.0 + 0.95 * kAmp);

  float selfK = exp(-sq(uMuK * inv));
  float u = uWK * (sU + selfK);
  float zg = (u - uMuG) / uSigG;
  float G = exp(-zg * zg);
  float dG = -2.0 * zg / uSigG * G;
  vec2 v = -localRep * gR + dG * uWK * gU;
  if (kAmp > 1e-4 && rHeart > 0.06) {
    v += (fromHeart / rHeart) * (kAmp * (0.52 * uWave));
  }

  // Soft 16:9 stage-edge confinement outside elliptical radius (30.5 x 16.8) so satellites stay on the wall.
  vec2 ell = xi / vec2(30.5, 16.8);
  float er = length(ell);
  if (er > 1.0) {
    v -= (0.38 * (er - 1.0) / er) * ell;
  }

  if (uBurst.x + uBurst.y > 1e-5) {
    vec2 bDir = rHeart > 0.25
      ? fromHeart / rHeart
      : normalize(vec2(h21(vec2(float(i), uBurst.z)) - 0.5, h21(vec2(uBurst.z, float(i))) - 0.5) + vec2(1e-3));
    float h1 = h21(vec2(float(i) * 0.61 + uBurst.z, 9.7));
    float h2 = h21(vec2(float(i) * 0.83 + uBurst.z, 23.1)) - 0.5;
    float scatter = uBurst.x * (0.38 + 0.86 * h1);
    float swirl = uBurst.x * 0.65 * h2;
    float gather = uBurst.y * clamp((rHeart - 4.2) / 5.0, 0.0, 1.0);
    v += bDir * (scatter - gather) + vec2(-bDir.y, bDir.x) * swirl;
  }
  xi += uDt * v;
  if (uStir.w > 0.0) {
    vec4 cam = texelFetch(uCam, ivec2(0, 0), 0);
    vec2 off = fetchPairVec2(uOff, i);
    vec2 viewXi = rosetteViewPos(xi, off, cam.xy, uAngle);
    vec2 stirPos = uStir.xy * cam.z;
    float stirRad = max(uStir.z * cam.z, 1e-3);
    vec2 ds = viewXi - stirPos;
    float rs = length(ds);
    if (rs < stirRad) {
      float w = sq(1.0 - sq(rs / stirRad));
      vec2 dView = (uStirV * cam.z) * w + (ds / max(rs, 0.15)) * (0.05 * uStir.w * w);
      xi += rosetteViewDeltaToWorld(dView, uAngle);
    }
  }
  xi = clamp(xi, vec2(-256.0), vec2(256.0));
  o = vec4(xi, length(v), G);
}`;

// 1x1 GPU reduction & dt-invariant stage camera tracker: (camX, camY, camHalf, speedRef).
const CAM_FS = GLSL_COMMON + `
uniform sampler2D uPts, uCam;
uniform int uN, uSatCount;
uniform float uDt, uMuK, uZoom, uStageHalf, uSnap;
out vec4 o;
void main() {
  int cN = min(uN, ${M.CENTER_N});
  float fc = float(max(cN, 1)), fn = float(max(uN, 1));
  vec2 c = vec2(0.0);
  for (int i = 0; i < ${M.CENTER_N}; i++) {
    if (i >= cN) break;
    c += texelFetch(uPts, ivec2(i, 0), 0).xy;
  }
  c /= fc;
  float sp = 0.0;
  for (int i = 0; i < ${M.MAX_N}; i++) {
    if (i >= uN) break;
    sp += texelFetch(uPts, ivec2(i, 0), 0).z;
  }
  sp /= fn;
  float r2 = 0.0;
  for (int i = 0; i < ${M.CENTER_N}; i++) {
    if (i >= cN) break;
    vec2 d = texelFetch(uPts, ivec2(i, 0), 0).xy - c;
    r2 += dot(d, d);
  }
  float rms = max(sqrt(r2 / fc), 1.0);
  vec2 targetPos = uSatCount > 0 ? c * 0.32 : c;
  float targetHalf = uSatCount > 0 ? uStageHalf : uZoom * max(5.2, 1.46 * rms + 0.48 * uMuK);
  float targetSpd = max(0.14, 4.5 * sp);
  vec4 prev = texelFetch(uCam, ivec2(0, 0), 0);
  if (uSnap > 0.5) {
    o = vec4(targetPos, targetHalf, targetSpd);
    return;
  }
  float aPos = 1.0 - exp(-3.6 * uDt);
  float aHalf = 1.0 - exp(-2.0 * uDt);
  float aSpd = 1.0 - exp(-6.0 * uDt);
  o = vec4(
    mix(prev.xy, targetPos, aPos),
    mix(prev.z, targetHalf, aHalf),
    mix(prev.w, targetSpd, aSpd)
  );
}`;

// Pass 1a: Instanced local potential splatting (U, R, U*speed, core density) into 480x270 RGBA16F.
const SPLAT_VS = GLSL_COMMON + VIEW_POS_GLSL + `
uniform sampler2D uPts, uOff, uCam;
uniform float uAspect, uAngle, uMuK, uSigK;
out vec2 vLocal;
out float vSpd;
void main() {
  vec4 cam = texelFetch(uCam, ivec2(0, 0), 0);
  vec4 p = texelFetch(uPts, ivec2(gl_InstanceID, 0), 0);
  vec2 off = fetchPairVec2(uOff, gl_InstanceID);
  vec2 corner = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0, (gl_VertexID & 2) == 0 ? -1.0 : 1.0);
  float cut = uMuK + 3.0 * uSigK;
  vLocal = corner * cut;
  vSpd = clamp(p.z / max(cam.w, 0.06), 0.0, 1.0);
  vec2 viewPos = rosetteViewPos(p.xy, off, cam.xy, uAngle) + vLocal;
  vec2 ndc = viewPos / vec2(cam.z * uAspect, cam.z);
  gl_Position = vec4(ndc, 0.0, 1.0);
}`;

const SPLAT_FS = GLSL_COMMON + `
uniform float uMuK, uSigK, uWK, uBaseRep, uPotPack;
in vec2 vLocal;
in float vSpd;
out vec4 o;
void main() {
  float r = length(vLocal);
  float cut = uMuK + 3.0 * uSigK;
  if (r > cut) discard;
  float z = (r - uMuK) / uSigK;
  float k = exp(-z * z);
  float uTerm = uWK * k;
  float rTerm = r < 1.0 ? 0.5 * uBaseRep * sq(1.0 - r) : 0.0;
  float link = exp(-sq(r / 1.35)) * 0.035;
  o = vec4(uTerm, rTerm, uTerm * vSpd, link) * uPotPack;
}`;

// Pass 1b: Coarse 160x90 RGBA16F full-screen monotonic distance-potential D(x) = sum exp(-r / 4.4) (strided over beads:
// ~60 taps x 14,400 texels < 0.05 ms, with zero quad-edge seams anywhere on the 16:9 wall).
const FAR_FS = GLSL_COMMON + VIEW_POS_GLSL + `
in vec2 vUv;
uniform sampler2D uPts, uOff, uCam;
uniform int uN;
uniform float uAspect, uAngle, uPotPack;
out vec4 o;
void main() {
  vec4 cam = texelFetch(uCam, ivec2(0, 0), 0);
  vec2 viewWorld = (vUv * 2.0 - 1.0) * vec2(uAspect, 1.0) * cam.z;
  float acc = 0.0;
  for (int i = 0; i < ${M.MAX_N}; i += 6) {
    if (i >= uN) break;
    vec2 p = texelFetch(uPts, ivec2(i, 0), 0).xy;
    vec2 off = fetchPairVec2(uOff, i);
    vec2 vp = rosetteViewPos(p, off, cam.xy, uAngle);
    float r = distance(viewWorld, vp);
    acc += exp(-r / 4.4);
  }
  o = vec4(acc * 0.075 * uPotPack, 0.0, 0.0, 1.0);
}`;

// Pass 2: Full-scale linear-light rose-window field: ruby #C2183C stained-glass pockets, fwidth gold wire #D9A441
// filigree between beads, snare single-spoke glint, and faint stone-ripples out to the 16:9 edges.
const FIELD_FS = GLSL_COMMON + `
in vec2 vUv;
uniform sampler2D uPot, uFar, uCam;
uniform float uAspect, uMuG, uSigG, uWire, uRipplePhase, uKick, uKickRadius, uSnare, uSnareAngle, uSnareRadius, uPotUnpack;
out vec4 o;

// Linear-light palette constants from Living Rosette hex stops:
//   gold wire #D9A441 -> (0.694, 0.371, 0.053)
//   ruby      #C2183C -> (0.539, 0.009, 0.045)
//   amber     #FF9D2E -> (1.000, 0.337, 0.027)
//   turquoise #38E0D0 -> (0.040, 0.745, 0.631)
const vec3 GOLD_LIN = vec3(0.694, 0.371, 0.053);
const vec3 GOLD_HI  = vec3(1.120, 0.760, 0.240);
const vec3 RUBY_LIN = vec3(0.539, 0.009, 0.045);
const vec3 AMBER_LIN = vec3(1.000, 0.337, 0.027);
const vec3 TURQ_LIN = vec3(0.040, 0.745, 0.631);

void main() {
  vec4 cam = texelFetch(uCam, ivec2(0, 0), 0);
  vec2 qScreen = (vUv * 2.0 - 1.0) * vec2(uAspect, 1.0);
  vec2 viewWorld = qScreen * cam.z;

  vec4 pot = texture(uPot, vUv) * uPotUnpack;
  vec2 far = texture(uFar, vUv).xy * uPotUnpack;
  float U = pot.x, R = pot.y, link = pot.w;
  float fastShare = clamp(pot.z / max(U, 1e-4), 0.0, 1.0);

  float zg = (U - uMuG) / uSigG;
  float G = exp(-zg * zg);
  float ridge = sq(G);

  // Potential gradient for metallic directional lighting on the spun gold wire (#D9A441).
  vec2 dU = vec2(dFdx(U), dFdy(U));
  float gradLen = length(dU);
  vec2 gradDir = gradLen > 1e-5 ? dU / gradLen : vec2(0.0, 1.0);
  float metalLit = 0.52 + 0.48 * dot(gradDir, normalize(vec2(-0.58, 0.81)));
  vec3 goldMetal = mix(GOLD_LIN * 0.62, GOLD_HI, sq(metalLit));

  // Thin spun-gold filigree threads between beads:
  //   1) primary leading wires cradling the growth peak (U = 0.74*muG and 1.18*muG)
  //   2) fine rose-window contour tracery (4.5 rings per muG), antialiased in screen pixels via fwidth
  float uNorm = U / max(uMuG, 0.08);
  float fwU = max(fwidth(uNorm), 0.008);
  float leadInner = 1.0 - smoothstep(0.35, 1.55, abs(uNorm - 0.74) / fwU);
  float leadOuter = 1.0 - smoothstep(0.35, 1.55, abs(uNorm - 1.16) / fwU);
  float traceryQ = uNorm * 4.5;
  float fwT = max(fwidth(traceryQ), 0.028);
  float tracery = (1.0 - smoothstep(0.38, 1.62, abs(fract(traceryQ + 0.5) - 0.5) / fwT)) * smoothstep(0.03, 0.14, U);
  // Subtle gold web connecting neighbouring beads along spokes (ridges of link density)
  float fwL = max(fwidth(link * 5.0), 0.030);
  float spokeWeb = (1.0 - smoothstep(0.4, 1.6, abs(fract(link * 5.0 + 0.5) - 0.5) / fwL)) * smoothstep(0.06, 0.25, link);

  float wireMask = clamp(0.68 * (leadInner + leadOuter) + 0.44 * tracery + 0.34 * spokeWeb, 0.0, 1.25);

  // Far-out stone ripples reaching the edges of the 16:9 wall: smooth logarithmic level sets of D(x) = far.x
  // draw crisp concentric golden-amber rings round every rosette over true black #000000 troughs.
  float farD = max(far.x, 1e-6);
  float approxDist = -4.4 * log(farD);
  float rippleArg = approxDist * 0.38 - uRipplePhase * 0.159155;
  float fwRip = max(fwidth(rippleArg), 0.020);
  float dRip = abs(fract(rippleArg + 0.5) - 0.5) / fwRip;
  float outerMask = smoothstep(0.00015, 0.014, far.x) * (1.0 - smoothstep(0.03, 0.18, U));
  float rippleLine = (1.0 - smoothstep(0.35, 1.75, dRip)) * outerMask;
  float rippleBand = (0.5 + 0.5 * cos(6.2831853 * rippleArg)) * outerMask;
  vec3 farRipples = GOLD_LIN * (0.115 * rippleLine) + mix(RUBY_LIN, GOLD_LIN, 0.65) * (0.014 * rippleBand);

  // Kick repulsion wave: outward crest + balanced inner trough so total frame luminance stays level (< 0.03 beat-light).
  float rCenter = length(viewWorld);
  float kDist = (rCenter - uKickRadius) / 1.15;
  float kickWave = uKick * (exp(-sq(kDist)) - 0.84 * exp(-sq(kDist * 0.55))) * smoothstep(0.02, 0.25, G + outerMask);

  // Snare single-spoke light: runs a warm gold-turquoise glint outward along ONE spoke of the central rosette.
  float ang = atan(viewWorld.y, viewWorld.x);
  float spokeAlign = smoothstep(0.962, 0.997, cos(ang - uSnareAngle));
  float spokePulse = uSnare * spokeAlign * exp(-sq((rCenter - uSnareRadius) / 1.9)) * smoothstep(0.8, 2.2, rCenter);

  // Velvety ruby #C2183C stained-glass fill in the arches, warming toward amber #FF9D2E on fast/active crests.
  float fillKeep = 1.0 - 0.07 * uKick - 0.03 * uSnare;
  vec3 stainedGlass = RUBY_LIN * (0.24 * G * fillKeep + 0.48 * min(R, 1.4)) + AMBER_LIN * (0.09 * ridge * G);
  stainedGlass = mix(stainedGlass, TURQ_LIN * 0.28 * G, 0.32 * fastShare);

  vec3 wires = goldMetal * wireMask * 0.62;
  vec3 beatAccents = mix(GOLD_HI, TURQ_LIN, 0.35) * (0.42 * max(kickWave, 0.0) + 0.85 * spokePulse)
                   - RUBY_LIN * (0.18 * max(-kickWave, 0.0));

  // Subtle warm obsidian depth (#060305) strictly beneath active rosettes; true black #000000 everywhere else.
  vec3 obsidian = vec3(0.0022, 0.0009, 0.0015) * smoothstep(0.01, 0.16, U);

  vec3 col = obsidian + uWire * max(stainedGlass + wires + farRipples + beatAccents, vec3(0.0));
  o = vec4(max(col, 0.0), 1.0);
}`;

// Pass 3: Instanced 3D glass-ball beads (lit upper-left side, internal refracted caustic belly, gold Fresnel rim,
// crisp HDR specular glint; amber #FF9D2E & ruby #C2183C when settled, turquoise #38E0D0 accent when moving fast).
const BEAD_VS = GLSL_COMMON + VIEW_POS_GLSL + `
uniform sampler2D uPts, uOff, uCam;
uniform float uAspect, uAngle, uPxHeight, uSnare, uSnareAngle, uSnareRadius, uSparkle, uSparkTick, uSeed;
out vec2 vLocal;
out float vSpokeLit;
out float vTwinkle;
out vec3 vGlassCol;
out vec3 vGlintCol;

const vec3 GOLD_LIN  = vec3(0.694, 0.371, 0.053);
const vec3 RUBY_LIN  = vec3(0.539, 0.009, 0.045);
const vec3 AMBER_LIN = vec3(1.000, 0.337, 0.027);
const vec3 TURQ_LIN  = vec3(0.040, 0.745, 0.631);

void main() {
  vec4 cam = texelFetch(uCam, ivec2(0, 0), 0);
  vec4 p = texelFetch(uPts, ivec2(gl_InstanceID, 0), 0);
  vec2 off = fetchPairVec2(uOff, gl_InstanceID);
  vec2 corner = vec2((gl_VertexID & 1) == 0 ? -1.0 : 1.0, (gl_VertexID & 2) == 0 ? -1.0 : 1.0);

  float speed = clamp(p.z / max(cam.w, 0.06), 0.0, 1.0);
  float fit = clamp(p.w, 0.0, 1.0);
  float tint = h21(vec2(float(gl_InstanceID) * 0.37 + uSeed * 0.11, 4.7));

  // Settled glass colour hoisted per bead instance: ruby #C2183C, spun gold #D9A441 and warm amber #FF9D2E across
  // ~85% of the wheel; turquoise #38E0D0 reserved strictly as an accent on genuinely fast-moving beads.
  float jewelPick = clamp(0.42 * (1.0 - fit) + 0.72 * tint, 0.0, 1.0);
  vec3 settledGlass = jewelPick < 0.46
    ? oklabMix(AMBER_LIN, GOLD_LIN * 1.15, jewelPick / 0.46)
    : oklabMix(GOLD_LIN * 1.05, RUBY_LIN * 1.25, (jewelPick - 0.46) / 0.54);
  float fastMask = smoothstep(0.56, 0.98, speed);
  vGlassCol = oklabMix(settledGlass, TURQ_LIN, fastMask);
  vGlintCol = mix(vec3(1.0, 0.93, 0.80), TURQ_LIN + vec3(0.45), 0.35 * fastMask);

  // Zero-mean Hoskins hash twinkle on hi-hats (half expand slightly, half tighten -> steady frame luminance).
  float h = h21(vec2(float(gl_InstanceID) * 0.73 + uSeed * 0.17, uSparkTick));
  vTwinkle = clamp(uSparkle * (h - 0.485) * 2.0, -0.50, 0.68);

  vec2 viewCenter = rosetteViewPos(p.xy, off, cam.xy, uAngle);
  float rCenter = length(viewCenter);

  // Snare single-spoke light catches the beads along that spoke as it runs outward.
  float ang = atan(viewCenter.y, viewCenter.x);
  vSpokeLit = uSnare * smoothstep(0.955, 0.996, cos(ang - uSnareAngle)) * exp(-sq((rCenter - uSnareRadius) / 1.9));

  float minWorldR = 3.4 * (2.0 * cam.z / max(uPxHeight, 64.0));
  float baseR = gl_InstanceID < ${M.CENTER_N} ? 0.42 : 0.38;
  float worldR = max(baseR, minWorldR) * (1.0 + 0.26 * vTwinkle + 0.10 * vSpokeLit);

  vLocal = corner;
  vec2 world = viewCenter + corner * worldR;
  vec2 ndc = world / vec2(cam.z * uAspect, cam.z);
  gl_Position = vec4(ndc, 0.0, 1.0);
}`;

const BEAD_FS = GLSL_COMMON + `
in vec2 vLocal;
in float vSpokeLit;
in float vTwinkle;
in vec3 vGlassCol;
in vec3 vGlintCol;
out vec4 o;

const vec3 GOLD_LIN  = vec3(0.694, 0.371, 0.053);
const vec3 AMBER_LIN = vec3(1.000, 0.337, 0.027);
const vec3 TURQ_LIN  = vec3(0.040, 0.745, 0.631);
const vec3 KEY_L     = normalize(vec3(-0.52, 0.58, 0.63));
const vec3 HALF_H    = normalize(vec3(-0.52, 0.58, 1.63));
const vec3 CAUSTIC_D = normalize(vec3(0.46, -0.50, 0.34));

void main() {
  float r = length(vLocal);
  float aa = max(fwidth(r), 0.035);
  if (r > 1.04) discard;
  float alpha = (1.0 - smoothstep(0.92 - aa, 0.98 + aa, r)) * 0.97;

  // 3D glass sphere normal (+x right, +y up on screen, +z toward viewer).
  float rClamped = min(r, 0.998);
  float z = sqrt(max(1.0 - rClamped * rClamped, 0.0));
  vec3 N = vec3(vLocal.x, vLocal.y, z);

  // Glass sphere optics: dark translucent interior, lit upper-left side, lower-right internal caustic focus,
  // gold-wire Fresnel bezel, and a tiny linear-HDR specular glint that feeds the bloom chain.
  float diff = max(dot(N, KEY_L), 0.0);
  float caustic = sq(max(dot(N, CAUSTIC_D), 0.0)) * smoothstep(0.18, 0.82, rClamped);
  float omz = max(1.0 - z, 0.0);
  float fres = omz * omz * sqrt(omz);
  float nh = max(dot(N, HALF_H), 0.0);
  float nh2 = nh * nh, nh4 = nh2 * nh2, nh8 = nh4 * nh4, nh10 = nh8 * nh2, nh20 = nh10 * nh10;
  float softSpec = nh10;
  float glint = nh20 * nh20 * nh4 * nh2;

  vec3 body = vGlassCol * (0.14 + 0.86 * diff + 0.22 * softSpec)
            + mix(vGlassCol, AMBER_LIN, 0.38) * (0.78 * caustic)
            + mix(GOLD_LIN, vGlassCol, 0.35) * (0.44 * fres);

  vec3 col = body + vGlintCol * (1.58 * glint * (1.0 + 0.25 * vTwinkle))
           + mix(GOLD_LIN, TURQ_LIN, 0.45) * (0.65 * vSpokeLit * (0.4 + 0.6 * fres));

  o = vec4(col * alpha, alpha);
}`;

// 3-level 5-tap Dual-Kawase soft-knee bloom downsample & 4-tap bilinear tent upsample.
const DOWN_FS = GLSL_COMMON + `
in vec2 vUv;
uniform sampler2D uT;
uniform vec2 uPx;
uniform float uKnee;
out vec4 o;
void main() {
  vec3 a = texture(uT, vUv + uPx * vec2(-1.0, -1.0)).rgb;
  vec3 b = texture(uT, vUv + uPx * vec2( 1.0, -1.0)).rgb;
  vec3 c = texture(uT, vUv + uPx * vec2(-1.0,  1.0)).rgb;
  vec3 d = texture(uT, vUv + uPx * vec2( 1.0,  1.0)).rgb;
  vec3 e = texture(uT, vUv).rgb;
  vec3 col = min(e * 0.5 + (a + b + c + d) * 0.125, vec3(16.0));
  if (uKnee > 0.0) {
    float m = max(col.r, max(col.g, col.b));
    col *= smoothstep(uKnee * 0.35, uKnee * 2.2, m);
  }
  o = vec4(col, 1.0);
}`;

const UP_FS = GLSL_COMMON + `
in vec2 vUv;
uniform sampler2D uT, uAdd;
uniform vec2 uPx;
out vec4 o;
void main() {
  vec2 d = uPx * 0.70710678;
  vec3 c = texture(uT, vUv + vec2(-d.x, -d.y)).rgb
         + texture(uT, vUv + vec2( d.x, -d.y)).rgb
         + texture(uT, vUv + vec2(-d.x,  d.y)).rgb
         + texture(uT, vUv + vec2( d.x,  d.y)).rgb;
  o = vec4(c * (0.25 * 0.72) + texture(uAdd, vUv).rgb, 1.0);
}`;

// Final pass: bloom composite, hue-preserving shoulder rolloff, subtle corner vignette to true black, sRGB, dither.
const FINAL_FS = GLSL_COMMON + `
in vec2 vUv;
uniform sampler2D uT, uBloom;
uniform float uExposure, uBloomAmt, uOpacity, uFrame;
out vec4 o;
void main() {
  vec3 c = (texture(uT, vUv).rgb + texture(uBloom, vUv).rgb * uBloomAmt) * uExposure;
  float m = max(c.r, max(c.g, c.b));
  float shoulder = m <= 0.56 ? m : 0.56 + 0.422 * (1.0 - exp(-(m - 0.56) / 0.54));
  c *= shoulder / max(m, 1e-5);
  c = mix(c, vec3(shoulder), 0.50 * smoothstep(1.45, 4.0, m));

  // Gentle corner vignette so far-out ripples reach the 16:9 sides while extreme corners settle to true #000000.
  vec2 v = (vUv - 0.5) * vec2(1.02, 1.02);
  c *= 1.0 - 0.72 * smoothstep(0.46, 0.92, length(v));

  vec3 srgb = mix(12.92 * c, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  float dither = (h21(gl_FragCoord.xy + fract(uFrame * 0.618034) * 97.0) - 0.5) / 255.0;
  o = vec4(clamp(srgb * uOpacity + dither, 0.0, 1.0), 1.0);
}`;

const POT_W = 480, POT_H = 270;
const FAR_W = 160, FAR_H = 90;

export function createScene() {
  let gl = null, W = 0, H = 0, scale = 0.75, figureMode = 'auto';
  let floatSim = false, floatColor = false;
  let progs = null, vao = null, sim = null, T = null, cpuCloud = null;
  let texs = new Set(), fbos = new Set(), vaos = new Set(), progSet = new Set();

  const fresh = () => ({
    seed: 1,
    reseedCount: 0,
    figureOffset: 0,
    figMorph: null,
    curFigure: null,
    satCount: 4,
    satWarm: null,
    frames: 0,
    time: 0,
    lastT: null,
    acc: 0,
    simSteps: 0,
    pivotStage: 0,
    warmed: false,
    camClk: null,
    viewAngle: 0,
    ripplePhase: 0,
    kicks: [],
    snares: [],
    hats: [],
    kickN: 0,
    energyKickN: 0,
    lastEnergyKickAt: -10,
    lastSnareAt: -10,
    snareSpoke: 0,
    bursts: 0,
    lastBurstAt: -10,
    energyTr: M.createEnergyTracker(),
    stir: { active: 0, id: null, u: 0.5, v: 0.5, prevU: 0.5, prevV: 0.5, drops: 0, moves: 0, ended: 0, demo: false },
    triggerLog: [],
    view: {},
    metrics: {},
  });
  let st = fresh();

  function compileProgram(vsSrc, fsSrc, name) {
    const p = gl.createProgram();
    progSet.add(p);
    for (const [type, src] of [[gl.VERTEX_SHADER, vsSrc], [gl.FRAGMENT_SHADER, fsSrc]]) {
      const s = gl.createShader(type);
      try {
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          const log = gl.getShaderInfoLog(s);
          gl.deleteProgram(p);
          progSet.delete(p);
          throw new Error(`55 particle lenia ${name} shader: ${log}`);
        }
        gl.attachShader(p, s);
      } finally {
        gl.deleteShader(s);
      }
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(p);
      gl.deleteProgram(p);
      progSet.delete(p);
      throw new Error(`55 particle lenia ${name} link: ${log}`);
    }
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const a = gl.getActiveUniform(p, i);
      if (!a) continue;
      u[a.name.replace(/\[0\]$/, '')] = { at: gl.getUniformLocation(p, a.name), type: a.type };
    }
    return { p, u };
  }

  function makeTarget(w, h, { internalFormat, format = gl.RGBA, type, filter = gl.LINEAR, data = null }) {
    const t = gl.createTexture();
    texs.add(t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const f = gl.createFramebuffer();
    fbos.add(f);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (ok && data === null) {
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (!ok) {
      freeTarget({ t, f });
      return null;
    }
    return { t, f, w, h };
  }

  function makeDataTex(w, h, internalFormat, format, type, data) {
    const t = gl.createTexture();
    texs.add(t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return { t, f: null, w, h };
  }

  const freeTarget = x => {
    if (!x || !gl) return;
    if (x.t) { gl.deleteTexture(x.t); texs.delete(x.t); }
    if (x.f) { gl.deleteFramebuffer(x.f); fbos.delete(x.f); }
  };

  function makePair(w, h, spec) {
    const a = makeTarget(w, h, spec);
    if (!a) return null;
    const b = makeTarget(w, h, spec);
    if (!b) { freeTarget(a); return null; }
    return { a, b, swap() { [this.a, this.b] = [this.b, this.a]; } };
  }

  function setUniforms(prog, vals) {
    const { p, u } = prog;
    gl.useProgram(p);
    let unit = 0;
    for (const [k, v] of Object.entries(vals)) {
      const q = u[k];
      if (!q || v === undefined) continue;
      if (q.type === gl.SAMPLER_2D) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, v.t);
        gl.uniform1i(q.at, unit++);
      } else if (q.type === gl.INT || q.type === gl.BOOL) gl.uniform1i(q.at, v);
      else if (q.type === gl.FLOAT) gl.uniform1f(q.at, v);
      else if (q.type === gl.FLOAT_VEC2) gl.uniform2fv(q.at, v);
      else if (q.type === gl.FLOAT_VEC3) gl.uniform3fv(q.at, v);
      else gl.uniform4fv(q.at, v);
    }
    return unit;
  }

  function quadPass(name, out, vals, vw = out.w, vh = out.h, vx = 0) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.f);
    gl.viewport(vx, 0, vw, vh);
    setUniforms(progs[name], vals);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const px = x => [1 / x.w, 1 / x.h];

  function cleanState() {
    for (const k of [gl.DEPTH_TEST, gl.BLEND, gl.SCISSOR_TEST, gl.CULL_FACE, gl.STENCIL_TEST]) gl.disable(k);
    gl.colorMask(true, true, true, true);
    gl.bindVertexArray(null);
  }

  function freeAll() {
    if (!gl) return;
    for (const t of texs) gl.deleteTexture(t);
    for (const f of fbos) gl.deleteFramebuffer(f);
    for (const v of vaos) gl.deleteVertexArray(v);
    for (const p of progSet) gl.deleteProgram(p);
    texs = new Set(); fbos = new Set(); vaos = new Set(); progSet = new Set();
    progs = null; vao = null; sim = null; T = null; cpuCloud = null;
  }

  function colorSpec(wantFloat) {
    return wantFloat
      ? { internalFormat: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT, filter: gl.LINEAR }
      : { internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, filter: gl.LINEAR };
  }

  function buildScreenTargets(rw, rh, wantFloat) {
    const spec = colorSpec(wantFloat), made = [];
    const take = (w, h) => {
      const x = makeTarget(w, h, spec);
      if (!x) { made.forEach(freeTarget); return null; }
      made.push(x);
      return x;
    };
    const scene = take(rw, rh);
    if (!scene) return null;
    const pot = take(POT_W, POT_H);
    if (!pot) return null;
    const far = take(FAR_W, FAR_H);
    if (!far) return null;
    const down = [], up = [];
    for (let i = 2; i <= 4; i++) {
      const dw = Math.max(2, rw >> i), dh = Math.max(2, rh >> i);
      const d = take(dw, dh);
      if (!d) return null;
      down.push(d);
      if (i < 4) {
        const u = take(dw, dh);
        if (!u) return null;
        up.push(u);
      }
    }
    return { scale, float: wantFloat, scene, pot, far, down, up, all: made };
  }

  function resize(w, h) {
    if (!gl || !(w > 0 && h > 0) || (T && W === w && H === h && T.scale === scale)) return;
    const rw = Math.max(8, Math.round(w * scale)), rh = Math.max(8, Math.round(h * scale));
    const canFloat = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    let next = canFloat ? buildScreenTargets(rw, rh, true) : null;
    if (!next) next = buildScreenTargets(rw, rh, false);
    if (!next) throw new Error(`55 particle lenia: framebuffer ${rw}x${rh} incomplete (half-float and 8-bit)`);
    if (T) T.all.forEach(freeTarget);
    T = next;
    floatColor = next.float;
    W = w;
    H = h;
  }

  function buildPivotOffsetMrt() {
    const zero = new Float32Array(M.MAX_PIV_TEX * 4);
    const pivPool = [], offPool = [], mrtFbos = [];
    const free = () => {
      for (const f of mrtFbos) { gl.deleteFramebuffer(f); fbos.delete(f); }
      for (const x of pivPool) freeTarget(x);
      for (const x of offPool) freeTarget(x);
    };
    for (let i = 0; i < 3; i++) pivPool.push(makeDataTex(M.MAX_PIV_TEX, 1, gl.RGBA32F, gl.RGBA, gl.FLOAT, zero));
    for (let j = 0; j < 2; j++) offPool.push(makeDataTex(M.MAX_PIV_TEX, 1, gl.RGBA32F, gl.RGBA, gl.FLOAT, zero));
    const mrt = [[], [], []];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 2; j++) {
        const f = gl.createFramebuffer();
        fbos.add(f);
        mrtFbos.push(f);
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pivPool[i].t, 0);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, offPool[j].t, 0);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
        const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (!ok) { free(); return null; }
        mrt[i][j] = { f, w: M.MAX_PIV_TEX, h: 1 };
      }
    }
    return { pivPool, offPool, mrt, free };
  }

  function runGpuPivotMrt(activeN, fromPts, invCut2, cut2, offMode, startPair, prevAngle, angle, alpha) {
    quadPass('piv', sim.mrt[sim.workWrite][sim.offWrite], {
      uPiv: fromPts ? sim.pts.a : sim.pivPool[sim.workRead],
      uPubPiv: sim.pivPool[sim.pub],
      uOff: sim.offPool[sim.offRead],
      uN: activeN,
      uFromPts: fromPts,
      uOffMode: offMode,
      uStartPair: startPair,
      uInvCut2: invCut2,
      uCut2: cut2,
      uPrevAngle: prevAngle,
      uAngle: angle,
      uAlpha: alpha,
    }, M.MAX_PIV_TEX, 1);
  }

  function updateGpuPivotsAndOffsets(activeN, muK, snapOffsets, startPair, angle) {
    const sig = M.pivotSigmaOf(muK);
    const cut2 = 4.84 * sig * sig, invCut2 = 1 / cut2;
    for (let it = 0; it < M.PIVOT_ITERS; it++) {
      const last = it === M.PIVOT_ITERS - 1;
      const offMode = last && snapOffsets ? OFF.SNAP : OFF.PIVOT_ONLY;
      runGpuPivotMrt(activeN, it === 0 ? 1 : 0, invCut2, cut2, offMode, startPair, angle, angle, 1);
      if (!last) {
        [sim.workRead, sim.workWrite] = [sim.workWrite, sim.workRead];
      } else {
        [sim.pub, sim.workWrite] = [sim.workWrite, sim.pub];
        if (snapOffsets) [sim.offRead, sim.offWrite] = [sim.offWrite, sim.offRead];
      }
    }
    st.pivotStage = 0;
  }

  // Pipelined 1-pass-per-frame packed pivot + view-offset MRT update: spreads the 4 consensus passes across 4 frames on
  // MAX_PIV_TEX x 1 (out 0 = consensus pivot, out 1 = 4 s slewed view offset) in one render pass, publishing atomically.
  function stepGpuPivotAndOffsets(activeN, muK, stepsRun, prevAngle, angle, rawDt) {
    const alpha = M.viewOffsetAlpha(rawDt);
    if (stepsRun <= 0) {
      runGpuPivotMrt(activeN, 0, 1, 1, OFF.OFFSET_ONLY, 0, prevAngle, angle, alpha);
      [sim.offRead, sim.offWrite] = [sim.offWrite, sim.offRead];
      return;
    }
    const sig = M.pivotSigmaOf(muK);
    const cut2 = 4.84 * sig * sig, invCut2 = 1 / cut2;
    const stage = st.pivotStage % M.PIVOT_ITERS;
    const publish = stage === M.PIVOT_ITERS - 1;
    runGpuPivotMrt(activeN, stage === 0 ? 1 : 0, invCut2, cut2, publish ? OFF.FROM_NEW : OFF.FROM_PUB, 0, prevAngle, angle, alpha);
    st.pivotStage = (stage + 1) % M.PIVOT_ITERS;
    if (publish) {
      [sim.pub, sim.workWrite] = [sim.workWrite, sim.pub];
    } else {
      [sim.workRead, sim.workWrite] = [sim.workWrite, sim.workRead];
    }
    [sim.offRead, sim.offWrite] = [sim.offWrite, sim.offRead];
  }

  function seedAndWarm(openKnob = 0.5, rosettesKnob = 0.5, zoomKnob = 0.5, cb = 0, bpb = 4) {
    const satCount = M.satelliteCountOf(rosettesKnob);
    st.satCount = satCount;
    st.satWarm = null;
    const activeN = M.activeBeadCount(satCount);
    const F0 = M.figureAtBeats(cb, bpb, st.figureOffset, figureMode);
    st.figMorph = null;
    st.curFigure = F0;
    const ob = M.openBalance(openKnob), zoom = M.zoomScaleOf(zoomKnob);
    const P = { ...F0, muG: F0.muG * ob.muGScale, sigG: F0.sigG * ob.sigGScale, rep: F0.rep * ob.repScale };
    const runSeed = st.seed + st.reseedCount * 7919;
    const stageHalf = M.stageHalfHeight(satCount, P.muK, zoom, ob.repScale);

    if (floatSim) {
      const { data } = M.seedRosettes(satCount, runSeed);
      const packedPiv = M.packPivotPairs(data);
      for (const side of [sim.pts.a, sim.pts.b]) {
        gl.bindTexture(gl.TEXTURE_2D, side.t);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, M.MAX_N, 1, gl.RGBA, gl.FLOAT, data);
      }
      for (const side of sim.pivPool) {
        gl.bindTexture(gl.TEXTURE_2D, side.t);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, M.MAX_PIV_TEX, 1, gl.RGBA, gl.FLOAT, packedPiv);
      }
      const zeroOff = new Float32Array(M.MAX_PIV_TEX * 4);
      for (const side of sim.offPool) {
        gl.bindTexture(gl.TEXTURE_2D, side.t);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, M.MAX_PIV_TEX, 1, gl.RGBA, gl.FLOAT, zeroOff);
      }
      const camInit = new Float32Array([0, 0, stageHalf, 0.22]);
      for (const side of [sim.cam.a, sim.cam.b]) {
        gl.bindTexture(gl.TEXTURE_2D, side.t);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RGBA, gl.FLOAT, camInit);
      }
      gl.bindTexture(gl.TEXTURE_2D, null);
      cleanState();
      for (let k = 0; k < M.WARM_STEPS; k++) {
        quadPass('sim', sim.pts.b, {
          uPts: sim.pts.a, uPiv: sim.curPiv(), uOff: sim.curOff(), uCam: sim.cam.a, uN: activeN, uDt: P.dt,
          uMuK: P.muK, uSigK: P.sigK, uWK: P.wK, uMuG: P.muG, uSigG: P.sigG, uRep: P.rep,
          uBurst: [0, 0, 1], uAngle: 0, uKick: 0, uKickRadius: 0.35, uStir: [0, 0, 0.24, 0], uStirV: [0, 0],
        }, activeN, 1);
        sim.pts.swap();
      }
      updateGpuPivotsAndOffsets(activeN, P.muK, true, 0, st.viewAngle);
      quadPass('cam', sim.cam.b, {
        uPts: sim.pts.a, uCam: sim.cam.a, uN: activeN, uSatCount: satCount,
        uDt: 1, uMuK: P.muK, uZoom: zoom, uStageHalf: stageHalf, uSnap: 1,
      }, 1, 1);
      sim.cam.swap();
    } else {
      cpuCloud = M.createCpuCloud(satCount, runSeed);
      for (let k = 0; k < M.WARM_STEPS; k++) M.stepCpuCloud(cpuCloud, P.dt, P);
      M.measureCpuCloud(cpuCloud, 10, P.muK, zoom, ob.repScale);
      M.initViewOffsets(cpuCloud.pivots, cpuCloud.N, st.viewAngle, cpuCloud.viewOffsets);
      uploadCpuFallback();
    }
    st.simSteps = M.WARM_STEPS;
    st.warmed = true;
  }

  // Live rosettes-knob change: never reseeds the central rosette, and within each anchor layout (1..4 or 5..6) keeps
  // the existing satellites untouched. Fewer satellites, or the CPU fallback (its warm is a few ms of JS), change at
  // once. On the GPU path added satellites are seeded into sim.warm and warmed there, SAT_WARM_PER_FRAME SIM_FS passes
  // a frame against the live beads they will join, while the live cloud plays on with the satellites it had; when the
  // SAT_WARM_STEPS are done they are copied in and drawn (#729: all 80 in one frame cost 31..59 ms of GPU at 1080p).
  function updateSatellites(wantSats, P, snapAngle) {
    if (wantSats === st.satCount) { st.satWarm = null; return; }
    const keepSats = M.keptSatellites(st.satCount, wantSats);
    if (!floatSim || wantSats <= keepSats) {
      st.satWarm = null;
      adjustSatellitesNow(wantSats, keepSats, P, snapAngle);
      return;
    }
    if (!st.satWarm || st.satWarm.target !== wantSats) startSatWarm(wantSats, keepSats);
    stepSatWarm(P);
    if (st.satWarm.steps >= M.SAT_WARM_STEPS) spliceSatWarm(P, snapAngle);
  }

  function adjustSatellitesNow(newSats, keepSats, P, snapAngle) {
    st.satCount = newSats;
    const activeN = M.activeBeadCount(newSats);
    if (floatSim) {
      updateGpuPivotsAndOffsets(activeN, P.muK, false, 0, snapAngle);
    } else if (cpuCloud) {
      const runSeed = st.seed + st.reseedCount * 7919;
      const slice = newSats > keepSats ? M.warmSatelliteRange(newSats, keepSats, newSats, runSeed, P) : null;
      if (slice && slice.beadCount > 0) cpuCloud.data.set(slice.data, slice.xOffset * 4);
      cpuCloud.satCount = newSats;
      cpuCloud.N = activeN;
      M.computeConsensusPivots(cpuCloud.data, activeN, P.muK, cpuCloud.pivots);
      if (slice && slice.beadCount > 0) {
        M.initViewOffsetRange(cpuCloud.pivots, slice.xOffset, slice.beadCount, snapAngle, cpuCloud.viewOffsets);
      }
      uploadCpuFallback();
    }
  }

  function copyBeads(from, to, x, n) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from.f);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.f);
    gl.blitFramebuffer(x, 0, x + n, 1, x, 0, x + n, 1, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  }

  function startSatWarm(target, keepSats) {
    const runSeed = st.seed + st.reseedCount * 7919;
    const slice = M.seedSatelliteRange(target, keepSats, target, runSeed);
    for (const side of [sim.warm.a, sim.warm.b]) {
      gl.bindTexture(gl.TEXTURE_2D, side.t);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, slice.xOffset, 0, slice.beadCount, 1, gl.RGBA, gl.FLOAT, slice.data);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    st.satWarm = { target, xOffset: slice.xOffset, beadCount: slice.beadCount, steps: 0, frames: 0 };
  }

  // One frame's share of the warm. The beads the new ones will sit beside are copied in fresh from the live cloud
  // first, so the new satellites warm against where those are now, held still during the passes as before.
  function stepSatWarm(P) {
    const job = st.satWarm, activeN = M.activeBeadCount(job.target);
    if (job.xOffset > 0) {
      copyBeads(sim.pts.a, sim.warm.a, 0, job.xOffset);
      copyBeads(sim.pts.a, sim.warm.b, 0, job.xOffset);
    }
    cleanState();
    const n = Math.min(M.SAT_WARM_PER_FRAME, M.SAT_WARM_STEPS - job.steps);
    for (let k = 0; k < n; k++) {
      quadPass('sim', sim.warm.b, {
        uPts: sim.warm.a, uPiv: sim.curPiv(), uOff: sim.curOff(), uCam: sim.cam.a, uN: activeN, uDt: P.dt,
        uMuK: P.muK, uSigK: P.sigK, uWK: P.wK, uMuG: P.muG, uSigG: P.sigG, uRep: P.rep,
        uBurst: [0, 0, 1], uAngle: 0, uKick: 0, uKickRadius: 0.35, uStir: [0, 0, 0.24, 0], uStirV: [0, 0],
      }, job.beadCount, 1, job.xOffset);
      sim.warm.swap();
    }
    job.steps += n;
    job.frames++;
  }

  function spliceSatWarm(P, snapAngle) {
    const job = st.satWarm;
    copyBeads(sim.warm.a, sim.pts.a, job.xOffset, job.beadCount);
    copyBeads(sim.warm.a, sim.pts.b, job.xOffset, job.beadCount);
    st.satCount = job.target;
    st.satWarm = null;
    updateGpuPivotsAndOffsets(M.activeBeadCount(job.target), P.muK, true, job.xOffset >> 1, snapAngle);
  }

  function uploadCpuPtsAndCam() {
    if (!cpuCloud || !sim) return;
    gl.bindTexture(gl.TEXTURE_2D, sim.ptsTex.t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, M.MAX_N, 1, gl.RGBA, gl.FLOAT, cpuCloud.data);
    const c = cpuCloud.cam;
    gl.bindTexture(gl.TEXTURE_2D, sim.camTex.t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array([c.x, c.y, c.half, c.speedRef]));
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  function uploadCpuOffsets() {
    if (!cpuCloud || !sim) return;
    gl.bindTexture(gl.TEXTURE_2D, sim.offTex.t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, M.MAX_PIV_TEX, 1, gl.RGBA, gl.FLOAT, M.packPivotPairs(cpuCloud.viewOffsets));
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  function uploadCpuFallback() {
    uploadCpuPtsAndCam();
    uploadCpuOffsets();
  }

  function init(g, { width, height, seed = 1, renderScale = 0.75, figure = 'auto' } = {}) {
    gl = g;
    st = fresh();
    st.seed = Math.max(1, Math.round(+seed) || 1);
    scale = M.clamp(+renderScale || 0.75, 0.25, 1);
    figureMode = figure === 'auto' || M.FIGURE_NAMES.includes(figure) ? figure : 'auto';
    try {
      const hasFloatExt = !!gl.getExtension('EXT_color_buffer_float');
      progs = {
        sim: compileProgram(QUAD_VS, SIM_FS, 'sim'),
        piv: compileProgram(QUAD_VS, PIVOT_FS, 'piv'),
        cam: compileProgram(QUAD_VS, CAM_FS, 'cam'),
        splat: compileProgram(SPLAT_VS, SPLAT_FS, 'splat'),
        far: compileProgram(QUAD_VS, FAR_FS, 'far'),
        field: compileProgram(QUAD_VS, FIELD_FS, 'field'),
        beads: compileProgram(BEAD_VS, BEAD_FS, 'beads'),
        down: compileProgram(QUAD_VS, DOWN_FS, 'down'),
        up: compileProgram(QUAD_VS, UP_FS, 'up'),
        final: compileProgram(QUAD_VS, FINAL_FS, 'final'),
      };
      vao = gl.createVertexArray();
      vaos.add(vao);
      cleanState();

      if (hasFloatExt) {
        const simSpec = { internalFormat: gl.RGBA32F, format: gl.RGBA, type: gl.FLOAT, filter: gl.NEAREST };
        const pts = makePair(M.MAX_N, 1, simSpec);
        const pivOff = pts ? buildPivotOffsetMrt() : null;
        const cam = pivOff ? makePair(1, 1, simSpec) : null;
        // Where added satellites warm over frames (#729) while the live cloud plays on without them.
        const warm = cam ? makePair(M.MAX_N, 1, simSpec) : null;
        if (pts && pivOff && cam && warm) {
          floatSim = true;
          sim = {
            pts,
            cam,
            warm,
            pivPool: pivOff.pivPool,
            offPool: pivOff.offPool,
            mrt: pivOff.mrt,
            pub: 0,
            workRead: 1,
            workWrite: 2,
            offRead: 0,
            offWrite: 1,
            curPiv() { return this.pivPool[this.pub]; },
            curOff() { return this.offPool[this.offRead]; },
          };
        } else {
          if (pts) { freeTarget(pts.a); freeTarget(pts.b); }
          if (pivOff) pivOff.free();
          if (cam) { freeTarget(cam.a); freeTarget(cam.b); }
          floatSim = false;
        }
      } else {
        floatSim = false;
      }
      if (!floatSim) {
        sim = {
          ptsTex: makeDataTex(M.MAX_N, 1, gl.RGBA32F, gl.RGBA, gl.FLOAT, new Float32Array(M.MAX_N * 4)),
          offTex: makeDataTex(M.MAX_PIV_TEX, 1, gl.RGBA32F, gl.RGBA, gl.FLOAT, new Float32Array(M.MAX_PIV_TEX * 4)),
          camTex: makeDataTex(1, 1, gl.RGBA32F, gl.RGBA, gl.FLOAT, new Float32Array([0, 0, 12.8, 0.22])),
        };
      }
      resize(width, height);
    } catch (e) {
      freeAll();
      gl = null;
      throw e;
    }
  }

  function dispose() {
    freeAll();
    gl = null;
    W = H = 0;
  }

  function reset() {
    const keep = { seed: st.seed, figureOffset: st.figureOffset, triggerLog: st.triggerLog };
    st = { ...fresh(), ...keep };
  }

  function press(slot, holdMs = 0, now = 0) {
    st.triggerLog.push({ t: now, slot: `trigger${slot}`, holdMs });
    if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot === 1) {
      // Big moment: scatter each rosette's beads into a swirling jewel cloud on screen and morph into the next figure.
      st.lastBurstAt = st.time;
      if (st.warmed && st.curFigure) st.figMorph = M.startFigureMorph(st.curFigure);
      st.figureOffset = (st.figureOffset + 1) % M.FIGURE_NAMES.length;
      st.bursts++;
      return true;
    }
    if (slot === 2) {
      if (st.warmed && st.curFigure) st.figMorph = M.startFigureMorph(st.curFigure);
      st.figureOffset = (st.figureOffset + 1) % M.FIGURE_NAMES.length;
      return true;
    }
    if (slot === 3) {
      st.reseedCount++;
      st.warmed = false;
      st.figMorph = null;
      return true;
    }
    return false;
  }

  function gesture(name, ev) {
    if (!ev) return false;
    const S = st.stir;
    if (ev.phase === 'start') {
      S.active = 1;
      S.id = ev.id;
      S.u = S.prevU = M.clamp01(ev.x);
      S.v = S.prevV = M.clamp01(ev.y);
      S.drops++;
      return true;
    }
    if (ev.phase === 'move' && S.active && S.id === ev.id) {
      S.u = M.clamp01(ev.x);
      S.v = M.clamp01(ev.y);
      S.moves++;
      return true;
    }
    if (ev.phase === 'end' && S.active && (S.id === ev.id || ev.id === undefined)) {
      S.u = M.clamp01(ev.x);
      S.v = M.clamp01(ev.y);
      S.active = 0;
      S.id = null;
      S.ended++;
      return true;
    }
    return false;
  }

  function stepSim(P, activeN, satCount, pace, zoom, repScale, stageHalf, aspect, kickWave, kickRadius, nSub) {
    const dt = P.dt * pace;
    const S = st.stir;
    let stirNorm = [0, 0, 0.24, 0], stirDeltaNorm = [0, 0];
    if (S.active > 0) {
      const nx = (M.clamp01(S.u) * 2 - 1) * aspect, ny = 1 - M.clamp01(S.v) * 2;
      const px0 = (M.clamp01(S.prevU) * 2 - 1) * aspect, py0 = 1 - M.clamp01(S.prevV) * 2;
      stirNorm = [nx, ny, 0.24, 1];
      stirDeltaNorm = [(nx - px0) / Math.max(1, nSub), (ny - py0) / Math.max(1, nSub)];
      S.prevU = S.u;
      S.prevV = S.v;
    }

    const bEnv = M.burstEnvelopeAt(st.time - st.lastBurstAt);
    const burstSalt = ((st.seed % 997) + st.bursts * 137) | 0;
    const burstVec = [bEnv.out, bEnv.gather, burstSalt];

    if (floatSim) {
      for (let s = 0; s < nSub; s++) {
        if (s === 0) {
          quadPass('sim', sim.pts.b, {
            uPts: sim.pts.a, uPiv: sim.curPiv(), uOff: sim.curOff(), uCam: sim.cam.a, uN: activeN, uDt: dt,
            uMuK: P.muK, uSigK: P.sigK, uWK: P.wK, uMuG: P.muG, uSigG: P.sigG, uRep: P.rep,
            uBurst: burstVec, uAngle: st.viewAngle, uKick: kickWave, uKickRadius: kickRadius,
            uStir: stirNorm, uStirV: stirDeltaNorm,
          }, M.MAX_N, 1);
        } else {
          gl.bindFramebuffer(gl.FRAMEBUFFER, sim.pts.b.f);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, sim.pts.a.t);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        sim.pts.swap();
        st.simSteps++;
      }
      quadPass('cam', sim.cam.b, {
        uPts: sim.pts.a, uCam: sim.cam.a, uN: activeN, uSatCount: satCount,
        uDt: M.STEP_DT, uMuK: P.muK, uZoom: zoom, uStageHalf: stageHalf, uSnap: 0,
      }, 1, 1);
      sim.cam.swap();
    } else if (cpuCloud) {
      cpuCloud.satCount = satCount;
      cpuCloud.N = activeN;
      const extra = {
        burstEnv: { out: bEnv.out, gather: bEnv.gather, salt: burstSalt },
        viewAngle: st.viewAngle,
        kick: kickWave,
        kickRadius,
        stir: S.active > 0 ? { nx: stirNorm[0], ny: stirNorm[1], nr: stirNorm[2], active: 1, dnx: stirDeltaNorm[0], dny: stirDeltaNorm[1] } : null,
      };
      for (let s = 0; s < nSub; s++) {
        M.stepCpuCloud(cpuCloud, dt, P, extra);
        st.simSteps++;
      }
      M.measureCpuCloud(cpuCloud, M.STEP_DT, P.muK, zoom, repScale);
      uploadCpuPtsAndCam();
    }
  }

  function frame({ target: tgt = null, t, beats, bpb = 4, bpm = 120, controls: ctl = {}, beatWeight, energy, kicks = [], snares = [], hats = [] } = {}) {
    if (!gl) return;
    const fw = tgt ? tgt.width : gl.drawingBufferWidth || W;
    const fh = tgt ? tgt.height : gl.drawingBufferHeight || H;
    resize(fw, fh);
    cleanState();

    const now = Number.isFinite(t) ? t : 0;
    const rawDt = st.lastT === null ? M.STEP_DT : M.clamp(now - st.lastT, 0, 0.1);
    st.lastT = now;
    st.time += rawDt;

    const b = Number.isFinite(beats) ? beats : 0;
    st.camClk = cameraClock(st.camClk, b, rawDt, { pull: PULL, tempo: Math.max(30, bpm) / 60 });
    const cb = st.camClk.cb;

    const ob = M.openBalance(ctl.open);
    const pace = M.paceScale(ctl.pace);
    const wire = M.wireScaleOf(ctl.wire);
    const zoom = M.zoomScaleOf(ctl.zoom);
    const exposure = Number.isFinite(ctl.intensity) ? ctl.intensity : 1;

    if (!st.warmed) seedAndWarm(ctl.open, ctl.rosettes, ctl.zoom, cb, bpb);

    // Bar turn: smoothly advance view rotation by one spoke per bar (view transform only, zero jump on clock seeks).
    const prevAngle = st.viewAngle;
    st.viewAngle = (st.viewAngle + M.spokeTurnDelta(st.camClk.dC, bpb, pace)) % (2 * Math.PI);
    st.ripplePhase = (st.ripplePhase + rawDt * (1.35 + 0.55 * pace)) % (2 * Math.PI);

    // Optional scripted stir for QA (?stirDemo=1): one bar on, one bar off from bar 1.
    if (ctl.qaStirDemo) {
      st.stir.demo = true;
      const barNum = Math.floor(cb / Math.max(1, bpb));
      if (barNum >= 1 && barNum % 2 === 1) {
        const ph = (cb % Math.max(1, bpb)) / Math.max(1, bpb);
        const u = 0.5 + 0.20 * Math.cos(2 * Math.PI * ph);
        const v = 0.5 + 0.20 * Math.sin(2 * Math.PI * ph);
        if (!st.stir.active) gesture('stir', { phase: 'start', id: 'demo', x: u, y: v });
        else gesture('stir', { phase: 'move', id: 'demo', x: u, y: v });
      } else if (st.stir.active && st.stir.id === 'demo') {
        gesture('stir', { phase: 'end', id: 'demo', x: st.stir.u, y: st.stir.v });
      }
    }

    for (const age of kicks) { st.kicks.push(st.time - age); st.kickN++; }
    for (const age of snares) {
      st.snares.push(st.time - age);
      st.lastSnareAt = st.time - age;
      st.snareSpoke = (st.snareSpoke + 5) % M.SPOKES;
    }
    for (const age of hats) st.hats.push(st.time - age);
    st.kicks = st.kicks.filter(k => st.time - k < 1.5).slice(-8);
    st.snares = st.snares.filter(k => st.time - k < 1.5).slice(-8);
    st.hats = st.hats.filter(k => st.time - k < 0.8).slice(-12);

    const eLanes = M.stepEnergyTracker(st.energyTr, energy, rawDt);
    const w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    if (w < 0.98 && eLanes.kickOnset) { st.energyKickN++; st.lastEnergyKickAt = st.time; }
    if (w < 0.5 && eLanes.snareOnset) { st.lastSnareAt = st.time; st.snareSpoke = (st.snareSpoke + 5) % M.SPOKES; }

    const sig = M.mixBeatSignals({
      g: ctl.beatGain,
      w,
      clockKick: M.kickEnv(st.kicks.map(k => st.time - k)),
      clockSnare: M.snareEnv(st.snares.map(k => st.time - k)),
      clockHat: M.hatEnv(st.hats.map(k => st.time - k)),
      energy: eLanes,
    });

    const targetF = M.figureAtBeats(cb, bpb, st.figureOffset, figureMode);
    const dMorphBeats = st.camClk.dC > 1e-6 ? st.camClk.dC : rawDt * (Math.max(30, bpm) / 60);
    const steppedMorph = M.stepFigureMorph(st.figMorph, targetF, dMorphBeats, M.MORPH_BEATS);
    const F = steppedMorph.fig;
    st.figMorph = steppedMorph.morphState;
    st.curFigure = F;
    const wantSats = M.satelliteCountOf(ctl.rosettes);
    if (wantSats !== st.satCount || st.satWarm) {
      updateSatellites(wantSats, { ...F, muG: F.muG * ob.muGScale, sigG: F.sigG * ob.sigGScale, rep: F.rep * ob.repScale }, prevAngle);
    }
    // Drawn and simulated: the satellites that are warmed (a crossing's new ones join when their warm ends).
    const satCount = st.satCount;
    const activeN = M.activeBeadCount(satCount);
    const pad = M.padAt(cb, bpb, 2);
    const baseRep = F.rep * ob.repScale;
    const effP = {
      muK: F.muK,
      sigK: F.sigK,
      wK: F.wK,
      muG: Math.max(0.12, F.muG * ob.muGScale + M.BEAT.PAD_MUG * (2 * pad - 1)),
      sigG: F.sigG * ob.sigGScale,
      rep: baseRep,
      dt: F.dt,
      steps: F.steps,
    };

    const clockKickAge = st.kicks.length ? Math.max(0, st.time - st.kicks[st.kicks.length - 1]) : 2;
    const kickAge = w >= 0.5 ? clockKickAge : Math.max(0, st.time - st.lastEnergyKickAt);
    const kickRadius = M.kickWaveRadius(kickAge);
    const kickShow = Math.min(1.2, sig.kick);

    const aspect = fw / Math.max(1, fh);
    const stageHalf = M.stageHalfHeight(satCount, effP.muK, zoom, ob.repScale);

    // Wall-clock speed: as many 60 Hz ticks as the frame's time holds, at most 3 (a longer gap is dropped), so the sim
    // keeps its speed on a 50 Hz or 40 Hz display too (#723 review 3: the 6.78 ms tail was not catch-up frames).
    st.acc += rawDt;
    let stepsRun = 0;
    while (st.acc >= M.STEP_DT * 0.999 && stepsRun < 3) {
      stepSim(effP, activeN, satCount, pace, zoom, ob.repScale, stageHalf, aspect, sig.kick, kickRadius, effP.steps);
      st.acc -= M.STEP_DT;
      stepsRun++;
    }
    if (stepsRun === 3) st.acc = 0;
    if (floatSim) {
      stepGpuPivotAndOffsets(activeN, effP.muK, stepsRun, prevAngle, st.viewAngle, rawDt);
    } else if (cpuCloud) {
      M.stepViewOffsets(cpuCloud.viewOffsets, cpuCloud.pivots, activeN, prevAngle, st.viewAngle, rawDt);
      uploadCpuOffsets();
    }

    const ptsRef = floatSim ? sim.pts.a : sim.ptsTex;
    const offRef = floatSim ? sim.curOff() : sim.offTex;
    const camRef = floatSim ? sim.cam.a : sim.camTex;
    const potPack = floatColor ? 1.0 : 0.35;
    const potUnpack = 1.0 / potPack;

    // 1a. Splat local particle kernels (U, R, U*speed, spoke link) into T.pot (480x270).
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.pot.f);
    gl.viewport(0, 0, T.pot.w, T.pot.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    setUniforms(progs.splat, {
      uPts: ptsRef, uOff: offRef, uCam: camRef, uAspect: aspect, uAngle: st.viewAngle,
      uMuK: effP.muK, uSigK: effP.sigK, uWK: effP.wK, uBaseRep: baseRep, uPotPack: potPack,
    });
    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, activeN);
    gl.disable(gl.BLEND);

    // 1b. Evaluate smooth far-out stone-ripple distance potential into T.far (160x90, zero quad-edge seams).
    quadPass('far', T.far, {
      uPts: ptsRef, uOff: offRef, uCam: camRef, uN: activeN, uAspect: aspect, uAngle: st.viewAngle, uPotPack: potPack,
    });

    // 2. Render rose-window gold wire filigree, ruby stained-glass fill & stone ripples into T.scene.
    const snareAge = Math.max(0, st.time - st.lastSnareAt);
    const snareRadius = M.clamp(1.5 + snareAge * 20.0, 1.5, 11.0);
    const snareAngle = (st.snareSpoke / M.SPOKES) * 2 * Math.PI + st.viewAngle;

    quadPass('field', T.scene, {
      uPot: T.pot, uFar: T.far, uCam: camRef, uAspect: aspect,
      uMuG: effP.muG, uSigG: effP.sigG, uWire: wire, uRipplePhase: st.ripplePhase,
      uKick: kickShow, uKickRadius: kickRadius,
      uSnare: Math.min(1.2, sig.snare), uSnareAngle: snareAngle, uSnareRadius: snareRadius,
      uPotUnpack: potUnpack,
    });

    // 3. Draw instanced 3D glass-ball beads over T.scene (premultiplied alpha).
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f);
    gl.viewport(0, 0, T.scene.w, T.scene.h);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    setUniforms(progs.beads, {
      uPts: ptsRef, uOff: offRef, uCam: camRef, uAspect: aspect, uAngle: st.viewAngle, uPxHeight: T.scene.h,
      uSnare: Math.min(1.2, sig.snare), uSnareAngle: snareAngle, uSnareRadius: snareRadius,
      uSparkle: sig.hat, uSparkTick: Math.floor(cb * 4), uSeed: st.seed,
    });
    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, activeN);
    gl.disable(gl.BLEND);

    // 4. Quarter-res 3-level bloom downsample & 2-level bilinear tent upsample chain.
    let src = T.scene;
    T.down.forEach((d, i) => {
      quadPass('down', d, { uT: src, uPx: px(src), uKnee: i === 0 ? 0.56 : 0.0 });
      src = d;
    });
    for (let i = 1; i >= 0; i--) {
      quadPass('up', T.up[i], { uT: src, uAdd: T.down[i], uPx: px(src) });
      src = T.up[i];
    }

    // 5. Final pass to canvas / target.fbo.
    quadPass('final', { f: tgt ? tgt.fbo : null, w: fw, h: fh }, {
      uT: T.scene, uBloom: src, uExposure: exposure, uBloomAmt: 0.13 * (0.55 + 0.45 * wire),
      uOpacity: ctl.opacity ?? 1, uFrame: st.frames % 1024,
    });

    for (let i = 3; i >= 0; i--) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.bindVertexArray(null);
    gl.useProgram(null);
    st.frames++;

    st.view = {
      beats: b,
      cameraBeats: cb,
      figure: F.name,
      rosettes: 1 + satCount,
      N: activeN,
      render: [T.scene.w, T.scene.h],
      floatTargets: floatColor,
      gpuSim: floatSim,
    };
    st.metrics = {
      w: sig.w,
      g: sig.g,
      kick: sig.kick,
      snare: sig.snare,
      hat: sig.hat,
      repScale: Math.round(ob.repScale * 1000) / 1000,
      rosettes: 1 + satCount,
      N: activeN,
      muK: Math.round(effP.muK * 1000) / 1000,
      muG: Math.round(effP.muG * 1000) / 1000,
      rep: Math.round(effP.rep * 1000) / 1000,
      morph: Math.round((F.morph || 0) * 1000) / 1000,
      pace: Math.round(pace * 1000) / 1000,
      wire: Math.round(wire * 1000) / 1000,
      zoom: Math.round(zoom * 1000) / 1000,
      stageHalf: Math.round(stageHalf * 1000) / 1000,
      kickRadius: Math.round(kickRadius * 1000) / 1000,
      kicks: st.kickN,
      kicksFromEnergy: st.energyKickN,
      bursts: st.bursts,
      simSteps: st.simSteps,
      stir: { active: st.stir.active, drops: st.stir.drops, moves: st.stir.moves, ended: st.stir.ended, demo: st.stir.demo },
      beat: { g: sig.g, kick: sig.kick, snare: sig.snare, hat: sig.hat },
    };
  }

  return {
    id: '55-particle-lenia',
    title: '55 · Particle Lenia',
    init,
    resize,
    frame,
    dispose,
    press,
    reset,
    gesture,
    release: () => true,
    setRenderScale(v) {
      if (Number.isFinite(v)) {
        scale = M.clamp(v, 0.25, 1);
        if (gl && W > 0 && H > 0) resize(W, H);
      }
      return scale;
    },
    trigger(name) {
      const i = TRIGGERS.findIndex(x => x.name === name);
      return i >= 0 ? press(i + 1) : false;
    },
    qa: {
      get view() { return st.view; },
      get metrics() { return st.metrics; },
      get frames() { return st.frames; },
      get renderScale() { return scale; },
      get triggerLog() { return st.triggerLog; },
    },
  };
}

const RANGES = [
  ['open', 'how far it opens'],
  ['rosettes', 'number of rosettes'],
  ['pace', 'walk & turn pace'],
  ['wire', 'gold wire & ripples'],
  ['zoom', 'framing'],
  ['intensity', 'intensity'],
];

export const MACROS = RANGES.map(([name, label], i) => ({
  slot: `macro${i + 1}`,
  name,
  label,
  default: 0.5,
  quantise: 'none',
}));

export const TRIGGERS = [
  ['burst', 'burst & reform', 'Z'],
  ['figure', 'next figure', 'X'],
  ['reseed', 'reseed rosettes', 'C'],
].map(([name, label, key], i) => ({
  slot: `trigger${i + 1}`,
  name,
  label,
  key,
  mode: 'tap',
  timing: 'now',
  repeats: 'restart',
  attackMs: 0,
  decayMs: 0,
}));

export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  ...RANGES.map(([name, label]) => ({ name, label, kind: 'range', default: 0.5 })),
  ...TRIGGERS.map(t => ({ name: t.name, label: t.label, kind: 'action' })),
];

export const GESTURES = [{ name: 'stir', label: 'stir the beads' }];
export const intensityOf = M.intensityOf;

export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.75, min: 0.25, max: 1 },
  { name: 'figure', type: 'text', default: 'auto', values: ['auto', ...M.FIGURE_NAMES] },
];

export const SHADERS = Object.freeze({ QUAD_VS, PIVOT_FS, SIM_FS, CAM_FS, SPLAT_VS, SPLAT_FS, FAR_FS, FIELD_FS, BEAD_VS, BEAD_FS, DOWN_FS, UP_FS, FINAL_FS });

export default {
  ...createScene(),
  inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL],
  pin: ['seed'],
  outputs: [],
  macros: MACROS,
  triggers: TRIGGERS,
  perf: { soloScale: 1, blendScale: 1 },
};

export const HOST = {
  title: '55 · Particle Lenia',
  hudName: '55 particle lenia',
  surface: 'rosette',
  theme: {
    text: '#f5efe6',
    h3: '#d9a441',
    label: '#cbb899',
    border: '#3f2c14',
    button: '#140c06',
    on: '#3d2214',
    onBorder: '#d9a441',
    link: '#38e0d0',
  },
  drop: [M.SECTION_BARS, 0],
  lanes: ['kick', 'snare', 'hat'],
  knobs: { open: 2, rosettes: 3, wire: 4 },
  macroAliases: RANGES.map(r => r[0]),
  detail: [
    ['renderScale', 0.25, 1, 0.75, 'real'],
    ['figure', 'auto', ['auto', ...M.FIGURE_NAMES]],
  ],
  setup({ q }) {
    const qaStirDemo = q('stirDemo') === '1';
    return () => (qaStirDemo ? { qaStirDemo: true } : {});
  },
  hud: (m, v) => ` · ${(v && v.figure) || 'small-ring'} · ${(v && v.rosettes) || 5} rosettes (${(v && v.N) || 456}) · beat ${(m && Number.isFinite(m.w) ? m.w : 1).toFixed(2)} · kick ${(m && Number.isFinite(m.kick) ? m.kick : 0).toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get particleLenia() {
      return {
        ...S.metrics,
        ...S.view,
        frames: S.frames,
        knobs: { beat: params.beatKnob, open: params.openKnob, rosettes: params.rosettesKnob, wire: params.wireKnob },
        controls: state.ctlNow,
      };
    },
  }),
};
