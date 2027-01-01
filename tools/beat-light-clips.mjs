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
// a page error (and no clip then), 2 on bad arguments. parseArgs is exported for its test (qa/runner/test/beat-light-clips.test.mjs).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CHROME, serveExperiments, launchChrome } from './headless-lib.mjs';
import { STEPPER } from '../qa/runner/test/flow-lab-proof-lib.mjs';

const USAGE = 'usage: node tools/beat-light-clips.mjs <NN-name>[?query] --out <file.mp4> [--from-bar 4] [--bars 8] [--chrome path]';
const W = 960, H = 540, FPB = 30;

/** the arguments (throws on a bad line), and the page's query: the scene's own values, then the row's fixed ones on
 *  top (clock, audio, capture, seed, bpm: the stepped clock's 30 frames a beat needs 120 bpm), and never ?muted=1 (the
 *  scene would see no drums), as qa/beat-light.mjs builds its page (review 2 of #747) */
export function parseArgs(argv) {
  const a = { scene: null, out: null, fromBar: 4, bars: 8, chrome: DEFAULT_CHROME };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], v = () => { if (i + 1 >= argv.length) throw new Error(`${k} needs a value`); return argv[++i]; };
    if (k === '--out') a.out = v(); else if (k === '--from-bar') a.fromBar = +v(); else if (k === '--bars') a.bars = +v();
    else if (k === '--chrome') a.chrome = v();
    else if (k.startsWith('--')) throw new Error(`unknown option ${k}`);
    else if (a.scene) throw new Error(`one scene only: ${k}`);
    else a.scene = k;
  }
  if (!a.scene || !/^\d\d-[\w-]+(\?.*)?$/.test(a.scene)) throw new Error(`not a scene id: ${a.scene}`);
  if (!a.out) throw new Error('--out is needed');
  if (!(Number.isInteger(a.fromBar) && a.fromBar >= 0) || !(Number.isInteger(a.bars) && a.bars > 0)) throw new Error('--from-bar and --bars are whole bars');
  const [name, extra = ''] = a.scene.split('?');
  const q = new URLSearchParams(extra);
  for (const k of ['muted', 'w', 'h', 'dpr']) q.delete(k);   // the capture layout sizes the stage itself, as the row's page
  // the limiter stays as the stage has it (the row turns it off to measure; a clip is for the look on the wall)
  for (const [k, val] of Object.entries({ s: name, clock: 'metronome', audio: 'clock', capture: '1', seed: '1', bpm: '120' })) q.set(k, val);
  a.query = q.toString();
  return a;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const STEP = n => `(() => { for (let i = 0; i < ${n}; i++) { __flowStep.advance(); __flowStep.frame(); } return __qa.beats; })()`;

async function main(a) {
  let tmp = null, srv = null, chrome = null, failed = 0;
  const thrown = [];
  // the frames' folder goes on every exit path, a signal too (headless-lib's handlers end in process.exit)
  const dropTmp = () => { if (tmp) try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* the OS cleans tmp */ } };
  process.on('exit', dropTmp);
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'blclip-'));
    srv = await serveExperiments();
    chrome = await launchChrome({ path: a.chrome, prefix: 'blclip-', name: 'beat-light-clips' });
    chrome.on(m => { if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; thrown.push((d.exception && d.exception.description) || d.text); } });
    const p = await chrome.openPage({ url: `${srv.base}/scene.html?${a.query}`, width: W, height: H, init: STEPPER, domains: ['Runtime'] });
    try {
      let up = false;
      for (let i = 0; i < 150 && !up; i++) {
        if (chrome.failed) throw chrome.failed;   // a dead Chrome is not a page still loading
        up = await p.evaluate(`!!(window.__flowStep && window.__qa && __qa.clock && document.readyState === 'complete')`).catch(() => false);
        if (!up) await sleep(100);
      }
      if (!up) throw new Error(`the scene did not start (${thrown.join(' | ').slice(0, 300)})`);
      let beats = await p.evaluate(STEP(1));
      const f0 = Math.round((a.fromBar * 4 - beats) * FPB);
      if (f0 > 0) beats = await p.evaluate(STEP(f0));
      let shot = 0;
      for (let f = 0; f < a.bars * 4 * FPB; f++) {
        if (f % 2 === 0) {
          const { data } = await chrome.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: W, height: H, scale: 1 } }, p.sessionId);
          fs.writeFileSync(path.join(tmp, `${String(shot++).padStart(4, '0')}.png`), Buffer.from(data, 'base64'));
        }
        beats = await p.evaluate(STEP(1));
      }
      // a page error makes no clip: the frames after it are not the scene's
      if (thrown.length) throw new Error(`page error: ${thrown.map(e => e.split('\n')[0]).join(' | ').slice(0, 400)}`);
      fs.mkdirSync(path.dirname(path.resolve(a.out)), { recursive: true });
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '30', '-i', path.join(tmp, '%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-movflags', '+faststart', a.out]);
      console.log(`${a.scene}: bars ${a.fromBar} to ${a.fromBar + a.bars}, ${shot} frames, beats ${(+beats).toFixed(2)} at the end → ${a.out} (${fs.statSync(a.out).size} bytes)`);
    } finally { await p.close().catch(() => {}); }
  } catch (e) { failed = 1; console.error(String((e && e.message) || e)); }
  finally { if (srv) srv.close(); if (chrome) await chrome.close(); dropTmp(); }
  return failed;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let a;
  try { a = parseArgs(process.argv.slice(2)); } catch (e) { console.error(`${e.message}\n${USAGE}`); process.exit(2); }
  process.exit(await main(a));
}
