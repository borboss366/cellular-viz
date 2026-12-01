// 32 · Crab Walk: the scene as a #85 module (init / resize / frame / press / release / dispose / reset, qa), hosted
// by scene-host.js with no page of its own: scene.html?s=32-crab-walk. Brief: docs/CELLULAR_VIZ_BRIEF_CRAB_WALK.md.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1):
//   reference  a beach at night under a blacklight: rows of glowing crabs shuffling sideways across wet sand, all
//              snapping their claws on the beat like a crowd clapping
//   palette    deep blue-black sand #05070f; shells in one warm hue at a time, coral #ff5a4d, hot pink #ff4fa3, amber
//              #ffb347; rim light and eyes cyan #3fe0ff. Accent: white #f4fbff, only on the spark of a snap
//   light      the crabs are the light, glowing outlines with a soft fill; the sand's faint ripples and a slow tide
//              line catch a little of their glow, so the frame is dark and never empty; far rows smaller and dimmer
//   motion     within a beat legs step and claws open and snap shut; across a bar rows drift past each other and a
//              crab here and there stops, looks, turns; across a section the hue changes and every row turns round
//   kick       the claws snap shut on the kick, a small spark at the tip; no beat: the music's own kicks snap them;
//              silence: the crabs walk slowly and the claws only sway
// Drawing: each crab is one instanced quad (four vec4s straight from the maths' pack(), the layout at the top of
// 32-crab-walk-math.mjs) whose fragment shader draws it from distance functions, front-on and walking sideways:
// eight legs behind the shell, the shell with its own seeded outline, two eye stalks, two arms and claws in front.
// Lines carry a pixel floor and fwidth edges. The quads go over each other far row first (premultiplied: a near crab
// hides what is behind it), three times across (a crab at one edge shows at the other), into a float target; then a
// bloom chain (4 downsamples) and the final pass: the sand under it all (ripples and the tide line, lit a little by
// the blurred glow), tone map, sRGB by hand, ±0.5/255 dither. Nothing about a crab is computed here.
import * as M from './32-crab-walk-math.mjs';
import { MACROS, TRIGGERS, DETAIL, HOST } from './32-crab-walk-host.mjs';
export { MACROS, TRIGGERS, DETAIL, HOST };

const L = M.LAYOUT, F = M.CRAB_FLOATS;
const hexToSrgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const toLinear = c => c.map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
const LIN = h => toLinear(hexToSrgb(h));
const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);

// the crab's quad in body widths around its body centre (y up): wide enough for the feet and a raised claw
const BOX = { X: 1.25, Y0: -0.62, Y1: 1.3 };
// how far the body travels while one pair of feet is planted (half a LEG cycle), in body widths: the feet are drawn
// sliding back by this much, so the maths' walk (LEGS.STRIDE, a whole cycle) covers it and they stay put
export const STRIDE = M.LEGS.STRIDE / 2;

const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const CRAB_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aA;   // x, y, size, dir
layout(location = 1) in vec4 aB;   // leg, bounce, eye, light
layout(location = 2) in vec4 aC;   // clawL, clawR, sparkL, sparkR
layout(location = 3) in vec4 aD;   // hue, shape, raise, glint
layout(location = 4) in float aCorner;
uniform vec2 uRes;
uniform float uShift;              // -1, 0, +1 frame widths: the wrap
out vec2 vP;                       // body widths from the body's rest centre, y up
flat out vec4 vA, vB, vC, vD;
void main() {
  int v = int(aCorner + 0.5);
  vec2 c = vec2((v == 1 || v == 2 || v == 4) ? 1.0 : 0.0, (v == 2 || v == 4 || v == 5) ? 1.0 : 0.0);
  vec2 lp = vec2(mix(-${BOX.X.toFixed(2)}, ${BOX.X.toFixed(2)}, c.x), mix(${BOX.Y0.toFixed(2)}, ${BOX.Y1.toFixed(2)}, c.y));
  float s = aA.z * uRes.y / 540.0;                       // px per body width
  float sq = 0.8 + 0.2 * min(1.0, abs(aA.w) * 1.5);      // a crab turning round narrows for a moment
  vec2 P = vec2((aA.x + uShift) * uRes.x, (1.0 - aA.y) * uRes.y) + vec2(lp.x * sq, lp.y) * s;
  gl_Position = vec4(P / uRes * 2.0 - 1.0, 0.0, 1.0);
  vP = lp; vA = aA; vB = aB; vC = aC; vD = aD;
}`;

const CRAB_FS = `#version 300 es
precision highp float;
in vec2 vP;
flat in vec4 vA, vB, vC, vD;
uniform vec3 uShell0, uShell1, uShell2, uRim, uSpark;
uniform float uGain;
out vec4 o;
const float PI = 3.14159265;
const float STRIDE = ${STRIDE.toFixed(3)};
float px;   // one screen pixel in body widths (fwidth)

