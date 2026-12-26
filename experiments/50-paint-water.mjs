// 50 · Paint Water: Paint Pour (24) made again as a real fluid, scene.html?s=50-paint-water. Paint is poured into a
// pool of water under a lamp. Raw WebGL2, full-screen passes (a field: the skill's section 1a).
// The look (.claude/skills/webgl-scene/SKILL.md, section 1; the scene's page, docs/scenes/50-paint-water.md):
//   reference  glossy acrylic poured into a tiled pool at night under one lamp: the paint marbles with the old
//              paint, thins, sinks and fades
//   palette    teal water (tile about #4DA2AD before light) as the ground; four paint sets of five, the first 24's:
//              #C4121F, #4FD3E8, #F2D21F, #E8409A and cream #F6EFE2
//   light      one warm lamp (glints, caustics on the floor, shadows of the paint and the stream) and a dim cool
//              window in the reflections; the highlights are the glints
//   motion     beat: the pour gushes and a ring of waves leaves it; bar: the paint changes, a thin ring of another
//              at its end; four bars: the pour moves; eight bars: the order of the paints changes
//   kick       moves paint and water, never the frame's brightness; with no beat the pour and the stirring go on,
//              and the music's own kicks strike the waves
// The passes:
//   velocity   a stable-fluids solver on a coarse grid: slow stirring (curl noise), a jet where the pour lands
//   paint      optical density × amount, and the amount: moved by the velocity, and pushed outward by each source with
//              24's exact marbling step, so rings stay crisp and no area is lost; it thins with time
//   sunk       what the paint loses sinks: a soft cloud under the surface that fades in its turn
//   waves      the wave equation, struck by the pour, the drops and the kick
//   surface    waves + small ambient ripples, their slope, and the light the slopes gather on the floor (caustics)
//   pool       the picture: camera, refraction, floor, sunk paint, paint film with a raised edge, reflections, the stream
// The kick never drives the frame's brightness: it makes the pour gush (rings move out) and strikes a ring of waves.
import * as M from './50-paint-water-math.mjs';

const VS = `#version 300 es
out vec2 vUv;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const NS = 8;   // sources a step
const f3 = a => a.map(x => (Number.isInteger(x) ? x + '.0' : String(x))).join(', ');
const HEAD = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
const vec2 P0 = vec2(${f3([M.POOL.x0, M.POOL.z0])}), PS = vec2(${f3([M.POOL.w, M.POOL.d])});
vec2 toW(vec2 uv) { return P0 + uv * PS; }
vec2 toUv(vec2 w) { return (w - P0) / PS; }
float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
`;

const VEL_FS = HEAD + `
uniform sampler2D uVel; uniform float uDt, uStir, uTime; uniform vec2 uSeed;
uniform vec4 uJet[4];   // x, z, radius, on
uniform vec2 uJetV[4];
float psi(vec2 p) { return vnoise(p * 0.85 + uSeed + vec2(uTime * 0.05, 0.0)) + 0.45 * vnoise(p * 1.9 - uSeed + vec2(0.0, uTime * 0.09)); }
void main() {
  vec2 w = toW(vUv), v = texture(uVel, vUv).xy;
  vec2 b = vUv - 0.5 * uDt * v / PS; v = texture(uVel, b).xy;
  v = texture(uVel, vUv - uDt * v / PS).xy;
  float e = 0.03;
  vec2 t = vec2(psi(w + vec2(0, e)) - psi(w - vec2(0, e)), psi(w - vec2(e, 0)) - psi(w + vec2(e, 0))) / (2.0 * e);
  v += (t * uStir - v) * (1.0 - exp(-0.55 * uDt));
  for (int i = 0; i < 4; i++) if (uJet[i].w > 0.0) { vec2 d = w - uJet[i].xy; v += (uJetV[i] - v) * uJet[i].w * exp(-dot(d, d) / (uJet[i].z * uJet[i].z)); }
  vec2 q = smoothstep(vec2(0.0), vec2(0.04), vUv) * smoothstep(vec2(0.0), vec2(0.04), 1.0 - vUv);
  o = vec4(v * q.x * q.y, 0.0, 1.0);
}`;
const DIV_FS = HEAD + `
uniform sampler2D uVel; uniform vec2 uPx;
void main() { vec2 h = PS * uPx * 2.0;
  o = vec4((texture(uVel, vUv + vec2(uPx.x, 0)).x - texture(uVel, vUv - vec2(uPx.x, 0)).x) / h.x + (texture(uVel, vUv + vec2(0, uPx.y)).y - texture(uVel, vUv - vec2(0, uPx.y)).y) / h.y, 0, 0, 1); }`;
const JAC_FS = HEAD + `
uniform sampler2D uP, uDiv; uniform vec2 uPx;
void main() { float h = PS.x * uPx.x;
  o = vec4(0.25 * (texture(uP, vUv + vec2(uPx.x, 0)).x + texture(uP, vUv - vec2(uPx.x, 0)).x + texture(uP, vUv + vec2(0, uPx.y)).x + texture(uP, vUv - vec2(0, uPx.y)).x - h * h * texture(uDiv, vUv).x), 0, 0, 1); }`;
const GRAD_FS = HEAD + `
uniform sampler2D uP, uVel; uniform vec2 uPx;
void main() { vec2 h = PS * uPx * 2.0;
  o = vec4(texture(uVel, vUv).xy - vec2(texture(uP, vUv + vec2(uPx.x, 0)).x - texture(uP, vUv - vec2(uPx.x, 0)).x, texture(uP, vUv + vec2(0, uPx.y)).x - texture(uP, vUv - vec2(0, uPx.y)).x) / h, 0, 1); }`;

