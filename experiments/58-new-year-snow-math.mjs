// 58 New Year Snow: the plain numbers. No GL, no window. Ported from the prototype (prototype/58-new-year-snow/
// new-year-snow-math.js and the frame of new-year-snow.js), whose look the user approved on 31 Dec; its names are kept
// so the two can be compared. The music (51's follow() on the level and the bass, the breakdown and the drop) is 52's
// musicStep, imported; the strokes are 52's (52-leaf-flight.mjs makeGestures, the prototype's makeStrokes). What is 58's
// own: the camera (it looks at 3.1 m, not 2.4), the knobs, the lamps that warm the flakes, the tower's clock, the
// fireworks' places, where a kick and a puff land, and the frame's drive with the prototype's numbers.
// The scene's page: docs/scenes/58-new-year-snow.md.
import { clamp, clamp01, lerp, smooth, rnd } from './52-leaf-flight.mjs';
export { clamp, clamp01, lerp, smooth, rnd };
export { musicStart, musicStep, musicJump, intensityOf, BEAT_MAX, pressPlace } from './52-falling-leaves-math.mjs';
export { dropDemo, DROP_DEMO } from './53-cyber-leaves-math.mjs';
import { BEAT_MAX, pressPlace } from './52-falling-leaves-math.mjs';

