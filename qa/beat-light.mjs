// The beat-light row (#598; the rule: .claude/skills/webgl-scene/SKILL.md section 4, "The beat never drives the
// brightness of the whole screen"): over one bar, the frame's mean brightness with the beat on (?beatGain=1) against
// the beat off (?beatGain=0), same seed, same clock, same frames; the largest gap per frame in units of white
// (relative luminance L in linear light, 0 black .. 1 white). The rule's limit is 0.03. Report-only until the user
// decides (#598): no run fails on it.
//
// One source for both users of the row, so the box and the Mac do the same arithmetic on the same frames:
//   qa/check-shared.mjs   the row on the box, for every hosted scene and every own page in a set file (Playwright, the 780M)
//   tools/beat-light.mjs  the Mac tool and the audit of both sets (its own muted headless Chrome, ANGLE on Metal)
// Each opens the page itself and hands measureBar() an evaluate(expr) that runs an expression in the page. The page
// runs on the stepped clock (STEPPER, qa/runner/test/flow-lab-proof-lib.mjs: performance.now, timers, rAF and the
// AudioContext move 1/60 s a step), so both loads reach the same beat on the same frame, at 120 bpm 30 frames a beat.
//
// Besides the gap, two numbers #598 asks for: the step in the frame's mean in the 100 ms after a hit (the highest of
// the 6 frames from the hit's frame, minus the frame before it), as beat on minus beat off, averaged over the bar's
// hits. The host's metronome pattern (experiments/host/options.js) has a kick on every beat and the snare on beats 2
// and 4, so "kick" is beats 1 and 3 (the kick alone) and "kick + snare" beats 2 and 4. And the beat-on curve's own
// range over the bar: a scene that ignores ?beatGain shows no gap however much it pumps, but its range does not.
// A scene that is not the same from load to load (06 Lenia Effects: two beat-on loads differed by 0.35 of white in one
// bar in the audit's run of 25 Dec, #608; a simulation whose start lands with a compile on the wall clock) makes the
// one-bar gap its own noise. So each run has a control, a second beat-on load: when it repeats (one-bar gap within
// NOISE_OK) the row stands on the one bar, the rule's own test; when it does not, on the fold: BARS bars laid on one,
// beat on against beat off, the level kept (a hit may not raise the frame's overall level either), judged against the
// control's own folded gap (verdictOf). Beside it the fold's swing: each curve's own mean taken off, the light locked
// to the bar.
// Last, the same gap in display brightness (Y′: Rec. 601 luma of the sRGB values, 0..1), beside the rule's linear L:
// in linear light a dark scene's whole-frame pump is a small number (06 Lenia Effects: L 0.013 to 0.04 on the snare,
// under 0.03, while its display luma moves by about 0.1). The limit is on L; Y′ is shown for the user's decision.

import fs from 'node:fs';
import path from 'node:path';
export const LIMIT = 0.03;
export const BPM = 120, FRAMES_PER_BEAT = 30, BEATS_PER_BAR = 4;
export const STEP_FRAMES = 6;          // 100 ms at 60 frames a second
export const LEAD_BEATS = 0.5;         // frames kept before the bar: the frame before its first hit
export const DEFAULT_BAR = 5;          // bar N starts at beat 4(N-1), as tools/scene-strip.mjs counts
export const BARS = 8;                 // bars measured: the first is the rule's one bar, all of them the fold
export const NOISE_OK = LIMIT / 3;     // the control's one-bar gap up to this: the scene repeats, the one bar counts
export const W = 960, H = 540;         // the window; ?capture=1 fits the 1920x1080 stage at scale 0.5
export const NAME = `beat light: the frame's mean L, beat on (beatGain 1) against off (0), every frame of a bar within ${LIMIT} of white (report-only, #598)`;
const STOPPED = 'stopped: the run took the browser away';
const READY_TIMEOUT_MS = 10000, READY_WAIT_MS = 50, SETTLE_MAX = 600, SETTLE_STRETCH = 15, SETTLE_RISE = 1.02;

/** the page's query for one load: the pass's own query (s=, recipe, knobs) with the row's fixed clock over it */
export function beatQuery(query, gain) {
  const q = new URLSearchParams(query);
  for (const k of ['w', 'h', 'dpr', 'muted', 'limiter']) q.delete(k);   // the capture layout sizes the stage itself
  for (const [k, v] of Object.entries({ clock: 'metronome', audio: 'clock', capture: '1', seed: '1', bpm: String(BPM), limiter: 'off', beatGain: String(gain) })) q.set(k, v);
  return q.toString();
}

