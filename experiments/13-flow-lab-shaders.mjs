// Flow Lab (13-flow-lab.html): the text of every shader. Moved out of the page byte for byte (#526 stage 2,
// docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md); the page compiles them in PASSES' order, as before, and reads these
// as window.FlowLabShaders. It imports only the set helpers' MIX, which advect's mix pass writes into its text.
import * as SET from './13-flow-lab-set.mjs';

export const FULL_VS = `#version 300 es
out vec2 vUv;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

// shared: grid spacing, aspect, solid discs (x, y, r, weight) in uv with r in units of height.
// HEAD_A tests the discs directly (the mask bake, the display's rims); every sim pass uses HEAD,
// which reads the mask baked once per step (QA box: the disc loop ran in all ~80 solver passes).
export const HEAD_A = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform vec2 uTexel;
uniform float uAspect;
uniform vec4 uObs[10];
uniform vec4 uObsS[10];   // shape: sides (0 = disc, 1 = noise blob, 2 = rock, 3–7 = rounded polygon), rotation, bumpiness, phase/seed
uniform int uObsN;
float rockH(float seed, float k) { return fract(sin(seed * 91.17 + k * 12.9898) * 43758.5453); }
float vh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(vh(i), vh(i + vec2(1.0, 0.0)), f.x), mix(vh(i + vec2(0.0, 1.0)), vh(i + vec2(1.0, 1.0)), f.x), f.y); }
// the obstacle's radius in direction a (star-shaped, so "inside" is length(d) < obsR): the same maths as obsRad() in JS
float obsR(int i, float a) {
  float R = uObs[i].z * uObs[i].w;
  vec4 s = uObsS[i];
  if (s.x > 1.5 && s.x < 2.5) {   // a rock: 9 chipped facets (straight chords between irregular vertices) plus fine roughness
    float n = 9.0, dA = 6.2831853 / n, b = mod(a - s.y, 6.2831853), k = min(floor(b / dA), n - 1.0), t = b - k * dA;
    float r0 = 0.78 + 0.34 * rockH(s.w, k), r1 = 0.78 + 0.34 * rockH(s.w, mod(k + 1.0, n));
    float rf = r0 * r1 * sin(dA) / (r0 * sin(t) + r1 * sin(dA - t));
    return R * rf * (1.0 + s.z * (0.5 * sin(13.0 * a + s.w) + 0.3 * sin(23.0 * a + 2.0 * s.w) + 0.2 * sin(37.0 * a + 3.0 * s.w)));
  }
  if (s.x > 2.5) {   // rounded polygon: the polygon's radius blended a quarter of the way to its inscribed circle
    float k = 6.2831853 / s.x, t = mod(a - s.y, k) - 0.5 * k;
    return R * mix(cos(0.5 * k) / cos(t), cos(0.5 * k), 0.25);
  }
  if (s.x > 0.5) return R * (1.0 + s.z * (0.55 * sin(2.0 * a + s.w) + 0.3 * sin(3.0 * a + 2.0 * s.w) + 0.15 * sin(5.0 * a + 3.0 * s.w)));
  return R;
}
float solid(vec2 uv) {
  for (int i = 0; i < 10; i++) {
    if (i >= uObsN) break;
    vec2 d = (uv - uObs[i].xy) * vec2(uAspect, 1.0);
    if (uObs[i].w > 0.02 && length(d) < obsR(i, atan(d.y, d.x))) return 1.0;
  }
  return 0.0;
}
`;
export const HEAD = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform vec2 uTexel;
uniform float uAspect;
uniform sampler2D uSolidT;
float solid(vec2 uv) { return texture(uSolidT, uv).r; }
`;
export const NOISE = `
vec2 hash2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return -1.0 + 2.0 * fract(sin(p) * 43758.5453123); }
float gnoise(vec2 p) {   // gradient noise (iq)
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(dot(hash2(i), f), dot(hash2(i + vec2(1, 0)), f - vec2(1, 0)), u.x),
             mix(dot(hash2(i + vec2(0, 1)), f - vec2(0, 1)), dot(hash2(i + vec2(1, 1)), f - vec2(1, 1)), u.x), u.y);
}
uniform float uOct, uTime, uSeed, uNoiseScale;
float psi(vec2 p) {
  float s = 0.0, a = 1.0;
  for (int k = 0; k < 5; k++) { if (float(k) >= uOct) break; s += a * gnoise(p + vec2(uSeed * 7.1 + 0.11 * uTime * float(k + 1), -0.07 * uTime + uSeed * 3.3)); p *= 2.03; a *= 0.5; }
  return s;
}
float psiW(vec2 uv) {   // the potential at a uv point, faded to 0 within 5 % of every wall
  vec2 r = smoothstep(0.0, 0.05, uv) * smoothstep(0.0, 0.05, 1.0 - uv);
  return psi(uv * vec2(uAspect, 1.0) * uNoiseScale) * r.x * r.y;
}
vec2 curlNoise(vec2 p) {   // u = (dψ/dy, −dψ/dx): divergence-free
  float e = 0.01;
  return vec2(psi(p + vec2(0, e)) - psi(p - vec2(0, e)), -(psi(p + vec2(e, 0)) - psi(p - vec2(e, 0)))) / (2.0 * e);
}
`;
// Velocity lives on a staggered (MAC) grid: texel (i, j) holds u on the cell's left face and v
// on its bottom face, so u is at the texel centre − ½ cell in x, v at − ½ cell in y.
// mix (ink, the user's audition, 1 Dec: "when all colours have mixed it looks dirty"): the dye's fade grows where its
// colour is a grey mix, k = uDiss·(1 + uMixFade·(1 − smoothstep(S0, S1, sat))) with sat = (max − min) / max of the dye
// amounts (13-flow-lab-set.mjs MIX). A splat's own colour (sat 0.6–0.8) fades as before; only the mix goes faster.
// The recipes without mixFade use the pass as it was (mix false: the same source, the same calls).
export const advectFS = mix => HEAD + `
uniform sampler2D uVel, uSrc; uniform float uDt, uDiss; uniform int uIsVel;${mix ? ' uniform float uMixFade;' : ''}
uniform vec4 uWalls;
vec2 velAt(vec2 p) {
  float u = texture(uVel, p + vec2(0.5 * uTexel.x, 0.0)).x, v = texture(uVel, p + vec2(0.0, 0.5 * uTexel.y)).y;
  // the faces on a closed right or top wall are not stored: fall to 0 there instead of
  // clamping to the last stored face (QA box: that leaked the dye out through those walls)
  float N = 1.0 / uTexel.x, M = 1.0 / uTexel.y, fx = p.x * N, fy = p.y * M;
  if (uWalls.y > 0.5 && fx > N - 1.0) u *= clamp(N - fx, 0.0, 1.0);
  if (uWalls.w > 0.5 && fy > M - 1.0) v *= clamp(M - fy, 0.0, 1.0);
  return vec2(u, v);
}
// Back-trace with RK3 (Ralston) instead of one Euler step. A one-step trace x − dt·u maps area by
// det(I − dt∇u) = 1 − dt∇·u + dt² det∇u, so even an exactly divergence-free field gains or loses
// dye at second order where it swirls hard (QA box: curl −9 %/10 s with the sign flipping with
// wind and scale). RK3 pushes that error to fourth order for three more texture reads.
vec2 trace(vec2 p) {
  vec2 k1 = velAt(p);
  vec2 k2 = velAt(p - 0.5 * uDt * k1 * uTexel);
  vec2 k3 = velAt(p - 0.75 * uDt * k2 * uTexel);
  return p - uDt * (2.0 * k1 + 3.0 * k2 + 4.0 * k3) / 9.0 * uTexel;
}
void main() {
  if (uIsVel == 1) {   // trace back from each face and read the same component there
    vec2 pu = vUv - vec2(0.5 * uTexel.x, 0.0), pv = vUv - vec2(0.0, 0.5 * uTexel.y);
    vec2 su = trace(pu), sv = trace(pv);
    vec2 v = vec2(texture(uSrc, su + vec2(0.5 * uTexel.x, 0.0)).x, texture(uSrc, sv + vec2(0.0, 0.5 * uTexel.y)).y);
    o = vec4(v / (1.0 + uDiss * uDt), 0.0, 1.0);
    if (solid(vUv) > 0.5) o = vec4(0.0);
  } else {             // cell-centred dye and temperature
    vec2 c = trace(vUv);
${mix ? `    vec4 s = texture(uSrc, c);
    float mx = max(s.r, max(s.g, s.b)), sat = mx > 1e-5 ? (mx - min(s.r, min(s.g, s.b))) / mx : 1.0;
    o = s / (1.0 + uDiss * (1.0 + uMixFade * (1.0 - smoothstep(${SET.MIX.S0.toFixed(3)}, ${SET.MIX.S1.toFixed(3)}, sat))) * uDt);` : '    o = texture(uSrc, c) / (1.0 + uDiss * uDt);'}
  }
}`;
// the fragment shader of every pass but advect (advectFS above), by the page's name for it
export const PASSES = {
  mask: HEAD_A + `
