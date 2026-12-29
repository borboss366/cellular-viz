// 43 · Shape Shifter Three: the shapes, the morph and the camera, apart from the drawing (node can run all of it).
//
// The shapes are 25's (trash/25-shape-shifter-2/experiments/25-shape-shifter-2.html since #703): the keyframe table, the body and handle distance fields and the anchor
// search below are copied from it unchanged, so a mug here is 25's mug. What is new is the order they come in: 25 is a
// pure function of the bar over a fixed 32-bar song; here a small sequencer picks the next shape, so the knobs (pace,
// most holes) and the buttons (next shape, hold, fly through) act at once. A morph still changes the number of holes by
// at most one, a handle at a time (pinch, cut, absorb; or grow, close, thicken), and lands on a beat.
// No GL, no three.js here; seeded, and the only time is the beat position and t.
// The camera's clock, its turn by the beats passed, its orbit, the vector helpers and TURN_MAX are the camera kit's
// (experiments/host/camera-kit.js, #622 stage 3), moved with their arithmetic unchanged: 43's camera record
// (tools/camera-record-43.mjs) is the same to the bit. 43's own slerp (turn, below) stays: its thresholds are 1e-3, the
// kit's 1e-4.
import { clamp01, lerp, sub3, add3, mul3, dot3, cross3, norm3, lerp3, cameraClock, turnByBeats, orbitEye, Y_UP, TURN_MAX } from './host/camera-kit.js';

export const THICK = 0.12, SPR = 0.09;

// ---------- keyframes (25's) ----------
const ease = u => u * u * (3 - 2 * u);
const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const len3 = a => Math.hypot(a[0], a[1], a[2]);
function hash(n) { let x = Math.imul(n | 0, 0x9E3779B1) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x85EBCA77) >>> 0; x ^= x >>> 13; return (x >>> 0) / 4294967296; }
const smin = (a, b, k) => { const h = clamp01(0.5 + 0.5 * (b - a) / k); return b + (a - b) * h - k * h * (1 - h); };
const smax = (a, b, k) => -smin(-a, -b, k);
const capA = (A, th, d) => A + (Math.min(A, 0.4 * th) - A) * (1 - sstep(th + 0.03, th + 0.15, d));
function segDist(px, py, pz, ax, ay, az, bx, by, bz) {
  const pax = px - ax, pay = py - ay, paz = pz - az, bax = bx - ax, bay = by - ay, baz = bz - az;
  const bb = bax * bax + bay * bay + baz * baz, h = bb > 1e-12 ? clamp01((pax * bax + pay * bay + paz * baz) / bb) : 0;
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h);
}

