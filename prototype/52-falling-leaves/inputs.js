// Where movement comes from. Each input is an adapter with the same two outputs, and the scene knows only those:
//   sink.stroke([{ k, x, y, r, jump, still }], seconds)   points as they are now (jump and still: what this source's noise needs); x, y 0..1 across the picture, 0, 0 top left
//   sink.click(x, y, seconds)                      one puff of air
// An adapter returns { on, set(on), poll(seconds) }. The monitor's mouse and the lidar's bridge become two more of these.
import { rnd, smooth, STROKE } from './falling-leaves-math.js';

// clicks and drags on a picture; several fingers are several strokes
export function mouseInput(el, sink, onTouch = () => {}) {
  const down = new Map(), at = e => { const b = el.getBoundingClientRect(); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; }, put = e => { const [x, y] = at(e); sink.stroke([{ k: 'mouse' + e.pointerId + '.' + down.get(e.pointerId).n, x, y, r: 1 }], performance.now() / 1000); };
  let n = 0;
  el.addEventListener('pointerdown', e => { const [x, y] = at(e); onTouch(); try { el.setPointerCapture(e.pointerId); } catch {} down.set(e.pointerId, { x, y, t: e.timeStamp, far: 0, n: n++ }); put(e); });
  el.addEventListener('pointermove', e => { const d = down.get(e.pointerId); if (!d) return; const [x, y] = at(e); d.far = Math.max(d.far, Math.hypot(x - d.x, y - d.y)); put(e); });
  const up = e => { const d = down.get(e.pointerId); down.delete(e.pointerId); if (d && e.type === 'pointerup' && d.far < .012 && e.timeStamp - d.t < 400) sink.click(d.x, d.y, performance.now() / 1000); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); return { on: true, set() {}, poll() {} };
}

// A stand-in for the lidar: people crossing the room, read 10 times a second with the sensor's noise (3 cm), dropouts,
// and now and then two bodies swapped. x across the picture; the height is the chest's, with a slow sway.
export function walkers(t, n = 1) {
  const s = Math.floor(t * 10), T = s / 10, out = [];
  for (let k = 0; k < n; k++) {
    const P = 9 + k * 3.7, u = (T + k * 4.1) / P, i = Math.floor(u), q = u - i; if (rnd(5, s, k) < .05) continue;
    const go = smooth(q / .62), dir = (i + k) % 2 ? 1 : -1; if (q > .66) continue;   // walks across, then is gone for a while
    out.push({ k: 'walker' + k, r: 2, jump: STROKE.JUMP, still: .7, x: .5 + dir * (go - .5) * 1.15 + (rnd(6, s, k) - .5) * .006, y: .60 + .07 * Math.sin(T * 5.2 + k) + (rnd(7, s, k) - .5) * .01 });
  }
  return { tick: s, points: out };
}

// the stand-in as an input; the real lidar's adapter has this shape, with the bridge's readings in place of walkers()
export function walkerInput(sink, people = 1) { let on = false, tick = -1; return { get on() { return on; }, set(v) { on = v; }, poll(t) { if (!on) return; const w = walkers(t, people); if (w.tick !== tick) { tick = w.tick; sink.stroke(w.points, t); } } }; }
