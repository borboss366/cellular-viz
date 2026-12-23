// Flow Lab on the scene host (docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, stage 5): scene.html?s=13-flow-lab, call for
// call against the old page. 13-flow-lab.html was deleted when Flow Lab moved onto the host; its record is
// fixtures/frozen/flow-lab.json, made from the page at the commit it names (stage 1 of the split) and held by this
// test, against the page itself, through stages 2 to 4 unedited. Per case, the hosted scene must give:
//   - from frame 2 on (flow-lab-proof-lib.mjs FROM_FRAME; the scene host brief's ruling for a port whose page set up in
//     another order), every frame's GL calls with their arguments the same as the page's record, hash for hash, and
//     the same number of calls from there;
//   - the same parts as the page's record: __qa.strouhal at frame 600, divergenceRMS() and dyeMass() with the GL calls
//     they make, and who called Math.random. Not the sorted __qa keys: the host adds rows and the scene adds
//     __qa.flow (PAGE_ONLY_PARTS; the pull request lists them);
//   - and all of its own run (frames 0 and 1 too, its __qa keys) the same as fixtures/frozen/flow-lab-host.json, the
//     hosted scene's own record, made when the comparison above first passed, so a later change to the host's set-up
//     is caught as the December records catch it.
// The cases: every recipe, the morph ink -> vortex, the three show-set entries with their queries from set.json, and
// the old entry's address (?preset= and the knobs, the old page's options: the host's map of old options), which must
// equal the "entry Flow Lab ink" case.
//
// The run is the old net's, with scene.html in place of the page: its scripts in their order in one vm context that is
// the page's window (the stepped time first: flow-lab-proof-lib.mjs STEPPER; then scene.html's inline script,
// panic.js, clock.js, audio-in.js; then its module script, which boots the host), against stand-ins: a recording
// WebGL2 (every call with its arguments), window, document, a 960x540 canvas. The module script runs as a data: module
// whose ./ imports are made absolute, and the host imports the scene through an importer that gives each run its own
// copy of 13-flow-lab.mjs (?host-N; frozen-lib.mjs takes the suffix out). Then DOMContentLoaded (panic.js's ?capture=1
// start: Play is pressed once, on the first step) and 600 frames at 1000/60 ms on the metronome at 120 BPM, seed 7.
// The show-set entries on the shared clock from a stand-in conductor and the line input from a stand-in BlackHole.
//
// Math.random: the scene draws its hits' numbers from the recipe's seed (13-flow-lab-set.mjs rngAt); 🎲 alone uses
// Math.random, a trigger no case presses. clock.js fills its click's noise buffer with Math.random once, when Play
// starts the metronome (heard, never drawn). The test logs every call with its caller, asserts that this is the only
// caller, and records the list; the values it hands out are a fixed sequence so a call can never make a run differ.
//
// Regenerate the hosted scene's own record (a decision that the host's or the scene's GL changed on purpose; the
// page's record is never regenerated: the page is gone):
//   FROZEN_RECORD=flow-lab-host node --test qa/runner/test/frozen-flow-lab.test.mjs
// FROZEN_DUMP=<dir> writes each case's frames as JSON lines (frozen-lib.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { frozen, hash } from './frozen-lib.mjs';
import { STEPPER, PAGE, SCENE, FRAMES, MORPH_AT, CASES, ENTRIES, FROM_FRAME } from './flow-lab-proof-lib.mjs';

const require = createRequire(import.meta.url);
const EXP = new URL('../../../experiments/', import.meta.url);
const read = f => fs.readFileSync(new URL(f, EXP), 'utf8');
const W = 960, H = 540;
const F = frozen('flow-lab-host');
// the old page's record: read here, compared from FROM_FRAME, never written
const PAGE_REC = JSON.parse(fs.readFileSync(new URL('fixtures/frozen/flow-lab.json', import.meta.url), 'utf8'));
const PAGE_ONLY_PARTS = ['qaKeys'];
const NODE_RANDOM = Math.random;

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
  const counts = {}, frames = [[]];
  let cur = frames[0];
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
  return { gl, frames, mark() { frames.push(cur = []); },
    aside(f) { const keep = cur, side = []; cur = side; try { return [f(), side]; } finally { cur = keep; } } };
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
    const at = (new Error().stack.split('\n').slice(2).find(l => !/stand-in|node:internal|frozen-flow-lab\.test\.mjs/.test(l)) || '').trim().replace(/^at /, '')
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
  } finally { restore(); }
}

