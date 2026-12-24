// 47 · Tiger in the Leaves: the maths, apart from the drawing so node can test it (.claude/skills/webgl-scene, section 2).
// World units are the three.js scene's: the camera at z = 10 looks at the origin, y up. A tiger's own units: 1 is its
// scale; it faces +x, its paws on y = 0, its body about 2.3 long and its shoulder about 1 high. Time is in beats unless
// a name says s.

export const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
export const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// an integer hash (no Math.random: a still must be reproducible from the seed); copied from 41, not imported
export const hash2 = (a, b) => {
  let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
};
export const unit = (a, b) => hash2(a, b) / 4294967296;
const between = ([a, b], u) => a + (b - a) * u;
// a knob's three points: 0, the middle (the normal look), 1
export const knob3 = (k, [a, b, c]) => { const x = Number.isFinite(k) ? clamp01(k) : 0.5; return x <= 0.5 ? lerp(a, b, 2 * x) : lerp(b, c, 2 * x - 1); };

// ---- the camera and the depth layers. Front to back; the tiger walks between L2 and L3 on the drop, and between L1
// and L2 in the verse (in front of L2, so its striped flank shows in L2's gaps; the crossing waits for it to leave). hh: the frame's half-height at that depth (fov 35, the camera at z 10).
export const CAM = { Z: 10, FOV: 35 };
export const halfH = z => (CAM.Z - z) * Math.tan((CAM.FOV / 2) * Math.PI / 180);
export const halfW = z => halfH(z) * 16 / 9;
export const KIND = { BANANA: 0, FAN: 1, MONSTERA: 2, SWORD: 3, FERN: 4, ROUND: 5 };
// each kind: its card's width as a share of its length
export const ASPECT = [0.34, 0.95, 0.5, 0.07, 0.32, 0.5];
// per layer: depth, count at the default density, length as a share of the frame's height there, light (black deeper
// in), where the stems sit ('edge': the frame's sides and bottom only, so the middle shows the layers behind; 'all'),
// the kinds it draws from, and whether it sweeps apart on the drop
export const LAYERS = [
  { z: 7.0, n: 6, len: [0.75, 1.05], light: 0.3, place: 'edge', kinds: [0, 2, 5, 1, 3], part: 1 },
  { z: 5.0, n: 12, len: [0.55, 0.8], light: 0.6, place: 'edge', kinds: [0, 2, 4, 5, 1, 3], part: 1 },
  { z: 3.0, n: 26, len: [0.34, 0.52], light: 0.92, place: 'all', kinds: [0, 1, 2, 3, 4, 5], part: 1 },
  { z: 0.0, n: 34, len: [0.3, 0.46], light: 0.5, place: 'all', kinds: [0, 1, 2, 3, 4, 5], part: 0 },
  { z: -2.5, n: 42, len: [0.28, 0.42], light: 0.26, place: 'all', kinds: [0, 1, 2, 4, 5, 3], part: 0 },
  { z: -5.0, n: 48, len: [0.26, 0.4], light: 0.12, place: 'all', kinds: [0, 1, 2, 4, 5, 3], part: 0 },
];
export const TIGER_Z = { DROP: 1.6, VERSE: 3.6 };
// the density knob: 0.6 … 1 … 1.5 × each layer's count (the front two layers at most 1.15 ×, so the frame never closes)
export const densityOf = k => knob3(k, [0.6, 1, 1.5]);
export const DENSITY_MAX = 1.5, FRONT_MAX = 1.15;
// the leaves, front to back (the order early depth rejection likes), laid out once at the most the knob can ask for;
// each carries a seeded rank, and the knob shows the leaves whose rank is under its share (visibleAt), so turning it
// adds or takes away leaves where they are, never moves the others. Each: its layer, kind, base (x, y, z), its
// resting angle (0: pointing up, + to the left), length, width, tone (0..1 within its kind's greens), russet or not,
// light, which side of its card faces the moon (+1: the card's +y half), how far it sweeps apart, its seed, its rank
export function layoutOf(seed = 1) {
  const out = [];
  LAYERS.forEach((L, li) => {
    const hh = halfH(L.z), hw = halfW(L.z), n = Math.round(L.n * (li < 2 ? FRONT_MAX : DENSITY_MAX));
    for (let k = 0; k < n; k++) {
      const u = j => unit(seed * 7919 + li * 1031 + k, j);
      let x, y, ang;
      if (L.place === 'edge') {
        // round the frame: left side, bottom, right side, by turns; leaning in towards the middle
        const side = k % 3, t = (k + u(1)) / n;
        if (side === 0) { x = -hw * (0.95 + 0.2 * u(2)); y = -hh + 2 * hh * between([0.05, 0.95], u(3)); ang = -between([0.5, 1.3], u(4)); }
        else if (side === 2) { x = hw * (0.95 + 0.2 * u(2)); y = -hh + 2 * hh * between([0.05, 0.95], u(3)); ang = between([0.5, 1.3], u(4)); }
        else { x = hw * (2 * t - 1) * 1.1; y = -hh * (1.05 + 0.1 * u(3)); ang = (x > 0 ? 1 : -1) * between([0.0, 0.7], u(4)); }
      } else {
        // a jittered grid over the frame and a margin round it, stems pointing up and fanning out
        const cols = Math.max(2, Math.round(Math.sqrt(n * 16 / 9))), rows = Math.ceil(n / cols), c = k % cols, r = Math.floor(k / cols);
        x = -hw * 1.1 + 2.2 * hw * (c + u(1)) / cols;
        y = -hh * 1.15 + 2.1 * hh * (r + u(2)) / rows - 0.25 * hh;
        ang = (u(4) - 0.5) * 2.2 + (x / hw) * -0.25;
      }
      const kind = L.kinds[Math.floor(u(5) * L.kinds.length) % L.kinds.length];
      const len = 2 * hh * between(L.len, u(6)) * (kind === KIND.SWORD ? 1.25 : kind === KIND.FAN ? 0.7 : 1);
      const russet = li >= 1 && li <= 3 && u(7) < 0.07 && kind !== KIND.SWORD;
      out.push({ i: out.length, layer: li, kind, x, y, z: L.z - 0.04 * u(8), ang, len, wid: len * ASPECT[kind], tone: u(9), russet,
        light: L.light * (0.78 + 0.32 * u(10)), up: Math.cos(ang) >= 0 ? 1 : -1, part: L.part, seed: hash2(seed, out.length) % 997,
        rank: u(11) });
    }
  });
  return out;
}
// is a leaf shown at this density knob (0..1)? Its seeded rank under its layer's share of the most; the grid places
// are jittered and the ranks random, so any share is spread over the whole frame
export const shareOf = (layer, k) => { const d = densityOf(k); return layer < 2 ? Math.min(d, FRONT_MAX) / FRONT_MAX : d / DENSITY_MAX; };
export const visibleAt = (leaf, k) => leaf.rank < shareOf(leaf.layer, k);
export const MAX_LEAVES = LAYERS.reduce((n, L, li) => n + Math.round(L.n * (li < 2 ? FRONT_MAX : DENSITY_MAX)), 0);

