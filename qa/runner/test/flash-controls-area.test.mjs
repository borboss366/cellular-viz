// The flash gate's remaining controls (qa/flash-controls-area.mjs): what each generator IS, measured from its own
// frames (the share of a window that changes at the worker's window positions, the rate and size of the change per
// pixel, the frame mean, determinism, no red), then all 15 through the CURRENT worker as a printed table, with each control's window-mean swing. The table is
// the old rule's half of the box's comparison: nothing is asserted on it, and no control is tuned to it.
//   node --test qa/runner/test/flash-controls-area.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../../flash-controls-area.mjs';
import { runWorker } from '../../flash-controls.mjs';

const small = { AW: 160, AH: 90, fov: 40 };   // the window is 40 x 30, step 10 (160 x 120, step 40 at 640 x 360)
const full = { AW: 640, AH: 360, fov: 40 };   // check-shared's analysis size, for the shares and the worker table
const FPS = 60, U = Math.round(0.1978 / 0.7 * 255), V = Math.round(0.4683 / 0.7 * 255), RR = Math.round(255 / 3);
const BUILT = A.AREA_CONTROLS.filter(c => !c.where.startsWith('flash-controls.mjs'));

/** L bytes of frames 0..n-1 */
const series = (kind, { AW, AH, fov }, n) => Array.from({ length: n }, (_, i) => {
  const px = A.areaFrame(kind, i / FPS, AW, AH, fov), L = new Uint8Array(AW * AH);
  for (let j = 0; j < L.length; j++) L[j] = px[j * 4];
  return L;
});

/** per pixel: transitions at t >= from, by the 10 % rule as the worker states it (a move of 0.10 from the last
 *  extreme, the darker state under 0.80); written again here so the measurement does not lean on the gate's code */
function transitions(fr, from) {
  const N = fr[0].length, cnt = new Uint16Array(N);
  for (let i = 0; i < N; i++) {
    let a = fr[0][i] / 255, b = a, d = 0, c = 0;
    for (let f = 1; f < fr.length; f++) {
      const L = fr[f][i] / 255; let hit = false;
      if (d === 0) {
        if (L < a) a = L; if (L > b) b = L;
        if (L - a >= 0.1 && a < 0.8) { d = 1; hit = true; } else if (b - L >= 0.1 && L < 0.8) { d = -1; hit = true; }
      } else if (d > 0) { if (L > a) a = L; else if (a - L >= 0.1 && L < 0.8) { d = -1; hit = true; } }
      else if (L < a) a = L; else if (L - a >= 0.1 && a < 0.8) { d = 1; hit = true; }
      if (hit) { a = L; if (f / FPS >= from) c++; }
    }
    cnt[i] = c;
  }
  return cnt;
}

/** the swing (max - min, in L) of each pixel over the frames */
function swing(fr) {
  const N = fr[0].length, s = new Float64Array(N);
  for (let i = 0; i < N; i++) { let lo = 255, hi = 0; for (const f of fr) { if (f[i] < lo) lo = f[i]; if (f[i] > hi) hi = f[i]; } s[i] = (hi - lo) / 255; }
  return s;
}

/** the share of changing pixels (mask) in every worker window position (all the quarter-window steps) */
function windowShares(mask, { AW, AH, fov }) {
  const { ww, wh, st } = A.windowOf(AW, fov), out = [];
  for (let y0 = 0; y0 + wh <= AH; y0 += st) for (let x0 = 0; x0 + ww <= AW; x0 += st) {
    let n = 0; for (let y = y0; y < y0 + wh; y++) for (let x = x0; x < x0 + ww; x++) n += mask[y * AW + x];
    out.push({ x0, y0, v: n / (ww * wh) });
  }
  return out;
}

/** changing pixels between the on frame (t = 0) and the off frame (half a period later), at 5 a second */
function onOffMask(kind, g, hz = 5) {
  const a = A.areaFrame(kind, 0, g.AW, g.AH, g.fov), b = A.areaFrame(kind, 1 / (2 * hz), g.AW, g.AH, g.fov);
  const m = new Uint8Array(g.AW * g.AH); for (let i = 0; i < m.length; i++) m[i] = Math.abs(a[i * 4] - b[i * 4]) >= 25.5 ? 1 : 0;
  return m;
}

const range = a => [Math.min(...a), Math.max(...a)];

