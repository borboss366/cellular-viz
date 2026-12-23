#!/usr/bin/env node
// tools/flow-lab-steps.mjs: Flow Lab's steps per frame, the hitch's measure (#523). The hosted scene runs in node, in
// frozen-flow-lab.test.mjs's own run (qa/runner/test/flow-lab-run-lib.mjs: stand-in WebGL2, the stepped clock), on a
// chosen frame schedule, tempo and controls. After each frame it reads __qa.stepsLast and __qa.simTime and compares
// the sim's advance with what the frame owed: its dt (as the scene clamps it) x the sim clock's rate (BPM/120; vortex
// / fNat / wind's kU) x P (speed).
//
//   node tools/flow-lab-steps.mjs [--recipes vortex,kh,ink,plume,rocks,curl] [--bpms 100,120,124,128,140,174]
//     [--scheds 60,wobble,drop,59.94] [--wind 0..1] [--speed 0..1] [--frames 600] [--json out.json]
//
// Schedules: 60, wobble, jitter, drop, 59.94, replay (frame times in ms, deterministic; flow-lab-run-lib.mjs SCHEDULES says
// what each is).
// The first 60 frames are left out (Play, the clock starting).
//
// Per row: the step counts, frames with 2 steps, hitches (a frame whose advance is off what it owed by 25 % or more,
// a frozen or doubled frame: ±1) per second, the worst such error, sim time dropped, the largest carry (sim time owed
// but not yet stepped, in steps of dtSim), and each step's size h x P in dtSim (min .. max).
import { runPage, SCHEDULES as SCHED } from '../qa/runner/test/flow-lab-run-lib.mjs';
import fs from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const list = (k, d) => arg(k, d).split(',').filter(Boolean);
const RECIPES = list('recipes', 'vortex,kh,ink,plume,rocks,curl');
const BPMS = list('bpms', '100,120,124,128,140,174').map(Number);
const SCHEDS = list('scheds', '60,wobble,drop,59.94');
for (const k of SCHEDS) if (!SCHED[k]) { console.error(`no schedule "${k}": ${Object.keys(SCHED).join(', ')}`); process.exit(2); }
const FRAMES = +arg('frames', '600');
const WIND = arg('wind', null), SPEED = arg('speed', null);
const WARM = 60, HITCH = 0.25;

const controls = [WIND !== null && `wind:${WIND}`, SPEED !== null && `speed:${SPEED}`].filter(Boolean).join(',');
async function run(recipe, bpm, sched) {
  const ms = SCHED[sched](), times = [], rows = [];
  const frameMs = i => (times[i] ??= ms(i));
  let last = null;
  const r = await runPage(`?s=13-flow-lab&capture=1&seed=7&recipe=${recipe}&bpm=${bpm}${controls ? `&qaControls=${controls}` : ''}`, {
    frames: FRAMES, frameMs,
    trace: (qa, i) => {
      const fl = qa.flow, st = fl.st, T = fl.settings;
      const rate = (st.cur.forces.some(f => f.U === 'strouhal') ? 1 / T.fNat / st.C.kU : 1) * T.bpm / 120;
      const dt = Math.min(1 / 30, Math.max(1 / 240, frameMs(i) / 1000));
      if (last !== null && i > WARM) rows.push({ steps: qa.stepsLast, adv: qa.simTime - last.sim, want: dt * rate * st.C.P, dropped: (qa.droppedSimTime || 0) - last.dropped, carry: (st.simAcc || 0) / T.dtSim, dtSim: T.dtSim, P: st.C.P, rate });
      last = { sim: qa.simTime, dropped: qa.droppedSimTime || 0 };
    },
  });
  if (r.errors.length || r.consoleErrors.length) throw new Error(`${recipe} ${bpm} ${sched}: ${JSON.stringify([...r.errors, ...r.consoleErrors])}`);
  const steps = {}, hs = [];
  let hitches = 0, worst = 0, dropped = 0, carry = 0;
  for (const x of rows) {
    steps[x.steps] = (steps[x.steps] || 0) + 1;
    const e = Math.abs(x.adv / x.want - 1);
    if (e >= HITCH) hitches++;
    worst = Math.max(worst, e); dropped += x.dropped; carry = Math.max(carry, x.carry);
    if (x.steps) hs.push(x.adv / x.steps / x.dtSim);
  }
  const s = rows.length / 60;
  return { recipe, bpm, sched, wind: WIND, speed: SPEED, rate: rows[0].rate, P: rows[0].P, frames: rows.length, steps, two: steps[2] || 0,
    hitchPerS: hitches / s, worst, droppedS: dropped, carryMax: carry, hMin: Math.min(...hs), hMax: Math.max(...hs) };
}

const out = [];
const f = (x, d) => x.toFixed(d);
console.log(`flow-lab-steps: ${FRAMES} frames a row, the first ${WARM} left out${WIND !== null ? `, wind ${WIND}` : ''}${SPEED !== null ? `, speed ${SPEED}` : ''}`);
console.log('recipe  bpm sched   rate   P  steps                 2-step  hitch/s  worst  dropped s  carry max  step h x P / dtSim');
for (const recipe of RECIPES) for (const bpm of BPMS) for (const sched of SCHEDS) {
  const m = await run(recipe, bpm, sched);
  out.push(m);
  console.log(`${recipe.padEnd(7)} ${String(bpm).padStart(3)} ${sched.padEnd(6)} ${f(m.rate, 3)} ${String(m.P).padStart(3)}  ${JSON.stringify(m.steps).padEnd(21)} ${String(m.two).padStart(6)}  ${f(m.hitchPerS, 2).padStart(7)}  ${f(m.worst, 2).padStart(5)}  ${f(m.droppedS, 3).padStart(9)}  ${f(m.carryMax, 3).padStart(9)}  ${f(m.hMin, 4)} .. ${f(m.hMax, 4)}`);
}
if (arg('json', null)) fs.writeFileSync(arg('json'), JSON.stringify(out, null, 1));
process.exit(0);   // the run's stand-in timers would keep node up