// ---- the leaves move: each is a damped spring (an angle about its stem and a small shift), pushed by the kick from
// one place outwards; the wind sways them, the bar's gust rolls across. The kick pushes a velocity (inertia), not a
// position: the leaves spring back over about a beat.
export const SPRING = { K: 60, C: 7, KICK_W: 3.2, KICK_V: 0.6, R: 0.9, MAX_A: 0.45, MAX_D: 0.25 };
export const springCreate = () => ({ a: 0, va: 0, dx: 0, dy: 0, vx: 0, vy: 0 });
export function springStep(S, dt, ka = 0, kx = 0, ky = 0) {
  const d = Number.isFinite(dt) ? clampN(dt, 0, 0.05) : 0;
  S.va += (-SPRING.K * (S.a - ka) - SPRING.C * S.va) * d; S.a = clampN(S.a + S.va * d, -SPRING.MAX_A, SPRING.MAX_A);
  S.vx += (-SPRING.K * (S.dx - kx) - SPRING.C * S.vx) * d; S.dx = clampN(S.dx + S.vx * d, -SPRING.MAX_D, SPRING.MAX_D);
  S.vy += (-SPRING.K * (S.dy - ky) - SPRING.C * S.vy) * d; S.dy = clampN(S.dy + S.vy * d, -SPRING.MAX_D, SPRING.MAX_D);
  return S;
}
// the kick at (px, py) on the frame (-1..1 each way, as a share of the half-width and half-height): a leaf whose middle
// is near it is pushed away, its tip turned away from the place. amp: the beat term (capped). Returns the impulse.
export function kickImpulse(leaf, mid, px, py, amp) {
  const hh = halfH(leaf.z), hw = halfW(leaf.z), qx = (mid[0] / hw - px), qy = (mid[1] / hh - py), r2 = qx * qx + qy * qy;
  const f = amp * Math.exp(-r2 / (SPRING.R * SPRING.R)), len = Math.sqrt(r2) || 1;
  // the leaf's direction, and which way turning it moves its tip away from the place
  // the torque of the push on the leaf's direction (z of direction x push): + turns it left; a leaf along the push only moves
  const dx = -Math.sin(leaf.ang), dy = Math.cos(leaf.ang), cross = dx * (qy / len) - dy * (qx / len);
  return { va: SPRING.KICK_W * f * cross, vx: SPRING.KICK_V * f * qx / len, vy: SPRING.KICK_V * f * qy / len };
}
// where the kicks land: a seeded walk round the frame, each a golden-angle turn (0.618, ± 0.05) from the last, never
// near the centre, so two kicks in a row are never near each other (the brief: it moves from kick to kick)
export function kickPlace(seed, n) {
  const a = 2 * Math.PI * (0.618 * n + 0.1 * unit(seed * 31 + 3, n) + 0.13 * seed), r = between([0.4, 0.85], unit(seed * 31 + 4, n));
  return [r * Math.cos(a) * 0.9, r * Math.sin(a) * 0.8];
}
export const WIND = { SWAY: [0.0, 0.05, 0.14], GUST: [0, 0.12, 0.3], HZ: 0.23 };
export const windSway = k => knob3(k, WIND.SWAY);
export const gustAmp = (k, bass = 0) => knob3(k, WIND.GUST) * (1 + 0.5 * clamp01(bass));
// the bar's gust: off the left edge on the downbeat to off the right edge by the bar's end (-1.4 … 1.4, frame units)
export const gustX = (beats, bpb = 4) => { const B = Math.max(1, bpb), f = ((beats / B) % 1 + 1) % 1; return -1.4 + 2.8 * f; };

