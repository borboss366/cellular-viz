// tools/scene-strip-frames.mjs: the pure part of tools/scene-strip.mjs, for its tests (qa/runner/test/scene-strip.test.mjs):
// the arguments, and the pages and frames of one strip from the scene's own declaration (CONTROLS, MACROS).
//
// The strip (.claude/skills/webgl-scene/SKILL.md, section 5): 8 frames across one bar with the clock locked, 4 in
// no-beat mode, 1 at each end of every range the scene declares. One page load per range end, so no end carries into
// the next. Times are in beats of the scene's clock (120 bpm: 30 stepped frames a beat).
//   ranges   the scene's CONTROLS of kind 'range' (beat first) when it declares a usable CONTROLS; else beat and its
//            MACROS (each a 0..1 range the host reads). Choices, switches, actions and DETAIL are not on the strip.
//   beat     ?beatGain=0 / ?beatGain=3: the beat fader's ends (clock.js beatGain: 0 at the bottom, 3 at the top)
//   a range of a CONTROLS scene, among its first 12: ?map=knob1.<name> (the host then holds the values, host/values.js)
//            and a knob step of -1 / +1 sent through the page's clock before the first frame: the rig's own path
//   else a MACROS entry: ?macroN=0 / 1 (host/options.js, every hosted scene)
//   else     no way to set it here: a grey cell for each end, reported, not a failure
import { SCENE_NAME } from '../experiments/host/options.js';
import { checkControls, VIRTUAL } from '../experiments/host/map.js';
import { checkPort } from './headless-lib.mjs';

export const BPM = 120, FRAMES_PER_BEAT = 3600 / BPM, BPB = 4;
export const WARMUP_BARS = 4;                       // bars before the first frame: the default --bar is 5
export const NOBEAT_SETTLE_BEATS = 5;               // one bar and 0.5 s at 120 bpm: qa/nobeat.mjs's "at target" point
export const BEAT_GAIN_ENDS = [0, 3];
export const USAGE = 'usage: node tools/scene-strip.mjs <NN-name> [--bar N (default 5)] [--port 0|8791..] [--chrome <path>]';

// argv (after node and the script) -> { scene, bar, port, chrome }; throws with the reason
export function parseArgs(argv) {
  const out = { scene: null, bar: WARMUP_BARS + 1, port: 0, chrome: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--bar' || a === '--port' || a === '--chrome') {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      if (a === '--bar') { const n = Number(v); if (!Number.isInteger(n) || n < 2 || n > 64) throw new Error(`--bar: a whole bar 2..64, after at least one bar of warm-up (got ${v})`); out.bar = n; }
      else if (a === '--port') out.port = checkPort(v);
      else out.chrome = v;
    } else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else if (out.scene) throw new Error(`one scene at a time (got ${out.scene} and ${a})`);
    else out.scene = a;
  }
  if (!out.scene) throw new Error('no scene named');
  if (!SCENE_NAME.test(out.scene)) throw new Error(`${out.scene}: a hosted scene's name, NN-name (like 16-hodge-kaleidoscope)`);
  return out;
}

// the ranges and how each is set: [{ name, label, how: 'beatGain' | 'knob' | 'macro' | 'none', macro, place }]
export function rangesOf({ CONTROLS, MACROS = [] }) {
  const macros = MACROS.map(m => m.name);
  if (CONTROLS !== undefined && checkControls(CONTROLS) === null) {
    return CONTROLS.filter(c => c.kind === 'range').map((c, i) => {
      const r = { name: c.name, label: c.label, place: i + 1, macro: macros.indexOf(c.name) + 1 || null };
      r.how = c.name === 'beat' ? 'beatGain' : r.place <= VIRTUAL ? 'knob' : r.macro ? 'macro' : 'none';
      return r;
    });
  }
  return [{ name: 'beat', label: 'beat strength', how: 'beatGain', place: 1, macro: null },
    ...MACROS.map((m, i) => ({ name: m.name, label: m.label || m.name, how: 'macro', place: i + 2, macro: i + 1 }))];
}

// what is left off the strip, for the sheet's header: the CONTROLS that are not ranges
export const notOnStrip = ({ CONTROLS }) => (Array.isArray(CONTROLS) ? CONTROLS.filter(c => c && c.kind !== 'range').map(c => `${c.name} (${c.kind})`) : []);

const fmt = b => b.toFixed(3);

