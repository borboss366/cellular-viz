// The knob pick-up and the beat gain, as the three new-style scenes' maths modules have them (28-aurora-math.mjs,
// 29-neon-tunnel-math.mjs, 18-little-bang-2-math.mjs: the same code in each, G_MAX 3 in each). Taken over here so a
// hosted scene's page does not need its maths module for them; the scenes' own copies stay for their tests.
// the places a page reads: the host's table under ?map holds up to VIRTUAL (12); the controller's own list 8
import { VIRTUAL } from './map.js';
const clamp01 = x => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
const clampN = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const G_MAX = 3;
const clampG = g => clampN(g, 0, G_MAX);

// fixed (?beatGain, a number) wins, else clock.beatGain(n), else 1
export function beatGainOf(clock, n, fixed) {
  if (fixed !== null && fixed !== undefined && fixed !== '' && Number.isFinite(+fixed)) return clampG(+fixed);
  if (!clock || typeof clock.beatGain !== 'function') return 1;
  let g = null; try { g = clock.beatGain(n); } catch (e) { g = null; }
  return g === null || g === undefined || !Number.isFinite(+g) ? 1 : clampG(+g);
}

// A knob left by the last scene in the slot does nothing here until it moves by more than PICK_EPS. A list the scene
// host holds itself (host/values.js: held: true; relative knobs and faders, controls stage 3) has no stale knob to
// hide: its values count at once.
export const PICK_EPS = 0.02;
export const pickupCreate = () => ({ snap: null, live: {} });
export function pickup(p, n, knobs) {
  const k = Math.round(+n);
  if (!p || !(k >= 1 && k <= VIRTUAL) || !Array.isArray(knobs)) return null;
  const val = x => (x !== null && x !== undefined && Number.isFinite(+x) ? clamp01(+x) : null);
  if (knobs.held === true) return val(knobs[k - 1]);
  if (p.snap === null) {
    if (!knobs.some(x => val(x) !== null)) return null;
    p.snap = Array.from({ length: VIRTUAL }, (_, i) => val(knobs[i]));
  }
  const v = val(knobs[k - 1]);
  if (p.live[k]) return v;
  if (v === null) return null;
  const v0 = p.snap[k - 1];
  if (v0 === null || Math.abs(v - v0) > PICK_EPS) { p.live[k] = true; return v; }
  return null;
}
// knob n (1..VIRTUAL) from the clock's knob list through pick-up p, else the fallback (the page's slider / ?macro)
export function knobOr(clock, p, n, fallback) {
  const k = Math.round(+n);
  if (k >= 1 && k <= VIRTUAL && clock) {
    let all = null;
    try { all = Array.isArray(clock.knobs) ? clock.knobs : null; } catch (e) { all = null; }
    const v = all ? pickup(p, k, all) : null;
    if (v !== null && v !== undefined) return v;
  }
  return clamp01(fallback);
}
