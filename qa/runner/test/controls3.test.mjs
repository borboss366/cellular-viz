// Controls, stage 3a (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md, "Positions", "The device's own display"): the knobs in
// relative mode, the faders on the channel, the display; the scene host's side is stage 3b. Here:
//   - the controller (experiments/midi-controller.js) against a fake MIDIAccess: the three rows switched relative on
//     connect and back on stop, the steps decoded (value - 64), row 1's position for the scenes not on the host, rows
//     2-3 bridged as their old absolute CCs, the display's name and value; nothing relative without onStep
//   - the channel (clock.js): step and faders messages, the faders kept and riding on every clock message
//   - the conductor's parts (conductor.mjs): a knob's slot and control, the knob turn, the faders kept, the display text
//   - the constants equal to the hardware-checked map (experiments/lcxl3.map.json, 11 Dec)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as C from '../../../experiments/conductor.mjs';

const require = createRequire(import.meta.url);
const M = require('../../../experiments/midi-controller.js');
const Clock = require('../../../experiments/clock.js');
const MAP = JSON.parse(fs.readFileSync(new URL('../../../experiments/lcxl3.map.json', import.meta.url), 'utf8'));
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const hex = b => b.map(x => x.toString(16).padStart(2, '0')).join(' ');

// ---------------------------------------------------------------- a fake device (as midi-controller.test.mjs's)
function port(name) { return { name, state: 'connected', onmidimessage: null, sent: [], send(b) { this.sent.push([...b]); } }; }
function access({ iac = true } = {}) {
  const a = { sysexEnabled: true, inputs: new Map(), outputs: new Map(), onstatechange: null };
  a.inputs.set('in-daw', port('LCXL3 1 DAW Out')); a.outputs.set('out-daw', port('LCXL3 1 DAW In'));
  if (iac) a.outputs.set('out-iac', port('IAC Driver Bus 1'));
  return a;
}
function memStore() { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; }
async function rig(o = {}) {
  const a = o.access || access(o), knobs = [], steps = [];
  let now = 1000;
  const clock = { playing: false, trackerState: {}, read: () => ({}), fix: () => null };
  const ctl = M.create({ clock, navigator: { requestMIDIAccess: async () => a }, perfNow: () => now, storage: o.storage || memStore(), setInterval: () => 1, clearInterval: () => {},
    setTimeout: () => 1, clearTimeout: () => {}, onKnob: (n, v, all) => knobs.push([n, v, all]), ...(o.noStep ? {} : { onStep: (r, c, s) => steps.push([r, c, s]) }), knobTurn: o.knobTurn });
  await ctl.start();
  const dev = a.outputs.get('out-daw'), iac = a.outputs.get('out-iac'), turn = (cc, v) => a.inputs.get('in-daw').onmidimessage({ data: [0xBF, cc, v], timeStamp: 1 });
  return { ctl, dev, iac, turn, knobs, steps, advance: ms => { now += ms; } };
}

test('controls 3, the map: rows 2 and 3 relative and the lower-row lights verified on the hardware 11 Dec; the constants are the map\'s', () => {
  const rel = MAP.relative;
  assert.match(rel.rows2and3.verified, /hardware 11 Dec/);
  assert.deepEqual([rel.rows2and3.row2Ccs, rel.rows2and3.row3Ccs, rel.rows2and3.pivot], [[85, 92], [93, 100], 64]);
  assert.match(MAP.buttons.pageDown.use, /verified on the hardware 11 Dec/);
  assert.doesNotMatch(MAP.buttons.pageDown.use, /unverified/);
  assert.deepEqual(M.MAP.RELATIVE_ON[0], rel.row1On, 'row 1 on: B6 45 7F (15 Nov)');
  assert.deepEqual(M.MAP.RELATIVE_OFF[0], rel.row1Off);
  assert.deepEqual(M.MAP.RELATIVE_ON.slice(1).map(hex).map(s => s.toUpperCase()).join(' / '), rel.rows2and3.on);
  assert.deepEqual(M.MAP.RELATIVE_OFF.slice(1).map(hex).map(s => s.toUpperCase()).join(' / '), rel.rows2and3.off);
  assert.deepEqual(M.MAP.STEP_CCS, [rel.row1Ccs[0], rel.rows2and3.row3Ccs[1]]);
  assert.equal(M.MAP.PIVOT, rel.pivot); assert.equal(M.MAP.STEP_MAX, rel.fastTurn.cwMax - rel.pivot);
  assert.equal(M.MAP.ABS_ROW2, MAP.encoders.absolute.row2[0]);
});

