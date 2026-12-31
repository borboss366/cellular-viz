// 53 · Cyber Leaves: 52 Falling Leaves in a neon street at night in the rain. Glassy circuit leaves fall and light
// themselves; the street is three pictures from Blender, one for each colour of light, dimmer than the leaves (the user's
// correction); a leaf hologram stands where 52 has its sun. scene.html?s=53-cyber-leaves. Raw WebGL2, as 52.
// Ported from the prototype (claude/cyber-leaves, prototype/53-cyber-leaves/, 00d9433), whose look is approved: its
// picture's shaders are here unchanged but for the final dither's hash (Hoskins', not sin: the skill) and the host's
// opacity. The flight (wind, leaves, strokes) is 52's module, 52-leaf-flight.mjs, with 53's two settings (M.TUNE: the
// clear middle, the quick sinking there); the frame's drive is 52's maths' driveStep. Nothing of the flight is copied.
// The scene's page: docs/scenes/53-cyber-leaves.md.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1; the brief's five lines):
//   reference  a side street at night in a cyberpunk game: rain, neon signs, wet asphalt; the leaves the subject, the
//              street the dim ground behind them
//   palette    pink (1, .045, .34), cyan (.02, .66, 1), violet (.42, .08, 1), linear; acid yellow one leaf in twelve;
//              near-black blue and violet for the rest
//   light      the leaves light themselves; the street at 0.34 of its light, its brightest signs pressed down the most;
//              a pink leaf hologram over the end of the street (SUN)
//   motion     within a beat a ring of air and light in the leaves it passes; over 16 bars pink and cyan drift; the
//              breakdown cuts the street's power and the rain hangs; the drop: a glitch of 0.8 s, then 52's whirl
//   kick       lights the leaves in its ring and one of four signs, the next each time. With no beat the leaves fall,
//              the light runs in them, it rains
// What the port adds, as 52's ("The scene as built" on the scene's page): the files loaded by the module, black until
// ready; an answer after a dispose dropped; a failed load or link throws from every frame (the panic path); every GL
// object recorded and freed; the music by 52's follow() rule; a clock jump leaves no ring, whirl or glitch; the wind
// gesture; the glitch button (the user, 27 Dec), the drop's own glitch; ?dropDemo=1 shows the breakdown and the drop
// without music.
import * as M from './53-cyber-leaves-math.mjs';
import { createFlight, makeGestures, motionOf, programKit, cleanState, HEAD, FULL, COMMON, TW, MAX, FLIGHT } from './52-leaf-flight.mjs';
import { cameraClock } from './host/camera-kit.js';

// the leaves' models are 52's file (the same bytes), not a copy
const u = p => new URL(p, import.meta.url).href;
export const ASSETS = { leaves: u('./assets/52/leaves.json'), atlas: u('./assets/53/circuit.jpg'), pink: u('./assets/53/pink.jpg'), cyan: u('./assets/53/cyan.jpg'), warm: u('./assets/53/warm.jpg'), wet: u('./assets/53/wet.jpg') };
const PICS = ['atlas', 'pink', 'cyan', 'warm', 'wet'];
// the files, fetched off the frame's thread; the pictures flipped as they are decoded (UNPACK_FLIP_Y_WEBGL does nothing to
// an ImageBitmap). A test passes its own fetch and decode; when one file fails, every picture already decoded is closed
export async function loadAssets(urls = ASSETS, { fetchFn = (...a) => fetch(...a), decode = (b, o) => createImageBitmap(b, o) } = {}) {
  const get = async x => { const r = await fetchFn(x); if (!r.ok) throw new Error(`53 cyber leaves: ${x} did not load (${r.status})`); return r; };
  const pic = async x => decode(await (await get(x)).blob(), { imageOrientation: 'flipY' });
  const got = await Promise.allSettled([get(urls.leaves).then(r => r.json()), ...PICS.map(k => pic(urls[k]))]);
  const bad = got.find(g => g.status === 'rejected');
  if (bad) {
    for (const g of got.slice(1)) if (g.status === 'fulfilled' && g.value && typeof g.value.close === 'function') g.value.close();
    throw bad.reason;
  }
  const out = { leaves: got[0].value }; PICS.forEach((k, i) => { out[k] = got[i + 1].value; });
  return out;
}

const KINDS = 5, NEAR = FLIGHT.NEAR;
// ------------------------------------------------------------------------------------------------ the picture
const LEAF_V = HEAD + COMMON + `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec2 aUV; uniform sampler2D uA, uC, uD; uniform mat4 uVP; uniform int uBase, uStep; uniform float uSizeK, uT, uMirror; uniform vec3 uEye;
out vec2 vUV; out vec3 vN, vW; flat out vec4 vH; flat out vec4 vI;
void main() { int id = uBase + gl_InstanceID * uStep; ivec2 ij = ivec2(id % ${TW}, id / ${TW}); vec4 A = texelFetch(uA, ij, 0), C = texelFetch(uC, ij, 0), h = hash(float(id), 1.), g = hash(float(id), 3.);
  float s = uSizeK * mix(.15, .60, pow(g.x, 2.4)); vec3 q = aP; q.z *= mix(.5, 1.7, g.y);
  // now and then a leaf's picture slips: bands of it jump sideways for a tenth of a second
  float tick = floor(uT * 11. + h.z * 7.); vec4 r = hash(float(id), 100. + mod(tick, 997.)); if (r.x < .035 && A.w < 0.) q.x += (hash(floor(aUV.y * 5.), mod(tick, 991.)).x - .5) * .7;
  vec3 p = rot(C, q * s) + A.xyz; if (A.w >= 0.) p.y = max(p.y, A.y * .5 + .004);
  vUV = aUV; vN = rot(C, normalize(vec3(aN.xy * mix(.5, 1.7, g.y), aN.z))); vW = p; vH = vec4(g.zw, h.xy); vI = vec4(texelFetch(uD, ij, 0).w, A.w, s, float(id)); bool off = A.y < -5. || uMirror > .5 && (A.w >= 0. || A.y > 5.); if (uMirror > .5) p.y = -p.y; gl_Position = off ? vec4(0, 0, 9, 1) : uVP * vec4(p, 1.); }`;
