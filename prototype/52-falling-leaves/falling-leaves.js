// Falling Leaves: raw WebGL2, no libraries. Leaves modelled in Blender fall in front of a forest rendered in Blender;
// a fluid across the picture is the wind; whatever moves (a mouse now, a lidar later) stirs it.
//   wind    a 2D incompressible flow, 192 cells wide: a push comes back as a swirl on each side
//   leaves  each one is a thin plate with its own weight, drag, curl and lean. The air's push on its face turns it and
//           slides it sideways, so flutter, glide and tumble come out of the forces; nothing is animated by hand.
//           State lives in four textures and never comes back to the CPU.
//   music   kick: a ring of air runs out from one place, turning leaves to the sun. Breakdown: the air goes still and
//           leaves hang. Drop: the pile lifts into one whirl. Level: how many fall and how strong the breeze is.
import { camera, CAM, SUN, knobs, makeStrokes, rnd, clamp, clamp01, lerp, smooth } from './falling-leaves-math.js';

const TW = 128, TH = 64, MAX = TW * TH, WX = 192, KINDS = 5, NEAR = 36, KICKS = 4;
const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
`;
const FULL = HEAD + `out vec2 v; void main() { v = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0; gl_Position = vec4(v * 2.0 - 1.0, 0.0, 1.0); }`;
const COMMON = `
vec4 hash(float i, float k) { uvec2 q = uvec2(uint(i) + 1u, uint(k) + 7u) * uvec2(1597334677u, 3812015801u); uint n = (q.x ^ q.y) * 1597334677u; uvec4 r = n * uvec4(1597334677u, 3812015801u, 2798796415u, 1979697957u); r ^= r >> 15; r *= 2246822519u; r ^= r >> 13; return vec4(r) / 4294967295.0; }
vec3 rot(vec4 q, vec3 p) { return p + 2.0 * cross(q.xyz, cross(q.xyz, p) + q.w * p); }
vec4 mul(vec4 a, vec4 b) { return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz)); }
`;
// ------------------------------------------------------------------------------------------------ the wind
const W_ADVECT = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uV; uniform vec2 uSize; uniform float uDt, uKeep;
void main() { vec2 a = texture(uV, v).xy, b = texture(uV, v - .5 * uDt * a / uSize).xy; o = vec4(texture(uV, v - uDt * b / uSize).xy * uKeep, 0, 0); }`;
const W_PUSH = HEAD + `in vec2 v; out vec4 o; uniform vec2 uSize; uniform vec4 uSeg, uVel;   // uVel: xy the speed, z the radius, w how far the air there takes it on
void main() { vec2 p = (v - .5) * uSize, a = uSeg.xy, d = uSeg.zw - a; float k = clamp(dot(p - a, d) / max(dot(d, d), 1e-6), 0., 1.), r = length(p - a - d * k) / uVel.z; float w = exp(-r * r) * uVel.w; o = vec4(uVel.xy * w, 0, w); }`;
const W_CURL = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uV; uniform vec2 uPx;
float X(vec2 d) { return texture(uV, v + d * uPx).x; } float Y(vec2 d) { return texture(uV, v + d * uPx).y; }
void main() { o = vec4(.5 * (Y(vec2(1, 0)) - Y(vec2(-1, 0)) - X(vec2(0, 1)) + X(vec2(0, -1)))); }`;
const W_FORCE = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uV, uC; uniform vec2 uPx, uSize; uniform float uDt, uT, uBreeze, uSway;
float C(vec2 d) { return texture(uC, v + d * uPx).x; }
void main() { vec2 u = texture(uV, v).xy; float c = C(vec2(0)); vec2 g = vec2(abs(C(vec2(1, 0))) - abs(C(vec2(-1, 0))), abs(C(vec2(0, 1))) - abs(C(vec2(0, -1)))); g /= length(g) + 1e-4;
  u += clamp(uDt * 9. * c, -.25, .25) * vec2(g.y, -g.x);
  vec2 p = (v - .5) * uSize; float h = smoothstep(-.4, .5, v.y - .1);   // the breeze: slow, uneven, stronger higher up
  vec2 b = vec2(uSway + .8 * sin(p.y * .9 + uT * .31) * sin(p.x * .37 - uT * .23), .5 * sin(p.x * .8 + uT * .27) * sin(p.y * .6 - uT * .19)) * uBreeze * h;
  u += (b - u) * uDt * .35 * step(.001, uBreeze); o = vec4(clamp(u, -14., 14.), 0, 0); }`;
