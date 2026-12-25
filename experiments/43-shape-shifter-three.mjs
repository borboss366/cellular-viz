// 43 · Shape Shifter Three: 25's morphing shapes built again with three.js, with textures. A #85 module (init / resize /
// frame / press / release / dispose / reset, qa), hosted by scene-host.js: scene.html?s=43-shape-shifter-three. Its
// adapter is the HOST export at the end. three.js r187 (npm three@0.187.0), vendored flat in experiments/vendor/ (see 42-cake-three.mjs).
// The look:
//   reference  a museum piece on a turntable in a dark studio: a glazed pot, a knitted doughnut, a marble trefoil, that
//              melt into each other. 25 ray-marches the same shapes with one plain glaze
//   palette    porcelain #efe4d2 on deep blue #1d4e6b with gold #f0a63a, in a dark blue room #12222e; the colour knob walks on
//              to coral, jade and violet
//   light      a warm key from above left with soft shadows, a blue rim from behind, soft boxes in the reflections; what
//              is bright is the gold, the lava's cracks and the rim
//   motion     within a beat: ripples and a jelly wobble; across two bars: one shape melts into the next and lands on
//              the beat; across eight bars: the texture dissolves into another, the camera circles and flies through a hole
//   kick       ripples run over the surface and the shape squashes; the rim light flares. No beat: the music's own
//              kicks do it, the shapes still change on the clock
// Drawing: real meshes, not a ray-march. One vertex buffer holds a sheet for the body, one for the inside of a cup, three
// tubes for the handles and the small parts. The vertex shader puts each vertex on its own part (a ray to the body, a
// circle round the handle's core) and then walks it along the gradient of the whole distance field, so the parts meet in
// one smooth skin whatever the number of holes; a fragment that is not on the skin (a triangle across a gap) is
// dropped, and the normal is the field's own, so no seam shows. three does the rest: a physical material, a soft
// shadow map, a generated studio for the reflections, a half-float 4x multisampled target at the render scale.
// The textures are generated once, on the GPU, into one array of tiles (nothing downloaded): height, its slope, and a
// mask each; they are laid on from three sides (triplanar) in the shape's own space, as if carved from one block.
// Colour: linear sRGB inside, output SRGBColorSpace with ACESFilmicToneMapping, in the final pass only, then ±0.5/255 dither.
import {
  WebGLRenderer, WebGLRenderTarget, WebGLArrayRenderTarget, Scene, PerspectiveCamera, OrthographicCamera, Mesh, Points,
  BufferGeometry, Float32BufferAttribute, PlaneGeometry, InstancedBufferGeometry, InstancedBufferAttribute, BoxGeometry, SphereGeometry,
  MeshPhysicalMaterial, MeshDepthMaterial, MeshBasicMaterial, ShaderMaterial, DirectionalLight, HemisphereLight, PMREMGenerator,
  Color, Vector2, Vector3, Vector4, ACESFilmicToneMapping, NoToneMapping, SRGBColorSpace, NoColorSpace, PCFShadowMap, RGBADepthPacking, HalfFloatType,
  UnsignedByteType, AdditiveBlending, FrontSide, DoubleSide, BackSide, RGBAFormat, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, REVISION,
} from './vendor/three.module.js';
import * as M from './43-shape-shifter-three-math.mjs';

export { M };
export const THREE_REVISION = '187';
const TILE = 512, N_DUST = 260;

