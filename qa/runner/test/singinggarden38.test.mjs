// 38 · Singing Garden: the maths on experiments/38-singing-garden-math.mjs (the mouth's O and E, the voice's
// envelopes, the kick's spring, the beat terms and their caps, the garden's layout in the frame, the sway, the blink,
// the spin knob), the scene module against a stand-in WebGL2 context, and the scene host's contract (bootHost with
// stand-ins, through the module's HOST).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/38-singing-garden-math.mjs';
import * as S from '../../../experiments/38-singing-garden.mjs';
import { createScene, MACROS, TRIGGERS, DETAIL, HOST } from '../../../experiments/38-singing-garden.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('38-singing-garden.mjs'), MATH = read('38-singing-garden-math.mjs');
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ---------------------------------------------------------------- the mouth and the voice
test('38 mouth: closed is a smile; the bass opens a round O; the highs a wide E with teeth; both together; capped', () => {
  const rest = M.mouthShape(0, 0), O = M.mouthShape(1, 0), E = M.mouthShape(0, 1), B = M.mouthShape(1, 1);
  assert.ok(rest.h < 0.02 && rest.bend > 0.5 && rest.teeth === 0, `rest ${JSON.stringify(rest)}`);
  assert.ok(O.h > 0.18 && O.h / O.w > 0.9 && O.h / O.w < 1.3, `O is round: ${O.w.toFixed(3)} by ${O.h.toFixed(3)}`);
  assert.ok(O.bend < 0.05 && O.roundness === 1 && O.teeth === 0, 'an O does not smile and shows no teeth');
  assert.ok(E.w > rest.w + 0.15 && E.w / E.h > 3, `E is wide: ${E.w.toFixed(3)} by ${E.h.toFixed(3)}`);
  assert.ok(E.h < O.h / 2 && E.teeth === 1 && E.roundness === 0, 'an E is low, with its teeth');
  assert.ok(B.w > O.w && B.h > E.h, 'both: wide and open');
  for (let o = 0; o <= 1; o += 0.05) for (let e = 0; e <= 1; e += 0.05) {
    const m = M.mouthShape(o, e);
    assert.ok(m.w > 0 && m.w <= M.MOUTH.W_MAX && m.h > 0 && m.h <= M.MOUTH.H_MAX, `o ${o} e ${e}`);
    assert.ok(m.h <= M.mouthShape(Math.min(1, o + 0.05), e).h + 1e-12, 'more bass never closes it');
  }
  assert.deepEqual(M.mouthShape(-3, 9), M.mouthShape(0, 1), 'clamped');
});

test('38 voice: the low bands are the bass, the top ones the highs; a floor; a fast attack and a slower release', () => {
  assert.deepEqual(M.bandsOf({ sub: 0.3, kick: 0.6, low: 0.9, air: 0.3, presence: 0.3, upperMid: 0.3, mid: 1 }), { bass: 0.6, high: 0.3 });
  assert.deepEqual(M.bandsOf(undefined), { bass: 0, high: 0 });
  assert.equal(M.voiceOf(M.VOICE.FLOOR, 2), 0, 'the hiss of a quiet room holds no mouth ajar');
  assert.equal(M.voiceOf(1, M.VOICE.BASS_GAIN), 1);
  let env = 0, tUp = null, tDown = null;
  for (let f = 1; f <= 120; f++) { env = M.follow(env, 1, 1 / 60); if (tUp === null && env > 0.9) tUp = f / 60; }
  for (let f = 1; f <= 240; f++) { env = M.follow(env, 0, 1 / 60); if (tDown === null && env < 0.1) tDown = f / 60; }
  assert.ok(tUp < 0.1, `open in ${tUp} s`); assert.ok(tDown > 0.3 && tDown < 0.8, `closed in ${tDown} s`);
});

// ---------------------------------------------------------------- the kick
test('38 bounce: a kick squashes the garden within 0.1 s, it rebounds, it settles in a second; capped; a long frame is safe', () => {
  const S_ = M.springCreate(); M.springKick(S_, 1);
  let peak = 0, tPeak = 0, low = 0, t = 0;
  for (let f = 1; f <= 120; f++) { M.springStep(S_, 1 / 60); t = f / 60; if (S_.x > peak) { peak = S_.x; tPeak = t; } low = Math.min(low, S_.x); }
  assert.ok(tPeak > 0.04 && tPeak < 0.12, `squash peaks at ${tPeak} s`);
  assert.ok(peak > 0.09 && peak <= M.BOUNCE.CAP, `squash ${peak}`);
  assert.ok(low < -0.02, `it rebounds (stretch ${-low})`);
  assert.ok(Math.abs(S_.x) < 0.01 && Math.abs(S_.v) < 0.1, `settled after 2 s: ${S_.x}`);
  const B = M.springCreate(); for (let i = 0; i < 20; i++) M.springKick(B, 3);
  M.springStep(B, 0.1); assert.ok(Math.abs(B.x) <= M.BOUNCE.CAP && Number.isFinite(B.v), 'capped, and a 100 ms frame does not blow it up');
  assert.deepEqual(M.springKick(M.springCreate(), 0), M.springCreate(), 'no kick, no push');
});

