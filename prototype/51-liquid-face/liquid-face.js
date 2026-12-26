// 51 · Liquid Face: glossy paint poured over a head that is black on black, so only the paint shows it.
//   shape    one even mesh made in Blender (face.glb): head, socle and slab in one skin, the lamps' light baked in its
//            vertex colour (r the key softbox, g the rim softbox, b the occlusion)
//   film     the paint is a thin film on the mesh's vertices, a texel each: its height, and which of four paints is on
//            top. It flows from vertex to vertex, downhill and from thick to thin, faster the thicker it is (h^2), and
//            what passes one edge leaves one vertex and arrives in the other. A thin rest stays behind and holds the front
//   drips    where the film is thick on an overhang it lets go: strings that fall and land on the slab
//   picture  the film's height lifts the surface and rounds its edge; two softboxes, their reflections, a black mirror
// The kick never drives the frame's brightness: it sends a bulge down the stream and a ring through the wet paint.
import * as M from './liquid-face-math.js';

const NS = 12, NR = 40, NH = 4, TW = 512;
const VS = `#version 300 es
out vec2 vUv; void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp isampler2D;
ivec2 at(int i) { return ivec2(i % ${TW}, i / ${TW}); }
`;
const FLOW_FS = HEAD + `
uniform sampler2D uPos, uNor, uH, uC; uniform isampler2D uN0, uN1; uniform int uN, uSrcN;
uniform float uDt, uMob, uDry, uHold; uniform vec4 uSrc[${NS}], uSrcC[${NS}];   // x y z radius; amount (height a second), paint, 0 0
layout(location = 0) out vec4 oH; layout(location = 1) out vec4 oC;
const float G = 1.0, K = 0.75;
float rate(float h, float s, float L, float m) { float e = max(h - uHold * m, 0.0); return min(uMob * e * e * s * uDt / (L * m), 0.085) * e; }
int top(vec4 c) { int p = 0; for (int k = 1; k < 4; k++) if (c[k] > c[p]) p = k; return p; }
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy); int i = q.y * ${TW} + q.x; oH = vec4(0.0); oC = vec4(0.0); if (i >= uN) return;
  vec4 P = texelFetch(uPos, q, 0), C = texelFetch(uC, q, 0); vec4 Hq = texelFetch(uH, q, 0); float h = Hq.r, lift = Hq.b, outq = 0.0, inq = 0.0; int was = top(C); vec4 cin = vec4(0.0);
  ivec4 A = texelFetch(uN0, q, 0), B = texelFetch(uN1, q, 0);
  for (int k = 0; k < 8; k++) {
    int j = k < 4 ? A[k] : B[k - 4]; if (j < 0) continue;
    ivec2 r = at(j); vec4 Q = texelFetch(uPos, r, 0); float hj = texelFetch(uH, r, 0).r, L = distance(P.xyz, Q.xyz), s = (G * (P.y - Q.y) + K * (h - hj)) / L;
    float e = 0.036 * (h - hj) * smoothstep(uHold * 0.5, uHold, min(h, hj)); if (e > 0.0) outq += e; else { inq -= e; cin -= e * texelFetch(uC, r, 0); }   // the skin of the paint pulls itself level
    if (s > 0.0) outq += rate(h, s, L, P.w); else { float a = rate(hj, -s, L, Q.w); inq += a; cin += a * texelFetch(uC, r, 0); }
  }
  for (int k = 0; k < uSrcN; k++) {
    vec3 d = P.xyz - uSrc[k].xyz; float r = uSrc[k].w, g = uSrcC[k].x * uDt * exp(-dot(d, d) / (r * r)); if (g < 1e-7) continue;
    float room = g > 0.0 ? smoothstep(0.075, 0.045, h) : 1.0; g *= room; inq += g; int p = int(uSrcC[k].y); cin[p] += g;
  }
  h = h - outq;
  if (inq > 0.0) { float k = h + inq > 1e-6 ? clamp(2.6 * inq / (h + inq), 0.0, 1.0) : 1.0; C = mix(C, cin / inq, k); h += inq; }
  C = max(C, 0.0); C *= pow(C + 1e-6, vec4(0.09)); C /= max(dot(C, vec4(1.0)), 1e-6);   // a paint covers another, it does not mix with it
  h *= exp(-uDt * uDry); if (P.y < -0.055) h *= 0.96; h -= max(h - 0.026, 0.0) * 1.6 * uDt;   // too thick to hold: it falls away
  // another paint has taken this place: it lies on top of the one before, so the surface is a layer higher from now on
  if (top(C) != was && Hq.r > uHold * 0.45) lift = min(lift + 0.012, 0.021);
  lift *= exp(-uDt / 28.0) * (h < 0.0022 ? 0.98 : 1.0);
  oH = vec4(max(h, 0.0), inq / uDt, lift, 1.0); oC = C;
}`;
const SURF_FS = HEAD + `
uniform sampler2D uPos, uNor, uH, uC; uniform isampler2D uN0, uN1; uniform int uN; uniform float uLast;
layout(location = 0) out vec4 oG; layout(location = 1) out vec4 oC; layout(location = 2) out vec4 oS;   // oS: the layers' slope and height
void main() {
  oS = vec4(0.0); ivec2 q = ivec2(gl_FragCoord.xy); int i = q.y * ${TW} + q.x; oG = vec4(0.0); oC = vec4(0.0); if (i >= uN) return;
  vec3 P = texelFetch(uPos, q, 0).xyz, n = texelFetch(uNor, q, 0).xyz, g = vec3(0.0); vec4 Hq = texelFetch(uH, q, 0); float h = Hq.r, b = Hq.b, bs = b * 2.0, s = h * 2.0, w = 2.0; vec3 gb = vec3(0.0); vec4 c = texelFetch(uC, q, 0) * 2.0;
  ivec4 A = texelFetch(uN0, q, 0), B = texelFetch(uN1, q, 0); float a = 0.0;
  for (int k = 0; k < 8; k++) { int j = k < 4 ? A[k] : B[k - 4]; if (j < 0) continue; ivec2 r = at(j); vec3 d = texelFetch(uPos, r, 0).xyz - P; vec4 Hj = texelFetch(uH, r, 0); float hj = Hj.r; bs += Hj.b; gb += d * (Hj.b - b) / dot(d, d);
    g += d * (hj - h) / dot(d, d); a += 1.0; s += hj; c += texelFetch(uC, r, 0); w += 1.0; }
  g *= 2.0 / max(a, 1.0); g -= n * dot(n, g); oG = uLast > 0.5 ? vec4(g, s / w) : vec4(s / w, 0.0, bs / w, 1.0); gb *= 2.0 / max(a, 1.0); oS = vec4(gb - n * dot(n, gb), bs / w); oC = c / w;
}`;
const READ_FS = HEAD + `
uniform sampler2D uH, uC; uniform isampler2D uPlace; out vec4 o;
void main() { int i = texelFetch(uPlace, ivec2(gl_FragCoord.xy), 0).r; vec4 c = texelFetch(uC, at(i), 0); int p = 0; for (int k = 1; k < 4; k++) if (c[k] > c[p]) p = k; o = vec4(texelFetch(uH, at(i), 0).r, float(p), 0.0, 1.0); }`;

