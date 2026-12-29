// check-shared's #88 gating and drop row (qa/check-gating.mjs, issue #372): a page with no musical drop declares
// __qa.noDrop = true and is gated like any page, its drop row ℹ️ "not measured"; 13 Flow Lab left LEGACY for it.
// The browser side is check-shared.mjs on the box; here the decisions, and that check-shared uses them.
// node --test qa/runner/test/*.test.mjs (qa/test-pr.sh runs it).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEGACY, DROP_ROW, gating, dropRow, gatingDetail, gpuUnmeasured } from '../../check-gating.mjs';

const QA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('gating: a page from before #88 is gated once it has __qa.forceDrop or declares __qa.noDrop; a new scene always', () => {
  assert.deepEqual(gating('09-riemann'), { legacy: true, hook: false, noDrop: false, gated: false }, 'legacy, neither: report-only');
  assert.equal(gating('09-riemann', { hook: true }).gated, true);
  assert.equal(gating('09-riemann', { noDrop: true }).gated, true, 'the declaration gates a legacy page too');
  assert.deepEqual(gating('29-neon-tunnel'), { legacy: false, hook: false, noDrop: false, gated: true });
  assert.equal(gating('29-neon-tunnel', { noDrop: true }).gated, true);
  assert.equal(gating('09-riemann', { noDrop: 1 }).gated, false, 'only true declares');
  // #372: 13 Flow Lab is off LEGACY, so without its declaration its rows are gated and its drop row fails
  assert.equal(LEGACY.has('13-flow-lab'), false);
  assert.equal(gating('13-flow-lab').gated, true);
  for (const id of ['01-gray-scott', '09-riemann', '10-bsd', '11-riemann-show', '16-hodge-kaleidoscope']) assert.ok(LEGACY.has(id), `${id} stays legacy (not in scope)`);
  for (const id of ['12-mass-gap', '18-little-bang', '23-shape-shifter']) assert.ok(!LEGACY.has(id), `${id} left LEGACY before`);
  // #703: 02, 03, 04, 08, 17, 19 went to trash/ (with 14 and 25, which were already off the list), so their names left it too
  for (const id of ['02-lenia', '03-lenia-audio', '04-lenia-metronome', '08-blend', '14-round-point', '17-bsd-skater', '19-skate-park', '25-shape-shifter-2']) assert.ok(!LEGACY.has(id), `${id} is in trash/, off LEGACY`);
});

