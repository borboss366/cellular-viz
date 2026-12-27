// 51 · Liquid Face: glossy paint poured over a head that is black on black, so only the paint shows it,
// scene.html?s=51-liquid-face. Raw WebGL2: a fluid field that lives on a mesh (the skill's section 1a; the brief says why
// not three.js). Ported from the prototype (claude/liquid-face, prototype/51-liquid-face/, 49393f61), whose look is
// approved: its shaders are here unchanged. The scene's page: docs/scenes/51-liquid-face.md.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1):
//   reference  gloss paint poured over a sculpture that is black on black: only the paint shows the face
//   palette    true black ground; red #d00a14, yellow #f7dc06, cyan #2cc4e6, magenta #cc1590; two more sets (candy, sea)
//   light      two softboxes seen as sharp reflections in the paint, a key at the upper left and a rim at the right;
//              their diffuse light and the occlusion baked by Cycles into the vertex colour; the slab a black mirror
//   motion     beat: a bulge runs down the stream and lands on the beat, a ring goes through the wet paint, ripe drips
//              let go; bar: the stream moves to another place; eight bars: a new colour and a new camera framing
//   kick       moves paint, never the frame's brightness. Quiet: the stream stops and the paint drains; the music back
//              hard after a quiet stretch: four streams flood the head; after 8 bars of quiet, a thin thread pours again
// How it works:
//   shape    one even mesh made in Blender (experiments/assets/51/face.glb, tools/blender/51-bust.py and 51-pack.mjs):
//            head, socle and slab in one skin, the lamps' light baked in its vertex colour
//   film     the paint is a thin film on the mesh's vertices, a texel each: its height, and which of four paints is on
//            top. It flows from vertex to vertex, downhill and from thick to thin, faster the thicker it is (h^2), and
//            what passes one edge leaves one vertex and arrives in the other. A thin rest stays behind and holds the front
//   drips    where the film is thick on an overhang it lets go: strings that fall and land on the slab
//   picture  the film's height lifts the surface and rounds its edge; two softboxes, their reflections, a black mirror
// What the port adds (the brief's work list; "Differs from the brief" on the scene's page):
//   the file is loaded by the module (FACE_URL), the frame black until it is ready; an answer after a dispose or a new
//   init is dropped; a failed load throws from every frame (the host's panic path)
//   the start: the programs link in parallel (KHR_parallel_shader_compile), the neighbours are worked out in slices of
//   PREP_MS, then WARM_S seconds of pour are run, WARM_PER_FRAME steps a frame, so the head is painted when it shows
//   the pour reads the level against its own recent peak (M.follow), not the level itself
//   the drips' read-back: a fence, as the prototype; a read still waiting after READ_WAIT frames is read at once
//   (stepped time, where the fence never resolves inside one task, and a GPU that lags)
//   a jump of the beat clock: the stream's place, the colour and the camera run on the camera's own clock
//   (host/camera-kit.js cameraClock), so a jump does not throw them; a jump lands no beat
// Dropped from the prototype: the hand's pour and the drag to turn (the host has no pointer), and the page's own
// render-scale steps (the host owns size and scale).
import * as M from './51-liquid-face-math.mjs';
import { cameraClock } from './host/camera-kit.js';

export const FACE_URL = new URL('./assets/51/face.glb', import.meta.url).href;
// the file, fetched off the frame's thread; a test passes its own load
export async function loadFace(url = FACE_URL) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`51 liquid face: the face did not load (${r.status} ${url})`);
  return r.arrayBuffer();
}

