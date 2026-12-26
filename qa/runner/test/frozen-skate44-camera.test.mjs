// The frozen record of 44's camera (docs/CELLULAR_VIZ_BRIEF_CAMERA_KIT.md, stage 1), recorded on main before the camera
// kit moved its parts out of 44: every frame's eye, look, up and field of view, 36 runs, compared to the bit (a sha256
// of each run's Float64 numbers). A move of pure maths changes no bit; a run that differs means the maths changed.
// One record a platform (V8's sin, cos, exp... round differently on darwin-arm64 and linux-x64, and the camera carries
// an ulp to 1.17; tools/camera-record-44.mjs says where each record came from); a platform with none skips.
// Regenerate only on a decision that 44's camera changes on purpose: node tools/camera-record-44.mjs --write
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RECORD, PLATFORM, runsOf, nameOf, runOf, hashOf, NUMS } from '../../../tools/camera-record-44.mjs';

const rec = fs.existsSync(RECORD) ? JSON.parse(fs.readFileSync(RECORD, 'utf8')) : null, runs = runsOf();
const skip = rec ? false : `no record of 44's camera for ${PLATFORM}: the numbers are this platform's own, to be recorded on main's 44`;
test('frozen 44 camera: the record holds the 36 runs, 3 cameras x 3 glides, with and without the forceDrops, 60 and 120 Hz', { skip }, () => {
  assert.deepEqual(Object.keys(rec.runs).sort(), runs.map(nameOf).sort());
});
// one test a run: each takes a few seconds, all 36 together over two minutes
for (const r of runs) {
  const name = nameOf(r);
  test(`frozen 44 camera ${name}: every frame of 64 bars the same to the bit`, { skip }, () => {
    const a = runOf(r), want = rec.runs[name];
    assert.equal(a.length / NUMS, want.frames, `${name}: frames`);
    assert.deepEqual(Array.from(a.subarray(0, NUMS)), want.first, `${name}: the first frame`);
    assert.equal(hashOf(a), want.sha256, `${name}: a number moved (node tools/camera-record-44.mjs --dump <dir> on both trees finds it)`);
  });
}