const noise1 = x => 0.5 * Math.sin(x) + 0.3 * Math.sin(2.3 * x + 1.3) + 0.2 * Math.sin(4.7 * x + 2.1);
const BODY_KEYS = ['ra', 'rb', 'h', 'taper', 'dimple', 'cav', 'spout', 'knob', 'box', 'spike', 'capR', 'capY', 'barL', 'barR'];
const BODY0 = { ra: 0, rb: 0.5, h: 0, taper: 0, dimple: 0, cav: 0, spout: 0, knob: 0, box: 0, spike: 0, capR: 0, capY: 0, barL: 0, barR: 0.05 };
const body = o => ({ ...BODY0, ...o });
const ring = (d, n, R, r, pen) => ({ d, n, R, r, pen, Rk: 0 });
const knot = (R, Rk, r, pen) => ({ d: [0, 1, 0], n: [0, 0, 1], R, r, pen, Rk });
const X = [1, 0, 0], NX = [-1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
// Rule learned from QA (#57 check 2026-10-26-1316): within a genus, rings keep their axis (all n = z
// for rings next to other rings or a cavity), so a morph only slides and resizes them; a ring that
// turns while morphing can cross another ring, or dip into a cup through its rim, and add a hole.
const B = {
  sphere: body({ rb: 0.5 }), ball: body({ rb: 0.42 }), bead: body({ rb: 0.16 }),
  egg: body({ rb: 0.4, h: 0.16, taper: -0.3 }),
  bell: body({ ra: 0.26, rb: 0.1, h: 0.28, taper: -0.6, knob: 0.7 }),
  mushroom: body({ ra: 0.07, rb: 0.07, h: 0.22, capR: 0.48, capY: 0.24 }),
  bottle: body({ ra: 0.17, rb: 0.09, h: 0.48, taper: -0.62, cav: 0.9 }),
  cube: body({ ra: 0.3, rb: 0.1, h: 0.3, box: 1 }),
  spiky: body({ rb: 0.48, spike: 0.06 }),
  teapot: body({ ra: 0.05, rb: 0.47, h: 0.06, taper: 0.12, spout: 1, knob: 1 }),
  vase: body({ ra: 0.16, rb: 0.12, h: 0.46, taper: -0.55, cav: 0.85 }),
  bowl: body({ ra: 0.42, rb: 0.08, h: 0.2, taper: 0.5, cav: 0.97 }),
  apple: body({ rb: 0.5, dimple: 1 }),
  mug: body({ ra: 0.4, rb: 0.06, h: 0.38, cav: 0.95 }),
  small: body({ rb: 0.1 }),
  key: body({ rb: 0.07, barL: 0.22, barR: 0.05 }),
  bag: body({ ra: 0.3, rb: 0.08, h: 0.24, box: 1 }),
  stick: body({ ra: 0, rb: 0.05, h: 0.35 }),
  urn: body({ ra: 0.12, rb: 0.36, h: 0.12, taper: -0.15 }),
  core: body({ rb: 0.2 }),
  bridge: body({ rb: 0.06, barL: 0.16, barR: 0.045 }),
  cup: body({ ra: 0.36, rb: 0.07, h: 0.26, taper: 0.35 }),
  jar: body({ ra: 0.16, rb: 0.12, h: 0.46, taper: -0.55 }),
  knotCore: body({ rb: 0.26 }),
  core3: body({ rb: 0.34 }),
  ball3: body({ rb: 0.3 }),
};
const dir = (deg, plane) => { const a = deg * Math.PI / 180; return plane === 'xz' ? [Math.cos(a), 0, Math.sin(a)] : [Math.cos(a), Math.sin(a), 0]; };
// [name, genus, variant, body, slots]; the first of each (genus, variant) list is its gate: the shape
// that is on screen at every phrase downbeat, where the handles are cut or attached.
const KEYS = [
  ['sphere', 0, 0, B.sphere], ['egg', 0, 0, B.egg], ['bell', 0, 0, B.bell],
  ['mushroom', 0, 0, B.mushroom, [ring([1, -0.9, 0], Z, 0.2, 0.07, 0.08)]],
  ['bottle', 0, 0, B.bottle], ['rounded cube', 0, 0, B.cube], ['spiky blob', 0, 0, B.spiky], ['teapot', 0, 0, B.teapot],
  ['vase', 0, 0, B.vase], ['bowl', 0, 0, B.bowl], ['apple', 0, 0, B.apple],
  ['mug', 1, 0, B.mug, [ring(X, Z, 0.27, 0.085, 0.04)]],
  ['kettle', 1, 0, B.teapot, [ring([1, 0.15, 0], Z, 0.3, 0.09, 0.12), ring([0, 0, -1], NX, 0.25, 0.08, 0.1)]],
  ['bagel', 1, 0, B.small, [ring(X, Z, 0.42, 0.24, 0.1)]],
  ['key ring', 1, 0, B.key, [ring(X, Z, 0.36, 0.05, 0.05)]],
  ['handbag', 1, 0, B.bag, [ring(Y, Z, 0.3, 0.045, 0.06)]],
  ['racket', 1, 0, B.stick, [ring(Y, Z, 0.42, 0.06, 0.06), ring([-1, -0.8, 0], Z, 0.2, 0.07, 0.05)]],
  ['urn', 2, 0, B.urn, [ring(X, Z, 0.25, 0.08, 0.12), ring(NX, Z, 0.25, 0.08, 0.12)]],
  ['double torus', 2, 0, B.core, [ring(X, Z, 0.42, 0.15, 0.2), ring(NX, Z, 0.42, 0.15, 0.2), ring(Z, X, 0.22, 0.07, 0.08)]],
  ['glasses', 2, 0, B.bridge, [ring(X, Z, 0.3, 0.04, 0.04), ring(NX, Z, 0.3, 0.04, 0.04), ring(Y, Z, 0.08, 0.035, 0.03)]],
  ['amphora', 2, 0, B.jar, [ring([1, 0.35, 0], Z, 0.24, 0.06, 0.1), ring([-1, 0.35, 0], Z, 0.24, 0.06, 0.1)]],
  ['trophy', 2, 0, B.cup, [ring([1, 0.2, 0], Z, 0.3, 0.06, 0.12), ring([-1, 0.2, 0], Z, 0.3, 0.06, 0.12)]],
  ['urn with lid loop', 3, 0, B.urn, [ring(X, Z, 0.25, 0.08, 0.12), ring(NX, Z, 0.25, 0.08, 0.12), ring(Y, Z, 0.22, 0.07, 0.08)]],
  ['pretzel', 3, 0, B.knotCore, [ring(dir(-30), Z, 0.3, 0.07, 0.06), ring(dir(210), Z, 0.3, 0.07, 0.06), ring(Y, Z, 0.3, 0.07, 0.06)]],
  ['triple torus', 3, 0, B.core3, [ring(dir(-30), Z, 0.28, 0.11, 0.08), ring(dir(210), Z, 0.28, 0.11, 0.08), ring(Y, Z, 0.28, 0.11, 0.08)]],
  ['ball', 0, 1, B.ball], ['egg ', 0, 1, B.egg], ['teapot ', 0, 1, B.teapot],
  ['trefoil', 1, 1, B.bead, [knot(0.4, 0.17, 0.095, 0.05)]],
  ['trefoil on an egg', 1, 1, B.egg, [knot(0.34, 0.14, 0.068, 0.05)]],
  ['big trefoil', 1, 1, B.bead, [knot(0.5, 0.2, 0.11, 0.05)]],
  ['trefoil + ring', 2, 1, B.ball3, [knot(0.36, 0.15, 0.08, 0.05), ring([1, -0.7, 0], Z, 0.24, 0.07, 0.08)]],
  ['trefoil + ring on an egg', 2, 1, B.egg, [knot(0.32, 0.13, 0.065, 0.05), ring([1, -0.5, 0], Z, 0.22, 0.065, 0.08)]],
  ['trefoil + two rings', 3, 1, B.ball3, [knot(0.36, 0.15, 0.08, 0.05), ring([1, -0.7, 0], Z, 0.24, 0.07, 0.08), ring([-1, -0.7, 0], Z, 0.24, 0.07, 0.08)]],
  ['trefoil + two rings on an egg', 3, 1, B.egg, [knot(0.32, 0.13, 0.065, 0.05), ring([1, -0.5, 0], Z, 0.22, 0.065, 0.08), ring([-1, -0.5, 0], Z, 0.22, 0.065, 0.08)]],
];
// ---------- the body, genus 0 (25's) ----------
const liftOf = P => { const L0 = 2.5 * (P.h + P.rb) + 0.3; return L0 + (THICK + 0.03 - L0) * P.cav; };
function bodyF(P, x, y, z) {
  const sc = 1 + P.taper * Math.max(-1, Math.min(1, y));
  const dx = Math.hypot(x / sc, z / sc) - P.ra, dy = Math.abs(y) - P.h;
  let b = (Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - P.rb) * Math.min(1, sc);
  if (P.box > 0.001) {
    const qx = Math.abs(x) - P.ra, qy = Math.abs(y) - P.h, qz = Math.abs(z) - P.ra;
    const bx = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - P.rb;
    b = b + (bx - b) * P.box;
  }
  if (P.dimple > 0.001) { const dd = Math.hypot(x, y - (P.h + P.rb + 0.1), z) - 0.2; b = b + (smax(b, -dd, 0.08) - b) * P.dimple; }
  if (P.capR > 0.001) {
    const rx = P.capR, ry = P.capR * 0.45, yy = y - P.capY;
    const k0 = Math.hypot(x / rx, yy / ry, z / rx), k1 = Math.hypot(x / (rx * rx), yy / (ry * ry), z / (rx * rx));
    b = smin(b, k0 * (k0 - 1) / Math.max(k1, 1e-6), 0.06);
  }
  if (P.barL > 0.001) b = smin(b, segDist(x, y, z, -P.barL, 0, 0, P.barL, 0, 0) - P.barR, 0.04);
  if (P.spike > 0.0001) b -= P.spike * Math.sin(6 * x) * Math.sin(6 * y + 1) * Math.sin(6 * z + 2);
  return b;
}
function bodyParts(P, x, y, z) {   // body + spout + knob (before the cavity), with what the bump caps need
  let b = bodyF(P, x, y, z);
  const R0 = P.ra + P.rb, spR = SPR * clamp01(R0 / 0.3);
  const spD = segDist(x, y, z, -R0 * 0.4, 0, 0, -R0 * 0.4 + (-R0 - 0.30 + R0 * 0.4) * P.spout, 0.32 * P.spout, 0);
  b = smin(b, spD - spR, 0.06);
  const kR = 0.07 * (0.3 + 0.7 * P.knob), knD = Math.hypot(x, y - (P.h + P.rb + 0.04) * P.knob, z);
  b = smin(b, knD - kR, 0.04);
  return { b, spD, spR, knD, kR };
}
function bodyFull(P, x, y, z) {   // the whole genus-0 body, cavity included (anchors sit on this)
  let b = bodyParts(P, x, y, z).b;
  if (P.cav > 0.001) b = smax(b, -(bodyF(P, x, y - P.lift, z) + THICK), 0.03);
  return b;
}
function anchorOn(P, d) {   // the outermost surface point of the body along d (sphere tracing inward)
  let s = 2.4;
  for (let i = 0; i < 80; i++) { const f = bodyFull(P, d[0] * s, d[1] * s, d[2] * s); if (f < 0.0005) break; s -= Math.max(0.0005, 0.8 * f); if (s <= 0) { s = 0; break; } }
  return mul3(d, s);
}

// ---------- handles (25's) ----------
function handleJS(s, x, y, z) {
  if (s.a <= 0.001) return { d: 1e3, tubeD: 1e3, rl: 0 };
  const qx = x - s.c[0], qy = y - s.c[1], qz = z - s.c[2];
  const a1 = qx * s.u[0] + qy * s.u[1] + qz * s.u[2], a2 = qx * s.v[0] + qy * s.v[1] + qz * s.v[2], a3 = qx * s.n[0] + qy * s.n[1] + qz * s.n[2];
  const al = Math.atan2(a2, a1), pin = 1 - s.p * Math.exp(-(al * al) / 0.16), rho = Math.hypot(a1, a2);
  let d, tubeD, rl, cutter;
  if (s.Rk === 0) {
    rl = s.r * s.a * pin; tubeD = Math.hypot(rho - s.R, a3); d = tubeD - rl;
    cutter = Math.max(Math.abs(a2) - s.w, -a1);
  } else {   // (2,3) torus knot: at azimuth al its two strands sit at tube angles b0 and b0 + 3π
    const r0 = s.r * s.a * pin, r1 = s.r * s.a, b0 = 1.5 * (al - Math.PI), cb = Math.cos(b0), sb = Math.sin(b0);
    const t0 = Math.hypot(rho - (s.R + s.Rk * cb), a3 - s.Rk * sb), t1 = Math.hypot(rho - (s.R - s.Rk * cb), a3 + s.Rk * sb);
    if (t0 - r0 < t1 - r1) { tubeD = t0; rl = r0; d = 0.8 * (t0 - r0); } else { tubeD = t1; rl = r1; d = 0.8 * (t1 - r1); }
    cutter = Math.max(Math.abs(a2) - s.w, -a1, -a3);
  }
  if (s.w > 0) d = smax(d, -cutter, Math.min(0.03, s.w));
  return { d, tubeD, rl };
}

export const SHAPES = KEYS.filter(k => !(k[1] === 0 && k[2] === 1)).map(([name, genus, variant, b, slots]) => ({ name, genus, variant, body: b, slots: slots || [] }));

// ---------- the knobs, in the scene's own units ----------
// pace 0..1 -> beats from one shape to the next: 32, 16, 8 (the middle), 4, 2 (every step lands on a beat)
export const PACE = [32, 16, 8, 4, 2];
export const paceOf = k => PACE[Math.round(clamp01(k) * 4)];
export const holesOf = k => Math.round(clamp01(k) * 3);
export const reliefOf = k => 2 * clamp01(k);                       // 0 smooth, 1 (the middle), 2 deep
export const grainOf = k => 0.55 * 2 ** (2.4 * clamp01(k));        // texture tiles per unit: 0.55 big, 1.26, 2.9 fine
export const shineOf = k => 1.6 - 1.2 * clamp01(k);                // times the roughness: 1.6 matt, 1, 0.4 polished
export const orbitOf = k => 0.15 + 1.7 * clamp01(k) ** 1.5;        // times one turn in 8 bars
export const diveGapOf = k => (k < 0.12 ? Infinity : lerp(72, 20, clamp01(k)));   // beats between fly-throughs of its own
export const DIVE_BEATS = 12;
export const HOLE_ROOM = 0.25;                                     // the room a hole must leave round the camera to be dived through (was 0.15: a tight hole's wall swept past the lens, #574's rise gate)
export const SKIN_BEATS = 4;                                       // beats a texture takes to dissolve into the next (was 2: its seam and new albedo swept a window faster than the box's rise gate, #574)
export const MORPH_MAX = 6;                                        // beats: a slow pace holds the shape, it does not crawl
// TURN_MAX (rad/s, 90 deg/s): the fastest the camera's look turns (#574's rise gate). The clock jumps when a frame's beats
// go back, or on faster than JUMP_RATE beats a second (450 bpm) and JUMP_MIN beats; the camera's clock follows the
// tempo over TEMPO_EASE seconds. All four are the camera kit's now (its TURN_MAX, CLOCK_JUMP_MIN, CLOCK_JUMP_RATE,
// TEMPO_EASE, the same numbers), passed on under 43's names
export { TURN_MAX, CLOCK_JUMP_MIN as JUMP_MIN, CLOCK_JUMP_RATE as JUMP_RATE, TEMPO_EASE } from './host/camera-kit.js';

// palettes, sRGB hex: a (light body), b (second), c (accent, the metal and the glow), room, rim, fill
export const PALETTES = [
  { name: 'porcelain', a: '#efe4d2', b: '#1d4e6b', c: '#f0a63a', room: '#12222e', rim: '#5fb8ff', fill: '#ff9a4a' },
  { name: 'coral', a: '#ff8f6b', b: '#5a1846', c: '#ffc14d', room: '#2a1024', rim: '#ff5d8f', fill: '#ffb36b' },
  { name: 'jade', a: '#9fe0c0', b: '#0f4a46', c: '#ff7a4a', room: '#08241f', rim: '#5affc8', fill: '#ffa06a' },
  { name: 'violet', a: '#c9b2ff', b: '#2a1a78', c: '#ff4fa8', room: '#170f34', rim: '#8a6bff', fill: '#ff6bc0' },
];
const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hexLin = h => [1, 3, 5].map(i => lin(parseInt(h.slice(i, i + 2), 16) / 255));
const PAL_LIN = PALETTES.map(p => Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'name').map(([k, v]) => [k, hexLin(v)])));
export function paletteAt(k) {   // the knob walks through the four, each held a little round its place
  const x = clamp01(k) * (PALETTES.length - 1), i = Math.min(PALETTES.length - 2, Math.floor(x)), u = sstep(0.2, 0.8, x - i);
  const out = { name: PALETTES[Math.round(i + u)].name };
  for (const key of Object.keys(PAL_LIN[0])) out[key] = lerp3(PAL_LIN[i][key], PAL_LIN[i + 1][key], u);
  return out;
}
export const SKINS = ['kintsugi', 'knit', 'marble', 'lava', 'hammered', 'scales'];

