// 35 · Strawberry Cake: the maths on experiments/35-strawberry-cake-math.mjs (the 80-beat cycle, the cuts changing only
// while the pieces are closed, no piece jumping, the cracks on their beats, the camera's seam, the beat terms
// and their caps, the knobs' ends, the crumbs), the scene module against a stand-in WebGL2 context, and the scene
// host's contract (bootHost with stand-ins, through the module's HOST).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/35-strawberry-cake-math.mjs';
import * as S from '../../../experiments/35-strawberry-cake.mjs';
import { createScene, MACROS, TRIGGERS, DETAIL, HOST } from '../../../experiments/35-strawberry-cake.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('35-strawberry-cake.mjs'), MATH = read('35-strawberry-cake-math.mjs');
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const STEP = 1 / 30;   // a frame at 60 fps and 120 bpm, in beats

// ---------------------------------------------------------------- the cycle
test('35 cycle: 80 beats, whole -> 2 -> 4 -> 8 -> 16 -> whole; the clock\'s beats wrap onto it', () => {
  assert.equal(M.BEATS, 80); assert.equal(M.BARS, 20);
  assert.equal(M.cycleBeat(80), 0); assert.equal(M.cycleBeat(163.5), 3.5); assert.equal(M.cycleBeat(-1), 79);
  assert.deepEqual([0, 30, 40, 55, 75].map(M.stageAt), [2, 2, 4, 8, 16]);
  for (const n of M.STAGES) assert.ok(M.CHOPS.length && Object.keys(M.CUTS).length === 4, `${n}`);
  // before the first stroke the two halves are closed and still (it reads as a whole cake)
  for (let b = 0; b < 15.9; b += 0.05) assert.equal(M.openness(b, 2), 0);
});

test('35 cuts: N changes only while every piece is closed and on the plate', () => {
  let prev = M.stageAt(0);
  for (let b = 0; b < 80; b += 0.01) {
    const n = M.stageAt(b);
    if (n !== prev) {
      for (const [nn, x] of [[prev, b - 0.01], [n, b]]) {
        assert.ok(Math.abs(M.openness(x, nn)) < 1e-3, `stage ${prev} -> ${n} at ${b.toFixed(2)}: open ${M.openness(x, nn)}`);
        for (let k = 0; k < nn; k++) assert.ok(M.bounce(x, nn, k)[0] < 1e-3, `piece ${k} of ${nn} in the air at ${b.toFixed(2)}`);
      }
    }
    prev = n;
  }
  // the loop's seam: 16 pieces closed at beat 80, the halves closed at beat 0
  assert.ok(M.openness(79.99, 16) < 1e-3);
});

test('35 motion: no piece jumps between frames (slide, turn, hop); the squash snaps only on a landing', () => {
  for (const o of [{}, { hopK: M.BEAT.HOP_CAP, sqK: M.BEAT.SQUASH_CAP, spread: M.SPREAD_K.MAX }, { spread: M.SPREAD_K.MIN }]) {
    let p = M.stateAt(0, o), worst = 0, snap = 0;
    for (let b = STEP; b < 80; b += STEP) {
      const s = M.stateAt(b, o);
      if (s.n === p.n) for (let i = 0; i < 4 * s.n; i++) {
        const d = Math.abs(s.pieces[i] - p.pieces[i]);
        if (i % 4 === 3) snap = Math.max(snap, d); else worst = Math.max(worst, d);
      }
      p = s;
    }
    assert.ok(worst < 0.1, `largest move in a frame ${worst} (${JSON.stringify(o)})`);
    assert.ok(snap <= M.SQUASH.MAX - M.SQUASH.MIN, `squash snap ${snap}`);
  }
});

test('35 hops: halves on beats, quarters one a beat, 8ths on eighths, 16ths on sixteenths; each lands on its event', () => {
  for (const [n, step] of [[4, 1], [8, 0.5], [16, 0.25]]) {
    const own = M.EVENTS.filter(e => e.who !== 'all' && e.who.n === n);
    assert.ok(own.length >= n, `${n}: every piece hops`);
    for (let i = 1; i < own.length; i++) assert.ok(close(own[i].b - own[i - 1].b, step) || own[i].b - own[i - 1].b > step, `${n}: ${own[i - 1].b} -> ${own[i].b}`);
    for (const e of own) assert.ok(M.bounce(e.b, n, e.who.k)[0] < 1e-9 && M.bounce(e.b - 0.1, n, e.who.k)[0] > 0, `${n}/${e.who.k} lands at ${e.b}`);
  }
  const [, sy] = M.bounce(5.05, 2, 0); assert.ok(sy < 0.95, 'squashed just after a landing');
});

