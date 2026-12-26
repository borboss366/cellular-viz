#!/usr/bin/env node
// tools/blender/compare-cakes.mjs: headless three-cake comparison & measurements for #609 (26 Dec comment):
//   1. 35 · Strawberry Cake (ray-marched)
//   2. 42 · Cake Three (code-built, default)
//   3. 42 · Cake Three (?cake=glb, Blender 5.3.1 model)
//
// Uses tools/headless-lib.mjs (its own muted headless Chrome with --mute-audio, closed on every exit path,
// 127.0.0.1 server on --port 8800 by default, never 8790, never ?muted=1).
//
// Produces in out/comparison/ (gitignored):
//   - stills/<cake>-<shot>.png   (whole, halves, quarters, sixteenths, close-cut, close-berry, candle)
//   - three-cakes-strip.png      (and three-cakes-strip-quarter.jpg: side-by-side contact sheet)
//   - 35-raymarched-10s.mp4, 42-code-10s.mp4, 42-blender-10s.mp4  (10 s, 30 fps, H.264 yuv420p, beats 14..34)
//   - metrics.json               (slot switch lock/load ms against the 1000 ms gate, GPU timer & rAF p50/p95 ms)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, DEFAULT_CHROME, serveExperiments, launchChrome } from '../headless-lib.mjs';
import { STEPPER } from '../../qa/runner/test/flow-lab-proof-lib.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const PORT = Number(opt('--port', '8800'));
const BENCH_ONLY = args.includes('--bench-only');
const SKIP_CLIPS = args.includes('--no-clips') || BENCH_ONLY;
const SKIP_BENCH = args.includes('--no-bench');
const OUT = path.resolve(opt('--out', path.join(ROOT, 'out', 'comparison')));
const STILLS_DIR = path.join(OUT, 'stills');
const W = 960, H = 540;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const CAKES = [
  { key: '35-raymarched', title: '35 · Ray-marched (raw WebGL2)', scene: '35-strawberry-cake', extra: {} },
  { key: '42-code', title: '42 · Code-built (three.js r187)', scene: '42-cake-three', extra: {} },
  { key: '42-blender', title: '42 · Blender-made (?cake=glb)', scene: '42-cake-three', extra: { cake: 'glb' } },
];

// Close-up camera overrides [az, el, dist, ty]:
//   close-cut:   beat 23 (halves swung open +/-0.6 rad), looking right into the open layered cut faces & jam meniscus
//   close-berry: beat 8 (whole cake), aimed along the ray through a top strawberry & adjacent piped rosette
// Note: 35 places its 4 berries at angles pi/4 + k*pi/2 (r=0.42), while 42 places its 4 berries on wedge01/05/09/13
// (j=5 -> angle 3*pi/16, r=0.485). With orbit=0, st.az for seed 1 is (M.unit(1, 11) - 0.5)*0.8, or qaCam overrides cam directly!
const SHOTS = [
  { key: 'whole', label: 'Whole cake · beat 8.0 (bar 3)', beat: 8.0, query: {} },
  { key: 'halves', label: 'Halves open · beat 23.0 (bar 6)', beat: 23.0, query: {} },
  { key: 'quarters', label: 'Quarters · beat 39.2 (bar 10)', beat: 39.2, query: {} },
  { key: 'sixteenths', label: '16ths apart · beat 71.1 (bar 18)', beat: 71.1, query: {} },
  {
    key: 'close-cut',
    label: 'Close-up: cut face & jam · beat 23.0',
    beat: 23.0,
    query: { renderScale: '1' },
    cam42: [0.16, 0.19, 1.72, 0.46],
    cam35: [0.16, 0.19, 1.72, 0.46],
  },
  {
    key: 'close-berry',
    label: 'Close-up: strawberry & rosette · beat 8.0',
    beat: 8.0,
    query: { renderScale: '1' },
    // World berry center sits at y = BASE_Y (0.05) + H (0.90) + 0.11 = 1.06, r = 0.485 (42) / 0.42 (35):
    // ty = 0.94, el = 0.25 -> y_ray(0.485) = 0.94 + 0.485*0.255 = 1.064, framing the foreground hero strawberry dead-center!
    cam42: [0.982, 0.25, 1.18, 0.94],
    cam35: [0.855, 0.25, 1.18, 0.95],
  },
  { key: 'candle', label: 'Candlelight (colour=1) · beat 39.2', beat: 39.2, query: { colour: '1' } },
];

