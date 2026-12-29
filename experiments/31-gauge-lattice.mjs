// 31 · Gauge Lattice: the scene as a #85 module (init / resize / frame / press / release / dispose / reset, qa), hosted
// by scene-host.js with no page of its own: scene.html?s=31-gauge-lattice. Its adapter is the HOST export at the end.
// For Yang-Mills (docs/done/CELLULAR_VIZ_BRIEF_GAUGE_LATTICE.md), the successor of 12-mass-gap.html as a set scene. It is
// an honest analogy, not a simulation of the strong force: one scalar field on a lattice with a mass term, the gap
// as a threshold for whole lumps, and sparks that carry three colour charges by the picture's own rules (the maths
// module's header says what is real and what is borrowed).
// The look (.claude/skills/webgl-scene/SKILL.md, section 1):
//   reference  a physicist's lattice made of light: small glass beads at the points, fine glowing threads between
//              them, hanging in the dark like a net seen from slightly above, with a wave rolling through it
//   palette    calm field cyan #35d6ff on near-black blue #03070d; excited field amber #ffb14a to white-gold #fff1c9;
//              a thread's or bead's colour is its energy, cyan through to amber. Accent: pure white, only where three
//              charges meet (the sparks' red, green and blue are the theory's three colours, on the sparks only)
//   light      the beads and threads are the light: a calm thread thin and dim, a stretched one glows and thickens;
//              a faint reflection below the net, and fine dust in the air, so the dark is never empty
//   motion     within a beat: a lump of amber runs along the threads from bead to bead; across a bar: a wave front
//              rolls across the whole net and the beads ride it; across a section: the gap changes, from racing
//              ripples (the build-up) to lumps that ring in place (the drop, bar 12 of 16)
//   kick       one whole lump at a different bead each time, or (below the gap) only shimmer; quiet music makes the
//              net shimmer where it hangs; silence: the net breathes slowly and the dust drifts
// Drawing: everything is instanced quads added into one float target (threads as soft-edged quads with a pixel
// floor, never 1-px lines; beads as glass discs; sparks, flashes and dust as sprites; the net once more, faint and
// mirrored, as its reflection), then a bloom chain (4 downsamples) and the final pass (tone map, sRGB by hand, the
// background, ±0.5/255 dither). No text or formulas on screen. Maths in 31-gauge-lattice-math.mjs.
import * as M from './31-gauge-lattice-math.mjs';

const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

// the six corners of an instance's quad from a per-vertex index 0..5 (location 3, divisor 0: every instanced draw
// also has a per-vertex attribute): t along (0, 1), s across (-1, 1)
const CORNER = `
layout(location = 3) in float aCorner;
int cornerId() { return int(aCorner + 0.5); }
float cornerT(int v) { return (v == 1 || v == 2 || v == 4) ? 1.0 : 0.0; }
float cornerS(int v) { return (v == 2 || v == 4 || v == 5) ? 1.0 : -1.0; }`;
const PAL = `
uniform vec3 uPal[${M.PAL_N}];
vec3 pal(float h) { float x = clamp(h, 0.0, 1.0) * ${M.PAL_N - 1}.0; int i = int(min(floor(x), ${M.PAL_N - 2}.0)); return mix(uPal[i], uPal[i + 1], x - float(i)); }`;
// common to the three instanced programs: the matrix, the target's size, pixels per 540-line pixel, the projection's
// scale, the mirror (the reflection) and the depth fog
const VIEW_U = `
uniform mat4 uMVP;
uniform vec2 uRes;
uniform float uPx, uFocal, uMirror, uFloorY, uFogNear, uFogFar;
vec3 mirrored(vec3 p) { return uMirror > 0.5 ? vec3(p.x, 2.0 * uFloorY - p.y, p.z) : p; }
float fogOf(float w) { return mix(1.0, 0.4, smoothstep(uFogNear, uFogFar, w)); }`;

