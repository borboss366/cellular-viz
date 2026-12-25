#!/usr/bin/env node
// tools/canyon45-compare.mjs: scene 45 Zeta Canyon against the canyon of 11-riemann-show.html, which it replaces on the
// scene host (the old page is not edited; it stays as it is). Every number in the 45 pull request comes from here.
// Each page runs in this tool's own muted headless Chrome over this checkout's experiments/ (tools/headless-lib.mjs:
// never the show's port, never ?muted=1, closed on every exit path), on the stepped clock of scene-strip
// (STEPPER, qa/runner/test/flow-lab-proof-lib.mjs) at 120 bpm, so both are at the same beat to the frame.
//
//   node tools/canyon45-compare.mjs stills [--beats 21.5,36.13,40.23] [--port 0|8791..]
//       today's page and the scene at each beat, 960x540 screenshots, side by side, into out/canyon45/
//       (old-b<beat>.png, new-b<beat>.png, pair-b<beat>.png); per frame: white share (all channels >= 245) and mean luma
//   node tools/canyon45-compare.mjs old [--seconds 24]
//       today's page: per frame the white share; with a debug copy of its own canyon shader (read from the live program,
//       drawn into a float target with the same uniforms): the ring sum where it is white and elsewhere, the colour
//       before the 8-bit clamp, the clipped ground pixels with and without the ring-glow line, the holes (no ground,
//       ground above in the same column) with 180 march steps and with 720
//   node tools/canyon45-compare.mjs new [--seconds 24] [--query k=v]
//       the scene with ?qaDebug=1: the worst frame's holes (and, on their own worst frame, the holes that show), rays
//       out of steps, ground pixels at 1 in two or more channels before the final pass; the white share of every
//       frame, read at 960x540 as the old page's is (the window's size; the old page's canvas is that size)
//   node tools/canyon45-compare.mjs cost
//       on a page with no WebGL of its own, in this tool's fresh Chrome profile (a cold shader cache): the module's
//       import, init (compile, the terrain bake synced) cold and then warm, the first frame synced, and a frame at
//       2560x1440 at render scale 0.5 and 1 (synced with a 1-px read), median of 120 after 30; this Mac's GPU, not the
//       box's. Exit 1 when import + cold init + first frame pass the one-second rule (1000 ms)
//   node tools/canyon45-compare.mjs light [--seconds 24] [--from beats] [--shift bars] [--query k=v] [--rows file]
//       the box's comfort rows (10-degree window mean, its rise in 100 ms), see the mode below
//   node tools/canyon45-compare.mjs chrome
//       the plan's checks that need a real GPU: dispose (every texture, framebuffer, program, shader the scene made is
//       deleted: the context's create and delete calls counted), another scene drawing on the same context after it,
//       the canyon drawing right after a scene that left depth, blend, scissor, culling and a VAO on, and an init that
//       throws (a forced shader error, a framebuffer that is not complete) freeing what it made; then the host's panic
//       path on scene.html (an init that throws: the error in __qa.errors and the calm fallback, not a black frame).
//       Exit 1 when a check fails
//
// Math.random is seeded on today's page only (its camera shake uses it; the scene has none). Needs ffmpeg (stills).
// A measure, not a gate. Exit 1 on a page error.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, serveExperiments, launchChrome } from './headless-lib.mjs';
import { STEPPER } from '../qa/runner/test/flow-lab-proof-lib.mjs';

const args = process.argv.slice(2), mode = args[0];
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
if (!['stills', 'old', 'new', 'cost', 'light', 'chrome'].includes(mode)) { console.error('usage: node tools/canyon45-compare.mjs stills|old|new|cost|light|chrome [--beats a,b] [--seconds n] [--port p]'); process.exit(2); }
const OUT = path.join(ROOT, 'out', 'canyon45');
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const SEEDED = `{ let a = 12345; Math.random = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }`;
// today's page fills a 960x540 window (its own layout is a square with a panel under it)
const FILL = `addEventListener('DOMContentLoaded', () => { const s = document.createElement('style');
  s.textContent = '#wrap{width:100vw!important;height:100vh!important;aspect-ratio:auto!important;margin:0!important}#hud,#panel{display:none!important}body{overflow:hidden}';
  document.head.appendChild(s); });`;