// the paint: trace back through the sources (24's exact step), then the velocity; Catmull-Rom so that edges stay sharp
const PAINT_FS = HEAD + `
uniform sampler2D uPaint, uVel; uniform vec2 uPx; uniform float uDt, uTau, uTime;
uniform vec4 uSrc[${NS}];   // x, z, area this step, 1 on
uniform vec3 uSrcD[${NS}];
vec4 cubic(vec2 uv) {   // 9 taps for 16 (bilinear), held between the four nearest texels so that it never rings
  vec2 s = uv / uPx - 0.5, i = floor(s), f = s - i;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t0 = (i - 0.5) * uPx, t3 = (i + 2.5) * uPx, t12 = (i + 0.5 + w2 / w12) * uPx;
  vec4 r = (texture(uPaint, vec2(t0.x, t0.y)) * w0.x + texture(uPaint, vec2(t12.x, t0.y)) * w12.x + texture(uPaint, vec2(t3.x, t0.y)) * w3.x) * w0.y
         + (texture(uPaint, vec2(t0.x, t12.y)) * w0.x + texture(uPaint, vec2(t12.x, t12.y)) * w12.x + texture(uPaint, vec2(t3.x, t12.y)) * w3.x) * w12.y
         + (texture(uPaint, vec2(t0.x, t3.y)) * w0.x + texture(uPaint, vec2(t12.x, t3.y)) * w12.x + texture(uPaint, vec2(t3.x, t3.y)) * w3.x) * w3.y;
  ivec2 k = ivec2(i), m = textureSize(uPaint, 0) - 1;
  vec4 a = texelFetch(uPaint, clamp(k, ivec2(0), m), 0), b = texelFetch(uPaint, clamp(k + ivec2(1, 0), ivec2(0), m), 0), c = texelFetch(uPaint, clamp(k + ivec2(0, 1), ivec2(0), m), 0), d = texelFetch(uPaint, clamp(k + 1, ivec2(0), m), 0);
  return clamp(r, min(min(a, b), min(c, d)), max(max(a, b), max(c, d)));
}
void main() {
  vec2 w = toW(vUv); vec4 fresh = vec4(0.0); float isNew = 0.0;
  for (int i = 0; i < ${NS}; i++) {
    if (uSrc[i].w < 0.5) continue;
    vec2 d = w - uSrc[i].xy; float R2 = uSrc[i].z / 3.14159265, r2 = dot(d, d);
    float R = sqrt(R2), a = clamp((R - sqrt(r2)) / (PS.y * uPx.y) + 0.5, 0.0, 1.0);
    if (a > isNew) { isNew = a; fresh = vec4(uSrcD[i], 1.0); }
    w = uSrc[i].xy + d * sqrt(max(0.0, 1.0 - R2 / max(r2, 1e-7)));
  }
  vec2 uv = toUv(w), v = texture(uVel, uv).xy;
  v = texture(uVel, uv - 0.5 * uDt * v / PS).xy;
  vec4 c = cubic(uv - uDt * v / PS);
  // it thins unevenly, so that old paint breaks into veils before it goes
  float n = vnoise(w * 2.6 + vec2(uTime * 0.06, 3.0)) * 0.65 + vnoise(w * 7.0 - vec2(1.0, uTime * 0.09)) * 0.35;
  float k = (0.35 + 2.4 * n * n) * mix(1.7, 1.0, smoothstep(0.15, 0.6, c.a));
  c *= exp(-uDt / uTau * k);
  vec2 q = smoothstep(vec2(0.0), vec2(0.03), vUv) * smoothstep(vec2(0.0), vec2(0.03), 1.0 - vUv);
  o = mix(c, fresh, isNew) * mix(1.0 - 4.0 * uDt, 1.0, q.x * q.y);
  if (o.a < 0.002) o = vec4(0.0);
}`;
const SUNK_FS = HEAD + `
uniform sampler2D uSunk, uPaint, uVel; uniform vec2 uPx; uniform float uDt, uTau;
void main() {
  vec2 v = texture(uVel, vUv).xy, p = vUv - uDt * 0.6 * v / PS, e = uPx * 1.1;
  vec4 c = texture(uSunk, p), b = 0.25 * (texture(uSunk, p + vec2(e.x, 0)) + texture(uSunk, p - vec2(e.x, 0)) + texture(uSunk, p + vec2(0, e.y)) + texture(uSunk, p - vec2(0, e.y)));
  c = mix(c, b, 1.0 - exp(-10.0 * uDt)) * exp(-uDt / (0.9 * uTau));
  o = c + texture(uPaint, vUv) * uDt / uTau * 1.7;
}`;
const WAVE_FS = HEAD + `
uniform sampler2D uW; uniform vec2 uPx; uniform float uK, uDamp;
uniform vec4 uHit[${NS}];   // x, z, radius, height added
void main() {
  vec2 c = texture(uW, vUv).xy; vec2 w = toW(vUv);
  float l = texture(uW, vUv + vec2(uPx.x, 0)).x + texture(uW, vUv - vec2(uPx.x, 0)).x + texture(uW, vUv + vec2(0, uPx.y)).x + texture(uW, vUv - vec2(0, uPx.y)).x - 4.0 * c.x;
  vec2 q = smoothstep(vec2(0.0), vec2(0.08), vUv) * smoothstep(vec2(0.0), vec2(0.08), 1.0 - vUv);
  float vel = (c.x - c.y) * uDamp * mix(0.93, 1.0, q.x * q.y);
  float h = c.x + vel + uK * l;
  for (int i = 0; i < ${NS}; i++) if (uHit[i].w != 0.0) { float r = distance(w, uHit[i].xy) / uHit[i].z; h += uHit[i].w * (1.0 - r * r) * exp(-r * r); }
  o = vec4(h * 0.9999, c.x, 0, 1);
}`;
// slope of the surface, and the light it gathers on the floor: 1/|det| of the map from surface to floor
const AMBIENT = `
uniform float uTime;
float ambient(vec2 p) {
  float t = uTime; p += 0.12 * vec2(sin(p.y * 2.1 + t * 0.5), cos(p.x * 1.7 - t * 0.4));
  float a = sin(dot(p, vec2(3.1, 5.3)) + t * 1.3) * 0.0052 + sin(dot(p, vec2(-6.7, 4.1)) + t * 1.7) * 0.0032 + sin(dot(p, vec2(9.3, 7.9)) - t * 2.3) * 0.0017;
  return a + (vnoise(p * 5.0 + vec2(t * 0.35, -t * 0.22)) + 0.5 * vnoise(p * 9.0 - vec2(t * 0.4, t * 0.31))) * 0.0085;
}`;
const SURF_FS = HEAD + AMBIENT + `
uniform sampler2D uW; uniform vec2 uPx;
float H(vec2 uv) { return texture(uW, uv).x + ambient(toW(uv)); }
void main() {
  vec2 e = uPx, h = PS * e; float c = H(vUv), a = H(vUv + vec2(e.x, 0)), b = H(vUv - vec2(e.x, 0)), d = H(vUv + vec2(0, e.y)), f = H(vUv - vec2(0, e.y));
  float xx = (a + b - 2.0 * c) / (h.x * h.x), zz = (d + f - 2.0 * c) / (h.y * h.y);
  float xz = (H(vUv + e) + H(vUv - e) - H(vUv + vec2(e.x, -e.y)) - H(vUv + vec2(-e.x, e.y))) / (4.0 * h.x * h.y);
  const float D = 0.22;
  float det = (1.0 + D * xx) * (1.0 + D * zz) - D * D * xz * xz;
  o = vec4(c, (a - b) / (2.0 * h.x), (d - f) / (2.0 * h.y), min(1.0 / max(abs(det), 0.14), 7.0));
}`;