float sdSeg(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - max(mix(ra, rb, h), px);        // never thinner than 2 px across
}
float sdEllipse(vec2 p, vec2 r) { float k0 = length(p / r), k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / max(k1, 1e-4); }
vec2 rot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
float fill(float d) { return 1.0 - smoothstep(-0.75 * px, 0.75 * px, d); }
float line(float d, float hw) { return 1.0 - smoothstep(hw - 0.75 * px, hw + 0.75 * px, abs(d)); }
vec3 shellOf(float h) { h = clamp(h, 0.0, 1.0); return h < 0.5 ? mix(uShell0, uShell1, h * 2.0) : mix(uShell1, uShell2, h * 2.0 - 1.0); }

// the shell: an ellipse tapered top to bottom, its rim scalloped; the crab's own SHAPE sets all three
float sdBody(vec2 q, float shape) {
  float ry = mix(0.24, 0.32, shape), taper = mix(0.16, -0.10, fract(shape * 2.7));
  float rx = 0.5 * (1.0 + taper * clamp(q.y / ry, -1.0, 1.0));
  float d = sdEllipse(q, vec2(rx, ry));
  float bumps = 5.0 + floor(shape * 4.0), ang = atan(q.y, abs(q.x));
  return d - 0.006 * sin(ang * bumps * 2.0) * smoothstep(-0.05, 0.12, q.y);   // the front edge's teeth, on top
}

// one claw, screen side sg (-1 left, +1 right): the arm from the shell, the hand, a fixed finger and the moving one
// opened by k (0 shut, 1 wide), raised by r; returns (arm + fingers, hand) distances and the spark's point
struct Claw { float limb; float hand; vec2 tip; };
Claw claw(vec2 p, float sg, float k, float r, float lift) {
  vec2 sh = vec2(sg * 0.38, 0.04 + lift);
  vec2 el = vec2(sg * (0.70 + 0.06 * r), 0.16 + 0.28 * r + lift);
  vec2 hc = vec2(sg * (0.66 + 0.08 * r), 0.42 + 0.40 * r + lift);
  vec2 ax = normalize(vec2(-sg * (0.38 - 0.14 * r), 1.0));      // the hand points up and in
  vec2 inw = vec2(-ax.y, ax.x) * -sg;                           // across the hand, toward the crab's middle
  vec2 hq = p - hc; hq = vec2(dot(hq, inw), dot(hq, ax));
  float hand = sdEllipse(hq, vec2(0.11, 0.16));
  float limb = min(sdSeg(p, sh, el, 0.044, 0.038), sdSeg(p, el, hc - ax * 0.10, 0.038, 0.034));
  vec2 base = hc + ax * 0.11;
  // two fingers in a V: the fixed one on the outer side tilts out a little, the moving one on the inner side swings
  // wide; each bends toward the other at the tip, so shut they close into one point
  vec2 fo = base - inw * 0.05, fd = rot(ax, -sg * (0.06 + 0.30 * k));
  vec2 f1 = fo + fd * 0.20, f2 = f1 + rot(fd, sg * 0.85) * 0.12;
  vec2 mo = base + inw * 0.05, md = rot(ax, sg * (0.10 + 1.05 * k));
  vec2 m1 = mo + md * 0.19, m2 = m1 + rot(md, -sg * 0.85) * 0.12;
  limb = min(limb, min(sdSeg(p, fo, f1, 0.046, 0.032), sdSeg(p, f1, f2, 0.032, 0.012)));
  limb = min(limb, min(sdSeg(p, mo, m1, 0.040, 0.028), sdSeg(p, m1, m2, 0.028, 0.012)));
  Claw c; c.limb = limb; c.hand = hand; c.tip = 0.5 * (f2 + m2); return c;
}

