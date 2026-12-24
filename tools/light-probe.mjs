#!/usr/bin/env node
// tools/light-probe.mjs: the box's comfort rows for one hosted scene, frame by frame, on a stepped clock on the Mac, so
// a builder can find and check a light-row failure before the box's run (#591; the rows: qa/check-shared.mjs, "comfort").
// Per frame, from the scene canvas read back in linear light: the frame mean L, every 10-degree window's mean L (a
// quarter of the width, 4:3, stride a quarter window, as the box at fov 40), the window mean's rise within 100 ms (the
// lowest of the last 6 frames), and the share of pixels at L >= 0.9. The box's limits: frame mean <= 0.60, window
// mean <= 0.80, rise <= 0.25, L >= 0.9 on <= 5 % of the frame (or for at most 3 frames in a row).
// An approximation of the box, not its gate: 960x540 (the box reads 2560x1440 boxed to 640x360), the Mac's GPU (ANGLE
// on Metal), the metronome clock at 120 bpm, seed 1, limiter off.
//
//   node tools/light-probe.mjs <NN-name> [--from BAR] [--to BAR] [--drops BEAT,BEAT] [--query k=v&k=v] [--port 0|8791..]
//                              [--shots BAR,BAR] [--rows BAR,BAR] [--out file.json]
//
//   --from, --to  measure from bar FROM to bar TO (default 0 to 16); before FROM it steps unmeasured
//   --drops       __qa.forceDrop() once the page's beats reach each listed beat (the box calls it at 0.3 and 0.65 of its
//                 90 s flash pass: on its 120 bpm clock, 10 s after Play, beats 74 and 175)
//   --query       more of the page's query, e.g. camera=1 (a range's end, as the box's variants set it)
//   --shots       a PNG of each frame between the two bars, into out/light-probe/
//   --rows        print every frame's numbers between the two bars
//   --out         every frame's numbers as JSON
//
// Prints the worst of each row with its bar and the scene's own state there (__qa.<row> knot, trick, transfer), and
// how many frames break each limit. Exit 0 when no frame breaks one, 1 when one does, 2 on bad arguments or a page
// that does not start. Its own muted headless Chrome over this checkout's experiments/, never the show's port, closed
// on every exit path (tools/headless-lib.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, EXP, DEFAULT_CHROME, serveExperiments, launchChrome } from './headless-lib.mjs';
import { STEPPER } from '../qa/runner/test/flow-lab-proof-lib.mjs';

export const LIMITS = { mean: 0.60, win: 0.80, rise: 0.25, white: 0.05, whiteRun: 3 };
export const RISE_FRAMES = 6;   // 100 ms at 60 fps

// the comfort numbers of a run of frames ({ beats, mean, wins[], white, state }): per frame its window rise, and the
// worst of each row with the frames over each limit
export function comfort(frames) {
  const rows = [], worst = { mean: null, win: null, rise: null, white: null }, over = { mean: 0, win: 0, rise: 0, white: 0 };
  let run = 0, longest = 0;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    let rise = 0, riseW = -1;
    for (let w = 0; w < f.wins.length; w++) {
      let lo = f.wins[w];
      for (let k = Math.max(0, i - RISE_FRAMES); k < i; k++) lo = Math.min(lo, frames[k].wins[w]);
      if (f.wins[w] - lo > rise) { rise = f.wins[w] - lo; riseW = w; }
    }
    let win = 0, winW = -1; f.wins.forEach((v, w) => { if (v > win) { win = v; winW = w; } });
    const row = { beats: f.beats, mean: f.mean, win, winW, rise, riseW, white: f.white, state: f.state };
    rows.push(row);
    for (const k of ['mean', 'win', 'rise', 'white']) if (!worst[k] || row[k] > worst[k][k]) worst[k] = row;
    if (f.mean > LIMITS.mean) over.mean++;
    if (win > LIMITS.win) over.win++;
    if (rise > LIMITS.rise) over.rise++;
    if (f.white > LIMITS.white) { over.white++; run++; longest = Math.max(longest, run); } else run = 0;
  }
  const pass = !over.mean && !over.win && !over.rise && (over.white === 0 || longest <= LIMITS.whiteRun);
  return { rows, worst, over, whiteRun: longest, pass };
}

