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
  .filter(({ s }) => /--headless|chromium\.launch\(/.test(s) || viaLib(s));   // a Chrome of its own, through Playwright, or through tools/headless-lib.mjs
const viaPlaywright = s => /from 'playwright'/.test(s);
// tools/headless-lib.mjs starts the Chrome for the tools that import it (scene-stills, scene-strip): the exit and
// signal handlers are the lib's, checked below as any spawner's, and installed by its launchChrome
function viaLib(s) { return /import \{[^}]*\blaunchChrome\b[^}]*\} from '\.\/headless-lib\.mjs'/.test(s); }

test('headless Chrome tools: each one is found, closes its Chrome on every exit path, and never names port 8790', () => {
  const names = tools.map(t => t.f);
  for (const f of ['tools/headless-lib.mjs', 'tools/scene-stills.mjs', 'tools/scene-strip.mjs', 'tools/frame-time.mjs', 'qa/run.mjs', 'qa/check-shared.mjs', 'qa/runner/exp-run.mjs']) assert.ok(names.includes(f), `${f} starts a headless Chrome`);
  for (const { f, s } of tools) {
    // spawns one itself: --headless on a command line it spawns, not through Playwright (review #535: by any variable)
    if (/--headless/.test(s) && /\bspawn\(/.test(s) && !viaPlaywright(s) && /\.m?js$/.test(f)) {
      assert.match(s, /process\.on\('exit'/, `${f}: an 'exit' handler closes the Chrome it spawned`);
      // a handler for the signal, not a kill that sends it (review #535): process.on('SIGTERM', ...) or
      // for (const sig of [..., 'SIGTERM', ...]) process.on(sig, ...)
      const listed = [...s.matchAll(/for \(const (\w+) of \[([^\]]*)\]\) process\.on\(\1\b/g)].map(m => m[2]).join(' ');
      for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) assert.ok(s.includes(`process.on('${sig}'`) || listed.includes(`'${sig}'`), `${f}: a ${sig} handler closes it too`);
    }
    if (viaLib(s)) assert.match(s, /\blaunchChrome\(/, `${f}: its Chrome comes from the lib's launchChrome, which installs the handlers`);
    if (f.endsWith('.mjs') || f.endsWith('.js')) assert.doesNotMatch(s, /\b8790\b/, `${f}: a headless page never opens the show's port`);
  }
  // muted with Chrome's own --mute-audio, never the page's ?muted=1 (it silences the scene's clicks, not Chrome;
  // docs/AGENT_MAC_BUILDERS.md): the lib's launch line has the flag, and neither it nor a tool on it asks for muted=1
  const lib = tools.find(t => t.f === 'tools/headless-lib.mjs');
  assert.match(lib.s, /'--mute-audio'/);
  for (const { f, s } of tools.filter(t => t === lib || viaLib(t.s))) assert.doesNotMatch(s.replace(/\/\/.*$/gm, ''), /muted[=:]\s*'?1/, `${f}: no ?muted=1 (comments aside)`);
});
