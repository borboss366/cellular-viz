// 34 · Octopus in Boots: the maths on experiments/34-octopus-boots-math.mjs (the legs step in pairs and land on the
// beat, the body's bob and the lift under their caps, the bits in turn and never twice in a row, the outfits starting
// from the drawing, the ripple's front, the tentacle curves, the smoke rings), the scene module against a stand-in
// WebGL2 context, and the scene host's contract (bootHost with stand-ins, through the module's HOST).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/34-octopus-boots-math.mjs';
import * as S from '../../../experiments/34-octopus-boots.mjs';
import { createScene, MACROS, TRIGGERS, DETAIL, HOST } from '../../../experiments/34-octopus-boots.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('34-octopus-boots.mjs'), MATH = read('34-octopus-boots-math.mjs');
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ---------------------------------------------------------------- the dance
test('34 dance: the legs step in two pairs, each lifting on the off-beat and landing on the beat; caps hold', () => {
  for (let n = 0; n < 8; n++) {
    const up = [0, 1, 2, 3].filter(l => M.legStep(l, n + 0.5).dy > 0.01);
    assert.equal(up.length, 2, `beat ${n}: two legs up`);
    assert.deepEqual(up, M.PAIRS[(n + 1) % 2], `beat ${n}: the other pair from the last beat`);
    for (const l of up) assert.ok(M.legStep(l, n + 0.999).dy < 0.001, 'down again by the next beat');
  }
  assert.ok(M.legStep(0, 1.0).stomp > 0.99 || M.legStep(1, 1.0).stomp > 0.99, 'a landing on the beat');
  let lift = 0, bob = 0;
  for (let b = 0; b < 8; b += 0.01) for (const g of [1, 3]) for (const k of [0, 1]) {
    for (let l = 0; l < 4; l++) lift = Math.max(lift, M.legStep(l, b, k, g).dy);
    bob = Math.max(bob, -M.bodyPose(b, k, g).dy);
  }
  assert.ok(lift <= M.COMFORT.LIFT_CAP + 1e-9 && lift > 0.05, `lift ${lift}`); assert.ok(bob <= M.COMFORT.BOB_CAP + 1e-9 && bob > 0.02, `bob ${bob}`);
  assert.ok(M.bodyPose(3.0).dy < M.bodyPose(3.5).dy, 'down on the beat');
  assert.ok(M.legStep(0, 0.5, 0.6, 0).dy === 0 && M.bodyPose(0.01, 0.6, 0).dy === 0 && M.bodyPose(0.01, 0.6, 0).sy === 1, 'g 0: no lift, no bob');
  // no beat: the legs only float
  let fl = 0; for (let b = 0; b < 8; b += 0.05) for (let l = 0; l < 4; l++) fl = Math.max(fl, Math.abs(M.legStep(l, b, 0.6, 1, 0).dy));
  assert.ok(fl > 0 && fl <= M.DANCE.FLOAT + 1e-9, `no beat: a float of ${fl}`);
});

test('34 bits: one every 4, 2 or 1 bars by the knob, all five happen, never the same twice in a row; the reach eases in and out', () => {
  assert.deepEqual([0, 0.5, 1].map(M.bitEvery), [16, 8, 4]);
  const seen = new Set();
  for (let n = 0; n < 60; n++) { const a = M.bitOf(3, n); seen.add(a); if (n) assert.notEqual(a, M.bitOf(3, n - 1), `slot ${n}`); }
  assert.equal(seen.size, M.BITS.length);
  const a = M.bitAt(1, 8.0 + 3, 8), b = M.bitAt(1, 8.0 + 7, 8);
  assert.ok(close(a.t, 0.5) && b.t === -1 && a.n === 1, 'a bit lasts 6 beats of the 8, then waving');
  assert.equal(M.bitAt(1, 3, 4).beats, 4);
  assert.equal(M.reachOf(-1), 0); assert.equal(M.reachOf(0), 0); assert.equal(M.reachOf(0.5), 1); assert.ok(close(M.reachOf(1), 0));
  for (const bit of M.BITS) assert.ok(M.ARM_OF[bit] >= 0 && M.ARM_OF[bit] < 4, bit);
});