// For 35-strawberry-cake (untouched), override the uCam uniform in WebGL2 when window.__overrideCam35 is set
function makeInitScript(cam35 = null) {
  const hook35 = cam35 ? `
(() => {
  const target = new Float32Array(${JSON.stringify(cam35)});
  const origLoc = WebGL2RenderingContext.prototype.getUniformLocation;
  const uCamLocs = new WeakSet();
  WebGL2RenderingContext.prototype.getUniformLocation = function (prog, name) {
    const loc = origLoc.call(this, prog, name);
    if (loc && name === 'uCam') uCamLocs.add(loc);
    return loc;
  };
  const origU4 = WebGL2RenderingContext.prototype.uniform4fv;
  WebGL2RenderingContext.prototype.uniform4fv = function (loc, val, ...rest) {
    if (loc && uCamLocs.has(loc)) return origU4.call(this, loc, target);
    return origU4.call(this, loc, val, ...rest);
  };
})();` : '';
  return `${STEPPER}\n${hook35}`;
}

const STEP_JS = (n, lum = false) => `(() => {
  for (let i = 0; i < ${n}; i++) { __flowStep.advance(); __flowStep.frame(); }
  const out = {
    beats: __qa.beats,
    errors: [].concat((window.__qa && __qa.errors) || []).map(String),
    calm: !!(window.__panic && __panic.mode === 'calm'),
    compiled: __qa.cake ? __qa.cake.compiled : true,
    loaded: __qa.cake ? __qa.cake.loaded : true,
    loadMs: __qa.cake ? __qa.cake.loadMs : null,
  };
  if (${lum}) {
    const c = document.getElementById('c'), t = window.__cmpLuma || (window.__cmpLuma = document.createElement('canvas'));
    if (t.width !== c.width || t.height !== c.height) { t.width = c.width; t.height = c.height; }
    const g = t.getContext('2d', { willReadFrequently: true }); g.clearRect(0, 0, t.width, t.height); g.drawImage(c, 0, 0);
    const d = g.getImageData(0, 0, t.width, t.height).data; let max = 0, sum = 0;
    for (let i = 0; i < d.length; i += 4) { const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; sum += y; if (y > max) max = y; }
    out.lum = { max, mean: sum / (d.length / 4) };
  }
  return out;
})()`;

async function waitPageReady(page, where) {
  let up = false;
  for (let i = 0; i < 150 && !up; i++) {
    up = await page.evaluate(`!!(window.__flowStep && window.__qa && window.__qa.clock && document.readyState === 'complete')`).catch(() => false);
    if (!up) await sleep(50);
  }
  if (!up) throw new Error(`${where}: host did not start`);

  // Wait for async shader compile + GLB load while stepping 2 frames at a time
  const t0 = Date.now();
  let st = await page.evaluate(STEP_JS(1, true));
  while ((st.compiled === false || st.lum.max <= 8) && Date.now() - t0 < 12000) {
    if (st.errors.length || st.calm) throw new Error(`${where}: ${st.errors.join(' | ') || 'calm'}`);
    await sleep(40);
    st = await page.evaluate(STEP_JS(2, true));
  }
  if (st.errors.length || st.calm) throw new Error(`${where}: ${st.errors.join(' | ') || 'calm'}`);
  if (st.lum.max <= 8) throw new Error(`${where}: remained black (max luma ${st.lum.max})`);
  return st;
}