test('38 beat terms: g 1 as built, g 0 nothing, each term capped up to g 3', () => {
  assert.deepEqual(M.beatTerms(1), { g: 1, kick: M.BEAT.KICK, twist: M.BEAT.TWIST });
  assert.deepEqual(M.beatTerms(0), { g: 0, kick: 0, twist: 0 });
  const g3 = M.beatTerms(3); assert.equal(g3.kick, M.BEAT.KICK_CAP); assert.equal(g3.twist, M.BEAT.TWIST_CAP);
  assert.deepEqual(M.beatTerms(99), g3); assert.deepEqual(M.beatTerms(undefined), M.beatTerms(1));
  let on = 0; const O = M.onsetCreate();
  for (let f = 0; f < 600; f++) if (M.energyOnset(O, 0.9 * Math.exp(-(f % 30) / 9), f / 60)) on++;
  assert.equal(on, 20, 'no-beat: one onset per kick of the music (two a second for 10 s)');
});

// ---------------------------------------------------------------- the garden
test('38 garden: five flowers, each its own colour, tall and short in turn, the tall ones drawn first, seeded', () => {
  for (let seed = 1; seed < 30; seed++) {
    const g = M.gardenLayout(M.GARDEN.N, seed);
    assert.equal(g.length, 5);
    assert.equal(new Set(g.map(f => f.hue)).size, 5, `seed ${seed}: five colours`);
    assert.deepEqual(g.map(f => f.tall), [true, true, true, false, false], 'drawing order: the short ones in front');
    const row = [...g].sort((a, b) => a.i - b.i);
    for (let i = 1; i < 5; i++) assert.ok(row[i].x > row[i - 1].x && row[i].tall !== row[i - 1].tall, 'left to right, tall and short in turn');
  }
  assert.deepEqual(M.gardenLayout(5, 4), M.gardenLayout(5, 4));
  assert.notDeepEqual(M.gardenLayout(5, 4), M.gardenLayout(5, 5));
});

test('38 garden: every head stays in the frame and no two faces touch, through a bar of sway and the hardest bounce', () => {
  const PETAL = 1.44, FACE = 0.8;   // the shader's petal tips and face disc, in head radii
  for (let seed = 1; seed < 30; seed++) {
    const g = M.gardenLayout(M.GARDEN.N, seed);
    for (let b = 0; b < 4; b += 0.05) for (const sq of [-M.BOUNCE.CAP * 0.35, 0, M.BOUNCE.CAP]) {
      const heads = g.map(f => ({ f, h: M.headOf(f, M.swayOf(b, 4, f, 1), sq) }));
      for (const { f, h } of heads) {
        assert.ok(Math.abs(h.x) + f.r * FACE < 16 / 9, `seed ${seed} beat ${b}: face ${f.i} off the side`);
        assert.ok(h.y + f.r * PETAL < 1.04 && h.y - f.r > -0.85, `seed ${seed} beat ${b} squash ${sq}: head ${f.i} at ${h.y.toFixed(2)}`);
        const s = M.stemOf(f, h, 0, sq); assert.ok(s.b[1] < h.y, 'the stem meets the head from below');
      }
      for (let i = 0; i < heads.length; i++) for (let j = i + 1; j < heads.length; j++) {
        const a = heads[i], c = heads[j], d = Math.hypot(a.h.x - c.h.x, a.h.y - c.h.y);
        assert.ok(d > (a.f.r + c.f.r) * FACE, `seed ${seed} beat ${b}: faces ${a.f.i} and ${c.f.i} touch (${d.toFixed(3)})`);
      }
    }
  }
});

