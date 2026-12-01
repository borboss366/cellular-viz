// The remaining control sequences of the flash-gate brief (docs/CELLULAR_VIZ_BRIEF_FLASH_GATE.md, "Controls", as
// amended by #420, and control 15 from #425): the thirteen that qa/flash-controls.mjs does not have. Same frame format and signature as its
// controlFrame (RGBA8 = L, u'/0.7, v'/0.7, R/(R+G+B)); rows 1 and 9 stay there and are only listed here. Deterministic
// (no Math.random, no Date) and grey (the existing white point). Nothing here changes a gate, a threshold or a list.
import { CONTROLS, controlFrame, runWorker } from './flash-controls.mjs';

// the white point of flash-controls.mjs:15, recomputed the same way (it is not exported there)
const U = Math.round(0.1978 / 0.7 * 255), V = Math.round(0.4683 / 0.7 * 255), RR = Math.round(255 / 3);
const LO = 0.02, HI = 0.9;   // onoff's levels

/** the worker's window in analysis pixels (flash-worker.mjs, init): ww = 10°, wh = 3/4 of it, a step of ww/4 */
export function windowOf(AW, fov) {
  const ww = Math.round(AW * 10 / fov), wh = Math.round(ww * 3 / 4), st = Math.max(1, Math.round(ww / 4));
  return { ww, wh, st };
}
const deg = (AW, fov, d) => Math.round(AW * d / fov);   // degrees to pixels, as the window is

// "at N a second" is onoff's meaning (flash-controls.mjs:23): N full on/off cycles a second. The 1e-9 keeps a
// half-period boundary (e.g. 15 a second at 60 fps, every 2nd frame) from landing on the wrong side through rounding.
const on = (hz, t) => Math.floor(2 * hz * t + 1e-9) % 2 === 0;

// the slow fluid of row 12: whole cycles across the frame (kx across AW, ky across AH), so each band sums to zero over
// the frame at any phase and the frame mean stays 0.40; the wavelengths do not divide each other, the speeds differ
const BANDS = [
  { kx: 3, ky: 1, a: 0.12, hz: 0.13 },
  { kx: 5, ky: -2, a: 0.10, hz: 0.21 },
  { kx: 7, ky: 3, a: 0.08, hz: 0.29 },
  { kx: 2, ky: 5, a: 0.06, hz: 0.37 },
];
// row 15: the same bands, every speed times FAST, so the median pixel makes 5 flashes a second (measured by the test:
// 5.0 at the median, about 3 at the 10th percentile and 5.5 at the 90th; irregular bands have no single rate)
const FAST = 24;

/** the brief's 15 controls: #, name, the expectation under the new rule (none for a disputed one), where it lives */
export const AREA_CONTROLS = [
  { n: 1, kind: 'onoff', name: 'whole frame on/off at 5 a second', expect: 'fail', where: 'flash-controls.mjs onoff' },
  { n: 2, kind: 'onoff4', name: 'whole frame on/off at 4 a second', expect: 'fail', hz: 4 },
  { n: 3, kind: 'onoff3', name: 'whole frame on/off at 3 a second', expect: 'pass', hz: 3 },
  { n: 4, kind: 'onoff15', name: 'whole frame on/off at 15 a second', expect: 'fail', hz: 15 },
  { n: 5, kind: 'block30', name: 'one block of 30 % of each window period at 5 a second', expect: 'fail', hz: 5, share: 0.3 },
  { n: 6, kind: 'block20', name: 'one block of 20 % of each window period at 5 a second', expect: 'pass', hz: 5, share: 0.2 },
  { n: 7, kind: 'disc30', name: 'disc of 30 % of a window at 5 a second, centred where four window positions meet', expect: 'fail', hz: 5, share: 0.3 },
  { n: 8, kind: 'checker', name: 'checkerboard swapping its squares at 5 a second, squares 2.5°', expect: 'fail', hz: 5 },
  { n: 9, kind: 'grating', name: 'full-contrast grating drifting, each pixel 5 a second', expect: 'disputed', where: 'flash-controls.mjs grating' },
  { n: 10, kind: 'gratingSlow', name: 'the same grating drifting slowly, 1.5 a second', expect: 'pass', hz: 1.5 },
  { n: 11, kind: 'speckle', name: 'speckle: dots of 0.5°, 30 % of the window, together at 5 a second', expect: 'disputed', hz: 5, share: 0.3 },
  { n: 12, kind: 'fluid', name: 'slow irregular bands with a steady mean', expect: 'pass' },
  { n: 13, kind: 'small8', name: 'whole frame, a change of 8 % at 5 a second', expect: 'pass', hz: 5 },
  { n: 14, kind: 'bright', name: 'whole frame at 5 a second, both states above 0.80', expect: 'pass', hz: 5 },
  { n: 15, kind: 'fluidFast', name: "fast irregular bands: 12's bands sped up to 5 a second per pixel, the mean steady", expect: 'disputed' },
].map(c => ({ where: `flash-controls-area.mjs ${c.kind}`, ...c }));
const BY_KIND = Object.fromEntries(AREA_CONTROLS.map(c => [c.kind, c]));