const POOL_FS = HEAD + `
uniform sampler2D uPaint, uSunk, uSurf; uniform vec2 uPaintPx;
uniform vec3 uEye, uFwd, uRight, uUp; uniform float uFocal, uNear, uAspect, uLight, uTime;
uniform vec4 uStream;       // x, z, lowest, highest
uniform float uStreamR;
uniform vec4 uBand[4];      // the stream's paints by height: rgb (linear), from this height up
uniform vec4 uDrop[2];      // x, height, z, radius
uniform vec3 uDropC[2];
uniform vec3 uL;
const vec3 LAMP = vec3(1.0, 0.86, 0.66), COOL = vec3(0.62, 0.85, 1.0);
const float DEPTH = 0.62;
// the room the wet things reflect: near dark, one warm lamp with a halo, one cool window
vec3 env(vec3 d) {
  float up = clamp(d.y, 0.0, 1.0), a = max(dot(d, uL), 0.0);
  vec3 c = mix(vec3(0.012, 0.030, 0.045), vec3(0.035, 0.085, 0.12), up);
  vec2 w = d.xz / max(d.y, 0.06) - vec2(-0.95, 0.75); w = abs(w) - vec2(0.26, 0.42);
  float win = smoothstep(0.07, -0.07, max(w.x, w.y)) * step(0.0, d.y);
  c += COOL * win * 1.5;
  c += LAMP * uLight * (46.0 * smoothstep(0.9945, 0.9985, a) + 2.2 * pow(a, 90.0) + 0.35 * pow(a, 10.0));
  return c;
}
float fres(float c) { float k = 1.0 - clamp(c, 0.0, 1.0); return 0.03 + 0.97 * k * k * k * k * k; }
vec3 bandAt(float y) { vec3 c = uBand[0].rgb; for (int i = 1; i < 4; i++) c = mix(c, uBand[i].rgb, smoothstep(-0.02, 0.02, y - uBand[i].a)); return c; }
vec3 gloss(vec3 col, vec3 n, vec3 rd) {
  float dif = max(dot(n, uL), 0.0), wrap = 0.5 + 0.5 * dot(n, uL);
  return col * (0.16 + (0.34 * wrap + 0.75 * dif) * LAMP * uLight * 1.05) + env(reflect(rd, n)) * fres(-dot(rd, n)) * 1.3;
}
// the falling stream and the drops, seen along a ray; a: how much of the pixel it covers
vec4 falling(vec3 ro, vec3 rd, float soft) {
  vec4 r = vec4(0.0);
  if (uStream.w > uStream.z) {
    float l2 = dot(rd.xz, rd.xz); vec2 g = ro.xz - uStream.xy;
    float t = -dot(g, rd.xz) / max(l2, 1e-5), y = ro.y + rd.y * t;
    g -= 0.014 * vec2(sin(y * 5.0 + uTime * 7.0), cos(y * 4.0 + uTime * 6.0)) * smoothstep(0.0, 0.6, y);
    t = -dot(g, rd.xz) / max(l2, 1e-5); y = ro.y + rd.y * t;
    vec2 m = g + rd.xz * t; float dist = length(m);
    float foot = exp(-max(y, 0.0) * 11.0);
    float R = uStreamR * (0.72 + 0.16 * min(y, 4.0) + 1.5 * foot + 0.06 * sin(y * 11.0 + uTime * 21.0));
    // rounded ends while it starts and stops
    float yb = y - uStream.z, yt = uStream.w - y, end = min(uStream.z > 0.0 ? yb : 9.0, yt);
    R *= sqrt(clamp(end / 0.12, 0.0, 1.0));
    float a = clamp((R - dist) / max(soft * t, 1e-5) + 0.5, 0.0, 1.0) * step(0.0, t) * step(uStream.z - 0.001, y) * step(y, uStream.w) * step(0.0005, R);
    if (a > 0.0) {
      // a ray straight down (rd.xz 0, the foot seen in a reflection) has no side: the guards keep it finite
      vec2 dir = rd.xz * inversesqrt(max(l2, 1e-10)), side = vec2(-dir.y, dir.x); float s = clamp(dot(m, side) / max(R, 1e-4), -1.0, 1.0);
      vec3 n = normalize(vec3(side * s - dir * sqrt(1.0 - s * s), 0.0).xzy + vec3(0.0, 0.10 + foot, 0.0));
      r = vec4(gloss(bandAt(y), n, rd), a);
    }
  }
  for (int i = 0; i < 2; i++) if (uDrop[i].w > 0.0) {
    vec3 q = ro - uDrop[i].xyz; q.y *= 0.72; vec3 d = rd; d.y *= 0.72;
    float dd = dot(d, d), t = -dot(q, d) / dd; vec3 m = q + d * t; float dist = length(m), R = uDrop[i].w, a = clamp((R - dist) / max(soft * t, 1e-5) + 0.5, 0.0, 1.0);
    if (a > 0.0 && t > 0.0) { vec3 n = normalize(m - normalize(d) * sqrt(max(R * R - dist * dist, 0.0)));
      vec3 c = gloss(uDropC[i], n, rd); r = vec4(mix(r.rgb, c, a), max(r.a, a)); }
  }
  return r;
}
vec4 paintAt(vec2 w) { vec2 uv = toUv(w); return any(greaterThan(abs(uv - 0.5), vec2(0.5))) ? vec4(0.0) : texture(uPaint, uv); }
vec3 hue(vec4 p) { return exp(-p.rgb / max(p.a, 1e-3)); }
float film(vec4 p) { return smoothstep(0.10, 0.62, p.a) + 0.16 * smoothstep(0.1, 0.5, p.a) * dot(hue(p), vec3(0.3, 0.5, 0.2)); }
void main() {
  vec2 q = (vUv * 2.0 - 1.0) * vec2(uAspect, 1.0);
  vec3 rd = normalize(uFwd * uFocal + uRight * q.x + uUp * q.y);
  float soft = 2.0 * fwidth(q.y) / uFocal * 0.5;
  float t = uEye.y / max(-rd.y, 0.02); vec3 p = uEye + rd * t;
  vec2 uv = toUv(p.xz); vec4 S = texture(uSurf, uv);
  float far = smoothstep(4.0, 7.0, t * uNear);
  vec4 P = paintAt(p.xz); float amt = P.a, cover = smoothstep(0.12, 0.66, amt);
  vec3 col = hue(P);
  // slopes: the water's, calmer under paint, and the paint film's own raised edge at two widths
  vec2 sl = S.yz * mix(1.0, 0.62, cover) * (1.0 - 0.6 * far);
  if (amt > 0.004) {
    vec2 e = uPaintPx * PS;
    for (int i = 0; i < 2; i++) { vec2 k = e * (i == 0 ? 1.7 : 5.0); float g = i == 0 ? 0.0036 : 0.0105;
      sl += g * vec2(film(paintAt(p.xz + vec2(k.x, 0))) - film(paintAt(p.xz - vec2(k.x, 0))), film(paintAt(p.xz + vec2(0, k.y))) - film(paintAt(p.xz - vec2(0, k.y)))) / (2.0 * k.x) * 0.55; }
  }
  sl = clamp(sl, -1.6, 1.6);
  vec3 n = normalize(vec3(-sl.x, 1.0, -sl.y)), nw = normalize(vec3(-S.y, 1.0, -S.z));
  // the lamp's pool of light on the water
  vec2 lc = (p.xz - vec2(0.05, 0.25)) * vec2(0.50, 0.62); float spot = exp(-dot(lc, lc) * 0.9);

  // through the water to the floor
  vec3 rf = refract(rd, nw, 1.0 / 1.33); vec2 st = rf.xz / max(-rf.y, 0.2);
  vec2 fl = p.xz + st * DEPTH; vec2 Lr = uL.xz / uL.y * 0.62;
  vec4 Sf = texture(uSurf, toUv(fl + Lr * DEPTH));
  float ca = Sf.w * 0.6 + 0.4 * texture(uSurf, toUv(fl + Lr * DEPTH + 0.02)).w;
  vec4 sh = paintAt(fl + Lr * DEPTH); float shade = 1.0 - 0.80 * smoothstep(0.1, 0.8, sh.a);
  vec2 tl = abs(fract(fl * 2.5) - 0.5), tw = fwidth(fl * 2.5) + 0.012; float grout = max(smoothstep(0.5 - tw.x - 0.016, 0.5 - 0.010, tl.x), smoothstep(0.5 - tw.y - 0.016, 0.5 - 0.010, tl.y));
  vec3 tile = mix(vec3(0.075, 0.36, 0.42), vec3(0.055, 0.29, 0.37), h21(floor(fl * 2.5)));
  tile = mix(tile, vec3(0.19, 0.50, 0.52), 0.55 * grout * (1.0 - far));
  float fspot = exp(-dot((fl - vec2(0.05, 0.25)) * vec2(0.50, 0.62), (fl - vec2(0.05, 0.25)) * vec2(0.50, 0.62)) * 0.9);
  vec3 water = tile * (0.09 + uLight * fspot * shade * LAMP * (0.10 + 0.62 * pow(ca, 1.25)) * mix(vec3(1.0), hue(sh) * 1.4, 0.5 * smoothstep(0.0, 0.3, sh.a)));
  water *= exp(-vec3(0.85, 0.16, 0.10) * DEPTH * length(vec3(st.x, 1.0, st.y)));
  // the sunk paint: three looks into its depth
  for (int i = 2; i >= 0; i--) {
    float z = DEPTH * (0.18 + 0.26 * float(i)); vec2 w = p.xz + st * z, u = toUv(w);
    vec4 s = texture(uSunk, u); if (any(greaterThan(abs(u - 0.5), vec2(0.5)))) s = vec4(0.0);
    vec3 h = exp(-s.rgb / max(s.a, 1e-3)); float a = 1.0 - exp(-2.2 * s.a / (1.0 + 0.4 * float(i)));
    float cl = texture(uSurf, toUv(w + Lr * z)).w;
    water = mix(water, h * (0.10 + uLight * spot * LAMP * (0.28 + 0.16 * cl)) * exp(-vec3(0.8, 0.15, 0.1) * z), a * 0.72);
  }
  // paint on the surface: thin paint tints the water, thick paint covers it
  water *= mix(vec3(1.0), col * 1.25, smoothstep(0.0, 0.35, amt) * 0.75);
  float dif = max(dot(n, uL), 0.0);
  vec3 body = col * (0.10 + uLight * LAMP * (0.18 + 0.98 * dif) * (0.22 + 0.86 * spot));
  // the stream's shadow lies away from the lamp
  if (uStream.w > uStream.z) { vec2 a = p.xz - uStream.xy, dl = -normalize(uL.xz); float k = dot(a, dl), hgt = k * uL.y / length(uL.xz);
    float dd = length(a - dl * k); float s = smoothstep(uStreamR * 1.1 + 0.10 * k, uStreamR * 0.4 - 0.02 * k, dd) * step(0.0, k) * smoothstep(1.6, 0.0, k) * step(uStream.z, hgt) * step(hgt, uStream.w);
    body *= 1.0 - 0.5 * s; water *= 1.0 - 0.3 * s; }
  vec3 c = mix(water, body, cover);
  float F = fres(-dot(rd, n)); vec3 rr = reflect(rd, n); rr.y = abs(rr.y);
  vec3 ref = env(rr); vec4 fr = falling(p, rr, soft * 2.0); ref = mix(ref, fr.rgb, fr.a);
  c += ref * F * (1.0 - 0.75 * far) + fr.rgb * fr.a * 0.10 * cover;
  c = mix(c, vec3(0.006, 0.020, 0.030), far * 0.9);
  vec4 s = falling(uEye, rd, soft); c = mix(c, s.rgb, s.a);
  o = vec4(max(c, 0.0), 1.0);
}`;
const DOWN_FS = HEAD + `
uniform sampler2D uT; uniform vec2 uPx; uniform float uKnee;
void main() { vec3 c = 0.25 * (min(texture(uT, vUv + uPx * vec2(1, 1)).rgb, 20.0) + min(texture(uT, vUv + uPx * vec2(-1, 1)).rgb, 20.0) + min(texture(uT, vUv + uPx * vec2(1, -1)).rgb, 20.0) + min(texture(uT, vUv + uPx * vec2(-1, -1)).rgb, 20.0));
  if (uKnee > 0.0) { float m = max(c.r, max(c.g, c.b)); c *= smoothstep(uKnee, uKnee * 3.0, m); }
  o = vec4(c, 1.0); }`;
