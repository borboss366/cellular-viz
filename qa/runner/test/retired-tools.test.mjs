// #703: qa/run.mjs names a hosted scene's runs by its module (qa/run-exp.mjs), and the two tools retired with the
// pages they opened (qa/check-18.mjs, qa/check-branch.sh) say so and exit 2 before they load Playwright or fetch.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expName } from '../../run-exp.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('expName: a page by its file name, a hosted scene by its module', () => {
  assert.equal(expName('26-lattice-gas.html'), '26-lattice-gas');
  assert.equal(expName('scene.html?s=06-lenia-effects'), '06-lenia-effects');
  assert.equal(expName('scene.html?clock=metronome&s=16-hodge-kaleidoscope&x=1'), '16-hodge-kaleidoscope');
  assert.equal(expName('scene.html'), 'scene', 'the box swipe path (exp.page "scene") as before');
  assert.equal(expName('scene.html?clock=metronome'), 'scene.html?clock=metronome', 'no s=: unchanged, as before');
});

test('qa/check-18.mjs: retired, exits 2 with one line when its page is not in --experiments (no Playwright needed)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check18-'));
  try {
    const r = spawnSync(process.execPath, [path.join(REPO, 'qa', 'check-18.mjs'), '--experiments', dir], { encoding: 'utf8', timeout: 20e3 });
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /check-18\.mjs is retired/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('qa/check-branch.sh: retired, exits 2 before any fetch', () => {
  const r = spawnSync('sh', [path.join(REPO, 'qa', 'check-branch.sh'), 'some-branch'], { encoding: 'utf8', timeout: 20e3 });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /check-branch\.sh is retired/);
});