// ---- the tiger's walk: a lateral-sequence walk, one paw landing a beat (left hind, left fore, right hind, right
// fore), so one stride is four beats. The stride's phase is integrated (as 41's gait), never read off the clock, so a
// tempo change or a stop does not make the legs jump; the ground speed comes from the stride (STRIDE body units a
// cycle), so a paw on the ground stays where it was put.
export const GAIT = { BEATS_PER_STRIDE: 4, STRIDE: 1.5, DUTY: 0.68, LIFT: 0.16, OFFSETS: [0.0, 0.25, 0.5, 0.75] };
// the legs: hind near, fore near, hind far, fore far; [hip x, hip y, upper, lower, the joint behind (+1) or before]
// The hind joint is the hock and points behind; the fore joint is the wrist and points ahead, as a cat's foreleg folds
// back at the wrist in the swing.
// the wrist's flick: in the swing the paw folds back (toes down and behind), most early in the swing, flat again
// before it lands. Radians, the paw's angle from flat (-: turned down at the toes' end, behind)
export const FLICK = { FORE: 1.9, HIND: 0.7, END: 0.74 };
export const pawAngle = (s, fore) => (s > 0 ? -(fore ? FLICK.FORE : FLICK.HIND) * Math.sin(Math.PI * clamp01(s / FLICK.END)) : 0);
export const LEGS = [
  { name: 'hindL', off: 0.0, hip: [-0.6, 0.9], a: 0.5, b: 0.55, bend: 1, near: true },
  { name: 'foreL', off: 0.25, hip: [0.58, 0.84], a: 0.45, b: 0.48, bend: -1, near: true },
  { name: 'hindR', off: 0.5, hip: [-0.52, 0.9], a: 0.5, b: 0.55, bend: 1, near: false },
  { name: 'foreR', off: 0.75, hip: [0.66, 0.84], a: 0.45, b: 0.48, bend: -1, near: false },
];
export const gaitCreate = (ph = 0) => ({ ph, x: 0, go: 1 });
// one step: dt s, beats a second, go (0 stood still … 1 walking). Returns the ground covered (body units).
export function gaitStep(G, dt, bps, go) {
  const d = Number.isFinite(dt) ? Math.max(0, dt) : 0, r = Number.isFinite(bps) && bps > 0 ? bps : 2, g = clamp01(go);
  const dph = d * r / GAIT.BEATS_PER_STRIDE * g;
  G.ph += dph; G.go = g;
  const dx = GAIT.STRIDE * dph; G.x += dx;
  return dx;
}
// a paw relative to its hip's x (body units), its lift, and whether it is on the ground; p the leg's own phase 0..1.
// On the ground it moves back as fast as the body goes forward (STRIDE a cycle), so in the world it stands still.
export function pawOf(p) {
  const q = ((p % 1) + 1) % 1, D = GAIT.DUTY, S = GAIT.STRIDE;
  if (q < D) return { x: S * (D / 2 - q), y: 0, down: true, s: 0 };
  const s = (q - D) / (1 - D), e = s * s * (3 - 2 * s);
  return { x: S * D * (e - 0.5), y: GAIT.LIFT * Math.sin(Math.PI * s), down: false, s };
}
// two-bone IK: the joint between hip h and paw f, lengths a and b, bent to the side `bend` (+1: behind, -x)
export function ik2(h, f, a, b, bend) {
  const dx = f[0] - h[0], dy = f[1] - h[1], d = clampN(Math.hypot(dx, dy), Math.abs(a - b) + 1e-4, a + b - 1e-4);
  const c = clampN((a * a + d * d - b * b) / (2 * a * d), -1, 1), al = Math.acos(c), base = Math.atan2(dy, dx);
  // the joint is turned from the hip-paw line towards -x when bend is +1 (the line points down: +al turns it to +x)
  const ang = base - bend * al;
  return [h[0] + a * Math.cos(ang), h[1] + a * Math.sin(ang)];
}
// the whole pose at the stride's phase: the four legs (hip, joint, paw), the shoulder blades' roll (the near blade up
// over its planted foreleg), the body's bob, the head's nod, the tail's swing
export function poseOf(ph, go = 1) {
  const legs = LEGS.map(L => {
    const p = pawOf(ph + L.off), g = clamp01(go);
    const paw = [L.hip[0] + 0.06 * (L.hip[0] > 0 ? 1 : -1) + p.x, p.y * g];   // x never scaled: a planted paw stays planted as the walk slows
    // a heavy cat's hips and shoulders drop over the leg that carries the weight
    const hip = [L.hip[0], L.hip[1] - (p.down ? 0.03 : 0) * g];
    return { name: L.name, near: L.near, hip, knee: ik2(hip, paw, L.a, L.b, L.bend), paw, down: p.down, pawA: pawAngle(p.s, L.bend < 0) * g };
  });
  const fl = pawOf(ph + LEGS[1].off), fr = pawOf(ph + LEGS[3].off);
  const roll = (fl.down ? 1 : 0) * Math.sin(Math.PI * clamp01((((ph + LEGS[1].off) % 1) + 1) % 1 / GAIT.DUTY));
  return { legs, roll: roll * go, rollFar: (fr.down ? 1 : 0) * go, bob: 0.02 * Math.sin(4 * Math.PI * ph) * go,
    nod: 0.04 * Math.sin(4 * Math.PI * ph + 1.2) * go, tail: 0.18 * Math.sin(2 * Math.PI * ph + 0.7) };
}