test('controls 3, decode: ch16 CC 77-100 are steps, value - 64, row by row; 64 and other channels are not', () => {
  assert.deepEqual(M.decode([0xBF, 77, 65]), { type: 'step', row: 1, index: 0, steps: 1 });
  assert.deepEqual(M.decode([0xBF, 84, 60]), { type: 'step', row: 1, index: 7, steps: -4 });
  assert.deepEqual(M.decode([0xBF, 85, 66]), { type: 'step', row: 2, index: 0, steps: 2 });
  assert.deepEqual(M.decode([0xBF, 100, 68]), { type: 'step', row: 3, index: 7, steps: 4 });
  assert.deepEqual(M.decode([0xBF, 93, 127]).steps, 4, 'never more than the device sends (+-4)');
  assert.equal(M.decode([0xBF, 77, 64]), null, 'no step');
  assert.equal(M.decode([0xB0, 77, 65]), null, 'another channel');
  assert.equal(M.decode([0xBF, 101, 65]), null);
  assert.equal(M.forwarded([0xBF, 85, 65]), false, 'a step is never bridged as it is');
});

test('controls 3, the device: all three rows relative on connect (after DAW mode), back to absolute on stop before DAW off; only with onStep', async () => {
  const { ctl, dev } = await rig();
  const s = dev.sent.map(hex);
  assert.equal(s[0], '9f 0c 7f');
  assert.deepEqual(s.slice(1, 4), ['b6 45 7f', 'b6 48 7f', 'b6 49 7f']);
  assert.equal(ctl.relative, true);
  dev.sent.length = 0; ctl.stop();
  const t = dev.sent.map(hex), off = t.indexOf('b6 45 00');
  assert.ok(off > 0 && t[off + 1] === 'b6 48 00' && t[off + 2] === 'b6 49 00' && t[off + 3] === '9f 0c 00', t.slice(-5).join(' | '));
  // a page without onStep (the audition page) leaves the rows as they are
  const plain = await rig({ noStep: true });
  assert.ok(!plain.dev.sent.map(hex).some(x => x.startsWith('b6 4')), 'no relative switch');
  plain.turn(77, 65);
  assert.deepEqual(plain.knobs, [], 'and no steps taken');
});

test('controls 3, the steps: each to the page (row, column, steps); row 1 builds a position for the old readers, from the middle, clamped', async () => {
  const { turn, steps, knobs, ctl } = await rig({ knobTurn: 10 });
  turn(77, 65); turn(77, 65); turn(78, 60); turn(86, 66); turn(100, 61);
  assert.deepEqual(steps, [[1, 1, 1], [1, 1, 1], [1, 2, -4], [2, 2, 2], [3, 8, -3]]);
  assert.deepEqual(knobs.map(([n, v]) => [n, +v.toFixed(3)]), [[1, 0.6], [1, 0.7], [2, 0.1]], 'row 1 only, 1 / knobTurn a step, from 0.5');
  for (let i = 0; i < 20; i++) turn(77, 68);
  assert.equal(ctl.knobs[0], 1, 'it stops at 1, as the absolute knob did');
  const n = knobs.length; turn(77, 66);
  assert.equal(knobs.length, n, 'no change at the end: nothing sent');
});

test('controls 3, the Resolume route: rows 2-3 go out as their old absolute CCs (21-36), a position from 64, clamped, kept across a reload', async () => {
  const storage = memStore();
  const { turn, iac } = await rig({ storage });
  turn(85, 66); turn(85, 68); turn(100, 60); turn(86, 63);
  assert.deepEqual(iac.sent.map(hex), ['bf 15 42', 'bf 15 46', 'bf 24 3c', 'bf 16 3f'], 'row 2 knob 1 = CC 21, row 3 knob 8 = CC 36, row 2 knob 2 = CC 22');
  for (let i = 0; i < 40; i++) turn(85, 68);
  assert.deepEqual(iac.sent.slice(-1)[0], [0xBF, 21, 127], 'clamped at 127');
  const before = iac.sent.length; turn(85, 65);
  assert.equal(iac.sent.length, before, 'at the end: nothing more');
  turn(77, 65);
  assert.equal(iac.sent.length, before, 'row 1 is never bridged');
  const again = await rig({ storage });
  again.turn(85, 63);
  assert.deepEqual(again.iac.sent.map(hex), ['bf 15 7e'], 'the reload went on from 127');
});

