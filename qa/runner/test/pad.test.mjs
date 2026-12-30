// The pad, controls stage 4 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md, "Stages", 4; #653): host/gestures.js createPad. A map
// line "pad": "<gesture>" puts two knobs (x, y) and a button on the scene's gesture: the press is a start at the knobs'
// point, turns while held are moves (one a frame, the last), the release an end; a gesture always ends. Here: the
// start, the moves, the end; which controls it takes; a bad name refused; the set files' checks; the monitor's rows;
// and no pad line = no change, against what main gave (f8b5eb11). The host's wiring (a switch away while held, the
// slot's reload, dispose) is in scene-host.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { resolveMap, createPublisher, createButtons, knobList } from '../../../experiments/host/map.js';
import { createGestures, createPad, PAD_ID } from '../../../experiments/host/gestures.js';
import { CHANGED_MS } from '../../../experiments/host/values.js';
import { checkMap } from '../../../experiments/sets.mjs';
import * as SetsMap from '../../../experiments/sets-map.mjs';
import { cards } from '../../../experiments/sets-page.mjs';
import { CAT } from './fixtures/catalogue.mjs';
import * as F13 from '../../../experiments/13-flow-lab.mjs';
import * as L52 from '../../../experiments/52-falling-leaves.mjs';
import * as C53 from '../../../experiments/53-cyber-leaves.mjs';

const require = createRequire(import.meta.url);
const SetLib = require('../../../experiments/set.js');
const MonitorLib = require('../../../experiments/stage-monitor.js');

const MOD = { CONTROLS: [
  { name: 'beat', label: 'beat', kind: 'range', default: 0.5 },
  { name: 'speed', label: 'speed', kind: 'range', default: 0.5 },
  { name: 'turn', label: 'turn', kind: 'range', default: 0.5 },
  { name: 'burst', label: 'burst', kind: 'action' },
  { name: 'flash', label: 'flash', kind: 'action' },
], TRIGGERS: [{ name: 'burst', label: 'burst' }, { name: 'flash', label: 'flash' }], GESTURES: [{ name: 'wind', label: 'a gust' }, { name: 'poke', label: 'poke' }] };

function rig({ search = '?map=pad.wind', mod = MOD, slot = null, sceneTakes = true } = {}) {
  const said = [], got = [], changes = [];
  const resolved = resolveMap({ search, mod, slot, report: m => said.push(m) });
  const gestures = createGestures({ mod, scene: sceneTakes ? { gesture: (name, ev) => got.push({ name, ...ev }) } : {} });
  let T = 0;
  const pad = createPad({ search, mod, resolved, gestures, slot, report: m => said.push(m), now: () => T, changed: () => changes.push(T) });
  const s = slot || 'A';
  return { resolved, gestures, pad, said, got, changes, frame: t => gestures.flush(t), at: t => { T = t; },
    press: (down, n = pad && 1 + ['button1', 'button2', 'button3', 'button4'].indexOf(pad.button)) => pad.message({ type: 'button', v: 1, slot: s, n, down }),
    turn: (control, delta) => pad.message({ type: 'step', v: 1, slot: s, control, steps: Math.round(delta * 96), delta }) };
}
const brief = got => got.map(e => `${e.name}:${e.phase}:${e.id}:${+e.x.toFixed(4)},${+e.y.toFixed(4)}@${e.t}`);

