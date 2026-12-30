// 56 · The Night Shift: the maths node can run (the scene skill, section 2: maths apart from drawing). Everything here
// is a pure function of the clock's beats and the list, so a seek, a still and a test all see the same factory.
// The scene's page: docs/scenes/56-night-shift.md. The brief: docs/CELLULAR_VIZ_BRIEF_PHOTO_FACTORY.md (#515).
//
// The frame is laid out in screen heights: y 0 (bottom) to 1 (top), x 0 to 16/9 on a 16:9 window (the camera keeps the
// height and centres the width on other windows).
//
// The rhythm (the approved look, version A):
//   - two belts: photos on the upper one step on beats 1 and 3 of a bar, videos on the lower one on beats 2 and 4;
//   - a section of 16 bars finishes one item (a "job"): the press releases job k at bar 11 of section k, it flies to
//     the centre in that bar, holds bars 12 to 15 (4 bars), then flies to the wall of prints in bar 0 of the next;
//   - in the 4 hold bars every belt steps once a bar only (the belts slow while the factory looks at the picture);
//   - each belt carries its next job of its kind as soon as the one before it on that belt has left the press; the job
//     rides TRIP steps to the press's mouth and waits there with its lamp lit until its release (at least WAIT steps;
//     sections when its turn is later), as the look shows: both belts busy (jobTag, jobOnBelt).
// The press takes the list's items in its order (the approval order): job k is item k mod n.

export const ASPECT = 16 / 9;
export const SECTION = 16, RELEASE_BAR = 11, HOLD_BAR = 12, HOLD_BARS = 4;
export const TRIP = 22, WAIT = 3;
// beats a step takes to move (the rest of the gap between steps the belt stands while the machines work)
export const STEP_LEN = 0.4;
export const BELTS = ['photo', 'video'];

// where things are (screen heights). The centre sits right of the frame's middle so the widest print (maxW, with its
// border) clears the wall of prints on the left (it ends at 0.53) and the press on the right (from 1.50)
export const LAYOUT = {
  photoY: 0.815, videoY: 0.07,                  // the belts' top surfaces
  x0: -0.12, mouthX: 1.565,                     // a job's tag 0 (off the frame at the left) and the press's mouth
  press: { x0: 1.50, x1: 1.745, y0: 0.02, y1: 0.98 },
  centre: { x: 0.95, y: 0.53, maxH: 0.54, maxW: 0.78, border: 0.012 },
  textY: 0.2,
  belt: { maxH: 0.1, maxW: 0.13, border: 0.006 },
  film: { h: 0.075, frames: 4, gap: 0.008 },
  // the wall of prints: two wires on the left, 4 cells each; job j hangs in cell j mod 8
  wall: { rows: [0.735, 0.47], x0: 0.03, cellW: 0.125, cellH: 0.17, perRow: 4 },
};
// the finished print's line: at most this wide, so it stays clear of the press (centre to the press's left side, less a margin)
export const TEXT_MAX_W = 2 * (LAYOUT.press.x0 - LAYOUT.centre.x - 0.03);
export const WALL_CELLS = LAYOUT.wall.rows.length * LAYOUT.wall.perRow;
export const STEP_DX = (LAYOUT.mouthX - LAYOUT.x0) / TRIP;
// the slicer's five strips; the joiner first puts them in this wrong order
export const STRIPS = 5, WRONG = [3, 0, 4, 1, 2];

export const clamp01 = x => Math.max(0, Math.min(1, x));
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => a + (b - a) * t;
const fmod = (a, n) => ((a % n) + n) % n;

