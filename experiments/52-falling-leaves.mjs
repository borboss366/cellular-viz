// 52 · Falling Leaves: autumn leaves fall in front of a forest at low sun and glow when the light comes through them;
// the air is a fluid that a kick, a stroke or the drop moves. scene.html?s=52-falling-leaves. Raw WebGL2 on purpose (the
// skill's section 1a: a fluid field and a GPU simulation do the work, the meshes are one instanced draw per kind).
// Ported from the prototype (claude/falling-leaves, prototype/52-falling-leaves/, 98fe89fa), whose look is approved:
// its picture's shaders are here unchanged but for the final dither's hash (Hoskins', not sin: the skill) and the
// host's opacity. The flight (wind, leaves, strokes) is its own module, 52-leaf-flight.mjs, so 53 imports it.
// The scene's page: docs/scenes/52-falling-leaves.md.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1; the brief's five lines):
//   reference  an autumn forest at low sun; leaves fall between the viewer and the light and glow when it comes through
//   palette    each leaf its own place on green, yellow, orange, red, brown (ramp in LEAF_F), ginkgo leaning yellow; dark
//              brown trunks, a warm gold glow at the upper left, cool grey-violet at the right
//   light      one low sun behind the scene (SUN): light through a leaf is most of the picture, veins dark against it;
//              leaves on the ground at 0.42 of it; shafts from the sun, cut by whatever passes
//   motion     kick: a ring of air from a new place each kick; breakdown: the air goes still, the leaves hang; drop: the
//              pile lifts into one whirl, spills over at the top and rains down
//   kick       moves air and turns leaves to the sun; no leaf grows, the frame does not flash. With no music they still fall
// What the port adds (the brief's work list; "The scene as built" on the scene's page):
//   the files are loaded by the module (ASSETS), black until ready; an answer after a dispose or a new init is dropped;
//   a failed load or link throws from every frame (the host's panic path); every GL object is recorded and freed
//   the music: 51's follow() on the level (how much the air moves) and on the bass (hang and the whirl), math SECTION
//   a jump of the beat clock: no whirl from the music left over, no kick ring from before it (camera-kit's cameraClock)
//   the wind gesture: GESTURES and gesture(name, ev); until the host has gestures (#514), tests and ?windDemo=1 send it
import * as M from './52-falling-leaves-math.mjs';
import { createFlight, makeGestures, motionOf, HEAD, FULL, COMMON, TW, MAX, FLIGHT } from './52-leaf-flight.mjs';
import { cameraClock } from './host/camera-kit.js';

export const ASSETS = { leaves: new URL('./assets/52/leaves.json', import.meta.url).href, atlas: new URL('./assets/52/leaves.jpg', import.meta.url).href, forest: new URL('./assets/52/forest.jpg', import.meta.url).href };
// the files, fetched off the frame's thread; the pictures flipped as they are decoded (UNPACK_FLIP_Y_WEBGL does nothing to
// an ImageBitmap: the forest came out upside down once). A test passes its own load
export async function loadAssets(urls = ASSETS) {
  const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error(`52 falling leaves: ${u} did not load (${r.status})`); return r; };
  const pic = async u => createImageBitmap(await (await get(u)).blob(), { imageOrientation: 'flipY' });
  const [leaves, atlas, forest] = await Promise.all([get(urls.leaves).then(r => r.json()), pic(urls.atlas), pic(urls.forest)]);
  return { leaves, atlas, forest };
}