test('the pad: the press is a start at the knobs\' point, turns while held are moves (one a frame, the last), the release an end', () => {
  const R = rig();
  assert.deepEqual([R.pad.name, R.pad.x, R.pad.y, R.pad.button], ['wind', 'knob11', 'knob12', 'button4'], 'the last two knobs and the last button: the layout leaves them free');
  // turned before the press: the point moves, the scene is told nothing
  assert.equal(R.turn('knob11', 0.25), true); assert.equal(R.turn('knob12', 0.1), true);
  R.frame(1); assert.deepEqual(R.got, [], 'no press, no gesture');
  assert.deepEqual([R.pad.view.x, R.pad.view.y], [0.75, 0.4], 'from the middle: x turned right goes right, y turned right goes up');
  assert.equal(R.press(true), true);
  R.frame(2);
  assert.deepEqual(brief(R.got), ['wind:start:pad:0.75,0.4@2'], 'a start where the knobs point, the map line\'s gesture, the pad\'s own id');
  assert.equal(R.got[0].id, PAD_ID);
  // ten turns in one frame: one move, the last point
  for (let i = 0; i < 10; i++) R.turn('knob11', -0.05);
  R.turn('knob12', -0.2);
  R.frame(3); R.frame(4);
  assert.deepEqual(brief(R.got).slice(1), ['wind:move:pad:0.25,0.6@3'], 'one move, the latest; an empty frame gives nothing');
  // clipped to the picture
  R.turn('knob11', -1); R.turn('knob12', -1); R.frame(5);
  assert.deepEqual(brief(R.got).slice(2), ['wind:move:pad:0,1@5']);
  assert.equal(R.press(false), true);
  R.frame(6);
  assert.deepEqual(brief(R.got).slice(3), ['wind:end:pad:0,1@6']);
  assert.deepEqual(R.gestures.view, { active: 0, started: 1, moves: 2, ended: 1, dropped: 0 });
  assert.deepEqual(R.pad.view, { x: 0, y: 1, down: false, starts: 1, moves: 13, ends: 1 });
  // a click: press and release in one frame is a start and an end at one point
  R.got.length = 0; R.turn('knob11', 0.5); R.press(true); R.press(false); R.frame(7);
  assert.deepEqual(brief(R.got), ['wind:start:pad:0.5,1@7', 'wind:end:pad:0.5,1@7']);
  // a second press, a release with no press, another slot's or another button's message, junk: nothing
  R.got.length = 0; R.press(false); R.press(true); R.press(true); R.frame(8);
  assert.deepEqual(brief(R.got), ['wind:start:pad:0.5,1@8'], 'one start for two presses');
  for (const m of [{ type: 'button', slot: 'B', n: 4, down: false }, { type: 'button', slot: 'A', n: 3, down: false }, { type: 'step', slot: 'A', control: 'knob10', delta: 0.1 }, { type: 'step', slot: 'B', control: 'knob11', delta: 0.1 }, null, {}])
    assert.equal(R.pad.message(m), false, JSON.stringify(m));
  assert.equal(R.turn('knob11', NaN), true, 'the pad\'s knob with no number: taken, nothing moves');
  assert.equal(R.pad.view.x, 0.5);
});

test('the pad: releaseAll ends a held press (a gesture always ends); the monitor and the display hear of a press at once, of turns at most every CHANGED_MS', () => {
  const R = rig();
  R.press(true); R.frame(1); R.turn('knob11', 0.1);
  R.pad.releaseAll(); R.gestures.releaseAll(1.5);
  assert.deepEqual(brief(R.got), ['wind:start:pad:0.5,0.5@1', 'wind:end:pad:0.6,0.5@1.5'], 'the end where the knobs last were, no move first');
  R.pad.releaseAll(); R.gestures.releaseAll(2); R.press(false); R.frame(3);
  assert.equal(R.got.length, 2, 'ended once; the release after it is nothing');
  assert.equal(R.pad.view.down, false);
  // the changes: a press at once, a burst of turns once now and once after CHANGED_MS
  const C = rig(); C.at(1000); C.press(true); assert.deepEqual(C.changes, [1000]);
  C.at(1001); C.turn('knob11', 0.01); C.at(1002); C.turn('knob11', 0.01); C.at(1003); C.turn('knob11', 0.01);
  assert.deepEqual(C.changes, [1000], 'within CHANGED_MS of the press: waits');
  C.pad.dispose();
  C.at(1000 + CHANGED_MS); C.turn('knob12', 0.01); assert.deepEqual(C.changes, [1000, 1000 + CHANGED_MS]);
  C.pad.dispose();
});

