// Controls, stage 2 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md, "Stages", 2, and "Checks"): actions and switches on the
// controller. The lower row's two pages (experiments/midi-controller.js), the button message on the shared clock's
// channel (clock.js publish button(), clock.onButton), the buttons in the scene's page (experiments/host/map.js
// createButtons, scene-host.js), the slot's and the conductor's button list, the lights and the monitor's marks.
//   - the pages: the beat page byte for byte as main (a recorded run, controls2-beat-run.mjs); the scene page sends no
//     hand fix; a page change releases a held button; the page survives a reload; the lights and the display
//   - the kinds: a choice on a button steps and wraps; a switch survives a scene reload; a hold turns off at the release
//     and when the scene is switched away while held; a held action gets its release when the scene is switched away
//   - the mapping: the layout with no map, a map that overrides, an unknown name reported once and ignored, slot B's half
//   - the set walk: every map names only what its scene declares; every hosted scene's actions are reachable from the
//     controller, per scene, with no key and no focus on the stage
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { recordBeatRun, pageButtonBytes } from './controls2-beat-run.mjs';
import { resolveMap, createButtons, createPublisher, suggested, BUTTONS, BLINK_MS } from '../../../experiments/host/map.js';
import { adapterFor, checkAdapter } from '../../../experiments/host/adapters.js';
import { bootHost } from '../../../experiments/scene-host.js';
import * as C from '../../../experiments/conductor.mjs';
import * as R from '../../beat-relay.mjs';

const require = createRequire(import.meta.url);
const M = require('../../../experiments/midi-controller.js');
const Clock = require('../../../experiments/clock.js');
const SetLib = require('../../../experiments/set.js');
const SlotLib = require('../../../experiments/slot.js');
const MonitorLib = require('../../../experiments/stage-monitor.js');
const Link = require('../../../experiments/shared-link.js');
const Lib = require('../../../experiments/relay-lib.js');
const read = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
const SET = JSON.parse(read('../../../experiments/set.json'));
const MAIN_RUN = JSON.parse(read('./fixtures/controls2/beat-page-main.json'));
// every hosted entry, Flow Lab's three too since its brief's stage 6 (docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md)
const hosted = SET.scenes.filter(s => s.page === 'scene.html');
// an action a scene declares for the monitor and its key only, on no controller button by its layout (Flow Lab's 🎲, X:
// the four buttons are splat, clear, palette and recipe, the brief's table)
const OFF_BUTTON = { '13-flow-lab': ['randomise'] };
globalThis.Dive = require('../../../experiments/16-dive.js');   // Hodge's module reads window.Dive (16-dive.js)
const MODS = {};
for (const e of hosted) MODS[e.query.s] = await import(`../../../experiments/${e.query.s}.mjs`);
const adapterOf = s => adapterFor(s) || MODS[s].HOST;

// ---------------------------------------------------------------- the controller's pages
function port(name) { return { name, state: 'connected', onmidimessage: null, sent: [], send(b, at) { this.sent.push([[...b], at]); } }; }
async function rig({ storage = null, sysex = true, paging = true } = {}) {
  const a = { sysexEnabled: sysex, inputs: new Map([['i', port('LCXL3 1 DAW Out')]]), outputs: new Map([['o', port('LCXL3 1 DAW In')]]), onstatechange: null };
  const timers = [], presses = [];
  let now = 1000;
  const clock = { playing: true, trackerState: { state: 'locked' }, fixes: [], live: { b0: 10.1, t0: 1000 }, r: { bpm: 120, confidence: 0.9 },
    read() { const beats = this.live.b0 + (now - this.live.t0) * this.r.bpm / 60000; return { ...this.r, beats, phase: beats - Math.floor(beats) }; },
    fix(kind) { this.fixes.push(kind); return {}; } };
  const ctl = M.create({ clock, navigator: { requestMIDIAccess: async () => a }, perfNow: () => now, storage,
    onSceneButton: paging ? (n, down) => presses.push([n, down]) : undefined,
    setInterval: () => 1, clearInterval: () => {}, setTimeout: (f, ms) => { timers.push({ f, at: now + ms }); return timers.length; }, clearTimeout: h => { timers[h - 1] = null; } });
  await ctl.start();
  const out = a.outputs.get('o');
  const msg = (cc, v) => a.inputs.get('i').onmidimessage({ data: [0xB0, cc, v], timeStamp: now });
  const step = ms => { now += ms; for (const t of timers) if (t && t.at <= now) { timers[timers.indexOf(t)] = null; t.f(); } ctl.tick(); };
  const run = ms => { for (const end = now + ms; now < end;) step(50); };
  const hex = () => out.sent.map(([b]) => b.map(x => x.toString(16).padStart(2, '0')).join(' '));
  return { ctl, clock, out, msg, run, jump: step, presses, hex, clear: () => { out.sent.length = 0; } };
}
const memory = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };

