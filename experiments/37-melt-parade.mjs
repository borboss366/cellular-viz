// 37 · Melt Parade: the scene as a #85 module (init / resize / frame / press / release / dispose / reset, qa), hosted
// by scene-host.js with no page of its own: scene.html?s=37-melt-parade. Its adapter is the HOST export at the end.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1):
//   reference  a 1980s Saturday-morning cartoon parade on a Memphis-style squiggle print: everyday objects with
//              rubber-hose legs (a toaster, a sneaker, a cactus, a TV, a teapot; our own drawings) marching in a line,
//              drawn in thick marker outlines that boil (redrawn a little differently on each sixteenth)
//   palette    true black ground. The print's squiggles, zigzags, triangles and confetti in deep teal #1aa39b,
//              magenta #d8337f and mustard #e7a91f, held low (about a fifth of full) so it reads as wallpaper. The
//              marchers in flat cartoon fills (toaster mint #58c7b8, sneaker pink #ff5d8f, cactus green #4fbf5a, TV
//              violet #8a6be8, teapot gold #f2b632), outlined in cream #fff1d2; the accent is the eyes' white
//   light      flat cartoon colour, no shading; what is bright is small: the cream outlines and the eyes. A black
//              halo round each marcher (a sticker's cut line) keeps them off the print; the print stays mid-dark
//   motion     within a beat: one step, a foot strikes on the beat, the body bobs and squashes, the arms swing, the
//              print scrolls back a stride (the line walks); across a bar: one marcher melts (sags, drips into a
//              puddle) and rises again as the next object in the line, going down the line one a bar; across a
//              section (16 bars): the print's three hues rotate one place, so the same squiggles change colour
//   kick       the eyes pop (a fast swell, pupils to pins, a little boing back) and the toast hops; the strike's
//              squash. No beat: they march to the music's own energy, eyes popping on its kicks; silence: they
//              stand still and blink, the outlines keep boiling, the print drifts slowly
// Drawing: one 2D pass (the print, then each marcher as distance fields) into a float target at the render scale,
// then the final pass (a soft clip, sRGB by hand, ±0.5/255 dither).
import * as M from './37-melt-parade-math.mjs';

// The objects built (stage one was the toaster alone, as the line's middle slot)
const CAST = M.TYPES;

const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const NM = M.LINE.N, NT = M.TYPES.length;
const SCENE_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uFit, uScroll, uBoil, uWob, uDens, uPatL, uSize, uGround;
uniform vec3 uHue[3];
uniform vec3 uInk, uEyeC, uPupilC, uCheek;
uniform vec3 uFill[${NT * 3}];
// a marcher: x, its object, the one it is turning into, the morph; the melt, the eyes' pop, the blink, its seed
uniform vec4 uMa[${NM}], uMb[${NM}];
// the pose, shared (they march in step): the left foot (x, y), the right; the body's lift, squash, arm swing; knees
uniform vec4 uFeet, uPose;
uniform vec2 uKnee;
uniform int uN;
out vec4 o;

#define CELL ${M.PATTERN.CELL.toFixed(3)}
#define OUTW ${(M.WOBBLE.WIDTH * 0.5).toFixed(4)}
#define HALO 0.012
#define HIPY 0.24
#define HIPX ${M.GAIT.HIP.toFixed(3)}
#define LEGW 0.0125

