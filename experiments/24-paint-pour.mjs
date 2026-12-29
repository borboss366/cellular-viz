// 24 Paint Pour: the scene as a #85 module (init / resize / frame / press / dispose).
// Spec: VIZ research, #87 (body; comments 6478248242, 6478277852, 6479691254). Maths: 24-marble.mjs (float64, also
// run by node).
//
// Poured acrylic after a band's music video (the look source, notes/refs/24-paint-pour): exact closed-form marbling. The ops list
// (drops, tine combs, vortices, circular tines; ≤ opsMax live) is traced backwards per pixel in one fragment pass:
// the newest drop that holds the traced point gives the colour, else the point moves by each op's inverse, down to
// the baked base layer. On top, in the same pass: coloured veins along every boundary and a thick-paint look (a
// height field from the distance to the nearest boundary: the newer paint a raised rounded lip, the older a soft
// crease, ripples that ride with the paint; one soft key light above the top left with a sheen, a wet glint and
// contact shadows), plus paint strings during the pour. ?qa=flat (controls.flat) turns all of that off.
// When the ops fill up, the finished oldest ops are baked into a base texture in 8 row tiles over 8 frames (the old
// base and all ops keep rendering until the swap), then dropped from the list. colourAt/fwd/inv trace the whole op
// history in float64, so the area and topology truths never see the bake's resampling.
// The scene reads beats, beats per bar and bpm from the clock, and the drum hits as beat positions (frame.hits).

import * as K from './24-marble.mjs';
import * as B from './24-bleed.mjs';

// Beat strength (the user, 20 Nov: "all scenes react too weakly to the beat"; VIZ research's shared beat gain): the host's
// controls.beatGain g (the page: clock.beatGain(?beatKnob), or ?beatGain; absent = 1, as before) scales the kick's gloss
// (uKick: 1 + 0.1·kick) and the colour pulse (uPulse: ?pulse or its knob × K.beatPulse). Not the song's ops (?beatFx: kick
// combs, vortices, swirls move paint), the drops, the pour or the triggers. At g = 1 each is today's value bit for bit.
export const BEAT = { G_MAX: 3, PULSE_CAP: 3 };
export function beatGainOf(clock, n, fixed) {   // fixed (?beatGain) wins, else clock.beatGain(n) (PR A), else 1
  if (fixed !== null && fixed !== undefined && fixed !== '' && Number.isFinite(+fixed)) return Math.max(0, Math.min(BEAT.G_MAX, +fixed));
  if (!clock || typeof clock.beatGain !== 'function') return 1;
  let g = null; try { g = clock.beatGain(n); } catch (e) { g = null; }
  return g === null || g === undefined || !Number.isFinite(+g) ? 1 : Math.max(0, Math.min(BEAT.G_MAX, +g));
}
// the shader's inputs at gain g: uKick = kick·g (gloss 1 + 0.1·uKick, at most +0.3), uPulse = pulse·g (at most 3: the
// pulse is a smooth bump once a beat, brightness + 8 % per unit, so at most +24 %, never more than 3 a second to 180 bpm)
export function beatTerms(g, kick, pulse) {
  const gg = Number.isFinite(g) ? Math.max(0, Math.min(BEAT.G_MAX, g)) : 1;
  return { g: gg, kick: (Number.isFinite(kick) ? kick : 0) * gg, pulse: Math.min(BEAT.PULSE_CAP, (Number.isFinite(pulse) ? pulse : 0) * gg) };
}

// The tilted plane (the user, 20 Nov 22:12-22:21; VIZ research, #87 comments 7049587530 and 7049690373). The plane tips by
// tilt degrees (0-60; ?tilt=, default 35 on the standalone page; the set plays 0 with knob 3 / 7, ?tiltKnob=N, 0 -> 1 = 0 ->
// 60 degrees, linear in the angle, through the knob pick-up; the angle slews to the knob at <= 60 degrees a second, never
// beat-quantised). Paint runs downhill by the thin-film (lubrication) law u = K sin(theta) h^2: a thick blob outruns a
// thin sheet. h is a drop group's thickness: h0 while the paint is still being poured (growing), then it thins to 0 over
// SET_S s (set paint stops). Ops can't hold a velocity field (closed-form marbling), so each group of ops (one event's
// drop, rings and cells; one pour; one feed drop) is moved as a whole: its accumulated downhill drift is added to its
// ops' centres when they are packed and traced, so the paint it pushed moves with it. The camera scrolls with the flow
// (the user's pick: an endless drip): the plane moves up the screen at SCROLL x the speed of h = 1 paint, so clean
// plane comes in at the bottom and set paint leaves at the top; SCROLL 0 would be a fixed camera (the one place to
// change it). The pour feeds paint near the top when the view's dark share (the ground and black paint, estimated on
// the CPU from the same trace) is over FEED_DARK, and the scroll speeds up when it is under DARK_LO, so the dark
// coverage stays near 25-60 %. The kick breathes the angle up to +3 degrees x the beat gain (a 30 ms rise, a 150 ms tail,
// faded in over the first 10 degrees so tilt 0 stays flat). At tilt 0 nothing moves: every shift is exactly 0, the
// base rect is BASE_RECT and the bakes are as before, so the page is main's (TT1). No random numbers: the feed drops come
// from the seed and the beat (K.rngAt).
export const TILT = {
  MAX: 60, DEFAULT: 35, SLEW: 60,                       // degrees; the slew limit in degrees a second
  BREATH: 3, BREATH_RISE: 0.03, BREATH_TAU: 0.15, BREATH_FULL: 10,
  K: 0.11,                                               // screen heights a second at h = 1 and sin = 1 (0.095 at 60 degrees)
  SET_S: 6,                                              // seconds for poured paint to thin to 0 once it stops growing
  SCROLL: 0.3,                                           // camera speed / the speed of h = 1 paint (0 = a fixed camera)
  TRIM_TAU: 2, DARK_LO: 0.3, DARK_HI: 0.5, FEED_DARK: 0.45, FEED_BEATS: 1,
  LIFT: 0.3,                                             // the section drop pours this far above the view's centre (heights)
  GRID: [24, 14], EST_FRAMES: 12, BASE_GRID: [64, 42],   // the coverage estimate and the CPU copy of the base
};
const clampN = (x, a, b) => Math.max(a, Math.min(b, x));
export const tiltOfKnob = v => TILT.MAX * clampN(Number.isFinite(+v) ? +v : 0, 0, 1);
// one frame of the slew: from cur toward target by at most SLEW·dt degrees (the first frame takes the target)
export function slewTilt(cur, target, dt) {
  const t = clampN(Number.isFinite(target) ? target : 0, 0, TILT.MAX);
  if (cur === null || !Number.isFinite(cur)) return t;
  const m = TILT.SLEW * Math.max(0, dt);
  return cur + clampN(t - cur, -m, m);
}
// the kick's breath: 0 at the hit, a 30 ms rise to 1, a 150 ms exponential tail (no step at any frame rate)
const BREATH_PEAK = (() => { const t = TILT.BREATH_RISE * Math.log(1 + TILT.BREATH_TAU / TILT.BREATH_RISE); return (1 - Math.exp(-t / TILT.BREATH_RISE)) * Math.exp(-t / TILT.BREATH_TAU); })();
export const breathEnv = ageS => (ageS >= 0 && Number.isFinite(ageS) ? (1 - Math.exp(-ageS / TILT.BREATH_RISE)) * Math.exp(-ageS / TILT.BREATH_TAU) / BREATH_PEAK : 0);
// the angle the paint feels: the slewed knob angle + the kick's breath (× the beat gain g, faded in over 0-10 degrees), 0-60
export function tiltEffective(deg, kickAgeS, g = 1) {
  const d = clampN(Number.isFinite(deg) ? deg : 0, 0, TILT.MAX), gg = clampN(Number.isFinite(g) ? g : 1, 0, BEAT.G_MAX);
  return clampN(d + TILT.BREATH * gg * breathEnv(kickAgeS) * K.smooth(d / TILT.BREATH_FULL), 0, TILT.MAX);
}
// the thin-film law: downhill speed (screen heights a second at zoom 1) of paint h thick on a plane tipped deg degrees
export const downhillSpeed = (h, deg) => TILT.K * Math.sin(clampN(deg, 0, 90) * Math.PI / 180) * h * h;
// a group's thickness: h0 while poured, then a smooth fall to 0 over SET_S s
export const thicknessAt = (h0, sinceEndS) => (!(sinceEndS > 0) ? h0 : h0 * (1 - K.smooth(sinceEndS / TILT.SET_S)));
// the camera's speed down the plane: SCROLL × the speed of h = 1 paint × the coverage trim
export const scrollSpeed = (deg, trim = 1) => TILT.SCROLL * downhillSpeed(1, deg) * trim;
// the coverage trim's target: faster when the view is too covered (more clean plane), slower when it is too dark
export const trimTarget = dark => (!Number.isFinite(dark) ? 1 : dark < TILT.DARK_LO ? 1 + 3 * (TILT.DARK_LO - dark) / TILT.DARK_LO : dark > TILT.DARK_HI ? Math.max(0.4, 1 - 2 * (dark - TILT.DARK_HI)) : 1);
// one frame of a group's drift (g: accumulated downhill drift, heights): the same step the scene takes
export function driftStep(grp, deg, dt, sinceEndS) {
  if (grp.frozen) return 0;
  const v = downhillSpeed(thicknessAt(grp.h0, sinceEndS), deg);
  grp.g += v * dt;
  return v;
}
// the thickness of the paint each event lays (0: strokes, they move paint but are not paint)
export const H0 = { drop: 1, pour: 1, trigger1: 1, trigger2: 1, 'tilt-feed': 1 };

// 16 bake tiles (was 8) and a bake at opsMax − 16 live ops, opsMax 64 (was 96): the GPU p95 grew with the live op
// count (viz-134-2: p95 8.72 ms at 1440p, limit 7), and each bake frame costs 1/16 of a base pass
// viz-134-4: still p95 9.5 ms. Now 32 tiles a bake and opsMax 40 (bake from 24 live ops): fewer ops per frame on
// average and half the extra cost on each bake frame
const MAXOPS = 128, BAKE_TILES = 32, BAKE_HEADROOM = 16, HISTORY_MAX = 4096;
const BASE_RECT = [-1.3, -0.85, 2.6, 1.7];   // world rect the base layer covers (the camera's whole range + margin)
const BASE_DIST_K = 0.04;                     // world units per unit of the base's alpha (distance to a boundary)
// pour here (trigger 2): the longest hold, the shortest pour (a tap), and the share of the drops' flash bounds
const POUR_MAX_S = 8, POUR_MIN_BEATS = 0.5, POUR_SHARE = 0.7;

