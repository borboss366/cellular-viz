#!/usr/bin/env node
// #677's loop: the steps of qa/runner/test/clock-shared-smoke.test.mjs (the publisher page and 27 with ?clock=shared in
// one headless Chromium context), run many times on any machine with Playwright, to see the shared clock's last error
// message by message. Each run prints one JSON line:
//   oldRead / oldFail  the single reading at READ_AT ms after Play, as the test read it before #677
//   settled / waitMs   the test's reading since #677: five messages in a row under 10 ms, at most 5 s
//   n, over10, max     every message's last error from Play to the end (|ms|), and burstAt: the first over 10 (-1: none)
//   pubMs / sceneMs    with --sides: at that first burst, how far each page's audio time moved against the wall clock
//                      since Play (the page that moved is the one that stepped)
// Usage: node tools/shared-clock-loop.mjs [runs] [--read-at ms] [--load n] [--sides]
//   PLAYWRIGHT_FROM=<a folder with node_modules/playwright> (default: the current folder)
//   --load n: n busy loops (`yes`) while it runs, stopped at the end. Never on the box: it is read-only for this.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : d; };
const RUNS = Number.isFinite(+args[0]) && args[0] !== undefined && !args[0].startsWith('--') ? +args[0] : 5;
const READ_AT = opt('--read-at', 15e3), LOAD = opt('--load', 0), SIDES = args.includes('--sides');
const LIMIT = 10, SETTLE_MS = 5000;   // as in the test

const S = await import(path.join(REPO, 'qa/conduct-serve.mjs'));
const pw = createRequire(path.join(path.resolve(process.env.PLAYWRIGHT_FROM || '.'), 'x.cjs'))('playwright');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shared-loop-'));
fs.mkdirSync(path.join(root, 'tracks')); fs.mkdirSync(path.join(root, 'sessions'));
const srv = http.createServer(S.createHandler({ tracksDir: path.join(root, 'tracks'), sessionsDir: path.join(root, 'sessions'), repo: REPO }));
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}/experiments`;
const load = Array.from({ length: LOAD }, () => spawn('yes', [], { stdio: 'ignore' }));
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { for (const p of load) p.kill(); process.exit(130); });   // the busy loops never outlive it
try {
  for (let i = 0; i < RUNS; i++) {
    const browser = await pw.chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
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
      const old = await scene.evaluate(() => window.__qa.sharedClock.lastErrMs);
      const t0 = Date.now();
      const settled = await scene.waitForFunction(lim => {   // the test's own wait (#677)
        const s = window.__qa && window.__qa.sharedClock, w = window.__settle || (window.__settle = { msgs: -1, run: 0 });
        if (!s || s.msgs === w.msgs) return false;
        w.msgs = s.msgs; w.run = Number.isFinite(s.lastErrMs) && Math.abs(s.lastErrMs) < lim ? w.run + 1 : 0;
        return w.run >= 5;
      }, LIMIT, { timeout: SETTLE_MS, polling: 10 }).then(() => true, () => false);
      const waitMs = Date.now() - t0;
      const rows = await scene.evaluate(() => window.__rows);
      const abs = rows.map(r => Math.abs(r.err)).filter(Number.isFinite), at = rows.findIndex(r => Math.abs(r.err) >= LIMIT);
      const line = { run: i, oldRead: old, oldFail: !(Math.abs(old) < LIMIT), settled, waitMs, n: abs.length, over10: abs.filter(x => x >= LIMIT).length,
        max: abs.length ? Math.max(...abs) : null, burstAt: at };
      if (SIDES && at >= 0) Object.assign(line, { pubMs: +rows[at].pub.toFixed(2), sceneMs: +rows[at].scene.toFixed(2) });
      console.log(JSON.stringify(line));
    } finally { await browser.close().catch(() => {}); }
  }
} finally {
  for (const p of load) p.kill();
  if (srv.closeAllConnections) srv.closeAllConnections();
  srv.close(); fs.rmSync(root, { recursive: true, force: true });
}
