#!/usr/bin/env node
// tools/rider-strip-44.mjs: 44's two riders side by side, for the user's look at #609 stage 3
// (docs/CELLULAR_VIZ_BRIEF_BLENDER_BADGER.md, "Stage 3"): the code-built rider above and the Blender-made one
// (?rider=glb) below, at the same beats and knob settings. A picture to look at, not a gate.
//
//   node tools/rider-strip-44.mjs [--clips] [--perf] [--chrome <path>]
//
// --perf: each rider's load (init to compiled; the file's load and ready times) and its frame times over 20 beats from
// beat 84 (the glide into a trick: 600 frames), each frame timed until the GPU has drawn it (a 1-pixel readPixels), p50 and p95 in ms,
// on this machine. Then nothing else.
//
// Writes out/44-rider/strip.jpg (each shot a pair, code above, Blender below), close.jpg (the same pairs cropped round
// the rider, where the two frames differ, at 1.5 times) and with --clips out/44-rider/<shot>.mp4
// (the same pair over the shot's window, 30 frames a second, H.264 yuv420p, faststart). out/ is never committed.
// Each rider has its own page in this tool's own muted headless Chrome over this checkout's experiments/
// (tools/headless-lib.mjs: never the show's port, never ?muted=1, closed on every exit path). The page imports the scene
// module itself and draws it at 960x540, seed 1, render scale 0.5 (the default), on a stepped clock at 120 bpm, 60
// frames a second, a kick on each beat: before each shot 16 beats of run-in from a seek, so the camera has settled and
// the actions are the ones a run reaches there. The shots, found with 44's maths for seed 1 (the label says what the
// schedule gives there; a shot whose action is not the one named stops the tool):
//   glide       the ride from behind, no beat (beat weight 0)
//   jam         a nod just after a beat, the beat locked (weight 1)
//   wave        a wave at its first peak, no beat (waves come more often in the calm)
//   shake       a shake, the beat locked
//   look_back   the proposed look back in the glide (riderMix's LOOK), no beat
//   take-off    a trick's rise (hang 0.17): the proposed hang below
//   peak        the trick's peak (hang 0.5): the dolly's narrowest view
//   dolly       the same moment with the camera knob at 1 (the farthest: the rider at about 60 px)
// Needs ffmpeg. Exit 1 on a page error, a file that did not load, or a shot that is not what it is named.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, DEFAULT_CHROME, serveExperiments, launchChrome } from './headless-lib.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CLIPS = args.includes('--clips'), PERF = args.includes('--perf'), CHROME = opt('--chrome', DEFAULT_CHROME);
const OUT = path.join(ROOT, 'out', '44-rider');
// name, the shot's beat, beat weight, camera knob, the window of its clip [from, to] in beats, the action it shows
export const SHOTS = [
  { name: 'glide', b: 58, w: 0, camera: 0.5, clip: [56, 62], kind: 'none' },
  { name: 'jam', b: 58.1, w: 1, camera: 0.5, clip: [56, 62], kind: 'none' },
  { name: 'wave', b: 74, w: 0, camera: 0.5, clip: [72.5, 80], kind: 'wave' },
  { name: 'shake', b: 74.5, w: 1, camera: 0.5, clip: [72.5, 77], kind: 'shake' },
  { name: 'look_back', b: 82.5, w: 0, camera: 0.5, clip: [81, 85], kind: 'none' },
  { name: 'take-off', b: 92.8, w: 1, camera: 0.5, clip: [88, 96], kind: 'none' },
  { name: 'peak', b: 104, w: 1, camera: 0.5, clip: [100, 108], kind: 'none' },
  { name: 'dolly', b: 104, w: 1, camera: 1, clip: [100, 108], kind: 'none' },
];
const RUN_IN = 16, W = 960, H = 540;

