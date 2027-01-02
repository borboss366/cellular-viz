// Scan to bodies (docs/CELLULAR_VIZ_BRIEF_BODIES_INPUT.md, stage 3's first steps, without the device; 52's PR 3): one
// lidar scan at a time -> the people in it, as tracks in the sensor's metres -> a `bodies` message (host/bodies.js).
// Pure and runnable in node: it reads no device and opens nothing. The bridge that will feed it scans from the device,
// its calibration and where the device sits are not here.
//
// A scan: { t (s), mm: [n distances in mm, 0 = no return] }, beam i at ANGLE0 + STEP * i degrees (the C1's shape: 500
// beams of 0.72 deg from -180, 10 scans a second, 12 m); x = d cos a, y = d sin a.
// The steps (SCAN holds their numbers):
//   1. the empty room: per beam, its last BG_N readings, a missing return or one past MAX_R kept as open. A beam open in
//      OPEN (0.9) or more of them has no wall (a doorway: its room stays open, so a person passing there is seen and never
//      learnt as the room); otherwise its room is the BG_Q quantile of its returns (a person passing hides a beam only
//      for a moment, so the quantile stays on the wall). Nothing is foreground until BG_MIN scans have been seen
//   2. foreground: a return at least NEAR m closer than that beam's room, inside MIN_R..MAX_R
//   3. blobs: neighbouring foreground beams whose points are under GAP m apart, read round the whole circle (a blob may
//      cross -180/180 deg); up to SKIP missing returns inside a blob are bridged (a dropped beam does not split a
//      person). A blob WIDE_MIN..WIDE_MAX m across is a body candidate (a leg, a torso). Its place: the mean of its
//      points pushed away from the sensor by half its width, at most DEEP m (the lidar sees a body's near side, not its
//      middle). Two candidates each under LEG m wide and under MERGE m apart are one body (two legs), nearest pairs
//      first, each candidate once; wider ones are never merged, so two people side by side stay two
//   4. tracks: each candidate goes to the nearest track whose predicted place (by its velocity) is within GATE m, the
//      gate growing by GROW m a second while the track is unseen, to GATE_MAX; confirmed tracks first, else it starts a
//      new one. A track is confirmed after HITS hits and dropped after LOST s unseen, or HIDDEN s while something nearer
//      stands on the beam to where it should be (one person in another's shadow) or its blob is one another track took
//      (two people as one blob: that track then goes on at its own velocity). Place and velocity are smoothed (an
//      alpha-beta filter: a reading moves the place by POS of its error and the velocity by VEL of it a second). Only
//      confirmed tracks are reported, each with its own k
//   A bad scan (not a scan, another number of beams than the first, a value that is not a distance) or one whose t is
//   not at least MIN_DT s after the last scan's is counted (view.bad, view.stale) and gives no bodies. Tracks unseen
//   too long are dropped before a scan's blobs are matched, so after a gap in the scans nobody comes back with an old k.
//   createScanTracker(opts?) -> { scan(s) -> [{ k, x, y, vx, vy, r, age }] (metres, m/s), view }; opts.room: a fixed
//     room (metres per beam, Infinity = open, as learnRoom(scans) gives), never learnt again: step 1 is skipped
//   learnRoom(scans, opts?) -> the room of those scans by step 1's rule, all of them at once
//   toBodies(tracks, t, area, id?) -> a bodies message: `area` = { x0, x1, y0, y1 } in the sensor's metres, required
//     (no default: which part of the room is the picture is the calibration's to say); x0..x1 -> -1..1, y0..y1 -> 0..1
//     (the distance from the wall). A track outside the area is left out.
export const BEAMS = 500, ANGLE0 = -180, STEP = 0.72;
export const SCAN = { BG_N: 100, BG_Q: 0.8, BG_MIN: 10, BG_EVERY: 5, NEAR: 0.3, MIN_R: 0.15, MAX_R: 12, GAP: 0.25, SKIP: 2, WIDE_MIN: 0.05, WIDE_MAX: 0.9, LEG: 0.25, MERGE: 0.6, DEEP: 0.2, GATE: 0.6, GROW: 0.5, GATE_MAX: 1, OPEN: 0.9, HITS: 3, LOST: 0.6, HIDDEN: 1.5, POS: 0.8, VEL: 0.35, MIN_DT: 0.004 };

const rad = i => (ANGLE0 + STEP * i) * Math.PI / 180;
export const beamXY = (i, d) => [d * Math.cos(rad(i)), d * Math.sin(rad(i))];

// one beam's room from its readings (metres, Infinity = open): mostly open or under 3 returns is no wall there; else the
// BG_Q quantile of its returns
export function wallOf(r, P = SCAN) {
  const w = r.filter(Number.isFinite);
  if (w.length < 3 || r.length - w.length >= r.length * P.OPEN) return Infinity;
  const s = w.sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(P.BG_Q * s.length))];
}
// a room learnt once from a list of scans (the same rule as the tracker's own, over all of them), for opts.room
export function learnRoom(scans, opts = {}) {
  const P = { ...SCAN, ...opts }, n = scans[0]?.mm?.length || 0, ring = Array.from({ length: n }, () => []);
  for (const s of scans) { if (!Array.isArray(s?.mm) || s.mm.length !== n) continue; for (let i = 0; i < n; i++) { const d = s.mm[i] / 1000; if (s.mm[i] !== 0 && d < P.MIN_R) continue; ring[i].push(s.mm[i] === 0 || d > P.MAX_R ? Infinity : d); } }
  return Float64Array.from(ring, r => wallOf(r, P));
}

