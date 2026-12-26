// tools/study-bench/bench-lib.mjs: the bench's arithmetic, shared by the page (bench.js imports it) and node
// (run.mjs, qa/runner/test/study-bench.test.mjs). No DOM, no GL.
//
// Brightness, as the comfort rows and the look loop measure it:
//   - mean L: relative luminance in linear light (sRGB decoded, Rec. 709 weights), the frame's mean; the comfort row's
//     limit is 0.60 (qa/check-shared.mjs, section A).
//   - black share: the share of pixels whose Rec. 601 luma is at or below 8 of 255 (tools/black-share.mjs, the
//     strip's black rule), and near black at or below 20.
// The pop at a 3 s boundary: the study is a pure function of uTime, so frames are drawn at exact times either side
// of a boundary B, one 60 Hz step apart, and the mean absolute change between neighbours is compared (popAt below).

export const STAGE = { width: 1920, height: 1080 };   // the stage size
export const RENDER_SCALE = 0.5;                        // the host's default (experiments/host/options.js)
export const STILL_TIMES = [1.2, 30, 60];               // seconds of unbounded time
export const POP_BOUNDARIES = [3, 30, 60];              // multiples of the studies' own 3 s loop
export const POP_CONTROL = 31.5;                        // halfway between two boundaries: what "no pop" looks like
export const STEP = 1 / 60;                             // one frame at 60 Hz
// a pop: the change across the boundary is at least POP_RATIO times the median change between the frames around it,
// and at least POP_MIN_LEVELS of 255 on average (so a nearly still picture's noise is not a pop)
export const POP_RATIO = 4, POP_MIN_LEVELS = 2;
// a repeat: the frame at REPEAT_AT and the frames 3 s and 30 s later differ by less than REPEAT_MAX_LEVELS of 255 on
// average (float rounding of a large uTime leaves a little), so the picture loops instead of running on
export const REPEAT_AT = 10.4, REPEAT_LAGS = [3, 30], REPEAT_MAX_LEVELS = 0.5;

// quantile of a numeric array, linear between ranks (p in 0..1); null for an empty one
export function quantile(xs, p) {
  const a = xs.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const r = (a.length - 1) * p, lo = Math.floor(r), hi = Math.ceil(r);
  return a[lo] + (a[hi] - a[lo]) * (r - lo);
}
export const median = xs => quantile(xs, 0.5);

const LIN = new Float64Array(256);
for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }

// RGBA8 pixels (any row order) -> { meanL, black, near, meanLuma }; black/near in percent
export function brightness(px, stride = 1) {
  let sumL = 0, sumY = 0, black = 0, near = 0, n = 0;
  for (let i = 0; i < px.length; i += 4 * stride) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    sumL += 0.2126 * LIN[r] + 0.7152 * LIN[g] + 0.0722 * LIN[b];
    const y = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    if (y <= 8) black++;
    if (y <= 20) near++;
    sumY += y; n++;
  }
  n = n || 1;
  return { meanL: sumL / n, black: 100 * black / n, near: 100 * near / n, meanLuma: sumY / n };
}

// mean absolute difference of two RGBA8 frames over R, G, B, in levels of 255
export function meanAbsDiff(a, b, stride = 1) {
  let s = 0, n = 0;
  for (let i = 0; i < a.length; i += 4 * stride) { s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); n += 3; }
  return n ? s / n : 0;
}

// the times drawn for one boundary B: B + (k - 0.5) * STEP for k = -3..3, so the boundary falls between k = 0 and 1
export const popTimes = B => [-3, -2, -1, 0, 1, 2, 3].map(k => B + (k - 0.5) * STEP);

// diffs: the 6 neighbour differences of popTimes(B) in order; the 4th (index 3) crosses the boundary
export function popAt(diffs) {
  const across = diffs[3], around = median(diffs.filter((_, i) => i !== 3));
  const ratio = across / Math.max(around, 0.05);
  return { across, around, ratio, pop: ratio >= POP_RATIO && across >= POP_MIN_LEVELS };
}

// lags: { lag, diff } for REPEAT_LAGS, step: the change in one 60 Hz step there
export function repeatOf(lags, step) {
  return { lags, step, repeats: lags.every(l => l.diff < REPEAT_MAX_LEVELS) };
}

// one study's result, summarised in the table's terms. A lost WebGL context (a GPU reset on a heavy study) leaves
// black or stale readbacks behind it, so a result that lost it has no numbers at all, only the phase it was lost in.
export function summarise(r) {
  // lost first: a context lost while compiling leaves compiled false, and is still a lost context, not a ❌
  if (r.lost) return { compiles: !!r.compiled, lost: r.lost };
  if (!r.compiled) return { compiles: false };
  const pops = (r.pops || []).filter(p => p.B !== POP_CONTROL);
  return {
    compiles: true,
    frameMs: r.frame ? { p50: quantile(r.frame.ms, 0.5), p95: quantile(r.frame.ms, 0.95), n: r.frame.ms.length, method: r.frame.method } : null,
    rafMs: r.raf ? { p50: quantile(r.raf, 0.5), p95: quantile(r.raf, 0.95) } : null,
    pop: pops.length ? pops.some(p => p.pop) : null,
    repeats: r.repeat ? r.repeat.repeats : null,
    popRatio: pops.length ? Math.max(...pops.map(p => p.ratio)) : null,
    meanL: r.samples && r.samples.length ? r.samples.reduce((s, x) => s + x.meanL, 0) / r.samples.length : null,
    black: r.samples && r.samples.length ? r.samples.reduce((s, x) => s + x.black, 0) / r.samples.length : null,
  };
}
