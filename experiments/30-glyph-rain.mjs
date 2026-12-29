// 30 · Glyph Rain: the scene as a #85 module (init / resize / frame / press / release / dispose / reset, qa), hosted
// by scene-host.js with no page of its own: scene.html?s=30-glyph-rain. Its adapter is the HOST export at the end.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1; docs/done/CELLULAR_VIZ_BRIEF_GLYPH_RAIN.md):
//   reference  a wall of terminal text seen through a pane of water: columns of characters streaming down, and every
//              bass hit sends a ripple across the pane that bends the text
//   palette    one hue at a time on true black (amber #ffb347, cyan #3fe0ff, magenta #ff4fa3, green #59ff8a, violet
//              #9a7bff), mixed in Oklab when it changes; accent white #f4fbff only on stream heads and the wavefront
//   light      the characters are the light: heads bright, tails fading over 10 to 25 cells, a faint glow (bloom)
//              around bright cells, columns of different brightness for depth; faint characters everywhere else
//   motion     within a beat: streams step down on the beat's divisions and a ring crosses the frame; across a bar:
//              columns start and die, the density breathes with the bass; across a 16-bar section: the hue moves on,
//              every second section the character set too, and the picture breaks once and re-forms
//   kick       one ring from a seeded point (never the same twice in a row), bending, swapping and lighting the
//              characters it passes; the bar's first beat a larger, slower one. No beat: the music's own kicks start
//              the rings. Silence: the rain falls, calm, no rings, no break
// Drawing: one full-screen pass draws the grid into a float target (each pixel finds its cell after the rings' push
// and the break's shard offset, reads its column's stream from a small texture and its character from the glyph
// texture), then a bloom chain (4 downsamples) and the final pass (tone map, sRGB by hand, ±0.5/255 dither).
// The glyph texture is drawn once at load with canvas 2D from the system's monospace font (no font file, nothing
// downloaded); where there is no canvas (node's tests) a seeded stand-in pattern takes its place. Maths in
// 30-glyph-rain-math.mjs.
import * as M from './30-glyph-rain-math.mjs';

const ATLAS = { COLS: 16, ROWS: (M.SETS.length * M.SET_SLOTS) / 16, GW: 24, GH: 40 };
const FONT = "ui-monospace, Menlo, Consolas, 'DejaVu Sans Mono', 'Liberation Mono', monospace";

