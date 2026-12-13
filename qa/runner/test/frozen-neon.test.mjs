// The frozen record of 29 Neon Tunnel on the scene host (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, "After a scene has
// been played on the host"). Until stage 2's clean-up this was host-proof-neon: the old page 29-neon-tunnel.html and
// scene.html?s=29-neon-tunnel ran side by side and were compared call for call. The old page is deleted; its last
// proof passed at the commit the record names, and the host's side of every case was recorded then (frozen-lib.mjs):
// a hash per frame of every GL call with its arguments (uniform values, uploads; frame 0 is getContext to Play), and
// a hash of the __qa fields, __modules and the HUD line at the end. This test runs the host side only and compares.
// Regenerate (a decision that the picture changed on purpose): FROZEN_RECORD=neon node --test qa/runner/test/frozen-neon.test.mjs
// scene.html?s=29-neon-tunnel (scene.html's first inline script, then the host through bootHost) runs in node against
// a recording stand-in WebGL2 context, a stand-in window, document, canvas and AudioContext, and the real clock.js and
// audio-in.js: seed 7, the metronome at a fixed bpm, one stepped performance.now() and a requestAnimationFrame the
// test drives, the canvas at 960x540 with ?capture=1 and dpr 1.
//   the bar:      3 bars from Play, every frame; the 8 frames on the eighths of bar 2 are checked to draw and to differ
//                 from each other
//   no-beat:      ?qaConfidence=0 (the page's own QA option), to the last frame of bar 2
//   knob ends:    ?speed= ?turn= ?change= ?macro4= at 0 and 1: the macro each knob falls back to. On ?clock=metronome
//                 clock.knobs is all null (only ?clock=shared fills it), so ?<name>Knob reads null and the host takes
//                 the macro; the pick-up itself is the host test's (scene-host.test.mjs).
// Each run imports its own copy of the scene module (29-neon-tunnel.mjs?host-<case>): the default export is one shared
// instance per module load.
import { entryControls, moveTo, stage3Env } from './entry-knobs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { bootHost } from '../../../experiments/scene-host.js';
import { frozen } from './frozen-lib.mjs';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const EXP = new URL('../../../experiments/', import.meta.url);
const read = f => fs.readFileSync(new URL(f, EXP), 'utf8');
const scripts = html => [...html.matchAll(/<script(?: type="module")?>([\s\S]*?)<\/script>/g)].map(m => m[1]);

const T0 = 1000, DT = 1000 / 60, BPM = 120, BAR_MS = 4 * 60000 / BPM;
const W = 960, H = 540;
const BASE = `seed=7&bpm=${BPM}&capture=1`;

