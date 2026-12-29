#!/usr/bin/env node
// tools/blender/47-tiger/finish_clips.mjs: the finish's before and after (#682, #666), for the user's look: the Blender
// jungle (?jungle=glb) as main has it above, this checkout's below, at tools/tiger-strip-47.mjs's shots.
//   node tools/tiger-strip-47.mjs --clips          (in a checkout of main, then in this one)
//   node tools/blender/47-tiger/finish_clips.mjs --before <main's out/47-tiger-strip> [--after out/47-tiger-strip]
// Writes out/47-tiger/finish/ (never committed): <shot>.png (before above, after below), <shot>-zoom.png (the box round
// every pixel that moved by more than 4 of 255, before beside after, three times larger) and <shot>.mp4 (the two clips
// stacked, 960x1080, H.264). Prints per shot, from the pictures: the pixels that moved (by more than 4 and by more than
// 24 of 255 in a channel; turntable.mjs's differ for the latter), and before -> after the share of black (luma <= 8),
// the share in the tiger's orange (47's check's rule) and the mean luma of the darkest tenth (turntable.mjs's measure).
// Needs ffmpeg.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { rgb, differ, measure } from './turntable.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const BEFORE = opt('--before'), AFTER = opt('--after', path.join(ROOT, 'out/47-tiger-strip')), OUT = path.join(ROOT, 'out/47-tiger/finish');
const W = 960, H = 540, SHOTS = ['verse', 'build', 'drop', 'shake', 'look', 'nobeat', 'density0', 'density1', 'wind0', 'wind1'];
if (!BEFORE) { console.error('finish_clips: --before <main\'s out/47-tiger-strip> is needed'); process.exit(1); }
const ff = a => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);

fs.mkdirSync(OUT, { recursive: true });
for (const s of SHOTS) {
  const b = path.join(BEFORE, `${s}-glb.png`), a = path.join(AFTER, `${s}-glb.png`);
  if (!fs.existsSync(b) || !fs.existsSync(a)) { console.log(`${s}: not in both strips`); continue; }
  const B = rgb(b), A = rgb(a);
  let moved = 0, x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let i = 0, p = 0; i < B.length; i += 3, p++) {
    if (Math.max(Math.abs(B[i] - A[i]), Math.abs(B[i + 1] - A[i + 1]), Math.abs(B[i + 2] - A[i + 2])) <= 4) continue;
    moved++; const x = p % W, y = Math.floor(p / W); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const mb = measure(B), ma = measure(A), f = (k, d = 2) => `${mb[k].toFixed(d)} -> ${ma[k].toFixed(d)}`;
  ff(['-i', b, '-i', a, '-filter_complex', 'vstack', path.join(OUT, `${s}.png`)]);
  if (moved) {
    // the box, at least 160x90 and at most the frame, kept inside it
    const cw = Math.min(W, Math.max(160, x1 - x0 + 9)), ch = Math.min(H, Math.max(90, y1 - y0 + 9));
    const cx = Math.max(0, Math.min(W - cw, Math.round((x0 + x1 - cw) / 2))), cy = Math.max(0, Math.min(H - ch, Math.round((y0 + y1 - ch) / 2)));
    const c = `crop=${cw}:${ch}:${cx}:${cy},scale=${3 * cw}:${3 * ch}:flags=neighbor`;
    ff(['-i', b, '-i', a, '-filter_complex', `[0]${c}[x];[1]${c}[y];[x][y]hstack`, path.join(OUT, `${s}-zoom.png`)]);
  }
  const vb = path.join(BEFORE, `${s}-glb.mp4`), va = path.join(AFTER, `${s}-glb.mp4`);
  if (fs.existsSync(vb) && fs.existsSync(va)) ff(['-i', vb, '-i', va, '-filter_complex', 'vstack', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', '-movflags', '+faststart', path.join(OUT, `${s}.mp4`)]);
  console.log(`${s}: ${moved} px moved by > 4 (${differ(B, A)} by > 24) of ${W * H}${moved ? `, in x ${x0}-${x1}, y ${y0}-${y1}` : ''}; black ${f('black8')} %, orange ${f('orange')} %, darkest tenth ${f('dark10')}`);
}
console.log(`finish_clips: ${path.relative(ROOT, OUT)}`);
