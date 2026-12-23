// 40 · Hoop Masks: the scene as a #85 module (init / resize / frame / press / release / dispose / reset, qa), hosted
// by scene-host.js with no page of its own: scene.html?s=40-hoop-masks. Its adapter is the HOST export at the end.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1). The user, 17 Dec, changed it as it went: each mask grows
// out of a splash of one colour that hits on a downbeat and bursts into one at the end (LIFE in 40-hoop-masks-math.mjs);
// its colours turn all the time and change abruptly every other beat (FLOW, paintEvery). No cords: they float (the user:
// "otherwise it looks like christmas tree decorations"), and a few small masks come and go in new places behind them.
//   reference  arctic dance masks of carved wood: a face plate set inside one or two wooden hoops, sticks out from the
//              outer hoop with a feather on each, a split face painted one colour on each side, floating in a dark
//              snowy night with faint aurora. Masks, not people: hollow eyes and mouth (the snow shows through them), the
//              wood's edge shows the thickness of the plate, no neck, no body. Drawn from shapes, not from any one
//              museum piece
//   palette    night true black to #0b1a2e at the ground; paints at one Oklab lightness (0.64, chroma 0.17), any hue,
//              the halves across the wheel from each other; bare wood #7a5233; feathers bone white #cfc9bb with dark tips;
//              accent: pale clay #ece4dc on the eye rings and the forehead dots. Aurora green #1f5a3a / violet #3a2a5c, faint
//   light      a warm lamp low in front (an oil lamp's amber, from below) and a cool moonlight from the upper left; the
//              painted faces are the brightest things, the hoops mid, the night dark with small snow flakes
//   motion     within a beat: the colours snap (and the mask pops), the feathers flick, the mask bobs; every bar: a
//              splash lands and a mask grows out of it, another bursts; the masks tilt (over two bars) and turn
//              slowly, and drift across the frame, each its own way, bouncing off the borders (23 Dec); across a section (16 bars): the set's hues move on round the wheel by the golden angle
//   kick       every other beat every living mask snaps to a new colour at the same lightness (a colour change, not a
//              flash) with a pop of its size; every kick a bob with a feather flick (a spring: a velocity, so it
//              settles). No beat: the music's own kicks do the same; silence: the masks drift, the snow falls, the
//              colours flow, and a slow repaint every 8 s
// Knobs: beat 1 (the host's: the bounce, the flick and the kick's spin), paint 2 (every living mask repaints once a bar … on every other
// beat, the default … on every beat; and the colours' flow, slow … quick), sway 3 (still … a wide tilt and sideways sway),
// spin 4 (none … slow, the default, a third of 17 Dec's … 17 Dec's speed); drift, the fifth range (the map's knob5, row 2:
// the masks hold where they land … drift … three times as fast).
// Button 1 "repaint": every mask repaints now.
// Drawing: one 2D pass (the night, aurora, snow, the splashes and the masks as distance fields) into a float target at
// the render scale, then the final pass (a soft clip, sRGB by hand, ±0.5/255 dither).
import * as M from './40-hoop-masks-math.mjs';

const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const NM = M.OFFSETS.length;   // seven masks, each life its own size and place
const SCENE_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uFit, uTime, uLamp;
uniform vec3 uSnow;           // each snow layer's fall, in its own cells
uniform vec4 uPose[${NM}];    // x, y, angle, scale
uniform vec4 uStyle[${NM}];   // spokes, eyes (0 almond, 1 crescent), mouth (0 arch, 1 open with pegs), feather flick
uniform vec4 uFront[${NM}];   // the repaint's front (mask units), the bounce's squash (+ wide and low, - tall), the mask's own number (its seeds), -
uniform vec3 uFrom[${4 * NM}];   // per mask: left, right, hoop, accent (linear)
uniform vec3 uTo[${4 * NM}];
uniform vec4 uLife[${NM}];   // reveal 0..1, settled 0..1, the splash's time 0..1, its kind (0 none, 1 arriving, 2 bursting)
uniform vec4 uFlow[${NM}];   // the paint's turn round the hue wheel, the ripple's phase, -, -
uniform vec4 uDrop[${NM}];   // a splash: x, y, radius (0: none), the blob's opacity
uniform vec3 uDropC[${NM}];  // the splash's colour (linear)
out vec4 o;

const float PI = 3.14159265;
// Dave Hoskins' hash (no sin: the same on every GPU)
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.1; a *= 0.5; } return s; }
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
float sdEll(vec2 p, vec2 r) { float k = length(p / r); return (k - 1.0) * min(r.x, r.y); }
float sdSeg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float cover(float d, float px) { return 1.0 - smoothstep(-px, px, d); }
// the point on an ellipse in a direction from its centre
vec2 onEll(vec2 dir, vec2 r) { return dir / length(dir / r); }

