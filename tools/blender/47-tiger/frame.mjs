#!/usr/bin/env node
// tools/blender/47-tiger/frame.mjs: stage 2c's full frame standing still, three.js beside Blender (#609, the brief's
// "Stage 2"). After jungle_model.py, jungle_export.py and frame.py (and 2a's and 2b's files):
//   node experiments/47-tiger-leaves-check.mjs --only still --out out/47-tiger/today --port <8791+>   today's frames
//   node tools/blender/47-tiger/frame.mjs [--gpu] [--rounds 3] [--chrome <path>]
// Serves this checkout's experiments/, this folder and out/47-tiger/{model,frame}/ on a free 127.0.0.1 port (never the
// show's; turntable.mjs's serveFiles), opens frame.html in a headless Chrome of its own:
//   out/47-tiger/frame/three-<phase>.png, three-owl-<key>.png   what three.js draws, frame.py's views
//   out/47-tiger/frame/three-<phase>-noshadow.png   the same without the shadow map (why the pictures differ)
//   out/47-tiger/frame/sheet-<phase>.png   2x2: Blender from the models | three.js; stage 1's still (the accepted look)
//                                          | today's frame (47 built in code)
//   out/47-tiger/frame/sheet-owl.png       the owl's keys (rest, blink_half, blink, look_l, look_r): Blender above,
//                                          three.js below. No sheet is written when any check fails
// It prints, all from the files and the pages (nothing typed in):
//   the file: jungle.json's counts and three's own count of the loaded jungle.glb (they must agree)
//   the budget (#609's proposal, assumed: #649): the whole frame at the density knob's most (246 leaves, the tiger, the
//   jungle's models) <= 300,000 triangles; the jungle's textures <= 2048 px; jungle.glb <= 6 MB and the scene's files
//   (tiger.glb, leaves.glb, jungle.glb, backdrop.jpg) <= 12 MB (#638); every task of the load <= 50 ms, on every page
//   (the stills and the 246-leaf frame): each file's, the backdrop's upload, the frame's own warm-up (frame.html) and
//   the first visible frame; the whole load (the files, the backdrop, the warm-up to its hidden frame) <= 1,000 ms
//   per frame: stage 1's measures (turntable.mjs's measure: black at luma <= 8 and <= 20, the orange share, the darkest
//   tenth's mean luma) for Blender's frame from the models, three's, stage 1's still and today's frame; the brief's
//   darkness rules on the jungle (black at luma <= 8 not under today's held jungle, still-1; the darkest tenth not
//   brighter than its) and the orange on the drop beside today's
//   per frame, the pixels that differ between Blender and three.js (the max channel difference > 24 of 255), how many
//   on an outline, inside, and three the darker; and how many differ between Blender's frame from the models and stage
//   1's still (what turning the parts into models moved)
//   why they differ (why()): those pixels by part and where, against Blender as rendered, Blender with no bounce or
//   glow lighting (direct), Blender with no specular (nospec), and three.js without its shadow map against direct
//   per owl key, the pixels that differ between Blender and three.js
//   --loads N: the load alone, N times in a Chrome of its own each (loadRuns): the longest task per page, which, the
//   Mac's load average; its distribution, and every page over the 50 ms mark (exit 1 if any)
//   --gpu: the GPU time of a frame at 47's render size (1280x720) from 47's camera: the whole frame at the density's
//   most with the shadow map; without the backdrop and the jungle's models (2b's frame); without the shadow map; each
//   round 4 s warm-up then 10 s timed, --rounds rounds; the medians of p50 and p95. This Mac's timer, not the box's.
// Exit 1 when a page fails (then no measures or sheets), the counts disagree, the budget or a darkness rule is broken. Needs ffmpeg.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CHROME, launchChrome } from '../../headless-lib.mjs';
import { BUDGET, rgb, differ, where, classes, DIFF, med, measure, serveFiles, openTool, gpuRounds } from './turntable.mjs';
import { LEAF_BUDGET } from './leaf_turntable.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../../..');
const OUT = path.join(ROOT, 'out/47-tiger'), MODEL = path.join(OUT, 'model'), FR = path.join(OUT, 'frame');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CHROME = opt('--chrome', DEFAULT_CHROME), GPU = args.includes('--gpu'), ROUNDS = Math.max(1, +opt('--rounds', '3') || 3);
const LOADS = Math.max(0, +opt('--loads', '0') || 0);
// #609's proposal (#649): the whole frame at density 1; a file and a scene's files as #638 (leaf_turntable.mjs's)
export const FRAME_BUDGET = { triangles: 300000, texturePx: BUDGET.texturePx, taskMs: BUDGET.taskMs, loadMs: BUDGET.loadMs,
  fileBytes: LEAF_BUDGET.fileBytes, sceneBytes: LEAF_BUDGET.sceneBytes };
