// The checks on a moving camera, every frame (docs/CELLULAR_VIZ_BRIEF_CAMERA_KIT.md, "The checks come along"; #622).
// Lifted out of 44 Skate Park Three's tests (#601), so a new scene with a moving camera gets them in a few lines.
// A frame is { look, up, eye, fov, t, jumped }: the look and the up as unit vectors (the up with any roll the scene
// means taken out, for the horizon), the eye, the vertical field of view in degrees, the frame's time (beats or
// seconds: only compared between runs and named in failures) and whether the clock jumped into it (a jump is not
// play: the rate checks skip it).
// Which way is up (camera-kit's Z_UP or Y_UP) is A, required by every check that uses the vertical: most of the
// three.js scenes are y up, and a default would judge them on the wrong axis without a word. A NaN anywhere breaks a rule.
// A rule's check returns the first frame that breaks it, { i, t, value } (value in radians for an angle), or null; the
// test asserts on that and names the frame. The limits are the caller's, slack included, so a scene's own stay as they
// were written.
import { sub3, mul3, dot3, cross3, norm3, carry, upOf } from '../../../experiments/host/camera-kit.js';

export const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot3(a, b))));
const first = (frames, test) => { for (let i = 0; i < frames.length; i++) { const v = test(frames[i], i); if (v !== null) return { i, t: frames[i].t, value: v }; } return null; };

// the look's pitch, how far it is from level (radians)
export const pitch = (look, A) => Math.asin(Math.min(1, Math.abs(look[A.v])));
// the horizon's tilt: the up against the level up seen along the look (the axis's up taken off the look). Pitch is not
// roll: looking straight up or down there is no horizon, and the level up is the axis's up projected off the look
export const tilt = (look, up, A) => { const V = upOf(A); return angle(up, norm3(sub3(V, mul3(look, look[A.v])))); };

// the look never steeper than max (radians, slack included): the first frame over it
export const steeperThan = (frames, max, A) => first(frames, f => { const p = pitch(f.look, A); return p <= max ? null : p; });
// the horizon level: the first frame tilted more than max, of the frames keep(f, i) picks (all by default)
export const tiltedPast = (frames, max, A, keep = () => true) => first(frames, (f, i) => { if (!keep(f, i)) return null; const t = tilt(f.look, f.up, A); return t <= max ? null : t; });
// the up turning about the look no faster than cap a frame: last frame's up carried onto this look with no twist (the
// part a pan asks of it), then the angle to this frame's up. A frame the clock jumped into is skipped
export const upFasterThan = (frames, cap) => first(frames, (f, i) => { if (!i || f.jumped) return null;
  const g = frames[i - 1], a = angle(norm3(carry(g.up, g.look, f.look)), f.up); return a <= cap ? null : a; });
// the look turning no faster than cap a frame; a frame the clock jumped into is skipped
export const lookFasterThan = (frames, cap) => first(frames, (f, i) => { if (!i || f.jumped) return null;
  const a = angle(frames[i - 1].look, f.look); return a <= cap ? null : a; });

// Two runs of the same ride at two frame rates, a and b (b at a whole multiple of a's rate: b's frame k i is at a's
// frame i). -> the worst angles apart of the looks and the ups, the time of the worst look, and the most the paired
// frames' times differ (0 when the runs are paired right)
export function apart(a, b) {
  const k = Math.round((b.length - 1) / Math.max(1, a.length - 1)); let look = 0, up = 0, at = a.length ? a[0].t : null, dt = 0;
  for (let i = 0; i < a.length; i++) { const x = a[i], y = b[k * i]; dt = Math.max(dt, Math.abs(x.t - y.t));
    const l = angle(x.look, y.look), u = angle(x.up, y.up); if (Number.isNaN(l) || l > look) { look = l; at = x.t; } if (Number.isNaN(u) || u > up) up = u; }   // a NaN is kept (nothing is > NaN): the rules fail on it
  return { look, up, at, dt };
}

// shake: the frames where the look's change changes by more than limit from one frame to the next (a jerk)
export function jerks(frames, limit = 0.01) {
  let n = 0;
  for (let i = 2; i < frames.length; i++) {
    const d1 = sub3(frames[i].look, frames[i - 1].look), d0 = sub3(frames[i - 1].look, frames[i - 2].look);
    if (!(Math.hypot(...sub3(d1, d0)) <= limit)) n++;   // a NaN is a jerk
  }
  return n;
}

// A point's place in the drawn view, cam = { eye, look, up, fov }: its largest share of the half view across or up,
// > 1 outside it, 9 behind the camera. w, h: the window's shape (the projector's 16:9)
export function viewPlace(cam, p, w = 16, h = 9) {
  const lk = norm3(cam.look), rt = norm3(cross3(lk, cam.up)), up = cross3(rt, lk), th = Math.tan(cam.fov * Math.PI / 360), tw = th * w / h;
  const d = sub3(p, cam.eye), z = dot3(d, lk); return z > 0 ? Math.max(Math.abs(dot3(d, rt) / z / tw), Math.abs(dot3(d, up) / z / th)) : 9;
}
// the frames where a named point is out of view: pointOf(f, i) gives the point (null: not judged in that frame)
export const outOfView = (frames, pointOf, w = 16, h = 9) => frames.filter((f, i) => { const p = pointOf(f, i); return p !== null && !(viewPlace(f, p, w, h) <= 1); }).length;   // a NaN is out of view
