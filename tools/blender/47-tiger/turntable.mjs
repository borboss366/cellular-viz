#!/usr/bin/env node
// tools/blender/47-tiger/turntable.mjs: stage 2a's tiger in three.js beside Blender (#609, the brief's "Stage 2": each
// model from eight sides, with its own numbers against the budget). After model.py, export.py and turn.py:
//   node tools/blender/47-tiger/turntable.mjs [--gpu] [--rounds 3] [--chrome <path>]
// Serves this checkout's experiments/, this folder and out/47-tiger/{model,turn}/ on a free 127.0.0.1 port (never the
// show's), opens turntable.html in a headless Chrome of its own (tools/headless-lib.mjs, closed on every exit path):
//   out/47-tiger/turn/three-<k>.png   the file drawn by three.js from turn.py's camera k (0..7), under its moon
//   out/47-tiger/turn/sheet-a.png, sheet-b.png   sides 0-3 and 4-7: one row a side, Blender (the accepted look),
//                                    Blender with the baked maps (the file, in Blender), three.js (the file)
// It prints, all from the files and the pages (nothing typed in):
//   the file: tiger.json's counts, and three's own count of the loaded file beside them (they must agree)
//   the budget (the brief's Budgets, as proposed on #609, assumed: #649): triangles <= 45,000, bones <= 48, textures
//   <= 2048 px, tiger.glb <= 5 MB, every warm task <= 50 ms and the whole load <= 1,000 ms (the longest of the eight)
//   the load: fetch and parse, then the warm's tasks (the longest, the total), as 47-tiger-leaves-glb.mjs reports them
//   per side, the share of the frame in the tiger's orange (r > 150, 70 < g < 170, b < 90: 47's check's rule) for the
//   three renders, and how many pixels differ between Blender's two (the bake's loss) and between the baked one and
//   three.js (the renderer's), by the max channel difference > 24 of 255; of the latter, how many lie on the outline and
//   how many inside, and in how many of those inside three.js is the darker
//   --gpu: the GPU time of a frame at 47's render size (1280x720) from 47's camera, with the tiger at the drop place and
//   without it, each round 4 s warm-up then 10 s timed, --rounds rounds; the medians of p50 and p95. This Mac's timer
//   reads differently from the box's (42 Cake: about 4.3 ms here, 3.2 there): read the difference, not the number.
// Exit 1 when a page fails, the counts disagree or the budget is broken. Needs ffmpeg.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CHROME, launchChrome } from '../../headless-lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../../..');
const MODEL = path.join(ROOT, 'out/47-tiger/model'), TURN = path.join(ROOT, 'out/47-tiger/turn');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CHROME = opt('--chrome', DEFAULT_CHROME), GPU = args.includes('--gpu'), ROUNDS = Math.max(1, +opt('--rounds', '3') || 3);
// taskMs: each warm task (#609's proposal); loadMs: the whole load, fetch to the hidden frame, under the slot test's one
// second (the brief's Budgets; review 1)
export const BUDGET = { triangles: 45000, bones: 48, texturePx: 2048, fileBytes: 5 * 1024 * 1024, taskMs: 50, loadMs: 1000 };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary' };
const ALLOWED = [path.join(ROOT, 'experiments') + path.sep, HERE + path.sep, MODEL + path.sep, TURN + path.sep];

