#!/usr/bin/env node
// #677's loop: the steps of qa/runner/test/clock-shared-smoke.test.mjs (the publisher page and 27 with ?clock=shared in
// one headless Chromium context, muted) run many times on any machine with Playwright, to see the shared clock's last
// error message by message. Each run prints one JSON line:
//   oldRead / oldFail  the single reading at READ_AT ms after Play, as the test read it before #677 (missing: a fail)
//   settled / waitMs   the test's reading since #677 (qa/runner/shared-settle.mjs: 5 messages in a row under 10 ms, 5 s)
//   n, over10, max     every message's last error from Play to the end (|ms|; n counts finite readings only), and
//                      burstAt: the first message at 10 ms or over (-1: none)
//   trace              with --trace: each message's last error (ms) from the one before burstAt, 16 messages
//   pubMs / sceneMs    with --sides: at burstAt, how far each page's audio time moved against the wall clock since
//                      Play (the page that moved is the one that stepped)
// Usage: node tools/shared-clock-loop.mjs [runs] [--read-at ms] [--load n] [--sides] [--trace]
//   PLAYWRIGHT_FROM=<a folder with node_modules/playwright> (default: the current folder)
//   --load n: n busy loops (`yes`) while it runs, stopped at the end. Never on the box: it is read-only for this.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { SETTLE, settledReading, under } from '../qa/runner/shared-settle.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : d; };
const RUNS = args[0] !== undefined && !args[0].startsWith('--') && Number.isFinite(+args[0]) ? +args[0] : 5;
const READ_AT = opt('--read-at', 15e3), LOAD = opt('--load', 0), SIDES = args.includes('--sides'), TRACE = args.includes('--trace');

const S = await import(path.join(REPO, 'qa/conduct-serve.mjs'));
const pw = createRequire(path.join(path.resolve(process.env.PLAYWRIGHT_FROM || '.'), 'x.cjs'))('playwright');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shared-loop-'));
fs.mkdirSync(path.join(root, 'tracks')); fs.mkdirSync(path.join(root, 'sessions'));
const srv = http.createServer(S.createHandler({ tracksDir: path.join(root, 'tracks'), sessionsDir: path.join(root, 'sessions'), repo: REPO }));
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}/experiments`;
const load = Array.from({ length: LOAD }, () => spawn('yes', [], { stdio: 'ignore' }));
let browser = null, launching = null, cleaning = null, signalled = false;
// what it started goes on every way out, once (a signal and the loop's own end wait for the same cleanup): the busy
// loops, the browser (one still launching too: cleanup waits for it and closes it, #690 round 3), the server, the
// temp folder
function cleanup() {
  return cleaning || (cleaning = (async () => {
    for (const p of load) p.kill();
    if (launching) await launching.then(b => b.close(), () => {}).catch(() => {});
    if (browser) await browser.close().catch(() => {});
    if (srv.closeAllConnections) srv.closeAllConnections();
    srv.close(); fs.rmSync(root, { recursive: true, force: true });
  })());
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { signalled = true; cleanup().finally(() => process.exit(130)); });

try {
  for (let i = 0; i < RUNS && !signalled; i++) {
    launching = pw.chromium.launch({ headless: true, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const b = await launching;
    launching = null;
    // a signal during the launch: cleanup closes this browser too (it waits for the launch); the loop stops here
    if (signalled) { await b.close().catch(() => {}); break; }
    browser = b;
    try {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const pub = await ctx.newPage(), scene = await ctx.newPage();
      await pub.goto(`${base}/clock-publish.html?bpm=128`, { timeout: 20e3 });
      await pub.waitForFunction(() => window.__qa && window.__qa.publisher && window.__qa.publisher.state().sent > 5, null, { timeout: 15e3 });
      await scene.goto(`${base}/27-eq-calibrate.html?clock=shared`, { timeout: 30e3 });
      await scene.click('#play', { timeout: 5000 });
      // every message from here: the scene's last error after it, and each page's audio time against the wall clock
      await scene.evaluate(() => {
        window.__rows = []; let p0 = null, s0 = null;
        new BroadcastChannel('cellular-viz-clock').onmessage = e => {
          const m = e.data; if (!m || m.type !== 'clock') return;
          const wall = (performance.timeOrigin + performance.now()) / 1000, pr = m.beats * 60 / m.bpm - m.t / 1000, sr = window.__qa.audioIn.now - wall;
          if (p0 === null) { p0 = pr; s0 = sr; }
          setTimeout(() => window.__rows.push({ err: window.__qa.sharedClock.lastErrMs, pub: (pr - p0) * 1000, scene: (sr - s0) * 1000 }), 0);
        };
      });
      await scene.waitForTimeout(READ_AT);
      const old = await scene.evaluate(() => window.__qa.sharedClock && window.__qa.sharedClock.lastErrMs);
      const t0 = Date.now();
      const settled = await settledReading(scene);
      const waitMs = Date.now() - t0;
      const rows = await scene.evaluate(() => window.__rows);
      const abs = rows.map(r => r.err).filter(Number.isFinite).map(Math.abs), at = rows.findIndex(r => Number.isFinite(r.err) && Math.abs(r.err) >= SETTLE.limitMs);
      const line = { run: i, oldRead: old, oldFail: !under(old), settled: !!(settled && under(settled.lastErrMs)), waitMs, n: abs.length,
        over10: abs.filter(x => x >= SETTLE.limitMs).length, max: abs.length ? Math.max(...abs) : null, burstAt: at };
      if (TRACE && at >= 0) line.trace = rows.slice(Math.max(0, at - 1), at + 15).map(r => r.err);
      if (SIDES && at >= 0) Object.assign(line, { pubMs: +rows[at].pub.toFixed(2), sceneMs: +rows[at].scene.toFixed(2) });
      console.log(JSON.stringify(line));
    } finally { if (browser) await browser.close().catch(() => {}); browser = null; }
  }
} catch (e) { if (!signalled) throw e;   // a signal closed the browser under the run: not an error of its own
} finally { await cleanup(); }