// ---------------------------------------------------------------- the shape in the shader (25's field, line for line)
const SDF = `
uniform float uB[15];      // ra rb h taper dimple cav spout knob box spike capR capY barL barR lift
uniform vec4 uHc[3], uHu[3], uHv[3], uHn[3], uHx[3];   // (c, R) (u, r) (v, a) (n, p) (w, Rk, -, -)
uniform vec4 uRing[4];     // centre, age in beats (< 0 = off)
uniform float uRingK[4];
uniform vec2 uWave;        // depth of the ripples, breath
uniform vec4 uSq;          // squash: 1/sx, 1/sy, 1/sz, min scale
uniform vec3 uCenter;
uniform int uZero;         // 0: a loop that starts at it is not unrolled, so the field is compiled once in it, not once a tap (the start-up stall)
const float THICK = ${M.THICK.toFixed(2)}, SPR = ${M.SPR.toFixed(2)};
#ifndef PI
#define PI 3.14159265359
#endif
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return b + (a - b) * h - k * h * (1.0 - h); }
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float capA(float A, float th, float d) { return A + (min(A, 0.4 * th) - A) * (1.0 - smoothstep(th + 0.03, th + 0.15, d)); }
float segD(vec3 p, vec3 a, vec3 b) { vec3 pa = p - a, ba = b - a; float bb = dot(ba, ba); float h = bb > 1e-12 ? clamp(dot(pa, ba) / bb, 0.0, 1.0) : 0.0; return length(pa - ba * h); }
float bodyF(vec3 p) {
  float sc = 1.0 + uB[3] * clamp(p.y, -1.0, 1.0);
  vec2 d = vec2(length(p.xz / sc) - uB[0], abs(p.y) - uB[2]);
  float b = (min(max(d.x, d.y), 0.0) + length(max(d, 0.0)) - uB[1]) * min(1.0, sc);
  if (uB[8] > 0.001) { vec3 qb = abs(p) - vec3(uB[0], uB[2], uB[0]); float bx = length(max(qb, 0.0)) + min(max(qb.x, max(qb.y, qb.z)), 0.0) - uB[1]; b = b + (bx - b) * uB[8]; }
  if (uB[4] > 0.001) { float dd = length(p - vec3(0.0, uB[2] + uB[1] + 0.1, 0.0)) - 0.2; b = b + (smax(b, -dd, 0.08) - b) * uB[4]; }
  if (uB[10] > 0.001) {
    vec3 r = vec3(uB[10], uB[10] * 0.45, uB[10]), q = p - vec3(0.0, uB[11], 0.0);
    float k0 = length(q / r), k1 = length(q / (r * r));
    b = smin(b, k0 * (k0 - 1.0) / max(k1, 1e-6), 0.06);
  }
  if (uB[12] > 0.001) b = smin(b, segD(p, vec3(-uB[12], 0.0, 0.0), vec3(uB[12], 0.0, 0.0)) - uB[13], 0.04);
  if (uB[9] > 0.0001) b -= uB[9] * sin(6.0 * p.x) * sin(6.0 * p.y + 1.0) * sin(6.0 * p.z + 2.0);
  return b;
}
float handleD(int i, vec3 p, out float tubeD, out float rl) {
  vec4 C = uHc[i], U = uHu[i], V = uHv[i], N = uHn[i], X = uHx[i];
  tubeD = 1e3; rl = 0.0;
  if (V.w <= 0.001) return 1e3;
  vec3 q = p - C.xyz;
  // far from the handle its distance is bounded below by lq - ext: skip the atan and the tube
  float ext = C.w + X.y + U.w * V.w, lq = length(q);
  if (lq > ext + 0.2) return lq - ext;
  float a1 = dot(q, U.xyz), a2 = dot(q, V.xyz), a3 = dot(q, N.xyz);
  float al = atan(a2, a1), pin = 1.0 - N.w * exp(-(al * al) / 0.16), rho = length(vec2(a1, a2));
  float d, cutter;
  if (X.y <= 0.0) {
    rl = U.w * V.w * pin; tubeD = length(vec2(rho - C.w, a3)); d = tubeD - rl;
    cutter = max(abs(a2) - X.x, -a1);
  } else {
    float r0 = U.w * V.w * pin, r1 = U.w * V.w, b0 = 1.5 * (al - PI), cb = cos(b0), sb = sin(b0);
    float t0 = length(vec2(rho - (C.w + X.y * cb), a3 - X.y * sb)), t1 = length(vec2(rho - (C.w - X.y * cb), a3 + X.y * sb));
    if (t0 - r0 < t1 - r1) { tubeD = t0; rl = r0; d = 0.8 * (t0 - r0); } else { tubeD = t1; rl = r1; d = 0.8 * (t1 - r1); }
    cutter = max(max(abs(a2) - X.x, -a1), -a3);
  }
  if (X.x > 0.0) d = smax(d, -cutter, min(0.03, X.x));
  return d;
}
float waves(vec3 p) {
  float w = 0.0;
  for (int i = 0; i < 4; i++) { vec4 r = uRing[i]; if (r.w < 0.0) continue; float d = length(p - r.xyz) - 0.9 * r.w; w += exp(-(d * d) / 0.0144) * exp(-r.w / 0.8) * uRingK[i]; }
  return clamp(w + 0.5 * uWave.y, -1.0, 1.0);
}
float sdf(vec3 p0) {
  vec3 p = uCenter + (p0 - uCenter) * uSq.xyz;
  float b = bodyF(p), R0 = uB[0] + uB[1], spR = SPR * clamp(R0 / 0.3, 0.0, 1.0);
  float spD = segD(p, vec3(-R0 * 0.4, 0.0, 0.0), vec3(-R0 * 0.4 + (-R0 - 0.30 + R0 * 0.4) * uB[6], 0.32 * uB[6], 0.0));
  b = smin(b, spD - spR, 0.06);
  float kR = 0.07 * (0.3 + 0.7 * uB[7]), knD = length(p - vec3(0.0, (uB[2] + uB[1] + 0.04) * uB[7], 0.0));
  b = smin(b, knD - kR, 0.04);
  float A = uWave.x, hAll = 1e3;
  for (int i = 0; i < 3; i++) { float td, rl; float dh = handleD(i, p, td, rl); hAll = min(hAll, dh); if (td < 1e2) A = capA(A, rl, td); }
  float base = smin(b, hAll, 0.04);
  if (uB[5] > 0.001) { float dIn = bodyF(p - vec3(0.0, uB[14], 0.0)) + THICK; base = smax(base, -dIn, 0.03); A = capA(A, THICK, abs(dIn)); }
  // far from the surface the ripples cannot matter
  if (abs(base) > uWave.x + 0.15) return base * uSq.w;
  A = capA(A, spR, spD); A = capA(A, kR, knD);
  if (uB[12] > 0.001) A = capA(A, uB[13], segD(p, vec3(-uB[12], 0.0, 0.0), vec3(uB[12], 0.0, 0.0)));
  A = capA(A, uB[0] + uB[1], length(p.xz));
  float w = A > 0.0 ? waves(p) : 0.0;
  return (base - A * w) * uSq.w;
}
// value and gradient from four taps
vec4 field(vec3 p, float e) {
  vec4 g = vec4(0.0);
  for (int i = uZero; i < 4; i++) {
    vec3 k = i == 0 ? vec3(1.0, -1.0, -1.0) : i == 1 ? vec3(-1.0, -1.0, 1.0) : i == 2 ? vec3(-1.0, 1.0, -1.0) : vec3(1.0);
    float a = sdf(p + k * e); g += vec4(k * a, a);
  }
  return g * vec4(vec3(1.0 / (4.0 * e)), 0.25);
}`;
const VERT = `
attribute vec4 aP;   // u, v (0..1), part, handle
varying vec3 vP;
varying float vBad;
vec3 ballDir(vec2 uv) { float a = 2.0 * PI * uv.x, t = PI * uv.y; return vec3(sin(t) * cos(a), -cos(t), sin(t) * sin(a)); }
// a rod with round ends: a quarter of the rows on each end, half along it
vec3 capsule(vec3 a, vec3 b, float r, vec2 uv) {
  vec3 w = b - a; float l = length(w); w = l > 1e-5 ? w / l : vec3(0.0, 1.0, 0.0);
  vec3 s = normalize(abs(w.y) < 0.9 ? cross(w, vec3(0.0, 1.0, 0.0)) : cross(w, vec3(1.0, 0.0, 0.0))), q = cross(w, s);
  float ph = 2.0 * PI * uv.x, t = PI * (uv.y < 0.25 ? 2.0 * uv.y : uv.y > 0.75 ? 2.0 * uv.y - 1.0 : 0.5);
  return mix(a, b, clamp(uv.y * 2.0 - 0.5, 0.0, 1.0)) + r * (sin(t) * (cos(ph) * s + sin(ph) * q) - cos(t) * w);
}
vec3 placeVertex(out float bad) {
  int part = int(aP.z + 0.5), i = int(aP.w + 0.5);
  vec3 d = ballDir(aP.xy), p = vec3(0.0);
  bad = 0.0;
  if (part == 0) {          // the body: a ray inward to its axis
    vec3 c = vec3(0.0, uB[2] * clamp(d.y * 1.8, -1.0, 1.0), 0.0);
    float s = 1.7;
    for (int k = 0; k < 22; k++) { float f = bodyF(c + d * s); if (abs(f) < 0.001) break; s = max(0.0, s - 0.85 * f); }
    p = c + d * s;
    if (uB[5] > 0.02 && bodyF(p - vec3(0.0, uB[14], 0.0)) + THICK < -0.03) bad = 1.0;   // over a cup's hollow: the other sheet's
  } else if (part == 1) {   // the inside of a cup: a ray outward from the hollow
    if (uB[5] < 0.02) { bad = 1.0; return vec3(0.0); }
    vec3 c = vec3(0.0, uB[14], 0.0);
    float s = 0.0;
    for (int k = 0; k < 22; k++) { float f = -(bodyF(c + d * s - vec3(0.0, uB[14], 0.0)) + THICK); if (f < 0.001) break; s += 0.85 * f; }
    p = c + d * s;
    float top = uB[2] + uB[1], over = p.y - top;   // past the brim: fold outward over the rim, so it closes with the body's sheet
    if (over > 0.0) { p.y = top; float r = max(length(p.xz), 1e-3); p.xz *= 1.0 + THICK * min(over / 0.25, 1.0) / r; if (d.y > 0.96) bad = 1.0; }
  } else if (part == 2) {   // a handle: a circle round its core
    vec4 C = uHc[i], U = uHu[i], V = uHv[i], N = uHn[i], X = uHx[i];
    if (V.w <= 0.001) { bad = 1.0; return vec3(0.0); }
    bool knot = X.y > 0.0;
    float A = (aP.x - (knot ? 0.25 : 0.5)) * 2.0 * PI * (knot ? 2.0 : 1.0), b = 2.0 * PI * aP.y;   // the first turn is the one with the neck
    float pin = abs(A) < PI ? 1.0 - N.w * exp(-(A * A) / 0.16) : 1.0, r = U.w * V.w * pin, b0 = 1.5 * (A - PI);
    float rho = C.w + (knot ? X.y * cos(b0) : 0.0), z = knot ? X.y * sin(b0) : 0.0;
    if (X.x > 0.0 && abs(A) < 1.0) {   // the cut: the tube's ring closes to a point in the gap, a flat end on each side
      float half_ = asin(clamp(X.x / rho, 0.0, 1.0));
      if (abs(A) < half_) { r *= abs(A) / half_; A = A < 0.0 ? -half_ : half_; }
    }
    float rr = rho + r * cos(b);
    p = C.xyz + U.xyz * (rr * cos(A)) + V.xyz * (rr * sin(A)) + N.xyz * (z + r * sin(b));
  } else if (part == 3) {   // the mushroom's cap
    if (uB[10] < 0.002) { bad = 1.0; return vec3(0.0); }
    p = vec3(0.0, uB[11], 0.0) + d * vec3(uB[10], uB[10] * 0.45, uB[10]);
  } else {
    float R0 = uB[0] + uB[1];
    if ((part == 4 && uB[6] < 0.01) || (part == 5 && uB[7] < 0.01) || (part == 6 && uB[12] < 0.002)) { bad = 1.0; return vec3(0.0); }
    if (part == 4) p = capsule(vec3(-R0 * 0.4, 0.0, 0.0), vec3(-R0 * 0.4 + (-R0 - 0.30 + R0 * 0.4) * uB[6], 0.32 * uB[6], 0.0), SPR * clamp(R0 / 0.3, 0.0, 1.0), aP.xy);
    else if (part == 5) p = vec3(0.0, (uB[2] + uB[1] + 0.04) * uB[7], 0.0) + d * 0.07 * (0.3 + 0.7 * uB[7]);
    else p = capsule(vec3(-uB[12], 0.0, 0.0), vec3(uB[12], 0.0, 0.0), uB[13], aP.xy);
  }
  p = uCenter + (p - uCenter) / uSq.xyz;
  // onto the skin of the whole: a few steps down the field's gradient
  float f = 0.0;
  for (int k = 0; k < 6; k++) {
    vec4 g = field(p, 0.004); f = g.w;
    if (abs(f) < 0.0006) break;
    p -= g.xyz * clamp(f / max(dot(g.xyz, g.xyz), 0.2), -0.07, 0.07);
  }
  if (abs(f) > 0.03) bad = 1.0;
  return p;
}`;

