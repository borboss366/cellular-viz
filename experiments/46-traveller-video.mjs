// 46 · Traveller Video: the look of 15-traveller.html rebuilt on the scene host, through 1970s and 80s analog video
// effects. A #85 module (init / resize / frame / press / release / dispose / reset, qa), hosted by scene-host.js:
// scene.html?s=46-traveller-video. Its adapter is the HOST export at the end. three.js r187 (npm three@0.187.0),
// vendored flat in experiments/vendor/ (see 42-cake-three.mjs); no add-ons.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1; plan OKed by the user 24 Dec):
//   reference  a neon transit map drawn by a 1980s music video's video synthesizer: one glowing route through every
//              city, shot again through three analog tricks of the time: camera-into-monitor feedback, a 1970s scan
//              processor's raster lines lifted by the picture's brightness, long-exposure light trails
//   palette    true black #000000; the route flows cyan #20e0ff -> violet #8a4dff -> magenta #ff2bd6 in tour order;
//              accent amber-cream #ffd080 on the city just lit and the traveller's hot core
//   light      all emitted, no lamps: brightest the traveller and the city it just passed, then the thick line cores,
//              their glow, the graph's other edges (narrower, 0.3 of the route's gain and no kick, the route's hues), the gaps true black
//   motion     within a beat: the kick pulses the line and the cities; a route swap (one 2-opt move) draws its new
//              edges in over a quarter beat. Across a bar: the traveller's lap, lighting each city; the camera drifts.
//              Across a 16-bar section: a new map at bar 0 untangling on the beat, then streaks -> scan lines ->
//              feedback, and the drop's cut to a tangled route that comes undone within a bar
//   kick       widens and brightens the line, swells the cities; in feedback it pushes the tunnel's turn and zoom (a
//              velocity, never brightness). No beat: streaks lead, the music's own kicks pulse, no cut, the
//              traveller still runs on the clock
// Drawing: the route, the graph, the old map's fade, the cities and the traveller are three.js meshes (ribbons and glow
// quads sized in pixels of the target, additive, no depth) under a drifting perspective camera, rendered linear into a
// half-float target at the render scale. Passes at the render scale: a small bloom (quarter size, a 9-tap blur each
// way: finite, so the gaps stay black), the trails (the cities alone, zoomed toward the camera and fading), the
// feedback (the last frame smaller, turned, hue-shifted, bounded by a max with the route), both stepped on the clock's
// time (46-traveller-video-math.mjs, stepsDue); the composite with the scan lines; a final pass to the canvas.
// Colour: linear sRGB inside; the final pass does the colour bleed, an ACES fit (exposure 0.9), the sRGB encoding by
// hand and the ±0.5/255 dither. Every ShaderMaterial has toneMapped false: three tone-maps and encodes nothing. The
// canvas is opaque (the host's context: alpha false).
import {
  WebGLRenderer, WebGLRenderTarget, Scene, PerspectiveCamera, OrthographicCamera, Mesh, BufferGeometry, BufferAttribute,
  PlaneGeometry, ShaderMaterial, DoubleSide, HalfFloatType, UnsignedByteType, AdditiveBlending, NoBlending, LinearFilter, RGBAFormat, REVISION,
} from './vendor/three.module.js';
import * as M from './46-traveller-video-math.mjs';

export { M };
export const THREE_REVISION = '187';
const MAXC = 200, MAXGRAPH = MAXC * M.GRAPH_K;
// sizes in pixels of a 540-line target (half scale at 1080p), scaled to the target's height
export const SIZE = { LINE: 7, GRAPH: 4.5, CITY: 16, CITY_KICK: 5, CITY_LIT: 8, TRAVELLER: 20, SCAN_SP: 6 };
export const GAIN = { GRAPH: 0.3, BLOOM: 0.35, SEG: 2.2 };
export const QA_FX = ['auto', 'none', 'streaks', 'scan', 'feedback'];