test('35 cracks: no knife; on each cut beat the seams crack a little more, CRACK by the last, before the drop opens them', () => {
  assert.ok(!('knifeAt' in M), 'no knife');
  for (const [n, beats] of Object.entries(M.CUTS)) {
    const N = +n, before = M.crackOf(beats[0] - 0.1, N), after = M.crackOf(beats[beats.length - 1] + 0.3, N);
    assert.equal(before, 0, `${n}: closed before its first cut`); assert.ok(close(after, M.CRACK, 1e-9), `${n}: ${after}`);
    for (let i = 1; i < beats.length; i++) assert.ok(M.crackOf(beats[i] + 0.3, N) > M.crackOf(beats[i - 1] + 0.3, N), `${n}: cracks grow`);
  }
  assert.deepEqual(Object.values(M.CUTS).flat().sort((a, b) => a - b), [...M.CHOPS].sort((a, b) => a - b), 'the cuts are the chops');
});

test('35 camera: the sway is periodic (no seam at beat 80), the orbit knob is the steady turn', () => {
  const a = M.camAt(0), z = M.camAt(79.9999);
  a.forEach((x, i) => assert.ok(close(x, z[i], 1e-3), `cam ${i}: ${x} vs ${z[i]}`));
  assert.equal(M.orbitRate(0), 0); assert.equal(M.orbitRate(0.5), 1); assert.equal(M.orbitRate(1), M.ORBIT_MAX);
  // at the default the sway plus one turn a cycle is the video's camera
  const k = M.camKeys(30), s = M.camAt(30); assert.ok(close(s[0] + 2 * Math.PI * 30 / 80, k[0]));
});

test('35 beat terms: g scales only the beat terms, each capped; g 0 still, g 1 as built', () => {
  const b1 = M.beatTerms(1), b0 = M.beatTerms(0), b3 = M.beatTerms(3);
  assert.equal(b1.hop, 1); assert.equal(b1.squash, 1);
  assert.ok(b3.hop <= M.BEAT.HOP_CAP && b3.squash <= M.BEAT.SQUASH_CAP && b3.rim <= M.BEAT.RIM_CAP && b3.bokeh <= M.BEAT.BOKEH_CAP && b3.shake <= M.BEAT.SHAKE_CAP);
  assert.deepEqual([b0.hop, b0.squash, b0.rim, b0.bokeh, b0.shake], [0, 0, 0, 0, 0]);
  const s = M.stateAt(25.5, { hopK: 0, sqK: 0 });
  for (let k = 0; k < s.n; k++) { assert.equal(s.pieces[4 * k + 2], 0); assert.equal(s.pieces[4 * k + 3], 1); }
  let top = 0, low = 1;
  for (let b = 0; b < 80; b += 0.01) { const t = M.stateAt(b, { hopK: M.BEAT.HOP_CAP, sqK: M.BEAT.SQUASH_CAP, jumpHop: M.JUMP.HEIGHT }); for (let k = 0; k < t.n; k++) { top = Math.max(top, t.pieces[4 * k + 2]); low = Math.min(low, t.pieces[4 * k + 3]); } }
  assert.ok(top <= M.COMFORT.HOP_MAX + 1e-9 && low >= M.SQUASH.MIN, `hop ${top}, squash ${low}`);
  assert.ok(M.crashAt(20) < 1e-6 && M.crashAt(20 + M.CRASH_RISE) > 0.99 && M.crashAt(31) < 1e-4, 'the crash on the section\'s first beat, built over 0.35 beat, gone within the section');
  { let pk = 0; for (let t = 0; t < 1; t += 0.001) pk = Math.max(pk, M.kickEnvOf(t)); assert.ok(Math.abs(pk - 1) < 1e-3 && M.kickEnvOf(0) === 0, 'the kick light keeps its peak, with an attack'); }
  assert.ok(M.kickWobble(0) < 0 && M.kickWobble(5) === 0);
});

test('35 triggers\' maths: the jump lands on a whole beat at least half a beat away', () => {
  assert.equal(M.jumpLand(10.2), 11); assert.equal(M.jumpLand(10.6), 12);
  const J = { from: 10.6, land: 12 };
  assert.ok(M.jumpAt(J, 11.3).hop > 0.2 && M.jumpAt(J, 12).hop === 0 && M.jumpAt(J, 12.05).sq < 0);
});

