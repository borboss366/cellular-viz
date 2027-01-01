// 47 · Tiger in the Leaves: a #85 module (init / resize / frame / press / release / dispose / reset, qa), hosted by
// scene-host.js with no page of its own: scene.html?s=47-tiger-leaves. Its adapter is the HOST export at the end.
// three.js r187 (npm three@0.187.0), the copy vendored flat in experiments/vendor/ by 42; nothing fetched, no add-ons.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1; the user's brief of 24 Dec):
//   reference  a naive night-jungle painting: huge flat leaves fill the frame, layered like a collage; something moves
//              behind them, eyes open in the gaps, and on the drop a tiger walks out across the picture. Our own
//              leaves and tiger, nothing copied
//   palette    true black gaps; deep greens #0e2a1c … #2f7a4a; a few russet leaves #8a3b1e; the accent, the tiger's
//              orange #e8862a (cream #e6d2a8 under it) and its amber eyes #ffc23d: orange belongs to the tiger only
//   light      a cool moon from above: a pale band #9cc7c4 on each leaf's upper edge, the half facing it the lighter
//              tone; each layer darker than the one in front of it
//   motion     beat: the kick pushes the leaves from one place outwards (the place moves each kick), they spring back;
//              bar: a gust crosses, eyes open, blink and close in the gaps; section: a striped flank passes in the
//              verse, the leaves close in on the build, the tiger crosses on the drop (and every 32 bars at least),
//              stops on its fourth bar, looks at the room, walks on
//   kick       a push through the leaves: movement, never light. No beat: the music's own kicks push, the leaves sway,
//              the rain falls, a flank passes now and then
// Drawing: one three.js scene into a 4x multisampled half-float target at the render scale (?renderScale=, default
// 0.5): every leaf one instance of one card (a 10-row strip, its outline cut in the fragment shader with
// alpha-to-coverage: no blending, no sort, one draw); the tiger a card of its own at its depth among the layers, a 2D
// distance field with jointed legs (two-bone IK, the paws planted); the eyes and the drips small cards. Then the final
// pass: the rain (slanted soft streaks in screen space, 2.5 lines of a 540-line frame wide at least), the vignette,
// sRGB by hand, ±0.5/255 dither.
// Colour: the working space is three's linear sRGB; no tone mapping (the flat painted colours are kept as they are);
// the output colour space is sRGB, encoded by hand in the final pass (three encodes only when it draws to the canvas).
// The canvas is opaque (the host's context: alpha false).
import {
  WebGLRenderer, WebGLRenderTarget, Scene, PerspectiveCamera, Mesh, InstancedMesh,
  BufferGeometry, Float32BufferAttribute, InstancedBufferAttribute, PlaneGeometry, ShaderMaterial, Color, Matrix4, Vector2, Vector3, Quaternion,
  LinearFilter, DynamicDrawUsage, REVISION,
} from './vendor/three.module.js';
import { trackGL, makeTargets, floatTargets, finalPass, compileGuard, HASH12, DITHER } from './host/three-kit.js';
import * as M from './47-tiger-leaves-math.mjs';
import { partsOf, makePlaceholder } from './47-tiger-placeholder.mjs';

export const THREE_REVISION = '187';

const lin = hex => { const c = new Color(hex); return [c.r, c.g, c.b]; };
const PAL = {
  g0: lin('#0e2a1c'), g1: lin('#1d5236'), g2: lin('#2f7a4a'), rib: lin('#5f9e6e'), moon: lin('#9cc7c4'),
  r0: lin('#8a3b1e'), r1: lin('#5a2412'), orange: lin('#e8862a'), cream: lin('#e6d2a8'), amber: lin('#ffc23d'),
};
const SIL_GREY = new Color(0.216, 0.216, 0.216);   // the stride sheet's grey (sRGB 0.5)
const v3 = a => `vec3(${a.map(x => x.toFixed(5)).join(',')})`;

// ---------------------------------------------------------------- the leaves
const LEAF_VS = `
attribute vec4 aLeaf;   // kind, tone, russet, light
attribute vec4 aDyn;    // bend, up, seed (spare), tremble
attribute vec2 aSize;   // half width, length
uniform float uTime;
varying vec2 vQ; varying vec4 vLeaf; varying vec4 vDyn; varying vec2 vSize;
void main() {
  float u = position.y, s = position.x;
  vec2 p = vec2(s * aSize.x, u * aSize.y);
  // the leaf bends along its length (more at the tip); the hats' tremble is a small quick shake of the tip
  float b = aDyn.x * u + aDyn.w * 0.06 * sin(uTime * 37.0 + aDyn.z) * u * u;
  float c = cos(b), sn = sin(b);
  p = vec2(c * p.x - sn * p.y, sn * p.x + c * p.y);
  vQ = vec2(s, u); vLeaf = aLeaf; vDyn = aDyn; vSize = aSize;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(p, 0.0, 1.0);
}`;
const LEAF_FS = `
varying vec2 vQ; varying vec4 vLeaf; varying vec4 vDyn; varying vec2 vSize;
const float PI = 3.14159265;
// signed distance (world units, < 0 inside) of the leaf's outline, and its half-width profile w (0..1 of the card) at u
float leafD(int kind, vec2 q, float hw, float L, out float wq) {
  float s = q.x, u = q.y, as = abs(s), d;
  wq = 1.0;
  if (kind == 1) {   // fan palm: a stalk, then a fan of stiff fingers split towards their ends
    vec2 P = vec2(s * hw, u * L), c = vec2(0.0, 0.3 * L), Q = P - c;
    float r = length(Q) / (0.7 * L), th = atan(Q.x, Q.y);
    float N = 11.0, k = (th + 1.25) / 2.5 * N, f = abs(fract(k) - 0.5);
    float fw = 0.5 - 0.42 * smoothstep(0.3, 1.0, r);
    float dr = (r - (1.0 - 0.08 * f * f)) * 0.7 * L, df = (f - fw) * (2.5 / N) * max(r, 0.05) * 0.7 * L, dth = (abs(th) - 1.25) * r * 0.7 * L;
    d = max(max(dr, df), dth);
    d = max(d, -(0.22 - r) * 0.7 * L) ;
    d = min(d, max(abs(P.x) - 0.022 * L, P.y - 0.32 * L));   // the stalk
    wq = 0.0;
    return d;
  }
  float w;
  if (kind == 0) w = 0.95 * pow(max(sin(PI * clamp(u * 1.03, 0.0, 1.0)), 0.0), 0.45);              // banana
  else if (kind == 2) w = 0.97 * pow(max(sin(PI * clamp((u - 0.1) / 0.9, 0.0, 1.0)), 0.0), 0.6);   // monstera
  else if (kind == 3) w = 0.95 * pow(max(1.0 - u, 0.0), 0.7);                                          // sword grass
  else if (kind == 4) w = 0.95 * pow(max(sin(PI * u), 0.0), 0.75);                                    // fern
  else { float v = clamp((u - 0.12) / 0.88, 0.0, 1.0); w = sqrt(max(0.0, 1.0 - pow(2.0 * v - 1.0, 2.0))) * (1.0 - 0.25 * v); }   // round
  // a stalk under the blade (all but the grass)
  if (kind != 3) w = max(w, 0.07 * step(u, 0.16));
  wq = w;
  d = (as - w) * hw;
  d = max(d, max(-u * L, (u - 1.0) * L));
  if (kind == 2) {   // monstera: slits from the edge
    float k = fract(u * 6.0 + as * 0.9);
    if (as > 0.38 * w && u > 0.2) d = max(d, -(abs(k - 0.5) * L / 6.0 - 0.03 * L / 6.0 * 4.0));
  } else if (kind == 4) {   // fern: leaflets with gaps between
    float k = fract(u * 15.0 - as * 0.7);
    if (as > 0.08) d = max(d, -(0.16 - abs(k - 0.82)) * L / 15.0 * 2.0);
  }
  return d;
}
void main() {
  int kind = int(vLeaf.x + 0.5);
  float hw = vSize.x, L = vSize.y, wq;
  float d = leafD(kind, vQ, hw, L, wq);
  float px = max(fwidth(d), 1e-5);
  float a = clamp(0.5 - d / px, 0.0, 1.0);
  if (a <= 0.0) discard;
  // two flat tones either side of the midrib, a pale midrib, a cool moonlit band on the upper edge
  vec3 g = mix(${v3(PAL.g1)}, ${v3(PAL.g2)}, vLeaf.y);
  vec3 r = mix(${v3(PAL.r1)}, ${v3(PAL.r0)}, vLeaf.y);
  vec3 base = mix(g, r, vLeaf.z);
  float sideK = vQ.x * vDyn.y > 0.0 ? 1.12 : 0.4;   // the half that faces the moon is the lighter one
  if (kind == 4 && vLeaf.z < 0.5) base = ${v3(PAL.g2)} * 1.15;   // ferns a lighter, lacier green, so they read against the broad leaves
  vec3 col = base * sideK;
  // lines at least 2 pixels wide, their edges smoothed over a pixel (a hard edge breaks into dots at this size)
  float fx = max(fwidth(vQ.x * hw), 1e-5), ribW = max(0.014 * L, 1.0 * fx);
  float rib = (1.0 - smoothstep(ribW - fx, ribW + fx, abs(vQ.x * hw))) * step(0.02, vQ.y);
  if (kind != 1 && kind != 3) col = mix(col, mix(${v3(PAL.rib)}, ${v3(PAL.r0)} * 1.4, vLeaf.z) * 0.8, rib);
  // the moon on the outline only (not on the cuts): the upper half's edge, thin
  float dOut = (abs(vQ.x) - wq) * hw, band = max(0.013 * L, 2.5 * px);
  float moonK = (1.0 - smoothstep(band - px, band + px, -dOut)) * smoothstep(0.08, 0.16, vQ.y);
  if (vQ.x * vDyn.y > 0.0 && kind != 1 && kind != 4) col = mix(col, ${v3(PAL.moon)} * 0.85, 0.85 * moonK);
  if (kind == 1 && vQ.y > 0.3) col = mix(${v3(PAL.g0)}, g, 0.6 + 0.4 * step(0.0, vQ.x * vDyn.y)) * 1.1;
  col *= vLeaf.w;
  gl_FragColor = vec4(col, a);
}`;

