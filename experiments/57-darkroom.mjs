// 57 · The Darkroom: the Photo Factory's shader version (#515; the user picked it on 29 Dec, "Darkroom"),
// scene.html?s=57-darkroom. Raw WebGL2, full-screen passes (a field: the skill's section 1a), its fluid copied from
// 50 Paint Water (50 is not changed). It reads only the Photo Factory's list (docs/PHOTO_FACTORY_SEAMS.md, "The list"),
// for now the made test pictures and clip in experiments/assets/photo-factory/; no guest's photo is in the repo.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1; docs/scenes/57-darkroom.md):
//   reference  a print coming up in the developer tray under a red safelight, filmed very close
//   palette    black liquid; safelight #c81e1e as a dim edge light; amber #ffb46a for glints and caustics; every
//              other colour comes from the pictures
//   light      one low lamp across the surface: long thin glints on the ripples, caustics on the tray's floor, deep
//              black between
//   motion     beat: a drop falls beside the picture; bar: the pigment currents turn; one picture's life (8 bars at
//              the defaults): its colours swirl in as threads (2 bars), fold together and lock into the picture on a
//              downbeat (1 bar), hold (4 bars), pour off (1 bar); what pours off is the pigment the next one's threads
//              start from, so each guest is painted from the one before
//   kick       a drop lands beside the picture; its ring bends the light around the print, never across it (the waves
//              are absorbed at its edge). No beat: slow swell, a drop now and then
// The finished picture (the brief): while it holds, it is the original, sampled where it lies with no displacement at
// all (the final pass's hold branch), no colour change but one scale for the peak light (M.PEAK), no flash, at most
// 60 % of the height (M.printRect), and the waves, pigment and glints never reach it. A video plays there clear.
// Its line is drawn as text into a canvas, never as HTML.
// The passes:
//   velocity   a stable-fluids solver on a coarse grid (50's), stirred by curl noise; drops and the leaving picture push
//   pigment    optical density × amount (50's rule: colours mix like paint), moved by the velocity, thinning slowly;
//              the leaving picture pours its own colours in
//   waves      the wave equation, struck by the drops, held at zero inside the print
//   surface    waves + long ambient ripples, their slope, and the light they gather on the floor (caustics)
//   tray       the picture of the tray: the floor's caustics, the lamp's glints, the safelight's edge, the pigment
//   final      ACES-free shoulder and sRGB by hand (50's), bloom, ±0.5/255 dither, and the picture and its line
// Output: sRGB written by hand into the default framebuffer; the picture is composited after the encode, in sRGB.
import * as M from './57-darkroom-math.mjs';
import { loadList, KIND } from './photo-factory-list.mjs';

export const LIST_URL = new URL('./assets/photo-factory/list.json', import.meta.url).href;

const VS = `#version 300 es
out vec2 vUv;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const NJ = 6, NH = 6, NB = 4;
const HEAD = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform float uA;   // the frame's width / height: world = uv * (uA, 1)
vec2 toW(vec2 uv) { return uv * vec2(uA, 1.0); }
float h21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
float sq(float x) { return x * x; }
bool inRect(vec2 uv, vec4 r) { return all(greaterThanEqual(uv, r.xy)) && all(lessThan(uv, r.xy + r.zw)); }
`;

// ---- the fluid (50's stable fluids, on the frame's own shape)
const VEL_FS = HEAD + `
uniform sampler2D uVel; uniform float uDt, uStir, uTime; uniform vec2 uSeed;
uniform vec4 uJet[${NJ}];   // x, y (uv), radius (world), push outward (world/s)
float psi(vec2 p) { return vnoise(p * 1.6 + uSeed + vec2(uTime * 0.05, 0.0)) + 0.45 * vnoise(p * 3.4 - uSeed + vec2(0.0, uTime * 0.08)); }
void main() {
  vec2 P = vec2(uA, 1.0), w = toW(vUv), v = texture(uVel, vUv).xy;
  v = texture(uVel, vUv - 0.5 * uDt * v / P).xy;
  v = texture(uVel, vUv - uDt * v / P).xy;
  float e = 0.02;
  vec2 t = vec2(psi(w + vec2(0, e)) - psi(w - vec2(0, e)), psi(w - vec2(e, 0)) - psi(w + vec2(e, 0))) / (2.0 * e);
  v += (t * uStir - v) * (1.0 - exp(-0.6 * uDt));
  for (int i = 0; i < ${NJ}; i++) if (uJet[i].w != 0.0) { vec2 d = w - toW(uJet[i].xy); float r = length(d); v += normalize(d + 1e-6) * uJet[i].w * uDt * exp(-sq(r / uJet[i].z)); }
  vec2 q = smoothstep(vec2(0.0), vec2(0.04), vUv) * smoothstep(vec2(0.0), vec2(0.04), 1.0 - vUv);
  o = vec4(v * q.x * q.y, 0.0, 1.0);
}`;
const DIV_FS = HEAD + `
uniform sampler2D uVel; uniform vec2 uPx;
void main() { vec2 h = vec2(uA, 1.0) * uPx * 2.0;
  o = vec4((texture(uVel, vUv + vec2(uPx.x, 0)).x - texture(uVel, vUv - vec2(uPx.x, 0)).x) / h.x + (texture(uVel, vUv + vec2(0, uPx.y)).y - texture(uVel, vUv - vec2(0, uPx.y)).y) / h.y, 0, 0, 1); }`;
const JAC_FS = HEAD + `
uniform sampler2D uP, uDiv; uniform vec2 uPx;
void main() { float h = uA * uPx.x;
  o = vec4(0.25 * (texture(uP, vUv + vec2(uPx.x, 0)).x + texture(uP, vUv - vec2(uPx.x, 0)).x + texture(uP, vUv + vec2(0, uPx.y)).x + texture(uP, vUv - vec2(0, uPx.y)).x - h * h * texture(uDiv, vUv).x), 0, 0, 1); }`;
const GRAD_FS = HEAD + `
uniform sampler2D uP, uVel; uniform vec2 uPx;
void main() { vec2 h = vec2(uA, 1.0) * uPx * 2.0;
  o = vec4(texture(uVel, vUv).xy - vec2(texture(uP, vUv + vec2(uPx.x, 0)).x - texture(uP, vUv - vec2(uPx.x, 0)).x, texture(uP, vUv + vec2(0, uPx.y)).x - texture(uP, vUv - vec2(0, uPx.y)).x) / h, 0, 1); }`;