// the mesh: every part a grid over (u, v)
export function skinGeometry() {
  const aP = [], idx = [];
  // every part wound outward (counter-clockwise seen from outside), so the skin draws single-sided (FrontSide). The
  // order (a, b, a+1) gives dv x du: outward for the ballDir parts (body 0, cap 3, knob 5); inward, so flipped, for the
  // handles' tubes (2: du x dv is outward, n = u x v for every handle), the capsules (4 spout, 6 bar: their basis is
  // mirrored) and the cup's inside (1: a ray out of the hollow, so it faces into the wall). Checked in stills (#574)
  const grid = (nu, nv, part, i) => {
    const o = aP.length / 4, flip = part === 1 || part === 2 || part === 4 || part === 6;
    for (let y = 0; y <= nv; y++) for (let x = 0; x <= nu; x++) aP.push(x / nu, y / nv, part, i);
    for (let y = 0; y < nv; y++) for (let x = 0; x < nu; x++) { const a = o + y * (nu + 1) + x, b = a + nu + 1; if (flip) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1); }
  };
  grid(180, 130, 0, 0); grid(120, 72, 1, 0);
  for (let i = 0; i < 3; i++) grid(i === 0 ? 360 : 200, 22, 2, i);
  grid(96, 48, 3, 0); for (const p of [4, 5, 6]) grid(48, 48, p, 0);
  const g = new BufferGeometry();
  g.setAttribute('aP', new Float32BufferAttribute(aP, 4));
  g.setAttribute('position', new Float32BufferAttribute(new Float32Array(aP.length / 4 * 3), 3));   // three wants one; the shader makes the real one
  g.setIndex(idx);
  return g;
}