const vec3 WOOD = vec3(0.19, 0.085, 0.034), WOOD_DARK = vec3(0.035, 0.016, 0.007), BONE = vec3(0.6, 0.57, 0.5), SOOT = vec3(0.012, 0.009, 0.008);
const vec3 L_LAMP = vec3(0.17, -0.5, 0.85), L_MOON = vec3(-0.55, 0.62, 0.56);
vec3 lit(vec3 base, vec3 n) {
  float dl = max(dot(n, normalize(L_LAMP)), 0.0), dm = max(dot(n, normalize(L_MOON)), 0.0);
  return base * (0.2 + uLamp * 0.85 * dl * vec3(1.0, 0.84, 0.64) + 0.32 * dm * vec3(0.62, 0.76, 1.0));
}
// the paints turn round the hue wheel at their lightness, in Oklab (Björn Ottosson's matrices)
vec3 toOklab(vec3 c) {
  vec3 l = mat3(0.4122214708, 0.2119034982, 0.0883024619, 0.5363325363, 0.6806995451, 0.2817188376, 0.0514459929, 0.1073969566, 0.6299787005) * c;
  l = pow(max(l, 0.0), vec3(1.0 / 3.0));
  return mat3(0.2104542553, 1.9779984951, 0.0259040371, 0.7936177850, -2.4285922050, 0.7827717662, -0.0040720468, 0.4505937099, -0.8086757660) * l;
}
vec3 fromOklab(vec3 c) {
  vec3 l = mat3(1.0, 1.0, 1.0, 0.3963377774, -0.1055613458, -0.0894841775, 0.2158037573, -0.0638541728, -1.2914855480) * c;
  return mat3(4.0767416621, -1.2684380046, -0.0041960863, -3.3077115913, 2.6097574011, -0.7034186147, 0.2309699292, -0.3413193965, 1.7076147010) * (l * l * l);
}
vec3 hueRot(vec3 c, float turns) {
  vec3 k = toOklab(c);
  float a = 6.2831853 * turns, ca = cos(a), sa = sin(a);
  k.yz = vec2(ca * k.y - sa * k.z, sa * k.y + ca * k.z);
  return clamp(fromOklab(k), 0.0, 1.0);
}
// a mask's paint at q: the new paint inside the front, the old outside, a thin wet edge on the front while it runs
vec3 paint(int m, int slot, vec2 q) {
  float f = uFront[m].x, r = length(q);
  vec3 c = mix(uTo[m * 4 + slot], uFrom[m * 4 + slot], smoothstep(f - 0.025, f + 0.025, r));
  float wet = (1.0 - step(${(M.FRONT.MAX - 1e-3).toFixed(4)}, f)) * exp(-pow((r - f) / 0.022, 2.0));
  // the colours flow: the whole mask's turn, and bands rippling out from the middle of the face
  return hueRot(c, uFlow[m].x + 0.07 * sin(9.0 * r - uFlow[m].y)) * (1.0 + 0.3 * wet);
}
// the face plate: an egg, narrower at the chin
float sdFace(vec2 p) { p.x *= 1.0 + 0.22 * (1.0 - smoothstep(-0.37, 0.05, p.y)); return sdEll(p, vec2(0.27, 0.37)); }
float sdEye(vec2 p, float type) {
  if (type < 0.5) { const float r = 0.1015, c = 0.0735; return max(length(p - vec2(0.0, -c)) - r, length(p - vec2(0.0, c)) - r); }   // an almond
  return max(sdEll(p, vec2(0.068, 0.042)), -sdEll(p - vec2(0.0, -0.028), vec2(0.085, 0.042)));   // a crescent, its horns down
}
float sdMouth(vec2 p, float type) {
  if (type < 0.5) return max(sdEll(p, vec2(0.13, 0.075)), -sdEll(p - vec2(0.0, -0.05), vec2(0.155, 0.07)));   // an arch, corners down
  return sdEll(p, vec2(0.08, 0.055));
}

// a splash of paint on the screen at Dp.xy, radius Dp.z: a blob with a spiked crown (its opacity Dp.w) and droplets
// thrown out on streaks, slowing as they go, shrinking and gone by the end (k 0..1). Arriving (kind 1) the blob is the
// mask's first paint and soaks in; bursting (kind 2) it is where the mask was and flies apart.
vec3 splash(int m, vec2 uv, float px, vec3 col, vec4 Dp, float k, float kind) {
  vec2 p = uv - Dp.xy;
  float R = Dp.z, r = length(p), th = atan(p.y, p.x), sd = uFront[m].z * 1.7 + floor(kind) * 0.9;
  vec3 c0 = uDropC[m];
  if (Dp.w > 0.001 && r < R * 1.9) {
    float spikes = 0.55 * pow(max(0.0, sin(11.0 * th + sd)), 14.0) + 0.4 * pow(max(0.0, sin(17.0 * th + 2.3 * sd)), 22.0) + 0.3 * pow(max(0.0, sin(6.0 * th - sd)), 30.0);
    float lump = 0.1 * sin(3.0 * th + sd) + 0.07 * sin(5.0 * th - 2.0 * sd);
    float grow = kind < 1.5 ? 0.75 + 0.25 * smoothstep(0.0, 0.25, k) : 1.0 + 0.15 * k;
    float d = (r - R * grow * (0.78 + lump + spikes)) * 0.6;
    // wet paint: darker at the rim, a glossy streak of light across it
    vec3 bc = lit(c0, vec3(0.0, 0.0, 1.0)) * (0.85 + 0.25 * smoothstep(R * 0.9, 0.0, r));
    bc += vec3(1.0, 0.95, 0.9) * 0.18 * exp(-pow((dot(p, normalize(vec2(-0.6, 0.8))) - R * 0.3) / (R * 0.06), 2.0)) * smoothstep(R * 0.8, R * 0.2, r);
    col = mix(col, bc, cover(d, px) * Dp.w);
  }
  float fly = 1.0 - (1.0 - k) * (1.0 - k);   // slowing as they go
  for (int j = 0; j < 16; j++) {
    float h = hash12(vec2(float(j) + 1.0, sd * 13.0 + 5.0)), h2 = hash12(vec2(float(j) * 3.1, sd + 9.0));
    float a = float(j) * 0.3927 + 0.35 * (h - 0.5);
    vec2 dir = vec2(cos(a), sin(a));
    float dist = R * (0.55 + (0.7 + 1.2 * h2) * fly);
    vec2 c = Dp.xy + dir * dist;
    float rr = R * mix(0.035, 0.085, h) * (1.0 - 0.7 * k);
    vec2 tail = c - dir * R * (0.35 + 0.4 * h) * (1.0 - k);   // a streak behind it, shortening as it slows
    float dd = min(length(uv - c) - rr, sdSeg(uv, tail, c) - rr * 0.45);
    col = mix(col, lit(c0, vec3(0.0, 0.0, 1.0)), cover(dd, px) * (1.0 - smoothstep(0.7, 1.0, k)));
  }
  return col;
}

