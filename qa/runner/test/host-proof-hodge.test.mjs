// The scene host's proof for 16b Hodge Kaleidoscope (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, "Stage 2, made concrete",
// tier 3, step 2: the port). 16-hodge-kaleidoscope.html's own scripts and scene.html?s=16-hodge-kaleidoscope's run in
// node, each against a recording stand-in WebGL2 context, a recording stand-in 2D context for the numbers overlay and
// stand-in window, document and canvases, with the real clock.js, audio-in.js and 16-dive.js on a stepped clock; then
// the two runs are compared frame by frame: every GL call and every 2D call (and 2D property write) with its arguments,
// in order; the HUD line each frame; the bars; the __qa fields (at frames 1, half way and last; the differences the
// standing rule of 8 Dec accepts are named below), the title. Identical, no tolerance. The patterns are
// lift-proof-hodge.test.mjs (#478) and host-proof-neon-lines.test.mjs.
// Same inputs on both: the metronome at 120 bpm (Play pressed once, as panic.js does under ?capture=1), a stepped
// performance.now(), requestAnimationFrame and AudioContext.currentTime, the canvas at 960x540 (the overlay the same).
// No seed: nothing in the scene is random (the adapter has no seed rule; the host's seed is unused).
// Nothing is written to the repo: each page's module script runs from a data: URL with absolute imports, and each run
// loads its own copy of the scene module (16-hodge-kaleidoscope.mjs?old-N, ?host-N: the default export is one instance
// per load) and its own clock.js, audio-in.js and 16-dive.js (require's cache cleared).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const require = createRequire(import.meta.url);
const EXP = new URL('../../../experiments/', import.meta.url);
const CLOCK = require.resolve('../../../experiments/clock.js'), AUDIO = require.resolve('../../../experiments/audio-in.js'), DIVE = require.resolve('../../../experiments/16-dive.js');
const W = 960, H = 540, FPS_MS = 1000 / 60, T0 = 1000, BASE = '?capture=1', NAME = '16-hodge-kaleidoscope';
const PAGE = { old: fs.readFileSync(new URL(NAME + '.html', EXP), 'utf8'), host: fs.readFileSync(new URL('scene.html', EXP), 'utf8') };
// panic.js's #88 drop hook block, run on both sides where panic.js loads (it attaches __qa.forceDrop when the page has
// a __qaNextDrop, at once and again on the next frame)
const PANIC = fs.readFileSync(new URL('panic.js', EXP), 'utf8');
const DROP_BLOCK = PANIC.slice(PANIC.indexOf('// QA drop hook (#88)'), PANIC.indexOf('requestAnimationFrame(attach);'));
assert.ok(DROP_BLOCK.length > 200 && DROP_BLOCK.includes('qa.forceDrop = () =>'), "panic.js's drop hook block");
const runDropBlock = win => new Function('window', 'requestAnimationFrame', DROP_BLOCK + 'requestAnimationFrame(attach);\n})();')(win, win.requestAnimationFrame.bind(win));

// ---------------------------------------------------------------- the pages' scripts
// the page: its helpers and one module script; scene.html: one inline classic script (the stand-in drop hook and the
// module preload, which needs document.write: not here, so the host imports through the importer) and one module script
function pageScripts(kind) {
  const src = PAGE[kind];
  const classic = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const mod = [...src.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const srcs = [...src.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  if (kind === 'old') { assert.deepEqual(srcs, ['clock.js', 'audio-in.js', '16-dive.js', 'panic.js']); assert.equal(classic.length, 0); }
  else { assert.deepEqual(srcs, ['panic.js', 'clock.js', 'audio-in.js']); assert.equal(classic.length, 1); }
  assert.equal(mod.length, 1);
  return { classic: classic[0] || '', module: mod[0], title: /<title>([^<]*)<\/title>/.exec(src)[1] };
}
const GLOBALS = ['window', 'document', 'location', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'console', 'Clock', 'AudioIn', 'Dive', 'navigator', 'prompt', 'importer'];
// a page's module script as a data: module: its imports made absolute (rename maps a file to the URL this run loads),
// its body inside a function of the page's globals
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
// enough of an AudioContext for clock.js's metronome and audio-in's analyser; the analyser hears a kick-band pulse on
// each 120-bpm beat and some highs, so the bands, the energy and no-beat mode have something to follow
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
    createMediaStreamSource(stream) { return { stream, connect() {}, disconnect() {} }; }
    createAnalyser() {
      const ctx = this;
      return node({ fftSize: 2048, get frequencyBinCount() { return this.fftSize / 2; }, smoothingTimeConstant: 0.8,
        getFloatFrequencyData(a) {
          const ph = (ctx.currentTime * 2) % 1, ph4 = (ctx.currentTime * 4) % 1, hz = ctx.sampleRate / 2 / a.length;
          for (let i = 0; i < a.length; i++) a[i] = i * hz < 120 ? -25 - 50 * ph : i * hz < 2000 ? -55 - 10 * ph4 : i * hz < 8000 ? -60 - 20 * ph4 : -85;
        },
        getFloatTimeDomainData(a) { a.fill(0); } });
    }
  };
}

