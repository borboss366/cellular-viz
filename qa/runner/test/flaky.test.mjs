// The honest retry (docs/TEAMS.md "The gate must mean something", steps 4 and 5): qa/runner/flaky.mjs reads the
// failing tests out of node --test's TAP, allows the one retry for browser tests only, names them in the result and
// counts them; three retries of a test in a week are a finding. Synthetic TAP in node's own shape; no browser here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as F from '../flaky.mjs';

const RUNNER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = '/tmp/test-pr';
const RELAY = 'the shared clock through the relay in two browser processes: the socket-only scene locks, a jump lands once on both, panic reaches both (box only)';
const tap = (...blocks) => ['TAP version 13', ...blocks, '1..9', '# tests 9', '# pass 7', '# fail 2'].join('\n');
const failBlock = (n, name, file, line, type = 'testCodeFailure', indent = '') => [
  `${indent}# Subtest: ${name}`, `${indent}not ok ${n} - ${name}`, `${indent}  ---`, `${indent}  duration_ms: 12.5`,
  `${indent}  location: '${ROOT}/${file}:${line}:1'`, `${indent}  failureType: '${type}'`, `${indent}  error: 'not within 20 s'`,
  `${indent}  code: 'ERR_ASSERTION'`, `${indent}  stack: |-`, `${indent}    at until (${ROOT}/${file}:70:5)`, `${indent}  ...`].join('\n');
const okBlock = (n, name, extra = '') => [`# Subtest: ${name}`, `ok ${n} - ${name}${extra}`, '  ---', '  duration_ms: 1', '  ...'].join('\n');

test('flaky: the failing tests from the TAP (leaves only, file relative to the clone), and which may be retried', () => {
  const t = tap(
    okBlock(1, 'a fine one'),
    failBlock(2, RELAY, 'qa/runner/test/relay-smoke.test.mjs', 57),
    okBlock(3, 'skipped here', ' # SKIP no runner settings here (not the box)'),
    // a parent that fails because its subtest did: only the subtest counts
    ['# Subtest: the clock parent', failBlock(1, 'child: a jump rebooks', 'qa/runner/test/clock.test.mjs', 12, 'testCodeFailure', '    '), '    1..1',
      'not ok 4 - the clock parent', '  ---', `  location: '${ROOT}/qa/runner/test/clock.test.mjs:10:1'`, "  failureType: 'subtestsFailed'", '  ...'].join('\n'));
  const f = F.failingTests(t, ROOT);
  assert.deepEqual(f, [{ file: 'qa/runner/test/relay-smoke.test.mjs', name: RELAY }, { file: 'qa/runner/test/clock.test.mjs', name: 'child: a jump rebooks' }]);
  // a unit test failed too: no retry for anyone (only browser tests get one)
  const mixed = F.retryPlan(f);
  assert.equal(mixed.retry, false); assert.match(mixed.why, /not a browser test: child: a jump rebooks/);
  // browser tests only: each file once more, alone
  const only = F.retryPlan(f.slice(0, 1));
  assert.deepEqual(only, { retry: true, files: ['qa/runner/test/relay-smoke.test.mjs'] });
  assert.equal(F.retryPlan([]).retry, false, 'no failing test found: no retry');
  assert.ok(F.isBrowserTest('qa/runner/test/clock-shared-smoke.test.mjs') && !F.isBrowserTest('qa/runner/test/clock.test.mjs'));
  assert.equal(F.flakyResult([RELAY.slice(0, 20)]), `PASS (1 flaky: ${RELAY.slice(0, 20)})`);
  assert.equal(F.flakyResult(['a', 'b']), 'PASS (2 flaky: a; b)');
});

test('flaky: the count per test over 7 days, a finding at 3; the CLI as test-pr.sh calls it', () => {
  const now = Date.parse('2026-11-29T12:00:00Z'), day = 24 * 3600e3, file = 'qa/runner/test/relay-smoke.test.mjs';
  const log = [F.logLine(new Date(now - 8 * day).toISOString(), 340, 'aaa', file, RELAY), F.logLine(new Date(now - 2 * day).toISOString(), 341, 'bbb', file, RELAY),
    F.logLine(new Date(now - day).toISOString(), 342, 'ccc', file, RELAY), 'not a line', ''].join('\n');
  assert.equal(F.weekCounts(log, now).get(`${file}\t${RELAY}`), 2, 'the one 8 days old is out of the week');
  assert.match(F.findingLine(file, RELAY, 3), /needed its retry 3 times in 7 days: a finding for the owner of the code it tests/);
  assert.equal(F.logLine('t', 1, 's', 'f', 'a\tb\nc'), 't\t1\ts\tf\ta b c', 'tabs and newlines in a name never break the log');
  // the CLI: failing, then record three times -> the third is a finding
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flaky-')), tapFile = path.join(dir, 'out.tap'), logFile = path.join(dir, 'c', 'flaky.tsv');
  try {
    fs.writeFileSync(tapFile, tap(failBlock(1, RELAY, 'qa/runner/test/relay-smoke.test.mjs', 57)));
    const fl = spawnSync(process.execPath, [path.join(RUNNER, 'flaky.mjs'), 'failing', tapFile, ROOT], { encoding: 'utf8' });
    assert.equal(fl.status, 0, fl.stderr);
    assert.equal(fl.stdout, `qa/runner/test/relay-smoke.test.mjs\t${RELAY}\n`);
    const rec = () => spawnSync(process.execPath, [path.join(RUNNER, 'flaky.mjs'), 'record', logFile, '351', 'abc'], { input: fl.stdout, encoding: 'utf8' });
    assert.match(rec().stdout, /retry count: ".*" 1 in 7 days/);
    assert.match(rec().stdout, /retry count: ".*" 2 in 7 days/);
    const third = rec();
    assert.equal(third.status, 0, third.stderr);
    assert.match(third.stdout, /^finding: ".*\(box only\)" \(qa\/runner\/test\/relay-smoke\.test\.mjs\) needed its retry 3 times in 7 days/);
    assert.equal(fs.readFileSync(logFile, 'utf8').trim().split('\n').length, 3, 'one log line per retried test');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
