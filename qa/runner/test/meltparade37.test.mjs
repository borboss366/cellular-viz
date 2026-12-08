// 37 · Melt Parade: the maths on experiments/37-melt-parade-math.mjs (a foot strikes on each beat and the stance foot
// keeps pace with the print, one melt a bar going down the line, the line a function of the clock, the eyes' pop, the
// beat terms and their caps, the knobs' ends, the print's hues), the scene module against a stand-in WebGL2 context,
// and the scene host's contract (bootHost with stand-ins, through the module's HOST).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/37-melt-parade-math.mjs';
import * as S from '../../../experiments/37-melt-parade.mjs';
import { createScene, MACROS, TRIGGERS, DETAIL, HOST } from '../../../experiments/37-melt-parade.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('37-melt-parade.mjs'), MATH = read('37-melt-parade-math.mjs');
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ---------------------------------------------------------------- the march
test('37 march: a foot strikes on each beat, left then right; the planted foot moves with the print; standing still at amp 0', () => {
  const H = M.GAIT.STRIDE / 2;
  for (let s = 0; s < 12; s++) {
    const P = M.poseAt(s), struck = s % 2 === 0 ? P.left : P.right, other = s % 2 === 0 ? P.right : P.left;
    assert.ok(close(struck.x, H) && struck.y === 0 && struck.stance, `step ${s}: the striking foot lands forward, on the ground`);
    assert.ok(close(other.x, -H, 1e-9), `step ${s}: the other foot is at the back, about to lift`);
  }
  // the stance foot slides back exactly as far as the print scrolls, so it does not skate
  for (const s of [0.1, 0.4, 0.9, 2.3]) {
    const e = 1e-4, f0 = M.footAt(s), f1 = M.footAt(s + e);
    assert.ok(f0.stance && close((f1.x - f0.x) / e, -(M.scrollOf(s + e) - M.scrollOf(s)) / e, 1e-6), `s ${s}`);
  }
  // in swing the foot is off the ground, highest mid-swing, and moves forward without going back
  let prev = -Infinity;
  for (let u = 0.02; u < 1; u += 0.02) { const f = M.footAt(1 + u); assert.ok(!f.stance && f.y > 0 && f.x >= prev - 1e-12); prev = f.x; }
  assert.ok(close(M.footAt(1.5).y, M.GAIT.LIFT));
  const Z = M.poseAt(3.3, 0);
  assert.deepEqual([Z.left.x, Z.left.y, Z.right.x, Z.right.y, Z.lift, Z.squash, Z.arm].map(x => Math.abs(x)), [0, 0, 0, 0, 0, 0, 0]);
  // the strike squashes just after the beat and is gone by mid-step
  assert.ok(M.poseAt(4.03).squash > 0.5 * M.GAIT.SQUASH && M.poseAt(4.5).squash < 0.1 * M.GAIT.SQUASH);
  assert.deepEqual([0, 0.2, 0.5, 0.74, 0.8, 1].map(M.paceRate), [0.5, 0.5, 1, 1, 2, 2]);
});