// ---------------------------------------------------------------- shaders
const VS = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const TRACE = `#version 300 es
precision highp float;
precision highp int;
layout(std140) uniform Ops { vec4 uOp[${3 * MAXOPS}]; };
uniform int uN;
uniform sampler2D uBase; uniform vec4 uBaseRect; uniform float uBaseOn;
uniform vec3 uPal[16];
// the backward trace: q the traced point, gHit the drop that holds it, gD the signed distance to the nearest
// boundary passed (world units at that op's stage, capped): negative inside the newer drop of that boundary, so it
// crosses 0 at every boundary and its screen derivative is smooth there
// gV: the fastest the paint at this pixel is moving (stage units a second), from the ops still running
float gD, gV; int gHit;
${B.MARK_OPEN}int gDi; uniform float uBaseBlur;   // gDi: the drop of the nearest boundary (-1 none, -2 the base); the bake's blur (texels)
${B.MARK_CLOSE}void cand(float s) { if (abs(s) < abs(gD)) gD = s; }
vec2 traceOps(vec2 q) {
  gD = 0.05; gV = 0.0; gHit = -1;${B.MARK_OPEN} gDi = -1;${B.MARK_CLOSE}
  for (int i = uN - 1; i >= 0; i--) {
    vec4 a = uOp[3 * i]; int ty = int(a.x + 0.5);
    if (ty == 1) {
      float r = a.w; if (r <= 0.0) continue;
      vec2 dv = q - a.yz; float h2 = dot(dv, dv), h = sqrt(h2);
      if (h < r) { gHit = i; cand(h - r);${B.MARK_OPEN} if (gD == h - r) gDi = i;${B.MARK_CLOSE} break; }
      cand(h - r);${B.MARK_OPEN} if (gD == h - r) gDi = i;${B.MARK_CLOSE}
      gV = max(gV, uOp[3 * i + 1].y / h);
      q = a.yz + dv * (sqrt(max(0.0, (h - r) * (h + r))) / h);   // (h−r)(h+r): no cancellation at the rim
    } else if (ty == 2) {
      vec4 b = uOp[3 * i + 1], c = uOp[3 * i + 2];
      vec2 M = vec2(a.w, b.x);
      float p = dot(q - a.yz, vec2(-M.y, M.x)), hf = (c.y - 1.0) * c.x * 0.5;
      float j = clamp(floor((p + hf) / c.x + 0.5), 0.0, c.y - 1.0), d = abs(p - (j * c.x - hf));
      if (d > 20.0 * b.w) continue;                          // u^(d/λ) ≤ 0.6²⁰ = 4e-5: moves < 3e-6 (truth 3: 1e-4)
      float f = pow(b.z, d / b.w);
      q -= b.y * f * M; gV = max(gV, c.z * f);
    } else if (ty == 3) {
      vec4 b = uOp[3 * i + 1], c = uOp[3 * i + 2];
      vec2 dv = q - a.yz; float h = length(dv), e = c.x > 0.5 ? abs(h - b.y) : h - b.y;
      if (e > c.y) continue;                                 // beyond the swirl's reach: moves < 1e-7
      float f = pow(b.x, e / b.z), hm = max(h, b.w), ang = -a.w * f / hm, cs = cos(ang), sn = sin(ang);
      q = a.yz + vec2(cs * dv.x - sn * dv.y, sn * dv.x + cs * dv.y); gV = max(gV, c.z * f * h / hm);
    }
  }
  return q;
}
// the flat colour (linear) at the traced point; the base's distance joins gD
vec3 colourOf(vec2 q) {
  if (gHit >= 0) return uPal[int(uOp[3 * gHit + 1].x + 0.5)];
  vec2 uv = (q - uBaseRect.xy) / uBaseRect.zw;
  if (uBaseOn > 0.5 && all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)))) {
    vec4 t = textureLod(uBase, uv, 0.0);   // explicit LOD: this is after a divergent loop
${B.MARK_OPEN}    // the bake's blur (bleed knob up): the old base softens a little more with every bake, in its stored (sRGB) values
    if (uBaseBlur > 0.0) { vec2 e = uBaseBlur / vec2(textureSize(uBase, 0)), f = vec2(e.x, -e.y);
      t.rgb = (2.0 * t.rgb + textureLod(uBase, uv + e, 0.0).rgb + textureLod(uBase, uv - e, 0.0).rgb + textureLod(uBase, uv + f, 0.0).rgb + textureLod(uBase, uv - f, 0.0).rgb) / 6.0; }
${B.MARK_CLOSE}    cand((t.a * 2.0 - 1.0) * ${BASE_DIST_K.toFixed(4)});${B.MARK_OPEN} if (gD == (t.a * 2.0 - 1.0) * ${BASE_DIST_K.toFixed(4)}) gDi = -2;${B.MARK_CLOSE}
    return pow(t.rgb, vec3(2.2));
  }
  return uPal[0];
}
`;
const RENDER_FS = TRACE + `
uniform vec2 uRes; uniform vec3 uCam;            // camera x, y (world), zoom (world units per screen height)
uniform float uFlat, uVeinOn, uVeinW, uBevel, uHeight, uGloss, uKick, uV0, uV1;
uniform float uPulse;   // the colour pulse: ?pulse × K.beatPulse(beats), 0 = off (the colour exactly as before)
uniform vec3 uVein;
uniform vec4 uStr[2]; uniform vec3 uStrCol; uniform float uStrOn;   // strings: pour point (px), top x (px), sag (px)
uniform sampler2D uRip; uniform float uRipple;   // ripples: a tiling gradient field (RG) in paint coordinates
${B.MARK_OPEN}
// the bleed (24-bleed.mjs): uShake = pour point (world), the wobble (world) and the ripple slope this frame (0: still);
// uShakeK = the wobble's and the ripple's wave numbers (radians a world unit), 1 / falloff^2; uBleedOn, uBleedPx (px at
// bleed 1), uBaseBleed (the base's edges)
uniform vec4 uShake, uShakeK; uniform float uBleedOn, uBleedPx, uBaseBleed;
${B.GLSL_OKLAB}${B.MARK_CLOSE}out vec4 o;
void main() {
  vec2 Q = uCam.xy + (gl_FragCoord.xy - 0.5 * uRes) / uRes.y * uCam.z;
${B.MARK_OPEN}  // the shake: the traced point wobbles radially around the pour point and returns (zero mean over a kick)
  if (uShake.z != 0.0) { vec2 r = Q - uShake.xy; float rr = length(r); Q += r / max(rr, 1e-6) * (uShake.z * exp(-rr * rr * uShakeK.z) * sin(uShakeK.x * rr)); }
${B.MARK_CLOSE}  vec2 q = traceOps(Q);
  vec3 col = colourOf(q);
  // the colour beats with the clock: more saturated and a little brighter on the beat (K.PULSE_SAT, K.PULSE_GAIN)
  if (uPulse > 0.0) { float l = dot(col, vec3(0.2126, 0.7152, 0.0722)); col = clamp(mix(vec3(l), col, 1.0 + ${K.PULSE_SAT.toFixed(3)} * uPulse) * (1.0 + ${K.PULSE_GAIN.toFixed(3)} * uPulse), 0.0, 1.0); }
  float d = gD;
  vec2 g = vec2(dFdx(d), dFdy(d)); float gn = max(length(g), 1e-12);
  float dpx = abs(d) / gn;                     // distance to the nearest boundary, in screen pixels
  vec2 nd = sign(d) * g / gn;                  // pointing away from that boundary
${B.MARK_OPEN}  // edges that bleed: the nearest boundary's bleed (its drop's, or the base's), and across it the other paint (outside
  // drop gDi: gDi's own colour; inside it: the paint its rim pushed aside, the colour under its centre), mixed in Oklab
  // half and half on the boundary, fading to none at bleed x uBleedPx
  float bB = 0.0;
  if (uBleedOn > 0.5 && gDi != -1) {
    if (gDi == -2) bB = uBaseBleed; else bB = uOp[3 * gDi + 1].z;
    float bw = bB * uBleedPx;
    if (gDi >= 0 && bw > 0.0 && dpx < bw) {
      vec3 co = uPal[int((d > 0.0 ? uOp[3 * gDi + 1].x : uOp[3 * gDi + 1].w) + 0.5)];
      if (uPulse > 0.0) { float l = dot(co, vec3(0.2126, 0.7152, 0.0722)); co = clamp(mix(vec3(l), co, 1.0 + ${K.PULSE_SAT.toFixed(3)} * uPulse) * (1.0 + ${K.PULSE_GAIN.toFixed(3)} * uPulse), 0.0, 1.0); }
      col = clamp(fromOklab(mix(toOklab(col), toOklab(co), 0.5 * (1.0 - smoothstep(0.0, bw, dpx)))), 0.0, 1.0);
    }
  }
${B.MARK_CLOSE}  // motion damping (flash safety, viz-134-2): where the paint moves fast (around a growing drop, under a stroke)
  // fine stripes sweep past each pixel many times a second; there the veins fade and the paint eases to a dark mid tone
  float mv = smoothstep(uV0, uV1, gV);
  if (uVeinOn > 0.5) col = mix(col, uVein, (1.0 - smoothstep(uVeinW - 0.5, uVeinW + 0.5, dpx)) * (1.0 - smoothstep(0.3 * uV0, uV0, gV))${B.MARK_OPEN} * (1.0 - smoothstep(0.05, 0.4, bB))${B.MARK_CLOSE});
  col = mix(col, vec3(0.035), 0.8 * mv);
  // thick wet paint: a height field in screen pixels, lit by one soft key light, with no extra pass and no extra texture
  // except a 128² ripple field (2 fetches)
  if (uFlat < 0.5) {
    // everything this adds (sheen, glint, ripples, shadow) fades with motion as early as the veins do: gone by uV0
    // (0.10 screen heights a second); with 1 - mv it lasted to uV1 and swept across the paint after a drop (viz-140-1)
    float calm = 1.0 - smoothstep(0.3 * uV0, uV0, gV);
    // the newer paint of a boundary is the upper layer: a rounded lip (steep at the edge, 1.6 bevels wide); the older
    // paint dips into a soft crease. Heights in px: lip uHeight·1.6·uBevel, crease 0.6·uHeight·uBevel
    bool upper = d < 0.0;
    float w = upper ? 1.6 * uBevel : uBevel, x = clamp(dpx / w, 0.0, 1.0), ix = 1.0 - x;
    float h = upper ? 1.0 - ix * ix * ix : x * x * (3.0 - 2.0 * x);
    vec2 grad = (upper ? uHeight * 3.0 * ix * ix : 0.6 * uHeight * 6.0 * x * ix) * nd;   // dH/dpx
${B.MARK_OPEN}    // a bled edge has no lip, crease or contact shadow to outline it
    float lf = 0.0; if (bB > 0.0) { lf = 0.85 * smoothstep(0.05, 0.6, bB); grad *= 1.0 - lf; h = mix(h, 1.0, lf); }
${B.MARK_CLOSE}    // ripples ride with the paint (paint coordinates q), so they never shimmer in place; they fade where the paint is
    // stretched finer than ~1/6 cycle a pixel and at the boundaries (q jumps there), and where it moves fast
    vec2 uv = q * 1.6, ux = dFdx(uv), uy = dFdy(uv);
    float cpp = 20.0 * max(length(ux), length(uy));
    float rf = uRipple * calm * (1.0 - smoothstep(0.06, 0.18, cpp)) * smoothstep(1.0, 3.0, dpx);
    vec2 g1 = textureGrad(uRip, uv, ux, uy).rg * 2.0 - 1.0;
    vec2 g2 = textureGrad(uRip, uv * 2.9 + 0.37, ux * 2.9, uy * 2.9).rg * 2.0 - 1.0;   // a finer layer, 0.35 high
    vec2 rip = (vec2(dot(g1, ux), dot(g1, uy)) + vec2(dot(g2, ux), dot(g2, uy))) * (rf * 0.25 * uRes.y / (1.6 * uCam.z));
${B.MARK_OPEN}    // the shiver: a standing ripple around the pour point on each kick, in the light first
    if (uShake.w != 0.0) { vec2 r = Q - uShake.xy; float rr = length(r); rip += r / max(rr, 1e-6) * (uShake.w * calm * exp(-rr * rr * uShakeK.z) * cos(uShakeK.y * rr)); }
${B.MARK_CLOSE}    float rl = length(rip); if (rl > 0.5) rip *= 0.5 / rl;
    vec3 n = normalize(vec3(-(grad + rip), 1.0));
    // a soft box above the top left of the frame (px): flat paint keeps its colour; lips and ripples that face it
    // catch a broad sheen and a sharp wet glint
    vec3 L = normalize(vec3(-0.25 * uRes.x, 1.25 * uRes.y, 0.9 * uRes.y) - vec3(gl_FragCoord.xy, 0.0)), Hh = normalize(L + vec3(0.0, 0.0, 1.0));
    float diff = max(dot(n, L), 0.0) - L.z;       // 0 on flat paint
    // contact shadow: a lip shades the older paint beside it when it stands between that paint and the light
    float face = upper ? 0.0 : max(dot(-nd, normalize(L.xy)), 0.0);
    float reach = uHeight * 1.6 * uBevel * length(L.xy) / max(L.z, 0.2), sh = face * (1.0 - smoothstep(0.0, reach, dpx));
${B.MARK_OPEN}    if (lf > 0.0) sh *= 1.0 - lf;
${B.MARK_CLOSE}    float ao = upper ? mix(0.88, 1.0, h) : mix(0.72, 1.0, h), nh = max(dot(n, Hh), 0.0);
    float spec = uGloss * (1.0 + 0.1 * uKick) * calm * (0.22 * pow(nh, 32.0) + 0.85 * pow(nh, 160.0));
    // flat paint at 0.82 of its colour, as on #134 (the first view): that leaves every colour room for the highlight;
    // at 1.0 the psych palettes' full channels sat at 255 and clipped (viz-140-1)
    vec3 flatCol = 0.82 * col, lit = flatCol * (1.0 + 0.6 * min(diff, 0.25)) * ao * (1.0 - 0.4 * sh * calm) + spec * vec3(1.0, 0.97, 0.92);
    // light added above the flat colour rolls off into the headroom below 0.97, so highlights never clip (clip gate)
    vec3 hd = max(vec3(0.97) - flatCol, vec3(1e-3));
    col = min(lit, flatCol) + hd * (1.0 - exp(-max(lit - flatCol, vec3(0.0)) / hd));
    // paint strings: thin glossy threads from the pour point up out of the frame
    if (uStrOn > 0.5) for (int k = 0; k < 2; k++) {
      vec4 s = uStr[k]; float top = uRes.y + 24.0, span = top - s.y;
      if (span <= 1.0 || gl_FragCoord.y < s.y) continue;
      float t = (gl_FragCoord.y - s.y) / span, xc = s.x + (s.z - s.x) * t * t + s.w * sin(3.14159 * t);
      float dxdy = ((s.z - s.x) * 2.0 * t + s.w * 3.14159 * cos(3.14159 * t)) / span;
      float dist = abs(gl_FragCoord.x - xc) / sqrt(1.0 + dxdy * dxdy), th = mix(4.5, 2.0, t) * uRes.y / 1440.0;
      float a = 1.0 - smoothstep(th - 0.75, th + 0.75, dist);
      float hl = exp(-pow((gl_FragCoord.x - xc + 0.35 * th) / (0.35 * th + 0.3), 2.0));
      col = mix(col, uStrCol * 0.8 + vec3(0.25 * uGloss * hl), a);   // gloss doubled with the new light: same highlight
    }
  }
  o = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;
const BAKE_FS = TRACE + `
uniform vec2 uBakeSize; uniform vec4 uBakeRect;
out vec4 o;
void main() {
  vec2 Q = uBakeRect.xy + gl_FragCoord.xy / uBakeSize * uBakeRect.zw;
  vec2 q = traceOps(Q);
  vec3 col = colourOf(q);
  o = vec4(pow(col, vec3(1.0 / 2.2)), 0.5 + 0.5 * clamp(gD / ${BASE_DIST_K.toFixed(4)}, -1.0, 1.0));
}`;
const PROBE_FS = TRACE + `
uniform sampler2D uPts;
out vec4 o;
void main() {
  vec2 Q = texelFetch(uPts, ivec2(gl_FragCoord.xy), 0).xy;
  vec2 q = traceOps(Q);
  o = vec4(q, float(gHit), gD);
}`;

// ---------------------------------------------------------------- the scene
export function createScene() {
  let gl = null, W = 0, H = 0, progs = null, vao = null, ubo = null, rip = null;
  const opData = new Float32Array(MAXOPS * 12);
  const base = { tex: [null, null], fbo: [null, null], cur: -1, tw: 0, th: 0, s0: 0 };
  const st = {
    pal: K.palette('canada'), palKey: '', live: [], pending: [], history: [], opLog: [], lastBeat: null, frames: 0,
    bake: null, bakes: [], forceBake: false, pour: null, view: null, metrics: {},
    triggerLog: [], triggerEnv: [0, 0, 0, 0], trig: [], lastTrigDrop: -1e9, kickEnv: 0, seed: 1,
  };
  // the tilted plane: deg the slewed knob angle, eff with the kick's breath, S the plane's scroll (heights, up the screen),
  // c its speed, trim the coverage trim, dark the view's estimated dark share, ever: the plane has been tipped
  const newTilt = () => ({ deg: null, target: 0, eff: 0, S: 0, c: 0, trim: 1, ever: false, dark: null, darkLog: [], lastNow: null,
    feedNext: -1e9, feeds: 0, speed: 0, speedNorm: 0, moving: false, slewMax: 0, lifts: 0 });
  st.tilt = newTilt();
  // each op's group (WeakMap: never in the op's own fields, so the op log and truth 9 are as before):
  // { h0, s0 (S when its first op went live), g (downhill drift), lift, endBeat, frozen (baked: no more drift) }
  const grp = new WeakMap();
  // the bleed (24-bleed.mjs), display only: each drop's agitation a (its bleed) and the colour under its centre when it
  // fell (the paint its rim pushed aside), in a WeakMap like grp so the ops, the op log and the float64 trace are as
  // before. code: the bleed code is compiled (false only under ?qaBleedOff=1, the proof's "off": main's shaders and calls)
  const bl = new WeakMap();
  const newBleed = () => ({ knob: 0, src: null, baseBleed: 0, lastNow: null, onset: { on: false, t: null }, eKickT: null,
    shake: 0, env: 0, g: 1, w: 1, kicks: 0, energyKicks: 0, lastKick: undefined, blurLast: 0, blurs: 0, shakeMax: 0, shakeFrames: 0, added: 0 });
  st.bleed = newBleed(); let bleedCode = true;
  let cpuBase = null;   // the base's colours on a BASE_GRID over BASE_RECT (built with the bake), for the coverage estimate
  // an op's shift up the screen now (heights): the scroll since it went live, minus its drift, plus its lift. 0 at tilt 0.
  const shiftOf = op => { const G = grp.get(op); return !G || G.s0 === null ? 0 : st.tilt.S - G.s0 - G.g + G.lift; };
  // an op at beat b as it is drawn: K.effective with its group's shift on its centre
  function shifted(op, b, dy = shiftOf(op)) {
    const e = K.effective(op, b);
    if (dy !== 0) { if (e.type === K.COMB) e.by += dy; else e.cy += dy; }
    return e;
  }
  const baseOff = () => st.tilt.S - (base.s0 || 0);   // how far the base has scrolled up since it was baked

  function compile(fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, bleedCode ? src : B.stripBleed(src)); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < nu; i++) { const info = gl.getActiveUniform(p, i), loc = gl.getUniformLocation(p, info.name); if (loc) u[info.name.replace(/\[0\]$/, '')] = loc; }
    const known = new Proxy(u, { get: (o, k) => (k in o ? o[k] : null) });   // optimised-out uniforms set as no-ops
    const bi = gl.getUniformBlockIndex(p, 'Ops'); if (bi !== gl.INVALID_INDEX) gl.uniformBlockBinding(p, bi, 0);
    return { p, u: known };
  }
  function baseTex(w, h) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, null);
    return [t, f];
  }
  function ensureBase(bakeScale) {   // texels per world unit: 1440 × bakeScale (a 1440p screen pixel at scale 1)
    const max = Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    const k = Math.min(1440 * bakeScale, max / BASE_RECT[2], max / BASE_RECT[3]);
    const tw = Math.round(BASE_RECT[2] * k), th = Math.round(BASE_RECT[3] * k);
    if (base.tw === tw && base.th === th) return;
    freeBase();
    for (let i = 0; i < 2; i++) [base.tex[i], base.fbo[i]] = baseTex(tw, th);
    base.tw = tw; base.th = th; base.cur = -1;
  }
  function freeBase() { for (let i = 0; i < 2; i++) { if (base.tex[i]) { gl.deleteTexture(base.tex[i]); gl.deleteFramebuffer(base.fbo[i]); } base.tex[i] = base.fbo[i] = null; } base.tw = base.th = 0; base.cur = -1; cpuBase = null; }
  // the ripple field: 24 waves with integer wave vectors (3–7 cycles a tile, so it tiles), its gradient in RG
  // (±1 = the largest), mipmapped so stretched paint averages it away instead of aliasing. The same field every run.
  function rippleTex() {
    const N = 128, waves = [], g = new Float32Array(N * N * 2), data = new Uint8Array(N * N * 4);
    let s = 0x2545f491; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    while (waves.length < 24) {
      const kx = Math.round(rnd() * 14 - 7), ky = Math.round(rnd() * 14 - 7), k = Math.hypot(kx, ky);
      if (k >= 3 && k <= 7) waves.push([kx, ky, 1 / k, rnd() * 2 * Math.PI]);
    }
    let gmax = 1e-9;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      let gx = 0, gy = 0;
      for (const [kx, ky, a, ph] of waves) { const c = -a * 2 * Math.PI * Math.sin(2 * Math.PI * (kx * i + ky * j) / N + ph); gx += c * kx; gy += c * ky; }
      g[2 * (j * N + i)] = gx; g[2 * (j * N + i) + 1] = gy; gmax = Math.max(gmax, Math.abs(gx), Math.abs(gy));
    }
    for (let p = 0; p < N * N; p++) data.set([Math.round(127.5 + 127.5 * g[2 * p] / gmax), Math.round(127.5 + 127.5 * g[2 * p + 1] / gmax), 128, 255], 4 * p);
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, data); gl.generateMipmap(gl.TEXTURE_2D);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return t;
  }
  function resize(w, h) { W = w; H = h; }
  function init(g, { width, height, seed = 1, bleed = true }) {
    gl = g; st.seed = seed; W = width; H = height; bleedCode = bleed !== false;
    gl.getExtension('EXT_color_buffer_float');
    progs = { render: compile(RENDER_FS), bake: compile(BAKE_FS), probe: compile(PROBE_FS) };
    rip = rippleTex();
    vao = gl.createVertexArray();
    ubo = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, ubo); gl.bufferData(gl.UNIFORM_BUFFER, opData.byteLength, gl.DYNAMIC_DRAW); gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  }
  function dispose() {
    if (!gl) return; freeBase(); if (rip) gl.deleteTexture(rip); rip = null;
    for (const p of Object.values(progs || {})) gl.deleteProgram(p.p);
    gl.deleteBuffer(ubo); gl.deleteVertexArray(vao); gl = null;
  }

  // ---------------------------------------------------------------- ops
  const inputsOf = ctl => ({ seed: ctl.seed ?? st.seed, dropScale: ctl.dropScale, cellsPerDrop: ctl.cellsPerDrop, blackShare: ctl.blackShare, tines: ctl.tines,
    tineDepth: ctl.tineDepth, tineSharp: ctl.tineSharp, vortexOn: ctl.vortexOn, pourRate: ctl.pourRate, bassSwirl: ctl.bassSwirl, camDrift: ctl.camDrift,
    beatFx: ctl.beatFx !== false });   // ?beatFx=0: the clock no longer stirs the paint (K.songOps)
  // group: the group these ops join (a dragged pour's segments); none = a new group for this event (H0[cause] thick)
  function queue(ops, now, cause, group = null) {
    const G = group || { h0: H0[cause] || 0, s0: null, g: 0, lift: 0, endBeat: -Infinity, frozen: false, v: 0 };
    for (const op of ops) { op.cause = cause; op.created = now; st.pending.push(op); grp.set(op, G); G.endBeat = Math.max(G.endBeat, op.start + (op.dur > 0 ? op.dur : 0)); }
    st.pending.sort((a, b) => a.start - b.start);
    return G;
  }
  // move ops whose start has come into the live list (newest last; during a pour, below the pour so it stays on top)
  function admit(beats, now, msPerBeat) {
    while (st.pending.length && st.pending[0].start <= beats + 1e-9 && st.live.length < MAXOPS) {
      const op = st.pending.shift();
      const G = grp.get(op); if (G && G.s0 === null) G.s0 = st.tilt.S;   // its group rides the plane from here
      op.perfStart = now; op.syncMs = (beats - op.start) * msPerBeat;   // how late after its beat it went live (ms)
      const pi = st.live.findIndex(o => o.role === 'pour' && beats < o.start + o.dur);
      if (pi >= 0 && op.role !== 'pour') st.live.splice(pi, 0, op); else st.live.push(op);
      st.history.push(op); if (st.history.length > HISTORY_MAX) st.history.shift();
      if (op.type === K.DROP) bleedAdmit(op, beats);
      st.opLog.push({ tBeat: op.start, type: K.TYPE_NAMES[op.type], role: op.role, cause: op.cause, epoch: st.epochId, syncMs: op.syncMs,
        frame: st.frames, baking: !!st.bake, queuedMs: now - op.created, measured: globalThis.__qaFTon === true, params: paramsOf(op) });
      if (st.opLog.length > HISTORY_MAX) st.opLog.shift();
      if (op.role === 'pour') st.pour = op;
      if (op.role === 'drop') st.lastDropColour = op.colour;
    }
    while (st.pending.length > 512) st.pending.shift();
  }
  // a new drop: agitation 0, and the colour under its centre among the older paint (the live ops below it, then the base)
  function bleedAdmit(op, beats) {
    const i = st.live.indexOf(op), below = st.live.slice(0, i < 0 ? st.live.length : i).map(o => shifted(o, beats)), e = shifted(op, beats);
    const t = K.trace(below, e.cx, e.cy), under = t.hit >= 0 ? below[t.hit].colour : base.cur >= 0 ? gridAt(cpuBase, t.x, t.y - baseOff()) : 0;
    bl.set(op, { a: 0, under });
    if (op.role === 'drop' || op.role === 'pour' || op.role === 'feed') st.bleed.src = op;   // the pour point: the newest pour
  }
  const bleedOf = op => { const b = bl.get(op); return b ? b.a : 0; };
  const paramsOf = op => { const p = {}; for (const [k, v] of Object.entries(op)) if (!['cause', 'created', 'perfStart', 'syncMs', 'role'].includes(k)) p[k] = typeof v === 'number' ? +v.toPrecision(12) : v; return p; };
  // dyOf(op, i): the op's shift up the screen (the tilted plane; 0 at tilt 0, so every value is main's)
  function pack(ops, beats, bpm = st.bpm || 120, dyOf = shiftOf) {
    opData.fill(0);
    ops.forEach((op, i) => {
      const e = K.effective(op, beats), o = i * 12, v = K.rateOf(op, beats, bpm), dy = dyOf(op, i);
      if (e.type === K.DROP) { const b = bl.get(op), a = b ? b.a : 0; opData.set([1, e.cx, e.cy + dy, e.r, e.colour, v, a, a > 0 ? b.under : 0], o); }
      else if (e.type === K.COMB) opData.set([2, e.bx, e.by + dy, e.mx, e.my, e.z, e.u, e.lam, e.sp, e.n, v, 0], o);
      else opData.set([3, e.cx, e.cy + dy, e.z, e.u, e.r0, e.lam, e.hmin, e.ring, K.swirlReach(e), v, 0], o);
    });
    gl.bindBuffer(gl.UNIFORM_BUFFER, ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, opData); gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  }
  // off: how far the base has scrolled up the screen since it was baked (0 at tilt 0: BASE_RECT as before)
  function setTrace(pr, n, off = baseOff()) {
    const u = pr.u; gl.uniform1i(u.uN, n);
    const cols = new Float32Array(48); st.pal.colours.forEach((h, i) => { if (i < 16) cols.set(K.rgb(h).map(K.linear), i * 3); });
    gl.uniform3fv(u.uPal, cols);
    gl.uniform4fv(u.uBaseRect, [BASE_RECT[0], BASE_RECT[1] + off, BASE_RECT[2], BASE_RECT[3]]); gl.uniform1f(u.uBaseOn, base.cur >= 0 ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, base.cur >= 0 ? base.tex[base.cur] : null); gl.uniform1i(u.uBase, 0);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ubo);
  }

  // a fresh canvas: no paint, no ops (the page calls it on Play, so the song starts from the ground)
  function reset() {
    Object.assign(st, { live: [], pending: [], history: [], opLog: [], lastBeat: null, bake: null, bakes: [], pour: null, trig: [], lastTrigDrop: -1e9, kickBeat: undefined, lastDropColour: undefined, lastBakeEnd: undefined, userPour: null, pourRelease: false, pourAt: null, pourInfo: null, userGroup: null });
    base.cur = -1; st.bleed = newBleed();
    const deg = st.tilt.deg; st.tilt = newTilt(); st.tilt.deg = deg; base.s0 = 0; cpuBase = null;   // the plane back at 0, the angle kept
  }
  // at (page extra, trigger 2 only): where to pour, as screen fractions { x, y } (0–1, y up); none = a seeded point.
  // Trigger 2 is a hold: holdMs > 0 pours for that long; 0 pours until release(2) (or POUR_MAX_S).
  function press(slot, holdMs = 0, now = performance.now(), at = null) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: null, quantisedTo: null, fired: null, at };
    st.triggerLog.push(e); if (st.triggerLog.length > 256) st.triggerLog.shift();
    st.trig.push({ slot, e });
    if (slot === 2) st.pourAt = null;   // a new press: moves from here on follow it
    return true;
  }
  // minBeats: the shortest pour (a tap), counted from the pour's first segment (a dragged pour is a chain of segments)
  function endUserPour(beats, tRelease, minBeats = POUR_MIN_BEATS) {
    const o = st.userPour; if (!o) return;
    const d = Math.min(o.dur, Math.max(minBeats, beats - o.start));
    o.dur = d; o.r = Math.sqrt(o.pour * d / Math.PI); o.held = false;   // the same object is live and in the history
    const G = grp.get(o); if (G) G.endBeat = o.start + d;   // the pour stops feeding: its paint starts to set
    if (st.userPourEvent && tRelease !== undefined) st.userPourEvent.holdMs = tRelease - st.userPourEvent.t;
    st.userPour = null;
  }
  function release(slot, now = performance.now()) {
    if (slot !== 2) return false;
    st.pourRelease = true; st.pourReleaseT = now;
    return true;
  }
  // the finger moved while pour here is held: at = screen fractions { x, y } (y up). The frame turns the latest one into
  // the next pour segment (K.pourDragStep: one at most every K.POUR_SEG_BEATS), so many move events make no burst.
  function move(slot, at) {
    if (slot !== 2 || !at || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return false;
    st.pourAt = { x: Math.max(0, Math.min(1, at.x)), y: Math.max(0, Math.min(1, at.y)) };
    return true;
  }

  // ---------------------------------------------------------------- the tilted plane (see TILT)
  const sinceEndS = (G, beats, bpm) => (beats - G.endBeat) * 60 / bpm;
  // an op's paint has set: its group no longer slides (baked, never thick, or thinned to 0)
  function isSet(op, beats, bpm) { const G = grp.get(op); return !G || G.frozen || G.h0 <= 0 || thicknessAt(G.h0, sinceEndS(G, beats, bpm)) <= 0; }
  // the CPU copy of the base: colour indices on BASE_GRID over BASE_RECT
  function gridAt(g, x, y) {
    if (!g) return 0;
    const [GW, GH] = TILT.BASE_GRID, i = Math.floor((x - BASE_RECT[0]) / BASE_RECT[2] * GW), j = Math.floor((y - BASE_RECT[1]) / BASE_RECT[3] * GH);
    return i >= 0 && j >= 0 && i < GW && j < GH ? g[j * GW + i] : 0;
  }
  // the rows of the bake's tile on the CPU: the baked ops (as the GPU bakes them), else the old copy where the old base was
  function bakeGridRows(b, tile) {
    const [GW, GH] = TILT.BASE_GRID, rows = Math.ceil(GH / BAKE_TILES);
    for (let j = tile * rows; j < Math.min(GH, (tile + 1) * rows); j++) for (let i = 0; i < GW; i++) {
      const t = K.trace(b.eff, BASE_RECT[0] + BASE_RECT[2] * (i + 0.5) / GW, BASE_RECT[1] + BASE_RECT[3] * (j + 0.5) / GH);
      b.grid[j * GW + i] = t.hit >= 0 ? b.eff[t.hit].colour : base.cur >= 0 ? gridAt(b.oldGrid, t.x, t.y - b.off) : 0;
    }
  }
  // the view's dark share (the ground and black paint) on a GRID of points, traced as the shader does
  function estimateDark(beats, cam, aspect) {
    const [nx, ny] = TILT.GRID, eff = st.live.map(o => shifted(o, beats)), off = baseOff();
    let dark = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const t = K.trace(eff, cam.x + ((i + 0.5) / nx - 0.5) * aspect * cam.zoom, cam.y + ((j + 0.5) / ny - 0.5) * cam.zoom);
      const c = t.hit >= 0 ? eff[t.hit].colour : base.cur >= 0 ? gridAt(cpuBase, t.x, t.y - off) : 0;
      if (c === 0 || !(st.pal.L[c] >= 0.03)) dark++;
    }
    return dark / (nx * ny);
  }
  function stepTilt(ctl, inp, beats, bpb, bpm, now, kickAge, aspect) {
    const T = st.tilt, dt = T.lastNow === null ? 0 : Math.max(0, Math.min(0.1, (now - T.lastNow) / 1000));
    T.lastNow = now;
    // the angle: the knob's target, slewed (≤ 60 degrees a second), plus the kick's breath
    T.target = clampN(Number.isFinite(+ctl.tilt) ? +ctl.tilt : 0, 0, TILT.MAX);
    const prev = T.deg; T.deg = slewTilt(T.deg, T.target, dt);
    if (prev !== null && dt > 0) T.slewMax = Math.max(T.slewMax, Math.abs(T.deg - prev) / dt);
    T.eff = tiltEffective(T.deg, kickAge, ctl.beatGain);
    if (T.eff > 0) T.ever = true;
    // every live group slides by the thin-film law; the measured speed: thick paint's area-weighted downhill speed
    const seen = new Set(); let w = 0, wv = 0, wh2 = 0;
    for (const op of st.live) {
      const G = grp.get(op); if (!G) continue;
      if (!seen.has(G)) { seen.add(G); G.v = driftStep(G, T.eff, dt, sinceEndS(G, beats, bpm)); }
      if (op.type !== K.DROP || G.frozen) continue;
      const h = thicknessAt(G.h0, sinceEndS(G, beats, bpm)); if (!(h > 0)) continue;
      const r = K.effective(op, beats).r, a = Math.PI * r * r * h;
      w += a; wv += a * G.v; wh2 += a * h * h;
    }
    T.moving = w > 0;
    if (dt > 0) {
      const k = 1 - Math.exp(-dt / 1), inst = w > 0 ? wv / w : 0, norm = wh2 > 0 ? wv / wh2 : 0;
      T.speed += (inst - T.speed) * k; T.speedMax = Math.max(T.speedMax || 0, inst);
      if (wh2 > 0) { T.speedNorm = norm; T.speedNormMax = Math.max(T.speedNormMax || 0, norm); }
    }
    // the camera follows the flow: the plane scrolls up the screen (0 at tilt 0), trimmed by the coverage
    T.trim += (trimTarget(T.dark) - T.trim) * (1 - Math.exp(-dt / TILT.TRIM_TAU));
    T.c = scrollSpeed(T.eff, T.trim);
    T.S += T.c * dt;
    // the coverage, every EST_FRAMES frames (CPU, from the same trace)
    if (st.frames % TILT.EST_FRAMES === 0) {
      T.dark = estimateDark(beats, K.cameraAt(beats, bpb, inp.camDrift), aspect);
      T.darkLog.push({ t: now, dark: T.dark, deg: T.deg }); if (T.darkLog.length > 2000) T.darkLog.shift();
    }
    // the pour feeds near the top while the view is too dark: one drop at a time (each grows flash-safe, K.growSeconds),
    // on a beat, at most one every FEED_BEATS
    if (T.eff >= 1 && T.dark !== null && T.dark > TILT.FEED_DARK && !ctl.freeze) {
      const at = Math.floor(beats + 1e-6) + 1;
      const busy = st.pending.some(o => o.cause === 'tilt-feed') || st.live.some(o => o.cause === 'tilt-feed' && K.progress(o, beats) < 1);
      if (at >= T.feedNext && !busy) {
        const cam = K.cameraAt(at, bpb, inp.camDrift), r = K.rngAt(inp.seed, 9, at);
        const big = st.pal.big.filter(c => c !== 0 && c !== st.lastDropColour), colour = big.length ? big[Math.floor(r() * big.length)] : st.pal.big[0];
        const R = (0.12 + 0.08 * r()) * cam.zoom, cx = cam.x + (r() - 0.5) * 0.8 * aspect * cam.zoom, cy = cam.y + (0.1 + 0.25 * r()) * cam.zoom;
        const dur = K.growSeconds(R / cam.zoom, st.pal.L[colour] - st.pal.L[0], 60 / bpm) * bpm / 60;
        queue([{ type: K.DROP, start: at, dur, cx, cy, r: R, colour, role: 'feed' }], now, 'tilt-feed');
        T.feedNext = at + TILT.FEED_BEATS; T.feeds++;
      }
    }
  }
  // ---------------------------------------------------------------- the bleed (see 24-bleed.mjs)
  // every frame: the knob, the kick (the clock's, or in no-beat mode the music's own onsets) times the beat gain's capped
  // term, every live drop's agitation, and the shake's uniforms: [pour x, y (world), wobble (world), ripple slope],
  // [wobble and ripple wave numbers (radians a world unit), 1 / falloff^2, 0]. All 0 at knob 0 and g 0.
  function stepBleed(ctl, beats, now, kickAge, cam) {
    const L = st.bleed, dt = L.lastNow === null ? 0 : Math.max(0, Math.min(0.1, (now - L.lastNow) / 1000));
    L.lastNow = now;
    L.knob = bleedCode ? Math.max(0, Math.min(1, Number.isFinite(+ctl.bleed) ? +ctl.bleed : 0)) : 0;
    L.g = B.shakeGain(ctl.beatGain); L.w = Number.isFinite(+ctl.beatWeight) ? Math.max(0, Math.min(1, +ctl.beatWeight)) : 1;
    if (st.kickBeat !== undefined && st.kickBeat !== L.lastKick) { L.lastKick = st.kickBeat; L.kicks++; }
    if (B.energyOnset(L.onset, L.w < 1 ? ctl.energyKick : 0, now / 1000)) { L.eKickT = now / 1000; L.energyKicks++; }
    const eAge = L.eKickT === null ? 99 : now / 1000 - L.eKickT, gg = bleedCode ? L.g : 0;
    L.shake = gg * (L.w * B.shakeWave(kickAge) + (1 - L.w) * B.shakeWave(eAge));
    L.env = gg * (L.w * B.kickEnv(kickAge) + (1 - L.w) * B.kickEnv(eAge));
    L.shakeMax = Math.max(L.shakeMax, Math.abs(L.shake)); if (L.shake !== 0) L.shakeFrames++;
    const P = L.src ? shifted(L.src, beats) : null;
    for (const op of st.live) {
      const b = bl.get(op); if (!b) continue;
      const e = P ? shifted(op, beats) : null;
      const a0 = b.a;
      b.a = B.agitate(b.a, { dt, knob: L.knob, shake: L.env, d: P ? B.dropDistance(e.cx, e.cy, e.r, P.cx, P.cy, cam.zoom) : Infinity });
      L.added += b.a - a0;
    }
    const z = cam.zoom, on = P && L.shake !== 0;
    return {
      on: L.knob > 0 ? 1 : 0,
      shake: on ? [P.cx, P.cy, B.BLEED.SHAKE_DISP * z * L.shake, B.BLEED.SHAKE_RIPPLE * L.shake] : [0, 0, 0, 0],
      k: on ? [2 * Math.PI / (B.BLEED.SHAKE_DISP_WAVE * z), 2 * Math.PI / (B.BLEED.SHAKE_RIPPLE_WAVE * z), 1 / (B.BLEED.SHAKE_FALL * z) ** 2, 0] : [0, 0, 0, 0],
    };
  }
  function bleedView() {
    const L = st.bleed, P = L.src ? shifted(L.src, st.beats ?? 0) : null, zoom = st.view ? st.view.cam.zoom : 1, rows = [];
    for (const op of st.live) { const b = bl.get(op); if (!b) continue; const e = shifted(op, st.beats ?? 0); rows.push({ a: b.a, d: P ? B.dropDistance(e.cx, e.cy, e.r, P.cx, P.cy, zoom) : null }); }
    const mean = xs => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
    const near = rows.filter(r => r.d !== null && r.d < B.BLEED.FALL / 2), far = rows.filter(r => r.d !== null && r.d > 2 * B.BLEED.FALL);
    return { code: bleedCode, knob: L.knob, g: L.g, w: L.w, shake: L.shake, env: L.env, kicks: L.kicks, energyKicks: L.energyKicks,
      shakeMax: L.shakeMax, shakeFrames: L.shakeFrames, added: L.added,
      drops: rows.length, agMean: mean(rows.map(r => r.a)), agMax: rows.length ? Math.max(...rows.map(r => r.a)) : 0,
      agNear: mean(near.map(r => r.a)), agFar: mean(far.map(r => r.a)), nNear: near.length, nFar: far.length,
      baseBleed: L.baseBleed, blurLast: L.blurLast, blurs: L.blurs, pour: P ? { x: P.cx, y: P.cy } : null };
  }
  // TT3 on the scene's own step: a band twice as thick advances 4x as far (the h^2 law)
  function lawCheck(deg = 45) {
    const a = { h0: 1, g: 0, frozen: false }, b = { h0: 2, g: 0, frozen: false };
    for (let f = 0; f < 60; f++) { driftStep(a, deg, 1 / 60, -1); driftStep(b, deg, 1 / 60, -1); }
    return { deg, thin: a.g, thick: b.g, ratio: a.g > 0 ? b.g / a.g : null };
  }
  function tiltView() {
    const T = st.tilt, last = T.darkLog.length ? T.darkLog[T.darkLog.length - 1].t : 0, win = T.darkLog.filter(x => x.t >= last - 8000).map(x => x.dark);
    const shifts = st.live.map(o => Math.abs(shiftOf(o)));
    return { deg: T.deg, target: T.target, eff: T.eff, ever: T.ever, S: T.S, scroll: T.c, trim: T.trim, baseOff: baseOff(),
      still: T.S === 0 && baseOff() === 0 && shifts.every(s => s === 0), shiftMax: shifts.length ? Math.max(...shifts) : 0,
      dark: T.dark, darkAvg: win.length ? win.reduce((s, x) => s + x, 0) / win.length : null, darkMax: win.length ? Math.max(...win) : null,
      darkMin: win.length ? Math.min(...win) : null, darkSamples: win.length, darkMaxAll: T.darkLog.length ? Math.max(...T.darkLog.map(x => x.dark)) : null,
      speed: T.speed, speedMax: T.speedMax || 0, speedNorm: T.speedNorm, speedNormMax: T.speedNormMax || 0, moving: T.moving,
      slewMax: T.slewMax, feeds: T.feeds, lifts: T.lifts, law: lawCheck(), camera: TILT.SCROLL > 0 ? 'scroll' : 'fixed' };
  }

  function frame({ target = null, beats, bpb = 4, bpm = 120, hits = [], controls: ctl, now = performance.now() }) {
    const fw = target ? target.width : W, fh = target ? target.height : H;
    W = fw; H = fh;
    const msPerBeat = 60000 / bpm, perfOf = b => now - (beats - b) * msPerBeat;
    const pk = `${ctl.palette}|${ctl.seed}`;
    if (pk !== st.palKey) { st.pal = K.palette(ctl.palette); st.palKey = pk; }
    ensureBase(ctl.bakeScale);
    const inp = inputsOf(ctl), ev = { bpb, bpm };
    // --- the song and the drums since the last frame (the clock jumped back or far ahead: start from here)
    // (a jump of more than a bar, as forceDrop makes, starts at the current beat, so a drop it lands on still fires)
    // A small step back (the clock's output latency settling: up to 168 ms at 4K in viz-134-2) is not a seek: hold,
    // fire nothing until the clock passes the last beat seen again. Resetting there re-fired the current beat's ops
    // late (truth 8) and split the op log (truth 9).
    if (st.lastBeat === null || beats < st.lastBeat - 0.5 || beats - st.lastBeat > bpb) {
      st.lastBeat = Math.floor(beats + 1e-9) - 1e-6;
      st.pending = []; st.epoch = st.lastBeat; st.epochId = (st.epochId || 0) + 1;
    } else if (beats < st.lastBeat) st.backSteps = (st.backSteps || 0) + 1;
    st.inp = inp; st.bpb = bpb; st.bpm = bpm; st.pat = ctl.pattern || null;
    for (const e of K.eventsIn(st.lastBeat, beats, bpb, hits)) {
      if (e.kind === 'kick') st.kickBeat = e.beat;
      const ops = ctl.freeze ? [] : K.songOps(e, inp, st.pal, bpb, bpm);
      if (ops.length) {
        const G = queue(ops, now, e.kind);
        // tipped: the section's drop pours near the top of the view and runs down from there (its rings and cells with it)
        const d = e.kind === 'drop' && st.tilt.eff >= 1 ? ops.find(o => o.role === 'drop') : null;
        if (d) { const c = K.cameraAt(e.beat, bpb, inp.camDrift); G.lift = c.y + TILT.LIFT * c.zoom - d.cy; st.tilt.lifts++; }
      }
    }
    st.lastBeat = Math.max(st.lastBeat, beats);
    // --- triggers: 1 drop (beat; ignored while a trigger drop grows), 2 pour here (now, a hold), 3 vortex (beat),
    // 4 comb (beat). Their ops are logged with cause trigger<N>, so truth 9 replays the song without them
    const nextBeat = Math.floor(beats + 1e-6) + 1;
    for (const { slot, e } of st.trig.splice(0)) {
      const at = slot === 2 ? beats : nextBeat;
      let ops = [];
      if (slot === 1) {
        if (beats < st.lastTrigDrop) { e.fired = false; continue; }
        ops = K.opsFor({ ...ev, kind: 'drop', beat: at }, { ...inp, cellsPerDrop: 0 }, st.pal).filter(o => o.role === 'drop');
        for (const o of ops) {   // a colour other than the last big drop's, and its growth time for that colour
          const big = st.pal.big.filter(c => c !== st.lastDropColour); o.colour = big[Math.floor(K.rngAt(inp.seed, 7, at)() * big.length)];
          o.dur = K.growSeconds(o.r / K.cameraAt(at, bpb, inp.camDrift).zoom, st.pal.L[o.colour] - st.pal.L[0], 60 / bpm) * bpm / 60;
        }
        st.lastTrigDrop = at + (ops[0] ? ops[0].dur : 1);
      } else if (slot === 2) {
        // pour here: one drop growing at a constant area rate (the pour law) from the touched point while held, in the
        // pour colour (macro 4). Its rate is POUR_SHARE of the flash bounds the song's drops grow at: the 10° window
        // rise (2 A_w / ΔL) and the push on the paint around it (A_MOVE), both in screen heights² a second
        const cam = K.cameraAt(at, bpb, inp.camDrift), beatSec = 60 / bpm, colour = pourColourOf(ctl.pourColour ?? 0.5, st.pal);
        let cx, cy;
        if (e.at) { cx = cam.x + (e.at.x - 0.5) * (fw / fh) * cam.zoom; cy = cam.y + (e.at.y - 0.5) * cam.zoom; }
        else { const r = K.rngAt(inp.seed, 8, at); cx = cam.x + (r() - 0.5) * 0.5 * cam.zoom; cy = cam.y + (r() - 0.5) * 0.4 * cam.zoom; }
        const dL = Math.max(0.05, Math.abs(st.pal.L[colour] - st.pal.L[0]));
        const rate = POUR_SHARE * Math.min(2 * K.WINDOW_AREA / dL, K.A_MOVE) * beatSec * cam.zoom * cam.zoom;   // area a beat
        const maxDur = POUR_MAX_S / beatSec, dur = e.holdMs > 0 ? Math.min(maxDur, Math.max(POUR_MIN_BEATS, e.holdMs / 1000 / beatSec)) : maxDur;
        if (st.userPour) endUserPour(beats);   // one pour at a time: a new press ends the last
        ops = [{ type: K.DROP, start: at, dur, cx, cy, r: Math.sqrt(rate * dur / Math.PI), pour: rate, colour, role: 'pour', held: !(e.holdMs > 0) }];
        st.userPour = ops[0]; st.userPourEvent = e; e.moves = [];
        st.pourInfo = { t0: at, maxDur, rate, colour };
        st.userGroup = queue(ops, now, 'trigger2'); ops = [];   // one group for the press: its segments ride together
        e.fired = true; e.quantisedTo = perfOf(at); e.target = at; st.userPour.trigger = 2;
        continue;
      }
      else if (slot === 3) ops = K.opsFor({ ...ev, kind: 'snare', beat: at }, { ...inp, vortexOn: true }, st.pal).map(o => ({ ...o, r0: o.r0 * 2, z: o.z * 2, lam: o.lam * 2, hmin: o.hmin * 2, dur: 0.5 }));
      else if (slot === 4) ops = K.opsFor({ ...ev, kind: 'kick', beat: at }, { ...inp, tines: 1 }, st.pal);
      e.fired = ops.length > 0; e.quantisedTo = perfOf(at); e.target = at;
      for (const o of ops) o.trigger = slot;
      queue(ops, now, `trigger${slot}`);
    }
    // a held pour follows the finger: the latest move becomes the next segment (logged with the press, cause trigger2)
    if (st.userPour && st.userPour.held && st.pourAt && st.pourInfo) {
      const cam = K.cameraAt(beats, bpb, inp.camDrift), a = st.pourAt;
      // the finger in the pour's own frame (its group may have slid and scrolled since the press)
      const tx = cam.x + (a.x - 0.5) * (fw / fh) * cam.zoom, ty = cam.y + (a.y - 0.5) * cam.zoom - shiftOf(st.userPour);
      const nx = K.pourDragStep(st.userPour, [tx, ty], beats, st.pourInfo, cam.zoom);
      if (nx) {
        nx.trigger = 2; nx.segment = (st.userPour.segment || 0) + 1; st.userPour = nx;
        queue([nx], now, 'trigger2', st.userGroup || null);
        const pe = st.userPourEvent; if (pe && pe.moves) { pe.moves.push({ t: now, at: { ...a }, beat: beats, cx: nx.cx, cy: nx.cy }); if (pe.moves.length > 256) pe.moves.shift(); }
      }
    }
    // the pour ends at release (at least POUR_MIN_BEATS from its first segment), or on its own at POUR_MAX_S
    if (st.pourRelease) {
      if (st.userPour && st.userPour.held) endUserPour(beats, st.pourReleaseT, st.pourInfo ? Math.max(0, POUR_MIN_BEATS - (st.userPour.start - st.pourInfo.t0)) : POUR_MIN_BEATS);
      st.pourRelease = false; st.pourAt = null;
    }
    if (st.userPour && beats >= st.userPour.start + st.userPour.dur) st.userPour = null;
    admit(beats, now, msPerBeat);
    for (const e of st.triggerLog) if (e.fired && e.firedAt === null && e.target !== undefined && beats >= e.target) e.firedAt = now;
    // --- bake: when the ops near opsMax (or forced), bake the finished oldest ops in 8 row tiles, then drop them
    if (!st.bake) {
      // tipped once: only paint that has set (stopped sliding) is baked, so the base never stops paint that still moves
      const n0 = (() => { let n = 0; while (n < st.live.length && K.progress(st.live[n], beats) >= 1 && !(st.live[n].role === 'pour' && beats < st.live[n].start + st.live[n].dur) && (!st.tilt.ever || isSet(st.live[n], beats, bpm))) n++; return n; })();
      // a bake must take a good share of the ops and not follow the last one too closely, or a short finished prefix
      // starts bake after bake (viz-134-3: every run baked, GPU p50 5.43 → 6.05 ms)
      const due = st.live.length >= Math.min(MAXOPS, ctl.opsMax) - BAKE_HEADROOM && n0 >= Math.max(8, st.live.length / 3) && now - (st.lastBakeEnd ?? -1e9) > 4000;
      if ((due || st.forceBake) && n0 > 0) {
        st.bake = { n0, tile: 0, dst: base.cur === 0 ? 1 : 0, ops: st.live.slice(0, n0), t0: now, beat: beats, forced: st.forceBake };
        // the plane at the bake's start, kept for all its tiles (no seam): the ops' shifts, the scroll, the old base's offset;
        // the baked ops' groups drift no more, so after the swap they ride the plane with the new base
        const b = st.bake;
        b.dy = b.ops.map(o => shiftOf(o)); b.S0 = st.tilt.S; b.off = baseOff();
        for (const o of b.ops) { const G = grp.get(o); if (G) G.frozen = true; }
        b.eff = b.ops.map((o, i) => shifted(o, beats, b.dy[i])); b.grid = new Uint8Array(TILT.BASE_GRID[0] * TILT.BASE_GRID[1]); b.oldGrid = cpuBase;
        // the bleed: this bake blurs the old base a little more (0 at knob 0), and the base's edges take the baked drops' bleed
        const drops = b.ops.filter(o => o.type === K.DROP);
        b.blur = bleedCode && base.cur >= 0 ? B.bakeBlur(st.bleed.knob) : 0;
        b.bleed = drops.length ? drops.reduce((s, o) => s + bleedOf(o), 0) / drops.length : 0;
      }
      st.forceBake = false;
    }
    gl.bindVertexArray(vao); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    // warm the bake program once on the first frame (1 texel, no ops): drivers link a program on its first draw, and
    // that stall landed inside the first bake (viz-134-3: 4K frames up to 167 ms, ops 99 ms late)
    if (!st.warm) {
      st.warm = true; const bp = progs.bake;
      gl.useProgram(bp.p); pack([], 0); setTrace(bp, 0); gl.uniform2f(bp.u.uBakeSize, base.tw, base.th); gl.uniform4fv(bp.u.uBakeRect, BASE_RECT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, base.fbo[1]); gl.viewport(0, 0, base.tw, base.th);
      gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, 1, 1); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.SCISSOR_TEST);
    }
    if (st.bake) {
      const b = st.bake, bp = progs.bake, rows = Math.ceil(base.th / BAKE_TILES);
      pack(b.ops, beats, undefined, (o, i) => b.dy[i]);
      gl.useProgram(bp.p); setTrace(bp, b.n0, b.off);
      bakeGridRows(b, b.tile);   // the CPU copy of the same tile's rows (the coverage estimate reads it)
      gl.uniform2f(bp.u.uBakeSize, base.tw, base.th); gl.uniform4fv(bp.u.uBakeRect, BASE_RECT);
      if (bleedCode) gl.uniform1f(bp.u.uBaseBlur, b.blur);
      gl.bindFramebuffer(gl.FRAMEBUFFER, base.fbo[b.dst]); gl.viewport(0, 0, base.tw, base.th);
      gl.enable(gl.SCISSOR_TEST); gl.scissor(0, b.tile * rows, base.tw, rows);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST);
      b.tile++;
      (st.bakeFrames = st.bakeFrames || []).push(now); if (st.bakeFrames.length > 1024) st.bakeFrames.shift();   // for splitting GPU times
      if (b.tile >= BAKE_TILES) {   // swap: the new base holds exactly what the baked ops drew
        base.cur = b.dst; base.s0 = b.S0; cpuBase = b.grid; st.live.splice(0, b.n0);
        st.bleed.baseBleed = Math.min(1, Math.max(st.bleed.baseBleed, b.bleed)); if (b.blur > 0) { st.bleed.blurLast = b.blur; st.bleed.blurs++; }
        st.bakes.push({ t: now, beat: b.beat, ops: b.n0, frames: BAKE_TILES, ms: now - b.t0, forced: b.forced }); if (st.bakes.length > 64) st.bakes.shift();
        st.bake = null; st.lastBakeEnd = now;
      }
    }
    // --- envelopes, camera, pour, strings
    const kickAge = st.kickBeat === undefined ? 99 : (beats - st.kickBeat) * msPerBeat / 1000;
    const kick = kickAge >= 0 ? Math.exp(-kickAge / 0.15) : 0;
    stepTilt(ctl, inp, beats, bpb, bpm, now, kickAge, fw / fh);   // the tilted plane: angle, drift, scroll, coverage, feed
    const cam = K.cameraAt(beats, bpb, inp.camDrift);
    const SH = stepBleed(ctl, beats, now, kickAge, cam);   // the bleed: agitation, the shake
    const toPx = (x, y) => [fw / 2 + (x - cam.x) / cam.zoom * fh, fh / 2 + (y - cam.y) / cam.zoom * fh];
    let strOn = 0; const str = new Float32Array(8), strCol = [0, 0, 0];
    const pour = st.pour && beats < st.pour.start + st.pour.dur + 0.5 && beats >= st.pour.start ? shifted(st.pour, beats) : null;
    if (pour && ctl.strings > 0 && !ctl.flat) {
      const [px, py] = toPx(pour.cx, pour.cy), sway = Math.sin(2 * Math.PI * beats / 8);
      str.set([px, py, px + 0.06 * fh * sway, 0.04 * fh, px + 0.012 * fh, py, px + 0.12 * fh + 0.03 * fh * sway, -0.03 * fh]);
      strOn = 1; K.rgb(st.pal.colours[pour.colour]).map(K.linear).forEach((v, i) => { strCol[i] = v; });
    }
    // --- draw
    pack(st.live, beats);
    const rp = progs.render, u = rp.u; gl.useProgram(rp.p); setTrace(rp, st.live.length);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null); gl.viewport(0, 0, fw, fh);
    gl.uniform2f(u.uRes, fw, fh); gl.uniform3f(u.uCam, cam.x, cam.y, cam.zoom);
    const vein = ctl.veinColour === 'none' ? -1 : (st.pal.veins[ctl.veinColour] ?? st.pal.veins.lime);
    gl.uniform1f(u.uFlat, ctl.flat ? 1 : 0); gl.uniform1f(u.uVeinOn, vein >= 0 ? 1 : 0); gl.uniform1f(u.uVeinW, ctl.veinWidth * fh / 1440);
    gl.uniform3fv(u.uVein, vein >= 0 ? K.rgb(st.pal.colours[vein]).map(K.linear) : [0, 0, 0]);
    gl.uniform1f(u.uV0, 0.10); gl.uniform1f(u.uV1, 0.35);   // screen heights a second: 145 → 500 px/s at 1440p
    gl.uniform1f(u.uBevel, ctl.bevelWidth * fh / 1440); gl.uniform1f(u.uHeight, ctl.paintHeight); gl.uniform1f(u.uGloss, ctl.gloss);
    const pulse = (ctl.pulse > 0 ? ctl.pulse : 0) * K.beatPulse(beats);
    const BT = beatTerms(ctl.beatGain, kick, pulse);   // the beat gain: g into the kick's gloss and the colour pulse only
    gl.uniform1f(u.uKick, BT.kick); gl.uniform1f(u.uPulse, BT.pulse);
    gl.uniform4fv(u.uStr, str); gl.uniform3fv(u.uStrCol, strCol); gl.uniform1f(u.uStrOn, strOn);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, rip); gl.uniform1i(u.uRip, 2); gl.uniform1f(u.uRipple, ctl.ripple ?? 0.6);
    if (bleedCode) {
      gl.uniform4fv(u.uShake, SH.shake); gl.uniform4fv(u.uShakeK, SH.k);
      gl.uniform1f(u.uBleedOn, SH.on); gl.uniform1f(u.uBleedPx, B.bleedPx(1, fh)); gl.uniform1f(u.uBaseBleed, st.bleed.baseBleed);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // leave the GL state as found (#85 GL rules)
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, null);
    gl.bindVertexArray(null); gl.useProgram(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // --- QA state
    const growing = st.live.filter(o => K.progress(o, beats) < 1).length;
    st.view = { beats, bars: beats / bpb, phase: K.phaseOf(beats / bpb), section: Math.floor(beats / bpb / K.SECTION_BARS), live: st.live.length, pending: st.pending.length,
      growing, baking: !!st.bake, bases: st.bakes.length, cam, palette: st.pal.name };
    st.metrics = { ops: st.live.length, history: st.history.length, kick, pulse, beat: BT };
    st.triggerEnv[0] = st.live.some(o => o.trigger === 1 && K.progress(o, beats) < 1) ? 1 - K.progress(st.live.find(o => o.trigger === 1 && K.progress(o, beats) < 1), beats) : 0;
    st.triggerEnv[1] = st.userPour ? 1 : 0;
    st.triggerEnv[2] = st.live.some(o => o.trigger === 3 && K.progress(o, beats) < 1) ? 1 : 0;
    st.triggerEnv[3] = st.live.some(o => o.trigger === 4 && K.progress(o, beats) < 1) ? 1 : 0;
    st.beats = beats;
    st.frames++;
  }

  // ---------------------------------------------------------------- QA
  const effAll = ops => ops.map(o => shifted(o, st.beats ?? 0));   // as drawn: with each group's shift (0 at tilt 0)
  function traceGPU(points) {   // [[x, y] world] → [{ x, y, hit, d }] from the shader's own trace (live ops + base)
    if (!gl) return null;
    if (!progs.probe) progs.probe = compile(PROBE_FS);
    const n = points.length, w = Math.min(n, 1024), h = Math.ceil(n / w), data = new Float32Array(w * h * 4);
    points.forEach(([x, y], i) => data.set([x, y, 0, 0], i * 4));
    const pt = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, pt);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const ot = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, ot); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ot, 0);
    const pp = progs.probe; gl.useProgram(pp.p);
    pack(st.live, st.beats ?? 0); setTrace(pp, st.live.length);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, pt); gl.uniform1i(pp.u.uPts, 1);
    gl.bindVertexArray(vao); gl.viewport(0, 0, w, h); gl.disable(gl.BLEND); gl.drawArrays(gl.TRIANGLES, 0, 3);
    const out = new Float32Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); gl.deleteTexture(pt); gl.deleteTexture(ot);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, null); gl.bindVertexArray(null); gl.useProgram(null);
    return points.map((_, i) => ({ x: out[i * 4], y: out[i * 4 + 1], hit: Math.round(out[i * 4 + 2]), d: out[i * 4 + 3] }));
  }
  // the same trace on the CPU in float64, over the live ops only (what the shader traces; base below)
  const traceCPU = points => { const ops = effAll(st.live); return points.map(([x, y]) => K.trace(ops, x, y)); };
  // the truth over the whole op history (no bake), float64: the colour index at a world point
  function colourAt(x, y) { const ops = effAll(st.history), t = K.trace(ops, x, y); return t.hit >= 0 ? ops[t.hit].colour : 0; }
  function colourGrid(x0, y0, x1, y1, n) {   // n × n colour indices (row-major, y from y0), for the area and topology truths
    const ops = effAll(st.history), out = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const t = K.trace(ops, x0 + (x1 - x0) * (i + 0.5) / n, y0 + (y1 - y0) * (j + 0.5) / n); out[j * n + i] = t.hit >= 0 ? ops[t.hit].colour : 0; }
    return out;
  }
  const fwdAll = (x, y) => K.fwd(effAll(st.history), x, y), invAll = (x, y) => K.inv(effAll(st.history), x, y);
  // the truths that run in the page (float64 unless said): 1, 3 (GPU), 4, 5, 9, 10
  function check() {
    const out = {}, r = K.rng(11), U = () => r() * 2 - 1;
    // 1: area-preserving: det J = 1 for every op type, 10⁴ points each (drops: outside the disk, away from C)
    const kinds = {
      comb: () => ({ type: K.COMB, bx: U(), by: U(), ...(a => ({ mx: Math.cos(a), my: Math.sin(a) }))(r() * 6.283), z: 0.02 + 0.05 * r(), u: 0.3 + 0.3 * r(), lam: 0.02, sp: 0.1, n: 5 }),
      vortex: () => { const r0 = 0.06 + 0.1 * r(); return { type: K.SWIRL, cx: U(), cy: U(), z: Math.PI / 2 * r0, u: 0.35, r0, lam: r0, hmin: 0.3 * r0, ring: 0 }; },
      ring: () => ({ type: K.SWIRL, cx: U(), cy: U(), z: 0.03, u: 0.5, r0: 0.6, lam: 0.25, hmin: 0.2, ring: 1 }),
      drop: () => ({ type: K.DROP, cx: U(), cy: U(), r: 0.03 + 0.3 * r() }),
    };
    out.t1 = {};
    for (const [name, mk] of Object.entries(kinds)) {
      let w = 0;
      for (let k = 0; k < 50; k++) {
        const o = mk();
        for (let j = 0; j < 200; j++) {
          const x = U() * 2, y = U() * 2, h = Math.hypot(x - (o.cx ?? 1e9), y - (o.cy ?? 1e9));
          if (o.type !== K.COMB && h < 1e-2) continue;
          if (o.type === K.SWIRL && h < 1.05 * o.hmin) continue;   // the capped core (fast spin: finite-difference error, not the map)
          w = Math.max(w, Math.abs(K.jacobianDet((a, b) => K.fwdOp(o, a, b), x, y) - 1));
        }
      }
      out.t1[name] = w;
    }
    out.t1.ok = Object.values(out.t1).every(v => v < 1e-5);
    // 3: the shader's trace against the float64 trace, 2048 points in the view (live ops; the base is below both)
    const cam = st.view ? st.view.cam : { x: 0, y: 0, zoom: 1 }, pts = [];
    for (let k = 0; k < 2048; k++) pts.push([cam.x + U() * 0.9 * cam.zoom, cam.y + U() * 0.5 * cam.zoom]);
    const G = traceGPU(pts), C = traceCPU(pts);
    // Points within 1e-3 of a boundary are left out of both counts (the spec's rule for the hit): the inverse drop
    // √(h² − r²) is ill-conditioned at a rim, so float32 rounding there grows without bound in the traced point
    // (viz-134-2: 8.7e-4 during the pour). maxErrAll keeps every point, for the report.
    let maxErr = 0, maxErrAll = 0, mism = 0, near = 0;
    if (G) pts.forEach((_, i) => {
      const c = C[i], g = G[i], nearB = Math.abs(c.d) < 1e-3 || Math.abs(g.d) < 1e-3;
      if (nearB) near++;
      if (c.hit !== g.hit) { if (!nearB) mism++; return; }
      const e = Math.hypot(c.x - g.x, c.y - g.y); maxErrAll = Math.max(maxErrAll, e); if (!nearB) maxErr = Math.max(maxErr, e);
    });
    out.t3 = { points: pts.length, ops: st.live.length, maxErr, maxErrAll, hitMismatch: mism, nearBoundary: near, ok: !!G && maxErr < 1e-4 && mism === 0 };
    // 4: a stroke then the same stroke reversed (N then S) is the identity
    let w4 = 0;
    for (let k = 0; k < 200; k++) {
      const a = kinds.comb(), b = { ...a, mx: -a.mx, my: -a.my }, x = U(), y = U(), p = K.fwd([a, b], x, y);
      w4 = Math.max(w4, Math.hypot(p[0] - x, p[1] - y));
    }
    out.t4 = { maxErr: w4, ok: w4 < 1e-6 };
    // 5: the pour law: r = √(rate·t/π)
    const pv = pourView();
    out.t5 = pv ? { ...pv, relErr: pv.expectR > 0 ? Math.abs(pv.r - pv.expectR) / pv.expectR : 0, ok: pv.expectR === 0 || Math.abs(pv.r - pv.expectR) / pv.expectR < 0.005 } : { ok: null, note: 'no pour yet' };
    // 9: determinism: the song's ops since the last clock reset, replayed from the seed and the beat clock alone
    if (st.epoch !== undefined && st.pat) {
      const a = st.epoch, b = st.lastBeat, inp = st.inp, rep = [];
      for (const e of K.eventsIn(a, b, st.bpb, K.patternHits(a, b, st.bpb, st.pat))) for (const op of K.songOps(e, inp, st.pal, st.bpb, st.bpm)) if (op.start <= b + 1e-9) rep.push(op);
      const key = o => `${o.tBeat ?? o.start}|${o.role}|${JSON.stringify(o.params ?? paramsOf(o))}`;
      const logged = st.opLog.filter(o => o.epoch === st.epochId && !/^(trigger|tilt)/.test(o.cause)).map(key).sort(), replay = rep.map(o => key({ ...o, params: paramsOf(o) })).sort();
      // multiset difference (a sorted zip counted every entry after the first gap as different)
      const count = new Map(); for (const k of replay) count.set(k, (count.get(k) || 0) + 1);
      const onlyLogged = []; for (const k of logged) { const n = count.get(k) || 0; if (n > 0) count.set(k, n - 1); else onlyLogged.push(k); }
      const onlyReplay = []; for (const [k, n] of count) for (let j = 0; j < n; j++) onlyReplay.push(k);
      const diff = onlyLogged.length + onlyReplay.length;
      out.t9 = { from: a, to: b, epochs: st.epochId, backSteps: st.backSteps || 0, logged: logged.length, replayed: replay.length, diff,
        onlyLogged: onlyLogged.slice(0, 3), onlyReplay: onlyReplay.slice(0, 3), ok: diff === 0 };
    } else out.t9 = { ok: null, note: 'no beats yet' };
    // 10: contrast against the ground ≥ 3:1 for every colour of the palette
    const ratios = Object.fromEntries(st.pal.colours.slice(1).map(h => [h, +K.contrast(h, K.GROUND).toFixed(2)]));
    out.t10 = { palette: st.pal.name, ratios, min: Math.min(...Object.values(ratios)), ok: Object.values(ratios).every(v => v >= 3), bigMaxL: Math.max(...st.pal.big.map(i => st.pal.L[i])) };
    out.t10.ok = out.t10.ok && out.t10.bigMaxL <= 0.75;
    out.ok = out.t1.ok && out.t3.ok && out.t4.ok && out.t5.ok !== false && out.t9.ok !== false && out.t10.ok;
    return out;
  }
  const opsView = () => st.live.map(o => ({ t: o.perfStart, tBeat: o.start, type: K.TYPE_NAMES[o.type], role: o.role, params: paramsOf(o), s: K.progress(o, st.beats ?? 0) }));
  const pourView = () => { if (!st.pour) return null; const e = K.effective(st.pour, st.beats ?? 0), t = Math.max(0, Math.min(st.beats ?? 0, st.pour.start + st.pour.dur) - st.pour.start); return { rate: st.pour.pour, t, r: e.r, area: Math.PI * e.r * e.r, expectR: Math.sqrt(st.pour.pour * t / Math.PI) }; };

  return {
    id: '24-paint-pour', title: '24 · Paint Pour',
    init, resize, frame, dispose, press, reset, move,
    release, trigger(name) { const i = ['drop', 'pour', 'vortex', 'comb'].indexOf(name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get ops() { return opsView(); }, get opLog() { return st.opLog; },
      get bakes() { return st.bakes; }, get bakeFrames() { return st.bakeFrames || []; }, get pour() { return pourView(); }, get palette() { return st.pal; },
      get triggerLog() { return st.triggerLog; }, get triggerEnv() { return st.triggerEnv; }, get tilt() { return tiltView(); }, get bleed() { return bleedView(); }, lawCheck,
      forceBake() { st.forceBake = true; return true; }, traceGPU, traceCPU, colourAt, colourGrid, fwd: fwdAll, inv: invAll, check },
  };
}

// the #85 manifest: macros, triggers, detail inputs (the standalone page and the host read the same lists)
// macro 4 → the pour colour: 0–1 across the palette's colours (index 0, the ground, is black)
export function pourColourOf(m, pal) { const n = pal.colours.length; return Math.min(n - 1, Math.floor(Math.max(0, Math.min(1, m)) * n)); }
export const MACROS = [
  { slot: 'macro1', name: 'swirl', label: 'bass swirl', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'tines', label: 'tine depth', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'paint', label: 'thick paint', default: 0.6, quantise: 'none' },
  { slot: 'macro4', name: 'pourColour', label: 'pour colour', default: 0.5, quantise: 'none' },   // was camera drift (now ?camDrift=)
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'drop', label: 'big drop', key: 'Z', mode: 'tap', timing: 'beat', repeats: 'ignore', attackMs: 0, decayMs: 800 },
  { slot: 'trigger2', name: 'pour', label: 'pour here', key: 'X', mode: 'hold', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 600 },   // was cells
  { slot: 'trigger3', name: 'vortex', label: 'vortex', key: 'C', mode: 'tap', timing: 'beat', repeats: 'restart', attackMs: 0, decayMs: 250 },
  { slot: 'trigger4', name: 'comb', label: 'comb', key: 'V', mode: 'tap', timing: 'beat', repeats: 'restart', attackMs: 0, decayMs: 250 },
];
export const DETAIL = [
  { name: 'palette', type: 'long', values: K.PALETTE_NAMES, default: 'canada' },
  { name: 'veinColour', type: 'long', values: ['lime', 'yellow', 'black', 'none'], default: 'lime' },
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'opsMax', type: 'long', default: 40, min: 32, max: 128 },
  { name: 'dropScale', type: 'float', default: 1, min: 0.4, max: 1.4 },
  { name: 'cellsPerDrop', type: 'float', default: 0.5, min: 0, max: 1 },
  { name: 'blackShare', type: 'float', default: 0.3, min: 0, max: 0.6 },
  { name: 'tines', type: 'float', default: 0.5, min: 0, max: 1 },
  { name: 'tineSharp', type: 'float', default: 0.5, min: 0, max: 1 },
  { name: 'vortexOn', type: 'bool', default: true },
  { name: 'pourRate', type: 'float', default: 0.006, min: 0, max: 0.02 },
  { name: 'strings', type: 'float', default: 1, min: 0, max: 1 },
  { name: 'veinWidth', type: 'float', default: 0.9, min: 0.4, max: 3 },
  { name: 'bevelWidth', type: 'float', default: 14, min: 4, max: 30 },
  { name: 'ripple', type: 'float', default: 0.6, min: 0, max: 1 },
  { name: 'camDrift', type: 'float', default: 1, min: 0, max: 2 },   // was macro 4 (2 × its 0.5 default = 1)
  { name: 'bakeScale', type: 'float', default: 1, min: 0.5, max: 2 },
  { name: 'pulse', type: 'float', default: 0, min: 0, max: 1 },   // the colour pulse on the beat (0 = off, as before)
  { name: 'tilt', type: 'float', default: TILT.DEFAULT, min: 0, max: TILT.MAX },   // the plane's tilt, degrees (0 = flat, main's look)
  { name: 'bleed', type: 'float', default: 0, min: 0, max: 1 },   // the bleed (knob 4): 0 = today's crisp paint, no blur in the bake
];
// macro value → inputs
export function macroInputs(m) {
  return { bassSwirl: m[0], tineDepth: 0.3 + 1.4 * m[1], paintHeight: 1.2 * m[2], gloss: 1.2 * m[2], pourColour: m[3] };
}
const scene = createScene();
export default {
  ...scene,
  inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL],
  pin: ['palette', 'seed'], outputs: ['drop', 'bake'],
  macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 0.5 },
};
