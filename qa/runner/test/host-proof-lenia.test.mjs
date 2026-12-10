// The scene host's proof for 06 Lenia Effects (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, "Stage 2, made concrete", tier 3,
// step 2: the port). 06-lenia-effects.html's scripts and scene.html?s=06-lenia-effects's run in node, each against a
// recording stand-in WebGL2 context and stand-in window, document and canvas, with the real clock.js, audio-in.js and
// 06-beat.js on a stepped clock; then the two runs are compared frame by frame: every GL call with its arguments
// (uniform values, texture uploads and the read-backs' order included), the page's __qa fields, the drop hook (none on
// either: report-only, the user's ruling of 10 Dec), the title and the HUD. The harness is lift-proof-lenia.test.mjs's
// (the old page's side) and host-proof-lattice-gas.test.mjs's (the host's side).
// Same inputs on both: Math.random seeded (Lenia has no seed of its own), the metronome at its default groove (Play
// pressed once, as panic.js does under ?capture=1), a stepped performance.now(), requestAnimationFrame and
// AudioContext.currentTime, the canvas at 960x540 (one run at the capture stage's 1920x1080: the 1024x1024 cap).
// Auto's read-back (readPixels) answers a fixed cycle of summaries, so Auto's branches all run.
// audio-in's energy (and its kick-onset detector) is stepped by the scene's audio.read() once a frame, as on the page:
// HOST.ownEnergy keeps the host's loop from stepping it again (#482); the probe counts both steps per frame.
// The init order: the page builds the trail textures in its first frame's resize, the host's init (hosted: the page's
// loadFromUrl tail, then its first resize) before the first frame, so init and frame 1 are compared as one stream, in
// order, and every frame after on its own.
// Known __qa differences (the standing rule of 8 Dec: the GL calls identical, no check reads them, listed in the PR):
// the host's own rows (HOST_ONLY below) are extra; window.__qaNowBars is written by the host's loop each frame (only
// forceDrop reads it, and there is none); __qa.noDrop = true on the host's side only (Lenia has no musical drop, the user,
// 10 Dec; the old page has no such row). The HUD's cadence is the host's (every 200 ms, the page's every 100 ms):
// the text is compared at every frame where both wrote it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const require = createRequire(import.meta.url);
const EXP = new URL('../../../experiments/', import.meta.url);
const CLOCK = require.resolve('../../../experiments/clock.js'), AUDIO = require.resolve('../../../experiments/audio-in.js');
const BEAT = require.resolve('../../../experiments/06-beat.js');
const W = 960, H = 540, FPS_MS = 1000 / 60, T0 = 1000, BASE = '?capture=1', SEED = 7;
const html = name => fs.readFileSync(new URL(name, EXP), 'utf8');

