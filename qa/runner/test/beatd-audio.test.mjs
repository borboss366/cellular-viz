// beatd's audio in (docs/CELLULAR_VIZ_BRIEF_BEAT_SOURCES.md task 2): the file input's blocks on time and at real-time
// pace, the live input's time conversion and silence warning on fake numbers, the core feeding audio
// (python3 -m beatd.test_audio, standard library only, no device opened). Where there is no python3 it is skipped.
//   node --test qa/runner/test/beatd-audio.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const hasPython = spawnSync('python3', ['-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)']).status === 0;

test('beatd test_audio: block times, onsets on the beats, pacing, the stream clock, the silence warning (python3 -m beatd.test_audio)', { timeout: 60e3 }, t => {
  if (!hasPython) { t.skip('no python3 here'); return; }
  const r = spawnSync('python3', ['-m', 'beatd.test_audio'], { cwd: REPO, encoding: 'utf8', timeout: 60e3, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^beatd test_audio: ok \(\d+ checks\)/m);
});