test('34 outfits: the drawing first, then all the others, round again; the ripple spreads from the head over its beats', () => {
  for (const seed of [1, 2, 9]) {
    const o = M.outfitOrder(seed);
    assert.equal(o[0], 0, 'the drawing first'); assert.deepEqual([...o].sort(), [0, 1, 2, 3, 4, 5]);
    assert.equal(M.outfitOf(seed, 0), 0); assert.equal(M.outfitOf(seed, o.length), 0, 'round again');
    assert.equal(M.outfitOf(seed, 1, 1), M.outfitOf(seed, 2), 'X moves it on');
  }
  assert.equal(M.frontAt(-1), -1); assert.ok(M.frontAt(0) < 0, 'starts inside the head');
  assert.ok(M.frontAt(M.CHANGE_BEATS) >= M.FRONT_MAX, 'past the boots at the end');
  let prev = -1; for (let a = 0; a <= M.CHANGE_BEATS; a += 0.05) { const f = M.frontAt(a); assert.ok(f >= prev); prev = f; }
  assert.ok(M.COMFORT.CHANGE_BEATS >= 4, 'a change is a ripple over beats, never a flash');
});

test('34 tentacles: from root to tip, tapering, the length along them growing; smoke rings rise, grow and fade', () => {
  const t = M.tentacle([0, 0], [0.3, -0.3], 0.05, { amp: 0.01, phase: 0.3 });
  assert.equal(t.length, M.N_PTS); assert.deepEqual([t[0].x, t[0].y], [0, 0]); assert.ok(close(t.at(-1).x, 0.3) && close(t.at(-1).y, -0.3));
  for (let i = 1; i < t.length; i++) { assert.ok(t[i].r < t[i - 1].r); assert.ok(t[i].s > t[i - 1].s); }
  assert.ok(t.at(-1).s >= Math.hypot(0.3, 0.3), 'bent: longer than straight');
  const r = { b: 10, x: 0.9, y: 0.6 };
  assert.equal(M.ringAt(r, 9.9), null); assert.equal(M.ringAt(r, 10 + M.SMOKE_BEATS), null);
  const a = M.ringAt(r, 11), b = M.ringAt(r, 14);
  assert.ok(b.y > a.y && b.r > a.r && b.alpha < a.alpha, 'rises, grows, fades');
});

// ---------------------------------------------------------------- the scene module
function fakeGL() {
  const live = new Set(), calls = {};
  const C = { COMPILE_STATUS: 1, LINK_STATUS: 2, ACTIVE_UNIFORMS: 3, FRAMEBUFFER_COMPLETE: 36053, TEXTURE0: 33984 };
  const gl = new Proxy({}, {
    get(_, k) {
      if (typeof k !== 'string') return undefined;
      if (k in C) return C[k];
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      if (k.startsWith('create')) return () => { const o = { kind: k.slice(6) }; live.add(o); return o; };
      if (k.startsWith('delete')) return o => { if (o) live.delete(o); };
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return (o, p) => (p === C.ACTIVE_UNIFORMS ? 0 : true);
      if (k === 'checkFramebufferStatus') return () => C.FRAMEBUFFER_COMPLETE;
      if (k === 'getExtension') return () => ({});
      if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return () => '';
      return () => { calls[k] = (calls[k] || 0) + 1; };
    },
  });
  return { gl, live, calls };
}
function run(sc, n, { t0 = 0, beats0 = 0, g = 1, w = 1, energy = () => ({ kick: 0, level: 0, bands: {} }), ctl = {}, kicks = true } = {}) {
  for (let f = 0; f < n; f++) {
    const t = t0 + f / 60, beats = beats0 + f / 30, prev = beats0 + (f - 1) / 30;
    const k = f > 0 && Math.floor(beats) > Math.floor(prev) ? [(beats - Math.floor(beats)) * 0.5] : [];
    sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: kicks ? k : [], beatWeight: w, energy: energy(f), controls: { beatGain: g, dance: 0.6, bits: 0.5, outfit: 1, intensity: 1, ...ctl } });
  }
  return sc.qa.metrics;
}