// the camera is the one the town was rendered with in Blender (tools/blender/58-town.py): change both or neither
export const CAM = { eye: [0, 1.7, 9], at: [0, 3.1, 0], fov: 40, aspect: 16 / 9 };
const sub = (a, b) => a.map((x, i) => x - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
export function camera(aspect) {
  const f = norm(sub(CAM.at, CAM.eye)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
  // the picture always covers the window: narrower than 16:9 crops the sides, wider crops top and bottom
  const ty = Math.tan(CAM.fov * Math.PI / 360) * Math.min(1, CAM.aspect / aspect), tx = ty * aspect, n = .1, z = 80, e = CAM.eye;
  const view = [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, e), -dot(u, e), dot(f, e), 1];
  const proj = [1 / tx, 0, 0, 0, 0, 1 / ty, 0, 0, 0, 0, -(z + n) / (z - n), -1, 0, 0, -2 * z * n / (z - n), 0], m = new Array(16);
  for (let c = 0; c < 4; c++) for (let k = 0; k < 4; k++) m[c * 4 + k] = [0, 1, 2, 3].reduce((s, j) => s + proj[j * 4 + k] * view[c * 4 + j], 0);
  // how big the picture is, in metres, at the flakes' main distance: the wind's units; top: how fast the picture's top
  // edge climbs with distance (the flight's topAt)
  const d = -dot(f, sub(e, CAM.at)); return { vp: m, r, u, f, tx, ty, wide: 2 * tx * d, high: 2 * ty * d, top: (f[1] + u[1] * ty) / -(f[2] + u[2] * ty) };
}
// where a point of the scene is in the picture, 0..1, 0, 0 bottom left
export function project(cam, p) { const c = [0, 1, 3].map(k => [0, 1, 2].reduce((s, j) => s + cam.vp[j * 4 + k] * p[j], cam.vp[12 + k])); return [c[0] / c[2] * .5 + .5, c[1] / c[2] * .5 + .5]; }
// the town's pictures are 16:9; the crop of them this window shows
export function cropOf(cam) { const half = Math.tan(CAM.fov * Math.PI / 360); return [cam.tx / (half * CAM.aspect), cam.ty / half]; }
export const FACE = norm([0, .12, 1]), FAR = -60;   // which way a kick turns the crystals; how far off the fireworks burst
// what lights the flakes warm when they pass it: the tree, the lanterns, the huts (58-town.py). x, y, z, how much
export const LAMPS = [[-4.3, 4, -13.5, 1.5], [-8.6, 3.4, -9.5, 1.3], [7.9, 3.4, -9.8, 1.3], [6.9, 2, -13.6, 1.1], [3.3, 3.4, -20, .9], [-1.4, 3.4, -23, .9]];

// every knob's middle is the normal look (the prototype's). c: the frame's controls, 0..1 each; beatGain the host's beat
// gain (the prototype's beat knob x 2 at its middle is 1, the host's gain 1). push is the brief's "wind", named as in
// 52 and 53: the gesture is "wind", and a set's map addresses both by name
const span = (v, lo, mid, hi) => { const x = Number.isFinite(v) ? clamp01(v) : 0.5; return x < .5 ? lerp(lo, mid, x * 2) : lerp(mid, hi, x * 2 - 1); };
const half = v => (Number.isFinite(v) ? clamp01(v) : 0.5);
export const knobs = c => ({
  share: span(c.amount, .12, .62, 1), wind: span(c.push, .25, 1, 2.6), fall: span(c.fall, .35, 1, 2.2), ice: clamp01(1 - half(c.colour) * 2), many: clamp01(half(c.colour) * 2 - 1),
  size: span(c.size, .6, 1, 1.7), beat: clamp(Number.isFinite(c.beatGain) ? c.beatGain : 1, 0, BEAT_MAX), g: clamp(Number.isFinite(c.beatGain) ? c.beatGain : 1, 0, 3),
  breeze: span(c.breeze, 0, 1, 2.6), town: span(c.town, .3, 1, 1.9), works: half(c.fireworks) * 2,
});

// The tower's clock, in minutes from midnight. It waits at five to twelve, a breakdown runs it up to the last seconds,
// the drop strikes twelve; when the party is over the hands go round once and it is five to twelve again.
export const WAIT = -5;
export function clock() {
  const o = { min: WAIT, chime: 0, struck: false, on: false, step(dt, hang, drop) {
    if (drop) { if (!o.on) { o.on = o.struck = true; o.min = 0; } o.chime += (1 - o.chime) * Math.min(1, dt * 12); return; }
    o.on = false; o.chime *= Math.exp(-dt * .5);
    if (o.struck) { o.min += dt * (4 + 70 * smooth(o.min / 60) * smooth((720 + WAIT + 8 - o.min) / 60)); if (o.min >= 720 + WAIT) { o.min = WAIT; o.struck = false; } }
    else if (hang > .3) o.min += (-.12 - o.min) * Math.min(1, dt * .42);
    else if (o.min > WAIT) o.min = Math.max(WAIT, o.min - dt * 2);
  } }; return o;
}
// the hands' angles (radians, clockwise from twelve): hour, minute
export const handsOf = min => [min / 720 * 2 * Math.PI, min / 60 * 2 * Math.PI];

// a kick's ring of air: a new place each kick (seeded), higher than 52's (the prototype's); a click's puff from where
// it was clicked, stronger than a kick's, round the camera's height of interest
export const PUFF = 2.6;
export function kickAt(seed, i, cam, level, beat) { return { x: (rnd(seed, i, 1) - .5) * cam.wide * .7, y: .8 + 4 * rnd(seed, i, 2), z: 0, s: beat * (.5 + .7 * level) }; }
export function puffAt(x, y, cam) { return { x: (x - .5) * cam.wide, y: CAM.at[1] + (.5 - y) * cam.high, z: 0, s: PUFF }; }

// fireworks: one shell, in the open sky. i its number; u, v where in the picture (0..1, 0, 0 bottom left); it bursts
// at `at`. Kinds: 0 a sphere, 1 a willow (gold, longer, heavier), 2 a ring
export const SHELLS = 6, TINTS = [[1, .20, .16], [.22, .55, 1], [.24, 1, .45], [1, .28, .72], [1, .74, .30], [.66, .38, 1]];
export function shellOf(seed, i, cam, at) {
  const r = k => rnd(seed + 9, i, k), kind = i % 4 === 1 ? 1 : i % 4 === 3 ? 2 : 0, u = [.40, .84, .10, .66, .26, .52][i % 6] + (r(1) - .5) * .10, v = lerp(.76, .93, r(2)), x = (u * 2 - 1) * cam.tx, y = (v * 2 - 1) * cam.ty;
  const d = [0, 1, 2].map(j => cam.f[j] + cam.r[j] * x + cam.u[j] * y), k = (CAM.eye[2] - FAR) / -d[2];
  return { p: [0, 1, 2].map(j => CAM.eye[j] + d[j] * k), at, seed: i, kind, life: kind === 1 ? 3.4 : 2.3, size: (kind === 1 ? 10.5 : 9) + 4 * r(3), tint: TINTS[Math.floor(r(4) * 5.99)] };
}

// ---------------------------------------------------------------------------------------------- the frame's drive
// Between the music and the flight, each frame: 52's driveStep's rules (a clock jump clears the rings and the music's
// whirl; the clock's kicks by the beat weight, the audio's own low onsets in no-beat mode; a ring of no strength is not
// pushed) with the prototype's numbers and 58's own: the midnight button's 5.5 s (52's whirl button), its lift; the
// party after a drop or the button (fireworks: three at once, then one every 4 kicks, every 2 while it is high); the
// bulbs' four pulses; the clock. d is the scene's state (driveStart's fields), changed in place. Returns the shells to
// fire this frame as [{ wait }] (the scene places them: shellOf)
export const DRIVE = { LEVEL_RATE: 3, HANG_RATE: 1.6, GUST_S: 5.5, GUST_IN: 2.5, GUST_OUT: 2.2, UP: 6, DOWN: 1.1, LIFT_DECAY: 5, ONSET: 0.5, LIFE: 1.8, KICKS: 4, PARTY_S: 8, PULSE: 5 };
export const driveStart = () => ({ storm: 0, hang: 0, level: 0.5, lift: 0, gustAt: null, own: 0, pendGust: 0, pendPuff: 0, pendShell: 0, puffN: 0, kicks: [], n: 0, eKick: 0, kicksFromEnergy: 0, party: 0, was: false, pulse: [0, 0, 0, 0], clock: clock(), fired: 0 });
export function driveStep(d, { dt, now, music, beat, works = 1, weight = 1, jump = false, kicks = [], energyKick = 0, seed = 1, cam }) {
  const D = DRIVE, lv = music && Number.isFinite(music.level) ? music.level : 0.5, fire = [];
  d.level += (clamp01(lv) - d.level) * Math.min(1, dt * D.LEVEL_RATE);
  d.hang += ((music && music.hang ? 1 : 0) - d.hang) * Math.min(1, dt * D.HANG_RATE);
  if (d.pendGust) { d.gustAt = now; d.lift = 1; d.pendGust = 0; }
  if (d.gustAt !== null && now - d.gustAt > D.GUST_S) d.gustAt = null;
  if (jump) { d.kicks = []; d.storm = 0; }   // no kick ring from before a jump, no whirl from the music left over
  const storm = music && music.storm ? 1 : 0;
  d.own = d.gustAt === null ? 0 : smooth((now - d.gustAt) * D.GUST_IN) * smooth((D.GUST_S - now + d.gustAt) / D.GUST_OUT);
  const want = Math.max(storm * beat, d.own);
  d.storm += (want - d.storm) * Math.min(1, dt * (want > d.storm ? D.UP : D.DOWN)); d.lift *= Math.exp(-dt * D.LIFT_DECAY);
  // midnight: the drop or the button. It strikes once, with three shells, as it starts
  const on = storm > .5 || d.own > .5;
  if (on && d.party < .9 && !d.was) { d.party = 1; if (works > 0) fire.push({ wait: 0 }, { wait: .3 }, { wait: .75 }); }
  d.was = on; if (!on) d.party *= Math.exp(-dt / D.PARTY_S); d.clock.step(dt, d.hang, on);
  const push = s => {
    const i = d.n++; d.pulse[i % 4] = beat * (.45 + .55 * d.level);
    if (s * beat > 0.01) d.kicks.push({ ...kickAt(seed, i, cam, d.level, s * beat), at: now, beat: true });   // beat: a wiggle, not a ring (31 Dec)
    const every = Math.max(1, Math.round((d.party > .75 ? 2 : 4) / Math.max(.01, works))); if (works > 0 && d.party > .3 && i % every === 0) fire.push({ wait: 0 });
  };
  if (!jump) { for (const _ of (Array.isArray(kicks) ? kicks : [])) if (weight > 0.01) push(weight); }
  const ek = Number.isFinite(energyKick) ? energyKick : 0; if (ek > D.ONSET && d.eKick <= D.ONSET && weight < 0.99) { push(1 - weight); d.kicksFromEnergy++; } d.eKick = ek;
  for (; d.pendPuff > 0; d.pendPuff--) { const pp = pressPlace(seed, d.puffN++); d.kicks.push({ ...puffAt(pp.x, pp.y, cam), at: now }); }
  for (; d.pendShell > 0; d.pendShell--) fire.push({ wait: .9 });   // the firework button: one, after its rise
  d.kicks = d.kicks.filter(k => now - k.at < D.LIFE).slice(-D.KICKS);
  d.pulse = d.pulse.map(x => x * Math.exp(-dt * D.PULSE));
  d.fired += fire.length;
  return fire;
}

// the presence eddy (the user's night of 31 Dec, the prototype's index.html): while a person stands in the picture a
// slow eddy circles their place, so the snow shows someone is there even when still. R of the picture's width, one
// turn in T s, after AFTER s present; a body not heard for FRESH s is gone. The bodies adapter draws it (host/bodies.js
// `eddy`), from this scene's HOST.bodies
export const EDDY = { R: 0.035, T: 2.2, AFTER: 0.5, FRESH: 0.5 };

// the flakes in the air, from the scene's read(): how many of those in use fly, and their mean speed (m/s). A NaN puts
// a flake back at the top, so a fault would look like a still picture, not a broken one
export const TW = 128, TH = 128, MAX = TW * TH;
export function motionOf(state) {
  const [A, B] = state; let n = 0, s = 0;
  for (let i = 0; i < MAX; i++) { const y = A[i * 4 + 1], lie = A[i * 4 + 3]; if (!(lie < 0) || y < -5) continue; const v = Math.hypot(B[i * 4], B[i * 4 + 1], B[i * 4 + 2]); if (!Number.isFinite(v)) return { flying: n, speed: NaN, nan: true }; n++; s += v; }
  return { flying: n, speed: n ? s / n : 0, nan: false };
}
