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
// The twerk (RAISE < 0, its numbers in the slots the maths names in TW_SLOT): the quad's width squeezes like a card turned over, and past the half turn the crab is drawn from
// behind (the back of the shell with its own marking over a rear lobe that bounces, the legs bent wide, no eyes and
// no claws, so it costs less than the front).
// Lines carry a pixel floor and fwidth edges. The cost is per pixel (2560x1440 on the box), so the vertex shader gives
// each part a bounding box once per crab and the fragment shader evaluates a part's distances only inside it (outside,
// its fill and outline are exactly 0); the sand's ripples, which never move, are drawn once per size into a texture.
// The quads go over each other far row first (premultiplied: a near crab hides what is behind it), three times across
// (a crab at one edge shows at the other), into a float target; then a bloom chain (4 downsamples) and the final pass: the sand under it all (ripples and the tide line, lit a little by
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
// the twerk's sizes in body widths (radians for the tip), all inside BOX: at twBody 1 the body sinks by SINK, at twDrop
// 1 the rear lobe by REAR more (its lowest edge then about 0.55 below the body's centre, just under the feet's line;
// BOX.Y0 is 0.62), at twTip ±1 the shell tips by TIP round PIVOT (its far side moves about 0.13) and the lobe swings
// SWAY further to that side; the card turn's width never
// falls below CARD_FLOOR; MARK the chevron's stroke radius (2 px across on a far crab)
export const TW = { SINK: 0.08, REAR: 0.13, TIP: 0.22, SWAY: 0.06, PIVOT: 0.20, CARD_FLOOR: 0.06, MARK: 0.036 };
// how far the body travels while one pair of feet is planted (half a LEG cycle), in body widths: the feet are drawn
// sliding back by this much, so the maths' walk (LEGS.STRIDE, a whole cycle) covers it and they stay put
export const STRIDE = M.LEGS.STRIDE / 2;