// ---- the sections, from the music's energy (no known section): a fast and a slow envelope of the level. The build is
// the fast one climbing over the slow one for bars on end; the drop is a jump of the fast one (with the low end) after a
// build, or a big jump on its own. Whatever the music does, the tiger crosses in full once every 32 bars at least.
export const SECTION = { FAST_S: 1.5, MED_S: 4, SLOW_S: 12, BUILD_ON: 1.12, BUILD_BARS: 2, DROP_JUMP: 1.4, DROP_SUDDEN: 1.3, SETTLE_BARS: 4,
  MAX_BARS: 32, COOL_BARS: 12, FIRST_BARS: 8 };
// landed: the scene came in by a clock jump (a seek, a slot switch, #88's forceDrop to the next 32nd bar), not from the
// start of its slot: a jump that lands on a grid line crosses there, with no FIRST_BARS wait
export const sectionCreate = ({ landed = false } = {}) => ({ fast: null, med: 0, slow: 0, build: 0, buildStart: null, lastDrop: -1e9, start: null, drops: 0, why: null, lastGrid: null, landed });
// one step: dt s, the bar (a float), the level and the bass (0..1). Returns true on the frame a drop starts. The
// envelopes start at the first level heard (a scene coming in mid-song is not a drop); a drop from the energy needs
// the fast envelope to jump over the medium one (sudden, not a ramp) and over the slow one, after a build or by a lot,
// and not in the first SETTLE_BARS after the scene came in
export function sectionStep(S, dt, bar, level, bass) {
  const d = Number.isFinite(dt) ? Math.max(0, dt) : 0, e = clamp01(Number.isFinite(level) ? level : 0) * (0.6 + 0.4 * clamp01(bass));
  if (S.fast === null) { S.fast = S.med = S.slow = e; S.start = bar; }
  S.fast += (e - S.fast) * (1 - Math.exp(-d / SECTION.FAST_S));
  S.med += (e - S.med) * (1 - Math.exp(-d / SECTION.MED_S));
  S.slow += (e - S.slow) * (1 - Math.exp(-d / SECTION.SLOW_S));
  const rising = S.fast > S.slow * SECTION.BUILD_ON + 0.01;
  if (rising) { if (S.buildStart === null) S.buildStart = bar; } else S.buildStart = null;
  const bb = S.buildStart !== null ? bar - S.buildStart : 0;
  S.build += ((bb >= SECTION.BUILD_BARS ? 1 : 0) - S.build) * (1 - Math.exp(-d / 2));
  const since = bar - S.lastDrop;
  const jump = S.fast > S.med * SECTION.DROP_SUDDEN + 0.03 && S.fast > S.slow * SECTION.DROP_JUMP + 0.02;
  // the 32-bar grid: every multiple of 32, whatever the music did before it (the brief: the tiger still crosses in full
  // every 32 bars), the first at least FIRST_BARS after the scene came in from its slot's start (so it opens on the
  // jungle), or at once when a clock jump landed the scene on the grid line
  const grid = Math.floor(bar / SECTION.MAX_BARS), onGrid = grid !== S.lastGrid && bar - grid * SECTION.MAX_BARS < 1;
  if (onGrid) S.lastGrid = grid;
  const settled = bar - S.start >= SECTION.FIRST_BARS || (S.landed && Math.abs(S.start - grid * SECTION.MAX_BARS) < 1);   // landed within a bar of it
  let why = null;
  if (since >= SECTION.COOL_BARS && bar - S.start >= SECTION.SETTLE_BARS && jump && (S.build > 0.5 || S.fast > S.slow * 1.8 + 0.05)) why = 'energy';
  else if (onGrid && settled) why = 'bars';
  if (why) { S.lastDrop = bar; S.drops++; S.why = why; S.build = 0; S.buildStart = null; return true; }
  return false;
}

