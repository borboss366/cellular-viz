// Runs 24 Paint Pour's page (experiments/24-paint-pour.html, its inline scripts and its module script) in node against a
// recording stand-in WebGL2 context, for the bleed's same-picture proof (bleed24-proof.test.mjs; the brief's "frames
// identical to today's", in the host proofs' style: host-proof-neon.test.mjs). A stand-in window, document, canvas and
// AudioContext, the real clock.js and audio-in.js, one stepped performance.now() and a requestAnimationFrame the caller
// drives; the canvas at 960x540, dpr 1. Not a test file itself (no .test.mjs): the proof and the one-off run against
// main's copies both import it. dir: the folder holding the page and its modules (a file: URL ending in /).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { stripBleed } from '../../../experiments/24-bleed.mjs';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');

export const T0 = 1000, DT = 1000 / 60, BPM = 120, BAR_MS = 4 * 60000 / BPM, W = 960, H = 540;
// the bleed's uniforms (24-paint-pour.mjs, between the bleed marks): what "normalised" leaves out of a stream
export const NEW_UNIFORMS = ['uBaseBlur', 'uShake', 'uShakeK', 'uBleedOn', 'uBleedPx', 'uBaseBleed'];

function makeTime() { const tm = { T: T0 }; tm.performance = { now: () => tm.T, timeOrigin: 0 }; return tm; }
function fakeAudioContext(tm) {
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = extra => ({ connect() {}, disconnect() {}, ...extra });
  const ctx = {
    get currentTime() { return (tm.T - T0) / 1000; }, sampleRate: 48000, outputLatency: 0.02, baseLatency: 0.005, destination: {}, state: 'running',
    resume() {},
    createGain: () => node({ gain: param() }),
    createOscillator: () => node({ frequency: param(), start() {}, stop() {} }),
    createBufferSource: () => node({ buffer: null, start() {}, stop() {} }),
    createBiquadFilter: () => node({ type: '', frequency: { value: 0 } }),
    createBuffer: (ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createAnalyser: () => node({
      fftSize: 2048, smoothingTimeConstant: 0, get frequencyBinCount() { return this.fftSize / 2; },
      getFloatFrequencyData(db) {
        const ct = ctx.currentTime, beat = (ct * BPM / 60) % 1, eighth = (ct * BPM / 30) % 1;
        for (let i = 0; i < db.length; i++) db[i] = i < 12 ? -90 + 70 * Math.exp(-5 * beat) : i > 300 ? -95 + 50 * Math.exp(-10 * eighth) : -100;
      },
      getFloatTimeDomainData(w) { w.fill(0); },
    }),
  };
  return ctx;
}
function makeClock(tm, made) {
  return { ...RealClock, create: o => { const c = RealClock.create({ ...o, audioContext: () => fakeAudioContext(tm), timers: false, pump: true, now: tm.performance.now }); made.push(c); return c; } };
}

const GLC = { COMPILE_STATUS: 0x8b81, LINK_STATUS: 0x8b82, ACTIVE_UNIFORMS: 0x8b86, FRAMEBUFFER_COMPLETE: 0x8cd5, TEXTURE0: 0x84c0, TEXTURE1: 0x84c1, TEXTURE2: 0x84c2,
  TEXTURE_2D: 0x0de1, FRAMEBUFFER: 0x8d40, VERTEX_SHADER: 0x8b31, FRAGMENT_SHADER: 0x8b30, TRIANGLES: 4, RGBA: 0x1908, RGBA8: 0x8058, UNSIGNED_BYTE: 0x1401,
  MAX_TEXTURE_SIZE: 0x0d33, INVALID_INDEX: 0xffffffff, UNIFORM_BUFFER: 0x8a11 };
export function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); }
// every GL call with its arguments in order; objects the context made are named by kind and a number per kind, typed
// arrays copied as plain numbers. normalise: the bleed's own traces left out (its uniforms' lookups and values, the
// active-uniform walk) and each shader source recorded with its bleed code stripped: what is left is what main's page does
export function recordingGL({ normalise = false } = {}) {
  const log = [], ids = new Map(), counts = {}, srcOf = new Map(), progShaders = new Map(), progUniforms = new Map(), newValues = [];
  const made = kind => { const o = { kind, id: (counts[kind] = (counts[kind] || 0) + 1) }; ids.set(o, `${kind}#${o.id}`); return o; };
  const arg = a => {
    if (a && typeof a === 'object' && ids.has(a)) return ids.get(a);
    if (ArrayBuffer.isView(a)) return { [a.constructor.name]: Array.from(a) };
    if (Array.isArray(a)) return a.map(arg);
    if (typeof a === 'string' && a.length > 80) return `<${a.length} chars>`;
    return a;
  };
  const uniformsIn = src => [...src.matchAll(/\buniform\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+([^;{]+);/g)]
    .flatMap(m => m[1].split(',').map(s => s.trim()).map(s => { const a = /^(\w+)\s*(\[[^\]]*\])?$/.exec(s); return a ? a[1] + (a[2] ? '[0]' : '') : s; }));
  const isNew = name => NEW_UNIFORMS.includes(String(name).replace(/\[0\]$/, ''));
  const locName = new Map();
  const own = {
    getShaderParameter: () => true, getProgramParameter: (p, k) => (k === GLC.ACTIVE_UNIFORMS ? (progUniforms.get(p) || []).length : true),
    checkFramebufferStatus: () => GLC.FRAMEBUFFER_COMPLETE, getExtension: name => (name === 'EXT_color_buffer_float' ? {} : null),
    getParameter: k => (k === GLC.MAX_TEXTURE_SIZE ? 16384 : null), getUniformBlockIndex: () => 0,
    getShaderInfoLog: () => '', getProgramInfoLog: () => '',
    attachShader: (p, s) => { (progShaders.get(p) || progShaders.set(p, []).get(p)).push(s); },
    linkProgram: p => { progUniforms.set(p, [...new Set((progShaders.get(p) || []).flatMap(s => uniformsIn(srcOf.get(s) || '')))]); },
    getActiveUniform: (p, i) => ({ name: progUniforms.get(p)[i], size: 1, type: 0 }),
    getUniformLocation: (p, name) => { const o = { kind: 'loc' }; const nm = `${ids.get(p)}.${name}`; ids.set(o, nm); locName.set(o, name); return o; },
  };
  const gl = new Proxy({}, {
    get(_, k) {
      if (typeof k !== 'string') return undefined;
      if (k in GLC) return GLC[k];
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      return (...a) => {
        let ret;
        if (k.startsWith('create')) ret = made(k.slice(6));
        if (k === 'shaderSource') {
          srcOf.set(a[0], a[1]);
          const src = normalise ? stripBleed(a[1]) : a[1];
          log.push([k, arg(a[0]), src.length + ':' + hash(src)]);
          return undefined;
        }
        if (own[k]) ret = own[k](...a);
        if (normalise) {
          if (k === 'getActiveUniform') return ret;
          if (k === 'getUniformLocation' && isNew(a[1])) return ret;
          if (k.startsWith('uniform') && a[0] && locName.has(a[0]) && isNew(locName.get(a[0]))) { newValues.push([locName.get(a[0]), ...a.slice(1).map(arg)]); return ret; }
          if (k === 'getProgramParameter' && a[1] === GLC.ACTIVE_UNIFORMS) { log.push([k, arg(a[0]), a[1], '=>', (progUniforms.get(a[0]) || []).filter(n => !isNew(n)).length]); return ret; }
        }
        log.push([k, ...a.map(arg), ...(ret !== undefined ? ['=>', arg(ret)] : [])]);
        return ret;
      };
    },
  });
  return { gl, log, newValues };
}