test('controls 3, the display: a control\'s name and value for SHOW_MS after the last touch, then the clock again', async () => {
  const { ctl, dev, advance } = await rig();
  const text = () => dev.sent.filter(b => b[0] === 0xF0 && b[6] === 0x06).map(b => String.fromCharCode(...b.slice(9, -1)));
  dev.sent.length = 0; ctl.show('A speed', '0.62'); ctl.tick();
  assert.deepEqual(text(), ['A speed', '0.62']);
  assert.deepEqual(M.displayLines({ show: ['A speed', '0.62'] }), ['A speed', '0.62']);
  assert.deepEqual(M.displayLines({ pageShow: true, page: 'scene', show: ['x', 'y'] }), ['SCENE PAGE', 'A 1-4  B 5-8'], 'a page change shows first');
  ctl.show('a name far longer than sixteen', '1'); dev.sent.length = 0; advance(300); ctl.tick();
  assert.deepEqual(text(), ['a name far longe', '1'], '16 characters');
  dev.sent.length = 0; advance(M.MAP.SHOW_MS); ctl.tick();
  assert.match(text()[0], /BPM/, 'back to the clock');
});

// ---------------------------------------------------------------- the channel
test('controls 3, the channel: step goes out at once; faders as knobs (on change, 20 Hz, on every clock message); a scene keeps them and hands a step on', () => {
  let t = 5; const sent = [];
  const conductor = { ctx: {}, playing: true, jumps: [], settings: { bpb: 4 }, now: () => 1, read: () => ({ beats: 1, bpm: 120, phase: 0, bar: 0, beatInBar: 1, confidence: 1 }), trackerState: { state: 'locked' } };
  const pub = Clock.publish(conductor, { post: m => sent.push(m), epochNow: () => t, timers: false });
  assert.deepEqual(pub.step('B', 'knob7', -2, -2 / 64), { type: 'step', v: 1, t: 5, slot: 'B', control: 'knob7', steps: -2, delta: -2 / 64 });
  for (const bad of [['C', 'knob1', 1, 0.1], ['A', 'knob13', 1, 0.1], ['A', 'fader2', 1, 0.1], ['A', 'knob1', NaN, 0.1]]) assert.equal(pub.step(...bad), null, JSON.stringify(bad));
  assert.equal(pub.setFaders([null, 0.5, 2, null, null, null, null, null]), true);
  assert.deepEqual(sent.slice(-1)[0], { type: 'faders', v: 1, t: 5, faders: [null, 0.5, 1, null, null, null, null, null] });
  assert.equal(pub.setFaders([null, 0.5, 1, null, null, null, null, null]), false, 'no change');
  pub.setFaders([null, 0.6, 1, null, null, null, null, null]);
  assert.equal(sent.filter(m => m.type === 'faders').length, 1, 'held back by the 20 Hz limit');
  t = 60; pub.tick();
  assert.deepEqual(sent.filter(m => m.type === 'faders').slice(-1)[0].faders[1], 0.6, 'the last change goes out');
  assert.deepEqual(sent.filter(m => m.type === 'clock').slice(-1)[0].faders, [null, 0.6, 1, null, null, null, null, null], 'riding on the clock message');
  // a scene's clock: the faders kept before Play, a step to onStep, the knobs untouched
  const scene = Clock.create({ source: 'shared', settings: { bpm: 120, bpb: 4, muted: true }, timers: false, sharedFeed: true, keys: false, badge: false });
  assert.deepEqual(scene.faders, new Array(8).fill(null));
  scene.sharedMessage({ type: 'faders', v: 1, t: 1, faders: [0, 0.25, null, null, null, 0.75, null, null] });
  assert.deepEqual([scene.fader(2), scene.fader(6), scene.fader(3), scene.fader(9)], [0.25, 0.75, null, null]);
  scene.sharedMessage({ type: 'faders', v: 1, t: 2, faders: [0.1] });
  assert.equal(scene.fader(2), 0.25, 'a bad list changes nothing');
  const got = []; scene.sharedMessage({ type: 'step', v: 1, slot: 'A', control: 'knob1', steps: 1, delta: 0.1 });
  scene.onStep = m => got.push(m); scene.sharedMessage({ type: 'step', v: 1, slot: 'A', control: 'knob1', steps: 1, delta: 0.1 });
  assert.equal(got.length, 1, 'without onStep: ignored');
  assert.deepEqual(scene.knobs, new Array(8).fill(null));
});

