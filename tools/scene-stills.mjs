// tools/scene-stills.mjs: a small still of each scene in the catalogue, experiments/stills/<id>.jpg, 320 px wide
// (docs/CELLULAR_VIZ_BRIEF_SETS.md, "One catalogue of scenes": the page shows a card per scene). One frame of the
// scene at its defaults, in headless Chrome over this checkout's own experiments/, with the clock on the metronome, no
// audio device, ?capture=1 and seed 1, taken after a few seconds so it is past its first frames. The scenes come from
// the catalogue made now (tools/scene-catalogue.mjs, in a node of its own: it imports every scene); the catalogue is not
// committed (#555), so nothing is written back: whoever serves it next makes it with the new stills in it.
//
//   node tools/scene-stills.mjs                 every scene with no still yet
//   node tools/scene-stills.mjs --all           every scene again
//   node tools/scene-stills.mjs 39-psy-pulse    the scenes named
//   options: --secs <n> (default 6), --chrome <path> (default: Google Chrome on macOS, else chromium on PATH)
//
// Needs ffmpeg for the scale and the JPEG. A scene is a picture, not a check: nothing here is a gate.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, EXP, DEFAULT_CHROME, serveExperiments, launchChrome } from './headless-lib.mjs';

const STILLS = path.join(EXP, 'stills');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const SECS = +opt('--secs', 6) || 6, ALL = args.includes('--all');
const CHROME = opt('--chrome', DEFAULT_CHROME);
const named = args.filter((a, i) => !a.startsWith('--') && !['--secs', '--chrome'].includes(args[i - 1]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const cat = JSON.parse(execFileSync(process.execPath, [path.join(ROOT, 'tools', 'scene-catalogue.mjs'), '--print'], { encoding: 'utf8', maxBuffer: 64 << 20 }));
const todo = cat.scenes.filter(s => (named.length ? named.includes(s.id) : ALL || !fs.existsSync(path.join(STILLS, `${s.id}.jpg`))));
if (!todo.length) { console.log('scene-stills: nothing to do'); process.exit(0); }
fs.mkdirSync(STILLS, { recursive: true });

// the server over experiments/ and the headless Chrome, closed on every exit path: tools/headless-lib.mjs
const srv = await serveExperiments();
const base = srv.base;
const chrome = await launchChrome({ path: CHROME, prefix: 'stills-', name: 'scene-stills' });
const prof = chrome.prof;

let failed = 0;
for (const sc of todo) {
  // the scene at its defaults; a fixed page with the first value its set lines give each option
  const q = new URLSearchParams({ clock: 'metronome', audio: 'clock', capture: '1', seed: '1', ...sc.query });
  for (const o of sc.options || []) if (o.values && o.values.length && o.default === null && sc.layout === 'fixed') q.set(o.name, o.values[0]);
  const url = `${base}/${sc.page}?${q}`;
  let page = null;
  try {
    page = await chrome.openPage({ url });
    await sleep(SECS * 1000);
    const { data } = await chrome.send('Page.captureScreenshot', { format: 'png' }, page.sessionId);
    const png = path.join(prof, `${sc.id}.png`), jpg = path.join(STILLS, `${sc.id}.jpg`);
    fs.writeFileSync(png, Buffer.from(data, 'base64'));
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', png, '-vf', 'scale=320:-2:flags=lanczos', '-q:v', '4', jpg]);
    console.log(`${sc.id}: ${path.relative(ROOT, jpg)} (${Math.round(fs.statSync(jpg).size / 1024)} KB)`);
  } catch (e) { failed++; console.error(`${sc.id}: no still (${e.message})`); }
  if (page) await page.close();
}
await chrome.close(); srv.close();
process.exit(failed ? 1 : 0);
