// experiments/host/camera-kit.js: the parts underneath a moving camera's path, which the 3D scenes kept rewriting and
// where their bugs were (docs/CELLULAR_VIZ_BRIEF_CAMERA_KIT.md, #622). Lifted out of 44 Skate Park Three's camera
// (#601: six rounds against the light rows, tests on every frame of 18 runs), with 43's camera clock and 42's turn and
// shake. The paths stay in their scenes; this is what is under them.
//
// Plain maths: no three.js import, so a ray-marched scene can use it (the one three.js part is in three-kit.js,
// applyCamera). No state of its own: a scene keeps its camera's state and passes it in. Which way is up is a parameter
// (Z_UP or Y_UP) of every part that uses the vertical. Each limit is exported as the default, with its reason; a scene
// may pass its own.
//
//   add3 sub3 mul3 dot3 cross3 norm3 lerp3 dist3   the vector helpers, one copy
//   cameraClock      a camera's own beats, running on at the tempo through a jump of the beat clock (43), pulled back onto
//                    the clock's when a scene asks (48)
//   turnByBeats      an angle advanced by this frame's beats, held on a jump (42, 43)
//   orbitEye         the eye from heading, elevation and distance round a target (42, 43, 46, 48)
//   panTilt          the look turned as a tripod head turns, at most an angle a frame (44)
//   carry, followUp  the up carried onto each new look with no twist, then turned toward its reference at most
//                    ROLL_MAX: it cannot flip (44)
//   holdPitch, holdOffset   a look, and an eye round its subject, held softly under PITCH_MAX (44)
//   holdEye          the eye's heading and elevation round its subject, capped, stepped on a fixed AZ_GRID (44)
//   capAim, keepInView   the aim within an angle of its subject; a point inside a share of the view (44)
//   follow, jumpLag  the lag exact for a straight-moving target, and split at a jump of the target (44)
//   shake            a shake that dies away, one hit one shake (42)
//
// A move of these out of a scene changes no bit when the arithmetic keeps its order: 44 on the kit is checked against
// its frozen record (qa/runner/test/frozen-skate44-camera.test.mjs).
//
// The camera clock's pull (#622 stage 2, the user's choice of 27 Dec, for 48): cameraClock alone keeps whatever a jump
// or an uneven start put between the camera's beats and the clock's for good (the host's clock stands still for its
// first frames, then steps, and 48's camera stayed about 3 beats behind, its look changed). With { pull } the camera's
// beats are drawn back onto the clock's, critically damped (PULL, 1 s), at most PULL_MAX (half the tempo) off it, and
// snap onto them exactly; with { tempo } (the host's beats a second) the first tempo is taken from the host once the
// clock moves. Both are off unless a scene asks: 43's copy of the clock, 44 and 51 are unchanged. With the pull, the
// rule that a jump moves nothing becomes: a jump moves nothing at once, it is spread over seconds.