void main() { o = vec4(solid(vUv), 0.0, 0.0, 1.0); }`,
  // all of a step's dye sources in one pass (they were one full-resolution pass each: kh drew 12)
  sources: HEAD + `
uniform sampler2D uTarget; uniform vec4 uS[24]; uniform vec3 uC[24]; uniform int uN;
void main() {
  vec3 c = texture(uTarget, vUv).xyz;
  for (int i = 0; i < 24; i++) { if (i >= uN) break; vec2 p = vUv - uS[i].xy; p.x *= uAspect; c += exp(-dot(p, p) / uS[i].z) * uC[i]; }
  o = vec4(c, 1.0);
}`,
  splat: HEAD + `
uniform sampler2D uTarget; uniform vec2 uPoint; uniform vec3 uValue; uniform float uRadius;
void main() { vec2 p = vUv - uPoint; p.x *= uAspect; o = vec4(texture(uTarget, vUv).xyz + exp(-dot(p, p) / uRadius) * uValue, 1.0); }`,
  forces: HEAD + NOISE + `
uniform sampler2D uVel, uTemp; uniform float uDt, uWind, uBuoy, uKH, uKHU, uInflow, uU, uCurlEng, uCurlSpeed, uLockS;
uniform vec4 uLock;   // wake forcing (lock-in): x, y, radius (height units), acceleration
void main() {
  // Curl noise straight onto the MAC faces: ψ at the cell corners, u = Δψ along y, v = −Δψ along
  // x, so the discrete divergence is exactly zero; ψ is ramped to 0 at the walls, so nothing flows
  // through them. (QA box: curl lost 7.5–9 % dye per 10 s with a cell-centred field on faces.)
  vec2 v = texture(uVel, vUv).xy;
  vec2 c00 = vUv - 0.5 * uTexel, cu = c00 + vec2(0.0, uTexel.y), cv = c00 + vec2(uTexel.x, 0.0);
  float dp = uNoiseScale * uTexel.y;
  float p00 = psiW(c00), pu = psiW(cu), pv = psiW(cv);
  vec2 cn = vec2(pu - p00, -(pv - p00)) / dp;
  v += uDt * uWind * cn;
  v = mix(v, cn * uCurlSpeed, uCurlEng);                       // engine B: the velocity is the curl field
  v.y += uDt * uBuoy * texture(uTemp, vUv).x;                  // buoyancy
  if (uKH > 0.0) {                                             // keep the two layers sliding
    float target = vUv.y > 0.5 ? uKHU : -uKHU, band = smoothstep(0.32, 0.46, abs(vUv.y - 0.5));
    v.x = mix(v.x, target, band * uKH * clamp(uDt * 6.0, 0.0, 1.0));
  }
  if (uInflow > 0.0 && vUv.x < 3.0 * uTexel.x) v = mix(v, vec2(uU, 0.0), uInflow);
  if (uLock.w != 0.0) { vec2 d = (vUv - uLock.xy) * vec2(uAspect, 1.0); v.y += uDt * uLock.w * uLockS * exp(-dot(d, d) / (uLock.z * uLock.z)); }
  if (solid(vUv) > 0.5) v = vec2(0.0);
  o = vec4(v, 0.0, 1.0);
}`,
  curl: HEAD + `