const THREAD_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aA;   // end a: x y z, heat
layout(location = 1) in vec4 aB;   // end b: x y z, heat
layout(location = 2) in vec2 aS;   // stretch 0..1, the pair's tube 0..1
${VIEW_U}
uniform float uWorldW, uMinW, uThick;
out vec2 vAcross;                  // px from the centre line (signed), the half width in px
out float vHeat, vFog, vTube;
${CORNER}
void main() {
  int v = cornerId();
  float t = cornerT(v), s = cornerS(v);
  vec4 ca = uMVP * vec4(mirrored(aA.xyz), 1.0), cb = uMVP * vec4(mirrored(aB.xyz), 1.0);
  float wa = max(ca.w, 0.05), wb = max(cb.w, 0.05);
  vec2 sa = ca.xy / wa * 0.5 * uRes, sb = cb.xy / wb * 0.5 * uRes;
  vec2 d = sb - sa; float L = length(d);
  vec2 dir = L > 1e-3 ? d / L : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float w = mix(wa, wb, t);
  float hw = 0.5 * (max(uMinW * uPx, uWorldW * uFocal * 0.5 * uRes.y / w) + uThick * uPx * aS.x);
  float ext = hw + 1.5 * uPx;   // the soft edge outside the core
  vec2 P = mix(sa, sb, t) + nrm * s * ext + dir * (2.0 * t - 1.0) * min(ext, 0.5 * L);
  gl_Position = vec4(P / (0.5 * uRes), clamp(mix(ca.z / wa, cb.z / wb, t), -1.0, 1.0), 1.0);
  vAcross = vec2(s * ext, hw);
  vHeat = mix(aA.w, aB.w, t); vTube = aS.y; vFog = fogOf(w);
}`;
const THREAD_FS = `#version 300 es
precision highp float;
in vec2 vAcross;
in float vHeat, vFog, vTube;
uniform float uPx, uCalm, uHot, uGain;
uniform vec3 uTubeCol;
${PAL}
out vec4 o;
void main() {
  float d = abs(vAcross.x), hw = vAcross.y;
  float core = 1.0 - smoothstep(max(hw - 0.75 * uPx, 0.0), hw + 0.75 * uPx, d);   // a soft edge 1.5 px wide
  float h = vHeat;
  vec3 c = pal(h) * mix(uCalm, uHot, h * h) + uTubeCol * vTube;
  o = vec4(c * core * vFog * uGain, 1.0);
}`;

const BEAD_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aP;   // x y z, heat
${VIEW_U}
uniform float uWorldD, uMinD;
out vec2 vUV;                      // 1 at the bead's rim
out float vHeat, vFog, vR;
${CORNER}
void main() {
  int v = cornerId();
  vec2 c = vec2(2.0 * cornerT(v) - 1.0, cornerS(v));
  vec4 cp = uMVP * vec4(mirrored(aP.xyz), 1.0);
  float w = max(cp.w, 0.05);
  float r = 0.5 * max(uMinD * uPx, uWorldD * uFocal * 0.5 * uRes.y / w);
  float ext = r + 1.5 * uPx;
  vec2 P = cp.xy / w * 0.5 * uRes + c * ext;
  gl_Position = vec4(P / (0.5 * uRes), clamp(cp.z / w, -1.0, 1.0), 1.0);
  vUV = c * ext / r; vR = r; vHeat = aP.w; vFog = fogOf(w);
}`;
const BEAD_FS = `#version 300 es
precision highp float;
in vec2 vUV;
in float vHeat, vFog, vR;
uniform float uPx, uCalm, uHot, uGain;
uniform vec3 uSpec;
${PAL}
out vec4 o;
void main() {
  float r = length(vUV), e = 1.5 * uPx / vR;
  float disc = 1.0 - smoothstep(1.0 - e, 1.0 + 0.5 * e, r);
  if (disc <= 0.0) discard;
  // a glass bead: a dim body, a brighter rim, a small highlight up and to the left
  float rim = smoothstep(0.45, 0.95, r);
  vec2 q = vUV - vec2(-0.32, 0.32);
  float spec = exp(-dot(q, q) * 18.0);
  float h = vHeat;
  float lum = mix(uCalm, uHot, h * h);
  vec3 c = pal(h) * lum * (0.4 + 0.8 * rim) + mix(pal(h), uSpec, 0.6) * spec * lum * 0.9;
  o = vec4(c * disc * vFog * uGain, 1.0);
}`;

