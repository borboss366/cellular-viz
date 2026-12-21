// 41 · Antelope Run: the scene as a #85 module (init / resize / frame / press / release / dispose / reset, qa), hosted
// by scene-host.js with no page of its own: scene.html?s=41-antelope-run. Its adapter is the HOST export at the end.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1). The user, 17 Dec: "a pack of antelopes is running through a
// wheat field", option 1 of three: silhouettes against a huge low sun, the springbok's pronk on the kick.
//   reference  springbok pronking across a wheat field at sunset, seen from the side in silhouette: a herd in two rows
//              running to the left, chest-deep in the wheat, now and then one springing straight up, its legs tucked under it
//              with its back arched, against a huge low sun; parallax wheat in front, a far field and low hills behind
//   palette    sky true black at the top, through a deep red #3a0d08 to an orange #e0702a at the horizon; the sun
//              #ffb35c; the herd and the wheat stalks near black; accent: the gold #d9a441 of the backlit wheat ears and
//              the halo round the animals. Dusk: a red afterglow, no disc. Moonlight: deep blue #0b1a3a, a pale moon,
//              stars, the rims silver
//   light      all of it from behind: the sun low on the horizon. Everything in front is a silhouette; what is bright
//              is small: the disc, the glow round it, the rims of fur and wheat ears near it, the dust the hooves throw
//   motion     within a beat: one gallop stride (the herd runs faster when the song does), a leap on the kick; across a
//              bar: a gust rolls through the wheat, right to left; the herd drifts, its antelopes overtaking each other
//              over eight bars; across a section (16 bars): the light, sunset → dusk → moonlight
//   kick       antelopes pronk: two on each kick (by turns), the whole herd on the downbeat of every fourth bar; each
//              landing throws up a puff of lit dust. No beat: the music's own kicks do the same; silence: the herd
//              slows to a walk, the wheat sways, the light keeps turning
// Knobs: beat 1 (the host's: the leaps' height; 0 no leaps), leap 2 (one a bar … two a kick, the default … the whole
// herd every kick), wind 3 (still air … a gale: the wheat's sway and the bar's gust). Button 1 "leap": the whole herd now.
// Drawing: one 2D pass (sky, hills, the far field, the far row, the middle wheat, the near row, dust, the front wheat,
// chaff, all as distance fields) into a float target at the render scale, then the final pass (a soft clip, sRGB by
// hand, ±0.5/255 dither).
import * as M from './41-antelope-run-math.mjs';

const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const NA = M.HERD_N, NFAR = M.ROWS[0].n;
const GROUND = 0.64;   // the hooves, below the body's middle (own units)
// the wheat layers: cell width, how far each scrolls (× the near row's ground), and the wrap (a whole number of cells)
const LAYERS = { FAR: { f: 0.35, wrap: 4096 }, MID: { dx: 0.034, f: 0.75 }, FRONT: { dx: 0.052, f: 1.35 }, NEAR: { dx: 0.11, f: 2.1 }, HILLS: { f: 0.06, wrap: 4096 } };
const CELLS = 1024;
const CHAFF = [{ dens: 9, f: 1.1, drift: 0.05 }, { dens: 15, f: 0.8, drift: 0.05 }];
const SCENE_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uFit, uTime, uMood, uSway, uHighs;
uniform vec4 uOff;            // far field, middle wheat, front wheat, hills: each layer's scroll (wrapped; it falls, so the ground goes by to the right)
uniform float uOffNear;       // the near wheat's
uniform vec4 uTree;           // the baobab: x, its foot's y, scale (0: none), its number (the seed of its branches)
uniform vec4 uBird[${M.FLOCK.MAX}];     // the flock: x, y, scale (0: none), the wing beat -1..1
uniform vec2 uChaff;          // the two chaff layers' drift, each wrapped at 1024 of its cells
uniform vec2 uGust;           // the bar's gust: x, strength
uniform vec4 uA[${NA}];       // x, the body's middle y, scale, the stride's phase
uniform vec4 uB[${NA}];       // the stride's swing 0..1, (unused), the leap's pose 0..1, the horns' length
uniform vec4 uDust[${NA}];    // a landing's puff: x, y, age 0..1 (1: none), scale
out vec4 o;

const float PI = 3.14159265, TAU = 6.2831853;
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
// a tapered capsule: radius ra at a, rb at b
float sdCap(vec2 p, vec2 a, vec2 b, float ra, float rb) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h) - mix(ra, rb, h); }
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float cover(float d, float px) { return 1.0 - smoothstep(-px, px, d); }

