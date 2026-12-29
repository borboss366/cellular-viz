// 13 · Flow Lab as set scenes (the user, 29 Nov: kh, ink and vortex in the set): the helpers in
// experiments/13-flow-lab-set.mjs (the beat gain, the no-beat mix, the knobs, the seeded hits, the GL tracker), and the
// scene itself on the scene host (scene.html?s=13-flow-lab, since stage 5 of docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md;
// before that the page 13-flow-lab.html ran here), started by scene-host.js's startHost in node against stand-ins (DOM,
// WebGL2, clock, audio-in): g 1 replays the page as it was before the set-scene change (d871b3d) call for call, g 0 and
// 3, the knobs, no-beat mode, no Math.random, capture, errors into the panic path, and ten loads in a slot each freeing
// every GL object and its listeners. Call for call against the page it replaced: frozen-flow-lab.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import * as SET from '../../../experiments/13-flow-lab-set.mjs';
import * as RECIPES from '../../../experiments/13-flow-lab-recipes.mjs';
import * as SHADERS from '../../../experiments/13-flow-lab-shaders.mjs';
import * as ENGINE from '../../../experiments/13-flow-lab-engine.mjs';
import * as MUSIC from '../../../experiments/13-flow-lab-music.mjs';
import { startHost } from '../../../experiments/scene-host.js';