const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const GRID_FS = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D uAtlas, uStreams;
uniform vec2 uRes, uCell;
uniform float uCols, uSet, uSetN, uStep, uSeed, uExposure, uResidue, uGlint, uSplitK, uBrightK, uDispCap, uBreak;
uniform vec3 uHue, uAccent;
uniform vec4 uRingA[${M.RING.MAX}], uRingB[${M.RING.MAX}];
uniform vec3 uLines[${M.BREAK.LINES}];
uniform vec2 uShard[${1 << M.BREAK.LINES}];
out vec4 o;
uint hu(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }   // integer hash: the same on every GPU
// a cell's glyph coverage at grid position g (cells), with its stream light and whether it is the head
float glyph(vec2 g, vec2 dgx, vec2 dgy, float swapId, out float light, out float head, out float resid) {
  float cx = floor(g.x), cy = floor(g.y);
  int col = int(mod(cx, uCols));
  vec4 s = texelFetch(uStreams, ivec2(col, 0), 0);   // head row, length, brightness (0: idle), depth
  float k = s.x - cy;
  light = (s.z > 0.0 && k >= 0.0 && k < s.y) ? s.z * pow(1.0 - k / s.y, 1.6) : 0.0;
  head = (s.z > 0.0 && k >= 0.0 && k < 1.0) ? 1.0 : 0.0;
  uint hc = hu(uint(col) * 7919u + uint(int(cy) + 4096) * 104729u + uint(uSeed) * 31u);
  resid = s.w * (0.35 + 0.65 * float(hc & 255u) / 255.0);
  // each cell keeps its character for a seeded number of steps; the wavefront swaps it for one of its own
  float period = 6.0 + float(hc % 18u);
  uint epoch = uint(floor((uStep + float(hc % 97u)) / period));
  uint gi = hu(hc ^ (epoch * 2654435761u) ^ (uint(swapId + 1.0) * 40503u));
  float idx = uSet * ${M.SET_SLOTS}.0 + float(gi % uint(uSetN));
  vec2 cellA = vec2(mod(idx, ${ATLAS.COLS}.0), floor(idx / ${ATLAS.COLS}.0));
  vec2 uv = (cellA + fract(g)) / vec2(${ATLAS.COLS}.0, ${ATLAS.ROWS}.0);
  vec2 sc = vec2(1.0 / ${ATLAS.COLS}.0, 1.0 / ${ATLAS.ROWS}.0);
  return textureGrad(uAtlas, uv, dgx * sc, dgy * sc).r;
}
void main() {
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);   // pixels, y down
  vec2 ph = fc / uRes.y;                                      // screen heights
  // the rings: push (cells) out at the front with a small spring back behind it, the front's light
  vec2 disp = vec2(0.0), fdir = vec2(0.0);
  float front = 0.0, fid = -1.0;
  for (int i = 0; i < ${M.RING.MAX}; i++) {
    vec4 A = uRingA[i], B = uRingB[i];
    if (B.y <= 0.0) continue;
    vec2 v = ph - A.xy; float d = length(v), x = (d - A.z) / B.x;
    if (abs(x) > 5.0) continue;
    vec2 dir = d > 1e-5 ? v / d : vec2(0.0);
    disp += dir * A.w * (exp(-x * x) - 0.3 * exp(-(x + 1.8) * (x + 1.8)));
    float f = B.y * exp(-x * x);
    if (f > front) { front = f; fid = B.z; fdir = dir; }
  }
  float dm = length(disp);
  if (dm > uDispCap) disp *= uDispCap / dm;
  // the break: the shard is the side of each line the pixel is on; the crack is a thin line of accent
  vec2 boff = vec2(0.0); float crack = 0.0;
  if (uBreak > 0.0) {
    int mask = 0; float dl = 1e9;
    for (int j = 0; j < ${M.BREAK.LINES}; j++) { float s = dot(ph, uLines[j].xy) - uLines[j].z; if (s > 0.0) mask |= 1 << j; dl = min(dl, abs(s)); }
    boff = uShard[mask] * uBreak;
    float px = uRes.y / 540.0;
    crack = uBreak * (1.0 - smoothstep(0.8 * px, 1.8 * px, dl * uRes.y));
  }
  vec2 gc = fc / uCell;
  vec2 dgx = dFdx(gc), dgy = dFdy(gc);
  vec2 g = gc - disp - boff;
  float swapId = front > 0.35 ? fid : -1.0;
  float L, H, R;
  float cov = glyph(g, dgx, dgy, swapId, L, H, R);
  float lv = max(L, uResidue * R);
  vec3 col = uHue * lv;
  col = mix(col, uAccent * lv * (1.6 + uGlint), 0.8 * H);      // the head: near-white, glinting with the highs
  col = mix(col, uAccent * max(lv, 0.22), uBrightK * front);    // the wavefront: toward the accent
  vec3 c = col * cov;
  if (front > 0.02 && uSplitK > 0.0) {                          // the colour splits slightly at the front
    vec2 so = vec2(fdir.x, fdir.y) * uSplitK * front;
    float l2, h2, r2;
    c.r = col.r * glyph(g - so, dgx, dgy, swapId, l2, h2, r2);
    c.b = col.b * glyph(g + so, dgx, dgy, swapId, l2, h2, r2);
  }
  c += uAccent * crack * 0.3;
  o = vec4(c * uExposure, 1.0);
}`;
// bloom: dual-Kawase style downsample (the centre and four diagonal taps, bilinear), as 28 Aurora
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
uniform sampler2D uGrid, uB1, uB2, uB3, uB4;
uniform vec2 uRes, uT1, uT2, uT3, uT4;
uniform float uFrame, uBloom, uOpacity;
out vec4 o;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 tent(sampler2D t, vec2 uv, vec2 h) {
  return 0.25 * (texture(t, uv + vec2(-h.x, -h.y)).rgb + texture(t, uv + vec2(h.x, -h.y)).rgb + texture(t, uv + vec2(-h.x, h.y)).rgb + texture(t, uv + vec2(h.x, h.y)).rgb);
}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = texture(uGrid, uv).rgb + uBloom * (0.4 * tent(uB1, uv, uT1) + 0.3 * tent(uB2, uv, uT2) + 0.2 * tent(uB3, uv, uT3) + 0.1 * tent(uB4, uv, uT4));
  c = srgb(aces(c)) * uOpacity;
  c += (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0;   // ±0.5/255: no banding, black stays 0
  o = vec4(max(c, 0.0), 1.0);
}`;

