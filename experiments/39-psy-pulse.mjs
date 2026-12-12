// 39 · Psy Pulse: the scene as a #85 module (init / resize / frame / press / release / dispose / reset, qa), hosted
// by scene-host.js with no page of its own: scene.html?s=39-psy-pulse. Its adapter is the HOST export at the end.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1; in full in the pull request):
//   reference  a night festival under UV light, seen from the crowd looking up: lasers and wide light fans sweeping a
//              hazy indigo sky above dark silhouettes, a glowing radial disc hanging in the middle
//   palette    background deep indigo #08102E, silhouettes true black; washes hot magenta #F41E8C and cobalt #288CFF;
//              accent acid green #5CFF2E only in laser lines (cyan #2EE6FF its partner); amber #FFB82E rare and small
//   light      four emitters on the bottom edge throw beams up through haze; the disc's rims and spokes glow. Beams,
//              emitters and rims are the bright things; the sky stays mid-dark; silhouettes black with a coloured rim
//   motion     beat: the fans get an angular kick and swing back with inertia, a ring ripples off the disc; bar: the
//              wash breathes magenta to cobalt, green and cyan lasers trade dominance every two beats; section (16
//              bars): the frame moves between "portal" (disc large, beams faint) and "open sky" (fans wide, disc
//              small) with a small amber bloom at the turn
//   kick       the fans' angular velocity, a local flare at each emitter, one ring off the disc; the snare steps the
//              crossing lasers to new angles. No beat: beams drift, the disc turns, haze drifts, the wash breathes on
//              the energy envelope
// Knobs: beat 1 (the host's), swing 2 (a nod … wide sweeps), haze 3 (a clear night … thick fog), disc 4 (small, 24
// spokes … large, 48). Buttons (controls stage 2, in this order): 1 "turn" the next section starts now; 2 "pulse" a kick
// by hand (the fans swing, the emitters flare, a ring leaves the disc); 3 "freeze" (hold) the beams keep their angles.
// Drawing: one 2D pass (sky, haze, disc, beams, lasers, silhouettes, emitters as distance fields) into a float target
// at the render scale, a 6-level bloom chain (13-tap down, tent up), then the final pass (a soft clip, sRGB by hand, ±0.5/255 dither).
import * as M from './39-psy-pulse-math.mjs';

const VS_FULL = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const NE = M.EMITTERS.length, NR = M.RING.MAX, NS = M.OUTSKIRTS.length, NG = M.GNOME_X.length, NB = M.VULTURE.MAX, NP = M.PUFF.MAX, NK = M.SKY_STOPS.length;
const SCENE_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uFit, uTime, uHaze, uWash, uTurn, uGreen, uBeams, uLasers, uSpin, uSpin2, uBreath, uKick, uHue, uSpokes, uSeed, uLevel;
uniform vec3 uSky, uMag, uCob, uGrn, uCyn, uAmb, uStar;
uniform vec4 uEmit[${NE}];   // x, y, flare, -
uniform vec4 uFan[${NE}];    // cobalt beam, magenta beam, laser A, laser B (angles from straight up)
uniform vec4 uDisc;          // x, y, radius, -
uniform vec4 uDrift;         // the haze's drift: the field (xy), the cloud in it (zw); see M.hazeDrift
uniform vec4 uRing[${NR}];   // radius, alpha
uniform vec3 uSkyOk[${NK}];  // the sky's cyclic palette, in Oklab
uniform vec4 uSway[${NS}];   // per tree / mushroom: bend, squash, glint, -
uniform vec4 uGnome[${NG}];  // x, lift, squash, facing * scale
uniform vec4 uGnomeK[${NG}]; // air (arms up), -, -, -
uniform vec4 uBird[${NB}];   // x, y, wing (-1 down … 1 up), bank
uniform vec4 uBirdK[${NB}];  // heading * scale (0: no bird), -, -, -
uniform vec4 uPuff[${NP}];   // x, y, radius, alpha (0: no puff)
uniform vec4 uPuffK[${NP}];  // its own noise offset, age 0..1, tint 0..5, -
out vec4 o;

const float PI = 3.14159265;
// uTime is wrapped at ${M.TIME.WRAP_S} s; a rate on this grid (a whole number of turns per wrap) does not jump at the wrap
const float W0 = ${M.TIME_W0.toFixed(10)};
float wrapRate(float w) { return W0 * max(1.0, floor(w / W0 + 0.5)); }
// Dave Hoskins' hash (no sin: the same on every GPU)
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.1; a *= 0.5; } return s; }
float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float sdSeg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
vec2 dirOf(float a) { return vec2(sin(a), cos(a)); }
// magenta and cobalt mixed in Oklab (Björn Ottosson's matrices): an RGB mix of the two gives a muddy violet middle
vec3 toOklab(vec3 c) {
  vec3 l = mat3(0.4122214708, 0.2119034982, 0.0883024619, 0.5363325363, 0.6806995451, 0.2817188376, 0.0514459929, 0.1073969566, 0.6299787005) * c;
  l = pow(max(l, 0.0), vec3(1.0 / 3.0));
  return mat3(0.2104542553, 1.9779984951, 0.0259040371, 0.7936177850, -2.4285922050, 0.7827717662, -0.0040720468, 0.4505937099, -0.8086757660) * l;
}
vec3 fromOklab(vec3 c) {
  vec3 l = mat3(1.0, 1.0, 1.0, 0.3963377774, -0.1055613458, -0.0894841775, 0.2158037573, -0.0638541728, -1.2914855480) * c;
  return mat3(4.0767416621, -1.2684380046, -0.0041960863, -3.3077115913, 2.6097574011, -0.7034186147, 0.2309699292, -0.3413193965, 1.7076147010) * (l * l * l);
}
vec3 washMix(float t) { return max(fromOklab(mix(toOklab(uMag), toOklab(uCob), clamp(t, 0.0, 1.0))), 0.0); }