// one card: s across -1..1 (2 columns), u along 0..1 (10 rows)
function cardGeometry() {
  const p = [], idx = [];
  const R = 10, C = 2;
  for (let r = 0; r <= R; r++) for (let c = 0; c <= C; c++) p.push(-1 + 2 * c / C, r / R, 0);
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const a = r * (C + 1) + c, b = a + 1, d = a + C + 1, e = d + 1; idx.push(a, b, e, a, e, d); }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(p, 3)); g.setIndex(idx);
  return g;
}

// ---------------------------------------------------------------- the tiger
// its card: tiger units x -2.2 … 2.1, y -0.1 … 1.7 (the paws on 0), facing +x
const TB = { x0: -2.0, x1: 2.0, y0: -0.12, y1: 1.75 };
const TIGER_VS = `
varying vec2 vP;
void main() { vP = position.xy; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`;
const TIGER_FS = `
uniform vec2 uJ[12];        // the legs: hip, joint, paw for hind near, fore near, hind far, fore far
uniform vec4 uPose;         // roll (near blade), bob, nod, tail swing
uniform vec4 uPawA;         // each paw's angle (the wrist's flick)
uniform float uTurn, uSil;
varying vec2 vP;
float sdEll(vec2 p, vec2 r) { float k = length(p / r); return (k - 1.0) * min(r.x, r.y); }
float sdCap(vec2 p, vec2 a, vec2 b, float ra, float rb) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h) - mix(ra, rb, h); }
float capT(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); }
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
// a leg: upper and lower to the wrist, then a broad paw from the wrist, turned by its own angle (0 flat on the ground;
// in the swing the wrist flicks and the paw trails back); t: where along it (0 hip … 2 paw), for the stripes
float leg(vec2 p, int i, float r0, float r1, float r2, float pa, out float t) {
  vec2 h = uJ[3 * i], k = uJ[3 * i + 1], w = uJ[3 * i + 2] + vec2(0.0, 0.07);
  float d1 = sdCap(p, h, k, r0, r1), d2 = sdCap(p, k, w, r1, r2);
  float d3 = sdCap(p, w, w + vec2(cos(pa), sin(pa)) * 0.17, 0.082, 0.072);
  float d = smin(min(d1, d2), d3, 0.04);
  t = d1 < d2 ? capT(p, h, k) : 1.0 + capT(p, k, w);
  return d;
}
// the head in profile, about its centre: skull, a flat brow, a long broad muzzle with a square nose, a deep jaw, the
// cheek's ruff and its tuft, and a round ear standing clear above the skull
float headSide(vec2 p) {
  float d = sdEll(p - vec2(-0.04, 0.0), vec2(0.28, 0.24));
  d = smin(d, sdEll(p - vec2(0.08, 0.12), vec2(0.22, 0.11)), 0.05);         // the brow, standing over the muzzle (the stop)
  d = smin(d, sdEll(p - vec2(0.3, -0.07), vec2(0.2, 0.14)), 0.05);          // a broad muzzle
  d = smin(d, sdCap(p, vec2(0.3, -0.03), vec2(0.45, -0.04), 0.1, 0.09), 0.02);   // the square nose
  d = smin(d, sdEll(p - vec2(0.2, -0.18), vec2(0.18, 0.09)), 0.05);         // a deep jaw
  d = smin(d, sdEll(p - vec2(-0.16, -0.1), vec2(0.24, 0.25)), 0.05);        // the cheek's ruff
  d = smin(d, sdCap(p, vec2(-0.24, -0.12), vec2(-0.48, -0.27), 0.1, 0.025), 0.04);   // its tufts
  d = smin(d, sdCap(p, vec2(-0.22, -0.2), vec2(-0.4, -0.36), 0.08, 0.02), 0.03);
  d = smin(d, sdCap(p, vec2(-0.02, -0.2), vec2(-0.12, -0.37), 0.08, 0.02), 0.03);   // the ruff under the jaw, clear of the throat
  d = min(d, sdEll(p - vec2(-0.16, 0.26), vec2(0.085, 0.095)));
  return d;
}
// the head facing the room: wider than tall with a flat brow, the ruff standing out either side in tufts, ears set
// wide at the corners, a broad muzzle
float headFront(vec2 p) {
  float d = sdEll(p, vec2(0.33, 0.23));
  d = smin(d, sdEll(p - vec2(0.0, 0.1), vec2(0.31, 0.12)), 0.05);
  d = smin(d, sdEll(p - vec2(0.0, -0.08), vec2(0.5, 0.19)), 0.06);
  vec2 q = vec2(abs(p.x), p.y);
  d = smin(d, sdCap(q, vec2(0.42, -0.06), vec2(0.6, -0.17), 0.07, 0.02), 0.04);
  d = min(d, sdEll(q - vec2(0.26, 0.21), vec2(0.08, 0.085)));
  d = smin(d, sdEll(p - vec2(0.0, -0.13), vec2(0.21, 0.12)), 0.04);
  return d;
}
void main() {
  vec2 p = vP;
  float px = max(fwidth(p.x), 1e-4);
  float bob = uPose.y, nod = uPose.z;
  // the body: torso, the deep chest, the rump, the belly's sag, the shoulders' hump with the near blade rolling over its
  // planted leg; a heavy, low cat: the back dips behind the shoulders, the head hangs at the shoulders' height
  vec2 pb = p - vec2(0.0, bob);
  float body = sdEll(pb - vec2(-0.02, 0.97), vec2(0.8, 0.29));
  body = smin(body, sdEll(pb - vec2(0.52, 0.9), vec2(0.42, 0.4)), 0.14);
  body = smin(body, sdEll(pb - vec2(-0.6, 0.98), vec2(0.38, 0.34)), 0.12);
  body = smin(body, sdEll(pb - vec2(-0.05, 0.8), vec2(0.6, 0.18)), 0.12);
  body = smin(body, sdEll(pb - vec2(0.5, 1.2 + 0.05 * uPose.x), vec2(0.3, 0.14)), 0.12);
  // the neck, short and thick, and the big head at its end
  vec2 hc = vec2(1.2, 0.9 + nod + bob);
  body = smin(body, sdCap(pb, vec2(0.62, 1.04), hc - vec2(0.2, -0.02), 0.33, 0.29), 0.1);
  body = smin(body, sdEll(pb - vec2(-0.36, 0.72), vec2(0.3, 0.13)), 0.1);   // the loose skin under the belly
  float tsx = 1.0 - 2.0 * clamp(uTurn, 0.0, 0.5), tfx = 2.0 * clamp(uTurn - 0.5, 0.0, 0.5);
  float hd = 1e3;
  if (tsx > 0.01) { vec2 q = (p - hc) / 1.35; q.x /= tsx; hd = headSide(q) * tsx * 1.35; }
  if (tfx > 0.01) { vec2 q = (p - hc - vec2(0.05, 0.03)) / 1.35; q.x /= tfx; hd = min(hd, headFront(q) * tfx * 1.35); }
  body = smin(body, hd, 0.05);
  float sw = uPose.w;
  // the tail: thick, hanging low in an arc, the end turned up; it swings with the walk
  vec2 T0 = vec2(-0.88, 1.06), T1 = vec2(-1.2, 0.92 - 0.04 * sw), T2 = vec2(-1.42 - 0.04 * sw, 0.66), T3 = vec2(-1.54 - 0.08 * sw, 0.4), T4 = vec2(-1.53 - 0.11 * sw, 0.24), T5 = vec2(-1.44 - 0.13 * sw, 0.17);
  float tl = sdCap(pb, T0, T1, 0.11, 0.1);
  tl = smin(tl, sdCap(pb, T1, T2, 0.1, 0.095), 0.05); tl = smin(tl, sdCap(pb, T2, T3, 0.095, 0.09), 0.05);
  tl = smin(tl, sdCap(pb, T3, T4, 0.09, 0.09), 0.08); tl = smin(tl, sdCap(pb, T4, T5, 0.09, 0.088), 0.08);
  float tt = pb.y > 0.92 ? 0.15 * capT(pb, T0, T1) : pb.y > 0.4 ? 0.15 + 0.55 * (0.92 - pb.y) / 0.52 : pb.x < -1.48 ? 0.7 + 0.15 * (0.4 - pb.y) / 0.22 : 0.85 + 0.15 * clamp((pb.x + 1.5) / 0.14, 0.0, 1.0);
  body = min(body, tl);
  // the legs: the near pair in front of the body, the far pair behind it
  float tA, tB, tC, tD;
  float hn = leg(p, 0, 0.24, 0.12, 0.1, uPawA.x, tA), fn = leg(p, 1, 0.2, 0.14, 0.125, uPawA.y, tB);
  float hf = leg(p, 2, 0.24, 0.12, 0.1, uPawA.z, tC), ff = leg(p, 3, 0.2, 0.14, 0.125, uPawA.w, tD);
  float nearL = min(hn, fn), farL = min(hf, ff);
  float dAll = min(smin(body, nearL, 0.06), farL);
  float a = clamp(0.5 - dAll / px, 0.0, 1.0);
  if (a <= 0.0) discard;
  bool far = farL < smin(body, nearL, 0.06) - 0.5 * px;
  if (uSil > 0.5) { gl_FragColor = vec4(vec3(far ? 0.02 : 0.0), a); return; }
  vec3 col = ${v3(PAL.orange)};
  // the belly, the inside of the legs, the muzzle and chin: cream
  if (!far && body < nearL && pb.y < 0.74 + 0.1 * smoothstep(0.3, 0.8, pb.x) && pb.x > -0.8 && pb.x < 0.95) col = ${v3(PAL.cream)};
  vec2 hq = (p - hc) / 1.35;
  if (tsx > 0.5 && (length((hq - vec2(0.36, -0.11)) / vec2(0.21, 0.09)) < 1.0 || length((hq - vec2(0.22, -0.19)) / vec2(0.15, 0.07)) < 1.0)) col = ${v3(PAL.cream)};
  // the stripes: bold black wedges down from the spine, warped, thinning towards the belly; bands on the legs, rings on the tail
  float stripe = 0.0;
  if (!far && body <= min(nearL, tl) + 0.001 && pb.x < 0.85 && pb.x > -0.95) {
    float sx = pb.x * 5.0 + 0.45 * sin(pb.y * 6.5 + pb.x * 1.7) + 0.2 * sin(pb.x * 13.0);
    float k = abs(fract(sx) - 0.5) * 2.0, wdt = 0.55 * smoothstep(0.66, 1.22, pb.y);
    stripe = step(k, wdt * (0.8 + 0.4 * sin(floor(sx) * 2.3)));
  }
  float lt = nearL == hn ? tA : tB;
  if (!far && nearL < body && nearL < tl) { float k = abs(fract(lt * 2.6 + 0.3) - 0.5) * 2.0; stripe = step(k, 0.32) * step(lt, 1.55); }
  if (tl < body && tl < nearL) { float k = abs(fract(tt * 7.0) - 0.5) * 2.0; stripe = max(step(k, 0.4), step(0.9, tt)); }
  // marks on the head: over the eye and on the cheek (profile)
  if (tsx > 0.5 && hd < 0.0) {
    float m1 = sdCap(hq, vec2(-0.05, 0.16), vec2(0.05, 0.06), 0.022, 0.012), m2 = sdCap(hq, vec2(-0.2, -0.02), vec2(-0.02, -0.07), 0.025, 0.012);
    if (min(m1, m2) < 0.0) stripe = 1.0;
  }
  if (tfx > 0.5 && hd < 0.0) {
    vec2 fq = hq - vec2(0.05, 0.03); float ax = abs(fq.x);
    float m1 = sdCap(vec2(ax, fq.y), vec2(0.05, 0.2), vec2(0.03, 0.08), 0.02, 0.01), m2 = sdCap(vec2(ax, fq.y), vec2(0.36, -0.02), vec2(0.18, -0.06), 0.03, 0.012);
    if (min(m1, m2) < 0.0) stripe = 1.0;
    if (length((vec2(ax, fq.y) - vec2(0.0, -0.14)) / vec2(0.2, 0.12)) < 1.0 || length((vec2(ax, fq.y) - vec2(0.13, 0.12)) / vec2(0.07, 0.035)) < 1.0 || length((vec2(ax, fq.y) - vec2(0.44, -0.1)) / vec2(0.14, 0.08)) < 1.0) col = ${v3(PAL.cream)};
  }
  col = mix(col, vec3(0.006), stripe);
  if (far) col *= 0.42;
  // the eyes: amber, a black slit; and the nose
  if (tsx > 0.5) {
    float e = length((hq - vec2(0.19, 0.035)) / vec2(0.055, 0.03));
    if (e < 1.0) col = abs(hq.x - 0.2) < 0.012 ? vec3(0.0) : ${v3(PAL.amber)};
    if (length((hq - vec2(0.5, -0.03)) / vec2(0.045, 0.04)) < 1.0) col = vec3(0.02);
  }
  if (tfx > 0.5) {
    vec2 fq = hq - vec2(0.05, 0.03); float ax = abs(fq.x);
    float e = length((vec2(ax, fq.y) - vec2(0.12, 0.04)) / vec2(0.065, 0.038));
    if (e < 1.0) col = abs(ax - 0.12) < 0.013 ? vec3(0.0) : ${v3(PAL.amber)};
    if (length((fq - vec2(0.0, -0.08)) / vec2(0.05, 0.035)) < 1.0) col = vec3(0.02);
  }
  // the moon on its back: a thin cool rim along the top
  if (!far && stripe < 0.5 && dAll > -0.035 && p.y > 0.95) col = mix(col, ${v3(PAL.moon)}, 0.35);
  gl_FragColor = vec4(col, a);
}`;