export function createScanTracker(opts = {}) {
  const P = { ...SCAN, ...opts };
  // opts.room (metres per beam, Infinity = open): a room given once and never learnt again (lidar/home.mjs)
  const fixed = opts.room ? Float64Array.from(opts.room) : null;
  let ring = null, room = fixed, seen = 0, tracks = [], nextK = 1, beams = fixed ? fixed.length : 0, lastT = -Infinity;
  const view = { scans: 0, candidates: 0, started: 0, confirmed: 0, dropped: 0, bad: 0, stale: 0 };

  function learn(mm) {
    const n = mm.length;
    if (!ring) { ring = Array.from({ length: n }, () => []); room = new Float64Array(n).fill(Infinity); }
    for (let i = 0; i < n; i++) {
      const d = mm[i] / 1000;
      if (mm[i] !== 0 && d < P.MIN_R) continue;   // too near to tell: neither wall nor open
      const r = ring[i]; r.push(mm[i] === 0 || d > P.MAX_R ? Infinity : d); if (r.length > P.BG_N) r.shift();
    }
    if (seen % P.BG_EVERY === 0 || seen < P.BG_MIN) for (let i = 0; i < n; i++) room[i] = wallOf(ring[i], P);
  }
  function blobs(mm) {
    const n = mm.length, out = [], d = i => mm[i] / 1000;
    const fg = i => mm[i] !== 0 && d(i) >= P.MIN_R && d(i) <= P.MAX_R && d(i) < room[i] - P.NEAR;
    // start just after a beam that is a real return and not foreground, so a blob across the seam is read whole
    let s0 = 0; for (let i = 0; i < n; i++) if (mm[i] !== 0 && !fg(i)) { s0 = (i + 1) % n; break; }
    let cur = null, miss = 0;
    const close = () => { if (cur) out.push(cur); cur = null; miss = 0; };
    for (let j = 0; j < n; j++) {
      const i = (s0 + j) % n;
      if (mm[i] === 0) { if (cur && ++miss > P.SKIP) close(); continue; }   // a missing return: bridged, a few at most
      if (!fg(i)) { close(); continue; }
      const p = beamXY(i, d(i));
      if (cur) { const q = cur.pts[cur.pts.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) > P.GAP) close(); }
      if (!cur) cur = { pts: [] };
      cur.pts.push(p); miss = 0;
    }
    close();
    const cands = [];
    for (const b of out) {
      const a = b.pts[0], z = b.pts[b.pts.length - 1], wide = Math.hypot(a[0] - z[0], a[1] - z[1]);
      if (wide < P.WIDE_MIN || wide > P.WIDE_MAX) continue;
      const mx = b.pts.reduce((s, p) => s + p[0], 0) / b.pts.length, my = b.pts.reduce((s, p) => s + p[1], 0) / b.pts.length;
      const r = Math.hypot(mx, my) || 1, push = Math.min(P.DEEP, wide / 2);
      cands.push({ x: mx + mx / r * push, y: my + my / r * push, w: Math.max(wide, 0.1) });
    }
    // two legs are one body: leg-sized candidates under MERGE apart, nearest pairs first, each candidate once
    const legPairs = [];
    for (let a = 0; a < cands.length; a++) for (let b = a + 1; b < cands.length; b++) {
      const A = cands[a], B = cands[b], dd = Math.hypot(A.x - B.x, A.y - B.y);
      if (A.w < P.LEG && B.w < P.LEG && dd < P.MERGE) legPairs.push([dd, a, b]);
    }
    legPairs.sort((p, q) => p[0] - q[0]);
    const used = new Set(), merged = [];
    for (const [dd, a, b] of legPairs) {
      if (used.has(a) || used.has(b)) continue;
      used.add(a); used.add(b);
      const A = cands[a], B = cands[b];
      merged.push({ x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, w: Math.max(A.w, B.w, dd) });
    }
    return [...cands.filter((_, i) => !used.has(i)), ...merged];
  }
  function prune(t) {
    const keep = [];
    for (const T of tracks) { if (t - T.t > (T.hidden ? P.HIDDEN : P.LOST) + 1e-6) { if (T.k) view.dropped++; } else keep.push(T); }
    tracks = keep;
  }
  const predict = (T, t) => { const dt = t - T.t; return [T.x + T.vx * dt, T.y + T.vy * dt, dt]; };
  function scan(s) {
    if (!s || !Number.isFinite(s.t) || !Array.isArray(s.mm) || !s.mm.length || (beams && s.mm.length !== beams) || !s.mm.every(v => Number.isFinite(v) && v >= 0)) { view.bad++; return []; }
    if (!(s.t - lastT >= P.MIN_DT)) { view.stale++; return []; }   // the same scan again, one out of order, or one too soon to give a speed
    beams = s.mm.length; lastT = s.t;
    view.scans++; seen++;
    if (!fixed) { learn(s.mm); if (seen < P.BG_MIN) return []; }
    prune(s.t);   // a track unseen too long is gone before it can match (after a gap in the scans too)
    const cands = blobs(s.mm); view.candidates += cands.length;
    const pairs = [];
    for (let ti = 0; ti < tracks.length; ti++) {
      const T = tracks[ti], [px, py, dt] = predict(T, s.t), gate = Math.min(P.GATE_MAX, P.GATE + P.GROW * Math.max(0, dt - 0.1));
      for (let ci = 0; ci < cands.length; ci++) { const d = Math.hypot(cands[ci].x - px, cands[ci].y - py); if (d < gate) pairs.push([d, ti, ci]); }
    }
    // confirmed tracks first, nearest pairs first: a track still on trial never takes a known person's blob
    pairs.sort((a, b) => (tracks[b[1]].k ? 1 : 0) - (tracks[a[1]].k ? 1 : 0) || a[0] - b[0]);
    const usedT = new Set(), usedC = new Set(), match = [];
    for (const [, ti, ci] of pairs) {
      if (usedT.has(ti) || usedC.has(ci)) continue;
      usedT.add(ti); usedC.add(ci); match.push([ti, ci]);
    }
    // two people as one blob (one behind or beside the other): a confirmed track left without a blob, whose blob would
    // have been one already taken, is hidden there for this scan, and the track that took it goes on along its own way
    // at its own velocity (the blob's middle is neither person's), so both keep their ways through the crossing
    const shared = new Set();
    for (let ti = 0; ti < tracks.length; ti++) {
      const T = tracks[ti]; if (usedT.has(ti) || !T.k) continue;
      const [px, py] = predict(T, s.t);
      T.merged = false;
      for (const [tj, ci] of match) if (tracks[tj].k && Math.hypot(cands[ci].x - px, cands[ci].y - py) < P.GATE) { T.merged = true; shared.add(tj); }
    }
    for (const [ti, ci] of match) {
      const T = tracks[ti], C = cands[ci], [px, py, dt] = predict(T, s.t);
      let x = px, y = py;
      if (!shared.has(ti)) { const ex = C.x - px, ey = C.y - py; x = px + P.POS * ex; y = py + P.POS * ey; T.vx += P.VEL * ex / dt; T.vy += P.VEL * ey / dt; }
      Object.assign(T, { x, y, r: C.w / 2, t: s.t, hits: T.hits + 1, hidden: false, merged: false });
      if (!T.k && T.hits >= P.HITS) { T.k = nextK++; view.confirmed++; }
    }
    for (let ci = 0; ci < cands.length; ci++) if (!usedC.has(ci)) { const C = cands[ci]; tracks.push({ k: 0, x: C.x, y: C.y, vx: 0, vy: 0, r: C.w / 2, t: s.t, t0: s.t, hits: 1 }); view.started++; }
    // a confirmed track not seen this scan: is it in a shadow? (the beam to where it should be returns nearer)
    for (let ti = 0; ti < tracks.length; ti++) {
      const T = tracks[ti]; if (usedT.has(ti) || !T.k || T.t === s.t) continue;
      const [px, py] = predict(T, s.t), n = s.mm.length;
      const i = ((Math.round((Math.atan2(py, px) * 180 / Math.PI - ANGLE0) / STEP) % n) + n) % n, d = s.mm[i] / 1000;
      T.hidden = T.merged || (s.mm[i] !== 0 && d >= P.MIN_R && d < Math.hypot(px, py) - P.NEAR);
    }
    prune(s.t);
    return tracks.filter(T => T.k && T.t === s.t).map(T => ({ k: T.k, x: T.x, y: T.y, vx: T.vx, vy: T.vy, r: T.r, age: T.t - T.t0 }));
  }
  return { scan, view };
}

export function toBodies(tracks, t, area, id = 'lidar') {
  if (!area || ![area.x0, area.x1, area.y0, area.y1].every(Number.isFinite) || area.x1 === area.x0 || area.y1 === area.y0) throw new Error('toBodies: an area { x0, x1, y0, y1 } in metres is needed (no default)');
  const sx = 2 / (area.x1 - area.x0), sy = 1 / (area.y1 - area.y0), bodies = [];
  for (const T of tracks) {
    const x = (T.x - area.x0) * sx - 1, y = (T.y - area.y0) * sy;
    if (!(x >= -1 && x <= 1 && y >= 0 && y <= 1)) continue;
    bodies.push({ k: T.k, x, y, vx: T.vx * sx, vy: T.vy * sy, r: Math.abs(T.r * sx), age: T.age });
  }
  return { type: 'bodies', v: 1, id, t: Math.round(t * 1000), bodies: bodies.slice(0, 32) };
}
