// 30 · Glyph Rain: the maths, apart from the drawing (node runs this file; qa/runner/test/glyphrain30.test.mjs checks
// it). The scene (30-glyph-rain.mjs) draws what these functions say: the grid, the seeded streams and their stepped
// fall, the density, the kick's rings and what their wavefront does to a cell (with its cap), the break's shards and
// their return, the hues (mixed in Oklab), the character sets, the beat gain's caps and the no-beat activity.
// Nothing here reads a clock or an unseeded random source: every value comes from the seed, the beat or its arguments.

export const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const smoother = x => { const t = clamp01(x); return t * t * t * (t * (t * 6 - 15) + 10); };

// ---------------------------------------------------------------- seeded numbers
export function mulberry32(a) {
  let s = a >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const hash3 = (a, b, c) => (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(c | 0, 83492791)) >>> 0;
const rngOf = (seed, a, b) => mulberry32(hash3(seed, a, b));

// ---------------------------------------------------------------- the grid
// 27 rows at any size; a cell is 0.6 as wide as it is tall, so 960x540 gives 80 columns of 12x20 px cells
export const ROWS = 27, CELL_ASPECT = 0.6, MAX_COLS = 256;
export const colsFor = (w, h) => clampN(Math.round((w > 0 && h > 0 ? w / h : 16 / 9) * ROWS / CELL_ASPECT), 1, MAX_COLS);

// ---------------------------------------------------------------- the speed knob: the beat division
// one cell per quarter, eighth or sixteenth of a beat (4, 8 or 16 steps a beat) for the fastest columns; each column
// steps on every 1st, 2nd or 4th of those divisions (its seeded speed), so the fall is always on the music's grid
export const DIVISIONS = [4, 8, 16];
export const divisionOf = k => DIVISIONS[Math.min(DIVISIONS.length - 1, Math.floor(clamp01(k) * DIVISIONS.length))];
export const FACTORS = [1, 2, 4];          // a column's divisions per cell
export const FACTOR_WEIGHTS = [0.3, 0.45, 0.25];

// ---------------------------------------------------------------- the streams
// a column's lasting traits from the seed (its speed factor and its place in the density order); each life of the
// column (one stream falling top to bottom) has its own length, brightness and the gap before it
export const STREAM = { LEN_MIN: 10, LEN_MAX: 25, BRIGHT_MIN: 0.4, BRIGHT_MAX: 1, GAP_MAX: 4, MAX_STEPS: 64 };
export function columnTraits(seed, cols) {
  const r = rngOf(seed, 3001, cols);
  const order = Array.from({ length: cols }, (_, i) => i);
  for (let i = cols - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const rank = new Float64Array(cols);
  order.forEach((c, i) => { rank[c] = (i + 0.5) / cols; });
  return Array.from({ length: cols }, (_, c) => {
    const u = r();
    const f = u < FACTOR_WEIGHTS[0] ? 0 : u < FACTOR_WEIGHTS[0] + FACTOR_WEIGHTS[1] ? 1 : 2;
    return { factor: FACTORS[f], rank: rank[c] };
  });
}
export function lifeOf(seed, col, life) {
  const r = rngOf(seed, col + 1, life + 7);
  return {
    len: STREAM.LEN_MIN + Math.floor(r() * (STREAM.LEN_MAX - STREAM.LEN_MIN + 1)),
    bright: STREAM.BRIGHT_MIN + (STREAM.BRIGHT_MAX - STREAM.BRIGHT_MIN) * r(),
    gap: Math.floor(r() * (STREAM.GAP_MAX + 1)),
  };
}

// density: the share of columns that may run. At density 0 it is FLOOR whatever the bass, so about a third still run
// (gaps between lives cost a little); the bass lifts the rest
export const DENSITY = { FLOOR: 0.45, BASS_LO: 0.6 };
export const densityFrac = (k, bass) => DENSITY.FLOOR + (1 - DENSITY.FLOOR) * clamp01(k) * (DENSITY.BASS_LO + (1 - DENSITY.BASS_LO) * clamp01(bass));

// S.head[c]: the head's row (0 the top row; the stream runs from head - len + 1 to head); on[c]: running; wait[c]:
// divisions left before an idle column may start again
export function streamsCreate(seed, cols, rows = ROWS, frac = densityFrac(0.5, 0.5)) {
  const traits = columnTraits(seed, cols);
  const S = { seed, cols, rows, traits, head: new Float64Array(cols), on: new Uint8Array(cols), life: new Uint32Array(cols), wait: new Uint8Array(cols),
    len: new Float64Array(cols), bright: new Float64Array(cols), steps: 0, running: 0 };
  // start mid-fall, so the first second already looks like the scene
  const r = rngOf(seed, 4001, cols);
  for (let c = 0; c < cols; c++) {
    const L = lifeOf(seed, c, 0);
    S.len[c] = L.len; S.bright[c] = L.bright; S.wait[c] = L.gap;
    S.on[c] = traits[c].rank < frac ? 1 : 0;
    S.head[c] = Math.floor(r() * (rows + L.len));
  }
  S.running = runningCount(S);
  return S;
}
// one division of column c: the head moves one cell; a stream whose tail has left the bottom ends; an idle column
// starts a new life at the top once its gap is over and the density lets it
// starts at once, gap or not, while fewer than a third of the columns run ("dark, never empty")
export const minRunning = cols => Math.ceil(cols / 3);
export function columnStep(S, c, frac) {
  if (S.on[c]) {
    S.head[c] += 1;
    if (S.head[c] - S.len[c] + 1 >= S.rows) { S.on[c] = 0; S.running--; S.life[c]++; const L = lifeOf(S.seed, c, S.life[c]); S.len[c] = L.len; S.bright[c] = L.bright; S.wait[c] = L.gap; }
  } else if (S.traits[c].rank < frac && (S.wait[c] === 0 || S.running < minRunning(S.cols))) { S.on[c] = 1; S.running++; S.head[c] = 0; S.wait[c] = 0; }
  else if (S.wait[c] > 0) S.wait[c]--;
}
// the beat moved from b0 to b1: each column takes one step per division of its own that the beat crossed. A jump of
// the clock (backwards, or more than 4 beats: a seek, forceDrop) steps nothing, so a still never smears
export function streamsAdvance(S, b0, b1, spb, frac) {
  if (!(Number.isFinite(b0) && Number.isFinite(b1)) || b1 < b0 || b1 - b0 > 4) return 0;
  let total = 0;
  for (let c = 0; c < S.cols; c++) {
    const per = spb / S.traits[c].factor;
    const n = Math.min(STREAM.MAX_STEPS, Math.floor(b1 * per) - Math.floor(b0 * per));
    for (let i = 0; i < n; i++) columnStep(S, c, frac);
    total += n;
  }
  S.steps += total;
  return total;
}
export function runningCount(S) { let n = 0; for (let c = 0; c < S.cols; c++) n += S.on[c]; return n; }
// a cell's light in its stream: 1 at the head, falling to almost nothing at the tail; null outside the stream
export function cellLight(k, len) {
  if (!(k >= 0 && k < len)) return 0;
  return Math.pow(1 - k / len, 1.6);
}

// ---------------------------------------------------------------- the beat gain: the wave's strength
// g = clock.beatGain(?beatKnob) (1 untouched, 0 knob down, 3 top) or ?beatGain. It scales only the wave: the push
// (cells, outward), the brightening toward the accent, the colour split at the edge. Each has a cap; on top, the sum
// of every ring's push at one point is clamped to DISP_CAP cells.
export const BEAT = { G_MAX: 3, PUSH: 0.45, PUSH_CAP: 1.0, BRIGHT: 0.45, BRIGHT_CAP: 0.8, SPLIT: 0.1, SPLIT_CAP: 0.2, DISP_CAP: 1.2 };
export function beatTerms(g) {
  const gg = Number.isFinite(g) ? clampN(g, 0, BEAT.G_MAX) : 1;
  return { g: gg, push: Math.min(BEAT.PUSH_CAP, BEAT.PUSH * gg), bright: Math.min(BEAT.BRIGHT_CAP, BEAT.BRIGHT * gg), split: Math.min(BEAT.SPLIT_CAP, BEAT.SPLIT * gg) };
}

// ---------------------------------------------------------------- the rings
// Positions are in screen heights from the top left (x 0..aspect, y 0..1). A ring crosses REACH screen heights in a
// beat (at the tempo when it started); the first beat of a bar sends a bigger, slower one. Its amplitude rises in
// ATTACK_S and fades as it nears the end of its reach, so it never pops out.
export const RING = { REACH: 1.6, BEATS: 1, BIG_REACH: 2.2, BIG_BEATS: 1.6, WIDTH: 0.045, BIG_WIDTH: 0.065, BIG_AMP: 1.35, ATTACK_S: 0.03,
  MAX: 6, MIN_APART: 0.35, MARGIN: 0.12, ENERGY_ON: 0.45, ENERGY_GAP_S: 0.2 };
export const ringsCreate = () => ({ list: [], started: 0, fromEnergy: 0, prev: null, prevKick: 0, lastEnergyAt: -1e9 });
// the n-th ring's centre from the seed, never within MIN_APART of the one before (so never the same twice in a row)
export function ringCentre(seed, n, prev, aspect = 16 / 9) {
  const r = rngOf(seed, 5003, n);
  const pick = () => [aspect * (RING.MARGIN + (1 - 2 * RING.MARGIN) * r()), RING.MARGIN + (1 - 2 * RING.MARGIN) * r()];
  let p = pick();
  for (let i = 0; i < 12 && prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < RING.MIN_APART; i++) p = pick();
  if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < RING.MIN_APART) p = [prev[0] < aspect / 2 ? prev[0] + aspect / 2 : prev[0] - aspect / 2, 1 - prev[1]];   // mirror: far away
  return p;
}
// start a ring at t0 (seconds, the frame clock); amp 0..1 (the beat weight, or the music's kick in no-beat mode)
export function ringAdd(R, { seed = 1, t0, amp, big = false, bpm = 120, aspect = 16 / 9 }) {
  const a = clamp01(amp);
  if (!(a > 0.02) || !Number.isFinite(t0)) return false;
  const c = ringCentre(seed, R.started, R.prev, aspect);
  const beatS = 60 / (bpm > 0 ? bpm : 120);
  const reach = big ? RING.BIG_REACH : RING.REACH;
  R.list.push({ id: R.started, x: c[0], y: c[1], t0, amp: a * (big ? RING.BIG_AMP : 1), big, speed: reach / ((big ? RING.BIG_BEATS : RING.BEATS) * beatS), reach,
    width: big ? RING.BIG_WIDTH : RING.WIDTH });
  R.prev = c; R.started++;
  while (R.list.length > RING.MAX) R.list.shift();
  return true;
}
export const ringRadius = (ring, t) => Math.max(0, t - ring.t0) * ring.speed;
// the ring's strength at time t: a short rise, then a fade over the last 40 % of its reach
export function ringEnv(ring, t) {
  const age = t - ring.t0;
  if (!(age >= 0)) return 0;
  const r = ringRadius(ring, t);
  return ring.amp * Math.min(1, age / RING.ATTACK_S) * (1 - smooth(0.6 * ring.reach, ring.reach, r));
}
export const ringAlive = (ring, t) => t - ring.t0 >= 0 && ringRadius(ring, t) < ring.reach;
// no-beat mode: a ring on the music's own kick (audio-in's energy.kick crossing ENERGY_ON upwards)
export function energyOnset(R, kick, t) {
  const k = Number.isFinite(kick) ? kick : 0, on = k > RING.ENERGY_ON && R.prevKick <= RING.ENERGY_ON && t - R.lastEnergyAt >= RING.ENERGY_GAP_S;
  R.prevKick = k;
  if (on) R.lastEnergyAt = t;
  return on;
}
// the wavefront's profile across it, x = (distance - radius) / width: a push out at the front with a small pull back
// behind it (the spring), and the front's light; both 0 a few widths away
export const pushProfile = x => Math.exp(-x * x) - 0.3 * Math.exp(-(x + 1.8) * (x + 1.8));
export const frontProfile = x => Math.exp(-x * x);
// what the rings do at point p (screen heights) at time t: the push in cells (summed, then clamped to DISP_CAP), the
// front's strength (0..1, for the brightening, the glyph swap and the split) and the id of the strongest front
export function waveAt(px, py, rings, t, terms) {
  let dx = 0, dy = 0, front = 0, id = -1;
  for (const ring of rings) {
    const e = ringEnv(ring, t);
    if (!(e > 0)) continue;
    const vx = px - ring.x, vy = py - ring.y, d = Math.hypot(vx, vy), x = (d - ringRadius(ring, t)) / ring.width;
    if (Math.abs(x) > 5) continue;
    const p = terms.push * e * pushProfile(x);
    if (d > 1e-6) { dx += vx / d * p; dy += vy / d * p; }
    const f = Math.min(1, e) * frontProfile(x);
    if (f > front) { front = f; id = ring.id; }
  }
  const m = Math.hypot(dx, dy);
  if (m > BEAT.DISP_CAP) { dx *= BEAT.DISP_CAP / m; dy *= BEAT.DISP_CAP / m; }
  return { dx, dy, front, id };
}
// the rings as the shader reads them: MAX x [x, y, radius, push] and MAX x [width, front, id, 0]; drops finished ones
export function ringUniforms(R, t, terms, a = new Float32Array(4 * RING.MAX), b = new Float32Array(4 * RING.MAX)) {
  R.list = R.list.filter(r => t - r.t0 < 0 || ringAlive(r, t));
  a.fill(0); b.fill(0);
  let peak = 0, n = 0;
  for (const ring of R.list) {
    const e = ringEnv(ring, t);
    if (!(e > 0)) continue;
    a[4 * n] = ring.x; a[4 * n + 1] = ring.y; a[4 * n + 2] = ringRadius(ring, t); a[4 * n + 3] = terms.push * e;
    b[4 * n] = ring.width; b[4 * n + 1] = Math.min(1, e); b[4 * n + 2] = ring.id % 4096;
    peak = Math.max(peak, terms.push * e);
    n++;
  }
  return { a, b, n, peak };
}

// ---------------------------------------------------------------- the break
// The picture cracks along LINES straight lines (up to 29 shards); each shard slips by its own offset (cells, at most
// CAP) and slides back over a bar. Shard = which side of each line a point is on (a bitmask). At most once per
// EVERY_BARS bars; the section's break comes on its first bar.
export const BREAK = { LINES: 7, CAP: 3, MIN: 1, RISE_BEATS: 0.25, HOLD_BEATS: 1, EVERY_BARS: 8 };
export function breakLines(seed, n, aspect = 16 / 9) {
  const r = rngOf(seed, 6007, n);
  return Array.from({ length: BREAK.LINES }, () => {
    const px = aspect * (0.1 + 0.8 * r()), py = 0.1 + 0.8 * r(), a = Math.PI * r();
    const nx = -Math.sin(a), ny = Math.cos(a);
    return [nx, ny, nx * px + ny * py];   // the line: nx x + ny y = c
  });
}
export function shardOf(px, py, lines) {
  let m = 0;
  lines.forEach(([nx, ny, c], j) => { if (nx * px + ny * py > c) m |= 1 << j; });
  return m;
}
// every possible shard's offset (cells), 2^LINES of them: a seeded direction and a length in MIN..CAP
export function shardOffsets(seed, n) {
  const out = new Float32Array(2 << BREAK.LINES);
  for (let m = 0; m < 1 << BREAK.LINES; m++) {
    const r = rngOf(seed, 7001 + n, m), a = 2 * Math.PI * r(), d = BREAK.MIN + (BREAK.CAP - BREAK.MIN) * r();
    out[2 * m] = Math.cos(a) * d; out[2 * m + 1] = Math.sin(a) * d * 0.5;   // less up and down: rows stay legible
  }
  return out;
}
export const breakLength = bpb => BREAK.HOLD_BEATS + (bpb > 0 ? bpb : 4);
// how far apart the shards are, 0..1, a beats after the break: apart in a quarter beat, held to the first beat's end,
// then together over a bar (smootherstep, flat at both ends); exactly 0 before it and from its end on
export function breakEnv(a, bpb = 4) {
  if (!(a > 0) || a >= breakLength(bpb)) return 0;
  if (a < BREAK.RISE_BEATS) return smooth(0, BREAK.RISE_BEATS, a);
  if (a < BREAK.HOLD_BEATS) return 1;
  return Math.max(0, 1 - smoother((a - BREAK.HOLD_BEATS) / (bpb > 0 ? bpb : 4)));
}
export const breakAllowed = (lastAt, now, bpb = 4) => lastAt === null || lastAt === undefined || !Number.isFinite(lastAt) || now - lastAt >= BREAK.EVERY_BARS * bpb || now < lastAt;
// a shard's offset now (cells): its full offset times the envelope; [0, 0] exactly once the break is over
export function shardOffsetAt(offsets, m, env) {
  if (!(env > 0)) return [0, 0];
  return [offsets[2 * m] * env, offsets[2 * m + 1] * env];
}

// ---------------------------------------------------------------- the section (16 bars): hue and character set
export const SECTION_BARS = 16;
export const HUES = [
  { name: 'amber', hex: '#ffb347' }, { name: 'cyan', hex: '#3fe0ff' }, { name: 'magenta', hex: '#ff4fa3' },
  { name: 'green', hex: '#59ff8a' }, { name: 'violet', hex: '#9a7bff' },
];
export const ACCENT = '#f4fbff';
export const COLOUR_CYCLE_AT = 0.9;   // the colour knob from here up: the hue moves on each section
// the colour knob: 0..0.9 picks one of the five hues; the top cycles them by section, from a seeded start
export function hueOf(k, section, seed = 1) {
  const x = clamp01(k);
  if (x >= COLOUR_CYCLE_AT) return { index: ((hash3(seed, 811, 3) % HUES.length) + Math.max(0, section | 0)) % HUES.length, cycling: true };
  return { index: Math.min(HUES.length - 1, Math.floor(x / COLOUR_CYCLE_AT * HUES.length)), cycling: false };
}
// the character sets (our own selection): drawn once at load into one texture, one set at a time
export const SETS = [
  { name: 'digits', chars: '0123456789+-=*/%<>#' },
  { name: 'brackets', chars: '()[]{};:,.!?|&@$~^_' },
  { name: 'lines', chars: '─│┌┐└┘├┤┬┴┼═║╔╗╚╝╬╭╮╯╰╱╲' },
  { name: 'maths', chars: '∑∫∂∇∞≈≠≤≥±√∏∆πλμσφψΩθαβγδε' },
];
export const SET_SLOTS = 32;   // glyphs per set in the texture
// the set for a section: every second section moves on one; the button adds its own steps on top
export const setOf = (seed, section, presses = 0) => (((hash3(seed, 907, 5) % SETS.length) + Math.floor(Math.max(0, section) / 2) + presses) % SETS.length + SETS.length) % SETS.length;

// ---------------------------------------------------------------- colour (Oklab mixing, as 28 Aurora)
export const hexToSrgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
export const srgbToLinear = c => c.map(v => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
export function linearToOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
export function oklabToLinear([L, A, B]) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.2914855480 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s].map(v => Math.max(0, v));
}
export const HUE_LAB = HUES.map(h => linearToOklab(srgbToLinear(hexToSrgb(h.hex))));
export const ACCENT_LINEAR = srgbToLinear(hexToSrgb(ACCENT));
export const HUE_EASE_S = 1.5;
export const smoothTo = (cur, target, dt, tau) => cur + (target - cur) * (1 - Math.exp(-Math.max(0, dt) / tau));