// ---------------------------------------------------------------- the eyes in the gaps
const EYE_VS = `
attribute float aOpen;
varying vec2 vP; varying float vOpen;
void main() { vP = position.xy; vOpen = aOpen; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`;
const EYE_FS = `
varying vec2 vP; varying float vOpen;
void main() {
  // a pair of almond eyes, 1 apart, each the overlap of two circles; open: their height
  vec2 q = vec2(abs(vP.x) - 0.5, vP.y);
  float o = max(vOpen, 0.001), h = 0.16 * o;
  float r = (0.25 * 0.25 + h * h) / (2.0 * h), d = max(length(q - vec2(0.0, h - r)), length(q + vec2(0.0, h - r))) - r;
  d = max(d, abs(q.x) - 0.25);
  float px = max(fwidth(d), 1e-4), a = clamp(0.5 - d / px, 0.0, 1.0);
  if (a <= 0.0 || vOpen < 0.02) discard;
  vec3 c = ${v3(PAL.amber)} * (0.75 + 0.25 * smoothstep(0.2, 0.0, abs(q.x)));
  if (abs(q.x) < 0.035 + 0.01 * (1.0 - o)) c = vec3(0.0);
  gl_FragColor = vec4(c, a);
}`;

// ---------------------------------------------------------------- the drips: a small drop, round below, pointed above
const DRIP_VS = `
attribute float aOn;
varying vec2 vP; varying float vOn;
void main() { vP = position.xy; vOn = aOn; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`;
const DRIP_FS = `
varying vec2 vP; varying float vOn;
void main() {
  vec2 q = vP * vec2(2.0, 1.25);
  float d = length(q + vec2(0.0, 0.35)) - 0.45;
  d = min(d, max(abs(q.x) - 0.45 * (0.6 - q.y) / 0.95, max(-q.y - 0.35, q.y - 0.6)));
  float px = max(fwidth(d), 1e-4), a = clamp(0.5 - d / px, 0.0, 1.0);
  if (a <= 0.0 || vOn < 0.5) discard;
  gl_FragColor = vec4(${v3(PAL.moon)} * 0.55, a);
}`;

