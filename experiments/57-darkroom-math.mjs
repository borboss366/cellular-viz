// 57 The Darkroom: the maths apart from the drawing (node can run it; qa/runner/test/darkroom57.test.mjs checks it).
// Screen coordinates here are the frame's uv: x 0..1 left to right, y 0..1 bottom to top (GL's). Time is beats.
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const clamp01 = x => clamp(x, 0, 1);
export const lerp = (a, b, t) => a + (b - a) * t;
const val = (v, d = 0.5) => (Number.isFinite(v) ? clamp01(v) : d);
export const smooth = x => { const t = clamp01(x); return t * t * (3 - 2 * t); };

// a seeded random number 0..1 for (seed, i, k): no Math.random in a scene
export function rnd(seed, i, k = 0) {
  let h = (Math.imul(seed | 0, 374761393) ^ Math.imul(i | 0, 668265263) ^ Math.imul((k + 17) | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h = Math.imul(h, 2246822519); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

// ---- the finished picture's rules (docs/CELLULAR_VIZ_BRIEF_PHOTO_FACTORY.md, "The scene")
export const MAX_HEIGHT = 0.6;      // the brief: at most 60 % of the height
export const PRINT_HEIGHT = 0.56;   // what it takes when it fits
export const MAX_WIDTH = 0.8;       // a wide one stops here, its height shrinks to keep it uncropped
export const PRINT_TOP = 0.08;      // gap above the print; the line of text goes under it
// the print's peak light (the brief: "limits the print's peak light"): one scale on every pixel and channel, so no
// colour changes and nothing in the picture moves; the bright test card reaches 0.88 of white, not 1
export const PEAK = 0.88;

/** where a picture of w x h pixels goes in a frame of fw x fh: uncropped, its own shape, at most 60 % of the height,
 *  centred across, near the top so its line fits under it. { x, y, w, h } in uv (y up: y is the bottom edge). */
export function printRect(w, h, fw, fh) {
  const fa = fw / fh, a = (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) ? w / h : 1;
  let ph = PRINT_HEIGHT, pw = ph * a / fa;
  if (pw > MAX_WIDTH) { pw = MAX_WIDTH; ph = pw * fa / a; }
  ph = Math.min(ph, MAX_HEIGHT); pw = ph * a / fa;
  return { x: 0.5 - pw / 2, y: 1 - PRINT_TOP - ph, w: pw, h: ph };
}

// ---- one picture's life (ideas, section 4): arrive 3 bars (threads 2, lock 1), hold, leave 1 bar
export const ARRIVE_BARS = 3, LOCK_BARS = 1, LEAVE_BARS = 1;
export const PHASE = /** @type {const} */ ({ arrive: 'arrive', hold: 'hold', leave: 'leave' });
export const holdBars = v => Math.round(lerp(4, 8, val(v, 0)));   // the hold control: 4 bars (the brief) … 8

/** the timeline at a beat: which turn n (one picture a turn), the phase, and how far each part is.
 *  lock: 0 threads … 1 the picture; it reaches 1 exactly on the downbeat that starts the hold.
 *  swirl: how far the currents carry the picture's pixels: exactly 0 from the start of the hold to its end.
 *  leave: 0 … 1 over the last bar, the colours pouring off. caption: the line's opacity. */
export function timeline(beats, { bpb = 4, hold = 4 } = {}) {
  const B = Math.max(1, Math.round(bpb) || 4), len = (ARRIVE_BARS + hold + LEAVE_BARS) * B;
  const b = Number.isFinite(beats) ? beats : 0, n = Math.floor(b / len), u = b - n * len;
  const aEnd = ARRIVE_BARS * B, hEnd = aEnd + hold * B, lockStart = (ARRIVE_BARS - LOCK_BARS) * B;
  if (u < aEnd) {
    const lock = u < lockStart ? 0 : smooth((u - lockStart) / (LOCK_BARS * B));
    return { n, u, len, phase: PHASE.arrive, lock, swirl: 1 - lock, leave: 0, arrive: clamp01(u / lockStart), caption: 0 };
  }
  if (u < hEnd) {
    // the line fades in over the hold's first beat and out over its last
    const caption = Math.min(clamp01(u - aEnd), clamp01(hEnd - u));
    return { n, u, len, phase: PHASE.hold, lock: 1, swirl: 0, leave: 0, arrive: 1, caption };
  }
  const leave = smooth((u - hEnd) / (LEAVE_BARS * B));
  return { n, u, len, phase: PHASE.leave, lock: 1 - leave, swirl: leave, leave, arrive: 1, caption: 0 };
}

/** which item a turn shows: the list in order, round and round. Two in a row are never the same when there are two or
 *  more (the brief: "never the same one twice in a row"); -1 with none */
export const itemAt = (n, count) => (count > 0 ? ((n % count) + count) % count : -1);

/** the turns as the scene keeps them: a change of the hold takes effect at the next turn, never cutting the picture
 *  that holds (review 1 of #725: from the total beats alone, a new hold jumped turns). keep: the last call's, or null.
 *  A jump of the clock (back, or more than a bar ahead) starts again from the beats alone, with the hold as it is.
 *  -> { keep, tl } (tl as timeline's, its n the turn counted from the start). */
export function turnAt(keep, beats, { bpb = 4, hold = 4 } = {}) {
  const B = Math.max(1, Math.round(bpb) || 4), b = Number.isFinite(beats) ? beats : 0;
  const jumped = !keep || b < keep.last - 1e-6 || b - keep.last > B;
  // the hold as kept, except after a jump, or once a turn has ended (the new hold from that turn's start)
  let k = jumped ? { b0: 0, n0: 0, hold, last: b } : { ...keep, last: b };
  let tl = timeline(b - k.b0, { bpb: B, hold: k.hold });
  if (tl.n !== 0) {
    k = { b0: k.b0 + tl.n * tl.len, n0: k.n0 + tl.n, hold: jumped ? k.hold : hold, last: b };
    tl = timeline(b - k.b0, { bpb: B, hold: k.hold });
  }
  return { keep: k, tl: { ...tl, n: k.n0 + tl.n } };
}

/** the item a turn shows, with the skips the next action asked for: never the one the turn before showed, when there
 *  are two or more (a skip of count - 1 would land on it: one more then). -> { idx, offset } (offset to keep) */
export function pickItem(n, offset, count, prevIdx) {
  if (!(count > 0)) return { idx: -1, offset };
  let idx = itemAt(n + offset, count);
  if (count > 1 && idx === prevIdx) { offset += 1; idx = itemAt(n + offset, count); }
  return { idx, offset };
}

/** how strong the picture's own threads are drawn (the final pass multiplies them in). B1: what pours off becomes the
 *  pigment the next picture's threads start from, so nothing jumps at a turn (review 3 of #725: at a leave's end the
 *  old threads were at full strength and the next frame drew new ones). Arriving they grow from 0 out of the pigment
 *  over the first THREAD_IN of the arrival; leaving they fade to 0 over its second half, once poured into the pigment. */
export const THREAD_IN = 0.35;
export function threadsOf(tl) {
  if (!tl) return 0;
  if (tl.phase === PHASE.arrive) return smooth(clamp01(tl.arrive / THREAD_IN));
  if (tl.phase === PHASE.leave) return 1 - smooth(clamp01((tl.leave - 0.5) / 0.5));
  return 1;
}

/** a picture not ready on its turn's first frame (a slow load, a late list, a jump of the clock into the turn) never
 *  appears at full light in one frame (reviews 3 and 4 of #725; the brief: no flashing): from the frame it is ready it
 *  arrives as threads and locks over LATE_BEATS, whatever the phase; one still not ready when the leave starts stays
 *  out for the turn. keep: the last call's, or null. -> { keep, show, lock } (lock null: the timeline's own) */
export const LATE_BEATS = 2;
export function lateEntry(keep, { n, phase, ready, beats }) {
  const k = keep && keep.n === n ? { ...keep } : { n, first: true, late: false, at: null };
  if (k.first) { k.first = false; k.late = !ready; }
  if (!k.late) return { keep: k, show: ready, lock: null };
  if (ready && k.at === null && phase !== PHASE.leave) k.at = beats;
  if (k.at === null) return { keep: k, show: false, lock: 0 };
  return { keep: k, show: ready, lock: smooth(clamp01((beats - k.at) / LATE_BEATS)) };
}

/** what the passes draw from the timeline and a late picture's own arrival: each of lock, threads and line the lesser
 *  of the two, so neither path can jump the other up in one frame (the leave's first frame included) */
export function viewOf(tl, lateLock) {
  const threads = threadsOf(tl);
  if (lateLock === null || lateLock === undefined) return { ...tl, threads };
  const lock = Math.min(tl.lock, lateLock);
  return { ...tl, lock, swirl: 1 - lock, caption: Math.min(tl.caption, lateLock), threads: Math.min(threads, clamp01(lateLock / THREAD_IN)) };
}

// ---- the drops: beside the picture, never on it
export const DROP_MARGIN = 0.05;   // uv kept clear round the print
/** where drop k lands, in uv, outside the print (with its margin) and inside the frame; its ring's size and height */
export function dropAt(k, seed, rect) {
  for (let tries = 0; tries < 16; tries++) {
    const x = lerp(0.06, 0.94, rnd(seed, k, 21 + tries * 2)), y = lerp(0.08, 0.92, rnd(seed, k, 22 + tries * 2));
    if (!rect || x < rect.x - DROP_MARGIN || x > rect.x + rect.w + DROP_MARGIN || y < rect.y - DROP_MARGIN || y > rect.y + rect.h + DROP_MARGIN)
      return { x, y, r: lerp(0.010, 0.022, rnd(seed, k, 5)), h: lerp(0.6, 1.0, rnd(seed, k, 6)) };
  }
  // a print so wide nothing was found beside it: the frame's lower corners, which a print never reaches
  const left = rnd(seed, k, 7) < 0.5;
  return { x: left ? 0.06 : 0.94, y: 0.06, r: 0.014, h: 0.8 };
}
// in no-beat mode a drop falls now and then: every QUIET_BEATS beats, at a seeded place
export const QUIET_BEATS = 6;

// ---- the beat
export const BEAT = { G_MAX: 2, ENERGY_ON: 0.5, ENERGY_OFF: 0.25 };   // energy: the kick band's rise and fall (50's)
export const beatGain = g => clamp(Number.isFinite(g) ? g : 1, 0, 3);

// ---- the ranges: 0..1, the middle is the look as built
export const wildOf = v => lerp(0.35, 1.65, val(v));        // the currents: how strong the stirring is
export const dropsOf = v => lerp(0, 2, val(v));             // the drops' rings: height (0 none)
export const lightOf = v => lerp(0.45, 1.55, val(v));       // the lamp: glints and caustics
export const intensityOf = m => 0.6 + 0.8 * (Number.isFinite(m) ? clamp01(m) : 0.5);

// ---- the pigment: optical density (−log reflectance), so colours mix like paint (50 Paint Water's rule)
const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const hexLinear = h => [1, 3, 5].map(i => lin(parseInt(h.slice(i, i + 2), 16) / 255));
export const density = rgb => rgb.map(c => -Math.log(clamp(c, 0.012, 0.98)));
// the pigment the tray starts with, before the first guest: the darkroom's own ambers and reds
export const START_PIGMENT = ['#c81e1e', '#ffb46a', '#7a2a12', '#d8641e'];
export const PALETTE = { black: '#000000', safelight: '#c81e1e', amber: '#ffb46a' };
