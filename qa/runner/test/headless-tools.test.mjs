// A headless Chrome a tool leaves behind is not harmless (14 Dec, notes/mac-session-2026-12-14.md): one left open for
// days with pages on localhost:8790 joined the show's relay with 40 connections as soon as a pin took the port. So:
// every tool here that spawns a headless Chrome itself closes it on every exit path (an 'exit' handler, which runs on
// process.exit, an uncaught error and a rejected top-level await, and the signals); one launched through Playwright
// is closed by Playwright when node exits. And no tool that starts a headless Chrome names port 8790: the show's port
// is for a pin, a working copy serves on 8791 or higher.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const files = dir => fs.readdirSync(path.join(ROOT, dir)).filter(f => /\.(mjs|js|sh)$/.test(f)).map(f => path.join(dir, f));
const tools = [...files('tools'), ...files('qa'), ...files('qa/runner')]
  .map(f => ({ f, s: fs.readFileSync(path.join(ROOT, f), 'utf8') }))
  .filter(({ s }) => /--headless|chromium\.launch\(/.test(s));   // a Chrome of its own, or one through Playwright
const viaPlaywright = s => /from 'playwright'/.test(s);

test('headless Chrome tools: each one is found, closes its Chrome on every exit path, and never names port 8790', () => {
  const names = tools.map(t => t.f);
  for (const f of ['tools/scene-stills.mjs', 'tools/frame-time.mjs', 'qa/run.mjs', 'qa/check-shared.mjs', 'qa/runner/exp-run.mjs']) assert.ok(names.includes(f), `${f} starts a headless Chrome`);
  for (const { f, s } of tools) {
    // spawns one itself: --headless on a command line it spawns, not through Playwright (review #535: by any variable)
    if (/--headless/.test(s) && /\bspawn\(/.test(s) && !viaPlaywright(s) && /\.m?js$/.test(f)) {
      assert.match(s, /process\.on\('exit'/, `${f}: an 'exit' handler closes the Chrome it spawned`);
      // a handler for the signal, not a kill that sends it (review #535): process.on('SIGTERM', ...) or
      // for (const sig of [..., 'SIGTERM', ...]) process.on(sig, ...)
      const listed = [...s.matchAll(/for \(const (\w+) of \[([^\]]*)\]\) process\.on\(\1\b/g)].map(m => m[2]).join(' ');
      for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) assert.ok(s.includes(`process.on('${sig}'`) || listed.includes(`'${sig}'`), `${f}: a ${sig} handler closes it too`);
    }
    if (f.endsWith('.mjs') || f.endsWith('.js')) assert.doesNotMatch(s, /\b8790\b/, `${f}: a headless page never opens the show's port`);
  }
});