uniform sampler2D uVel;
void main() {
  float L = texture(uVel, vUv - vec2(uTexel.x, 0)).y, R = texture(uVel, vUv + vec2(uTexel.x, 0)).y;
  float B = texture(uVel, vUv - vec2(0, uTexel.y)).x, T = texture(uVel, vUv + vec2(0, uTexel.y)).x;
  o = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
}`,
  vort: HEAD + `
uniform sampler2D uVel, uCurl; uniform float uDt, uCurlK;
void main() {
  float L = texture(uCurl, vUv - vec2(uTexel.x, 0)).x, R = texture(uCurl, vUv + vec2(uTexel.x, 0)).x;
  float B = texture(uCurl, vUv - vec2(0, uTexel.y)).x, T = texture(uCurl, vUv + vec2(0, uTexel.y)).x, C = texture(uCurl, vUv).x;
  vec2 f = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  f /= length(f) + 1e-4; f *= uCurlK * C; f.y *= -1.0;
  vec2 v = texture(uVel, vUv).xy + f * uDt;
  if (solid(vUv) > 0.5) v = vec2(0.0);
  o = vec4(v, 0.0, 1.0);
}`,
  diffuse: HEAD + `
uniform sampler2D uX, uB; uniform float uAlpha;   // (I − ν dt ∇²) x = b, Jacobi
void main() {
  vec2 L = texture(uX, vUv - vec2(uTexel.x, 0)).xy, R = texture(uX, vUv + vec2(uTexel.x, 0)).xy;
  vec2 B = texture(uX, vUv - vec2(0, uTexel.y)).xy, T = texture(uX, vUv + vec2(0, uTexel.y)).xy;
  vec2 v = (texture(uB, vUv).xy + uAlpha * (L + R + B + T)) / (1.0 + 4.0 * uAlpha);
  if (solid(vUv) > 0.5) v = vec2(0.0);
  o = vec4(v, 0.0, 1.0);
}`,
  // Divergence by forward differences of the face velocities and gradient by backward
  // differences of p, so div(grad p) is exactly the 5-point Laplacian the Jacobi pass solves
  // (QA box: the old 2-cell central pair left the grid-scale part, ~45 % removed).
  divergence: HEAD + `
