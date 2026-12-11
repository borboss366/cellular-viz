// 33 · Sushi Factory: the scene as a #85 module (init / resize / frame / press / release / dispose / reset, qa), hosted
// by scene-host.js with no page of its own: scene.html?s=33-sushi-factory. Its adapter is the HOST export at the end.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1; agreed with the user on 7 Dec):
//   reference  a night-shift sushi robot line seen side-on, a "how it's made" film lit like a neon izakaya: three
//              conveyor belts in a zigzag across the frame, machines hanging over them (a rice hopper, a press, a nori
//              roller, a wasabi gun, a chopstick robot arm, a guillotine slicer, a blowtorch, a roe shaker, a googly-eye
//              stamper, an inspector's laser), parts dropping from belt to belt down chutes
//   palette    true black; machines dim steel blue #1b2a3a; food salmon #ff7a4d, rice #f2ead8, nori #1f3b2a on small
//              parts; accent torch flame #ffb030 and neon strip green #8cff5a (the colour knob turns it to a cold
//              factory: steel #2a3644, strips #a8e8ff)
//   light      thin neon strips under the belts light the parts from below; hot spots only at the torch's flame and the
//              slicer's sparks; the finished piece in a soft spotlight with a rim; the machines stay dark mid
//   motion     within a beat: the belts step one slot with a small overshoot and stand while the machines work (the
//              press slams, the blade drops, the torch flares); across a bar: a finished piece flies from the end of
//              the line to the centre, turns once on the beat, wiggles and flexes for two beats, then flies off or
//              dances that once more (a piece every 2 bars; the user, 7 Dec: the spinning was dizzying); across a 16-bar
//              section: the featured menu changes (the types are mixed on the line: nigiri, maki, uramaki, gunkan; the
//              section's own is 40 % of the parts) and each turn goes a seeded way: clockwise, anticlockwise, a flip
//              over sideways or a somersault
//   kick       the piece squashes and springs back (fast attack, slow release) and the strips pulse a little;
//              the press throws dust. No beat: the belts crawl smoothly, the turn takes two beats, the music's own
//              kicks squash it
// Drawing: one full-screen pass draws everything as distance fields into a float target (the parts and machines are
// uniform arrays the CPU fills each frame from 33-sushi-factory-math.mjs), then a bloom chain (4 downsamples) and the
// final pass (ACES tone map, sRGB by hand, ±0.5/255 dither).
import * as M from './33-sushi-factory-math.mjs';

const MAX_PARTS = 40, NM = M.MACHINES.length, TORCH_SLOT = M.MACHINES.find(m => m.kind === 'torch').slot;

