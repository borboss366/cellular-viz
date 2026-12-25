#!/usr/bin/env node
// experiments/43-shape-shifter-three-check.mjs: 43 Shape Shifter Three's own measures on this Mac, beside the scene (so
// its pull requests touch only the scene's files), the named script for the numbers in #602. A measure, not a gate: the
// box's run decides. Pages are the scene host's in this tool's own muted headless Chrome over a checkout's experiments/
// (tools/headless-lib.mjs: never the show's port, never ?muted=1, closed on every exit path), the metronome clock at
// 120 bpm, seed 1.
//
//   node experiments/43-shape-shifter-three-check.mjs --counts                        the droplets a knob setting
//   node experiments/43-shape-shifter-three-check.mjs --start [--ref <commit>]        the start, real time
//   node experiments/43-shape-shifter-three-check.mjs --gpu [--size 2560x1440]        GPU time a frame, droplets 0 / 0.5 / 1
//   node experiments/43-shape-shifter-three-check.mjs --light                         clipped pixels and luminance
//   options: --port <n> (default 8797), --chrome <path>
//
// --counts: node only, the stepper alone. For droplets 0, 0.2, 0.5, 0.75 and 1: drops at once (mean after 5 s, most),
//   drops made in 60 s, the largest radius, and the CPU time of a step, at 60 and at 120 Hz.
// --start: three fresh page loads each, __qa.shifter.load (ms in init, from init to the programs ready, the first
//   picture's own call, from it to the next frame). With --ref, the same for that commit's experiments/ (a detached git
//   worktree in the temp folder, removed after), so a change's own cost shows beside run-to-run noise. Two rounds.
// --gpu: EXT_disjoint_timer_query_webgl2 round each requestAnimationFrame callback (the scene's whole frame), as
//   47-tiger-leaves-check --gpu, in real time; the last 360 frames' p50, p95 and max after 14 s, and the drops at once.
//   Droplets 0, 0.5, 1, twice, then 42 Cake Three as a reference. Render scale 0.5 (the default).
// --light: 960x540 under ?capture=1 on the stepped clock (STEPPER, 1/60 s a step), 8 frames at beats 16 to 44 for
//   droplets 0, 0.5 and 1: the share of pixels with any channel >= 254 (the worst frame), and the mean Rec. 709 luma of
//   the 8-bit values as % of white (mean and brightest frame). The box's lum and clip rows count their own way; this
//   compares the knob's ends. Needs ffmpeg.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { ROOT, EXP, DEFAULT_CHROME, checkPort, launchChrome } from '../tools/headless-lib.mjs';
import { STEPPER } from '../qa/runner/test/flow-lab-proof-lib.mjs';
import * as M from './43-shape-shifter-three-math.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const PORT = checkPort(opt('--port', '8797')), CHROME = opt('--chrome', DEFAULT_CHROME);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BASEQ = { s: '43-shape-shifter-three', clock: 'metronome', audio: 'clock', seed: '1', bpm: '120' };
const f2 = x => x.toFixed(2);