const NS = 12, NR = 40, NH = 4, TW = 512;
const PREP_MS = 4, WARM_S = 6, WARM_PER_FRAME = 12, READ_WAIT = 8;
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
float rate(float h, float s, float L, float m) { float e = max(h - uHold * m, 0.0); return min(uMob * e * e * s * uDt / (L * m), ${M.FLOW_MAX.toFixed(3)}) * e; }
int top(vec4 c) { int p = 0; for (int k = 1; k < 4; k++) if (c[k] > c[p]) p = k; return p; }
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy); int i = q.y * ${TW} + q.x; oH = vec4(0.0); oC = vec4(0.0); if (i >= uN) return;
  vec4 P = texelFetch(uPos, q, 0), C = texelFetch(uC, q, 0); vec4 Hq = texelFetch(uH, q, 0); float h = Hq.r, lift = Hq.b, outq = 0.0, inq = 0.0; int was = top(C); vec4 cin = vec4(0.0);
  ivec4 A = texelFetch(uN0, q, 0), B = texelFetch(uN1, q, 0);
  for (int k = 0; k < 8; k++) {
    int j = k < 4 ? A[k] : B[k - 4]; if (j < 0) continue;
    ivec2 r = at(j); vec4 Q = texelFetch(uPos, r, 0); float hj = texelFetch(uH, r, 0).r, L = distance(P.xyz, Q.xyz), s = (G * (P.y - Q.y) + K * (h - hj)) / L;
    float e = ${M.LEVEL_K.toFixed(3)} * (h - hj) * smoothstep(uHold * 0.5, uHold, min(h, hj)); if (e > 0.0) outq += e; else { inq -= e; cin -= e * texelFetch(uC, r, 0); }   // the skin of the paint pulls itself level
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

export function createScene({ load = loadFace } = {}) {
  let gl = null, P = null, B = null, T = null, W = 0, H = 0, scale = 1, shine = 0.5, thread = true, st = null, prep = null, failed = null, ready = false, gen = 0;
  let own = new Map(), pending = [];   // every GL object made, with its delete; the programs still linking
  const fresh = () => ({ seed: 1, palette: 0, shift: 0, time: 0, acc: 0, lastT: null, beats: null, cc: null, lf: M.followStart(), kicks: [], hits: [], flow: 0.5, streams: [], drips: [], flood: 0, floods: 0, rinse: 0,
    frames: 0, black: 0, steps: 0, jumps: 0, triggerLog: [], read: null, readWait: 0, fenceReads: 0, syncReads: 0, wet: [], landed: 0, view: {}, metrics: {}, model: null });
  st = fresh();
  const keep = (o, del) => { if (o) own.set(o, del); return o; };
  const drop = o => { if (o && own.has(o)) { const d = own.get(o); own.delete(o); gl[d](o); } };

  // a program: compiled and linked now; checked (and its uniforms read) once the driver says it is done
  function compile(vs, fs, name) {
    const p = keep(gl.createProgram(), 'deleteProgram'), sh = [];
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x); sh.push(x); }
    gl.linkProgram(p);
    return { p, sh, name, U: null };
  }
  function finish(q) {
    const { p, sh, name } = q;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
      const log = sh.map(x => gl.getShaderInfoLog(x) || '').join(' ') + (gl.getProgramInfoLog(p) || '');
      sh.forEach(x => gl.deleteShader(x)); q.sh = []; throw new Error(`51 liquid face ${name}: ${log}`);
    }
    sh.forEach(x => { gl.detachShader(p, x); gl.deleteShader(x); }); q.sh = [];
    const U = {}; for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const u = gl.getActiveUniform(p, i); U[u.name.replace('[0]', '')] = { l: gl.getUniformLocation(p, u.name), t: u.type }; }
    q.U = U;
  }
  function use(k, V) {
    const { p, U } = P[k]; gl.useProgram(p); let unit = 0;
    for (const [n, v] of Object.entries(V)) { const u = U[n]; if (!u) continue; const l = u.l;
      switch (u.t) { case gl.SAMPLER_2D: case gl.INT_SAMPLER_2D: gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(l, unit++); break;
        case gl.FLOAT: v.length === undefined ? gl.uniform1f(l, v) : gl.uniform1fv(l, v); break; case gl.INT: gl.uniform1i(l, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(l, v); break; case gl.FLOAT_VEC3: gl.uniform3fv(l, v); break; case gl.FLOAT_VEC4: gl.uniform4fv(l, v); break; case gl.FLOAT_MAT4: gl.uniformMatrix4fv(l, false, v); break; } }
  }
  function texture(w, h, inf, f, t, data = null, filter = gl.NEAREST) {
    const x = keep(gl.createTexture(), 'deleteTexture'); gl.bindTexture(gl.TEXTURE_2D, x); gl.texImage2D(gl.TEXTURE_2D, 0, inf, w, h, 0, f, t, data);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindTexture(gl.TEXTURE_2D, null); return x;
  }
  function frameBuffer(...ts) {
    const f = keep(gl.createFramebuffer(), 'deleteFramebuffer'); gl.bindFramebuffer(gl.FRAMEBUFFER, f); ts.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0)); gl.drawBuffers(ts.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE || gl.isContextLost(); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) { drop(f); throw new Error('51 liquid face: this device cannot draw to these textures (framebuffer incomplete)'); } return f;   // an incomplete one is freed here: no caller ever holds it
  }
  const full = (f, w, h) => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, w, h); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.bindVertexArray(B.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  function cleanState() {
    for (const k of [gl.DEPTH_TEST, gl.BLEND, gl.SCISSOR_TEST, gl.CULL_FACE, gl.STENCIL_TEST]) gl.disable(k);
    gl.depthMask(true); gl.colorMask(true, true, true, true); gl.bindVertexArray(null);
  }

  // ---- the shape, made in steps across the first frames (prep): each step is one of these
  function buildTextures(m, nb) {
    const n = m.n, h = Math.ceil(n / TW), rgba = [gl.RGBA32F, gl.RGBA, gl.FLOAT];
    const pad = (src, w) => { const a = new Float32Array(TW * h * 4); for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) a[i * 4 + k] = src[i * 3 + k]; if (w) a[i * 4 + 3] = w(i); } return a; };
    const ints = o => { const a = new Int32Array(TW * h * 4).fill(-1); for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) a[i * 4 + k] = nb[i * 8 + o + k]; return a; };
    const b = { n, h, count: m.index.length, map: M.topMap(m.pos), places: m.drips, pos: m.pos };
    b.tPos = texture(TW, h, ...rgba, pad(m.pos, i => M.grip(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]))); b.tNor = texture(TW, h, ...rgba, pad(m.nor)); b.tLight = texture(TW, h, ...rgba, pad(m.light));
    b.n0 = texture(TW, h, gl.RGBA32I, gl.RGBA_INTEGER, gl.INT, ints(0)); b.n1 = texture(TW, h, gl.RGBA32I, gl.RGBA_INTEGER, gl.INT, ints(4));
    return b;
  }
  function buildFilm(b, m) {
    const rgba = [gl.RGBA32F, gl.RGBA, gl.FLOAT], h = b.h, film = () => { const x = texture(TW, h, ...rgba), y = texture(TW, h, ...rgba); return { h: x, c: y, f: frameBuffer(x, y) }; };
    b.a = film(); b.b = film(); b.s = film(); b.s2 = film(); b.lift = texture(TW, h, ...rgba);
    { const x = texture(TW, h, ...rgba), y = texture(TW, h, ...rgba); b.g = { h: x, c: y, f: frameBuffer(x, y, b.lift) }; }
    const D = Math.max(1, b.places.length); b.tPlace = texture(D, 1, gl.R32I, gl.RED_INTEGER, gl.INT, new Int32Array(D).map((_, k) => (b.places[k] ? b.places[k].i : 0))); b.tRead = texture(D, 1, ...rgba); b.fRead = frameBuffer(b.tRead);
    b.pbo = keep(gl.createBuffer(), 'deleteBuffer'); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b.pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, D * 16, gl.STREAM_READ); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); b.readBuf = new Float32Array(D * 4);
    b.empty = keep(gl.createVertexArray(), 'deleteVertexArray'); b.vao = keep(gl.createVertexArray(), 'deleteVertexArray'); gl.bindVertexArray(b.vao);
    b.ib = keep(gl.createBuffer(), 'deleteBuffer'); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.index, gl.STATIC_DRAW); gl.bindVertexArray(null);
    return b;
  }
  function clearFilm() { for (const x of [B.a, B.b, B.g, B.s, B.s2]) { gl.bindFramebuffer(gl.FRAMEBUFFER, x.f); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]); if (x === B.g) gl.clearBufferfv(gl.COLOR, 2, [0, 0, 0, 0]); } gl.bindFramebuffer(gl.FRAMEBUFFER, null); }

  // ---- the picture's targets: the new ones first; only when all are made do they replace the old ones. A target that
  // fails frees what was made and throws, so the old size and targets stay. frame() sizes from the drawing buffer, so
  // after a failure each frame tries again and throws, and the host's loop reports it to panic.js (#634's reviews)
  function resize(w, h) {
    if (!gl || failed || !(w > 0 && h > 0) || (T && W === w && H === h && T.scale === scale)) return;   // a failed scene makes nothing (the host may resize it before its next frame)
    const rw = Math.max(8, Math.round(w * scale)), rh = Math.max(8, Math.round(h * scale)), mw = Math.max(4, rw >> 1), mh = Math.max(4, rh >> 1), made = [];
    const mk = o => { made.push(o); return o; };
    let next;
    try {
      const t = mk(texture(rw, rh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.LINEAR)), m = mk(texture(mw, mh, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.LINEAR)), s = Math.max(1, Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 1));
      const rb = (n, fmt, a, b) => { const r = mk(keep(gl.createRenderbuffer(), 'deleteRenderbuffer')); gl.bindRenderbuffer(gl.RENDERBUFFER, r); n ? gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, fmt, a, b) : gl.renderbufferStorage(gl.RENDERBUFFER, fmt, a, b); gl.bindRenderbuffer(gl.RENDERBUFFER, null); return r; };
      const f = mk(frameBuffer(t));
      const md = rb(0, gl.DEPTH_COMPONENT24, mw, mh), mf = mk(keep(gl.createFramebuffer(), 'deleteFramebuffer')), c = rb(s, gl.RGBA8, rw, rh), d = rb(s, gl.DEPTH_COMPONENT24, rw, rh), ms = mk(keep(gl.createFramebuffer(), 'deleteFramebuffer'));
      const attach = (fb, col, depth, tex) => { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); if (tex) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, col, 0); else gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, col); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
        const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE || gl.isContextLost(); gl.bindFramebuffer(gl.FRAMEBUFFER, null); if (!ok) throw new Error(`51 liquid face: framebuffer ${rw}x${rh} incomplete`); };
      attach(mf, m, md, true); attach(ms, c, d, false);
      next = { t, m, f, mf, ms, w: rw, h: rh, mw, mh, scale, all: made };
    } catch (e) { made.forEach(drop); throw e; }
    if (T) T.all.forEach(drop);
    T = next; W = w; H = h;
  }

  function freeAll() {
    if (!gl) return;
    if (st && st.read) { gl.deleteSync(st.read); st.read = null; }
    for (const q of pending) for (const x of q.sh) gl.deleteShader(x);
    for (const [o, d] of own) gl[d](o);
    own = new Map(); pending = []; P = null; B = null; T = null; prep = null; ready = false;
  }
  function init(g, { width, height, seed = 1, renderScale = 1, shine: sh = 0.5, thread: th = true } = {}) {
    if (gl) dispose();   // a second init without a dispose starts clean too
    gl = g; st = fresh(); st.seed = Math.max(1, Math.round(+seed) || 1); scale = M.clamp(+renderScale || 1, 0.25, 1); shine = Number.isFinite(+sh) ? M.clamp01(+sh) : 0.5; thread = th !== false && th !== 'false' && th !== 0;
    failed = null; ready = false; W = H = 0; const my = ++gen, t0 = Date.now();
    try {
      if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('51 liquid face: needs float render targets');
      const par = gl.getExtension('KHR_parallel_shader_compile');
      P = { flow: compile(VS, FLOW_FS, 'flow'), surf: compile(VS, SURF_FS, 'surf'), read: compile(VS, READ_FS, 'read'), skin: compile(SKIN_VS, SKIN_FS, 'skin'), tube: compile(TUBE_VS, TUBE_FS, 'tube'), final: compile(VS, FINAL_FS, 'final') };
      pending = Object.values(P);
      prep = { stage: 'load', par, buf: null, t0 };
      st.model = { state: 'loading', loadMs: null, readyMs: null, error: null };
      cleanState(); resize(width, height);
    } catch (e) { freeAll(); gl = null; throw e; }
    // the file: an answer for an older init, or after a dispose, is dropped
    Promise.resolve().then(() => load()).then(buf => { if (my !== gen || !gl || !prep) return; prep.buf = buf; st.model.loadMs = Date.now() - t0; },
      e => { if (my !== gen || !gl) return; fail(e); });
  }
  function dispose() { gen++; freeAll(); gl = null; W = H = 0; }
  function fail(e) {
    failed = String((e && e.message) || e);
    const model = st.model || {}; st.model = { ...model, state: 'error', error: failed };
    st.view = { ...st.view, ready: false, prep: null, model: st.model };   // what __qa shows: the error, at once
    gen++; freeAll(); W = H = 0;   // prep cleared, every GL object freed; gl kept, so a dispose still works
  }

  // one step of the start, inside PREP_MS of this frame's time; true when the shape is drawn from this frame on
  function advance(lb, C0) {
    const end = performance.now() + PREP_MS, left = () => end - performance.now();
    while (prep && left() > 0) {
      const p = prep;
      if (p.stage === 'load') {
        // the programs: wait for the driver (it links on its own threads when it can), then read their uniforms
        if (p.par && pending.some(q => !gl.getProgramParameter(q.p, p.par.COMPLETION_STATUS_KHR))) return false;
        for (const q of pending) finish(q); pending = [];
        if (!p.buf) { p.stage = 'wait'; continue; }
        p.stage = 'parse';
      } else if (p.stage === 'wait') { if (!p.buf) return false; p.stage = 'parse'; }
      else if (p.stage === 'parse') { p.m = M.readFace(p.buf); p.buf = null; p.job = M.neighbourJob(p.m.pos, p.m.index); p.stage = 'neighbours'; }
      else if (p.stage === 'neighbours') { if (!p.job.step(Math.max(0.5, left()))) return false; p.nb = p.job.result || M.neighbours(p.m.pos, p.m.index); p.job = null; p.stage = 'textures'; }
      else if (p.stage === 'textures') { p.b = buildTextures(p.m, p.nb); p.nb = null; p.stage = 'film'; return false; }
      else if (p.stage === 'film') { B = buildFilm(p.b, p.m); p.m = null; p.b = null; clearFilm(); p.stage = 'warm'; st.model.state = 'warming'; return false; }
      else if (p.stage === 'warm') { warm(lb, C0); if (p.warmLeft > 0) return false; prep = null; ready = true; st.model.state = 'ready'; st.model.readyMs = Date.now() - p.t0; return true; }
    }
    return false;
  }
  // a head that has been poured over already (the skill: a good look in the first second): WARM_S seconds of the pour
  // that would have been, run before the first frame shows it, at full flow
  function warm(lb, C0) {
    const p = prep;
    if (p.warmLeft === undefined) { p.warmLeft = Math.round(WARM_S / M.STEP); p.warmEnd = lb; st.flow = 0.9; }
    for (let i = 0; i < WARM_PER_FRAME && p.warmLeft > 0; i++, p.warmLeft--) {
      const b = p.warmEnd - p.warmLeft * M.STEP / C0.sec;
      // the knob's life, not a drain's: a start in quiet keeps its warm-up paint
      step({ ...C0, beats: null, lb: b, flow: 0.9, g: 0, w: 1, drips: 0, tick: false, tau: C0.tauKnob }); st.warmTau = C0.tauKnob;
    }
  }

  // ---- what is poured. A stream is its own past: what left the top a moment ago is further down now
  const stream = (id) => ({ id, on: false, past: [], paint: 0, x: 0, z: 0, land: null });
  function pourStep(s, want) {   // want: { x, z, flow, paint } or null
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
    const src = [], srcC = [], add = (p, r, vol, paint) => { if (src.length < NS * 4) { src.push(p[0], p[1], p[2], r); srcC.push(vol / (Math.PI * r * r), paint, 0, 0); } };
    // the streams: the main one, a second when loud, and four in a flood (slot 1 was the prototype's hand)
    const want = [], b = C.lb, main = M.placeAt(b, st.seed, C.bpb), col = M.colourAt(b, st.shift, C.bpb), f = st.flow, side = M.placeAt(b + 4.5 * C.bpb, st.seed, C.bpb), of = p => (Math.abs(p[0]) > 0.36 ? col + 2 : col) % 4;
    want[0] = f > 0.03 && !(st.rinse > 0) ? { x: main[0], z: main[1], flow: f, paint: of(main) } : null;
    want[6] = f > 0.62 && !(st.rinse > 0) ? { x: side[0], z: side[1], flow: (f - 0.62) * 1.7, paint: (of(side) + 1) % 4 } : null;   // loud: a second stream, in another paint
    want[1] = null;
    const spots = [[0, 0.34], [-0.34, 0.02], [0.34, 0.02], [0.02, -0.2]]; for (let i = 0; i < 4; i++) want[2 + i] = st.flood > 0 && st.flood < M.FLOOD.SECONDS - i * 0.12 ? { x: spots[i][0] * (1 + 0.5 * Math.sin(st.time * 1.7 + i)), z: spots[i][1] + 0.12 * Math.sin(st.time * 1.3 + i * 2), flow: 1.7, paint: (col + 1 + i) % 4 } : null;
    want.forEach((w, i) => { const s = st.streams[i] || (st.streams[i] = stream(i)); pourStep(s, w); const l = s.land;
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
  // how thick the film is at the drip places, read back without waiting for it. A read the fence has not let through
  // after READ_WAIT frames is read at once: under stepped time (tools/scene-strip.mjs, the box's stills) many frames run
  // inside one task and the fence never resolves, so no drip would ever form; at 60 fps it resolves in 1-2 frames
  function readBack() {
    const D = B.places.length; if (!D) return;
    const take = a => { for (let i = 0; i < D; i++) st.wet[i] = [a[i * 4], a[i * 4 + 1]]; };
    if (st.read) {
      const s = gl.clientWaitSync(st.read, 0, 0);
      if (s === gl.TIMEOUT_EXPIRED) {
        if (++st.readWait < READ_WAIT) return;
        gl.deleteSync(st.read); st.read = null;
        gl.bindFramebuffer(gl.FRAMEBUFFER, B.fRead); gl.readPixels(0, 0, D, 1, gl.RGBA, gl.FLOAT, B.readBuf); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        take(B.readBuf); st.syncReads++; return;
      }
      gl.deleteSync(st.read); st.read = null; if (s === gl.WAIT_FAILED) return;
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, B.pbo); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, B.readBuf); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); take(B.readBuf); st.fenceReads++; return;
    }
    if (st.frames % 4) return;
    use('read', { uH: B.a.h, uC: B.a.c, uPlace: B.tPlace }); full(B.fRead, D, 1); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, B.pbo); gl.readPixels(0, 0, D, 1, gl.RGBA, gl.FLOAT, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    st.read = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); st.readWait = 0; gl.flush();
  }

  // ---- the tubes: streams and strings as rings (x y z radius) from the top down
  function tubes(C) {
    const out = [];
    for (const s of st.streams) { if (!s) continue; let a = 0; const at = s.past; while (a < at.length && at[a].f < 0.02) a++; const e = s.land ? s.land.i : at.length - 1; if (a >= e || !at.length) continue;
      const R = new Float32Array(NR * 4), Pc = new Float32Array(NR), yl = s.land ? s.land.y : 0, y1 = M.TOP - a * M.STEP * M.FALL, y0 = s.land ? yl : M.TOP - e * M.STEP * M.FALL;
      for (let k = 0; k < NR; k++) { const u = k / (NR - 1), fi = M.clamp((M.TOP - M.lerp(y1, y0, u)) / (M.STEP * M.FALL), a, e), i0 = Math.floor(fi), i1 = Math.min(e, i0 + 1), ft = fi - i0, qa = at[i0], qb = at[i1], y = M.lerp(y1, y0, u), q = { x: M.lerp(qa.x, qb.x, ft), z: M.lerp(qa.z, qb.z, ft), f: M.lerp(qa.f, qb.f, ft), p: qa.p }, h = y - yl, f0 = Math.max(0.05, q.f); let r = 0.020 * Math.sqrt(f0) * (1 + 0.16 * (y - yl)) * (1 + 0.95 * gush(st, C, h)); r *= 1 + 1.6 * Math.exp(-h / 0.022); if (q.f < 0.02) r *= 0.1; if (a > 0) r *= Math.min(1, 0.15 + u * 6);
        R.set([q.x, y, q.z, r], k * 4); Pc[k] = q.p; }
      out.push([R, Pc]); }
    for (const d of st.drips) { const grow = d.on ? 1 : M.smooth(Math.min(1, d.vol)); if (!d.on && grow < 0.3) continue;
      const R = new Float32Array(NR * 4), Pc = new Float32Array(NR).fill(d.paint), y1 = d.p[1] + 0.008, y0 = d.on ? d.y : d.p[1] - 0.05 * grow, len = Math.max(1e-3, y1 - y0), head = 0.017 * (d.size || 1) * (d.on ? 1 : 0.55 + 0.45 * grow), th = 0.0078 * d.thin * Math.min(1, 0.1 / len + 0.55);
      for (let k = 0; k < NR; k++) { const u = k / (NR - 1), near = Math.min(len, 0.11), y = u < 0.4 ? y1 - (u / 0.4) * Math.max(0, len - near) : y0 + near * (1 - (u - 0.4) / 0.6), up = y - y0;
        let r = th + 0.013 * grow * (d.on ? d.thin : 1) * Math.exp(-(y1 - y) / 0.016); if (!d.down) { const q = up / head; r = Math.max(r, q < 1 ? head * Math.sqrt(Math.max(0, 1 - (1 - q) * (1 - q))) : head * Math.exp(-(q - 1) * (q - 1) / 1.6)); } if (k === NR - 1 && !d.down) r = 0;
        R.set([d.p[0], y, d.p[2], r], k * 4); }
      out.push([R, Pc]); }
    return out;
  }

  function knobs(c) {
    return { g: M.clamp(Number.isFinite(c.beatGain) ? c.beatGain : 1, 0, M.BEAT.G_MAX), rate: M.pourRate(c.pour), runny: M.runny(c.runny), tauKnob: M.lastTau(c.last), drips: M.dripOf(c.drips) * 0.9,
      layer: M.layerOf(c.layer), bare: M.bareOf(c.shape), near: Number.isFinite(c.camera) ? M.clamp01(c.camera) : 0.5, exposure: Number.isFinite(c.intensity) ? c.intensity : 1 };
  }
  function frame({ target: tgt = null, t, beats, bpb = 4, bpm = 120, controls: c = {}, beatWeight, energy, kicks = [] }) {
    if (!gl) return;
    if (failed) throw new Error(failed);   // loud, every frame: the host's panic path, not a black frame
    const fw = tgt ? tgt.width : gl.drawingBufferWidth || W, fh = tgt ? tgt.height : gl.drawingBufferHeight || H; resize(fw, fh); cleanState();
    const b = Number.isFinite(beats) ? beats : 0, now = Number.isFinite(t) ? t : 0, dtReal = st.lastT === null ? M.STEP : M.clamp(now - st.lastT, 0, 0.1); st.lastT = now;
    const sec = 60 / (Number.isFinite(bpm) && bpm > 0 ? bpm : 120), cc = st.cc = cameraClock(st.cc, b, dtReal); if (cc.jump) st.jumps++;
    const K = knobs(c), w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1, level = energy && Number.isFinite(energy.level) ? energy.level : NaN;
    st.lf = M.follow(st.lf, level, dtReal, { beatsPassed: Math.max(0, cc.dB), bpb, thread });
    const C = { ...K, w, sec, bpb, beats: b, lb: cc.cb, flow: M.flowFrom(st.lf), tau: M.tauFrom(st.lf, K.tauKnob), tick: false };
    if (!ready) {
      // a failure in any step of the start (a corrupt file, a program that does not link, a film target the device
      // cannot draw to) is kept: the message and the model's state say it, everything made so far is freed, and every
      // frame from here throws it (the host's panic path) without making anything again
      try { advance(cc.cb, C); } catch (e) { fail(e); throw new Error(failed); }
      if (!ready) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, tgt ? tgt.fbo : null); gl.viewport(0, 0, fw, fh); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        st.black++; st.beats = b; publish(C, 0, fw, fh); return;
      }
    }
    if (!st.drips.length) st.drips = B.places.map((p, k) => ({ ...p, k, vol: 0, on: false, thin: 1, size: 1, paint: 0, end: p.y + 0.006, at: [p.p[0], p.y, p.p[2]] }));
    // a beat lands when the clock passes one, never across a jump
    const last = st.beats; st.beats = b; const beat = !cc.jump && last !== null && b > last && b - last < 1 && Math.floor(b) > Math.floor(last);
    const hit = k => { const l = st.streams[0] && st.streams[0].land; if (l && l.f > 0.02 && k * C.g > 0.02) { st.hits.unshift({ p: [l.x, l.y, l.z], t: st.time, a: 0.32 * Math.min(2, C.g) * k }); st.hits.length = Math.min(st.hits.length, NH); } };
    if (beat) { hit(w); C.tick = w > 0.3; } for (const age of kicks) { st.kicks.push(st.time - age); if (w < 0.99) { hit(1 - w); C.tick = true; } } st.kicks = st.kicks.filter(k => st.time - k < 1).slice(-6);
    // the music comes back hard after a quiet stretch: the flood
    if (st.lf.flood && !(st.flood > 0)) { st.flood = M.FLOOD.SECONDS; st.floods++; }
    st.acc += dtReal; let n = 0; const lag = Math.min(3, Math.floor(st.acc / M.STEP + 0.001)), lb = C.lb;
    while (st.acc >= M.STEP * 0.999 && n < 3) { const back = (lag - 1 - n) * M.STEP / C.sec; C.beats = b - back; C.lb = lb - back; step(C); st.acc -= M.STEP; n++; } if (n === 3) st.acc = 0; C.beats = b; C.lb = lb;
    readBack();
    use('surf', { uPos: B.tPos, uNor: B.tNor, uH: B.a.h, uC: B.a.c, uN0: B.n0, uN1: B.n1, uN: B.n, uLast: 0 }); full(B.s.f, TW, B.h);
    use('surf', { uPos: B.tPos, uNor: B.tNor, uH: B.s.h, uC: B.s.c, uN0: B.n0, uN1: B.n1, uN: B.n, uLast: 0 }); full(B.s2.f, TW, B.h);
    use('surf', { uPos: B.tPos, uNor: B.tNor, uH: B.s2.h, uC: B.s2.c, uN0: B.n0, uN1: B.n1, uN: B.n, uLast: 1 }); full(B.g.f, TW, B.h);

    const cam = st.cam = M.cameraAt({ beats: lb, near: K.near, aspect: fw / fh, bpb }), VP = M.viewProj(cam), paints = M.PALETTES[st.palette].paints.flatMap(M.hexLinear), tb = tubes(C), hp = [], ha = [];
    for (let i = 0; i < NH; i++) { const h = st.hits[i], age = h ? st.time - h.t : 9; hp.push(...(h ? h.p : [0, 0, 0]), age); ha.push(h && age < 1.4 ? h.a : 0); }
    const V = { uPos: B.tPos, uNor: B.tNor, uLight: B.tLight, uG: B.g.h, uCs: B.g.c, uLift: B.lift, uLayer: K.layer, uVP: VP, uEye: cam.eye, uPaint: paints, uShine: M.shineOf(shine), uLamp: 1, uBare: K.bare, uHit: hp, uHitA: ha };
    const draw = (f, w_, h_, flip) => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, w_, h_); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.enable(gl.CULL_FACE); gl.cullFace(flip ? gl.FRONT : gl.BACK);
      use('skin', { ...V, uFlip: flip, uRes: [w_, h_], uMirror: flip ? T.t : T.m, uEye: flip ? [cam.eye[0], -cam.eye[1], cam.eye[2]] : cam.eye }); gl.bindVertexArray(B.vao); gl.drawElements(gl.TRIANGLES, B.count, gl.UNSIGNED_INT, 0); gl.disable(gl.CULL_FACE); gl.bindVertexArray(B.empty);
      for (const [R, Pc] of tb) { use('tube', { uRing: R, uPc: Pc, uVP: VP, uFlip: flip, uEye: V.uEye, uPaint: paints, uShine: V.uShine, uLamp: 1 }); gl.drawArrays(gl.TRIANGLES, 0, (NR - 1) * 14 * 6); } };
    gl.activeTexture(gl.TEXTURE0); draw(T.mf, T.mw, T.mh, 1); draw(T.ms, T.w, T.h, 0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.f); gl.blitFramebuffer(0, 0, T.w, T.h, 0, 0, T.w, T.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    use('final', { uT: T.t, uExposure: K.exposure, uOpacity: c.opacity ?? 1, uFrame: st.frames }); full(tgt ? tgt.fbo : null, fw, fh);
    for (let i = 7; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(null); gl.useProgram(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null); st.frames++;
    publish(C, n, fw, fh);
  }
  // what __qa shows: the values the scene used this frame
  function publish(C, n, fw, fh) {
    st.view = { beats: C.beats, lookBeats: C.lb, render: T ? [T.w, T.h] : [0, 0], size: [fw, fh], palette: M.PALETTES[st.palette].name, paint: M.colourAt(C.lb, st.shift, C.bpb), ready, prep: prep ? prep.stage : null, model: st.model };
    const f = st.lf;
    st.metrics = { w: C.w, g: C.g, rate: C.rate, runny: C.runny, tau: C.tauKnob, tauNow: C.tau, drips: C.drips, layer: C.layer, bare: C.bare, near: C.near, dist: st.cam ? st.cam.dist : null, shine: M.shineOf(shine), thread,
      level: f.loud, peak: f.peak, rel: f.rel, flowAsked: C.flow, flow: st.flow, quiet: f.quiet, threadOn: f.thread, quietBars: f.quietBeats / C.bpb, flood: st.flood, floods: st.floods,
      dripsOn: st.drips.filter(d => d.on).length, landed: st.landed, wet: st.wet.filter(x => x && x[0] > M.FILM.EDGE).length, fenceReads: st.fenceReads, syncReads: st.syncReads,
      steps: n, frames: st.frames, black: st.black, warmTau: st.warmTau ?? null, jumps: st.jumps, beat: { g: C.g } };
  }

  function press(slot, holdMs = 0, now = performance.now()) {
    st.triggerLog.push({ t: now, slot: `trigger${slot}` }); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot === 1) { st.flood = M.FLOOD.SECONDS; st.floods++; return true; } if (slot === 2) { st.shift++; return true; } if (slot === 3) { st.palette = (st.palette + 1) % M.PALETTES.length; return true; } if (slot === 4) { st.rinse = 2.4; return true; } return false;
  }
  // a reset starts the head again, painted: the film cleared and the warm-up run again
  function reset() {
    const k = { seed: st.seed, palette: st.palette, triggerLog: st.triggerLog, model: st.model, lastT: st.lastT, cc: st.cc };
    if (gl && st.read) gl.deleteSync(st.read);
    st = { ...fresh(), ...k };
    if (gl && B) { clearFilm(); ready = false; prep = { stage: 'warm', t0: Date.now() }; }
  }
  return { id: '51-liquid-face', title: '51 · Liquid Face', init, resize, frame, dispose, press, reset, release: () => true,
    setRenderScale(v) { if (Number.isFinite(v)) { scale = M.clamp(v, 0.25, 1); if (gl && W && H) resize(W, H); } return scale; },
    trigger(name) { const i = TRIGGERS.findIndex(x => x.name === name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get frames() { return st.frames; }, get renderScale() { return scale; }, get triggerLog() { return st.triggerLog; }, get live() { return own.size; }, get ready() { return ready; } } };
}