// ---- the pigment: density × amount in rgb, the amount in a (50's paint, without its marbling step)
const PIG_FS = HEAD + `
uniform sampler2D uPig, uVel, uPic; uniform vec2 uPx; uniform float uDt, uTau, uTime, uPour;
uniform vec4 uRect;                // the leaving picture's place
uniform vec4 uBlob[${NB}];         // x, y, radius (world), amount this step
uniform vec3 uBlobD[${NB}];
vec4 cubic(vec2 uv) {   // 50's: 9 taps for 16, held between the four nearest texels so that it never rings
  vec2 s = uv / uPx - 0.5, i = floor(s), f = s - i;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, t0 = (i - 0.5) * uPx, t3 = (i + 2.5) * uPx, t12 = (i + 0.5 + w2 / w12) * uPx;
  vec4 r = (texture(uPig, vec2(t0.x, t0.y)) * w0.x + texture(uPig, vec2(t12.x, t0.y)) * w12.x + texture(uPig, vec2(t3.x, t0.y)) * w3.x) * w0.y
         + (texture(uPig, vec2(t0.x, t12.y)) * w0.x + texture(uPig, vec2(t12.x, t12.y)) * w12.x + texture(uPig, vec2(t3.x, t12.y)) * w3.x) * w12.y
         + (texture(uPig, vec2(t0.x, t3.y)) * w0.x + texture(uPig, vec2(t12.x, t3.y)) * w12.x + texture(uPig, vec2(t3.x, t3.y)) * w3.x) * w3.y;
  ivec2 k = ivec2(i), m = textureSize(uPig, 0) - 1;
  vec4 a = texelFetch(uPig, clamp(k, ivec2(0), m), 0), b = texelFetch(uPig, clamp(k + ivec2(1, 0), ivec2(0), m), 0), c = texelFetch(uPig, clamp(k + ivec2(0, 1), ivec2(0), m), 0), d = texelFetch(uPig, clamp(k + 1, ivec2(0), m), 0);
  return clamp(r, min(min(a, b), min(c, d)), max(max(a, b), max(c, d)));
}
vec3 dens(vec3 rgb) { return -log(clamp(rgb, 0.012, 0.98)); }
vec3 toLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
void main() {
  vec2 P = vec2(uA, 1.0), v = texture(uVel, vUv).xy;
  v = texture(uVel, vUv - 0.5 * uDt * v / P).xy;
  vec4 c = cubic(vUv - uDt * v / P);
  float n = vnoise(toW(vUv) * 5.0 + vec2(uTime * 0.06, 3.0)) * 0.65 + vnoise(toW(vUv) * 13.0 - vec2(1.0, uTime * 0.09)) * 0.35;
  c *= exp(-uDt / uTau * (0.4 + 2.2 * n * n));
  for (int i = 0; i < ${NB}; i++) if (uBlob[i].w > 0.0) {
    float r = distance(toW(vUv), toW(uBlob[i].xy)) / uBlob[i].z, k = uBlob[i].w * exp(-r * r);
    c = mix(c, vec4(uBlobD[i], 1.0), clamp(k, 0.0, 1.0));
  }
  // the leaving picture pours its colours in, in threads, so the next one is painted from it
  if (uPour > 0.0 && inRect(vUv, uRect)) {
    vec2 pu = (vUv - uRect.xy) / uRect.zw;
    float t = fbm(pu * 9.0 + uTime * 0.2), th = pow(1.0 - abs(2.0 * t - 1.0), 4.0);
    // soft at the picture's edges, so the pigment never keeps the print's rectangle
    vec2 e = smoothstep(vec2(0.0), vec2(0.25), pu) * smoothstep(vec2(0.0), vec2(0.25), 1.0 - pu);
    vec3 col = toLin(texture(uPic, vec2(pu.x, 1.0 - pu.y)).rgb);
    c = mix(c, vec4(dens(col), 1.0), clamp(uPour * th * e.x * e.y, 0.0, 1.0));
  }
  vec2 q = smoothstep(vec2(0.0), vec2(0.02), vUv) * smoothstep(vec2(0.0), vec2(0.02), 1.0 - vUv);
  o = c * mix(1.0 - 3.0 * uDt, 1.0, q.x * q.y);
  if (o.a < 0.002) o = vec4(0.0);
}`;