const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const GEOM = `// the crab's geometry, shared by the vertex shader (each part's bounding box, once per crab) and the fragment
// shader (the distance functions, only inside those boxes)
const float PI = 3.14159265;
const float STRIDE = ${STRIDE.toFixed(3)};
vec2 rot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
// one claw, screen side sg (-1 left, +1 right): the arm from the shell, the hand, a fixed finger and the moving one
// opened by k (0 shut, 1 wide), raised by r. Two fingers in a V: the fixed one on the outer side tilts out a little,
// the moving one on the inner side swings wide; each bends toward the other at the tip, so shut they close in one point
struct ClawG { vec2 sh, el, hc, ax, inw, fo, f1, f2, mo, m1, m2; };
ClawG clawG(float sg, float k, float r, float lift) {
  ClawG g;
  g.sh = vec2(sg * 0.38, 0.04 + lift);
  g.el = vec2(sg * (0.70 + 0.06 * r), 0.16 + 0.28 * r + lift);
  g.hc = vec2(sg * (0.66 + 0.08 * r), 0.42 + 0.40 * r + lift);
  g.ax = normalize(vec2(-sg * (0.38 - 0.14 * r), 1.0));        // the hand points up and in
  g.inw = vec2(-g.ax.y, g.ax.x) * -sg;                          // across the hand, toward the crab's middle
  vec2 base = g.hc + g.ax * 0.11;
  vec2 fd = rot(g.ax, -sg * (0.06 + 0.30 * k));
  g.fo = base - g.inw * 0.05; g.f1 = g.fo + fd * 0.20; g.f2 = g.f1 + rot(fd, sg * 0.85) * 0.12;
  vec2 md = rot(g.ax, sg * (0.10 + 1.05 * k));
  g.mo = base + g.inw * 0.05; g.m1 = g.mo + md * 0.19; g.m2 = g.m1 + rot(md, -sg * 0.85) * 0.12;
  return g;
}
// leg i (0 front … 3 back) of side sg: hip, knee, foot. Pairs A (0, 2) and B (1, 3); the planted pair slides back by
// STRIDE as the body passes over it (footShiftPx, footLift in the maths)
void legG(float sg, int i, float leg, float dir, float lift, out vec2 hip, out vec2 knee, out vec2 foot) {
  float fi = float(i);
  float ph = fract(leg + ((i == 1 || i == 3) ? 0.5 : 0.0)) * 2.0;   // 0..1 swinging, 1..2 planted
  float off, up;
  if (ph < 1.0) { off = STRIDE * (smoothstep(0.0, 1.0, ph) - 0.5); up = ${M.LEGS.LIFT.toFixed(3)} * sin(PI * ph); }
  else { off = STRIDE * (1.5 - ph); up = 0.0; }
  off *= dir;
  // fanned like a spider's: the front leg (0) high and short, the back one (3) low and reaching out
  hip = vec2(sg * (0.42 - 0.04 * fi), 0.0 - 0.07 * fi + lift);
  foot = vec2(sg * (0.74 + 0.15 * fi) + off, -0.50 + up);
  knee = vec2(sg * (0.62 + 0.16 * fi), 0.20 - 0.05 * fi + lift) + vec2(0.5 * off, 0.6 * up);
}
// the eye stalk of side sg: from a on the shell to the eye at b (it bobs with the step and leans to the walk)
void eyeG(float sg, float leg, float eye, float lift, out vec2 a, out vec2 b) {
  float bob = 0.025 * sin(2.0 * PI * leg * 2.0);
  a = vec2(sg * 0.11, 0.18 + lift); b = vec2(sg * 0.15 + 0.08 * eye, 0.47 + lift + bob);
}
// ---- the twerk from behind (tw = twBack, twDrop, twTip, twBody; drawn for twBack >= 0.5). The sizes, in body widths,
// are capped so the crab stays inside the quad's box (BOX) and its part boxes: the body sinks by TW_SINK at twBody 1,
// the rear lobe by TW_REAR more at twDrop 1, and the shell tips by TW_TIP radians round a point above its centre
const float TW_SINK = ${TW.SINK.toFixed(3)}, TW_REAR = ${TW.REAR.toFixed(3)}, TW_TIP = ${TW.TIP.toFixed(3)}, TW_SWAY = ${TW.SWAY.toFixed(3)};
const vec2 TW_PIVOT = vec2(0.0, ${TW.PIVOT.toFixed(3)});
vec2 backC(float lift, vec4 tw) { return vec2(0.0, lift - TW_SINK * clamp(tw.w, 0.0, 1.0)); }
float backA(vec4 tw) { return TW_TIP * clamp(tw.z, -1.0, 1.0); }   // twTip < 0: the rear swings to the left
vec2 backToWorld(vec2 l, vec2 c, float a) { return c + TW_PIVOT + rot(l - TW_PIVOT, a); }
// leg i of side sg from behind: the foot exactly where the front's is (it does not move), the hip carried by the
// shell, the knee high and out like the front's, pushed wider and lower as the rear sinks (the legs bend with it)
void legBackG(float sg, int i, float leg, float dir, float lift, vec4 tw, out vec2 hip, out vec2 knee, out vec2 foot) {
  vec2 h0, k0; legG(sg, i, leg, dir, lift, h0, k0, foot);
  float fi = float(i), bend = max(clamp(tw.y, 0.0, 1.0), clamp(tw.w, 0.0, 1.0));
  hip = backToWorld(vec2(sg * (0.42 - 0.04 * fi), -0.07 * fi), backC(lift, tw), backA(tw));
  knee = vec2(sg * (0.64 + 0.15 * fi + 0.06 * bend), hip.y + 0.22 - 0.03 * fi - 0.08 * bend);
}
// the claw of side sg from behind: hands on knees. It comes round from the front's rest pose as the card turn ends
// (twBack 0.5 … 0.9) and rests on the second leg's knee, the hand lying on the joint with its fingers down over it,
// the arm reaching out to it from the shell, the elbow a little up; it rides down and up
// with the knee, so with the bounce
ClawG clawBackG(float sg, float leg, float dir, float lift, vec4 tw) {
  ClawG g0 = clawG(sg, ${M.CLAW.REST.toFixed(3)}, 0.0, lift), g = g0;
  vec2 hip, knee, foot; legBackG(sg, 1, leg, dir, lift, tw, hip, knee, foot);
  g.ax = normalize(vec2(sg * 0.35, -1.0));                     // the hand points down and a little out
  g.inw = vec2(-g.ax.y, g.ax.x) * -sg;
  g.hc = knee - g.ax * 0.05;                                    // the hand on the knee, its fingers over it
  g.sh = backToWorld(vec2(sg * 0.40, 0.04), backC(lift, tw), backA(tw));
  g.el = mix(g.sh, g.hc, 0.5) + vec2(0.0, 0.07);
  vec2 base = g.hc + g.ax * 0.11, fd = rot(g.ax, -sg * 0.06), md = rot(g.ax, sg * 0.10);
  g.fo = base - g.inw * 0.05; g.f1 = g.fo + fd * 0.20; g.f2 = g.f1 + rot(fd, sg * 0.85) * 0.12;
  g.mo = base + g.inw * 0.05; g.m1 = g.mo + md * 0.19; g.m2 = g.m1 + rot(md, -sg * 0.85) * 0.12;
  float e = smoothstep(0.5, 0.9, tw.x);
  g.sh = mix(g0.sh, g.sh, e); g.el = mix(g0.el, g.el, e); g.hc = mix(g0.hc, g.hc, e);
  g.ax = normalize(mix(g0.ax, g.ax, e)); g.inw = normalize(mix(g0.inw, g.inw, e));
  g.fo = mix(g0.fo, g.fo, e); g.f1 = mix(g0.f1, g.f1, e); g.f2 = mix(g0.f2, g.f2, e);
  g.mo = mix(g0.mo, g.mo, e); g.m1 = mix(g0.m1, g.m1, e); g.m2 = mix(g0.m2, g.m2, e);
  return g;
}`;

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
flat out vec4 vA, vB, vC, vD, vE;  // vE: the twerk (twBack, twDrop, twTip, twBody), 0 when not twerking
// each part's box (min x, min y, max x, max y) in body widths, grown by a margin past which its fill and outline are
// exactly 0: the fragment shader skips a part's distance functions outside its box, so the pixels do not change
flat out vec4 vLegL, vLegR, vClawL, vClawR, vEyes, vBody;
${GEOM}
vec4 grow(vec4 b, vec2 p) { return vec4(min(b.xy, p), max(b.zw, p)); }
const vec4 EMPTY = vec4(1e3, 1e3, -1e3, -1e3);
vec4 legBox(float sg, float leg, float dir, float lift) {
  vec4 b = EMPTY; vec2 h, k, f;
  for (int i = 0; i < 4; i++) { legG(sg, i, leg, dir, lift, h, k, f); b = grow(grow(grow(b, h), k), f); }
  return b;
}
vec4 legBackBox(float sg, float leg, float dir, float lift, vec4 tw) {
  vec4 b = EMPTY; vec2 h, k, f;
  for (int i = 0; i < 4; i++) { legBackG(sg, i, leg, dir, lift, tw, h, k, f); b = grow(grow(grow(b, h), k), f); }
  return b;
}
vec4 clawBox(ClawG g) {
  vec4 b = grow(grow(grow(EMPTY, g.sh), g.el), g.hc - g.ax * 0.10);
  b = grow(grow(grow(b, g.fo), g.f1), g.f2); b = grow(grow(grow(b, g.mo), g.m1), g.m2);
  return vec4(min(b.xy, g.hc - 0.16), max(b.zw, g.hc + 0.16));   // the hand: an ellipse 0.11 x 0.16 round hc
}
void main() {
  int v = int(aCorner + 0.5);
  vec2 c = vec2((v == 1 || v == 2 || v == 4) ? 1.0 : 0.0, (v == 2 || v == 4 || v == 5) ? 1.0 : 0.0);
  vec2 lp = vec2(mix(-${BOX.X.toFixed(2)}, ${BOX.X.toFixed(2)}, c.x), mix(${BOX.Y0.toFixed(2)}, ${BOX.Y1.toFixed(2)}, c.y));
  // the twerk rides in the 16 floats (the maths' interface): RAISE < 0 is −twBack, and then SPARK_L, EYE, SPARK_R are
  // twDrop, twTip, twBody; while it twerks the slots' own meanings are off: no sparks, no eye lean, no raise
  vec4 b = aB, k = aC, d = aD, tw = vec4(0.0);
  if (aD.z < 0.0) { tw = vec4(-aD.z, aC.z, aB.z, aC.w); b.z = 0.0; k.zw = vec2(0.0); d.z = 0.0; }
  float s = aA.z * uRes.y / 540.0;                       // px per body width
  float sq = 0.8 + 0.2 * min(1.0, abs(aA.w) * 1.5);      // a crab turning round narrows for a moment
  if (tw.x > 0.0) sq *= max(${TW.CARD_FLOOR.toFixed(2)}, abs(cos(PI * tw.x)));   // the twerk's card turn (never quite gone)
  vec2 P = vec2((aA.x + uShift) * uRes.x, (1.0 - aA.y) * uRes.y) + vec2(lp.x * sq, lp.y) * s;
  gl_Position = vec4(P / uRes * 2.0 - 1.0, 0.0, 1.0);
  vP = lp; vA = aA; vB = b; vC = k; vD = d; vE = tw;
  // the margin: the thickest part's radius (or its 1-px floor), the outline and its soft edge, and as much again
  float px = 0.75 * length(vec2(1.0 / (s * sq), 1.0 / s));
  float m = 2.0 * (0.06 + max(0.016, 0.8 * px) + 1.6 * px) + 0.05;
  vec4 M = vec4(-m, -m, m, m);
  float lift = b.y;
  if (tw.x >= 0.5) {
    // from behind: no eyes (their box empty, so the fragment shader never evaluates them), the claws on the knees; the
    // shell's box grown by the tip and the sink
    vLegL = legBackBox(-1.0, b.x, aA.w, lift, tw) + M; vLegR = legBackBox(1.0, b.x, aA.w, lift, tw) + M;
    vClawL = clawBox(clawBackG(-1.0, b.x, aA.w, lift, tw)) + M; vClawR = clawBox(clawBackG(1.0, b.x, aA.w, lift, tw)) + M;
    vEyes = EMPTY;
    vBody = vec4(-0.75, -0.62, 0.75, 0.46 + lift) + M;
    return;
  }
  vLegL = legBox(-1.0, b.x, aA.w, lift) + M; vLegR = legBox(1.0, b.x, aA.w, lift) + M;
  vClawL = clawBox(clawG(-1.0, k.x, d.z, lift)) + M; vClawR = clawBox(clawG(1.0, k.y, d.z, lift)) + M;
  vec2 ea, eb, fa, fb; eyeG(-1.0, b.x, b.z, lift, ea, eb); eyeG(1.0, b.x, b.z, lift, fa, fb);
  vEyes = grow(grow(grow(grow(EMPTY, ea), eb), fa), fb) + M + vec4(-0.06, -0.06, 0.06, 0.06);   // the eyes round b
  vBody = vec4(-0.6, -0.34 + lift, 0.6, 0.34 + lift) + M;   // rx ≤ 0.5 × 1.16, ry ≤ 0.32, the teeth 0.006
}`;

const CRAB_FS = `#version 300 es
precision highp float;
in vec2 vP;
flat in vec4 vA, vB, vC, vD, vE;
flat in vec4 vLegL, vLegR, vClawL, vClawR, vEyes, vBody;
uniform vec3 uShell0, uShell1, uShell2, uRim, uSpark;
uniform float uGain;
out vec4 o;
float px;   // one screen pixel in body widths (fwidth)
${GEOM}
bool inBox(vec2 p, vec4 b) { return p.x >= b.x && p.y >= b.y && p.x <= b.z && p.y <= b.w; }

