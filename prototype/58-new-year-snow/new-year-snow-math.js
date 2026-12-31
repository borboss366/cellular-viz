// New Year Snow: the plain numbers. No GL, no window: camera, knobs, the strokes that become wind.
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), clamp01 = x => clamp(x, 0, 1);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = x => { const t = clamp01(x); return t * t * (3 - 2 * t); };
export function rnd(seed, i, k = 0) { let h = (seed * 374761393 + i * 668265263 + k * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h = Math.imul(h, 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; }

// the camera is the one the town was rendered with in Blender (town.py): change both or neither
export const CAM = { eye: [0, 1.7, 9], at: [0, 3.1, 0], fov: 40, aspect: 16 / 9 };
const sub = (a, b) => a.map((x, i) => x - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
export function camera(aspect) {
  const f = norm(sub(CAM.at, CAM.eye)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
  // the picture always covers the window: narrower than 16:9 crops the sides, wider crops top and bottom
  const ty = Math.tan(CAM.fov * Math.PI / 360) * Math.min(1, CAM.aspect / aspect), tx = ty * aspect, n = .1, z = 80, e = CAM.eye;
  const view = [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, e), -dot(u, e), dot(f, e), 1];
  const proj = [1 / tx, 0, 0, 0, 0, 1 / ty, 0, 0, 0, 0, -(z + n) / (z - n), -1, 0, 0, -2 * z * n / (z - n), 0], m = new Array(16);
  for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) m[c * 4 + k] = [0, 1, 2, 3].reduce((s, j) => s + proj[j * 4 + k] * view[c * 4 + j], 0);
  // how big the picture is, in metres, at the leaves' main distance: the wind's units
  const d = -dot(f, sub(e, CAM.at)); return { vp: m, r, u, f, tx, ty, wide: 2 * tx * d, high: 2 * ty * d, top: (f[1] + u[1] * ty) / -(f[2] + u[2] * ty) };
}
// where a point of the scene is in the picture, 0..1, 0, 0 bottom left
export function project(cam, p) { const c = [0, 1, 3].map(k => [0, 1, 2].reduce((s, j) => s + cam.vp[j * 4 + k] * p[j], cam.vp[12 + k])); return [c[0] / c[2] * .5 + .5, c[1] / c[2] * .5 + .5]; }
export const FACE = norm([0, .12, 1]), FAR = -60;   // which way a kick turns the crystals; how far off the fireworks burst
// what lights the flakes warm when they pass it: the tree, the lanterns, the huts (town.py). x, y, z, how much
export const LAMPS = [[-4.3, 4, -13.5, 1.5], [-8.6, 3.4, -9.5, 1.3], [7.9, 3.4, -9.8, 1.3], [6.9, 2, -13.6, 1.1], [3.3, 3.4, -20, .9], [-1.4, 3.4, -23, .9]];

// every knob's middle is the normal look
const span = (v, lo, mid, hi) => v < .5 ? lerp(lo, mid, v * 2) : lerp(mid, hi, v * 2 - 1);
export const knobs = c => ({
  share: span(c.amount, .12, .62, 1), wind: span(c.wind, .25, 1, 2.6), fall: span(c.fall, .35, 1, 2.2), ice: clamp01(1 - c.colour * 2), many: clamp01(c.colour * 2 - 1),
  size: span(c.size, .6, 1, 1.7), beat: c.beat * 2, breeze: span(c.breeze, 0, 1, 2.6), town: span(c.town, .3, 1, 1.9), works: c.fireworks * 2,
});

// The tower's clock, in minutes from midnight. It waits at five to twelve, a breakdown runs it up to the last seconds,
// the drop strikes twelve; when the party is over the hands go round once and it is five to twelve again.
export const WAIT = -5;
export function clock() {
  const o = { min: WAIT, chime: 0, struck: false, on: false, step(dt, hang, drop) {
    if (drop) { if (!o.on) { o.on = o.struck = true; o.min = 0; } o.chime += (1 - o.chime) * Math.min(1, dt * 12); return; }
    o.on = false; o.chime *= Math.exp(-dt * .5);
    if (o.struck) { o.min += dt * (4 + 70 * smooth(o.min / 60) * smooth((720 + WAIT + 8 - o.min) / 60)); if (o.min >= 720 + WAIT) { o.min = WAIT; o.struck = false; } }
    else if (hang > .3) o.min += (-.12 - o.min) * Math.min(1, dt * .42);
    else if (o.min > WAIT) o.min = Math.max(WAIT, o.min - dt * 2);
  } }; return o;
}

// Strokes. A source says where each of its points is, as often as it can: a mouse 60 times a second or more, a lidar 10.
// There is no "pressed": only movement makes wind. A point is { k, x, y } with x, y from 0 to 1, 0, 0 top left; r its
// size (1 a hand, 2 a person). Out come short segments for the fluid, spread over the time until the next reading, so
// a slow source gives a smooth push. What a real sensor does wrong is handled here:
//   JUMP     a step faster than this is a swapped or new body, not a gust: it starts again from there
//   STILL    slower than this is noise or someone standing: no wind (it eases in up to twice that)
//   LOST     no reading for this long: the point is gone
export const STROKE = { JUMP: 14, STILL: .28, LOST: .35, MAX: 9 };   // metres a second, seconds
export function makeStrokes() {
  const at = new Map(); let rejected = 0;
  return {
    get rejected() { return rejected; }, get size() { return at.size; },
    clear() { at.clear(); },
    put(points, now, wide, high) {   // now in seconds
      for (const p of points) {
        const x = (p.x - .5) * wide, y = (.5 - p.y) * high, o = at.get(p.k);
        if (!o || now - o.t > STROKE.LOST) { at.set(p.k, { x, y, t: now, vx: 0, vy: 0, r: p.r || 1, left: 0, px: x, py: y }); continue; }
        const dt = now - o.t; if (dt < .004) continue;
        let vx = (x - o.x) / dt, vy = (y - o.y) / dt; const v = Math.hypot(vx, vy);
        if (v > (p.jump || STROKE.JUMP * 3)) { rejected++; Object.assign(o, { x, y, t: now, vx: 0, vy: 0, left: 0, px: x, py: y }); continue; }
        const k = smooth((v - (p.still || STROKE.STILL)) / (p.still || STROKE.STILL)) * Math.min(1, STROKE.MAX / (v || 1));
        Object.assign(o, { px: o.x, py: o.y, x, y, t: now, vx: vx * k, vy: vy * k, r: p.r || 1, left: dt, span: dt });
      }
    },
    take(dt, now) {   // the segments to push into the fluid during this frame
      const out = [];
      for (const [k, o] of at) {
        if (now - o.t > STROKE.LOST * 2) { at.delete(k); continue; }
        if (!(o.left > 0) || !(o.vx || o.vy)) continue;
        const a = 1 - o.left / o.span, use = Math.min(dt, o.left), b = a + use / o.span; o.left -= use;
        out.push({ ax: lerp(o.px, o.x, a), ay: lerp(o.py, o.y, a), bx: lerp(o.px, o.x, b), by: lerp(o.py, o.y, b), vx: o.vx, vy: o.vy, r: o.r, w: use });
      }
      return out;
    },
  };
}

