// 54 · Flow Lenia ("Glass Plankton"): mass-conserving 3-species cellular life rebuilt in raw WebGL2 on the scene host,
// scene.html?s=54-flow-lenia. Three species in R, G, B run on a native 16:9 torus (480x270): one ring pass reads all
// three, shared crowding pressure keeps them pressing against each other without mixing to grey, and 7x7 reintegration
// tracking conserves each species' mass forever. Drawn as dark-field glass animals (clamped Catmull-Rom thickness &
// slope normal, clear bodies, bright thin refracting rims, ember nuclei, out-of-focus deep creatures & drifting specks,
// 5-level bloom chain, shoulder tone-map, sRGB and Hoskins dither).
// The look (.claude/skills/webgl-scene/SKILL.md, section 1; docs/scenes/54-flow-lenia.md):
//   reference  marine glass plankton under a dark-field microscope (05-flow-lenia's mass-conserving organisms across a
//              native 16:9 slide): translucent medusae, dividing cells, worms and lace lit from the side in deep water
//   palette    true black #000000 water in clear gaps (#02060c in soft deep-water halos), three species in ice blue
//              #7fd4ff, violet #8a5cff and sea green #2fd6a0, plus warm ember #ff8a3c only inside dense nuclei
//   light      side dark-field condenser light: mass is glass thickness whose slope gives the normal (clear bodies,
//              thin bright rims, small wet glints into a linear bloom chain), faint specks and soft deep creatures
//   motion     beat: an expanding ring of current shoves and dents passing creatures; bar: current turns and the
//              ring's origin moves; 16 bars: rule drifts across #21/#17/#9/#5/#11, 4 regional gyres gather and release
//   kick       launches one local mass-conserving current ring from that bar's spot, never whole-screen brightness;
//              below confidence 0.4 kicks fade to audio-in's low-band onsets, and in silence they divide on their own
import * as M from './54-flow-lenia-math.mjs';
import { cameraClock, PULL } from './host/camera-kit.js';

const MAX_RINGS = 3;
const INIT_WARM_BATCH = 3;   // ~9.6 ms/frame while output is black on boot (120 steps / 3 = 40 frames = 0.67 s)
const STAGE_WARM_BATCH = 1;  // 1 background step + 1 live step + draw/bloom (~12 ms/frame) on reseed / nextSetting

const VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const COMMON = `
float sq(float x) { return x * x; }
float h21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
// Torus cell wrap for q in [-s, 2*s - 1]: branchless add/subtract, avoiding GLSL ES 3.00 sec. 5.9 undefined negative modulo.
ivec2 wrapCell(ivec2 q, ivec2 s) {
  return q + ivec2(lessThan(q, ivec2(0))) * s - ivec2(greaterThanEqual(q, s)) * s;
}
float strokeDist(vec2 c, vec4 seg, vec2 size) {
  vec2 q = c - seg.xy;
  q -= size * round(q / size);
  vec2 e = seg.zw - seg.xy;
  e -= size * round(e / size);
  float h = clamp(dot(q, e) / max(dot(e, e), 1e-6), 0.0, 1.0);
  return length(q - e * h);
}`;

// Pass 1: 3-species ring convolution in one loop (R <= 12). Output rgb = G0, G1, G2, a = U_tot.
export const GROW_FS = `#version 300 es
precision highp float;
uniform sampler2D uState;
uniform sampler2D uKernel;
uniform int uLoopR;
uniform int uMaxR;
uniform vec3 uMu, uSigma;
uniform mat3 uCross;
out vec4 o;
${COMMON}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 s = textureSize(uState, 0);
  vec3 u = vec3(0.0);
  for (int dy = -uLoopR; dy <= uLoopR; dy++) {
    int w = int(floor(sqrt(max(0.0, float(uLoopR * uLoopR - dy * dy))) + 1e-4));
    for (int dx = -w; dx <= w; dx++) {
      float k = texelFetch(uKernel, ivec2(dx + uMaxR, dy + uMaxR), 0).r;
      u += k * texelFetch(uState, wrapCell(p + ivec2(dx, dy), s), 0).rgb;
    }
  }
  vec3 uEff = uCross * u;
  vec3 d = (uEff - uMu) / max(uSigma, vec3(1e-4));
  vec3 g = 2.0 * exp(-0.5 * d * d) - 1.0;
  o = vec4(g, u.x + u.y + u.z);
}`;

// Pass 2 (MRT): shared-crowding 3-species flow + bar-turning current + kick current rings + 4 regional drop gyres + stir.
export const FLOW_FS = `#version 300 es
precision highp float;
uniform sampler2D uState;
uniform sampler2D uGrowth;
uniform vec3 uCurrent;                     // x = driftAmp, y = cos(turnAng), z = sin(turnAng)
uniform vec4 uRing[${MAX_RINGS}];          // x, y (0..1), radius (0..1), pushAmp (cells/step)
uniform float uRingPhase[${MAX_RINGS}];    // azimuthal 3-lobe phase per active ring
uniform vec4 uGyre[4];                     // x, y (0..1), spinAmp, radialAmp (+outward / -inward)
uniform vec4 uBrush;                       // stroke endpoints in cells
uniform float uStirR;                      // brush radius in cells, 0 = off
uniform vec2 uStirVel;                     // finger velocity in cells per dt
layout(location = 0) out vec4 oF01;
layout(location = 1) out vec2 oF2;
${COMMON}
vec3 G3(ivec2 q, ivec2 s) { return texelFetch(uGrowth, wrapCell(q, s), 0).rgb; }
float Atot(ivec2 q, ivec2 s) {
  vec3 a = texelFetch(uState, wrapCell(q, s), 0).rgb;
  return a.x + a.y + a.z;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 s = textureSize(uState, 0);
  vec2 sz = vec2(s);

  vec3 gPP = G3(p + ivec2( 1,  1), s), gP0 = G3(p + ivec2( 1,  0), s), gPM = G3(p + ivec2( 1, -1), s);
  vec3 g0P = G3(p + ivec2( 0,  1), s),                                 g0M = G3(p + ivec2( 0, -1), s);
  vec3 gMP = G3(p + ivec2(-1,  1), s), gM0 = G3(p + ivec2(-1,  0), s), gMM = G3(p + ivec2(-1, -1), s);
  vec3 gx = (gPP + 2.0 * gP0 + gPM) - (gMP + 2.0 * gM0 + gMM);
  vec3 gy = (gPP + 2.0 * g0P + gMP) - (gPM + 2.0 * g0M + gMM);

  float aPP = Atot(p + ivec2( 1,  1), s), aP0 = Atot(p + ivec2( 1,  0), s), aPM = Atot(p + ivec2( 1, -1), s);
  float a0P = Atot(p + ivec2( 0,  1), s),                                   a0M = Atot(p + ivec2( 0, -1), s);
  float aMP = Atot(p + ivec2(-1,  1), s), aM0 = Atot(p + ivec2(-1,  0), s), aMM = Atot(p + ivec2(-1, -1), s);
  vec2 gradA = vec2(
    (aPP + 2.0 * aP0 + aPM) - (aMP + 2.0 * aM0 + aMM),
    (aPP + 2.0 * a0P + aMP) - (aPM + 2.0 * a0M + aMM)
  );

  float aHere = Atot(p, s);
  float alpha = clamp(sq(aHere), 0.0, 1.0);

  // Ambient bar-turning divergence-free ocean current across the 16:9 torus.
  vec2 uv = gl_FragCoord.xy / sz;
  vec2 ext = vec2(0.0);
  if (uCurrent.x > 0.0) {
    float p1 = 6.2831853 * uv.x, p2 = 6.2831853 * uv.y;
    vec2 curl1 = vec2(sin(p2), -sin(p1) * 0.5625);
    vec2 dir = vec2(uCurrent.y, uCurrent.z);
    ext += uCurrent.x * (dir * 0.55 + curl1 * 0.45);
  }

  // Kick current rings: zero-integral radial shove + 3-lobed denting curl along the expanding wavefront.
  vec2 asp = vec2(sz.x / sz.y, 1.0);
  for (int i = 0; i < ${MAX_RINGS}; i++) {
    float amp = uRing[i].w;
    if (amp <= 0.0) continue;
    vec2 d = uv - uRing[i].xy;
    d -= round(d);
    vec2 da = d * asp;
    float dist = length(da);
    vec2 rad = da * inversesqrt(max(dot(da, da), 1e-8));
    vec2 tanv = vec2(-rad.y, rad.x);
    float band = (dist - uRing[i].z) / 0.046;
    if (abs(band) < 3.4) {
      float env = exp(-sq(band));
      float th = dot(da, da) > 1e-10 ? atan(da.y, da.x) : 0.0;
      float dent = 0.72 + 0.35 * cos(3.0 * th + uRingPhase[i]);
      ext += amp * env * (rad * (1.0 - 2.0 * sq(band)) * dent + tanv * sin(3.0 * th + uRingPhase[i]) * 0.55);
    }
  }

  // 16-bar regional drop gyres (4 quadrants: inward gather over bars 12..16, outward filament spin over bars 0..2).
  for (int i = 0; i < 4; i++) {
    float spin = uGyre[i].z, pull = uGyre[i].w;
    if (abs(spin) + abs(pull) < 1e-4) continue;
    vec2 d = uv - uGyre[i].xy;
    d -= round(d);
    vec2 da = d * asp;
    float r2 = dot(da, da);
    if (r2 > 1e-10 && r2 < 0.36) {
      float r = sqrt(r2);
      vec2 rad = da / r;
      vec2 tanv = vec2(-rad.y, rad.x);
      float env = exp(-r2 / 0.048) * smoothstep(0.0, 0.035, r);
      float th = atan(da.y, da.x);
      // Differential spin + 4-lobe filament shear on release so gathered colonies spin out into ribbons & droplets.
      float shear = pull > 0.0 ? (0.65 + 0.55 * cos(4.0 * th + float(i) * 1.57)) : 1.0;
      ext += env * (tanv * spin + rad * pull * shear);
    }
  }

  if (uStirR > 0.0) {
    float dist = strokeDist(gl_FragCoord.xy, uBrush, sz);
    ext += uStirVel * (1.0 - smoothstep(uStirR * 0.45, uStirR, dist));
  }

  vec2 f0 = (1.0 - alpha) * vec2(gx.x, gy.x) - alpha * gradA + ext;
  vec2 f1 = (1.0 - alpha) * vec2(gx.y, gy.y) - alpha * gradA + ext;
  vec2 f2 = (1.0 - alpha) * vec2(gx.z, gy.z) - alpha * gradA + ext;
  oF01 = vec4(f0, f1);
  oF2 = f2;
}`;