const RANGES = [['pour', 'how much paint'], ['runny', 'thick … runny'], ['drips', 'drips'], ['last', 'paint lasts'], ['layer', 'layer thickness'], ['shape', 'bare head shows'], ['camera', 'camera: far … near'], ['intensity', 'intensity']];
export const MACROS = RANGES.map(([name, label], i) => ({ slot: `macro${i + 1}`, name, label, default: 0.5, quantise: 'none' }));
export const TRIGGERS = [['flood', 'flood', 'Z'], ['colour', 'next colour', 'X'], ['palette', 'next palette', 'C'], ['drain', 'drain', 'V']].map(([name, label, key], i) => ({ slot: `trigger${i + 1}`, name, label, key, mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 }));
export const CONTROLS = [{ name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 }, ...RANGES.map(([name, label]) => ({ name, label, kind: 'range', default: 0.5 })), ...TRIGGERS.map(t => ({ name: t.name, label: t.label, kind: 'action' }))];
export const intensityOf = M.intensityOf;
export const DETAIL = [{ name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 }, { name: 'renderScale', type: 'float', default: 1, min: 0.25, max: 1 }, { name: 'shine', type: 'float', default: 0.5, min: 0, max: 1 }, { name: 'thread', type: 'bool', default: true }];
export default { ...createScene(), inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL], pin: ['seed'], outputs: [], macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 1 } };
export const HOST = {
  title: '51 · Liquid Face', hudName: '51 liquid face', surface: 'face',
  theme: { text: '#f4f4f4', h3: '#f7dc06', label: '#b9b9b9', border: '#2a2a2a', button: '#0b0b0b', on: '#2a2600', onBorder: '#f7dc06', link: '#2cc4e6' },
  drop: [16, 0], lanes: ['kick'], knobs: { pour: 2, runny: 3, drips: 4 }, macroAliases: RANGES.map(r => r[0]),
  // renderScale 1: the prototype's full scale (frame time on the scene's page); shine a detail, not a knob (the brief);
  // thread: a thin thread of paint after 8 bars of quiet (false: the prototype's black, for the user to choose)
  detail: [['renderScale', 0.25, 1, 1, 'real'], ['shine', 0, 1, 0.5, 'real'], ['thread', true]],
  hud: (m, v) => ` · ${(v && v.palette) || '…'} · flow ${(m && Number.isFinite(m.flow) ? m.flow : 0).toFixed(2)}${m && m.threadOn ? ' · thread' : m && m.quiet ? ' · quiet' : ''}`,
  qa: ({ S, params, state }) => ({ get liquidFace() { return { ...S.metrics, ...S.view, frames: S.frames, live: S.live, knobs: { beat: params.beatKnob, pour: params.pourKnob, runny: params.runnyKnob, drips: params.dripsKnob }, controls: state.ctlNow }; } }),
};
