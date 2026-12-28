// Flow Lab's run in node (frozen-flow-lab.test.mjs's net, moved here unchanged so tools/flow-lab-steps.mjs drives the
// same run): scene.html?s=13-flow-lab's scripts in one vm context against a recording WebGL2, a stand-in document and
// the stepped time (flow-lab-proof-lib.mjs STEPPER). frozen-flow-lab.test.mjs's header says what the run is and why.
//   runPage(query, { morph, shared, extraModule, frames, frameMs, trace }) -> { frames, parts, qa, metronome, ctx, errors, consoleErrors, randoms }
//   frameMs(i): frame i's time in ms (1000/60 unless given); trace(qa, i): called after each frame (the GL record is
//   then not kept: a long run of the steps tool would hold every frame's calls)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { STEPPER, PAGE, FRAMES, MORPH_AT } from './flow-lab-proof-lib.mjs';

const require = createRequire(import.meta.url);
const EXP = new URL('../../../experiments/', import.meta.url);
const read = f => fs.readFileSync(new URL(f, EXP), 'utf8');
const W = 960, H = 540;

// ---------------------------------------------------------------- the page, as written
// its scripts in order (HTML comments out first: the header names <script> tags in prose), and its elements by id
const HTML = read(PAGE).replace(/<!--[\s\S]*?-->/g, '');
function pageScripts() {
  const out = [];
  for (const m of HTML.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    const attrs = m[1], src = /\bsrc="([^"]+)"/.exec(attrs), type = /\btype="([^"]+)"/.exec(attrs), id = /\bid="([^"]+)"/.exec(attrs);
    if (type && type[1] === 'module') out.push(src ? { kind: 'module-src', file: src[1] } : { kind: 'module', code: m[2] });
    else if (src && !type) out.push({ kind: 'file', file: src[1] });
    else if (!type) out.push({ kind: 'inline', code: m[2] });
    else if (type[1] === 'text/plain' && id) out.push({ kind: 'text', id: id[1], code: m[2] });
    else assert.fail(`${PAGE}: a script this test does not know: <script${attrs}>`);
  }
  return out;
}
const SCRIPTS = pageScripts();
const ELEMENTS = [...HTML.replace(/<script[\s\S]*?<\/script>/g, '').matchAll(/<(\w+)\b[^>]*\bid="([^"]+)"/g)].map(m => ({ tag: m[1], id: m[2] }));