// ---------------------------------------------------------------- the melt
test('37 melt: one marcher a bar, going down the line; it turns into the next object; the line is a function of the clock', () => {
  assert.deepEqual(M.lineAt(0.5).map(s => M.TYPES[s.a]), ['toaster', 'sneaker', 'cactus', 'tv', 'teapot'], 'the line at the start');
  for (let bar = 0; bar < 40; bar++) {
    const L = M.lineAt(bar * 4 + 2);
    assert.deepEqual(L.filter(s => s.melting).map(s => s.i), [bar % 5], `bar ${bar}: one melts`);
    const m = L[bar % 5];
    assert.equal(m.b, M.nextType(m.a), 'into the next object');
    assert.ok(m.melt > 0.9, 'a puddle mid-bar');
    // at the bar's end it has become the next object, and that is what it is at the next bar's start
    const end = M.lineAt(bar * 4 + 4 - 1e-6)[bar % 5], next = M.lineAt(bar * 4 + 4)[bar % 5];
    assert.ok(end.melt < 1e-3 && end.morph > 1 - 1e-6 && next.a === end.b && next.melt === 0, `bar ${bar}: no jump at the seam`);
    for (const s of L) assert.ok(s.melting || (s.a === s.b && s.melt === 0));
  }
  // meltsBefore agrees with counting
  for (let slot = 0; slot < 5; slot++) for (let bar = -3; bar < 30; bar++) {
    let n = 0; for (let k = 0; k < bar; k++) if (k % 5 === slot) n++;
    assert.equal(M.meltsBefore(slot, bar), n, `slot ${slot} bar ${bar}`);
  }
  // the melt's shape over a bar: standing, sagging, a puddle while it changes, rising
  assert.deepEqual(M.meltAt(0), { melt: 0, morph: 0 }); assert.deepEqual(M.meltAt(1), { melt: 0, morph: 1 });
  assert.equal(M.meltAt(0.5).melt, 1); assert.ok(M.meltAt(0.45).melt === 1 && M.meltAt(0.55).melt === 1);
  for (const u of M.MELT.MORPH) assert.ok(M.meltAt(u).melt > 0.9, 'it changes only while it is (nearly) a puddle');
  assert.equal(M.lineAt(-3).filter(s => s.melting).length, 0, 'before the first bar nothing melts');
  assert.ok(M.lineAt(10, 4, 5, M.TYPE.toaster).every(s => s.a === 0 && s.b === 0), 'one object only: every slot is it');
  assert.deepEqual(M.lineAt(77.3), M.lineAt(77.3));
  assert.equal(M.dripsOf(1, 2, 3).length, M.MELT.DRIPS); assert.deepEqual(M.dripsOf(1, 2, 3), M.dripsOf(1, 2, 3));
  // the outermost reach (a swinging hand, a puddle) is about 0.4 from a marcher's middle
  for (const x of [0, 1, 2, 3, 4].map(i => M.slotX(i))) assert.ok(Math.abs(x) + 0.41 < 16 / 9, 'the line fits the frame');
});

// ---------------------------------------------------------------- eyes, wobble, print, beat
test('37 eyes: the pop swells fast, boings back once and settles within two beats; blinks are short and rare', () => {
  assert.equal(M.popEnv(-0.1), 0); assert.equal(M.popEnv(0), 0);
  assert.ok(close(M.popEnv(M.EYE.ATTACK), 1));
  let lo = 0; for (let t = 0; t < 4; t += 0.005) { const e = M.popEnv(t); assert.ok(e <= 1 + 1e-12 && e > -0.5); lo = Math.min(lo, e); }
  assert.ok(lo < -0.1, 'a boing below rest'); assert.ok(Math.abs(M.popEnv(2)) < 0.01);
  let shut = 0, n = 0;
  for (let t = 0; t < 600; t += 1 / 60) { const b = M.blinkAt(1, 2, t); assert.ok(b >= 0 && b <= 1); if (b > 0) shut++; n++; }
  assert.ok(shut / n > 0.02 && shut / n < 0.1, `shut ${shut / n}`);
});

