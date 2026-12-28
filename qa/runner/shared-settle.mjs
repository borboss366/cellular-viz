// The shared clock's settled reading (#677), for qa/runner/test/clock-shared-smoke.test.mjs and
// tools/shared-clock-loop.mjs. A scene's __qa.sharedClock.lastErrMs is the newest message's phase error before the
// flywheel slews it out (SHARED_SLEW, 5 % of real time, experiments/clock.js), so one reading can land inside a slew.
// The settled reading is the one after SETTLE.need messages in a row under SETTLE.limitMs; at most SETTLE.waitMs (a slew
// is at most 1/4 beat, 2.4 s at 128; over that the clock jumps).
export const SETTLE = { limitMs: 10, need: 5, waitMs: 5000, pollMs: 10 };

// One poll, run in the page by Playwright's waitForFunction (so it is self-contained: no names from this module) and in
// node by the unit test (on globalThis). Its state lives in globalThis.__settle, cleared once it settles, so a second
// reading on the same page needs its own run. Any change of the message count but +1 (a message the polls missed, or a
// count that went back) starts the run again: "in a row" means every message. A reading that is not a finite number
// never counts. Returns false, or { lastErrMs, msgs } once settled.
export function settlePoll({ limitMs, need }) {
  const g = globalThis, s = g.__qa && g.__qa.sharedClock, w = g.__settle || (g.__settle = { msgs: null, run: 0 });
  if (!s || !Number.isFinite(s.msgs) || s.msgs === w.msgs) return false;
  const skipped = w.msgs !== null && s.msgs !== w.msgs + 1;
  w.msgs = s.msgs;
  const ok = Number.isFinite(s.lastErrMs) && Math.abs(s.lastErrMs) < limitMs;
  w.run = !ok ? 0 : skipped ? 1 : w.run + 1;
  if (w.run < need) return false;
  delete g.__settle;
  return { lastErrMs: s.lastErrMs, msgs: s.msgs };
}

/** in a Playwright page: the settled reading, or null when it did not settle in SETTLE.waitMs */
export function settledReading(page, o = SETTLE) {
  return page.waitForFunction(settlePoll, { limitMs: o.limitMs, need: o.need }, { timeout: o.waitMs, polling: o.pollMs })
    .then(h => h.jsonValue(), () => null);
}

/** a reading that passes: a finite number under the limit (null, NaN or a missing reading fails) */
export const under = (ms, limitMs = SETTLE.limitMs) => Number.isFinite(ms) && Math.abs(ms) < limitMs;
