// 42's camera, every frame, as a record to prove a move by (docs/CELLULAR_VIZ_BRIEF_CAMERA_KIT.md, stage 3): of each
// frame of 64 bars, the camera the stepper returns (heading, elevation, distance, target height: the keys' sway, the
// orbit knob's turn and the shake on each beat the cake cracks itself) and the eye eyeOf makes of it, at the orbit knob
// 0, 0.5 and 1, with and without four seeks of the clock, at 60 and 120 Hz. The jump and the crumbs are pressed in every
// run. A move of pure functions with their arithmetic in the same order changes no bit, so the record holds a sha256 of
// each run's Float64 numbers, not values within a tolerance (as tools/camera-record-44.mjs).
// The seeks: at the song's beats 50, 100, 150 and 200 the clock moves by +6, -1, +16 and -40 beats (42 takes a frame's
// beats outside 0 to 4 as a seek: the turn holds and the picture follows at once).
//
// One record a platform, as 44's: V8's transcendental functions round differently on the Mac (darwin-arm64) and the
// box (linux-x64). The Mac's record was made on main's 42 (see the commit that added it); a platform with no record
// has none to compare to.
//
//   node tools/camera-record-42.mjs --write   records this platform's file in qa/runner/test/fixtures/frozen/
//   node tools/camera-record-42.mjs           compares against it; exit 1 on any run that differs
//   node tools/camera-record-42.mjs --dump <dir>   also writes each run's numbers (<dir>/<run>.f64) to find a moved one
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as M from '../experiments/42-cake-three-math.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PLATFORM = `${process.platform}-${process.arch}`;
const FILES = { 'darwin-arm64': 'cake42-camera.json' };
export const RECORD = path.join(ROOT, 'qa/runner/test/fixtures/frozen', FILES[PLATFORM] || `cake42-camera-${PLATFORM}.json`);
export const BARS = 64, JUMPS = [[50, 6], [100, -1], [150, 16], [200, -40]], PRESSES = [[30, 1], [90, 2], [170, 1]];
export const NUMS = 7;   // cam 4 (az, el, dist, ty), eye 3

export const runsOf = () => { const runs = [];
  for (const hz of [60, 120]) for (const orbit of [0, 0.5, 1]) for (const jumps of [JUMPS, []]) runs.push({ hz, orbit, jumps });
  return runs; };
export const nameOf = r => `hz${r.hz}-orbit${r.orbit}${r.jumps.length ? '' : '-nojump'}`;

// one run's numbers, frame after frame, as the stepper returns them (nothing normalised)
export function runOf({ hz, orbit, jumps }) {
  const s = M.createStepper(), n = BARS * 4 * hz / 2, out = new Float64Array((n + 1) * NUMS);
  s.reset(1);
  let shift = 0, ji = 0, pi = 0;
  for (let i = 0; i <= n; i++) { const song = i / (hz / 2), t = song / 2;
    if (ji < jumps.length && song >= jumps[ji][0]) shift += jumps[ji++][1];
    if (pi < PRESSES.length && song >= PRESSES[pi][0]) s.press(PRESSES[pi++][1]);
    const kicks = i > 0 && Math.floor(song) > Math.floor((i - 1) / (hz / 2)) ? [{ t }] : [];
    const F = s.step({ t, beats: song + shift, bpm: 120, controls: { beatGain: 1, orbit }, kicks, beatWeight: 1, energy: { kick: 0, level: 0.5, bands: {} } });
    out.set([...F.cam, ...M.eyeOf(F.cam)], i * NUMS); }
  return out;
}
export const hashOf = a => crypto.createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');

function main(argv) {
  const write = argv.includes('--write'), di = argv.indexOf('--dump'), dump = di >= 0 ? argv[di + 1] : null;
  if (dump) fs.mkdirSync(dump, { recursive: true });
  const old = !write && fs.existsSync(RECORD) ? JSON.parse(fs.readFileSync(RECORD, 'utf8')) : null;
  if (!write && !old) { console.error(`no record for ${PLATFORM} at ${path.relative(ROOT, RECORD)}: one is made on main's 42 with --write`); return 2; }
  const runs = {}; let bad = 0;
  for (const r of runsOf()) { const t0 = Date.now(), a = runOf(r), name = nameOf(r), h = hashOf(a);
    runs[name] = { frames: a.length / NUMS, sha256: h, first: Array.from(a.subarray(0, NUMS)), last: Array.from(a.subarray(a.length - NUMS)) };
    if (dump) fs.writeFileSync(path.join(dump, `${name}.f64`), Buffer.from(a.buffer));
    const same = old ? old.runs[name] && old.runs[name].sha256 === h : null; if (old && !same) bad++;
    console.log(`${name}: ${runs[name].frames} frames, ${h.slice(0, 16)}${old ? (same ? ' same' : ' DIFFERS') : ''} (${((Date.now() - t0) / 1000).toFixed(1)} s)`); }
  if (write) {
    const rec = { what: "42's camera every frame: cam (az, el, dist, ty) and eyeOf's eye as Float64, sha256 per run (tools/camera-record-42.mjs)", bars: BARS, jumps: JUMPS, presses: PRESSES, runs };
    fs.writeFileSync(RECORD, JSON.stringify(rec, null, 1) + '\n'); console.log(`written ${path.relative(ROOT, RECORD)}`); return 0;
  }
  console.log(bad ? `${bad} runs differ from the record` : 'every run the same as the record, to the bit'); return bad ? 1 : 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