const NEON = `
const vec3 PINK = vec3(1., .045, .34), CYAN = vec3(.02, .66, 1.), VIOL = vec3(.42, .08, 1.), ACID = vec3(1., .74, .05);
// what a wet or glassy thing sees round itself in this street: signs on both sides, the hologram ahead, a dark sky
vec3 street(vec3 r, vec3 uL) { float side = smoothstep(.15, .95, abs(r.x)), up = exp(-abs(r.y - .12) * 3.2), bars = .55 + .45 * sin(r.z * 9. + r.y * 5.); vec3 a = r.x < 0. ? mix(PINK, CYAN, .35 + .3 * sin(r.z * 4.)) : mix(CYAN, PINK, .30 + .3 * sin(r.z * 5. + 2.)); return a * side * up * bars * 1.1 * mix(uL.x, uL.y, .5) + PINK * uL.x * .9 * exp(-6. * (1. - clamp(-r.z, 0., 1.))) + ACID * uL.z * .25 * side * exp(-abs(r.y + .2) * 7.) + vec3(.012, .016, .035); }
`;
const LEAF_F = HEAD + NEON + `
in vec2 vUV; in vec3 vN, vW; flat in vec4 vH; flat in vec4 vI; out vec4 o; uniform sampler2D uTex; uniform vec3 uEye, uSun, uL; uniform float uKind, uTint, uLight, uT, uHang;
void main() { vec3 T = texture(uTex, vec2((clamp(vUV.x, .004, .996) + uKind) / ${KINDS}., vUV.y)).rgb; vec3 V = normalize(uEye - vW), S = normalize(vN), F = cross(dFdx(vW), dFdy(vW)); float fl = length(F);
  vec3 N = fl > 1e-12 ? F / fl : S; if (dot(N, S) < 0.) N = -N; N = normalize(mix(S, N, .65) + 1e-5); if (dot(N, V) < 0.) N = -N;   // cut like glass: mostly the flat of each face
  // one colour a leaf: cyan, violet or pink, one in twelve acid yellow
  float k = clamp(vH.x + uTint * .55, 0., 1.); vec3 hue = k < .46 ? CYAN : k < .60 ? VIOL : PINK, two = k < .46 ? VIOL : k < .60 ? CYAN : VIOL; if (vH.y < .08) { hue = ACID; two = PINK; }
  bool lie = vI.y >= 0.; float power = lie ? mix(.28, .07, clamp(vI.y / 14., 0., 1.)) : 1.; power = min(1.6, power + vI.x * .4);   // on the ground they run down; a hit wakes them
  float run = fract(T.g * 1.1 - uT * (.35 + .5 * vH.z) * (1. - .8 * uHang) + vH.w * 9.), pulse = exp(-(1. - run) * 9.) + exp(-run * 40.);   // light that runs from the stem to the tips
  float edge = 1. - smoothstep(.0, .22, T.b), rim = 1. - clamp(dot(N, V), 0., 1.); rim *= rim * rim;
  float back = max(-dot(N, uSun), 0.), thr = back * (.35 + 1.2 * clamp(dot(-V, uSun), 0., 1.));
  vec3 body = hue * (.030 + .09 * T.b) + mix(hue, PINK, .5) * thr * .13 * uL.x * uLight; vec3 refl = street(reflect(-V, N), uL) * uLight * (.10 + .75 * rim);
  vec3 trace = mix(hue, vec3(1.), .05) * T.r * (1.5 + 5. * pulse + 1.1 * vI.x) + mix(hue, two, .5) * edge * (1.25 + .45 * vI.x);
  vec3 c = body * (lie ? .5 : 1.) + refl * (lie ? .55 : 1.) + trace * power; float dist = length(uEye - vW), f = 1. - exp(-max(dist - 7.5, 0.) * .06);
  c = mix(c, vec3(.030, .018, .050), f * .75); o = vec4(c, 1.); }`;
