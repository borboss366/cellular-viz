// Scan to bodies (docs/CELLULAR_VIZ_BRIEF_BODIES_INPUT.md, stage 3's first steps, without the device; 52's PR 3): one
// lidar scan at a time -> the people in it, as tracks in the sensor's metres -> a `bodies` message (host/bodies.js).
// Pure and runnable in node: it reads no device and opens nothing. The bridge that will feed it scans from the device,
// its calibration and where the device sits are not here.
//
// A scan: { t (s), mm: [n distances in mm, 0 = no return] }, beam i at ANGLE0 + STEP * i degrees (the C1's shape: 500
// beams of 0.72 deg from -180, 10 scans a second, 12 m); x = d cos a, y = d sin a.
// The steps (SCAN holds their numbers):
//   1. the empty room: per beam, the BG_Q quantile of its last BG_N returns (a person passing hides a beam only for a
//      moment, so the quantile stays on the wall); nothing is foreground until BG_MIN scans have been seen
//   2. foreground: a return at least NEAR m closer than that beam's room, inside MIN_R..MAX_R
//   3. blobs: neighbouring foreground beams whose points are under GAP m apart; a blob WIDE_MIN..WIDE_MAX m across is a
//      body candidate (a leg, a torso). Its place: the mean of its points pushed away from the sensor by half its width,
//      at most DEEP m (the lidar sees a body's near side, not its middle). Two candidates each under LEG m wide and
//      under MERGE m apart are one body (two legs); wider ones are never merged, so two people side by side stay two
//   4. tracks: each candidate goes to the nearest track it can have reached, confirmed tracks first (GATE m plus the track's speed times the
//      time), else starts a new one; a track is confirmed after HITS hits and dropped after LOST s unseen, or HIDDEN s
//      while something nearer stands on the beam to where it should be (one person in another's shadow) or its blob is
//      one another track took (two people as one blob: that track then keeps its velocity); its velocity
//      is smoothed (VEL, a share per reading). Only confirmed tracks are reported, each with its own k
//   createScanTracker(opts?) -> { scan(s) -> [{ k, x, y, vx, vy, r, age }] (metres, m/s), view }
//   toBodies(tracks, t, area, id?) -> a bodies message: `area` = { x0, x1, y0, y1 } in the sensor's metres, required
//     (no default: which part of the room is the picture is the calibration's to say); x0..x1 -> -1..1, y0..y1 -> 0..1
//     (the distance from the wall). A track outside the area is left out.
export const BEAMS = 500, ANGLE0 = -180, STEP = 0.72;
export const SCAN = { BG_N: 100, BG_Q: 0.8, BG_MIN: 10, BG_EVERY: 5, NEAR: 0.3, MIN_R: 0.15, MAX_R: 12, GAP: 0.25, WIDE_MIN: 0.05, WIDE_MAX: 0.9, LEG: 0.25, MERGE: 0.6, DEEP: 0.2, GATE: 0.45, HITS: 3, LOST: 0.5, HIDDEN: 1.5, VEL: 0.35 };

const rad = i => (ANGLE0 + STEP * i) * Math.PI / 180;
export const beamXY = (i, d) => [d * Math.cos(rad(i)), d * Math.sin(rad(i))];

