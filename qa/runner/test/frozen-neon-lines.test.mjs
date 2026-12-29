// The frozen record of 16 Neon Lines on the scene host (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, "After a scene has been
// played on the host"). Until stage 2's clean-up this was host-proof-neon-lines: the old page 16-neon-lines.html and
// scene.html?s=16-neon-lines ran side by side and were compared frame by frame. The old page is deleted; its last proof
// passed at the commit the record names, and the host's side of every case was recorded then (frozen-lib.mjs): a hash
// per frame of every GL call with its arguments and of the label overlay's 2D calls (logged in the same frames as
// '2d.<name>'), from init (index 0) on; and a hash of the __qa rows the proof compared (all the page had, bar events,
// energy and audioIn, and beatWeight under ?qaConfidence: the user's rulings of 8 Dec, below; live.maxRelF as whether
// it is under the box's gate of 1e-8, not its value, which is round-off and differs between arm64 and x86_64), of what the shared
// beat-match row reads, of beatLog, of the bars each frame drew and of the title. The proof compared from frame 2 (the
// page sized its canvas a frame later than the host); the record holds the host's init and frame 1 as well. This test
// runs the host side only and compares. Regenerate (a decision that the picture changed on purpose):
//   FROZEN_RECORD=neon-lines node --test qa/runner/test/frozen-neon-lines.test.mjs
// scene.html?s=16-neon-lines runs in node against a recording stand-in WebGL2 context and a recording 2D context for
// the labels, stand-in window, document and canvases, with the real clock.js and audio-in.js on a stepped clock: seed
// 7, the metronome at 120 bpm (Play pressed once, as panic.js does under ?capture=1), a stepped performance.now(),
// requestAnimationFrame and AudioContext.currentTime, the canvas at 960x540 CSS px, ?capture=1; and the set entry's
// own query. Nothing is written to the repo: scene.html's module script runs from a data: URL with absolute imports,
// and each run loads its own copy of the scene module (16-neon-lines.mjs?host-N) and its own clock.js and audio-in.js.
import { entryControls, moveTo, stage3Env } from './entry-knobs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { frozen } from './frozen-lib.mjs';

const require = createRequire(import.meta.url);
const EXP = new URL('../../../experiments/', import.meta.url);
const CLOCK = require.resolve('../../../experiments/clock.js'), AUDIO = require.resolve('../../../experiments/audio-in.js');
const html = name => fs.readFileSync(new URL(name, EXP), 'utf8');
const W = 960, H = 540, FPS_MS = 1000 / 60, T0 = 1000, BASE = '?capture=1&seed=7';