// the scene canvas (#c on the host; else the largest canvas) read back and its mean L in linear light (sRGB decoded,
// Rec. 709 weights), with its brightest pixel's Rec. 601 luma (0..255) for "lit". Read in the same task as the frame,
// while the drawing buffer still holds it (preserveDrawingBuffer is false; tools/light-probe.mjs found that a read in
// a later call came back black now and then).
const MEASURE = `(() => {
  const c = document.getElementById('c') || [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
  if (!c) return { L: null, Y: null, max: 0 };
  const t = window.__blT || (window.__blT = document.createElement('canvas'));
  if (t.width !== c.width || t.height !== c.height) { t.width = c.width; t.height = c.height; }
  const g = t.getContext('2d', { willReadFrequently: true }); g.clearRect(0, 0, t.width, t.height); g.drawImage(c, 0, 0);
  const d = g.getImageData(0, 0, t.width, t.height).data;
  const lut = window.__blLut || (window.__blLut = Float32Array.from({ length: 256 }, (_, v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }));
  let s = 0, sy = 0, max = 0;
  for (let i = 0; i < d.length; i += 4) { s += 0.2126 * lut[d[i]] + 0.7152 * lut[d[i + 1]] + 0.0722 * lut[d[i + 2]];
    const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; sy += y; if (y > max) max = y; }
  return { L: s / (d.length / 4), Y: sy / (d.length / 4) / 255, max };
})()`;
// n stepped frames in one task; the page's beats (null on a page without __qa.beats), beat weight and the last frame's
// reading. Frames are counted too: a page without beats is placed by frames since its first step.
const STEP = (n, read) => `(() => { for (let i = 0; i < ${n}; i++) { __flowStep.advance(); __flowStep.frame(); }
  window.__blFrames = (window.__blFrames || 0) + ${n};
  const q = window.__qa || {}, b = q.beatWeight;
  return { beats: typeof q.beats === 'number' ? q.beats : null, frames: window.__blFrames, w: b && typeof b.w === 'number' ? b.w : null,
    errors: [].concat(q.errors || []).map(String).slice(0, 3), calm: !!(window.__panic && __panic.mode === 'calm'), ${read ? `m: ${MEASURE}` : 'm: null'} }; })()`;
const UP = `!!(window.__flowStep && document.readyState === 'complete' && window.__qa)`;
/** an evaluate(expr) whose every call fails after ms (default 30 s): a page that stops answering ends the row with a
 *  message, not a hang. Shared by check-shared and tools/beat-light.mjs. */
export const timed = (evaluate, ms = 30000) => expr => { let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`the page did not answer in ${ms / 1000} s`)), ms); });
  return Promise.race([evaluate(expr), late]).finally(() => clearTimeout(timer)); };
/**
 * Whether check-shared measures this page: a hosted scene (scene.html?s=…) or an own page that set.json or
 * test-set.json names (24, 11 and 27 in the show set). -> null (measure it) or why not, printed as the row
 * ("not measured: …"): no page is skipped without a word.
 */
export function whyNotMeasured(expDir, page, query) {
  if (page === 'scene.html') return new URLSearchParams(query).get('s') ? null : 'scene.html without ?s=';
  const inSets = ['set.json', 'test-set.json'].some(f => {
    try { return JSON.parse(fs.readFileSync(path.join(expDir, f), 'utf8')).scenes.some(s => s.page === page); } catch { return false; }
  });
  return inSets ? null : 'own page, in neither set (the row measures the hosted scenes and the sets\' scenes)';
}
const beatsOf = st => (st.beats !== null ? st.beats : st.frames / FRAMES_PER_BEAT);

/**
 * One load, measured: waits for the page, steps until the canvas is lit and its mean stops rising, then to the bar
 * starting at startBeat (moved on by whole bars when the page settled after it) and reads every frame from
 * LEAD_BEATS before it to the end of its bars-th bar. evaluate(expr) runs an expression in the page; sleep(ms) waits
 * on the wall clock; signal (an AbortSignal) stops it at its next step. -> { start, bars, frames: [{ beats, L, Y, w }], beatsFromPage } or { error }
 */