// the module-script reader: each import statement on its own (a bare one before a named one, one over several lines)
test('Flow Lab on the host (node): a module script\'s imports are read one statement at a time', () => {
  const { imports, body } = splitModuleScript([
    '',
    "import './13-flow-lab-a.mjs';",
    "import { x } from './13-flow-lab-b.mjs';",
    '// a comment',
    'import {',
    '  y,',
    '  z as w,',
    "} from \"./13-flow-lab-c.mjs\";",
    "import * as SET from './13-flow-lab-set.mjs';",
    'window.FlowLabSet = SET;',
  ].join('\n'));
  assert.deepEqual(imports.map(i => i.spec), ['./13-flow-lab-a.mjs', './13-flow-lab-b.mjs', './13-flow-lab-c.mjs', './13-flow-lab-set.mjs']);
  assert.deepEqual(imports.map(i => i.text.split('\n').length), [1, 1, 4, 1]);
  assert.equal(body.trim(), 'window.FlowLabSet = SET;');
});

// ---------------------------------------------------------------- the cases
const SetLib = require('../../../experiments/set.js');
const SETJSON = JSON.parse(read('set.json'));
const entryQuery = name => {
  const e = SETJSON.scenes.find(s => s.name === name);
  assert.ok(e, `set.json has "${name}"`);
  assert.equal(e.page, PAGE, `"${name}" opens ${PAGE}`);
  const url = SetLib.buildUrl(SETJSON, e);
  return url.slice(url.indexOf('?'));
};
// the old entry, as set.json had it before the port (an old set file, an old copy of set.json): set.js opens the page
// that moved as the hosted scene with its query as it is (SetLib.MOVED), and the scene reads ?preset= as the recipe
// (13-flow-lab.mjs OLD_OPTIONS) and the knobs as the page did
const OLD_ENTRY = { name: 'Flow Lab ink', page: '13-flow-lab.html', query: { preset: 'ink', curlKnob: '2', fadeKnob: '3', windKnob: '4' } };
const oldQuery = (() => {
  const url = SetLib.buildUrl(SETJSON, OLD_ENTRY);
  assert.ok(url.startsWith(`${PAGE}?`), `the old line opens ${PAGE}: ${url}`);
  return url.slice(url.indexOf('?'));
})();
const ALL = [...CASES, ...ENTRIES.map(name => ({ name: `entry ${name}`, query: entryQuery(name), shared: true })),
  { name: 'old entry Flow Lab ink', query: oldQuery, shared: true, same: 'entry Flow Lab ink' }];
const CLOCK_NOISE = /^Object\.start \(clock\.js:\d+\)$/;   // the metronome's start(): its noise buffer
const seen = {}, runs = {};

// the hosted run against the old page's record of the same case: every frame from FROM_FRAME, the calls from there, the
// parts but PAGE_ONLY_PARTS. Returns the first frame of the run that differs (for the red-check), or -1
function againstPage(name, frames, parts) {
  const w = PAGE_REC.cases[name];
  assert.ok(w, `the old page's record has the case "${name}"`);
  assert.equal(frames.length, w.frames.length, `"${name}": as many frames as the page's record`);
  const got = frames.map(hash);
  for (let i = FROM_FRAME; i < got.length; i++) if (got[i] !== w.frames[i]) return i;
  for (const k of Object.keys(w.parts)) if (!PAGE_ONLY_PARTS.includes(k)) assert.equal(hash(parts[k]), w.parts[k], `"${name}": ${k} differs from the old page's record`);
  return -1;
}
const framesSame = {};
// The cases on vortex's sim clock (BPM/120/fNat, not 1): since the hitch's fix (#523, the user's ruling of 23 Dec) their
// steps are sized to the frame, 0.83 x dtSim at 120 BPM where the old page took whole ones, so they left the old page's
// record. They are held to the hosted scene's own record alone, and must differ from the page's (the red-check that the
// fix reached them); the morph to vortex draws the page's frames until it lands (MORPH_AT + 4 bars of 120 frames).
const LEFT_PAGE = { 'vortex': FROM_FRAME, 'entry Flow Lab vortex': FROM_FRAME, 'morph ink->vortex': MORPH_AT + 4 * 120 };
const leftPage = {};

