// 43's camera and clock, every frame, as a record to prove a move by (docs/CELLULAR_VIZ_BRIEF_CAMERA_KIT.md, stage 3):
// of each frame of 64 bars, the eye, the look, the roll, the field of view, the eye's clearance from the shape and the
// dive's progress, with what rides on the camera's clock (the drops' count, the jumps counted, the morph and the jelly),
// at the camera knob 0, 0.5 and 1, with and without four jumps of the clock, at 60 and 120 Hz. A next shape and a dive
// are pressed in every run, the dive late (beat 230). At camera 1 that press lands on a shape whose holes are all too
// tight to fly through: it held the shape for good until #701, and now asks for a shape that has one (the record was
// made again then; every frame before the press stayed the same to the bit). With the press the runs dive 1 time at
// camera 0 (never by itself), 2 or 3 at 0.5 and 4 at 1 (counted from runOf's dive column). A move of pure functions with their arithmetic in the
// same order changes no bit, so the record holds a sha256 of each run's Float64 numbers, not values within a tolerance (as tools/camera-record-44.mjs).
// The jumps: at the song's beats 50, 100, 150 and 200 the clock moves by +0.5, -1, +2 and +16 beats (a phase fix, a
// step back, a seek forward, a forceDrop's size).
//
// One record a platform, as 44's: V8's transcendental functions round differently on the Mac (darwin-arm64) and the
// box (linux-x64), and a camera carries an ulp a long way. The Mac's record was made on main's 43 (see the commit that
// added it); a platform with no record has none to compare to.
//
//   node tools/camera-record-43.mjs --write   records this platform's file in qa/runner/test/fixtures/frozen/
//   node tools/camera-record-43.mjs           compares against it; exit 1 on any run that differs
//   node tools/camera-record-43.mjs --dump <dir>   also writes each run's numbers (<dir>/<run>.f64) to find a moved one
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as M from '../experiments/43-shape-shifter-three-math.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PLATFORM = `${process.platform}-${process.arch}`;
const FILES = { 'darwin-arm64': 'shifter43-camera.json' };
export const RECORD = path.join(ROOT, 'qa/runner/test/fixtures/frozen', FILES[PLATFORM] || `shifter43-camera-${PLATFORM}.json`);
export const BARS = 64, JUMPS = [[50, 0.5], [100, -1], [150, 2], [200, 16]], PRESSES = [[130, 1], [230, 3]];
export const NUMS = 15;   // eye 3, look 3, roll, fov, clear, dive, drops, jumps, q, sq, beats

export const runsOf = () => { const runs = [];
  for (const hz of [60, 120]) for (const camera of [0, 0.5, 1]) for (const jumps of [JUMPS, []]) runs.push({ hz, camera, jumps });
  return runs; };
export const nameOf = r => `hz${r.hz}-camera${r.camera}${r.jumps.length ? '' : '-nojump'}`;

// one run's numbers, frame after frame, as the stepper returns them (nothing normalised)
export function runOf({ hz, camera, jumps }) {
  const s = M.createStepper(), n = BARS * 4 * hz / 2, out = new Float64Array((n + 1) * NUMS);
  s.reset(1);
  let shift = 0, ji = 0, pi = 0;
  for (let i = 0; i <= n; i++) { const song = i / (hz / 2), t = song / 2;
    if (ji < jumps.length && song >= jumps[ji][0]) shift += jumps[ji++][1];
    if (pi < PRESSES.length && song >= PRESSES[pi][0]) s.press(PRESSES[pi++][1]);
    const kicks = i > 0 && Math.floor(song) > Math.floor((i - 1) / (hz / 2)) ? [{ t }] : [];
    const F = s.step({ t, beats: song + shift, controls: { beatGain: 1, camera }, kicks, beatWeight: 1, energy: { kick: 0, level: 0.5 } });
    const c = F.cam, m = F.metrics;
    out.set([...c.eye, ...c.look, c.roll, c.fov, c.clear, c.dive, F.drops.length, m.jumps, m.q, m.sq, F.beats], i * NUMS); }
  return out;
}
export const hashOf = a => crypto.createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');

function main(argv) {
  const write = argv.includes('--write'), di = argv.indexOf('--dump'), dump = di >= 0 ? argv[di + 1] : null;
  if (dump) fs.mkdirSync(dump, { recursive: true });
  const old = !write && fs.existsSync(RECORD) ? JSON.parse(fs.readFileSync(RECORD, 'utf8')) : null;
  if (!write && !old) { console.error(`no record for ${PLATFORM} at ${path.relative(ROOT, RECORD)}: one is made on main's 43 with --write`); return 2; }
  const runs = {}; let bad = 0;
  for (const r of runsOf()) { const t0 = Date.now(), a = runOf(r), name = nameOf(r), h = hashOf(a);
    runs[name] = { frames: a.length / NUMS, sha256: h, first: Array.from(a.subarray(0, NUMS)), last: Array.from(a.subarray(a.length - NUMS)) };
    if (dump) fs.writeFileSync(path.join(dump, `${name}.f64`), Buffer.from(a.buffer));
    const same = old ? old.runs[name] && old.runs[name].sha256 === h : null; if (old && !same) bad++;
    console.log(`${name}: ${runs[name].frames} frames, ${h.slice(0, 16)}${old ? (same ? ' same' : ' DIFFERS') : ''} (${((Date.now() - t0) / 1000).toFixed(1)} s)`); }
  if (write) {
    const rec = { what: "43's camera and clock every frame: eye, look, roll, fov, clear, dive, drops, jumps, q, sq, beats as Float64, sha256 per run (tools/camera-record-43.mjs)", bars: BARS, jumps: JUMPS, presses: PRESSES, runs };
    fs.writeFileSync(RECORD, JSON.stringify(rec, null, 1) + '\n'); console.log(`written ${path.relative(ROOT, RECORD)}`); return 0;
  }
  console.log(bad ? `${bad} runs differ from the record` : 'every run the same as the record, to the bit'); return bad ? 1 : 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
