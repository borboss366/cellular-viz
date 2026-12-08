// 38 · Singing Garden: the scene as a #85 module (init / resize / frame / press / release / dispose / reset, qa), hosted
// by scene-host.js with no page of its own: scene.html?s=38-singing-garden. Its adapter is the HOST export at the end.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1):
//   reference  a picture book's choir of tall flowers with faces, singing on bendy stems in front of a slowly turning
//              rainbow spiral (a 1970s op-art poster swirl). Our own characters, drawn here from circles and curves
//   palette    true black between the spiral's arms; the arms a dim rainbow walked round a cosine wheel (peak about
//              #6a2a8a … #2a6a8a in sRGB, never brighter); petals pink #ff5c9e, marigold #ffbd29, coral #ff7a4d, violet
//              #b373ff, sky #4cbfff; faces cream #ffe3b8; stems leaf green #3fae5a; mouths plum #3a0c26 with a pink tongue
//              #ff5a7a. Accent: the white glints in the eyes
//   light      flat picture-book light from the upper left: the faces and petals are the brightest things, the spiral is
//              mid to dark behind them, small highlights only in the eyes and on the petal tips
//   motion     within a beat: the mouths sing (the bass a round O, the highs a wide E) and the garden bounces on the
//              kick; across a bar: the stems sway once, a wave down the row; across a section (16 bars): the spiral
//              turns and its colours walk round the wheel
//   kick       the whole garden bounces: the stems squash and spring back (a velocity, so it wobbles), the heads squash
//              and stretch, the spiral gets a small twist. No beat: the mouths still sing from the bands, the bounce
//              comes from the music's own kicks; silence: mouths closed in a smile, a slow sway, a blink now and then
// The garden: five flowers across the frame, tall and short in turn (the short ones in front), each its own petal colour
// and a little more bass or highs in its voice, so they sing as a choir, not in unison. Grass at their feet.
// Knobs: beat 1 (the host's: the bounce and the spiral's twist), spin 2 (the spiral, a quarter … three times its speed).
// Drawing: one 2D pass (the spiral, the stems, the grass, the flowers as distance fields) into a float target at the
// render scale, then the final pass (a soft clip, sRGB by hand, ±0.5/255 dither).
import * as M from './38-singing-garden-math.mjs';

const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const NF = 8;   // flowers the shader can hold (the garden has M.GARDEN.N)
const SCENE_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uFit, uSpin, uHue, uSway, uSquash;
uniform int uN;
uniform vec4 uHead[${NF}];    // x, y, radius, tilt
uniform vec4 uFace[${NF}];    // squash, blink, mouth half width, mouth half height (in radii)
uniform vec4 uMouth[${NF}];   // bend, roundness, teeth, petals
uniform vec4 uStem[${NF}];    // root x, y; the curve's control point x, y
uniform vec4 uStem2[${NF}];   // under the head x, y; the singing (0..1, for the brows); petal spin
uniform vec3 uPetal[${NF}];
out vec4 o;

