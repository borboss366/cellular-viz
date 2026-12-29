// The bleed's same-picture proof (docs/done/CELLULAR_VIZ_BRIEF_PAINT_POUR_BLEED.md, Checks: "with knob 4 at the bottom and
// beat gain 0, the frames are identical to today's", in the host proofs' style). 24 Paint Pour's page runs in node
// against a recording WebGL2 (paint24-run.mjs): every GL call of every frame, with its arguments, compared with
// Object.is, no tolerance.
//
// What this file proves, without main: the page with the bleed code compiled out (?qaBleedOff=1: every shader with its
// bleed spans stripped, no bleed uniform set) and the page as shipped at ?bleed=0&beatGain=0 make the same calls in every
// frame, once the bleed's own traces are left out (its uniforms' lookups and values, the active-uniform walk, and each
// shader source compared with its bleed spans stripped), and every bleed uniform the shipped page sets in that run holds
// a value that switches its span off (uShake, uShakeK, uBleedOn, uBaseBlur, uBaseBleed all 0). Every bleed span in the
// shaders runs only under one of those (if (uShake.z != 0.0), if (uBleedOn > 0.5), if (uBaseBlur > 0.0), bB from
// uBleedOn, lf from bB), so the pixels are the stripped shaders' pixels.
// What only the one-off proved (the PR's numbers): the stripped page is main's page, call for call, against
// `git show origin/main:` copies of the page and modules taken at the task's start.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as B from '../../../experiments/24-bleed.mjs';
import { runPage, streamDiff, NEW_UNIFORMS, BAR_MS, DT } from './paint24-run.mjs';

const EXP = new URL('../../../experiments/', import.meta.url);
const SRC = fs.readFileSync(new URL('24-paint-pour.mjs', EXP), 'utf8');
const SET = 'beatFx=0&pulseKnob=2&pulse=1&tilt=0&tiltKnob=3';   // the set's query for Paint Pour (set.json)
const FRAMES = Math.ceil(8 * BAR_MS / DT);   // 8 bars from Play
const CASES = [
  ['set', `seed=1&capture=1&labels=0&${SET}`],
  ['set-pour', `seed=1&capture=1&labels=0&${SET}&qaPour=1`],
  ['page-default', 'seed=1&capture=1&labels=0'],                       // tilt 35, the song's combs and vortices, 2 bakes
  ['flat', 'seed=7&capture=1&labels=0&qa=flat&opsMax=32&qaPour=1'],
];
const totals = [];
const nonZero = r => r.newValues.filter(([n, ...v]) => n !== 'uBleedPx' && JSON.stringify(v).match(/[1-9]/));

test('the shaders: every bleed span is closed (stripBleed finds each one)', () => {
  assert.equal(SRC.split('${B.MARK_OPEN}').length, SRC.split('${B.MARK_CLOSE}').length, 'as many opens as closes');
  assert.throws(() => B.stripBleed('a' + B.MARK_OPEN + 'b'));
  assert.equal(B.stripBleed(`x${B.MARK_OPEN}y${B.MARK_CLOSE}z${B.MARK_OPEN}w${B.MARK_CLOSE}`), 'xz');
});

for (const [name, q] of CASES) {
  test(`bleed proof 24, ${name}: bleed 0 and g 0 draw as the bleed code compiled out, every call of ${FRAMES} frames`, async () => {
    const off = await runPage(EXP, `${q}&beatGain=0&qaBleedOff=1`, FRAMES, `off-${name}`, { normalise: true });
    const offRaw = await runPage(EXP, `${q}&beatGain=0&qaBleedOff=1`, FRAMES, `offraw-${name}`);
    const live = await runPage(EXP, `${q}&beatGain=0&bleed=0`, FRAMES, `live-${name}`, { normalise: true });
    for (const r of [off, offRaw, live]) { assert.deepEqual(r.errors, []); assert.equal(r.playing, true); }
    // off really is off: no bleed uniform anywhere, and its shader sources have no bleed span (raw = normalised)
    assert.equal(off.newValues.length, 0, 'off: no bleed uniform set');
    assert.ok(!offRaw.log.some(c => NEW_UNIFORMS.some(u => JSON.stringify(c).includes(u))), 'off: no bleed uniform looked up');
    assert.deepEqual(offRaw.log.filter(c => c[0] === 'shaderSource'), off.log.filter(c => c[0] === 'shaderSource'), 'off: the stripped shaders');
    const d = streamDiff(off, live);
    assert.equal(d, null, `first difference: ${JSON.stringify(d)}`);
    assert.ok(live.newValues.length > 0, 'the shipped page sets its bleed uniforms');
    assert.deepEqual(nonZero(live), [], 'and every one is at its off value');
    assert.equal(live.hud, off.hud);
    totals.push([name, live.log.length, FRAMES, live.bakes]);
  });
}

test('bleed proof 24: the comparison sees the bleed (knob up), and at g 1, bleed 0 the only change is the shiver', async () => {
  const q = `seed=1&capture=1&labels=0&${SET}&qaPour=1`, n = Math.ceil(4 * BAR_MS / DT);
  const off = await runPage(EXP, `${q}&beatGain=0&qaBleedOff=1`, n, 'sane-off', { normalise: true });
  const up = await runPage(EXP, `${q}&beatGain=0&bleed=1`, n, 'sane-up', { normalise: true });
  assert.notEqual(streamDiff(off, up), null, 'bleed 1: the ops carry their bleed (the stream differs)');
  const g1 = await runPage(EXP, `${q}&bleed=0`, n, 'sane-g1', { normalise: true });
  const offG1 = await runPage(EXP, `${q}&qaBleedOff=1`, n, 'sane-offg1', { normalise: true });
  assert.equal(streamDiff(offG1, g1), null, 'g 1, bleed 0: every call but the bleed uniforms as today');
  const names = new Set(nonZero(g1).map(v => v[0]));
  assert.deepEqual([...names].sort(), ['uShake', 'uShakeK'], 'and of those only the shake is on');
});

test('bleed proof 24: the totals', () => {
  console.log(`# bleed proof 24: ${totals.length} cases, ${totals.reduce((s, t) => s + t[1], 0)} GL calls compared, identical: ${totals.map(([k, c, f, b]) => `${k} ${c} calls / ${f} frames / ${b} bakes`).join('; ')}`);
  assert.equal(totals.length, CASES.length);
});
