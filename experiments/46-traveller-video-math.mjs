// 46 · Traveller Video: the maths, apart from the drawing so node can test it (.claude/skills/webgl-scene, section 2).
// No GL here; seeded (15-tsp-core.js's rng and the seed), and the only time is the host's t and the beat position.
// The salesman's maths is 15-tsp-core.js, page 15's plain script, unchanged: imported here for its side effect. In a
// browser a module import runs it as a script would and it sets self.TSP15 (top-level `this` is undefined in a module,
// so the file falls back to `self`); in node the file is CommonJS (the repo has no package.json saying otherwise) and
// the import's default is its module.exports. Page 15 still loads it with <script> and its worker with importScripts.
import * as core from './15-tsp-core.js';

export const T = core.default && core.default.makeCities ? core.default : globalThis.TSP15;
export const clamp01 = x => (x <= 0 ? 0 : x >= 1 ? 1 : x);

// ---------------------------------------------------------------- sections
// the 16-bar grid of the clock (the host gives no song structure): verse 0-7 streaks, build 8-11 scan lines, drop 12-15
// feedback, the cut to a tangled route at bar 12. HOST.drop = [16, 12], so #88's forceDrop lands on it.
export const SECTION_BARS = 16, BUILD_BAR = 8, DROP_BAR = 12, LINES = [0, BUILD_BAR, DROP_BAR];
export const EFFECTS = ['streaks', 'scan', 'feedback'];
export const NO_BEAT = 0.4;   // below this beat weight no section is known (the host's no-beat mode)
const inSection = bar => ((Math.floor(bar) % SECTION_BARS) + SECTION_BARS) % SECTION_BARS;
export const effectOfBar = bars => { const b = inSection(bars); return b >= DROP_BAR ? 2 : b >= BUILD_BAR ? 1 : 0; };
// the build's progress: 0 at its first bar, 1 at the drop
export const buildOf = bars => { const b = ((bars % SECTION_BARS) + SECTION_BARS) % SECTION_BARS; return clamp01((b - BUILD_BAR) / (DROP_BAR - BUILD_BAR)); };
export const isSectionLine = bar => LINES.includes(inSection(bar));

// ---------------------------------------------------------------- knob ends (the middle of every range is the normal look)
export const citiesOf = v => Math.round(12 * Math.pow(8, clamp01(v)));                 // 12 .. 34 .. 96
export const streakOf = v => 0.04 + 0.5 * Math.pow(clamp01(v), 1.6);                   // the trails' time constant, s: 0.04 .. 0.17 .. 0.54
export const bendOf = v => 2 * clamp01(v);                                              // scan lift and wave: 0 flat .. 1 .. 2
export const depthOf = v => 0.55 + 0.4 * clamp01(v);                                    // feedback gain a step: 0.55 .. 0.75 .. 0.95
export const turnOf = v => { const x = clamp01(v); return (x <= 0.5 ? 24 * x : 12 + 36 * (x - 0.5)) * Math.PI / 180; };   // hue a copy: 0 .. 12° .. 30°
export const cameraOf = v => 2 * clamp01(v);                                            // drift: 0 still .. 1 .. 2
export const edgesOf = v => 2 * clamp01(v);                                             // the graph's extra edges a city: 0 route only .. 1 .. 2
export const CAM = { YAW: 9 * Math.PI / 180, PITCH: 6 * Math.PI / 180, DOLLY: 0.25 };   // the drift at camera 0.5