// Dave Hoskins' hash (no sin), value noise
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x + s * p.y, -s * p.x + c * p.y); }
float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float sdSeg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
float sdEll(vec2 p, vec2 r) { float k = length(p / r); return (k - 1.0) * min(r.x, r.y); }
// Inigo Quilez's triangle
float sdTri(vec2 p, vec2 p0, vec2 p1, vec2 p2) {
  vec2 e0 = p1 - p0, e1 = p2 - p1, e2 = p0 - p2, v0 = p - p0, v1 = p - p1, v2 = p - p2;
  vec2 q0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0), q1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0), q2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
  float s = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(min(vec2(dot(q0, q0), s * (v0.x * e0.y - v0.y * e0.x)), vec2(dot(q1, q1), s * (v1.x * e1.y - v1.y * e1.x))), vec2(dot(q2, q2), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}

// ---------------------------------------------------------------- the print
// Memphis-style tiles: each cell holds one mark (a squiggle, a zigzag, a triangle, a ring, confetti) at a seeded spot
// and angle, in one of the three hues; the neighbours are looked at too, so a mark may cross its cell's edge
vec3 pattern(vec2 uv, float px) {
  vec2 pp = uv + vec2(uScroll, 0.0);
  vec2 cell = floor(pp / CELL);
  vec3 col = vec3(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = cell + vec2(i, j);
    float h0 = hash12(c * 1.37 + 3.1), h1 = hash12(c * 2.11 + 7.7), h2 = hash12(c * 0.73 + 11.3), h3 = hash12(c * 3.3 + 1.9), h4 = hash12(c * 5.1 + 0.3);
    if (h0 > uDens) continue;
    vec2 ctr = (c + 0.5 + (vec2(h1, h2) - 0.5) * 0.45) * CELL;
    vec2 lp = rot(pp - ctr, h3 * 6.2831);
    if (dot(lp, lp) > CELL * CELL * 0.5) continue;
    float kind = floor(h4 * 5.0), d;
    if (kind < 1.0) {
      // a squiggle: a sine line, its distance divided by its slope (near enough for a line this wide)
      float x = clamp(lp.x, -0.12, 0.12), f = 0.03 * sin(x * 40.0), df = 1.2 * cos(x * 40.0);
      d = length(vec2(lp.x - x, (lp.y - f) / sqrt(1.0 + df * df))) - 0.011;
    } else if (kind < 2.0) {
      // a zigzag
      float x = clamp(lp.x, -0.11, 0.11), z = abs(fract(x * 9.0 + 0.25) * 2.0 - 1.0) * 2.0 - 1.0;
      d = length(vec2(lp.x - x, (lp.y - 0.028 * z) / 1.15)) - 0.01;
    } else if (kind < 3.0) {
      d = abs(sdTri(lp, vec2(-0.06, -0.045), vec2(0.06, -0.045), vec2(0.0, 0.06))) - 0.009;
    } else if (kind < 4.0) {
      d = abs(length(lp) - 0.045) - 0.01;
    } else {
      // confetti: three short dashes
      d = 1e3;
      for (int k = 0; k < 3; k++) {
        vec2 o = vec2(hash12(c + float(k) * 3.7), hash12(c * 1.9 + float(k) * 5.3)) - 0.5;
        vec2 lq = rot(lp - o * 0.16, float(k) * 1.3);
        d = min(d, sdSeg(lq, vec2(-0.018, 0.0), vec2(0.018, 0.0)) - 0.009);
      }
    }
    float cov = 1.0 - smoothstep(-px, px, d);
    vec3 hue = uHue[int(h2 * 2.999)];
    col = max(col, hue * cov);
  }
  return col;
}

// ---------------------------------------------------------------- the objects
// One object at q (its own frame: the soles on y = 0, the hips at HIPY, facing +x, the way they march). Returns the
// silhouette's distance; sec: the second colour's part; front: 1 when that part is drawn over the body, 0 behind;
// det: its detail lines (drawn in the outline's cream); face: the eyes' height, their spacing, their size, the mouth's
// height. pop is the eyes' pop (0 … ~1), which also hops the toast, the lid and the antennae. All our own drawings.
float capsule(vec2 q, vec2 a, vec2 b, float r) { return sdSeg(q, a, b) - r; }
float object(int k, vec2 q, float pop, out float sec, out float front, out float det, out vec4 face) {
  float hop = 0.035 * max(pop, 0.0);
  if (k == 0) {
    // the toaster: a rounded box with a lever on its side, two slices of toast standing up out of its slots, a dial
    // and a chrome trim line on its front
    float body = sdBox(q - vec2(0.0, 0.405), vec2(0.235, 0.165), 0.075);
    body = min(body, sdBox(q - vec2(0.255, 0.47), vec2(0.04, 0.017), 0.012));
    sec = min(sdBox(q - vec2(-0.09, 0.6 + hop), vec2(0.062, 0.07), 0.04), sdBox(q - vec2(0.085, 0.605 + hop * 1.3), vec2(0.062, 0.07), 0.04));
    front = 0.0;
    det = min(abs(length(q - vec2(0.17, 0.305)) - 0.024) - 0.004, sdSeg(q, vec2(-0.19, 0.285), vec2(0.11, 0.285)) - 0.004);
    face = vec4(0.45, 0.088, 0.066, 0.335);
    return body;
  }
  if (k == 1) {
    // the sneaker: a high-top seen from the side, toe forward, a thick white sole with a toe cap, laces across the
    // tongue, stitching round the collar (plain: no stripe, no mark)
    float upper = sdBox(q - vec2(-0.09, 0.46), vec2(0.13, 0.19), 0.09);
    upper = smin(upper, sdEll(q - vec2(0.1, 0.355), vec2(0.17, 0.09)), 0.07);
    float sole = sdBox(q - vec2(0.02, 0.285), vec2(0.27, 0.04), 0.035);
    float cap = sdEll(q - vec2(0.2, 0.33), vec2(0.08, 0.055));
    sec = min(sole, max(cap, -sdBox(q - vec2(0.0, 0.2), vec2(0.4, 0.13), 0.0)));
    front = 1.0;
    float laces = 1e3;
    for (int i = 0; i < 3; i++) {
      vec2 c = vec2(0.03 + 0.045 * float(i), 0.5 - 0.045 * float(i));
      laces = min(laces, sdSeg(q, c + vec2(-0.03, -0.025), c + vec2(0.03, 0.025)));
    }
    det = min(laces - 0.006, abs(sdBox(q - vec2(-0.09, 0.62 + hop * 0.5), vec2(0.1, 0.012), 0.012)) - 0.004);
    face = vec4(0.47, 0.075, 0.056, 0.38);
    return min(upper, sole);
  }
  if (k == 2) {
    // the cactus: a tall rounded column with two bent arms, in a pink pot with a rim, a pink flower on its head that
    // hops on the kick; spines as little ticks
    float body = sdBox(q - vec2(0.0, 0.53), vec2(0.115, 0.22), 0.115);
    body = smin(body, min(capsule(q, vec2(-0.1, 0.47), vec2(-0.21, 0.47), 0.045), capsule(q, vec2(-0.21, 0.47), vec2(-0.21, 0.6), 0.045)), 0.03);
    body = smin(body, min(capsule(q, vec2(0.1, 0.41), vec2(0.2, 0.41), 0.04), capsule(q, vec2(0.2, 0.41), vec2(0.2, 0.52), 0.04)), 0.03);
    float pot = sdBox(q - vec2(0.0, 0.29), vec2(0.13 - (0.31 - q.y) * 0.25, 0.06), 0.02);
    float rim = sdBox(q - vec2(0.0, 0.355), vec2(0.165, 0.025), 0.015);
    vec2 fq = q - vec2(0.02, 0.775 + hop * 1.4);
    float petal = 1e3;
    for (int i = 0; i < 5; i++) { float a = float(i) * 1.2566; petal = min(petal, length(fq - 0.035 * vec2(cos(a), sin(a))) - 0.028); }
    sec = min(min(pot, rim), petal);
    front = 1.0;
    float ticks = 1e3;
    for (int i = 0; i < 6; i++) {
      vec2 c = vec2(i < 3 ? -0.07 : 0.075, 0.62 - 0.1 * float(i % 3) + (i < 3 ? 0.0 : 0.04));
      ticks = min(ticks, sdSeg(q, c, c + vec2(i < 3 ? -0.018 : 0.018, 0.012)));
    }
    det = ticks - 0.005;
    face = vec4(0.58, 0.058, 0.05, 0.495);
    return body;
  }
  if (k == 3) {
    // the TV: an old set with a rounded cabinet, two rabbit-ear antennae that spring up on the kick, a glowing screen
    // (the face is on it) and two dials beside it
    float body = sdBox(q - vec2(0.0, 0.44), vec2(0.25, 0.19), 0.06);
    float ears = min(capsule(q, vec2(-0.03, 0.62), vec2(-0.14, 0.78 + hop), 0.011), capsule(q, vec2(0.03, 0.62), vec2(0.15, 0.76 + hop * 1.3), 0.011));
    ears = min(ears, min(length(q - vec2(-0.14, 0.78 + hop)) - 0.025, length(q - vec2(0.15, 0.76 + hop * 1.3)) - 0.025));
    body = min(body, ears);
    body = smin(body, sdBox(q - vec2(0.0, 0.64), vec2(0.06, 0.02), 0.015), 0.02);
    sec = sdBox(q - vec2(-0.035, 0.44), vec2(0.165, 0.14), 0.055);
    front = 1.0;
    det = min(abs(length(q - vec2(0.19, 0.5)) - 0.024) - 0.004, abs(length(q - vec2(0.19, 0.39)) - 0.024) - 0.004);
    det = min(det, sdSeg(q, vec2(0.17, 0.3), vec2(0.21, 0.3)) - 0.004);
    face = vec4(0.47, 0.075, 0.058, 0.37);
    return body;
  }
  // the teapot: a round belly on a foot, a lid with a knob that lifts on the kick, a spout forward and a handle behind,
  // a wavy stripe round its middle
  float body = sdEll(q - vec2(0.0, 0.43), vec2(0.205, 0.165));
  body = smin(body, sdBox(q - vec2(0.0, 0.275), vec2(0.12, 0.03), 0.02), 0.03);
  float sp = 1e3;
  for (int i = 0; i < 4; i++) {
    float t0 = float(i) / 4.0, t1 = float(i + 1) / 4.0;
    vec2 a = vec2(0.16 + 0.15 * t0, 0.38 + 0.2 * t0 * t0), b = vec2(0.16 + 0.15 * t1, 0.38 + 0.2 * t1 * t1);
    sp = min(sp, capsule(q, a, b, mix(0.05, 0.022, t1)));
  }
  body = smin(body, sp, 0.03);
  float handle = abs(length(q - vec2(-0.21, 0.44)) - 0.075) - 0.02;
  body = min(body, max(handle, q.x + 0.19));
  sec = min(sdEll(q - vec2(0.0, 0.59 + hop), vec2(0.11, 0.035)), length(q - vec2(0.0, 0.64 + hop * 1.3)) - 0.03);
  front = 0.0;
  det = abs(q.y - 0.31 - 0.012 * sin(q.x * 45.0)) - 0.005;
  det = max(det, sdEll(q - vec2(0.0, 0.43), vec2(0.18, 0.15)));
  face = vec4(0.46, 0.08, 0.058, 0.37);
  return body;
}
// where an object's arms hang from (half its width, the height), so the arms meet its sides
vec2 shoulderOf(int k) { return k == 0 ? vec2(0.235, 0.4) : k == 1 ? vec2(0.2, 0.45) : k == 2 ? vec2(0.12, 0.5) : k == 3 ? vec2(0.25, 0.42) : vec2(0.2, 0.43); }

// mixing two fills in Oklab, so a melt's middle is not a muddy grey (Björn Ottosson's matrices)
vec3 toLab(vec3 c) {
  vec3 l = pow(max(mat3(0.4122214708, 0.2119034982, 0.0883024619, 0.5363325363, 0.6806995451, 0.2817188376, 0.0514459929, 0.1073969566, 0.6299787005) * c, 0.0), vec3(1.0 / 3.0));
  return mat3(0.2104542553, 1.9779984951, 0.0259040371, 0.793617785, -2.428592205, 0.7827717662, -0.0040720468, 0.4505937099, -0.808675766) * l;
}
vec3 fromLab(vec3 L) {
  vec3 l = mat3(1.0, 1.0, 1.0, 0.3963377774, -0.1055613458, -0.0894841775, 0.2158037573, -0.0638541728, -1.291485548) * L;
  return max(mat3(4.0767416621, -1.2684380046, -0.0041960863, -3.3077115913, 2.6097574011, -0.7034186147, 0.2309699292, -0.3413193965, 1.707614701) * (l * l * l), 0.0);
}
vec3 mixLab(vec3 a, vec3 b, float t) { return t <= 0.0 ? a : t >= 1.0 ? b : fromLab(mix(toLab(a), toLab(b), t)); }
// a filled part with its outline: the fill, then the cream line of half-width w on its edge
void inked(inout vec3 col, float d, vec3 fill, float w, float px) {
  col = mix(col, fill, 1.0 - smoothstep(-px, px, d));
  col = mix(col, uInk, 1.0 - smoothstep(-px, px, abs(d) - w));
}
// a line of half-width w (a leg, a detail): cream
void line(inout vec3 col, float d, float w, float a, float px) { col = mix(col, uInk, a * (1.0 - smoothstep(-px, px, d - w))); }

void marcher(inout vec3 col, vec2 p0, int idx, float px) {
  vec4 A = uMa[idx], B = uMb[idx];
  int ka = int(A.y + 0.5), kb = int(A.z + 0.5);
  float mo = A.w, m = B.x, pop = B.y, blink = B.z, seed = B.w;
  float sx = 1.0 + ${M.MELT.WIDEN.toFixed(3)} * m, sy = 1.0 - ${M.MELT.SQUASH.toFixed(3)} * m;
  if (abs(p0.x) > 0.5 * sx + 0.12 || p0.y > 0.95 || p0.y < -0.12) return;
  // the boil: the whole drawing wobbles, a new wobble each sixteenth; the line's width wanders along it
  vec2 p = p0 + (vec2(vnoise(p0 * 7.0 + uBoil * 1.7 + seed), vnoise(p0 * 7.0 + uBoil * 2.3 + seed + 5.0)) - 0.5) * 2.0 * uWob;
  float w = OUTW * (0.7 + 0.6 * vnoise(p0 * 6.0 + uBoil * 3.1 + seed));
  float amp = 1.0 - m;                             // melting, they stop marching
  float lift = uPose.x * amp, sq = uPose.y * amp;
  // the body: its lift and the strike's squash, and the melt's sag (squashed to the ground and widened)
  float bsy = sy * (1.0 - sq), bsx = sx * (1.0 + 0.5 * sq);
  vec2 q = vec2(p.x / bsx, (p.y - lift) / bsy);
  float secA, frA, detA, secB, frB, detB; vec4 fA, fB;
  float bA = object(ka, q, pop, secA, frA, detA, fA), bB = object(kb, q, pop, secB, frB, detB, fB);
  // a distance in q to one in p: squashed and widened, the field is scaled differently across and down, so it is read
  // along the body's normal (from its gradient, only while it melts; otherwise the strike's squash is near 1)
  float ds = min(bsx, bsy);
  if (m > 0.01) {
    float e = 0.004, s0, s1, s2; vec4 f0;
    vec2 g = vec2(mix(object(ka, q + vec2(e, 0.0), pop, s0, s1, s2, f0), object(kb, q + vec2(e, 0.0), pop, s0, s1, s2, f0), mo),
                  mix(object(ka, q + vec2(0.0, e), pop, s0, s1, s2, f0), object(kb, q + vec2(0.0, e), pop, s0, s1, s2, f0), mo)) - mix(bA, bB, mo);
    vec2 n = g / max(1e-6, length(g));
    ds = 1.0 / length(n / vec2(bsx, bsy));
  }
  float body = mix(bA, bB, mo) * ds, sec = mix(secA, secB, mo) * ds, det = mix(detA, detB, mo) * ds, fr = mix(frA, frB, mo);
  vec4 face = mix(fA, fB, mo);
  vec3 fill = mixLab(uFill[ka * 3], uFill[kb * 3], mo), fill2 = mixLab(uFill[ka * 3 + 1], uFill[kb * 3 + 1], mo), feetC = mixLab(uFill[ka * 3 + 2], uFill[kb * 3 + 2], mo);
  // the melt: drips hanging from the sagging body and a puddle spreading on the ground
  if (m > 0.002) {
    float bot = (HIPY + 0.02) * bsy + lift;
    for (int k = 0; k < 4; k++) {
      float hx = hash12(vec2(seed * 7.1 + float(k), 3.3)), hl = hash12(vec2(seed * 3.7 + float(k), 9.1));
      float x = ((float(k) + 0.5) / 4.0 * 2.0 - 1.0 + (hx - 0.5) * 0.35) * 0.2 * sx;
      float len = ${M.MELT.DRIP.toFixed(3)} * (0.5 + hl) * smoothstep(0.0, 0.7, m);
      vec2 a = vec2(x, bot + 0.03), b = vec2(x, max(0.0, bot - len));
      float dd = min(sdSeg(p, a, b) - 0.022 * (0.6 + 0.4 * m), length(p - b) - 0.03 * (0.5 + 0.5 * m));
      body = smin(body, dd, 0.035);
    }
    float pm = smoothstep(0.25, 0.8, m);
    float pd = sdEll(p - vec2(0.0, 0.02 * pm), vec2(0.05 + 0.33 * pm, 0.01 + 0.04 * pm));
    if (pm > 0.01) body = smin(body, pd, 0.06 * pm + 0.001);
  }
  // the legs: rubber hoses from the hips to the feet, the knee pushed forward and up as the foot lifts
  vec2 fl = uFeet.xy * amp, fR = uFeet.zw * amp;
  float legs = 1e3, shoes = 1e3, legsAll;
  for (int s = 0; s < 2; s++) {
    float side = s == 0 ? -1.0 : 1.0;
    vec2 f = s == 0 ? fl : fR;
    float kn = (s == 0 ? uKnee.x : uKnee.y) * amp;
    vec2 hip = vec2(side * HIPX * bsx, HIPY * bsy + lift), foot = vec2(side * HIPX + f.x, f.y + 0.03);
    vec2 knee = mix(hip, foot, 0.5) + vec2(0.06 * kn + 0.012, 0.03 * kn);
    legs = min(legs, min(sdSeg(p, hip, knee), sdSeg(p, knee, foot)));
    // a plain rounded shoe, toe forward
    shoes = min(shoes, sdEll(p - foot - vec2(0.022, -0.008), vec2(0.052, 0.03)));
  }
  legs -= LEGW * (1.0 - m);
  shoes += 0.03 * m;                                 // the shoes sink into the puddle
  // the arms: short hoses from the sides, swinging opposite the legs, a round hand on each
  float arms = 1e3, hands = 1e3;
  for (int s = 0; s < 2; s++) {
    float side = s == 0 ? -1.0 : 1.0;
    vec2 sho = mix(shoulderOf(ka), shoulderOf(kb), mo);
    vec2 sh = vec2(side * sho.x * bsx, sho.y * bsy + lift);
    float sw = uPose.z * side * amp;
    vec2 hand = sh + vec2(side * 0.055 + 0.07 * sin(sw), -0.1 + 0.02 * abs(sin(sw)));
    arms = min(arms, sdSeg(p, sh, mix(sh, hand, 0.5) + vec2(side * 0.02, 0.0)));
    arms = min(arms, sdSeg(p, mix(sh, hand, 0.5) + vec2(side * 0.02, 0.0), hand));
    hands = min(hands, length(p - hand) - 0.024);
  }
  arms = mix(arms - LEGW, 1e3, smoothstep(0.2, 0.5, m));
  hands = mix(hands, 1e3, smoothstep(0.2, 0.5, m));
  float dAll = min(min(body, sec), min(min(legs, shoes), min(arms, hands)));
  // a soft dark shadow under them, then the sticker's black halo
  float shadow = sdEll(p, vec2(0.3 * sx, 0.035));
  col *= 1.0 - 0.75 * (1.0 - smoothstep(-0.02, 0.03, shadow));
  col *= smoothstep(w + HALO - px, w + HALO + px, dAll);
  line(col, legs, w, 1.0, px);
  col = mix(col, uInk, 1.0 - smoothstep(-px, px, legs));
  inked(col, shoes, feetC, w, px);
  if (fr < 0.5) inked(col, sec, fill2, w, px);
  inked(col, body, fill, w, px);
  if (fr >= 0.5) inked(col, sec, fill2, w, px);
  line(col, det, w * 0.6, 1.0 - smoothstep(0.0, 0.35, m), px);
  // the face rides the sag down; the eyes pop on the kick, pupils to pins; a blink shuts them
  vec2 fc = vec2(0.0, face.x * bsy + lift);
  float er = face.z * (1.0 + pop) * (1.0 - 0.25 * m), look = 0.022;
  for (int s = 0; s < 2; s++) {
    float side = s == 0 ? -1.0 : 1.0;
    vec2 e = p - fc - vec2(side * face.y * bsx + 0.012, 0.012 * max(pop, 0.0));
    vec2 eb = vec2(e.x, e.y / max(0.08, 1.0 - blink));
    float de = (length(eb) - er) * min(1.0, max(0.08, 1.0 - blink));
    inked(col, de, uEyeC, w * 0.85, px);
    float pr = er * ${M.EYE.PUPIL.toFixed(3)} * (1.0 - 0.55 * clamp(pop, 0.0, 1.0));
    col = mix(col, uPupilC, (1.0 - smoothstep(-px, px, length(eb - vec2(look, -0.004)) - pr)) * step(blink, 0.6));
  }
  // cheeks and a mouth: a smile, opening to an "o" with the pop
  for (int s = 0; s < 2; s++) {
    float side = s == 0 ? -1.0 : 1.0;
    float dc = sdEll(p - fc - vec2(side * (face.y + 0.075) * bsx + 0.012, -0.075 * bsy), vec2(0.028, 0.016));
    col = mix(col, uCheek, 0.85 * (1.0 - smoothstep(-px, px, dc)) * (1.0 - m));
  }
  vec2 mp = p - vec2(0.02, face.w * bsy + lift);
  float o_ = clamp(pop * 1.8, 0.0, 1.0);
  float smile = max(abs(length(mp - vec2(0.0, 0.045)) - 0.045) - w * 0.7, mp.y - 0.025);
  float ohh = sdEll(mp - vec2(0.0, 0.0), vec2(0.022, 0.03) * (0.6 + 0.4 * o_));
  if (o_ > 0.05) inked(col, mix(smile, ohh, o_) , uPupilC, w * 0.7, px);
  else line(col, smile, 0.0, 1.0, px);
  // the arms over the body's side
  line(col, arms, w, 1.0, px);
  col = mix(col, uInk, 1.0 - smoothstep(-px, px, arms));
  inked(col, hands, uEyeC, w * 0.8, px);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y * 2.0 * uFit;   // ±1 high, ±16/9 wide (fitted)
  float px = 2.0 * uFit / uRes.y;
  vec3 col = pattern(uv, px) * uPatL;
  for (int i = 0; i < ${NM}; i++) {
    if (i >= uN) break;
    marcher(col, (uv - vec2(uMa[i].x, uGround)) / uSize, i, px / uSize);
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
  c *= 0.82 + 0.18 * pow(16.0 * uv.x * uv.y * (1.0 - uv.x) * (1.0 - uv.y), 0.25);   // a light vignette
  // a soft clip, not ACES: flat cartoon colour already in 0..1, which a filmic curve would grey
  c = mix(c, 0.85 + 0.15 * (1.0 - exp(-(c - 0.85) / 0.15)), step(0.85, c));
  c = srgb(c) * uOpacity;
  c += (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0;   // ±0.5/255: no banding
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export function createScene() {
  let gl = null, W = 0, H = 0, progs = null, T = null, floatOk = false, scale = 0.5;
  const st = {
    seed: 1, phase: null, off: 0, lastRate: null, prevBeats: null, lastT: null, act: 0, kickAt: -1e9, popAt: -1e9, popBig: 0,
    onset: M.onsetCreate(), shift: 0, allMelt: null, pending: [], triggerLog: [], triggerEnv: [0, 0], frames: 0, metrics: {}, view: null,
    kicks: 0, kicksFromEnergy: 0, melts: 0, lastMeltBar: null, popPeak: 0, squashPeak: 0, steps: 0, lastStep: null,
  };

  function compile(fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS_FULL], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); gl.deleteProgram(p); throw new Error('37 melt parade shader: ' + log); }
      gl.attachShader(p, s); gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error('37 melt parade link: ' + log); }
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
    if (!ok) { gl.deleteFramebuffer(f); gl.deleteTexture(t); throw new Error(`37 melt parade: framebuffer ${w}x${h} incomplete`); }
    return { t, f, w, h };
  }
  function freeTargets() { if (T) { gl.deleteTexture(T.scene.t); gl.deleteFramebuffer(T.scene.f); } T = null; }
  // the print and the marchers at the render scale (960x540 at 1080p by default, the capture size)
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
    st.phase = null; st.off = 0; st.lastRate = null; st.prevBeats = null; st.lastT = null; st.kickAt = -1e9; st.popAt = -1e9;
    st.onset = M.onsetCreate(); st.shift = 0; st.allMelt = null; st.pending = []; st.lastMeltBar = null; st.lastStep = null;
  }

  // triggers: 1 "melt" (the whole line melts at once, over a bar, into the next objects); 2 "pop" (the eyes pop wide)
  function press(slot, holdMs = 0, now = performance.now()) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: null, quantisedTo: now, fired: null };
    st.triggerLog.push(e); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot !== 1 && slot !== 2) { e.fired = false; return false; }
    st.pending.push({ slot, e });
    return true;
  }
  function release() { return true; }

  const FILLS = new Float32Array(NT * 9);
  M.TYPES.forEach((n, k) => { const F = M.FILLS[n]; FILLS.set([...M.hexToLinear(F.body), ...M.hexToLinear(F.second), ...M.hexToLinear(F.feet)], k * 9); });
  const MA = new Float32Array(NM * 4), MB = new Float32Array(NM * 4);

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
    const E = energy || { kick: 0, level: 0 };
    const level = Number.isFinite(E.level) ? E.level : 0;
    st.act += (M.clamp01(w + (1 - w) * level * 1.6) - st.act) * (1 - Math.exp(-dt / 0.6));
    const BT = M.beatTerms(ctl.beatGain);
    const rate = M.paceRate(ctl.pace ?? 0.5);

    // the steps: on the clock with a beat (a foot strikes on each beat); without one, at the music's energy. Coming
    // back to the clock the offset eases to a whole number of strides (even, so the same foot leads)
    if (st.phase === null) { st.phase = b * rate; st.off = 0; }
    if (st.lastRate !== null && rate !== st.lastRate) st.off = st.phase - b * rate;
    st.lastRate = rate;
    if (w >= 0.5) {
      const even = 2 * Math.round(st.off / 2);
      st.off += (even - st.off) * (1 - Math.exp(-dt / 0.4));
      st.phase = b * rate + st.off;
    } else {
      st.phase += dt * (bpm / 60) * rate * M.clamp01(level * 1.6);
      st.off = st.phase - b * rate;
    }
    const step = Math.floor(st.phase);
    if (st.lastStep !== null && step > st.lastStep && !jumped) st.steps += Math.min(8, step - st.lastStep);   // a seek steps nothing
    st.lastStep = step;
    const P = M.poseAt(st.phase, st.act);

    // the kick: the clock's kicks this frame (ages in s), else the beat crossing; no beat: the music's own onsets
    let nk = 0;
    if (!jumped && w >= 0.5) {
      if (Array.isArray(kicks) && kicks.length) { nk = kicks.length; st.kickAt = b - Math.min(...kicks.map(a => (Number.isFinite(a) ? a : 0))) * bpm / 60; }
      else if (!Array.isArray(kicks) && st.prevBeats !== null && Math.floor(b) > Math.floor(st.prevBeats)) { nk = 1; st.kickAt = Math.floor(b); }
    }
    const fromEnergy = !jumped && M.energyOnset(st.onset, E.kick, tNow) && w < 0.5;
    if (fromEnergy) { st.kickAt = b; st.kicksFromEnergy++; }
    st.kicks += nk;
    if (jumped) st.kickAt = -1e9;
    for (const { slot, e } of st.pending.splice(0)) {
      if (slot === 1 && !st.allMelt) st.allMelt = { at: b };
      else if (slot === 2) st.popAt = b;
      e.fired = true; e.firedAt = now;
    }
    const env = M.popEnv(b - st.kickAt), popKick = (w >= 0.5 ? BT.pop * w : BT.pop * (1 - w) * M.clamp01(E.kick * 1.5 + 0.4)) * env;
    const popTrig = M.EYE.POP_CAP * 1.4 * M.popEnv((b - st.popAt) * 0.6);
    const pop = popKick + popTrig;
    st.popPeak = Math.max(st.popPeak, popKick);
    const squash = P.squash * BT.squash;
    st.squashPeak = Math.max(st.squashPeak, squash);

    // the line: who is who, and the melt going down it one a bar
    // (stage one: the toaster alone, as the middle slot of the line, so it melts every fifth bar as it will there)
    const only = CAST.length === 1 ? M.TYPE[CAST[0]] : null;
    const line = only === null ? M.lineAt(b, bpb) : M.lineAt(b, bpb, M.LINE.N, only).filter(s => s.i === 2);
    const n = line.length;
    const bar = Math.floor(b / bpb);
    if (st.lastMeltBar !== null && bar > st.lastMeltBar && !jumped) st.melts++;
    st.lastMeltBar = bar;
    // the melt-all trigger: the whole line over one bar, after which every slot is one object further on
    if (st.allMelt) { const u = (b - st.allMelt.at) / bpb; if (u >= 1 || u < 0 || jumped) { if (u >= 1) st.shift++; st.allMelt = null; } }
    if (only === null && st.shift) for (const s of line) { s.a = (s.a + st.shift) % NT; s.b = (s.b + st.shift) % NT; }
    if (st.allMelt) {
      const mm = M.meltAt((b - st.allMelt.at) / bpb);
      for (const s of line) { s.b = only !== null ? only : M.nextType(s.a); s.melt = mm.melt; s.morph = mm.morph; s.melting = true; }
    }
    const size = M.LINE.SIZE;
    for (let i = 0; i < n; i++) {
      const s = line[i];
      MA.set([s.x, s.a, s.b, s.morph], 4 * i);
      MB.set([s.melt, pop, M.blinkAt(st.seed, s.i, tNow), (st.seed * 13 + s.i * 7 + (s.melting ? bar : 0)) % 97], 4 * i);
    }
    const hues = M.patternHues(b), pat = M.patternOf(ctl.pattern ?? 0.5);
    const scroll = M.scrollOf(st.phase) * size + tNow * 0.01;
    st.prevBeats = b;

    // ======================= draw
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f); gl.viewport(0, 0, T.scene.w, T.scene.h);
    const sp = progs.scene, su = sp.u; gl.useProgram(sp.p);
    gl.uniform2f(su.uRes, T.scene.w, T.scene.h);
    gl.uniform1f(su.uFit, Math.max(1, (16 / 9) / (T.scene.w / T.scene.h)));
    gl.uniform1f(su.uScroll, scroll % 1000);
    gl.uniform1f(su.uBoil, M.boilOf(b) % 997);
    gl.uniform1f(su.uWob, M.WOBBLE.AMP * M.wobbleOf(ctl.wobble ?? 0.5));
    gl.uniform1f(su.uDens, pat.dens); gl.uniform1f(su.uPatL, M.PATTERN.L * pat.light);
    gl.uniform1f(su.uSize, size); gl.uniform1f(su.uGround, M.LINE.GROUND);
    gl.uniform3fv(su.uHue, hues.flat());
    gl.uniform3fv(su.uInk, M.hexToLinear(M.INK)); gl.uniform3fv(su.uEyeC, M.hexToLinear(M.EYE_C));
    gl.uniform3fv(su.uPupilC, M.hexToLinear(M.PUPIL_C)); gl.uniform3fv(su.uCheek, M.hexToLinear(M.CHEEK));
    gl.uniform3fv(su.uFill, FILLS);
    gl.uniform4fv(su.uMa, MA); gl.uniform4fv(su.uMb, MB);
    gl.uniform4f(su.uFeet, P.left.x, P.left.y, P.right.x, P.right.y);
    gl.uniform4f(su.uPose, P.lift, squash, P.arm, 0);
    gl.uniform2f(su.uKnee, P.left.knee, P.right.knee);
    gl.uniform1i(su.uN, n);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null); gl.viewport(0, 0, fw, fh);
    const fp = progs.final, fu = fp.u; gl.useProgram(fp.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.scene.t); gl.uniform1i(fu.uScene, 0);
    gl.uniform2f(fu.uRes, fw, fh);
    gl.uniform1f(fu.uFrame, st.frames % 1024); gl.uniform1f(fu.uOpacity, ctl.opacity ?? 1);
    gl.uniform1f(fu.uExposure, ctl.intensity ?? 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // leave the GL state as found (#85 GL rules)
    gl.bindTexture(gl.TEXTURE_2D, null); gl.useProgram(null);
    st.frames++;
    st.view = { bar, beats: b, section: M.sectionOf(b), marchers: n, line: line.map(s => M.TYPES[s.a]), melting: line.filter(s => s.melting).map(s => s.i),
      floatTargets: floatOk, render: [T.scene.w, T.scene.h], canvas: [fw, fh] };
    st.metrics = { act: st.act, w, phase: st.phase, steps: st.steps, rate, kicks: st.kicks, kicksFromEnergy: st.kicksFromEnergy, melts: st.melts,
      pop, popPeak: st.popPeak, squash, squashPeak: st.squashPeak, scroll, allMelt: !!st.allMelt, shift: st.shift,
      wobble: M.wobbleOf(ctl.wobble ?? 0.5), pattern: M.clamp01(ctl.pattern ?? 0.5),
      beat: { g: BT.g, pop: BT.pop, squash: BT.squash, now: popKick } };
  }

  return {
    id: '37-melt-parade', title: '37 · Melt Parade',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger(name) { const i = ['melt', 'pop'].indexOf(name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get triggerLog() { return st.triggerLog; }, get triggerEnv() { return st.triggerEnv; },
      get frames() { return st.frames; }, get renderScale() { return scale; } },
  };
}