test('37 beat terms, knobs and print: g 1 as built, g 0 nothing, capped up to g 3; the knobs\' ends; hues turn each section', () => {
  const g1 = M.beatTerms(1), g0 = M.beatTerms(0), g3 = M.beatTerms(3);
  assert.equal(g1.pop, M.EYE.POP); assert.equal(g1.squash, 1);
  assert.equal(g0.pop, 0); assert.equal(g0.squash, 0);
  assert.equal(g3.pop, M.BEAT.POP_CAP); assert.equal(g3.squash, M.BEAT.SQUASH_CAP);
  assert.deepEqual(M.beatTerms(NaN), M.beatTerms(1)); assert.deepEqual(M.beatTerms(9), g3);
  assert.equal(M.wobbleOf(0), 0.3); assert.equal(M.wobbleOf(0.5), 1); assert.equal(M.wobbleOf(1), 2.2);
  assert.deepEqual(M.patternOf(0), { dens: 0.45, light: 0.55 }); assert.deepEqual(M.patternOf(1), { dens: 0.95, light: 1.35 });
  const H = M.PATTERN_HUES.map(M.hexToLinear);
  assert.deepEqual(M.patternHues(10), H); assert.deepEqual(M.patternHues(M.SECTION + 10), [H[1], H[2], H[0]]);
  assert.deepEqual(M.patternHues(M.SECTION - M.FADE_BEATS), H, 'the turn only in the section\'s last bar');
  // the print stays mid-dark: its brightest hue at the top of the knob under a fifth of white's luminance
  const top = Math.max(...H.map(M.lumLinear)) * M.PATTERN.L * M.patternOf(1).light;
  assert.ok(top < 0.2, `print ${top}`);
  const O = M.onsetCreate();
  assert.equal(M.energyOnset(O, 0.9, 0), true); assert.equal(M.energyOnset(O, 0.9, 0.05), false);
  assert.equal(M.energyOnset(O, 0.1, 0.1), false); assert.equal(M.energyOnset(O, 0.9, 0.15), false, 'too soon');
  assert.equal(M.energyOnset(O, 0.1, 0.3), false); assert.equal(M.energyOnset(O, 0.9, 0.4), true);
  for (const n of M.TYPES) for (const k of ['body', 'second', 'feet']) assert.match(M.FILLS[n][k], /^#[0-9a-f]{6}$/);
  assert.notEqual(M.FILLS.sneaker.second, M.INK, 'the sole is not the outline\'s colour');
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
    sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: kicks ? k : [], beatWeight: w, energy: energy(f), controls: { beatGain: g, pace: 0.5, wobble: 0.5, pattern: 0.5, intensity: 1, ...ctl } });
  }
  return sc.qa.metrics;
}

test('37 scene: a step a beat, eyes pop on each kick, a melt a bar; triggers; no-beat; silence; a seek; dispose frees every GL object', () => {
  const { gl, live, calls } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 960, height: 540, seed: 1 });
  assert.ok(live.size > 0); assert.equal(sc.qa.renderScale, 0.5);
  let m = run(sc, 64 * 30 + 1, { beats0: 0.5 });
  assert.equal(calls.drawArrays, 2 * (64 * 30 + 1), 'the scene and the final pass');
  assert.equal(m.steps, 64, `one step a beat over 16 bars (${m.steps})`);
  assert.equal(m.kicks, 64);
  assert.ok(m.popPeak > 0.8 * M.EYE.POP && m.popPeak <= M.EYE.POP + 1e-9, `pop ${m.popPeak}`);
  assert.ok(m.squashPeak > 0.5 * M.GAIT.SQUASH && m.squashPeak <= M.GAIT.SQUASH + 1e-9, `squash ${m.squashPeak}`);
  assert.equal(m.melts, 16, 'a melt each bar');
  assert.equal(sc.qa.view.marchers, 5); assert.equal(sc.qa.view.melting.length, 1);
  assert.equal(sc.qa.view.section, 1);
  // melt all: the whole line melts over a bar and every slot is one object further on
  const before = M.lineAt(100.5).map(s => s.a);
  run(sc, 1, { t0: 100, beats0: 100.4 });   // the clock jumps there first (a jump cancels a melt under way)
  sc.press(1, 0, 1); m = run(sc, 2, { t0: 100, beats0: 100.5 });
  assert.equal(sc.qa.view.melting.length, 5); assert.equal(m.allMelt, true);
  m = run(sc, 4 * 30 + 2, { t0: 101, beats0: 100.6 });
  assert.equal(m.allMelt, false); assert.equal(m.shift, 1);
  const after = run(sc, 1, { t0: 110, beats0: 100.5 }) && sc.qa.view.line;
  assert.deepEqual(after, before.map(a => M.TYPES[M.nextType(a)]));
  // eyes pop: wide, beyond a kick's pop, then back
  sc.press(2, 0, 2); m = run(sc, 3, { t0: 111, beats0: 120.6, kicks: false }); assert.ok(m.pop > M.EYE.POP, `trigger pop ${m.pop}`);
  assert.equal(sc.press(5), false); assert.equal(sc.trigger('melt'), true); assert.equal(sc.trigger('nope'), false);
  run(sc, 4 * 30 + 4, { t0: 112, beats0: 121 });
  // no-beat: they march at the music's energy and the eyes pop on its kicks
  const s0 = m.steps, e0 = run(sc, 1, { t0: 115, beats0: 200 }).kicksFromEnergy;
  m = run(sc, 300, { t0: 120, beats0: 240, w: 0, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }) });
  assert.ok(m.kicksFromEnergy - e0 >= 9, `energy kicks ${m.kicksFromEnergy - e0}`);
  assert.ok(m.steps > s0, 'still marching');
  // silence: they stop
  run(sc, 300, { t0: 140, beats0: 260, w: 0, kicks: false });
  const s1 = sc.qa.metrics.steps; m = run(sc, 600, { t0: 150, beats0: 270, w: 0, kicks: false });
  assert.ok(m.steps - s1 <= 1 && m.act < 0.1, `steps ${m.steps - s1} act ${m.act}`);
  // a clock jump (forceDrop): no burst of steps, no pop
  const s2 = run(sc, 2, { t0: 160, beats0: 300 }).steps; m = run(sc, 2, { t0: 161, beats0: 4000, kicks: false });
  assert.ok(m.steps - s2 <= 1, `jump steps ${m.steps - s2}`);
  sc.dispose();
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  sc.dispose();
});

