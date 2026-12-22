// qa/runner/skips.mjs: the skipped tests of a test-pr.sh run, each with its reason, for the PR comment (#559 ending b)
import test from 'node:test';
import assert from 'node:assert/strict';
import { skippedTests, countedTap, skipLines, MAX, WIDTH } from '../skips.mjs';

test('skips: every "# SKIP" in the TAP, any depth, with the reason as the test wrote it; passes and failures are not skips', () => {
  const tap = [
    'TAP version 13',
    '# Subtest: the proof',
    '    ok 1 - kh # SKIP this machine did not repeat itself (after != after\'), not judged; stills 60/300: a | b',
    '    ok 2 - ink',
    '    not ok 3 - vortex',
    '    ok 4 - plume \\# 2 # SKIP',
    'ok 1 - the proof',
    'ok 2 - a test with \\\\ in it # SKIP no GPU here \\# none',
    '# skipped 3',
  ].join('\n');
  assert.deepEqual(skippedTests(tap), [
    { name: 'kh', reason: 'this machine did not repeat itself (after != after\'), not judged; stills 60/300: a | b' },
    { name: 'plume # 2', reason: '' },
    { name: 'a test with \\ in it', reason: 'no GPU here # none' },
  ]);
  assert.deepEqual(skippedTests('ok 1 - fine\n# skipped 0\n'), []);
});

test('skips: one line each, "<case>: <reason>", cut at a fixed width with "...", the first 30 then "and N more"', () => {
  assert.deepEqual(skipLines([{ name: 'kh', reason: 'not judged' }, { name: 'x', reason: '' }]), ['kh: not judged', 'x: (no reason given)']);
  const long = skipLines([{ name: 'kh', reason: 'r'.repeat(1000) }])[0];
  assert.equal(long.length, WIDTH); assert.ok(long.startsWith('kh: rrr')); assert.ok(long.endsWith('...'));
  const many = skipLines(Array.from({ length: MAX + 5 }, (_, i) => ({ name: `c${i}`, reason: 'why' })));
  assert.equal(many.length, MAX + 1); assert.equal(many[MAX - 1], `c${MAX - 1}: why`); assert.equal(many[MAX], 'and 5 more');
  assert.deepEqual(skipLines([]), []);
  assert.equal(skipLines([{ name: 'a', reason: 'x ``` y' }])[0], "a: x ''' y", 'the comment\'s code block stays closed');
});

test('skips: a file whose retry decided the PASS counts with its retry\'s skips, the others with the first run\'s', () => {
  const tap = ['ok 1 - unit # SKIP u', '# tests 1', 'ok 1 - a1 # SKIP first a', 'not ok 2 - a2', 'ok 1 - b1 # SKIP first b', ''].join('\n');
  const spans = [{ file: 'a-smoke.test.mjs', start: 3 }, { file: 'b-smoke.test.mjs', start: 5 }];
  const names = t => skippedTests(t).map(s => `${s.name}:${s.reason}`);
  assert.deepEqual(names(countedTap(tap, spans)), ['unit:u', 'a1:first a', 'b1:first b'], 'no retry: the first run, whole');
  const retried = new Map([['a-smoke.test.mjs', 'ok 1 - a1 # SKIP retry a\nok 2 - a2\n']]);
  assert.deepEqual(names(countedTap(tap, spans, retried)), ['unit:u', 'a1:retry a', 'b1:first b']);
  assert.deepEqual(names(countedTap(tap, [], retried)), ['unit:u', 'a1:first a', 'b1:first b'], 'no spans: nothing swapped');
});

test('skips: node\'s escaped newline and tab fold to a space; an "ok ... # SKIP" quoted in a YAML block is not a test', () => {
  const tap = [
    'ok 1 - a\\\\nb # SKIP line one\\\\nline two\\\\ttab',   // node --test's TAP for t.skip('line one\nline two\ttab') in test 'a\nb'
    '  ---', '  duration_ms: 0.5', '  ...',
    'not ok 2 - fails', '  ---', '  error: |-', '    quoted:', '        ok 9 - fake # SKIP not real', '  ...',
    'ok 3 - after # SKIP still read',
  ].join('\n');
  assert.deepEqual(skippedTests(tap), [{ name: 'a b', reason: 'line one line two tab' }, { name: 'after', reason: 'still read' }]);
});