// ---------------------------------------------------------------- the stepped time and the AudioContext
// one clock for everything: performance.now() (the pages, clock.js and audio-in.js read it), rAF's argument and the
// AudioContext's currentTime (seconds since load)
function makeTime() {
  const tm = { T: T0 };
  tm.performance = { now: () => tm.T, timeOrigin: 0 };
  return tm;
}
// a spectrum that moves with the audio time (a low bump on each beat, a high one on each eighth), so energy and the
// no-beat kicks and sparks have something to read
function fakeAudioContext(tm) {
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = extra => ({ connect() {}, disconnect() {}, ...extra });
  const ctx = {
    get currentTime() { return (tm.T - T0) / 1000; }, sampleRate: 48000, outputLatency: 0.02, baseLatency: 0.005, destination: {}, state: 'running',
    resume() {},
    createGain: () => node({ gain: param() }),
    createOscillator: () => node({ frequency: param(), start() {}, stop() {} }),
    createBufferSource: () => node({ buffer: null, start() {}, stop() {} }),
    createBiquadFilter: () => node({ type: '', frequency: { value: 0 } }),
    createBuffer: (ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createMediaStreamSource: stream => node({ stream }),   // ?audio=line (the set entry): the stream into the analyser
    createAnalyser: () => node({
      fftSize: 2048, smoothingTimeConstant: 0, get frequencyBinCount() { return this.fftSize / 2; },
      getFloatFrequencyData(db) {
        const ct = ctx.currentTime, beat = (ct * BPM / 60) % 1, eighth = (ct * BPM / 30) % 1;
        for (let i = 0; i < db.length; i++) db[i] = i < 12 ? -90 + 70 * Math.exp(-5 * beat) : i > 300 ? -95 + 50 * Math.exp(-10 * eighth) : -100;
      },
      getFloatTimeDomainData(w) { w.fill(0); },
    }),
  };
  return ctx;
}
// the real clock.js, with its node hooks: a stand-in AudioContext, no setInterval (the pump books what is due on every
// read, as in the browser), the stepped time. Both pages call Clock.create({ source, settings }) and get this.
function makeClock(tm, made) {
  return { ...RealClock, create: o => { const c = RealClock.create({ ...o, audioContext: () => fakeAudioContext(tm), timers: false, pump: true, now: tm.performance.now }); made.push(c); return c; } };
}

// ---------------------------------------------------------------- the recording WebGL2
const GLC = { COMPILE_STATUS: 0x8b81, LINK_STATUS: 0x8b82, ACTIVE_UNIFORMS: 0x8b86, FRAMEBUFFER_COMPLETE: 0x8cd5, TEXTURE0: 0x84c0, TEXTURE_2D: 0x0de1, FRAMEBUFFER: 0x8d40,
  VERTEX_SHADER: 0x8b31, FRAGMENT_SHADER: 0x8b30, TRIANGLES: 4, RGBA: 0x1908, RGBA8: 0x8058, RGBA16F: 0x881a, HALF_FLOAT: 0x140b, UNSIGNED_BYTE: 0x1401 };
// every call with its arguments in order; objects the context made are named by kind and number, typed arrays
// copied as plain numbers (uniform values, uploads), so the stream is a list of plain values
function recordingGL() {
  const log = [], ids = new Map(), srcOf = new Map(), progShaders = new Map(), progUniforms = new Map();
  let n = 0;
  const made = kind => { const o = { kind, id: ++n }; ids.set(o, `${kind}#${o.id}`); return o; };
  const arg = a => {
    if (a && typeof a === 'object' && ids.has(a)) return ids.get(a);
    if (ArrayBuffer.isView(a)) return { [a.constructor.name]: Array.from(a) };
    if (Array.isArray(a)) return a.map(arg);
    if (typeof a === 'string' && a.length > 80) return `<${a.length} chars>`;   // shader sources: recorded below by hash
    return a;
  };
  // the uniforms a shader declares (`uniform vec2 a, b[4];`), named as getActiveUniform names them (arrays as a[0])
  const uniformsIn = src => [...src.matchAll(/\buniform\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+([^;]+);/g)]
    .flatMap(m => m[1].split(',').map(s => s.trim()).map(s => { const a = /^(\w+)\s*(\[[^\]]*\])?$/.exec(s); return a ? a[1] + (a[2] ? '[0]' : '') : s; }));
  const own = {
    getShaderParameter: () => true, getProgramParameter: (p, k) => (k === GLC.ACTIVE_UNIFORMS ? (progUniforms.get(p) || []).length : true),
    checkFramebufferStatus: () => GLC.FRAMEBUFFER_COMPLETE, getExtension: name => (name === 'EXT_color_buffer_float' ? {} : null),
    getShaderInfoLog: () => '', getProgramInfoLog: () => '',
    shaderSource: (s, src) => { srcOf.set(s, src); return [s, src.length + ':' + hash(src)]; },
    attachShader: (p, s) => { (progShaders.get(p) || progShaders.set(p, []).get(p)).push(s); },
    linkProgram: p => { progUniforms.set(p, [...new Set((progShaders.get(p) || []).flatMap(s => uniformsIn(srcOf.get(s) || '')))]); },
    getActiveUniform: (p, i) => ({ name: progUniforms.get(p)[i], size: 1, type: 0 }),
    getUniformLocation: (p, name) => { const o = made('loc'); ids.set(o, `${ids.get(p)}.${name}`); return o; },
  };
  const gl = new Proxy({}, {
    get(_, k) {
      if (typeof k !== 'string') return undefined;
      if (k in GLC) return GLC[k];
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      return (...a) => {
        let ret;
        if (k.startsWith('create')) ret = made(k.slice(6));
        const shown = k === 'shaderSource' ? own.shaderSource(...a) : null;
        if (k !== 'shaderSource' && own[k]) ret = own[k](...a);
        log.push([k, ...(shown ? shown.map(arg) : a.map(arg)), ...(ret !== undefined ? ['=>', arg(ret)] : [])]);
        return ret;
      };
    },
  });
  return { gl, log };
}
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }

// ---------------------------------------------------------------- the window, document and canvas
function fakeEl(tag, id, els) {
  const listeners = {};
  const el = {
    tagName: tag.toUpperCase(), children: [], textContent: '', value: '', className: '', style: {}, onclick: null,
    classList: { set: new Set(), toggle(c, on) { if (on) this.set.add(c); else this.set.delete(c); } },
    appendChild(c) { el.children.push(c); return c; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    click() { const ev = { target: el, preventDefault() {} }; if (el.onclick) el.onclick(ev); for (const f of [...(listeners.click || [])]) f(ev); },
  };
  let myId = '';
  Object.defineProperty(el, 'id', { get: () => myId, set: v => { myId = v; if (v) els.set(v, el); }, enumerable: true });
  el.id = id;
  return el;
}
// scene.html has only #macros and #triggers (the host builds the rest with createElement)
function fakeDoc(gl) {
  const els = new Map();
  for (const id of ['wrap', 'hud', 'panel', 'macros', 'triggers']) fakeEl('div', id, els);
  for (const id of ['play', 'mute', 'full']) fakeEl('button', id, els);
  fakeEl('input', 'bpm', els); fakeEl('output', 'bpmOut', els);
  const canvas = fakeEl('canvas', 'c', els);
  canvas.clientWidth = W; canvas.clientHeight = H; canvas.width = 300; canvas.height = 150;
  canvas.contexts = [];
  canvas.getContext = (kind, opts) => { canvas.contexts.push([kind, opts]); return gl; };
  return { title: '', documentElement: { style: { setProperty() {} } }, getElementById: id => els.get(id) || null, createElement: tag => fakeEl(tag, '', els), els };
}
function fakeWin(tm, search) {
  let id = 0;
  const rafs = new Map(), listeners = {}, errors = [];
  return {
    performance: tm.performance, location: { search }, devicePixelRatio: 1, console: { error: e => errors.push(String(e)), warn() {}, log() {} },
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    __panic: { calm: r => errors.push('calm ' + r) }, __panicError: () => errors.push('panicError'),
    // panic.js's section helper, which both pages' drop hooks call
    __qaSectionDrop: (b, S, d) => { const k = Math.floor(b / S); return b - k * S < d ? k * S + d : (k + 1) * S + d; },
    tick() { tm.T += DT; const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(tm.T); },
    consoleErrors: errors,
  };
}

// ---------------------------------------------------------------- the page
const HOST_SCRIPTS = scripts(read('scene.html'));
const inline = (src, win) => new Function('window', src)(win);

// one run of one page: load, press Play (as panic.js does under ?capture=1, just after load), then `frames` frames
async function runPage(query, frames, tag, { env = null, steps = () => {} } = {}) {
  const tm = makeTime(), clocks = [], { gl, log } = recordingGL();
  const savedPerf = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  Object.defineProperty(globalThis, 'performance', { value: tm.performance, configurable: true, writable: true });   // clock.js and audio-in.js read root.performance
  const search = '?s=29-neon-tunnel&' + query;
  const shared = env && env(tm, search);
  const saved = shared ? Object.fromEntries(Object.keys(shared.globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)])) : {};
  if (shared) for (const [k, v] of Object.entries(shared.globals)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  try {
    const win = fakeWin(tm, search), Clock = makeClock(tm, clocks);
    const doc = fakeDoc(gl);
    win.Clock = Clock; win.AudioIn = RealAudioIn;
    inline(HOST_SCRIPTS[0], win);
    assert.match(HOST_SCRIPTS[HOST_SCRIPTS.length - 1], /bootHost\(\{ window, document \}\)/, "scene.html's module script is what this proof calls");
    const host = await bootHost({ window: win, document: doc, importer: n => import(new URL(`${n}.mjs?host-${tag}`, EXP).href) });
    assert.ok(!host.failed, String(host.errors));
    doc.els.get('play').click();
    const marks = [log.length];   // marks[i]: where frame i starts in the stream (0: getContext to Play)
    for (let f = 0; f < frames; f++) { steps({ win, f, shared }); if (shared) shared.feed(); win.tick(); marks.push(log.length); }
    const out = { log: log.slice(), marks, win, doc, playing: clocks[0].playing, contexts: doc.els.get('c').contexts, canvas: [doc.els.get('c').width, doc.els.get('c').height], qa: snapshotQa(win.__qa), modules: plain(win.__modules), hud: doc.els.get('hud').textContent };
    // the line input opens through promises (device list, stream): let them settle while this run's stand-ins are
    // installed, after the snapshot (host-proof-neon read the input's state after the second page's run)
    if (shared) for (let i = 0; i < 50; i++) await new Promise(r => setImmediate(r));
    host.dispose();
    return out;
  } finally {
    if (savedPerf) Object.defineProperty(globalThis, 'performance', savedPerf); else delete globalThis.performance;
    for (const [k, d] of Object.entries(saved)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
  }
}

// __qa as plain values: functions by their arity, the clock by its state that the box's rows read, cycles cut
function plain(v, seen = new WeakSet(), depth = 0) {
  if (typeof v === 'function') return `<fn/${v.length}>`;
  if (v === null || typeof v !== 'object') return typeof v === 'number' && !Number.isFinite(v) ? String(v) : v;
  if (ArrayBuffer.isView(v)) return Array.from(v);
  if (seen.has(v) || depth > 6) return '<seen>';
  seen.add(v);
  if (Array.isArray(v)) return v.map(x => plain(x, seen, depth + 1));
  const o = {};
  for (const k of Object.keys(v)) { let x; try { x = v[k]; } catch (e) { x = `<throws ${e.message}>`; } o[k] = plain(x, seen, depth + 1); }
  return o;
}
function snapshotQa(qa) {
  const o = {};
  for (const k of Object.keys(qa)) {
    if (k === 'clock') { const c = qa.clock; o.clock = plain({ source: c.source, playing: c.playing, step: c.step, read: c.read(), hitLog: c.hitLog.length, lateStats: c.lateStats }); continue; }
    o[k] = plain(qa[k]);
  }
  return o;
}

// ---------------------------------------------------------------- the comparison with the record
const record = frozen('neon');
// a run's stream cut at its marks: frame 0 is getContext to Play, then frame 1, 2, …
const framesOf = r => [r.log.slice(0, r.marks[0]), ...r.marks.slice(1).map((m, i) => r.log.slice(r.marks[i], m))];
// what host-proof-neon compared, the host's side: every GL call in its frame, __qa, __modules and the HUD line
async function prove(tag, query, frames, opts) {
  const host = await runPage(query, frames, tag, opts);
  assert.deepEqual(host.win.consoleErrors, [], 'no errors');
  assert.deepEqual(host.contexts, [['webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false }]]);
  assert.deepEqual(host.canvas, [W, H], 'the capture size');
  assert.equal(host.playing, true, 'the clock plays');
  assert.ok(host.log.slice(host.marks.at(-2)).some(c => c[0] === 'drawArrays'), 'the last frame drew');
  const { calls } = record.check(tag, framesOf(host), { qa: host.qa, modules: host.modules, hud: host.hud });
  assert.equal(calls, host.log.length);
  return { host, calls };
}

// the frame whose rAF time is the first at or after ms after Play; a frame's calls in a run
const frameAt = ms => Math.ceil(ms / DT - 1e-9);
const callsOf = (r, f) => r.log.slice(r.marks[f - 1], r.marks[f]);
const ONE = frameAt(2 * BAR_MS);   // the no-beat and knob frame: the last of bar 2 (by then every knob end shows)
const totals = [];
let defaultOne = null;   // the default run's calls in frame ONE, which each knob end must change

test('frozen 29: one bar at the default knobs, 8 frames on its eighths (and every frame from load)', async () => {
  const frames = frameAt(3 * BAR_MS);
  const { host, calls } = await prove('bar', BASE, frames);
  const eighths = Array.from({ length: 8 }, (_, k) => frameAt(BAR_MS + k * BAR_MS / 8));
  const seen = new Set();
  for (const [k, f] of eighths.entries()) {
    const s = callsOf(host, f);
    assert.ok(s.some(c => c[0] === 'drawArrays') && s.some(c => c[0].startsWith('uniform')), `eighth ${k} (frame ${f}) drew with uniforms`);
    seen.add(JSON.stringify(s));
  }
  assert.equal(seen.size, 8, 'the 8 frames differ from each other (the picture moves)');
  assert.ok(host.qa.tunnel.kicksStarted > 0 && host.qa.beatLog.length > 0, "the metronome's kicks reached the scene");
  defaultOne = JSON.stringify(callsOf(host, ONE));
  totals.push(['bar', calls, frames]);
});

test('frozen 29: no-beat mode (?qaConfidence=0), the last frame of bar 2', async () => {
  const { host, calls } = await prove('nobeat', BASE + '&qaConfidence=0', ONE);
  assert.equal(host.qa.beatWeight.forced, 0, 'the confidence is forced to 0');
  assert.equal(host.qa.tunnel.w, 0, 'the beat weight is 0');
  assert.ok(host.qa.tunnel.kicksFromEnergy > 0, "the music's own kicks fire the rings");
  assert.notEqual(JSON.stringify(callsOf(host, ONE)), defaultOne, 'no-beat mode changes the frame');
  totals.push(['nobeat', calls, ONE]);
});

for (const [name, opt] of [['speed', 'speed'], ['turn', 'turn'], ['change', 'change'], ['intensity', 'macro4']]) {
  for (const end of [0, 1]) {
    test(`frozen 29: knob ${name} at ${end} (?${opt}=${end}), the last frame of bar 2`, async () => {
      const { host, calls } = await prove(`${name}${end}`, `${BASE}&${opt}=${end}`, ONE);
      assert.equal(host.qa.macros.find(x => x.name === name).value, end, `macro ${name} at ${end}`);
      if (name !== 'intensity') assert.equal(host.qa.tunnel.controls[name], end, 'the frame got it');
      assert.notEqual(JSON.stringify(callsOf(host, ONE)), defaultOne, `${name} at ${end} changes the frame`);
      totals.push([`${name}${end}`, calls, ONE]);
    });
  }
}

// ---------------------------------------------------------------- the set entry's own query (stage 2)
// The show opens Neon Tunnel with set.json's entry: ?clock=shared&audio=line&in=BlackHole&capture=1&beatKnob=1 and
// its knob options, read here from set.json itself, so the proof follows
// the entry. Stand-ins: the conductor (clock.js's own Clock.publish over a recording
// BroadcastChannel, a locked clock at BPM from the first frame, the controller's knob row), and the line input
// (navigator.mediaDevices with the Mac's microphone first and "BlackHole 2ch", so ?in= does the picking). location
// is the page's from load, so clock.js and audio-in.js read the entry's options as in a browser.
const SetLib = require('../../../experiments/set.js');
const SET = JSON.parse(read('set.json'));
const ENTRY = SET.scenes.find(e => e.name === 'Neon Tunnel');
const entryQuery = () => {
  const u = new URL(SetLib.buildUrl(SET, ENTRY), 'http://x/');
  assert.ok(ENTRY.page === 'scene.html' && u.searchParams.get('s') === '29-neon-tunnel', 'the entry opens Neon Tunnel: ' + ENTRY.page);
  u.searchParams.delete('s');
  return u.searchParams.toString();
};
const CONTROL_OF = entryControls(SET, ENTRY);   // the entry's map, as the page resolves it (entry-knobs.mjs; controls stage 3)
const showEnv = (tm, search) => {
  const chans = [];
  class FakeChannel { constructor(name) { this.name = name; this.onmessage = null; chans.push(this); } postMessage() {} close() {} }
  const t0 = tm.T, beats = () => (tm.T - t0) / 60000 * BPM;
  const conductor = { ctx: {}, playing: true, jumps: [], settings: { bpb: 4 }, now: () => beats(),
    read() { const b = beats(); return { beats: b, bpm: BPM, phase: b % 1, bar: Math.floor(b / 4), beatInBar: Math.floor(b % 4), confidence: 1 }; },
    get trackerState() { return { state: 'locked' }; } };
  const pub = RealClock.publish(conductor, { post: m => { for (const c of chans) if (c.name === 'cellular-viz-clock' && c.onmessage) c.onmessage({ data: m }); }, epochNow: () => tm.T, timers: false });
  const devs = [{ kind: 'audioinput', deviceId: 'default', label: 'MacBook Pro Microphone', groupId: 'm' }, { kind: 'audioinput', deviceId: 'bh2', label: 'BlackHole 2ch', groupId: 'g' }];
  const navigator = { mediaDevices: { enumerateDevices: async () => devs, getUserMedia: async c => ({ constraints: c, getTracks: () => [] }) } };
  return { knobs: Array(8).fill(null), globals: { BroadcastChannel: FakeChannel, navigator, location: { search } },
    ...stage3Env(pub), feed() { pub.setKnobs(this.knobs); this.feedFaders(); pub.tick(); } };
};
const proveEntry = (tag, extra, frames, steps) => prove(tag, entryQuery() + extra, frames, { env: showEnv, steps });

test('frozen 29, the set entry: two bars on the shared clock and the line input, each trigger once', async () => {
  const frames = frameAt(2 * BAR_MS);
  const press = { 40: 1, 70: 2, 100: 3 };
  const { host, calls } = await proveEntry('entry', '', frames, ({ win, f }) => { if (press[f]) win.__qa.pressTrigger(press[f]); });
  assert.equal(host.qa.clock.source, 'shared', 'the shared clock');
  assert.equal(host.win.__qa.clock.sharedState.state, 'locked', 'locked to the conductor');
  assert.equal(host.win.__qa.audioIn.source, 'line', 'the line input');
  assert.equal(host.win.__qa.audioIn.status, 'line', 'the line is open');
  assert.equal(host.win.__qa.audioIn.device.deviceId, 'bh2', "the entry's ?in=BlackHole picked it by its id");
  assert.ok(host.qa.tunnel.kicksStarted > 0, "the conductor's kicks reached the scene");
  assert.deepEqual(host.qa.triggerLog.map(e => e.slot), ['trigger1', 'trigger2', 'trigger3'], 'each trigger once');
  totals.push(['entry', calls, frames]);
});

test('frozen 29, the set entry: no-beat mode (&qaConfidence=0), the last frame of bar 2', async () => {
  const { host, calls } = await proveEntry('entry-nobeat', '&qaConfidence=0', ONE);
  assert.equal(host.qa.tunnel.w, 0, 'the beat weight is 0');
  totals.push(['entry-nobeat', calls, ONE]);
});

// the beat and the three knobs stage 1 recorded, at both ends from frame 10 (controls, stage 3: the beat on the slot's
// 2nd fader, the knobs relative, turned all the way); the records are stage 1's (the same values from the same frame)
test('frozen 29, the set entry: its controls are the ones these tests move', () => {
  assert.deepEqual(['beat', 'speed', 'turn', 'change', 'intensity'].map(k => CONTROL_OF[k]), ['fader2', 'knob1', 'knob2', 'knob3', 'knob4']);
});
for (const knob of ['beat', 'speed', 'turn', 'change']) for (const v of [0, 1]) {
  test(`frozen 29, the set entry: ${CONTROL_OF[knob]} (${knob}) at ${v}, from the conductor`, async () => {
    const { host, calls } = await proveEntry(`entry-${knob}${v}`, '', 30, ({ f, shared }) => { if (f === 10) moveTo(shared, CONTROL_OF[knob], v); });
    if (knob === 'beat') assert.equal(host.qa.tunnel.controls.beatGain, v ? 3 : 0, 'the beat gain at its end');
    else assert.equal(host.qa.tunnel.controls[knob], v, `${knob} at its end`);
    totals.push([`entry-${knob}${v}`, calls, 30]);
  });
}

test('frozen 29: the totals, every recorded case run', () => {
  record.finish('29 Neon Tunnel on the scene host (scene.html?s=29-neon-tunnel), the host side of host-proof-neon: frozen-neon.test.mjs');
  const all = totals.reduce((s, [, c]) => s + c, 0);
  console.log(`# frozen 29: ${totals.length} runs, ${all} GL calls compared with the record: ${totals.map(([k, c, f]) => `${k} ${c} calls / ${f} frames`).join('; ')}`);
  assert.equal(totals.length, 20);
});
