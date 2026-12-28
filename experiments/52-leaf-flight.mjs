// 52 · the leaves' flight, a module of its own so that another scene (53 Cyber Leaves) imports it and does not copy it
// (the user, 27 Dec). Ported from the prototype (claude/falling-leaves, prototype/52-falling-leaves/, 98fe89fa), whose
// look is approved: the wind's and the flight's shaders are its own, unchanged but for the variant's numbers below,
// which are written into them where the prototype had them as constants.
//   wind     a 2D incompressible flow across the picture, WX x WH cells, PRESSURE Jacobi steps; closed at the ground,
//            open at the sides and the top, so a push comes back as a swirl on each side
//   leaves   MAX leaves in four RGBA32F textures (A place, time lain; B speed, lives; C turn, a quaternion; D spin, glow),
//            stepped in one pass with four outputs. A leaf is a thin plate: strong drag through its face, little along
//            it, the push acting ahead of its middle, so flutter, glide and tumble come out of the forces. Nothing is
//            read back, except by read() (tests and the scene's motion check)
//   strokes  a gesture's points become short segments of push, spread over the time until the next reading (a slow
//            source pushes smoothly); only movement makes wind
//
// The interface (52 uses nothing else):
//   programKit, cleanState    the GL helpers the flight uses, for a scene that draws it (compile/link/use; clean state)
//   createFlight(gl, tune?)   compiles the programs (linking runs in parallel where the driver can), makes the state
//                             and the wind targets. Throws (having freed what it made) when the device cannot.
//     .linked(par)            true once every program has linked (par: KHR_parallel_shader_compile or null); throws
//                             a link error with its log
//     .step(input)            one frame: { dt, t, cam, sun, share, push, fall, breeze, level, hang, storm, lift,
//                             kicks: [{ x, y, z, age, s }], segs } (cam: what camera() gives; level, hang, storm 0..1;
//                             push the knob's wind factor; segs from makeGestures().take). One or two substeps
//     .tex                    { A, B, C, D, wind }: the textures to draw from (current after step)
//     .reset()                the start again: most leaves on the ground, some in the air, the air still
//     .read()                 the four state textures as Float32Arrays (a stall: tests and checks only)
//     .live / .dispose()      the GL objects it holds; free them all
//   makeGestures()            the gesture's events -> strokes: .event(ev, cam) returns { puff: { x, y } } for a click,
//                             .take(dt, now) the segments for this frame, .clear(), .active
//   motionOf(read())          the leaves in the air: how many, and their mean speed (m/s)
//   COMMON, TW, TH, MAX       the hash and quaternion helpers and the state's layout, for a scene's leaf shader
//   FLIGHT                    the defaults of what a variant may set differently (tune); CLEAR and SINK for 53
//   (the frame's drive between the music and step() is the maths' driveStep, 52-falling-leaves-math.mjs)
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), clamp01 = x => clamp(x, 0, 1);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = x => { const t = clamp01(x); return t * t * (3 - 2 * t); };
export function rnd(seed, i, k = 0) { let h = (seed * 374761393 + i * 668265263 + k * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h = Math.imul(h, 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; }

export const TW = 128, TH = 64, MAX = TW * TH;
// what a variant may set: the prototype's numbers. near: leaves (by id) that fly close to the camera; turn: how hard a
// kick turns a leaf's face to the sun; ring: the kick's ring of air (speed m/s, width m, decay /s, life s)
// CLEAR: at the start, lying leaves within HALF m of the middle go to the sides, SHARE of them, to FROM + SPREAD x hash
// m (HALF 0: none, the line is not written). SINK: the seconds a lying leaf waits before it sinks, [base, + hash x], in
// the middle and at the sides, mixed over EDGE m from the middle (MID equal to SIDE: one wait, 52's own line). 53 sets
// both (a street with a clear middle); with these defaults the shader text is 52's.
export const FLIGHT = { WX: 192, WH: 108, PRESSURE: 24, KICKS: 4, NEAR: 36, GRAVITY: 4.2, TURN: 34, RING: { SPEED: 9, WIDTH: 0.75, DECAY: 2.6, LIFE: 1.8 },
  CLEAR: { HALF: 0, SHARE: 0.75, FROM: 2.4, SPREAD: 3.6 }, SINK: { MID: [16, 30], SIDE: [16, 30], EDGE: [1.2, 3] } };
const f1 = x => { const s = String(+x); return /[.e]/.test(s) ? s : s + '.'; };
// the two lines CLEAR and SINK write into the shader; with HALF 0 and MID = SIDE they are 52's own text
const clearLine = c => (c.HALF > 0 ? ` if (abs(p.x) < ${f1(c.HALF)} && t.z < ${f1(c.SHARE)}) p.x = sign(p.x + 1e-4) * (${f1(c.FROM)} + ${f1(c.SPREAD)} * t.w);` : '');
const waitOf = w => `${f1(w[0])} + ${f1(w[1])} * h.y`;
const sinkWait = k => (k.MID[0] === k.SIDE[0] && k.MID[1] === k.SIDE[1] ? waitOf(k.MID) : `mix(${waitOf(k.MID)}, ${waitOf(k.SIDE)}, smoothstep(${f1(k.EDGE[0])}, ${f1(k.EDGE[1])}, abs(p.x)))`);

export const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
`;
export const FULL = HEAD + `out vec2 v; void main() { v = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0; gl_Position = vec4(v * 2.0 - 1.0, 0.0, 1.0); }`;
export const COMMON = `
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
const flyShader = T => HEAD + COMMON + `
layout(location=0) out vec4 oA; layout(location=1) out vec4 oB; layout(location=2) out vec4 oC; layout(location=3) out vec4 oD;
uniform sampler2D uA, uB, uC, uD, uW; uniform mat4 uVP; uniform vec2 uWS, uSpan; uniform float uDt, uT, uFall, uShare, uHang, uStorm, uRate, uGust, uLift, uStart; uniform vec4 uKick[${T.KICKS}]; uniform float uKickS[${T.KICKS}]; uniform vec3 uSun;
float sq(float x) { return x * x; }   // never pow(x, 2.): pow of a negative number is undefined, NaN on Apple's GPUs
float n3(vec3 p) { return sin(p.x + 1.7 * sin(p.y * .8 + p.z)) * cos(p.y * 1.1 - .6 * p.z + sin(p.x * .7)); }
vec3 place(float id, float life, float top) { vec4 h = hash(id, life * 3. + 11.); float z = id < ${f1(T.NEAR)} ? 4.2 + 1.9 * h.x : 3.6 - 13. * pow(h.x, 1.25); float half_ = uSpan.x * (9. - z) * .5 + .9; return vec3((h.y * 2. - 1.) * half_, top > .5 ? min(8.6, 1.7 + (9. - z) * uSpan.y * .5 + 1.4) + h.z * 2.6 : h.z * 6.5, z); }
void main() {
  ivec2 ij = ivec2(gl_FragCoord.xy); float id = float(ij.x + ij.y * ${TW}); vec4 A = texelFetch(uA, ij, 0), B = texelFetch(uB, ij, 0), C = texelFetch(uC, ij, 0), D = texelFetch(uD, ij, 0), h = hash(id, 1.), h2 = hash(id, 2.);
  bool live = hash(id, 5.).x < uShare || id < ${f1(T.NEAR)} && hash(id, 5.).y < .4 + .6 * uShare;
  if (uStart > .5) {   // the first picture: most lie on the ground already, some are in the air
    vec3 p = place(id, 0., 0.); vec4 q = normalize(hash(id, 9.) * 2. - 1.); bool lie = h.x > .20 && id >= ${f1(T.NEAR)}; vec4 t = hash(id, 4.);
    if (lie) { p.y = .02;${clearLine(T.CLEAR)} float a = t.x * 6.283; q = normalize(mul(vec4(0, sin(a), 0, cos(a)), vec4(sin(-.785), 0, 0, cos(.785)) + vec4(.16 * (t.yzw - .5), 0))); }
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
  float in_ = 1. - smoothstep(1.5, 9., R); vec3 storm = vec3(ta * 6.2 * min(R / core, core / R * 1.3), 0.).xzy; storm.xz -= r / R * 1.9 * clamp(R - core, -1., 1.6); storm.y = (3.9 * exp(-sq((R - core) / 1.5)) + .9) * (1. - smoothstep(3.2, 6.4, p.y)); storm.xz += r / R * 3.4 * smoothstep(3.6, 5.6, p.y); storm.y -= 2.6 * smoothstep(1.2, 2.8, R - core); air += storm * uStorm * in_ * own;
  float kw = 0.;
  for (int i = 0; i < ${T.KICKS}; i++) { float a = uKick[i].w, R2 = distance(p.xy, uKick[i].xy) , ring = exp(-sq((R2 - a * ${f1(T.RING.SPEED)} - .3) / ${f1(T.RING.WIDTH)})) * exp(-a * ${f1(T.RING.DECAY)}) * uKickS[i]; kw += ring; air += vec3((p.xy - uKick[i].xy) / (R2 + .3) * vec2(1.6, .9) + vec2(0, .8), .5 * (h.z - .5)) * ring * 1.5; }
  bool flying = lie < 0.;
  if (!live) { if (flying) { if (p.y < -.6) p.y = -9.; } }
  if (flying) {
    for (int k = 0; k < 2; k++) { float dt = uDt * .5; vec3 n = rot(q, vec3(0, 0, 1)), rel = air - vel; float sp = length(rel), vn = dot(rel, n); vec3 rt = rel - vn * n; float ts = length(rt);
      // a plate: strong drag through its face, little along it, so it slides the way it leans
      float cn = (7.5 / mass) * (.45 + sp) , ct = (1.7 / mass) * (.45 + sp); vec3 to = (vn * n * cn / (1. + dt * cn) + rt * ct / (1. + dt * ct));
      vel += dt * (to + vec3(0, -${f1(T.GRAVITY)} * uFall * mix(1., .10, uHang) * mix(.8, 1.15, h2.x), 0));
      // the push acts ahead of the middle: that turns the leaf, overshoots, and turns it back
      vec3 lead = -rt / (ts + .05); vec3 tq = cross(lead * (.55 + .5 * h2.y), n * vn * sp) * 5.2 / mass + rot(q, vec3(h2.z - .5, h2.w - .5, (h.x - .5) * 1.4)) * sp * 1.9 + e.zxy * (.6 + .9 * min(gf, 4.)) * (1. - .8 * uHang);
      // a kick turns the leaf's face to the sun
      vec3 to_ = cross(n, uSun * sign(dot(n, uSun) + .001)); tq += to_ * kw * ${f1(T.TURN)};
      w += dt * tq; w *= exp(-dt * (1.5 + .6 * sp + kw * 6.)); w = clamp(w, -11., 11.); q = normalize(q + .5 * dt * mul(vec4(w, 0), q)); p += dt * vel; }
    float gy = .02;
    if (p.y < gy && p.z < 7. && p.y > -.5) { p.y = gy; if (vel.y < 0.) vel.y *= -.08; vel.xz *= exp(-uDt * 5.); w *= exp(-uDt * 7.);
      vec3 n = rot(q, vec3(0, 0, 1)); w += uDt * 26. * cross(n, vec3(0, sign(n.y + .001), 0)); if (length(vel) < .35 && abs(n.y) > .82 && gf < .9 && uStorm < .1) { lie = 0.; vel = vec3(0); w = vec3(0); } }
  } else {   // lying: a strong enough gust near the ground, a kick or the whirl takes it up again
    lie += uDt * uRate; float near = 1. - smoothstep(.05, .42, s.y - .0) ; float pull = length(f) * near * (.6 + .8 * h.z) + uStorm * in_ * 6. * h2.y + kw * 1.1 * h2.w + uLift * h2.z * 4.; pull /= mass;
    if (pull > 1.15 && lie > .25) { lie = -1.; vel = vec3(f.x * .4, .9 + min(pull, 5.) * .55 * (.4 + h.y), (h.w - .5) * 1.2); w = (hash(id, floor(uT * 7.)).xyz - .5) * 9.; p.y += .02; }
    else { vec3 n = rot(q, vec3(0, 0, 1)); q = normalize(q + .5 * uDt * mul(vec4(cross(n, vec3(0, sign(n.y), 0)) * 1.5 * step(.03, 1. - abs(n.y)) + vec3(0, 0, 0), 0), q)); }
    if (lie > ${sinkWait(T.SINK)} || !live) p.y -= uDt * .05 * (live ? 1. : 3.);   // old ones sink into the litter
  }
  float edge = uSpan.x * (9. - p.z) * .5 + 1.6;
  if (abs(p.x) > edge + 1.5 || p.y < (flying ? -.6 : -.16) || p.y > 14.) {
    if (live) { life += 1.; p = place(id, life, 1.); vel = vec3(0, -.5, 0); lie = -1.; q = normalize(hash(id, life + 40.) * 2. - 1.); w = (hash(id, life + 60.).xyz - .5) * 4.; } else { p = vec3(0, -9, 0); vel = vec3(0); lie = 1.; } }
  glow = max(glow * exp(-uDt * 3.4), min(1., kw * 1.3)); if (any(isnan(p + vel + w)) || any(isnan(q))) { p = place(id, life, 1.); vel = w = vec3(0); q = vec4(0, 0, 0, 1); lie = -1.; }
  oA = vec4(p, lie); oB = vec4(vel, life); oC = q; oD = vec4(w, glow);
}`;
// every shader of the flight, by name (a test reads them: no pow(x, 2.), the variant's numbers written in)
export const flightShaders = (tune = {}) => { const T = tuneOf(tune); return { advect: W_ADVECT, push: W_PUSH, curl: W_CURL, force: W_FORCE, div: W_DIV, pres: W_PRES, grad: W_GRAD, fly: flyShader(T) }; };
export const tuneOf = (tune = {}) => ({ ...FLIGHT, ...tune, RING: { ...FLIGHT.RING, ...(tune.RING || {}) }, CLEAR: { ...FLIGHT.CLEAR, ...(tune.CLEAR || {}) }, SINK: { ...FLIGHT.SINK, ...(tune.SINK || {}) } });

// ------------------------------------------------------------------------------------------------ strokes (no GL)
// A source says where each of its points is, as often as it can: a mouse 60 times a second or more, a lidar 10. There
// is no "pressed": only movement makes wind. A point is { k, x, y } with x, y from 0 to 1, 0, 0 top left; r its size
// (1 a hand, 2 a person). Out come short segments for the fluid, spread over the time until the next reading, so a
// slow source gives a smooth push. The prototype's makeStrokes, unchanged:
//   JUMP     a step faster than this is a swapped or new body, not a gust: it starts again from there
//   STILL    slower than this is noise or someone standing: no wind (it eases in up to twice that)
//   LOST     no reading for this long: the point is gone
// (a sensor's own faults, a jump of 14 m/s or a body standing at 0.7 m/s, are its adapter's: PR 3's bodies adapter)
export const STROKE = { JUMP: 14, STILL: .28, LOST: .35, MAX: 9 };   // metres a second, seconds
export function makeStrokes() {
  const at = new Map(); let rejected = 0;
  return {
    get rejected() { return rejected; }, get size() { return at.size; },
    clear() { at.clear(); },
    has(k) { return at.has(k); }, forget(k) { at.delete(k); },
    put(points, now, wide, high) {   // now in seconds
      for (const p of points) {
        const x = (p.x - .5) * wide, y = (.5 - p.y) * high, o = at.get(p.k);
        if (!o || now - o.t > STROKE.LOST) { at.set(p.k, { x, y, t: now, vx: 0, vy: 0, r: p.r || 1, left: 0, px: x, py: y }); continue; }
        const dt = now - o.t; if (dt < .004) continue;
        let vx = (x - o.x) / dt, vy = (y - o.y) / dt; const v = Math.hypot(vx, vy);
        if (v > (p.jump || STROKE.JUMP * 3)) { rejected++; Object.assign(o, { x, y, t: now, vx: 0, vy: 0, left: 0, px: x, py: y }); continue; }
        const k = smooth((v - (p.still || STROKE.STILL)) / (p.still || STROKE.STILL)) * Math.min(1, STROKE.MAX / (v || 1));
        Object.assign(o, { px: o.x, py: o.y, x, y, t: now, vx: vx * k, vy: vy * k, r: p.r || 1, left: dt, span: dt });
      }
    },
    take(dt, now) {   // the segments to push into the fluid during this frame
      const out = [];
      for (const [k, o] of at) {
        if (now - o.t > STROKE.LOST * 2) { at.delete(k); continue; }
        if (!(o.left > 0) || !(o.vx || o.vy)) continue;
        const a = 1 - o.left / o.span, use = Math.min(dt, o.left), b = a + use / o.span; o.left -= use;
        out.push({ ax: lerp(o.px, o.x, a), ay: lerp(o.py, o.y, a), bx: lerp(o.px, o.x, b), by: lerp(o.py, o.y, b), vx: o.vx, vy: o.vy, r: o.r, w: use });
      }
      return out;
    },
  };
}

// The gesture (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md, with the brief's two optional additions): runs of events
// { phase: 'start' | 'move' | 'end', x, y, id = 0, r = 1, t } with x, y 0..1 across the picture, 0, 0 top left; t the
// host's frame time in s. Each id is one stroke. A click is a start and an end at one point: under CLICK.MS and under
// CLICK.FAR of the picture it is a puff of air there. A start with no event for GUARD s is dropped (the host always
// sends the end; this only guards the scene against a source that does not).
export const GESTURE = { CLICK_MS: 400, CLICK_FAR: 0.012, GUARD: 0.7 };
export function makeGestures() {
  const strokes = makeStrokes(), open = new Map(); let puffs = 0, ended = 0, dropped = 0;
  const num = (v, d) => (Number.isFinite(+v) ? +v : d);
  return {
    strokes, get active() { return open.size; }, get puffs() { return puffs; }, get ended() { return ended; }, get dropped() { return dropped; },
    clear() { strokes.clear(); open.clear(); },
    event(ev, cam) {
      if (!ev || !cam) return null;
      const id = String(ev.id ?? 0), x = clamp01(num(ev.x, 0.5)), y = clamp01(num(ev.y, 0.5)), r = clamp(num(ev.r, 1), 0.25, 4), t = num(ev.t, 0), k = 'g' + id;
      if (ev.phase === 'start') { strokes.forget(k); open.set(id, { x, y, t0: t, at: t, far: 0 }); strokes.put([{ k, x, y, r }], t, cam.wide, cam.high); return null; }
      const g = open.get(id); if (!g) return null;   // a move or an end for a gesture that never started (or was dropped)
      g.far = Math.max(g.far, Math.hypot(x - g.x, y - g.y)); g.at = t;
      strokes.put([{ k, x, y, r }], t, cam.wide, cam.high);
      if (ev.phase === 'end') { open.delete(id); ended++; if (g.far < GESTURE.CLICK_FAR && (t - g.t0) * 1000 < GESTURE.CLICK_MS) { puffs++; return { puff: { x: g.x, y: g.y } }; } }
      return null;
    },
    take(dt, now) {
      for (const [id, g] of open) if (now - g.at > GESTURE.GUARD) { open.delete(id); strokes.forget('g' + id); dropped++; }
      return strokes.take(dt, now);
    },
  };
}

// the leaves in the air, from read(): how many of those in use fly, and their mean speed (the scene's motion check: a
// NaN puts a leaf back at the top, so a fault would look like a still picture, not a broken one)
export function motionOf(state) {
  const [A, B] = state; let n = 0, s = 0;
  for (let i = 0; i < MAX; i++) { const y = A[i * 4 + 1], lie = A[i * 4 + 3]; if (!(lie < 0) || y < -5 || y > 13) continue; const v = Math.hypot(B[i * 4], B[i * 4 + 1], B[i * 4 + 2]); if (!Number.isFinite(v)) return { flying: n, speed: NaN, nan: true }; n++; s += v; }
  return { flying: n, speed: n ? s / n : 0, nan: false };
}

// ------------------------------------------------------------------------------------------------ the GL side
// Programs, for the flight and for a scene that draws it (52, 53): compile starts the link (on the driver's threads
// where it can); linked(par) finishes them all once KHR_parallel_shader_compile says done (par null: at once) and
// throws a link error with its log, having freed the shaders of every program still waiting; drop() frees those
// shaders (a dispose before the link). keep(o, 'deleteProgram') records the program with its owner
export function programKit(gl, keep, label) {
  const pending = [];
  function compile(vs, fs, name) {
    const p = keep(gl.createProgram(), 'deleteProgram'), sh = [];
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x); sh.push(x); }
    gl.linkProgram(p); const q = { p, sh, name, u: null }; pending.push(q); return q;
  }
  function finish(q) {
    const { p, sh, name } = q;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
      const log = sh.map(x => gl.getShaderInfoLog(x) || '').join(' ') + (gl.getProgramInfoLog(p) || '');
      throw new Error(`${label} ${name}: ${log}`);
    }
    sh.forEach(x => { gl.detachShader(p, x); gl.deleteShader(x); }); q.sh = [];
    const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[n] = gl.getUniformLocation(p, n); }
    q.u = u;
  }
  const drop = () => { for (const q of pending.splice(0)) { q.sh.forEach(x => gl.deleteShader(x)); q.sh = []; } };
  function linked(par) {
    if (!pending.length) return true;
    if (par && pending.some(q => !gl.getProgramParameter(q.p, par.COMPLETION_STATUS_KHR))) return false;
    try { for (const q of pending) finish(q); } catch (e) { drop(); throw e; }
    pending.length = 0; return true;
  }
  const use = (q, textures = {}, vals = {}) => { gl.useProgram(q.p); let i = 0; for (const [k, t] of Object.entries(textures)) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(q.u[k], i++); } for (const [k, v] of Object.entries(vals)) { const l = q.u[k]; if (l === undefined) continue; if (typeof v === 'number') gl.uniform1f(l, v); else if (v.length === 16) gl.uniformMatrix4fv(l, false, v); else gl['uniform' + v.length + 'fv'](l, v); } };
  return { compile, linked, drop, use, get waiting() { return pending.length; } };
}
// The state a pass must not inherit from whatever drew before (the skill: "it must start clean"): another scene in the
// slot, or the host, may leave a mask, a scissor, a stencil or blending on
export function cleanState(gl) {
  gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.STENCIL_TEST);
  gl.colorMask(true, true, true, true); gl.depthMask(true);
}

