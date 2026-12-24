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
//   node tools/canyon45-compare.mjs new [--seconds 24]
//       the scene with ?qaDebug=1: the worst frame's holes, rays out of steps, ground pixels at 1 in two or more
//       channels before the final pass; the white share of every frame
//   node tools/canyon45-compare.mjs cost
//       the module's import, init (compile, the terrain bake synced), the first frame, and a frame at 2560x1440 at render
//       scale 0.5 and 1 (synced with a 1-px read), median of 120 after 30; this Mac's GPU, not the box's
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
if (!['stills', 'old', 'new', 'cost'].includes(mode)) { console.error('usage: node tools/canyon45-compare.mjs stills|old|new|cost [--beats a,b] [--seconds n] [--port p]'); process.exit(2); }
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
async function open(name, q = '') {
  const P = PAGES[name], url = typeof P.url === 'function' ? P.url(q) : P.url;
  const page = await chrome.openPage({ url, init: P.init, domains: ['Runtime'] });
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
  const secs = +opt('--seconds', 24), page = await open('new', '&qaDebug=1');
  const whites = [];
  for (let k = 0; k < secs * 60; k++) {
    whites.push(await page.evaluate(`(() => { __flowStep.advance(); __flowStep.frame();
      const c = document.getElementById('c'), t = window.__w || (window.__w = document.createElement('canvas')); t.width = 480; t.height = 270;
      const g = t.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0, 480, 270); const d = g.getImageData(0, 0, 480, 270).data; let n = 0;
      for (let i = 0; i < d.length; i += 4) if (Math.min(d[i], d[i + 1], d[i + 2]) >= 245) n++; return n / (480 * 270); })()`));
  }
  const q = await page.evaluate(`(() => ({ debug: __qa.canyon.debug, load: __qa.canyon.load, errors: __qa.errors.length }))()`);
  report.new = { frames: whites.length, whiteWorst: +Math.max(...whites).toFixed(4), over1pct: whites.filter(w => w > 0.01).length, debug: q.debug, load: q.load };
  if (q.errors) failed = true;
  await page.close();
}

if (mode === 'cost') {
  const page = await chrome.openPage({ url: `${srv.base}/11-riemann-show.html?scene=map` });
  await sleep(1000);
  report.cost = await page.evaluate(`(async () => {
    const t0 = performance.now(); const mod = await import('/45-zeta-canyon.mjs?' + Math.random()); const tImport = performance.now() - t0;
    const cv = document.createElement('canvas'); cv.width = 2560; cv.height = 1440;
    const gl = cv.getContext('webgl2', { antialias: false, alpha: false });
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const px = new Uint8Array(4), sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const out = { renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '?', importMs: +tImport.toFixed(1), runs: [] };
    for (const rs of [0.5, 1]) {
      const S = mod.createScene(); S.init(gl, { width: 2560, height: 1440, seed: 1, renderScale: rs }); sync();
      const ts = [];
      for (let i = 0; i < 150; i++) {
        const b = 16 + i * 0.05, k = Math.exp(-((b % 1) * 0.5) / 0.15), a = performance.now();
        S.frame({ t: i / 60, beats: b, bpb: 4, bpm: 120, controls: {}, beatWeight: 1, energy: { kick: 0 }, lead: { kick: k, snare: 0, hat: 0.3 } }); sync();
        if (i >= 30) ts.push(performance.now() - a);
      }
      ts.sort((x, y) => x - y);
      const L = S.qa.load;
      out.runs.push({ renderScale: rs, initMs: +L.init.toFixed(1), compileMs: +L.compile.toFixed(1), bakeMs: +L.bake.toFixed(1), firstMs: +L.first.toFixed(1), p50: +ts[60].toFixed(2), p95: +ts[113].toFixed(2), max: +ts.at(-1).toFixed(2) });
      S.dispose();
    }
    return out;
  })()`);
  await page.close();
}

report.thrown = thrown;
if (thrown.length) failed = true;
fs.writeFileSync(path.join(OUT, `${mode}.json`), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
await chrome.close(); srv.close();
process.exit(failed ? 1 : 0);