// the #85 manifest: macros, triggers, detail inputs (the host reads the same lists)
export const MACROS = [
  { slot: 'macro1', name: 'pace', label: 'pace', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'wobble', label: 'wobble', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'pattern', label: 'print', default: 0.5, quantise: 'none' },
  { slot: 'macro4', name: 'intensity', label: 'intensity', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'melt', label: 'melt all', key: 'Z', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger2', name: 'pop', label: 'eyes pop', key: 'X', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.5, min: 0.25, max: 1 },
];
// macro 4 → the light (0.6 … 1.4 ×; 1 at the default 0.5)
export const intensityOf = m => 0.6 + 0.8 * M.clamp01(m);
const scene = createScene();
export default {
  ...scene,
  inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL],
  pin: ['seed'], outputs: [],
  macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 1 },
};

// the scene host's adapter (experiments/host/adapters.js has the shape). Knobs: beat on 1 (the host's), pace 2,
// wobble 3, print 4; the print's hues turn every 16 bars, which is the drop
const knobsOf = (params, names) => Object.fromEntries([['beat', params.beatKnob], ...names.map(n => [n, params[n + 'Knob']])]);
export const HOST = {
  title: '37 · Melt Parade', hudName: '37 melt parade', surface: 'print',
  theme: { text: '#fff1d2', h3: '#ff5d8f', label: '#e9dcc4', border: '#3a2a3a', button: '#120a12', on: '#3a1a2c', onBorder: '#ff5d8f', link: '#58c7b8' },
  drop: [16, 0], lanes: ['kick'], knobs: { pace: 2, wobble: 3, pattern: 4 }, macroAliases: ['pace', 'wobble', 'pattern'], detail: [],
  hud: (m, v) => ` · ${v.line.join(' ')}${v.melting.length ? ' · melting ' + v.melting.join(',') : ''} · ${m.rate} a beat · beat ${m.w.toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get parade() {
      const m = S.metrics || {}, v = S.view || {};
      return { act: m.act, w: m.w, phase: m.phase, steps: m.steps, rate: m.rate, kicks: m.kicks, kicksFromEnergy: m.kicksFromEnergy, melts: m.melts,
        pop: m.pop, popPeak: m.popPeak, squash: m.squash, squashPeak: m.squashPeak, scroll: m.scroll, allMelt: m.allMelt, shift: m.shift,
        wobble: m.wobble, pattern: m.pattern, line: v.line, melting: v.melting, section: v.section, beats: v.beats,
        knobs: knobsOf(params, ['pace', 'wobble', 'pattern']), controls: state.ctlNow };
    },
    comfort: { POP_MAX: M.BEAT.POP_CAP, SQUASH_MAX: M.GAIT.SQUASH * M.BEAT.SQUASH_CAP },
  }),
};
