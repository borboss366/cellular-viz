#!/usr/bin/env node
// tools/flow-lab-stir-clips.mjs: a short clip of a stir on each of Flow Lab's three show-set recipes (ink, vortex, kh),
// for the user's look at stage 7 (docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, "Stage 7, with controls stage 4: stir";
// #526). A picture to look at, not a gate.
//
//   node tools/flow-lab-stir-clips.mjs [--chrome <path>]
//
// Each page: scene.html?s=13-flow-lab&recipe=<r>&clock=metronome&audio=clock&capture=1&seed=1&bpm=120 at 960x540, on
// the stepped clock of qa/runner/test/flow-lab-proof-lib.mjs (STEPPER: 1/60 s a step, 120 bpm, 30 frames a beat). The
// drag is the monitor's own: experiments/stage-monitor.js is loaded into the page and its MonitorLib.createDrag sends
// the stroke into the scene window's inbox (MonitorLib.gestureInbox, window.__gestures), with each point taken off the
// monitor's 480x270 picture by MonitorLib.pointOn, as a mouse on the monitor would be. One stroke, the same on each
// recipe: an S across the picture from left to right over DRAG_BEATS beats, one point a frame. The clip: LEAD_BEATS
// before the stroke, the stroke, TAIL_BEATS after it, every second frame (30 frames a second), after WARM_BARS bars.
// Writes out/flow-lab-stir/<recipe>.mp4 (H.264 yuv420p, faststart) and <recipe>.png (a still at the stroke's end).
// Prints per recipe the host's inbox counts and the scene's stir counts (__qa.gestures, __qa.flow.stir).
// Its own muted headless Chrome over this checkout's experiments/ (tools/headless-lib.mjs: never the show's port, never
// ?muted=1, closed on every exit path). Needs ffmpeg. Exit 1 on a page error, or a stroke the scene did not take whole.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, DEFAULT_CHROME, serveExperiments, launchChrome } from './headless-lib.mjs';
import { STEPPER } from '../qa/runner/test/flow-lab-proof-lib.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CHROME = opt('--chrome', DEFAULT_CHROME);
const OUT = path.join(ROOT, 'out', 'flow-lab-stir'), W = 960, H = 540, FPB = 30;
const RECIPES = ['ink', 'vortex', 'kh'], WARM_BARS = 3, LEAD_BEATS = 2, DRAG_BEATS = 3, TAIL_BEATS = 7;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// in the page: the monitor's drag on a 480x270 picture at 0,0; the stroke's point at u (0..1) in the picture's pixels
const RIG = `(() => {
  const PIC = { left: 0, top: 0, width: 480, height: 270 };
  const at = u => ({ cx: PIC.width * (0.15 + 0.7 * u), cy: PIC.height * (0.5 + 0.28 * Math.sin(2 * Math.PI * u)) });
  window.__stirRig = { drag: MonitorLib.createDrag({ id: 'mouse' }), at, PIC };
  window.__stirAt = u => { const p = at(u), q = MonitorLib.pointOn(PIC, p.cx, p.cy), R = window.__stirRig;
    if (u <= 0) return R.drag.down(MonitorLib.gestureInbox(document.getElementById('c')), q);
    if (u >= 1) return R.drag.up(q);
    return R.drag.move(q); };
  return !!MonitorLib.gestureInbox(document.getElementById('c'));
})()`;
const STEP = n => `(() => { for (let i = 0; i < ${n}; i++) { __flowStep.advance(); __flowStep.frame(); } return __qa.beats; })()`;
const HEALTH = `(() => ({ errors: [].concat((window.__qa && __qa.errors) || []).map(String), calm: !!(window.__panic && __panic.mode === 'calm'),
  gestures: __qa.gestures || null, stir: __qa.flow && __qa.flow.stir ? { ...__qa.flow.stir } : null }))()`;

