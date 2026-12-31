// Fake walkers (docs/CELLULAR_VIZ_BRIEF_BODIES_INPUT.md, "Producers" 1; docs/scenes/52-falling-leaves.md, PR 3): people
// in front of the picture, published as `bodies` messages (host/bodies.js) with a sensor's faults, so the adapter is
// built and tested on data that is not clean. Seeded and runnable in node: the same seed and time give the same message.
// Off by default; the scene host runs them only with ?walkers= (a test or a clip).
//
// The scenes (the bodies brief's five), WALKS:
//   one     one person crossing: the prototype's walker (prototype/52-falling-leaves/inputs.js on claude/falling-leaves),
//           crossing every 9 s, walking for 62 % of the period (eased in and out, about 2.4 m/s on average across 52's
//           picture), then gone a while, then back the other way
//   two     two crossing: the prototype's walkers 0 and 1 (walker n every 9 + 3.7 n s, offset 4.1 n s), at nearly the
//           same distance from the wall, so where they pass they merge
//   crowd   a crowd of eight milling: each wanders on its own slow curves (about 0.3 to 1.5 m/s)
//   empty   an empty room: an empty list, ten times a second ("I am here and see nobody")
//   wave    one person standing still and waving: a small fast sway (8 cm at 1.5 Hz, under 0.8 m/s at its fastest)
// A body outside the picture (|x| > 1) is not in the list. The faults, always on (FAULTS):
//   RATE      readings come 10 times a second, not every frame
//   NOISE     each reading's x is off by up to NOISE of the picture's half width (about 3.5 cm on 52's picture), y by DEPTH
//   DROP      a reading of a body is missing with this chance (short dropouts, under the adapter's 0.35 s)
//   LOST      a crosser, once a crossing, at LOST_AT of its period, is not seen for LOST_S (over the adapter's 0.35 s)
//   JUMP      one: once a crossing, at JUMP_AT, one reading is JUMP of the half width away (a ghost), then it is back
//   SWAP      two: once a period of walker 0, at SWAP_AT, the tracker swaps their k for the rest of that crossing
//   MERGE     two and crowd: two bodies closer than MERGE_X across and MERGE_Y in depth are seen as one, at their middle,
//             with the lower k; when they part, the other comes back with a new k
//   fakeWalkers({ walks = 'one', people?, seed = 1 }) -> { walks, at(tSec) -> a message when a reading is due, else null,
//     read(tSec): the reading at t's tick, due or not (in order or not), truth(tSec) -> [{ n, x, y }] where each one is }
//     people 1 or 2: the old names for one and two
export const FAULTS = { RATE: 10, NOISE: 0.006, DEPTH: 0.01, DROP: 0.05, LOST_AT: 0.3, LOST_S: 0.6, JUMP_AT: 0.42, JUMP: 0.5, SWAP_AT: 0.2, MERGE_X: 0.04, MERGE_Y: 0.15 };
export const WALK = { PERIOD: 9, PERIOD_STEP: 3.7, OFFSET: 4.1, WALKS: 0.62, GONE: 0.66, SPAN: 1.15, R: 0.08 };
export const WALKS = ['one', 'two', 'crowd', 'empty', 'wave'];
export const WAVE = { X: -0.3, A: 0.0137, HZ: 1.5 };   // A: 8 cm of 52's half width (5.84 m)