export async function measureBar(page, sleep, opts = {}) {
  try { return await measure(page, sleep, opts); } catch (e) { if (opts.signal && opts.signal.aborted) return { error: STOPPED }; throw e; }
}
async function measure(page, sleep, { startBeat = BEATS_PER_BAR * (DEFAULT_BAR - 1), bars = BARS, signal } = {}) {
  const evaluate = expr => (signal && signal.aborted ? Promise.reject(new Error(STOPPED)) : page(expr));
  let up = false;
  for (let i = 0; i < 150 && !up; i++) {
    if (signal && signal.aborted) return { error: STOPPED };
    up = await evaluate(UP).catch(() => false); if (!up) await sleep(100);
  }
  if (!up) return { error: 'the page did not start (no __qa or no stepped clock after 15 s)' };
  let st = await evaluate(STEP(1, true));
  // lit: the wall clock waits only while the canvas is still black (a compile that lands in real time)
  for (const t0 = Date.now(); !(st.m && st.m.max > 8);) {
    if (st.errors.length) return { error: `page error: ${st.errors.join(' | ').slice(0, 200)}` };
    if (Date.now() - t0 > READY_TIMEOUT_MS) return { error: `the canvas stayed black for ${READY_TIMEOUT_MS / 1000} s` };
    await sleep(READY_WAIT_MS);
    st = await evaluate(STEP(6, true));
  }
  // settled: the mean has stopped rising (a fade in after the compile); stepped only
  for (let n = 0, prev = st.m.L; n < SETTLE_MAX; n += SETTLE_STRETCH) {
    st = await evaluate(STEP(SETTLE_STRETCH, true));
    if (!(st.m.L > prev * SETTLE_RISE + 1e-4)) break;
    prev = st.m.L;
  }
  // the recording loop steps before it reads, so the fast-forward stops one frame before the first frame kept
  // (start - LEAD_BEATS): two loads that settled on different frames then keep the same frames
  const ONE = 1 / FRAMES_PER_BEAT, half = ONE / 2;
  let start = startBeat;
  while (beatsOf(st) > start - LEAD_BEATS - ONE + 1e-6) start += BEATS_PER_BAR;
  // to the lead-in in steps of at most a beat, then every frame read
  const before = start - LEAD_BEATS - ONE;
  for (let i = 0; i < 1000 && beatsOf(st) < before - half; i++) {
    const n = Math.max(1, Math.min(FRAMES_PER_BEAT, Math.round((before - beatsOf(st)) * FRAMES_PER_BEAT)));
    st = await evaluate(STEP(n, false));
  }
  if (beatsOf(st) < before - half) return { error: `the beats never reached the bar (at beat ${beatsOf(st).toFixed(3)}, the bar's lead-in starts at ${start - LEAD_BEATS})` };
  const frames = [], end = start + bars * BEATS_PER_BAR;
  // bounded by steps, not frames kept: a page whose beats stop would keep none and never end
  const maxSteps = Math.ceil((bars * BEATS_PER_BAR + LEAD_BEATS + 1) * FRAMES_PER_BEAT * 2);
  for (let i = 0; i < maxSteps && beatsOf(st) < end - 1e-9; i++) {
    st = await evaluate(STEP(1, true));
    if (st.errors.length) return { error: `page error: ${st.errors.join(' | ').slice(0, 200)}` };
    if (st.calm) return { error: 'panic\'s calm fallback took over' };
    if (st.m.L === null) return { error: 'no canvas to read' };
    if (beatsOf(st) >= start - LEAD_BEATS - 1e-9 && beatsOf(st) < end - 1e-9) frames.push({ beats: beatsOf(st), L: st.m.L, Y: st.m.Y, w: st.w });
  }
  if (beatsOf(st) < end - 1e-9) return { error: `the bars never ended (the page's beats stopped at ${beatsOf(st).toFixed(3)}, the bars end at ${end})` };
  return { start, bars, frames, beatsFromPage: st.beats !== null };
}

const FPB = BEATS_PER_BAR * FRAMES_PER_BEAT;   // frames a bar
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
/** the largest |a[j] - b[j]| and its j (both curves, same length) */
const maxGap = (a, b) => { let g = 0, at = null, sign = 0; for (let j = 0; j < a.length; j++) { const d = a[j] - b[j]; if (Math.abs(d) > g) { g = Math.abs(d); at = j; sign = Math.sign(d); } } return { g, at, sign }; };