const SHADE_V = HEAD + COMMON + `uniform sampler2D uA; uniform mat4 uVP; uniform float uSizeK; out vec2 v; flat out float a;
void main() { int id = gl_InstanceID; vec4 A = texelFetch(uA, ivec2(id % ${TW}, id / ${TW}), 0), g = hash(float(id), 3.); vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; v = q; float s = uSizeK * mix(.15, .60, pow(g.x, 2.4)), y = max(A.y, 0.); a = .55 * exp(-y * 1.7) * step(-.02, A.y); vec3 p = vec3(A.x + y * .28, .006, A.z + y * .6) + vec3(q.x, 0, q.y) * (s * .62 + y * .22); gl_Position = a < .02 ? vec4(0, 0, 9, 1) : uVP * vec4(p, 1.); }`;
const SHADE_F = HEAD + `in vec2 v; flat in float a; out vec4 o; void main() { float d = 1. - smoothstep(.15, 1., length(v)); o = vec4(0, 0, 0, d * a); }`;
const BACK = HEAD + COMMON + NEON + `in vec2 v; out vec4 o; uniform sampler2D uPink, uCyan, uWarm, uWet, uMir; uniform vec2 uCrop, uTan; uniform vec3 uL, uF, uR, uU, uEye; uniform float uT, uRain, uRate; uniform vec4 uSign; uniform float uSignK, uStreet;
vec3 lin(vec3 c) { return c * (c * (c * .305306011 + .682171111) + .012522878); }
vec2 rings(vec2 p) { vec2 n = vec2(0); for (int k = 0; k < 2; k++) { vec2 c = floor(p * 2.2 + float(k) * .5), h; float id = c.x + 64. * c.y + 4096. * float(k) + 9000.; vec4 a = hash(abs(id), 21.); float t = uRate * (.8 + .5 * a.z) + a.w * 9., m = floor(t); vec4 b = hash(abs(id), 30. + mod(m, 983.)); if (b.z > uRain) continue; vec2 d = p * 2.2 + float(k) * .5 - c - .3 - .4 * b.xy; float r = length(d) + 1e-4, u = t - m, w = (r - u * .42) * 26.; n += d / r * sin(w) * exp(-w * w * .10) * (1. - u) ; } return n; }
void main() { vec2 q = (v - .5) * uCrop + .5; float wet = texture(uWet, q).r; vec3 ray = uF + uR * (v.x * 2. - 1.) * uTan.x + uU * (v.y * 2. - 1.) * uTan.y; vec2 sh = vec2(0); float near = 0.;
  if (ray.y < -.01) { float d = uEye.y / -ray.y; if (d < 26.) { vec2 g = (uEye + ray * d).xz; near = 1. - d / 26.; sh = rings(g) * near * smoothstep(.35, .8, wet) * vec2(.0045, .011); } }
  // the hologram: thin lines run down it, and bands of it slip
  vec2 hc = (q - vec2(.494, .640)) / vec2(.085, .165); float holo = 1. - smoothstep(.85, 1.25, length(hc)), band = floor(q.y * 46.), tk = floor(uT * 9.); vec4 hr = hash(band, mod(tk, 977.)); vec2 hp = q + sh; hp.x += holo * (hr.x < .09 ? (hr.y - .5) * .028 : 0.) * step(.72, hash(3., mod(floor(uT * 1.3), 971.)).x);
  vec3 pink = lin(texture(uPink, hp).rgb), cyan = lin(texture(uCyan, q + sh).rgb), warm = lin(texture(uWarm, q + sh).rgb);
  pink *= mix(1., (.72 + .28 * sin(q.y * 640. - uT * 5.)) * (.90 + .30 * smoothstep(.0, .12, abs(fract(q.y * 1.1 + uT * .16) - .5) * 2.)), holo * .8);
  // one tired sign, and the one sign the last hit lit
  vec2 fd = abs(q - vec2(.358, .597)) / vec2(.029, .092); if (max(fd.x, fd.y) < 1.) pink *= hash(7., mod(floor(uT * 13.), 967.)).x < .16 ? .35 : 1.;
  vec2 sd = abs(q - uSign.xy) / uSign.zw; float on = (1. - smoothstep(.95, 1.35, max(sd.x, sd.y))) * uSignK;
  vec3 c = (pink * uL.x + cyan * uL.y + warm * uL.z) * 1.3 * (1. + 1.9 * on); c = c * uStreet / (1. + c * (1. - uStreet) * .55);   // dimmer than the leaves, its brightest signs most of all
  if (near > 0.) { vec2 m = v + sh * 1.6; vec3 r = texture(uMir, m).rgb; c += r * smoothstep(.25, 1., wet) * (.35 + .5 * near); }
  o = vec4(c, 1.); }`;
// rain: streaks with a real place in the street, leaning with the wind where they are; in a break they hang as drops
const RAIN_V = HEAD + COMMON + NEON + `uniform mat4 uVP; uniform sampler2D uW; uniform float uFall, uSpeed, uH; uniform vec3 uL; out vec2 v; flat out vec4 col;
void main() { vec4 h = hash(float(gl_InstanceID), 51.); vec3 p = vec3((h.x * 2. - 1.) * 7.5, 0., 7. - 17. * h.y); float top = 9.; p.y = top * fract(h.z - uFall * (.85 + .3 * h.w) / top); vec4 c = uVP * vec4(p, 1.); vec2 s = c.xy / c.w * .5 + .5; vec2 f = clamp(texture(uW, clamp(s, .002, .998)).xy, -6., 6.); if (!(dot(f, f) < 1e3)) f = vec2(0);
  vec3 vel = vec3(f.x * 1.1 + .5, -10. + f.y * .5, 0.) * uSpeed; vec4 e = uVP * vec4(p - vel * .034 + vec3(0, .016, 0), 1.); vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1), a = c.xy / c.w, b = e.xy / e.w, d = b - a; vec2 n = normalize(vec2(-d.y, d.x) + vec2(1e-6, 0)); float w = max(.0045 / c.w * 2.2, 1.3 / uH), dim = min(1., .0099 / c.w / w);
  v = vec2(q.x * 2. - 1., q.y); vec2 at = mix(a, b, q.y) + n * v.x * w; vec3 k = p.x < 0. ? mix(PINK, CYAN, h.w) : mix(CYAN, PINK, h.w * .8); col = vec4(mix(k, vec3(.7, .8, 1.), .45) * mix(uL.x, uL.y, .5), (.42 + .40 * (1. - uSpeed)) * dim); gl_Position = c.w < .4 ? vec4(0, 0, 9, 1) : vec4(at, c.z / c.w, 1.); }`;