// Pass 3: 3-species 7x7 reintegration tracking; each species' total mass is conserved step after step.
export const MOVE_FS = `#version 300 es
precision highp float;
uniform sampler2D uState;
uniform sampler2D uFlow01;
uniform sampler2D uFlow2;
uniform int uDD;
uniform float uDt, uSpread, uTrail;
out vec4 o;
${COMMON}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 s = textureSize(uState, 0);
  vec4 here = texelFetch(uState, p, 0);
  if (uDt <= 0.0) {
    o = here;
    return;
  }
  float maxMove = float(uDD) - uSpread;
  float side = min(1.0, 2.0 * uSpread);
  float invArea = 1.0 / max(4.0 * sq(uSpread), 1e-4);
  vec3 acc = vec3(0.0);
  for (int dy = -uDD; dy <= uDD; dy++) {
    for (int dx = -uDD; dx <= uDD; dx++) {
      ivec2 q = wrapCell(p + ivec2(dx, dy), s);
      vec3 m = texelFetch(uState, q, 0).rgb;
      if (m.x + m.y + m.z <= 0.0) continue;
      vec4 f01 = texelFetch(uFlow01, q, 0);
      vec2 f2 = texelFetch(uFlow2, q, 0).xy;
      vec2 base = vec2(float(dx), float(dy));

      vec2 ov0 = clamp(0.5 + uSpread - abs(base + clamp(uDt * f01.xy, -maxMove, maxMove)), 0.0, side);
      vec2 ov1 = clamp(0.5 + uSpread - abs(base + clamp(uDt * f01.zw, -maxMove, maxMove)), 0.0, side);
      vec2 ov2 = clamp(0.5 + uSpread - abs(base + clamp(uDt * f2,     -maxMove, maxMove)), 0.0, side);

      acc.x += m.x * ov0.x * ov0.y;
      acc.y += m.y * ov1.x * ov1.y;
      acc.z += m.z * ov2.x * ov2.y;
    }
  }
  acc *= invArea;
  float tot = acc.x + acc.y + acc.z;
  o = vec4(acc, max(tot, here.a * uTrail));
}`;

// Mass-conserving species-count transition (runs only when the species knob crosses 1 <-> 2 <-> 3):
// folding sums inactive channels into active ones; splitting partitions colonies smoothly so sum(rgb) is invariant.
export const REMAP_FS = `#version 300 es
precision highp float;
uniform sampler2D uState;
uniform int uFromCount;
uniform int uToCount;
uniform float uPhase;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  ivec2 s = textureSize(uState, 0);
  vec4 h = texelFetch(uState, p, 0);
  vec3 c = h.rgb;
  vec2 uv = (vec2(p) + 0.5) / vec2(s);
  if (uToCount == 1) {
    c = vec3(c.x + c.y + c.z, 0.0, 0.0);
  } else if (uToCount == 2) {
    if (uFromCount == 3) {
      c = vec3(c.x + 0.5 * c.z, c.y + 0.5 * c.z, 0.0);
    } else if (uFromCount == 1) {
      float w1 = smoothstep(-0.18, 0.18, sin(6.2831853 * (2.0 * uv.x + uv.y) + uPhase));
      c = vec3(c.x * (1.0 - w1), c.x * w1, 0.0);
    }
  } else if (uToCount == 3) {
    if (uFromCount == 1) {
      float a1 = sin(6.2831853 * (2.0 * uv.x + uv.y) + uPhase);
      float a2 = cos(6.2831853 * (uv.x - 2.0 * uv.y) - uPhase * 0.7);
      float w1 = smoothstep(0.05, 0.35, a1);
      float w2 = (1.0 - w1) * smoothstep(0.05, 0.35, a2);
      float w0 = 1.0 - w1 - w2;
      c = vec3(c.x * w0, c.x * w1, c.x * w2);
    } else if (uFromCount == 2) {
      float w2 = 0.45 * smoothstep(-0.15, 0.25, cos(6.2831853 * (uv.x - 2.0 * uv.y) + uPhase));
      c = vec3(c.x * (1.0 - w2), c.y * (1.0 - w2), (c.x + c.y) * w2);
    }
  }
  o = vec4(c, h.a);
}`;

// On-demand 48x27 mass summary (10x10 blocks of 480x270) so __qa.flowLeniaMass never stalls live playback.
export const STATS_FS = `#version 300 es
precision highp float;
uniform sampler2D uState;
uniform ivec2 uBlock;
out vec4 o;
void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * uBlock;
  ivec2 s = textureSize(uState, 0);
  vec3 sum = vec3(0.0);
  float hi = 0.0, n = 0.0;
  for (int y = 0; y < uBlock.y; y++) {
    for (int x = 0; x < uBlock.x; x++) {
      ivec2 q = base + ivec2(x, y);
      if (q.x < s.x && q.y < s.y) {
        vec3 v = texelFetch(uState, q, 0).rgb;
        sum += v;
        hi = max(hi, max(v.x, max(v.y, v.z)));
        n += 1.0;
      }
    }
  }
  o = vec4(sum / max(n, 1.0), hi);
}`;

// Display pass (linear HDR): "Glass Plankton" dark-field microscope optics.
// Mass is glass thickness; its slope gives the normal (clear mid bodies, bright thin refracting rims, small wet glint,
// ember #ff8a3c nuclei, plus soft out-of-focus deep creatures and faint drifting specks in the water between colonies).
export const DRAW_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uState;
uniform sampler2D uGrowth;
uniform float uDiversity, uEmber, uGlass, uDeep, uLightAng, uTime;
uniform vec4 uRing[${MAX_RINGS}];

${COMMON}

// Linear sRGB palette constants from Section 1 ("Glass Plankton"):
// #7fd4ff ice blue, #8a5cff violet, #2fd6a0 sea green, #ff8a3c ember, #02060c deep water halo.
const vec3 ICE = vec3(0.2122, 0.6584, 1.0000);
const vec3 VIO = vec3(0.2542, 0.1070, 1.0000);
const vec3 SEA = vec3(0.0284, 0.6724, 0.3515);
const vec3 EMB = vec3(1.0000, 0.2542, 0.0452);
const vec3 DEEP_WATER = vec3(0.0006, 0.0018, 0.0037); // #02060c in linear light

// Clamped Catmull-Rom cubic interpolation + C1 analytical thickness slope from one 4x4 (16-texel) patch on the torus.
int wrap1(int q, int n) { return q < 0 ? q + n : (q >= n ? q - n : q); }

