#!/usr/bin/env node
// tools/start-time.mjs: a three.js scene's start on this Mac, for a pull request that says its start time did not grow
// (#636: 48 onto the kit; 44's own is tools/rider-strip-44.mjs --perf). Measured from outside the scene, so it needs
// nothing of it but createScene() and qa.compiled: init (the synchronous call: the renderer, the targets, the build, the
// compile asked for) and compiled (init's end to qa.compiled true, polled every 2 ms), then the frame time over 600
// frames, each timed until the GPU has drawn it (a 1-pixel readPixels), p50 and p95 in ms.
//
//   node tools/start-time.mjs <NN-name> [--runs 3] [--chrome <path>]
//
// Each run is a fresh page (its own canvas and context, so nothing is warm from the run before) in this tool's own
// muted headless Chrome over this checkout's experiments/ (tools/headless-lib.mjs: never the show's port, never
// ?muted=1, closed on every exit path). 960x540, seed 1, the scene's default render scale, a stepped clock at 120 bpm,
// 60 frames a second, a kick on each beat, every control at its default. To compare two checkouts, run each in turn
// (main, branch, main, ...): the numbers are this machine's at that moment. Exit 1 on a page error or a scene that
// did not compile within 30 s (compiled is read when the wait ends; no frames are timed then, and the scene is
// disposed on every path).
import { DEFAULT_CHROME, serveExperiments, launchChrome } from './headless-lib.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const NAME = args.find(a => /^\d\d-[\w-]+$/.test(a)), RUNS = Math.max(1, +opt('--runs', 3) || 3), CHROME = opt('--chrome', DEFAULT_CHROME);
if (!NAME) { console.error('usage: node tools/start-time.mjs <NN-name> [--runs 3] [--chrome <path>]'); process.exit(2); }
const W = 960, H = 540;

const PAGE = `window.__start = async () => {
  const S = await import('/${NAME}.mjs');
  document.body.innerHTML = ''; document.body.style.margin = '0';
  const c = document.createElement('canvas'); c.width = ${W}; c.height = ${H}; document.body.appendChild(c);
  const gl = c.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
  const sc = S.createScene(), t0 = performance.now();
  try {
    sc.init(gl, { width: ${W}, height: ${H}, seed: 1 });
    const t1 = performance.now();
    while (!sc.qa.compiled && performance.now() - t1 < 30000) await new Promise(r => setTimeout(r, 2));
    // read at the wait's end: a compile that lands during the frames below would hide the timeout
    const t2 = performance.now(), compiled = !!sc.qa.compiled, out = { compiled, init: t1 - t0, compile: t2 - t1, p50: null, p95: null };
    if (!compiled) return out;
    const ms = [], px = new Uint8Array(4);
    for (let f = 0; f < 600; f++) {
      const beats = f / 30, prev = (f - 1) / 30, t = beats / 2, k = f > 0 && Math.floor(beats) > Math.floor(prev) ? [0] : [], a = performance.now();
      sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: k, hats: [], beatWeight: 1, energy: { kick: 0, level: 0.5, bands: {} }, controls: {} });
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);   // waits for the GPU (Chrome's finish does not)
      ms.push(performance.now() - a);
    }
    const s = ms.sort((x, y) => x - y), q = p => Math.round(s[Math.floor(p * (s.length - 1))] * 100) / 100;
    return { ...out, p50: q(0.5), p95: q(0.95) };
  } finally { sc.dispose(); }   // on a throw too (a rejected compile fails the first frame)
};`;

const srv = await serveExperiments();
const chrome = await launchChrome({ path: CHROME, prefix: 'start-time-', name: 'start-time' });
let failed = 0;
try {
  for (let run = 1; run <= RUNS; run++) {
    const p = await chrome.openPage({ url: `${srv.base}/${NAME}.mjs`, width: W, height: H, domains: ['Runtime'] });
    chrome.on(m => { if (m.sessionId === p.sessionId && m.method === 'Runtime.exceptionThrown') { failed = 1; console.error(`run ${run}: ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`); } });
    for (let i = 0; i < 50; i++) { try { if (await p.evaluate('document.readyState') === 'complete') break; } catch { /* navigating */ } await new Promise(r => setTimeout(r, 100)); }
    await chrome.send('Page.bringToFront', {}, p.sessionId);   // a page behind is slowed
    await p.evaluate(PAGE);
    const r = await p.evaluate('window.__start()');
    if (!r.compiled) { console.error(`run ${run}: not compiled within 30 s (init ${Math.round(r.init)} ms); no frames timed`); failed = 1; await p.close(); continue; }
    console.log(`${NAME} run ${run}: init ${Math.round(r.init)} ms, compiled ${Math.round(r.compile)} ms after init; frame p50 ${r.p50} ms, p95 ${r.p95} ms`);
    await p.close();
  }
} finally {
  await chrome.close(); await srv.close();
}
process.exitCode = failed;