// the light, shared by the film and the strings
const LIGHT = `
uniform vec3 uEye, uPaint[4]; uniform float uShine, uLamp;
const vec3 KEY = vec3(-2.6, 3.6, 2.2), RIM = vec3(3.0, 2.4, -1.4);
float box(vec3 p, vec3 r, vec3 c, vec2 half_, float soft) {   // a softbox seen along r: 1 inside, with soft edges
  vec3 f = normalize(vec3(0.0, 1.0, 0.0) - c); float t = dot(c - p, f) / dot(r, f); if (t <= 0.0) return 0.0;
  vec3 x = normalize(cross(vec3(0.0, 1.0, 0.0), f)), y = cross(f, x), d = p + r * t - c; vec2 a = abs(vec2(dot(d, x), dot(d, y))) - half_;
  return (1.0 - smoothstep(-soft, soft, a.x)) * (1.0 - smoothstep(-soft, soft, a.y)); }
vec3 shade(vec3 alb, vec3 P, vec3 N, vec3 n, vec3 bake, float gloss) {
  vec3 V = normalize(uEye - P), R = reflect(-V, N), lk = normalize(KEY - P), lr = normalize(RIM - P); float nv = clamp(dot(N, V), 0.07, 1.0);
  float vk = smoothstep(0.02, 0.22, bake.r), vr = smoothstep(0.02, 0.25, bake.g);
  float dk = bake.r * clamp((dot(N, lk) + 0.25) / (max(dot(n, lk), 0.0) + 0.25), 0.0, 1.7), dr = bake.g * clamp((dot(N, lr) + 0.25) / (max(dot(n, lr), 0.0) + 0.25), 0.0, 1.7);
  vec3 c = alb * (0.92 * dk + 0.26 * dr + 0.045 * bake.b * (0.6 + 0.4 * N.y)) * uLamp;
  float F = 0.045 + 0.955 * pow(1.0 - nv, 5.0);
  float s = 7.5 * box(P, R, KEY, vec2(0.95), 0.30) * vk + 4.2 * box(P, R, RIM, vec2(0.5, 1.4), 0.25) * vr + 0.10 * smoothstep(0.1, 1.0, R.y) * bake.b;
  return c + F * s * gloss * uShine * uLamp; }
vec3 tone(vec3 c) { c *= 1.25; vec3 k = c * (1.0 + c / 9.0) / (1.0 + 0.55 * c); return pow(clamp(k, 0.0, 1.0), vec3(1.0 / 2.2)); }
`;
const SKIN_VS = HEAD + `
uniform sampler2D uPos, uNor, uLight, uG, uCs, uLift; uniform float uLayer; uniform mat4 uVP; uniform float uFlip;
out vec3 vP, vN, vB, vS; out vec4 vG, vC;
void main() { ivec2 q = at(gl_VertexID); vec3 p = texelFetch(uPos, q, 0).xyz, n = texelFetch(uNor, q, 0).xyz; vG = texelFetch(uG, q, 0); vC = texelFetch(uCs, q, 0); vB = texelFetch(uLight, q, 0).rgb; vec4 S = texelFetch(uLift, q, 0) * uLayer; vS = S.xyz;
  p += n * max(vG.w - ${M.FILM.EDGE.toFixed(4)}, 0.0) + n * S.w; vP = p; vN = n; if (uFlip > 0.5) p.y = -p.y; gl_Position = uVP * vec4(p, 1.0); }`;