// ---------------------------------------------------------------- the recording WebGL2 stand-in
// As the December host proofs' (git show a8595c5^:qa/runner/test/host-proof-aurora.test.mjs): every call is logged as
// [name, ...args], GL objects by kind and creation number, uniform locations by program and name, typed arrays with
// their type and every value. Own properties first (13-flow-lab-set.mjs trackGL wraps create*/delete* on the context).
const UNIFORM = /uniform\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+([^;]+);/g;
function recordingGL() {
  const C = { TEXTURE0: 33984, COMPILE_STATUS: 'COMPILE_STATUS', LINK_STATUS: 'LINK_STATUS', ACTIVE_UNIFORMS: 'ACTIVE_UNIFORMS', FRAMEBUFFER_COMPLETE: 'FRAMEBUFFER_COMPLETE' };
  const counts = {};
  let frames = [[]], cur = frames[0];
  const ser = x => {
    if (x === null || x === undefined || typeof x === 'string' || typeof x === 'boolean') return x;
    if (typeof x === 'number') return Object.is(x, -0) ? '-0' : Number.isNaN(x) ? 'NaN' : x;
    if (ArrayBuffer.isView(x)) return { [x.constructor.name]: Array.from(x, ser) };
    if (Array.isArray(x)) return x.map(ser);
    if (x.__id) return '@' + x.__id;
    return Object.fromEntries(Object.keys(x).sort().map(k => [k, ser(x[k])]));
  };
  const obj = kind => { counts[kind] = (counts[kind] || 0) + 1; return { __id: `${kind}#${counts[kind]}` }; };
  const uniformsOf = p => p.shaders.flatMap(s => [...(s.src || '').matchAll(UNIFORM)].flatMap(m => m[1].split(',').map(n => n.trim()).map(n => n.replace(/\[.*\]$/, '[0]'))));
  const answer = {
    getExtension: name => (name === 'EXT_disjoint_timer_query_webgl2' ? null : {}),   // as the stepper hides it in Chrome
    checkFramebufferStatus: () => C.FRAMEBUFFER_COMPLETE, getShaderParameter: () => true,
    getShaderInfoLog: () => '', getProgramInfoLog: () => '',
    getProgramParameter: (p, k) => (k === C.ACTIVE_UNIFORMS ? uniformsOf(p).length : true),
    getActiveUniform: (p, i) => ({ name: uniformsOf(p)[i], size: 1, type: 0 }),
    getUniformLocation: (p, n) => ({ __id: `loc(${p.__id}:${n.replace(/\[0\]$/, '')})` }),
    shaderSource: (s, src) => { s.src = src; }, attachShader: (p, s) => { p.shaders.push(s); },
  };
  const own = {};
  const gl = new Proxy(own, {
    get(t, k) {
      if (typeof k !== 'string') return undefined;
      if (Object.prototype.hasOwnProperty.call(t, k)) return t[k];
      if (k in C) return C[k];
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      return (...args) => {
        cur.push([k, ...args.map(ser)]);
        if (k.startsWith('create')) { const o = obj(k.slice(6)); if (k === 'createProgram') o.shaders = []; return o; }
        return k in answer ? answer[k](...args) : undefined;
      };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  // aside(f): the calls f makes, kept out of the frames (the read-backs after frame 600)
  // release(): the run is over; the recorder lets go of its frames (#661). A run's copy of the scene module stays in
  // node's module map for good, and the recorder stayed reachable with it, so every run's ~1M recorded calls (~235 MB
  // after a full gc) stayed too: the file's runs together came near node's 4 GB heap, and on a busy box went over it
  // (a file-level "test failed", SIGABRT). The caller's out.frames is then the only hold on them
  return { gl, frames, mark() { frames.push(cur = []); },
    aside(f) { const keep = cur, side = []; cur = side; try { return [f(), side]; } finally { cur = keep; } },
    release() { frames = this.frames = null; cur = []; } };
}

// ---------------------------------------------------------------- document, elements, canvas
function fakeDocument(run) {
  const byId = new Map(), listeners = {};
  const doc = { readyState: 'loading', currentScript: null, fullscreenElement: null, title: 'scene' };
  const el = (tag, id = '') => {
    const ls = {};
    const e = {
      tagName: tag.toUpperCase(), children: [], parentElement: null, textContent: '', value: '', type: '', className: '', style: {}, dataset: {}, onclick: null,
      classList: { set: new Set(), add(...c) { c.forEach(x => this.set.add(x)); }, remove(...c) { c.forEach(x => this.set.delete(x)); },
        toggle(c, on) { if (on === undefined ? !this.set.has(c) : on) this.set.add(c); else this.set.delete(c); }, contains(c) { return this.set.has(c); } },
      set innerHTML(v) { e.children = []; }, get innerHTML() { return ''; },
      appendChild(c) { if (c.parentElement) c.remove(); c.parentElement = e; e.children.push(c); if (c.tagName === 'SCRIPT') run(c.textContent); return c; },
      remove() { if (e.parentElement) e.parentElement.children = e.parentElement.children.filter(x => x !== e); e.parentElement = null; },
      contains(n) { for (; n; n = n.parentElement) if (n === e) return true; return false; },
      querySelector: () => el('span'),
      addEventListener(t, f, opt) {
        if (opt && opt.signal) { if (opt.signal.aborted) return; opt.signal.addEventListener('abort', () => e.removeEventListener(t, f)); }
        (ls[t] = ls[t] || []).push(f);
      },
      removeEventListener(t, f) { ls[t] = (ls[t] || []).filter(x => x !== f); },
      dispatchEvent(ev) { for (const f of [...(ls[ev.type] || [])]) f(ev); return true; },
      click() { const ev = { type: 'click', target: e, preventDefault() {} }; if (e.onclick) e.onclick(ev); e.dispatchEvent(ev); },
      setPointerCapture() {}, select() {},
    };
    let _id = '';
    Object.defineProperty(e, 'id', { get: () => _id, set: v => { _id = v; if (v) byId.set(v, e); }, enumerable: true });
    e.id = id;
    return e;
  };
  const html = el('html'), head = el('head'), body = el('body');
  html.children.push(head, body); head.parentElement = body.parentElement = html;
  // the page's tree as far as panic.js's capture walks it: #wrap (the stage: the canvas and the HUD) and #panel
  // (everything else) in the body
  const wrap = el('div', 'wrap'), panel = el('div', 'panel');
  for (const p of [wrap, panel]) { p.parentElement = body; body.children.push(p); }
  for (const { tag, id } of ELEMENTS) {
    if (byId.has(id)) continue;
    const e = el(tag, id), parent = id === 'c' || id === 'hud' ? wrap : panel;
    e.parentElement = parent; parent.children.push(e);
    if (tag === 'input') e.type = 'range';
  }
  for (const s of SCRIPTS) if (s.kind === 'text') { const e = el('script', s.id); e.textContent = s.code; e.parentElement = body; body.children.push(e); }
  const canvas = byId.get('c');
  canvas.width = 300; canvas.height = 150;
  for (const e of [canvas, wrap]) { e.clientWidth = W; e.clientHeight = H; }
  canvas.getContext = () => run.gl;
  const walk = (n, f) => { f(n); for (const c of n.children) walk(c, f); };
  Object.assign(doc, {
    documentElement: html, head, body,
    getElementById: id => byId.get(id) || null, createElement: tag => el(tag),
    querySelectorAll(sel) {
      const out = [], m = /^\.([\w-]+)$/.exec(sel);
      walk(html, n => { if (m ? n.classList.contains(m[1]) : n.tagName === sel.toUpperCase()) out.push(n); });
      return out;
    },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    dispatchEvent(ev) { for (const f of [...(listeners[ev.type] || [])]) f(ev); return true; },
  });
  return doc;
}

// ---------------------------------------------------------------- the show set's stand-ins (set entries only)
// As the December host proofs' showEnv: the conductor (clock.js's own Clock.publish over a stand-in
// BroadcastChannel, a locked 120-bpm clock from the first frame, its knob row untouched) and the line input
// (navigator.mediaDevices with a "BlackHole 2ch" device after the Mac's default one).
function channels() {
  const all = [];
  class BroadcastChannel { constructor(name) { this.name = name; this.onmessage = null; all.push(this); } postMessage() {} close() {} addEventListener() {} removeEventListener() {} }
  return { BroadcastChannel, post: m => { for (const c of all) if (c.name === 'cellular-viz-clock' && c.onmessage) c.onmessage({ data: m }); } };
}
function conductor(ch, ctx) {
  const Clock = require('../../../experiments/clock.js');
  const T = () => ctx.__flowStep.T, t0 = T(), BPM = 120;
  const beats = () => (T() - t0) / 1000 * BPM / 60;
  const c = { ctx: {}, playing: true, jumps: [], settings: { bpb: 4 }, now: () => beats(),
    read() { const b = beats(); return { beats: b, bpm: BPM, phase: b % 1, bar: Math.floor(b / 4), beatInBar: Math.floor(b % 4), confidence: 1 }; },
    get trackerState() { return { state: 'locked' }; } };
  const pub = Clock.publish(c, { post: ch.post, epochNow: () => ctx.performance.timeOrigin + T(), timers: false });
  const knobs = Array(8).fill(null);
  return () => { pub.setKnobs(knobs); pub.tick(); };
}
const DEVICES = [{ kind: 'audioinput', deviceId: 'default', label: 'MacBook Pro Microphone', groupId: 'm' }, { kind: 'audioinput', deviceId: 'bh2', label: 'BlackHole 2ch', groupId: 'g' }];

// ---------------------------------------------------------------- module scripts
// the page's globals a module script sees (in a browser: the window's), handed to a data: module's body as arguments
const GLOBALS = ['window', 'self', 'document', 'location', 'navigator', 'localStorage', 'performance', 'console', 'requestAnimationFrame', 'cancelAnimationFrame',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Clock', 'AudioIn', 'PanicLib', 'StoredLib', 'BroadcastChannel', 'AudioContext', 'Event', 'CustomEvent', 'importer'];
// a page-relative module path as this run's URL: the page's folder, ?old-N on the page's own files
const moduleUrl = (f, n) => new URL(f, EXP).href + `?host-${n}`;
// one import statement: bare (import './a.mjs';) or with a clause before `from`, which never holds a string or a ;, so a
// bare import is never read together with the next statement; the clause may run over several lines
const IMPORT = /^import\s*(?:[^'";]*?\bfrom\s*)?(['"])([^'"]+)\1[ \t]*;?/;
// a module script's leading import statements, each on its own ({ text, spec }), and the body after them
function splitModuleScript(code) {
  const imports = [], lead = /^(?:\s+|\/\/[^\n]*)*/;   // blank lines and line comments before the next statement
  let body = code.replace(lead, ''), m;
  while ((m = IMPORT.exec(body))) {
    imports.push({ text: m[0].trim(), spec: m[2] });
    body = body.slice(m[0].length).replace(lead, '');
  }
  return { imports, body };
}
async function runModuleScript(code, ctx, n) {
  const { imports, body } = splitModuleScript(code);
  for (const { spec } of imports) assert.ok(spec.startsWith('./'), `${PAGE}: a module script imports ${spec}: only the page's own ./ files are known here`);
  assert.doesNotMatch(body, /^\s*import[\s{*'"]/m, `${PAGE}: every import of a module script comes first`);
  // the specifier is the statement's last string: made absolute there
  const abs = imports.map(({ text, spec }) => text.replace(new RegExp(`(['"])${spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1(\\s*;?)$`), `'${moduleUrl(spec, n)}'$2`));
  // scene.html's own call, with this run's importer (the host's default import would share one scene across runs)
  assert.equal(body.split('bootHost({ window, document })').length, 2, `${PAGE}: its module script calls bootHost({ window, document })`);
  const call = body.replace('bootHost({ window, document })', 'bootHost({ window, document, importer })');
  const src = `${abs.join('\n')}\nexport default function run({ ${GLOBALS.join(', ')} }) {\n${call}\n}`;
  const run = (await import('data:text/javascript,' + encodeURIComponent(src))).default;
  run(Object.fromEntries(GLOBALS.map(k => [k, ctx[k]])));
}
// <script type="module" src>: its code reads the page's globals as node's own for the run (put back by the caller)
function pageGlobalsOnNode(ctx) {
  const saved = GLOBALS.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  for (const k of GLOBALS) Object.defineProperty(globalThis, k, { value: ctx[k], configurable: true, writable: true });
  return () => { for (const [k, d] of saved) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } };
}

// ---------------------------------------------------------------- one run
let runN = 0;
const flush = () => new Promise(r => setImmediate(r));
async function runPage(query, { morph = null, shared = false, extraModule = null, frames = FRAMES, frameMs = null, trace = null } = {}) {
  const rec = recordingGL(), randoms = [], consoleErrors = [];
  const ch = channels();
  const sandbox = {
    console: { log() {}, info() {}, debug() {}, warn() {}, error: (...a) => consoleErrors.push(a.map(String).join(' ')) },
    location: { search: query, href: `http://localhost/experiments/${PAGE}${query}`, pathname: `/experiments/${PAGE}` },
    performance: {}, innerWidth: W, innerHeight: H, devicePixelRatio: 1,
    URLSearchParams, URL, AbortController, TextEncoder, TextDecoder, queueMicrotask,
    BroadcastChannel: ch.BroadcastChannel,
    navigator: { userAgent: 'node', mediaDevices: { enumerateDevices: async () => DEVICES, getUserMedia: async c => ({ constraints: c, getTracks: () => [] }) } },
    localStorage: (() => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), clear: () => m.clear(), key: i => [...m.keys()][i] ?? null, get length() { return m.size; } }; })(),
  };
  const ctx = vm.createContext(sandbox);
  const runScript = (code, filename) => vm.runInContext(code, ctx, { filename });
  const winListeners = {};
  Object.assign(sandbox, {
    addEventListener(t, f, opt) {
      if (opt && opt.signal) { if (opt.signal.aborted) return; opt.signal.addEventListener('abort', () => sandbox.removeEventListener(t, f)); }
      (winListeners[t] = winListeners[t] || []).push(f);
    },
    removeEventListener(t, f) { winListeners[t] = (winListeners[t] || []).filter(x => x !== f); },
    dispatchEvent(ev) { for (const f of [...(winListeners[ev.type] || [])]) f(ev); return true; },
  });
  runScript('globalThis.window = globalThis.self = globalThis;'
    + 'globalThis.Event = class Event { constructor(type, o) { this.type = type; Object.assign(this, o); } };'
    + 'globalThis.CustomEvent = class CustomEvent extends Event { constructor(type, o) { super(type); this.detail = o && o.detail; } };', 'stand-in');
  // Math.random: logged with its caller; a fixed sequence (see the header)
  let seq = 0;
  sandbox.__random = () => {
    // the caller as "fn (file:line)" or "file:line" (a module's top level), relative to experiments/, without ?old-N
    const at = (new Error().stack.split('\n').slice(2).find(l => !/stand-in|node:internal|frozen-flow-lab\.test\.mjs|flow-lab-run-lib\.mjs/.test(l)) || '').trim().replace(/^at /, '')
      .replace(/(\(?)[^(\s]*experiments\//, '$1').replace(/\?host-\d+/, '').replace(/:\d+(\)?)$/, '$1');
    if (!randoms.includes(at)) randoms.push(at);
    seq = (seq * 1103515245 + 12345) % 2147483648; return seq / 2147483648;
  };
  runScript('Math.random = function random() { return __random(); };', 'stand-in-random');
  runScript(STEPPER, 'flow-lab-proof-lib.mjs STEPPER');
  const run = code => runScript(code, `experiments/${PAGE}`);
  run.gl = rec.gl;
  const doc = fakeDocument(run);
  sandbox.document = doc;

  // the page's scripts: the classic ones in order, then the module scripts in order (deferred, as in a browser)
  const n = ++runN;
  sandbox.importer = name => import(moduleUrl(`${name}.mjs`, n));
  for (const s of SCRIPTS) {
    if (s.kind === 'inline') run(s.code);
    else if (s.kind === 'file') runScript(read(s.file), `experiments/${s.file}`);
  }
  // node's own Math.random too, for the run: the page's modules (13-flow-lab-set.mjs, the split's new files) run in
  // node's realm, not the vm's, so a stray call there is logged and fails the run as one in the page's scripts would
  const nodeRandom = Object.getOwnPropertyDescriptor(Math, 'random');
  Object.defineProperty(Math, 'random', { ...nodeRandom, value: function random() { return sandbox.__random(); } });
  const restoreGlobals = SCRIPTS.some(s => s.kind === 'module-src') ? pageGlobalsOnNode(ctx) : () => {};
  const restore = () => { Object.defineProperty(Math, 'random', nodeRandom); restoreGlobals(); };
  try {
  for (const s of SCRIPTS) {
    if (s.kind === 'module') await runModuleScript(s.code, ctx, n);
    else if (s.kind === 'module-src') await import(moduleUrl(s.file, n));
  }
  if (extraModule) await import(extraModule);   // the red-check below: one more module, as a split would add
  // the host imports its scene (a promise) and starts its frame loop: before DOMContentLoaded, as on the old page
  for (let i = 0; i < 200 && !ctx.__flowStep.pending; i++) await flush();
  await flush();
  doc.readyState = 'interactive';
  doc.dispatchEvent({ type: 'DOMContentLoaded' });
  await flush();
  assert.ok(ctx.__flowStep.pending, `the frame loop started (${JSON.stringify(ctx.__qa.errors)})`);
  assert.ok(ctx.__capture && ctx.__capture.on, '?capture=1: panic.js\'s capture is on');

  const feed = shared ? conductor(ch, ctx) : null;
  for (let i = 1; i <= frames; i++) {
    if (morph && i === MORPH_AT) run(morph);
    rec.mark();
    ctx.__flowStep.advance(frameMs ? frameMs(i) : undefined);
    if (feed) feed();
    ctx.__flowStep.frame();
    await flush();
    if (trace) { trace(ctx.__qa, i); rec.frames.length = 0; }   // the hitch test: its own rows, not the GL record
  }
  const qa = ctx.__qa;
  assert.equal(ctx.__capture.played, true, 'Play was pressed once, by panic.js');
  const metronome = qa.clock;   // the host's clock
  assert.ok(metronome.playing, 'the clock plays');
  const [div, divCalls] = rec.aside(() => qa.divergenceRMS());
  const [mass, massCalls] = rec.aside(() => qa.dyeMass());
  const parts = { qaKeys: Object.keys(qa).sort(), strouhal: qa.strouhal, divergenceRMS: div, divergenceCalls: divCalls, dyeMass: mass, dyeMassCalls: massCalls, randomCallers: randoms };
  const out = { frames: rec.frames, parts, qa, metronome, ctx, errors: [...qa.errors], consoleErrors, randoms };
  // the slot's teardown (its timers, listeners and every GL object freed) is not frame 600's: its calls are kept apart
  // and not recorded, so a split that frees in another order still matches every frame it drew
  rec.aside(() => qa.dispose());
  return out;
  } finally { rec.release(); restore(); }   // out.frames is the caller's now, and goes when the caller lets go (#661)
}

// ---------------------------------------------------------------- frame schedules (the hitch, #523)
// frame i's time in ms, i from 1; each call of a factory starts its own deterministic sequence. Used by the hitch tests
// and tools/flow-lab-steps.mjs:
//   60      exactly 1000/60 (the frozen records' frames)
//   wobble  60 Hz vsync times with a seeded wobble (σ 0.02 ms), rounded to 0.1 ms as Chrome reports rAF times: the
//           intervals are 16.6 / 16.7 / 16.8, as measured on the Mac (the replay)
//   jitter  a harsh wobble, N(0, 1.5 ms) around 16.67, clamped to 8..25 ms
//   drop    60 Hz with one missed vsync (33.3 ms) every 47 frames
//   59.94   1000/59.94 every frame (an NTSC-rate output)
//   replay  the rAF intervals recorded in headless Chrome on the Mac, cycled (fixtures/flow-lab-mac-intervals.json)
function lcg(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const gauss = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const REPLAY = JSON.parse(fs.readFileSync(new URL('fixtures/flow-lab-mac-intervals.json', import.meta.url), 'utf8')).intervals;
export const SCHEDULES = {
  60: () => () => 1000 / 60,
  wobble: () => {
    const r = lcg(7), at = k => Math.round((k * 1000 / 60 + 0.02 * gauss(r)) * 10) / 10;
    let k = 0, prev = at(0);
    return () => { const t = at(++k), d = t - prev; prev = t; return d; };
  },
  jitter: () => { const r = lcg(7); return () => Math.min(25, Math.max(8, 1000 / 60 + 1.5 * gauss(r))); },
  drop: () => i => (i % 47 === 0 ? 2000 / 60 : 1000 / 60),
  59.94: () => () => 1000 / 59.94,
  replay: () => i => REPLAY[(i - 1) % REPLAY.length],
};

export { runPage, splitModuleScript };
