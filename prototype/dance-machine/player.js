// A made-up player who copies the teacher, as lines of the camera window, with the real camera's faults (2 Jan: a hand
// shakes 1-2 cm and is missing 10-20 % of the time, left and right flip for a picture now and then). Seeded.
//   fakePlayer({ late, size, other, still, loose, delay, faults, seed }).line(t, move, beat) -> { t, n, p }
// late: s behind the beat; size: of the move; other: the wrong side; loose: degrees of personal style; delay: the camera's
import { STAND, poseAt, joints } from './moves.js';
import { BEAT, LINE } from './score.js';
export const FAULTS = { SHAKE: 0.015, GONE: 0.13, FLIP: 0.004 };
const rnd = (...k) => { let h = 2166136261; for (const x of k) { h = Math.imul(h ^ (Math.round(x) | 0), 16777619); h ^= h >>> 13; h = Math.imul(h, 1540483477); h ^= h >>> 15; } return (h >>> 0) / 4294967296; };
export function fakePlayer({ late = 0, size = 1, other = false, still = false, loose = 8, delay = 0.07, faults = true, seed = 1 } = {}) {
  return { line(t, move, beat) {
    const b = beat - (late + delay) / BEAT, i = Math.round(t * 30);
    let p = !move || still ? STAND : poseAt(move, b, size);
    if (other) p = { L: p.R, R: p.L, l: p.r, r: p.l, x: -p.x };
    const s = n => loose * (2 * rnd(seed, n, 7) - 1) + loose * 0.4 * Math.sin(t * (1 + rnd(seed, n, 8)) + n);
    const j = joints({ L: [p.L[0] + s(1), p.L[1] + s(2)], R: [p.R[0] + s(3), p.R[1] + s(4)], l: [p.l[0] + s(5) * 0.4, p.l[1] + s(6) * 0.4], r: [p.r[0] + s(7) * 0.4, p.r[1] + s(8) * 0.4], x: p.x });
    j.nose = j.head;
    const a = new Array(78).fill(0); a[0] = 1; a[1] = 2500;
    const flip = faults && rnd(seed, i, 50) < FAULTS.FLIP, name = n => (flip && n.length === 2 ? n[0] + (n[1] === 'l' ? 'r' : 'l') : n);
    for (const [n, k] of Object.entries(LINE)) {
      // a lost hand stays lost for a few pictures
      if (faults && n[0] === 'w' && rnd(seed, Math.floor(i / 3), k) < FAULTS.GONE) continue;
      const q = j[name(n)], g = m => (faults ? FAULTS.SHAKE * (rnd(seed, i, k, m) + rnd(seed, i, k, m + 5) - 1) * 1.5 : 0);
      const X = q[0] + g(1), Y = q[1] + g(2) - 1;
      a[2 + 4 * k] = Math.round((320 - X * 201) * 10); a[3 + 4 * k] = Math.round((288 - Y * 201) * 10); a[4 + 4 * k] = 2500; a[5 + 4 * k] = 800;
    }
    return { t, n: 1, p: [a] };
  } };
}
