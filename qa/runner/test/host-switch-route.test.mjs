// The host's switch route (#575): a key, the page's button or a __qa press of a trigger whose name is a declared
// non-hold switch flips the host's value (kept in the slot's store, published in __controls, told to the scene through
// the adapter's set, as a controller button is) and never reaches scene.press. A hold switch and an action still
// reach scene.press as before. A stand-in scene through bootHost, as scene-host-seams.test.mjs does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootHost } from '../../../experiments/scene-host.js';

function fakeEl(id) {
  const listeners = {};
  return { id, tagName: 'DIV', children: [], textContent: '', value: '', style: {}, classList: { toggle() {} }, listeners,
    appendChild(c) { this.children.push(c); return c; }, addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    fire(t, e = {}) { for (const f of listeners[t] || []) f({ target: this, preventDefault() {}, ...e }); }, click() { this.fire('click'); } };
}
function fakeDoc() {
  const els = new Map(['wrap', 'hud', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut'].map(id => [id, fakeEl(id)]));
  const canvas = fakeEl('c'); canvas.clientWidth = 960; canvas.clientHeight = 540; canvas.width = 300; canvas.height = 150; canvas.getContext = () => ({});
  els.set('c', canvas);
  const createElement = () => { const e = fakeEl(''); let id = ''; Object.defineProperty(e, 'id', { get: () => id, set: v => { id = v; els.set(v, e); } }); return e; };
  return { title: '', documentElement: { style: { setProperty() {} } }, getElementById: id => els.get(id) || null, createElement, els };
}
function memStore(init = {}) { const m = new Map(Object.entries(init)); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; }
function fakeWin(search, store) {
  let T = 1000, id = 0;
  const rafs = new Map(), listeners = {};
  return { performance: { now: () => T }, location: { search, href: 'http://x/scene.html' + search }, devicePixelRatio: 1, console: { error() {}, warn() {} },
    history: { state: null, replaceState() {} }, sessionStorage: store,
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    fire(t, e) { for (const f of listeners[t] || []) f({ preventDefault() {}, target: null, repeat: false, ...e }); },
    __panic: { calm() {} }, __panicError() {},
    tick(dt = 1000 / 60) { T += dt; const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(T); } };
}
function fakeClock() {
  const c = { playing: false, knobs: Array(8).fill(null), read: () => ({ beats: 0 }), beatGain: () => null, start() { c.playing = true; }, stop() { c.playing = false; }, setMuted() {} };
  return { create: () => c, c };
}
const fakeAudioIn = () => {
  const a = { now: 1, bw: { w: 1 }, start() { return a; }, forceConfidence() {}, frameStart() {}, due: () => [], beatWeight: () => 1,
    readEnergy: () => ({ kick: 0 }), read: () => ({ kick: 0 }), get energy() { return { kick: 0 }; }, stop() {} };
  return { create: () => a, qa: (x, t) => t };
};

// lights: a switch the adapter takes (set); glow: a switch with no set, told through its trigger as the controller's
// button does (press on, release off); freeze: a hold switch; burst: an action
const TRIGGERS = [
  { slot: 'trigger1', name: 'lights', label: 'lights', key: 'L' },
  { slot: 'trigger2', name: 'burst', label: 'burst', key: 'Z' },
  { slot: 'trigger3', name: 'freeze', label: 'freeze', key: 'C' },
  { slot: 'trigger4', name: 'glow', label: 'glow', key: 'G' },
];
const CONTROLS = [
  { name: 'beat', label: 'beat', kind: 'range', default: 0.5 },
  { name: 'lights', label: 'lights', kind: 'switch', default: false },
  { name: 'burst', label: 'burst', kind: 'action' },
  { name: 'freeze', label: 'freeze', kind: 'switch', default: false, hold: true },
  { name: 'glow', label: 'glow', kind: 'switch', default: false },
];
async function boot({ search = '', store = memStore(), controls = CONTROLS, host = {} } = {}) {
  const log = { presses: [], releases: [], set: [] };
  const scene = { init() {}, resize() {}, frame() {}, dispose() {}, press(i) { log.presses.push(i); return true; }, release(i) { log.releases.push(i); return true; },
    qa: { metrics: {}, view: {}, triggerLog: [], triggerEnv: {} } };
  const HOST = { title: '97 · Switch', hudName: '97 switch', surface: 'field', theme: {}, drop: [16, 0], lanes: ['kick'], knobs: {}, macroAliases: [], detail: [],
    hud: () => '', qa: () => ({}), set(name, v) { if (name !== 'lights') return false; log.set.push([name, v]); return true; }, ...host };
  const mod = { default: scene, MACROS: [], TRIGGERS, CONTROLS: controls, intensityOf: x => x, HOST };
  const win = fakeWin(`?s=97-switch${search}`, store), doc = fakeDoc(), Clock = fakeClock();
  const h = await bootHost({ window: win, document: doc, Clock, AudioIn: fakeAudioIn(), importer: async () => mod });
  assert.ok(!h.failed, String(h.errors));
  const shown = name => (win.__controls.buttons.find(b => b.name === name) || {}).value;
  return { win, doc, h, log, store, shown, key: k => win.fire('keydown', { key: k }) };
}

test('host switch route (#575): the key, the page button and __qa press flip the host\'s switch; scene.press never sees it', async () => {
  const P = await boot();
  P.key('l');
  assert.deepEqual(P.log.set, [['lights', true]], 'told through the adapter\'s set');
  assert.equal(P.shown('lights'), true, 'published at once (the controller\'s light)');
  assert.deepEqual(JSON.parse(P.store.getItem('cellular-viz.switches.-.97-switch')), { lights: true }, 'kept for a reload');
  P.doc.els.get('t1').click();
  assert.equal(P.shown('lights'), false, 'the page\'s button flips it back');
  P.win.__qa.pressTrigger(1);
  assert.equal(P.shown('lights'), true, '__qa press too');
  P.win.__qa.releaseTrigger(1);
  assert.deepEqual(P.log.set, [['lights', true], ['lights', false], ['lights', true]]);
  assert.equal(P.shown('lights'), true, 'a release does not flip a switch');
  // a controller press after the key goes on from the host's value, not from a private copy
  P.h.clock.onButton({ type: 'button', slot: 'A', n: 1, down: true }); P.h.clock.onButton({ type: 'button', slot: 'A', n: 1, down: false });
  assert.equal(P.shown('lights'), false);
  assert.deepEqual(P.log.presses, [], 'never scene.press'); assert.deepEqual(P.log.releases, [], 'never scene.release');
});

test('host switch route (#575): a switch with no set is told through its trigger, once per flip, as the controller tells it', async () => {
  const P = await boot();
  P.key('g'); assert.deepEqual(P.log.presses, [4], 'on: one press, from the host'); assert.equal(P.shown('glow'), true);
  P.key('g'); assert.deepEqual(P.log.releases, [4], 'off: one release'); assert.equal(P.shown('glow'), false);
  assert.deepEqual(P.log.presses, [4], 'the second key press is not a second scene press');
});

test('host switch route (#575): an action and a hold switch still reach scene.press', async () => {
  const P = await boot();
  P.key('z'); P.key('c'); P.doc.els.get('t2').click(); P.win.__qa.pressTrigger(3);
  assert.deepEqual(P.log.presses, [2, 3, 2, 3]); assert.deepEqual(P.log.set, []);
});

test('host switch route (#575): a switch the map leaves off the buttons is still the host\'s: its key flips and keeps it', async () => {
  const P = await boot({ search: '&map=button1.burst_button2.-_button3.-_button4.-' });
  assert.equal(P.shown('lights'), undefined, 'not on a button, so not on the monitor');
  P.key('l'); P.key('l'); P.key('l');
  assert.deepEqual(P.log.set, [['lights', true], ['lights', false], ['lights', true]]); assert.deepEqual(P.log.presses, []);
  assert.deepEqual(JSON.parse(P.store.getItem('cellular-viz.switches.-.97-switch')), { lights: true });
  // a reload gets it back
  const R = await boot({ search: '&map=button1.burst_button2.-_button3.-_button4.-', store: P.store });
  assert.deepEqual(R.log.set, [['lights', true]]);
});

test('host switch route (#575, review 1): trigger 0 is no trigger: a switch with none is not flipped, stored or swallowed by it', async () => {
  // dim: a non-hold switch with no TRIGGERS entry (its trigger index is 0), on button4 by the scene's own layout
  const P = await boot({ controls: [...CONTROLS.filter(c => c.name !== 'glow'), { name: 'dim', label: 'dim', kind: 'switch', default: false }] });
  assert.equal(P.shown('dim'), false);
  P.win.__qa.pressTrigger(0); P.win.__qa.releaseTrigger(0);
  assert.equal(P.shown('dim'), false, 'not flipped');
  assert.equal(P.store.getItem('cellular-viz.switches.-.97-switch'), null, 'not stored');
  assert.deepEqual(P.log.presses, [0], 'the press goes on to the scene, as on main'); assert.deepEqual(P.log.releases, [0], 'and the release');
});

test('host switch route (#575, review 1): a CONTROLS that resolveMap rejects gives the host no switch to keep or route', async () => {
  // beat not first: checkControls refuses the list, so lights is not a declared switch and its key is the scene's
  const P = await boot({ controls: [...CONTROLS.slice(1), CONTROLS[0]] });
  P.key('l'); P.win.__qa.pressTrigger(1);
  assert.deepEqual(P.log.presses, [1, 1], 'the scene\'s press, as on main'); assert.deepEqual(P.log.set, []);
  assert.equal(P.store.getItem('cellular-viz.switches.-.97-switch'), null, 'nothing stored');
});

test('host switch route (#575, review 1): a seam that takes the press comes before the route', async () => {
  const seen = [];
  const P = await boot({ host: { controls: () => ({ event: ev => { seen.push([ev.type, ev.i, ev.via]); return ev.type === 'press' || ev.type === 'release'; } }) } });
  P.key('l'); P.win.__qa.pressTrigger(1); P.win.__qa.releaseTrigger(1);
  assert.deepEqual(seen.filter(e => e[1] === 1 && (e[0] === 'press' || e[0] === 'release')), [['press', 1, 'key'], ['press', 1, 'qa'], ['release', 1, 'qa']]);
  assert.deepEqual(P.log.set, [], 'the route never ran'); assert.equal(P.shown('lights'), false);
  assert.deepEqual(P.log.presses, []); assert.deepEqual(P.log.releases, []);
});

test('host switch route (#575, review 1): releaseTrigger of an action and of a hold switch still reaches scene.release', async () => {
  const P = await boot();
  P.win.__qa.releaseTrigger(2); P.win.__qa.releaseTrigger(3);
  assert.deepEqual(P.log.releases, [2, 3]); assert.deepEqual(P.log.set, []);
});