async function stepToBeat(page, curBeats, targetBeat) {
  let b = curBeats, last = null;
  for (let guard = 0; guard < 12; guard++) {
    const diff = targetBeat - b;
    const frames = Math.round(diff * 30);
    if (frames <= 0) break;
    // Measure luma in the SAME task that stepped the last frame (preserveDrawingBuffer is false!)
    last = await page.evaluate(STEP_JS(frames, true));
    b = last.beats;
  }
  return last || page.evaluate(STEP_JS(1, true));
}

async function captureStill(chrome, base, cake, shot) {
  const qObj = {
    s: cake.scene,
    clock: 'metronome',
    audio: 'clock',
    capture: '1',
    seed: '1',
    bpm: '120',
    ...cake.extra,
    ...shot.query,
  };
  if (cake.scene === '42-cake-three' && shot.cam42) qObj.qaCam = shot.cam42.join(',');
  // Start 3 bars (~6 s = 180 frames) before target beat so the 1.5 s fade-in is 100% complete at shot.beat
  const startBar = Math.max(0, Math.floor((shot.beat - 6) / 4));
  if (startBar > 0) qObj.startBar = String(startBar);

  const q = new URLSearchParams(qObj);
  const cam35 = cake.scene === '35-strawberry-cake' && shot.cam35 ? shot.cam35 : null;
  const page = await chrome.openPage({ url: `${base}/scene.html?${q}`, width: W, height: H, init: makeInitScript(cam35), domains: ['Runtime'] });
  try {
    const st0 = await waitPageReady(page, `${cake.key}/${shot.key}`);
    const st1 = await stepToBeat(page, st0.beats, shot.beat);
    const clip = { x: 0, y: 0, width: W, height: H, scale: 1 };
    const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip }, page.sessionId);
    const file = path.join(STILLS_DIR, `${cake.key}-${shot.key}.png`);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    return { file, data, beats: st1.beats, lum: st1.lum, loadMs: st1.loadMs };
  } finally {
    await page.close();
  }
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

async function buildComparisonSheet(chrome, matrix) {
  const rowsHtml = SHOTS.map(shot => {
    const cells = CAKES.map(cake => {
      const item = matrix[`${cake.key}:${shot.key}`];
      const lbl = `${cake.key} · beat ${item.beats.toFixed(2)} · mean luma ${(100 * item.lum.mean / 255).toFixed(1)}%`;
      return `<div class="cell"><img src="data:image/png;base64,${item.data}"><div class="lbl">${esc(lbl)}</div></div>`;
    }).join('');
    return `<div class="rowTitle">${esc(shot.label)}</div>${cells}`;
  }).join('');

  const html = `<!doctype html><html><head><style>
    body { margin: 0; padding: 16px; background: #100c14; color: #eee; font: 20px/1.35 system-ui, -apple-system, sans-serif; width: max-content; }
    .hdr { margin: 0 0 12px; font-size: 26px; font-weight: 600; }
    .hdr small { display: block; font-size: 17px; font-weight: 400; color: #aaa; margin-top: 4px; }
    .colHdrs { display: grid; grid-template-columns: repeat(3, ${W}px); gap: 10px; margin-bottom: 6px; }
    .colHdr { font-size: 22px; font-weight: 600; color: #ff7ab8; padding: 6px 10px; background: #1d1226; border-radius: 6px; }
    .grid { display: grid; grid-template-columns: repeat(3, ${W}px); gap: 10px; }
    .rowTitle { grid-column: 1 / -1; margin: 10px 0 2px; font-size: 21px; color: #9fd; font-weight: 600; }
    .cell img { display: block; width: ${W}px; height: ${H}px; background: #000; }
    .lbl { height: 34px; line-height: 34px; padding: 0 10px; background: #08050a; color: #ccc; font: 16px/34px ui-monospace, Menlo, monospace; }
  </style></head><body>
    <div class="hdr">Three Cakes Comparison (#609): 35 Ray-marched vs 42 Code-built vs 42 Blender-made (?cake=glb)
      <small>Stepped clock · seed 1 · 120 bpm · identical beats &amp; knobs · close-ups at renderScale=1</small>
    </div>
    <div class="colHdrs">${CAKES.map(c => `<div class="colHdr">${esc(c.title)}</div>`).join('')}</div>
    <div class="grid">${rowsHtml}</div>
  </body></html>`;

  const sheetW = 3 * W + 2 * 10 + 32;
  const page = await chrome.openPage({ url: 'about:blank', width: sheetW, height: 900 });
  try {
    const { frameTree } = await chrome.send('Page.getFrameTree', {}, page.sessionId);
    await chrome.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html }, page.sessionId);
    await page.evaluate(`Promise.all([...document.querySelectorAll('img')].map(i => i.decode()))`);
    const size = await page.evaluate(`({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight })`);
    await chrome.send('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: 1, mobile: false }, page.sessionId);
    const clip = { x: 0, y: 0, width: size.w, height: size.h };
    const full = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 } }, page.sessionId);
    const quarter = await chrome.send('Page.captureScreenshot', { format: 'jpeg', quality: 86, clip: { ...clip, scale: 0.25 } }, page.sessionId);
    const pngPath = path.join(OUT, 'three-cakes-strip.png');
    const jpgPath = path.join(OUT, 'three-cakes-strip-quarter.jpg');
    fs.writeFileSync(pngPath, Buffer.from(full.data, 'base64'));
    fs.writeFileSync(jpgPath, Buffer.from(quarter.data, 'base64'));
    return { pngPath, jpgPath };
  } finally {
    await page.close();
  }
}