float sdSeg(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - max(mix(ra, rb, h), px);        // never thinner than 2 px across
}
float sdEllipse(vec2 p, vec2 r) { float k0 = length(p / r), k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / max(k1, 1e-4); }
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
// a claw's distances: x the arm and fingers, y the hand
vec2 sdClaw(vec2 p, ClawG g) {
  vec2 hq = p - g.hc; hq = vec2(dot(hq, g.inw), dot(hq, g.ax));
  float hand = sdEllipse(hq, vec2(0.11, 0.16));
  float limb = min(sdSeg(p, g.sh, g.el, 0.044, 0.038), sdSeg(p, g.el, g.hc - g.ax * 0.10, 0.038, 0.034));
  limb = min(limb, min(sdSeg(p, g.fo, g.f1, 0.046, 0.032), sdSeg(p, g.f1, g.f2, 0.032, 0.012)));
  limb = min(limb, min(sdSeg(p, g.mo, g.m1, 0.040, 0.028), sdSeg(p, g.m1, g.m2, 0.028, 0.012)));
  return vec2(limb, hand);
}
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
// the shell from behind, in the shell's own frame l: its smooth back (no teeth), and below it the rear: two round
// cheeks (a cartoon bum, our own shapes: two ellipses joined by a smooth min) that drop on each bounce, swing to the
// tip's side and jiggle after the landing (flatter and wider while twBody, which lags, is still down and twDrop is
// already back up). dShell the shell alone, d1, d2 the cheeks, m the middle of the cleft
float sdBack(vec2 l, float shape, vec4 tw, out float dShell, out float d1, out float d2, out vec2 m) {
  float ry = mix(0.24, 0.32, shape), taper = mix(0.16, -0.10, fract(shape * 2.7));
  float rx = 0.5 * (1.0 + taper * clamp(l.y / ry, -1.0, 1.0));
  dShell = sdEllipse(l, vec2(rx, ry));
  float drop = clamp(tw.y, 0.0, 1.0), jig = clamp(tw.w, 0.0, 1.0) * (1.0 - drop);
  m = vec2(TW_SWAY * clamp(tw.z, -1.0, 1.0), -0.45 * ry - TW_REAR * drop);
  vec2 r = vec2(0.21 * (1.0 + 0.10 * jig), 0.19 * (1.0 - 0.14 * jig));
  d1 = sdEllipse(l - m + vec2(0.17, 0.0), r); d2 = sdEllipse(l - m - vec2(0.17, 0.0), r);
  return smin(dShell, smin(d1, d2, 0.03), 0.05);
}
// the crab from behind (twBack >= 0.5): legs bent wide, the back of the shell with its marking, the rear lobe. No eyes,
// no claws, no sparks: fewer distance functions than the front
vec4 backView(vec2 p, vec3 shell, float hw) {
  float dir = vA.w, leg = vB.x, lift = vB.y, light = vB.w, shape = vD.y, glint = vD.w;
  vec4 tw = vE;
  float dLeg = 1e3;
  for (int side = 0; side < 2; side++) {
    float sg = side == 0 ? -1.0 : 1.0;
    if (!inBox(p, side == 0 ? vLegL : vLegR)) continue;
    for (int i = 0; i < 4; i++) {
      vec2 hip, knee, foot; legBackG(sg, i, leg, dir, lift, tw, hip, knee, foot);
      dLeg = min(dLeg, min(sdSeg(p, hip, knee, 0.034, 0.030), sdSeg(p, knee, foot, 0.030, 0.012)));
    }
  }
  float dB = 1e3, dShell = 1e3, d1 = 1e3, d2 = 1e3, dMark = 1e3;
  vec2 l = vec2(0.0), m = vec2(0.0, -1e3);
  if (inBox(p, vBody)) {
    vec2 c = backC(lift, tw); float a = backA(tw);
    l = TW_PIVOT + rot(p - c - TW_PIVOT, -a);
    dB = sdBack(l, shape, tw, dShell, d1, d2, m);
    // the marking: a cyan chevron across the back, where the front has its eyes, so the turn reads at once
    dMark = min(sdSeg(l, vec2(-0.25, -0.02), vec2(0.0, 0.14), ${TW.MARK.toFixed(3)}, ${TW.MARK.toFixed(3)}), sdSeg(l, vec2(0.0, 0.14), vec2(0.25, -0.02), ${TW.MARK.toFixed(3)}, ${TW.MARK.toFixed(3)}));
  }
  vec3 rimC = uRim * (1.0 + 1.5 * glint);
  float aB = fill(dB);
  float rim = smoothstep(-0.02, 0.22, l.y);
  float sweep = exp(-pow((l.x - (2.0 * fract(leg) - 1.0) * 0.45) * 5.0, 2.0));
  vec3 edge = mix(shell * 1.15, rimC, rim * 0.85) * (1.0 + 1.6 * glint * sweep * rim);
  vec3 cBody = shell * aB * (0.07 + 0.12 * smoothstep(-0.25, 0.0, dB)) + edge * line(dB, hw);
  float aM = fill(dMark) * fill(dShell);
  cBody = cBody * (1.0 - aM) + uRim * 1.4 * aM;
  // the cheeks over the shell: plump (a fill brightening to their edge), each with its outline, a soft shine up and
  // out, and the cleft where the two meet, from their lower half down
  float dC = min(d1, d2), aC = fill(dC);
  vec2 q1 = l - m + vec2(0.17, 0.0), q2 = l - m - vec2(0.17, 0.0);
  float shine = exp(-dot(q1 - vec2(-0.07, 0.07), q1 - vec2(-0.07, 0.07)) / 0.003) + exp(-dot(q2 - vec2(0.07, 0.07), q2 - vec2(0.07, 0.07)) / 0.003);
  float cleft = line(d1 - d2, 0.6 * hw) * smoothstep(m.y + 0.10, m.y + 0.02, l.y);
  vec3 cCheek = shell * (0.12 + 0.22 * smoothstep(-0.14, 0.0, dC) + 0.5 * shine) + shell * 1.15 * max(line(dC, hw), cleft);
  cBody = cBody * (1.0 - aC) + cCheek * aC;
  float aLeg = fill(dLeg);
  // the claws on the knees, in front of the legs and the shell
  vec2 dL = inBox(p, vClawL) ? sdClaw(p, clawBackG(-1.0, leg, dir, lift, tw)) : vec2(1e3);
  vec2 dR = inBox(p, vClawR) ? sdClaw(p, clawBackG(1.0, leg, dir, lift, tw)) : vec2(1e3);
  float dHand = min(dL.y, dR.y), aH = fill(dHand), aL = fill(min(dL.x, dR.x));
  vec3 cClaw = shell * (0.6 * aL * (1.0 - aH) + 0.45 * aH + 1.1 * line(dHand, hw));
  float aClaw = max(aH, aL);
  vec3 col = cBody + (1.0 - aB) * shell * 0.5 * aLeg;
  float a0 = max(aB, aLeg);
  col = col * (1.0 - aClaw) + cClaw;
  return vec4(col * light * uGain, max(a0, aClaw) * 0.92);
}

