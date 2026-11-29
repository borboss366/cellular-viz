// beatd's source in its own env, run as a child process (docs/CELLULAR_VIZ_BRIEF_BEAT_SOURCES.md task 2): the same
// answers as in-process, a slow child does not slow beatd, a child that raises or is killed stops alone, no orphan
// process (python3 -m beatd.test_child, standard library only, no device opened). Where there is no python3 it is skipped.
//   node --test qa/runner/test/beatd-child.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const hasPython = spawnSync('python3', ['-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)']).status === 0;

test('beatd test_child: same answers as in-process, a slow child, a dying child, no orphan (python3 -m beatd.test_child)', { timeout: 90e3 }, t => {
  if (!hasPython) { t.skip('no python3 here'); return; }
  const r = spawnSync('python3', ['-m', 'beatd.test_child'], { cwd: REPO, encoding: 'utf8', timeout: 90e3, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^beatd test_child: ok \(\d+ checks\)/m);
});
