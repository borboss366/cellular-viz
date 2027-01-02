// How close and how on the beat a player copies a move. Pure functions, no camera and no page. Plain ASCII only.
//   poseFromLine(line, person?) -> { t, k, j } | null     one picture of the camera window, as a mirror picture
//   createTrack() -> { add(pose), at(t) }                 angles over time; a flip of one picture is voted out, a gap stays a gap
//   fit(track, move, from, to, start, opt) -> { err, shape, lag, seen, effort }   the best fit of a stretch of beats
//   beatMark(...) -> { mark: 'great'|'good'|'miss'|'unseen', score, lag, ... }    one beat of the game
//   findStart(track, parts, from, to) -> when a recorded take's script began
import { joints, poseAt } from './moves.js';

export const BPM = 120, BEAT = 60 / BPM;
// the window's 19 joints (Apple Vision); LINE says where each stands. left is the dancer's own left = the mirror's left
export const LINE = { nose: 0, sl: 6, sr: 7, el: 8, er: 9, wl: 10, wr: 11, hl: 13, hr: 14, kl: 15, kr: 16, fl: 17, fr: 18 };
export const SURE = 300;
export const SET = {
  FULL: 20, NONE: 60,          // degrees off: full marks, no marks
  GREAT: 0.08, GOOD: 0.16,     // s off the beat
  GREAT_AT: 0.72, GOOD_AT: 0.5, // score a beat needs
  EFFORT: 0.85,                // share of the teacher's movement that is enough
  LOOSE: 25,                   // degrees a resting part may swing before it costs
  SEEN: 0.4,                   // share of the move that must be seen, or the beat is not counted
  LAG: 0.34, STEP: 1 / 60,     // s, how far the timing is searched
  HZ: 30,
};
const DEG = 180 / Math.PI, clip = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), wrap = a => ((a + 180) % 360 + 360) % 360 - 180;
// what is compared. Arms: 4 angles. Legs: a lifted knee points at the camera and its angle means little, so how high
// one foot is over the other and how wide they stand; both in "degrees", so that one scale fits all
export const PARTS = ['ua', 'ub', 'fa', 'fb', 'lift', 'wide'];
const FOOT = 75, WIDE = 60;
const ang = (a, b, s) => (a && b ? Math.atan2(s * (b[0] - a[0]), a[1] - b[1]) * DEG : null);

export function poseFromLine(d, person = null) {
  if (!d || !Number.isFinite(d.t) || !Array.isArray(d.p)) return null;
  const all = d.p.filter(a => Array.isArray(a) && a.length >= 78 && a[0] > 0);
  const a = person === null ? all.sort((x, y) => x[1] - y[1])[0] : all.find(q => q[0] === person);
  if (!a) return null;
  const j = {};
  for (const [n, i] of Object.entries(LINE)) { const c = a[5 + 4 * i]; if (c > SURE) j[n] = [320 - a[2 + 4 * i] / 10, 288 - a[3 + 4 * i] / 10]; }
  return { t: Number.isFinite(d.capture) ? d.capture / 1000 : d.t, k: a[0], j };
}

// joints (x right, y up, any unit) -> the compared parts; null where a joint is missing
export function partsOf(j) {
  const mid = (a, b) => (a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : null), s = mid(j.sl, j.sr), h = mid(j.hl, j.hr);
  const body = s && h ? Math.hypot(s[0] - h[0], s[1] - h[1]) : 0, feet = body > 0 && j.fl && j.fr;
  return {
    ua: ang(j.sl, j.el, -1), ub: ang(j.sr, j.er, 1), fa: ang(j.el, j.wl, -1), fb: ang(j.er, j.wr, 1),
    lift: feet ? clip((j.fl[1] - j.fr[1]) / body, -1, 1) * FOOT : null,
    wide: feet ? clip((j.fr[0] - j.fl[0]) / body, 0, 2.5) * WIDE : null,
  };
}

export function createTrack() {
  const t = [], raw = [], v = [];
  const median = (i, p) => {   // of three pictures, on the circle
    const c = raw[i][p]; if (c === null) return null;
    const a = i ? raw[i - 1][p] : null, b = i + 1 < raw.length ? raw[i + 1][p] : null;
    if (a === null || b === null) return c;
    const x = wrap(a - c), y = wrap(b - c); return x > 0 && y > 0 ? wrap(c + Math.min(x, y)) : x < 0 && y < 0 ? wrap(c + Math.max(x, y)) : c;
  };
  return { t, v, add(p) {
    if (!p || (t.length && p.t - t[t.length - 1] < 0.004)) return;
    t.push(p.t); raw.push(partsOf(p.j)); v.push(null);
    for (const i of [t.length - 2, t.length - 1]) if (i >= 0) { v[i] = {}; for (const q of PARTS) v[i][q] = median(i, q); }
  }, range(a, b) {
    let lo = 0, hi = t.length; while (lo < hi) { const m = (lo + hi) >> 1; if (t[m] < a) lo = m + 1; else hi = m; }
    const out = []; for (let i = lo; i < t.length && t[i] < b; i++) out.push(i); return out;
  } };
}