vec4 cubicStateAndGrad(vec2 tc, ivec2 s, out vec3 dx3, out vec3 dy3) {
  vec2 p = tc - 0.5;
  ivec2 i = ivec2(floor(p));
  vec2 f = p - vec2(i);
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = -0.5 * f + f2 - 0.5 * f3;
  vec2 w1 = 1.0 - 2.5 * f2 + 1.5 * f3;
  vec2 w2 = 0.5 * f + 2.0 * f2 - 1.5 * f3;
  vec2 w3 = -0.5 * f2 + 0.5 * f3;
  vec2 dw0 = -0.5 + 2.0 * f - 1.5 * f2;
  vec2 dw1 = -5.0 * f + 4.5 * f2;
  vec2 dw2 = 0.5 + 4.0 * f - 4.5 * f2;
  vec2 dw3 = -1.0 * f + 1.5 * f2;

  int x0 = wrap1(i.x - 1, s.x), x1 = wrap1(i.x, s.x), x2 = wrap1(i.x + 1, s.x), x3 = wrap1(i.x + 2, s.x);
  int y0 = wrap1(i.y - 1, s.y), y1 = wrap1(i.y, s.y), y2 = wrap1(i.y + 1, s.y), y3 = wrap1(i.y + 2, s.y);

  vec4 t00 = texelFetch(uState, ivec2(x0, y0), 0), t10 = texelFetch(uState, ivec2(x1, y0), 0);
  vec4 t20 = texelFetch(uState, ivec2(x2, y0), 0), t30 = texelFetch(uState, ivec2(x3, y0), 0);
  vec4 t01 = texelFetch(uState, ivec2(x0, y1), 0), c00 = texelFetch(uState, ivec2(x1, y1), 0);
  vec4 c10 = texelFetch(uState, ivec2(x2, y1), 0), t31 = texelFetch(uState, ivec2(x3, y1), 0);
  vec4 t02 = texelFetch(uState, ivec2(x0, y2), 0), c01 = texelFetch(uState, ivec2(x1, y2), 0);
  vec4 c11 = texelFetch(uState, ivec2(x2, y2), 0), t32 = texelFetch(uState, ivec2(x3, y2), 0);
  vec4 t03 = texelFetch(uState, ivec2(x0, y3), 0), t13 = texelFetch(uState, ivec2(x1, y3), 0);
  vec4 t23 = texelFetch(uState, ivec2(x2, y3), 0), t33 = texelFetch(uState, ivec2(x3, y3), 0);

  vec4 r0 = t00 * w0.x + t10 * w1.x + t20 * w2.x + t30 * w3.x;
  vec4 r1 = t01 * w0.x + c00 * w1.x + c10 * w2.x + t31 * w3.x;
  vec4 r2 = t02 * w0.x + c01 * w1.x + c11 * w2.x + t32 * w3.x;
  vec4 r3 = t03 * w0.x + t13 * w1.x + t23 * w2.x + t33 * w3.x;

  vec3 dr0 = t00.rgb * dw0.x + t10.rgb * dw1.x + t20.rgb * dw2.x + t30.rgb * dw3.x;
  vec3 dr1 = t01.rgb * dw0.x + c00.rgb * dw1.x + c10.rgb * dw2.x + t31.rgb * dw3.x;
  vec3 dr2 = t02.rgb * dw0.x + c01.rgb * dw1.x + c11.rgb * dw2.x + t32.rgb * dw3.x;
  vec3 dr3 = t03.rgb * dw0.x + t13.rgb * dw1.x + t23.rgb * dw2.x + t33.rgb * dw3.x;

  // Scale 1.16 matches central differences at +/-0.65 cell across smoothed Lenia membranes without 4 extra 4x4 fetches.
  dx3 = 1.16 * (dr0 * w0.y + dr1 * w1.y + dr2 * w2.y + dr3 * w3.y);
  dy3 = 1.16 * (r0.rgb * dw0.y + r1.rgb * dw1.y + r2.rgb * dw2.y + r3.rgb * dw3.y);

  vec4 res = r0 * w0.y + r1 * w1.y + r2 * w2.y + r3 * w3.y;
  vec4 lo = min(min(c00, c10), min(c01, c11));
  vec4 hi = max(max(c00, c10), max(c01, c11));
  return clamp(res, lo, hi);
}

vec3 speciesTint(vec3 a, vec3 c1, vec3 c2) {
  float tot = max(a.x + a.y + a.z, 1e-4);
  return (a.x * ICE + a.y * c1 + a.z * c2) / tot;
}

// Soft out-of-focus deep plankton + faint drifting bokeh specks in the dark water (steady, never beat-pumped;
// clear gaps between them stay true #000000 black so slot crossfades have zero grey haze).
vec3 deepColumn(vec2 uv, vec2 invSz, float fgMask, vec3 c1, vec3 c2) {
  if (uDeep <= 0.001 || fgMask > 0.96) return vec3(0.0);
  // Half-torus shifted + slowly drifting out-of-focus layer sampled from uGrowth.a (U_tot, already 25x25 ring-blurred)
  // with a 7-tap wide hex-disc filter (hardware RGBA16F bilinear + REPEAT) so background creatures are soft bokeh.
  vec2 deepUv = fract(uv + vec2(0.5, 0.5) + vec2(uTime * 0.0042, -uTime * 0.0031));
  vec4 g0 = texture(uGrowth, deepUv);
  float uBlur = g0.a * 0.24;
  vec3 cBlur = max(g0.rgb * 0.5 + 0.5, vec3(0.0)) * 0.24;
  const vec2 OFF[6] = vec2[6](
    vec2( 8.5,  0.0), vec2( 4.25,  7.36), vec2(-4.25,  7.36),
    vec2(-8.5,  0.0), vec2(-4.25, -7.36), vec2( 4.25, -7.36)
  );
  for (int i = 0; i < 6; i++) {
    vec4 gTap = texture(uGrowth, deepUv + OFF[i] * invSz);
    uBlur += gTap.a * 0.1267;
    cBlur += max(gTap.rgb * 0.5 + 0.5, vec3(0.0)) * 0.1267;
  }
  float dGlow = smoothstep(0.035, 0.30, uBlur);
  vec3 dTint = speciesTint(cBlur, c1, c2);
  vec3 ghost = (DEEP_WATER * 3.8 + dTint * 0.036) * (dGlow * dGlow);

  // Two parallax layers of shimmer-free (>= 3 px wide) out-of-focus dark-field bokeh specks
  vec3 specks = vec3(0.0);
  for (int k = 0; k < 2; k++) {
    float sc = k == 0 ? 13.0 : 22.0;
    vec2 drift = k == 0 ? vec2(uTime * 0.009, -uTime * 0.006) : vec2(-uTime * 0.007, uTime * 0.010);
    vec2 p = uv * vec2(sc * 1.7778, sc) + drift * sc;
    vec2 cell = floor(p);
    vec2 f = p - cell;
    float pick = h21(cell + float(k) * 67.3);
    if (pick > 0.78) {
      vec2 ctr = 0.24 + 0.52 * vec2(h21(cell + 13.7), h21(cell + 29.1));
      ctr += 0.09 * vec2(sin(uTime * 0.38 + pick * 23.0), cos(uTime * 0.31 + pick * 17.0));
      float dist = length(f - ctr);
      float rad = k == 0 ? 0.115 : 0.095;
      float u = clamp(dist / rad, 0.0, 1.0);
      // Soft dark-field bokeh disc with faint Airy ring, wide enough never to shimmer at half scale
      float spot = (1.0 - smoothstep(0.55, 1.0, u)) * (0.42 + 0.68 * smoothstep(0.0, 0.62, u));
      float spSel = h21(cell + 41.2);
      vec3 sCol = spSel < 0.38 ? ICE : (spSel < 0.72 ? c1 : c2);
      specks += sCol * spot * (k == 0 ? 0.032 : 0.028) * (0.45 + 0.55 * h21(cell + 83.1));
    }
  }
  return min((ghost + specks) * uDeep, vec3(0.11)) * (1.0 - fgMask);
}