async function captureClip10s(chrome, base, cake) {
  // 10 s at 30 fps (every 2nd 60 Hz stepper tick) = 300 frames = 20 beats (beats 14.0 .. 34.0: whole -> cracks -> drop -> halves hop -> close)
  const q = new URLSearchParams({
    s: cake.scene,
    clock: 'metronome',
    audio: 'clock',
    capture: '1',
    seed: '1',
    bpm: '120',
    startBar: '2',  // beat 8 -> settled by beat 14
    ...cake.extra,
  });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `cake-clip-${cake.key}-`));
  const page = await chrome.openPage({ url: `${base}/scene.html?${q}`, width: W, height: H, init: makeInitScript(null), domains: ['Runtime'] });
  try {
    const st0 = await waitPageReady(page, `${cake.key}/clip`);
    await stepToBeat(page, st0.beats, 14.0);
    const clip = { x: 0, y: 0, width: W, height: H, scale: 1 };
    for (let f = 0; f < 300; f++) {
      if (f > 0) await page.evaluate(STEP_JS(2, false));  // 2 x (1/60 s) = 1/30 s per video frame
      const { data } = await chrome.send('Page.captureScreenshot', { format: 'jpeg', quality: 92, clip }, page.sessionId);
      fs.writeFileSync(path.join(tmpDir, `f-${String(f).padStart(4, '0')}.jpg`), Buffer.from(data, 'base64'));
    }
    const mp4Path = path.join(OUT, `${cake.key}-10s.mp4`);
    execFileSync('ffmpeg', [
      '-v', 'error', '-y',
      '-framerate', '30',
      '-i', path.join(tmpDir, 'f-%04d.jpg'),
      '-c:v', 'libx264',
      '-preset', 'fast',
      '-crf', '20',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      mp4Path,
    ]);
    return mp4Path;
  } finally {
    await page.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function measureSlotSwitch(chrome, base) {
  // Exact slot-smoke contract: clock-publish.html?bpm=128 + slot.html?slot=A in the same browser instance,
  // switching 6 times back and forth between 42 (code) and 42 (?cake=glb), checking lockMs <= 1000 ms!
  const pub = await chrome.openPage({ url: `${base}/clock-publish.html?bpm=128`, width: 640, height: 360, domains: ['Runtime'] });
  const slot = await chrome.openPage({ url: `${base}/slot.html?slot=A`, width: W, height: H, domains: ['Runtime'] });
  try {
    for (let i = 0; i < 100; i++) {
      const ok = await slot.evaluate(`!!(window.__slot && window.__qa && window.__qa.slot && window.__qa.slot.switches && window.__qa.slot.switches.length >= 1 && !window.__qa.slot.loading)`).catch(() => false);
      if (ok) break;
      await sleep(50);
    }
    // Load a 2-scene test set alternating 42 code-built and 42 Blender-made on the shared clock (as slot-smoke.test.mjs)
    await slot.evaluate(`(() => {
      const customSet = {
        version: 1,
        defaults: { clock: 'shared', audio: 'clock', capture: '1', beatKnob: '1' },
        scenes: [
          { name: 'Cake Code', page: 'scene.html', query: { s: '42-cake-three', orbitKnob: '2', spreadKnob: '3', colourKnob: '4' } },
          { name: 'Cake Blender', page: 'scene.html', query: { s: '42-cake-three', cake: 'glb', orbitKnob: '2', spreadKnob: '3', colourKnob: '4' } },
        ],
      };
      window.__slot.useSet(customSet, 'cake-ab');
      return true;
    })()`);

    const records = [];
    for (let k = 1; k <= 6; k++) {
      const prevCount = await slot.evaluate(`window.__qa.slot.switches.length`);
      const tSwitch0 = Date.now();
      await pub.evaluate(`window.__qa.publisher.publisher.slot('A', 1)`);
      let sw = null;
      for (let i = 0; i < 120; i++) {
        const cur = await slot.evaluate(`(() => {
          const s = window.__qa.slot;
          if (!s || s.loading || s.switches.length <= ${prevCount}) return null;
          const last = s.switches[s.switches.length - 1];
          const f = document.querySelector('iframe.scene');
          const cq = f && f.contentWindow && f.contentWindow.__qa && f.contentWindow.__qa.cake;
          if (!cq || !cq.compiled) return null;
          return {
            name: last.name,
            timeout: !!last.timeout,
            lockMs: last.lockedAt !== null && last.loadAt !== null ? +(last.lockedAt - last.loadAt).toFixed(1) : null,
            showMs: last.lockedAt !== null ? +(last.lockedAt - last.t0).toFixed(1) : null,
            cakeMode: cq.cake,
            glbLoadMs: cq.loadMs !== null && cq.loadMs !== undefined ? +cq.loadMs.toFixed(1) : null,
            wallReadyMs: Date.now() - ${tSwitch0},
            lost: s.lost,
            errors: (f.contentWindow.__qa.errors || []).length,
          };
        })()`);
        if (cur) { sw = cur; break; }
        await sleep(25);
      }
      if (!sw) throw new Error(`Slot switch ${k} did not finish & compile within 3 s`);
      records.push(sw);
    }
    return records;
  } finally {
    await slot.close();
    await pub.close();
  }
}

async function measureGpuAndFrameTimes(chrome, base) {
  // Real-time 1920x1080 measurement (both default renderScale=0.5 and full renderScale=1.0),
  // recording EXT_disjoint_timer_query_webgl2 GPU pass ms AND rAF interval ms (as 47-tiger-leaves-check.mjs & frame-time.mjs)
  const TQ_INIT = `(() => {
    const gp = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (k, o) {
      const g = gp.call(this, k, o);
      if (k === 'webgl2' && g && !window.__tq) {
        const ext = g.getExtension('EXT_disjoint_timer_query_webgl2');
        const dbg = g.getExtension('WEBGL_debug_renderer_info');
        const renderer = dbg ? g.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER);
        window.__tq = { ext: !!ext, renderer, gpuMs: [], rafMs: [], jsMs: [] };
        const raf = window.requestAnimationFrame.bind(window), pend = [];
        let lastT = 0;
        window.requestAnimationFrame = cb => raf(t => {
          if (lastT) window.__tq.rafMs.push(t - lastT);
          lastT = t;
          for (let i = pend.length - 1; i >= 0; i--) {
            const p = pend[i];
            if (g.getQueryParameter(p, g.QUERY_RESULT_AVAILABLE)) {
              if (!g.getParameter(ext.GPU_DISJOINT_EXT)) window.__tq.gpuMs.push(g.getQueryParameter(p, g.QUERY_RESULT) / 1e6);
              g.deleteQuery(p); pend.splice(i, 1);
            }
          }
          const t0 = performance.now();
          if (ext) {
            const q = g.createQuery(); g.beginQuery(ext.TIME_ELAPSED_EXT, q);
            try { cb(t); } finally { g.endQuery(ext.TIME_ELAPSED_EXT); pend.push(q); window.__tq.jsMs.push(performance.now() - t0); }
          } else {
            try { cb(t); } finally { window.__tq.jsMs.push(performance.now() - t0); }
          }
        });
      }
      return g;
    };
  })();`;

  const pct = (arr, p) => {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2);
  };

  const results = [];
  for (const cake of CAKES) {
    for (const scale of ['0.5', '1']) {
      const q = new URLSearchParams({
        s: cake.scene,
        clock: 'metronome',
        audio: 'clock',
        capture: '1',
        seed: '1',
        bpm: '120',
        startBar: '5',  // halves open + hopping
        renderScale: scale,
        ...cake.extra,
      });
      const page = await chrome.openPage({ url: `${base}/scene.html?${q}`, width: 1920, height: 1080, init: TQ_INIT, domains: ['Runtime'] });
      try {
        await sleep(2500);  // warm-up + compile + load
        await page.evaluate(`(() => { if (window.__tq) { window.__tq.gpuMs.length = 0; window.__tq.rafMs.length = 0; window.__tq.jsMs.length = 0; } })()`);
        await sleep(4000);  // ~240 frames measured
        const raw = await page.evaluate(`(() => {
          const t = window.__tq || { gpuMs: [], rafMs: [], jsMs: [], renderer: 'unknown' };
          const q = window.__qa && window.__qa.cake;
          return {
            renderer: t.renderer,
            hasTimerQuery: t.ext,
            gpuMs: t.gpuMs,
            rafMs: t.rafMs,
            jsMs: t.jsMs,
            renderSize: q ? q.render : (window.__qa && window.__qa.view ? window.__qa.view.render : null),
            loadMs: q && q.loadMs !== undefined ? q.loadMs : null,
            calls: q ? q.calls : null,
          };
        })()`);
        results.push({
          cake: cake.key,
          renderScale: Number(scale),
          renderSize: raw.renderSize,
          renderer: raw.renderer,
          frames: raw.rafMs.length,
          gpuP50Ms: pct(raw.gpuMs, 0.5),
          gpuP95Ms: pct(raw.gpuMs, 0.95),
          jsP50Ms: pct(raw.jsMs, 0.5),
          jsP95Ms: pct(raw.jsMs, 0.95),
          rafP50Ms: pct(raw.rafMs, 0.5),
          rafP95Ms: pct(raw.rafMs, 0.95),
          loadMs: raw.loadMs !== null ? +raw.loadMs.toFixed(1) : null,
        });
      } finally {
        await page.close();
      }
    }
  }
  return results;
}

