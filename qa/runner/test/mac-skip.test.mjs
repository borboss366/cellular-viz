// #205: the box-only browser tests skip on the Mac with the reason, so a Mac run is green or really red. Until 25 Dec
// eight of them failed on every Mac run that had runner settings and Playwright (a worker's RUNNER_ENV): they reached
// "fontconfig missing in the runner container", a check that only means something in the box's Linux container.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { notTheBox } from './fixtures/box-only.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const BOX_ONLY = ['clock-shared-smoke', 'conduct-guest', 'conduct-smoke', 'nobeat-smoke', 'relay-smoke', 'scene-capture-smoke', 'sets-page-smoke', 'slot-smoke'];

test('notTheBox: Linux runs them; any other platform skips with the reason', () => {
  assert.equal(notTheBox('linux'), null);
  assert.match(notTheBox('darwin'), /^box only: needs the box's Linux chrome-headless-shell and fontconfig \(#205\); this is darwin$/);
});

test('every test with the container fontconfig check skips off Linux first, before it reads the runner settings', () => {
  const withCheck = fs.readdirSync(HERE).filter(f => f.endsWith('.test.mjs') && f !== 'mac-skip.test.mjs' && fs.readFileSync(path.join(HERE, f), 'utf8').includes('fontconfig missing in the runner container')).map(f => f.replace(/\.test\.mjs$/, '')).sort();
  assert.deepEqual(withCheck, [...BOX_ONLY].sort(), 'the eight of #205');
  for (const f of BOX_ONLY) {
    const s = fs.readFileSync(path.join(HERE, `${f}.test.mjs`), 'utf8');
    assert.match(s, /^import \{ notTheBox \} from '\.\/fixtures\/box-only\.mjs';$/m, f);
    const skip = s.indexOf('{ const why = notTheBox(); if (why) { t.skip(why); return; } }');
    assert.ok(skip > 0 && skip < s.indexOf("t.skip('no runner settings here (not the box)')") && skip < s.indexOf('fontconfig missing in the runner container'), f);
  }
});
