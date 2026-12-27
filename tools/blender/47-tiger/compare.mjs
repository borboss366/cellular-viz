#!/usr/bin/env node
// 47 · stage 1's sheets and numbers (#609). Needs ffmpeg and node; reads PNGs only (no Blender, no browser):
//   node experiments/47-tiger-leaves-check.mjs --only still --out out/47-tiger/today --port <8791+>   today's frames
//   blender --background --factory-startup --python tools/blender/47-tiger/build.py                  the factory
//   blender --background --factory-startup --python tools/blender/47-tiger/look.py                   the Blender stills
//   node tools/blender/47-tiger/compare.mjs [--before out/47-tiger/look-r0]                          sheets + numbers
// For every picture, Blender's and today's, it prints the share of black (luma <= 8 and <= 20 of 255), the share in
// the tiger's orange (r > 150, 70 < g < 170, b < 90), the rule of experiments/47-tiger-leaves-check.mjs (copied: that
// file stays closed to this task), and the mean luma of the frame's darkest tenth (the brief's "the blacks are not
// lifted"). With --before, the same numbers for an earlier set of Blender stills. For each Blender still it also
// splits the darkest tenth by part, from the marked copy (each pixel goes to the nearest mark colour; black is the
// empty world), and it prints the backdrop picture's own share at luma <= 8 (out/47-tiger/backdrop.png, and the
// --before set's backdrop.png beside it if there is one), and how much of the backdrop each still shows with its
// mean luma (the --before set's too, through the same marks). With --before it also prints how far each picture
// moved, pixel by pixel, against that set. Every share uses the one luma rule, BT.709, as 47's check does.
// Sheets (never committed), out/47-tiger/sheets/: {jungle,drop,look}.png, 1920x1080: the Blender still top left, its
// marked copy top right (look.py's marked-<phase>.png laid half over the still: blue the backdrop, this very picture;
// green leaves, orange tiger, magenta watchers, yellow trunks, vines and ground, drawn live by three.js), today's
// frame bottom left, and bottom right the marks' colours as swatches in that order. silhouettes.png, 1920x540.
// Today's jungle with eyes is its held verse frame (still-2-verse): 47's held jungle (still-1) has no eyes open; the
// verse holds two pairs open, with a flank passing low. The brief's darkness rules are judged on still-1.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = path.join(ROOT, 'out', '47-tiger'), LOOK = path.join(OUT, 'look'), TODAY = path.join(OUT, 'today'), SHEETS = path.join(OUT, 'sheets');
const args = process.argv.slice(2), bi = args.indexOf('--before'), BEFORE = bi >= 0 ? path.resolve(args[bi + 1]) : null;
const PAIRS = [['jungle', 'still-2-verse'], ['drop', 'still-3-drop'], ['look', 'still-4-look']];
// look.py's MARKS (linear, copied), and as Blender writes them (sRGB, the Standard view)
const MARKS = { backdrop: [0.05, 0.25, 1.0], leaves: [0.1, 0.9, 0.15], tiger: [1.0, 0.35, 0.0], watchers: [1.0, 0.0, 0.8], forest: [1.0, 0.9, 0.1] };
const srgb = v => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
const MARK_RGB = Object.fromEntries([...Object.entries(MARKS).map(([k, c]) => [k, c.map(srgb)]), ['world', [0, 0, 0]]]);
const SWATCHES = Object.keys(MARKS).map(k => '0x' + MARK_RGB[k].map(v => v.toString(16).padStart(2, '0')).join(''));

