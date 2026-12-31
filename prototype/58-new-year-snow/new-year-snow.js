// New Year Snow: raw WebGL2, no libraries. Snow crystals fall in front of an old town rendered in Blender, on New Year's
// Eve. It is a sister of Falling Leaves: the same wind, the same strokes and clicks, another thing in the air.
//   wind    a 2D incompressible flow, 192 cells wide: a push comes back as a swirl on each side
//   snow    one flake in twelve is a crystal, a thin plate that flutters and glides; the rest are specks the air carries.
//           State lives in four textures and never comes back to the CPU.
//   town    three pictures, one for each kind of light (night, lamps and windows, fairy lights), a fourth for what
//           fireworks light up, and a mask of the sky; the bulbs, the clock's hands and the fireworks are drawn live
//   music   kick: a ring of air turns the crystals it passes to the viewer, one in four bulbs lights up. Breakdown: the
//           snow hangs, the town dims, the clock runs up to midnight. Drop: it strikes twelve, fireworks, a whirl of snow.
import { camera, project, CAM, FACE, LAMPS, FAR, knobs, makeStrokes, clock, rnd, clamp, clamp01, lerp, smooth } from './new-year-snow-math.js';

const TW = 128, TH = 128, MAX = TW * TH, WX = 192, NEAR = 70, KICKS = 4, SHELLS = 6, SPARKS = 320;
const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
`;
const FULL = HEAD + `out vec2 v; void main() { v = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0; gl_Position = vec4(v * 2.0 - 1.0, 0.0, 1.0); }`;
const COMMON = `
vec4 hash(float i, float k) { uvec2 q = uvec2(uint(i) + 1u, uint(k) + 7u) * uvec2(1597334677u, 3812015801u); uint n = (q.x ^ q.y) * 1597334677u; uvec4 r = n * uvec4(1597334677u, 3812015801u, 2798796415u, 1979697957u); r ^= r >> 15; r *= 2246822519u; r ^= r >> 13; return vec4(r) / 4294967295.0; }
vec3 rot(vec4 q, vec3 p) { return p + 2.0 * cross(q.xyz, cross(q.xyz, p) + q.w * p); }
vec4 mul(vec4 a, vec4 b) { return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz)); }
bool isCrystal(float id) { return id < ${NEAR}. || hash(id, 6.).x < .085; }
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
// ------------------------------------------------------------------------------------------------ the snow's flight
// A: place, how long it has lain (s; < 0 in the air)   B: speed, how many lives   C: its turn (a quaternion)   D: spin, glow
// Two things GLSL leaves undefined and Apple's GPUs punish: pow of a negative number, smoothstep with its ends swapped.
const FLY = HEAD + COMMON + `
layout(location=0) out vec4 oA; layout(location=1) out vec4 oB; layout(location=2) out vec4 oC; layout(location=3) out vec4 oD;
uniform sampler2D uA, uB, uC, uD, uW; uniform mat4 uVP; uniform vec2 uSpan; uniform float uDt, uT, uFall, uShare, uHang, uStorm, uRate, uGust, uLift, uStart, uTop; uniform vec4 uKick[${KICKS}]; uniform float uKickS[${KICKS}]; uniform vec3 uFace;
float sq(float x) { return x * x; }
float n3(vec3 p) { return sin(p.x + 1.7 * sin(p.y * .8 + p.z)) * cos(p.y * 1.1 - .6 * p.z + sin(p.x * .7)); }
float topAt(float z) { return 1.7 + (9. - z) * uTop + .4; }   // the height where the picture ends, z metres from us
vec3 place(float id, float life, float top) { vec4 h = hash(id, life * 3. + 11.); bool cr = isCrystal(id); float z = id < ${NEAR}. ? 4.3 + 1.9 * h.x : cr ? 3.9 - 10. * pow(h.x, 1.2) : 3.4 - 25. * pow(h.x, 1.15); float half_ = uSpan.x * (9. - z) * .5 + .9; return vec3((h.y * 2. - 1.) * half_, top > .5 ? topAt(z) + h.z * 1.6 : h.z * topAt(z), z); }
void main() {
  ivec2 ij = ivec2(gl_FragCoord.xy); float id = float(ij.x + ij.y * ${TW}); vec4 A = texelFetch(uA, ij, 0), B = texelFetch(uB, ij, 0), C = texelFetch(uC, ij, 0), D = texelFetch(uD, ij, 0), h = hash(id, 1.), h2 = hash(id, 2.); bool cr = isCrystal(id);
  bool live = hash(id, 5.).x < uShare;
  if (uStart > .5) {   // the first picture: most are in the air already, some have just come down
    vec3 p = place(id, 0., 0.); vec4 q = normalize(hash(id, 9.) * 2. - 1.), t = hash(id, 4.); bool lie = h.x > .8 && id >= ${NEAR}.; if (lie) p.y = .03;
    oA = vec4(p, lie ? t.y * 5. : -1.); oB = vec4(0, -.6, 0, 0); oC = q; oD = vec4(0); return; }
  vec3 p = A.xyz, vel = B.xyz, w = D.xyz; float lie = A.w, life = B.w, glow = D.w; vec4 q = C;
  // the wind at the flake, read where the flake is seen, so a stroke moves what is under it; far flakes feel it less
  vec4 c = uVP * vec4(p, 1.); vec2 s = c.xy / c.w * .5 + .5; float d = clamp((9. - p.z) / 9., .35, 3.2);
  float mass = cr ? mix(.65, 1.6, h2.x) : mix(.7, 1.3, h2.x), own = mix(.65, 1.35, h.w);
  vec2 f = texture(uW, clamp(s, .002, .998)).xy; if (!(dot(f, f) < 1e4)) f = vec2(0); float gf = length(f); f *= uGust * mix(1.45, .75, clamp((d - .6) / 1.6, 0., 1.)) * own;
  float tt = uT * .6; vec3 e = vec3(n3(p * 1.1 + vec3(0, tt, h.x * 9.)), n3(p.yzx * 1.2 + vec3(h.y * 9., 0, tt)), n3(p.zxy * 1.0 + vec3(tt, h.z * 9., 0)));
  vec3 air = vec3(f, 0.) + e * (.30 * (1. - .75 * uHang) + .30 * min(gf, 5.));
  // the drop: one whirl round the middle, wide at the top, that draws the fresh snow in and up
  vec2 r = p.xz - vec2(sin(uT * .5) * .9, -1.6); float R = length(r) + .001, core = 1. + .42 * max(p.y, 0.) + 1.6 * h.y; vec2 ta = vec2(-r.y, r.x) / R;
  float in_ = 1. - smoothstep(2., 11., R); vec3 storm = vec3(ta * 6.0 * min(R / core, core / R * 1.3), 0.).xzy; storm.xz -= r / R * 1.7 * clamp(R - core, -1., 1.6); storm.y = (3.6 * exp(-sq((R - core) / 1.7)) + .9) * (1. - smoothstep(4., 7.6, p.y)); storm.xz += r / R * 3.4 * smoothstep(4.6, 7., p.y); storm.y -= 2.2 * smoothstep(1.4, 3.2, R - core); air += storm * uStorm * in_ * own;
  float kw = 0.;
  for (int i = 0; i < ${KICKS}; i++) { float a = uKick[i].w, R2 = distance(p.xy, uKick[i].xy), ring = exp(-sq((R2 - a * 9. - .3) / .75)) * exp(-a * 2.6) * uKickS[i]; kw += ring; air += vec3((p.xy - uKick[i].xy) / (R2 + .3) * vec2(1.6, .9) + vec2(0, .8), .5 * (h.z - .5)) * ring * 1.3; }
  bool flying = lie < 0.;
  if (flying) {
    for (int k = 0; k < 2; k++) { float dt = uDt * .5; vec3 rel = air - vel; float sp = length(rel);
      vec3 g = vec3(0, -mix(3.4, 2.6, float(cr)) * uFall * mix(1., .06, uHang) * mix(.8, 1.15, h2.x), 0);
      if (cr) { vec3 n = rot(q, vec3(0, 0, 1)); float vn = dot(rel, n); vec3 rt = rel - vn * n; float ts = length(rt);
        // a plate: strong drag through its face, little along it, so it slides the way it leans; the push acts ahead of the
        // middle, which turns it, overshoots, and turns it back
        float cn = (7.5 / mass) * (.45 + sp), ct = (2.6 / mass) * (.45 + sp); vel += dt * (vn * n * cn / (1. + dt * cn) + rt * ct / (1. + dt * ct) + g);
        vec3 lead = -rt / (ts + .05), tq = cross(lead * (.45 + .4 * h2.y), n * vn * sp) * 4.6 / mass + rot(q, vec3(h2.z - .5, h2.w - .5, (h.x - .5) * 1.8)) * sp * 1.6 + e.zxy * (.5 + .9 * min(gf, 4.)) * (1. - .8 * uHang);
        tq += cross(n, uFace * sign(dot(n, uFace) + .001)) * kw * 34.;   // a kick turns the crystal's face to us
        w += dt * tq; w *= exp(-dt * (1.5 + .6 * sp + kw * 6.)); w = clamp(w, -9., 9.); q = normalize(q + .5 * dt * mul(vec4(w, 0), q)); }
      else { float k_ = (3.6 / mass) * (.45 + sp); vel += dt * (rel * k_ / (1. + dt * k_) + g); }
      p += dt * vel; }
    if (p.y < .03 && p.z < 7. && p.y > -.5) { p.y = .03; if (length(vel.xz) + gf < 1.4 && uStorm < .15) { lie = 0.; vel = vec3(0); w = vec3(0); } else { vel.y = abs(vel.y) * .25; vel.xz *= exp(-uDt * 3.); } }
  } else {   // lying: a gust near the ground, a kick or the whirl takes it up again as powder
    lie += uDt * uRate; float near = 1. - smoothstep(.05, .36, s.y), pull = length(f) * near * (.6 + .8 * h.z) + uStorm * in_ * 6. * h2.y + kw * 1.1 * h2.w + uLift * h2.z * 4.; pull /= mass;
    if (pull > .95) { lie = -1.; vel = vec3(f.x * .4, .7 + min(pull, 5.) * .55 * (.4 + h.y), (h.w - .5) * 1.2); w = (hash(id, floor(uT * 7.)).xyz - .5) * 7.; p.y += .02; }
    if (lie > 5. + 9. * h.y) p.y -= uDt * .06;   // it becomes part of the snow
  }
  // wind that carries a flake out at one side brings another in at the other
  float edge = uSpan.x * (9. - p.z) * .5 + 1.3; if (flying && live && abs(p.x) > edge) p.x = -sign(p.x) * (edge - .05);
  if (!live && (p.y < .1 || p.y > topAt(p.z))) { p = vec3(0, -9, 0); vel = vec3(0); lie = 1.; }
  else if (abs(p.x) > edge + 1. || p.y < (flying ? -.6 : -.10) || p.y > topAt(p.z) + 4. || p.z > 6.6 || p.z < -26.) { life += 1.; p = place(id, life, 1.); vel = vec3(0, -.6, 0); lie = -1.; q = normalize(hash(id, life + 40.) * 2. - 1.); w = (hash(id, life + 60.).xyz - .5) * 3.; }
  glow = max(glow * exp(-uDt * 3.0), min(1., kw * 1.3)); if (any(isnan(p + vel + w)) || any(isnan(q))) { p = place(id, life, 1.); vel = w = vec3(0); q = vec4(0, 0, 0, 1); lie = -1.; }
  oA = vec4(p, lie); oB = vec4(vel, life); oC = q; oD = vec4(w, glow);
}`;
// ------------------------------------------------------------------------------------------------ the picture
const FLAKE_V = HEAD + COMMON + `
uniform sampler2D uA, uB, uC, uD; uniform mat4 uVP; uniform int uBase; uniform float uSizeK, uPx, uWarm; uniform vec3 uEye, uR, uU, uFire; uniform vec4 uLamp[${LAMPS.length}];
out vec2 vQ; flat out vec3 vL, vN; flat out vec4 vI;   // vI: which crystal (< 0 a speck), glow, alpha, sharpness
void main() { int id = uBase + gl_InstanceID; ivec2 ij = ivec2(id % ${TW}, id / ${TW}); vec4 A = texelFetch(uA, ij, 0); if (A.y < -5.) { gl_Position = vec4(0, 0, 9, 1); return; }
  vec4 h = hash(float(id), 1.), g = hash(float(id), 3.), D = texelFetch(uD, ij, 0); bool cr = isCrystal(float(id)); vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; float dist = length(uEye - A.xyz), px = uPx * dist, al = 1.; vec3 p; vQ = q; vN = vec3(0, 0, 1);
  if (cr) { vec4 C = texelFetch(uC, ij, 0); float s = uSizeK * (id < ${NEAR} ? mix(.045, .10, g.x) : mix(.040, .165, pow(g.x, 2.2))); p = rot(C, vec3(q * s, 0)) + A.xyz; if (A.w >= 0.) p.y = max(p.y, .01); vN = rot(C, vec3(0, 0, 1)); }
  else { vec3 v = texelFetch(uB, ij, 0).xyz; float s = uSizeK * mix(.011, .034, g.x * g.x), m = max(s, px * .95); al = min(1., sq2(s / m)); vec2 k = vec2(dot(v, uR), dot(v, uU)) * .016; float L = length(k); vec2 a = L > 1e-4 ? k / L : vec2(1, 0); vec2 o = a * q.x * (m + L) + vec2(-a.y, a.x) * q.y * m; al *= m / (m + L * .6); p = A.xyz + uR * o.x + uU * o.y; }
  float lie = A.w >= 0. ? .55 * clamp(1. + A.y * 12. , 0., 1.) : 1.; vec3 lamp = vec3(0); for (int i = 0; i < ${LAMPS.length}; i++) { vec3 e = uLamp[i].xyz - A.xyz; lamp += vec3(1., .56, .24) * uLamp[i].w / (1. + dot(e, e) * .16); }
  float far = clamp((dist - 6.) / 26., 0., 1.); vL = vec3(.50, .60, .82) * mix(.92, .62, far) + lamp * uWarm + uFire * .34; vI = vec4(cr ? floor(h.z * 5.99) : -1., D.w, al * lie * mix(1., .72, far) * (cr ? mix(1., .62, clamp((dist - 7.) / 8., 0., 1.)) : 1.), id < ${NEAR} ? 0. : 1.);
  gl_Position = uVP * vec4(p, 1.); }`.replace('void main()', 'float sq2(float x) { return x * x; }\nvoid main()');