const srv = await serveExperiments({ port: +opt('--port', 0) });
const chrome = await launchChrome({ prefix: 'canyon45-', name: 'canyon45-compare' });
const thrown = [];
chrome.on(m => { if (m.method === 'Runtime.exceptionThrown') thrown.push((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text); });
const PAGES = {
  old: { url: `${srv.base}/11-riemann-show.html?scene=canyon&clock=metronome&audio=clock&bpm=120`, init: `${STEPPER}\n${SEEDED}\n${FILL}`,
    ready: `typeof SCENE_FN === 'object' && document.readyState === 'complete'`, start: `document.getElementById('play').click()`,
    beats: `metronome.playing ? metronome.read().beats : -1`, errors: `__qa.errors.length` },
  new: { url: q => `${srv.base}/scene.html?s=45-zeta-canyon&clock=metronome&audio=clock&capture=1&seed=1&bpm=120${q || ''}`, init: STEPPER,
    ready: `!!(window.__flowStep && window.__qa && window.__qa.clock && document.readyState === 'complete')`, start: `0`,
    beats: `__qa.beats`, errors: `__qa.errors.length` },
};
async function open(name, q = '', size = [960, 540]) {
  const P = PAGES[name], url = typeof P.url === 'function' ? P.url(q) : P.url;
  const page = await chrome.openPage({ url, init: P.init, domains: ['Runtime'], width: size[0], height: size[1] });
  let up = false;
  for (let i = 0; i < 150 && !up; i++) { up = await page.evaluate(P.ready).catch(() => false); if (!up) await sleep(100); }
  if (!up) throw new Error(`${name}: the page did not start`);
  await page.evaluate(`(() => { __flowStep.advance(); __flowStep.frame(); ${P.start}; })()`);
  return page;
}
const stepTo = (page, P, target) => page.evaluate(`(() => { let b = -1; for (let i = 0; i < 20000; i++) { __flowStep.advance(); __flowStep.frame(); b = ${P.beats}; if (b >= ${target}) break; } return b; })()`);
const steps = (page, n) => page.evaluate(`(() => { for (let i = 0; i < ${n}; i++) { __flowStep.advance(); __flowStep.frame(); } })()`);
function pngStats(file) {
  const d = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 << 20 });
  let white = 0, sum = 0; const n = d.length / 3;
  for (let i = 0; i < d.length; i += 3) { if (Math.min(d[i], d[i + 1], d[i + 2]) >= 245) white++; sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; }
  return { white: +(white / n).toFixed(4), meanLuma: +(sum / n).toFixed(1) };
}
let failed = false;
const report = { mode, at: new Date().toISOString() };

if (mode === 'stills') {
  const beats = opt('--beats', '21.5,36.13,40.23').split(',').map(Number).sort((a, b) => a - b);   // the clock only steps forward
  report.frames = [];
  for (const name of ['old', 'new']) {
    const page = await open(name);
    for (const b of beats) {
      const got = await stepTo(page, PAGES[name], b);
      await sleep(150);
      const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' }, page.sessionId);
      const f = path.join(OUT, `${name}-b${b}.png`); fs.writeFileSync(f, Buffer.from(data, 'base64'));
      const extra = name === 'new' ? await page.evaluate(`(() => { const c = __qa.canyon; return { kick: +c.kick.toFixed(3), flash: +c.flash.toFixed(2) }; })()`) : {};
      report.frames.push({ page: name, beat: b, beats: +got.toFixed(3), ...pngStats(f), ...extra });
    }
    if (await page.evaluate(PAGES[name].errors)) failed = true;
    await page.close();
  }
  for (const b of beats) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(OUT, `old-b${b}.png`), '-i', path.join(OUT, `new-b${b}.png`), '-filter_complex', '[0][1]hstack', path.join(OUT, `pair-b${b}.png`)]);
}