const SKIN_FS = HEAD + LIGHT + `
in vec3 vP, vN, vB, vS; in vec4 vG, vC; out vec4 o;
uniform sampler2D uMirror; uniform vec2 uRes; uniform float uFlip, uBare, uLayer; uniform vec4 uHit[${NH}]; uniform float uHitA[${NH}];   // x y z age, strength
void main() {
  if (uFlip > 0.5 && vP.y < 0.004) discard;
  vec3 n = normalize(vN); float h = vG.w, e = ${M.FILM.EDGE.toFixed(4)}, fw = max(fwidth(h), 1e-5), wet = smoothstep(e - 0.6 * fw, e + 0.6 * fw, h);
  float u = clamp((h - e) / ${M.FILM.LENS.toFixed(4)}, 0.004, 1.0), dT = 1.0 + 1.6 * (1.0 - u) / sqrt(u * (2.0 - u)); dT = min(dT, 9.0);
  vec3 g = vG.xyz * dT; g *= min(1.0, 1.7 / max(length(g), 1e-4));
  for (int k = 0; k < ${NH}; k++) if (uHitA[k] > 0.0) { vec3 d = vP - uHit[k].xyz; float r = length(d), a = uHit[k].w, x = r - 1.15 * a; g += d / max(r, 1e-3) * uHitA[k] * exp(-x * x / 0.0035) * sin(x * 55.0) * exp(-3.2 * a) * smoothstep(0.004, 0.012, h); }
  // the paint on top: the largest share wins, with a clean line
  int p = 0; for (int k = 1; k < 4; k++) if (vC[k] > vC[p]) p = k; int s = p == 0 ? 1 : 0; for (int k = 0; k < 4; k++) if (k != p && vC[k] > vC[s]) s = k;
  float d = vC[p] - vC[s], t = 0.5 + 0.5 * smoothstep(0.0, max(1.5 * fwidth(d), 1e-4), d); vec3 alb = mix(uPaint[s], uPaint[p], t), bake = vB;
  // the newer paint lies on the older one as a layer: its edge is round, and its foot is in shade
  { vec3 q1 = dFdx(vP), q2 = dFdy(vP), c1 = cross(q2, n), c2 = cross(n, q1); float det = dot(q1, c1); vec3 gd = vec3(0.0);
    float f = vC[p] - vC[s]; gd = (c1 * dFdx(f) + c2 * dFdy(f)) / (abs(det) > 1e-12 ? det : 1e-12);
    float m = length(gd), rise = length(vS), x = f / max(m, 6.0), on = smoothstep(0.05, 0.24, rise); vec3 up = vS / max(rise, 1e-4);
    g += vS * 1.8;
    if (dot(gd, up) < 0.0) { float dark = clamp(0.45 + 0.9 * dot(normalize(KEY - vP), up), 0.15, 1.0), sh = 1.0 - 0.75 * dark * on * exp(-x * x / 0.0004); bake *= sh; alb *= mix(1.0, sh, 0.35); } }
  vec3 N = normalize(n - g);
  vec3 c = shade(alb, vP, N, n, bake, 1.0), bare = shade(vec3(0.012), vP, n, n, vB, 0.35) * uBare;
  c = mix(bare, c, wet);
  if (uFlip < 0.5 && n.y > 0.7 && vP.y < 0.06) { vec3 V = normalize(uEye - vP); float F = 0.05 + 0.95 * pow(1.0 - max(dot(N, V), 0.0), 5.0); vec3 m = texture(uMirror, gl_FragCoord.xy / uRes + N.xz * 0.05).rgb; m *= m; c += m * F * mix(0.55, 1.5, wet); }
  o = vec4(tone(c), 1.0);
}`;
const TUBE_VS = HEAD + `
uniform vec4 uRing[${NR}]; uniform float uPc[${NR}]; uniform mat4 uVP; uniform float uFlip; out vec3 vP, vN; flat out int vC;
void main() { int seg = gl_VertexID / 6, k = seg / 14, a = seg % 14, c = gl_VertexID % 6; int dk = (c == 1 || c == 2 || c == 4) ? 1 : 0, da = (c == 2 || c == 4 || c == 5) ? 1 : 0;
  int r = k + dk; vec4 R = uRing[r], A = uRing[max(r - 1, 0)], B = uRing[min(r + 1, ${NR - 1})]; float w = float(a + da) / 14.0 * 6.2831853; vec3 o_ = vec3(cos(w), 0.0, sin(w));
  float s = (B.w - A.w) / min(B.y - A.y, -1e-4); vP = R.xyz + o_ * R.w; vN = normalize(vec3(o_.x, clamp(-s, -4.0, 4.0), o_.z)); vC = int(uPc[k]); vec3 p = vP; if (uFlip > 0.5) p.y = -p.y; gl_Position = uVP * vec4(p, 1.0); }`;
const TUBE_FS = HEAD + LIGHT + `
in vec3 vP, vN; flat in int vC; out vec4 o;
void main() { vec3 n = normalize(vN), lk = normalize(KEY - vP), lr = normalize(RIM - vP); o = vec4(tone(shade(uPaint[vC], vP, n, n, vec3(max(dot(n, lk), 0.0), max(dot(n, lr), 0.0), 0.8), 1.0)), 1.0); }`;
const FINAL_FS = HEAD + `
in vec2 vUv; out vec4 o; uniform sampler2D uT; uniform float uExposure, uOpacity; uniform int uFrame;
float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() { vec3 c = texture(uT, vUv).rgb; vec2 d = vUv - 0.5; c *= pow(uExposure, 1.0 / 2.2) * (1.0 - 0.55 * dot(d, d)); c += (h21(gl_FragCoord.xy + float(uFrame % 64) * 7.13) - 0.5) / 255.0; o = vec4(c * uOpacity, 1.0); }`;

