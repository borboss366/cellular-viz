// 44's camera, every frame, as a record to prove a move by (docs/CELLULAR_VIZ_BRIEF_CAMERA_KIT.md, stage 1): the eye,
// the look, the up and the field of view of each frame of 64 bars, the three cameras by the three glides, with and
// without the box's two forced drops, at 60 and 120 Hz. A move of pure functions with their arithmetic in the same
// order changes no bit, so the record holds a sha256 of each run's Float64 numbers, not values within a tolerance.
// The runs are frameRunOf's in qa/runner/test/skate44.test.mjs: the song's clock at 120 bpm, and at the song's beats
// 74 and 175 the clock moved to the next drop (bar 12 of a section), as panic.js's forceDrop does on the box.
//
// One record a platform: V8's sin, cos, tan, exp, tanh, acos, asin, atan2, pow and log round differently on the Mac
// (darwin-arm64) and the box (linux-x64), by an ulp or so (sqrt, hypot, + and * agree), and 44's camera carries that
// from the first frames into differences up to 1.17 (hz120-camera0-glide1-nodrop, eye.z, frame 7121), so no tolerance
// both passes and proves a move. Each record is of main's 44, made on its platform (#625):
//   darwin-arm64  skate44-camera.json            the Mac, node v26.3.0, main c2a2377 (commit cd31294)
//   linux-x64     skate44-camera-linux-x64.json  the box's cv-runner, node v26.15.0, cd31294 (main's 44)
//
//   node tools/camera-record-44.mjs --write   records this platform's file in qa/runner/test/fixtures/frozen/
//   node tools/camera-record-44.mjs           compares against it; exit 1 on any run that differs
//   node tools/camera-record-44.mjs --dump <dir>   also writes each run's numbers (<dir>/<run>.f64) to find a moved one
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as M from '../experiments/44-skate-park-three-math.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PLATFORM = `${process.platform}-${process.arch}`;
const FILES = { 'darwin-arm64': 'skate44-camera.json', 'linux-x64': 'skate44-camera-linux-x64.json' };
// this platform's record; on one with no record, the darwin file name with the platform in it (made by --write only)
export const RECORD = path.join(ROOT, 'qa/runner/test/fixtures/frozen', FILES[PLATFORM] || `skate44-camera-${PLATFORM}.json`);
export const BARS = 64, DROPS = [74, 175], NUMS = 10;   // eye 3, look 3, up 3, fov

export const runsOf = () => { const runs = [];
  for (const hz of [60, 120]) for (const camera of [0, 0.5, 1]) for (const glide of [0, 0.5, 1]) for (const drops of [DROPS, []]) runs.push({ hz, camera, glide, drops });
  return runs; };
export const nameOf = r => `hz${r.hz}-camera${r.camera}-glide${r.glide}${r.drops.length ? '' : '-nodrop'}`;
const nextDrop = b => { const bars = b / 4, k = Math.floor(bars / M.SECTION), d = 12; return 4 * (bars - k * M.SECTION < d ? k * M.SECTION + d : (k + 1) * M.SECTION + d); };

// one run's numbers, frame after frame: eye, look, up, fov as the stepper returns them (nothing normalised)
export function runOf({ hz, camera, glide, drops }) {
  const s = M.createStepper(), n = BARS * 4 * hz / 2, out = new Float64Array((n + 1) * NUMS);
  let shift = 0, di = 0;
  for (let i = 0; i <= n; i++) { const song = i / (hz / 2);
    if (di < drops.length && song + shift >= drops[di]) { const b = song + shift; shift += nextDrop(b) - b; di++; }
    const c = s.step({ t: song / 2, beats: song + shift, controls: { beatGain: 1, camera, glide } }).cam;
    out.set([...c.eye, ...c.look, ...c.up, c.fov], i * NUMS); }
  return out;
}
export const hashOf = a => crypto.createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');

function main(argv) {
  const write = argv.includes('--write'), di = argv.indexOf('--dump'), dump = di >= 0 ? argv[di + 1] : null;
  if (dump) fs.mkdirSync(dump, { recursive: true });
  const old = !write && fs.existsSync(RECORD) ? JSON.parse(fs.readFileSync(RECORD, 'utf8')) : null;
  if (!write && !old) { console.error(`no record for ${PLATFORM} at ${path.relative(ROOT, RECORD)}: one is made on main's 44 with --write`); return 2; }
  const runs = {}; let bad = 0;
  for (const r of runsOf()) { const t0 = Date.now(), a = runOf(r), name = nameOf(r), h = hashOf(a);
    runs[name] = { frames: a.length / NUMS, sha256: h, first: Array.from(a.subarray(0, NUMS)), last: Array.from(a.subarray(a.length - NUMS)) };
    if (dump) fs.writeFileSync(path.join(dump, `${name}.f64`), Buffer.from(a.buffer));
    const same = old ? old.runs[name] && old.runs[name].sha256 === h : null; if (old && !same) bad++;
    console.log(`${name}: ${runs[name].frames} frames, ${h.slice(0, 16)}${old ? (same ? ' same' : ' DIFFERS') : ''} (${((Date.now() - t0) / 1000).toFixed(1)} s)`); }
  if (write) {
    const rec = { what: "44's camera every frame: eye, look, up, fov as Float64, sha256 per run (tools/camera-record-44.mjs)", bars: BARS, drops: DROPS, nums: ['eye', 'look', 'up', 'fov'], runs };
    fs.writeFileSync(RECORD, JSON.stringify(rec, null, 1) + '\n'); console.log(`written ${path.relative(ROOT, RECORD)}`); return 0;
  }
  console.log(bad ? `${bad} runs differ from the record` : 'every run the same as the record, to the bit'); return bad ? 1 : 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