// ---- the waves (50's), struck by the drops; the print holds them at zero, so a ring goes round it, never across
const WAVE_FS = HEAD + `
uniform sampler2D uW; uniform vec2 uPx; uniform float uK, uDamp, uShield; uniform vec4 uRect;
uniform vec4 uHit[${NH}];   // x, y (uv), radius (world), height added
void main() {
  vec2 c = texture(uW, vUv).xy, w = toW(vUv);
  float l = texture(uW, vUv + vec2(uPx.x, 0)).x + texture(uW, vUv - vec2(uPx.x, 0)).x + texture(uW, vUv + vec2(0, uPx.y)).x + texture(uW, vUv - vec2(0, uPx.y)).x - 4.0 * c.x;
  vec2 q = smoothstep(vec2(0.0), vec2(0.06), vUv) * smoothstep(vec2(0.0), vec2(0.06), 1.0 - vUv);
  float h = c.x + (c.x - c.y) * uDamp * mix(0.92, 1.0, q.x * q.y) + uK * l;
  for (int i = 0; i < ${NH}; i++) if (uHit[i].w != 0.0) { float r = distance(w, toW(uHit[i].xy)) / uHit[i].z; h += uHit[i].w * (1.0 - r * r) * exp(-r * r); }
  // the print absorbs the waves in a graded sponge (16 texels, a gentle pull to rest), so a ring dies at its edge and
  // no step is left in the surface: a hard clamp, applied each step, sharpened into lines the caustics showed
  if (uShield > 0.5) { vec2 d = max(max(uRect.xy - vUv, vUv - uRect.xy - uRect.zw), 0.0) / uPx; float k = sq(1.0 - smoothstep(0.0, 16.0, length(d)));
    h = mix(h, 0.0, 0.12 * k); }
  o = vec4(h * 0.9999, c.x, 0, 1);
}`;
// slope of the surface and the light it gathers on the floor (50's), with long ripples across the tray: the lamp is
// low on the left, so the glints are long and thin
const SURF_FS = HEAD + `
uniform sampler2D uW; uniform vec2 uPx; uniform float uTime, uSwell;
float ambient(vec2 p) {
  float t = uTime; vec2 s = p * vec2(0.45, 1.0);
  s += 0.10 * vec2(sin(s.y * 2.3 + t * 0.35), cos(s.x * 1.9 - t * 0.3));
  float a = sin(dot(s, vec2(2.1, 9.3)) + t * 0.9) * 0.0040 + sin(dot(s, vec2(-3.7, 14.1)) + t * 1.3) * 0.0024 + sin(dot(s, vec2(5.3, 21.9)) - t * 1.7) * 0.0012;
  return (a + (vnoise(s * vec2(4.0, 11.0) + vec2(t * 0.25, -t * 0.18)) + 0.5 * vnoise(s * vec2(7.0, 19.0) - vec2(t * 0.3, t * 0.2))) * 0.0055) * uSwell;
}
float H(vec2 uv) { return texture(uW, uv).x + ambient(toW(uv)); }
void main() {
  vec2 e = uPx, h = vec2(uA, 1.0) * e; float c = H(vUv), a = H(vUv + vec2(e.x, 0)), b = H(vUv - vec2(e.x, 0)), d = H(vUv + vec2(0, e.y)), f = H(vUv - vec2(0, e.y));
  float xx = (a + b - 2.0 * c) / (h.x * h.x), yy = (d + f - 2.0 * c) / (h.y * h.y);
  float xy = (H(vUv + e) + H(vUv - e) - H(vUv + vec2(e.x, -e.y)) - H(vUv + vec2(-e.x, e.y))) / (4.0 * h.x * h.y);
  const float D = 0.16;
  float det = (1.0 + D * xx) * (1.0 + D * yy) - D * D * xy * xy;
  o = vec4(c, (a - b) / (2.0 * h.x), (d - f) / (2.0 * h.y), min(1.0 / max(abs(det), 0.14), 7.0));
}`;
// ---- the tray, seen from straight above, in linear light
const TRAY_FS = HEAD + `
uniform sampler2D uSurf, uPig; uniform float uLight, uTime;
const vec3 LAMP = vec3(1.0, 0.706, 0.416);    // #ffb46a, linear-ish
const vec3 SAFE = vec3(0.578, 0.013, 0.013);  // #c81e1e linear
const vec3 LDIR = vec3(-0.93, 0.18, 0.32);    // the lamp: low, from the left
const vec3 SDIR = vec3(-0.45, 0.62, 0.64);    // the safelight: up and to the left
void main() {
  vec4 S = texture(uSurf, vUv);
  vec3 n = normalize(vec3(-S.y * 2.2, -S.z * 2.2, 1.0)), V = vec3(0, 0, 1);
  vec3 L = normalize(LDIR), Hh = normalize(L + V), Ls = normalize(SDIR), Hs = normalize(Ls + V);
  // the floor: black, lit only where the ripples gather the lamp
  float ca = S.w;
  float gath = smoothstep(1.15, 3.6, ca);
  vec3 c = LAMP * uLight * (0.0025 + 0.032 * gath);
  // the pigment: colour seen through the dark liquid, lit by the same gathered light
  vec4 P = texture(uPig, vUv); float cover = smoothstep(0.02, 0.55, P.a);
  vec3 hue = exp(-P.rgb / max(P.a, 1e-3));
  c += hue * cover * (0.005 + 0.12 * gath) * uLight;
  // the lamp's long glints and the safelight's dim edge on the ripples
  float sparse = smoothstep(0.62, 0.88, vnoise(toW(vUv) * vec2(1.2, 5.0) + vec2(uTime * 0.07, 0.0)));
  c += LAMP * uLight * 1.1 * pow(max(dot(n, Hh), 0.0), 1400.0) * (0.08 + 0.92 * sparse);
  c += SAFE * 0.55 * pow(max(dot(n, Hs), 0.0), 90.0) + SAFE * 0.018 * (1.0 - smoothstep(0.0, 0.9, distance(vUv, vec2(0.0, 1.0))));
  o = vec4(max(c, 0.0), 1.0);
}`;
const DOWN_FS = HEAD + `
uniform sampler2D uT; uniform vec2 uPx; uniform float uKnee;
void main() { vec3 c = 0.25 * (min(texture(uT, vUv + uPx * vec2(1, 1)).rgb, 20.0) + min(texture(uT, vUv + uPx * vec2(-1, 1)).rgb, 20.0) + min(texture(uT, vUv + uPx * vec2(1, -1)).rgb, 20.0) + min(texture(uT, vUv + uPx * vec2(-1, -1)).rgb, 20.0));
  if (uKnee > 0.0) { float m = max(c.r, max(c.g, c.b)); c *= smoothstep(uKnee, uKnee * 3.0, m); }
  o = vec4(c, 1.0); }`;
const UP_FS = HEAD + `
uniform sampler2D uT, uAdd; uniform vec2 uPx;
void main() { vec3 c = vec3(0.0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture(uT, vUv + uPx * vec2(x, y)).rgb * float((2 - abs(x)) * (2 - abs(y)));
  o = vec4(c / 16.0 * 0.7 + texture(uAdd, vUv).rgb, 1.0); }`;