const rgb = png => execFileSync('ffmpeg', ['-v', 'error', '-i', png, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 << 20 });
function measure(png) {
  const b = rgb(png);
  const n = b.length / 3;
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
// which part a marked-copy pixel belongs to: the nearest mark colour (black is the empty world)
function partAt(m, j) {
  const r = m[3 * j], g = m[3 * j + 1], bl = m[3 * j + 2];
  let best = null, bd = Infinity;
  for (const [k, c] of Object.entries(MARK_RGB)) { const d = (r - c[0]) ** 2 + (g - c[1]) ** 2 + (bl - c[2]) ** 2; if (d < bd) { bd = d; best = k; } }
  return best;
}
// the darkest tenth split by part: each part's share of those pixels and their mean luma
function darkParts(png, marked) {
  const a = rgb(png), m = rgb(marked), n = a.length / 3, idx = new Uint32Array(n), lum = new Float32Array(n);
  for (let j = 0; j < n; j++) { idx[j] = j; lum[j] = 0.2126 * a[3 * j] + 0.7152 * a[3 * j + 1] + 0.0722 * a[3 * j + 2]; }
  idx.sort((x, y) => lum[x] - lum[y]);
  const tenth = Math.floor(n / 10), count = {}, sum = {};
  for (let q = 0; q < tenth; q++) {
    const j = idx[q], best = partAt(m, j);
    count[best] = (count[best] || 0) + 1; sum[best] = (sum[best] || 0) + lum[j];
  }
  return Object.keys(count).sort((x, y) => count[y] - count[x]).map(k => `${k} ${(100 * count[k] / tenth).toFixed(0)} % at ${(sum[k] / count[k]).toFixed(1)}`).join(', ');
}
// the backdrop as seen in a still: its share of the frame (by the marked copy) and its mean luma (mostly black; the
// shafts raise it). A top percentile is no use here: the marked copy's leaf edges (EEVEE) and the still's (Cycles)
// differ by a pixel, so bright leaf edges land in it.
function backdropSeen(png, marked) {
  const a = rgb(png), m = rgb(marked), n = a.length / 3, ys = [];
  for (let j = 0; j < n; j++) {
    if (partAt(m, j) === 'backdrop') ys.push(0.2126 * a[3 * j] + 0.7152 * a[3 * j + 1] + 0.0722 * a[3 * j + 2]);
  }
  const mean = ys.reduce((x, y) => x + y, 0) / Math.max(ys.length, 1);
  return `${(100 * ys.length / n).toFixed(1)} % of the frame, mean luma ${mean.toFixed(2)}`;
}
// how far two renders of one picture differ, pixel by pixel: pixels that differ at all, the mean and the largest
// difference (levels of 255, the largest channel). Cycles on Metal does not repeat itself exactly from run to run
// (one .blend, one seed), so "the same picture" means differences of that size.
function pixDiff(p, q) {
  const a = rgb(p), b = rgb(q), n = a.length / 3;
  let k = 0, mx = 0, s = 0;
  for (let j = 0; j < n; j++) {
    let d = 0; for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(a[3 * j + c] - b[3 * j + c]));
    if (d) k++; mx = Math.max(mx, d); s += d;
  }
  return `${k} px differ (${(100 * k / n).toFixed(3)} %), mean ${(s / n).toFixed(4)}, max ${mx}; decoded-pixel SHA-256 ${pixSha(a)} -> ${pixSha(b)}`;
}
// the SHA-256 of a picture's decoded pixels (first 16 hex): a PNG's own hash changes with every render, as Blender
// writes the date into it
const pixSha = buf => createHash('sha256').update(buf).digest('hex').slice(0, 16);
// an earlier set's picture against this one, if that set has it (the first set has no marked copies)
const diffBefore = (label, f) => {
  const p = path.join(BEFORE, f);
  console.log(`${label}${f} against the before set: ${fs.existsSync(p) ? pixDiff(p, path.join(LOOK, f)) : 'not in that set'}`);
};
const black8 = png => measure(png).black8.toFixed(1);   // the one luma rule (BT.709) for every share
const fmt = m => `black ${m.black8.toFixed(1)} % (<= 8), ${m.black20.toFixed(1)} % (<= 20); orange ${m.orange.toFixed(1)} %; darkest tenth ${m.dark10.toFixed(2)}`;

fs.mkdirSync(SHEETS, { recursive: true });
const bdBefore = BEFORE && path.join(path.dirname(BEFORE), path.basename(BEFORE).replace(/^look/, 'backdrop') + '.png');
if (bdBefore && fs.existsSync(bdBefore)) console.log(`backdrop.png against ${path.basename(bdBefore)}: ${pixDiff(bdBefore, path.join(OUT, 'backdrop.png'))}`);
console.log(`backdrop.png: ${black8(path.join(OUT, 'backdrop.png'))} % at luma <= 8` + (bdBefore && fs.existsSync(bdBefore) ? ` (before, ${path.basename(bdBefore)}: ${black8(bdBefore)} %)` : ''));
console.log(`today still-1-jungle (held jungle, the darkness rules' frame): ${fmt(measure(path.join(TODAY, 'still-1-jungle.png')))}`);
for (const [ph, today] of PAIRS) {
  const a = path.join(LOOK, `${ph}.png`), b = path.join(TODAY, `${today}.png`), m = path.join(LOOK, `marked-${ph}.png`);
  if (BEFORE) console.log(`${ph}: Blender before ${fmt(measure(path.join(BEFORE, `${ph}.png`)))}`);
  console.log(`${ph}: Blender ${fmt(measure(a))}`);
  console.log(`${ph}: Blender darkest tenth by part (marked-${ph}.png): ${darkParts(a, m)}`);
  if (BEFORE) for (const f of [`${ph}.png`, `marked-${ph}.png`]) diffBefore(`${ph}: `, f);
  if (BEFORE) console.log(`${ph}: Blender before backdrop seen (same marks): ${backdropSeen(path.join(BEFORE, `${ph}.png`), m)}`);
  console.log(`${ph}: Blender backdrop seen: ${backdropSeen(a, m)}`);
  console.log(`${ph}: today ${today} ${fmt(measure(b))}`);
  const sw = SWATCHES.map((c, k) => `drawbox=x=${120 + 150 * k}:y=220:w=100:h=100:color=${c}:t=fill`).join(',');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', a, '-i', m, '-i', b, '-filter_complex',
    `[0]scale=960:540,split[a][a2];[1]scale=960:540[m];[a2][m]blend=all_expr='A*0.45+B*0.55'[mk];[2]scale=960:540[t];` +
    `color=c=black:s=960x540,${sw}[key];[a][mk]hstack[top];[t][key]hstack[bot];[top][bot]vstack`, '-frames:v', '1', path.join(SHEETS, `${ph}.png`)]);
}
if (BEFORE) for (const f of ['sil-side.png', 'sil-front.png']) diffBefore('', f);
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(LOOK, 'sil-side.png'), '-i', path.join(LOOK, 'sil-front.png'), '-filter_complex', 'hstack', path.join(SHEETS, 'silhouettes.png')]);
console.log(`sheets in ${path.relative(ROOT, SHEETS)}`);