export function createScene() {
  let gl = null, P = null, B = null, T = null, W = 0, H = 0, scale = 1, st = null, tex = [], fbo = [], rbo = [];
  const fresh = () => ({ seed: 1, palette: 0, shift: 0, time: 0, acc: 0, lastT: null, beats: null, kicks: [], hits: [], flow: 0.5, streams: [], drips: [], flood: 0, rinse: 0, hand: null, turn: 0, tilt: 0, wantTurn: 0, wantTilt: 0, frames: 0, steps: 0, triggerLog: [], read: null, wet: [], fast: 0.5, slow: 0.5, landed: 0, view: {}, metrics: {} });

  function compile(vs, fs, name) {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`51 ${name}: ${gl.getShaderInfoLog(x)}`); gl.attachShader(p, x); gl.deleteShader(x); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`51 ${name}: ${gl.getProgramInfoLog(p)}`);
    const U = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const u = gl.getActiveUniform(p, i); U[u.name.replace('[0]', '')] = { l: gl.getUniformLocation(p, u.name), t: u.type }; }
    return { p, U };
  }
  function use(k, V) {
    const { p, U } = P[k]; gl.useProgram(p); let unit = 0;
    for (const [n, v] of Object.entries(V)) { const u = U[n]; if (!u) continue; const l = u.l;
      switch (u.t) { case gl.SAMPLER_2D: case gl.INT_SAMPLER_2D: gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(l, unit++); break;
        case gl.FLOAT: v.length === undefined ? gl.uniform1f(l, v) : gl.uniform1fv(l, v); break; case gl.INT: gl.uniform1i(l, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(l, v); break; case gl.FLOAT_VEC3: gl.uniform3fv(l, v); break; case gl.FLOAT_VEC4: gl.uniform4fv(l, v); break; case gl.FLOAT_MAT4: gl.uniformMatrix4fv(l, false, v); break; } }
  }
  function texture(w, h, inf, f, t, data = null, filter = gl.NEAREST) {
    const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); gl.texImage2D(gl.TEXTURE_2D, 0, inf, w, h, 0, f, t, data);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); tex.push(x); return x;
  }
  function frameBuffer(...ts) { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); ts.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0)); gl.drawBuffers(ts.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error('51: this device cannot draw to these textures'); fbo.push(f); return f; }
  const full = (f, w, h) => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, w, h); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.bindVertexArray(B.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); };

  function build(m) {
    const n = m.pos.length / 3, h = Math.ceil(n / TW), pad = (src, c, w = null) => { const a = new Float32Array(TW * h * 4); for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) a[i * 4 + k] = src[i * c + k]; if (w) a[i * 4 + 3] = w(i); } return a; };
    const nb = M.neighbours(m.pos, m.index), rgba = [gl.RGBA32F, gl.RGBA, gl.FLOAT], ints = o => { const a = new Int32Array(TW * h * 4).fill(-1); for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) a[i * 4 + k] = nb[i * 8 + o + k]; return a; };
    // the bare shape is not equally smooth everywhere: where it holds more paint back, the front lags and tongues form
    const grip = i => { const [x, y, z] = [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]], a = Math.atan2(x, z); const f = Math.sin(a * 9 + 1.3 * Math.sin(a * 4 + y * 2)) * 0.5 + Math.sin(a * 17 + 2 + y * 1.5) * 0.3 + Math.sin(x * 23 + z * 19) * 0.2; return 1 + (y > 0.02 ? 0.34 : 0.15) * f; };
    // the baked light, with its grain smoothed out over the neighbours
    let L = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) L[i * 3 + k] = m.light[i * 4 + k] / 65535;
    for (let r = 0; r < 3; r++) { const Q = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { let s = L[i * 3 + k] * 2, w = 2; for (let q = 0; q < 8; q++) { const j = nb[i * 8 + q]; if (j >= 0) { s += L[j * 3 + k]; w++; } } Q[i * 3 + k] = s / w; } L = Q; }
    B = { n, h, count: m.index.length, map: M.topMap(m.pos), places: M.dripPlaces(m.pos, m.nor, nb), pos: m.pos };
    B.tPos = texture(TW, h, ...rgba, pad(m.pos, 3, grip)); B.tNor = texture(TW, h, ...rgba, pad(m.nor, 3)); B.tLight = texture(TW, h, ...rgba, pad(L, 3));
    B.n0 = texture(TW, h, gl.RGBA32I, gl.RGBA_INTEGER, gl.INT, ints(0)); B.n1 = texture(TW, h, gl.RGBA32I, gl.RGBA_INTEGER, gl.INT, ints(4));
    const film = () => { const a = texture(TW, h, ...rgba), b = texture(TW, h, ...rgba); return { h: a, c: b, f: frameBuffer(a, b) }; }; B.a = film(); B.b = film(); B.g = film(); B.s = film(); B.s2 = film(); B.lift = texture(TW, h, ...rgba); gl.deleteFramebuffer(B.g.f); fbo = fbo.filter(f => f !== B.g.f); B.g.f = frameBuffer(B.g.h, B.g.c, B.lift);
    const D = B.places.length; B.tPlace = texture(D, 1, gl.R32I, gl.RED_INTEGER, gl.INT, new Int32Array(B.places.map(p => p.i))); B.tRead = texture(D, 1, ...rgba); B.fRead = frameBuffer(B.tRead); B.pbo = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, B.pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, D * 16, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    B.empty = gl.createVertexArray(); B.vao = gl.createVertexArray(); gl.bindVertexArray(B.vao); B.ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, B.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.index, gl.STATIC_DRAW); gl.bindVertexArray(null);
    clearFilm();
  }
  function clearFilm() { for (const x of [B.a, B.b, B.g, B.s, B.s2]) { gl.bindFramebuffer(gl.FRAMEBUFFER, x.f); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]); } }
  function freePicture() { if (!T) return; for (const t of [T.t, T.m]) { gl.deleteTexture(t); tex = tex.filter(x => x !== t); } for (const f of [T.f, T.ms, T.mf]) { gl.deleteFramebuffer(f); fbo = fbo.filter(x => x !== f); } for (const r of T.r) { gl.deleteRenderbuffer(r); rbo = rbo.filter(x => x !== r); } T = null; }
  function resize(w, h) {
    if (!gl || !(w > 0 && h > 0) || (T && W === w && H === h && T.scale === scale)) return;
    freePicture(); W = w; H = h; const rw = Math.max(8, Math.round(w * scale)), rh = Math.max(8, Math.round(h * scale)), mw = Math.max(4, rw >> 1), mh = Math.max(4, rh >> 1);
    const t = texture(rw, rh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.LINEAR), m = texture(mw, mh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.LINEAR), f = frameBuffer(t), mf = frameBuffer(m), s = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    const rb = (n, fmt, a, b) => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); n ? gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, fmt, a, b) : gl.renderbufferStorage(gl.RENDERBUFFER, fmt, a, b); rbo.push(r); return r; };
    const md = rb(0, gl.DEPTH_COMPONENT24, mw, mh); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, md);
    const c = rb(s, gl.RGBA8, rw, rh), d = rb(s, gl.DEPTH_COMPONENT24, rw, rh), ms = gl.createFramebuffer(); fbo.push(ms); gl.bindFramebuffer(gl.FRAMEBUFFER, ms); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
    T = { t, m, f, mf, ms, r: [c, d, md], w: rw, h: rh, mw, mh, scale };
  }
  function init(g, { width, height, seed = 1, renderScale = 1, model }) {
    gl = g; st = fresh(); st.seed = Math.max(1, Math.round(+seed) || 1); scale = M.clamp(+renderScale || 1, 0.25, 1);
    if (!gl.getExtension('EXT_color_buffer_float')) { gl = null; throw new Error('51 liquid face: needs float render targets'); }
    P = { flow: compile(VS, FLOW_FS, 'flow'), surf: compile(VS, SURF_FS, 'surf'), read: compile(VS, READ_FS, 'read'), skin: compile(SKIN_VS, SKIN_FS, 'skin'), tube: compile(TUBE_VS, TUBE_FS, 'tube'), final: compile(VS, FINAL_FS, 'final') };
    build(model); resize(width, height);
  }
  function dispose() { if (!gl) return; tex.forEach(t => gl.deleteTexture(t)); fbo.forEach(f => gl.deleteFramebuffer(f)); rbo.forEach(r => gl.deleteRenderbuffer(r)); if (P) for (const p of Object.values(P)) gl.deleteProgram(p.p); if (B) { gl.deleteBuffer(B.pbo); gl.deleteBuffer(B.ib); gl.deleteVertexArray(B.vao); gl.deleteVertexArray(B.empty); } if (st.read) gl.deleteSync(st.read); tex = []; fbo = []; rbo = []; gl = P = B = T = null; }

  // ---- what is poured. A stream is its own past: what left the top a moment ago is further down now
  const stream = (id) => ({ id, on: false, past: [], paint: 0, x: 0, z: 0, land: null });
  function pourStep(s, want, C) {   // want: { x, z, flow, paint } or null
    if (want) { s.x = want.x; s.z = want.z; s.paint = want.paint; }
    s.past.unshift({ x: s.x, z: s.z, f: want ? want.flow : 0, p: s.paint }); if (s.past.length > 80) s.past.length = 80;
    const at = s.past, y = i => M.TOP - i * M.STEP * M.FALL; s.land = null;
    for (let i = 0; i < at.length; i++) { const top = M.topAt(B.map, at[i].x, at[i].z); if (y(i) <= top) { s.land = { ...at[i], y: top, i }; break; } if (y(i) < 0) break; }
  }
  const gush = (st_, C, dy = 0) => {   // the bulges: they land on the beats to come, and on the kicks the music itself made
    let e = 0; if (C.w > 0.01 && C.beats !== null) { const b = C.beats + dy / M.FALL / C.sec, k = Math.round(b), d = (b - k) * C.sec * M.FALL; e = Math.exp(-d * d / 0.012) * C.w; }
    for (const t of st_.kicks) { const d = dy - (0.9 - (st_.time - t) * M.FALL); e = Math.max(e, (1 - C.w) * Math.exp(-d * d / 0.012)); } return e * C.g; };

  function step(C) {
    st.time += M.STEP; st.steps++; st.flow += (C.flow - st.flow) * (1 - Math.exp(-M.STEP / 0.6)); st.flood = Math.max(0, st.flood - M.STEP);
    const src = [], srcC = [], area = 4.0 * M.STEP, add = (p, r, vol, paint) => { if (src.length < NS * 4) { src.push(p[0], p[1], p[2], r); srcC.push(vol / (Math.PI * r * r), paint, 0, 0); } };
    // the streams: the main one, the hand's, and four in a flood
    const want = [], b = C.beats || 0, main = M.placeAt(b, st.seed, C.bpb), col = M.colourAt(b, st.shift, C.bpb), f = st.flow, side = M.placeAt(b + 4.5 * C.bpb, st.seed, C.bpb), of = p => (Math.abs(p[0]) > 0.36 ? col + 2 : col) % 4;
    want[0] = f > 0.03 && !(st.rinse > 0) ? { x: main[0], z: main[1], flow: f, paint: of(main) } : null;
    want[6] = f > 0.62 && !(st.rinse > 0) ? { x: side[0], z: side[1], flow: (f - 0.62) * 1.7, paint: (of(side) + 1) % 4 } : null;   // loud: a second stream, in another paint
    want[1] = st.hand ? { x: st.hand.x, z: st.hand.z, flow: 0.9, paint: (st.hand.n + col) % 4 } : null;
    const spots = [[0, 0.34], [-0.34, 0.02], [0.34, 0.02], [0.02, -0.2]]; for (let i = 0; i < 4; i++) want[2 + i] = st.flood > 0 && st.flood < 4.2 - i * 0.12 ? { x: spots[i][0] * (1 + 0.5 * Math.sin(st.time * 1.7 + i)), z: spots[i][1] + 0.12 * Math.sin(st.time * 1.3 + i * 2), flow: 1.7, paint: (col + 1 + i) % 4 } : null;
    want.forEach((w, i) => { const s = st.streams[i] || (st.streams[i] = stream(i)); pourStep(s, w, C); const l = s.land;
      if (l && l.f > 0.01) { const a = st.time * 21 + i * 2, k = 0.014; add([l.x + k * Math.cos(a), l.y, l.z + k * Math.sin(a)], M.FILM.SRC_R * (0.8 + 0.35 * Math.sqrt(l.f)), C.rate * l.f * (1 + M.BEAT.GUSH * gush(st, C)), l.p); } });
    // the drips: they fill where the film is thick, let go on the beat, and pull a string behind them
    for (const d of st.drips) if (d.on) {
      d.t += M.STEP; d.v = Math.min(d.v + 5.5 * M.STEP, 2.4); if (!d.down) { d.y -= d.v * M.STEP * M.smooth(d.t / 0.25 + 0.05); if (d.y <= d.end) { d.y = d.end; d.down = true; d.pour = 0.22; st.landed++; } }
      d.thin = d.down ? d.thin * Math.exp(-M.STEP / 0.35) : 1; if (d.pour > 0) { add(d.at, 0.032, 0.0011 * d.size * C.drips ** 0.3, d.paint); d.pour -= M.STEP; } if (d.down && d.thin < 0.12 && d.pour <= 0) { d.on = false; d.vol = 0; }
    } else if (st.wet[d.k] && st.wet[d.k][0] > 0.0042) { d.paint = st.wet[d.k][1]; d.vol += M.STEP * C.drips * Math.min(1, (st.wet[d.k][0] - 0.0042) / 0.006) * (0.35 + 0.5 * M.rnd(3, d.k)); if (d.vol > (C.tick ? 1 : 1.9)) { d.on = true; d.down = false; d.t = 0; d.v = 0.05; d.y = d.p[1] - 0.05; d.thin = 1; d.size = 0.8 + 0.5 * M.rnd(7, d.k, st.landed); } } else d.vol *= 0.995;
    for (const d of st.drips) if (d.vol > 0.2 && src.length < NS * 4 && (st.steps + d.k) % 6 === 0) add(d.p, 0.03, -0.003 * d.vol, 0);   // what hangs there leaves the film
    C.tick = false;
    const n = src.length / 4; while (src.length < NS * 4) { src.push(9, 9, 9, 1); srcC.push(0, 0, 0, 0); }
    for (let i = 0; i < M.SUB; i++) { use('flow', { uPos: B.tPos, uNor: B.tNor, uH: B.a.h, uC: B.a.c, uN0: B.n0, uN1: B.n1, uN: B.n, uSrcN: n, uDt: M.STEP / M.SUB, uMob: 7000 * C.runny, uHold: M.FILM.HOLD, uDry: st.rinse > 0 ? 2.2 : 1 / C.tau, uSrc: src, uSrcC: srcC }); full(B.b.f, TW, B.h); [B.a, B.b] = [B.b, B.a]; }
    st.rinse = Math.max(0, st.rinse - M.STEP);
  }
  // how thick the film is at the drip places, read back without waiting for it
  function readBack() {
    const D = B.places.length;
    if (st.read) { const s = gl.clientWaitSync(st.read, 0, 0); if (s === gl.TIMEOUT_EXPIRED) return; gl.deleteSync(st.read); st.read = null; if (s === gl.WAIT_FAILED) return; const a = new Float32Array(D * 4); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, B.pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, a); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); for (let i = 0; i < D; i++) st.wet[i] = [a[i * 4], a[i * 4 + 1]]; return; }
    if (st.frames % 4) return;
    use('read', { uH: B.a.h, uC: B.a.c, uPlace: B.tPlace }); full(B.fRead, D, 1); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, B.pbo); gl.readPixels(0, 0, D, 1, gl.RGBA, gl.FLOAT, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); st.read = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
  }

  // ---- the tubes: streams and strings as rings (x y z radius) from the top down
  function tubes(C) {
    const out = [];
    for (const s of st.streams) { let a = 0; const at = s.past; while (a < at.length && at[a].f < 0.02) a++; const e = s.land ? s.land.i : at.length - 1; if (a >= e || !at.length) continue;
      const R = new Float32Array(NR * 4), Pc = new Float32Array(NR), yl = s.land ? s.land.y : 0, y1 = M.TOP - a * M.STEP * M.FALL, y0 = s.land ? yl : M.TOP - e * M.STEP * M.FALL;
      for (let k = 0; k < NR; k++) { const u = k / (NR - 1), fi = M.clamp((M.TOP - M.lerp(y1, y0, u)) / (M.STEP * M.FALL), a, e), i0 = Math.floor(fi), i1 = Math.min(e, i0 + 1), ft = fi - i0, qa = at[i0], qb = at[i1], y = M.lerp(y1, y0, u), q = { x: M.lerp(qa.x, qb.x, ft), z: M.lerp(qa.z, qb.z, ft), f: M.lerp(qa.f, qb.f, ft), p: qa.p }, h = y - yl, f0 = Math.max(0.05, q.f); let r = 0.020 * Math.sqrt(f0) * (1 + 0.16 * (y - yl)) * (1 + 0.95 * gush(st, C, h)); r *= 1 + 1.6 * Math.exp(-h / 0.022); if (q.f < 0.02) r *= 0.1; if (a > 0) r *= Math.min(1, 0.15 + u * 6);
        R.set([q.x, y, q.z, r], k * 4); Pc[k] = q.p; }
      out.push([R, Pc]); }
    for (const d of st.drips) { const grow = d.on ? 1 : M.smooth(Math.min(1, d.vol)); if (!d.on && grow < 0.3) continue;
      const R = new Float32Array(NR * 4), Pc = new Float32Array(NR).fill(d.paint), y1 = d.p[1] + 0.008, y0 = d.on ? d.y : d.p[1] - 0.05 * grow, len = Math.max(1e-3, y1 - y0), head = 0.017 * (d.size || 1) * (d.on ? 1 : 0.55 + 0.45 * grow), th = 0.0078 * d.thin * Math.min(1, 0.1 / len + 0.55);
      for (let k = 0; k < NR; k++) { const u = k / (NR - 1), v = u < 0.45 ? u / 0.45 * 0.5 : 0.5 + (u - 0.45) / 0.55 * 0.5, dTop = v * len, near = Math.min(len, 0.11), y = u < 0.4 ? y1 - (u / 0.4) * Math.max(0, len - near) : y0 + near * (1 - (u - 0.4) / 0.6), up = y - y0;
        let r = th + 0.013 * grow * (d.on ? d.thin : 1) * Math.exp(-(y1 - y) / 0.016); if (!d.down) { const q = up / head; r = Math.max(r, q < 1 ? head * Math.sqrt(Math.max(0, 1 - (1 - q) * (1 - q))) : head * Math.exp(-(q - 1) * (q - 1) / 1.6)); } if (k === NR - 1 && !d.down) r = 0;
        R.set([d.p[0], y, d.p[2], r], k * 4); }
      out.push([R, Pc]); }
    return out;
  }
  function proj(cam) {
    const n = 0.1, f = 30, F = cam.focal, z = cam.fwd.map(x => -x), e = cam.eye, r = cam.right, u = cam.up, d = M.dot, a = (f + n) / (n - f), b = 2 * f * n / (n - f), sx = F / Math.max(cam.aspect, 0.01), V = [r[0], u[0], z[0], 0, r[1], u[1], z[1], 0, r[2], u[2], z[2], 0, -d(r, e), -d(u, e), -d(z, e), 1], o = new Float32Array(16);
    for (let c = 0; c < 4; c++) { o[c * 4] = V[c * 4] * sx; o[c * 4 + 1] = V[c * 4 + 1] * F; o[c * 4 + 2] = V[c * 4 + 2] * a + V[c * 4 + 3] * b; o[c * 4 + 3] = -V[c * 4 + 2]; } return o;
  }

  function frame({ target = null, t, beats, bpb = 4, bpm = 120, controls: c = {}, beatWeight, energy, kicks = [] }) {
    if (!gl) return; const fw = target ? target.width : W, fh = target ? target.height : H; resize(fw, fh); gl.disable(gl.BLEND); gl.depthMask(true); gl.colorMask(true, true, true, true); gl.disable(gl.SCISSOR_TEST);
    if (!st.drips.length) st.drips = B.places.map((p, k) => ({ ...p, k, vol: 0, on: false, thin: 1, size: 1, paint: 0, end: p.y + 0.006, at: [p.p[0], p.y, p.p[2]] }));
    const b = Number.isFinite(beats) ? beats : 0, w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1, level = energy && Number.isFinite(energy.level) ? energy.level : 0.45, dtReal = st.lastT === null ? M.STEP : M.clamp(t - st.lastT, 0, 0.1); st.lastT = t;
    const C = { g: M.clamp(Number.isFinite(c.beatGain) ? c.beatGain : 1, 0, M.BEAT.G_MAX), w, sec: 60 / bpm, bpb, beats: b, flow: M.flowOf(level), rate: M.pourRate(c.pour), runny: M.runny(c.runny), tau: M.lastTau(c.last) * (level < 0.12 ? 0.055 : 1), drips: M.dripOf(c.drips) * 0.9, tick: false };
    const last = st.beats; st.beats = b; const beat = last !== null && b > last && b - last < 1 && Math.floor(b) > Math.floor(last);
    const hit = k => { const l = st.streams[0] && st.streams[0].land; if (l && l.f > 0.02 && k * C.g > 0.02) { st.hits.unshift({ p: [l.x, l.y, l.z], t: st.time, a: 0.32 * Math.min(2, C.g) * k }); st.hits.length = Math.min(st.hits.length, NH); } };
    if (beat) { hit(w); C.tick = w > 0.3; } for (const age of kicks) { st.kicks.push(st.time - age); if (w < 0.99) { hit(1 - w); C.tick = true; } } st.kicks = st.kicks.filter(k => st.time - k < 1).slice(-6);
    // the music comes back hard after a quiet stretch: the flood
    st.fast += (level - st.fast) * (1 - Math.exp(-dtReal / 0.12)); st.slow += (Math.min(level, st.slow + 0.02) - st.slow) * (1 - Math.exp(-dtReal / 3)); if (st.fast > 0.62 && st.slow < 0.24 && !(st.flood > 0)) { st.flood = 4.2; st.slow = 0.5; }
    st.acc += dtReal; let n = 0; const lag = Math.min(3, Math.floor(st.acc / M.STEP + 0.001)); while (st.acc >= M.STEP * 0.999 && n < 3) { C.beats = b - (lag - 1 - n) * M.STEP / C.sec; step(C); st.acc -= M.STEP; n++; } if (n === 3) st.acc = 0; C.beats = b;
    readBack();
    use('surf', { uPos: B.tPos, uNor: B.tNor, uH: B.a.h, uC: B.a.c, uN0: B.n0, uN1: B.n1, uN: B.n, uLast: 0 }); full(B.s.f, TW, B.h);
    use('surf', { uPos: B.tPos, uNor: B.tNor, uH: B.s.h, uC: B.s.c, uN0: B.n0, uN1: B.n1, uN: B.n, uLast: 0 }); full(B.s2.f, TW, B.h);
    use('surf', { uPos: B.tPos, uNor: B.tNor, uH: B.s2.h, uC: B.s2.c, uN0: B.n0, uN1: B.n1, uN: B.n, uLast: 1 }); full(B.g.f, TW, B.h);

    const ease = 1 - Math.exp(-dtReal / 0.18); st.turn += (st.wantTurn - st.turn) * ease; st.tilt += (st.wantTilt - st.tilt) * ease;
    const cam = st.cam = M.cameraAt({ beats: b, near: c.camera, turn: st.turn, tilt: st.tilt, aspect: fw / fh, bpb, seed: st.seed }), VP = proj(cam), paints = M.PALETTES[st.palette].paints.flatMap(M.hexLinear), tb = tubes(C), hp = [], ha = [];
    for (let i = 0; i < NH; i++) { const h = st.hits[i], age = h ? st.time - h.t : 9; hp.push(...(h ? h.p : [0, 0, 0]), age); ha.push(h && age < 1.4 ? h.a : 0); }
    const V = { uPos: B.tPos, uNor: B.tNor, uLight: B.tLight, uG: B.g.h, uCs: B.g.c, uLift: B.lift, uLayer: 2 * (Number.isFinite(c.layer) ? c.layer : 0.7), uVP: VP, uEye: cam.eye, uPaint: paints, uShine: 2 * (Number.isFinite(c.shine) ? c.shine : 0.5), uLamp: 1, uBare: 0.6 * 2 ** (6 * ((Number.isFinite(c.shape) ? c.shape : 0.1) - 0.5)) * ((c.shape ?? 1) <= 0 ? 0 : 1), uHit: hp, uHitA: ha };
    const draw = (f, w_, h_, flip) => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, w_, h_); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.enable(gl.CULL_FACE); gl.cullFace(flip ? gl.FRONT : gl.BACK);
      use('skin', { ...V, uFlip: flip, uRes: [w_, h_], uMirror: flip ? T.t : T.m, uEye: flip ? [cam.eye[0], -cam.eye[1], cam.eye[2]] : cam.eye }); gl.bindVertexArray(B.vao); gl.drawElements(gl.TRIANGLES, B.count, gl.UNSIGNED_INT, 0); gl.disable(gl.CULL_FACE); gl.bindVertexArray(B.empty);
      for (const [R, Pc] of tb) { use('tube', { uRing: R, uPc: Pc, uVP: VP, uFlip: flip, uEye: V.uEye, uPaint: paints, uShine: V.uShine, uLamp: 1 }); gl.drawArrays(gl.TRIANGLES, 0, (NR - 1) * 14 * 6); } };
    gl.activeTexture(gl.TEXTURE0); draw(T.mf, T.mw, T.mh, 1); draw(T.ms, T.w, T.h, 0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.f); gl.blitFramebuffer(0, 0, T.w, T.h, 0, 0, T.w, T.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    use('final', { uT: T.t, uExposure: Number.isFinite(c.intensity) ? c.intensity : 1, uOpacity: c.opacity ?? 1, uFrame: st.frames }); full(target ? target.fbo : null, fw, fh);
    gl.bindVertexArray(null); gl.useProgram(null); st.frames++;
    st.view = { beats: b, render: [T.w, T.h], palette: M.PALETTES[st.palette].name, paint: M.colourAt(b, st.shift, bpb) }; st.metrics = { w, g: C.g, flow: st.flow, flood: st.flood, drips: st.drips.filter(d => d.on).length, landed: st.landed, wet: st.wet.filter(x => x && x[0] > M.FILM.EDGE).length, steps: n };
  }

  function press(slot, holdMs = 0, now = performance.now()) {
    st.triggerLog.push({ t: now, slot: `trigger${slot}` }); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot === 1) { st.flood = 4.2; return true; } if (slot === 2) { st.shift++; return true; } if (slot === 3) { st.palette = (st.palette + 1) % M.PALETTES.length; return true; } if (slot === 4) { st.rinse = 2.4; return true; } return false;
  }
  // the hand, u v of the picture 0..1: on the shape it pours there (true); beside it, the caller turns the view with orbit()
  function pointer(u, v, down) {
    if (!down || !st || !st.cam || !B) { if (st) st.hand = null; return false; }
    const c = st.cam, x = (2 * u - 1) * c.aspect / c.focal, y = (1 - 2 * v) / c.focal, r = M.norm(c.fwd.map((f, i) => f + c.right[i] * x + c.up[i] * y));
    for (let s = 1; s < 12; s += 0.012) { const p = c.eye.map((e, i) => e + r[i] * s), top = M.topAt(B.map, p[0], p[2]); if (top > -1 && p[1] <= top && p[1] > -0.1 && Math.hypot(p[0], p[2]) < 1.2) { if (st.hand) { st.hand.x = p[0]; st.hand.z = p[2]; } else st.hand = { x: p[0], z: p[2], n: 1 + ((st.hands = (st.hands || 0) + 1) % 3) }; return p[1] > 0.03 || Math.hypot(p[0], p[2]) < 1.1; } }
    return false;
  }
  const orbit = (dx, dy) => { st.wantTurn -= dx * 3.4; st.wantTilt = M.clamp(st.wantTilt + dy * 1.6, -0.4, 1.0); };
  return { id: '51-liquid-face', title: '51 · Liquid Face', init, resize, frame, dispose, press, pointer, orbit, release: () => true,
    reset() { const k = { seed: st.seed, palette: st.palette, triggerLog: st.triggerLog }; if (st.read) gl.deleteSync(st.read); st = { ...fresh(), ...k }; clearFilm(); },
    setRenderScale(v) { if (Number.isFinite(v)) { scale = M.clamp(v, 0.25, 1); if (gl) resize(W, H); } return scale; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get frames() { return st.frames; }, get triggerLog() { return st.triggerLog; }, get state() { return st; } } };
}
export default createScene();
