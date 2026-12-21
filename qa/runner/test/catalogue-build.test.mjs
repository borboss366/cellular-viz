// tools/catalogue-build.mjs (#555): the one helper that runs the catalogue script for the page server, a pin, the
// box's runner and the QA viewer: { text } only for an exit 0 that printed JSON, else { error } with the reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCatalogue, resultOf, whyFailed } from '../../../tools/catalogue-build.mjs';
import { CATALOGUE_TEXT, ROOT } from './fixtures/catalogue.mjs';

test('whyFailed: the error\'s own line, else the last line, else why the node did not run', () => {
  assert.equal(whyFailed({ status: 1, stderr: 'file:///x.mjs:3\n  throw e\nError: 39-psy-pulse.mjs: CONTROLS: bad\n    at x (file:///x.mjs:3:9)\n' }), 'Error: 39-psy-pulse.mjs: CONTROLS: bad');
  assert.equal(whyFailed({ status: 1, stderr: 'a scene threw\n\n' }), 'a scene threw');
  assert.equal(whyFailed({ status: null, stderr: '', error: Object.assign(new Error('spawn /nope ENOENT'), { code: 'ENOENT' }) }), 'spawn /nope ENOENT');
  assert.equal(whyFailed({ status: null, stderr: '', error: Object.assign(new Error('spawnSync node ETIMEDOUT'), { code: 'ETIMEDOUT' }) }), 'timed out');
  assert.equal(whyFailed({ status: null, stderr: '', signal: 'SIGKILL' }), 'killed by SIGKILL');
  assert.equal(whyFailed({ status: 3, stderr: '' }), 'exit 3');
});

test('resultOf: text only for exit 0 with JSON', () => {
  assert.deepEqual(resultOf({ status: 0, stdout: '{"version":1}\n' }), { text: '{"version":1}\n' });
  assert.deepEqual(resultOf({ status: 0, stdout: 'not json' }), { error: 'tools/scene-catalogue.mjs printed no JSON' });
  assert.match(resultOf({ status: 2, stdout: '{}', stderr: 'TypeError: x is not a function\n' }).error, /^tools\/scene-catalogue\.mjs failed \(TypeError: x is not a function\)$/);
  assert.match(resultOf({ status: null, stdout: '', error: new Error('spawn node EACCES') }).error, /failed \(spawn node EACCES\)/);
});

test('buildCatalogue: this tree\'s catalogue; a missing script, a script with no JSON and a script that hangs each give the reason, never throw', () => {
  assert.deepEqual(buildCatalogue({ root: ROOT }), { text: CATALOGUE_TEXT });
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'catalogue-build-'));
  try {
    assert.match(buildCatalogue({ root: T }).error, /failed \(.*Cannot find module/);
    const s = (name, src) => { const f = path.join(T, name); fs.writeFileSync(f, src); return f; };
    assert.deepEqual(buildCatalogue({ root: T, script: s('a.mjs', "process.stdout.write('[1, 2')") }), { error: 'tools/scene-catalogue.mjs printed no JSON' });
    assert.deepEqual(buildCatalogue({ root: T, script: s('b.mjs', 'setTimeout(() => {}, 60e3)'), timeoutMs: 300 }), { error: 'tools/scene-catalogue.mjs failed (timed out)' });
  } finally { fs.rmSync(T, { recursive: true, force: true }); }
});