void main() {
  px = max(length(fwidth(vP)) * 0.75, 1e-4);
  vec2 p = vP;
  float dir = vA.w, leg = vB.x, bounce = vB.y, eye = vB.z, light = vB.w;
  float shape = vD.y, raise = vD.z, glint = vD.w;
  vec3 shell = shellOf(vD.x);
  float lift = bounce;                       // the body and all it carries ride up; the feet stay on the sand
  float hw = max(0.016, 0.8 * px);           // outline half width: 2 px or more

  // ---------------- the legs, behind the shell: four a side, pairs A (0, 2) and B (1, 3)
  float dLeg = 1e3;
  for (int side = 0; side < 2; side++) {
    float sg = side == 0 ? -1.0 : 1.0;
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float ph = fract(leg + ((i == 1 || i == 3) ? 0.5 : 0.0)) * 2.0;   // 0..1 swinging, 1..2 planted
      float off, up;
      if (ph < 1.0) { off = STRIDE * (smoothstep(0.0, 1.0, ph) - 0.5); up = ${M.LEGS.LIFT.toFixed(3)} * sin(PI * ph); }   // footShiftPx, footLift
      else { off = STRIDE * (1.5 - ph); up = 0.0; }
      off *= dir;
      // fanned like a spider's: the front leg (0) high and short, the back one (3) low and reaching out
      vec2 hip = vec2(sg * (0.42 - 0.04 * fi), 0.0 - 0.07 * fi + lift);
      vec2 foot = vec2(sg * (0.74 + 0.15 * fi) + off, -0.50 + up);
      vec2 knee = vec2(sg * (0.62 + 0.16 * fi), 0.20 - 0.05 * fi + lift) + vec2(0.5 * off, 0.6 * up);
      dLeg = min(dLeg, min(sdSeg(p, hip, knee, 0.034, 0.030), sdSeg(p, knee, foot, 0.030, 0.012)));
    }
  }
  // ---------------- the shell
  vec2 q = p - vec2(0.0, lift);
  float dB = sdBody(q, shape);
  // ---------------- the eye stalks and eyes, on top of the shell; they bob with the step and lean to the walk
  float bob = 0.025 * sin(2.0 * PI * leg * 2.0);
  float dStalk = 1e3, dEye = 1e3, dPup = 1e3;
  for (int side = 0; side < 2; side++) {
    float sg = side == 0 ? -1.0 : 1.0;
    vec2 a = vec2(sg * 0.11, 0.18 + lift), b = vec2(sg * 0.15 + 0.08 * eye, 0.47 + lift + bob);
    dStalk = min(dStalk, sdSeg(p, a, b, 0.026, 0.020));
    dEye = min(dEye, length(p - b) - max(0.058, 1.6 * px));
    dPup = min(dPup, length(p - b - vec2(0.022 * eye, 0.012)) - 0.022);
  }
  // ---------------- the claws, in front
  Claw cl = claw(p, -1.0, vC.x, raise, lift), cr = claw(p, 1.0, vC.y, raise, lift);
  float dLimb = min(cl.limb, cr.limb), dHand = min(cl.hand, cr.hand);

  // ---------------- light, front to back: claws over the shell over the legs (premultiplied)
  vec3 rimC = uRim * (1.0 + 1.5 * glint);
  // claws: the hand as an outline with a soft fill, arm and fingers as solid glowing strokes
  float aH = fill(dHand), aL = fill(dLimb);
  // the snapping claw lights up with its spark (its own pixels only), so the snap reads at a far row's size
  float flare = 1.0 + 0.6 * (p.x < 0.0 ? vC.z : vC.w);
  vec3 cClaw = shell * flare * (0.6 * aL * (1.0 - aH) + 0.45 * aH + 1.1 * line(dHand, hw));
  float aClaw = max(aH, aL);
  // the shell: soft fill brightening to the edge, the outline cyan on its upper rim (the light from above), a ridge
  float aB = fill(dB);
  float rim = smoothstep(-0.02, 0.22, q.y);
  float sweep = exp(-pow((q.x - (2.0 * fract(leg) - 1.0) * 0.45) * 5.0, 2.0));      // the glint runs along the rim
  vec3 edge = mix(shell * 1.15, rimC, rim * 0.85) * (1.0 + 1.6 * glint * sweep * rim);
  vec3 cBody = shell * aB * (0.07 + 0.12 * smoothstep(-0.25, 0.0, dB)) + edge * line(dB, hw) + shell * 0.28 * line(dB + 0.085, 0.7 * hw) * aB;
  // stalks and eyes sit on the shell
  float aS = fill(dStalk), aE = fill(dEye);
  cBody = cBody * (1.0 - max(aS, aE)) + shell * 0.6 * aS * (1.0 - aE) + uRim * 1.7 * aE * (1.0 - 0.85 * fill(dPup));
  float aBody = max(aB, max(aS, aE));
  vec3 cLeg = shell * 0.5 * fill(dLeg);
  float aLeg = fill(dLeg);
  vec3 col = cClaw + (1.0 - aClaw) * (cBody + (1.0 - aBody) * cLeg);
  float alpha = max(aClaw, max(aBody, aLeg));
  // the spark: small and white at a claw's tip, a dot and a short cross; its glow comes from the bloom alone
  for (int side = 0; side < 2; side++) {
    float s = side == 0 ? vC.z : vC.w;
    if (s <= 0.0) continue;
    vec2 d = p - (side == 0 ? cl.tip : cr.tip);
    float r = 0.022 + 0.022 * s;
    float dot_ = exp(-dot(d, d) / (r * r));
    float cross = (fill(abs(d.y) - 0.6 * px) * fill(abs(d.x) - 2.2 * r) + fill(abs(d.x) - 0.6 * px) * fill(abs(d.y) - 2.2 * r)) * 0.5;
    col += uSpark * s * (2.2 * dot_ + 0.8 * cross);
  }
  o = vec4(col * light * uGain, alpha * 0.92);
}`;

// bloom: the dual-Kawase style downsample of 31 Gauge Lattice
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
// the sand, the bloom, tone map, sRGB, dither
const FINAL_FS = `#version 300 es
precision highp float;
uniform sampler2D uScene, uB1, uB2, uB3, uB4;
uniform vec2 uRes, uT1, uT2, uT3, uT4;
uniform float uFrame, uBloom, uOpacity, uTime, uSeed;
uniform vec3 uSand, uFoam;
out vec4 o;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
vec3 tent(sampler2D t, vec2 uv, vec2 h) {
  return 0.25 * (texture(t, uv + vec2(-h.x, -h.y)).rgb + texture(t, uv + vec2(h.x, -h.y)).rgb + texture(t, uv + vec2(-h.x, h.y)).rgb + texture(t, uv + vec2(h.x, h.y)).rgb);
}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / uRes.y;
  vec3 b3 = tent(uB3, uv, uT3), b4 = tent(uB4, uv, uT4);
  vec3 c = texture(uScene, uv).rgb + uBloom * (0.4 * tent(uB1, uv, uT1) + 0.3 * tent(uB2, uv, uT2) + 0.2 * b3 + 0.1 * b4);
  // the sand seen from low down: ripples packed tighter toward the top (far), bent by noise; never moving
  float y = 1.0 - uv.y, depth = 0.35 + 0.65 * y;                    // 0.35 at the top … 1 at the bottom
  vec2 sp = vec2(uv.x * asp, y) + uSeed;
  float ph = (y * 0.55 + y * y * 0.45) * 46.0 / depth + 1.8 * vnoise(sp * vec2(3.0, 6.0)) + 0.6 * vnoise(sp * 11.0);
  float rip = pow(0.5 + 0.5 * sin(ph * 6.2832), 4.0) * smoothstep(0.25, 0.75, vnoise(sp * vec2(2.5, 5.0)));   // in patches
  // the tide line: a slow, wavy edge of wet sand that comes and goes over minutes; below it the sand is wet
  float tide = 0.30 + 0.05 * sin(uTime * 0.045 + uv.x * 2.3 + uSeed) + 0.025 * sin(uTime * 0.11 - uv.x * 6.1);
  float wet = smoothstep(tide - 0.01, tide + 0.05, y);
  float foam = exp(-pow((y - tide) / 0.006, 2.0)) * (0.5 + 0.5 * vnoise(vec2(uv.x * asp * 18.0, uTime * 0.2)));
  // the glow the sand catches: the crabs' blurred light on the ripples' crests, more on the wet sand
  vec3 glow = 0.6 * b3 + 0.4 * b4;
  c += glow * (0.06 + 0.5 * rip * (0.4 + 0.6 * wet)) * depth + uFoam * foam;
  c = srgb(aces(c));
  c = c + uSand * (0.8 + 1.8 * rip * depth - 0.2 * wet) * (1.0 - c);   // the blue-black sand under it all
  c *= uOpacity;
  c += (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0;   // ±0.5/255: no banding
  o = vec4(max(c, 0.0), 1.0);
}`;

// light levels (linear, before the tone map)
const LIGHT = { CRAB: 1.0, BLOOM: 0.5, SPARK: 1.6, FOAM: 0.03 };
const SAND_SRGB = hexToSrgb(M.PALETTE.SAND), SAND_LIN = toLinear(SAND_SRGB);
const SHELLS = M.PALETTE.SHELLS.map(LIN), RIM = LIN(M.PALETTE.RIM), SPARK = LIN(M.PALETTE.SPARK);

export function createScene() {
  let gl = null, W = 0, H = 0, progs = null, T = null, floatOk = false, scale = 0.5;
  let inst = null, cornerBuf = null, fullVao = null;
  const data = new Float32Array(M.CROWD.MAX * F);
  const st = { seed: 1, world: null, lastT: null, frames: 0, metrics: {}, viewOut: null, pending: [], triggerLog: [], triggerEnv: [0, 0], pose: null, n: 0 };

  function compile(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); gl.deleteProgram(p); throw new Error('32 crab walk shader: ' + log); }
      gl.attachShader(p, s); gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error('32 crab walk link: ' + log); }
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
    if (!ok) { gl.deleteFramebuffer(f); gl.deleteTexture(t); throw new Error(`32 crab walk: framebuffer ${w}x${h} incomplete`); }
    return { t, f, w, h };
  }
  function freeTargets() { if (T) for (const x of [T.scene, T.b1, T.b2, T.b3, T.b4]) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); } T = null; }
  // the crabs at twice the render scale (full size at the default 0.5): their outlines must stay crisp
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

  function init(g, { width, height, seed = 1, renderScale = 0.5 }) {
    gl = g; st.seed = Math.max(1, Math.round(+seed) || 1); scale = Math.max(0.25, Math.min(1, +renderScale || 0.5));
    floatOk = !!gl.getExtension('EXT_color_buffer_float');
    progs = { crab: compile(CRAB_VS, CRAB_FS), down: compile(VS_FULL, DOWN_FS), final: compile(VS_FULL, FINAL_FS) };
    cornerBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 1, 2, 3, 4, 5]), gl.STATIC_DRAW);
    const buf = gl.createBuffer(), vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, 4, 0); gl.vertexAttribDivisor(4, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 4; k++) { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 4, gl.FLOAT, false, F * 4, k * 16); gl.vertexAttribDivisor(k, 1); }
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    inst = { buf, vao }; fullVao = gl.createVertexArray();
    st.world = M.crowdCreate(st.seed);
    resize(width, height);
    reset();
  }
  function dispose() {
    if (!gl) return;
    freeTargets();
    for (const p of Object.values(progs || {})) gl.deleteProgram(p.p);
    if (inst) { gl.deleteBuffer(inst.buf); gl.deleteVertexArray(inst.vao); }
    if (fullVao) gl.deleteVertexArray(fullVao);
    if (cornerBuf) gl.deleteBuffer(cornerBuf);
    progs = inst = fullVao = cornerBuf = null; gl = null; W = H = 0;
  }
  // Play pressed (or a new slot): the beat's bookkeeping starts clean; the crowd keeps walking
  function reset() { st.lastT = null; st.pending = []; }

  // triggers: 1 everyone turns round, 2 the wave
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
    const tNow = Number.isFinite(t) ? t : now / 1000;
    const dt = st.lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, tNow - st.lastT)); st.lastT = tNow;
    const gain = Number.isFinite(ctl.beatGain) ? ctl.beatGain : 1;
    const w = Number.isFinite(beatWeight) ? clamp01(beatWeight) : 1;
    let n;
    if (st.pose) {
      // qa: a given packed buffer in place of the maths (the stills of one crab)
      n = Math.min(st.pose.n, M.CROWD.MAX); data.set(st.pose.data.subarray(0, n * F));
      st.metrics = { crabs: n, posed: true };
    } else {
      const trig = { turn: false, wave: false };
      for (const { slot, e } of st.pending.splice(0)) { if (slot === 1) trig.turn = true; else trig.wave = true; e.fired = true; e.firedAt = now; }
      // audio-in's energy in the maths' terms: the bass from sub and kick, the highs from presence and air (as 29, 30)
      const E = energy || {}, bands = E.bands || {};
      const en = { kick: clamp01(E.kick), level: clamp01(E.level), bass: clamp01(((bands.sub || 0) + (bands.kick || 0)) / 2), highs: clamp01(((bands.presence || 0) + (bands.air || 0)) / 2) };
      st.world.aspect = fw / Math.max(1, fh);
      const inp = { t: tNow, dt, beats: Number.isFinite(beats) ? beats : 0, bpb, bpm: bpm > 0 ? bpm : 120, w, gain, energy: en, kicks: Array.isArray(kicks) ? kicks : [] };
      const knobs = { beat: M.beatKnobOf(gain), speed: clamp01(ctl.speed ?? 0.5), crowd: clamp01(ctl.crowd ?? 0.5), colour: clamp01(ctl.colour ?? 0.5) };
      st.metrics = { ...M.worldStep(st.world, inp, knobs, trig) };
      n = M.pack(st.world, data);
    }
    st.n = n;
    st.metrics.beat = { g: gain };

    // ======================= draw
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f); gl.viewport(0, 0, T.scene.w, T.scene.h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (n > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, inst.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * F); gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);   // premultiplied: near rows over far
      const cp = progs.crab, cu = cp.u; gl.useProgram(cp.p);
      gl.uniform2f(cu.uRes, T.scene.w, T.scene.h);
      gl.uniform3fv(cu.uShell0, SHELLS[0]); gl.uniform3fv(cu.uShell1, SHELLS[1]); gl.uniform3fv(cu.uShell2, SHELLS[2]);
      gl.uniform3fv(cu.uRim, RIM); gl.uniform3fv(cu.uSpark, SPARK.map(v => v * LIGHT.SPARK));
      gl.uniform1f(cu.uGain, LIGHT.CRAB * (ctl.intensity ?? 1));
      gl.bindVertexArray(inst.vao);
      // the wrap: every crab once where it is and once a frame-width to each side; only what lands on screen is shaded
      for (const shift of [-1, 0, 1]) { gl.uniform1f(cu.uShift, shift); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n); }
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(fullVao);
    const dp = progs.down; gl.useProgram(dp.p); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(dp.u.uSrc, 0);
    for (const [src, dst] of [[T.scene, T.b1], [T.b1, T.b2], [T.b2, T.b3], [T.b3, T.b4]]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, dst.w, dst.h);
      gl.bindTexture(gl.TEXTURE_2D, src.t);
      gl.uniform2f(dp.u.uDst, dst.w, dst.h); gl.uniform2f(dp.u.uSrcTexel, 1 / src.w, 1 / src.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null); gl.viewport(0, 0, fw, fh);
    const fp = progs.final, fu = fp.u; gl.useProgram(fp.p);
    [[T.scene, 'uScene'], [T.b1, 'uB1'], [T.b2, 'uB2'], [T.b3, 'uB3'], [T.b4, 'uB4']].forEach(([x, name], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x.t); gl.uniform1i(fu[name], i); });
    gl.uniform2f(fu.uRes, fw, fh);
    for (const [k, x] of [['uT1', T.b1], ['uT2', T.b2], ['uT3', T.b3], ['uT4', T.b4]]) gl.uniform2f(fu[k], 1 / x.w, 1 / x.h);
    gl.uniform1f(fu.uFrame, st.frames % 1024); gl.uniform1f(fu.uBloom, LIGHT.BLOOM); gl.uniform1f(fu.uOpacity, ctl.opacity ?? 1);
    gl.uniform1f(fu.uTime, tNow % 4096); gl.uniform1f(fu.uSeed, (st.seed % 97) * 0.37);
    gl.uniform3fv(fu.uSand, SAND_SRGB); gl.uniform3fv(fu.uFoam, RIM.map(v => v * LIGHT.FOAM));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // leave the GL state as found (#85 GL rules)
    for (let i = 4; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.bindVertexArray(null); gl.useProgram(null);
    st.frames++;
    st.viewOut = { crabs: n, section: Math.floor((Number.isFinite(beats) ? beats : 0) / bpb / 16), floatTargets: floatOk, render: [T.scene.w, T.scene.h], canvas: [fw, fh] };
  }

  return {
    id: '32-crab-walk', title: '32 · Crab Walk',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger(name) { const i = ['turn', 'wave'].indexOf(name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return st.viewOut; }, get metrics() { return st.metrics; }, get triggerLog() { return st.triggerLog; }, get triggerEnv() { return st.triggerEnv; },
      get world() { return st.world; }, get frames() { return st.frames; }, get renderScale() { return scale; },
      // stills: draw this packed buffer (CRAB_FLOATS a crab, LAYOUT) in place of the maths until pose(null)
      pose(buf, n) { st.pose = buf ? { data: buf instanceof Float32Array ? buf : new Float32Array(buf), n: Math.max(0, n | 0) } : null; return !!st.pose; } },
  };
}

const scene = createScene();
export default {
  ...scene,
  inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL],
  pin: ['seed'], outputs: [],
  macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 1 },
};