// ---------------------------------------------------------------- the belts' steps
// the beats of a bar each belt steps on (0-based: photo on beats 1 and 3, video on 2 and 4 of a 4-beat bar)
export function stepOffsets(belt, bpb = 4) {
  const half = Math.max(1, Math.floor(bpb / 2));
  return belt === 'photo' ? [0, half] : [1 % bpb, (half + 1) % bpb].sort((a, b) => a - b);
}
const isHoldBar = barInSection => barInSection >= HOLD_BAR;
export const stepsInBar = (belt, barInSection, bpb = 4) => (isHoldBar(barInSection) ? 1 : stepOffsets(belt, bpb).length);
export const stepsPerSection = (belt, bpb = 4) => {
  let n = 0;
  for (let b = 0; b < SECTION; b++) n += stepsInBar(belt, b, bpb);
  return n;
};
// the offsets a belt steps on in a bar (a hold bar: its first only)
const offsetsIn = (belt, barInSection, bpb) => (isHoldBar(barInSection) ? stepOffsets(belt, bpb).slice(0, 1) : stepOffsets(belt, bpb));
// how many steps of this belt started strictly before beat B
export function stepsBefore(belt, B, bpb = 4) {
  const bar = Math.floor(B / bpb), sec = Math.floor(bar / SECTION), bis = bar - sec * SECTION, within = B - bar * bpb;
  let n = sec * stepsPerSection(belt, bpb);
  for (let b = 0; b < bis; b++) n += stepsInBar(belt, b, bpb);
  for (const o of offsetsIn(belt, bis, bpb)) if (o < within) n++;
  return n;
}
// the beat step i of this belt starts on (the inverse of stepsBefore: stepsBefore(stepStart(i)) === i)
export function stepStart(belt, i, bpb = 4) {
  const per = stepsPerSection(belt, bpb), sec = Math.floor(i / per);
  let r = i - sec * per;
  for (let b = 0; b < SECTION; b++) {
    const offs = offsetsIn(belt, b, bpb);
    if (r < offs.length) return (sec * SECTION + b) * bpb + offs[r];
    r -= offs.length;
  }
  throw new Error('56 stepStart: unreachable');
}
// a step's ease: a fast start, a small overshoot that grows with the beat (k), standing still at 1
export function stepEase(t, k = 0) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const s = t - 1;
  return 1 + (k + 1) * s * s * s + k * s * s;
}
// the belt's position in steps at beat B: stepped on the beat (w 1) or a smooth crawl at the same mean speed (w 0, no
// beat); overshoot over from the beat's strength. dwell: beats since the last step began (what a machine times itself by)
export function beltAt(belt, B, bpb = 4, w = 1, over = 0) {
  const n = stepsBefore(belt, B, bpb), sp = stepStart(belt, n - 1, bpb), sn = stepStart(belt, n, bpb);
  const stepped = stepEase((B - sp) / STEP_LEN, over * w), lin = (B - sp) / (sn - sp);
  return { pos: n - 1 + mix(lin, stepped, clamp01(w)), n, dwell: B - sp, gap: sn - sp };
}

// ---------------------------------------------------------------- the jobs
export const itemOf = (items, k) => (items && items.length ? items[fmod(k, items.length)] : null);
export const beltOf = item => (item && item.kind === 'video' ? 'video' : 'photo');
export const releaseBeat = (k, bpb = 4) => (k * SECTION + RELEASE_BAR) * bpb;
// the press opens on the release's first beat; the item leaves its mouth half a beat later
export const LEAVE_AT = 0.5;
// the soonest a job can enter: the earliest tag that still arrives WAIT steps before its release
const soonest = (k, belt, bpb) => stepsBefore(belt, releaseBeat(k, bpb), bpb) - WAIT - TRIP;
// the job on a belt before job k: the last one of the same kind (null when the list has none in the n before it)
export function prevOnBelt(items, k, belt) {
  const n = items && items.length ? items.length : 0;
  for (let j = k - 1; j >= k - n; j--) if (beltOf(itemOf(items, j)) === belt) return j;
  return null;
}
// job k's tag on its belt: the belt position at which it is at the far left (u = pos - tag). Each belt carries its next
// job as soon as the one before it on that belt has left the press (the look: "the other one waits in its mouth of the
// press with its lamp lit while its belt goes on working"), so a job whose turn is sections away rides at once and waits
// in the mouth (back-to-back jobs of one kind wait 5 steps there). With no job before it on its belt (a list without
// another of its kind), it enters as late as arriving WAIT steps early allows. items null: the job before is k - 1
export function jobTag(k, belt, bpb = 4, items = null) {
  const own = soonest(k, belt, bpb), p = items ? prevOnBelt(items, k, belt) : k - 1;
  if (p === null) return own;
  return Math.min(own, stepsBefore(belt, releaseBeat(p, bpb) + LEAVE_AT, bpb) + 1);
}
// the job a belt carries at beat B: its first of that kind not yet out of the press (null: none of that kind)
export function jobOnBelt(B, items, belt, bpb = 4) {
  const n = items && items.length ? items.length : 0;
  if (!n) return null;
  let j = Math.floor(B / bpb / SECTION) - 1;
  while (B >= releaseBeat(j, bpb) + LEAVE_AT) j++;
  for (let i = 0; i < n; i++, j++) if (beltOf(itemOf(items, j)) === belt) return j;
  return null;
}