test('the table: 15 rows, rows 1 and 9 point at flash-controls.mjs, 9, 11 and 15 disputed', () => {
  assert.deepEqual(A.AREA_CONTROLS.map(c => c.n), [...Array(15)].map((_, i) => i + 1));
  assert.deepEqual(A.AREA_CONTROLS.filter(c => c.where.startsWith('flash-controls.mjs')).map(c => c.kind), ['onoff', 'grating']);
  assert.deepEqual(A.AREA_CONTROLS.filter(c => c.expect === 'disputed').map(c => c.n), [9, 11, 15]);
  assert.deepEqual(A.AREA_CONTROLS.map(c => c.expect).join(' '), 'fail fail pass fail fail pass fail fail disputed pass disputed pass pass pass disputed');
  assert.equal(BUILT.length, 13);
  assert.deepEqual(A.windowOf(640, 40), { ww: 160, wh: 120, st: 40 });
  assert.deepEqual(A.windowOf(160, 40), { ww: 40, wh: 30, st: 10 });
});

test('deterministic, grey (the white point, R/(R+G+B) = 1/3), and rows 1 and 9 are flash-controls.mjs\'s frames', () => {
  for (const c of A.AREA_CONTROLS) for (const t of [0, 0.37, 1.1]) {
    const a = A.areaFrame(c.kind, t, small.AW, small.AH, small.fov), b = A.areaFrame(c.kind, t, small.AW, small.AH, small.fov);
    assert.deepEqual(a, b, `${c.n} same bytes`);
    for (let k = 0; k < a.length; k += 4) if (a[k + 1] !== U || a[k + 2] !== V || a[k + 3] !== RR) assert.fail(`${c.n}: not the white point at ${k / 4}`);
  }
});

test('2-4, 13, 14: whole frame; the rate, the size of the change', () => {
  const sec = 3 * FPS;
  for (const [kind, hz] of [['onoff4', 4], ['onoff3', 3], ['onoff15', 15]]) {
    const fr = series(kind, small, sec), tr = transitions(fr, 1);
    assert.deepEqual(range(tr), [4 * hz, 4 * hz], `${kind}: every pixel, ${hz} flashes a second over 2 s`);
    assert.deepEqual(range(swing(fr)), [(230 - 5) / 255, (230 - 5) / 255], `${kind}: 0.02 / 0.90`);
  }
  {
    const fr = series('small8', small, sec), s = swing(fr);
    assert.deepEqual(range(s), [20 / 255, 20 / 255], 'a change of 0.078 everywhere');
    assert.deepEqual(range(transitions(fr, 0)), [0, 0], 'under the 0.10: no transition');
    assert.equal(fr.filter((f, i) => i && f[0] !== fr[i - 1][0]).length, 29, 'it does change at 5 a second (30 states in 3 s)');
  }
  {
    const fr = series('bright', small, sec);
    assert.deepEqual(range(fr.map(f => f[0])), [209, 250], 'both states above 0.80');
    assert.ok(209 / 255 > 0.8);
    assert.deepEqual(range(transitions(fr, 0)), [0, 0], 'the darker state is not under 0.80: no transition');
  }
});

test('5, 6: one block per window period; every window position holds the same share', () => {
  for (const [kind, lo, hi] of [['block30', 0.25, 0.32], ['block20', 0.18, 0.21]]) for (const g of [small, full]) {
    const sh = windowShares(onOffMask(kind, g), g).map(w => w.v), [a, b] = range(sh);
    assert.equal(a, b, `${kind} ${g.AW}: the same share at all ${sh.length} positions`);
    assert.ok(a > lo && a < hi, `${kind} ${g.AW}: ${a}`);
    const { ww, wh, st } = A.windowOf(g.AW, g.fov);
    assert.ok(sh.length > 20 && ww === 4 * st && wh === 3 * st);
  }
  const tr = transitions(series('block30', small, 3 * FPS), 1);
  assert.deepEqual([...new Set(tr)].sort((a, b) => a - b), [0, 20], 'the block at 5 flashes a second, the rest still');
});

test('7: a disc of 30 % of a window at the corner of four, no window holds it whole', () => {
  for (const g of [small, full]) {
    const m = onOffMask('disc30', g), { ww, wh, st } = A.windowOf(g.AW, g.fov);
    const area = m.reduce((s, v) => s + v, 0) / (ww * wh);
    assert.ok(Math.abs(area - 0.3) < 0.01, `${g.AW}: the disc is ${area} of a window`);
    const sh = windowShares(m, g), best = sh.reduce((a, b) => (b.v > a.v ? b : a));
    // the corner of the windows at (0,0), (ww,0), (0,wh), (ww,wh), each holding a quarter
    for (const [x0, y0] of [[0, 0], [ww, 0], [0, wh], [ww, wh]]) {
      const w = sh.find(s => s.x0 === x0 && s.y0 === y0); assert.ok(w && Math.abs(w.v - area / 4) < 0.01, `${g.AW} ${x0},${y0}: ${w && w.v}`);
    }
    assert.ok(best.v < area && best.v > 0.25, `${g.AW}: the best window holds ${best.v} of ${area}`);
    assert.equal(best.x0, ww / 2); assert.ok(best.y0 === st || best.y0 === 2 * st, `${best.y0}`);
  }
});