// ---------------------------------------------------------------- the recording WebGL2 and 2D stand-ins
// Every call is logged as [name, ...args]: GL objects by kind and creation number, uniform locations by program and
// name, typed arrays with their type and every value, numbers as they are (-0 and NaN kept apart). The shaders'
// uniforms are read from their sources, so getActiveUniform / getUniformLocation answer as a driver would. The 2D
// context logs its calls as '2d.<name>' and its property writes as '2d=<name>', in the same list, so the order of
// the overlay against the GL passes is compared too.
const UNIFORM = /uniform\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+([^;]+);/g;
function recorder() {
  const C = { TEXTURE0: 33984, TEXTURE1: 33985, COMPILE_STATUS: 'COMPILE_STATUS', LINK_STATUS: 'LINK_STATUS', ACTIVE_UNIFORMS: 'ACTIVE_UNIFORMS' };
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
  const uniformsOf = p => p.shaders.flatMap(s => [...(s.src || '').matchAll(UNIFORM)].flatMap(m => m[1].split(',').map(n => n.trim()).map(n => (/\[/.test(n) ? n.replace(/\[.*\]$/, '[0]') : n))));
  const answer = {
    getExtension: () => ({}), getShaderParameter: () => true, getShaderInfoLog: () => '', getProgramInfoLog: () => '',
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
  const props = {};
  const ctx2d = new Proxy({}, {
    get(_, k) { if (typeof k !== 'string') return undefined; if (k in props) return props[k]; return (...args) => { cur.push(['2d.' + k, ...args.map(ser)]); }; },
    set(_, k, v) { props[k] = v; cur.push(['2d=' + String(k), ser(v)]); return true; },
  });
  return { gl, ctx2d, frames, mark() { frames.push(cur = []); } };
}

// ---------------------------------------------------------------- window, document, canvases
function fakeEl(tag, id, all) {
  const listeners = {}, kids = [];
  const el = {
    tagName: tag.toUpperCase(), children: kids, textContent: '', value: '', className: '', style: {}, onclick: null, type: '', dataset: {},
    classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, contains(c) { return this.set.has(c); }, toggle(c, on) { if (on === undefined) on = !this.set.has(c); if (on) this.set.add(c); else this.set.delete(c); return on; } },
    appendChild(c) { kids.push(c); return c; },
    insertBefore(c, ref) { const i = kids.indexOf(ref); kids.splice(i < 0 ? kids.length : i, 0, c); return c; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    click() { const ev = { target: el, preventDefault() {} }; if (el.onclick) el.onclick(ev); for (const f of [...(listeners.click || [])]) f(ev); },
    fire(type) { const ev = { target: el, preventDefault() {} }; for (const f of [...(listeners[type] || [])]) f(ev); },
    // the band rows' innerHTML: one element per id, found by getElementById and by querySelector(tag)
    set innerHTML(html) { for (const m of html.matchAll(/<(\w+)[^>]*\bid="([^"]+)"/g)) kids.push(fakeEl(m[1], m[2], all)); },
    querySelector(sel) { return kids.find(k => k.tagName === sel.toUpperCase()) || null; },
    requestFullscreen: () => Promise.resolve(),
  };
  let _id = '';
  Object.defineProperty(el, 'id', { get: () => _id, set: v => { _id = v; if (v) all.set(v, el); }, enumerable: true });
  el.id = id;
  return el;
}
function fakeDoc(page, title, rec) {
  const els = new Map();
  for (const m of page.matchAll(/<(\w+)[^>]*\bid="([^"]+)"/g)) if (!els.has(m[2])) fakeEl(m[1], m[2], els);
  // a canvas: the page's #c and #ov, the host's #c and the overlay its adapter makes (clientWidth: the stage's 960x540)
  const asCanvas = cv => {
    cv.clientWidth = W; cv.clientHeight = H; cv.width = 300; cv.height = 150;
    cv.getContext = kind => (kind === 'webgl2' ? rec.gl : kind === '2d' ? rec.ctx2d : null);
    return cv;
  };
  for (const id of ['c', 'ov']) if (els.has(id)) asCanvas(els.get(id));
  return { title, documentElement: { style: { setProperty() {} } }, fullscreenElement: null, exitFullscreen: () => Promise.resolve(),
    getElementById: id => els.get(id) || null, createElement: tag => (tag === 'canvas' ? asCanvas(fakeEl(tag, '', els)) : fakeEl(tag, '', els)), els };
}
function fakeWin(search, time) {
  let id = 0;
  const rafs = new Map(), listeners = {};
  return {
    performance: { now: time.now, timeOrigin: 0 }, location: { search, origin: 'http://x', pathname: '/experiments/16-hodge-kaleidoscope.html' }, devicePixelRatio: 1,
    console: { error() {}, warn() {}, log() {} },
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    // a key as the browser sends it, to the window's listeners
    key(type, key, mods = {}) { const ev = { type, key, repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods, target: {}, preventDefault() {} }; for (const f of [...(listeners[type] || [])]) f(ev); },
    fire(type) { for (const f of [...(listeners[type] || [])]) f({ type }); },
    runFrames() { const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(time.T); },
    get pending() { return rafs.size; },
  };
}

// ---------------------------------------------------------------- one run of one page
let runN = 0;
const REAL = Object.fromEntries(['BroadcastChannel', 'navigator', 'location', 'performance', 'Dive', 'AudioContext'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
const setGlobal = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
const restoreGlobal = k => { if (REAL[k]) Object.defineProperty(globalThis, k, REAL[k]); else delete globalThis[k]; };
// kind 'old': 16-hodge-kaleidoscope.html; 'host': scene.html?s=16-hodge-kaleidoscope. steps(ctx) runs before frame i
// (presses, keys, knobs, QA calls); snaps: the frames after which __qa is snapshotted (and the last frame always);
// hostQuery: a change to the host's query only (the red-checks)
async function runPage(kind, query, { frames, steps = () => {}, env = null, snaps = [], hostQuery = q => q, hostEnv = null } = {}) {
  const n = ++runN, time = steppedTime(), rec = recorder();
  const { classic, module: modCode, title } = pageScripts(kind);
  const search = kind === 'old' ? query : hostQuery(`?s=${NAME}&${query.slice(1)}`);
  const win = fakeWin(search, time), doc = fakeDoc(PAGE[kind], title, rec);
  // clock.js, audio-in.js and the scene module read the global performance, AudioContext, location and (the module)
  // Dive: this run's, for this run only
  setGlobal('performance', win.performance); setGlobal('AudioContext', fakeAudioContext(time)); setGlobal('location', win.location);
  const shared = env && env(time, kind === 'host' ? hostEnv : null);
  const navigator = shared ? shared.navigator : { mediaDevices: undefined };
  setGlobal('navigator', navigator);
  if (shared) setGlobal('BroadcastChannel', shared.BroadcastChannel);
  const clocks = [];
  try {
    for (const f of [CLOCK, AUDIO, DIVE]) delete require.cache[f];
    const ClockReal = require(CLOCK);
    const Clock = { ...ClockReal, create: o => { const c = ClockReal.create(o); clocks.push(c); return c; } };
    const AudioReal = require(AUDIO), Dive = require(DIVE);
    // the energy probe: audio-in's stepEnergy (the envelopes and the kick-onset detector) counted each frame
    let energySteps = 0;
    const AudioIn = { ...AudioReal, create: (...a) => {
      const au = AudioReal.create(...a), step = au.stepEnergy;
      au.stepEnergy = function (...b) { energySteps++; return step.apply(this, b); };
      return au;
    } };
    setGlobal('Dive', Dive);
    Object.assign(win, { Clock, AudioIn, Dive });
    const importer = name => import(new URL(`${name}.mjs`, EXP).href + `?host-${n}`);
    const g = { window: win, document: doc, location: win.location, performance: win.performance, requestAnimationFrame: win.requestAnimationFrame.bind(win),
      cancelAnimationFrame: win.cancelAnimationFrame.bind(win), console: win.console, Clock, AudioIn, Dive, navigator, prompt: () => null, importer };
    let code = modCode;
    if (kind === 'host') {
      new Function('window', classic)(win);
      runDropBlock(win);   // panic.js, right after the inline script: the stand-in __qaNextDrop gets forceDrop at once
      // scene.html's own call, with this run's copy of the module (the default importer would share one across runs)
      assert.equal(code.split('bootHost({ window, document })').length, 2, "scene.html's module script calls bootHost({ window, document })");
      code = code.replace('bootHost({ window, document })', 'bootHost({ window, document, importer })');
    }
    if (kind === 'old') runDropBlock(win);   // panic.js, the page's last <script src>, before its module script
    const queued = win.pending;   // panic.js's next-frame attach: already queued, not the frame loop
    (await loadModuleScript(code, f => new URL(f, EXP).href + (f === NAME + '.mjs' ? `?old-${n}` : '')))(g);
    for (let i = 0; i < 200 && win.pending <= queued; i++) await new Promise(r => setImmediate(r));   // the host imports its scene
    assert.ok(win.pending > queued, `${kind}: the frame loop started (${JSON.stringify(win.__qa && win.__qa.errors)})`);
    if (query.includes('capture=1')) doc.els.get('play').click();   // ?capture=1: panic.js presses Play once
    const bars = [], qas = [], huds = [], steps_ = [];
    for (let i = 0; i < frames; i++) {
      // audio-in opens the line input on the first frame's read; the same few turns on both runs after it, so the
      // device pick and getUserMedia (promises) land (the frames themselves never yield)
      if (i === 1) for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r));
      steps({ win, doc, i, time, shared, qa: win.__qa, kind });
      time.step(FPS_MS); if (shared) shared.feed(i); rec.mark(); energySteps = 0; win.runFrames();
      steps_.push(energySteps);
      bars.push(win.__qa.bars);
      huds.push(doc.els.get('hud').textContent);
      if (snaps.includes(i + 1)) qas.push([i + 1, snapshotQa(win)]);
    }
    qas.push([frames, snapshotQa(win)]);
    return { rec, win, doc, qas, qa: qas[qas.length - 1][1], bars, huds, energySteps: steps_ };
  } finally {
    for (const c of clocks) { try { c.stop(); } catch (e) {} if (c.timer) clearInterval(c.timer); }
    for (const k of ['performance', 'AudioContext', 'location', 'navigator', 'BroadcastChannel', 'Dive']) restoreGlobal(k);
  }
}

// __qa: every field, values made comparable (functions by type, the clock by type); the drop hook; __modules
function plain(x, seen = new Set(), depth = 0) {
  if (x === null || x === undefined || typeof x !== 'object') return typeof x === 'function' ? '[function]' : typeof x === 'number' && Number.isNaN(x) ? 'NaN' : Object.is(x, -0) ? '-0' : x;
  if (seen.has(x) || depth > 7) return '[seen]';
  seen.add(x);
  if (ArrayBuffer.isView(x) || Array.isArray(x)) return Array.from(x, v => plain(v, seen, depth + 1));
  return Object.fromEntries(Object.keys(x).sort().map(k => [k, plain(x[k], seen, depth + 1)]));
}
const QA_SKIP_VALUE = new Set(['clock']);
function snapshotQa(win) {
  const qa = win.__qa, out = {};
  for (const k of Object.keys(qa)) out[k] = QA_SKIP_VALUE.has(k) ? typeof qa[k] : plain(qa[k]);
  out.__modules = plain(win.__modules);
  // the drop hook: no __qaNextDrop and no __qa.forceDrop on either side (a __qa.forceDrop would also show as a key);
  // __qaNowBars is the host loop's (it writes it every frame for any scene) and nothing reads it without forceDrop
  out.__dropHook = [typeof win.__qaNextDrop, typeof (win.__qa && win.__qa.forceDrop), win.__qaShift];
  return out;
}

// ---------------------------------------------------------------- the comparison
function firstDiff(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return { i, old: a[i], host: b[i] };
  return null;
}
let callsCompared = 0, glCompared = 0, energyFrames = 0;
const runsCompared = [];
function sameFrames(label, old, host) {
  assert.equal(host.rec.frames.length, old.rec.frames.length, `${label}: the number of frames`);
  old.rec.frames.forEach((calls, f) => {
    const d = firstDiff(calls, host.rec.frames[f]);
    const what = f === 0 ? 'init (before the first frame)' : `frame ${f} (bar ${old.bars[f - 1]})`;
    assert.equal(d, null, d && `${label}, ${what}: call ${d.i} differs\n  old:  ${JSON.stringify(d.old)}\n  host: ${JSON.stringify(d.host)}`);
    callsCompared += calls.length; glCompared += calls.filter(c => !c[0].startsWith('2d')).length;
  });
  assert.deepEqual(host.bars, old.bars, `${label}: the bars each frame`);
  assert.deepEqual(host.huds, old.huds, `${label}: the HUD line each frame`);
  // audio-in's energy (and its kick onsets) steps once a frame on both sides: the scene reads it, the host loop must not
  // read it again (HOST.ownEnergy; #482). The proof's stand-in input saturates, so a second step would not show in the GL
  assert.ok(old.energySteps.every(n => n <= 1), `${label}: the page steps the energy at most once a frame (${old.energySteps})`);
  assert.deepEqual(host.energySteps, old.energySteps, `${label}: stepEnergy calls each frame (the old page / the host)`);
  energyFrames += old.energySteps.filter(n => n === 1).length;
  assert.ok(old.rec.frames.slice(1).every(c => c.filter(x => x[0] === 'drawArrays').length >= 3), `${label}: every frame drew its three passes`);
  assert.ok(old.rec.frames.slice(1).every(c => c.some(x => x[0] === '2d.fillText')), `${label}: every frame wrote the numbers`);
}
// __qa (the standing rule, the user, 8 Dec): the host adds rows (HOST_ONLY), every row the page has is compared, but
//   events    the page's: the scene's sync log then Clock.qaEvents(clock) (its clock's hits carry no .step: hitStep
//             false); the host's: Clock.qaEvents(clock) alone (audio-in sets it after the adapter). What the box's
//             shared beat-match row reads from it is compared: the clock's hits as { time, lane }
// and outside __qa: __modules (the host's, keyed by the module's name, from MACROS / TRIGGERS; no check reads it for
// this scene). The drop hook: neither side has one; the hosted page declares __qa.noDrop (Hodge has no musical drop,
// the user, 10 Dec), the old page does not (it stays in check-gating's LEGACY, report-only).
const HOST_ONLY = new Set(['clock', 'bpm', 'view', 'metrics', 'triggerEnv', 'releaseTrigger']), NOT_COMPARED = new Set(['events', '__modules']);
const beatMatchView = qa => ({ hits: (qa.events || []).filter(e => e && e.type === 'hit').map(h => ({ time: h.time, lane: h.lane })) });
function sameQa(label, old, host) {
  assert.deepEqual(host.qas.map(s => s[0]), old.qas.map(s => s[0]));
  old.qas.forEach(([f, o], j) => {
    const h = host.qas[j][1], ko = Object.keys(o), kh = Object.keys(h);
    assert.deepEqual(ko.filter(k => !kh.includes(k)), [], `${label}, after frame ${f}: every __qa field of the page is on the host`);
    assert.deepEqual(kh.filter(k => !ko.includes(k) && !HOST_ONLY.has(k) && k !== 'noDrop'), [], `${label}, after frame ${f}: the host adds only ${[...HOST_ONLY]}`);
    for (const k of ko) if (!NOT_COMPARED.has(k)) assert.deepEqual(h[k], o[k], `${label}, after frame ${f}: __qa.${k}`);
    assert.deepEqual(h.__dropHook, ['undefined', 'undefined', 0], `${label}, after frame ${f}: no drop hook on the hosted page`);
    assert.deepEqual(o.__dropHook, ['undefined', 'undefined', 0], `${label}, after frame ${f}: none on the old page`);
    assert.equal(h.noDrop, true, `${label}, after frame ${f}: the hosted page declares __qa.noDrop`);
    assert.equal(o.noDrop, undefined, `${label}, after frame ${f}: the old page does not`);
    assert.deepEqual(beatMatchView(h), beatMatchView(o), `${label}, after frame ${f}: what the shared beat-match row reads`);
  });
  assert.equal(host.doc.title, old.doc.title, `${label}: the title`);
}
async function prove(label, query, opts) {
  const old = await runPage('old', query, opts), host = await runPage('host', query, opts);
  sameFrames(label, old, host); sameQa(label, old, host);
  runsCompared.push(`${label}: ${opts.frames}`);
  return { old, host };
}

// ---------------------------------------------------------------- a bar, the buttons, the keys, the QA hooks
// two bars at 60 fps (240 frames); the controls both pages have, each once: the trigger button (the page's #trigger,
// the host's t1), T, Z, [ and ], D held (down, up 30 frames later) and the window losing focus, spin through the
// page's slider and the host's macro 2 slider (the same value: -1.5), mute, Fullscreen, Shift+T. The page's detail
// panel (presets, genus, the band rows, labels, flat, Mic in, Copy setup) is not on scene.html: its URL options are.
const inputs = ({ win, doc, i, kind }) => {
  const el = id => doc.els.get(id);
  if (i === 20) el(kind === 'old' ? 'trigger' : 't1').click();
  if (i === 40) win.key('keydown', 't');
  if (i === 55) win.key('keydown', 'Z');
  if (i === 70) win.key('keydown', '[');
  if (i === 75) win.key('keydown', ']');
  if (i === 80) win.key('keydown', 'd');
  if (i === 110) win.key('keyup', 'd');
  if (i === 112) { win.key('keydown', 'd'); win.fire('blur'); }
  if (i === 130) { if (kind === 'old') { el('spin').value = '-1.5'; el('spin').fire('input'); } else { el('m2').value = '0.125'; el('m2').fire('input'); } }
  if (i === 160) el('mute').click();
  if (i === 170) el('full').click();
  if (i === 200) win.key('keydown', 'T', { shiftKey: true });
};
test('host proof 16b: two bars at 60 fps, the buttons and keys both pages have', async () => {
  const { old } = await prove('bar', BASE, { frames: 240, steps: inputs, snaps: [1, 120] });
  assert.ok(old.qa.triggerLog.length >= 4, 'the triggers landed: ' + old.qa.triggerLog.length);
  assert.ok(old.qa.morphs.length >= 3, 'the shapes changed: ' + old.qa.morphs.length);
  assert.equal(old.qa.macros.macro2.param, -1.5, 'spin set');
  assert.ok(old.rec.frames[0].some(c => c[0] === 'linkProgram'), 'the programs are recorded');
  const f = old.bars.findIndex(b => b >= 1) + 1;
  assert.notDeepEqual(old.rec.frames[f], old.rec.frames[f + 1], 'the frames move (the recording is not degenerate)');
  assert.ok(old.rec.frames[200].some(c => c[0] === 'uniform1f' && c[1] === '@loc(Program#1:uGlint)'), 'the uniforms are recorded by name');
});

// the QA hooks that draw or change what is drawn, through __qa on both: check({ settled }), the luminance probe,
// fakeKnob, fakeBeatGain, pressDive / releaseDive, setMacro, setKnob, setShapeRate, press, pressTrigger; the pure ones
// compared as values
test('host proof 16b: the QA hooks', async () => {
  const vals = { old: [], host: [] };
  const steps = ({ i, qa, kind }) => {
    const v = vals[kind];
    if (i === 5) { v.push(qa.lumaProbe(true)); v.push(qa.fakeKnob(2, 0.8), qa.fakeKnob(3, 1)); }
    if (i === 10) v.push(qa.setMacro(2, 0.1), qa.setKnob('macro3', 0.9), qa.setMacro(4, 0.5), qa.setShapeRate(0.5));
    if (i === 20) v.push(qa.press(1), qa.press(2), qa.pressTrigger(1), qa.pressTrigger(3));
    if (i === 30) v.push(qa.fakeBeatGain(2.5), qa.pressDive());
    if (i === 45) v.push(qa.releaseDive(), qa.fakeKnob(2, 0));
    if (i === 60) v.push(plain(qa.check({ settled: true })), plain(qa.measureRowGlow('quintic')), plain(qa.measureRowGlow()));
    if (i === 70) v.push(qa.fakeBeatGain(null), qa.fakeKnob(2, null), qa.lumaProbe(false), plain(qa.lumaLog).length);
    if (i === 75) v.push(plain(qa.rateTruths()), plain(qa.simulate({ hold: 1, seconds: 8, triggers: [3.3, 9.1] })), plain(qa.autoOrder(20)), plain(qa.morphSync()), plain(qa.liveTruths()));
    if (i === 76) v.push(plain(qa.hodge('curve', 4)), plain(qa.rowSums(qa.hodge('mirror'))));
  };
  const { old } = await prove('qa hooks', BASE, { frames: 90, steps, snaps: [30, 61] });
  assert.deepEqual(vals.host, vals.old, 'the hooks\' return values');
  assert.ok(old.rec.frames[60].some(c => c[0] === 'readPixels' && c[5] === 'RGBA' && c[6] === 'FLOAT'), 'measureRowGlow read its float render');
  assert.ok(old.rec.frames[10].some(c => c[0] === 'readPixels' && c[5] === 'RGBA' && c[6] === 'UNSIGNED_BYTE'), 'the luminance probe read the frame');
});

// no-beat mode: the host reads ?qaConfidence, the page does not, so both runs also call __qa.forceConfidence(0) before
// the first frame (as the lift proof did)
const noBeat = ({ i, qa }) => { if (i === 0) qa.forceConfidence(0); };
test('host proof 16b: no-beat mode (&qaConfidence=0 and __qa.forceConfidence(0)), two seconds', async () => {
  const { old } = await prove('no-beat', BASE + '&qaConfidence=0', { frames: 120, snaps: [60], steps: noBeat });
  assert.ok(old.qa.nobeat.w < 0.5 && old.qa.nobeat.path === 'energy', 'the energy path: ' + JSON.stringify(old.qa.nobeat.w));
});

// ---------------------------------------------------------------- the page's own options (its header's list)
const OPTIONS = [
  'preset=curve&genus=0', 'preset=k3', 'variant=quintic', 'preset=mirror', 'preset=abelian', 'genus=6&preset=curve',
  'bands=flat', 'bpm=140', 'shapeRate=0', 'hold=2', 'macro1=0.25', 'macro2=0', 'macro3=1', 'macro4=0', 'autoTrigger=2',
  'spin=-2', 'tileRadius=3.2', 'goldBoost=2', 'trail=0.5', 'floor=0.9', 'bandGains=0,0.5,1,1.5,2,1,0.2', 'labels=0', 'muted=1',
  'dive=0.8', 'autoDrop=1', 'glint=1', 'glintKnob=3', 'diveKnob=2', 'burstEvery=1', 'prismHold=1&glint=0.6', 'beatGain=0', 'beatGain=3', 'beatKnob=4',
];
for (const opt of OPTIONS) {
  test(`host proof 16b: ?${opt}`, async () => { await prove(opt, `${BASE}&${opt}`, { frames: 60 }); });
}

// ---------------------------------------------------------------- the set entry's own query
// The show opens Hodge with set.json's entry (?clock=shared&audio=line&in=BlackHole&capture=1&beatKnob=1&diveKnob=2&
// glintKnob=3), read here from set.json itself, with or without the switch to scene.html, so the proof follows the
// entry. Stand-ins, the same on both runs: the conductor (clock.js's own Clock.publish over a recording
// BroadcastChannel, a locked 120-bpm clock from the first frame, the controller's knob row), and the line input
// (navigator.mediaDevices with the Mac's microphone first and a "BlackHole 2ch" device).
const SetLib = require('../../../experiments/set.js');
const SET = JSON.parse(fs.readFileSync(new URL('set.json', EXP), 'utf8'));
const ENTRY = SET.scenes.find(e => e.name === 'Hodge Kaleidoscope');
const entryQuery = () => {
  const u = new URL(SetLib.buildUrl(SET, ENTRY), 'http://x/');
  assert.ok(ENTRY.page === NAME + '.html' || (ENTRY.page === 'scene.html' && u.searchParams.get('s') === NAME), 'the entry opens Hodge: ' + ENTRY.page);
  u.searchParams.delete('s');
  return '?' + u.searchParams.toString();
};
const KNOB_OF = Object.fromEntries(Object.entries(ENTRY.query).filter(([k]) => /Knob$/.test(k)).map(([k, v]) => [k.slice(0, -4), +v]));
// hold (the red-check): a frame range whose conductor messages one run does not get until the range ends
const showEnv = (time, hold) => {
  const chans = [], Clock = require(CLOCK);
  class FakeChannel { constructor(name) { this.name = name; this.onmessage = null; chans.push(this); } postMessage() {} close() {} }
  const BPM = 120, t0 = time.T;
  const beats = () => (time.T - t0) / 1000 * BPM / 60;
  const conductor = { ctx: {}, playing: true, jumps: [], settings: { bpb: 4 }, now: () => beats(),
    read() { const b = beats(); return { beats: b, bpm: BPM, phase: b % 1, bar: Math.floor(b / 4), beatInBar: Math.floor(b % 4), confidence: 1 }; },
    get trackerState() { return { state: 'locked' }; } };
  const held = [];
  let frame = 0;
  const deliver = m => { for (const c of chans) if (c.name === 'cellular-viz-clock' && c.onmessage) c.onmessage({ data: m }); };
  const pub = Clock.publish(conductor, { post: m => { if (hold && frame >= hold[0] && frame < hold[1]) held.push(m); else { while (held.length) deliver(held.shift()); deliver(m); } }, epochNow: () => time.T, timers: false });
  // the Mac's default input first, so the pick is ?in='s doing
  const devs = [{ kind: 'audioinput', deviceId: 'default', label: 'MacBook Pro Microphone', groupId: 'm' }, { kind: 'audioinput', deviceId: 'bh2', label: 'BlackHole 2ch', groupId: 'g' }];
  const navigator = { mediaDevices: { enumerateDevices: async () => devs, getUserMedia: async c => ({ constraints: c, getTracks: () => [] }) } };
  return { pub, chans, knobs: Array(8).fill(null), BroadcastChannel: FakeChannel, navigator, feed(i) { frame = i; pub.setKnobs(this.knobs); pub.tick(); } };
};
const proveEntry = (label, extra, frames, steps, snaps, more = {}) => prove(label, entryQuery() + extra, { frames, env: showEnv, steps, snaps, ...more });

test('host proof 16b, the set entry: two bars on the shared clock and the line input, the trigger and D', async () => {
  const { old, host } = await proveEntry('entry bar', '', 240, inputs, [120]);
  assert.equal(old.qa.sharedClock.state, 'locked', 'locked to the conductor');
  assert.equal(old.qa.audioIn.source, 'line', 'the line input');
  assert.equal(old.qa.audioIn.device.deviceId, 'bh2', "the entry's ?in=BlackHole, opened by its id");
  assert.equal(old.qa.audioIn.status, 'line', 'the line is open');
  assert.deepEqual([old.qa.dive.diveKnob, old.qa.dive.glintKnob, old.qa.beat.knob], [2, 3, 1]);
  assert.equal(host.win.location.search.split('&')[0], '?s=' + NAME);
});

test('host proof 16b, the set entry: no-beat mode (&qaConfidence=0 and __qa.forceConfidence(0)), two seconds', async () => {
  const { old } = await proveEntry('entry no-beat', '&qaConfidence=0', 120, noBeat);
  assert.ok(old.qa.nobeat.w < 0.5, 'the beat weight fell: ' + old.qa.nobeat.w);
});

// each knob the entry names, and the beat (beatKnob=1 from the defaults), at both ends: the conductor's row holds 0.5
// from the start, then the end from frame 10, through the pick-up; and the dive knob up then down fast (the burst)
test('host proof 16b, the set entry: its knobs are the ones these tests turn', () => {
  assert.deepEqual(KNOB_OF, { dive: 2, glint: 3 }); assert.equal(SET.defaults.beatKnob, '1');
});
const knobSteps = n => (v => ({ i, shared }) => { if (i === 0) shared.knobs[n - 1] = 0.5; if (i === 10) shared.knobs[n - 1] = v; });
for (const [knob, n] of [['beat', 1], ...Object.entries(KNOB_OF)]) for (const v of [0, 1]) {
  test(`host proof 16b, the set entry: knob ${n} (${knob}) at ${v}, from the conductor`, async () => {
    const { old } = await proveEntry(`entry ${knob}Knob=${v}`, '', 60, knobSteps(n)(v));
    if (knob === 'beat') assert.equal(old.qa.beat.g, v ? 3 : 0);
    if (knob === 'dive') assert.ok(v ? old.qa.dive.depth > 0.3 : old.qa.dive.depth < 0.05, 'the depth: ' + old.qa.dive.depth);
    if (knob === 'glint') assert.ok(v ? old.qa.dive.glint > 0.5 : old.qa.dive.glint === 0, 'the glint: ' + old.qa.dive.glint);
  });
}
test('host proof 16b, the set entry: the dive knob up, then down fast (the burst on the next beat)', async () => {
  const { old } = await proveEntry('entry dive burst', '', 150, ({ i, shared }) => {
    if (i === 0) shared.knobs[1] = 0.5;
    if (i === 10) shared.knobs[1] = 1;
    if (i === 90) shared.knobs[1] = 0;
  });
  assert.ok(old.qa.dive.bursts.length >= 1, 'a burst: ' + JSON.stringify(old.qa.dive.bursts));
});

// the red-checks: the proof fails when the hosted side reads a knob on the wrong slot (the dive on 3, the glint on 2),
// and when the hosted side's conductor messages are held back ten frames around a knob change (frames 5-15)
test('host proof 16b, red-check: a knob on the wrong slot on the hosted side fails the proof', async () => {
  const swap = q => q.replace('diveKnob=2', 'diveKnob=X').replace('glintKnob=3', 'glintKnob=2').replace('diveKnob=X', 'diveKnob=3');
  await assert.rejects(proveEntry('red: wrong slot', '', 60, knobSteps(2)(1), [], { hostQuery: swap }), /frame \d+ \(bar [^)]*\): call \d+ differs/);
});
test('host proof 16b, red-check: conductor messages held back ten frames around a knob change fail the proof', async () => {
  await assert.rejects(proveEntry('red: held back', '', 60, knobSteps(2)(1), [], { hostEnv: [5, 15] }), /frame \d+ \(bar [^)]*\): call \d+ differs/);
});

test('host proof 16b: totals', () => {
  assert.ok(glCompared > 0);
  assert.ok(energyFrames > 600, `the energy probe saw the line input step once a frame (${energyFrames} frames)`);
  console.log(`# compared ${callsCompared} calls (${glCompared} GL, the rest 2D) over ${runsCompared.length} runs: ${runsCompared.join('; ')}`);
});
