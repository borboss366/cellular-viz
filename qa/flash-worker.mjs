// The flash worker (#88): the per-pixel transition state machines, the flash rings, the 10° windows and the comfort
// rules that qa/check-shared.mjs runs in a Web Worker on every analysed frame. Moved here unchanged (1 Dec) so the
// control sequences (qa/flash-controls.mjs) run through the very same code in node. The evidence part (init.evidence)
// only keeps frames around the worst moment for qa/flash-evidence.mjs; it reads nothing back into the gate.
export const WORKER = `
let AW, AH, N, ww, wh, st, nx, ny, A, B, D, tc, ring, ri, rU, rV, rR, rOk, rtc, rring, rri, IL, IM, IR, hist = [], R;
// trace (report-only): the worst general-flash window's mean L and flashing share per frame, from 1 s before to 1 s after its worst frame
let trHist = [], trW = -1, trEnd = -1;
// evidence (report-only, init.evidence): the last EV_PRE s of frames (L only), and at each new worst failing general or
// red flash a snapshot: EV_PRE s before to EV_POST s after it, cropped to the window (full res) and the whole frame at
// half res, plus the flashes in the trailing 1 s per pixel (0..4: the ring holds 4) at that frame
const EV_PRE = 1, EV_POST = 1;
let EV = null, pre = [];
const nwin = () => nx * ny;
function cropOf(f, x0, y0) {
  const w = new Uint8Array(ww * wh), hw = AW >> 1, hh = AH >> 1, h = new Uint8Array(hw * hh);
  for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) w[y * ww + x] = f.L[(y0 + y) * AW + x0 + x];
  for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++) h[y * hw + x] = f.L[2 * y * AW + 2 * x];
  return { t: f.t, w, h };
}
function snap(key, ts, at0, rg, cut) {
  const heat = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const j = i * 4; heat[i] = (rg[j] > cut) + (rg[j + 1] > cut) + (rg[j + 2] > cut) + (rg[j + 3] > cut); }
  EV[key] = { t: ts, at: [at0[0], at0[1]], win: [ww, wh], half: [AW >> 1, AH >> 1], end: ts + EV_POST, heat, frames: pre.map(f => cropOf(f, at0[0], at0[1])) };
}
onmessage = e => {
  const m = e.data;
  if (m.init) {
    ({ AW, AH } = m.init); N = AW * AH; ww = Math.round(AW * 10 / m.init.fov); wh = Math.round(ww * 3 / 4); st = Math.max(1, Math.round(ww / 4));
    nx = Math.floor((AW - ww) / st) + 1; ny = Math.floor((AH - wh) / st) + 1;
    A = new Float32Array(N); B = new Float32Array(N); D = new Int8Array(N); tc = new Uint8Array(N); ring = new Float64Array(N * 4).fill(-1e9); ri = new Uint8Array(N);
    rU = new Float32Array(N); rV = new Float32Array(N); rR = new Uint8Array(N); rOk = new Uint8Array(N); rtc = new Uint8Array(N); rring = new Float64Array(N * 4).fill(-1e9); rri = new Uint8Array(N);
    IL = new Float64Array((AW + 1) * (AH + 1)); IM = new Int32Array((AW + 1) * (AH + 1)); IR = new Int32Array((AW + 1) * (AH + 1));
    R = { frames: 0, t0: null, t1: null, win: [ww, wh, st, nx * ny], flashFail: 0, redFail: 0, meanFail: 0, winFail: 0, riseFail: 0, whiteFail: 0,
      worst: { flash: { v: 0 }, red: { v: 0 }, mean: { v: 0 }, win: { v: 0 }, rise: { v: 0 }, white: { v: 0, run: 0 } }, whiteRun: 0, perSec: [] };
    if (m.init.evidence) EV = {};
    return;
  }
  if (m.done) { postMessage(R); return; }
  if (m.evidence) { postMessage({ evidence: EV ? { AW, AH, flash: EV.flash || null, red: EV.red || null } : null }); return; }
  const px = m.px, t = m.t, first = R.frames === 0;
  if (first) R.t0 = t; R.t1 = t; R.frames++;
  let sumL = 0, white = 0;
  const Lb = EV ? new Uint8Array(N) : null;
  const cut = t - 1000;
  for (let y = 0; y < AH; y++) {
    let rowL = 0, rowM = 0, rowR = 0; const o = (y + 1) * (AW + 1), op = y * (AW + 1);
    for (let x = 0; x < AW; x++) {
      const i = y * AW + x, k = i * 4, L = px[k] / 255;
      sumL += L; if (L >= 0.9) white++;
      if (Lb) Lb[i] = px[k];
      // general transitions
      if (first) { A[i] = L; B[i] = L; }
      else if (D[i] === 0) {
        if (L < A[i]) A[i] = L; if (L > B[i]) B[i] = L;
        if (L - A[i] >= 0.1 && A[i] < 0.8) { D[i] = 1; A[i] = L; tr(i, t, tc, ring, ri); }
        else if (B[i] - L >= 0.1 && L < 0.8) { D[i] = -1; A[i] = L; tr(i, t, tc, ring, ri); }
      } else if (D[i] > 0) { if (L > A[i]) A[i] = L; else if (A[i] - L >= 0.1 && L < 0.8) { D[i] = -1; A[i] = L; tr(i, t, tc, ring, ri); } }
      else { if (L < A[i]) A[i] = L; else if (L - A[i] >= 0.1 && A[i] < 0.8) { D[i] = 1; A[i] = L; tr(i, t, tc, ring, ri); } }
      // red transitions; black has no chromaticity, so L < 0.002 counts as the D65 white point (u' .1978, v' .4683):
      // then a red/black strobe is a red flash (red u'v' is ~0.26 away), as it is to the eye
      {
        const dark = L < 0.002, u = dark ? 0.1978 : px[k + 1] / 255 * 0.7, v = dark ? 0.4683 : px[k + 2] / 255 * 0.7, red = !dark && px[k + 3] / 255 >= 0.8 ? 1 : 0;
        if (!rOk[i]) { rOk[i] = 1; rU[i] = u; rV[i] = v; rR[i] = red; }
        else if ((red || rR[i]) && (u - rU[i]) * (u - rU[i]) + (v - rV[i]) * (v - rV[i]) > 0.04) { rU[i] = u; rV[i] = v; rR[i] = red; tr(i, t, rtc, rring, rri); }
      }
      const j = i * 4;
      const fl = ring[j] > cut && ring[j + 1] > cut && ring[j + 2] > cut && ring[j + 3] > cut ? 1 : 0;
      const rf = rring[j] > cut && rring[j + 1] > cut && rring[j + 2] > cut && rring[j + 3] > cut ? 1 : 0;
      rowL += L; rowM += fl; rowR += rf;
      IL[o + x + 1] = IL[op + x + 1] + rowL; IM[o + x + 1] = IM[op + x + 1] + rowM; IR[o + x + 1] = IR[op + x + 1] + rowR;
    }
  }
  const area = ww * wh, means = new Float32Array(nwin()), fs = new Float32Array(nwin());
  let fMax = 0, fAt = null, fW = -1, rMax = 0, rAt = null, wMax = 0, wAt = null;
  for (let wy = 0; wy < ny; wy++) for (let wx = 0; wx < nx; wx++) {
    const x0 = wx * st, y0 = wy * st, x1 = x0 + ww, y1 = y0 + wh;
    const box = I => I[y1 * (AW + 1) + x1] - I[y0 * (AW + 1) + x1] - I[y1 * (AW + 1) + x0] + I[y0 * (AW + 1) + x0];
    const f = box(IM) / area, r = box(IR) / area, mL = box(IL) / area;
    means[wy * nx + wx] = mL; fs[wy * nx + wx] = f;
    if (f > fMax) { fMax = f; fAt = [x0, y0]; fW = wy * nx + wx; } if (r > rMax) { rMax = r; rAt = [x0, y0]; } if (mL > wMax) { wMax = mL; wAt = [x0, y0]; }
  }
  // rise within 100 ms: current window mean minus the lowest of that window over the last 100 ms
  hist.push([t, means]); while (hist.length && hist[0][0] < t - 100) hist.shift();
  let rise = 0, riseAt = null;
  for (let w = 0; w < means.length; w++) { let lo = means[w]; for (const [, mm] of hist) if (mm[w] < lo) lo = mm[w]; if (means[w] - lo > rise) { rise = means[w] - lo; riseAt = [(w % nx) * st, Math.floor(w / nx) * st]; } }
  const mean = sumL / N, wf = white / N;
  R.whiteRun = wf > 0.05 ? R.whiteRun + 1 : 0;
  const ts = +((t - R.t0) / 1000).toFixed(2), at = p => p && [p[0] * 4, p[1] * 4];   // window corner in 1440p pixels
  const note = (key, v, extra) => { if (v > R.worst[key].v) R.worst[key] = { v: +v.toFixed(4), t: ts, ...extra }; };
  trHist.push([ts, means, fs]); while (trHist.length && trHist[0][0] < ts - 1) trHist.shift();
  const tp = (h, w) => [+(h[0] - R.trace.t).toFixed(3), +h[1][w].toFixed(3), +h[2][w].toFixed(3)];
  if (fMax > 0 && fMax > R.worst.flash.v) { R.trace = { t: ts, at: at(fAt), pts: [] }; trW = fW; trEnd = ts + 1; R.trace.pts = trHist.map(h => tp(h, trW)); }
  else if (R.trace && ts <= trEnd) R.trace.pts.push(tp([ts, means, fs], trW));
  if (EV) {   // evidence only: nothing here feeds the rows
    pre.push({ t: ts, L: Lb }); while (pre.length && pre[0].t < ts - EV_PRE) pre.shift();
    for (const key of ['flash', 'red']) { const s = EV[key]; if (s && ts > s.t && ts <= s.end) s.frames.push(cropOf(pre[pre.length - 1], s.at[0], s.at[1])); }
    if (fMax > 0.25 && fMax > (EV.bestFlash || 0)) { EV.bestFlash = fMax; snap('flash', ts, fAt, ring, cut); }
    if (rMax > 0.25 && rMax > (EV.bestRed || 0)) { EV.bestRed = rMax; snap('red', ts, rAt, rring, cut); }
  }
  if (fMax > 0.25) R.flashFail++; if (rMax > 0.25) R.redFail++; if (mean > 0.60) R.meanFail++; if (wMax > 0.80) R.winFail++; if (rise > 0.25) R.riseFail++; if (R.whiteRun > 3) R.whiteFail++;
  note('flash', fMax, { at: at(fAt) }); note('red', rMax, { at: at(rAt) }); note('mean', mean); note('win', wMax, { at: at(wAt) }); note('rise', rise, { at: at(riseAt) });
  if (wf > R.worst.white.v || R.whiteRun > R.worst.white.run) R.worst.white = { v: +Math.max(wf, R.worst.white.v).toFixed(4), t: ts, run: Math.max(R.whiteRun, R.worst.white.run) };
  const s = Math.floor(ts); const ps = R.perSec[s] ||= [0, 0, 0]; ps[0] = Math.max(ps[0], +mean.toFixed(3)); ps[1] = Math.max(ps[1], +wMax.toFixed(3)); ps[2] = Math.max(ps[2], +rise.toFixed(3));
  postMessage({ ack: 1 });
};
function tr(i, t, c, rg, ix) { c[i] ^= 1; if (c[i] === 0) { rg[i * 4 + ix[i]] = t; ix[i] = (ix[i] + 1) & 3; } }
`;
