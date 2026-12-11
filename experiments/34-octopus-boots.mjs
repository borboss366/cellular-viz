// 34 · Octopus in Boots: the scene as a #85 module (init / resize / frame / press / release / dispose / reset, qa), hosted
// by scene-host.js with no page of its own: scene.html?s=34-octopus-boots. Its adapter is the HOST export at the end.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1; agreed with the user on 7 Dec, from his own drawing):
//   reference  the user's marker drawing of an octopus in heeled boots, kept as a drawing: purple body, a doubled
//              blue outline that boils a little (redrawn 12 times a second, as hand animation), lavender undersides
//              with suckers, a smile with lashes; centre stage in a dark underwater nightclub
//   palette    true black; body #4b2a9e, outline #2f5fe0, undersides #c9b6e6, boots and gloves #d9606a; accents a
//              warm spotlight and the phone's cyan
//   light      a soft spotlight from above, a pool on the floor under the boots; dim caustic ripples on the back wall
//              and slow bubbles so the frame is never empty; small bright things only: the phone, the lollipop's shine, a glint
//   motion     within a beat: four booted tentacles step in pairs, the heels land on the kick, the body bobs and
//              squashes; across a bar or two: the four gloved tentacles wave and do one bit at a time (a cocktail, a
//              lollipop twirled in the mouth, a fan, the phone, the sunglasses on or off); across a section: a new
//              outfit, spreading from the head as a ripple of colour spots the way an octopus changes colour
//   kick       the heels stomp with a puff of bubbles, the body squashes. No beat: it floats and sways under water,
//              the bits go on slowly
// Drawing: one full-screen pass draws the room and the figure as distance fields into a float target at the render
// scale (the boiling line hides the softness), then a bloom chain (4 downsamples) and the final pass (ACES tone map,
// sRGB by hand, ±0.5/255 dither). The figure's curves come from the CPU each frame (34-octopus-boots-math.mjs).
import * as M from './34-octopus-boots-math.mjs';

const NT = 8, NP = M.N_PTS;
const lerpAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
const fx = x => (Number.isInteger(x) ? x.toFixed(1) : String(x));