uniform sampler2D uVel; uniform vec4 uWalls;   // left, right, bottom, top: 1 = wall, 0 = open
float fu(vec2 uv) {   // u on the left face of the cell at uv; a face next to a solid is shut
  if (solid(uv) > 0.5) return 0.0;
  if (uv.x - uTexel.x < 0.0) return uWalls.x > 0.5 ? 0.0 : texture(uVel, uv).x;
  return solid(uv - vec2(uTexel.x, 0.0)) > 0.5 ? 0.0 : texture(uVel, uv).x;
}
float fv(vec2 uv) {   // v on the bottom face
  if (solid(uv) > 0.5) return 0.0;
  if (uv.y - uTexel.y < 0.0) return uWalls.z > 0.5 ? 0.0 : texture(uVel, uv).y;
  return solid(uv - vec2(0.0, uTexel.y)) > 0.5 ? 0.0 : texture(uVel, uv).y;
}
void main() {
  float uL = fu(vUv), vB = fv(vUv);
  // open outflow: the last column is a ghost layer (p = 0) whose stored left face is the outflow
  // face of the last fluid cell, corrected by the gradient like every other face
  bool ghost = uWalls.y < 0.5 && vUv.x + uTexel.x > 1.0;
  float uR = vUv.x + uTexel.x > 1.0 ? 0.0 : fu(vUv + vec2(uTexel.x, 0.0));
  float vT = vUv.y + uTexel.y > 1.0 ? (uWalls.w > 0.5 ? 0.0 : vB) : fv(vUv + vec2(0.0, uTexel.y));
  o = vec4(solid(vUv) > 0.5 || ghost ? 0.0 : (uR - uL + vT - vB), 0.0, 0.0, 1.0);
}`,
  pressure: HEAD + `
