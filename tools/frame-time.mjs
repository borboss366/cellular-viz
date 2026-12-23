#!/usr/bin/env node
// tools/frame-time.mjs: a scene's frame time on this Mac, alone and beside another scene (the user, 29 Nov: "frame
// time alone and as slot B with Paint Pour in slot A, at the capture size"). The box cannot measure the pair (its pair
// gate waits for the #85 host), so this runs here.
//
//   node tools/frame-time.mjs [--seconds 30] [--warmup 10] [--size 960x540] [--dpr 1] [--port 0|8791+] [--steps] B-PAGE?QUERY [A-PAGE?QUERY]
//
// Each page gets its own headless Chrome (its own process and temp profile, like two slot windows), never the user's
// Chrome, its windows or its profile. Pages are served from experiments/ by a server on 127.0.0.1 that this script
// starts and stops. With one page it measures B alone; with two it measures B while A runs beside it, and A too.
// The pages must not open an audio device: pass ?audio=clock and ?clock=metronome (the script refuses audio=line|mic).
// Out: per page the renderer, the canvas size, and the rAF interval p50/p95/p99, the share over 17.5 ms and the fps.
// --steps (Flow Lab, the hitch #523): also the sim's steps per frame, read from __qa.stepsLast / __qa.simTime in each
// rAF: the step counts, frames with 2 steps, hitches (a frame whose advance is 25 % or more off its time x the sim
// clock's rate x P) per second, the worst error, sim time dropped, each step's h x P in dtSim (min .. max).
// tools/flow-lab-steps.mjs is the same measure in node. --port: the server's port, 0 (any free one) or 8791 and up (a working copy's ports, docs/AGENT_MAC_BUILDERS.md).
// It refuses a software renderer (SwiftShader), whose numbers say nothing about the GPU. Do not run it while OBS or
// Resolume run, or beside heavy work: the numbers would be theirs.
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'experiments');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' };

const args = process.argv.slice(2), opt = { seconds: 30, warmup: 10, size: '960x540', dpr: 1, port: 0, steps: false }, pages = [];
for (let i = 0; i < args.length; i++) {
  const m = /^--(seconds|warmup|size|dpr|port)$/.exec(args[i]);
  if (args[i] === '--steps') opt.steps = true;
  else if (m) opt[m[1]] = m[1] === 'size' ? args[++i] : Number(args[++i]);
  else pages.push(args[i]);
}
const [W, H] = opt.size.split('x').map(Number);
if (!pages.length || pages.length > 2 || !(W > 0 && H > 0) || !(opt.port === 0 || opt.port >= 8791)) { console.error('usage: node tools/frame-time.mjs [--seconds N] [--warmup N] [--size WxH] [--dpr N] [--port 0|8791+] [--steps] B-PAGE?QUERY [A-PAGE?QUERY]'); process.exit(2); }
for (const p of pages) {
  const q = new URLSearchParams(p.split('?')[1] || '');
  if (/^(line|mic)$/.test(q.get('audio') || '') || !q.get('audio')) { console.error(`${p}: pass audio=clock (no audio device is opened here)`); process.exit(2); }
}

// the static server: experiments/ only, nothing outside it
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(opt.port, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const kids = [], dirs = [], socks = [];
function cleanup() {
  for (const w of socks) try { w.close(); } catch {}
  for (const k of kids) try { k.kill('SIGTERM'); } catch {}
  for (const d of dirs) try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
  server.closeAllConnections(); server.close();
}
// every exit path closes the headless Chromes (14 Dec: one a tool left behind sat on the show's relay for days)
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { cleanup(); process.exit(130); });
process.on('exit', () => { for (const k of kids) if (k.exitCode === null && k.signalCode === null) try { k.kill('SIGKILL'); } catch {} });   // signalCode: SIGTERM'd already

// one headless Chrome per page; returns a DevTools session on its page
async function open(page) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-time-'));
  dirs.push(dir);
  const kid = spawn(CHROME, ['--headless=new', '--mute-audio', `--user-data-dir=${dir}`, '--remote-debugging-port=0', '--no-first-run',
    '--no-default-browser-check', `--window-size=${W},${H}`, `--force-device-scale-factor=${opt.dpr}`,
    '--autoplay-policy=no-user-gesture-required', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--enable-gpu', '--ignore-gpu-blocklist',
    'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  kids.push(kid);
  const ws = await new Promise((resolve, reject) => {
    let err = '';
    const t = setTimeout(() => reject(new Error('Chrome gave no DevTools address in 15 s: ' + err.slice(-300))), 15000);
    kid.stderr.on('data', d => { err += d; const m = /DevTools listening on (ws:\S+)/.exec(err); if (m) { clearTimeout(t); resolve(m[1]); } });
    kid.on('exit', c => reject(new Error(`Chrome exited ${c}: ${err.slice(-300)}`)));
  });
  const list = await (await fetch(ws.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*/, '/json/list'))).json();
  const sock = new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl);
  socks.push(sock);
  await new Promise((r, j) => { sock.onopen = r; sock.onerror = j; });
  let id = 0; const wait = new Map();
  sock.onmessage = e => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } };
  const send = (method, params = {}) => new Promise(r => { const n = ++id; wait.set(n, r); sock.send(JSON.stringify({ id: n, method, params })); });
  const evalJs = async expr => { const m = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (m.result && m.result.exceptionDetails) throw new Error(`${page}: ${m.result.exceptionDetails.text}`); return m.result && m.result.result && m.result.result.value; };
  await send('Page.enable');
  await send('Page.navigate', { url: base + page });
  return { page, evalJs, sock };
}