// the section's clock: which job is where. B: beats
export function sectionAt(B, bpb = 4) {
  const bars = B / bpb, k = Math.floor(bars / SECTION), sb = bars - k * SECTION;
  return { k, sb, bars };
}

// the flight of a finished item: from the press's mouth to the centre (bar 11), held (bars 12-15), to its wall cell (bar
// 0 of the next section). -> null, or { k, stage: 'in' | 'hold' | 'out', t (0..1 of the stage), held (beats since the hold
// began) }
export function flightAt(B, bpb = 4) {
  const { k, sb } = sectionAt(B, bpb), leave = RELEASE_BAR + LEAVE_AT / bpb;
  if (sb >= leave && sb < HOLD_BAR) return { k, stage: 'in', t: (sb - leave) / (HOLD_BAR - leave), held: 0 };
  if (sb >= HOLD_BAR) return { k, stage: 'hold', t: (sb - HOLD_BAR) / HOLD_BARS, held: (sb - HOLD_BAR) * bpb };
  if (sb < 1) return { k: k - 1, stage: 'out', t: sb, held: HOLD_BARS * bpb };
  return null;
}

// a picture of w x h fitted in a box (aspect kept, never cropped)
export function fit(w, h, maxW, maxH) {
  const a = w > 0 && h > 0 ? w / h : 1;
  let fw = maxW, fh = maxW / a;
  if (fh > maxH) { fh = maxH; fw = maxH * a; }
  return { w: fw, h: fh };
}
export const centreSize = item => fit(item ? item.w : 1, item ? item.h : 1, LAYOUT.centre.maxW, LAYOUT.centre.maxH);
export const beltSize = item => fit(item ? item.w : 1, item ? item.h : 1, LAYOUT.belt.maxW, LAYOUT.belt.maxH);
// the film strip a video rides in: FRAMES windows of the clip's first frame, side by side
export function filmSize(item) {
  const f = LAYOUT.film, fw = fit(item ? item.w : 16, item ? item.h : 9, 1, f.h * 0.72);
  return { w: f.frames * (fw.w + f.gap) + f.gap, h: f.h, frame: fw };
}

// the wall: job j hangs in cell j mod 8. -> the cell's centre and the picture's size in it (a clothes peg at its top)
export function wallCell(j) {
  const W = LAYOUT.wall, c = fmod(j, WALL_CELLS), row = Math.floor(c / W.perRow), col = c % W.perRow;
  return { x: W.x0 + (col + 0.5) * W.cellW, wire: W.rows[row], c };
}
export function wallPlace(j, item) {
  const W = LAYOUT.wall, cell = wallCell(j), s = fit(item ? item.w : 1, item ? item.h : 1, W.cellW - 0.018, W.cellH - 0.02);
  return { x: cell.x, y: cell.wire - 0.012 - s.h / 2, w: s.w, h: s.h, cell: cell.c };
}
// the jobs on the wall at beat B, oldest first: the newest WALL_CELLS (n, the list's length, when fewer) that have landed (job j lands at bar 1 of section
// j + 1); a cell is taken over by the job eight later
export function wallJobs(B, bpb = 4, n = WALL_CELLS) {
  const { k, sb } = sectionAt(B, bpb), newest = sb >= 1 ? k - 1 : k - 2, out = [], many = Math.max(0, Math.min(WALL_CELLS, n));
  // a list shorter than the wall shows each item once (the newest of each)
  for (let j = newest - many + 1; j <= newest; j++) out.push(j);   // from the first second: the jobs before 0 are the list's earlier items, so the wall is never bare
  return out;
}