if (mode === 'old') {
  const secs = +opt('--seconds', 24), page = await open('old');
  await page.evaluate(`(() => {
    const P = window.__probe = { frames: [], best: null, holes180: 0, holes720: 0 };
    const sh = gl.getAttachedShaders(canyonProg.p).map(s => gl.getShaderSource(s));
    let fs = sh.find(s => s.includes('ripple(p.xz).x')); const vs = sh.find(s => s !== fs);
    fs = fs.replace('vec3 col = sky;', 'vec3 col = sky; float dbgRp = 0.0, dbgPre = 0.0;')
           .replace('float rp = ripple(p.xz).x;', 'float rp = ripple(p.xz).x; dbgRp = rp;')
           .replace('col = mix(sky, col, exp(-b * 0.035));', 'dbgPre = max(col.r, max(col.g, col.b)); col = mix(sky, col, exp(-b * 0.035));')
           .replace(/o = vec4\\(col, 1\\.0\\);\\s*}\\s*$/, 'o = vec4(dbgRp, max(col.r, max(col.g, col.b)), dbgPre, hitD > 0.0 ? 1.0 : -1.0); }');
    const noRing = fs.replace('col += hsv(lz.y / (2.0 * PI) + uPad * 0.25 + 0.08, 0.6, 1.0) * rp * (0.55 + 1.4 * uKick);', '');
    const s720 = fs.replace('i < 180', 'i < 720');
    if (!fs.includes('dbgPre = max') || noRing === fs || s720 === fs) throw new Error('the old canyon shader changed: the probe does not apply');
    const D = { base: program(vs, fs), noRing: program(vs, noRing), s720: program(vs, s720) };
    gl.getExtension('EXT_color_buffer_float');
    const W = canvas.width, H = canvas.height;
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, W, H, 0, gl.RGBA, gl.FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const scratch = document.createElement('canvas'); scratch.width = W; scratch.height = H;
    const fake = { fbo, ctx: scratch.getContext('2d') }, orig = SCENE_FN.canyon; let lastS = null;
    SCENE_FN.canyon = (slot, S) => { lastS = S; return orig(slot, S); };
    const f = new Float32Array(W * H * 4), px = new Uint8Array(W * H * 4);
    function pass(d) {
      const keep = { p: canyonProg.p, u: canyonProg.u }; canyonProg.p = d.p; canyonProg.u = d.u;
      try { orig(fake, lastS); } finally { canyonProg.p = keep.p; canyonProg.u = keep.u; }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, f); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return f;
    }
    function holes(f) { let n = 0; for (let x = 0; x < W; x++) { let top = -1; for (let y = H - 1; y >= 0; y--) if (f[(y * W + x) * 4 + 3] > 0) { top = y; break; } for (let y = 0; y < top; y++) if (f[(y * W + x) * 4 + 3] < 0) n++; } return n; }
    const q = (a, p) => { if (!a.length) return null; const s = Float32Array.from(a).sort(); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(3); };
    const origDraw = window.draw;
    window.draw = now => {
      origDraw(now);
      if (!metronome.playing || !lastS) return;
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let white = 0; for (let i = 0; i < px.length; i += 4) if (Math.min(px[i], px[i + 1], px[i + 2]) >= 245) white++;
      const rec = { beats: +(lastS.bars * 4).toFixed(3), white: +(white / (W * H)).toFixed(4) };
      P.frames.push(rec);
      if (P.frames.length % 30 === 0) { P.holes180 = Math.max(P.holes180, holes(pass(D.base))); P.holes720 = Math.max(P.holes720, holes(pass(D.s720))); }
      if (P.best && rec.white <= P.best.white) return;
      const b = pass(D.base), wRp = [], hRp = [], wPre = []; let clipped = 0, ground = 0;
      for (let i = 0; i < W * H; i++) {
        const j = i * 4; if (b[j + 3] < 0) continue; ground++; if (b[j + 1] >= 1) clipped++;
        if (Math.min(px[j], px[j + 1], px[j + 2]) >= 245) { wRp.push(b[j]); wPre.push(b[j + 2]); } else hRp.push(b[j]);
      }
      const nr = pass(D.noRing); let clippedNoRing = 0; for (let i = 0; i < W * H; i++) if (nr[i * 4 + 3] > 0 && nr[i * 4 + 1] >= 1) clippedNoRing++;
      P.best = { ...rec, ground, clipped, clippedNoRing, ringAtWhite: { p10: q(wRp, 0.1), p50: q(wRp, 0.5), max: q(wRp, 1) }, ringElsewhere: { p50: q(hRp, 0.5) }, beforeClampAtWhite: { p50: q(wPre, 0.5), max: q(wPre, 1) } };
    };
  })()`);
  for (let k = 0; k < secs * 2; k++) await steps(page, 30);
  const P = await page.evaluate(`(() => { const P = window.__probe; return { frames: P.frames, best: P.best, holes180: P.holes180, holes720: P.holes720, errors: __qa.errors.length }; })()`);
  report.old = { frames: P.frames.length, over1pct: P.frames.filter(r => r.white > 0.01).length, whitest: P.best, holesWorst180: P.holes180, holesWorst720: P.holes720 };
  if (P.errors) failed = true;
  await page.close();
}

