#!/usr/bin/env node
// tools/flow-lab-shed.mjs: vortex's swirl rate on this Mac, as check-13 measures it, on the stepped clock (#578, hitch4).
// The box's check-13 runs on the real clock with its GPU's adaptive solver; this runs the same measure (qa/check-13-shed.mjs,
// imported, not copied) with the page's time stepped by flow-lab-proof-lib.mjs's STEPPER: 1000/60 ms a frame, the GPU
// made to finish each frame, no GPU timer. So every run of a point gives the same numbers, and 72 s of scene time take
// about 20 s. The solver's iteration count is set with --iters (forced: ?adaptive=0&pressureIters=N); without a timer the
// page's adaptive path would run 40.
//
//   node tools/flow-lab-shed.mjs [--bpms 90,120,150,174] [--iters 20,25,32,40] [--locks on,off] [--speeds 0.17,0.5,0.83]
//        [--winds 0,1] [--warm 12] [--port 0|8791+] [--experiments dir] [--extra '&k=v'] [--json]
//
// One row a point: want (P x BPM/120 Hz, P the speed control's sheddings a beat), the shedding by zero crossings in real and sim time, the Fourier peak, the Strouhal
// numbers, the wake's amplitude, and its ±% against the want with check-13's art-mode gate (±5 %) when the lock is on.
// --speeds and --winds are the controls, 0..1 (?qaControls=speed:x,wind:y; vortex's speed at 0.17 / 0.5 / 0.83 is P 1/2 / 1 / 2,
// wind 0 / 1 is the inflow x 1/√2 / √2); not given, the control is untouched.
// Playwright: `playwright` as qa/ resolves it, or the path in PLAYWRIGHT (the Mac: slot-smoke-local/qa/node_modules/
// playwright/index.mjs). Chrome: CHROME_BIN or the Mac's Google Chrome, headless, Metal, muted, no audio output.
// It refuses a software renderer (SwiftShader). The port: 0 (any free one) or a working copy's, 8791 and up.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STEPPER } from '../qa/runner/test/flow-lab-proof-lib.mjs';
import { SHED } from '../qa/check-13-shed.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const USAGE = 'usage: node tools/flow-lab-shed.mjs [--bpms 90,120] [--iters 20,40] [--locks on,off] [--speeds 0.17,0.5,0.83] [--winds 0,1] [--warm 12] [--port 0|8791+] [--experiments dir] [--extra q] [--json]';
// a bad argument stops here, before Playwright loads or a port opens: exit 2 with a line naming it (third review of #578)
const fail = why => { console.error(`flow-lab-shed: ${why}`); console.error(USAGE); process.exit(2); };
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); if (i < 0) return d; const v = process.argv[i + 1]; if (v === undefined || v.startsWith('--')) fail(`--${k} needs a value`); return v; };
const NUM = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const num = (k, v) => { if (!NUM.test(v)) fail(`--${k}: '${v}' is not a number`); return Number(v); };
// a list of numbers, each checked; ok(x) the range it must lie in, said by `range`
const nums = (k, d, ok = () => true, range = '') => {
  const raw = arg(k, d); if (raw === null) return [NaN];   // not given: the control stays untouched
  const xs = raw.split(',').map(v => num(k, v.trim()));
  for (const x of xs) if (!ok(x)) fail(`--${k}: ${x} is out of range${range ? ' (' + range + ')' : ''}`);
  return xs;
};
const opt = { bpms: nums('bpms', '90,120,150,174', x => x > 0, 'over 0'), iters: nums('iters', '40', x => Number.isInteger(x) && x >= 1, 'a whole number from 1'),
  locks: arg('locks', 'on,off').split(','), speeds: nums('speeds', null, x => x >= 0 && x <= 1, '0..1'), winds: nums('winds', null, x => x >= 0 && x <= 1, '0..1'),
  warm: num('warm', arg('warm', '12')), port: num('port', arg('port', '0')),
  exp: path.resolve(arg('experiments', path.join(here, '..', 'experiments'))), extra: arg('extra', ''), json: process.argv.includes('--json') };
