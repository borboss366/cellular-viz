// The scene host's proof for 18 · Little Bang Beamline (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, "Stage 2, made
// concrete", tier 3, step 2: the port). 18-little-bang.html's own scripts (the page as lifted in #477; the lift's proof,
// lift-proof-beamline.test.mjs, ties it to the page before the lift) and scene.html?s=18-little-bang's run in node, each
// against a recording stand-in WebGL2 context, a recording 2D context for the label overlay and stand-in window,
// document and canvases, with the real clock.js, audio-in.js and 18-travel.js on a stepped clock. The two runs are
// compared frame by frame: every GL call with its arguments (uniform values, buffer uploads and shader sources
// included) and every 2D overlay call, the __qa fields the page has (and the values of __qa's maths), __modules, the
// drop hook, the title and the HUD line. Identical, no tolerance, with the differences listed below (__qa only).
// Same inputs on both: seed 7 (the set entry: the page's default, 1), the metronome at 120 bpm (Play pressed once, as
// panic.js does under ?capture=1), a stepped performance.now(), requestAnimationFrame and AudioContext.currentTime,
// Math.random from one seed (the strings scene breaks its strings at random), the canvas at 960x540, ?capture=1.
// The harness is the lift proof's (host-proof-lattice-gas.test.mjs's, #473). Nothing is written to the repo: each
// page's module script runs from a data: URL with absolute imports, and each run loads its own copy of
// 18-little-bang.mjs (?old-N, ?host-N) and its own clock.js, audio-in.js and 18-travel.js.
// __qa differences (the standing rule, 8 Dec: the GL calls identical, no check or test reads them):
//   the host's own rows, which the page has not: HOST_ROWS below (setMacro, pressTrigger, releaseTrigger, triggers,
//   clock, beats, bpm, view, metrics, macros, triggerLog, triggerEnv);
//   __qa.events: the clock's hits carry .step on the host (its clock has hitStep on; the page's passes hitStep: false);
//   the rest of each entry, and the page's sync log before them, are compared as they are.
// HOST.ownEnergy (#482): the module calls audio.read() itself, so the loop does not step audio-in's energy as well;
// the probe counts audio-in's energy steps each frame on both runs (equal). Under ?lead=N neither opens audio-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const require = createRequire(import.meta.url);
const EXP = new URL('../../../experiments/', import.meta.url);
const CLOCK = require.resolve('../../../experiments/clock.js'), AUDIO = require.resolve('../../../experiments/audio-in.js');
const TRAVEL = require.resolve('../../../experiments/18-travel.js');
const W = 960, H = 540, FPS_MS = 1000 / 60, T0 = 1000, BASE = '?capture=1&seed=7';
const PAGE = { old: '18-little-bang.html', host: 'scene.html' };
const pageSrc = kind => fs.readFileSync(new URL(PAGE[kind], EXP), 'utf8');
const HOST_ROWS = ['beats', 'bpm', 'clock', 'macros', 'metrics', 'pressTrigger', 'releaseTrigger', 'setMacro', 'triggerEnv', 'triggerLog', 'triggers', 'view'];

