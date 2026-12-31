// tools/box-wait.mjs: the box's result comments, the commit match, the stops and the loop (the user, 29 Dec).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fromBox, resultOf, sameSha, wanted, judge, parseArgs, run } from '../../../tools/box-wait.mjs';

const OWNER = 'owner1';
const SHA = 'f78ecf5a47823b75ad0d6a72eeec0e98deaed9d4';
const box = first => ({ login: OWNER, body: `${first}\n\n- tests: 2171\n\nqa/test-pr.sh on the box.\n<!-- pi -->\n` });
const qa = (first, id) => ({ login: OWNER, body: `${first}\n\nmore\n<!-- qa-ready ${id} -->\n<!-- pi -->\n` });
const TP_PASS = box(`**test-pr: PASS** on \`${SHA}\``);
const TP_FLAKY = box(`**test-pr: PASS (1 flaky: ?clock=shared in Chromium (box only))** on \`${SHA}\``);
const TP_FAIL = box(`**test-pr: FAIL** on \`${SHA}\``);
const TP_BUSY = box(`**test-pr: GPU busy, will retry** on \`${SHA}\``);
const QA_PASS = qa('**qa-ready: PASS** viz-691-7 on `f78ecf5`: 62/62 gates, 2 report-only rows would fail', 'viz-691-7');
const QA_FAIL = qa('**qa-ready: FAIL** viz-691-4 on `f78ecf5`: 59/62 gates, 1 report-only row would fail', 'viz-691-4');
const OPEN = { state: 'OPEN', headRefOid: SHA };
const j = (comments, want = ['test-pr', 'qa-ready'], pr = OPEN) => judge({ pr, comments, sha: SHA, want, n: '691', owner: OWNER });

test('fromBox: the owner account and the last line <!-- pi --> only', () => {
  assert.ok(fromBox(TP_PASS, OWNER));
  assert.ok(!fromBox({ ...TP_PASS, login: 'someone' }, OWNER));
  assert.ok(!fromBox({ login: OWNER, body: `**test-pr: PASS** on \`${SHA}\`` }, OWNER), 'no <!-- pi -->: a session\'s comment');
});

test('resultOf reads exactly the box\'s lines', () => {
  assert.deepEqual(resultOf(TP_PASS, 691, OWNER), { kind: 'test-pr', ok: true, sha: SHA, line: `**test-pr: PASS** on \`${SHA}\`` });
  assert.equal(resultOf(TP_FLAKY, 691, OWNER).ok, true);
  assert.equal(resultOf(TP_FAIL, 691, OWNER).ok, false);
  assert.equal(resultOf(TP_BUSY, 691, OWNER), null, 'a retry notice is not a result');
  assert.equal(resultOf(box(`**test-pr: PASS? no, FAIL** on \`${SHA}\``), 691, OWNER), null, 'only PASS, PASS (n flaky: ...) or FAIL');
  assert.equal(resultOf(box(`**test-pr: PASS** on \`${SHA}\` trailing`), 691, OWNER), null, 'anchored at the end');
  assert.equal(resultOf(box('**test-pr: PASS** on `f78ecf5`'), 691, OWNER), null, 'test-pr writes the full commit');
  assert.deepEqual([resultOf(QA_PASS, 691, OWNER).kind, resultOf(QA_PASS, 691, OWNER).ok, resultOf(QA_PASS, 691, OWNER).sha], ['qa-ready', true, 'f78ecf5']);
  assert.equal(resultOf(QA_FAIL, '691', OWNER).ok, false);
  assert.equal(resultOf(QA_PASS, 700, OWNER), null, 'another PR\'s build');
  assert.equal(resultOf(qa('**qa-ready: PASS** viz-691-7 on `f78ecf5`: 62/62 gates', 'viz-691-6'), 691, OWNER), null, 'the marker must match');
  assert.equal(resultOf({ login: OWNER, body: 'Ready to merge on f78ecf5a: test-pr PASS\n<!-- pi -->' }, 691, OWNER), null);
});

test('sameSha matches a short and a full id, and nothing shorter than 7', () => {
  assert.ok(sameSha('f78ecf5', SHA) && sameSha(SHA, 'f78ecf5a'));
  assert.ok(!sameSha('87dcb02', SHA));
  assert.ok(!sameSha('f78ec', SHA));
});

