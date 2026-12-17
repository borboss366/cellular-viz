// 40 · Hoop Masks: the maths, apart from the drawing so node can test it (.claude/skills/webgl-scene, section 2).
// Units are the scene's: y from -1 (bottom) to +1 (top), x ±16/9 on a 16:9 frame. A mask's own units: 1 is its scale
// (the outer hoop is 0.68 high in them). Time is in beats unless a name says s.

export const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
export const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const lerp = (a, b, t) => a + (b - a) * t;
// an integer hash (no Math.random: a still must be reproducible from the seed)
export const hash2 = (a, b) => {
  let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
};
export const unit = (a, b) => hash2(a, b) / 4294967296;
const fract = x => x - Math.floor(x);

// ---- paint in Oklab (Björn Ottosson). Every paint colour has the same lightness, so a repaint changes the hue and
// not the light: the flash gates count brightness changes, and a mask turning from red to green is not one.
export function oklabToLinear(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
export function linearToOklab([r, g, b]) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
// a hue (in turns) at the paint's lightness and chroma, as linear sRGB. The chroma steps down until the colour is in
// the gamut (a clipped channel would change the lightness the step above keeps fixed).
export const PAINT = { L: 0.64, C: 0.13, ACCENT_L: 0.9, ACCENT_C: 0.03 };
export function paintOf(hue, L = PAINT.L, C = PAINT.C) {
  for (let c = C; c >= 0; c -= 0.005) {
    const a = c * Math.cos(2 * Math.PI * hue), b = c * Math.sin(2 * Math.PI * hue), rgb = oklabToLinear(L, a, b);
    if (rgb.every(v => v >= -1e-4 && v <= 1 + 1e-4)) return rgb.map(v => clampN(v, 0, 1));
  }
  return oklabToLinear(L, 0, 0).map(v => clampN(v, 0, 1));
}
// the four paints of a mask: its left half, its right half (across the wheel from the left: the split face), the inner
// hoop and the cheek stripes (a third of the way round), and the accent (the eye rings and the forehead dots: a pale
// clay, tinted towards the left half). base: the section's hue; n: which repaint of this mask it is.
export const SLOTS = ['left', 'right', 'hoop', 'accent'];
export function paletteOf(seed, mask, n, base) {
  const j = k => (unit(seed * 131 + mask, 7919 * n + k) - 0.5) * 0.18;
  const h = fract(base + 0.13 * mask + 0.29 * n + j(1));
  return [paintOf(h), paintOf(h + 0.5 + j(2)), paintOf(h + 0.3 + j(3)), paintOf(h + j(4), PAINT.ACCENT_L, PAINT.ACCENT_C)];
}
// across a section (16 bars) the whole set's hue moves on by the golden angle, so no two sections look alike
export const SECTION = { BARS: 16, STEP: 0.381966 };
export const sectionOf = (beats, bpb = 4) => Math.floor(Math.max(0, beats) / (bpb * SECTION.BARS));
export const sectionHue = (beats, bpb = 4, seed = 1) => fract(unit(seed, 3) + SECTION.STEP * sectionOf(beats, bpb));

// ---- the repaint: the new paint spreads from the middle of the face out to the hoops, a front over a fraction of a
// beat (a local, travelling change, not a frame-wide switch). A repaint asked for before the last one is done waits.
export const FRONT = { MAX: 0.75, KICK_S: 0.32, BEAT_SHARE: 0.7, IDLE_S: 8, IDLE_DUR_S: 1.6, TRIGGER_S: 0.5 };
export const paintCreate = colours => ({ from: colours, to: colours, front: FRONT.MAX, dur: 1, n: 0 });
export const paintDone = P => P.front >= FRONT.MAX;
export function paintStart(P, colours, durS) {
  if (!paintDone(P)) return false;
  P.from = P.to; P.to = colours; P.front = 0; P.dur = Math.max(0.05, durS); P.n++;
  return true;
}
export function paintStep(P, dt) { if (!paintDone(P)) P.front = Math.min(FRONT.MAX, P.front + FRONT.MAX * Math.max(0, dt) / P.dur); return P; }
// a kick's front: quick, but always done inside the beat (at 180 bpm too)
export const kickDur = bpm => Math.min(FRONT.KICK_S, FRONT.BEAT_SHARE * 60 / (Number.isFinite(bpm) && bpm > 0 ? bpm : 120));

// the paint knob (0..1, 0.5 the default): how often the kicks repaint, in beats. The user, 17 Dec: "color should change
// on every other count of a 120 bpm song": at the default every living mask repaints on every other beat (counts 1
// and 3 of a bar); down, once a bar; up, on every beat. Counted in beats, so it follows the tempo.
export function paintEvery(k) {
  const x = Number.isFinite(k) ? clamp01(k) : 0.5;
  return { every: x < 0.25 ? 4 : x < 0.75 ? 2 : 1, all: true };
}
// whose bar it is: left, middle, right, middle (the masks are 0 left, 1 middle, 2 right)
export const BAR_ORDER = [0, 1, 2, 1];
export const activeMask = (beats, bpb = 4) => BAR_ORDER[((Math.floor(Math.max(0, beats) / bpb) % 4) + 4) % 4];

// ---- the kick, the second thing it does: the masks bob on their cords and the feathers flick. A damped spring; the
// kick pushes its velocity (inertia), never its place. x: 0 at rest, + the masks dropped and the feathers flung.
export const BOUNCE = { IMPULSE: 4.6, FREQ_HZ: 2.6, DAMP: 0.38, CAP: 0.3 };
export const springCreate = () => ({ x: 0, v: 0 });
export function springStep(S, dt) {
  const w = 2 * Math.PI * BOUNCE.FREQ_HZ, n = Math.max(1, Math.ceil(Math.max(0, dt) / (1 / 240))), h = Math.max(0, dt) / n;
  for (let i = 0; i < n; i++) { S.v += (-w * w * S.x - 2 * BOUNCE.DAMP * w * S.v) * h; S.x += S.v * h; }
  S.x = clampN(S.x, -BOUNCE.CAP, BOUNCE.CAP);
  return S;
}
export function springKick(S, amp) { if (amp > 0) S.v += BOUNCE.IMPULSE * amp; return S; }

// ---- beat strength (?beatGain, clock.beatGain): only into the beat terms, each with its own cap. 1: unchanged.
export const BEAT = { G_MAX: 3, KICK: 1, KICK_CAP: 1.8 };
export function beatTerms(g) {
  const gg = Number.isFinite(g) ? clampN(g, 0, BEAT.G_MAX) : 1;
  return { g: gg, kick: Math.min(BEAT.KICK_CAP, BEAT.KICK * gg) };
}
// no beat: the kicks come from the music's own low end (an onset on the energy envelope)
export const ENERGY = { ON: 0.35, GAP_S: 0.2 };
export const onsetCreate = () => ({ prev: 0, last: -1e9 });
export function energyOnset(O, kick, t) {
  const k = Number.isFinite(kick) ? kick : 0, on = k > ENERGY.ON && O.prev <= ENERGY.ON && t - O.last >= ENERGY.GAP_S;
  O.prev = k; if (on) O.last = t;
  return on;
}

// ---- the masks: three, hanging on cords from above the frame. The middle one large, two smaller at the sides; each
// its own number of feathers, eyes and mouth (seeded), so they are a set, not copies.
export const MASK_R = 1.08;   // the feather tips, the furthest anything reaches from a mask's centre (its units)
export const HOOP_TOP = 0.68;   // where the cord ties on
export const PIVOT_Y = 1.25;
export const LAYOUT = [{ x: -1.2, y: 0.0, s: 0.5 }, { x: 0, y: 0.06, s: 0.82 }, { x: 1.2, y: 0.0, s: 0.5 }];
export function masksOf(seed = 1) {
  return LAYOUT.map((L, i) => {
    const u = k => unit(seed, 50 * i + k);
    return {
      i, ...L, phase: u(1) * 2 * Math.PI,
      spokes: [10, 12, 14][Math.floor(u(2) * 3)],
      eyes: u(3) < 0.5 ? 0 : 1,    // 0 almond, 1 crescent
      mouth: i === 1 ? Math.floor(u(4) * 2) : (u(4) < 0.5 ? 0 : 1),   // 0 an arch, 1 an open oval with pegs
    };
  });
}
// the sway knob (0..1, 0.5 the default): the swing's amplitude in radians, still … a wide swing
export const SWAY = { MID: 0.05, TOP: 0.14, PER_BARS: 2, SILENT: 0.5 };
export const swayAmp = k => { const x = Number.isFinite(k) ? clamp01(k) : 0.5; return x <= 0.5 ? SWAY.MID * 2 * x : SWAY.MID + (SWAY.TOP - SWAY.MID) * 2 * (x - 0.5); };
// each mask swings on its cord, a slow pendulum over two bars, each a little out of step with the others
export const swingOf = (beats, bpb, mask, amp, act = 1) =>
  amp * lerp(SWAY.SILENT, 1, clamp01(act)) * Math.sin(2 * Math.PI * beats / (bpb * SWAY.PER_BARS) + mask.phase);
// where a mask hangs: its cord from the pivot above the frame, turned by the swing; the bob drops it a little
export const BOB = 0.05;
export function poseOf(mask, angle, bob) {
  const len = PIVOT_Y - mask.y, drop = Math.max(0, bob) * BOB * mask.s;
  return { x: mask.x + Math.sin(angle) * len, y: PIVOT_Y - Math.cos(angle) * len - drop, angle, s: mask.s, pivot: [mask.x, PIVOT_Y] };
}
export const srgbToLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

// ---- a mask's life (the user, 17 Dec: "a blue color drop drops on the screen and turns into a mask that later changes
// color and disappears ... does not have to be blue only"). Each mask place runs a 12-bar life, the three a third of
// the way apart so one is always arriving while the others live. A drop of one colour pours onto the screen (the user,
// 17 Dec: "pour onto the screen rather than parallel to it"): it comes out of the distance towards the viewer over the
// two beats before its bar, growing as it nears, and splats on the glass on the downbeat; over two beats the splat
// spreads into the mask, all in the drop's colour; its colours flow from then on and the kicks repaint it; after its
// tenth bar it draws back into a drop that goes away into the distance. A pure function of the beat, so a seek
// lands in the right place.
export const LIFE = { BARS: 12, OFFSET_BARS: [0, 4, 8], FALL_BEATS: 2, BLOOM_BEATS: 2, HOLD_BEATS: 4, END_BARS: 10, SHRINK_BEATS: 2, AWAY_BEATS: 1.5,
  FAR: 0.12, ARC: 0.22, DROP_R: 0.22 };
const easeOut = k => 1 - (1 - k) ** 3;
export function lifeOf(beats, bpb, mask) {
  const B = Math.max(1, bpb), len = LIFE.BARS * B, x = beats - LIFE.OFFSET_BARS[mask.i % LIFE.OFFSET_BARS.length] * B;
  const g = Math.floor(x / len), u = x - g * len, land = B, end = LIFE.END_BARS * B, r0 = LIFE.DROP_R * mask.s;
  const out = { g, u, phase: 'empty', reveal: 0, cord: 0, drop: null, live: false, splash: 0 };
  if (u >= land - LIFE.FALL_BEATS && u < land) {
    const k = (u - (land - LIFE.FALL_BEATS)) / LIFE.FALL_BEATS;   // comes towards the viewer: its size goes as 1 / distance
    const z = lerp(1 / LIFE.FAR, 1, k);
    out.phase = 'fall'; out.drop = { x: mask.x, y: mask.y + LIFE.ARC * mask.s * (1 - k * k), r: r0 / z, stretch: 1, k };
  } else if (u >= land && u < land + LIFE.BLOOM_BEATS) {
    const k = (u - land) / LIFE.BLOOM_BEATS;   // the drop flattens and spreads into the mask
    out.phase = 'bloom'; out.reveal = easeOut(k); out.cord = k; out.splash = k;
    out.drop = { x: mask.x, y: mask.y, r: r0 * (1 - k) * 1.3, stretch: 0, k };
  } else if (u >= land + LIFE.BLOOM_BEATS && u < end) {
    out.phase = u < land + LIFE.HOLD_BEATS ? 'hold' : 'live'; out.reveal = 1; out.cord = 1; out.live = out.phase === 'live';
  } else if (u >= end && u < end + LIFE.SHRINK_BEATS) {
    const k = (u - end) / LIFE.SHRINK_BEATS;   // the mask draws back into a drop
    out.phase = 'shrink'; out.reveal = 1 - k * k; out.cord = 1 - k;
    out.drop = { x: mask.x, y: mask.y, r: r0 * k, stretch: 1, k };
  } else if (u >= end + LIFE.SHRINK_BEATS && u < end + LIFE.SHRINK_BEATS + LIFE.AWAY_BEATS) {
    const k = (u - end - LIFE.SHRINK_BEATS) / LIFE.AWAY_BEATS;   // and goes away into the distance
    out.phase = 'away'; out.drop = { x: mask.x, y: mask.y + LIFE.ARC * mask.s * k * k, r: r0 / lerp(1, 1 / LIFE.FAR, k * k), stretch: 1, k };
  }
  return out;
}
// each life its own mask (sticks, eyes, mouth) and its own drop colour
export function styleOf(seed, mask, g) {
  const u = k => unit(seed * 977 + mask.i, 104729 * (g + 1000) + k);
  return { spokes: [10, 12, 14][Math.floor(u(2) * 3)], eyes: u(3) < 0.5 ? 0 : 1, mouth: u(4) < 0.5 ? 0 : 1, hue: u(5) };
}
// the drop's paint: the whole mask in the drop's colour, the accent a pale clay tinted with it
export const dropPalette = hue => [paintOf(hue), paintOf(hue), paintOf(hue), paintOf(hue, PAINT.ACCENT_L, PAINT.ACCENT_C)];

// ---- the colours flow all the time (the user, 17 Dec: "the color needs to change all the time on the masks"): every
// paint turns round the hue wheel at its lightness, a quarter of the wheel a bar at the default; the kick pushes the
// turn on (a velocity that decays), and bands ripple out over each mask. A new life starts from its drop's colour.
export const FLOW = { RATE: [0.08, 0.25, 0.6], KICK: 0.05, KICK_CAP: 0.09, DECAY_S: 0.45 };
// the paint knob also sets the flow: turns a bar, slow … quick
export const flowRate = k => { const x = Number.isFinite(k) ? clamp01(k) : 0.5; return x <= 0.5 ? lerp(FLOW.RATE[0], FLOW.RATE[1], 2 * x) : lerp(FLOW.RATE[1], FLOW.RATE[2], 2 * x - 1); };
export const flowCreate = () => ({ turns: 0, kv: 0 });
// one step: dt seconds at bps beats a second; kickAmp the kick's strength this frame (beat terms applied)
export function flowStep(F, dt, bps, bpb, rate, kickAmp) {
  const d = Math.max(0, dt);
  F.kv = F.kv * Math.exp(-d / FLOW.DECAY_S) + (kickAmp > 0 ? Math.min(FLOW.KICK_CAP, FLOW.KICK * kickAmp) / FLOW.DECAY_S : 0);
  F.turns = (F.turns + (rate * bps / Math.max(1, bpb) + F.kv) * d) % 4096;
  return F;
}
// a colour turned round the hue wheel at its own lightness (the shader does the same per pixel)
export function hueTurn(rgb, turns) {
  const [L, a, b] = linearToOklab(rgb), c = Math.cos(2 * Math.PI * turns), s = Math.sin(2 * Math.PI * turns);
  return oklabToLinear(L, c * a - s * b, s * a + c * b).map(v => clampN(v, 0, 1));
}