// ---- the final pass: the tray encoded (50's shoulder, sRGB by hand), then the picture and its line, in sRGB
const FINAL_FS = HEAD + `
uniform sampler2D uT, uBloom, uPic, uPig, uCap; uniform float uExposure, uOpacity, uFrame, uTime;
uniform float uHas, uHold, uLock, uSwirl, uArrive, uLeave, uThreads, uCapA, uPeak; uniform vec4 uRect, uCapRect; uniform vec2 uSeed;
// the picture's and the line's reads take their gradients from here, worked out before any branch: inside a branch the
// GPU has none at the print's edge, picks a far mip level, and the edge pixels showed the picture's average colour
vec2 gX, gY;
vec3 pic(vec2 pu) { return textureGrad(uPic, vec2(pu.x, 1.0 - pu.y), gX, gY).rgb; }
vec3 enc(vec3 c) { return mix(12.92 * c, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 pu0 = (vUv - uRect.xy) / max(uRect.zw, vec2(1e-4));   // no picture yet, or no line: a zero-size rect, never a NaN
  gX = dFdx(pu0) * vec2(1.0, -1.0); gY = dFdy(pu0) * vec2(1.0, -1.0);
  vec2 cu0 = (vUv - uCapRect.xy) / max(uCapRect.zw, vec2(1e-4)), cX = dFdx(cu0) * vec2(1.0, -1.0), cY = dFdy(cu0) * vec2(1.0, -1.0);
  // the picture while it holds: the original where it lies, no displacement, one scale for the peak light, no dither
  if (uHas > 0.5 && uHold > 0.5 && inRect(vUv, uRect)) { o = vec4(pic((vUv - uRect.xy) / uRect.zw) * uPeak * uOpacity, 1.0); return; }
  vec3 c = (texture(uT, vUv).rgb + texture(uBloom, vUv).rgb * 0.14) * uExposure;
  float m = max(c.r, max(c.g, c.b)), k = m <= 0.6 ? m : 0.6 + 0.4 * (1.0 - exp(-(m - 0.6) / 0.4)); c *= k / max(m, 1e-4);
  vec2 vg = (vUv - 0.5) * vec2(1.05, 0.95); c *= 1.0 - 0.7 * smoothstep(0.32, 0.85, length(vg));
  c = enc(c);
  if (uHas > 0.5 && uHold < 0.5) {
    // arriving or leaving: the picture's own pixels carried by the currents (swirl), in threads, locking dark parts
    // first; at lock 1 and swirl 0 this is the hold's picture exactly
    vec2 pu = (vUv - uRect.xy) / uRect.zw; bool inside = inRect(vUv, uRect);
    float ang = 12.566 * fbm(pu * 1.2 + uSeed), mag = uSwirl * 0.33;
    vec2 dir = vec2(cos(ang), sin(ang)), su = pu + mag * dir + uLeave * (pu - 0.5) * 0.45;
    float t = fbm(pu * 7.0 + 3.0 * dir + uTime * 0.05), tm = pow(1.0 - abs(2.0 * t - 1.0), 6.0);
    vec2 out2 = max(max(-pu, pu - 1.0), 0.0) * uRect.zw * vec2(uA, 1.0);
    float fall = exp(-length(out2) * 9.0);
    vec3 th = vec3(0.0);
    if (all(greaterThanEqual(su, vec2(0.0))) && all(lessThanEqual(su, vec2(1.0)))) {
      vec4 P = texture(uPig, vUv); vec3 river = enc(exp(-P.rgb / max(P.a, 1e-3))) * smoothstep(0.02, 0.4, P.a);
      // the first threads are in the colours of the pigment already in the tray, and slide to the picture's own
      vec3 own = pic(su) * uPeak;
      th = mix(river * 0.8 + own * 0.25, own, uArrive) * tm * fall * 0.95 * uThreads;
    }
    float lock = 0.0;
    if (inside) { vec3 p0 = pic(pu); float lum = dot(p0, vec3(0.2126, 0.7152, 0.0722));
      lock = clamp(uLock * 1.6 - 0.4 * lum - 0.2 * vnoise(pu * 6.0 + uSeed), 0.0, 1.0);
      c = mix(c + th * (1.0 - lock), p0 * uPeak, lock); }
    else c += th;
  }
  // the guest's line under the picture, warm white, drawn from a canvas (never HTML)
  if (uCapA > 0.0 && inRect(vUv, uCapRect)) { vec2 cu = (vUv - uCapRect.xy) / uCapRect.zw; float a = textureGrad(uCap, vec2(cu.x, 1.0 - cu.y), cX, cY).a;
    c = mix(c, vec3(0.937, 0.906, 0.839) * 0.86, a * uCapA); }
  o = vec4(clamp(c * uOpacity + (h21(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0, 0.0, 1.0), 1.0);
}`;
const SRC = { vel: VEL_FS, div: DIV_FS, jac: JAC_FS, grad: GRAD_FS, pig: PIG_FS, wave: WAVE_FS, surf: SURF_FS, tray: TRAY_FS, down: DOWN_FS, up: UP_FS, final: FINAL_FS };
const VEL = [240, 135], PIG = [512, 288], WAVE = [480, 270], SURF = [960, 540], JACOBI = 12, STEP = 1 / 60;
const VIDEO_MAX_S = 10;   // the brief: a video plays once, muted, at most 10 s