// ---------------------------------------------------------------- the photo stations
// a station's own time, in beats since the item came to stand under it: the belt's dwell while stepped (w 1), the
// distance past it while crawling (w 0), blended
// slot: the place the belt's current step takes the item to (its own count of steps; u can overshoot past it, and a
// step leaving a station starts with u just past it, so u alone cannot tell arriving from leaving)
export function stationTime(u, at, dwell, gap, w, slot = Math.floor(u + 1e-6)) {
  const stepped = slot === at ? dwell : (slot < at ? -1 : 99);
  const crawl = (u - at) * gap;
  return mix(crawl, stepped, clamp01(w));
}
// a print as it enters the belt: whole, its strips in order (the stations change it: 56-night-shift-stations.mjs)
export const wholePiece = (u, slot, w = LAYOUT.belt.maxW) => ({ u, slot, w, cut: false, fixed: false, place: Array.from({ length: STRIPS }, (_, i) => i), gap: 0, shake: 0, stop: 0 });
// the piece and the stations' poses at its place: each station in order takes the piece as the one before left it
// (stations: [{ station (createStation's), at }]; beat: { dwell, gap, w, dust, look }; w: the print's width on the belt). -> { piece, results: per station }
export function runStations(stations, u, slot, beat, w) {
  let piece = u === null ? null : wholePiece(u, slot, w);
  const results = stations.map(({ station, at }) => {
    const st = piece ? stationTime(u, at, beat.dwell, beat.gap, beat.w, slot) : -1;
    const r = station.draw(piece, { ...beat, st });
    piece = r.piece;
    return r;
  });
  return { piece, results };
}

// ---------------------------------------------------------------- one frame of the factory
// What the scene draws at beat B, from the list (items, in approval order) and the beat terms. No state: the same B
// gives the same factory. -> { photo, video: { pos, dwell, gap, jobs: [{ k, item, u, x }] }, flight, wall: [{ j, item,
// x, y, w, h }], press: { slam, lamps: { photo, video } }, look (0..1: everybody turns to the centre) }. A belt carries at
// most one job: jobOnBelt's, with its tag
export function factoryAt(B, items, { bpb = 4, w = 1, over = 0 } = {}) {
  const sec = sectionAt(B, bpb), belts = {};
  for (const belt of BELTS) {
    const b = beltAt(belt, B, bpb, w, over), jobs = [], k = jobOnBelt(B, items, belt, bpb);
    if (k !== null) {
      const tag = jobTag(k, belt, bpb, items), u = Math.min(TRIP, b.pos - tag);
      // slot: where the current step takes it (pos = n - 1 + the moving step's ease, so n once it stands)
      if (u >= -0.5) jobs.push({ k, item: itemOf(items, k), tag, u, slot: Math.min(TRIP, b.n - tag), x: LAYOUT.x0 + u * STEP_DX, waiting: u >= TRIP - 1e-6 });
    }
    belts[belt] = { ...b, jobs };
  }
  const flight = flightAt(B, bpb);
  if (flight) flight.item = itemOf(items, flight.k);
  const wall = items && items.length ? wallJobs(B, bpb, items.length).map(j => ({ j, item: itemOf(items, j), ...wallPlace(j, itemOf(items, j)) })) : [];
  // the press: its ram slams on the release's first beat; each lamp lit while its belt's job waits in the mouth
  const rb = B - releaseBeat(sec.k, bpb), slam = rb >= 0 && rb < 2 ? (rb < 0.15 ? smooth(0, 0.15, rb) : 1 - smooth(0.3, 2, rb)) : 0;
  const lamps = { photo: belts.photo.jobs.some(j => j.waiting) ? 1 : 0, video: belts.video.jobs.some(j => j.waiting) ? 1 : 0 };
  // everybody looks at the picture from the moment the press opens until it leaves for the wall
  const look = flight ? (flight.stage === 'in' ? smooth(0, 0.6, flight.t) : flight.stage === 'hold' ? 1 : 1 - smooth(0, 0.5, flight.t)) : 0;
  return { sec, photo: belts.photo, video: belts.video, flight, wall, press: { slam, lamps }, look };
}

// where a flying item is and how big: from (x0, y0, w0, h0) to (x1, y1, w1, h1), eased, on a low arc
export function flyBetween(a, b, t) {
  const e = smooth(0, 1, t), arc = Math.sin(Math.PI * clamp01(t)) * 0.08;
  return { x: mix(a.x, b.x, e), y: mix(a.y, b.y, e) + arc, w: mix(a.w, b.w, e), h: mix(a.h, b.h, e), spin: Math.sin(Math.PI * clamp01(t)) * 0.25 * (b.x < a.x ? 1 : -1) };
}

// the beat terms (the scene skill: the gain multiplies only the beat terms, each with its own cap; the brief's cap on
// the gain is 2): the belts' overshoot and the machines' strike
export function beatTerms(g = 1) {
  const G = Math.max(0, Math.min(2, Number.isFinite(g) ? g : 1));
  return { g: G, overshoot: 0.9 * G, strike: Math.min(1.6, G) };
}
// a kick's dust: a fast attack (the kick itself), a slow release over half a second
export const dustOf = age => (age >= 0 && age < 0.6 ? Math.exp(-age * 7) : 0);