// ---------------------------------------------------------------- vectors
export const clamp01 = x => Math.max(0, Math.min(1, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm3 = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
export const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const sstep = (a, b, x) => { const u = clamp01((x - a) / (b - a)); return u * u * (3 - 2 * u); };
const wrap = x => x - 2 * Math.PI * Math.round(x / (2 * Math.PI));
// v turned by angle a about the unit axis k (v perpendicular to k)
const spin = (v, k, a) => add3(mul3(v, Math.cos(a)), mul3(cross3(k, v), Math.sin(a)));
// a unit direction turned toward c by the share k of the angle between them (a slerp)
const turn = (a, c, k) => { const th = Math.acos(Math.max(-1, Math.min(1, dot3(a, c)))); if (th < 1e-4 || k <= 0) return a; const s = Math.sin(th); return s < 1e-4 ? (k < 0.5 ? a : c) : norm3(add3(mul3(a, Math.sin((1 - k) * th) / s), mul3(c, Math.sin(k * th) / s))); };

// ---------------------------------------------------------------- which way is up
// v: the vertical's index; h: the two horizontal ones, a heading of 0 along h[0] and turning toward h[1].
// Z_UP is 44's world (the torus round z): heading atan2(y, x). Y_UP is the cakes' (42, 43, 48): heading 0 looks from +z
// and turns toward +x, as their eyeOf does
export const Z_UP = Object.freeze({ v: 2, h: Object.freeze([0, 1]) });
export const Y_UP = Object.freeze({ v: 1, h: Object.freeze([2, 0]) });
// a vector from its two horizontal parts and its vertical one
const vecOf = (A, x, y, z) => { const o = [0, 0, 0]; o[A.h[0]] = x; o[A.h[1]] = y; o[A.v] = z; return o; };
export const upOf = A => vecOf(A, 0, 0, 1);

// ---------------------------------------------------------------- the limits, each a default a scene may replace
// TURN_MAX: the fastest the look turns (rad/s). A fast turn sweeps a bright thing across the frame: the box's rise gate
// (43, #574: after a hole the look swung back at 280 deg/s and a bright piece swept into a dark window)
export const TURN_MAX = 90 * Math.PI / 180;
// ROLL_MAX: the fastest the up turns about the look (rad/s), toward its reference. Nothing in it can jump: the up
// projected afresh off each look flipped 180 deg in one frame where the look passed through the reference (44, bar
// 54.73 after the box's forceDrops: the picture upside down, a rise of 0.31). At 90 deg/s the horizon test failed in a
// knot switch, where the reference itself turns fast (#601)
export const ROLL_MAX = 120 * Math.PI / 180;
// PITCH_MAX: the steepest the camera looks up or down. As the look pans, the level up turns about it at the pan's rate
// x tan(pitch): near straight down it swings without limit, and a capped up came out of the dive rolled (44, review 1
// of #601: upside down for 2 s). At 60 deg a full-speed pan asks 156 deg/s, over ROLL_MAX, so a fast steep pan can lag
// level briefly. Held softly, from PITCH_MAX - PITCH_SOFT up
export const PITCH_MAX = 60 * Math.PI / 180, PITCH_SOFT = 15 * Math.PI / 180;
// AZ_STEEP: the fastest the eye's heading round its subject turns where its elevation is held (rad/s), and TURN_MAX
// where it is level (below PITCH_MAX - PITCH_SOFT). Unheld, an eye passing under or over the subject swings its heading
// half round in a few frames, which the look took through straight up or down. Capped at every elevation, so the
// heading never outruns the look: a heading held back while steep caught up in a few frames when the view levelled, the
// look ran at TURN_MAX and the flame swept across the frame (44, bar 54.9, a window's rise of 0.37). AZ_GRID: the fixed
// grid it is stepped on (steps a second), so 60 and 120 Hz take the same steps (a clamp stepped per frame parted them by
// 6 deg)
export const AZ_STEEP = 60 * Math.PI / 180, AZ_GRID = 240;
// EL_MAX: the fastest the eye's elevation round its subject changes (rad/s), on the same grid. At a take-off the eye
// climbed from 15 to 49 deg over the rider in 0.3 s, the aim moved at 138 deg/s, past what the look can follow, and the
// badger's head left the frame (44, bar 7.0, 43 frames at the default camera)
export const EL_MAX = 60 * Math.PI / 180;
// a frame whose target moves more than JUMP_LOOK is halved JUMP_HALVINGS times to look for a jump inside it; one still
// JUMP_MIN after 14 halvings (a frame's motion is then 1/16384 of itself, under 0.001) is a jump (44, review 3 of #601:
// the glass took the eye's arm, a 3.8-unit jump inside one frame, and 60 and 120 Hz cut a frame apart)
export const JUMP_LOOK = 0.3, JUMP_MIN = 0.2, JUMP_HALVINGS = 14;
// the camera's clock (43, #602): a frame's beats are a jump when they go back, or on faster than CLOCK_JUMP_RATE beats a
// second (450 bpm) and CLOCK_JUMP_MIN beats; its tempo follows the clock's over TEMPO_EASE seconds. (44's JUMP_MIN, a
// distance, is another thing, hence the prefix)
export const CLOCK_JUMP_MIN = 0.12, CLOCK_JUMP_RATE = 7.5, TEMPO_EASE = 1.5;
// the pull back onto the clock's beats, off unless a scene asks (pull: its time constant in seconds, critically damped,
// so it starts from rest: a pull that began at full rate on the jump's frame stepped 48's eye 1.35 times its steady
// step). PULL: the one 48 takes (#622 stage 2): at 120 bpm a phase fix of half a beat is within a hundredth of a beat
// after 6 s (2 beats: 7 s), the camera at most 9 % off the tempo, and exactly on the beats after 11 s (2 beats: 12.5 s;
// the damped tail). PULL_MAX: the most the pull adds to or takes from the camera's speed, a share of the tempo: a jump
// of 16 beats comes back at up to 1.5 times the tempo, within a hundredth after 21 s and exact after 26 s, never a fast
// turn and never backward. PULL_SNAP: the gap in beats under which the camera's beats are the clock's, exactly (1e-4
// beat: 50 us of music at 120 bpm, a turn of 4e-6 rad in 48; at 1e-6 the tail took 5 s more)
export const PULL = 1, PULL_MAX = 0.5, PULL_SNAP = 1e-4;

// ---------------------------------------------------------------- the clock and the turn
// A camera's own beats (43, #602). A jump of the beat clock (a phase fix of the tracker, a seek, a forceDrop) is not
// play: the user saw 43's shape jump left or right on a track with dense percussion. The camera runs on these beats, at
// the tempo smoothed over seconds, so through a jump it runs on as if none had happened.
// prev: null on a first frame, else { b, cb, bps } (bps null until a frame of play); b the clock's beats, dt seconds.
// -> { jump, dB, dC, cb, bps, b, shift } (pass it back as prev next frame): dB the clock's beats this frame (dC on a jump: the camera never sees the jump),
// dC the camera's, shift what a scene adds to its marks kept in beats so what was half done stays half done.
// pull (seconds; 0, the default, is off): the camera's beats drawn back onto the clock's, the gap closing critically
// damped with time constant pull, by at most pullMax x the tempo a second, then snapped onto them under PULL_SNAP (pv,
// in the state, is the gap's rate from the pull), so on a clock
// that runs steady they end exactly on the beats (48: its path is the beat clock's, and its moves stay in step with its
// tiers; a jump is spread over seconds, not kept). Without it a jump or an uneven start (the host's clock stands still
// for its first frames) stays in the camera's beats for good. dC then includes the pull, and shift is 0 (the camera
// comes back: marks need not move). tempo (beats a second; null, the default, is off): see below
export function cameraClock(prev, b, dt, { jumpMin = CLOCK_JUMP_MIN, jumpRate = CLOCK_JUMP_RATE, ease = TEMPO_EASE, pull = 0, pullMax = PULL_MAX, tempo = null } = {}) {
  const prevB = prev ? prev.b : null;
  let bps = prev ? prev.bps : null, dB = prevB === null ? 0 : b - prevB;
  const jump = prevB !== null && (dB < 0 || dB > Math.max(jumpMin, dt * jumpRate));
  if (prevB !== null && !jump && dt > 0) {
    const r = dB / dt;
    // tempo (beats a second, the host's): the first tempo once the clock moves, not one guessed from its first frames
    // (the host's clock stands still for them, then steps: 0.3 beats a second at 120 bpm). While it has not moved the
    // tempo stays unknown, and a clock paused from the start keeps the camera still
    if (bps === null && tempo > 0) bps = dB > 0 ? tempo : null;
    else bps = bps === null ? r : bps + (r - bps) * (1 - Math.exp(-dt / ease));
  }
  const cb0 = prev ? prev.cb : null;
  const dC = cb0 === null ? 0 : jump ? dt * (bps ?? 2) : dt * (bps ?? dB / Math.max(dt, 1e-6));
  let cb = cb0 === null ? b : cb0 + dC, shift = jump ? dB - dC : 0;
  if (jump) dB = dC;
  if (!(pull > 0) || cb0 === null) return { jump, dB, dC, cb, bps, b, shift };
  // the gap g's exact step of g'' = -w^2 g - 2w g' over the frame (60 and 120 Hz agree), what it closes capped. On a
  // jump's own frame the gap is the one from before it: the jump is known only at the frame's end (a pull of the new gap
  // over the whole frame put the jump a frame early at 60 Hz and half a frame at 120, parting them by 2.6e-3 beats), and
  // a pull already under way goes on through a second jump (skipping that frame dropped it to the tempo for a frame)
  const v0 = (prev && prev.pv) || 0, g0 = jump ? prevB - cb0 : b - cb, w = 1 / pull, e = Math.exp(-w * dt), c = v0 + w * g0;
  const free = g0 - (g0 + c * dt) * e, cap = pullMax * Math.abs(bps ?? 0) * dt, close = Math.max(-cap, Math.min(cap, free));
  let pv = close === free ? (v0 - w * c * dt) * e : (dt > 0 ? -close / dt : 0);
  cb += close;
  // the gap and its rate both under the snap (the rate on the damped tail is about w x the gap, at any frame rate)
  if (!jump && Math.abs(b - cb) < PULL_SNAP && Math.abs(pv) < PULL_SNAP / pull) { cb = b; pv = 0; }
  return { jump, dB: jump ? cb - cb0 : dB, dC: cb - cb0, cb, bps, b, shift: 0, pv };
}
// An angle advanced by the beats that passed this frame, at perBeat radians a beat, and held on a jump (42, 43). Never
// read from the beat within a cycle: 48's camera cut back every 16 bars where its turn was (review 1 of #612)
export const turnByBeats = (a, dB, perBeat, jumped) => (!jumped && dB > 0 ? a + dB * perBeat : a);
// the eye at distance dist round target, at a heading and an elevation (radians; the axis's heading convention). The
// cakes' eyeOf with its target added: dist * cos(el) * cos(az) along h[0], ... * sin(az) along h[1], dist * sin(el) up
export function orbitEye(target, az, el, dist, A) {
  return add3(target, vecOf(A, dist * Math.cos(el) * Math.cos(az), dist * Math.cos(el) * Math.sin(az), dist * Math.sin(el)));
}

// ---------------------------------------------------------------- the look and the up
// an elevation held softly under max: unchanged to max - soft, then easing toward max
export function holdPitch(el, max = PITCH_MAX, soft = PITCH_SOFT) {
  const a = Math.abs(el), k = max - soft;
  return a <= k ? el : Math.sign(el) * (k + soft * Math.tanh((a - k) / soft));
}
// an offset d (an eye from its subject, or a look) with its elevation held (holdPitch): its length and heading kept
export function holdOffset(d, A, max = PITCH_MAX, soft = PITCH_SOFT) {
  const L = Math.hypot(...d); if (L < 1e-9) return d;
  const el = Math.asin(Math.max(-1, Math.min(1, d[A.v] / L))), e2 = holdPitch(el, max, soft);
  if (e2 === el) return d;
  const hl = Math.hypot(d[A.h[0]], d[A.h[1]]); if (hl < 1e-9) return d;
  const c = Math.cos(e2) * L / hl;
  return vecOf(A, d[A.h[0]] * c, d[A.h[1]] * c, Math.sin(e2) * L);
}
// a look turned toward f as a tripod head turns, in heading and pitch together (the pitch stays between the two), at
// most cap radians: a great circle between two looks far apart in heading passes near straight up or down even when
// both are level enough (44, #601: f under 55 deg, the drawn look at 76; review 2: the look swung through straight down)
export function panTilt(l, f, cap, A) {
  const th = Math.acos(Math.max(-1, Math.min(1, dot3(l, f)))); if (th <= cap) return f;
  const az0 = Math.atan2(l[A.h[1]], l[A.h[0]]), el0 = Math.asin(Math.max(-1, Math.min(1, l[A.v])));
  let dAz = Math.atan2(f[A.h[1]], f[A.h[0]]) - az0; dAz -= 2 * Math.PI * Math.round(dAz / (2 * Math.PI));
  const dEl = Math.asin(Math.max(-1, Math.min(1, f[A.v]))) - el0;
  const at = k => { const a = az0 + k * dAz, e = el0 + k * dEl; return vecOf(A, Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)); };
  let k = cap / th;
  for (let i = 0; i < 4; i++) { const a = Math.acos(Math.max(-1, Math.min(1, dot3(l, at(k))))); if (a <= cap * (1 + 1e-9)) break; k *= cap / a; }
  return at(k);
}
// u carried from look f0 onto look f1 by the smallest rotation taking f0 to f1 (no twist about the look)
export function carry(u, f0, f1) {
  const ax = cross3(f0, f1), s = Math.hypot(...ax), c = dot3(f0, f1);
  if (s < 1e-12) return u;
  const n = mul3(ax, 1 / s);
  return add3(add3(mul3(u, c), mul3(cross3(n, u), s)), mul3(n, dot3(n, u) * (1 - c)));
}
// The up for this frame's look: last frame's up (prevUp, on prevLook) carried onto it, then turned about it toward ref
// (the up the scene wants, any length, off the look or not) at most cap radians (ROLL_MAX x dt). Where ref lies along
// the look it has no direction and the up is only carried. On a first frame (prevUp null) it starts at ref, or at the
// axis's up off the look when ref has no direction either
export function followUp(prevUp, prevLook, look, ref, cap, A) {
  const refL = sub3(ref, mul3(look, dot3(ref, look))), rl = Math.hypot(...refL);
  let cu = prevUp ? carry(prevUp, prevLook, look) : (rl > 1e-6 ? mul3(refL, 1 / rl) : null);
  if (!cu) { const V = upOf(A); cu = norm3(sub3(V, mul3(look, dot3(V, look)))); }
  cu = norm3(sub3(cu, mul3(look, dot3(cu, look))));
  if (rl > 1e-6) { const r = mul3(refL, 1 / rl), th = Math.acos(Math.max(-1, Math.min(1, dot3(cu, r))));
    cu = th > cap ? norm3(spin(cu, look, (dot3(cross3(cu, r), look) >= 0 ? 1 : -1) * cap)) : r; }
  return cu;
}

// ---------------------------------------------------------------- the eye round its subject
// The eye's offset o from its subject with its elevation held (holdPitch) and its heading turning at most `steep` where
// held (`turnMax` where level), its elevation changing at most elMax: stepped on a fixed grid of `grid` steps a second,
// the raw heading and the hold's weight carried linearly across the frame, so 60 and 120 Hz take the same steps.
// prev: the state this returned last frame, or null (a first frame, a seek: the eye is placed at once).
// -> { o, state }: o the held offset, state to pass in next frame; null where o has no heading (no length, or straight
// up or down): the scene keeps its eye and its state
export function holdEye(prev, o, dt, A, { turnMax = TURN_MAX, steep = AZ_STEEP, elMax = EL_MAX, grid = AZ_GRID, max = PITCH_MAX, soft = PITCH_SOFT } = {}) {
  const L = Math.hypot(...o), hl = Math.hypot(o[A.h[0]], o[A.h[1]]);
  if (!(L > 1e-9 && hl > 1e-9)) return null;
  const el = Math.asin(Math.max(-1, Math.min(1, o[A.v] / L))), az = Math.atan2(o[A.h[1]], o[A.h[0]]), w = sstep(max - soft, max, Math.abs(el));
  let a = az, e2 = holdPitch(el, max, soft);
  if (prev && prev.az != null) {
    const n = Math.max(1, Math.round(dt * grid));
    const z0 = prev.az + wrap(prev.azRaw - prev.az), z1 = z0 + wrap(az - z0), w0 = prev.w;
    const y0 = prev.elRaw, y1 = e2, ce = elMax * (dt / n); let e = prev.el;
    a = prev.az;
    for (let i = 1; i <= n; i++) { const k = i / n, cap = lerp(turnMax, steep, lerp(w0, w, k)) * (dt / n), d = wrap(lerp(z0, z1, k) - a); a += Math.max(-cap, Math.min(cap, d));
      e += Math.max(-ce, Math.min(ce, lerp(y0, y1, k) - e)); }
    e2 = e;
  }
  const state = { az: a, azRaw: az, w, el: e2, elRaw: holdPitch(el, max, soft) };
  return { o: vecOf(A, Math.cos(a) * Math.cos(e2) * L, Math.sin(a) * Math.cos(e2) * L, Math.sin(e2) * L), state };
}

// ---------------------------------------------------------------- the aim
// an aim point from eye moved, at its distance, so that the direction to p lies within half (radians) of the aim
export function keepInView(eye, at, p, half) {
  const d = sub3(at, eye), L = Math.hypot(...d), dir = mul3(d, 1 / (L || 1)), dn = norm3(sub3(p, eye));
  const ang = Math.acos(Math.max(-1, Math.min(1, dot3(dir, dn))));
  if (!(ang > half) || ang > Math.PI - 1e-3 || L < 1e-6) return at;
  return add3(eye, mul3(turn(dir, dn, (ang - half) / ang), L));
}
// the aim drawn at most ang (radians) off its subject at pos as seen from the eye, turned toward it with its distance
// kept, eased in over the last third so the look gets no kick where it engages. A pure cap on a drawn copy, so no lag is
// kept that could let go at once (44, #601: a held pitch about a lagging aim carried the eye under the rider, and the
// rider left the frame)
export function capAim(eye, at, pos, ang) {
  const a = sub3(at, eye), r = sub3(pos, eye), La = Math.hypot(...a), Lr = Math.hypot(...r);
  if (La < 1e-9 || Lr < 1e-9) return at;
  const ua = mul3(a, 1 / La), ur = mul3(r, 1 / Lr), th = Math.acos(Math.max(-1, Math.min(1, dot3(ua, ur))));
  const soft = ang / 3, knee = ang - soft;
  if (th <= knee) return at;
  // an aim straight away from its subject has no way round to it: it is put on the subject, as turn does past halfway
  if (Math.sin(th) < 1e-4) return add3(eye, mul3(ur, La));
  const t2 = knee + soft * Math.tanh((th - knee) / soft);
  const k = Math.sin(th - t2) / Math.sin(th), j = Math.sin(t2) / Math.sin(th);   // slerp from the subject toward the aim
  return add3(eye, mul3(add3(mul3(ur, k), mul3(ua, j)), La));
}

// ---------------------------------------------------------------- the lag
// x lagged toward a target that moved in a straight line from y0 to y1 over h seconds, time constant tau: exact for
// that line (x' = (y - x)/tau solved over h). A plain lerp toward this frame's target lags a fast target by a frame's
// worth, and 60 and 120 Hz part (44, #601, in a trick)
export function follow(x, y0, y1, tau, h) {
  const e = Math.exp(-h / tau), g = h > 0 ? tau / h * (1 - e) : 1;
  return add3(add3(y1, mul3(sub3(x, y0), e)), mul3(sub3(y1, y0), -g));
}
// The lag across a jump of its target inside a frame (44, review 3 of #601: the glass taking the eye's arm or giving it
// back, 3.8 units inside a frame; each rate smeared it over its own frame and the cut fell a frame apart). Its moment is
// found by halving the frame on the pure target rawAt(beat); the lag runs to it, the target jumps, and the lag runs on.
// x: the lagged value; prev and cur: { b, y, r } at the last frame and this one: the beat, the target the lag follows,
// and the pure target it is judged on (y may be r moved by what a scene does to it, e.g. holdEye; the jump is carried
// across as r's). -> the lagged value, or null when the frame holds no jump (the scene lags as usual)
export function jumpLag(x, prev, cur, dt, tau, rawAt, { look = JUMP_LOOK, min = JUMP_MIN, halvings = JUMP_HALVINGS } = {}) {
  if (!(cur.b > prev.b && dist3(cur.r, prev.r) > look)) return null;
  let lo = prev.b, hi = cur.b, rLo = prev.r, rHi = cur.r;
  for (let i = 0; i < halvings; i++) { const m = (lo + hi) / 2, rm = rawAt(m); if (dist3(rm, rLo) > dist3(rHi, rm)) { hi = m; rHi = rm; } else { lo = m; rLo = rm; } }
  if (!(dist3(rHi, rLo) > min)) return null;
  const h0 = dt * ((lo + hi) / 2 - prev.b) / (cur.b - prev.b);
  const yA = add3(prev.y, sub3(rLo, prev.r)), yB = add3(cur.y, sub3(rHi, cur.r));
  return follow(follow(x, prev.y, yA, tau, h0), yB, cur.y, tau, dt - h0);
}

// ---------------------------------------------------------------- the shake
// A shake that dies away (42's on each beat the cake cracks itself): tau beats after its hit, amp times a decaying sine;
// 0 before the hit and after len beats. Pure in its inputs, so one hit gives one shake at any frame rate
export function shake(tau, amp, { decay = 10, freq = 60, len = 0.6 } = {}) {
  return tau >= 0 && tau < len ? amp * Math.exp(-tau * decay) * Math.sin(tau * freq) : 0;
}
