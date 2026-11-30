#!/usr/bin/env node
// A tracker session's diagnosis (#384, the user via Orchestrator, 30 Nov): why a score is what it is, before any
// tracker is ranked. Report only. Pure functions, node-tested in qa/runner/test/session-diag.test.mjs; the CLI is what
// qa/bakeoff.sh calls after the scorer.
//
//   node qa/session-diag.mjs --row mac-2 --ref <ref.beats> --wav <session.wav> [--dir <bakeoff out dir>]
//        [--log <session.jsonl> --wavjson <session.wav.json>] [--live <beatd file>] [--md diag.md] [--json diag.json]
//
// 1. The reference itself: its beat count, its tempo minute by minute, and its cuts (bakeoff-score's mix points). One
//    tempo for a whole session of many tracks cannot be right.
// 2. Each candidate's offset from the reference over time, minute by minute: the median offset, its spread, the
//    half-beat share and a phase strip (8 bins from -1/2 to +1/2 beat). A slanted band is clock drift, an even strip is
//    noise (wrong reference or wrong timeline), two columns are a half-beat or octave error. Candidates: every tracker
//    run of the bakeoff (the recording's own timeline) and, with --live, each source of the live beatd file, placed on
//    the recording through the conductor log's `source` records (ctx = when the conductor got it, t = beatd's wall
//    time): the lower edge of ctx - t, fitted with one line, gives the wall-to-recording map and the drift between the
//    two clocks (ppm).
// 3. No-beat time: how long each candidate gave no beat (a file run: gaps over 2 reference periods; a live source:
//    time not 'locked'), and how that follows the input level (RMS dBFS per second of the recording).
// Privacy (R9): rows are named by the caller; no file, track or person names in any output.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { median, pctile, W_MS } from './conduct-score.mjs';
import { refBeats, mixPoints, cutStart, readBeatsTsv, readLogLenient, scoreCandidate } from './bakeoff-score.mjs';
import { parseClicks, findClicks, clickOffsets } from './click-delay.mjs';

export const BIN_S = 60;                 // the rows of the offset table and of the reference's tempo
export const PHASE_BINS = 8;             // the phase strip: 8 bins over (-1/2, +1/2] beat
export const NEAR_PHI = 0.25;            // offsets of beats this close in phase make the median and the drift line
export const MAP_BIN_S = 30;             // the wall-to-recording map: the smallest ctx - t per 30 s of wall time
export const GAP_PERIODS = 2, GAP_MIN_S = 1.0;   // a file run's no-beat span: a gap over 2 reference periods (at least 1 s)
export const LEVEL_WIN_S = 1, LEVEL_STEP_DB = 6;
const STRIP = ' .:-=+*#';

const num = x => typeof x === 'number' && Number.isFinite(x);
const rnd = (x, d = 1) => (num(x) ? Math.round(x * 10 ** d) / 10 ** d : null);
const pct = x => (num(x) ? rnd(100 * x, 1) : null);
const wrapHalf = x => { let y = x - Math.round(x); if (y <= -0.5) y += 1; return y; };
const sorted = a => a.filter(num).sort((x, y) => x - y);
function nearest(a, t) {
  if (!a.length) return -1;
  let lo = 0, hi = a.length - 1;
  if (t <= a[lo]) return lo;
  if (t >= a[hi]) return hi;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (a[m] <= t) lo = m; else hi = m; }
  return t - a[lo] <= a[hi] - t ? lo : hi;
}
/** least squares y = a + b x; null with fewer than 2 points or no spread in x */
export function fitLine(xs, ys) {
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((s, x) => s + x, 0) / n, my = ys.reduce((s, y) => s + y, 0) / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); syy += (ys[i] - my) ** 2; }
  if (!(sxx > 0)) return null;
  const b = sxy / sxx;
  return { a: my - b * mx, b, r2: syy > 0 ? (sxy * sxy) / (sxx * syy) : 1 };
}