// a point in mask m's own units: squashed (in the screen's frame, so a spinning mask still squashes down), turned, scaled
vec2 maskQ(int m, vec2 uv) {
  vec4 P = uPose[m];
  float sq = uFront[m].y;
  vec2 d = (uv - P.xy) / vec2(1.0 + sq, 1.0 - sq);
  return rot(d, -P.z) / P.w;
}
// one mask, drawn over col
vec3 drawMask(int m, vec2 uv, float px, vec3 col) {
  vec4 P = uPose[m], St = uStyle[m];
  float s = P.w;
  vec2 q = maskQ(m, uv);
  float qp = px / s;
  if (length(q) > ${(M.MASK_R + 0.04).toFixed(3)}) return col;
  vec3 behind = col;
  // a soft shade behind the hoops, so the mask stands off the snow
  col *= 1.0 - 0.45 * (1.0 - smoothstep(-0.15, 0.1, sdEll(q, vec2(0.66, 0.74))));

  // sticks out from the outer hoop, a feather at the end of each; the feathers flick on the kick, in turn
  float n = St.x, th = atan(q.y, q.x), sector = floor(th / (2.0 * PI) * n + 0.5);
  for (int j = -1; j <= 1; j++) {
    float idx = sector + float(j), a = idx * 2.0 * PI / n + PI / n * 0.5;
    vec2 dir = vec2(cos(a), sin(a));
    float len = 0.1 + 0.1 * hash12(vec2(mod(idx, n), St.x + uFront[m].z * 3.0));
    vec2 base = onEll(dir, vec2(0.6, 0.68)), end = base + dir * len;
    float rd = sdSeg(q, base, end) - 0.007;
    col = mix(col, lit(WOOD, vec3(0.0, 0.0, 1.0)), cover(rd, qp));
    float alt = mod(idx, 2.0) * 2.0 - 1.0;
    vec2 fd = rot(dir, St.w * 0.55 * alt + 0.12 * alt), fc = end + fd * 0.09;
    vec2 fq = vec2(dot(q - fc, fd), dot(q - fc, vec2(-fd.y, fd.x)));
    float wdt = 0.03 * (1.0 - 0.35 * smoothstep(-0.1, 0.1, fq.x));
    float fe = sdEll(fq, vec2(0.105, wdt));
    vec3 fcol = mix(BONE, SOOT, smoothstep(0.05, 0.065, fq.x));            // a dark tip
    fcol *= 0.75 + 0.25 * smoothstep(-wdt, wdt, fq.y * alt);                // one vane in the lamp's light
    fcol = mix(fcol, fcol * 0.55, cover(abs(fq.y) - 0.004, qp) * step(fq.x, 0.055));   // the quill
    col = mix(col, lit(fcol, vec3(0.0, 0.0, 1.0)), cover(fe, qp));
  }
  // the outer hoop: bare wood, round in section
  float e2 = sdEll(q, vec2(0.6, 0.68)), h2 = abs(e2) - 0.022;
  vec2 n2 = normalize(q / vec2(0.36, 0.46) + 1e-5);
  float a2 = clamp(e2 / 0.022, -1.0, 1.0);
  col = mix(col, lit(WOOD, normalize(vec3(n2 * a2, sqrt(1.0 - a2 * a2) + 0.1))), cover(h2, qp));
  // four struts from the face to the outer hoop
  for (int j = 0; j < 4; j++) {
    float a = (float(j) + 0.5) * PI * 0.5 + (j == 0 || j == 3 ? -0.12 : 0.12);
    vec2 dir = vec2(cos(a), sin(a));
    float sd = sdSeg(q, onEll(dir, vec2(0.25, 0.34)), onEll(dir, vec2(0.6, 0.68))) - 0.013;
    col = mix(col, lit(WOOD * 0.8, vec3(0.0, 0.0, 1.0)), cover(sd, qp));
  }
  // the inner hoop: painted, bound to the struts with dark cord in eight places
  float e1 = sdEll(q, vec2(0.46, 0.54)), h1 = abs(e1) - 0.03;
  float a1 = clamp(e1 / 0.03, -1.0, 1.0);
  vec3 hc = paint(m, 2, q);
  hc = mix(hc, WOOD_DARK, step(fract(th / (2.0 * PI) * 8.0 + 0.0625), 0.05));
  col = mix(col, lit(hc, normalize(vec3(n2 * a1, sqrt(1.0 - a1 * a1) + 0.1))), cover(h1, qp));

  // the face plate: its edge first (the wood's thickness, offset down and right), then the painted front
  col = mix(col, WOOD_DARK * (0.6 + 0.4 * uLamp), cover(sdFace(q - vec2(0.016, -0.022)), qp));
  float fdist = sdFace(q);
  if (fdist < qp) {
    vec2 ee = q / vec2(0.27, 0.37);
    float hh = sqrt(max(0.0, 1.0 - dot(ee, ee)));
    vec3 nrm = normalize(vec3(ee.x * 0.55, ee.y * 0.55, hh + 0.2));
    vec3 pc = q.x < 0.0 ? paint(m, 0, q) : paint(m, 1, q);
    vec3 fc = lit(pc, nrm);
    fc = mix(fc, SOOT, cover(abs(q.x) - 0.005, qp) * step(q.y, 0.3));   // the line between the halves
    // the nose: a carved ridge, a shadow on its right
    float ny = smoothstep(-0.11, -0.06, q.y) * (1.0 - smoothstep(0.03, 0.1, q.y));
    fc *= 1.0 - 0.45 * ny * exp(-pow((q.x - 0.03) / 0.014, 2.0));
    fc += pc * 0.25 * ny * exp(-pow((q.x + 0.012) / 0.01, 2.0)) * uLamp;
    // a small glint high on the plate
    fc += vec3(0.9, 0.8, 0.65) * 0.12 * uLamp * pow(max(0.0, dot(nrm, normalize(vec3(-0.3, 0.25, 1.0)))), 40.0);
    // cheek stripes in the hoop's paint, two under each eye
    for (int j = 0; j < 4; j++) {
      float x = (j < 2 ? -1.0 : 1.0) * (j % 2 == 0 ? 0.105 : 0.145);
      float sd = sdSeg(q, vec2(x, -0.025), vec2(x * 1.05, -0.115)) - 0.009;
      fc = mix(fc, lit(paint(m, 2, q), nrm), cover(sd, qp));
    }
    // the forehead dots, in the accent
    for (int j = -2; j <= 2; j++) {
      vec2 c = vec2(float(j) * 0.055, 0.235 - 0.012 * float(j * j));
      fc = mix(fc, lit(paint(m, 3, q), nrm), cover(length(q - c) - 0.017, qp));
    }
    // eye rings in the accent, then the eyes: holes cut through, the snow behind, the wood's inside on their top edge
    for (int j = -1; j <= 1; j += 2) {
      vec2 ep = q - vec2(float(j) * 0.11, 0.075);
      ep = rot(ep, -float(j) * 0.18);
      fc = mix(fc, lit(paint(m, 3, q), nrm), cover(sdEye(ep / 1.55, St.y) * 1.55 - 0.004, qp));
      float hole = sdEye(ep, St.y);
      fc = mix(fc, WOOD_DARK, cover(hole, qp));
      fc = mix(fc, behind * 0.55, cover(max(hole, sdEye(ep + vec2(0.0, 0.011), St.y)), qp));
    }
    // the mouth: a hole too; the open one has wooden pegs top and bottom
    vec2 mp = q - vec2(0.0, -0.2);
    float mh = sdMouth(mp, St.z);
    fc = mix(fc, WOOD_DARK, cover(mh, qp));
    fc = mix(fc, behind * 0.55, cover(max(mh, sdMouth(mp + vec2(0.0, 0.012), St.z)), qp));
    if (St.z > 0.5) for (int j = -2; j <= 2; j++) {
      for (int v = -1; v <= 1; v += 2) {
        float pd = sdBox(mp - vec2(float(j) * 0.028, float(v) * 0.042), vec2(0.0075, 0.016)) - 0.003;
        fc = mix(fc, lit(BONE * 0.8, vec3(0.0, 0.0, 1.0)), cover(max(pd, mh), qp));
      }
    }
    col = mix(col, fc, cover(fdist, qp));
  }
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y * 2.0 * uFit;   // ±1 high, ±16/9 wide (fitted)
  float px = 2.0 * uFit / uRes.y;

  // ---- the night: near black above, a deep blue at the snow line, faint aurora curtains high up
  vec3 col = vec3(0.003, 0.009, 0.022) * (1.0 - smoothstep(-0.9, 0.35, uv.y));   // true black down to a third of the way, then the snow line's blue
  float sway = fbm(vec2(uv.x * 0.6, uTime * 0.015));
  float bands = pow(0.5 + 0.5 * sin(uv.x * 4.2 + sway * 5.0 + uTime * 0.04), 3.0);
  float curtain = smoothstep(0.1, 0.75, uv.y) * (0.4 + 0.6 * fbm(vec2(uv.x * 2.2 + sway, uv.y * 5.0 - uTime * 0.06)));
  vec3 aur = mix(vec3(0.016, 0.1, 0.045), vec3(0.045, 0.022, 0.09), smoothstep(0.55, 1.0, uv.y + 0.2 * sway));
  col += aur * curtain * bands * 0.3;
  // the lamp's warm glow on the snow, low in the middle
  col += vec3(1.0, 0.5, 0.18) * 0.045 * uLamp * exp(-(uv.x * uv.x * 0.5 + (uv.y + 1.05) * (uv.y + 1.05) * 3.0));
  // the snow line
  float gy = -0.88 + 0.035 * sin(uv.x * 1.3 + 0.4) + 0.015 * sin(uv.x * 3.7 + 1.0);
  vec3 snowC = vec3(0.012, 0.02, 0.035) + vec3(0.06, 0.03, 0.012) * uLamp * exp(-uv.x * uv.x * 0.8);
  col = mix(col, snowC * (0.8 + 0.2 * smoothstep(gy - 0.1, gy, uv.y)), cover(uv.y - gy, px));
  // falling snow: three layers, the near one larger and faster; each flake at least two pixels across at 960x540
  for (int l = 0; l < 3; l++) {
    float fl = float(l), dens = mix(7.0, 15.0, fl * 0.5), rad = mix(0.011, 0.0065, fl * 0.5);
    vec2 g = vec2(uv.x * dens + 0.4 * sin(uv.y * 1.7 + fl + uTime * 0.3), uv.y * dens + uSnow[l]);
    vec2 cell = floor(g), f = fract(g), h = hash22(cell + fl * 37.0);
    if (h.x < 0.2) {
      vec2 c = vec2(0.2 + 0.6 * h.y, 0.2 + 0.6 * fract(h.x * 7.31));
      float d = length(f - c) / dens - rad;
      col += vec3(0.6, 0.68, 0.8) * mix(0.1, 0.035, fl * 0.5) * cover(d, px);
    }
  }

  // ---- the masks, the largest first (behind). Each grows out of a
  // splash and bursts into one: its reveal (0..1) grows from the centre with a wobbling, liquid edge
  for (int k = 0; k < ${NM}; k++) {
    int m = k;   // the uniforms come sorted: the largest first (behind), the smallest last (in front)
    vec4 P = uPose[m], Lf = uLife[m], Dp = uDrop[m];
    float s = P.w;
    if (Lf.x > 0.0) {
      vec3 c2 = drawMask(m, uv, px, col);
      vec2 q = maskQ(m, uv);
      float th = atan(q.y, q.x);
      // a splat's edge: lobes and spikes that settle as it spreads
      float lobes = 0.12 * sin(5.0 * th + 2.0 + uFront[m].z) + 0.08 * sin(9.0 * th - 1.3 * uTime) + step(0.5, Lf.w) * step(Lf.w, 1.5) * 0.3 * pow(max(0.0, sin(7.0 * th + 1.7 * uFront[m].z)), 8.0);
      float edge = Lf.x * ${(M.MASK_R + 0.06).toFixed(3)} * (1.0 + (1.0 - Lf.x) * lobes);
      col = mix(col, c2, cover(length(q) - edge, 0.02));
      // while it forms or draws back, a wet rim of the drop's paint runs round its edge
      float rim = smoothstep(0.0, 0.15, Lf.x) * (1.0 - smoothstep(0.85, 1.0, Lf.x)) * exp(-pow((length(q) - edge) / 0.035, 2.0));   // fades in and out, never snaps
      col = mix(col, lit(uDropC[m], vec3(0.0, 0.0, 1.0)), 0.85 * rim);
    }
    if (Dp.z > 0.0) col = splash(m, uv, px, col, Dp, Lf.z, Lf.w);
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
  // a soft clip above 0.8: the paints stay saturated, only the brightest glints are rolled off
  c = mix(c, 0.8 + 0.2 * (1.0 - exp(-(c - 0.8) / 0.2)), step(0.8, c));
  c = srgb(c) * uOpacity;
  c += (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0;   // ±0.5/255: no banding
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const SNOW = { SPEED: [0.11, 0.075, 0.05], WRAP: 4096 };   // uv units a second, and the wrap in cells

export function createScene() {
  let gl = null, W = 0, H = 0, progs = null, T = null, floatOk = false, scale = 0.5;
  const U = { pose: new Float32Array(4 * NM), style: new Float32Array(4 * NM), front: new Float32Array(4 * NM),
    from: new Float32Array(12 * NM), to: new Float32Array(12 * NM),
    life: new Float32Array(4 * NM), drop: new Float32Array(4 * NM), dropC: new Float32Array(3 * NM), flow: new Float32Array(4 * NM) };
  const st = {
    seed: 1, masks: [], paint: [], spring: M.springCreate(), onset: M.onsetCreate(), prevBeats: null, lastT: null, act: 0, snow: [0, 0, 0],
    lastRepaint: 0, kickN: 0, pending: 0, queue: [], section: 0, gen: [], style: [], place: [], phase: [], flow: [], pop: [], bounce: [], spin: [], pos: [], births: 0, deaths: 0, popPeak: 0, bobLow: 0, spinPeak: 0,
    triggerLog: [], triggerEnv: [0], frames: 0, metrics: {}, view: null,
    kicks: 0, kicksFromEnergy: 0, repaints: 0, kickRepaints: 0, idleRepaints: 0, triggerRepaints: 0, bobPeak: 0, swingPeak: 0, hueTurns: 0,
  };

  function compile(fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS_FULL], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); gl.deleteProgram(p); throw new Error('40 hoop masks shader: ' + log); }
      gl.attachShader(p, s); gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error('40 hoop masks link: ' + log); }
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
    if (!ok) { gl.deleteFramebuffer(f); gl.deleteTexture(t); throw new Error(`40 hoop masks: framebuffer ${w}x${h} incomplete`); }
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
    st.masks = M.masksOf(st.seed);
    const hue = M.sectionHue(0, 4, st.seed);
    st.paint = st.masks.map(mk => M.paintCreate(M.paletteOf(st.seed, mk.i, 0, hue)));
    st.gen = st.masks.map(() => null); st.place = st.masks.map(() => ({ x: 0, y: 0, s: 0.4, ok: false })); st.pos = st.masks.map(() => ({ x: 0, y: 0 })); st.style = st.masks.map(mk => ({ ...mk, hue: 0 })); st.phase = st.masks.map(() => null); st.flow = st.masks.map(() => M.flowCreate()); st.pop = st.masks.map(() => M.springCreate());
    st.bounce = st.masks.map(() => M.springCreate()); st.spin = st.masks.map(() => M.spinCreate());
    st.spring = M.springCreate(); st.onset = M.onsetCreate();
    st.prevBeats = null; st.lastT = null; st.lastRepaint = null; st.kickN = 0; st.pending = 0; st.queue = []; st.section = 0;
  }
  // a repaint of mask i, at the section's hue; false while its last front is still running
  function repaint(i, durS, hue) {
    const P = st.paint[i];
    if (!M.paintStart(P, M.paletteOf(st.seed, i, P.n + 1, hue), durS)) return false;
    st.repaints++; st.pop[i].v += M.POP.IMPULSE;
    return true;
  }

  function press(slot, holdMs = 0, now = performance.now()) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: null, quantisedTo: now, fired: false };
    st.triggerLog.push(e); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot !== 1) return false;
    st.pending++; e.fired = true; e.firedAt = now;
    return true;
  }
  function release() { return true; }

  function frame({ target = null, t, beats, bpb = 4, bpm = 120, controls: ctl = {}, now = performance.now(), kicks, beatWeight, energy }) {
    if (!gl) return;
    const fw = target ? target.width : W, fh = target ? target.height : H;
    resize(fw, fh);
    const tNow = Number.isFinite(t) ? t : now / 1000;
    const dt = st.lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, tNow - st.lastT)); st.lastT = tNow;
    if (st.lastRepaint === null) st.lastRepaint = tNow;
    const b = Number.isFinite(beats) ? beats : 0;
    const dB = st.prevBeats === null ? 0 : b - st.prevBeats;
    const jumped = st.prevBeats !== null && !(dB >= 0 && dB <= 4);
    const w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    const E = energy || { kick: 0, level: 0, bands: {} };
    const level = Number.isFinite(E.level) ? E.level : 0;
    st.act += (M.clamp01(w + (1 - w) * level * 1.6) - st.act) * (1 - Math.exp(-dt / 0.6));
    const BT = M.beatTerms(ctl.beatGain);
    const rate = M.paintEvery(ctl.paint), amp0 = M.swayAmp(ctl.sway);
    const hue = M.sectionHue(b, bpb, st.seed), sec = M.sectionOf(b, bpb);
    if (sec !== st.section) { st.section = sec; st.hueTurns++; }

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
    if (jumped) st.bounce = st.masks.map(() => M.springCreate());
    st.bounce.forEach((S, i) => { M.springKick(S, amp); M.springStep(S, dt, M.bounceHz(st.masks[i])); st.bobPeak = Math.max(st.bobPeak, S.x); st.bobLow = Math.min(st.bobLow, S.x); });
    st.spring = st.bounce[1];

    // each mask's life: a new life is a new mask (its sticks, eyes, mouth) painted all in its drop's colour
    // ?qaLifeAt= (a beat): every life held where it is at that beat, for stills of a drop, a bloom, a drip
    const lifeB = Number.isFinite(ctl.qaLifeAt) ? ctl.qaLifeAt : b;
    // a new life gets its size and place first, clear of every mask on the wall at its birth beat (M.placeLife), then it
    // drifts from there (M.driftAt). Its drift clock (tau) moves with the life's own beat (the beats it has had, at this
    // tempo, times the drift control): so a turn of the control changes the speed and never jumps the place, a seek in
    // the life moves it by the seek, a still under ?qaLifeAt holds, and every frame rate gives the same clock
    const spb = 60 / (bpm > 0 ? bpm : 120), dMul = M.driftMul(ctl.drift);
    const posAt = (i, tau) => (st.place[i].vel ? M.driftAt(st.place[i], st.place[i].vel, tau) : { x: st.place[i].x, y: st.place[i].y });
    const L0s = st.masks.map(mk => M.lifeOf(lifeB, bpb, mk));
    // first every life that goes on: its clock moves on
    st.masks.forEach((mk, i) => {
      const P = st.place[i], u = L0s[i].u;
      if (L0s[i].g === P.g) { P.tau += (u - P.u) * spb * dMul; P.u = u; }
    });
    // then the new lives, each clear of the others where they were on its birth beat (not this frame's: that would
    // depend on the frame rate)
    st.masks.forEach((mk, i) => {
      const L0 = L0s[i], g = L0.g;
      if (g === st.place[i].g) return;
      const back = L0.u * spb * dMul, born = lifeB - L0.u;
      // (only the others placed for the life they are in now: after a jump of several lives, one not yet placed this
      // frame still holds its life from before the jump, and is no mask on the wall)
      const others = st.masks.filter((o, j) => j !== i && st.place[j].ok && st.place[j].g === L0s[j].g && M.lifeOf(born, bpb, { ...o, ...st.place[j] }).phase !== 'empty')
        .map(o => ({ ...posAt(o.i, st.place[o.i].tau - back), s: st.place[o.i].s }));
      const pl = M.placeLife(st.seed, i, g, others);
      st.place[i] = { ...pl, g, vel: M.driftOf(st.seed, i, g, pl.s), u: L0.u, tau: L0.u * spb * dMul };
    });
    const posOf = i => posAt(i, st.place[i].tau);
    st.pos = st.masks.map((mk, i) => posOf(i));
    const lives = st.masks.map((mk, i) => {
      const L = M.lifeOf(lifeB, bpb, { ...mk, ...st.place[i], ...st.pos[i] });
      return st.place[i].ok ? L : { ...L, phase: 'empty', reveal: 0, cord: 0, splash: null, live: false };
    });
    lives.forEach((L, i) => {
      if (L.g !== st.gen[i]) { st.gen[i] = L.g; st.style[i] = M.styleOf(st.seed, st.masks[i], L.g); st.paint[i] = M.paintCreate(M.dropPalette(st.style[i].hue)); st.flow[i] = M.flowCreate(); st.spin[i] = M.spinCreate(); }
      if (L.phase !== st.phase[i]) { if (st.phase[i] !== null && L.phase === 'splash') st.births++; if (st.phase[i] !== null && L.phase === 'burst') st.deaths++; st.phase[i] = L.phase; }
    });
    // the repaints, of living masks only (not while one is still in its drop's colour): a kick on the paint knob's beat
    // repaints the mask whose bar it is, else the next living one (every living mask at the top); the button repaints
    // all; nothing for 8 s repaints one slowly
    const who = M.activeMask(b, bpb), order = [who, ...st.masks.map(mk => mk.i).filter(i => i !== who)];
    const repaintOne = (durS) => { for (const i of order) if (lives[i].live && repaint(i, durS, hue)) return true; return false; };
    if (nk > 0 || fromEnergy) {
      const k = nk > 0 ? Math.floor(b + 1e-6) : st.kickN;
      st.kickN++;
      if (((k % rate.every) + rate.every) % rate.every === 0) {
        let any = false;
        if (rate.all) { for (let i = 0; i < NM; i++) if (lives[i].live) any = repaint(i, M.kickDur(bpm), hue) || any; }
        else any = repaintOne(M.kickDur(bpm));
        if (any) { st.kickRepaints++; st.lastRepaint = tNow; }
      }
    }
    // the button: every mask, each as soon as its own running front is done
    if (st.pending > 0) { st.pending = 0; st.queue = st.masks.map(mk => mk.i); st.triggerRepaints++; st.triggerEnv[0] = 1; }
    if (st.queue.length) { st.queue = st.queue.filter(i => lives[i].live && !repaint(i, M.FRONT.TRIGGER_S, hue)); st.lastRepaint = tNow; }
    if (tNow - st.lastRepaint >= M.FRONT.IDLE_S && repaintOne(M.FRONT.IDLE_DUR_S)) { st.idleRepaints++; st.lastRepaint = tNow; }
    st.triggerEnv[0] *= Math.exp(-dt / 0.3);
    // the colours flow all the time; the kick pushes them on
    const fRate = M.flowRate(ctl.paint);
    for (const F of st.flow) M.flowStep(F, dt, bpm / 60, bpb, fRate, amp);
    for (const S of st.pop) { M.popStep(S, dt); st.popPeak = Math.max(st.popPeak, S.x); }
    for (const P of st.paint) M.paintStep(P, dt);
    // ?qaFront= (0..1 of the way out): every mask held mid-repaint, for stills of the front and the box's variant
    if (Number.isFinite(ctl.qaFront)) {
      st.paint.forEach((P, i) => { if (lives[i].reveal < 1) return; if (P.n === 0) M.paintStart(P, M.paletteOf(st.seed, i, 1, hue), 1e9); P.front = Math.min(M.FRONT.MAX - 1e-3, M.FRONT.MAX * M.clamp01(ctl.qaFront)); });
    }

    // poses: each mask floats, tilting and drifting with the sway; the kick's spring drops them a little and flings the feathers
    const bob = st.spring.x, sMul = M.spinMul(ctl.spin);
    // each by its life's own size (the user, 24 Dec: the small ones turn faster)
    st.spin.forEach((S, i) => M.spinStep(S, dt, { ...st.masks[i], s: st.place[i].s }, sMul, amp));
    let swingNow = 0;
    // drawn largest first, so a small mask's feathers and splash come over a large one's
    const drawOrder = st.masks.map(mk => mk.i).sort((a, c) => st.place[c].s - st.place[a].s || a - c);
    for (let k = 0; k < NM; k++) {
      const i = drawOrder[k], mk = { ...st.masks[i], ...st.place[i], ...st.pos[i] }, L = lives[i], sty = st.style[i], angle = M.swingOf(b, bpb, mk, amp0, st.act) * L.cord, p = M.poseOf(mk, angle, st.bounce[i].x, st.spin[i].a * L.cord), P = st.paint[i];
      st.spinPeak = Math.max(st.spinPeak, Math.abs(st.spin[i].v));
      p.s *= M.popScale(st.pop[i]);
      swingNow = Math.max(swingNow, Math.abs(angle));
      U.pose.set([p.x, p.y, p.angle, p.s], 4 * k);
      U.style.set([sty.spokes, sty.eyes, sty.mouth, Math.max(0, st.bounce[i].x) * 1.1], 4 * k);
      U.life.set([L.reveal, L.cord, L.splash ? L.splash.k : 0, L.splash ? L.splash.mode : 0], 4 * k);
      U.flow.set([st.flow[i].turns % 1, 2 * Math.PI * ((((b / 2) % 1) + 1) % 1), 0, 0], 4 * k);
      U.drop.set(L.splash ? [L.splash.x, L.splash.y, L.splash.R, L.splash.blob] : [0, 0, 0, 0], 4 * k);
      U.dropC.set(M.hueTurn(P.to[0], st.flow[i].turns), 3 * k);
      U.front.set([P.front, p.squash, i, 0], 4 * k);
      for (let s = 0; s < 4; s++) { U.from.set(P.from[s], 12 * k + 3 * s); U.to.set(P.to[s], 12 * k + 3 * s); }
    }
    st.swingPeak = Math.max(st.swingPeak, swingNow);
    for (let l = 0; l < 3; l++) st.snow[l] = (st.snow[l] + SNOW.SPEED[l] * dt * [7, 11, 15][l]) % SNOW.WRAP;
    st.prevBeats = b;

    // ======================= draw
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f); gl.viewport(0, 0, T.scene.w, T.scene.h);
    const sp = progs.scene, su = sp.u; gl.useProgram(sp.p);
    gl.uniform2f(su.uRes, T.scene.w, T.scene.h);
    gl.uniform1f(su.uFit, Math.max(1, (16 / 9) / (T.scene.w / T.scene.h)));
    gl.uniform1f(su.uTime, tNow % 1000);
    gl.uniform1f(su.uLamp, 0.75 + 0.25 * st.act);
    gl.uniform3f(su.uSnow, st.snow[0], st.snow[1], st.snow[2]);
    gl.uniform4fv(su.uPose, U.pose); gl.uniform4fv(su.uStyle, U.style); gl.uniform4fv(su.uFront, U.front);
    gl.uniform3fv(su.uFrom, U.from); gl.uniform3fv(su.uTo, U.to);
    gl.uniform4fv(su.uLife, U.life); gl.uniform4fv(su.uFlow, U.flow); gl.uniform4fv(su.uDrop, U.drop); gl.uniform3fv(su.uDropC, U.dropC);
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
    const fronts = st.paint.filter(P => !M.paintDone(P)).length;
    st.view = { bar: Math.floor(b / bpb), beats: b, masks: NM, active: who, fronts, places: st.place.map((p, i) => ({ x: st.pos[i].x, y: st.pos[i].y, x0: p.x, y0: p.y, s: p.s, g: p.g, turn: st.spin[i].a, on: lives[i].reveal > 0 || !!lives[i].splash })), floatTargets: floatOk, render: [T.scene.w, T.scene.h], canvas: [fw, fh] };
    st.metrics = { act: st.act, w, kicks: st.kicks, kicksFromEnergy: st.kicksFromEnergy, repaints: st.repaints, kickRepaints: st.kickRepaints,
      idleRepaints: st.idleRepaints, triggerRepaints: st.triggerRepaints, fronts, bob, bobPeak: st.bobPeak, bobLow: st.bobLow, spinPeak: st.spinPeak, spinMul: sMul, driftMul: dMul, swingNow, swingPeak: st.swingPeak,
      swayAmp: amp0, every: rate.every, all: rate.all, hue, section: sec, hueTurns: st.hueTurns, masks: NM, active: who,
      alive: lives.filter(L => L.reveal > 0).length, drops: lives.filter(L => L.splash).length, births: st.births, deaths: st.deaths, phases: lives.map(L => L.phase), popPeak: st.popPeak, flowRate: fRate, flowKick: Math.max(...st.flow.map(F => F.kv)),
      beat: { g: BT.g, kick: BT.kick, now: bob } };
  }

  return {
    id: '40-hoop-masks', title: '40 · Hoop Masks',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger(name) { return name === 'repaint' ? press(1) : false; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get triggerLog() { return st.triggerLog; }, get triggerEnv() { return st.triggerEnv; },
      get frames() { return st.frames; }, get renderScale() { return scale; } },
  };
}

