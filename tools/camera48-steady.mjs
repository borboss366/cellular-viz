#!/usr/bin/env node
// tools/camera48-steady.mjs: 48 Carousel Cake's camera on a steady clock, this checkout's maths against a commit's
// (#622 stage 2: the camera moved onto camera-kit's cameraClock; on a steady clock its path must stay as it was).
// In node, no browser: both steppers run the same frames and the eye and the look's target are compared every frame.
//
//   node tools/camera48-steady.mjs [--ref origin/main] [--beats 1024]
//
// Runs: 60 and 120 Hz; 120 and 128 bpm; seeds 1 to 3; the lift and spin knobs at 0, 0.5 and 1, and one run with both
// swept (a slow sine each) so the glides are in it; a kick on every beat. Out: the largest distance between the two
// eyes (scene units; the eye is about 5.5 to 7.2 from the cake's axis) and between the two look targets, and the run
// and beat where the eye's was. Exit 0; 2 on bad arguments.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const REF = opt('--ref', 'origin/main'), BEATS = +opt('--beats', 1024);
if (!(BEATS > 0)) { console.error('usage: node tools/camera48-steady.mjs [--ref origin/main] [--beats 1024]'); process.exit(2); }

// the commit's maths in a temp folder beside a copy of its host/ (the maths imports ./host/camera-kit.js since #622)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'camera48-steady-'));
let OLD, NEW;
try {
  const show = f => execFileSync('git', ['-C', ROOT, 'show', `${REF}:experiments/${f}`]);
  fs.mkdirSync(path.join(tmp, 'host'));
  for (const f of ['host/camera-kit.js']) { try { fs.writeFileSync(path.join(tmp, f), show(f)); } catch { /* not at that commit */ } }
  fs.writeFileSync(path.join(tmp, 'math.mjs'), show('48-carousel-cake-math.mjs'));
  OLD = await import(pathToFileURL(path.join(tmp, 'math.mjs')).href);
  NEW = await import(pathToFileURL(path.join(ROOT, 'experiments', '48-carousel-cake-math.mjs')).href);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

const runs = [];
for (const hz of [60, 120]) for (const bpm of [120, 128]) for (const seed of [1, 2, 3]) {
  for (const lift of [0, 0.5, 1]) for (const spin of [0, 0.5, 1]) runs.push({ hz, bpm, seed, knobs: () => ({ lift, spin }), name: `lift ${lift} spin ${spin}` });
  runs.push({ hz, bpm, seed, knobs: b => ({ lift: 0.5 + 0.5 * Math.sin(b / 37), spin: 0.5 + 0.5 * Math.sin(b / 23) }), name: 'lift and spin swept' });
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
let worst = { eye: 0 }, worstLook = 0, frames = 0;
for (const r of runs) {
  const A = OLD.createStepper(), B = NEW.createStepper(); A.reset(r.seed); B.reset(r.seed);
  const N = Math.round(BEATS * 60 / r.bpm * r.hz);
  for (let f = 0; f <= N; f++) {
    const t = f / r.hz, beats = t * r.bpm / 60, prev = (f - 1) / r.hz * r.bpm / 60;
    const k = f > 0 && Math.floor(beats) > Math.floor(prev) ? [0] : [];
    const inp = { t, beats, bpm: r.bpm, now: t * 1000, kicks: k, beatWeight: 1, energy: { kick: 0, level: 0.5, bands: {} }, controls: { beatGain: 1, colour: 0.5, ...r.knobs(beats) } };
    const a = A.step(inp).cam, b = B.step(inp).cam;
    const d = dist(OLD.eyeOf(a), NEW.eyeOf(b)), dl = Math.abs(a[3] - b[3]);
    if (!(d <= worst.eye)) worst = { eye: d, run: `${r.hz} Hz, ${r.bpm} bpm, seed ${r.seed}, ${r.name}`, beat: beats };
    if (!(dl <= worstLook)) worstLook = dl;
    frames++;
  }
}
console.log(`camera48-steady: ${runs.length} runs, ${frames} frames, ${BEATS} beats each, against ${REF}`);
console.log(worst.eye === 0 && worstLook === 0 ? '  the eye and the look target identical in every frame, to the bit'
  : `  largest eye difference ${worst.eye.toExponential(2)} (${worst.run}, beat ${worst.beat?.toFixed(2)}); look target ${worstLook.toExponential(2)}`);