// ---------- one shape between two keyframes ----------
// q: the morph's progress 0..1 (linear). A handle both shapes have slides and resizes; one that only the next has grows
// from two stubs (g: its size, so it swells out of the body), closes at 0.8 and thickens; one that only the last had runs the same film backwards
export function handleEvent(has0, has1, q) {
  if (has0 && has1) return { a: 1, p: 0, w: 0, g: 1, closed: true };
  if (!has0 && !has1) return { a: 0, p: 0, w: 0, g: 0, closed: false };
  const x = clamp01(has1 ? q : 1 - q);
  return { a: ease(clamp01(x / 0.12)), g: 0.12 + 0.88 * ease(clamp01(x / 0.6)), w: 0.12 * (1 - ease(clamp01((x - 0.5) / 0.3))),
    p: x < 0.8 ? ease(clamp01((x - 0.45) / 0.3)) : 1 - Math.sqrt(clamp01((x - 0.8) / 0.2)), closed: x >= 0.8 };
}
export const unit = (seed, k) => hash(seed * 7919 + k * 104729);
const NONE = ring(X, Z, 0.2, 0.05, 0.05);
export function shapeAt(K0, K1, q, sq = 0) {
  const u = ease(clamp01(q)), P = {};
  for (const k of BODY_KEYS) P[k] = lerp(K0.body[k], K1.body[k], u);
  P.lift = liftOf(P);
  const slots = [0, 1, 2].map(j => {
    const h0 = j < K0.genus, h1 = j < K1.genus, A = h0 ? K0.slots[j] : h1 ? K1.slots[j] : NONE, Bq = h1 ? K1.slots[j] : A, e = handleEvent(h0, h1, q);
    const d = norm3(lerp3(norm3(A.d), norm3(Bq.d), u));
    let n = lerp3(norm3(A.n), norm3(Bq.n), u); n = norm3(sub3(n, mul3(d, dot3(n, d))));
    const R = lerp(A.R, Bq.R, u) * e.g, r = lerp(A.r, Bq.r, u) * e.g, pen = lerp(A.pen, Bq.pen, u), Rk = lerp(A.Rk, Bq.Rk, u) * e.g;
    e.w *= e.g;
    const c = e.a > 0 ? add3(anchorOn(P, d), mul3(d, R + Rk - pen)) : [0, 0, 0];
    return { slot: j, c, u: d, v: cross3(n, d), n, R, r, Rk, ...e };
  });
  let c = [0, 0, 0], ws = 1;
  for (const s of slots) if (s.a > 0.001) { const k = 0.6 * s.a; c = add3(c, mul3(s.c, k)); ws += k; }
  const center = mul3(c, 1 / ws);
  // the box round it all, for the camera: its middle, and how far back it must be to fit
  const t = 1 + Math.abs(P.taper) * Math.min(1, P.h + P.rb), side = Math.max((P.ra + P.rb) * t, P.capR, P.barL + P.barR), lo = [-side, -(P.h + P.rb), -side], hi = [side, Math.max(P.h + P.rb + 0.12 * P.knob, P.capR > 0.01 ? P.capY + 0.45 * P.capR : -9), side];
  lo[0] = Math.min(lo[0], -(P.ra + P.rb) - 0.38 * P.spout);
  for (const s of slots) if (s.a > 0.001) for (let i = 0; i < 3; i++) { const e = (s.R + s.Rk + s.r) * Math.sqrt(Math.max(0, 1 - s.n[i] ** 2)) + (s.Rk + s.r) * Math.abs(s.n[i]); lo[i] = lerp(lo[i], Math.min(lo[i], s.c[i] - e), s.a); hi[i] = lerp(hi[i], Math.max(hi[i], s.c[i] + e), s.a); }
  const mid = [0, 1, 2].map(i => (lo[i] + hi[i]) / 2), reach = Math.max((hi[1] - lo[1]) * 0.56, Math.max(hi[0] - lo[0], hi[2] - lo[2]) * 0.4) + 0.06;
  const sqInv = [Math.sqrt(1 + sq), 1 / (1 + sq), Math.sqrt(1 + sq)];
  return { P, slots, center, mid, reach, sqInv, sqMin: 1 / Math.max(...sqInv), genus: slots.filter(s => s.closed).length };
}
// the whole distance field without the kick's ripples (the GLSL in 43-shape-shifter-three.mjs is the same, with them)
export function sdf(st, x0, y0, z0) {
  const c = st.center, S = st.sqInv, P = st.P;
  const x = c[0] + (x0 - c[0]) * S[0], y = c[1] + (y0 - c[1]) * S[1], z = c[2] + (z0 - c[2]) * S[2];
  let h = 1e3; for (const s of st.slots) h = Math.min(h, handleJS(s, x, y, z).d);
  let b = smin(bodyParts(P, x, y, z).b, h, 0.04);
  if (P.cav > 0.001) b = smax(b, -(bodyF(P, x, y - P.lift, z) + THICK), 0.03);
  return b * st.sqMin;
}
// the shader's uniforms for a shape: body (15 floats), five vec4s a handle
export function packShape(st, body, H) {
  BODY_KEYS.forEach((k, i) => { body[i] = st.P[k]; }); body[14] = st.P.lift;
  st.slots.forEach((s, i) => { const o = 20 * i;
    H.set([...s.c, s.R, ...s.u, s.r, ...s.v, s.a, ...s.n, s.p, s.w, s.Rk, 0, 0], o); });
}