export const rgb = png => execFileSync('ffmpeg', ['-v', 'error', '-i', png, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 << 20 });
export const orange = b => { let n = 0; for (let i = 0; i < b.length; i += 3) if (b[i] > 150 && b[i + 1] > 70 && b[i + 1] < 170 && b[i + 2] < 90) n++; return n / (b.length / 3); };
export const differ = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 3) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 24) n++; return n; };
// where baked and three.js differ (review 1): on the outline (within 2 px of the black night in either: each renderer's
// edge smoothing, the thin tufts) or inside, and there whether three.js is the darker or the brighter. Every pixel,
// the frame's border too (its neighbourhood cut at the edge; 2c's review 1: the first skipped a 2 px border, so
// outline + inside fell short of differ). classes: per pixel 0 the same, 1 outline, 2 inside three darker, 3 brighter
export const DIFF = { same: 0, outline: 1, darker: 2, brighter: 3 };
export const classes = (a, b, W, H) => {
  const dark = (B, x, y) => { const i = (y * W + x) * 3; return Math.max(B[i], B[i + 1], B[i + 2]) < 12; };
  const c = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) <= 24) continue;
    let e = false;
    for (let dy = -2; dy <= 2 && !e; dy++) for (let dx = -2; dx <= 2 && !e; dx++) {
      const u = x + dx, v = y + dy;
      if (u >= 0 && v >= 0 && u < W && v < H) e = dark(a, u, v) || dark(b, u, v);
    }
    c[y * W + x] = e ? DIFF.outline : b[i] + b[i + 1] + b[i + 2] < a[i] + a[i + 1] + a[i + 2] ? DIFF.darker : DIFF.brighter;
  }
  return c;
};
export const where = (a, b, W, H) => {
  const o = { outline: 0, inside: 0, darker: 0 };
  for (const k of classes(a, b, W, H)) { if (k === DIFF.outline) o.outline++; else if (k) { o.inside++; if (k === DIFF.darker) o.darker++; } }
  return o;
};
// the GPU rounds (turntable.mjs, leaf_turntable.mjs, frame.mjs; one copy: 2c's review 1): each run's page opened at
// 47's render size, 4 s warm-up then 10 s of window.__gpu (gpu_timer.mjs) timed, `rounds` rounds; prints each round
// (name(label, info(page)) names it) and the medians of p50 and p95 per run. Returns how many runs had no timer.
export async function gpuRounds(open, runs, rounds, name = l => l, info = async () => null) {
  const got = Object.fromEntries(runs.map(([l]) => [l, []])); let bad = 0;
  for (let r = 1; r <= rounds; r++) for (const [label, qs] of runs) {
    const page = await open(qs, 1280, 720); if (!page) continue;
    const meta = await info(page);
    await sleep(4000); const n0 = await page.evaluate('window.__gpu.ms.length'); await sleep(10000);
    const res = await page.evaluate(`(() => { const g = window.__gpu; if (!g.ext) return null; const m = g.ms.slice(${n0}).sort((a, b) => a - b); return { n: m.length, p50: m[m.length >> 1], p95: m[Math.floor(m.length * 0.95)] }; })()`);
    await page.close();
    if (!res || !res.n) { console.log('gpu: no timer query on this GPU'); bad++; continue; }
    got[label].push(res); console.log(`round ${r} ${name(label, meta)}: p50 ${res.p50.toFixed(3)} ms, p95 ${res.p95.toFixed(3)} ms (${res.n} frames)`);
  }
  for (const [label, rs] of Object.entries(got)) if (rs.length)
    console.log(`median of ${rs.length}, ${name(label, null)}: p50 ${med(rs.map(x => x.p50)).toFixed(3)} ms, p95 ${med(rs.map(x => x.p95)).toFixed(3)} ms`);
  return bad;
}
export const med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
// stage 1's measure of a picture (compare.mjs; 2c's frame.mjs too), from its rgb bytes: the share of black (luma <= 8
// and <= 20 of 255), the share in the tiger's orange (47-tiger-leaves-check.mjs's rule), the mean luma of the darkest
// tenth (the brief's "the blacks are not lifted"); every luma by BT.709, as 47's check
export function measure(b) {
  const n = b.length / 3, lum = new Float32Array(n);
  let k8 = 0, k20 = 0, or = 0, sum = 0;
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

/** this checkout's files under `allowed` (absolute folders) on a free 127.0.0.1 port: → { base, close } */
export async function serveFiles(allowed) {
  const srv = http.createServer((req, res) => {
    const p = path.normalize(path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (!allowed.some(a => p.startsWith(a)) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
  });
  await new Promise((r, j) => { srv.once('error', j); srv.listen(0, '127.0.0.1', r); });
  return { base: `http://127.0.0.1:${srv.address().port}`, close: () => { srv.closeAllConnections(); srv.close(); } };
}

/** a tool page opened in `chrome` and waited on (window.__ready, 30 s): → the page, or null with its errors printed */
export async function openTool(chrome, url, w, h) {
  const errs = [], page = await chrome.openPage({ url, width: w, height: h, domains: ['Runtime'] });
  chrome.on(m => { if (m.sessionId === page.sessionId && m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
  let ok = false;
  for (let i = 0; i < 300 && !ok && !errs.length; i++) { ok = await page.evaluate('!!window.__ready').catch(() => false); if (!ok) await sleep(100); }
  if (!ok) { console.error(`${url}: not drawn ${errs.join(' | ').slice(0, 300)}`); await page.close(); return null; }
  return page;
}

async function main() {
  for (const f of [path.join(MODEL, 'tiger.glb'), path.join(MODEL, 'tiger.json'), path.join(TURN, 'views.json')])
    if (!fs.existsSync(f)) { console.error(`missing ${path.relative(ROOT, f)}: run model.py, export.py and turn.py first`); process.exit(1); }
  const J = JSON.parse(fs.readFileSync(path.join(MODEL, 'tiger.json'), 'utf8'));
  const srv = await serveFiles(ALLOWED), base = srv.base;
  const chrome = await launchChrome({ path: CHROME, prefix: 'tiger47-turn-', name: '47-tiger turntable' });
  let bad = 0;
  const open = async (q, w, h) => { const page = await openTool(chrome, `${base}/tools/blender/47-tiger/turntable.html?${q}`, w, h); if (!page) bad++; return page; };
  const loads = [];
  try {
    const [W, H] = JSON.parse(fs.readFileSync(path.join(TURN, 'views.json'), 'utf8')).size;
    // no picture from an earlier run stands in for a page that fails now (review 1)
    for (const f of fs.readdirSync(TURN)) if (/^(three-\d|sheet-)/.test(f)) fs.rmSync(path.join(TURN, f));
    for (let k = 0; k < 8; k++) {
      const page = await open(`view=${k}`, W, H); if (!page) continue;
      loads.push(await page.evaluate('window.__load'));
      const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } }, page.sessionId);
      fs.writeFileSync(path.join(TURN, `three-${k}.png`), Buffer.from(data, 'base64'));
      await page.close();
    }
    if (!loads.length) throw new Error('no side was drawn');
    // the file: tiger.json beside three's own count
    const c = loads[0] && loads[0].counts;
    console.log(`file: tiger.glb ${(J.bytes / 1048576).toFixed(2)} MB (images ${(J.byteParts.images / 1048576).toFixed(2)}, meshes ${(J.byteParts.meshes / 1048576).toFixed(2)}), ${J.triangles} triangles, ${J.vertices} vertices, ${J.bones} bones, ${J.shapeKeys.length} shape keys, textures ${J.textures.map(t => `${t.name} ${t.size.join('x')} ${(t.bytes / 1024).toFixed(0)} KB`).join(', ')}; emission ${(J.emissiveFactor || J.materialDetail.find(m => m.name === 'tiger').emissiveFactor)[0]}${J.materials.length > 1 ? `, materials ${J.materials.join(', ')}` : ''}`);
    if (c) {
      console.log(`three: ${c.triangles} triangles, ${c.vertices} vertices, ${c.meshes} mesh, ${c.materials} material, ${c.bones} bones, textures ${c.textures.map(t => `${t.name} ${t.size && t.size.join('x')}`).join(', ')}`);
      if (c.triangles !== J.triangles || c.vertices !== J.vertices || c.lines !== (J.lines || 0) || c.textures.length !== J.textures.length) { console.error('three and tiger.json disagree'); bad++; }
    }
    const longest = Math.max(...loads.map(l => l.longestMs)), maxPx = Math.max(...J.textures.map(t => Math.max(...t.size)));
    const rows = [['triangles', J.triangles, BUDGET.triangles], ['bones', J.bones, BUDGET.bones], ['texture px', maxPx, BUDGET.texturePx],
      ['tiger.glb MB', +(J.bytes / 1048576).toFixed(2), BUDGET.fileBytes / 1048576, J.bytes <= BUDGET.fileBytes], ['longest warm task ms', +longest.toFixed(1), BUDGET.taskMs],
      ['whole load ms', +Math.max(...loads.map(l => l.ms)).toFixed(0), BUDGET.loadMs]];
    // ok from the exact value where the shown one is rounded (the file's bytes, not its MB to two places: review 2)
    for (const [k, v, lim, exact] of rows) { const ok = exact ?? v <= lim; if (!ok) bad++; console.log(`budget ${ok ? 'ok  ' : 'OVER'} ${k}: ${v} (limit ${lim})`); }
    console.log(`load (8 pages): fetch and parse ${med(loads.map(l => l.loadMs)).toFixed(0)} ms (median), warm ${loads[0].tasks} tasks [${loads[0].steps.map((n, i) => `${n} ${med(loads.map(l => l.stepMs[i])).toFixed(1)}`).join(', ')} ms, medians], longest task ${Math.min(...loads.map(l => l.longestMs)).toFixed(1)}-${longest.toFixed(1)} ms, all ${med(loads.map(l => l.ms)).toFixed(0)} ms (median)`);
    for (let k = 0; k < 8; k++) {
      const f = w => path.join(TURN, `${w}-${k}.png`);
      if (![f('blender'), f('baked'), f('three')].every(fs.existsSync)) continue;
      const [b, d, t] = ['blender', 'baked', 'three'].map(w => rgb(f(w)));
      const w = where(d, t, W, H);
      console.log(`side ${k}: orange blender ${(100 * orange(b)).toFixed(2)} %, baked ${(100 * orange(d)).toFixed(2)} %, three ${(100 * orange(t)).toFixed(2)} % · pixels differ blender/baked ${differ(b, d)}, baked/three ${differ(d, t)} (of ${b.length / 3}; outline ${w.outline}, inside ${w.inside}, three darker in ${w.darker})`);
    }
    const sheets = [];
    for (const [name, ks] of bad ? [] : [['sheet-a', [0, 1, 2, 3]], ['sheet-b', [4, 5, 6, 7]]]) {
      const ins = ks.flatMap(k => ['blender', 'baked', 'three'].map(w => path.join(TURN, `${w}-${k}.png`)));
      if (!ins.every(fs.existsSync)) continue;
      sheets.push(`${name}.png (sides ${ks[0]}-${ks.at(-1)})`);
      const lay = ks.map((_, r) => `[${3 * r}][${3 * r + 1}][${3 * r + 2}]hstack=inputs=3[r${r}]`).join(';') + ';' + ks.map((_, r) => `[r${r}]`).join('') + `vstack=inputs=${ks.length}`;
      execFileSync('ffmpeg', ['-v', 'error', '-y', ...ins.flatMap(i => ['-i', i]), '-filter_complex', lay, path.join(TURN, `${name}.png`)]);
    }
    // only the sheets written (none after a failed page: review 2)
    console.log(sheets.length ? `sheets: ${path.relative(ROOT, TURN)}/${sheets.join(', ')}; columns Blender, baked in Blender, three.js` : 'sheets: none written');
    if (GPU) bad += await gpuRounds(open, [['with', 'view=gpu'], ['without', 'view=gpu&tiger=0']], ROUNDS, l => `${l} the tiger`);
  } finally { await chrome.close(); srv.close(); }
  process.exit(bad ? 1 : 0);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e.message); process.exit(1); });