/**
 * The row's numbers from two loads' frames (same start, same bars). Frames are paired by place: both loads are stepped
 * from the same time, so their frames fall on the same beats (checked to 1e-6).
 *   one bar (the rule's test, the first bar): gap, at (beats into the bar), sign, gapY, atY, meanOn, meanOff, rangeOn
 *   folded (every bar measured laid on one: frame j of the bar is the mean of frame j of each bar): fold.gap, fold.at,
 *     and fold.shape, fold.shapeAt: the same with each folded curve's own mean taken off, so what is left is the part of
 *     the light that is locked to the bar. A scene that differs from load to load (a simulation) has a one-bar gap of
 *     its own noise; its folded shape keeps the beat and averages the rest away.
 *   kick, kickSnare: the step in the 100 ms after the hits (every bar's), on minus off
 * -> { ... } or { error }
 */
export function compare(on, off) {
  if (on.start !== off.start) return { error: `the loads measured different bars (beat ${on.start} and ${off.start})` };
  const n = Math.min(on.frames.length, off.frames.length);
  for (let i = 0; i < n; i++) if (Math.abs(on.frames[i].beats - off.frames[i].beats) > 1e-6) return { error: `frame ${i} is at beat ${on.frames[i].beats} beat on and ${off.frames[i].beats} beat off` };
  const start = on.start;
  // each load's frames by bar: bar b, frame j (0..FPB-1), from the beats
  const byBar = fr => { const out = []; for (let i = 0; i < n; i++) { const x = (fr[i].beats - start) * FRAMES_PER_BEAT; if (x < -1e-6) continue;
    const k = Math.round(x), b = Math.floor(k / FPB), j = k - b * FPB; (out[b] || (out[b] = Array(FPB).fill(null)))[j] = fr[i]; } return out; };
  const A = byBar(on.frames), B = byBar(off.frames);
  const whole = [...A.keys()].filter(b => A[b] && B[b] && A[b].every(Boolean) && B[b].every(Boolean));
  if (!whole.length) return { error: 'no whole bar measured' };
  const b0 = whole[0], La = A[b0].map(f => f.L), Lb = B[b0].map(f => f.L);
  const one = maxGap(La, Lb), y = maxGap(A[b0].map(f => f.Y ?? 0), B[b0].map(f => f.Y ?? 0));
  const fold = X => Array.from({ length: FPB }, (_, j) => mean(whole.map(b => X[b][j].L)));
  const fa = fold(A), fb = fold(B), ma = mean(fa), mb = mean(fb);
  const fg = maxGap(fa, fb), sg = maxGap(fa.map(v => v - ma), fb.map(v => v - mb));
  // the step after the hit on bar beat q (0-based) of bar b: the highest of the STEP_FRAMES frames from the hit's frame,
  // minus the frame before it; on minus off, over every bar's hits
  const step = (fr, at) => { const i0 = fr.findIndex(f => f.beats >= at - 1e-9); if (i0 < 1) return null;
    return Math.max(...fr.slice(i0, i0 + STEP_FRAMES).map(f => f.L)) - fr[i0 - 1].L; };
  const hitStep = qs => { const v = whole.flatMap(b => qs.map(q => { const at = start + b * BEATS_PER_BAR + q, a = step(on.frames.slice(0, n), at), c = step(off.frames.slice(0, n), at);
    return a === null || c === null ? null : a - c; })).filter(x => x !== null); return v.length ? mean(v) : null; };
  return { gap: one.g, at: one.at === null ? null : one.at / FRAMES_PER_BEAT, sign: one.sign, gapY: y.g, atY: y.at === null ? null : y.at / FRAMES_PER_BEAT,
    meanOn: mean(La), meanOff: mean(Lb), rangeOn: Math.max(...La) - Math.min(...La),
    fold: { bars: whole.length, gap: fg.g, at: fg.at === null ? null : fg.at / FRAMES_PER_BEAT, shape: sg.g, shapeAt: sg.at === null ? null : sg.at / FRAMES_PER_BEAT, shapeSign: sg.sign, meanOn: ma, meanOff: mb },
    kick: hitStep([0, 2]), kickSnare: hitStep([1, 3]), frames: FPB };
}

/** a signed number to 3 places, '–' for none (the row's and the tool's table's steps) */
export const signed3 = x => (x === null || x === undefined ? '–' : (x >= 0 ? '+' : '') + x.toFixed(3));
/** where in the bar, as beat.fraction counted from 1 (1.00 = the downbeat) */
export const whereInBar = at => (at === null || at === undefined ? '–' : (1 + at).toFixed(2));

/**
 * Which number the row stands on. Repeatable (the control, beat on twice, within NOISE_OK on the one bar): the
 * one-bar gap, the rule's own test. Not repeatable (or no control): the folded gap, which keeps the level (an even
 * whole-frame lift on the beat stays in it), with the control's own folded gap beside it as its noise, when that is
 * within NOISE_OK too; else inconclusive (the scene differs from load to load more than the fold over BARS bars
 * averages away: read its code). -> { kind: 'one bar' | 'folded' | 'inconclusive', value, at, noise }
 */