// the page's side: the scene made on a canvas of its own, stepped to a beat (frames at 60 Hz, 30 a beat)
const PAGE = `window.__rig = async rider => {
  const S = await import('/44-skate-park-three.mjs');
  document.body.innerHTML = ''; document.body.style.margin = '0'; document.body.style.background = '#000';
  const c = document.createElement('canvas'); c.width = ${W}; c.height = ${H}; document.body.appendChild(c);
  const gl = c.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
  window.__gl = gl; const sc = S.createScene(); sc.init(gl, { width: ${W}, height: ${H}, seed: 1, rider });
  for (let i = 0; i < 600 && !sc.qa.compiled; i++) await new Promise(r => setTimeout(r, 50));
  window.__sc = sc;
  return { compiled: sc.qa.compiled, model: sc.qa.model };
};
window.__perf = (f0, f1) => {
  const sc = window.__sc, gl = window.__gl, ms = [], px = new Uint8Array(4), ctl = { beat: 0.5, glide: 0.5, camera: 0.5, surface: 0.5, colour: 0.5 };
  for (let f = f0; f <= f1; f++) {
    const beats = f / 30, prev = (f - 1) / 30, t = beats / 2, k = Math.floor(beats) > Math.floor(prev) ? [0] : [], t0 = performance.now();
    sc.frame({ t, beats, bpm: 120, now: t * 1000, kicks: k, hats: [], beatWeight: 1, energy: { kick: 0, level: 0.5, bands: {} }, controls: ctl }); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);   // waits for the GPU (Chrome's finish does not)
    ms.push(performance.now() - t0);
  }
  const q = p => { const s = ms.slice(f1 - f0 + 1 - 600).sort((a, b) => a - b); return Math.round(s[Math.floor(p * (s.length - 1))] * 100) / 100; };
  return { p50: q(0.5), p95: q(0.95), load: sc.qa.load, model: sc.qa.model };
};
window.__step = (f0, f1, w, camera) => {
  const sc = window.__sc, ctl = { beat: 0.5, glide: 0.5, camera, surface: 0.5, colour: 0.5 };
  for (let f = f0; f <= f1; f++) {
    const beats = f / 30, prev = (f - 1) / 30, t = beats / 2, k = Math.floor(beats) > Math.floor(prev) ? [0] : [];
    sc.frame({ t, beats, bpm: 120, now: t * 1000, kicks: k, hats: [], beatWeight: w, energy: { kick: 0, level: 0.5, bands: {} }, controls: ctl });
  }
  // finished here, not on an animation frame: the page not in front gets none
  window.__gl.finish(); return { action: sc.qa.metrics.action, hang: sc.qa.metrics.hang };
};`;

