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
// --head <shot>:<x>,<y>,<w>,<h> (again for each shot): that box of the shot's frames as they move (the strip's PNGs, at
// the show's 960x540), three times larger, before above and after below, as <shot>-head.mp4, and per frame the pixels
// in the box that differ by more than 24 between the two (the whiskers', #682): their least, middle and most, and the
// middle of their change from one frame to the next (a shimmer shows as that change against the count).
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
const heads = args.flatMap((k, i) => (k === '--head' ? [args[i + 1]] : []));
for (const h of heads) {
  const [s, box] = h.split(':'), [x, y, w, hh] = box.split(',').map(Number), db = path.join(BEFORE, `${s}-glb`), da = path.join(AFTER, `${s}-glb`);
  const frames = fs.readdirSync(da).filter(f => f.endsWith('.png') && fs.existsSync(path.join(db, f))).sort();
  const counts = frames.map(f => { const B = rgb(path.join(db, f)), A = rgb(path.join(da, f)); let n = 0;
    for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + w; xx++) { const i = 3 * (yy * W + xx);
      if (Math.max(Math.abs(B[i] - A[i]), Math.abs(B[i + 1] - A[i + 1]), Math.abs(B[i + 2] - A[i + 2])) > 24) n++; }
    return n; });
  const med = a => a.slice().sort((p, q) => p - q)[Math.floor(a.length / 2)], step = counts.slice(1).map((c, i) => Math.abs(c - counts[i]));
  const c = `crop=${w}:${hh}:${x}:${y},scale=${3 * w}:${3 * hh}:flags=neighbor`, fps = 30;
  ff(['-framerate', `${fps}`, '-i', path.join(db, '%04d.png'), '-framerate', `${fps}`, '-i', path.join(da, '%04d.png'), '-filter_complex', `[0]${c}[p];[1]${c}[q];[p][q]vstack`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', '-movflags', '+faststart', path.join(OUT, `${s}-head.mp4`)]);
  console.log(`${s} head ${w}x${hh} at ${x},${y}, ${frames.length} frames: pixels differing by > 24 least ${Math.min(...counts)}, middle ${med(counts)}, most ${Math.max(...counts)}; frame to frame middle change ${med(step)}, most ${Math.max(...step)}`);
}
console.log(`finish_clips: ${path.relative(ROOT, OUT)}`);