// ---------------------------------------------------------------- the pages' scripts
// the inline classic script (before panic.js) and the module script, as written in the page
function pageScripts(name) {
  const src = html(name);
  const classic = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const mod = [...src.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.equal(classic.length, 1, `${name}: one inline classic script`); assert.equal(mod.length, 1, `${name}: one module script`);
  return { classic: classic[0], module: mod[0], title: /<title>([^<]*)<\/title>/.exec(src)[1] };
}
// a page's module script as a data: module: its imports made absolute (rename maps a file to the URL this run loads),
// its body inside a function of the page's globals, so each run hands it its own stand-ins
const GLOBALS = ['window', 'document', 'location', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'console', 'Clock', 'AudioIn', 'importer'];
async function loadModuleScript(code, rename) {
  const imports = [], body = [];
  for (const line of code.split('\n')) (/^import\s/.test(line) ? imports : body).push(line);
  const abs = imports.map(l => l.replace(/from '\.\/([^']+)'/, (_, f) => `from '${rename(f)}'`));
  for (const l of abs) assert.match(l, /from 'file:/, 'every import made absolute: ' + l);
  const src = `${abs.join('\n')}\nexport default function run({ ${GLOBALS.join(', ')} }) {\n${body.join('\n')}\n}`;
  return (await import('data:text/javascript,' + encodeURIComponent(src))).default;
}

// ---------------------------------------------------------------- the stepped clock and audio
function steppedTime() {
  let T = T0;
  return { now: () => T, step(dt) { T += dt; }, get T() { return T; } };
}
// enough of an AudioContext for clock.js's metronome and audio-in's analyser. currentTime is the stepped clock; the
// analyser hears a kick-band pulse on each 120-bpm beat (so energy and no-beat mode have something to follow)
function fakeAudioContext(time) {
  const param = v => ({ value: v, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = extra => ({ connect() {}, disconnect() {}, start() {}, stop() {}, gain: param(1), frequency: param(0), ...extra });
  return class {
    constructor() { this.sampleRate = 48000; this.state = 'running'; this.destination = node(); this.baseLatency = 0; this.outputLatency = 0; }
    get currentTime() { return (time.T - T0) / 1000; }
    resume() { return Promise.resolve(); }
    createGain() { return node(); } createOscillator() { return node(); } createBufferSource() { return node({ buffer: null }); }
    createBiquadFilter() { return node({ type: '' }); }
    createBuffer(ch, n) { const d = new Float32Array(n); return { getChannelData: () => d }; }
    createAnalyser() {
      const ctx = this;
      return node({ fftSize: 2048, get frequencyBinCount() { return this.fftSize / 2; }, smoothingTimeConstant: 0,
        getFloatFrequencyData(a) {
          const ph = (ctx.currentTime * 2) % 1, hz = ctx.sampleRate / 2 / a.length;
          for (let i = 0; i < a.length; i++) a[i] = i * hz < 120 ? -25 - 50 * ph : i * hz < 2000 ? -60 : -85;
        },
        getFloatTimeDomainData(a) { a.fill(0); } });
    }
  };
}

// ---------------------------------------------------------------- the recording WebGL2 stand-in
// Every call is logged as [name, ...args]: GL objects by kind and creation number, uniform locations by program and
// name, typed arrays with their type and every value, numbers as they are (-0 and NaN kept apart). The shaders'
// uniforms are read from their sources, so getActiveUniform / getUniformLocation answer as a driver would.
const UNIFORM = /uniform\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+([^;]+);/g;
function recordingGL() {
  const C = { TEXTURE0: 33984, COMPILE_STATUS: 'COMPILE_STATUS', LINK_STATUS: 'LINK_STATUS', ACTIVE_UNIFORMS: 'ACTIVE_UNIFORMS', FRAMEBUFFER_COMPLETE: 'FRAMEBUFFER_COMPLETE' };
  const counts = {}, frames = [[]], live = new Set();
  let cur = frames[0];
  const ser = x => {
    if (x === null || x === undefined || typeof x === 'string' || typeof x === 'boolean') return x;
    if (typeof x === 'number') return Object.is(x, -0) ? '-0' : Number.isNaN(x) ? 'NaN' : x;
    if (ArrayBuffer.isView(x)) return { [x.constructor.name]: Array.from(x, ser) };
    if (Array.isArray(x)) return x.map(ser);
    if (x.__id) return '@' + x.__id;
    return Object.fromEntries(Object.keys(x).sort().map(k => [k, ser(x[k])]));
  };
  const obj = kind => { counts[kind] = (counts[kind] || 0) + 1; const o = { __id: `${kind}#${counts[kind]}` }; live.add(o); return o; };
  const uniformsOf = p => p.shaders.flatMap(s => [...(s.src || '').matchAll(UNIFORM)].flatMap(m => m[1].split(',').map(n => n.trim()).map(n => n.replace(/\[.*\]$/, '[0]'))));
  const answer = {
    getExtension: () => ({}), checkFramebufferStatus: () => C.FRAMEBUFFER_COMPLETE, getShaderParameter: () => true,
    getShaderInfoLog: () => '', getProgramInfoLog: () => '',
    getProgramParameter: (p, k) => (k === C.ACTIVE_UNIFORMS ? uniformsOf(p).length : true),
    getActiveUniform: (p, i) => ({ name: uniformsOf(p)[i], size: 1, type: 0 }),
    getUniformLocation: (p, n) => ({ __id: `loc(${p.__id}:${n.replace(/\[0\]$/, '')})` }),
    shaderSource: (s, src) => { s.src = src; }, attachShader: (p, s) => { p.shaders.push(s); },
  };
  const gl = new Proxy({}, {
    get(_, k) {
      if (typeof k !== 'string') return undefined;
      if (k in C) return C[k];
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      return (...args) => {
        cur.push([k, ...args.map(ser)]);
        if (k.startsWith('create')) { const o = obj(k.slice(6)); if (k === 'createProgram') o.shaders = []; return o; }
        if (k.startsWith('delete')) { live.delete(args[0]); return undefined; }
        return k in answer ? answer[k](...args) : undefined;
      };
    },
  });
  // the label overlay: its 2D calls and property sets, logged in the same frames as '2d.<name>'
  const ctx2d = new Proxy({}, {
    get(_, k) { return typeof k !== 'string' ? undefined : (...args) => { cur.push(['2d.' + k, ...args.map(ser)]); }; },
    set(_, k, v) { cur.push(['2d.' + String(k) + '=', ser(v)]); return true; },
  });
  return { gl, ctx2d, frames, live, mark() { frames.push(cur = []); } };
}

// ---------------------------------------------------------------- window, document, canvas
function fakeEl(tag, id, all) {
  const listeners = {};
  const el = {
    tagName: tag.toUpperCase(), children: [], textContent: '', value: '', className: '', style: {}, onclick: null,
    classList: { set: new Set(), toggle(c, on) { if (on) this.set.add(c); else this.set.delete(c); } },
    appendChild(c) { this.children.push(c); return c; },
    insertBefore(c, ref) { const i = this.children.indexOf(ref); this.children.splice(i < 0 ? this.children.length : i, 0, c); return c; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    click() { const ev = { target: el, preventDefault() {} }; if (el.onclick) el.onclick(ev); for (const f of [...(listeners.click || [])]) f(ev); },
  };
  let _id = '';
  Object.defineProperty(el, 'id', { get: () => _id, set: v => { _id = v; if (v) all.set(v, el); }, enumerable: true });
  el.id = id;
  return el;
}
// the elements in scene.html's HTML (empty #macros and #triggers that the host fills)
function fakeDoc(page, title, gl, ctx2d) {
  const els = new Map();
  const ids = ['wrap', 'hud', 'panel', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut'];
  for (const id of [...ids, ...[...page.matchAll(/\bid="([^"]+)"/g)].map(m => m[1])]) if (!els.has(id)) fakeEl(/^(play|mute|full|t\d)$/.test(id) ? 'button' : 'div', id, els);
  for (const id of ['bpm', ...[1, 2, 3, 4].map(i => 'm' + i)]) if (els.has(id)) els.get(id).tagName = 'INPUT';
  els.delete('c');
  const canvas = fakeEl('canvas', 'c', els);
  canvas.clientWidth = W; canvas.clientHeight = H; canvas.width = 300; canvas.height = 150;
  canvas.getContext = () => gl;
  // a canvas the page makes (the host's label overlay) is a 2D canvas over the scene's, the same CSS size
  const createElement = tag => {
    const el = fakeEl(tag, '', els);
    if (tag === 'canvas') { el.tagName = 'CANVAS'; el.clientWidth = W; el.clientHeight = H; el.width = 300; el.height = 150; el.getContext = kind => (kind === '2d' ? ctx2d : null); }
    return el;
  };
  return { title, documentElement: { style: { setProperty() {} } }, getElementById: id => els.get(id) || null, createElement, els, canvas };
}
function fakeWin(search, time) {
  let id = 0;
  const rafs = new Map(), listeners = {};
  return {
    performance: { now: time.now, timeOrigin: 0 }, location: { search }, devicePixelRatio: 1, console: { error() {}, warn() {}, log() {} },
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    // panic.js's #88 helper
    __qaSectionDrop: (b, S, d) => { const k = Math.floor(b / S); return b - k * S < d ? k * S + d : (k + 1) * S + d; },
    runFrames() { const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(time.T); },
    get pending() { return rafs.size; },
  };
}

// ---------------------------------------------------------------- one run of one page
let runN = 0;
const REAL = Object.fromEntries(['BroadcastChannel', 'navigator', 'location'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
const realPerf = Object.getOwnPropertyDescriptor(globalThis, 'performance');
// scene.html?s=16-neon-lines. steps(ctx, i) runs before frame i (presses, knobs)
async function runPage(query, { frames, steps = () => {}, env = null } = {}) {
  const kind = 'host', n = ++runN, time = steppedTime(), rec = recordingGL();
  const pageName = 'scene.html';
  const search = `?s=16-neon-lines&${query.slice(1)}`;
  const { classic, module: modCode, title } = pageScripts(pageName);
  const win = fakeWin(search, time), doc = fakeDoc(html(pageName), title, rec.gl, rec.ctx2d);
  // clock.js and audio-in.js read root.performance and root.AudioContext: the stepped ones, for this run only
  Object.defineProperty(globalThis, 'performance', { value: win.performance, configurable: true, writable: true });
  globalThis.AudioContext = fakeAudioContext(time);
  const shared = env && env(time, search);
  if (shared) for (const [k, v] of Object.entries(shared.globals)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  try {
    delete require.cache[CLOCK]; delete require.cache[AUDIO];
    win.Clock = require(CLOCK); win.AudioIn = require(AUDIO);
    // the page's clock: the one Clock.create this run makes
    const create = win.Clock.create, made = [];
    win.Clock.create = o => { const c = create(o); made.push(c); return c; };
    win.__made = made; globalThis.__runMade = made;
    new Function('window', classic)(win);
    // scene.html's own call, with this run's copy of the module (the default importer would share one across runs)
    assert.equal(modCode.split('bootHost({ window, document })').length, 2, "scene.html's module script calls bootHost({ window, document })");
    const code = modCode.replace('bootHost({ window, document })', 'bootHost({ window, document, importer })');
    const run = await loadModuleScript(code, f => new URL(f, EXP).href);
    const importer = name => import(new URL(`${name}.mjs`, EXP).href + `?host-${n}`);
    const g = { window: win, document: doc, location: win.location, performance: win.performance, requestAnimationFrame: win.requestAnimationFrame.bind(win),
      cancelAnimationFrame: win.cancelAnimationFrame.bind(win), console: win.console, Clock: win.Clock, AudioIn: win.AudioIn, importer };
    run(g);
    for (let i = 0; i < 200 && !win.pending; i++) await new Promise(r => setImmediate(r));   // the host imports its scene
    assert.ok(win.pending, `${kind}: the frame loop started (${JSON.stringify(win.__qa.errors)})`);
    doc.els.get('play').click();   // ?capture=1: panic.js presses Play once
    const bars = [];
    for (let i = 0; i < frames; i++) {
      steps({ win, doc, i, time, shared });
      time.step(FPS_MS); if (shared) shared.feed(); rec.mark(); win.runFrames();
      bars.push(win.__qaNowBars);
    }
    const qa = snapshotQa(win);
    win.__made[0].stop();   // its setInterval, so node can exit
    return { rec, win, doc, qa, bars };
  } finally {
    // a run that fails half-way still stops its clock's timers, so node can exit
    for (const c of (globalThis.__runMade || [])) try { c.stop(); } catch (e) {}
    Object.defineProperty(globalThis, 'performance', realPerf);
    delete globalThis.AudioContext;
    if (shared) for (const k of Object.keys(shared.globals)) { if (REAL[k]) Object.defineProperty(globalThis, k, REAL[k]); else delete globalThis[k]; }
  }
}

// __qa after the last frame: every field, values made comparable (functions by type, the clock by its state)
const QA_SKIP_VALUE = new Set(['clock']);
function plain(x, seen = new Set(), depth = 0) {
  if (x === null || x === undefined || typeof x !== 'object') return typeof x === 'function' ? '[function]' : typeof x === 'number' && Number.isNaN(x) ? 'NaN' : x;
  if (seen.has(x) || depth > 6) return '[seen]';
  seen.add(x);
  if (ArrayBuffer.isView(x) || Array.isArray(x)) return Array.from(x, v => plain(v, seen, depth + 1));
  return Object.fromEntries(Object.keys(x).sort().map(k => [k, plain(x[k], seen, depth + 1)]));
}
function snapshotQa(win) {
  const qa = win.__qa, out = {};
  for (const k of Object.keys(qa)) out[k] = QA_SKIP_VALUE.has(k) ? typeof qa[k] : plain(qa[k]);
  const c = win.__made[0];
  out['clock.state'] = { made: win.__made.length, playing: c.playing, source: c.source, step: c.step, hits: c.hitLog.length, read: plain(c.read()) };
  out.__modules = plain(win.__modules);
  out.__qaNextDrop = [0, 5, 15.5, 16, 31].map(b => win.__qaNextDrop(b));
  return out;
}

// ---------------------------------------------------------------- the comparison with the record
const record = frozen('neon-lines');
let callsCompared = 0;
const framesCompared = [];
const is2d = c => String(c[0]).startsWith('2d.');
// __qa: host-proof-neon-lines compared every row the page had, except three (the user's ruling 2, 8 Dec):
//   events   the page's own sync log differed; the host's is Clock.qaEvents(clock) alone
//   energy   the host reads audio-in's energy every frame; the page never read it (the scene uses no audio)
//   audioIn  for the same reason the page's audio-in never built its analyser or opened its input (status idle)
// and beatWeight under ?qaConfidence only (the page had no no-beat mode); clock and releaseTrigger are the host's own
// rows, which the page did not have. What the box's shared beat-match row reads from two of them was compared: the
// clock's hits as { time, lane }, and audioIn's now, source, fallback and error. The record hashes the same.
const NOT_COMPARED = new Set(['events', 'energy', 'audioIn', 'clock', 'releaseTrigger']);
const beatMatchView = qa => ({ hits: (qa.events || []).filter(e => e && e.type === 'hit').map(h => ({ time: h.time, lane: h.lane })),
  audioIn: qa.audioIn && { now: qa.audioIn.now, source: qa.audioIn.source, fallback: qa.audioIn.fallback, error: qa.audioIn.error } });
// live.maxRelF (how far a drawn laser lies from the drawn surface, relative) is round-off itself: 1.31e-14 on arm64,
// 1.49e-14 on x86_64 in case "bar", at any precision. The record holds whether it is under the box's gate
// (qa/experiments/retired/124.json, max 1e-8), not its value (the user's word, 11 Dec, #489)
const MAX_REL_F = 1e-8;
function comparedQa(host) {
  const forced = /[?&]qaConfidence=/.test(host.win.location.search);
  const qa = Object.fromEntries(Object.keys(host.qa).filter(k => !NOT_COMPARED.has(k) && !(forced && k === 'beatWeight')).map(k => [k, host.qa[k]]));
  if (qa.live && typeof qa.live === 'object') {
    const { maxRelF, ...rest } = qa.live;
    qa.live = { ...rest, maxRelFUnderGate: maxRelF < MAX_REL_F };
  }
  return qa;
}
async function prove(label, query, opts) {
  const host = await runPage(query, opts);
  const f2 = host.rec.frames.map(c => c.filter(is2d));
  assert.deepEqual(f2[0].concat(f2[1]), [], `${label}: the host draws no labels before frame 2`);
  assert.ok(f2[2].some(c => c[0] === '2d.fillText'), `${label}: the labels are recorded`);
  assert.ok(host.rec.frames.slice(1).every(c => c.some(x => /^draw/.test(x[0]))), `${label}: every frame drew`);
  callsCompared += record.check(label, host.rec.frames, { qa: comparedQa(host), beatMatch: beatMatchView(host.qa), beatLog: host.win.__qa.beatLog, bars: host.bars, title: host.doc.title }).calls;
  return { host };
}

// ---------------------------------------------------------------- the frames
const PRESS = ({ win, i }) => { for (const [f, t] of [[110, 1], [140, 2], [170, 3], [200, 4]]) if (i === f) win.__qa.pressTrigger(t); };
// each pressed once; whether a press fires is the scene's (trigger 3's mirror ignores a press while one is under way)
const TRIGGERED = ['trigger1', 'trigger2', 'trigger3', 'trigger4'];

test('frozen 16: two bars at 60 fps (8 frames across bar 2 named; every frame compared), each trigger once', async () => {
  const { host } = await prove('bar', BASE, { frames: 240, steps: PRESS });
  const named = [0, 1, 2, 3, 4, 5, 6, 7].map(k => host.bars.findIndex(b => b >= 1 + k / 8) + 1);
  assert.ok(named.every(f => f > 0) && new Set(named).size === 8, 'eight distinct frames in bar 2: ' + named);
  assert.notDeepEqual(host.rec.frames[named[1]], host.rec.frames[named[0]], 'the frames move (the recording is not degenerate)');
  assert.ok(host.rec.frames.flat().some(c => c[0] === 'bufferData' || c[0] === 'bufferSubData'), 'the uploads are recorded');
  framesCompared.push(`bar: frames ${named.join(', ')} named, 240 frames in all`);
  assert.deepEqual(host.qa.triggerLog.map(e => e.slot), TRIGGERED);
});

test('frozen 16: no-beat mode (?qaConfidence=0), one second', async () => {
  await prove('no-beat', BASE + '&qaConfidence=0', { frames: 60 });
  framesCompared.push('no-beat: 60 frames');
});

for (const [i, m] of ['shapeRate', 'glow', 'lines', 'trails'].entries()) for (const v of [0, 1]) {
  test(`frozen 16: macro ${i + 1} (${m}) at ${v}, ?macro${i + 1}=${v} (the slider path)`, async () => {
    const { host } = await prove(`${m}=${v}`, `${BASE}&macro${i + 1}=${v}`, { frames: 30 });
    assert.equal(host.qa.macros[i].value, v);
    framesCompared.push(`?macro${i + 1}=${v}: 30 frames`);
  });
}

// ---------------------------------------------------------------- the set entry's own query (stage 2)
// The show opens Neon Lines with set.json's entry: ?clock=shared&audio=line&in=BlackHole&capture=1&beatKnob=1 and its
// knob options, read here from set.json itself, so the proof follows the
// entry. Stand-ins: the conductor (clock.js's own Clock.publish over a recording
// BroadcastChannel, a locked 120-bpm clock from the first frame, the controller's knob row), and the line input
// (navigator.mediaDevices with a "BlackHole 2ch" device, its stream into the analyser above). location is the page's,
// so clock.js and audio-in.js read the entry's options as in a browser.
const SetLib = require('../../../experiments/set.js');
const SET = JSON.parse(fs.readFileSync(new URL('set.json', EXP), 'utf8'));
const ENTRY = SET.scenes.find(e => e.name === 'Neon Lines');
const entryQuery = () => {
  const u = new URL(SetLib.buildUrl(SET, ENTRY), 'http://x/');
  assert.ok(ENTRY.page === 'scene.html' && u.searchParams.get('s') === '16-neon-lines', 'the entry opens Neon Lines: ' + ENTRY.page);
  u.searchParams.delete('s');
  return '?' + u.searchParams.toString();
};
const CONTROL_OF = entryControls(SET, ENTRY);   // the entry's map, as the page resolves it (entry-knobs.mjs; controls stage 3)
const showEnv = (time, search) => {
  const chans = [], Clock = require(CLOCK);
  class FakeChannel { constructor(name) { this.name = name; this.onmessage = null; chans.push(this); } postMessage() {} close() {} }
  const BPM = 120, t0 = time.T;
  const beats = () => (time.T - t0) / 1000 * BPM / 60;
  const conductor = { ctx: {}, playing: true, jumps: [], settings: { bpb: 4 }, now: () => beats(),
    read() { const b = beats(); return { beats: b, bpm: BPM, phase: b % 1, bar: Math.floor(b / 4), beatInBar: Math.floor(b % 4), confidence: 1 }; },
    get trackerState() { return { state: 'locked' }; } };
  const pub = Clock.publish(conductor, { post: m => { for (const c of chans) if (c.name === 'cellular-viz-clock' && c.onmessage) c.onmessage({ data: m }); }, epochNow: () => time.T, timers: false });
  // the Mac's default input first, so the pick is ?in='s doing
  const devs = [{ kind: 'audioinput', deviceId: 'default', label: 'MacBook Pro Microphone', groupId: 'm' }, { kind: 'audioinput', deviceId: 'bh2', label: 'BlackHole 2ch', groupId: 'g' }];
  const navigator = { mediaDevices: { enumerateDevices: async () => devs, getUserMedia: async c => ({ constraints: c, getTracks: () => [] }) } };
  // the analyser's kick pulse is the line's sound: the stream source connects into it like the metronome's master
  const AC = globalThis.AudioContext;
  AC.prototype.createMediaStreamSource = function (stream) { return { stream, connect() {}, disconnect() {} }; };
  return { pub, chans, knobs: Array(8).fill(null), globals: { BroadcastChannel: FakeChannel, navigator, location: { search } },
    ...stage3Env(pub), feed() { pub.setKnobs(this.knobs); this.feedFaders(); pub.tick(); } };
};
// the seed is the proof's (the entry has none: the page then starts at 1, the adapter's rule the same)
const proveEntry = (label, extra, frames, steps) => prove(label, entryQuery() + '&seed=7' + extra, { frames, env: showEnv, steps });

test('frozen 16, the set entry: two bars on the shared clock and the line input, each trigger once', async () => {
  const { host } = await proveEntry('entry bar', '', 240, PRESS);
  assert.equal(host.qa['clock.state'].source, 'shared', 'the shared clock');
  assert.equal(host.win.__made[0].sharedState.state, 'locked', 'locked to the conductor');
  assert.equal(host.win.__qa.audioIn.source, 'line', 'the line input');
  // the line is asked for but the scene reads no audio; the old page's audio-in never opened it (status idle). The
  // host's state is in the record only as far as the beat-match row reads it
  assert.equal(host.win.__qa.audioIn.requested, 'line', 'the line asked for');
  assert.deepEqual(host.qa.triggerLog.map(e => e.slot), TRIGGERED);
  framesCompared.push('entry: 240 frames');
});

test('frozen 16, the set entry: no-beat mode (&qaConfidence=0), one second', async () => {
  await proveEntry('entry no-beat', '&qaConfidence=0', 60);
  framesCompared.push('entry no-beat: 60 frames');
});

// the beat and the thickness (not a macro: the beams' width) at both ends from frame 10 (controls, stage 3: the beat on
// the slot's 2nd fader, the thickness on knob 1, relative, turned all the way); the records are stage 1's
test('frozen 16, the set entry: its controls are the ones these tests move', () => {
  assert.deepEqual([CONTROL_OF.beat, CONTROL_OF.thick, CONTROL_OF.shapeRate], ['fader2', 'knob1', 'knob2'], 'the shape rate on knob 2: the user\'s wish of 10 Dec');
});
for (const knob of ['beat', 'thick']) for (const v of [0, 1]) {
  test(`frozen 16, the set entry: ${CONTROL_OF[knob]} (${knob}) at ${v}, from the conductor`, async () => {
    const { host } = await proveEntry(`entry ${knob}Knob=${v}`, '', 30, ({ i, shared }) => { if (i === 10) moveTo(shared, CONTROL_OF[knob], v); });
    const b = host.qa.metrics.beat;
    if (knob === 'beat') assert.equal(b.g, v ? 3 : 0); else assert.equal(b.base, v ? 4 : 0.25);
    framesCompared.push(`entry ${CONTROL_OF[knob]} (${knob})=${v}: 30 frames`);
  });
}

// review #502: the macros the page reads from its own table (shape rate, glow, lines, trails) move with their knobs
// (no record: a moved macro is a new picture; the proof is that the scene's table and its frame have the value)
test('frozen 16, the set entry: a knob on a macro moves the scene\'s own macro (shape rate on knob 2, trails on knob 5)', async () => {
  for (const [name, i] of [['shapeRate', 0], ['trails', 3]]) for (const v of [0, 1]) {
    const host = await runPage(entryQuery() + '&seed=7', { frames: 20, env: showEnv, steps: ({ i: f, shared }) => { if (f === 10) moveTo(shared, CONTROL_OF[name], v); } });
    assert.equal(host.qa.macros[i].value, v, `${name} (${CONTROL_OF[name]}) at ${v}: the scene's macro table`);
    if (name === 'trails') assert.equal(host.qa.metrics.trail, v * 0.97, `trails at ${v}: the frame drew with it`);
  }
});

test('frozen 16: totals, every recorded case run', () => {
  assert.ok(callsCompared > 0);
  record.finish('16 Neon Lines on the scene host (scene.html?s=16-neon-lines), the host side of host-proof-neon-lines: frozen-neon-lines.test.mjs');
  console.log(`# compared ${callsCompared} GL and label calls with the record; ${framesCompared.join('; ')}`);
});