test('35 knobs: spread 0.5..1.3 (the 16ths stay on the plate), the palettes at both ends', () => {
  assert.equal(M.spreadOf(0), M.SPREAD_K.MIN); assert.equal(M.spreadOf(0.5), 1); assert.equal(M.spreadOf(1), M.SPREAD_K.MAX);
  let outer = 0;
  for (let b = 36; b < 80; b += 0.01) { const s = M.stateAt(b, { spread: M.SPREAD_K.MAX }); for (let k = 0; k < s.n; k++) outer = Math.max(outer, s.pieces[4 * k] + 1); }
  assert.ok(outer < M.PLATE_R, `outer edge ${outer}`);
  const a = M.paletteAt(0), z = M.paletteAt(1);
  assert.equal(a.name, 'party'); assert.equal(z.name, 'candle');
  for (const k of ['rim', 'fill', 'key', 'room']) {
    M.hexToLinear(M.PALETTES[0][k]).forEach((x, i) => assert.ok(close(a[k][i], x, 1e-4), `${k} at 0`));
    M.hexToLinear(M.PALETTES[1][k]).forEach((x, i) => assert.ok(close(z[k][i], x, 1e-4), `${k} at 1`));
  }
});

test('35 fade-in: linear light rises in a straight line, at most 1/15 of white in 100 ms, done in 1.5 s', () => {
  assert.equal(M.fadeInOf(0), 0); assert.equal(M.fadeInOf(M.FADE_IN_S), 1); assert.equal(M.fadeInOf(9), 1);
  for (let t = 0; t < 2; t += 0.01) assert.ok(M.fadeInOf(t + 0.1) ** 2.4 - M.fadeInOf(t) ** 2.4 <= 0.1 / M.FADE_IN_S + 1e-9);
});

test('35 crumbs: seeded, the same for the same seed, gone after the burst, never under the table', () => {
  assert.deepEqual(M.crumbsAt(3, 1.2), M.crumbsAt(3, 1.2)); assert.notDeepEqual(M.crumbsAt(3, 1.2), M.crumbsAt(4, 1.2));
  assert.ok(M.crumbsAt(1, M.CRUMB_S + 0.1).every(x => x === 0) && M.crumbsAt(1, -1).every(x => x === 0));
  for (let t = 0.05; t < M.CRUMB_S; t += 0.05) { const c = M.crumbsAt(1, t); for (let i = 0; i < M.N_CRUMBS; i++) assert.ok(c[4 * i + 1] >= 0); }
  assert.ok(M.sinceDrop(10, 120) === -1 && close(M.sinceDrop(37, 120), 0.5));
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
// n frames at 120 bpm, 60 fps; the clock's kick on every beat, as the host passes them
function run(sc, n, { t0 = 0, beats0 = 0, g = 1, w = 1, energy = () => ({ kick: 0, level: 0, bands: {} }), ctl = {}, kicks = true } = {}) {
  for (let f = 0; f < n; f++) {
    const t = t0 + f / 60, beats = beats0 + f / 30, prev = beats0 + (f - 1) / 30;
    const k = f > 0 && Math.floor(beats) > Math.floor(prev) ? [(beats - Math.floor(beats)) * 0.5] : [];
    sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: kicks ? k : [], beatWeight: w, energy: energy(f), controls: { beatGain: g, orbit: 0.5, spread: 0.5, colour: 0, intensity: 1, ...ctl } });
  }
  return sc.qa.metrics;
}

