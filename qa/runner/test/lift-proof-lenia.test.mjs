// The lift proof for 06 Lenia Effects (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, "Stage 2, made concrete", tier 3: the
// page's inline script lifted into experiments/06-lenia-effects.mjs, before the port). The page as it was before the
// lift (frozen in fixtures/lift/06-lenia-effects.html) and the page as it is now run in node, each against a recording
// stand-in WebGL2 context and stand-in window, document and canvas, with the real clock.js, audio-in.js and 06-beat.js
// on a stepped clock; then the two runs are compared frame by frame: every GL call with its arguments (uniform values,
// texture uploads and the read-backs' order included), every __qa field, the drop hook, the HUD, every element's
// text, value and classes, and what Copy setup copies. Identical, no tolerance. The harness is
// host-proof-lattice-gas.test.mjs's, with the old page's classic script run as the browser runs it.
// Same inputs on both: Math.random seeded (the page has no seed of its own: every Orbium, blob, cut and painted noise
// comes from Math.random), the metronome at its default groove (Play pressed once, as panic.js does under ?capture=1),
// a stepped performance.now(), requestAnimationFrame and AudioContext.currentTime, the canvas at 960x540. Auto's
// read-back (readPixels) answers a fixed cycle of full, empty and half-lit summaries, so Auto's branches (crowded and
// cutting, sparse and reseeding, falling, frozen) all run.
// Uploads larger than 4096 values are compared by their type, length and the SHA-256 of their bytes: still every
// value. Nothing is written to the repo: the lifted page's module script runs from a data: URL with absolute imports,
// each run with its own copy of the module (06-lenia-effects.mjs?lift-N) and of clock.js and audio-in.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const require = createRequire(import.meta.url);
const EXP = new URL('../../../experiments/', import.meta.url);
const BEFORE = new URL('./fixtures/lift/06-lenia-effects.html', import.meta.url);
const CLOCK = require.resolve('../../../experiments/clock.js'), AUDIO = require.resolve('../../../experiments/audio-in.js');
const BEAT = require.resolve('../../../experiments/06-beat.js');
const W = 960, H = 540, FPS_MS = 1000 / 60, T0 = 1000, BASE = '?capture=1', SEED = 7;

// ---------------------------------------------------------------- the pages' scripts
// inline scripts only (<script src=…> are the shared files, run by the harness); before: one classic, after: one module
function pageScripts(src) {
  const classic = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const mod = [...src.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const srcs = [...src.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  return { classic, module: mod, srcs, title: /<title>([^<]*)<\/title>/.exec(src)[1] };
}
// the page's globals, handed to its script as parameters so each run gets its own stand-ins
const GLOBALS = ['window', 'document', 'location', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'console',
  'Clock', 'AudioIn', 'LeniaBeat', 'navigator', 'prompt', 'setTimeout'];
async function loadModuleScript(code, rename) {
  const imports = [], body = [];
  let inImport = false;
  for (const line of code.split('\n')) {
    if (/^import\s/.test(line) || inImport) { imports.push(line); inImport = !/from\s+'[^']+';\s*$/.test(line); } else body.push(line);
  }
  const abs = imports.map(l => l.replace(/from '\.\/([^']+)'/, (_, f) => `from '${rename(f)}'`));
  assert.ok(abs.join('\n').includes("from 'file:"), 'the module script imports the scene by an absolute URL');
  const src = `${abs.join('\n')}\nexport default function run({ ${GLOBALS.join(', ')} }) {\n${body.join('\n')}\n}`;
  return (await import('data:text/javascript,' + encodeURIComponent(src))).default;
}

// ---------------------------------------------------------------- seeded Math.random, the stepped clock and audio
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function steppedTime() {
  let T = T0;
  return { now: () => T, step(dt) { T += dt; }, get T() { return T; } };
}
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
          for (let i = 0; i < a.length; i++) a[i] = i * hz < 120 ? -25 - 50 * ph : i * hz < 2000 ? -40 - 30 * ((ctx.currentTime * 4) % 1) : -85;
        },
        getFloatTimeDomainData(a) { a.fill(0); } });
    }
  };
}