export function createScanTracker(opts = {}) {
  const P = { ...SCAN, ...opts };
  let ring = null, room = null, seen = 0, tracks = [], nextK = 1;
  const view = { scans: 0, candidates: 0, started: 0, confirmed: 0, dropped: 0, bad: 0 };

  function learn(mm) {
    const n = mm.length;
    if (!ring) { ring = Array.from({ length: n }, () => []); room = new Float64Array(n).fill(Infinity); }
    for (let i = 0; i < n; i++) { const d = mm[i] / 1000; if (d >= P.MIN_R && d <= P.MAX_R) { const r = ring[i]; r.push(d); if (r.length > P.BG_N) r.shift(); } }
    if (seen % P.BG_EVERY === 0 || seen < P.BG_MIN) {
      for (let i = 0; i < n; i++) { const r = ring[i]; if (r.length < 3) { room[i] = Infinity; continue; } const s = [...r].sort((a, b) => a - b); room[i] = s[Math.min(s.length - 1, Math.floor(P.BG_Q * s.length))]; }
    }
  }
  function blobs(mm) {
    const n = mm.length, out = [];
    let cur = null;
    const close = () => { if (cur && cur.pts.length) out.push(cur); cur = null; };
    for (let j = 0; j <= n; j++) {
      const i = j % n, d = mm[i] / 1000;   // one past the end: the circle closes (a blob across -180/180 is split, rarely)
      const fg = j < n && d >= P.MIN_R && d <= P.MAX_R && d < room[i] - P.NEAR;
      if (!fg) { close(); continue; }
      const p = beamXY(i, d);
      if (cur) { const q = cur.pts[cur.pts.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) > P.GAP) close(); }
      if (!cur) cur = { pts: [] };
      cur.pts.push(p);
    }
    close();
    const cands = [];
    for (const b of out) {
      const a = b.pts[0], z = b.pts[b.pts.length - 1], wide = Math.hypot(a[0] - z[0], a[1] - z[1]);
      if (wide < P.WIDE_MIN || wide > P.WIDE_MAX) continue;
      const mx = b.pts.reduce((s, p) => s + p[0], 0) / b.pts.length, my = b.pts.reduce((s, p) => s + p[1], 0) / b.pts.length;
      const r = Math.hypot(mx, my) || 1, push = Math.min(P.DEEP, wide / 2);
      cands.push({ x: mx + mx / r * push, y: my + my / r * push, w: Math.max(wide, 0.1), n: 1 });
    }
    // two legs are one body: merge candidates under MERGE apart, nearest first
    for (let again = true; again;) {
      again = false;
      for (let a = 0; a < cands.length && !again; a++) for (let b = a + 1; b < cands.length && !again; b++) {
        const A = cands[a], B = cands[b];
        if (A.w < P.LEG && B.w < P.LEG && A.n === 1 && B.n === 1 && Math.hypot(A.x - B.x, A.y - B.y) < P.MERGE) {
          const n = A.n + B.n; cands[a] = { x: (A.x * A.n + B.x * B.n) / n, y: (A.y * A.n + B.y * B.n) / n, w: Math.max(A.w, B.w, Math.hypot(A.x - B.x, A.y - B.y)), n };
          cands.splice(b, 1); again = true;
        }
      }
    }
    return cands;
  }
  function scan(s) {
    if (!s || !Number.isFinite(s.t) || !Array.isArray(s.mm) || !s.mm.length || !s.mm.every(Number.isFinite)) { view.bad++; return report(s && s.t); }
    view.scans++; seen++;
    learn(s.mm);
    if (seen < P.BG_MIN) return report(s.t);
    const cands = blobs(s.mm); view.candidates += cands.length;
    // nearest pairs first, each track and candidate used once
    const pairs = [];
    for (let ti = 0; ti < tracks.length; ti++) {
      const T = tracks[ti], dt = s.t - T.t, gate = P.GATE + Math.hypot(T.vx, T.vy) * Math.max(0, dt);
      const px = T.x + T.vx * dt, py = T.y + T.vy * dt;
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
    // have been one already taken, is hidden there, and the track that took it goes on along its own way at its own
    // velocity (the blob's middle is neither person's), so both keep their ways through the crossing
    const shared = new Set();
    for (let ti = 0; ti < tracks.length; ti++) {
      const T = tracks[ti]; if (usedT.has(ti) || !T.k) continue;
      const dt = s.t - T.t, px = T.x + T.vx * dt, py = T.y + T.vy * dt;
      for (const [tj, ci] of match) if (tracks[tj].k && Math.hypot(cands[ci].x - px, cands[ci].y - py) < P.GATE) { T.merged = true; shared.add(tj); }
    }
    for (const [ti, ci] of match) {
      const T = tracks[ti], C = cands[ci], dt = Math.max(1e-3, s.t - T.t);
      let x = C.x, y = C.y;
      if (shared.has(ti)) { x = T.x + T.vx * dt; y = T.y + T.vy * dt; }   // it goes on where it was going
      else { const vx = (C.x - T.x) / dt, vy = (C.y - T.y) / dt; T.vx += (vx - T.vx) * P.VEL; T.vy += (vy - T.vy) * P.VEL; }
      Object.assign(T, { x, y, r: C.w / 2, t: s.t, hits: T.hits + 1, hidden: false, merged: false });
      if (!T.k && T.hits >= P.HITS) { T.k = nextK++; view.confirmed++; }
    }
    for (let ci = 0; ci < cands.length; ci++) if (!usedC.has(ci)) { const C = cands[ci]; tracks.push({ k: 0, x: C.x, y: C.y, vx: 0, vy: 0, r: C.w / 2, t: s.t, t0: s.t, hits: 1 }); view.started++; }
    // a confirmed track not seen this scan: is it in a shadow? (the beam to where it should be returns nearer)
    for (let ti = 0; ti < tracks.length; ti++) {
      const T = tracks[ti]; if (usedT.has(ti) || !T.k) continue;
      const dt = s.t - T.t, px = T.x + T.vx * dt, py = T.y + T.vy * dt, n = s.mm.length;
      const i = ((Math.round((Math.atan2(py, px) * 180 / Math.PI - ANGLE0) / STEP) % n) + n) % n, d = s.mm[i] / 1000;
      T.hidden = T.merged || (d >= P.MIN_R && d < Math.hypot(px, py) - P.NEAR);
    }
    const keep = [];
    for (const T of tracks) { if (s.t - T.t > (T.hidden ? P.HIDDEN : P.LOST)) { if (T.k) view.dropped++; } else keep.push(T); }
    tracks = keep;
    return report(s.t);
  }
  const report = t => tracks.filter(T => T.k && T.t === t).map(T => ({ k: T.k, x: T.x, y: T.y, vx: T.vx, vy: T.vy, r: T.r, age: T.t - T.t0 }));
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
