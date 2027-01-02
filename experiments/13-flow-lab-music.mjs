// Flow Lab (13-flow-lab.html): the music → the flow. Moved out of the page (#526 stage 4,
// docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, the file table): the Strouhal lock, what a hit does per recipe (onHit),
// and where the beat's pulses land in a step (stepInput: the recipe and the beat → the engine's numbers). It reads a
// recipe's fields; the engine never does. No window, no document, no clock, no audio: the page hands in its state
// (`st`, `settings`), the fluid and the real frame time, and keeps every timing input. Read as window.FlowLabMusic.
import { beatTerms } from './13-flow-lab-set.mjs';
import { NONE } from './13-flow-lab-controls.mjs';

export const ST = 0.2;   // Strouhal number of a cylinder wake (≈ 0.2 for Re ~ 300 … 2·10⁵)
export const BEAT_ONE = beatTerms(1);   // every beat term's coefficient at g 1 (all 1)

// The shedding rate f = St·U/d with f = BPM/120 (a vortex every beat). St depends on Re, and on
// a grid Re itself moved with U (QA box: St 0.197 / 0.175 / 0.161 at 90 / 120 / 150 BPM). So the
// flow is kept the same and only its clock changes with tempo: real-time U and f both scale by
// simRate, Re stays put, and St = fNat·d/Uref is the same at every tempo (Strouhal similarity).
// This replaces the Roshko fit with a fitted ν, which QA box showed was circular.
// cur: the current recipe; simH: the grid's height (F.simH); settings: { bpm, fNat, Uref }
export function strouhal(cur, simH, settings) {
  const cyl = cur.obstacles[0] || { r: 0.07 }, d = 2 * cyl.r * simH, f = settings.bpm / 120, rate = f / settings.fNat;
  return { St0: ST, St: settings.fNat * d / settings.Uref, f, d, U: settings.Uref, Ureal: settings.Uref * rate, simRate: rate, fNat: settings.fNat };
}

// one simulation step's input from every layer (weight w) of this frame's blend: forces, obstacles, sources (dye and
// heat, stronger on the kick when the recipe says so) and the pulses of the beat. Everything but `iters`.
// o: { settings, F (the grid's size), dt, bars (alternate's bar), strouhal (the page's, called only for a
// U: 'strouhal' inflow) }
export function stepInput(eff, st, o) {
  const { settings, F, dt } = o;
  const { params, layers } = eff;
  // the controls' factors (13-flow-lab-controls.mjs; st.C, NONE when nothing is touched: x * 1, x + 0, the same numbers)
  const C = st.C || NONE;
  // gather forces and obstacles from every layer (weight w)
  let inflowU = 0, inflowW = 0, kh = 0, khU = 0, buoy = 0, wind = params.wind, curlEng = 0, openRight = 0, lock = [0, 0, 0, 0];
  const obs = [], heats = [];
  for (const [R, w] of layers) {
    if (R.engine === 'curl') curlEng += w;
    for (const f of R.forces) {
      if (f.type === 'inflow') {
        const U = f.U === 'strouhal' ? o.strouhal().U * C.kU : f.U; inflowU += U * w; inflowW += w;
        if (f.lock && R.obstacles[0] && settings.lock !== 0) {   // wake forcing one diameter behind the first obstacle
          const ob = R.obstacles[0], fr = settings.bpm / 120;
          lock = [ob.x + 2 * ob.r * F.simH / F.simW * 1.2, ob.y, ob.r * 0.8, (settings.lock ?? f.lock) * U * 2 * Math.PI * settings.fNat * C.kU * w];   // fNat (per sim-second) scales with the inflow (wind)   // fNat per sim-second = the beat
        }
      }
      if (f.type === 'bands') { kh += w; khU += f.U * C.khK * w; }
      if (f.type === 'buoyancy') { buoy += f.sigma * w; heats.push({ ...f.heat, r: f.heat.r * C.srcR, w, cool: f.cool }); }
    }
    for (const ob of R.obstacles) obs.push({ x: ob.x, y: ob.y, r: ob.r, w, sides: ob.sides || 0, rot: ob.rot || 0, amp: ob.amp || 0, phase: ob.phase || 0 });
  }
  if (inflowW > 0) { inflowU /= inflowW; openRight = 1; }
  if (kh > 0) khU /= kh;
  const walls = inflowW > 0.5 ? [0, 0, 1, 1] : [1, 1, 1, 1];
  const time = st.simTime;

  // sources (dye and heat), stronger on the kick when the recipe says so; all dye in one pass
  const T = st.T || BEAT_ONE, pulse = 1 + 2.5 * (st.kickPulse * T.pulse), srcS = [], srcC = [];
  if (st.sourcesOn) for (const [R, w] of layers) for (const s of R.sources) {
    // alternate: the inflow swaps between the first two colours every bar, so neighbouring wakes read apart
    const ci = R.alternate ? (s.c + Math.floor(o.bars)) % 2 : s.c;
    const c = eff.palette[ci % eff.palette.length], amt = s.rate * w * dt * pulse * (params.srcGain ?? 1);
    if (s.band) {   // a whole band of colour (Kelvin–Helmholtz layers)
      const y = s.band === 'top' ? 0.85 : 0.15;
      for (let k = 0; k < 6; k++) { srcS.push((k + 0.5) / 6, y, 0.012, 0); srcC.push(...c.map(v => v * amt * 0.6)); }
    } else { const r = s.r * C.srcR; srcS.push(s.x, s.y, r * r, 0); srcC.push(...c.map(v => v * amt)); }
  }
  const cool = heats.length ? heats.reduce((s, h) => s + h.cool * h.w, 0) : 1;

  const inp = { dt, time, obstacles: obs, walls, openRight, sources: { S: srcS, C: srcC },
    heats: st.sourcesOn ? heats.map(h => ({ x: h.x, y: h.y, amount: h.rate * h.w * dt * (1 + 4 * (st.kickPulse * T.pulse)), r2: h.r * h.r })) : [],
    forces: { wind: wind * (1 + st.speedPulse * T.speed), noiseScale: params.noiseScale, octaves: Math.round(params.octaves), seed: params.seed,
      buoy, kh, khU, inflowW, U: inflowU, curlEng, curlSpeed: wind * (1 + 1.5 * (st.speedPulse * T.speed)), lock, lockS: Math.sin(Math.PI * st.beats * C.lockP) },
    velDissipation: params.velDissipation, curl: params.curl * (1 + 2 * (st.curlBurst * T.curl)), viscosity: params.viscosity,
    omega: settings.omega, mixFade: params.mixFade, dissipation: C.clear > 0 ? params.dissipation + C.clear : params.dissipation, cool };
  return { inp, walls, openRight, curlEng };
}

