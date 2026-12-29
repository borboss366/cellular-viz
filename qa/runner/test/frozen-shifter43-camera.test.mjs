// The frozen record of 43's camera and clock (docs/CELLULAR_VIZ_BRIEF_CAMERA_KIT.md, stage 3), recorded on main before
// the camera kit took 43's clock, turn and orbit: every frame's eye, look, roll, field of view and what rides on the
// camera's clock, 12 runs, compared to the bit (a sha256 of each run's Float64 numbers). A move of pure maths changes
// no bit; a run that differs means the maths changed. One record a platform (as 44's); a platform with none skips.
// Regenerate only on a decision that 43's camera changes on purpose: node tools/camera-record-43.mjs --write
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RECORD, PLATFORM, runsOf, nameOf, runOf, hashOf, NUMS } from '../../../tools/camera-record-43.mjs';

const rec = fs.existsSync(RECORD) ? JSON.parse(fs.readFileSync(RECORD, 'utf8')) : null, runs = runsOf();
const skip = rec ? false : `no record of 43's camera for ${PLATFORM}: the numbers are this platform's own, to be recorded on main's 43`;
test('frozen 43 camera: the record holds the 12 runs, 3 camera knobs, with and without the jumps, 60 and 120 Hz', { skip }, () => {
  assert.deepEqual(Object.keys(rec.runs).sort(), runs.map(nameOf).sort());
});
for (const r of runs) {
  const name = nameOf(r);
  test(`frozen 43 camera ${name}: every frame of 64 bars the same to the bit`, { skip }, () => {
    const a = runOf(r), want = rec.runs[name];
    assert.equal(a.length / NUMS, want.frames, `${name}: frames`);
    assert.deepEqual(Array.from(a.subarray(0, NUMS)), want.first, `${name}: the first frame`);
    assert.equal(hashOf(a), want.sha256, `${name}: a number moved (node tools/camera-record-43.mjs --dump <dir> on both trees finds it)`);
  });
}