for (const c of ALL) {
  test(`Flow Lab on the host (node): ${c.name}, ${c.query}, ${FRAMES} frames, ${c.name in LEFT_PAGE ? `its own record; off the old page's from frame ${LEFT_PAGE[c.name]} (#523)` : `call for call against the old page from frame ${FROM_FRAME}`}`, async () => {
    const r = await runPage(c.query, c);
    assert.deepEqual(r.errors, [], 'no errors in __qa.errors');
    assert.deepEqual(r.consoleErrors, [], 'nothing on console.error');
    // Math.random outside a button: only clock.js's noise buffer, when Play starts the metronome (see the header)
    assert.equal(r.randoms.length, 1, `Math.random's callers: ${JSON.stringify(r.randoms)}`);
    assert.match(r.randoms[0], CLOCK_NOISE, 'Math.random called from ' + r.randoms[0]);
    assert.ok(r.frames.slice(1).every(f => f.some(x => x[0] === 'drawArrays')), 'every frame drew');
    assert.equal(r.frames.length, FRAMES + 1);
    if (c.morph) { assert.equal(r.qa.preset, 'vortex', 'the morph arrived'); assert.equal(r.qa.morphing, null); }
    else assert.equal(r.qa.preset, /(?:recipe|preset)=(\w+)/.exec(c.query)[1], 'the recipe');
    if (c.shared) {
      assert.equal(r.metronome.source, 'shared', 'the shared clock'); assert.equal(r.metronome.sharedState.state, 'locked', 'locked to the conductor');
      assert.equal(r.qa.audioIn.source, 'line', 'the line input'); assert.equal(r.qa.audioIn.device.label, 'BlackHole 2ch', '?in=BlackHole picked');
    }
    const name = c.same || c.name, at = againstPage(name, r.frames, r.parts);
    if (c.name in LEFT_PAGE) {
      assert.ok(at >= LEFT_PAGE[c.name], `"${c.name}": differs from the old page's record from frame ${LEFT_PAGE[c.name]} on, not before (frame ${at})`);
      leftPage[c.name] = at;
    } else {
      assert.equal(at, -1, `"${c.name}": frame ${at} differs from the old page's record of "${name}" (from frame ${FROM_FRAME}, recorded at ${PAGE_REC.recordedAt.slice(0, 7)})`);
      const from = f => f.slice(FROM_FRAME).reduce((n, x) => n + x.length, 0);
      framesSame[c.name] = { calls: from(r.frames), frames: r.frames.length - FROM_FRAME, early: [0, 1].map(i => hash(r.frames[i]) === PAGE_REC.cases[name].frames[i]) };
    }
    seen[c.name] = { calls: r.frames.reduce((n, f) => n + f.length, 0), randoms: r.randoms };
    runs[c.name] = { frames: r.frames.map(hash), parts: Object.fromEntries(Object.entries(r.parts).map(([k, v]) => [k, hash(v)])) };
    F.check(c.name, r.frames, r.parts);
  });
}