// the canvas read to 240x135 cells (each the mean of its pixels in linear light), then 10-degree windows of 60x45 cells
// at a stride of 15
const MEASURE = `(() => {
  const c = document.getElementById('c'), t = window.__lp || (window.__lp = document.createElement('canvas'));
  if (t.width !== c.width || t.height !== c.height) { t.width = c.width; t.height = c.height; }
  const g = t.getContext('2d', { willReadFrequently: true }); g.clearRect(0, 0, t.width, t.height); g.drawImage(c, 0, 0);
  const W = t.width, H = t.height, d = g.getImageData(0, 0, W, H).data;
  const lut = window.__lpLut || (window.__lpLut = Float32Array.from({ length: 256 }, (_, v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }));
  const GW = 240, GH = 135, cell = new Float32Array(GW * GH), n = new Float32Array(GW * GH); let white = 0;
  for (let y = 0; y < H; y++) { const cy = Math.min(GH - 1, Math.floor(y * GH / H)) * GW;
    for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, L = 0.2126 * lut[d[i]] + 0.7152 * lut[d[i + 1]] + 0.0722 * lut[d[i + 2]];
      if (L >= 0.9) white++; const k = cy + Math.min(GW - 1, Math.floor(x * GW / W)); cell[k] += L; n[k]++; } }
  let mean = 0; for (let k = 0; k < cell.length; k++) { cell[k] /= n[k] || 1; mean += cell[k]; } mean /= cell.length;
  const wins = []; for (let y = 0; y + 45 <= GH; y += 15) for (let x = 0; x + 60 <= GW; x += 15) { let s = 0; for (let yy = y; yy < y + 45; yy++) for (let xx = x; xx < x + 60; xx++) s += cell[yy * GW + xx]; wins.push(s / 2700); }
  return { mean, wins, white: white / (W * H) };
})()`;
const STEP = n => `(() => { for (let i = 0; i < ${n}; i++) { __flowStep.advance(); __flowStep.frame(); } return __qa.beats; })()`;
// the scene's own state for the label: its qa row (named after the scene's HOST qa row, e.g. __qa.skate), if any
const STATE = `(() => { const q = window.__qa || {}; for (const k of Object.keys(q)) { const v = q[k]; if (v && typeof v === 'object' && 'knot' in v) return { knot: v.knot, trick: v.trick, transfer: v.transfer, zoom: v.zoom }; } return null; })()`;
// a window's index as the box names it: its top-left corner in 1440p pixels
const COLS = (240 - 60) / 15 + 1;
export const corner = w => (w < 0 ? null : [(w % COLS) * 15 * 2560 / 240, Math.floor(w / COLS) * 15 * 1440 / 135]);

function parse(argv) {
  const a = { scene: null, from: 0, to: 16, drops: [], query: '', port: 8796, shots: null, rows: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = () => { if (i + 1 >= argv.length) throw new Error(`${k} needs a value`); return argv[++i]; };
    if (k === '--from') a.from = +v(); else if (k === '--to') a.to = +v();
    else if (k === '--drops') a.drops = v().split(',').map(Number);
    else if (k === '--query') a.query = v(); else if (k === '--port') a.port = +v();
    else if (k === '--shots') a.shots = v().split(',').map(Number); else if (k === '--rows') a.rows = v().split(',').map(Number);
    else if (k === '--out') a.out = v();
    else if (k.startsWith('--')) throw new Error(`unknown option ${k}`); else if (!a.scene) a.scene = k; else throw new Error(`one scene only (${k})`);
  }
  if (!a.scene || !/^[\w-]+$/.test(a.scene) || !fs.existsSync(path.join(EXP, `${a.scene}.mjs`))) throw new Error('no such hosted scene');
  if (!(a.to > a.from) || [a.from, a.to, ...a.drops].some(x => !Number.isFinite(x))) throw new Error('bars and beats must be numbers, --to after --from');
  return a;
}