const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const fx = x => (Number.isInteger(x) ? x.toFixed(1) : String(x));
const SCENE_FS = `#version 300 es
precision highp float; precision highp int;
uniform vec2 uRes;
uniform float uTime, uO, uStrip, uDust, uAct, uExposure, uSeed;
uniform vec3 uSteel, uWall, uStripC, uFlame, uLamp;
uniform vec4 uPart[${MAX_PARTS}], uPartB[${MAX_PARTS}];
uniform int uNParts;
uniform vec4 uMach[${NM}], uMachB[${NM}];
uniform vec4 uHero, uHeroB, uHeroC;
out vec4 o;

const float BY0 = ${fx(M.BELT_Y[0])}, BY1 = ${fx(M.BELT_Y[1])}, BY2 = ${fx(M.BELT_Y[2])};
const float XL = ${fx(M.X_LEFT)}, XR = ${fx(M.X_RIGHT)}, DS = ${fx(M.D)};
const vec3 RICE = vec3(0.888, 0.823, 0.686), SALMON = vec3(1.0, 0.195, 0.074), FAT = vec3(1.0, 0.693, 0.552);
const vec3 NORI = vec3(0.0137, 0.0423, 0.0232), WASABI = vec3(0.275, 0.637, 0.078), ROE = vec3(1.0, 0.102, 0.0137);
const vec3 CHAR = vec3(0.09, 0.03, 0.012), WHITE = vec3(0.95), INK = vec3(0.004);

uint hu(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float h21(vec2 p) { uvec2 q = uvec2(ivec2(floor(p)) + 32768); return float(hu(q.x * 1973u + hu(q.y * 9277u))) / 4294967295.0; }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float sdCircle(vec2 p, float r) { return length(p) - r; }
float sdSeg(vec2 p, vec2 a, vec2 b, float r) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h) - r; }
float sdEll(vec2 p, vec2 r) { float k = length(p / r); return (k - 1.0) * min(r.x, r.y); }   // close enough for small shapes
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float fill(float d, float aa) { return 1.0 - smoothstep(-aa, aa, d); }
// a shape over the colour: its fill, and a thin lit edge so dark shapes still read on a projector
void lay(inout vec3 c, float d, vec3 col, float aa) { c = mix(c, col, fill(d, aa)); }
void layRim(inout vec3 c, float d, vec3 col, vec3 rim, float aa) {
  float f = fill(d, aa), e = fill(abs(d + 1.6 * aa) - 0.9 * aa, aa);
  c = mix(c, col, f); c += rim * e * f;
}

// ======================= the parts
// q: the part's frame (screen heights at scale 1), origin on the belt at its centre; menu 0 nigiri, 1 maki,
// 2 uramaki, 3 gunkan; down: which way is down in this frame (the googly pupils fall that way)
bool has(int f, int b) { return (f & b) != 0; }
vec3 riceCol(vec2 q, float lit) { float g = h21(q * 150.0); return RICE * (0.78 + 0.3 * g) * lit; }
void eyes(inout vec3 c, vec2 q, vec2 a, vec2 b, vec2 down, float aa) {
  for (int i = 0; i < 2; i++) {
    vec2 e = i == 0 ? a : b;
    layRim(c, sdCircle(q - e, 0.0078), WHITE * 0.85, vec3(0.05), aa);
    lay(c, sdCircle(q - e - down * 0.0035, 0.0036), INK, aa);
  }
}
void disc(inout vec3 c, vec2 q, float menu, int f, float aa) {
  float r = length(q);
  if (menu < 1.5) {   // maki: nori outside, rice, salmon (and wasabi green) in the middle
    lay(c, r - 0.022, NORI + vec3(0.0, 0.01, 0.004), aa);
    lay(c, r - 0.019, riceCol(q, 0.85), aa);
    lay(c, sdBox(q, vec2(0.0065), 0.003), SALMON * 0.8, aa);
    if (has(f, ${M.FLAG.WASABI})) lay(c, sdCircle(q - vec2(0.008, -0.006), 0.0042), WASABI * 0.7, aa);
  } else {            // uramaki: rice outside with sesame, a thin nori ring, salmon and green inside
    lay(c, r - 0.023, riceCol(q, 0.85), aa);
    float ses = step(0.86, h21(q * 260.0 + 3.0)) * step(0.014, r);
    c = mix(c, vec3(0.02, 0.016, 0.01), ses * fill(r - 0.023, aa));
    lay(c, abs(r - 0.012) - 0.0016, NORI, aa);
    lay(c, sdBox(q - vec2(-0.003, 0.0), vec2(0.0055, 0.004), 0.002), SALMON * 0.8, aa);
    lay(c, sdCircle(q - vec2(0.005, 0.003), 0.0035), WASABI * 0.6, aa);
  }
}
void part(inout vec3 c, vec2 q, float menu, int f, float aa, vec2 down, float lit, float glow, bool tray) {
  // every part on the line rides on a small dark slate tray; a green lamp on its front once the inspector passed it
  if (tray) layRim(c, sdBox(q - vec2(0.0, 0.004), vec2(0.052, 0.0042), 0.002), uSteel * 0.6, uStripC * 0.05, aa);
  if (tray && has(f, ${M.FLAG.CHECKED})) lay(c, sdCircle(q - vec2(0.04, 0.004), 0.0028), uStripC * 1.6, aa);
  if (!has(f, ${M.FLAG.RICE})) return;
  float top = clamp((q.y - 0.008) / 0.05, 0.0, 1.0), L = lit * (0.55 + 0.45 * top);
  if (menu < 0.5) {                                                // ---- nigiri
    float dr = has(f, ${M.FLAG.PRESSED}) ? sdBox(q - vec2(0.0, 0.02), vec2(0.04, 0.0125), 0.011)
      : smin(smin(sdCircle(q - vec2(-0.018, 0.018), 0.017), sdCircle(q - vec2(0.0, 0.025), 0.019), 0.01), sdCircle(q - vec2(0.02, 0.017), 0.016), 0.01);
    layRim(c, dr, riceCol(q, L), uStripC * 0.04, aa);
    if (has(f, ${M.FLAG.WASABI})) lay(c, sdEll(q - vec2(0.01, 0.033), vec2(0.012, 0.0045)), WASABI * L, aa);
    if (has(f, ${M.FLAG.FISH})) {
      vec2 s = vec2(q.x, q.y - 0.041 + 5.0 * q.x * q.x);
      float df = sdBox(s, vec2(0.047, 0.0075), 0.007);
      float stripe = smoothstep(0.55, 0.75, sin((q.x * 1.0 + q.y * 0.55) * 340.0) * 0.5 + 0.5);
      vec3 fc = mix(SALMON, FAT, 0.35 * stripe) * L;
      if (has(f, ${M.FLAG.TORCHED})) {
        float ch = smoothstep(-0.004, 0.006, s.y) * (0.5 + 0.5 * vnoise(q * 220.0));
        fc = mix(fc, CHAR, 0.7 * ch);
        fc += uFlame * 0.35 * glow * ch;                           // still glowing from the torch
      }
      layRim(c, df, fc, SALMON * 0.06, aa);
      if (has(f, ${M.FLAG.EYES})) eyes(c, q, vec2(0.014, 0.052), vec2(0.031, 0.049), down, aa);
    }
  } else if (menu < 2.5) {                                          // ---- maki, uramaki
    bool ura = menu > 1.5;
    if (!has(f, ${M.FLAG.NORI})) {
      float dr = has(f, ${M.FLAG.PRESSED}) ? sdBox(q - vec2(0.0, 0.014), vec2(0.05, 0.0065), 0.005)
        : smin(sdCircle(q - vec2(-0.015, 0.018), 0.017), sdCircle(q - vec2(0.016, 0.018), 0.017), 0.012);
      layRim(c, dr, riceCol(q, L), uStripC * 0.04, aa);
      if (has(f, ${M.FLAG.WASABI})) lay(c, sdEll(q - vec2(0.0, 0.022), vec2(0.03, 0.003)), WASABI * L, aa);
      return;
    }
    if (!has(f, ${M.FLAG.SLICED})) {                               // the log, before the blade
      vec2 lq = q - vec2(0.0, 0.025);
      float dl = sdBox(lq, vec2(0.052, 0.021), 0.02);
      vec3 lc = ura ? riceCol(q, L) : (NORI + vec3(0.0, 0.012, 0.005)) * (0.6 + 0.8 * top);
      layRim(c, dl, lc, ura ? vec3(0.02) : uStripC * 0.08, aa);
      if (ura) c = mix(c, vec3(0.02, 0.016, 0.01), step(0.88, h21(q * 260.0)) * fill(dl, aa));
      if (has(f, ${M.FLAG.FISH})) for (int s = -1; s <= 1; s += 2) lay(c, sdCircle(lq - vec2(float(s) * 0.053, 0.0), 0.007), SALMON * L, aa);
      if (has(f, ${M.FLAG.EYES})) eyes(c, q, vec2(-0.012, 0.035), vec2(0.006, 0.036), down, aa);
      return;
    }
    for (int s = -1; s <= 1; s += 2) disc(c, q - vec2(float(s) * 0.025, 0.026), menu, f, aa);
    if (has(f, ${M.FLAG.EYES})) eyes(c, q, vec2(-0.032, 0.038), vec2(-0.018, 0.04), down, aa);
  } else {                                                          // ---- gunkan
    float dr = has(f, ${M.FLAG.PRESSED}) ? sdBox(q - vec2(0.0, 0.017), vec2(0.034, 0.011), 0.009)
      : smin(sdCircle(q - vec2(-0.012, 0.018), 0.016), sdCircle(q - vec2(0.012, 0.02), 0.017), 0.01);
    layRim(c, dr, riceCol(q, L), uStripC * 0.04, aa);
    if (has(f, ${M.FLAG.NORI})) {
      if (has(f, ${M.FLAG.ROE})) {                                 // a dome of roe, each egg with its highlight
        vec2 rq = q - vec2(0.0, 0.046);
        float dome = sdEll(rq, vec2(0.036, 0.013));
        vec2 cell = vec2(0.0105, 0.0095), id = floor(rq / cell), cq = (fract(rq / cell) - 0.5) * cell;
        float egg = length(cq) - 0.0048;
        float inDome = fill(dome, aa);
        vec3 ec = ROE * (0.45 + 0.55 * top) * (0.7 + 0.5 * h21(id + 7.0));
        c = mix(c, ec * 0.35, inDome);
        c = mix(c, ec, fill(egg, aa) * inDome);
        c += vec3(1.0, 0.7, 0.5) * 0.5 * fill(length(cq - vec2(-0.0015, 0.0016)) - 0.0013, aa) * inDome;
      }
      vec2 bq = q - vec2(0.0, 0.026);
      float db = sdBox(bq, vec2(0.038, 0.021), 0.008);
      layRim(c, db, (NORI + vec3(0.0, 0.01, 0.004)) * (0.7 + 0.6 * top), uStripC * 0.1, aa);
      lay(c, abs(q.y - 0.045) - 0.0012 + step(0.036, abs(q.x)), vec3(0.002), aa);   // the band's top edge
      if (has(f, ${M.FLAG.EYES})) eyes(c, q, vec2(-0.012, 0.03), vec2(0.008, 0.031), down, aa);
    }
  }
}

// ======================= the machines (their lit edges at twice the room's: round 1 of the look loop, they did not read
// at 960x540) (i: which one, in MACHINES order; m: x, y, dwell (-1 while the belt moves),
// working; mb: under (a part is there), menu uses it, the kick's dust)
float slamCurve(float d) {   // 0 up .. 1 down: fast down to the action point, hold, back up slowly
  if (d < 0.0) return 0.0;
  float a = ${fx(M.ACT_AT)};
  return d < a ? pow(d / a, 3.0) : 1.0 - smoothstep(a + 0.15, 1.0, d);
}
void housing(inout vec3 c, vec2 q, vec2 ctr, vec2 half_, float aa) { layRim(c, sdBox(q - ctr, half_, 0.006), uSteel, uStripC * 0.24, aa); }
void post(inout vec3 c, vec2 q, float y0, float y1, float aa) { layRim(c, sdBox(q - vec2(0.0, 0.5 * (y0 + y1)), vec2(0.004, 0.5 * (y1 - y0)), 0.001), uSteel * 0.8, uStripC * 0.12, aa); }
void lamp(inout vec3 c, vec2 q, vec2 at, float on, vec3 col, float aa) { lay(c, sdCircle(q - at, 0.0042), mix(col * 0.08, col * 2.0, on), aa); }

void machine(inout vec3 c, vec2 p, int i, vec4 m, vec4 mb, float aa) {
  vec2 q = p - m.xy;
  if (abs(q.x) > 0.16 || q.y < -0.04 || q.y > 0.23) return;
  float dw = m.z, work = m.w, slam = work > 0.5 ? slamCurve(dw) : 0.0;
  float beatLamp = 0.5 + 0.5 * cos(6.2831 * uO);
  if (i == 0) {          // hopper: a funnel; rice grains pour while it works
    post(c, q, 0.17, 0.205, aa);
    vec2 f = q - vec2(0.0, 0.15);
    float w = mix(0.012, 0.045, clamp((f.y + 0.03) / 0.06, 0.0, 1.0));
    float d = max(abs(f.x) - w, abs(f.y) - 0.03);
    layRim(c, d, uSteel, uStripC * 0.24, aa);
    if (work > 0.5 && dw >= 0.0 && dw < 0.6) {
      for (int g = 0; g < 14; g++) {
        float fg = float(g), t = fract(dw * 2.5 + fg / 14.0);
        vec2 gp = vec2((h21(vec2(fg, 3.0)) - 0.5) * 0.02, 0.115 - t * 0.08);
        lay(c, sdCircle(q - gp, 0.0032), RICE * 0.8, aa);
      }
    }
    lamp(c, q, vec2(0.03, 0.17), work * beatLamp, uLamp, aa);
  } else if (i == 1) {   // press: a housing, a rod and a plate with warning stripes; slams on the rice
    post(c, q, 0.19, 0.205, aa);
    float py = mix(0.112, 0.042, slam);
    layRim(c, sdBox(q - vec2(0.0, 0.5 * (py + 0.15)), vec2(0.007, 0.5 * (0.15 - py)), 0.002), uSteel * 1.4, uStripC * 0.20, aa);
    vec2 pq = q - vec2(0.0, py + 0.008);
    float dp = sdBox(pq, vec2(0.05, 0.008), 0.002);
    float stripes = step(0.5, fract((pq.x + pq.y) * 60.0));
    layRim(c, dp, mix(uSteel, uFlame * 0.35, stripes), uStripC * 0.20, aa);
    housing(c, q, vec2(0.0, 0.17), vec2(0.045, 0.026), aa);
    lamp(c, q, vec2(0.03, 0.17), slam, uLamp, aa);
    // the dust of the slam: a few puffs out sideways, more on a kick
    if (work > 0.5 && dw > ${fx(M.ACT_AT)}) {
      float t = clamp((dw - ${fx(M.ACT_AT)}) / 0.35, 0.0, 1.0);
      for (int k = 0; k < 6; k++) {
        float fk = float(k), s = fk < 3.0 ? -1.0 : 1.0;
        vec2 dp2 = vec2(s * (0.045 + 0.05 * t * (0.6 + 0.4 * h21(vec2(fk, 1.0)))), 0.03 + 0.02 * t * h21(vec2(fk, 2.0)));
        float r = 0.004 + 0.006 * t;
        c += vec3(0.5, 0.48, 0.45) * 0.25 * (1.0 + uDust) * (1.0 - t) * fill(sdCircle(q - dp2, r), aa * 2.0);
      }
    }
  } else if (i == 2) {   // nori roller: a drum that comes down and spins while it wraps
    post(c, q, 0.16, 0.205, aa);
    float dy = mix(0.115, 0.07, slam);
    vec2 dq = q - vec2(0.0, dy);
    float spin = uTime * 1.5 + (work > 0.5 ? dw * 12.0 : 0.0);
    layRim(c, sdCircle(dq, 0.028), uSteel * 1.2, uStripC * 0.30, aa);
    for (int k = 0; k < 3; k++) lay(c, sdSeg(dq, vec2(0.0), rot(spin + float(k) * 2.094) * vec2(0.024, 0.0), 0.0022), uSteel * 0.5, aa);
    lay(c, sdCircle(dq, 0.006), uStripC * 0.60, aa);
    // the roll of nori it feeds from
    layRim(c, sdBox(q - vec2(-0.045, 0.15), vec2(0.008, 0.03), 0.006), NORI + vec3(0.0, 0.015, 0.006), uStripC * 0.16, aa);
    lay(c, sdSeg(q, vec2(-0.045, 0.12), vec2(-0.018, dy + 0.02), 0.002), NORI * 2.0, aa);
    lamp(c, q, vec2(0.03, 0.16), work * beatLamp, uLamp, aa);
  } else if (i == 3) {   // wasabi gun: a nozzle; a green blob flies down to the part
    post(c, q, 0.15, 0.205, aa);
    layRim(c, sdBox(q - vec2(0.0, 0.14), vec2(0.018, 0.013), 0.004), uSteel, uStripC * 0.24, aa);
    layRim(c, sdBox(q - vec2(0.0, 0.122), vec2(0.0055, 0.008), 0.002), uSteel * 1.3, uStripC * 0.20, aa);
    lay(c, sdCircle(q - vec2(0.0, 0.14), 0.007), WASABI * (0.3 + 0.7 * work), aa);
    if (work > 0.5 && dw >= 0.0 && dw < ${fx(M.ACT_AT)}) {
      float t = dw / ${fx(M.ACT_AT)};
      lay(c, sdEll(q - vec2(0.0, mix(0.112, 0.04, t * t)), vec2(0.006, 0.008)), WASABI * 0.9, aa);
    }
  } else if (i == 4) {   // the robot arm: two segments, chopsticks; carries a fish slab from its tray to the part
    vec2 sh = vec2(0.085, 0.19);
    float a = ${fx(M.ACT_AT)};
    float k = work > 0.5 && dw >= 0.0 ? (dw < a ? smoothstep(0.0, 1.0, dw / a) : 1.0 - smoothstep(a, 1.0, dw)) : 0.0;
    vec2 tray = vec2(0.115, 0.085), tgt = mix(tray + vec2(0.0, 0.02), vec2(0.0, 0.075), k);
    // two-link IK, elbow up
    float L1 = 0.075, L2 = 0.07;
    vec2 v = tgt - sh; float dd = clamp(length(v), 0.01, L1 + L2 - 0.001);
    float ca = clamp((L1 * L1 + dd * dd - L2 * L2) / (2.0 * L1 * dd), -1.0, 1.0);
    float base = atan(v.y, v.x), ang = base + acos(ca);
    vec2 el = sh + L1 * vec2(cos(ang), sin(ang));
    layRim(c, sdBox(q - tray, vec2(0.022, 0.004), 0.002), uSteel * 0.8, uStripC * 0.16, aa);
    if (k < 0.5 || work < 0.5) lay(c, sdBox(q - tray - vec2(0.0, 0.01), vec2(0.016, 0.005), 0.004), SALMON * 0.55, aa);   // the next slab waits
    layRim(c, sdSeg(q, sh, el, 0.0065), uSteel * 1.2, uStripC * 0.24, aa);
    layRim(c, sdSeg(q, el, tgt + vec2(0.0, 0.01), 0.005), uSteel * 1.3, uStripC * 0.24, aa);
    lay(c, sdCircle(q - el, 0.006), uLamp * 0.25, aa);
    // chopsticks, and the slab between them while it carries one
    if (work > 0.5 && dw >= 0.0 && dw < a) lay(c, sdBox(q - tgt + vec2(0.0, 0.004), vec2(0.03, 0.0055), 0.005), SALMON * 0.7, aa);
    for (int s = -1; s <= 1; s += 2) lay(c, sdSeg(q, tgt + vec2(float(s) * 0.004, 0.012), tgt + vec2(float(s) * 0.012, -0.012), 0.0016), vec3(0.25, 0.17, 0.08), aa);
    layRim(c, sdBox(q - sh - vec2(0.0, 0.01), vec2(0.014, 0.01), 0.004), uSteel, uStripC * 0.20, aa);
  } else if (i == 5) {   // the guillotine: a frame, a blade that drops; sparks where it cuts
    for (int s = -1; s <= 1; s += 2) layRim(c, sdBox(q - vec2(float(s) * 0.058, 0.1), vec2(0.004, 0.1), 0.001), uSteel, uStripC * 0.16, aa);
    layRim(c, sdBox(q - vec2(0.0, 0.198), vec2(0.064, 0.007), 0.002), uSteel, uStripC * 0.20, aa);
    float by = mix(0.15, 0.03, slam);
    vec2 bq = q - vec2(0.0, by);
    float blade = max(sdBox(bq, vec2(0.052, 0.022), 0.0), (bq.y + 0.022) - (bq.x + 0.052) * 0.25);
    layRim(c, blade, uSteel * 2.2 + vec3(0.02), vec3(0.08), aa);
    lay(c, sdSeg(q, vec2(0.0, by + 0.022), vec2(0.0, 0.192), 0.0035), uSteel * 1.3, aa);
    if (work > 0.5 && dw > ${fx(M.ACT_AT)} && dw < ${fx(M.ACT_AT)} + 0.3) {
      float t = (dw - ${fx(M.ACT_AT)}) / 0.3;
      for (int k = 0; k < 10; k++) {
        float fk = float(k), a2 = 3.1416 * (0.1 + 0.8 * h21(vec2(fk, 9.0)));
        vec2 sp = vec2(0.0, 0.03) + vec2(cos(a2), sin(a2)) * (0.02 + 0.07 * t) * (0.5 + h21(vec2(fk, 4.0))) - vec2(0.0, 0.05 * t * t);
        c += uFlame * 2.5 * (1.0 - t) * fill(sdCircle(q - sp, 0.0024), aa);
      }
    }
  } else if (i == 6) {   // the blowtorch: an angled nozzle; a pilot flame, a roaring one while it sears
    vec2 base = vec2(0.075, 0.15), tip = vec2(0.03, 0.09);
    post(c, q - vec2(0.075, 0.0), 0.16, 0.205, aa);
    layRim(c, sdSeg(q, base, tip, 0.008), uSteel * 1.2, uStripC * 0.20, aa);
    layRim(c, sdBox(q - base, vec2(0.018, 0.015), 0.005), uSteel, uStripC * 0.20, aa);
    vec2 dir = normalize(vec2(-0.03, -0.06)), fq = q - tip;
    float along = dot(fq, dir), across = dot(fq, vec2(-dir.y, dir.x));
    float roar = work > 0.5 && dw >= 0.0 ? smoothstep(0.0, 0.1, dw) * (1.0 - smoothstep(0.75, 1.0, dw)) : 0.0;
    float len = mix(0.012, 0.06, roar);
    if (along > -0.004 && along < len + 0.01) {
      float t = clamp(along / len, 0.0, 1.0), wdt = mix(0.003, 0.012 + 0.006 * roar, t) * (1.0 - t * t * 0.6);
      float n = fbm(vec2(along * 70.0 - uTime * 9.0, across * 90.0));
      float f = smoothstep(wdt, 0.0, abs(across) + (n - 0.5) * 0.008) * smoothstep(len + 0.008, len * 0.6, along);
      vec3 fl = roar > 0.01 ? mix(vec3(1.0, 0.95, 0.7), uFlame, t) * (1.2 + 1.6 * roar) : vec3(0.1, 0.3, 1.0) * 0.9;
      c += fl * f;
    }
    lamp(c, q, vec2(0.095, 0.15), roar, uFlame, aa);
  } else if (i == 7) {   // the roe shaker: rattles side to side, orange eggs rain down
    post(c, q, 0.16, 0.205, aa);
    float sx = work > 0.5 && dw >= 0.0 && dw < 0.7 ? 0.008 * sin(dw * 90.0) : 0.0;
    vec2 sq = q - vec2(sx, 0.135);
    layRim(c, sdBox(sq, vec2(0.022, 0.026), 0.01), uSteel * 1.1, uStripC * 0.24, aa);
    lay(c, sdBox(sq - vec2(0.0, -0.022), vec2(0.016, 0.005), 0.003), ROE * 0.25, aa);
    if (work > 0.5 && dw >= 0.0 && dw < 0.7) {
      for (int g = 0; g < 12; g++) {
        float fg = float(g), t = fract(dw * 3.0 + fg / 12.0);
        vec2 gp = vec2((h21(vec2(fg, 5.0)) - 0.5) * 0.03 + sx, 0.105 - t * 0.055);
        lay(c, sdCircle(q - gp, 0.0034), ROE * 0.8, aa);
      }
    }
  } else if (i == 8) {   // the googly-eye stamper: a piston with two eyes on its pad
    post(c, q, 0.19, 0.205, aa);
    float py = mix(0.11, 0.06, slam);
    layRim(c, sdBox(q - vec2(0.0, 0.5 * (py + 0.17)), vec2(0.005, 0.5 * (0.17 - py)), 0.002), uSteel * 1.3, uStripC * 0.20, aa);
    layRim(c, sdBox(q - vec2(0.0, py), vec2(0.026, 0.009), 0.004), uSteel * 1.1, uStripC * 0.20, aa);
    eyes(c, q, vec2(-0.009, py + 0.0), vec2(0.009, py + 0.0), vec2(sin(uTime * 3.0), -1.0) * 0.7, aa);
    housing(c, q, vec2(0.0, 0.18), vec2(0.03, 0.018), aa);
    lamp(c, q, vec2(0.02, 0.18), slam, uLamp, aa);
  } else {               // the inspector: an arch with a laser that sweeps the part; the lamp turns on when it passes
    for (int s = -1; s <= 1; s += 2) layRim(c, sdBox(q - vec2(float(s) * 0.056, 0.075), vec2(0.004, 0.075), 0.001), uSteel, uStripC * 0.16, aa);
    layRim(c, sdBox(q - vec2(0.0, 0.152), vec2(0.06, 0.009), 0.003), uSteel, uStripC * 0.20, aa);
    if (work > 0.5 && dw >= 0.0) {
      float lx = mix(-0.05, 0.05, smoothstep(0.0, 0.8, dw));
      float beam = fill(abs(q.x - lx) - 0.0012, aa) * step(0.0, q.y) * step(q.y, 0.143);
      c += vec3(1.0, 0.08, 0.1) * 0.9 * beam;
    }
    lamp(c, q, vec2(0.0, 0.152), work > 0.5 && dw > 0.8 ? 1.0 : 0.0, uStripC, aa);
  }
}

// ======================= the room, the belts
float gear(vec2 p, float r, float teeth, float a) {
  vec2 q = rot(a) * p;
  float ang = atan(q.y, q.x), d = length(q) - r - 0.016 * clamp(cos(ang * teeth) * 3.0, -1.0, 1.0);
  d = max(d, -(length(q) - r * 0.32));
  float spokes = abs(fract(ang / 6.2831 * 5.0 + 0.5) - 0.5) * 6.2831 / 5.0 * length(q) - 0.02;
  d = max(d, -max(length(q) - r * 0.78, -spokes));
  return d;
}
void belt(inout vec3 c, vec2 p, float y, float dir, float aa) {
  float x0 = XL - 0.075, x1 = XR + 0.075, xm = 0.5 * (x0 + x1), hw = 0.5 * (x1 - x0);
  vec2 q = p - vec2(xm, y - 0.011);
  float d = sdBox(q, vec2(hw, 0.011), 0.011);
  // the slats move with the belt
  float slat = smoothstep(0.35, 0.5, abs(fract((p.x - dir * uO * DS) / 0.028) - 0.5));
  layRim(c, d, vec3(0.006, 0.007, 0.009) + uSteel * 0.25 * slat, uStripC * 0.06, aa);
  for (int s = -1; s <= 1; s += 2) {
    vec2 rq = p - vec2(xm + float(s) * (hw - 0.011), y - 0.011);
    lay(c, sdCircle(rq, 0.0075), uSteel * 1.4, aa);
    lay(c, sdSeg(rq, vec2(0.0), rot(-dir * uO * DS / 0.011) * vec2(0.006, 0.0), 0.0012), uSteel * 0.4, aa);
  }
  // the neon strip under it, and its light on the floor of the row below
  float sy = y - 0.031, strip = fill(abs(p.y - sy) - 0.0018, aa) * step(x0, p.x) * step(p.x, x1);
  float edge = smoothstep(x0 - 0.02, x0 + 0.04, p.x) * smoothstep(x1 + 0.02, x1 - 0.04, p.x);
  vec3 sc = uStripC * (1.0 + uStrip);
  c += sc * 1.6 * strip;
  c += sc * 0.05 * exp(-max(0.0, sy - p.y) * 30.0) * step(p.y, sy) * edge;
  // the rail the machines hang from
  layRim(c, sdBox(p - vec2(xm, y + 0.207), vec2(hw + 0.04, 0.0045), 0.001), uSteel * 0.7, uStripC * 0.05, aa);
}
void chute(inout vec3 c, vec2 p, float x, float dir, float yTop, float yBot, float aa) {
  vec2 a = vec2(x + dir * 0.03, yTop - 0.02), b = vec2(x + dir * 0.05, yBot + 0.05);
  layRim(c, sdSeg(p, a, b, 0.004), uSteel * 0.8, uStripC * 0.06, aa);
}

void main() {
  vec2 p = gl_FragCoord.xy / uRes.y;
  float aa = 0.75 / uRes.y;
  float W = uRes.x / uRes.y;
  // the room: true black, a faint wall tint where the strips light it, slow gears and pipes in the dark
  vec3 c = uWall * (0.25 + 0.75 * smoothstep(0.0, 0.5, p.y)) * (0.35 + 0.65 * smoothstep(0.0, 0.25, min(p.x, W - p.x)));
  float panel = fill(min(abs(fract(p.x / 0.31) - 0.5), abs(fract(p.y / 0.23) - 0.5)) * 0.31 - 0.0012, aa);
  c += uWall * 0.6 * panel;
  vec3 gc = uSteel * 0.35;
  lay(c, gear(p - vec2(0.36, 0.57), 0.21, 14.0, uO * 0.11), gc, aa * 2.0);
  lay(c, gear(p - vec2(1.34, 0.29), 0.26, 18.0, -uO * 0.09 + 0.1), gc * 0.85, aa * 2.0);
  lay(c, gear(p - vec2(1.66, 0.86), 0.15, 10.0, uO * 0.15), gc * 0.9, aa * 2.0);
  lay(c, gear(p - vec2(0.08, 0.24), 0.12, 9.0, -uO * 0.2), gc * 0.8, aa * 2.0);
  // steam rising from the press and the torch, faint
  float steam = fbm(vec2(p.x * 7.0, p.y * 4.0 - uTime * 0.25));
  c += vec3(0.5, 0.55, 0.6) * 0.012 * smoothstep(0.55, 0.8, steam) * smoothstep(0.0, 0.3, p.y);

  belt(c, p, BY0, 1.0, aa); belt(c, p, BY1, -1.0, aa); belt(c, p, BY2, 1.0, aa);
  chute(c, p, XR, 1.0, BY0, BY1, aa); chute(c, p, XL, -1.0, BY1, BY2, aa);

  // the parts on the belts (and falling down the chutes)
  for (int i = 0; i < ${MAX_PARTS}; i++) {
    if (i >= uNParts) break;
    vec4 a = uPart[i], b = uPartB[i];
    vec2 q = p - a.xy;
    if (abs(q.x) > 0.07 || q.y < -0.01 || q.y > 0.075) continue;
    q.x *= b.z;                                  // parts face the way they travel
    part(c, q, a.z, int(a.w), aa, vec2(0.0, -1.0), 1.0 + 0.3 * uStrip, b.y, true);
  }
  // the machines over them
  for (int i = 0; i < ${NM}; i++) machine(c, p, i, uMach[i], uMachB[i], aa);

  // the finished piece: a soft spotlight behind it, then the piece, turned and scaled
  if (uHeroB.z > 0.5) {
    vec2 hp = p - uHero.xy;
    float s = uHero.z;
    float rd = 0.065 * s, rs = 0.07 * s;
    c *= 1.0 - 0.45 * exp(-dot(hp, hp) / (rd * rd));      // the room dims behind it, so it stands out
    c += uLamp * 0.02 * exp(-dot(hp, hp) / (rs * rs));   // and a soft spot of the lamp colour
    vec2 q = rot(-uHero.w) * hp / s;
    q = vec2(q.x / uHeroC.x, q.y / uHeroC.y);   // the flex: squashed wider and lower on a kick
    q.x -= uHeroC.z * q.y;                       // and leaning into the beat
    q += vec2(0.0, 0.028);
    if (abs(q.x) < 0.09 && q.y > -0.02 && q.y < 0.09) {
      vec2 down = rot(-uHero.w) * vec2(0.0, -1.0);
      down = normalize(vec2(down.x / uHeroC.x, down.y / uHeroC.y));   // the pupils fall the right way when it flips
      part(c, q, uHeroB.x, int(uHeroB.y), aa / s, down, 1.15 * uHeroC.w, uHeroB.w, false);
    }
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
  const partA = new Float32Array(4 * MAX_PARTS), partB = new Float32Array(4 * MAX_PARTS);
  const machA = new Float32Array(4 * NM), machB = new Float32Array(4 * NM);
  const st = {
    seed: 1, steps: M.stepsCreate(), squash: 0, prevAngle: null, turnKinds: {}, turnPeak: 0, turnRate: 0, turns: 0, repeats: 0, onset: M.onsetCreate(), menus: new Map(), heroMenus: new Map(), heroStart: 0,
    presses: 0, act: 0, lastT: null, prevBeats: null, strip: 0, dust: 0, heroN: null, heroes: 0, kicks: 0, kicksFromEnergy: 0,
    flagsSeen: 0, worked: {}, prevWork: new Array(M.MACHINES.length).fill(-1), partsMin: null, pending: [], triggerLog: [], triggerEnv: [0, 0], frames: 0, metrics: {}, view: null, maxStep: 0,
  };

  function compile(fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS_FULL], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); gl.deleteProgram(p); throw new Error('33 sushi factory shader: ' + log); }
      gl.attachShader(p, s); gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error('33 sushi factory link: ' + log); }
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
    if (!ok) { gl.deleteFramebuffer(f); gl.deleteTexture(t); throw new Error(`33 sushi factory: framebuffer ${w}x${h} incomplete`); }
    return { t, f, w, h };
  }
  function freeTargets() { if (T) for (const x of [T.scene, T.b1, T.b2, T.b3, T.b4]) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); } T = null; }
  // the scene pass at twice the render scale (full size at the default 0.5): the parts are small and must stay sharp
  function resize(w, h) {
    if (!gl || !(w > 0 && h > 0)) return;
    if (T && W === w && H === h && T.scale === scale) return;
    freeTargets(); W = w; H = h;
    const gs = Math.min(1, 2 * scale), gw = Math.max(1, Math.round(w * gs)), gh = Math.max(1, Math.round(h * gs));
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
  // Play pressed (or a new slot): the line starts clean from the clock's beat 0
  function reset() {
    st.steps = M.stepsCreate(); st.squash = 0; st.prevAngle = null; st.onset = M.onsetCreate(); st.menus.clear(); st.heroMenus.clear();
    st.heroStart = 0; st.prevBeats = null; st.lastT = null; st.strip = 0; st.dust = 0; st.heroN = null; st.pending = [];
  }

  // triggers: 1 "order up" (the next piece now, once the last one is leaving); 2 the next menu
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
    const jumped = st.prevBeats !== null && !(dB >= 0 && dB <= 4);   // a seek, forceDrop or Stop: start the line again
    if (jumped) { st.steps = M.stepsCreate(); st.menus.clear(); st.heroMenus.clear(); }
    const w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    const E = energy || { kick: 0, level: 0, bands: {} };
    const level = Number.isFinite(E.level) ? E.level : 0;
    st.act += (M.clamp01(w + (1 - w) * level * 1.6) - st.act) * (1 - Math.exp(-dt / 0.6));
    const BT = M.beatTerms(ctl.beatGain), tempo = bpm > 0 ? bpm : 120;

    // the menu: one a section, "next menu" presses on top
    const secN = Math.floor(b / bpb / M.SECTION_BARS);
    for (const { slot, e } of st.pending.splice(0)) {
      if (slot === 2) { st.presses++; e.fired = true; e.firedAt = now; }
      else if (slot === 1) {
        const ph0 = M.heroPhase(b, st.heroStart, st.seed), ok = ph0.stage === 'out' || ph0.stage === 'gap';
        if (ok) { st.heroStart = b; st.heroMenus.clear(); st.heroN = null; }   // a new piece starts now
        e.fired = ok; e.firedAt = now;
      }
    }
    const menuNow = M.menuOf(st.seed, secN, st.presses);

    // the belts: steps on the clock, stepped by the beat weight, smooth without a beat
    const rate = M.rateOf(ctl.speed ?? 0.5);
    const prevC = st.steps.init ? st.steps.c : null;
    M.stepsAdvance(st.steps, b, rate);
    if (prevC !== null) st.maxStep = Math.max(st.maxStep, st.steps.c - prevC);
    const bo = M.beltOffset(st.steps.c, w);
    const frac = M.crowdFrac(ctl.crowd ?? 0.6);
    // each part keeps the type it entered with: mixed, the section's menu featured
    const menuOfPart = k => { if (!st.menus.has(k)) st.menus.set(k, M.partMenu(st.seed, k, menuNow)); return st.menus.get(k); };
    const parts = M.partsAt(st.seed, bo.O, frac, menuOfPart, bo.u, w, MAX_PARTS);
    for (const k of st.menus.keys()) if (k < bo.O - (M.ROUTE_END + M.EXIT_SLOTS + 4)) st.menus.delete(k);
    const machines = M.machineStates(st.seed, bo.O, frac, menuOfPart, bo.u, w);
    for (const p of parts) st.flagsSeen |= p.flags;
    // a machine's action counted once, when its work crosses the action point
    machines.forEach((m, i) => { const was = st.prevWork[i]; if (m.working && m.dwell >= M.ACT_AT && was < M.ACT_AT) st.worked[m.kind] = (st.worked[m.kind] || 0) + 1; st.prevWork[i] = m.working ? m.dwell : -1; });
    if (st.frames >= 60) st.partsMin = st.partsMin === null ? parts.length : Math.min(st.partsMin, parts.length);

    // the kicks: the clock's this frame, else the beat crossing; no beat: the music's own
    let nk = 0;
    if (!jumped) {
      if (Array.isArray(kicks)) nk = kicks.length;
      else if (st.prevBeats !== null && Math.floor(b) > Math.floor(st.prevBeats)) nk = 1;
    }
    st.kicks += nk;
    const fromEnergy = M.energyOnset(st.onset, E.kick, tNow) && w < 0.98;
    if (fromEnergy) st.kicksFromEnergy++;
    const pushes = nk, ePush = fromEnergy ? (1 - w) * M.clamp01(E.kick) : 0;
    st.strip = Math.max(st.strip * Math.exp(-dt / 0.15), pushes > 0 ? w * BT.strip : 0);
    st.dust = Math.max(st.dust * Math.exp(-dt / 0.3), pushes > 0 ? w * BT.dust : 0);

    // the hero: which piece, where, its dance (one turn, two beats of wiggle and flex; once or twice)
    const ph = M.heroPhase(b, st.heroStart, st.seed);
    if (ph.n !== st.heroN) {
      st.heroN = ph.n; st.prevAngle = null;
      if (ph.stage !== 'gap') { st.heroes++; if (ph.repeats) st.repeats++; }
      // the piece is the part that just reached the end of the line (its type), or a seeded one when that slot was empty
      if (!st.heroMenus.has(ph.n)) { const k = Math.round(bo.O - M.ROUTE_END); st.heroMenus.set(ph.n, M.partOn(st.seed, k, frac) ? menuOfPart(k) : M.partMenu(st.seed, 1e6 + ph.n, menuNow)); }
    }
    const heroMenu = st.heroMenus.get(ph.n) ?? menuNow;
    const place = M.heroPlace(st.seed, ph, aspect);
    // each kick squashes it (the clock's at the beat weight, the music's own without a beat)
    st.squash = M.squashStep(st.squash, dt, false);
    if (pushes > 0) st.squash = Math.max(st.squash, w);
    if (ePush > 0) st.squash = Math.max(st.squash, ePush);
    const turnKind = M.heroTurn(st.seed, ph.n, ph.routine);
    const pose = M.heroPose(ph, b, BT.g, w, st.squash, turnKind);
    if (ph.stage === 'spin') st.turnKinds[turnKind] = (st.turnKinds[turnKind] || 0) + 1;
    // how fast it turns (turns a second), for the comfort gate; a new piece or a jump starts the count again
    // (against the beat, not the frame time: a late frame must not read as a fast turn)
    if (st.prevAngle !== null && dB > 1e-4 && !jumped) {
      let d = pose.travel - st.prevAngle; d -= Math.round(d);
      st.turnRate = Math.abs(d) / dB * tempo / 60; st.turnPeak = Math.max(st.turnPeak, st.turnRate);
    }
    if (st.prevStage === 'spin' && ph.stage !== 'spin' && BT.g > 0.25) st.turns++;
    st.prevStage = ph.stage; st.prevAngle = pose.travel;
    const heroFlags = M.MENUS[heroMenu].uses;
    st.prevBeats = b;

    // the palette
    const pal = M.paletteAt(ctl.colour ?? 0);

    // ======================= draw
    partA.fill(0); partB.fill(0);
    parts.forEach((p, i) => {
      partA.set([p.x, p.y, p.menu, p.flags], 4 * i);
      const glow = (p.flags & M.FLAG.TORCHED) ? Math.max(0, 1 - (p.pos - TORCH_SLOT) / 3) : 0;
      partB.set([p.drop, glow, p.dir, 0], 4 * i);
    });
    machines.forEach((m, i) => { machA.set([m.x, m.y, m.dwell, m.working ? 1 : 0], 4 * i); machB.set([m.under ? 1 : 0, 0, 0, 0], 4 * i); });

    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f); gl.viewport(0, 0, T.scene.w, T.scene.h);
    const sp = progs.scene, su = sp.u; gl.useProgram(sp.p);
    gl.uniform2f(su.uRes, T.scene.w, T.scene.h);
    gl.uniform1f(su.uTime, tNow % 3600); gl.uniform1f(su.uO, bo.O % 4096); gl.uniform1f(su.uStrip, st.strip); gl.uniform1f(su.uDust, st.dust);
    if (su.uAct) gl.uniform1f(su.uAct, st.act);
    if (su.uSeed) gl.uniform1f(su.uSeed, st.seed % 9973);
    gl.uniform1f(su.uExposure, 1.0 * (ctl.intensity ?? 1));
    gl.uniform3fv(su.uSteel, pal.steel); gl.uniform3fv(su.uWall, pal.wall); gl.uniform3fv(su.uStripC, pal.strip); gl.uniform3fv(su.uFlame, pal.flame); gl.uniform3fv(su.uLamp, pal.lamp);
    gl.uniform4fv(su.uPart, partA); gl.uniform4fv(su.uPartB, partB); gl.uniform1i(su.uNParts, parts.length);
    gl.uniform4fv(su.uMach, machA); if (su.uMachB) gl.uniform4fv(su.uMachB, machB);
    gl.uniform4f(su.uHero, place.x, place.y, place.s, pose.angle * 2 * Math.PI);
    gl.uniform4f(su.uHeroC, pose.sx, pose.sy, pose.shear, pose.light);
    gl.uniform4f(su.uHeroB, heroMenu, heroFlags, place.on ? 1 : 0, heroMenu === 0 ? 0.6 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // bloom chain
    const dp = progs.down; gl.useProgram(dp.p); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(dp.u.uSrc, 0);
    for (const [src, dst] of [[T.scene, T.b1], [T.b1, T.b2], [T.b2, T.b3], [T.b3, T.b4]]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, dst.w, dst.h);
      gl.bindTexture(gl.TEXTURE_2D, src.t);
      gl.uniform2f(dp.u.uDst, dst.w, dst.h); gl.uniform2f(dp.u.uSrcTexel, 1 / src.w, 1 / src.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // the final pass: tone map, sRGB, dither
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null); gl.viewport(0, 0, fw, fh);
    const fp = progs.final, fu = fp.u; gl.useProgram(fp.p);
    [[T.scene, 'uScene'], [T.b1, 'uB1'], [T.b2, 'uB2'], [T.b3, 'uB3'], [T.b4, 'uB4']].forEach(([x, name], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x.t); gl.uniform1i(fu[name], i); });
    gl.uniform2f(fu.uRes, fw, fh);
    for (const [k, x] of [['uT1', T.b1], ['uT2', T.b2], ['uT3', T.b3], ['uT4', T.b4]]) gl.uniform2f(fu[k], 1 / x.w, 1 / x.h);
    gl.uniform1f(fu.uFrame, st.frames % 1024); gl.uniform1f(fu.uBloom, 0.45); gl.uniform1f(fu.uOpacity, ctl.opacity ?? 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // leave the GL state as found (#85 GL rules)
    for (let i = 4; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.useProgram(null);
    st.frames++;
    st.view = { section: secN, menu: menuNow, menuName: M.MENUS[menuNow].name, hero: { stage: ph.stage, n: ph.n, menu: heroMenu, x: place.x, y: place.y, s: place.s },
      palette: (ctl.colour ?? 0) < 0.5 ? 'izakaya' : 'factory', floatTargets: floatOk, render: [T.scene.w, T.scene.h], canvas: [fw, fh] };
    st.metrics = { act: st.act, w, rate, steps: st.steps.c, offset: bo.O, dwell: bo.dwell, parts: parts.length, partsMin: st.partsMin, crowd: M.clamp01(ctl.crowd ?? 0.6), crowdFrac: frac,
      menu: menuNow, presses: st.presses, heroStage: ph.stage, heroes: st.heroes, repeats: st.repeats, turns: st.turns, spin: st.turnRate, spinPeak: st.turnPeak, squash: st.squash, kicks: st.kicks, kicksFromEnergy: st.kicksFromEnergy,
      flagsSeen: st.flagsSeen, worked: { ...st.worked }, turnKinds: { ...st.turnKinds }, turnKind, menusOnLine: new Set(parts.map(p => p.menu)).size, maxStep: st.maxStep, strip: st.strip,
      beat: { g: BT.g, strip: BT.strip, dust: BT.dust, now: st.strip } };
  }

  return {
    id: '33-sushi-factory', title: '33 · Sushi Factory',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger(name) { const i = ['order', 'menu'].indexOf(name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get triggerLog() { return st.triggerLog; }, get triggerEnv() { return st.triggerEnv; },
      get frames() { return st.frames; }, get renderScale() { return scale; } },
  };
}

// the #85 manifest: macros, triggers, detail inputs (the host reads the same lists)
export const MACROS = [
  { slot: 'macro1', name: 'speed', label: 'speed', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'crowd', label: 'crowd', default: 0.6, quantise: 'none' },
  { slot: 'macro3', name: 'colour', label: 'colour', default: 0, quantise: 'none' },
  { slot: 'macro4', name: 'intensity', label: 'intensity', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'order', label: 'order up', key: 'Z', mode: 'tap', timing: 'now', repeats: 'ignore', attackMs: 0, decayMs: 0 },
  { slot: 'trigger2', name: 'menu', label: 'next menu', key: 'X', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
// controls, stage 1 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md; host/map.js reads it): what this scene can be told, as data.
// Beat first, then MACROS as ranges and TRIGGERS as actions, under their names. The order is the scene's own
// layout: knob1-4 take the first four ranges unless the set's map says otherwise.
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  { name: 'speed', label: 'speed', kind: 'range', default: 0.5 },
  { name: 'crowd', label: 'crowd', kind: 'range', default: 0.6, amount: true },
  { name: 'colour', label: 'colour', kind: 'range', default: 0 },
  { name: 'intensity', label: 'intensity', kind: 'range', default: 0.5 },
  { name: 'order', label: 'order up', kind: 'action' },
  { name: 'menu', label: 'next menu', kind: 'action' },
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

// the scene host's adapter (experiments/host/adapters.js has the shape). Knobs: beat on 1 (the host's), speed 2,
// crowd 3, colour 4; the drop is the section's first bar (the menu changes there)
const knobsOf = (params, names) => Object.fromEntries([['beat', params.beatKnob], ...names.map(n => [n, params[n + 'Knob']])]);
export const HOST = {
  title: '33 · Sushi Factory', hudName: '33 sushi factory', surface: 'line',
  theme: { text: '#f4ece0', h3: '#8cff5a', label: '#d6cbbd', border: '#2a2238', button: '#0e0912', on: '#2d1a24', onBorder: '#ff7a4d', link: '#ffb030' },
  drop: [16, 0], lanes: ['kick'], knobs: { speed: 2, crowd: 3, colour: 4 }, macroAliases: ['speed', 'crowd', 'colour'], detail: [],
  hud: (m, v) => ` · ${v.menuName} · ${m.rate} step a beat · ${m.parts} parts · hero ${m.heroStage} · beat ${m.w.toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get sushi() {
      const m = S.metrics || {}, v = S.view || {};
      return { act: m.act, w: m.w, rate: m.rate, steps: m.steps, offset: m.offset, parts: m.parts, partsMin: m.partsMin, crowd: m.crowd, crowdFrac: m.crowdFrac,
        menu: m.menu, menuName: v.menuName, presses: m.presses, heroStage: m.heroStage, heroes: m.heroes, repeats: m.repeats, turns: m.turns, spin: m.spin, spinPeak: m.spinPeak,
        kicks: m.kicks, kicksFromEnergy: m.kicksFromEnergy, flagsSeen: m.flagsSeen, turnKinds: m.turnKinds, menusOnLine: m.menusOnLine, worked: m.worked, maxStep: m.maxStep, palette: v.palette,
        knobs: knobsOf(params, ['speed', 'crowd', 'colour']), controls: state.ctlNow };
    },
    comfort: { ...M.COMFORT },
  }),
};