test('the pad\'s controls: the ones the layout leaves free, from the end; else the last ones no map line names, and what was there goes to no control; slot B\'s half', () => {
  // slot B: the device's columns 7 and 8, row 3, and scene button 8
  const B = rig({ slot: 'B' });
  const rows = B.resolved.list.filter(x => x.kind === 'gesture').map(x => [x.control, x.knob, x.row, x.name, x.label]);
  assert.deepEqual(rows, [['knob11', 7, 3, 'wind x', 'a gust x (pad)'], ['knob12', 8, 3, 'wind y', 'a gust y (pad)']]);
  assert.deepEqual(B.pad.row(), { control: 'button4', button: 8, name: 'wind', label: 'a gust (pad)', kind: 'gesture', value: false, lit: false });
  assert.equal(B.press(true, 4), true); assert.equal(B.pad.row().lit, true, 'lit while held');
  // a map line on knob12 and button4: the pad takes knob10, knob11 and button3
  const M = rig({ search: '?map=knob12.turn_button4.burst_pad.wind' });
  assert.deepEqual([M.pad.x, M.pad.y, M.pad.button], ['knob10', 'knob11', 'button3']);
  assert.equal(M.resolved.list.find(x => x.name === 'turn').control, 'knob12', 'the map\'s own line holds');
  // every button taken by the scene's layout (four actions): the last one, its action to no control, said
  const FULL = { ...MOD, CONTROLS: [...MOD.CONTROLS, { name: 'spin', label: 'spin', kind: 'action' }, { name: 'drop', label: 'drop', kind: 'action' }], TRIGGERS: [...MOD.TRIGGERS, { name: 'spin' }, { name: 'drop' }] };
  const F = rig({ mod: FULL });
  assert.equal(F.pad.button, 'button4');
  assert.deepEqual(F.pad.moved, [{ control: 'button4', name: 'drop' }]);
  const drop = F.resolved.list.find(x => x.name === 'drop');
  assert.ok(!('button' in drop) && !('control' in drop), 'drop is on no control now');
  assert.equal(F.resolved.layout.button4, null);
  const ctl = { pressTrigger() { throw new Error('not the pad\'s button'); }, releaseTrigger() {}, route() {} };
  const btn = createButtons({ resolved: F.resolved, mod: FULL, ctl, scene: {}, now: () => 0 });
  assert.deepEqual(btn.view().map(x => x.control), ['button1', 'button2', 'button3'], 'the buttons\' own list leaves button4 to the pad');
  assert.equal(btn.message({ type: 'button', slot: 'A', n: 4, down: true }), false);
  // eleven knob lines: no two knobs left
  const many = Array.from({ length: 11 }, (_, i) => `knob${i + 1}.-`).join('_');
  const N = rig({ search: `?map=${many}_pad.wind` });
  assert.equal(N.pad, null); assert.match(N.said.at(-1), /pad -> "wind": every knob or every button is on a map line; ignored/);
});

test('the pad: a name the scene does not declare as a gesture is refused with a report, as other bad map lines; pad null is nothing', () => {
  const R = rig({ search: '?map=pad.speed' });
  assert.equal(R.pad, null);
  assert.deepEqual(R.said, ['map: pad -> "speed": the scene declares no such gesture (wind, poke); ignored']);
  assert.deepEqual(R.resolved.problems, R.said, 'on __controls.problems too');
  assert.ok(!R.resolved.list.some(x => x.kind === 'gesture'), 'no pad rows');
  assert.equal(rig({ search: '?map=pad.wind', mod: { ...MOD, GESTURES: undefined } }).said[0], 'map: pad -> "wind": the scene declares no such gesture (none); ignored');
  assert.match(rig({ sceneTakes: false }).said[0], /pad -> "wind": the scene takes no gestures \(no gesture\(\)\); ignored/);
  const T = rig({ search: '?map=pad.poke_pad.wind' });
  assert.deepEqual(T.said, ['map: pad twice; the first line holds']); assert.equal(T.pad.name, 'poke');
  const z = rig({ search: '?map=pad.-' }); assert.equal(z.pad, null); assert.deepEqual(z.said, []);
  assert.equal(rig({ search: '?map=knob2.turn' }).pad, null, 'no pad line');
  assert.equal(rig({ search: '' }).pad, null, 'no map');
  // the pad's gesture, not the first declared: the inbox takes the event's name; a name it lacks is dropped
  const P = rig({ search: '?map=pad.poke' }); P.press(true); P.frame(1);
  assert.deepEqual(brief(P.got), ['poke:start:pad:0.5,0.5@1']);
  assert.equal(P.gestures.event({ phase: 'start', id: 9, name: 'nope', x: .5, y: .5 }), false);
});

