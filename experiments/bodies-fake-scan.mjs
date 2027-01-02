// Fake raw scans (52's PR 3, the scan step): what a lidar like the C1 would see of a made-up room with people walking in
// it, in the scan's shape (bodies-scan.mjs: { t, mm: [500] }, beam i at -180 + 0.72 i deg, 0 = no return, 12 m), from
// this file's own geometry. The committed tests of bodies-scan.mjs run on these; no recording is in the repo.
// Seeded and runnable in node.
//   ROOM: walls round the sensor (a rectangle, the sensor 0.6 m from one wall) and a cupboard, as segments in metres;
//     DOOR: the same room with a doorway in its left wall, opening onto nothing within 12 m (those beams read 0)
//   people: circles of R m (a torso at chest height) on straight walks at their own speed, each with its own times;
//     with `legs`, two circles of LEG_R instead, side by side and swinging (a lidar at leg height)
//   PEOPLE (each walk: from a to b in metres, from t0 s at v m/s, then gone; or still for `hold` s):
//     one: a walker across the room; cross: two whose paths cross in its middle at the same moment; stand: one standing;
//     empty: nobody; door: nobody for 20 s, then one walking in front of the doorway, there and back;
//     pair: two walking side by side 0.7 m apart; seam: one standing straight behind the sensor (at -180/180 deg);
//     leave: one standing, another passing close beside them and gone just after; sit: one sitting still from the start,
//     for ever (lidar/home.mjs: a still person stays there)
//   faults: range noise of NOISE (a share of the distance, uniform), DROP of the returns missing, no return past 12 m
//   fakeScans({ walks = 'one', seed = 1, legs = false }) -> { at(t) -> a scan, truth(t) -> [{ id, x, y }] }
import { BEAMS, ANGLE0, STEP } from './bodies-scan.mjs';
import { rnd } from './bodies-fake.mjs';

export const ROOM = [[[-3, -0.6], [6, -0.6]], [[6, -0.6], [6, 5]], [[6, 5], [-3, 5]], [[-3, 5], [-3, -0.6]], [[3.5, 4.2], [5, 4.2]], [[5, 4.2], [5, 5]]];
export const DOOR = [...ROOM.filter(w => w !== ROOM[3]), [[-3, 5], [-3, 3.5]], [[-3, 1.5], [-3, -0.6]]];
export const FAKE_SCAN = { R: 0.18, NOISE: 0.01, DROP: 0.03, MAX: 12, LEG_R: 0.06, LEG_APART: 0.25, STRIDE: 0.3, STEP_HZ: 0.9 };
export const PEOPLE = {
  empty: [],
  one: [{ a: [-2.5, 2], b: [5.5, 2.5], t0: 2, v: 1.3 }],
  cross: [{ a: [-2.5, 1], b: [5.5, 4], t0: 2, v: 1.2 }, { a: [-2.5, 4], b: [5.5, 1], t0: 2, v: 1.2 }],
  stand: [{ a: [1.5, 2.5], b: [1.5, 2.5], t0: 2, v: 0, hold: 6 }],
  door: [{ a: [-2.6, 1.6], b: [-2.6, 3.4], t0: 20, v: 1.2 }, { a: [-2.6, 3.4], b: [-2.6, 1.6], t0: 23, v: 1.2 }],
  pair: [{ a: [-2.5, 1.65], b: [5.5, 1.65], t0: 2, v: 1.2 }, { a: [-2.5, 2.35], b: [5.5, 2.35], t0: 2, v: 1.2 }],
  seam: [{ a: [-2, 0], b: [-2, 0], t0: 2, v: 0, hold: 8 }],
  leave: [{ a: [1.5, 2.5], b: [1.5, 2.5], t0: 2, v: 0, hold: 10 }, { a: [1.65, 0.5], b: [1.65, 2.6], t0: 4, v: 1.2 }],
  sit: [{ a: [1.5, 2.5], b: [1.5, 2.5], t0: 0, v: 0, hold: 1e9 }],
};
export const ROOM_OF = { door: DOOR };

function placeOf(w, t) {
  const L = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]), dur = w.v > 0 ? L / w.v : w.hold;
  if (t < w.t0 || t > w.t0 + dur) return null;
  const q = L ? (t - w.t0) * w.v / L : 0;
  return [w.a[0] + (w.b[0] - w.a[0]) * q, w.a[1] + (w.b[1] - w.a[1]) * q];
}
function raySeg(dx, dy, [[x1, y1], [x2, y2]]) {
  const ex = x2 - x1, ey = y2 - y1, den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-12) return Infinity;
  const s = (x1 * ey - y1 * ex) / den, u = (x1 * dy - y1 * dx) / den;
  return s > 0 && u >= 0 && u <= 1 ? s : Infinity;
}
function rayCircle(dx, dy, [cx, cy], r) {
  const b = dx * cx + dy * cy, c = cx * cx + cy * cy - r * r, h = b * b - c;
  if (h < 0) return Infinity;
  const s = b - Math.sqrt(h);
  return s > 0 ? s : Infinity;
}

export function fakeScans({ walks = 'one', seed = 1, legs = false } = {}) {
  const W = PEOPLE[walks], room = ROOM_OF[walks] || ROOM;
  if (!W) throw new Error(`fakeScans: walks ${Object.keys(PEOPLE).join(', ')} (got ${walks})`);
  const truth = t => W.map((w, id) => { const p = placeOf(w, t); return p && { id, x: p[0], y: p[1], w }; }).filter(Boolean).map(({ id, x, y, w }) => ({ id, x, y, w }));
  // a person's circles: one torso, or two legs across the walking way, swinging along it in opposite phase
  const circles = (p, t) => {
    if (!legs) return [[[p.x, p.y], FAKE_SCAN.R]];
    const L = Math.hypot(p.w.b[0] - p.w.a[0], p.w.b[1] - p.w.a[1]), ux = L ? (p.w.b[0] - p.w.a[0]) / L : 1, uy = L ? (p.w.b[1] - p.w.a[1]) / L : 0;
    const sw = p.w.v > 0 ? FAKE_SCAN.STRIDE / 2 * Math.sin(2 * Math.PI * FAKE_SCAN.STEP_HZ * t) : 0, h = FAKE_SCAN.LEG_APART / 2;
    return [1, -1].map(sd => [[p.x - uy * h * sd + ux * sw * sd, p.y + ux * h * sd + uy * sw * sd], FAKE_SCAN.LEG_R]);
  };
  function at(t) {
    const people = truth(t), mm = new Array(BEAMS), s = Math.round(t * 10);
    for (let i = 0; i < BEAMS; i++) {
      const a = (ANGLE0 + STEP * i) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a);
      let d = Infinity;
      for (const seg of room) d = Math.min(d, raySeg(dx, dy, seg));
      for (const p of people) for (const [c, r] of circles(p, t)) d = Math.min(d, rayCircle(dx, dy, c, r));
      d *= 1 + (rnd(seed, s, i * 2) - 0.5) * 2 * FAKE_SCAN.NOISE;
      mm[i] = d > FAKE_SCAN.MAX || rnd(seed, s, i * 2 + 1) < FAKE_SCAN.DROP ? 0 : Math.round(d * 1000);
    }
    return { t, mm };
  }
  return { at, truth: t => truth(t).map(({ id, x, y }) => ({ id, x, y })) };
}