if (mode === 'new') {
  const secs = +opt('--seconds', 24), nq = opt('--query', ''), page = await open('new', '&qaDebug=1&qaWhite=1' + (nq ? '&' + nq : ''));
  const whites = [];
  for (let k = 0; k < secs * 60; k++) {
    whites.push(await page.evaluate(`(() => { __flowStep.advance(); __flowStep.frame();
      const c = document.getElementById('c'), t = window.__w || (window.__w = document.createElement('canvas')); t.width = 960; t.height = 540;
      const g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0, 960, 540); const d = g.getImageData(0, 0, 960, 540).data; let n = 0;
      for (let i = 0; i < d.length; i += 4) if (Math.min(d[i], d[i + 1], d[i + 2]) >= 245) n++; return n / (960 * 540); })()`));
  }
  const q = await page.evaluate(`(() => ({ debug: __qa.canyon.debug, white: __qa.canyon.white, load: __qa.canyon.load, errors: __qa.errors.length }))()`);
  report.new = { frames: whites.length, readAt: [960, 540], whiteWorst: +Math.max(...whites).toFixed(4), over1pct: whites.filter(w => w > 0.01).length,
    holesShownWorst: q.debug.worst.up, holesShownAt: q.debug.worst.upAt ?? null, whiteFinalWorstPct: q.white.worst, whiteFrames: q.white.frames, whiteFps: q.white.fps, debug: q.debug, load: q.load };
  if (q.errors) failed = true;
  await page.close();
}

