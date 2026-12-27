#!/usr/bin/env node
// tools/blender/47-tiger/frame.mjs: stage 2c's full frame standing still, three.js beside Blender (#609, the brief's
// "Stage 2"). After jungle_model.py, jungle_export.py and frame.py (and 2a's and 2b's files):
//   node experiments/47-tiger-leaves-check.mjs --only still --out out/47-tiger/today --port <8791+>   today's frames
//   node tools/blender/47-tiger/frame.mjs [--gpu] [--rounds 3] [--chrome <path>]
// Serves this checkout's experiments/, this folder and out/47-tiger/{model,frame}/ on a free 127.0.0.1 port (never the
// show's; turntable.mjs's serveFiles), opens frame.html in a headless Chrome of its own:
//   out/47-tiger/frame/three-<phase>.png, three-owl-<key>.png   what three.js draws, frame.py's views
//   out/47-tiger/frame/sheet-<phase>.png   2x2: Blender from the models | three.js; stage 1's still (the accepted look)
//                                          | today's frame (47 built in code)
//   out/47-tiger/frame/sheet-owl.png       the owl's keys (rest, blink, look_l, look_r): Blender above, three.js below
// It prints, all from the files and the pages (nothing typed in):
//   the file: jungle.json's counts and three's own count of the loaded jungle.glb (they must agree)
//   the budget (#609's proposal, assumed: #649): the whole frame at the density knob's most (246 leaves, the tiger, the
//   jungle's models) <= 300,000 triangles; the jungle's textures <= 2048 px; jungle.glb <= 6 MB and the scene's files
//   (tiger.glb, leaves.glb, jungle.glb, backdrop.jpg) <= 12 MB (#638); each file's warm tasks <= 50 ms; the whole load
//   (the three files and the backdrop, one after another) <= 1,000 ms
//   per frame: stage 1's measures (turntable.mjs's measure: black at luma <= 8 and <= 20, the orange share, the darkest
//   tenth's mean luma) for Blender's frame from the models, three's, stage 1's still and today's frame; the brief's
//   darkness rules on the jungle (black at luma <= 8 not under today's held jungle, still-1; the darkest tenth not
//   brighter than its) and the orange on the drop beside today's
//   per frame, the pixels that differ between Blender and three.js (the max channel difference > 24 of 255), how many
//   on an outline, inside, and three the darker; and how many differ between Blender's frame from the models and stage
//   1's still (what turning the parts into models moved)
//   per owl key, the pixels that differ between Blender and three.js
//   --gpu: the GPU time of a frame at 47's render size (1280x720) from 47's camera: the whole frame at the density's
//   most with the shadow map; without the backdrop and the jungle's models (2b's frame); without the shadow map; each
//   round 4 s warm-up then 10 s timed, --rounds rounds; the medians of p50 and p95. This Mac's timer, not the box's.
// Exit 1 when a page fails, the counts disagree, the budget or a darkness rule is broken. Needs ffmpeg.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CHROME, launchChrome } from '../../headless-lib.mjs';
import { BUDGET, rgb, differ, where, med, measure, serveFiles, openTool } from './turntable.mjs';
import { LEAF_BUDGET } from './leaf_turntable.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../../..');
const OUT = path.join(ROOT, 'out/47-tiger'), MODEL = path.join(OUT, 'model'), FR = path.join(OUT, 'frame');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CHROME = opt('--chrome', DEFAULT_CHROME), GPU = args.includes('--gpu'), ROUNDS = Math.max(1, +opt('--rounds', '3') || 3);
// #609's proposal (#649): the whole frame at density 1; a file and a scene's files as #638 (leaf_turntable.mjs's)
export const FRAME_BUDGET = { triangles: 300000, texturePx: BUDGET.texturePx, taskMs: BUDGET.taskMs, loadMs: BUDGET.loadMs,
  fileBytes: LEAF_BUDGET.fileBytes, sceneBytes: LEAF_BUDGET.sceneBytes };
