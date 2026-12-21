// The node net of Flow Lab's split (docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, "The proof, zero tolerance", stage 1):
// experiments/13-flow-lab.html as it was at the commit its record names, call for call. Stages 2 to 4 move the page's
// code into modules and change nothing a viewer or a test can see; each stage only runs this test (and the browser
// net, flow-lab-proof-smoke.test.mjs) and must pass it untouched. It lives until stage 5, when Flow Lab moves onto
// the scene host and the port's own frozen records replace it.
//
// The page's own scripts run in node, in one vm context that is the page's window: the stepped time first
// (flow-lab-proof-lib.mjs STEPPER, the same text the browser net injects), then the page's scripts in its order: the
// inline __qa line, panic.js, clock.js, audio-in.js, stored.js (the real files), the module script (its one import,
// 13-flow-lab-set.mjs, is the real module), which appends the flowMain text as a classic script, as in a browser.
// Against stand-ins: a recording WebGL2 (every call with its arguments: uniforms, uploads, read-backs), window,
// document, a 960x540 canvas, localStorage. Then DOMContentLoaded (panic.js's ?capture=1 start: Play is pressed once,
// by its setTimeout, on the first step) and 600 frames at 1000/60 ms on the metronome at 120 BPM, seed 7.
//
// Cases: every recipe (vortex, kh, plume, ink, rocks, curl), one morph (ink -> vortex through the page's own morph,
// started before frame 60, morphBars 4), and the three show-set entries with their exact queries from set.json (on the
// shared clock from a stand-in conductor, the line input from a stand-in BlackHole, as the December host proofs had
// them). Recorded per case (frozen-lib.mjs: hashed at float32): the GL calls of the init and of each frame, the number
// of calls, and the parts: the sorted keys of window.__qa, __qa.strouhal at frame 600, divergenceRMS() and dyeMass()
// at frame 600 as the stand-in returns them (its read-backs are zeros: their real values are the browser net's), with
// the GL calls those two make, and who called Math.random.
//
// Math.random: the page draws its hits' numbers from the recipe's seed (13-flow-lab-set.mjs rngAt); 🎲 alone uses
// Math.random, a button no case presses. clock.js fills its click's noise buffer with Math.random once, when Play
// starts the metronome (heard, never drawn). The test logs every call with its caller, asserts that this is the only
// caller, and records the list; the values it hands out are a fixed sequence so a call can never make a run differ.
//
// Regenerate (a decision that the page's GL changed on purpose; never in stages 1 to 4):
//   FROZEN_RECORD=flow-lab node --test qa/runner/test/frozen-flow-lab.test.mjs
// FROZEN_DUMP=<dir> writes each case's frames as JSON lines, to diff two machines' runs (frozen-lib.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { frozen } from './frozen-lib.mjs';
import { STEPPER, PAGE, FRAMES, MORPH_AT, CASES, ENTRIES } from './flow-lab-proof-lib.mjs';
import * as SET from '../../../experiments/13-flow-lab-set.mjs';

const require = createRequire(import.meta.url);
const EXP = new URL('../../../experiments/', import.meta.url);
const read = f => fs.readFileSync(new URL(f, EXP), 'utf8');
const W = 960, H = 540;
const F = frozen('flow-lab');

// ---------------------------------------------------------------- the page, as written
// its scripts in order (HTML comments out first: the header names <script> tags in prose), and its elements by id
const HTML = read(PAGE).replace(/<!--[\s\S]*?-->/g, '');
function pageScripts() {
  const out = [];
  for (const m of HTML.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    const attrs = m[1], src = /\bsrc="([^"]+)"/.exec(attrs), type = /\btype="([^"]+)"/.exec(attrs), id = /\bid="([^"]+)"/.exec(attrs);
    if (src) out.push({ kind: 'file', file: src[1] });
    else if (!type) out.push({ kind: 'inline', code: m[2] });
    else if (type[1] === 'module') out.push({ kind: 'module', code: m[2] });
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
  const doc = { readyState: 'loading', currentScript: null, fullscreenElement: null, title: '13 · Flow Lab' };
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