// ---------------------------------------------------------------- the final pass: rain, sRGB, dither
// (its quad and vertex shader, the hash and the dither: host/three-kit.js)
const FINAL_FS = `uniform sampler2D tScene;
uniform vec2 uRes;
uniform float uFade, uFrame, uRain, uTime, uExposure, uSil;
varying vec2 vUv;
${HASH12}
vec3 toSRGB(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
// rain: slanted soft streaks, as wide as 2.5 pixels of a 540-line frame at least, in two layers
float rain(vec2 fc, float k, float speed, float dens, float slant) {
  float s540 = uRes.y / 540.0;
  vec2 p = fc / s540;   // 540-line pixels
  p = vec2(p.x + p.y * slant, p.y);
  float cw = 18.0 / dens, col = floor(p.x / cw), h = hash12(vec2(col, k));
  float y = fract(p.y / 540.0 * 0.6 + uTime * speed + h);
  float len = 0.09 + 0.05 * h, on = step(hash12(vec2(col, k + 7.0)), 0.55);
  float x = abs(fract(p.x / cw) - 0.5) * cw;
  float w = 1.25 + 0.5 * k;
  float across = 1.0 - smoothstep(w * 0.5, w, x);
  float along = smoothstep(0.0, len * 0.4, y) * (1.0 - smoothstep(len * 0.6, len, y));
  return across * along * on;
}
void main() {
  vec3 c = texture2D(tScene, vUv).rgb * uExposure;
  if (uSil < 0.5) {
    vec2 fc = gl_FragCoord.xy;
    float r = rain(fc, 1.0, 0.9, 1.0, 0.32) * 0.5 + rain(fc, 2.0, 1.3, 0.6, 0.36) * 0.8;
    c += vec3(0.55, 0.66, 0.68) * 0.09 * uRain * r;
    float d = length(vUv - 0.5) * 1.42;
    c *= mix(1.0, 0.25, smoothstep(0.55, 1.0, d));
  }
  c = toSRGB(c * uFade);
  gl_FragColor = vec4(max(c + ${DITHER}, 0.0), 1.0);
}`;

// the GL tracker (frees what renderer.dispose() leaves on the context): host/three-kit.js

