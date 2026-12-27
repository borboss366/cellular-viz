#!/usr/bin/env node
// tools/blender/47-tiger/leaf_turntable.mjs: stage 2b's leaves in three.js beside Blender (#609, the brief's "Stage 2"
// and section 3). After leaf_model.py, leaf_export.py and leaf_turn.py:
//   node tools/blender/47-tiger/leaf_turntable.mjs [--gpu] [--rounds 3] [--chrome <path>]
// Serves this checkout's experiments/, this folder and out/47-tiger/{model,leafturn}/ on a free 127.0.0.1 port (never
// the show's; turntable.mjs's serveFiles), opens leaf_turntable.html in a headless Chrome of its own:
//   out/47-tiger/leafturn/three-<pose>-<kind>.png   each leaf drawn by three.js from leaf_turn.py's camera
//   out/47-tiger/leafturn/sheet-look.png   one row a kind: stage 1's leaf in Blender (the accepted look), the file's front
//                                    size in Blender, in three.js, the light size in Blender, in three.js
//   out/47-tiger/leafturn/sheet-keys.png   one row a kind: each key (push, gust, droop, curl) in Blender, then three.js
// It prints, all from the files and the pages (nothing typed in):
//   the file: leaves.json's counts and three's own count of the loaded file (they must agree)
//   the budget (#609's proposal, assumed: #649): a front leaf <= 1,500 triangles and a deep one <= 400 (two shells),
//   four shape keys each, the texture <= 2048 px, every warm task <= 50 ms and the whole load <= 1,000 ms
//   the load: fetch and parse, the warm's tasks, as 47-tiger-leaves-glb.mjs reports them
//   per kind and key, how far the key moves the tip (a share of the leaf's length), from the file in three
//   per tile, the pixels that differ between Blender and three.js (the max channel difference > 24 of 255), and of
//   those how many lie on the outline
//   --gpu: the GPU time of a frame at 47's render size (1280x720) from 47's camera with every leaf of 47's layout at
//   the density's most, the tiger at the drop place and the moon's shadow map, then without the leaves, then without
//   the shadow map; each round 4 s warm-up then 10 s timed, --rounds rounds; the medians of p50 and p95. This Mac's
//   timer, not the box's: the box times the file in stage 4, when it comes to main.
// Exit 1 when a page fails, the counts disagree or the budget is broken. Needs ffmpeg.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CHROME, launchChrome } from '../../headless-lib.mjs';
import { BUDGET, rgb, differ, where, med, serveFiles, openTool } from './turntable.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../../..');
const MODEL = path.join(ROOT, 'out/47-tiger/model'), LT = path.join(ROOT, 'out/47-tiger/leafturn');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CHROME = opt('--chrome', DEFAULT_CHROME), GPU = args.includes('--gpu'), ROUNDS = Math.max(1, +opt('--rounds', '3') || 3);
// #609's proposal for a leaf (two shells in the count) and its keys; the texture and the load as the tiger's
export const LEAF_BUDGET = { front: 1500, deep: 400, keys: 4, texturePx: BUDGET.texturePx, taskMs: BUDGET.taskMs, loadMs: BUDGET.loadMs };
const POSES = ['rest', 'push', 'gust', 'droop', 'curl', 'light'];
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  for (const f of [path.join(MODEL, 'leaves.glb'), path.join(MODEL, 'leaves.json'), path.join(LT, 'leafviews.json')])
    if (!fs.existsSync(f)) throw new Error(`missing ${path.relative(ROOT, f)}: run leaf_model.py, leaf_export.py and leaf_turn.py first`);
  const J = JSON.parse(fs.readFileSync(path.join(MODEL, 'leaves.json'), 'utf8'));
  const V = JSON.parse(fs.readFileSync(path.join(LT, 'leafviews.json'), 'utf8')), [W, H] = V.size, KINDS = V.kinds;
  for (const f of fs.readdirSync(LT)) if (/^(three-|sheet-)/.test(f)) fs.rmSync(path.join(LT, f));
  const srv = await serveFiles([path.join(ROOT, 'experiments') + path.sep, HERE + path.sep, MODEL + path.sep, LT + path.sep]);
  const chrome = await launchChrome({ path: CHROME, prefix: 'tiger47-leaves-', name: '47-tiger leaf turntable' });
  let bad = 0;
  const open = async (qs, w, h) => { const p = await openTool(chrome, `${srv.base}/tools/blender/47-tiger/leaf_turntable.html?${qs}`, w, h); if (!p) bad++; return p; };
  const loads = [];
  try {
    for (const kind of KINDS) for (const pose of POSES) {
      const page = await open(`kind=${kind}&pose=${pose}`, W, H); if (!page) continue;
      loads.push(await page.evaluate('window.__load'));
      const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } }, page.sessionId);
      fs.writeFileSync(path.join(LT, `three-${pose}-${kind}.png`), Buffer.from(data, 'base64'));
      await page.close();
    }
    if (!loads.length) throw new Error('no leaf was drawn');
    const L0 = loads[0], c = L0.counts;
    console.log(`file: leaves.glb ${(J.bytes / 1048576).toFixed(2)} MB (image ${(J.byteParts.images / 1048576).toFixed(2)}, meshes ${(J.byteParts.meshes / 1048576).toFixed(2)}), ${J.triangles} triangles in ${J.nodes.length} nodes, ${J.vertices} vertices, keys ${J.shapeKeys.join(', ')}, attributes ${J.attributes.join(', ')}, texture ${J.textures.map(t => `${t.name} ${t.size.join('x')} ${(t.bytes / 1024).toFixed(0)} KB`).join(', ')}`);
    console.log(`three: ${c.triangles} triangles, ${c.vertices} vertices, ${c.meshes} meshes, ${c.materials} material, textures ${c.textures.map(t => `${t.name} ${t.size && t.size.join('x')}`).join(', ')}`);
    if (c.triangles !== J.triangles || c.vertices !== J.vertices || c.meshes !== J.nodes.length) { console.error('three and leaves.json disagree'); bad++; }
    for (const [n, t] of Object.entries(J.nodeTriangles)) if (L0.tips[n]?.triangles !== t) { console.error(`${n}: three ${L0.tips[n]?.triangles}, leaves.json ${t}`); bad++; }
    const longest = Math.max(...loads.map(l => l.longestMs)), maxPx = Math.max(...J.textures.map(t => Math.max(...t.size)));
    const front = Math.max(...KINDS.map(k => J.nodeTriangles[`leaf_${k}`])), deep = Math.max(...KINDS.map(k => J.nodeTriangles[`leaf_${k}_light`]));
    const keys = Math.min(...Object.values(L0.tips).map(t => Object.keys(t.keys).length));
    const rows = [['front leaf triangles (most)', front, LEAF_BUDGET.front], ['deep leaf triangles (most)', deep, LEAF_BUDGET.deep],
      ['shape keys per leaf', keys, LEAF_BUDGET.keys, keys === LEAF_BUDGET.keys], ['texture px', maxPx, LEAF_BUDGET.texturePx],
      ['longest warm task ms', +longest.toFixed(1), LEAF_BUDGET.taskMs], ['whole load ms', +Math.max(...loads.map(l => l.ms)).toFixed(0), LEAF_BUDGET.loadMs]];
    for (const [k, v, lim, exact] of rows) { const ok = exact ?? v <= lim; if (!ok) bad++; console.log(`budget ${ok ? 'ok  ' : 'OVER'} ${k}: ${v} (limit ${lim})`); }
    console.log(`load (${loads.length} pages): fetch and parse ${med(loads.map(l => l.loadMs)).toFixed(0)} ms (median), warm ${L0.tasks} tasks [${L0.steps.map((n, i) => `${n} ${med(loads.map(l => l.stepMs[i])).toFixed(1)}`).join(', ')} ms, medians], longest task ${Math.min(...loads.map(l => l.longestMs)).toFixed(1)}-${longest.toFixed(1)} ms, all ${med(loads.map(l => l.ms)).toFixed(0)} ms (median)`);
    for (const kind of KINDS) {
      const t = L0.tips[`leaf_${kind}`], tl = L0.tips[`leaf_${kind}_light`];
      console.log(`tip travel ${kind}: ${Object.entries(t.keys).map(([k, v]) => `${k} ${v}`).join(', ')} (light: ${Object.entries(tl.keys).map(([k, v]) => `${k} ${v}`).join(', ')})`);
    }
    const tiles = {};
    for (const kind of KINDS) {
      const out = [];
      for (const pose of POSES) {
        const b = path.join(LT, `${pose}-${kind}.png`), t = path.join(LT, `three-${pose}-${kind}.png`);
        if (!fs.existsSync(b) || !fs.existsSync(t)) continue;
        const A = rgb(b), B = rgb(t), w = where(A, B, W, H); tiles[`${pose}-${kind}`] = differ(A, B);
        out.push(`${pose} ${differ(A, B)} (outline ${w.outline})`);
      }
      console.log(`pixels differ, Blender/three, ${kind}: ${out.join(', ')} (of ${W * H})`);
    }
    const sheets = [];
    const stitch = (name, cols) => {
      const ins = KINDS.flatMap(k => cols.map(col => path.join(LT, col.replace('KIND', k))));
      if (bad || !ins.every(fs.existsSync)) return;
      const n = cols.length;
      const lay = KINDS.map((_, r) => `${cols.map((__, i) => `[${n * r + i}]`).join('')}hstack=inputs=${n}[r${r}]`).join(';') + ';' + KINDS.map((_, r) => `[r${r}]`).join('') + `vstack=inputs=${KINDS.length}`;
      execFileSync('ffmpeg', ['-v', 'error', '-y', ...ins.flatMap(i => ['-i', i]), '-filter_complex', lay, path.join(LT, `${name}.png`)]);
      sheets.push(`${name}.png`);
    };
    stitch('sheet-look', ['stage1-KIND.png', 'rest-KIND.png', 'three-rest-KIND.png', 'light-KIND.png', 'three-light-KIND.png']);
    stitch('sheet-keys', ['push', 'gust', 'droop', 'curl'].flatMap(k => [`${k}-KIND.png`, `three-${k}-KIND.png`]));
    console.log(sheets.length ? `sheets: ${path.relative(ROOT, LT)}/${sheets.join(', ')}` : 'sheets: none written');
    if (GPU) {
      const runs = [['the leaves, the tiger, the shadow map', 'view=gpu'], ['the tiger and the shadow map, no leaves', 'view=gpu&leaves=0'], ['the leaves and the tiger, no shadow map', 'view=gpu&shadow=0']];
      const got = Object.fromEntries(runs.map(([l]) => [l, []]));
      for (let r = 1; r <= ROUNDS; r++) for (const [label, qs] of runs) {
        const page = await open(qs, 1280, 720); if (!page) continue;
        const field = await page.evaluate('window.__load && window.__load.field');
        await sleep(4000); const n0 = await page.evaluate('window.__gpu.ms.length'); await sleep(10000);
        const res = await page.evaluate(`(() => { const g = window.__gpu; if (!g.ext) return null; const m = g.ms.slice(${n0}).sort((a, b) => a - b); return { n: m.length, p50: m[m.length >> 1], p95: m[Math.floor(m.length * 0.95)] }; })()`);
        await page.close();
        if (!res || !res.n) { console.log('gpu: no timer query on this GPU'); bad++; continue; }
        got[label].push(res); console.log(`round ${r} ${label}${field ? ` (${field.leaves} leaves, ${field.front} front size, ${field.triangles} triangles)` : ''}: p50 ${res.p50.toFixed(3)} ms, p95 ${res.p95.toFixed(3)} ms (${res.n} frames)`);
      }
      for (const [label, rs] of Object.entries(got)) if (rs.length)
        console.log(`median of ${rs.length}, ${label}: p50 ${med(rs.map(x => x.p50)).toFixed(3)} ms, p95 ${med(rs.map(x => x.p95)).toFixed(3)} ms`);
    }
  } finally { await chrome.close(); srv.close(); }
  process.exit(bad ? 1 : 0);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e.message); process.exit(1); });