// ---------------------------------------------------------------- the pages' scripts
function pageScripts(src) {
  const classic = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const mod = [...src.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const srcs = [...src.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  return { classic, module: mod, srcs, title: /<title>([^<]*)<\/title>/.exec(src)[1] };
}
const GLOBALS = ['window', 'document', 'location', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'console',
  'Clock', 'AudioIn', 'LeniaBeat', 'navigator', 'prompt', 'setTimeout', 'importer'];
async function loadModuleScript(code, rename) {
  const imports = [], body = [];
  let inImport = false;
  for (const line of code.split('\n')) {
    if (/^import\s/.test(line) || inImport) { imports.push(line); inImport = !/from\s+'[^']+';\s*$/.test(line); } else body.push(line);
  }
  const abs = imports.map(l => l.replace(/from '\.\/([^']+)'/, (_, f) => `from '${rename(f)}'`));
  assert.ok(abs.join('\n').includes("from 'file:"), 'the module script imports by an absolute URL');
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
function fakeDoc(page, title, gl, [cw, ch] = [W, H]) {
  const els = new Map();
  for (const m of page.matchAll(/<(\w+)\s([^>]*)>/g)) {
    const id = /\bid="([^"]+)"/.exec(m[2]); if (!id) continue;
    const el = fakeEl(m[1], id[1], els);
    const cls = /class="([^"]+)"/.exec(m[2]); if (cls) for (const c of cls[1].split(/\s+/)) el.classList.add(c);
    const type = /type="([^"]+)"/.exec(m[2]); if (type) el.type = type[1];
  }
  const canvas = els.get('c');
  canvas.clientWidth = cw; canvas.clientHeight = ch; canvas.width = 300; canvas.height = 150;
  // the HUD's writes, by frame (the host writes it every 200 ms, the page every 100 ms)
  const hud = els.get('hud'), hudLog = [];
  let hudText = '';
  Object.defineProperty(hud, 'textContent', { get: () => hudText, set: v => { hudText = String(v); hudLog.push([doc.frame, hudText]); }, enumerable: true });
  canvas.getContext = () => gl;
  const body = fakeEl('body', '', els);
  const doc = { title, readyState: 'complete', body, documentElement: { style: { setProperty() {} } }, getElementById: id => els.get(id) || null,
    createElement: tag => fakeEl(tag, '', els), execCommand: () => true, els, canvas, hudLog, frame: 0 };
  return doc;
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
// kind 'old': 06-lenia-effects.html; 'host': scene.html?s=06-lenia-effects. steps(ctx) runs before frame i
async function runPage(kind, query, { frames, steps = () => {}, env = null, play = true, size = [W, H] } = {}) {
  const n = ++runN, time = steppedTime(), rec = recordingGL();
  const pageName = kind === 'old' ? '06-lenia-effects.html' : 'scene.html';
  const search = kind === 'old' ? query : `?s=06-lenia-effects${query ? '&' + query.slice(1) : ''}`;
  const page = html(pageName), scripts = pageScripts(page);
  assert.deepEqual(scripts.srcs, kind === 'old' ? ['clock.js', 'audio-in.js', '06-beat.js', 'panic.js'] : ['panic.js', 'clock.js', 'audio-in.js'], `${kind}: the page's shared scripts`);
  const win = fakeWin(search, time), doc = fakeDoc(page, scripts.title, rec.gl, size);
  setGlobal('performance', win.performance);
  globalThis.AudioContext = fakeAudioContext(time);
  setGlobal('location', win.location);   // clock.js and audio-in.js read the page's URL (?in, ?clock)
  const shared = env && env(time, search);
  if (shared) for (const [k, v] of Object.entries(shared.globals)) setGlobal(k, v);
  Math.random = mulberry32(SEED);
  const clocks = [];
  try {
    delete require.cache[CLOCK]; delete require.cache[AUDIO]; delete require.cache[BEAT];
    // the run's clock, kept for the steps and the snapshot, and stopped after the run
    const RealClock = require(CLOCK);
    win.Clock = Object.assign(Object.create(RealClock), { create: (...a) => { const c = RealClock.create(...a); clocks.push(c); return c; } });
    win.AudioIn = require(AUDIO); win.LeniaBeat = require(BEAT);
    // the probe: audio-in's energy step and its kick-onset step, counted per frame (once a frame on both sides)
    const steps1 = { energy: [], onset: [] }, RealAudioIn = win.AudioIn;
    const count = (k, a, name) => { const f = a[name]; a[name] = function (...x) { steps1[k][doc.frame] = (steps1[k][doc.frame] || 0) + 1; return f.apply(this, x); }; };
    win.AudioIn = Object.assign(Object.create(RealAudioIn), { create: (...x) => { const a = RealAudioIn.create(...x); count('energy', a, 'stepEnergy'); count('onset', a.eKick, 'step'); return a; } });
    setGlobal('LeniaBeat', win.LeniaBeat);   // 06-beat.js's global (in node the module's import of it sets none)
    const importer = name => import(new URL(`${name}.mjs`, EXP).href + `?host-${n}`);
    const g = { window: win, document: doc, location: win.location, performance: win.performance, requestAnimationFrame: win.requestAnimationFrame.bind(win),
      cancelAnimationFrame: win.cancelAnimationFrame.bind(win), console: win.console, Clock: win.Clock, AudioIn: win.AudioIn, LeniaBeat: win.LeniaBeat,
      navigator: { clipboard: { writeText: async () => {} } }, prompt: () => null, setTimeout: () => 0, importer };
    assert.equal(scripts.module.length, 1, `${kind}: one module script`);
    let code = scripts.module[0];
    if (kind === 'old') assert.equal(scripts.classic.length, 0, 'old: no inline classic script');
    else {
      assert.equal(scripts.classic.length, 1, 'host: one inline classic script');
      new Function('window', scripts.classic[0])(win);
      // scene.html's own call, with this run's copy of the module (the default importer would share one across runs)
      assert.equal(code.split('bootHost({ window, document })').length, 2, "scene.html's module script calls bootHost({ window, document })");
      code = code.replace('bootHost({ window, document })', 'bootHost({ window, document, importer })');
    }
    const run = await loadModuleScript(code, f => new URL(f, EXP).href + (f === '06-lenia-effects.mjs' ? `?old-${n}` : ''));
    run(g);
    for (let i = 0; i < 200 && !win.pending; i++) await new Promise(r => setImmediate(r));   // the host imports its scene
    assert.ok(win.pending, `${kind}: the frame loop started (${JSON.stringify(win.__qa && win.__qa.errors)})`);
    if (play) doc.els.get('play').click();   // ?capture=1: panic.js presses Play once
    for (let i = 0; i < frames; i++) {
      if (i === 1) for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r));   // the line input's promises land
      await steps({ win, doc, i, time, shared, clock: clocks[0], kind });
      time.step(FPS_MS); if (shared) shared.feed(i, kind); rec.mark(); doc.frame = i + 1; win.runFrames();
    }
    assert.equal(clocks.length, 1, `${kind}: one clock`);
    const perFrame = k => Array.from({ length: frames }, (_, i) => steps1[k][i + 1] || 0);
    return { rec, win, doc, qa: snapshotQa(win, clocks[0]), clock: clocks[0], canvas: [doc.canvas.width, doc.canvas.height], steps: { energy: perFrame('energy'), onset: perFrame('onset') } };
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
  // the drop hook: none on either (report-only); __qaNowBars apart (the host's loop writes it, nothing reads it)
  out.dropHook = { next: typeof win.__qaNextDrop, shift: win.__qaShift, forceDrop: typeof qa.forceDrop };
  out.nowBars = typeof win.__qaNowBars;
  out.fakeBeatGain = [qa.fakeBeatGain(0.5), qa.fakeBeatGain(9), qa.fakeBeatGain('x'), qa.fakeBeatGain(null)];
  out.setLights = typeof qa.setLights === 'function' ? [qa.setLights(true), qa.lights && qa.lights.on, qa.setLights(false)] : null;
  return out;
}