void main() {
  ivec2 s = textureSize(uState, 0);
  vec2 sz = vec2(s);
  vec2 tc = vUv * sz;

  // Species palette blends from solo ice-blue at species=0 to full 3-species at species>=0.5
  vec3 col1 = mix(ICE, VIO, clamp(uDiversity * 1.4, 0.0, 1.0));
  vec3 col2 = mix(ICE, SEA, clamp((uDiversity - 0.25) / 0.75, 0.0, 1.0));

  vec3 dx3, dy3;
  vec4 st = cubicStateAndGrad(tc, s, dx3, dy3);
  vec4 gr = texture(uGrowth, vUv);

  float aTot = st.r + st.g + st.b;
  float trail = st.a;
  float rawM = max(aTot, 0.14 * trail);
  float thick = 1.0 - exp(-1.55 * aTot);
  float fgMask = smoothstep(0.004, 0.048, 1.0 - exp(-1.5 * rawM));

  vec2 gradTot = vec2(dx3.x + dx3.y + dx3.z, dy3.x + dy3.y + dy3.z);
  float memSlope = max(length(vec2(dx3.x, dy3.x)), max(length(vec2(dx3.y, dy3.y)), length(vec2(dx3.z, dy3.z))));
  float totSlope = length(gradTot);
  float slope = max(totSlope, 0.85 * memSlope);

  // Local normal dent + zero-mean refraction ripple along active kick current rings (foreground glass only, zero water flash)
  vec2 ringTilt = vec2(0.0);
  float ringRipple = 0.0;
  vec2 asp = vec2(sz.x / sz.y, 1.0);
  for (int i = 0; i < ${MAX_RINGS}; i++) {
    float amp = uRing[i].w;
    if (amp <= 0.0) continue;
    vec2 d = vUv - uRing[i].xy;
    d -= round(d);
    vec2 da = d * asp;
    float dist = length(da);
    vec2 dir = da * inversesqrt(max(dot(da, da), 1e-8));
    float band = (dist - uRing[i].z) / 0.040;
    if (abs(band) < 3.0) {
      float env = exp(-sq(band));
      ringTilt += dir * (amp * 0.42 * band * env);
      ringRipple += amp * 0.28 * sin(band * 2.4) * env;
    }
  }

  vec3 spCol = speciesTint(st.rgb, col1, col2);

  // 3D glass normal from thickness slope
  float rim = smoothstep(0.024, 0.32, slope) * fgMask;
  vec3 n = normalize(vec3(-(gradTot * 3.4 + ringTilt * rim), 1.0));

  // Directional side dark-field condenser light (grazing ~72 deg from vertical) + delicate opposite contour fill
  vec3 L1 = normalize(vec3(cos(uLightAng) * 0.92, sin(uLightAng) * 0.92, 0.30));
  vec3 L2 = normalize(vec3(-cos(uLightAng) * 0.86, -sin(uLightAng) * 0.86, 0.42));
  vec3 H1 = normalize(L1 + vec3(0.0, 0.0, 1.0));

  float side1 = clamp(dot(n, L1) - 0.14, 0.0, 1.0);
  float side2 = clamp(dot(n, L2) - 0.18, 0.0, 1.0);
  float fresnel = 1.0 - clamp(n.z, 0.0, 1.0);
  float spec = pow(max(dot(n, H1), 0.0), 78.0);

  // Clear translucent glass body: dark-to-mid jewel interior so vacuoles, stripes and nuclei read through clear glass
  float bodyTrans = (0.11 + 0.22 * thick) * (0.68 + 0.52 * side1);
  vec3 glassCol = spCol * bodyTrans * fgMask;

  // Faint dark-field trail wake behind moving cilia
  float wake = clamp((1.0 - exp(-0.50 * trail)) - thick, 0.0, 1.0);
  glassCol += (DEEP_WATER * 4.2 + spCol * 0.065) * wake;

  // Directional side-lit refracting rims (bright thin condenser side, deep jewel shadow contour, small wet glints)
  float sideKey = side1 * sqrt(side1);
  float rimScatter = rim * (0.12 + 1.18 * sideKey + 0.18 * side2 + 0.28 * sq(fresnel) + ringRipple);
  rimScatter = max(rimScatter, 0.04 * rim);
  vec3 rimTint = mix(spCol * 1.38, vec3(0.84, 0.95, 1.00), 0.24 * sideKey);
  glassCol += uGlass * rimScatter * rimTint;
  glassCol += uGlass * rim * (2.10 * spec) * mix(spCol + vec3(0.32), vec3(1.0, 0.97, 0.94), 0.68);

  // Ember #ff8a3c accent, ONLY inside dense round nuclei (high peak AND high ring average U_tot, never thin worm rims)
  float peak = max(st.r, max(st.g, st.b));
  float nuc = smoothstep(0.46, 0.80, peak) * smoothstep(0.18, 0.34, gr.a) * (1.0 - 0.58 * rim);
  glassCol += EMB * (nuc * 1.05 * uEmber) * fgMask;

  vec3 deep = deepColumn(vUv, 1.0 / sz, fgMask, col1, col2);
  o = vec4(max(glassCol + deep, vec3(0.0)), 1.0);
}`;

// 5-level bloom downsample (soft knee on level 0) and 9-tap tent upsample.
export const DOWN_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uT;
uniform vec2 uPx;
uniform float uKnee;
void main() {
  vec3 a = min(texture(uT, vUv + uPx * vec2(-1.0, -1.0)).rgb, 16.0);
  vec3 b = min(texture(uT, vUv + uPx * vec2( 1.0, -1.0)).rgb, 16.0);
  vec3 c = min(texture(uT, vUv + uPx * vec2(-1.0,  1.0)).rgb, 16.0);
  vec3 d = min(texture(uT, vUv + uPx * vec2( 1.0,  1.0)).rgb, 16.0);
  vec3 e = min(texture(uT, vUv).rgb, 16.0);
  vec3 col = (a + b + c + d) * 0.125 + e * 0.5;
  if (uKnee > 0.0) {
    float m = max(col.r, max(col.g, col.b));
    col *= smoothstep(uKnee, uKnee * 2.8, m);
  }
  o = vec4(col, 1.0);
}`;

export const UP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uT;
uniform sampler2D uAdd;
uniform vec2 uPx;
void main() {
  vec3 c = vec3(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      float w = float((2 - abs(x)) * (2 - abs(y)));
      c += texture(uT, vUv + uPx * vec2(float(x), float(y))).rgb * w;
    }
  }
  o = vec4(c / 16.0 * 0.72 + texture(uAdd, vUv).rgb, 1.0);
}`;

// Final pass: add soft optical bloom, hue-preserving shoulder below clip, gentle vignette, sRGB, Hoskins dither.
export const FINAL_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uT;
uniform sampler2D uBloom;
uniform float uBloomAmt, uExposure, uOpacity, uFrame;
${COMMON}
void main() {
  vec3 c = (texture(uT, vUv).rgb + texture(uBloom, vUv).rgb * uBloomAmt) * uExposure;
  c = max(c, vec3(0.0));
  float m = max(c.r, max(c.g, c.b));
  if (m > 0.0) {
    float k = m <= 0.58 ? m : 0.58 + 0.38 * (1.0 - exp(-(m - 0.58) / 0.46));
    c *= k / m;
    c = mix(c, vec3(k), 0.36 * smoothstep(1.55, 4.2, m));
  }
  vec2 v = (vUv - 0.5) * vec2(1.02, 0.98);
  c *= 1.0 - 0.32 * smoothstep(0.48, 0.98, length(v));
  vec3 srgb = mix(12.92 * c, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  float dither = (h21(gl_FragCoord.xy + fract(uFrame * 0.618034) * 97.0) - 0.5) / 255.0;
  o = vec4(clamp(srgb * uOpacity + dither, 0.0, 1.0), 1.0);
}`;

export const SHADERS = {
  vs: VS, grow: GROW_FS, flow: FLOW_FS, move: MOVE_FS, remap: REMAP_FS, stats: STATS_FS,
  draw: DRAW_FS, down: DOWN_FS, up: UP_FS, final: FINAL_FS,
};

