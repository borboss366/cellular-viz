// 52 Falling Leaves: the plain numbers. No GL, no window: the camera, the knobs, the music's breakdown and drop, where
// a kick or a puff lands, the dev option's stroke. The prototype's names are kept (falling-leaves-math.js) so the two can
// be compared; its strokes moved into the flight module (52-leaf-flight.mjs), and are re-exported here under its names.
import { follow, followStart, LEVEL } from './51-liquid-face-math.mjs';
import { clamp, clamp01, lerp, smooth, rnd, STROKE, makeStrokes, FLIGHT } from './52-leaf-flight.mjs';
export { clamp, clamp01, lerp, smooth, rnd, STROKE, makeStrokes };

// the camera is the one the forest was rendered with in Blender (tools/blender/52-forest.py): change both or neither
export const CAM = { eye: [0, 1.7, 9], at: [0, 2.4, 0], fov: 40, aspect: 16 / 9 };
const sub = (a, b) => a.map((x, i) => x - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
export function camera(aspect) {
  const f = norm(sub(CAM.at, CAM.eye)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
  // the picture always covers the window: narrower than 16:9 crops the sides, wider crops top and bottom
  const ty = Math.tan(CAM.fov * Math.PI / 360) * Math.min(1, CAM.aspect / aspect), tx = ty * aspect, n = .1, z = 80, e = CAM.eye;
  const view = [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, e), -dot(u, e), dot(f, e), 1];
  const proj = [1 / tx, 0, 0, 0, 0, 1 / ty, 0, 0, 0, 0, -(z + n) / (z - n), -1, 0, 0, -2 * z * n / (z - n), 0], m = new Array(16);
  for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) m[c * 4 + k] = [0, 1, 2, 3].reduce((s, j) => s + proj[j * 4 + k] * view[c * 4 + j], 0);
  // how big the picture is, in metres, at the leaves' main distance: the wind's units
  const d = -dot(f, sub(e, [0, 2.4, 0])); return { vp: m, r, u, f, tx, ty, wide: 2 * tx * d, high: 2 * ty * d };
}
export const SUN = norm([-.45, .33, -1]);
// where the sun is in the picture (0..1, 0, 0 bottom left), and the forest picture's crop for this window's shape
export function sunOnScreen(cam, sun = SUN) {
  const z = dot(sun, cam.f), x = dot(sun, cam.r), y = dot(sun, cam.u);
  return [x / z / cam.tx * .5 + .5, y / z / cam.ty * .5 + .5];
}
export function cropOf(cam) { const full16 = Math.tan(CAM.fov * Math.PI / 360); return [cam.tx / (full16 * CAM.aspect), cam.ty / full16]; }

// every knob's middle is the normal look. c: the frame's controls (0..1 each; beatGain the host's beat gain)
const span = (v, lo, mid, hi) => { const x = Number.isFinite(v) ? clamp01(v) : 0.5; return x < .5 ? lerp(lo, mid, x * 2) : lerp(mid, hi, x * 2 - 1); };
export const BEAT_MAX = 2;   // the brief: gain 0 to 2 on the kick's ring and on the whirl (the host's gain reaches 3)
export const knobs = c => ({
  share: span(c.amount, .16, .62, 1), wind: span(c.push, .25, 1, 2.6), fall: span(c.fall, .35, 1, 2.2), tint: ((Number.isFinite(c.colour) ? clamp01(c.colour) : .5) - .5) * 2,
  size: span(c.size, .6, 1, 1.6), beat: clamp(Number.isFinite(c.beatGain) ? c.beatGain : 1, 0, BEAT_MAX), g: clamp(Number.isFinite(c.beatGain) ? c.beatGain : 1, 0, 3), breeze: span(c.breeze, 0, 1, 2.6), light: span(c.light, .45, 1, 1.7),
});
export const intensityOf = m => 0.6 + 0.8 * (Number.isFinite(m) ? clamp01(m) : 0.5);   // exposure 0.6 to 1.4

