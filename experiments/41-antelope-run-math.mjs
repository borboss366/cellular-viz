// 41 · Antelope Run: the maths, apart from the drawing so node can test it (.claude/skills/webgl-scene, section 2).
// Units are the scene's: y from -1 (bottom) to +1 (top), x ±16/9 on a 16:9 frame. An antelope's own units: 1 is its
// scale (its body is about 0.84 long, its hooves 0.62 below its back's middle). Time is in beats unless a name says s.

export const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
export const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// an integer hash (no Math.random: a still must be reproducible from the seed)
export const hash2 = (a, b) => {
  let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
};
export const unit = (a, b) => hash2(a, b) / 4294967296;

// ---- the herd: two rows running to the left through the wheat, the far row smaller and higher. Each antelope keeps
// its own place in the herd and drifts slowly forward and back in it (over eight bars), so they overtake each other.
export const ROWS = [
  { n: 4, s: 0.22, ground: -0.25, depth: 0.62 },   // far: behind the middle wheat
  { n: 6, s: 0.4, ground: -0.53, depth: 1 },      // near: behind the front wheat
];
export const HERD_N = ROWS.reduce((n, r) => n + r.n, 0);
export const DRIFT = { AMP: 0.22, BARS: 8, SPAN: 1.25 };
export function herdOf(seed = 1) {
  const out = [];
  ROWS.forEach((r, row) => {
    for (let k = 0; k < r.n; k++) {
      const i = out.length, u = j => unit(seed * 613 + i, j);
      // spread across the frame, the near row a little wider, with a seeded jitter
      const x0 = -DRIFT.SPAN * r.depth + (2 * DRIFT.SPAN * r.depth) * (k + 0.5) / r.n + (u(1) - 0.5) * 0.16;
      out.push({ i, row, x0, ground: r.ground, s: r.s * (0.92 + 0.16 * u(2)), depth: r.depth, gaitOff: u(3), driftPh: u(4) * 2 * Math.PI, horns: 0.85 + 0.3 * u(5), seed });
    }
  });
  return out;
}
export const driftOf = (beats, bpb, a) => DRIFT.AMP * a.depth * Math.sin(2 * Math.PI * beats / (Math.max(1, bpb) * DRIFT.BARS) + a.driftPh);

// ---- the gallop: one stride a beat (so the herd runs faster when the song does), each antelope a little out of step.
// The stride's phase is integrated, not read off the clock, so a slowing herd (silence) does not jump. The legs' swing
// fades with the run (act): at 0 they barely walk.
export const GAIT = { STRIDES_PER_BEAT: 1, WALK: 0.3 };
export const gaitCreate = a => ({ ph: a.gaitOff, amp: 1 });
export function gaitStep(G, dt, bps, act) {
  const run = lerp(GAIT.WALK, 1, clamp01(act)), d = Number.isFinite(dt) ? Math.max(0, dt) : 0, r = Number.isFinite(bps) ? Math.max(0, bps) : 2;
  G.ph = (G.ph + GAIT.STRIDES_PER_BEAT * r * run * d) % 1024;
  G.amp += (run - G.amp) * (1 - Math.exp(-d / 0.4));
  return G;
}
// the ground goes by under the herd at the stride's speed: uv units a second at the near row's depth
export const SCROLL = { PER_STRIDE: 0.42 };
export const scrollSpeed = (bps, act) => SCROLL.PER_STRIDE * GAIT.STRIDES_PER_BEAT * bps * lerp(GAIT.WALK, 1, clamp01(act));