// ---- the crossing on the drop: in from the left, in full; on its fourth bar it stops, turns its head to the room, and
// walks on. crossOf takes k, the beats since the crossing began; the scene starts every crossing on a clock beat, so
// the stop (STOP_BAR bars of the clock's beats in) falls on a clock beat too. Where the tiger is comes from the
// strides it has walked (its gait), not from k.
// HURRY: how many times faster a verse flank walks out when a crossing starts (its paws still planted)
export const CROSS = { X0: -7.5, STOP_BAR: 3, HOLD_BEATS: 4, TURN_BEATS: 1, EXIT: 6.2, SCALE: 1.35, HURRY: 4, GROUND: -2.25, VERSE_GROUND: -2.75 };
// the drop's walk: go and the head's turn (0 profile … 1 facing the room) at beat k of the crossing
export function crossOf(k, bpb = 4) {
  const B = Number.isFinite(bpb) && bpb >= 1 ? bpb : 4, s = CROSS.STOP_BAR * B, h = CROSS.HOLD_BEATS, t = CROSS.TURN_BEATS;
  if (!(k >= 0)) return { go: 1, turn: 0 };
  const go = k < s - 1 ? 1 : k < s ? 1 - smooth(s - 1, s, k) : k < s + h ? 0 : smooth(s + h, s + h + 1, k);
  const turn = smooth(s, s + t, k) * (1 - smooth(s + h - t, s + h, k));
  return { go, turn };
}