export function createScene() {
  let gl = null, R3 = null, W = 0, H_ = 0, scale = 0.5, target = null, targetScale = 0, floatOk = false, ready = false, readyAt = null, B = null, frames = 0, failed = null, tracked = null, PH = null;
  // ?jungle=glb (#609 stage 4, 47-tiger-leaves-glb.mjs, imported only then): { state: loading|glb|stand-in, j, error }
  let JG = null;
  const guard = compileGuard();
  const qa = { view: null, metrics: {}, triggerLog: [], triggerEnv: [0, 0, 0] };
  let st = null;

  function build(seed) {
    const scene = new Scene(), camera = new PerspectiveCamera(M.CAM.FOV, 16 / 9, 0.1, 40);
    camera.position.set(0, 0, M.CAM.Z); camera.lookAt(0, 0, 0);
    const geos = [], mats = [];
    const leaves = M.layoutOf(seed), N = leaves.length;
    const card = cardGeometry(); geos.push(card);
    const leafMat = new ShaderMaterial({ vertexShader: LEAF_VS, fragmentShader: LEAF_FS, uniforms: { uTime: { value: 0 } }, alphaToCoverage: true, transparent: false });
    mats.push(leafMat);
    const im = new InstancedMesh(card, leafMat, N); im.frustumCulled = false; im.instanceMatrix.setUsage(DynamicDrawUsage);
    const aLeaf = new Float32Array(4 * N), aDyn = new Float32Array(4 * N), aSize = new Float32Array(2 * N);
    leaves.forEach((l, i) => {
      aLeaf.set([l.kind, l.tone, l.russet ? 1 : 0, l.light], 4 * i); aDyn.set([0, l.up, l.seed, 0], 4 * i); aSize.set([l.wid / 2, l.len], 2 * i);
    });
    const attrDyn = new InstancedBufferAttribute(aDyn, 4); attrDyn.setUsage(DynamicDrawUsage);
    card.setAttribute('aLeaf', new InstancedBufferAttribute(aLeaf, 4)); card.setAttribute('aDyn', attrDyn); card.setAttribute('aSize', new InstancedBufferAttribute(aSize, 2));
    im.renderOrder = 0; scene.add(im);
    // the tigers: the hero (the drop's) and the verse's, each a card of its own at its own depth
    const tgeo = new PlaneGeometry(TB.x1 - TB.x0, TB.y1 - TB.y0); tgeo.translate((TB.x0 + TB.x1) / 2, (TB.y0 + TB.y1) / 2, 0); geos.push(tgeo);
    const tigerMat = () => {
      const m = new ShaderMaterial({ vertexShader: TIGER_VS, fragmentShader: TIGER_FS, alphaToCoverage: true,
        uniforms: { uJ: { value: Array.from({ length: 12 }, () => new Vector2()) }, uPose: { value: [0, 0, 0, 0] }, uPawA: { value: [0, 0, 0, 0] }, uTurn: { value: 0 }, uSil: { value: 0 } } });
      mats.push(m); return m;
    };
    const hero = new Mesh(tgeo, tigerMat()), verse = new Mesh(tgeo, tigerMat());
    hero.frustumCulled = verse.frustumCulled = false; hero.visible = verse.visible = false;
    scene.add(hero, verse);
    // eyes
    const egeo = new PlaneGeometry(1.6, 0.5); geos.push(egeo);
    const aOpen = new Float32Array(M.EYES.SLOTS); const attrOpen = new InstancedBufferAttribute(aOpen, 1); attrOpen.setUsage(DynamicDrawUsage); egeo.setAttribute('aOpen', attrOpen);
    const eyeMat = new ShaderMaterial({ vertexShader: EYE_VS, fragmentShader: EYE_FS, alphaToCoverage: true }); mats.push(eyeMat);
    const eyes = new InstancedMesh(egeo, eyeMat, M.EYES.SLOTS); eyes.frustumCulled = false; eyes.instanceMatrix.setUsage(DynamicDrawUsage); scene.add(eyes);
    // drips
    const dgeo = new PlaneGeometry(1, 1.6); geos.push(dgeo);
    const aDrip = new Float32Array(M.DRIP.MAX), attrDrip = new InstancedBufferAttribute(aDrip, 1); attrDrip.setUsage(DynamicDrawUsage); dgeo.setAttribute('aOn', attrDrip);
    const dripMat = new ShaderMaterial({ vertexShader: DRIP_VS, fragmentShader: DRIP_FS, alphaToCoverage: true }); mats.push(dripMat);
    const drips = new InstancedMesh(dgeo, dripMat, M.DRIP.MAX); drips.frustumCulled = false; drips.instanceMatrix.setUsage(DynamicDrawUsage); scene.add(drips);
    // the final pass
    const fin = finalPass({ fragmentShader: FINAL_FS,
      uniforms: { tScene: { value: null }, uRes: { value: [1, 1] }, uFade: { value: 0 }, uFrame: { value: 0 }, uRain: { value: 0.5 }, uTime: { value: 0 }, uExposure: { value: 1 }, uSil: { value: 0 } } });
    const finalMat = fin.material, finalScene = fin.scene, finalCam = fin.camera;
    mats.push(finalMat); geos.push(fin.geometry);
    return { scene, camera, geos, mats, leaves, im, attrDyn, hero, verse, eyes, attrOpen, drips, attrDrip, finalScene, finalCam, finalMat };
  }

  // the target checked for completeness, half float or else 8 bits (host/three-kit.js)
  function makeTarget(w, h) {
    if (target) target.dispose();
    const made = makeTargets(R3, gl, floatOk, type => {
      target = new WebGLRenderTarget(w, h, { type, samples: 4, depthBuffer: true, stencilBuffer: false });
      target.texture.minFilter = LinearFilter; target.texture.magFilter = LinearFilter;
      return [target];
    }, () => { target.dispose(); target = null; });
    if (!made) { floatOk = false; failed = `47 tiger leaves: the ${w}x${h} 8-bit render target is incomplete`; return false; }
    floatOk = made.float;
    return true;
  }
  function resize(w, h) {
    if (!R3 || !(w > 0 && h > 0) || failed) return;
    if (target && W === w && H_ === h && targetScale === scale) return;
    W = w; H_ = h;
    R3.setSize(w, h, false);
    if (!makeTarget(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)))) return;
    targetScale = scale;
    B.camera.aspect = w / h; B.camera.updateProjectionMatrix();
  }
  function setRenderScale(s) { if (Number.isFinite(s)) { scale = Math.max(0.25, Math.min(1, s)); if (R3 && W && H_) { const w = W, h = H_; W = 0; resize(w, h); } } return scale; }

  function reset(seed = st ? st.seed : 1) {
    if (JG && JG.j) JG.j.reset();   // the jungle's own state too: its gusts, the crossing's growl, look and breath (review 1 of #691)
    const n = B ? B.leaves.length : 0, jumps = st ? st.jumps : 0, pend = st ? st.pend : [];   // a press survives a reset
    st = { seed, springs: B ? B.leaves.map(M.springCreate) : [], vis: new Float32Array(n), angle: new Float32Array(n), first: true,
      sec: M.sectionCreate(), onset: M.onsetCreate(), prevBeats: null, lastT: null, kickN: 0, kicks: 0, kicksFromEnergy: 0, pushes: 0, pushPeak: 0, lastPlace: null,
      hats: 0, hatEnv: 0, drips: [], dripN: 0, dripCount: 0, part: 0, close: 0, partHold: null,
      cross: null, crossStarts: 0, crossings: 0, triggerCrossings: 0, triggerEyes: 0, triggerParts: 0, turnPeak: 0, slip: 0, landOff: 0, stopOff: 0,
      verse: null, nextPass: null, passes: 0, verseSeen: 0, qaCrossed: false, bStart: null, eyes: [], eyeN: 0, eyePairs: 0, eyesPeak: 0, lastBar: null, heldEyes: null, pend, calls: 0, jumps };
  }
  function init(g, { width, height, seed = 1, renderScale = 0.5 } = {}) {
    if (R3) dispose();
    scale = Number.isFinite(+renderScale) ? Math.max(0.25, Math.min(1, +renderScale)) : 0.5;
    gl = g; ready = false; readyAt = null; failed = null; frames = 0;
    const my = guard.next();
    tracked = trackGL(gl);
    try {
      floatOk = floatTargets(gl);
      R3 = new WebGLRenderer({ canvas: gl.canvas, context: gl, antialias: false, depth: true, stencil: false, alpha: false });
      R3.setPixelRatio(1); R3.autoClear = false;
      R3.debug.checkShaderErrors = true;
      R3.debug.onShaderError = (ctx, program, vs, fs) => { failed = '47 tiger leaves shader: ' + (ctx.getProgramInfoLog(program) || '') + (ctx.getShaderInfoLog(vs) || '') + (ctx.getShaderInfoLog(fs) || ''); };
      const sd = Math.max(1, Math.round(+seed) || 1);
      B = build(sd);
      resize(width, height);
      if (failed) throw new Error(failed);
      reset(sd);
      // each compiled with the target it draws into: three makes a program per target (the canvas's colour space and
      // tone mapping go into it), so a scene compiled for the canvas is compiled again when it first draws to `target`.
      // The hidden tigers first draw on a crossing, so their programs were built on that frame, a stall on software WebGL
      R3.setRenderTarget(target); const jobs = [R3.compileAsync(B.scene, B.camera)];
      R3.setRenderTarget(null); jobs.push(R3.compileAsync(B.finalScene, B.finalCam));
      guard.settle(Promise.all(jobs), my, () => !!R3, () => { ready = true; }, e => { failed = e; });
    } catch (e) {
      guard.drop();
      try { teardown(); } catch (e2) { /* the first error is the one to report */ }
      throw e;
    }
  }

  function press(slot, holdMs = 0, now = performance.now()) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: now, quantisedTo: now, fired: slot >= 1 && slot <= 3 };
    qa.triggerLog.push(e); if (qa.triggerLog.length > 256) qa.triggerLog.shift();
    if (!e.fired) return false;
    st.pend.push(slot);
    return true;
  }
  function release() { return true; }

  const _m = new Matrix4(), _q = new Quaternion(), _p = new Vector3(), _s = new Vector3(1, 1, 1), _z = new Vector3(0, 0, 1);
  function placeTiger(mesh, x, ground, z, sc, ph, go, turn, dir, sil) {
    const P = M.poseOf(ph, go), u = mesh.material.uniforms;
    P.legs.forEach((L, i) => { const J = u.uJ.value; J[3 * i].x = L.hip[0]; J[3 * i].y = L.hip[1]; J[3 * i + 1].x = L.knee[0]; J[3 * i + 1].y = L.knee[1]; J[3 * i + 2].x = L.paw[0]; J[3 * i + 2].y = L.paw[1]; });
    u.uPose.value = [P.roll, P.bob, P.nod, P.tail]; u.uPawA.value = P.legs.map(L => L.pawA); u.uTurn.value = turn; u.uSil.value = sil ? 1 : 0;
    mesh.position.set(x, ground, z); mesh.scale.set(sc * dir, sc, 1); mesh.visible = true;
    return P;
  }

  // how much of the front three layers covers a point (x, y at depth z) in the frame: each leaf as an ellipse round its
  // middle, projected to the frame; for picking the eyes' gaps
  function cover(x, y, z) {
    const fx = x / M.halfH(z), fy = y / M.halfH(z);
    let n = 0;
    B.leaves.forEach((l, i) => {
      if (l.layer > 2 || st.vis[i] < 0.5) return;
      const k = 1 / M.halfH(l.z), a = l.ang, mx = (l.x - Math.sin(a) * l.len / 2) * k, my = (l.y + Math.cos(a) * l.len / 2) * k;
      const dx = fx - mx, dy = fy - my, u = -dx * Math.sin(a) + dy * Math.cos(a), v = dx * Math.cos(a) + dy * Math.sin(a);
      if ((u / (0.55 * l.len * k)) ** 2 + (v / (0.55 * l.wid * k)) ** 2 < 1) n++;
    });
    return n;
  }

  // a pair of eyes: the emptiest of twelve seeded places (both eyes tested) behind L2, opening within the next two beats
  function spawnEye(b) {
    let best = null;
    for (let c = 0; c < 12; c++) {
      const u = q => M.unit(st.seed * 977 + st.eyeN * 13 + c, q);
      const z = M.LAYERS[2].z - 0.6 - 1.6 * u(1), hh = M.halfH(z), hw = M.halfW(z);
      const e = { x: (u(2) * 1.6 - 0.8) * hw, y: (u(3) * 1.1 - 0.35) * hh, z, b0: b + u(4) * 2, hold: 1.5 + 1.5 * u(5), s: 0.45 + 0.15 * u(6) };
      e.cover = cover(e.x - 0.5 * e.s, e.y, z) + cover(e.x + 0.5 * e.s, e.y, z);
      if (!best || e.cover < best.cover) best = e;
    }
    best.id = st.eyeN++;
    return best;
  }

  // new pairs of eyes into the free cards: the closed pairs make room, an open or closing pair is never dropped (it
  // would vanish in a frame); when every card is taken, the new pairs wait for the next bar or press. set(e) tunes one
  // new pair (e.k: its place among them)
  function admitEyes(b, n, set = null) {
    st.eyes = st.eyes.filter(e => b - e.b0 < e.hold + 2 * M.EYES.OPEN_BEATS);
    for (let k = 0; k < n && st.eyes.length < M.EYES.SLOTS; k++) {
      const e = spawnEye(b); e.k = k; if (set) set(e);
      st.eyes.push(e); st.eyePairs++;
    }
  }

  function frame({ t, beats, bpb = 4, bpm = 120, controls: ctl = {}, now = 0, kicks, hats, beatWeight, energy }) {
    if (!R3) return;
    resize(W, H_);
    if (failed || !target) { const f = failed || '47 tiger leaves: no render target'; failed = null; throw new Error(f); }
    const tNow = Number.isFinite(t) ? t : now / 1000;
    const dt = st.lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, tNow - st.lastT)); st.lastT = tNow;
    const b = Number.isFinite(beats) ? beats : 0;
    const dB = st.prevBeats === null ? 0 : b - st.prevBeats;
    const jumped = st.prevBeats !== null && !(dB >= 0 && dB <= 4);
    if (jumped) { reset(st.seed); st.sec = M.sectionCreate({ landed: true }); st.lastT = tNow; st.jumps++; }   // a clock jump (a seek, a slot switch): a clean start
    const w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    const E = energy || { kick: 0, level: 0, bands: {} }, bands = E.bands || {};
    const level = Number.isFinite(E.level) ? E.level : 0, bass = M.clamp01(((bands.sub || 0) + (bands.kick || 0)) / 2);
    const BT = M.beatTerms(ctl.beatGain), bps = (Number.isFinite(bpm) && bpm > 0 ? bpm : 120) / 60, bar = b / Math.max(1, bpb);
    const Q = ctl.qa || {}, phase = Q.phase || null;
    const leaves = B.leaves;

    // the sections; the drop (or the button) starts a crossing
    // a flank in the verse is nearer than the crossing (TIGER_Z.VERSE): it hurries out of the picture first, and the
    // crossing's own beats start when it has gone, so the crossing tiger never walks behind it
    const startCross = why => {
      if (st.cross) return false;
      st.cross = { b0: Math.ceil(b - 1e-6), gait: M.gaitCreate(0), why, prev: null, wait: !!st.verse }; st.crossStarts++;
      if (st.verse) st.verse.hurry = true;
      return true;
    };
    if (!phase && M.sectionStep(st.sec, dt, bar, level, bass)) startCross(st.sec.why);
    // ?qaTigerNow=1: a crossing a beat after load (after the clock's first jump, which starts the scene again), for the box
    if (st.bStart === null) st.bStart = b;
    if (Q.tigerNow && !st.qaCrossed && b - st.bStart >= 1) { st.qaCrossed = true; startCross('qa'); }
    for (const s of st.pend) {
      if (s === 1) { if (startCross('button')) st.triggerCrossings++; qa.triggerEnv[0] = 1; }
      // all eyes open: EYES.MAX fresh pairs, each open for 4 beats, whatever the eyes knob says; the pairs already open
      // keep their own time (so none snaps shut), only closed ones make room
      if (s === 2) {
        admitEyes(b, M.EYES.MAX, e => { e.b0 = b + 0.12 * e.k; e.hold = 4; });
        qa.triggerEnv[1] = 1; st.triggerEyes++;
      }
      if (s === 3) { st.partHold = b; qa.triggerEnv[2] = 1; st.triggerParts++; }
    }
    st.pend.length = 0;
    for (let k = 0; k < 3; k++) qa.triggerEnv[k] *= Math.exp(-dt / 0.3);

    // the kick: the clock's kicks with a beat; without one, the music's own onsets. A push from one place outwards
    let nk = 0;
    if (!jumped && w >= 0.5 && Array.isArray(kicks)) nk = kicks.length;
    const fromEnergy = !jumped && M.energyOnset(st.onset, E.kick, tNow) && w < 0.5;
    let amp = 0;
    if (nk > 0) amp = BT.kick * w;
    if (fromEnergy) { amp = Math.max(amp, BT.kick * (1 - w) * M.clamp01(E.kick)); st.kicksFromEnergy++; }
    st.kicks += nk;
    if ((nk > 0 || fromEnergy) && amp > 0) {
      const [px, py] = M.kickPlace(st.seed, st.kickN++);
      st.lastPlace = [px, py];
      leaves.forEach((l, i) => { const I = M.kickImpulse(l, [l.x - Math.sin(l.ang) * l.len / 2, l.y + Math.cos(l.ang) * l.len / 2], px, py, amp); const S = st.springs[i]; S.va += I.va; S.vx += I.vx; S.vy += I.vy; });
      st.pushes++;
    }
    // the hats: a quick tremble of some leaves' tips, and a drip from one tip
    const nh = Array.isArray(hats) ? hats.length : 0;
    if (nh > 0 && !jumped) {
      st.hats += nh; st.hatEnv = Math.min(1, 0.6 + 0.4 * w) * Math.min(1, BT.g);   // the beat knob at 0: no tremble either
      const cand = leaves.filter((l, i) => M.DRIP.LAYERS.includes(l.layer) && st.vis[i] > 0.5);
      if (cand.length) {
        const l = cand[Math.floor(M.unit(st.seed * 523 + 9, st.dripN++) * cand.length) % cand.length], a = st.angle[l.i];
        st.drips.push({ x: l.x + st.springs[l.i].dx - Math.sin(a) * l.len * 0.97, y: l.y + st.springs[l.i].dy + Math.cos(a) * l.len * 0.97, z: l.z + 0.02, t0: tNow, s: 0.035 * M.halfH(l.z) / M.halfH(3) });
        if (JG && JG.j) (JG.fell || (JG.fell = [])).push(st.drips[st.drips.length - 1]);
        if (st.drips.length > M.DRIP.MAX) st.drips.shift();
        st.dripCount++;
      }
    }
    st.hatEnv *= Math.exp(-dt / 0.15);

    // the crossing: walked by its own stride (its paws planted); the leaves in front part for it
    let heroX = null, heroTurn = 0, heroGo = 1, heroPh = 0;
    // whatever started it (a drop, Z, the end of a flank's wait), the walk starts on the next beat: one stride is four
    // beats and a paw lands at each quarter of it, so the paws land on the beats and the stop falls on its bar's beat
    if (st.cross && st.cross.wait && !st.verse) { st.cross.wait = false; st.cross.b0 = Math.ceil(b - 1e-6); }
    if (st.cross && !st.cross.wait && b >= st.cross.b0) {
      const C = st.cross, k = b - C.b0, cr = M.crossOf(k, bpb);
      if (!C.started) { C.started = true; C.gait.ph = k / M.GAIT.BEATS_PER_STRIDE; C.gait.x = M.GAIT.STRIDE * C.gait.ph; }   // the part of a beat since it began
      else M.gaitStep(C.gait, dt, bps, cr.go);
      if (cr.go === 0 && C.stopAt === undefined) { C.stopAt = b; st.stopOff = Math.max(st.stopOff, Math.abs(b - Math.round(b))); }
      heroX = M.CROSS.X0 + C.gait.x * M.CROSS.SCALE; heroTurn = cr.turn; heroGo = cr.go; heroPh = C.gait.ph;
      st.turnPeak = Math.max(st.turnPeak, cr.turn);
      if (heroX > M.CROSS.EXIT + 2) { st.cross = null; st.crossings++; heroX = null; }
    }
    // the verse: now and then a flank passes behind the front leaves, low in the frame
    let verseX = null, versePh = 0, verseDir = 1;
    if (st.nextPass === null) st.nextPass = bar + Math.max(2, M.passGapBars(ctl.tiger) / 2);   // the first flank half a gap in
    if (!st.verse && !st.cross && bar >= st.nextPass) st.verse = { gait: M.gaitCreate(0.3), dir: st.passes % 2 ? -1 : 1 };
    if (st.verse) {
      const V = st.verse; M.gaitStep(V.gait, dt, bps * (V.hurry ? M.CROSS.HURRY : 1), V.hurry ? 1 : 0.8);
      const hw = M.halfW(M.TIGER_Z.VERSE) + 3;
      verseX = V.dir * (-hw + V.gait.x * M.CROSS.SCALE); versePh = V.gait.ph; verseDir = V.dir;
      if (Math.abs(verseX) < M.halfW(M.TIGER_Z.VERSE)) st.verseSeen++;
      const gone = V.dir * verseX > M.halfW(M.TIGER_Z.VERSE) + 2 * M.CROSS.SCALE;   // its tail past the far edge
      if (V.gait.x * M.CROSS.SCALE > 2 * hw || (V.hurry && gone)) { st.verse = null; st.passes++; st.nextPass = bar + M.passGapBars(ctl.tiger); verseX = null; }
    }

    // qa: held states for the stills (experiments/47-tiger-leaves-check.mjs)
    let sil = false;
    if (phase === 'jungle') { heroX = null; verseX = null; }
    if (phase === 'verse') { heroX = null; verseX = Number.isFinite(Q.x) ? Q.x : -0.4; versePh = 0.3; verseDir = 1; }
    if (phase === 'drop') { verseX = null; heroX = Number.isFinite(Q.x) ? Q.x : -2.2; heroPh = 0.35; heroGo = 1; heroTurn = 0; }
    if (phase === 'look') { verseX = null; heroX = Number.isFinite(Q.x) ? Q.x : -1.4; heroPh = 0.12; heroGo = 0.4; heroTurn = 1; }
    if (phase === 'stride') { verseX = null; heroX = 0; heroPh = (Q.k || 0) / 8; heroGo = 1; heroTurn = 0; sil = true; }
    // the Blender tiger's growl and shake_off held (?qaK=0..7: eighths of their two beats); the code-built tiger walks or stands there
    if (phase === 'growl') { verseX = null; heroX = Number.isFinite(Q.x) ? Q.x : -2.2; heroPh = 0.35; heroGo = 1; heroTurn = 0; }
    if (phase === 'shake') { verseX = null; heroX = Number.isFinite(Q.x) ? Q.x : -1.4; heroPh = 0.12; heroGo = 0; heroTurn = 0; }

    // the leaves part while the tiger crosses (and on the button), close in on the build
    const partOn = !Q.closed && (heroX !== null || (st.partHold !== null && b - st.partHold < 8));
    st.part += ((partOn ? 1 : 0) - st.part) * (1 - Math.exp(-dt / (partOn ? 0.35 : 1.2)));
    if (phase === 'drop' || phase === 'look' || phase === 'growl' || phase === 'shake') st.part = 1;
    if (phase === 'jungle' || phase === 'verse') st.part = 0;
    const build = phase === 'verse' ? 0.3 : st.sec.build;
    st.close += (build - st.close) * (1 - Math.exp(-dt / 1.5));

    // the leaves' instances: density shows a seeded share (each leaf grows from its stem or shrinks into it), the
    // spring, the sway, the bar's gust, parting and closing
    const sway = M.windSway(ctl.wind), gust = M.gustAmp(ctl.wind, bass), gx = M.gustX(b, bpb);
    const dyn = B.attrDyn.array, dens = phase ? 0.5 : ctl.density;
    const jOn = !!(JG && JG.j && JG.j.ready) && phase !== 'stride', jl = jOn ? JG.j.leafBuf : null;
    let shown = 0, pushPeak = 0;
    leaves.forEach((l, i) => {
      const S = M.springStep(st.springs[i], dt);
      pushPeak = Math.max(pushPeak, Math.abs(S.a));
      const want = M.visibleAt(l, dens) ? 1 : 0;
      st.vis[i] = phase || st.first ? want : st.vis[i] + (want - st.vis[i]) * (1 - Math.exp(-dt / 0.4));
      if (st.vis[i] > 0.5) shown++;
      const hw = M.halfW(l.z), side = l.x < 0 ? 1 : -1, fx = l.x / hw;
      const g = gust * Math.exp(-((fx - gx) ** 2) / 0.08);
      const a = l.ang + S.a + sway * Math.sin(tNow * 2 * Math.PI * M.WIND.HZ * (0.8 + 0.4 * (l.seed / 997)) + l.seed) - g
        + side * (st.part * 1.1 * l.part - st.close * 0.22 * (l.layer < 2 ? 1 : 0));
      st.angle[i] = a;
      const x = l.x + S.dx - side * st.part * l.part * 0.45 * hw, y = l.y + S.dy, v = Math.max(1e-4, st.vis[i]);
      _p.set(x, y, l.z); _q.setFromAxisAngle(_z, a); _s.set(v, v, 1); B.im.setMatrixAt(i, _m.compose(_p, _q, _s));
      dyn[4 * i] = 0.0125 * S.va + 0.15 * Math.sin(l.seed);
      dyn[4 * i + 3] = st.hatEnv * (l.seed % 5 === 0 ? 1 : 0);
      if (jl) { const o = 5 * i; jl[o] = x; jl[o + 1] = y; jl[o + 2] = a; jl[o + 3] = v; jl[o + 4] = Math.hypot(S.dx, S.dy); }
    });
    _s.set(1, 1, 1);
    st.first = false;
    st.pushPeak = Math.max(st.pushPeak, pushPeak);
    B.im.instanceMatrix.needsUpdate = true; B.attrDyn.needsUpdate = true;
    B.im.visible = phase !== 'stride' && !Q.noLeaves && !Q.placeholder && !jOn;   // the placeholder's models (or the Blender jungle's) stand in for today's leaf cards

    // the eyes: on each bar's downbeat, pairs open in the emptiest of a few seeded places behind the front leaves
    const barI = Math.floor(bar);
    if (st.lastBar !== barI && !phase) {
      st.lastBar = barI;
      const n = Math.min(M.EYES.MAX, M.eyesPerBar(ctl.eyes, st.close));
      admitEyes(b, n);
    }
    if (phase === 'verse') { if (!st.heldEyes) { st.eyeN = 0; st.heldEyes = [spawnEye(b), spawnEye(b)]; } st.eyes = st.heldEyes; }
    else if (phase) st.eyes = [];

    // the tigers; the crossing's planted paws are checked as it walks: the most a paw on the ground moved in the world
    B.hero.visible = B.verse.visible = false;
    if (heroX !== null) {
      const P = placeTiger(B.hero, heroX, M.CROSS.GROUND, M.TIGER_Z.DROP, M.CROSS.SCALE, heroPh, heroGo, heroTurn, 1, sil);
      if (st.cross && !phase) {
        const now = P.legs.map(L => (L.down ? heroX + M.CROSS.SCALE * L.paw[0] : null));
        // a paw landing at full walk: how far from a beat (in beats)
        if (st.cross.prev && heroGo === 1) now.forEach((x, k) => { if (x !== null && st.cross.prev[k] === null) st.landOff = Math.max(st.landOff, Math.abs(b - Math.round(b))); });
        if (st.cross.prev) now.forEach((x, k) => { if (x !== null && st.cross.prev[k] !== null) st.slip = Math.max(st.slip, Math.abs(x - st.cross.prev[k])); });
        st.cross.prev = now;
      }
    }
    if (verseX !== null) placeTiger(B.verse, verseX, M.CROSS.VERSE_GROUND, M.TIGER_Z.VERSE, M.CROSS.SCALE, versePh, st.verse && st.verse.hurry ? 1 : 0.8, 0, verseDir, false);
    if (jOn) B.hero.visible = B.verse.visible = false;   // the Blender tiger walks there instead
    // the eyes' cards
    const open = B.attrOpen.array; open.fill(0);
    let eyesNow = 0;
    st.eyes.forEach((e, j) => {
      const o = M.eyeOpen(b, e.b0, e.hold);
      open[j] = phase === 'verse' ? 1 : o; eyesNow = Math.max(eyesNow, open[j]);
      _p.set(e.x, e.y, e.z); _q.identity(); _s.set(e.s, e.s, 1); B.eyes.setMatrixAt(j, _m.compose(_p, _q, _s));
    });
    _s.set(1, 1, 1);
    st.eyesPeak = Math.max(st.eyesPeak, eyesNow);
    B.eyes.instanceMatrix.needsUpdate = true; B.attrOpen.needsUpdate = true;
    B.eyes.visible = !sil;
    // the drips: fall, stretch, shrink to nothing
    st.drips = st.drips.filter(d => tNow - d.t0 < M.DRIP.DUR);
    const dk = B.attrDrip.array; dk.fill(0);
    st.drips.forEach((d, j) => {
      const age = tNow - d.t0, k = age / M.DRIP.DUR, sz = d.s * (1 - k);
      _p.set(d.x, d.y - 0.5 * M.DRIP.G * age * age * (d.s / 0.035), d.z); _q.identity(); _s.set(sz, sz * (1 + 2.5 * k), 1);
      B.drips.setMatrixAt(j, _m.compose(_p, _q, _s)); dk[j] = 1;
    });
    _s.set(1, 1, 1);
    B.drips.count = M.DRIP.MAX; B.drips.instanceMatrix.needsUpdate = true; B.attrDrip.needsUpdate = true; B.drips.visible = !sil && !jOn;   // the Blender jungle: the drop sheet on each drip

    // draw
    const fm = B.finalMat.uniforms, rain = M.rainOf(ctl.rain, st.close);
    // the placeholder test (?placeholder=, 47-tiger-placeholder.mjs): made once 47's own programs are ready and warmed
    // in small tasks (its parts, programs, textures, one hidden frame) while the picture stays black, as 44's badger
    // file (#631); built on its first drawn frame, it held the box's clock up 375 ms (#639)
    if (ready && Q.placeholder && !PH) {
      const mine = PH = makePlaceholder(Q.placeholder, { scene: B.scene, renderer: R3, seed: st.seed });
      mine.warm({ camera: B.camera, target: () => target, stale: () => PH !== mine || !R3 || !target })
        .catch(e => { if (PH === mine) failed = '47 placeholder: ' + String(e && e.message || e); });
    }
    // ?jungle=glb: the Blender jungle (47-tiger-leaves-glb.mjs, imported now), made once 47's own programs are ready and
    // warmed in tasks while the picture stays black, as the placeholder; a file that fails: today's jungle stands in
    if (ready && Q.jungle === 'glb' && !JG) {
      const mine = JG = { state: 'loading', j: null, error: null, ms: null, t0: performance.now() };
      const stale = () => JG !== mine || !R3 || !target;
      import('./47-tiger-leaves-glb.mjs').then(mod => {
        if (stale()) return false;
        mine.j = mod.makeJungle({ renderer: R3, scene: B.scene, leaves: B.leaves });
        return mine.j.warm({ camera: B.camera, target: () => target, stale });
      }).then(ok => { if (JG === mine && ok && mine.j && mine.j.ready) { mine.state = 'glb'; mine.ms = performance.now() - mine.t0; } })
        .catch(e => {
          if (JG !== mine) return;
          mine.state = 'stand-in'; mine.error = String(e && e.message || e); mine.ms = performance.now() - mine.t0;
          if (mine.j) { try { mine.j.dispose(); } catch (e2) { /* the load's error is the one to report */ } mine.j = null; }
          if (R3) R3.setRenderTarget(null);
        });
    }
    if (!jOn && JG && JG.j && JG.j.ready) JG.j.hide();   // the stride sheet: the code-built tiger alone (review 1 of #691)
    if (jOn) {
      JG.j.update({ t: tNow, dt, b, bpb, jumps: st.jumps, phase, gx, gust, rain, eyesOpen: eyesNow, drips: JG.fell || [], noLeaves: !!Q.noLeaves,
        hero: heroX === null ? null : { x: heroX, ph: heroPh, go: heroGo, turn: heroTurn, k: st.cross && !st.cross.wait && !phase ? b - st.cross.b0 : null, stopK: M.CROSS.STOP_BAR * Math.max(1, bpb), look: phase === 'look' ? 2 : null },
        verse: verseX === null ? null : { x: verseX, ph: versePh, dir: verseDir },
        growl: phase === 'growl' ? (Q.k || 0) / 4 : null, shake: phase === 'shake' ? (Q.k || 0) / 4 : null });
    }
    if (JG) JG.fell = null;
    const phWait = (!!Q.placeholder && !(PH && PH.ready) && readyAt === null) || (Q.jungle === 'glb' && !(JG && (JG.state === 'glb' || JG.state === 'stand-in')) && readyAt === null);
    if (!ready || phWait) { R3.setRenderTarget(null); R3.setClearColor(0x000000, 1); R3.clear(true, true, false); }
    else {
      if (readyAt === null) readyAt = tNow;
      B.im.material.uniforms.uTime.value = tNow % 600;
      if (PH) PH.update(tNow);
      R3.setRenderTarget(target);
      if (sil) R3.setClearColor(SIL_GREY, 1); else R3.setClearColor(0x000000, 1);
      R3.clear(true, true, false);
      R3.render(B.scene, B.camera);
      st.calls = R3.info.render.calls;
      R3.setRenderTarget(null);
      fm.tScene.value = target.texture; fm.uRes.value = [W, H_];
      fm.uFade.value = phase ? 1 : Math.min(1, Math.max(0, tNow - readyAt) / 1.0) * (ctl.opacity ?? 1);
      fm.uFrame.value = frames % 1024; fm.uTime.value = tNow % 600; fm.uRain.value = rain; fm.uExposure.value = ctl.intensity ?? 1; fm.uSil.value = sil ? 1 : 0;
      R3.render(B.finalScene, B.finalCam);
    }
    st.prevBeats = b;
    frames++;
    qa.metrics = { w, kicks: st.kicks, kicksFromEnergy: st.kicksFromEnergy, pushes: st.pushes, pushPeak: st.pushPeak, hats: st.hats, drips: st.dripCount,
      part: st.part, close: st.close, build: st.sec.build, drops: st.sec.drops, dropWhy: st.sec.why, crossStarts: st.crossStarts, crossings: st.crossings,
      triggerCrossings: st.triggerCrossings, triggerEyes: st.triggerEyes, triggerParts: st.triggerParts, turnPeak: st.turnPeak, slip: st.slip, landOff: st.landOff, stopOff: st.stopOff,
      passes: st.passes, verseSeen: st.verseSeen, nextPass: st.nextPass, eyePairs: st.eyePairs, eyesPeak: st.eyesPeak, eyesNow, leaves: shown, sway, gust, rain, jumps: st.jumps,
      compiled: ready, heroX, verseX, place: st.lastPlace, beat: { g: BT.g, kick: BT.kick, now: amp } };
    qa.view = { bar: barI, beats: b, leaves: shown, instances: leaves.length, render: target ? [target.width, target.height] : [0, 0], canvas: [W, H_], three: REVISION,
      calls: st.calls, floatTargets: floatOk, eyeCount: st.eyes.length, open: Array.from(open), eyeIds: st.eyes.map(e => e.id), ...(PH ? { placeholder: { ...PH.counts, ready: PH.ready, warm: PH.stats } } : {}),
      ...(JG ? { jungle: { state: JG.state, error: JG.error, ms: JG.ms, ...(JG.j ? { counts: JG.j.counts, warm: { tasks: JG.j.stats.tasks, longestMs: JG.j.stats.longestMs, ms: JG.j.stats.ms, files: JG.j.stats.files, steps: JG.j.stats.steps, stepMs: JG.j.stats.stepMs }, ...JG.j.info } : {}) } } : {}) };   // the keys only with the switches on (the frozen record holds the view)
  }

  function dispose() { if (!R3 && !tracked) return; guard.drop(); teardown(); }
  function teardown() {
    if (PH) PH.dispose(); PH = null;
    if (JG && JG.j) JG.j.dispose(); JG = null;
    if (B) { for (const g of B.geos) g.dispose(); for (const m of B.mats) m.dispose(); B.im.dispose(); B.eyes.dispose(); B.drips.dispose(); }
    if (target) target.dispose();
    if (R3) { R3.setRenderTarget(null); R3.resetState(); R3.dispose(); }
    if (tracked) tracked.release(); tracked = null;
    R3 = null; B = null; target = null; gl = null; W = H_ = 0; ready = false;
  }

  return {
    id: '47-tiger-leaves', title: '47 · Tiger in the Leaves',
    init, resize, frame, dispose, press, release, reset: () => reset(), setRenderScale,
    trigger(name) { const i = ['tigerNow', 'eyesOpen', 'part'].indexOf(name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return qa.view; }, get metrics() { return qa.metrics; }, get triggerLog() { return qa.triggerLog; }, get triggerEnv() { return qa.triggerEnv; },
      get frames() { return frames; }, get renderScale() { return scale; }, get compiled() { return ready; }, get glLive() { return tracked ? tracked.live : 0; } },
  };
}