test('35 scene: init, a whole cycle (every cut, every stroke, the kicks), triggers, g 0, no-beat, silence, dispose frees every GL object', () => {
  const { gl, live, calls } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 960, height: 540, seed: 1 });
  assert.ok(live.size > 0); assert.equal(sc.qa.renderScale, 0.5);
  let m = run(sc, 80 * 30 + 1, { beats0: 0 });
  assert.equal(calls.drawArrays, 2 * (80 * 30 + 1), 'the raymarch and the final pass');
  assert.deepEqual(Object.keys(m.stages).map(Number).sort((a, b) => a - b), [2, 4, 8, 16]);
  assert.equal(m.chops, M.CHOPS.length, 'every beat the cake cracks itself');
  assert.ok(m.kicks >= 79, `kicks ${m.kicks}`);
  assert.ok(m.hopPeak > 0.15 && m.hopPeak <= M.COMFORT.HOP_MAX, `hops ${m.hopPeak}`);
  assert.ok(m.maxMove < 0.1, `no piece jumps (${m.maxMove})`);
  assert.ok(Math.abs(sc.qa.view.cam[0] - M.camAt(0)[0] - 2 * Math.PI * 1 - (M.unit(1, 11) - 0.5) * 0.8) % (2 * Math.PI) < 0.05, 'one turn a cycle at the default orbit');
  // triggers: a jump lands on a beat; crumbs fly
  sc.press(1, 0, 1); m = run(sc, 15, { t0: 100, beats0: 200.2 });
  assert.equal(m.jumps, 1); assert.ok(m.hopPeak > 0);
  sc.press(2, 0, 2); m = run(sc, 10, { t0: 101, beats0: 201 });
  assert.equal(m.crumbs, 1); assert.ok(m.crumbT > 0);
  assert.equal(sc.press(5), false);
  // g 0: no hops, no rim pulse
  m = run(sc, 60, { t0: 110, beats0: 225, g: 0 }); assert.equal(m.rim, 0); assert.equal(m.beat.hop, 0);
  // no-beat: the music's own kicks wobble it
  const e0 = m.kicksFromEnergy;
  m = run(sc, 300, { t0: 120, beats0: 240, w: 0, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }) });
  assert.ok(m.kicksFromEnergy - e0 >= 9, `energy kicks ${m.kicksFromEnergy - e0}`);
  // silence: calm
  m = run(sc, 600, { t0: 140, beats0: 260, w: 0, kicks: false }); assert.ok(m.act < 0.1 && m.rim < 1e-3);
  // a clock jump (forceDrop): the picture follows, no move counted
  const mm = sc.qa.metrics.maxMove; run(sc, 2, { t0: 160, beats0: 4000 }); assert.equal(sc.qa.metrics.maxMove, mm);
  sc.dispose();
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  sc.dispose();
});

test('35 scene: the knob ends reach the metrics; another size another target', () => {
  const { gl } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 1920, height: 1080, seed: 3 });
  for (const [ctl, k, v] of [[{ orbit: 0 }, 'orbit', 0], [{ orbit: 1 }, 'orbit', 2], [{ spread: 0 }, 'spread', M.SPREAD_K.MIN], [{ spread: 1 }, 'spread', M.SPREAD_K.MAX]]) {
    const m = run(sc, 2, { ctl }); assert.equal(m[k], v, JSON.stringify(ctl));
  }
  run(sc, 1, { ctl: { colour: 1 } }); assert.equal(sc.qa.view.palette, 'candle');
  run(sc, 1, { ctl: { colour: 0 } }); assert.equal(sc.qa.view.palette, 'party');
  assert.deepEqual(sc.qa.view.render, [720, 405], 'the raymarch at most 720x405 (the box GPU gate)');
  sc.setRenderScale(1); run(sc, 1); assert.deepEqual(sc.qa.view.render, [720, 405], 'a larger scale stays at the cap');
  sc.setRenderScale(0.25); run(sc, 1); assert.deepEqual(sc.qa.view.render, [480, 270], 'a smaller scale goes below it');
  sc.dispose();
});

test('35 scene: a knob turned in one frame, or the beat knob flicked, glides the pieces (the comfort gate holds)', () => {
  const { gl } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 1920, height: 1080, seed: 1 });
  run(sc, 60, { beats0: 70, ctl: { spread: 0 } });   // 16ths, open
  let m = run(sc, 60, { t0: 1, beats0: 72, ctl: { spread: 1 } });
  assert.ok(m.maxMove < 0.1, `spread 0 -> 1 in a frame: ${m.maxMove} at ${JSON.stringify(m.maxMoveAt)}`);
  assert.equal(m.spread, M.SPREAD_K.MAX, 'the metric reports the knob, the picture glides to it');
  m = run(sc, 60, { t0: 2, beats0: 74, g: 3, ctl: { spread: 1 } });
  assert.ok(m.maxMove < 0.1, `beat gain 1 -> 3 in a frame: ${m.maxMove}`);
  sc.dispose();
});