// the box's comfort rows (qa/check-shared.mjs), at its settings: a 2560x1440 window at dpr 1, the scene's canvas read
// at its own size, box-averaged in linear light (relative luminance L) to 640x360, a window 10 degrees wide at fov 40
// (160x120, 4:3) at a stride of a quarter window; per frame the brightest window mean (gate 0.80) and the largest rise
// of a window mean over the trailing 100 ms (6 frames at 60 fps; gate 0.25), with the scene's terms at that frame
if (mode === 'light') {
  const secs = +opt('--seconds', 24), q = opt('--query', ''), page = await open('new', q ? '&' + q : '', [2560, 1440]);
  await page.evaluate(`(() => {
    const lut = new Float32Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; lut[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    const GW = 640, GH = 360, WW = 160, WH = 120, SX = 40, SY = 40, NX = (GW - WW) / SX + 1, NY = (GH - WH) / SY + 1;
    const hist = []; const t = document.createElement('canvas'); const g = t.getContext('2d', { willReadFrequently: true });
    window.__light = () => {
      __flowStep.advance(); __flowStep.frame();
      const c = document.getElementById('c'), CW = c.width, CH = c.height;
      if (t.width !== CW || t.height !== CH) { t.width = CW; t.height = CH; }
      g.drawImage(c, 0, 0); const d = g.getImageData(0, 0, CW, CH).data;
      const L = new Float32Array(GW * GH), n = new Float32Array(GW * GH); let sum = 0, luma = 0;
      const cx = new Int32Array(CW); for (let x = 0; x < CW; x++) cx[x] = Math.min(GW - 1, (x * GW / CW) | 0);
      for (let y = 0; y < CH; y++) { const row = Math.min(GH - 1, (y * GH / CH) | 0) * GW;
        for (let x = 0; x < CW; x++) { const i = (y * CW + x) * 4;
          const l = 0.2126 * lut[d[i]] + 0.7152 * lut[d[i + 1]] + 0.0722 * lut[d[i + 2]]; const k = row + cx[x]; L[k] += l; n[k]++; sum += l;
          luma += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; } }
      for (let k = 0; k < L.length; k++) L[k] /= n[k] || 1;
      const I = new Float64Array((GW + 1) * (GH + 1));
      for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) I[(y + 1) * (GW + 1) + x + 1] = L[y * GW + x] + I[y * (GW + 1) + x + 1] + I[(y + 1) * (GW + 1) + x] - I[y * (GW + 1) + x];
      const M = new Float32Array(NX * NY); let win = 0, winAt = 0;
      for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const x0 = i * SX, y0 = j * SY, x1 = x0 + WW, y1 = y0 + WH;
        const m = (I[y1 * (GW + 1) + x1] - I[y0 * (GW + 1) + x1] - I[y1 * (GW + 1) + x0] + I[y0 * (GW + 1) + x0]) / (WW * WH); M[j * NX + i] = m; if (m > win) { win = m; winAt = j * NX + i; } }
      let rise = 0, riseAt = 0;
      for (const H of hist) for (let k = 0; k < M.length; k++) { const r = M[k] - H[k]; if (r > rise) { rise = r; riseAt = k; } }
      hist.push(M); if (hist.length > 6) hist.shift();
      const C = __qa.canyon, xy = k => [(k % NX) * SX * 4, ((k / NX) | 0) * SY * 4];   // at 2560x1440, as the box reports it
      return { beats: +C.beats.toFixed(3), mean: +(sum / (CW * CH)).toFixed(3), luma: +(100 * luma / (CW * CH * 255)).toFixed(2), win: +win.toFixed(3), winAt: xy(winAt), rise: +rise.toFixed(3), riseAt: xy(riseAt),
        kick: +C.kick.toFixed(2), snare: +C.snare.toFixed(2), flash: +C.flash.toFixed(2), veil: +C.veil.toFixed(2), k: C.k, canvas: CW + 'x' + CH };
    };
  })()`);
  const from = +opt('--from', 0);   // beats: step there unmeasured first (the window history starts there)
  if (from > 0) await stepTo(page, PAGES.new, from);
  // --shift bars: a jump of the visual clock as the box's __qa.forceDrop() makes (panic.js: __qaShift; the metronome,
  // and so the kick lanes, stay where they were, so the downbeat and the kick are a fraction of a beat apart after it)
  if (opt('--shift')) await page.evaluate(`window.__qaShift = (window.__qaShift || 0) + ${+opt('--shift')}`);
  const rows = [];
  for (let k = 0; k < secs * 60; k++) rows.push(await page.evaluate('__light()'));
  const top = (key, n = 8) => [...rows].sort((a, b) => b[key] - a[key]).slice(0, n);
  // brightness over the run: mean luma (% of white, Rec. 709 weights on the sRGB values, as the runner's lum.mean) and
  // mean linear L, over every frame, the kick frames (the scene's kick >= 0.3) and the frames off the kick (< 0.1)
  const avg = (a, k) => a.length ? +(a.reduce((s, r) => s + r[k], 0) / a.length).toFixed(3) : null;
  const kickF = rows.filter(r => r.kick >= 0.3), offF = rows.filter(r => r.kick < 0.1);
  const bright = { lumaAll: avg(rows, 'luma'), lumaKick: avg(kickF, 'luma'), lumaOff: avg(offF, 'luma'), meanLAll: avg(rows, 'mean'), meanLKick: avg(kickF, 'mean'), meanLOff: avg(offF, 'mean'), kickFrames: kickF.length, offFrames: offF.length };
  report.light = { query: q, from, shift: +opt('--shift', 0), bright, frames: rows.length, winFail: rows.filter(r => r.win > 0.8).length, riseFail: rows.filter(r => r.rise > 0.25).length,
    meanMax: Math.max(...rows.map(r => r.mean)), winTop: top('win'), riseTop: top('rise') };
  if (opt('--rows')) fs.writeFileSync(opt('--rows'), JSON.stringify(rows));
  const e = await page.evaluate('__qa.errors.length'); if (e) failed = true;
  await page.close();
}