// ---- the music. The host's energy.level is absolute (51's finding), so both read 51's follow(): the level against its
// own recent peak for how much the air moves, and the bass ((sub + kick) / 2, the bass 47 reads) for the sections. On
// six real tracks the bass found every breakdown and drop within about a second; the level fired 3 to 15 s early in
// builds (step 1 of the brief, docs/scenes/52-falling-leaves.md "The level, breakdown and drop on real tracks"):
//   hang    on after the bass's rel has been under ON for HANG_BARS, off when it goes over OFF; never in silence (the
//           level under follow's SILENT: with no music the leaves still fall, the brief)
//   whirl   on follow()'s flood (the bass back hard after a quiet stretch), when there were NEED_BARS of hang in the last
//           LOOK_BARS and none in the last COOL_BARS; it lasts BARS
export const SECTION = { ON: 0.12, OFF: 0.25, HANG_BARS: 1, NEED_BARS: 4, LOOK_BARS: 16, COOL_BARS: 16, BARS: 4 };
export const musicStart = () => ({ fl: followStart(), fb: followStart(), b: 0, low: 0, hang: false, hangs: [], hangFrom: null, lastStorm: -Infinity, stormUntil: -Infinity, storms: 0, level: 0.5, bass: NaN, silent: false });
// one frame: dt s; beatsPassed the beats this frame (the scene's own beat count, so a clock jump counts as none);
// energy the host's ({ level, bands: { sub, kick } }). Returns the new state; .storm says the whirl is on, .stormStart
// that it began this frame, .hang the breakdown
export function musicStep(prev, energy, dt, { beatsPassed = 0, bpb = 4 } = {}) {
  const m = { ...prev, hangs: prev.hangs.slice(-8) }, B = Number.isFinite(bpb) && bpb >= 1 ? bpb : 4, db = Math.max(0, Number.isFinite(beatsPassed) ? beatsPassed : 0);
  m.b += db; m.stormStart = false;
  const level = energy && Number.isFinite(energy.level) ? energy.level : NaN, bands = (energy && energy.bands) || {};
  // the bass: the two low bands' mean, or the one there is; none (no bands) is no bass, not silence, so no hang
  const low = [bands.sub, bands.kick].filter(Number.isFinite), bass = Number.isFinite(level) && low.length ? low.reduce((a, b) => a + b, 0) / low.length : NaN;
  m.fl = follow(m.fl, level, dt, { beatsPassed: db, bpb: B, thread: false }); m.fb = follow(m.fb, bass, dt, { beatsPassed: db, bpb: B, thread: false });
  m.level = m.fl.rel; m.bass = bass; m.silent = Number.isFinite(level) && level < LEVEL.SILENT;
  const noMusic = !Number.isFinite(level) || !Number.isFinite(bass);
  m.low = !noMusic && !m.silent && m.fb.rel < SECTION.ON ? m.low + db : 0;
  if (!m.hang && m.low >= SECTION.HANG_BARS * B) { m.hang = true; m.hangFrom = m.b - m.low; }
  if (m.hang && (noMusic || m.silent || m.fb.rel > SECTION.OFF)) { m.hang = false; m.hangs.push([m.hangFrom, m.b]); m.hangFrom = null; }
  const since = m.b - SECTION.LOOK_BARS * B, recent = m.hangs.reduce((s, [a, e]) => s + Math.max(0, e - Math.max(a, since)), 0) + (m.hang ? m.b - Math.max(m.hangFrom, since) : 0);
  if (m.fb.flood && recent >= SECTION.NEED_BARS * B && m.b - m.lastStorm >= SECTION.COOL_BARS * B) { m.lastStorm = m.b; m.stormUntil = m.b + SECTION.BARS * B; m.storms++; m.stormStart = true; }
  m.storm = m.b < m.stormUntil;
  return m;
}
// a clock jump: no whirl left over (the brief's item 9); the followers keep what they heard
export const musicJump = m => ({ ...m, stormUntil: -Infinity, storm: false, stormStart: false });

// a kick's ring of air: from one place, a new place each kick (seeded); i the kick's number
export function kickAt(seed, i, cam, level, beat) { return { x: (rnd(seed, i, 1) - .5) * cam.wide * .7, y: .3 + 2.6 * rnd(seed, i, 2), z: 0, s: beat * (.5 + .7 * level) }; }
// a click's puff: a ring from where it was clicked, stronger than a kick's (the prototype's click)
export const PUFF = 2.6;
export function puffAt(x, y, cam) { return { x: (x - .5) * cam.wide, y: 2.4 + (.5 - y) * cam.high, z: 0, s: PUFF }; }
// the puff button: a place chosen from the seed and the press's number, in the middle of the picture
export const pressPlace = (seed, n) => ({ x: .2 + .6 * rnd(seed, n, 7), y: .3 + .4 * rnd(seed, n, 8) });