// ---------- the droplets: they swell on the underside, neck off on a beat and fall (the user, 25 Dec) ----------
export const DROPS_MAX = 160;
// drops a beat: 0 none, 0.2 0.3, 0.5 2 (the normal look), 0.75 7.9, 1 20 (a heavy drip)
export const dropRateOf = k => (k < 0.02 ? 0 : k <= 0.5 ? 8 * k * k : 2 + 18 * ((Math.min(k, 1) - 0.5) / 0.5) ** 1.6);
// how heavy the drip is above the middle: 0 up to 0.5, 1 at the top. It makes drops swell faster, some of them larger,
// lets ripe ones go on the eighths as well as the beat, and makes a place drip again after a drop leaves it
export const dropHeavyOf = k => clamp01((k - 0.5) / 0.5);
export const DROP_GROW = 1.5, DROP_NECK = 0.14, DROP_G = 3.2, DROP_FALL = 1.3, DROP_END = 0.22;   // beats; s; units/s²; units; s
export const DROPS_SLOT = 6;   // the most drops born on one eighth of a beat
const gradAt = (S, p, e = 0.004) => norm3([0, 1, 2].map(i => { const a = p.slice(), b = p.slice(); a[i] += e; b[i] -= e; return sdf(S, ...a) - sdf(S, ...b); }));
// a place on an underside: a ray from below and aside, at a point anywhere in the shape's box
export function dropSite(S, u1, u2, u3, u4) {
  const th = 2 * Math.PI * u1, y = -0.3 - 0.7 * u2, r = Math.sqrt(1 - y * y), d = [Math.cos(th) * r, y, Math.sin(th) * r];
  const aim = add3(S.mid, [(u3 - 0.5) * 1.4 * S.reach, (u4 - 0.3) * 1.2 * S.reach, (u3 * 7 % 1 - 0.5) * 1.4 * S.reach]);
  let p = add3(aim, mul3(d, 2.5)), hit = false;
  for (let i = 0; i < 48; i++) { const f = sdf(S, ...p); if (f < 0.002) { hit = true; break; } p = add3(p, mul3(d, -f * 0.9)); if (len3(sub3(p, S.mid)) > 3) break; }
  if (!hit) return null;
  const n = gradAt(S, p); if (n[1] > -0.25) return null;
  return { p, n };
}
const texOf = (S, p) => [0, 1, 2].map(i => S.center[i] + (p[i] - S.center[i]) * S.sqInv[i]);
// which texture is on the skin at p (the shader's skinAt, in JS), frozen when a drop lets go
export function skinIdAt(skin, p) {
  const [a, b, k] = skin; if (a === b || k >= 1) return b;
  const edge = p[1] * 0.55 + 0.10 * Math.sin(p[0] * 7 + p[2] * 5) + 0.07 * Math.sin(p[2] * 11 - p[0] * 6), front = lerp(-1.05, 1.05, k);
  return front - edge > 0 ? b : a;
}
export function createDrips() {
  let st;
  function reset(seed = 1) { st = { seed, list: [], n: 0, slot: null, kn: 0 }; }
  reset();
  const rnd = k => hash(st.seed * 6151 + k * 92821);
  const hang = (S, cb, p, n, r, u) => ({ id: st.n++, g: 0, gAt: cb, r, p, n, tex: texOf(S, p), tRel: null, why: null, skin: -1, c: null, hitT: null, u });
  // one frame. b the beats, cb the camera's smooth clock, t seconds; kicks: a kick in this frame (lets ripe ones go).
  // Everything is decided on the eighths of the beat the frame crossed, so 60 and 120 Hz make the same drops.
  function step({ S, b, prevB, cb, t, bps, jump, seek, knob, kicks, skin }) {
    if (seek) { st.list = []; st.slot = null; }   // a seek (a new track, a restart) clears them; a phase fix does not
    const rate = dropRateOf(knob), h = dropHeavyOf(knob), slot = Math.floor(b * 8);
    if (st.slot === null || jump) st.slot = slot;
    const slots = [];
    for (let j = Math.max(st.slot + 1, slot - 7); j <= slot; j++) slots.push(j);
    // e drops on average: its whole part, and one more when the coin is under the rest; keyOf(i, born) gives the seeds
    // of a try (k the place, kr the size)
    const spawn = (e, coin, keyOf) => {
      const want = Math.min(DROPS_SLOT, Math.floor(e) + (coin < e % 1 ? 1 : 0));
      for (let i = 0, born = 0; born < want && i < 3 * want && st.list.length < DROPS_MAX; i++) {
        const [k, kr] = keyOf(i, born), site = dropSite(S, rnd(k + 11), rnd(k + 29), rnd(k + 47), rnd(k + 83)); if (!site) continue;
        const big = rnd(kr + 131) < 0.3 * h ? 1.5 + 0.6 * rnd(kr + 137) : 1;
        st.list.push(hang(S, cb, site.p, site.n, (0.04 + 0.035 * rnd(kr + 71)) * big, rnd(kr + 151))); born++;
      }
    };
    const KICK = 0.06;   // extra drops a kick, as a share of the drops a beat
    // births: so many a slot on average (more on the beat's half, more after a kick), the count seeded by the slot;
    // the first drop of a slot keeps the seeds of the first build, so the middle of the knob looks as it did
    for (const j of slots) spawn(rate / 8 * (j % 2 === 0 ? 1.3 : 0.7) + (j === slot ? rate * KICK * kicks : 0), rnd(j),
      (i, born) => { const k = born ? (j * 37 + i) * 5 + 700001 : j * 5 + i; return [k, born ? k : j]; });
    // a kick on a frame that crossed no eighth (an energy kick off the grid) still gets its extra births; never on a
    // seek, which has just cleared them
    if (kicks && !slots.length && !seek) { st.kn++; const kn = st.kn; spawn(rate * KICK * kicks, rnd(kn * 3 + 900001), i => { const k = (kn * 7 + i) * 5 + 1300001; return [k, k]; }); }
    const beatNow = !jump && prevB !== null && Math.floor(b) > Math.floor(prevB);
    const grow = DROP_GROW * (1 - 0.5 * h), out = [], again = [];
    for (const d of st.list) {
      // it swells only while it hangs, at the knob's present speed (a knob turn changes the speed, never the size it
      // has); once it lets go its size is frozen, so an early one falls small and never swells in mid-air
      if (d.tRel === null) { d.g = clamp01(d.g + Math.max(0, cb - d.gAt) / grow); d.gAt = cb; }
      const g = d.g;
      if (d.tRel === null) {   // hanging: it follows the skin as the shape moves
        for (let k = 0; k < 2; k++) { const f = sdf(S, ...d.p); d.n = gradAt(S, d.p); d.p = sub3(d.p, mul3(d.n, f)); }
        d.tex = texOf(S, d.p);
        const off = Math.abs(sdf(S, ...d.p)) > 0.03 || d.n[1] > -0.1;   // the skin moved out from under it: it lets go
        // ripe: it lets go on a beat or a kick, and in a heavy drip on an eighth too; the time is put back on that eighth
        const eighth = jump || h <= 0 ? undefined : slots.find(j => j % 8 !== 0 && hash(d.id * 7 + j * 13) < 0.5 * h);
        if (off || (g >= 1 && (beatNow || kicks || eighth !== undefined))) {
          d.why = off ? 'off' : beatNow ? 'beat' : kicks ? 'kick' : 'eighth';
          d.tRel = off ? t : beatNow ? t - (b - Math.floor(b)) / Math.max(bps, 0.5) : kicks ? t : t - (b - eighth / 8) / Math.max(bps, 0.5);
          d.skin = skinIdAt(skin, d.tex);
          // in a heavy drip the place drips again
          if (!off && d.u < 0.75 * h) again.push(hang(S, cb, d.p.slice(), d.n.slice(), d.r, hash(d.id * 3 + 17)));
        }
      }
      const r = d.r * (0.15 + 0.85 * ease(g)), hd = norm3(add3(mul3(d.n, 0.45), [0, -1, 0]));
      const c0 = add3(d.p, mul3(hd, r * (0.35 + 0.5 * g)));
      let c = c0, neck = 1, stretch = 1 + 0.22 * g, fade = 1;
      if (d.tRel !== null) {
        if (!d.c) d.c = c0;
        const tau = Math.max(0, t - d.tRel), fall = 0.5 * DROP_G * tau * tau, v = DROP_G * tau;
        c = [d.c[0], d.c[1] - fall, d.c[2]];
        neck = 1 - clamp01(tau / DROP_NECK);
        stretch = 1 + 0.22 * g + Math.min(0.45, 0.06 * v) + 0.18 * Math.exp(-tau * 7) * Math.sin(tau * 38);
        // it lands on the shape below and is taken back into it, or it falls out of the light
        if (d.hitT === null && tau > DROP_NECK && sdf(S, ...c) < d.r * 0.4) d.hitT = t;
        const tEnd = Math.sqrt(2 * DROP_FALL / DROP_G);
        fade = d.hitT !== null ? 1 - clamp01((t - d.hitT) / 0.1) : 1 - clamp01((tau - tEnd) / DROP_END); if (fade <= 0) { d.dead = true; continue; }
      }
      out.push({ id: d.id, why: d.why, c, r, a: d.p, neck, tex: d.tex, skin: d.tRel === null ? -1 : d.skin, stretch, fade, pinch: d.tRel === null ? 0.45 : 0.45 * neck });
    }
    st.list = st.list.filter(d => !d.dead);
    for (const d of again) if (st.list.length < DROPS_MAX) st.list.push(d);
    st.slot = slot;
    return out;
  }
  return { reset, step, get live() { return st.list.length; }, get made() { return st.n; } };
}