test('37 scene: g 0 marches without pop or squash; g 3 at the caps; the pace knob\'s ends; no burst when the pace changes', () => {
  const { gl } = fakeGL();
  let sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  let m = run(sc, 16 * 30, { g: 0, beats0: 0.5 }); assert.equal(m.steps, 16); assert.equal(m.popPeak, 0); assert.equal(m.squashPeak, 0); sc.dispose();
  sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  m = run(sc, 16 * 30, { g: 3, beats0: 0.5 });
  assert.ok(m.popPeak > 0.8 * M.BEAT.POP_CAP && m.popPeak <= M.BEAT.POP_CAP + 1e-9, `pop ${m.popPeak}`);
  assert.ok(m.squashPeak <= M.GAIT.SQUASH * M.BEAT.SQUASH_CAP + 1e-9 && m.squashPeak > M.GAIT.SQUASH);
  sc.dispose();
  for (const [pace, n] of [[0, 8], [1, 31]]) {
    sc = createScene(); sc.init(gl, { width: 960, height: 540 });
    m = run(sc, 16 * 30, { ctl: { pace }, beats0: 0.5 }); assert.equal(m.steps, n, `pace ${pace}`); assert.equal(m.rate, M.paceRate(pace)); sc.dispose();
  }
  sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  run(sc, 30, { ctl: { pace: 0 }, beats0: 0.5 }); const s = sc.qa.metrics.steps;
  m = run(sc, 1, { ctl: { pace: 1 }, t0: 1, beats0: 1.53 }); assert.equal(m.steps, s, 'turning the pace up lands nothing at once');
  sc.dispose();
});

test('37 scene: the knob ends reach the metrics; another size another target', () => {
  const { gl } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 1920, height: 1080, seed: 3 });
  for (const [ctl, k, v] of [[{ pace: 0 }, 'rate', 0.5], [{ pace: 1 }, 'rate', 2], [{ wobble: 0 }, 'wobble', 0.3], [{ wobble: 1 }, 'wobble', 2.2], [{ pattern: 0 }, 'pattern', 0], [{ pattern: 1 }, 'pattern', 1]]) {
    const m = run(sc, 2, { ctl }); assert.equal(m[k], v, JSON.stringify(ctl));
  }
  assert.deepEqual(sc.qa.view.render, [960, 540], 'drawn at the render scale');
  sc.setRenderScale(1); run(sc, 1); assert.deepEqual(sc.qa.view.render, [1920, 1080]);
  sc.dispose();
});