export const MACROS = [
  { slot: 'macro1', name: 'density', label: 'leaves: sparse … dense', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'wind', label: 'wind: still … a gale', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'rain', label: 'rain: none … a downpour', default: 0.5, quantise: 'none' },
  { slot: 'macro4', name: 'eyes', label: 'eyes: none … many', default: 0.5, quantise: 'none' },
  { slot: 'macro5', name: 'tiger', label: 'tiger: hidden … often seen', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'tigerNow', label: 'tiger now', key: 'Z', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger2', name: 'eyesOpen', label: 'all eyes open', key: 'X', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger3', name: 'part', label: 'part the leaves', key: 'C', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  ...MACROS.map(m => ({ name: m.name, label: m.label, kind: 'range', default: m.default, ...(m.name === 'density' ? { amount: true } : {}) })),
  ...TRIGGERS.map(t => ({ name: t.name, label: t.label, kind: 'action' })),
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
export const HOST = {
  title: '47 · Tiger in the Leaves', hudName: '47 tiger leaves', surface: 'jungle',
  theme: { text: '#e8f0e0', h3: '#e8862a', label: '#9cc7a4', border: '#14301f', button: '#08140d', on: '#2a1608', onBorder: '#e8862a', link: '#ffc23d' },
  drop: [32, 0], lanes: ['kick', 'hat'], knobs: { density: 2, wind: 3, rain: 4 }, macroAliases: MACROS.map(m => m.name),
  // jungle: listed so a set line may give it (the show set's ?jungle=glb, #745); read in setup() below
  detail: [['renderScale', 0.25, 1, 0.5, 'real'], ['jungle', '', ['', 'glb']]],
  // ?qaPhase=jungle|verse|drop|look|stride (+ ?qaX=, ?qaK=0..7): held states for experiments/47-tiger-leaves-check.mjs;
  // ?qaTigerNow=1: a crossing starts at load (the box cannot press the button); ?qaClosed=1: the leaves never part,
  // ?qaLeaves=0: no leaves drawn (the click check's tiger alone, experiments/47-tiger-leaves-check.mjs);
  // ?placeholder=all|<parts>: the placeholder test's plain shapes instead of the leaf cards (47-tiger-placeholder.mjs);
  // ?jungle=glb: the Blender jungle (47-tiger-leaves-glb.mjs, #609 stage 4); ?qaPhase=growl|shake: its growl or shake_off held
  setup({ q, num }) {
    const ph = q('qaPhase'), x = num('qaX', -8, 8), k = num('qaK', 0, 7), now = q('qaTigerNow') === '1';
    const closed = q('qaClosed') === '1', noLeaves = q('qaLeaves') === '0', placeholder = partsOf(q('placeholder')), jungle = q('jungle') === 'glb' ? 'glb' : null;
    return () => ({ qa: { phase: ph || null, x: Number.isFinite(x) ? x : undefined, k: Number.isFinite(k) ? k : 0, tigerNow: now, closed, noLeaves, ...(placeholder ? { placeholder } : {}), ...(jungle ? { jungle } : {}) } });
  },
  hud: (m, v) => ` · drops ${m.drops} · part ${(m.part ?? 0).toFixed(2)} · beat ${(m.w ?? 0).toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    // logged: the trigger log's length, which stops growing at 256 (the log keeps its last 256 presses)
    get tiger() {
      return { ...(S.metrics || {}), ...(S.view || {}), logged: (S.triggerLog || []).length, frames: S.frames, knobs: { beat: params.beatKnob, density: params.densityKnob, wind: params.windKnob, rain: params.rainKnob }, controls: state.ctlNow };
    },
  }),
};