/** L in 0..1 of one pixel of an area control at time t (s); one function per frame size, built once */
function painter(kind, AW, AH, fov) {
  const c = BY_KIND[kind], { ww, wh } = windowOf(AW, fov);
  if (!c || c.where.startsWith('flash-controls.mjs')) throw new Error(`not an area control: ${kind}`);
  switch (kind) {
    case 'onoff4': case 'onoff3': case 'onoff15':
      return t => { const L = on(c.hz, t) ? HI : LO; return () => L; };
    case 'small8':   // bytes 102 / 122: a change of 20/255 = 0.078, under the 0.10
      return t => { const L = on(c.hz, t) ? 0.48 : 0.40; return () => L; };
    case 'bright':   // bytes 209 / 250: 0.820 / 0.980, the darker state above 0.80
      return t => { const L = on(c.hz, t) ? 0.98 : 0.82; return () => L; };
    case 'block30': case 'block20': {
      // one solid block per window period: the pattern repeats every ww in x and every wh in y, so any ww x wh window
      // holds exactly one period, and the same share, wherever it stands. The block sits in the middle of the period
      // cell [0, ww) x [0, wh); the worker's windows at x0 = 4k steps, y0 = 3m steps (ww = 4 st, wh = 3 st) line up
      // with the cells and hold it whole and in one piece; at the steps between, it is cut but the share is the same.
      const bw = Math.round(ww * Math.sqrt(c.share)), bh = Math.round(c.share * ww * wh / bw);
      const x0 = (ww - bw) >> 1, y0 = (wh - bh) >> 1;
      return t => { const L = on(c.hz, t) ? HI : LO; return (x, y) => { const u = x % ww - x0, v = y % wh - y0; return u >= 0 && u < bw && v >= 0 && v < bh ? L : LO; }; };
    }
    case 'disc30': {
      // centred at (ww, wh): the corner shared by the windows at (0,0), (ww,0), (0,wh), (ww,wh), all four on the
      // worker's quarter-window grid (ww = 4 st, wh = 3 st). In x a window is centred on it (x0 = ww/2 = 2 st); in y the
      // window centres lie at wh/2 + k st, so the nearest is st/2 away (y0 = st or 2 st), the farthest a step allows:
      // no window holds the disc whole, and the best one cuts a sliver off its top or bottom.
      const r = Math.sqrt(c.share * ww * wh / Math.PI), cx = ww, cy = wh;
      return t => { const L = on(c.hz, t) ? HI : LO; return (x, y) => ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 < r * r ? L : LO); };
    }
    case 'checker': {   // squares of 2.5° (ww/4): each pixel swaps between 0.02 and 0.90 at 5 a second
      const sq = deg(AW, fov, 2.5);
      return t => { const p = on(c.hz, t) ? 0 : 1; return (x, y) => ((Math.floor(x / sq) + Math.floor(y / sq) + p) % 2 ? HI : LO); };
    }
    case 'gratingSlow': {   // grating's own formula (flash-controls.mjs:24-26) at 1.5 a second
      const lambda = ww / 4;
      return t => (x) => 0.4 + 0.25 * Math.sin(2 * Math.PI * (x / lambda - c.hz * t));
    }
    case 'speckle': {
      // square dots of 0.5° (d px) on a fixed lattice: columns every 2d, and in each column three dots per 5d (2.5°)
      // of height, started at 0, 5d/3, 10d/3. Share 3 d² / (2d · 5d) = 0.30 exactly; the lattice repeats every 2d in
      // x and 5d in y, which divide the window (10° x 7.5°), so every window holds the same 30 %. Dots never touch,
      // not even at a corner: d px apart sideways, at least 1 px apart up and down.
      const d = deg(AW, fov, 0.5), px = 2 * d, py = 5 * d, starts = [0, 1, 2].map(k => Math.round(k * py / 3));
      return t => { const L = on(c.hz, t) ? HI : LO; return (x, y) => { if (x % px >= d) return LO; const v = y % py; return starts.some(s => v >= s && v < s + d) ? L : LO; }; };
    }
    case 'fluid': case 'fluidFast': {
      // sin(X + Y) = sin X cos Y + cos X sin Y, with X the band's x term and Y its y term minus the drift: the same
      // sum as sin(2π(kx x/AW + ky y/AH - hz t)), without four sines per pixel (the suite runs it at 640 x 360)
      const sx = BANDS.map(b => Float64Array.from({ length: AW }, (_, x) => Math.sin(2 * Math.PI * b.kx * x / AW)));
      const cx = BANDS.map(b => Float64Array.from({ length: AW }, (_, x) => Math.cos(2 * Math.PI * b.kx * x / AW)));
      const k = kind === 'fluidFast' ? FAST : 1;
      return t => {
        const sy = BANDS.map(b => Float64Array.from({ length: AH }, (_, y) => Math.sin(2 * Math.PI * (b.ky * y / AH - k * b.hz * t))));
        const cy = BANDS.map(b => Float64Array.from({ length: AH }, (_, y) => Math.cos(2 * Math.PI * (b.ky * y / AH - k * b.hz * t))));
        return (x, y) => { let L = 0.4; for (let j = 0; j < BANDS.length; j++) L += BANDS[j].a * (sx[j][x] * cy[j][y] + cx[j][x] * sy[j][y]); return L; };
      };
    }
  }
}

/** one frame of control `kind` (any of the 15) at t s, as the tap writes it; rows 1 and 9 come from flash-controls.mjs */
export function areaFrame(kind, t, AW, AH, fov) {
  if (CONTROLS[kind]) return controlFrame(kind, t, AW, AH, fov);
  const at = painter(kind, AW, AH, fov)(t), px = new Uint8Array(AW * AH * 4);
  for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) {
    const k = (y * AW + x) * 4;
    px[k] = Math.round(at(x, y) * 255); px[k + 1] = U; px[k + 2] = V; px[k + 3] = RR;
  }
  return px;
}

/** a control through the current worker at analysis size AW x AH (check-shared: 640 x 360), `secs` s at `fps` */
export function runArea(kind, { AW = 640, AH = 360, fov = 40, secs = 3, fps = 60, evidence = false } = {}) {
  return runWorker({ AW, AH, fov, n: Math.round(secs * fps), evidence, frame: i => ({ t: 1000 * i / fps, px: areaFrame(kind, i / fps, AW, AH, fov) }) });
}
