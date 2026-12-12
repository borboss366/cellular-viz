// The scene host's proof for 26 Lattice Gas (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, "Stage 2, made concrete", tier 2:
// adapter, proof, switch). 26-lattice-gas.html's own scripts and scene.html?s=26-lattice-gas's run in node, each
// against a recording stand-in WebGL2 context and stand-in window, document and canvas, with the real clock.js and
// audio-in.js on a stepped clock; then the two runs are compared frame by frame: every GL call with its arguments
// (uniform values, buffer and texture uploads included), the __qa fields, __modules and the drop hook. The pattern is
// host-proof-aurora.test.mjs (#465).
// Same inputs on both: seed 7, the metronome at 120 bpm (Play pressed once, as panic.js does under ?capture=1), a
// stepped performance.now(), requestAnimationFrame and AudioContext.currentTime, the canvas at 960x540, ?capture=1.
// Uploads larger than 4096 values are compared by their type, length and the SHA-256 of their bytes (the lattice's
// state textures are millions of values a run): still every value, no tolerance.
// Nothing is written to the repo: each page's module script runs from a data: URL with absolute imports, and each run
// loads its own copy of the scene module (26-lattice-gas.mjs?old-N, ?host-N: ESM caches by URL, and the default
// export is one shared instance per load) and its own clock.js and audio-in.js (require's cache cleared).
import { entryControls, moveTo, stage3Env } from './entry-knobs.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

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
    if (ArrayBuffer.isView(x)) return { [x.constructor.name]: x.length > 4096 ? { n: x.length, sha256: createHash('sha256').update(new Uint8Array(x.buffer, x.byteOffset, x.byteLength)).digest('hex') } : Array.from(x, ser) };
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
  return { gl, frames, live, mark() { frames.push(cur = []); } };
}