// a static server over one experiments/ folder (this checkout's, or a --ref worktree's)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.wasm': 'application/wasm' };
async function serve(dir, port) {
  const srv = http.createServer((req, res) => {
    const p = path.normalize(path.join(dir, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (!p.startsWith(dir + path.sep) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
  });
  await new Promise((r, j) => { srv.once('error', j); srv.listen(port, '127.0.0.1', r); });
  return { base: `http://127.0.0.1:${port}`, close: () => { srv.closeAllConnections(); srv.close(); } };
}

function counts() {
  for (const hz of [60, 120]) for (const k of [0, 0.2, 0.5, 0.75, 1]) {
    const s = M.createStepper(); s.reset(1); let sum = 0, most = 0, n = 0, rMax = 0, ms = 0, F;
    for (let i = 0; i < 60 * hz; i++) {
      const t = i / hz, t0 = performance.now();
      F = s.step({ t, beats: t * 2, controls: { beatGain: 1, drops: k } }); ms += performance.now() - t0;
      if (t > 5) { sum += F.drops.length; most = Math.max(most, F.drops.length); n++; for (const d of F.drops) rMax = Math.max(rMax, d.r); }
    }
    console.log(`${hz} Hz, droplets ${k}: at once mean ${(sum / n).toFixed(1)}, most ${most}; made ${F.metrics.dropsMade}; largest r ${rMax.toFixed(3)}; step ${(ms / (60 * hz)).toFixed(3)} ms`);
  }
}

async function main() {
  if (args.includes('--counts')) return counts();
  const chrome = await launchChrome({ path: CHROME, prefix: 'shifter43-check-', name: '43-shape-shifter-three-check' });
  const errs = [];
  chrome.on(m => { if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
  let srv = null, wt = null;
  try {
    if (args.includes('--start')) {
      const ref = opt('--ref', null);
      if (ref) { wt = fs.mkdtempSync(path.join(os.tmpdir(), 'shifter43-ref-')); execFileSync('git', ['-C', ROOT, 'worktree', 'add', '-q', '--detach', wt, ref]); }
      const trees = [['this checkout', EXP], ...(wt ? [[`ref ${ref}`, path.join(wt, 'experiments')]] : [])];
      for (let round = 1; round <= 2; round++) for (const [label, dir] of trees) {
        srv = await serve(dir, PORT);
        for (let n = 0; n < 3; n++) {
          const q = new URLSearchParams({ ...BASEQ, capture: '1', x: String(n) });
          const page = await chrome.openPage({ url: `${srv.base}/scene.html?${q}`, width: 960, height: 540, domains: ['Runtime'] });
          let L = null;
          for (let i = 0; i < 300 && !(L && L.next >= 0); i++) { await sleep(50); L = await page.evaluate(`window.__qa && __qa.shifter && __qa.shifter.load`).catch(() => null); }
          console.log(`round ${round}, ${label}, load ${n}: init ${Math.round(L?.init)} ms, compile ${Math.round(L?.compile)} ms, first ${Math.round(L?.first)} ms, next ${Math.round(L?.next)} ms`);
          await page.close();
        }
        srv.close(); srv = null;
      }
    } else if (args.includes('--gpu')) {
      const [W, H] = opt('--size', '2560x1440').split('x').map(Number);
      const INIT = `(() => { const gp = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, o) { const g = gp.call(this, k, o);
        if (k === 'webgl2' && g && !window.__tq) { const ext = g.getExtension('EXT_disjoint_timer_query_webgl2'); window.__tq = { ext, ms: [], live: [] };
          const raf = window.requestAnimationFrame.bind(window), pend = [];
          window.requestAnimationFrame = cb => raf(t => { if (!ext) return cb(t);
            for (const p of pend.slice()) if (g.getQueryParameter(p[0], g.QUERY_RESULT_AVAILABLE)) { if (!g.getParameter(ext.GPU_DISJOINT_EXT)) { window.__tq.ms.push(g.getQueryParameter(p[0], g.QUERY_RESULT) / 1e6); window.__tq.live.push(p[1]); } g.deleteQuery(p[0]); pend.splice(pend.indexOf(p), 1); }
            const q = g.createQuery(); g.beginQuery(ext.TIME_ELAPSED_EXT, q); try { cb(t); } finally { g.endQuery(ext.TIME_ELAPSED_EXT); pend.push([q, window.__qa && __qa.shifter ? __qa.shifter.drops : -1]); } }); }
        return g; }; })();`;
      srv = await serve(EXP, PORT);
      for (const k of ['0', '0.5', '1', '0', '0.5', '1', 'cake']) {
        const q = new URLSearchParams(k === 'cake' ? { ...BASEQ, s: '42-cake-three' } : { ...BASEQ, drops: k });
        const page = await chrome.openPage({ url: `${srv.base}/scene.html?${q}`, width: W, height: H, init: INIT, domains: ['Runtime'] });
        await sleep(14000);
        const r = await page.evaluate(`(() => { const t = window.__tq; if (!t || !t.ext) return null; const m = t.ms.slice(-360), lv = t.live.slice(-360), s = m.slice().sort((a, b) => a - b);
          const c = document.querySelector('canvas'); return { n: s.length, p50: s[s.length >> 1], p95: s[Math.floor(s.length * 0.95)], max: s.at(-1), live: lv.reduce((a, b) => a + b, 0) / lv.length, canvas: [c.width, c.height] }; })()`);
        const label = k === 'cake' ? '42 Cake Three (reference)' : `droplets ${k}`;
        console.log(r ? `${label}: p50 ${f2(r.p50)} ms, p95 ${f2(r.p95)} ms, max ${f2(r.max)} ms (${r.n} frames, canvas ${r.canvas.join('x')}${k === 'cake' ? '' : `, ${r.live.toFixed(1)} drops at once`})` : `${label}: no timer query on this GPU`);
        await page.close();
      }
    } else if (args.includes('--light')) {
      srv = await serve(EXP, PORT);
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'shifter43-light-'));
      for (const k of ['0', '0.5', '1']) {
        const q = new URLSearchParams({ ...BASEQ, capture: '1', drops: k });
        const page = await chrome.openPage({ url: `${srv.base}/scene.html?${q}`, width: 960, height: 540, init: STEPPER, domains: ['Runtime'] });
        for (let i = 0; i < 150; i++) { if (await page.evaluate(`!!(window.__flowStep && window.__qa && __qa.clock && document.readyState === 'complete')`).catch(() => false)) break; await sleep(100); }
        for (let i = 0; i < 200; i++) { if (await page.evaluate(`(__flowStep.advance(), __flowStep.frame(), !!(__qa.shifter && __qa.shifter.compiled))`).catch(() => false)) break; await sleep(50); }
        let worstClip = 0, lumSum = 0, lumMax = 0, n = 0, st = { b: 0 };
        for (const at of [16, 20, 24, 28, 32, 36, 40.27, 44]) {
          while (st.b < at) st = await page.evaluate(`(() => { const to = ${at}; for (let j = 0; j < 10 && __qa.beats < to; j++) { __flowStep.advance(); __flowStep.frame(); } return { b: __qa.beats }; })()`);
          const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 960, height: 540, scale: 1 } }, page.sessionId);
          const png = path.join(tmp, `f.png`); fs.writeFileSync(png, Buffer.from(data, 'base64'));
          const px = execFileSync('ffmpeg', ['-v', 'error', '-i', png, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 << 20 });
          let clip = 0, lum = 0; const N = px.length / 3;
          for (let i = 0; i < px.length; i += 3) { const r = px[i], g = px[i + 1], b = px[i + 2]; if (r >= 254 || g >= 254 || b >= 254) clip++; lum += 0.2126 * r + 0.7152 * g + 0.0722 * b; }
          const l = 100 * lum / N / 255; worstClip = Math.max(worstClip, 100 * clip / N); lumSum += l; lumMax = Math.max(lumMax, l); n++;
        }
        console.log(`droplets ${k}: worst clipped ${worstClip.toFixed(3)} %, mean luminance ${f2(lumSum / n)} %, brightest frame ${f2(lumMax)} % (${n} frames, beats 16 to 44)`);
        await page.close();
      }
      fs.rmSync(tmp, { recursive: true, force: true });
    } else { console.error('usage: --counts | --start [--ref <commit>] | --gpu [--size WxH] | --light   [--port n] [--chrome path]'); process.exitCode = 2; }
  } finally {
    if (srv) srv.close();
    if (wt) execFileSync('git', ['-C', ROOT, 'worktree', 'remove', '--force', wt]);
    console.log(errs.length ? `page errors: ${errs.slice(0, 5).join(' | ')}` : 'no page errors');
    if (errs.length) process.exitCode = 1;
    await chrome.close();
  }
}
await main();