// ---------- 1. the reference ----------
/** count, played time, tempo per bin (median period of its played beats), the cuts with the tempo either side */
export function refProfile(refs, points, binS = BIN_S) {
  const played = refs.filter(r => !r.gap), bins = [];
  if (played.length) {
    const end = played[played.length - 1].t;
    for (let from = 0; from <= end; from += binS) {
      const P = played.filter(r => r.t >= from && r.t < from + binS).map(r => r.P);
      bins.push({ from, beats: P.length, bpm: P.length >= 4 ? rnd(60 / median(P), 1) : null });
    }
  }
  const bpmAround = (i, dir) => {
    const P = [];
    for (let j = dir > 0 ? i : i - 1; j >= 0 && j < refs.length && P.length < 8; j += dir) if (!refs[j].gap) P.push(refs[j].P);
    return P.length >= 4 ? rnd(60 / median(P), 1) : null;
  };
  const bpms = bins.map(b => b.bpm).filter(num);
  return {
    beats: refs.length, playedS: rnd(played.reduce((s, r) => s + r.P, 0), 1),
    bpmMin: bpms.length ? Math.min(...bpms) : null, bpmMax: bpms.length ? Math.max(...bpms) : null,
    bins, cuts: points.map(p => cutStart(refs, p)).map(i => ({ t: rnd(refs[i].t, 1), before: bpmAround(i, -1), after: bpmAround(i, 1) })),
  };
}

// ---------- 2. offsets over time ----------
/** each candidate beat against the nearest played reference beat: { t, e (ms), phi (beats), P } */
export function offsets(refs, times) {
  const R = refs.filter(r => !r.gap), rt = R.map(r => r.t), out = [];
  for (const t of times) {
    const i = nearest(rt, t);
    if (i < 0 || Math.abs(t - rt[i]) > R[i].P) continue;   // far from any played beat (silence): no offset
    const e = t - rt[i];
    out.push({ t, e: e * 1000, phi: wrapHalf(e / R[i].P), P: R[i].P });
  }
  return out;
}
export const phaseBin = phi => Math.min(PHASE_BINS - 1, Math.max(0, Math.floor((phi + 0.5) * PHASE_BINS)));
export function phaseHist(pts) {
  const h = new Array(PHASE_BINS).fill(0);
  for (const p of pts) h[phaseBin(p.phi)]++;
  return h;
}
/** the phase strip of one row: one character per bin, darker where more beats fall (an even row is all ':') */
export const strip = h => { const n = h.reduce((s, x) => s + x, 0); return h.map(x => STRIP[n ? Math.min(7, Math.round(16 * x / n)) : 0]).join(''); };

/** the rows: per bin of the recording, the candidate's beats, its tempo and the reference's, the offsets */
export function offsetRows(refs, times, binS = BIN_S) {
  const pts = offsets(refs, times), T = sorted(times), rows = [];
  if (!T.length) return rows;
  for (let from = Math.floor(T[0] / binS) * binS; from <= T[T.length - 1]; from += binS) {
    const ts = T.filter(t => t >= from && t < from + binS), p = pts.filter(x => x.t >= from && x.t < from + binS);
    const near = p.filter(x => Math.abs(x.phi) < NEAR_PHI).map(x => x.e);
    const d = []; for (let i = 1; i < ts.length; i++) d.push(ts[i] - ts[i - 1]);
    const rP = refs.filter(r => !r.gap && r.t >= from && r.t < from + binS).map(r => r.P);
    rows.push({
      from, beats: ts.length, bpm: d.length >= 3 ? rnd(60 / median(d), 1) : null, refBpm: rP.length >= 4 ? rnd(60 / median(rP), 1) : null,
      medMs: near.length ? rnd(median(near), 0) : null, iqrMs: near.length >= 4 ? rnd(pctile(near, 0.75) - pctile(near, 0.25), 0) : null,
      half: p.length ? pct(p.filter(x => Math.abs(x.phi) >= 0.375).length / p.length) : null, hist: phaseHist(p),
    });
  }
  return rows;
}
/** what the offsets say: drift (a slanted band), noise (an even strip), two bands (half beat), octave (tempo x2 or /2) */
export function diagnose(refs, times, rows) {
  const pts = offsets(refs, times), h = phaseHist(pts), n = pts.length, out = { beats: times.length, n, verdicts: [] };
  if (!n) { out.verdicts.push('no beats near the reference'); return out; }
  const share = h.map(x => x / n), centre = share[3] + share[4], edge = share[0] + share[PHASE_BINS - 1];
  out.in35 = pct(pts.filter(x => Math.abs(x.e) <= W_MS).length / n);
  out.chance35 = pct(Math.min(1, 2 * W_MS / 1000 / median(pts.map(x => x.P))));
  out.centre = pct(centre); out.halfBand = pct(edge); out.peakBin = pct(Math.max(...share));
  const good = rows.filter(r => num(r.medMs) && r.beats >= 8);
  const line = fitLine(good.map(r => r.from / 60), good.map(r => r.medMs));
  out.driftMsPerMin = line ? rnd(line.b, 2) : null;
  const spanMin = good.length ? (good[good.length - 1].from - good[0].from) / 60 : 0;
  out.driftMs = line ? rnd(line.b * spanMin, 0) : null;
  const ratio = median(rows.filter(r => num(r.bpm) && num(r.refBpm)).map(r => r.bpm / r.refBpm));
  out.tempoRatio = rnd(ratio, 3);
  if (Math.max(...share) < 0.2) out.verdicts.push(`noise: the phase is spread evenly (largest bin ${out.peakBin} %), so the beats are not tied to the reference (wrong reference or wrong timeline)`);
  if (centre >= 0.2 && edge >= 0.2 && centre + edge >= 0.75) out.verdicts.push(`two bands: ${out.centre} % on the beat, ${out.halfBand} % half a beat off`);
  if (num(ratio) && ((ratio > 1.9 && ratio < 2.1) || (ratio > 0.47 && ratio < 0.53))) out.verdicts.push(`octave: its tempo is ${out.tempoRatio} times the reference's`);
  if (line && Math.abs(out.driftMs) > W_MS && line.r2 > 0.5) out.verdicts.push(`drift: the offset moves ${out.driftMsPerMin} ms per minute (${out.driftMs} ms over the session)`);
  if (!out.verdicts.length) out.verdicts.push('one band: the offsets sit together (no drift, noise or second band)');
  return out;
}