// where the shape's middle is in the frame, in frame widths (0 the middle), through the camera a step returns and as
// the scene builds it (16:9); z its distance along the look. The jump checks (the test and the check script) use it.
export function onScreen(F) {
  const f = F.cam.look, r0 = norm3(cross3(f, [0, 1, 0])), u0 = cross3(r0, f), up = u0.map((v, i) => v * Math.cos(F.cam.roll) + r0[i] * Math.sin(F.cam.roll)), r = norm3(cross3(f, up));
  const d = sub3(F.S.mid, F.cam.eye), z = dot3(d, f), k = Math.tan(F.cam.fov * Math.PI / 360);
  return { x: dot3(d, r) / z / k / (16 / 9) / 2, y: dot3(d, up) / z / k / 2, z };
}

// a hole the camera can fly through: HOLE_ROOM round the lens. A hole's room is the shape's, whatever the squash, so which
// shapes have one is known once: most with holes have none (bagel, urn, every trefoil), and a fly-through asked for on
// one of those waited for good and held the shape (#701)
export const holeRoom = s => s.R - s.Rk - s.r;
const flyable = s => s.closed && holeRoom(s) > HOLE_ROOM;
export const FLY_THROUGH = new Set(SHAPES.filter(K => shapeAt(K, K, 0).slots.some(flyable)).map(K => K.name));
const canDive = K => !!K && FLY_THROUGH.has(K.name);

