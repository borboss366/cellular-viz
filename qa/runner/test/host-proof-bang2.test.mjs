// The same-picture proof for 18 Little Bang 2 (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, stage 1, point 4): the old page
// (18-little-bang-2.html's own inline module script) and scene.html?s=18-little-bang-2 through the host, each run in node
// against a recording stand-in WebGL2 context, window, document and canvas, with the real clock.js and audio-in.js
// on a stand-in AudioContext. Same seed, the metronome at a fixed bpm, a stepped performance.now() and
// requestAnimationFrame driven here, the 960x540 capture size (?capture=1, dpr 1). Each run loads its own instance of
// the scene module (the default export is one shared instance per URL, so each run imports it under its own query).
// Compared per frame: every GL call with its arguments (uniform values, uploaded textures and buffers included), then
// __qa's fields and the HUD line. Nothing is written into the repo: the old page's script goes to a temp dir.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { bootHost } from '../../../experiments/scene-host.js';

const require = createRequire(import.meta.url);
const Clock = require('../../../experiments/clock.js');
const AudioIn = require('../../../experiments/audio-in.js');
const EXP = new URL('../../../experiments/', import.meta.url);
const NAME = '18-little-bang-2';
const PAGE = fs.readFileSync(new URL(`${NAME}.html`, EXP), 'utf8');
const HOST_PAGE = fs.readFileSync(new URL('scene.html', EXP), 'utf8');
const DT = 1000 / 60, BPM = 120, BAR_FRAMES = 120;   // 120 bpm, 4/4: a bar is 2 s, 120 frames at 60 fps

// ---------------------------------------------------------------- the recording stand-in WebGL2 context
// Every call is logged with its arguments as plain data: GL objects by kind and creation number, typed arrays copied
// at the call (the module reuses its uniform and instance arrays), locations by program and name. Uniform names come
// from the shader sources, so getActiveUniform / getUniformLocation give the module real locations.
function uniformNames(src) {
  const out = [];
  for (const m of src.matchAll(/\buniform\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+([^;]+);/g))
    for (const d of m[1].split(',')) { const a = /^\s*(\w+)\s*(\[[^\]]*\])?/.exec(d); if (a) out.push(a[2] ? a[1] + '[0]' : a[1]); }
  return out;
}
function recordingGL({ mutate = null } = {}) {
  const log = [], live = new Set(), n = {};
  const C = { COMPILE_STATUS: 0x8b81, LINK_STATUS: 0x8b82, ACTIVE_UNIFORMS: 0x8b86, FRAMEBUFFER_COMPLETE: 0x8cd5, TEXTURE0: 0x84c0 };
  const ser = v => {
    if (v && typeof v === 'object' && v.__gl) return v.__gl;
    if (ArrayBuffer.isView(v)) return { [v.constructor.name]: Array.from(v) };
    if (Array.isArray(v)) return v.map(ser);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ser(x)]));
    return v;
  };
  const obj = kind => { n[kind] = (n[kind] || 0) + 1; const o = { __gl: `${kind}#${n[kind]}` }; live.add(o); return o; };
  const special = {
    shaderSource(s, src) { s.src = src; },
    attachShader(p, s) { (p.uniforms = p.uniforms || []).push(...uniformNames(s.src)); },
    getShaderParameter: () => true, getProgramParameter: (p, k) => (k === C.ACTIVE_UNIFORMS ? [...new Set(p.uniforms)].length : true),
    getActiveUniform: (p, i) => ({ name: [...new Set(p.uniforms)][i], size: 1, type: 0 }),
    getUniformLocation: (p, name) => ({ __gl: `${p.__gl}.${name.replace(/\[0\]$/, '')}` }),
    checkFramebufferStatus: () => C.FRAMEBUFFER_COMPLETE, getExtension: name => ({ __gl: `ext:${name}` }),
    getShaderInfoLog: () => '', getProgramInfoLog: () => '',
  };
  const gl = new Proxy({}, {
    get(_, k) {
      if (typeof k !== 'string') return undefined;
      if (k in C) return C[k];
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      return (...args) => {
        let a = args.map(ser);
        if (mutate) a = mutate(k, a);
        let r;
        if (k.startsWith('create')) r = obj(k.slice(6));
        else if (k.startsWith('delete')) { if (args[0]) live.delete(args[0]); }
        else if (k in special) r = special[k](...args);
        log.push(r && r.__gl ? [k, ...a, '->', r.__gl] : [k, ...a]);
        return r;
      };
    },
  });
  return { gl, log, live };
}