// ---------- the live beatd file onto the recording ----------
/** beatd / conductor `source` messages, by source id, in wall-time order */
export function liveSources(records) {
  const by = new Map();
  for (const r of records) {
    if (!r || r.type !== 'source' || typeof r.id !== 'string' || !/^[a-z0-9-]{1,24}$/.test(r.id) || !num(r.t) || !num(r.beats)) continue;
    if (!by.has(r.id)) by.set(r.id, []);
    by.get(r.id).push(r);
  }
  for (const a of by.values()) a.sort((x, y) => x.t - y.t);
  return by;
}
/** a source's beats: where its beat count crosses a whole number between two messages (as a page sees it), wall ms */
export function liveBeats(msgs) {
  const out = [];
  for (let i = 1; i < msgs.length; i++) {
    const a = msgs[i - 1], b = msgs[i], db = b.beats - a.beats, dt = b.t - a.t;
    if (!(db > 0) || db >= 4 || !(dt > 0) || dt > 2000) continue;   // a restart, a jump or a hole: no beats made up
    for (let k = Math.floor(a.beats) + 1; k <= b.beats; k++) out.push({ t: a.t + (k - a.beats) / db * dt, state: b.state });
  }
  return out;
}
/** time per state and the spans not 'locked' (wall ms), message holes over 2 s counted as 'gone' */
export function liveStates(msgs) {
  const per = {}, notLocked = [];
  for (let i = 1; i < msgs.length; i++) {
    const a = msgs[i - 1], dt = msgs[i].t - a.t, st = dt > 2000 ? 'gone' : a.state || '?';
    per[st] = (per[st] || 0) + dt / 1000;
    if (st !== 'locked') notLocked.push([a.t, msgs[i].t]);
  }
  for (const k of Object.keys(per)) per[k] = rnd(per[k], 1);
  return { per, notLocked };
}
/** wall ms -> the conductor's AudioContext s, from the log's `source` records (ctx when received, t beatd's wall ms):
 *  the smallest ctx - t/1000 per MAP_BIN_S is the fastest delivery; one line through those minima. The slope is the
 *  drift between the Mac's wall clock and the audio clock the recording runs on. null without such records */