// ---------------------------------------------------------------- the glyph texture, drawn once at load
let atlasCache = null;
function makeCanvas(w, h) {
  try {
    if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
    if (typeof document !== 'undefined' && document && typeof document.createElement === 'function') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  } catch (e) { /* no canvas: the stand-in below */ }
  return null;
}
export function drawAtlas() {
  if (atlasCache) return atlasCache;
  const w = ATLAS.COLS * ATLAS.GW, h = ATLAS.ROWS * ATLAS.GH;
  const cv = makeCanvas(w, h);
  const ctx = cv && typeof cv.getContext === 'function' ? cv.getContext('2d') : null;
  if (ctx) {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `600 ${Math.round(ATLAS.GH * 0.72)}px ${FONT}`;
    const adv = (ctx.measureText && ctx.measureText('M').width) || ATLAS.GW;
    const sx = Math.min(1.25, (ATLAS.GW * 0.9) / adv);   // the font's cell to ours, so box lines nearly join
    M.SETS.forEach((set, si) => [...set.chars].forEach((ch, i) => {
      const idx = si * M.SET_SLOTS + i, x = (idx % ATLAS.COLS + 0.5) * ATLAS.GW, y = (Math.floor(idx / ATLAS.COLS) + 0.52) * ATLAS.GH;
      ctx.save(); ctx.translate(x, y); ctx.scale(sx, 1); ctx.fillText(ch, 0, 0); ctx.restore();
    }));
    atlasCache = { kind: 'font', w, h, source: cv };
    return atlasCache;
  }
  // the stand-in: a seeded 4x6 block pattern per glyph, so node (and a browser without canvas 2D) still draws
  const data = new Uint8Array(w * h * 4), r = M.mulberry32(4242);
  for (let idx = 0; idx < ATLAS.COLS * ATLAS.ROWS; idx++) {
    const bits = Array.from({ length: 24 }, () => r() < 0.45);
    const x0 = (idx % ATLAS.COLS) * ATLAS.GW, y0 = Math.floor(idx / ATLAS.COLS) * ATLAS.GH;
    for (let y = 4; y < ATLAS.GH - 4; y++) for (let x = 2; x < ATLAS.GW - 2; x++) {
      const bx = Math.min(3, Math.floor((x - 2) / 5)), by = Math.min(5, Math.floor((y - 4) / 5.4));
      if (bits[by * 4 + bx]) { const k = 4 * ((y0 + y) * w + x0 + x); data[k] = data[k + 1] = data[k + 2] = 255; data[k + 3] = 255; }
    }
  }
  atlasCache = { kind: 'stand-in', w, h, data };
  return atlasCache;
}