export function createScene() {
  let gl = null, W = 0, H = 0, progs = null, T = null, sim = null, scale = 0.5;
  let texs = new Set(), fbos = new Set();
  const fresh = () => ({ seed: 1, frames: 0, time: 0, lastT: null, acc: 0, beats: null, warmed: false, hits: [], jets: [], view: {}, metrics: {},
    triggerLog: [], drops: 0, kickN: 0, quietN: 0, energyN: 0, eRise: 0, eHigh: false, late: null, lateN: 0, pending: 0, skip: 0, offset: 0, turns: null, lastN: null, idx: -1, prevIdx: -1,
    list: { state: 'loading', items: [], skipped: [], error: null }, waiting: 0, held: 0, played: 0 });
  let only = '';   // ?only=<id> (the host's text option, '' without it): that item alone, every turn (the box's runs of one picture's light; rehearsal)
  let gen = 0;     // which init a list load belongs to: one from before a dispose is dropped, the same context or not
  let st = fresh();
  const cache = new Map();   // item id -> { tex, w, h, kind, state, el, cap }
  let blank = null;
  const doc = globalThis.document;

  function compile(fs, name) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); gl.deleteProgram(p); throw new Error(`57 darkroom ${name} shader: ${log}`); }
      gl.attachShader(p, s); gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error(`57 darkroom ${name} link: ${log}`); }
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace(/\[0\]$/, '')] = { at: gl.getUniformLocation(p, a.name), type: a.type }; }
    return { p, u };
  }
  function target(w, h, fmt = [gl.RGBA16F, gl.RGBA]) {
    const t = gl.createTexture(); texs.add(t); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt[0], w, h, 0, fmt[1], gl.HALF_FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const f = gl.createFramebuffer(); fbos.add(f); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (ok) { gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, null);
    if (!ok) { free({ t, f }); throw new Error(`57 darkroom: framebuffer ${w}x${h} incomplete`); }
    return { t, f, w, h };
  }
  const free = x => { if (x) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); texs.delete(x.t); fbos.delete(x.f); } };
  const pair = (...a) => ({ a: target(...a), b: target(...a), swap() { [this.a, this.b] = [this.b, this.a]; } });
  function pass(name, out, vals) {
    const { p, u } = progs[name]; gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.f); gl.viewport(0, 0, out.w, out.h);
    let unit = 0;
    for (const [k, v] of Object.entries(vals)) {
      const q = u[k]; if (!q) continue;
      if (q.type === gl.SAMPLER_2D) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v.t); gl.uniform1i(q.at, unit++); }
      else if (q.type === gl.FLOAT) gl.uniform1f(q.at, v);
      else if (q.type === gl.FLOAT_VEC2) gl.uniform2fv(q.at, v);
      else if (q.type === gl.FLOAT_VEC3) gl.uniform3fv(q.at, v);
      else gl.uniform4fv(q.at, v);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const px = x => [1 / x.w, 1 / x.h];
  function cleanState() {
    for (const k of [gl.DEPTH_TEST, gl.BLEND, gl.SCISSOR_TEST, gl.CULL_FACE, gl.STENCIL_TEST]) gl.disable(k);
    gl.colorMask(true, true, true, true); gl.bindVertexArray(null);
  }

  // ---- the pictures: a texture each (sRGB values as they are: the final pass composites in sRGB, so nothing converts)
  function picTexture(source, mip) {
    const t = gl.createTexture(); texs.add(t); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    if (mip && source) gl.generateMipmap(gl.TEXTURE_2D);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, mip && source ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return { t };
  }
  function dropTex(x) { if (x && x.t) { gl.deleteTexture(x.t); texs.delete(x.t); } }
  // the line, drawn as text into a canvas: its alpha is what the final pass reads
  function captionTexture(text) {
    if (!text || !doc) return null;
    const c = doc.createElement('canvas'), g = c.getContext('2d'), px0 = 52, MAX_W = 2048;
    g.font = `italic ${px0}px Georgia, 'Times New Roman', serif`;
    const w = Math.min(MAX_W, Math.ceil(g.measureText(text).width) + 24);
    c.width = w; c.height = Math.round(px0 * 1.45);
    g.font = `italic ${px0}px Georgia, 'Times New Roman', serif`; g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.textAlign = 'center';
    // a line wider than the canvas is drawn narrower, never cut (fillText's maxWidth)
    g.fillText(text, w / 2, c.height / 2, w - 24);
    return { ...picTexture(c, false), aspect: w / c.height };
  }
  function ensure(it) {
    if (!it || cache.has(it.id)) return;
    const e = { kind: it.kind, w: it.w, h: it.h, state: 'loading', tex: null, el: null, cap: captionTexture(it.text), started: false };
    cache.set(it.id, e);
    if (!doc) { e.state = 'failed'; return; }
    if (it.kind === KIND.video) {
      const v = doc.createElement('video'); e.el = v;
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.loop = false;
      v.addEventListener('loadeddata', () => { if (!gl || cache.get(it.id) !== e) return; e.tex = picTexture(v, false); e.state = 'ready'; }, { once: true });
      v.addEventListener('error', () => { e.state = 'failed'; }, { once: true });
      v.src = it.src; v.load();
    } else {
      const img = new Image(); img.crossOrigin = 'anonymous'; img.decoding = 'async';
      img.onload = () => { if (!gl || cache.get(it.id) !== e) return; e.tex = picTexture(img, true); e.state = 'ready'; };
      img.onerror = () => { e.state = 'failed'; };
      img.src = it.src;
    }
  }
  function forget(id) {
    const e = cache.get(id); if (!e) return;
    dropTex(e.tex); if (e.cap) dropTex(e.cap);
    if (e.el) { try { e.el.pause(); e.el.removeAttribute('src'); e.el.load(); } catch { /* gone */ } }
    cache.delete(id);
  }

  function freeAll() {
    if (!gl) return;
    for (const id of [...cache.keys()]) forget(id);
    for (const t of texs) gl.deleteTexture(t);
    for (const f of fbos) gl.deleteFramebuffer(f);
    for (const p of Object.values(progs || {})) gl.deleteProgram(p.p);
    texs = new Set(); fbos = new Set(); progs = null; T = null; sim = null; blank = null;
  }
  function resize(w, h) {
    if (!gl || !(w > 0 && h > 0) || (T && W === w && H === h && T.scale === scale)) return;
    const rw = Math.max(8, Math.round(w * scale)), rh = Math.max(8, Math.round(h * scale)), made = [];
    const make = (...a) => { const x = target(...a); made.push(x); return x; };
    let next;
    try {
      next = { scale, scene: make(rw, rh), down: [], up: [] };
      for (let i = 1; i <= 4; i++) { const a = [Math.max(2, rw >> i), Math.max(2, rh >> i)]; next.down.push(make(...a)); if (i < 4) next.up.push(make(...a)); }
    } catch (e) { made.forEach(free); throw e; }
    if (T) [T.scene, ...T.down, ...T.up].forEach(free);
    T = next; W = w; H = h;
  }
  function init(g, { width, height, seed = 1, renderScale = 0.5, only: one = '' }) {
    gl = g; st = fresh(); st.seed = Math.max(1, Math.round(+seed) || 1); scale = M.clamp(+renderScale || 0.5, 0.25, 1);
    only = typeof one === 'string' ? one : '';
    const mine = ++gen;
    try {
      if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('57 darkroom: needs float render targets');
      progs = {}; for (const [k, s] of Object.entries(SRC)) progs[k] = compile(s, k);
      cleanState();
      const rg = [gl.RG16F, gl.RG];
      sim = { vel: pair(...VEL, rg), p: pair(...VEL, rg), div: target(...VEL, rg), pig: pair(...PIG), wave: pair(...WAVE, rg), surf: target(...SURF) };
      blank = picTexture(null, false);
      resize(width, height);
    } catch (e) { freeAll(); gl = null; throw e; }
    loadList(LIST_URL).then(r => {
      if (gen !== mine || !gl) return;
      // ?only=<id>: that item alone, when the list has it; else the whole list
      const one = only && r.items.filter(i => i.id === only);
      st.list = { state: 'ready', items: one && one.length ? one : r.items, skipped: r.skipped, error: null };
    }, e => { if (gen !== mine || !gl) return; st.list = { state: 'failed', items: [], skipped: [], error: String(e && e.message || e) }; });
  }
  function dispose() { gen++; freeAll(); gl = null; W = H = 0; }
  function reset() {
    const keep = { seed: st.seed, triggerLog: st.triggerLog, list: st.list }; st = { ...fresh(), ...keep };
    // a video kept in the cache starts over too: the next turn 0 rewinds it, arrives on its first frame and plays
    for (const e of cache.values()) if (e.el) { e.turn = undefined; e.started = false; e.rewound = false; try { e.el.pause(); } catch { /* gone */ } }
  }

  const U = { J: new Float32Array(NJ * 4), Hh: new Float32Array(NH * 4), Z: new Float32Array(NH * 4), B: new Float32Array(NB * 4), BD: new Float32Array(NB * 3) };
  const A = () => (W > 0 && H > 0 ? W / H : 16 / 9);
  const seedV = () => [M.rnd(st.seed, 1, 51) * 40, M.rnd(st.seed, 2, 52) * 40];
  const START_D = M.START_PIGMENT.map(h => M.density(M.hexLinear(h)));
  function flow(dt, stir, jets) {
    U.J.fill(0); jets.slice(0, NJ).forEach((j, i) => U.J.set([j.x, j.y, j.r, j.k], i * 4));
    pass('vel', sim.vel.b, { uA: A(), uVel: sim.vel.a, uDt: dt, uStir: stir, uTime: st.time, uSeed: seedV(), uJet: U.J }); sim.vel.swap();
    pass('div', sim.div, { uA: A(), uVel: sim.vel.a, uPx: px(sim.div) });
    for (let i = 0; i < JACOBI; i++) { pass('jac', sim.p.b, { uA: A(), uP: sim.p.a, uDiv: sim.div, uPx: px(sim.div) }); sim.p.swap(); }
    pass('grad', sim.vel.b, { uA: A(), uP: sim.p.a, uVel: sim.vel.a, uPx: px(sim.div) }); sim.vel.swap();
  }
  function pigment(dt, blobs, pour, rect, picTex) {
    U.B.fill(0); U.BD.fill(0); blobs.slice(0, NB).forEach((b, i) => { U.B.set([b.x, b.y, b.r, b.k], i * 4); U.BD.set(b.d, i * 3); });
    pass('pig', sim.pig.b, { uA: A(), uPig: sim.pig.a, uVel: sim.vel.a, uPic: picTex || blank, uPx: px(sim.pig.a), uDt: dt, uTau: 36, uTime: st.time, uPour: pour, uRect: rect, uBlob: U.B, uBlobD: U.BD }); sim.pig.swap();
  }
  function waves(hits, rect, shield) {
    U.Hh.fill(0); hits.slice(0, NH).forEach((h, i) => U.Hh.set([h.x, h.y, h.r, h.h], i * 4));
    // uK is (c·dt/dx)²: the wave speed is set by its Courant number, 0.6 (uK 0.36), at any size; above about 0.7 the 2-D
    // scheme blows up (it did, in the first strip)
    const COURANT = 0.6, uK = COURANT * COURANT, dt = STEP / 2;
    for (let i = 0; i < 2; i++) { pass('wave', sim.wave.b, { uA: A(), uW: sim.wave.a, uPx: px(sim.wave.a), uK, uDamp: Math.exp(-3.2 * dt), uShield: shield, uRect: rect, uHit: i ? U.Z : U.Hh }); sim.wave.swap(); }
  }
  // a tray that has been worked in already: pigment of the darkroom's own colours, stirred a while
  function warm(stir) {
    for (const x of [sim.vel.a, sim.vel.b, sim.p.a, sim.p.b, sim.pig.a, sim.pig.b, sim.wave.a, sim.wave.b]) { gl.bindFramebuffer(gl.FRAMEBUFFER, x.f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    const s = st.seed, none = [0, 0, 0, 0];
    for (let i = 0; i < 70; i++) {
      const blobs = i % 5 === 0 && i < 50 ? [{ x: M.lerp(0.08, 0.92, M.rnd(s, i, 61)), y: M.lerp(0.1, 0.9, M.rnd(s, i, 62)), r: M.lerp(0.03, 0.09, M.rnd(s, i, 63)), k: 0.8, d: START_D[Math.floor(M.rnd(s, i, 64) * START_D.length)] }] : [];
      st.time += 0.1; flow(0.1, stir * 1.5, []); pigment(0.1, blobs, 0, none, null);
    }
  }

  function press(slot, holdMs = 0, now = performance.now()) {
    st.triggerLog.push({ t: now, slot: `trigger${slot}` }); if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot === 1) { st.pending++; return true; }      // a drop beside the picture
    if (slot === 2) { st.skip++; return true; }         // skip the picture due next: the one after it comes at the next turn
    return false;
  }

  function frame({ target: tgt = null, t, beats, bpb = 4, bpm = 120, controls: ctl = {}, beatWeight, energy, kicks = [] }) {
    if (!gl) return;
    const fw = tgt ? tgt.width : gl.drawingBufferWidth || W, fh = tgt ? tgt.height : gl.drawingBufferHeight || H; resize(fw, fh); cleanState();
    const b = Number.isFinite(beats) ? beats : 0, seed = st.seed, fa = fw / fh;
    const g = M.beatGain(ctl.beatGain), w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    const C = { wild: M.wildOf(ctl.wild), drops: M.dropsOf(ctl.drops), light: M.lightOf(ctl.light), hold: M.holdBars(ctl.hold) };
    if (!st.warmed) { st.warmed = true; warm(C.wild * 0.22); }

    // which picture, and where it is in its life
    const items = st.list.items, turn = M.turnAt(st.turns, b, { bpb, hold: C.hold }), tl = turn.tl;
    st.turns = turn.keep;
    if (tl.n !== st.lastN || st.idx < 0 || st.idx >= items.length) {
      // a new turn (or the list just came): its item, with the skips asked for, never the one before
      if (st.lastN !== null && tl.n !== st.lastN) { st.prevIdx = st.idx; st.offset += st.skip; st.skip = 0; }
      const p = M.pickItem(tl.n, st.offset, items.length, st.prevIdx); st.offset = p.offset; st.idx = p.idx;
    }
    st.lastN = tl.n;
    const idx = st.idx, it = idx >= 0 ? items[idx] : null;
    // the one due next, the skips pressed so far counted, is loaded meanwhile
    const nx = M.pickItem(tl.n + 1, st.offset + st.skip, items.length, idx), nextIt = nx.idx >= 0 && nx.idx !== idx ? items[nx.idx] : null;
    ensure(it); ensure(nextIt);
    for (const id of [...cache.keys()]) if (id !== (it && it.id) && id !== (nextIt && nextIt.id)) forget(id);
    const e = it ? cache.get(it.id) : null, ready = !!(e && e.state === 'ready' && e.tex);
    const late = M.lateEntry(st.late, { n: tl.n, phase: tl.phase, ready, beats: b });
    if (late.keep.late && !(st.late && st.late.n === tl.n && st.late.late)) st.lateN++;   // turns whose picture came late
    st.late = late.keep;
    const has = late.show;
    // what the passes draw: the timeline's, or a late picture's own quick arrival (threads, then locked)
    const tv = late.lock === null ? tl : tl.phase === M.PHASE.hold
      ? { ...tl, lock: late.lock, swirl: 1 - late.lock, caption: Math.min(tl.caption, late.lock), threads: M.clamp01(late.lock / M.THREAD_IN) }
      : { ...tl, lock: Math.min(tl.lock, late.lock), swirl: 1 - Math.min(tl.lock, late.lock) };
    const rect = it ? M.printRect(it.w, it.h, fw, fh) : { x: 0.5, y: 0.5, w: 0, h: 0 }, R = [rect.x, rect.y, rect.w, rect.h];
    // the video plays clear while it holds, once, from its start, at most 10 s. Each turn it arrives on its first frame:
    // at a new turn it goes back to the start (a video kept in the cache from its last turn would show its last frame)
    if (has && e.kind === KIND.video && e.el) {
      const v = e.el, upload = () => { gl.bindTexture(gl.TEXTURE_2D, e.tex.t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, v); gl.bindTexture(gl.TEXTURE_2D, null); };
      if (e.turn !== tl.n) { e.turn = tl.n; e.started = false; e.rewound = false; if (!v.paused) v.pause(); if (v.currentTime > 0) { try { v.currentTime = 0; } catch { /* its frame stays */ } } }
      if (!e.rewound && !v.seeking && v.readyState >= 2) { e.rewound = true; upload(); }    // the first frame, for the threads
      if (tl.phase === M.PHASE.hold && !e.started) { e.started = true; try { const p = v.play(); if (p && p.catch) p.catch(() => {}); } catch { /* not playable: its first frame stays */ } }
      if ((tl.phase !== M.PHASE.hold || v.currentTime >= VIDEO_MAX_S) && !v.paused) v.pause();
      if (v.readyState >= 2 && !v.paused) { upload(); st.played = Math.max(st.played, v.currentTime); }
    }

    // the drops: one beside the picture on each kick. Below the beat's confidence they fade to the energy envelope over
    // the host's bar (the skill, section 2): a drop on each rise of the kick band, weighted 1 - w; and in silence, one
    // every few beats
    const last = st.beats; st.beats = b;
    const land = (k, strength) => { if (C.drops * strength <= 0.01) return false; const d = M.dropAt(k, seed, it ? rect : null); st.hits.push({ x: d.x, y: d.y, r: d.r, h: 0.0042 * d.h * C.drops * strength }); st.jets.push({ x: d.x, y: d.y, r: 0.05, k: 0.25 * strength, left: 0.15 }); st.drops++; return true; };
    // each hit comes once, on the frame it falls due (host/loop.js, audio.due): its age, a few ms, does not move a drop
    for (let i = 0; i < kicks.length; i++) { st.kickN++; land(st.kickN, Math.min(M.BEAT.G_MAX, g) * w); }
    if (last !== null && b > last && b - last < 1 && w < 0.98) {
      for (let k = Math.floor(last / M.QUIET_BEATS) + 1; k <= Math.floor(b / M.QUIET_BEATS); k++) { st.quietN++; land(100000 + k, 1 - w); }
    }
    const eKick = M.clamp01((energy && energy.kick) || 0);
    if (w < 0.98 && eKick > M.BEAT.ENERGY_ON && !st.eHigh) { st.eRise++; if (land(200000 + st.eRise, Math.min(M.BEAT.G_MAX, g) * (1 - w))) st.energyN++; }   // the beat knob scales these as it does the kicks; energyN counts the drops that landed
    st.eHigh = eKick > M.BEAT.ENERGY_ON || (st.eHigh && eKick > M.BEAT.ENERGY_OFF);
    while (st.pending > 0) { st.pending--; st.kickN++; land(st.kickN, 1.4); }

    // the steps of the simulation, at 60 a second whatever the frame rate
    const now = Number.isFinite(t) ? t : 0; st.acc += st.lastT === null ? STEP : M.clamp(now - st.lastT, 0, 0.1); st.lastT = now;
    let n = 0;
    while (st.acc >= STEP * 0.999 && n < 3) {
      st.time += STEP;
      const jets = st.jets.map(j => ({ x: j.x, y: j.y, r: j.r, k: j.k }));
      if (has && tl.phase === M.PHASE.leave) jets.push({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, r: Math.max(rect.w * fa, rect.h) * 0.6, k: 0.5 * C.wild });
      flow(STEP, C.wild * 0.22, jets);
      st.jets.forEach(j => { j.left -= STEP; }); st.jets = st.jets.filter(j => j.left > 0);
      pigment(STEP, [], has && tl.phase === M.PHASE.leave ? 0.016 * Math.sin(Math.PI * tl.leave) : 0, R, has ? e.tex : null);
      waves(st.hits.splice(0, NH), R, it ? 1 : 0);
      n++; st.acc -= STEP;
    }
    if (n === 3) st.acc = 0;
    if (n || !st.frames) pass('surf', sim.surf, { uA: fa, uW: sim.wave.a, uPx: px(sim.surf), uTime: st.time, uSwell: 0.6 + 0.4 * C.wild });

    pass('tray', T.scene, { uA: fa, uSurf: sim.surf, uPig: sim.pig.a, uLight: C.light, uTime: st.time });
    let src = T.scene; T.down.forEach((d, i) => { pass('down', d, { uA: fa, uT: src, uPx: px(src), uKnee: i ? 0 : 0.6 }); src = d; });
    for (let i = T.up.length - 1; i >= 0; i--) { pass('up', T.up[i], { uA: fa, uT: src, uAdd: T.down[i], uPx: px(src) }); src = T.up[i]; }
    // the line keeps its shape: on a narrow frame it is made smaller as a whole, never squashed
    const cap = has && e.cap ? e.cap : null, capW0 = cap ? 0.05 * cap.aspect / fa : 0, shrink = capW0 > 0.9 ? 0.9 / capW0 : 1, capH = 0.05 * shrink, capW = capW0 * shrink;
    const capRect = [0.5 - capW / 2, rect.y - 0.02 - capH, capW, capH];
    const hold = has && tl.phase === M.PHASE.hold && tv.lock >= 1 ? 1 : 0;
    pass('final', { f: tgt ? tgt.fbo : null, w: fw, h: fh }, { uA: fa, uT: T.scene, uBloom: src, uPic: has ? e.tex : blank, uPig: sim.pig.a, uCap: cap || blank,
      uExposure: Number.isFinite(ctl.intensity) ? ctl.intensity : 1, uOpacity: ctl.opacity ?? 1, uFrame: st.frames % 1024, uTime: st.time,
      uHas: has ? 1 : 0, uHold: hold, uLock: tv.lock, uSwirl: tv.swirl, uArrive: tv.arrive, uLeave: tv.leave, uThreads: tv.threads ?? M.threadsOf(tl), uCapA: cap ? tv.caption : 0, uPeak: M.PEAK,
      uRect: R, uCapRect: capRect, uSeed: [M.rnd(seed, tl.n, 31) * 30, M.rnd(seed, tl.n, 32) * 30] });
    for (let i = 4; i >= 0; i--) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.useProgram(null); st.frames++;
    if (hold) st.held++;
    if (!has && st.list.state === 'loading') st.waiting++;   // frames with the tray alone, the list not yet loaded
    st.view = { beats: b, phase: tl.phase, n: tl.n, item: it ? it.id : null, kind: it ? it.kind : null, rect, videoAt: e && e.el ? e.el.currentTime : null, render: [T.scene.w, T.scene.h], floatTargets: true };
    st.metrics = { w, g, hold: C.hold, wild: C.wild, drops: C.drops, light: C.light, lock: tv.lock, swirl: tv.swirl, leave: tl.leave, exact: hold === 1,
      list: st.list.state, items: items.length, skipped: st.list.skipped.length, listError: st.list.error, ready: has || st.list.state === 'failed' || (st.list.state === 'ready' && !items.length),
      kicks: st.kickN, quiet: st.quietN, drawn: st.drops, frames: st.frames, held: st.held, waiting: st.waiting, played: st.played, energyDrops: st.energyN, lateTurns: st.lateN, turn: tl.n, steps: n, beat: { g, w } };
  }

  return {
    id: '57-darkroom', title: '57 · The Darkroom',
    init, resize, frame, dispose, press, reset, release: () => true,
    setRenderScale(v) { if (Number.isFinite(v)) { scale = M.clamp(v, 0.25, 1); if (gl) resize(W, H); } return scale; },
    trigger(name) { const i = TRIGGERS.findIndex(x => x.name === name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return st.view; }, get metrics() { return st.metrics; }, get frames() { return st.frames; }, get renderScale() { return scale; }, get triggerLog() { return st.triggerLog; } },
  };
}