if (mode === 'cost') {
  // a page of this server with no WebGL and no rAF loop of its own (the old page warmed ANGLE's shader cache and ran
  // its own frames): the maths module's source, served as text
  const page = await chrome.openPage({ url: `${srv.base}/45-zeta-canyon-math.mjs` });
  await sleep(500);
  report.cost = await page.evaluate(`(async () => {
    const t0 = performance.now(); const mod = await import('/45-zeta-canyon.mjs?' + Math.random()); const tImport = performance.now() - t0;
    const cv = document.createElement('canvas'); cv.width = 2560; cv.height = 1440;
    const gl = cv.getContext('webgl2', { antialias: false, alpha: false });
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const px = new Uint8Array(4), sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const out = { renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '?', importMs: +tImport.toFixed(1), runs: [] };
    const input = (i, b) => ({ t: i / 60, beats: b, bpb: 4, bpm: 120, controls: {}, beatWeight: 1, energy: { kick: 0 }, lead: { kick: Math.exp(-((b % 1) * 0.5) / 0.15), snare: 0, hat: 0.3 } });
    for (const [rs, cache] of [[0.5, 'cold'], [0.5, 'warm'], [1, 'warm']]) {
      const S = mod.createScene(); S.init(gl, { width: 2560, height: 1440, seed: 1, renderScale: rs }); sync();
      const a0 = performance.now(); S.frame(input(0, 16)); sync(); const first = performance.now() - a0;
      const ts = [];
      for (let i = 1; i < 151; i++) {
        const a = performance.now(); S.frame(input(i, 16 + i * 0.05)); sync();
        if (i > 30) ts.push(performance.now() - a);
      }
      ts.sort((x, y) => x - y);
      const L = S.qa.load;
      out.runs.push({ renderScale: rs, cache, initMs: +L.init.toFixed(1), compileMs: +L.compile.toFixed(1), bakeMs: +L.bake.toFixed(1), firstMsSynced: +first.toFixed(1),
        p50: +ts[60].toFixed(2), p95: +ts[113].toFixed(2), max: +ts.at(-1).toFixed(2) });
      S.dispose();
    }
    const c = out.runs[0]; out.loadMs = +(out.importMs + c.initMs + c.firstMsSynced).toFixed(1); out.loadRule = out.loadMs <= 1000;
    return out;
  })()`);
  if (!report.cost.loadRule) failed = true;
  await page.close();
}