test('controls 2, pages: the beat page is main\'s, byte for byte to the device (a recorded run of presses, LEDs, display)', async () => {
  // a page that does not take scene buttons (no onSceneButton) does not page: every byte is main's
  const plain = await recordBeatRun(M);
  assert.deepEqual(plain.log, MAIN_RUN.log, 'no paging: the same bytes, the same timestamps');
  assert.deepEqual(plain.fixes, MAIN_RUN.fixes.map(f => f.map(x => (x === null ? undefined : x))));
  // the conductor's controller (it pages), never leaving the beat page: main's bytes, plus only the two page buttons' LEDs
  const paging = await recordBeatRun(M, { paging: true });
  assert.deepEqual(paging.log.filter(l => !pageButtonBytes(l)), MAIN_RUN.log);
  assert.ok(paging.log.filter(pageButtonBytes).length > 0, 'the page-up button is lit');
  assert.ok(paging.log.filter(pageButtonBytes).every(l => /^b0 6a 03|^b0 6[ab] 00/.test(l)), 'page up lit white (palette 3), page down dark, both dark at stop');
  assert.deepEqual(paging.scenePresses, [], 'no scene button on the beat page');
  assert.deepEqual(paging.fixes, plain.fixes, 'the same hand fixes');
  assert.ok(MAIN_RUN.log.length > 200 && MAIN_RUN.fixes.some(f => f[0] === 'restart'), 'the run is not empty: restart fired');
});

test('controls 2, pages: Page down is the scene page: lower buttons go to the scenes, never a hand fix; Page up goes back', async () => {
  const R = await rig();
  assert.equal(R.ctl.page, 'beat', 'the beat page at start');
  R.msg(107, 127); R.msg(107, 0);
  assert.equal(R.ctl.page, 'scene');
  for (let cc = 45; cc <= 52; cc++) { R.msg(cc, 127); R.run(100); R.msg(cc, 0); }
  R.run(1500);
  assert.deepEqual(R.clock.fixes, [], 'the scene page sends no hand fix (restart held too)');
  assert.deepEqual(R.presses, [1, 2, 3, 4, 5, 6, 7, 8].flatMap(n => [[n, true], [n, false]]), 'each press and release, buttons 1-8');
  R.msg(45, 127); R.msg(45, 127); R.msg(45, 0); R.msg(45, 0);
  assert.deepEqual(R.presses.slice(-2), [[1, true], [1, false]], 'a second press of a held button, or a stray release, is not sent');
  R.msg(106, 127);
  assert.equal(R.ctl.page, 'beat');
  R.msg(46, 127); R.msg(46, 0);
  assert.deepEqual(R.clock.fixes, ['flip'], 'the beat page: the hand fixes again');
  // the page buttons do nothing on a page that does not page
  const P = await rig({ paging: false });
  P.msg(107, 127); P.msg(45, 127);
  assert.equal(P.ctl.page, 'beat'); assert.deepEqual(P.clock.fixes, ['tap']);
});

test('controls 2, pages: a page change releases a held button (a scene button gets its release; a restart being held is dropped)', async () => {
  const R = await rig();
  R.msg(107, 127);
  R.msg(46, 127);   // scene button 2 held
  R.msg(106, 127);
  assert.deepEqual(R.presses, [[2, true], [2, false]], 'released at the page change');
  R.msg(46, 0);
  assert.deepEqual(R.clock.fixes, [], 'its release on the beat page fixes nothing');
  assert.deepEqual(R.presses.length, 2, 'and is not sent again');
  R.msg(52, 127); R.run(500);   // restart held on the beat page ...
  R.msg(107, 127); R.run(1500);   // ... and the page changes before its second
  assert.deepEqual(R.clock.fixes, [], 'the held restart is dropped');
  R.msg(52, 0);
  assert.deepEqual(R.presses.length, 2, 'its release on the scene page is not a scene release');
});

test('controls 2, pages: the page survives a reload (storage); the page button lit; the display names the page for a moment', async () => {
  const store = memory();
  const R = await rig({ storage: store });
  R.run(300); R.clear();
  R.msg(107, 127); R.run(100);
  assert.equal(store.getItem(M.MAP.PAGE_KEY), 'scene');
  const lines = R.hex();
  assert.ok(lines.includes('b0 6b 03') && lines.includes('b0 6a 00'), 'page down lit, page up dark');
  const text = s => [...s].map(c => c.charCodeAt(0).toString(16).padStart(2, '0')).join(' ');
  assert.ok(lines.some(l => l.includes(text('SCENE PAGE'))), 'the display names the page');
  R.run(2000); R.clear(); R.run(300);
  assert.ok(!R.hex().some(l => l.includes(text('SCENE PAGE'))), 'only for a moment');
  // a reload: a new controller on the same storage starts on the scene page
  const again = await rig({ storage: store });
  assert.equal(again.ctl.page, 'scene');
  again.run(100);
  assert.ok(again.hex().includes('b0 6b 03'));
  again.msg(45, 127);
  assert.deepEqual(again.presses, [[1, true]]);
  // no storage, or a stored page that is not one: the beat page
  store.setItem(M.MAP.PAGE_KEY, 'x');
  assert.equal((await rig({ storage: store })).ctl.page, 'beat');
});