// ---------------------------------------------------------------- the comparison
// the host's own __qa rows, which the page has not (the standing rule of 8 Dec: no check of 06 reads them)
const HOST_ONLY = ['errors', 'setMacro', 'pressTrigger', 'releaseTrigger', 'triggers', 'clock', 'beats', 'bars', 'bpm', 'view', 'metrics', 'macros', 'triggerLog', 'triggerEnv'];
function firstDiff(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return { i, old: a[i], host: b[i] };
  return null;
}
let callsCompared = 0, runsCompared = 0;
const framesCompared = [];
function sameRuns(label, a, b) {
  assert.equal(b.rec.frames.length, a.rec.frames.length, `${label}: the number of frames`);
  // init and frame 1 as one stream (the trail textures: the page's first resize, the host's init), then each frame
  const streams = r => [[...r.rec.frames[0], ...r.rec.frames[1]], ...r.rec.frames.slice(2)];
  const sa = streams(a), sb = streams(b);
  sa.forEach((calls, f) => {
    const d = firstDiff(calls, sb[f]);
    const what = f === 0 ? 'init and frame 1' : `frame ${f + 1}`;
    assert.equal(d, null, d && `${label}, ${what}: call ${d.i} differs\n  old:  ${JSON.stringify(d.old)}\n  host: ${JSON.stringify(d.host)}`);
    callsCompared += calls.length;
  });
  assert.ok(a.rec.frames.slice(1).every(c => c.some(x => x[0] === 'drawArrays')), `${label}: every frame drew`);
  // audio-in's energy and kick-onset steps: the same in every frame on both sides, at most once a frame
  for (const k of ['energy', 'onset']) {
    assert.deepEqual(b.steps[k], a.steps[k], `${label}: audio-in's ${k} steps per frame (old ${a.steps[k].join('')}, host ${b.steps[k].join('')})`);
    assert.ok(a.steps[k].every(n => n <= 1), `${label}: the ${k} step at most once a frame`);
  }
  assert.deepEqual(b.canvas, a.canvas, `${label}: the drawing buffer's size`);
  // __qa: every field of the page's, the same value; the host's extra rows exactly HOST_ONLY
  const pageKeys = Object.keys(a.qa), extra = Object.keys(b.qa).filter(k => !pageKeys.includes(k));
  for (const k of pageKeys) if (k !== 'nowBars') assert.deepEqual(b.qa[k], a.qa[k], `${label}: __qa.${k}`);
  assert.deepEqual(extra.sort(), [...HOST_ONLY, 'noDrop'].sort(), `${label}: the host's own __qa rows`);
  assert.equal(b.qa.noDrop, true, `${label}: __qa.noDrop on the host (no musical drop)`);
  assert.equal(a.qa.nowBars, 'undefined'); assert.equal(b.qa.nowBars, 'number');
  assert.equal(b.doc.title, a.doc.title, `${label}: the title`);
  // the HUD: the same text at every frame where both wrote it
  const oldAt = new Map(a.doc.hudLog), common = b.doc.hudLog.filter(([f]) => oldAt.has(f));
  assert.ok(common.length >= Math.floor(a.rec.frames.length / 100), `${label}: the HUD compared at ${common.length} frames`);
  for (const [f, t] of common) assert.equal(t, oldAt.get(f), `${label}: the HUD at frame ${f}`);
  runsCompared++;
}
async function prove(label, query, opts) {
  const a = await runPage('old', query, opts), b = await runPage('host', query, opts);
  sameRuns(label, a, b);
  framesCompared.push(`${label}: ${opts.frames}`);
  return { a, b };
}
const calls = (run, name) => run.rec.frames.flat().filter(c => c[0] === name);

