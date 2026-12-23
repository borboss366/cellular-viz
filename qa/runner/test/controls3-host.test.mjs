// Controls, stage 3b (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md, "Positions", "Strength and density on the faders"): the
// scene host's side. The host's values (experiments/host/values.js): a step up from any value, clamped at the ends,
// fast turns, a choice on a knob always on a listed value, kept across a reload, slot B's half, a fader's position
// taken at once, the beat strength at 1 before its fader moved, the page's knob reads answered without a pick-up.
// The controller's and the conductor's side: controls3.test.mjs (stage 3a).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { resolveMap } from '../../../experiments/host/map.js';
import { createValues, CHANGED_MS } from '../../../experiments/host/values.js';
import { pickup, pickupCreate, knobOr } from '../../../experiments/host/knobs.js';

const require = createRequire(import.meta.url);
const Clock = require('../../../experiments/clock.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
function memStore() { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; }

// ---------------------------------------------------------------- the host's values
const MOD = { CONTROLS: [
  { name: 'beat', label: 'beat', kind: 'range', default: 0.5 },
  { name: 'speed', label: 'speed', kind: 'range', default: 0.5 },
  { name: 'crowd', label: 'crowd', kind: 'range', default: 0.3, amount: true },
  { name: 'turn', label: 'turn', kind: 'range', default: 0.2 },
  { name: 'colours', label: 'colours', kind: 'choice', values: ['cool', 'warm', 'neon'], default: 'cool' },
  { name: 'burst', label: 'burst', kind: 'action' },
], MACROS: [{ name: 'speed', default: 0.5 }] };
function hostValues({ search = '?map=knob6.colours', slot = null, faders = new Array(8).fill(null), store = memStore(), params = { macro: [0.4] }, mod = MOD } = {}) {
  const resolved = resolveMap({ search, mod, slot, report: m => { throw new Error(m); } });
  const told = [], clock = { fader: n => faders[n - 1] ?? null, knobs: [0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9], beatGain: () => 99 };
  let changes = 0;
  const v = createValues({ resolved, mod, clock, Clock, params, adapter: { set: (n, x) => told.push([n, x]) }, slot, store, key: 'k', now: () => 0, changed: () => changes++ });
  return { v, resolved, clock, told, store, faders, changes: () => changes, step: (control, delta, s = slot || 'A') => v.message({ type: 'step', v: 1, slot: s, control, steps: Math.round(delta * 64), delta }) };
}

test('controls 3, values: a knob steps up from where the scene has it, clamps at the ends with no end stop to unwind, fast turns move more', () => {
  const H = hostValues();
  assert.equal(H.v.of('speed'), null, 'untouched: the scene\'s own');
  assert.equal(H.step('knob1', 1 / 64), true);
  assert.ok(Math.abs(H.v.of('speed') - (0.4 + 1 / 64)) < 1e-12, 'from the macro the page has (0.4), not the declared default');
  assert.equal(H.v.of('turn'), null);
  H.step('knob2', -4 / 64);
  assert.ok(Math.abs(H.v.of('turn') - (0.2 - 4 / 64)) < 1e-12, 'from its declared default; a fast turn moves 4 steps');
  for (let i = 0; i < 100; i++) H.step('knob1', 4 / 64);
  assert.equal(H.v.of('speed'), 1, 'clamped at 1');
  H.step('knob1', -1 / 64);
  assert.ok(H.v.of('speed') < 1, 'and down again at once: no end stop to unwind');
  H.step('knob2', -5);
  assert.equal(H.v.of('turn'), 0, 'clamped at 0 (a delta over 1 counts as 1)');
  for (const bad of [{ type: 'step', slot: 'A', control: 'knob9', delta: 0.1 }, { type: 'step', slot: 'A', control: 'knob1', delta: 'x' }, { type: 'button', slot: 'A', n: 1 }, null])
    assert.equal(H.v.message(bad), false, JSON.stringify(bad));
});

test('controls 3, values: a choice on a knob starts at the scene\'s own value (its params), as a button\'s choice does (review #569)', () => {
  // ?colours=neon: one third down is warm, not the end below cool the declared default would give
  const H = hostValues({ params: { macro: [0.4], colours: 'neon' } });
  H.step('knob6', -1 / 3);
  assert.equal(H.v.shown('colours'), 'warm', 'one value down from neon');
  assert.deepEqual(H.told, [['colours', 'warm']]);
  const U = hostValues({ params: { macro: [0.4], colours: 'neon' } });
  U.step('knob6', 1 / 64);
  assert.equal(U.v.shown('colours'), 'neon', 'a small turn up stays on neon');
  assert.deepEqual(U.told, [], 'and tells nothing');
  // a value the choice does not list, or none: the declared default (cool)
  for (const params of [{ colours: 'pink' }, {}]) {
    const D = hostValues({ params });
    D.step('knob6', 1 / 3);
    assert.equal(D.v.shown('colours'), 'warm', `from cool (${JSON.stringify(params)})`);
  }
});

test('controls 3, values: a choice on a knob lands on a listed value at every position, and the scene is told when it changes', () => {
  const H = hostValues();
  assert.equal(H.v.shown('colours'), null);
  const seen = new Set();
  for (let i = 0; i < 80; i++) { H.step('knob6', (i < 40 ? 1 : -1) / 30); const x = H.v.shown('colours'); assert.ok(MOD.CONTROLS[4].values.includes(x), String(x)); seen.add(x); }
  assert.deepEqual([...seen].sort(), ['cool', 'neon', 'warm'], 'every value reached');
  assert.deepEqual(H.told.slice(0, 2), [['colours', 'warm'], ['colours', 'neon']], 'told on each change, from the default');
  assert.ok(H.told.every(([, x], i) => i === 0 || x !== H.told[i - 1][1]), 'never the same value twice');
});

test('controls 3, values: kept across a reload (the slot window\'s store), a choice told again after init; a map changed since drops what is not a knob now', () => {
  const store = memStore();
  const A = hostValues({ store });
  A.step('knob1', 0.25); A.step('knob6', 0.4);
  const B = hostValues({ store });
  assert.ok(Math.abs(B.v.of('speed') - 0.65) < 1e-12, 'the speed back at once');
  B.v.restore();
  assert.deepEqual(B.told, [['colours', 'warm']]);
  const C2 = hostValues({ store, search: '?map=fader4.speed' });
  assert.equal(C2.v.of('speed'), null, 'speed on a fader under this map: the fader\'s (not moved yet), not the kept knob value');
});

test('controls 3, values: slot B\'s half; a fader is the slot\'s, its position taken at once; the beat at 1 until its fader moved', () => {
  const faders = new Array(8).fill(null);
  const B = hostValues({ slot: 'B', faders });
  assert.equal(B.step('knob1', 0.1, 'A'), false, 'slot A\'s knob: not this page\'s');
  assert.equal(B.step('knob1', 0.1, 'B'), true);
  assert.equal(B.v.of('beat'), null); assert.equal(B.v.of('crowd'), null);
  B.v.install();
  assert.equal(B.clock.beatGain(1), 1, 'the beat fader not moved yet: gain 1, as before');
  faders[5] = 1; faders[6] = 0.8; faders[1] = 0;   // slot B's 2nd and 3rd faders; slot A's 2nd says nothing here
  assert.deepEqual([B.v.of('beat'), B.v.of('crowd')], [1, 0.8]);
  assert.equal(B.clock.beatGain(1), 3, 'its top: 3');
  faders[5] = 0.02;
  assert.equal(B.clock.beatGain(1), 0, 'fully down: the beat off');
  // a scene switched in with the faders already standing: their values at its first frame
  const late = hostValues({ faders: [null, 0.5, 0.25, null, null, null, null, null] }).v.install();
  assert.deepEqual([late.of('beat'), late.of('crowd')], [0.5, 0.25]);
});

test('controls 3, values: the page\'s knob reads answered by place (beat = 1), held: the pick-ups let them through at once, the conductor\'s knobs ignored', () => {
  const faders = [null, 0.75, null, null, null, null, null, null];
  const H = hostValues({ faders });
  const q = new URLSearchParams(H.resolved.search);
  assert.deepEqual(['beatKnob', 'speedKnob', 'crowdKnob', 'turnKnob'].map(k => q.get(k)), ['1', '2', '3', '4']);
  H.v.install();
  const t = H.clock.knobs;
  assert.equal(t.held, true);
  // twelve places since Flow Lab's stage 6 (VIRTUAL 12, the user's ruling of 22 Dec: it has 10 ranges); a scene with
  // fewer reads its own places as before, the rest are null
  assert.deepEqual([...t], [0.75, null, null, null, null, null, null, null, null, null, null, null], 'the beat\'s fader; the conductor\'s 0.9s not seen');
  assert.equal(H.clock.knob(1), 0.75); assert.equal(H.clock.knob(9), null); assert.equal(H.clock.knob(13), null);
  // every pick-up a hosted page uses: the value at once, though it was there on arrival
  assert.equal(pickup(pickupCreate(), 1, t), 0.75);
  assert.equal(knobOr(H.clock, pickupCreate(), 1, 0.1), 0.75);
  assert.equal(knobOr(H.clock, pickupCreate(), 2, 0.1), 0.1, 'untouched: the fallback');
  globalThis.window = globalThis.window || {};
  const NL = { pickup: null };
  return import('../../../experiments/16-neon-lines.mjs').then(m => {
    NL.pickup = m.pickup;
    assert.equal(NL.pickup(m.pickupCreate(), 1, t), 0.75, 'Neon Lines\' own pick-up (the thickness)');
    const Dive = require('../../../experiments/16-dive.js');
    assert.ok(read('16-dive.js').includes('if (knobs.held === true) return val(knobs[k - 1]);'), 'Hodge\'s dive pick-up');
    assert.ok(Dive);
  });
});

test('controls 3, values: a turned knob tells the slot window at most every CHANGED_MS (the display\'s value)', async () => {
  let t = 0, n = 0;
  const resolved = resolveMap({ search: '?map=', mod: MOD, report: () => {} });
  const v = createValues({ resolved, mod: MOD, clock: { fader: () => null }, Clock, now: () => t, changed: () => n++ });
  v.message({ type: 'step', slot: 'A', control: 'knob1', delta: 0.1 });
  assert.equal(n, 1, 'the first at once');
  v.message({ type: 'step', slot: 'A', control: 'knob1', delta: 0.1 }); v.message({ type: 'step', slot: 'A', control: 'knob1', delta: 0.1 });
  assert.equal(n, 1, 'the next ones wait');
  await new Promise(r => setTimeout(r, CHANGED_MS + 20)); t = CHANGED_MS + 20;
  assert.equal(n, 2, 'then one for them all');
  v.dispose();
});

// review #569, the user's word: the host's own knob helpers read the places the host's table holds (VIRTUAL, 12 since
// Flow Lab's stage 6), not only 8; the controller's own list of 8 reads as before, and past it nothing
test('controls 3, VIRTUAL 12: knobParam, the pick-up and knobOr read places 9 to 12 of the host\'s table; the controller\'s 8 as before', async () => {
  const { VIRTUAL } = await import('../../../experiments/host/map.js');
  const { queryReaders } = await import('../../../experiments/host/options.js');
  const K = await import('../../../experiments/host/knobs.js');
  assert.equal(VIRTUAL, 12);
  const { knobParam } = queryReaders('?map=fader4.fade&exposureKnob=9&speedKnob=10&lastKnob=12&overKnob=13&offKnob=0');
  assert.deepEqual(['exposureKnob', 'speedKnob', 'lastKnob', 'overKnob', 'offKnob'].map(k => knobParam(k, 2)), [9, 10, 12, 2, 0], 'under ?map: up to 12; 13 the default; 0 none');
  assert.equal(queryReaders('?exposureKnob=9').knobParam('exposureKnob', 2), 2, 'no ?map: the controller\'s knobs, 1-8, as before');
  const held = Object.assign([null, null, null, null, null, null, null, null, 0.9, 0.1, null, 0.4], { held: true });
  assert.deepEqual([9, 10, 11, 12, 13].map(n => K.pickup(K.pickupCreate(), n, held)), [0.9, 0.1, null, 0.4, null], 'the held table: at once, 9-12');
  assert.equal(K.knobOr({ knobs: held }, K.pickupCreate(), 10, 0.7), 0.1, 'knobOr: the 10th place');
  assert.equal(K.knobOr({ knobs: held }, K.pickupCreate(), 11, 0.7), 0.7, 'untouched: the fallback');
  // the controller's own 8 (no ?map): the pick-up as before, and a 9th knob is none
  const ctl = [0.5, null, null, null, null, null, null, null], p = K.pickupCreate();
  assert.equal(K.pickup(p, 1, ctl), null, 'left by the last scene');
  ctl[0] = 0.9; assert.equal(K.pickup(p, 1, ctl), 0.9, 'moved');
  assert.equal(K.pickup(p, 9, ctl), null, 'the controller has 8');
});