test('controls 2, lights: on the scene page a button with something on it is dim in its slot\'s colour, full while its switch is on, dark with nothing', async () => {
  const bySlot = { A: { controls: [], buttons: [{ button: 1, name: 'nextShape', kind: 'action', on: false }, { button: 2, name: 'diveIn', kind: 'switch', on: true }, { button: 6, name: 'wrong slot' }] },
    B: { controls: [], buttons: [{ button: 5, name: 'burst', kind: 'action', on: false }] } };
  assert.deepEqual(M.buttonLights(bySlot), [{ slot: 'A', on: false }, { slot: 'A', on: true }, null, null, { slot: 'B', on: false }, null, null, null]);
  const rgb = (cc, r, g, b) => [0xF0, 0x00, 0x20, 0x29, 0x02, 0x15, 0x01, 0x53, cc, r, g, b, 0xF7];
  assert.deepEqual(M.buttonLed(45, { slot: 'A', on: false }, true), rgb(45, 0, 6, 32), 'dim blue');
  assert.deepEqual(M.buttonLed(46, { slot: 'A', on: true }, true), rgb(46, 0, 24, 127), 'full blue');
  assert.deepEqual(M.buttonLed(49, { slot: 'B', on: false }, true), rgb(49, 32, 10, 0), 'dim orange');
  assert.deepEqual(M.buttonLed(47, null, true), rgb(47, 0, 0, 0), 'dark');
  assert.deepEqual([M.buttonLed(45, { slot: 'A' }, false), M.buttonLed(49, { slot: 'B' }, false), M.buttonLed(46, { slot: 'A', on: true }, false), M.buttonLed(47, null, false)],
    [[0xB0, 45, 45], [0xB0, 49, 9], [0xB0, 46, 3], [0xB0, 47, 0]], 'without SysEx: the palette');
  const R = await rig();
  R.ctl.setControls(bySlot);
  R.run(200); R.jump(600); R.clear();   // a slow tick (a covered window): the beat flashes are booked up to 1.1 s ahead
  R.msg(107, 127); R.run(100);
  const sent = R.out.sent.map(([b]) => b);
  for (const [cc, light] of [[45, bySlot.A.buttons[0]], [46, { slot: 'A', on: true }], [47, null], [49, { slot: 'B' }], [52, null]])
    assert.ok(sent.some(b => b.join() === M.buttonLed(cc, light && { slot: light.slot || 'A', on: !!light.on }, true).join()), `cc ${cc}`);
  // the tap button's colour goes out again after the beat flashes booked ahead, so a booked flash cannot leave it green
  assert.ok(R.out.sent.some(([b, at]) => b[8] === 45 && at !== undefined), 'the tap button again, after the booked flashes');
  // a switch turned off: that button goes dim; nothing else is sent again
  R.clear(); bySlot.A.buttons[1].on = false; R.ctl.setControls(bySlot); R.run(100);
  assert.deepEqual(R.out.sent.filter(([b]) => b[0] === 0xF0 && b[7] === 0x53 && b[8] >= 45).map(([b]) => b), [M.buttonLed(46, { slot: 'A', on: false }, true)]);
  // back to the beat page: the scene lights go dark and the beat page's own come back (the tap button flashes again)
  R.clear(); R.msg(106, 127); R.run(600);
  const back = R.hex();
  assert.ok(back.includes('f0 00 20 29 02 15 01 53 2d 00 00 00 f7') && back.includes('b0 2e 00'), 'scene light off, then the beat page\'s off');
  assert.ok(R.out.sent.some(([b, at]) => b[0] === 0xB0 && b[1] === 45 && b[2] === 21 && at !== undefined), 'the tap button\'s beat flashes booked again');
});

// ---------------------------------------------------------------- the button message on the shared clock's channel
test('controls 2, the message: the conductor sends { type: "button", slot, n, down }; a scene\'s clock hands it to onButton', () => {
  const posted = [];
  const pub = Clock.publish({ jumps: [] }, { post: m => posted.push(m), timers: false, epochNow: () => 5 });
  assert.deepEqual(pub.button('B', 3, true), { type: 'button', v: 1, t: 5, slot: 'B', n: 3, down: true });
  assert.equal(pub.button('C', 1, true), null); assert.equal(pub.button('A', 5, true), null); assert.equal(pub.button('A', 0, false), null);
  assert.equal(posted.length, 1); assert.equal(pub.buttons, 1);
  // the conductor's numbering: lower button n -> the slot and its own 1-4
  assert.deepEqual([1, 4, 5, 8].map(C.sceneButton), [{ slot: 'A', n: 1 }, { slot: 'A', n: 4 }, { slot: 'B', n: 1 }, { slot: 'B', n: 4 }]);
  assert.equal(C.sceneButton(9), null);
  // the receiver: a scene clock on ?clock=shared hands it on (before Play too); without onButton it is ignored
  const clock = Clock.create({ source: 'shared', settings: { bpm: 120, bpb: 4, muted: true }, timers: false, sharedFeed: true, keys: false, badge: false });
  const got = [];
  clock.sharedMessage(posted[0]);
  clock.onButton = m => got.push(m);
  clock.sharedMessage(posted[0]);
  assert.deepEqual(got, [posted[0]]);
  assert.equal(clock.sharedState.msgs, 0, 'not a clock message');
  // the controls message keeps the buttons (the conductor's lights)
  const c = C.controlsFrom({ type: 'controls', slot: 'B', controls: [{ knob: 5, name: 'beat' }], buttons: [{ button: 5, name: 'burst', kind: 'action', on: false }, { button: 9, name: 'x' }, { button: 6, name: 'lights', kind: 'switch', on: true }] });
  assert.deepEqual(c.buttons, [{ button: 5, name: 'burst', kind: 'action', on: false }, { button: 6, name: 'lights', kind: 'switch', on: true }]);
  assert.deepEqual(C.controlsFrom({ type: 'controls', slot: 'A', controls: [] }).buttons, [], 'a slot from before stage 2: no buttons');
});