// ---- the light: three moods, each its sky, its disc and its rim colour; uMood k + f crossfades k into k + 1
const vec3 SKY_LO[3] = vec3[3](vec3(0.5, 0.15, 0.035), vec3(0.2, 0.035, 0.022), vec3(0.005, 0.012, 0.038));
const vec3 SKY_MID[3] = vec3[3](vec3(0.09, 0.018, 0.006), vec3(0.04, 0.006, 0.014), vec3(0.001, 0.0025, 0.009));
const vec3 DISC_C[3] = vec3[3](vec3(1.0, 0.52, 0.15), vec3(0.65, 0.13, 0.035), vec3(0.62, 0.66, 0.72));
const vec3 DISC_P[3] = vec3[3](vec3(-0.55, -0.02, 0.38), vec3(-0.5, -0.36, 0.42), vec3(0.95, 0.52, 0.11));   // x, y, radius
const vec3 RIM_C[3] = vec3[3](vec3(1.0, 0.62, 0.22), vec3(0.95, 0.3, 0.1), vec3(0.45, 0.55, 0.75));
const float STARS[3] = float[3](0.0, 0.25, 1.0);
float moodW(int k) {
  float m = mod(uMood, 3.0), a = floor(m), f = m - a;
  int ia = int(a), ib = (ia + 1) % 3;
  return (k == ia ? 1.0 - f : 0.0) + (k == ib ? f : 0.0);
}
// the moods crossfade in Oklab (skill, section 4: mixing in RGB gives muddy middles); linear sRGB in and out
vec3 cbrt3(vec3 v) { return sign(v) * pow(abs(v), vec3(1.0 / 3.0)); }
vec3 toLab(vec3 c) {
  vec3 lms = cbrt3(mat3(0.4122214708, 0.2119034982, 0.0883024619, 0.5363325363, 0.6806995451, 0.2817188376, 0.0514459929, 0.1073969566, 0.6299787005) * c);
  return mat3(0.2104542553, 1.9779984951, 0.0259040371, 0.7936177850, -2.4285922050, 0.7827717662, -0.0040720468, 0.4505937099, -0.8086757660) * lms;
}
vec3 fromLab(vec3 L) {
  vec3 lms = mat3(1.0, 1.0, 1.0, 0.3963377774, -0.1055613458, -0.0894841775, 0.2158037573, -0.0638541728, -1.2914855480) * L;
  return max(mat3(4.0767416621, -1.2684380046, -0.0041960863, -3.3077115913, 2.6097574011, -0.7034186147, 0.2309699292, -0.3413193965, 1.7076147010) * (lms * lms * lms), 0.0);
}
vec3 rimC() { vec3 c = vec3(0.0); for (int k = 0; k < 3; k++) c += moodW(k) * toLab(RIM_C[k]); return fromLab(c); }
// how bright the sky is behind x: what lights a rim there (near the disc, strong; elsewhere a little)
float behind(float x) {
  float s = 0.0;
  for (int k = 0; k < 3; k++) { vec3 D = DISC_P[k]; s += moodW(k) * (0.18 + 0.82 * exp(-pow((x - D.x) / (0.55 + D.z), 2.0))) * (k == 2 ? 0.55 : 1.0); }
  return s;
}

vec3 sky(vec2 uv, float horizon) {
  vec3 col = vec3(0.0);
  float h = uv.y - horizon;
  for (int k = 0; k < 3; k++) {
    float wk = moodW(k);
    if (wk <= 0.0) continue;
    vec3 D = DISC_P[k];
    // true black above, the mid colour, the horizon's colour low down; brighter towards the disc
    vec3 c = mix(SKY_LO[k], SKY_MID[k], smoothstep(0.0, 0.42, h)) * (1.0 - smoothstep(0.35, 0.85, h));
    float dd = length(uv - D.xy);
    c *= 0.55 + 0.9 * exp(-dd * dd * 1.4);
    c += DISC_C[k] * 0.22 * exp(-max(0.0, dd - D.z) * 5.0) * (k == 2 ? 0.35 : 1.0);   // the glow round the disc
    // the disc: limb-darkened, its lower part hazier; the moon a flat pale face with a few grey seas
    float disc = cover(dd - D.z, 0.006);
    vec3 dc = DISC_C[k] * (k == 2 ? 0.7 + 0.3 * smoothstep(0.35, 0.75, fbm((uv - D.xy) * 18.0)) : 0.75 + 0.25 * (1.0 - smoothstep(0.0, 1.0, dd / D.z)));
    dc *= 1.0 - 0.35 * (1.0 - smoothstep(-0.15, 0.1, h)) * float(k != 2);
    c = mix(c, dc, disc);
    // stars, two pixels at least, only in the dark
    vec2 g = uv * 26.0, cell = floor(g), hh = hash22(cell + 11.0);
    if (hh.x < 0.09) {
      float sd = length(fract(g) - (0.2 + 0.6 * hh)) / 26.0 - 0.0045;
      float tw = 0.6 + 0.4 * sin(uTime * (1.0 + 3.0 * hh.y) + hh.x * 50.0);
      c += vec3(0.55, 0.6, 0.7) * 0.22 * tw * STARS[k] * cover(sd, 0.004) * smoothstep(0.15, 0.5, h) * (1.0 - disc);
    }
    col += wk * toLab(c);
  }
  return fromLab(col);
}