void main() {
  px = max(length(fwidth(vP)) * 0.75, 1e-4);
  vec2 p = vP;
  float dir = vA.w, leg = vB.x, bounce = vB.y, eye = vB.z, light = vB.w;
  float shape = vD.y, raise = vD.z, glint = vD.w;
  vec3 shell = shellOf(vD.x);
  float lift = bounce;                       // the body and all it carries ride up; the feet stay on the sand
  float hw = max(0.016, 0.8 * px);           // outline half width: 2 px or more
  if (vE.x >= 0.5) { o = backView(p, shell, hw); return; }

  // ---------------- the legs, behind the shell: four a side (only the sides whose box holds this pixel)
  float dLeg = 1e3;
  for (int side = 0; side < 2; side++) {
    float sg = side == 0 ? -1.0 : 1.0;
    if (!inBox(p, side == 0 ? vLegL : vLegR)) continue;
    for (int i = 0; i < 4; i++) {
      vec2 hip, knee, foot; legG(sg, i, leg, dir, lift, hip, knee, foot);
      dLeg = min(dLeg, min(sdSeg(p, hip, knee, 0.034, 0.030), sdSeg(p, knee, foot, 0.030, 0.012)));
    }
  }
  // ---------------- the shell
  vec2 q = p - vec2(0.0, lift);
  float dB = inBox(p, vBody) ? sdBody(q, shape) : 1e3;
  // ---------------- the eye stalks and eyes, on top of the shell; they bob with the step and lean to the walk
  float dStalk = 1e3, dEye = 1e3, dPup = 1e3;
  if (inBox(p, vEyes)) for (int side = 0; side < 2; side++) {
    float sg = side == 0 ? -1.0 : 1.0;
    vec2 a, b; eyeG(sg, leg, eye, lift, a, b);
    dStalk = min(dStalk, sdSeg(p, a, b, 0.026, 0.020));
    dEye = min(dEye, length(p - b) - max(0.058, 1.6 * px));
    dPup = min(dPup, length(p - b - vec2(0.022 * eye, 0.012)) - 0.022);
  }
  // ---------------- the claws, in front
  vec2 dL = inBox(p, vClawL) ? sdClaw(p, clawG(-1.0, vC.x, raise, lift)) : vec2(1e3);
  vec2 dR = inBox(p, vClawR) ? sdClaw(p, clawG(1.0, vC.y, raise, lift)) : vec2(1e3);
  float dLimb = min(dL.x, dR.x), dHand = min(dL.y, dR.y);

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
  // the spark: small and white at a claw's tip, a dot and a short cross; its glow comes from the bloom alone. The
  // tip's geometry only for a claw that sparks
  for (int side = 0; side < 2; side++) {
    float s = side == 0 ? vC.z : vC.w;
    if (s <= 0.0) continue;
    ClawG g = clawG(side == 0 ? -1.0 : 1.0, side == 0 ? vC.x : vC.y, raise, lift);
    vec2 d = p - 0.5 * (g.f2 + g.m2);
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
// the sand's ripples, seen from low down: packed tighter toward the top (far), bent by noise, in patches; they never
// move, so with float targets they are drawn once per size into a texture (SAND_FS) and the final pass reads them
const NOISE = `
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float sandRip(vec2 uv, float asp, float seed) {
  float y = 1.0 - uv.y, depth = 0.35 + 0.65 * y;
  vec2 sp = vec2(uv.x * asp, y) + seed;
  float ph = (y * 0.55 + y * y * 0.45) * 46.0 / depth + 1.8 * vnoise(sp * vec2(3.0, 6.0)) + 0.6 * vnoise(sp * 11.0);
  return pow(0.5 + 0.5 * sin(ph * 6.2832), 4.0) * smoothstep(0.25, 0.75, vnoise(sp * vec2(2.5, 5.0)));
}`;
const SAND_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uSeed;
out vec4 o;
${NOISE}
void main() { vec2 uv = gl_FragCoord.xy / uRes; o = vec4(sandRip(uv, uRes.x / uRes.y, uSeed), 0.0, 0.0, 1.0); }`;
// the sand, the bloom, tone map, sRGB, dither (tex: the ripples from SAND_FS's texture, else computed here)
const FINAL_FS = tex => `#version 300 es
precision highp float;
${tex ? '#define SAND_TEX' : ''}
uniform sampler2D uScene, uB1, uB2, uB3, uB4, uSandTex;
uniform vec2 uRes, uT1, uT2, uT3, uT4;
uniform float uFrame, uBloom, uOpacity, uTime, uSeed;
uniform vec3 uSand, uFoam;
out vec4 o;
${NOISE}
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
  float y = 1.0 - uv.y, depth = 0.35 + 0.65 * y;                    // 0.35 at the top … 1 at the bottom
#ifdef SAND_TEX
  float rip = texelFetch(uSandTex, ivec2(gl_FragCoord.xy), 0).r;
#else
  float rip = sandRip(uv, asp, uSeed);
#endif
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
  const st = { seed: 1, world: null, lastT: null, frames: 0, metrics: {}, viewOut: null, pending: [], triggerLog: [], triggerEnv: [0, 0], pose: null, n: 0, twerk: 1 };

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
  function freeTargets() { if (T) for (const x of [T.scene, T.b1, T.b2, T.b3, T.b4, T.sand]) if (x) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); } T = null; }
  // the ripples once per size, one float a pixel at the final size (read texel for texel); null without float targets,
  // and the final pass then computes them itself
  function sandTarget(w, h) {
    if (!floatOk) return null;
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, w, h, 0, gl.RED, gl.FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (ok) {
      const sp = progs.sand; gl.useProgram(sp.p); gl.viewport(0, 0, w, h);
      gl.uniform2f(sp.u.uRes, w, h); gl.uniform1f(sp.u.uSeed, seedU());
      gl.bindVertexArray(fullVao); gl.disable(gl.BLEND); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null); gl.useProgram(null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, null);
    if (!ok) { gl.deleteFramebuffer(f); gl.deleteTexture(t); return null; }
    return { t, f, w, h };
  }
  const seedU = () => (st.seed % 97) * 0.37;
  // the crabs at twice the render scale (full size at the default 0.5): their outlines must stay crisp
  function resize(w, h) {
    if (!gl || !(w > 0 && h > 0)) return;
    if (T && W === w && H === h && T.scale === scale) return;
    freeTargets(); W = w; H = h;
    const gs = Math.min(1, 2 * scale), gw = Math.max(1, Math.round(w * gs)), gh = Math.max(1, Math.round(h * gs));
    const half = n => Math.max(1, n >> 1);
    const sc = target(gw, gh), b1 = target(half(gw), half(gh)), b2 = target(half(b1.w), half(b1.h)), b3 = target(half(b2.w), half(b2.h)), b4 = target(half(b3.w), half(b3.h));
    T = { scene: sc, b1, b2, b3, b4, scale, sand: sandTarget(w, h) };
  }
  function setRenderScale(s) { if (Number.isFinite(s)) { scale = Math.max(0.25, Math.min(1, s)); if (gl && W && H) { const w = W, h = H; W = 0; resize(w, h); } } return scale; }

  // twerk: the twerk's rate 0 … 2 (the host's detail, whole numbers, passed to init; a 'twerk' control overrides it)
  function init(g, { width, height, seed = 1, renderScale = 0.5, twerk = 1 }) {
    gl = g; st.seed = Math.max(1, Math.round(+seed) || 1); st.twerk = Number.isFinite(+twerk) ? Math.max(0, Math.min(2, +twerk)) : 1; scale = Math.max(0.25, Math.min(1, +renderScale || 0.5));
    floatOk = !!gl.getExtension('EXT_color_buffer_float');
    progs = { crab: compile(CRAB_VS, CRAB_FS), down: compile(VS_FULL, DOWN_FS), final: compile(VS_FULL, FINAL_FS(false)) };
    if (floatOk) Object.assign(progs, { sand: compile(VS_FULL, SAND_FS), finalTex: compile(VS_FULL, FINAL_FS(true)) });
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

  // triggers: 1 everyone turns round, 2 the wave, 3 everybody twerks (one bar, a third of the crowd)
  function press(slot, holdMs = 0, now = performance.now()) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: null, quantisedTo: now, fired: null };
    st.triggerLog.push(e); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot !== 1 && slot !== 2 && slot !== 3) { e.fired = false; return false; }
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
      const trig = { turn: false, wave: false, everybody: false };
      for (const { slot, e } of st.pending.splice(0)) { if (slot === 1) trig.turn = true; else if (slot === 2) trig.wave = true; else trig.everybody = true; e.fired = true; e.firedAt = now; }
      // audio-in's energy in the maths' terms: the bass from sub and kick, the highs from presence and air (as 29, 30)
      const E = energy || {}, bands = E.bands || {};
      const en = { kick: clamp01(E.kick), level: clamp01(E.level), bass: clamp01(((bands.sub || 0) + (bands.kick || 0)) / 2), highs: clamp01(((bands.presence || 0) + (bands.air || 0)) / 2) };
      st.world.aspect = fw / Math.max(1, fh);
      const inp = { t: tNow, dt, beats: Number.isFinite(beats) ? beats : 0, bpb, bpm: bpm > 0 ? bpm : 120, w, gain, energy: en, kicks: Array.isArray(kicks) ? kicks : [] };
      const knobs = { beat: M.beatKnobOf(gain), speed: clamp01(ctl.speed ?? 0.5), crowd: clamp01(ctl.crowd ?? 0.5), colour: clamp01(ctl.colour ?? 0.5), twerk: Number.isFinite(ctl.twerk) ? ctl.twerk : st.twerk };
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
    const fp = T.sand ? progs.finalTex : progs.final, fu = fp.u; gl.useProgram(fp.p);
    [[T.scene, 'uScene'], [T.b1, 'uB1'], [T.b2, 'uB2'], [T.b3, 'uB3'], [T.b4, 'uB4'], ...(T.sand ? [[T.sand, 'uSandTex']] : [])].forEach(([x, name], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x.t); gl.uniform1i(fu[name], i); });
    gl.uniform2f(fu.uRes, fw, fh);
    for (const [k, x] of [['uT1', T.b1], ['uT2', T.b2], ['uT3', T.b3], ['uT4', T.b4]]) gl.uniform2f(fu[k], 1 / x.w, 1 / x.h);
    gl.uniform1f(fu.uFrame, st.frames % 1024); gl.uniform1f(fu.uBloom, LIGHT.BLOOM); gl.uniform1f(fu.uOpacity, ctl.opacity ?? 1);
    gl.uniform1f(fu.uTime, tNow % 4096); gl.uniform1f(fu.uSeed, seedU());
    gl.uniform3fv(fu.uSand, SAND_SRGB); gl.uniform3fv(fu.uFoam, RIM.map(v => v * LIGHT.FOAM));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // leave the GL state as found (#85 GL rules)
    for (let i = 5; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.bindVertexArray(null); gl.useProgram(null);
    st.frames++;
    st.viewOut = { crabs: n, section: Math.floor((Number.isFinite(beats) ? beats : 0) / bpb / 16), floatTargets: floatOk, render: [T.scene.w, T.scene.h], canvas: [fw, fh] };
  }

  return {
    id: '32-crab-walk', title: '32 · Crab Walk',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger(name) { const i = ['turn', 'wave', 'everybody'].indexOf(name); return i >= 0 ? press(i + 1) : false; },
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
