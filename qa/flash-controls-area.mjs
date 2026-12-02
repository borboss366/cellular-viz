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

// row 15, fast noise (#425, and the owner's review on #426): seeded value noise in three octaves, 1.5°, 0.75° and
// 0.4° across, none larger, so a 10° window holds dozens of the coarsest cells and its mean barely moves while every
// pixel is busy. The finest carries the most weight (1 : 0.6 : 0.3 from fine to coarse) and alone swings far past 0.10.
// Each octave drifts its own way at NOISE_SPEED °/s: the speed that puts the median pixel at 5 full cycles a second by
// the 10 % rule at 640 x 360 (the test measures it; the brief fixes the rate, not the speed), and under one finest
// cell a frame at 60 fps (11/60 = 0.18° < 0.4°). Each octave is periodic over the frame, centred and moves by
// wrapping, so the frame mean holds at 0.40; L = 0.40 + 0.16 x (sum, about -1.9..1.9) stays inside about 0.10..0.70,
// so the darker state is always under 0.80 and nothing clips.
const NOISE_SEED = 1, NOISE_SPEED = 11, NOISE_GAIN = 0.16;
const OCTAVES = [
  { deg: 1.5, a: 0.3, dir: 0.3 }, { deg: 0.75, a: 0.6, dir: 2.2 }, { deg: 0.4, a: 1, dir: 4.1 },
];
/** control 15's numbers, for the test */
export const NOISE = { seed: NOISE_SEED, speed: NOISE_SPEED, gain: NOISE_GAIN, octaves: OCTAVES };
const hash01 = (i, j, o) => {   // a fixed integer hash to 0..1: the seed, not Math.random
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(o + 1, 1274126177) ^ Math.imul(NOISE_SEED, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1103515245); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};
/** one octave as a frame-periodic AW x AH texture in -1..1: value noise on a lattice of whole cells across the frame */
function octave(o, AW, AH, fov) {
  const cell = AW * OCTAVES[o].deg / fov, nx = Math.max(1, Math.round(AW / cell)), ny = Math.max(1, Math.round(AH / cell));
  const sx = AW / nx, sy = AH / ny, tex = new Float32Array(AW * AH), f = u => u * u * (3 - 2 * u);
  for (let y = 0; y < AH; y++) for (let x = 0; x < AW; x++) {
    const gx = x / sx, gy = y / sy, i = Math.floor(gx), j = Math.floor(gy), u = f(gx - i), v = f(gy - j);
    const at = (a, b) => 2 * hash01((i + a) % nx, (j + b) % ny, o) - 1;
    tex[y * AW + x] = (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
  }
  const m = tex.reduce((s, z) => s + z, 0) / tex.length;   // centred, so the frame mean is 0.40, not where the seed lands
  for (let k = 0; k < tex.length; k++) tex[k] -= m;
  return tex;
}
const NOISE_CACHE = new Map();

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
  { n: 15, kind: 'noise', name: 'fast noise: octaves 1.5°, 0.75°, 0.4°, the median pixel 5 cycles a second, no window flashing as a whole', expect: 'disputed' },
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
    case 'noise': {
      // each octave's texture sampled at (x - vx t, y - vy t), wrapped, bilinear: a translation, so its mean holds
      const key = `${AW}x${AH}@${fov}`;
      if (!NOISE_CACHE.has(key)) NOISE_CACHE.set(key, OCTAVES.map((_, o) => octave(o, AW, AH, fov)));
      const tex = NOISE_CACHE.get(key), v = deg(AW, fov, 1) * NOISE_SPEED;
      return t => {
        const off = OCTAVES.map(oc => [((Math.cos(oc.dir) * v * t) % AW + AW) % AW, ((Math.sin(oc.dir) * v * t) % AH + AH) % AH]);
        return (x, y) => {
          let n = 0;
          for (let o = 0; o < OCTAVES.length; o++) {
            const gx = x - off[o][0] + AW, gy = y - off[o][1] + AH, i = Math.floor(gx), j = Math.floor(gy), u = gx - i, w = gy - j;
            const i0 = i % AW, i1 = (i + 1) % AW, j0 = (j % AH) * AW, j1 = ((j + 1) % AH) * AW, T = tex[o];
            n += OCTAVES[o].a * ((T[j0 + i0] * (1 - u) + T[j0 + i1] * u) * (1 - w) + (T[j1 + i0] * (1 - u) + T[j1 + i1] * u) * w);
          }
          return 0.4 + NOISE_GAIN * n;
        };
      };
    }
    case 'fluid': {
      // sin(X + Y) = sin X cos Y + cos X sin Y, with X the band's x term and Y its y term minus the drift: the same
      // sum as sin(2π(kx x/AW + ky y/AH - hz t)), without four sines per pixel (the suite runs it at 640 x 360)
      const sx = BANDS.map(b => Float64Array.from({ length: AW }, (_, x) => Math.sin(2 * Math.PI * b.kx * x / AW)));
      const cx = BANDS.map(b => Float64Array.from({ length: AW }, (_, x) => Math.cos(2 * Math.PI * b.kx * x / AW)));
      return t => {
        const sy = BANDS.map(b => Float64Array.from({ length: AH }, (_, y) => Math.sin(2 * Math.PI * (b.ky * y / AH - b.hz * t))));
        const cy = BANDS.map(b => Float64Array.from({ length: AH }, (_, y) => Math.cos(2 * Math.PI * (b.ky * y / AH - b.hz * t))));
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
