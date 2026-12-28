// 53 Cyber Leaves: the plain numbers. No GL, no window. 52 Falling Leaves in a neon street, on 52's flight: the camera,
// the music, the kicks, the puffs and the frame's drive are 52's (52-falling-leaves-math.mjs), imported and not copied.
// What is 53's own: the hologram the kicks turn the leaves to (SUN), the four signs a kick lights (SIGNS), the three
// more knobs (street, rain, glitch), the street's three lights and their cut in a breakdown, the glitch's curve, the
// rain's fall, the flight's settings for a street with a clear middle (TUNE), and the dev option's breakdown and drop.
// The prototype's names are kept (claude/cyber-leaves, prototype/53-cyber-leaves/cyber-leaves-math.js and
// cyber-leaves.js) so the two can be compared. The scene's page: docs/scenes/53-cyber-leaves.md.
import * as L from './52-falling-leaves-math.mjs';
export { CAM, camera, cropOf, sunOnScreen, musicStart, musicStep, musicJump, kickAt, puffAt, pressPlace, driveStart, driveStep, DRIVE, intensityOf, BEAT_MAX, demoPoint, DEMO, clamp, clamp01, lerp, smooth, rnd } from './52-falling-leaves-math.mjs';
const { clamp01, lerp, smooth } = L;

const norm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
// the hologram over the end of the street: the light behind the leaves, where 52 has its sun
export const SUN = norm([-.6, 8.9, -49]);

// the flight's settings for 53 (52-leaf-flight.mjs FLIGHT.CLEAR and SINK; the rest are 52's): at the start three in
// four of the lying leaves within 2.6 m of the middle go to the sides, so the wet street shows; a lying leaf sinks
// after 3 to 10 s in the middle of the street, 14 to 40 s at the sides (the brief's table)
export const TUNE = { CLEAR: { HALF: 2.6, SHARE: .75, FROM: 2.4, SPREAD: 3.6 }, SINK: { MID: [3, 7], SIDE: [14, 26], EDGE: [1.2, 3] } };

// the four near signs in the street's pictures: middle and half size, 0..1 of the 16:9 picture, 0, 0 bottom left
export const SIGNS = [[.216, .733, .042, .145], [.755, .777, .040, .138], [.303, .803, .034, .115], [.645, .76, .031, .105]];
// the sign a kick lights: the next one each kick (n the kick count after it); its light, fading in a fifth of a second
export const signOf = n => ((n % SIGNS.length) + SIGNS.length) % SIGNS.length;
export const signK = (beat, age, level) => (age >= 0 ? beat * .75 * Math.exp(-age * 4.5) * Math.min(1, level * 2) : 0);

// every knob's middle is the normal look: 52's knobs, and street, rain and glitch (the prototype's ends)
const span = (v, lo, mid, hi) => { const x = Number.isFinite(v) ? clamp01(v) : 0.5; return x < .5 ? lerp(lo, mid, x * 2) : lerp(mid, hi, x * 2 - 1); };
export const knobs = c => ({ ...L.knobs(c), rain: span(c.rain, 0, .5, 1), street: span(c.street, .10, .34, 1), glitch: (Number.isFinite(c.glitch) ? clamp01(c.glitch) : .5) * 2 });
export const DROPS = 1500;   // rain streaks at rain 1; 750 at the middle

// the street's three lights (pink, cyan, warm): they drift against each other over 16 bars, never on the beat; in a
// breakdown the street loses power, the hologram last. beats the look's beat count; hang 0..1; L eased at 2/s
export const CUT = [.72, .30, .16];
export function lightsWant(beats, hang) {
  const w = (Number.isFinite(beats) ? beats : 0) * Math.PI / 32, h = clamp01(hang);
  return [1 + .22 * Math.sin(w), 1 - .22 * Math.sin(w), .9 + .12 * Math.cos(w * 1.5)].map((x, i) => x * lerp(1, CUT[i], h));
}
export const lightsStep = (Lnow, beats, hang, dt) => { const want = lightsWant(beats, hang), k = Math.min(1, dt * 2); return Lnow.map((x, i) => x + (want[i] - x) * k); };

// the glitch: bands of the picture slip and its colours come apart; it moves the picture and adds no light. It starts
// on the music's drop or on the glitch button, at strength 0.8 x the glitch knob (0..2), falls as exp(-5 s) and is cut
// at GLITCH_S. One curve for both (the user, 27 Dec: the button is the drop's own glitch). at null: none
export const GLITCH_S = .8;
export function glitchOf(t, at, knob) {
  if (at === null || at === undefined || !Number.isFinite(t) || !Number.isFinite(at)) return 0;
  const s = t - at; return s >= 0 && s < GLITCH_S ? (Number.isFinite(knob) ? knob : 1) * .8 * Math.exp(-s * 5) : 0;
}

// the rain: its fall advances 10 a second, almost not at all in a breakdown (the drops hang); the streaks' speed the same
export const rainSpeed = hang => 1 - .97 * smooth(clamp01(hang) * 1.1);
export const rainStep = (fall, hang, dt) => fall + dt * 10 * (1 - .985 * smooth(clamp01(hang) * 1.1));

// ?dropDemo=1: the breakdown and the drop without music, every 16 bars (to see them at rehearsal, and for the box's
// flash rows on the drop): bars 2 and 3 the breakdown, bars 4 to 7 the whirl from the music, its glitch at bar 4.
// beats the scene's own beat count. Returns { hang, storm, start } or null before the first beat
export const DROP_DEMO = { CYCLE: 16, HANG: [2, 4], STORM: [4, 8] };
export function dropDemo(beats, bpb = 4, prevBeats = null) {
  if (!Number.isFinite(beats) || beats < 0) return null;
  const B = Number.isFinite(bpb) && bpb >= 1 ? bpb : 4, bar = (beats / B) % DROP_DEMO.CYCLE, D = DROP_DEMO;
  const was = Number.isFinite(prevBeats) && prevBeats >= 0 ? (prevBeats / B) % D.CYCLE : null;
  const inStorm = b => b >= D.STORM[0] && b < D.STORM[1];
  return { hang: bar >= D.HANG[0] && bar < D.HANG[1], storm: inStorm(bar), start: inStorm(bar) && (was === null ? false : !inStorm(was)) };
}