// ---------------------------------------------------------------- fixed steps of the clock's time
// the trails (60 a second) and the feedback (20 a second) advance on a fixed grid of the music's time (beats x 60 /
// bpm, in seconds): a step each time it passes a multiple of 1/hz. Every frame rate steps at the same places in the
// beat (at 120 fps half the frames take none), so the look is the same at 60 and 120 fps; a grid of the page's own t
// would sit at a different phase to the beat on each load (the clock starts on whichever frame Play lands on). At most 4 a frame: a long frame does not stack up passes. The floor allows 1e-6 of
// a step, since frame times in ms are not exact in binary (a step must not slip a frame at 59.99999...).
export const TRAIL_HZ = 60, FEED_HZ = 20, MAX_STEPS = 4, GRID_LAG = 1 / 60;
export function stepsDue(prev, t, hz) {   // prev: the last grid index (null at the start) -> [steps, index]
  // the grid sits 1/60 s after the beat: a step exactly on a beat line saw the beat's kick at 120 fps but not at 60
  // (the host hands it over on the frame after the line), and the feedback kept that difference for bars. 1/60 s is a
  // frame at both 60 and 120 fps, so the steps still fall on frames that both rates draw.
  const idx = Math.floor((t - GRID_LAG) * hz + 1e-6);
  if (prev === null || !Number.isFinite(prev)) return [1, idx];
  return [Math.max(0, Math.min(MAX_STEPS, idx - prev)), idx];
}
// one feedback step's numbers: the tunnel's zoom (< 1: the copy comes back smaller) and turn, from the kick's push
export const FEED = { ZOOM: 0.94, ZOOM_KICK: 0.03, TURN: 0.03, TURN_KICK: 0.06 };
export const feedStep = (kick, turnV, dir) => ({ zoom: FEED.ZOOM - FEED.ZOOM_KICK * Math.min(1, kick), turn: dir * (FEED.TURN + FEED.TURN_KICK * Math.min(1.5, turnV)) });