// ---------------------------------------------------------------- silence and no-beat mode (as 28 Aurora)
// activity 0..1: 1 on a confident beat (beat weight 1), else the music's loudness. It gates the section's break (no
// break in silence) and calms the glint
export const ACT = { ENERGY_K: 1.6, ATTACK_S: 0.4, RELEASE_S: 3.0, BREAK_MIN: 0.5 };
export const activityTarget = (w, level) => clamp01(w) + (1 - clamp01(w)) * clamp01((Number.isFinite(level) ? level : 0) * ACT.ENERGY_K);
export function activityStep(a, target, dt) {
  const x = clamp01(a), tg = clamp01(target), d = Math.max(0, Number.isFinite(dt) ? dt : 0);
  return x + (tg - x) * (1 - Math.exp(-d / (tg > x ? ACT.ATTACK_S : ACT.RELEASE_S)));
}
// the highs make heads glint: up to GLINT more light on a head, never on the whole frame
export const GLINT = 0.6;
export const glintOf = highs => GLINT * clamp01(highs);

// what the comfort rules promise, in numbers (__qa.comfort)
export const COMFORT = { DISP_CAP_CELLS: BEAT.DISP_CAP, BREAK_CAP_CELLS: BREAK.CAP, BREAK_EVERY_BARS: BREAK.EVERY_BARS, DENSITY_FLOOR: DENSITY.FLOOR,
  RING_WIDTH: RING.WIDTH, RING_BIG_WIDTH: RING.BIG_WIDTH };