// ---- a baobab in its own units (its foot at 0, about 1 high): a fat bottle of a trunk, a flared foot, and a crown
// of crooked bare branches like roots in the air. mw: the thinnest a part may be (a pixel, in its units)
float baobab(vec2 p, float id, float mw) {
  float w = mix(0.19, 0.11, smoothstep(0.05, 0.62, p.y)) + 0.012 * sin(p.y * 23.0 + id);
  float d = max(abs(p.x) - w, max(-p.y, p.y - 0.62));
  d = smin(d, sdEll(p - vec2(0.0, 0.24), vec2(0.2, 0.26)), 0.05);
  d = smin(d, sdEll(p - vec2(0.0, 0.0), vec2(0.27, 0.045)), 0.05);   // the foot's flare
  for (int k = 0; k < 7; k++) {
    float fk = float(k), h = hash12(vec2(fk + 1.0, id * 3.7 + 1.0)), h2 = hash12(vec2(fk + 9.0, id + 2.0));
    float a = mix(0.3, 2.84, (fk + 0.6 * h) / 7.0);
    vec2 dir = normalize(vec2(cos(a), 0.7 * sin(a) + 0.2));
    vec2 b0 = vec2(0.08 * cos(a), 0.58), b1 = b0 + dir * (0.2 + 0.14 * h);
    vec2 b2 = b1 + rot(dir, (h2 - 0.5) * 1.3) * (0.12 + 0.08 * h2), b3 = b1 + vec2(0.03 * (h - 0.5), 0.09 + 0.06 * h2);
    d = smin(d, sdCap(p, b0, b1, max(mw, 0.05), max(mw, 0.027)), 0.03);
    d = min(d, min(sdCap(p, b1, b2, max(mw, 0.027), max(mw, 0.011)), sdCap(p, b1, b3, max(mw, 0.016), max(mw, 0.007))));
  }
  return d;
}
// a bird in its own units (about 2 across the wings): a small body and two wings, each bent at the wrist; f the wing
// beat, -1 down … 1 up
float bird(vec2 p, float f, float mw) {
  float d = sdEll(p, vec2(0.26, 0.085));
  for (int k = -1; k <= 1; k += 2) {
    float sd = float(k);
    vec2 wr = vec2(sd * 0.45, 0.1 + 0.32 * f), tip = vec2(sd * 0.95, -0.08 + 0.7 * f);
    d = min(d, min(sdCap(p, vec2(0.0, 0.02), wr, max(mw, 0.07), max(mw, 0.05)), sdCap(p, wr, tip, max(mw, 0.05), mw)));
  }
  return d;
}

// ---- one antelope in its own units (the body's middle at 0, facing +x, the hooves at y -${GROUND}): a springbok in
// side view. ph the stride's phase (turns), amp the swing, pw the leap's pose (legs tucked, back a little arched)
float leg(vec2 p, vec2 hip, float a1, float a2, float l1, float l2, float r0, float r1) {
  vec2 knee = hip + vec2(sin(a1), -cos(a1)) * l1, foot = knee + vec2(sin(a2), -cos(a2)) * l2;
  return min(sdCap(p, hip, knee, r0, r1), sdCap(p, knee, foot, r1, r1 * 0.8));
}
float antelope(vec2 p, float ph, float amp, float pw, float horn, float mw) {   // mw: the thinnest a part may be (a pixel, in its units)
  float T = TAU * ph, run = amp * (1.0 - pw);
  p.y -= 0.03 * run * sin(2.0 * T);          // the gallop's bob
  p = rot(p, -0.06 * run * sin(T + 0.6));     // and its rocking
  float arch = 0.18 * pw;
  vec2 pb = vec2(p.x, p.y + arch * p.x * p.x);   // the pronk arches the back: its ends drop
  float d = sdEll(pb - vec2(-0.02, 0.0), vec2(0.4, 0.13));
  d = smin(d, sdEll(pb - vec2(0.2, -0.025), vec2(0.19, 0.145)), 0.05);    // the deep chest
  d = smin(d, sdEll(pb - vec2(-0.25, 0.015), vec2(0.18, 0.14)), 0.05);   // the rump
  // the neck: up and forward running, low in the pronk; the head points down along it
  float na = mix(0.85, 0.6, pw) + 0.07 * run * sin(T + 1.8);
  vec2 n0 = vec2(0.3, 0.03 - arch * 0.09), n1 = n0 + 0.29 * vec2(cos(na), sin(na));
  d = smin(d, sdCap(p, n0, n1, 0.08, 0.045), 0.04);
  float ha = na - 1.35;
  vec2 hd = vec2(cos(ha), sin(ha)), up = vec2(-hd.y, hd.x);
  d = smin(d, sdCap(p, n1 - hd * 0.02, n1 + hd * 0.16, 0.055, 0.026), 0.025);
  // the ears, back from the crown; the horns, a lyre: up and back, the tips forward
  vec2 crown = n1 + up * 0.035;
  d = min(d, sdCap(p, crown - hd * 0.02, crown - hd * 0.1 + up * 0.05, max(mw, 0.02), max(mw, 0.008)));
  vec2 h0 = crown + hd * 0.02, h1 = h0 + (up * 0.16 - hd * 0.07) * horn, h2 = h1 + (up * 0.08 + hd * 0.045) * horn;
  d = min(d, min(sdCap(p, h0, h1, max(mw, 0.013), max(mw, 0.009)), sdCap(p, h1, h2, max(mw, 0.009), max(mw, 0.004))));
  // the tail, up a little at the run
  d = min(d, sdCap(p, vec2(-0.41, 0.06 - arch * 0.17), vec2(-0.48 - 0.02 * run, -0.03 - arch * 0.17 + 0.03 * run), max(mw, 0.022), max(mw, 0.01)));
  // the legs: a gallop (hind pair, then fore pair half a stride later, each pair a little apart), folded as they swing
  // forward; in the pronk tucked under the body, reaching out again only to land
  for (int j = 0; j < 4; j++) {
    bool fore = j >= 2;
    float off = fore ? (j == 2 ? 0.5 : 0.6) : (j == 0 ? 0.0 : 0.1), lt = T + TAU * off;
    // the run: the knee (fore) bends back and the hock (hind) forward as the leg swings through, never quite straight
    float sw = sin(lt), lift = max(0.0, cos(lt));
    float a1 = fore ? 0.5 * amp * sw + 0.08 : 0.45 * amp * sw - 0.18;
    float a2 = fore ? a1 - amp * (0.2 + 1.9 * lift * lift) : a1 + amp * (0.35 + 1.4 * lift);
    // the leap: the legs tucked under, the forelegs folded at the knee, the hind ones at the hock; out again to land
    float t1 = fore ? 0.95 : -0.6, t2 = fore ? -1.35 : 0.95;
    a1 = mix(a1, t1, pw); a2 = mix(a2, t2, pw);
    vec2 hip = fore ? vec2(0.22, -0.06 - arch * 0.02) : vec2(-0.26, -0.05 - arch * 0.03);
    float dl = fore ? leg(p, hip, a1, a2, 0.29, 0.3, 0.055, 0.03) : leg(p, hip, a1, a2, 0.3, 0.31, 0.08, 0.03);
    d = j == 0 || j == 2 ? smin(d, dl, 0.04) : min(d, dl);   // the far-side legs stand apart
  }
  return d;
}
// the herd's rows: lo..hi of uA, drawn over col; a halo of the light behind round each, a few pixels wide
vec3 herd(vec2 uv, float px, vec3 col, int lo, int hi) {
  vec3 rc = rimC();
  for (int i = lo; i < hi; i++) {
    vec4 A = uA[i], B = uB[i];
    vec2 p = (uv - A.xy) / A.z;
    p.x = -p.x;   // they run to the left (the user, 17 Dec)
    if (p.x < -0.75 || p.x > 0.85 || p.y < -0.8 || p.y > 0.7) continue;
    float qp = px / A.z, d = antelope(p, A.w, B.x, B.z, B.w, qp);
    float inside = cover(d, qp);
    if (inside <= 0.0) continue;
    float edge = inside * (1.0 - smoothstep(0.0, 1.6 * qp, -d));
    col = mix(col, vec3(0.006, 0.004, 0.003), inside);
    col += rc * 0.5 * behind(A.x) * edge * (0.35 + 0.65 * smoothstep(-0.25, 0.15, p.y));   // the backlit fur, most along the back
  }
  return col;
}