// ---- eyes in the gaps: on each bar's gust one or two pairs open, look, blink once, close. Open over at least a quarter
// of a beat (the brief), never a snap. More on the build, all of them on the button.
// MAX: the pairs a bar opens at most, and the pairs the button opens; SLOTS: the cards drawn. A pair lives at most
// 2 + 3 + 1 = 6 beats (its start within two beats, its hold, its open and close), so the bars' pairs fill at most
// 2 bars x 6 = 12 cards, and one press 6 more; a second press while those are open takes what is left, and new pairs
// wait for a free card rather than drop an open one (admitEyes)
export const EYES = { MAX: 6, SLOTS: 24, OPEN_BEATS: 0.5, HOLD_BEATS: [1.5, 3], BLINK_BEATS: 0.25, PER_BAR: [0, 1, 3] };
export const eyesPerBar = (k, build = 0) => Math.round(knob3(k, EYES.PER_BAR) + 2 * clamp01(build) * (Number.isFinite(k) ? clamp01(k * 2) : 1));
// how open a pair is at beat b, opened at b0 for hold beats: rises over OPEN_BEATS, one blink in the middle
export function eyeOpen(b, b0, hold) {
  const t = b - b0;
  if (!(t >= 0) || t > hold + 2 * EYES.OPEN_BEATS) return 0;
  const o = smooth(0, EYES.OPEN_BEATS, t) * (1 - smooth(hold + EYES.OPEN_BEATS, hold + 2 * EYES.OPEN_BEATS, t));
  const m = EYES.OPEN_BEATS + hold * 0.55, bl = Math.abs(t - m) / EYES.BLINK_BEATS;
  return o * (bl < 1 ? smooth(0, 1, bl) : 1);
}

// ---- beat strength (?beatGain, clock.beatGain): only into the beat terms, each with its own cap. 1: unchanged.
export const BEAT = { G_MAX: 3, KICK: 1, KICK_CAP: 1.8 };
export function beatTerms(g) {
  const gg = Number.isFinite(g) ? clampN(g, 0, BEAT.G_MAX) : 1;
  return { g: gg, kick: Math.min(BEAT.KICK_CAP, BEAT.KICK * gg) };
}
// no beat: the kicks come from the music's own low end (an onset on the energy envelope); 41's, copied
export const ENERGY = { ON: 0.35, GAP_S: 0.2 };
export const onsetCreate = () => ({ prev: 0, last: -1e9 });
export function energyOnset(O, kick, t) {
  const k = Number.isFinite(kick) ? kick : 0, on = k > ENERGY.ON && O.prev <= ENERGY.ON && t - O.last >= ENERGY.GAP_S;
  O.prev = k; if (on) O.last = t;
  return on;
}
// drips on the hats: a drop falls from a leaf's tip, stretching as it falls, gone (shrunk to nothing) by DUR s
export const DRIP = { MAX: 12, DUR: 0.7, G: 9, LAYERS: [1, 2, 3] };
export const RAIN = { AMT: [0.0, 0.5, 1.0] };
export const rainOf = (k, build = 0) => Math.min(1.3, knob3(k, RAIN.AMT) * (1 + 0.6 * clamp01(build)));
// the tiger knob: how often a flank passes in the verse (bars between passes): hidden … often seen
export const passGapBars = k => { const x = Number.isFinite(k) ? clamp01(k) : 0.5; return x < 0.02 ? Infinity : knob3(x, [24, 8, 2]); };