// ---------------------------------------------------------------- shaders
const HSV = `vec3 hsv(float h, float s, float v) { vec3 k = clamp(abs(fract(h + vec3(0.0, 2.0, 1.0) / 3.0) * 6.0 - 3.0) - 1.0, 0.0, 1.0); return v * mix(vec3(1.0), k, s); }`;
// a ribbon: each edge a quad, its two ends projected and widened across in pixels of the target
const RIBBON_VS = `attribute vec3 aA; attribute vec3 aB; attribute vec4 aS; attribute float aF;   // along, side, hue, grow; fade
uniform vec2 uRes; uniform float uWidth, uKick;
varying float vSide, vHue, vFade;
void main() {
  vec4 a = projectionMatrix * modelViewMatrix * vec4(aA, 1.0), b = projectionMatrix * modelViewMatrix * vec4(mix(aA, aB, aS.w), 1.0);
  vec2 sa = a.xy / a.w * uRes, sb = b.xy / b.w * uRes, d = sb - sa;
  d = length(d) > 1e-4 ? normalize(d) : vec2(1.0, 0.0);
  vec2 n = vec2(-d.y, d.x);
  float wpx = uWidth * (1.0 + 0.7 * uKick);
  vec4 p = mix(a, b, aS.x);
  p.xy += (n * aS.y * wpx + d * (aS.x * 2.0 - 1.0) * wpx * 0.5) / uRes * p.w;
  vSide = aS.y; vHue = aS.z; vFade = aF;
  gl_Position = p;
}`;
const RIBBON_FS = `uniform float uKick, uGain; varying float vSide, vHue, vFade;
${HSV}
void main() {
  float x = abs(vSide), core = exp(-x * x * 14.0), glow = exp(-x * x * 4.0);
  gl_FragColor = vec4(hsv(vHue, 0.9, 1.0) * (0.9 * core * (1.0 + 0.8 * uKick) + 0.22 * glow) * uGain * vFade, 1.0);
}`;
// a glow disc: the cities and the traveller
const DISC_VS = `attribute vec3 aC; attribute vec4 aD; attribute vec2 aE;   // corner x, corner y, half-size px, hue; brightness, amber (lit)
uniform vec2 uRes;
varying vec2 vQ; varying vec3 vCol; varying float vWhite;
${HSV}
void main() {
  vec4 p = projectionMatrix * modelViewMatrix * vec4(aC, 1.0);
  p.xy += aD.xy * aD.z * 2.0 / uRes * p.w;   // aD.z: the half-size in pixels (clip space spans 2 across uRes)
  // lit: the colour mixed toward amber-cream #ffd080 (mixed, not a hue walk: no green on the way back)
  vQ = aD.xy; vCol = mix(hsv(aD.w, 0.85, 1.0), vec3(1.0, 0.64, 0.22), aE.y) * aE.x; vWhite = 0.35 * aE.y;
  gl_Position = p;
}`;
const DISC_FS = `varying vec2 vQ; varying vec3 vCol; varying float vWhite;
void main() {
  float r = length(vQ); if (r > 1.0) discard;
  float core = smoothstep(0.42, 0.3, r), glow = exp(-r * r * 7.0);
  gl_FragColor = vec4(vCol * (1.4 * core + 0.5 * glow) + vec3(vWhite) * core, 1.0);
}`;
const QUAD_VS = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// the bloom: a 4x4 box down to a quarter (four bilinear taps), then a 9-tap Gaussian each way (finite reach)
const DOWN_FS = `uniform sampler2D tS; uniform vec2 uPx; varying vec2 vUv;
void main() { vec2 o = uPx; gl_FragColor = vec4(0.25 * (texture2D(tS, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tS, vUv + vec2(o.x, -o.y)).rgb + texture2D(tS, vUv + vec2(-o.x, o.y)).rgb + texture2D(tS, vUv + o).rgb), 1.0); }`;
const BLUR_FS = `uniform sampler2D tS; uniform vec2 uDir; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tS, vUv).rgb * 0.2270;
  c += (texture2D(tS, vUv + uDir).rgb + texture2D(tS, vUv - uDir).rgb) * 0.1945;
  c += (texture2D(tS, vUv + 2.0 * uDir).rgb + texture2D(tS, vUv - 2.0 * uDir).rgb) * 0.1216;
  c += (texture2D(tS, vUv + 3.0 * uDir).rgb + texture2D(tS, vUv - 3.0 * uDir).rgb) * 0.0541;
  c += (texture2D(tS, vUv + 4.0 * uDir).rgb + texture2D(tS, vUv - 4.0 * uDir).rgb) * 0.0162;
  gl_FragColor = vec4(c, 1.0);
}`;
// the trails: the history zooms toward the camera and fades; the cities on top by max, so it never passes them
const STREAK_FS = `uniform sampler2D tS, tH; uniform float uG, uZ; varying vec2 vUv;
void main() { gl_FragColor = vec4(max(texture2D(tS, vUv).rgb, uG * texture2D(tH, 0.5 + (vUv - 0.5) * uZ).rgb), 1.0); }`;
// the feedback: the last frame smaller (uZ < 1), turned (uA) and hue-shifted (uH), times uG < 1; a max with the route,
// so it is never brighter than the route, and the route is drawn new each frame, so it never fades to nothing
const FEED_FS = `uniform sampler2D tS, tF; uniform float uG, uZ, uA, uH; varying vec2 vUv;
vec3 hueTurn(vec3 c, float a) {   // a turn about the grey axis (Rodrigues): keeps the grey part and the length
  const vec3 k = vec3(0.57735); float cs = cos(a), sn = sin(a);
  return c * cs + cross(k, c) * sn + k * dot(k, c) * (1.0 - cs);
}
void main() {
  vec2 d = vUv - 0.5; d.x *= 16.0 / 9.0;
  float cs = cos(uA), sn = sin(uA);
  d = mat2(cs, -sn, sn, cs) * d / uZ; d.x *= 9.0 / 16.0;
  vec2 q = 0.5 + d;
  vec3 prev = all(greaterThan(q, vec2(0.0))) && all(lessThan(q, vec2(1.0))) ? texture2D(tF, q).rgb : vec3(0.0);
  gl_FragColor = vec4(max(texture2D(tS, vUv).rgb, clamp(uG * hueTurn(prev, uH), 0.0, 4.0)), 1.0);
}`;
// the composite at the render scale: the route and its bloom, the leading effects mixed in, the bent scan lines
// (true black between them: a line glows only as bright as the picture under it)
const COMP_FS = `uniform sampler2D tS, tB, tH, tF; uniform vec3 uW; uniform vec2 uRes; uniform float uBend, uTime, uBloom, uSp; varying vec2 vUv;
vec3 pic(vec2 uv) {
  vec3 s = texture2D(tS, uv).rgb, c = s;
  if (uW.x > 0.0) c = mix(c, max(s, texture2D(tH, uv).rgb), uW.x);
  if (uW.z > 0.0) c = mix(c, max(s, texture2D(tF, uv).rgb), uW.z);
  return c + uBloom * texture2D(tB, uv).rgb;
}
void main() {
  vec3 c = pic(vUv);
  if (uW.y > 0.0) {
    float py = vUv.y * uRes.y, lift = 3.0 * uSp * uBend, wave = uSp * uBend;
    // l reaches 1.5, so a line can lift by 1.5 x lift: start low enough to find it (at bend 1, the top, 9 + 2 + 2 lines)
    float k0 = floor((py - 1.5 * lift - wave) / uSp), best = 0.0; vec3 lc = vec3(0.0);
    for (int i = 0; i < 16; i++) {
      float k = k0 + float(i), yk = k * uSp;
      if (yk > py + wave + uSp) break;
      vec3 sc = pic(vec2(vUv.x, (yk + 0.5) / uRes.y));
      float l = min(1.5, dot(sc, vec3(0.2126, 0.7152, 0.0722)));
      // the wave's length in picture heights (2.97 a height: 0.011 a pixel at the 270-line stills), the same at any size
      float y = yk + lift * l + wave * sin(vUv.x * uRes.x / uRes.y * 2.97 + uTime * 0.9 + k * 0.21);
      float dd = (py - y) / (0.22 * uSp), a = exp(-dd * dd);
      if (a * l > best) { best = a * l; lc = sc * 1.8 * a; }
    }
    c = mix(c, lc, uW.y);
  }
  gl_FragColor = vec4(c, 1.0);
}`;
const FINAL_FS = `uniform sampler2D tC; uniform vec2 uPx; uniform float uFrame, uBleed; varying vec2 vUv;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 o = vec2(uPx.x * uBleed, 0.0);   // the colour bleed: red a little right, blue a little left; it shows on edges only
  vec3 c = vec3(texture2D(tC, vUv + o).r, texture2D(tC, vUv).g, texture2D(tC, vUv - o).b);
  c = srgb(aces(c * 0.9));
  gl_FragColor = vec4(max(c + (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0, 0.0), 1.0);
}`;
// QA: a target's colour / 4 into 8 bits (the feedback is clamped at 4), for __qa.traveller.probe()
const PROBE_FS = `uniform sampler2D tS; varying vec2 vUv; void main() { gl_FragColor = vec4(clamp(texture2D(tS, vUv).rgb / 4.0, 0.0, 1.0), 1.0); }`;