export function wallMap(records, binS = MAP_BIN_S) {
  const pts = records.filter(r => r && r.type === 'source' && num(r.ctx) && num(r.t)).map(r => [r.t / 1000, r.ctx - r.t / 1000]);
  if (pts.length < 2) return null;
  const w0 = Math.min(...pts.map(p => p[0])), mins = new Map();
  for (const [w, o] of pts) { const k = Math.floor((w - w0) / binS); const m = mins.get(k); if (!m || o < m[1]) mins.set(k, [w, o]); }
  const lows = [...mins.values()], line = lows.length >= 2 ? fitLine(lows.map(p => p[0] - w0), lows.map(p => p[1])) : { a: lows[0][1], b: 0, r2: 1 };
  if (!line) return null;
  const at = w => line.a + line.b * (w - w0);
  const spanS = Math.max(...pts.map(p => p[0])) - w0;
  return {
    w0, a: line.a, b: line.b, n: pts.length, spanS: rnd(spanS, 0), ppm: rnd(line.b * 1e6, 1), driftMs: rnd(line.b * spanS * 1000, 1),
    jitterMs: rnd(median(pts.map(([w, o]) => (o - at(w)) * 1000)), 1),
    toCtx: wms => wms / 1000 + at(wms / 1000),
  };
}

// ---------- 3. no-beat time and the input level ----------
/** RMS dBFS per window of a PCM16 or float32 WAV, read in blocks (a file still being written: up to its size) */
export function wavLevels(file, winS = LEVEL_WIN_S) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size, head = Buffer.alloc(Math.min(size, 1 << 16));
    fs.readSync(fd, head, 0, head.length, 0);
    if (head.toString('ascii', 0, 4) !== 'RIFF' || head.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV file');
    let off = 12, fmt = null, dataAt = -1, dataLen = 0;
    while (off + 8 <= head.length) {
      const id = head.toString('ascii', off, off + 4), len = head.readUInt32LE(off + 4);
      if (id === 'fmt ') fmt = { code: head.readUInt16LE(off + 8), ch: head.readUInt16LE(off + 10), sr: head.readUInt32LE(off + 12), bits: head.readUInt16LE(off + 22) };
      if (id === 'data') { dataAt = off + 8; dataLen = len; break; }
      off += 8 + len + (len & 1);
    }
    if (!fmt || dataAt < 0) throw new Error('no fmt or data chunk');
    const pcm16 = fmt.code === 1 && fmt.bits === 16, f32 = fmt.code === 3 && fmt.bits === 32;
    if (!pcm16 && !f32) throw new Error(`format ${fmt.code}/${fmt.bits} bit (PCM16 or float32 only)`);
    const bps = fmt.bits / 8, frame = bps * fmt.ch, end = dataLen > 0 && dataAt + dataLen <= size ? dataAt + dataLen : size;
    const perWin = Math.max(1, Math.round(fmt.sr * winS)), out = [];
    const block = Buffer.alloc(frame * 65536);
    let pos = dataAt, acc = 0, cnt = 0;
    while (pos + frame <= end) {
      const got = fs.readSync(fd, block, 0, Math.min(block.length, Math.floor((end - pos) / frame) * frame), pos);
      if (got <= 0) break;
      for (let o = 0; o + frame <= got; o += frame) {
        let s = 0;
        for (let c = 0; c < fmt.ch; c++) { const v = pcm16 ? block.readInt16LE(o + c * 2) / 32768 : block.readFloatLE(o + c * 4); s += v * v; }
        acc += s / fmt.ch; cnt++;
        if (cnt === perWin) { out.push(acc > 0 ? rnd(10 * Math.log10(acc / cnt), 1) : -120); acc = 0; cnt = 0; }
      }
      pos += got;
    }
    return { sampleRate: fmt.sr, channels: fmt.ch, winS, seconds: rnd((pos - dataAt) / frame / fmt.sr, 1), db: out };
  } finally { fs.closeSync(fd); }
}
/** a file run's no-beat spans (s): gaps between its beats longer than GAP_PERIODS reference periods (at least GAP_MIN_S) */
export function gapSpans(times, refs) {
  const T = sorted(times), R = refs.filter(r => !r.gap), rt = R.map(r => r.t), out = [];
  for (let i = 1; i < T.length; i++) {
    const j = nearest(rt, (T[i] + T[i - 1]) / 2), P = j >= 0 ? R[j].P : 0.5;
    if (T[i] - T[i - 1] > Math.max(GAP_MIN_S, GAP_PERIODS * P)) out.push([T[i - 1], T[i]]);
  }
  return out;
}
const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
/** no-beat time against played time and level: spans [from, to] in recording s; levels from wavLevels (or null) */
export function noBeat(spans, refs, levels) {
  const played = refs.filter(r => !r.gap).map(r => [r.t, r.t + r.P]);
  const total = spans.reduce((s, [a, b]) => s + (b - a), 0);
  let inPlayed = 0;
  for (const [a, b] of spans) for (const [p0, p1] of played) inPlayed += overlap(a, b, p0, p1);
  const playedS = played.reduce((s, [a, b]) => s + (b - a), 0), out = { noBeatS: rnd(total, 1), inPlayedS: rnd(inPlayed, 1), playedS: rnd(playedS, 1), playedPct: playedS > 0 ? pct(inPlayed / playedS) : null };
  if (!levels || !levels.db.length) return out;
  const w = levels.winS, buckets = new Map(), xs = [], ys = [];
  const sp = [...spans].sort((x, y) => x[0] - y[0]);
  let k0 = 0;
  for (let i = 0; i < levels.db.length; i++) {
    const a = i * w, b = a + w, db = levels.db[i];
    while (k0 < sp.length && sp[k0][1] <= a) k0++;
    let cov = 0;
    for (let k = k0; k < sp.length && sp[k][0] < b; k++) cov += overlap(a, b, sp[k][0], sp[k][1]);
    cov /= w;
    const lo = db <= -60 ? -60 : Math.floor(db / LEVEL_STEP_DB) * LEVEL_STEP_DB, key = lo;
    const q = buckets.get(key) || { from: lo, s: 0, none: 0 };
    q.s += w; q.none += cov * w; buckets.set(key, q);
    if (db > -60) { xs.push(db); ys.push(cov); }
  }
  out.byLevel = [...buckets.values()].sort((x, y) => x.from - y.from).map(q => ({ from: q.from, s: rnd(q.s, 0), noBeatPct: pct(q.none / q.s) }));
  const line = fitLine(xs, ys);
  out.levelR = line && ys.some(y => y !== ys[0]) ? rnd(Math.sign(line.b) * Math.sqrt(line.r2), 2) : null;
  out.levelMedianDb = rnd(median(levels.db.filter(d => d > -60)), 1);
  return out;
}

