// tools/shared-clock-loop.mjs (#677): a signal while Chromium is still launching (#690 round 3). Its cleanup waits for
// the launch and closes the browser it gives, then the server and the temp folder go, and it exits 130. Playwright
// here is a stub (PLAYWRIGHT_FROM): its launch resolves well after the signal, and its close is slow, so an exit that
// does not wait for either is caught.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnLimited } from '../../../tools/child-limit.mjs';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const STUB = `const fs = require('node:fs'), log = process.env.STUB_LOG, note = s => fs.appendFileSync(log, s + '\\n');
const browser = { close: () => new Promise(r => setTimeout(() => { note('close'); r(); }, 100)),
  newContext: () => new Promise(() => {}) };
exports.chromium = { launch: () => { note('launch'); return new Promise(r => setTimeout(() => { note('launched'); r(browser); }, 600)); } };
`;

test('shared-clock-loop: a signal during the launch closes the launched browser and removes the temp folder (#690 round 3)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loop-test-'));
  let child = null;
  try {
    const pw = path.join(dir, 'pw'), tmp = path.join(dir, 'tmp'), log = path.join(dir, 'log');
    fs.mkdirSync(path.join(pw, 'node_modules/playwright'), { recursive: true }); fs.mkdirSync(tmp);
    fs.writeFileSync(path.join(pw, 'node_modules/playwright/index.js'), STUB);
    fs.writeFileSync(log, '');
    // under a time limit (#707): the tool starts a Chromium for real, here a stub's
    child = spawnLimited('shared-clock-loop.test.mjs', process.execPath, [path.join(ROOT, 'tools/shared-clock-loop.mjs'), '1'],
      { cwd: ROOT, env: { ...process.env, PLAYWRIGHT_FROM: pw, STUB_LOG: log, TMPDIR: tmp }, stdio: ['ignore', 'ignore', 'pipe'] }, 30000);
    let err = ''; child.stderr.on('data', d => { err += d; });
    const exited = child.exited;
    const lines = () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);
    for (let t = Date.now(); !lines().includes('launch'); ) {
      assert.ok(Date.now() - t < 10e3, `the stub's launch was never called: ${err}`);
      await new Promise(r => setTimeout(r, 10));
    }
    assert.ok(fs.readdirSync(tmp).some(f => f.startsWith('shared-loop-')), 'the tool made its temp folder');
    child.kill('SIGTERM');
    const { code, signal } = await exited;
    assert.deepEqual({ code, signal }, { code: 130, signal: null }, err);
    assert.deepEqual(lines().slice(0, 2), ['launch', 'launched']);
    assert.ok(lines().includes('close'), `the launched browser was closed before the exit: ${lines()}`);
    assert.deepEqual(fs.readdirSync(tmp).filter(f => f.startsWith('shared-loop-')), [], 'the temp folder is gone');
  } finally {
    // an assertion that fails before the signal leaves the tool waiting on the stub's newContext: it is stopped here
    if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