// Every GL object three makes on the host's context, so dispose can free them all: renderer.dispose() leaves some
// (copied from 42-cake-three.mjs, not imported: a scene's pull request holds only its own files)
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

// count quads, each two triangles; the attributes filled per frame
function quads(count, attrs) {
  const g = new BufferGeometry(), idx = new Uint16Array(count * 6);
  for (let e = 0; e < count; e++) { const v = 4 * e; idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], 6 * e); }
  g.setIndex(new BufferAttribute(idx, 1));
  for (const [n, k] of [['position', 3], ...attrs]) g.setAttribute(n, new BufferAttribute(new Float32Array(count * 4 * k), k));
  g.setDrawRange(0, 0);
  return g;
}
const RIBBON_ATTRS = [['aA', 3], ['aB', 3], ['aS', 4], ['aF', 1]], DISC_ATTRS = [['aC', 3], ['aD', 4], ['aE', 2]];
const ekey = (a, b) => Math.min(a, b) * 1000 + Math.max(a, b);
const CORNER = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
// edges [[p, q, hue, grow, fade = 1]] (p, q world points) into a ribbon geometry
function fillRibbon(g, edges) {
  const A = g.attributes, aA = A.aA.array, aB = A.aB.array, aS = A.aS.array, aF = A.aF.array, pos = A.position.array;
  edges.forEach(([p, q, hue, grow, fade = 1], e) => {
    for (let c = 0; c < 4; c++) { const v = 4 * e + c; aA.set(p, 3 * v); aB.set(q, 3 * v); pos.set(p, 3 * v); aS[4 * v] = c >> 1; aS[4 * v + 1] = c & 1 ? 1 : -1; aS[4 * v + 2] = hue; aS[4 * v + 3] = grow; aF[v] = fade; }
  });
  g.setDrawRange(0, 6 * edges.length);
  for (const k of ['aA', 'aB', 'aS', 'aF', 'position']) A[k].needsUpdate = true;
}

