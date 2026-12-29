// tools/box-wait.mjs: the box's result lines, the commit match, the stops (the user, 29 Dec).
import test from 'node:test';
import assert from 'node:assert/strict';
import { resultOf, sameSha, wanted, judge, parseArgs } from '../../../tools/box-wait.mjs';

const SHA = 'f78ecf5a47823b75ad0d6a72eeec0e98deaed9d4';
const TP_PASS = `**test-pr: PASS** on \`${SHA}\`\n\n- tests: tests 2171, pass 2162, fail 0`;
const TP_FLAKY = `**test-pr: PASS (1 flaky: ?clock=shared in Chromium (box only))** on \`${SHA}\``;
const TP_FAIL = `**test-pr: FAIL** on \`${SHA}\``;
const TP_BUSY = `**test-pr: GPU busy, will retry** on \`${SHA}\``;
const QA_PASS = '**qa-ready: PASS** viz-691-7 on `f78ecf5`: 62/62 gates, 2 report-only rows would fail\n\nmore';
const QA_FAIL = '**qa-ready: FAIL** viz-691-4 on `f78ecf5`: 59/62 gates, 1 report-only row would fail';
const OPEN = { state: 'OPEN', headRefOid: SHA };
const c = (...bodies) => bodies.map(body => ({ body }));

test('resultOf reads the box\'s two result lines and nothing else', () => {
  assert.deepEqual(resultOf(TP_PASS), { kind: 'test-pr', ok: true, sha: SHA, line: `**test-pr: PASS** on \`${SHA}\`` });
  assert.equal(resultOf(TP_FLAKY).ok, true);
  assert.equal(resultOf(TP_FAIL).ok, false);
  assert.equal(resultOf(TP_BUSY), null, 'a retry notice is not a result');
  assert.deepEqual([resultOf(QA_PASS).kind, resultOf(QA_PASS).ok, resultOf(QA_PASS).sha], ['qa-ready', true, 'f78ecf5']);
  assert.equal(resultOf(QA_FAIL).ok, false);
  assert.equal(resultOf('Ready to merge on f78ecf5a: test-pr PASS, qa-ready PASS'), null, 'a person\'s comment is not a result');
  assert.equal(resultOf(`quoted: **test-pr: PASS** on \`${SHA}\``), null, 'only a first line that starts with the result');
});

test('sameSha matches a short and a full id, and nothing shorter than 7', () => {
  assert.ok(sameSha('f78ecf5', SHA) && sameSha(SHA, 'f78ecf5a'));
  assert.ok(!sameSha('87dcb02', SHA));
  assert.ok(!sameSha('f78ec', SHA));
});

test('wanted: the box labels, or --want', () => {
  assert.deepEqual(wanted(['hold', 'qa-ready', 'runner-test'], null), ['test-pr', 'qa-ready']);
  assert.deepEqual(wanted(['runner-test'], null), ['test-pr']);
  assert.deepEqual(wanted(['hold'], null), []);
  assert.deepEqual(wanted(['runner-test'], 'qa-ready'), ['qa-ready']);
});

test('judge waits until every asked result is on the commit, then passes', () => {
  const want = ['test-pr', 'qa-ready'];
  assert.equal(judge({ pr: OPEN, comments: c(TP_PASS), sha: SHA, want, n: 691 }).done, false, 'qa-ready still missing');
  assert.equal(judge({ pr: OPEN, comments: c(TP_BUSY, QA_PASS), sha: SHA, want, n: 691 }).done, false, 'a retry notice does not count');
  const j = judge({ pr: OPEN, comments: c(TP_FLAKY, QA_PASS), sha: SHA, want, n: 691 });
  assert.deepEqual([j.done, j.code], [true, 0]);
  assert.match(j.line, /^box-wait #691 f78ecf5a: PASS · test-pr: PASS \(1 flaky.*\) · qa-ready: PASS viz-691-7: 62\/62 gates/);
});

test('judge: one failure fails; a result on another commit does not count; the last result wins', () => {
  const want = ['test-pr', 'qa-ready'];
  assert.equal(judge({ pr: OPEN, comments: c(TP_PASS, QA_FAIL), sha: SHA, want, n: 691 }).code, 1);
  const other = '**qa-ready: PASS** viz-691-5 on `39284bd`: 62/62 gates';
  assert.equal(judge({ pr: OPEN, comments: c(TP_PASS, other), sha: SHA, want, n: 691 }).done, false);
  assert.equal(judge({ pr: OPEN, comments: c(TP_FAIL, TP_PASS), sha: SHA, want: ['test-pr'], n: 691 }).code, 0, 'a re-run after a failure');
});

test('judge stops when the head moves or the PR is no longer open', () => {
  const moved = judge({ pr: { state: 'OPEN', headRefOid: '87dcb021aaaa' }, comments: c(TP_PASS), sha: SHA, want: ['test-pr'], n: 691 });
  assert.deepEqual([moved.done, moved.code], [true, 2]);
  assert.match(moved.line, /the head moved to 87dcb021/);
  const merged = judge({ pr: { state: 'MERGED', headRefOid: SHA }, comments: c(), sha: SHA, want: ['test-pr'], n: 691 });
  assert.deepEqual([merged.code, /the PR is merged/.test(merged.line)], [4, true]);
});

test('parseArgs: the PR and commit, the options, and bad input', () => {
  const o = parseArgs(['702', 'a8feba24', '--limit-min', '90', '--notify', 't10']);
  assert.deepEqual([o.n, o.sha, o.limitMin, o.everyS, o.notify, o.want], ['702', 'a8feba24', 90, 60, 't10', null]);
  assert.throws(() => parseArgs(['702']), /usage/);
  assert.throws(() => parseArgs(['702', 'zz']), /usage/);
  assert.throws(() => parseArgs(['702', 'a8feba24', '--limit-min', '0']), /positive/);
  assert.throws(() => parseArgs(['702', 'a8feba24', '--want', 'flash']), /--want takes/);
  assert.throws(() => parseArgs(['702', 'a8feba24', '--bogus']), /unknown option/);
});