const KINDS = 5, NEAR = FLIGHT.NEAR;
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
// the prototype's final pass; its dither's hash is Hoskins' (the skill: no sin hash), and the host's opacity
const FINAL = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uTex, uGlow, uRay, uNear; uniform vec2 uRes; uniform float uI, uSeed, uOpacity;
float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() { vec3 c = texture(uTex, v).rgb; vec4 n = texture(uNear, v); c = c * (1. - n.a) + n.rgb; c += texture(uGlow, v).rgb * .40 + texture(uRay, v).rgb * vec3(1., .78, .5) * .75; c *= uI; vec2 q = v - .5; c *= 1. - .75 * dot(q, q);
  float top = max(c.r, max(c.g, c.b)) + 1e-4; vec3 each = c * (1. + c * .10) / (1. + c * .62), hue = c / top * (top * (1. + top * .10) / (1. + top * .62)); c = mix(each, hue, .6); c = pow(max(c, 0.), vec3(1. / 2.2)); c = mix(c, c * c * (3. - 2. * c), .28); float r = h21(gl_FragCoord.xy + uSeed); o = vec4((c + (r - .5) / 255.) * uOpacity, 1.); }`;
// every shader of the picture, by name (a test reads them: no pow(x, 2.))
export const SHADERS = { leafV: LEAF_V, leafF: LEAF_F, shadeV: SHADE_V, shadeF: SHADE_F, back: BACK, blur: BLUR, rays: RAYS, final: FINAL };

export function createScene({ load = loadAssets } = {}) {
  let gl = null, P = null, fl = null, art = null, meshes = null, F = null, W = 0, H = 0, scale = 0.8, demo = false, ready = false, failed = null, gen = 0, prep = null;
  let own = new Map(), pending = [];
  const fresh = () => ({ seed: 1, t: null, cc: null, music: M.musicStart(), storm: 0, hang: 0, level: 0.5, lift: 0, gustAt: null, pendGust: 0, pendPuff: 0, puffN: 0, kicks: [], n: 0, eKick: 0, kicksFromEnergy: 0,
    gestures: makeGestures(), demo: null, cam: null, frames: 0, black: 0, jumps: 0, segs: 0, steps: 0, triggerLog: [], view: {}, metrics: {}, model: null });
  let st = fresh();
  const keep = (o, del) => { if (o) own.set(o, del); return o; };
  const drop = o => { if (o && own.has(o)) { const d = own.get(o); own.delete(o); gl[d](o); } };

  function compile(vs, fs, name) {
    const p = keep(gl.createProgram(), 'deleteProgram'), sh = [];
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x); sh.push(x); }
    gl.linkProgram(p); const q = { p, sh, name, u: null }; pending.push(q); return q;
  }
  function finish(q) {
    const { p, sh, name } = q;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
      const log = sh.map(x => gl.getShaderInfoLog(x) || '').join(' ') + (gl.getProgramInfoLog(p) || '');
      sh.forEach(x => gl.deleteShader(x)); q.sh = []; throw new Error(`52 falling leaves ${name}: ${log}`);
    }
    sh.forEach(x => { gl.detachShader(p, x); gl.deleteShader(x); }); q.sh = [];
    const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[n] = gl.getUniformLocation(p, n); }
    q.u = u;
  }
  const use = (q, textures = {}, vals = {}) => { gl.useProgram(q.p); let i = 0; for (const [k, t] of Object.entries(textures)) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(q.u[k], i++); } for (const [k, v] of Object.entries(vals)) { const l = q.u[k]; if (l === undefined) continue; if (typeof v === 'number') gl.uniform1f(l, v); else if (v.length === 16) gl.uniformMatrix4fv(l, false, v); else gl['uniform' + v.length + 'fv'](l, v); } };

  // ---- the picture's targets (the prototype's sizes()): all new ones are made first, and only then replace the old;
  // a target that fails frees what was made and throws, so the old size stays and the next frame tries again
  function target(w, h, made, fmt = gl.RGBA16F, filter = gl.LINEAR) {
    const f = keep(gl.createFramebuffer(), 'deleteFramebuffer'); made.push(f); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    const x = keep(gl.createTexture(), 'deleteTexture'); made.push(x); gl.bindTexture(gl.TEXTURE_2D, x); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, x, 0); gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE || gl.isContextLost(); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) throw new Error(`52 falling leaves: framebuffer ${w}x${h} incomplete`);
    return { f, t: [x], w, h };
  }
  function resize(w, h) {
    if (!gl || failed || !(w > 0 && h > 0) || (F && W === w && H === h && F.scale === scale)) return;
    const rw = Math.max(2, Math.round(w * scale)), rh = Math.max(2, Math.round(h * scale)), q = k => [Math.max(2, Math.round(rw / k)), Math.max(2, Math.round(rh / k))], made = [];
    let next;
    try {
      next = { w: rw, h: rh, scale, main: target(rw, rh, made), ga: target(...q(6), made), gb: target(...q(6), made), ray: target(...q(4), made), rb: target(...q(4), made), na: target(...q(3), made), nb: target(...q(3), made) };
      next.msf = keep(gl.createFramebuffer(), 'deleteFramebuffer'); made.push(next.msf); gl.bindFramebuffer(gl.FRAMEBUFFER, next.msf);
      const n = Math.min(4, (gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) || [])[0] || 0); next.samples = n;
      for (const [fmt, at] of [[gl.RGBA16F, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) { const r = keep(gl.createRenderbuffer(), 'deleteRenderbuffer'); made.push(r); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, fmt, rw, rh); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r); }
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE || gl.isContextLost(); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (!ok) throw new Error(`52 falling leaves: multisampled framebuffer ${rw}x${rh} incomplete`);
      next.all = made;
    } catch (e) { made.forEach(drop); gl.bindFramebuffer(gl.FRAMEBUFFER, null); throw e; }
    if (F) F.all.forEach(drop);
    F = next; W = w; H = h;
  }

  function freeAll() {
    if (!gl) return;
    for (const q of pending) { for (const x of q.sh) gl.deleteShader(x); q.sh = []; }
    if (fl) fl.dispose();
    for (const [o, d] of own) gl[d](o);
    own = new Map(); pending = []; P = null; fl = null; art = null; meshes = null; F = null; prep = null; ready = false;
  }
  function init(g, { width, height, seed = 1, renderScale = 0.8, windDemo = false } = {}) {
    if (gl) dispose();
    gl = g; st = fresh(); st.seed = Math.max(1, Math.round(+seed) || 1); scale = M.clamp(+renderScale || 0.8, 0.25, 1); demo = windDemo === true || windDemo === 'true' || windDemo === 1 || windDemo === '1';
    failed = null; ready = false; W = H = 0; const my = ++gen, t0 = Date.now();
    try {
      if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('52 falling leaves: this device cannot draw to float textures');
      gl.getExtension('OES_texture_float_linear');
      const par = gl.getExtension('KHR_parallel_shader_compile');
      P = { leaf: compile(LEAF_V, LEAF_F, 'leaf'), shade: compile(SHADE_V, SHADE_F, 'shade'), back: compile(FULL, BACK, 'back'), blur: compile(FULL, BLUR, 'blur'), rays: compile(FULL, RAYS, 'rays'), fin: compile(FULL, FINAL, 'final') };
      fl = createFlight(gl);
      P.empty = keep(gl.createVertexArray(), 'deleteVertexArray');
      prep = { par, files: null, t0 };
      st.model = { state: 'loading', loadMs: null, readyMs: null, error: null };
      resize(width, height);
    } catch (e) { freeAll(); gl = null; throw e; }
    Promise.resolve().then(() => load()).then(files => { if (my !== gen || !gl || !prep) return; prep.files = files; st.model.loadMs = Date.now() - t0; },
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
    if (p.par && pending.some(q => !gl.getProgramParameter(q.p, p.par.COMPLETION_STATUS_KHR))) return false;
    if (!fl.linked(p.par)) return false;
    // on a link error freeAll frees the shaders still listed: take them off the list only once all have linked
    for (const q of pending) finish(q);
    pending = [];
    if (!p.files) return false;
    const { leaves, atlas, forest } = p.files;
    if (!Array.isArray(leaves) || leaves.length !== KINDS) throw new Error(`52 falling leaves: leaves.json has ${Array.isArray(leaves) ? leaves.length : 'no'} kinds, ${KINDS} wanted`);
    const pic = (im, aniso) => { const t = keep(gl.createTexture(), 'deleteTexture'); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); const x = gl.getExtension('EXT_texture_filter_anisotropic'); if (x && aniso) gl.texParameterf(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 4); gl.bindTexture(gl.TEXTURE_2D, null); return t; };
    art = { atlas: pic(atlas, true), forest: pic(forest) };
    if (atlas && typeof atlas.close === 'function') atlas.close(); if (forest && typeof forest.close === 'function') forest.close();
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
    // dt clamped for the simulation (the prototype's 0..0.05); the clock's own follower gets the real one, or a slow
    // first second (the files loading) would leave the stroke's beats behind the clock's
    const now = Number.isFinite(t) ? t : 0, real = st.t === null ? 1 / 60 : Math.max(0, now - st.t), dt = Math.min(real, .05); st.t = now;
    const b = Number.isFinite(beats) ? beats : 0, cc = st.cc = cameraClock(st.cc, b, real); if (cc.jump) st.jumps++;
    const K = M.knobs(c), w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1, cam = st.cam = M.camera(fw / fh);
    // the music: followed every frame, also while the files load, so it is settled when the leaves show
    st.music = M.musicStep(cc.jump ? M.musicJump(st.music) : st.music, energy, dt, { beatsPassed: cc.dB, bpb });
    if (!ready) {
      try { advance(); } catch (e) { fail(e); throw new Error(failed); }
      if (!ready) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, tgt ? tgt.fbo : null); gl.viewport(0, 0, fw, fh); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        st.black++; publish(K, w, fw, fh, 0); return;
      }
    }
    // the prototype's frame(): its numbers kept
    const mu = st.music, lv = Number.isFinite(mu.level) ? mu.level : 0.5;
    st.level += (M.clamp01(lv) - st.level) * Math.min(1, dt * 3);
    st.hang += ((mu.hang ? 1 : 0) - st.hang) * Math.min(1, dt * 1.6);
    if (st.pendGust) { st.gustAt = now; st.lift = 1; st.pendGust = 0; }
    if (st.gustAt !== null && now - st.gustAt > 5.5) st.gustAt = null;
    if (cc.jump) { st.kicks = []; st.storm = 0; }   // no kick ring from before a jump, no whirl from the music left over
    const ownW = st.gustAt === null ? 0 : M.smooth((now - st.gustAt) * 2.5) * M.smooth((5.5 - now + st.gustAt) / 2.2), want = Math.max((mu.storm ? 1 : 0) * K.beat, ownW);
    st.storm += (want - st.storm) * Math.min(1, dt * (want > st.storm ? 6 : 1.1)); st.lift *= Math.exp(-dt * 5);
    // the kicks: the clock's, weighted by the beat weight; in no-beat mode the audio's own low onsets take over
    const ring = s => { const i = st.n++; st.kicks.push({ ...M.kickAt(st.seed, i, cam, st.level, K.beat), at: now, s: s * K.beat * (.5 + .7 * st.level) }); };
    if (!cc.jump) { for (const _ of (Array.isArray(kicks) ? kicks : [])) if (w > 0.01) ring(w); }
    const ek = energy && Number.isFinite(energy.kick) ? energy.kick : 0; if (ek > 0.5 && st.eKick <= 0.5 && w < 0.99) { ring(1 - w); st.kicksFromEnergy++; } st.eKick = ek;
    for (; st.pendPuff > 0; st.pendPuff--) { const pp = M.pressPlace(st.seed, st.puffN++); st.kicks.push({ ...M.puffAt(pp.x, pp.y, cam), at: now }); }
    // the dev option's stroke, through the same door as any gesture
    if (demo) demoStep(cc.cb, bpb, now);
    st.kicks = st.kicks.filter(k => now - k.at < FLIGHT.RING.LIFE).slice(-FLIGHT.KICKS);
    const segs = st.gestures.take(dt, now); st.segs += segs.length;
    st.steps = fl.step({ dt, t: now, cam, sun: M.SUN, share: K.share, push: K.wind, fall: K.fall, breeze: K.breeze, level: st.level, hang: st.hang, storm: st.storm, lift: st.lift, kicks: st.kicks.map(k => ({ x: k.x, y: k.y, z: k.z, age: now - k.at, s: k.s })), segs });
    draw(now, K, c, cam, tgt, fw, fh);
    st.frames++; publish(K, w, fw, fh, segs.length);
  }
  function leavesPass(K, cam, near) {
    const X = fl.tex; use(P.leaf, { uA: X.A, uC: X.C, uD: X.D, uTex: art.atlas }, { uVP: cam.vp, uEye: M.CAM.eye, uSun: M.SUN, uTint: K.tint, uLight: K.light, uSizeK: K.size });
    // leaf i is of kind i % 5; the first ones fly close to the camera; one in three, by number, gets the finer model
    for (let k = 0; k < KINDS; k++) { gl.uniform1f(P.leaf.u.uKind, k); const go = (m, base, step, n) => { gl.bindVertexArray(m.v); gl.uniform1i(P.leaf.u.uBase, base); gl.uniform1i(P.leaf.u.uStep, step); gl.drawElementsInstanced(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0, n); };
      if (near) { go(meshes[k][0], k, KINDS, Math.ceil((NEAR - k) / KINDS)); continue; }
      const first = NEAR + ((k - NEAR % KINDS) + KINDS) % KINDS; for (let j = 0; j < 3; j++) { const b = first + j * KINDS; go(meshes[k][j ? 1 : 0], b, KINDS * 3, Math.floor((MAX - 1 - b) / (KINDS * 3)) + 1); } }
  }
  const full = (o, tgt, fw, fh) => { gl.bindFramebuffer(gl.FRAMEBUFFER, o ? o.f : (tgt ? tgt.fbo : null)); gl.viewport(0, 0, o ? o.w : fw, o ? o.h : fh); gl.bindVertexArray(P.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  function draw(t, K, c, cam, tgt, fw, fh) {
    const X = fl.tex, sun = M.sunOnScreen(cam), crop = M.cropOf(cam), f_ = o => full(o, tgt, fw, fh);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.depthMask(true); gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.msf); gl.viewport(0, 0, F.w, F.h); gl.clear(gl.DEPTH_BUFFER_BIT); gl.bindVertexArray(P.empty);
    use(P.back, { uTex: art.forest }, { uCrop: crop, uLight: K.light, uT: t, uStill: st.hang, uS: [(sun[0] - .5) * crop[0] + .5, (sun[1] - .5) * crop[1] + .5] }); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); use(P.shade, { uA: X.A }, { uVP: cam.vp, uSizeK: K.size }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, MAX); gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); leavesPass(K, cam, false); gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, F.msf); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, F.main.f); gl.blitFramebuffer(0, 0, F.w, F.h, 0, 0, F.w, F.h, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.bindFramebuffer(gl.FRAMEBUFFER, F.msf); gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_ATTACHMENT]);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    // the few leaves close to the camera, out of focus
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.na.f); gl.viewport(0, 0, F.na.w, F.na.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); leavesPass(K, cam, true);
    for (const [a, b_, d] of [[F.na, F.nb, [1, 0]], [F.nb, F.na, [0, 1]]]) { use(P.blur, { uTex: a.t[0] }, { uD: [d[0] * .0021 / cam.tx * cam.ty, d[1] * .0021], uCut: 0 }); f_(b_); }
    use(P.blur, { uTex: F.main.t[0] }, { uD: [.0026 / cam.tx * cam.ty, 0], uCut: 1. }); f_(F.ga); use(P.blur, { uTex: F.ga.t[0] }, { uD: [0, .0052], uCut: 0 }); f_(F.gb); use(P.blur, { uTex: F.gb.t[0] }, { uD: [.0052 / cam.tx * cam.ty, 0], uCut: 0 }); f_(F.ga);
    use(P.rays, { uTex: F.main.t[0] }, { uS: sun }); f_(F.ray); use(P.blur, { uTex: F.ray.t[0] }, { uD: [1.2 / F.ray.w, 0], uCut: 0 }); f_(F.rb); use(P.blur, { uTex: F.rb.t[0] }, { uD: [0, 1.2 / F.ray.h], uCut: 0 }); f_(F.ray);
    use(P.fin, { uTex: F.main.t[0], uGlow: F.ga.t[0], uRay: F.ray.t[0], uNear: F.na.t[0] }, { uI: Number.isFinite(c.intensity) ? c.intensity : 1, uSeed: 0, uOpacity: Number.isFinite(c.opacity) ? c.opacity : 1 }); f_(null);
    for (let i = 7; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.bindVertexArray(null); gl.useProgram(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function demoStep(cb, bpb, now) {
    const p = M.demoPoint(cb, bpb), id = st.demo;
    if (id && (!p || p.id !== id)) { gesture('wind', { phase: 'end', id, x: 1, y: 0.5, t: now }); st.demo = null; }
    if (p) gesture('wind', { phase: st.demo ? 'move' : 'start', id: p.id, x: p.x, y: p.y, r: 1, t: now }), st.demo = p.id;
  }
  // what __qa shows: the values the scene used this frame
  function publish(K, w, fw, fh, segs) {
    const mu = st.music, g = st.gestures;
    st.view = { render: F ? [F.w, F.h] : [0, 0], canvas: [fw, fh], samples: F ? F.samples : 0, ready, model: st.model, beats: st.cc ? st.cc.b : null, lookBeats: st.cc ? st.cc.cb : null, windDemo: demo };
    st.metrics = { w, beat: K.beat, share: K.share, wind: K.wind, fall: K.fall, tint: K.tint, size: K.size, breeze: K.breeze, light: K.light,
      level: st.level, rel: mu.level, bassRel: mu.fb.rel, silent: mu.silent, hangOn: mu.hang, hang: st.hang, stormOn: !!mu.storm, storms: mu.storms, storm: st.storm, gust: st.gustAt !== null, lift: st.lift,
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
  function press(slot, holdMs = 0, now = performance.now()) {
    st.triggerLog.push({ t: now, slot: `trigger${slot}` }); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot === 1) { st.pendGust = 1; return true; } if (slot === 2) { st.pendPuff++; return true; } return false;
  }
  // a reset: the leaves start again (most on the ground), the air still
  function reset() {
    const k = { seed: st.seed, triggerLog: st.triggerLog, model: st.model, t: st.t, cc: st.cc, music: st.music };
    st = { ...fresh(), ...k };
    if (fl) fl.reset();
  }
  const qa = { get view() { return st.view; }, get metrics() { return st.metrics; }, get frames() { return st.frames; }, get renderScale() { return scale; }, get triggerLog() { return st.triggerLog; },
    get live() { return own.size + (fl ? fl.live : 0); }, get ready() { return ready; },
    // the motion check (the brief's item 6): reads the leaves back (a stall), so only when asked
    get motion() { return ready && fl ? motionOf(fl.read()) : null; },
    gesture: (name, ev) => gesture(name, ev) };
  return { id: '52-falling-leaves', title: '52 · Falling Leaves', init, resize, frame, dispose, press, reset, gesture, release: () => true,
    setRenderScale(v) { if (Number.isFinite(v)) { scale = M.clamp(v, 0.25, 1); if (gl && W && H) resize(W, H); } return scale; },
    trigger(name) { const i = TRIGGERS.findIndex(x => x.name === name); return i >= 0 ? press(i + 1) : false; },
    qa };
}

// hardware knobs 1 to 4: beat (the host's), amount, push, colour; the rest are macros (?breeze= etc.)
const RANGES = [['amount', 'leaves'], ['push', 'wind strength'], ['colour', 'green … red'], ['breeze', 'breeze'], ['fall', 'fall speed'], ['size', 'leaf size'], ['light', 'sunlight'], ['intensity', 'intensity']];
export const MACROS = RANGES.map(([name, label], i) => ({ slot: `macro${i + 1}`, name, label, default: 0.5, quantise: 'none' }));
export const TRIGGERS = [['whirl', 'whirl', 'Z'], ['puff', 'puff', 'X']].map(([name, label, key], i) => ({ slot: `trigger${i + 1}`, name, label, key, mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 }));
export const CONTROLS = [{ name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 }, ...RANGES.map(([name, label]) => ({ name, label, kind: 'range', default: 0.5 })), ...TRIGGERS.map(t => ({ name: t.name, label: t.label, kind: 'action' }))];
// the one gesture (the controls brief's kind, with the brief's id and size): data, readable without running the scene.
// Beside CONTROLS because the host's check (host/map.js) knows no gesture kind yet; the host's gestures (#514) read it
export const GESTURES = [{ name: 'wind', label: 'wind', ids: true, size: true }];
export const intensityOf = M.intensityOf;
export const DETAIL = [{ name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 }, { name: 'renderScale', type: 'float', default: 0.8, min: 0.25, max: 1 }, { name: 'windDemo', type: 'bool', default: false }];
export default { ...createScene(), inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL], pin: ['seed'], outputs: [], macros: MACROS, triggers: TRIGGERS, gestures: GESTURES, perf: { soloScale: 1, blendScale: 1 } };
export const HOST = {
  title: '52 · Falling Leaves', hudName: '52 falling leaves', surface: 'leaves',
  theme: { text: '#fff4e2', h3: '#f0b429', label: '#d9c4a6', border: '#46301d', button: '#24180f', on: '#46301d', onBorder: '#f0b429', link: '#ffd777' },
  drop: [16, 0], lanes: ['kick'], knobs: { amount: 2, push: 3, colour: 4 }, macroAliases: RANGES.map(r => r[0]),
  // renderScale 0.8: the prototype page's; windDemo: a stroke through the air and one along the ground every 8 bars,
  // until the monitor's mouse sends the wind gesture (#514)
  detail: [['renderScale', 0.25, 1, 0.8, 'real'], ['windDemo', false]],
  hud: (m, v) => ` · ${v && v.ready ? 'leaves' : '…'}${m && m.hangOn ? ' · still air' : ''}${m && m.stormOn ? ' · whirl' : m && m.gust ? ' · whirl (button)' : ''} · level ${(m && Number.isFinite(m.level) ? m.level : 0).toFixed(2)}`,
  qa: ({ S, params, state }) => ({ get fallingLeaves() { return { ...S.metrics, ...S.view, frames: S.frames, live: S.live, knobs: { beat: params.beatKnob, amount: params.amountKnob, push: params.pushKnob, colour: params.colourKnob }, controls: state.ctlNow }; },
    get fallingLeavesMotion() { return S.motion; }, fallingLeavesGesture: (name, ev) => S.gesture(name, ev) }),
};