// ?windDemo=1, until the monitor's mouse (PR 2): a stroke through the air at the start of every 8 bars and one along
// the ground at bar 5 of them, each over DEMO.BEATS beats, left to right. The point now, or null
export const DEMO = { BEATS: 2, AIR_Y: 0.42, GROUND_Y: 0.9, X0: 0.12, X1: 0.88 };
export function demoPoint(beats, bpb = 4) {
  if (!Number.isFinite(beats) || beats < 0) return null;
  const cyc = 8 * bpb, k = Math.floor(beats / cyc), ph = beats - k * cyc;
  for (const [at, y, n] of [[0, DEMO.AIR_Y, 0], [4 * bpb, DEMO.GROUND_Y, 1]]) {
    const u = (ph - at) / DEMO.BEATS; if (u >= 0 && u <= 1) return { id: `demo${2 * k + n}`, x: lerp(DEMO.X0, DEMO.X1, u), y, u };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------- the frame's drive
// Between the music and the flight, each frame (52's, and 53's by import): the level and the hang eased; the whirl
// button's 5.5 s and its lift; the whirl eased up at 6/s and down at 1.1/s, the music's whirl by the beat gain; a
// clock jump clearing the rings and the music's whirl; the kick list (the clock's kicks by the beat weight, the
// audio's own low onsets in no-beat mode, the puffs), aged out after the ring's life and kept to the flight's KICKS.
// The prototype's numbers. d is the scene's state (driveStart's fields); it is changed in place.
export const DRIVE = { LEVEL_RATE: 3, HANG_RATE: 1.6, GUST_S: 5.5, GUST_IN: 2.5, GUST_OUT: 2.2, UP: 6, DOWN: 1.1, LIFT_DECAY: 5, ONSET: 0.5 };
export const driveStart = () => ({ storm: 0, hang: 0, level: 0.5, lift: 0, gustAt: null, pendGust: 0, pendPuff: 0, puffN: 0, kicks: [], n: 0, eKick: 0, kicksFromEnergy: 0 });
//   music  musicStep's answer (level, hang, storm);  beat  the beat gain (0..2);  weight  the beat weight (1: the
//   clock's kicks only, 0: the audio's onsets only);  jump  the beat clock jumped this frame;  kicks  the clock's kicks
//   this frame;  energyKick  the host's energy.kick;  seed, cam  where rings land;  ring  { LIFE, KICKS } (the flight's)
export function driveStep(d, { dt, now, music, beat, weight = 1, jump = false, kicks = [], energyKick = 0, seed = 1, cam, ring = { LIFE: FLIGHT.RING.LIFE, KICKS: FLIGHT.KICKS } }) {
  const D = DRIVE, lv = music && Number.isFinite(music.level) ? music.level : 0.5;
  d.level += (clamp01(lv) - d.level) * Math.min(1, dt * D.LEVEL_RATE);
  d.hang += ((music && music.hang ? 1 : 0) - d.hang) * Math.min(1, dt * D.HANG_RATE);
  if (d.pendGust) { d.gustAt = now; d.lift = 1; d.pendGust = 0; }
  if (d.gustAt !== null && now - d.gustAt > D.GUST_S) d.gustAt = null;
  if (jump) { d.kicks = []; d.storm = 0; }   // no kick ring from before a jump, no whirl from the music left over
  const own = d.gustAt === null ? 0 : smooth((now - d.gustAt) * D.GUST_IN) * smooth((D.GUST_S - now + d.gustAt) / D.GUST_OUT), want = Math.max((music && music.storm ? 1 : 0) * beat, own);
  d.storm += (want - d.storm) * Math.min(1, dt * (want > d.storm ? D.UP : D.DOWN)); d.lift *= Math.exp(-dt * D.LIFT_DECAY);
  // a ring of no strength (beat 0, or a weight near 1 in no-beat mode) is not pushed: it would take a puff's place
  const push = s => { const i = d.n++; if (s * beat > 0.01) d.kicks.push({ ...kickAt(seed, i, cam, d.level, s * beat), at: now }); };
  if (!jump) { for (const _ of (Array.isArray(kicks) ? kicks : [])) if (weight > 0.01) push(weight); }
  const ek = Number.isFinite(energyKick) ? energyKick : 0; if (ek > D.ONSET && d.eKick <= D.ONSET && weight < 0.99) { push(1 - weight); d.kicksFromEnergy++; } d.eKick = ek;
  for (; d.pendPuff > 0; d.pendPuff--) { const pp = pressPlace(seed, d.puffN++); d.kicks.push({ ...puffAt(pp.x, pp.y, cam), at: now }); }
  d.kicks = d.kicks.filter(k => now - k.at < ring.LIFE).slice(-ring.KICKS);
  return d;
}