// the teacher, as the compared parts, from a table
const tables = new Map(), FINE = 30;
export function teacher(move) {
  if (tables.has(move)) return tables.get(move);
  const n = move.beats.length * FINE, row = Array.from({ length: n }, (_, i) => partsOf(joints(poseAt(move, i / FINE)))), w = {}, sd = {};
  for (const p of PARTS) {   // a part that does not move in this move says less
    let c = 0, s = 0; for (const r of row) { c += Math.cos(r[p] / DEG); s += Math.sin(r[p] / DEG); }
    const m = Math.atan2(s, c) * DEG; sd[p] = Math.sqrt(row.reduce((a, r) => a + wrap(r[p] - m) ** 2, 0) / n); w[p] = sd[p] > 12 ? 1 : 0.2;
  }
  const T = { w, sd, at: b => row[((Math.round(b * FINE) % n) + n) % n] }; tables.set(move, T); return T;
}
export const close = e => clip((SET.NONE - Math.abs(e)) / (SET.NONE - SET.FULL));

// the stretch of beats [from, to) of a part that began at time `start`: shift the player until it fits best
export function fit(track, move, from, to, start, { lag = SET.LAG, mid = 0 } = {}) {
  const T = teacher(move), A = start + from * BEAT + mid, B = start + to * BEAT + mid, idx = track.range(A, B), all = Math.max(1, (B - A) * SET.HZ);
  let wsum = 0; for (const p of PARTS) wsum += T.w[p];
  let seen = 0; for (const i of idx) for (const p of PARTS) if (track.v[i][p] !== null) seen += T.w[p];
  seen = clip(seen / (wsum * all));
  if (!idx.length || seen === 0) return { shape: 0, lag: 0, seen: 0, effort: 0, err: 180 };
  let best = null;
  for (let L = -lag; L <= lag + 1e-9; L += SET.STEP) {
    let e = 0, w = 0; const ps = {}, pw = {};
    for (const i of idx) { const q = T.at((track.t[i] - start - mid - L) / BEAT), v = track.v[i];
      for (const p of PARTS) if (v[p] !== null) { const d = wrap(v[p] - q[p]); e += T.w[p] * Math.min(90, Math.abs(d)); ps[p] = (ps[p] || 0) + close(d); pw[p] = (pw[p] || 0) + 1; w += T.w[p]; } }
    e /= w; if (!best || e < best.err - 1e-9) {
      // half the mean over the parts, half the worst part that moves in this move: one lazy arm is heard
      let s = 0, k = 0, worst = 1; for (const p in ps) { const c = ps[p] / pw[p]; s += T.w[p] * c; k += T.w[p]; if (T.w[p] === 1 && pw[p] > 4) worst = Math.min(worst, c); }
      best = { err: e, shape: (s / k + worst) / 2, lag: L };
    }
  }
  // how much the player moved against the teacher, over the moving parts; and big movement where the teacher has none
  let eff = 0, n = 0, extra = 0;
  for (const p of PARTS) {
    const a = idx.map(i => track.v[i][p]).filter(x => x !== null); if (a.length < 5) continue;
    let c = 0, s = 0; for (const x of a) { c += Math.cos(x / DEG); s += Math.sin(x / DEG); }
    const m = Math.atan2(s, c) * DEG, sd = Math.sqrt(a.reduce((z, x) => z + wrap(x - m) ** 2, 0) / a.length);
    if (T.w[p] === 1) { eff += clip(sd / T.sd[p]); n++; } else extra = Math.max(extra, clip((sd - T.sd[p] - SET.LOOSE) / SET.LOOSE));
  }
  best.shape *= 1 - 0.7 * extra;
  return { ...best, seen, effort: n ? eff / n : 0 };
}

// beat b of a part: judged on the two beats around it, once they are over. `delay`: the camera's and the player's own, from the claps
export function beatMark(track, move, b, start, delay = 0) {
  const f = fit(track, move, Math.max(0, b - 1.5), b + 0.5, start, { mid: delay });
  if (f.seen < SET.SEEN) return { mark: 'unseen', score: 0, ...f };
  const on = Math.abs(f.lag), time = clip(1 - Math.max(0, on - SET.GREAT) / (2 * (SET.GOOD - SET.GREAT))), score = f.shape * clip(f.effort / SET.EFFORT) * time;
  const mark = score >= SET.GREAT_AT && on <= SET.GREAT + 1e-6 ? 'great' : score >= SET.GOOD_AT && on <= SET.GOOD + 1e-6 ? 'good' : 'miss';
  return { mark, score, ...f };
}

// the delay of everything between the beat and the joints, from the claps that open a game
export function delayFrom(track, clap, from, to, start) {
  const f = fit(track, clap, from, to, start, { lag: 0.4, mid: 0.1 });
  return f.seen < SET.SEEN || f.shape < 0.4 ? { ok: false, delay: 0.1 } : { ok: true, delay: f.lag + 0.1 };
}

// a recorded take and its script ([{ move, from, n }] in beats): the start that fits all of it best
export function findStart(track, parts, a, b) {
  const score = (s, every) => { let e = 0, n = 0; for (const q of parts) { const T = teacher(q.move);
    for (let k = 0; k < q.n; k += every) { const i = track.range(s + (q.from + k) * BEAT, s + (q.from + k) * BEAT + 0.05)[0]; n++; if (i === undefined) { e += 60; continue; }
      const t = T.at((track.t[i] - s) / BEAT - q.from); let x = 0, w = 0; for (const p of PARTS) if (track.v[i][p] !== null) { x += T.w[p] * Math.min(90, Math.abs(wrap(track.v[i][p] - t[p]))); w += T.w[p]; } e += w ? x / w : 60; } } return e / n; };
  let best = { s: a, e: 1e9 };
  for (let s = a; s <= b; s += 0.1) { const e = score(s, 0.5); if (e < best.e) best = { s, e }; }
  const c = best.s; for (let s = c - 0.12; s <= c + 0.12; s += 0.01) { const e = score(s, 0.25); if (e < best.e) best = { s, e }; }
  return { start: best.s, err: best.e };
}