// ---------------------------------------------------------------- the textures: tiles that wrap, made on the GPU
const QUAD_VS = `varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// out: height, its slope along u and v (half = flat), mask
const TILE_FS = `uniform int uKind, uZero;
uniform float uSeed;
varying vec2 vUv;
// Dave Hoskins' hashes (no sin: the same on every GPU), on a lattice that wraps
vec2 hash22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
vec2 h2(vec2 c, float n) { return hash22(mod(c, n) + uSeed * 17.0 + n * 3.1); }
float vnoise(vec2 x, float n) { x *= n; vec2 i = floor(x), f = fract(x); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(h2(i, n).x, h2(i + vec2(1, 0), n).x, f.x), mix(h2(i + vec2(0, 1), n).x, h2(i + vec2(1, 1), n).x, f.x), f.y); }
float fbm(vec2 x, float n) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vnoise(x + float(i) * 0.37, n); n *= 2.0; a *= 0.5; } return s / 0.97; }
// distance to the nearest point, to the nearest border between two cells, and the cell's own number
vec3 cells(vec2 x, float n) {
  x *= n; vec2 i = floor(x), f = fract(x), mg = vec2(0.0), mr = vec2(0.0); float md = 9.0;
  for (int b = -1; b <= 1; b++) for (int a = -1; a <= 1; a++) { vec2 g = vec2(a, b), r = g + 0.1 + 0.8 * h2(i + g, n) - f; float d = dot(r, r); if (d < md) { md = d; mr = r; mg = g; } }
  float be = 9.0;
  for (int b = -2; b <= 2; b++) for (int a = -2; a <= 2; a++) { vec2 g = mg + vec2(a, b), r = g + 0.1 + 0.8 * h2(i + g, n) - f; vec2 e = r - mr; if (dot(e, e) > 1e-4) be = min(be, dot(0.5 * (mr + r), normalize(e))); }
  return vec3(sqrt(md), be, h2(i + mg, n).y);
}
vec2 warp(vec2 x, float n, float k) { return x + k * (vec2(fbm(x, n), fbm(x + 0.43, n)) - 0.5); }
vec2 tile(vec2 x) {   // height, mask
  if (uKind == 0) {   // kintsugi: a glazed pot broken and mended, the seams proud of the glaze
    vec3 c = cells(warp(x, 5.0, 0.10), 4.0);
    float seam = 1.0 - smoothstep(0.018, 0.04, c.y + 0.02 * (fbm(x, 12.0) - 0.5));
    return vec2(0.25 * fbm(x, 6.0) + 0.42 * seam, seam);
  }
  if (uKind == 1) {   // knit: rows of V stitches; the mask is the yarn's shade across the stitch
    vec2 q = x * vec2(14.0, 18.0); float col = fract(q.x) - 0.5, side = abs(col);
    float v = fract(q.y - side * 1.15), a = v - 0.5, w = side - 0.25;
    float yarn = sqrt(max(0.0, 1.0 - pow(abs(a) / 0.52, 2.2))) * sqrt(max(0.0, 1.0 - pow(abs(w) / 0.26, 2.4)));
    float ply = 0.5 + 0.5 * sin((q.y + side * 2.2) * 2.0 * PI * 3.0);
    return vec2(yarn * (0.85 + 0.12 * ply), yarn);
  }
  if (uKind == 2) {   // marble: thin veins along the folds of a warped noise, and fainter ones across
    vec2 y = warp(x, 3.0, 0.34);
    float a = abs(fbm(y, 3.0) - 0.5), b = abs(fbm(y + 0.31, 6.0) - 0.5);
    float vein = 1.0 - smoothstep(0.0, 0.035 + 0.05 * vnoise(x, 5.0), a), fine = 0.5 * (1.0 - smoothstep(0.0, 0.02, b));
    return vec2(0.12 * fbm(x, 8.0) - 0.10 * vein, clamp(max(vein, fine) + 0.35 * smoothstep(0.45, 0.75, fbm(y, 4.0)), 0.0, 1.0));
  }
  if (uKind == 3) {   // lava: plates of rock, the mask the melt between them
    vec3 c = cells(warp(x, 6.0, 0.16), 5.0);
    float gap = 1.0 - smoothstep(0.015, 0.13, c.y);
    return vec2((1.0 - gap) * (0.62 + 0.25 * c.z) + 0.38 * (fbm(x, 14.0) - 0.5), gap);
  }
  if (uKind == 4) {   // hammered metal: shallow round dents
    vec3 c = cells(x, 9.0); float d = min(c.x / 0.75, 1.0);
    return vec2(0.62 * d * d + 0.05 * fbm(x, 24.0), c.z);
  }
  // scales: rows of overlapping round plates, each its own number
  vec2 q = x * vec2(12.0, 16.0); float best = 0.0, id = 0.0;
  for (int k = 2; k >= 0; k--) {
    float row = floor(q.y) + float(k), off = mod(row, 2.0) * 0.5, cx = floor(q.x - off) + 0.5 + off; vec2 e = vec2(q.x - cx, (q.y - row) * 0.62 + 0.16);
    float r = length(e);
    if (r < 0.62) { best = 0.35 + 0.3 * (1.0 - r / 0.62) + 0.35 * clamp(0.5 - e.y, 0.0, 1.0) - 0.45 * smoothstep(0.54, 0.62, r); id = hash22(vec2(mod(cx, 12.0), mod(row, 16.0)) + 7.0).x; }
  }
  return vec2(best, id);
}
void main() {
  float e = 1.0 / ${TILE}.0;
  vec2 c = vec2(0.0); float hx = 0.0, hy = 0.0;
  for (int i = uZero; i < 5; i++) {   // the middle, then its four neighbours for the slope
    vec2 o = i == 1 ? vec2(e, 0.0) : i == 2 ? vec2(-e, 0.0) : i == 3 ? vec2(0.0, e) : i == 4 ? vec2(0.0, -e) : vec2(0.0), h = tile(vUv + o);
    if (i == 0) c = h; else if (i < 3) hx += i == 1 ? h.x : -h.x; else hy += i == 3 ? h.x : -h.x;
  }
  gl_FragColor = vec4(c.x, 0.5 + vec2(hx, hy) / (2.0 * e) / 48.0, c.y);
}`;

// ---------------------------------------------------------------- the skin: what a texture means as a material
const SKIN_FRAG = `
varying vec3 vP;
varying float vBad;
uniform mediump sampler2DArray tSkin;
uniform vec3 uColA, uColB, uColC;
uniform vec3 uSkinMix;   // from, to, how far
uniform vec4 uLook;      // relief, grain (tiles a unit), shine (times the roughness), the kick's flare
struct Skin { vec3 alb; float rough; float metal; float coat; vec3 emi; vec3 nrm; float cav; };
// three sides, blended where they meet; the slopes turned into a tilt of the normal
vec4 tri(float layer, vec3 p, vec3 n, float k, out vec3 slope) {
  vec3 w = pow(abs(n), vec3(5.0)); w /= w.x + w.y + w.z;
  vec4 x = texture(tSkin, vec3(p.zy * k + 0.17, layer)), y = texture(tSkin, vec3(p.xz * k + 0.43, layer)), z = texture(tSkin, vec3(p.xy * k, layer));
  vec2 dx = (x.gb - 0.5) * 48.0, dy = (y.gb - 0.5) * 48.0, dz = (z.gb - 0.5) * 48.0;
  slope = w.x * vec3(0.0, dx.y, dx.x) + w.y * vec3(dy.x, 0.0, dy.y) + w.z * vec3(dz.x, dz.y, 0.0);
  return x * w.x + y * w.y + z * w.z;
}
Skin skinOf(int id, vec3 p, vec3 n, vec3 v) {
  vec3 slope; float grain = uLook.y * (id == 1 ? 0.85 : id == 3 ? 0.8 : id == 2 ? 0.55 : id == 0 ? 0.6 : 0.8);
  vec4 t = tri(float(id), p, n, grain, slope);
  float h = t.r, m = t.a, amp = 0.0; Skin s; s.emi = vec3(0.0); s.coat = 0.0; s.metal = 0.0; s.cav = 1.0;
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  if (id == 0) {
    amp = 0.030; float g = smoothstep(0.35, 0.65, m);
    s.alb = mix(uColA * (0.82 + 0.25 * h), uColC, g); s.metal = 0.85 * g; s.rough = mix(0.34, 0.36, g); s.coat = 1.0 - g; s.emi = uColC * g * (0.10 + 0.25 * uLook.w);   // the gold catches the kick
  } else if (id == 1) {
    amp = 0.045; float stripe = smoothstep(-0.12, 0.12, sin(p.y * 9.5 + 0.6)), thin = smoothstep(0.86, 0.94, sin(p.y * 9.5 + 2.1));
    s.alb = mix(mix(uColB * 1.5, uColA, stripe), uColC, thin) * (0.30 + 0.75 * m); s.rough = 0.95; s.cav = 0.35 + 0.65 * h;
    s.emi = s.alb * pow(1.0 - ndv, 3.0) * 0.12;   // the fuzz at the edge
  } else if (id == 2) {
    amp = 0.012; s.alb = mix(uColB * (1.3 + 2.0 * h), mix(uColA, uColC, 0.25), smoothstep(0.05, 0.75, m)); s.rough = 0.2 + 0.15 * m; s.coat = 0.9;
  } else if (id == 3) {
    amp = 0.055; s.alb = mix(vec3(0.030, 0.026, 0.028), uColB * 0.12, 0.5) * (0.5 + h); s.rough = 0.8; s.cav = 0.4 + 0.6 * smoothstep(0.1, 0.7, h);
    float hot = smoothstep(0.15, 0.95, m) * (0.75 + 0.25 * sin(p.y * 5.0 + p.x * 4.0));
    s.emi = mix(uColC * vec3(1.0, 0.45, 0.3), uColC * vec3(1.3, 1.1, 0.9), hot) * hot * hot * (1.5 + 1.1 * uLook.w);
  } else if (id == 4) {
    amp = 0.040; s.alb = mix(uColC, uColA, 0.35 * m); s.metal = 1.0; s.rough = 0.2 + 0.12 * m; s.cav = 0.55 + 0.45 * smoothstep(0.0, 0.5, h);
  } else {
    amp = 0.034; vec3 film = 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + 0.9 * (1.0 - ndv) + 0.35 * m + 0.25 * p.y));
    s.alb = mix(mix(uColB * 1.6, uColA, 0.25 + 0.5 * m), film, 0.55); s.metal = 0.75; s.rough = 0.24 + 0.14 * m; s.coat = 0.5; s.cav = 0.4 + 0.6 * smoothstep(0.1, 0.6, h);
  }
  slope *= grain * amp * uLook.x; slope -= n * dot(slope, n);
  float sl = length(slope); slope *= 1.0 / (1.0 + 0.35 * sl);
  s.nrm = normalize(n - slope); s.cav = mix(1.0, s.cav, min(1.0, uLook.x)); s.rough = clamp(s.rough * uLook.z, 0.1, 1.0);
  return s;
}
Skin skinAt(vec3 p, vec3 n, vec3 v) {
  int a = int(uSkinMix.x + 0.5), b = int(uSkinMix.y + 0.5);
  bool still = a == b || uSkinMix.z >= 1.0;
  // one texture eats into the other from below, along a wavy front that glows a little
  float edge = p.y * 0.55 + 0.10 * sin(p.x * 7.0 + p.z * 5.0) + 0.07 * sin(p.z * 11.0 - p.x * 6.0), front = mix(-1.05, 1.05, uSkinMix.z), k = smoothstep(-0.03, 0.03, front - edge);
  Skin s = skinOf(!still && k < 0.5 ? a : b, p, n, v);
  if (still) return s;
  s.emi += uColC * exp(-abs(front - edge) * 45.0) * 1.6;
  return s;
}`;

// ---------------------------------------------------------------- the droplets: their own light program, no distance field
// a sphere drawn as a drop: stretched along its fall, its top half drawn up into a neck to where it hangs. The texture is
// the shape's, sampled round the point it left the skin, so it reads as a piece of the shape; wetter (a full coat)
const DROP_VS = `
attribute vec4 iA, iB, iC, iD;   // centre, radius; anchor, neck (1 joined, 0 free); texture point, skin (-1 = the live one); stretch, fade, pinch
varying vec3 vTexP, vNW, vWP;
varying float vSkinId;
vec3 dropAt(vec3 v, float r) {
  vec3 c = iA.xyz; float s = iD.x;
  vec3 w = c + r * vec3(v.x / sqrt(s), v.y * s, v.z / sqrt(s));
  if (iB.w > 0.001 && v.y > 0.0) {
    vec3 top = iB.xyz - c; float h = v.y, q = sqrt(max(1.0 - h * h, 0.0)), thin = 1.0 - iB.w * (1.0 - iD.z) * smoothstep(0.15, 0.9, h);
    vec3 along = mix(vec3(0.0, r * s, 0.0), top, iB.w);
    w = mix(w, c + along * h + r * vec3(v.x, 0.0, v.z) * thin / sqrt(s), iB.w);
  }
  return w;
}`;
const DROP_FRAG = SKIN_FRAG.replace('varying vec3 vP;\nvarying float vBad;\n', '');

// ---------------------------------------------------------------- the room and the last pass
const NOISE = `float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }`;
const ROOM_VS = `varying vec3 vD;
void main() { vD = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position.z = gl_Position.w * 0.99999; }`;
// the studio's far wall, all round: slow broad folds of light, brighter low behind the shape
const ROOM_FS = `uniform vec3 uRoom, uRim, uFill;
uniform float uT, uFlare;
varying vec3 vD;
void main() {
  vec3 d = normalize(vD); float a = atan(d.z, d.x);
  float fold = 0.5 + 0.5 * sin(a * 3.0 + 1.6 * sin(d.y * 2.4 + uT * 0.11) + uT * 0.07), fold2 = 0.5 + 0.5 * sin(a * 7.0 - 2.1 * sin(d.y * 3.1 - uT * 0.09) - uT * 0.05);
  float low = exp(-pow((d.y + 0.12) / 0.42, 2.0));
  vec3 c = uRoom * (0.4 + 1.5 * low * (0.35 + 0.95 * fold));
  c += uRim * 0.07 * low * pow(fold * fold2, 2.0) * (1.0 + 0.5 * uFlare) + uFill * 0.06 * low * pow((1.0 - fold) * fold2, 2.0);
  gl_FragColor = vec4(c, 1.0);
}`;
const DUST_VS = `attribute vec4 aD;
uniform float uT, uPx, uFlare;
varying float vA;
void main() {
  vec3 p = position; p.y = mod(p.y + uT * 0.03 * aD.x + 3.0, 6.0) - 3.0; p.x += 0.2 * sin(uT * 0.2 + aD.y * 6.28); p.z += 0.2 * cos(uT * 0.17 + aD.z * 6.28);
  vec4 q = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * q;
  gl_PointSize = clamp(uPx * (0.012 + 0.03 * aD.w) / max(0.3, -q.z), 2.0, 26.0);
  vA = (0.25 + 0.75 * aD.x) * (0.75 + 0.25 * sin(uT * 0.8 + aD.y * 40.0)) * (1.0 + 0.5 * uFlare) * smoothstep(0.4, 1.2, -q.z) * smoothstep(3.0, 2.3, abs(p.y));
}`;
const DUST_FS = `uniform vec3 uCol; varying float vA;
void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(uCol * vA * smoothstep(1.0, 0.2, r) * 0.22, 1.0); }`;
const DOWN_FS = `uniform sampler2D tIn; uniform vec2 uPx; uniform float uFirst; varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) c += min(texture2D(tIn, vUv + (vec2(x, y) * 2.0 - 1.0) * uPx).rgb, vec3(12.0));
  c *= 0.25;
  if (uFirst > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.6, 2.2, l); }   // a soft knee: only what is really bright glows
  gl_FragColor = vec4(c, 1.0);
}`;
const UP_FS = `uniform sampler2D tIn; uniform vec2 uPx; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tIn, vUv).rgb * 4.0;
  c += 2.0 * (texture2D(tIn, vUv + vec2(uPx.x, 0.0)).rgb + texture2D(tIn, vUv - vec2(uPx.x, 0.0)).rgb + texture2D(tIn, vUv + vec2(0.0, uPx.y)).rgb + texture2D(tIn, vUv - vec2(0.0, uPx.y)).rgb);
  c += texture2D(tIn, vUv + uPx).rgb + texture2D(tIn, vUv - uPx).rgb + texture2D(tIn, vUv + vec2(uPx.x, -uPx.y)).rgb + texture2D(tIn, vUv + vec2(-uPx.x, uPx.y)).rgb;
  gl_FragColor = vec4(c / 16.0, 1.0);
}`;
const FINAL_FS = `uniform sampler2D tScene, tGlow;
uniform float uFade, uFrame;
varying vec2 vUv;
${NOISE}
void main() {
  vec3 c = texture2D(tScene, vUv).rgb + texture2D(tGlow, vUv).rgb * 0.26;
  c *= mix(1.0, 0.0, smoothstep(0.5, 1.0, length(vUv - 0.5) * 1.42));   // the corners (d = 1) go to true black, as 42's
  gl_FragColor = vec4(c * uFade, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = max(gl_FragColor.rgb + (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0, 0.0);
}`;

// Every GL object three makes on the host's context, so dispose can free them all: renderer.dispose() leaves WebGLState's
// four empty textures, its three scratch framebuffers and the shaders of programs that were compiled but never drawn
// with (found by the node test's stand-in context). The create/delete methods are shadowed on this context instance
// only while the scene lives (objects are made rarely, so it costs nothing per frame) and restored in release().
const GL_KINDS = ['Texture', 'Framebuffer', 'Renderbuffer', 'Buffer', 'VertexArray', 'Shader', 'Program', 'Query', 'Sampler', 'TransformFeedback'];
export function trackGL(gl) {
  const made = new Map(), own = [];
  for (const kind of GL_KINDS) {
    const c = 'create' + kind, d = 'delete' + kind;
    if (typeof gl[c] !== 'function' || typeof gl[d] !== 'function') continue;
    const oc = gl[c], od = gl[d], hadC = Object.prototype.hasOwnProperty.call(gl, c), hadD = Object.prototype.hasOwnProperty.call(gl, d);
    gl[c] = function (...a) { const o = oc.apply(gl, a); if (o) made.set(o, od); return o; };
    gl[d] = function (o) { made.delete(o); return od.call(gl, o); };
    own.push([c, oc, hadC], [d, od, hadD]);
  }
  return {
    get live() { return made.size; },
    release() {
      for (const [o, del] of made) del.call(gl, o);
      const n = made.size; made.clear();
      for (const [k, orig, had] of own) { if (had) gl[k] = orig; else delete gl[k]; }
      return n;
    },
  };
}

export function createScene() {
  let gl = null, R3 = null, W = 0, H_ = 0, scale = 0.5, target = null, glow = [], targetScale = 0, floatOk = false, tilesFloat = false, ready = false, readyAt = null, B = null, frames = 0, failed = null, tracked = null, leftAtDispose = 0, generation = 0;
  const step = M.createStepper();
  const qa = { load: null, view: null, metrics: {}, triggerLog: [], triggerEnv: TRIGGERS.map(() => 0) };

  function build(seed) {
    const own = [], keep = x => (own.push(x), x);
    const U = {   // shared by the material and its shadow
      uB: { value: new Float32Array(15) }, uHc: { value: vec4s(3) }, uHu: { value: vec4s(3) }, uHv: { value: vec4s(3) }, uHn: { value: vec4s(3) }, uHx: { value: vec4s(3) },
      uRing: { value: vec4s(4) }, uRingK: { value: new Float32Array(4) }, uWave: { value: new Vector2() }, uSq: { value: new Vector4(1, 1, 1, 1) }, uCenter: { value: new Vector3() }, uZero: { value: 0 },
      tSkin: { value: null }, uColA: { value: new Color() }, uColB: { value: new Color() }, uColC: { value: new Color() }, uSkinMix: { value: new Vector3() }, uLook: { value: new Vector4(1, 1.3, 1, 0) },
    };
    const quadGeo = keep(new PlaneGeometry(2, 2)), cam2 = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const pass = (fs, uniforms) => {
      const mat = keep(new ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false })), s = new Scene(), q = new Mesh(quadGeo, mat);
      q.frustumCulled = false; s.add(q); return { scene: s, mat, u: uniforms };
    };
    // the textures, once, in the type the scene's targets settled on (start() makes them first). An incomplete half-float
    // array falls back to 8 bits on its own, leaving the targets as they are; 8 bits failing too is loud
    const makeTiles = type => {
      const t = new WebGLArrayRenderTarget(TILE, TILE, M.SKINS.length, { type, format: RGBAFormat, depthBuffer: false, generateMipmaps: false });
      Object.assign(t.texture, { wrapS: RepeatWrapping, wrapT: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, colorSpace: NoColorSpace, anisotropy: Math.min(8, R3.capabilities.getMaxAnisotropy()) });
      return t;
    };
    let tiles = keep(makeTiles(floatOk ? HalfFloatType : UnsignedByteType)), tilesOk = complete(tiles);
    if (!tilesOk && tiles.texture.type === HalfFloatType) { tiles.dispose(); tiles = keep(makeTiles(UnsignedByteType)); tilesOk = complete(tiles); }
    if (!tilesOk) throw new Error(`43 shape shifter three: the ${TILE}x${TILE} 8-bit texture target is incomplete or was not made`);
    tilesFloat = tiles.texture.type === HalfFloatType;
    const tilePass = pass(TILE_FS.replaceAll('PI', '3.14159265'), { uKind: { value: 0 }, uZero: { value: 0 }, uSeed: { value: seed % 97 } });
    for (let i = 0; i < M.SKINS.length; i++) { tilePass.u.uKind.value = i; R3.setRenderTarget(tiles, i); R3.render(tilePass.scene, cam2); }
    R3.setRenderTarget(null);
    U.tSkin.value = tiles.texture;

    const scene = new Scene(), camera = new PerspectiveCamera(38, 16 / 9, 0.02, 40);
    const mat = keep(new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08, side: FrontSide, shadowSide: FrontSide }));   // the skin is wound outward: one side, lit from outside
    mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, U);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${SDF}\n${VERT}`)
        .replace('#include <begin_vertex>', 'vec3 transformed = placeVertex(vBad); vP = transformed;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${SDF}\n${SKIN_FRAG}`)
        .replace('#include <clipping_planes_fragment>', `
  if (vBad > 0.5) discard;
  vec4 gF = field(vP, 0.005);
  if (abs(gF.w) > 0.012) discard;   // a triangle across a gap, not on the skin
  vec3 nF = normalize(gF.xyz), pF = vP - nF * gF.w, vF = normalize(cameraPosition - vP);
  if (dot(nF, vF) < -0.12) discard;   // the back of a wall: the skin is closed, its front is somewhere else
  pF = uCenter + (pF - uCenter) * uSq.xyz;   // the texture is squashed with the shape
  Skin sk = skinAt(pF, nF, vF);
  float aoF = 1e3;
  for (int i = uZero; i < 2; i++) { float h = i == 0 ? 0.06 : 0.17; aoF = min(aoF, sdf(vP + nF * h) / h); }
  aoF = clamp(0.25 + 0.75 * aoF, 0.12, 1.0) * sk.cav;`)
        .replace('#include <map_fragment>', 'diffuseColor.rgb = sk.alb;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = sk.rough;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = sk.metal;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(sk.nrm, 0.0)).xyz); nonPerturbedNormal = normalize((viewMatrix * vec4(nF, 0.0)).xyz);')
        .replace('#include <clearcoat_normal_fragment_begin>', 'vec3 clearcoatNormal = normalize((viewMatrix * vec4(mix(nF, sk.nrm, 0.35), 0.0)).xyz);')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = sk.emi;')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n  material.clearcoat *= sk.coat;')
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= aoF; reflectedLight.indirectSpecular *= mix(aoF, 1.0, 0.25); reflectedLight.directDiffuse *= mix(1.0, aoF, 0.5); clearcoatSpecularIndirect *= mix(aoF, 1.0, 0.25);');
    };
    const depthMat = keep(new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: FrontSide }));   // three draws it with mat.shadowSide
    depthMat.onBeforeCompile = s => {
      Object.assign(s.uniforms, U);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${SDF}\n${VERT}`).replace('#include <begin_vertex>', 'vec3 transformed = placeVertex(vBad); vP = transformed;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${SDF}\nvarying vec3 vP; varying float vBad;`)
        .replace('#include <clipping_planes_fragment>', 'if (vBad > 0.5 || abs(sdf(vP)) > 0.03) discard;');
    };
    const skin = new Mesh(keep(skinGeometry()), mat);
    skin.frustumCulled = false; skin.castShadow = true; skin.receiveShadow = true; skin.customDepthMaterial = depthMat; scene.add(skin);

    const dropGeo = keep(new InstancedBufferGeometry()), ball = new SphereGeometry(1, 22, 16);
    dropGeo.index = ball.index; dropGeo.setAttribute('position', ball.getAttribute('position')); ball.dispose();
    const dropAttr = ['iA', 'iB', 'iC', 'iD'].map(k => { const a = new InstancedBufferAttribute(new Float32Array(M.DROPS_MAX * 4), 4); a.setUsage(35048); dropGeo.setAttribute(k, a); return a; });   // DYNAMIC_DRAW
    dropGeo.instanceCount = 0;
    const dropMat = keep(new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, side: FrontSide }));
    dropMat.onBeforeCompile = s => {
      Object.assign(s.uniforms, U);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${DROP_VS}`)
        .replace('#include <beginnormal_vertex>', `
  float rD = iA.w * iD.y * smoothstep(0.2, 0.55, distance(cameraPosition, iA.xyz));   // never a big blob at the lens
  vec3 dropP = dropAt(position, rD), t1 = normalize(cross(position, abs(position.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), t2 = cross(position, t1);
  vec3 objectNormal = normalize(cross(dropAt(normalize(position + 0.02 * t1), rD) - dropP, dropAt(normalize(position + 0.02 * t2), rD) - dropP));
  if (dot(objectNormal, dropP - iA.xyz) < 0.0) objectNormal = -objectNormal;
  vNW = objectNormal; vWP = dropP; vSkinId = iC.w; vTexP = iC.xyz + (dropP - iA.xyz);`)
        .replace('#include <begin_vertex>', 'vec3 transformed = dropP;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vTexP, vNW, vWP;\nvarying float vSkinId;\n${DROP_FRAG}`)
        .replace('#include <clipping_planes_fragment>', `
  vec3 nD = normalize(vNW), vD = normalize(cameraPosition - vWP);
  Skin sk; if (vSkinId < -0.5) sk = skinAt(vTexP, nD, vD); else sk = skinOf(int(vSkinId + 0.5), vTexP, nD, vD);
  sk.rough *= 0.55; sk.coat = 1.0;`)
        .replace('#include <map_fragment>', 'diffuseColor.rgb = sk.alb;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = sk.rough;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = sk.metal;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(sk.nrm, 0.0)).xyz); nonPerturbedNormal = normalize((viewMatrix * vec4(nD, 0.0)).xyz);')
        .replace('#include <clearcoat_normal_fragment_begin>', 'vec3 clearcoatNormal = nonPerturbedNormal;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = sk.emi;')
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= sk.cav;');
    };
    const drops = new Mesh(dropGeo, dropMat);
    drops.frustumCulled = false; drops.receiveShadow = true; scene.add(drops);

    const roomU = { uRoom: { value: new Color() }, uRim: { value: new Color() }, uFill: { value: new Color() }, uT: { value: 0 }, uFlare: { value: 0 } };
    const room = new Mesh(keep(new SphereGeometry(10, 48, 24)), keep(new ShaderMaterial({ vertexShader: ROOM_VS, fragmentShader: ROOM_FS, uniforms: roomU, side: BackSide, depthWrite: false })));
    room.frustumCulled = false; room.renderOrder = -1; scene.add(room);
    const dg = keep(new BufferGeometry()), dp = [], da = [], u = k => M.unit(seed, k);
    for (let i = 0; i < N_DUST; i++) { const a = 2 * Math.PI * u(9 * i), r = 1.6 + 5 * u(9 * i + 1); dp.push(r * Math.cos(a), 6 * u(9 * i + 2) - 3, r * Math.sin(a)); da.push(u(9 * i + 3), u(9 * i + 4), u(9 * i + 5), u(9 * i + 6) ** 4); }
    dg.setAttribute('position', new Float32BufferAttribute(dp, 3)); dg.setAttribute('aD', new Float32BufferAttribute(da, 4));
    const dustU = { uT: roomU.uT, uFlare: roomU.uFlare, uPx: { value: 540 }, uCol: { value: new Color() } };
    const dust = new Points(dg, keep(new ShaderMaterial({ vertexShader: DUST_VS, fragmentShader: DUST_FS, uniforms: dustU, transparent: true, blending: AdditiveBlending, depthWrite: false })));
    dust.frustumCulled = false; scene.add(dust);

    const key = new DirectionalLight(0xffffff, 2.6), rim = new DirectionalLight(0xffffff, 3), fill = new DirectionalLight(0xffffff, 0.7), hemi = new HemisphereLight(0xffffff, 0x000000, 0.5);
    key.castShadow = true; key.shadow.mapSize.set(1536, 1536); key.shadow.bias = -0.002; key.shadow.normalBias = 0.045; key.shadow.radius = 5; key.shadow.intensity = 0.88;
    Object.assign(key.shadow.camera, { left: -1.7, right: 1.7, top: 1.7, bottom: -1.7, near: 0.5, far: 9 }); key.shadow.camera.updateProjectionMatrix();
    for (const l of [key, rim, fill]) scene.add(l, l.target); scene.add(hemi);

    // the studio in the reflections: dark walls, a big soft box above, a strip each side, a low warm one
    const env = new Scene(), pm = new PMREMGenerator(R3), tmp = [];
    const put = (geo, m, p) => { const o = new Mesh(geo, m); if (p) { o.position.set(...p); o.lookAt(0, 0, 0); } env.add(o); tmp.push(o); };
    put(new BoxGeometry(24, 24, 24), new MeshBasicMaterial({ color: new Color(0.05, 0.06, 0.08), side: BackSide }));
    for (const [p, w, h, c] of [[[-3, 8, 4], 7, 4, [9, 8.4, 7.4]], [[-9, 1, -2], 1.2, 9, [4, 5.5, 7]], [[9, 2, 1], 1.4, 8, [6, 4.6, 3.4]], [[2, 3, -9], 6, 1.1, [4, 4.6, 6]], [[1, -8, 3], 6, 3, [0.7, 0.55, 0.45]], [[3, 2, 9], 0.8, 6, [3, 3, 3]]])
      put(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(...c), side: DoubleSide }), p);
    const envRT = keep(pm.fromScene(env, 0.02));
    for (const o of tmp) { o.geometry.dispose(); o.material.dispose(); }
    pm.dispose(); if (complete(envRT)) scene.environment = envRT.texture;   // always half-float in three: a GPU without it draws with no reflections
    scene.environmentIntensity = 0.55;

    const down = pass(DOWN_FS, { tIn: { value: null }, uPx: { value: new Vector2() }, uFirst: { value: 0 } });
    const up = pass(UP_FS, { tIn: { value: null }, uPx: { value: new Vector2() } }); up.mat.blending = AdditiveBlending; up.mat.transparent = true;
    const fin = pass(FINAL_FS, { tScene: { value: null }, tGlow: { value: null }, uFade: { value: 0 }, uFrame: { value: 0 } });
    // the shadow's program, which three makes only when it first draws the shadow map: the same mesh with it as its material
    const shadowWarm = new Scene(); shadowWarm.add(new Mesh(skin.geometry, depthMat));
    return { own, U, dropGeo, dropAttr, scene, shadowWarm, camera, cam2, key, rim, fill, hemi, roomU, dustU, down, up, fin, H: new Float32Array(60) };
  }
  const vec4s = n => Array.from({ length: n }, () => new Vector4());

  // completeness is checked here, three never asks, for every target the scene makes (the texture tiles, the picture, the
  // glow): a half-float one that fails falls back to 8 bits, an 8-bit one is an error for the panic path, not a black frame
  function complete(t) {
    R3.setRenderTarget(t);
    const p = R3.properties.get(t), fbs = [p.__webglMultisampledFramebuffer, p.__webglFramebuffer].flat(2).filter(Boolean);   // three keeps one per mip level for some
    const ok = fbs.length > 0 && fbs.every(f => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; });
    R3.setRenderTarget(null); R3.resetState();
    return ok;
  }
  function dropTargets() { if (target) target.dispose(); target = null; for (const g of glow) g.dispose(); glow = []; }
  function makeTargets(w, h) {
    dropTargets();
    for (;;) {
      const type = floatOk ? HalfFloatType : UnsignedByteType;
      target = new WebGLRenderTarget(w, h, { type, samples: 4, depthBuffer: true, stencilBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
      let ok = complete(target);
      if (ok) {
        for (let i = 1, gw = w, gh = h; i <= 5; i++) { gw = Math.max(2, gw >> 1); gh = Math.max(2, gh >> 1); glow.push(new WebGLRenderTarget(gw, gh, { type, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })); }
        ok = glow.every(complete);
      }
      if (ok) return true;
      dropTargets();
      if (!floatOk) { failed = `43 shape shifter three: an 8-bit render target of ${w}x${h} or its glow is incomplete or was not made`; return false; }
      floatOk = false;
    }
  }
  function resize(w, h) {
    if (!R3 || !(w > 0 && h > 0) || failed) return;
    if (target && W === w && H_ === h && targetScale === scale) return;
    W = w; H_ = h;
    R3.setSize(w, h, false);
    if (!makeTargets(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)))) return;
    targetScale = scale;
    if (B) B.camera.aspect = w / h;
  }
  function setRenderScale(s) { if (Number.isFinite(s)) { scale = Math.max(0.25, Math.min(1, s)); if (R3 && W && H_) resize(W, H_); } return scale; }

  function init(g, { width, height, seed = 1, renderScale = 0.5 } = {}) {
    if (R3) dispose();
    scale = Number.isFinite(+renderScale) ? Math.max(0.25, Math.min(1, +renderScale)) : 0.5;
    gl = g; ready = false; readyAt = null; failed = null; frames = 0; leftAtDispose = 0;
    const my = ++generation;
    tracked = trackGL(gl);
    // where the time goes at a start, for the box (real ms, nothing in the picture reads it): init, until the programs
    // are ready, the first picture's own call, and from its start to the next frame's
    const t0 = performance.now(); qa.load = { parallel: gl.getExtension('KHR_parallel_shader_compile') ? 1 : 0, init: -1, compile: -1, first: -1, next: -1, t0 };
    try { start(width, height, Math.max(1, Math.round(+seed) || 1), my); qa.load.init = performance.now() - t0; }
    catch (e) { generation++; try { teardown(); } catch (e2) { /* the first error is the one to report */ } throw e; }
  }
  function start(width, height, seed, my) {
    floatOk = !!gl.getExtension('EXT_color_buffer_float');
    R3 = new WebGLRenderer({ canvas: gl.canvas, context: gl, antialias: false, depth: true, stencil: false, alpha: false });
    R3.setPixelRatio(1); R3.outputColorSpace = SRGBColorSpace; R3.toneMapping = NoToneMapping; R3.autoClear = false;
    R3.shadowMap.enabled = true; R3.shadowMap.type = PCFShadowMap;
    R3.debug.checkShaderErrors = true;
    R3.debug.onShaderError = (ctx, program, vs, fs) => { failed = '43 shape shifter three shader: ' + (ctx.getProgramInfoLog(program) || '') + (ctx.getShaderInfoLog(vs) || '') + (ctx.getShaderInfoLog(fs) || ''); };
    // the targets first: whether they are half-float is settled before the texture array is made in that type
    resize(width, height);
    if (failed) throw new Error(failed);
    B = build(seed);
    if (W && H_) B.camera.aspect = W / H_;
    R3.toneMapping = ACESFilmicToneMapping;   // the final pass only: three does not tone-map into a target
    step.reset(seed);
    // compile before the first frame draws; the frame is black until then and the clock runs on. A late answer is dropped
    // a program is made for where it draws (three puts the tone mapping and the output colour space in it only for the
    // canvas), so each is compiled with its own target set; else the first frame compiles them all again and stalls
    const jobs = [[B.scene, B.camera, target], [B.down.scene, B.cam2, glow[0]], [B.up.scene, B.cam2, glow[0]], [B.fin.scene, B.cam2, null], [B.shadowWarm, B.camera, target, B.scene]]
      .map(([sc, c, to, lights = null]) => { R3.setRenderTarget(to); return R3.compileAsync(sc, c, lights); });
    R3.setRenderTarget(null);
    Promise.all(jobs).then(() => { if (my === generation && R3) { ready = true; qa.load.compile = performance.now() - qa.load.t0; } }, e => { if (my === generation && R3) failed = String(e && e.message || e); });
  }
  function reset() { step.reset(undefined, { keep: true }); }
  function press(slot, holdMs = 0, now = performance.now()) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: null, quantisedTo: now, fired: null };
    qa.triggerLog.push(e); if (qa.triggerLog.length > 256) qa.triggerLog.shift();
    if (!step.press(slot, e)) { e.fired = false; return false; }
    return true;
  }
  function release() { return true; }

  const lin = (c, rgb, k = 1) => c.setRGB(rgb[0] * k, rgb[1] * k, rgb[2] * k);
  const run = (p, to) => { R3.setRenderTarget(to); R3.render(p.scene, B.cam2); };
  const _f = new Vector3(), _r = new Vector3(), _u = new Vector3();
  function frame({ t, beats, controls: ctl = {}, now = 0, kicks, beatWeight, energy }) {
    if (!R3) return;
    // kept, not cleared: every frame throws until a new init, so panic.js sees the errors in a row and calms the slot
    if (failed || !target) throw new Error(failed || '43 shape shifter three: no render target');
    const F = step.step({ t, beats, controls: ctl, now, kicks, beatWeight, energy }), S = F.S, U = B.U, tm = F.t % 3600;
    const val = (n, d) => (Number.isFinite(ctl[n]) ? ctl[n] : d);
    // the shape
    M.packShape(S, U.uB.value, B.H);
    for (let i = 0; i < 3; i++) [U.uHc, U.uHu, U.uHv, U.uHn, U.uHx].forEach((x, k) => x.value[i].fromArray(B.H, 20 * i + 4 * k));
    for (let i = 0; i < 4; i++) { const r = F.rings[i], on = r && r.age < 3; U.uRing.value[i].set(on ? r.d[0] + S.center[0] : 0, on ? r.d[1] + S.center[1] : 0, on ? r.d[2] + S.center[2] : 0, on ? r.age : -1); U.uRingK.value[i] = on ? r.k : 0; }
    U.uWave.value.set(...F.wave); U.uSq.value.set(...S.sqInv, S.sqMin); U.uCenter.value.set(...S.center);
    // the droplets
    { const D = F.drops, [A, Bt, Ct, Dt] = B.dropAttr.map(a => a.array), n = Math.min(D.length, M.DROPS_MAX);
      for (let i = 0; i < n; i++) { const d = D[i], o = 4 * i;
        A.set([...d.c, d.r], o); Bt.set([...d.a, d.neck], o); Ct.set([...d.tex, d.skin], o); Dt.set([d.stretch, d.fade, d.pinch, 0], o); }
      B.dropGeo.instanceCount = n; if (n) for (const a of B.dropAttr) { a.clearUpdateRanges(); a.addUpdateRange(0, 4 * n); a.needsUpdate = true; } }
    // the skin and the colours
    const pal = M.paletteAt(val('colour', 0));
    lin(U.uColA.value, pal.a); lin(U.uColB.value, pal.b); lin(U.uColC.value, pal.c); U.uSkinMix.value.set(...F.skin);
    U.uLook.value.set(M.reliefOf(val('relief', 0.5)), M.grainOf(val('grain', 0.5)), M.shineOf(val('shine', 0.5)), F.flare);
    lin(B.roomU.uRoom.value, pal.room); lin(B.roomU.uRim.value, pal.rim); lin(B.roomU.uFill.value, pal.fill); B.roomU.uT.value = tm; B.roomU.uFlare.value = F.flare;
    lin(B.dustU.uCol.value, pal.c); B.dustU.uPx.value = target.height;
    // the camera, and the lights that go round with it
    const C = B.camera, [ex, ey, ez] = F.cam.eye;
    _f.set(...F.cam.look); _r.crossVectors(_f, _u.set(0, 1, 0)).normalize(); _u.crossVectors(_r, _f).multiplyScalar(Math.cos(F.cam.roll)).addScaledVector(_r, Math.sin(F.cam.roll));
    C.up.copy(_u); C.position.set(ex, ey, ez); C.lookAt(ex + _f.x, ey + _f.y, ez + _f.z);
    C.fov = F.cam.fov * (C.aspect < 1 ? Math.min(2, 1 / C.aspect) : 1); C.updateProjectionMatrix();
    const az = Math.atan2(ex - S.center[0], ez - S.center[2]);
    const aim = (l, a, el, d) => { l.position.set(S.center[0] + d * Math.cos(el) * Math.sin(az + a), S.center[1] + d * Math.sin(el), S.center[2] + d * Math.cos(el) * Math.cos(az + a)); l.target.position.set(...S.center); };
    aim(B.key, -0.75, 0.85, 4.5); aim(B.rim, Math.PI - 0.5, 0.35, 4.5); aim(B.fill, 1.35, -0.1, 4.5);
    B.key.color.setRGB(1, 0.93, 0.84); lin(B.rim.color, pal.rim); lin(B.fill.color, pal.fill); lin(B.hemi.color, pal.rim, 0.6); lin(B.hemi.groundColor, pal.fill, 0.25);
    B.rim.intensity = 4 * (1 + 0.8 * F.flare);
    if (!ready) { R3.setRenderTarget(null); R3.setClearColor(0x000000, 1); R3.clear(true, true, false); }
    else {
      const L = qa.load, now0 = readyAt === null || L.next < 0 ? performance.now() : 0;
      if (readyAt === null) { readyAt = F.t; L.t1 = now0; } else if (L.next < 0) L.next = now0 - L.t1;
      R3.setRenderTarget(target); R3.setClearColor(0x000000, 1); R3.clear(true, true, false); R3.render(B.scene, C);
      const calls = R3.info.render.calls, tris = R3.info.render.triangles;
      // the glow: down five times, then back up, each added to the next
      let src = target;
      glow.forEach((g, i) => { B.down.u.tIn.value = src.texture; B.down.u.uPx.value.set(0.5 / src.width, 0.5 / src.height); B.down.u.uFirst.value = i ? 0 : 1; run(B.down, g); src = g; });
      for (let i = glow.length - 1; i > 0; i--) { B.up.u.tIn.value = glow[i].texture; B.up.u.uPx.value.set(1 / glow[i].width, 1 / glow[i].height); run(B.up, glow[i - 1]); }
      const u = B.fin.u; u.tScene.value = target.texture; u.tGlow.value = glow[0].texture; u.uFade.value = Math.min(1, Math.max(0, (F.t - readyAt) / 0.5)) ** 2; u.uFrame.value = frames % 1024;
      R3.toneMappingExposure = 1.05; run(B.fin, null);
      if (L.first < 0) L.first = performance.now() - now0;
      qa.view = { ...qa.view, calls, triangles: tris };
    }
    frames++;
    qa.metrics = { ...F.metrics, compiled: ready };
    qa.view = { ...qa.view, palette: pal.name, cam: F.cam, floatTargets: floatOk, floatTiles: tilesFloat, render: [target.width, target.height], canvas: [W, H_], three: REVISION };
  }

  function dispose() { if (!R3 && !tracked) return; generation++; teardown(); }
  function teardown() {
    if (B) { for (const x of B.own) x.dispose(); for (const l of [B.key, B.rim, B.fill]) l.dispose(); }
    dropTargets();
    if (R3) { R3.setRenderTarget(null); R3.resetState(); R3.dispose(); }
    leftAtDispose = tracked ? tracked.release() : 0; tracked = null;
    R3 = null; B = null; gl = null; W = H_ = 0; ready = false;
  }

  return {
    id: '43-shape-shifter-three', title: '43 · Shape Shifter Three',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    setHold: v => step.setHold(v), setSkin: i => step.setSkin(i), setShape: n => step.setShape(n),
    trigger(name) { const i = TRIGGERS.findIndex(x => x.name === name); return i >= 0 ? press(i + 1) : false; },
    qa: { get load() { return qa.load; }, get view() { return qa.view; }, get metrics() { return qa.metrics; }, get triggerLog() { return qa.triggerLog; }, get triggerEnv() { return qa.triggerEnv; },
      get frames() { return frames; }, get renderScale() { return scale; }, get renderer() { return R3; }, get glLive() { return tracked ? tracked.live : 0; }, get compiled() { return ready; }, get leftAtDispose() { return leftAtDispose; } },
  };
}

