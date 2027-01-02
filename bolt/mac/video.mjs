// Records the scene for dance.sh --video: only the scene's own canvas, from inside the Chrome that dance.sh started, over its
// DevTools port on this machine. It starts when someone was in view for 5 s and keeps what it has when it is stopped.
//   node video.mjs <chrome profile> <seconds> <videos folder> <status file>
// The status file is what the small camera window shows. Prints "video: <file>" when a clip is ready. Sends nothing anywhere.
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process';

const [profile, secs, folder, statusFile] = process.argv.slice(2), SECONDS = +secs, WAIT = 5, MAX_MB = 95;
// Chrome's H.264 on this Mac writes about twice what it is asked for (measured: 16 asked, 31.6 written)
const BITS = Math.min(16e6, MAX_MB * 8e6 / SECONDS), ASK = BITS / 2;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const status = s => { try { fs.writeFileSync(statusFile, s); } catch {} };
let stop = false, gone = false; for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { stop = true; });

let port = null;
for (let i = 0; i < 150 && !port && !stop; i++) { try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { await sleep(200); } }
let page = null;
for (let i = 0; i < 50 && port && !page && !stop; i++) { try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url.includes('/scene.html')); } catch {} if (!page) await sleep(200); }
if (!page) { if (!stop) { status('NO VIDEO'); console.log('no video: the scene did not answer'); } process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl); ws.onclose = ws.onerror = () => { gone = true; };
await new Promise(r => { ws.onopen = r; setTimeout(r, 5000); });

const raw = path.join(folder, `.recording-${process.pid}`); let id = 0, file = null, bytes = 0, ended = false, type = '', written = Promise.resolve();
const waiting = new Map();
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); return; }
  if (m.method !== 'Runtime.bindingCalled' || m.params.name !== '__clip') return;
  if (m.params.payload === 'end') { ended = true; return; }
  const b = Buffer.from(m.params.payload, 'base64'); if (file === null) file = fs.openSync(raw, 'w', 0o600); fs.writeSync(file, b); bytes += b.length;
};
const run = expression => new Promise(r => { if (gone) return r(undefined); waiting.set(++id, m => r(m.result?.result?.value)); setTimeout(() => r(undefined), 3000); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
const call = (method, params = {}) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });

await call('Runtime.enable'); await call('Runtime.addBinding', { name: '__clip' });
status('VIDEO: WAITING FOR YOU');
let since = null, last = -1;
while (!stop && !gone) {   // someone there, and pictures still coming
  const b = JSON.parse(await run('JSON.stringify(window.__qa && __qa.bodies ? [__qa.bodies.people, __qa.bodies.messages] : [0, 0])') || '[0,0]');
  if (b[0] > 0 && b[1] !== last) since ??= Date.now(); else since = null;
  last = b[1]; if (since && Date.now() - since >= WAIT * 1000) break;
  await sleep(250);
}
if (!stop && !gone) {
  type = await run(`(() => {
    const c = document.getElementById('c') || document.querySelector('canvas'), types = ['video/mp4;codecs=avc1.64002A', 'video/mp4;codecs=avc1.4D402A', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
    const mimeType = types.find(t => MediaRecorder.isTypeSupported(t)), stream = c.captureStream(60), rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: ${Math.round(ASK)} });
    let chain = Promise.resolve();
    const send = async b => { const a = new Uint8Array(await b.arrayBuffer()); for (let i = 0; i < a.length; i += 393216) { const p = a.subarray(i, i + 393216); let s = ''; for (let k = 0; k < p.length; k += 32768) s += String.fromCharCode.apply(null, p.subarray(k, k + 32768)); __clip(btoa(s)); } };
    rec.ondataavailable = e => { if (e.data.size) chain = chain.then(() => send(e.data)); };
    rec.onstop = () => { chain.then(() => __clip('end')); stream.getTracks().forEach(t => t.stop()); };
    rec.start(1000); window.__clipRecorder = rec; return mimeType; })()`) || '';
  const t0 = Date.now(); status(type ? 'REC' : 'NO VIDEO');
  while (type && !stop && !gone && Date.now() - t0 < SECONDS * 1000 && bytes < MAX_MB * 1e6) await sleep(50);
  if (type) { status('SAVING VIDEO'); await run('window.__clipRecorder && __clipRecorder.state !== "inactive" && __clipRecorder.stop()'); for (let i = 0; i < 100 && !ended && !gone; i++) await sleep(50); }
}
if (file !== null) fs.closeSync(file);
try { ws.close(); } catch {}
if (bytes < 100000) { try { fs.unlinkSync(raw); } catch {} status(stop || gone ? '' : 'NO VIDEO'); console.log('no video: nobody was in view for 5 s, or it ended at once'); process.exit(0); }
const d = new Date(), two = n => String(n).padStart(2, '0'), name = path.join(folder, `flow-lab-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`);
// for phones: H.264, the index at the front; the picture is copied as it is when it is H.264 already
let out = name + '.mp4'; const h264 = type.includes('mp4');
const r = spawnSync('ffmpeg', ['-v', 'error', '-n', '-i', raw, '-an', ...(h264 ? ['-c:v', 'copy', '-bsf:v', 'h264_metadata=level=4.2'] : ['-c:v', 'h264_videotoolbox', '-b:v', String(Math.round(BITS)), '-pix_fmt', 'yuv420p']), '-movflags', '+faststart', out], { stdio: ['ignore', 'ignore', 'pipe'] });
if (r.status === 0) fs.unlinkSync(raw);
else { try { fs.unlinkSync(out); } catch {} out = name + (h264 ? '.mp4' : '.webm'); fs.renameSync(raw, out); }
status('VIDEO SAVED'); console.log(`video: ${out}`); process.exit(0);
