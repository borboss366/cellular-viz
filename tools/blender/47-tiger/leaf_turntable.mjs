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
//   the four shape keys on every leaf, one sheet <= 2048 px, every warm task <= 50 ms and the whole load <= 1,000 ms;
//   leaves.glb <= 6 MB and, with tiger.glb, the scene's files <= 12 MB (#638)
//   the sheet's layout (leaves.json's `sheet`) against the file: every UV inside it, green where the fronts point and
//   russet where a russet leaf points (v - 0.5)
//   the load: fetch and parse, the warm's tasks, as 47-tiger-leaves-glb.mjs reports them
//   per kind and key, how far the key moves the tip (a share of the leaf's length), from the file in three
//   per tile, the pixels that differ between Blender and three.js (the max channel difference > 24 of 255), and of
//   those how many lie on the outline, how many inside and in how many three.js is the darker; per kind, the bake
//   against stage 1's leaf (the accepted look)
//   --gpu: the GPU time of a frame at 47's render size (1280x720) from 47's camera with every leaf of 47's layout at
//   the density's most (one InstancedMesh a kind and size), the tiger at the drop place and the moon's shadow map;
//   then the leaves as 246 separate meshes; then without the leaves; then without the shadow map; each round 4 s warm-up then 10 s timed, --rounds rounds; the medians of p50 and p95. This Mac's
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
// #609's proposal for a leaf (two shells in the count) and its keys; one sheet for all; the texture and the load as the
// tiger's; a file at most 6 MB and a scene's files 12 MB (#638's docs/BLENDER_FILES.md)
export const LEAF_BUDGET = { front: 1500, deep: 400, keys: ['curl', 'droop', 'gust', 'push'], textures: 1, texturePx: BUDGET.texturePx,
  taskMs: BUDGET.taskMs, loadMs: BUDGET.loadMs, fileBytes: 6 * 1024 * 1024, sceneBytes: 12 * 1024 * 1024 };
