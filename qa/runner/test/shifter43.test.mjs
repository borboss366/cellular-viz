// 43 · Shape Shifter Three: what node can check. The sequencer (lands on beats, at most one hole more or fewer, the knobs
// and buttons), the camera (never inside the shape, never a sudden turn), and the module's declarations for the host.
// What it draws compiles only in a browser: the box's run and the user's eye.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../../../experiments/43-shape-shifter-three-math.mjs';
import * as S from '../../../experiments/43-shape-shifter-three.mjs';
import { checkAdapter } from '../../../experiments/scene-host.js';
import { checkControls, suggested } from '../../../experiments/host/map.js';

const byName = Object.fromEntries(M.SHAPES.map(s => [s.name.trim(), s]));
function play(beats, ctl = {}, { seed = 1, at = () => {}, from = 0, s = M.createStepper() } = {}) {
  if (!from) s.reset(seed);
  const out = [];
  for (let i = 0; i < beats * 30; i++) { const b = from + i / 30; at(s, b); out.push({ b, ...s.step({ t: b / 2, beats: b, controls: { beatGain: 1, ...ctl } }) }); }
  return { s, out };
}
const landings = out => out.filter((f, i) => i && f.metrics.shape !== out[i - 1].metrics.shape);

test('43 sequence: every shape lands on a beat of the pace, changes at most one hole, and comes again the same from the same seed', () => {
  for (const [pace, P] of [[0.5, 8], [0.75, 4], [1, 2]]) {
    const { out } = play(400, { pace, camera: 0 }), L = landings(out);
    assert.ok(L.length > 400 / P * 0.9, `pace ${P}: ${L.length} shapes`);
    for (const f of L) assert.ok((f.b + 1e-6) % P < 0.05, `pace ${P}: landed at ${f.b}`);
    let g = 0; for (const f of L) { const h = byName[f.metrics.shape].genus; assert.ok(Math.abs(h - g) <= 1); g = h; }
    assert.ok(new Set(L.map(f => f.metrics.shape)).size > 20, 'most of the shapes come round');
  }
  const names = seed => landings(play(200, {}, { seed }).out).map(f => f.metrics.shape);
  assert.deepEqual(names(5), names(5)); assert.notDeepEqual(names(5), names(6));
});
test('43 knobs and buttons: most holes, hold, next shape, next texture', () => {
  assert.ok(landings(play(200, { holes: 0 }).out).every(f => f.metrics.genus === 0));
  const held = play(100, {}, { at: s => s.setHold(true) }); assert.equal(landings(held.out).length, 0);
  held.s.press(1); const next = play(4, {}, { s: held.s, from: 100 }); assert.equal(landings(next.out).length, 1, 'next shape works while held');
  const skin = next.out.at(-1).metrics.skin; held.s.press(2); assert.notEqual(play(1, {}, { s: held.s, from: 104 }).out.at(-1).metrics.skin, skin);
  assert.equal(held.s.press(5), false);
});
test('43 camera: flies through holes, never inside the shape, never a sudden turn; a seek starts clean', () => {
  const { s, out } = play(600, { camera: 1 });
  assert.ok(out.at(-1).metrics.dives >= 5, `${out.at(-1).metrics.dives} dives`);
  let worst = 0;
  for (let i = 1; i < out.length; i++) {
    assert.ok(out[i].cam.clear > 0.05, `clear of the skin at ${out[i].b}`);
    const a = out[i].cam.look, b = out[i - 1].cam.look; worst = Math.max(worst, Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180 / Math.PI * 60);
  }
  assert.ok(worst < 360, `${worst.toFixed(0)} degrees a second`);
  const after = play(20, {}, { s, from: 5000 }).out; assert.ok(after.every(f => [...f.cam.eye, ...f.cam.look, f.S.reach].every(Number.isFinite)));
});
test('43 no beat: the music\'s own kicks move it; silence is still', () => {
  const s = M.createStepper(); let m;
  for (let i = 0; i < 600; i++) m = s.step({ t: i / 60, beats: i / 30, kicks: [], beatWeight: 0, energy: { kick: i % 30 < 4 ? 0.9 : 0, level: 0.5 } }).metrics;
  assert.ok(m.kicksFromEnergy >= 15, `${m.kicksFromEnergy}`);
  const q = M.createStepper(); for (let i = 0; i < 120; i++) m = q.step({ t: i / 60, beats: i / 30, kicks: [], beatWeight: 0, energy: { kick: 0, level: 0 } }).metrics;
  assert.equal(m.kicks, 0); assert.equal(m.sq, 0);
});
test('43 declarations: the host takes them; everything fits on the slot; seeded, nothing fetched', () => {
  assert.equal(checkAdapter(S.HOST), null); assert.equal(checkControls(S.CONTROLS), null);
  const L = suggested(S.CONTROLS); assert.equal(L.fader2, 'beat'); assert.equal(L.fader3, 'holes'); assert.equal(L.knob1, 'pace'); assert.equal(L.knob6, 'camera'); assert.equal(L.button4, 'hold');
  for (const f of ['43-shape-shifter-three.mjs', '43-shape-shifter-three-math.mjs']) {
    const src = fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
    assert.ok(!/Math\.random\(|Date\.now\(|fetch\(|https?:\/\/|setAnimationLoop|requestAnimationFrame/.test(src), f);
  }
});