test('the set files: set.js and sets.mjs take a "pad" line; sets.mjs checks its gesture against the catalogue\'s; the sets page keeps the line', () => {
  assert.deepEqual(SetLib.validate({ version: 1, scenes: [{ page: 'scene.html', query: { s: '52-falling-leaves' }, map: { pad: 'wind' } }] }), []);
  assert.equal(SetLib.buildUrl({ version: 1 }, { page: 'scene.html', query: { s: '52-falling-leaves' }, map: { knob2: 'speed', pad: 'wind' } }), 'scene.html?s=52-falling-leaves&map=knob2.speed_pad.wind');
  assert.match(SetLib.validate({ version: 1, scenes: [{ page: 'scene.html', query: { s: 'x' }, map: { pad: 'a b' } }] })[0], /map\.pad: a control's name/);
  const ctl = MOD.CONTROLS, g = MOD.GESTURES;
  assert.deepEqual(checkMap(ctl, { pad: 'wind' }, g), []);
  assert.deepEqual(checkMap(ctl, { pad: null }, g), []);
  assert.deepEqual(checkMap(ctl, { pad: 'speed' }, g), ['map: pad -> "speed": the scene declares no such gesture (wind, poke)']);
  assert.deepEqual(checkMap(ctl, { pad: 'wind' }), ['map: pad -> "wind": the scene declares no such gesture (none)'], 'no gestures in the catalogue');
  const many = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`knob${i + 1}`, null]));
  assert.deepEqual(checkMap(ctl, { ...many, pad: 'wind' }, g), ['map: pad -> "wind": every knob or every button is on a map line']);
  // the sets page: no problem on the pad's line, it stays when another control moves, the choices still offered
  assert.deepEqual(SetsMap.view(ctl, { pad: 'wind' }, g).problems, []);
  assert.deepEqual(SetsMap.view(ctl, { pad: 'wind' }, g).outside, [{ place: 'pad', name: 'wind', problem: null }]);
  assert.deepEqual(SetsMap.place(ctl, { pad: 'wind' }, 'turn', 'knob5'), { pad: 'wind', knob5: 'turn' });
  assert.equal(SetsMap.place([...ctl, { name: 'wind', label: 'wind', kind: 'range', default: 0.5 }], { pad: 'wind', knob5: 'wind' }, 'wind', null).pad, 'wind', 'a control named as the gesture does not take the pad\'s line with it');
  assert.ok(SetsMap.choices(ctl, { pad: 'wind' }, 'turn', g).some(c => c.place === 'knob5'), 'choices with the pad line in the map');
  // round 1: the catalogue lists the gestures of the scenes that take them, and the sets page's cards carry them (the
  // page found none before, and drew 52's good pad line as a problem)
  const byId = id => CAT.scenes.find(c => c.id === id), card = id => cards(CAT).find(c => c.id === id);
  assert.deepEqual(byId('52-falling-leaves').gestures, [{ name: 'wind', label: 'wind' }]);
  assert.deepEqual(byId('13-flow-lab').gestures, [{ name: 'stir', label: 'stir' }]);
  assert.equal(byId('16-hodge-kaleidoscope').gestures, undefined, 'none: no field');
  assert.deepEqual(card('52-falling-leaves').gestures, [{ name: 'wind', label: 'wind' }]); assert.deepEqual(card('16-hodge-kaleidoscope').gestures, []);
  const c52 = card('52-falling-leaves');
  assert.deepEqual(SetsMap.view(c52.controls, { pad: 'wind' }, c52.gestures).problems, [], '52\'s pad line, as the page checks it');
});

