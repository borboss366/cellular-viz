// Makes the Photo Factory's made test pictures and its one made test clip, and the list that names them
// (docs/PHOTO_FACTORY_SEAMS.md, "The list"), into experiments/assets/photo-factory/. The brief's step 1.
// The pictures are drawn by tools/made-pictures/draw.js in a muted headless Chrome of this tool's own
// (tools/headless-lib.mjs) and saved as JPEG; the clip's frames are drawn the same way and joined by ffmpeg
// (H.264, no sound). Only made pictures: no guest's photo is read, here or anywhere in the repo.
//   node tools/made-pictures/make.mjs            (needs Google Chrome and ffmpeg; the files are committed, so only to remake them)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, launchChrome } from '../headless-lib.mjs';
import { checkList } from '../../experiments/photo-factory-list.mjs';

const OUT = path.join(ROOT, 'experiments/assets/photo-factory');
const CLIP = { name: 'clip.mp4', w: 640, h: 360, fps: 30, seconds: 6 };
// each picture's line: plain lines, one empty, one at the 80-letter cap, and one with markup that must arrive as letters
const LINES = {
  'colour-card': 'test card: every bar should look its own colour',
  face: 'happy new year from table 4!',
  bright: 'a very bright card',
  dark: '',
  tall: '<b>markup arrives as letters</b> & stays text',
  wide: 'a wide one, and a line of exactly eighty letters, to show the longest text fits.',
};
const CLIP_LINE = 'a made test clip, six seconds';

const chrome = await launchChrome({ name: 'made-pictures', prefix: 'made-pictures-', limitMs: 300e3 });
const page = await chrome.openPage({ url: 'about:blank', width: 640, height: 360 });
await page.evaluate(fs.readFileSync(path.join(ROOT, 'tools/made-pictures/draw.js'), 'utf8'));
fs.mkdirSync(OUT, { recursive: true });
const items = [];
for (const [name, text] of Object.entries(LINES)) {
  const { url, w, h } = await page.evaluate(`(() => { const c = window.MADE.pictures[${JSON.stringify(name)}]; return { url: c.toDataURL('image/jpeg', 0.9), w: c.width, h: c.height }; })()`);
  fs.writeFileSync(path.join(OUT, `${name}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
  items.push({ id: name, kind: 'photo', src: `${name}.jpg`, text, w, h });
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'made-clip-'));
try {
  const n = CLIP.fps * CLIP.seconds;
  for (let i = 0; i < n; i++) {
    const url = await page.evaluate(`window.MADE.clipFrame(${i}, ${n}, ${CLIP.fps}).toDataURL('image/png')`);
    fs.writeFileSync(path.join(tmp, `f${String(i).padStart(4, '0')}.png`), Buffer.from(url.split(',')[1], 'base64'));
  }
  // baseline H.264 in yuv420p with the index up front: what every browser plays from the first byte
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(CLIP.fps), '-i', path.join(tmp, 'f%04d.png'),
    '-c:v', 'libx264', '-profile:v', 'baseline', '-pix_fmt', 'yuv420p', '-crf', '28', '-movflags', '+faststart', '-an',
    '-map_metadata', '-1', path.join(OUT, CLIP.name)], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr || r.error}`);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
items.push({ id: 'clip', kind: 'video', src: CLIP.name, text: CLIP_LINE, w: CLIP.w, h: CLIP.h });
const list = { v: 1, items };
const { skipped } = checkList(list);
if (skipped.length) throw new Error(`the made list fails its own check: ${JSON.stringify(skipped)}`);
fs.writeFileSync(path.join(OUT, 'list.json'), JSON.stringify(list, null, 2) + '\n');
for (const f of fs.readdirSync(OUT).sort()) console.log(`${f}  ${fs.statSync(path.join(OUT, f)).size} bytes`);
await chrome.close();
process.exit(0);