export function verdictOf(c) {
  const k = c.noise && !c.noise.error ? c.noise : null;
  if (k && k.gap <= NOISE_OK) return { kind: 'one bar', value: c.gap, at: c.at, noise: k.gap };
  const kf = k && typeof k.foldGap === 'number' ? k.foldGap : null;   // a run saved before 25 Dec has none
  if (kf !== null && kf <= NOISE_OK) return { kind: 'folded', value: c.fold.gap, at: c.fold.at, noise: kf };
  return { kind: 'inconclusive', value: c.fold.gap, at: c.fold.at, noise: kf };
}

/** the row: { name, pass: null (report-only), detail, over } from compare()'s result, or an error text */
export function row(c) {
  if (!c || c.error) return { name: NAME, pass: null, over: null, detail: `not measured: ${c ? c.error : 'no result'}` };
  const v = verdictOf(c), over = v.kind === 'inconclusive' ? null : v.value > LIMIT;
  const k = c.noise;
  const detail = `${over ? `would fail · over ${LIMIT} · ` : ''}`
    + (v.kind === 'one bar'
      ? `one bar: largest gap ${c.gap.toFixed(3)} at beat ${whereInBar(c.at)} (${c.sign > 0 ? 'on brighter' : c.sign < 0 ? 'on darker' : 'equal'}), repeatable (control ${k.gap.toFixed(3)})`
      : `${v.kind === 'inconclusive' ? 'inconclusive: ' : ''}${k && !k.error ? `not repeatable load to load (control's one-bar gap ${k.gap.toFixed(3)})` : 'no control'}: folded over ${c.fold.bars} bars, gap ${c.fold.gap.toFixed(3)} at beat ${whereInBar(c.fold.at)}${v.noise !== null ? ` (control's ${v.noise.toFixed(3)})` : ''}, its bar-locked swing ${c.fold.shape.toFixed(3)}; one bar ${c.gap.toFixed(3)}`)
    + ` · step in 100 ms, on minus off: kick ${signed3(c.kick)}, kick + snare ${signed3(c.kickSnare)}`
    + ` · display luma Y′ gap ${c.gapY.toFixed(3)} at beat ${whereInBar(c.atY)}`
    + ` · mean L on ${c.meanOn.toFixed(3)} / off ${c.meanOff.toFixed(3)}, beat-on range ${c.rangeOn.toFixed(3)}`;
  return { name: NAME, pass: null, over, detail, kind: v.kind, value: v.value };
}

/** both loads and the comparison: open(query) -> { evaluate, sleep, close }; the beat-on bar first, the beat-off
 *  load at the same bar; when the off load settled later, the on load again at its bar (once). Then the control: a
 *  second beat-on load at the same bar, compared with the first. Its gap is the run's own noise (a scene whose state
 *  starts when a compile lands on the wall clock, a simulation that differs from load to load): a beat gap near it
 *  says nothing. */
export async function beatLight(open, query, { control = true, bars = BARS, signal } = {}) {
  const one = async (gain, startBeat) => {
    if (signal && signal.aborted) return { error: STOPPED };
    const p = await open(beatQuery(query, gain));
    try { return await measureBar(p.evaluate, p.sleep, startBeat === undefined ? { bars, signal } : { startBeat, bars, signal }); } finally { await p.close().catch(() => {}); }
  };
  let on = await one(1);
  if (on.error) return { error: `beat on: ${on.error}` };
  const off = await one(0, on.start);
  if (off.error) return { error: `beat off: ${off.error}` };
  if (off.start !== on.start) { on = await one(1, off.start); if (on.error) return { error: `beat on: ${on.error}` }; }
  const c = compare(on, off);
  let noise = null;
  if (control && !c.error) {
    const again = await one(1, on.start);
    if (again.error === STOPPED) return { error: STOPPED };   // stopped, like the other loads: not a missing control
    const k = again.error ? again : compare(on, again);
    noise = k.error ? { error: k.error } : { gap: k.gap, gapY: k.gapY, foldGap: k.fold.gap, shape: k.fold.shape };
  }
  return { ...c, noise, start: on.start, beatsFromPage: on.beatsFromPage, curves: { on: on.frames.map(f => [f.beats, f.L, f.Y]), off: off.frames.map(f => [f.beats, f.L, f.Y]) } };
}