export function rnd(seed, i, k = 0) { let h = (seed * 374761393 + i * 668265263 + k * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h = Math.imul(h, 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; }
const smooth = x => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };

// crosser n's true place at time T (s), x -1..1 (may be outside), y its distance from the wall; null while it is gone
export function pathOf(n, T) {
  const P = WALK.PERIOD + n * WALK.PERIOD_STEP, u = (T + n * WALK.OFFSET) / P, i = Math.floor(u), q = u - i;
  if (q > WALK.GONE) return null;
  const go = smooth(q / WALK.WALKS), dir = (i + n) % 2 ? 1 : -1;
  return { x: dir * (go - 0.5) * WALK.SPAN * 2, y: 0.4 + 0.08 * n, i, q, P };
}
// a milling person n of the crowd at time T, seeded: slow curves, inside the picture and the room
function millOf(n, T, seed) {
  const w = 0.08 + 0.02 * n, p = k => rnd(seed, n, 40 + k) * 6.283;
  return { x: 0.7 * Math.sin(w * T + p(0)) + 0.2 * Math.sin(2.3 * w * T + p(1)), y: 0.5 + 0.4 * Math.sin(0.6 * w * T + p(2)), i: 0, q: 0, P: Infinity };
}
const waveOf = T => ({ x: WAVE.X + WAVE.A * Math.sin(2 * Math.PI * WAVE.HZ * T), y: 0.5, i: 0, q: 0, P: Infinity });

export function fakeWalkers({ walks, people, seed = 1 } = {}) {
  walks = walks || (people === 2 ? 'two' : 'one');
  if (!WALKS.includes(walks)) throw new Error(`fakeWalkers: walks is one of ${WALKS.join(', ')} (got ${walks})`);
  const n = { one: 1, two: 2, crowd: 8, empty: 0, wave: 1 }[walks];
  const placeOf = (w, T) => (walks === 'crowd' ? millOf(w, T, seed) : walks === 'wave' ? waveOf(T) : pathOf(w, T));
  const truth = tSec => { const T = Math.floor(tSec * FAULTS.RATE + 1e-9) / FAULTS.RATE, out = []; for (let w = 0; w < n; w++) { const p = placeOf(w, T); if (p) out.push({ n: w, x: p.x, y: p.y }); } return out; };
  // merges, tick by tick (kept, so a read out of order is the same): which pairs are one, and each body's new-k count
  const merged = [], fresh = [new Array(n).fill(0)];
  const pairsAt = s => {
    const T = s / FAULTS.RATE, P = [], seen = [];
    for (let w = 0; w < n; w++) seen.push(placeOf(w, T));
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      const A = seen[a], B = seen[b];
      if (A && B && Math.abs(A.x - B.x) < FAULTS.MERGE_X && Math.abs(A.y - B.y) < FAULTS.MERGE_Y && !P.some(([x, y]) => x === a || x === b || y === a || y === b)) P.push([a, b]);
    }
    return P;
  };
  const mergesTo = s => {
    if (walks !== 'two' && walks !== 'crowd') return [];
    for (let j = merged.length; j <= s; j++) {
      merged[j] = pairsAt(j);
      if (j > 0) { const f = fresh[j - 1].slice(); for (const [, b] of merged[j - 1]) if (!merged[j].some(([, y]) => y === b)) f[b]++; fresh[j] = f; }
    }
    return merged[s];
  };
  function read(tSec) {
    const s = Math.floor(tSec * FAULTS.RATE + 1e-9), T = s / FAULTS.RATE, out = [];
    if (s < 0) return { type: 'bodies', v: 1, id: 'fake', t: Math.round(T * 1000), bodies: [] };
    const pairs = mergesTo(s), f = fresh[s] || new Array(n).fill(0);
    const swapped = walks === 'two' && (() => { const p = pathOf(0, T); return !!p && p.q >= FAULTS.SWAP_AT; })();
    const kOf = w => { const p = placeOf(w, T); return w + 100 * (p ? p.i : 0) + 1000 * f[w]; };   // a new k each crossing and after a split
    for (let w = 0; w < n; w++) {
      const p = placeOf(w, T);
      if (!p || pairs.some(([, b]) => b === w)) continue;   // gone, or merged into another
      if (walks !== 'crowd' && walks !== 'wave' && p.q >= FAULTS.LOST_AT && p.q < FAULTS.LOST_AT + FAULTS.LOST_S / p.P) continue;
      const b = walks === 'one' ? pathOf(w, T - 1 / FAULTS.RATE) : null, ghost = !!b && b.i === p.i && b.q < FAULTS.JUMP_AT && p.q >= FAULTS.JUMP_AT;
      if (!ghost && rnd(seed, s, 5 + w * 16) < FAULTS.DROP) continue;   // the ghost's reading is never the one dropped
      const pair = pairs.find(([a]) => a === w), o = pair ? placeOf(pair[1], T) : null;
      let x = (o ? (p.x + o.x) / 2 : p.x) + (rnd(seed, s, 6 + w * 16) - 0.5) * 2 * FAULTS.NOISE;
      const y = Math.max(0, Math.min(1, (o ? (p.y + o.y) / 2 : p.y) + (rnd(seed, s, 7 + w * 16) - 0.5) * 2 * FAULTS.DEPTH));
      if (ghost) x += x > 0 ? -FAULTS.JUMP : FAULTS.JUMP;
      if (x < -1 || x > 1) continue;
      const q = placeOf(w, T + 1 / FAULTS.RATE), vx = q ? (q.x - p.x) * FAULTS.RATE : 0, vy = q ? (q.y - p.y) * FAULTS.RATE : 0;
      const k = swapped && w < 2 ? kOf(1 - w) : kOf(w);   // the swap: walkers 0 and 1 report each other's k
      out.push({ k, x, y, vx, vy, r: WALK.R, age: Math.max(0, Number.isFinite(p.P) ? p.q * p.P : T) });
    }
    return { type: 'bodies', v: 1, id: 'fake', t: Math.round(T * 1000), bodies: out };
  }
  let tick = -Infinity;
  return {
    walks, read, truth,
    at(tSec) { const s = Math.floor(tSec * FAULTS.RATE + 1e-9); if (s === tick) return null; tick = s; return read(tSec); },
  };
}
