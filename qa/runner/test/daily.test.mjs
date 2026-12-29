// Daily experiment runs on main (daily.mjs): which PRs are due when. node --test qa/runner/test/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDaily, hourOf, dailyDue, dayOf, dailyConfig } from '../daily.mjs';
import { swipeCandidates } from '../swipe.mjs';
import { loadFile, expand } from '../experiment.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

test('parseDaily: PR numbers only, no duplicates', () => {
  assert.deepEqual(parseDaily('159'), [159]);
  assert.deepEqual(parseDaily(' 159, 160 ,159,x,0,-3'), [159, 160]);
  assert.deepEqual(parseDaily(''), []);
  assert.deepEqual(parseDaily(undefined), []);
  assert.equal(hourOf('9', 8), 9); assert.equal(hourOf('', 8), 8); assert.equal(hourOf('25', 20), 20); assert.equal(hourOf('x', 20), 20);
});

test('dailyDue: once a UTC day, only in the daytime window, not while queued or running', () => {
  const at = iso => new Date(iso);
  assert.deepEqual(dailyDue({ prs: [159], now: at('2026-11-02T07:59:00Z') }), [], 'before 08:00Z');
  assert.deepEqual(dailyDue({ prs: [159], now: at('2026-11-02T08:00:00Z') }), [159]);
  assert.deepEqual(dailyDue({ prs: [159], now: at('2026-11-02T20:00:00Z') }), [], 'from 20:00Z on: the ML window');
  assert.deepEqual(dailyDue({ prs: [159], now: at('2026-11-02T03:30:00Z') }), [], 'night');
  assert.deepEqual(dailyDue({ prs: [159], now: at('2026-11-02T12:00:00Z'), done: { 159: '2026-11-02' } }), [], 'already today');
  assert.deepEqual(dailyDue({ prs: [159], now: at('2026-11-03T08:05:00Z'), done: { 159: '2026-11-02' } }), [159], 'the next day');
  assert.deepEqual(dailyDue({ prs: [159, 160], now: at('2026-11-02T09:00:00Z'), busy: [159] }), [160]);
  assert.deepEqual(dailyDue({ prs: [159], now: at('2026-11-02T06:00:00Z'), from: 6, to: 7 }), [159]);
  assert.equal(dayOf(at('2026-11-02T23:59:59Z')), '2026-11-02');
});

test('dailyConfig: the checked-in daily.json, env keys override, broken file means none', () => {
  const file = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'daily.json'), 'utf8');
  assert.deepEqual(dailyConfig(file, {}), { prs: [159], from: 8, to: 20 });
  assert.deepEqual(dailyConfig(file, { DAILY_EXPERIMENTS: '160', DAILY_FROM_UTC: '9' }), { prs: [160], from: 9, to: 20 });
  assert.deepEqual(dailyConfig('{nope', {}), { prs: [], from: 8, to: 20 });
  assert.deepEqual(dailyConfig('', { DAILY_EXPERIMENTS: '' }), { prs: [], from: 8, to: 20 });
});

test('swipe-ready never asks for a swipe on a daily build', () => {
  const g = [{ name: 'a', ok: true }];
  const daily = { id: 'daily-159-1', kind: 'daily', pr: 159, page: '16-hodge-kaleidoscope', commit: 'abc1234', started: '2026-11-02T08:01:00Z',
    finished: '2026-11-02T08:20:00Z', status: 'ready', swipe: null, report: 'qa/16-hodge-kaleidoscope/runs/2026-11-02-0801-pr159/check.md', gates: g };
  assert.deepEqual(swipeCandidates([daily], { now: Date.parse('2026-11-02T09:00:00Z') }), []);
});

// #573: 159.json still named experiments/16-hodge-kaleidoscope.html after the stage 2 clean-up deleted it (11 Dec), so
// every daily run opened a 404: no __qa.audioIn, gate 1 "opened the fake capture device" 0, banner and gates 2-4 null,
// errors 0. A daily file is re-run on main's head, so the page it opens must still exist, and on scene.html every URL
// it opens (each expanded run, sweep included, and the shared gates' default pass) must name a scene module that exists.
function pagesMissing(exp, root) {
  const miss = [];
  if (!fs.existsSync(path.join(root, 'experiments', `${exp.page}.html`))) miss.push(`experiments/${exp.page}.html`);
  if (exp.page === 'scene') {
    const urls = [...expand(exp).map(r => [r.label, r.params]), ...(exp.shared && exp.shared.default ? [['shared default', exp.params]] : [])];
    for (const [label, q] of urls) {
      if (typeof q.s !== 'string' || !q.s) miss.push(`${label}: scene.html with no ?s=`);
      else if (!fs.existsSync(path.join(root, 'experiments', `${q.s}.mjs`))) miss.push(`${label}: experiments/${q.s}.mjs`);
    }
  }
  return miss;
}

test('every daily experiment loads clean and opens only pages that exist on this tree', () => {
  const { prs } = dailyConfig(fs.readFileSync(path.join(ROOT, 'qa', 'runner', 'daily.json'), 'utf8'), {});
  assert.ok(prs.length, 'daily.json lists experiments');
  for (const pr of prs) {
    const { errors, exp } = loadFile(path.join(ROOT, 'qa', 'experiments', `${pr}.json`));
    assert.deepEqual(errors, [], `qa/experiments/${pr}.json validates`);
    assert.deepEqual(pagesMissing(exp, ROOT), [], `qa/experiments/${pr}.json opens only pages that exist`);
  }
});

test('pagesMissing: a gone page, a scene run with no or a gone ?s=, a sweep and the shared default pass', () => {
  const base = { page: 'scene', params: {}, variants: [{ name: 'default', params: { s: '16-hodge-kaleidoscope' } }], sweep: null, sizes: [{ name: '1080p' }], shared: null };
  assert.deepEqual(pagesMissing(base, ROOT), []);
  assert.deepEqual(pagesMissing({ ...base, page: '16-hodge-kaleidoscope' }, ROOT), ['experiments/16-hodge-kaleidoscope.html'], 'the old page; s is not read off scene.html');
  assert.deepEqual(pagesMissing({ ...base, variants: [...base.variants, { name: 'b', params: {} }] }, ROOT), ['b@1080p: scene.html with no ?s='], 'one variant without s');
  assert.deepEqual(pagesMissing({ ...base, sweep: { s: ['16-hodge-kaleidoscope', '18-little-bang'] } }, ROOT), ['s-18-little-bang@1080p: experiments/18-little-bang.mjs'], 'a sweep of s');
  assert.deepEqual(pagesMissing({ ...base, shared: { variants: [], default: true } }, ROOT), ['shared default: scene.html with no ?s='], 'the shared pass opens the bare params');
  assert.deepEqual(pagesMissing({ ...base, params: { s: '16-hodge-kaleidoscope' }, variants: [{ name: 'default', params: {} }], shared: { variants: [], default: true } }, ROOT), []);
});