// the rAF intervals over the window, measured in the page; plus what the page draws with
const MEASURE = s => `new Promise(res => { const iv = []; let last = 0; const end = performance.now() + ${s * 1000};
  const step = t => { if (last) iv.push(t - last); last = t; if (t < end) requestAnimationFrame(step); else res(iv); };
  requestAnimationFrame(step); })`;
// --steps: per rAF [t, steps, simTime, dropped, owed per second (rate x P), dtSim, P], Flow Lab's __qa (null elsewhere)
const STEPS = s => `new Promise(res => { const out = []; const end = performance.now() + ${s * 1000};
  const step = t => { const q = window.__qa, fl = q && q.flow;
    if (fl) { const st = fl.st, T = fl.settings, rate = (st.cur.forces.some(f => f.U === 'strouhal') ? 1 / T.fNat / st.C.kU : 1) * T.bpm / 120;
      out.push([t, q.stepsLast, q.simTime, q.droppedSimTime || 0, rate * st.C.P, T.dtSim, st.C.P]); }
    if (t < end) requestAnimationFrame(step); else res(out.length ? out : null); };
  requestAnimationFrame(step); })`;
function stepsLine(rows) {
  if (!rows || rows.length < 2) return '  steps: no Flow Lab __qa.flow on this page';
  const n = {}, hs = []; let hitch = 0, worst = 0, two = 0;
  for (let k = 1; k < rows.length; k++) {
    const [t, s, sim, , owedPerS, dtSim] = rows[k], dt = Math.min(1 / 30, Math.max(1 / 240, (t - rows[k - 1][0]) / 1000));
    const e = Math.abs((sim - rows[k - 1][2]) / (dt * owedPerS) - 1);
    n[s] = (n[s] || 0) + 1; if (s === 2) two++; if (e >= 0.25) hitch++; worst = Math.max(worst, e);
    if (s) hs.push((sim - rows[k - 1][2]) / s / dtSim);
  }
  const f = rows.length - 1;
  return `  steps ${JSON.stringify(n)} · 2-step ${two} of ${f} · hitch ${(hitch / (f / 60)).toFixed(2)}/s · worst ${worst.toFixed(2)} · dropped ${(rows.at(-1)[3] - rows[0][3]).toFixed(3)} s · h x P ${Math.min(...hs).toFixed(4)} .. ${Math.max(...hs).toFixed(4)} x dtSim`;
}
const INFO = `(() => { const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0];
  const g = document.createElement('canvas').getContext('webgl2'), x = g && g.getExtension('WEBGL_debug_renderer_info');
  return { renderer: x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : (g ? g.getParameter(g.RENDERER) : 'no webgl2'),
    canvas: c ? c.width + 'x' + c.height : 'none', dpr: devicePixelRatio,
    errors: window.__qa && window.__qa.errors ? [].concat(window.__qa.errors).length : null }; })()`;
const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];

try {
  const open_ = await Promise.all(pages.map(open));
  await new Promise(r => setTimeout(r, opt.warmup * 1000));
  const runs = await Promise.all(open_.map(async s => {
    const info = await s.evalJs(INFO);
    if (!opt.steps) return { s, info, iv: await s.evalJs(MEASURE(opt.seconds)) };
    const rows = await s.evalJs(STEPS(opt.seconds));   // one rAF loop: the intervals from its own times
    return { s, info, rows, iv: (rows || []).slice(1).map((r, k) => r[0] - rows[k][0]) };
  }));
  console.log(`frame-time: ${new Date().toISOString()} · ${os.cpus()[0].model} · ${opt.size} dpr ${opt.dpr} · warm-up ${opt.warmup} s, measured ${opt.seconds} s · ${pages.length === 1 ? 'alone' : 'B beside A, each its own headless Chrome'}`);
  let bad = false;
  runs.forEach(({ s, info, iv, rows }, i) => {
    const a = [...iv].sort((x, y) => x - y), over = iv.filter(v => v > 17.5).length, sum = iv.reduce((x, y) => x + y, 0);
    console.log(`${i ? 'A' : 'B'} ${s.page}`);
    console.log(`  renderer ${info.renderer} · canvas ${info.canvas} · dpr ${info.dpr} · __qa.errors ${info.errors}`);
    console.log(`  rAF interval p50 ${pct(a, 0.5).toFixed(2)} · p95 ${pct(a, 0.95).toFixed(2)} · p99 ${pct(a, 0.99).toFixed(2)} ms · ${over} of ${iv.length} > 17.5 ms (${(100 * over / iv.length).toFixed(1)} %) · ${(1000 * iv.length / sum).toFixed(1)} fps`);
    if (opt.steps) console.log(stepsLine(rows));
    if (/swiftshader|software|llvmpipe/i.test(info.renderer)) bad = true;
  });
  if (bad) { console.error('refused: a software renderer; these numbers do not measure the GPU'); process.exitCode = 3; }
} catch (e) { console.error('frame-time:', e.message); process.exitCode = 1; }
finally { cleanup(); setTimeout(() => process.exit(), 500).unref(); }   // a Chrome slow to quit must not keep node up