// ---------------------------------------------------------------- the recording WebGL2 stand-in
const UNIFORM = /uniform\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+([^;]+);/g;
// Auto's read-back: a cycle of summaries (all lit, empty, half lit with motion, all lit and still), one per call
const READBACK = [[255, 0, 255], [255, 0, 255], [0, 0, 0], [0, 0, 0], [120, 90, 255], [60, 30, 0], [255, 0, 255]];
function recordingGL() {
  const C = { TEXTURE0: 33984, COMPILE_STATUS: 'COMPILE_STATUS', LINK_STATUS: 'LINK_STATUS', ACTIVE_UNIFORMS: 'ACTIVE_UNIFORMS', FRAMEBUFFER_COMPLETE: 'FRAMEBUFFER_COMPLETE' };
  const counts = {}, frames = [[]];
  let cur = frames[0], reads = 0;
  const ser = x => {
    if (x === null || x === undefined || typeof x === 'string' || typeof x === 'boolean') return x;
    if (typeof x === 'number') return Object.is(x, -0) ? '-0' : Number.isNaN(x) ? 'NaN' : x;
    if (ArrayBuffer.isView(x)) return { [x.constructor.name]: x.length > 4096 ? { n: x.length, sha256: createHash('sha256').update(new Uint8Array(x.buffer, x.byteOffset, x.byteLength)).digest('hex') } : Array.from(x, ser) };
    if (Array.isArray(x)) return x.map(ser);
    if (x.__id) return '@' + x.__id;
    return Object.fromEntries(Object.keys(x).sort().map(k => [k, ser(x[k])]));
  };
  const obj = kind => { counts[kind] = (counts[kind] || 0) + 1; return { __id: `${kind}#${counts[kind]}` }; };
  const uniformsOf = p => p.shaders.flatMap(s => [...(s.src || '').matchAll(UNIFORM)].flatMap(m => m[1].split(',').map(n => n.trim()).map(n => n.replace(/\[.*\]$/, '[0]'))));
  const answer = {
    getExtension: () => ({}), checkFramebufferStatus: () => C.FRAMEBUFFER_COMPLETE, getShaderParameter: () => true,
    getShaderInfoLog: () => '', getProgramInfoLog: () => '',
    getProgramParameter: (p, k) => (k === C.ACTIVE_UNIFORMS ? uniformsOf(p).length : true),
    getActiveUniform: (p, i) => ({ name: uniformsOf(p)[i], size: 1, type: 0 }),
    getUniformLocation: (p, n) => ({ __id: `loc(${p.__id}:${n.replace(/\[0\]$/, '')})` }),
    shaderSource: (s, src) => { s.src = src; }, attachShader: (p, s) => { p.shaders.push(s); },
    readPixels: (x, y, w, h, f, t, px) => { const v = READBACK[reads++ % READBACK.length]; for (let i = 0; i < px.length; i += 4) { const lit = ((i >> 2) % 3) !== 1 || v[2] === 255; px[i] = lit ? v[0] : 0; px[i + 1] = v[1]; px[i + 2] = lit ? v[2] : 0; px[i + 3] = 255; } },
  };
  const gl = new Proxy({}, {
    get(_, k) {
      if (typeof k !== 'string') return undefined;
      if (k in C) return C[k];
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      return (...args) => {
        const r = k in answer ? answer[k](...args) : undefined;
        cur.push([k, ...args.map(ser)]);   // after the answer: readPixels's array as the page then reads it
        if (k.startsWith('create')) { const o = obj(k.slice(6)); if (k === 'createProgram') o.shaders = []; return o; }
        return r;
      };
    },
  });
  return { gl, frames, mark() { frames.push(cur = []); } };
}