fs.mkdirSync(STILLS_DIR, { recursive: true });
const srv = await serveExperiments({ port: PORT });
const chrome = await launchChrome({ path: opt('--chrome', DEFAULT_CHROME), prefix: 'compare-cakes-', name: 'compare-cakes' });
const pageErrs = [];
chrome.on(m => {
  if (m.method === 'Runtime.exceptionThrown') pageErrs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
});

try {
  console.log(`compare-cakes: serving experiments/ on ${srv.base}`);
  const matrix = {};
  let sheet = { pngPath: path.join(OUT, 'three-cakes-strip.png'), jpgPath: path.join(OUT, 'three-cakes-strip-quarter.jpg') };
  if (!BENCH_ONLY) {
    for (const shot of SHOTS) {
      for (const cake of CAKES) {
        const res = await captureStill(chrome, srv.base, cake, shot);
        matrix[`${cake.key}:${shot.key}`] = res;
        console.log(`  still ${cake.key.padEnd(14)} ${shot.key.padEnd(12)} beat ${res.beats.toFixed(2)}  meanLuma ${(100 * res.lum.mean / 255).toFixed(1)}%  maxLuma ${res.lum.max.toFixed(0)}`);
      }
    }
    sheet = await buildComparisonSheet(chrome, matrix);
    console.log(`compare-cakes: wrote strip ${path.relative(ROOT, sheet.pngPath)} and ${path.relative(ROOT, sheet.jpgPath)}`);
  }

  const clips = [];
  if (!SKIP_CLIPS) {
    for (const cake of CAKES) {
      const t0 = Date.now();
      const mp4 = await captureClip10s(chrome, srv.base, cake);
      const kb = (fs.statSync(mp4).size / 1024).toFixed(0);
      console.log(`  clip  ${cake.key.padEnd(14)} -> ${path.relative(ROOT, mp4)} (${kb} KB, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
      clips.push({ cake: cake.key, file: path.relative(ROOT, mp4), bytes: fs.statSync(mp4).size });
    }
  }

  let slotSwitches = null, frameTimes = null;
  if (!SKIP_BENCH) {
    slotSwitches = await measureSlotSwitch(chrome, srv.base);
    console.log('  slot switches (42 code <-> 42 glb, against 1000 ms lock gate):');
    for (const s of slotSwitches) {
      console.log(`    ${s.name.padEnd(13)} mode=${s.cakeMode}  lockMs=${s.lockMs}  showMs=${s.showMs}  glbLoadMs=${s.glbLoadMs}  wallReadyMs=${s.wallReadyMs}  errors=${s.errors}`);
    }
    frameTimes = await measureGpuAndFrameTimes(chrome, srv.base);
    console.log('  1080p frame & GPU times on Mac:');
    for (const f of frameTimes) {
      console.log(`    ${f.cake.padEnd(14)} scale=${f.renderScale} (${(f.renderSize || []).join('x')})  gpu p50=${f.gpuP50Ms} p95=${f.gpuP95Ms} ms  js p95=${f.jsP95Ms} ms  raf p95=${f.rafP95Ms} ms  loadMs=${f.loadMs}`);
    }
  }

  const prevMetrics = BENCH_ONLY && fs.existsSync(path.join(OUT, 'metrics.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'metrics.json'), 'utf8')) : {};
  const metricsOut = {
    ...prevMetrics,
    at: new Date().toISOString(),
    ...(BENCH_ONLY ? {} : {
      stills: Object.fromEntries(Object.entries(matrix).map(([k, v]) => [k, { file: path.relative(ROOT, v.file), beats: +v.beats.toFixed(3), meanLumaPct: +(100 * v.lum.mean / 255).toFixed(2), maxLuma: +v.lum.max.toFixed(1), loadMs: v.loadMs }])),
      strip: path.relative(ROOT, sheet.pngPath),
      clips,
    }),
    slotSwitches,
    frameTimes,
    pageErrors: pageErrs,
  };
  fs.writeFileSync(path.join(OUT, 'metrics.json'), JSON.stringify(metricsOut, null, 2) + '\n');
  if (pageErrs.length) {
    console.error('compare-cakes: page errors:\n' + pageErrs.join('\n'));
    process.exitCode = 1;
  }
} finally {
  await chrome.close();
  srv.close();
}