test('34 scene: 64 bars (every bit, the glasses on and off, every outfit by ripple, smoke rings, caps), triggers, g 0, no-beat, dispose frees every GL object', () => {
  const { gl, live, calls } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 960, height: 540, seed: 1 });
  assert.ok(live.size > 0);
  let m = run(sc, 64 * 4 * 30, { beats0: 0.001 });
  assert.equal(calls.drawArrays, 64 * 4 * 30 * 6, 'the scene, 4 downsamples, the final pass');
  for (const b of M.BITS) assert.ok(m.bits[b] > 0, `${b} happened`);
  assert.ok(m.outfits === 3, `a new outfit each section (${m.outfits})`);
  assert.ok(m.maxBob <= M.COMFORT.BOB_CAP && m.maxLift <= M.COMFORT.LIFT_CAP + 1e-9, `caps: bob ${m.maxBob}, lift ${m.maxLift}`);
  // the glasses: each glasses bit swaps them
  const g0 = sc.qa.view.glasses;
  sc.press(1, 0, 1); const before = run(sc, 1, { t0: 600, beats0: 1031 }).bits;
  assert.equal(sc.qa.triggerLog.at(-1).fired, true, 'the next bit, between bits');
  sc.press(1, 0, 2); run(sc, 1, { t0: 600.1, beats0: 1031.5 });
  assert.equal(sc.qa.triggerLog.at(-1).fired, false, 'refused mid-bit');
  const o0 = sc.qa.view.outfit; sc.press(2, 0, 3); run(sc, 30, { t0: 601, beats0: 1032 });
  assert.notEqual(sc.qa.view.outfit, o0, 'X: a quick change'); assert.ok(sc.qa.view.changing, 'by ripple');
  // g 0: no lift, no bob
  const sc2 = createScene(); sc2.init(fakeGL().gl, { width: 960, height: 540, seed: 1 });
  m = run(sc2, 240, { g: 0 });
  assert.equal(m.maxLift, 0); assert.equal(m.maxBob, 0); sc2.dispose();
  // no-beat: the music's kicks are counted, the figure floats
  m = run(sc, 300, { t0: 620, beats0: 1050, w: 0, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }) });
  assert.ok(m.kicksFromEnergy >= 9, `energy kicks ${m.kicksFromEnergy}`);
  sc.dispose();
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  sc.dispose();
  assert.ok(before, 'ran');
  assert.equal(typeof g0, 'boolean');
});

test('34 scene: the smoke bit blows a ring; the glasses go on with one glasses bit and off with the next', () => {
  const { gl } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 960, height: 540, seed: 1 });
  let rings = 0, swaps = 0, last = false;
  for (let f = 0; f < 64 * 4 * 30; f++) {
    const m = run(sc, 1, { t0: f / 60, beats0: f / 30 });
    rings = Math.max(rings, m.rings);
    if (sc.qa.view.glasses !== last) { swaps++; last = sc.qa.view.glasses; }
  }
  assert.ok(rings >= 1, 'a smoke ring'); assert.ok(swaps >= 2, `the glasses on and off again (${swaps} swaps)`);
  sc.dispose();
});

test('34 scene: the knob ends (bits every 16 / 4, a fixed outfit, dance 0) reach the metrics', () => {
  const { gl } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 1920, height: 1080, seed: 3 });
  assert.equal(run(sc, 2, { ctl: { bits: 0 } }).every, 16); assert.equal(run(sc, 2, { ctl: { bits: 1 } }).every, 4);
  let m = run(sc, 2, { ctl: { outfit: 0.4 } }); assert.equal(m.cycling, 0); assert.equal(m.outfitName, 'polka');
  m = run(sc, 2, { ctl: { outfit: 0 } }); assert.equal(m.outfitName, 'drawing');
  assert.equal(run(sc, 2, { ctl: { dance: 0 } }).dance, 0);
  assert.deepEqual(sc.qa.view.render, [960, 540], 'the scene pass at the render scale');
  sc.dispose();
});

test('34 conventions: clock time, seeded, nothing downloaded, loud errors, #85 manifest, its own HOST', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|url\(|\.png|\.jpg/.test(src), `${name}: nothing downloaded`);
  }
  assert.ok(!/sin\(\s*dot/.test(SCENE), 'no sin hash');
  assert.match(SCENE, /checkFramebufferStatus/); assert.match(SCENE, /getShaderInfoLog/); assert.match(SCENE, /EXT_color_buffer_float/);
  assert.deepEqual(MACROS.map(m => m.name), ['dance', 'bits', 'outfit', 'intensity']);
  assert.deepEqual(TRIGGERS.map(t => t.key), ['Z', 'X'], 'not B or ` (panic.js), not W (the stage)');
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']);
  assert.equal(S.intensityOf(0.5), 1);
  assert.equal(checkAdapter(HOST), null); assert.ok(!('34-octopus-boots' in ADAPTERS));
  assert.deepEqual(HOST.knobs, { dance: 2, bits: 3, outfit: 4 }); assert.deepEqual(HOST.drop, [16, 0]); assert.deepEqual(HOST.lanes, ['kick']);
});