// the strip's pages: [{ name, query: {..}, step: null | { control, delta, name, end }, forceAt: beat | null,
//   frames: [{ row: 'locked' | 'nobeat' | 'ends', label, beat, range?, end? }] }], and the cells no page can take
//   (cells: [{ row: 'ends', label, none: true }])
export function stripPlan(decl, { bar = WARMUP_BARS + 1 } = {}) {
  const b0 = BPB * (bar - 1), forceAt = b0 + BPB;
  const main = {
    name: 'locked + no beat', query: {}, step: null, forceAt,
    frames: [
      ...Array.from({ length: 8 }, (_, k) => ({ row: 'locked', label: `bar ${bar} · ${k}/8`, beat: b0 + k / 2 })),
      ...Array.from({ length: 4 }, (_, j) => ({ row: 'nobeat', label: `no beat ${j + 1}`, beat: forceAt + NOBEAT_SETTLE_BEATS + BPB * j })),
    ],
  };
  const pages = [main], cells = [];
  for (const r of rangesOf(decl)) {
    for (const end of [0, 1]) {
      const label = `${r.name} = ${end}`, frame = { row: 'ends', label, beat: b0, range: r.name, end };
      if (r.how === 'beatGain') pages.push({ name: label, query: { beatGain: String(BEAT_GAIN_ENDS[end]) }, step: null, forceAt: null, frames: [{ ...frame, label: `${label} (beatGain ${BEAT_GAIN_ENDS[end]})` }] });
      else if (r.how === 'knob') pages.push({ name: label, query: { map: `knob1.${r.name}` }, step: { control: 'knob1', delta: end ? 1 : -1, name: r.name, end }, forceAt: null, frames: [frame] });
      else if (r.how === 'macro') pages.push({ name: label, query: { [`macro${r.macro}`]: String(end) }, step: null, forceAt: null, frames: [frame] });
      else cells.push({ row: 'ends', label: `${label}: no way to set it here (range ${r.place}, past the host's ${VIRTUAL})`, none: true, range: r.name, end });
    }
  }
  return { pages, cells };
}

// a page's frames whole bars later, with the labels' bar numbers (a page that settled after bar N's downbeat)
export const shiftPage = (pg, bars) => ({ ...pg, forceAt: pg.forceAt === null ? null : pg.forceAt + BPB * bars,
  frames: pg.frames.map(f => ({ ...f, beat: f.beat + BPB * bars, label: f.label.replace(/^bar (\d+)/, (_, b) => `bar ${+b + bars}`) })) });

// whole bars a page's frames move on when it settled after its first frame's beat: none when it settled on or before
// it (within missed()'s half frame: float noise is not late), else the bars to the first downbeat at or after it (an
// exact bar boundary is that bar, not the next)
export function barsToShift(settledAt, first, perBeat = FRAMES_PER_BEAT) {
  if (!(settledAt > first) || !missed(settledAt, first, perBeat)) return 0;
  return Math.ceil((settledAt - first) / BPB - 1e-9);
}

// the ready wait's decision after a stretch of frames. While the canvas is still black, a page that failed stops the
// wait at once, with its own error (an uncaught exception, __qa.errors, panic's calm fallback, a lost WebGL context),
// not 10 s later as a black frame. Once lit, the page goes on; its errors are reported at the page's end as before.
//   { lum: { max }, health: { errors: [text], calm, lost }, thrown: [text], waitedMs, timeoutMs, blackMax }
//   -> { state: 'lit' | 'error' | 'timeout' | 'wait', reason }
export function readyCheck({ lum, health = {}, thrown = [], waitedMs = 0, timeoutMs = 10000, blackMax = 8 }) {
  if (lum && lum.max > blackMax) return { state: 'lit', reason: null };
  const why = [];
  const errs = [...thrown, ...(health.errors || [])].map(e => String(e).split('\n')[0]);
  const seen = new Map(); for (const e of errs) seen.set(e, (seen.get(e) || 0) + 1);   // the same error each frame: once, counted
  if (errs.length) why.push(`page error: ${[...seen].map(([e, n]) => (n > 1 ? `${e} (x${n})` : e)).join(' | ').slice(0, 600)}`);
  if (health.calm) why.push("panic's calm fallback took over");
  if (health.lost) why.push(`${health.lost} WebGL context(s) lost`);
  if (why.length) return { state: 'error', reason: `${why.join('; ')} (while the canvas was still black)` };
  if (waitedMs > timeoutMs) return { state: 'timeout', reason: `the scene drew nothing lit in ${timeoutMs / 1000} s of real time (brightest luma ${lum ? lum.max.toFixed(1) : '-'})` };
  return { state: 'wait', reason: null };
}

// stepped frames from the beat the page is at to a target beat; null when the target is already behind
export function framesTo(beats, target, perBeat = FRAMES_PER_BEAT) {
  const n = Math.round((target - beats) * perBeat);
  return n < 0 ? null : n;
}
// a frame more than half a frame from its beat missed it
export const missed = (beats, target, perBeat = FRAMES_PER_BEAT) => Math.abs(beats - target) > 0.5 / perBeat + 1e-9;
export const beatLabel = fmt;
