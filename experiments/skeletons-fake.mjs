// A made-up dancer (or two), published as `skeletons` messages (host/skeletons.js) with the faults of the real dance of
// 2 Jan: 30 pictures a second, a hand's shake, hands missing for 1-3 pictures, left and right flipped for one picture,
// once in a while nobody for 2.5 s. Seeded: the same time gives the same message. Only with ?skeleton=demo (or demo2).
//   fakeDancer({ people = 1, seed = 1, faults = true }) -> { at(tSec) -> a message when a picture is due, else null, read(i), truth(t, p) }
import { rnd } from './bodies-fake.mjs';
export const DANCE = { RATE: 30, SHAKE: { lh: 0.012, rh: 0.02, lf: 0.007, rf: 0.007 }, GAP: 0.07, FLIP: 300, AWAY: [20, 2.5] };
const TAU = 2 * Math.PI;
// where a limb truly is, in metres (x right, y up, 0 the floor): 8 s of big arms, 4 s of steps, 2 s standing still
export function truth(t, p = 0) {
  const u = (t + p * 5) % 14, still = u > 12, w = still ? 12 : u, big = u < 8 ? 1 : 0.35, step = u < 8 ? 0.35 : 1;
  const c = (p ? 0.9 : 0) + 0.35 * Math.sin(TAU * w / 12), a = TAU * w * 0.5;
  return {
    lh: [c - 0.35 - 0.4 * big * Math.sin(a), 1.25 + 0.55 * big * Math.cos(a)],
    rh: [c + 0.35 + 0.4 * big * Math.sin(a), 1.25 + 0.55 * big * Math.cos(a + 0.9)],
    lf: [c - 0.15 + 0.3 * step * Math.sin(a), 0.1 + 0.22 * step * Math.max(0, Math.cos(a))],
    rf: [c + 0.15 + 0.3 * step * Math.sin(a + 0.6), 0.1 + 0.22 * step * Math.max(0, -Math.cos(a))],
  };
}
export function fakeDancer({ people = 1, seed = 1, faults = true } = {}) {
  let last = -1;
  const normal = (i, k) => Math.sqrt(-2 * Math.log(1 - rnd(seed, i, k) * 0.999)) * Math.cos(TAU * rnd(seed, i, k + 500));
  function read(i) {
    const t = i / DANCE.RATE, list = [];
    if (!(faults && t % DANCE.AWAY[0] > DANCE.AWAY[0] - DANCE.AWAY[1])) for (let p = 0; p < people; p++) {
      let limbs = truth(t, p);
      if (faults) {
        if (i % DANCE.FLIP === 137) limbs = { lh: limbs.rh, rh: limbs.lh, lf: limbs.rf, rf: limbs.lf };
        ['lh', 'rh', 'lf', 'rf'].forEach((l, j) => {
          const s = DANCE.SHAKE[l], q = 20 * p + j;
          limbs[l] = [limbs[l][0] + s * normal(i, q), limbs[l][1] + s * normal(i, q + 10)];
          if (j < 2) for (let b = 0; b < 3; b++) if (rnd(seed, i - b, 200 + q) < DANCE.GAP && rnd(seed, i - b, 300 + q) * 3 >= b) { delete limbs[l]; break; }
        });
      }
      list.push({ k: p + 1, limbs });
    }
    return { type: 'skeletons', v: 1, id: 'fake', t: 1000 * t, people: list };
  }
  return { read, truth, at(t) { const i = Math.floor(t * DANCE.RATE + 1e-9); if (i === last) return null; last = i; return read(i); } };
}
