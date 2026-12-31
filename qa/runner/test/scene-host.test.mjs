// The scene host (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, stage 1): experiments/scene-host.js and experiments/host/*,
// run in node against stand-ins for the window, the document, the clock, audio-in and WebGL2. URL options and the
// scene name, capture size, the knob pick-up, the beat gain, the no-beat weight and energy, triggers and keys, the
// panic path, dispose, and that importing the host touches no globals; then one smoke per hosted scene (the real
// module, clock.js and audio-in.js) that it loads and draws a frame. The per-scene proofs (the same frames as the old
// page) are their own tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { startHost, bootHost, validSceneName, ADAPTERS } from '../../../experiments/scene-host.js';
import { pickup, pickupCreate, beatGainOf } from '../../../experiments/host/knobs.js';
import * as A28 from '../../../experiments/28-aurora.mjs';
import * as N29 from '../../../experiments/29-neon-tunnel.mjs';
import * as B18 from '../../../experiments/18-little-bang-2.mjs';
import * as M28 from '../../../experiments/28-aurora-math.mjs';
import * as M29 from '../../../experiments/29-neon-tunnel-math.mjs';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const HOST = fileURLToPath(new URL('../../../experiments/scene-host.js', import.meta.url));
const MODS = { '28-aurora': A28, '29-neon-tunnel': N29, '18-little-bang-2': B18 };