// the #85 manifest: macros, triggers, detail inputs (the host reads the same lists)
export const MACROS = [
  { slot: 'macro1', name: 'paint', label: 'paint: a bar … every other beat … every beat', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'sway', label: 'sway: still … a wide swing', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'spin', label: 'spin: none … slow … quick', default: 0.5, quantise: 'none' },
  { slot: 'macro4', name: 'drift', label: 'drift: still … slow … quick', default: 0.5, quantise: 'none' },
  { slot: 'macro5', name: 'intensity', label: 'intensity', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'repaint', label: 'repaint all', key: 'Z', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
// controls (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md; host/map.js reads it): beat first, then the ranges, then the button
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  { name: 'paint', label: 'paint', kind: 'range', default: 0.5 },
  { name: 'sway', label: 'sway', kind: 'range', default: 0.5 },
  { name: 'spin', label: 'spin', kind: 'range', default: 0.5 },
  { name: 'intensity', label: 'intensity', kind: 'range', default: 0.5 },
  // the fifth range: the map's knob5 (row 2). Not on the old *Knob route: its row has four pots a slot
  { name: 'drift', label: 'drift speed', kind: 'range', default: 0.5 },
  { name: 'repaint', label: 'repaint all', kind: 'action' },
];
export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.5, min: 0.25, max: 1 },
];
// macro 5 → the light (0.6 … 1.4 ×; 1 at the default 0.5)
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
  title: '40 · Hoop Masks', hudName: '40 hoop masks', surface: 'masks',
  theme: { text: '#ece4dc', h3: '#d9822b', label: '#cfc9bb', border: '#2a2018', button: '#0d0a08', on: '#2a1c10', onBorder: '#d9822b', link: '#7fc8e8' },
  drop: [16, 0], lanes: ['kick'], knobs: { paint: 2, sway: 3, spin: 4 }, macroAliases: ['paint', 'sway', 'spin', 'drift'], detail: [],
  // ?qaFront= (0..1): every living mask held mid-repaint, the front that far out; ?qaLifeAt= (a beat): every mask's
  // life held at that beat (a drop falling, a mask forming, one drawing back): for stills and the box's variants
  setup({ num }) {
    const qf = num('qaFront', 0, 1), ql = num('qaLifeAt', 0, 1e6);
    return () => ({ qaFront: Number.isFinite(qf) ? qf : undefined, qaLifeAt: Number.isFinite(ql) ? ql : undefined });
  },
  hud: (m, v) => ` · mask ${['left', 'middle', 'right'][v.active] || '-'} · repaints ${m.repaints} · every ${m.every}${m.all ? ' (all)' : ''} · beat ${m.w.toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get masks() {
      const m = S.metrics || {}, v = S.view || {};
      return { act: m.act, w: m.w, kicks: m.kicks, kicksFromEnergy: m.kicksFromEnergy, repaints: m.repaints, kickRepaints: m.kickRepaints,
        idleRepaints: m.idleRepaints, triggerRepaints: m.triggerRepaints, fronts: m.fronts, alive: m.alive, drops: m.drops, births: m.births, deaths: m.deaths, phases: m.phases, flowRate: m.flowRate, flowKick: m.flowKick, popPeak: m.popPeak, bob: m.bob, bobPeak: m.bobPeak, bobLow: m.bobLow, spinPeak: m.spinPeak, spinMul: m.spinMul, driftMul: m.driftMul, swingPeak: m.swingPeak,
        swayAmp: m.swayAmp, every: m.every, all: m.all, hue: m.hue, section: m.section, hueTurns: m.hueTurns, masks: m.masks, active: m.active, beats: v.beats,
        knobs: knobsOf(params, ['paint', 'sway', 'spin']), controls: state.ctlNow };
    },
    comfort: { BOB_MAX: M.BOUNCE.CAP, SWAY_MAX: M.SWAY.TOP },
  }),
};