const PHASES = [['jungle', 'still-1-jungle'], ['drop', 'still-3-drop']];
const fmt = m => `black ${m.black8.toFixed(1)} % (<= 8), ${m.black20.toFixed(1)} % (<= 20); orange ${m.orange.toFixed(1)} %; darkest tenth ${m.dark10.toFixed(2)}`;

// every task of one page's load, [ms, name]: each file's (loadTiger's steps), the backdrop's upload, the frame's own
// warm-up, the first visible frame
const tasksOf = (l, page) => [...['tiger', 'leaves', 'jungle', 'frame'].filter(k => l.loads[k]).flatMap(k => l.loads[k].steps.map((n, j) => [l.loads[k].stepMs[j], `${page}, ${k}: ${n}`])),
  ...(l.loads.backdrop ? [[l.loads.backdrop.uploadMs, `${page}, backdrop upload`]] : []), ...(l.firstMs != null ? [[l.firstMs, `${page}, first visible frame`]] : [])];

// --loads N (review 2: the 50 ms mark, one run read 62.9 ms once): N rounds, each in a Chrome of its own (cold, as
// frame.mjs's first page), the jungle, the drop and the 246-leaf frame loaded; per page its longest task and which, and
// the Mac's load average (os.loadavg, 1 min) when it loaded; then the distribution of the longest tasks per page, which
// tasks were longest how often, and every page over the mark. No pictures, nothing written.
async function loadRuns(n) {
  process.setMaxListeners(n + 10);   // a Chrome a round, each with its exit listeners (headless-lib)
  const srv = await serveFiles([path.join(ROOT, 'experiments') + path.sep, HERE + path.sep, MODEL + path.sep, FR + path.sep]);
  const rows = []; let bad = 0;
  try {
    for (let r = 1; r <= n; r++) {
      const chrome = await launchChrome({ path: CHROME, prefix: 'tiger47-loads-', name: '47-tiger loads' });
      try {
        for (const [page, qs, w, h] of [['jungle', 'phase=jungle', 960, 540], ['drop', 'phase=drop', 960, 540], ['246-leaf frame', 'view=gpu', 1280, 720]]) {
          const load = os.loadavg()[0];
          const p = await openTool(chrome, `${srv.base}/tools/blender/47-tiger/frame.html?${qs}`, w, h); if (!p) { bad++; continue; }
          const L = await p.evaluate('window.__load'); await p.close();
          const [ms, name] = tasksOf(L, page).sort((x, y) => y[0] - x[0])[0];
          rows.push({ r, page, ms, name, load, wall: L.wallMs });
          console.log(`load round ${r}, ${page}: longest ${ms} ms (${name}), whole ${L.wallMs} ms, Mac load ${load.toFixed(2)}`);
        }
      } finally { await chrome.close(); }
    }
  } finally { srv.close(); }
  const q = (a, f) => { const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(f * b.length))]; };
  for (const page of [...new Set(rows.map(x => x.page))]) {
    const m = rows.filter(x => x.page === page).map(x => x.ms);
    console.log(`loads, ${page}: ${m.length} pages, longest task min ${Math.min(...m)} / median ${q(m, 0.5)} / p90 ${q(m, 0.9)} / max ${Math.max(...m)} ms`);
  }
  const by = {}; for (const x of rows) { const k = x.name.split(', ').slice(1).join(', '); by[k] = (by[k] || 0) + 1; }
  console.log(`loads, which task was longest: ${Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  const over = rows.filter(x => x.ms > FRAME_BUDGET.taskMs);
  console.log(`loads: ${over.length} of ${rows.length} pages over ${FRAME_BUDGET.taskMs} ms${over.map(x => `; round ${x.r} ${x.page} ${x.ms} ms (${x.name}, Mac load ${x.load.toFixed(2)})`).join('')}`);
  const loads = rows.map(x => x.load);
  console.log(`loads, the Mac's load average: min ${Math.min(...loads).toFixed(2)} / max ${Math.max(...loads).toFixed(2)}`);
  process.exit(bad || over.length ? 1 : 0);
}