// stage 6 (the controls): every range at exactly its middle is today's look, not only untouched. Each show-set entry
// with all nine of its ranges set to 0.5 (?qaControls, QA's stand-in held values) draws its untouched run, call for call
// from frame 0, and the old page's record from frame 2. The red-check: one range 1e-6 off its middle does not.
const MIDDLE = ['energy', 'fade', 'curl', 'wind', 'size', 'colour', 'thick', 'exposure', 'speed'];
const qaControls = (v, over = {}) => `&qaControls=${MIDDLE.map(n => `${n}:${over[n] ?? v}`).join(',')}`;
for (const name of ENTRIES) {
  test(`Flow Lab on the host (node): entry ${name} with every range at its middle (0.5) is the entry untouched`, { skip: F.recording && 'recording' }, async () => {
    const c = ALL.find(x => x.name === `entry ${name}`), r = await runPage(c.query + qaControls(0.5), c);
    assert.deepEqual(Object.values(r.qa.flow.values), MIDDLE.map(() => 0.5), 'every range held at 0.5');
    const want = runs[c.name];
    assert.ok(want, `"${c.name}" ran first`);
    const got = r.frames.map(hash), at = got.findIndex((h, i) => h !== want.frames[i]);
    assert.equal(at, -1, `"${name}" at the middle: frame ${at} differs from the entry untouched`);
    for (const k of Object.keys(want.parts)) assert.equal(hash(r.parts[k]), want.parts[k], `"${name}" at the middle: ${k}`);
    if (!(c.name in LEFT_PAGE)) assert.equal(againstPage(c.name, r.frames, r.parts), -1, 'and the old page\'s record from frame 2');
  });
}
test('Flow Lab on the host (node): a range 1e-6 off its middle is not today\'s look (red-check)', { skip: F.recording && 'recording' }, async () => {
  const c = ALL.find(x => x.name === 'entry Flow Lab ink');
  const r = await runPage(c.query + qaControls(0.5, { fade: 0.5 + 1e-6 }), c);
  assert.match(F.mismatch(c.name, r.frames, r.parts), /differs/, 'fade at 0.5 + 1e-6');
});

// the net can fail: one GL call changed (one uniform's value in one frame) does not match the record
test('Flow Lab on the host (node): a changed call fails (red-check)', { skip: F.recording && 'recording' }, async () => {
  const c = CASES.find(x => x.name === 'ink'), r = await runPage(c.query, c);
  const f = r.frames[300], i = f.findIndex(x => x[0] === 'uniform1f');
  f[i] = [...f[i].slice(0, -1), f[i][f[i].length - 1] + 1e-3];
  assert.match(F.mismatch('ink', r.frames, r.parts), /frame 300 differs/);
  assert.equal(againstPage('ink', r.frames, r.parts), 300, "and the old page's record says frame 300");
});

