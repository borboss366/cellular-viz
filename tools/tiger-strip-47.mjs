#!/usr/bin/env node
// tools/tiger-strip-47.mjs: 47's two jungles at the same beats and knobs, for the user's look at #609 stage 4
// (docs/CELLULAR_VIZ_BRIEF_BLENDER_TIGER.md, "Stage 4"): the code-built jungle above and the Blender-made one
// (?jungle=glb, experiments/47-tiger-leaves-glb.mjs) below. A picture to look at, not a gate.
//
//   node tools/tiger-strip-47.mjs [--clips] [--chrome <path>]
//
// One song, the same on both pages (SONG below), at 120 bpm in 4/4, 60 frames a second, seed 1, 960x540, render scale
// 0.5: a verse (the flank passes), a build into bar 32 (the leaves close in), the drop there (47's 32-bar line: the
// crossing), the rain stopped two bars into the crossing (so shake_off plays at its stop), then, once the tiger has
// gone, the beat taken away, then the knobs' ends.
// Pass 1 plays it on the code-built page alone and finds the shots from 47's own numbers (__qa metrics); pass 2 plays
// it again on both pages from the start and takes the shots (and with --clips each shot's window, 30 frames a second).
// The shots:
//   verse      the flank in the middle of the frame (its x nearest 0)
//   build      the build at its height (47's build over 0.9), before the drop
//   drop       the crossing's growl: the first beat its head is in the frame (the Blender path's rule), one beat on
//   look       the stop, two and a half beats into the hold (the head to the room)
//   shake      the stop, one beat in: shake_off after the rain stopped (the code-built tiger stands)
//   nobeat     the beat weight 0: the kicks from the music's own onsets, a bar after the crossing has gone
//   density0 / density1 / wind0 / wind1   each knob at an end, in the jungle
// Writes out/47-tiger-strip/strip.jpg (each shot a pair, code above, Blender below, four across), <shot>.png (the pair),
// and with --clips <shot>-code.mp4 and <shot>-glb.mp4 (960x540, H.264 yuv420p, faststart, 30 frames a second).
// Its own muted headless Chrome over this checkout's experiments/ (tools/headless-lib.mjs: never the show's port, never
// ?muted=1, closed on every exit path). Needs ffmpeg. Exit 1 on a page error, a jungle that did not load, or a shot not found.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, DEFAULT_CHROME, serveExperiments, launchChrome } from './headless-lib.mjs';
import { headIn } from '../experiments/47-tiger-leaves-glb.mjs';
import { CROSS, GAIT } from '../experiments/47-tiger-leaves-math.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CLIPS = args.includes('--clips'), CHROME = opt('--chrome', DEFAULT_CHROME);
const OUT = path.join(ROOT, 'out', '47-tiger-strip'), W = 960, H = 540, FPB = 30, BARS = 50, CLIP_BEATS = 8;