test('controls 2, the message over conduct-serve: a scene that hears both the channel and the relay applies each press once (review #495)', () => {
  // the conductor's link sends every message on the channel and the socket; a Chrome window hears both copies
  const relay = R.createRelay({ pingMs: 0 }), sockets = [];
  class WS { constructor() { this.readyState = 0; sockets.push(this); } open() { this.readyState = 1; if (this.onopen) this.onopen({}); }
    recv(m) { if (this.onmessage) this.onmessage({ data: typeof m === 'string' ? m : JSON.stringify(m) }); } close() { this.readyState = 3; } }
  const chan = () => ({ peer: null, onmessage: null, postMessage(m) { if (this.peer && this.peer.onmessage) this.peer.onmessage({ data: JSON.parse(JSON.stringify(m)) }); }, close() {} });
  const pubCh = chan(), sceneCh = chan(); pubCh.peer = sceneCh;
  const opts = { WebSocket: WS, url: 'ws://relay', now: () => 1e6, setTimeout: () => 0, clearTimeout: () => {}, measureConductor: false };
  const pubLink = Link.create({ channel: pubCh, ...opts }), sceneLink = Link.create({ channel: sceneCh, ...opts });
  const [ps, ss] = sockets;
  ps.send = text => { const out = relay.pass(text, ans => ps.recv(ans)); if (out) ss.recv(out); };
  ss.send = text => { relay.pass(text, ans => ss.recv(ans)); };
  ps.open(); ss.open();
  const P = page();
  sceneLink.onmessage = e => P.b.message(e.data);
  let t = 0;
  const pub = Clock.publish({ jumps: [] }, { post: m => pubLink.postMessage(m), timers: false, epochNow: () => ++t });
  pub.button('A', 3, true); pub.button('A', 3, false);   // the lights switch: one tap
  pub.button('A', 1, true); pub.button('A', 1, false);   // the burst action: one tap
  assert.equal(P.value('lights').value, true, 'one tap: on, not flipped back off by the socket\'s copy');
  assert.deepEqual(P.calls.filter(c => c[0] === 'press' && c[1] === 1).length, 1, 'the action fires once');
  assert.equal(sceneLink.state.dropped.repeat, 4, 'each of the four messages came twice and passed once');
  assert.deepEqual(Lib.COMMAND_TYPES, R.COMMAND_TYPES, 'the page and the relay agree on the commands');
});

// ---------------------------------------------------------------- the kinds, in the scene's page
const MOD = {
  TRIGGERS: [{ name: 'burst' }, { name: 'freeze' }, { name: 'lights' }],
  CONTROLS: [
    { name: 'beat', label: 'beat', kind: 'range', default: 0.5 },
    { name: 'burst', label: 'burst', kind: 'action' },
    { name: 'freeze', label: 'freeze', kind: 'switch', default: false, hold: true },
    { name: 'lights', label: 'lights', kind: 'switch', default: false },
    { name: 'colours', label: 'colours', kind: 'choice', values: [0.5, 1, 2], default: 1 },
  ],
};
function page({ search = '?map=', slot = null, store = memory(), adapter = {}, params = {}, mod = MOD } = {}) {
  const calls = [], said = [];
  let t = 0;
  const resolved = resolveMap({ search, mod, adapter, slot, report: m => said.push(m) });
  const ctl = { pressTrigger: (i, h, via) => calls.push(['press', i, via]), releaseTrigger: (i, via) => calls.push(['release', i, via]) };
  const b = createButtons({ resolved, mod, adapter, ctl, scene: {}, params, slot, store, key: `k.${slot}`, now: () => t, changed: () => calls.push(['changed']) });
  const press = (n, down, s = slot || 'A') => b.message({ type: 'button', v: 1, slot: s, n, down });
  return { b, calls, said, resolved, store, press, tick: ms => { t += ms; }, value: name => b.view().find(x => x.name === name) };
}

test('controls 2, kinds: an action presses its trigger at the press and releases it at the release, as the keys do', () => {
  const P = page({ search: '?map=button1.burst' });
  P.press(1, true); P.press(1, false);
  assert.deepEqual(P.calls, [['press', 1, 'controller'], ['changed'], ['release', 1, 'controller'], ['changed']]);
  assert.equal(P.press(4, true), false, 'a button with nothing on it does nothing');
  assert.equal(P.press(1, true, 'B'), false, 'another slot\'s button is not this page\'s');
  // the monitor's blink: lit while held and BLINK_MS after the press
  P.press(1, true); assert.equal(P.value('burst').lit, true);
  P.press(1, false); P.tick(BLINK_MS - 1); assert.equal(P.value('burst').lit, true);
  P.tick(2); assert.equal(P.value('burst').lit, false);
});