async function main(argv) {
  let a; try { a = parse(argv.slice(2)); } catch (e) { console.error(`light-probe: ${e.message}`); return 2; }
  const srv = await serveExperiments({ port: a.port });
  const chrome = await launchChrome({ path: DEFAULT_CHROME, prefix: 'light-probe-', name: 'light-probe' });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  try {
    const q = new URLSearchParams({ s: a.scene, clock: 'metronome', audio: 'clock', capture: '1', seed: '1', bpm: '120', limiter: 'off', ...Object.fromEntries(new URLSearchParams(a.query)) });
    const page0 = await chrome.openPage({ url: `${srv.base}/scene.html?${q}`, width: 960, height: 540, init: STEPPER, domains: ['Runtime'] });
    // every call to the page under a time limit: a page that stops answering ends the run with a message, not a hang
    const page = { ...page0, evaluate: (expr, ms = 20000) => { let timer;
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`the page did not answer in ${ms / 1000} s: ${expr.slice(0, 60)}`)), ms); });
      return Promise.race([page0.evaluate(expr), late]).finally(() => clearTimeout(timer)); } };   // each limit cleared, so none holds the exit
    let up = false;
    for (let i = 0; i < 150 && !up; i++) { up = await page.evaluate(`!!(window.__flowStep && window.__qa && window.__qa.clock && document.readyState === 'complete')`).catch(() => false); if (!up) await sleep(100); }
    if (!up) { console.error('light-probe: the page did not start'); return 2; }
    // warm-up: its compile lands on the wall clock, so one stepped frame at a time with a wait between, until the canvas
    // is lit five checks in a row (at most 10 s): a few frames, so bar 0 is still ahead (40 x 3 frames had used bar 0)
    const LIT = `(() => { ${STEP(1)}; const c = document.getElementById('c'), t = document.createElement('canvas'); t.width = 64; t.height = 36;
      const g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0, 64, 36); const d = g.getImageData(0, 0, 64, 36).data; let m = 0;
      for (let i = 0; i < d.length; i += 4) m = Math.max(m, 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]); return m > 8; })()`;
    for (let i = 0, lit = 0, t0 = Date.now(); lit < 5 && Date.now() - t0 < 10000; i++) { lit = (await page.evaluate(LIT)) ? lit + 1 : 0; if (lit < 5) await sleep(50); }
    const shotDir = path.join(ROOT, 'out', 'light-probe'); if (a.shots) fs.mkdirSync(shotDir, { recursive: true });
    const frames = [], dropsAt = [];
    let beats = await page.evaluate(STEP(1)), di = 0;
    while (beats < 4 * a.to) {
      if (di < a.drops.length && beats >= a.drops[di]) { await page.evaluate('__qa.forceDrop()'); dropsAt.push(beats); di++; }
      if (beats < 4 * a.from) {   // unmeasured: in steps of up to a beat, never past a drop or the start
        const next = Math.min(4 * a.from, di < a.drops.length ? a.drops[di] : Infinity);
        beats = await page.evaluate(STEP(Math.min(30, Math.max(1, Math.floor((next - beats) * 30)))));
        continue;
      }
      // the frame and its reading in one task, while the drawing buffer still holds it (preserveDrawingBuffer is false:
      // read in a later call, it came back black now and then, and the frame after it read as a rise)
      const m = await page.evaluate(`(() => { const beats = ${STEP(1)}; return { beats, ...${MEASURE}, state: ${STATE} }; })()`);
      beats = m.beats;
      frames.push(m);
      if (frames.length % 120 === 0) process.stderr.write(`  bar ${(beats / 4).toFixed(2)}\n`);
      const bar = beats / 4;
      if (a.shots && bar >= a.shots[0] && bar <= a.shots[1]) {
        const r = await chrome.send('Page.captureScreenshot', { format: 'png' }, page.sessionId);
        fs.writeFileSync(path.join(shotDir, `${a.scene}-${bar.toFixed(3)}.png`), Buffer.from(r.data, 'base64'));
      }
    }
    await page.close();
    if (!frames.length) { console.error(`light-probe: no frame measured in bars ${a.from} to ${a.to} (the page was at bar ${(beats / 4).toFixed(3)} after its warm-up)`); return 2; }
    const c = comfort(frames), fmt = r => r ? `${(r.beats / 4).toFixed(3)} ${JSON.stringify(r.state)}` : '-';
    // the bars actually measured: the first frame may come after --from when the warm-up ran past it
    const first = frames[0].beats / 4, late = first > a.from + 1 / 60 ? ` (asked from ${a.from}: the first frame measured is at bar ${first.toFixed(3)})` : '';
    console.log(`light-probe ${a.scene}${a.query ? ` (${a.query})` : ''}: bars ${first.toFixed(3)} to ${(frames.at(-1).beats / 4).toFixed(3)}${late}, ${frames.length} frames${dropsAt.length ? `, forceDrop at beats ${dropsAt.map(b => b.toFixed(2)).join(', ')}` : ''}`);
    console.log(`  frame mean L    max ${c.worst.mean.mean.toFixed(3)} (limit ${LIMITS.mean}) at bar ${fmt(c.worst.mean)} · over: ${c.over.mean}`);
    console.log(`  window mean L   max ${c.worst.win.win.toFixed(3)} (limit ${LIMITS.win}) at bar ${fmt(c.worst.win)}, window ${corner(c.worst.win.winW)} · over: ${c.over.win}`);
    console.log(`  rise in 100 ms  max ${c.worst.rise.rise.toFixed(3)} (limit ${LIMITS.rise}) at bar ${fmt(c.worst.rise)}, window ${corner(c.worst.rise.riseW)} · over: ${c.over.rise}`);
    console.log(`  L >= 0.9        max ${(100 * c.worst.white.white).toFixed(1)} % (limit ${100 * LIMITS.white} %) at bar ${fmt(c.worst.white)} · over: ${c.over.white}, longest run ${c.whiteRun}`);
    if (a.rows) for (const r of c.rows) if (r.beats / 4 >= a.rows[0] && r.beats / 4 <= a.rows[1])
      console.log(`  ${(r.beats / 4).toFixed(3)}  mean ${r.mean.toFixed(3)}  window ${r.win.toFixed(3)}  rise ${r.rise.toFixed(3)}  white ${(100 * r.white).toFixed(1)} %  ${JSON.stringify(r.state)}`);
    if (a.out) fs.writeFileSync(a.out, JSON.stringify({ scene: a.scene, query: a.query, drops: dropsAt, frames }));
    console.log(c.pass ? '  PASS: no frame over a limit' : '  FAIL: frames over a limit');
    return c.pass ? 0 : 1;
  } finally { srv.close(); await chrome.close(); }   // its socket open, Chrome would keep the process alive
}

// run only as a command: imported (for comfort), it starts nothing
if (process.argv[1] && fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url))) process.exitCode = await main(process.argv);