const RANGES = [['hold', 'hold: 4 … 8 bars'], ['wild', 'currents'], ['drops', 'drops'], ['light', 'lamp'], ['intensity', 'intensity']];
const DEFAULTS = { hold: 0 };
export const MACROS = RANGES.map(([name, label], i) => ({ slot: `macro${i + 1}`, name, label, default: DEFAULTS[name] ?? 0.5, quantise: 'none' }));
export const TRIGGERS = [['drop', 'a drop', 'Z'], ['next', 'next picture', 'X']].map(([name, label, key], i) => ({ slot: `trigger${i + 1}`, name, label, key, mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 }));
export const CONTROLS = [{ name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 }, ...RANGES.map(([name, label]) => ({ name, label, kind: 'range', default: DEFAULTS[name] ?? 0.5 })), ...TRIGGERS.map(t => ({ name: t.name, label: t.label, kind: 'action' }))];
export const intensityOf = M.intensityOf;
export const DETAIL = [{ name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 }, { name: 'renderScale', type: 'float', default: 0.5, min: 0.25, max: 1 }];
export default { ...createScene(), inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL], pin: ['seed'], outputs: [], macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 1 } };
export const HOST = {
  title: '57 · The Darkroom', hudName: '57 darkroom', surface: 'tray',
  theme: { text: '#f1e6dc', h3: '#ffb46a', label: '#c29a86', border: '#3a1410', button: '#120605', on: '#3a1410', onBorder: '#ffb46a', link: '#ff8a6a' },
  drop: [16, 0], lanes: ['kick'], knobs: { wild: 2, drops: 3, light: 4 }, macroAliases: RANGES.map(r => r[0]), detail: [['renderScale', 0.25, 1, 0.5, 'real'], ['only', '']],
  hud: (m, v) => ` · ${(v && v.item) || '…'} ${(v && v.phase) || ''} · beat ${(m && Number.isFinite(m.w) ? m.w : 1).toFixed(2)}`,
  qa: ({ S, params, state }) => ({ get darkroom() { return { ...S.metrics, ...S.view, frames: S.frames, knobs: { beat: params.beatKnob, wild: params.wildKnob, drops: params.dropsKnob, light: params.lightKnob }, controls: state.ctlNow }; } }),
};
