// tools/headless-lib.mjs: what the tools that take pictures of scenes share (tools/scene-stills.mjs,
// tools/scene-strip.mjs): a static server over this checkout's experiments/, and a headless Chrome of the tool's own,
// muted, with a temp profile, driven over its DevTools socket, and closed on every exit path.
//
//   const srv = await serveExperiments({ port })        port 0 (any free one) or 8791 and up; the one below is the show's
//   const chrome = await launchChrome({ path, prefix })  { send(method, params, sessionId), on(fn), openPage(...), close() }
//
// A headless Chrome a tool leaves behind is not harmless (14 Dec: one left open for days joined the show's relay as
// soon as a pin took the show's port), hence the 'exit' handler and the signal handlers below, installed with the launch.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const EXP = path.join(ROOT, 'experiments');
// the show's port is the one below FIRST_PORT; it is not written out here (headless-tools.test.mjs: no tool names it)
export const FIRST_PORT = 8791, SHOW_PORT = FIRST_PORT - 1;
export const DEFAULT_CHROME = process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// --port: 0 (any free port) or 8791 and up; the show's port and anything below are refused
export function checkPort(raw) {
  const p = Number(raw);
  if (!Number.isInteger(p) || !(p === 0 || (p >= FIRST_PORT && p <= 65535))) throw new Error(`--port: 0 or ${FIRST_PORT}..65535 (${SHOW_PORT} is the show's; got ${raw})`);
  return p;
}

// a plain static server over experiments/ (127.0.0.1 only)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.wasm': 'application/wasm' };
export async function serveExperiments({ port = 0 } = {}) {
  port = checkPort(port);
  const srv = http.createServer((req, res) => {
    const p = path.normalize(path.join(EXP, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (!p.startsWith(EXP + path.sep) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
  });
  await new Promise((r, j) => { srv.once('error', j); srv.listen(port, '127.0.0.1', r); });
  return { base: `http://127.0.0.1:${srv.address().port}`, close: () => { srv.closeAllConnections(); srv.close(); } };
}

// one headless Chrome, muted (never the page's ?muted=1), ANGLE on Metal on the Mac, SwiftShader elsewhere (`angle`: another
// ANGLE back end, e.g. gl or swiftshader on the Mac, for a load measured as another machine draws).
// Resolves when its DevTools socket is open; on a Chrome that does not start: prints `<name>: Chrome did not start`
// and exits 1 (the exit handler closes what was spawned).
export async function launchChrome({ path: chromePath = DEFAULT_CHROME, prefix = 'headless-', name = 'headless', angle = process.platform === 'darwin' ? 'metal' : 'swiftshader' } = {}) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), prefix)), port = 9300 + Math.floor(Math.random() * 500);
  const chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--mute-audio',
    '--autoplay-policy=no-user-gesture-required', '--use-angle=' + angle, '--enable-unsafe-swiftshader',
    '--window-size=960,540', 'about:blank'], { stdio: 'ignore' });
  chrome.on('error', () => { /* no such binary: the wait below reports it */ });
  // every exit path closes it: a throw, a failed Chrome, Ctrl-C, a kill. 'exit' runs on process.exit, an uncaught error
  // and a rejected top-level await. Still running: no exit code and no signal yet (after a SIGTERM, signalCode is set
  // and exitCode stays null). The temp profile goes too, on an early or a signal exit (review #535).
  const stopChrome = () => {
    if (chrome.exitCode === null && chrome.signalCode === null) try { chrome.kill('SIGKILL'); } catch { /* gone */ }
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch { /* Chrome still writing: the OS cleans tmp */ }
  };
  process.on('exit', stopChrome);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(130));
  let ver; for (let i = 0; i < 50 && !ver; i++) { try { ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch { await sleep(200); } }
  if (!ver) { console.error(`${name}: Chrome did not start`); process.exit(1); }
  const sock = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((r, j) => { sock.onopen = r; sock.onerror = () => j(new Error(`${name}: the DevTools socket did not open`)); });
  let id = 0; const pend = new Map(), listeners = [];
  const send = (method, params = {}, sessionId) => new Promise((r, j) => { const i = ++id; pend.set(i, { r, j }); sock.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) })); });
  sock.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.j(new Error(m.error.message)) : p.r(m.result); }
    else if (m.method) for (const f of listeners) f(m);
  };
  // a page in a new target: its size, the DevTools domains whose events it reports (on before the page loads, so an
  // exception at load is seen), an optional first script (before the page's own), then the address
  async function openPage({ url, width = 960, height = 540, init = null, domains = [] }) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
    await send('Page.enable', {}, sessionId);
    for (const d of domains) await send(`${d}.enable`, {}, sessionId);
    if (init) await send('Page.addScriptToEvaluateOnNewDocument', { source: init }, sessionId);
    await send('Page.navigate', { url }, sessionId);
    const evaluate = async expr => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sessionId);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    return { targetId, sessionId, evaluate, close: () => send('Target.closeTarget', { targetId }).catch(() => {}) };
  }
  async function close() {
    sock.close(); chrome.kill();
    await sleep(300); fs.rmSync(prof, { recursive: true, force: true });
  }
  return { send, on: f => listeners.push(f), openPage, close, prof };
}