// ---------------------------------------------------------------- stand-ins
function fakeEl(tag, id = '', all = null) {
  const listeners = {};
  const el = {
    tagName: tag.toUpperCase(), id, children: [], textContent: '', value: '', className: '', style: {}, listeners,
    classList: { set: new Set(), toggle(c, on) { if (on) this.set.add(c); else this.set.delete(c); }, contains(c) { return this.set.has(c); } },
    appendChild(c) { this.children.push(c); if (all && c.id) all.set(c.id, c); for (const g of c.children || []) if (all && g.id) all.set(g.id, g); return c; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    dispatch(t, ev = {}) { for (const f of [...(listeners[t] || [])]) f({ target: el, preventDefault() { ev.prevented = true; }, ...ev }); return ev; },
    click() { el.dispatch('click'); },
    count(t) { return (listeners[t] || []).length; },
  };
  return el;
}
function fakeDoc({ client = [960, 540], gl = null } = {}) {
  const els = new Map();
  for (const id of ['wrap', 'hud', 'panel', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut']) els.set(id, fakeEl(id === 'wrap' || id === 'hud' || id === 'panel' || id === 'macros' || id === 'triggers' ? 'div' : 'button', id, els));
  els.get('bpm').tagName = 'INPUT';
  const canvas = fakeEl('canvas', 'c', els);
  canvas.clientWidth = client[0]; canvas.clientHeight = client[1]; canvas.width = 300; canvas.height = 150;
  canvas.contextAsked = [];
  canvas.getContext = (kind, opts) => { canvas.contextAsked.push([kind, opts]); return gl; };
  els.set('c', canvas);
  // macro rows are built into #macros: register the ids the host gives them as they are appended
  const createElement = tag => {
    const e = fakeEl(tag, '', els);
    let id = '';
    Object.defineProperty(e, 'id', { get: () => id, set: v => { id = v; if (v) els.set(v, e); }, enumerable: true });
    return e;
  };
  return { title: '', documentElement: { style: { props: {}, setProperty(k, v) { this.props[k] = v; } } }, getElementById: id => els.get(id) || null, createElement, els, canvas };
}
function fakeWin(search = '') {
  let T = 1000, id = 0;
  const rafs = new Map(), listeners = {}, calm = [];
  let panicErrors = 0;
  const win = {
    performance: { now: () => T }, location: { search }, devicePixelRatio: 1, console: { error() {} },
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    key(key, extra = {}) { const ev = { key, repeat: false, ctrlKey: false, metaKey: false, altKey: false, target: null, prevented: false, preventDefault() { ev.prevented = true; }, ...extra }; for (const f of [...(listeners.keydown || [])]) f(ev); return ev; },
    count: t => (listeners[t] || []).length, fire(t) { for (const f of [...(listeners[t] || [])]) f({ type: t }); },
    __panic: { calm: r => calm.push(r) }, __panicError: () => { panicErrors++; },
    __qaSectionDrop: (b, S, d) => { const k = Math.floor(b / S); return b - k * S < d ? k * S + d : (k + 1) * S + d; },
    tick(dt = 1000 / 60) { T += dt; const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(T); },
    get pending() { return rafs.size; }, get calm() { return calm; }, get panicErrors() { return panicErrors; }, get T() { return T; },
  };
  return win;
}
function fakeClock() {
  const c = {
    playing: false, ctx: null, knobs: Array(8).fill(null), gains: {}, beats: 0, started: 0, stopped: 0, muted: null, opts: null,
    read() { return { beats: c.beats }; }, beatGain(n) { return n in c.gains ? c.gains[n] : null; },
    start() { c.playing = true; c.started++; }, stop() { c.playing = false; c.stopped++; }, setMuted(m) { c.muted = m; },
  };
  return { clock: c, Clock: { create(o) { c.opts = o; return c; } } };
}
function fakeAudio() {
  const a = {
    frame: 0, now: 10, bw: { w: 0.7 }, conf: undefined, stopped: 0, pending: [], lanes: null, opts: null,
    start() { return a; }, forceConfidence(c) { a.conf = c; }, frameStart() { a.frame++; },
    due(lanes) { a.lanes = lanes; const h = a.pending; a.pending = []; return h; },
    beatWeight() { return 0.5; }, readEnergy() { return { kick: 0.25, level: 0.5, bands: {} }; }, stop() { a.stopped++; },
  };
  const AudioIn = { create(o) { a.opts = o; return a; }, qa(x, t) { Object.defineProperty(t, 'frame', { get: () => x.frame, configurable: true, enumerable: true }); t.forceConfidence = c => x.forceConfidence(c); return t; } };
  return { audio: a, AudioIn };
}
// a scene that records what the host hands it, with the real module's MACROS, TRIGGERS and intensityOf
function fakeScene(real, { initThrows = false, frameThrows = false } = {}) {
  const log = { inits: [], frames: [], presses: [], releases: [], resizes: [], resets: 0, disposed: 0 };
  const scene = {
    init(gl, o) { if (initThrows) throw new Error('boom at init'); log.inits.push(o); }, resize(w, h) { log.resizes.push([w, h]); },
    frame(i) { if (frameThrows) throw new Error('boom in frame'); log.frames.push(i); },
    press(i, h, n) { log.presses.push([i, h, n]); return true; }, release(i, n) { log.releases.push([i, n]); return true; },
    reset() { log.resets++; }, dispose() { log.disposed++; }, setRenderScale: s => s,
    qa: { metrics: { w: 1, glow: 1, speed: 1, rateWant: 1, change: { every: 0 }, beat: { g: 1 } }, view: { render: [2, 2], section: 0, shape: 'circle', colourSetName: 'x', target: { x: 0, y: 0 }, roll: 0 }, triggerLog: [], triggerEnv: {}, events: [] },
    inputs: real.default.inputs, perf: real.default.perf,
  };
  return { mod: { ...real, default: scene }, log };
}
function setup(name, search = '', { gl = {}, scene = {}, client } = {}) {
  const win = fakeWin(search), doc = fakeDoc({ client, gl }), { clock, Clock } = fakeClock(), { audio, AudioIn } = fakeAudio();
  const { mod, log } = fakeScene(MODS[name], scene);
  const host = startHost({ window: win, document: doc, Clock, AudioIn, name, mod });
  return { win, doc, clock, audio, log, host };
}

// ---------------------------------------------------------------- the scene name and the panic path
test('host: ?s= takes NN-name only, no paths, dots or upper case', () => {
  for (const s of ['28-aurora', '29-neon-tunnel', '18-little-bang-2', '24-paint-pour']) assert.ok(validSceneName(s), s);
  for (const s of ['', null, undefined, 'aurora', '8-aurora', '128-aurora', '28-Aurora', '28-aurora.mjs', '../28-aurora', '28-aurora/x',
    'experiments/28-aurora', 'http://x/28-aurora', '28_aurora', '28-', '28--aurora', '28-aurora-', ' 28-aurora', '28-aurora?x=1']) assert.ok(!validSceneName(s), String(s));
  assert.deepEqual(Object.keys(ADAPTERS).sort(), ['18-little-bang-2', '28-aurora', '29-neon-tunnel']);
});

test('host: a bad or unknown name, a module that does not load or is not a scene, goes to the panic path', async () => {
  const cases = [
    ['?s=../x', 'unknown scene', /unknown scene "\.\.\/x"/], ['', 'unknown scene', /unknown scene null/],
    ['?s=24-paint-pour', 'unknown scene', /the host runs 28-aurora, 29-neon-tunnel, 18-little-bang-2, or a module that exports HOST/, 1],
  ];
  for (const [search, reason, re, imports = 0] of cases) {
    const win = fakeWin(search), doc = fakeDoc();
    let imported = 0;
    const h = await bootHost({ window: win, document: doc, Clock: fakeClock().Clock, AudioIn: fakeAudio().AudioIn, importer: () => { imported++; return {}; } });
    assert.ok(h.failed); assert.equal(imported, imports, 'nothing is imported for a bad name; a valid unlisted one is, to look for HOST');
    assert.deepEqual(win.calm, [reason]); assert.match(win.__qa.errors[0], re); assert.match(doc.els.get('hud').textContent, re);
    assert.equal(win.pending, 0, 'no frame loop');
  }
  const win = fakeWin('?s=28-aurora'), doc = fakeDoc();
  const h = await bootHost({ window: win, document: doc, Clock: fakeClock().Clock, AudioIn: fakeAudio().AudioIn, importer: async () => { throw new Error('404 not found'); } });
  assert.ok(h.failed); assert.deepEqual(win.calm, ['load error']); assert.match(win.__qa.errors[0], /did not load: 404 not found/);
  const win2 = fakeWin('?s=28-aurora');
  const h2 = await bootHost({ window: win2, document: fakeDoc(), Clock: fakeClock().Clock, AudioIn: fakeAudio().AudioIn, importer: async () => ({ default: {} }) });
  assert.ok(h2.failed); assert.deepEqual(win2.calm, ['load error']); assert.match(win2.__qa.errors[0], /not a scene module/);
});

test('host: an init that throws, no WebGL2, or a frame that throws, goes to the panic path', () => {
  const a = setup('28-aurora', '', { scene: { initThrows: true } });
  assert.deepEqual(a.win.calm, ['init error']); assert.match(a.win.__qa.errors[0], /boom at init/);
  assert.equal(a.doc.els.get('hud').textContent, 'init error: boom at init'); assert.equal(a.win.pending, 0, 'no loop after a failed init');
  const b = setup('28-aurora', '', { gl: null });
  assert.deepEqual(b.win.calm, ['no WebGL2']); assert.deepEqual(b.win.__qa.errors, ['no WebGL2']); assert.equal(b.doc.els.get('hud').textContent, 'WebGL2 needed');
  const c = setup('28-aurora', '', { scene: { frameThrows: true } });
  assert.equal(c.win.pending, 1);
  c.win.tick(); c.win.tick();
  assert.equal(c.win.panicErrors, 2, 'each frame error is reported to panic.js'); assert.equal(c.win.__qa.errors.length, 2);
  assert.equal(c.doc.els.get('hud').textContent, 'frame error: boom in frame'); assert.equal(c.win.pending, 1, 'the loop keeps running');
});

// ---------------------------------------------------------------- URL options
test('host: URL options as the pages read them (ranges, rounding, knobs, aliases, detail)', () => {
  const a = setup('28-aurora', '?bpm=200&seed=3.6&renderScale=0.1&macro1=0.3&macro4=2&macro5=0.1&beatKnob=5&heightKnob=9&colourKnob=4&labels=0&muted=1&beatGain=4&startBar=2&clock=shared&audio=line&qaConfidence=0');
  const p = a.host.params;
  assert.equal(p.bpm, 180); assert.equal(p.seed, 4); assert.equal(p.renderScale, 0.25); assert.equal(p.startBar, 2);
  assert.deepEqual(p.macro, [0.3, 0, 0.5, 1]); assert.equal(p.beatKnob, 5); assert.equal(p.heightKnob, 2); assert.equal(p.colourKnob, 4);
  assert.equal(p.labels, false); assert.equal(p.muted, true); assert.equal(p.beatGain, 3); assert.equal(p.bpb, 4);
  assert.equal(p.kick, 'x...x...x...x...');
  assert.equal(a.clock.opts.source, 'shared'); assert.equal(a.clock.opts.settings, p, 'the clock gets the live settings object');
  assert.equal(a.audio.opts.source, 'line'); assert.equal(a.audio.opts.clock, a.clock); assert.equal(a.audio.conf, 0);
  assert.deepEqual(a.log.inits, [{ width: 960, height: 540, seed: 4, renderScale: 0.25 }]);
  assert.equal(a.doc.title, '28 · Aurora'); assert.equal(a.doc.documentElement.style.props['--h3'], '#2cff9a');
  const d = setup('28-aurora');
  assert.deepEqual(d.host.params.macro, A28.MACROS.map(m => m.default)); assert.equal(d.host.params.beatGain, null);
  assert.equal(d.clock.opts.source, 'metronome'); assert.equal(d.audio.opts.source, 'clock'); assert.equal(d.audio.conf, undefined);
  assert.deepEqual([d.host.params.beatKnob, d.host.params.heightKnob, d.host.params.colourKnob], [1, 2, 3]);
  const t = setup('29-neon-tunnel', '?speed=0.1&turn=0.2&change=0.9&macro1=0.7&colourSet=2.6&speedKnob=6&changeKnob=8');
  assert.deepEqual(t.host.params.macro, [0.1, 0.2, 0.9, 0.5], 'the aliases win over ?macroN'); assert.equal(t.host.params.colourSet, 3);
  assert.deepEqual([t.host.params.speedKnob, t.host.params.turnKnob, t.host.params.changeKnob], [6, 3, 8]);
  assert.deepEqual(t.log.inits[0], { width: 960, height: 540, seed: 1, renderScale: 0.5, colourSet: 3 });
  assert.equal(setup('29-neon-tunnel').log.inits[0].colourSet, 0);
  const b = setup('18-little-bang-2', '?speed=0.2&macro2=0.9&macro3=0.5');
  assert.deepEqual(b.host.params.macro, [0.2, 0.9]); assert.equal(b.host.params.speedKnob, 2);
  assert.deepEqual(b.log.inits[0], { width: 960, height: 540, seed: 1, renderScale: 0.5 });
});

test('host: the drop hook is each page\'s (28 the next section, 29 and 18 bar 12)', () => {
  assert.equal(setup('28-aurora').win.__qaNextDrop(5), 16);
  assert.equal(setup('29-neon-tunnel').win.__qaNextDrop(5), 12);
  assert.equal(setup('18-little-bang-2').win.__qaNextDrop(13), 28);
});

// ---------------------------------------------------------------- capture and the canvas
test('host: the canvas size (capture: dpr 1 on the 1920x1080 stage; caps at dpr 2 and 3840x2160)', () => {
  const cap = setup('28-aurora', '?capture=1', { client: [1920, 1080] });
  assert.deepEqual([cap.doc.canvas.width, cap.doc.canvas.height], [1920, 1080]);
  assert.deepEqual(cap.doc.canvas.contextAsked, [['webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false }]]);
  const big = setup('28-aurora', '', { client: [2400, 1350] });
  big.win.devicePixelRatio = 3; big.win.tick();
  assert.deepEqual([big.doc.canvas.width, big.doc.canvas.height], [3840, 2160]);
  assert.deepEqual(big.log.resizes, [[3840, 2160]], 'resize only after init, only on a change');
  big.win.tick(); assert.equal(big.log.resizes.length, 1);
});

test('host: under ?capture=1 a Play press that came before the dynamic import is redone once', async () => {
  for (const played of [true, false]) {
    const win = fakeWin('?s=28-aurora&capture=1'), doc = fakeDoc({ gl: {} }), { clock, Clock } = fakeClock(), { AudioIn } = fakeAudio();
    win.__capture = { on: true, played };
    const { mod } = fakeScene(A28);
    await bootHost({ window: win, document: doc, Clock, AudioIn, importer: async () => mod });
    assert.equal(clock.started, played ? 1 : 0);
  }
});

// ---------------------------------------------------------------- frames: knobs, beat gain, no-beat weight, lanes
test('host: the knob pick-up (a knob left by the last scene does nothing until it moves)', () => {
  const a = setup('28-aurora', '?macro1=0.3');
  a.clock.knobs = [0.9, 0.6, 0.1, null, null, null, null, null];
  a.win.tick();
  let c = a.log.frames.at(-1).controls;
  assert.deepEqual(Object.keys(c), ['height', 'colour', 'drift', 'intensity', 'beatGain'], "28's controls, in its page's order");
  assert.equal(c.height, 0.3, 'the slider until knob 2 moves'); assert.equal(c.colour, 0);
  a.clock.knobs[1] = 0.61; a.win.tick(); assert.equal(a.log.frames.at(-1).controls.height, 0.3, 'within PICK_EPS');
  a.clock.knobs[1] = 0.8; a.win.tick(); c = a.log.frames.at(-1).controls; assert.equal(c.height, 0.8, 'picked up');
  a.clock.knobs[1] = 0.61; a.win.tick(); assert.equal(a.log.frames.at(-1).controls.height, 0.61, 'then it follows');
  assert.equal(c.drift, 0.5, 'macro 3 has no knob on 28'); assert.equal(c.intensity, A28.intensityOf(0.75));
  assert.equal(a.win.__qa.aurora.controls, a.host.state.ctlNow); assert.deepEqual(a.win.__qa.aurora.knobs, { beat: 1, height: 2, colour: 3 });
  // the host's pick-up is the scenes' own, line for line
  for (const seq of [[[0.5, 0.5], [0.51, 0.5], [0.6, 0.5]], [[null, 0.2], [0.3, 0.2]], [[0.1, 0.1], [0.1, 0.5]]]) {
    const p1 = pickupCreate(), p2 = M28.pickupCreate();
    for (const ks of seq) for (const n of [1, 2]) assert.equal(pickup(p1, n, ks), M28.pickup(p2, n, ks));
  }
  const t = setup('29-neon-tunnel', '?qaTarget=0.5,-2&qaTargetAt=1&qaShape=2');
  t.win.tick();
  let tc = t.log.frames.at(-1).controls;
  assert.deepEqual(Object.keys(tc), ['speed', 'turn', 'change', 'intensity', 'beatGain', 'qaTarget', 'qaShape']);
  assert.equal(tc.qaTarget, null, 'not before qaTargetAt'); assert.equal(tc.qaShape, 2);
  t.win.tick(1000); tc = t.log.frames.at(-1).controls; assert.deepEqual(tc.qaTarget, [0.5, -1]);
  const b = setup('18-little-bang-2'); b.win.tick();
  assert.deepEqual(Object.keys(b.log.frames.at(-1).controls), ['speed', 'intensity', 'beatGain']);
});

test('host: the beat gain (clock.beatGain(?beatKnob), ?beatGain wins, __qa.fakeBeatGain wins over both)', () => {
  const a = setup('28-aurora', '?beatKnob=5');
  a.clock.gains[5] = 2; a.win.tick(); assert.equal(a.log.frames.at(-1).controls.beatGain, 2);
  a.clock.gains[5] = 9; a.win.tick(); assert.equal(a.log.frames.at(-1).controls.beatGain, 3, 'capped at 3');
  assert.equal(a.win.__qa.fakeBeatGain(1.5), 1.5); a.win.tick(); assert.equal(a.log.frames.at(-1).controls.beatGain, 1.5);
  assert.deepEqual(a.win.__qa.beat, { g: 1, knob: 5, fixed: null, fake: 1.5 });
  assert.equal(a.win.__qa.fakeBeatGain(null), null); a.win.tick(); assert.equal(a.log.frames.at(-1).controls.beatGain, 3);
  const f = setup('28-aurora', '?beatGain=0.5'); f.clock.gains[1] = 2; f.win.tick();
  assert.equal(f.log.frames.at(-1).controls.beatGain, 0.5);
  for (const [clock, n, fixed] of [[{}, 1, null], [{ beatGain: () => null }, 1, null], [{ beatGain: () => 2 }, 1, 0], [{ beatGain: () => { throw new Error('x'); } }, 1, null]])
    assert.equal(beatGainOf(clock, n, fixed), M28.beatGainOf(clock, n, fixed));
});

test('host: the no-beat weight and energy, the beat lanes and the frame inputs', () => {
  const a = setup('28-aurora');
  a.audio.now = 10; a.audio.pending = [{ lane: 'kick', time: 9.9 }, { lane: 'kick', time: 10.5 }];
  a.win.tick();
  let f = a.log.frames.at(-1);
  assert.deepEqual(a.audio.lanes, ['kick']); assert.equal(f.kicks.length, 2); assert.ok(Math.abs(f.kicks[0] - 0.1) < 1e-9); assert.equal(f.kicks[1], 0);
  assert.equal(f.hats, undefined); assert.equal(f.beatWeight, 0.7, "frameStart's weight"); assert.deepEqual(f.energy, { kick: 0.25, level: 0.5, bands: {} });
  assert.equal(f.target, null); assert.equal(f.t, a.win.T / 1000); assert.equal(f.now, a.win.T); assert.equal(f.bpb, 4); assert.equal(f.bpm, 120);
  a.audio.bw = { w: NaN }; a.win.tick(); assert.equal(a.log.frames.at(-1).beatWeight, 0.5, 'else audio.beatWeight()');
  a.audio.now = null; a.audio.pending = [{ lane: 'kick', time: 9 }]; a.win.tick(); assert.deepEqual(a.log.frames.at(-1).kicks, [0], 'no audio time: age 0');
  const t = setup('29-neon-tunnel');
  t.audio.pending = [{ lane: 'kick', time: 9.5 }, { lane: 'hat', time: 9.75 }]; t.win.tick();
  f = t.log.frames.at(-1);
  assert.deepEqual(t.audio.lanes, ['kick', 'hat']); assert.deepEqual(f.kicks, [0.5]); assert.deepEqual(f.hats, [0.25]);
  // beats: running on from the page's start while the clock is stopped, the clock's while it plays, startBar on top
  const s = setup('28-aurora', '?startBar=2&bpm=60');
  s.win.tick(1000); assert.ok(Math.abs(s.log.frames.at(-1).beats - 9) < 1e-9);
  s.doc.els.get('play').click(); assert.equal(s.clock.started, 1); assert.equal(s.log.resets, 1); assert.equal(s.doc.els.get('play').textContent, '■ Stop');
  s.clock.beats = 3; s.win.tick(); assert.equal(s.log.frames.at(-1).beats, 11);
  assert.equal(s.win.__qaNowBars, 11 / 4);
  s.win.__qaShift = 1; assert.equal(s.win.__qa.beats, 15); assert.equal(s.win.__qa.bars, 15 / 4);
  s.doc.els.get('play').click(); assert.equal(s.clock.stopped, 1); assert.equal(s.doc.els.get('play').textContent, '▶ Play');
});

// ---------------------------------------------------------------- controls
test('host: triggers and keys, sliders, mute and BPM', () => {
  const a = setup('28-aurora');
  assert.deepEqual(a.doc.els.get('triggers').children.map(b => b.textContent), ['Z ripple', 'X surge']);
  assert.deepEqual(a.doc.els.get('macros').children.map(r => r.children[0].textContent), ['1 height', '2 colour', '3 drift', '4 intensity']);
  const T = a.win.T;
  assert.ok(a.win.key('x').prevented); assert.deepEqual(a.log.presses.at(-1), [2, 0, T]);
  a.win.key('Z'); assert.deepEqual(a.log.presses.at(-1), [1, 0, T]);
  const n = a.log.presses.length;
  a.win.key('x', { repeat: true }); a.win.key('x', { ctrlKey: true }); a.win.key('x', { metaKey: true }); a.win.key('x', { altKey: true });
  a.win.key('x', { target: { tagName: 'INPUT', type: 'text' } }); a.win.key('x', { target: { tagName: 'TEXTAREA' } }); a.win.key('c'); a.win.key('q');
  assert.equal(a.log.presses.length, n, 'ignored: repeats, modifiers, text fields, keys with no trigger');
  a.win.key('x', { target: { tagName: 'INPUT', type: 'range' } }); assert.equal(a.log.presses.length, n + 1, 'a slider keeps the keys');
  a.doc.els.get('t2').click(); assert.deepEqual(a.log.presses.at(-1), [2, 0, T]);
  a.win.__qa.pressTrigger(1, 200); assert.deepEqual(a.log.presses.at(-1), [1, 200, T]);
  a.win.__qa.releaseTrigger(1); assert.deepEqual(a.log.releases.at(-1), [1, T]);
  assert.equal(a.win.__qa.setMacro(1, 2), 1); assert.equal(a.doc.els.get('m1').value, 1); assert.equal(a.doc.els.get('m1Out').textContent, '1.00');
  assert.equal(a.win.__qa.setMacro(5, 0.5), null); assert.equal(a.win.__qa.setMacro(0, 0.5), null);
  a.doc.els.get('m3').dispatch('input', { target: { value: '0.25' } }); assert.equal(a.host.params.macro[2], 0.25);
  a.doc.els.get('mute').click(); assert.equal(a.clock.muted, true); assert.ok(a.doc.els.get('mute').classList.contains('on'));
  a.doc.els.get('bpm').dispatch('input', { target: { value: '140' } }); assert.equal(a.host.params.bpm, 140); assert.equal(a.doc.els.get('bpmOut').textContent, '140');
  assert.equal(a.win.__qa.bpm, 140);
  const t = setup('29-neon-tunnel');
  t.win.key('C'); assert.deepEqual(t.log.presses.at(-1), [3, 0, t.win.T]);
  assert.deepEqual(t.doc.els.get('triggers').children.map(b => b.textContent), ['Z recentre', 'X next shape', 'C next colours']);
  const b = setup('18-little-bang-2');
  assert.deepEqual(b.doc.els.get('macros').children.map(r => r.children[0].textContent), ['1 speed', '2 intensity']);
  assert.equal(b.win.__qa.setMacro(3, 0.5), null);
});

// ---------------------------------------------------------------- __qa
const QA_COMMON = ['errors', 'setMacro', 'pressTrigger', 'releaseTrigger', 'triggers', 'clock', 'beats', 'bars', 'bpm', 'beat', 'fakeBeatGain',
  'view', 'metrics', 'macros', 'triggerLog', 'triggerEnv', 'setRenderScale'];
const QA_OWN = { '28-aurora': ['aurora'], '29-neon-tunnel': ['tunnel', 'impulses', 'change', 'shape', 'comfort'], '18-little-bang-2': ['bang', 'crossings'] };
test("host: __qa has each page's fields (the shared rows, the scene's own, audio-in's) and __modules", () => {
  for (const name of Object.keys(QA_OWN)) {
    // the fields each old page exposed (its expose({ ... }) block, checked here until the pages were deleted, 11 Dec)
    const { win } = setup(name);
    for (const k of [...QA_COMMON, ...QA_OWN[name], 'frame', 'forceConfidence']) assert.ok(k in win.__qa, `${name}: __qa.${k}`);
    assert.deepEqual(Object.keys(win.__modules), [name]);
    assert.deepEqual(win.__modules[name].triggers, MODS[name].TRIGGERS.map(t => ({ slot: t.slot, name: t.name })));
    assert.equal(win.__qa.triggers, MODS[name].TRIGGERS);
    assert.deepEqual(win.__qa.macros.map(m => m.value), MODS[name].MACROS.map(m => m.default));
  }
  assert.deepEqual(setup('29-neon-tunnel').win.__qa.comfort, { ...M29.COMFORT });
});

// ---------------------------------------------------------------- dispose and import
test('host: dispose stops the loop, removes its listeners, frees the scene, stops the clock and audio', () => {
  const a = setup('29-neon-tunnel');
  const el = id => a.doc.els.get(id);
  assert.equal(a.win.count('keydown'), 1); assert.equal(el('play').count('click'), 1); assert.equal(el('m1').count('input'), 1); assert.equal(el('t3').count('click'), 1);
  a.win.tick(); el('play').click(); const frames = a.log.frames.length;
  a.host.dispose();
  assert.equal(a.win.pending, 0, 'no frame booked'); a.win.tick(); assert.equal(a.log.frames.length, frames, 'no frame after dispose');
  assert.equal(a.win.count('keydown'), 0);
  for (const id of ['play', 'mute', 'full', 't1', 't2', 't3']) assert.equal(el(id).count('click'), 0, id);
  for (const id of ['m1', 'm2', 'm3', 'm4', 'bpm']) assert.equal(el(id).count('input'), 0, id);
  assert.equal(a.log.disposed, 1); assert.equal(a.clock.stopped, 1); assert.equal(a.audio.stopped, 1);
  a.host.dispose(); assert.equal(a.log.disposed, 1, 'twice is once');
  const f = setup('28-aurora', '', { scene: { initThrows: true } }); f.host.dispose(); assert.equal(f.log.disposed, 0, 'nothing to free after a failed init');
});

test('host, gestures (controls brief stage 4, #514): a scene that declares GESTURES gets window.__gestures; events reach gesture() at the next frame\'s t; dispose and pagehide end a held stroke first', () => {
  // without GESTURES: no inbox
  const plain = setup('28-aurora'); assert.equal(plain.win.__gestures, undefined); assert.equal(plain.host.gestures, null);
  const make = () => {
    const win = fakeWin(), doc = fakeDoc({ gl: {} }), { Clock } = fakeClock(), { AudioIn } = fakeAudio(), { mod, log } = fakeScene(A28);
    log.gestures = []; const order = [];
    mod.default.gesture = (name, ev) => { log.gestures.push([name, ev]); order.push(`g:${ev.phase}`); return true; };
    const dispose0 = mod.default.dispose; mod.default.dispose = () => { order.push('dispose'); dispose0(); };
    const host = startHost({ window: win, document: doc, Clock, AudioIn, name: '28-aurora', mod: { ...mod, GESTURES: [{ name: 'poke', label: 'a poke' }, { name: 'other' }] } });
    return { win, log, host, order };
  };
  const a = make(), g = a.win.__gestures;
  assert.deepEqual(g.names, ['poke', 'other']); assert.equal(g.name, 'poke'); assert.equal(g.label, 'a poke');
  assert.equal(g.event({ phase: 'start', id: 'm', x: .2, y: 1.4 }), true);
  for (let i = 1; i <= 5; i++) g.event({ phase: 'move', id: 'm', x: .2 + i / 10, y: .5 });
  assert.equal(a.log.gestures.length, 0, 'nothing before the frame');
  a.win.tick(); const t = a.log.frames.at(-1).t;
  assert.deepEqual(a.log.gestures.map(([n, e]) => [n, e.phase, e.x, e.y, e.t]), [['poke', 'start', .2, 1, t], ['poke', 'move', .7, .5, t]], 'the first gesture, one move (the last), clipped, at the frame\'s t');
  assert.deepEqual(a.host.qa.gestures, { active: 1, started: 1, moves: 1, ended: 0, dropped: 0 });
  assert.equal(g.event({ phase: 'move', id: 'x', x: .5, y: .5 }), false, 'a move with no start');
  a.host.dispose();
  assert.deepEqual(a.order.slice(-2), ['g:end', 'dispose'], 'the held stroke ends before the scene is freed');
  assert.equal(a.win.__gestures, null); assert.equal(g.event({ phase: 'start', id: 'm', x: .5, y: .5 }), false, 'a disposed host takes nothing');
  // pagehide (the scene switched away) ends it too
  const b = make(); b.win.__gestures.event({ phase: 'start', id: 1, x: .5, y: .5 }); b.win.tick();
  assert.equal(b.host.gestures.view.active, 1);
  b.win.fire('pagehide');
  assert.deepEqual(b.log.gestures.map(([, e]) => [e.phase, e.id]), [['start', 1], ['end', 1]]); assert.equal(b.host.gestures.view.active, 0);
  b.host.dispose(); assert.equal(b.log.gestures.length, 2, 'not ended twice');
  // review 1: no inbox for a scene that did not start (an init that throws, no WebGL2), so the monitor shows no "drag:"
  for (const o of [{ initThrows: true }, { gl: null }]) {
    const win = fakeWin(), doc = fakeDoc({ gl: 'gl' in o ? o.gl : {} }), { Clock } = fakeClock(), { AudioIn } = fakeAudio(), { mod } = fakeScene(A28, o);
    mod.default.gesture = () => true;
    const h = startHost({ window: win, document: doc, Clock, AudioIn, name: '28-aurora', mod: { ...mod, GESTURES: [{ name: 'poke' }] } });
    assert.equal(win.__gestures, undefined, JSON.stringify(o)); h.dispose();
  }
  // review 1: a throw in the scene's gesture() reaches __qa.errors (and the console); the stroke still ends
  const c = make(); c.host.scene.gesture = () => { throw new Error('gesture boom'); };
  c.win.__gestures.event({ phase: 'start', id: 1, x: .5, y: .5 }); c.win.__gestures.event({ phase: 'end', id: 1, x: .5, y: .5 }); c.win.tick();
  assert.ok(c.host.errors.some(e => /gesture boom/.test(e))); assert.equal(c.host.gestures.view.active, 0);
});

test('host, bodies (52\'s page, PR 3): ?walkers=1, 2 or a scene\'s name sends fake walkers through the adapter into the inbox; off by default; switched away or disposed, every start gets its end', () => {
  const make = search => {
    const win = fakeWin(search), doc = fakeDoc({ gl: {} }), { Clock } = fakeClock(), { AudioIn } = fakeAudio(), { mod, log } = fakeScene(A28);
    log.gestures = []; const order = [];
    mod.default.gesture = (name, ev) => { log.gestures.push([name, ev]); order.push(`g:${ev.phase}`); return true; };
    const dispose0 = mod.default.dispose; mod.default.dispose = () => { order.push('dispose'); dispose0(); };
    const host = startHost({ window: win, document: doc, Clock, AudioIn, name: '28-aurora', search, mod: { ...mod, GESTURES: [{ name: 'wind' }] } });
    return { win, log, host, order };
  };
  const ends = l => { const open = new Set(); for (const [, e] of l) { if (e.phase === 'start') open.add(e.id); else if (e.phase === 'end') { assert.ok(open.has(e.id), `an end with no start ${e.id}`); open.delete(e.id); } else assert.ok(open.has(e.id), `a move with no start ${e.id}`); } return open; };
  // off: no adapter, nothing sent, no __qa.bodies; junk is ignored
  for (const q of ['', '?walkers=0', '?walkers=3', '?walkers=x', '?walkers=crowds']) {
    const o = make(q); for (let i = 0; i < 600; i++) o.win.tick();
    assert.equal(o.log.gestures.length, 0, q); assert.equal(o.host.qa.bodies, undefined, q); o.host.dispose();
  }
  // a scene with no gesture: no walkers either
  const plain = setup('28-aurora', '?walkers=1'); for (let i = 0; i < 300; i++) plain.win.tick(); assert.equal(plain.host.qa.bodies, undefined);
  for (const n of [1, 2]) {
    const a = make(`?walkers=${n}`);
    for (let i = 0; i < 20 * 60; i++) a.win.tick();
    const starts = a.log.gestures.filter(([, e]) => e.phase === 'start');
    assert.ok(starts.length >= 3, `${n}: ${starts.length} strokes in 20 s`);
    assert.ok(a.log.gestures.every(([name, e]) => name === 'wind' && e.r === 2 && Number.isFinite(e.t)));
    assert.equal(a.host.qa.bodies.walkers, n === 1 ? 'one' : 'two'); assert.ok(a.host.qa.bodies.messages >= 199, JSON.stringify(a.host.qa.bodies));
    // switched away mid-stroke: run on to a held one, then pagehide
    let i = 0; while (!a.host.gestures.view.active && i++ < 600) a.win.tick();
    assert.ok(a.host.gestures.view.active > 0, 'a stroke held');
    a.win.fire('pagehide');
    assert.equal(ends(a.log.gestures).size, 0, 'every start ended at pagehide');
    a.host.dispose();
    assert.equal(ends(a.log.gestures).size, 0);
  }
  // a scene by its name: the crowd (eight milling) and the empty room
  const c = make('?walkers=crowd'); for (let i = 0; i < 20 * 60; i++) c.win.tick();
  assert.equal(c.host.qa.bodies.walkers, 'crowd'); assert.ok(c.log.gestures.some(([, e]) => e.phase === 'start'), 'the crowd makes strokes');
  c.win.fire('pagehide'); assert.equal(ends(c.log.gestures).size, 0); c.host.dispose();
  const e = make('?walkers=empty'); for (let i = 0; i < 300; i++) e.win.tick();
  assert.equal(e.host.qa.bodies.walkers, 'empty'); assert.ok(e.host.qa.bodies.messages >= 49); assert.equal(e.log.gestures.length, 0, 'nobody, no stroke'); e.host.dispose();
  // disposed while held: the ends come before the scene is freed
  const b = make('?walkers=1'); let i = 0; while (!b.host.gestures.view.active && i++ < 1200) b.win.tick();
  assert.ok(b.host.gestures.view.active > 0); b.host.dispose();
  assert.equal(ends(b.log.gestures).size, 0); assert.deepEqual(b.order.slice(-2), ['g:end', 'dispose']);
  const n = b.log.gestures.length; b.win.tick(); assert.equal(b.log.gestures.length, n, 'nothing after dispose');
});

test('host, the pad (controls stage 4, #653): a "pad" map line takes the slot\'s knob and button messages; switched away (pagehide, the slot reloading) or disposed while held, the gesture ends', () => {
  const make = (search = '?map=pad.poke') => {
    const win = fakeWin(search), doc = fakeDoc({ gl: {} }), { Clock } = fakeClock(), { AudioIn } = fakeAudio(), { mod, log } = fakeScene(A28);
    log.gestures = []; const order = [];
    mod.default.gesture = (name, ev) => { log.gestures.push([name, ev.phase, ev.id, +ev.x.toFixed(3), +ev.y.toFixed(3)]); order.push(`g:${ev.phase}`); return true; };
    const dispose0 = mod.default.dispose; mod.default.dispose = () => { order.push('dispose'); dispose0(); };
    const host = startHost({ window: win, document: doc, Clock, AudioIn, name: '28-aurora', mod: { ...mod, GESTURES: [{ name: 'wind' }, { name: 'poke', label: 'a poke' }] } });
    const btn = down => host.clock.onButton({ type: 'button', v: 1, slot: 'A', n: 4, down }), step = (control, delta) => host.clock.onStep({ type: 'step', v: 1, slot: 'A', control, steps: 1, delta });
    return { win, log, host, order, btn, step };
  };
  const a = make();
  assert.deepEqual([a.host.pad.x, a.host.pad.y, a.host.pad.button], ['knob11', 'knob12', 'button4'], 'Aurora\'s layout leaves them free');
  assert.equal(a.step('knob11', 0.2), true); assert.equal(a.btn(true), true);
  a.win.tick(); a.step('knob12', 0.1); a.step('knob12', 0.1); a.win.tick();
  assert.deepEqual(a.log.gestures, [['poke', 'start', 'pad', 0.7, 0.5], ['poke', 'move', 'pad', 0.7, 0.3]], 'the map line\'s gesture (not the first declared), one move a frame');
  assert.equal(a.step('knob1', 0.1), true, 'another knob still goes to the values'); assert.equal(a.host.pad.view.x, 0.7);
  assert.deepEqual(a.win.__controls.buttons.map(b => [b.control, b.kind, b.lit]), [['button1', 'action', false], ['button2', 'action', false], ['button4', 'gesture', true]], 'published at once: the pad\'s button lit while held');
  a.btn(false); a.win.tick();
  assert.deepEqual(a.log.gestures.at(-1), ['poke', 'end', 'pad', 0.7, 0.3]);
  // switched away while held: pagehide ends it, once
  const b = make(); b.btn(true); b.win.tick(); b.step('knob11', -0.1);
  b.win.fire('pagehide');
  assert.deepEqual(b.log.gestures.map(g => g[1]), ['start', 'end']); assert.equal(b.host.gestures.view.active, 0);
  b.btn(false); b.win.tick(); b.host.dispose();
  assert.equal(b.log.gestures.length, 2, 'the release after it, and dispose, end nothing more');
  // disposed while held: the end before the scene is freed
  const c = make(); c.btn(true); c.win.tick(); c.host.dispose();
  assert.deepEqual(c.order.slice(-2), ['g:end', 'dispose']);
  assert.equal(c.host.clock.onButton, null); assert.equal(c.host.clock.onStep, null);
  // pressed and switched away in one frame: the scene never saw the start, so it gets no end either
  const d = make(); d.btn(true); d.win.fire('pagehide'); d.win.tick(); assert.deepEqual(d.log.gestures, []);
  // a bad name: reported, no pad, the buttons as before
  const e = make('?map=pad.nope');
  assert.equal(e.host.pad, null); assert.match(e.win.__controls.problems[0], /pad -> "nope": the scene declares no such gesture \(wind, poke\); ignored/);
  // no pad line: no pad
  assert.equal(make('?map=').host.pad, null); assert.equal(make('').host.pad, null);
});

test('host: importing it touches no globals (no window, document, location, rAF; no new globals)', () => {
  const probe = `
    const seen = [];
    for (const k of ['window', 'document', 'location', 'navigator', 'requestAnimationFrame', 'Clock', 'AudioIn', '__qa', '__panic'])
      Object.defineProperty(globalThis, k, { get() { seen.push(k); return undefined; }, set() { seen.push('set ' + k); }, configurable: true });
    const before = new Set(Reflect.ownKeys(globalThis));
    await import(${JSON.stringify('file://' + HOST)});
    const added = Reflect.ownKeys(globalThis).filter(k => !before.has(k)).map(String);
    console.log(JSON.stringify({ seen, added }));`;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', probe], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(out.trim().split('\n').pop()), { seen: [], added: [] });
});

// ---------------------------------------------------------------- one smoke per hosted scene: the real module
function fakeGL() {
  const live = new Set(), calls = {};
  const C = { COMPILE_STATUS: 1, LINK_STATUS: 2, ACTIVE_UNIFORMS: 3, FRAMEBUFFER_COMPLETE: 36053, TEXTURE0: 33984 };
  const gl = new Proxy({}, {
    get(_, k) {
      if (typeof k !== 'string') return undefined;
      if (k in C) return C[k];
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      if (k.startsWith('create')) return () => { const o = { kind: k.slice(6) }; live.add(o); return o; };
      if (k.startsWith('delete')) return o => { if (o) live.delete(o); };
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return (o, p) => (p === C.ACTIVE_UNIFORMS ? 0 : true);
      if (k === 'checkFramebufferStatus') return () => C.FRAMEBUFFER_COMPLETE;
      if (k === 'getExtension') return () => ({});
      if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return () => '';
      return () => { calls[k] = (calls[k] || 0) + 1; };
    },
  });
  return { gl, live, calls };
}
for (const name of Object.keys(MODS)) {
  test(`host smoke: scene.html?s=${name} loads the real module and draws frames (clock.js, audio-in.js, a stand-in GL)`, async () => {
    const { gl, live, calls } = fakeGL();
    const win = fakeWin(`?s=${name}&seed=7`), doc = fakeDoc({ gl, client: [1920, 1080] });
    const host = await bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) });
    assert.ok(!host.failed, String(host.errors));
    assert.equal(host.scene, MODS[name].default);
    for (let i = 0; i < 5; i++) win.tick();
    assert.deepEqual(win.__qa.errors, []); assert.deepEqual(win.calm, []);
    assert.ok((calls.drawArrays || 0) + (calls.drawElements || 0) > 0, 'drew');
    assert.ok(win.__qa.metrics && win.__qa.view, 'the scene reports its metrics');
    assert.equal(win.__qa.frame, 5, "audio-in's frame counter");
    assert.match(doc.els.get('hud').textContent, new RegExp('^' + ADAPTERS[name].hudName + ' · bar '));
    assert.ok(Number.isFinite(win.__qa[QA_OWN[name][0]].w), `__qa.${QA_OWN[name][0]}`);
    host.dispose();
    assert.equal(live.size, 0, 'dispose freed every GL object');
  });
}