test('controls 2, kinds: a choice on a button steps on each press and wraps; it is told to the scene through the adapter', () => {
  const told = [];
  const P = page({ search: '?map=button3.colours', adapter: { set: (name, v) => { told.push([name, v]); return true; } } });
  assert.equal(P.value('colours').value, 1, 'its default');
  for (let i = 0; i < 4; i++) { P.press(3, true); P.press(3, false); }
  assert.deepEqual(told.map(x => x[1]), [2, 0.5, 1, 2], 'the next value each press, wrapping; the release does nothing');
  assert.deepEqual(MonitorLib.buttonRows({ buttons: P.b.view() }).find(r => r.name === 'colours').mark, '2', 'the monitor shows the value');
});

test('controls 2, kinds: a switch flips on each press, and a reloaded scene gets it back (kept in the slot window\'s session)', () => {
  const store = memory(), told = [];
  const adapter = { set: (name, v) => { told.push([name, v]); return name === 'lights'; } };
  const P = page({ store, adapter, slot: 'B' });
  assert.equal(P.resolved.list.find(x => x.name === 'lights').control, 'button3', 'no map: actions and switches fill buttons 1-4 in order');
  P.press(3, true); P.press(3, false);
  assert.deepEqual(told, [['lights', true]]); assert.equal(P.value('lights').value, true); assert.equal(P.value('lights').lit, true);
  // the scene reloads (a new page in the same slot window): it starts with off, the host tells it on again, once
  const Q = page({ store, adapter, slot: 'B' });
  assert.equal(Q.value('lights').value, true);
  told.length = 0; Q.b.restore();
  assert.deepEqual(told, [['lights', true]]);
  Q.press(3, true);
  assert.deepEqual(told.slice(-1), [['lights', false]]);
  const R = page({ store, adapter, slot: 'B' });
  told.length = 0; R.b.restore();
  assert.deepEqual(told, [], 'off is how it starts: nothing to tell');
  // the scene's own start (Lenia's ?lights=1 in the set) counts as how it starts; another slot keeps its own
  const L = page({ store: memory(), adapter, params: { lights: true } });
  assert.equal(L.value('lights').value, true);
  // a switch with no adapter.set and a trigger: press for on, release for off
  const T = page({ store: memory() });
  T.press(3, true);
  assert.deepEqual(T.calls[0], ['press', 3, 'controller']);
  T.press(3, false); T.press(3, true);
  assert.deepEqual(T.calls.filter(c => c[0] !== 'changed'), [['press', 3, 'controller'], ['release', 3, 'controller']]);
});

test('controls 2, kinds: a hold is on while the button is down, off at the release and when the scene is switched away while held', () => {
  const P = page();
  P.press(2, true);
  assert.equal(P.value('freeze').value, true);
  P.press(2, false);
  assert.equal(P.value('freeze').value, false);
  assert.deepEqual(P.calls.filter(c => c[0] !== 'changed'), [['press', 2, 'controller'], ['release', 2, 'controller']]);
  P.press(2, true);
  P.b.releaseAll();   // the page goes away (pagehide, dispose)
  assert.equal(P.value('freeze').value, false);
  assert.deepEqual(P.calls.filter(c => c[0] !== 'changed').slice(-1), [['release', 2, 'controller']]);
  assert.equal(P.store.getItem('k.null'), null, 'a hold is never kept');
  const again = page({ store: P.store });
  assert.equal(again.value('freeze').value, false);
});

test('controls 2, kinds: a held action gets its release when the scene is switched away while it is held', () => {
  const P = page();
  P.press(1, true);
  P.b.releaseAll();
  assert.deepEqual(P.calls.filter(c => c[0] !== 'changed'), [['press', 1, 'controller'], ['release', 1, 'controller']]);
  P.press(1, false);
  assert.equal(P.calls.filter(c => c[0] === 'release').length, 1, 'the late release from the controller is not sent twice');
});