// ---------- the show: which shape, when; the skin; the jelly; the camera ----------
export function createStepper() {
  let st;
  const drips = createDrips();
  const byName = Object.fromEntries(SHAPES.map(s => [s.name, s]));
  const rnd = k => hash(st.seed * 7919 + k * 104729);
  // an init starts clean; the Play button starts the show again and keeps what the performer has set (the hold switch is the
  // host's, which does not tell it again, and the texture)
  function reset(seed = st ? st.seed : 1, { keep = false } = {}) {
    const hold = keep && st.hold, skin = keep ? st.skin : 0;
    drips.reset(Math.max(1, Math.round(+seed) || 1));
    st = { seed: Math.max(1, Math.round(+seed) || 1), n: 0, K0: byName.sphere, K1: null, m0: 0, m1: 0, landedAt: -1e9, recent: ['sphere'], hold, want: 0, wantHole: false,
      skin, skin0: skin, skinAt: -1e9, skinAuto: null, pops: 0, morphs: 0, skins: 0, dives: 0, kicks: 0, kicksFromEnergy: 0,
      sq: 0, vsq: 0, rings: [], flare: 0, ePrev: 0, eAt: -1e9, prevB: null, lastT: null, clk: null, jumps: 0, az: null, reach: null, center: null, dive: null, diveAsk: false, lastDive: null, look: null, act: 0, pending: [] };
  }
  reset(1);

  // the next shape: at most one hole more or fewer; a trefoil comes and goes only through a shape with no hole
  function choose(maxG) {
    const g = st.K0.genus, v = st.K0.variant;
    let c = SHAPES.filter(s => Math.abs(s.genus - g) <= 1 && (s.genus <= maxG || s.genus < g) && (g === 0 || s.genus === 0 || s.variant === v) && s.name !== st.K0.name);
    // a cup's hollow would cut a handle that stands on its top (25's field takes the hollow out last): never next to each other
    const cup = s => s.body.cav > 0.1, onTop = s => s.slots.slice(0, s.genus).some(h => h.d[1] > 0.6 * len3(h.d));
    c = c.filter(s => !(cup(s) && onTop(st.K0)) && !(cup(st.K0) && onTop(s)));
    if (g > maxG) c = c.filter(s => s.genus < g);
    // a fly-through asked for: a shape the camera can fly through; with none in reach, one hole fewer, down to a shape with
    // no hole, the only way out of the trefoils, none of which can be flown through (#701); at no hole (nothing to fly
    // through, as with the holes knob at 0) the next shape is chosen as ever
    if (st.wantHole) { const r = c.filter(canDive), z = c.filter(s => s.genus < g); c = r.length ? r : z.length ? z : c; }
    const fresh = c.filter(s => !st.recent.includes(s.name)); if (fresh.length) c = fresh;
    // holes are the point: a shape counts double for each one, unless we are already at the top
    const w = c.map(s => (s.genus > g ? 3 : s.genus === g ? 1.5 : 1)), sum = w.reduce((a, x) => a + x, 0);
    let x = rnd(++st.n) * sum, i = 0; while (i < c.length - 1 && (x -= w[i]) > 0) i++;
    st.recent.push(c[i].name); if (st.recent.length > 7) st.recent.shift();
    return c[i];
  }
  function startMorph(b, land, maxG) { st.K1 = choose(maxG); st.m0 = b; st.m1 = land; st.morphs++; }
  const setSkin = (i, b) => { if (i === st.skin) return; st.skin0 = st.skin; st.skin = i; st.skinAt = b; st.skinAuto = b; st.skins++; };

  // slot 1 next shape, 2 next texture, 3 fly through a hole. Hold is a switch: setHold, told on or off, never a press
  function press(slot, e) { if (!(slot >= 1 && slot <= 3)) return false; st.pending.push({ slot, e }); return true; }

  function step({ t, beats, controls: ctl = {}, now = 0, kicks, beatWeight, energy }) {
    const tNow = Number.isFinite(t) ? t : now / 1000, b = Number.isFinite(beats) ? Math.max(0, beats) : 0;
    const dt = st.lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, tNow - st.lastT)); st.lastT = tNow;
    // A jump of the clock (a phase fix of the beat tracker or the shared clock, a seek, a restart) is not play: the user saw
    // the shape jump left or right on a track with dense, syncopated percussion. The camera ran on the beats, so a jump of
    // a quarter beat or more moved the eye in one frame; a backward one also snapped the look and the morph. Now the
    // camera runs on its own clock (cb, at the tempo smoothed over seconds, so an octave flip eases in too), and every
    // mark kept in beats moves with the jump, so what was half done stays half done
    // (the camera kit's cameraClock, #622 stage 3: 43's clock, lifted into the kit in stage 1; no pull, no tempo)
    const clk = cameraClock(st.clk, b, dt); st.clk = clk;
    const { jump, dC } = clk;
    if (jump) {
      const sh = clk.shift; st.jumps++;
      for (const k of ['landedAt', 'skinAt', 'skinAuto', 'lastDive']) if (Number.isFinite(st[k])) st[k] += sh;
      if (st.K1) {   // the morph goes on from where it was, and still lands on a whole beat
        const q0 = clamp01((st.prevB - st.m0) / Math.max(0.1, st.m1 - st.m0));
        if (q0 >= 0.999) { st.m1 = b; st.m0 = b - 1; }   // as good as landed: it lands now
        else { let m1 = st.m1 + Math.round(sh); if (m1 - b < 0.5) m1 = Math.ceil(b + 0.5); st.m1 = m1; st.m0 = (b - q0 * m1) / (1 - q0); }
      }
    }
    const w = Number.isFinite(beatWeight) ? clamp01(beatWeight) : 1, E = energy || { kick: 0, level: 0 };
    const gain = Math.max(0, Math.min(3, Number.isFinite(ctl.beatGain) ? ctl.beatGain : 1));
    const val = (n, d) => (Number.isFinite(ctl[n]) ? ctl[n] : d);
    const P = paceOf(val('pace', 0.5)), maxG = holesOf(val('holes', 1)), cam = val('camera', 0.5);
    for (const { slot, e } of st.pending.splice(0)) {
      if (slot === 1) st.want++;
      else if (slot === 2) setSkin((st.skin + 1) % SKINS.length, b);
      else { st.diveAsk = true; if (!canDive(st.K1 || st.K0)) { st.wantHole = true; st.want++; } }
      if (e) { e.fired = true; e.firedAt = now; }
    }

    // --- the kicks: the clock's, or with no beat the music's own
    let nk = Array.isArray(kicks) ? kicks.length : st.prevB !== null && !jump && Math.floor(b) > Math.floor(st.prevB) ? 1 : 0;   // a jump across a beat is no kick
    let amp = w;
    const ek = Number.isFinite(E.kick) ? E.kick : 0;
    if (w < 0.6 && ek > 0.35 && ek > st.ePrev + 0.08 && tNow - st.eAt > 0.22) { nk = 1; amp = 1 - w; st.eAt = tNow; st.kicksFromEnergy++; }
    st.ePrev += (ek - st.ePrev) * (1 - Math.exp(-dt * 12));
    st.act += (clamp01(w + (1 - w) * (E.level || 0) * 1.6) - st.act) * (1 - Math.exp(-dt / 0.6));
    if (nk) {
      st.kicks += nk;
      const k = st.kicks, th = rnd(k + 5000) * 2 * Math.PI, z = rnd(k + 9000) * 1.6 - 0.8, r = Math.sqrt(1 - z * z);
      st.rings.unshift({ d: [Math.cos(th) * r * 0.7, z * 0.7, Math.sin(th) * r * 0.7], age: 0, k: amp }); st.rings.length = Math.min(4, st.rings.length);
      st.vsq += 1.05 * Math.min(1.8, gain) * amp; st.flare = Math.max(st.flare, Math.min(1.6, gain) * amp);
    }
    for (const r of st.rings) r.age += dC;
    st.flare *= Math.exp(-dt * 6);

    // --- the sequencer (a landing pushes the jelly as hard as the music is there: none in silence)
    if (st.K1 && b >= st.m1) { st.K0 = st.K1; st.K1 = null; st.landedAt = st.m1; st.vsq -= 1.1 * Math.min(1.6, 0.35 + gain * 0.65) * Math.max(w, st.act); st.pops++; if (canDive(st.K0)) st.wantHole = false; }
    if (!st.K1) {
      if (st.want > 0 && !st.dive) { st.want = 0; startMorph(b, Math.ceil(b + 1.2), maxG); }
      else if (!st.hold && !st.dive && !(st.diveAsk && canDive(st.K0))) {
        const dur = Math.min(MORPH_MAX, P * 0.7); let land = Math.ceil((b + 1e-6) / P) * P; if (land - b < dur * 0.6) land += P;
        if (land - b <= dur) startMorph(b, land, maxG);
      }
    }
    const q = st.K1 ? clamp01((b - st.m0) / Math.max(0.1, st.m1 - st.m0)) : 0;
    // the skin changes by itself every 32 beats, as a new shape lands
    if (st.skinAuto === null) st.skinAuto = b;
    if (!st.hold && b - st.skinAuto >= 32 && b - st.landedAt < 0.5) setSkin((st.skin + 1) % SKINS.length, b);

    // --- the jelly: a spring that kicks and landings push (it gives a velocity, never a position)
    for (let i = 0, h = dt / 4; i < 4; i++) { st.vsq += (-230 * st.sq - 9 * st.vsq) * h; st.sq += st.vsq * h; }
    st.sq = Math.max(-0.16, Math.min(0.16, st.sq));

    const S = shapeAt(st.K0, st.K1 || st.K0, q, st.sq);
    const camS = camera(S, b, clk.cb, dC, dt, cam, tNow, w);
    const seek = st.prevB !== null && !(b - st.prevB >= -0.5 && b - st.prevB <= 4);
    const drops = drips.step({ S, b, prevB: st.prevB, cb: clk.cb, t: tNow, bps: clk.bps ?? 2, jump, seek, knob: val('drops', 0.5), kicks: nk, skin: [st.skin0, st.skin, clamp01((b - st.skinAt) / SKIN_BEATS)] });
    st.prevB = b;
    const A = 0.055 * Math.min(2, gain);
    return {
      S, cam: camS, drops, skin: [st.skin0, st.skin, clamp01((b - st.skinAt) / SKIN_BEATS)], flare: st.flare, act: st.act, beats: b, t: tNow,
      rings: st.rings, wave: [A * (0.25 + 0.75 * st.act), 0.5 + 0.5 * Math.sin(2 * Math.PI * b / 8)],
      metrics: { shape: st.K0.name.trim(), next: st.K1 ? st.K1.name.trim() : null, q, genus: S.genus, pace: P, maxHoles: maxG, hold: st.hold, skin: SKINS[st.skin], morphs: st.morphs, skins: st.skins,
        dives: st.dives, diving: !!st.dive, jumps: st.jumps, drops: drops.length, dropsMade: drips.made, kicks: st.kicks, kicksFromEnergy: st.kicksFromEnergy, sq: st.sq, act: st.act, w, eyeSdf: camS.clear, beat: { g: gain, now: st.flare } },
    };
  }

  // --- the camera: a slow orbit that breathes; now and then it flies through a hole and comes out in orbit again
  const FOV = 38 * Math.PI / 180;
  const elOf = b => 0.27 + 0.32 * noise1(b * 0.043 + 5);
  // the handles lie in the xy plane: the orbit lingers where they face it and hurries past their edge
  function orbitPos(az0, b) {
    const az = az0 - 0.36 * Math.sin(2 * az0);
    const el = elOf(b), c = st.center; let D = st.reach / Math.tan(FOV / 2) * (1.13 + 0.08 * noise1(b * 0.078) + 0.05 * Math.sin(Math.PI * b / 8));
    D *= 1 + 0.3 * Math.abs(el);
    return orbitEye(c, az, el, D, Y_UP);   // y up: heading 0 looks from +z, turning toward +x
  }
  const herm = (p0, m0, p1, m1, u) => { const a = u * u, c = a * u, h = [2 * c - 3 * a + 1, c - 2 * a + u, -2 * c + 3 * a, c - a]; return [0, 1, 2].map(i => h[0] * p0[i] + h[1] * m0[i] + h[2] * p1[i] + h[3] * m1[i]); };
  const turn = (a, c, k) => { const th = Math.acos(Math.max(-1, Math.min(1, dot3(a, c)))); if (th < 1e-3 || k <= 0) return a; const s = Math.sin(th); return s < 1e-3 ? (k < 0.5 ? a : c) : norm3(add3(mul3(a, Math.sin((1 - k) * th) / s), mul3(c, Math.sin(k * th) / s))); };
  function camera(S, b, cb, dC, dt, knob, t, w) {
    const k = 1 - Math.exp(-dt / 0.35);
    if (st.reach === null) { st.reach = S.reach; st.center = S.mid.slice(); st.az = 0.35 + 0.4 * (rnd(3) - 0.5); }
    // a shape that grows pulls the camera back quickly, one that shrinks lets it drift in
    st.reach += (S.reach - st.reach) * (S.reach > st.reach ? 1 - Math.exp(-dt / 0.1) : k); st.center = lerp3(st.center, S.mid, 1 - Math.exp(-dt / 0.15));
    const rate = orbitOf(knob) * 2 * Math.PI / 32;
    if (!st.dive) st.az = turnByBeats(st.az, dC, rate, false);   // dC, the camera's beats, never jumps: nothing to hold
    if (st.lastDive === null) st.lastDive = b;
    let eye = orbitPos(st.az, cb), tan = null, wt = 0, aim = st.center;
    // a hole wide enough, the shape at rest, the camera roughly in front of it
    // and not while a texture dissolves: flying in close, its glowing seam swept the frame faster than the box's rise gate (#574)
    if (!st.dive && !st.K1 && b - st.landedAt >= 0.5 && b - st.skinAt >= SKIN_BEATS && (st.diveAsk || (!st.hold && b - st.lastDive > diveGapOf(knob)))) {
      const from = norm3(sub3(eye, st.center));
      const open = S.slots.filter(flyable).map(s => ({ s, room: holeRoom(s), f: Math.abs(dot3(s.n, from)) })).filter(x => x.f > (st.diveAsk ? 0.3 : 0.72)).sort((x, y) => y.room - x.room);
      if (open.length) {
        const s = open[0].s, sg = dot3(s.n, from) > 0 ? -1 : 1, out = mul3(s.n, sg), az1 = Math.atan2(out[0], out[2]) + 0.75;
        st.dive = { j: s.slot, sg, b0: cb, p0: eye, v0: mul3(sub3(orbitPos(st.az + rate * 0.01, cb + 0.01), eye), 100), az1 };
        st.diveAsk = false; st.dives++;
      }
    }
    if (st.dive) {
      const D = st.dive, u = (cb - D.b0) / DIVE_BEATS;
      if (u >= 1) { st.dive = null; st.lastDive = b; st.az = D.az1; eye = orbitPos(st.az, cb); }
      else {
        const s = S.slots[D.j], half = DIVE_BEATS / 2, n = mul3(s.n, D.sg), p2 = orbitPos(D.az1, D.b0 + DIVE_BEATS), v2 = mul3(sub3(orbitPos(D.az1 + rate * 0.01, D.b0 + DIVE_BEATS + 0.01), p2), 100);
        const at = x => (x < 0.5 ? herm(D.p0, mul3(D.v0, half), s.c, mul3(n, 1.5), x * 2) : herm(s.c, mul3(n, 1.5), p2, mul3(v2, half), x * 2 - 1));
        eye = at(u); tan = norm3(sub3(at(Math.min(1, u + 0.01)), at(Math.max(0, u - 0.01))));
        // it looks where it flies until the rim has passed, then turns back to the shape at once: no empty frames
        wt = sstep(0.22, 0.42, u) * (1 - sstep(0.44, 0.62, u)); aim = lerp3(lerp3(st.center, s.c, 0.8 * sstep(0.05, 0.35, u)), sub3(s.c, mul3(s.u, s.R)), sstep(0.36, 0.46, u)); aim = lerp3(aim, st.center, sstep(0.6, 0.95, u));
      }
    }
    // never inside the shape: pushed out along the field
    let d = sdf(S, ...eye);
    for (let i = 0; i < 6 && d < 0.07; i++) { const e = 0.01, g = norm3([sdf(S, eye[0] + e, eye[1], eye[2]) - d, sdf(S, eye[0], eye[1] + e, eye[2]) - d, sdf(S, eye[0], eye[1], eye[2] + e) - d]); eye = add3(eye, mul3(g, 0.075 - d)); d = sdf(S, ...eye); }
    let f = norm3(sub3(aim, eye)); if (tan) f = turn(f, tan, wt);
    // the look follows its aim, but never turns faster than TURN_MAX: after a hole it swung back at up to 280 deg/s, and
    // the bright piece swept into a dark window faster than the box's rise gate allows (> 0.25 in 100 ms, #574)
    if (st.look === null) st.look = f;
    else { const k = 1 - Math.exp(-dt / 0.1), th = Math.acos(Math.max(-1, Math.min(1, dot3(st.look, f)))), cap = TURN_MAX * dt;
      st.look = turn(st.look, f, th * k > cap ? cap / th : k); }
    return { eye, look: st.look, roll: 0.05 * noise1(cb * 0.11 + 2), fov: 38 + 16 * wt, clear: d, dive: st.dive ? (cb - st.dive.b0) / DIVE_BEATS : -1 };
  }

  return { reset, press, step, setHold(v) { st.hold = !!v; }, setSkin(i) { if (i >= 0 && i < SKINS.length) setSkin(i, st.prevB || 0); },
    setShape(name) { if (!byName[name]) return false; st.K0 = byName[name]; st.K1 = null; st.landedAt = st.prevB || 0; return true; },
    get seed() { return st.seed; }, get hold() { return st.hold; } };
}