test('wanted: the box labels, or --want; test-pr first', () => {
  assert.deepEqual(wanted(['hold', 'qa-ready', 'runner-test'], null), ['test-pr', 'qa-ready']);
  assert.deepEqual(wanted(['runner-test'], null), ['test-pr']);
  assert.deepEqual(wanted(['hold'], null), []);
  assert.deepEqual(wanted(['runner-test'], 'qa-ready'), ['qa-ready']);
});

test('judge waits until every asked result is on the commit, then passes', () => {
  assert.equal(j([TP_PASS]).done, false, 'qa-ready still missing');
  assert.equal(j([TP_BUSY, QA_PASS]).done, false, 'a retry notice does not count');
  const r = j([TP_FLAKY, QA_PASS]);
  assert.deepEqual([r.done, r.code], [true, 0]);
  assert.match(r.line, /^box-wait #691 f78ecf5a: PASS · test-pr: PASS \(1 flaky.*\) · qa-ready: PASS viz-691-7: 62\/62 gates/);
});

test('judge: one failure fails; another commit does not count; the last result wins', () => {
  assert.equal(j([TP_PASS, QA_FAIL]).code, 1);
  const other = qa('**qa-ready: PASS** viz-691-5 on `39284bd`: 62/62 gates', 'viz-691-5');
  assert.equal(j([TP_PASS, other]).done, false);
  assert.equal(j([TP_FAIL, TP_PASS], ['test-pr']).code, 0, 'a re-run after a failure');
});

test('judge stops when the PR closes, the head moves, or nothing is asked', () => {
  const moved = j([TP_PASS], ['test-pr'], { state: 'OPEN', headRefOid: '87dcb021aaaa' });
  assert.deepEqual([moved.code, /the head moved to 87dcb021/.test(moved.line)], [2, true]);
  assert.deepEqual([j([], ['test-pr'], { state: 'MERGED', headRefOid: SHA }).code], [4]);
  assert.equal(j([], [], { state: 'MERGED', headRefOid: SHA }).code, 4, 'merged comes before nothing to wait for');
  assert.equal(j([], [], { state: 'OPEN', headRefOid: 'aaaaaaa1' }).code, 2, 'a moved head comes before it too');
  assert.equal(j([], []).code, 5);
});

test('parseArgs: the PR and commit, the options, and bad input', () => {
  const o = parseArgs(['702', 'a8feba24', '--limit-min', '90', '--notify', 't10']);
  assert.deepEqual([o.n, o.sha, o.limitMin, o.everyS, o.notify, o.want], ['702', 'a8feba24', 90, 60, 't10', null]);
  for (const [args, re] of [[['702'], /usage/], [['702', 'zz'], /usage/], [['702', 'a8feba24', 'extra'], /usage/],
    [['702', 'a8feba24', '-notify', 't10'], /unknown option/], [['702', 'a8feba24', '--limit-min', '0'], /limit-min/], [['702', 'a8feba24', '--limit-min', '0.5'], /limit-min/],
    [['702', 'a8feba24', '--notify', ''], /needs a value/], [['702', 'a8feba24', '--notify', '--want'], /needs a value/], [['702', 'a8feba24', '--notify'], /needs a value/],
    [['702', 'a8feba24', '--limit-min', 'Infinity'], /limit-min/], [['702', 'a8feba24', '--every-s', 'Infinity'], /every-s/],
    [['702', 'a8feba24', '--want', ','], /--want takes/], [['702', 'a8feba24', '--want', 'flash'], /--want takes/]]) {
    assert.throws(() => parseArgs(args), re, args.join(' '));
  }
});

// the loop with a fake GitHub, clock and hc
function fakeIo(looks, { sendFails = false } = {}) {
  let t = 0, i = 0;
  const io = { logs: [], errs: [], sent: [], sleeps: 0,
    look() { const x = looks[Math.min(i++, looks.length - 1)]; if (x instanceof Error) throw x; return x; },
    send(to, line) { if (sendFails) throw Object.assign(new Error('Command failed: hc send'), { stderr: 'no such terminal t99' }); io.sent.push([to, line]); },
    sleep: async ms => { io.sleeps++; t += ms; }, now: () => t,
    log: s => io.logs.push(s), err: s => io.errs.push(s) };
  return io;
}
const L = (comments, labels = ['runner-test', 'qa-ready'], pr = OPEN) => ({ owner: OWNER, pr, labels, comments });

test('run: looks again each minute until both are in, then passes and notifies', async () => {
  const io = fakeIo([L([]), L([TP_PASS]), L([TP_PASS, QA_PASS], [])]);
  assert.equal(await run(['691', SHA, '--notify', 't10'], io), 0);
  assert.equal(io.sleeps, 2);
  assert.match(io.logs[0], /waiting for test-pr and qa-ready, every 60 s/);
  assert.deepEqual(io.sent.map(s => s[0]), ['t10']);
  assert.match(io.sent[0][1], /^box-wait #691 f78ecf5a: PASS/);
});

test('run: the time limit, the head moving, GitHub errors, and a failed hc send', async () => {
  const limit = fakeIo([L([TP_PASS])]);
  assert.equal(await run(['691', SHA, '--limit-min', '3'], limit), 3);
  assert.match(limit.logs.at(-1), /stopped after 3 min; still missing: qa-ready/);
  assert.equal(limit.sleeps, 3);
  assert.equal(await run(['691', SHA], fakeIo([L([]), L([], undefined, { state: 'OPEN', headRefOid: 'bbbbbbb2' })])), 2);
  assert.equal(await run(['691', SHA], fakeIo([new Error('gh: HTTP 502')])), 5, 'the first look fails');
  const flaky = fakeIo([L([]), new Error('a'), new Error('b'), L([TP_PASS, QA_PASS])]);
  assert.equal(await run(['691', SHA], flaky), 0, 'two errors in a row are tried again');
  assert.equal(flaky.errs.length, 2);
  const dead = fakeIo([L([]), ...Array(5).fill(Object.assign(new Error('Command failed: gh'), { stderr: 'HTTP 401: Bad credentials' }))]);
  assert.equal(await run(['691', SHA], dead), 5);
  assert.match(dead.logs.at(-1), /GitHub failed 5 times running: HTTP 401: Bad credentials/, 'gh\'s own words');
  const send = fakeIo([L([TP_PASS, QA_PASS])], { sendFails: true });
  assert.equal(await run(['691', SHA, '--notify', 't99'], send), 0, 'the result stands when hc send fails');
  assert.match(send.errs[0], /hc send to t99 failed: no such terminal t99/);
  assert.equal(await run(['691', SHA], fakeIo([L([], ['hold'])])), 5, 'no box label, no --want');
});

// --new (31 Dec): a rerun on the same head; results already on the commit when it starts are left out, by comment id
const withId = (c, id) => ({ ...c, id });

test('judge leaves out the comment ids it is told to skip', () => {
  const old = withId(TP_FAIL, 'c1'), rerun = withId(TP_PASS, 'c2');
  assert.equal(j([old], ['test-pr']).code, 1, 'without skip the old failure counts');
  assert.equal(judge({ pr: OPEN, comments: [old], sha: SHA, want: ['test-pr'], n: '691', owner: OWNER, skip: new Set(['c1']) }).done, false);
  const r = judge({ pr: OPEN, comments: [old, rerun], sha: SHA, want: ['test-pr'], n: '691', owner: OWNER, skip: new Set(['c1']) });
  assert.equal(r.code, 0);
});

test('run --new: waits past the results already there, for the rerun', async () => {
  const before = [withId(TP_FAIL, 'c1'), withId(QA_PASS, 'c2'), withId(box('a person\'s note'), 'c3')];
  const io = fakeIo([L(before, ['runner-test']), L(before, ['runner-test']), L([...before, withId(TP_PASS, 'c4')], ['runner-test'])]);
  assert.equal(await run(['691', SHA, '--new', '--notify', 't10'], io), 0);
  assert.equal(io.sleeps, 2, 'the old FAIL did not end it');
  assert.match(io.logs[0], /waiting for a new test-pr, every 60 s, up to 180 min \(1 earlier result left out\)/, 'the qa-ready result is not asked for, so not counted');
  assert.match(io.sent[0][1], /^box-wait #691 f78ecf5a: PASS · test-pr: PASS$/);
  const plain = fakeIo([L(before, ['runner-test'])]);
  assert.equal(await run(['691', SHA], plain), 1, 'without --new the old FAIL answers at once');
  const other = fakeIo([L([withId(box('**test-pr: FAIL** on `' + 'a'.repeat(40) + '`'), 'x1')], ['runner-test']), L([withId(box('**test-pr: FAIL** on `' + 'a'.repeat(40) + '`'), 'x1'), withId(TP_PASS, 'x2')], ['runner-test'])]);
  assert.equal(await run(['691', SHA, '--new'], other), 0, 'another commit\'s result is not counted as earlier');
  assert.doesNotMatch(other.logs[0], /left out/);
  const noIds = fakeIo([L([TP_FAIL], ['runner-test'])]);
  assert.equal(await run(['691', SHA, '--new'], noIds), 5, 'no ids: it cannot tell old from new, so it says so');
  assert.match(noIds.logs.at(-1), /--new needs the comments' ids/);
});

test('parseArgs: --new takes no value', () => {
  assert.equal(parseArgs(['691', SHA, '--new']).fresh, true);
  assert.equal(parseArgs(['691', SHA]).fresh, false);
});

// round 1 of the review (31 Dec)
test('run --new with qa-ready still labelled: waits for the rerun\'s test-pr only, not a qa-ready that cannot come', async () => {
  const before = [withId(QA_PASS, 'q1'), withId(TP_FAIL, 't1')];
  const io = fakeIo([L(before), L(before), L([...before, withId(TP_PASS, 't2')])]);
  assert.equal(await run(['691', SHA, '--new'], io), 0);
  assert.match(io.logs[0], /waiting for a new test-pr, .*qa-ready already has a result on this commit/);
  assert.match(io.logs[0], /\(1 earlier result left out\); qa-ready already/, 'the count is the test-pr results only');
  const onlyQa = fakeIo([L([withId(QA_PASS, 'q1')])]);
  await run(['691', SHA, '--new', '--limit-min', '1'], onlyQa);
  assert.match(onlyQa.logs[0], /up to 1 min; qa-ready already has a result/, 'no test-pr result yet: nothing counted as left out');
  assert.match(io.logs.at(-1), /PASS · test-pr: PASS$/);
  const first = fakeIo([L([withId(TP_FAIL, 't1')]), L([withId(TP_FAIL, 't1'), withId(TP_PASS, 't2'), withId(QA_PASS, 'q1')])]);
  assert.equal(await run(['691', SHA, '--new'], first), 0, 'a qa-ready with no result yet is still waited for');
  assert.match(first.logs[0], /waiting for a new test-pr and qa-ready/);
  const none = fakeIo([L([withId(QA_PASS, 'q1')], ['qa-ready'])]);
  assert.equal(await run(['691', SHA, '--new'], none), 5);
  assert.match(none.logs.at(-1), /--new has nothing to wait for; qa-ready already has a result/);
});

test('run --new: an empty or missing id stops it (5), at the start or later', async () => {
  for (const id of ['', undefined, 7]) {
    const io = fakeIo([L([withId(TP_FAIL, id)], ['runner-test'])]);
    assert.equal(await run(['691', SHA, '--new'], io), 5, `id ${JSON.stringify(id)}`);
    assert.match(io.logs.at(-1), /--new needs the comments' ids/, `id ${JSON.stringify(id)}: for that reason`);
  }
  const later = fakeIo([L([withId(TP_FAIL, 't1')], ['runner-test']), L([{ ...TP_FAIL }], ['runner-test'])]);
  assert.equal(await run(['691', SHA, '--new'], later), 5, 'the old result comes back without its id: not counted as new');
  assert.match(later.logs.at(-1), /--new needs the comments' ids/);
});

test('run --new: merged or head moved come before the id check, as without --new', async () => {
  assert.equal(await run(['691', SHA, '--new'], fakeIo([L([TP_FAIL], ['runner-test'], { state: 'MERGED', headRefOid: SHA })])), 4);
  assert.equal(await run(['691', SHA, '--new'], fakeIo([L([TP_FAIL], ['runner-test'], { state: 'OPEN', headRefOid: 'bbbbbbb2' })])), 2);
});

test('run --new: an old PASS does not hide the rerun\'s FAIL; an unwanted kind is not counted; --new takes no value', async () => {
  const io = fakeIo([L([withId(TP_PASS, 't1')], ['runner-test']), L([withId(TP_PASS, 't1'), withId(TP_FAIL, 't2')], ['runner-test'])]);
  assert.equal(await run(['691', SHA, '--new'], io), 1);
  const want = fakeIo([L([{ ...QA_PASS }], []), L([{ ...QA_PASS }, withId(TP_PASS, 't1')], [])]);
  assert.equal(await run(['691', SHA, '--want', 'test-pr', '--new'], want), 0, 'an id-less qa-ready is not asked for, so it does not matter');
  assert.doesNotMatch(want.logs[0], /left out/);
  assert.throws(() => parseArgs(['691', SHA, '--new', '1']), /usage/);
});