// ---------------------------------------------------------------- the conductor's parts
test('controls 3, the conductor: a knob\'s slot and control, the knob turn, the faders kept, the display\'s words', () => {
  assert.deepEqual(C.stepControl(1, 1), { slot: 'A', control: 'knob1' });
  assert.deepEqual(C.stepControl(1, 8), { slot: 'B', control: 'knob4' });
  assert.deepEqual(C.stepControl(2, 5), { slot: 'B', control: 'knob5' });
  assert.deepEqual(C.stepControl(3, 4), { slot: 'A', control: 'knob12' });
  for (const bad of [[0, 1], [4, 1], [1, 0], [1, 9], [1, 1.5]]) assert.equal(C.stepControl(...bad), null);
  assert.equal(C.knobTurnOf('', null), C.KNOB_TURN);
  assert.equal(C.knobTurnOf('?knobTurn=96', '40'), 96);
  assert.equal(C.knobTurnOf('', '40'), 40);
  assert.equal(C.knobTurnOf('?knobTurn=2', null), C.KNOB_TURN_MIN);
  assert.equal(C.knobTurnOf('?knobTurn=x', 'y'), C.KNOB_TURN);
  assert.equal(C.KNOB_TURN, 64, 'the proposed start: a full sweep is 64 slow steps or 16 fast ones; the user sets it by feel');
  assert.deepEqual(C.fadersFrom(JSON.stringify([0, 0.5, 1, null, 2, 'x', -1, 0.25])), [0, 0.5, 1, null, null, null, null, 0.25]);
  assert.deepEqual(C.fadersFrom('nope'), new Array(8).fill(null));
  const bySlot = { A: C.controlsFrom({ type: 'controls', slot: 'A', controls: [{ knob: 1, name: 'speed', control: 'knob1', value: 0.62 }, { knob: 2, name: 'colours', control: 'knob2', value: 'warm' }],
    faders: [{ fader: 3, name: 'crowd', control: 'fader3', value: 0.4 }] }) };
  assert.deepEqual(C.knobShow('A', 'knob1', bySlot), ['A speed', '0.62']);
  assert.deepEqual(C.knobShow('A', 'knob2', bySlot), ['A colours', 'warm']);
  assert.deepEqual(C.knobShow('A', 'knob6', bySlot), ['A knob6', 'nothing']);
  assert.deepEqual(C.knobShow('B', 'knob1', bySlot), ['B knob1', 'nothing']);
  // a scene not on the host names no controls: its row 1 knobs by their column (slot B's half in)
  const old = { B: C.controlsFrom({ type: 'controls', slot: 'B', controls: [{ knob: 5, name: 'beat' }, { knob: 6, name: 'pulse' }] }) };
  assert.deepEqual(C.knobShow('B', 'knob2', old), ['B pulse', '-']);
  assert.deepEqual(C.knobShow('B', 'knob2', old, 0.375), ['B pulse', '0.38'], 'row 1\'s position when the slot sends no value');
  assert.deepEqual(C.knobShow('A', 'knob1', bySlot, 0.1), ['A speed', '0.62'], 'the slot\'s value first');
  assert.deepEqual(C.knobShow('B', 'knob5', old), ['B knob5', 'nothing']);
  assert.deepEqual(C.faderShow(1, 127, bySlot), ['A level', '100%']);
  assert.deepEqual(C.faderShow(2, 127, bySlot, Clock.beatGain), ['A beat', '3.00x']);
  assert.deepEqual(C.faderShow(6, 0, bySlot, Clock.beatGain), ['B beat', '0.00x'], 'fully down: the beat off');
  assert.deepEqual(C.faderShow(3, 51, bySlot), ['A crowd', '0.40']);
  assert.deepEqual(C.faderShow(4, 51, bySlot), ['A fader 4', 'nothing']);
  assert.equal(C.faderShow(9, 1, bySlot), null);
  // the page wires them (the controller's onStep and knobTurn, the faders to the scenes and kept, the display)
  const html = read('clock-conductor.html');
  assert.match(html, /onSceneButton, onStep, knobTurn,/);
  assert.match(html, /publisher\.step\(k\.slot, k\.control, steps, steps \/ knobTurn\)/);
  assert.match(html, /publisher\.setFaders\(faderPos\)/);
  assert.match(html, /pageStorage\.setItem\(C\.FADERS_KEY, JSON\.stringify\(faderPos\)\)/);
  assert.match(html, /show\(C\.faderShow\(n, raw, slotControls, v => Clock\.beatGain\(v\)\)\)/);
});
