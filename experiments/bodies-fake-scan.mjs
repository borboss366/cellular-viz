// Fake raw scans (52's PR 3, the scan step): what a lidar like the C1 would see of a made-up room with people walking in
// it, in the scan's shape (bodies-scan.mjs: { t, mm: [500] }, beam i at -180 + 0.72 i deg, 0 = no return, 12 m), from
// this file's own geometry. The committed tests of bodies-scan.mjs run on these; no recording is in the repo.
// Seeded and runnable in node.
//   ROOM: walls round the sensor (a rectangle, the sensor 0.6 m from one wall) and a cupboard, as segments in metres
//   people: circles of R m (a torso at chest height) on straight walks at their own speed, each with its own times;
//     PEOPLE.cross: two people whose paths cross in the middle of the room at the same moment
//   faults: range noise of NOISE (a share of the distance), DROP of the returns missing, no return past 12 m
//   fakeScans({ walks = 'one' | 'cross' | 'stand' | 'empty', seed = 1 }) -> { at(t) -> a scan, truth(t) -> [{ id, x, y }] }
import { BEAMS, ANGLE0, STEP } from './bodies-scan.mjs';
import { rnd } from './bodies-fake.mjs';

export const ROOM = [[[-3, -0.6], [6, -0.6]], [[6, -0.6], [6, 5]], [[6, 5], [-3, 5]], [[-3, 5], [-3, -0.6]], [[3.5, 4.2], [5, 4.2]], [[5, 4.2], [5, 5]]];
export const FAKE_SCAN = { R: 0.18, NOISE: 0.01, DROP: 0.03, MAX: 12 };
// each walk: from a to b in metres, starting at t0 s, at v m/s; then gone
export const PEOPLE = {
  empty: [],
  one: [{ a: [-2.5, 2], b: [5.5, 2.5], t0: 2, v: 1.3 }],
  cross: [{ a: [-2.5, 1], b: [5.5, 4], t0: 2, v: 1.2 }, { a: [-2.5, 4], b: [5.5, 1], t0: 2, v: 1.2 }],
  stand: [{ a: [1.5, 2.5], b: [1.5, 2.5], t0: 2, v: 0, hold: 6 }],
};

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

export function fakeScans({ walks = 'one', seed = 1 } = {}) {
  const W = PEOPLE[walks];
  if (!W) throw new Error(`fakeScans: walks one, cross, stand or empty (got ${walks})`);
  const truth = t => W.map((w, id) => { const p = placeOf(w, t); return p && { id, x: p[0], y: p[1] }; }).filter(Boolean);
  function at(t) {
    const people = truth(t), mm = new Array(BEAMS), s = Math.round(t * 10);
    for (let i = 0; i < BEAMS; i++) {
      const a = (ANGLE0 + STEP * i) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a);
      let d = Infinity;
      for (const seg of ROOM) d = Math.min(d, raySeg(dx, dy, seg));
      for (const p of people) d = Math.min(d, rayCircle(dx, dy, [p.x, p.y], FAKE_SCAN.R));
      d *= 1 + (rnd(seed, s, i * 2) - 0.5) * 2 * FAKE_SCAN.NOISE;
      mm[i] = d > FAKE_SCAN.MAX || rnd(seed, s, i * 2 + 1) < FAKE_SCAN.DROP ? 0 : Math.round(d * 1000);
    }
    return { t, mm };
  }
  return { at, truth };
}