const require = createRequire(import.meta.url);
const Clock = require('../../../experiments/clock.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const HOST_PAGE = read('scene.html'), HELP = read('13-flow-lab-set.mjs'), SCENE_SRC = read('13-flow-lab.mjs');
const BEFORE_REF = 'd871b3d';   // main before the set-scene change: the page as it was (the old page, run in a vm below)
const before = (() => {
  const r = spawnSync('git', ['show', `${BEFORE_REF}:experiments/13-flow-lab.html`], { cwd: new URL('../../../', import.meta.url), encoding: 'utf8' });
  const m = r.status === 0 ? /<script>\n'use strict';([\s\S]*?)<\/script>/.exec(r.stdout) : null;
  return m ? m[1] : null;
})();

// ---------------------------------------------------------------- stand-ins
// WebGL2: create* returns a numbered object, every call goes into a running hash (per frame), uniforms by value
function fakeGL(o = {}) {
  const live = new Set(), calls = {};
  let id = 0, hash = crypto.createHash('sha1'), log = null;
  const C = { COMPILE_STATUS: 35713, LINK_STATUS: 35714, ACTIVE_UNIFORMS: 35718, FRAMEBUFFER_COMPLETE: 36053, FRAMEBUFFER: 36160, TEXTURE0: 33984 };
  const ser = a => a.map(x => (x && typeof x === 'object' ? (ArrayBuffer.isView(x) ? Array.from(x) : x.id ?? x) : x));
  const own = {};
  const gl = new Proxy(own, {
    get(t, k) {
      if (typeof k !== 'string') return undefined;
      if (Object.prototype.hasOwnProperty.call(t, k)) return t[k];
      if (k in C) return C[k];
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      if (k.startsWith('create')) return () => { const ob = { id: ++id, kind: k.slice(6) }; live.add(ob); calls[k] = (calls[k] || 0) + 1; hash.update(k + ob.id); return ob; };
      if (k.startsWith('delete')) return ob => { if (ob) live.delete(ob); calls[k] = (calls[k] || 0) + 1; };
      if (k === 'getShaderParameter') return () => !o.badShader;
      if (k === 'getProgramParameter') return (p, q) => (q === C.ACTIVE_UNIFORMS ? 0 : true);
      if (k === 'checkFramebufferStatus') return () => (o.badFbo ? 0 : C.FRAMEBUFFER_COMPLETE);
      if (k === 'getExtension') return name => (name === 'EXT_disjoint_timer_query_webgl2' ? (o.timer ? { TIME_ELAPSED_EXT: 'TIME_ELAPSED_EXT', GPU_DISJOINT_EXT: 'GPU_DISJOINT_EXT' } : null) : {});
      // o.timer: the timer extension, every query's result there at once; ms(n) and disjoint(n) by query number
      if (o.timer && k === 'getQueryParameter') return (q, what) => (what === 'QUERY_RESULT_AVAILABLE' ? true : o.timer.ms(q.id) * 1e6);
      if (o.timer && k === 'getParameter') return what => (what === 'GPU_DISJOINT_EXT' ? !!(o.timer.disjoint && o.timer.disjoint()) : 0);
      if (o.timer && (k === 'beginQuery' || k === 'endQuery')) return (...a) => { calls[k] = (calls[k] || 0) + 1; if (log) log.push([k, ...ser(a)]); };
      if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return () => 'ERROR: 0:1: stand-in';
      return (...a) => { calls[k] = (calls[k] || 0) + 1; const s = k + JSON.stringify(ser(a)); hash.update(s); if (log) log.push([k, ...ser(a)]); };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return { gl, live, calls, cut() { const h = hash.digest('hex'); hash = crypto.createHash('sha1'); return h; }, startLog() { log = []; return log; } };
}
// the DOM the page touches: elements by id (listeners honour an AbortSignal), buttons it makes, a canvas
function fakeDOM(gl) {
  const listeners = new Set();
  const el = (id, tag = 'div') => {
    const e = { id, tagName: tag.toUpperCase(), textContent: '', value: '', children: [], dataset: {}, onclick: null, clientWidth: 960, clientHeight: 540, width: 300, height: 150,
      classList: { toggle() {}, add() {}, contains: () => false },
      set innerHTML(v) { this.children = []; }, appendChild(c) { this.children.push(c); return c; },
      addEventListener(ev, f, opt) {
        const L = { e, ev, f }; listeners.add(L);
        if (opt && opt.signal) { if (opt.signal.aborted) listeners.delete(L); else opt.signal.addEventListener('abort', () => listeners.delete(L)); }
      },
      removeEventListener(ev, f) { for (const L of listeners) if (L.e === e && L.ev === ev && L.f === f) listeners.delete(L); },
      setPointerCapture() {}, getContext: () => gl };
    return e;
  };
  const ids = new Map();
  const document = { getElementById: id => { if (!ids.has(id)) ids.set(id, el(id, id === 'c' ? 'canvas' : 'div')); return ids.get(id); },
    createElement: tag => el(null, tag), body: el('body'), fullscreenElement: null };
  return { document, listeners, el: id => document.getElementById(id) };
}
// the shared clock as the page reads it (?clock=…): playing or not, its hits, the knobs, clock.js's own beatGain
function fakeClock(o) {
  const bps = 2, knobs = o.knobs || Array(8).fill(null);
  const m = { playing: !!o.playing, ctx: o.playing ? { currentTime: 0 } : null, hits: [], knobs, startCalls: 0, stopCalls: 0,
    read() { const t = this.ctx ? this.ctx.currentTime : 0; return { beats: this.playing ? t * bps : -1, bpm: 120, confidence: 1 }; },
    latency: () => 0, start() { this.startCalls++; this.playing = true; }, stop() { this.stopCalls++; this.playing = false; }, setMuted() {},
    knob: n => (n >= 1 && n <= 8 ? knobs[n - 1] : null), beatGain: n => Clock.beatGain(n >= 1 && n <= 8 ? knobs[n - 1] : null),
    // the next steps' hits up to time t (s): the kick pattern x...x...x...x... with the downbeat at velocity 1, the snare on 2 and 4
    book(t) {
      while ((this.next ?? 0) / 4 / bps <= t + 0.05) {
        const q = this.next ?? 0, time = q / 4 / bps; this.next = q + 1;
        if (q % 4 === 0) this.hits.push({ lane: 'kick', time, vel: q % 16 === 0 ? 1 : 0.7, q });
        if (q % 8 === 4) this.hits.push({ lane: 'snare', time, vel: 0.7, q });
      }
    } };
  return m;
}
// audio-in: this frame's envelopes, the beat weight, the energy (a function of the frame number)
function fakeAudio(o, frameNo) {
  const a = { stopped: 0, bw: { w: o.w ?? 1, forced: o.forced ?? null }, energyF: o.energy || (() => ({ kick: 0, bands: {} })),
    start() { return this; }, stop() { this.stopped++; }, frameStart() {}, due: () => [],
    beatWeight() { return this.bw.w; }, forceConfidence(c) { this.bw.forced = c; return c; },
    get energy() { return this.energyF(frameNo()); },
    read() { const f = frameNo(); return { kick: 0.5 + 0.5 * Math.sin(f * 0.37), snare: 0, hat: 0.25 + 0.25 * Math.cos(f * 0.91), beatWeight: typeof o.wF === 'function' ? o.wF(f) : this.bw.w, energy: this.energyF(f) }; } };
  return a;
}
// one load of the old page (BEFORE_REF's script) in its own context; frames(n) runs n animation frames at 60 fps and
// returns a hash a frame
function loadPage(src, o = {}) {
  const G = fakeGL(o.gl), D = fakeDOM(G.gl), clock = fakeClock(o), calm = [], panicErrors = [];
  let now = 1000, raf = [], rafId = 0, frameNo = 0;
  const audio = fakeAudio(o, () => frameNo);
  const ctx = { console: { log() {}, warn() {}, error() {} }, URLSearchParams, AbortController, JSON, Math, Object, Array, Float32Array, Uint8Array, Number, String, Promise,
    location: { search: o.search || '' }, document: D.document, localStorage: { getItem: () => null, setItem() {} }, navigator: {},
    performance: { now: () => now }, devicePixelRatio: 1,
    requestAnimationFrame: f => { raf.push({ id: ++rafId, f }); return rafId; }, cancelAnimationFrame: id => { raf = raf.filter(r => r.id !== id); },
    setTimeout: () => 0, clearTimeout() {},
    Clock: { create: () => clock, qaEvents: () => [], beatGain: Clock.beatGain },
    AudioIn: { create: () => audio, qa() {} },
    FlowLabSet: SET, FlowLabRecipes: RECIPES, FlowLabShaders: SHADERS, FlowLabEngine: ENGINE, FlowLabMusic: MUSIC, __qa: {}, __panic: { calm: r => calm.push(r) }, __panicError: () => panicErrors.push(now) };
  ctx.window = ctx;
  const winListeners = new Set();
  ctx.addEventListener = (ev, f, opt) => { const L = { ev, f }; winListeners.add(L); if (opt && opt.signal) opt.signal.addEventListener('abort', () => winListeners.delete(L)); };
  vm.createContext(ctx);
  if (o.poisonRandom) vm.runInContext("Math.random = () => { throw new Error('Math.random in what draws or moves'); };", ctx);
  if (o.matchRandom) {   // the page before: Math.random reads the same per-hit stream the new page draws from SET.rngAt
    ctx.__SET = SET;
    vm.runInContext('Math.random = () => __rs();', ctx);
  }
  let threw = null;
  try { vm.runInContext(src, ctx, { filename: '13-flow-lab.html' }); } catch (e) { threw = e; }
  if (o.matchRandom) vm.runInContext('(() => { const orig = onHit; onHit = function (h, eff) { globalThis.__rs = __SET.rngAt(eff.params.seed, h.lane, h.q !== undefined ? h.q : st.idleBeat * 4); return orig(h, eff); }; })();', ctx);
  G.cut();
  const frames = n => {
    const out = [];
    for (let i = 0; i < n; i++) {
      now += 1000 / 60; frameNo++;
      if (clock.ctx) { clock.ctx.currentTime = (now - 1000) / 1000; clock.book(clock.ctx.currentTime); }
      const due = raf; raf = [];
      for (const r of due) r.f(now);
      out.push(G.cut());
    }
    return out;
  };
  const pagehide = () => { for (const L of [...winListeners]) if (L.ev === 'pagehide') L.f({}); };
  return { ctx, G, D, clock, audio, calm, panicErrors, threw, frames, pagehide, get raf() { return raf.length; }, get winListeners() { return winListeners.size; },
    qa: ctx.__qa, run: code => vm.runInContext(code, ctx) };
}
// one load of the hosted scene: startHost with the stand-ins, the scene module imported afresh (one instance per load);
// frames(n) runs n animation frames at 60 fps and returns a hash a frame. The same shape as loadPage.
let loads = 0;
async function load(o = {}) {
  const mod = await import(new URL('../../../experiments/13-flow-lab.mjs', import.meta.url).href + `?load-${++loads}`);
  const G = fakeGL(o.gl), D = fakeDOM(G.gl), clock = fakeClock(o), calm = [], panicErrors = [];
  let now = 1000, raf = [], rafId = 0, frameNo = 0;
  const audio = fakeAudio(o, () => frameNo);
  const winListeners = new Set();
  const win = { console: { log() {}, warn() {}, error() {} }, location: { search: '?s=13-flow-lab' + (o.search || '').replace(/^\?/, '&') },
    performance: { now: () => now }, devicePixelRatio: 1,
    requestAnimationFrame: f => { raf.push({ id: ++rafId, f }); return rafId; }, cancelAnimationFrame: id => { raf = raf.filter(r => r.id !== id); },
    __qa: {}, __panic: { calm: r => calm.push(r) }, __panicError: () => panicErrors.push(now),
    addEventListener: (ev, f, opt) => { const L = { ev, f }; winListeners.add(L); if (opt && opt.signal) opt.signal.addEventListener('abort', () => winListeners.delete(L)); },
    removeEventListener: (ev, f) => { for (const L of winListeners) if (L.ev === ev && L.f === f) winListeners.delete(L); } };
  const Clocks = { create: () => clock, qaEvents: () => [], beatGain: Clock.beatGain }, Audios = { create: () => audio, qa() {} };
  win.Clock = Clocks; win.AudioIn = Audios;
  const host = startHost({ window: win, document: D.document, Clock: Clocks, AudioIn: Audios, name: '13-flow-lab', mod, adapter: mod.HOST, search: win.location.search });
  const threw = host.errors.length ? new Error(host.errors[0]) : null;
  G.cut();
  const random = Math.random;
  const frames = n => {
    const out = [];
    if (o.poisonRandom) Math.random = () => { throw new Error('Math.random in what draws or moves'); };
    try {
      for (let i = 0; i < n; i++) {
        now += 1000 / 60; frameNo++;
        if (clock.ctx) { clock.ctx.currentTime = (now - 1000) / 1000; clock.book(clock.ctx.currentTime); }
        const due = raf; raf = [];
        for (const r of due) r.f(now);
        out.push(G.cut());
      }
    } finally { Math.random = random; }
    return out;
  };
  const pagehide = () => { for (const L of [...winListeners]) if (L.ev === 'pagehide') L.f({}); };
  const wrapListeners = () => [...D.listeners].filter(L => L.e === D.el('wrap')).length;
  return { host, mod, win, G, D, clock, audio, calm, panicErrors, threw, frames, pagehide, wrapListeners, get raf() { return raf.length; }, get winListeners() { return winListeners.size; },
    qa: win.__qa };
}
const uniform = (log, name) => log.filter(c => c[0] === 'uniform1f' && c[1] === undefined).map(c => c[2]);   // stand-in locations are undefined

// ---------------------------------------------------------------- the helpers
test('flowlab13 beat gain: clock.beatGain(?beatKnob), fixed g, terms 0 / 1 / 3 with their caps', () => {
  assert.equal(SET.beatGainOf(null, 1, null), 1);
  assert.equal(SET.beatGainOf({ beatGain: () => null }, 1, null), 1, 'a knob not moved yet: 1');
  assert.equal(SET.beatGainOf({ beatGain: n => Clock.beatGain([0.5][n - 1]) }, 1, null), 1, 'the knob centred: 1');
  assert.equal(SET.beatGainOf({ beatGain: n => Clock.beatGain([1][n - 1]) }, 1, null), 3, 'top: clock.js BEAT_GAIN_MAX');
  assert.equal(SET.beatGainOf({ beatGain: n => Clock.beatGain([0][n - 1]) }, 1, null), 0, 'bottom: 0');
  assert.equal(SET.beatGainOf({ beatGain: () => 2 }, 1, 0.5), 0.5, '?beatGain wins');
  assert.equal(SET.beatGainOf(null, 1, 9), 3, 'clamped to 3 (clampG)');
  assert.equal(SET.BEAT.G_MAX, Clock.BEAT_GAIN_MAX);
  const one = SET.beatTerms(1), zero = SET.beatTerms(0), top = SET.beatTerms(3);
  for (const k of ['pulse', 'kick', 'hat', 'nudge', 'curl', 'splat', 'speed']) {
    assert.equal(one[k], 1, `${k} at g 1`); assert.equal(zero[k], 0, `${k} at g 0`);
    assert.ok(top[k] > 1 && top[k] <= 3, `${k} at g 3: ${top[k]}`);
  }
  assert.deepEqual([top.pulse, top.kick, top.hat, top.nudge, top.curl, top.splat, top.speed], [2, 2, 3, 2, 2, 2, 2], 'the caps');
  assert.equal(SET.beatTerms(NaN).g, 1);
});

test('flowlab13 no-beat: the weight, the envelopes mixed, onsets on the music\'s own kick', () => {
  assert.equal(SET.weightOf(0, false, null), 1, 'before Play: the page\'s own pattern, as before');
  assert.equal(SET.weightOf(0, false, 0), 0, '?qaConfidence=0 before Play: no-beat');
  assert.equal(SET.weightOf(0.3, true, null), 0.3);
  for (const k of [0, 0.25, 0.731, 1]) assert.ok(Object.is(SET.envMix(1, k, 0.9), k), `w 1: exactly the clock's envelope ${k}`);
  assert.equal(SET.envMix(0, 0.8, 0.3), 0.3); assert.ok(Math.abs(SET.envMix(0.5, 0.8, 0.2) - 0.5) < 1e-12);
  assert.equal(SET.envMix(1, undefined, NaN), 0);
  const R = SET.onsetCreate(); const fired = [];
  for (let f = 0; f < 120; f++) if (SET.onset(R, 0.9 * Math.exp(-(f % 30) / 6), f / 60)) fired.push(f);
  assert.deepEqual(fired, [0, 30, 60, 90], 'one onset a rise');
  const S = SET.onsetCreate(); assert.equal(SET.onset(S, 0.9, 0), true); SET.onset(S, 0.1, 0.05); assert.equal(SET.onset(S, 0.9, 0.1), false, 'not twice within 0.2 s');
});

test('flowlab13 knobs: the pick-up an old line\'s controller knob goes through (stage 6: the table of curlKnob, fadeKnob, windKnob is the controls\' own options now)', () => {
  const p = SET.pickupCreate();
  assert.equal(SET.pickup(p, 2, null), null, 'no knob known');
  assert.equal(SET.pickup(p, 2, 0.7), null, 'a knob left by the last scene: nothing');
  assert.equal(SET.pickup(p, 2, 0.71), null, 'within the pick-up');
  assert.equal(SET.pickup(p, 2, 1), 1, 'moved: it takes over');
  assert.equal(SET.pickup(p, 2, 0.7), 0.7, 'and stays live');
  for (const k of ['KNOBS', 'applyKnobs', 'knobNumbers', 'KNOB_DEFAULTS', 'knobValue']) assert.equal(SET[k], undefined, `${k} is gone`);
});

test('flowlab13 seeded: each hit its own stream from seed, lane and quarter-beat; uniform; no Math.random', () => {
  const a = SET.rngAt(1, 'kick', 16), b = SET.rngAt(1, 'kick', 16), xs = Array.from({ length: 8 }, a);
  assert.deepEqual(xs, Array.from({ length: 8 }, b), 'the same hit: the same numbers');
  assert.notDeepEqual(xs, Array.from({ length: 8 }, SET.rngAt(1, 'snare', 16)));
  assert.notDeepEqual(xs, Array.from({ length: 8 }, SET.rngAt(2, 'kick', 16)));
  assert.notDeepEqual(xs, Array.from({ length: 8 }, SET.rngAt(1, 'kick', 20)));
  let s = 0, n = 0, lo = 1, hi = 0;
  for (let q = 0; q < 2000; q++) { const r = SET.rngAt(1, 'kick', q); for (let i = 0; i < 6; i++) { const x = r(); s += x; n++; lo = Math.min(lo, x); hi = Math.max(hi, x); } }
  assert.ok(Math.abs(s / n - 0.5) < 0.01 && lo >= 0 && hi < 1 && lo < 0.001 && hi > 0.999, `uniform in [0, 1): mean ${s / n}`);
  assert.ok(!/Math\.random\(|Date\.now\(/.test(HELP), 'the helpers');
  // in the scene only 🎲's handler (a trigger, never pressed by itself in capture) still uses Math.random
  const uses = SCENE_SRC.split('\n').filter(l => /Math\.random/.test(l) && !/^\s*\/\//.test(l));
  assert.ok(uses.length === 2 && uses.every(l => /R\.palette|r = \(a, b\)/.test(l)), uses.join('\n'));
});

test('flowlab13 trackGL: counts what was made and freed; disposeAll frees the rest', () => {
  const G = fakeGL(), T = SET.trackGL(G.gl);
  const t1 = G.gl.createTexture(), t2 = G.gl.createTexture(), f = G.gl.createFramebuffer(), p = G.gl.createProgram();
  G.gl.deleteTexture(t1);
  assert.equal(T.live, 3); assert.equal(G.live.size, 3);
  assert.equal(T.disposeAll(), 0); assert.equal(G.live.size, 0, 'the context freed them');
  assert.deepEqual(T.counts().made, { Texture: 2, Framebuffer: 1, Program: 1, Shader: 0, Buffer: 0, VertexArray: 0, Query: 0, Renderbuffer: 0 });
  void t2; void f; void p;
});

// ---------------------------------------------------------------- the page itself
// vortex left this comparison with the hitch's fix (#523, the user's ruling of 23 Dec): its sim clock runs at
// BPM/120/fNat, and its steps are sized to the frame (0.83 x dtSim at 120 BPM) where the old page took whole ones. It
// must differ (the fix reached it); its record is frozen-flow-lab.test.mjs's host record.
test('flowlab13 page at g 1: kh and ink exactly as before, call for call (before Play and playing); vortex not (#523)', async t => {
  if (!before) { t.skip(`git show ${BEFORE_REF} not available in this checkout`); return; }
  const energy = f => ({ kick: 0.9 * Math.exp(-(f % 23) / 5), bands: { mid: 0.6 * Math.exp(-(f % 17) / 4), air: 0.3 } });   // ignored at w 1
  for (const preset of ['kh', 'ink', 'vortex']) for (const playing of [false, true]) {
    // the audition fixes (1 Dec) are the changes since: with ?srcGain=1 vortex and ?mixFade=0 ink are as before, call for call
    const o = { search: `?preset=${preset}${preset === 'vortex' ? '&srcGain=1' : '&mixFade=0'}`, playing, energy };   // kh, ink: ?mixFade=0
    const A = loadPage(before, { ...o, matchRandom: true }), B = await load(o);
    assert.equal(A.threw, null); assert.equal(B.threw, null);
    const a = A.frames(240), b = B.frames(240);
    const first = a.findIndex((h, i) => h !== b[i]);
    if (preset === 'vortex') assert.notEqual(first, -1, `vortex${playing ? ' playing' : ''}: the steps sized to the frame changed its calls`);
    else assert.equal(first, -1, `${preset}${playing ? ' playing' : ''}: the GL calls differ from frame ${first}`);
    assert.equal(B.qa.beat.g, 1); assert.equal(B.qa.beat.w, 1); assert.equal(B.qa.preset, preset);
    assert.ok(B.clock.hits.length === 0 || B.clock.hits.every(h => h.logged || h.time > B.clock.ctx.currentTime), 'every hit heard');
  }
});

test('flowlab13 page: g 0 turns the beat terms off, g 3 doubles them at their caps', async () => {
  const kickU = async (preset, g) => {
    const P = await load({ search: `?recipe=${preset}&beatGain=${g}`, playing: true });
    P.frames(30); const log = P.G.startLog(); P.frames(120);
    return { P, log };
  };
  // the display's kick: uKick is set right after uDye's sampler, then uHat (the display pass's first two uniform1f).
  // Since 25 Dec the display draws the kick on the obstacles' rims only and draws no hat (uHat is set, unused); the
  // shader text is held by flow-lab-display.test.mjs
  const display = log => { const out = []; for (let i = 0; i < log.length - 2; i++) if (log[i][0] === 'uniform1i' && log[i + 1][0] === 'uniform1f' && log[i + 2][0] === 'uniform1f' && log[i + 3] && log[i + 3][0] === 'uniform1f' && log[i + 4] && log[i + 4][0] === 'uniform1f' && log[i + 5] && log[i + 5][0] === 'bindVertexArray' && log[i - 1] && log[i - 1][0] === 'bindTexture') out.push([log[i + 1][2], log[i + 2][2]]); return out; };
  for (const preset of ['kh', 'ink', 'vortex']) {
    const z = await kickU(preset, 0), one = await kickU(preset, 1), top = await kickU(preset, 3);
    assert.equal(z.P.qa.beat.g, 0); assert.equal(top.P.qa.beat.g, 3);
    const dz = display(z.log), d1 = display(one.log), d3 = display(top.log);
    assert.ok(d1.length >= 100 && dz.length === d1.length && d3.length === d1.length, `${preset}: display passes ${dz.length} ${d1.length}`);
    assert.ok(dz.every(([k, h]) => k === 0 && h === 0), `${preset} g 0: uKick and uHat 0`);
    assert.ok(d1.some(([k]) => k > 0.5), `${preset} g 1: uKick reaches the display`);
    d3.forEach(([k, h], i) => { assert.ok(Math.abs(k - 2 * d1[i][0]) < 1e-12 && Math.abs(h - 3 * d1[i][1]) < 1e-12, `${preset} g 3: uKick ×2 (cap), uHat ×3`); });
  }
  // kh's nudge: the velocity splats' values (uValue) are 0 at g 0 and twice g 1's at g 3
  const nudges = log => log.filter(c => c[0] === 'uniform3fv' && Array.isArray(c[2]) && c[2].length === 3 && c[2][0] === 0 && c[2][2] === 0).map(c => c[2][1]);
  const n0 = nudges((await kickU('kh', 0)).log), n1 = nudges((await kickU('kh', 1)).log), n3 = nudges((await kickU('kh', 3)).log);
  assert.ok(n1.length >= 16 && n1.some(v => Math.abs(v) > 1), `kh g 1: nudges ${n1.length}`);
  assert.ok(n0.length === n1.length && n0.every(v => v === 0), 'kh g 0: no nudge');
  n3.forEach((v, i) => assert.ok(Math.abs(v - 2 * n1[i]) < 1e-9, 'kh g 3: the nudge ×2 (cap)'));
  // __qa.fakeBeatGain overrides the knob, null gives it back
  const P = await load({ search: '?recipe=ink', playing: true, knobs: [1, null, null, null, null, null, null, null] });
  P.frames(2); assert.equal(P.qa.beat.g, 3, 'the knob at the top: g 3');
  P.qa.fakeBeatGain(0); P.frames(2); assert.equal(P.qa.beat.g, 0); assert.equal(P.qa.beat.fake, 0);
  P.qa.fakeBeatGain(null); P.frames(2); assert.equal(P.qa.beat.g, 3);
});

// stage 6: an old line's knobs (no ?map: curlKnob, fadeKnob, windKnob as set.json had them) drive the controls curl
// (swirl), fade and wind through the pick-up, on the new curves (the middle is the recipe's own value)
test('flowlab13 page: an old line\'s knobs drive swirl, fade and wind once moved, the recipe otherwise', async () => {
  const LINES = { kh: ['curl', 'fade'], ink: ['curl', 'fade', 'wind'], vortex: ['curl', 'fade'] };
  const KNOB = { curl: 2, fade: 3, wind: 4 };
  for (const [recipe, names] of Object.entries(LINES)) {
    const knobs = Array(8).fill(null), P = await load({ search: `?recipe=${recipe}&${names.map(n => `${n}Knob=${KNOB[n]}`).join('&')}`, playing: true, knobs });
    P.frames(3);
    const own = { ...P.qa.params }, R = RECIPES.PRESETS[recipe].params;
    assert.deepEqual(P.qa.knobs.filter(k => k.knob).map(k => [k.name, k.knob, k.live]).sort(), names.map(n => [n, KNOB[n], false]).sort(), `${recipe}: the line's knobs`);
    for (const n of names) knobs[KNOB[n] - 1] = 0.5;
    P.frames(3); assert.deepEqual(P.qa.params, own, `${recipe}: a knob as the last scene left it does nothing`);
    for (const end of [1, 0]) {
      for (const n of names) knobs[KNOB[n] - 1] = end;
      P.frames(3);
      const s = 2 * end - 1;
      assert.equal(P.qa.params.curl, Math.min(40, R.curl * Math.pow(3, s)), `${recipe} swirl at ${end}`);
      assert.equal(P.qa.params.dissipation, Math.min(2, R.dissipation * Math.pow(4, s)), `${recipe} fade at ${end}`);
      assert.equal(P.qa.params.mixFade, R.mixFade, `${recipe} fade: the mix fade's own number stays (the pass multiplies it by the dissipation)`);
      if (names.includes('wind')) assert.equal(P.qa.params.wind, R.wind * 2 * end, `${recipe} wind at ${end}`);
    }
    for (const k of ['viscosity', 'splatRadius', 'noiseScale', 'exposure', 'tone']) assert.equal(P.qa.params[k], own[k], `${recipe}: ${k} untouched`);
  }
  const V = await load({ search: '?recipe=vortex&curlKnob=2&fadeKnob=3', playing: true });
  V.frames(1);
  assert.equal(V.qa.knobs.find(k => k.name === 'wind').knob, null, 'an old vortex line puts nothing on knob 4');
  const B = await load({ search: '?recipe=ink&windKnob=8', playing: true, knobs: [null, null, null, null, null, null, null, 0.2] });
  B.frames(2); B.clock.knobs[7] = 0.75; B.frames(2);
  assert.equal(B.qa.params.wind, 60, 'slot B: ?windKnob=8');
});

test('flowlab13 page: no-beat mode, the clock\'s hits fade with the weight and the music\'s onsets take over', async () => {
  const energy = f => ({ kick: 0.9 * Math.exp(-(f % 30) / 6), bands: { mid: 0, air: 0.4 } });
  // w 0: no splat from the clock's hits on ink, the energy's kicks splat instead; the display follows energy.kick
  const P = await load({ search: '?recipe=ink&qaConfidence=0', playing: true, w: 0, energy });
  assert.equal(P.audio.bw.forced, 0, '?qaConfidence=0 reaches audio-in');
  P.frames(10); const log = P.G.startLog(); P.frames(300);
  assert.equal(P.qa.beat.w, 0);
  assert.ok(P.qa.beat.fromEnergy >= 9 && P.qa.beat.fromEnergy <= 11, `energy onsets: ${P.qa.beat.fromEnergy}`);
  const splats = log.filter(c => c[0] === 'uniform3fv' && Array.isArray(c[2]) && c[2].length === 3 && c[2][2] === 0 && (c[2][0] !== 0 || c[2][1] !== 0));
  assert.ok(splats.length >= 9 && splats.length <= 11, `ink's pushes come from the music's kicks only: ${splats.length}`);
  // w 1 with the same energy: none from the energy
  const Q = await load({ search: '?recipe=ink', playing: true, w: 1, energy }); Q.frames(310);
  assert.equal(Q.qa.beat.fromEnergy, 0, 'a confident clock ignores the energy');
  // w halfway: the display's kick is the mix
  const H = await load({ search: '?recipe=vortex', playing: true, w: 0.5, energy }); H.frames(5);
  const b = H.qa.beat; assert.ok(b.w === 0.5 && b.kick > 0, JSON.stringify(b));
});

test('flowlab13 page: seeded, capture holds its recipe, errors go to the panic path', async () => {
  // two loads of each recipe, Math.random poisoned in the page: the same frames
  for (const preset of ['kh', 'ink', 'vortex']) {
    const a = await load({ search: `?recipe=${preset}`, playing: true, poisonRandom: true }), b = await load({ search: `?recipe=${preset}`, playing: true, poisonRandom: true });
    assert.equal(a.threw, null);
    assert.deepEqual(a.frames(200), b.frames(200), `${preset}: reproducible`);
    assert.equal(a.qa.errors.length, 0, `${preset}: no Math.random in what draws or moves: ${a.qa.errors.join('; ')}`);
  }
  // capture: the recipe stays put for a minute of frames (no morph, no 🎲, no switch)
  const C = await load({ search: '?recipe=kh&capture=1&clock=shared&audio=line&in=BlackHole&beatKnob=1', playing: true });
  C.frames(10); const p0 = JSON.stringify(C.qa.recipe); C.frames(3600);
  assert.equal(C.qa.preset, 'kh'); assert.equal(C.qa.morphing, null); assert.equal(JSON.stringify(C.qa.recipe), p0);
  assert.equal(C.qa.errors.length, 0, C.qa.errors.join('; '));
  // scene.html: panic.js before the clock, audio-in and the host (capture, Play by itself), the stage holds the canvas and
  // the HUD (hidden in capture); the host's set-up as the page's was
  const order = ['<script src="panic.js"></script>', '<script src="clock.js"></script>', '<script src="audio-in.js"></script>', "import { bootHost } from './scene-host.js';"].map(x => HOST_PAGE.indexOf(x));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), `script order ${order}`);
  assert.match(HOST_PAGE, /<div id="wrap">\s*<canvas id="c"><\/canvas>\s*<div id="hud">/);
  assert.ok(HOST_PAGE.includes('<button id="play">'), 'panic.js presses #play in capture');
  const HOST_SRC = read('scene-host.js') + read('host/loop.js');
  assert.ok(HOST_SRC.includes("getContext('webgl2', { antialias: false, alpha: false"));
  for (const x of ["source: q('clock') || 'metronome'", "source: q('audio') || 'clock'", '__panicError']) assert.ok(HOST_SRC.includes(x), x);
  for (const x of ['SET.beatGainOf(metronome, SS.beatKnob, SS.beatGain)', 'checkFramebufferStatus', 'getShaderInfoLog', 'getProgramInfoLog']) assert.ok(SCENE_SRC.includes(x) || read('13-flow-lab-engine.mjs').includes(x), x);
  // a shader that does not compile, a framebuffer that is not complete: __qa.errors and calm, not a black frame
  const S = await load({ search: '?recipe=kh', gl: { badShader: true } });
  assert.ok(S.threw && /Shader error/.test(S.threw.message), String(S.threw));
  assert.ok(/Shader error/.test(S.calm[0]) && S.calm.includes('init error'), JSON.stringify(S.calm));
  const F = await load({ search: '?recipe=kh', gl: { badFbo: true } });
  F.frames(3);
  assert.ok(F.calm.some(r => /Framebuffer incomplete/.test(r)), JSON.stringify(F.calm)); assert.ok(F.panicErrors.length >= 3, 'frame errors reported');
});

test('flowlab13 page: ten loads in a slot, each disposed on pagehide: no GL object, frame, listener or clock left', async () => {
  const made = [];
  for (let i = 0; i < 10; i++) {
    const preset = ['kh', 'ink', 'vortex'][i % 3];
    const P = await load({ search: `?recipe=${preset}&clock=shared&capture=1`, playing: true });
    const h = P.frames(60);
    assert.ok(h.length === 60 && P.qa.steps > 0, `${preset}: running`);
    // the scene's own listeners (drag to stir, on the stage) and its pagehide; the host's (its buttons, keys, pagehide)
    assert.ok(P.G.live.size > 10 && P.wrapListeners() === 5 && P.D.listeners.size > 5 && P.raf === 1 && P.winListeners === 3);
    P.pagehide();
    assert.equal(P.G.live.size, 0, `${preset} #${i + 1}: left after dispose: ${[...P.G.live].map(o => o.kind).join(', ')}`);
    assert.equal(P.wrapListeners(), 0, 'the scene\'s listeners removed'); assert.equal(P.clock.stopCalls, 1); assert.equal(P.audio.stopped, 1);
    assert.equal(P.winListeners, 2, 'the scene\'s pagehide listener removed with the rest (the host\'s keydown and pagehide stay)');
    assert.equal(P.qa.disposed, true); assert.equal(P.qa.gl.live, 0);
    const c = P.qa.gl; for (const k of Object.keys(c.made)) assert.equal(c.made[k], c.freed[k], `${k}: made ${c.made[k]}, freed ${c.freed[k]}`);
    made.push(c.made.Texture);
    const draws = P.G.calls.drawArrays; P.frames(5); assert.equal(P.G.calls.drawArrays, draws, 'nothing runs after'); P.qa.dispose();
    assert.equal(P.qa.errors.length, 0, P.qa.errors.join('; '));
    // the slot's frame goes with the page; the host's own dispose (the same as the December scenes') stops the rest
    P.host.dispose();
    assert.equal(P.raf, 0, 'the frame loop stopped'); assert.equal(P.D.listeners.size, 0, 'every listener removed'); assert.equal(P.winListeners, 1, 'the host\'s pagehide listener (it releases held buttons)');
    assert.equal(P.G.live.size, 0, 'nothing made again');
  }
  assert.ok(made.every(n => n === made[0]), `the same objects each load: ${made}`);
});

// ---------------------------------------------------------------- the box's shared gates (#366 hand-over)
test('flowlab13 GPU band and __qa.perf\'s log: the numbers, the tuner\'s steps, append only and bounded', () => {
  assert.deepEqual(SET.GPU_BAND, { RAISE_BELOW: 5, BACK_OFF_ABOVE: 6.5, STEP: 6, BACK: 0.8, FLOOR: 16, CEIL: 32 });
  const B = SET.GPU_BAND;
  assert.ok(B.RAISE_BELOW < B.BACK_OFF_ABOVE && B.BACK_OFF_ABOVE < 7 && B.FLOOR < B.CEIL, 'the band under the gate\'s p95 7 ms');
  assert.ok(B.STEP * 0.17 < B.BACK_OFF_ABOVE - B.RAISE_BELOW, 'a raise (~0.17 ms an iteration) is narrower than the band');
  assert.equal(SET.tuneStep(16, 3), 22); assert.equal(SET.tuneStep(30, 3), 32, 'never over the ceiling'); assert.equal(SET.tuneStep(32, 4.9), 32);
  assert.equal(SET.tuneStep(32, 6.6), 25); assert.equal(SET.tuneStep(18, 20), 16, 'never under the floor');
  assert.equal(SET.tuneStep(25, 5), 25); assert.equal(SET.tuneStep(25, 6.5), 25, 'inside the band: as it is'); assert.equal(SET.tuneStep(25, NaN), 25);

  const L = SET.perfLog('13-flow-lab', 'timer-elapsed (page)', 10, 4), g = L.perf[0].gpuMs;
  assert.ok(Array.isArray(L.perf) && Array.isArray(g)); assert.equal(L.perf[0].module, '13-flow-lab'); assert.equal(L.perf[0].method, 'timer-elapsed (page)');
  assert.equal(g.length, 0); assert.deepEqual(g.slice(0), []);
  for (let i = 0; i < 10; i++) L.push(i);
  assert.equal(g.length, 10); assert.deepEqual(g.slice(7), [7, 8, 9]); assert.deepEqual([...g], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const at = g.length - 3;   // the box takes an index...
  L.push(10);                 // ...past the cap: cut to the newest 4, indices kept
  assert.equal(L.base, 7); assert.equal(g.length, 11); assert.equal(g[6], undefined); assert.equal(g[7], 7); assert.equal(g[10], 10);
  for (let i = 11; i < 40; i++) L.push(i);
  assert.equal(g.length, 40, 'the length counts every value ever pushed');
  for (let i = 0; i < 40; i++) assert.ok(g[i] === undefined || g[i] === i, `index ${i} holds its own value`);
  assert.deepEqual(g.slice(36), [36, 37, 38, 39], 'the newest KEEP always there'); void at;
  assert.ok(SET.PERF_LOG.KEEP / 60.3 > 300 && SET.PERF_LOG.CAP / 60 / 60 > 25, 'KEEP > 60 s at 300 values/s; first cut after > 25 min at 60 fps');
  assert.throws(() => { 'use strict'; g[3] = 1; }, TypeError, 'append only from outside');
  assert.throws(() => { 'use strict'; g.push(1); }, TypeError);
  assert.equal(JSON.stringify(SET.perfLog('m', 'x').perf), '[{"module":"m","method":"x","gpuMs":[]}]');
});

test('flowlab13 page: noDrop and perf at load, every frame timed whole, values appended, the band held', async () => {
  for (const preset of ['kh', 'ink', 'vortex']) {
    const P = await load({ search: `?recipe=${preset}` });   // before any frame or Play
    assert.equal(P.qa.noDrop, true); assert.equal(P.qa.soloOnly, undefined, 'gated like any scene');
    assert.ok(Array.isArray(P.qa.perf) && P.qa.perf.length === 1 && Array.isArray(P.qa.perf[0].gpuMs) && P.qa.perf[0].gpuMs.length === 0);
    assert.deepEqual([P.qa.perf[0].module, P.qa.perf[0].method], ['13-flow-lab', 'timer-elapsed (page)']);
  }
  // no timer: nothing timed, the iterations as before (min(slider, 40))
  const N = await load({ search: '?recipe=kh', playing: true }); N.frames(60);
  assert.equal(N.qa.perf[0].gpuMs.length, 0); assert.equal(N.qa.iters, 40);
  // a timer at 10 ms a frame (over the band), every 7th frame disjoint
  let ms = () => 10, n = 0;
  const T = await load({ search: '?recipe=kh', playing: true, gl: { timer: { ms: () => ms(), disjoint: () => ++n % 7 === 0 } } });
  const g = T.qa.perf[0].gpuMs, log = T.G.startLog();
  T.frames(120);
  assert.equal(T.qa.perf[0].gpuMs, g, 'the same array');
  assert.ok(g.length >= 95 && g.length < 120 && [...g].every(v => v === 10), `timed ${g.length} of 120 frames, disjoint dropped`);
  // the query wraps the whole frame: every draw and blit of a frame lies between its beginQuery and endQuery
  const begins = log.map((c, i) => (c[0] === 'beginQuery' ? i : -1)).filter(i => i >= 0), ends = log.map((c, i) => (c[0] === 'endQuery' ? i : -1)).filter(i => i >= 0);
  assert.ok(begins.length >= 118 && begins.length === ends.length, `${begins.length} queries`);
  const draws = log.map((c, i) => (c[0] === 'drawArrays' || c[0] === 'blitFramebuffer' || c[0] === 'clear' ? i : -1)).filter(i => i >= 0);
  assert.ok(draws.every(i => begins.some((b, k) => b < i && i < ends[k])), 'no draw outside a timed span');
  assert.ok(T.qa.iters === 16, `over the band: down to the floor (${T.qa.iters})`);
  const head = [...g];
  ms = () => 3; T.frames(400);
  assert.deepEqual([...g].slice(0, head.length), head, 'append only: the old values stay at their indices');
  assert.equal(T.qa.iters, 32, 'under the band: up to the ceiling, not past it');
  ms = () => 5.8; const it = T.qa.iters; T.frames(200); assert.equal(T.qa.iters, it, 'inside the band: held');
  // ?adaptive=0: exactly the slider, as before
  const A = await load({ search: '?recipe=kh&adaptive=0', playing: true, gl: { timer: { ms: () => 3 } } }); A.frames(100); assert.equal(A.qa.iters, 120);
});

test('flowlab13 page: kh, ink and vortex recipes unchanged (the look is not part of the gate plumbing, brief FLOW_LAB_KH)', async t => {
  if (!before) { t.skip(`git show ${BEFORE_REF} not available in this checkout`); return; }
  const plain = o => JSON.parse(JSON.stringify(o));   // out of the page's own realm, for deepStrictEqual
  const of = P => { P.frames(2); return plain({ params: P.qa.params, recipe: P.qa.recipe }); };
  // the user's audition fixes (1 Dec) add two params, on purpose: srcGain (vortex 10, the rest 1) and mixFade (ink 5,
  // the rest 0). Everything else
  // in the recipes is as before.
  const AUDITION = { srcGain: { kh: 1, ink: 1, vortex: SET.VORTEX.SRC_GAIN }, mixFade: { kh: SET.MIX.KH, ink: SET.MIX.INK, vortex: 0 } };
  const strip = o => { const c = { ...o }; for (const k of Object.keys(AUDITION)) delete c[k]; return c; };
  for (const p of ['kh', 'ink', 'vortex']) {
    const now = of(await load({ search: `?recipe=${p}` })), old = of(loadPage(before, { search: `?preset=${p}`, matchRandom: true }));
    for (const [k, v] of Object.entries(AUDITION)) { assert.equal(now.params[k], v[p], `${p}: ${k}`); assert.equal(now.recipe.params[k], v[p], `${p}: ${k} in the recipe`); }
    assert.deepEqual(strip(now.params), old.params, `${p}: params as before`);
    // vortex's wake lock 0.15 -> 0.6, on purpose (the user, 24 Dec, #578: steps sized to the frame need the stronger lock)
    let forces = now.recipe.forces;
    if (p === 'vortex') {
      assert.equal(old.recipe.forces[0].lock, 0.15, 'vortex: the old page locks at 0.15'); assert.equal(forces[0].lock, 0.6, 'vortex: the lock 0.6');
      forces = forces.map((f, i) => (i === 0 ? { ...f, lock: old.recipe.forces[0].lock } : f));
    }
    assert.deepEqual({ ...now.recipe, forces, params: strip(now.recipe.params) }, old.recipe, `${p}: the whole recipe as before`);
  }
});

// ---------------------------------------------------------------- the long-run log (?qaLog=N, the audition, 1 Dec)
test('flowlab13 qaLog helpers: frame, dye and velocity stats, the series summed up', () => {
  assert.equal(SET.qaLogEvery('10'), 10); assert.equal(SET.qaLogEvery('0'), 0); assert.equal(SET.qaLogEvery('61'), 0); assert.equal(SET.qaLogEvery(null), 0);
  // two pixels: white and black: luminance 0.5; a pure red pixel is saturation 1, lit; grey 0
  let f = SET.frameStats(new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255]));
  assert.equal(f.lum, 0.5); assert.equal(f.sat, 0); assert.equal(f.lit, 0.5); assert.equal(f.hi, 0.5);
  f = SET.frameStats(new Uint8Array([255, 0, 0, 255])); assert.ok(Math.abs(f.lum - 0.2126) < 1e-9); assert.equal(f.sat, 1);
  // dye: a pure colour is not grey, an even mix is; the share is by amount
  const d = SET.dyeStats(new Float32Array([1, 0, 0, 0, 1, 1, 1, 0]));
  assert.equal(d.dye, 2); assert.equal(d.dyeMax, 3); assert.equal(d.grey, 0.75);
  // velocity: 2 x 1 grid, the wake box over the right cell only
  const v = SET.velStats(new Float32Array([3, 4, 0, 0, 0, -2, 0, 0]), 2, 1, [0.5, 1, 0, 1]);
  assert.equal(v.speed, 3.5); assert.equal(v.wake, 2); assert.equal(SET.velStats(new Float32Array(8), 2, 1, null).wake, null);
  // a series: flat, then falling to half over 10 minutes
  const flat = Array.from({ length: 61 }, (_, i) => ({ t: 10 * (i + 1), lum: 0.2 }));
  let s = SET.seriesStats(flat); assert.deepEqual([s.min, s.max, s.first, s.last, s.drift, s.floor, s.trend], [0.2, 0.2, 0.2, 0.2, 0, 1, 0]);
  const fall = flat.map(e => ({ ...e, lum: 0.2 * (1 - 0.5 * e.t / 610) }));
  s = SET.seriesStats(fall); assert.ok(s.drift < -0.35 && s.trend < -0.4 && s.floor < 0.6, JSON.stringify(s));
  assert.equal(SET.seriesStats([{ t: 1, lum: 1 }]), null); assert.equal(SET.seriesStats(null), null);
  assert.equal(SET.seriesLine([{ t: 1, lum: 0.1234 }, { t: 2 }]), '0.123 -');
});

test('flowlab13 page: ?qaLog=N notes the run every N s; without it nothing is made or read', async () => {
  for (const preset of ['vortex', 'ink']) {
    const P = await load({ search: `?recipe=${preset}&qaLog=1`, playing: true }), log = P.G.startLog();
    P.frames(200);   // 3.3 s at 60 fps: the first frame starts the clock, then one entry a second
    const L = P.qa.qaLog;
    assert.equal(L.length, 3, `${preset}: ${L.length} entries`);
    for (const k of ['t', 'simT', 'stepsPerS', 'fps', 'iters', 'lum', 'sat', 'lit', 'hi', 'dye', 'dyeMax', 'grey', 'speed', 'wake', 'preset']) assert.ok(k in L[0], `${preset}: ${k}`);
    assert.equal(L[0].preset, preset); assert.ok(L[0].fps > 55 && L[0].fps < 65, `fps ${L[0].fps}`);
    assert.equal(L[0].wake === null, preset !== 'vortex', 'the wake box behind the first obstacle only');
    assert.equal(log.filter(c => c[0] === 'readPixels').length, 9, 'three reads an entry: frame, dye, velocity');
    assert.ok(P.qa.qaLogStats('lum') !== undefined); assert.equal(P.qa.qaLogLine('lum').split(' ').length, 3);
    const n = P.qa.gl.live; P.pagehide(); assert.equal(P.G.live.size, 0, `disposed with the log's targets (${n} live before)`);
  }
  const N = await load({ search: '?recipe=vortex', playing: true }), log = N.G.startLog();
  N.frames(200);
  assert.equal(N.qa.qaLog.length, 0); assert.equal(log.filter(c => c[0] === 'readPixels').length, 0, 'no read without ?qaLog');
  assert.equal(N.qa.qaLogStats('lum'), null);
});

test('flowlab13 page: ?srcGain=k scales the steady sources\' dye by k; 1 (the default) is the page as before', async () => {
  const srcCalls = P => { const log = P.G.startLog(); P.frames(30); return log.filter(c => c[0] === 'uniform3fv' && Array.isArray(c[2]) && c[2].length === 72).map(c => c[2]); };
  const A = await load({ search: '?recipe=vortex&srcGain=1', playing: true }), B = await load({ search: '?recipe=vortex&srcGain=2', playing: true });
  const D = await load({ search: '?recipe=vortex', playing: true }); D.frames(1);
  assert.equal(D.qa.params.srcGain, SET.VORTEX.SRC_GAIN, 'vortex\'s own gain'); assert.equal(SET.VORTEX.SRC_GAIN, 10);
  for (const p of ['kh', 'ink']) { const P = await load({ search: `?recipe=${p}`, playing: true }); P.frames(1); assert.equal(P.qa.params.srcGain, 1, `${p}: sources as before`); }
  const a = srcCalls(A), b = srcCalls(B);   // __qa.params is filled by the first frame
  assert.equal(A.qa.params.srcGain, 1); assert.equal(B.qa.params.srcGain, 2);
  assert.ok(a.length > 10 && a.length === b.length, `${a.length} source passes`);
  for (let k = 0; k < a.length; k++) for (let i = 0; i < 72; i++) assert.ok(Math.abs(b[k][i] - 2 * a[k][i]) <= 1e-6 * Math.max(1, Math.abs(a[k][i])), `pass ${k} value ${i}`);
});

// ---------------------------------------------------------------- ink's clean colour (the user's audition, 1 Dec)
test('flowlab13 ink: a grey mix fades 1 + mixFade times as fast, a clean colour as before', () => {
  assert.deepEqual(SET.MIX, { S0: 0.25, S1: 0.5, INK: 5, KH: 12 });
  // kh (2 Dec): orange and blue are complements: their colours fade as before, their even mix 13 x
  const kh = ['#ffb14a', '#4a7dff'].map(h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255));
  for (const c of kh) assert.equal(SET.mixFadeRate(0.05, SET.MIX.KH, c), 0.05, `kh's own colour: ${c}`);
  assert.ok(Math.abs(SET.mixFadeRate(0.05, SET.MIX.KH, kh[0].map((x, i) => x + kh[1][i])) - 0.65) < 1e-9, 'orange + blue: 13 x');
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const ink = ['#ff3d9a', '#29e0c0', '#ffd23f', '#7b5cff'].map(hex);
  for (const c of ink) assert.equal(SET.mixFadeRate(0.12, 5, c), 0.12, `a palette colour fades as before: ${c}`);
  for (const k of [0.3, 1, 2.2]) assert.equal(SET.mixFadeRate(0.12, 5, ink[0].map(x => x * k)), 0.12, 'at any amount');
  const all = ink.reduce((s, c) => s.map((x, i) => x + c[i]), [0, 0, 0]);   // every colour mixed: grey
  assert.ok(Math.abs(SET.mixFadeRate(0.12, 5, all) - 0.72) < 1e-9, 'the full mix: 6 x');
  const pinkTeal = ink[0].map((x, i) => x + ink[1][i]);
  assert.ok(SET.mixFadeRate(0.12, 5, pinkTeal) > 0.6, 'pink and teal cancel to grey');
  assert.equal(SET.mixFadeRate(0.12, 0, all), 0.12, 'mixFade 0: as before');
  assert.ok(Math.abs(SET.mixFadeRate(0.3, 5, all) / SET.mixFadeRate(0.3, 5, ink[0]) - 6) < 1e-9, 'the fade knob scales both');
  const fresh = ink[0].map((x, i) => 1.2 * x + 0.3 * ink[1][i]);   // a new splat over old dye keeps its colour
  assert.equal(SET.mixFadeRate(0.12, 5, fresh), 0.12);
});

test('flowlab13 page: ink and kh use the mix pass (made once, on its first step); vortex never makes it', async () => {
  const programs = P => P.G.calls.createProgram || 0;
  const A = await load({ search: '?recipe=ink', playing: true }), B = await load({ search: '?recipe=ink&mixFade=0', playing: true });
  const p0 = programs(A);
  assert.equal(p0, programs(B), 'the same programs at load');
  A.frames(60); B.frames(60);
  assert.equal(programs(A), p0 + 1, 'ink: one more program, the mix pass'); assert.equal(programs(B), p0, '?mixFade=0: none');
  assert.equal(A.qa.params.mixFade, SET.MIX.INK); assert.equal(B.qa.params.mixFade, 0);
  const log = A.G.startLog(); A.frames(30);
  assert.ok(log.some(c => c[0] === 'uniform1f' && c[2] === SET.MIX.INK), 'uMixFade set on the dye pass');
  const V = await load({ search: '?recipe=vortex', playing: true }), nv = programs(V);
  V.frames(60); assert.equal(programs(V), nv, 'vortex: no mix pass'); assert.equal(V.qa.params.mixFade, 0);
  const K = await load({ search: '?recipe=kh', playing: true }), nk = programs(K), K0 = await load({ search: '?recipe=kh&mixFade=0', playing: true });
  K.frames(60); K0.frames(60);
  assert.equal(programs(K), nk + 1, 'kh: the mix pass'); assert.equal(K.qa.params.mixFade, SET.MIX.KH);
  assert.equal(programs(K0), nk, 'kh ?mixFade=0: none');
  const n = A.qa.gl.live; A.pagehide(); assert.equal(A.G.live.size, 0, `the mix pass freed with the rest (${n} live before)`);
});

// stage 6: a set entry's map through the host (startHost, ?map=fader4.fade): the knobs' steps (relative knobs, the
// host holds the values) reach the scene, the 9th and 10th ranges (exposure on knob6, speed on knob7) too (VIRTUAL 12,
// the user's ruling of 22 Dec); the buttons press splat, clear, palette and the next recipe; the recipe choice morphs
test('flowlab13 page: an entry\'s map: every range from its knob, the 9th and 10th too; the four buttons; the recipe choice', async () => {
  const P = await load({ search: '?recipe=ink&map=fader4.fade', playing: true });
  P.frames(2);
  assert.deepEqual(Object.values(P.qa.flow.values).filter(v => v !== null), [], 'untouched: no value');
  const step = (control, delta) => P.clock.onStep({ type: 'step', slot: 'A', control, steps: 1, delta });
  const own = { ...P.qa.params };
  for (const [control, name] of [['knob1', 'curl'], ['knob2', 'wind'], ['knob3', 'size'], ['knob4', 'colour'], ['knob5', 'thick'], ['knob6', 'exposure'], ['knob7', 'speed']]) {
    assert.ok(step(control, 0.5), `${control} is held by the host`);
    P.frames(1);
    assert.equal(P.qa.flow.values[name], 1, `${control} -> ${name}: at its top`);
  }
  assert.equal(P.qa.params.curl, Math.min(40, own.curl * 3), 'swirl');
  assert.equal(P.qa.params.wind, own.wind * 2, 'wind');
  assert.equal(P.qa.params.exposure, own.exposure + 1, 'exposure, the 9th range');
  assert.equal(P.qa.flow.factors.P, 2, 'speed, the 10th range');
  assert.ok(P.win.__controls, 'the scene publishes its controls');
  assert.deepEqual(P.win.__controls.problems, [], 'and no problem with them');
  // the buttons (the controller's scene page): 1 splat, 2 clear, 3 palette, 4 the next recipe (Z's morph)
  const press = n => { P.clock.onButton({ type: 'button', slot: 'A', n, down: true }); P.clock.onButton({ type: 'button', slot: 'A', n, down: false }); };
  press(1); const withSplat = P.G.startLog(); P.frames(1);
  assert.ok(withSplat.filter(c => c[0] === 'drawArrays').length > 0, 'a frame after the splat button');
  press(2); assert.equal(P.qa.flow.st.clear, 1, 'clear: the dye fades fast');
  P.frames(1); assert.ok(P.qa.flow.factors.clear > 0, 'and the step gets the extra fade');
  press(3); assert.equal(P.qa.flow.palShift, 1, 'palette: the next one');
  press(4); P.frames(1); assert.equal(P.qa.morphing, 'rocks', 'recipe: the next by the morph (Z\'s order: ink -> rocks)');
  // the recipe choice (a map's knob): it morphs to the recipe it lands on
  const C = await load({ search: '?recipe=ink&map=fader4.fade_knob8.recipe', playing: true });
  C.frames(1);
  C.clock.onStep({ type: 'step', slot: 'A', control: 'knob8', steps: 1, delta: 0.5 }); C.frames(1);
  // (the knob starts from the scene's own recipe, ?recipe=ink, the third of six (host/values.js start(), review #569);
  // half a turn up lands in the sixth: curl. From the declared default, vortex, it would have been plume)
  assert.equal(C.qa.morphing, 'curl', 'the knob half a turn up from ink: curl');
});

// the hitch (#523): each frame's steps are sized to its time (13-flow-lab-set.mjs stepPlan)
test('flowlab13 stepPlan: one step of the frame\'s owed time, the fixed step to the bit, none past 2 x dtSim, a full frame always steps, a small excess carried', () => {
  const D = 1 / 60, P = SET.stepPlan;
  // 60 Hz at 120 BPM: exactly dtSim (a frame time a hair off it snaps), nothing carried
  for (const owed of [1 / 60, 0.016666666666666742, 1 / 60 * (1 - 1e-12)]) assert.deepEqual(P(0, owed, D, 1, 2), { n: 1, h: D, acc: 0, dropped: 0 });
  // any tempo of an evening: one step of the owed time (vortex at 100: 0.69 x dtSim; 174 BPM: 1.45 x)
  for (const r of [0.69, 0.828, 1.033, 1.167, 1.45]) { const p = P(0, r * D, D, 1, 2); assert.equal(p.n, 1); assert.ok(Math.abs(p.h - r * D) < 1e-15); assert.equal(p.acc, 0); }
  // a missed vsync at 140 BPM: two steps of 1.167 x dtSim, nothing dropped
  { const p = P(0, 2 * 1.167 * D, D, 1, 2); assert.equal(p.n, 2); assert.ok(Math.abs(p.h - 1.167 * D) < 1e-15); assert.equal(p.dropped, 0); }
  // speed at its top (P = 2): at 120 BPM one step of 2 x dtSim (as today); past it two steps
  assert.deepEqual(P(0, D, D, 2, 2), { n: 1, h: D, acc: 0, dropped: 0 });
  { const p = P(0, 1.167 * D, D, 2, 2); assert.equal(p.n, 2); assert.ok(p.h * 2 <= 2 * D); }
  // more than maxSteps steps of 2 x dtSim owed: the rest is dropped, as before
  { const p = P(0, 6 * D, D, 1, 2); assert.equal(p.n, 2); assert.ok(Math.abs(p.h - 2 * D) < 1e-15); assert.ok(Math.abs(p.dropped - 2 * D) < 1e-15); assert.equal(p.acc, 0); }
  // under half a step on a short frame (a 120 Hz display at 100 BPM): carried to the next frame, which steps it
  { const p = P(0, 0.4 * D, D, 1, 2); assert.deepEqual(p, { n: 0, h: 0, acc: 0.4 * D, dropped: 0 });
    const q = P(p.acc, 0.4 * D, D, 1, 2); assert.equal(q.n, 1); assert.ok(Math.abs(q.h - 0.8 * D) < 1e-15); assert.equal(q.acc, 0); }
  // a full frame (60 Hz) steps whatever it owes, however small (vortex at wind 1: 0.49 at 100 BPM, 0.15 at 30), and a
  // frame that owes nothing (the first) takes no step
  for (const r of [0.49, 0.293, 0.146]) { const p = P(0, r * D, D, 1, 2, true); assert.equal(p.n, 1); assert.ok(Math.abs(p.h - r * D) < 1e-15); assert.equal(p.acc, 0); }
  assert.deepEqual(P(0, 0, D, 1, 2, true), { n: 0, h: 0, acc: 0, dropped: 0 });
  assert.ok(1 / 60 >= SET.STEPS.FULL_DT && 1 / 59.94 >= SET.STEPS.FULL_DT && 1 / 120 < SET.STEPS.FULL_DT, 'full: 60 Hz and slower; 120 Hz is short');
  // speed at its top: a frame a hair over the largest step (Chrome's 16.8 ms at 120 BPM) takes one largest step and
  // carries the hair; a shorter frame pays it
  { const p = P(0, 16.8 / 1000, D, 2, 2, true); assert.equal(p.n, 1); assert.equal(p.h, D); assert.ok(Math.abs(p.acc - (16.8 / 1000 - D)) < 1e-15); assert.equal(p.dropped, 0);
    const q = P(p.acc, 16.5 / 1000, D, 2, 2, true); assert.equal(q.n, 1); assert.ok(Math.abs(q.h - (p.acc + 16.5 / 1000)) < 1e-15); assert.equal(q.acc, 0); }
  // owing more than the slack over it: a second step (as at 174 BPM with speed at its top)
  { const k = 1 + SET.STEPS.SLACK + 0.01, p = P(0, k * D, D, 2, 2, true); assert.equal(p.n, 2); assert.ok(Math.abs(p.h - k * D / 2) < 1e-15); assert.equal(p.acc, 0); }
  // within the slack at maxSteps: carried, not dropped; past it: dropped as before
  { const p = P(0, 2 * 2 * D * (1 + SET.STEPS.SLACK / 2), D, 1, 2, true); assert.equal(p.n, 2); assert.equal(p.h, 2 * D); assert.ok(p.acc > 0); assert.equal(p.dropped, 0); }
});

// stage 7 (#526, with the controls brief's stage 4, #514): the stir gesture on the real scene through the host's inbox.
// A start drops dye at the point (one dye splat there, y up in the fluid); moves push the flow along the drag, one push
// a frame however many moves came; the end stops it; a scene switched away mid-drag has its stroke ended by the host,
// with nothing drawn after. The page's own pointer listener goes into the same inbox.
const splatsAt = (log, x, y) => log.filter(c => c[0] === 'uniform2f' && Math.abs(c[2] - x) < 1e-9 && Math.abs(c[3] - y) < 1e-9).length;
const pushes = log => log.filter(c => c[0] === 'uniform3fv' && Array.isArray(c[2]) && c[2].length === 3 && c[2][2] === 0 && (c[2][0] !== 0 || c[2][1] !== 0));
test('flowlab13 stir: start drops dye, moves push along the drag (one a frame), end stops it', async () => {
  const P = await load({ search: '?recipe=ink&clock=shared&capture=1', playing: true, poisonRandom: true });
  P.frames(5);
  const g = P.win.__gestures, view = () => P.qa.flow.stir;
  assert.deepEqual(g.names, ['stir']); assert.equal(g.label, 'stir');
  let log = P.G.startLog();
  assert.equal(g.event({ phase: 'start', id: 'm', x: 0.25, y: 0.25 }), true);
  P.frames(1);
  assert.equal(splatsAt(log, 0.25, 0.75), 1, 'one dye drop at the start point, y up in the fluid');
  assert.deepEqual({ ...view() }, { active: 1, drops: 1, pushes: 0, ended: 0, dropped: 0, demo: false });
  // three moves in one frame: one push, to the latest point, along the drag (right and up on the picture)
  log = P.G.startLog();
  for (const x of [0.3, 0.35, 0.4]) g.event({ phase: 'move', id: 'm', x, y: 0.2 });
  P.frames(1);
  assert.equal(view().pushes, 1, 'one push a frame');
  assert.equal(splatsAt(log, 0.4, 0.8), 2, 'the push and the dye laid with it, at the latest point');
  const v = pushes(log).map(c => c[2]).filter(a => a[0] > 0);
  assert.ok(v.length >= 1 && v.some(a => a[0] > 0 && a[1] > 0), `pushed right and up: ${JSON.stringify(v)}`);
  P.frames(3); assert.equal(view().pushes, 1, 'no move, no push');
  // the end: the last bit pushed, then nothing
  g.event({ phase: 'end', id: 'm', x: 0.5, y: 0.2 });
  P.frames(1);
  assert.deepEqual({ ...view() }, { active: 0, drops: 1, pushes: 2, ended: 1, dropped: 0, demo: false });
  log = P.G.startLog(); P.frames(5);
  assert.equal(splatsAt(log, 0.5, 0.8), 0, 'nothing after the end');
  assert.equal(g.event({ phase: 'move', id: 'm', x: 0.6, y: 0.2 }), false, 'a move after the end is dropped by the inbox');
  assert.equal(P.qa.errors.length, 0, P.qa.errors.join('; '));
  // the page's own pointer listener on the stage: the same inbox (0..1 across #wrap, 960x540 in the stand-in)
  const wrap = P.D.el('wrap'), fire = (ev, e) => { for (const L of [...P.D.listeners]) if (L.e === wrap && L.ev === ev) L.f(e); };
  const started = P.host.gestures.view.started;
  fire('pointerdown', { pointerId: 1, offsetX: 480, offsetY: 135 }); fire('pointermove', { pointerId: 1, offsetX: 576, offsetY: 135 });
  log = P.G.startLog(); P.frames(1);
  assert.equal(P.host.gestures.view.started, started + 1, 'the page\'s drag went through the host\'s inbox');
  assert.equal(splatsAt(log, 0.5, 0.75), 1, 'its drop at the pointer'); assert.equal(splatsAt(log, 0.6, 0.75), 2, 'its push');
  // review 1: a second pointer while one is held is ignored, so the first one's up still ends its stroke
  fire('pointerdown', { pointerId: 2, button: 0, offsetX: 96, offsetY: 400 }); fire('pointermove', { pointerId: 2, offsetX: 192, offsetY: 400 });
  P.frames(1); assert.equal(P.host.gestures.view.started, started + 1, 'the second pointer started nothing');
  fire('pointerup', { pointerId: 2, offsetX: 192, offsetY: 400 }); P.frames(1);
  assert.equal(view().active, 1, 'the second pointer\'s up does not end the first one\'s stroke');
  fire('pointerup', { pointerId: 1, offsetX: 576, offsetY: 135 }); P.frames(1);
  assert.equal(view().active, 0); assert.equal(P.host.gestures.view.active, 0); assert.equal(P.host.gestures.view.ended, P.host.gestures.view.started);
  // review 1: a button other than the primary starts nothing; a refused pointer capture does not stop the drag
  fire('pointerdown', { pointerId: 3, button: 2, offsetX: 480, offsetY: 270 }); P.frames(1);
  assert.equal(P.host.gestures.view.started, started + 1, 'the right button started nothing');
  wrap.setPointerCapture = () => { throw new Error('InvalidPointerId'); };
  fire('pointerdown', { pointerId: 4, button: 0, offsetX: 480, offsetY: 270 }); P.frames(1);
  assert.equal(view().active, 1, 'the drag started though the capture was refused');
  fire('pointerup', { pointerId: 4, offsetX: 500, offsetY: 270 }); P.frames(1);
  assert.equal(view().active, 0); assert.equal(P.host.gestures.view.active, 0);
  // review 2: a cancel or a lost capture ends the stroke at its last point, whatever numbers the event carries (zeros,
  // none): no push toward the corner, no end dropped by the inbox
  wrap.setPointerCapture = () => {};
  for (const [k, junk] of [['pointercancel', { offsetX: 0, offsetY: 0 }], ['lostpointercapture', {}]]) {
    const ended = P.host.gestures.view.ended, dropped = P.host.gestures.view.dropped;
    fire('pointerdown', { pointerId: 5, button: 0, offsetX: 480, offsetY: 270 }); P.frames(1);
    fire('pointermove', { pointerId: 5, offsetX: 576, offsetY: 270 }); P.frames(1);
    log = P.G.startLog();
    fire(k, { pointerId: 5, ...junk }); P.frames(1);
    assert.equal(P.host.gestures.view.ended, ended + 1, `${k}: the stroke ended`); assert.equal(P.host.gestures.view.dropped, dropped, `${k}: no event dropped`);
    assert.equal(view().active, 0, `${k}: nothing held`);
    assert.equal(log.filter(c => c[0] === 'uniform2f' && c[2] === 0 && c[3] === 1).length, 0, `${k}: no splat at the corner`);
    assert.equal(pushes(log).length, 0, `${k}: no push (the end is where the stroke last was)`);
  }
  assert.equal(P.qa.errors.length, 0, P.qa.errors.join('; '));
  P.pagehide(); P.host.dispose();
});

test('flowlab13 stir: a scene switched away mid-drag gets its end, and nothing is drawn after', async () => {
  for (const away of ['pagehide', 'dispose']) {
    const P = await load({ search: '?recipe=vortex&clock=shared&capture=1', playing: true });
    P.frames(3);
    const g = P.win.__gestures;
    // what the scene's gesture() answered (the host calls it through the scene object)
    const said = [], gesture0 = P.host.scene.gesture;
    P.host.scene.gesture = (name, ev) => { const r = gesture0(name, ev); said.push([ev.phase, r]); return r; };
    g.event({ phase: 'start', id: 7, x: 0.5, y: 0.5 }); P.frames(1); g.event({ phase: 'move', id: 7, x: 0.6, y: 0.5 }); P.frames(1);
    assert.equal(P.host.gestures.view.active, 1); assert.equal(P.qa.flow.stir.active, 1);
    g.event({ phase: 'move', id: 7, x: 0.7, y: 0.5 });   // a move still in the inbox when the scene goes
    const draws = P.G.calls.drawArrays;
    if (away === 'pagehide') P.pagehide(); else P.host.dispose();
    assert.equal(P.host.gestures.view.ended, 1, `${away}: the host ended the stroke`); assert.equal(P.host.gestures.view.active, 0);
    assert.equal(P.qa.flow.stir.active, 0, `${away}: the scene holds no stroke`);
    // review 1: a real end, taken by the scene (on pagehide Flow Lab's own listener disposes before the host's releaseAll)
    assert.deepEqual(said.at(-1), ['end', true], `${away}: the scene took the end: ${JSON.stringify(said)}`);
    assert.equal(P.qa.flow.stir.ended, 1, `${away}: the scene counted the end`); assert.equal(P.qa.disposed, true);
    P.frames(3); assert.equal(P.G.calls.drawArrays, draws, `${away}: nothing drawn after`);
    assert.equal(P.G.live.size, 0, `${away}: every GL object freed`);
    assert.equal(P.qa.errors.length, 0, P.qa.errors.join('; '));
    P.host.dispose();
  }
});

test('flowlab13 stir: ?stirDemo=1 strokes through the host\'s inbox on the beats (from bar 1, one bar on, one off)', async () => {
  const P = await load({ search: '?recipe=kh&clock=shared&capture=1&stirDemo=1', playing: true });
  P.frames(110);   // before bar 1 (120 bpm: 2 s a bar, bar 1 from 2 s on the clock, frame 120)
  assert.equal(P.host.gestures.view.started, 0);
  P.frames(150);   // bar 1 (120 frames) and into bar 2, the rest
  const v = P.qa.flow.stir, h = P.host.gestures.view;
  assert.equal(h.started, 1); assert.equal(h.ended, 1); assert.equal(v.drops, 1); assert.equal(v.ended, 1); assert.equal(v.demo, true);
  assert.ok(v.pushes >= 110 && v.pushes <= 120, `a push a frame through the bar: ${v.pushes}`);
  assert.equal(P.qa.errors.length, 0, P.qa.errors.join('; '));
  P.pagehide(); P.host.dispose();
});