// ---- wheat: stalks in cells, each its seeded height and lean; the ear sways with the wind and the bar's gust, and
// glows gold when the light is behind it. off: the layer's scroll; dx: its cell width; top: where the ears are;
// sz: the ear's size; lit: how much of the light comes through
vec3 wheat(vec2 uv, float px, vec3 col, float off, float dx, float top, float tv, float sz, float lit, float lid) {
  vec3 rc = rimC();
  float X = uv.x + off, c0 = floor(X / dx);
  for (int r = 0; r < 3; r++) {   // three staggered rows in each layer, the back ones lower, so it is thick
    float fr = float(r);
    for (int j = -1; j <= 1; j++) {
      float cc = c0 + float(j), id = mod(cc, ${CELLS}.0);
      vec2 h = hash22(vec2(id, lid * 7.0 + fr * 3.0 + 1.0)), h2 = hash22(vec2(id + 0.5, lid * 5.0 + fr * 11.0 + 2.0));
      float bx = (cc + 0.1 + 0.8 * h.x) * dx - off;   // the stalk's foot, on screen
      float ty = top + tv * (h.y - 0.5) - fr * tv * 0.55;
      float ssz = sz * (0.8 + 0.4 * h2.x) * (1.0 - 0.12 * fr);
      // the sway: a slow wave along the field, the bar's gust rolling through (it bends the wheat to the left, the way it rolls), a lean of its own
      float sway = uSway * (sin(uTime * 1.4 + id * 0.73 + lid + fr) + 0.5 * sin(uTime * 2.3 + id * 1.9)) - uGust.y * exp(-pow((bx - uGust.x) / 0.35, 2.0)) + 0.025 * (h.x - 0.5);
      vec2 tip = vec2(bx + sway * 0.6, ty), mid = vec2(bx + sway * 0.2, ty - 0.25);
      vec2 base = vec2(bx, -1.3);
      float ds = min(sdSeg(uv, base, mid), sdSeg(uv, mid, tip)) - max(px, ssz * 0.045);   // two pixels wide at least (skill, section 3)
      // the ear nods over (ripe), downwind, more in the wind: it hangs from the top of the stalk. The wind blows
      // right to left, with the gust and the herd, so the ears hang to the left (sway < 0 is downwind)
      vec2 dir = normalize(tip - mid);
      vec2 ed = rot(dir, 0.25 + 0.9 * h2.y + 3.0 * max(0.0, -sway));
      vec2 nr = vec2(-ed.y, ed.x), ec = tip + ed * ssz * 0.55, e = uv - ec;
      vec2 q = vec2(dot(e, ed), dot(e, nr));
      float grains = 1.0 + 0.25 * sin(q.x / ssz * 24.0 + h.x * 6.0);
      float de = sdEll(q, vec2(ssz * 0.6, ssz * 0.16 * grains * (1.0 - 0.3 * smoothstep(0.0, ssz * 0.6, q.x))));
      // the awns: whiskers from the ear, on along its line
      vec2 at = ec + ed * ssz * 0.45;
      float da = min(sdSeg(uv, at, at + ed * ssz * 0.8), min(sdSeg(uv, at - ed * ssz * 0.5, at + rot(ed, 0.3) * ssz * 0.6), sdSeg(uv, at - ed * ssz * 0.5, at + rot(ed, -0.3) * ssz * 0.6))) - max(px, ssz * 0.012);
      float cs = cover(ds, px), ce = cover(min(de, da), px);
      float glow = lit * behind(bx) * (0.55 + 0.45 * h2.x) * (1.0 - 0.3 * fr);
      col = mix(col, vec3(0.006, 0.0045, 0.002), max(cs, ce));
      col += rc * glow * 0.05 * cs * smoothstep(ty - 0.35, ty, uv.y);   // the stalk's edge, faint, up near the ear
      // the ear's glow: its rim brightest, the light through it
      float rim = cover(de, px) * (1.0 - smoothstep(0.0, 1.5 * px, -de));
      col += rc * glow * (0.06 * cover(de, px) + 0.3 * rim + 0.14 * cover(da, px));
    }
  }
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y * 2.0 * uFit;   // ±1 high, ±16/9 wide (fitted)
  float px = 2.0 * uFit / uRes.y;
  const float HZ = -0.2;   // the horizon
  vec3 rc = rimC();

  vec3 col = sky(uv, HZ);
  // the birds, crossing the sky
  for (int i = 0; i < ${M.FLOCK.MAX}; i++) {
    vec4 Bd = uBird[i];
    if (Bd.z <= 0.0) continue;
    vec2 p = (uv - Bd.xy) / Bd.z;
    if (abs(p.x) > 1.2 || abs(p.y) > 1.0) continue;
    col = mix(col, vec3(0.006, 0.004, 0.003), cover(bird(p, Bd.w, px / Bd.z), px / Bd.z));
  }
  // low hills, far off, a little lighter than the field (the air between)
  float hill = HZ + 0.035 + 0.06 * fbm(vec2((uv.x + uOff.w) * 0.9, 3.0));
  vec3 skyLo = vec3(0.0); for (int k = 0; k < 3; k++) skyLo += moodW(k) * toLab(SKY_LO[k]); skyLo = fromLab(skyLo);
  col = mix(col, skyLo * 0.22, cover(uv.y - hill, px));
  // the far field: below the horizon, rows of wheat too far to see a stalk, gold where the light comes through
  if (uv.y < HZ) {
    float dpt = clamp((HZ - uv.y) / 0.6, 0.0, 1.0);
    float rows = fbm(vec2((uv.x + uOff.x) * mix(9.0, 3.0, dpt), uv.y * 38.0));
    vec3 field = mix(skyLo * 0.16, vec3(0.004, 0.003, 0.002), smoothstep(0.0, 0.35, dpt));
    field += rc * 0.09 * behind(uv.x) * smoothstep(0.45, 0.8, rows) * (1.0 - dpt);
    field += rc * 0.012 * behind(uv.x) * (1.0 - smoothstep(0.0, 1.0, dpt));
    col = mix(col, field, cover(uv.y - HZ, px));
  }
  // the baobab, at the far edge of the field, the light's rim round it
  if (uTree.z > 0.0) {
    vec2 p = (uv - uTree.xy) / uTree.z;
    if (abs(p.x) < 0.8 && p.y > -0.1 && p.y < 1.15) {
      float qp = px / uTree.z, d = baobab(p, uTree.w, qp), inside = cover(d, qp);
      col = mix(col, mix(vec3(0.006, 0.004, 0.003), skyLo * 0.18, 0.15), inside);
      col += rc * 0.35 * behind(uTree.x) * inside * (1.0 - smoothstep(0.0, 1.6 * qp, -d));
    }
  }
  // the far row, then the middle wheat over its legs
  col = herd(uv, px, col, 0, ${NFAR});
  col = wheat(uv, px, col, uOff.y, ${LAYERS.MID.dx}, -0.2, 0.05, 0.026, 0.6, 1.0);
  // the near row
  col = herd(uv, px, col, ${NFAR}, ${NA});
  // dust from the landings: a puff at the hooves, lit from behind, spreading and settling
  for (int i = 0; i < ${NA}; i++) {
    vec4 D = uDust[i];
    if (D.z >= 1.0) continue;
    vec2 p = uv - D.xy;
    float R = D.w * ${M.DUST.R} * (0.45 + 0.9 * D.z);
    if (abs(p.x) > R * 1.6 || abs(p.y) > R * 1.2) continue;
    float cloud = (1.0 - smoothstep(0.3, 1.0, length(p / vec2(R * 1.5, R * 0.8)))) * (0.55 + 0.45 * fbm(p / R * 2.5 + D.x * 3.0 + uTime * 0.3));
    col = mix(col, rc * 0.32 * behind(D.x) + vec3(0.01, 0.007, 0.004), cloud * 0.6 * (1.0 - D.z) * (1.0 - D.z));
  }
  // the front wheat, tall and close: over the near row's legs, down to the bottom of the frame
  col = wheat(uv, px, col, uOff.z, ${LAYERS.FRONT.dx}, -0.42, 0.08, 0.042, 1.0, 2.0);
  col = wheat(uv, px, col, uOffNear, ${LAYERS.NEAR.dx}, -0.76, 0.12, 0.075, 0.8, 3.0);
  // chaff in the air: specks drifting on the wind, glinting in the light; the highs bring more
  for (int l = 0; l < 2; l++) {
    float fl = float(l), dens = l == 0 ? ${CHAFF[0].dens.toFixed(1)} : ${CHAFF[1].dens.toFixed(1)};
    vec2 g = vec2((uv.x + (l == 0 ? uChaff.x : uChaff.y)) * dens, (uv.y + 0.03 * sin(uTime * 0.9 + uv.x * 3.0 + fl)) * dens);
    vec2 cell = floor(g), h = hash22(vec2(mod(cell.x, 1024.0), cell.y) + fl * 41.0);
    if (h.x < 0.05 + 0.25 * uHighs) {
      float sd = length(fract(g) - (0.2 + 0.6 * h)) / dens - mix(0.0055, 0.004, fl);
      float tw = 0.5 + 0.5 * sin(uTime * (3.0 + 5.0 * h.y) + h.x * 40.0);
      col += rc * (0.12 + 0.2 * uHighs) * tw * behind(uv.x) * cover(sd, px) * (1.0 - smoothstep(0.1, 0.5, uv.y));
    }
  }
  // the frame's edges a little darker
  col *= 1.0 - 0.3 * smoothstep(1.2, 2.2, length(uv * vec2(0.75, 1.0)));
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
  // a soft clip above 0.8: the sun's disc and the brightest rims roll off, the colours keep their hue
  c = mix(c, 0.8 + 0.2 * (1.0 - exp(-(c - 0.8) / 0.2)), step(0.8, c));
  c = srgb(c) * uOpacity;
  c += (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0;   // ±0.5/255: no banding
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const wrapOf = L => (L.wrap ? L.wrap : L.dx * CELLS);

export function createScene() {
  let gl = null, W = 0, H = 0, progs = null, T = null, floatOk = false, scale = 0.5;
  const U = { tree: new Float32Array(4), bird: new Float32Array(4 * M.FLOCK.MAX), a: new Float32Array(4 * NA), b: new Float32Array(4 * NA), dust: new Float32Array(4 * NA) };
  const st = {
    seed: 1, scenery: null, herd: [], gait: [], pronk: [], dust: [], order: [], next: 0, onset: M.onsetCreate(), prevBeats: null, lastT: null, act: 0,
    scroll: { far: 0, mid: 0, front: 0, near: 0, hills: 0, chaff0: 0, chaff1: 0 }, kickN: 0, pending: 0,
    triggerLog: [], triggerEnv: [0], frames: 0, metrics: {}, view: null,
    kicks: 0, kicksFromEnergy: 0, leaps: 0, landings: 0, herdLeaps: 0, triggerLeaps: 0, liftPeak: 0, airPeak: 0, moodTurns: 0, section: 0,
  };

  function compile(fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS_FULL], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); gl.deleteProgram(p); throw new Error('41 antelope run shader: ' + log); }
      gl.attachShader(p, s); gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error('41 antelope run link: ' + log); }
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
    if (!ok) { gl.deleteFramebuffer(f); gl.deleteTexture(t); throw new Error(`41 antelope run: framebuffer ${w}x${h} incomplete`); }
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
    st.herd = M.herdOf(st.seed);
    st.gait = st.herd.map(M.gaitCreate); st.pronk = st.herd.map(M.pronkCreate); st.dust = st.herd.map(() => null);
    st.order = M.leapOrder(st.seed); st.next = 0; st.scenery = M.sceneryCreate(st.seed); st.onset = M.onsetCreate();
    st.prevBeats = null; st.lastT = null; st.kickN = 0; st.pending = 0;
  }
  // n antelopes leap, the next on the ground in the herd's order (one airborne is passed over)
  function leap(n, h, durS) {
    let started = 0;
    for (let tries = 0; tries < NA && started < n; tries++) {
      const i = st.order[st.next]; st.next = (st.next + 1) % NA;
      if (M.pronkStart(st.pronk[i], h, durS)) { started++; st.leaps++; }
    }
    return started;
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
    const b = Number.isFinite(beats) ? beats : 0;
    const dB = st.prevBeats === null ? 0 : b - st.prevBeats;
    const jumped = st.prevBeats !== null && !(dB >= 0 && dB <= 4);
    const w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    const E = energy || { kick: 0, level: 0, bands: {} }, bands = E.bands || {};
    const level = Number.isFinite(E.level) ? E.level : 0;
    const bass = M.clamp01(((bands.sub || 0) + (bands.kick || 0)) / 2), highs = M.clamp01(((bands.presence || 0) + (bands.air || 0)) / 2);
    st.act += (M.clamp01(w + (1 - w) * level * 1.6) - st.act) * (1 - Math.exp(-dt / 0.8));
    const BT = M.beatTerms(ctl.beatGain);
    const bps = (Number.isFinite(bpm) && bpm > 0 ? bpm : 120) / 60;
    const sec = M.sectionOf(b, bpb), mood = M.moodOf(b, bpb);
    const moodNow = Number.isFinite(ctl.qaMood) ? ctl.qaMood : mood;   // ?qaMood= holds it, the metrics too (review #548)
    if (sec !== st.section) { st.section = sec; st.moodTurns++; }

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
    const dur = M.pronkDur(bpm);
    if (nk > 0 || fromEnergy) {
      const k = nk > 0 ? Math.floor(b + 1e-6) : st.kickN;
      st.kickN++;
      const n = M.leapPlan(ctl.leap, k, bpb);
      if (amp > 0 && n > 0) { leap(n, M.PRONK.H * amp, dur); if (n >= NA) st.herdLeaps++; }
    }
    // the button: the whole herd, now
    if (st.pending > 0) { st.pending = 0; leap(NA, M.PRONK.H, dur); st.triggerLeaps++; st.triggerEnv[0] = 1; }
    st.triggerEnv[0] *= Math.exp(-dt / 0.3);

    // the run: strides, the ground going by, the leaps and their landings' dust
    const speed = M.scrollSpeed(bps, st.act);
    const sc = st.scroll, step = (k, L) => { sc[k] = (sc[k] - speed * L.f * dt) % wrapOf(L); };
    step('far', LAYERS.FAR); step('mid', LAYERS.MID); step('front', LAYERS.FRONT); step('near', LAYERS.NEAR); step('hills', LAYERS.HILLS);
    // the chaff: with the front wheat and a drift on the wind, each layer wrapped at a whole 1024 of its cells
    CHAFF.forEach((C, l) => { sc['chaff' + l] = (sc['chaff' + l] - (speed * LAYERS.FRONT.f * C.f + C.drift) * dt) % (CELLS / C.dens); });
    M.sceneryStep(st.scenery, dt, speed);
    const tree = st.scenery.tree, birds = M.birdsOf(st.scenery.flock, b);
    U.tree.set(tree ? [tree.x, M.TREE.BASE, tree.s, tree.id + 1] : [0, 0, 0, 0]);
    U.bird.fill(0); birds.slice(0, M.FLOCK.MAX).forEach((d, k) => U.bird.set([d.x, d.y, d.s, d.flap], 4 * k));
    let air = 0;
    st.herd.forEach((a, i) => {
      M.gaitStep(st.gait[i], dt, bps, st.act);
      const x = a.x0 + M.driftOf(b, bpb, a);
      if (M.pronkStep(st.pronk[i], dt)) { st.landings++; st.dust[i] = { x, y: a.ground + 0.04 * a.s, s: a.s, depth: a.depth, t0: tNow }; }
      const D = st.dust[i];
      if (D) { D.x += speed * D.depth * dt; if (M.dustK(tNow, D.t0) >= 1) st.dust[i] = null; }
      // ?qaPronk= (0..1 of the way through a leap): the whole herd held there, for stills of the pronk
      const pp = Number.isFinite(ctl.qaPronk) ? M.pronkPose({ t: M.clamp01(ctl.qaPronk) * 0.999, dur: 1, h: M.PRONK.H }) : M.pronkPose(st.pronk[i]);
      st.liftPeak = Math.max(st.liftPeak, pp.lift);
      if (!M.onGround(st.pronk[i])) air++;
      U.a.set([x, a.ground + (GROUND + pp.lift) * a.s, a.s, st.gait[i].ph % 1], 4 * i);
      U.b.set([st.gait[i].amp, 0, pp.w, a.horns], 4 * i);
      U.dust.set(st.dust[i] ? [st.dust[i].x, st.dust[i].y, M.dustK(tNow, st.dust[i].t0), st.dust[i].s] : [0, 0, 1, 0], 4 * i);
    });
    st.airPeak = Math.max(st.airPeak, air);
    const sway = M.windSway(ctl.wind), gust = M.gustAmp(ctl.wind, bass) * (0.4 + 0.6 * st.act);
    st.prevBeats = b;

    // ======================= draw
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f); gl.viewport(0, 0, T.scene.w, T.scene.h);
    const sp = progs.scene, su = sp.u; gl.useProgram(sp.p);
    gl.uniform2f(su.uRes, T.scene.w, T.scene.h);
    gl.uniform1f(su.uFit, Math.max(1, (16 / 9) / (T.scene.w / T.scene.h)));
    gl.uniform1f(su.uTime, tNow % 600);
    gl.uniform1f(su.uMood, moodNow);
    gl.uniform2f(su.uChaff, sc.chaff0, sc.chaff1);
    gl.uniform4fv(su.uTree, U.tree); gl.uniform4fv(su.uBird, U.bird);
    gl.uniform1f(su.uSway, sway); gl.uniform1f(su.uHighs, highs);
    gl.uniform4f(su.uOff, sc.far, sc.mid, sc.front, sc.hills); gl.uniform1f(su.uOffNear, sc.near);
    gl.uniform2f(su.uGust, M.gustX(b, bpb), gust);
    gl.uniform4fv(su.uA, U.a); gl.uniform4fv(su.uB, U.b); gl.uniform4fv(su.uDust, U.dust);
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
    st.view = { bar: Math.floor(b / bpb), beats: b, herd: NA, air, xs: st.herd.map((a, i) => U.a[4 * i]), floatTargets: floatOk, render: [T.scene.w, T.scene.h], canvas: [fw, fh] };
    st.metrics = { act: st.act, w, kicks: st.kicks, kicksFromEnergy: st.kicksFromEnergy, leaps: st.leaps, landings: st.landings, herdLeaps: st.herdLeaps,
      triggerLeaps: st.triggerLeaps, air, airPeak: st.airPeak, liftPeak: st.liftPeak, speed, strideHz: M.GAIT.STRIDES_PER_BEAT * bps * M.lerp(M.GAIT.WALK, 1, st.act),
      plan: M.leapPlan(ctl.leap, 1, bpb), sway, gust, bass, highs, mood: moodNow, section: sec, moodTurns: st.moodTurns, herd: NA, trees: st.scenery.trees, flocks: st.scenery.flocks, treeX: tree ? tree.x : null, birds: birds.length,
      beat: { g: BT.g, kick: BT.kick, now: amp } };
  }

  return {
    id: '41-antelope-run', title: '41 · Antelope Run',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger(name) { return name === 'herdLeap' ? press(1) : false; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get triggerLog() { return st.triggerLog; }, get triggerEnv() { return st.triggerEnv; },
      get frames() { return st.frames; }, get renderScale() { return scale; } },
  };
}