export function createScene() {
  let gl = null, W = 0, H = 0, scale = 0.75, warmSteps = M.WARM_DEFAULT;
  let progs = null, vao = null, sim = null, T = null, own = new Map();
  let simPrecision = '', renderFloat = false, massAt = -1, massCache = null;

  const fresh = () => ({
    seed: 1, baseIdx: 0, driftPos: 0, reseedSalt: 0, initialMass: 0,
    frames: 0, steps: 0, time: 0, lastT: null, acc: 0, cc: null,
    seeded: false, initWarmLeft: M.WARM_DEFAULT, stageJob: null,
    rings: [], gyreAt: -1e9, gyrePeak: 0, burstPeak: 0,
    kickN: 0, energyN: 0, eHigh: false, jumps: 0, ringPushes: 0, gyrePushes: 0, reseeds: 0,
    strokes: new Map(), pendingStroke: null,
    triggerLog: [], view: {}, metrics: {},
  });
  let st = fresh();

  const keep = (obj, del) => { if (obj) own.set(obj, del); return obj; };
  const drop = obj => {
    if (obj && own.has(obj)) {
      const del = own.get(obj);
      own.delete(obj);
      if (gl) gl[del](obj);
    }
  };

  function compile(fs, name) {
    const p = keep(gl.createProgram(), 'deleteProgram');
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const s = keep(gl.createShader(type), 'deleteShader');
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s);
        drop(s);
        drop(p);
        throw new Error(`54 flow lenia ${name} shader: ${log}`);
      }
      gl.attachShader(p, s);
      drop(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(p);
      drop(p);
      throw new Error(`54 flow lenia ${name} link: ${log}`);
    }
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const a = gl.getActiveUniform(p, i);
      if (!a) continue;
      u[a.name.replace(/\[0\]$/, '')] = { at: gl.getUniformLocation(p, a.name), type: a.type };
    }
    return { p, u };
  }

  function allocTex(w, h, internalFormat, format, type, filter, wrap = gl.CLAMP_TO_EDGE) {
    const t = keep(gl.createTexture(), 'deleteTexture');
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return t;
  }

  function makeTarget(w, h, internalFormat, format, type, filter, wrap = gl.CLAMP_TO_EDGE) {
    const t = allocTex(w, h, internalFormat, format, type, filter, wrap);
    const f = keep(gl.createFramebuffer(), 'deleteFramebuffer');
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (ok) {
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) {
      drop(t);
      drop(f);
      return null;
    }
    return { t, f, w, h, type, internalFormat };
  }

  function makeMrtFlowTarget(w, h, rgbaIfmt, rgIfmt, type) {
    const t0 = allocTex(w, h, rgbaIfmt, gl.RGBA, type, gl.NEAREST);
    const t1 = allocTex(w, h, rgIfmt, gl.RG, type, gl.NEAREST);
    const f = keep(gl.createFramebuffer(), 'deleteFramebuffer');
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t0, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, t1, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (ok) {
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) {
      drop(t0);
      drop(t1);
      drop(f);
      return null;
    }
    return { t0: { t: t0, w, h }, t1: { t: t1, w, h }, f, w, h };
  }

  const freeTarget = x => {
    if (!x) return;
    if (x.t) drop(x.t);
    if (x.t0) drop(x.t0.t);
    if (x.t1) drop(x.t1.t);
    if (x.f) drop(x.f);
  };

  function cleanState() {
    for (const k of [gl.DEPTH_TEST, gl.BLEND, gl.SCISSOR_TEST, gl.CULL_FACE, gl.STENCIL_TEST]) gl.disable(k);
    gl.colorMask(true, true, true, true);
  }

  function pass(name, out, vals) {
    const { p, u } = progs[name];
    gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.f);
    gl.viewport(0, 0, out.w, out.h);
    gl.bindVertexArray(vao);
    let unit = 0;
    for (const [k, v] of Object.entries(vals)) {
      const q = u[k];
      if (!q) continue;
      if (q.type === gl.SAMPLER_2D) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, v.t);
        gl.uniform1i(q.at, unit++);
      } else if (q.type === gl.INT) gl.uniform1i(q.at, v);
      else if (q.type === gl.INT_VEC2) gl.uniform2iv(q.at, v);
      else if (q.type === gl.FLOAT) {
        if (typeof v === 'number') gl.uniform1f(q.at, v);
        else gl.uniform1fv(q.at, v);
      }
      else if (q.type === gl.FLOAT_VEC2) gl.uniform2fv(q.at, v);
      else if (q.type === gl.FLOAT_VEC3) gl.uniform3fv(q.at, v);
      else if (q.type === gl.FLOAT_MAT3) gl.uniformMatrix3fv(q.at, false, v);
      else gl.uniform4fv(q.at, v);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const px = x => [1 / x.w, 1 / x.h];

  function buildSim() {
    const hasF32 = !!gl.getExtension('EXT_color_buffer_float');
    const hasF16 = !!gl.getExtension('EXT_color_buffer_half_float');
    if (!hasF32) throw new Error('54 flow lenia: EXT_color_buffer_float required for mass-conserving RGBA32F state');

    const gw = M.GRID_W, gh = M.GRID_H;
    const statsW = 48, statsH = 27;

    // Require RGBA32F for persistent state + stats readback (RGBA16F loses ~3e-4 mass/step and cannot conserve mass),
    // while using linear-filterable RGBA16F (+ RG16F MRT) for transient growth & flow buffers.
    const s0 = makeTarget(gw, gh, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST);
    const s1 = makeTarget(gw, gh, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST);
    const w0 = makeTarget(gw, gh, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST);
    const w1 = makeTarget(gw, gh, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST);
    const stT = makeTarget(statsW, statsH, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST);
    if (!(s0 && s1 && w0 && w1 && stT)) {
      [s0, s1, w0, w1, stT].forEach(freeTarget);
      throw new Error(`54 flow lenia: simulation state framebuffers (${gw}x${gh}) incomplete`);
    }
    const sList = [s0, s1, w0, w1, stT];
    const chosenLabel = 'f32';

    const auxCandidates = [
      { rgba: gl.RGBA16F, rg: gl.RG16F, type: gl.HALF_FLOAT, linear: true },
      { rgba: gl.RGBA32F, rg: gl.RG32F, type: gl.FLOAT, linear: !!gl.getExtension('OES_texture_float_linear') },
    ];
    if (!hasF16 && !hasF32) auxCandidates.length = 0;

    let growT = null, flowMrt = null;
    for (const c of auxCandidates) {
      const gT = makeTarget(gw, gh, c.rgba, gl.RGBA, c.type, c.linear ? gl.LINEAR : gl.NEAREST, gl.REPEAT);
      const fM = makeMrtFlowTarget(gw, gh, c.rgba, c.rg, c.type);
      if (gT && fM) {
        growT = gT;
        flowMrt = fM;
        break;
      }
      freeTarget(gT);
      freeTarget(fM);
    }
    if (!growT || !flowMrt) {
      sList.forEach(freeTarget);
      throw new Error(`54 flow lenia: simulation flow framebuffers (${gw}x${gh}) incomplete`);
    }

    simPrecision = chosenLabel;
    const kTex = keep(gl.createTexture(), 'deleteTexture');
    const kern = M.buildKernelWeights(12, M.R_MAX);
    gl.bindTexture(gl.TEXTURE_2D, kTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, kern.size, kern.size, 0, gl.RED, gl.FLOAT, kern.weights);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);

    sim = {
      w: gw,
      h: gh,
      state: [sList[0], sList[1]],
      cur: 0,
      speciesCount: 3,
      stage: [sList[2], sList[3]],
      stageCur: 0,
      growth: growT,
      flow: flowMrt,
      stats: sList[4],
      statsBlock: [Math.round(gw / statsW), Math.round(gh / statsH)],
      statsBuf: new Float32Array(statsW * statsH * 4),
      kernel: { t: kTex, R: kern.R, loopR: kern.loopR, maxR: M.R_MAX },
    };
  }

  function ensureKernel(R) {
    if (!sim || Math.abs(R - sim.kernel.R) < 0.025) return;
    const kern = M.buildKernelWeights(R, M.R_MAX);
    gl.bindTexture(gl.TEXTURE_2D, sim.kernel.t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, kern.size, kern.size, gl.RED, gl.FLOAT, kern.weights);
    gl.bindTexture(gl.TEXTURE_2D, null);
    sim.kernel.R = kern.R;
    sim.kernel.loopR = kern.loopR;
  }

  function resize(w, h) {
    if (!gl || !(w > 0 && h > 0) || (T && W === w && H === h && T.scale === scale)) return;
    const rw = Math.max(8, Math.round(w * scale));
    const rh = Math.max(8, Math.round(h * scale));
    const made = [];
    const alloc = (tw, th) => {
      const x = makeTarget(tw, th, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR);
      if (!x) throw new Error(`54 flow lenia: display framebuffer ${tw}x${th} incomplete`);
      made.push(x);
      return x;
    };
    let next = null;
    try {
      const sc = alloc(rw, rh);
      const down = [], up = [];
      for (let i = 1; i <= 5; i++) {
        const dw = Math.max(2, rw >> i), dh = Math.max(2, rh >> i);
        down.push(alloc(dw, dh));
        if (i < 5) up.push(alloc(dw, dh));
      }
      next = { scale, scene: sc, down, up, all: made, isFloat: true };
    } catch (e) {
      made.forEach(freeTarget);
      throw e;
    }
    if (T) T.all.forEach(freeTarget);
    T = next;
    renderFloat = true;
    W = w;
    H = h;
  }

  function freeAll() {
    if (!gl) return;
    for (const [obj, del] of own) gl[del](obj);
    own = new Map();
    progs = null;
    vao = null;
    sim = null;
    T = null;
    massAt = -1;
    massCache = null;
  }

  const U = {
    rings: new Float32Array(MAX_RINGS * 4),
    ringPhases: new Float32Array(MAX_RINGS),
    gyres: new Float32Array(16),
    zeroRings: new Float32Array(MAX_RINGS * 4),
    zeroPhases: new Float32Array(MAX_RINGS),
    zeroGyres: new Float32Array(16),
  };

  function seedBank(bank, baseIdx, salt, speciesCount) {
    const key = M.SETTING_KEYS[baseIdx] || 'ecosystem';
    const cfg = M.SETTINGS[key];
    const data = M.buildSeedField(sim.w, sim.h, cfg.seed, st.seed, salt, speciesCount);
    for (const s of bank) {
      gl.bindTexture(gl.TEXTURE_2D, s.t);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sim.w, sim.h, gl.RGBA, gl.FLOAT, data);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    massAt = -1;
    return M.speciesTotals(data, 4).mean;
  }

  function runGrow(stateTarget, rule) {
    ensureKernel(rule.R);
    pass('grow', sim.growth, {
      uState: stateTarget,
      uKernel: sim.kernel,
      uLoopR: sim.kernel.loopR,
      uMaxR: sim.kernel.maxR,
      uMu: rule.mu,
      uSigma: rule.sigma,
      uCross: M.crossMatrix(rule.cross),
    });
  }

  function remapBank(bank, curIdx, fromCount, toCount) {
    if (fromCount === toCount) return curIdx;
    cleanState();
    const nextIdx = 1 - curIdx;
    pass('remap', bank[nextIdx], {
      uState: bank[curIdx],
      uFromCount: fromCount,
      uToCount: toCount,
      uPhase: M.rnd(st.seed, st.frames + 1, 73) * Math.PI * 2,
    });
    massAt = -1;
    return nextIdx;
  }

  function packRings(atTime, forDisplay = false) {
    U.rings.fill(0);
    U.ringPhases.fill(0);
    const live = st.rings.filter(rg => atTime - rg.at >= 0 && atTime - rg.at < M.BEAT.RING_LIFE);
    live.slice(-MAX_RINGS).forEach((rg, i) => {
      const prog = M.clamp01((atTime - rg.at) / M.BEAT.RING_LIFE);
      const rad = 0.035 + 0.42 * prog;
      const env = Math.sin(Math.PI * prog) * (1 - 0.30 * prog);
      const amp = forDisplay ? env * Math.min(1.6, rg.strength) : M.BEAT.RING_PUSH * rg.strength * env;
      U.rings.set([rg.x, rg.y, rad, amp], i * 4);
      U.ringPhases[i] = rg.phase;
    });
  }

  function stepBank(bank, curIdx, {
    rule, dt, currentVec = [0, 1, 0], rings = U.zeroRings, ringPhases = U.zeroPhases, gyres = U.zeroGyres, stroke = null,
  }) {
    const cur = bank[curIdx];
    const next = bank[1 - curIdx];
    cleanState();
    if (dt > 0) {
      runGrow(cur, rule);
      const stirR = stroke ? stroke.r * sim.h : 0;
      const brush = stroke ? [stroke.x0 * sim.w, stroke.y0 * sim.h, stroke.x1 * sim.w, stroke.y1 * sim.h] : [0, 0, 0, 0];
      const stirVel = stroke && dt > 0 ? [(brush[2] - brush[0]) / dt, (brush[3] - brush[1]) / dt] : [0, 0];
      pass('flow', sim.flow, {
        uState: cur,
        uGrowth: sim.growth,
        uCurrent: currentVec,
        uRing: rings,
        uRingPhase: ringPhases,
        uGyre: gyres,
        uBrush: brush,
        uStirR: stirR,
        uStirVel: stirVel,
      });
    }
    pass('move', next, {
      uState: cur,
      uFlow01: sim.flow.t0,
      uFlow2: sim.flow.t1,
      uDD: M.DD,
      uDt: dt,
      uSpread: rule.s,
      uTrail: dt > 0 ? 0.92 : 1.0,
    });
    st.steps++;
    massAt = -1;
    return 1 - curIdx;
  }

  function init(g, { width, height, seed = 1, renderScale = 0.75, setting = 'ecosystem', warmSteps: ws = M.WARM_DEFAULT } = {}) {
    if (gl) dispose();
    gl = g;
    st = fresh();
    st.seed = Math.max(1, Math.round(+seed) || 1);
    const idx = M.SETTING_KEYS.indexOf(setting);
    st.baseIdx = idx >= 0 ? idx : 0;
    scale = M.clamp(+renderScale || 0.75, 0.25, 1);
    warmSteps = Number.isFinite(+ws) ? M.clamp(Math.round(+ws), 0, 300) : M.WARM_DEFAULT;
    st.initWarmLeft = warmSteps;
    try {
      progs = {
        grow: compile(GROW_FS, 'grow'),
        flow: compile(FLOW_FS, 'flow'),
        move: compile(MOVE_FS, 'move'),
        remap: compile(REMAP_FS, 'remap'),
        stats: compile(STATS_FS, 'stats'),
        draw: compile(DRAW_FS, 'draw'),
        down: compile(DOWN_FS, 'down'),
        up: compile(UP_FS, 'up'),
        final: compile(FINAL_FS, 'final'),
      };
      vao = keep(gl.createVertexArray(), 'deleteVertexArray');
      cleanState();
      buildSim();
      resize(width, height);
    } catch (e) {
      freeAll();
      gl = null;
      W = H = 0;
      throw e;
    }
  }

  function dispose() {
    freeAll();
    gl = null;
    W = H = 0;
  }

  function reset() {
    const keepState = { seed: st.seed, baseIdx: st.baseIdx, triggerLog: st.triggerLog };
    st = { ...fresh(), ...keepState, initWarmLeft: warmSteps };
    massAt = -1;
  }

  function queueSlide(nextBaseIdx) {
    st.reseedSalt++;
    st.reseeds++;
    if (!st.seeded || st.initWarmLeft > 0) {
      st.baseIdx = nextBaseIdx;
      st.driftPos = 0;
      st.seeded = false;
      st.initWarmLeft = warmSteps;
      st.stageJob = null;
      return;
    }
    st.stageJob = {
      baseIdx: nextBaseIdx,
      salt: st.reseedSalt,
      seeded: false,
      speciesCount: 3,
      initialMass: 0,
      left: warmSteps,
    };
  }

  function launchRing(origin, strength) {
    if (!(strength > 0.01)) return;
    st.rings.push({ x: origin.x, y: origin.y, phase: origin.phase, at: st.time, strength });
    if (st.rings.length > 6) st.rings.shift();
  }

  function press(slot, holdMs = 0, now = performance.now()) {
    st.triggerLog.push({ t: now, slot: `trigger${slot}`, holdMs });
    if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot === 1) {
      st.ringPushes++;
      const orig = M.barRingOrigin(st.seed + 4099, st.ringPushes);
      launchRing(orig, 1.45);
      return true;
    }
    if (slot === 2) {
      const curBase = st.stageJob ? st.stageJob.baseIdx : st.baseIdx;
      queueSlide((curBase + 1) % M.SETTING_KEYS.length);
      return true;
    }
    if (slot === 3) {
      st.gyrePushes++;
      st.gyreAt = st.time;
      return true;
    }
    if (slot === 4) {
      const curBase = st.stageJob ? st.stageJob.baseIdx : st.baseIdx;
      queueSlide(curBase);
      return true;
    }
    return false;
  }

  function gesture(name, ev) {
    if (name !== 'stir' || !ev) return false;
    const id = ev.id ?? 0;
    const x = M.clamp01(ev.x);
    const y = 1 - M.clamp01(ev.y);
    const r = Number.isFinite(ev.r) && ev.r > 0 ? M.clamp(ev.r * 0.07, 0.025, 0.18) : 0.065;
    if (ev.phase === 'start') {
      st.strokes.set(id, { x, y, r, travel: 0 });
    } else if (ev.phase === 'move') {
      const prev = st.strokes.get(id);
      if (prev) {
        prev.travel += Math.hypot(x - prev.x, y - prev.y);
        st.pendingStroke = { x0: prev.x, y0: prev.y, x1: x, y1: y, r };
        prev.x = x;
        prev.y = y;
      }
    } else if (ev.phase === 'end') {
      const prev = st.strokes.get(id);
      if (prev && prev.travel + Math.hypot(x - prev.x, y - prev.y) < 0.012) {
        st.ringPushes++;
        launchRing({ x, y, phase: M.rnd(st.seed, st.frames + 1, 91) * 6.283 }, 1.35);
      }
      st.strokes.delete(id);
    }
    return true;
  }

  function readMassGpu() {
    if (!gl || !sim) return null;
    if (massAt === st.frames && massCache) return massCache;
    cleanState();
    pass('stats', sim.stats, { uState: sim.state[sim.cur], uBlock: sim.statsBlock });
    gl.bindFramebuffer(gl.FRAMEBUFFER, sim.stats.f);
    gl.readPixels(0, 0, sim.stats.w, sim.stats.h, gl.RGBA, gl.FLOAT, sim.statsBuf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.useProgram(null);
    const s = M.speciesTotals(sim.statsBuf, 4);
    let maxVal = 0;
    for (let i = 3; i < sim.statsBuf.length; i += 4) if (sim.statsBuf[i] > maxVal) maxVal = sim.statsBuf[i];
    const blocks = sim.stats.w * sim.stats.h;
    const cells = sim.w * sim.h;
    const meanSpecies = s.sums.map(v => (blocks > 0 ? v / blocks : 0));
    const mean = meanSpecies[0] + meanSpecies[1] + meanSpecies[2];
    const initialMean = st.initialMass > 0 ? st.initialMass : mean;
    const drift = initialMean > 0 ? Math.abs(mean - initialMean) / initialMean : 0;
    const otherSpecies = meanSpecies[1] + meanSpecies[2];
    massCache = { mean, initialMean, drift, otherSpecies, total: mean * cells, species: meanSpecies, max: maxVal, nan: s.nan };
    massAt = st.frames;
    return massCache;
  }

  function frame({ target: tgt = null, t, beats, bpb = 4, bpm = 120, controls: ctl = {}, beatWeight, energy, kicks = [] } = {}) {
    if (!gl) return;
    const fw = tgt ? tgt.width : gl.drawingBufferWidth || W;
    const fh = tgt ? tgt.height : gl.drawingBufferHeight || H;
    resize(fw, fh);
    cleanState();

    const now = Number.isFinite(t) ? t : 0;
    const realDt = st.lastT === null ? M.STEP : M.clamp(now - st.lastT, 0, 0.1);
    st.lastT = now;

    const b = Number.isFinite(beats) ? beats : 0;
    const cc = (st.cc = cameraClock(st.cc, b, realDt, { pull: PULL, tempo: bpm / 60 }));
    if (cc.jump) {
      st.jumps++;
      st.rings = [];
    }

    const B = M.beatEffective(ctl.beatGain);
    const w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    const eKick = M.clamp01((energy && energy.kick) || 0);
    const eLevel = M.clamp01((energy && energy.level) || 0);

    const sp = M.speciesState(ctl.species, st.seeded && sim ? sim.speciesCount : null);
    const dRate = M.driftRate(ctl.drift);
    const curP = M.currentParams(ctl.current);
    const glass = M.glassOf(ctl.glass);
    const deep = M.deepOf(ctl.deep);
    const exposure = Number.isFinite(ctl.intensity) ? ctl.intensity : 1;

    if (!st.seeded) {
      st.initialMass = seedBank(sim.state, st.baseIdx, st.reseedSalt, sp.count);
      sim.cur = 0;
      sim.speciesCount = sp.count;
      st.seeded = true;
      if (st.initWarmLeft === 0) runGrow(sim.state[sim.cur], M.ruleAt(st.baseIdx, st.driftPos, sp));
    }
    if (sim.speciesCount !== sp.count) {
      sim.cur = remapBank(sim.state, sim.cur, sim.speciesCount, sp.count);
      sim.speciesCount = sp.count;
    }

    // Advance rule drift strictly by continuous camera-clock bars passed; turning drift to 0 holds the current position.
    const barsPassed = Math.max(0, cc.dC) / bpb;
    if (dRate > 0) st.driftPos = (st.driftPos + barsPassed * dRate) % M.SETTING_KEYS.length;

    const rule = M.ruleAt(st.baseIdx, st.driftPos, sp);
    const barIdx = Math.floor(cc.cb / bpb);
    const barOrig = M.barRingOrigin(st.seed, barIdx);

    for (const age of kicks) {
      const kAge = Number.isFinite(age) ? M.clamp(age, 0, 0.25) : 0;
      st.kickN++;
      if (st.initWarmLeft === 0 && B.eff * w > 0.01) {
        launchRing(barOrig, B.eff * w);
        if (kAge > 0 && st.rings.length) st.rings[st.rings.length - 1].at -= kAge;
      }
    }
    if (w < 0.98 && eKick > 0.45 && !st.eHigh) {
      st.energyN++;
      if (st.initWarmLeft === 0 && B.eff * (1 - w) > 0.01) launchRing(barOrig, B.eff * (1 - w));
    }
    st.eHigh = eKick > 0.45 || (st.eHigh && eKick > 0.25);

    // Progressive initial biological pre-warm (INIT_WARM_BATCH steps/frame while output is black, zero 380 ms GPU stall).
    let justWarmed = false;
    if (st.initWarmLeft > 0) {
      const warmRule = M.ruleAt(st.baseIdx, 0, sp);
      const n = Math.min(INIT_WARM_BATCH, st.initWarmLeft);
      for (let i = 0; i < n; i++) {
        sim.cur = stepBank(sim.state, sim.cur, { rule: warmRule, dt: warmRule.dt });
      }
      st.initWarmLeft -= n;
      if (st.initWarmLeft > 0) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, tgt ? tgt.fbo : null);
        gl.viewport(0, 0, fw, fh);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.bindVertexArray(null);
        gl.useProgram(null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        st.frames++;
        st.view = {
          beats: b,
          lookBeats: cc.cb,
          setting: rule.activeKey,
          sheetId: rule.sheetId,
          grid: [sim.w, sim.h],
          simPrecision,
          render: [T.scene.w, T.scene.h],
          canvas: [fw, fh],
          floatTargets: simPrecision !== '' && renderFloat,
          ready: false,
          warming: true,
        };
        st.metrics = {
          w,
          beat: { g: B.g, eff: B.eff, rings: 0 },
          speciesCount: sp.count,
          diversity: Math.round(sp.diversity * 1000) / 1000,
          ember: Math.round(sp.ember * 1000) / 1000,
          driftRate: Math.round(dRate * 10000) / 10000,
          current: Math.round(curP.driftFlow * 1000) / 1000,
          dt: Math.round(rule.dt * 10000) / 10000,
          glass: Math.round(glass * 1000) / 1000,
          deep: Math.round(deep * 1000) / 1000,
          R: Math.round(rule.R * 100) / 100,
          cross: Math.round(rule.cross * 1000) / 1000,
          gyreGather: 0,
          gyreBurst: 0,
          gyrePeak: Math.round(st.gyrePeak * 1000) / 1000,
          burstPeak: Math.round(st.burstPeak * 1000) / 1000,
          kicks: st.kickN,
          kicksFromEnergy: st.energyN,
          steps: n,
          totalSteps: st.steps,
          jumps: st.jumps,
          ringPushes: st.ringPushes,
          gyrePushes: st.gyrePushes,
          reseeds: st.reseeds,
        };
        return;
      }
      runGrow(sim.state[sim.cur], rule);
      st.acc = 0;
      justWarmed = true;
    }

    // Background stage warm-up on reseed (V) or nextSetting (X): keeps the live slide swimming at 60 fps until ready.
    if (st.stageJob) {
      const job = st.stageJob;
      if (!job.seeded) {
        job.initialMass = seedBank(sim.stage, job.baseIdx, job.salt, sp.count);
        sim.stageCur = 0;
        job.speciesCount = sp.count;
        job.seeded = true;
      }
      if (job.speciesCount !== sp.count) {
        sim.stageCur = remapBank(sim.stage, sim.stageCur, job.speciesCount, sp.count);
        job.speciesCount = sp.count;
      }
      const stageRule = M.ruleAt(job.baseIdx, 0, sp);
      const n = Math.min(STAGE_WARM_BATCH, job.left);
      for (let i = 0; i < n; i++) {
        sim.stageCur = stepBank(sim.stage, sim.stageCur, { rule: stageRule, dt: stageRule.dt });
      }
      job.left -= n;
      if (job.left <= 0) {
        [sim.state, sim.stage] = [sim.stage, sim.state];
        [sim.cur, sim.stageCur] = [sim.stageCur, sim.cur];
        sim.speciesCount = job.speciesCount;
        st.initialMass = job.initialMass;
        st.baseIdx = job.baseIdx;
        st.driftPos = 0;
        st.rings = [];
        st.stageJob = null;
        massAt = -1;
        runGrow(sim.state[sim.cur], M.ruleAt(st.baseIdx, 0, sp));
      }
    }

    const activeRule = M.ruleAt(st.baseIdx, st.driftPos, sp);

    // Bar-turning ambient current: turns 90 deg per bar on the continuous clock; follows audio level in no-beat mode.
    const turnAng = (cc.cb / bpb) * (Math.PI * 0.5);
    const curAmp = curP.driftFlow * (w + (1 - w) * (0.65 + 0.7 * eLevel));
    const currentVec = [curAmp, Math.cos(turnAng), Math.sin(turnAng)];

    // 16-bar regional drop gyres: scale by beat gain * beat weight w so no-beat mode drifts and divides without gyres.
    const manualAge = st.time - st.gyreAt;
    const gyre = M.sectionGyres(cc.cb, st.seed, bpb, manualAge);
    const gyreBeatScale = manualAge >= 0 && manualAge < 4.5 ? 1 : Math.min(1.5, B.eff) * w;
    const gyreNow = Math.max(gyre.gather, gyre.burst) * gyreBeatScale;
    if (gyreNow > st.gyrePeak) st.gyrePeak = gyreNow;
    if (gyre.burst * gyreBeatScale > st.burstPeak) st.burstPeak = gyre.burst * gyreBeatScale;
    U.gyres.fill(0);
    if (gyre.active && gyreBeatScale > 0.01) {
      gyre.centres.forEach((c, i) => {
        const spin = c.sign * gyreBeatScale * (1.35 * gyre.gather + 2.45 * gyre.burst);
        const pull = gyreBeatScale * (-0.95 * gyre.gather + 1.85 * gyre.burst);
        U.gyres.set([c.x, c.y, spin, pull], i * 4);
      });
    }

    const dtSim = M.clamp(activeRule.dt * curP.dtScale * (1 + 0.22 * M.clamp01((M.val(ctl.drift) - 0.5) * 2)), 0.05, 0.46);

    if (!justWarmed) st.acc += realDt;
    let stepped = 0;
    while (st.acc >= M.STEP * 0.999 && stepped < 3) {
      st.time += M.STEP;
      packRings(st.time, false);
      sim.cur = stepBank(sim.state, sim.cur, {
        rule: activeRule,
        dt: dtSim,
        currentVec,
        rings: U.rings,
        ringPhases: U.ringPhases,
        gyres: U.gyres,
        stroke: stepped === 0 ? st.pendingStroke : null,
      });
      if (stepped === 0) st.pendingStroke = null;
      st.acc -= M.STEP;
      stepped++;
    }
    if (stepped === 3) st.acc = 0;
    // If background stage warm-up swapped or stepped == 0, ensure uGrowth reflects current sim.state before DRAW_FS.
    if (stepped === 0 || st.stageJob) runGrow(sim.state[sim.cur], activeRule);
    st.rings = st.rings.filter(rg => st.time - rg.at < M.BEAT.RING_LIFE);

    // Pack rings at display time for the subtle glass-normal ripple
    packRings(st.time, true);

    // Side dark-field condenser angle precesses gently (+/-0.38 rad over 4 bars) around upper-left (2.35 rad).
    const lightAng = 2.35 + 0.38 * Math.sin((2 * Math.PI * cc.cb) / (4 * bpb));

    pass('draw', T.scene, {
      uState: sim.state[sim.cur],
      uGrowth: sim.growth,
      uDiversity: sp.diversity,
      uEmber: sp.ember,
      uGlass: glass,
      uDeep: deep,
      uLightAng: lightAng,
      uTime: st.time,
      uRing: U.rings,
    });

    let src = T.scene;
    T.down.forEach((d, i) => {
      pass('down', d, { uT: src, uPx: px(src), uKnee: i === 0 ? 0.36 : 0.0 });
      src = d;
    });
    for (let i = 3; i >= 0; i--) {
      pass('up', T.up[i], { uT: src, uAdd: T.down[i], uPx: px(src) });
      src = T.up[i];
    }

    pass('final', { f: tgt ? tgt.fbo : null, w: fw, h: fh }, {
      uT: T.scene,
      uBloom: src,
      uBloomAmt: 0.14 * (0.45 + 0.55 * glass),
      uExposure: exposure,
      uOpacity: Number.isFinite(ctl.opacity) ? ctl.opacity : 1,
      uFrame: st.frames % 1024,
    });

    for (let i = 4; i >= 0; i--) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.bindVertexArray(null);
    gl.useProgram(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    st.frames++;
    st.view = {
      beats: b,
      lookBeats: cc.cb,
      setting: activeRule.activeKey,
      sheetId: activeRule.sheetId,
      grid: [sim.w, sim.h],
      simPrecision,
      render: [T.scene.w, T.scene.h],
      canvas: [fw, fh],
      floatTargets: simPrecision !== '' && renderFloat,
      ready: true,
      warming: !!st.stageJob,
    };
    st.metrics = {
      w,
      beat: { g: B.g, eff: B.eff, rings: st.rings.length },
      speciesCount: sp.count,
      diversity: Math.round(sp.diversity * 1000) / 1000,
      ember: Math.round(sp.ember * 1000) / 1000,
      driftRate: Math.round(dRate * 10000) / 10000,
      current: Math.round(curP.driftFlow * 1000) / 1000,
      dt: Math.round(dtSim * 10000) / 10000,
      glass: Math.round(glass * 1000) / 1000,
      deep: Math.round(deep * 1000) / 1000,
      R: Math.round(activeRule.R * 100) / 100,
      cross: Math.round(activeRule.cross * 1000) / 1000,
      gyreGather: Math.round(gyre.gather * gyreBeatScale * 1000) / 1000,
      gyreBurst: Math.round(gyre.burst * gyreBeatScale * 1000) / 1000,
      gyrePeak: Math.round(st.gyrePeak * 1000) / 1000,
      burstPeak: Math.round(st.burstPeak * 1000) / 1000,
      kicks: st.kickN,
      kicksFromEnergy: st.energyN,
      steps: stepped,
      totalSteps: st.steps,
      jumps: st.jumps,
      ringPushes: st.ringPushes,
      gyrePushes: st.gyrePushes,
      reseeds: st.reseeds,
    };
  }

  return {
    id: '54-flow-lenia',
    title: '54 · Flow Lenia',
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
        if (gl && W && H) resize(W, H);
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
      get live() { return own.size; },
      get mass() { return readMassGpu(); },
      gesture: (name, ev) => gesture(name, ev),
    },
  };
}

