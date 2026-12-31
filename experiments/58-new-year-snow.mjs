// 58 · New Year Snow: a sister of 52 Falling Leaves for New Year's Eve. Snow crystals fall in front of a snowy old town
// square rendered in Blender (our own town: gabled houses, a tree, market huts, a clock tower). scene.html?s=58-new-year-snow.
// Raw WebGL2, as 52 and 53. Ported from the prototype (prototype/58-new-year-snow/, on the user's wall on 31 Dec with a
// lidar, approved): its shaders are here unchanged but for the final dither's hash and the bulbs' hash (Hoskins'-style
// integer hashes, not sin: the skill) and the host's opacity. The wind is 52's: its seven shaders come from
// 52-leaf-flight.mjs (flightShaders), not copied, and so does the gesture (makeGestures, the prototype's strokes). The
// snow's flight (FLY) is 58's own: 128 x 128 flakes, about one in twelve a crystal, the rest specks with one drag; a
// flake blown out at one side comes in at the other. No shadows, no MSAA, no depth.
// The scene's page: docs/scenes/58-new-year-snow.md.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1; the brief's five lines):
//   reference  a snowy European old town square on New Year's Eve: gabled houses, a tree, market huts, a clock tower
//   palette    deep blue night, amber windows, white crystals; the fireworks are the only other colours
//   light      the town lights itself and warms the flakes that pass its lamps; it stays dimmer than the snow. Its
//              windows breathe and its bulbs twinkle with the music's level, each at its own pace (31 Dec)
//   motion     kick: the snow wiggles in place (31 Dec; it was a ring of air). Breakdown: the snow hangs, the town dims, the clock runs from 23:55 to midnight.
//              Drop: it strikes twelve, fireworks, a whirl of snow
//   kick       a short wiggle of every flake, each its own way, and one bulb in four lit; a click still puffs. With no beat it snows
// What the port adds, as 52's and 53's: the files loaded by the module, black until ready; an answer after a dispose
// dropped; a failed load or link throws from every frame (the panic path); every GL object recorded and freed; the
// music by 52's musicStep; a clock jump leaves no ring or whirl; the wind gesture; ?dropDemo=1 (53's) shows the
// breakdown and the drop without music.
import * as M from './58-new-year-snow-math.mjs';
import { flightShaders, makeGestures, programKit, cleanState, HEAD, FULL, COMMON as COMMON52 } from './52-leaf-flight.mjs';
import { cameraClock } from './host/camera-kit.js';

const u = p => new URL(p, import.meta.url).href;
export const ASSETS = { lights: u('./assets/58/lights.json'), flakes: u('./assets/58/flakes.jpg'), night: u('./assets/58/night.jpg'), warm: u('./assets/58/warm.jpg'), fairy: u('./assets/58/fairy.jpg'), fire: u('./assets/58/fire.jpg') };
const PICS = ['flakes', 'night', 'warm', 'fairy', 'fire'];
// the files, fetched off the frame's thread; the pictures flipped as they are decoded (UNPACK_FLIP_Y_WEBGL does nothing to
// an ImageBitmap). A test passes its own fetch and decode; when one file fails, every picture already decoded is closed
export async function loadAssets(urls = ASSETS, { fetchFn = (...a) => fetch(...a), decode = (b, o) => createImageBitmap(b, o) } = {}) {
  const get = async x => { const r = await fetchFn(x); if (!r.ok) throw new Error(`58 new year snow: ${x} did not load (${r.status})`); return r; };
  const pic = async x => decode(await (await get(x)).blob(), { imageOrientation: 'flipY' });
  const got = await Promise.allSettled([get(urls.lights).then(r => r.json()), ...PICS.map(k => pic(urls[k]))]);
  const bad = got.find(g => g.status === 'rejected');
  if (bad) {
    for (const g of got.slice(1)) if (g.status === 'fulfilled' && g.value && typeof g.value.close === 'function') g.value.close();
    throw bad.reason;
  }
  const out = { lights: got[0].value }; PICS.forEach((k, i) => { out[k] = got[i + 1].value; });
  return out;
}