// ---------------------------------------------------------------- the mapping
test('controls 2, mapping: no map: actions and switches on buttons 1-4 in declaration order; a map overrides; an unknown name once; slot B\'s half', () => {
  assert.deepEqual(BUTTONS, ['button1', 'button2', 'button3', 'button4']);
  const s = suggested(MOD.CONTROLS);
  assert.deepEqual([s.button1, s.button2, s.button3, s.button4], ['burst', 'freeze', 'lights', null], 'a choice only by the map');
  const P = page({ search: '?map=button1.colours_button4.burst_button2.-' });
  assert.deepEqual(P.resolved.list.filter(x => x.button).map(x => [x.control, x.name]), [['button4', 'burst'], ['button3', 'lights'], ['button1', 'colours']]);
  const U = page({ search: '?map=button2.nope_button3.beat_button1.burst_button1.lights' });
  assert.equal(U.said.filter(m => m.includes('"nope"')).length, 1);
  assert.match(U.said.find(m => m.includes('nope')), /declares no such control; ignored/);
  assert.match(U.said.find(m => m.includes('beat')), /is a range; a button takes an action, a switch or a choice/);
  assert.match(U.said.find(m => m.includes('button1 twice')), /the first line holds/);
  assert.deepEqual(U.resolved.list.filter(x => x.button).map(x => [x.control, x.name]), [['button1', 'burst'], ['button2', 'freeze'], ['button3', 'lights']], 'the refused lines change nothing');
  const B = page({ slot: 'B' });
  assert.deepEqual(B.resolved.list.filter(x => x.button).map(x => [x.control, x.button]), [['button1', 5], ['button2', 6], ['button3', 7]], 'slot B: buttons 5-7 on the device');
  assert.equal(B.press(1, true, 'A'), false); assert.equal(B.press(1, true, 'B'), true);
  // the published list (the monitor's, the slot's to the conductor)
  const win = {}, pub = createPublisher({ win, resolved: B.resolved, name: 'x', slot: 'B', buttons: B.b.view });
  assert.deepEqual(win.__controls.buttons.map(x => [x.control, x.button, x.kind, x.lit]), [['button1', 5, 'action', true], ['button2', 6, 'switch', false], ['button3', 7, 'switch', false]]);
  pub.now(); assert.equal(win.__controls.seq, 1, 'published at once on a press');
  // set.js: a map may name buttons now
  assert.deepEqual(SetLib.validate({ version: 1, scenes: [{ page: 'scene.html', query: { s: '26-lattice-gas' }, map: { button1: 'freeze', button4: null } }] }), []);
  assert.match(SetLib.validate({ version: 1, scenes: [{ page: 'scene.html', query: { s: '26-lattice-gas' }, map: { button5: 'freeze' } }] })[0], /a map names knob1-knob12, fader2-fader4, button1-button4 and pad/);
  // CONTROLS: hold on an off switch only; trigger names a TRIGGERS entry of an action or switch
  const bad = d => resolveMap({ search: '?map=knob2.x', mod: { CONTROLS: [MOD.CONTROLS[0], d] }, report: () => {} }).problems[0] || '';
  assert.match(bad({ name: 'x', label: 'x', kind: 'action', hold: true }), /hold: true, on a switch that is off by default/);
  assert.match(bad({ name: 'x', label: 'x', kind: 'range', default: 0, trigger: 'y' }), /trigger: the TRIGGERS name/);
  assert.equal(checkAdapter({ ...adapterOf('06-lenia-effects'), set: 1 }), 'HOST.set must be a function when given');
});

// ---------------------------------------------------------------- the set walk
// the buttons each hosted scene gets with its set entry (no entry maps a button: every layout is the scene's own)
const LAYOUT = {
  '16-hodge-kaleidoscope': ['nextShape', 'diveIn'],
  '06-lenia-effects': ['lights', 'reset', 'clear'],
  '16-neon-lines': ['next', 'drop', 'mirror', 'flare'],
  '28-aurora': ['ripple', 'surge'],
  '18-little-bang-2': ['crossing', 'flare'],
  '29-neon-tunnel': ['recentre', 'shape', 'colours'],
  '26-lattice-gas': ['burst', 'bigBurst', 'freeze', 'scatter'],
  '30-glyph-rain': ['break', 'charset'],
  '32-crab-walk': ['turn', 'wave', 'everybody'],
  '31-gauge-lattice': ['front', 'pair'],
  '34-octopus-boots': ['bit', 'nextOutfit'],
  '33-sushi-factory': ['order', 'menu'],
  '13-flow-lab': ['splat', 'clear', 'palette', 'nextRecipe'],
  '58-new-year-snow': ['midnight', 'firework', 'puff'],
  '52-falling-leaves': ['whirl', 'puff'],
  '53-cyber-leaves': ['whirl', 'puff', 'glitchNow'],
  '47-tiger-leaves': ['tigerNow', 'eyesOpen', 'part'],
};
const entrySearch = (entry, slot) => new URL(SetLib.buildUrl(SET, entry, slot ? SlotLib.slotKnobs(SET, entry, slot) : undefined), 'http://x/').search;

test('controls 2, the set walk: every map names only what its scene declares, of a kind its control takes; each scene\'s buttons', () => {
  assert.deepEqual(SetLib.validate(SET), []);
  assert.deepEqual(Object.keys(LAYOUT).sort(), [...new Set(hosted.map(e => e.query.s))].sort(), 'every hosted scene is in the table');
  for (const e of hosted) {
    const s = e.query.s, C2 = MODS[s].CONTROLS;
    for (const [k, v] of Object.entries(e.map || {})) {
      if (v === null) continue;
      if (k === 'pad') { assert.ok((MODS[s].GESTURES || []).some(g => g.name === v), `${e.name}: pad -> ${v} is a declared gesture`); continue; }
      const kind = C2.find(c => c.name === v)?.kind;
      assert.ok(k.startsWith('button') ? ['action', 'switch', 'choice'].includes(kind) : kind === 'range', `${e.name}: ${k} -> ${v} (${kind})`);
    }
    const r = resolveMap({ search: entrySearch(e, 'A'), mod: MODS[s], adapter: adapterOf(s), slot: 'A', report: m => assert.fail(`${e.name}: ${m}`) });
    assert.deepEqual(r.list.filter(x => x.button).sort((a, b) => a.button - b.button).map(x => x.name), LAYOUT[s], `${e.name}: buttons 1-4`);
  }
});