// ---------- the whole session ----------
/** runs: the bakeoff's tracker JSONs; live: beatd file records; log + startCtx: the conductor's session */
export function diagnoseSession({ row, refTimes, runs = [], live = null, records = null, startCtx = null, levels = null, clicks = null }) {
  const refs = refBeats(refTimes), points = mixPoints(refs), cands = [], notes = [];
  for (const r of runs) {
    if (r.status !== 'ok' || !Array.isArray(r.beats)) continue;
    const times = sorted(r.beats.map(b => (Array.isArray(b) ? b[0] : null)));
    cands.push({ id: r.tracker, kind: 'file', times, spans: gapSpans(times, refs) });
  }
  let map = null;
  if (live) {
    map = records ? wallMap(records) : null;
    if (!map) notes.push('live: the conductor log has no source records, so the live beats cannot be placed on the recording');
    else if (!num(startCtx)) { notes.push('live: no startCtx (.wav.json), so the live beats cannot be placed on the recording'); map = null; }
    else {
      for (const [id, msgs] of liveSources(live)) {
        const toWav = wms => map.toCtx(wms) - startCtx;
        const times = liveBeats(msgs).map(b => toWav(b.t)).filter(t => t >= 0);
        const st = liveStates(msgs);
        cands.push({ id: `live-${id}`, kind: 'live', times, spans: st.notLocked.map(([a, b]) => [toWav(a), toWav(b)]), states: st.per, messages: msgs.length });
      }
    }
  }
  const out = {
    version: 1, row, reference: refProfile(refs, points), notes,
    clocks: map ? { records: map.n, spanS: map.spanS, ppm: map.ppm, driftMs: map.driftMs, jitterMs: map.jitterMs } : null,
    level: levels ? { seconds: levels.seconds, medianDb: rnd(median(levels.db.filter(d => d > -60)), 1) } : null,
    clicks: clicks ? clicks.map(w => ({ from: w.from, to: w.to, bpm: w.bpm, grid: w.grid ? { t0: rnd(w.grid.t0, 4), periodMs: rnd(w.grid.P * 1000, 3), onsets: w.grid.onsets, used: w.grid.used, residMs: w.grid.residMs, ppm: w.grid.ppm } : null, why: w.why || null })) : null,
    candidates: [],
  };
  for (const c of cands) {
    // a live log covers only its own span (the log may end before the recording): its reference is that span (#389)
    const T = c.times, R = c.kind === 'live' && T.length ? refs.filter(r => r.t >= T[0] - 0.3 && r.t <= T[T.length - 1] + 0.3) : refs, pts = R === refs ? points : mixPoints(R);
    const rows = offsetRows(R, T), score = scoreCandidate(R, { id: c.id, status: 'ok', times: T }, pts);
    out.candidates.push({
      id: c.id, kind: c.kind, beats: T.length, messages: c.messages, states: c.states || null,
      span: c.kind === 'live' && T.length ? [rnd(T[0], 1), rnd(T[T.length - 1], 1)] : null,
      score: { in: score.in, inRaw: score.inRaw, inSteady: score.inSteady, inAfterCut: score.inAfterCut, shiftMs: score.shiftMs, side: score.side, octave: score.octave, tempo: score.tempo, lost: score.lost },
      diagnosis: diagnose(R, T, rows), noBeat: noBeat(c.spans, R, levels), rows,
      clicks: clicks ? clicks.map(w => clickOffsets(T, w.grid, w.from, w.to)) : null,
    });
  }
  return out;
}

