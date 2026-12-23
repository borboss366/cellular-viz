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
export const PAINT = { L: 0.64, C: 0.17, ACCENT_L: 0.9, ACCENT_C: 0.03 };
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
  // each repaint jumps 0.42 of the wheel (the user: "make the color snap more visibly"), never back to the last colour
  const h = fract(base + 0.13 * mask + 0.42 * n + j(1));
  return [paintOf(h), paintOf(h + 0.5 + j(2)), paintOf(h + 0.3 + j(3)), paintOf(h + j(4), PAINT.ACCENT_L, PAINT.ACCENT_C)];
}
// across a section (16 bars) the whole set's hue moves on by the golden angle, so no two sections look alike
export const SECTION = { BARS: 16, STEP: 0.381966 };
export const sectionOf = (beats, bpb = 4) => Math.floor(Math.max(0, beats) / (bpb * SECTION.BARS));
export const sectionHue = (beats, bpb = 4, seed = 1) => fract(unit(seed, 3) + SECTION.STEP * sectionOf(beats, bpb));

// ---- the repaint: the new paint spreads from the middle of the face out to the hoops, a front. On the beat it is
// abrupt (the user, 17 Dec: "the color should change more abruptly"): two or three frames; the button and the idle
// repaint are slower. A repaint asked for before the last one is done waits.
export const FRONT = { MAX: 0.75, KICK_S: 0.04, BEAT_SHARE: 0.7, IDLE_S: 8, IDLE_DUR_S: 1.6, TRIGGER_S: 0.5 };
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
// way more bouncy (the user, 17 Dec): a bigger push, a looser spring; each mask its own frequency so they wobble out of step
export const BOUNCE = { IMPULSE: 7.5, FREQ_HZ: 2.6, DAMP: 0.26, CAP: 0.45, SPREAD_HZ: 0.6 };
export const springCreate = () => ({ x: 0, v: 0 });
export function springStep(S, dt, hz = BOUNCE.FREQ_HZ) {
  const w = 2 * Math.PI * hz, n = Math.max(1, Math.ceil(Math.max(0, dt) / (1 / 240))), h = Math.max(0, dt) / n;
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

// ---- the masks: seven, each its own number of feathers, eyes and mouth (seeded), so they are a set, not copies. Every
// life of every mask has its own size and place (the user, 17 Dec: "make the size appear at random, it does not have
// to be one big mask in the center"): see placeLife. The lives run on their own offsets (beats), a splash every beat
// or two somewhere.
export const MASK_R = 1.08;   // the feather tips, the furthest anything reaches from a mask's centre (its units)
export const OFFSETS = [0, 4, 8, 2, 6, 10, 7];
export function masksOf(seed = 1) {
  const first = Array.from({ length: OFFSETS.length }, (_, i) => ({ i, off: OFFSETS[i], x: 0, y: 0, s: 0.4 }));
  return first.map(mk => {
    const i = mk.i, u = k => unit(seed, 50 * i + k);
    return {
      ...mk, seed, phase: u(1) * 2 * Math.PI,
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
// where a mask floats (no cords: the user, 17 Dec, "otherwise it looks like christmas tree decorations"): the sway tilts
// it and drifts it sideways; the bob drops it a little
// the bounce: + the mask is pushed down and squashed (wide and low), - it rebounds up and stretches (tall and thin)
export const BOB = 0.3, SQUASH = 0.45;
export function poseOf(mask, angle, bob, spin = 0) {
  const b = clampN(bob, -BOUNCE.CAP, BOUNCE.CAP);
  return { x: mask.x + 0.6 * angle, y: mask.y - b * BOB * mask.s, angle: angle + spin, s: mask.s, squash: b * SQUASH };
}
// each mask's own bounce frequency (seeded around BOUNCE.FREQ_HZ)
export const bounceHz = mask => BOUNCE.FREQ_HZ + (unit(mask.seed || 1, 900 + mask.i) - 0.5) * 2 * BOUNCE.SPREAD_HZ;

// ---- the spin (the user, 17 Dec: "spin around"): every mask turns, in turn one way and the other, the small ones
// faster; the kick throws it on (an angular velocity that decays). Each life starts upright. Its own knob since 23 Dec
// (the user: "let them turn slower (let's put the turn speed on the knob)"): the speeds below are a third of 17 Dec's,
// the knob's default (0.5) is them, its top (1) three times them, the 17 Dec speed, and 0 no turn at all.
export const SPIN = { BIG: 0.125 / 3, SMALL: 0.1, KICK: 0.15, DECAY_S: 0.55, TOP: 3 };   // turns a second; the kick's push in turns a second
export const spinCreate = () => ({ a: 0, v: 0 });
export const spinDir = mask => (mask.i % 2 ? -1 : 1);
export function spinStep(S, dt, mask, mul, kickAmp) {
  // the smaller, the faster: SMALL at the smallest size placeLife draws, BIG at the largest (mask.s: the life's size)
  const d = Math.max(0, dt), base = lerp(SPIN.SMALL, SPIN.BIG, clamp01(((mask.s ?? PLACE.S[1]) - PLACE.S[0]) / (PLACE.S[1] - PLACE.S[0]))) * mul * spinDir(mask);
  S.v = S.v * Math.exp(-d / SPIN.DECAY_S) + (kickAmp > 0 ? SPIN.KICK * Math.min(1.8, kickAmp) * mul * spinDir(mask) : 0);
  S.a = (S.a + 2 * Math.PI * (base + S.v) * d) % (2 * Math.PI * 64);
  return S;
}
// the spin knob: 0 none, 0.5 1 (a third of 17 Dec's speed), 1 SPIN.TOP (17 Dec's)
export const spinMul = k => { const x = Number.isFinite(k) ? clamp01(k) : 0.5; return x <= 0.5 ? 2 * x : 1 + (SPIN.TOP - 1) * 2 * (x - 0.5); };
export const srgbToLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

// ---- a mask's life. The user, 17 Dec: a drop "turns into a mask that later changes color and disappears", then "make
// them into splashes". Each mask place runs a 12-bar life, the three a third of the way apart so one is always arriving
// while the others live: on its bar's downbeat a splash of one colour (any hue) hits the screen, a blob with a spiked
// crown and droplets flying out on streaks; over two beats the mask grows out of it, all in the splash's colour, as the
// splash soaks in; its colours flow and the beat repaints it; on the downbeat of its tenth bar it bursts into a splash of
// its colours that flies apart. A pure function of the beat, so a seek lands in the right place.
// The user, 17 Dec, again: "still too slow ... speed up the masks appearing and disappearing": a life is three bars
// (12 beats), the places a bar apart, so a splash lands on every downbeat and a mask lives about two bars.
export const LIFE = { BEATS: 12, BLOOM_BEATS: 1, HOLD_BEATS: 2, END_BEATS: 10, BURST_BEATS: 1, SPLASH_R: 0.6 };
const easeOut = k => 1 - (1 - k) ** 3;
export function lifeOf(beats, bpb, mask) {
  const B = Math.max(1, bpb) / 4, len = LIFE.BEATS * B, x = beats - (mask.off ?? 0) * B;
  const g = Math.floor(x / len), u = x - g * len, land = 0, end = LIFE.END_BEATS * B, R = LIFE.SPLASH_R * mask.s;
  const at = mask, out = { g, u, x: at.x, y: at.y, phase: 'empty', reveal: 0, cord: 0, splash: null, live: false };
  if (u >= land && u < land + LIFE.BLOOM_BEATS * B) {
    const k = (u - land) / (LIFE.BLOOM_BEATS * B);   // the splash hits on the downbeat; the mask grows out of it as it soaks in
    out.phase = 'splash'; out.reveal = easeOut(Math.min(1, k * 1.25)); out.cord = k;
    out.splash = { x: at.x, y: at.y, R, k, mode: 1, blob: 1 - smooth(0.15, 0.85, k) };
  } else if (u < end) {
    out.phase = u < LIFE.HOLD_BEATS * B ? 'hold' : 'live'; out.reveal = 1; out.cord = 1; out.live = out.phase === 'live';
  } else if (u < end + LIFE.BURST_BEATS * B) {
    const k = (u - end) / (LIFE.BURST_BEATS * B);   // on its beat it bursts: a flat splash where it was, flying apart
    out.phase = 'burst'; out.reveal = 1 - easeOut(Math.min(1, k * 2.5)); out.cord = 1 - Math.min(1, k * 2.5);
    out.splash = { x: at.x, y: at.y, R, k, mode: 2, blob: 1 - smooth(0.0, 0.45, k) };
  }
  return out;
}
// where a new life goes, and how big it is: a seeded draw of a size (more small ones than large) and a place, tried
// until it clears every mask already there (others: [{ x, y, s }], where they are now) with its whole reach in the
// frame (driftBox); smaller and smaller if the frame is full. ok false: no room this time, the life stays empty.
// The largest size is 0.6 since 23 Dec (was 0.8): a larger mask's reach, stretched on the rebound, is taller than the
// frame, and the drift keeps every feather inside it.
export const PLACE = { S: [0.16, 0.6], SKEW: 1.2, TRIES: 40, REACH: 0.82, MARGIN: 0.17 };
export function placeLife(seed, i, g, others = []) {
  let n = 0;
  const u = () => unit((seed || 1) * 7919 + i * 131, 104729 * (g + 1000) + n++);
  for (let shrink = 1; shrink > 0.25; shrink *= 0.8) {
    for (let t = 0; t < PLACE.TRIES; t++) {
      const s = Math.max(PLACE.S[0], (PLACE.S[0] + (PLACE.S[1] - PLACE.S[0]) * u() ** PLACE.SKEW) * shrink);
      const { X: xr, Y: yr } = driftBox(s);
      const x = (u() * 2 - 1) * xr, y = (u() * 2 - 1) * yr;
      if (others.every(o => Math.hypot(x - o.x, y - o.y) > PLACE.REACH * (s + o.s) + PLACE.MARGIN)) return { x, y, s, ok: true };
    }
  }
  return { x: 0, y: 0, s: PLACE.S[0], ok: false };
}
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// each life its own mask (sticks, eyes, mouth) and its own drop colour
export function styleOf(seed, mask, g) {
  const u = k => unit(seed * 977 + mask.i, 104729 * (g + 1000) + k);
  return { spokes: [10, 12, 14][Math.floor(u(2) * 3)], eyes: u(3) < 0.5 ? 0 : 1, mouth: u(4) < 0.5 ? 0 : 1, hue: u(5) };
}
// the drop's paint: the whole mask in the drop's colour, the accent a pale clay tinted with it
export const dropPalette = hue => [paintOf(hue), paintOf(hue), paintOf(hue), paintOf(hue, PAINT.ACCENT_L, PAINT.ACCENT_C)];

// ---- the colours flow all the time (the user, 17 Dec: "the color needs to change all the time on the masks"): every
// paint turns round the hue wheel at its lightness, an eighth of the wheel a bar at the default (gentle, so the beat's
// abrupt changes stand out); the kick pushes the
// turn on (a velocity that decays), and bands ripple out over each mask. A new life starts from its drop's colour.
export const FLOW = { RATE: [0.04, 0.12, 0.3], KICK: 0.05, KICK_CAP: 0.09, DECAY_S: 0.45 };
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

// ---- the pop: every repaint kicks the mask's size (a spring), so a colour change is also seen as a snap of the shape
export const POP = { IMPULSE: 6, FREQ_HZ: 5, DAMP: 0.35, CAP: 0.12, SCALE: 0.5 };
export function popStep(S, dt) {
  const w = 2 * Math.PI * POP.FREQ_HZ, n = Math.max(1, Math.ceil(Math.max(0, dt) / (1 / 240))), h = Math.max(0, dt) / n;
  for (let i = 0; i < n; i++) { S.v += (-w * w * S.x - 2 * POP.DAMP * w * S.v) * h; S.x += S.v * h; }
  S.x = clampN(S.x, -POP.CAP, POP.CAP);
  return S;
}
// the mask's scale factor from the pop: at most 1 + CAP * SCALE
export const popScale = S => 1 + POP.SCALE * S.x;

// ---- the drift (the user, 23 Dec: "let them drift around the screen bouncing off the borders"): each life moves from
// where placeLife put it at its own slow velocity (seeded per life: any direction, the small ones quicker), and bounces
// off the frame's borders, a reflection. Not tied to the beat. Its speed is its own control, drift (the user, 23 Dec:
// "also let's add drift speed to knob too"): 0 the masks hold where they land, 0.5 the speeds below, 1 three times them;
// the sway knob is the swing only. The masks pass over each other (drawn largest first), they do not collide.
// A mask's reach: the feather tips (MASK_R) at the pop's largest size, stretched or squashed by the bounce at its cap,
// plus the bob's travel (up and down) and the swing's sideways drift (sideways). Its centre stays inside driftBox, so
// its reach stays inside the frame, at every bob, pop and swing.
export const DRIFT = { V: [0.36, 0.16], BIG_S: 0.6, JITTER: 0.35, TOP: 3 };   // units a second: the smallest … the largest; ± a share
// the drift control: 0 none, 0.5 1, 1 DRIFT.TOP
export const driftMul = k => { const x = Number.isFinite(k) ? clamp01(k) : 0.5; return x <= 0.5 ? 2 * x : 1 + (DRIFT.TOP - 1) * 2 * (x - 0.5); };
export const POP_MAX = 1 + POP.SCALE * POP.CAP;
export const reachOf = s => ({
  x: MASK_R * s * POP_MAX * (1 + SQUASH * BOUNCE.CAP) + 0.6 * SWAY.TOP,
  y: MASK_R * s * POP_MAX * (1 + SQUASH * BOUNCE.CAP) + BOB * BOUNCE.CAP * s,
});
export const FRAME = { X: 16 / 9, Y: 1 };
export const driftBox = s => { const r = reachOf(s); return { X: Math.max(0, FRAME.X - r.x), Y: Math.max(0, FRAME.Y - r.y) }; };
// a life's velocity, from the seed, the mask and the life
export function driftOf(seed, i, g, s) {
  const u = k => unit((seed || 1) * 6151 + i * 97, 104729 * (g + 1000) + k);
  const a = 2 * Math.PI * u(1), v = lerp(DRIFT.V[0], DRIFT.V[1], clamp01((s - PLACE.S[0]) / (DRIFT.BIG_S - PLACE.S[0]))) * (1 + DRIFT.JITTER * (2 * u(2) - 1));
  return { vx: v * Math.cos(a), vy: v * Math.sin(a) };
}
// a coordinate that moves at v from x0 between -L and L, reflected at each end: a pure function of the time, so it is
// the same at any frame rate and a still (or a seek) lands where the run would be
export function fold(x0, v, t, L) {
  if (!(L > 0)) return 0;
  const p = ((clampN(x0, -L, L) + L + v * t) % (4 * L) + 4 * L) % (4 * L);
  return p <= 2 * L ? p - L : 3 * L - p;
}
// where a life is after t seconds of drift at the default speed (place: placeLife's { x, y, s }; vel: driftOf). The
// scene counts t as the seconds since the life began times the drift control, so a turn of it changes the speed and
// never jumps the place
export function driftAt(place, vel, t) {
  const B = driftBox(place.s);
  return { x: fold(place.x, vel.vx, t, B.X), y: fold(place.y, vel.vy, t, B.Y) };
}