// ---------------------------------------------------------------- window, document, canvas
function fakeEl(tag, id, all) {
  const listeners = {};
  const el = {
    tagName: tag.toUpperCase(), children: [], textContent: '', value: '', type: '', style: {}, onclick: null, dataset: {},
    classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, contains(c) { return this.set.has(c); },
      toggle(c, on) { if (on === undefined) on = !this.set.has(c); if (on) this.set.add(c); else this.set.delete(c); return on; } },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    click() { const ev = { target: el, preventDefault() {} }; const r = el.onclick ? el.onclick(ev) : undefined; for (const f of [...(listeners.click || [])]) f(ev); return r; },
    fire(type, extra = {}) { const ev = { type, target: el, preventDefault() {}, ...extra }; for (const f of [...(listeners[type] || [])]) f(ev); },
    setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: el.clientWidth || W, height: el.clientHeight || H }),
    remove() {}, select() {},
  };
  let _id = '';
  Object.defineProperty(el, 'id', { get: () => _id, set: v => { _id = v; if (v) all.set(v, el); }, enumerable: true });
  el.id = id;
  return el;
}
// the elements in the page's HTML, with their tags and the HTML's own classes (Auto's button starts "on")
function fakeDoc(page, title, gl) {
  const els = new Map();
  for (const m of page.matchAll(/<(\w+)\s([^>]*)>/g)) {
    const id = /\bid="([^"]+)"/.exec(m[2]); if (!id) continue;
    const el = fakeEl(m[1], id[1], els);
    const cls = /class="([^"]+)"/.exec(m[2]); if (cls) for (const c of cls[1].split(/\s+/)) el.classList.add(c);
    const type = /type="([^"]+)"/.exec(m[2]); if (type) el.type = type[1];
  }
  const canvas = els.get('c');
  canvas.clientWidth = W; canvas.clientHeight = H; canvas.width = 300; canvas.height = 150;
  canvas.getContext = () => gl;
  const body = fakeEl('body', '', els);
  return { title, readyState: 'complete', body, documentElement: { style: { setProperty() {} } }, getElementById: id => els.get(id) || null,
    createElement: tag => fakeEl(tag, '', els), execCommand: () => true, els, canvas };
}
function fakeWin(search, time) {
  let id = 0;
  const rafs = new Map(), listeners = {};
  return {
    performance: { now: time.now, timeOrigin: 0 }, location: { search, origin: 'http://localhost:8000', pathname: '/experiments/06-lenia-effects.html', href: 'http://localhost:8000/experiments/06-lenia-effects.html' + search },
    devicePixelRatio: 1, console: { error() {}, warn() {}, log() {} },
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    __qaSectionDrop: (b, S, d) => { const k = Math.floor(b / S); return b - k * S < d ? k * S + d : (k + 1) * S + d; },
    key(type, key, mods = {}) { const ev = { type, key, repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, target: {}, ...mods, preventDefault() {} }; for (const f of [...(listeners[type] || [])]) f(ev); },
    runFrames() { const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(time.T); },
    get pending() { return rafs.size; },
  };
}

