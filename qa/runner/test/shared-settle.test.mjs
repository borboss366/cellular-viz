// qa/runner/shared-settle.mjs (#677): the settled reading of the shared clock's last error, which
// clock-shared-smoke.test.mjs (box only) and tools/shared-clock-loop.mjs wait for. Here in node, on made-up readings:
// the poll runs on globalThis as it runs in the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SETTLE, settlePoll, under } from '../shared-settle.mjs';

// each reading [msgs, lastErrMs] polled once; the poll's answers (keep: the state of an earlier call stays)
function polls(readings, o = { limitMs: SETTLE.limitMs, need: SETTLE.need }, keep = false) {
  if (!keep) delete globalThis.__settle;
  try {
    return readings.map(([msgs, lastErrMs]) => { globalThis.__qa = { sharedClock: { msgs, lastErrMs } }; return settlePoll(o); });
  } finally { delete globalThis.__qa; delete globalThis.__settle; }
}
const seq = (from, errs) => errs.map((e, i) => [from + i, e]);

test('shared-settle: five messages in a row under 10 ms settle, with the fifth reading', () => {
  assert.deepEqual(SETTLE, { limitMs: 10, need: 5, waitMs: 5000, pollMs: 10 });
  const r = polls(seq(100, [0.1, -0.2, 3, 9.9, -5.8]));
  assert.deepEqual(r.slice(0, 4), [false, false, false, false]);
  assert.deepEqual(r[4], { lastErrMs: -5.8, msgs: 104 });
  // a slew's tail (#677's shape): settles on the fifth message under the limit, not before
  const tail = polls(seq(1, [26, 23, 21, 19, 14, 11, 7, 5, 2, 0, 0.1]));
  assert.equal(tail.findIndex(Boolean), 10, 'messages 7, 5, 2, 0, 0.1');
  // the same message polled again is not counted twice
  assert.deepEqual(polls([[1, 0], [1, 0], [1, 0], [1, 0], [1, 0], [2, 0], [3, 0], [4, 0]]).map(Boolean), [false, false, false, false, false, false, false, false]);
});

test('shared-settle: a clock that does not follow never settles', () => {
  assert.ok(polls(seq(1, Array(50).fill(11))).every(x => x === false), 'always over');
  assert.ok(polls(seq(1, Array.from({ length: 50 }, (_, i) => (i % 4 === 3 ? 12 : 1)))).every(x => x === false), 'over every fourth message');
  assert.ok(polls(seq(1, Array(50).fill(-10))).every(x => x === false), 'the limit itself is over (|err| < 10)');
});

test('shared-settle: a message the polls missed starts the run again', () => {
  // 4 under, then msgs jumps from 4 to 6 (5 was missed, maybe over): this one counts as the first of a new run
  const r = polls([[1, 0], [2, 0], [3, 0], [4, 0], [6, 0], [7, 0], [8, 0], [9, 0], [10, 0]]);
  assert.equal(r.findIndex(Boolean), 8, 'settles on msgs 10: 6, 7, 8, 9, 10');
  assert.deepEqual(r[8], { lastErrMs: 0, msgs: 10 });
  // the first poll has nothing before it: no skip
  assert.equal(polls(seq(500, [0, 0, 0, 0, 0])).findIndex(Boolean), 4);
});

test('shared-settle: a missing reading (null, NaN, undefined) never counts, and under() fails it', () => {
  for (const bad of [null, NaN, undefined, Infinity, '1']) {
    const r = polls(seq(1, [0, 0, 0, 0, bad, 0, 0, 0, 0, 0]));
    assert.equal(r.findIndex(Boolean), 9, `${bad}: the run starts again after it`);
    assert.equal(under(bad), false, `under(${bad})`);
  }
  assert.ok(polls([[null, 0], [NaN, 0], [undefined, 0]]).every(x => x === false), 'no message count: nothing');
  delete globalThis.__qa;
  assert.equal(settlePoll({ limitMs: 10, need: 5 }), false, 'no __qa at all');
  delete globalThis.__settle;
  assert.equal(under(9.99), true); assert.equal(under(-9.99), true); assert.equal(under(10), false); assert.equal(under(0), true);
});

test('shared-settle: a count that goes back starts the run again (#690 round 2)', () => {
  // 4 under, then the count goes back (a reloaded page): a new run, as a skip is
  const back = polls([[50, 0], [51, 0], [52, 0], [53, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0]]);
  assert.equal(back.findIndex(Boolean), 8, 'settles on msgs 5: 1, 2, 3, 4, 5');
});

test('shared-settle: a second reading on the same page needs its own five in a row (#690 round 2)', () => {
  // settled once; the next call on the same page starts from nothing, not from the five before
  delete globalThis.__settle;
  globalThis.__qa = { sharedClock: { msgs: 0, lastErrMs: 0 } };
  for (let m = 1; m <= 5; m++) { globalThis.__qa.sharedClock = { msgs: m, lastErrMs: 0 }; if (m < 5) settlePoll({ limitMs: 10, need: 5 }); }
  assert.deepEqual(settlePoll({ limitMs: 10, need: 5 }), { lastErrMs: 0, msgs: 5 });
  assert.equal(globalThis.__settle, undefined, 'its state is cleared once it settles');
  delete globalThis.__qa;
  const again = polls(seq(6, [0, 0, 0, 0, 0]), undefined, true);
  assert.deepEqual(again.map(Boolean), [false, false, false, false, true], 'the second reading: five more in a row');
});