async function main() {
  if (LOADS) return loadRuns(LOADS);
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
      // without the shadow map too: the shadows' share of the differences (why, below)
      const ns = await open(`phase=${ph}&shadow=0`, W, H); if (!ns) continue;
      await shot(ns, W, H, `three-${ph}-noshadow.png`); await ns.close();
    }
    for (const key of F.owl.keys) {
      const page = await open(`view=owl&key=${key}`, OW, OH); if (!page) continue;
      await shot(page, OW, OH, `three-owl-${key}.png`); await page.close();
    }
    // a failed page leaves its picture missing: no measures or sheets from half the pictures (review 1)
    if (bad) { console.error(`${bad} page(s) failed: no measures or sheets`); process.exitCode = 1; return; }
    const L0 = loads[0], c = L0.loads.jungle.counts;
    console.log(`file: jungle.glb ${(J.bytes / 1048576).toFixed(2)} MB (images ${(J.byteParts.images / 1048576).toFixed(2)}, meshes ${(J.byteParts.meshes / 1048576).toFixed(2)}), ${J.triangles} triangles in ${J.nodes.length} nodes (${Object.entries(J.nodeTriangles).map(([k, v]) => `${k.replace('jungle_', '')} ${v}`).join(', ')}), ${J.vertices} vertices, materials ${J.materials.join(', ')}, keys ${J.shapeKeys.join(', ')}, textures ${J.textures.map(t => `${t.name} ${t.size.join('x')} ${(t.bytes / 1024).toFixed(0)} KB`).join(', ')}; backdrop.jpg ${J.backdrop.size.join('x')} ${(J.backdrop.bytes / 1024).toFixed(0)} KB`);
    console.log(`three: ${c.triangles} triangles, ${c.vertices} vertices, ${c.meshes} meshes, ${c.materials} materials, textures ${c.textures.map(t => `${t.name} ${t.size && t.size.join('x')}`).join(', ')}`);
    // three makes a mesh of each primitive: one a material of each node (the owl's two since its eyes' wet coat, #666)
    const prims = J.meshDetail.reduce((a, m) => a + Math.max(1, m.materials.length), 0);
    if (c.triangles !== J.triangles || c.vertices !== J.vertices || c.meshes !== prims || c.textures.length !== J.textures.length) { console.error('three and jungle.json disagree'); bad++; }
    // the whole frame at the density's most, as the GPU page builds it (opened once here for its counts)
    if (bad) { console.error('three and jungle.json disagree: no measures or sheets'); process.exitCode = 1; return; }
    const gp = await open('view=gpu', 1280, 720), G = gp ? await gp.evaluate('window.__load') : null; if (gp) await gp.close();
    if (!G) { console.error('the 246-leaf frame failed: no budget, measures or sheets'); process.exitCode = 1; return; }
    loads.push(G);   // the 246-leaf frame's load counts too (review 1)
    const bytes = f => fs.statSync(path.join(MODEL, f)).size;
    const scene = bytes('tiger.glb') + bytes('leaves.glb') + bytes('jungle.glb') + bytes(J.backdrop.file);
    const maxPx = Math.max(...J.textures.map(t => Math.max(...t.size)), ...J.backdrop.size);
    // every task of the load, on every page (the stills and the 246-leaf frame): each file's, the backdrop's upload,
    // the frame's own warm-up (instances, key textures, compile, the hidden frame with the shadow map), and the
    // visible first frame after (review 1: the first counted the files' tasks alone)
    const longest = Math.max(...loads.flatMap(l => tasksOf(l, '').map(t => t[0])));
    const whole = Math.max(...loads.map(l => l.wallMs));
    // which task it was, and on which page
    const pageName = i => i < loads.length - (G ? 1 : 0) ? PHASES[i][0] : 'the 246-leaf frame';
    const every = loads.flatMap((l, i) => tasksOf(l, pageName(i))).sort((x, y) => y[0] - x[0]);
    const tri = G ? G.frame.triangles : Infinity;
    const rows = [['the whole frame at density 1, triangles', tri, FRAME_BUDGET.triangles, tri <= FRAME_BUDGET.triangles],
      ['texture px (the jungle and the backdrop)', maxPx, FRAME_BUDGET.texturePx, maxPx <= FRAME_BUDGET.texturePx],
      ['jungle.glb MB', +(J.bytes / 1048576).toFixed(2), FRAME_BUDGET.fileBytes / 1048576, J.bytes <= FRAME_BUDGET.fileBytes],
      ["the scene's files MB (tiger, leaves, jungle, backdrop)", +(scene / 1048576).toFixed(2), FRAME_BUDGET.sceneBytes / 1048576, scene <= FRAME_BUDGET.sceneBytes],
      ['longest task ms (the files, the backdrop, the frame\'s warm-up, the first frame)', +longest.toFixed(1), FRAME_BUDGET.taskMs, longest <= FRAME_BUDGET.taskMs],
      ['whole load ms (three files, the backdrop, the frame\'s warm-up to its hidden frame)', whole, FRAME_BUDGET.loadMs, whole <= FRAME_BUDGET.loadMs]];
    for (const [k, v, lim, ok] of rows) { if (!ok) bad++; console.log(`budget ${ok ? 'ok  ' : 'OVER'} ${k}: ${v} (limit ${lim})`); }
    console.log(`the longest tasks: ${every.slice(0, 3).map(([ms, n]) => `${n} ${ms} ms`).join('; ')}`);
    if (G) console.log(`the frame at density 1: ${G.frame.triangles} triangles in ${G.frame.draws} draws (${Object.entries(G.frame.parts).map(([k, v]) => `${k} ${v}`).join(', ')}); leaves ${G.field.leaves} in ${G.field.draws} draws`);
    console.log(`load (${loads.length} pages): ${['tiger', 'leaves', 'jungle'].map(k => `${k} fetch and parse ${med(loads.map(l => l.loads[k].loadMs)).toFixed(0)} ms, ${L0.loads[k].tasks} tasks, longest ${med(loads.map(l => l.loads[k].longestMs)).toFixed(1)} ms`).join('; ')}; backdrop upload ${med(loads.map(l => l.loads.backdrop.uploadMs)).toFixed(1)} ms; all ${med(loads.map(l => l.wallMs))} ms (medians)`);
    for (const [i, l] of loads.entries()) console.log(`the frame's warm-up, ${pageName(i)}: ${l.loads.frame.steps.map((n, j) => `${n} ${l.loads.frame.stepMs[j]}`).join(', ')} ms; whole load ${l.wallMs} ms${l.firstMs != null ? `; first visible frame ${l.firstMs} ms` : ''}`);
    // stage 1's measures and the brief's darkness rules
    const sheets = [];   // ffmpeg's arguments, run once every check has held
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
      console.log(`pixels differ, ${ph}: Blender/three ${differ(A, B)} (outline ${w.outline}, inside ${w.inside}, three darker in ${w.darker}); Blender from the models/stage 1's still ${differ(rgb(s1), A)} (of ${W * H})`);
      why(ph, A, B, W, H, F.parts);
      sheets.push(['-v', 'error', '-y', '-i', b, '-i', t, '-i', s1, '-i', td, '-filter_complex', '[0]scale=960:540[a];[1]scale=960:540[b];[2]scale=960:540[c];[3]scale=960:540[d];[a][b]hstack[top];[c][d]hstack[bot];[top][bot]vstack', path.join(FR, `sheet-${ph}.png`)]);
    }
    const owl = F.owl.keys.map(k => `${k} ${differ(rgb(path.join(FR, `blender-owl-${k}.png`)), rgb(path.join(FR, `three-owl-${k}.png`)))}`);
    console.log(`pixels differ, the owl, Blender/three: ${owl.join(', ')} (of ${OW * OH})`);
    const n = F.owl.keys.length, ins = [...F.owl.keys.map(k => `blender-owl-${k}.png`), ...F.owl.keys.map(k => `three-owl-${k}.png`)].flatMap(f => ['-i', path.join(FR, f)]);
    sheets.push(['-v', 'error', '-y', ...ins, '-filter_complex', `${F.owl.keys.map((_, i) => `[${i}]`).join('')}hstack=inputs=${n}[a];${F.owl.keys.map((_, i) => `[${n + i}]`).join('')}hstack=inputs=${n}[b];[a][b]vstack`, path.join(FR, 'sheet-owl.png')]);
    // the sheets only when every check above held (review 2: a sheet beside a failed budget or darkness rule)
    if (bad) console.log('sheets: none written (a check failed)');
    else { for (const a of sheets) execFileSync('ffmpeg', a); console.log(`sheets: ${path.relative(ROOT, FR)}/sheet-jungle.png, sheet-drop.png, sheet-owl.png`); }
    if (GPU) bad += await gpuRounds(open, [['the whole frame, the shadow map', 'view=gpu'], ["no backdrop or jungle models (2b's frame), the shadow map", 'view=gpu&jungle=0'],
      ['the whole frame, no shadow map', 'view=gpu&shadow=0']], ROUNDS, (l, fr) => `${l}${fr ? ` (${fr.triangles} triangles, ${fr.draws} draws)` : ''}`, page => page.evaluate('window.__load.frame'));
  } finally { await chrome.close(); srv.close(); }
  process.exit(bad || process.exitCode ? 1 : 0);
}