const srv = await serveExperiments();
const chrome = await launchChrome({ path: CHROME, prefix: 'flowstir-', name: 'flow-lab-stir-clips' });
let failed = 0;
const thrown = new Map();
chrome.on(m => { if (m.sessionId && m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; (thrown.get(m.sessionId) || thrown.set(m.sessionId, []).get(m.sessionId)).push((d.exception && d.exception.description) || d.text); } });
try {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  for (const recipe of RECIPES) {
    const q = new URLSearchParams({ s: '13-flow-lab', recipe, clock: 'metronome', audio: 'clock', capture: '1', seed: '1', bpm: '120' });
    const p = await chrome.openPage({ url: `${srv.base}/scene.html?${q}`, width: W, height: H, init: STEPPER, domains: ['Runtime'] });
    try {
      let up = false;
      for (let i = 0; i < 150 && !up; i++) { up = await p.evaluate(`!!(window.__flowStep && window.__qa && __qa.clock && window.__gestures && document.readyState === 'complete')`).catch(() => false); if (!up) await sleep(100); }
      if (!up) { failed = 1; console.error(`${recipe}: the scene did not start (${JSON.stringify(thrown.get(p.sessionId) || [])})`); continue; }
      await p.evaluate(`new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'stage-monitor.js'; s.onload = ok; s.onerror = () => no(new Error('stage-monitor.js')); document.head.appendChild(s); })`);
      if (!(await p.evaluate(RIG))) { failed = 1; console.error(`${recipe}: no gesture inbox in the scene window`); continue; }
      // warm: to the downbeat of bar WARM_BARS + 1, less the lead
      let beats = await p.evaluate(STEP(1));
      const b0 = WARM_BARS * 4 + LEAD_BEATS, f0 = Math.round((b0 - LEAD_BEATS - beats) * FPB);
      if (f0 > 0) beats = await p.evaluate(STEP(f0));
      const dir = path.join(OUT, recipe); fs.mkdirSync(dir, { recursive: true });
      const total = (LEAD_BEATS + DRAG_BEATS + TAIL_BEATS) * FPB, dragFrom = LEAD_BEATS * FPB, dragTo = dragFrom + DRAG_BEATS * FPB;
      let shot = 0, still = null;
      for (let f = 0; f < total; f++) {
        if (f >= dragFrom && f <= dragTo) await p.evaluate(`__stirAt(${(f - dragFrom) / (dragTo - dragFrom)})`);
        beats = await p.evaluate(STEP(1));
        if (f % 2 === 0 || f === dragTo) {
          const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } }, p.sessionId);
          if (f % 2 === 0) fs.writeFileSync(path.join(dir, `${String(shot++).padStart(4, '0')}.png`), Buffer.from(data, 'base64'));
          if (f === dragTo) { still = path.join(OUT, `${recipe}.png`); fs.writeFileSync(still, Buffer.from(data, 'base64')); }
        }
      }
      const h = await p.evaluate(HEALTH), errs = [...(thrown.get(p.sessionId) || []), ...h.errors];
      const g = h.gestures || {}, s = h.stir || {};
      console.log(`${recipe}: beats ${(+beats).toFixed(2)} at the end · inbox started ${g.started} moves ${g.moves} ended ${g.ended} dropped ${g.dropped} · scene drops ${s.drops} pushes ${s.pushes} ended ${s.ended} active ${s.active}`);
      if (errs.length || h.calm) { failed = 1; console.error(`${recipe}: page error: ${errs.map(e => e.split('\n')[0]).join(' | ').slice(0, 400)}${h.calm ? ' (calm)' : ''}`); }
      if (g.started !== 1 || g.ended !== 1 || s.drops !== 1 || s.ended !== 1 || s.active !== 0 || !(s.pushes > DRAG_BEATS * FPB * 0.9)) { failed = 1; console.error(`${recipe}: the stroke was not taken whole`); }
      const mp4 = path.join(OUT, `${recipe}.mp4`);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '30', '-i', path.join(dir, '%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', mp4]);
      console.log(`  ${path.relative(ROOT, mp4)}: ${shot} frames, ${fs.statSync(mp4).size} bytes; still ${path.relative(ROOT, still)}`);
    } finally { await p.close(); }
  }
} finally { srv.close(); await chrome.close(); }
process.exit(failed);
