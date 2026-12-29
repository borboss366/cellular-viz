// A clip of 57 The Darkroom from the made test pictures: stepped time (30 frames a beat at 120 bpm), a screenshot every
// other frame, joined by ffmpeg at 30 fps (real speed). usage: node clip57.mjs <fromBeat> <toBeat> <out.mp4> [extraQuery]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const REPO = '/Users/borboss366/cv-phone/wt-factory-looks';
const { serveExperiments, launchChrome } = await import(`${REPO}/tools/headless-lib.mjs`);
const { STEPPER } = await import(`${REPO}/qa/runner/test/flow-lab-proof-lib.mjs`);
const [from, to, out, extra = ''] = process.argv.slice(2);
const srv = await serveExperiments({ port: 0 });
const chrome = await launchChrome({ name: 'clip57', prefix: 'clip57-' });
const page = await chrome.openPage({ url: `${srv.base}/scene.html?s=57-darkroom&clock=metronome&audio=clock&capture=1&seed=1&bpm=120${extra}`, width: +(process.env.W || 960), height: +(process.env.H || 540), init: STEPPER });
const ev = e => page.evaluate(e);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const step = () => ev('__flowStep.advance(); __flowStep.frame(); (window.__qa && window.__qa.darkroom) ? window.__qa.darkroom.beats : -1');
for (let i = 0; i < 200; i++) { const ok = await ev('!!(window.__flowStep && window.__qa && window.__qa.darkroom)').catch(() => false); if (ok) break; await step().catch(() => {}); await sleep(30); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clip57-'));
let b = await step(), n = 0, k = 0;
while (b < +to) {
  b = await step();
  // the pictures load in real time: give them a moment when the next one is not ready
  if (k % 60 === 0) await sleep(40);
  if (b >= +from && (process.env.EVERY === '1' || k % 2 === 0)) { const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' }, page.sessionId); fs.writeFileSync(path.join(tmp, `f${String(n++).padStart(5, '0')}.png`), Buffer.from(data, 'base64')); }
  k++;
}
const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', path.join(tmp, 'f%05d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-movflags', '+faststart', out]);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(r.status === 0 ? `${out}: ${n} frames` : `ffmpeg failed: ${r.stderr}`);
await chrome.close(); srv.close(); process.exit(0);