function fakeEl(tag, id) {
  const listeners = {};
  const el = {
    tagName: tag.toUpperCase(), id, children: [], textContent: '', value: '', className: '', style: {}, onclick: null, type: '',
    clientWidth: W, clientHeight: H,
    classList: { set: new Set(), toggle(c, on) { if (on) this.set.add(c); else this.set.delete(c); } },
    appendChild(c) { el.children.push(c); return c; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }), setPointerCapture() {},
    click() { const ev = { target: el, preventDefault() {} }; if (el.onclick) el.onclick(ev); for (const f of [...(listeners.click || [])]) f(ev); },
  };
  return el;
}
function fakeDoc(gl) {
  const els = new Map();
  const get = id => { if (!els.has(id)) els.set(id, fakeEl(id === 'c' ? 'canvas' : /^(t\d|play|mute|full|palette|vein|flat|bake)$/.test(id) ? 'button' : /Out$/.test(id) ? 'output' : 'div', id)); return els.get(id); };
  const canvas = get('c');
  canvas.width = 300; canvas.height = 150; canvas.contexts = [];
  canvas.getContext = (kind, opts) => { canvas.contexts.push([kind, opts]); return gl; };
  return { title: '', fullscreenElement: null, documentElement: { style: { setProperty() {} } }, getElementById: get, createElement: tag => fakeEl(tag, ''), els };
}
function fakeWin(tm, search) {
  let id = 0;
  const rafs = new Map(), errors = [];
  return {
    performance: tm.performance, location: { search }, devicePixelRatio: 1, console: { error: e => errors.push(String(e && e.stack || e)), warn() {}, log() {} },
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener() {}, removeEventListener() {},
    __panic: { calm: r => errors.push('calm ' + r) }, __panicError: () => errors.push('panicError'),
    __qaSectionDrop: (b, S, d) => { const k = Math.floor(b / S); return b - k * S < d ? k * S + d : (k + 1) * S + d; },
    tick() { tm.T += DT; const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(tm.T); },
    consoleErrors: errors,
  };
}
const scripts = html => [...html.matchAll(/<script(?: type="module")?>([\s\S]*?)<\/script>/g)].map(m => m[1]);
// the page's module script as a module: its imports made absolute (dir, and a tag so each run loads its own scene
// instance: the default export is one shared instance per module load), its body a function of a page's globals
function pageModule(dir, src, tag) {
  const body = src.replace(/^import (.*) from '\.\/([^']+)';$/gm, (m, what, file) => `import ${what} from ${JSON.stringify(new URL(file, dir).href + '?' + tag)};`);
  const head = [...body.matchAll(/^import .*;$/gm)].map(m => m[0]).join('\n');
  const rest = body.replace(/^import .*;$/gm, '');
  return 'data:text/javascript,' + encodeURIComponent(head + '\nexport function run(window, document, location, performance, requestAnimationFrame, Clock, AudioIn, console) {\n' + rest + '\n}\n');
}