const PHASES = [['jungle', 'still-1-jungle'], ['drop', 'still-3-drop']];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fmt = m => `black ${m.black8.toFixed(1)} % (<= 8), ${m.black20.toFixed(1)} % (<= 20); orange ${m.orange.toFixed(1)} %; darkest tenth ${m.dark10.toFixed(2)}`;

async function main() {
  const need = [['model/tiger.glb', 'model.py and export.py'], ['model/leaves.glb', 'leaf_model.py and leaf_export.py'], ['model/jungle.glb', 'jungle_model.py and jungle_export.py'],
    ['model/jungle.json', 'jungle_export.py'], ['frame/frame.json', 'frame.py'], ['frame/blender-jungle.png', 'frame.py'], ['today/still-1-jungle.png', '47-tiger-leaves-check.mjs --only still --out out/47-tiger/today'],
    ['look/jungle.png', 'look.py']];
  for (const [f, how] of need) if (!fs.existsSync(path.join(OUT, f))) throw new Error(`missing out/47-tiger/${f}: run ${how} first`);
  const J = JSON.parse(fs.readFileSync(path.join(MODEL, 'jungle.json'), 'utf8')), F = JSON.parse(fs.readFileSync(path.join(FR, 'frame.json'), 'utf8'));
  for (const f of fs.readdirSync(FR)) if (/^(three-|sheet-)/.test(f)) fs.rmSync(path.join(FR, f));
  const srv = await serveFiles([path.join(ROOT, 'experiments') + path.sep, HERE + path.sep, MODEL + path.sep, FR + path.sep]);
  const chrome = await launchChrome({ path: CHROME, prefix: 'tiger47-frame-', name: '47-tiger frame' });
  let bad = 0;
  const open = async (qs, w, h) => { const p = await openTool(chrome, `${srv.base}/tools/blender/47-tiger/frame.html?${qs}`, w, h); if (!p) bad++; return p; };
  const shot = async (page, w, h, file) => {
    const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: h, scale: 1 } }, page.sessionId);
    fs.writeFileSync(path.join(FR, file), Buffer.from(data, 'base64'));
  };
  const [W, H] = F.size, [OW, OH] = F.owl.size, loads = [];
  try {
    for (const [ph] of PHASES) {
      const page = await open(`phase=${ph}`, W, H); if (!page) continue;
      loads.push(await page.evaluate('window.__load')); await shot(page, W, H, `three-${ph}.png`); await page.close();
    }
    for (const key of F.owl.keys) {
      const page = await open(`view=owl&key=${key}`, OW, OH); if (!page) continue;
      await shot(page, OW, OH, `three-owl-${key}.png`); await page.close();
    }
    if (!loads.length) throw new Error('no frame was drawn');
    const L0 = loads[0], c = L0.loads.jungle.counts;
    console.log(`file: jungle.glb ${(J.bytes / 1048576).toFixed(2)} MB (images ${(J.byteParts.images / 1048576).toFixed(2)}, meshes ${(J.byteParts.meshes / 1048576).toFixed(2)}), ${J.triangles} triangles in ${J.nodes.length} nodes (${Object.entries(J.nodeTriangles).map(([k, v]) => `${k.replace('jungle_', '')} ${v}`).join(', ')}), ${J.vertices} vertices, materials ${J.materials.join(', ')}, keys ${J.shapeKeys.join(', ')}, textures ${J.textures.map(t => `${t.name} ${t.size.join('x')} ${(t.bytes / 1024).toFixed(0)} KB`).join(', ')}; backdrop.jpg ${J.backdrop.size.join('x')} ${(J.backdrop.bytes / 1024).toFixed(0)} KB`);
    console.log(`three: ${c.triangles} triangles, ${c.vertices} vertices, ${c.meshes} meshes, ${c.materials} materials, textures ${c.textures.map(t => `${t.name} ${t.size && t.size.join('x')}`).join(', ')}`);
    if (c.triangles !== J.triangles || c.vertices !== J.vertices || c.meshes !== J.nodes.length || c.textures.length !== J.textures.length) { console.error('three and jungle.json disagree'); bad++; }
    // the whole frame at the density's most, as the GPU page builds it (opened once here for its counts)
    const gp = await open('view=gpu', 1280, 720), G = gp ? await gp.evaluate('window.__load') : null; if (gp) await gp.close();
    const bytes = f => fs.statSync(path.join(MODEL, f)).size;
    const scene = bytes('tiger.glb') + bytes('leaves.glb') + bytes('jungle.glb') + bytes(J.backdrop.file);
    const maxPx = Math.max(...J.textures.map(t => Math.max(...t.size)), ...J.backdrop.size);
    const longest = Math.max(...loads.flatMap(l => ['tiger', 'leaves', 'jungle'].map(k => l.loads[k].longestMs)), ...loads.map(l => l.loads.backdrop.uploadMs));
    const whole = Math.max(...loads.map(l => l.wallMs));
    const tri = G ? G.frame.triangles : Infinity;
    const rows = [['the whole frame at density 1, triangles', tri, FRAME_BUDGET.triangles, tri <= FRAME_BUDGET.triangles],
      ['texture px (the jungle and the backdrop)', maxPx, FRAME_BUDGET.texturePx, maxPx <= FRAME_BUDGET.texturePx],
      ['jungle.glb MB', +(J.bytes / 1048576).toFixed(2), FRAME_BUDGET.fileBytes / 1048576, J.bytes <= FRAME_BUDGET.fileBytes],
      ["the scene's files MB (tiger, leaves, jungle, backdrop)", +(scene / 1048576).toFixed(2), FRAME_BUDGET.sceneBytes / 1048576, scene <= FRAME_BUDGET.sceneBytes],
      ['longest warm task ms (any file)', +longest.toFixed(1), FRAME_BUDGET.taskMs, longest <= FRAME_BUDGET.taskMs],
      ['whole load ms (three files and the backdrop)', whole, FRAME_BUDGET.loadMs, whole <= FRAME_BUDGET.loadMs]];
    for (const [k, v, lim, ok] of rows) { if (!ok) bad++; console.log(`budget ${ok ? 'ok  ' : 'OVER'} ${k}: ${v} (limit ${lim})`); }
    if (G) console.log(`the frame at density 1: ${G.frame.triangles} triangles in ${G.frame.draws} draws (${Object.entries(G.frame.parts).map(([k, v]) => `${k} ${v}`).join(', ')}); leaves ${G.field.leaves} in ${G.field.draws} draws`);
    console.log(`load (${loads.length} pages): ${['tiger', 'leaves', 'jungle'].map(k => `${k} fetch and parse ${med(loads.map(l => l.loads[k].loadMs)).toFixed(0)} ms, ${L0.loads[k].tasks} tasks, longest ${med(loads.map(l => l.loads[k].longestMs)).toFixed(1)} ms`).join('; ')}; backdrop upload ${med(loads.map(l => l.loads.backdrop.uploadMs)).toFixed(1)} ms; all ${med(loads.map(l => l.wallMs))} ms (medians)`);
    // stage 1's measures and the brief's darkness rules
    const today1 = measure(rgb(path.join(OUT, 'today/still-1-jungle.png')));
    for (const [ph, today] of PHASES) {
      const b = path.join(FR, `blender-${ph}.png`), t = path.join(FR, `three-${ph}.png`), s1 = path.join(OUT, `look/${ph}.png`), td = path.join(OUT, `today/${today}.png`);
      const M = { blender: measure(rgb(b)), three: measure(rgb(t)), stage1: measure(rgb(s1)), today: measure(rgb(td)) };
      for (const [k, m] of Object.entries(M)) console.log(`${ph}: ${k === 'blender' ? 'Blender from the models' : k === 'three' ? 'three.js' : k === 'stage1' ? "stage 1's still" : `today ${today}`} ${fmt(m)}`);
      if (ph === 'jungle') for (const k of ['blender', 'three']) {
        const r1 = M[k].black8 >= today1.black8, r2 = M[k].dark10 <= today1.dark10;
        if (!r1 || !r2) bad++;
        console.log(`darkness ${r1 && r2 ? 'ok  ' : 'BROKEN'} ${k}: black ${M[k].black8.toFixed(1)} % (not under today's ${today1.black8.toFixed(1)}), darkest tenth ${M[k].dark10.toFixed(2)} (not over today's ${today1.dark10.toFixed(2)})`);
      }
      const A = rgb(b), B = rgb(t), w = where(A, B, W, H);
      console.log(`pixels differ, ${ph}: Blender/three ${w.outline + w.inside} (outline ${w.outline}, inside ${w.inside}, three darker in ${w.darker}); Blender from the models/stage 1's still ${differ(rgb(s1), A)} (of ${W * H})`);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', b, '-i', t, '-i', s1, '-i', td, '-filter_complex', '[0]scale=960:540[a];[1]scale=960:540[b];[2]scale=960:540[c];[3]scale=960:540[d];[a][b]hstack[top];[c][d]hstack[bot];[top][bot]vstack', path.join(FR, `sheet-${ph}.png`)]);
    }
    const owl = F.owl.keys.map(k => `${k} ${differ(rgb(path.join(FR, `blender-owl-${k}.png`)), rgb(path.join(FR, `three-owl-${k}.png`)))}`);
    console.log(`pixels differ, the owl, Blender/three: ${owl.join(', ')} (of ${OW * OH})`);
    const n = F.owl.keys.length, ins = [...F.owl.keys.map(k => `blender-owl-${k}.png`), ...F.owl.keys.map(k => `three-owl-${k}.png`)].flatMap(f => ['-i', path.join(FR, f)]);
    execFileSync('ffmpeg', ['-v', 'error', '-y', ...ins, '-filter_complex', `${F.owl.keys.map((_, i) => `[${i}]`).join('')}hstack=inputs=${n}[a];${F.owl.keys.map((_, i) => `[${n + i}]`).join('')}hstack=inputs=${n}[b];[a][b]vstack`, path.join(FR, 'sheet-owl.png')]);
    console.log(`sheets: ${path.relative(ROOT, FR)}/sheet-jungle.png, sheet-drop.png, sheet-owl.png`);
    if (GPU) {
      const runs = [['the whole frame, the shadow map', 'view=gpu'], ["no backdrop or jungle models (2b's frame), the shadow map", 'view=gpu&jungle=0'], ['the whole frame, no shadow map', 'view=gpu&shadow=0']];
      const got = Object.fromEntries(runs.map(([l]) => [l, []]));
      for (let r = 1; r <= ROUNDS; r++) for (const [label, qs] of runs) {
        const page = await open(qs, 1280, 720); if (!page) continue;
        const fr = await page.evaluate('window.__load.frame');
        await sleep(4000); const n0 = await page.evaluate('window.__gpu.ms.length'); await sleep(10000);
        const res = await page.evaluate(`(() => { const g = window.__gpu; if (!g.ext) return null; const m = g.ms.slice(${n0}).sort((a, b) => a - b); return { n: m.length, p50: m[m.length >> 1], p95: m[Math.floor(m.length * 0.95)] }; })()`);
        await page.close();
        if (!res || !res.n) { console.log('gpu: no timer query on this GPU'); bad++; continue; }
        got[label].push(res); console.log(`round ${r} ${label} (${fr.triangles} triangles, ${fr.draws} draws): p50 ${res.p50.toFixed(3)} ms, p95 ${res.p95.toFixed(3)} ms (${res.n} frames)`);
      }
      for (const [label, rs] of Object.entries(got)) if (rs.length)
        console.log(`median of ${rs.length}, ${label}: p50 ${med(rs.map(x => x.p50)).toFixed(3)} ms, p95 ${med(rs.map(x => x.p95)).toFixed(3)} ms`);
    }
  } finally { await chrome.close(); srv.close(); }
  process.exit(bad ? 1 : 0);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e.message); process.exit(1); });
