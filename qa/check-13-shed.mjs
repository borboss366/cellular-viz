// check-13's swirl measure (gate 3 and the art mode), in its own module so tools/flow-lab-shed.mjs runs the same text
// on the stepped clock: the page evaluates `(${SHED.toString()})()`. It samples the sideways velocity 3 diameters
// behind the post on every frame for 60 s of performance.now() and returns the shedding rate by zero crossings (real
// and sim clock), a direct Fourier scan, the Strouhal numbers and the wake's amplitude. Moved from qa/check-13.mjs as
// written (24 Dec, #578).
export const SHED = async () => {
  const { F, st, settings } = __qa.flow;
  const c = st.cur.obstacles[0], d = 2 * c.r * F.simH / F.simW, s = [];
  const tReal0 = performance.now(), tSim0 = __qa.simTime;
  await new Promise(done => { const f = () => { s.push({ t: performance.now() / 1000, ts: __qa.simTime, v: __qa.probe(c.x + 3 * d, c.y).v }); if (performance.now() - tReal0 < 60000) requestAnimationFrame(f); else done(); }; requestAnimationFrame(f); });
  const mean = s.reduce((a, p) => a + p.v, 0) / s.length;
  const zc = key => { const ups = []; for (let i = 1; i < s.length; i++) if (s[i - 1].v < mean && s[i].v >= mean) ups.push(s[i - 1][key] + (mean - s[i - 1].v) / (s[i].v - s[i - 1].v) * (s[i][key] - s[i - 1][key])); return ups.length > 2 ? (ups.length - 1) / (ups.at(-1) - ups[0]) : null; };
  const fz = zc('t'), fzs = zc('ts');
  let best = 0, fft = null;
  for (let f = 0.2; f <= 4; f += 0.005) { let re = 0, im = 0; for (let i = 1; i < s.length; i++) { const w = s[i].t - s[i - 1].t, a = 2 * Math.PI * f * s[i].t; re += (s[i].v - mean) * Math.cos(a) * w; im += (s[i].v - mean) * Math.sin(a) * w; } const p = re * re + im * im; if (p > best) { best = p; fft = f; } }
  const amp = Math.sqrt(s.reduce((a, p) => a + (p.v - mean) ** 2, 0) / s.length), S = __qa.strouhal, dc = S.d;
  return { expected: settings.bpm / 120, zeroCross: fz && +fz.toFixed(3), simHz: fzs && +fzs.toFixed(3), fourier: +fft.toFixed(3), page: __qa.sheddingHz() && +__qa.sheddingHz().toFixed(3),
    Ureal: +S.Ureal.toFixed(1), stReal: fz && +(fz * dc / S.Ureal).toFixed(4), stSim: fzs && +(fzs * dc / S.U).toFixed(4), amp: +amp.toFixed(2), fNat: settings.fNat,
    simPerReal: +((__qa.simTime - tSim0) / ((performance.now() - tReal0) / 1000)).toFixed(3) };
};

// check-13's natural row (gate 3, lock off), built here so a node test reaches its text without Chrome. res: check-13's
// results (calibrate, shed at the forced 40 iterations, shedAuto at the adaptive count); passed: the gate's verdict.
// calibrate() runs on the adaptive count (its own page, before the forced runs) and is labelled so (third review of #578).
export function naturalRow(res, passed) {
  const c = res.calibrate, it = c?.iters == null ? '?' : c.iters;
  return `| natural St steady ±10 % across 90/120/150 BPM (?lock=0, real clock, forced 40 iterations: the adaptive count puts the wake in a faster mode near step 0.8-0.9, #578) | ${passed ? '✅' : '❌'} | ` +
    `calibrate() (adaptive, ${it} iterations, reported only): fNat ${c?.before} → ${c?.fNat} · ` +
    `${Object.entries(res.shed).map(([b, s]) => `${b} BPM: ${s.zeroCross} Hz real (Fourier ${s.fourier}), St ${s.stReal} (sim ${s.stSim}), amp ${s.amp}`).join(' · ')}` +
    ` · adaptive, reported only: ${Object.entries(res.shedAuto).map(([b, s]) => `${b} BPM: St ${s.stReal}, ${s.iters} it`).join(' · ')} |`;
}