const { TW, TH, MAX } = M, WX = 192, WH = 108, PRESSURE = 24, NEAR = 70, KICKS = M.DRIVE.KICKS, SHELLS = M.SHELLS, SPARKS = 320, LAMPS = M.LAMPS;
// 52's hash and quaternion helpers, and the crystal's test
const COMMON = COMMON52 + `bool isCrystal(float id) { return id < ${NEAR}. || hash(id, 6.).x < .085; }
`;
// ------------------------------------------------------------------------------------------------ the snow's flight
// A: place, how long it has lain (s; < 0 in the air)   B: speed, how many lives   C: its turn (a quaternion)   D: spin, glow
// Two things GLSL leaves undefined and Apple's GPUs punish: pow of a negative number, smoothstep with its ends swapped.
const FLY = HEAD + COMMON + `
layout(location=0) out vec4 oA; layout(location=1) out vec4 oB; layout(location=2) out vec4 oC; layout(location=3) out vec4 oD;
uniform sampler2D uA, uB, uC, uD, uW; uniform mat4 uVP; uniform vec2 uSpan; uniform float uDt, uT, uFall, uShare, uHang, uStorm, uRate, uGust, uLift, uStart, uTop; uniform vec4 uKick[${KICKS}]; uniform float uKickS[${KICKS}]; uniform vec3 uFace; uniform float uWig;
float sq(float x) { return x * x; }
float n3(vec3 p) { return sin(p.x + 1.7 * sin(p.y * .8 + p.z)) * cos(p.y * 1.1 - .6 * p.z + sin(p.x * .7)); }
float topAt(float z) { return 1.7 + (9. - z) * uTop + .4; }   // the height where the picture ends, z metres from us
vec3 place(float id, float life, float top) { vec4 h = hash(id, life * 3. + 11.); bool cr = isCrystal(id); float z = id < ${NEAR}. ? 4.3 + 1.9 * h.x : cr ? 3.9 - 10. * pow(h.x, 1.2) : 3.4 - 25. * pow(h.x, 1.15); float half_ = uSpan.x * (9. - z) * .5 + .9; return vec3((h.y * 2. - 1.) * half_, top > .5 ? topAt(z) + h.z * 1.6 : h.z * topAt(z), z); }
void main() {
  ivec2 ij = ivec2(gl_FragCoord.xy); float id = float(ij.x + ij.y * ${TW}); vec4 A = texelFetch(uA, ij, 0), B = texelFetch(uB, ij, 0), C = texelFetch(uC, ij, 0), D = texelFetch(uD, ij, 0), h = hash(id, 1.), h2 = hash(id, 2.); bool cr = isCrystal(id);
  bool live = hash(id, 5.).x < uShare;
  if (uStart > .5) {   // the first picture: most are in the air already, some have just come down
    vec3 p = place(id, 0., 0.); vec4 q = normalize(hash(id, 9.) * 2. - 1.), t = hash(id, 4.); bool lie = h.x > .8 && id >= ${NEAR}.; if (lie) p.y = .03;
    oA = vec4(p, lie ? t.y * 5. : -1.); oB = vec4(0, -.6, 0, 0); oC = q; oD = vec4(0); return; }
  vec3 p = A.xyz, vel = B.xyz, w = D.xyz; float lie = A.w, life = B.w, glow = D.w; vec4 q = C;
  // the wind at the flake, read where the flake is seen, so a stroke moves what is under it; far flakes feel it less
  vec4 c = uVP * vec4(p, 1.); vec2 s = c.xy / c.w * .5 + .5; float d = clamp((9. - p.z) / 9., .35, 3.2);
  float mass = cr ? mix(.65, 1.6, h2.x) : mix(.7, 1.3, h2.x), own = mix(.65, 1.35, h.w);
  vec2 f = texture(uW, clamp(s, .002, .998)).xy; if (!(dot(f, f) < 1e4)) f = vec2(0); float gf = length(f); f *= uGust * mix(1.45, .75, clamp((d - .6) / 1.6, 0., 1.)) * own;
  float tt = uT * .6; vec3 e = vec3(n3(p * 1.1 + vec3(0, tt, h.x * 9.)), n3(p.yzx * 1.2 + vec3(h.y * 9., 0, tt)), n3(p.zxy * 1.0 + vec3(tt, h.z * 9., 0)));
  vec3 air = vec3(f, 0.) + e * (.30 * (1. - .75 * uHang) + .30 * min(gf, 5.));
  // the drop: one whirl round the middle, wide at the top, that draws the fresh snow in and up
  vec2 r = p.xz - vec2(sin(uT * .5) * .9, -1.6); float R = length(r) + .001, core = 1. + .42 * max(p.y, 0.) + 1.6 * h.y; vec2 ta = vec2(-r.y, r.x) / R;
  float in_ = 1. - smoothstep(2., 11., R); vec3 storm = vec3(ta * 6.0 * min(R / core, core / R * 1.3), 0.).xzy; storm.xz -= r / R * 1.7 * clamp(R - core, -1., 1.6); storm.y = (3.6 * exp(-sq((R - core) / 1.7)) + .9) * (1. - smoothstep(4., 7.6, p.y)); storm.xz += r / R * 3.4 * smoothstep(4.6, 7., p.y); storm.y -= 2.2 * smoothstep(1.4, 3.2, R - core); air += storm * uStorm * in_ * own;
  float kw = 0.;
  for (int i = 0; i < ${KICKS}; i++) { float a = uKick[i].w, R2 = distance(p.xy, uKick[i].xy), ring = exp(-sq((R2 - a * 9. - .3) / .75)) * exp(-a * 2.6) * uKickS[i]; kw += ring; air += vec3((p.xy - uKick[i].xy) / (R2 + .3) * vec2(1.6, .9) + vec2(0, .8), .5 * (h.z - .5)) * ring * 1.3; }
  // the kick (the user, 31 Dec): no ring of air any more, the snow wiggles in place, each flake its own way
  air += vec3(sin(uT * 14. + h.x * 6.283), .55 * cos(uT * 11. + h.y * 6.283), .4 * sin(uT * 9. + h.z * 6.283)) * uWig * 2.2;
  bool flying = lie < 0.;
  if (flying) {
    for (int k = 0; k < 2; k++) { float dt = uDt * .5; vec3 rel = air - vel; float sp = length(rel);
      vec3 g = vec3(0, -mix(3.4, 2.6, float(cr)) * uFall * mix(1., .06, uHang) * mix(.8, 1.15, h2.x), 0);
      if (cr) { vec3 n = rot(q, vec3(0, 0, 1)); float vn = dot(rel, n); vec3 rt = rel - vn * n; float ts = length(rt);
        // a plate: strong drag through its face, little along it, so it slides the way it leans; the push acts ahead of the
        // middle, which turns it, overshoots, and turns it back
        float cn = (7.5 / mass) * (.45 + sp), ct = (2.6 / mass) * (.45 + sp); vel += dt * (vn * n * cn / (1. + dt * cn) + rt * ct / (1. + dt * ct) + g);
        vec3 lead = -rt / (ts + .05), tq = cross(lead * (.45 + .4 * h2.y), n * vn * sp) * 4.6 / mass + rot(q, vec3(h2.z - .5, h2.w - .5, (h.x - .5) * 1.8)) * sp * 1.6 + e.zxy * (.5 + .9 * min(gf, 4.)) * (1. - .8 * uHang);
        tq += cross(n, uFace * sign(dot(n, uFace) + .001)) * kw * 34.;   // a kick turns the crystal's face to us
        w += dt * tq; w *= exp(-dt * (1.5 + .6 * sp + kw * 6.)); w = clamp(w, -9., 9.); q = normalize(q + .5 * dt * mul(vec4(w, 0), q)); }
      else { float k_ = (3.6 / mass) * (.45 + sp); vel += dt * (rel * k_ / (1. + dt * k_) + g); }
      p += dt * vel; }
    if (p.y < .03 && p.z < 7. && p.y > -.5) { p.y = .03; if (length(vel.xz) + gf < 1.4 && uStorm < .15) { lie = 0.; vel = vec3(0); w = vec3(0); } else { vel.y = abs(vel.y) * .25; vel.xz *= exp(-uDt * 3.); } }
  } else {   // lying: a gust near the ground, a kick or the whirl takes it up again as powder
    lie += uDt * uRate; float near = 1. - smoothstep(.05, .36, s.y), pull = length(f) * near * (.6 + .8 * h.z) + uStorm * in_ * 6. * h2.y + kw * 1.1 * h2.w + uLift * h2.z * 4.; pull /= mass;
    if (pull > .95) { lie = -1.; vel = vec3(f.x * .4, .7 + min(pull, 5.) * .55 * (.4 + h.y), (h.w - .5) * 1.2); w = (hash(id, floor(uT * 7.)).xyz - .5) * 7.; p.y += .02; }
    if (lie > 5. + 9. * h.y) p.y -= uDt * .06;   // it becomes part of the snow
  }
  // wind that carries a flake out at one side brings another in at the other
  float edge = uSpan.x * (9. - p.z) * .5 + 1.3; if (flying && live && abs(p.x) > edge) p.x = -sign(p.x) * (edge - .05);
  if (!live && (p.y < .1 || p.y > topAt(p.z))) { p = vec3(0, -9, 0); vel = vec3(0); lie = 1.; }
  else if (abs(p.x) > edge + 1. || p.y < (flying ? -.6 : -.10) || p.y > topAt(p.z) + 4. || p.z > 6.6 || p.z < -26.) { life += 1.; p = place(id, life, 1.); vel = vec3(0, -.6, 0); lie = -1.; q = normalize(hash(id, life + 40.) * 2. - 1.); w = (hash(id, life + 60.).xyz - .5) * 3.; }
  glow = max(glow * exp(-uDt * 3.0), min(1., kw * 1.3)); if (any(isnan(p + vel + w)) || any(isnan(q))) { p = place(id, life, 1.); vel = w = vec3(0); q = vec4(0, 0, 0, 1); lie = -1.; }
  oA = vec4(p, lie); oB = vec4(vel, life); oC = q; oD = vec4(w, glow);
}`;
// ------------------------------------------------------------------------------------------------ the picture
const FLAKE_V = HEAD + COMMON + `
uniform sampler2D uA, uB, uC, uD; uniform mat4 uVP; uniform int uBase; uniform float uSizeK, uPx, uWarm; uniform vec3 uEye, uR, uU, uFire; uniform vec4 uLamp[${LAMPS.length}];
out vec2 vQ; flat out vec3 vL, vN; flat out vec4 vI;   // vI: which crystal (< 0 a speck), glow, alpha, sharpness
float sq2(float x) { return x * x; }
void main() { int id = uBase + gl_InstanceID; ivec2 ij = ivec2(id % ${TW}, id / ${TW}); vec4 A = texelFetch(uA, ij, 0); if (A.y < -5.) { gl_Position = vec4(0, 0, 9, 1); return; }
  vec4 h = hash(float(id), 1.), g = hash(float(id), 3.), D = texelFetch(uD, ij, 0); bool cr = isCrystal(float(id)); vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; float dist = length(uEye - A.xyz), px = uPx * dist, al = 1.; vec3 p; vQ = q; vN = vec3(0, 0, 1);
  if (cr) { vec4 C = texelFetch(uC, ij, 0); float s = uSizeK * (id < ${NEAR} ? mix(.045, .10, g.x) : mix(.040, .165, pow(g.x, 2.2))); p = rot(C, vec3(q * s, 0)) + A.xyz; if (A.w >= 0.) p.y = max(p.y, .01); vN = rot(C, vec3(0, 0, 1)); }
  else { vec3 v = texelFetch(uB, ij, 0).xyz; float s = uSizeK * mix(.011, .034, g.x * g.x), m = max(s, px * .95); al = min(1., sq2(s / m)); vec2 k = vec2(dot(v, uR), dot(v, uU)) * .016; float L = length(k); vec2 a = L > 1e-4 ? k / L : vec2(1, 0); vec2 o = a * q.x * (m + L) + vec2(-a.y, a.x) * q.y * m; al *= m / (m + L * .6); p = A.xyz + uR * o.x + uU * o.y; }
  float lie = A.w >= 0. ? .55 * clamp(1. + A.y * 12. , 0., 1.) : 1.; vec3 lamp = vec3(0); for (int i = 0; i < ${LAMPS.length}; i++) { vec3 e = uLamp[i].xyz - A.xyz; lamp += vec3(1., .56, .24) * uLamp[i].w / (1. + dot(e, e) * .16); }
  float far = clamp((dist - 6.) / 26., 0., 1.); vL = vec3(.50, .60, .82) * mix(.92, .62, far) + lamp * uWarm + uFire * .34; vI = vec4(cr ? floor(h.z * 5.99) : -1., D.w, al * lie * mix(1., .72, far) * (cr ? mix(1., .62, clamp((dist - 7.) / 8., 0., 1.)) : 1.), id < ${NEAR} ? 0. : 1.);
  gl_Position = uVP * vec4(p, 1.); }`;