// ---------------------------------------------------------------- the pages' scripts
// the inline classic script (before panic.js: the drop hook's stand-in; scene.html's also writes the scene's module
// script, which needs document.write: the stand-in document has none, so the host's importer loads it) and the module
function pageScripts(kind) {
  const src = pageSrc(kind);
  const classic = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const mod = [...src.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.equal(classic.length, 1, `${PAGE[kind]}: one inline classic script`); assert.equal(mod.length, 1, `${PAGE[kind]}: one module script`);
  return { classic: classic[0], module: mod[0], title: /<title>([^<]*)<\/title>/.exec(src)[1] };
}
// the page's globals, handed to each run's scripts (the classic script as a function of them; the module script's body
// inside one), so each run has its own stand-ins. The scene module itself reads Travel and location from globalThis.
const GLOBALS = ['window', 'document', 'location', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'console', 'Clock', 'AudioIn', 'Travel',
  'matchMedia', 'navigator', 'setTimeout', 'prompt', 'importer'];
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
function fakeEl(tag, id, all, rec) {
  const listeners = {};
  const el = {
    tagName: tag.toUpperCase(), children: [], textContent: '', value: '', className: '', style: {}, dataset: {}, onclick: null,
    classList: { set: new Set(), toggle(c, on) { if (on) this.set.add(c); else this.set.delete(c); } },
    appendChild(c) { this.children.push(c); return c; }, insertBefore(c, ref) { const i = this.children.indexOf(ref); this.children.splice(i < 0 ? this.children.length : i, 0, c); return c; },
    remove() {}, select() {},
    requestFullscreen() { el.fullscreenRequests = (el.fullscreenRequests || 0) + 1; return Promise.resolve(); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    click() { const ev = { target: el, preventDefault() {} }; if (el.onclick) el.onclick(ev); for (const f of [...(listeners.click || [])]) f(ev); },
    fire(type) { const ev = { target: el, preventDefault() {} }; for (const f of [...(listeners[type] || [])]) f(ev); },
  };
  // a canvas the page makes (the host's label overlay) gets the overlay's recording 2D context
  if (el.tagName === 'CANVAS') { el.width = 300; el.height = 150; el.getContext = () => rec.ctx2d; }
  let _id = '';
  Object.defineProperty(el, 'id', { get: () => _id, set: v => { _id = v; if (v) all.set(v, el); }, enumerable: true });
  el.id = id;
  return el;
}
function fakeDoc(page, title, rec) {
  const els = new Map();
  for (const id of [...page.matchAll(/\bid="([^"]+)"/g)].map(m => m[1])) if (!els.has(id)) fakeEl(/^(play|mute|full|copy)$/.test(id) ? 'button' : /^(bars|bpm|n|gain|tau|loss)$/.test(id) ? 'input' : 'div', id, els, rec);
  for (const k of ['c', 'ov']) if (els.has(k)) { els.delete(k); fakeEl('canvas', k, els, rec); }
  const canvas = els.get('c'), wrap = els.get('wrap');
  for (const k of ['c', 'ov', 'hud']) if (els.has(k)) wrap.children.push(els.get(k));
  canvas.clientWidth = W; canvas.clientHeight = H; canvas.getContext = () => rec.gl;
  const body = fakeEl('body', '', els, rec);
  return { title, body, fullscreenElement: null, documentElement: { style: { setProperty() {} } }, getElementById: id => els.get(id) || null,
    createElement: tag => fakeEl(tag, '', els, rec), execCommand: () => true, exitFullscreen() { return Promise.resolve(); }, els, canvas };
}
function fakeWin(search, time) {
  let id = 0;
  const rafs = new Map(), listeners = {};
  return {
    performance: { now: time.now, timeOrigin: 0 }, location: { search, href: 'http://x/' + search }, devicePixelRatio: 1, console: { error() {}, warn() {}, log() {} },
    history: { state: null, replaceState() {} },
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
const REAL = Object.fromEntries(['BroadcastChannel', 'navigator', 'location', 'Travel'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
const realPerf = Object.getOwnPropertyDescriptor(globalThis, 'performance'), realRandom = Math.random;
const setGlobal = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
// kind 'old': experiments/18-little-bang.html; 'host': scene.html?s=18-little-bang. hostQuery: the hosted run's own
// query in place of the old one's (the red-checks). steps(ctx, i) runs before frame i (clicks, knobs)
async function runPage(kind, query, { frames, steps = () => {}, env = null, hostQuery = null, hold = null } = {}) {
  const n = ++runN, time = steppedTime(), rec = recordingGL();
  const search = kind === 'old' ? query : `?s=18-little-bang&${(hostQuery || query).slice(1)}`;
  const { classic, module: modCode, title } = pageScripts(kind);
  const win = fakeWin(search, time), doc = fakeDoc(pageSrc(kind), title, rec);
  setGlobal('performance', win.performance);
  globalThis.AudioContext = fakeAudioContext(time);
  const shared = env && env(time, search, kind === 'host' ? hold : null);
  if (shared) for (const [k, v] of Object.entries(shared.globals)) setGlobal(k, v);
  else setGlobal('location', win.location);
  Math.random = seededRandom(20261209);
  const timers = [];
  try {
    for (const f of [CLOCK, AUDIO, TRAVEL]) delete require.cache[f];
    const ClockLib = require(CLOCK), clocks = [];
    win.Clock = { ...ClockLib, create: o => { const c = ClockLib.create(o); clocks.push(c); return c; } };
    // the probe (#482): audio-in's energy steps (envelopes and the kick-onset detector) counted per frame, on both runs
    const AudioLib = require(AUDIO), energy = { n: 0 }, energySteps = [];
    win.AudioIn = { ...AudioLib, create: (...a) => { const ai = AudioLib.create(...a), stepEnergy = ai.stepEnergy; ai.stepEnergy = function (...b) { energy.n++; return stepEnergy.apply(this, b); }; return ai; } };
    win.Travel = require(TRAVEL);
    setGlobal('Travel', win.Travel);   // the scene module reads it from the global (18-travel.js sets it in a browser)
    let code = modCode;
    if (kind === 'host') {
      // scene.html's own call, with this run's copy of the module (the default importer would share one across runs)
      assert.equal(code.split('bootHost({ window, document })').length, 2, "scene.html's module script calls bootHost({ window, document })");
      code = code.replace('bootHost({ window, document })', 'bootHost({ window, document, importer })');
    }
    const importer = name => import(new URL(`${name}.mjs`, EXP).href + `?host-${n}`);
    const g = { window: win, document: doc, location: win.location, performance: win.performance, requestAnimationFrame: win.requestAnimationFrame.bind(win),
      cancelAnimationFrame: win.cancelAnimationFrame.bind(win), console: win.console, Clock: win.Clock, AudioIn: win.AudioIn, Travel: win.Travel,
      matchMedia: () => ({ matches: false }), navigator: { clipboard: { writeText: async t => { win.copied = t; } } }, setTimeout: (f, ms) => { timers.push(ms); return timers.length; },
      prompt: () => null, importer };
    new Function(...GLOBALS, classic)(...GLOBALS.map(k => g[k]));
    (await loadModuleScript(code, f => new URL(f, EXP).href + (f === '18-little-bang.mjs' ? `?old-${n}` : '')))(g);
    for (let i = 0; i < 200 && !win.pending; i++) await new Promise(r => setImmediate(r));   // the host imports its scene
    assert.ok(win.pending, `${kind}: the frame loop started (${JSON.stringify(win.__qa && win.__qa.errors)})`);
    doc.els.get('play').click();   // ?capture=1: panic.js presses Play once
    const bars = [];
    for (let i = 0; i < frames; i++) {
      // audio-in attaches the line input on the first frame's read; the same few turns on both runs after it
      if (i === 1) for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r));
      steps({ win, doc, i, time, shared });
      time.step(FPS_MS); if (shared) shared.feed(i); rec.mark(); energy.n = 0; win.runFrames(); energySteps.push(energy.n);
      bars.push(win.__qaNowBars);
    }
    const qa = snapshotQa(win);
    for (const c of clocks) if (c.playing) c.stop();   // its setInterval, so node can exit
    return { rec, win, doc, qa, bars, timers, energySteps };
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
  for (const k of Object.keys(qa)) out[k] = k === 'clock' ? typeof qa[k] : plain(qa[k]);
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
  for (let i = 0; i < n; i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return { i, old: a[i], host: b[i] };
  return null;
}
let callsCompared = 0, energyStepsCompared = 0;
const runsCompared = [];
function sameFrames(label, old, host) {
  assert.equal(host.rec.frames.length, old.rec.frames.length, `${label}: the number of frames`);
  old.rec.frames.forEach((calls, f) => {
    const d = firstDiff(calls, host.rec.frames[f]);
    const what = f === 0 ? 'init (before the first frame)' : `frame ${f} (bar ${old.bars[f - 1]})`;
    assert.equal(d, null, d && `${label}, ${what}: call ${d.i} differs\n  old:  ${JSON.stringify(d.old)}\n  host: ${JSON.stringify(d.host)}`);
    callsCompared += calls.length;
  });
  assert.deepEqual(host.bars, old.bars, `${label}: the bars each frame drew`);
  assert.ok(old.rec.frames.slice(1).every(c => c.some(x => x[0] === 'drawArrays')), `${label}: every frame drew`);
  const last = old.rec.frames.length - 1;
  assert.notDeepEqual(old.rec.frames[last], old.rec.frames[last - 1], `${label}: the frames move (the recording is not degenerate)`);
}
// the clock's hits in __qa.events without .step (the host's clock has hitStep on, the page's off); everything else as is
const noHitStep = evs => evs.map(e => (e && e.type === 'hit' ? Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'step')) : e));
function sameQa(label, old, host, opts = {}) {
  const oldKeys = Object.keys(old.qa).sort(), hostKeys = Object.keys(host.qa).sort();
  assert.deepEqual(oldKeys.filter(k => !hostKeys.includes(k)), [], `${label}: every __qa field of the page is on the host`);
  assert.deepEqual(hostKeys.filter(k => !oldKeys.includes(k)), HOST_ROWS, `${label}: the host's own rows, and no others`);
  for (const k of oldKeys) {
    if (k === 'events') {
      assert.ok(host.qa.events.some(e => e.type === 'hit' && 'step' in e) || !host.qa.events.some(e => e.type === 'hit'), `${label}: the host's hits carry .step`);
      assert.deepEqual(noHitStep(host.qa.events), old.qa.events, `${label}: __qa.events (the sync log, then the clock's hits without .step)`);
    } else assert.deepEqual(host.qa[k], old.qa[k], `${label}: __qa.${k}`);
  }
  assert.equal(host.doc.title, old.doc.title, `${label}: the title`);
  assert.equal(host.doc.els.get('hud').textContent, old.doc.els.get('hud').textContent, `${label}: the HUD line`);
  assert.deepEqual(host.doc.els.get('hud').style, old.doc.els.get('hud').style, `${label}: the HUD's style`);
  const ov = doc => { const o = doc.els.get('ov'); return { w: o.width, h: o.height, dataset: o.dataset, at: doc.els.get('wrap').children.map(c => c.id) }; };
  assert.deepEqual(ov(host.doc), ov(old.doc), `${label}: the label overlay (its size, data and place in #wrap)`);
}
async function prove(label, query, opts) {
  const old = await runPage('old', query, opts), host = await runPage('host', query, opts);
  sameFrames(label, old, host); sameQa(label, old, host, opts);
  // the host loop must not step audio-in's energy a second time (HOST.ownEnergy, #482): the same steps each frame
  const d = old.energySteps.findIndex((n, i) => n !== host.energySteps[i]);
  assert.equal(d, -1, d >= 0 && `${label}, frame ${d + 1}: audio-in's energy stepped ${host.energySteps[d]} times on the host, ${old.energySteps[d]} on the page`);
  assert.equal(host.energySteps.length, old.energySteps.length);
  energyStepsCompared += old.energySteps.reduce((a, n) => a + n, 0);
  runsCompared.push(`${label}: ${opts.frames} frames`);
  return { old, host };
}

// ---------------------------------------------------------------- the adapter
test('host proof 18: the module exports HOST, checkAdapter takes it; scene.html loads the module', async () => {
  const M = await import(new URL('18-little-bang.mjs', EXP).href + '?shape');
  const { checkAdapter, adapterFor } = await import(new URL('host/adapters.js', EXP).href);
  assert.equal(checkAdapter(M.HOST), null);
  assert.equal(adapterFor('18-little-bang'), null, 'not in the host\'s table: the module brings its own adapter');
  assert.match(fs.readFileSync(new URL('18-little-bang.mjs', EXP), 'utf8'), /^import '\.\/18-travel\.js';$/m, 'the classic helper, imported for its side effect');
  assert.equal(M.HOST.title, pageScripts('old').title);
});

// ---------------------------------------------------------------- each scene once, across a bar and into a drop
for (const scene of ['collide', 'beamline', 'quench', 'strings']) {
  test(`host proof 18: scene=${scene}, 300 frames (a bar, then the drop)`, async () => {
    const { old } = await prove(scene, `${BASE}&scene=${scene}&bars=4`, { frames: 300 });
    assert.equal(old.qa.scene, scene);
    if (scene === 'strings') assert.ok(old.qa.strings.totalBreaks > 0, 'the strings broke: ' + old.qa.strings.totalBreaks);
    if (scene === 'quench') assert.ok(old.qa.wakes.length > 0, 'the Mach cones');
  });
}
test('host proof 18: scene=auto (the default), ?bars=4: collide, beamline and into quench, 1000 frames', async () => {
  const { old } = await prove('auto', `${BASE}&bars=4`, { frames: 1000 });
  assert.equal(old.qa.scene, 'quench');
  assert.ok(old.qa.events.some(e => e.type === 'crossing'), 'beamline came by (its crossings in the sync log)');
  assert.ok(old.qa.events.some(e => e.type === 'jet'), 'and the jets');
});

// ---------------------------------------------------------------- the page's other options
test('host proof 18: beamline travel mode (?travel=1&speed=0.8)', async () => {
  const { old } = await prove('travel', `${BASE}&scene=beamline&travel=1&speed=0.8`, { frames: 240 });
  assert.equal(old.qa.ray.on, true); assert.equal(old.qa.camera.travel, true);
});
test('host proof 18: ?qa=wires on beamline (the wires only)', async () => {
  const { old } = await prove('qa=wires', `${BASE}&scene=beamline&qa=wires`, { frames: 120 });
  assert.equal(old.doc.els.get('hud').style.display, 'none');
});
test('host proof 18: the URL options: n, gain, tau, loss, lead, res=native, muted, bpm, bars, a fractional seed', async () => {
  await prove('options', `?capture=1&seed=7.5&scene=collide&n=12000&gain=2.5&tau=0&loss=0.2&lead=40&res=native&muted=1&bpm=100&bars=5`, { frames: 240 });
});
test('host proof 18: ?beatGain=0 and ?beatGain=3 (stills), and __qa.fakeBeatGain / __qa.fakeKnob mid-run', async () => {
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
// the host applies ?qaConfidence=0 at load; the page has no such option, so both get __qa.forceConfidence(0) before the
// first frame (the head's ruling): the same forced confidence from the start
const forceNoBeat = ({ win, i }) => { if (i === 0) win.__qa.forceConfidence(0); };
test('host proof 18: no-beat (&qaConfidence=0, and __qa.forceConfidence(0) before the first frame on both)', async () => {
  const { old } = await prove('no-beat', `${BASE}&scene=beamline&qaConfidence=0`, { frames: 60, steps: forceNoBeat });
  assert.equal(old.qa.beatWeight.forced, 0);
});
// the buttons both pages have: Play / Stop (the free-running bars restart on each), Mute, Fullscreen, and the BPM slider
test('host proof 18: Play / Stop, Mute, Fullscreen and the BPM slider', async () => {
  const steps = ({ doc, i }) => {
    const at = { 40: () => doc.els.get('mute').click(), 50: () => doc.els.get('full').click(), 60: () => doc.els.get('play').click(), 100: () => doc.els.get('play').click(),
      140: () => doc.els.get('play').click(), 160: () => doc.els.get('play').click() };
    if (at[i]) at[i]();
    if (i === 180) { const el = doc.els.get('bpm'); el.value = '100'; el.fire('input'); }
  };
  const { old, host } = await prove('buttons', `${BASE}&scene=beamline&bars=4`, { frames: 240, steps });
  assert.equal(host.doc.els.get('wrap').fullscreenRequests, 1);
  assert.equal(old.doc.els.get('wrap').fullscreenRequests, 1);
});

// ---------------------------------------------------------------- the set entry's own query (stage 2)
// The show opens Little Bang Beamline with set.json's entry: ?clock=shared&audio=line&in=BlackHole&capture=1&beatKnob=1
// &scene=beamline&speedKnob=2, read here from set.json itself (before or after the switch to scene.html), so the proof
// follows the entry. Stand-ins, the same on both runs: the conductor (clock.js's own Clock.publish over a recording
// BroadcastChannel, a locked 120-bpm clock, the controller's knob row) and the line input (navigator.mediaDevices with
// the Mac's microphone first and a "BlackHole 2ch" device). The show has no ?seed=: both runs draw the page's seed 1.
// hold { from, frames } (the red-check, hosted run only): the conductor's messages from frame `from` reach the page
// `frames` frames late.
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
const showEnv = (time, search, hold) => {
  const chans = [], Clock = require(CLOCK), late = [];
  let frame = 0;
  class FakeChannel { constructor(name) { this.name = name; this.onmessage = null; chans.push(this); } postMessage() {} close() {} }
  const BPM = 120, t0 = time.T;
  const beats = () => (time.T - t0) / 1000 * BPM / 60;
  const conductor = { ctx: {}, playing: true, jumps: [], settings: { bpb: 4 }, now: () => beats(),
    read() { const b = beats(); return { beats: b, bpm: BPM, phase: b % 1, bar: Math.floor(b / 4), beatInBar: Math.floor(b % 4), confidence: 1 }; },
    get trackerState() { return { state: 'locked' }; } };
  const deliver = m => { for (const c of chans) if (c.name === 'cellular-viz-clock' && c.onmessage) c.onmessage({ data: m }); };
  const post = m => { if (hold && frame >= hold.from) late.push([frame + hold.frames, m]); else deliver(m); };
  const pub = Clock.publish(conductor, { post, epochNow: () => time.T, timers: false });
  const devs = [{ kind: 'audioinput', deviceId: 'default', label: 'MacBook Pro Microphone', groupId: 'm' }, { kind: 'audioinput', deviceId: 'bh2', label: 'BlackHole 2ch', groupId: 'g' }];
  const navigator = { mediaDevices: { enumerateDevices: async () => devs, getUserMedia: async c => ({ constraints: c, getTracks: () => [] }) } };
  const AC = globalThis.AudioContext;
  AC.prototype.createMediaStreamSource = function (stream) { return { stream, connect() {}, disconnect() {} }; };
  return { pub, chans, knobs: Array(8).fill(null), globals: { BroadcastChannel: FakeChannel, navigator, location: { search } },
    feed(i) { frame = i; pub.setKnobs(this.knobs); pub.tick(); while (late.length && late[0][0] <= i) deliver(late.shift()[1]); } };
};
const proveEntry = (label, extra, frames, steps, more = {}) => prove(label, entryQuery() + extra, { frames, env: showEnv, steps, ...more });
const turn = (n, v) => ({ i, shared }) => { if (i === 0) shared.knobs[n - 1] = 0.5; if (i === 10) shared.knobs[n - 1] = v; };

test('host proof 18, the set entry: its query and its knobs are the ones these tests turn', () => {
  assert.equal(ENTRY.query.scene, 'beamline');
  assert.deepEqual(KNOB_OF, { speed: 2 }); assert.equal(SET.defaults.beatKnob, '1');
  assert.match(entryQuery(), /clock=shared/); assert.match(entryQuery(), /speedKnob=2/);
});
test('host proof 18, the set entry: two bars on the shared clock and the line input', async () => {
  const { old, host } = await proveEntry('entry bar', '', 240);
  for (const r of [old, host]) {
    assert.equal(r.win.__qa.sharedClock.state, 'locked', 'locked to the conductor');
    assert.equal(r.win.__qa.audioIn.source, 'line', 'the line input');
    assert.equal(r.win.__qa.audioIn.device.deviceId, 'bh2', 'the entry\'s ?in=BlackHole, opened by its id');
  }
  assert.equal(old.qa.scene, 'beamline'); assert.equal(old.qa.ray.on, true, 'travel mode (speedKnob)');
  assert.equal(old.qa.camera.travel, true);
  // the shared clock books no steps here, so the sync log stays empty (auto above has it); the clock's hits are there
  assert.ok(old.qa.events.some(e => e.type === 'hit'), 'the clock\'s hits in __qa.events');
  assert.ok(host.qa.events.filter(e => e.type === 'hit').every(e => Number.isInteger(e.step)), 'the host\'s hits carry .step');
});
test('host proof 18, the set entry: no-beat (&qaConfidence=0, __qa.forceConfidence(0) before the first frame on both), one second', async () => {
  const { old } = await proveEntry('entry no-beat', '&qaConfidence=0', 60, forceNoBeat);
  assert.equal(old.qa.beatWeight.forced, 0);
});
// each knob the entry names, plus the beat (beatKnob=1 from the defaults), at both ends: the conductor's row holds 0.5
// from the start, then the end from frame 10, through the pick-up
for (const [knob, n] of [['beat', 1], ...Object.entries(KNOB_OF)]) for (const v of [0, 1]) {
  test(`host proof 18, the set entry: knob ${n} (${knob}) at ${v}, from the conductor`, async () => {
    const { old } = await proveEntry(`entry ${knob}Knob=${v}`, '', 40, turn(n, v));
    if (knob === 'beat') assert.equal(old.qa.beat.g, v ? 2 : old.win.Travel.beatGainOf({ beatGain: () => old.win.Clock.beatGain(0) }, 1, null));
    else assert.equal(old.qa.camera.knob, v);
  });
}

// ---------------------------------------------------------------- red-checks: the proof sees a wrong port
// the speed knob on the wrong slot on the hosted side (?speedKnob=3; the conductor turns knob 2), and the conductor's
// messages held back ten frames on the hosted side from just before the knob turns: each must fail the proof, on a GL
// call in the frames after the turn (wrong slot: frame 11, call 10; held back: frame 10, call 11, when written)
test('host proof 18, red-check: the speed knob on the wrong slot on the hosted side fails the proof', async () => {
  await assert.rejects(proveEntry('red: wrong slot', '', 40, turn(2, 1), { hostQuery: entryQuery().replace('speedKnob=2', 'speedKnob=3') }),
    /, frame 1\d \(bar [\d.]+\): call \d+ differs/);
});
test('host proof 18, red-check: the conductor\'s messages held back ten frames on the hosted side fail the proof', async () => {
  await assert.rejects(proveEntry('red: held back', '', 40, turn(2, 1), { hold: { from: 8, frames: 10 } }), /, frame 1\d \(bar [\d.]+\): call \d+ differs/);
});

test('host proof 18: totals', () => {
  assert.ok(callsCompared > 0); assert.ok(energyStepsCompared > 0, "audio-in's energy was stepped (the probe saw it)");
  console.log(`# compared ${callsCompared} GL and overlay calls, ${energyStepsCompared} energy steps; ${runsCompared.join('; ')}`);
});