// the song: by the bar, the music's level and low end, the beat weight and the knobs (the page runs this same source)
const SONG = `(b) => {
  const bar = b / 4, ctl = { beatGain: 1, density: 0.5, wind: 0.5, rain: 1, eyes: 0.5, tiger: 0.5 };
  let level = 0.3, bass = 0.4, w = 1;
  if (bar >= 24 && bar < 32) { level = 0.3 + 0.35 * (bar - 24) / 8; bass = 0.5; }  // the build, into 47's 32-bar line
  if (bar >= 32) { level = 0.95; bass = 1; }                                        // the drop
  if (window.__rainOff !== undefined && b >= window.__rainOff) ctl.rain = 0;         // the rain stops two bars into the crossing
  if (bar >= 43 && bar < 45) w = 0;                                                  // no beat
  if (bar >= 45 && bar < 47) ctl.density = bar < 46 ? 0 : 1;
  if (bar >= 47 && bar < 49) ctl.wind = bar < 48 ? 0 : 1;
  if (bar >= 43) ctl.rain = 0;
  return { ctl, level, bass, w };
}`;
const PAGE = `window.__song = ${SONG};
window.__rig = async jungle => {
  const S = await import('/47-tiger-leaves.mjs');
  document.body.innerHTML = ''; document.body.style.margin = '0'; document.body.style.background = '#000';
  const c = document.createElement('canvas'); c.width = ${W}; c.height = ${H}; document.body.appendChild(c);
  const gl = c.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
  window.__gl = gl; const sc = S.createScene(); sc.init(gl, { width: ${W}, height: ${H}, seed: 1 });
  window.__sc = sc; window.__jungle = jungle; window.__f = 0;
  for (let i = 0; i < 600; i++) {
    window.__frame(0);
    const j = sc.qa.view && sc.qa.view.jungle;
    if (sc.qa.compiled && (!jungle || (j && j.state !== 'loading'))) break;
    await new Promise(r => setTimeout(r, 50));
  }
  const j = sc.qa.view && sc.qa.view.jungle;
  return { compiled: sc.qa.compiled, jungle: j ? { state: j.state, error: j.error, ms: j.ms } : null };
};
window.__frame = f => {
  const b = f / ${FPB}, prev = (f - 1) / ${FPB}, t = b / 2, s = window.__song(b), on = f > 0 && Math.floor(b) > Math.floor(prev), off = f > 0 && Math.floor(b + 0.5) > Math.floor(prev + 0.5);
  const near = b - Math.floor(b);
  window.__sc.frame({ t, beats: b, bpb: 4, bpm: 120, now: t * 1000, kicks: on && s.w >= 0.5 ? [0] : [], hats: off ? [0] : [], beatWeight: s.w,
    energy: { kick: near < 0.08 ? 0.9 : 0.1, level: s.level, bands: { sub: s.bass, kick: s.bass } }, controls: { ...s.ctl, qa: window.__jungle ? { jungle: 'glb' } : {} } });
};
window.__step = (f0, f1) => { for (let f = f0; f <= f1; f++) window.__frame(f); window.__gl.finish();
  const m = window.__sc.qa.metrics, v = window.__sc.qa.view;
  return { heroX: m.heroX, verseX: m.verseX, build: m.build, crossStarts: m.crossStarts, crossings: m.crossings, drops: m.drops, dropWhy: m.dropWhy, jungle: v.jungle ? { state: v.jungle.state, growlAt: v.jungle.growlAt, shakeAt: v.jungle.shakeAt } : null };
};`;

