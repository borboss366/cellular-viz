// The scene host's proof for 16 Neon Lines (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, stage 2, tier 2), in the pattern of
// host-proof-aurora.test.mjs (#465): 16-neon-lines.html's own scripts and scene.html?s=16-neon-lines's run in node,
// each against a recording stand-in WebGL2 context (and a recording 2D context for the old page's label overlay,
// #ov), stand-in window, document and canvases, with the real clock.js and audio-in.js on a stepped clock; then the
// two runs are compared frame by frame: every GL and overlay call with its arguments, the __qa fields, __modules and
// the drop hook. Same inputs on both: seed 7, the metronome at 120 bpm (Play pressed once, as panic.js does under
// ?capture=1), a stepped performance.now(), requestAnimationFrame and AudioContext.currentTime, the canvas at
// 960x540 CSS px (the backing store starts at the browser's 300x150), ?capture=1; and the set entry's own query.
// Nothing is written to the repo: each page's module script runs from a data: URL with absolute imports, and each run
// loads its own copy of the scene module (16-neon-lines.mjs?old-N, ?host-N) and its own clock.js and audio-in.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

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
  // the old page's label overlay (#ov): its 2D calls and property sets, logged in the same frames as '2d.<name>'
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
// the elements in the page's HTML (16-neon-lines.html writes its sliders and buttons and has the label overlay #ov;
// scene.html has empty #macros and #triggers that the host fills)
function fakeDoc(page, title, gl, ctx2d) {
  const els = new Map();
  const ids = ['wrap', 'hud', 'panel', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut'];
  for (const id of [...ids, ...[...page.matchAll(/\bid="([^"]+)"/g)].map(m => m[1])]) if (!els.has(id)) fakeEl(/^(play|mute|full|t\d)$/.test(id) ? 'button' : 'div', id, els);
  for (const id of ['bpm', ...[1, 2, 3, 4].map(i => 'm' + i)]) if (els.has(id)) els.get(id).tagName = 'INPUT';
  els.delete('c');
  const canvas = fakeEl('canvas', 'c', els);
  canvas.clientWidth = W; canvas.clientHeight = H; canvas.width = 300; canvas.height = 150;
  canvas.getContext = () => gl;
  if (els.has('ov')) {
    const ov = els.get('ov');
    ov.tagName = 'CANVAS'; ov.clientWidth = W; ov.clientHeight = H; ov.width = 300; ov.height = 150;
    ov.getContext = kind => (kind === '2d' ? ctx2d : null);
  }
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
// kind 'old': 16-neon-lines.html; 'host': scene.html?s=16-neon-lines. steps(ctx, i) runs before frame i (presses, knobs)
async function runPage(kind, query, { frames, steps = () => {}, env = null } = {}) {
  const n = ++runN, time = steppedTime(), rec = recordingGL();
  const pageName = kind === 'old' ? '16-neon-lines.html' : 'scene.html';
  const search = kind === 'old' ? query : `?s=16-neon-lines&${query.slice(1)}`;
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
    // the page's clock (16-neon-lines.html does not put it on __qa): the one Clock.create this run makes
    const create = win.Clock.create, made = [];
    win.Clock.create = o => { const c = create(o); made.push(c); return c; };
    win.__made = made; globalThis.__runMade = made;
    new Function('window', classic)(win);
    let code = modCode;
    if (kind === 'host') {
      // scene.html's own call, with this run's copy of the module (the default importer would share one across runs)
      assert.equal(code.split('bootHost({ window, document })').length, 2, "scene.html's module script calls bootHost({ window, document })");
      code = code.replace('bootHost({ window, document })', 'bootHost({ window, document, importer })');
    }
    const run = await loadModuleScript(code, f => new URL(f, EXP).href + (kind === 'old' && f === '16-neon-lines.mjs' ? `?old-${n}` : ''));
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

// ---------------------------------------------------------------- the comparison
function firstDiff(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return { i, old: a[i], host: b[i] };
  return null;
}
let callsCompared = 0, labelCalls = 0;
const framesCompared = [];
// The host sizes the canvas before init (960x540); the page inits at the browser's 300x150 and resizes on frame 1.
// Accepted (the user's ruling 3, 8 Dec): init and frame 1 are listed, not compared, and may differ only in setup and
// sizing calls; from frame 2 every call is compared for the whole run.
const FROM = 2;
const SIZING = new Set(['getExtension', 'texImage2D', 'createTexture', 'deleteTexture', 'createFramebuffer', 'deleteFramebuffer', 'bindTexture', 'bindFramebuffer',
  'texParameteri', 'framebufferTexture2D', 'checkFramebufferStatus', 'viewport', 'clearColor', 'clear', 'activeTexture', 'uniform1i']);
const earlyDiffs = new Map();
// the label overlay's 2D calls ('2d.*'): the page draws them after scene.frame, the host's adapter before the next one
// (no point after the frame; the user's ruling 1, 8 Dec), so the host's frame f+1 has the page's frame f's calls
const is2d = c => String(c[0]).startsWith('2d.');
const glOnly = calls => calls.filter(c => !is2d(c));
function listEarly(old, host) {
  for (let f = 0; f < FROM; f++) {
    const a = glOnly(old.rec.frames[f]).map(c => JSON.stringify(c)), b = glOnly(host.rec.frames[f]).map(c => JSON.stringify(c));
    const count = xs => xs.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
    const ca = count(a), cb = count(b);
    for (const [x, n] of [...ca, ...cb]) {
      const d = (ca.get(x) || 0) - (cb.get(x) || 0);
      if (!d) continue;
      const name = JSON.parse(x)[0];
      assert.ok(SIZING.has(name), `frame ${f}: a call that is not setup or sizing differs: ${x}`);
      earlyDiffs.set(`frame ${f}: ${name}`, (earlyDiffs.get(`frame ${f}: ${name}`) || new Set()).add(x.replace(/@\w+#\d+/g, '@*')));
    }
  }
}
// The page's first resize deletes the targets init made and makes new ones, so its GL objects carry other creation
// numbers than the host's for the whole run. From frame FROM on, each kind's objects are named by their order among
// those alive at frame FROM (then made after it): the same object in both runs gets the same name.
function renumbered(frames) {
  const made = {}, gone = new Set();
  for (const calls of frames.slice(0, FROM)) for (const c of calls) {
    if (c[0].startsWith('create')) made[c[0].slice(6)] = (made[c[0].slice(6)] || 0) + 1;
    if (c[0].startsWith('delete') && typeof c[1] === 'string') gone.add(c[1].slice(1));
  }
  const name = {};
  for (const [kind, n] of Object.entries(made)) { let k = 0; for (let i = 1; i <= n; i++) if (!gone.has(`${kind}#${i}`)) name[`${kind}#${i}`] = `${kind}#${++k}`; made[kind] = [n, k]; }
  const re = (kind, i) => name[`${kind}#${i}`] || (made[kind] && +i > made[kind][0] ? `${kind}#${made[kind][1] + (+i - made[kind][0])}` : `${kind}#${i}`);
  const fix = x => (typeof x === 'string' ? x.replace(/([A-Za-z]+)#(\d+)/g, (_, kind, i) => re(kind, i)) : Array.isArray(x) ? x.map(fix) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, fix(v)])) : x);
  return frames.map((calls, f) => (f < FROM ? calls : calls.map(fix)));
}
function sameFrames(label, old, host) {
  assert.equal(host.rec.frames.length, old.rec.frames.length, `${label}: the number of frames`);
  listEarly(old, host);
  old.cmp = renumbered(old.rec.frames).map(glOnly); host.cmp = renumbered(host.rec.frames).map(glOnly);
  const o2 = old.rec.frames.map(c => c.filter(is2d)), h2 = host.rec.frames.map(c => c.filter(is2d));
  assert.deepEqual(h2[0].concat(h2[1]), [], `${label}: the host draws no labels before frame 2`);
  for (let f = 1; f + 1 < o2.length; f++) assert.deepEqual(h2[f + 1], o2[f], `${label}: the page's frame ${f} labels in the host's frame ${f + 1}`);
  assert.ok(o2[1].some(c => c[0] === '2d.fillText'), `${label}: the labels are recorded`);
  labelCalls += o2.slice(1, -1).flat().length;
  old.cmp.forEach((calls, f) => {
    if (f < FROM) return;
    const d = firstDiff(calls, host.cmp[f]);
    const what = f === 0 ? 'init (before the first frame)' : `frame ${f} (bar ${old.bars[f - 1]})`;
    assert.equal(d, null, d && `${label}, ${what}: call ${d.i} differs\n  old:  ${JSON.stringify(d.old)}\n  host: ${JSON.stringify(d.host)}`);
    callsCompared += calls.length;
  });
  assert.deepEqual(host.bars, old.bars, `${label}: the bars each frame drew`);
  assert.ok(old.rec.frames.slice(1).every(c => c.some(x => /^draw/.test(x[0]))), `${label}: every frame drew`);
}
// __qa: the same fields, and every one the same value (none needs an exception)
// The user's ruling 2 (8 Dec): the host may add rows (HOST_ONLY); every row the page has is compared except three:
//   events   the page's own sync log first (kick / glide / drop with perfHeard, perfDrawn), and its clock's hits carry
//            no .step (hitStep: false); the host's is Clock.qaEvents(clock) alone, set by audio-in after the adapter
//   energy   the host reads audio-in's energy every frame; the page never reads it (the scene uses no audio)
//   audioIn  for the same reason the page's audio-in never builds its analyser or opens its input (status idle)
// and beatWeight under ?qaConfidence only (the page has no no-beat mode). The user's ruling, 8 Dec.
// What the box's shared beat-match row reads from two of them is compared: the clock's hits as { time, lane }, and
// audioIn's now, source, fallback and error.
const HOST_ONLY = new Set(['clock', 'releaseTrigger']), NOT_COMPARED = new Set(['events', 'energy', 'audioIn']);
const beatMatchView = qa => ({ hits: (qa.events || []).filter(e => e && e.type === 'hit').map(h => ({ time: h.time, lane: h.lane })),
  audioIn: qa.audioIn && { now: qa.audioIn.now, source: qa.audioIn.source, fallback: qa.audioIn.fallback, error: qa.audioIn.error } });
function sameQa(label, old, host) {
  const ko = Object.keys(old.qa), kh = Object.keys(host.qa);
  assert.deepEqual(ko.filter(k => !kh.includes(k)), [], `${label}: every __qa field of the page is on the host`);
  assert.deepEqual(kh.filter(k => !ko.includes(k)).filter(k => !HOST_ONLY.has(k)), [], `${label}: the host adds only ${[...HOST_ONLY]}`);
  // beatWeight: the host applies ?qaConfidence (no-beat mode), the page never reads it; the scene reads no beat weight
  const forced = /[?&]qaConfidence=/.test(old.win.location.search);
  for (const k of ko) {
    if (NOT_COMPARED.has(k) || (forced && k === 'beatWeight')) continue;
    assert.deepEqual(host.qa[k], old.qa[k], `${label}: __qa.${k}`);
  }
  assert.deepEqual(beatMatchView(host.qa), beatMatchView(old.qa), `${label}: what the shared beat-match row reads`);
  assert.deepEqual(host.win.__qa.beatLog, old.win.__qa.beatLog, `${label}: __qa.beatLog`);
  assert.equal(host.doc.title, old.doc.title, `${label}: the title`);
}
async function prove(label, query, opts) {
  const old = await runPage('old', query, opts), host = await runPage('host', query, opts);
  sameFrames(label, old, host); sameQa(label, old, host);
  return { old, host };
}

// ---------------------------------------------------------------- the frames
const PRESS = ({ win, i }) => { for (const [f, t] of [[110, 1], [140, 2], [170, 3], [200, 4]]) if (i === f) win.__qa.pressTrigger(t); };
// each pressed once; whether a press fires is the scene's (trigger 3's mirror ignores a press while one is under way)
const TRIGGERED = ['trigger1', 'trigger2', 'trigger3', 'trigger4'];

test('host proof 16: two bars at 60 fps (8 frames across bar 2 named; every frame compared), each trigger once', async () => {
  const { old, host } = await prove('bar', BASE, { frames: 240, steps: PRESS });
  const named = [0, 1, 2, 3, 4, 5, 6, 7].map(k => old.bars.findIndex(b => b >= 1 + k / 8) + 1);
  assert.ok(named.every(f => f > 0) && new Set(named).size === 8, 'eight distinct frames in bar 2: ' + named);
  for (const f of named) assert.deepEqual(host.cmp[f], old.cmp[f]);
  assert.ok(named[0] >= FROM, 'the named frames are compared ones');
  assert.notDeepEqual(old.rec.frames[named[1]], old.rec.frames[named[0]], 'the frames move (the recording is not degenerate)');
  assert.ok(old.rec.frames.flat().some(c => c[0] === 'bufferData' || c[0] === 'bufferSubData'), 'the uploads are recorded');
  framesCompared.push(`bar: frames ${named.join(', ')} named, 240 frames in all`);
  assert.deepEqual(old.qa.triggerLog.map(e => e.slot), TRIGGERED);
});

test('host proof 16: no-beat mode (?qaConfidence=0), one second', async () => {
  await prove('no-beat', BASE + '&qaConfidence=0', { frames: 60 });
  framesCompared.push('no-beat: 60 frames');
});

for (const [i, m] of ['shapeRate', 'glow', 'lines', 'trails'].entries()) for (const v of [0, 1]) {
  test(`host proof 16: macro ${i + 1} (${m}) at ${v}, ?macro${i + 1}=${v} (the slider path)`, async () => {
    const { old } = await prove(`${m}=${v}`, `${BASE}&macro${i + 1}=${v}`, { frames: 30 });
    assert.equal(old.qa.macros[i].value, v);
    framesCompared.push(`?macro${i + 1}=${v}: 30 frames`);
  });
}

// ---------------------------------------------------------------- the set entry's own query (stage 2)
// The show opens Neon Lines with set.json's entry: ?clock=shared&audio=line&in=BlackHole&capture=1&beatKnob=1 and its
// knob options, read here from set.json itself (with or without the switch to scene.html), so the proof follows the
// entry. Stand-ins, the same on both runs: the conductor (clock.js's own Clock.publish over a recording
// BroadcastChannel, a locked 120-bpm clock from the first frame, the controller's knob row), and the line input
// (navigator.mediaDevices with a "BlackHole 2ch" device, its stream into the analyser above). location is the page's,
// so clock.js and audio-in.js read the entry's options as in a browser.
const SetLib = require('../../../experiments/set.js');
const SET = JSON.parse(fs.readFileSync(new URL('set.json', EXP), 'utf8'));
const ENTRY = SET.scenes.find(e => e.name === 'Neon Lines');
const entryQuery = () => {
  const u = new URL(SetLib.buildUrl(SET, ENTRY), 'http://x/');
  assert.ok(ENTRY.page === '16-neon-lines.html' || (ENTRY.page === 'scene.html' && u.searchParams.get('s') === '16-neon-lines'), 'the entry opens Neon Lines: ' + ENTRY.page);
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
  // the Mac's default input first, so the pick is ?in='s doing
  const devs = [{ kind: 'audioinput', deviceId: 'default', label: 'MacBook Pro Microphone', groupId: 'm' }, { kind: 'audioinput', deviceId: 'bh2', label: 'BlackHole 2ch', groupId: 'g' }];
  const navigator = { mediaDevices: { enumerateDevices: async () => devs, getUserMedia: async c => ({ constraints: c, getTracks: () => [] }) } };
  // the analyser's kick pulse is the line's sound: the stream source connects into it like the metronome's master
  const AC = globalThis.AudioContext;
  AC.prototype.createMediaStreamSource = function (stream) { return { stream, connect() {}, disconnect() {} }; };
  return { pub, chans, knobs: Array(8).fill(null), globals: { BroadcastChannel: FakeChannel, navigator, location: { search } },
    feed() { pub.setKnobs(this.knobs); pub.tick(); } };
};
// the seed is the proof's (the entry has none: the page then starts at 1, the adapter's rule the same)
const proveEntry = (label, extra, frames, steps) => prove(label, entryQuery() + '&seed=7' + extra, { frames, env: showEnv, steps });

test('host proof 16, the set entry: two bars on the shared clock and the line input, each trigger once', async () => {
  const { old } = await proveEntry('entry bar', '', 240, PRESS);
  assert.equal(old.qa['clock.state'].source, 'shared', 'the shared clock');
  assert.equal(old.win.__made[0].sharedState.state, 'locked', 'locked to the conductor');
  assert.equal(old.win.__qa.audioIn.source, 'line', 'the line input');
  // the page asks for the line but never reads it (the scene reads no audio), so audio-in never opens it
  assert.equal(old.win.__qa.audioIn.requested, 'line', 'the line asked for');
  assert.equal(old.win.__qa.audioIn.status, 'idle', 'the page never opens the line');
  assert.deepEqual(old.qa.triggerLog.map(e => e.slot), TRIGGERED);
  framesCompared.push('entry: 240 frames');
});

test('host proof 16, the set entry: no-beat mode (&qaConfidence=0), one second', async () => {
  await proveEntry('entry no-beat', '&qaConfidence=0', 60);
  framesCompared.push('entry no-beat: 60 frames');
});

// each knob the entry names (thick, not a macro: the beams' thickness), plus the beat (beatKnob=1 from the defaults),
// at both ends: the conductor's row holds 0.5 from the start, then the end from frame 10, through the pick-up
test('host proof 16, the set entry: its knobs are the ones these tests turn', () => {
  assert.deepEqual(KNOB_OF, { thick: 2 }); assert.equal(SET.defaults.beatKnob, '1');
});
for (const [knob, n] of [['beat', 1], ...Object.entries(KNOB_OF)]) for (const v of [0, 1]) {
  test(`host proof 16, the set entry: knob ${n} (${knob}) at ${v}, from the conductor`, async () => {
    const { old } = await proveEntry(`entry ${knob}Knob=${v}`, '', 30, ({ i, shared }) => {
      if (i === 0) shared.knobs[n - 1] = 0.5;
      if (i === 10) shared.knobs[n - 1] = v;
    });
    const b = old.qa.metrics.beat;
    if (knob === 'beat') assert.equal(b.g, v ? 3 : 0); else assert.equal(b.base, v ? 4 : 0.25);
    framesCompared.push(`entry knob ${n}=${v}: 30 frames`);
  });
}

test('host proof 16: totals', () => {
  assert.ok(callsCompared > 0);
  console.log(`# compared ${callsCompared} GL calls (from frame ${FROM}) and ${labelCalls} label-overlay calls (one frame later on the host); ${framesCompared.join('; ')}`);
  for (const [k, xs] of earlyDiffs) console.log(`# not compared, ${k}: ${xs.size} distinct, e.g. ${[...xs][0]}`);
});
