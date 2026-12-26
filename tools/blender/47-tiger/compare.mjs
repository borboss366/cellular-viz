#!/usr/bin/env node
// 47 · stage 1's sheets and numbers (#609): each Blender still above today's 47 frame at the same moment, and the two
// silhouettes side by side; the share of black and of the tiger's orange in each picture, by the same rule as
// experiments/47-tiger-leaves-check.mjs (luma <= 8 and <= 20 of 255; orange r > 150, 70 < g < 170, b < 90).
//   node experiments/47-tiger-leaves-check.mjs --only still --out out/47-tiger/today --port <8791+>   today's frames
//   blender --background --factory-startup --python tools/blender/47-tiger/look.py                   the Blender ones
//   node tools/blender/47-tiger/compare.mjs                                                            sheets + numbers
// Out (never committed): out/47-tiger/sheets/{jungle,drop,look}.png (960x1080) and silhouettes.png (1920x540).
// Today's jungle with eyes is its held verse frame (still-2-verse): 47's held jungle (still-1) has no eyes open; the
// verse holds two pairs open, with a flank passing low. Needs ffmpeg.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = path.join(ROOT, 'out', '47-tiger'), LOOK = path.join(OUT, 'look'), TODAY = path.join(OUT, 'today'), SHEETS = path.join(OUT, 'sheets');
const PAIRS = [['jungle', 'still-2-verse'], ['drop', 'still-3-drop'], ['look', 'still-4-look']];

function shares(png) {
  const b = execFileSync('ffmpeg', ['-v', 'error', '-i', png, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 << 20 });
  let k8 = 0, k20 = 0, or = 0; const n = b.length / 3;
  for (let i = 0; i < b.length; i += 3) {
    const r = b[i], g = b[i + 1], bl = b[i + 2], y = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    if (y <= 8) k8++; if (y <= 20) k20++;
    if (r > 150 && g > 70 && g < 170 && bl < 90) or++;
  }
  return `black ${(100 * k8 / n).toFixed(1)} % (luma <= 8), ${(100 * k20 / n).toFixed(1)} % (<= 20); orange ${(100 * or / n).toFixed(1)} %`;
}

fs.mkdirSync(SHEETS, { recursive: true });
for (const [ph, today] of PAIRS) {
  const a = path.join(LOOK, `${ph}.png`), b = path.join(TODAY, `${today}.png`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', a, '-i', b, '-filter_complex', '[0]scale=960:540[a];[1]scale=960:540[b];[a][b]vstack', path.join(SHEETS, `${ph}.png`)]);
  console.log(`${ph}: Blender ${shares(a)}`);
  console.log(`${ph}: today (${today}) ${shares(b)}`);
}
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(LOOK, 'sil-side.png'), '-i', path.join(LOOK, 'sil-front.png'), '-filter_complex', 'hstack', path.join(SHEETS, 'silhouettes.png')]);
console.log(`sheets in ${path.relative(ROOT, SHEETS)}`);