// ---- the pronk (the springbok's leap straight up, the legs tucked under it, the back a little arched): the kick's one big thing. A leap is
// a parabola over its time; its height in the antelope's own units scales with the kick (beat terms applied).
export const PRONK = { H: 0.6, H_CAP: 1, BEATS: 0.9, MAX_S: 0.5 };
export const pronkDur = bpm => Math.min(PRONK.MAX_S, PRONK.BEATS * 60 / (Number.isFinite(bpm) && bpm > 0 ? bpm : 120));
export const pronkCreate = () => ({ t: -1, dur: 1, h: 0, n: 0 });
// a leap starts only on the ground (a kick mid-air is spent on another antelope)
export const onGround = P => P.t < 0;
export function pronkStart(P, h, durS) {
  if (!onGround(P) || !(h > 0)) return false;
  P.t = 0; P.dur = Math.max(0.1, durS); P.h = Math.min(PRONK.H_CAP, h); P.n++;
  return true;
}
// one step; returns true on the frame it lands
export function pronkStep(P, dt) {
  if (P.t < 0) return false;
  P.t += Math.max(0, dt);
  if (P.t >= P.dur) { P.t = -1; return true; }
  return false;
}
// the lift (own units) and the pose's weight (0 galloping … 1 the legs tucked), the pose held a little either side
export function pronkPose(P) {
  if (P.t < 0) return { lift: 0, w: 0 };
  const k = P.t / P.dur;
  return { lift: P.h * 4 * k * (1 - k), w: smooth(0, 0.18, k) * (1 - smooth(0.8, 1, k)) };
}