const W_DIV = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uV; uniform vec2 uPx;
vec2 V(vec2 d) { vec2 q = v + d * uPx, s = vec2(1); if (q.y < 0.) s.y = -1.; return texture(uV, q).xy * s; }
void main() { o = vec4(.5 * (V(vec2(1, 0)).x - V(vec2(-1, 0)).x + V(vec2(0, 1)).y - V(vec2(0, -1)).y)); }`;
const W_PRES = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uP, uD; uniform vec2 uPx;   // open at the sides and the top, closed at the ground
float P(vec2 d) { vec2 q = v + d * uPx; return (q.x < 0. || q.x > 1. || q.y > 1.) ? 0. : texture(uP, q).x; }
void main() { o = vec4((P(vec2(1, 0)) + P(vec2(-1, 0)) + P(vec2(0, 1)) + P(vec2(0, -1)) - texture(uD, v).x) * .25); }`;
const W_GRAD = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uP, uV; uniform vec2 uPx;
float P(vec2 d) { vec2 q = v + d * uPx; return (q.x < 0. || q.x > 1. || q.y > 1.) ? 0. : texture(uP, q).x; }
void main() { o = vec4(texture(uV, v).xy - .5 * vec2(P(vec2(1, 0)) - P(vec2(-1, 0)), P(vec2(0, 1)) - P(vec2(0, -1))), 0, 0); }`;
// ------------------------------------------------------------------------------------------------ the leaves' flight
// A: place, how long it has lain (s; < 0 in the air)   B: speed, how many lives   C: its turn (a quaternion)   D: spin, glow
const FLY = HEAD + COMMON + `
layout(location=0) out vec4 oA; layout(location=1) out vec4 oB; layout(location=2) out vec4 oC; layout(location=3) out vec4 oD;
uniform sampler2D uA, uB, uC, uD, uW; uniform mat4 uVP; uniform vec2 uWS, uSpan; uniform float uDt, uT, uFall, uShare, uHang, uStorm, uRate, uGust, uLift, uStart; uniform vec4 uKick[${KICKS}]; uniform float uKickS[${KICKS}]; uniform vec3 uSun;
float sq(float x) { return x * x; }   // never pow(x, 2.): pow of a negative number is undefined, NaN on Apple's GPUs
float n3(vec3 p) { return sin(p.x + 1.7 * sin(p.y * .8 + p.z)) * cos(p.y * 1.1 - .6 * p.z + sin(p.x * .7)); }
vec3 place(float id, float life, float top) { vec4 h = hash(id, life * 3. + 11.); float z = id < ${NEAR}. ? 4.2 + 1.9 * h.x : 3.6 - 13. * pow(h.x, 1.25); float half_ = uSpan.x * (9. - z) * .5 + .9; return vec3((h.y * 2. - 1.) * half_, top > .5 ? min(8.6, 1.7 + (9. - z) * uSpan.y * .5 + 1.4) + h.z * 2.6 : h.z * 6.5, z); }
void main() {
  ivec2 ij = ivec2(gl_FragCoord.xy); float id = float(ij.x + ij.y * ${TW}); vec4 A = texelFetch(uA, ij, 0), B = texelFetch(uB, ij, 0), C = texelFetch(uC, ij, 0), D = texelFetch(uD, ij, 0), h = hash(id, 1.), h2 = hash(id, 2.);
  bool live = hash(id, 5.).x < uShare || id < ${NEAR}. && hash(id, 5.).y < .4 + .6 * uShare;
  if (uStart > .5) {   // the first picture: most lie on the ground already, some are in the air
    vec3 p = place(id, 0., 0.); vec4 q = normalize(hash(id, 9.) * 2. - 1.); bool lie = h.x > .20 && id >= ${NEAR}.; vec4 t = hash(id, 4.);
    if (lie) { p.y = .02; float a = t.x * 6.283; q = normalize(mul(vec4(0, sin(a), 0, cos(a)), vec4(sin(-.785), 0, 0, cos(.785)) + vec4(.16 * (t.yzw - .5), 0))); }
    oA = vec4(p, lie ? t.y * 30. : -1.); oB = vec4(0, 0, 0, 0); oC = q; oD = vec4(0); return; }
  vec3 p = A.xyz, vel = B.xyz, w = D.xyz; float lie = A.w, life = B.w, glow = D.w; vec4 q = C;
  // the wind at the leaf, read where the leaf is seen, so a stroke moves what is under it; far leaves feel it less
  vec4 c = uVP * vec4(p, 1.); vec2 s = c.xy / c.w * .5 + .5; float d = clamp((9. - p.z) / 9., .35, 2.2);
  float mass = mix(.65, 1.75, h2.x), own = mix(.65, 1.35, h.w);
  vec2 f = texture(uW, clamp(s, .002, .998)).xy; if (!(dot(f, f) < 1e4)) f = vec2(0); float gf = length(f); f *= uGust * mix(1.45, .7, clamp((d - .6) / 1.4, 0., 1.)) * own;
  // small turbulence, each leaf its own, and more of it where the wind blows
  float tt = uT * .7; vec3 e = vec3(n3(p * 1.3 + vec3(0, tt, h.x * 9.)), n3(p.yzx * 1.4 + vec3(h.y * 9., 0, tt)), n3(p.zxy * 1.2 + vec3(tt, h.z * 9., 0)));
  vec3 air = vec3(f, 0.) + e * (.22 * (1. - .7 * uHang) + .30 * min(gf, 5.));
  // the drop: one whirl round the middle, wide at the top, that draws the pile in and up
  vec2 r = p.xz - vec2(sin(uT * .5) * .9, -1.2); float R = length(r) + .001, core = .7 + .42 * max(p.y, 0.) + 1.1 * h.y; vec2 ta = vec2(-r.y, r.x) / R;
  float in_ = smoothstep(9., 1.5, R); vec3 storm = vec3(ta * 6.2 * min(R / core, core / R * 1.3), 0.).xzy; storm.xz -= r / R * 1.9 * clamp(R - core, -1., 1.6); storm.y = (3.9 * exp(-sq((R - core) / 1.5)) + .9) * smoothstep(6.4, 3.2, p.y); storm.xz += r / R * 3.4 * smoothstep(3.6, 5.6, p.y); storm.y -= 2.6 * smoothstep(1.2, 2.8, R - core); air += storm * uStorm * in_ * own;
  float kw = 0.;
  for (int i = 0; i < ${KICKS}; i++) { float a = uKick[i].w, R2 = distance(p.xy, uKick[i].xy) , ring = exp(-sq((R2 - a * 9. - .3) / .75)) * exp(-a * 2.6) * uKickS[i]; kw += ring; air += vec3((p.xy - uKick[i].xy) / (R2 + .3) * vec2(1.6, .9) + vec2(0, .8), .5 * (h.z - .5)) * ring * 1.5; }
  bool flying = lie < 0.;
  if (!live) { if (flying) { if (p.y < -.6) p.y = -9.; } }
  if (flying) {
    for (int k = 0; k < 2; k++) { float dt = uDt * .5; vec3 n = rot(q, vec3(0, 0, 1)), rel = air - vel; float sp = length(rel), vn = dot(rel, n); vec3 rt = rel - vn * n; float ts = length(rt);
      // a plate: strong drag through its face, little along it, so it slides the way it leans
      float cn = (7.5 / mass) * (.45 + sp) , ct = (1.7 / mass) * (.45 + sp); vec3 to = (vn * n * cn / (1. + dt * cn) + rt * ct / (1. + dt * ct));
      vel += dt * (to + vec3(0, -4.2 * uFall * mix(1., .10, uHang) * mix(.8, 1.15, h2.x), 0));
      // the push acts ahead of the middle: that turns the leaf, overshoots, and turns it back
      vec3 lead = -rt / (ts + .05); vec3 tq = cross(lead * (.55 + .5 * h2.y), n * vn * sp) * 5.2 / mass + rot(q, vec3(h2.z - .5, h2.w - .5, (h.x - .5) * 1.4)) * sp * 1.9 + e.zxy * (.6 + .9 * min(gf, 4.)) * (1. - .8 * uHang);
      // a kick turns the leaf's face to the sun
      vec3 to_ = cross(n, uSun * sign(dot(n, uSun) + .001)); tq += to_ * kw * 34.;
      w += dt * tq; w *= exp(-dt * (1.5 + .6 * sp + kw * 6.)); w = clamp(w, -11., 11.); q = normalize(q + .5 * dt * mul(vec4(w, 0), q)); p += dt * vel; }
    float gy = .02;
    if (p.y < gy && p.z < 7. && p.y > -.5) { p.y = gy; if (vel.y < 0.) vel.y *= -.08; vel.xz *= exp(-uDt * 5.); w *= exp(-uDt * 7.);
      vec3 n = rot(q, vec3(0, 0, 1)); w += uDt * 26. * cross(n, vec3(0, sign(n.y + .001), 0)); if (length(vel) < .35 && abs(n.y) > .82 && gf < .9 && uStorm < .1) { lie = 0.; vel = vec3(0); w = vec3(0); } }
  } else {   // lying: a strong enough gust near the ground, a kick or the whirl takes it up again
    lie += uDt * uRate; float near = smoothstep(.42, .05, s.y - .0) ; float pull = length(f) * near * (.6 + .8 * h.z) + uStorm * in_ * 6. * h2.y + kw * 1.1 * h2.w + uLift * h2.z * 4.; pull /= mass;
    if (pull > 1.15 && lie > .25) { lie = -1.; vel = vec3(f.x * .4, .9 + min(pull, 5.) * .55 * (.4 + h.y), (h.w - .5) * 1.2); w = (hash(id, floor(uT * 7.)).xyz - .5) * 9.; p.y += .02; }
    else { vec3 n = rot(q, vec3(0, 0, 1)); q = normalize(q + .5 * uDt * mul(vec4(cross(n, vec3(0, sign(n.y), 0)) * 1.5 * step(.03, 1. - abs(n.y)) + vec3(0, 0, 0), 0), q)); }
    if (lie > 16. + 30. * h.y || !live) p.y -= uDt * .05 * (live ? 1. : 3.);   // old ones sink into the litter
  }
  float edge = uSpan.x * (9. - p.z) * .5 + 1.6;
  if (abs(p.x) > edge + 1.5 || p.y < (flying ? -.6 : -.16) || p.y > 14.) {
    if (live) { life += 1.; p = place(id, life, 1.); vel = vec3(0, -.5, 0); lie = -1.; q = normalize(hash(id, life + 40.) * 2. - 1.); w = (hash(id, life + 60.).xyz - .5) * 4.; } else { p = vec3(0, -9, 0); vel = vec3(0); lie = 1.; } }
  glow = max(glow * exp(-uDt * 3.4), min(1., kw * 1.3)); if (any(isnan(p + vel + w)) || any(isnan(q))) { p = place(id, life, 1.); vel = w = vec3(0); q = vec4(0, 0, 0, 1); lie = -1.; }
  oA = vec4(p, lie); oB = vec4(vel, life); oC = q; oD = vec4(w, glow);
}`;
// ------------------------------------------------------------------------------------------------ the picture
const LEAF_V = HEAD + COMMON + `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aUV; uniform sampler2D uA, uC, uD; uniform mat4 uVP; uniform int uBase, uStep; uniform float uSizeK; uniform vec3 uEye;
out vec2 vUV; out vec3 vN, vW; flat out vec4 vH; flat out vec4 vI;
void main() { int id = uBase + gl_InstanceID * uStep; ivec2 ij = ivec2(id % ${TW}, id / ${TW}); vec4 A = texelFetch(uA, ij, 0), C = texelFetch(uC, ij, 0), h = hash(float(id), 1.), g = hash(float(id), 3.);
  float s = uSizeK * mix(.15, .60, pow(g.x, 2.4)); vec3 q = aP; q.z *= mix(.5, 1.7, g.y); vec3 p = rot(C, q * s) + A.xyz; if (A.w >= 0.) p.y = max(p.y, A.y * .5 + .004) ;
  vUV = aUV; vN = rot(C, normalize(vec3(aN.xy * mix(.5, 1.7, g.y), aN.z))); vW = p; vH = vec4(g.zw, h.xy); vI = vec4(texelFetch(uD, ij, 0).w, A.w, s, float(uBase)); gl_Position = A.y < -5. ? vec4(0, 0, 9, 1) : uVP * vec4(p, 1.); }`;
const LEAF_F = HEAD + `
in vec2 vUV; in vec3 vN, vW; flat in vec4 vH; flat in vec4 vI; out vec4 o; uniform sampler2D uTex; uniform vec3 uEye, uSun; uniform float uKind, uTint, uLight, uStormL;
vec3 ramp(float t) { vec3 a = vec3(.115, .215, .030), b = vec3(.58, .40, .035), c = vec3(.74, .235, .018), d = vec3(.42, .060, .014), e = vec3(.16, .066, .024); t = clamp(t, 0., 1.) * 4.; return t < 1. ? mix(a, b, t) : t < 2. ? mix(b, c, t - 1.) : t < 3. ? mix(c, d, t - 2.) : mix(d, e, t - 3.); }
void main() { vec3 T = texture(uTex, vec2((clamp(vUV.x, .004, .996) + uKind) / ${KINDS}., vUV.y)).rgb; vec3 V = normalize(uEye - vW), N = normalize(vN); if (dot(N, V) < 0.) N = -N;
  // green to yellow to orange to brown: each leaf its own place, some of it over the leaf, brown from the edges in
  float base = clamp(.38 + (vH.x + vH.y - 1.) * .66 + uTint * .32, 0., .95), t = base + (T.g - .5) * .22 + (1. - T.b) * .13 + (vI.y >= 0. ? .10 : 0.); vec3 col = ramp(t); if (uKind > 3.5) col = mix(col, vec3(.80, .56, .035), .65); col *= .8 + .4 * T.g; col = mix(col, col * vec3(.42, .34, .3), smoothstep(.62, .8, T.g) * vH.z);
  float nl = dot(N, uSun), front = max(nl, 0.), back = max(-nl, 0.); vec3 sun = vec3(2.25, 1.42, .78) * uLight;
  // the sun is behind the scene: light comes through the leaf, veins stay dark; from the front they are paler
  float g = 1. + .9 * vI.x; vec3 thr = pow(col, vec3(.92)) * (1. - .62 * T.r) * pow(back, .8) * (.62 + 1.5 * pow(max(dot(-V, uSun), 0.), 6.));
  vec3 ref = mix(col, vec3(.62, .50, .26), .35 * T.r) * front * .55; vec3 H = normalize(uSun + V); float sp = pow(max(dot(N, H), 0.), 26.) * .22 * front;
  vec3 amb = mix(vec3(.10, .070, .048), vec3(.16, .18, .22), N.y * .5 + .5) * .85 * uLight; float low = vI.y >= 0. ? .42 : 1.;   // on the ground in softer light
  vec3 c = col * amb + (thr + ref) * sun * g * low + sp * sun * .5; float dist = length(uEye - vW), k = 1. - exp(-max(dist - 7.5, 0.) * .075);
  float s = pow(max(dot(-V, uSun), 0.), 7.); c = mix(c, vec3(.05, .045, .043) + vec3(.62, .30, .10) * s, k * .8); if (vI.y > 12.) c *= .8; o = vec4(c, 1.); }`;
const SHADE_V = HEAD + COMMON + `uniform sampler2D uA; uniform mat4 uVP; uniform float uSizeK; out vec2 v; flat out float a;
void main() { int id = gl_InstanceID; vec4 A = texelFetch(uA, ivec2(id % ${TW}, id / ${TW}), 0), g = hash(float(id), 3.); vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; v = q; float s = uSizeK * mix(.15, .60, pow(g.x, 2.4)), y = max(A.y, 0.); a = .55 * exp(-y * 1.7) * step(-.02, A.y); vec3 p = vec3(A.x + y * .28, .006, A.z + y * .6) + vec3(q.x, 0, q.y) * (s * .62 + y * .22); gl_Position = a < .02 ? vec4(0, 0, 9, 1) : uVP * vec4(p, 1.); }`;
const SHADE_F = HEAD + `in vec2 v; flat in float a; out vec4 o; void main() { float d = 1. - smoothstep(.15, 1., length(v)); o = vec4(0, 0, 0, d * a); }`;
const BACK = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uTex; uniform vec2 uCrop; uniform float uLight, uT, uStill; uniform vec2 uS;
void main() { vec2 q = (v - .5) * uCrop + .5; vec3 c = texture(uTex, q).rgb; c = pow(c, vec3(2.2)); vec2 d = (q - uS) * vec2(1.78, 1.); float g = exp(-dot(d, d) * 5.); c *= mix(.62, 1., smoothstep(0., .45, v.y)); c = c * mix(vec3(1.), vec3(1.15, .93, .74), clamp(g * 1.2, 0., 1.)) + vec3(.95, .50, .17) * exp(-dot(d, d) * 26.) * .7; o = vec4(c * uLight * (.78 + .1 * sin(uT * .4) * g) * mix(1., .72, uStill), 1.); }`;
const BLUR = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uTex; uniform vec2 uD; uniform float uCut; void main() { vec4 c = vec4(0); float s = 0.; for (int i = -6; i <= 6; i++) { float w = exp(-float(i * i) / 14.); vec4 t = texture(uTex, v + uD * float(i)); t.rgb = max(t.rgb - uCut, 0.); c += t * w; s += w; } o = c / s; }`;
// light shafts: what is bright near the sun, smeared away from it; leaves and trunks cut them
const RAYS = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uTex; uniform vec2 uS; void main() { vec2 d = (uS - v) / 40.; float j = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))); vec3 c = vec3(0); float k = 1.; vec2 p = v + d * j; for (int i = 0; i < 32; i++) { vec3 t = min(texture(uTex, p).rgb, 1.6); c += max(t - .30, 0.) * k; k *= .965; p += d; } o = vec4(c / 32., 1.); }`;
const FINAL = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uTex, uGlow, uRay, uNear; uniform vec2 uRes; uniform float uI, uSeed;
void main() { vec3 c = texture(uTex, v).rgb; vec4 n = texture(uNear, v); c = c * (1. - n.a) + n.rgb; c += texture(uGlow, v).rgb * .40 + texture(uRay, v).rgb * vec3(1., .78, .5) * .75; c *= uI; vec2 q = v - .5; c *= 1. - .75 * dot(q, q);
  float top = max(c.r, max(c.g, c.b)) + 1e-4; vec3 each = c * (1. + c * .10) / (1. + c * .62), hue = c / top * (top * (1. + top * .10) / (1. + top * .62)); c = mix(each, hue, .6); c = pow(max(c, 0.), vec3(1. / 2.2)); c = mix(c, c * c * (3. - 2. * c), .28); float r = fract(sin(dot(gl_FragCoord.xy + uSeed, vec2(12.9898, 78.233))) * 43758.5453); o = vec4(c + (r - .5) / 255., 1.); }`;

export function createScene() {
  let gl = null, P, tex = [], fbo = [], rbo = [], bufs = [], vaos = [], S, F, W = 0, H = 0, rs = 1, wh = 108, cam, art, seed = 1, M, start = 1, cur = 0, wcur = 0, strokes = makeStrokes(), auto = 1, empty;
  const st = { t: null, storm: 0, hang: 0, kicks: [], n: 0, level: 0, lift: 0, gustAt: null }, qa = { frames: 0, strokes: 0, errors: [], view: {} };
  const prog = (vs, fs) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(h)); gl.attachShader(p, h); gl.deleteShader(h); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p)); const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[n] = gl.getUniformLocation(p, n); } return { p, u }; };
  const target = (w, h, fmt = gl.RGBA16F, n = 1, filter = gl.LINEAR) => { const f = gl.createFramebuffer(); fbo.push(f); gl.bindFramebuffer(gl.FRAMEBUFFER, f); const t = []; for (let i = 0; i < n; i++) { const x = gl.createTexture(); tex.push(x); gl.bindTexture(gl.TEXTURE_2D, x); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0); t.push(x); } gl.drawBuffers(t.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('this GPU cannot draw to float textures'); return { f, t, w, h }; };
  const free = o => { for (const t of o.t) { gl.deleteTexture(t); tex = tex.filter(x => x !== t); } gl.deleteFramebuffer(o.f); fbo = fbo.filter(x => x !== o.f); };
  const use = (p, textures = {}, vals = {}) => { gl.useProgram(p.p); let i = 0; for (const [k, t] of Object.entries(textures)) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(p.u[k], i++); } for (const [k, v] of Object.entries(vals)) { const l = p.u[k]; if (l === undefined) continue; if (typeof v === 'number') gl.uniform1f(l, v); else if (v.length === 16) gl.uniformMatrix4fv(l, false, v); else gl['uniform' + v.length + 'fv'](l, v); } };
  const full = o => { gl.bindFramebuffer(gl.FRAMEBUFFER, o ? o.f : S.out); gl.viewport(0, 0, o ? o.w : W, o ? o.h : H); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  // the triangle covers the picture with v = 0..1 (FULL makes a corner at 2)

  function sizes() {
    const w = Math.max(2, Math.round(W * rs)), h = Math.max(2, Math.round(H * rs)); if (F && F.w === w && F.h === h) return;
    if (F) { [F.main, F.ga, F.gb, F.ray, F.rb, F.na, F.nb].forEach(free); F.ms.forEach(r => gl.deleteRenderbuffer(r)); rbo = rbo.filter(r => !F.ms.includes(r)); gl.deleteFramebuffer(F.msf); fbo = fbo.filter(x => x !== F.msf); }
    const q = k => [Math.max(2, Math.round(w / k)), Math.max(2, Math.round(h / k))]; F = { w, h, main: target(w, h), ga: target(...q(6)), gb: target(...q(6)), ray: target(...q(4)), rb: target(...q(4)), na: target(...q(3)), nb: target(...q(3)) };
    F.msf = gl.createFramebuffer(); fbo.push(F.msf); gl.bindFramebuffer(gl.FRAMEBUFFER, F.msf); const n = Math.min(4, gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)[0] || 0); qa.view.samples = n;
    F.ms = [[gl.RGBA16F, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].map(([f, a]) => { const r = gl.createRenderbuffer(); rbo.push(r); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, f, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, a, gl.RENDERBUFFER, r); return r; });
    cam = camera(W / H);
  }
  function resize(w, h) { if (w === W && h === H) return; W = w; H = h; if (gl) sizes(); }
  function init(g, { width, height, seed: s = 1, renderScale = 1, leaves, atlas, forest }) {
    gl = g; W = width; H = height; rs = renderScale; seed = s; if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('this GPU cannot draw to float textures'); gl.getExtension('OES_texture_float_linear');
    empty = gl.createVertexArray(); vaos.push(empty);
    P = { adv: prog(FULL, W_ADVECT), push: prog(FULL, W_PUSH), curl: prog(FULL, W_CURL), force: prog(FULL, W_FORCE), div: prog(FULL, W_DIV), pres: prog(FULL, W_PRES), grad: prog(FULL, W_GRAD), fly: prog(FULL, FLY), leaf: prog(LEAF_V, LEAF_F), shade: prog(SHADE_V, SHADE_F), back: prog(FULL, BACK), blur: prog(FULL, BLUR), rays: prog(FULL, RAYS), fin: prog(FULL, FINAL) };
    S = { fly: [0, 1].map(() => target(TW, TH, gl.RGBA32F, 4, gl.NEAREST)), out: null }; sizes(); wh = 108;
    S.v = [0, 1].map(() => target(WX, wh)); S.p = [0, 1].map(() => target(WX, wh)); S.c = target(WX, wh); S.d = target(WX, wh);
    const pic = (im, aniso) => { const t = gl.createTexture(); tex.push(t); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); const x = gl.getExtension('EXT_texture_filter_anisotropic'); if (x && aniso) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 4); return t; };
    art = { atlas: pic(atlas, true), forest: pic(forest) };
    M = leaves.map(k => k.lod.map(l => { const v = gl.createVertexArray(), b = gl.createBuffer(), i = gl.createBuffer(); vaos.push(v); bufs.push(b, i); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(l.v), gl.STATIC_DRAW); [[3, 0], [3, 12], [2, 24]].forEach(([n, o], a) => { gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, n, gl.FLOAT, false, 32, o); }); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(l.i), gl.STATIC_DRAW); return { v, n: l.i.length }; }));
    gl.bindVertexArray(null); reset();
  }
  function reset() { start = 1; cur = wcur = 0; strokes.clear(); Object.assign(st, { t: null, storm: 0, hang: 0, kicks: [], n: 0, lift: 0, gustAt: null }); for (const o of [...S.v, ...S.p]) { gl.bindFramebuffer(gl.FRAMEBUFFER, o.f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } }
  function dispose() { if (!gl) return; tex.forEach(t => gl.deleteTexture(t)); fbo.forEach(f => gl.deleteFramebuffer(f)); rbo.forEach(r => gl.deleteRenderbuffer(r)); bufs.forEach(b => gl.deleteBuffer(b)); vaos.forEach(v => gl.deleteVertexArray(v)); for (const p of Object.values(P)) gl.deleteProgram(p.p); tex = []; fbo = []; rbo = []; bufs = []; vaos = []; F = S = gl = null; }

  function wind(dt, t, K, segs) {
    const px = [1 / WX, 1 / wh], size = [cam.wide, cam.high], cell = cam.wide / WX, swap = (p, x, v) => { use(p, x, v); full(S.v[1 - wcur]); wcur = 1 - wcur; };
    gl.disable(gl.BLEND); swap(P.adv, { uV: S.v[wcur].t[0] }, { uSize: size, uDt: dt, uKeep: Math.exp(-dt * .55) });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);   // the air under the stroke is carried up to the stroke's own speed, not past it
    for (const s of segs) { use(P.push, {}, { uSize: size, uSeg: [s.ax, s.ay, s.bx, s.by], uVel: [s.vx * .85, s.vy * .85, .56 * s.r ** .7, 1 - Math.exp(-s.w * 26)] }); full(S.v[wcur]); }
    gl.disable(gl.BLEND); use(P.curl, { uV: S.v[wcur].t[0] }, { uPx: px }); full(S.c);
    swap(P.force, { uV: S.v[wcur].t[0], uC: S.c.t[0] }, { uPx: px, uSize: size, uDt: dt, uT: t, uBreeze: K.breeze * (.35 + .75 * st.level) * (1 - .85 * st.hang), uSway: .7 * Math.sin(t * .11) + .35 * Math.sin(t * .29 + 1) });
    use(P.div, { uV: S.v[wcur].t[0] }, { uPx: px }); full(S.d); let k = 0;
    for (let i = 0; i < 24; i++) { use(P.pres, { uP: S.p[k].t[0], uD: S.d.t[0] }, { uPx: px }); full(S.p[1 - k]); k = 1 - k; }
    swap(P.grad, { uP: S.p[k].t[0], uV: S.v[wcur].t[0] }, { uPx: px });
  }
  // t seconds, beats, kicks [{age?}], energy.level 0..1, hang 0..1 (a breakdown), storm 0..1 (a drop)
  function frame({ t, beats = 0, kicks = [], energy = {}, controls: c = {}, hang = 0, storm = 0 }) {
    const K = knobs({ amount: .5, wind: .5, fall: .5, colour: .5, size: .5, beat: .5, breeze: .5, light: .5, ...c }); const dt = st.t === null ? 1 / 60 : clamp(t - st.t, 0, .05); st.t = t; st.level += (clamp01(energy.level ?? .5) - st.level) * Math.min(1, dt * 3);
    st.hang += (hang - st.hang) * Math.min(1, dt * 1.6); if (st.gustAt !== null && t - st.gustAt > 5.5) st.gustAt = null;
    const own = st.gustAt === null ? 0 : smooth((t - st.gustAt) * 2.5) * smooth((5.5 - t + st.gustAt) / 2.2), want = Math.max(storm * K.beat, own); st.storm += (want - st.storm) * Math.min(1, dt * (want > st.storm ? 6 : 1.1)); st.lift *= Math.exp(-dt * 5);
    for (const _ of kicks) { const i = st.n++; st.kicks.push({ x: (rnd(seed, i, 1) - .5) * cam.wide * .7, y: .3 + 2.6 * rnd(seed, i, 2), z: 0, at: t, s: K.beat * (.5 + .7 * st.level) }); } st.kicks = st.kicks.filter(k => t - k.at < 1.8).slice(-KICKS);
    const segs = strokes.take(dt, t); qa.strokes += segs.length; if (dt > 0) {
      const n = dt > .021 ? 2 : 1, d = dt / n; for (let i = 0; i < n; i++) { wind(d, t - dt + d * (i + 1), K, i ? [] : segs.map(s => ({ ...s, vx: s.vx * Math.min(1.5, K.wind ** .5), vy: s.vy * Math.min(1.5, K.wind ** .5) })));
        const A = S.fly[cur], ks = [0, 1, 2, 3].flatMap(j => { const k = st.kicks[j]; return k ? [k.x, k.y, k.z, t - k.at] : [0, 0, 0, 9]; }); use(P.fly, { uA: A.t[0], uB: A.t[1], uC: A.t[2], uD: A.t[3], uW: S.v[wcur].t[0] }, { uVP: cam.vp, uWS: [cam.wide, cam.high], uSpan: [2 * cam.tx, 2 * cam.ty], uDt: d, uT: t, uFall: K.fall, uShare: K.share, uHang: st.hang, uStorm: st.storm, uRate: .55 + 1.5 * st.level, uGust: K.wind, uLift: st.lift, uStart: start, uSun: SUN });
        gl.uniform4fv(P.fly.u.uKick, ks); gl.uniform1fv(P.fly.u.uKickS, [0, 1, 2, 3].map(j => st.kicks[j]?.s || 0)); full(S.fly[1 - cur]); cur = 1 - cur; start = 0; } }
    if (!qa.skipDraw) draw(t, K, c); qa.frames++; Object.assign(qa.view, { render: [F.w, F.h], storm: +st.storm.toFixed(2), hang: +st.hang.toFixed(2), level: +st.level.toFixed(2), rejected: strokes.rejected });
  }
  function leavesPass(K, near) {
    const A = S.fly[cur]; use(P.leaf, { uA: A.t[0], uC: A.t[2], uD: A.t[3], uTex: art.atlas }, { uVP: cam.vp, uEye: CAM.eye, uSun: SUN, uTint: K.tint, uLight: K.light, uSizeK: K.size });
    // leaf i is of kind i % 5; the first ones fly close to the camera; one in three, by number, gets the finer model
    for (let k = 0; k < KINDS; k++) { gl.uniform1f(P.leaf.u.uKind, k); const go = (m, base, step, n) => { gl.bindVertexArray(m.v); gl.uniform1i(P.leaf.u.uBase, base); gl.uniform1i(P.leaf.u.uStep, step); gl.drawElementsInstanced(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0, n); };
      if (near) { go(M[k][0], k, KINDS, Math.ceil((NEAR - k) / KINDS)); continue; }
      const first = NEAR + ((k - NEAR % KINDS) + KINDS) % KINDS; for (let j = 0; j < 3; j++) { const b = first + j * KINDS; go(M[k][j ? 1 : 0], b, KINDS * 3, Math.floor((MAX - 1 - b) / (KINDS * 3)) + 1); } }
  }
  function draw(t, K, c) {
    const A = S.fly[cur], sun = (() => { const d = SUN, z = d[0] * cam.f[0] + d[1] * cam.f[1] + d[2] * cam.f[2], x = d[0] * cam.r[0] + d[1] * cam.r[1] + d[2] * cam.r[2], y = d[0] * cam.u[0] + d[1] * cam.u[1] + d[2] * cam.u[2]; return [x / z / cam.tx * .5 + .5, y / z / cam.ty * .5 + .5]; })(), full16 = Math.tan(CAM.fov * Math.PI / 360), crop = [cam.tx / (full16 * CAM.aspect), cam.ty / full16];
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, F.msf); gl.viewport(0, 0, F.w, F.h); gl.clear(gl.DEPTH_BUFFER_BIT); gl.bindVertexArray(empty);
    use(P.back, { uTex: art.forest }, { uCrop: crop, uLight: K.light, uT: t, uStill: st.hang, uS: [(sun[0] - .5) * crop[0] + .5, (sun[1] - .5) * crop[1] + .5] }); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); use(P.shade, { uA: A.t[0] }, { uVP: cam.vp, uSizeK: K.size }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, MAX); gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST); leavesPass(K, false); gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, F.msf); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, F.main.f); gl.blitFramebuffer(0, 0, F.w, F.h, 0, 0, F.w, F.h, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.bindFramebuffer(gl.FRAMEBUFFER, F.msf); gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);
    // the few leaves close to the camera, out of focus
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.na.f); gl.viewport(0, 0, F.na.w, F.na.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); leavesPass(K, true);
    for (const [a, b, d, k] of [[F.na, F.nb, [1, 0], 1], [F.nb, F.na, [0, 1], 1]]) { use(P.blur, { uTex: a.t[0] }, { uD: [d[0] * k * .0021 / cam.tx * cam.ty, d[1] * k * .0021], uCut: 0 }); full(b); }
    use(P.blur, { uTex: F.main.t[0] }, { uD: [.0026 / cam.tx * cam.ty, 0], uCut: 1. }); full(F.ga); use(P.blur, { uTex: F.ga.t[0] }, { uD: [0, .0052], uCut: 0 }); full(F.gb); use(P.blur, { uTex: F.gb.t[0] }, { uD: [.0052 / cam.tx * cam.ty, 0], uCut: 0 }); full(F.ga);
    use(P.rays, { uTex: F.main.t[0] }, { uS: sun }); full(F.ray); use(P.blur, { uTex: F.ray.t[0] }, { uD: [1.2 / F.ray.w, 0], uCut: 0 }); full(F.rb); use(P.blur, { uTex: F.rb.t[0] }, { uD: [0, 1.2 / F.ray.h], uCut: 0 }); full(F.ray); use(P.fin, { uTex: F.main.t[0], uGlow: F.ga.t[0], uRay: F.ray.t[0], uNear: F.na.t[0] }, { uI: c.intensity ?? 1, uSeed: 0 }); full(null);
  }
  return { init, resize, frame, dispose, reset, qa,
    stroke(points, now) { if (cam) strokes.put(points, now, cam.wide, cam.high); },   // points in 0..1, see the maths file
    // a click: one puff of air from there, stronger than a kick's
    click(x, y, now) { if (cam) st.kicks.push({ x: (x - .5) * cam.wide, y: 2.4 + (.5 - y) * cam.high, z: 0, at: now, s: 2.6 }); },
    gust(now) { st.gustAt = now; st.lift = 1; }, setRenderScale(k) { rs = k; if (gl) sizes(); },
    readState() { const o = S.fly[cur], r = []; gl.bindFramebuffer(gl.FRAMEBUFFER, o.f); for (let i = 0; i < 4; i++) { const a = new Float32Array(MAX * 4); gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); gl.readPixels(0, 0, TW, TH, gl.RGBA, gl.FLOAT, a); r.push(a); } gl.readBuffer(gl.COLOR_ATTACHMENT0); return r; } };   // for tests only
}