for (const l of opt.locks) if (!/^(on|off)$/.test(l)) fail(`--locks: '${l}' is not on or off`);
if (!(opt.warm >= 0)) fail(`--warm: ${opt.warm} is under 0`);
if (!(opt.port === 0 || (Number.isInteger(opt.port) && opt.port >= 8791 && opt.port <= 65535))) fail(`--port: ${opt.port} is not 0 or 8791 and up (a working copy's ports)`);
if (!fs.existsSync(path.join(opt.exp, 'scene.html'))) fail(`--experiments: no scene.html in ${opt.exp}`);
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css' };
const server = http.createServer((q, res) => {
  const rel = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/+/, ''), p = path.resolve(opt.exp, rel);
  if (!p.startsWith(opt.exp + path.sep) || !fs.existsSync(p) || !fs.statSync(p).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(p).pipe(res);
});
await new Promise(r => server.listen(opt.port, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/scene.html`;
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
  args: ['--mute-audio', '--disable-audio-output', '--use-angle=metal', '--ignore-gpu-blocklist'] });
const close = async () => { try { await browser.close(); } catch {} server.close(); };
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, async () => { await close(); process.exit(130); });

// in the page: warm up, then run check-13's SHED while stepping frames until it returns (it awaits 60 s of rAF time)
const RUN = `async ({ warm }) => {
  const S = window.__flowStep;
  for (let i = 0; i < warm * 60; i++) { S.advance(); S.frame(); }
  let out = null, err = null;
  (${SHED.toString()})().then(r => { out = r; }, e => { err = e; });
  for (let i = 0; !out && !err; i++) {
    if (i > 70 * 60) throw new Error('SHED did not finish in 70 s of stepped time');
    S.advance(); S.frame();
    for (let k = 0; k < 4; k++) await null;
  }
  if (err) throw err;
  const g = document.createElement('canvas').getContext('webgl2'), x = g && g.getExtension('WEBGL_debug_renderer_info');
  return { ...out, iters: __qa.iters, P: __qa.flow.st.C.P, renderer: x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : '?' };
}`;

// a control not given stays untouched (vortex's speed at 1 sheddings a beat, wind's kU 1)
const ctl = (speed, wind) => { const c = [['speed', speed], ['wind', wind]].filter(([, v]) => !Number.isNaN(v)).map(([k, v]) => `${k}:${v}`); return c.length ? '&qaControls=' + c.join(',') : ''; };
const rows = [];
try {
  for (const it of opt.iters) for (const lock of opt.locks) for (const speed of opt.speeds) for (const wind of opt.winds) for (const bpm of opt.bpms) {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(STEPPER);
    const q = `s=13-flow-lab&recipe=vortex&probe=1&bpm=${bpm}&conserve=0&capture=1&seed=7&adaptive=0&pressureIters=${it}` +
      `${lock === 'off' ? '&lock=0' : ''}${ctl(speed, wind)}${opt.extra}`;
    await page.goto(`${base}?${q}`);
    await page.waitForFunction(() => window.__flowStep && window.__flowStep.pending > 0 && window.__qa && window.__qa.flow, null, { timeout: 20000 });
    const t0 = Date.now(), r = await page.evaluate(`(${RUN})(${JSON.stringify({ warm: opt.warm })})`);
    await page.close();
    if (/swiftshader/i.test(r.renderer)) throw new Error(`software renderer (${r.renderer}): its numbers say nothing about the GPU`);
    // speed's P sheds P vortices a beat (13-flow-lab-controls.mjs), so the swirl's rate to hit is P x BPM/120
    const want = r.expected * r.P, off = r.zeroCross ? r.zeroCross / want - 1 : null;
    const row = { bpm, iters: r.iters, lock, speed, wind, P: r.P, ...r, want, off, pass: lock === 'on' ? off !== null && Math.abs(off) <= 0.05 : null, errors, secs: (Date.now() - t0) / 1000 };
    rows.push(row);
    if (!opt.json) {
      const f = (v, n = 3) => (v == null ? '-' : v.toFixed(n));
      console.log(`${bpm} BPM · ${r.iters} it · lock ${lock} · speed ${Number.isNaN(speed) ? '-' : speed} (P ${r.P}) · wind ${Number.isNaN(wind) ? '-' : wind}: want ${f(want)} got ${f(r.zeroCross)} Hz` +
        ` (${off == null ? '-' : (off >= 0 ? '+' : '') + f(100 * off, 1)} %${row.pass === null ? '' : row.pass ? ' ✅' : ' ❌'}) · Fourier ${f(r.fourier)}` +
        ` · sim ${f(r.simHz)} Hz/sim-s · St ${f(r.stReal, 4)} (sim ${f(r.stSim, 4)}) · amp ${f(r.amp, 2)} · sim/real ${f(r.simPerReal)}` +
        `${errors.length ? ' · errors ' + errors.join('; ') : ''}`);
    }
  }
  if (opt.json) console.log(JSON.stringify(rows, null, 1));
  else if (rows[0]) console.log(`renderer: ${rows[0].renderer}`);
} finally { await close(); }