// ---------------------------------------------------------------- the scene host's contract
function fakeEl(id, all) {
  const listeners = {};
  const el = { id, tagName: 'DIV', children: [], textContent: '', value: '', className: '', style: {}, classList: { toggle() {}, contains() { return false; } },
    appendChild(c) { el.children.push(c); return c; }, addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); }, click() { for (const f of [...(listeners.click || [])]) f({ target: el }); },
    count: t => (listeners[t] || []).length };
  if (all && id) all.set(id, el);
  return el;
}
function fakeDoc(gl, client = [1920, 1080]) {
  const els = new Map();
  for (const id of ['wrap', 'hud', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut']) fakeEl(id, els);
  const canvas = fakeEl('c', els); canvas.clientWidth = client[0]; canvas.clientHeight = client[1]; canvas.width = 300; canvas.height = 150; canvas.getContext = () => gl;
  const createElement = () => { const e = fakeEl('', null); let id = ''; Object.defineProperty(e, 'id', { get: () => id, set: v => { id = v; if (v) els.set(v, e); } }); return e; };
  return { title: '', documentElement: { style: { props: {}, setProperty(k, v) { this.props[k] = v; } } }, getElementById: id => els.get(id) || null, createElement, els };
}
function fakeWin(search) {
  let T = 1000, id = 0;
  const rafs = new Map(), listeners = {}, calm = [];
  return { performance: { now: () => T }, location: { search }, devicePixelRatio: 1, console: { error() {} },
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); }, removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    count: t => (listeners[t] || []).length, __panic: { calm: r => calm.push(r) }, __panicError() {},
    __qaSectionDrop: (b, S_, d) => { const k = Math.floor(b / S_); return b - k * S_ < d ? k * S_ + d : (k + 1) * S_ + d; },
    tick(dt = 1000 / 60) { T += dt; const fs_ = [...rafs.values()]; rafs.clear(); for (const f of fs_) f(T); }, get pending() { return rafs.size; }, get calm() { return calm; } };
}
async function boot(search) {
  const { gl, live, calls } = fakeGL();
  const win = fakeWin(`?s=34-octopus-boots${search}`), doc = fakeDoc(gl);
  const host = await bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) });
  return { win, doc, host, live, calls };
}

test('34 host: scene.html?s=34-octopus-boots starts through bootHost with its own HOST; __qa rows, knobs, HUD, dispose', async () => {
  const { win, doc, host, live, calls } = await boot('&seed=7');
  assert.ok(!host.failed, String(host.errors)); assert.equal(host.scene, S.default);
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []); assert.deepEqual(win.calm, []); assert.ok(calls.drawArrays > 0);
  assert.equal(doc.title, '34 · Octopus in Boots');
  for (const k of ['octopus', 'comfort', 'beat', 'view', 'metrics', 'macros', 'triggerLog']) assert.ok(k in win.__qa, `__qa.${k}`);
  const q = win.__qa.octopus;
  assert.deepEqual(q.knobs, { beat: 1, dance: 2, bits: 3, outfit: 4 }); assert.equal(q.outfitName, 'drawing'); assert.equal(q.every, 8);
  assert.deepEqual(Object.keys(q.controls), ['dance', 'bits', 'outfit', 'intensity', 'beatGain']);
  assert.match(doc.els.get('hud').textContent, /^34 octopus in boots · bar \d+\/16 · drawing/);
  assert.deepEqual(doc.els.get('triggers').children.map(b => b.textContent), ['Z next bit', 'X change outfit']);
  host.dispose();
  assert.equal(win.pending, 0); assert.equal(win.count('keydown'), 0); assert.equal(live.size, 0);
});

test('34 host: URL knobs and aliases, ?beatGain, no-beat (?qaConfidence=0)', async () => {
  const a = await boot('&dance=1&bits=1&outfit=0.55&beatGain=0');
  assert.deepEqual(a.host.params.macro, [1, 1, 0.55, 0.5]);
  for (let i = 0; i < 3; i++) a.win.tick();
  assert.equal(a.win.__qa.octopus.every, 4); assert.equal(a.win.__qa.octopus.outfitName, 'leopard'); assert.equal(a.win.__qa.beat.g, 0);
  a.host.dispose();
  const n = await boot('&qaConfidence=0');
  for (let i = 0; i < 3; i++) n.win.tick();
  assert.ok(n.win.__qa.octopus.w < 0.05); assert.deepEqual(n.win.__qa.errors, []);
  n.host.dispose();
});