// ---------------------------------------------------------------- window, document, canvas
function fakeEl(tag, id, all) {
  const listeners = {};
  const el = {
    tagName: tag.toUpperCase(), children: [], textContent: '', value: '', className: '', style: {}, onclick: null,
    classList: { set: new Set(), toggle(c, on) { if (on) this.set.add(c); else this.set.delete(c); } },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    click() { const ev = { target: el, preventDefault() {} }; if (el.onclick) el.onclick(ev); for (const f of [...(listeners.click || [])]) f(ev); },
    fire(type) { const ev = { target: el, preventDefault() {} }; for (const f of [...(listeners[type] || [])]) f(ev); },
  };
  let _id = '';
  Object.defineProperty(el, 'id', { get: () => _id, set: v => { _id = v; if (v) all.set(v, el); }, enumerable: true });
  el.id = id;
  return el;
}
// the elements in the page's HTML (26-lattice-gas.html writes its sliders and buttons; scene.html has empty #macros and
// #triggers that the host fills)
function fakeDoc(page, title, gl) {
  const els = new Map();
  const ids = ['wrap', 'hud', 'panel', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut'];
  for (const id of [...ids, ...[...page.matchAll(/\bid="([^"]+)"/g)].map(m => m[1])]) if (!els.has(id)) fakeEl(/^(play|mute|full|t\d)$/.test(id) ? 'button' : 'div', id, els);
  for (const id of ['bpm', ...[1, 2, 3, 4].map(i => 'm' + i)]) if (els.has(id)) els.get(id).tagName = 'INPUT';
  els.delete('c');
  const canvas = fakeEl('canvas', 'c', els);
  canvas.clientWidth = W; canvas.clientHeight = H; canvas.width = 300; canvas.height = 150;
  canvas.getContext = () => gl;
  return { title, documentElement: { style: { setProperty() {} } }, getElementById: id => els.get(id) || null, createElement: tag => fakeEl(tag, '', els), els, canvas };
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
    // a key as the browser sends it, to the window's listeners
    key(type, key, mods = {}) { const ev = { type, key, repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods, target: {}, preventDefault() {} }; for (const f of [...(listeners[type] || [])]) f(ev); },
    runFrames() { const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(time.T); },
    get pending() { return rafs.size; },
  };
}

// ---------------------------------------------------------------- one run of one page
let runN = 0;
const REAL = Object.fromEntries(['BroadcastChannel', 'navigator', 'location'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
const realPerf = Object.getOwnPropertyDescriptor(globalThis, 'performance');
// kind 'old': 26-lattice-gas.html; 'host': scene.html?s=26-lattice-gas. steps(ctx, i) runs before frame i (presses, knobs)
async function runPage(kind, query, { frames, steps = () => {}, env = null } = {}) {
  const n = ++runN, time = steppedTime(), rec = recordingGL();
  const pageName = kind === 'old' ? '26-lattice-gas.html' : 'scene.html';
  const search = kind === 'old' ? query : `?s=26-lattice-gas&${query.slice(1)}`;
  const { classic, module: modCode, title } = pageScripts(pageName);
  const win = fakeWin(search, time), doc = fakeDoc(html(pageName), title, rec.gl);
  // clock.js and audio-in.js read root.performance and root.AudioContext: the stepped ones, for this run only
  Object.defineProperty(globalThis, 'performance', { value: win.performance, configurable: true, writable: true });
  globalThis.AudioContext = fakeAudioContext(time);
  const shared = env && env(time, search);
  if (shared) for (const [k, v] of Object.entries(shared.globals)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  try {
    delete require.cache[CLOCK]; delete require.cache[AUDIO];
    win.Clock = require(CLOCK); win.AudioIn = require(AUDIO);
    new Function('window', classic)(win);
    let code = modCode;
    if (kind === 'host') {
      // scene.html's own call, with this run's copy of the module (the default importer would share one across runs)
      assert.equal(code.split('bootHost({ window, document })').length, 2, "scene.html's module script calls bootHost({ window, document })");
      code = code.replace('bootHost({ window, document })', 'bootHost({ window, document, importer })');
    }
    const run = await loadModuleScript(code, f => new URL(f, EXP).href + (kind === 'old' && f === '26-lattice-gas.mjs' ? `?old-${n}` : ''));
    const importer = name => import(new URL(`${name}.mjs`, EXP).href + `?host-${n}`);
    const g = { window: win, document: doc, location: win.location, performance: win.performance, requestAnimationFrame: win.requestAnimationFrame.bind(win),
      cancelAnimationFrame: win.cancelAnimationFrame.bind(win), console: win.console, Clock: win.Clock, AudioIn: win.AudioIn, importer };
    run(g);
    for (let i = 0; i < 200 && !win.pending; i++) await new Promise(r => setImmediate(r));   // the host imports its scene
    assert.ok(win.pending, `${kind}: the frame loop started (${JSON.stringify(win.__qa && win.__qa.errors)})`);
    doc.els.get('play').click();   // ?capture=1: panic.js presses Play once
    const bars = [];
    for (let i = 0; i < frames; i++) {
      // audio-in attaches the line input on the first frame's read; the same few turns on both runs after it, so the
      // device pick and getUserMedia (promises) land (the frames themselves never yield)
      if (i === 1) for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r));
      steps({ win, doc, i, time, shared });
      time.step(FPS_MS); if (shared) shared.feed(); rec.mark(); win.runFrames();
      bars.push(win.__qaNowBars);
    }
    const qa = snapshotQa(win);
    win.__qa.clock.stop();   // its setInterval, so node can exit
    return { rec, win, doc, qa, bars };
  } finally {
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
  out['clock.state'] = { playing: qa.clock.playing, source: qa.clock.source, step: qa.clock.step, hits: qa.clock.hitLog.length, read: plain(qa.clock.read()) };
  out.__modules = plain(win.__modules);
  out.__qaNextDrop = [0, 5, 15.5, 16, 31].map(b => win.__qaNextDrop(b));
  return out;
}

// ---------------------------------------------------------------- the comparison
function firstDiff(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return { i, old: a[i], host: b[i] };
  return null;
}
let callsCompared = 0;
const framesCompared = [];
function sameFrames(label, old, host) {
  assert.equal(host.rec.frames.length, old.rec.frames.length, `${label}: the number of frames`);
  old.rec.frames.forEach((calls, f) => {
    const d = firstDiff(calls, host.rec.frames[f]);
    const what = f === 0 ? 'init (before the first frame)' : `frame ${f} (bar ${old.bars[f - 1]})`;
    assert.equal(d, null, d && `${label}, ${what}: call ${d.i} differs\n  old:  ${JSON.stringify(d.old)}\n  host: ${JSON.stringify(d.host)}`);
    callsCompared += calls.length;
  });
  assert.deepEqual(host.bars, old.bars, `${label}: the bars each frame drew`);
  assert.ok(old.rec.frames.slice(1).every(c => c.some(x => x[0] === 'drawArrays' || x[0] === 'drawElements')), `${label}: every frame drew`);
}
// __qa: the same fields, and every one the same value. One exception, on the set entry only (controls, stage 3): the
// host there holds the knobs' values itself and __qa.knobs carries each value's place among the scene's ranges, not the
// old page's knob number, so for the entry __qa.knobs is compared by its values
const knobValues = k => Object.fromEntries(Object.entries(k || {}).map(([n, x]) => [n, x && typeof x === 'object' ? x.value : x]));
function sameQa(label, old, host, entry = false) {
  assert.deepEqual(Object.keys(host.qa).sort(), Object.keys(old.qa).sort(), `${label}: the same __qa fields`);
  for (const k of Object.keys(old.qa)) {
    if (entry && k === 'knobs') assert.deepEqual(knobValues(host.qa[k]), knobValues(old.qa[k]), `${label}: __qa.knobs, by value`);
    else assert.deepEqual(host.qa[k], old.qa[k], `${label}: __qa.${k}`);
  }
  assert.equal(host.doc.title, old.doc.title, `${label}: the title`);
  assert.equal(host.doc.els.get('hud').textContent, old.doc.els.get('hud').textContent, `${label}: the HUD line`);
}
async function prove(label, query, opts) {
  const old = await runPage('old', query, opts), host = await runPage('host', query, opts);
  sameFrames(label, old, host); sameQa(label, old, host, !!opts.entry);
  return { old, host };
}

// ---------------------------------------------------------------- the frames
// each trigger once: 1 burst (now), 2 big burst (next beat), 3 freeze (held 15 frames), 4 scatter (next beat)
const pressAll = ({ win, i }) => {
  if (i === 100) win.__qa.pressTrigger(1); if (i === 130) win.__qa.pressTrigger(2);
  if (i === 160) win.__qa.pressTrigger(3); if (i === 175) win.__qa.releaseTrigger(3); if (i === 190) win.__qa.pressTrigger(4);
};
const TRIGGERS_FIRED = [['trigger1', true], ['trigger2', true], ['trigger3', true], ['trigger4', true]];

test('host proof 26: two bars at 60 fps (8 frames across bar 2 named; every frame compared), with all four triggers', async () => {
  const { old, host } = await prove('bar', BASE, { frames: 240, steps: pressAll });
  // the 8 frames across one bar: the first frame at or after bar 1 + k/8
  const named = [0, 1, 2, 3, 4, 5, 6, 7].map(k => old.bars.findIndex(b => b >= 1 + k / 8) + 1);
  assert.ok(named.every(f => f > 0) && new Set(named).size === 8, 'eight distinct frames in bar 2: ' + named);
  for (const f of named) assert.deepEqual(host.rec.frames[f], old.rec.frames[f]);
  assert.notDeepEqual(old.rec.frames[named[1]], old.rec.frames[named[0]], 'the frames move (the recording is not degenerate)');
  assert.ok(old.rec.frames[0].some(c => c[0] === 'texImage2D'), 'the uploads are recorded');
  assert.match(old.doc.els.get('hud').textContent, /^26 lattice gas · seed 7 · /, 'the HUD line is written');
  framesCompared.push(`bar: frames ${named.join(', ')} named, 240 frames in all`);
  assert.ok(old.qa.beat.kicks >= 6, 'the kicks burst: ' + old.qa.beat.kicks);
  assert.deepEqual(old.qa.triggerLog.map(e => [e.slot, e.fired]), TRIGGERS_FIRED);
});

// the same four through the page's own inputs: button 1 clicked, X pressed, button 3 held (pointer down, up 15 frames
// later), C held (keydown, keyup), V with Shift (the clock's hand-fix keys: no trigger), button 4 clicked
test('host proof 26: the buttons and keys, trigger 3 held by pointer and by key', async () => {
  const steps = ({ win, doc, i }) => {
    if (i === 100) doc.els.get('t1').click(); if (i === 120) win.key('keydown', 'x');
    if (i === 140) doc.els.get('t3').fire('pointerdown'); if (i === 155) doc.els.get('t3').fire('pointerup');
    if (i === 165) win.key('keydown', 'c'); if (i === 180) win.key('keyup', 'c');
    if (i === 185) win.key('keydown', 'V', { shiftKey: true }); if (i === 190) doc.els.get('t4').click();
  };
  const { old } = await prove('inputs', BASE, { frames: 240, steps });
  assert.deepEqual(old.qa.triggerLog.map(e => [e.slot, e.fired]), [['trigger1', true], ['trigger2', true], ['trigger3', true], ['trigger3', true], ['trigger4', true]]);
  framesCompared.push('inputs: 240 frames');
});

// the seed rule (the proof passes seed=7): ?seed= wins, a named start brings its own, else a random one, written into
// the address bar as the page does
test('host proof 26: the adapter\'s seed rule is the page\'s', async () => {
  const { HOST } = await import(new URL('26-lattice-gas.mjs', EXP).href + '?seed-rule');
  const rule = search => { const u = new URLSearchParams(search); const q = k => u.get(k); const num = (k, lo, hi) => { const v = parseFloat(q(k)); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null; }; return HOST.seed({ q, num, random: () => 123456789 }); };
  assert.deepEqual(rule('?seed=7'), { seed: 7, write: false });
  assert.deepEqual(rule('?seed=99999999999'), { seed: 4294967295, write: false });
  assert.deepEqual(rule('?start=dipoles'), { seed: 1, write: false });
  assert.deepEqual(rule('?start=dipoles&seed=5'), { seed: 5, write: false });
  assert.deepEqual(rule(''), { seed: 123456789, write: true });
  assert.deepEqual(HOST.seed({ q: () => null, num: () => null, random: () => 0 }), { seed: 1, write: true }, 'no crypto: seed 1, as the page');
});

test('host proof 26: no-beat mode (?qaConfidence=0), one second', async () => {
  const { old } = await prove('no-beat', BASE + '&qaConfidence=0', { frames: 60 });
  assert.ok(old.qa.beatWeight.w < 0.5, 'the beat weight fell: ' + old.qa.beatWeight.w);
  framesCompared.push('no-beat: frame 60 named, 60 frames');
});

for (const [i, m] of ['density', 'tempo', 'splash', 'mix'].entries()) for (const v of [0, 1]) {
  test(`host proof 26: macro ${i + 1} (${m}) at ${v}, ?macro${i + 1}=${v} (the slider path)`, async () => {
    const { old } = await prove(`${m}=${v}`, `${BASE}&macro${i + 1}=${v}`, { frames: 30 });
    assert.equal(old.qa.macros[i].value, v);
    framesCompared.push(`?macro${i + 1}=${v}: frame 30 named, 30 frames`);
  });
}

// the knobs as the page reads them on ?clock=shared: clock.knobs through the pick-up, clock.beatGain(n). The metronome
// has no conductor, so both runs' clocks get the same knob row: 0.5 from the start, then the end from frame 10
for (const [knob, n] of [['beat', 1], ['density', 2], ['splash', 3], ['mix', 4]]) for (const v of [0, 1]) {
  test(`host proof 26: knob ${n} (${knob}) at ${v}, clock.knob(${n}) (the controller path)`, async () => {
    const steps = ({ win, i }) => {
      const c = win.__qa.clock;
      if (i === 0) {
        c.row = Array(8).fill(null); c.row[n - 1] = 0.5;
        Object.defineProperty(c, 'knobs', { get: () => c.row.slice(), configurable: true });
        c.beatGain = k => win.Clock.beatGain(c.row[k - 1]);
      }
      if (i === 10) c.row[n - 1] = v;
    };
    const { old } = await prove(`${knob}Knob=${v}`, BASE, { frames: 30, steps });
    if (knob === 'beat') assert.equal(old.qa.beat.g, v ? 3 : 0); else assert.equal(old.qa.knobs[knob].value, v);
    framesCompared.push(`clock.knob(${n})=${v}: frame 30 named, 30 frames`);
  });
}

// ---------------------------------------------------------------- the set entry's own query (stage 2)
// The show opens Lattice Gas with set.json's entry: ?clock=shared&audio=line&in=BlackHole&capture=1&beatKnob=1 and
// its knob options, read here from set.json itself (with or without the switch to scene.html), so the proof follows
// the entry. Stand-ins, the same on both runs: the conductor (clock.js's own Clock.publish over a recording
// BroadcastChannel, a locked 120-bpm clock from the first frame, the controller's knob row), and the line input
// (navigator.mediaDevices with the Mac's microphone first and a "BlackHole 2ch" device, its stream into the analyser
// above). location is the page's, so clock.js and audio-in.js read the entry's options as in a browser.
const SetLib = require('../../../experiments/set.js');
const SET = JSON.parse(fs.readFileSync(new URL('set.json', EXP), 'utf8'));
const ENTRY = SET.scenes.find(e => e.name === 'Lattice Gas');
const entryQuery = () => {
  const u = new URL(SetLib.buildUrl(SET, ENTRY), 'http://x/');
  assert.ok(ENTRY.page === '26-lattice-gas.html' || (ENTRY.page === 'scene.html' && u.searchParams.get('s') === '26-lattice-gas'), 'the entry opens Lattice Gas: ' + ENTRY.page);
  u.searchParams.delete('s');
  // the show has no ?seed= (the page picks a random one): both runs get seed 7, so they start alike
  u.searchParams.set('seed', '7');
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
const proveEntry = (label, extra, frames, steps) => prove(label, entryQuery() + extra, { frames, env: showEnv, steps, entry: true });

test('host proof 26, the set entry: two bars on the shared clock and the line input, all four triggers', async () => {
  const { old } = await proveEntry('entry bar', '', 240, pressAll);
  assert.equal(old.qa['clock.state'].source, 'shared', 'the shared clock');
  assert.equal(old.win.__qa.clock.sharedState.state, 'locked', 'locked to the conductor');
  assert.equal(old.win.__qa.audioIn.source, 'line', 'the line input');
  assert.equal(old.win.__qa.audioIn.device.label, 'BlackHole 2ch', 'the entry\'s ?in=BlackHole picked');
  assert.equal(old.win.__qa.audioIn.status, 'line', 'the line is open');
  assert.equal(old.win.__qa.audioIn.device.deviceId, 'bh2', 'opened by its id');
  assert.ok(old.qa.beat.kicks >= 6, 'the kicks burst: ' + old.qa.beat.kicks);
  assert.deepEqual(old.qa.triggerLog.map(e => [e.slot, e.fired]), TRIGGERS_FIRED);
  framesCompared.push('entry: 240 frames');
});

test('host proof 26, the set entry: no-beat mode (&qaConfidence=0), one second', async () => {
  const { old } = await proveEntry('entry no-beat', '&qaConfidence=0', 60);
  assert.ok(old.qa.beatWeight.w < 0.5, 'the beat weight fell: ' + old.qa.beatWeight.w);
  framesCompared.push('entry no-beat: 60 frames');
});

// the beat, the density and the two knobs stage 1 recorded, at both ends from frame 10 (controls, stage 3: the beat on
// the slot's 2nd fader, the density, its amount, on the 3rd, the knobs relative, turned all the way)
test('host proof 26, the set entry: its controls are the ones these tests move', () => {
  assert.deepEqual([CONTROL_OF.beat, CONTROL_OF.density, CONTROL_OF.splash, CONTROL_OF.mix, CONTROL_OF.tempo], ['fader2', 'fader3', 'knob1', 'knob2', 'knob3']);
});
const OLD_KNOB = { beat: 1, density: 2, splash: 3, mix: 4 };   // the old page's own defaults (it reads no map)
for (const knob of ['beat', 'density', 'splash', 'mix']) for (const v of [0, 1]) {
  test(`host proof 26, the set entry: ${CONTROL_OF[knob]} (${knob}) at ${v}, from the conductor`, async () => {
    // the old page on its own knob numbers (0.5 from the start, through its pick-up), the host by its stage 3 control
    const n = OLD_KNOB[knob];
    const { old } = await proveEntry(`entry ${knob}Knob=${v}`, '', 30, ({ i, shared }) => {
      if (i === 0) shared.knobs[n - 1] = 0.5;
      if (i === 10) { shared.knobs[n - 1] = v; moveTo(shared, CONTROL_OF[knob], v); }
    });
    if (knob === 'beat') assert.equal(old.qa.beat.g, v ? 3 : 0); else assert.equal(old.qa.knobs[knob].value, v);
    framesCompared.push(`entry ${CONTROL_OF[knob]} (${knob})=${v}: 30 frames`);
  });
}

// review #502: the tempo (steps a beat) is read from the page's macro table; its knob moves it there
test('host proof 26, the set entry: the tempo on knob 3 moves the page\'s steps a beat', async () => {
  for (const v of [0, 1]) {
    const host = await runPage('host', entryQuery(), { frames: 20, env: showEnv, steps: ({ i, shared }) => { if (i === 10) moveTo(shared, CONTROL_OF.tempo, v); } });
    const m = host.qa.macros.find(x => x.name === 'tempo');
    assert.deepEqual([m.value, m.shown], [v, v ? '16' : '2'], `tempo (${CONTROL_OF.tempo}) at ${v}: the page's steps a beat`);
  }
});

test('host proof 26: totals', () => {
  assert.ok(callsCompared > 0);
  console.log(`# compared ${callsCompared} GL calls; ${framesCompared.join('; ')}`);
});