const RANGES = [
  ['species', 'species (1 … 3 + symbiosis)'],
  ['drift', 'rule restlessness'],
  ['current', 'current'],
  ['glass', 'glass rim and glint'],
  ['deep', 'deep water specks'],
  ['intensity', 'intensity'],
];

export const MACROS = RANGES.map(([name, label], i) => ({
  slot: `macro${i + 1}`, name, label, default: 0.5, quantise: 'none',
}));

export const TRIGGERS = [
  ['ring', 'current ring', 'Z'],
  ['nextSetting', 'next setting', 'X'],
  ['gyre', 'regional gyres', 'C'],
  ['reseed', 'reseed slide', 'V'],
].map(([name, label, key], i) => ({
  slot: `trigger${i + 1}`, name, label, key, mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0,
}));

export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  ...RANGES.map(([name, label]) => ({ name, label, kind: 'range', default: 0.5 })),
  ...TRIGGERS.map(t => ({ name: t.name, label: t.label, kind: 'action' })),
];

export const GESTURES = [{ name: 'stir', label: 'stir' }];
export const intensityOf = M.intensityOf;

export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.75, min: 0.25, max: 1 },
  { name: 'setting', type: 'text', values: M.SETTING_KEYS, default: 'ecosystem' },
  { name: 'warmSteps', type: 'long', default: M.WARM_DEFAULT, min: 0, max: 300 },
];

