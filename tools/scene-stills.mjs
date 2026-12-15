// tools/scene-stills.mjs: a small still of each scene in the catalogue, experiments/stills/<id>.jpg, 320 px wide
// (docs/CELLULAR_VIZ_BRIEF_SETS.md, "One catalogue of scenes": the page shows a card per scene). One frame of the
// scene at its defaults, in headless Chrome over this checkout's own experiments/, with the clock on the metronome, no
// audio device, ?capture=1 and seed 1, taken after a few seconds so it is past its first frames. At the end it writes
// the catalogue again (tools/scene-catalogue.mjs), so the new stills are in scenes.json without a second step.
//
//   node tools/scene-stills.mjs                 every scene with no still yet
//   node tools/scene-stills.mjs --all           every scene again
//   node tools/scene-stills.mjs 39-psy-pulse    the scenes named
//   options: --secs <n> (default 6), --chrome <path> (default: Google Chrome on macOS, else chromium on PATH)
//
// Needs ffmpeg for the scale and the JPEG. A scene is a picture, not a check: nothing here is a gate.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXP = path.join(ROOT, 'experiments'), STILLS = path.join(EXP, 'stills');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const SECS = +opt('--secs', 6) || 6, ALL = args.includes('--all');
const CHROME = opt('--chrome', process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium');
const named = args.filter((a, i) => !a.startsWith('--') && !['--secs', '--chrome'].includes(args[i - 1]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const cat = JSON.parse(fs.readFileSync(path.join(EXP, 'scenes.json'), 'utf8'));
const todo = cat.scenes.filter(s => (named.length ? named.includes(s.id) : ALL || !fs.existsSync(path.join(STILLS, `${s.id}.jpg`))));
if (!todo.length) { console.log('scene-stills: nothing to do'); process.exit(0); }
fs.mkdirSync(STILLS, { recursive: true });

// a plain static server over experiments/ (127.0.0.1 only)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.wasm': 'application/wasm' };
const srv = http.createServer((req, res) => {
  const p = path.normalize(path.join(EXP, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!p.startsWith(EXP + path.sep) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}`;

const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'stills-')), port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--mute-audio',
  '--autoplay-policy=no-user-gesture-required', '--use-angle=' + (process.platform === 'darwin' ? 'metal' : 'swiftshader'), '--enable-unsafe-swiftshader',
  '--window-size=960,540', 'about:blank'], { stdio: 'ignore' });
// every exit path closes it: a throw, a failed Chrome, Ctrl-C, a kill (14 Dec: a headless Chrome a tool left behind sat
// on the show's relay for days). 'exit' runs on process.exit, an uncaught error and a rejected top-level await.
// still running: no exit code and no signal yet (after a SIGTERM, signalCode is set and exitCode stays null). The temp
// profile goes too, on an early or a signal exit (review #535).
const stopChrome = () => {
  if (chrome.exitCode === null && chrome.signalCode === null) try { chrome.kill('SIGKILL'); } catch { /* gone */ }
  try { fs.rmSync(prof, { recursive: true, force: true }); } catch { /* Chrome still writing: the OS cleans tmp */ }
};
process.on('exit', stopChrome);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(130));
let ver; for (let i = 0; i < 50 && !ver; i++) { try { ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch { await sleep(200); } }
if (!ver) { console.error('scene-stills: Chrome did not start'); process.exit(1); }
const sock = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r, j) => { sock.onopen = r; sock.onerror = () => j(new Error('scene-stills: the DevTools socket did not open')); });
let id = 0; const pend = new Map();
const send = (method, params = {}, sessionId) => new Promise((r, j) => { const i = ++id; pend.set(i, { r, j }); sock.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) })); });
sock.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.j(new Error(m.error.message)) : p.r(m.result); } };

let failed = 0;
for (const sc of todo) {
  // the scene at its defaults; a fixed page with the first value its set lines give each option
  const q = new URLSearchParams({ clock: 'metronome', audio: 'clock', capture: '1', seed: '1', ...sc.query });
  for (const o of sc.options || []) if (o.values && o.values.length && o.default === null && sc.layout === 'fixed') q.set(o.name, o.values[0]);
  const url = `${base}/${sc.page}?${q}`;
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  try {
    await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false }, sessionId);
    await send('Page.enable', {}, sessionId);
    await send('Page.navigate', { url }, sessionId);
    await sleep(SECS * 1000);
    const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
    const png = path.join(prof, `${sc.id}.png`), jpg = path.join(STILLS, `${sc.id}.jpg`);
    fs.writeFileSync(png, Buffer.from(data, 'base64'));
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', png, '-vf', 'scale=320:-2:flags=lanczos', '-q:v', '4', jpg]);
    console.log(`${sc.id}: ${path.relative(ROOT, jpg)} (${Math.round(fs.statSync(jpg).size / 1024)} KB)`);
  } catch (e) { failed++; console.error(`${sc.id}: no still (${e.message})`); }
  await send('Target.closeTarget', { targetId }).catch(() => {});
}
sock.close(); chrome.kill(); srv.close();
await sleep(300); fs.rmSync(prof, { recursive: true, force: true });
// the catalogue names a still only when its file exists: write it again now that they do (review #509)
const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'scene-catalogue.mjs')], { stdio: 'inherit' });
process.exit(failed || r.status ? 1 : 0);