// ---------------------------------------------------------------- one run
const flush = () => new Promise(r => setImmediate(r));
async function runPage(query, { morph = null, shared = false } = {}) {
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
    const at = (new Error().stack.split('\n').slice(2).find(l => !/stand-in/.test(l)) || '').trim().replace(/^at /, '').replace(/\(.*experiments\//, '(').replace(/:\d+\)$/, ')');
    if (!randoms.includes(at)) randoms.push(at);
    seq = (seq * 1103515245 + 12345) % 2147483648; return seq / 2147483648;
  };
  runScript('Math.random = function random() { return __random(); };', 'stand-in-random');
  runScript(STEPPER, 'flow-lab-proof-lib.mjs STEPPER');
  const run = code => runScript(code, `experiments/${PAGE}`);
  run.gl = rec.gl;
  const doc = fakeDocument(run);
  sandbox.document = doc;

  // the page's scripts, in its order
  for (const s of SCRIPTS) {
    if (s.kind === 'inline') run(s.code);
    else if (s.kind === 'file') runScript(read(s.file), `experiments/${s.file}`);
    else if (s.kind === 'module') {
      const lines = s.code.trim().split('\n'), imports = lines.filter(l => /^import\s/.test(l));
      assert.deepEqual(imports, ["import * as SET from './13-flow-lab-set.mjs';"], `${PAGE}: the module script's one import`);
      runScript(`(function (SET) {\n${lines.filter(l => !/^import\s/.test(l)).join('\n')}\n})`, `experiments/${PAGE} (module)`)(SET);
    }
  }
  await flush();
  doc.readyState = 'interactive';
  doc.dispatchEvent({ type: 'DOMContentLoaded' });
  await flush();
  assert.ok(ctx.__flowStep.pending, `the frame loop started (${JSON.stringify(ctx.__qa.errors)})`);
  assert.ok(ctx.__capture && ctx.__capture.on, '?capture=1: panic.js\'s capture is on');

  const feed = shared ? conductor(ch, ctx) : null;
  for (let i = 1; i <= FRAMES; i++) {
    if (morph && i === MORPH_AT) run(morph);
    rec.mark();
    ctx.__flowStep.advance();
    if (feed) feed();
    ctx.__flowStep.frame();
    await flush();
  }
  const qa = ctx.__qa;
  assert.equal(ctx.__capture.played, true, 'Play was pressed once, by panic.js');
  const metronome = run('metronome');
  assert.ok(metronome.playing, 'the clock plays');
  const [div, divCalls] = rec.aside(() => qa.divergenceRMS());
  const [mass, massCalls] = rec.aside(() => qa.dyeMass());
  const parts = { qaKeys: Object.keys(qa).sort(), strouhal: qa.strouhal, divergenceRMS: div, divergenceCalls: divCalls, dyeMass: mass, dyeMassCalls: massCalls, randomCallers: randoms };
  const out = { frames: rec.frames, parts, qa, metronome, ctx, errors: [...qa.errors], consoleErrors, randoms };
  qa.dispose();
  return out;
}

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
const ALL = [...CASES, ...ENTRIES.map(name => ({ name: `entry ${name}`, query: entryQuery(name), shared: true }))];
const CLOCK_NOISE = /^Object\.start \(clock\.js:\d+\)$/;   // the metronome's start(): its noise buffer
const seen = {};

for (const c of ALL) {
  test(`Flow Lab net (node): ${c.name}, ${c.query}, ${FRAMES} frames, call for call against the record`, async () => {
    const r = await runPage(c.query, c);
    assert.deepEqual(r.errors, [], 'no errors in __qa.errors');
    assert.deepEqual(r.consoleErrors, [], 'nothing on console.error');
    // Math.random outside a button: only clock.js's noise buffer, when Play starts the metronome (see the header)
    assert.equal(r.randoms.length, 1, `Math.random's callers: ${JSON.stringify(r.randoms)}`);
    assert.match(r.randoms[0], CLOCK_NOISE, 'Math.random called from ' + r.randoms[0]);
    assert.ok(r.frames.slice(1).every(f => f.some(x => x[0] === 'drawArrays')), 'every frame drew');
    assert.equal(r.frames.length, FRAMES + 1);
    if (c.morph) { assert.equal(r.qa.preset, 'vortex', 'the morph arrived'); assert.equal(r.qa.morphing, null); }
    else if (!c.shared) assert.equal(r.qa.preset, /preset=(\w+)/.exec(c.query)[1]);
    if (c.shared) {
      assert.equal(r.metronome.source, 'shared', 'the shared clock'); assert.equal(r.metronome.sharedState.state, 'locked', 'locked to the conductor');
      assert.equal(r.qa.audioIn.source, 'line', 'the line input'); assert.equal(r.qa.audioIn.device.label, 'BlackHole 2ch', '?in=BlackHole picked');
    }
    seen[c.name] = { calls: r.frames.reduce((n, f) => n + f.length, 0), randoms: r.randoms };
    F.check(c.name, r.frames, r.parts);
  });
}

// the net can fail: one GL call changed (one uniform's value in one frame) does not match the record
test('Flow Lab net (node): a changed call fails (red-check)', { skip: F.recording && 'recording' }, async () => {
  const c = CASES.find(x => x.name === 'ink'), r = await runPage(c.query, c);
  const f = r.frames[300], i = f.findIndex(x => x[0] === 'uniform1f');
  f[i] = [...f[i].slice(0, -1), f[i][f[i].length - 1] + 1e-3];
  assert.match(F.mismatch('ink', r.frames, r.parts), /frame 300 differs/);
});

test('Flow Lab net (node): the record', () => {
  F.finish(`experiments/${PAGE} in node against a recording stand-in WebGL2 (frozen-flow-lab.test.mjs): every recipe, a morph and the three show-set entries, ${FRAMES} frames each`);
  console.log(`# Math.random callers: ${JSON.stringify([...new Set(Object.values(seen).flatMap(s => s.randoms))])}`);
});