export function createFlight(gl, tune = {}) {
  const T = tuneOf(tune), own = new Map(), WX = T.WX, WH = T.WH;
  const keep = (o, del) => { if (o) own.set(o, del); return o; };
  const freeAll = () => { for (const [o, d] of own) gl[d](o); own.clear(); };
  let P = null, S = null, cur = 0, wcur = 0, start = 1, empty = null;
  const kit = programKit(gl, keep, '52 leaf flight'), { compile, use } = kit;
  // a target: textures with a framebuffer, checked; an incomplete one throws (createFlight frees everything)
  function target(w, h, fmt, n, filter) {
    const f = keep(gl.createFramebuffer(), 'deleteFramebuffer'); gl.bindFramebuffer(gl.FRAMEBUFFER, f); const t = [];
    for (let i = 0; i < n; i++) { const x = keep(gl.createTexture(), 'deleteTexture'); gl.bindTexture(gl.TEXTURE_2D, x); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0); t.push(x); }
    gl.drawBuffers(t.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE || gl.isContextLost(); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) throw new Error(`52 leaf flight: this device cannot draw to these textures (${w}x${h} framebuffer incomplete)`);
    return { f, t, w, h };
  }
  try {
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('52 leaf flight: this device cannot draw to float textures');
    gl.getExtension('OES_texture_float_linear');
    const sh = flightShaders(T);
    P = Object.fromEntries(Object.entries(sh).map(([k, fs]) => [k, compile(FULL, fs, k)]));
    empty = keep(gl.createVertexArray(), 'deleteVertexArray');
    S = { fly: [0, 1].map(() => target(TW, TH, gl.RGBA32F, 4, gl.NEAREST)), v: [0, 1].map(() => target(WX, WH, gl.RGBA16F, 1, gl.LINEAR)), p: [0, 1].map(() => target(WX, WH, gl.RGBA16F, 1, gl.LINEAR)), c: target(WX, WH, gl.RGBA16F, 1, gl.LINEAR), d: target(WX, WH, gl.RGBA16F, 1, gl.LINEAR) };
  } catch (e) { kit.drop(); freeAll(); throw e; }

  const full = o => { gl.bindFramebuffer(gl.FRAMEBUFFER, o.f); gl.viewport(0, 0, o.w, o.h); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  function clearWind() { cleanState(gl); for (const o of [...S.v, ...S.p]) { gl.bindFramebuffer(gl.FRAMEBUFFER, o.f); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); } gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
  clearWind();

  function wind(dt, t, I, segs) {
    const cam = I.cam, px = [1 / WX, 1 / WH], size = [cam.wide, cam.high], swap = (q, x, v) => { use(q, x, v); full(S.v[1 - wcur]); wcur = 1 - wcur; };
    gl.disable(gl.BLEND); swap(P.advect, { uV: S.v[wcur].t[0] }, { uSize: size, uDt: dt, uKeep: Math.exp(-dt * .55) });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);   // the air under the stroke is carried up to the stroke's own speed, not past it
    for (const s of segs) { use(P.push, {}, { uSize: size, uSeg: [s.ax, s.ay, s.bx, s.by], uVel: [s.vx * .85, s.vy * .85, .56 * s.r ** .7, 1 - Math.exp(-s.w * 26)] }); full(S.v[wcur]); }
    gl.disable(gl.BLEND); use(P.curl, { uV: S.v[wcur].t[0] }, { uPx: px }); full(S.c);
    swap(P.force, { uV: S.v[wcur].t[0], uC: S.c.t[0] }, { uPx: px, uSize: size, uDt: dt, uT: t, uBreeze: I.breeze * (.35 + .75 * I.level) * (1 - .85 * I.hang), uSway: .7 * Math.sin(t * .11) + .35 * Math.sin(t * .29 + 1) });
    use(P.div, { uV: S.v[wcur].t[0] }, { uPx: px }); full(S.d); let k = 0;
    for (let i = 0; i < T.PRESSURE; i++) { use(P.pres, { uP: S.p[k].t[0], uD: S.d.t[0] }, { uPx: px }); full(S.p[1 - k]); k = 1 - k; }
    swap(P.grad, { uP: S.p[k].t[0], uV: S.v[wcur].t[0] }, { uPx: px });
  }
  return {
    tune: T, get live() { return own.size; },
    linked: par => kit.linked(par),
    get tex() { const A = S.fly[cur]; return { A: A.t[0], B: A.t[1], C: A.t[2], D: A.t[3], wind: S.v[wcur].t[0] }; },
    reset() { start = 1; clearWind(); },
    // the prototype's frame(), its simulation half: dt already clamped by the scene (0..0.05 s)
    step(I) {
      const dt = I.dt; if (!(dt > 0)) return 0;
      const n = dt > .021 ? 2 : 1, d = dt / n, t = I.t, push = Math.min(1.5, I.push ** .5), cam = I.cam;
      cleanState(gl);
      for (let i = 0; i < n; i++) {
        wind(d, t - dt + d * (i + 1), I, i ? [] : (I.segs || []).map(s => ({ ...s, vx: s.vx * push, vy: s.vy * push })));
        const A = S.fly[cur], ks = [], ksS = [];
        for (let j = 0; j < T.KICKS; j++) { const k = I.kicks && I.kicks[j]; ks.push(...(k ? [k.x, k.y, k.z, k.age] : [0, 0, 0, 9])); ksS.push(k ? k.s : 0); }
        use(P.fly, { uA: A.t[0], uB: A.t[1], uC: A.t[2], uD: A.t[3], uW: S.v[wcur].t[0] }, { uVP: cam.vp, uWS: [cam.wide, cam.high], uSpan: [2 * cam.tx, 2 * cam.ty], uDt: d, uT: t, uFall: I.fall, uShare: I.share, uHang: I.hang, uStorm: I.storm, uRate: .55 + 1.5 * I.level, uGust: I.push, uLift: I.lift, uStart: start, uSun: I.sun });
        gl.uniform4fv(P.fly.u.uKick, ks); gl.uniform1fv(P.fly.u.uKickS, ksS);
        full(S.fly[1 - cur]); cur = 1 - cur; start = 0;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return n;
    },
    read() {
      const o = S.fly[cur], r = []; gl.bindFramebuffer(gl.FRAMEBUFFER, o.f);
      for (let i = 0; i < 4; i++) { const a = new Float32Array(MAX * 4); gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); gl.readPixels(0, 0, TW, TH, gl.RGBA, gl.FLOAT, a); r.push(a); }
      gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return r;
    },
    dispose() { kit.drop(); freeAll(); P = S = null; },
  };
}