const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const SCENE_FS = `#version 300 es
precision highp float; precision highp int;
uniform vec2 uRes;
uniform float uTime, uBoil, uExposure, uFloor;
uniform vec4 uHead, uHeadB, uSkirt;
uniform vec4 uT[${NT * NP}], uTB[${NT}];
uniform vec4 uBoot[4], uGlove[4];
uniform vec4 uDrink, uLolly, uFan, uPhone, uGlass;
uniform vec4 uOutfit;
uniform vec3 uSpot;
out vec4 o;

const vec3 PURPLE = vec3(0.07, 0.023, 0.36), BLUE = vec3(0.028, 0.115, 0.75), LAV = vec3(0.58, 0.47, 0.79);
const vec3 INK = vec3(0.01, 0.008, 0.03), AQUA = vec3(0.05, 0.35, 0.45), CYAN = vec3(0.2, 0.85, 1.0);

uint hu(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float h21(vec2 p) { uvec2 q = uvec2(ivec2(floor(p)) + 32768); return float(hu(q.x * 1973u + hu(q.y * 9277u))) / 4294967295.0; }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float sdSeg(vec2 p, vec2 a, vec2 b, float r) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h) - r; }
float sdEll(vec2 p, vec2 r) { float k = length(p / r); return (k - 1.0) * min(r.x, r.y); }
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float fillA(float d, float aa) { return 1.0 - smoothstep(-aa, aa, d); }

// the marker: fills streaked along a direction, with a few white gaps where the pen skipped
vec3 marker(vec3 col, vec2 p, vec2 dir) {
  vec2 q = vec2(dot(p, dir), dot(p, vec2(-dir.y, dir.x)));
  float streak = vnoise(vec2(q.x * 20.0, q.y * 160.0));
  float gap = smoothstep(0.83, 0.9, vnoise(vec2(q.x * 30.0, q.y * 220.0) + 11.0));
  return mix(col * (0.82 + 0.3 * streak), col * 1.9 + 0.04, 0.5 * gap);
}
// the doubled blue line of the drawing: one on the edge, a thinner one beside it that wanders and breaks
void outline(inout vec3 c, float d, vec2 p, float aa) {
  float l1 = fillA(abs(d) - 0.0032, aa);
  float wob = 0.004 * (vnoise(p * 23.0 + uBoil) - 0.5);
  float l2 = fillA(abs(d - 0.0075 - wob) - 0.0017, aa) * smoothstep(0.25, 0.4, vnoise(p * 9.0 + uBoil * 0.7));
  c = mix(c, BLUE, max(l1, 0.8 * l2));
}

// ======================= the outfits (the skin's pattern); id 0 is the drawing itself
// q: a pattern coordinate (body: around the head's centre; tentacles: along and across), tent: on a tentacle
vec3 outfitCol(int id, vec2 q, bool tent) {
  if (id == 1) {        // sailor: navy and white stripes
    float st = step(0.5, fract((tent ? q.x : q.y) * 15.0));
    return mix(vec3(0.012, 0.02, 0.11), vec3(0.36, 0.36, 0.4), st);
  } else if (id == 2) { // polka: plum with pink dots
    vec2 g = q * 22.0, f = fract(g) - 0.5;
    float dot_ = smoothstep(0.32, 0.26, length(f + (h21(floor(g)) - 0.5) * 0.15));
    return mix(vec3(0.2, 0.025, 0.22), vec3(1.0, 0.27, 0.58), dot_);
  } else if (id == 3) { // leopard: tan with dark rosettes
    vec2 g = q * 16.0, id2 = floor(g), f = fract(g) - 0.5 - (vec2(h21(id2), h21(id2 + 3.0)) - 0.5) * 0.4;
    float r = length(f * vec2(1.0, 1.25));
    float ring = smoothstep(0.26, 0.2, abs(r - 0.22)), mid = smoothstep(0.2, 0.15, r);
    vec3 base = vec3(0.5, 0.25, 0.05);
    return mix(mix(base, base * 0.6, mid), vec3(0.03, 0.012, 0.004), ring);
  } else if (id == 4) { // tuxedo: black, a white shirt front and a red bow tie on the body
    vec3 cc = vec3(0.008, 0.008, 0.012);
    if (!tent) {
      float shirt = step(abs(q.x), 0.06 + 0.5 * (q.y + 0.13)) * step(q.y, -0.03) * step(-0.2, q.y);
      cc = mix(cc, vec3(0.42, 0.42, 0.44), shirt);
      vec2 b = q - vec2(0.0, -0.035);
      float bow = step(abs(b.y), 0.016 * abs(b.x) / 0.03 + 0.004) * step(abs(b.x), 0.03);
      cc = mix(cc, vec3(0.6, 0.02, 0.03), bow);
    }
    return cc;
  } else if (id == 5) { // hawaii: teal with pink flowers, yellow middles
    vec2 g = q * 11.0, id2 = floor(g), f = fract(g) - 0.5 - (vec2(h21(id2 + 9.0), h21(id2 + 4.0)) - 0.5) * 0.3;
    float a = atan(f.y, f.x) + h21(id2) * 6.28, r = length(f);
    float petal = step(r, 0.2 + 0.1 * cos(5.0 * a)) * step(0.5, h21(id2 + 2.0) + 0.3);
    vec3 cc = mix(vec3(0.01, 0.2, 0.2), vec3(1.0, 0.25, 0.45), petal);
    return mix(cc, vec3(1.0, 0.75, 0.1), step(r, 0.06) * petal);
  }
  return PURPLE;
}
vec3 bootCol(int id) {
  if (id == 1) return vec3(0.015, 0.03, 0.16);
  if (id == 2) return vec3(1.0, 0.27, 0.58);
  if (id == 3) return vec3(0.02, 0.015, 0.015);
  if (id == 4) return vec3(0.01, 0.01, 0.012);
  if (id == 5) return vec3(1.0, 0.6, 0.04);
  return vec3(0.69, 0.12, 0.14);
}
// the change: inside the front the new outfit, outside the old; on the front a band of colour spots that open and close
vec3 skin(vec2 p, vec2 q, bool tent, out float bandOut) {
  float r = length(p - uHead.xy), front = uOutfit.z;
  vec3 a = outfitCol(int(uOutfit.x), q, tent), b = outfitCol(int(uOutfit.y), q, tent);
  float k = smoothstep(front + 0.02, front - 0.02, r);
  vec3 cc = mix(a, b, k);
  float band = front < 0.0 ? 0.0 : 1.0 - smoothstep(0.0, ${fx(M.FRONT_WIDTH)}, abs(r - front));
  vec2 g = p * 70.0, f = fract(g) - 0.5;
  float cell = h21(floor(g)), open = band * (0.5 + 0.5 * sin(uTime * 9.0 + cell * 6.28));
  float spot = smoothstep(0.42 * open, 0.42 * open - 0.12, length(f));
  cc = mix(cc, mix(vec3(0.5, 0.08, 0.02), vec3(0.9, 0.6, 0.1), cell), spot * band);
  bandOut = band;
  return cc;
}
vec3 bootSkin(vec2 p) {
  float r = length(p - uHead.xy), k = smoothstep(uOutfit.z + 0.02, uOutfit.z - 0.02, r);
  return mix(bootCol(int(uOutfit.x)), bootCol(int(uOutfit.y)), k);
}

// ======================= the room
vec3 room(vec2 p) {
  vec3 c = vec3(0.0);
  float W = uRes.x / uRes.y, cx = 0.5 * W;
  // caustic ripples on the back wall, faint
  float n = vnoise(p * 13.0 + vec2(uTime * 0.25, -uTime * 0.15)) + vnoise(p * 19.0 - vec2(uTime * 0.18, uTime * 0.1));
  float caus = pow(1.0 - abs(n - 1.0), 14.0);
  c += AQUA * 0.022 * caus * smoothstep(uFloor, uFloor + 0.3, p.y);
  // the spotlight's cone from above, and its pool on the floor
  float cone = smoothstep(0.12 + 0.28 * (1.0 - p.y), 0.0, abs(p.x - cx)) * smoothstep(uFloor - 0.02, 1.0, p.y);
  c += uSpot * 0.018 * cone;
  if (p.y < uFloor) {
    c = vec3(0.0012, 0.003, 0.004);
    float pool = exp(-pow((p.x - cx) / 0.3, 2.0) - pow((p.y - uFloor + 0.025) / 0.03, 2.0));
    c += uSpot * 0.05 * pool;
    float boards = smoothstep(0.44, 0.48, abs(fract((p.x - cx) / ((uFloor - p.y) + 0.05) * 0.08) - 0.5));   // the planks' seams
    c += vec3(0.004, 0.008, 0.01) * boards;
  }
  c += vec3(0.02, 0.05, 0.06) * fillA(abs(p.y - uFloor) - 0.0015, 1.0 / uRes.y) * smoothstep(0.9, 0.0, abs(p.x - cx));
  // bubbles rising, drawn as little marker rings
  for (int i = 0; i < 16; i++) {
    float fi = float(i), sp = 0.03 + 0.04 * h21(vec2(fi, 1.0));
    vec2 b = vec2(h21(vec2(fi, 2.0)) * W, fract(uTime * sp + h21(vec2(fi, 3.0))) * 1.2 - 0.1);
    b.x += 0.02 * sin(uTime * 1.3 + fi);
    float r = 0.005 + 0.01 * h21(vec2(fi, 4.0));
    c += AQUA * 0.25 * fillA(abs(length(p - b) - r) - 0.0012, 1.2 / uRes.y);
  }
  return c;
}

// ======================= the figure
// a tentacle's nearest segment: its distance, how far along (length), and across (-1 .. 1, from one side to the other)
float tentD(vec2 p, int ti, out float sAlong, out float across, out vec2 dir) {
  float best = 1e9; sAlong = 0.0; across = 0.0; dir = vec2(0.0, -1.0);
  for (int j = 0; j < ${NP - 1}; j++) {
    vec4 A = uT[ti * ${NP} + j], B = uT[ti * ${NP} + j + 1];
    vec2 pa = p - A.xy, ba = B.xy - A.xy;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0), r = mix(A.z, B.z, h);
    vec2 off = pa - ba * h;
    float d = length(off) - r;
    if (d < best) {
      best = d; sAlong = mix(A.w, B.w, h); dir = normalize(ba);
      across = clamp((off.x * -dir.y + off.y * dir.x) / max(r, 1e-4), -1.0, 1.0);
    }
  }
  return best;
}
void drawTentacle(inout vec3 c, vec2 p, int ti, float side, float aa, float lit) {
  vec4 bb = uTB[ti];
  if (p.x < bb.x || p.y < bb.y || p.x > bb.z || p.y > bb.w) return;
  float s, ac; vec2 dir;
  float d = tentD(p, ti, s, ac, dir);
  if (d > 0.02) return;
  float band;
  vec3 col = skin(p, vec2(s, ac * 0.04), true, band);
  // the underside: lavender with sucker rings, on its own side
  float under = smoothstep(0.42, 0.55, ac * side);
  float sk = fract(s / 0.022), sAcross = ac * side - 0.76;
  float sucker = fillA(abs(length(vec2((sk - 0.5) * 0.022, sAcross * 0.03)) - 0.0042) - 0.0013, aa);
  col = mix(col, mix(LAV * 0.32, LAV * 0.12, sucker), under);
  col = marker(col, p, dir) * lit;
  c = mix(c, col, fillA(d, aa));
  outline(c, d, p, aa);
}
// a boot: its shaft's top at o, the toe pointing dir (+1 right); stomp: the landing (a little shine and bubbles)
void drawBoot(inout vec3 c, vec2 p, vec4 B, float aa) {
  vec2 q = p - B.xy; q.x *= B.z;
  if (abs(q.x - 0.015) > 0.09 || q.y > 0.02 || q.y < -0.11) return;
  float shaft = sdBox(q - vec2(0.0, -0.034), vec2(0.026, 0.036), 0.004);
  float foot = sdBox(q - vec2(0.022, -0.072), vec2(0.044, 0.012), 0.01);
  float heel = sdBox(q - vec2(-0.016, -0.08), vec2(0.008, 0.011), 0.002);
  float d = min(smin(shaft, foot, 0.012), heel);
  vec3 col = marker(bootSkin(p), p, vec2(0.0, 1.0)) * (0.75 + 0.35 * smoothstep(-0.1, 0.0, q.y));
  col += vec3(0.25) * fillA(sdSeg(q, vec2(-0.012, -0.01), vec2(-0.012, -0.05), 0.003), aa) * 0.5;   // the shine
  c = mix(c, col, fillA(d, aa));
  c = mix(c, INK, fillA(abs(d) - 0.0018, aa));
  // the cuff at its top
  c = mix(c, col * 1.25, fillA(sdBox(q - vec2(0.0, -0.002), vec2(0.03, 0.005), 0.003), aa));
  // the stomp: a puff of bubbles out from the heel
  if (B.w > 0.01) {
    float t = 1.0 - B.w;
    for (int k = 0; k < 4; k++) {
      float fk = float(k), a = 2.4 + 0.5 * fk;
      vec2 bp = vec2(-0.02, -0.08) + vec2(cos(a), sin(a) + 0.6) * (0.015 + 0.05 * t) * (0.7 + 0.3 * h21(vec2(fk, 7.0)));
      c += AQUA * 0.5 * B.w * fillA(abs(length(q - bp) - 0.004) - 0.001, aa);
    }
  }
}
void drawGlove(inout vec3 c, vec2 p, vec4 G, float aa) {
  vec2 q = rot(-G.z) * (p - G.xy);   // the glove's frame: x along the tentacle's tip
  if (length(q) > 0.05) return;
  float palm = sdBox(q - vec2(0.012, 0.0), vec2(0.016, 0.014), 0.012);
  float thumb = sdSeg(q, vec2(0.006, 0.01), vec2(0.016, 0.022), 0.006);
  float d = smin(palm, thumb, 0.006);
  vec3 col = marker(bootSkin(p), p, vec2(1.0, 0.0)) * 0.9;
  c = mix(c, col, fillA(d, aa));
  c = mix(c, INK, fillA(abs(d) - 0.0016, aa));
  c = mix(c, col * 1.3, fillA(sdBox(q - vec2(-0.004, 0.0), vec2(0.004, 0.017), 0.002), aa));   // the cuff
}
void drawHead(inout vec3 c, vec2 p, float aa, float lit) {
  vec2 q = rot(-uHeadB.x) * (p - uHead.xy);
  float dh = sdEll(q, uHead.zw), ds = sdEll(rot(-uHeadB.x) * (p - uSkirt.xy), uSkirt.zw);
  float d = smin(dh, ds, 0.05);
  if (d > 0.02) return;
  float band;
  vec3 col = marker(skin(p, q, false, band), p, normalize(vec2(0.3, 1.0))) * lit;
  // the phone's light on the face
  col += CYAN * 0.12 * uPhone.w * exp(-dot(p - uPhone.xy, p - uPhone.xy) / 0.02);
  c = mix(c, col, fillA(d, aa));
  outline(c, d, p, aa);
  // the face: eyes with lashes (they look down at the phone, and blink), the smile or an "o"
  float look = uHeadB.w * 0.01;
  for (int e = -1; e <= 1; e += 2) {
    vec2 ep = q - vec2(float(e) * 0.048, 0.01 - look);
    float dE = sdEll(ep, vec2(0.012, max(0.0015, 0.016 * uHeadB.z)));
    c = mix(c, INK, fillA(dE, aa));
    c = mix(c, vec3(0.8), fillA(length(ep - vec2(0.004, 0.005)) - 0.0035, aa) * step(0.5, uHeadB.z));
    for (int l = 0; l < 3; l++) {
      float a = 1.2 + 0.35 * float(l) - float(e) * 0.2;
      vec2 base = vec2(float(e) * 0.003 + 0.007 * float(l - 1), 0.014 * uHeadB.z);
      c = mix(c, INK, fillA(sdSeg(ep, base, base + 0.012 * vec2(cos(a), sin(a)), 0.0017), aa));
    }
  }
  vec2 m = q - vec2(0.0, -0.035);
  float smile = max(abs(length(m - vec2(0.0, 0.03)) - 0.04) - 0.003, m.y - 0.0);
  c = mix(c, INK, fillA(smile, aa) * (1.0 - uHeadB.y));
  c = mix(c, INK, fillA(sdEll(m - vec2(0.0, -0.002), vec2(0.011, 0.013)), aa) * uHeadB.y);
}
void drawGlasses(inout vec3 c, vec2 p, float aa) {
  if (uGlass.w < 0.0) return;
  vec2 q = rot(-uHeadB.x) * (p - uGlass.xy);
  float d = 1e9;
  for (int e = -1; e <= 1; e += 2) d = min(d, sdBox(q - vec2(float(e) * 0.05, 0.0), vec2(0.03, 0.019), 0.01));
  float bridge = sdSeg(q, vec2(-0.02, 0.008), vec2(0.02, 0.008), 0.003);
  vec3 lens = vec3(0.01, 0.01, 0.03);
  float gl = fillA(abs(q.x + q.y * 0.8 - mix(-0.12, 0.12, uGlass.z)) - 0.006, aa);   // a glint sweeping across
  c = mix(c, lens + vec3(0.5) * gl, fillA(d, aa));
  c = mix(c, vec3(0.6, 0.1, 0.2), fillA(min(abs(d) - 0.0025, bridge), aa));
}
void drawProps(inout vec3 c, vec2 p, float aa) {
  // the cocktail: a martini glass, its drink, an olive
  if (uDrink.w > 0.5) {
    vec2 q = rot(-uDrink.z) * (p - uDrink.xy);
    if (length(q) < 0.07) {
      float bowl = max(abs(q.x) - (q.y + 0.002) * 0.85, max(q.y - 0.04, -q.y));
      float stem = sdBox(q - vec2(0.0, -0.018), vec2(0.0018, 0.018), 0.0);
      float foot = sdEll(q - vec2(0.0, -0.036), vec2(0.016, 0.004));
      float liquid = max(bowl + 0.002, q.y - 0.028);
      c = mix(c, c * 0.6 + vec3(0.05, 0.06, 0.08), fillA(bowl, aa));
      c = mix(c, vec3(0.9, 0.3, 0.15) * 0.5, fillA(liquid, aa));
      c = mix(c, vec3(0.25, 0.4, 0.07), fillA(length(q - vec2(0.006, 0.024)) - 0.006, aa));
      c = mix(c, vec3(0.7, 0.75, 0.8), fillA(min(min(abs(bowl) - 0.0012, stem), foot), aa));
    }
  }
  // the lollipop: a white stick and a round candy with a red and yellow swirl; twirled in the mouth, it shines after
  {
    vec2 a = uLolly.xy, b = uLolly.xy + 0.054 * vec2(cos(uLolly.z), sin(uLolly.z));
    c = mix(c, vec3(0.72, 0.7, 0.68), fillA(sdSeg(p, a, b, 0.0032), aa));
    vec2 q = p - b;
    float r = length(q), d = r - 0.021;
    float swirl = step(0.5, fract((atan(q.y, q.x) + r * 220.0 + uTime * 6.0 * uLolly.w) / 6.2832 * 3.0));
    vec3 cand = mix(vec3(0.85, 0.06, 0.05), vec3(1.0, 0.72, 0.08), swirl) * 0.75;
    c = mix(c, cand, fillA(d, aa));
    c = mix(c, INK, fillA(abs(d) - 0.0014, aa));
    c += vec3(1.0) * (0.25 + 0.9 * uLolly.w) * fillA(length(q - vec2(-0.006, 0.007)) - 0.0035, aa);   // the shine
  }
  // the fan: folds open around the glove, red with gold ribs
  {
    vec2 q = rot(-uFan.z) * (p - uFan.xy);
    float r = length(q), a = atan(q.y, q.x), open = 0.08 + 1.1 * uFan.w;
    if (r < 0.09) {
      float d = max(r - 0.085, abs(a) - open);
      float ribs = fillA(abs(fract(a / max(0.02, 2.0 * open) * 7.0 + 0.5) - 0.5) - 0.06, 0.05) * step(0.01, r);
      vec3 fc = mix(vec3(0.55, 0.03, 0.06), vec3(0.9, 0.6, 0.1), ribs * 0.8);
      c = mix(c, fc, fillA(d, aa));
      c = mix(c, INK, fillA(abs(d) - 0.0014, aa));
    }
  }
  // the phone: its screen lights when it is in use; three dots for typing
  {
    vec2 q = rot(-uPhone.z) * (p - uPhone.xy);
    float d = sdBox(q, vec2(0.018, 0.032), 0.005), scr = sdBox(q, vec2(0.014, 0.026), 0.002);
    c = mix(c, vec3(0.02), fillA(d, aa));
    c = mix(c, CYAN * (0.08 + 1.2 * uPhone.w), fillA(scr, aa));
    if (uPhone.w > 0.05) for (int k = 0; k < 3; k++) {
      vec2 dp = q - vec2(-0.012 + 0.012 * float(k), 0.055);
      float up = 0.5 + 0.5 * sin(uTime * 8.0 - float(k));
      c = mix(c, vec3(0.85), fillA(length(dp) - 0.0045 * up, aa) * uPhone.w);
    }
  }
}

void main() {
  vec2 p0 = gl_FragCoord.xy / uRes.y;
  float aa = 1.0 / uRes.y;
  vec3 c = room(p0);
  // the figure's line boils: the whole figure is redrawn a little differently 12 times a second
  vec2 p = p0 + 0.0022 * (vec2(vnoise(p0 * 14.0 + uBoil), vnoise(p0 * 14.0 + uBoil + 7.3)) - 0.5);
  float lit = 0.8 + 0.35 * smoothstep(0.2, 0.9, p.y);
  if (p.x > uHead.x - 0.75 && p.x < uHead.x + 0.75 && p.y < uHead.y + 0.3) {
    for (int i = 4; i < 8; i++) drawTentacle(c, p, i, (i < 6 ? -1.0 : 1.0), aa, lit);   // the arms, behind
    for (int i = 0; i < 4; i++) drawTentacle(c, p, i, (i < 2 ? 1.0 : -1.0), aa, lit);   // the legs
    for (int i = 0; i < 4; i++) drawBoot(c, p, uBoot[i], aa);
    drawHead(c, p, aa, lit);
    drawGlasses(c, p, aa);
    drawProps(c, p, aa);
    for (int i = 0; i < 4; i++) drawGlove(c, p, uGlove[i], aa);
  }
  o = vec4(c * uExposure, 1.0);
}`;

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
  c = srgb(aces(c)) * uOpacity;
  c += (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0;   // ±0.5/255: no banding, black stays 0
  o = vec4(max(c, 0.0), 1.0);
}`;

export function createScene() {
  let gl = null, W = 0, H = 0, progs = null, T = null, floatOk = false, scale = 0.5;
  const tU = new Float32Array(4 * NT * NP), tbU = new Float32Array(4 * NT), bootU = new Float32Array(16), gloveU = new Float32Array(16);
  const st = {
    seed: 1, lastT: null, prevBeats: null, act: 0, onset: M.onsetCreate(), stomp: [0, 0, 0, 0], glasses: false, glassesBits: 0, lastBitN: null,
    licks: 0, licked: null, outfit: { from: 0, to: 0, at: -1e9 }, outfitPresses: 0, bitPresses: 0, bitStart: 0, blinkAt: 0,
    kicks: 0, kicksFromEnergy: 0, bits: {}, outfits: 0, maxBob: 0, maxLift: 0, pending: [], triggerLog: [], triggerEnv: [0, 0], frames: 0, metrics: {}, view: null,
  };

  function compile(fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS_FULL], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); gl.deleteProgram(p); throw new Error('34 octopus shader: ' + log); }
      gl.attachShader(p, s); gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error('34 octopus link: ' + log); }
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
    if (!ok) { gl.deleteFramebuffer(f); gl.deleteTexture(t); throw new Error(`34 octopus: framebuffer ${w}x${h} incomplete`); }
    return { t, f, w, h };
  }
  function freeTargets() { if (T) for (const x of [T.scene, T.b1, T.b2, T.b3, T.b4]) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); } T = null; }
  // the scene pass at the render scale (960x540 at 1080p by default): the boiling marker line does not need more
  function resize(w, h) {
    if (!gl || !(w > 0 && h > 0)) return;
    if (T && W === w && H === h && T.scale === scale) return;
    freeTargets(); W = w; H = h;
    const gw = Math.max(1, Math.round(w * scale)), gh = Math.max(1, Math.round(h * scale));
    const half = n => Math.max(1, n >> 1);
    const scene = target(gw, gh), b1 = target(half(gw), half(gh)), b2 = target(half(b1.w), half(b1.h)), b3 = target(half(b2.w), half(b2.h)), b4 = target(half(b3.w), half(b3.h));
    T = { scene, b1, b2, b3, b4, scale };
  }
  function setRenderScale(s) { if (Number.isFinite(s)) { scale = Math.max(0.25, Math.min(1, s)); if (gl && W && H) { const w = W, h = H; W = 0; resize(w, h); } } return scale; }
  function init(g, { width, height, seed = 1, renderScale = 0.5 }) {
    gl = g; st.seed = Math.max(1, Math.round(+seed) || 1); scale = Math.max(0.25, Math.min(1, +renderScale || 0.5));
    floatOk = !!gl.getExtension('EXT_color_buffer_float');
    progs = { scene: compile(SCENE_FS), down: compile(DOWN_FS), final: compile(FINAL_FS) };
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
    st.prevBeats = null; st.lastT = null; st.licked = null; st.stomp = [0, 0, 0, 0]; st.pending = []; st.lastBitN = null; st.bitStart = 0;
  }
  // triggers: 1 the next bit now (when none is under way); 2 a quick change of outfit
  function press(slot, holdMs = 0, now = performance.now()) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: null, quantisedTo: now, fired: null };
    st.triggerLog.push(e); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot !== 1 && slot !== 2) { e.fired = false; return false; }
    st.pending.push({ slot, e });
    return true;
  }
  function release() { return true; }

  // ---------------------------------------------------------------- the pose of the figure this frame
  function pose(b, aspect, ctl, w, BT, dt, nk) {
    const cx = M.FIG.CX * aspect, k = M.clamp01(ctl.dance ?? 0.6);
    const body = M.bodyPose(b, k, BT.g, w);
    // the beat's part only (the same pose at gain 0 is the no-beat float): what the caps and gates are about
    st.maxBob = Math.max(st.maxBob, M.bodyPose(b, k, 0, w).dy - body.dy);
    const head = [cx + body.dx, M.FIG.HEAD_Y + body.dy], skirt = [cx + body.dx * 0.8, M.FIG.SKIRT_Y + body.dy * 0.9];
    const tents = [], meta = [];
    // the legs: rooted on the skirt, the boots on the floor (they stay where they stand while the body sways)
    const boots = M.LEGS.map((L, l) => {
      const s = M.legStep(l, b, k, BT.g, w);
      st.maxLift = Math.max(st.maxLift, s.dy - M.legStep(l, b, k, 0, w).dy);
      if (s.stomp > 0.95 && st.stomp[l] < 0.5) st.stomp[l] = 1;
      st.stomp[l] = Math.max(0, st.stomp[l] - dt / 0.35);
      const top = [cx + L.rest[0] + s.dx, M.FIG.FLOOR + 0.085 + s.dy];
      const root = [skirt[0] + L.root[0] * body.sx, skirt[1] + L.root[1] * body.sy];
      tents.push(M.tentacle(root, top, (l < 2 ? 1 : -1) * (0.035 + 0.25 * Math.max(0, -body.dy)), { amp: 0.006, phase: b * 0.5 + l * 0.3 }, M.R_ROOT, 0.022));
      meta.push(L.side);
      return [top[0], top[1], l < 2 ? -1 : 1, st.stomp[l]];
    });
    // the arms: rooted on the skirt; they wave on the beat and go to a bit's spot when it is their turn
    const every = M.bitEvery(ctl.bits ?? 0.5), bit = M.bitAt(st.seed, b - st.bitStart, every, st.bitPresses);
    const reach = M.reachOf(bit.t), arm = bit.t >= 0 ? M.ARM_OF[bit.bit] : -1;
    const mouth = [head[0], head[1] - 0.037];   // where drawHead puts the mouth (0.035 under the centre, its "o" 0.002 lower)
    const spots = { drink: [mouth[0] + 0.022, mouth[1] - 0.04], lolly: [mouth[0] - 0.038, mouth[1] - 0.038], fan: [head[0] - 0.2, head[1] - 0.02],
      phone: [head[0] + 0.02, head[1] - 0.2], glasses: [head[0] + 0.1, head[1] + 0.1] };
    const tips = M.ARMS.map((A, i) => {
      const root = [skirt[0] + A.root[0] * body.sx, skirt[1] + A.root[1] * body.sy];
      const wav = (0.4 + 0.6 * k) * M.clamp01(0.3 + w);
      let tip = [root[0] + A.rest[0] + 0.035 * wav * Math.cos(Math.PI * b + i * 1.3), root[1] + A.rest[1] + 0.05 * wav * Math.sin(Math.PI * b * 2 + i)];
      if (i === arm) { const sp = spots[bit.bit]; tip = [M.mix(tip[0], sp[0], reach), M.mix(tip[1], sp[1], reach)]; }
      const bend = (i < 2 ? -1 : 1) * (0.05 - 0.03 * (i === arm ? reach : 0));
      tents.push(M.tentacle(root, tip, bend, { amp: 0.012 * (1 - (i === arm ? reach : 0)), phase: b * 0.75 + i * 0.4 }, M.R_ROOT * 0.92, M.R_TIP));
      meta.push(A.side);
      const pts = tents[tents.length - 1], a = pts[NP - 2], z = pts[NP - 1];
      return [z.x, z.y, Math.atan2(z.y - a.y, z.x - a.x)];
    });
    // the bit: what it does with its prop
    if (bit.n !== st.lastBitN) {
      if (st.lastBitN !== null && st.lastBit === 'glasses') st.glasses = !st.glasses;
      st.lastBitN = bit.n; st.lastBit = bit.bit;
      st.bits[bit.bit] = (st.bits[bit.bit] || 0) + 1;
    }
    const act = bit.t >= M.REACH && bit.t < M.RETURN ? (bit.t - M.REACH) / (M.RETURN - M.REACH) : -1;
    let mouthO = 0, shine = 0, fanOpen = 0, fanWave = 0, screen = 0, look = 0, glassOn = st.glasses ? 1 : 0;
    if (bit.bit === 'drink' && act >= 0) mouthO = Math.sin(Math.PI * act);
    if (bit.bit === 'lolly' && act >= 0) {
      // in the mouth for most of the act (the candy pointing at the mouth, twirling), then out with a shine
      mouthO = act < 0.75 ? 1 : 0; shine = act < 0.75 ? 1 : 0.5;
      if (st.licked !== bit.n) { st.licked = bit.n; st.licks++; }
    }
    if (bit.bit === 'lolly' && bit.t >= M.RETURN) shine = 1 - (bit.t - M.RETURN) / (1 - M.RETURN);
    if (bit.bit === 'fan') { fanOpen = reach; fanWave = act >= 0 ? 0.35 * Math.sin(2 * Math.PI * 4 * act * (bit.beats * (M.RETURN - M.REACH)) / 4) : 0; }
    if (bit.bit === 'phone') { screen = reach; look = reach; }
    if (bit.bit === 'glasses' && bit.t >= 0) { const g = M.smooth((bit.t - 0.35) / 0.3); glassOn = st.glasses ? 1 - g : g; }
    // the glasses: up on the head when not worn, down on the eyes when worn
    const gUp = [head[0] + 0.0, head[1] + 0.13], gDown = [head[0], head[1] + 0.012];
    const glass = [M.mix(gUp[0], gDown[0], glassOn), M.mix(gUp[1], gDown[1], glassOn), (b * 0.25) % 1.4 - 0.2, 1];
    // blink now and then
    const blinkPhase = (b + M.unit(st.seed, Math.floor(b / 7)) * 7) % 7;
    const blink = blinkPhase < 0.12 ? 0.1 : 1;
    const t2 = tips[2], t1 = tips[1], t0 = tips[0], t3 = tips[3];
    return {
      head, skirt, body, tents, meta, boots, bit, glass, every,
      headU: [head[0], head[1], M.FIG.HEAD_RX * body.sx, M.FIG.HEAD_RY * body.sy], headB: [body.tilt, mouthO, blink * (1 - 0.6 * look), look],
      skirtU: [skirt[0], skirt[1], M.FIG.SKIRT_RX * body.sx, M.FIG.SKIRT_RY * body.sy],
      gloves: tips.map(t => [t[0], t[1], t[2], 0]),
      drink: [t2[0] + 0.01, t2[1] + 0.03, bit.bit === 'drink' && act >= 0 ? -0.5 * Math.sin(Math.PI * act) : 0.15, 1],
      // while it licks, the stick points from the glove at the mouth, so the candy lands on it
      lolly: [t1[0], t1[1], bit.bit === 'lolly' && reach > 0 ? lerpAngle(t1[2] + 0.4, Math.atan2(mouth[1] - t1[1], mouth[0] - t1[0]), reach) : t1[2] + 0.4, shine],
      fan: [t0[0], t0[1], t0[2] + fanWave, fanOpen],
      phone: [t3[0] - 0.01, t3[1] + 0.03, 0.1, screen],
    };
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
    const jumped = st.prevBeats !== null && !(dB >= 0 && dB <= 4);
    if (jumped) st.lastBitN = null;
    const w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    const E = energy || { kick: 0, level: 0, bands: {} };
    st.act += (M.clamp01(w + (1 - w) * (Number.isFinite(E.level) ? E.level : 0) * 1.6) - st.act) * (1 - Math.exp(-dt / 0.6));
    const BT = M.beatTerms(ctl.beatGain);
    let nk = 0;
    if (!jumped) { if (Array.isArray(kicks)) nk = kicks.length; else if (st.prevBeats !== null && Math.floor(b) > Math.floor(st.prevBeats)) nk = 1; }
    st.kicks += nk;
    if (M.energyOnset(st.onset, E.kick, tNow) && w < 0.98) st.kicksFromEnergy++;

    // triggers, the outfit
    const secN = Math.floor(b / bpb / M.SECTION_BARS);
    for (const { slot, e } of st.pending.splice(0)) {
      if (slot === 2) { st.outfitPresses++; e.fired = true; }
      else { const cur = M.bitAt(st.seed, b - st.bitStart, M.bitEvery(ctl.bits ?? 0.5), st.bitPresses); const ok = cur.t < 0; if (ok) { st.bitStart = b; st.bitPresses++; } e.fired = ok; }
      e.firedAt = now;
    }
    const ok = M.clamp01(ctl.outfit ?? 1), cycling = ok >= 0.9;
    const want = cycling ? M.outfitOf(st.seed, secN, st.outfitPresses) : (Math.min(M.OUTFITS.length - 1, Math.floor(ok / 0.9 * M.OUTFITS.length)) + st.outfitPresses) % M.OUTFITS.length;
    if (want !== st.outfit.to) {
      const shown = b - st.outfit.at < M.CHANGE_BEATS ? st.outfit.to : st.outfit.to;
      st.outfit = { from: st.prevBeats === null ? want : shown, to: want, at: st.prevBeats === null ? -1e9 : b }; if (st.prevBeats !== null) st.outfits++;
    }
    const front = st.outfit.from === st.outfit.to ? 9 : M.frontAt(b - st.outfit.at);
    if (front > M.FRONT_MAX + M.FRONT_WIDTH) st.outfit.from = st.outfit.to;

    const P = pose(b, aspect, ctl, w, BT, dt, nk);
    st.prevBeats = b;

    // ======================= draw
    P.tents.forEach((pts, i) => {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      pts.forEach((q, j) => { tU.set([q.x, q.y, q.r, q.s], 4 * (i * NP + j)); x0 = Math.min(x0, q.x - q.r); y0 = Math.min(y0, q.y - q.r); x1 = Math.max(x1, q.x + q.r); y1 = Math.max(y1, q.y + q.r); });
      tbU.set([x0 - 0.02, y0 - 0.02, x1 + 0.02, y1 + 0.02], 4 * i);
    });
    P.boots.forEach((v, i) => bootU.set(v, 4 * i));
    P.gloves.forEach((v, i) => gloveU.set(v, 4 * i));

    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f); gl.viewport(0, 0, T.scene.w, T.scene.h);
    const sp = progs.scene, su = sp.u; gl.useProgram(sp.p);
    const set4 = (k, v) => { if (su[k]) gl.uniform4f(su[k], v[0], v[1], v[2], v[3]); };
    gl.uniform2f(su.uRes, T.scene.w, T.scene.h);
    gl.uniform1f(su.uTime, tNow % 3600); gl.uniform1f(su.uBoil, Math.floor(tNow * 12) % 997 * 1.37);
    gl.uniform1f(su.uExposure, 1.0 * (ctl.intensity ?? 1)); gl.uniform1f(su.uFloor, M.FIG.FLOOR);
    set4('uHead', P.headU); set4('uHeadB', P.headB); set4('uSkirt', P.skirtU);
    gl.uniform4fv(su.uT, tU); gl.uniform4fv(su.uTB, tbU); gl.uniform4fv(su.uBoot, bootU); gl.uniform4fv(su.uGlove, gloveU);
    set4('uDrink', P.drink); set4('uLolly', P.lolly); set4('uFan', P.fan); set4('uPhone', P.phone); set4('uGlass', P.glass);
    set4('uOutfit', [st.outfit.from, st.outfit.to, front, 0]);
    if (su.uSpot) gl.uniform3f(su.uSpot, 1.0, 0.78, 0.5);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // bloom chain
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
    gl.uniform1f(fu.uFrame, st.frames % 1024); gl.uniform1f(fu.uBloom, 0.35); gl.uniform1f(fu.uOpacity, ctl.opacity ?? 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    for (let i = 4; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.useProgram(null);
    st.frames++;
    st.view = { section: secN, outfit: st.outfit.to, outfitName: M.OUTFITS[st.outfit.to], changing: front <= M.FRONT_MAX + M.FRONT_WIDTH, bit: P.bit.t >= 0 ? P.bit.bit : null,
      glasses: st.glasses, floatTargets: floatOk, render: [T.scene.w, T.scene.h], canvas: [fw, fh] };
    st.metrics = { act: st.act, w, dance: M.clamp01(ctl.dance ?? 0.6), every: P.every, bit: st.view.bit, bitT: P.bit.t, bits: { ...st.bits }, glasses: st.glasses,
      outfit: st.outfit.to, outfitName: st.view.outfitName, cycling: cycling ? 1 : 0, outfits: st.outfits, front, licks: st.licks,
      kicks: st.kicks, kicksFromEnergy: st.kicksFromEnergy, maxBob: st.maxBob, maxLift: st.maxLift, stomps: P.boots.filter(v => v[3] > 0.9).length,
      beat: { g: BT.g } };
  }

  return {
    id: '34-octopus-boots', title: '34 · Octopus in Boots',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger(name) { const i = ['bit', 'outfit'].indexOf(name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get triggerLog() { return st.triggerLog; }, get triggerEnv() { return st.triggerEnv; },
      get frames() { return st.frames; }, get renderScale() { return scale; } },
  };
}

// the #85 manifest
export const MACROS = [
  { slot: 'macro1', name: 'dance', label: 'dance', default: 0.6, quantise: 'none' },
  { slot: 'macro2', name: 'bits', label: 'bits', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'outfit', label: 'outfit', default: 1, quantise: 'none' },
  { slot: 'macro4', name: 'intensity', label: 'intensity', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'bit', label: 'next bit', key: 'Z', mode: 'tap', timing: 'now', repeats: 'ignore', attackMs: 0, decayMs: 0 },
  { slot: 'trigger2', name: 'outfit', label: 'change outfit', key: 'X', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
// controls, stage 1 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md; host/map.js reads it): what this scene can be told, as data.
// Beat first, then MACROS as ranges and TRIGGERS as actions, under their names. The order is the scene's own
// layout: knob1-4 take the first four ranges unless the set's map says otherwise.
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  { name: 'dance', label: 'dance', kind: 'range', default: 0.6 },
  { name: 'bits', label: 'bits', kind: 'range', default: 0.5 },
  { name: 'outfit', label: 'outfit', kind: 'range', default: 1 },
  { name: 'intensity', label: 'intensity', kind: 'range', default: 0.5 },
  { name: 'bit', label: 'next bit', kind: 'action' },
  { name: 'nextOutfit', label: 'change outfit', kind: 'action', trigger: 'outfit' },   // TRIGGERS' 'outfit': the macro has that name
];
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
  title: '34 · Octopus in Boots', hudName: '34 octopus in boots', surface: 'stage',
  theme: { text: '#efe9ff', h3: '#d9606a', label: '#cfc6e8', border: '#2c2350', button: '#0d0a1a', on: '#2a1f55', onBorder: '#2f5fe0', link: '#c9b6e6' },
  drop: [16, 0], lanes: ['kick'], knobs: { dance: 2, bits: 3, outfit: 4 }, macroAliases: ['dance', 'bits', 'outfit'], detail: [],
  hud: (m, v) => ` · ${v.outfitName}${v.changing ? ' (changing)' : ''} · bit ${v.bit || '-'}${v.glasses ? ' · shades' : ''} · beat ${m.w.toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get octopus() {
      const m = S.metrics || {}, v = S.view || {};
      return { act: m.act, w: m.w, dance: m.dance, every: m.every, bit: m.bit, bits: m.bits, glasses: m.glasses, outfit: m.outfit, outfitName: m.outfitName,
        cycling: m.cycling, outfits: m.outfits, changing: v.changing, licks: m.licks, kicks: m.kicks, kicksFromEnergy: m.kicksFromEnergy,
        maxBob: m.maxBob, maxLift: m.maxLift, knobs: knobsOf(params, ['dance', 'bits', 'outfit']), controls: state.ctlNow };
    },
    comfort: { ...M.COMFORT },
  }),
};