export function createScene() {
  let gl = null, W = 0, H = 0, progs = null, T = null, floatOk = false, atlasTex = null, streamTex = null, streamData = null, cols = 0, atlasKind = null;
  let scale = 0.5;
  const ringA = new Float32Array(4 * M.RING.MAX), ringB = new Float32Array(4 * M.RING.MAX);
  const linesU = new Float32Array(3 * M.BREAK.LINES), zeroShards = new Float32Array(2 << M.BREAK.LINES);
  const st = {
    seed: 1, S: null, R: M.ringsCreate(), act: 0, lastT: null, prevBeats: null, secN: null, presses: 0, lab: null, bass: 0,
    brk: null, lastBreak: null, breaks: 0, pending: [], triggerLog: [], triggerEnv: [0, 0], frames: 0, metrics: {}, view: null,
    peakDisp: 0, peakShift: 0, runningMin: null, bigRings: 0, step: 0,
  };

  function compile(fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS_FULL], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); gl.deleteProgram(p); throw new Error('30 glyph rain shader: ' + log); }
      gl.attachShader(p, s); gl.deleteShader(s);   // flagged: freed with the program
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error('30 glyph rain link: ' + log); }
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
    if (!ok) { gl.deleteFramebuffer(f); gl.deleteTexture(t); throw new Error(`30 glyph rain: framebuffer ${w}x${h} incomplete`); }
    return { t, f, w, h };
  }
  function freeTargets() { if (T) for (const x of [T.grid, T.b1, T.b2, T.b3, T.b4]) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); } T = null; }
  // the streams' texture: one texel a column (head row, length, brightness or 0 when idle, the column's depth)
  function makeStreams(n) {
    if (streamTex) gl.deleteTexture(streamTex);
    cols = n; streamData = new Float32Array(4 * n);
    streamTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, streamTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, n, 1, 0, gl.RGBA, gl.FLOAT, streamData);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    st.S = M.streamsCreate(st.seed, n, M.ROWS, M.densityFrac(0.5, 0));
  }
  // the grid at twice the render scale (full size at the default 0.5): the characters must stay sharp
  function resize(w, h) {
    if (!gl || !(w > 0 && h > 0)) return;
    if (T && W === w && H === h && T.scale === scale) return;
    freeTargets(); W = w; H = h;
    const gs = Math.min(1, 2 * scale), gw = Math.max(1, Math.round(w * gs)), gh = Math.max(1, Math.round(h * gs));
    const half = n => Math.max(1, n >> 1);
    const grid = target(gw, gh), b1 = target(half(gw), half(gh)), b2 = target(half(b1.w), half(b1.h)), b3 = target(half(b2.w), half(b2.h)), b4 = target(half(b3.w), half(b3.h));
    T = { grid, b1, b2, b3, b4, scale };
    const n = M.colsFor(w, h);
    if (n !== cols) makeStreams(n);
  }
  function setRenderScale(s) { if (Number.isFinite(s)) { scale = Math.max(0.25, Math.min(1, s)); if (gl && W && H) { const w = W, h = H; W = 0; resize(w, h); } } return scale; }
  function init(g, { width, height, seed = 1, renderScale = 0.5 }) {
    gl = g; st.seed = Math.max(1, Math.round(+seed) || 1); scale = Math.max(0.25, Math.min(1, +renderScale || 0.5)); cols = 0;
    floatOk = !!gl.getExtension('EXT_color_buffer_float');
    progs = { grid: compile(GRID_FS), down: compile(DOWN_FS), final: compile(FINAL_FS) };
    const A = drawAtlas(); atlasKind = A.kind;
    atlasTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    if (A.source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, A.source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, A.w, A.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, A.data);
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    resize(width, height);
    reset();
  }
  function dispose() {
    if (!gl) return;
    freeTargets();
    for (const p of Object.values(progs || {})) gl.deleteProgram(p.p);
    gl.deleteTexture(atlasTex); gl.deleteTexture(streamTex);
    progs = null; atlasTex = streamTex = null; streamData = null; cols = 0; gl = null; W = H = 0;
  }
  // Play pressed (or a new slot): the clock starts again, so the rings and the break start clean; the rain keeps falling
  function reset() {
    st.R = M.ringsCreate(); st.prevBeats = null; st.lastT = null; st.secN = null; st.brk = null; st.lastBreak = null; st.pending = [];
  }

  // triggers: 1 break now (refused within 8 bars of the last break, the comfort rule); 2 next character set
  function press(slot, holdMs = 0, now = performance.now()) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: null, quantisedTo: now, fired: null };
    st.triggerLog.push(e); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot !== 1 && slot !== 2) { e.fired = false; return false; }
    st.pending.push({ slot, e });
    return true;
  }
  function release() { return true; }
  function startBreak(at, aspect) {
    st.brk = { at, n: st.breaks, lines: M.breakLines(st.seed, st.breaks, aspect), offsets: M.shardOffsets(st.seed, st.breaks) };
    st.lastBreak = at; st.breaks++;
  }

  function frame({ target = null, t, beats, bpb = 4, bpm = 120, controls: ctl = {}, now = performance.now(), kicks, beatWeight, energy }) {
    if (!gl) return;
    const fw = target ? target.width : W, fh = target ? target.height : H;
    resize(fw, fh);
    const aspect = fw / Math.max(1, fh);
    const tNow = Number.isFinite(t) ? t : now / 1000;
    const dt = st.lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, tNow - st.lastT)); st.lastT = tNow;
    const b = Number.isFinite(beats) ? beats : 0;
    const dB = st.prevBeats === null ? 0 : b - st.prevBeats;
    const jumped = st.prevBeats !== null && !(dB >= 0 && dB <= 4);   // a seek, forceDrop or Stop: no steps, kicks or break from it
    const w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    const E = energy || { kick: 0, level: 0, bands: {} }, bands = E.bands || {};
    const tempo = bpm > 0 ? bpm : 120, beatS = 60 / tempo;
    st.act = M.activityStep(st.act, M.activityTarget(w, E.level), dt);
    const bass = M.clamp01(((bands.sub || 0) + (bands.kick || 0)) / 2), highs = M.clamp01(((bands.presence || 0) + (bands.air || 0)) / 2);
    st.bass = M.smoothTo(st.bass, bass, dt, bpb * beatS / 2);   // the density breathes over a bar, not on each kick

    // the rain: one step per division the beat crossed
    const spb = M.divisionOf(ctl.speed ?? 0.5), frac = M.densityFrac(ctl.density ?? 0.5, st.bass);
    if (st.prevBeats !== null && !jumped) {
      M.streamsAdvance(st.S, st.prevBeats, b, spb, frac);
      st.step = (st.step + Math.min(64, Math.floor(b * spb) - Math.floor(st.prevBeats * spb))) % 1e6;   // the characters change on the same divisions
    }

    // the section: hue, character set, and the break on its first bar (not in silence, not within 8 bars of the last)
    const secN = Math.floor(b / bpb / M.SECTION_BARS);
    if (st.secN !== null && secN > st.secN && !jumped && st.act >= M.ACT.BREAK_MIN && M.breakAllowed(st.lastBreak, b, bpb)) startBreak(secN * M.SECTION_BARS * bpb, aspect);
    st.secN = secN;
    for (const { slot, e } of st.pending.splice(0)) {
      if (slot === 1) { const ok = M.breakAllowed(st.lastBreak, b, bpb); if (ok) startBreak(b, aspect); e.fired = ok; e.firedAt = now; }
      else if (slot === 2) { st.presses++; e.fired = true; e.firedAt = now; }
    }

    // the kick: the clock's kicks this frame (ages in s), else the beat crossing; the bar's first beat a big ring;
    // no-beat: the music's own kick
    const addRing = (age, amp) => {
      const kb = b - age / beatS, big = (((Math.round(kb) % bpb) + bpb) % bpb) === 0;
      if (M.ringAdd(st.R, { seed: st.seed, t0: tNow - age, amp, big, bpm: tempo, aspect })) { if (big) st.bigRings++; return true; }
      return false;
    };
    if (!jumped) {
      if (Array.isArray(kicks)) { for (const age of kicks) addRing(Math.max(0, +age || 0), w); }
      else if (st.prevBeats !== null && Math.floor(b) > Math.floor(st.prevBeats)) addRing((b - Math.floor(b)) * beatS, w);
    }
    if (M.energyOnset(st.R, E.kick, tNow) && w < 0.98) { if (M.ringAdd(st.R, { seed: st.seed, t0: tNow, amp: (1 - w) * M.clamp01(E.kick), bpm: tempo, aspect })) st.R.fromEnergy++; }
    st.prevBeats = b;
    const BT = M.beatTerms(ctl.beatGain);
    const ru = M.ringUniforms(st.R, tNow, BT, ringA, ringB);

    // the break's envelope; once it is over the shards are back where they were, exactly
    let brkEnv = 0;
    if (st.brk) { brkEnv = M.breakEnv(b - st.brk.at, bpb); if (!(brkEnv > 0) && b - st.brk.at >= M.breakLength(bpb)) st.brk = null; }
    let shift = 0;
    if (st.brk && brkEnv > 0) for (let m = 0; m < 1 << M.BREAK.LINES; m++) { const o = M.shardOffsetAt(st.brk.offsets, m, brkEnv); shift = Math.max(shift, Math.hypot(o[0], o[1])); }
    st.peakShift = Math.max(st.peakShift, shift);

    // how far the rings push a cell this frame (at every cell's centre), for __qa and the comfort gate
    let disp = 0;
    if (ru.n) {
      const live = st.R.list.filter(r => M.ringEnv(r, tNow) > 0);
      for (let r = 0; r < M.ROWS; r++) for (let c = 0; c < cols; c++) {
        const p = M.waveAt((c + 0.5) / cols * aspect, (r + 0.5) / M.ROWS, live, tNow, BT);
        disp = Math.max(disp, Math.hypot(p.dx, p.dy));
      }
    }
    st.peakDisp = Math.max(st.peakDisp, disp);

    // colour: the hue (eased in Oklab), the set
    const hue = M.hueOf(ctl.colour ?? 1, secN, st.seed), want = M.HUE_LAB[hue.index];
    if (!st.lab) st.lab = want.slice(); else for (let k = 0; k < 3; k++) st.lab[k] = M.smoothTo(st.lab[k], want[k], dt, M.HUE_EASE_S);
    const hueLin = M.oklabToLinear(st.lab);
    const set = M.setOf(st.seed, secN, st.presses);
    const running = st.S.running;
    if (st.frames >= 60) st.runningMin = st.runningMin === null ? running : Math.min(st.runningMin, running);
    st.triggerEnv[0] = brkEnv; st.triggerEnv[1] = 0;

    // ======================= draw
    const S = st.S, d = streamData;
    for (let c = 0; c < cols; c++) {
      d[4 * c] = S.head[c]; d[4 * c + 1] = S.len[c]; d[4 * c + 2] = S.on[c] ? S.bright[c] : 0;
      d[4 * c + 3] = 0.5 + 0.5 * S.traits[c].rank;   // the faint characters' depth: some columns darker than others
    }
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, streamTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, 1, gl.RGBA, gl.FLOAT, d);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.grid.f); gl.viewport(0, 0, T.grid.w, T.grid.h);
    const gp = progs.grid, gu = gp.u; gl.useProgram(gp.p);
    gl.uniform1i(gu.uAtlas, 0); gl.uniform1i(gu.uStreams, 1);
    gl.uniform2f(gu.uRes, T.grid.w, T.grid.h); gl.uniform2f(gu.uCell, T.grid.w / cols, T.grid.h / M.ROWS);
    gl.uniform1f(gu.uCols, cols); gl.uniform1f(gu.uSet, set); gl.uniform1f(gu.uSetN, [...M.SETS[set].chars].length);
    gl.uniform1f(gu.uStep, st.step); gl.uniform1f(gu.uSeed, st.seed % 9973);
    gl.uniform1f(gu.uExposure, 1.15 * (ctl.intensity ?? 1)); gl.uniform1f(gu.uResidue, 0.03); gl.uniform1f(gu.uGlint, M.glintOf(highs) * st.act);
    gl.uniform1f(gu.uSplitK, BT.split); gl.uniform1f(gu.uBrightK, BT.bright); gl.uniform1f(gu.uDispCap, M.BEAT.DISP_CAP);
    gl.uniform3fv(gu.uHue, hueLin); gl.uniform3fv(gu.uAccent, M.ACCENT_LINEAR);
    gl.uniform4fv(gu.uRingA, ringA); gl.uniform4fv(gu.uRingB, ringB);
    if (st.brk) st.brk.lines.forEach((L, j) => linesU.set(L, 3 * j));
    gl.uniform3fv(gu.uLines, linesU); gl.uniform2fv(gu.uShard, st.brk ? st.brk.offsets : zeroShards); gl.uniform1f(gu.uBreak, brkEnv);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // bloom chain
    const dp = progs.down; gl.useProgram(dp.p); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(dp.u.uSrc, 0);
    for (const [src, dst] of [[T.grid, T.b1], [T.b1, T.b2], [T.b2, T.b3], [T.b3, T.b4]]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, dst.w, dst.h);
      gl.bindTexture(gl.TEXTURE_2D, src.t);
      gl.uniform2f(dp.u.uDst, dst.w, dst.h); gl.uniform2f(dp.u.uSrcTexel, 1 / src.w, 1 / src.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // the final pass: tone map, sRGB, dither
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null); gl.viewport(0, 0, fw, fh);
    const fp = progs.final, fu = fp.u; gl.useProgram(fp.p);
    [[T.grid, 'uGrid'], [T.b1, 'uB1'], [T.b2, 'uB2'], [T.b3, 'uB3'], [T.b4, 'uB4']].forEach(([x, name], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x.t); gl.uniform1i(fu[name], i); });
    gl.uniform2f(fu.uRes, fw, fh);
    for (const [k, x] of [['uT1', T.b1], ['uT2', T.b2], ['uT3', T.b3], ['uT4', T.b4]]) gl.uniform2f(fu[k], 1 / x.w, 1 / x.h);
    gl.uniform1f(fu.uFrame, st.frames % 1024); gl.uniform1f(fu.uBloom, 0.35); gl.uniform1f(fu.uOpacity, ctl.opacity ?? 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // leave the GL state as found (#85 GL rules)
    for (let i = 4; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.useProgram(null);
    st.frames++;
    st.view = { section: secN, bars: b / bpb, hue: hue.index, hueName: M.HUES[hue.index].name, set, setName: M.SETS[set].name, cols, rows: M.ROWS,
      cell: [T.grid.w / cols, T.grid.h / M.ROWS], glyphs: atlasKind, floatTargets: floatOk, render: [T.grid.w, T.grid.h], canvas: [fw, fh] };
    st.metrics = { act: st.act, w, division: spb, density: M.clamp01(ctl.density ?? 0.5), densityFrac: frac, bass: st.bass, running, runningFrac: running / cols,
      runningMin: st.runningMin === null ? null : st.runningMin / cols, hue: hue.index, cycling: hue.cycling ? 1 : 0, set, presses: st.presses,
      rings: ru.n, ringsStarted: st.R.started, ringsFromEnergy: st.R.fromEnergy, bigRings: st.bigRings, disp, peakDisp: st.peakDisp,
      breaks: st.breaks, breakEnv: brkEnv, shift, peakShift: st.peakShift, glint: M.glintOf(highs) * st.act,
      beat: { g: BT.g, push: BT.push, bright: BT.bright, split: BT.split, now: ru.peak } };
  }

  return {
    id: '30-glyph-rain', title: '30 · Glyph Rain',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger(name) { const i = ['break', 'charset'].indexOf(name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get triggerLog() { return st.triggerLog; }, get triggerEnv() { return st.triggerEnv; },
      get rings() { return st.R.list.map(r => ({ ...r })); }, get streams() { return st.S; }, get frames() { return st.frames; }, get renderScale() { return scale; } },
  };
}

// the #85 manifest: macros, triggers, detail inputs (the host reads the same lists)
export const MACROS = [
  { slot: 'macro1', name: 'speed', label: 'speed', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'density', label: 'density', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'colour', label: 'colour', default: 1, quantise: 'none' },
  { slot: 'macro4', name: 'intensity', label: 'intensity', default: 0.75, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'break', label: 'break now', key: 'Z', mode: 'tap', timing: 'now', repeats: 'ignore', attackMs: 125, decayMs: 2000 },
  { slot: 'trigger2', name: 'charset', label: 'next characters', key: 'X', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
// controls, stage 1 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md; host/map.js reads it): what this scene can be told, as data.
// Beat first, then MACROS as ranges and TRIGGERS as actions, under their names. The order is the scene's own
// layout: knob1-4 take the first four ranges unless the set's map says otherwise.
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  { name: 'speed', label: 'speed', kind: 'range', default: 0.5 },
  { name: 'density', label: 'density', kind: 'range', default: 0.5, amount: true },
  { name: 'colour', label: 'colour', kind: 'range', default: 1 },
  { name: 'intensity', label: 'intensity', kind: 'range', default: 0.75 },
  { name: 'break', label: 'break now', kind: 'action' },
  { name: 'charset', label: 'next characters', kind: 'action' },
];
export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.5, min: 0.25, max: 1 },
];
// macro 4 → the characters' light (0.6 … 1.4 ×)
export const intensityOf = m => 0.6 + 0.8 * M.clamp01(m);
const scene = createScene();
export default {
  ...scene,
  inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL],
  pin: ['seed'], outputs: [],
  macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 1 },
};

