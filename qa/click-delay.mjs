// A tracker's delay against the click sections of a session recording (#389): the clicks are found in the recording
// itself, a grid is fitted through them, and each tracker's beats are compared with that grid. The result is the
// constant a beat source needs: beatd/sources/madmom.py gives a beat the time t_wall_ms + DELAY_MS, so a tracker
// whose beats come e ms after the click (e > 0, late) needs DELAY_MS = -e, and one that is early needs a positive
// DELAY_MS. Pure functions plus one WAV reader, node-tested in qa/runner/test/click-delay.test.mjs; qa/session-diag.mjs
// prints the table (bakeoff.sh step 4 with BAKEOFF_CLICKS).
//
//   windows: "230.4-299.5@120,2160-2209.5@112.8"   (seconds of the recording, a dash, @ the click tempo in bpm)
import fs from 'node:fs';
import { median, pctile } from './conduct-score.mjs';

export const FRAME_MS = 1;       // energy frames for the onset finder
export const MIN_GAP = 0.5;      // two onsets at least half a click period apart
export const REFINE_MS = 10;     // an onset is refined within this many ms after its energy rise
export const ONSET_FRAC = 0.3;   // ... to the first sample at 30 % of the click's peak
export const OUTLIER = 1 / 8;    // the grid fit drops onsets more than P/8 off the first fit, then fits again
export const MATCH = 1 / 4;      // a beat is matched to the nearest tick within P/4

const num = x => typeof x === 'number' && Number.isFinite(x);
const rnd = (x, d = 1) => (num(x) ? Math.round(x * 10 ** d) / 10 ** d : null);

/** "a-b@bpm,a-b@bpm" -> [{ from, to, bpm }]; throws on anything else */
export function parseClicks(s) {
  const t = String(s || '').trim();
  if (!/^\d+(\.\d+)?-\d+(\.\d+)?@\d+(\.\d+)?(,\d+(\.\d+)?-\d+(\.\d+)?@\d+(\.\d+)?)*$/.test(t)) throw new Error(`clicks: not like 230.4-299.5@120,2160-2209.5@112.8: ${t}`);
  return t.split(',').map(w => {
    const m = w.match(/^([\d.]+)-([\d.]+)@([\d.]+)$/), from = +m[1], to = +m[2], bpm = +m[3];
    if (!(to > from) || !(bpm >= 30 && bpm <= 300)) throw new Error(`clicks: bad window ${w}`);
    return { from, to, bpm };
  });
}

/** the mono samples of [from, to] s of a PCM16 or float32 WAV (channels averaged) -> { sr, from, x } */
export function readWavWindow(file, from, to) {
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
    const frame = (fmt.bits / 8) * fmt.ch, end = dataLen > 0 && dataAt + dataLen <= size ? dataAt + dataLen : size;
    const f0 = Math.max(0, Math.floor(from * fmt.sr)), f1 = Math.min(Math.floor((end - dataAt) / frame), Math.ceil(to * fmt.sr));
    if (!(f1 > f0)) return { sr: fmt.sr, from: f0 / fmt.sr, x: new Float32Array(0) };
    const buf = Buffer.alloc((f1 - f0) * frame);
    fs.readSync(fd, buf, 0, buf.length, dataAt + f0 * frame);
    const x = new Float32Array(f1 - f0);
    for (let i = 0; i < x.length; i++) {
      let s = 0;
      for (let c = 0; c < fmt.ch; c++) s += pcm16 ? buf.readInt16LE(i * frame + c * 2) / 32768 : buf.readFloatLE(i * frame + c * 4);
      x[i] = s / fmt.ch;
    }
    return { sr: fmt.sr, from: f0 / fmt.sr, x };
  } finally { fs.closeSync(fd); }
}

/** click onsets (s) in mono samples x that start at time `from`: the rise of 1 ms frame energy, peaks above
 *  median + 10 MAD (and 5 % of the largest rise), at least MIN_GAP of a period apart, strongest first; each refined to
 *  the first sample at ONSET_FRAC of the click's peak within REFINE_MS */