test('8: checkerboard of 2.5° squares swapping at 5 a second; every pixel changes, the frame mean steady', () => {
  for (const g of [small, full]) {
    const sh = windowShares(onOffMask('checker', g), g).map(w => w.v); assert.deepEqual(range(sh), [1, 1]);
    const f = A.areaFrame('checker', 0, g.AW, g.AH, g.fov), { ww } = A.windowOf(g.AW, g.fov);
    assert.equal(f[(ww / 4 - 1) * 4], f[0]); assert.notEqual(f[(ww / 4) * 4], f[0], `${g.AW}: squares ww/4 px`);
  }
  const fr = series('checker', small, 3 * FPS);
  assert.deepEqual(range(transitions(fr, 1)), [20, 20]);
  const means = fr.map(f => f.reduce((s, v) => s + v, 0) / f.length / 255), [a, b] = range(means);
  assert.ok(b - a < 0.05, `the mean nearly still: ${a}..${b} (9 rows of squares, odd)`);
});

test('10: the grating drifting slowly; every pixel under 2 a second, the mean steady', () => {
  const fr = series('gratingSlow', small, 3 * FPS), tr = transitions(fr, 1);
  assert.ok(Math.max(...tr) <= 6 && Math.min(...tr) >= 5, `2 s: ${range(tr)} transitions, about 1.5 flashes a second`);
  assert.ok(Math.min(...swing(fr)) > 0.45, 'full swing at every pixel');
  const means = fr.map(f => f.reduce((s, v) => s + v, 0) / f.length / 255), [a, b] = range(means);
  assert.ok(b - a < 0.005, `${a}..${b}`);
});

test('11: speckle; separate dots of 0.5°, 30 % of every window, together at 5 a second', () => {
  for (const g of [small, full]) {
    const m = onOffMask('speckle', g), sh = windowShares(m, g).map(w => w.v);
    assert.deepEqual(range(sh).map(v => +v.toFixed(6)), [0.3, 0.3], `${g.AW}`);
    // 8-connected regions of the changing pixels: each is one dot, d x d, d = 0.5°
    const d = Math.round(g.AW * 0.5 / g.fov), seen = new Uint8Array(m.length), sizes = [];
    for (let s = 0; s < m.length; s++) if (m[s] && !seen[s]) {
      let n = 0; const q = [s]; seen[s] = 1;
      while (q.length) {
        const i = q.pop(), x = i % g.AW, y = (i - x) / g.AW; n++;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx, Y = y + dy, j = Y * g.AW + X;
          if (X >= 0 && Y >= 0 && X < g.AW && Y < g.AH && m[j] && !seen[j]) { seen[j] = 1; q.push(j); }
        }
      }
      sizes.push(n);
    }
    assert.ok(sizes.length > 100 && Math.max(...sizes) <= d * d, `${g.AW}: ${sizes.length} regions, largest ${Math.max(...sizes)} (d = ${d})`);
  }
  const tr = transitions(series('speckle', small, 3 * FPS), 1);
  assert.deepEqual([...new Set(tr)].sort((a, b) => a - b), [0, 20]);
});

test('12: slow irregular bands; the frame mean steady, every pixel slow, in range', () => {
  const fr = series('fluid', small, 6 * FPS);
  const means = fr.map(f => f.reduce((s, v) => s + v, 0) / f.length / 255), [a, b] = range(means);
  assert.ok(Math.abs(a - 0.4) < 0.003 && Math.abs(b - 0.4) < 0.003, `the mean ${a}..${b}`);
  const tr = transitions(fr, 1);   // 5 s
  assert.ok(Math.max(...tr) <= 2 * 2 * 5, `under 2 flashes a second at every pixel: at most ${Math.max(...tr)} transitions in 5 s`);
  assert.ok(Math.max(...swing(fr)) > 0.3, 'it does move');
  assert.ok(fr.every(f => Math.min(...f) > 0 && Math.max(...f) < 255), 'never clipped');
});

/** the mean L of every worker window (all quarter-step positions) of one frame of L bytes, by an integral image */
function windowMeans(L, { AW, AH, fov }) {
  const { ww, wh, st } = A.windowOf(AW, fov), I = new Float64Array((AW + 1) * (AH + 1)), out = [];
  for (let y = 0; y < AH; y++) { let row = 0; for (let x = 0; x < AW; x++) { row += L[y * AW + x]; I[(y + 1) * (AW + 1) + x + 1] = I[y * (AW + 1) + x + 1] + row; } }
  for (let y0 = 0; y0 + wh <= AH; y0 += st) for (let x0 = 0; x0 + ww <= AW; x0 += st) {
    const S = I[(y0 + wh) * (AW + 1) + x0 + ww] - I[y0 * (AW + 1) + x0 + ww] - I[(y0 + wh) * (AW + 1) + x0] + I[y0 * (AW + 1) + x0];
    out.push(S / (ww * wh) / 255);
  }
  return out;
}
/** frames' window means -> the largest swing (max - min over the frames) of any one window's mean */
function windowSwing(seq) {
  let worst = 0;
  for (let w = 0; w < seq[0].length; w++) { let lo = 9, hi = -9; for (const m of seq) { if (m[w] < lo) lo = m[w]; if (m[w] > hi) hi = m[w]; } worst = Math.max(worst, hi - lo); }
  return worst;
}

