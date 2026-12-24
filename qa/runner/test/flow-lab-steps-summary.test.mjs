// tools/flow-lab-steps-summary.mjs, the hitch's one measure (#523) behind tools/flow-lab-steps.mjs and
// tools/frame-time.mjs --steps. Without Chrome: frame-time's samples are fed in as the page gives them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { summarise, rowsOf, intervalsOf, stepsLine, frameDt, HITCH } from '../../../tools/flow-lab-steps-summary.mjs';

const D = 1 / 60, MS = 1000 / 60;
// a Flow Lab sample per rAF: [t, steps, simTime, dropped, owedPerS, dtSim, carry]
const flowSamples = (stepsEach, owedPerS = 1, n = 61) => {
  const out = []; let sim = 0;
  for (let i = 0; i < n; i++) { const s = typeof stepsEach === 'function' ? stepsEach(i) : stepsEach; if (i) sim += s * D; out.push([1000 + i * MS, s, sim, 0, owedPerS, D, 0]); }
  return out;
};

test('flow-lab steps summary: a page without Flow Lab (frame-time --steps, #578 review): the intervals still come, the steps line says none', () => {
  const samples = Array.from({ length: 31 }, (_, i) => [1000 + i * MS, null, null, null, null, null, null]);
  const iv = intervalsOf(samples);
  assert.equal(iv.length, 30);
  assert.ok(iv.every(v => Math.abs(v - MS) < 1e-9));
  assert.deepEqual(rowsOf(samples), []);
  assert.match(stepsLine(samples), /none \(no Flow Lab __qa\.flow on this page\)/);
  assert.match(stepsLine([]), /none/);
  assert.match(stepsLine(null), /none/);
});

test('flow-lab steps summary: frames before the scene is up are skipped, the rest summed', () => {
  const s = flowSamples(1);
  for (let i = 0; i < 5; i++) s[i] = [s[i][0], null, null, null, null, null, null];
  const rows = rowsOf(s);
  assert.equal(rows.length, 55, 'a row needs Flow Lab on its frame and the one before');
  assert.equal(intervalsOf(s).length, 60);
  assert.match(stepsLine(s), /steps \{"1":55\} · 2-step 0 of 55 · hitch 0\.00\/s · worst 0\.00/);
});

test('flow-lab steps summary: a frozen frame and a doubled one are hitches, ±1 off what they owed', () => {
  // the old fixed steps at 124 BPM: 1 step a frame and a 2 every 30th; and vortex at 120: a 0 every 6th
  const two = summarise(rowsOf(flowSamples(i => (i % 30 === 0 ? 2 : 1), 1))), frozen = summarise(rowsOf(flowSamples(i => (i % 6 === 0 ? 0 : 1), 1)));
  assert.deepEqual(two.steps, { 1: 58, 2: 2 }); assert.equal(two.two, 2); assert.equal(two.hitchPerS, 2); assert.ok(Math.abs(two.worst - 1) < 1e-9);
  assert.deepEqual(frozen.steps, { 0: 10, 1: 50 }); assert.equal(frozen.hitchPerS, 10); assert.ok(Math.abs(frozen.worst - 1) < 1e-9);
  assert.ok(Math.abs(frozen.hMin - 1) < 1e-9 && Math.abs(frozen.hMax - 1) < 1e-9);
  // under HITCH off is not a hitch; the carry: the largest given, an unknown one ignored
  const m = summarise([{ steps: 1, adv: D * (1 + HITCH / 2), owed: D, dropped: 0, carry: 0.3, dtSim: D }, { steps: 1, adv: D, owed: D, dropped: 0.01, carry: null, dtSim: D }]);
  assert.equal(m.hitchPerS, 0); assert.equal(m.carryMax, 0.3); assert.equal(m.droppedS, 0.01);
  assert.equal(frameDt(1), 1 / 240); assert.equal(frameDt(100), 1 / 30); assert.equal(frameDt(MS), MS / 1000);
});