// ---------- music → flow ----------
// amp: 1 for a hit on a confident clock (the beat weight w for the clock's hits, 1 - w for the music's own onsets in
// no-beat mode); rnd: the hit's own seeded stream (SET.rngAt); the push terms take this frame's gain (st.T).
// st: the page's state (the recipe's music, the pulses it raises); fluid: the engine (its F and splat)
export function onHit(h, eff, amp, rnd, st, fluid) {
  if (!(amp > 0.02)) return;
  const { F, splat } = fluid;
  const R = st.cur, pal = eff.palette, rr = eff.params.splatRadius * 0.002, T = st.T || BEAT_ONE, C = st.C || NONE;
  const act = h.lane === 'kick' ? (h.vel >= 1 && R.music.downbeat !== 'none' ? R.music.downbeat : R.music.kick) : h.lane === 'snare' ? R.music.snare : 'none';
  if (act === 'pulse') st.kickPulse = Math.max(st.kickPulse, amp);
  if (act === 'heat') st.kickPulse = Math.max(st.kickPulse, amp);
  if (act === 'speed') st.speedPulse = Math.max(st.speedPulse, amp);
  if (act === 'curl') st.curlBurst = Math.max(st.curlBurst, amp);
  if (act === 'nudge') {   // a sine row of pushes along the interface
    const k = 3 + Math.floor(rnd() * 4), A = 60 * h.vel * amp * T.nudge;
    for (let i = 0; i < 8; i++) { const x = (i + 0.5) / 8; splat(F.vel, x, 0.5, [0, A * Math.sin(2 * Math.PI * k * x + rnd()), 0], 0.0015 * C.nudgeW); }
  }
  if (act === 'splat' || act === 'bigsplat') {
    const big = act === 'bigsplat', n = big ? 3 : 1, B = st.blobs === undefined ? 1 : st.blobs;   // ?blobs=: weaker beside a dancer
    for (let i = 0; i < n; i++) {
      const x = 0.15 + 0.7 * rnd(), y = 0.15 + 0.7 * rnd(), a = 2 * Math.PI * rnd(), sp = (big ? 900 : 450) * h.vel * amp * T.splat * B;
      splat(F.vel, x, y, [Math.cos(a) * sp, Math.sin(a) * sp, 0], rr * (big ? 2 : 1));
      const c = pal[Math.floor(rnd() * pal.length)];
      splat(F.dye, x, y, c.map(v => v * (big ? 2.2 : 1.2) * amp * C.E * B), rr * (big ? 2.5 : 1.2));
    }
  }
}

// the pulses a hit raised fall off with the real frame time dt (s), once a frame after the steps
export function decay(st, dt) {
  st.kickPulse *= Math.exp(-dt / 0.15); st.curlBurst *= Math.exp(-dt / 0.25); st.speedPulse *= Math.exp(-dt / 0.3);
}