test('controls 2, the set walk: every hosted scene\'s actions are reachable from the controller, per scene, with no key and no focus on the stage', () => {
  const lines = [];
  for (const e of hosted) {
    const s = e.query.s, mod = MODS[s];
    for (const slot of ['A', 'B']) {
      const r = resolveMap({ search: entrySearch(e, slot), mod, adapter: adapterOf(s), slot, report: m => assert.fail(m) });
      const calls = [], ctl = { pressTrigger: i => calls.push(['press', i]), releaseTrigger: i => calls.push(['release', i]) };
      // adapter.set stays out of it here: an action never goes through it; the switches are proved below
      const b = createButtons({ resolved: r, mod, adapter: {}, ctl, scene: {}, slot, now: () => 0 });
      for (const c of mod.CONTROLS.filter(x => x.kind === 'action')) {
        const x = r.list.find(y => y.name === c.name);
        if ((OFF_BUTTON[s] || []).includes(c.name)) { assert.ok(x && !x.button, `${e.name}: ${c.name} on no button, as its layout says`); continue; }
        assert.ok(x && x.button, `${e.name} slot ${slot}: action ${c.name} is on a button`);
        assert.equal(x.button, Number(x.control.slice(6)) + (slot === 'B' ? 4 : 0));
        // the conductor's message for that device button, as the controller's scene page sends it
        const n = x.button, to = C.sceneButton(n);
        calls.length = 0;
        assert.equal(b.message({ type: 'button', v: 1, ...to, down: true }), true);
        assert.equal(b.message({ type: 'button', v: 1, ...to, down: false }), true);
        const i = calls[0][1];
        assert.equal(mod.TRIGGERS[i - 1].name, c.trigger || c.name, `${e.name}: ${c.name} presses its own trigger`);
        assert.deepEqual(calls, [['press', i], ['release', i]]);
        if (slot === 'A') lines.push(`${e.name}: button ${n} ${c.name} -> trigger ${i} (key ${mod.TRIGGERS[i - 1].key || '-'})`);
      }
    }
  }
  console.log('# ' + lines.join('\n# '));
});

// ---------------------------------------------------------------- the whole path, in the scene host
function fakeWin(search, parentSlot) {
  let T = 1000;
  const listeners = {}, events = [], session = memory();
  const win = { performance: { now: () => T }, location: { search, href: 'http://x/scene.html' + search }, devicePixelRatio: 1, console: { error() {} },
    history: { state: null, replaceState() {} }, requestAnimationFrame: () => 1, cancelAnimationFrame() {}, sessionStorage: session,
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, removeEventListener() {},
    fire(t) { for (const f of listeners[t] || []) f({ type: t }); }, Event: function (t) { this.type = t; }, dispatchEvent(e) { events.push(e.type); },
    __qaSectionDrop: (b, S, d) => b + d, events, tick(ms) { T += ms; } };
  win.parent = parentSlot ? { location: { search: `?slot=${parentSlot}` } } : win;
  return win;
}
function fakeDoc() {
  const el = id => ({ id, children: [], style: {}, classList: { toggle() {} }, textContent: '', appendChild(c) { this.children.push(c); return c; }, insertBefore(c) { return c; }, addEventListener() {}, removeEventListener() {}, getContext: () => null });
  const els = new Map();
  return { title: '', documentElement: { style: { setProperty() {} } }, getElementById: id => (els.has(id) ? els.get(id) : els.set(id, el(id)).get(id)), createElement: () => el('') };
}
const fakeClock = () => { const c = { playing: false, knobs: Array(8).fill(null), read: () => ({ beats: 0 }), beatGain: () => null, start() {}, stop() {}, setMuted() {} }; return { create: () => c, c }; };
const fakeAudio = () => { const a = { start: () => a, forceConfidence() {}, stop() {} }; return { create: () => a, qa: (x, t) => t }; };

test('controls 2, the host: the clock\'s button message reaches scene.press with no key and no focus; the slot is told; a switch-away releases', async () => {
  const log = [];
  const scene = { init() {}, frame() {}, resize() {}, dispose() {}, press: (i, h) => { log.push(['press', i]); return true; }, release: i => { log.push(['release', i]); return true; } };
  const mod = { default: scene, MACROS: [], TRIGGERS: [{ name: 'burst', key: 'Z' }, { name: 'freeze', key: 'C' }], CONTROLS: MOD.CONTROLS.slice(0, 3),
    HOST: { title: 't', hudName: 'h', surface: 's', theme: {}, drop: [16, 0], lanes: ['kick'], knobs: {}, macroAliases: [], detail: [], hud: () => '', qa: () => ({}) } };
  const win = fakeWin('?s=98-x&map=', 'B'), Clock2 = fakeClock();
  const h = await bootHost({ window: win, document: fakeDoc(), Clock: Clock2, AudioIn: fakeAudio(), importer: async () => mod });
  assert.ok(!h.failed, String(h.errors));
  const send = (n, down, slot = 'B') => Clock2.c.onButton({ type: 'button', v: 1, t: 1, slot, n, down });
  send(1, true, 'A');
  assert.deepEqual(log, [], 'slot A\'s message: not this page\'s (it plays in slot B)');
  send(1, true); send(1, false);
  assert.deepEqual(log, [['press', 1], ['release', 1]]);
  assert.ok(win.events.includes('cv-controls'), 'the slot window is told (its controls go to the conductor again)');
  assert.deepEqual(win.__controls.buttons.map(b => [b.control, b.button, b.name]), [['button1', 5, 'burst'], ['button2', 6, 'freeze']]);
  send(2, true);
  assert.equal(win.__controls.buttons[1].value, true, 'published at once');
  win.fire('pagehide');   // the slot switches the scene out (about:blank) while freeze is held
  assert.deepEqual(log.slice(-2), [['press', 2], ['release', 2]]);
  h.dispose();
  assert.equal(Clock2.c.onButton, null);
});