// ---------------------------------------------------------------- stand-in window, document, canvas, AudioContext
function fakeEl(tag, id, all) {
  const listeners = {};
  const el = {
    tagName: tag.toUpperCase(), id, children: [], textContent: '', value: '', className: '', style: {}, onclick: null,
    classList: { set: new Set(), toggle(c, on) { if (on) this.set.add(c); else this.set.delete(c); }, contains(c) { return this.set.has(c); } },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    dispatch(t, ev = {}) { const e = { target: el, preventDefault() {}, ...ev }; if (t === 'click' && el.onclick) el.onclick(e); for (const f of [...(listeners[t] || [])]) f(e); },
    click() { el.dispatch('click'); },
  };
  return el;
}
// ids: the old page's static elements, or scene.html's (the host builds m1.., t1.. into #macros and #triggers)
function fakeDoc(ids) {
  const els = new Map();
  for (const id of ids) els.set(id, fakeEl(/^(play|mute|full|t\d)$/.test(id) ? 'button' : /^(bpm|m\d)$/.test(id) ? 'input' : 'div', id, els));
  const canvas = fakeEl('canvas', 'c', els);
  canvas.clientWidth = 960; canvas.clientHeight = 540; canvas.width = 300; canvas.height = 150;
  els.set('c', canvas);
  const createElement = tag => {
    const e = fakeEl(tag, '', els);
    let id = '';
    Object.defineProperty(e, 'id', { get: () => id, set: v => { id = v; if (v) els.set(v, e); }, enumerable: true });
    return e;
  };
  return { title: '', documentElement: { style: { setProperty() {} } }, getElementById: id => els.get(id) || null, createElement, els, canvas,
    fullscreenElement: null };
}
// the stepped frame clock: performance.now() holds still within a frame and moves DT between frames; rAF is driven here
function fakeWin(search, clockState) {
  const rafs = new Map(), listeners = {};
  let id = 0;
  const performance = { now: () => clockState.T, timeOrigin: 0 };
  const win = {
    performance, location: { search }, devicePixelRatio: 1, console: { error: e => win.consoleErrors.push(String(e)), warn() {}, log() {} },
    consoleErrors: [],
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    key(key) { const ev = { key, repeat: false, ctrlKey: false, metaKey: false, altKey: false, target: null, preventDefault() {} }; for (const f of [...(listeners.keydown || [])]) f(ev); },
    // panic.js's #88 helper (the page's drop hook calls it): the next bar d of an S-bar section
    __qaSectionDrop: (b, S, d) => { const k = Math.floor(b / S); return b - k * S < d ? k * S + d : (k + 1) * S + d; },
    runFrame() { const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(clockState.T); },
    get pending() { return rafs.size; },
  };
  return win;
}
// A stand-in AudioContext for clock.js and audio-in.js: currentTime follows the stepped clock; the analyser reads a
// fixed spectrum that is loud in the 60 ms after each beat and quiet otherwise, so the no-beat mode has a kick to follow
function fakeAudioContext(clockState) {
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
  const node = () => ({ connect() {}, disconnect() {}, start() {}, stop() {}, gain: param(), frequency: param(), buffer: null, type: '' });
  return class {
    constructor() { this.sampleRate = 48000; this.state = 'running'; this.destination = node(); this.outputLatency = 0; this.baseLatency = 0; }
    get currentTime() { return clockState.T / 1000; }
    resume() { return Promise.resolve(); }
    createGain() { return node(); } createOscillator() { return node(); } createBufferSource() { return node(); } createBiquadFilter() { return node(); }
    createBuffer(ch, len) { const d = new Float32Array(len); return { getChannelData: () => d }; }
    createAnalyser() {
      const a = { ...node(), fftSize: 2048, smoothingTimeConstant: 0.8 };
      Object.defineProperty(a, 'frequencyBinCount', { get: () => a.fftSize / 2 });
      a.getFloatFrequencyData = arr => { const ph = (clockState.T / 1000 * BPM / 60) % 1; arr.fill(ph < 0.12 ? -20 : -70); for (let i = 64; i < arr.length; i++) arr[i] = -90; };
      a.getFloatTimeDomainData = arr => arr.fill(0);
      return a;
    }
  };
}