const RAIN_F = HEAD + `in vec2 v; flat in vec4 col; out vec4 o; void main() { o = vec4(col.rgb * col.a * (1. - abs(v.x)) * smoothstep(0., .25, v.y) * (1. - smoothstep(.6, 1., v.y)) * 1.6, 0.); }`;
const BLUR = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uTex; uniform vec2 uD; uniform float uCut; void main() { vec4 c = vec4(0); float s = 0.; for (int i = -6; i <= 6; i++) { float w = exp(-float(i * i) / 14.); vec4 t = texture(uTex, v + uD * float(i)); t.rgb = max(t.rgb - uCut, 0.); c += t * w; s += w; } o = c / s; }`;
// light shafts: what is bright near the hologram, smeared away from it; leaves cut them
const RAYS = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uTex; uniform vec2 uS; void main() { vec2 d = (uS - v) / 40.; float j = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))); vec3 c = vec3(0); float k = 1.; vec2 p = v + d * j; for (int i = 0; i < 32; i++) { vec3 t = min(texture(uTex, p).rgb, 1.6); c += max(t - .75, 0.) * k; k *= .965; p += d; } o = vec4(c / 32., 1.); }`;
// the prototype's final pass with its glitch (uGl: M.glitchOf); its dither's hash is Hoskins' (the skill: no sin
// hash), and the host's opacity
const FINAL = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uTex, uGlow, uRay, uNear; uniform vec2 uRes; uniform float uI, uSeed, uGl, uT, uOpacity;
float h1(float a, float b) { uvec2 q = uvec2(uint(a) + 3u, uint(b) + 5u) * uvec2(1597334677u, 3812015801u); uint n = (q.x ^ q.y) * 1597334677u; n ^= n >> 15; n *= 2246822519u; n ^= n >> 13; return float(n) / 4294967295.; }
float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() { // the glitch: bands of the picture slip sideways and its colours come apart; nothing gets brighter
  float tk = mod(floor(uT * 16.), 4093.), y = floor(v.y * 11.) + 31. * floor(v.y * 37.) * step(.5, h1(1., tk)); vec2 p = v; float hit = step(1. - .42 * uGl, h1(y, tk)); p.x = clamp(p.x + hit * (h1(y + 500., tk) - .5) * .16 * uGl, 0., 1.);
  float ab = (.0011 + .010 * uGl * (.3 + hit)) * (.35 + 1.3 * abs(v.x - .5)); vec3 c = vec3(texture(uTex, p + vec2(ab, 0)).r, texture(uTex, p).g, texture(uTex, p - vec2(ab, 0)).b); vec4 n = texture(uNear, p); c = c * (1. - n.a) + n.rgb; c += texture(uGlow, v).rgb * .40 + texture(uRay, v).rgb * vec3(1., .72, .95) * .5; c *= uI; vec2 q = v - .5; c *= 1. - .75 * dot(q, q);
  float top = max(c.r, max(c.g, c.b)) + 1e-4; vec3 each = c * (1. + c * .10) / (1. + c * .62), hue = c / top * (top * (1. + top * .10) / (1. + top * .62)); c = mix(each, hue, .6); c = pow(max(c, 0.), vec3(1. / 2.2)); c = mix(c, c * c * (3. - 2. * c), .28); float r = h21(gl_FragCoord.xy + uSeed); o = vec4((c + (r - .5) / 255.) * uOpacity, 1.); }`;
// every shader of the picture, by name (a test reads them: no pow(x, 2.), no reversed smoothstep)
export const SHADERS = { leafV: LEAF_V, leafF: LEAF_F, shadeV: SHADE_V, shadeF: SHADE_F, back: BACK, rainV: RAIN_V, rainF: RAIN_F, blur: BLUR, rays: RAYS, final: FINAL };

export function createScene({ load = loadAssets } = {}) {
  let gl = null, P = null, fl = null, art = null, meshes = null, F = null, W = 0, H = 0, scale = 0.8, demo = false, drops = false, ready = false, failed = null, gen = 0, prep = null;
  let own = new Map(), motionAt = -1, motionWas = null;
  // 53's own beside the drive's fields: the glitch (glitchAt, a press waiting), the rain's fall, the lit sign, the lights
  const own53 = () => ({ glitchAt: null, pendGlitch: 0, glitches: 0, gl: 0, rain: 0, sign: 0, signAt: null, L: [1, 1, 1], demoB: null, musicNow: null });
  const fresh = () => ({ seed: 1, t: null, cc: null, music: M.musicStart(), ...M.driveStart(), ...own53(),
    gestures: makeGestures(), demo: null, cam: null, frames: 0, black: 0, jumps: 0, segs: 0, steps: 0, triggerLog: [], view: {}, metrics: {}, model: null });
  let st = fresh();
  const keep = (o, del) => { if (o) own.set(o, del); return o; };
  const drop = o => { if (o && own.has(o)) { const d = own.get(o); own.delete(o); gl[d](o); } };

  // the programs: the flight module's kit (compile, link when the driver says done, use), made in init
  let kit = null;
  const compile = (vs, fs, name) => kit.compile(vs, fs, name), use = (q, tex, vals) => kit.use(q, tex, vals);
  // the decoded pictures are closed on every path: used, dropped after a dispose, or left by a failure
  const closeFiles = f => { for (const im of f ? PICS.map(k => f[k]) : []) if (im && typeof im.close === 'function') try { im.close(); } catch { /* closed */ } };

  // ---- the picture's targets (the prototype's sizes(), with the mirror's two): all new ones are made first, and only
  // then replace the old; a target that fails frees what was made and throws, so the old size stays
  function target(w, h, made, fmt = gl.RGBA16F, filter = gl.LINEAR) {
    const f = keep(gl.createFramebuffer(), 'deleteFramebuffer'); made.push(f); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    const x = keep(gl.createTexture(), 'deleteTexture'); made.push(x); gl.bindTexture(gl.TEXTURE_2D, x); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x, 0); gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE || gl.isContextLost(); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) throw new Error(`53 cyber leaves: framebuffer ${w}x${h} incomplete`);
    return { f, t: [x], w, h };
  }
  function resize(w, h) {
    if (!gl || failed || !(w > 0 && h > 0) || (F && W === w && H === h && F.scale === scale)) return;
    const rw = Math.max(2, Math.round(w * scale)), rh = Math.max(2, Math.round(h * scale)), q = k => [Math.max(2, Math.round(rw / k)), Math.max(2, Math.round(rh / k))], made = [];
    let next;
    try {
      next = { w: rw, h: rh, scale, main: target(rw, rh, made), ga: target(...q(6), made), gb: target(...q(6), made), ray: target(...q(4), made), rb: target(...q(4), made), na: target(...q(3), made), nb: target(...q(3), made), ma: target(...q(3), made), mb: target(...q(3), made) };
      next.msf = keep(gl.createFramebuffer(), 'deleteFramebuffer'); made.push(next.msf); gl.bindFramebuffer(gl.FRAMEBUFFER, next.msf);
      const n = Math.min(4, (gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) || [])[0] || 0); next.samples = n;
      for (const [fmt, at] of [[gl.RGBA16F, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) { const r = keep(gl.createRenderbuffer(), 'deleteRenderbuffer'); made.push(r); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, fmt, rw, rh); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r); }
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE || gl.isContextLost(); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) throw new Error(`53 cyber leaves: multisampled framebuffer ${rw}x${rh} incomplete`);
      next.all = made;
    } catch (e) { made.forEach(drop); gl.bindFramebuffer(gl.FRAMEBUFFER, null); throw e; }
    if (F) F.all.forEach(drop);
    F = next; W = w; H = h;
  }

  function freeAll() {
    if (!gl) return;
    if (kit) kit.drop();
    if (prep) closeFiles(prep.files);
    if (fl) fl.dispose();
    for (const [o, d] of own) gl[d](o);
    own = new Map(); kit = null; motionAt = -1; motionWas = null; P = null; fl = null; art = null; meshes = null; F = null; prep = null; ready = false;
  }
  const yes = v => v === true || v === 'true' || v === 1 || v === '1';
  function init(g, { width, height, seed = 1, renderScale = 0.8, windDemo = false, dropDemo = false } = {}) {
    if (gl) dispose();
    gl = g; st = fresh(); st.seed = Math.max(1, Math.round(+seed) || 1); scale = M.clamp(+renderScale || 0.8, 0.25, 1); demo = yes(windDemo); drops = yes(dropDemo);
    failed = null; ready = false; W = H = 0; const my = ++gen, t0 = Date.now();
    kit = programKit(gl, keep, '53 cyber leaves');
    try {
      if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('53 cyber leaves: this device cannot draw to float textures');
      gl.getExtension('OES_texture_float_linear');
      const par = gl.getExtension('KHR_parallel_shader_compile');
      P = { leaf: compile(LEAF_V, LEAF_F, 'leaf'), shade: compile(SHADE_V, SHADE_F, 'shade'), back: compile(FULL, BACK, 'back'), rain: compile(RAIN_V, RAIN_F, 'rain'), blur: compile(FULL, BLUR, 'blur'), rays: compile(FULL, RAYS, 'rays'), fin: compile(FULL, FINAL, 'final') };
      fl = createFlight(gl, M.TUNE);
      P.empty = keep(gl.createVertexArray(), 'deleteVertexArray');
      prep = { par, files: null, t0 };
      st.model = { state: 'loading', loadMs: null, readyMs: null, error: null };
      resize(width, height);
    } catch (e) { freeAll(); gl = null; throw e; }
    Promise.resolve().then(() => load()).then(files => { if (my !== gen || !gl || !prep) { closeFiles(files); return; } prep.files = files; st.model.loadMs = Date.now() - t0; },
      e => { if (my !== gen || !gl) return; fail(e); });
  }
  function dispose() { gen++; freeAll(); gl = null; W = H = 0; }
  function fail(e) {
    failed = String((e && e.message) || e);
    st.model = { ...(st.model || {}), state: 'error', error: failed };
    st.view = { ...st.view, ready: false, model: st.model };
    gen++; freeAll(); W = H = 0;
  }
  // the start: the programs linked (the driver's threads where it can), then the files made into textures and meshes
  function advance() {
    const p = prep;
    if (!kit.linked(p.par) || !fl.linked(p.par)) return false;
    if (!p.files) return false;
    const { leaves } = p.files;
    if (!Array.isArray(leaves) || leaves.length !== KINDS) throw new Error(`53 cyber leaves: leaves.json has ${Array.isArray(leaves) ? leaves.length : 'no'} kinds, ${KINDS} wanted`);
    const pic = (im, aniso) => { const t = keep(gl.createTexture(), 'deleteTexture'); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); const x = gl.getExtension('EXT_texture_filter_anisotropic'); if (x && aniso) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 4); gl.bindTexture(gl.TEXTURE_2D, null); return t; };
    art = { atlas: pic(p.files.atlas, true), street: ['pink', 'cyan', 'warm', 'wet'].map(k => pic(p.files[k])) };
    closeFiles(p.files); p.files = null;
    meshes = leaves.map(k => k.lod.map(l => { const v = keep(gl.createVertexArray(), 'deleteVertexArray'), b = keep(gl.createBuffer(), 'deleteBuffer'), i = keep(gl.createBuffer(), 'deleteBuffer'); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(l.v), gl.STATIC_DRAW); [[3, 0], [3, 12], [2, 24]].forEach(([n, o], a) => { gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, n, gl.FLOAT, false, 32, o); }); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(l.i), gl.STATIC_DRAW); return { v, n: l.i.length }; }));
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    prep = null; ready = true; st.model.state = 'ready'; st.model.readyMs = Date.now() - p.t0;
    return true;
  }

  // ---- the frame. input: the host's (target, t s, beats, bpb, bpm, controls, beatWeight, energy, kicks: ages in s)
  function frame({ target: tgt = null, t, beats, bpb = 4, controls: c = {}, beatWeight, energy, kicks = [] }) {
    if (!gl) return;
    if (failed) throw new Error(failed);
    const fw = tgt ? tgt.width : gl.drawingBufferWidth || W, fh = tgt ? tgt.height : gl.drawingBufferHeight || H; resize(fw, fh);
    // dt clamped for the simulation (the prototype's 0..0.05); the clock's own follower gets the real one
    const now = Number.isFinite(t) ? t : 0, real = st.t === null ? 1 / 60 : Math.max(0, now - st.t), dt = Math.min(real, .05); st.t = now;
    const b = Number.isFinite(beats) ? beats : 0, cc = st.cc = cameraClock(st.cc, b, real); if (cc.jump) st.jumps++;
    const K = M.knobs(c), w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1, cam = st.cam = M.camera(fw / fh);
    // the music: followed every frame, also while the files load, so it is settled when the leaves show
    st.music = M.musicStep(cc.jump ? M.musicJump(st.music) : st.music, energy, dt, { beatsPassed: cc.dB, bpb });
    if (!ready) {
      try { advance(); } catch (e) { fail(e); throw new Error(failed); }
      if (!ready) {
        cleanState(gl); gl.bindFramebuffer(gl.FRAMEBUFFER, tgt ? tgt.fbo : null); gl.viewport(0, 0, fw, fh); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        st.black++; publish(K, w, fw, fh, 0); return;
      }
    }
    // the dev option's breakdown and drop take the music's place (the beat clock's own count, so a jump is no drop)
    let music = st.music;
    if (drops) { const d = M.dropDemo(cc.b, bpb, cc.jump ? null : st.demoB); st.demoB = cc.b; if (d) music = { ...music, hang: d.hang, storm: d.storm, stormStart: d.start }; }
    st.musicNow = music;   // what the drive used: the HUD and __qa show the demo's sections too
    // the frame's drive (52's maths' driveStep): level, hang, the whirl, the button's lift, the kick list
    const n0 = st.n;
    M.driveStep(st, { dt, now, music, beat: K.beat, weight: w, jump: cc.jump, kicks, energyKick: energy && energy.kick, seed: st.seed, cam, ring: { LIFE: FLIGHT.RING.LIFE, KICKS: FLIGHT.KICKS } });
    // a kick lights the next sign; the drop or the button starts the glitch; a jump leaves none
    if (st.n !== n0) { st.sign = M.signOf(st.n); st.signAt = now; }
    if (cc.jump) st.glitchAt = null;
    else if (music.stormStart || st.pendGlitch) { st.glitchAt = now; st.glitches++; }
    st.pendGlitch = 0;
    st.rain = M.rainStep(st.rain, st.hang, dt); st.L = M.lightsStep(st.L, cc.cb, st.hang, dt);
    if (demo) demoStep(cc.cb, bpb, now);
    const segs = st.gestures.take(dt, now); st.segs += segs.length;
    st.steps = fl.step({ dt, t: now, cam, sun: M.SUN, share: K.share, push: K.wind, fall: K.fall, breeze: K.breeze, level: st.level, hang: st.hang, storm: st.storm, lift: st.lift, kicks: st.kicks.map(k => ({ x: k.x, y: k.y, z: k.z, age: now - k.at, s: k.s })), segs });
    st.gl = M.glitchOf(now, st.glitchAt, K.glitch);
    draw(now, K, c, cam, tgt, fw, fh);
    st.frames++; publish(K, w, fw, fh, segs.length);
  }
  function leavesPass(K, cam, near, mirror = 0) {
    const X = fl.tex; use(P.leaf, { uA: X.A, uC: X.C, uD: X.D, uTex: art.atlas }, { uVP: cam.vp, uEye: M.CAM.eye, uSun: M.SUN, uTint: K.tint, uLight: K.light, uSizeK: K.size, uT: st.t, uL: st.L, uHang: st.hang, uMirror: mirror });
    // leaf i is of kind i % 5; the first ones fly close to the camera; one in three, by number, gets the finer model;
    // the mirror draws every leaf's coarse model (its vertex shader throws away those not flying)
    for (let k = 0; k < KINDS; k++) { gl.uniform1f(P.leaf.u.uKind, k); const go = (m, base, step, n) => { gl.bindVertexArray(m.v); gl.uniform1i(P.leaf.u.uBase, base); gl.uniform1i(P.leaf.u.uStep, step); gl.drawElementsInstanced(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0, n); };
      if (mirror) { go(meshes[k][1], k, KINDS, Math.ceil((MAX - k) / KINDS)); continue; }
      if (near) { go(meshes[k][0], k, KINDS, Math.ceil((NEAR - k) / KINDS)); continue; }
      const first = NEAR + ((k - NEAR % KINDS) + KINDS) % KINDS; for (let j = 0; j < 3; j++) { const b = first + j * KINDS; go(meshes[k][j ? 1 : 0], b, KINDS * 3, Math.floor((MAX - 1 - b) / (KINDS * 3)) + 1); } }
  }
  const full = (o, tgt, fw, fh) => { gl.bindFramebuffer(gl.FRAMEBUFFER, o ? o.f : (tgt ? tgt.fbo : null)); gl.viewport(0, 0, o ? o.w : fw, o ? o.h : fh); gl.bindVertexArray(P.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  // the prototype's draw(), its numbers kept
  function draw(t, K, c, cam, tgt, fw, fh) {
    const X = fl.tex, sun = M.sunOnScreen(cam, M.SUN), crop = M.cropOf(cam), f_ = o => full(o, tgt, fw, fh), Ls = st.L.map(x => x * K.light);
    cleanState(gl);
    // the flying leaves upside down, for the wet street, smeared downwards as a rough road does
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.ma.f); gl.viewport(0, 0, F.ma.w, F.ma.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); leavesPass(K, cam, false, 1);
    use(P.blur, { uTex: F.ma.t[0] }, { uD: [0, .0040], uCut: 0 }); f_(F.mb); use(P.blur, { uTex: F.mb.t[0] }, { uD: [.0009 / cam.tx * cam.ty, 0], uCut: 0 }); f_(F.ma);
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.msf); gl.viewport(0, 0, F.w, F.h); gl.clear(gl.DEPTH_BUFFER_BIT); gl.bindVertexArray(P.empty);
    const [pink, cyan, warm, wet] = art.street;
    use(P.back, { uPink: pink, uCyan: cyan, uWarm: warm, uWet: wet, uMir: F.ma.t[0] }, { uCrop: crop, uTan: [cam.tx, cam.ty], uF: cam.f, uR: cam.r, uU: cam.u, uEye: M.CAM.eye, uL: Ls, uT: t, uRain: K.rain, uRate: st.rain * .13, uStreet: K.street, uSign: M.SIGNS[st.sign], uSignK: st.signAt === null ? 0 : M.signK(K.beat, t - st.signAt, st.level) });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); use(P.shade, { uA: X.A }, { uVP: cam.vp, uSizeK: K.size }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, MAX); gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); leavesPass(K, cam, false);
    const n = Math.round(M.DROPS * K.rain);
    if (n > 0) { gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); use(P.rain, { uW: X.wind }, { uVP: cam.vp, uFall: st.rain, uSpeed: M.rainSpeed(st.hang), uH: F.h, uL: Ls }); gl.bindVertexArray(P.empty); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); gl.disable(gl.BLEND); gl.depthMask(true); }
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, F.msf); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, F.main.f); gl.blitFramebuffer(0, 0, F.w, F.h, 0, 0, F.w, F.h, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.bindFramebuffer(gl.FRAMEBUFFER, F.msf); gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    // the few leaves close to the camera, out of focus
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.na.f); gl.viewport(0, 0, F.na.w, F.na.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); leavesPass(K, cam, true);
    for (const [a, b_, d] of [[F.na, F.nb, [1, 0]], [F.nb, F.na, [0, 1]]]) { use(P.blur, { uTex: a.t[0] }, { uD: [d[0] * .0021 / cam.tx * cam.ty, d[1] * .0021], uCut: 0 }); f_(b_); }
    use(P.blur, { uTex: F.main.t[0] }, { uD: [.0026 / cam.tx * cam.ty, 0], uCut: .85 }); f_(F.ga); use(P.blur, { uTex: F.ga.t[0] }, { uD: [0, .0052], uCut: 0 }); f_(F.gb); use(P.blur, { uTex: F.gb.t[0] }, { uD: [.0052 / cam.tx * cam.ty, 0], uCut: 0 }); f_(F.ga);
    use(P.rays, { uTex: F.main.t[0] }, { uS: sun }); f_(F.ray); use(P.blur, { uTex: F.ray.t[0] }, { uD: [1.2 / F.ray.w, 0], uCut: 0 }); f_(F.rb); use(P.blur, { uTex: F.rb.t[0] }, { uD: [0, 1.2 / F.ray.h], uCut: 0 }); f_(F.ray);
    use(P.fin, { uTex: F.main.t[0], uGlow: F.ga.t[0], uRay: F.ray.t[0], uNear: F.na.t[0] }, { uI: Number.isFinite(c.intensity) ? c.intensity : 1, uSeed: 0, uT: t, uGl: st.gl, uOpacity: Number.isFinite(c.opacity) ? c.opacity : 1 }); f_(null);
    for (let i = 7; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.bindVertexArray(null); gl.useProgram(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function demoStep(cb, bpb, now) {
    // a stroke ends where it last was (an end far from it would read as a jump, or as a swipe at a low frame rate)
    const p = M.demoPoint(cb, bpb), d = st.demo;
    if (d && (!p || p.id !== d.id)) { gesture('wind', { phase: 'end', id: d.id, x: d.x, y: d.y, t: now }); st.demo = null; }
    if (p) { gesture('wind', { phase: st.demo ? 'move' : 'start', id: p.id, x: p.x, y: p.y, r: 1, t: now }); st.demo = { id: p.id, x: p.x, y: p.y }; }
  }
  // what __qa shows: the values the scene used this frame
  function publish(K, w, fw, fh, segs) {
    const mu = st.music, used = st.musicNow || mu, g = st.gestures;
    st.view = { render: F ? [F.w, F.h] : [0, 0], canvas: [fw, fh], floatTargets: true, samples: F ? F.samples : 0, ready, model: st.model, beats: st.cc ? st.cc.b : null, lookBeats: st.cc ? st.cc.cb : null, windDemo: demo, dropDemo: drops };
    // beat: the host's gain as g (0..3, what __qa.beat shows, as every scene's) and the strength the scene uses (capped at 2)
    st.metrics = { w, beat: { g: K.g, strength: K.beat }, share: K.share, wind: K.wind, fall: K.fall, tint: K.tint, size: K.size, breeze: K.breeze, light: K.light, street: K.street, rain: K.rain, glitch: K.glitch,
      level: st.level, rel: mu.level, bassRel: mu.fb.rel, silent: mu.silent, hangOn: !!used.hang, hang: st.hang, stormOn: !!used.storm, storms: mu.storms, storm: st.storm, gust: st.gustAt !== null, lift: st.lift,
      glitchNow: st.gl, glitches: st.glitches, drops: Math.round(M.DROPS * K.rain), rainFall: st.rain, lights: st.L.slice(), sign: st.sign,
      kicks: st.n, kicksFromEnergy: st.kicksFromEnergy, rings: st.kicks.length, puffs: st.puffN + g.puffs, segs, segsTotal: st.segs, gestures: { active: g.active, ended: g.ended, dropped: g.dropped, puffs: g.puffs, rejected: g.strokes.rejected },
      steps: st.steps, frames: st.frames, black: st.black, jumps: st.jumps };
  }

  // the wind gesture: { phase, x, y, id, r, t }. A click (a short start and end at one point) is a puff there
  function gesture(name, ev) {
    if (name !== 'wind' || !ev) return false;
    if (!st.cam) return true;   // nothing to push before the first frame
    const r = st.gestures.event({ ...ev, t: Number.isFinite(ev.t) ? ev.t : (st.t ?? 0) }, st.cam);
    if (r && r.puff) st.kicks.push({ ...M.puffAt(r.puff.x, r.puff.y, st.cam), at: st.t ?? 0 });
    return true;
  }
  // the buttons: 1 the whirl (no glitch), 2 a puff, 3 the glitch (the drop's own, no whirl), each taken by the next frame
  function press(slot, holdMs = 0, now = performance.now()) {
    st.triggerLog.push({ t: now, slot: `trigger${slot}` }); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot === 1) { st.pendGust = 1; return true; } if (slot === 2) { st.pendPuff++; return true; } if (slot === 3) { st.pendGlitch = 1; return true; } return false;
  }
  // a reset: the leaves start again (most on the ground, the middle clear), the air still, the lights whole
  function reset() {
    const k = { seed: st.seed, triggerLog: st.triggerLog, model: st.model, t: st.t, cc: st.cc, music: st.music };
    st = { ...fresh(), ...k };
    motionAt = -1; motionWas = null;   // the frame count starts again: an old read would pass for a new one
    if (fl) fl.reset();
  }
  const qa = { get view() { return st.view; }, get metrics() { return st.metrics; }, get frames() { return st.frames; }, get renderScale() { return scale; }, get triggerLog() { return st.triggerLog; },
    get live() { return own.size + (fl ? fl.live : 0); }, get ready() { return ready; },
    // the motion check: reads the leaves back (a stall), so only when asked, and once a frame however often it is asked
    get motion() { if (!ready || !fl) return null; if (motionAt !== st.frames) { motionWas = motionOf(fl.read()); motionAt = st.frames; } return motionWas; },
    gesture: (name, ev) => gesture(name, ev) };
  return { id: '53-cyber-leaves', title: '53 · Cyber Leaves', init, resize, frame, dispose, press, reset, gesture, release: () => true,
    setRenderScale(v) { if (Number.isFinite(v)) { scale = M.clamp(v, 0.25, 1); if (gl && W && H) resize(W, H); } return scale; },
    trigger(name) { const i = TRIGGERS.findIndex(x => x.name === name); return i >= 0 ? press(i + 1) : false; },
    qa };
}

// hardware knobs 1 to 4: beat (the host's), amount, street, colour (the brief's); the rest are macros (?rain= etc.).
// push is the brief's "wind", named as in 52: the gesture is "wind", and a set's map addresses both by name
const RANGES = [['amount', 'leaves'], ['street', 'street light'], ['colour', 'cyan … pink'], ['push', 'wind strength'], ['breeze', 'breeze'], ['fall', 'fall speed'], ['size', 'leaf size'], ['rain', 'rain'], ['glitch', 'glitch'], ['light', 'neon'], ['intensity', 'intensity']];
export const MACROS = RANGES.map(([name, label], i) => ({ slot: `macro${i + 1}`, name, label, default: 0.5, quantise: 'none' }));
export const TRIGGERS = [['whirl', 'whirl', 'Z'], ['puff', 'puff', 'X'], ['glitchNow', 'glitch now', 'C']].map(([name, label, key], i) => ({ slot: `trigger${i + 1}`, name, label, key, mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 }));
// amount: the scene's amount control, on fader 3 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md), as 52's
export const CONTROLS = [{ name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 }, ...RANGES.map(([name, label]) => ({ name, label, kind: 'range', default: 0.5, ...(name === 'amount' ? { amount: true } : {}) })), ...TRIGGERS.map(t => ({ name: t.name, label: t.label, kind: 'action' }))];
// the one gesture, 52's: so 52's PR 2 and PR 3 (the monitor's mouse, the lidar) reach this scene too
export const GESTURES = [{ name: 'wind', label: 'wind', ids: true, size: true }];
export const intensityOf = M.intensityOf;
export const DETAIL = [{ name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 }, { name: 'renderScale', type: 'float', default: 0.8, min: 0.25, max: 1 }, { name: 'windDemo', type: 'bool', default: false }, { name: 'dropDemo', type: 'bool', default: false }];
export default { ...createScene(), inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL], pin: ['seed'], outputs: [], macros: MACROS, triggers: TRIGGERS, gestures: GESTURES, perf: { soloScale: 1, blendScale: 1 } };
export const HOST = {
  title: '53 · Cyber Leaves', hudName: '53 cyber leaves', surface: 'street',
  theme: { text: '#f2e9ff', h3: '#ff2d8a', label: '#9fd8ff', border: '#3a1f4f', button: '#140b1f', on: '#3a1f4f', onBorder: '#18b4ff', link: '#ff6fb5' },
  drop: [16, 0], lanes: ['kick'], knobs: { amount: 2, street: 3, colour: 4 }, macroAliases: RANGES.map(r => r[0]),
  // renderScale 0.8: the prototype page's; windDemo: 52's stroke every 8 bars; dropDemo: the breakdown and the drop
  // every 16 bars without music (bars 2-3 still air, bar 4 the glitch and the whirl)
  detail: [['renderScale', 0.25, 1, 0.8, 'real'], ['windDemo', false], ['dropDemo', false], ['bodies', '']],
  // people (?bodies=1, ?walkers=): the presence eddy round each one standing in the picture (host/bodies.js `eddy`; 58's numbers)
  bodies: { eddy: { R: 0.035, T: 2.2, AFTER: 0.5, FRESH: 0.5 } },
  hud: (m, v) => ` · ${v && v.ready ? 'leaves' : '…'}${m && m.hangOn ? ' · power down' : ''}${m && m.glitchNow > 0 ? ' · glitch' : ''}${m && m.stormOn ? ' · whirl' : m && m.gust ? ' · whirl (button)' : ''} · level ${(m && Number.isFinite(m.level) ? m.level : 0).toFixed(2)}`,
  qa: ({ S, params, state }) => ({ get cyberLeaves() { return { ...S.metrics, beat: S.metrics.beat ? S.metrics.beat.strength : null, ...S.view, frames: S.frames, live: S.live, knobs: { beat: params.beatKnob, amount: params.amountKnob, street: params.streetKnob, colour: params.colourKnob }, controls: state.ctlNow }; },
    get cyberLeavesMotion() { return S.motion; }, cyberLeavesGesture: (name, ev) => S.gesture(name, ev) }),
};
