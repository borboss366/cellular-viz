// The same-picture proof for 29 Neon Tunnel (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, stage 1, point 4): the old page
// (experiments/29-neon-tunnel.html, its own inline scripts) and scene.html?s=29-neon-tunnel (scene.html's first inline
// script, then the host through bootHost) both run in node against a recording stand-in WebGL2 context, a stand-in
// window, document, canvas and AudioContext, and the real clock.js and audio-in.js. Same seed, the metronome at a
// fixed bpm, one stepped performance.now() and a requestAnimationFrame the test drives, the canvas at 960x540 with
// ?capture=1 and dpr 1, the same query otherwise. Compared: every GL call with its arguments (uniform values, uploads)
// from getContext to the last frame, and the __qa fields (and __modules) and the HUD line at the end. No tolerance:
// every value is compared with Object.is, since both runs see the same inputs at the same times.
//   the bar:      3 bars from Play, every frame compared; the 8 frames on the eighths of bar 2 are checked to draw and
//                 to differ from each other
//   no-beat:      ?qaConfidence=0 (the page's own QA option), the last frame of bar 2
//   knob ends:    ?speed= ?turn= ?change= ?macro4= at 0 and 1: the macro each knob falls back to. On ?clock=metronome
//                 clock.knobs is all null (only ?clock=shared fills it), so ?<name>Knob reads null and both pages take
//                 the macro; the pick-up itself is the host test's (scene-host.test.mjs).
// Each run imports its own copy of the scene module (29-neon-tunnel.mjs?old-<case> / ?host-<case>): the default export
// is one shared instance per module load. The old page's script is run from a data: URL; nothing is written.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { bootHost } from '../../../experiments/scene-host.js';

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
// the old page's markup has the macro rows and trigger buttons; scene.html has only #macros and #triggers (the host
// builds the rest with createElement)
function fakeDoc(gl, extraIds) {
  const els = new Map();
  for (const id of ['wrap', 'hud', 'panel', 'macros', 'triggers']) fakeEl('div', id, els);
  for (const id of ['play', 'mute', 'full']) fakeEl('button', id, els);
  fakeEl('input', 'bpm', els); fakeEl('output', 'bpmOut', els);
  for (const id of extraIds) fakeEl(/^t\d$/.test(id) ? 'button' : /Out$/.test(id) ? 'output' : 'input', id, els);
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

// ---------------------------------------------------------------- the two pages
const OLD_HTML = read('29-neon-tunnel.html'), HOST_HTML = read('scene.html');
const OLD_SCRIPTS = scripts(OLD_HTML), HOST_SCRIPTS = scripts(HOST_HTML);
const MATH_URL = new URL('29-neon-tunnel-math.mjs', EXP).href, SCENE_URL = new URL('29-neon-tunnel.mjs', EXP).href;
// the old page's module script as a module of its own: its two imports made absolute (the scene with this run's
// query), its body a function of the globals a page script sees
function oldPageModule(tag) {
  const src = OLD_SCRIPTS[OLD_SCRIPTS.length - 1];
  const imports = [...src.matchAll(/^import .*;$/gm)].map(m => m[0]);
  assert.deepEqual(imports, ["import scene, { MACROS, TRIGGERS, intensityOf } from './29-neon-tunnel.mjs';", "import * as M from './29-neon-tunnel-math.mjs';"], 'the old page imports what this proof rewrites');
  const body = src.replace(/^import .*;$/gm, '');
  const head = `import scene, { MACROS, TRIGGERS, intensityOf } from ${JSON.stringify(SCENE_URL + '?old-' + tag)};\nimport * as M from ${JSON.stringify(MATH_URL)};\n`;
  return 'data:text/javascript,' + encodeURIComponent(head + 'export function run(window, document, location, performance, requestAnimationFrame, Clock, AudioIn, console) {\n' + body + '\n}\n');
}
const inline = (src, win) => new Function('window', src)(win);

// one run of one page: load, press Play (as panic.js does under ?capture=1, just after load), then `frames` frames
async function runPage(which, query, frames, tag, { env = null, steps = () => {} } = {}) {
  const tm = makeTime(), clocks = [], { gl, log } = recordingGL();
  const savedPerf = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  Object.defineProperty(globalThis, 'performance', { value: tm.performance, configurable: true, writable: true });   // clock.js and audio-in.js read root.performance
  const search = which === 'old' ? '?' + query : '?s=29-neon-tunnel&' + query;
  const shared = env && env(tm, search);
  const saved = shared ? Object.fromEntries(Object.keys(shared.globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)])) : {};
  if (shared) for (const [k, v] of Object.entries(shared.globals)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  try {
    const win = fakeWin(tm, search), Clock = makeClock(tm, clocks);
    const doc = fakeDoc(gl, which === 'old' ? ['m1', 'm2', 'm3', 'm4', 'm1Out', 'm2Out', 'm3Out', 'm4Out', 't1', 't2', 't3'] : []);
    win.Clock = Clock; win.AudioIn = RealAudioIn;
    let host = null;
    if (which === 'old') {
      inline(OLD_SCRIPTS[0], win);
      const mod = await import(oldPageModule(tag));
      mod.run(win, doc, win.location, win.performance, f => win.requestAnimationFrame(f), Clock, RealAudioIn, win.console);
    } else {
      inline(HOST_SCRIPTS[0], win);
      assert.match(HOST_SCRIPTS[HOST_SCRIPTS.length - 1], /bootHost\(\{ window, document \}\)/, "scene.html's module script is what this proof calls");
      host = await bootHost({ window: win, document: doc, importer: n => import(new URL(`${n}.mjs?host-${tag}`, EXP).href) });
      assert.ok(!host.failed, String(host.errors));
    }
    doc.els.get('play').click();
    const marks = [log.length];   // marks[i]: where frame i starts in the stream (0: getContext to Play)
    for (let f = 0; f < frames; f++) { steps({ win, f, shared }); if (shared) shared.feed(); win.tick(); marks.push(log.length); }
    const out = { log: log.slice(), marks, win, doc, playing: clocks[0].playing, contexts: doc.els.get('c').contexts, canvas: [doc.els.get('c').width, doc.els.get('c').height], qa: snapshotQa(win.__qa), modules: plain(win.__modules), hud: doc.els.get('hud').textContent };
    if (host) host.dispose();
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

// ---------------------------------------------------------------- the comparison
// the first difference between two values, as a path, or null
function firstDiff(a, b, path = '') {
  if (Object.is(a, b)) return null;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return { path, old: a, host: b };
  if (Array.isArray(a) !== Array.isArray(b)) return { path, old: a, host: b };
  const ka = Object.keys(a), kb = Object.keys(b);
  if (Array.isArray(a) && a.length !== b.length) return { path: path + '.length', old: a.length, host: b.length };
  for (const k of ka) { if (!(k in b)) return { path: path + '.' + k, old: a[k], host: '<missing>' }; const d = firstDiff(a[k], b[k], path + '.' + k); if (d) return d; }
  for (const k of kb) if (!(k in a)) return { path: path + '.' + k, old: '<missing>', host: b[k] };
  return null;
}
const frameOf = (marks, i) => marks.filter(m => m <= i).length;   // 0: load to Play, then frame 1, 2, …
// every call, in order, identical; on a difference, the frame, the call and the argument
function sameStream(old, host, label) {
  const n = Math.min(old.log.length, host.log.length);
  for (let i = 0; i < n; i++) {
    const d = firstDiff(old.log[i], host.log[i]);
    if (d) assert.fail(`${label}: call ${i} (frame ${frameOf(old.marks, i)}) differs at ${d.path}: old ${JSON.stringify(d.old)}, host ${JSON.stringify(d.host)}\n  old  ${JSON.stringify(old.log[i]).slice(0, 300)}\n  host ${JSON.stringify(host.log[i]).slice(0, 300)}`);
  }
  assert.equal(host.log.length, old.log.length, `${label}: the same number of GL calls`);
  assert.deepEqual(host.marks, old.marks, `${label}: the same calls in each frame`);
  return n;
}
// __qa: the same fields; the same values (all of them are deterministic here)
function sameQa(old, host, label) {
  assert.deepEqual(Object.keys(host.qa), Object.keys(old.qa), `${label}: the same __qa fields, in the same order`);
  for (const k of Object.keys(old.qa)) { const d = firstDiff(old.qa[k], host.qa[k]); if (d) assert.fail(`${label}: __qa.${k}${d.path} old ${JSON.stringify(d.old)}, host ${JSON.stringify(d.host)}`); }
  assert.deepEqual(host.modules, old.modules, `${label}: __modules`);
}
async function prove(tag, query, frames, opts) {
  const old = await runPage('old', query, frames, tag, opts), host = await runPage('host', query, frames, tag, opts);
  for (const r of [old, host]) {
    assert.deepEqual(r.win.consoleErrors, [], 'no errors');
    assert.deepEqual(r.contexts, [['webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false }]]);
    assert.deepEqual(r.canvas, [W, H], 'the capture size');
    assert.equal(r.playing, true, 'the clock plays');
    assert.ok(r.log.slice(r.marks.at(-2)).some(c => c[0] === 'drawArrays'), 'the last frame drew');
  }
  const calls = sameStream(old, host, tag);
  sameQa(old, host, tag);
  assert.equal(host.hud, old.hud, `${tag}: the HUD line`);
  return { old, host, calls };
}

// the frame whose rAF time is the first at or after ms after Play; a frame's calls in a run
const frameAt = ms => Math.ceil(ms / DT - 1e-9);
const callsOf = (r, f) => r.log.slice(r.marks[f - 1], r.marks[f]);
const ONE = frameAt(2 * BAR_MS);   // the no-beat and knob frame: the last of bar 2 (by then every knob end shows)
const totals = [];
let defaultOne = null;   // the default run's calls in frame ONE, which each knob end must change

test('host proof 29: one bar at the default knobs, 8 frames on its eighths (and every frame from load)', async () => {
  const frames = frameAt(3 * BAR_MS);
  const { old, calls } = await prove('bar', BASE, frames);
  const eighths = Array.from({ length: 8 }, (_, k) => frameAt(BAR_MS + k * BAR_MS / 8));
  const seen = new Set();
  for (const [k, f] of eighths.entries()) {
    const s = callsOf(old, f);
    assert.ok(s.some(c => c[0] === 'drawArrays') && s.some(c => c[0].startsWith('uniform')), `eighth ${k} (frame ${f}) drew with uniforms`);
    seen.add(JSON.stringify(s));
  }
  assert.equal(seen.size, 8, 'the 8 frames differ from each other (the picture moves)');
  assert.ok(old.qa.tunnel.kicksStarted > 0 && old.qa.beatLog.length > 0, "the metronome's kicks reached the scene");
  defaultOne = JSON.stringify(callsOf(old, ONE));
  totals.push(['bar', calls, frames]);
});

test('host proof 29: no-beat mode (?qaConfidence=0), the last frame of bar 2', async () => {
  const { old, calls } = await prove('nobeat', BASE + '&qaConfidence=0', ONE);
  assert.equal(old.qa.beatWeight.forced, 0, 'the confidence is forced to 0');
  assert.equal(old.qa.tunnel.w, 0, 'the beat weight is 0');
  assert.ok(old.qa.tunnel.kicksFromEnergy > 0, "the music's own kicks fire the rings");
  assert.notEqual(JSON.stringify(callsOf(old, ONE)), defaultOne, 'no-beat mode changes the frame');
  totals.push(['nobeat', calls, ONE]);
});

for (const [name, opt] of [['speed', 'speed'], ['turn', 'turn'], ['change', 'change'], ['intensity', 'macro4']]) {
  for (const end of [0, 1]) {
    test(`host proof 29: knob ${name} at ${end} (?${opt}=${end}), the last frame of bar 2`, async () => {
      const { old, calls } = await prove(`${name}${end}`, `${BASE}&${opt}=${end}`, ONE);
      assert.equal(old.qa.macros.find(x => x.name === name).value, end, `macro ${name} at ${end}`);
      if (name !== 'intensity') assert.equal(old.qa.tunnel.controls[name], end, 'the frame got it');
      assert.notEqual(JSON.stringify(callsOf(old, ONE)), defaultOne, `${name} at ${end} changes the frame`);
      totals.push([`${name}${end}`, calls, ONE]);
    });
  }
}

// ---------------------------------------------------------------- the set entry's own query (stage 2)
// The show opens Neon Tunnel with set.json's entry: ?clock=shared&audio=line&in=BlackHole&capture=1&beatKnob=1 and
// its knob options, read here from set.json itself (with or without the switch to scene.html), so the proof follows
// the entry. Stand-ins, the same on both runs: the conductor (clock.js's own Clock.publish over a recording
// BroadcastChannel, a locked clock at BPM from the first frame, the controller's knob row), and the line input
// (navigator.mediaDevices with the Mac's microphone first and "BlackHole 2ch", so ?in= does the picking). location
// is the page's from load, so clock.js and audio-in.js read the entry's options as in a browser.
const SetLib = require('../../../experiments/set.js');
const SET = JSON.parse(read('set.json'));
const ENTRY = SET.scenes.find(e => e.name === 'Neon Tunnel');
const entryQuery = () => {
  const u = new URL(SetLib.buildUrl(SET, ENTRY), 'http://x/');
  assert.ok(ENTRY.page === '29-neon-tunnel.html' || (ENTRY.page === 'scene.html' && u.searchParams.get('s') === '29-neon-tunnel'), 'the entry opens Neon Tunnel: ' + ENTRY.page);
  u.searchParams.delete('s');
  return u.searchParams.toString();
};
const KNOB_OF = Object.fromEntries(Object.entries(ENTRY.query).filter(([k]) => /Knob$/.test(k)).map(([k, v]) => [k.slice(0, -4), +v]));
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
    feed() { pub.setKnobs(this.knobs); pub.tick(); } };
};
const proveEntry = (tag, extra, frames, steps) => prove(tag, entryQuery() + extra, frames, { env: showEnv, steps });

test('host proof 29, the set entry: two bars on the shared clock and the line input, each trigger once', async () => {
  const frames = frameAt(2 * BAR_MS);
  const press = { 40: 1, 70: 2, 100: 3 };
  const { old, calls } = await proveEntry('entry', '', frames, ({ win, f }) => { if (press[f]) win.__qa.pressTrigger(press[f]); });
  assert.equal(old.qa.clock.source, 'shared', 'the shared clock');
  assert.equal(old.win.__qa.clock.sharedState.state, 'locked', 'locked to the conductor');
  assert.equal(old.win.__qa.audioIn.source, 'line', 'the line input');
  assert.equal(old.win.__qa.audioIn.status, 'line', 'the line is open');
  assert.equal(old.win.__qa.audioIn.device.deviceId, 'bh2', "the entry's ?in=BlackHole picked it by its id");
  assert.ok(old.qa.tunnel.kicksStarted > 0, "the conductor's kicks reached the scene");
  assert.deepEqual(old.qa.triggerLog.map(e => e.slot), ['trigger1', 'trigger2', 'trigger3'], 'each trigger once');
  totals.push(['entry', calls, frames]);
});

test('host proof 29, the set entry: no-beat mode (&qaConfidence=0), the last frame of bar 2', async () => {
  const { old, calls } = await proveEntry('entry-nobeat', '&qaConfidence=0', ONE);
  assert.equal(old.qa.tunnel.w, 0, 'the beat weight is 0');
  totals.push(['entry-nobeat', calls, ONE]);
});

// each knob the entry names, plus the beat (beatKnob=1 from the defaults), at both ends: the conductor's row holds
// 0.5 from the start, then the end from frame 10, through the pick-up
test('host proof 29, the set entry: its knobs are the ones these tests turn', () => {
  assert.deepEqual(KNOB_OF, { speed: 2, turn: 3, change: 4 }); assert.equal(SET.defaults.beatKnob, '1');
});
for (const [knob, n] of [['beat', 1], ...Object.entries(KNOB_OF)]) for (const v of [0, 1]) {
  test(`host proof 29, the set entry: knob ${n} (${knob}) at ${v}, from the conductor`, async () => {
    const { old, calls } = await proveEntry(`entry-${knob}${v}`, '', 30, ({ f, shared }) => {
      if (f === 0) shared.knobs[n - 1] = 0.5;
      if (f === 10) shared.knobs[n - 1] = v;
    });
    if (knob === 'beat') assert.equal(old.qa.tunnel.controls.beatGain, v ? 3 : 0, 'the beat gain at its end');
    else assert.equal(old.qa.tunnel.controls[knob], v, `${knob} at its end`);
    totals.push([`entry-${knob}${v}`, calls, 30]);
  });
}

test('host proof 29: the totals', () => {
  const all = totals.reduce((s, [, c]) => s + c, 0);
  console.log(`# host proof 29: ${totals.length} runs, ${all} GL calls compared, identical: ${totals.map(([k, c, f]) => `${k} ${c} calls / ${f} frames`).join('; ')}`);
  assert.equal(totals.length, 20);
});