// the scene host's adapter (experiments/host/adapters.js has the shape): this scene brings its own, so it ships as
// new files only. Knobs: beat on 1 (the host's), speed 2, density 3, colour 4; the drop is the section's first bar
const knobsOf = (params, names) => Object.fromEntries([['beat', params.beatKnob], ...names.map(n => [n, params[n + 'Knob']])]);
export const HOST = {
  title: '30 · Glyph Rain', hudName: '30 glyph rain', surface: 'grid',
  theme: { text: '#eef6f2', h3: '#ffb347', label: '#c9d3cf', border: '#2a2a1f', button: '#0e0d08', on: '#3a2c10', onBorder: '#ffb347', link: '#3fe0ff' },
  drop: [16, 0], lanes: ['kick'], knobs: { speed: 2, density: 3, colour: 4 }, macroAliases: ['speed', 'density', 'colour'], detail: [],
  hud: (m, v) => ` · ${v.setName} · ${v.hueName}${m.cycling ? ' (cycling)' : ''} · 1/${m.division} beat · ${m.running}/${v.cols} running${m.breakEnv > 0 ? ' · break' : ''} · beat ${m.w.toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get glyph() {
      const m = S.metrics || {}, v = S.view || {};
      return { act: m.act, w: m.w, division: m.division, density: m.density, densityFrac: m.densityFrac, running: m.running, runningFrac: m.runningFrac, runningMin: m.runningMin,
        hue: m.hue, hueName: v.hueName, cycling: m.cycling, set: m.set, setName: v.setName, rings: m.rings, ringsStarted: m.ringsStarted, ringsFromEnergy: m.ringsFromEnergy,
        bigRings: m.bigRings, disp: m.disp, peakDisp: m.peakDisp, breaks: m.breaks, breakEnv: m.breakEnv, shift: m.shift, peakShift: m.peakShift, glyphs: v.glyphs,
        cols: v.cols, rows: v.rows, knobs: knobsOf(params, ['speed', 'density', 'colour']), controls: state.ctlNow };
    },
    comfort: { ...M.COMFORT },
  }),
};
