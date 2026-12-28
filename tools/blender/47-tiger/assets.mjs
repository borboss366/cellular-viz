#!/usr/bin/env node
// tools/blender/47-tiger/assets.mjs: the scene's files from the factory's out/47-tiger/ into experiments/assets/47/,
// where ?jungle=glb reads them (stage 4, #609). The three models go through quantize.mjs (KHR_mesh_quantization); the
// backdrop, the sheets and the .json files are copied as they are, and each model's .json gets `quantized`: the file's
// bytes and sha256 as it is in the assets, the bytes before, and quantize.mjs's read-back errors. The test
// (tiger47-stage4.test.mjs) checks every file against its json.
//   node tools/blender/47-tiger/assets.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { quantize } from './quantize.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = path.join(REPO, 'out/47-tiger'), DEST = path.join(REPO, 'experiments/assets/47');
export const MODELS = ['tiger', 'leaves', 'jungle'], SHEET_FILES = ['drop.webp', 'mist.webp', 'breath.webp', 'spray.webp', 'sheets.json'];
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(DEST, { recursive: true });
  for (const m of MODELS) {
    const src = fs.readFileSync(path.join(OUT, 'model', `${m}.glb`)), r = quantize(src);
    fs.writeFileSync(path.join(DEST, `${m}.glb`), r.glb);
    const J = JSON.parse(fs.readFileSync(path.join(OUT, 'model', `${m}.json`), 'utf8'));
    J.quantized = { bytes: r.glb.length, sha256: sha(r.glb), before: { bytes: src.length, sha256: sha(src) }, script: 'tools/blender/47-tiger/quantize.mjs',
      maxErr: Object.fromEntries(Object.entries(r.report).map(([k, v]) => [k, +v.maxErr.toExponential(3)])) };
    fs.writeFileSync(path.join(DEST, `${m}.json`), JSON.stringify(J, null, 1) + '\n');
    console.log(`${m}.glb: ${src.length} -> ${r.glb.length} bytes; read back within ${Object.entries(J.quantized.maxErr).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  }
  fs.copyFileSync(path.join(OUT, 'model', 'backdrop.jpg'), path.join(DEST, 'backdrop.jpg'));
  for (const f of SHEET_FILES) fs.copyFileSync(path.join(OUT, 'sheets', f), path.join(DEST, f));
  console.log(`assets: ${fs.readdirSync(DEST).length} files in experiments/assets/47/`);
}