// ---------------------------------------------------------------- the metronome
test('host proof 06: two bars at 60 fps (240 frames), Auto through its branches', async () => {
  const { a, b } = await prove('bar', BASE, { frames: 240 });
  assert.notDeepEqual(a.rec.frames[121], a.rec.frames[120], 'the frames move (the recording is not degenerate)');
  assert.ok(calls(a, 'readPixels').length >= 15, "Auto's read-back ran: " + calls(a, 'readPixels').length);
  assert.ok(a.rec.frames[1].some(c => c[0] === 'texImage2D' && c[4] === W), "the page's trail textures: its first frame");
  assert.ok(b.rec.frames[0].some(c => c[0] === 'texImage2D' && c[4] === W), "the host's: its init");
  assert.match(b.doc.els.get('hud').textContent, /^metronome · four · 120 bpm 4\/4 · ▶ · beat weight /, 'the HUD line is written');
  assert.ok(a.qa['clock.state'].hits > 0 && a.qa.beatLog.length > 0, 'the metronome plays and the hits are logged');
  assert.ok(a.steps.energy.slice(2).every(n => n === 1) && a.steps.onset.slice(2).every(n => n === 1), 'the energy steps once a frame once the clock plays');
  assert.deepEqual(b.qa.dropHook, { next: 'undefined', shift: undefined, forceDrop: 'undefined' }, 'no drop hook (report-only)');
  assert.equal(a.qa.noDrop, undefined, 'the old page: no noDrop row');
});

test('host proof 06: the capture stage (1920x1080): the 1024x1024 cap on both (HOST.maxSize)', async () => {
  const { b } = await prove('capture size', BASE, { frames: 30, size: [1920, 1080] });
  assert.deepEqual(b.canvas, [1024, 1024]);
});

test('host proof 06: the metronome stopped (no Play), two seconds', async () => {
  const { a } = await prove('stopped', '', { frames: 120, play: false });
  assert.equal(a.qa['clock.state'].playing, false);
});

// no-beat mode: 06 reads no ?qaConfidence; QA sets it with __qa.forceConfidence(0) (audio-in), on both sides
const noBeat = ({ win, i }) => { if (i === 0) win.__qa.forceConfidence(0); };
test('host proof 06: no-beat mode (__qa.forceConfidence(0)), two seconds', async () => {
  const { a } = await prove('no-beat', BASE, { frames: 120, steps: noBeat });
  assert.ok(a.win.__qa.nobeat.w < 0.5, 'the beat weight fell: ' + a.win.__qa.nobeat.w);
});

// the beat knob on the metronome: both clocks get the same knob row, 0.5 from the start, then the end from frame 10
for (const v of [0, 1]) {
  test(`host proof 06: beat knob 1 at ${v}, clock.beatGain(1)`, async () => {
    const steps = ({ win, i, clock: c }) => {
      if (i === 0) { c.row = Array(8).fill(null); c.row[0] = 0.5; c.beatGain = k => win.Clock.beatGain(c.row[k - 1]); }
      if (i === 10) c.row[0] = v;
    };
    const { a } = await prove(`beatKnob=${v}`, BASE + '&lights=1', { frames: 60, steps });
    assert.equal(a.win.__qa.beat.g, v ? 2 : 0, 'the knob reaches its end (g at most 2 here)');
  });
}