const FLAKE_F = HEAD + `in vec2 vQ; flat in vec3 vL, vN; flat in vec4 vI; out vec4 o; uniform sampler2D uTex; uniform vec3 uFace;
void main() { if (vI.x < 0.) { float r = length(vQ), a = (1. - smoothstep(.25, 1., r)) * vI.z; o = vec4(vL * a * (1.05 + .9 * vI.y), a); return; }
  vec2 u = clamp(vQ * .5 + .5, .004, .996); vec3 T = texture(uTex, (u + vec2(mod(vI.x, 3.), floor(vI.x / 3.))) / vec2(3., 2.)).rgb; float f = abs(dot(vN, uFace)), g = pow(f, 18.);
  // ice: thin where it is a plate, bright on its ridges; it glints when its face is turned to us
  float a = clamp(T.r * 1.25, 0., 1.) * vI.z * .92; vec3 c = vL * (.62 + .85 * T.g + .35 * g) + vec3(.75, .88, 1.) * (T.g + .25 * T.r) * (g * .35 + vI.y * f * .9); o = vec4(c * a, a); }`;
const BACK = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uNight, uWarm, uFairy, uFire; uniform vec2 uCrop, uC0, uCx, uCy, uHands; uniform float uNL, uWL, uFL, uT, uChime, uAsp; uniform vec3 uFireC, uFairyC;
vec3 tx(sampler2D s, vec2 q) { return pow(max(texture(s, q).rgb, 0.), vec3(2.2)); }
float h1(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hand(vec2 p, float a, float l, float w) { vec2 d = vec2(sin(a), cos(a)); float u = clamp(dot(p, d), -.16, l), e = length(p - d * u) - w * (1. - .55 * max(u, 0.) / l); return 1. - smoothstep(-.012, .018, e); }
void main() { vec2 q = (v - .5) * uCrop + .5; vec3 n = tx(uNight, q), w = tx(uWarm, q), f = tx(uFairy, q), l = texture(uFire, q).rgb; float sky = smoothstep(.3, .9, l.g), fl = l.r * l.r;
  n = mix(n, n * vec3(.80, .92, 1.10), .6); vec3 c = n * uNL;
  // stars, few and small, only high up
  vec2 g = q * vec2(96., 54.), i = floor(g), r = fract(g) - .5; float s = h1(i + 3.); if (s > .93) { vec2 e = (vec2(h1(i + 9.), h1(i + 17.)) - .5) * .7; float b = 1. - smoothstep(.02, .075, length(r - e)); c += vec3(.55, .65, .9) * b * b * sky * smoothstep(.62, .95, q.y) * (.45 + .3 * sin(uT * (1. + 3. * h1(i + 5.)) + s * 900.)) * (s - .93) * 11.; }
  w = w * w / (w + .018) * 1.22 * vec3(1.06, .94, .80);   // the lamps' pools stand out from the haze
  vec2 k = v - uC0; float D = uCx.x * uCy.y - uCx.y * uCy.x; vec2 p = vec2(k.x * uCy.y - k.y * uCy.x, uCx.x * k.y - uCx.y * k.x) / D; float R = length(p);
  c += w * uWL + f * uFL * uFairyC + fl * uFireC * (1. - sky);
  if (R < 1.) { c += vec3(1., .66, .26) * uChime * .28; float m = max(hand(p, uHands.x, .50, .062), hand(p, uHands.y, .78, .045)); m = max(m, 1. - smoothstep(.06, .085, R)); c = mix(c, vec3(.012, .011, .014), m * .95); }
  c += vec3(1., .60, .22) * uChime * .16 * exp(-max(R - 1., 0.) * 1.8) * step(1., R);
  o = vec4(c, sky); }`;
// the fairy lights the camera sees: where they are came out of Blender with the picture
const BULB_V = HEAD + `layout(location=0) in vec4 aP; uniform mat4 uVP; uniform vec3 uEye, uR, uU, uTone; uniform float uPx, uT, uBeats, uLit, uPulse[4]; out vec2 v; flat out vec3 c;
vec3 hue(float h) { return clamp(abs(fract(h + vec3(0., .667, .333)) * 6. - 3.) - 1., 0., 1.); }
void main() { vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; float i = float(gl_InstanceID), dist = length(uEye - aP.xyz), s = max(.062, uPx * dist * 1.5); v = q; float n = fract(sin(i * 12.9898) * 43758.5453);
  // a slow light runs along each string; a kick lights one bulb in four
  float run = .5 + .5 * sin(aP.x * 1.1 - uBeats * 1.5708 + aP.w * 2. + (aP.w == 1. ? aP.y * 2.4 : 0.)), k = uPulse[gl_InstanceID % 4]; float b = (.34 + .42 * run * run + .12 * sin(uT * (1. + n * 2.) + n * 40.)) * uLit + 1.25 * k;
  vec3 gold = vec3(1., .58, .20), many = mix(vec3(1), hue(floor(n * 5.) / 5. + .02), .82); c = mix(mix(gold, vec3(.62, .82, 1.), uTone.x), many, uTone.y) * b * 2.1; gl_Position = uVP * vec4(aP.xyz + (uR * q.x + uU * q.y) * s, 1.); }`;
const BULB_F = HEAD + `in vec2 v; flat in vec3 c; out vec4 o; void main() { float r = length(v), a = 1. - smoothstep(.2, 1., r); o = vec4(c * a * a + c.ggg * .35 * (1. - smoothstep(0., .45, r)), 0.); }`;
// fireworks: every spark is a short streak between where it was and where it is. uShell: place, age (< 0 still rising)
const FIRE_V = HEAD + COMMON + `uniform mat4 uVP; uniform vec4 uShell[${SHELLS}], uLook[${SHELLS}]; uniform vec3 uTint[${SHELLS}]; uniform vec2 uRes; out vec2 v; flat out vec3 c;
vec3 at(vec3 o, vec3 d, float a, float drag, float fall) { return o + d * (1. - exp(-drag * a)) / drag - vec3(0, fall * (a - (1. - exp(-1.4 * a)) / 1.4) , 0); }
void main() { int s = gl_InstanceID / ${SPARKS}, i = gl_InstanceID % ${SPARKS}; vec4 S = uShell[s], K = uLook[s], h = hash(float(i), 21. + K.x); float a = S.w, kind = K.y, life = K.z * mix(.72, 1., h.w); v = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; gl_Position = vec4(0, 0, 9, 1); c = vec3(0); vec3 p0, p1; float w = 1.3;
  if (a > 50. || a > life) return;
  if (a < 0.) { if (i > 0) return; float u = -a; p1 = S.xyz - vec3(sin(u * 3. + K.x) * .5, 13. * u + 7. * u * u, 0); u += .16; p0 = S.xyz - vec3(sin(u * 3. + K.x) * .5, 13. * u + 7. * u * u, 0); c = vec3(1., .62, .28) * .8; }
  else { float z = h.x * 2. - 1., f = h.y * 6.2832; vec3 d = vec3(sqrt(1. - z * z) * vec2(cos(f), sin(f)), z).xzy; if (kind > 1.5 && kind < 2.5) d = i % 3 > 0 ? normalize(vec3(cos(f), sin(f) * .42 + cos(f) * .25, sin(f))) : d * .45;
    float drag = kind < .5 ? 2.1 : 1.7, sp = K.w * drag * (kind < 2.5 && kind > 1.5 ? 1. : mix(.80, 1.04, h.z)), fall = kind > .5 && kind < 1.5 ? 2.7 : 1.7, tr = kind > .5 && kind < 1.5 ? .55 : .20; d *= sp; p1 = at(S.xyz, d, a, drag, fall); p0 = at(S.xyz, d, max(0., a - tr * min(1., a * 3.)), drag, fall);
    float u = a / life, b = (1. - u) * (1. - .45 * u) * smoothstep(0., .16, a) * 1.6; if (u > .45) b *= .55 + .9 * step(.5, fract(h.z * 7. + a * (7. + 6. * h.y))); vec3 t = kind > .5 && kind < 1.5 ? mix(vec3(1., .66, .28), vec3(1., .36, .10), u) : mix(uTint[s], i % 5 == 0 ? vec3(1., .85, .6) : uTint[s], .8); c = mix(vec3(1., .95, .88), t, smoothstep(0., .22, a)) * b; w = 1.5; }
  vec4 A = uVP * vec4(p0, 1.), B = uVP * vec4(p1, 1.); vec2 m = (B.xy / B.w - A.xy / A.w) * uRes; float L = length(m); vec2 e = L > .001 ? m / L : vec2(1, 0); w *= max(.8, uRes.y / 1080.) * mix(.45, 1., v.x * .5 + .5); vec4 P = v.x < 0. ? A : B; P.xy += (e * v.x + vec2(-e.y, e.x) * v.y) * w * 2. / uRes * P.w; gl_Position = P; }`;
const FIRE_F = HEAD + `in vec2 v; flat in vec3 c; out vec4 o; uniform sampler2D uMask; uniform vec2 uCrop, uRes; void main() { float s = smoothstep(.4, .95, texture(uMask, (gl_FragCoord.xy / uRes - .5) * uCrop + .5).g); o = vec4(c * s * (1. - v.y * v.y) * pow(max(v.x * .5 + .5, 0.), 1.6) * 1.35, 0.); }`;
const BLUR = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uTex; uniform vec2 uD; uniform float uCut; void main() { vec4 c = vec4(0); float s = 0.; for (int i = -6; i <= 6; i++) { float w = exp(-float(i * i) / 14.); vec4 t = texture(uTex, v + uD * float(i)); t.rgb = max(t.rgb - uCut, 0.); c += t * w; s += w; } o = c / s; }`;
const FINAL = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uTex, uGlow, uNear; uniform float uI;
void main() { vec3 c = texture(uTex, v).rgb; vec4 n = texture(uNear, v); c = c * (1. - n.a) + n.rgb; c += texture(uGlow, v).rgb * .55; c *= uI; vec2 q = v - .5; c *= 1. - .8 * dot(q, q);
  float top = max(c.r, max(c.g, c.b)) + 1e-4; vec3 each = c * (1. + c * .10) / (1. + c * .62), hue = c / top * (top * (1. + top * .10) / (1. + top * .62)); c = mix(each, hue, .6); c = pow(max(c, 0.), vec3(1. / 2.2)); c = mix(c, c * c * (3. - 2. * c), .38); float r = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453); o = vec4(c + (r - .5) / 255., 1.); }`;

export function createScene() {
  let gl = null, P, tex = [], fbo = [], bufs = [], vaos = [], S, F, W = 0, H = 0, rs = 1, wh = 108, cam, art, seed = 1, start = 1, cur = 0, wcur = 0, strokes = makeStrokes(), empty, bulbs, clk;
  const st = {}, zero = () => ({ t: null, storm: 0, hang: 0, kicks: [], n: 0, level: 0, lift: 0, gustAt: null, party: 0, shells: [], sn: 0, clock: clock(), pulse: [0, 0, 0, 0] }), qa = { frames: 0, strokes: 0, view: {} }; Object.assign(st, zero());
  const prog = (vs, fs) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(h)); gl.attachShader(p, h); gl.deleteShader(h); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p)); const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[n] = gl.getUniformLocation(p, n); } return { p, u }; };
  const target = (w, h, fmt = gl.RGBA16F, n = 1, filter = gl.LINEAR) => { const f = gl.createFramebuffer(); fbo.push(f); gl.bindFramebuffer(gl.FRAMEBUFFER, f); const t = []; for (let i = 0; i < n; i++) { const x = gl.createTexture(); tex.push(x); gl.bindTexture(gl.TEXTURE_2D, x); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0); t.push(x); } gl.drawBuffers(t.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('this GPU cannot draw to float textures'); return { f, t, w, h }; };
  const free = o => { for (const t of o.t) { gl.deleteTexture(t); tex = tex.filter(x => x !== t); } gl.deleteFramebuffer(o.f); fbo = fbo.filter(x => x !== o.f); };
  const use = (p, textures = {}, vals = {}) => { gl.useProgram(p.p); let i = 0; for (const [k, t] of Object.entries(textures)) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(p.u[k], i++); } for (const [k, v] of Object.entries(vals)) { const l = p.u[k]; if (l === undefined) continue; if (typeof v === 'number') gl.uniform1f(l, v); else if (v.length === 16) gl.uniformMatrix4fv(l, false, v); else gl['uniform' + v.length + 'fv'](l, v); } };
  const full = o => { gl.bindFramebuffer(gl.FRAMEBUFFER, o ? o.f : S.out); gl.viewport(0, 0, o ? o.w : W, o ? o.h : H); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  // the triangle covers the picture with v = 0..1 (FULL makes a corner at 2)
  function sizes() {
    const w = Math.max(2, Math.round(W * rs)), h = Math.max(2, Math.round(H * rs)); cam = camera(W / H); if (F && F.w === w && F.h === h) return;
    if (F) [F.main, F.ga, F.gb, F.na, F.nb].forEach(free);
    const q = k => [Math.max(2, Math.round(w / k)), Math.max(2, Math.round(h / k))]; F = { w, h, main: target(w, h), ga: target(...q(6)), gb: target(...q(6)), na: target(...q(2.5)), nb: target(...q(2.5)) };
  }
  function resize(w, h) { if (w === W && h === H) return; W = w; H = h; if (gl) sizes(); }
  // pictures come in decoded with their first row at the bottom (flipY)
  function init(g, { width, height, seed: s = 1, renderScale = 1, flakes, night, warm, fairy, fire, lights }) {
    gl = g; W = width; H = height; rs = renderScale; seed = s; if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('this GPU cannot draw to float textures'); gl.getExtension('OES_texture_float_linear');
    empty = gl.createVertexArray(); vaos.push(empty);
    P = { adv: prog(FULL, W_ADVECT), push: prog(FULL, W_PUSH), curl: prog(FULL, W_CURL), force: prog(FULL, W_FORCE), div: prog(FULL, W_DIV), pres: prog(FULL, W_PRES), grad: prog(FULL, W_GRAD), fly: prog(FULL, FLY), flake: prog(FLAKE_V, FLAKE_F), back: prog(FULL, BACK), bulb: prog(BULB_V, BULB_F), fire: prog(FIRE_V, FIRE_F), blur: prog(FULL, BLUR), fin: prog(FULL, FINAL) };
    S = { fly: [0, 1].map(() => target(TW, TH, gl.RGBA32F, 4, gl.NEAREST)), out: null }; sizes();
    S.v = [0, 1].map(() => target(WX, wh)); S.p = [0, 1].map(() => target(WX, wh)); S.c = target(WX, wh); S.d = target(WX, wh);
    const pic = im => { const t = gl.createTexture(); tex.push(t); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
    art = { flakes: pic(flakes), night: pic(night), warm: pic(warm), fairy: pic(fairy), fire: pic(fire) }; clk = lights.clock;
    const v = gl.createVertexArray(), b = gl.createBuffer(); vaos.push(v); bufs.push(b); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lights.bulbs), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(0, 1); bulbs = { v, n: lights.bulbs.length / 4 };
    gl.bindVertexArray(null); reset();
  }
  function reset() { start = 1; cur = wcur = 0; strokes.clear(); Object.assign(st, zero()); for (const o of [...S.v, ...S.p]) { gl.bindFramebuffer(gl.FRAMEBUFFER, o.f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } }
  function dispose() { if (!gl) return; tex.forEach(t => gl.deleteTexture(t)); fbo.forEach(f => gl.deleteFramebuffer(f)); bufs.forEach(b => gl.deleteBuffer(b)); vaos.forEach(v => gl.deleteVertexArray(v)); for (const p of Object.values(P)) gl.deleteProgram(p.p); tex = []; fbo = []; bufs = []; vaos = []; F = S = gl = null; }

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
  // one firework, in the open sky: u, v where in the picture; it bursts `wait` seconds from now
  const TINTS = [[1, .20, .16], [.22, .55, 1], [.24, 1, .45], [1, .28, .72], [1, .74, .30], [.66, .38, 1]];
  function shell(t, wait = 0) {
    const i = st.sn++, r = k => rnd(seed + 9, i, k), kind = i % 4 === 1 ? 1 : i % 4 === 3 ? 2 : 0, u = [.40, .84, .10, .66, .26, .52][i % 6] + (r(1) - .5) * .10, v = lerp(.76, .93, r(2)), x = (u * 2 - 1) * cam.tx, y = (v * 2 - 1) * cam.ty;
    const d = [0, 1, 2].map(j => cam.f[j] + cam.r[j] * x + cam.u[j] * y), k = (CAM.eye[2] - FAR) / -d[2]; st.shells.push({ p: [0, 1, 2].map(j => CAM.eye[j] + d[j] * k), at: t + wait, seed: i, kind, life: kind === 1 ? 3.4 : 2.3, size: (kind === 1 ? 10.5 : 9) + 4 * r(3), tint: TINTS[Math.floor(r(4) * 5.99)] }); st.shells = st.shells.slice(-SHELLS);
  }
  // t seconds, beats, kicks [{age?}], energy.level 0..1, hang 0..1 (a breakdown), storm 0..1 (a drop)
  function frame({ t, beats = 0, kicks = [], energy = {}, controls: c = {}, hang = 0, storm = 0 }) {
    const K = knobs({ amount: .5, wind: .5, fall: .5, colour: .5, size: .5, beat: .5, breeze: .5, town: .5, fireworks: .5, ...c }); const dt = st.t === null ? 1 / 60 : clamp(t - st.t, 0, .05); st.t = t; st.level += (clamp01(energy.level ?? .5) - st.level) * Math.min(1, dt * 3);
    st.hang += (hang - st.hang) * Math.min(1, dt * 1.6); if (st.gustAt !== null && t - st.gustAt > 5.5) st.gustAt = null;
    const own = st.gustAt === null ? 0 : smooth((t - st.gustAt) * 2.5) * smooth((5.5 - t + st.gustAt) / 2.2), want = Math.max(storm * K.beat, own); st.storm += (want - st.storm) * Math.min(1, dt * (want > st.storm ? 6 : 1.1)); st.lift *= Math.exp(-dt * 5);
    const on = storm > .5 || own > .5; if (on && st.party < .9 && !st.was) { st.party = 1; if (K.works > 0) { shell(t); shell(t, .3); shell(t, .75); } } st.was = on; if (!on) st.party *= Math.exp(-dt / 8); st.clock.step(dt, st.hang, on);
    for (const _ of kicks) { const i = st.n++; st.pulse[i % 4] = K.beat * (.45 + .55 * st.level); st.kicks.push({ x: (rnd(seed, i, 1) - .5) * cam.wide * .7, y: .8 + 4 * rnd(seed, i, 2), z: 0, at: t, s: K.beat * (.5 + .7 * st.level) }); const every = Math.max(1, Math.round((st.party > .75 ? 2 : 4) / Math.max(.01, K.works))); if (K.works > 0 && st.party > .3 && i % every === 0) shell(t); } st.kicks = st.kicks.filter(k => t - k.at < 1.8).slice(-KICKS); st.shells = st.shells.filter(s => t - s.at < s.life);
    st.pulse = st.pulse.map(x => x * Math.exp(-dt * 5));
    const segs = strokes.take(dt, t); qa.strokes += segs.length; if (dt > 0) {
      const n = dt > .021 ? 2 : 1, d = dt / n; for (let i = 0; i < n; i++) { wind(d, t - dt + d * (i + 1), K, i ? [] : segs.map(s => ({ ...s, vx: s.vx * Math.min(1.5, K.wind ** .5), vy: s.vy * Math.min(1.5, K.wind ** .5) })));
        const A = S.fly[cur], ks = [0, 1, 2, 3].flatMap(j => { const k = st.kicks[j]; return k ? [k.x, k.y, k.z, t - k.at] : [0, 0, 0, 9]; }); use(P.fly, { uA: A.t[0], uB: A.t[1], uC: A.t[2], uD: A.t[3], uW: S.v[wcur].t[0] }, { uVP: cam.vp, uSpan: [2 * cam.tx, 2 * cam.ty], uTop: cam.top, uDt: d, uT: t, uFall: K.fall, uShare: Math.min(1, K.share * (.88 + .2 * st.level)), uHang: st.hang, uStorm: st.storm, uRate: 1, uGust: K.wind, uLift: st.lift, uStart: start, uFace: FACE });
        gl.uniform4fv(P.fly.u.uKick, ks); gl.uniform1fv(P.fly.u.uKickS, [0, 1, 2, 3].map(j => st.kicks[j]?.s || 0)); full(S.fly[1 - cur]); cur = 1 - cur; start = 0; } }
    if (!qa.skipDraw) draw(t, beats, K, c); qa.frames++; Object.assign(qa.view, { render: [F.w, F.h], storm: +st.storm.toFixed(2), hang: +st.hang.toFixed(2), level: +st.level.toFixed(2), clock: +st.clock.min.toFixed(1), shells: st.shells.length, rejected: strokes.rejected });
  }
  function draw(t, beats, K, c) {
    const A = S.fly[cur], half = Math.tan(CAM.fov * Math.PI / 360), crop = [cam.tx / (half * CAM.aspect), cam.ty / half], px = 2 * cam.ty / F.h, off = 1 - st.hang, chime = st.clock.chime;
    const light = [0, 0, 0]; for (const s of st.shells) { const a = t - s.at; if (a < 0) continue; const k = smooth(a / .12) * Math.exp(-a * 1.9) * (s.kind === 1 ? .8 : 1); (s.kind === 1 ? [1, .7, .42] : s.tint).forEach((x, i) => { light[i] += (x * .5 + .5) * k; }); } const most = Math.max(...light, 1e-6), fire = light.map(x => x / most * (1 - Math.exp(-most)) * K.works ** .5);
    const [x0, xr, xu] = [[0, 0], [clk[3], 0], [0, clk[3]]].map(([a, b]) => project(cam, [clk[0] + a, clk[1] + b, clk[2]])), sub = (a, b) => [a[0] - b[0], a[1] - b[1]], m = st.clock.min;
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    use(P.back, { uNight: art.night, uWarm: art.warm, uFairy: art.fairy, uFire: art.fire }, { uCrop: crop, uNL: 1.12 * K.town ** .6, uWL: K.town * (.80 + .02 * Math.sin(t * .7)) * (.45 + .55 * off), uFL: K.town * (.34 + .30 * off), uT: t, uChime: chime, uAsp: W / H, uFireC: fire.map(x => x * .26 * K.town ** .5), uFairyC: [lerp(1, .75, K.ice), lerp(1, 1.1, K.ice), lerp(1, 2.6, K.ice)], uC0: x0, uCx: sub(xr, x0), uCy: sub(xu, x0), uHands: [m / 720 * 2 * Math.PI, m / 60 * 2 * Math.PI] }); full(F.main);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.bindVertexArray(empty);
    if (st.shells.length) { const s6 = [...Array(SHELLS)].map((_, i) => st.shells[i]); use(P.fire, { uMask: art.fire }, { uVP: cam.vp, uRes: [F.w, F.h], uCrop: crop }); gl.uniform4fv(P.fire.u.uShell, s6.flatMap(s => s ? [...s.p, t - s.at < -1.1 ? 99 : t - s.at] : [0, 0, 0, 99])); gl.uniform4fv(P.fire.u.uLook, s6.flatMap(s => s ? [s.seed, s.kind, s.life, s.size] : [0, 0, 1, 1])); gl.uniform3fv(P.fire.u.uTint, s6.flatMap(s => s ? s.tint : [0, 0, 0])); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, SHELLS * SPARKS); }
    gl.bindVertexArray(bulbs.v); use(P.bulb, {}, { uVP: cam.vp, uEye: CAM.eye, uR: cam.r, uU: cam.u, uPx: px, uT: t, uBeats: beats, uLit: (.35 + .65 * off) * K.town ** .5, uTone: [K.ice, K.many, 0] }); gl.uniform1fv(P.bulb.u.uPulse, st.pulse); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, bulbs.n);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.bindVertexArray(empty); use(P.flake, { uA: A.t[0], uB: A.t[1], uC: A.t[2], uD: A.t[3], uTex: art.flakes }, { uVP: cam.vp, uEye: CAM.eye, uR: cam.r, uU: cam.u, uPx: px, uSizeK: K.size, uFace: FACE, uFire: fire, uWarm: K.town ** .5 * (.5 + .5 * off) }); gl.uniform4fv(P.flake.u.uLamp, LAMPS.flat());
    gl.uniform1i(P.flake.u.uBase, NEAR); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, MAX - NEAR);
    // the few flakes close to the camera, out of focus
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.na.f); gl.viewport(0, 0, F.na.w, F.na.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.uniform1i(P.flake.u.uBase, 0); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, NEAR); gl.disable(gl.BLEND);
    for (const [a, b, d] of [[F.na, F.nb, [1, 0]], [F.nb, F.na, [0, 1]]]) { use(P.blur, { uTex: a.t[0] }, { uD: [d[0] * .0011 / cam.tx * cam.ty, d[1] * .0011], uCut: 0 }); full(b); }
    use(P.blur, { uTex: F.main.t[0] }, { uD: [.0026 / cam.tx * cam.ty, 0], uCut: .62 }); full(F.ga); use(P.blur, { uTex: F.ga.t[0] }, { uD: [0, .0052], uCut: 0 }); full(F.gb); use(P.blur, { uTex: F.gb.t[0] }, { uD: [.0052 / cam.tx * cam.ty, 0], uCut: 0 }); full(F.ga);
    use(P.fin, { uTex: F.main.t[0], uGlow: F.ga.t[0], uNear: F.na.t[0] }, { uI: c.intensity ?? 1 }); full(null);
  }
  return { init, resize, frame, dispose, reset, qa,
    stroke(points, now) { if (cam) strokes.put(points, now, cam.wide, cam.high); },   // points in 0..1, see the maths file
    // a click: one puff of air from there, stronger than a kick's
    click(x, y, now) { if (cam) st.kicks.push({ x: (x - .5) * cam.wide, y: CAM.at[1] + (.5 - y) * cam.high, z: 0, at: now, s: 2.6 }); },
    midnight(now) { st.gustAt = now; st.lift = 1; }, firework(now) { if (cam) shell(now, .9); }, setRenderScale(k) { rs = k; if (gl) sizes(); },
    readState() { const o = S.fly[cur], r = []; gl.bindFramebuffer(gl.FRAMEBUFFER, o.f); for (let i = 0; i < 4; i++) { const a = new Float32Array(MAX * 4); gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); gl.readPixels(0, 0, TW, TH, gl.RGBA, gl.FLOAT, a); r.push(a); } gl.readBuffer(gl.COLOR_ATTACHMENT0); return r; } };   // for tests only
}