export function createScene() {
  let gl = null, R3 = null, W = 0, H_ = 0, scale = 0.5, built = null, frames = 0, failed = null, tracked = null, leftAtDispose = 0;
  let tg = null, floatOk = false, qaFx = 'auto', last = null, travAt = null, travPrev = null;
  const step = M.createStepper(1);
  const qa = { view: null, metrics: {}, triggerLog: [], clears: 0, stepsT: 0, stepsF: 0 };

  function build() {
    const scene = new Scene(), camera = new PerspectiveCamera(40, 16 / 9, 0.1, 30);
    const ribbonMat = gain => new ShaderMaterial({ vertexShader: RIBBON_VS, fragmentShader: RIBBON_FS, side: DoubleSide,   // unlit: a quad's winding follows its edge on screen
      blending: AdditiveBlending, depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
      uniforms: { uRes: { value: [480, 270] }, uWidth: { value: 7 }, uKick: { value: 0 }, uGain: { value: gain } } });
    const graphG = quads(MAXGRAPH, RIBBON_ATTRS), fadeG = quads(MAXC, RIBBON_ATTRS), routeG = quads(MAXC, RIBBON_ATTRS), discG = quads(MAXC + 1, DISC_ATTRS), segG = quads(1, RIBBON_ATTRS);
    const graphM = ribbonMat(GAIN.GRAPH), fadeM = ribbonMat(0), routeM = ribbonMat(1), segM = ribbonMat(GAIN.SEG);
    const discM = new ShaderMaterial({ vertexShader: DISC_VS, fragmentShader: DISC_FS, blending: AdditiveBlending, depthTest: false, depthWrite: false, transparent: true, toneMapped: false,
      uniforms: { uRes: { value: [480, 270] } } });
    const graph = new Mesh(graphG, graphM), fade = new Mesh(fadeG, fadeM), route = new Mesh(routeG, routeM), discs = new Mesh(discG, discM), seg = new Mesh(segG, segM);
    seg.visible = false;   // the traveller's path since the last trail step: drawn into the trails' source only (a continuous long exposure)
    for (const [m, o] of [[graph, 0], [fade, 1], [route, 2], [discs, 3], [seg, 4]]) { m.frustumCulled = false; m.renderOrder = o; scene.add(m); }
    const pass = (fs, uniforms) => new ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: fs, depthTest: false, depthWrite: false, blending: NoBlending, toneMapped: false, uniforms });
    const tex = () => ({ value: null });
    const down = pass(DOWN_FS, { tS: tex(), uPx: { value: [0, 0] } }), blur = pass(BLUR_FS, { tS: tex(), uDir: { value: [0, 0] } });
    const streak = pass(STREAK_FS, { tS: tex(), tH: tex(), uG: { value: 0 }, uZ: { value: 1 } });
    const feed = pass(FEED_FS, { tS: tex(), tF: tex(), uG: { value: 0 }, uZ: { value: 1 }, uA: { value: 0 }, uH: { value: 0 } });
    const comp = pass(COMP_FS, { tS: tex(), tB: tex(), tH: tex(), tF: tex(), uW: { value: [1, 0, 0] }, uRes: { value: [480, 270] }, uBend: { value: 1 }, uTime: { value: 0 }, uBloom: { value: GAIN.BLOOM }, uSp: { value: SIZE.SCAN_SP } });
    const fin = pass(FINAL_FS, { tC: tex(), uPx: { value: [0, 0] }, uFrame: { value: 0 }, uBleed: { value: 1.2 } });
    const probe = pass(PROBE_FS, { tS: tex() });
    const quadScene = new Scene(), quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1), quadGeo = new PlaneGeometry(2, 2), quad = new Mesh(quadGeo, fin);
    quad.frustumCulled = false; quadScene.add(quad);
    return { scene, camera, graph, fade, route, discs, seg, segG, segM, graphG, fadeG, routeG, discG, graphM, fadeM, routeM, discM, down, blur, streak, feed, comp, fin, probe,
      quadScene, quadCam, quadGeo, quad, geos: [graphG, fadeG, routeG, discG, segG, quadGeo], mats: [graphM, fadeM, routeM, discM, segM, down, blur, streak, feed, comp, fin, probe] };
  }

  // a target's framebuffer checked once three has made it (three never checks)
  function complete(t) {
    R3.setRenderTarget(t);
    const fb = R3.properties.get(t).__webglFramebuffer;
    let ok = false;
    if (fb) { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; }
    R3.setRenderTarget(null); R3.resetState();   // three's idea of the bound framebuffer is stale after the bind above
    return ok;
  }
  const allTargets = () => (tg ? [tg.S, tg.D, tg.B0, tg.B1, ...tg.H, ...tg.F, tg.C] : []);
  function freeTargets() { for (const t of allTargets()) t.dispose(); if (tg && tg.P) tg.P.dispose(); tg = null; }
  // half float when the context can draw into it, else 8 bits (the final pass dithers); an incomplete 8-bit target
  // is an error for the panic path, not a black frame
  function makeTargets(w, h) {
    freeTargets();
    for (;;) {
      const mk = (x, y) => { const t = new WebGLRenderTarget(x, y, { type: floatOk ? HalfFloatType : UnsignedByteType, format: RGBAFormat, depthBuffer: false, stencilBuffer: false }); t.texture.minFilter = t.texture.magFilter = LinearFilter; return t; };
      const qw = Math.max(1, Math.round(w / 4)), qh = Math.max(1, Math.round(h / 4));
      tg = { S: mk(w, h), D: mk(w, h), B0: mk(qw, qh), B1: mk(qw, qh), H: [mk(w, h), mk(w, h)], F: [mk(w, h), mk(w, h)], C: mk(w, h), w, h, fresh: true, P: null };
      if (allTargets().every(complete)) return true;
      freeTargets();
      if (!floatOk) { failed = `46 traveller video: the ${w}x${h} 8-bit render targets are incomplete or were not made`; return false; }
      floatOk = false;
    }
  }
  function resize(w, h) {
    if (!R3 || !(w > 0 && h > 0) || failed) return;
    const tw = Math.max(1, Math.round(w * scale)), th = Math.max(1, Math.round(h * scale));
    if (tg && W === w && H_ === h && tg.w === tw && tg.h === th) return;
    W = w; H_ = h;
    R3.setSize(w, h, false);   // false: the host owns the canvas's style
    if (!makeTargets(tw, th)) return;
    built.camera.aspect = w / h; built.camera.updateProjectionMatrix();
  }
  function setRenderScale(s) { if (Number.isFinite(s)) { scale = Math.max(0.25, Math.min(1, s)); if (R3 && W && H_) { const w = W, h = H_; W = 0; resize(w, h); } } return scale; }

  function init(g, { width, height, seed = 1, renderScale = 0.5, qaFx: fx = 'auto' } = {}) {
    if (R3 || tracked) dispose();   // a second init without a dispose starts clean too
    scale = Number.isFinite(+renderScale) ? Math.max(0.25, Math.min(1, +renderScale)) : 0.5;
    qaFx = QA_FX.includes(fx) ? fx : 'auto';
    gl = g; failed = null; frames = 0; leftAtDispose = 0; last = null; qa.clears = 0; qa.stepsT = 0; qa.stepsF = 0;
    tracked = trackGL(gl);
    try {
      floatOk = !!gl.getExtension('EXT_color_buffer_float');
      R3 = new WebGLRenderer({ canvas: gl.canvas, context: gl, antialias: false, depth: false, stencil: false, alpha: false });
      R3.setPixelRatio(1); R3.autoClear = false;
      R3.debug.checkShaderErrors = true;
      R3.debug.onShaderError = (ctx, program, vs, fs) => { failed = '46 traveller video shader: ' + (ctx.getProgramInfoLog(program) || '') + (ctx.getShaderInfoLog(vs) || '') + (ctx.getShaderInfoLog(fs) || ''); };
      built = build();
      resize(width, height);
      if (failed) throw new Error(failed);
      step.reset(seed);
    } catch (e) {
      // the host skips dispose when init throws: free what three made and give the context its own methods back
      try { teardown(); } catch (e2) { /* the first error is the one to report */ }
      throw e;
    }
  }
  function reset() { step.reset(undefined, { keep: true }); }   // Play: the seed, the hold switch and pending presses stay
  const PRESS = { 1: 'tangle', 2: 'map', 3: 'effect' };
  function press(slot, holdMs = 0, now = performance.now()) {
    const ok = PRESS[slot] ? step.press(PRESS[slot]) : false;
    qa.triggerLog.push({ t: now, slot: `trigger${slot}`, holdMs, fired: ok }); if (qa.triggerLog.length > 256) qa.triggerLog.shift();
    return ok;
  }
  function release() { return true; }

  function fill(F) {
    const B = built, n = F.n, P = F.world, tour = F.tour;
    const fresh = new Map(F.fresh.map(f => [ekey(f.a, f.b), Math.min(1, (F.b - f.beat) / 0.25)]));
    const hueAt = k => F.hue0 + 0.38 * (((k / n) + F.flow) % 1);
    const edges = [];
    for (let k = 0; k < n; k++) { const i = tour[k], j = tour[(k + 1) % n]; edges.push([P[i], P[j], hueAt(k), fresh.has(ekey(i, j)) ? fresh.get(ekey(i, j)) : 1]); }
    fillRibbon(B.routeG, edges);
    // each extra edge in the hue the route has at its first city, so the graph reads as the route's own neon, at a
    // lower gain, narrower and with no kick; each fading in and out over a quarter beat (the stepper's v)
    fillRibbon(B.graphG, F.graphDrawn.slice(0, MAXGRAPH).map(e => [e.p, e.q, F.hue0 + 0.38 * ((e.u + F.flow) % 1), 1, e.v]));
    if (F.fade) {
      const fd = F.fade, fe = [];
      for (let k = 0; k < fd.n; k++) fe.push([fd.world[fd.tour[k]], fd.world[fd.tour[(k + 1) % fd.n]], hueAt(k), 1]);
      fillRibbon(B.fadeG, fe); B.fadeM.uniforms.uGain.value = Math.max(0, 1 - (F.b - fd.beat));
    } else B.fadeG.setDrawRange(0, 0);
    const D = B.discG.attributes, aC = D.aC.array, aD = D.aD.array, aE = D.aE.array, pos = D.position.array, px = tg.h / 540;
    const put = (q, p, size, hue, bright, white) => { for (let c = 0; c < 4; c++) { const v = 4 * q + c; aC.set(p, 3 * v); pos.set(p, 3 * v); aD[4 * v] = CORNER[c][0]; aD[4 * v + 1] = CORNER[c][1]; aD[4 * v + 2] = size; aD[4 * v + 3] = hue; aE[2 * v] = bright; aE[2 * v + 1] = white; } };
    for (let q = 0; q < n; q++) {
      const city = tour[q], lit = Math.exp(-Math.max(0, F.b - F.lit[city]) / 0.6);
      put(q, P[city], (SIZE.CITY + SIZE.CITY_KICK * F.kick + SIZE.CITY_LIT * lit) * px, F.hue0 + 0.12, 0.55 + 1.2 * lit, lit);
    }
    const a = P[tour[F.traveller.k % n]], b = P[tour[(F.traveller.k + 1) % n]], f = F.traveller.f;
    travAt = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    put(n, travAt, (SIZE.TRAVELLER + 6 * F.kick) * px, 0.12, 2.4, 1);
    B.discG.setDrawRange(0, 6 * (n + 1));
    for (const k of ['aC', 'aD', 'aE', 'position']) D[k].needsUpdate = true;
  }
  function blit(mat, target) { built.quad.material = mat; R3.setRenderTarget(target); R3.render(built.quadScene, built.quadCam); }
  function clearTo(t) { R3.setRenderTarget(t); R3.setClearColor(0x000000, 1); R3.clear(true, false, false); }

  // frame's target (a slot's own framebuffer) is not taken: the host passes null and three draws to the canvas
  function frame({ t, beats, bpb = 4, bpm = 120, controls: ctl = {}, now = 0, kicks, beatWeight, energy }) {
    if (!R3) return;
    resize(W, H_);
    // loud, and on every frame while it lasts: panic's calm fallback wants several errors in a second
    if (failed || !tg) throw new Error(failed || '46 traveller video: no render target');
    const F = step.step({ t, beats, bpb, bpm, controls: ctl, now, kicks, beatWeight, energy });
    let wt = F.wt;
    if (qaFx !== 'auto') { wt = [0, 0, 0]; const i = M.EFFECTS.indexOf(qaFx); if (i >= 0) wt[i] = 1; }   // QA only: one effect, or none
    const B = built, res = [tg.w, tg.h], px = tg.h / 540;
    // the camera: a slow drift with depth
    const d = 2.65 - F.cam.dolly;
    B.camera.position.set(d * Math.sin(F.cam.yaw) * Math.cos(F.cam.pitch), d * Math.sin(F.cam.pitch), d * Math.cos(F.cam.yaw) * Math.cos(F.cam.pitch));
    B.camera.lookAt(0, 0, 0);
    fill(F);
    for (const m of [B.graphM, B.fadeM, B.routeM, B.discM]) m.uniforms.uRes.value = res;
    B.routeM.uniforms.uWidth.value = B.fadeM.uniforms.uWidth.value = SIZE.LINE * px; B.graphM.uniforms.uWidth.value = SIZE.GRAPH * px;
    B.routeM.uniforms.uKick.value = F.kick;
    // the picture
    clearTo(tg.S); R3.render(B.scene, B.camera);
    // the bloom
    B.down.uniforms.tS.value = tg.S.texture; B.down.uniforms.uPx.value = [1 / tg.w, 1 / tg.h]; blit(B.down, tg.B0);
    B.blur.uniforms.tS.value = tg.B0.texture; B.blur.uniforms.uDir.value = [1 / tg.B0.width, 0]; blit(B.blur, tg.B1);
    B.blur.uniforms.tS.value = tg.B1.texture; B.blur.uniforms.uDir.value = [0, 1 / tg.B0.height]; blit(B.blur, tg.B0);
    // a clock jump, a new init or a new size: the old frames go
    // (and the traveller's last place: its next trail segment must not run from before a jump)
    if (F.clear || tg.fresh) { for (const x of [...tg.H, ...tg.F]) clearTo(x); tg.fresh = false; qa.clears++; travPrev = null; }
    // the trails, stepped on the music's time (math: stepsDue); with no weight the history is cleared, so it comes back clean
    if (wt[0] > 0) {
      if (F.stepsT) {
        // the traveller's path since the last step, unless it jumped (a new lap, a new map, a clock jump)
        const near = travPrev && Math.hypot(travAt[0] - travPrev[0], travAt[1] - travPrev[1]) < 0.6 && !F.clear;
        fillRibbon(B.segG, near ? [[travPrev, travAt, 0.11, 1]] : []); B.segM.uniforms.uRes.value = res; B.segM.uniforms.uWidth.value = 0.5 * SIZE.TRAVELLER * px;
        B.graph.visible = B.fade.visible = B.route.visible = false; B.seg.visible = true;
        clearTo(tg.D); R3.render(B.scene, B.camera);
        B.graph.visible = B.fade.visible = B.route.visible = true; B.seg.visible = false; travPrev = travAt;
      }
      const u = B.streak.uniforms;
      for (let s = 0; s < F.stepsT; s++) {
        u.tS.value = tg.D.texture; u.tH.value = tg.H[0].texture; u.uG.value = Math.exp(-1 / (M.TRAIL_HZ * F.streakTau)); u.uZ.value = 0.992;
        blit(B.streak, tg.H[1]); tg.H.reverse(); qa.stepsT++;
      }
    } else { if (last && last[0] > 0) for (const x of tg.H) clearTo(x); travPrev = null; }
    if (wt[2] > 0) {
      const u = B.feed.uniforms;
      for (let s = 0; s < F.stepsF; s++) {
        u.tS.value = tg.S.texture; u.tF.value = tg.F[0].texture; u.uG.value = F.fbGain; u.uZ.value = F.feed.zoom; u.uA.value = F.feed.turn; u.uH.value = F.hueStep;
        blit(B.feed, tg.F[1]); tg.F.reverse(); qa.stepsF++;
      }
    } else if (last && last[2] > 0) for (const x of tg.F) clearTo(x);
    last = wt;
    const cu = B.comp.uniforms;
    cu.tS.value = tg.S.texture; cu.tB.value = tg.B0.texture; cu.tH.value = tg.H[0].texture; cu.tF.value = tg.F[0].texture; cu.uW.value = wt; cu.uRes.value = res;
    cu.uBend.value = F.bend; cu.uTime.value = (Number.isFinite(t) ? t : now / 1000) % 3600; cu.uSp.value = SIZE.SCAN_SP * px;
    blit(B.comp, tg.C);
    const fu = B.fin.uniforms; fu.tC.value = tg.C.texture; fu.uPx.value = [1 / tg.w, 1 / tg.h]; fu.uFrame.value = frames % 1024;
    blit(B.fin, null);
    frames++;
    qa.metrics = { ...F.metrics, wt, qaFx }; qa.F = F;   // the stepper's output, for a QA probe (__qa.traveller.F)
    qa.view = { render: res, canvas: [W, H_], three: REVISION, floatTargets: floatOk, calls: R3.info.render.calls };
  }

  // QA: max, mean and black share of the route's and the effects' targets (values / 4 in 8 bits at 240x135), read back
  function probe() {
    if (!R3 || !tg) return null;
    if (!tg.P) { tg.P = new WebGLRenderTarget(240, 135, { type: UnsignedByteType, format: RGBAFormat, depthBuffer: false, stencilBuffer: false }); tg.P.texture.minFilter = tg.P.texture.magFilter = LinearFilter; }
    const out = {}, buf = new Uint8Array(240 * 135 * 4);
    for (const [name, t] of [['route', tg.S], ['trails', tg.H[0]], ['feedback', tg.F[0]], ['composite', tg.C]]) {
      built.probe.uniforms.tS.value = t.texture; blit(built.probe, tg.P);
      R3.readRenderTargetPixels(tg.P, 0, 0, 240, 135, buf);
      let max = 0, sum = 0, black = 0;
      for (let i = 0; i < buf.length; i += 4) { const l = (0.2126 * buf[i] + 0.7152 * buf[i + 1] + 0.0722 * buf[i + 2]) * 4 / 255; max = Math.max(max, l); sum += l; if (l === 0) black++; }
      out[name] = { max, mean: sum / (buf.length / 4), black: black / (buf.length / 4) };
    }
    R3.setRenderTarget(null);
    return out;
  }

  function dispose() { if (!R3 && !tracked) return; teardown(); }
  function teardown() {
    const B = built;
    if (B) { for (const g of B.geos) g.dispose(); for (const m of B.mats) m.dispose(); }
    freeTargets();
    // three's caches and the GL state it set back to defaults, so the host's context is as a raw-WebGL scene expects it
    if (R3) { R3.setRenderTarget(null); R3.resetState(); R3.dispose(); }
    leftAtDispose = tracked ? tracked.release() : 0; tracked = null;
    R3 = null; built = null; gl = null; W = H_ = 0; last = null; travPrev = travAt = null;
  }

  return {
    id: '46-traveller-video', title: '46 · Traveller Video',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    setHold: v => step.setHold(v),
    trigger(name) { const i = ['tangle', 'map', 'effect'].indexOf(name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return qa.view; }, get F() { return qa.F; }, get metrics() { return qa.metrics; }, get triggerLog() { return qa.triggerLog; },
      get frames() { return frames; }, get renderScale() { return scale; }, get glLive() { return tracked ? tracked.live : 0; }, get leftAtDispose() { return leftAtDispose; },
      get clears() { return qa.clears; }, get stepsT() { return qa.stepsT; }, get stepsF() { return qa.stepsF; }, get targets() { return tg ? allTargets().length : 0; },
      probe, get stepper() { return step; } },
  };
}