// the leap knob (0..1, 0.5 the default): how many leap on a kick. 0: one antelope on each bar's downbeat; the default:
// two on every kick, and the whole herd on the downbeat of every fourth bar; 1: the whole herd on every kick.
export function leapPlan(k, beatIndex, bpb = 4) {
  const x = Number.isFinite(k) ? clamp01(k) : 0.5, B = Math.max(1, bpb), down = ((beatIndex % B) + B) % B === 0;
  if (x < 0.25) return down ? 1 : 0;
  if (x < 0.75) return down && (((Math.floor(beatIndex / B) % 4) + 4) % 4) === 0 ? HERD_N : 2;
  return HERD_N;
}
// who leaps next: a seeded order through the herd, so every antelope gets its turn and neighbours rarely leap together
export function leapOrder(seed = 1) {
  const idx = Array.from({ length: HERD_N }, (_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(unit(seed * 31 + 7, i) * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx;
}

// ---- beat strength (?beatGain, clock.beatGain): only into the beat terms, each with its own cap. 1: unchanged.
export const BEAT = { G_MAX: 3, KICK: 1, KICK_CAP: 1.7 };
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

// ---- the wind in the wheat: the wind knob (0 still air … 1 a gale) sets the sway; a gust rolls across the field
// right to left once a bar, stronger with the bass. The wheat's sway is the slow layer; the gust is the bar's.
export const WIND = { SWAY: [0.0, 0.035, 0.09], GUST: [0, 0.06, 0.16], BASS: 0.6 };
const knob3 = (k, [a, b, c]) => { const x = Number.isFinite(k) ? clamp01(k) : 0.5; return x <= 0.5 ? lerp(a, b, 2 * x) : lerp(b, c, 2 * x - 1); };
export const windSway = k => knob3(k, WIND.SWAY);
export const gustAmp = (k, bass = 0) => knob3(k, WIND.GUST) * (1 + WIND.BASS * clamp01(bass));
// where the bar's gust is: from off the right edge on the downbeat to off the left edge by the bar's end (the way the herd runs)
export const gustX = (beats, bpb = 4) => { const B = Math.max(1, bpb), f = ((beats / B) % 1 + 1) % 1; return 2.4 - 4.8 * f; };

// ---- the light across a section: sunset, dusk, moonlight, each a section (16 bars), crossfading over the last bar
export const SECTION = { BARS: 16, MOODS: 3, FADE_BARS: 1 };
export const sectionOf = (beats, bpb = 4) => Math.floor(Math.max(0, beats) / (Math.max(1, bpb) * SECTION.BARS));
// the mood as a number: k + fraction, the fraction rising over the section's last bar into the next mood
export function moodOf(beats, bpb = 4) {
  const B = Math.max(1, bpb), len = B * SECTION.BARS, x = Math.max(0, beats), sec = Math.floor(x / len);
  const f = smooth(len - B * SECTION.FADE_BARS, len, x - sec * len);
  return (sec + f) % SECTION.MOODS;
}

// ---- dust: each landing throws up a puff at the hooves, lit by the low sun; it stays where it fell (the ground goes
// by), spreads and fades. The highs add chaff glinting in the air.
export const DUST = { S: 0.9, R: 0.55 };
export const dustK = (now, t0) => clamp01((now - t0) / DUST.S);

// ---- now and then (the user, 17 Dec: "an occasional baobab tree that they pass and also some occasional birds").
// A baobab stands at the far edge of the field and goes by with the ground, left to right as the herd runs left; when
// it has gone, the next comes after a seeded wait. One stands in the frame from the start. A flock of birds crosses the
// sky the way the herd runs, in a loose V, each wing beat on the music's beat, the next flock after a longer wait.
export const TREE = { F: 0.5, GAP_S: [5, 14], S: [0.45, 0.62], ENTER: -2.4, EXIT: 2.4, FIRST_X: 0.95, BASE: -0.215 };
export const FLOCK = { V: 0.32, GAP_S: [10, 24], FIRST_S: 1, N: [4, 8], MAX: 8, Y: [0.25, 0.62], S: [0.034, 0.046], ENTER: 2.2, EXIT: -2.7, ROW: [0.075, 0.042] };
const between = ([a, b], u) => a + (b - a) * u;
export function sceneryCreate(seed = 1) {
  const u = k => unit(seed * 4241 + 17, k);
  return { seed, n: 0, tree: { x: TREE.FIRST_X, s: between(TREE.S, u(1)), id: 0 }, treeWait: 0, trees: 1, flock: null, flockWait: FLOCK.FIRST_S, flocks: 0 };
}
// one step: dt seconds, the ground's speed (uv a second at the near row's depth)
export function sceneryStep(S, dt, speed) {
  const d = Number.isFinite(dt) ? Math.max(0, dt) : 0, v = Number.isFinite(speed) ? Math.max(0, speed) : 0;
  const u = () => unit(S.seed * 4241 + 17, 100 + S.n++);
  if (S.tree) { S.tree.x += v * TREE.F * d; if (S.tree.x > TREE.EXIT) { S.tree = null; S.treeWait = between(TREE.GAP_S, u()); } }
  else if ((S.treeWait -= d) <= 0) { S.tree = { x: TREE.ENTER, s: between(TREE.S, u()), id: S.trees }; S.trees++; }
  if (S.flock) { S.flock.x -= FLOCK.V * d; if (S.flock.x < FLOCK.EXIT) { S.flock = null; S.flockWait = between(FLOCK.GAP_S, u()); } }
  else if ((S.flockWait -= d) <= 0) {
    S.flock = { x: FLOCK.ENTER, y: between(FLOCK.Y, u()), s: between(FLOCK.S, u()), n: Math.round(between(FLOCK.N, u())), id: S.flocks };
    S.flocks++;
  }
  return S;
}
// the flock's birds: the leader in front (to the left), the others behind it in two arms of a V; each wing beat on the
// beat, passed down the line; flap -1 … 1
export function birdsOf(F, beats) {
  if (!F) return [];
  return Array.from({ length: F.n }, (_, k) => {
    const r = Math.ceil(k / 2), side = k % 2 ? 1 : -1, j = unit(F.id * 97 + 5, k) - 0.5;
    return { x: F.x + FLOCK.ROW[0] * r + 0.02 * j, y: F.y + side * FLOCK.ROW[1] * r + 0.012 * Math.sin(2 * Math.PI * beats / 4 + k), s: F.s * (0.9 + 0.2 * unit(F.id * 97 + 6, k)), flap: Math.sin(2 * Math.PI * (beats - 0.12 * k)) };
  });
}