test('37 conventions: clock time, seeded, nothing downloaded, loud errors, #85 manifest, its own HOST, no brand', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|url\(|\.png|\.jpg/.test(src), `${name}: nothing downloaded`);
  }
  assert.ok(!/sin\(\s*dot/.test(SCENE), 'no sin hash');
  assert.match(SCENE, /checkFramebufferStatus/); assert.match(SCENE, /getShaderInfoLog/); assert.match(SCENE, /EXT_color_buffer_float/);
  assert.deepEqual(MACROS.map(m => m.name), ['pace', 'wobble', 'pattern', 'intensity']);
  assert.deepEqual(TRIGGERS.map(t => t.key), ['Z', 'X'], 'not B or ` (panic.js), not W (the stage)');
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']);
  assert.equal(S.intensityOf(0.5), 1);
  const sc = createScene();
  for (const k of ['init', 'resize', 'frame', 'press', 'release', 'dispose', 'reset', 'setRenderScale']) assert.equal(typeof sc[k], 'function', k);
  assert.equal(checkAdapter(HOST), null, 'HOST has an adapter\'s shape');
  assert.ok(!('37-melt-parade' in ADAPTERS));
  assert.deepEqual(HOST.knobs, { pace: 2, wobble: 3, pattern: 4 }); assert.deepEqual(HOST.macroAliases, MACROS.slice(0, 3).map(m => m.name));
  assert.deepEqual(HOST.drop, [16, 0]); assert.deepEqual(HOST.lanes, ['kick']);
  assert.deepEqual(M.TYPES, ['toaster', 'sneaker', 'cactus', 'tv', 'teapot']);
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
  const win = fakeWin(`?s=37-melt-parade${search}`), doc = fakeDoc(gl);
  const host = await bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) });
  return { win, doc, host, live, calls };
}

test('37 host: scene.html?s=37-melt-parade starts through bootHost with its own HOST; __qa rows, knobs, HUD, drop, dispose', async () => {
  const { win, doc, host, live, calls } = await boot('&seed=7');
  assert.ok(!host.failed, String(host.errors)); assert.equal(host.scene, S.default);
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []); assert.deepEqual(win.calm, []);
  assert.ok(calls.drawArrays > 0, 'drew');
  assert.equal(doc.title, '37 · Melt Parade'); assert.equal(doc.documentElement.style.props['--h3'], '#ff5d8f');
  for (const k of [...QA_COMMON, 'parade', 'comfort']) assert.ok(k in win.__qa, `__qa.${k}`);
  const q = win.__qa.parade;
  assert.deepEqual(q.knobs, { beat: 1, pace: 2, wobble: 3, pattern: 4 }); assert.equal(q.rate, 1); assert.equal(q.wobble, 1); assert.equal(q.pattern, 0.5);
  assert.ok(Number.isFinite(q.w) && Number.isFinite(q.act) && q.line.length === 5);
  assert.deepEqual(Object.keys(q.controls), ['pace', 'wobble', 'pattern', 'intensity', 'beatGain']);
  assert.equal(win.__qa.beat.g, 1);
  assert.match(doc.els.get('hud').textContent, /^37 melt parade · bar \d+\/16 · toaster sneaker cactus tv teapot · melting 0/);
  assert.deepEqual(doc.els.get('triggers').children.map(b => b.textContent), ['Z melt all', 'X eyes pop']);
  assert.equal(win.__qaNextDrop(3), 16, 'the drop: the print\'s hues turn every 16 bars');
  assert.deepEqual(win.__qa.comfort, { POP_MAX: M.BEAT.POP_CAP, SQUASH_MAX: M.GAIT.SQUASH * M.BEAT.SQUASH_CAP });
  host.dispose();
  assert.equal(win.pending, 0); assert.equal(win.count('keydown'), 0); assert.equal(live.size, 0, 'dispose freed every GL object');
});

test('37 host: URL knobs and aliases, ?beatGain, no-beat (?qaConfidence=0)', async () => {
  const a = await boot('&pace=1&wobble=1&pattern=1&beatGain=0');
  assert.deepEqual(a.host.params.macro, [1, 1, 1, 0.5]);
  for (let i = 0; i < 3; i++) a.win.tick();
  const q = a.win.__qa.parade;
  assert.equal(q.rate, 2); assert.equal(q.wobble, 2.2); assert.equal(q.pattern, 1);
  assert.equal(a.win.__qa.beat.g, 0);
  a.host.dispose();
  const n = await boot('&qaConfidence=0');
  for (let i = 0; i < 3; i++) n.win.tick();
  assert.ok(n.win.__qa.parade.w < 0.05, `no-beat: w ${n.win.__qa.parade.w}`); assert.deepEqual(n.win.__qa.errors, []);
  n.host.dispose();
});
