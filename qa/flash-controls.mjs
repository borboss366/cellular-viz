// Control sequences for the flash gate (report-only evidence): synthetic frames run through the very same worker code
// check-shared.mjs runs in the browser (qa/flash-worker.mjs, here in a node vm), so a reader can see what the rows do
// with a known input. Nothing here changes a gate, a threshold or a list.
//   onoff:   the whole frame on/off at 5 Hz (L 0.02 / 0.90): it must fail, and the mean of the window flashes too
//   grating: a sine grating drifting at 5 Hz with a constant mean (L 0.40 +- 0.25, 4 periods per window): every pixel
//            flashes, the mean does not; it shows what the per-pixel count does when nothing flashes as a whole
import vm from 'node:vm';
import { WORKER } from './flash-worker.mjs';

export const CONTROLS = {
  onoff: { name: '5 Hz on/off, whole frame (L 0.02 / 0.90)', hz: 5, expect: 'fails; the window mean flashes' },
  grating: { name: 'sine grating drifting at 5 Hz, constant mean (L 0.40 +- 0.25, 4 periods per 10° window)', hz: 5, expect: 'per-pixel count fails; the window mean is flat' },
};
// D65 white in the worker's u'/0.7, v'/0.7 bytes, and R/(R+G+B) = 1/3: no red flash in either control
const U = Math.round(0.1978 / 0.7 * 255), V = Math.round(0.4683 / 0.7 * 255), RR = Math.round(255 / 3);

/** one frame of a control as the tap writes it: RGBA8 = (L, u'/0.7, v'/0.7, R/(R+G+B)) per pixel */
export function controlFrame(kind, t, AW, AH, fov) {
  const px = new Uint8Array(AW * AH * 4), c = CONTROLS[kind];
  const ww = Math.round(AW * 10 / fov), lambda = ww / 4;   // 4 grating periods per window
  for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) {
    let L;
    if (kind === 'onoff') L = Math.floor(2 * c.hz * t) % 2 === 0 ? 0.9 : 0.02;
    else L = 0.4 + 0.25 * Math.sin(2 * Math.PI * (x / lambda - c.hz * t));
    const k = (y * AW + x) * 4;
    px[k] = Math.round(L * 255); px[k + 1] = U; px[k + 2] = V; px[k + 3] = RR;
  }
  return px;
}

/** run frames through the worker: frames(i) -> { t (ms), px }; -> { R, evidence } */
export function runWorker({ AW, AH, fov, n, frame, evidence = true }) {
  const out = [], ctx = vm.createContext({ postMessage: m => out.push(m) });
  vm.runInContext(WORKER, ctx);
  ctx.onmessage({ data: { init: { AW, AH, fov, evidence } } });
  for (let i = 0; i < n; i++) ctx.onmessage({ data: frame(i) });
  ctx.onmessage({ data: { done: true } });
  const R = out.find(m => m && !m.ack && m.evidence === undefined && m.frames !== undefined);
  ctx.onmessage({ data: { evidence: true } });
  const ev = out.find(m => m && m.evidence !== undefined);
  return { R, evidence: ev ? ev.evidence : null };
}

/** a control at analysis size AW x AH (check-shared: 640 x 360), `secs` s at `fps` */
export function runControl(kind, { AW = 640, AH = 360, fov = 40, secs = 3, fps = 60 } = {}) {
  return runWorker({ AW, AH, fov, n: Math.round(secs * fps), frame: i => ({ t: 1000 * i / fps, px: controlFrame(kind, i / fps, AW, AH, fov) }) });
}