// the #85 manifest: macros, triggers, detail inputs (the host reads the same lists)
export const MACROS = [
  { slot: 'macro1', name: 'leap', label: 'leap: one a bar … two a kick … the whole herd', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'wind', label: 'wind: still … a gale', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'intensity', label: 'intensity', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'herdLeap', label: 'the herd leaps', key: 'Z', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
// controls (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md; host/map.js reads it): beat first, then the ranges, then the button
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  { name: 'leap', label: 'leap', kind: 'range', default: 0.5 },
  { name: 'wind', label: 'wind', kind: 'range', default: 0.5 },
  { name: 'intensity', label: 'intensity', kind: 'range', default: 0.5 },
  { name: 'herdLeap', label: 'the herd leaps', kind: 'action' },
];
export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.5, min: 0.25, max: 1 },
];
// macro 3 → the light (0.6 … 1.4 ×; 1 at the default 0.5)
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
  title: '41 · Antelope Run', hudName: '41 antelope run', surface: 'field',
  theme: { text: '#f0dcc0', h3: '#e0702a', label: '#d9a441', border: '#2a1a10', button: '#0d0806', on: '#2a1608', onBorder: '#e0702a', link: '#d9a441' },
  drop: [16, 0], lanes: ['kick'], knobs: { leap: 2, wind: 3 }, macroAliases: ['leap', 'wind'], detail: [],
  // ?qaMood= (0..3): the light held at sunset (0), dusk (1) or moonlight (2); ?qaPronk= (0..1): the whole herd held
  // that far through a leap: for stills and the box's variants
  setup({ num }) {
    const qm = num('qaMood', 0, 3), qp = num('qaPronk', 0, 1);
    return () => ({ qaMood: Number.isFinite(qm) ? qm : undefined, qaPronk: Number.isFinite(qp) ? qp : undefined });
  },
  hud: (m, v) => ` · ${['sunset', 'dusk', 'moonlight'][Math.floor(m.mood) % 3]} · leaps ${m.leaps} · in the air ${v.air} · beat ${m.w.toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get herd() {
      const m = S.metrics || {}, v = S.view || {};
      return { act: m.act, w: m.w, kicks: m.kicks, kicksFromEnergy: m.kicksFromEnergy, leaps: m.leaps, landings: m.landings, herdLeaps: m.herdLeaps,
        triggerLeaps: m.triggerLeaps, air: m.air, airPeak: m.airPeak, liftPeak: m.liftPeak, speed: m.speed, strideHz: m.strideHz, plan: m.plan,
        sway: m.sway, gust: m.gust, mood: m.mood, trees: m.trees, flocks: m.flocks, birds: m.birds, section: m.section, moodTurns: m.moodTurns, herd: m.herd, beats: v.beats,
        knobs: knobsOf(params, ['leap', 'wind']), controls: state.ctlNow };
    },
    comfort: { LIFT_MAX: M.PRONK.H_CAP, SWAY_MAX: M.WIND.SWAY[2] },
  }),
};