const SPRITE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aP;   // x y z, world diameter
layout(location = 1) in vec4 aC;   // linear colour, light
layout(location = 2) in vec2 aK;   // kind (0 dot, 1 ring: an anti-charge, 2 flash), floor in 540-line px
${VIEW_U}
out vec2 vUV;
out vec3 vCol;
out float vKind, vE;
${CORNER}
void main() {
  int v = cornerId();
  vec2 c = vec2(2.0 * cornerT(v) - 1.0, cornerS(v));
  vec4 cp = uMVP * vec4(aP.xyz, 1.0);
  float w = max(cp.w, 0.05);
  float r = min(0.5 * max(aK.y * uPx, aP.w * uFocal * 0.5 * uRes.y / w), 24.0 * uPx);   // a mote near the lens stays small
  float ext = r + 1.0 * uPx;
  vec2 P = cp.xy / w * 0.5 * uRes + c * ext;
  gl_Position = vec4(P / (0.5 * uRes), clamp(cp.z / w, -1.0, 1.0), 1.0);
  vUV = c * ext / r; vE = uPx / r; vCol = aC.rgb * aC.a * fogOf(w) * smoothstep(1.0, 3.0, w); vKind = aK.x;   // and fades out there
}`;
const SPRITE_FS = `#version 300 es
precision highp float;
in vec2 vUV;
in vec3 vCol;
in float vKind, vE;
out vec4 o;
void main() {
  float r = length(vUV), a;
  float edge = 1.0 - smoothstep(1.0 - vE, 1.0 + vE, r);
  if (vKind < 0.5) a = edge * (0.3 + 0.7 * exp(-r * r * 5.0));                       // a spark or a mote
  else if (vKind < 1.5) a = edge * (1.0 - smoothstep(0.12, 0.12 + 2.0 * vE, abs(r - 0.72))) + 0.25 * edge * exp(-r * r * 30.0);   // a ring
  else a = edge * exp(-r * r * 4.5);                                                  // a flash: soft, small
  if (a <= 0.0) discard;
  o = vec4(vCol * a, 1.0);
}`;

// bloom: dual-Kawase style downsample (the centre and four diagonal taps, bilinear), as 28 Aurora / 30 Glyph Rain
const DOWN_FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc; uniform vec2 uDst, uSrcTexel;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uDst, h = uSrcTexel;
  vec3 c = texture(uSrc, uv).rgb * 4.0 + texture(uSrc, uv + vec2(-h.x, -h.y)).rgb + texture(uSrc, uv + vec2(h.x, -h.y)).rgb
    + texture(uSrc, uv + vec2(-h.x, h.y)).rgb + texture(uSrc, uv + vec2(h.x, h.y)).rgb;
  o = vec4(c / 8.0, 1.0);
}`;
const FINAL_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene, uB1, uB2, uB3, uB4;
uniform vec2 uRes, uT1, uT2, uT3, uT4;
uniform float uFrame, uBloom, uOpacity;
uniform vec3 uBg;
out vec4 o;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 tent(sampler2D t, vec2 uv, vec2 h) {
  return 0.25 * (texture(t, uv + vec2(-h.x, -h.y)).rgb + texture(t, uv + vec2(h.x, -h.y)).rgb + texture(t, uv + vec2(-h.x, h.y)).rgb + texture(t, uv + vec2(h.x, h.y)).rgb);
}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = texture(uScene, uv).rgb + uBloom * (0.4 * tent(uB1, uv, uT1) + 0.3 * tent(uB2, uv, uT2) + 0.2 * tent(uB3, uv, uT3) + 0.1 * tent(uB4, uv, uT4));
  c = srgb(aces(c));
  c = c + uBg * (1.0 - c);                                                         // the near-black blue under it all
  c *= uOpacity;
  c += (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0;   // ±0.5/255: no banding
  o = vec4(max(c, 0.0), 1.0);
}`;

// light levels (linear, before the tone map): a calm thread is dim, a hot one bright; beads a little brighter
const LIGHT = { THREAD_CALM: 0.06, THREAD_HOT: 1.25, BEAD_CALM: 0.2, BEAD_HOT: 2.0, MIRROR: 0.1, FLOOR_Y: -1.8, FOG_NEAR: 12, FOG_FAR: 34,
  SPARK: 1.5, NEUTRAL: 1.3, ANTI: 1.3, FLASH_MEET: 2.6, FLASH_SNAP: 1.8, DUST: 0.55, MOTE: 0.05, TUBE: 0.9, STRETCH_FULL: 0.7, SPARK_LIFT: 0.1, BLOOM: 0.4 };
const MOTES = 150, SPRITE_MAX = MOTES + M.SPARK.MAX + 2 + 16 + M.DUST.MAX;

export function createScene() {
  let gl = null, W = 0, H = 0, progs = null, T = null, floatOk = false, scale = 0.5;
  let bufs = null, vaos = null, cornerBuf = null;
  const threadData = new Float32Array(M.LINKS.n * 10), beadData = new Float32Array(M.NX * M.NY * 4), spriteData = new Float32Array(SPRITE_MAX * 10);
  const pos = new Float32Array(M.NX * M.NY * 3);
  const palette = M.heatPalette();
  const st = {
    seed: 1, world: M.worldCreate(1), onset: M.onsetCreate(), act: 0, lastT: null, prevBeats: null, shimmer: 0, view: null, maxTurn: 0,
    pending: [], triggerLog: [], triggerEnv: [0, 0], frames: 0, metrics: {}, viewOut: null, motes: [], heatMax: 0,
  };

  function compile(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); gl.deleteProgram(p); throw new Error('31 gauge lattice shader: ' + log); }
      gl.attachShader(p, s); gl.deleteShader(s);   // flagged: freed with the program
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error('31 gauge lattice link: ' + log); }
    const u = {}, nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < nu; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
    return { p, u };
  }
  function target(w, h) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    const make = fl => gl.texImage2D(gl.TEXTURE_2D, 0, fl ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, fl ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    make(floatOk);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    let ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (!ok && floatOk) { floatOk = false; gl.bindTexture(gl.TEXTURE_2D, t); make(false); ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; }   // 8 bits, dithered at the end
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, null);
    if (!ok) { gl.deleteFramebuffer(f); gl.deleteTexture(t); throw new Error(`31 gauge lattice: framebuffer ${w}x${h} incomplete`); }
    return { t, f, w, h };
  }
  function freeTargets() { if (T) for (const x of [T.scene, T.b1, T.b2, T.b3, T.b4]) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); } T = null; }
  // an instance buffer and its vertex array: layout [[location, size, offset]] in floats, stride in floats
  function instanced(bytes, layout, stride) {
    const buf = gl.createBuffer(), vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf); gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 4, 0); gl.vertexAttribDivisor(3, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.DYNAMIC_DRAW);
    for (const [loc, size, off] of layout) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride * 4, off * 4); gl.vertexAttribDivisor(loc, 1); }
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    return { buf, vao };
  }
  // the net at twice the render scale (full size at the default 0.5): the threads must stay crisp
  function resize(w, h) {
    if (!gl || !(w > 0 && h > 0)) return;
    if (T && W === w && H === h && T.scale === scale) return;
    freeTargets(); W = w; H = h;
    const gs = Math.min(1, 2 * scale), gw = Math.max(1, Math.round(w * gs)), gh = Math.max(1, Math.round(h * gs));
    const half = n => Math.max(1, n >> 1);
    const sc = target(gw, gh), b1 = target(half(gw), half(gh)), b2 = target(half(b1.w), half(b1.h)), b3 = target(half(b2.w), half(b2.h)), b4 = target(half(b3.w), half(b3.h));
    T = { scene: sc, b1, b2, b3, b4, scale };
  }
  function setRenderScale(s) { if (Number.isFinite(s)) { scale = Math.max(0.25, Math.min(1, s)); if (gl && W && H) { const w = W, h = H; W = 0; resize(w, h); } } return scale; }
  // the dust in the air: seeded motes in a box around the net, drifting slowly (never on the beat)
  function makeMotes(seed) {
    const r = M.mulberry32(M.hash3(seed, 1201, 7));
    st.motes = Array.from({ length: MOTES }, () => ({ x: (r() - 0.5) * 40, y: -2 + 7 * r(), z: (r() - 0.5) * 26, vx: (r() - 0.5) * 0.25, vy: 0.04 + 0.08 * r(), vz: (r() - 0.5) * 0.2, p: 6.283 * r(), f: 0.2 + 0.5 * r() }));
  }
  function init(g, { width, height, seed = 1, renderScale = 0.5 }) {
    gl = g; st.seed = Math.max(1, Math.round(+seed) || 1); scale = Math.max(0.25, Math.min(1, +renderScale || 0.5));
    floatOk = !!gl.getExtension('EXT_color_buffer_float');
    progs = { thread: compile(THREAD_VS, THREAD_FS), bead: compile(BEAD_VS, BEAD_FS), sprite: compile(SPRITE_VS, SPRITE_FS), down: compile(VS_FULL, DOWN_FS), final: compile(VS_FULL, FINAL_FS) };
    cornerBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 1, 2, 3, 4, 5]), gl.STATIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    bufs = {
      thread: instanced(threadData.byteLength, [[0, 4, 0], [1, 4, 4], [2, 2, 8]], 10),
      bead: instanced(beadData.byteLength, [[0, 4, 0]], 4),
      sprite: instanced(spriteData.byteLength, [[0, 4, 0], [1, 4, 4], [2, 2, 8]], 10),
    };
    vaos = { full: gl.createVertexArray() };
    st.world = M.worldCreate(st.seed); st.view = null; st.maxTurn = 0; st.heatMax = 0;
    makeMotes(st.seed);
    resize(width, height);
    reset();
  }
  function dispose() {
    if (!gl) return;
    freeTargets();
    for (const p of Object.values(progs || {})) gl.deleteProgram(p.p);
    for (const b of Object.values(bufs || {})) { gl.deleteBuffer(b.buf); gl.deleteVertexArray(b.vao); }
    if (vaos) gl.deleteVertexArray(vaos.full);
    if (cornerBuf) gl.deleteBuffer(cornerBuf);
    progs = bufs = vaos = cornerBuf = null; gl = null; W = H = 0;
  }
  // Play pressed (or a new slot): the clock starts again, so the beat's bookkeeping starts clean; the net keeps hanging
  function reset() { st.prevBeats = null; st.lastT = null; st.pending = []; st.onset = M.onsetCreate(); }

  // triggers: 1 a wave front now; 2 pull a pair (ignored while one is being pulled)
  function press(slot, holdMs = 0, now = performance.now()) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: null, quantisedTo: now, fired: null };
    st.triggerLog.push(e); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot !== 1 && slot !== 2) { e.fired = false; return false; }
    st.pending.push({ slot, e });
    return true;
  }
  function release() { return true; }

  function frame({ target = null, t, beats, bpb = 4, bpm = 120, controls: ctl = {}, now = performance.now(), kicks, beatWeight, energy }) {
    if (!gl) return;
    const fw = target ? target.width : W, fh = target ? target.height : H;
    resize(fw, fh);
    const aspect = fw / Math.max(1, fh);
    const tNow = Number.isFinite(t) ? t : now / 1000;
    const dt = st.lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, tNow - st.lastT)); st.lastT = tNow;
    const b = Number.isFinite(beats) ? beats : 0;
    const dB = st.prevBeats === null ? 0 : b - st.prevBeats;
    const jumped = st.prevBeats !== null && !(dB >= 0 && dB <= 4);   // a seek, forceDrop or Stop: no kicks or fronts from it
    const w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    const E = energy || { kick: 0, level: 0, bands: {} }, bands = E.bands || {};
    const tempo = bpm > 0 ? bpm : 120, beatS = 60 / tempo;
    st.act = M.activityStep(st.act, M.activityTarget(w, E.level), dt);
    const highs = M.clamp01(((bands.presence || 0) + (bands.air || 0)) / 2);
    const BT = M.beatTerms(ctl.beatGain);
    const Wd = st.world;

    // the gap: the knob's two ends, the section's arc between them (a function of the beat, so a still repeats)
    const gapK = M.clamp01(ctl.gap ?? 0.5), env = M.dropEnv(b, bpb);
    Wd.m = M.massOf(gapK, env);

    // the music: the clock's kicks this frame (ages in s), else the beat crossing, drop one lump each; the bar's first
    // beat a wave front; no-beat: the music's own kicks drop the lumps (their strength against the gap)
    if (!jumped) {
      if (Array.isArray(kicks)) { for (let i = 0; i < kicks.length; i++) M.hitLump(Wd, w, BT.lump); }
      else if (st.prevBeats !== null && Math.floor(b) > Math.floor(st.prevBeats)) M.hitLump(Wd, w, BT.lump);
      if (st.prevBeats !== null && Math.floor(b / bpb) > Math.floor(st.prevBeats / bpb)) M.addFront(Wd, BT.front * w);
    }
    if (M.energyOnset(st.onset, E.kick, tNow) && w < 0.98) {
      const s = (1 - w) * M.clamp01(E.kick);
      if (!M.hitLump(Wd, s, BT.lump, { fromEnergy: true })) st.shimmer = Math.max(st.shimmer, s);
    }
    // shimmer: a hit below the gap, and quiet music; it fades in half a second
    st.shimmer = Math.max(st.shimmer * Math.exp(-dt / M.SHIMMER.DECAY_S), M.SHIMMER.LEVEL_K * M.clamp01(E.level) * (1 - w));
    for (const { slot, e } of st.pending.splice(0)) {
      const ok = slot === 1 ? M.addFront(Wd, Math.max(BT.front, M.BEAT.FRONT)) : M.pullPair(Wd);
      e.fired = ok; e.firedAt = now;
    }
    st.prevBeats = b;

    // the field and everything on it, in fixed steps
    const colourK = M.clamp01(ctl.colour ?? 0.5);
    M.worldAdvance(Wd, dt, { charged: M.chargedFor(colourK) });

    // the view: the knob's angle with the slow drift, its turning capped
    const vt = M.viewTarget(ctl.view ?? 0.5, tNow, st.seed);
    const first = st.view === null;
    st.view = M.viewStep(st.view, vt, dt);
    if (!first) st.maxTurn = Math.max(st.maxTurn, st.view.rate);
    const cam = M.camera(st.view, aspect);

    // ======================= the instances
    const n = M.NX * M.NY, simT = Wd.simT;
    let heatMax = 0;
    for (let k = 0; k < n; k++) {
      const [x, z] = M.beadXZ(k), y = M.beadY(Wd, k, tNow, st.shimmer), h = M.heatOf(Wd.e[k]);
      pos[3 * k] = x; pos[3 * k + 1] = y; pos[3 * k + 2] = z;
      beadData[4 * k] = x; beadData[4 * k + 1] = y; beadData[4 * k + 2] = z; beadData[4 * k + 3] = h;
      heatMax = Math.max(heatMax, h);
    }
    st.heatMax = heatMax;
    const P = Wd.pair, pe = P ? M.pairEnds(P) : null;
    for (let l = 0; l < M.LINKS.n; l++) {
      const a = M.LINKS.a[l], c = M.LINKS.b[l], o = 10 * l;
      threadData[o] = pos[3 * a]; threadData[o + 1] = pos[3 * a + 1]; threadData[o + 2] = pos[3 * a + 2]; threadData[o + 3] = beadData[4 * a + 3];
      threadData[o + 4] = pos[3 * c]; threadData[o + 5] = pos[3 * c + 1]; threadData[o + 6] = pos[3 * c + 2]; threadData[o + 7] = beadData[4 * c + 3];
      threadData[o + 8] = M.clamp01(Math.abs(Wd.F.phi[a] - Wd.F.phi[c]) / LIGHT.STRETCH_FULL);
      let tube = 0;
      if (pe && c === a + 1 && Math.floor(a / M.NX) === P.j) { const i = a % M.NX; if (i >= Math.floor(pe.left) && i + 1 <= Math.ceil(pe.right)) tube = pe.tube; }
      threadData[o + 9] = tube;
    }
    // sprites: the motes, the dust, the sparks, the pair's two ends, the flashes
    let ns = 0;
    const put = (x, y, z, d, col, light, kind, minPx) => {
      if (ns >= SPRITE_MAX) return;
      const o = 10 * ns++;
      spriteData[o] = x; spriteData[o + 1] = y; spriteData[o + 2] = z; spriteData[o + 3] = d;
      spriteData[o + 4] = col[0]; spriteData[o + 5] = col[1]; spriteData[o + 6] = col[2]; spriteData[o + 7] = light;
      spriteData[o + 8] = kind; spriteData[o + 9] = minPx;
    };
    const wrap = (v, lo, span) => lo + ((((v - lo) % span) + span) % span);
    for (const m of st.motes) {
      put(wrap(m.x + m.vx * tNow, -20, 40), wrap(m.y + m.vy * tNow, -2, 7), wrap(m.z + m.vz * tNow, -13, 26), M.SIZE.DUST_D, M.WHITE_GOLD_LINEAR,
        LIGHT.MOTE * (0.6 + 0.4 * Math.sin(m.f * tNow + m.p)), 0, M.SIZE.DUST_MIN_PX);
    }
    for (const d of Wd.dust) { const age = (simT - d.t0) / d.life; put(d.x, d.y, d.z, M.SIZE.DUST_D, M.HOT_LINEAR, LIGHT.DUST * d.heat * (1 - age) * Math.min(1, 6 * age + 0.2), 0, M.SIZE.DUST_MIN_PX); }
    const glint = M.glintOf(highs) * st.act, sat = 0.4 + 0.6 * colourK;
    const at = (k, k2, u) => { const q = Math.max(0, u); return [pos[3 * k] + (pos[3 * k2] - pos[3 * k]) * q, pos[3 * k + 1] + (pos[3 * k2 + 1] - pos[3 * k + 1]) * q + LIGHT.SPARK_LIFT, pos[3 * k + 2] + (pos[3 * k2 + 2] - pos[3 * k + 2]) * q]; };
    const chargeCol = c => { const q = M.CHARGE_LINEAR[c % 3], wg = M.WHITE_GOLD_LINEAR; return [wg[0] + (q[0] - wg[0]) * sat, wg[1] + (q[1] - wg[1]) * sat, wg[2] + (q[2] - wg[2]) * sat]; };
    for (const sp of Wd.sparks) {
      const [x, y, z] = at(sp.a, sp.b, sp.u), fade = Math.min(1, (sp.life - sp.age) / M.SPARK.FADE, 3 * sp.age / M.SPARK.FADE + 0.3);
      if (sp.charge === M.CHARGE.NEUTRAL) put(x, y, z, M.SIZE.SPARK_D, M.WHITE_GOLD_LINEAR, LIGHT.NEUTRAL * fade * (1 + glint), 0, M.SIZE.SPARK_MIN_PX);
      else if (sp.charge >= M.CHARGE.ANTI) put(x, y, z, M.SIZE.SPARK_D * 1.3, chargeCol(sp.charge - M.CHARGE.ANTI), LIGHT.ANTI * fade * (1 + glint), 1, M.SIZE.SPARK_MIN_PX + 2);
      else put(x, y, z, M.SIZE.SPARK_D, chargeCol(sp.charge), LIGHT.SPARK * fade * (1 + glint), 0, M.SIZE.SPARK_MIN_PX);
    }
    if (pe) {
      const row = P.j * M.NX, endAt = x => { const i = Math.max(0, Math.min(M.NX - 2, Math.floor(x))); return at(row + i, row + i + 1, x - i); };
      const L = endAt(pe.left), R = endAt(pe.right);
      put(L[0], L[1], L[2], M.SIZE.SPARK_D * 1.2, chargeCol(P.charge), LIGHT.SPARK, 0, M.SIZE.SPARK_MIN_PX + 1);
      put(R[0], R[1], R[2], M.SIZE.SPARK_D * 1.3, chargeCol(P.charge), LIGHT.ANTI, 1, M.SIZE.SPARK_MIN_PX + 2);
    }
    for (const f of Wd.flashes) {
      const age = (simT - f.t0) / M.FLASH.LIFE, e = (1 - age) * (1 - age), meet = f.kind === 'meet';
      put(pos[3 * f.k], pos[3 * f.k + 1] + LIGHT.SPARK_LIFT, pos[3 * f.k + 2], meet ? 1.4 : 1.1, meet ? M.ACCENT_LINEAR : M.WHITE_GOLD_LINEAR, (meet ? LIGHT.FLASH_MEET : LIGHT.FLASH_SNAP) * e, 2, 10);
    }

    // ======================= draw
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f); gl.viewport(0, 0, T.scene.w, T.scene.h);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    const px = T.scene.h / 540, gain = ctl.intensity ?? 1;
    const viewU = (u, mirror) => {
      gl.uniformMatrix4fv(u.uMVP, false, cam.mvp); gl.uniform2f(u.uRes, T.scene.w, T.scene.h); gl.uniform1f(u.uPx, px); gl.uniform1f(u.uFocal, cam.focal);
      gl.uniform1f(u.uMirror, mirror ? 1 : 0); gl.uniform1f(u.uFloorY, LIGHT.FLOOR_Y); gl.uniform1f(u.uFogNear, LIGHT.FOG_NEAR); gl.uniform1f(u.uFogFar, LIGHT.FOG_FAR);
    };
    const upload = (bf, data, count) => { gl.bindBuffer(gl.ARRAY_BUFFER, bf.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, count); gl.bindBuffer(gl.ARRAY_BUFFER, null); };
    upload(bufs.thread, threadData, threadData.length); upload(bufs.bead, beadData, beadData.length); upload(bufs.sprite, spriteData, ns * 10);
    // the reflection first (faint, mirrored below the net), then the net, then the sprites
    for (const mirror of [true, false]) {
      const g = gain * (mirror ? LIGHT.MIRROR : 1);
      const tp = progs.thread, tu = tp.u; gl.useProgram(tp.p); viewU(tu, mirror);
      gl.uniform1f(tu.uWorldW, M.SIZE.THREAD_W); gl.uniform1f(tu.uMinW, M.SIZE.THREAD_MIN_PX); gl.uniform1f(tu.uThick, M.SIZE.THICK_PX);
      gl.uniform1f(tu.uCalm, LIGHT.THREAD_CALM); gl.uniform1f(tu.uHot, LIGHT.THREAD_HOT); gl.uniform1f(tu.uGain, g);
      gl.uniform3fv(tu.uPal, palette); gl.uniform3f(tu.uTubeCol, ...M.WHITE_GOLD_LINEAR.map(v => v * LIGHT.TUBE));
      gl.bindVertexArray(bufs.thread.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, M.LINKS.n);
      const bp = progs.bead, bu = bp.u; gl.useProgram(bp.p); viewU(bu, mirror);
      gl.uniform1f(bu.uWorldD, M.SIZE.BEAD_D); gl.uniform1f(bu.uMinD, M.SIZE.BEAD_MIN_PX);
      gl.uniform1f(bu.uCalm, LIGHT.BEAD_CALM); gl.uniform1f(bu.uHot, LIGHT.BEAD_HOT); gl.uniform1f(bu.uGain, g);
      gl.uniform3fv(bu.uPal, palette); gl.uniform3fv(bu.uSpec, M.WHITE_GOLD_LINEAR);
      gl.bindVertexArray(bufs.bead.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
    }
    if (ns > 0) {
      const sp = progs.sprite; gl.useProgram(sp.p); viewU(sp.u, false);
      gl.bindVertexArray(bufs.sprite.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, ns);
    }
    gl.disable(gl.BLEND);
    gl.bindVertexArray(vaos.full);
    // bloom chain
    const dp = progs.down; gl.useProgram(dp.p); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(dp.u.uSrc, 0);
    for (const [src, dst] of [[T.scene, T.b1], [T.b1, T.b2], [T.b2, T.b3], [T.b3, T.b4]]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, dst.w, dst.h);
      gl.bindTexture(gl.TEXTURE_2D, src.t);
      gl.uniform2f(dp.u.uDst, dst.w, dst.h); gl.uniform2f(dp.u.uSrcTexel, 1 / src.w, 1 / src.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // the final pass: tone map, sRGB, the background, dither
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null); gl.viewport(0, 0, fw, fh);
    const fp = progs.final, fu = fp.u; gl.useProgram(fp.p);
    [[T.scene, 'uScene'], [T.b1, 'uB1'], [T.b2, 'uB2'], [T.b3, 'uB3'], [T.b4, 'uB4']].forEach(([x, name], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x.t); gl.uniform1i(fu[name], i); });
    gl.uniform2f(fu.uRes, fw, fh);
    for (const [k, x] of [['uT1', T.b1], ['uT2', T.b2], ['uT3', T.b3], ['uT4', T.b4]]) gl.uniform2f(fu[k], 1 / x.w, 1 / x.h);
    gl.uniform1f(fu.uFrame, st.frames % 1024); gl.uniform1f(fu.uBloom, LIGHT.BLOOM); gl.uniform1f(fu.uOpacity, ctl.opacity ?? 1); gl.uniform3fv(fu.uBg, M.BG_SRGB);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // leave the GL state as found (#85 GL rules)
    for (let i = 4; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.bindVertexArray(null); gl.useProgram(null);
    st.frames++;

    // the sizes on screen, in 540-line pixels: the smallest bead and thread drawn (the floors hold them at 6 and 2)
    let beadMin = Infinity, beadRaw = Infinity, threadMin = Infinity;
    for (let k = 0; k < n; k++) {
      const p = M.project(cam.mvp, [pos[3 * k], pos[3 * k + 1], pos[3 * k + 2]]);
      beadMin = Math.min(beadMin, M.beadPx(p.w, cam.focal, 540)); beadRaw = Math.min(beadRaw, M.pxAt(M.SIZE.BEAD_D, p.w, cam.focal, 540));
      threadMin = Math.min(threadMin, M.threadPx(p.w, cam.focal, 540));
    }
    const chargedN = Wd.sparks.filter(s => s.charge <= M.CHARGE.B).length, neutralN = Wd.sparks.filter(s => s.charge === M.CHARGE.NEUTRAL).length;
    st.viewOut = { elev: st.view.elev, yaw: st.view.yaw, eye: cam.eye, aim: cam.aim, section: Math.floor(b / bpb / M.GAP.SECTION_BARS), bars: b / bpb,
      grid: [M.NX, M.NY], links: M.LINKS.n, floatTargets: floatOk, render: [T.scene.w, T.scene.h], canvas: [fw, fh] };
    st.metrics = { act: st.act, w, mass: Wd.m, gapK, drop: env, threshold: M.hitThreshold(Wd.m), lumps: Wd.lumps, lumpsFromEnergy: Wd.lumpsFromEnergy, belowGap: Wd.belowGap,
      shimmer: st.shimmer, fronts: Wd.fronts, energy: M.totalEnergy(Wd), heatMax, sparks: Wd.sparks.length, charged: chargedN, chargedWant: M.chargedFor(colourK),
      neutral: neutralN, meets: Wd.meets, pairs: Wd.pairs, snaps: Wd.snaps, pulling: P ? 1 : 0, dust: Wd.dust.length, dustShed: Wd.dustShed, flashes: Wd.flashes.length,
      elev: st.view.elev, yaw: st.view.yaw, turn: st.view.rate, maxTurn: st.maxTurn, beadPx: beadMin, beadPxRaw: beadRaw, threadPx: threadMin, glint, colour: colourK,
      beat: { g: BT.g, lump: BT.lump, front: BT.front } };
    st.triggerEnv[0] = 0; st.triggerEnv[1] = P ? M.pairEnds(P).tube : 0;
  }

  return {
    id: '31-gauge-lattice', title: '31 · Gauge Lattice',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger(name) { const i = ['front', 'pair'].indexOf(name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return st.viewOut; }, get metrics() { return st.metrics; }, get triggerLog() { return st.triggerLog; }, get triggerEnv() { return st.triggerEnv; },
      get world() { return st.world; }, get frames() { return st.frames; }, get renderScale() { return scale; } },
  };
}

// the #85 manifest: macros, triggers, detail inputs (the host reads the same lists)
export const MACROS = [
  { slot: 'macro1', name: 'gap', label: 'gap', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'view', label: 'view', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'colour', label: 'colour', default: 0.5, quantise: 'none' },
  { slot: 'macro4', name: 'intensity', label: 'intensity', default: 0.75, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'front', label: 'wave front now', key: 'Z', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 2000 },
  { slot: 'trigger2', name: 'pair', label: 'pull a pair', key: 'X', mode: 'tap', timing: 'now', repeats: 'ignore', attackMs: 0, decayMs: 2000 },
];
// controls, stage 1 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md; host/map.js reads it): what this scene can be told, as data.
// Beat first, then MACROS as ranges and TRIGGERS as actions, under their names. The order is the scene's own
// layout: knob1-4 take the first four ranges unless the set's map says otherwise.
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  { name: 'gap', label: 'gap', kind: 'range', default: 0.5 },
  { name: 'view', label: 'view', kind: 'range', default: 0.5 },
  { name: 'colour', label: 'colour', kind: 'range', default: 0.5 },
  { name: 'intensity', label: 'intensity', kind: 'range', default: 0.75 },
  { name: 'front', label: 'wave front now', kind: 'action' },
  { name: 'pair', label: 'pull a pair', kind: 'action' },
];
export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.5, min: 0.25, max: 1 },
];
// macro 4 → the net's light (0.6 … 1.4 ×)
export const intensityOf = m => 0.6 + 0.8 * M.clamp01(m);
const scene = createScene();
export default {
  ...scene,
  inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL],
  pin: ['seed'], outputs: [],
  macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 1 },
};

// the scene host's adapter (experiments/host/adapters.js has the shape): this scene brings its own, so it ships as
// new files only. Knobs: beat on 1 (the host's), gap 2, view 3, colour 4; the drop is bar 12 of the 16-bar section
const knobsOf = (params, names) => Object.fromEntries([['beat', params.beatKnob], ...names.map(n => [n, params[n + 'Knob']])]);
export const HOST = {
  title: '31 · Gauge Lattice', hudName: '31 gauge lattice', surface: 'lattice',
  theme: { text: '#e8f6fb', h3: '#35d6ff', label: '#c2d6de', border: '#1c3440', button: '#060d14', on: '#3a2a10', onBorder: '#ffb14a', link: '#ffb14a' },
  drop: [16, 12], lanes: ['kick'], knobs: { gap: 2, view: 3, colour: 4 }, macroAliases: ['gap', 'view', 'colour'], detail: [],
  hud: (m, v) => `${m.drop > 0.5 ? ' · drop' : ''} · gap ${m.mass.toFixed(2)} · ${m.lumps} lumps · ${m.fronts} fronts · ${m.charged} charges · ${m.meets} meets · view ${v.elev.toFixed(0)}° · beat ${m.w.toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get lattice() {
      const m = S.metrics || {};
      return { act: m.act, w: m.w, mass: m.mass, gapK: m.gapK, drop: m.drop, threshold: m.threshold, lumps: m.lumps, lumpsFromEnergy: m.lumpsFromEnergy, belowGap: m.belowGap,
        shimmer: m.shimmer, fronts: m.fronts, heatMax: m.heatMax, sparks: m.sparks, charged: m.charged, chargedWant: m.chargedWant, neutral: m.neutral, meets: m.meets,
        pairs: m.pairs, snaps: m.snaps, dust: m.dust, dustShed: m.dustShed, elev: m.elev, yaw: m.yaw, maxTurn: m.maxTurn, beadPx: m.beadPx, beadPxRaw: m.beadPxRaw,
        threadPx: m.threadPx, colour: m.colour, knobs: knobsOf(params, ['gap', 'view', 'colour']), controls: state.ctlNow };
    },
    comfort: { ...M.COMFORT },
  }),
};
