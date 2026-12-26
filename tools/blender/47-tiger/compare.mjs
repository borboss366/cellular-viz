#!/usr/bin/env node
// 47 · stage 1's sheets and numbers (#609). Needs ffmpeg and node; reads PNGs only (no Blender, no browser):
//   node experiments/47-tiger-leaves-check.mjs --only still --out out/47-tiger/today --port <8791+>   today's frames
//   blender --background --factory-startup --python tools/blender/47-tiger/build.py                  the factory
//   blender --background --factory-startup --python tools/blender/47-tiger/look.py                   the Blender stills
//   node tools/blender/47-tiger/compare.mjs [--before out/47-tiger/look-r0]                          sheets + numbers
// For every picture, Blender's and today's, it prints the share of black (luma <= 8 and <= 20 of 255), the share in
// the tiger's orange (r > 150, 70 < g < 170, b < 90), the rule of experiments/47-tiger-leaves-check.mjs (copied: that
// file stays closed to this task), and the mean luma of the frame's darkest tenth (the brief's "the blacks are not
// lifted"). With --before, the same numbers for an earlier set of Blender stills.
// Sheets (never committed), out/47-tiger/sheets/: {jungle,drop,look}.png, 1920x1080: the Blender still top left, its
// marked copy top right (look.py's marked-<phase>.png laid half over the still: blue the backdrop, this very picture;
// green leaves, orange tiger, magenta watchers, yellow trunks, vines and ground, drawn live by three.js), today's
// frame bottom left, and bottom right the marks' colours as swatches in that order. silhouettes.png, 1920x540.
// Today's jungle with eyes is its held verse frame (still-2-verse): 47's held jungle (still-1) has no eyes open; the
// verse holds two pairs open, with a flank passing low. The brief's darkness rules are judged on still-1.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = path.join(ROOT, 'out', '47-tiger'), LOOK = path.join(OUT, 'look'), TODAY = path.join(OUT, 'today'), SHEETS = path.join(OUT, 'sheets');
const args = process.argv.slice(2), bi = args.indexOf('--before'), BEFORE = bi >= 0 ? path.resolve(args[bi + 1]) : null;
const PAIRS = [['jungle', 'still-2-verse'], ['drop', 'still-3-drop'], ['look', 'still-4-look']];
const SWATCHES = ['0x0d40ff', '0x1ae626', '0xff5900', '0xff00cc', '0xffe61a'];

function measure(png) {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', png, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 << 20 });
  const n = b.length / 3, hist = new Float64Array(256);
  let k8 = 0, k20 = 0, or = 0, sum = 0;
  const lum = new Float32Array(n);
  for (let i = 0, j = 0; i < b.length; i += 3, j++) {
    const r = b[i], g = b[i + 1], bl = b[i + 2], y = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    lum[j] = y; if (y <= 8) k8++; if (y <= 20) k20++;
    if (r > 150 && g > 70 && g < 170 && bl < 90) or++;
  }
  lum.sort();
  const tenth = Math.floor(n / 10);
  for (let j = 0; j < tenth; j++) sum += lum[j];
  return { black8: 100 * k8 / n, black20: 100 * k20 / n, orange: 100 * or / n, dark10: sum / tenth };
}
const fmt = m => `black ${m.black8.toFixed(1)} % (<= 8), ${m.black20.toFixed(1)} % (<= 20); orange ${m.orange.toFixed(1)} %; darkest tenth ${m.dark10.toFixed(2)}`;

fs.mkdirSync(SHEETS, { recursive: true });
console.log(`today still-1-jungle (held jungle, the darkness rules' frame): ${fmt(measure(path.join(TODAY, 'still-1-jungle.png')))}`);
for (const [ph, today] of PAIRS) {
  const a = path.join(LOOK, `${ph}.png`), b = path.join(TODAY, `${today}.png`), m = path.join(LOOK, `marked-${ph}.png`);
  if (BEFORE) console.log(`${ph}: Blender before ${fmt(measure(path.join(BEFORE, `${ph}.png`)))}`);
  console.log(`${ph}: Blender ${fmt(measure(a))}`);
  console.log(`${ph}: today ${today} ${fmt(measure(b))}`);
  const sw = SWATCHES.map((c, k) => `drawbox=x=${120 + 150 * k}:y=220:w=100:h=100:color=${c}:t=fill`).join(',');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', a, '-i', m, '-i', b, '-filter_complex',
    `[0]scale=960:540,split[a][a2];[1]scale=960:540[m];[a2][m]blend=all_expr='A*0.45+B*0.55'[mk];[2]scale=960:540[t];` +
    `color=c=black:s=960x540,${sw}[key];[a][mk]hstack[top];[t][key]hstack[bot];[top][bot]vstack`, '-frames:v', '1', path.join(SHEETS, `${ph}.png`)]);
}
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(LOOK, 'sil-side.png'), '-i', path.join(LOOK, 'sil-front.png'), '-filter_complex', 'hstack', path.join(SHEETS, 'silhouettes.png')]);
console.log(`sheets in ${path.relative(ROOT, SHEETS)}`);