export const MACROS = [
  { slot: 'macro1', name: 'pace', label: 'pace', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'relief', label: 'texture depth', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'colour', label: 'colour', default: 0, quantise: 'none' },
  { slot: 'macro4', name: 'grain', label: 'texture size', default: 0.5, quantise: 'none' },
  { slot: 'macro5', name: 'shine', label: 'shine', default: 0.5, quantise: 'none' },
  { slot: 'macro6', name: 'camera', label: 'camera', default: 0.5, quantise: 'none' },
  { slot: 'macro7', name: 'holes', label: 'most holes', default: 1, quantise: 'none' },
  { slot: 'macro8', name: 'drops', label: 'droplets', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'shape', label: 'next shape', key: 'Z', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger2', name: 'texture', label: 'next texture', key: 'X', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger3', name: 'through', label: 'fly through', key: 'C', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  // the hold switch's key and page button: the host flips its switch and tells the scene through set (#575), never a press
  { slot: 'trigger4', name: 'hold', label: 'hold shape', key: 'V', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  ...MACROS.map(m => ({ name: m.name, label: m.label, kind: 'range', default: m.default, ...(m.name === 'holes' ? { amount: true } : {}) })),
  { name: 'shape', label: 'next shape', kind: 'action' },
  { name: 'texture', label: 'next texture', kind: 'action' },
  { name: 'through', label: 'fly through', kind: 'action' },
  { name: 'hold', label: 'hold shape', kind: 'switch', default: false },
];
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
  title: '43 · Shape Shifter Three', hudName: '43 shape shifter three', surface: 'shape',
  theme: { text: '#f3efe6', h3: '#f0a63a', label: '#c9d6dc', border: '#22343f', button: '#0b151b', on: '#3a2a10', onBorder: '#f0a63a', link: '#5fb8ff' },
  drop: [16, 0], lanes: ['kick'], knobs: { pace: 2, relief: 3, colour: 4 }, macroAliases: MACROS.map(m => m.name),
  detail: [['renderScale', 0.25, 1, 0.5, 'real']],
  set(name, on, s) { if (name !== 'hold') return false; s.setHold(on); return true; },
  // before the first frame there are no metrics or view yet: an empty middle, not 'undefined'
  hud: (m, v) => (!m || !v || m.shape === undefined ? '' : ` · ${m.shape}${m.next ? ' → ' + m.next : ''} · ${m.genus} hole${m.genus === 1 ? '' : 's'} · ${m.skin} · every ${m.pace} beats${m.hold ? ' · held' : ''} · ${v.palette}`),
  qa: ({ S, params, state }) => ({
    get shifter() { const m = S.metrics || {}, v = S.view || {}; return { ...m, render: v.render, palette: v.palette, three: v.three, calls: v.calls, triangles: v.triangles, load: S.load, controls: state.ctlNow,
      knobs: { beat: params.beatKnob, pace: params.paceKnob, relief: params.reliefKnob, colour: params.colourKnob } }; },
  }),
};