// why Blender and three.js differ (review 1): the differing pixels by part (frame.py's parts picture: each pixel's
// part in one flat colour) and by where (outline: within 2 px of the black night; inside: three darker or brighter),
// against Blender as rendered and against Blender's two passes that take one of its own lights away: `direct` (no
// bounce, no surface lit by another's glow: three.js has neither) and `nospec` (no Principled specular); and three.js
// without its shadow map against `direct`. A cause's share is how many differences go when it is taken away.
function why(ph, A, B, W, H, partsColours) {
  const P = rgb(path.join(FR, `blender-${ph}-parts.png`)), names = [...Object.keys(partsColours), 'night'];
  const cols = [...Object.values(partsColours), [0, 0, 0]], part = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) {
    let best = 0, bd = Infinity;
    cols.forEach((c, k) => { const d = (P[3 * p] - c[0]) ** 2 + (P[3 * p + 1] - c[1]) ** 2 + (P[3 * p + 2] - c[2]) ** 2; if (d < bd) { bd = d; best = k; } });
    part[p] = best;
  }
  // an inside pixel on a contrast edge (review 2: where() calls only an edge against the black night an outline, so
  // a leaf's edge over another leaf counted inside): some pixel within 2 px of it in Blender's picture differs from it
  // by more than 48 levels in a channel; the rest are smooth (a surface's own light)
  const edgeIn = A0 => {
    const e = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = 3 * (y * W + x); let hit = false;
      for (let dy = -2; dy <= 2 && !hit; dy++) for (let dx = -2; dx <= 2 && !hit; dx++) {
        const u = x + dx, v = y + dy; if (u < 0 || v < 0 || u >= W || v >= H) continue;
        const j = 3 * (v * W + u);
        hit = Math.abs(A0[i] - A0[j]) > 48 || Math.abs(A0[i + 1] - A0[j + 1]) > 48 || Math.abs(A0[i + 2] - A0[j + 2]) > 48;
      }
      e[y * W + x] = hit ? 1 : 0;
    }
    return e;
  };
  const split = (a, b) => {
    const c = classes(a, b, W, H), e = edgeIn(a), o = { all: 0, outline: 0, by: Object.fromEntries(names.map(n => [n, [0, 0, 0, 0]])) };
    // by part: [inside, three darker, on a contrast edge, smooth and three darker]
    for (let p = 0; p < c.length; p++) if (c[p]) {
      o.all++; if (c[p] === DIFF.outline) { o.outline++; continue; }
      const r = o.by[names[part[p]]]; r[0]++; if (c[p] === DIFF.darker) r[1]++;
      if (e[p]) r[2]++; else if (c[p] === DIFF.darker) r[3]++;
    }
    return o;
  };
  const D = rgb(path.join(FR, `blender-${ph}-direct.png`)), N = rgb(path.join(FR, `blender-${ph}-nospec.png`)), S = rgb(path.join(FR, `three-${ph}-noshadow.png`));
  const rows = [['Blender as rendered / three', split(A, B)], ['Blender direct (no bounce, no glow lighting) / three', split(D, B)],
    ['Blender with no specular / three', split(N, B)], ['Blender direct / three without its shadow map', split(D, S)]];
  for (const [label, o] of rows)
    console.log(`why, ${ph}, ${label}: ${o.all} differ, outline ${o.outline}; inside by part (three darker; on a contrast edge; smooth with three darker): ${names.filter(n => o.by[n][0]).map(n => `${n} ${o.by[n][0]} (${o.by[n][1]}; ${o.by[n][2]}; ${o.by[n][3]})`).join(', ')}`);
  const AD = differ(A, D), AN = differ(A, N);
  console.log(`why, ${ph}, Blender against its own passes: as rendered/direct ${AD}, as rendered/no specular ${AN} (of ${W * H})`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e.message); process.exit(1); });