test('35 conventions: clock time, seeded, nothing downloaded, loud errors, #85 manifest, its own HOST', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|url\(|\.png|\.jpg/.test(src), `${name}: nothing downloaded`);
  }
  assert.ok(!/sin\(\s*dot/.test(SCENE), 'no sin hash');
  assert.match(SCENE, /checkFramebufferStatus/); assert.match(SCENE, /getShaderInfoLog/); assert.match(SCENE, /EXT_color_buffer_float/);
  assert.ok(!S.sceneSource().includes('shade(p + n*0.004, rr, h2, false)') || S.sceneSource().includes('shade0('), 'the reflection uses the copy (no recursion)');
  assert.deepEqual(MACROS.map(m => m.name), ['orbit', 'spread', 'colour', 'intensity']);
  assert.deepEqual(TRIGGERS.map(t => t.key), ['Z', 'X'], 'not B or ` (panic.js), not W (the stage)');
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']);
  assert.equal(S.intensityOf(0.5), 1);
  const sc = createScene();
  for (const k of ['init', 'resize', 'frame', 'press', 'release', 'dispose', 'reset', 'setRenderScale']) assert.equal(typeof sc[k], 'function', k);
  assert.equal(checkAdapter(HOST), null, 'HOST has an adapter\'s shape');
  assert.ok(!('35-strawberry-cake' in ADAPTERS));
  assert.deepEqual(HOST.knobs, { orbit: 2, spread: 3, colour: 4 }); assert.deepEqual(HOST.macroAliases, MACROS.slice(0, 3).map(m => m.name));
  assert.deepEqual(HOST.drop, [20, 5]); assert.deepEqual(HOST.lanes, ['kick']);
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
const QA_COMMON = ['errors', 'setMacro', 'pressTrigger', 'releaseTrigger', 'triggers', 'clock', 'beats', 'bars', 'bpm', 'beat', 'fakeBeatGain',
  'view', 'metrics', 'macros', 'triggerLog', 'triggerEnv', 'setRenderScale', 'frame', 'forceConfidence'];
async function boot(search) {
  const { gl, live, calls } = fakeGL();
  const win = fakeWin(`?s=35-strawberry-cake${search}`), doc = fakeDoc(gl);
  const host = await bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) });
  return { win, doc, host, live, calls };
}

test('35 host: scene.html?s=35-strawberry-cake starts through bootHost with its own HOST; __qa rows, knobs, HUD, drop, dispose', async () => {
  const { win, doc, host, live, calls } = await boot('&seed=7');
  assert.ok(!host.failed, String(host.errors)); assert.equal(host.scene, S.default);
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []); assert.deepEqual(win.calm, []);
  assert.ok(calls.drawArrays > 0, 'drew');
  assert.equal(doc.title, '35 · Strawberry Cake'); assert.equal(doc.documentElement.style.props['--h3'], '#ff4d9e');
  for (const k of [...QA_COMMON, 'cake', 'comfort']) assert.ok(k in win.__qa, `__qa.${k}`);
  assert.deepEqual(win.__qa.comfort, { ...M.COMFORT });
  const q = win.__qa.cake;
  assert.deepEqual(q.knobs, { beat: 1, orbit: 2, spread: 3, colour: 4 }); assert.equal(q.orbit, 1); assert.equal(q.spread, 1); assert.equal(q.palette, 'party');
  assert.ok(Number.isFinite(q.w) && Number.isFinite(q.act) && q.n === 2);
  assert.deepEqual(Object.keys(q.controls), ['orbit', 'spread', 'colour', 'intensity', 'beatGain']);
  assert.equal(win.__qa.beat.g, 1);
  assert.match(doc.els.get('hud').textContent, /^35 strawberry cake · bar \d+\/16 · 2 pieces/);
  assert.deepEqual(doc.els.get('triggers').children.map(b => b.textContent), ['Z jump', 'X crumbs']);
  assert.equal(win.__qaNextDrop(3), 5, 'the drop: bar 5 of the 20-bar cycle (the halves spring open)');
  host.dispose();
  assert.equal(win.pending, 0); assert.equal(win.count('keydown'), 0); assert.equal(live.size, 0, 'dispose freed every GL object');
});

test('35 host: URL knobs and aliases, ?beatGain, ?startBar, no-beat (?qaConfidence=0)', async () => {
  const a = await boot('&orbit=1&spread=0&colour=1&beatGain=0&startBar=18');
  assert.deepEqual(a.host.params.macro, [1, 0, 1, 0.5]);
  for (let i = 0; i < 3; i++) a.win.tick();
  const q = a.win.__qa.cake;
  assert.equal(q.orbit, 2); assert.equal(q.spread, M.SPREAD_K.MIN); assert.equal(q.palette, 'candle'); assert.equal(q.n, 16);
  assert.equal(a.win.__qa.beat.g, 0);
  a.host.dispose();
  const n = await boot('&qaConfidence=0');
  for (let i = 0; i < 3; i++) n.win.tick();
  assert.ok(n.win.__qa.cake.w < 0.05, `no-beat: w ${n.win.__qa.cake.w}`); assert.deepEqual(n.win.__qa.errors, []);
  n.host.dispose();
});