uniform sampler2D uP, uDiv; uniform float uOpenRight, uParity, uOmega;   // red-black SOR
float Pn(vec2 uv, float pc) { return solid(uv) > 0.5 ? pc : texture(uP, uv).x; }
void main() {
  float pc = texture(uP, vUv).x;
  float L = Pn(vUv - vec2(uTexel.x, 0), pc), R = Pn(vUv + vec2(uTexel.x, 0), pc);
  float B = Pn(vUv - vec2(0, uTexel.y), pc), T = Pn(vUv + vec2(0, uTexel.y), pc);
  float gs = 0.25 * (L + R + B + T - texture(uDiv, vUv).x);
  bool mine = mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0) == uParity;
  o = vec4(mine ? mix(pc, gs, uOmega) : pc, 0.0, 0.0, 1.0);
  if (uOpenRight > 0.5 && vUv.x + uTexel.x > 1.0) o = vec4(0.0, 0.0, 0.0, 1.0);   // outflow ghost column: p = 0
}`,
  gradient: HEAD + `
uniform sampler2D uP, uVel; uniform vec4 uWalls;
const float BACKFLOW_MAX = 308.0;
void main() {
  float pc = texture(uP, vUv).x;
  vec2 l = vUv - vec2(uTexel.x, 0.0), b = vUv - vec2(0.0, uTexel.y);
  bool edgeL = l.x < 0.0, edgeB = b.y < 0.0;
  float pL = edgeL ? pc : texture(uP, l).x, pB = edgeB ? pc : texture(uP, b).x;
  vec2 v = texture(uVel, vUv).xy - vec2(pc - pL, pc - pB);
  if (solid(vUv) > 0.5 || (!edgeL && solid(l) > 0.5) || (edgeL && uWalls.x > 0.5)) v.x = 0.0;   // shut faces
  if (solid(vUv) > 0.5 || (!edgeB && solid(b) > 0.5) || (edgeB && uWalls.z > 0.5)) v.y = 0.0;
  // open outflow: what flows back in through the last two columns' faces is limited to BACKFLOW_MAX cells/s (the
  // user's ruling, 23 Dec, #569's ends). The p = 0 ghost column takes fluid from outside without limit, and rocks' big
  // eddies at curl 1 or wild came back in as gusts (backflow up to 5344). Vortex never passes 133; rocks' middle passes
  // 308 on ~1.4 % of steps (worst 501), its look change; a limit above the middle's (2000) did not stop the gusts.
  if (uWalls.y < 0.5 && vUv.x + 2.0 * uTexel.x > 1.0) v.x = max(v.x, -BACKFLOW_MAX);
  o = vec4(v, 0.0, 1.0);
}`,
  display: HEAD_A + `