test('the pad on the monitor and the device: its two knobs and its button are rows like the other mapped controls', () => {
  const R = rig();
  const ctl = { pressTrigger() {}, releaseTrigger() {}, route() {} };
  const buttons = createButtons({ resolved: R.resolved, mod: MOD, ctl, scene: {}, now: () => 0 });
  const win = {}, pub = createPublisher({ win, resolved: R.resolved, name: 'x', slot: null, buttons: () => [...buttons.view(), R.pad.row()] });
  R.turn('knob11', 0.2); R.press(true); pub.now();
  assert.deepEqual(MonitorLib.controlRows(win.__controls).filter(x => x.control.startsWith('knob1')).map(x => [x.control, x.name, x.label, x.pct]),
    [['knob1', 'speed', 'speed', null], ['knob11', 'wind x', 'a gust x (pad)', 70], ['knob12', 'wind y', 'a gust y (pad)', 50]]);
  assert.deepEqual(MonitorLib.buttonRows(win.__controls).map(x => [x.control, x.label, x.mark, x.on]), [['button1', 'burst', '', false], ['button2', 'flash', '', false], ['button4', 'a gust (pad)', '*', true]]);
  // what the slot sends the conductor: the knob rows by column and row, so the device lights them and its display names them
  const k = win.__controls.controls.filter(x => x.kind === 'gesture').map(x => [x.knob, x.row, x.name, x.value]);
  assert.deepEqual(k, [[3, 3, 'wind x', 0.7], [4, 3, 'wind y', 0.5]]);
  assert.ok(!JSON.stringify(win.__controls).includes('get'), 'plain data');
  assert.deepEqual(knobList(R.resolved), knobList(resolveMap({ search: '?map=', mod: MOD })), 'row 1 as before');
});

// ------------------------------------------------- no pad line: nothing changes, byte for byte
// What a hosted scene's map gives the device and the monitor (resolveMap, the buttons' view, the published __controls,
// the conductor's knob list) for the three scenes that take a gesture, both slots, four maps without a pad line. The
// hash is of main's output before the pad (f8b5eb11, the same code run on that commit): any change to it is a change
// on the device or in the layout.
const MAIN_HASH = '2706859a614bedb615bfa51f97ac0679d34ccc3449880911b0c2d6f7e9d634f7', MAIN_BYTES = 74261;
test('no pad line: the layout, the device\'s list and the monitor\'s rows are main\'s, byte for byte; createPad is null', () => {
  const out = [];
  for (const [s, mod] of [['13-flow-lab', F13], ['52-falling-leaves', L52], ['53-cyber-leaves', C53]]) {
    for (const search of ['?map=', '?map=knob2.speed_button1.-', '?map=knob12.amount_button4.-', '']) for (const slot of [null, 'B']) {
      const said = [], resolved = resolveMap({ search, mod, slot, report: m => said.push(m) });
      const gestures = createGestures({ mod, scene: mod.default });
      assert.equal(createPad({ search, mod, resolved, gestures, slot }), null, `${s} ${search}`);
      const ctl = { pressTrigger() {}, releaseTrigger() {}, route() {} };
      const buttons = createButtons({ resolved, mod, ctl, scene: {}, slot, now: () => 0 });
      const win = {}; createPublisher({ win, resolved, name: s, slot, buttons: buttons.view });
      out.push({ s, search, slot, said, search2: resolved.search, layout: resolved.layout, list: resolved.list, knobs: knobList(resolved), controls: win.__controls });
    }
  }
  const text = JSON.stringify(out);
  assert.equal(text.length, MAIN_BYTES);
  assert.equal(crypto.createHash('sha256').update(text).digest('hex'), MAIN_HASH);
});
