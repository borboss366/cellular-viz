// The frozen record of 44's camera (docs/CELLULAR_VIZ_BRIEF_CAMERA_KIT.md, stage 1), recorded on main before the camera
// kit moved its parts out of 44: every frame's eye, look, up and field of view, 36 runs, compared to the bit (a sha256
// of each run's Float64 numbers). A move of pure maths changes no bit; a run that differs means the maths changed.
// Regenerate only on a decision that 44's camera changes on purpose: node tools/camera-record-44.mjs --write
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RECORD, runsOf, nameOf, runOf, hashOf, NUMS } from '../../../tools/camera-record-44.mjs';

const rec = JSON.parse(fs.readFileSync(RECORD, 'utf8')), runs = runsOf();
test('frozen 44 camera: the record holds the 36 runs, 3 cameras x 3 glides, with and without the forceDrops, 60 and 120 Hz', () => {
  assert.deepEqual(Object.keys(rec.runs).sort(), runs.map(nameOf).sort());
});
// one test a run: each takes a few seconds, all 36 together over two minutes
for (const r of runs) {
  const name = nameOf(r);
  test(`frozen 44 camera ${name}: every frame of 64 bars the same to the bit`, () => {
    const a = runOf(r), want = rec.runs[name];
    assert.equal(a.length / NUMS, want.frames, `${name}: frames`);
    assert.deepEqual(Array.from(a.subarray(0, NUMS)), want.first, `${name}: the first frame`);
    assert.equal(hashOf(a), want.sha256, `${name}: a number moved (node tools/camera-record-44.mjs --dump <dir> on both trees finds it)`);
  });
}