const cell = x => (x === null || x === undefined ? '-' : String(x));
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** the markdown report (the row id, tracker ids and numbers only) */
export function renderDiag(d) {
  const r = d.reference, L = [`### ${d.row}: diagnosis`, ''];
  L.push(`**Reference (Beat This!):** ${r.beats} beats, ${r.playedS} s played, ${r.cuts.length} cuts, tempo ${cell(r.bpmMin)} to ${cell(r.bpmMax)} bpm by minute.`, '');
  L.push('| minute | beats | bpm |', '|---|---|---|', ...r.bins.map(b => `| ${mmss(b.from)} | ${b.beats} | ${cell(b.bpm)} |`), '');
  if (r.cuts.length) L.push(`Cuts (time, bpm before -> after): ${r.cuts.map(c => `${mmss(c.t)} ${cell(c.before)} -> ${cell(c.after)}`).join('; ')}`, '');
  if (d.clocks) L.push(`**Clocks:** wall time to the recording from ${d.clocks.records} source records over ${d.clocks.spanS} s: drift ${d.clocks.ppm} ppm (${d.clocks.driftMs} ms over the span), delivery jitter ${d.clocks.jitterMs} ms (median above the fastest).`, '');
  if (d.level) L.push(`**Input level:** median ${cell(d.level.medianDb)} dBFS RMS over ${d.level.seconds} s.`, '');
  for (const n of d.notes) L.push(`- ${n}`);
  if (d.notes.length) L.push('');
  if (d.clicks) {
    L.push('**Click delay** (#389). The clicks are found in the recording and a grid is fitted through them; each tracker\'s beats are',
      'compared with the nearest click. beatd gives a beat the time `t_wall_ms + DELAY_MS`, so DELAY_MS = -median(beat - click):',
      'late beats need a negative value, early beats a positive one. Live rows are placed through the source-record map, whose',
      'lower edge includes the fastest delivery (Mac to the relay and back), so a live beat reads late by that much at most.', '');
    L.push('| window (s) | bpm | clicks found / used | grid period ms (ppm) | fit residual ms |', '|---|---|---|---|---|');
    for (const w of d.clicks) L.push(w.grid ? `| ${w.from}-${w.to} | ${w.bpm} | ${w.grid.onsets} / ${w.grid.used} | ${w.grid.periodMs} (${w.grid.ppm}) | ${w.grid.residMs} |` : `| ${w.from}-${w.to} | ${w.bpm} | no grid: ${cell(w.why)} | | |`);
    L.push('', '| candidate | window (s) | beats / matched / clicks | median ms (beat - click) | p10 / p90 ms | DELAY_MS |', '|---|---|---|---|---|---|');
    for (const c of d.candidates) (c.clicks || []).forEach((k, i) => {
      const w = d.clicks[i];
      L.push(`| ${c.id} | ${w.from}-${w.to} | ${k.beats} / ${k.matched} / ${cell(k.ticks)} | ${cell(k.medianMs)} | ${cell(k.p10Ms)} / ${cell(k.p90Ms)} | ${k.delayMs == null ? '-' : (k.delayMs > 0 ? '+' : '') + k.delayMs} |`);
    });
    L.push('');
  }
  for (const c of d.candidates) {
    const g = c.diagnosis, s = c.score, nb = c.noBeat;
    L.push(`#### ${c.id} (${c.kind === 'live' ? 'live log, placed on the recording' : 'run over the recording'})`, '');
    L.push(`${c.beats} beats${c.span ? `, scored over the log's own span ${c.span[0]}-${c.span[1]} s` : ''}. Diagnosis: ${g.verdicts.join('; ')}.`);
    L.push(`Within +-${W_MS} ms of a reference beat: ${cell(g.in35)} % of its beats (chance ${cell(g.chance35)} %). Scored: in ${cell(s.in)} % (raw ${cell(s.inRaw)} %, shift ${cell(s.shiftMs)} ms), steady ${cell(s.inSteady)} %, after cut ${cell(s.inAfterCut)} %, side ${cell(s.side)} %, octave ${cell(s.octave)} %, tempo ${cell(s.tempo)} %, lost ${cell(s.lost)} %.`);
    if (c.states) L.push(`States (s): ${Object.entries(c.states).map(([k, v]) => `${k} ${v}`).join(', ')}.`);
    L.push(`No beat (${c.kind === 'live' ? 'not locked' : `gaps over ${GAP_PERIODS} periods`}): ${cell(nb.noBeatS)} s; in played time ${cell(nb.inPlayedS)} of ${cell(nb.playedS)} s (${cell(nb.playedPct)} %).` +
      (nb.byLevel ? ` By level, correlation with dBFS r = ${cell(nb.levelR)}:` : ''), '');
    if (nb.byLevel) L.push('| level dBFS | s | no beat % |', '|---|---|---|', ...nb.byLevel.map(b => `| ${b.from <= -60 ? '<= -60' : `${b.from} to ${b.from + LEVEL_STEP_DB}`} | ${b.s} | ${cell(b.noBeatPct)} |`), '');
    L.push('| minute | beats | its bpm | ref bpm | median offset ms | IQR ms | half beat % | phase -1/2 .. 0 .. +1/2 |', '|---|---|---|---|---|---|---|---|');
    for (const w of c.rows) L.push(`| ${mmss(w.from)} | ${w.beats} | ${cell(w.bpm)} | ${cell(w.refBpm)} | ${cell(w.medMs)} | ${cell(w.iqrMs)} | ${cell(w.half)} | \`${strip(w.hist)}\` |`);
    L.push('');
  }
  return L.join('\n') + '\n';
}

function main(argv) {
  const args = argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const row = opt('--row'), ref = opt('--ref');
  if (!row || !/^[a-z][a-z0-9-]{0,23}$/.test(row) || !ref) throw new Error('usage: --row <id like mac-2> --ref <ref.beats> [--wav x.wav] [--dir <out dir>] [--log x.jsonl --wavjson x.wav.json] [--live beatd file] [--md] [--json]');
  const dir = opt('--dir');
  const runs = dir ? fs.readdirSync(dir).filter(f => /^[a-z0-9-]+\.json$/.test(f) && !/^(result|ref|diag)\b/.test(f))
    .map(f => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } }).filter(r => r && typeof r.tracker === 'string') : [];
  const records = opt('--log') ? readLogLenient(fs.readFileSync(opt('--log'), 'utf8')).records : null;
  const startCtx = opt('--wavjson') ? JSON.parse(fs.readFileSync(opt('--wavjson'), 'utf8')).startCtx : null;
  const live = opt('--live') ? readLogLenient(fs.readFileSync(opt('--live'), 'utf8')).records : null;
  let levels = null;
  if (opt('--wav')) { try { levels = wavLevels(opt('--wav')); } catch (e) { console.error(`session-diag: no levels: ${e.message}`); } }
  const clicks = opt('--clicks') ? (opt('--wav') ? findClicks(opt('--wav'), parseClicks(opt('--clicks'))) : parseClicks(opt('--clicks')).map(w => ({ ...w, grid: null, why: 'no --wav' }))) : null;
  const d = diagnoseSession({ row, refTimes: readBeatsTsv(fs.readFileSync(ref, 'utf8')), runs, live, records, startCtx, levels, clicks });
  const md = renderDiag(d);
  if (opt('--json')) fs.writeFileSync(opt('--json'), JSON.stringify(d) + '\n');
  if (opt('--md')) fs.writeFileSync(opt('--md'), md);
  process.stdout.write(md);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv); } catch (e) { console.error(`session-diag: ${e.message}`); process.exit(1); }
}