const POSES = ['rest', 'push', 'gust', 'droop', 'curl', 'light'];
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  for (const f of [path.join(MODEL, 'leaves.glb'), path.join(MODEL, 'leaves.json'), path.join(LT, 'leafviews.json'), ...(GPU ? [path.join(MODEL, 'tiger.glb')] : [])])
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
    if (c.triangles !== J.triangles || c.vertices !== J.vertices || c.meshes !== J.nodes.length || c.textures.length !== J.textures.length) { console.error('three and leaves.json disagree'); bad++; }
    for (const [n, t] of Object.entries(J.nodeTriangles)) if (L0.tips[n]?.triangles !== t) { console.error(`${n}: three ${L0.tips[n]?.triangles}, leaves.json ${t}`); bad++; }
    const longest = Math.max(...loads.map(l => l.longestMs)), maxPx = Math.max(...J.textures.map(t => Math.max(...t.size)));
    const front = Math.max(...KINDS.map(k => J.nodeTriangles[`leaf_${k}`])), deep = Math.max(...KINDS.map(k => J.nodeTriangles[`leaf_${k}_light`]));
    // every leaf carries the four keys by name (not just a count)
    const keyed = Object.values(L0.tips).filter(t => JSON.stringify(Object.keys(t.keys).sort()) === JSON.stringify(LEAF_BUDGET.keys)).length;
    const whole = Math.max(...loads.map(l => l.ms)), TJ = path.join(MODEL, 'tiger.json');
    const sceneBytes = J.bytes + (fs.existsSync(TJ) ? JSON.parse(fs.readFileSync(TJ, 'utf8')).bytes : 0);
    // [row, shown, limit, ok]: ok from the exact value where the shown one is rounded (review 1)
    const rows = [['front leaf triangles (most)', front, LEAF_BUDGET.front, front <= LEAF_BUDGET.front], ['deep leaf triangles (most)', deep, LEAF_BUDGET.deep, deep <= LEAF_BUDGET.deep],
      ['leaves with the four keys', `${keyed} of ${J.nodes.length}`, J.nodes.length, keyed === J.nodes.length],
      ['sheets', J.textures.length, LEAF_BUDGET.textures, J.textures.length === LEAF_BUDGET.textures], ['texture px', maxPx, LEAF_BUDGET.texturePx, maxPx <= LEAF_BUDGET.texturePx],
      ['leaves.glb MB', +(J.bytes / 1048576).toFixed(2), LEAF_BUDGET.fileBytes / 1048576, J.bytes <= LEAF_BUDGET.fileBytes],
      [`the scene's files MB (leaves${fs.existsSync(TJ) ? ' and tiger' : ''})`, +(sceneBytes / 1048576).toFixed(2), LEAF_BUDGET.sceneBytes / 1048576, sceneBytes <= LEAF_BUDGET.sceneBytes],
      ['longest warm task ms', +longest.toFixed(1), LEAF_BUDGET.taskMs, longest <= LEAF_BUDGET.taskMs], ['whole load ms', +whole.toFixed(0), LEAF_BUDGET.loadMs, whole <= LEAF_BUDGET.loadMs]];
    for (const [k, v, lim, ok] of rows) { if (!ok) bad++; console.log(`budget ${ok ? 'ok  ' : 'OVER'} ${k}: ${v} (limit ${lim})`); }
    console.log(`load (${loads.length} pages): fetch and parse ${med(loads.map(l => l.loadMs)).toFixed(0)} ms (median), warm ${L0.tasks} tasks [${L0.steps.map((n, i) => `${n} ${med(loads.map(l => l.stepMs[i])).toFixed(1)}`).join(', ')} ms, medians], longest task ${Math.min(...loads.map(l => l.longestMs)).toFixed(1)}-${longest.toFixed(1)} ms, all ${med(loads.map(l => l.ms)).toFixed(0)} ms (median)`);
    for (const kind of KINDS) {
      const t = L0.tips[`leaf_${kind}`], tl = L0.tips[`leaf_${kind}_light`];
      console.log(`tip travel ${kind}: ${Object.entries(t.keys).map(([k, v]) => `${k} ${v}`).join(', ')} (light: ${Object.entries(tl.keys).map(([k, v]) => `${k} ${v}`).join(', ')})`);
    }
    // the sheet's layout against the file: every UV within it; green at the fronts' UVs, russet at v - 0.5
    const S = J.sheet, eps = 0.002;
    for (const [name, sh] of Object.entries(L0.sheet || {})) {
      const inside = sh.u[0] >= S.fronts.u[0] - eps && sh.u[1] <= S.fronts.u[1] + S.undersideDu + eps && sh.v[0] >= S.fronts.v[0] - eps && sh.v[1] <= S.fronts.v[1] + eps;
      const green = sh.own[1] > sh.own[0], russet = sh.russet[0] > sh.russet[1];
      if (!inside || !green || !russet) { console.error(`sheet ${name}: u ${sh.u}, v ${sh.v}, own ${sh.own}, russet ${sh.russet}: not as leaves.json says`); bad++; }
    }
    if (L0.sheet) console.log(`sheet: as leaves.json says on all ${Object.keys(L0.sheet).length} meshes (UVs in u ${S.fronts.u[0]}-${S.fronts.u[1] + S.undersideDu}, v ${S.fronts.v.join('-')}; green there, russet at v ${S.russetDv < 0 ? "-" : "+"} ${Math.abs(S.russetDv)}; mean rgb at the fronts ${Object.values(L0.sheet)[0].own}, at the russet ${Object.values(L0.sheet)[0].russet} for ${Object.keys(L0.sheet)[0]})`);
    for (const kind of KINDS) {
      const out = [];
      for (const pose of POSES) {
        const b = path.join(LT, `${pose}-${kind}.png`), t = path.join(LT, `three-${pose}-${kind}.png`);
        if (!fs.existsSync(b) || !fs.existsSync(t)) continue;
        const A = rgb(b), B = rgb(t), w = where(A, B, W, H);
        out.push(`${pose} ${w.outline + w.inside} (outline ${w.outline}, inside ${w.inside}, three darker in ${w.darker})`);
      }
      const s1 = path.join(LT, `stage1-${kind}.png`), r0 = path.join(LT, `rest-${kind}.png`);
      const bake = fs.existsSync(s1) && fs.existsSync(r0) ? differ(rgb(s1), rgb(r0)) : null;
      console.log(`pixels differ, Blender/three, ${kind}: ${out.join(', ')} (of ${W * H}); the bake against stage 1's leaf ${bake}`);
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
      const runs = [['the leaves instanced, the tiger, the shadow map', 'view=gpu'], ['the leaves as separate meshes, the tiger, the shadow map', 'view=gpu&instanced=0'],
        ['the tiger and the shadow map, no leaves', 'view=gpu&leaves=0'], ['the leaves instanced and the tiger, no shadow map', 'view=gpu&shadow=0']];
      const got = Object.fromEntries(runs.map(([l]) => [l, []]));
      for (let r = 1; r <= ROUNDS; r++) for (const [label, qs] of runs) {
        const page = await open(qs, 1280, 720); if (!page) continue;
        const field = await page.evaluate('window.__load && window.__load.field');
        await sleep(4000); const n0 = await page.evaluate('window.__gpu.ms.length'); await sleep(10000);
        const res = await page.evaluate(`(() => { const g = window.__gpu; if (!g.ext) return null; const m = g.ms.slice(${n0}).sort((a, b) => a - b); return { n: m.length, p50: m[m.length >> 1], p95: m[Math.floor(m.length * 0.95)] }; })()`);
        await page.close();
        if (!res || !res.n) { console.log('gpu: no timer query on this GPU'); bad++; continue; }
        got[label].push(res); console.log(`round ${r} ${label}${field ? ` (${field.leaves} leaves, ${field.front} front size, ${field.triangles} triangles, ${field.draws} draws)` : ''}: p50 ${res.p50.toFixed(3)} ms, p95 ${res.p95.toFixed(3)} ms (${res.n} frames)`);
      }
      for (const [label, rs] of Object.entries(got)) if (rs.length)
        console.log(`median of ${rs.length}, ${label}: p50 ${med(rs.map(x => x.p50)).toFixed(3)} ms, p95 ${med(rs.map(x => x.p95)).toFixed(3)} ms`);
    }
  } finally { await chrome.close(); srv.close(); }
  process.exit(bad ? 1 : 0);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e.message); process.exit(1); });