const UP_FS = HEAD + `
uniform sampler2D uT, uAdd; uniform vec2 uPx;
void main() { vec3 c = vec3(0.0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture(uT, vUv + uPx * vec2(x, y)).rgb * float((2 - abs(x)) * (2 - abs(y)));
  o = vec4(c / 16.0 * 0.7 + texture(uAdd, vUv).rgb, 1.0); }`;
const FINAL_FS = HEAD + `
uniform sampler2D uT, uBloom; uniform float uExposure, uOpacity, uFrame;
void main() {
  vec3 c = (texture(uT, vUv).rgb + texture(uBloom, vUv).rgb * 0.16) * uExposure;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = max(mix(vec3(l), c, 1.10), 0.0);
  // a shoulder on the brightest channel, all three scaled together: paints keep their hue; far above it, towards white
  float m = max(c.r, max(c.g, c.b)), k = m <= 0.6 ? m : 0.6 + 0.4 * (1.0 - exp(-(m - 0.6) / 0.4)); c *= k / max(m, 1e-4);
  c = mix(c, vec3(k), 0.85 * smoothstep(1.2, 4.0, m));
  vec2 v = (vUv - 0.5) * vec2(1.05, 0.95); c *= 1.0 - 0.75 * smoothstep(0.30, 0.85, length(v));
  c = mix(12.92 * c, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  o = vec4(clamp(c * uOpacity + (h21(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0, 0.0, 1.0), 1.0);
}`;
const SRC = { vel: VEL_FS, div: DIV_FS, jac: JAC_FS, grad: GRAD_FS, paint: PAINT_FS, sunk: SUNK_FS, wave: WAVE_FS, surf: SURF_FS, pool: POOL_FS, down: DOWN_FS, up: UP_FS, final: FINAL_FS };
const VEL = [240, 160], WAVE = [432, 288], SURF = [864, 576], JACOBI = 14, STEP = 1 / 60;
const LAMP_DIR = (v => { const l = Math.hypot(...v); return v.map(x => x / l); })([0.42, 0.80, 0.70]);

