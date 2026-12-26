// 50 Paint Water: the maths apart from the drawing (node can run it). The pool is the plane y = 0; x is right, z is
// away from the viewer, y is up; one unit is about half the picture's height. Every time here comes from the beat.
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const clamp01 = x => clamp(x, 0, 1);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = x => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const val = (v, d = 0.5) => (Number.isFinite(v) ? clamp01(v) : d);

// the part of the pool that is simulated: x0, z0, width, depth
export const POOL = { x0: -2.7, z0: -1.4, w: 5.4, d: 3.6 };
export const BEAT = { G_MAX: 3, KICK_TAU: 0.16, GUSH: 2.2 };
export const FALL = 4.5;            // units a second, the stream and the drops
export const DROP_SHOW = 0.62;      // seconds a drop is seen falling
export const PHRASE_BARS = 4, GAP_BEATS = 3;

// a seeded random number 0..1 for (seed, i, k): no Math.random in a scene
export function rnd(seed, i, k = 0) {
  let h = (Math.imul(seed | 0, 374761393) ^ Math.imul(i | 0, 668265263) ^ Math.imul((k + 17) | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h = Math.imul(h, 2246822519); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

// the paints: five a palette, ordered so that neighbours and next-but-ones mix to a clean colour
export const PALETTES = [
  { name: 'canada', paints: ['#C4121F', '#4FD3E8', '#F2D21F', '#E8409A', '#F6EFE2'] },     // 24's reference frames, plus cream
  { name: 'reef', paints: ['#FF5A3C', '#FFE9CF', '#12B5AE', '#1F3FD0', '#FFB01F'] },
  { name: 'orchid', paints: ['#5B2BC4', '#FF4FA0', '#FFF0F4', '#2A9BFF', '#FF8A3C'] },
  { name: 'gold ink', paints: ['#17206E', '#F3E6CC', '#E0A12E', '#D8341F', '#2D86B8'] },
];
const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const hexLinear = h => [1, 3, 5].map(i => lin(parseInt(h.slice(i, i + 2), 16) / 255));
// paint is kept as optical density (−log of its reflectance): two paints then mix as pigments do (yellow and cyan
// make green), not as lights do. The floor stops one channel at 0 from winning every mix
export const density = rgb => rgb.map(c => -Math.log(clamp(c, 0.012, 0.98)));
export const DENSITIES = PALETTES.map(p => p.paints.map(h => density(hexLinear(h))));

// which paint the pour lays at a beat: one paint a bar, and its last half beat a thin ring of another
export function paintAt(beats, seed, bpb = 4) {
  const bar = Math.floor(beats / bpb), section = Math.floor(bar / 8), inBar = beats - bar * bpb;
  const base = Math.floor(rnd(seed, section, 3) * 5);
  const main = (((base + bar * 2) % 5) + 5) % 5;
  return inBar >= bpb - 0.5 ? (main + 4) % 5 : inBar >= 1.5 && inBar < 1.75 ? (main + 1) % 5 : main;
}
// the pour: one place for four bars; its first paint lands on the phrase's downbeat, and it stops 3 beats before the next.
// lo, hi: the heights between which there is paint in the air; on: paint is landing now
export function pourAt(beats, seed, { bpm = 120, bpb = 4, top = 4 } = {}) {
  const len = PHRASE_BARS * bpb, sec = 60 / bpm;
  let n = Math.floor(beats / len);
  let inP = beats - n * len;
  const endB = len - GAP_BEATS;
  const on = inP < endB;
  if (!on) { n++; inP -= len; }
  const a = rnd(seed, n, 1), b = rnd(seed, n, 2), side = n % 2 ? 1 : -1;
  const x = side * lerp(0.12, 1.0, a) + 0.10 * Math.sin(inP * 0.33 + a * 6), z = lerp(-0.45, 0.75, b) + 0.08 * Math.sin(inP * 0.47 + b * 6);
  const lo = Math.max(0, -inP * sec * FALL), hi = Math.min(top, (endB - inP) * sec * FALL);
  return { n, x, z, on, lo, hi, visible: hi > lo };
}
// the drops: on beats 2 and 4 (the snare's), each with its own place, size and paint
export function dropAt(k, seed, bpb = 4) {
  if ((((k % bpb) + bpb) % bpb) % 2 !== 1) return null;
  const big = rnd(seed, k, 14) > 0.8;
  return { k, x: lerp(-1.5, 1.5, rnd(seed, k, 11)), z: lerp(-0.7, 1.2, rnd(seed, k, 12)), r: big ? 0.26 : lerp(0.06, 0.15, rnd(seed, k, 13)), paint: Math.floor(rnd(seed, k, 15) * 5) };
}
// the exact marbling of 24, one step at a time: a source that lays `area` at s moves the paint at p outward so that no
// area is lost. This is its inverse (where the paint now at p was); null: p is inside the new paint
export function sourceInverse(p, s, area) {
  const dx = p[0] - s[0], dy = p[1] - s[1], q = 1 - area / (Math.PI * (dx * dx + dy * dy));
  if (!(q > 0)) return null;
  const k = Math.sqrt(q); return [s[0] + dx * k, s[1] + dy * k];
}
export const kickEnv = ages => Math.min(1.5, ages.reduce((s, a) => s + (a >= 0 ? Math.min(1, a / 0.02) * Math.exp(-a / BEAT.KICK_TAU) : 0), 0));

// the ranges: 0..1, the middle is the look as built
export const pourRate = v => 0.15 * 2 ** (4 * val(v) - 2);                 // area a second: 0.0375 … 0.15 … 0.6
export const fadeTau = v => 20 * 2 ** (3 * (val(v) - 0.5) * 2);            // seconds: 2.5 … 20 … 160
export const stirSpeed = v => 0.22 * val(v) * 2;                           // units a second
export const lightOf = v => 0.35 + 1.3 * val(v);
export const cameraPitch = v => { const x = val(v); return (x < 0.5 ? lerp(88, 57, x * 2) : lerp(57, 34, x * 2 - 1)) * Math.PI / 180; };
export function cameraAt(v, beats = 0, aspect = 16 / 9) {   // a picture taller than wide (a phone) steps back, so the pour stays in it
  const e = cameraPitch(v), dist = 2.75 * Math.max(1, (1.3 / aspect) ** 0.75), sway = 0.05 * Math.sin(beats * 0.049);
  const at = [0, 0, 0.12], eye = [Math.sin(sway) * Math.cos(e) * dist, Math.sin(e) * dist, at[2] - Math.cos(sway) * Math.cos(e) * dist];
  const n = a => { const l = Math.hypot(...a); return a.map(x => x / l); }, X = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const fwd = n(at.map((x, i) => x - eye[i]));
  const right = n(X([0, Math.sin(e) > 0.999 ? 0 : 1, 1e-3], fwd)), up = X(fwd, right);
  return { eye, fwd, right, up, focal: 2.15, dist };
}
// a point of the picture (0..1, y down) to the pool, or null above the horizon
export function toPool(cam, u, v, aspect) {
  const qx = (u * 2 - 1) * aspect, qy = 1 - v * 2, d = [0, 1, 2].map(i => cam.fwd[i] * cam.focal + cam.right[i] * qx + cam.up[i] * qy);
  if (d[1] > -1e-3) return null;
  const t = -cam.eye[1] / d[1]; return [cam.eye[0] + d[0] * t, cam.eye[2] + d[2] * t];
}