// uHat is set and unused since 25 Dec (it lit the whole frame); left declared so the page's GL calls stay the old page's,
// call for call (frozen-flow-lab.test.mjs): a driver drops an unused uniform, and the page then sets a null location
uniform sampler2D uDye; uniform float uKick, uHat, uExposure, uTone;
void main() {
  vec3 c = texture(uDye, vUv).rgb * exp2(uExposure);
  vec2 e = vec2(1.0) / vec2(textureSize(uDye, 0));
  float gx = dot(texture(uDye, vUv + vec2(e.x, 0)).rgb - texture(uDye, vUv - vec2(e.x, 0)).rgb, vec3(0.33));
  float gy = dot(texture(uDye, vUv + vec2(0, e.y)).rgb - texture(uDye, vUv - vec2(0, e.y)).rgb, vec3(0.33));
  c += vec3(0.25) * clamp(gx - gy, 0.0, 1.0);                     // a soft sheen on the folds
  // the same soft curve; tone 1 caps its white point at 0.97, so the brighter (exposed) dye never clips. No kick in
  // it (the user, 25 Dec: "the whole frame brightness bump is disturbing"): its gain was 1.4 + 0.4·kick, so every
  // kick lifted the whole frame; it stays at 1.4, its value between kicks. The kick lights only the rims below.
  c = (1.0 - 0.03 * uTone) * (vec3(1.0) - exp(-c * 1.4));
  if (solid(vUv) > 0.5) {
    float rim = 0.0, t = 1.0; int hit = -1; vec2 dd = vec2(1.0, 0.0);
    for (int i = 0; i < 10; i++) {
      if (i >= uObsN) break;
      vec2 d = (vUv - uObs[i].xy) * vec2(uAspect, 1.0); float r = obsR(i, atan(d.y, d.x));
      rim = max(rim, smoothstep(r - 0.006, r, length(d)));
      if (hit < 0 && length(d) < r) { hit = i; t = length(d) / r; dd = d; }
    }
    if (hit >= 0 && uObsS[hit].x > 1.5 && uObsS[hit].x < 2.5) {
      // stone (#58, user: "like actual rocks"): a dome lit from the upper left, granite grain, dark veins,
      // darker towards the waterline, and a wet glint on the rim that flashes with the kick
      float seed = uObsS[hit].w;
      vec3 nrm = normalize(vec3(normalize(dd + 1e-6) * t * 1.1, sqrt(max(0.0, 1.0 - t * t)) + 0.25));
      float lit = 0.22 + 0.78 * max(0.0, dot(nrm, normalize(vec3(-0.5, 0.6, 0.65))));
      vec2 q = vUv * vec2(uAspect, 1.0) * 70.0 + seed * 17.0;
      float g = 0.5 * vnoise(q) + 0.3 * vnoise(q * 2.7) + 0.2 * vnoise(q * 7.3);
      float vein = smoothstep(0.03, 0.0, abs(vnoise(q * 0.3 + 3.0) - 0.5)) * 0.6 + smoothstep(0.02, 0.0, abs(vnoise(q * 0.8 + 9.0) - 0.5)) * 0.35;
      vec3 stone = mix(vec3(0.30, 0.28, 0.26), vec3(0.46, 0.41, 0.35), fract(seed * 0.37)) * (0.65 + 0.7 * g) * (1.0 - vein);
      c = stone * lit * mix(0.45, 1.0, smoothstep(1.0, 0.7, t)) + vec3(0.55, 0.75, 1.0) * rim * (0.2 + 0.6 * uKick);
    } else c = vec3(0.05, 0.06, 0.08) + vec3(0.5, 0.7, 1.0) * rim * (0.4 + 0.6 * uKick);
  }
  float vig = smoothstep(1.2, 0.35, length(vUv - 0.5) * 1.4);
  o = vec4(c * (0.75 + 0.25 * vig), 1.0);   // no hat lift: it was whole-frame too (25 Dec)
}`,
  clear: HEAD + `
uniform sampler2D uSrc; uniform float uK;
void main() { o = texture(uSrc, vUv) * uK; }`,
};