// ---------------------------------------------------------------- the world
// the unit square onto a 16:9 plane that fills the frame, each city at a seeded depth (the camera's drift shows it)
export const PLANE = [3.3, 1.75], DEPTH = 0.7, GRAPH_K = 6;
export function worldOf(p, i, seed) {
  const r = T.rng((seed * 7919 + i * 104729) >>> 0);
  return [(p[0] - 0.5) * PLANE[0], (0.5 - p[1]) * PLANE[1], (r() - 0.5) * DEPTH];
}
// the graph's pool: each city's GRAPH_K nearest among the first n, as edges i < j, each once
export function nearEdges(pts, n, k = GRAPH_K) {
  const set = new Set(), out = [];
  for (let i = 0; i < n; i++) {
    const near = [];
    for (let j = 0; j < n; j++) if (j !== i) near.push([Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]), j]);
    near.sort((a, b) => a[0] - b[0]);
    for (const [, j] of near.slice(0, k)) { const a = Math.min(i, j), b = Math.max(i, j), key = a * 1000 + b; if (!set.has(key)) { set.add(key); out.push([a, b]); } }
  }
  return out;
}
// the 2-opt moves that take a tour to its local optimum, in order (the drop plays them out over a bar)
export function untanglePlan(pts, tour) {
  const t = tour.slice(), moves = [];
  for (let k = 0; k < 4000; k++) { const m = T.best2opt(pts, t); if (!m) break; T.apply2opt(t, m.i, m.j); moves.push([m.i, m.j]); }
  return moves;
}
// the graph around the route: the pool ranked by a seeded hash of each edge, so an edge keeps its place when the
// city count changes or the knob turns (edges come and go at the end of the list, the rest stay put); graphEdges
// skips those the route is using now (they are the route's, drawn bright) and takes the next edgesOf(v) x n, so the
// count is what the knob says
export function graphPool(pts, n, seed) {
  const rank = ([a, b]) => T.rng(((seed * 48271) ^ (a * 69621 + b * 40503 + 11)) >>> 0)();
  return nearEdges(pts, n).map(e => [rank(e), e]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
}
export function graphEdges(pool, tour, perCity) {
  const n = tour.length, on = new Set();
  for (let k = 0; k < n; k++) { const a = tour[k], b = tour[(k + 1) % n]; on.add(Math.min(a, b) * 1000 + Math.max(a, b)); }
  const want = Math.round(perCity * n), out = [];
  for (const e of pool) { if (out.length >= want) break; if (!on.has(e[0] * 1000 + e[1])) out.push(e); }
  return out;
}
// each graph edge fades in and out over GRAPH_FADE beats (the route's swaps draw in over the same quarter beat): an
// edge that joins the route, leaves it, comes with the knob or a city, or belongs to the map that just went, never pops
export const GRAPH_FADE = 0.25;
export const crossings = (pts, tour) => T.countCrossings(pts, tour);

// ---------------------------------------------------------------- the stepper
export function createStepper(seed0 = 1) {
  let st;
  // keep: Play's reset (the host calls it, and ?capture=1 presses Play by itself) keeps the seed, the hold switch and
  // the presses not yet applied; only init starts from nothing
  function reset(seed, { keep = false } = {}) {
    const was = keep && st ? { seed: st.seed, hold: st.hold, pending: st.pending.slice() } : null;
    if (seed === undefined || seed === null) seed = was ? was.seed : seed0;
    st = { seed: Math.max(1, Math.round(+seed) || 1), map: 0, all: [], world: [], n: 0, tour: [], pool: [], poolKey: '', gv: new Map(), target: 0, perBeat: 1,
      lastBeat: null, lastBar: null, prevB: null, lastT: null, kick: 0, kicks: 0, kicksFromEnergy: 0, ePrev: 0, eAt: -1e9,
      plan: null, solved: false, fresh: [], lit: new Float64Array(200).fill(-1e9), trav: null, fade: null,
      override: null, hold: false, heldLead: 0, wt: [1, 0, 0], turnV: 0, dir: 1, accT: null, accF: null, clear: true, pending: [],
      tangles: 0, moves: 0, maps: 0, mapAsked: false, jumps: 0, leadAt: [] };
    newMap(0, citiesOf(0.5));
    st.fade = null;
    if (was) { st.hold = was.hold; st.pending = was.pending; }
  }
  function setHold(on) { st.hold = !!on; }   // the host's hold switch (HOST.set): at once, not queued
  const pts = () => st.all.slice(0, st.n);
  function newMap(beat, n) {
    if (st.n) st.fade = { world: st.world, tour: st.tour.slice(), n: st.n, beat };
    finishPlan();
    st.map++; st.maps++;
    const seed = st.seed + 13 * (st.map - 1);
    st.all = T.makeCities(200, seed, 0.05);
    st.world = st.all.map((p, i) => worldOf(p, i, seed));
    st.n = n; st.tour = T.nearestNeighbour(st.all.slice(0, n));   // a light tangle: it comes undone on the beat in the verse
    st.solved = false; st.fresh = []; st.lit.fill(-1e9); st.poolKey = ''; st.trav = null;
  }
  function tangle(beat) {   // a seeded random route through the same cities, then its untangling played over one bar
    finishPlan();
    const r = T.rng(st.seed * 31 + st.tangles * 977 + 5), t = [...Array(st.n).keys()];
    for (let i = t.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const x = t[i]; t[i] = t[j]; t[j] = x; }
    st.tour = t; st.solved = false; st.tangles++; st.fresh = [];
    st.plan = { at: beat, moves: untanglePlan(pts(), t), done: 0 };
  }
  function applyMove(i, j, beat) {
    const r = T.apply2opt(st.tour, i, j);
    for (const [a, b] of r.added) st.fresh.push({ a, b, beat });
    st.moves++;
  }
  function playPlan(b, bpb) {   // the moves due by now: a share of the plan for each share of the bar since the cut
    const P = st.plan; if (!P) return;
    const L = P.moves.length, due = Math.ceil(L * clamp01((b - P.at) / bpb));
    while (P.done < due) { const [i, j] = P.moves[P.done]; applyMove(i, j, P.at + bpb * P.done / L); P.done++; }   // each move at its own beat
    if (P.done >= P.moves.length) { st.plan = null; st.solved = true; }
  }
  function finishPlan() { if (st.plan) { const P = st.plan; while (P.done < P.moves.length) { const [i, j] = P.moves[P.done++]; T.apply2opt(st.tour, i, j); } st.plan = null; } }
  function swap(beat) {   // the route swaps on the beat: the best improving move, or nothing once solved
    const m = T.best2opt(pts(), st.tour);
    if (!m) { st.solved = true; return false; }
    applyMove(m.i, m.j, beat); return true;
  }
  // names: 'tangle' (now), 'map' (the next beat), 'effect' (the next effect until the next section line), 'hold-on' / 'hold-off'
  function press(name) { if (!['tangle', 'map', 'effect', 'hold-on', 'hold-off'].includes(name)) return false; st.pending.push(name); return true; }

  function step({ t, beats, bpb = 4, bpm = 120, controls: ctl = {}, now = 0, kicks, beatWeight, energy } = {}) {
    const tNow = Number.isFinite(t) ? t : now / 1000, b = Number.isFinite(beats) ? Math.max(0, beats) : 0;
    const B = Math.max(1, bpb | 0);
    const dt = st.lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, tNow - st.lastT)); st.lastT = tNow;
    let dB = st.prevB === null ? 0 : b - st.prevB;
    if (st.prevB !== null && !(dB >= 0 && dB <= 4)) {   // a clock jump: the old frames go; the map stays, a cut finishes
      st.clear = true; st.jumps++; st.lastBeat = Math.floor(b); st.lastBar = Math.floor(b / B); st.fresh = []; st.lit.fill(-1e9); st.fade = null; st.trav = null;
      finishPlan(); dB = 0;
    }
    st.prevB = b;
    const val = (k, d) => (Number.isFinite(ctl[k]) ? clamp01(ctl[k]) : d);
    const w = Number.isFinite(beatWeight) ? clamp01(beatWeight) : 1, E = energy || {};
    const gain = Math.max(0, Math.min(3, Number.isFinite(ctl.beatGain) ? ctl.beatGain : 1));
    const bars = b / B, beat = Math.floor(b), bar = Math.floor(bars), known = w >= NO_BEAT;
    if (typeof ctl.hold === 'boolean') st.hold = ctl.hold;

    // the lead before this frame's presses (next effect moves on from what is showing)
    const secLead = known ? effectOfBar(bars) : 0;
    for (const p of st.pending.splice(0)) {
      if (p === 'tangle') tangle(b);
      else if (p === 'map') st.mapAsked = true;
      else if (p === 'effect') st.override = { lead: ((st.override ? st.override.lead : st.hold ? st.heldLead : secLead) + 1) % 3 };
      else st.hold = p === 'hold-on';
    }

    // cities: the knob's value within two bars (the step a beat is set when the target moves)
    const want = citiesOf(val('cities', 0.5));
    if (want !== st.target) { st.target = want; st.perBeat = Math.max(1, Math.ceil(Math.abs(want - st.n) / (2 * B))); }

    // the bar line: a section's bar 0 brings a new map, bar 12 the cut (not when held, not with no section known);
    // a section line ends 'next effect'
    if (st.lastBar === null) st.lastBar = bar;
    if (bar !== st.lastBar) {
      st.lastBar = bar;
      const inSec = inSection(bar);
      if (st.override && isSectionLine(bar)) st.override = null;
      if (!st.hold && inSec === 0) newMap(b, st.n);
      else if (!st.hold && known && inSec === DROP_BAR) tangle(b);
    }
    // the beat: a new map asked for, else the city count, else a swap (not while a cut is coming undone)
    if (st.lastBeat === null) st.lastBeat = beat;
    if (beat !== st.lastBeat) {
      st.lastBeat = beat;
      if (st.mapAsked) { st.mapAsked = false; newMap(b, st.n); }
      else if (st.n !== st.target) {
        finishPlan();
        const k = Math.min(st.perBeat, Math.abs(st.target - st.n));
        for (let i = 0; i < k; i++) {
          if (st.n < st.target) { T.cheapestInsert(st.all, st.tour, st.n); st.n++; }
          else { const c = st.n - 1; st.tour = st.tour.filter(x => x !== c); st.n--; }
        }
        st.solved = false; st.fresh = [];
      } else if (!st.plan) swap(beat);   // stamped on the beat line, not the frame that crossed it
    }
    playPlan(b, B);
    st.fresh = st.fresh.filter(f => b - f.beat < 0.25 && f.a < st.n && f.b < st.n);
    if (st.fade && b - st.fade.beat >= 1) st.fade = null;

    // the kick: the clock's hits, or with no beat the music's own onsets
    // the host passes each hit's age (s since it sounded): the envelopes start at the hit, not at the frame that saw
    // it, so a kick looks the same at 60 and 120 fps
    st.kick *= Math.exp(-dt * 7);
    st.turnV *= Math.exp(-dt * 2.5);
    let hits = Array.isArray(kicks) ? kicks.map(a => (Number.isFinite(a) ? Math.max(0, Math.min(0.25, a)) : 0)) : dB > 0 && Math.floor(b) > Math.floor(b - dB) ? [0] : [], amp = w;
    const ek = Number.isFinite(E.kick) ? E.kick : 0;
    if (w < 0.6 && ek > 0.35 && ek > st.ePrev + 0.08 && tNow - st.eAt > 0.22) { hits = [0]; amp = 1 - w; st.eAt = tNow; st.kicksFromEnergy++; }
    st.ePrev += (ek - st.ePrev) * (1 - Math.exp(-dt * 12));
    if (hits.length && gain > 0) {
      st.kicks += hits.length;
      for (const age of hits) { st.kick = Math.max(st.kick, Math.min(1.6, gain) * amp * Math.exp(-age * 7)); st.turnV += 0.9 * Math.min(1.6, gain) * amp * Math.exp(-age * 2.5); }
    }
    if (inSection(bar) === DROP_BAR && dB > 0 && Math.floor(bars - dB / B) < bar) st.dir = (Math.floor(bar / SECTION_BARS) % 2) ? -1 : 1;   // the tunnel turns the other way each drop

    // the leading effect: 'next effect' until the section line, else hold's, else the section's (streaks with no beat)
    const lead = st.override ? st.override.lead : st.hold ? st.heldLead : secLead;
    // the lead at the middle of each of the first 64 bars, for QA: the box reads its values once, at the end of a run
    // (some 24 s of clock in), so a check of what led in the verse reads this record, not the lead at that moment
    if (bar >= 0 && bar < 64 && bars - bar >= 0.5 && st.leadAt[bar] === undefined) st.leadAt[bar] = EFFECTS[lead];
    st.heldLead = lead;
    // one bar to cross-fade, timed in beats (linear: the weights always sum to 1)
    const r = dB / B;
    for (let i = 0; i < 3; i++) { const tgt = i === lead ? 1 : 0; st.wt[i] = st.wt[i] < tgt ? Math.min(tgt, st.wt[i] + r) : Math.max(tgt, st.wt[i] - r); }
    const wt = st.wt.slice();

    // the traveller: one lap a bar along the route's length; every city it passes lights up
    const P = st.world, n = st.n, tour = st.tour, cum = new Float64Array(n + 1);
    for (let k = 0; k < n; k++) { const a = P[tour[k]], c = P[tour[(k + 1) % n]]; cum[k + 1] = cum[k] + Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]); }
    const u = ((bars % 1) + 1) % 1, s = u * cum[n];
    let ki = 0; while (ki < n - 1 && cum[ki + 1] <= s) ki++;
    const f = cum[ki + 1] > cum[ki] ? (s - cum[ki]) / (cum[ki + 1] - cum[ki]) : 0;
    // each city lit at the beat the traveller reaches it (exact, not the frame's beat: the same at any frame rate)
    const at = k => (Math.floor(bars) + cum[k] / cum[n]) * B;
    if (st.trav !== null && st.trav <= ki) for (let k = st.trav + 1; k <= ki; k++) st.lit[tour[k]] = at(k);
    else st.lit[tour[ki]] = at(ki);
    st.trav = ki;

    // the passes' steps, on t
    const mt = b * 60 / (bpm > 0 ? bpm : 120);   // the music's time, s
    let stepsT, stepsF; [stepsT, st.accT] = stepsDue(st.accT, mt, TRAIL_HZ); [stepsF, st.accF] = stepsDue(st.accF, mt, FEED_HZ);
    if (st.clear) stepsT = stepsF = 0;   // a jump restarts the grid where it lands, with no steps to catch up
    const clear = st.clear; st.clear = false;
    if (st.poolKey !== `${st.map}:${st.n}`) { st.pool = graphPool(st.all, st.n, st.seed + 13 * (st.map - 1)); st.poolKey = `${st.map}:${st.n}`; }
    const camA = cameraOf(val('camera', 0.5)), bend = bendOf(val('bend', 0.5)), graph = graphEdges(st.pool, st.tour, edgesOf(val('edges', 0.5)));
    // the drawn graph: every edge with its fade (v 0..1) and its place in the tour (u, for the route's hue at its
    // first city), keyed by map so the old map's edges fade out where they were while the new map's fade in
    const step01 = clear ? 1 : dB / GRAPH_FADE, place = new Int32Array(n), wanted = new Set();
    for (let k = 0; k < n; k++) place[tour[k]] = k;
    for (const [a, c] of graph) {
      const key = st.map * 1e6 + a * 1000 + c; wanted.add(key);
      let e = st.gv.get(key);
      if (!e) { e = { a, b: c, p: P[a], q: P[c], v: 0, u: 0 }; st.gv.set(key, e); }
      e.u = place[a] / n; e.v = Math.min(1, e.v + step01);
    }
    for (const [key, e] of st.gv) if (!wanted.has(key)) { e.v -= step01; if (e.v <= 0) st.gv.delete(key); }
    const graphDrawn = [...st.gv.values()];
    return {
      b, bars, bar, dt, w, gain, n, tour, world: P, graph, graphDrawn, fade: st.fade, fresh: st.fresh, lit: st.lit, kick: st.kick,
      traveller: { k: ki, f }, wt, lead, build: buildOf(bars), stepsT, stepsF, clear, map: st.map,
      streakTau: streakOf(val('streak', 0.5)), bend: bend * (0.35 + 0.65 * (lead === 1 && known && !st.override ? buildOf(bars) : 1)),
      fbGain: depthOf(val('depth', 0.5)), feed: feedStep(st.kick, st.turnV, st.dir), hueStep: turnOf(val('colour', 0.5)),
      cam: { yaw: camA * CAM.YAW * Math.sin(bars * 2 * Math.PI / 16), pitch: camA * CAM.PITCH * Math.sin(bars * 2 * Math.PI / 11 + 1), dolly: camA * CAM.DOLLY * Math.sin(bars * 2 * Math.PI / 23) },
      hue0: 0.55 + 0.06 * Math.sin(bars * 0.2), flow: b * 0.04,
      metrics: { n, target: st.target, solved: st.solved, untangling: !!st.plan, moves: st.moves, tangles: st.tangles, maps: st.maps, kicks: st.kicks,
        kicksFromEnergy: st.kicksFromEnergy, lead: EFFECTS[lead], wt, hold: st.hold, override: st.override ? EFFECTS[st.override.lead] : null, jumps: st.jumps, leadAt: st.leadAt,
        graph: graph.length, known, kick: st.kick, beat: { g: gain } },   // beat: read by the host as __qa.beat
    };
  }
  reset(seed0);
  return { step, press, reset, setHold, get state() { return st; } };
}
