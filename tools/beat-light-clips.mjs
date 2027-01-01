#!/usr/bin/env node
// tools/beat-light-clips.mjs: a clip of a hosted scene as the beat-light row sees it (#598, tools/beat-light.mjs), for
// the user's look at a beat-light rework: scene.html?s=<scene>&clock=metronome&audio=clock&capture=1&seed=1&bpm=120
// and the scene's own query, at 960x540, on the stepped clock (STEPPER, qa/runner/test/flow-lab-proof-lib.mjs: 1/60 s
// a step, 120 bpm, 30 frames a beat; the metronome's kick on every beat, the snare on 2 and 4). A picture to look at,
// not a gate.
//
//   node tools/beat-light-clips.mjs <NN-name>[?k=v&...] --out <file.mp4> [--from-bar 4] [--bars 8] [--chrome <path>]
//
// Steps to the downbeat of bar --from-bar (counted from 0), then keeps every second frame (30 a second) for --bars
// bars. The same clock and seed from run to run, so two checkouts give the same frames but for what they change: run it
// in each and put the two side by side. Its own muted headless Chrome over this checkout's experiments/
// (tools/headless-lib.mjs: never the show's port, never ?muted=1, closed on every exit path). Needs ffmpeg. Exit 1 on
// a page error, 2 on bad arguments.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DEFAULT_CHROME, serveExperiments, launchChrome } from './headless-lib.mjs';
import { STEPPER } from '../qa/runner/test/flow-lab-proof-lib.mjs';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const scene = args.find((a, i) => !a.startsWith('--') && (i === 0 || !args[i - 1].startsWith('--')));
const OUT = opt('--out', null), FROM = +opt('--from-bar', 4), BARS = +opt('--bars', 8), CHROME = opt('--chrome', DEFAULT_CHROME);
if (!scene || !/^\d\d-[\w-]+(\?.*)?$/.test(scene) || !OUT || !(FROM >= 0) || !(BARS > 0)) {
  console.error('usage: node tools/beat-light-clips.mjs <NN-name>[?query] --out <file.mp4> [--from-bar 4] [--bars 8]'); process.exit(2);
}
const W = 960, H = 540, FPB = 30;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const STEP = n => `(() => { for (let i = 0; i < ${n}; i++) { __flowStep.advance(); __flowStep.frame(); } return __qa.beats; })()`;

const [name, extra = ''] = scene.split('?');
const q = new URLSearchParams({ s: name, clock: 'metronome', audio: 'clock', capture: '1', seed: '1', bpm: '120' });
for (const [k, v] of new URLSearchParams(extra)) q.set(k, v);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'blclip-'));
const srv = await serveExperiments();
const chrome = await launchChrome({ path: CHROME, prefix: 'blclip-', name: 'beat-light-clips' });
const thrown = [];
chrome.on(m => { if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; thrown.push((d.exception && d.exception.description) || d.text); } });
let failed = 0;
try {
  const p = await chrome.openPage({ url: `${srv.base}/scene.html?${q}`, width: W, height: H, init: STEPPER, domains: ['Runtime'] });
  try {
    let up = false;
    for (let i = 0; i < 150 && !up; i++) { up = await p.evaluate(`!!(window.__flowStep && window.__qa && __qa.clock && document.readyState === 'complete')`).catch(() => false); if (!up) await sleep(100); }
    if (!up) throw new Error(`the scene did not start (${thrown.join(' | ').slice(0, 300)})`);
    let beats = await p.evaluate(STEP(1));
    const f0 = Math.round((FROM * 4 - beats) * FPB);
    if (f0 > 0) beats = await p.evaluate(STEP(f0));
    let shot = 0;
    for (let f = 0; f < BARS * 4 * FPB; f++) {
      if (f % 2 === 0) {
        const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } }, p.sessionId);
        fs.writeFileSync(path.join(tmp, `${String(shot++).padStart(4, '0')}.png`), Buffer.from(data, 'base64'));
      }
      beats = await p.evaluate(STEP(1));
    }
    if (thrown.length) { failed = 1; console.error(`page error: ${thrown.map(e => e.split('\n')[0]).join(' | ').slice(0, 400)}`); }
    fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '30', '-i', path.join(tmp, '%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart', OUT]);
    console.log(`${scene}: bars ${FROM} to ${FROM + BARS}, ${shot} frames, beats ${(+beats).toFixed(2)} at the end → ${OUT} (${fs.statSync(OUT).size} bytes)`);
  } finally { await p.close(); }
} catch (e) { failed = 1; console.error(String(e && e.message || e)); }
finally { srv.close(); await chrome.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
process.exit(failed);