// the net can fail: a module of the page that calls Math.random at its top level (node's realm, not the vm's) is caught
test('Flow Lab on the host (node): a stray Math.random in a module is caught (red-check)', { skip: F.recording && 'recording' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-lab-random-')), file = path.join(dir, 'stray-random.mjs');
  try {
    fs.writeFileSync(file, 'export const r = Math.random();\n');
    const c = CASES.find(x => x.name === 'curl'), r = await runPage(c.query, { ...c, extraModule: pathToFileURL(file).href });
    assert.ok(r.randoms.some(at => /stray-random\.mjs:1$/.test(at)), `the stray call is logged: ${JSON.stringify(r.randoms)}`);
    assert.notEqual(r.randoms.length, 1, 'so the case\'s own check (one caller, clock.js\'s noise) fails');
    assert.equal(Math.random, NODE_RANDOM, 'node\'s Math.random is put back after the run');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------- the hitch (#523)
// The sim must move forward by each frame's time x its clock's rate, on every frame, at every tempo. Before the fix
// (#523, the stage 5 line of docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md) it took whole steps of dtSim on a clock at
// rate BPM/120 (vortex: / fNat), so at 60 Hz a frame froze (0 steps) or jumped (2) 60 x |rate - round(rate)| times a
// second: vortex 10 a second at 120 BPM, ink 2 at 124, every frame at 174. The cases: the vortex (Strouhal) clock and
// a plain one, the tempos of an evening at 60 Hz; uneven frames (a wobble and a missed vsync); speed at its top, where
// no step may pass 2 x dtSim (13-flow-lab-set.mjs STEPS.MAX_H) and the frame takes two.
const HITCH = { BPMS: [100, 120, 124, 128, 140, 174], FRAMES: 150, WARM: 30, TOL: 1e-9 };
const clockRate = fl => (fl.st.cur.forces.some(f => f.U === 'strouhal') ? 1 / fl.settings.fNat / fl.st.C.kU : 1) * fl.settings.bpm / 120;
async function hitchRows(recipe, bpm, { frameMs = null, extra = '' } = {}) {
  const rows = [];
  let last = null;
  await runPage(`?s=${SCENE}&capture=1&seed=7&recipe=${recipe}&bpm=${bpm}${extra}`, { frames: HITCH.FRAMES, frameMs,
    trace: (qa, i) => {
      const T = qa.flow.settings, ms = frameMs ? frameMs(i) : 1000 / 60, dt = Math.min(1 / 30, Math.max(1 / 240, ms / 1000));
      if (last !== null && i > HITCH.WARM) rows.push({ i, steps: qa.stepsLast, advance: qa.simTime - last, want: dt * clockRate(qa.flow) * qa.flow.st.C.P, dtSim: T.dtSim, P: qa.flow.st.C.P });
      last = qa.simTime;
    } });
  assert.ok(rows.length > 100, `${recipe} ${bpm}: the frames ran`);
  return rows;
}
const off = r => Math.abs(r.advance / r.want - 1);
function assertSmooth(rows, what, steps) {
  const bad = rows.filter(r => off(r) > HITCH.TOL);
  assert.equal(bad.length, 0, `${what}: ${bad.length} of ${rows.length} frames move the sim by other than their time x the rate (first: frame ${bad[0] && bad[0].i}, ${bad[0] && bad[0].steps} steps, ${bad[0] && (bad[0].advance / bad[0].want).toFixed(3)} x)`);
  if (steps) assert.deepEqual([...new Set(rows.map(r => r.steps))], [steps], `${what}: ${steps} step(s) every frame`);
}
for (const recipe of ['vortex', 'ink']) {
  test(`Flow Lab on the host (node): the hitch, ${recipe} at ${HITCH.BPMS.join(', ')} BPM, 60 Hz: one step every frame, each frame moves the sim by its time x the rate`, async () => {
    for (const bpm of HITCH.BPMS) assertSmooth(await hitchRows(recipe, bpm), `${recipe} ${bpm} BPM`, 1);
  });
}
test('Flow Lab on the host (node): the hitch, uneven frames (a wobble of +-2 ms, a missed vsync every 47 frames), kh at 128 BPM', async () => {
  const ms = i => (i % 47 === 0 ? 2000 / 60 : 1000 / 60 + 2 * Math.sin(i * 2.4));
  assertSmooth(await hitchRows('kh', 128, { frameMs: ms }), 'kh 128 BPM, uneven');
});
test('Flow Lab on the host (node): the hitch, speed at its top at 140 BPM: two steps a frame, none past 2 x dtSim', async () => {
  const rows = await hitchRows('ink', 140, { extra: '&qaControls=speed:1' });
  assert.ok(rows.every(r => r.P === 2), 'speed at its top: P = 2');
  assertSmooth(rows, 'ink 140 BPM, speed 1', 2);
  for (const r of rows) assert.ok(r.advance / r.steps <= 2 * r.dtSim * (1 + HITCH.TOL), `frame ${r.i}: a step of ${(r.advance / r.steps / r.dtSim).toFixed(3)} x dtSim`);
});

test('Flow Lab on the host (node): the records', () => {
  F.finish(`experiments/${PAGE}?s=${SCENE} in node against a recording stand-in WebGL2 (frozen-flow-lab.test.mjs): every recipe, a morph, the three show-set entries and the old entry's address, ${FRAMES} frames each`);
  const all = Object.values(framesSame);
  console.log(`# against the old page's record (${PAGE_REC.recordedAt.slice(0, 7)}): ${all.length} cases, frames ${FROM_FRAME}-${FRAMES} identical, ${all.reduce((n, x) => n + x.calls, 0)} GL calls; frames 0 / 1 identical too: ${JSON.stringify(Object.fromEntries(Object.entries(framesSame).map(([k, v]) => [k, v.early])))}`);
  console.log(`# left the old page's record (the hitch, #523), first frame that differs: ${JSON.stringify(leftPage)}`);
  console.log(`# Math.random callers: ${JSON.stringify([...new Set(Object.values(seen).flatMap(s => s.randoms))])}`);
});