test('the drop row: measured with a hook, ℹ️ not measured with __qa.noDrop, ⚠️ on a legacy page with neither, ❌ on a new one', () => {
  assert.deepEqual(dropRow({ hook: true, drop: 'forceDrop' }, false), { pass: true, detail: '__qa.forceDrop() at 20 s' });
  assert.equal(dropRow({ hook: true, drop: 'threw: Error: x' }, false).pass, false, 'a hook that throws fails');
  assert.equal(dropRow({ hook: true, drop: 'forceDrop', noDrop: true }, false).pass, true, 'both: the hook is measured');
  const nd = dropRow({ hook: false, drop: null, noDrop: true }, false);
  assert.equal(nd.pass, null, 'ℹ️, not ❌');
  assert.match(nd.detail, /^not measured: the page has no musical drop \(__qa\.noDrop\)$/);
  assert.equal(dropRow({ hook: false, drop: null, noDrop: true }, true).pass, null, 'a legacy page with the declaration: ℹ️ too');
  assert.deepEqual(dropRow({ hook: false, drop: null }, true), { pass: 'warn', detail: 'hook missing (page from before #88)' });
  const none = dropRow({ hook: false, drop: null }, false);
  assert.equal(none.pass, false);
  assert.match(none.detail, /no __qa\.forceDrop hook \(required by #88 for new scenes; a page with no musical drop sets __qa\.noDrop = true\)/);
  assert.equal(dropRow({ hook: false, drop: 'drop' }, false).pass, false, '__qa.drop() is not the hook');
  assert.equal(dropRow({ hook: false, drop: null, noDrop: 1 }, false).pass, false, 'only true declares (check-shared reads qa.noDrop === true)');
  assert.equal(DROP_ROW, '__qa.forceDrop() puts a drop inside the measured 60 s', 'the row name the build checks show');
});

test('GPU time not measured: fails on a gated page that times the GPU itself (13), stays ⚠️ otherwise', () => {
  const self = 'page uses the timer itself';
  assert.equal(gpuUnmeasured(self, true).pass, false, 'the GPU gate must bind on a page that can be promoted');
  assert.match(gpuUnmeasured(self, true).hint, /__qa\.perf \[\{ module, method, gpuMs \}\]/);
  assert.deepEqual(gpuUnmeasured(self, false), { pass: 'warn', hint: '' }, 'report-only page: as before');
  assert.deepEqual(gpuUnmeasured('none (no WebGL2 canvas)', true), { pass: 'warn', hint: '' }, 'a 2D page: nothing to time');
  assert.deepEqual(gpuUnmeasured('timer-elapsed (whole rAF callback)', true), { pass: 'warn', hint: '' }, 'a short run: as before');
});

test('the gating row names why the page is gated', () => {
  assert.match(gatingDetail(gating('09-riemann')), /^report-only: page from before #88 without __qa\.forceDrop or __qa\.noDrop$/);
  assert.match(gatingDetail(gating('09-riemann', { hook: true })), /that has __qa\.forceDrop$/);
  assert.match(gatingDetail(gating('09-riemann', { noDrop: true })), /that declares __qa\.noDrop$/);
  assert.equal(gatingDetail(gating('13-flow-lab', { noDrop: true })), 'gated: new scene with no musical drop (__qa.noDrop)');
  assert.equal(gatingDetail(gating('29-neon-tunnel', { hook: true })), 'gated: new scene');
});

test('check-shared.mjs uses check-gating.mjs: reads qa.noDrop in both passes, one LEGACY list, the drop row from dropRow', () => {
  const src = fs.readFileSync(path.join(QA, 'check-shared.mjs'), 'utf8');
  assert.match(src, /import \{ LEGACY, DROP_ROW, gating, dropRow, gatingDetail, gpuUnmeasured, GENERAL_FLASH, generalFlashRow \} from '\.\/check-gating\.mjs';/);
  assert.match(src, /if \(!measured\) \{ const u = gpuUnmeasured\(p\.method, gated\); add\('GPU time measured', u\.pass,/);
  assert.doesNotMatch(src, /const LEGACY = new Set/, 'no second list');
  assert.equal((src.match(/noDrop: qa\.noDrop === true/g) || []).length, 2, 'the GPU pass and the flash pass');
  assert.match(src, /res\.gating = gating\(id, \{ hook, noDrop \}\);/);
  assert.match(src, /const d = dropRow\(p, legacy\); add\(DROP_ROW, d\.pass, d\.detail\);/);
  assert.match(src, /add\('#88 gating for this page', null, gatingDetail\(res\.gating\)\);/);
  // no forceDrop is called for a page without one: the calls stay behind typeof qa.forceDrop / qa[k] === 'function'
  assert.doesNotMatch(src, /qa\.noDrop[^\n]*forceDrop\(\)/);
});

// the user, 1 Dec evening (#427): the general flash row is a notice for every scene, never a fail
test('general flash: ⚠️ "flash notice" with its numbers when it fires, ✅ at 0, ⚠️ not measured below 55 fps; never false', async () => {
  const { generalFlashRow, GENERAL_FLASH, FLASH_NOTICE } = await import('../../check-gating.mjs');
  assert.equal(GENERAL_FLASH, 'general flash: ≥ 4 flashes/s on ≤ 25 % of any 10° window');
  const lattice = generalFlashRow({ good: true, fps: 60, failing: 1161, worst: 0.619, at: '0,320', t: 15.8 });
  assert.equal(lattice.pass, 'warn');
  assert.equal(lattice.detail, `${FLASH_NOTICE}: 61.9 % of a window · report-only, the user looks (#427) · 1161 failing frames · worst 61.9 % at 0,320 (t 15.8 s)`);
  assert.deepEqual(generalFlashRow({ good: true, fps: 60, failing: 0, worst: 0.092, at: '960,160', t: 18.52 }), { pass: true, detail: '0 failing frames · worst 9.2 % at 960,160 (t 18.52 s)' });
  const slow = generalFlashRow({ good: false, fps: 41.26, failing: 3, worst: 0.3 });
  assert.equal(slow.pass, 'warn');
  assert.match(slow.detail, /^not measured: analysed only 41\.3 fps · 3 failing frames · worst 30\.0 %$/);
  for (const failing of [0, 1, 5000]) for (const good of [true, false]) assert.notEqual(generalFlashRow({ good, fps: 60, failing, worst: 0.9 }).pass, false, 'never a fail');
});

test('check-shared writes the general flash row from generalFlashRow, has no per-page list, and still gates red flash and light', () => {
  const src = fs.readFileSync(path.join(QA, 'check-shared.mjs'), 'utf8');
  assert.doesNotMatch(src, /FLASH_REPORT_ONLY/, 'the 30 Oct list (23, 25) is covered by the rule for every page');
  assert.match(src, /const r = generalFlashRow\(\{ good, fps, failing: f\.flashFail, worst: w\.flash\.v, at: w\.flash\.at, t: w\.flash\.t \}\); add\(GENERAL_FLASH, r\.pass, r\.detail\);/);
  for (const row of ["g\\('red flash: ", "g\\('frame mean L ≤ 0\\.60'", "g\\('10° window mean L ≤ 0\\.80'", "g\\('window mean rises ≤ 0\\.25 in 100 ms'", "g\\('L ≥ 0\\.9 on ≤ 5 % of the frame"])
    assert.match(src, new RegExp(row), `${row} is still a gate (g: ✅/❌)`);
  assert.match(src, /const g = \(name, n, detail\) => add\(name, good \? n === 0 : 'warn'/, 'g still fails on any failing frame');
});