// ---------------------------------------------------------------- the two pages
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'host-proof-bang2-'));
test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));
const scripts = html => [...html.matchAll(/<script(?:\s+type="module")?>([\s\S]*?)<\/script>/g)].map(m => m[1]);
// the old page's inline module script, its imports pointed at the real files (the scene module under its own query)
// and its body wrapped in a function of the page's globals, written to the temp dir
let nOld = 0;
async function loadOldPage(tag) {
  const [classic, mod] = scripts(PAGE);
  const lines = mod.split('\n'), imports = lines.filter(l => /^import /.test(l)), body = lines.filter(l => !/^import /.test(l)).join('\n');
  assert.equal(imports.length, 2, 'the old page imports the scene and its maths');
  const fixed = imports.map(l => l.replace(/'\.\/([\w.-]+\.mjs)'/, (_, f) => JSON.stringify(new URL(f, EXP).href + (f === `${NAME}.mjs` ? `?old-${tag}` : ''))));
  const file = path.join(TMP, `old-${++nOld}.mjs`);
  fs.writeFileSync(file, `${fixed.join('\n')}\nexport default function run(window, document, location, performance, requestAnimationFrame, Clock, AudioIn, console) {\n${body}\n}\n`);
  return { classic, run: (await import(pathToFileURL(file).href)).default };
}
const REAL = Object.fromEntries(['BroadcastChannel', 'navigator', 'location'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
const OLD_IDS = ['wrap', 'hud', 'panel', 'play', 'mute', 'full', 'm1', 'm1Out', 'm2', 'm2Out', 't1', 't2', 'bpm', 'bpmOut'];
const HOST_IDS = ['wrap', 'hud', 'panel', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut'];

// one run of a page: start it, press Play as panic.js does under ?capture=1, then `frames` frames; script(f, page)
// acts before frame f (keys, knobs). Returns the GL calls split per frame (index 0: load and init), __qa, the HUD lines.
async function runPage(kind, search, { tag, frames, script = () => {}, mutate = null, env = null }) {
  const clockState = { T: 1000 };
  const win = fakeWin(search, clockState), doc = fakeDoc(kind === 'old' ? OLD_IDS : HOST_IDS);
  const { gl, log, live } = recordingGL({ mutate });
  doc.canvas.getContext = (k, o) => { log.push(['getContext', k, o]); return gl; };
  const saved = { AudioContext: globalThis.AudioContext, performance: Object.getOwnPropertyDescriptor(globalThis, 'performance') };
  globalThis.AudioContext = fakeAudioContext(clockState);
  Object.defineProperty(globalThis, 'performance', { value: win.performance, configurable: true, writable: true });   // clock.js's pump reads it
  // the set entry's stand-ins (below): the conductor's channel, the line input, the page's location, for this run only
  const shared = env && env(clockState, search);
  if (shared) for (const [k, v] of Object.entries(shared.globals)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  const byFrame = [], huds = [];
  let page;
  try {
    if (kind === 'old') {
      const { classic, run } = await loadOldPage(tag);
      new Function('window', classic)(win);
      run(win, doc, win.location, win.performance, f => win.requestAnimationFrame(f), Clock, AudioIn, win.console);
      doc.els.get('play').click();   // panic.js under ?capture=1, just after DOMContentLoaded
    } else {
      const [classic] = scripts(HOST_PAGE);
      new Function('window', classic)(win);
      win.__capture = { on: true, played: true };   // panic.js pressed Play before the dynamic import landed: the host presses it again
      win.Clock = Clock; win.AudioIn = AudioIn;
      page = await bootHost({ window: win, document: doc, importer: n => import(new URL(`${n}.mjs`, EXP).href + `?host-${tag}`) });
      assert.ok(!page.failed, String(page.errors));
    }
    byFrame.push(log.splice(0));
    for (let f = 1; f <= frames; f++) {
      clockState.T += DT;
      script(f, win, shared);
      if (shared) shared.feed();
      win.runFrame();
      // a browser settles promises between frames: the line input opens after the first frame starts the clock
      if (shared) await new Promise(r => setImmediate(r));
      byFrame.push(log.splice(0));
      huds.push(doc.els.get('hud').textContent);
    }
    const qa = win.__qa;
    const snap = snapshotQa(qa);
    if (page) page.dispose(); else qa.clock.stop();   // the old page never disposes: its clock is stopped, its frames no longer run
    return { byFrame, qa, snap, keys: Object.keys(qa), huds, live, errors: [...qa.errors, ...win.consoleErrors] };
  } finally {
    globalThis.AudioContext = saved.AudioContext;
    Object.defineProperty(globalThis, 'performance', saved.performance);
    if (shared) for (const k of Object.keys(shared.globals)) { if (REAL[k]) Object.defineProperty(globalThis, k, REAL[k]); else delete globalThis[k]; }
  }
}
// __qa as data: functions by name, the clock by its source and bpm (each run has its own clock object)
function snapshotQa(qa) {
  const out = {};
  for (const k of Object.keys(qa)) {
    const v = qa[k];
    if (typeof v === 'function') out[k] = 'function';
    else if (k === 'clock') out[k] = { source: v.source, playing: v.playing, bpm: v.settings.bpm, lateStats: v.lateStats };
    else out[k] = JSON.parse(JSON.stringify(v === undefined ? null : v));
  }
  return out;
}

// the first differing GL call: frame, call index, the two calls
function firstDiff(a, b) {
  for (let f = 0; f < Math.max(a.length, b.length); f++) {
    const x = a[f] || [], y = b[f] || [];
    for (let i = 0; i < Math.max(x.length, y.length); i++)
      if (JSON.stringify(x[i]) !== JSON.stringify(y[i])) return { frame: f, call: i, old: x[i], host: y[i] };
  }
  return null;
}
const countCalls = r => r.byFrame.reduce((s, f) => s + f.length, 0);

async function prove(label, query, { frames, script, check = [], env = null }) {
  const old = await runPage('old', `?${query}`, { tag: label, frames, script, env });
  const host = await runPage('host', `?s=${NAME}&${query}`, { tag: label, frames, script, env });
  assert.deepEqual(old.errors, [], 'the old page ran clean'); assert.deepEqual(host.errors, [], 'the host ran clean');
  const d = firstDiff(old.byFrame, host.byFrame);
  assert.equal(d, null, `${label}: the first differing GL call: ${JSON.stringify(d)}`);
  for (const f of check) assert.ok(old.byFrame[f].some(c => c[0] === 'drawArrays'), `${label}: frame ${f} drew`);
  assert.equal(old.byFrame.length, frames + 1);
  // the stream is worth comparing: uniforms reach real locations with numbers, and the metronome is playing
  const last = old.byFrame[frames];
  assert.ok(last.some(c => c[0] === 'uniform1f' && /^Program#1\.uGlow$/.test(c[1]) && Number.isFinite(c[2])), `${label}: uniform values recorded`);
  assert.ok(old.snap.clock.playing && host.snap.clock.playing && old.snap.beatLog.length > 0, `${label}: the metronome plays`);
  streams[label] = old.byFrame;
  return { old, host, calls: countCalls(old) };
}

const BASE = 'seed=7&capture=1&bpm=120';
const totals = {}, streams = {};

// ---------------------------------------------------------------- the proof
test('proof 18b: 8 frames across one bar draw the same GL calls (and every frame on the way, with both triggers)', async () => {
  // a bar of warm-up, then bar 1 (a crossing on its downbeat, a kick every beat); flare (X) and crossing (Z) by key
  const eighth = Array.from({ length: 8 }, (_, i) => BAR_FRAMES + 1 + i * BAR_FRAMES / 8);
  const r = await prove('bar', BASE, { frames: 2 * BAR_FRAMES + 1, check: eighth, script: (f, w) => { if (f === 30) w.key('x'); if (f === 200) w.key('z'); } });
  totals.bar = r.calls;
  // the bar's frames show what the proof is about: tracks uploaded after the downbeat, rings in the tube uniforms
  const sub = eighth.flatMap(f => r.old.byFrame[f]).filter(c => c[0] === 'bufferSubData');
  assert.ok(sub.length > 0 && sub[0][3].Float32Array.some(x => x !== 0), 'the crossing\'s tracks are uploaded and compared');
  assert.ok(r.old.snap.bang.collisions >= 2 && r.old.snap.bang.kicksStarted >= 6, JSON.stringify(r.old.snap.bang));
  assert.deepEqual(r.old.snap.triggerLog.map(e => e.fired), [true, true]);
});

test('proof 18b: one frame in no-beat mode (?qaConfidence=0) draws the same GL calls', async () => {
  const r = await prove('nobeat', `${BASE}&qaConfidence=0`, { frames: BAR_FRAMES, check: [BAR_FRAMES] });
  totals.nobeat = r.calls;
  assert.equal(r.old.snap.beatWeight.w, 0, 'no-beat mode'); assert.ok(r.old.snap.bang.kicksFromEnergy > 0, 'the rings follow the music\'s own kick');
});

// MACROS: macro 1 speed (?speed=, the page's alias; its knob is ?speedKnob through clock.knobs) and macro 2 intensity
// (?macro2=, no knob on the page)
for (const [label, query] of [['speed0', 'speed=0'], ['speed1', 'speed=1'], ['intensity0', 'macro2=0'], ['intensity1', 'macro2=1']]) {
  test(`proof 18b: a knob end (${query}) draws the same GL calls`, async () => {
    const r = await prove(label, `${BASE}&${query}`, { frames: 60, check: [60] });
    totals[label] = r.calls;
    const m = r.old.snap.macros;
    assert.equal(label.startsWith('speed') ? m[0].value : m[1].value, +query.slice(-1));
    // the two ends draw differently, so the comparison sees the knob
    const other = { speed0: 'speed1', speed1: 'speed0', intensity0: 'intensity1', intensity1: 'intensity0' }[label];
    if (streams[other]) assert.notEqual(firstDiff(streams[other], streams[label]), null, `${label} and ${other} differ`);
  });
}
// the speed knob itself: clock.knob 2 (?speedKnob=2, the default) at rest at 0.5, then turned to 0 and to 1 (the
// pick-up takes it once it moves); the beat knob's ends as ?beatGain=0 and 3 (the metronome has no knobs to turn)
test('proof 18b: the speed knob turned to each end through clock.knobs and the pick-up draws the same GL calls', async () => {
  const knobs = Array(8).fill(null);
  const script = (f, w) => {
    if (f === 1) Object.defineProperty(w.__qa.clock, 'knobs', { get: () => knobs.slice(), configurable: true });
    knobs[1] = f < 20 ? 0.5 : f < 80 ? 0 : 1;
  };
  const r = await prove('speedKnob', BASE, { frames: 140, check: [79, 140], script });
  totals.speedKnob = r.calls;
  assert.equal(r.old.snap.bang.controls.speed, 1); assert.equal(r.host.snap.bang.controls.speed, 1);
});
for (const g of [0, 3]) {
  test(`proof 18b: the beat knob's end (?beatGain=${g}) draws the same GL calls`, async () => {
    const r = await prove(`beat${g}`, `${BASE}&beatGain=${g}`, { frames: 60, check: [60] });
    totals[`beat${g}`] = r.calls;
    assert.equal(r.old.snap.beat.g, g);
    if (streams[`beat${3 - g}`]) assert.notEqual(firstDiff(streams.beat0, streams.beat3), null, 'beat 0 and 3 differ');
  });
}

// ---------------------------------------------------------------- the set entry's own query (stage 2)
// The show opens Little Bang Tunnel with set.json's entry: ?clock=shared&audio=line&in=BlackHole&capture=1&beatKnob=1
// and its knob options, read here from set.json itself (with or without the switch to scene.html), so the proof
// follows the entry. Stand-ins, the same on both runs: the conductor (clock.js's own Clock.publish over a recording
// BroadcastChannel, a locked 120-bpm clock from the first frame, the controller's knob row), and the line input
// (navigator.mediaDevices with the Mac's microphone first and "BlackHole 2ch", so ?in= does the picking; its stream
// into the analyser above). location is the page's, so clock.js and audio-in.js read the entry's options as in a browser.
const SetLib = require('../../../experiments/set.js');
const SET = JSON.parse(fs.readFileSync(new URL('set.json', EXP), 'utf8'));
const ENTRY = SET.scenes.find(e => e.name === 'Little Bang Tunnel');
const entryQuery = () => {
  const u = new URL(SetLib.buildUrl(SET, ENTRY), 'http://x/');
  assert.ok(ENTRY.page === `${NAME}.html` || (ENTRY.page === 'scene.html' && u.searchParams.get('s') === NAME), 'the entry opens Little Bang Tunnel: ' + ENTRY.page);
  u.searchParams.delete('s');
  return u.searchParams.toString();
};
const KNOB_OF = Object.fromEntries(Object.entries(ENTRY.query).filter(([k]) => /Knob$/.test(k)).map(([k, v]) => [k.slice(0, -4), +v]));
const showEnv = (clockState, search) => {
  const chans = [];
  class FakeChannel { constructor(name) { this.name = name; this.onmessage = null; chans.push(this); } postMessage() {} close() {} }
  const t0 = clockState.T, beats = () => (clockState.T - t0) / 1000 * BPM / 60;
  const conductor = { ctx: {}, playing: true, jumps: [], settings: { bpb: 4 }, now: () => beats(),
    read() { const b = beats(); return { beats: b, bpm: BPM, phase: b % 1, bar: Math.floor(b / 4), beatInBar: Math.floor(b % 4), confidence: 1 }; },
    get trackerState() { return { state: 'locked' }; } };
  const pub = Clock.publish(conductor, { post: m => { for (const c of chans) if (c.name === 'cellular-viz-clock' && c.onmessage) c.onmessage({ data: m }); }, epochNow: () => clockState.T, timers: false });
  const devs = [{ kind: 'audioinput', deviceId: 'default', label: 'MacBook Pro Microphone', groupId: 'm' }, { kind: 'audioinput', deviceId: 'bh2', label: 'BlackHole 2ch', groupId: 'g' }];
  const navigator = { mediaDevices: { enumerateDevices: async () => devs, getUserMedia: async c => ({ constraints: c, getTracks: () => [] }) } };
  globalThis.AudioContext.prototype.createMediaStreamSource = function (stream) { return { stream, connect() {}, disconnect() {} }; };
  return { pub, knobs: Array(8).fill(null), globals: { BroadcastChannel: FakeChannel, navigator, location: { search } },
    feed() { pub.setKnobs(this.knobs); pub.tick(); } };
};
// prove() on the entry's URL, then __qa as well: the same fields, each the same value
async function proveEntry(label, extra, opts) {
  const r = await prove(label, entryQuery() + extra, { ...opts, env: showEnv });
  assert.deepEqual([...r.host.keys].sort(), [...r.old.keys].sort(), `${label}: the same __qa fields`);
  for (const k of r.old.keys) assert.deepEqual(r.host.snap[k], r.old.snap[k], `${label}: __qa.${k}`);
  for (const x of [r.old, r.host]) {
    assert.equal(x.qa.clock.source, 'shared', `${label}: the shared clock`);
    assert.equal(x.qa.clock.sharedState.state, 'locked', `${label}: locked to the conductor`);
    assert.equal(x.qa.audioIn.source, 'line', `${label}: the line input`);
    assert.equal(x.qa.audioIn.status, 'line', `${label}: the line is open: ${JSON.stringify(x.qa.audioIn)}`);
    assert.equal(x.qa.audioIn.device.deviceId, 'bh2', `${label}: ?in=BlackHole picked, by its id`);
  }
  totals[label] = r.calls;
  return r;
}

test('proof 18b, the set entry: two bars on the shared clock and the line input, both triggers', async () => {
  const r = await proveEntry('entry-bar', '', { frames: 2 * BAR_FRAMES + 1, check: [BAR_FRAMES, 2 * BAR_FRAMES],
    script: (f, w) => { if (f === 30) w.key('x'); if (f === 200) w.key('z'); } });
  assert.ok(r.old.snap.bang.collisions >= 2 && r.old.snap.bang.kicksStarted >= 6, JSON.stringify(r.old.snap.bang));
  assert.deepEqual(r.old.snap.triggerLog.map(e => e.fired), [true, true]);
});

test('proof 18b, the set entry: no-beat mode (&qaConfidence=0), one bar', async () => {
  const r = await proveEntry('entry-nobeat', '&qaConfidence=0', { frames: BAR_FRAMES, check: [BAR_FRAMES] });
  assert.equal(r.old.snap.beatWeight.w, 0, 'no-beat mode');
});

// each knob the entry names, plus the beat (beatKnob=1 from the defaults), at both ends: the conductor's row holds
// 0.5 from the start, then the end from frame 20, through the pick-up
test('proof 18b, the set entry: its knobs are the ones these tests turn', () => {
  assert.deepEqual(KNOB_OF, { speed: 2 }); assert.equal(SET.defaults.beatKnob, '1');
});
for (const [knob, n] of [['beat', 1], ...Object.entries(KNOB_OF)]) for (const v of [0, 1]) {
  test(`proof 18b, the set entry: knob ${n} (${knob}) at ${v}, from the conductor`, async () => {
    const r = await proveEntry(`entry-${knob}Knob${v}`, '', { frames: 60, check: [60],
      script: (f, w, sh) => { sh.knobs[n - 1] = f < 20 ? 0.5 : v; } });
    if (knob === 'beat') assert.equal(r.old.snap.beat.g, v ? 3 : 0); else assert.equal(r.old.snap.bang.controls[knob], v);
    // the two ends draw differently, so the comparison sees the knob
    const other = streams[`entry-${knob}Knob${1 - v}`];
    if (other) assert.notEqual(firstDiff(other, streams[`entry-${knob}Knob${v}`]), null, `${knob} 0 and 1 differ`);
  });
}

test('proof 18b: __qa has the same fields with the same values on both pages; the HUD lines are the same', async () => {
  const script = (f, w) => { if (f === 30) w.key('x'); if (f === 70) w.key('z'); };
  const old = await runPage('old', `?${BASE}`, { tag: 'qa', frames: 150, script });
  const host = await runPage('host', `?s=${NAME}&${BASE}`, { tag: 'qa', frames: 150, script });
  assert.deepEqual([...host.keys].sort(), [...old.keys].sort(), 'the same field names');
  for (const k of old.keys) assert.deepEqual(host.snap[k], old.snap[k], `__qa.${k}`);
  assert.deepEqual(host.huds, old.huds, 'the HUD lines');
  // the only difference: the order of the keys (the host puts crossings after setRenderScale)
  const moved = old.keys.filter((k, i) => host.keys[i] !== k);
  assert.ok(moved.every(k => ['crossings', 'view', 'metrics', 'macros', 'triggerLog', 'triggerEnv', 'setRenderScale'].includes(k)), String(moved));
  assert.equal(old.live.size > 0, true);
  assert.equal(host.live.size, 0, 'the host\'s dispose freed every GL object');
  console.log(`# host-proof-bang2: GL calls compared per run (old = host): ${JSON.stringify(totals)}; __qa fields ${old.keys.length}`);
});