test('controls 2, the scenes\' switches: Lenia\'s lights set outright, Hodge\'s held dive through the page\'s own D-key state', () => {
  // Lenia: HOST.set takes 'lights' and sets the scene's lights (the page's __qa.setLights), on or off, not a toggle
  const lenia = adapterOf('06-lenia-effects'), got = [];
  assert.equal(lenia.set('lights', true, { qa: { setLights: v => got.push(v) } }), true);
  lenia.set('lights', false, { qa: { setLights: v => got.push(v) } });
  assert.deepEqual(got, [true, false]);
  assert.equal(lenia.set('reset', true, {}), false, 'an action is not a switch');
  // Hodge: diveIn is a hold switch with no trigger of its own; HOST.set holds the page's dive key state
  const hodge = MODS['16-hodge-kaleidoscope'];
  assert.deepEqual(hodge.CONTROLS.find(c => c.name === 'diveIn'), { name: 'diveIn', label: 'dive (hold)', kind: 'switch', default: false, hold: true });
  assert.equal(typeof hodge.HOST.set, 'function');
  assert.match(read('../../../experiments/16-hodge-kaleidoscope.mjs'), /set\(name, on\) \{ if \(name !== 'diveIn'\) return false; if \(on\) page\.S\.pressDive\(\); else page\.S\.releaseDive\(\); return true; \}/);
  const S = hodge.default.qa;
  S.pressDive(); assert.equal(S.diveKey.held, true); S.releaseDive(); assert.equal(S.diveKey.held, false);
  // Lattice Gas: freeze is a hold (its trigger's mode), pressed and released through its trigger
  assert.equal(MODS['26-lattice-gas'].CONTROLS.find(c => c.name === 'freeze').hold, true);
  assert.equal(MODS['26-lattice-gas'].TRIGGERS.find(t => t.name === 'freeze').mode, 'hold');
});

test('controls 2, the monitor: a blink for an action, on / off for a switch; the slot sends the buttons to the conductor', () => {
  const rows = MonitorLib.buttonRows({ buttons: [
    { control: 'button1', name: 'burst', label: 'burst', kind: 'action', value: false, lit: true },
    { control: 'button2', name: 'burst2', label: 'b', kind: 'action', value: false, lit: false },
    { control: 'button3', name: 'lights', label: 'l', kind: 'switch', value: true, lit: true },
    { control: 'button4', name: 'freeze', label: 'f', kind: 'switch', value: false, lit: false }] });
  assert.deepEqual(rows.map(r => [r.control, r.mark, r.on]), [['button1', '*', true], ['button2', '', false], ['button3', 'on', true], ['button4', 'off', false]]);
  assert.deepEqual(MonitorLib.buttonRows({ controls: [] }), [], 'a page from before stage 2');
  const mon = read('../../../experiments/stage-monitor.html');
  assert.match(mon, /for \(const r of M\.buttonRows\(snap\)\)/, 'the rows under the knobs, in the same redraw');
  const slot = read('../../../experiments/slot.js');
  assert.match(slot, /w\.addEventListener\('cv-controls', sendControls\)/, 'the slot sends its controls again on a press');
});

// stage 3 added host/values.js and took map.js past 200 lines: over the brief's limit, said in its pull request
// (controls-map.test.mjs keeps the numbers)
test('controls 2-3, the limits: host/ grows by host/map.js and host/values.js; clock.js by the button, step and faders messages', () => {
  const lines = read('../../../experiments/host/map.js').split('\n').length;
  assert.ok(lines <= 233, `host/map.js: ${lines} lines`);   // 230, and #575's switch route (3 lines)
  assert.deepEqual(fs.readdirSync(new URL('../../../experiments/host/', import.meta.url)).sort(), ['adapters.js', 'bodies-live.js', 'bodies.js', 'camera-kit.js', 'controls.js', 'gestures.js', 'knobs.js', 'loop.js', 'map.js', 'options.js', 'qa.js', 'three-kit.js', 'values.js']);   // three-kit.js: #554; camera-kit.js: #622; gestures.js: stage 4, #514; bodies.js: 52's PR 3, the bodies adapter; bodies-live.js: the lidar's bridge
  // stage 4 (gestures): the brief allows one file of about 200 lines in host/
  const glines = read('../../../experiments/host/gestures.js').split('\n').length;
  assert.ok(glines <= 200, `host/gestures.js: ${glines} lines`);
  assert.equal(read('../../../experiments/clock-tracker.js').length > 0, true);
});