// the triggers, by the page's buttons and the host's (t1 lights, t2 reset, t3 clear) and the L key on both
test('host proof 06: the lights, reset and clear, by button and by the L key', async () => {
  const BTN = { old: ['lights', 'reset', 'clear'], host: ['t1', 't2', 't3'] };
  const steps = ({ win, doc, i, kind }) => {
    const click = k => doc.els.get(BTN[kind][k]).click();
    if (i === 20) click(0); if (i === 40) click(1); if (i === 60) click(2); if (i === 80) click(1);
    if (i === 100) win.key('keydown', 'l'); if (i === 120) win.key('keydown', 'L');
  };
  const { a } = await prove('triggers', BASE, { frames: 160, steps });
  assert.equal(a.win.__qa.lights.on, true, 'the lights on (the button, then L twice)');
  assert.ok(a.win.__qa.lights.fired > 0, 'the lights fired');
});

// ---------------------------------------------------------------- the page's options (its header and loadFromUrl)
const OPTIONS = [
  ['lights=0', '&lights=0'], ['lights=1', '&lights=1'], ['size=512', '&size=512'],
  ['look=chrome', '&look=chrome'], ['look=dream', '&look=dream'], ['look=pulse', '&look=pulse'],
  ['preset=break', '&preset=break'], ['preset=waltz', '&preset=waltz'],
  ['effects by hand', '&fxBloom=0.3&fxBloomBeat=0&fxEmboss=0.8&fxSheen=0.7&fxPal=5&fxPalDrift=0&fxZoom=1.03&fxDecay=0.995&fxBulge=1'],
  ['groove by hand', '&bpm=150&bpb=7&swing=0.3&human=10&kick=x.x.x.x.x.x.x.x.&snare=..x...x...x...x.&hat=xxxxxxxxxxxxxxxx&padBars=4&muted=1'],
  ['rule by hand', '&T=4&mu=0.3&sigma=0.005&fill=0&thin=95&refill=1'],
  ['maps by URL', '&mKickMu=1&mKickBlob=0&mSnareFlash=0&mHatShimmer=0&mPadHue=0&mPadSigma=1'],
  ['auto=0, hud=short', '&auto=0&hud=short'],
  ['Auto tuning', '&aStep=0.001&aFloor=0.2&aKick=0.3&aFall=0.01&aCut=0.3'],
  ['beatGain=0', '&beatGain=0&lights=1'], ['beatGain=2', '&beatGain=2&lights=1'], ['beatKnob=3', '&beatKnob=3'],
];
for (const [label, extra] of OPTIONS) {
  test(`host proof 06: ?${extra.slice(1)} (${label}), one second`, async () => {
    await prove(label, BASE + extra, { frames: 60 });
  });
}

// ---------------------------------------------------------------- the set entry's own query (stage 2)
// The show opens Lenia with set.json's entry and defaults (?clock=shared&audio=line&in=BlackHole&capture=1&beatKnob=1
// &lights=1), read here from set.json itself (with or without the switch to scene.html). Stand-ins, the same on both
// runs: the conductor (clock.js's own Clock.publish over a recording BroadcastChannel, a locked 120-bpm clock from the
// first frame, the controller's knob row) and the line input (navigator.mediaDevices with the Mac's microphone first
// and a "BlackHole 2ch" device).
const SetLib = require('../../../experiments/set.js');
const SET = JSON.parse(fs.readFileSync(new URL('set.json', EXP), 'utf8'));
const ENTRY = SET.scenes.find(e => e.name === 'Lenia Effects');
const entryQuery = () => {
  const u = new URL(SetLib.buildUrl(SET, ENTRY), 'http://x/');
  assert.ok(ENTRY.page === '06-lenia-effects.html' || (ENTRY.page === 'scene.html' && u.searchParams.get('s') === '06-lenia-effects'), 'the entry opens Lenia: ' + ENTRY.page);
  u.searchParams.delete('s');
  return '?' + u.searchParams.toString();
};
// hold: [from, to) frames whose conductor messages the hosted side does not get (the red-check's switch)
const showEnv = (time, search, hold = null) => {
  const chans = [], Clock = require(CLOCK);
  class FakeChannel { constructor(name) { this.name = name; this.onmessage = null; chans.push(this); } postMessage() {} close() {} }
  const BPM = 120, t0 = time.T;
  const beats = () => (time.T - t0) / 1000 * BPM / 60;
  const conductor = { ctx: {}, playing: true, jumps: [], settings: { bpb: 4 }, now: () => beats(),
    read() { const b = beats(); return { beats: b, bpm: BPM, phase: b % 1, bar: Math.floor(b / 4), beatInBar: Math.floor(b % 4), confidence: 1 }; },
    get trackerState() { return { state: 'locked' }; } };
  let mute = false;
  const pub = Clock.publish(conductor, { post: m => { if (mute) return; for (const c of chans) if (c.name === 'cellular-viz-clock' && c.onmessage) c.onmessage({ data: m }); }, epochNow: () => time.T, timers: false });
  const devs = [{ kind: 'audioinput', deviceId: 'default', label: 'MacBook Pro Microphone', groupId: 'm' }, { kind: 'audioinput', deviceId: 'bh2', label: 'BlackHole 2ch', groupId: 'g' }];
  const navigator = { mediaDevices: { enumerateDevices: async () => devs, getUserMedia: async c => ({ constraints: c, getTracks: () => [] }) } };
  const AC = globalThis.AudioContext;
  AC.prototype.createMediaStreamSource = function (stream) { return { stream, connect() {}, disconnect() {} }; };
  return { pub, chans, knobs: Array(8).fill(null), globals: { BroadcastChannel: FakeChannel, navigator },
    feed(i, kind) { mute = !!(hold && kind === 'host' && i >= hold[0] && i < hold[1]); pub.setKnobs(this.knobs); pub.tick(); } };
};
const HOLD = null;   // the red-check: [5, 15]
const proveEntry = (label, extra, frames, steps, size) => prove(label, entryQuery() + extra, { frames, env: (t, s) => showEnv(t, s, HOLD), steps, size });

test('host proof 06, the set entry: its query is the one these tests run', () => {
  assert.equal(SET.defaults.beatKnob, '1');
  assert.equal(entryQuery(), '?clock=shared&audio=line&in=BlackHole&capture=1&beatKnob=1&lights=1');
});

test('host proof 06, the set entry: two bars on the shared clock and the line input, the lights on', async () => {
  const { a, b } = await proveEntry('entry bar', '', 240);
  assert.equal(a.qa['clock.state'].source, 'shared', 'the shared clock');
  assert.equal(a.clock.sharedState.state, 'locked', 'locked to the conductor');
  assert.equal(b.clock.sharedState.state, 'locked', 'the host locked too');
  assert.equal(a.win.__qa.audioIn.source, 'line', 'the line input');
  assert.equal(a.win.__qa.audioIn.device.deviceId, 'bh2', "the entry's ?in=BlackHole, opened by its id");
  assert.equal(a.win.__qa.lights.on, true, 'the lights on (the entry)');
  assert.ok(a.steps.energy.slice(2).every(n => n === 1) && a.steps.onset.slice(2).every(n => n === 1), 'the line input: the energy steps once a frame');
  assert.ok(a.win.__qa.lights.fired > 0, 'the lights fired: ' + a.win.__qa.lights.fired);
});

test('host proof 06, the set entry at the capture stage (1920x1080): one second', async () => {
  const { b } = await proveEntry('entry capture size', '', 60, undefined, [1920, 1080]);
  assert.deepEqual(b.canvas, [1024, 1024]);
});

test('host proof 06, the set entry: no-beat mode (__qa.forceConfidence(0)), two seconds', async () => {
  const { a } = await proveEntry('entry no-beat', '', 120, noBeat);
  assert.ok(a.win.__qa.nobeat.w < 0.5, 'the beat weight fell: ' + a.win.__qa.nobeat.w);
});

// the entry names no knob of its own: the beat (beatKnob=1 from the defaults) at both ends, from the conductor's row
for (const v of [0, 1]) {
  test(`host proof 06, the set entry: knob 1 (beat) at ${v}, from the conductor`, async () => {
    const { a } = await proveEntry(`entry beatKnob=${v}`, '', 60, ({ i, shared }) => {
      if (i === 0) shared.knobs[0] = 0.5;
      if (i === 10) shared.knobs[0] = v;
    });
    assert.equal(a.win.__qa.beat.g, v ? 2 : 0, 'the knob reaches its end (g at most 2 here)');
  });
}

test('host proof 06: totals', () => {
  assert.ok(callsCompared > 0);
  console.log(`# compared ${callsCompared} GL calls in ${runsCompared} pairs of runs; frames: ${framesCompared.join('; ')}`);
});
