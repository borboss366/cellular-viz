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
// a scene's own headless check lives beside it (experiments/NN-name-check.mjs), so a scene PR holds only new files
// and can still join the test set (#555, qa/runner/test-set.mjs); no scene is named here
const SCENE_CHECK = /^experiments\/\d\d-[\w-]+-check\.mjs$/;
const sceneChecks = () => files('experiments').filter(f => SCENE_CHECK.test(f));
// and one level of folders under tools/ (a scene's factory and its tools, as tools/<folder>/; none named here)
const toolDirs = () => fs.readdirSync(path.join(ROOT, 'tools'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => path.join('tools', d.name));
const tools = [...files('tools'), ...toolDirs().flatMap(files), ...files('qa'), ...files('qa/runner'), ...sceneChecks()]
  .map(f => ({ f, s: fs.readFileSync(path.join(ROOT, f), 'utf8') }))
  .filter(({ f, s }) => /--headless|chromium\.launch\(/.test(s) || viaLib(s, f));   // a Chrome of its own, through Playwright, or through tools/headless-lib.mjs
const viaPlaywright = s => /from 'playwright'/.test(s);
// tools/headless-lib.mjs starts the Chrome for the tools that import it (scene-stills, scene-strip): the exit and
// signal handlers are the lib's, checked below as any spawner's, and installed by its launchChrome
// muted=1 or muted: '1' (also "1", `1`, 1) as an option a page is given
const MUTED = /\bmuted\s*[=:]\s*['"`]?1\b/;
const codeOf = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
// the one headless tool that asks for ?muted=1 today, on purpose: Riemann's canyon with the metronome not playing and
// time frozen (its header). Found 24 Dec (#581's review); the user decides whether it moves to --mute-audio.
const MUTED_KNOWN = { 'qa/canyon-closeup.mjs': 'frozen time, the metronome not playing' };
// imports launchChrome from tools/headless-lib.mjs, the path resolved from the file's own folder (f: repo-relative)
function viaLib(s, f) {
  return [...s.matchAll(/import \{([^}]*)\} from '([^']+)'/g)]
    .some(m => /\blaunchChrome\b/.test(m[1]) && path.posix.normalize(path.posix.join(path.posix.dirname(f), m[2])) === 'tools/headless-lib.mjs');
}

test('headless Chrome tools: each one is found, closes its Chrome on every exit path, and never names port 8790', () => {
  const names = tools.map(t => t.f);
  for (const f of ['tools/headless-lib.mjs', 'tools/scene-stills.mjs', 'tools/scene-strip.mjs', 'tools/frame-time.mjs', 'qa/run.mjs', 'qa/check-shared.mjs', 'qa/runner/exp-run.mjs', 'tools/ideas-tracker/click-checks.mjs']) assert.ok(names.includes(f), `${f} starts a headless Chrome`);
  assert.ok(toolDirs().length > 0 && names.some(n => /^tools\/[^/]+\/[^/]+$/.test(n)), 'tools in a folder under tools/ are found too');
  for (const { f, s } of tools) {
    // spawns one itself: --headless on a command line it spawns, not through Playwright (review #535: by any variable)
    if (/--headless/.test(s) && /\bspawn\(/.test(s) && !viaPlaywright(s) && /\.m?js$/.test(f)) {
      assert.match(s, /process\.on\('exit'/, `${f}: an 'exit' handler closes the Chrome it spawned`);
      // a handler for the signal, not a kill that sends it (review #535): process.on('SIGTERM', ...) or
      // for (const sig of [..., 'SIGTERM', ...]) process.on(sig, ...)
      const listed = [...s.matchAll(/for \(const (\w+) of \[([^\]]*)\]\) process\.on\(\1\b/g)].map(m => m[2]).join(' ');
      for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) assert.ok(s.includes(`process.on('${sig}'`) || listed.includes(`'${sig}'`), `${f}: a ${sig} handler closes it too`);
    }
    if (viaLib(s, f)) assert.match(s, /\blaunchChrome\(/, `${f}: its Chrome comes from the lib's launchChrome, which installs the handlers`);
    if (f.endsWith('.mjs') || f.endsWith('.js')) assert.doesNotMatch(s, /\b8790\b/, `${f}: a headless page never opens the show's port`);
  }
  // muted with Chrome's own --mute-audio, never the page's ?muted=1 (it silences the clock's drums for the scene too, so
  // it sees no energy; docs/AGENT_MAC_BUILDERS.md). Every tool found above: no muted=1 / muted: '1' in its code, in any
  // quote style or none (comments aside: a // that starts a line or follows a space, so a URL's // is kept). The lib's
  // launch line has the flag.
  const lib = tools.find(t => t.f === 'tools/headless-lib.mjs');
  assert.match(lib.s, /'--mute-audio'/);
  for (const { f, s } of tools) {
    if (MUTED_KNOWN[f]) continue;
    assert.doesNotMatch(codeOf(s), MUTED, `${f}: no ?muted=1`);
  }
  // the one known exception is still there and still the reason (once fixed, take it out of MUTED_KNOWN)
  for (const f of Object.keys(MUTED_KNOWN)) assert.match(codeOf(tools.find(t => t.f === f).s), MUTED, `${f} no longer asks for muted=1: drop it from MUTED_KNOWN`);
});

// nothing on main matches the two scene-check patterns yet (#596's review), so they are checked on samples here
test('headless Chrome tools: the scene-check patterns find what they should', () => {
  for (const f of ['experiments/99-sample-check.mjs', 'experiments/12-a-check.mjs']) assert.ok(SCENE_CHECK.test(f), f);
  for (const f of ['experiments/99-sample.mjs', 'experiments/99-sample-math.mjs', 'experiments/check.mjs',
    'experiments/vendor/99-x-check.mjs', 'experiments/99-x-check.js', 'tools/99-x-check.mjs']) assert.ok(!SCENE_CHECK.test(f), f);
  assert.ok(viaLib("import { launchChrome, x } from '../tools/headless-lib.mjs';", 'experiments/99-x-check.mjs'), 'a scene check through ../tools/');
  assert.ok(viaLib("import { launchChrome } from './headless-lib.mjs';", 'tools/x.mjs'), 'a tool beside the lib');
  assert.ok(viaLib("import { launchChrome } from '../headless-lib.mjs';", 'tools/sub/x.mjs'), 'a tool in a folder under tools/');
  assert.ok(!viaLib("import { launchChrome } from '../headless-lib.mjs';", 'tools/x.mjs'), 'no other path');
  assert.ok(!viaLib("import { launchChrome } from '../headless-lib.mjs';", 'experiments/99-x-check.mjs'), 'no other path from a scene check');
  assert.ok(!viaLib("import { other } from '../tools/headless-lib.mjs';", 'experiments/99-x-check.mjs'), 'not without launchChrome');
});