// ---------------------------------------------------------------- one run of one page
let runN = 0;
const REAL = Object.fromEntries(['BroadcastChannel', 'navigator', 'location', 'LeniaBeat'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
const realPerf = Object.getOwnPropertyDescriptor(globalThis, 'performance'), realRandom = Math.random;
const setGlobal = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
const restore = k => { if (REAL[k]) Object.defineProperty(globalThis, k, REAL[k]); else delete globalThis[k]; };
// kind 'before': the frozen page; 'after': experiments/06-lenia-effects.html. steps(ctx) runs before frame i
async function runPage(kind, query, { frames, steps = () => {}, env = null, play = true } = {}) {
  const n = ++runN, time = steppedTime(), rec = recordingGL();
  const page = kind === 'before' ? fs.readFileSync(BEFORE, 'utf8') : fs.readFileSync(new URL('06-lenia-effects.html', EXP), 'utf8');
  const scripts = pageScripts(page);
  assert.deepEqual(scripts.srcs, ['clock.js', 'audio-in.js', '06-beat.js', 'panic.js'], `${kind}: the page's shared scripts`);
  const win = fakeWin(query, time), doc = fakeDoc(page, scripts.title, rec.gl);
  setGlobal('performance', win.performance);
  globalThis.AudioContext = fakeAudioContext(time);
  setGlobal('location', win.location);   // clock.js and audio-in.js read the page's URL (?qaConfidence, ?in, ?clock)
  const shared = env && env(time, query);
  if (shared) for (const [k, v] of Object.entries(shared.globals)) setGlobal(k, v);
  Math.random = mulberry32(SEED);
  const clip = [], clocks = [];
  try {
    delete require.cache[CLOCK]; delete require.cache[AUDIO]; delete require.cache[BEAT];
    // the page's clock, kept for the steps and the snapshot (06 has no __qa.clock), and stopped after the run
    const RealClock = require(CLOCK);
    win.Clock = Object.assign(Object.create(RealClock), { create: (...a) => { const c = RealClock.create(...a); clocks.push(c); return c; } });
    win.AudioIn = require(AUDIO); win.LeniaBeat = require(BEAT);
    setGlobal('LeniaBeat', win.LeniaBeat);   // the module reads the classic helper from the page's global
    const nav = { clipboard: { writeText: async t => { clip.push(t); } } };
    const g = { window: win, document: doc, location: win.location, performance: win.performance, requestAnimationFrame: win.requestAnimationFrame.bind(win),
      cancelAnimationFrame: win.cancelAnimationFrame.bind(win), console: win.console, Clock: win.Clock, AudioIn: win.AudioIn, LeniaBeat: win.LeniaBeat,
      navigator: nav, prompt: () => null, setTimeout: () => 0 };
    if (kind === 'before') {
      assert.equal(scripts.classic.length, 1, 'before: one inline classic script'); assert.equal(scripts.module.length, 0);
      new Function(...GLOBALS, scripts.classic[0])(...GLOBALS.map(k => g[k]));
    } else {
      assert.equal(scripts.classic.length, 0, 'after: the inline classic script is gone (lifted into 06-lenia-effects.mjs)');
      assert.equal(scripts.module.length, 1, 'after: one module script');
      assert.match(scripts.module[0], /from '\.\/06-lenia-effects\.mjs';/, 'after: the page loads the scene module');
      const run = await loadModuleScript(scripts.module[0], f => new URL(f, EXP).href + (f === '06-lenia-effects.mjs' ? `?lift-${n}` : ''));
      run(g);
    }
    for (let i = 0; i < 50 && !win.pending; i++) await new Promise(r => setImmediate(r));
    assert.ok(win.pending, `${kind}: the frame loop started`);
    if (play) doc.els.get('play').click();   // ?capture=1: panic.js presses Play once
    for (let i = 0; i < frames; i++) {
      if (i === 1) for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r));   // the line input's promises land
      await steps({ win, doc, i, time, shared, clock: clocks[0] });
      time.step(FPS_MS); if (shared) shared.feed(); rec.mark(); win.runFrames();
    }
    assert.equal(clocks.length, 1, `${kind}: one clock`);
    const qa = snapshotQa(win, clocks[0]);
    const dom = snapshotDom(doc);
    return { rec, win, doc, qa, dom, clip, clock: clocks[0] };
  } finally {
    for (const c of clocks) try { c.stop(); } catch (e) {}   // its setInterval, so node can exit
    Math.random = realRandom;
    Object.defineProperty(globalThis, 'performance', realPerf);
    delete globalThis.AudioContext;
    restore('location'); restore('LeniaBeat');
    if (shared) for (const k of Object.keys(shared.globals)) restore(k);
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
function snapshotQa(win, clock) {
  const qa = win.__qa, out = {};
  for (const k of Object.keys(qa)) out[k] = QA_SKIP_VALUE.has(k) ? typeof qa[k] : plain(qa[k]);
  out['clock.state'] = { playing: clock.playing, source: clock.source, step: clock.step, hits: (clock.hitLog || []).length, read: plain(clock.read()) };
  out['__qa keys in order'] = Object.keys(qa);
  // the drop hook: 06 has none (no __qaNextDrop, no __qaNowBars), on both
  out.dropHook = { next: typeof win.__qaNextDrop, nowBars: win.__qaNowBars, shift: win.__qaShift, forceDrop: typeof qa.forceDrop };
  out.fakeBeatGain = [qa.fakeBeatGain(0.5), qa.fakeBeatGain(9), qa.fakeBeatGain('x'), qa.fakeBeatGain(null)];
  return out;
}
// every element: its text, value and classes, and the buttons the page made (presets, looks)
function snapshotDom(doc) {
  const out = { title: doc.title };
  for (const [id, el] of doc.els) out[id || el.tagName] = { text: el.textContent, value: String(el.value), cls: [...el.classList.set].sort(), kids: el.children.map(c => [c.textContent, [...c.classList.set].sort()]) };
  return out;
}

// ---------------------------------------------------------------- the comparison
function firstDiff(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return { i, before: a[i], after: b[i] };
  return null;
}
let callsCompared = 0, runsCompared = 0;
const framesCompared = [];
function sameRuns(label, a, b) {
  assert.equal(b.rec.frames.length, a.rec.frames.length, `${label}: the number of frames`);
  a.rec.frames.forEach((calls, f) => {
    const d = firstDiff(calls, b.rec.frames[f]);
    const what = f === 0 ? 'init (before the first frame)' : `frame ${f}`;
    assert.equal(d, null, d && `${label}, ${what}: call ${d.i} differs\n  before: ${JSON.stringify(d.before)}\n  after:  ${JSON.stringify(d.after)}`);
    callsCompared += calls.length;
  });
  assert.ok(a.rec.frames.slice(1).every(c => c.some(x => x[0] === 'drawArrays')), `${label}: every frame drew`);
  assert.deepEqual(Object.keys(b.qa).sort(), Object.keys(a.qa).sort(), `${label}: the same __qa fields`);
  for (const k of Object.keys(a.qa)) assert.deepEqual(b.qa[k], a.qa[k], `${label}: __qa.${k}`);
  assert.deepEqual(b.dom, a.dom, `${label}: the page's elements (HUD, buttons, sliders)`);
  assert.deepEqual(b.clip, a.clip, `${label}: Copy setup's text`);
  runsCompared++;
}
async function prove(label, query, opts) {
  const a = await runPage('before', query, opts), b = await runPage('after', query, opts);
  sameRuns(label, a, b);
  framesCompared.push(`${label}: ${opts.frames}`);
  return { a, b };
}
const calls = (run, name) => run.rec.frames.flat().filter(c => c[0] === name);

// ---------------------------------------------------------------- the page's own runs
test('lift proof 06: two bars at 60 fps (240 frames), Auto through its branches', async () => {
  const { a } = await prove('bar', BASE, { frames: 240 });
  const pick = a.rec.frames[120];
  assert.notDeepEqual(a.rec.frames[121], pick, 'the frames move (the recording is not degenerate)');
  assert.ok(calls(a, 'readPixels').length >= 15, "Auto's read-back ran: " + calls(a, 'readPixels').length);
  assert.ok(a.rec.frames[0].some(c => c[0] === 'texSubImage2D'), 'the seed upload is recorded');
  assert.ok(a.win.__qa.beat && a.win.__qa.nobeat && a.win.__qa.lights, '__qa.beat, nobeat, lights written');
  assert.match(a.doc.els.get('hud').textContent, /^metronome · four · 120 bpm 4\/4 · ▶ · beat weight /, 'the HUD line is written');
  assert.ok(a.qa['clock.state'].hits > 0 && a.qa.beatLog.length > 0, 'the metronome plays and the hits are logged');
  const [, cuts, reseeds] = /(\d+) cuts · (\d+) reseeds/.exec(a.doc.els.get('hud').textContent).map(Number);
  assert.ok(cuts > 0 && reseeds > 0, `Auto cut holes and reseeded (${cuts} cuts, ${reseeds} reseeds)`);
});

test('lift proof 06: the metronome stopped (no Play), two seconds: the stopped-clock paths of Auto', async () => {
  const { a } = await prove('stopped', '', { frames: 120, play: false });
  assert.equal(a.qa['clock.state'].playing, false);
});

// no-beat mode: 06 reads no ?qaConfidence; QA sets it with __qa.forceConfidence(0) (audio-in), from the first frame
const noBeat = ({ win, i }) => { if (i === 0) win.__qa.forceConfidence(0); };
test('lift proof 06: no-beat mode (__qa.forceConfidence(0)), two seconds', async () => {
  const { a } = await prove('no-beat', BASE, { frames: 120, steps: noBeat });
  assert.ok(a.win.__qa.nobeat.w < 0.5, 'the beat weight fell: ' + a.win.__qa.nobeat.w);
});

// the beat knob (06-beat.js: clock.beatGain(?beatKnob), g at most 2) on the metronome: both clocks get the same
// knob row, 0.5 from the start, then the end from frame 10
for (const v of [0, 1]) {
  test(`lift proof 06: beat knob 1 at ${v}, clock.beatGain(1)`, async () => {
    const steps = ({ win, i, clock: c }) => {
      if (i === 0) { c.row = Array(8).fill(null); c.row[0] = 0.5; c.beatGain = k => win.Clock.beatGain(c.row[k - 1]); }
      if (i === 10) c.row[0] = v;
    };
    const { a } = await prove(`beatKnob=${v}`, BASE + '&lights=1', { frames: 60, steps });
    assert.equal(a.win.__qa.beat.g, v ? 2 : 0, 'the knob reaches its end (g at most 2 here)');
  });
}

// every button, slider, text field and key the page has, once each, and the finger: draw, erase, draw while paused
test('lift proof 06: each button, slider, pattern, key and the brush once', async () => {
  const SLIDERS = { bpm: 133, bpb: 3, swing: 0.12, human: 4, T: 12, mu: 0.16, sigma: 0.017, fill: 20, thin: 55, refill: 5,
    fxBloom: 0.9, fxEmboss: 0.5, fxSheen: 0.4, fxPal: 3, fxZoom: 1.02, fxDecay: 0.9, fxBulge: 0.8 };
  const plan = [];
  const at = (f, fn) => plan.push([f, fn]);
  const click = id => ({ doc }) => doc.els.get(id).click();
  let f = 20;
  for (const id of ['mute', 'padBars', 'mKickMu', 'mKickBlob', 'mSnareFlash', 'mHatShimmer', 'mPadHue', 'mPadSigma', 'fxBloomBeat', 'fxPalDrift', 'hudMode', 'lights', 'auto', 'auto', 'reset', 'clear', 'reset']) at(f += 4, click(id));
  for (const box of ['presets', 'looks']) for (let k = 0; k < 5; k++) at(f += 4, ({ doc }) => { const b = doc.els.get(box).children[k]; if (b) b.click(); });
  for (const [id, v] of Object.entries(SLIDERS)) at(f += 3, ({ doc }) => { const el = doc.els.get(id); el.value = String(v); el.fire('input'); });
  for (const [lane, p] of [['kick', 'x..x..x...x.X...'], ['snare', '....x..x....x..'], ['hat', 'xxxx']]) at(f += 3, ({ doc }) => { const el = doc.els.get(lane); el.value = p; el.fire('input'); el.fire('change'); });
  at(f += 4, ({ win }) => win.key('keydown', 'l')); at(f += 4, ({ win }) => win.key('keydown', 'L', { repeat: true })); at(f += 2, ({ win }) => win.key('keydown', 'L'));
  at(f += 4, ({ win }) => win.key('keydown', 'l', { target: { tagName: 'INPUT' } }));
  // the brush: one finger draws a stroke, a second finger erases, both up; then pause and draw (the dt 0 step)
  const c = ({ doc }) => doc.els.get('c');
  at(f += 4, x => c(x).fire('pointerdown', { pointerId: 1, clientX: 300, clientY: 200 }));
  at(f += 2, x => c(x).fire('pointermove', { pointerId: 1, clientX: 340, clientY: 230 }));
  at(f += 2, x => c(x).fire('pointerdown', { pointerId: 2, clientX: 600, clientY: 400 }));
  at(f += 2, x => c(x).fire('pointermove', { pointerId: 1, clientX: 380, clientY: 260 }));
  at(f += 2, x => c(x).fire('pointerup', { pointerId: 2 }));
  at(f += 2, x => c(x).fire('pointercancel', { pointerId: 1 }));
  at(f += 3, click('pause'));
  at(f += 2, x => c(x).fire('pointerdown', { pointerId: 3, clientX: 100, clientY: 100 }));
  at(f += 2, x => c(x).fire('pointermove', { pointerId: 3, clientX: 140, clientY: 90 }));
  at(f += 2, x => c(x).fire('pointerup', { pointerId: 3 }));
  at(f += 2, click('pause'));
  at(f += 3, async ({ doc }) => { await doc.els.get('copy').click(); for (let k = 0; k < 5; k++) await new Promise(r => setImmediate(r)); });
  at(f += 3, click('play')); at(f += 20, click('play'));   // stop and start again (palette drift syncs)
  const frames = f + 30;
  const steps = async ctx => { for (const [g, fn] of plan) if (g === ctx.i) await fn(ctx); };
  const { a } = await prove('inputs', BASE, { frames, steps });
  assert.equal(a.clip.length, 1, 'Copy setup copied once');
  assert.match(a.clip[0], /^06 · Lenia \+ effects · /);
  assert.ok(calls(a, 'uniform1f').some(c => c[1] === '@loc(Program#1:uBrushR)' && c[2] > 0), 'the brush drew');
  assert.ok(calls(a, 'uniform1f').some(c => c[1] === '@loc(Program#1:uErase)' && c[2] === 1), 'two fingers erased');
  assert.ok(calls(a, 'uniform1f').some(c => c[1] === '@loc(Program#1:uDt)' && c[2] === 0), 'paused: the dt 0 step for the brush');
});

// ---------------------------------------------------------------- the page's options (its header and loadFromUrl)
const OPTIONS = [
  ['lights=0', '&lights=0'], ['lights=1', '&lights=1'], ['size=512', '&size=512'],
  ['look=clean', '&look=clean'], ['look=chrome', '&look=chrome'], ['look=dream', '&look=dream'], ['look=pulse', '&look=pulse'],
  ['preset=break', '&preset=break'], ['preset=half', '&preset=half'], ['preset=waltz', '&preset=waltz'],
  ['effects by hand', '&fxBloom=0.3&fxBloomBeat=0&fxEmboss=0.8&fxSheen=0.7&fxPal=5&fxPalDrift=0&fxZoom=1.03&fxDecay=0.995&fxBulge=1'],
  ['groove by hand', '&bpm=150&bpb=7&swing=0.3&human=10&kick=x.x.x.x.x.x.x.x.&snare=..x...x...x...x.&hat=xxxxxxxxxxxxxxxx&padBars=4&muted=1'],
  ['rule by hand', '&T=4&mu=0.3&sigma=0.005&fill=0&thin=95&refill=1'],
  ['maps by URL', '&mKickMu=1&mKickBlob=0&mSnareFlash=0&mHatShimmer=0&mPadHue=0&mPadSigma=1'],
  ['auto=0, hud=short', '&auto=0&hud=short'],
  ['Auto tuning', '&aStep=0.001&aFloor=0.2&aKick=0.3&aFall=0.01&aCut=0.3'],
  ['beatGain=0', '&beatGain=0&lights=1'], ['beatGain=2', '&beatGain=2&lights=1'], ['beatKnob=3', '&beatKnob=3'],
];
for (const [label, extra] of OPTIONS) {
  test(`lift proof 06: ?${extra.slice(1)} (${label}), one second`, async () => {
    await prove(label, BASE + extra, { frames: 60 });
  });
}

// ---------------------------------------------------------------- the set entry's own query
// The show opens Lenia with set.json's entry and defaults (?clock=shared&audio=line&in=BlackHole&capture=1&beatKnob=1
// &lights=1), read here from set.json itself. Stand-ins, the same on both runs: the conductor (clock.js's own
// Clock.publish over a recording BroadcastChannel, a locked 120-bpm clock from the first frame, the controller's knob
// row) and the line input (navigator.mediaDevices with the Mac's microphone first and a "BlackHole 2ch" device).
const SetLib = require('../../../experiments/set.js');
const SET = JSON.parse(fs.readFileSync(new URL('set.json', EXP), 'utf8'));
const ENTRY = SET.scenes.find(e => e.name === 'Lenia Effects');
const entryQuery = () => {
  const u = new URL(SetLib.buildUrl(SET, ENTRY), 'http://x/');
  assert.ok(ENTRY.page === '06-lenia-effects.html' || (ENTRY.page === 'scene.html' && u.searchParams.get('s') === '06-lenia-effects'), 'the entry opens Lenia: ' + ENTRY.page);
  u.searchParams.delete('s');
  return '?' + u.searchParams.toString();
};
const showEnv = (time, search) => {
  const chans = [], Clock = require(CLOCK);
  class FakeChannel { constructor(name) { this.name = name; this.onmessage = null; chans.push(this); } postMessage() {} close() {} }
  const BPM = 120, t0 = time.T;
  const beats = () => (time.T - t0) / 1000 * BPM / 60;
  const conductor = { ctx: {}, playing: true, jumps: [], settings: { bpb: 4 }, now: () => beats(),
    read() { const b = beats(); return { beats: b, bpm: BPM, phase: b % 1, bar: Math.floor(b / 4), beatInBar: Math.floor(b % 4), confidence: 1 }; },
    get trackerState() { return { state: 'locked' }; } };
  const pub = Clock.publish(conductor, { post: m => { for (const c of chans) if (c.name === 'cellular-viz-clock' && c.onmessage) c.onmessage({ data: m }); }, epochNow: () => time.T, timers: false });
  const devs = [{ kind: 'audioinput', deviceId: 'default', label: 'MacBook Pro Microphone', groupId: 'm' }, { kind: 'audioinput', deviceId: 'bh2', label: 'BlackHole 2ch', groupId: 'g' }];
  const navigator = { mediaDevices: { enumerateDevices: async () => devs, getUserMedia: async c => ({ constraints: c, getTracks: () => [] }) } };
  const AC = globalThis.AudioContext;
  AC.prototype.createMediaStreamSource = function (stream) { return { stream, connect() {}, disconnect() {} }; };
  return { pub, chans, knobs: Array(8).fill(null), globals: { BroadcastChannel: FakeChannel, navigator },
    feed() { pub.setKnobs(this.knobs); pub.tick(); } };
};
const proveEntry = (label, extra, frames, steps) => prove(label, entryQuery() + extra, { frames, env: showEnv, steps });

test('lift proof 06, the set entry: its query is the one these tests run', () => {
  const { s, ...knobs } = ENTRY.query;   // s: the scene host's name since the port (10 Dec)
  assert.ok(s === undefined || s === '06-lenia-effects'); assert.deepEqual(knobs, { lights: '1' });
  assert.equal(SET.defaults.beatKnob, '1');
  assert.equal(entryQuery(), '?clock=shared&audio=line&in=BlackHole&capture=1&beatKnob=1&lights=1');
});

test('lift proof 06, the set entry: two bars on the shared clock and the line input, the lights on', async () => {
  const { a } = await proveEntry('entry bar', '', 240);
  assert.equal(a.qa['clock.state'].source, 'shared', 'the shared clock');
  assert.equal(a.clock.sharedState.state, 'locked', 'locked to the conductor');
  assert.equal(a.win.__qa.audioIn.source, 'line', 'the line input');
  assert.equal(a.win.__qa.audioIn.device.deviceId, 'bh2', "the entry's ?in=BlackHole, opened by its id");
  assert.equal(a.win.__qa.lights.on, true, 'the lights on (the entry)');
  assert.ok(a.win.__qa.lights.fired > 0, 'the lights fired: ' + a.win.__qa.lights.fired);
});

test('lift proof 06, the set entry: no-beat mode (__qa.forceConfidence(0)), two seconds', async () => {
  const { a } = await proveEntry('entry no-beat', '', 120, noBeat);
  assert.ok(a.win.__qa.nobeat.w < 0.5, 'the beat weight fell: ' + a.win.__qa.nobeat.w);
});

// the entry names no knob of its own: the beat (beatKnob=1 from the defaults) at both ends, from the conductor's row
for (const v of [0, 1]) {
  test(`lift proof 06, the set entry: knob 1 (beat) at ${v}, from the conductor`, async () => {
    const { a } = await proveEntry(`entry beatKnob=${v}`, '', 60, ({ i, shared }) => {
      if (i === 0) shared.knobs[0] = 0.5;
      if (i === 10) shared.knobs[0] = v;
    });
    assert.equal(a.win.__qa.beat.g, v ? 2 : 0, 'the knob reaches its end (g at most 2 here)');
  });
}

test('lift proof 06: totals', () => {
  assert.ok(callsCompared > 0);
  console.log(`# compared ${callsCompared} GL calls in ${runsCompared} pairs of runs; frames: ${framesCompared.join('; ')}`);
});