// a seeded hash (no Math.random in the scene): 0..1 for an integer key
export function unit(seed, key) {
  let x = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(key | 0, 0x85ebca6b)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d) >>> 0; x ^= x >>> 15; x = Math.imul(x, 0x846ca68b) >>> 0; x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
// the belts' load (the amount knob): which empty trays (photo belt) and film offcuts (video belt) ride between the jobs.
// A filler is a belt tag m (it moves with the belt) kept clear of every job's tag by 3 steps, so it never overlaps one
export function fillerTags(belt, pos, load, seed, jobTags) {
  const out = [], lo = Math.floor(pos - TRIP - 2), hi = Math.ceil(pos + 2);
  for (let m = lo; m <= hi; m++) {
    if (m % 2) continue;                                 // every other tag at most: room between them
    if (unit(seed + (belt === 'video' ? 7 : 0), m) >= 0.75 * clamp01(load)) continue;
    if (jobTags.some(t => Math.abs(m - t) < 3)) continue;
    const u = pos - m;
    if (u < -0.5 || u > TRIP - 2) continue;             // off the frame, or in the press's way
    out.push({ m, u, x: LAYOUT.x0 + u * STEP_DX });
  }
  return out;
}

// the knobs' meanings (one place, for the scene, its tests and the experiment file's gates)
export const loadOf = m => clamp01(Number.isFinite(m) ? m : 0.5);
export const neonOf = m => 0.6 + 0.8 * clamp01(Number.isFinite(m) ? m : 0.5);      // 0.6 .. 1.4, 1 at 0.5
export const intensityOf = m => 0.6 + 0.8 * clamp01(Number.isFinite(m) ? m : 0.5);  // the factory's light (never the print)
// the finished print's light: a fixed uniform scale of the picture as sent (no colour change; the brief's peak-light
// limit; the look's mock-ups used the same 0.88)
export const PRINT_LIGHT = 0.88;
// ...capped per picture (the user's pick, 30 Dec, after the box's comfort row failed on the bright card): the box's
// 10-degree window (qa/check-shared.mjs, "comfort"; tools/light-probe.mjs: a quarter of the width, 4:3, so at 16:9 a
// third of the height high and 4/9 of it wide) may average at most 0.80 of white. A print whose brightest window would
// pass PRINT_WIN at PRINT_LIGHT gets one lower uniform scale, worked out once when it loads; every other picture keeps
// PRINT_LIGHT exactly. Still one scale on every pixel and channel: no colour change.
export const COMFORT_WIN = { w: 4 / 9, h: 1 / 3 };
export const PRINT_WIN = 0.78;
/** a print's light from its brightest window's mean (linear, 0..1, at full light): PRINT_LIGHT, or less for a bright
 *  one. A picture that could not be read (peak null) counts as white: the cap holds for it too */
export const printScale = peak => Math.min(PRINT_LIGHT, PRINT_WIN / (Number.isFinite(peak) && peak >= 0 ? Math.min(1, peak) : 1));
/** the brightest comfort window's mean over a print: lum, its linear luminance (0..1) on a gw x gh grid covering the
 *  print with its card, which is pw x ph screen heights on screen. A window taller or wider than the print is cut to it:
 *  its mean over the print alone, never less than the screen's own (the dark round it only lowers that) */
export function brightestWindow(lum, gw, gh, pw, ph) {
  const ww = Math.max(1, Math.min(gw, Math.floor(COMFORT_WIN.w / pw * gw))), wh = Math.max(1, Math.min(gh, Math.floor(COMFORT_WIN.h / ph * gh)));
  const S = new Float64Array((gw + 1) * (gh + 1));   // summed area
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) S[(y + 1) * (gw + 1) + x + 1] = lum[y * gw + x] + S[y * (gw + 1) + x + 1] + S[(y + 1) * (gw + 1) + x] - S[y * (gw + 1) + x];
  let best = 0;
  for (let y = 0; y + wh <= gh; y++) for (let x = 0; x + ww <= gw; x++) {
    const s = S[(y + wh) * (gw + 1) + x + ww] - S[y * (gw + 1) + x + ww] - S[(y + wh) * (gw + 1) + x] + S[y * (gw + 1) + x];
    if (s > best) best = s;
  }
  return best / (ww * wh);
}
// the longest a video plays in the centre (the brief), seconds
export const VIDEO_MAX_S = 10;