// one run: load, press Play, then `frames` frames. Returns the GL stream (and where each frame starts), the bleed's
// uniform values (normalised runs), __qa's bleed and beat views, the HUD
export async function runPage(dir, query, frames, tag, { normalise = false, each = null } = {}) {
  const tm = makeTime(), clocks = [], { gl, log, newValues } = recordingGL({ normalise });
  const savedPerf = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  Object.defineProperty(globalThis, 'performance', { value: tm.performance, configurable: true, writable: true });
  try {
    const html = fs.readFileSync(new URL('24-paint-pour.html', dir), 'utf8'), S = scripts(html);
    const win = fakeWin(tm, '?' + query), Clock = makeClock(tm, clocks), doc = fakeDoc(gl);
    win.Clock = Clock; win.AudioIn = RealAudioIn;
    new Function('window', S[0])(win);
    const mod = await import(pageModule(dir, S[S.length - 1], tag));
    mod.run(win, doc, win.location, win.performance, f => win.requestAnimationFrame(f), Clock, RealAudioIn, win.console);
    doc.els.get('play').click();
    const marks = [log.length], newMarks = [newValues.length];
    for (let f = 0; f < frames; f++) { win.tick(); marks.push(log.length); newMarks.push(newValues.length); if (each) each(win, f + 1); }
    return { log, marks, newValues, newMarks, errors: win.consoleErrors.concat(win.__qa.errors || []), playing: clocks[0] && clocks[0].playing,
      bleed: win.__qa.bleed, beat: win.__qa.beat, bakes: win.__qa.bakes.length, ops: win.__qa.opLog.length, hud: doc.els.get('hud').textContent, qa: win.__qa };
  } finally {
    if (savedPerf) Object.defineProperty(globalThis, 'performance', savedPerf); else delete globalThis.performance;
  }
}

// the first difference between two values, as a path, or null
export function firstDiff(a, b, path = '') {
  if (Object.is(a, b)) return null;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return { path, a, b };
  if (Array.isArray(a) !== Array.isArray(b)) return { path, a, b };
  if (Array.isArray(a) && a.length !== b.length) return { path: path + '.length', a: a.length, b: b.length };
  for (const k of Object.keys(a)) { if (!(k in b)) return { path: path + '.' + k, a: a[k], b: '<missing>' }; const d = firstDiff(a[k], b[k], path + '.' + k); if (d) return d; }
  for (const k of Object.keys(b)) if (!(k in a)) return { path: path + '.' + k, a: '<missing>', b: b[k] };
  return null;
}
// every call in order identical; null, or where the first difference is (call index, frame)
export function streamDiff(x, y) {
  const n = Math.min(x.log.length, y.log.length);
  for (let i = 0; i < n; i++) {
    const d = firstDiff(x.log[i], y.log[i]);
    if (d) return { call: i, frame: x.marks.filter(m => m <= i).length, ...d, x: JSON.stringify(x.log[i]).slice(0, 240), y: JSON.stringify(y.log[i]).slice(0, 240) };
  }
  if (x.log.length !== y.log.length) return { call: n, path: 'length', a: x.log.length, b: y.log.length };
  const dm = firstDiff(x.marks, y.marks);
  return dm ? { path: 'marks' + dm.path, a: dm.a, b: dm.b } : null;
}