export default {
  ...createScene(),
  inputs: [
    ...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })),
    ...DETAIL,
  ],
  pin: ['seed'],
  outputs: [],
  macros: MACROS,
  triggers: TRIGGERS,
  gestures: GESTURES,
  perf: { soloScale: 1, blendScale: 1 },
};

export const HOST = {
  title: '54 · Flow Lenia',
  hudName: '54 flow lenia',
  surface: 'glass plankton',
  theme: {
    text: '#e8f3fa', h3: '#7fd4ff', label: '#9fb8cc', border: '#17314a',
    button: '#071019', on: '#143757', onBorder: '#7fd4ff', link: '#2fd6a0',
  },
  drop: [16, 0],
  lanes: ['kick'],
  knobs: { species: 2, drift: 3, current: 4 },
  macroAliases: RANGES.map(r => r[0]),
  detail: [
    ['renderScale', 0.25, 1, 0.75, 'real'],
    ['setting', 'ecosystem', M.SETTING_KEYS],
    ['warmSteps', 0, 300, M.WARM_DEFAULT],
  ],
  hud: (m, v) => ` · #${(v && v.sheetId) || 21} ${(v && v.setting) || 'ecosystem'} · ${m && m.speciesCount ? m.speciesCount : 3} sp · beat ${(m && Number.isFinite(m.w) ? m.w : 1).toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get flowLenia() {
      return {
        ...S.metrics,
        ...S.view,
        frames: S.frames,
        live: S.live,
        knobs: { beat: params.beatKnob, species: params.speciesKnob, drift: params.driftKnob, current: params.currentKnob },
        controls: state.ctlNow,
      };
    },
    get flowLeniaMass() { return S.mass; },
    flowLeniaGesture: (name, ev) => S.gesture(name, ev),
  }),
};