// the plan's real-GPU checks (dispose, a second scene, dirty state before, an init that throws, the host's panic path)
if (mode === 'chrome') {
  const page = await chrome.openPage({ url: `${srv.base}/45-zeta-canyon-math.mjs` });
  await sleep(300);
  report.chrome = await page.evaluate(`(async () => {
    const mod = await import('/45-zeta-canyon.mjs?' + Math.random());
    const KINDS = ['Texture', 'Framebuffer', 'Program', 'Shader', 'Buffer', 'VertexArray', 'Renderbuffer'];
    function counted(gl, { failShader = false, failFramebuffer = false } = {}) {
      const live = new Map();
      for (const k of KINDS) {
        const c = gl['create' + k].bind(gl), d = gl['delete' + k].bind(gl);
        gl['create' + k] = (...a) => { const o = c(...a); if (o) live.set(o, k); return o; };
        gl['delete' + k] = o => { live.delete(o); return d(o); };
      }
      if (failShader) { const ss = gl.shaderSource.bind(gl); gl.shaderSource = (sh, src) => ss(sh, src.includes('uRingMax') ? src + '\\n#error forced by the check' : src); }
      if (failFramebuffer) { let n = 0; const cf = gl.checkFramebufferStatus.bind(gl); gl.checkFramebufferStatus = t => (++n === 2 ? 0 : cf(t)); }
      return live;
    }
    const ctx = () => { const cv = document.createElement('canvas'); cv.width = 960; cv.height = 540; return cv.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true }); };
    const input = (i, b) => ({ t: i / 60, beats: b, bpb: 4, bpm: 120, controls: {}, beatWeight: 1, energy: { kick: 0 }, lead: { kick: 0.5, snare: 0, hat: 0 } });
    const px = (gl, x, y) => { const p = new Uint8Array(4); gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, p); return [...p]; };
    // another scene: one triangle of a flat colour, with its own VAO and buffer
    function other(gl) {
      const vs = gl.createShader(gl.VERTEX_SHADER); gl.shaderSource(vs, '#version 300 es\\nin vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }'); gl.compileShader(vs);
      const fs = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(fs, '#version 300 es\\nprecision mediump float; out vec4 o; void main(){ o = vec4(0.25, 0.5, 0.75, 1.0); }'); gl.compileShader(fs);
      const p = gl.createProgram(); gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao); const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, 960, 540); gl.useProgram(p); gl.drawArrays(gl.TRIANGLES, 0, 3);
      return { p, vao, b, vs, fs };
    }
    const out = {};
    { // dispose, then another scene on the same context
      const gl = ctx(), live = counted(gl), S = mod.createScene();
      S.init(gl, { width: 960, height: 540, seed: 1 }); for (let i = 0; i < 120; i++) S.frame(input(i, 8 + i / 30));
      const made = live.size, ground = px(gl, 480, 60);
      S.dispose();
      const left = [...live.values()];
      const o = other(gl), after = px(gl, 480, 270), err = gl.getError();
      out.dispose = { made, left, groundPixel: ground, otherPixel: after, glError: err,
        ok: made > 0 && left.length === 0 && Math.abs(after[0] - 64) <= 1 && Math.abs(after[1] - 128) <= 1 && Math.abs(after[2] - 191) <= 1 && err === 0 };
    }
    { // a scene that left its state on, then the canyon
      const gl = ctx(), S = mod.createScene();
      const o = other(gl);
      gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT_AND_BACK); gl.enable(gl.BLEND); gl.blendFunc(gl.ZERO, gl.ZERO);
      gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, 1, 1); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.NEVER); gl.bindVertexArray(o.vao);
      S.init(gl, { width: 960, height: 540, seed: 1 });
      gl.enable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.enable(gl.SCISSOR_TEST); gl.enable(gl.DEPTH_TEST); gl.bindVertexArray(o.vao);
      S.frame(input(0, 8.2));
      const g = px(gl, 480, 60), sky = px(gl, 480, 530), err = gl.getError();
      out.dirtyBefore = { groundPixel: g, skyPixel: sky, glError: err, ok: g[0] + g[1] + g[2] > 60 && err === 0 && S.qa.load.bake > 0 };
      S.dispose();
    }
    out.initThrows = [];
    for (const [name, opt] of [['shader', { failShader: true }], ['framebuffer', { failFramebuffer: true }]]) {
      const gl = ctx(), live = counted(gl, opt), S = mod.createScene(); let msg = null;
      try { S.init(gl, { width: 960, height: 540, seed: 1 }); } catch (e) { msg = String(e.message).slice(0, 120); }
      const left = [...live.values()]; S.frame(input(0, 1)); S.dispose();
      out.initThrows.push({ name, threw: msg, left, ok: !!msg && /45 zeta canyon/.test(msg) && left.length === 0 });
    }
    return out;
  })()`);
  await page.close();
  // the host's panic path: scene.html with every framebuffer incomplete, so the scene's init throws
  const host = await chrome.openPage({ url: `${srv.base}/scene.html?s=45-zeta-canyon&capture=1&seed=1`,
    init: `WebGL2RenderingContext.prototype.checkFramebufferStatus = function () { return 0; };`, domains: ['Runtime'] });
  let st = null;
  for (let i = 0; i < 100 && !(st && st.errors.length); i++) { await sleep(100); st = await host.evaluate(`(() => ({ errors: (window.__qa && window.__qa.errors || []).map(e => String(e).slice(0, 120)), panic: window.__panic ? window.__panic.mode : null, auto: window.__panic ? window.__panic.auto : null }))()`).catch(() => null); }
  report.chrome.panic = { ...st, ok: !!st && st.errors.some(e => /45 zeta canyon/.test(e)) && st.panic === 'calm' };
  thrown.length = 0;   // the forced init error is thrown on purpose there
  await host.close();
  const C = report.chrome;
  report.chrome.ok = C.dispose.ok && C.dirtyBefore.ok && C.initThrows.every(x => x.ok) && C.panic.ok;
  if (!report.chrome.ok) failed = true;
}

report.thrown = thrown;
if (thrown.length) failed = true;
fs.writeFileSync(path.join(OUT, `${mode}.json`), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
await chrome.close(); srv.close();
process.exit(failed ? 1 : 0);
