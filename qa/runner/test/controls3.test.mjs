// Controls, stage 3a (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md, "Positions", "The device's own display"): the knobs in
// relative mode, the faders on the channel, the display; the scene host's side is stage 3b. Here:
//   - the controller (experiments/midi-controller.js) against a fake MIDIAccess: the three rows switched relative on
//     connect and back on stop, the steps decoded (value - 64), row 1's position for the scenes not on the host, rows
//     2-3 to the page only (no bridge since 13 Dec), the display's name and value; nothing relative without onStep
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
    setTimeout: () => 1, clearTimeout: () => {}, ...(o.onSceneButton ? { onSceneButton: o.onSceneButton } : {}), onKnob: (n, v, all) => knobs.push([n, v, all]), ...(o.noStep ? {} : { onStep: (r, c, s) => steps.push([r, c, s]) }), knobTurn: o.knobTurn });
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

// the Resolume route was removed on 13 Dec (the stage window is the only route): rows 2-3 go to the page only
test('controls 3, rows 2-3: each step to the page only; an IAC bus gets nothing, nothing is kept for it, row 1\'s knobs untouched', async () => {
  const storage = memStore();
  const { turn, iac, steps, knobs, ctl } = await rig({ storage });
  turn(85, 66); turn(100, 60); turn(86, 63);
  assert.deepEqual(steps, [[2, 1, 2], [3, 8, -4], [2, 2, -1]]);
  assert.deepEqual(iac.sent, [], 'no bridge');
  assert.deepEqual(knobs, [], 'rows 2-3 move no row-1 knob');
  assert.deepEqual([...storage.m.keys()].filter(k => /rows23/.test(k)), [], 'no position kept for a bus');
  assert.equal('rows23' in ctl, false);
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
  assert.equal(C.KNOB_TURN, 96, 'the user, 13 Dec, at the controller: "lets do 96"');
  assert.equal(M.MAP.KNOB_TURN, C.KNOB_TURN, 'the controller and the conductor agree on the default');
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

// ---------------------------------------------------------------- review #501
test('controls 3, the display (review #501): a late refresh changes only what is showing; it never brings a touch back or covers the page\'s name', async () => {
  const a = access(), { ctl, dev, advance } = await rig({ access: a, onSceneButton: () => {} });
  const text = () => dev.sent.filter(b => b[0] === 0xF0 && b[6] === 0x06).map(b => String.fromCharCode(...b.slice(9, -1)));
  const button = (cc, v) => a.inputs.get('in-daw').onmidimessage({ data: [0xB0, cc, v], timeStamp: 1 });   // ch1: the buttons
  ctl.show('A speed', '0.50'); advance(1000);
  dev.sent.length = 0; ctl.show('A speed', '0.62', true); ctl.tick();
  assert.deepEqual(text(), ['A speed', '0.62'], 'new words for the show that is on');
  dev.sent.length = 0; advance(M.MAP.SHOW_MS - 900); ctl.tick();
  assert.match(text()[0], /BPM/, 'the refresh did not make it longer');
  dev.sent.length = 0; ctl.show('A speed', '0.70', true); ctl.tick();
  assert.ok(!text().includes('A speed'), 'nothing showing: a refresh shows nothing');
  ctl.show('A speed', '0.70'); button(107, 127); button(107, 0);   // Page down while a knob shows
  dev.sent.length = 0; ctl.show('A speed', '0.72', true); ctl.tick();
  assert.deepEqual(text(), ['SCENE PAGE', 'A 1-4  B 5-8'], 'the page\'s name stays');
  const page = read('clock-conductor.html');
  for (const f of ['onFader', 'onSlot', 'onSceneButton']) assert.match(page.slice(page.indexOf(`function ${f}(`)).split('\n}')[0], /touched = null/, `${f} lets go of the touched knob`);
  assert.match(page, /show\(C\.knobShow\([^\n]*, true\)/, 'the slot\'s report refreshes, it does not touch');
});

test('controls 3, over conduct-serve (review #501): a scene that hears the channel and the relay applies each step once; faders keep their order; a page that joins gets the faders', () => {
  return import('../../beat-relay.mjs').then(R => {
    const Link = require('../../../experiments/shared-link.js'), Lib = require('../../../experiments/relay-lib.js');
    const relay = R.createRelay({ pingMs: 0 }), sockets = [];
    class WS { constructor() { this.readyState = 0; sockets.push(this); } open() { this.readyState = 1; if (this.onopen) this.onopen({}); }
      recv(m) { if (this.onmessage) this.onmessage({ data: typeof m === 'string' ? m : JSON.stringify(m) }); } close() { this.readyState = 3; } }
    const chan = () => ({ peer: null, onmessage: null, postMessage(m) { if (this.peer && this.peer.onmessage) this.peer.onmessage({ data: JSON.parse(JSON.stringify(m)) }); }, close() {} });
    const pubCh = chan(), sceneCh = chan(); pubCh.peer = sceneCh;
    const opts = { WebSocket: WS, url: 'ws://relay', now: () => 1e6, setTimeout: () => 0, clearTimeout: () => {}, measureConductor: false };
    const pubLink = Link.create({ channel: pubCh, ...opts }), sceneLink = Link.create({ channel: sceneCh, ...opts });
    const [ps, ss] = sockets, held = [];
    let hold = false;
    ps.send = text => { const out = relay.pass(text, ans => ps.recv(ans)); if (out) { if (hold) held.push(out); else ss.recv(out); } };
    ss.send = text => { relay.pass(text, ans => ss.recv(ans)); };
    ps.open(); ss.open();
    const got = [];
    sceneLink.onmessage = e => got.push(e.data);
    let t = 100;
    const pub = Clock.publish({ jumps: [] }, { post: m => pubLink.postMessage(m), timers: false, epochNow: () => t });
    pub.step('A', 'knob2', 3, 3 / 64); pub.step('A', 'knob2', 3, 3 / 64);
    assert.equal(got.filter(m => m.type === 'step').length, 2, 'two turns, two steps, not four');
    assert.deepEqual(Lib.COMMAND_TYPES, R.COMMAND_TYPES, 'the page and the relay agree on the commands');
    assert.ok(Link.MONO_TYPES.includes('faders'));
    // the socket's copy of an older faders message comes after the channel's newer one: dropped
    const f8 = v => [null, v, null, null, null, null, null, null];
    hold = true; pub.setFaders(f8(0.2));
    hold = false; t = 200; pub.setFaders(f8(0.8));
    for (const m of held.splice(0)) ss.recv(m);
    const last = got.filter(m => m.type === 'faders').pop();
    assert.ok(last && last.faders[1] === 0.8, `the newest position stays: ${JSON.stringify(last && last.faders)}`);
    // a page that joins now gets the faders in the late state
    const late = []; relay.pass(JSON.stringify({ type: 'resync', v: 1 }), m => late.push(typeof m === 'string' ? JSON.parse(m) : m));
    assert.ok(late.some(m => m.type === 'faders' && m.late && m.faders[1] === 0.8), 'faders in the late state');
  });
});

test('controls 3, the display (13 Dec, tried at the controller): each control\'s own pop-up off while the conductor runs, back on stop', async () => {
  const SX = 'f0 00 20 29 02 15';
  const cfg = (t, c) => `${SX} 04 ${t} ${c} f7`;
  const has = (dev, h) => dev.sent.some(b => hex(b) === h);
  const targets = Array.from({ length: 0x24 - 0x05 + 1 }, (_, i) => (0x05 + i).toString(16).padStart(2, '0'));
  assert.equal(targets.length, 32, '8 faders and 24 knobs');
  const { ctl, dev, advance } = await rig();
  for (const t of targets) assert.ok(has(dev, cfg(t, '01')), `on connect: ${t} arrangement 1, no auto-show`);
  ctl.show('A glint', '0.98'); dev.sent.length = 0; advance(300); ctl.tick();
  assert.ok(has(dev, `${SX} 06 35 00 ${hex([...'A glint'].map(c => c.charCodeAt(0)))} f7`), 'the words on 35h, as before');
  dev.sent.length = 0; ctl.stop();
  const idx = targets.map(t => dev.sent.findIndex(b => hex(b) === cfg(t, '64')));
  assert.ok(idx.every(i => i >= 0), 'on stop: each control\'s pop-up back (64h)');
  assert.ok(dev.sent.findIndex(b => hex(b) === hex(M.MAP.DAW_OFF)) > Math.max(...idx), 'before DAW mode off');
  // a page that takes no steps (the beat page's proof, other pages) leaves the controls' displays alone
  const plain = await rig({ noStep: true });
  plain.ctl.stop();
  assert.ok(!plain.dev.sent.some(b => b[6] === 0x04 && b[7] >= 0x05 && b[7] <= 0x24));
});
