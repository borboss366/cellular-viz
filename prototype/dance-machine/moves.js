// The dancing machine's first moves. Used by the recording page and, later, by the game's teacher and scorer.
// L is the PICTURE's left: the player copies the figure like a mirror. Angles in degrees from straight down, positive
// outward, negative across the body. A pose: L, R arms [upper, fore]; l, r legs [thigh, shin]; x the hips' shift in leg lengths.
// A move is one pose a beat, arrived at ON the beat, and loops.
export const STAND = { L: [14, 8], R: [14, 8], l: [7, 4], r: [7, 4], x: 0 };
const P = o => ({ ...STAND, ...o });
export const MOVES = [
  { id: 'arms-up', name: 'Arms up, arms down', how: 'Both arms up on one beat, down on the next', beats: [P({ L: [165, 172], R: [165, 172] }), P({})] },
  { id: 'side-punch', name: 'Side punches', how: 'One arm straight out to the side, then the other', beats: [P({ L: [90, 90], R: [35, 150], x: -.12 }), P({ R: [90, 90], L: [35, 150], x: .12 })] },
  { id: 'step-touch', name: 'Step side to side', how: 'A big step to one side, feet together, and back', beats: [P({ x: -.45, l: [26, 20], r: [26, 20] }), P({ x: -.75 }), P({ x: -.3, l: [26, 20], r: [26, 20] }), P({ x: 0 })] },
  { id: 'disco', name: 'Disco point', how: 'One arm points up and out, then down across the body', beats: [P({ R: [145, 145], L: [40, -50], x: .1 }), P({ R: [-35, -45], L: [40, -50], x: -.1 })] },
  { id: 'knees', name: 'Knee lifts', how: 'Lift one knee high, then the other. Elbows out', beats: [P({ l: [75, -5], L: [60, 120], R: [60, 120] }), P({ r: [75, -5], L: [60, 120], R: [60, 120] })] },
  { id: 'wave', name: 'Arms wave overhead', how: 'Both arms up, sway them from side to side', beats: [P({ L: [125, 130], R: [205, 215], x: -.14 }), P({ L: [205, 215], R: [125, 130], x: .14 })] },
  { id: 'star', name: 'Star and close', how: 'Arms and legs wide open, then everything closed', beats: [P({ L: [120, 120], R: [120, 120], l: [30, 30], r: [30, 30] }), P({ l: [3, 3], r: [3, 3] })] },
  { id: 'robot', name: 'Robot arms', how: 'Elbows out. One hand up and one down, then swap', beats: [P({ L: [90, 180], R: [90, 0] }), P({ L: [90, 0], R: [90, 180] })] },
];
export const CLAP = { id: 'clap', name: 'Clap above your head', how: 'Clap on the big numbers, arms wide in between', beats: [P({ L: [172, 196], R: [172, 196] }), P({ L: [110, 110], R: [110, 110] })] };
const mix = (a, b, k) => a + (b - a) * k;
// the pose at a beat (a real number): hold, then travel so that it lands on the beat
export function poseAt(move, beat, size = 1) {
  const n = move.beats.length, i = Math.floor(beat), f = beat - i, a = move.beats[((i % n) + n) % n], b = move.beats[(((i + 1) % n) + n) % n];
  const u = Math.max(0, (f - .35) / .65), k = u * u * (3 - 2 * u), o = {};
  for (const j of ['L', 'R', 'l', 'r']) o[j] = a[j].map((v, q) => mix(STAND[j][q], mix(v, b[j][q], k), size));
  o.x = size * mix(a.x, b.x, k); return o;
}
// joints in metres, x right and y up from the floor's middle
export function joints(p) {
  const T = Math.PI / 180, go = (o, s, a, d) => [o[0] + s * d * Math.sin(a * T), o[1] - d * Math.cos(a * T)];
  const leg = (h, s, q) => { const k = go(h, s, q[0], .44); return [k, go(k, s, q[1], .44)]; };
  const hl = [-.1, 0], hr = [.1, 0], a = leg(hl, -1, p.l), b = leg(hr, 1, p.r), y = -Math.min(a[1][1], b[1][1]) + .06, x = p.x * .88;
  const up = q => [q[0] + x, q[1] + y], sl = [-.19, .5], sr = [.19, .5], el = go(sl, -1, p.L[0], .29), er = go(sr, 1, p.R[0], .29);
  const j = { hl, hr, kl: a[0], fl: a[1], kr: b[0], fr: b[1], sl, sr, el, er, wl: go(el, -1, p.L[1], .29), wr: go(er, 1, p.R[1], .29), head: [0, .76] };
  for (const k in j) j[k] = up(j[k]); return j;
}