export function clickOnsets(x, sr, from, bpm) {
  const hop = Math.max(1, Math.round(sr * FRAME_MS / 1000)), n = Math.floor(x.length / hop);
  if (n < 3) return [];
  const e = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * hop; j < (i + 1) * hop; j++) s += x[j] * x[j]; e[i] = s; }
  const nov = new Float64Array(n);
  for (let i = 1; i < n; i++) nov[i] = Math.max(0, e[i] - e[i - 1]);
  const all = Array.from(nov), med = median(all), mad = median(all.map(v => Math.abs(v - med)));
  let top = 0; for (const v of all) if (v > top) top = v;   // no spread: a window holds ~70 000 frames
  const thr = Math.max(med + 10 * mad, 0.05 * top);
  if (!(top > 0)) return [];
  const gap = Math.max(1, Math.round(MIN_GAP * (60 / bpm) * 1000 / FRAME_MS));
  const cand = [];
  for (let i = 1; i < n - 1; i++) if (nov[i] > thr && nov[i] >= nov[i - 1] && nov[i] >= nov[i + 1]) cand.push(i);
  cand.sort((a, b) => nov[b] - nov[a]);
  const taken = [];
  for (const i of cand) if (taken.every(j => Math.abs(j - i) >= gap)) taken.push(i);
  const span = Math.round(sr * REFINE_MS / 1000);
  return taken.sort((a, b) => a - b).map(i => {
    const a = Math.max(0, (i - 1) * hop), b = Math.min(x.length, i * hop + span);
    let peak = 0; for (let j = a; j < b; j++) peak = Math.max(peak, Math.abs(x[j]));
    let k = a; while (k < b && Math.abs(x[k]) < ONSET_FRAC * peak) k++;
    return from + k / sr;
  });
}

/** least squares grid t = t0 + k P through the onsets (k from the nominal period), refit once without the onsets more
 *  than OUTLIER of a period off; -> { t0, P, onsets, used, residMs (median |resid|), ppm (P against 60/bpm) } or null */
export function fitGrid(onsets, bpm) {
  const P0 = 60 / bpm, t = onsets.filter(num).sort((a, b) => a - b);
  if (t.length < 4) return null;
  const fit = pts => {
    const n = pts.length, mk = pts.reduce((s, p) => s + p[0], 0) / n, mt = pts.reduce((s, p) => s + p[1], 0) / n;
    let skk = 0, skt = 0; for (const [k, v] of pts) { skk += (k - mk) ** 2; skt += (k - mk) * (v - mt); }
    const P = skk > 0 ? skt / skk : P0; return { t0: mt - P * mk, P };
  };
  let pts = t.map(v => [Math.round((v - t[0]) / P0), v]);
  let g = fit(pts);
  pts = pts.filter(([k, v]) => Math.abs(v - (g.t0 + k * g.P)) <= OUTLIER * P0);
  if (pts.length < 4) return null;
  g = fit(pts);
  const resid = pts.map(([k, v]) => Math.abs(v - (g.t0 + k * g.P)) * 1000);
  return { t0: g.t0, P: g.P, onsets: t.length, used: pts.length, residMs: rnd(median(resid), 2), ppm: rnd((g.P / P0 - 1) * 1e6, 0) };
}

/** a tracker's beats (s, on the recording) against the grid inside [from, to]: e = beat - nearest tick (ms), matched
 *  within MATCH of a period; DELAY_MS = -median(e) under beatd's t_wall_ms + DELAY_MS */
export function clickOffsets(times, g, from, to) {
  if (!g) return { beats: 0, matched: 0 };
  const inWin = times.filter(t => num(t) && t >= from && t <= to), e = [];
  for (const t of inWin) {
    const d = t - (g.t0 + Math.round((t - g.t0) / g.P) * g.P);
    if (Math.abs(d) <= MATCH * g.P) e.push(d * 1000);
  }
  const ticks = Math.max(0, Math.floor((to - g.t0) / g.P) - Math.ceil((from - g.t0) / g.P) + 1);
  if (!e.length) return { beats: inWin.length, matched: 0, ticks };
  const m = median(e);
  return { beats: inWin.length, matched: e.length, ticks, medianMs: rnd(m, 1), p10Ms: rnd(pctile(e, 0.1), 1), p90Ms: rnd(pctile(e, 0.9), 1), delayMs: rnd(-m, 1) };
}

/** the windows found in the recording: [{ from, to, bpm, grid | null, why? }] */
export function findClicks(wav, windows) {
  return windows.map(w => {
    try {
      const { sr, from, x } = readWavWindow(wav, w.from, w.to);
      const g = fitGrid(clickOnsets(x, sr, from, w.bpm), w.bpm);
      return g ? { ...w, grid: g } : { ...w, grid: null, why: 'fewer than 4 clicks found' };
    } catch (e) { return { ...w, grid: null, why: e.message }; }
  });
}