// a mushroom standing at \`at\`, scale s: a stem and a cap (the upper half of an ellipse, half-height capH)
// bend (the sway, as a shear growing with height) and squash (the kick: the cap flattens and widens, the stem sinks)
float sdMushroom(vec2 p, vec2 at, float s, float stemW, float capH, vec4 sw) {
  float hy = max(p.y - at.y, 0.0) / (0.2 * s);
  p.x -= sw.x * 0.2 * s * hy * hy;
  float sq = sw.y, sh = 1.0 - 0.3 * sq;
  float stem = sdBox(p - at - vec2(0.0, 0.07 * s * sh), vec2(stemW * s * (1.0 + 0.2 * sq), 0.07 * s * sh)) - 0.004;
  vec2 cq = (p - at - vec2(0.0, 0.13 * s * sh)) / (vec2(0.12 * (1.0 + 0.22 * sq), capH * (1.0 - 0.35 * sq)) * s);
  float cap = max((length(cq) - 1.0) * capH * (1.0 - 0.35 * sq) * s, -(p.y - at.y - 0.12 * s * sh));
  return min(stem, cap);
}
float sdTri(vec2 p, vec2 p0, vec2 p1, vec2 p2) {   // Inigo Quilez's triangle
  vec2 e0 = p1 - p0, e1 = p2 - p1, e2 = p0 - p2, v0 = p - p0, v1 = p - p1, v2 = p - p2;
  vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0), pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0), pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
  float sg = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(min(vec2(dot(pq0, pq0), sg * (v0.x * e0.y - v0.y * e0.x)), vec2(dot(pq1, pq1), sg * (v1.x * e1.y - v1.y * e1.x))), vec2(dot(pq2, pq2), sg * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}
float groundY(float x) { return ${M.GROUND_Y.toFixed(3)} - 0.015 + 0.035 * smoothstep(-0.2, 1.0, sin(x * 4.6 + 1.9)) + 0.008 * sin(x * 13.0); }
// where mushroom i (0..5 of the six) stands, and its scale: two in the stand on the left, two on the rocks, two small
// ones on the ground between the emitters
vec3 mushAt(int i, float xr) {
  if (i == 0) return vec3(-xr + 0.12, ${M.GROUND_Y.toFixed(3)} - 0.01, 0.9);
  if (i == 1) return vec3(-xr + 0.25, ${M.GROUND_Y.toFixed(3)} - 0.01, 0.6);
  if (i == 2) return vec3(xr - 0.5, -0.45, 1.0);
  if (i == 3) return vec3(xr - 0.75, -0.655, 0.7);
  if (i == 4) return vec3(-0.92, groundY(-0.92) - 0.01, 0.5);
  return vec3(0.42, groundY(0.42) - 0.01, 0.45);
}
// a gnome of our own: round body, a head with a nose, a beard, a tall pointed hat that bends back; feet; arms up in
// the air. Its own units: 1 is its height (0.22 of the frame's half-height at scale 1, about 60 px at 960x540)
float sdGnome(vec2 p, float face, float sq, float air) {
  p.x *= face;
  vec2 b = (p - vec2(0.0, 0.22 * (1.0 - 0.25 * sq))) / vec2(1.0 + 0.18 * sq, 1.0 - 0.25 * sq);
  float d = length(b / vec2(1.1, 1.0)) - 0.22;                                             // the round body
  d = smin(d, length((p - vec2(0.02, 0.47)) / vec2(1.0, 1.1)) - 0.11, 0.05);                // the head
  d = min(d, length(p - vec2(0.135, 0.48)) - 0.05);                                        // the nose
  d = smin(d, sdTri(p, vec2(-0.02, 0.47), vec2(0.15, 0.44), vec2(0.07, 0.2)) - 0.025, 0.03); // the beard
  d = min(d, sdTri(p, vec2(-0.16, 0.54), vec2(0.16, 0.56), vec2(-0.13 - 0.05 * air, 0.95)) - 0.012);   // the hat
  d = min(d, sdBox(p - vec2(0.0, 0.555), vec2(0.18, 0.018)) - 0.01);                       // its brim
  d = min(d, length((p - vec2(-0.09, 0.03)) / vec2(1.4, 0.8)) - 0.05);                     // the feet
  d = min(d, length((p - vec2(0.11, 0.03)) / vec2(1.4, 0.8)) - 0.05);
  d = min(d, sdSeg(p, vec2(-0.15, 0.28), vec2(-0.3, 0.3 + 0.18 * air)) - 0.035);           // the arms
  d = min(d, sdSeg(p, vec2(0.15, 0.28), vec2(0.3, 0.3 + 0.18 * air)) - 0.035);
  return d;
}
// a vulture seen from below as it soars: broad wings with a dihedral, fingered tips, a short fanned tail, a small
// head to the heading side. Its own units: 1 is half its span
float sdVulture(vec2 p, float wing, float dir) {
  float ax = abs(p.x);
  vec2 q = vec2(ax, p.y);
  float yt = 0.1 + 0.3 * wing, ym = 0.04 + 0.12 * wing;                                     // the wrist and the tip
  // the wing: broad at the body, a straight trailing edge, the leading edge bowed forward at the wrist
  float d = sdSeg(q, vec2(0.0, 0.0), vec2(0.48, ym)) - mix(0.2, 0.15, clamp(ax * 2.0, 0.0, 1.0));
  d = smin(d, sdSeg(q, vec2(0.48, ym), vec2(0.8, yt)) - 0.12, 0.06);
  for (int k = 0; k < 4; k++) {                                                            // the fingers, spread
    float a = 0.55 - 0.32 * float(k), y0 = yt + 0.04 - 0.05 * float(k);
    d = min(d, sdSeg(q, vec2(0.8, y0), vec2(0.8, y0) + 0.24 * vec2(cos(a), sin(a))) - 0.04);
  }
  d = smin(d, length((p - vec2(0.0, -0.04)) / vec2(1.0, 1.4)) - 0.15, 0.05);               // the body
  d = min(d, sdTri(p, vec2(-0.13, -0.14), vec2(0.13, -0.14), vec2(0.0, -0.42)) - 0.05);   // the tail, fanned
  d = smin(d, length(p - vec2(0.1 * dir, 0.2)) - 0.075, 0.03);                             // the bare head
  return d;
}

// the silhouettes, as one distance (negative inside): a ground band with a low plinth under each emitter, the gnomes
// on it, a tree and a stand of mushrooms on the left, two small mushrooms between the emitters, and on the right
// stepped rocks carrying two mushrooms and a forked branch. Our own shapes. Trees and mushrooms sway (uSway).
float land(vec2 p, float xr) {
  // the ground rolls in low mounds between the emitters (the plinths sit in the dips)
  float d = p.y - groundY(p.x);
  for (int i = 0; i < ${NE}; i++) d = min(d, sdBox(p - vec2(uEmit[i].x, ${M.GROUND_Y.toFixed(3)}), vec2(0.06, 0.026)) - 0.01);
  for (int m = 0; m < 6; m++) {
    vec3 at = mushAt(m, xr);
    if (abs(p.x - at.x) > 0.3 * at.z + 0.06 || p.y - at.y > 0.32 * at.z) continue;
    d = min(d, sdMushroom(p, at.xy, at.z, m < 2 ? 0.02 : 0.022, m < 2 ? 0.08 : 0.085, uSway[2 + m]));
  }
  // the gnomes: they stand on the ground and hop (uGnome: x, lift, squash, facing * scale)
  for (int g = 0; g < ${NG}; g++) {
    vec4 G = uGnome[g]; float sc = abs(G.w) * 0.22;
    vec2 gp = (p - vec2(G.x, groundY(G.x) - 0.006 + G.y)) / sc;
    if (abs(gp.x) > 0.6 || gp.y < -0.2 || gp.y > 1.1) continue;
    d = min(d, sdGnome(gp, sign(G.w), G.z, uGnomeK[g].x) * sc);
  }
  float rocks = sdBox(p - vec2(xr - 0.13, -0.45), vec2(0.2, 0.43)) - 0.02;
  rocks = smin(rocks, sdBox(p - vec2(xr - 0.42, -0.66), vec2(0.17, 0.2)) - 0.015, 0.03);
  rocks = smin(rocks, sdBox(p - vec2(xr - 0.66, -0.74), vec2(0.12, 0.08)) - 0.012, 0.03);
  d = min(d, rocks);
  // the forked branch on the top rock, bending from its foot (uSway[0])
  {
    vec2 b0 = vec2(xr - 0.2, -0.05), q = p; float hy = max(q.y - b0.y, 0.0) / 0.5;
    q.x -= uSway[0].x * 0.5 * hy * hy;
    vec2 b1 = vec2(xr - 0.25, 0.24), f1 = vec2(xr - 0.4, 0.4), f2 = vec2(xr - 0.18, 0.46);
    float br = sdSeg(q, b0, b1) - 0.026;
    br = smin(br, sdSeg(q, b1, f1) - 0.017, 0.02);
    br = smin(br, sdSeg(q, b1, f2) - 0.015, 0.02);
    br = min(br, sdSeg(q, f1, f1 + vec2(-0.09, 0.11)) - 0.01);
    br = min(br, sdSeg(q, f1, f1 + vec2(0.04, 0.13)) - 0.01);
    br = min(br, sdSeg(q, f2, f2 + vec2(0.08, 0.09)) - 0.01);
    br = min(br, sdSeg(q, f2, f2 + vec2(-0.03, 0.12)) - 0.009);
    d = min(d, br);
  }
  // the tree on the left edge: a leaning trunk, two forks, twigs (uSway[1])
  {
    vec2 t0 = vec2(-xr + 0.05, ${M.GROUND_Y.toFixed(3)}), q = p; float hy = max(q.y - t0.y, 0.0) / 0.6;
    q.x -= uSway[1].x * 0.6 * hy * hy;
    vec2 t1 = vec2(-xr + 0.1, -0.4), u1 = vec2(-xr + 0.02, -0.18), u2 = vec2(-xr + 0.3, -0.24);
    float tr = sdSeg(q, t0, t1) - mix(0.032, 0.02, clamp((q.y - t0.y) / 0.4, 0.0, 1.0));
    tr = smin(tr, sdSeg(q, t1, u1) - 0.016, 0.02);
    tr = smin(tr, sdSeg(q, t1, u2) - 0.015, 0.02);
    tr = min(tr, sdSeg(q, u1, u1 + vec2(-0.05, 0.1)) - 0.009);
    tr = min(tr, sdSeg(q, u1, u1 + vec2(0.06, 0.09)) - 0.009);
    tr = min(tr, sdSeg(q, u2, u2 + vec2(0.1, 0.07)) - 0.009);
    tr = min(tr, sdSeg(q, u2, u2 + vec2(0.02, 0.11)) - 0.009);
    tr = min(tr, sdSeg(q, mix(t1, u2, 0.5), mix(t1, u2, 0.5) + vec2(0.0, -0.09)) - 0.008);
    d = min(d, tr);
  }
  return d;
}

void main() {
  float aspect = uRes.x / uRes.y;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y * 2.0 * uFit;   // ±1 high, ±16/9 wide (fitted)
  float px = 2.0 * uFit / uRes.y, xr = aspect * uFit;

  // ---- the sky: a psychedelic gradient. A broad domain-warped field picks a hue off the cyclic palette (magenta,
  // violet, cobalt, teal; mixed in Oklab), the palette turns once a section (uHue), and the lightness stays dark-to-mid
  // and still over time: the change is in colour and motion, not a frame-wide pump. The haze drifts over it.
  vec2 hp = uv * 1.25 + uDrift.xy;
  float warp = fbm(hp * 0.7 + 3.1);
  float cloud = fbm(hp + 1.6 * vec2(warp, -warp) + uDrift.zw);
  vec2 gq = uv * 0.6 - 0.5 * uDrift.zw;
  float g1 = fbm(gq + 1.8 * vec2(warp - 0.5, cloud - 0.5) + vec2(0.0, 0.35 * uDrift.x));
  float ht = uHue + 1.1 * g1 + 0.12 * uv.x - 0.1 * uv.y;
  float hf = fract(ht) * ${NK}.0; int hi = int(floor(hf)); float hm = smoothstep(0.0, 1.0, fract(hf));
  vec2 ab = mix(uSkyOk[hi].yz, uSkyOk[(hi + 1) % ${NK}].yz, hm);
  float band = smoothstep(0.3, 0.75, g1);
  float L = 0.2 + 0.1 * band + 0.05 * smoothstep(0.35, -0.85, uv.y) - 0.03 * smoothstep(0.4, 1.0, uv.y) + 0.035 * (cloud - 0.5) * uHaze;
  vec3 col = max(fromOklab(vec3(L, ab * (0.42 + 0.12 * band))), 0.0);
  // a touch of amber on the field's ridges, thin
  col += uAmb * 0.012 * smoothstep(0.66, 0.74, g1) * (1.0 - smoothstep(0.74, 0.8, g1));
  vec3 wash = washMix(uWash + 0.4 * (cloud - 0.5));
  col += wash * 0.028 * uHaze * smoothstep(0.35, 0.8, cloud) * (0.8 + 0.5 * uLevel);
  col += wash * 0.018 * exp(-(uv.y + 0.86) * 2.2);                    // the wash low over the horizon
  float scatter = mix(1.0, 0.25 + 1.5 * cloud, min(1.0, uHaze * 0.8)) * (0.55 + 0.45 * uHaze);

  // ---- the disc: pleated spokes in magenta and cobalt, a white heart, two rims, a faint starburst, the rings
  vec2 q = uv - uDisc.xy; float r = length(q), R = uDisc.z * (1.0 + 0.035 * uKick);
  // the spokes turn one way and twist as they breathe; the tooth rings turn the other way
  float a0 = atan(q.y, q.x), ang = a0 + uSpin + (0.08 + 0.22 * uBreath) * sin(r / R * 5.0 - uSpin * 2.0), ang2 = a0 + uSpin2;
  col *= mix(1.0, 0.45, 1.0 - smoothstep(R * 0.9, R * 0.97, r));        // the disc's face darker than the sky
  float s = ang * uSpokes / (2.0 * PI), f = fract(s), idx = floor(s);
  float fw = clamp(fwidth(s), 1e-4, 0.25), duty = 0.16 - 0.1 * uBreath;
  float wedge = smoothstep(duty - fw, duty + fw, f) * smoothstep(1.0 - duty + fw, 1.0 - duty - fw, f);
  float pleat = 0.45 + 0.55 * f;                                          // a fold: each spoke lit from one edge
  float window = smoothstep(R * 0.08, R * 0.24, r) * (1.0 - smoothstep(R * 0.8 - px, R * 0.8 + px, r));
  vec3 spokeCol = mod(idx, 2.0) < 1.0 ? uMag : uCob;
  col += spokeCol * 0.42 * wedge * pleat * window * (0.85 + 0.15 * cos(r / R * 34.0));
  col += vec3(1.0, 0.92, 1.0) * (1.3 * exp(-r * r / (R * R * 0.003)) + 0.08 * exp(-r / (R * 0.18)));
  // two tooth rings turning against the spokes: one just outside the rim, one round the heart
  for (int k = 0; k < 2; k++) {
    float r0 = k == 0 ? R * 1.035 : R * 0.27, r1 = k == 0 ? R * 1.13 : R * 0.36, nT = k == 0 ? uSpokes * 1.5 : uSpokes * 0.5;
    float s2 = (k == 0 ? ang2 : -ang2 * 1.25) * nT / (2.0 * PI), f2 = fract(s2), fw2 = clamp(fwidth(s2), 1e-4, 0.25);
    float tooth = smoothstep(0.25 - fw2, 0.25 + fw2, f2) * smoothstep(0.75 + fw2, 0.75 - fw2, f2);
    float bandR = smoothstep(r0 - px, r0 + px, r) * (1.0 - smoothstep(r1 - px, r1 + px, r));
    col += (mod(floor(s2), 2.0) < 1.0 ? uCob : uMag) * (k == 0 ? 0.3 : 0.5) * tooth * bandR * (0.55 + 0.45 * (r - r0) / (r1 - r0));
  }
  for (int k = 0; k < 2; k++) {
    float rr = k == 0 ? R : R * 0.9, d = abs(r - rr);
    vec3 rc = k == 0 ? uMag : uCob;
    col += rc * (1.1 * (1.0 - smoothstep(1.0 * px, 2.2 * px, d)) + 0.18 * exp(-d / (5.0 * px)));
  }
  float ray = 1.0 - abs(fract(ang * 8.0 / PI) - 0.5) * 2.0;
  col += washMix(0.5) * 0.06 * pow(ray, 10.0) * exp(-max(r - R, 0.0) / (R * 0.35)) * step(R, r);
  for (int k = 0; k < ${NR}; k++) {
    float d = abs(r - uRing[k].x), al = uRing[k].y;
    col += washMix(0.35) * al * (0.9 * (1.0 - smoothstep(1.1 * px, 2.4 * px, d)) + 0.15 * exp(-d / (7.0 * px)));
  }
  col += uAmb * uTurn * (0.9 * exp(-r * r / (R * R * 0.012)) + 0.05 * exp(-r / (R * 0.5)));   // amber, at the turn only

  // ---- twinkling points strung on three arcs round the disc (the upper half); amber ones only at the turn
  // the arcs drift round with the counter ring (the cells turn; which of them show is fixed to the frame: the upper half)
  float arcRot = 0.25 * uSpin2, aUp = mod(atan(q.x, q.y) - arcRot + PI, 2.0 * PI) - PI;
  for (int k = 0; k < 3; k++) {
    float Rk = R * (1.4 + 0.38 * float(k)) + 0.1 * float(k), N = 54.0 + 14.0 * float(k);
    float cell = floor((aUp / (2.0 * PI) + 0.5) * N);
    float h = hash12(vec2(cell + 7.0 * float(k), uSeed));
    float ac = ((cell + 0.5) / N - 0.5) * 2.0 * PI;
    float ar = mod(ac + arcRot + PI, 2.0 * PI) - PI;
    vec2 pos = uDisc.xy + (Rk + (h - 0.5) * 0.025) * dirOf(ar);
    float d = length(uv - pos);
    float tw = 0.5 + 0.5 * sin(uTime * wrapRate(1.3 + 2.2 * h) + h * 40.0);   // M.twinkleRate
    float on = step(0.15, h) * smoothstep(2.1, 1.5, abs(ar));
    bool amber = h > 0.88;
    vec3 sc = amber ? uAmb * uTurn * 1.6 : uStar * (0.25 + 0.75 * tw);
    col += sc * on * ((1.0 - smoothstep(1.0 * px, 2.0 * px, d)) * 1.1 + 0.2 * exp(-d / (3.0 * px)));
  }

  // ---- the beams: each emitter a fan of two wide beams (cobalt, magenta) through the haze, and two lasers
  float hk = clamp((uHaze - 0.35) / 1.35, 0.0, 1.0);
  for (int i = 0; i < ${NE}; i++) {
    vec2 p = uv - uEmit[i].xy;
    for (int j = 0; j < 2; j++) {
      vec2 dv = dirOf(uFan[i][j]);
      float along = dot(p, dv), across = dot(p, vec2(dv.y, -dv.x));
      if (along <= 0.0) continue;
      float hw = 0.007 + along * mix(0.045, 0.1, hk);
      float prof = exp(-2.2 * (across / hw) * (across / hw));
      vec3 bc = j == 0 ? uCob : uMag;
      col += bc * uBeams * prof * (0.5 * exp(-along * 0.8) * scatter + 0.35 * exp(-along * 7.0));
    }
    for (int j = 2; j < 4; j++) {
      vec2 dv = dirOf(uFan[i][j]);
      float along = dot(p, dv), across = abs(dot(p, vec2(dv.y, -dv.x)));
      if (along <= 0.0) continue;
      bool green = ((i + j) % 2) == 0;
      float share = green ? uGreen : 1.0 - uGreen;
      vec3 lc = green ? uGrn : uCyn;
      float line = (1.0 - smoothstep(0.7 * px, 1.5 * px, across)) + 0.18 * exp(-across / (3.0 * px));
      col += lc * uLasers * mix(0.2, 1.0, share) * 1.1 * line * exp(-along * 0.32) * mix(0.8, 1.2, cloud);
    }
  }

  // ---- smoke puffs: soft, curling, a little translucent, tinted off the palette; behind the silhouettes
  for (int k = 0; k < ${NP}; k++) {
    vec4 P = uPuff[k]; if (P.w <= 0.001) continue;   // P.z: radius
    vec2 d = (uv - P.xy) / P.z; float rr = length(d); if (rr > 1.3) continue;
    float age = uPuffK[k].y;
    // a curl: the puff turns on itself, most at its middle and more as it ages; the warp frays its edge
    float sw = (1.0 - smoothstep(0.0, 1.2, rr)) * (0.8 + 2.6 * age);
    vec2 e = mat2(cos(sw), sin(sw), -sin(sw), cos(sw)) * d;
    e.x /= 1.0 + 0.8 * (1.0 - age) * (1.0 - age);                                         // blown out sideways, then it rounds
    vec2 np = e * 2.4 + uPuffK[k].x;
    float n = fbm(np + 1.3 * vec2(vnoise(np * 1.7 + age * 2.0), vnoise(np * 1.7 + 9.0 - age * 2.0)));
    float dens = smoothstep(1.0, 0.12, length(e) + 0.8 * (n - 0.5)) * (0.45 + 0.75 * n);
    float a = clamp(dens * P.w * 1.25, 0.0, 0.72);
    vec3 tint = max(fromOklab(vec3(0.68, uSkyOk[int(uPuffK[k].z)].yz * 0.6)), 0.0);
    col = mix(col, tint, a * 0.8) + tint * a * 0.08;
  }

  // ---- vultures: near-black silhouettes gliding across the sky, a faint rim
  float birdIn = 0.0;
  for (int k = 0; k < ${NB}; k++) {
    float sc = abs(uBirdK[k].x); if (sc <= 0.0) continue;
    float S = 0.13 * sc; vec2 d = uv - uBird[k].xy; if (dot(d, d) > 1.3 * 1.3 * S * S) continue;
    float c = cos(uBird[k].w), sn = sin(uBird[k].w);
    vec2 bp = mat2(c, sn, -sn, c) * d / S;
    float bd = sdVulture(bp, uBird[k].z, sign(uBirdK[k].x)) * S;
    float bi = 1.0 - smoothstep(-0.5 * px, 0.5 * px, bd);
    float brim = 1.0 - smoothstep(0.4 * px, 1.4 * px, abs(bd - 0.5 * px));
    col = col * (1.0 - bi) + washMix(0.3) * 0.2 * brim * (1.0 - bi);
    birdIn = max(birdIn, bi);
  }

  // ---- the silhouettes: true black, a magenta / cobalt rim with a glow travelling along it, a faint glow off it
  float dl = land(uv, xr);
  float inside = 1.0 - smoothstep(-0.5 * px, 0.5 * px, dl);
  vec3 rimCol = washMix(0.5 + 0.5 * sin(uv.x * 2.3 + uv.y * 4.0 + uTime * ${M.RIM_RATE.toFixed(10)}));
  float rim = 1.0 - smoothstep(0.5 * px, 1.6 * px, abs(dl - 0.6 * px));
  float travel = pow(0.5 + 0.5 * sin(uv.x * 6.0 + uv.y * 2.5 - uTime * ${M.wrapRate(2.4).toFixed(10)}), 10.0);
  col *= 1.0 - inside;
  float sil = max(inside, birdIn);
  col += rimCol * ((0.5 + 0.9 * travel) * rim + 0.05 * exp(-max(dl, 0.0) / (6.0 * px)) * (1.0 - inside));

  // ---- spores off the mushroom caps: small points that rise and fade, brighter on the kick
  for (int m = 0; m < 6; m++) {
    vec3 at = mushAt(m, xr); vec4 sw = uSway[2 + m];
    vec2 top = at.xy + vec2(sw.x * 0.2 * at.z * 1.1, 0.21 * at.z);
    if (abs(uv.x - top.x) > 0.2 || uv.y < top.y - 0.02 || uv.y > top.y + 0.4) continue;
    for (int j = 0; j < 3; j++) {
      float h = hash12(vec2(float(m * 3 + j), uSeed + 5.0));
      float ph = fract(uTime * wrapRate(0.9 + 1.2 * h) / (2.0 * PI) + h);
      vec2 pos = top + vec2((h - 0.5) * 0.14 * at.z + 0.03 * sin(ph * 6.0 + h * 20.0), ph * 0.34);
      float d = length(uv - pos), al = sin(PI * ph) * (0.35 + 0.65 * sw.z);
      col += mix(uStar, uCyn, 0.35 * h) * al * ((1.0 - smoothstep(0.8 * px, 1.8 * px, d)) * 0.8 + 0.15 * exp(-d / (3.0 * px)));
    }
  }

  // ---- the emitters on their plinths: a hot core, a halo, a four-point star on the kick (local)
  for (int i = 0; i < ${NE}; i++) {
    vec2 p = uv - uEmit[i].xy; float d = length(p), fl = uEmit[i].z;
    col += vec3(1.0, 0.86, 1.0) * (0.9 + 1.6 * fl) * exp(-d * d / (0.0105 * 0.0105));
    col += (i % 2 == 0 ? uMag : uCob) * 0.1 * (1.0 + 2.0 * fl) * exp(-d / 0.05);
    float star = exp(-abs(p.y) / (0.9 * px)) * exp(-abs(p.x) / (0.03 + 0.07 * fl)) + exp(-abs(p.x) / (0.9 * px)) * exp(-abs(p.y) / (0.03 + 0.07 * fl));
    col += vec3(1.0, 0.9, 1.0) * 0.5 * fl * star * step(-0.02, p.y);
  }
  o = vec4(col, 1.0 - sil);   // alpha: where the bloom may land (not on the silhouettes: they stay true black)
}`;

// the bloom (.claude/skills/webgl-scene, section 4): BLOOM.LEVELS halvings with the 13-tap filter (Jimenez, CoD AW
// 2014: five overlapping 4-tap boxes, no aliasing as a beam swings), then back up one level at a time, each adding a
// 3x3 tent of the level below to its own. The final pass adds a few per cent of the top level back.
const DOWN_FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc; uniform vec2 uDst, uSrcTexel;
out vec4 o;
vec3 at(vec2 uv, float x, float y) { return texture(uSrc, uv + vec2(x, y) * uSrcTexel).rgb; }
void main() {
  vec2 uv = gl_FragCoord.xy / uDst;
  vec3 c = at(uv, 0.0, 0.0) * 0.125
    + (at(uv, -1.0, -1.0) + at(uv, 1.0, -1.0) + at(uv, -1.0, 1.0) + at(uv, 1.0, 1.0)) * 0.125
    + (at(uv, -2.0, -2.0) + at(uv, 2.0, -2.0) + at(uv, -2.0, 2.0) + at(uv, 2.0, 2.0)) * 0.03125
    + (at(uv, 0.0, -2.0) + at(uv, -2.0, 0.0) + at(uv, 2.0, 0.0) + at(uv, 0.0, 2.0)) * 0.0625;
  o = vec4(c, 1.0);
}`;
const UP_FS = `#version 300 es
precision highp float;
uniform sampler2D uLow, uCur; uniform vec2 uDst, uLowTexel;
out vec4 o;
vec3 at(vec2 uv, float x, float y) { return texture(uLow, uv + vec2(x, y) * uLowTexel).rgb; }
void main() {
  vec2 uv = gl_FragCoord.xy / uDst;
  vec3 t = at(uv, 0.0, 0.0) * 4.0
    + (at(uv, -1.0, 0.0) + at(uv, 1.0, 0.0) + at(uv, 0.0, -1.0) + at(uv, 0.0, 1.0)) * 2.0
    + (at(uv, -1.0, -1.0) + at(uv, 1.0, -1.0) + at(uv, -1.0, 1.0) + at(uv, 1.0, 1.0));
  o = vec4(texture(uCur, uv).rgb + t / 16.0, 1.0);
}`;
const FINAL_FS = `#version 300 es
precision highp float;
uniform sampler2D uMain, uBloom;
uniform vec2 uRes;
uniform float uFrame, uBloomK, uExposure, uOpacity;
out vec4 o;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec4 m = texture(uMain, uv);
  vec3 c = m.rgb + m.a * uBloomK * texture(uBloom, uv).rgb;
  c *= uExposure;
  // a soft clip above 0.75: the darks and the palette stay as written (the indigo is the indigo), only the hot cores roll off
  c = mix(c, 0.75 + 0.25 * (1.0 - exp(-(c - 0.75) / 0.25)), step(0.75, c));
  c = srgb(c) * uOpacity;
  c += (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0;   // ±0.5/255: no banding, black stays 0
  o = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export function createScene() {
  let gl = null, W = 0, H = 0, progs = null, T = null, floatOk = false, scale = 0.5;
  const EMIT = new Float32Array(4 * NE), FAN = new Float32Array(4 * NE), RINGS = new Float32Array(4 * NR);
  const SWAYU = new Float32Array(4 * NS), GNOME = new Float32Array(4 * NG), GNOMEK = new Float32Array(4 * NG), BIRD = new Float32Array(4 * NB), BIRDK = new Float32Array(4 * NB),
    PUFF = new Float32Array(4 * NP), PUFFK = new Float32Array(4 * NP);
  const SKYOK = new Float32Array(M.SKY_STOPS.flatMap(h => M.linearToOklab(M.hexToLinear(h))));
  const PAL = Object.fromEntries(Object.entries(M.HEX).map(([k, h]) => [k, M.hexToLinear(h)]));
  const st = {
    seed: 1, springs: [], flare: [], flareT: [], laser: [], rings: [], onset: M.onsetCreate(), prevBeats: null, lastT: null, act: 0, level: 0,
    drift: 0, roam: 0, discX: 0, discXmin: 0, discXmax: 0, spin: 0, flockN: 0, puffN: 0, turnOff: 0, pending: [], frozen: false, pulses: 0, triggerLog: [], triggerEnv: [0], frames: 0, metrics: {}, view: null,
    kickN: 0, kicks: 0, kicksFromEnergy: 0, snares: 0, ringsBorn: 0, turns: 0, swingPeak: 0, flarePeak: 0, ringPeak: 0, greenFlips: 0, lastGreen: null,
    wheel: M.wheelCreate(), wheelPeak: 0, kickEnv: 0, kickEnvT: 0, outskirts: [], gnomes: [], gnomeLand: [], hops: 0, bendPeak: 0, squashPeak: 0,
    manualFlocks: [], manualPuffs: [], flocks: 0, puffs: 0, birdsPeak: 0, puffsPeak: 0, seenFlocks: new Set(), seenPuffs: new Set(),
  };

  function compile(fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS_FULL], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); gl.deleteProgram(p); throw new Error('39 psy pulse shader: ' + log); }
      gl.attachShader(p, s); gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error('39 psy pulse link: ' + log); }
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
    if (!ok) { gl.deleteFramebuffer(f); gl.deleteTexture(t); throw new Error(`39 psy pulse: framebuffer ${w}x${h} incomplete`); }
    return { t, f, w, h };
  }
  // down[0] is the scene's own target; down[1..N] the halvings; up[i] (i < N) is down[i] plus the tent of the level below
  function freeTargets() { if (T) for (const x of [...T.down, ...T.up].filter(Boolean)) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); } T = null; }
  function resize(w, h) {
    if (!gl || !(w > 0 && h > 0)) return;
    if (T && W === w && H === h && T.scale === scale) return;
    freeTargets(); W = w; H = h;
    const half = n => Math.max(1, n >> 1);
    const mw = Math.max(1, Math.round(w * scale)), mh = Math.max(1, Math.round(h * scale));
    T = { scale, down: [target(mw, mh)], up: [] };
    let pw = mw, ph = mh;
    for (let i = 1; i <= M.BLOOM.LEVELS; i++) { pw = half(pw); ph = half(ph); T.down.push(target(pw, ph)); }
    for (let i = 1; i < M.BLOOM.LEVELS; i++) T.up[i] = target(T.down[i].w, T.down[i].h);
    T.main = T.down[0];
  }
  function setRenderScale(s) { if (Number.isFinite(s)) { scale = Math.max(0.25, Math.min(1, s)); if (gl && W && H) { const w = W, h = H; W = 0; resize(w, h); } } return scale; }
  function init(g, { width, height, seed = 1, renderScale = 0.5 }) {
    gl = g; st.seed = Math.max(1, Math.round(+seed) || 1); scale = Math.max(0.25, Math.min(1, +renderScale || 0.5));
    floatOk = !!gl.getExtension('EXT_color_buffer_float');
    progs = { scene: compile(SCENE_FS), down: compile(DOWN_FS), up: compile(UP_FS), final: compile(FINAL_FS) };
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
    st.springs = M.EMITTERS.map(() => M.springCreate()); st.flare = M.EMITTERS.map(() => 0); st.flareT = M.EMITTERS.map(() => 0);
    st.laser = M.EMITTERS.map(e => [M.laserTarget(st.seed, 0, e, 0), M.laserTarget(st.seed, 0, e, 1)]);
    st.rings = []; st.onset = M.onsetCreate(); st.prevBeats = null; st.lastT = null; st.drift = M.unit(st.seed, 3) * 6.28; st.roam = M.unit(st.seed, 7) * 6.28; st.discXmin = 9; st.discXmax = -9; st.spin = M.unit(st.seed, 4) * 6.28;
    st.turnOff = 0; st.pending = []; st.frozen = false;
    st.wheel = M.wheelCreate(st.spin, M.unit(st.seed, 6) * 6.28); st.kickEnv = 0; st.kickEnvT = 0;
    st.outskirts = M.outskirtsCreate(st.seed); st.gnomes = M.gnomesCreate(st.seed); st.gnomeLand = st.gnomes.map(() => null);
    st.manualFlocks = []; st.manualPuffs = []; st.seenFlocks = new Set(); st.seenPuffs = new Set();
  }

  // trigger 1 "turn": the next section starts now (the layout moves on, the amber bloom marks it); 2 "pulse": a kick by
  // hand, on the next frame; 3 "freeze" (a hold): the beams keep their angles until the release; 4 "flock": a flock
  // of vultures sets off now; 5 "puff": a smoke puff now
  function press(slot, holdMs = 0, now = performance.now()) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: null, quantisedTo: now, fired: null };
    st.triggerLog.push(e); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot === 3) { st.frozen = true; e.fired = true; e.firedAt = now; return true; }
    if (!(slot === 1 || slot === 2 || slot === 4 || slot === 5)) { e.fired = false; return false; }
    st.pending.push({ slot, e });
    return true;
  }
  function release(slot) { if (slot === 3) st.frozen = false; return true; }

  function frame({ target = null, t, beats, bpb = 4, bpm = 120, controls: ctl = {}, now = performance.now(), kicks, snares, beatWeight, energy }) {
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
    st.level = M.follow(st.level, M.clamp01(level), dt, 0.05, 0.6);
    const BT = M.beatTerms(ctl.beatGain);
    const swing = M.swingOf(ctl.swing), haze = M.hazeOf(ctl.haze), discK = M.discScaleOf(ctl.disc), spokes = M.spokesOf(ctl.disc);

    // the section, with the trigger's offset
    const barsNow = b / Math.max(1, bpb);
    let pulse = false;
    while (st.pending.length) {
      const { slot, e } = st.pending.shift();
      if (slot === 1) { st.turnOff = M.turnOffset(barsNow, st.turnOff); st.turns++; }
      else if (slot === 2) { pulse = true; st.pulses++; }
      else if (slot === 4) { st.manualFlocks.push(M.flockOf(st.seed, 200000 + st.flockN, barsNow + st.turnOff)); st.flockN++; if (st.manualFlocks.length > 2) st.manualFlocks.shift(); }
      else { st.manualPuffs.push(M.puffOf(st.seed, 300000 + st.puffN, b)); st.puffN++; if (st.manualPuffs.length > 4) st.manualPuffs.shift(); }
      e.fired = true; e.firedAt = now;
    }
    const bars = barsNow + st.turnOff;
    const layout = M.layoutOf(bars), L = M.layoutLook(layout), turnGlow = M.turnGlowOf(bars);

    // the kick: the clock's kicks this frame (else the beat crossing) when there is a beat; without one, the onsets
    const crossed = st.prevBeats !== null && Math.floor(b) > Math.floor(st.prevBeats);
    let nk = 0, ns = 0;
    if (!jumped && w >= 0.5) {
      nk = Array.isArray(kicks) ? kicks.length : (crossed ? 1 : 0);
      // the snare: the clock's snares, else the back beats (2 and 4)
      ns = Array.isArray(snares) ? snares.length : (crossed && Math.floor(b) % 2 === 1 ? 1 : 0);
    }
    const fromEnergy = !jumped && M.energyOnset(st.onset, E.kick, tNow) && w < 0.5;
    let s = 0;
    if (nk > 0) s = w;
    if (fromEnergy) { s = Math.max(s, (1 - w) * M.clamp01(E.kick)); st.kicksFromEnergy++; }
    if (pulse) s = 1;   // by hand: a full kick at the beat knob's strength, with or without a beat
    st.kicks += nk;
    if (jumped) { st.springs = M.EMITTERS.map(() => M.springCreate()); st.rings = []; }
    if (s > 0) {
      st.kickN++;
      const dir = M.kickDir(st.kickN);
      if (BT.kick > 0 && !st.frozen) st.springs.forEach(S => M.springKick(S, BT.kick * s * swing, dir));
      if (BT.flare > 0) st.flareT = st.flareT.map(() => BT.flare * s);
      if (BT.ring > 0) { st.rings.push({ born: b, amp: 0.8 * BT.ring * s }); st.ringsBorn++; if (st.rings.length > M.RING.MAX) st.rings.shift(); }
      // the wheel's spin gets a push, the trees and mushrooms a sway and a squash (each its own delay), spores flare
      if (BT.kick > 0) { M.wheelKick(st.wheel, BT.kick * s); M.outskirtsKick(st.outskirts, BT.kick * s, st.kickN); st.kickEnvT = Math.min(1.5, BT.flare * s); }
    }
    if (ns > 0) st.snares += ns;
    st.rings = M.ringsStep(st.rings, b);

    // the drift (no beat: this is what moves), the springs, the flares, the lasers
    if (!st.frozen) st.drift += dt * 2 * Math.PI * 0.045 * (0.6 + 0.4 * st.act);
    st.roam += dt * 2 * Math.PI * M.ROAM.RATE * (0.7 + 0.6 * st.act);
    M.wheelStep(st.wheel, dt, st.act); st.spin = st.wheel.a; st.wheelPeak = Math.max(st.wheelPeak, st.wheel.v);
    st.kickEnvT *= Math.exp(-dt / 0.06); st.kickEnv = M.follow(st.kickEnv, st.kickEnvT, dt, 0.02, 0.35);
    M.outskirtsStep(st.outskirts, dt);
    st.outskirts.forEach((it, i) => { const bend = M.bendOf(it, tNow); SWAYU.set([bend, it.sq, st.kickEnv * (0.6 + 0.4 * ((i * 7) % 3) / 2), 0], 4 * i);
      st.bendPeak = Math.max(st.bendPeak, Math.abs(it.x)); st.squashPeak = Math.max(st.squashPeak, it.sq); });
    // the gnomes: their hops land on beats; lower with no beat, still at g 0 but for a small bob
    const extras = M.extrasOf(ctl.extras), hopK = Math.min(M.GNOME.CAP, 0.2 + 0.8 * BT.g) * M.lerp(0.45, 1, w);
    st.gnomes.forEach((g, i) => {
      const h = M.gnomeHop(st.seed, g, b, bpb, extras);
      if (st.gnomeLand[i] !== null && st.gnomeLand[i] !== h.land && !jumped && M.gnomeActive(st.seed, g, st.gnomeLand[i], bpb, extras)) st.hops++;   // a hop landed
      st.gnomeLand[i] = h.land;
      GNOME.set([g.x, h.lift * hopK, h.squash * Math.min(1, hopK), g.face * g.s], 4 * i); GNOMEK.set([h.air * Math.min(1, hopK), 0, 0, 0], 4 * i);
    });
    // the vultures and the puffs, from their seeded schedules (and the buttons')
    st.manualFlocks = st.manualFlocks.filter(f => bars < f.start + M.VULTURE.FLIGHT_BARS + 1);
    const birds = M.birdsAt(st.seed, bars, extras, st.manualFlocks);
    BIRD.fill(0); BIRDK.fill(0);
    birds.forEach((bd, k) => { BIRD.set([bd.x, bd.y, bd.flap, bd.tilt], 4 * k); BIRDK.set([bd.dir * bd.s, 0, 0, 0], 4 * k); });
    for (const f of [...M.flocksNear(st.seed, bars, extras), ...st.manualFlocks]) if (bars >= f.start && !st.seenFlocks.has(f.key)) { st.seenFlocks.add(f.key); st.flocks++; }
    if (st.seenFlocks.size > 64) st.seenFlocks = new Set([...st.seenFlocks].slice(-16));
    st.birdsPeak = Math.max(st.birdsPeak, birds.length);
    st.manualPuffs = st.manualPuffs.filter(p => b - p.born < p.life + 1);
    const puffs = M.puffsNear(st.seed, b, bpb, extras, st.manualPuffs);
    PUFF.fill(0); PUFFK.fill(0);
    puffs.forEach((p, k) => { const L = M.puffLook(p); PUFF.set([L.x, L.y, L.r, L.alpha], 4 * k); PUFFK.set([p.ph, p.age, p.tint, 0], 4 * k);
      if (!st.seenPuffs.has(p.key)) { st.seenPuffs.add(p.key); st.puffs++; } });
    if (st.seenPuffs.size > 128) st.seenPuffs = new Set([...st.seenPuffs].slice(-32));
    st.puffsPeak = Math.max(st.puffsPeak, puffs.length);
    const breath = M.breathOf(b, bpb, w, tNow);
    let swingNow = 0, flareNow = 0;
    M.EMITTERS.forEach((e, i) => {
      const S = st.springs[i]; if (!st.frozen) M.springStep(S, dt); swingNow = Math.max(swingNow, Math.abs(S.x));
      st.flareT[i] *= Math.exp(-dt / 0.06);
      st.flare[i] = M.follow(st.flare[i], st.flareT[i], dt); flareNow = Math.max(flareNow, st.flare[i]);
      const fan = M.fanAngles(e, { swingX: S.x, drift: st.drift, spread: L.spread, swing });
      for (let k = 0; k < 2; k++) {
        const tg = M.laserTarget(st.seed, st.snares, e, k) + M.LASER.DRIFT * swing * Math.sin(st.drift * 0.7 + i * 2.1 + k * 1.3) + 0.4 * S.x * e.k;
        if (!st.frozen) st.laser[i][k] = jumped ? tg : M.easeTo(st.laser[i][k], tg, dt, M.LASER.TAU_S);
      }
      EMIT.set([e.x, e.y, st.flare[i], 0], 4 * i);
      FAN.set([fan.cobalt, fan.magenta, st.laser[i][0], st.laser[i][1]], 4 * i);
    });
    st.swingPeak = Math.max(st.swingPeak, swingNow); st.flarePeak = Math.max(st.flarePeak, flareNow);
    const roam = M.discRoam(st.roam), discR = L.discR * discK;
    const discY = Math.min(L.discY + roam.y - M.ROAM.DIP * st.kickEnv, 0.96 - discR), discX = roam.x;
    st.discX = discX; st.discXmin = Math.min(st.discXmin, discX); st.discXmax = Math.max(st.discXmax, discX);
    RINGS.fill(0);
    let ringNow = 0;
    st.rings.forEach((r, k) => { const g = M.ringOf(r, b, discR); RINGS.set([g.radius, g.alpha, 0, 0], 4 * k); ringNow = Math.max(ringNow, g.alpha); });
    st.ringPeak = Math.max(st.ringPeak, ringNow);
    const wash = M.washOf(b, bpb, w, tNow, st.level);
    const green = M.lerp(M.greenShareOf(tNow * 0.5), M.greenShareOf(b), w);
    const gSide = green > 0.5;
    if (st.lastGreen !== null && gSide !== st.lastGreen) st.greenFlips++;
    st.lastGreen = gSide;
    st.prevBeats = b;

    // ======================= draw
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.main.f); gl.viewport(0, 0, T.main.w, T.main.h);
    const sp = progs.scene, su = sp.u; gl.useProgram(sp.p);
    gl.uniform2f(su.uRes, T.main.w, T.main.h);
    gl.uniform1f(su.uFit, Math.max(1, (16 / 9) / (T.main.w / T.main.h)));
    gl.uniform1f(su.uTime, M.wrapTime(tNow)); gl.uniform4fv(su.uDrift, M.hazeDrift(tNow)); gl.uniform1f(su.uHaze, haze); gl.uniform1f(su.uWash, wash); gl.uniform1f(su.uTurn, turnGlow);
    gl.uniform1f(su.uGreen, green); gl.uniform1f(su.uBeams, L.beams); gl.uniform1f(su.uLasers, L.lasers);
    gl.uniform1f(su.uSpin, st.wheel.a % (2 * Math.PI * 64)); gl.uniform1f(su.uSpin2, st.wheel.b % (2 * Math.PI * 64)); gl.uniform1f(su.uBreath, breath);
    gl.uniform1f(su.uKick, st.kickEnv); gl.uniform1f(su.uHue, M.skyHueOf(bars)); gl.uniform3fv(su.uSkyOk, SKYOK);
    gl.uniform4fv(su.uSway, SWAYU); gl.uniform4fv(su.uGnome, GNOME); gl.uniform4fv(su.uGnomeK, GNOMEK); gl.uniform4fv(su.uBird, BIRD); gl.uniform4fv(su.uBirdK, BIRDK);
    gl.uniform4fv(su.uPuff, PUFF); gl.uniform4fv(su.uPuffK, PUFFK);
    gl.uniform1f(su.uSpokes, spokes); gl.uniform1f(su.uSeed, st.seed % 97); gl.uniform1f(su.uLevel, st.level);
    gl.uniform3fv(su.uSky, PAL.sky); gl.uniform3fv(su.uMag, PAL.magenta); gl.uniform3fv(su.uCob, PAL.cobalt); gl.uniform3fv(su.uGrn, PAL.green);
    gl.uniform3fv(su.uCyn, PAL.cyan); gl.uniform3fv(su.uAmb, PAL.amber); gl.uniform3fv(su.uStar, PAL.star);
    gl.uniform4fv(su.uEmit, EMIT); gl.uniform4fv(su.uFan, FAN); gl.uniform4f(su.uDisc, discX, discY, discR, 0); gl.uniform4fv(su.uRing, RINGS);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // the bloom chain: down to the smallest level, then back up to the first halving
    const dp = progs.down; gl.useProgram(dp.p); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(dp.u.uSrc, 0);
    for (let i = 1; i <= M.BLOOM.LEVELS; i++) {
      const src = T.down[i - 1], dst = T.down[i];
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, dst.w, dst.h);
      gl.bindTexture(gl.TEXTURE_2D, src.t);
      gl.uniform2f(dp.u.uDst, dst.w, dst.h); gl.uniform2f(dp.u.uSrcTexel, 1 / src.w, 1 / src.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    const upp = progs.up; gl.useProgram(upp.p); gl.uniform1i(upp.u.uLow, 0); gl.uniform1i(upp.u.uCur, 1);
    for (let i = M.BLOOM.LEVELS - 1; i >= 1; i--) {
      const low = i === M.BLOOM.LEVELS - 1 ? T.down[i + 1] : T.up[i + 1], dst = T.up[i];
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, dst.w, dst.h);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, low.t);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.down[i].t);
      gl.uniform2f(upp.u.uDst, dst.w, dst.h); gl.uniform2f(upp.u.uLowTexel, 1 / low.w, 1 / low.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null); gl.viewport(0, 0, fw, fh);
    const fp = progs.final, fu = fp.u; gl.useProgram(fp.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.main.t); gl.uniform1i(fu.uMain, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.up[1].t); gl.uniform1i(fu.uBloom, 1);
    gl.uniform2f(fu.uRes, fw, fh);
    gl.uniform1f(fu.uFrame, st.frames % 1024); gl.uniform1f(fu.uBloomK, M.BLOOM.K); gl.uniform1f(fu.uExposure, ctl.intensity ?? 1); gl.uniform1f(fu.uOpacity, ctl.opacity ?? 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    for (let i = 1; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.useProgram(null);
    st.frames++;
    st.triggerEnv[0] = turnGlow;
    st.view = { bar: Math.floor(bars), beats: b, section: M.sectionOf(bars), layout, discR, spokes, floatTargets: floatOk, render: [T.main.w, T.main.h], canvas: [fw, fh] };
    st.metrics = { act: st.act, w, kicks: st.kicks, kicksFromEnergy: st.kicksFromEnergy, snares: st.snares, rings: st.ringsBorn, ringsLive: st.rings.length,
      swingNow, swingPeak: st.swingPeak, flareNow, flarePeak: st.flarePeak, ringPeak: st.ringPeak, layout, section: M.sectionOf(bars), turns: st.turns, pulses: st.pulses, frozen: st.frozen, turnGlow,
      wash, green, greenFlips: st.greenFlips, discR, spokes, swing, haze, disc: discK, drift: st.drift, discX: st.discX, discXrange: st.discXmax - st.discXmin, spin: st.spin, counter: st.wheel.b, wheelV: st.wheel.v, wheelPeak: st.wheelPeak,
      breath, extras, hops: st.hops, bendPeak: st.bendPeak, squashPeak: st.squashPeak, flocks: st.flocks, birds: birds.length, birdsPeak: st.birdsPeak, puffs: st.puffs, puffsLive: puffs.length, puffsPeak: st.puffsPeak,
      beat: { g: BT.g, kick: BT.kick, flare: BT.flare, ring: BT.ring, now: swingNow } };
  }

  return {
    id: '39-psy-pulse', title: '39 · Psy Pulse',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger(name) { const i = ['turn', 'pulse', 'freeze', 'flock', 'puff'].indexOf(name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get triggerLog() { return st.triggerLog; }, get triggerEnv() { return st.triggerEnv; },
      get frames() { return st.frames; }, get renderScale() { return scale; } },
  };
}

// the #85 manifest: macros, triggers, detail inputs (the host reads the same lists)
export const MACROS = [
  { slot: 'macro1', name: 'swing', label: 'swing: nod … sweep', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'haze', label: 'haze: clear … fog', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'disc', label: 'disc: small … large', default: 0.5, quantise: 'none' },
  { slot: 'macro4', name: 'extras', label: 'extras: sparse … busy', default: 0.5, quantise: 'none' },
  { slot: 'macro5', name: 'intensity', label: 'intensity', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'turn', label: 'next section', key: 'Z', mode: 'tap', timing: 'now', repeats: 'ignore', attackMs: 0, decayMs: 0 },
  { slot: 'trigger2', name: 'pulse', label: 'pulse', key: 'X', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger3', name: 'freeze', label: 'freeze beams', key: 'C', mode: 'hold', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger4', name: 'flock', label: 'vultures now', key: 'V', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger5', name: 'puff', label: 'smoke puff', key: 'B', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
// controls, stages 1-2 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md; host/map.js reads it): what this scene can be told, as data.
// Beat first, then MACROS as ranges and TRIGGERS as actions and a hold switch, under their names. The order is the
// scene's own layout: knob1-4 take the first four ranges, button1-4 the actions and switches in this order (turn,
// pulse, freeze), unless the set's map says otherwise.
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  { name: 'swing', label: 'swing', kind: 'range', default: 0.5 },
  { name: 'haze', label: 'haze', kind: 'range', default: 0.5 },
  { name: 'disc', label: 'disc', kind: 'range', default: 0.5 },
  { name: 'extras', label: 'extras', kind: 'range', default: 0.5 },
  { name: 'intensity', label: 'intensity', kind: 'range', default: 0.5 },
  { name: 'turn', label: 'next section', kind: 'action' },
  { name: 'pulse', label: 'pulse', kind: 'action' },
  { name: 'freeze', label: 'freeze beams', kind: 'switch', default: false, hold: true },   // a hold (mode 'hold'): on while the button is down
  { name: 'flock', label: 'vultures now', kind: 'action' },
  { name: 'puff', label: 'smoke puff', kind: 'action' },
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

const knobsOf = (params, names) => Object.fromEntries([['beat', params.beatKnob], ...names.map(n => [n, params[n + 'Knob']])]);
export const HOST = {
  title: '39 · Psy Pulse', hudName: '39 psy pulse', surface: 'sky',
  theme: { text: '#efe6ff', h3: '#F41E8C', label: '#cfc6f0', border: '#22224a', button: '#0a0c22', on: '#1c1f4a', onBorder: '#288CFF', link: '#5CFF2E' },
  drop: [16, 0], lanes: ['kick', 'snare'], knobs: { swing: 2, haze: 3, disc: 4 }, macroAliases: ['swing', 'haze', 'disc', 'extras'], detail: [],
  // trigger 3 "freeze" is a hold on the page too (as 26's): the #t3 button holds while the pointer is down (no click),
  // the C key's keyup releases it. Without this seam the host wires no keyup or pointer-up and a page press latches.
  controls({ press, release }) {
    return {
      frame: c => c,
      event(ev) {
        if (ev.type === 'press' && ev.via === 'button' && ev.i === 3) return true;
        if (ev.type === 'down' && ev.i === 3) { if (ev.e && ev.e.preventDefault) ev.e.preventDefault(); press(3); return true; }
        if (ev.type === 'up' && ev.i === 3) { release(3); return true; }
        if (ev.type === 'keyup' && String(ev.key).toLowerCase() === 'c') { release(3); return true; }
        return false;
      },
    };
  },
  hud: (m, v) => ` · ${['portal', 'default', 'open sky'][Math.round(v.layout * 2)] || '-'} · rings ${m.ringsLive} · swing ${m.swingNow.toFixed(2)} · beat ${m.w.toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get psy() {
      const m = S.metrics || {}, v = S.view || {};
      return { act: m.act, w: m.w, kicks: m.kicks, kicksFromEnergy: m.kicksFromEnergy, snares: m.snares, rings: m.rings, swingPeak: m.swingPeak, flarePeak: m.flarePeak,
        ringPeak: m.ringPeak, layout: m.layout, section: m.section, turns: m.turns, pulses: m.pulses, frozen: m.frozen, wash: m.wash, green: m.green, greenFlips: m.greenFlips, discR: m.discR, spokes: m.spokes,
        swing: m.swing, haze: m.haze, disc: m.disc, beats: v.beats, knobs: knobsOf(params, ['swing', 'haze', 'disc']), controls: state.ctlNow,
        extras: m.extras, wheelPeak: m.wheelPeak, hops: m.hops, bendPeak: m.bendPeak, squashPeak: m.squashPeak, flocks: m.flocks, birdsPeak: m.birdsPeak, puffs: m.puffs };
    },
    comfort: { SWING_CAP: M.SWING.CAP, FLARE_CAP: M.BEAT.FLARE_CAP },
  }),
};
