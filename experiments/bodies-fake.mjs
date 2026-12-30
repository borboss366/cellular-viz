// Fake walkers (docs/CELLULAR_VIZ_BRIEF_BODIES_INPUT.md, "Producers" 1; docs/scenes/52-falling-leaves.md, PR 3): people
// crossing the picture, published as `bodies` messages (host/bodies.js) with a sensor's faults, so the adapter is built
// and tested on data that is not clean. Seeded and runnable in node: the same seed and time give the same message.
// Off by default; the scene host runs them only with ?walkers=1 or ?walkers=2 (a test or a clip).
//
// The paths are the prototype's walkers (prototype/52-falling-leaves/inputs.js on claude/falling-leaves): walker n
// crosses every 9 + 3.7 n s, offset 4.1 n s, walking for 62 % of the period (eased in and out, about 2.4 m/s on
// average across 52's picture), then it is gone for a while and comes back the other way. A walker outside the
// picture (|x| > 1) is not in the list.
// The faults, always on (FAULTS):
//   RATE      readings come 10 times a second, not every frame
//   NOISE     each reading's x is off by up to NOISE of the picture's half width (about 3.5 cm on 52's picture), y by DEPTH
//   DROP      a reading of a body is missing with this chance (short dropouts, under the adapter's 0.35 s)
//   LOST      once a crossing, at LOST_AT of its period, the body is not seen for LOST_S (over the adapter's 0.35 s)
//   JUMP      one walker alone: once a crossing, at JUMP_AT, one reading is JUMP of the half width away (a ghost the
//             tracker took for the body), then it is back
//   SWAP      two walkers: once a period of walker 0, at SWAP_AT, the tracker swaps their k for the rest of that crossing
//   fakeWalkers({ people = 1, seed = 1 }) -> { at(tSec) -> a message when a new reading is due, else null; read(tSec) }
//     read(t): the message of the reading at t's tick, whether due or not (tests)
export const FAULTS = { RATE: 10, NOISE: 0.006, DEPTH: 0.01, DROP: 0.05, LOST_AT: 0.3, LOST_S: 0.6, JUMP_AT: 0.42, JUMP: 0.5, SWAP_AT: 0.2 };
export const WALK = { PERIOD: 9, PERIOD_STEP: 3.7, OFFSET: 4.1, WALKS: 0.62, GONE: 0.66, SPAN: 1.15, R: 0.08 };

export function rnd(seed, i, k = 0) { let h = (seed * 374761393 + i * 668265263 + k * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h = Math.imul(h, 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; }
const smooth = x => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };

// walker n's true place at time T (s), x -1..1 (may be outside), or null while it is gone; i its crossing, q its phase
export function pathOf(n, T) {
  const P = WALK.PERIOD + n * WALK.PERIOD_STEP, u = (T + n * WALK.OFFSET) / P, i = Math.floor(u), q = u - i;
  if (q > WALK.GONE) return null;
  const go = smooth(q / WALK.WALKS), dir = (i + n) % 2 ? 1 : -1;
  return { x: dir * (go - 0.5) * WALK.SPAN * 2, y: 0.35 + 0.2 * n, i, q, P };
}

export function fakeWalkers({ people = 1, seed = 1 } = {}) {
  const n = Math.max(0, Math.min(8, Math.floor(people)));
  let tick = -Infinity;
  function read(tSec) {
    const s = Math.floor(tSec * FAULTS.RATE + 1e-9), T = s / FAULTS.RATE, out = [];
    const swapped = n >= 2 && (() => { const p = pathOf(0, T); return !!p && p.q >= FAULTS.SWAP_AT; })();
    const kOf = w => { const p = pathOf(w, T); return p ? w + 100 * p.i : w; };   // a new k each crossing
    for (let w = 0; w < n; w++) {
      const p = pathOf(w, T);
      if (!p) continue;
      if (p.q >= FAULTS.LOST_AT && p.q < FAULTS.LOST_AT + FAULTS.LOST_S / p.P) continue;
      const b = n === 1 ? pathOf(w, T - 1 / FAULTS.RATE) : null, ghost = !!b && b.i === p.i && b.q < FAULTS.JUMP_AT && p.q >= FAULTS.JUMP_AT;
      if (!ghost && rnd(seed, s, 5 + w * 16) < FAULTS.DROP) continue;   // the ghost's reading is never the one dropped
      let x = p.x + (rnd(seed, s, 6 + w * 16) - 0.5) * 2 * FAULTS.NOISE;
      const y = p.y + (rnd(seed, s, 7 + w * 16) - 0.5) * 2 * FAULTS.DEPTH;
      if (ghost) x += x > 0 ? -FAULTS.JUMP : FAULTS.JUMP;
      if (x < -1 || x > 1) continue;
      const q = pathOf(w, T + 1 / FAULTS.RATE), vx = q ? (q.x - p.x) * FAULTS.RATE : 0;
      const k = swapped && w < 2 ? kOf(1 - w) : kOf(w);   // the swap: walkers 0 and 1 report each other's k
      out.push({ k, x, y, vx, vy: 0, r: WALK.R, age: Math.max(0, p.q * p.P) });
    }
    return { type: 'bodies', v: 1, id: 'fake', t: Math.round(T * 1000), bodies: out };
  }
  return {
    read,
    at(tSec) { const s = Math.floor(tSec * FAULTS.RATE + 1e-9); if (s === tick) return null; tick = s; return read(tSec); },
  };
}
