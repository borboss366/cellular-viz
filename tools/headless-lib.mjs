// tools/headless-lib.mjs: what the tools that take pictures of scenes share (tools/scene-stills.mjs,
// tools/scene-strip.mjs): a static server over this checkout's experiments/, and a headless Chrome of the tool's own,
// muted, with a temp profile, driven over its DevTools socket, and closed on every exit path.
//
//   const srv = await serveExperiments({ port })        port 0 (any free one) or 8791 and up; the one below is the show's
//   const chrome = await launchChrome({ path, prefix, name, limitMs })  { send(method, params, sessionId), on(fn), openPage(...), close(), failed }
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
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.wasm': 'application/wasm' };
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
// `limitMs` (a test passes one, #707): past it the Chrome is killed and every call to it, pending or later, fails with
// `<name>: time limit of N s reached, Chrome killed`, so a test that would wait forever fails with its name instead.
export async function launchChrome(opts = {}) {
  const { path: chromePath = DEFAULT_CHROME, prefix = 'headless-', name = 'headless', angle = process.platform === 'darwin' ? 'metal' : 'swiftshader' } = opts;
  // limitMs left out or null: no limit (a tool's long run). Given, it must be a number of ms above 0: a limit given as
  // undefined, 0, NaN or a string is a typo that would switch the test's limit off without a word (review #715)
  const limitMs = opts.limitMs ?? null;
  if ('limitMs' in opts && !(opts.limitMs === null || (Number.isFinite(opts.limitMs) && opts.limitMs > 0))) throw new Error(`${name}: limitMs must be a number of ms above 0, or null (got ${opts.limitMs})`);
  // DevTools port 0: Chrome takes a free port and writes it in the profile's DevToolsActivePort, so the socket is always
  // this Chrome's own. A port of our choosing (it was 9300 + a random 0..499) collides when the suite starts several
  // Chromes at once: the second Chrome cannot bind it and runs on without DevTools, its tool drives the FIRST one, and
  // when that one's owner closes it every call still pending waits forever (#707: two suite runs hung for hours).
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--mute-audio',
    '--autoplay-policy=no-user-gesture-required', '--use-angle=' + angle, '--enable-unsafe-swiftshader',
    '--window-size=960,540', 'about:blank'], { stdio: 'ignore' });
  chrome.on('error', () => { /* no such binary: the wait below reports it */ });
  // every exit path closes it: a throw, a failed Chrome, Ctrl-C, a kill. 'exit' runs on process.exit, an uncaught error
  // and a rejected top-level await. Still running: no exit code and no signal yet (after a SIGTERM, signalCode is set
  // and exitCode stays null). The temp profile goes too, on an early or a signal exit (review #535).
  const running = () => chrome.exitCode === null && chrome.signalCode === null;
  const stopChrome = () => {
    if (running()) try { chrome.kill('SIGKILL'); } catch { /* gone */ }
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch { /* Chrome still writing: the OS cleans tmp */ }
  };
  process.on('exit', stopChrome);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(130));
  let id = 0, dead = null, sock = null, limit = null; const pend = new Map(), listeners = [];
  // once the socket is gone (Chrome died, was killed, or the limit hit) no answer can come: every pending call fails
  // with the reason, and so does every later one, instead of waiting forever at 0% CPU; `failed` is it, for a caller
  // that waits on a page in a loop and must not take a dead Chrome for a page not ready yet (review #715)
  let onDead = () => {};
  const fail = why => { if (dead) return; dead = new Error(why); for (const p of pend.values()) p.j(dead); pend.clear(); onDead(dead); };
  chrome.on('exit', () => fail(`${name}: Chrome exited`));
  // the limit is armed at the spawn, so a Chrome whose socket never opens is killed by it too (review #715)
  if (limitMs) {
    limit = setTimeout(() => {
      fail(`${name}: time limit of ${Math.round(limitMs / 1000)} s reached, Chrome killed`);
      console.error(dead.message);
      try { sock?.close(); } catch { /* closed */ }
      stopChrome();
    }, limitMs);
    limit.unref();   // the limit alone never keeps a finished test alive
  }
  // the port file: "<port>\n<browser path>", read only while our Chrome runs (a dead one's file is not waited on)
  const portFile = path.join(prof, 'DevToolsActivePort');
  let ws = null;
  for (let i = 0; i < 50 && !ws && running() && !dead; i++) {
    try { const [p, b] = fs.readFileSync(portFile, 'utf8').split('\n'); if (/^\d+$/.test(p) && b?.startsWith('/devtools/browser/')) ws = `ws://127.0.0.1:${p}${b.trim()}`; } catch { /* not yet */ }
    if (!ws) await sleep(200);
  }
  if (dead && limitMs && /time limit/.test(dead.message)) { clearTimeout(limit); throw dead; }
  if (!ws) { console.error(`${name}: Chrome did not start`); process.exit(1); }
  // the socket opens in 10 s or the launch fails, its Chrome killed first: a caller whose launch threw has no handle
  // to close (review #715: a stand-in that refused the upgrade stayed alive and held the test's process)
  sock = new WebSocket(ws);
  try {
    await new Promise((r, j) => {
      const t = setTimeout(() => j(new Error(`${name}: the DevTools socket did not open in 10 s`)), 10000);
      sock.onopen = () => { clearTimeout(t); r(); };
      sock.onerror = () => { clearTimeout(t); j(new Error(`${name}: the DevTools socket did not open`)); };
      onDead = e => { clearTimeout(t); j(e); };
    });
  } catch (e) {
    clearTimeout(limit); try { sock.close(); } catch { /* not open */ }
    stopChrome(); throw e;
  }
  onDead = () => {};
  sock.onclose = () => fail(`${name}: Chrome's DevTools socket closed`);
  sock.onerror = () => fail(`${name}: Chrome's DevTools socket failed`);
  const send = (method, params = {}, sessionId) => new Promise((r, j) => {
    if (dead) { j(dead); return; }
    const i = ++id; pend.set(i, { r, j }); sock.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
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
  // SIGTERM, then SIGKILL if it is still running 2 s later: a Chrome that ignores the SIGTERM would otherwise hold the
  // test's process open with its limit already cleared (review #715)
  async function close() {
    clearTimeout(limit); fail(`${name}: Chrome was closed`);
    sock.close(); if (running()) chrome.kill();
    for (let i = 0; i < 20 && running(); i++) await sleep(100);
    if (running()) try { chrome.kill('SIGKILL'); } catch { /* gone */ }
    for (let i = 0; i < 10 && running(); i++) await sleep(100);
    await sleep(100); fs.rmSync(prof, { recursive: true, force: true });
  }
  return { send, on: f => listeners.push(f), openPage, close, prof, get failed() { return dead; } };
}
