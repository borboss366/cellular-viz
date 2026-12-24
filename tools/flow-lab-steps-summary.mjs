// Flow Lab's steps per frame, summed (the hitch, #523): the one measure behind tools/flow-lab-steps.mjs (node) and
// tools/frame-time.mjs --steps (Chrome). Tested in qa/runner/test/flow-lab-steps-summary.test.mjs.
//
// summarise(rows): a row per frame, { steps, adv (sim-seconds the frame advanced), owed (its dt x the sim clock's
// rate x P), dropped (sim-seconds dropped in the frame), carry (sim-seconds owed but not yet stepped after it, in
// dtSim; null when not known), dtSim }. Returns the step counts, frames with 2 steps, hitches a second (a frame whose
// advance is HITCH or more off what it owed: frozen or doubled is ±1), the worst such error, sim time dropped, the
// largest carry, and each step's size h x P in dtSim (min, max).
export const HITCH = 0.25;
export const FPS = 60;   // hitches are counted per second of 60 Hz frames
export const frameDt = ms => Math.min(1 / 30, Math.max(1 / 240, ms / 1000));   // the scene's own clamp of a frame's dt

export function summarise(rows) {
  const steps = {}, hs = [];
  let hitches = 0, worst = 0, dropped = 0, carry = 0;
  for (const x of rows) {
    steps[x.steps] = (steps[x.steps] || 0) + 1;
    const e = Math.abs(x.adv / x.owed - 1);
    if (e >= HITCH) hitches++;
    worst = Math.max(worst, e); dropped += x.dropped;
    if (x.carry !== null && x.carry !== undefined) carry = Math.max(carry, x.carry);
    if (x.steps) hs.push(x.adv / x.steps / x.dtSim);
  }
  const s = rows.length / FPS;
  return { frames: rows.length, steps, two: steps[2] || 0, hitchPerS: hitches / s, worst, droppedS: dropped, carryMax: carry,
    hMin: Math.min(...hs), hMax: Math.max(...hs) };
}

// Chrome's samples (tools/frame-time.mjs --steps), one per rAF: [t, steps, simTime, dropped, owedPerS (rate x P),
// dtSim, carry]; on a page without Flow Lab only t (the rest null). The rAF intervals come from every sample.
export const intervalsOf = samples => samples.slice(1).map((x, k) => x[0] - samples[k][0]);
export function rowsOf(samples) {
  const rows = [];
  for (let k = 1; k < samples.length; k++) {
    const [t, steps, sim, dropped, owedPerS, dtSim, carry] = samples[k], p = samples[k - 1];
    if (steps === null || p[1] === null) continue;   // no Flow Lab on this frame or the one before
    rows.push({ steps, adv: sim - p[2], owed: frameDt(t - p[0]) * owedPerS, dropped: dropped - p[3], carry, dtSim });
  }
  return rows;
}
export function stepsLine(samples) {
  const rows = rowsOf(samples || []);
  if (!rows.length) return '  steps: none (no Flow Lab __qa.flow on this page)';
  const m = summarise(rows);
  return `  steps ${JSON.stringify(m.steps)} · 2-step ${m.two} of ${m.frames} · hitch ${m.hitchPerS.toFixed(2)}/s · worst ${m.worst.toFixed(2)} · dropped ${m.droppedS.toFixed(3)} s · carry max ${m.carryMax.toFixed(3)} · h x P ${m.hMin.toFixed(4)} .. ${m.hMax.toFixed(4)} x dtSim`;
}
