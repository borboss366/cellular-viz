#!/usr/bin/env node
// tools/black-share.mjs: how much of a still is black, for a scene's look loop (.claude/skills/webgl-scene/SKILL.md,
// section 3, "dark, never empty"). For each PNG or JPEG: the share of pixels at or below luma 8 of 255 (black, the
// strip's black rule), at or below 20 (near black), and the mean luma (Rec. 601, through ffmpeg's grey conversion).
// A number to put next to a still, not a gate.
//
//   node tools/black-share.mjs <image> [<image> ...]
//
// Needs ffmpeg.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function share(buf) {
  let black = 0, near = 0, sum = 0;
  for (const y of buf) { if (y <= 8) black++; if (y <= 20) near++; sum += y; }
  const n = buf.length || 1;
  return { black: 100 * black / n, near: 100 * near / n, mean: sum / n };
}
function main(argv) {
  const files = argv.slice(2);
  if (!files.length) { console.error('usage: node tools/black-share.mjs <image> [<image> ...]'); return 2; }
  let bad = 0;
  for (const f of files) {
    try {
      const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 28 });
      const s = share(buf);
      console.log(`${path.basename(f)}: black ${s.black.toFixed(1)} %, near black ${s.near.toFixed(1)} %, mean luma ${s.mean.toFixed(1)}`);
    } catch (e) { bad++; console.error(`${f}: ${e.message.split('\n')[0]}`); }
  }
  return bad ? 1 : 0;
}
// run only as a command: imported (for share), it reads no arguments and never exits
if (process.argv[1] && fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url))) process.exitCode = main(process.argv);