const srv = await serveExperiments();
const chrome = await launchChrome({ path: CHROME, prefix: 'tiger47strip-', name: 'tiger-strip-47' });
let failed = 0;
const open = async jungle => {
  const p = await chrome.openPage({ url: `${srv.base}/47-tiger-leaves-math.mjs`, width: W, height: H, domains: ['Runtime'] });
  chrome.on(m => { if (m.sessionId === p.sessionId && m.method === 'Runtime.exceptionThrown') { failed = 1; console.error(`${jungle ? 'glb' : 'code'}: ${m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text}`); } });
  for (let i = 0; i < 50; i++) { try { if (await p.evaluate('document.readyState') === 'complete') break; } catch { /* navigating */ } await new Promise(r => setTimeout(r, 100)); }
  await p.evaluate(PAGE);
  return p;
};
try {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  // pass 1: the code-built page alone, every half beat, to find the shots
  const p1 = await open(false); await p1.evaluate('window.__rig(false)');
  const log = []; let rainOff = null;
  for (let f = 1; f <= BARS * 4 * FPB; f += FPB / 2) {
    const r = await p1.evaluate(`window.__step(${f}, ${f + FPB / 2 - 1})`); r.b = (f + FPB / 2 - 1) / FPB; log.push(r);
    if (rainOff === null && r.crossStarts > 0 && r.heroX !== null) { rainOff = Math.ceil(r.b) + 8; await p1.evaluate(`window.__rainOff = ${rainOff}`); }
  }
  await p1.close();
  const first = (f, from = 0) => log.find(r => r.b >= from && f(r));
  const walk = first(r => r.heroX !== null);   // the crossing's first half beat on the ground
  if (!walk) throw new Error('no crossing in the song');
  // the crossing's first beat: its place is CROSS.X0 plus the strides walked (GAIT.STRIDE a stride of 4 beats, at go 1 then)
  const b0 = Math.round(walk.b - (walk.heroX - CROSS.X0) / (GAIT.STRIDE * CROSS.SCALE / 4)), stopK = CROSS.STOP_BAR * 4;
  const growl = first(r => r.heroX !== null && headIn(r.heroX), b0);
  const growlB = Math.ceil(growl.b - 1e-6);
  const verse = log.filter(r => r.verseX !== null && r.b < b0).sort((a, b) => Math.abs(a.verseX) - Math.abs(b.verseX))[0];
  const build = first(r => r.build > 0.9 && r.b < b0) || log.filter(r => r.b < b0).sort((a, b) => b.build - a.build)[0];
  const gone = first(r => r.crossings > 0);
  const SHOTS = [
    { name: 'verse', b: verse.b }, { name: 'build', b: build.b }, { name: 'drop', b: growlB + 1 },
    { name: 'shake', b: b0 + stopK + 1 }, { name: 'look', b: b0 + stopK + 2.5 },
    { name: 'nobeat', b: 44 * 4 }, { name: 'density0', b: 45.75 * 4 }, { name: 'density1', b: 46.75 * 4 },
    { name: 'wind0', b: 47.75 * 4 }, { name: 'wind1', b: 48.6 * 4 },
  ];
  console.log(`pass 1: the crossing from beat ${b0} (${walk.dropWhy || 'energy'}), its growl on beat ${growlB}, the rain off at beat ${rainOff}; shots at ${SHOTS.map(s => `${s.name} ${s.b}`).join(', ')}`);
  if (!gone || gone.b > 43 * 4) { failed = 1; console.error(`the crossing is still on at bar 43 (gone at beat ${gone && gone.b})`); }
  // pass 2: both pages from the start, the shots and the clips
  const pages = {};
  for (const [name, jungle] of [['code', false], ['glb', true]]) {
    const p = await open(jungle); await p.evaluate(`window.__rainOff = ${rainOff}`);
    const st = await p.evaluate(`window.__rig(${jungle})`);
    console.log(`${name}: compiled ${st.compiled}${st.jungle ? `, jungle ${st.jungle.state} in ${Math.round(st.jungle.ms)} ms${st.jungle.error ? ` (${st.jungle.error})` : ''}` : ''}`);
    if (!st.compiled || (jungle && st.jungle?.state !== 'glb')) { failed = 1; throw new Error(`${name}: not ready`); }
    pages[name] = { p, f: 0 };
  }
  const shot = async (p, file) => {
    const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } }, p.sessionId);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
  };
  const goTo = async (P, f) => { if (f > P.f) { await P.p.evaluate(`window.__step(${P.f + 1}, ${f})`); P.f = f; } };
  const events = [];
  for (const s of SHOTS) {
    const f = Math.round(s.b * FPB);
    events.push({ f, kind: 'shot', s });
    if (CLIPS) for (let g = f - CLIP_BEATS / 2 * FPB; g < f + CLIP_BEATS / 2 * FPB; g += 2) events.push({ f: g, kind: 'clip', s, i: (g - (f - CLIP_BEATS / 2 * FPB)) / 2 });
  }
  events.sort((a, b) => a.f - b.f || (a.kind === 'shot' ? -1 : 1));
  const pairs = [];
  for (const e of events) {
    for (const [name, P] of Object.entries(pages)) {
      await goTo(P, e.f);
      if (e.kind === 'shot') await shot(P.p, path.join(OUT, `${e.s.name}-${name}.png`));
      else { const dir = path.join(OUT, `${e.s.name}-${name}`); fs.mkdirSync(dir, { recursive: true }); await shot(P.p, path.join(dir, `${String(e.i).padStart(4, '0')}.png`)); }
    }
    if (e.kind === 'shot') {
      const pair = path.join(OUT, `${e.s.name}.png`);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(OUT, `${e.s.name}-code.png`), '-i', path.join(OUT, `${e.s.name}-glb.png`), '-filter_complex', 'vstack', pair]);
      pairs.push(pair); console.log(`${e.s.name}: beat ${e.s.b}`);
    }
  }
  if (CLIPS) for (const s of SHOTS) for (const name of Object.keys(pages)) {
    const mp4 = path.join(OUT, `${s.name}-${name}.mp4`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '30', '-i', path.join(OUT, `${s.name}-${name}`, '%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', '-movflags', '+faststart', mp4]);
    console.log(`${path.basename(mp4)}: ${fs.statSync(mp4).size} bytes`);
  }
  // the strip: the pairs four across, each pair 480x540
  const layout = pairs.map((_, i) => `${480 * (i % 4)}_${540 * Math.floor(i / 4)}`).join('|');
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...pairs.flatMap(p => ['-i', p]), '-filter_complex', `${pairs.map((_, i) => `[${i}]scale=480:540[s${i}]`).join(';')};${pairs.map((_, i) => `[s${i}]`).join('')}xstack=inputs=${pairs.length}:layout=${layout}:fill=black`, '-q:v', '3', path.join(OUT, 'strip.jpg')]);
  console.log(`tiger-strip-47: ${path.relative(ROOT, path.join(OUT, 'strip.jpg'))}${CLIPS ? ' and the clips' : ''}`);
} finally { srv.close(); await chrome.close(); }
process.exit(failed);