test('38 sway: one lean a bar, a wave down the row, half as much in silence; blinks are rare, short and seeded; the spin knob', () => {
  const f = M.gardenLayout(5, 1).find(x => x.i === 0);
  assert.ok(close(M.swayOf(0.3, 4, f), M.swayOf(4.3, 4, f), 1e-12), 'one bar a period');
  assert.ok(Math.abs(M.swayOf(1, 4, f)) <= M.SWAY.AMP + 1e-12);
  assert.ok(close(M.swayOf(1.7, 4, f, 0), M.SWAY.SILENT * M.swayOf(1.7, 4, f, 1), 1e-12));
  for (const fl of M.gardenLayout(5, 2)) {
    let on = 0, n = 0;
    for (let b = 0; b < 400; b += 0.05) { const k = M.blinkOf(b, fl, 2); assert.ok(k >= 0 && k <= 1); if (k > 0) on++; n++; }
    assert.ok(on / n > 0.01 && on / n < 0.06, `flower ${fl.i} blinks ${(100 * on / n).toFixed(1)} % of the time`);
  }
  assert.equal(M.blinkOf(13.37, f, 9), M.blinkOf(13.37, f, 9));
  assert.deepEqual([0, 0.5, 1].map(M.spinRate), [M.SPIRAL.RATE[0], 1, M.SPIRAL.RATE[1]]);
  assert.equal(M.spinRate(undefined), 1);
  const sp = { bps: 2, rate: 1 }; M.spiralStep(sp, 1, 0); assert.ok(close(sp.spin, 2 * M.SPIRAL.TURN_PER_BEAT, 1e-12), 'one second at 120 bpm');
  M.spiralStep(sp, 0.1, 0.05); const s1 = sp.spin; M.spiralStep(sp, 0.1, 0); assert.ok(sp.spin - s1 > 0.1 * 2 * M.SPIRAL.TURN_PER_BEAT, 'the kick twists it on');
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
    sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: kicks ? k : [], beatWeight: w, energy: energy(f), controls: { beatGain: g, spin: 0.5, intensity: 1, ...ctl } });
  }
  return sc.qa.metrics;
}

test('38 scene: a bounce a kick, mouths from the bands, no-beat, silence, a seek; dispose frees every GL object', () => {
  const { gl, live, calls } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 960, height: 540, seed: 1 });
  assert.ok(live.size > 0); assert.equal(sc.qa.renderScale, 0.5);
  // 16 bars, kicks on the beat, a bass note on each beat and hats in between
  let m = run(sc, 64 * 30 + 1, { beats0: 0.5, energy: f => ({ kick: 0, level: 0.5, bands: { sub: f % 30 < 8 ? 0.8 : 0, kick: f % 30 < 8 ? 0.8 : 0, low: 0.3, air: f % 15 < 4 ? 0.7 : 0, presence: f % 15 < 4 ? 0.6 : 0 } }) });
  assert.equal(calls.drawArrays, 2 * (64 * 30 + 1), 'the garden pass and the final pass');
  assert.equal(m.kicks, 64); assert.equal(m.flowers, M.GARDEN.N);
  assert.ok(m.squashPeak > 0.09 && m.squashPeak <= M.BOUNCE.CAP, `squash ${m.squashPeak}`);
  assert.ok(m.stretchPeak > 0.02, `rebound ${m.stretchPeak}`);
  assert.ok(m.oPeak > 0.8 && m.ePeak > 0.5, `the choir sings: O ${m.oPeak} E ${m.ePeak}`);
  // no-beat: the bounce comes from the music's own kicks
  m = run(sc, 300, { t0: 40, beats0: 100, w: 0, kicks: false, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }) });
  assert.ok(m.kicksFromEnergy >= 9, `energy kicks ${m.kicksFromEnergy}`);
  // silence: the mouths close, the garden comes to rest
  m = run(sc, 600, { t0: 60, beats0: 120, w: 0, kicks: false });
  assert.ok(m.o < 0.01 && m.e < 0.01 && Math.abs(m.squash) < 0.01 && m.act < 0.1, `silence: ${JSON.stringify([m.o, m.e, m.squash, m.act])}`);
  // a clock jump (forceDrop): no bounce from it
  run(sc, 2, { t0: 80, beats0: 300, kicks: false }); m = run(sc, 2, { t0: 81, beats0: 4000 });
  assert.ok(Math.abs(m.squash) < 0.01, 'a seek is not a kick');
  assert.equal(sc.press(1), false, 'no triggers');
  sc.dispose();
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  sc.dispose();
});

test('38 scene: g 0 sings but does not bounce; g 3 at the cap; the voice held by ?qaBass / ?qaHigh; the spin knob; another size', () => {
  const { gl } = fakeGL();
  let sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  let m = run(sc, 8 * 30, { g: 0, beats0: 0.5, ctl: { qaBass: 1 } });
  assert.equal(m.squashPeak, 0); assert.equal(m.beat.g, 0); assert.ok(m.oPeak > 0.95, 'g 0 still sings'); sc.dispose();
  sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  m = run(sc, 8 * 30, { g: 3, beats0: 0.5 }); assert.equal(m.beat.kick, M.BEAT.KICK_CAP); assert.ok(m.squashPeak <= M.BOUNCE.CAP + 1e-12); sc.dispose();
  sc = createScene(); sc.init(gl, { width: 1920, height: 1080, seed: 3 });
  m = run(sc, 30, { ctl: { qaBass: 0, qaHigh: 1 }, kicks: false }); assert.ok(m.e > 0.95 && m.o === 0, 'held E');
  for (const [spin, r] of [[0, M.SPIRAL.RATE[0]], [1, M.SPIRAL.RATE[1]], [0.5, 1]]) assert.equal(run(sc, 2, { ctl: { spin } }).spinRate, r);
  assert.deepEqual(sc.qa.view.render, [960, 540], 'drawn at the render scale');
  sc.setRenderScale(1); run(sc, 1); assert.deepEqual(sc.qa.view.render, [1920, 1080]);
  sc.dispose();
});

test('38 conventions: clock time, seeded, nothing downloaded, loud errors, #85 manifest, its own HOST', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|url\(|\.png|\.jpg/.test(src), `${name}: nothing downloaded`);
  }
  assert.ok(!/sin\(\s*dot/.test(SCENE), 'no sin hash');
  assert.match(SCENE, /checkFramebufferStatus/); assert.match(SCENE, /getShaderInfoLog/); assert.match(SCENE, /EXT_color_buffer_float/);
  assert.deepEqual(MACROS.map(m => m.name), ['spin', 'intensity']);
  assert.deepEqual(TRIGGERS, []);
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']);
  assert.equal(S.intensityOf(0.5), 1);
  const sc = createScene();
  for (const k of ['init', 'resize', 'frame', 'press', 'release', 'dispose', 'reset', 'setRenderScale']) assert.equal(typeof sc[k], 'function', k);
  assert.equal(checkAdapter(HOST), null, 'HOST has an adapter\'s shape');
  assert.ok(!('38-singing-garden' in ADAPTERS));
  assert.deepEqual(HOST.knobs, { spin: 2 }); assert.deepEqual(HOST.macroAliases, ['spin']);
  assert.deepEqual(HOST.drop, [16, 0]); assert.deepEqual(HOST.lanes, ['kick']);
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
  const win = fakeWin(`?s=38-singing-garden${search}`), doc = fakeDoc(gl);
  const host = await bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) });
  return { win, doc, host, live, calls };
}

test('38 host: scene.html?s=38-singing-garden starts through bootHost with its own HOST; __qa rows, knobs, HUD, drop, dispose', async () => {
  const { win, doc, host, live, calls } = await boot('&seed=7');
  assert.ok(!host.failed, String(host.errors)); assert.equal(host.scene, S.default);
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []); assert.deepEqual(win.calm, []);
  assert.ok(calls.drawArrays > 0, 'drew');
  assert.equal(doc.title, '38 · Singing Garden'); assert.equal(doc.documentElement.style.props['--h3'], '#ffbd29');
  for (const k of [...QA_COMMON, 'garden', 'comfort']) assert.ok(k in win.__qa, `__qa.${k}`);
  const q = win.__qa.garden;
  assert.deepEqual(q.knobs, { beat: 1, spin: 2 }); assert.equal(q.flowers, 5); assert.equal(q.spinRate, 1);
  assert.ok(Number.isFinite(q.w) && Number.isFinite(q.act) && Number.isFinite(q.squash));
  assert.equal(win.__qa.beat.g, 1);
  assert.match(doc.els.get('hud').textContent, /^38 singing garden · bar \d+\/16 · 5 flowers · O /);
  assert.equal(win.__qaNextDrop(3), 16);
  host.dispose();
  assert.equal(win.pending, 0); assert.equal(win.count('keydown'), 0); assert.equal(live.size, 0, 'dispose freed every GL object');
});

test('38 host: ?spin alias, ?beatGain, ?qaBass / ?qaHigh hold the voice, no-beat (?qaConfidence=0)', async () => {
  const a = await boot('&spin=1&beatGain=0&qaBass=1&qaHigh=0');
  assert.deepEqual(a.host.params.macro, [1, 0.5]);
  for (let i = 0; i < 20; i++) a.win.tick();
  const q = a.win.__qa.garden;
  assert.equal(q.spinRate, M.SPIRAL.RATE[1]); assert.equal(a.win.__qa.beat.g, 0);
  assert.ok(q.o > 0.95 && q.e === 0 && q.bass === 1 && q.high === 0, `held O: ${q.o} ${q.e}`);
  a.host.dispose();
  const n = await boot('&qaConfidence=0');
  for (let i = 0; i < 3; i++) n.win.tick();
  assert.ok(n.win.__qa.garden.w < 0.05, `no-beat: w ${n.win.__qa.garden.w}`); assert.deepEqual(n.win.__qa.errors, []);
  n.host.dispose();
});