const float PI = 3.14159265;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x + s * p.y, -s * p.x + c * p.y); }
float sdEll(vec2 p, vec2 r) { float k = length(p / r); return (k - 1.0) * min(r.x, r.y); }
// Inigo Quilez's quadratic Bezier distance
float sdBez(vec2 pos, vec2 A, vec2 B, vec2 C, out float tt) {
  vec2 a = B - A, b = A - 2.0 * B + C, c = a * 2.0, d = A - pos;
  float kk = 1.0 / max(dot(b, b), 1e-8), kx = kk * dot(a, b), ky = kk * (2.0 * dot(a, a) + dot(d, b)) / 3.0, kz = kk * dot(d, a);
  float res, p = ky - kx * kx, p3 = p * p * p, q = kx * (2.0 * kx * kx - 3.0 * ky) + kz, h = q * q + 4.0 * p3;
  if (h >= 0.0) {
    h = sqrt(h); vec2 x = (vec2(h, -h) - q) / 2.0; vec2 uv = sign(x) * pow(abs(x), vec2(1.0 / 3.0));
    float t = clamp(uv.x + uv.y - kx, 0.0, 1.0); vec2 e = d + (c + b * t) * t; res = dot(e, e); tt = t;
  } else {
    float z = sqrt(-p), v = acos(q / (p * z * 2.0)) / 3.0, m = cos(v), n = sin(v) * 1.732050808;
    vec3 t = clamp(vec3(m + m, -n - m, n - m) * z - kx, 0.0, 1.0);
    vec2 e1 = d + (c + b * t.x) * t.x, e2 = d + (c + b * t.y) * t.y;
    float r1 = dot(e1, e1), r2 = dot(e2, e2);
    res = min(r1, r2); tt = r1 < r2 ? t.x : t.y;
  }
  return sqrt(res);
}
vec2 bezAt(vec2 A, vec2 B, vec2 C, float t) { return mix(mix(A, B, t), mix(B, C, t), t); }
float cover(float d, float px) { return 1.0 - smoothstep(-px, px, d); }
// the rainbow wheel (Inigo Quilez's cosine palette), linear light
vec3 wheel(float h) { return 0.5 + 0.5 * cos(2.0 * PI * (h + vec3(0.0, 0.33, 0.67))); }

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y * 2.0 * uFit;   // ±1 high, ±16/9 wide (fitted)
  float px = 2.0 * uFit / uRes.y;

  // ---- the spiral: five log-spiral arms, black between them; dim, so the flowers carry the light
  vec2 sp = uv - vec2(0.0, 0.18);
  float r = length(sp), a = atan(sp.y, sp.x);
  float f = a * ${M.SPIRAL.ARMS}.0 / (2.0 * PI) - ${M.SPIRAL.TWIST.toFixed(3)} * log(max(r, 1e-3)) * ${M.SPIRAL.ARMS}.0 / (2.0 * PI) * 2.0 + uSpin;
  float band = 0.5 + 0.5 * cos(2.0 * PI * f);
  // the arms' edges antialiased on the band's own rate of change, so they stay soft where the arms crowd the centre
  float fw = fwidth(band) + 1e-4;
  float arm = smoothstep(0.32 - fw, 0.62 + fw, band);
  float idx = floor(f + 0.5);
  vec3 hue = wheel(idx / ${M.SPIRAL.ARMS}.0 + uHue + 0.08 * log(max(r, 0.05)));
  // brighter at an arm's leading edge, a little brighter towards the middle, fading out at the very centre (no moire)
  float lead = 0.75 + 0.25 * sin(2.0 * PI * fract(f + 0.5));
  float spiralL = 0.11 * arm * lead * (0.7 + 0.5 * exp(-r * 0.9)) * smoothstep(0.03, 0.22, r);
  vec3 col = hue * hue * spiralL;
  col += vec3(1.0, 0.85, 0.7) * 0.05 * exp(-r * r / 0.01);   // a small warm sun where the arms meet

  // ---- the stems, behind the heads (all stems first, so no stem crosses a face)
  vec3 stemC = vec3(0.05, 0.36, 0.1), stemDark = vec3(0.012, 0.09, 0.025);
  for (int i = 0; i < ${NF}; i++) {
    if (i >= uN) break;
    vec4 S = uStem[i], S2 = uStem2[i];
    vec2 A = S.xy, B = S.zw, C = S2.xy;
    float t;
    float d = sdBez(uv, A, B, C, t);
    float w = mix(0.034, 0.024, t) * uHead[i].z / 0.3;
    float dd = d - w;
    if (dd < 0.08) {
      // round shading across the stem: light from the left
      vec2 tang = normalize(mix(B - A, C - B, t)), nrm = vec2(-tang.y, tang.x);
      float across = dot(uv - bezAt(A, B, C, t), nrm) / w;
      vec3 c = mix(stemC, stemDark, smoothstep(-0.2, 1.0, across)) * (1.0 + 0.4 * smoothstep(0.3, -0.7, across));
      col = mix(col * (1.0 - 0.5 * exp(-max(dd, 0.0) / 0.02)), c, cover(dd, px));
      // two leaves on each stem, lancets that lift as the stem bows
      for (int k = 0; k < 2; k++) {
        float lt = k == 0 ? 0.28 : 0.5, side = k == 0 ? 1.0 : -1.0;
        vec2 L0 = bezAt(A, B, C, lt), tg = normalize(mix(B - A, C - B, lt)), nn = vec2(-tg.y, tg.x) * side;
        vec2 dir = normalize(nn * 1.0 + tg * 0.75), lq = uv - L0;
        vec2 l = vec2(dot(lq, dir), dot(lq, vec2(-dir.y, dir.x)));
        float len = 0.3 * uHead[i].z / 0.3;
        float ld = sdEll(l - vec2(len * 0.5, 0.0), vec2(len * 0.5, len * 0.18));
        float vein = abs(l.y + 0.03 * sin(l.x / len * PI)) - 0.25 * px;
        vec3 lc = mix(vec3(0.09, 0.5, 0.12), vec3(0.03, 0.2, 0.05), smoothstep(-0.02, 0.04, l.y * side));
        lc = mix(lc, stemDark, 0.6 * cover(vein, px) * step(0.02, l.x) * step(l.x, len * 0.9));
        col = mix(col, lc, cover(ld, px));
      }
    }
  }


  // ---- the grass at the foot: two rows of blades, the back one darker; they lean with the sway, duck on the kick
  for (int k = 0; k < 2; k++) {
    float fk = float(k), dens = mix(22.0, 31.0, fk);
    float gx = uv.x + (uv.y + 1.0) * uSway * mix(0.6, 1.0, fk) + fk * 0.37;
    float cell = floor(gx * dens), fr = fract(gx * dens);
    float bh = (0.07 + 0.09 * hash12(vec2(cell, fk * 7.0 + 1.0))) * (1.0 - 0.6 * uSquash) * mix(1.0, 0.8, fk);
    float ground = mix(-0.8, -0.9, fk) + 0.03 * sin(uv.x * 1.7 + fk * 2.0);
    float top = ground + bh * pow(1.0 - abs(2.0 * fr - 1.0), 1.6);
    float gd = uv.y - top;
    vec3 gc = mix(vec3(0.006, 0.03, 0.01), vec3(0.02, 0.12, 0.035), fk) * (0.55 + 0.45 * smoothstep(ground - 0.1, top, uv.y));
    col = mix(col, gc, cover(gd, px));
  }

  // ---- the heads
  for (int i = 0; i < ${NF}; i++) {
    if (i >= uN) break;
    vec4 H = uHead[i], F = uFace[i], Mo = uMouth[i], S2 = uStem2[i];
    float R = H.z;
    vec2 q = rot(uv - H.xy, H.w);
    // squash and stretch: a squash (the kick) is wide and low, a rebound tall and thin; the area stays the same
    float sq = clamp(F.x * 0.95, -0.3, 0.3);
    q.y /= (1.0 - sq); q.x /= (1.0 + sq);
    float rr = length(q);
    if (rr > R * 1.65) continue;
    float th = atan(q.y, q.x) + S2.w, n = Mo.w;
    // petals: n rounded lobes round the face, a soft notch between them
    float lobe = max(0.0, 0.5 + 0.5 * cos(n * th));   // max: pow of a rounding -0 is NaN
    float pr = R * (1.02 + 0.42 * pow(lobe, 0.45));
    float pd = rr - pr;
    vec3 pc = uPetal[i];
    vec3 pcol = pc * mix(0.55, 1.0, smoothstep(R * 0.75, R * 1.35, rr));          // darker at the face
    pcol *= mix(0.6, 1.0, smoothstep(0.0, 0.35, lobe));                        // the crease between two petals
    pcol += pc * 0.25 * smoothstep(0.5, 1.0, dot(normalize(q + 1e-5), vec2(-0.6, 0.8))) * smoothstep(R * 1.15, R * 1.45, rr);  // the light from the upper left on the tips
    // a soft dark halo behind the head, so it stands off the spiral
    col *= 1.0 - 0.55 * exp(-max(pd, 0.0) / 0.035);
    col = mix(col, pc * 0.25, cover(pd, px));
    col = mix(col, pcol, cover(pd + 1.6 * px, px));

    // the face: a cream disc with a warm rim, lit from the upper left
    float fd = rr - R * 0.8;
    vec3 cream = vec3(1.0, 0.77, 0.48);
    vec3 fcol = cream * (0.82 + 0.18 * smoothstep(-0.8, 0.8, dot(q / R, vec2(-0.5, 0.7))));
    col = mix(col, vec3(0.45, 0.16, 0.04), cover(fd, px));
    col = mix(col, fcol, cover(fd + 2.0 * px, px));
    vec2 fq = q / R;   // the face in head radii

    // cheeks
    for (int s = -1; s <= 1; s += 2) {
      float cd = length((fq - vec2(0.37 * float(s), -0.12)) / vec2(1.0, 0.75)) - 0.11;
      col = mix(col, vec3(1.0, 0.3, 0.35), 0.45 * (1.0 - smoothstep(-0.05, 0.03, cd)));
    }
    // eyes: dark ovals with a white glint; a blink closes them to a line. The brows lift as they sing
    float blink = F.y, sing = S2.z;
    for (int s = -1; s <= 1; s += 2) {
      vec2 e = fq - vec2(0.22 * float(s), 0.16);
      float eh = max(0.13 * (1.0 - 0.92 * blink), 1.2 * px / R);
      float ed = sdEll(e, vec2(0.085, eh)) * R;
      col = mix(col, vec3(0.03, 0.006, 0.015), cover(ed, px));
      float gd = (length(e - vec2(-0.025, 0.045 * (1.0 - blink))) - 0.03) * R;
      col = mix(col, vec3(1.0), cover(gd, px) * (1.0 - blink));
      // the brow: a short curved stroke
      vec2 b = fq - vec2(0.22 * float(s), 0.34 + 0.06 * sing);
      b = rot(b, -0.25 * float(s) * sing);
      b.y += 1.2 * b.x * b.x;
      float bd = (length(vec2(max(abs(b.x) - 0.08, 0.0), b.y)) - 0.018) * R;
      col = mix(col, vec3(0.25, 0.08, 0.03), cover(bd, px));
    }
    // the mouth: an ellipse bent into a smile; closed it is a line, open it is dark with a tongue, an E shows teeth
    float mw = F.z, mh = F.w, bend = Mo.x, roundness = Mo.y, teeth = Mo.z;
    vec2 m = fq - vec2(0.0, -0.3 + 0.35 * mh);
    m.y -= bend * m.x * m.x;
    float md = sdEll(m, vec2(mw, mh)) * R;
    float lw = max(1.3 * px, 0.016 * R);
    float mo = cover(md - lw, px);
    vec3 plum = vec3(0.045, 0.004, 0.018);
    vec3 mcol = plum;
    float inside = cover(md, px);
    // tongue: a round pink blob low in the mouth
    float tg = length((m - vec2(0.0, -mh * 0.75)) / vec2(1.0, 0.75)) - mw * 0.55;
    mcol = mix(mcol, vec3(1.0, 0.1, 0.19), inside * (1.0 - smoothstep(-0.01, 0.01, tg)) * smoothstep(0.03, 0.08, mh));
    // top teeth for the E: a white band under the top lip
    float tb = smoothstep(mh * (1.0 - 0.55 * teeth) - 0.01, mh * (1.0 - 0.55 * teeth) + 0.01, m.y);
    mcol = mix(mcol, vec3(0.95, 0.92, 0.85), inside * tb * smoothstep(0.05, 0.25, teeth) * step(0.02, mh));
    col = mix(col, mcol, mo);
  }
  o = vec4(col, 1.0);
}`;

const FINAL_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform vec2 uRes;
uniform float uFrame, uOpacity, uExposure;
out vec4 o;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = texture(uScene, uv).rgb * uExposure;
  // a soft clip above 0.8: picture-book colours stay saturated, only the brightest petals are rolled off
  c = mix(c, 0.8 + 0.2 * (1.0 - exp(-(c - 0.8) / 0.2)), step(0.8, c));
  c = srgb(c) * uOpacity;
  c += (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0;   // ±0.5/255: no banding
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export function createScene() {
  let gl = null, W = 0, H = 0, progs = null, T = null, floatOk = false, scale = 0.5;
  const U = { head: new Float32Array(4 * NF), face: new Float32Array(4 * NF), mouth: new Float32Array(4 * NF), stem: new Float32Array(4 * NF), stem2: new Float32Array(4 * NF), petal: new Float32Array(3 * NF) };
  const st = {
    seed: 1, garden: [], voice: [], spring: M.springCreate(), spiral: {}, onset: M.onsetCreate(), prevBeats: null, lastT: null, act: 0,
    triggerLog: [], triggerEnv: [0, 0, 0], frames: 0, metrics: {}, view: null,
    kicks: 0, kicksFromEnergy: 0, squashPeak: 0, stretchPeak: 0, oPeak: 0, ePeak: 0, blinks: 0,
  };

  function compile(fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS_FULL], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); gl.deleteProgram(p); throw new Error('38 singing garden shader: ' + log); }
      gl.attachShader(p, s); gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error('38 singing garden link: ' + log); }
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
    if (!ok) { gl.deleteFramebuffer(f); gl.deleteTexture(t); throw new Error(`38 singing garden: framebuffer ${w}x${h} incomplete`); }
    return { t, f, w, h };
  }
  function freeTargets() { if (T) { gl.deleteTexture(T.scene.t); gl.deleteFramebuffer(T.scene.f); } T = null; }
  function resize(w, h) {
    if (!gl || !(w > 0 && h > 0)) return;
    if (T && W === w && H === h && T.scale === scale) return;
    freeTargets(); W = w; H = h;
    T = { scene: target(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))), scale };
  }
  function setRenderScale(s) { if (Number.isFinite(s)) { scale = Math.max(0.25, Math.min(1, s)); if (gl && W && H) { const w = W, h = H; W = 0; resize(w, h); } } return scale; }
  function init(g, { width, height, seed = 1, renderScale = 0.5 }) {
    gl = g; st.seed = Math.max(1, Math.round(+seed) || 1); scale = Math.max(0.25, Math.min(1, +renderScale || 0.5));
    floatOk = !!gl.getExtension('EXT_color_buffer_float');
    progs = { scene: compile(SCENE_FS), final: compile(FINAL_FS) };
    resize(width, height);
    reset();
  }
  function dispose() {
    if (!gl) return;
    freeTargets();
    for (const p of Object.values(progs || {})) gl.deleteProgram(p.p);
    progs = null; gl = null; W = H = 0;
  }
  function reset() {
    st.garden = M.gardenLayout(M.GARDEN.N, st.seed);
    st.voice = st.garden.map(() => ({ o: 0, e: 0 }));
    st.spring = M.springCreate(); st.spiral = { spin: M.unit(st.seed, 1) * 5 }; st.onset = M.onsetCreate();
    st.prevBeats = null; st.lastT = null;
  }

  function press(slot, holdMs = 0, now = performance.now()) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: null, quantisedTo: now, fired: false };
    st.triggerLog.push(e); if (st.triggerLog.length > 256) st.triggerLog.shift();
    return false;
  }
  function release() { return true; }

  function frame({ target = null, t, beats, bpb = 4, bpm = 120, controls: ctl = {}, now = performance.now(), kicks, beatWeight, energy }) {
    if (!gl) return;
    const fw = target ? target.width : W, fh = target ? target.height : H;
    resize(fw, fh);
    const tNow = Number.isFinite(t) ? t : now / 1000;
    const dt = st.lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, tNow - st.lastT)); st.lastT = tNow;
    const b = Number.isFinite(beats) ? beats : 0;
    const dB = st.prevBeats === null ? 0 : b - st.prevBeats;
    const jumped = st.prevBeats !== null && !(dB >= 0 && dB <= 4);
    const w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    const E = energy || { kick: 0, level: 0, bands: {} };
    const level = Number.isFinite(E.level) ? E.level : 0;
    st.act += (M.clamp01(w + (1 - w) * level * 1.6) - st.act) * (1 - Math.exp(-dt / 0.6));
    const BT = M.beatTerms(ctl.beatGain);

    // the voice: the bands (or, for stills and the box's variants, ?qaBass= / ?qaHigh= through the host's setup)
    const raw = M.bandsOf(E.bands);
    const bass = Number.isFinite(ctl.qaBass) ? M.clamp01(ctl.qaBass) : M.voiceOf(raw.bass, M.VOICE.BASS_GAIN);
    const high = Number.isFinite(ctl.qaHigh) ? M.clamp01(ctl.qaHigh) : M.voiceOf(raw.high, M.VOICE.HIGH_GAIN);

    // the kick: the clock's kicks this frame (else the beat crossing) when there is a beat; without one, the onsets
    let nk = 0;
    if (!jumped && w >= 0.5) {
      if (Array.isArray(kicks)) nk = kicks.length;
      else if (st.prevBeats !== null && Math.floor(b) > Math.floor(st.prevBeats)) nk = 1;
    }
    const fromEnergy = !jumped && M.energyOnset(st.onset, E.kick, tNow) && w < 0.5;
    let amp = 0;
    if (nk > 0) amp = BT.kick * w;
    if (fromEnergy) { amp = Math.max(amp, BT.kick * (1 - w) * M.clamp01(E.kick)); st.kicksFromEnergy++; }
    st.kicks += nk;
    if (jumped) { st.spring = M.springCreate(); }
    M.springKick(st.spring, amp);
    M.springStep(st.spring, dt);
    const squash = st.spring.x;
    st.squashPeak = Math.max(st.squashPeak, squash); st.stretchPeak = Math.max(st.stretchPeak, -squash);
    st.spiral.bps = bpm / 60; st.spiral.rate = M.spinRate(ctl.spin);
    M.spiralStep(st.spiral, dt, amp > 0 ? BT.twist * amp / Math.max(1e-6, BT.kick) : 0);

    const n = Math.min(NF, st.garden.length);
    let oNow = 0, eNow = 0, swayMid = 0;
    for (let i = 0; i < n; i++) {
      const f = st.garden[i], v = st.voice[i];
      v.o = M.follow(v.o, M.clamp01(bass * f.bassK), dt); v.e = M.follow(v.e, M.clamp01(high * f.highK), dt);
      oNow = Math.max(oNow, v.o); eNow = Math.max(eNow, v.e);
      const mouth = M.mouthShape(v.o, v.e);
      const sway = M.swayOf(b, bpb, f, st.act);
      if (f.i === 2 || n === 1) swayMid = sway;
      const head = M.headOf(f, sway, squash), stem = M.stemOf(f, head, sway, squash);
      const blink = M.blinkOf(b, f, st.seed);
      U.head.set([head.x, head.y, f.r, head.tilt], 4 * i);
      U.face.set([squash, blink, mouth.w, mouth.h], 4 * i);
      U.mouth.set([mouth.bend, mouth.roundness, mouth.teeth, f.petals], 4 * i);
      U.stem.set([stem.a[0], stem.a[1], stem.c[0], stem.c[1]], 4 * i);
      U.stem2.set([stem.b[0], stem.b[1], Math.max(v.o, v.e), f.phase + sway * 0.8], 4 * i);
      U.petal.set(M.linearOf(M.PETAL_HUES[f.hue]), 3 * i);
    }
    st.oPeak = Math.max(st.oPeak, oNow); st.ePeak = Math.max(st.ePeak, eNow);
    st.prevBeats = b;

    // ======================= draw
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f); gl.viewport(0, 0, T.scene.w, T.scene.h);
    const sp = progs.scene, su = sp.u; gl.useProgram(sp.p);
    gl.uniform2f(su.uRes, T.scene.w, T.scene.h);
    gl.uniform1f(su.uFit, Math.max(1, (16 / 9) / (T.scene.w / T.scene.h)));
    gl.uniform1f(su.uSpin, st.spiral.spin % 4096);
    gl.uniform1f(su.uHue, M.hueShiftOf(b) % 1);
    gl.uniform1f(su.uSway, swayMid * 0.6); gl.uniform1f(su.uSquash, Math.max(0, squash));
    gl.uniform1i(su.uN, n);
    gl.uniform4fv(su.uHead, U.head); gl.uniform4fv(su.uFace, U.face); gl.uniform4fv(su.uMouth, U.mouth);
    gl.uniform4fv(su.uStem, U.stem); gl.uniform4fv(su.uStem2, U.stem2); gl.uniform3fv(su.uPetal, U.petal);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null); gl.viewport(0, 0, fw, fh);
    const fp = progs.final, fu = fp.u; gl.useProgram(fp.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.scene.t); gl.uniform1i(fu.uScene, 0);
    gl.uniform2f(fu.uRes, fw, fh);
    gl.uniform1f(fu.uFrame, st.frames % 1024); gl.uniform1f(fu.uOpacity, ctl.opacity ?? 1);
    gl.uniform1f(fu.uExposure, ctl.intensity ?? 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, null); gl.useProgram(null);
    st.frames++;
    st.view = { bar: Math.floor(b / bpb), beats: b, flowers: n, squash, floatTargets: floatOk, render: [T.scene.w, T.scene.h], canvas: [fw, fh] };
    st.metrics = { act: st.act, w, kicks: st.kicks, kicksFromEnergy: st.kicksFromEnergy, squash, squashPeak: st.squashPeak, stretchPeak: st.stretchPeak,
      o: oNow, e: eNow, oPeak: st.oPeak, ePeak: st.ePeak, bass, high, flowers: n, spin: st.spiral.spin, spinRate: st.spiral.rate,
      beat: { g: BT.g, kick: BT.kick, twist: BT.twist, now: squash } };
  }

  return {
    id: '38-singing-garden', title: '38 · Singing Garden',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger() { return false; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get triggerLog() { return st.triggerLog; }, get triggerEnv() { return st.triggerEnv; },
      get frames() { return st.frames; }, get renderScale() { return scale; } },
  };
}

// macro 1 turns the spiral (a quarter of the speed … three times it); macro 2 is the light
export const MACROS = [
  { slot: 'macro1', name: 'spin', label: 'spiral slow … fast', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'intensity', label: 'intensity', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [];
export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.5, min: 0.25, max: 1 },
];
export const intensityOf = m => 0.6 + 0.8 * M.clamp01(m);
const scene = createScene();
export default {
  ...scene,
  inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL],
  pin: ['seed'], outputs: [],
  macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 1 },
};

const knobsOf = (params, names) => Object.fromEntries([['beat', params.beatKnob], ...names.map(n => [n, params[n + 'Knob']])]);
export const HOST = {
  title: '38 · Singing Garden', hudName: '38 singing garden', surface: 'garden',
  theme: { text: '#fff1e0', h3: '#ffbd29', label: '#e8dcc8', border: '#3a2a1a', button: '#140d08', on: '#3a2410', onBorder: '#ffbd29', link: '#4cbfff' },
  drop: [16, 0], lanes: ['kick'], knobs: { spin: 2 }, macroAliases: ['spin'], detail: [],
  // ?qaBass= / ?qaHigh= (0..1): hold the voice there, for stills and the box's mouth variants
  setup({ num }) {
    const qb = num('qaBass', 0, 1), qh = num('qaHigh', 0, 1);
    return () => ({ qaBass: Number.isFinite(qb) ? qb : undefined, qaHigh: Number.isFinite(qh) ? qh : undefined });
  },
  hud: (m, v) => ` · ${v.flowers} flowers · O ${m.o.toFixed(2)} E ${m.e.toFixed(2)} · bounce ${m.squash.toFixed(2)} · beat ${m.w.toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get garden() {
      const m = S.metrics || {}, v = S.view || {};
      return { act: m.act, w: m.w, kicks: m.kicks, kicksFromEnergy: m.kicksFromEnergy, squash: m.squash, squashPeak: m.squashPeak, stretchPeak: m.stretchPeak,
        o: m.o, e: m.e, oPeak: m.oPeak, ePeak: m.ePeak, bass: m.bass, high: m.high, flowers: m.flowers, beats: v.beats,
        spin: m.spin, spinRate: m.spinRate, knobs: knobsOf(params, ['spin']), controls: state.ctlNow };
    },
    comfort: { SQUASH_MAX: M.BOUNCE.CAP },
  }),
};
