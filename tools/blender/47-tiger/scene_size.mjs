#!/usr/bin/env node
// tools/blender/47-tiger/scene_size.mjs: 47's files against the scene's size, counted as the test set counts a PR
// (qa/runner/test-set.mjs: SIZE, MB as 10^6 bytes; every file under experiments/assets/ and tools/blender/). Since
// stage 4 the files are counted where the scene reads them, experiments/assets/47/ (made by assets.mjs from
// out/47-tiger/: the three models quantized with their .json, the backdrop, the four sheets with sheets.json), and
// tools/blender/47-tiger/ as git holds it (its files in the work tree, so a change not yet committed counts).
//   node tools/blender/47-tiger/scene_size.mjs
// Prints each part, the total, the headroom under SIZE.SCENE and the largest file against SIZE.FILE; exit 1 when over.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SIZE } from '../../../qa/runner/test-set.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const ASSETS = ['tiger.glb', 'tiger.json', 'leaves.glb', 'leaves.json', 'jungle.glb', 'jungle.json', 'backdrop.jpg',
  'drop.webp', 'mist.webp', 'breath.webp', 'spray.webp', 'sheets.json'];

/** → null when a file of experiments/assets/47/ is not there; else { assets: {file: bytes}, tools: bytes, total, headroom, largest } */
export function sceneSize(repo = REPO) {
  const out = path.join(repo, 'experiments/assets/47');
  if (!ASSETS.every(f => fs.existsSync(path.join(out, f)))) return null;
  const assets = Object.fromEntries(ASSETS.map(f => [f, fs.statSync(path.join(out, f)).size]));
  const tracked = execFileSync('git', ['ls-files', 'tools/blender/47-tiger'], { cwd: repo, encoding: 'utf8' }).split('\n').filter(Boolean);
  const tools = tracked.reduce((a, f) => a + (fs.existsSync(path.join(repo, f)) ? fs.statSync(path.join(repo, f)).size : 0), 0);
  const total = Object.values(assets).reduce((a, b) => a + b, 0) + tools;
  const [lf, lb] = Object.entries(assets).reduce((a, b) => (b[1] > a[1] ? b : a));
  return { assets, tools, toolFiles: tracked.length, total, headroom: SIZE.SCENE - total, largest: { file: lf, bytes: lb } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const s = sceneSize();
  if (!s) { console.log('scene_size: experiments/assets/47/ is not complete (node tools/blender/47-tiger/assets.mjs)'); process.exit(1); }
  const mb = n => (n / 1e6).toFixed(2);
  for (const [f, b] of Object.entries(s.assets)) console.log(`  ${f} ${b} bytes`);
  console.log(`  tools/blender/47-tiger/ (${s.toolFiles} files in git) ${s.tools} bytes`);
  console.log(`scene: ${s.total} bytes (${mb(s.total)} MB of ${mb(SIZE.SCENE)}), headroom ${s.headroom} bytes (${mb(s.headroom)} MB); the largest file ${s.largest.file} ${mb(s.largest.bytes)} MB of ${mb(SIZE.FILE)}`);
  if (s.headroom < 0 || s.largest.bytes > SIZE.FILE) process.exit(1);
}