// the #85 manifest
export const MACROS = [
  { slot: 'macro1', name: 'cities', label: 'cities', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'streak', label: 'streak length', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'bend', label: 'line bend', default: 0.5, quantise: 'none' },
  { slot: 'macro4', name: 'depth', label: 'tunnel depth', default: 0.5, quantise: 'none' },
  { slot: 'macro5', name: 'colour', label: 'colour turn', default: 0.5, quantise: 'none' },
  { slot: 'macro6', name: 'camera', label: 'camera', default: 0.5, quantise: 'none' },
  // the graph's extra edges, counted after the route's own are left out: 0 the route alone, the middle one a city, 1 two
  { slot: 'macro7', name: 'edges', label: 'graph edges', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'tangle', label: 'tangle now', key: 'Z', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger2', name: 'map', label: 'new map', key: 'X', mode: 'tap', timing: 'beat', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger3', name: 'effect', label: 'next effect', key: 'C', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  // the hold switch's key and page button: the host flips its switch and tells the scene through set (#575), never a press
  { slot: 'trigger4', name: 'hold', label: 'hold', key: 'V', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  // cities is the scene's amount (fader 3: how much there is on screen)
  ...MACROS.map(m => ({ name: m.name, label: m.label, kind: 'range', default: m.default, ...(m.name === 'cities' ? { amount: true } : {}) })),
  { name: 'tangle', label: 'tangle now', kind: 'action' },
  { name: 'map', label: 'new map', kind: 'action' },
  { name: 'effect', label: 'next effect', kind: 'action' },
  { name: 'hold', label: 'hold', kind: 'switch', default: false },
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
// the scene host's adapter (experiments/host/adapters.js has the shape). Knobs: beat on 1 (the host's), cities 2,
// streak 3, bend 4; the rest in CONTROLS order for the controller's map. The section is 16 bars, its drop at bar 12.
// ?qaFx= (QA only): auto (the default), none, streaks, scan or feedback, one effect held for stills and checks
export const HOST = {
  title: '46 · Traveller Video', hudName: '46 traveller video', surface: 'route',
  theme: { text: '#e8eef5', h3: '#ff2bd6', label: '#b9c6dc', border: '#2a2340', button: '#0c0a16', on: '#2a1040', onBorder: '#ff2bd6', link: '#20e0ff' },
  drop: [M.SECTION_BARS, M.DROP_BAR], lanes: ['kick'], knobs: { cities: 2, streak: 3, bend: 4 }, macroAliases: MACROS.map(m => m.name),
  detail: [['renderScale', 0.25, 1, 0.5, 'real'], ['qaFx', 'auto', QA_FX]],
  set(name, on, s) { if (name !== 'hold') return false; s.setHold(on); return true; },
  // before the first frame there are no metrics yet: an empty middle, not 'undefined'
  hud: m => (!m || m.n === undefined ? '' : ` · ${m.n} cities · ${m.lead}${m.untangling ? ' · untangling' : m.solved ? ' · solved' : ''}${m.override ? ' · next' : ''}${m.hold ? ' · held' : ''}`),
  qa: ({ S, params, state }) => ({
    get traveller() {
      const m = S.metrics || {}, v = S.view || {};
      return { ...m, render: v.render, three: v.three, calls: v.calls, floatTargets: v.floatTargets, frames: S.frames, clears: S.clears, stepsT: S.stepsT, stepsF: S.stepsF,
        targets: S.targets, glLive: S.glLive, probe: () => S.probe(), controls: state.ctlNow, F: S.F,
        knobs: { beat: params.beatKnob, cities: params.citiesKnob, streak: params.streakKnob, bend: params.bendKnob } };
    },
  }),
};