export function createScene() {
  let gl = null, W = 0, H = 0, progs = null, T = null, sim = null, scale = 0.75, detail = 1536;
  let texs = new Set(), fbos = new Set();
  const fresh = () => ({ seed: 1, frames: 0, time: 0, lastT: null, acc: 0, beats: null, warmed: false, palette: 0, kicks: [], queue: [], hits: [], pending: 0, view: {}, metrics: {}, triggerLog: [], drops: 0, splashes: 0, rinse: 0, kickN: 0, energyN: 0 });
  let st = fresh();

  function compile(fs, name) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); gl.deleteProgram(p); throw new Error(`50 paint water ${name} shader: ${log}`); }
      gl.attachShader(p, s); gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error(`50 paint water ${name} link: ${log}`); }
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace(/\[0\]$/, '')] = { at: gl.getUniformLocation(p, a.name), type: a.type }; }
    return { p, u };
  }
  function target(w, h, wrap = gl.CLAMP_TO_EDGE, fmt = [gl.RGBA16F, gl.RGBA]) {
    const t = gl.createTexture(); texs.add(t); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt[0], w, h, 0, fmt[1], gl.HALF_FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const f = gl.createFramebuffer(); fbos.add(f); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (ok) { gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, null);
    if (!ok) { free({ t, f }); throw new Error(`50 paint water: framebuffer ${w}x${h} incomplete`); }
    return { t, f, w, h };
  }
  const free = x => { if (x) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); texs.delete(x.t); fbos.delete(x.f); } };
  const pair = (...a) => ({ a: target(...a), b: target(...a), swap() { [this.a, this.b] = [this.b, this.a]; } });
  // one full-screen pass: textures by {t}, numbers, vectors and arrays by the uniform's own type
  function pass(name, out, vals) {
    const { p, u } = progs[name]; gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.f); gl.viewport(0, 0, out.w, out.h);
    let unit = 0;
    for (const [k, v] of Object.entries(vals)) {
      const q = u[k]; if (!q) continue;
      if (q.type === gl.SAMPLER_2D) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v.t); gl.uniform1i(q.at, unit++); }
      else if (q.type === gl.FLOAT) gl.uniform1f(q.at, v);
      else if (q.type === gl.FLOAT_VEC2) gl.uniform2fv(q.at, v);
      else if (q.type === gl.FLOAT_VEC3) gl.uniform3fv(q.at, v);
      else gl.uniform4fv(q.at, v);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const px = x => [1 / x.w, 1 / x.h];
  function cleanState() {
    for (const k of [gl.DEPTH_TEST, gl.BLEND, gl.SCISSOR_TEST, gl.CULL_FACE, gl.STENCIL_TEST]) gl.disable(k);
    gl.colorMask(true, true, true, true); gl.bindVertexArray(null);
  }
  function freeAll() {
    if (!gl) return;
    for (const t of texs) gl.deleteTexture(t);
    for (const f of fbos) gl.deleteFramebuffer(f);
    for (const p of Object.values(progs || {})) gl.deleteProgram(p.p);
    texs = new Set(); fbos = new Set(); progs = null; T = null; sim = null;
  }
  function resize(w, h) {
    if (!gl || !(w > 0 && h > 0) || (T && W === w && H === h && T.scale === scale)) return;
    // the new targets first; only when all are made do they replace the old ones, and W, H become the size they were
    // made for. A target that fails frees what was made and throws, so the old size and targets stay. frame() sizes
    // from the drawing buffer, not from W, H: the host resizes the canvas once and calls resize() once, so after a
    // failure each frame tries again and throws, and the host's loop reports it to panic.js (3 in a second: the calm
    // fallback)
    const rw = Math.max(8, Math.round(w * scale)), rh = Math.max(8, Math.round(h * scale)), made = [];
    const make = (...a) => { const x = target(...a); made.push(x); return x; };
    let next;
    try {
      next = { scale, scene: make(rw, rh), down: [], up: [] };
      for (let i = 1; i <= 5; i++) { const a = [Math.max(2, rw >> i), Math.max(2, rh >> i)]; next.down.push(make(...a)); if (i < 5) next.up.push(make(...a)); }
    } catch (e) { made.forEach(free); throw e; }
    if (T) [T.scene, ...T.down, ...T.up].forEach(free);
    T = next; W = w; H = h;
  }
  function init(g, { width, height, seed = 1, renderScale = 0.75, paintSize = 1536 }) {
    gl = g; st = fresh(); st.seed = Math.max(1, Math.round(+seed) || 1); scale = M.clamp(+renderScale || 0.75, 0.25, 1); detail = M.clamp(Math.round(+paintSize) || 1536, 384, 2048);
    try {
      if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('50 paint water: needs float render targets');
      progs = {}; for (const [k, s] of Object.entries(SRC)) progs[k] = compile(s, k);
      cleanState();
      const ph = Math.round(detail / 1.5), rg = [gl.RG16F, gl.RG];
      sim = { vel: pair(...VEL, gl.CLAMP_TO_EDGE, rg), p: pair(...VEL, gl.CLAMP_TO_EDGE, rg), div: target(...VEL, gl.CLAMP_TO_EDGE, rg), paint: pair(detail, ph), sunk: pair(detail >> 2, ph >> 2), wave: pair(...WAVE, gl.CLAMP_TO_EDGE, rg), surf: target(...SURF, gl.MIRRORED_REPEAT) };
      resize(width, height);
    } catch (e) { freeAll(); gl = null; throw e; }
  }
  function dispose() { freeAll(); gl = null; W = H = 0; }
  function clearSim() { for (const x of [sim.vel.a, sim.vel.b, sim.p.a, sim.p.b, sim.paint.a, sim.paint.b, sim.sunk.a, sim.sunk.b, sim.wave.a, sim.wave.b]) { gl.bindFramebuffer(gl.FRAMEBUFFER, x.f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } }
  function reset() { const keep = { seed: st.seed, palette: st.palette, triggerLog: st.triggerLog }; st = { ...fresh(), ...keep }; }

  // the uniform arrays, made once and filled each step
  const U = { J: new Float32Array(16), V: new Float32Array(8), S: new Float32Array(NS * 4), D: new Float32Array(NS * 3), A: new Float32Array(NS * 4), Z: new Float32Array(NS * 4) };
  const dens = i => M.DENSITIES[st.palette][i];
  const seedV = () => [M.rnd(st.seed, 1, 51) * 40, M.rnd(st.seed, 2, 52) * 40];
  function flow(dt, stir, jets) {
    const { J, V } = U; J.fill(0); V.fill(0);
    jets.slice(0, 4).forEach((j, i) => { J.set([j.x, j.z, j.r, Math.min(1, j.k * dt)], i * 4); V.set([j.vx, j.vz], i * 2); });
    pass('vel', sim.vel.b, { uVel: sim.vel.a, uDt: dt, uStir: stir, uTime: st.time, uSeed: seedV(), uJet: J, uJetV: V }); sim.vel.swap();
    pass('div', sim.div, { uVel: sim.vel.a, uPx: px(sim.div) });
    for (let i = 0; i < JACOBI; i++) { pass('jac', sim.p.b, { uP: sim.p.a, uDiv: sim.div, uPx: px(sim.div) }); sim.p.swap(); }
    pass('grad', sim.vel.b, { uP: sim.p.a, uVel: sim.vel.a, uPx: px(sim.div) }); sim.vel.swap();
  }
  function lay(dt, tau, sources) {
    const { S, D } = U; S.fill(0); D.fill(0);
    sources.slice(0, NS).forEach((s, i) => { S.set([s.x, s.z, s.area, 1], i * 4); D.set(s.d, i * 3); });
    pass('paint', sim.paint.b, { uPaint: sim.paint.a, uVel: sim.vel.a, uPx: px(sim.paint.a), uDt: dt, uTau: tau, uTime: st.time, uSrc: S, uSrcD: D }); sim.paint.swap();
    pass('sunk', sim.sunk.b, { uSunk: sim.sunk.a, uPaint: sim.paint.a, uVel: sim.vel.a, uPx: px(sim.sunk.a), uDt: dt, uTau: tau }); sim.sunk.swap();
  }
  function waves(hits) {
    const { A } = U; A.fill(0); hits.slice(0, NS).forEach((h, i) => A.set([h.x, h.z, h.r, h.h], i * 4));
    const dx = M.POOL.w / WAVE[0], c = 0.95, dt = STEP / 2, uK = (c * dt / dx) ** 2;
    for (let i = 0; i < 2; i++) { pass('wave', sim.wave.b, { uW: sim.wave.a, uPx: px(sim.wave.a), uK, uDamp: Math.exp(-1.5 * dt), uHit: i ? U.Z : A }); sim.wave.swap(); }
  }
  // a pool that has been poured into already: a scene must look right in its first second
  function warm(stir) {
    clearSim(); const s = st.seed;
    for (let i = 0; i < 40; i++) flow(0.1, stir, []);
    for (let i = 0; i < 46; i++) {
      const src = [];
      if (i % 2 === 0 && i < 40) { const big = i < 20, r = big ? M.lerp(0.25, 0.5, M.rnd(s, i, 71)) : M.lerp(0.06, 0.22, M.rnd(s, i, 72)), g = Math.floor(i / 8);
        const cx = M.lerp(-1.4, 1.4, M.rnd(s, g, 73)), cz = M.lerp(-0.6, 1.2, M.rnd(s, g, 74));
        src.push({ x: cx + (M.rnd(s, i, 75) - 0.5) * 0.35, z: cz + (M.rnd(s, i, 76) - 0.5) * 0.3, area: Math.PI * r * r, d: dens(Math.floor(M.rnd(s, i, 77) * 5)) }); }
      st.time += 0.1; flow(0.1, stir * 1.6, []); lay(0.1, 14, src);
    }
  }

  function press(slot, holdMs = 0, now = performance.now()) {
    st.triggerLog.push({ t: now, slot: `trigger${slot}` }); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot === 1) { st.pending++; return true; }
    if (slot === 2) { st.palette = (st.palette + 1) % M.PALETTES.length; return true; }
    if (slot === 3) { st.rinse = 1.6; return true; }
    return false;
  }
  function step(C, b, pour) {
    st.time += STEP; const src = [], jets = [], hits = st.hits.splice(0, NS);
    const env = M.kickEnv(st.kicks.map(t => st.time - t)), kick = Math.min(1.5, C.g * (C.w * env + (1 - C.w) * C.eKick));
    const a = st.time * 0.9 + pour.n * 2.4;
    if (pour.on) {
      const wob = [0.016 * Math.sin(st.time * 9.1), 0.016 * Math.cos(st.time * 7.7)];
      src.push({ x: pour.x + wob[0], z: pour.z + wob[1], area: C.rate * STEP * (1 + M.BEAT.GUSH * kick), d: dens(M.paintAt(b, st.seed, C.bpb)) });
      jets.push({ x: pour.x + 0.10 * Math.cos(a), z: pour.z + 0.10 * Math.sin(a), r: 0.13, k: 2.2, vx: 0.55 * Math.cos(a), vz: 0.55 * Math.sin(a) });
      hits.push({ x: pour.x + wob[0] * 2, z: pour.z + wob[1] * 2, r: 0.05, h: 0.0011 * Math.sin(st.time * 31) });
    }
    // released drops let their area out over a tenth of a second
    for (const q of st.queue) { const d = Math.min(q.left, Math.max(q.area * 0.16, q.left * 0.25)); q.left -= d; src.push({ x: q.x, z: q.z, area: d, d: q.d }); }
    st.queue = st.queue.filter(q => q.left > q.area * 0.01);
    flow(STEP, C.stir, jets);
    lay(STEP, st.rinse > 0 ? 0.45 : C.tau, src); st.rinse = Math.max(0, st.rinse - STEP);
    waves(hits);
    st.kick = kick;
  }

  function frame({ target: tgt = null, t, beats, bpb = 4, bpm = 120, controls: ctl = {}, beatWeight, energy, kicks = [] }) {
    if (!gl) return;
    const fw = tgt ? tgt.width : gl.drawingBufferWidth || W, fh = tgt ? tgt.height : gl.drawingBufferHeight || H; resize(fw, fh); cleanState();
    const b = Number.isFinite(beats) ? beats : 0, sec = 60 / bpm, seed = st.seed;
    const C = { g: M.clamp(Number.isFinite(ctl.beatGain) ? ctl.beatGain : 1, 0, M.BEAT.G_MAX), w: Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1, eKick: M.clamp01((energy && energy.kick) || 0),
      rate: M.pourRate(ctl.pour), tau: M.fadeTau(ctl.fade), stir: M.stirSpeed(ctl.stir), light: M.lightOf(ctl.light), bpb };
    if (!st.warmed) { st.warmed = true; warm(Math.max(0.1, C.stir)); }
    const pour = M.pourAt(b, seed, { bpm, bpb });
    // what landed since the last frame (a clock jump lands nothing)
    const last = st.beats; st.beats = b;
    if (last !== null && b > last && b - last < 1) {
      for (let k = Math.floor(last) + 1; k <= Math.floor(b); k++) { const d = M.dropAt(k, seed, bpb); if (d) { land(d.x, d.z, d.r, d.paint, 0.35 + 0.65 * C.g * C.w); st.drops++; } }
      const len = M.PHRASE_BARS * bpb; if (Math.floor(b / len) > Math.floor(last / len)) st.hits.push({ x: pour.x, z: pour.z, r: 0.10, h: 0.035 });
    }
    for (const age of kicks) { st.kicks.push(st.time - age); st.kickN++; strike(C.w); }
    // the music's own kicks take over as the beat's weight falls (it fades over a bar), each struck at 1 - weight
    if (C.w < 0.98 && C.eKick > 0.5 && !st.eHigh) { st.energyN++; strike(1 - C.w); } st.eHigh = C.eKick > 0.5 || (st.eHigh && C.eKick > 0.25);
    function strike(w) { if (C.g * w > 0.01) st.hits.push({ x: pour.x, z: pour.z, r: 0.12, h: 0.021 * Math.min(2, C.g) * w }); }
    st.kicks = st.kicks.filter(k => st.time - k < 1.5).slice(-8);
    // splash: seven drops thrown round one place
    while (st.pending > 0) { st.pending--; const n = ++st.splashes, x = M.lerp(-1.1, 1.1, M.rnd(seed, n, 81)), z = M.lerp(-0.4, 0.9, M.rnd(seed, n, 82));
      for (let i = 0; i < 7; i++) { const an = M.rnd(seed, n * 9 + i, 83) * 6.283, d = i ? M.lerp(0.25, 0.7, M.rnd(seed, n * 9 + i, 84)) : 0; land(x + d * Math.cos(an), z + d * Math.sin(an), i ? M.lerp(0.06, 0.16, M.rnd(seed, n * 9 + i, 85)) : 0.34, (n + i) % 5, 1); } }
    const now = Number.isFinite(t) ? t : 0; st.acc += st.lastT === null ? STEP : M.clamp(now - st.lastT, 0, 0.1); st.lastT = now;
    let n = 0; while (st.acc >= STEP * 0.999 && n < 3) { step(C, b, pour); st.acc -= STEP; n++; } if (n === 3) st.acc = 0;
    if (n || !st.frames) pass('surf', sim.surf, { uW: sim.wave.a, uPx: px(sim.surf), uTime: st.time });

    const cam = M.cameraAt(ctl.camera, b, fw / fh), rgb = i => M.hexLinear(M.PALETTES[st.palette].paints[i]);
    // the stream's paints by height: what is at height y lands y / FALL seconds from now
    const bands = []; let prev = -1;
    for (let i = 0; i <= 64 && bands.length < 4; i++) { const y = i / 64 * 4, k = M.paintAt(b + y / M.FALL / sec, seed, bpb); if (k !== prev) { bands.push([...rgb(k), y]); prev = k; } }
    while (bands.length < 4) bands.push([...bands[bands.length - 1].slice(0, 3), 99]);
    const drop = [], dropC = [];
    for (let k = Math.floor(b) + 1; k <= b + M.DROP_SHOW / sec && drop.length < 2; k++) { const d = M.dropAt(k, seed, bpb); if (d) { drop.push([d.x, (k - b) * sec * M.FALL, d.z, d.r * 0.42 * (0.6 + 0.4 * Math.min(1, C.g * C.w))]); dropC.push(rgb(d.paint)); } }
    while (drop.length < 2) { drop.push([0, 0, 0, 0]); dropC.push([0, 0, 0]); }
    pass('pool', T.scene, { uPaint: sim.paint.a, uSunk: sim.sunk.a, uSurf: sim.surf, uPaintPx: px(sim.paint.a), uEye: cam.eye, uFwd: cam.fwd, uRight: cam.right, uUp: cam.up, uFocal: cam.focal, uNear: 2.75 / cam.dist, uAspect: fw / fh, uLight: C.light, uTime: st.time,
      uStream: [pour.x, pour.z, pour.lo, pour.visible ? pour.hi : -1], uStreamR: 0.034 * Math.sqrt(C.rate / 0.15) ** 0.7, uBand: bands.flat(), uDrop: drop.flat(), uDropC: dropC.flat(), uL: LAMP_DIR });
    let src = T.scene; T.down.forEach((d, i) => { pass('down', d, { uT: src, uPx: px(src), uKnee: i ? 0 : 0.7 }); src = d; });
    for (let i = 3; i >= 0; i--) { pass('up', T.up[i], { uT: src, uAdd: T.down[i], uPx: px(src) }); src = T.up[i]; }
    pass('final', { f: tgt ? tgt.fbo : null, w: fw, h: fh }, { uT: T.scene, uBloom: src, uExposure: Number.isFinite(ctl.intensity) ? ctl.intensity : 1, uOpacity: ctl.opacity ?? 1, uFrame: st.frames % 1024 });
    for (let i = 3; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.useProgram(null); st.frames++;
    st.view = { beats: b, pour, palette: M.PALETTES[st.palette].name, render: [T.scene.w, T.scene.h], floatTargets: true };
    st.metrics = { w: C.w, g: C.g, kick: st.kick || 0, tau: C.tau, rate: C.rate, stir: C.stir, light: C.light, pitch: Math.round(M.cameraPitch(ctl.camera) * 180 / Math.PI * 100) / 100,
      kicks: st.kickN, kicksFromEnergy: st.energyN, steps: n, drops: st.drops, splashes: st.splashes, beat: { g: C.g, kick: st.kick || 0 } };
  }
  function land(x, z, r, paint, k) { if (st.queue.length < 7) st.queue.push({ x, z, area: Math.PI * r * r, left: Math.PI * r * r, d: dens(paint) }); st.hits.push({ x, z, r: 0.05 + r * 0.35, h: (0.012 + r * 0.09) * k }); }

  return {
    id: '50-paint-water', title: '50 · Paint Water',
    init, resize, frame, dispose, press, reset, release: () => true,
    setRenderScale(v) { if (Number.isFinite(v)) { scale = M.clamp(v, 0.25, 1); if (gl) resize(W, H); } return scale; },
    trigger(name) { const i = TRIGGERS.findIndex(x => x.name === name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get frames() { return st.frames; }, get renderScale() { return scale; }, get triggerLog() { return st.triggerLog; } },
  };
}

const RANGES = [['pour', 'how much paint'], ['fade', 'paint lasts'], ['stir', 'stir'], ['light', 'lamp and caustics'], ['camera', 'camera: above … low'], ['intensity', 'intensity']];
export const MACROS = RANGES.map(([name, label], i) => ({ slot: `macro${i + 1}`, name, label, default: 0.5, quantise: 'none' }));
export const TRIGGERS = [['splash', 'splash', 'Z'], ['palette', 'next paints', 'X'], ['rinse', 'rinse the water', 'C']].map(([name, label, key], i) => ({ slot: `trigger${i + 1}`, name, label, key, mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 }));
export const CONTROLS = [{ name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 }, ...RANGES.map(([name, label]) => ({ name, label, kind: 'range', default: 0.5 })), ...TRIGGERS.map(t => ({ name: t.name, label: t.label, kind: 'action' }))];
export const intensityOf = m => 0.6 + 0.8 * (Number.isFinite(m) ? M.clamp01(m) : 0.5);
export const DETAIL = [{ name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 }, { name: 'renderScale', type: 'float', default: 0.75, min: 0.25, max: 1 }, { name: 'paintSize', type: 'long', default: 1536, min: 384, max: 2048 }];
export default { ...createScene(), inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL], pin: ['seed'], outputs: [], macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 1 } };
export const HOST = {
  title: '50 · Paint Water', hudName: '50 paint water', surface: 'pool',
  theme: { text: '#e9f4f4', h3: '#ffcf87', label: '#9fc0c4', border: '#12343a', button: '#071417', on: '#123a40', onBorder: '#ffcf87', link: '#6fdcec' },
  drop: [16, 0], lanes: ['kick'], knobs: { pour: 2, fade: 3, stir: 4 }, macroAliases: RANGES.map(r => r[0]), detail: [['renderScale', 0.25, 1, 0.75, 'real'], ['paintSize', 384, 2048, 1536]],
  hud: (m, v) => ` · ${(v && v.palette) || '…'} · beat ${(m && Number.isFinite(m.w) ? m.w : 1).toFixed(2)} · kick ${(m && Number.isFinite(m.kick) ? m.kick : 0).toFixed(2)}`,
  qa: ({ S, params, state }) => ({ get paintWater() { return { ...S.metrics, ...S.view, frames: S.frames, knobs: { beat: params.beatKnob, pour: params.pourKnob, fade: params.fadeKnob, stir: params.stirKnob }, controls: state.ctlNow }; } }),
};