const FLAKE_F = HEAD + `in vec2 vQ; flat in vec3 vL, vN; flat in vec4 vI; out vec4 o; uniform sampler2D uTex; uniform vec3 uFace;
void main() { if (vI.x < 0.) { float r = length(vQ), a = (1. - smoothstep(.25, 1., r)) * vI.z; o = vec4(vL * a * (1.05 + .9 * vI.y), a); return; }
  vec2 u = clamp(vQ * .5 + .5, .004, .996); vec3 T = texture(uTex, (u + vec2(mod(vI.x, 3.), floor(vI.x / 3.))) / vec2(3., 2.)).rgb; float f = abs(dot(vN, uFace)), g = pow(f, 18.);
  // ice: thin where it is a plate, bright on its ridges; it glints when its face is turned to us
  float a = clamp(T.r * 1.25, 0., 1.) * vI.z * .92; vec3 c = vL * (.62 + .85 * T.g + .35 * g) + vec3(.75, .88, 1.) * (T.g + .25 * T.r) * (g * .35 + vI.y * f * .9); o = vec4(c * a, a); }`;
const BACK = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uNight, uWarm, uFairy, uFire; uniform vec2 uCrop, uC0, uCx, uCy, uHands; uniform float uNL, uWL, uFL, uT, uChime, uAsp, uMus, uGlow, uKn; uniform vec3 uFireC, uFairyC;
vec3 tx(sampler2D s, vec2 q) { return pow(max(texture(s, q).rgb, 0.), vec3(2.2)); }
float h1(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hand(vec2 p, float a, float l, float w) { vec2 d = vec2(sin(a), cos(a)); float u = clamp(dot(p, d), -.16, l), e = length(p - d * u) - w * (1. - .55 * max(u, 0.) / l); return 1. - smoothstep(-.012, .018, e); }
void main() { vec2 q = (v - .5) * uCrop + .5; vec3 n = tx(uNight, q), w = tx(uWarm, q), f = tx(uFairy, q), l = texture(uFire, q).rgb; float sky = smoothstep(.3, .9, l.g), fl = l.r * l.r;
  n = mix(n, n * vec3(.80, .92, 1.10), .6); vec3 c = n * uNL;
  // stars, few and small, only high up
  vec2 g = q * vec2(96., 54.), i = floor(g), r = fract(g) - .5; float s = h1(i + 3.); if (s > .93) { vec2 e = (vec2(h1(i + 9.), h1(i + 17.)) - .5) * .7; float b = 1. - smoothstep(.02, .075, length(r - e)); c += vec3(.55, .65, .9) * b * b * sky * smoothstep(.62, .95, q.y) * (.45 + .3 * sin(uT * (1. + 3. * h1(i + 5.)) + s * 900.)) * (s - .93) * 11.; }
  w = w * w / (w + .018) * 1.22 * vec3(1.06, .94, .80);   // the lamps' pools stand out from the haze
  vec2 k = v - uC0; float D = uCx.x * uCy.y - uCx.y * uCy.x; vec2 p = vec2(k.x * uCy.y - k.y * uCy.x, uCx.x * k.y - uCx.y * k.x) / D; float R = length(p);
  c += w * uWL + f * uFL * uFairyC + fl * uFireC * (1. - sky);
  // the windows breathe with the music (the user, 31 Dec): each patch of window light at its own slow pace, by the
  // music's level, so the town glows warmer when the music is full and calms in silence; never all at once
  { vec2 wc = floor(q * vec2(64., 36.)); float hh = h1(wc + 41.); c += w * uWL * uMus * .32 * (.35 + .65 * (.5 + .5 * sin(uT * (1.3 + 2.2 * hh) + hh * 40.)));
    // each kick: about one patch of windows in four, a new choice each kick, glows up and fades in a third of a second
    c += w * uWL * uGlow * .55 * step(.74, h1(wc + 13. + uKn * 7.13)); }
  if (R < 1.) { c += vec3(1., .66, .26) * uChime * .28; float m = max(hand(p, uHands.x, .50, .062), hand(p, uHands.y, .78, .045)); m = max(m, 1. - smoothstep(.06, .085, R)); c = mix(c, vec3(.012, .011, .014), m * .95); }
  c += vec3(1., .60, .22) * uChime * .16 * exp(-max(R - 1., 0.) * 1.8) * step(1., R);
  o = vec4(c, sky); }`;
// the fairy lights the camera sees: where they are came out of Blender with the picture. n, each bulb's own number, is
// an integer hash (the prototype's was a sin hash: the skill)
const BULB_V = HEAD + `layout(location=0) in vec4 aP; uniform mat4 uVP; uniform vec3 uEye, uR, uU, uTone; uniform float uPx, uT, uBeats, uLit, uMus, uGlow, uKn, uPulse[4]; out vec2 v; flat out vec3 c;
vec3 hue(float h) { return clamp(abs(fract(h + vec3(0., .667, .333)) * 6. - 3.) - 1., 0., 1.); }
float h0(uint x) { x ^= x >> 16; x *= 2246822519u; x ^= x >> 13; x *= 3266489917u; x ^= x >> 16; return float(x) / 4294967295.; }
void main() { vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; float i = float(gl_InstanceID), dist = length(uEye - aP.xyz), s = max(.062, uPx * dist * 1.5); v = q; float n = h0(uint(gl_InstanceID) + 17u);
  // a slow light runs along each string; a kick lights one bulb in four
  float run = .5 + .5 * sin(aP.x * 1.1 - uBeats * 1.5708 + aP.w * 2. + (aP.w == 1. ? aP.y * 2.4 : 0.)), k = uPulse[gl_InstanceID % 4]; float b = (.34 + .42 * run * run + .12 * sin(uT * (1. + n * 2.) + n * 40.)) * uLit + 1.25 * k;
  b += .30 * uMus * (.5 + .5 * sin(uT * (2. + 3. * fract(n * 7.3)) + n * 91.)) * uLit;   // the bulbs twinkle with the music, each its own way
  b += .9 * uGlow * step(.6, fract(n * 13.7 + uKn * .618)) * uLit;   // each kick: a new two bulbs in five flare and fade
  vec3 gold = vec3(1., .58, .20), many = mix(vec3(1), hue(floor(n * 5.) / 5. + .02), .82); c = mix(mix(gold, vec3(.62, .82, 1.), uTone.x), many, uTone.y) * b * 2.1; gl_Position = uVP * vec4(aP.xyz + (uR * q.x + uU * q.y) * s, 1.); }`;
const BULB_F = HEAD + `in vec2 v; flat in vec3 c; out vec4 o; void main() { float r = length(v), a = 1. - smoothstep(.2, 1., r); o = vec4(c * a * a + c.ggg * .35 * (1. - smoothstep(0., .45, r)), 0.); }`;
// fireworks: every spark is a short streak between where it was and where it is. uShell: place, age (< 0 still rising)
const FIRE_V = HEAD + COMMON + `uniform mat4 uVP; uniform vec4 uShell[${SHELLS}], uLook[${SHELLS}]; uniform vec3 uTint[${SHELLS}]; uniform vec2 uRes; out vec2 v; flat out vec3 c;
vec3 at(vec3 o, vec3 d, float a, float drag, float fall) { return o + d * (1. - exp(-drag * a)) / drag - vec3(0, fall * (a - (1. - exp(-1.4 * a)) / 1.4) , 0); }
void main() { int s = gl_InstanceID / ${SPARKS}, i = gl_InstanceID % ${SPARKS}; vec4 S = uShell[s], K = uLook[s], h = hash(float(i), 21. + K.x); float a = S.w, kind = K.y, life = K.z * mix(.72, 1., h.w); v = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; gl_Position = vec4(0, 0, 9, 1); c = vec3(0); vec3 p0, p1; float w = 1.3;
  if (a > 50. || a > life) return;
  if (a < 0.) { if (i > 0) return; float u = -a; p1 = S.xyz - vec3(sin(u * 3. + K.x) * .5, 13. * u + 7. * u * u, 0); u += .16; p0 = S.xyz - vec3(sin(u * 3. + K.x) * .5, 13. * u + 7. * u * u, 0); c = vec3(1., .62, .28) * .8; }
  else { float z = h.x * 2. - 1., f = h.y * 6.2832; vec3 d = vec3(sqrt(1. - z * z) * vec2(cos(f), sin(f)), z).xzy; if (kind > 1.5 && kind < 2.5) d = i % 3 > 0 ? normalize(vec3(cos(f), sin(f) * .42 + cos(f) * .25, sin(f))) : d * .45;
    float drag = kind < .5 ? 2.1 : 1.7, sp = K.w * drag * (kind < 2.5 && kind > 1.5 ? 1. : mix(.80, 1.04, h.z)), fall = kind > .5 && kind < 1.5 ? 2.7 : 1.7, tr = kind > .5 && kind < 1.5 ? .55 : .20; d *= sp; p1 = at(S.xyz, d, a, drag, fall); p0 = at(S.xyz, d, max(0., a - tr * min(1., a * 3.)), drag, fall);
    float u = a / life, b = (1. - u) * (1. - .45 * u) * smoothstep(0., .16, a) * 1.6; if (u > .45) b *= .55 + .9 * step(.5, fract(h.z * 7. + a * (7. + 6. * h.y))); vec3 t = kind > .5 && kind < 1.5 ? mix(vec3(1., .66, .28), vec3(1., .36, .10), u) : mix(uTint[s], i % 5 == 0 ? vec3(1., .85, .6) : uTint[s], .8); c = mix(vec3(1., .95, .88), t, smoothstep(0., .22, a)) * b; w = 1.5; }
  vec4 A = uVP * vec4(p0, 1.), B = uVP * vec4(p1, 1.); vec2 m = (B.xy / B.w - A.xy / A.w) * uRes; float L = length(m); vec2 e = L > .001 ? m / L : vec2(1, 0); w *= max(.8, uRes.y / 1080.) * mix(.45, 1., v.x * .5 + .5); vec4 P = v.x < 0. ? A : B; P.xy += (e * v.x + vec2(-e.y, e.x) * v.y) * w * 2. / uRes * P.w; gl_Position = P; }`;
const FIRE_F = HEAD + `in vec2 v; flat in vec3 c; out vec4 o; uniform sampler2D uMask; uniform vec2 uCrop, uRes; void main() { float s = smoothstep(.4, .95, texture(uMask, (gl_FragCoord.xy / uRes - .5) * uCrop + .5).g); o = vec4(c * s * (1. - v.y * v.y) * pow(max(v.x * .5 + .5, 0.), 1.6) * 1.35, 0.); }`;
const BLUR = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uTex; uniform vec2 uD; uniform float uCut; void main() { vec4 c = vec4(0); float s = 0.; for (int i = -6; i <= 6; i++) { float w = exp(-float(i * i) / 14.); vec4 t = texture(uTex, v + uD * float(i)); t.rgb = max(t.rgb - uCut, 0.); c += t * w; s += w; } o = c / s; }`;
// the prototype's final pass; its dither's hash is Hoskins' (the skill: no sin hash), and the host's opacity
const FINAL = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uTex, uGlow, uNear; uniform float uI, uOpacity;
float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() { vec3 c = texture(uTex, v).rgb; vec4 n = texture(uNear, v); c = c * (1. - n.a) + n.rgb; c += texture(uGlow, v).rgb * .55; c *= uI; vec2 q = v - .5; c *= 1. - .8 * dot(q, q);
  float top = max(c.r, max(c.g, c.b)) + 1e-4; vec3 each = c * (1. + c * .10) / (1. + c * .62), hue = c / top * (top * (1. + top * .10) / (1. + top * .62)); c = mix(each, hue, .6); c = pow(max(c, 0.), vec3(1. / 2.2)); c = mix(c, c * c * (3. - 2. * c), .38); float r = h21(gl_FragCoord.xy); o = vec4((c + (r - .5) / 255.) * uOpacity, 1.); }`;
// every shader of the picture and the flight, by name (a test reads them: no pow(x, 2.), no reversed smoothstep, no sin hash)
export const SHADERS = { fly: FLY, flakeV: FLAKE_V, flakeF: FLAKE_F, back: BACK, bulbV: BULB_V, bulbF: BULB_F, fireV: FIRE_V, fireF: FIRE_F, blur: BLUR, final: FINAL };

export function createScene({ load = loadAssets } = {}) {
  let gl = null, P = null, art = null, bulbs = null, F = null, S = null, W = 0, H = 0, scale = 0.8, drops = false, ready = false, failed = null, gen = 0, prep = null;
  let own = new Map(), cur = 0, wcur = 0, start = 1, motionAt = -1, motionWas = null;
  const fresh = () => ({ seed: 1, t: null, cc: null, music: M.musicStart(), ...M.driveStart(), shells: [], sn: 0, demoB: null, musicNow: null,
    gestures: makeGestures(), cam: null, frames: 0, black: 0, jumps: 0, segs: 0, steps: 0, triggerLog: [], view: {}, metrics: {}, model: null });
  let st = fresh();
  const keep = (o, del) => { if (o) own.set(o, del); return o; };
  const drop = o => { if (o && own.has(o)) { const d = own.get(o); own.delete(o); gl[d](o); } };
  let kit = null;
  const compile = (vs, fs, name) => kit.compile(vs, fs, name), use = (q, tex, vals) => kit.use(q, tex, vals);
  const closeFiles = f => { for (const im of f ? PICS.map(k => f[k]) : []) if (im && typeof im.close === 'function') try { im.close(); } catch { /* closed */ } };

  // a target: textures with a framebuffer, checked; an incomplete one throws (what was made is in `made`, freed by the caller)
  function target(w, h, made, fmt = gl.RGBA16F, n = 1, filter = gl.LINEAR) {
    const f = keep(gl.createFramebuffer(), 'deleteFramebuffer'); made.push(f); gl.bindFramebuffer(gl.FRAMEBUFFER, f); const t = [];
    for (let i = 0; i < n; i++) { const x = keep(gl.createTexture(), 'deleteTexture'); made.push(x); gl.bindTexture(gl.TEXTURE_2D, x); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0); t.push(x); }
    gl.drawBuffers(t.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE || gl.isContextLost(); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) throw new Error(`58 new year snow: framebuffer ${w}x${h} incomplete`);
    return { f, t, w, h };
  }
  // the picture's targets (the prototype's sizes()): all new ones are made first, and only then replace the old
  function resize(w, h) {
    if (!gl || failed || !(w > 0 && h > 0) || (F && W === w && H === h && F.scale === scale)) return;
    const rw = Math.max(2, Math.round(w * scale)), rh = Math.max(2, Math.round(h * scale)), q = k => [Math.max(2, Math.round(rw / k)), Math.max(2, Math.round(rh / k))], made = [];
    let next;
    try { next = { w: rw, h: rh, scale, main: target(rw, rh, made), ga: target(...q(6), made), gb: target(...q(6), made), na: target(...q(2.5), made), nb: target(...q(2.5), made) }; next.all = made; }
    catch (e) { made.forEach(drop); gl.bindFramebuffer(gl.FRAMEBUFFER, null); throw e; }
    if (F) F.all.forEach(drop);
    F = next; W = w; H = h;
  }
  function freeAll() {
    if (!gl) return;
    if (kit) kit.drop();
    if (prep) closeFiles(prep.files);
    for (const [o, d] of own) gl[d](o);
    own = new Map(); kit = null; motionAt = -1; motionWas = null; P = null; art = null; bulbs = null; F = null; S = null; prep = null; ready = false;
  }
  const yes = v => v === true || v === 'true' || v === 1 || v === '1';
  function init(g, { width, height, seed = 1, renderScale = 0.8, dropDemo = false } = {}) {
    if (gl) dispose();
    gl = g; st = fresh(); st.seed = Math.max(1, Math.round(+seed) || 1); scale = M.clamp(+renderScale || 0.8, 0.25, 1); drops = yes(dropDemo);
    failed = null; ready = false; W = H = 0; cur = wcur = 0; start = 1; const my = ++gen, t0 = Date.now();
    kit = programKit(gl, keep, '58 new year snow');
    try {
      if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('58 new year snow: this device cannot draw to float textures');
      gl.getExtension('OES_texture_float_linear');
      const par = gl.getExtension('KHR_parallel_shader_compile'), wind = flightShaders();
      P = { adv: compile(FULL, wind.advect, 'advect'), push: compile(FULL, wind.push, 'push'), curl: compile(FULL, wind.curl, 'curl'), force: compile(FULL, wind.force, 'force'), div: compile(FULL, wind.div, 'div'), pres: compile(FULL, wind.pres, 'pres'), grad: compile(FULL, wind.grad, 'grad'),
        fly: compile(FULL, FLY, 'fly'), flake: compile(FLAKE_V, FLAKE_F, 'flake'), back: compile(FULL, BACK, 'back'), bulb: compile(BULB_V, BULB_F, 'bulb'), fire: compile(FIRE_V, FIRE_F, 'fire'), blur: compile(FULL, BLUR, 'blur'), fin: compile(FULL, FINAL, 'final') };
      P.empty = keep(gl.createVertexArray(), 'deleteVertexArray');
      const made = [];
      S = { fly: [0, 1].map(() => target(TW, TH, made, gl.RGBA32F, 4, gl.NEAREST)), v: [0, 1].map(() => target(WX, WH, made)), p: [0, 1].map(() => target(WX, WH, made)), c: target(WX, WH, made), d: target(WX, WH, made) };
      clearWind();
      prep = { par, files: null, t0 };
      st.model = { state: 'loading', loadMs: null, readyMs: null, error: null };
      resize(width, height);
    } catch (e) { freeAll(); gl = null; throw e; }
    Promise.resolve().then(() => load()).then(files => { if (my !== gen || !gl || !prep) { closeFiles(files); return; } prep.files = files; st.model.loadMs = Date.now() - t0; },
      e => { if (my !== gen || !gl) return; fail(e); });
  }
  function clearWind() { cleanState(gl); for (const o of [...S.v, ...S.p]) { gl.bindFramebuffer(gl.FRAMEBUFFER, o.f); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); } gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
  function dispose() { gen++; freeAll(); gl = null; W = H = 0; }
  function fail(e) {
    failed = String((e && e.message) || e);
    st.model = { ...(st.model || {}), state: 'error', error: failed };
    st.view = { ...st.view, ready: false, model: st.model };
    gen++; freeAll(); W = H = 0;
  }
  // the start: the programs linked (the driver's threads where it can), then the files made into textures
  function advance() {
    const p = prep;
    if (!kit.linked(p.par)) return false;
    if (!p.files) return false;
    const { lights } = p.files;
    if (!lights || !Array.isArray(lights.bulbs) || lights.bulbs.length % 4 || !lights.bulbs.length || !Array.isArray(lights.clock) || lights.clock.length !== 4) throw new Error('58 new year snow: lights.json has no bulbs or no clock');
    const pic = im => { const t = keep(gl.createTexture(), 'deleteTexture'); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.bindTexture(gl.TEXTURE_2D, null); return t; };
    art = Object.fromEntries(PICS.map(k => [k, pic(p.files[k])])); art.clock = lights.clock.slice();
    closeFiles(p.files); p.files = null;
    const v = keep(gl.createVertexArray(), 'deleteVertexArray'), b = keep(gl.createBuffer(), 'deleteBuffer'); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lights.bulbs), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(0, 1); bulbs = { v, n: lights.bulbs.length / 4 };
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    prep = null; ready = true; st.model.state = 'ready'; st.model.readyMs = Date.now() - p.t0;
    return true;
  }

  const full = (o, tgt, fw, fh) => { gl.bindFramebuffer(gl.FRAMEBUFFER, o ? o.f : (tgt ? tgt.fbo : null)); gl.viewport(0, 0, o ? o.w : fw, o ? o.h : fh); gl.bindVertexArray(P.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  // the wind: 52's seven shaders, run as the prototype ran them
  function wind(dt, t, K, segs, cam) {
    const px = [1 / WX, 1 / WH], size = [cam.wide, cam.high], swap = (q, x, v) => { use(q, x, v); full(S.v[1 - wcur]); wcur = 1 - wcur; };
    gl.disable(gl.BLEND); swap(P.adv, { uV: S.v[wcur].t[0] }, { uSize: size, uDt: dt, uKeep: Math.exp(-dt * .55) });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);   // the air under the stroke is carried up to the stroke's own speed, not past it
    for (const s of segs) { use(P.push, {}, { uSize: size, uSeg: [s.ax, s.ay, s.bx, s.by], uVel: [s.vx * .85, s.vy * .85, .56 * s.r ** .7, 1 - Math.exp(-s.w * 26)] }); full(S.v[wcur]); }
    gl.disable(gl.BLEND); use(P.curl, { uV: S.v[wcur].t[0] }, { uPx: px }); full(S.c);
    swap(P.force, { uV: S.v[wcur].t[0], uC: S.c.t[0] }, { uPx: px, uSize: size, uDt: dt, uT: t, uBreeze: K.breeze * (.35 + .75 * st.level) * (1 - .85 * st.hang), uSway: .7 * Math.sin(t * .11) + .35 * Math.sin(t * .29 + 1) });
    use(P.div, { uV: S.v[wcur].t[0] }, { uPx: px }); full(S.d); let k = 0;
    for (let i = 0; i < PRESSURE; i++) { use(P.pres, { uP: S.p[k].t[0], uD: S.d.t[0] }, { uPx: px }); full(S.p[1 - k]); k = 1 - k; }
    swap(P.grad, { uP: S.p[k].t[0], uV: S.v[wcur].t[0] }, { uPx: px });
  }
  // the prototype's simulation half of frame(): one or two substeps
  function step(dt, t, K, segs, cam) {
    if (!(dt > 0)) return 0;
    cleanState(gl);
    const n = dt > .021 ? 2 : 1, d = dt / n, push = Math.min(1.5, K.wind ** .5);
    for (let i = 0; i < n; i++) {
      wind(d, t - dt + d * (i + 1), K, i ? [] : segs.map(s => ({ ...s, vx: s.vx * push, vy: s.vy * push })), cam);
      const A = S.fly[cur], ks = [], kS = [];
      const rings = st.kicks.filter(k => !k.beat), wig = st.kicks.reduce((a, k) => k.beat ? a + k.s * Math.exp(-(t - k.at) * 5) : a, 0);
      for (let j = 0; j < KICKS; j++) { const k = rings[j]; ks.push(...(k ? [k.x, k.y, k.z, t - k.at] : [0, 0, 0, 9])); kS.push(k ? k.s : 0); }
      use(P.fly, { uA: A.t[0], uB: A.t[1], uC: A.t[2], uD: A.t[3], uW: S.v[wcur].t[0] }, { uVP: cam.vp, uSpan: [2 * cam.tx, 2 * cam.ty], uTop: cam.top, uDt: d, uT: t, uFall: K.fall, uShare: Math.min(1, K.share * (.88 + .2 * st.level)), uHang: st.hang, uStorm: st.storm, uRate: 1, uGust: K.wind, uLift: st.lift, uStart: start, uFace: M.FACE });
      gl.uniform4fv(P.fly.u.uKick, ks); gl.uniform1fv(P.fly.u.uKickS, kS); gl.uniform1f(P.fly.u.uWig, Math.min(2, wig)); full(S.fly[1 - cur]); cur = 1 - cur; start = 0;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return n;
  }

  // ---- the frame. input: the host's (target, t s, beats, bpb, bpm, controls, beatWeight, energy, kicks: ages in s)
  function frame({ target: tgt = null, t, beats, bpb = 4, controls: c = {}, beatWeight, energy, kicks = [] }) {
    if (!gl) return;
    if (failed) throw new Error(failed);
    const fw = tgt ? tgt.width : gl.drawingBufferWidth || W, fh = tgt ? tgt.height : gl.drawingBufferHeight || H; resize(fw, fh);
    // dt clamped for the simulation (the prototype's 0..0.05); the clock's own follower gets the real one
    const now = Number.isFinite(t) ? t : 0, real = st.t === null ? 1 / 60 : Math.max(0, now - st.t), dt = Math.min(real, .05); st.t = now;
    const b = Number.isFinite(beats) ? beats : 0, cc = st.cc = cameraClock(st.cc, b, real); if (cc.jump) st.jumps++;
    const K = M.knobs(c), w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1, cam = st.cam = M.camera(fw / fh);
    // the music: followed every frame, also while the files load, so it is settled when the snow shows
    st.music = M.musicStep(cc.jump ? M.musicJump(st.music) : st.music, energy, dt, { beatsPassed: cc.dB, bpb });
    if (!ready) {
      try { advance(); } catch (e) { fail(e); throw new Error(failed); }
      if (!ready) {
        cleanState(gl); gl.bindFramebuffer(gl.FRAMEBUFFER, tgt ? tgt.fbo : null); gl.viewport(0, 0, fw, fh); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        st.black++; publish(K, w, fw, fh, 0); return;
      }
    }
    let music = st.music;
    if (drops) { const d = M.dropDemo(cc.b, bpb, cc.jump ? null : st.demoB); st.demoB = cc.b; if (d) music = { ...music, hang: d.hang, storm: d.storm, stormStart: d.start }; }
    st.musicNow = music;
    const fire = M.driveStep(st, { dt, now, music, beat: K.beat, works: K.works, weight: w, jump: cc.jump, kicks, energyKick: energy && energy.kick, seed: st.seed, cam });
    // the lights' kick (31 Dec): every kick the clock gives, whatever the beat knob, lights a new few windows and bulbs
    st.glow = Math.max((st.glow || 0) * Math.exp(-real * 3.5), kicks.length && !cc.jump ? 1 : 0); if (kicks.length && !cc.jump) st.kn = (st.kn || 0) + 1;
    for (const f of fire) shell(now, f.wait, cam);
    st.shells = st.shells.filter(s => now - s.at < s.life);
    const segs = st.gestures.take(dt, now); st.segs += segs.length;
    st.steps = step(dt, now, K, segs, cam);
    draw(now, cc.cb, K, c, cam, tgt, fw, fh);
    st.frames++; publish(K, w, fw, fh, segs.length);
  }
  function shell(t, wait, cam) { st.shells.push(M.shellOf(st.seed, st.sn++, cam, t + wait)); st.shells = st.shells.slice(-SHELLS); }
  // the prototype's draw(), its numbers kept
  function draw(t, beats, K, c, cam, tgt, fw, fh) {
    const A = S.fly[cur], crop = M.cropOf(cam), px = 2 * cam.ty / F.h, off = 1 - st.hang, chime = st.clock.chime, f_ = o => full(o, tgt, fw, fh);
    const light = [0, 0, 0]; for (const s of st.shells) { const a = t - s.at; if (a < 0) continue; const k = M.smooth(a / .12) * Math.exp(-a * 1.9) * (s.kind === 1 ? .8 : 1); (s.kind === 1 ? [1, .7, .42] : s.tint).forEach((x, i) => { light[i] += (x * .5 + .5) * k; }); } const most = Math.max(...light, 1e-6), fire = light.map(x => x / most * (1 - Math.exp(-most)) * K.works ** .5);
    const clk = art.clock, [x0, xr, xu] = [[0, 0], [clk[3], 0], [0, clk[3]]].map(([a, b]) => M.project(cam, [clk[0] + a, clk[1] + b, clk[2]])), sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
    cleanState(gl);
    use(P.back, { uNight: art.night, uWarm: art.warm, uFairy: art.fairy, uFire: art.fire }, { uCrop: crop, uNL: 1.12 * K.town ** .6, uWL: K.town * (.80 + .02 * Math.sin(t * .7)) * (.45 + .55 * off), uFL: K.town * (.34 + .30 * off), uT: t, uMus: M.clamp01(st.level || 0), uGlow: st.glow || 0, uKn: (st.kn || 0) % 97, uChime: chime, uAsp: fw / fh, uFireC: fire.map(x => x * .26 * K.town ** .5), uFairyC: [M.lerp(1, .75, K.ice), M.lerp(1, 1.1, K.ice), M.lerp(1, 2.6, K.ice)], uC0: x0, uCx: sub(xr, x0), uCy: sub(xu, x0), uHands: M.handsOf(st.clock.min) }); f_(F.main);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.bindVertexArray(P.empty);
    if (st.shells.length) { const s6 = [...Array(SHELLS)].map((_, i) => st.shells[i]); use(P.fire, { uMask: art.fire }, { uVP: cam.vp, uRes: [F.w, F.h], uCrop: crop }); gl.uniform4fv(P.fire.u.uShell, s6.flatMap(s => s ? [...s.p, t - s.at < -1.1 ? 99 : t - s.at] : [0, 0, 0, 99])); gl.uniform4fv(P.fire.u.uLook, s6.flatMap(s => s ? [s.seed, s.kind, s.life, s.size] : [0, 0, 1, 1])); gl.uniform3fv(P.fire.u.uTint, s6.flatMap(s => s ? s.tint : [0, 0, 0])); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, SHELLS * SPARKS); }
    gl.bindVertexArray(bulbs.v); use(P.bulb, {}, { uVP: cam.vp, uEye: M.CAM.eye, uR: cam.r, uU: cam.u, uPx: px, uT: t, uBeats: beats, uMus: M.clamp01(st.level || 0), uGlow: st.glow || 0, uKn: (st.kn || 0) % 97, uLit: (.35 + .65 * off) * K.town ** .5, uTone: [K.ice, K.many, 0] }); gl.uniform1fv(P.bulb.u.uPulse, st.pulse); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, bulbs.n);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.bindVertexArray(P.empty); use(P.flake, { uA: A.t[0], uB: A.t[1], uC: A.t[2], uD: A.t[3], uTex: art.flakes }, { uVP: cam.vp, uEye: M.CAM.eye, uR: cam.r, uU: cam.u, uPx: px, uSizeK: K.size, uFace: M.FACE, uFire: fire, uWarm: K.town ** .5 * (.5 + .5 * off) }); gl.uniform4fv(P.flake.u.uLamp, LAMPS.flat());
    gl.uniform1i(P.flake.u.uBase, NEAR); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, MAX - NEAR);
    // the few flakes close to the camera, out of focus
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.na.f); gl.viewport(0, 0, F.na.w, F.na.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.uniform1i(P.flake.u.uBase, 0); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, NEAR); gl.disable(gl.BLEND);
    for (const [a, b_, d] of [[F.na, F.nb, [1, 0]], [F.nb, F.na, [0, 1]]]) { use(P.blur, { uTex: a.t[0] }, { uD: [d[0] * .0011 / cam.tx * cam.ty, d[1] * .0011], uCut: 0 }); f_(b_); }
    use(P.blur, { uTex: F.main.t[0] }, { uD: [.0026 / cam.tx * cam.ty, 0], uCut: .62 }); f_(F.ga); use(P.blur, { uTex: F.ga.t[0] }, { uD: [0, .0052], uCut: 0 }); f_(F.gb); use(P.blur, { uTex: F.gb.t[0] }, { uD: [.0052 / cam.tx * cam.ty, 0], uCut: 0 }); f_(F.ga);
    use(P.fin, { uTex: F.main.t[0], uGlow: F.ga.t[0], uNear: F.na.t[0] }, { uI: Number.isFinite(c.intensity) ? c.intensity : 1, uOpacity: Number.isFinite(c.opacity) ? c.opacity : 1 }); f_(null);
    for (let i = 7; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.bindVertexArray(null); gl.useProgram(null); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  // what __qa shows: the values the scene used this frame
  function publish(K, w, fw, fh, segs) {
    const mu = st.music, used = st.musicNow || mu, g = st.gestures;
    st.view = { render: F ? [F.w, F.h] : [0, 0], canvas: [fw, fh], floatTargets: true, ready, model: st.model, beats: st.cc ? st.cc.b : null, lookBeats: st.cc ? st.cc.cb : null, dropDemo: drops };
    st.metrics = { w, beat: { g: K.g, strength: K.beat }, share: K.share, wind: K.wind, fall: K.fall, ice: K.ice, many: K.many, size: K.size, breeze: K.breeze, town: K.town, works: K.works,
      level: st.level, rel: mu.level, bassRel: mu.fb.rel, silent: mu.silent, hangOn: !!used.hang, hang: st.hang, stormOn: !!used.storm, storms: mu.storms, storm: st.storm, gust: st.gustAt !== null, lift: st.lift,
      clock: +st.clock.min.toFixed(2), chime: st.clock.chime, struck: st.clock.struck, party: st.party, shells: st.shells.length, fired: st.fired, pulse: st.pulse.slice(),
      kicks: st.n, kicksFromEnergy: st.kicksFromEnergy, rings: st.kicks.length, puffs: st.puffN + g.puffs, segs, segsTotal: st.segs, gestures: { active: g.active, ended: g.ended, dropped: g.dropped, puffs: g.puffs, rejected: g.strokes.rejected },
      steps: st.steps, frames: st.frames, black: st.black, jumps: st.jumps };
  }
  // the wind gesture: { phase, x, y, id, r, t }. A click (a short start and end at one point) is a puff there
  function gesture(name, ev) {
    if (name !== 'wind' || !ev) return false;
    if (!st.cam) return true;   // nothing to push before the first frame
    const r = st.gestures.event({ ...ev, t: Number.isFinite(ev.t) ? ev.t : (st.t ?? 0) }, st.cam);
    if (r && r.puff) st.kicks.push({ ...M.puffAt(r.puff.x, r.puff.y, st.cam), at: st.t ?? 0 });
    return true;
  }
  // the buttons: 1 midnight (the prototype's: the whirl, the lift, the clock strikes, fireworks), 2 a firework, 3 a puff;
  // each taken by the next frame
  function press(slot, holdMs = 0, now = performance.now()) {
    st.triggerLog.push({ t: now, slot: `trigger${slot}` }); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot === 1) { st.pendGust = 1; return true; } if (slot === 2) { st.pendShell++; return true; } if (slot === 3) { st.pendPuff++; return true; } return false;
  }
  // a reset: the snow starts again, the air still, the clock at five to twelve
  function reset() {
    const k = { seed: st.seed, triggerLog: st.triggerLog, model: st.model, t: st.t, cc: st.cc, music: st.music };
    st = { ...fresh(), ...k };
    motionAt = -1; motionWas = null; start = 1;
    if (S) clearWind();
  }
  function read() {
    const o = S.fly[cur], r = []; gl.bindFramebuffer(gl.FRAMEBUFFER, o.f);
    for (let i = 0; i < 4; i++) { const a = new Float32Array(MAX * 4); gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); gl.readPixels(0, 0, TW, TH, gl.RGBA, gl.FLOAT, a); r.push(a); }
    gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return r;
  }
  const qa = { get view() { return st.view; }, get metrics() { return st.metrics; }, get frames() { return st.frames; }, get renderScale() { return scale; }, get triggerLog() { return st.triggerLog; },
    get live() { return own.size; }, get ready() { return ready; },
    // the motion check: reads the flakes back (a stall), so only when asked, and once a frame however often it is asked
    get motion() { if (!ready || !S) return null; if (motionAt !== st.frames) { motionWas = M.motionOf(read()); motionAt = st.frames; } return motionWas; },
    gesture: (name, ev) => gesture(name, ev) };
  return { id: '58-new-year-snow', title: '58 · New Year Snow', init, resize, frame, dispose, press, reset, gesture, release: () => true,
    setRenderScale(v) { if (Number.isFinite(v)) { scale = M.clamp(v, 0.25, 1); if (gl && W && H) resize(W, H); } return scale; },
    trigger(name) { const i = TRIGGERS.findIndex(x => x.name === name); return i >= 0 ? press(i + 1) : false; },
    qa };
}

// hardware knobs 1 to 4: beat (the host's), amount, town, colour (the brief's); the rest are macros (?fall= etc.)
const RANGES = [['amount', 'snow'], ['town', 'town lights'], ['colour', 'ice … gold … colours'], ['push', 'wind strength'], ['breeze', 'breeze'], ['fall', 'fall speed'], ['size', 'flake size'], ['fireworks', 'fireworks'], ['intensity', 'intensity']];
export const MACROS = RANGES.map(([name, label], i) => ({ slot: `macro${i + 1}`, name, label, default: 0.5, quantise: 'none' }));
export const TRIGGERS = [['midnight', 'midnight', 'Z'], ['firework', 'firework', 'X'], ['puff', 'puff', 'C']].map(([name, label, key], i) => ({ slot: `trigger${i + 1}`, name, label, key, mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 }));
export const CONTROLS = [{ name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 }, ...RANGES.map(([name, label]) => ({ name, label, kind: 'range', default: 0.5, ...(name === 'amount' ? { amount: true } : {}) })), ...TRIGGERS.map(t => ({ name: t.name, label: t.label, kind: 'action' }))];
// the one gesture, 52's: the monitor's mouse and the lidar reach this scene as they reach 52
export const GESTURES = [{ name: 'wind', label: 'wind', ids: true, size: true }];
export const intensityOf = M.intensityOf;
export const DETAIL = [{ name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 }, { name: 'renderScale', type: 'float', default: 0.8, min: 0.25, max: 1 }, { name: 'dropDemo', type: 'bool', default: false }];
export default { ...createScene(), inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL], pin: ['seed'], outputs: [], macros: MACROS, triggers: TRIGGERS, gestures: GESTURES, perf: { soloScale: 1, blendScale: 1 } };
export const HOST = {
  title: '58 · New Year Snow', hudName: '58 new year snow', surface: 'town',
  theme: { text: '#eef4ff', h3: '#ffc861', label: '#a9c4ff', border: '#24345f', button: '#121c38', on: '#24345f', onBorder: '#ffc861', link: '#ffe1a0' },
  drop: [16, 0], lanes: ['kick'], knobs: { amount: 2, town: 3, colour: 4 }, macroAliases: RANGES.map(r => r[0]),
  // renderScale 0.8: the prototype page's; dropDemo: 53's breakdown and drop every 16 bars without music
  // bodies: the host's own ?bodies= (1, or the bridge's port; host/bodies-live.js portOf), listed so a set line may give it
  detail: [['renderScale', 0.25, 1, 0.8, 'real'], ['dropDemo', false], ['bodies', '']],
  // people (?bodies=1, ?walkers=): the presence eddy round each one standing in the picture (host/bodies.js `eddy`)
  bodies: { eddy: M.EDDY },
  hud: (m, v) => ` · ${v && v.ready ? 'snow' : '…'}${m && m.hangOn ? ' · breakdown' : ''}${m && m.stormOn ? ' · midnight' : m && m.gust ? ' · midnight (button)' : ''} · ${clockText(m && m.clock)} · level ${(m && Number.isFinite(m.level) ? m.level : 0).toFixed(2)}`,
  qa: ({ S, params, state }) => ({ get newYearSnow() { return { ...S.metrics, beat: S.metrics.beat ? S.metrics.beat.strength : null, ...S.view, frames: S.frames, live: S.live, knobs: { beat: params.beatKnob, amount: params.amountKnob, town: params.townKnob, colour: params.colourKnob }, controls: state.ctlNow }; },
    get newYearSnowMotion() { return S.motion; }, newYearSnowGesture: (name, ev) => S.gesture(name, ev) }),
};
// the tower's time for the HUD: minutes from midnight as hh:mm
function clockText(min) { if (!Number.isFinite(min)) return '23:55'; const m = ((Math.round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }
