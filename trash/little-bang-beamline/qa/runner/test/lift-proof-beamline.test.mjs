// The lift's proof for 18 · Little Bang (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, "Stage 2, made concrete", tier 3: lift
// the page's script into a module first). The page as it was before the lift (frozen, byte for byte, in
// fixtures/lift/18-little-bang.html: one inline script) and the page now (experiments/18-little-bang.html: the same
// HTML, a module script that drives experiments/18-little-bang.mjs) run in node, each against a recording stand-in
// WebGL2 context, a recording 2D context for the label overlay and stand-in window, document and canvases, with the
// real clock.js, audio-in.js and 18-travel.js on a stepped clock. The two runs are compared frame by frame: every GL
// call with its arguments (uniform values, buffer uploads and shader sources included) and every 2D overlay call, the
// __qa fields (and the values of __qa's maths: event, trackPos, fireballAt, ...), __modules, the drop hook, the HUD
// line. Identical, no tolerance. The harness is host-proof-lattice-gas.test.mjs's (#473).
// Same inputs on both: seed 7 (the set entry: the page's default, 1), the metronome at 120 bpm (Play pressed once, as
// panic.js does under ?capture=1), a stepped performance.now(), requestAnimationFrame and AudioContext.currentTime,
// Math.random from one seed (the strings scene breaks its strings at random), the canvas at 960x540, ?capture=1.
// Uploads larger than 4096 values are compared by their type, length and the SHA-256 of their bytes.
// Nothing is written to the repo: the new page's module script runs from a data: URL with absolute imports, and each
// run loads its own copy of 18-little-bang.mjs (?lift-N) and its own clock.js, audio-in.js and 18-travel.js.
// The fixture goes in the clean-up after the port; until then this proof stays as the lift's record.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const require = createRequire(import.meta.url);
const EXP = new URL('../../../experiments/', import.meta.url);
const FROZEN = new URL('fixtures/lift/18-little-bang.html', import.meta.url);
const CLOCK = require.resolve('../../../experiments/clock.js'), AUDIO = require.resolve('../../../experiments/audio-in.js');
const TRAVEL = require.resolve('../../../experiments/18-travel.js');
const W = 960, H = 540, FPS_MS = 1000 / 60, T0 = 1000, BASE = '?capture=1&seed=7';
const pageSrc = kind => fs.readFileSync(kind === 'old' ? FROZEN : new URL('18-little-bang.html', EXP), 'utf8');

// ---------------------------------------------------------------- the pages' scripts
function pageScripts(kind) {
  const src = pageSrc(kind);
  const classic = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const mod = [...src.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map(m => m[1]);
  if (kind === 'old') { assert.equal(classic.length, 1, 'the frozen page: one inline script'); assert.equal(mod.length, 0); }
  else { assert.equal(classic.length, 1, 'the lifted page: one inline classic script (the drop hook\'s stand-in)'); assert.equal(mod.length, 1, 'the lifted page: one module script'); }
  return { classic: classic[0], module: mod[0], title: /<title>([^<]*)<\/title>/.exec(src)[1] };
}
// the page's globals, handed to each run's scripts (the classic script as a function of them; the module script's body
// inside one), so each run has its own stand-ins. The scene module itself reads Travel and location from globalThis.
const GLOBALS = ['window', 'document', 'location', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'console', 'Clock', 'AudioIn', 'Travel',
  'matchMedia', 'navigator', 'setTimeout', 'prompt'];
async function loadModuleScript(code, rename) {
  const imports = [], body = [];
  for (const line of code.split('\n')) (/^import\s/.test(line) ? imports : body).push(line);
  const abs = imports.map(l => l.replace(/from '\.\/([^']+)'/, (_, f) => `from '${rename(f)}'`));
  for (const l of abs) assert.match(l, /from 'file:/, 'every import made absolute: ' + l);
  const src = `${abs.join('\n')}\nexport default function run({ ${GLOBALS.join(', ')} }) {\n${body.join('\n')}\n}`;
  return (await import('data:text/javascript,' + encodeURIComponent(src))).default;
}

// ---------------------------------------------------------------- the stepped clock, audio and Math.random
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
          for (let i = 0; i < a.length; i++) a[i] = i * hz < 120 ? -25 - 50 * ph : i * hz < 2000 ? -60 : -85;
        },
        getFloatTimeDomainData(a) { a.fill(0); } });
    }
  };
}
function seededRandom(seed) {   // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------------------------------------------------------------- the recording WebGL2 and 2D stand-ins
const UNIFORM = /uniform\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+([^;]+);/g;
function recordingGL() {
  const C = { TEXTURE0: 33984, COMPILE_STATUS: 'COMPILE_STATUS', LINK_STATUS: 'LINK_STATUS', ACTIVE_UNIFORMS: 'ACTIVE_UNIFORMS', FRAMEBUFFER_COMPLETE: 'FRAMEBUFFER_COMPLETE' };
  const counts = {}, frames = [[]];
  let cur = frames[0];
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
  };
  const gl = new Proxy({}, {
    get(_, k) {
      if (typeof k !== 'string') return undefined;
      if (k in C) return C[k];
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      return (...args) => {
        cur.push([k, ...args.map(ser)]);
        if (k.startsWith('create')) { const o = obj(k.slice(6)); if (k === 'createProgram') o.shaders = []; return o; }
        return k in answer ? answer[k](...args) : undefined;
      };
    },
  });
  // the label overlay's 2D context: every call and every property set, in the same log as the GL calls
  const props = {};
  const ctx2d = new Proxy({}, {
    get(_, k) { if (typeof k !== 'string') return undefined; if (k in props) return props[k]; return (...args) => { cur.push(['2d.' + k, ...args.map(ser)]); }; },
    set(_, k, v) { props[k] = v; cur.push(['2d=' + String(k), ser(v)]); return true; },
  });
  return { gl, ctx2d, frames, mark() { frames.push(cur = []); } };
}

// ---------------------------------------------------------------- window, document, canvases
function fakeEl(tag, id, all) {
  const listeners = {};
  const el = {
    tagName: tag.toUpperCase(), children: [], textContent: '', value: '', className: '', style: {}, dataset: {}, onclick: null,
    classList: { set: new Set(), toggle(c, on) { if (on) this.set.add(c); else this.set.delete(c); } },
    appendChild(c) { this.children.push(c); return c; }, remove() {}, select() {},
    requestFullscreen() { el.fullscreenRequests = (el.fullscreenRequests || 0) + 1; },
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
function fakeDoc(page, title, rec) {
  const els = new Map();
  for (const id of [...page.matchAll(/\bid="([^"]+)"/g)].map(m => m[1])) if (!els.has(id)) fakeEl(/^(play|mute|full|copy)$/.test(id) ? 'button' : /^(bars|bpm|n|gain|tau|loss)$/.test(id) ? 'input' : 'div', id, els);
  for (const k of ['c', 'ov']) els.delete(k);
  const canvas = fakeEl('canvas', 'c', els), ov = fakeEl('canvas', 'ov', els);
  canvas.clientWidth = W; canvas.clientHeight = H; canvas.width = 300; canvas.height = 150;
  canvas.getContext = () => rec.gl;
  ov.width = 300; ov.height = 150; ov.getContext = () => rec.ctx2d;
  const body = fakeEl('body', '', els);
  return { title, body, fullscreenElement: null, documentElement: { style: { setProperty() {} } }, getElementById: id => els.get(id) || null,
    createElement: tag => fakeEl(tag, '', els), execCommand: () => true, exitFullscreen() {}, els, canvas };
}
function fakeWin(search, time) {
  let id = 0;
  const rafs = new Map();
  return {
    performance: { now: time.now, timeOrigin: 0 }, location: { search }, devicePixelRatio: 1, console: { error() {}, warn() {}, log() {} },
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    // panic.js's #88 helper
    __qaSectionDrop: (b, S, d) => { const k = Math.floor(b / S); return b - k * S < d ? k * S + d : (k + 1) * S + d; },
    runFrames() { const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(time.T); },
    get pending() { return rafs.size; },
  };
}

// ---------------------------------------------------------------- one run of one page
let runN = 0;
const REAL = Object.fromEntries(['BroadcastChannel', 'navigator', 'location', 'Travel'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
const realPerf = Object.getOwnPropertyDescriptor(globalThis, 'performance'), realRandom = Math.random;
const setGlobal = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
// kind 'old': the frozen page; 'new': experiments/18-little-bang.html. steps(ctx, i) runs before frame i (clicks, knobs)
async function runPage(kind, query, { frames, steps = () => {}, env = null } = {}) {
  const n = ++runN, time = steppedTime(), rec = recordingGL();
  const { classic, module: modCode, title } = pageScripts(kind);
  const win = fakeWin(query, time), doc = fakeDoc(pageSrc(kind), title, rec);
  setGlobal('performance', win.performance);
  globalThis.AudioContext = fakeAudioContext(time);
  const shared = env && env(time, query);
  if (shared) for (const [k, v] of Object.entries(shared.globals)) setGlobal(k, v);
  else setGlobal('location', win.location);
  Math.random = seededRandom(20261209);
  const timers = [];
  try {
    for (const f of [CLOCK, AUDIO, TRAVEL]) delete require.cache[f];
    const ClockLib = require(CLOCK), clocks = [];
    win.Clock = { ...ClockLib, create: o => { const c = ClockLib.create(o); clocks.push(c); return c; } };
    win.AudioIn = require(AUDIO); win.Travel = require(TRAVEL);
    setGlobal('Travel', win.Travel);   // the scene module reads it from the page's global (a classic script)
    const g = { window: win, document: doc, location: win.location, performance: win.performance, requestAnimationFrame: win.requestAnimationFrame.bind(win),
      cancelAnimationFrame: win.cancelAnimationFrame.bind(win), console: win.console, Clock: win.Clock, AudioIn: win.AudioIn, Travel: win.Travel,
      matchMedia: () => ({ matches: false }), navigator: { clipboard: { writeText: async t => { win.copied = t; } } }, setTimeout: (f, ms) => { timers.push(ms); return timers.length; },
      prompt: () => null };
    // the new page: the drop hook's stand-in (a classic script before panic.js), then its module script
    new Function(...GLOBALS, classic)(...GLOBALS.map(k => g[k]));
    if (kind === 'new') (await loadModuleScript(modCode, f => new URL(f, EXP).href + (f === '18-little-bang.mjs' ? `?lift-${n}` : '')))(g);
    assert.ok(win.pending, `${kind}: the frame loop started (${JSON.stringify(win.__qa && win.__qa.errors)})`);
    doc.els.get('play').click();   // ?capture=1: panic.js presses Play once
    const bars = [];
    for (let i = 0; i < frames; i++) {
      // audio-in attaches the line input on the first frame's read; the same few turns on both runs after it
      if (i === 1) for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r));
      steps({ win, doc, i, time, shared });
      time.step(FPS_MS); if (shared) shared.feed(); rec.mark(); win.runFrames();
      bars.push(win.__qaNowBars);
    }
    for (let k = 0; k < 5; k++) await new Promise(r => setImmediate(r));   // a click's promise (Copy setup) lands
    const qa = snapshotQa(win);
    for (const c of clocks) if (c.playing) c.stop();   // its setInterval, so node can exit
    return { rec, win, doc, qa, bars, timers };
  } finally {
    Object.defineProperty(globalThis, 'performance', realPerf);
    delete globalThis.AudioContext;
    Math.random = realRandom;
    for (const k of ['Travel', 'location', ...(shared ? Object.keys(shared.globals) : [])]) { if (REAL[k]) Object.defineProperty(globalThis, k, REAL[k]); else delete globalThis[k]; }
  }
}

// __qa after the last frame: every field, values made comparable (functions by type), and __qa's maths at fixed inputs
function plain(x, seen = new Set(), depth = 0) {
  if (x === null || x === undefined || typeof x !== 'object') return typeof x === 'function' ? '[function]' : typeof x === 'number' && Number.isNaN(x) ? 'NaN' : x;
  if (seen.has(x) || depth > 8) return '[seen]';
  seen.add(x);
  if (ArrayBuffer.isView(x) || Array.isArray(x)) return Array.from(x, v => plain(v, seen, depth + 1));
  return Object.fromEntries(Object.keys(x).sort().map(k => [k, plain(x[k], seen, depth + 1)]));
}
function snapshotQa(win) {
  const qa = win.__qa, out = {};
  for (const k of Object.keys(qa)) out[k] = plain(qa[k]);
  out['api()'] = plain({
    event: [0, 1, 2, 5, 9, 17].map(b => qa.event(b)), trackPos: qa.trackPos(2, 17, 0.4), fireballAt: qa.fireballAt(1, 3),
    trackParams: qa.trackParams(5, 3, 0.7, 0.05), helix: qa.helix(1, 0.06, 0.5), jetSums: qa.jetSums(123, 700, 0.6),
    bunchPos: qa.bunchPos(1, -0.2), ringPoint: qa.ringPoint(5), camS: qa.camS(0.3), loss: qa.loss(), targetAt: qa.targetAt(3.5),
    rnd: qa.rnd(9, 4, 2), pcg: qa.pcg(12345),
  });
  out.__modules = plain(win.__modules);
  out.__qaNextDrop = [0, 5, 6, 15.5, 16, 31].map(b => win.__qaNextDrop(b));
  return out;
}

// ---------------------------------------------------------------- the comparison
function firstDiff(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return { i, old: a[i], lifted: b[i] };
  return null;
}
let callsCompared = 0;
const runsCompared = [];
function sameFrames(label, old, lifted) {
  assert.equal(lifted.rec.frames.length, old.rec.frames.length, `${label}: the number of frames`);
  old.rec.frames.forEach((calls, f) => {
    const d = firstDiff(calls, lifted.rec.frames[f]);
    const what = f === 0 ? 'init (before the first frame)' : `frame ${f} (bar ${old.bars[f - 1]})`;
    assert.equal(d, null, d && `${label}, ${what}: call ${d.i} differs\n  old:    ${JSON.stringify(d.old)}\n  lifted: ${JSON.stringify(d.lifted)}`);
    callsCompared += calls.length;
  });
  assert.deepEqual(lifted.bars, old.bars, `${label}: the bars each frame drew`);
  assert.ok(old.rec.frames.slice(1).every(c => c.some(x => x[0] === 'drawArrays')), `${label}: every frame drew`);
  const last = old.rec.frames.length - 1;
  assert.notDeepEqual(old.rec.frames[last], old.rec.frames[last - 1], `${label}: the frames move (the recording is not degenerate)`);
}
function sameQa(label, old, lifted) {
  assert.deepEqual(Object.keys(lifted.qa).sort(), Object.keys(old.qa).sort(), `${label}: the same __qa fields`);
  for (const k of Object.keys(old.qa)) assert.deepEqual(lifted.qa[k], old.qa[k], `${label}: __qa.${k}`);
  assert.equal(lifted.doc.title, old.doc.title, `${label}: the title`);
  assert.equal(lifted.doc.els.get('hud').textContent, old.doc.els.get('hud').textContent, `${label}: the HUD line`);
  assert.deepEqual(lifted.doc.els.get('hud').style, old.doc.els.get('hud').style, `${label}: the HUD's style`);
  assert.deepEqual(lifted.doc.els.get('ov').dataset, old.doc.els.get('ov').dataset, `${label}: the overlay's data`);
  assert.equal(lifted.win.copied, old.win.copied, `${label}: Copy setup's text`);
  assert.deepEqual(lifted.timers, old.timers, `${label}: the timers`);
  const ui = doc => [...doc.els.values()].filter(e => e.id).map(e => [e.id, e.textContent, e.value, [...e.classList.set].sort(), e.children.map(c => [c.textContent, [...c.classList.set]]), e.fullscreenRequests || 0]);
  assert.deepEqual(ui(lifted.doc), ui(old.doc), `${label}: the panel (buttons, sliders, their text)`);
}
async function prove(label, query, opts) {
  const old = await runPage('old', query, opts), lifted = await runPage('new', query, opts);
  sameFrames(label, old, lifted); sameQa(label, old, lifted);
  runsCompared.push(`${label}: ${opts.frames} frames`);
  return { old, lifted };
}

// ---------------------------------------------------------------- the page itself
// the module script runs after panic.js (a module is deferred), so the drop hook's stand-in is set before panic.js in a
// classic script, as on 26-lattice-gas.html and scene.html: panic.js attaches forceDrop at once, and the page's own
// __qaNextDrop replaces the stand-in
test('lift 18: the page keeps its HTML and its scripts; the inline script became the module script, plus the drop hook\'s stand-in', () => {
  const STUB = /<script>\n  \/\/ #88 drop hook[\s\S]*?<\/script>\n(?=<script src="panic\.js"><\/script>)/;
  assert.match(pageSrc('new'), STUB);
  const strip = s => s.replace(STUB, '').replace(/<script>[\s\S]*?<\/script>/g, '<script/>').replace(/<script type="module">[\s\S]*?<\/script>/g, '<script/>');
  assert.equal(strip(pageSrc('new')), strip(pageSrc('old')), 'everything outside the script is the same, byte for byte');
  assert.match(pageScripts('new').classic, /window\.__qaNextDrop = b => NaN;\n  window\.__qa = window\.__qa \|\| \{\};/);
  assert.match(pageScripts('new').module, /window\.__qaNextDrop = b => window\.__qaSectionDrop\(Math\.floor\(b\), params\.bars, Math\.max\(1, params\.bars - 2\)\);\nwindow\.__qa = Object\.assign\(window\.__qa \|\| \{\}, \{/);
  const srcs = s => [...s.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  assert.deepEqual(srcs(pageSrc('new')), ['clock.js', 'audio-in.js', '18-travel.js', 'panic.js']);
  assert.deepEqual(srcs(pageSrc('new')), srcs(pageSrc('old')));
  assert.match(pageScripts('new').module, /^import scene, \{ MODULES \} from '\.\/18-little-bang\.mjs';$/m);
});

test('lift 18: the module has the newer scenes\' shape', async () => {
  const M = await import(new URL('18-little-bang.mjs', EXP).href + '?shape');
  assert.equal(typeof M.createScene, 'function');
  for (const k of ['MACROS', 'TRIGGERS', 'DETAIL']) assert.ok(Array.isArray(M[k]), k);
  const s = M.createScene();
  for (const k of ['init', 'resize', 'frame', 'press', 'release', 'dispose']) assert.equal(typeof s[k], 'function', k);
  assert.equal(typeof s.qa, 'object');
  for (const k of ['init', 'resize', 'frame']) assert.equal(typeof M.default[k], 'function', 'default: ' + k);
  assert.equal(s.press(1), false); assert.equal(s.release(1), false);
});

// ---------------------------------------------------------------- each scene once, across a bar and into a drop
// ?bars=4: the drop is bars 2 and 3 of each section, so 300 frames (2.5 bars) reach it
for (const scene of ['collide', 'beamline', 'quench', 'strings']) {
  test(`lift 18: scene=${scene}, 300 frames (a bar, then the drop)`, async () => {
    const { old } = await prove(scene, `${BASE}&scene=${scene}&bars=4`, { frames: 300 });
    assert.equal(old.qa.scene, scene);
    assert.ok(old.bars[old.bars.length - 1] > 2, 'into the drop');
    if (scene === 'strings') assert.ok(old.qa.strings.totalBreaks > 0, 'the strings broke: ' + old.qa.strings.totalBreaks);
    if (scene === 'quench') assert.ok(old.qa.wakes.length > 0, 'the Mach cones');
    if (scene === 'beamline') assert.equal(old.qa.ray.on, false, 'no travel without ?speedKnob');
  });
}
test('lift 18: scene=auto (the default), ?bars=4: collide, beamline and into quench, 1000 frames', async () => {
  const { old } = await prove('auto', `${BASE}&bars=4`, { frames: 1000 });
  assert.equal(old.qa.scene, 'quench'); assert.ok(old.bars[999] > 8, 'past bar 8: ' + old.bars[999]);
  assert.ok(old.qa.events.some(e => e.type === 'crossing'), 'beamline came by (its crossings in the sync log)');
});

// ---------------------------------------------------------------- the page's other options
test('lift 18: beamline travel mode (?travel=1&speed=0.8)', async () => {
  const { old } = await prove('travel', `${BASE}&scene=beamline&travel=1&speed=0.8`, { frames: 240 });
  assert.equal(old.qa.ray.on, true); assert.equal(old.qa.camera.travel, true);
});
test('lift 18: ?qa=wires on beamline (the wires only)', async () => {
  const { old } = await prove('qa=wires', `${BASE}&scene=beamline&qa=wires`, { frames: 120 });
  assert.equal(old.doc.els.get('hud').style.display, 'none');
});
test('lift 18: the URL options: n, gain, tau, loss, lead, res=native, muted, bpm, bars', async () => {
  await prove('options', `${BASE}&scene=collide&n=12000&gain=2.5&tau=0&loss=0.2&lead=40&res=native&muted=1&bpm=100&bars=5`, { frames: 240 });
});
test('lift 18: ?beatGain=0 and ?beatGain=3 (stills), and __qa.fakeBeatGain / __qa.fakeKnob mid-run', async () => {
  for (const g of [0, 3]) {
    const { old } = await prove(`beatGain=${g}`, `${BASE}&scene=beamline&travel=1&beatGain=${g}`, { frames: 120 });
    assert.equal(old.qa.beat.g, Math.min(2, g));
  }
  const steps = ({ win, i }) => {
    if (i === 30) win.__qa.fakeBeatGain(2); if (i === 60) win.__qa.fakeKnob(2, 0); if (i === 90) win.__qa.fakeKnob(2, 1);
    if (i === 120) { win.__qa.fakeBeatGain(null); win.__qa.fakeKnob(2, null); }
  };
  await prove('fakes', `${BASE}&scene=beamline&speedKnob=2`, { frames: 150, steps });
});
// the page has no no-beat mode of its own (it draws from the drum levels; ?qaConfidence is not read): the run checks
// the URL is harmless, and audio-in's forced confidence (__qa.forceConfidence, from AudioIn.qa) mid-run
test('lift 18: no-beat (&qaConfidence=0, and __qa.forceConfidence(0) from frame 10)', async () => {
  const { old } = await prove('no-beat', `${BASE}&scene=beamline&qaConfidence=0`, { frames: 60, steps: ({ win, i }) => { if (i === 10) win.__qa.forceConfidence(0); } });
  assert.equal(old.qa.beatWeight.forced, 0);
});

// ---------------------------------------------------------------- each button and slider once
test('lift 18: the buttons (scenes, mute, fullscreen, copy, play/stop) and the sliders', async () => {
  const steps = ({ doc, i }) => {
    const scenes = doc.els.get('scenes').children;
    const at = { 20: () => scenes[1].click(), 40: () => scenes[2].click(), 60: () => scenes[3].click(), 80: () => scenes[4].click(), 100: () => scenes[0].click(),
      110: () => doc.els.get('mute').click(), 115: () => doc.els.get('full').click(), 120: () => doc.els.get('copy').click(),
      130: () => doc.els.get('play').click(), 140: () => doc.els.get('play').click() };
    if (at[i]) at[i]();
    const slide = { 150: ['bars', '6'], 160: ['bpm', '100'], 170: ['n', '20000'], 180: ['gain', '2'], 190: ['tau', '0.2'], 200: ['loss', '0.1'] }[i];
    if (slide) { const el = doc.els.get(slide[0]); el.value = slide[1]; el.fire('input'); }
  };
  const { old } = await prove('buttons', `${BASE}&bars=4`, { frames: 240, steps });
  assert.deepEqual(old.doc.els.get('scenes').children.map(c => c.textContent), ['auto', 'collide', 'beamline', 'quench', 'strings']);
  assert.match(old.win.copied, /^18 · Little Bang · auto · 120 bpm · 30000 tracks\n/, 'copied before the sliders moved');
  assert.equal(old.doc.els.get('wrap').fullscreenRequests, 1);
});

// ---------------------------------------------------------------- the set entry's own query
// The show opens Little Bang Beamline with set.json's entry: ?clock=shared&audio=line&in=BlackHole&capture=1&beatKnob=1
// &scene=beamline&speedKnob=2, read here from set.json itself (before or after the switch to scene.html), so the proof
// follows the entry. Stand-ins, the same on both runs: the conductor (clock.js's own Clock.publish over a recording
// BroadcastChannel, a locked 120-bpm clock, the controller's knob row) and the line input (navigator.mediaDevices with
// the Mac's microphone first and a "BlackHole 2ch" device). The show has no ?seed=: both runs draw the page's seed 1.
const SetLib = require('../../../experiments/set.js');
const SET = JSON.parse(fs.readFileSync(new URL('set.json', EXP), 'utf8'));
const ENTRY = SET.scenes.find(e => e.name === 'Little Bang Beamline');
const entryQuery = () => {
  const u = new URL(SetLib.buildUrl(SET, ENTRY), 'http://x/');
  assert.ok(ENTRY.page === '18-little-bang.html' || (ENTRY.page === 'scene.html' && u.searchParams.get('s') === '18-little-bang'), 'the entry opens Little Bang: ' + ENTRY.page);
  u.searchParams.delete('s');
  return '?' + u.searchParams.toString();
};
const KNOB_OF = Object.fromEntries(Object.entries(ENTRY.query).filter(([k]) => /Knob$/.test(k)).map(([k, v]) => [k.slice(0, -4), +v]));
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
  return { pub, chans, knobs: Array(8).fill(null), globals: { BroadcastChannel: FakeChannel, navigator, location: { search } },
    feed() { pub.setKnobs(this.knobs); pub.tick(); } };
};
const proveEntry = (label, extra, frames, steps) => prove(label, entryQuery() + extra, { frames, env: showEnv, steps });

test('lift 18, the set entry: its query and its knobs are the ones these tests turn', () => {
  assert.equal(ENTRY.query.scene, 'beamline');
  assert.deepEqual(KNOB_OF, { speed: 2 }); assert.equal(SET.defaults.beatKnob, '1');
  assert.match(entryQuery(), /clock=shared/); assert.match(entryQuery(), /speedKnob=2/);
});
test('lift 18, the set entry: two bars on the shared clock and the line input', async () => {
  const { old } = await proveEntry('entry bar', '', 240);
  assert.equal(old.win.__qa.sharedClock.state, 'locked', 'locked to the conductor');
  assert.equal(old.win.__qa.audioIn.source, 'line', 'the line input');
  assert.equal(old.win.__qa.audioIn.device.deviceId, 'bh2', 'the entry\'s ?in=BlackHole, opened by its id');
  assert.equal(old.qa.scene, 'beamline'); assert.equal(old.qa.ray.on, true, 'travel mode (speedKnob)');
  assert.equal(old.qa.camera.travel, true);
});
test('lift 18, the set entry: no-beat (&qaConfidence=0, __qa.forceConfidence(0) from frame 10), one second', async () => {
  const { old } = await proveEntry('entry no-beat', '&qaConfidence=0', 60, ({ win, i }) => { if (i === 10) win.__qa.forceConfidence(0); });
  assert.equal(old.qa.beatWeight.forced, 0);
});
// each knob the entry names, plus the beat (beatKnob=1 from the defaults), at both ends: the conductor's row holds 0.5
// from the start, then the end from frame 10, through the pick-up
for (const [knob, n] of [['beat', 1], ...Object.entries(KNOB_OF)]) for (const v of [0, 1]) {
  test(`lift 18, the set entry: knob ${n} (${knob}) at ${v}, from the conductor`, async () => {
    const { old } = await proveEntry(`entry ${knob}Knob=${v}`, '', 40, ({ i, shared }) => {
      if (i === 0) shared.knobs[n - 1] = 0.5;
      if (i === 10) shared.knobs[n - 1] = v;
    });
    if (knob === 'beat') assert.equal(old.qa.beat.g, v ? 2 : old.win.Travel.beatGainOf({ beatGain: () => old.win.Clock.beatGain(0) }, 1, null));
    else assert.equal(old.qa.camera.knob, v);
  });
}

test('lift 18: totals', () => {
  assert.ok(callsCompared > 0);
  console.log(`# compared ${callsCompared} GL and overlay calls; ${runsCompared.join('; ')}`);
});