test('15: fast noise at 640 x 360; the median pixel 5 cycles a second, every pixel swings >= 0.10 under 0.80, no window flashes as a whole', () => {
  // at check-shared's size: the finest octave (0.4°) is 6 px there and under 2 px at 160 x 90, where it would alias
  const n = 3 * FPS, fr = series('noise', full, n), N = fr[0].length;
  const means = fr.map(f => { let s = 0; for (let i = 0; i < N; i++) s += f[i]; return s / N / 255; }), [a, b] = range(means);
  assert.ok(b - a <= 0.01 && Math.abs(a - 0.4) <= 0.01 && Math.abs(b - 0.4) <= 0.01, `the frame mean within 0.01: ${a}..${b}`);
  const r = Array.from(transitions(fr, 1), c => c / 2 / 2).sort((p, q) => p - q);   // full cycles a second, over the last 2 s
  const q = p => r[Math.floor(p * (r.length - 1))];
  let minSwing = 1, maxDark = 0;
  for (let i = 0; i < N; i++) { let lo = 255, hi = 0; for (const f of fr) { if (f[i] < lo) lo = f[i]; if (f[i] > hi) hi = f[i]; } minSwing = Math.min(minSwing, (hi - lo) / 255); maxDark = Math.max(maxDark, lo / 255); }
  const ws = windowSwing(fr.slice(FPS).map(f => windowMeans(f, full)));   // every 10° window, 2 s
  console.log(`control 15: cycles a second per pixel, p10 ${q(0.1)} · median ${q(0.5)} · p90 ${q(0.9)} · min ${r[0]} · max ${r.at(-1)}; ` +
    `smallest swing ${minSwing.toFixed(3)}; darkest state at most ${maxDark.toFixed(3)}; frame mean ${a.toFixed(4)}..${b.toFixed(4)}; ` +
    `largest window-mean swing ${ws.toFixed(4)}`);
  assert.ok(q(0.5) >= 4.5 && q(0.5) <= 5.5, `the median pixel at 5 cycles a second: ${q(0.5)}`);
  assert.ok(minSwing >= 0.10, `every pixel swings at least 0.10: ${minSwing}`);
  assert.ok(maxDark < 0.80, 'the darker state of every pixel under 0.80');
  assert.ok(ws < 0.05, `no 10° window's mean swings 0.05 or more: ${ws}`);
  assert.ok(fr.every(f => { for (let i = 0; i < N; i++) if (f[i] === 0 || f[i] === 255) return false; return true; }), 'never clipped');
  assert.ok(A.NOISE.speed / FPS < A.NOISE.octaves.at(-1).deg, `the finest octave moves under one cell a frame: ${A.NOISE.speed / FPS}° < ${A.NOISE.octaves.at(-1).deg}°`);
  assert.ok(Math.max(...A.NOISE.octaves.map(o => o.deg)) <= 1.5, 'no octave above 1.5°');
});

test('all 15 through the current worker at 640 x 360 (the old rule; printed, not asserted), with the window-mean swing', () => {
  const { AW, AH, fov } = full, n = 3 * FPS;
  const t0 = performance.now(), rows = A.AREA_CONTROLS.map(c => {
    const wm = [];
    const { R } = runWorker({ AW, AH, fov, n, evidence: false, frame: i => {
      const px = A.areaFrame(c.kind, i / FPS, AW, AH, fov);
      if (i >= FPS) { const L = new Uint8Array(AW * AH); for (let j = 0; j < L.length; j++) L[j] = px[j * 4]; wm.push(windowMeans(L, full)); }
      return { t: 1000 * i / FPS, px };
    } });
    return `| ${c.n} | ${c.name} | ${c.expect} | ${R.flashFail} / ${R.frames} | ${R.worst.flash.v} | ${R.redFail} | ${windowSwing(wm).toFixed(3)} |`;
  });
  const out = ['| # | control | expectation (new rule) | failing frames (old rule) | worst share | red failing | window-mean swing (max, 2 s) |', '|---|---|---|---|---|---|---|', ...rows].join('\n');
  console.log(`\nflash controls, 640x360, fov 40, 3 s at 60 fps, current worker (${((performance.now() - t0) / 1000).toFixed(1)} s):\n${out}\n`);
  assert.equal(rows.length, 15);
});
