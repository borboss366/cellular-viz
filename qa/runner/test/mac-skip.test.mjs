// #205: the box-only browser tests skip on the Mac with the reason, so a Mac run is green or really red. Until 25 Dec
// eight of them failed on every Mac run that had runner settings and Playwright (a worker's RUNNER_ENV): they reached
// "fontconfig missing in the runner container", a check that only means something in the box's Linux container. Four
// more (dive16, eq27, tiger47, ideas-tracker-click) have no fontconfig check but drive the same Linux shell: they skip
// the same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { notTheBox } from './fixtures/box-only.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// the eight of #205, with the container fontconfig check
export const FONTCONFIG = ['clock-shared-smoke', 'conduct-guest', 'conduct-smoke', 'nobeat-smoke', 'relay-smoke', 'scene-capture-smoke', 'sets-page-smoke', 'slot-smoke'];
// every box-only browser test: Playwright from the runner settings' QA_HOME, skipped with "not the box" without them
export const BOX_ONLY = [...FONTCONFIG, 'dive16-smoke', 'eq27-smoke', 'ideas-tracker-click', 'tiger47-click'].sort();

test('notTheBox: Linux runs them; any other platform skips with the reason', () => {
  assert.equal(notTheBox('linux'), null);
  assert.match(notTheBox('darwin'), /^box only: needs the box's Linux chrome-headless-shell and fontconfig \(#205\); this is darwin$/);
});

const SKIP = '{ const why = notTheBox(); if (why) { t.skip(why); return; } }';
const src = f => fs.readFileSync(path.join(HERE, `${f}.test.mjs`), 'utf8');
const having = text => fs.readdirSync(HERE).filter(f => f.endsWith('.test.mjs') && f !== 'mac-skip.test.mjs' && fs.readFileSync(path.join(HERE, f), 'utf8').includes(text)).map(f => f.replace(/\.test\.mjs$/, '')).sort();

test('the box-only lists: the fontconfig check is in exactly the eight; every test that skips on "no runner settings here (not the box)" is one of the twelve', () => {
  assert.deepEqual(having('fontconfig missing in the runner container'), [...FONTCONFIG].sort(), 'the eight of #205');
  assert.deepEqual(having("  const home = qaHome();\n  if (!home) { t.skip('no runner settings here (not the box)'); return; }"), BOX_ONLY, 'the twelve box-only tests');
});

test('every box-only test skips off Linux first: the skip is the test body\'s first statement, before it reads the runner settings', () => {
  for (const f of BOX_ONLY) {
    const s = src(f);
    assert.match(s, /^import \{ notTheBox \} from '\.\/fixtures\/box-only\.mjs';$/m, f);
    assert.match(s, /async t => \{\n  \{ const why = notTheBox\(\); if \(why\) \{ t\.skip\(why\); return; \} \}\n  const home = qaHome\(\);\n/, `${f}: notTheBox() is not the first statement`);
    assert.equal(s.split(SKIP).length, 2, `${f}: one skip`);
  }
});