const srv = await serveExperiments();
const chrome = await launchChrome({ path: CHROME, prefix: 'rider44-', name: 'rider-strip-44' });
let failed = 0;
try {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  const pages = {};
  for (const rider of ['code', 'glb']) {
    const p = await chrome.openPage({ url: `${srv.base}/44-skate-park-three-math.mjs`, width: W, height: H, domains: ['Runtime'] });
    chrome.on(m => { if (m.sessionId === p.sessionId && m.method === 'Runtime.exceptionThrown') { failed = 1; console.error(`${rider}: ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`); } });
    for (let i = 0; i < 50; i++) { try { if (await p.evaluate('document.readyState') === 'complete') break; } catch { /* navigating */ } await new Promise(r => setTimeout(r, 100)); }
    await p.evaluate(PAGE);
    const st = await p.evaluate(`window.__rig(${JSON.stringify(rider)})`);
    console.log(`${rider}: compiled ${st.compiled}${st.model ? `, file ${st.model.state} (loaded in ${st.model.loadMs} ms, ready in ${st.model.readyMs} ms)` : ''}`);
    if (!st.compiled || (rider === 'glb' && st.model?.state !== 'ready')) { console.error(`${rider}: not ready`); failed = 1; }
    pages[rider] = p;
  }
  if (PERF) {
    for (const [rider, p] of Object.entries(pages)) {
      await chrome.send('Page.bringToFront', {}, p.sessionId);   // the page behind is slowed
      const r = await p.evaluate(`window.__perf(${(84 - RUN_IN) * 30}, ${104 * 30 - 1})`);
      console.log(`${rider}: init ${Math.round(r.load.init)} ms, compiled ${Math.round(r.load.compile)} ms after init${r.model ? ` (the file loaded in ${r.model.loadMs} ms, ready in ${r.model.readyMs} ms)` : ''}; frame p50 ${r.p50} ms, p95 ${r.p95} ms`);
    }
    process.exitCode = failed; throw Object.assign(new Error('done'), { done: true });
  }
  const shot = async (p, file) => {
    const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } }, p.sessionId);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
  };
  const pairs = [], closes = [];
  for (const s of SHOTS) {
    const files = {};
    for (const [rider, p] of Object.entries(pages)) {
      const r = await p.evaluate(`window.__step(${Math.round((s.b - RUN_IN) * 30)}, ${Math.round(s.b * 30)}, ${s.w}, ${s.camera})`);
      if (r.action !== s.kind) { console.error(`${s.name} (${rider}): the schedule gives ${r.action}, not ${s.kind}`); failed = 1; }
      files[rider] = path.join(OUT, `${s.name}-${rider}.png`); await shot(p, files[rider]);
    }
    const pair = path.join(OUT, `${s.name}.png`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', files.code, '-i', files.glb, '-filter_complex', 'vstack', pair]);
    pairs.push(pair);
    // the close-up: where the two frames differ is the rider; a 320x180 window round it, both frames, three times larger
    const diff = execFileSync('ffmpeg', ['-v', 'error', '-i', files.code, '-i', files.glb, '-filter_complex', 'blend=all_mode=difference,format=gray', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 24 });
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (diff[y * W + x] > 24) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const cx = x1 >= x0 ? (x0 + x1) / 2 : W / 2, cy = y1 >= y0 ? (y0 + y1) / 2 : H / 2;
    const cw = 320, ch = 180, ox = Math.round(Math.min(W - cw, Math.max(0, cx - cw / 2))), oy = Math.round(Math.min(H - ch, Math.max(0, cy - ch / 2)));
    const close = path.join(OUT, `${s.name}-close.png`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', files.code, '-i', files.glb, '-filter_complex',
      `[0]crop=${cw}:${ch}:${ox}:${oy},scale=${3 * cw}:${3 * ch}:flags=lanczos[a];[1]crop=${cw}:${ch}:${ox}:${oy},scale=${3 * cw}:${3 * ch}:flags=lanczos[b];[a][b]vstack`, close]);
    closes.push(close); console.log(`${s.name}: beat ${s.b}, beat weight ${s.w}, camera ${s.camera}`);
    if (!CLIPS) continue;
    for (const [rider, p] of Object.entries(pages)) {
      const dir = path.join(OUT, `${s.name}-${rider}`); fs.mkdirSync(dir);
      const f0 = Math.round(s.clip[0] * 30), f1 = Math.round(s.clip[1] * 30);
      await p.evaluate(`window.__step(${f0 - RUN_IN * 30}, ${f0}, ${s.w}, ${s.camera})`);
      for (let f = f0, i = 0; f < f1; f += 2, i++) { await p.evaluate(`window.__step(${f + 1}, ${f + 2}, ${s.w}, ${s.camera})`); await shot(p, path.join(dir, `${String(i).padStart(4, '0')}.png`)); }
    }
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '30', '-i', path.join(OUT, `${s.name}-code`, '%04d.png'), '-framerate', '30', '-i', path.join(OUT, `${s.name}-glb`, '%04d.png'),
      '-filter_complex', 'vstack,scale=640:720', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-movflags', '+faststart', path.join(OUT, `${s.name}.mp4`)]);
  }
  // the strip: the pairs four across, two rows, each pair 480x540
  const ins = pairs.flatMap(p => ['-i', p]), n = pairs.length;
  const scaled = pairs.map((_, i) => `[${i}]scale=480:540[s${i}]`).join(';');
  const layout = pairs.map((_, i) => `${480 * (i % 4)}_${540 * Math.floor(i / 4)}`).join('|');
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...ins, '-filter_complex', `${scaled};${pairs.map((_, i) => `[s${i}]`).join('')}xstack=inputs=${n}:layout=${layout}`, '-q:v', '3', path.join(OUT, 'strip.jpg')]);
  // the close-ups, four across: each pair 480x540 (the window 320x180 at 1.5 times)
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...closes.flatMap(p => ['-i', p]), '-filter_complex', `${closes.map((_, i) => `[${i}]scale=480:540[s${i}]`).join(';')};${closes.map((_, i) => `[s${i}]`).join('')}xstack=inputs=${closes.length}:layout=${layout}`, '-q:v', '3', path.join(OUT, 'close.jpg')]);
  console.log(`rider-strip-44: ${path.relative(ROOT, path.join(OUT, 'strip.jpg'))} and close.jpg${CLIPS ? ', and the clips' : ''}`);
} catch (e) { if (!e.done) throw e; } finally {
  srv.close(); await chrome.close();
}
process.exit(failed);
