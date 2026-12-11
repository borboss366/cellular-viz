// 39 · Psy Pulse: the maths on experiments/39-psy-pulse-math.mjs (the beat terms and their caps, the fans' spring
// with inertia, the alternating kicks, the lasers' snare steps and easing, the green / cyan trade, the wash, the
// rings' timing, the section schedule and its turn, the knobs), the scene module against a stand-in WebGL2 context,
// and the scene host's contract (bootHost with stand-ins, through the module's HOST), its CONTROLS for stages 1-2.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/39-psy-pulse-math.mjs';
import * as S from '../../../experiments/39-psy-pulse.mjs';
import { createScene, MACROS, TRIGGERS, CONTROLS, DETAIL, HOST } from '../../../experiments/39-psy-pulse.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';
import { checkControls, suggested } from '../../../experiments/host/map.js';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('39-psy-pulse.mjs'), MATH = read('39-psy-pulse-math.mjs');

// ---------------------------------------------------------------- the maths
test('39 beat terms: g 1 as built, g 0 nothing, each term capped up to g 3', () => {
  assert.deepEqual(M.beatTerms(1), { g: 1, kick: 1, flare: 1, ring: 1 });
  assert.deepEqual(M.beatTerms(0), { g: 0, kick: 0, flare: 0, ring: 0 });
  const t3 = M.beatTerms(3);
  assert.equal(t3.kick, M.BEAT.KICK_CAP); assert.equal(t3.flare, M.BEAT.FLARE_CAP); assert.equal(t3.ring, M.BEAT.RING_CAP);
  assert.deepEqual(M.beatTerms(9), t3, 'clamped at 3'); assert.equal(M.beatTerms(undefined).g, 1);
});

test('39 swing: a kick pushes the velocity, the fan swings out within a quarter second and back, settles; capped; safe on a long frame', () => {
  const S_ = M.springCreate(); M.springKick(S_, 1, 1);
  assert.equal(S_.x, 0, 'a kick moves the velocity, not the angle');
  let peak = 0, tPeak = 0, back = 0;
  for (let f = 1; f <= 240; f++) { M.springStep(S_, 1 / 60); if (S_.x > peak) { peak = S_.x; tPeak = f / 60; } back = Math.min(back, S_.x); }
  assert.ok(tPeak > 0.1 && tPeak < 0.25, `peak at ${tPeak} s`);
  assert.ok(peak > 0.2 && peak < M.SWING.CAP, `swing ${peak} rad`);
  assert.ok(back < -0.05, `it swings back past the rest (${back})`);
  assert.ok(Math.abs(S_.x) < 0.02, `settled in 4 s: ${S_.x}`);
  const B = M.springCreate(); for (let i = 0; i < 30; i++) M.springKick(B, 3, 1);
  M.springStep(B, 0.1); assert.ok(Math.abs(B.x) <= M.SWING.CAP && Number.isFinite(B.v), 'capped; a 100 ms frame is safe');
  assert.deepEqual(M.springKick(M.springCreate(), 0, 1), M.springCreate(), 'no kick, no push');
  assert.deepEqual([0, 1, 2, 3].map(M.kickDir), [1, -1, 1, -1], 'each kick the other way');
});

test('39 lasers: crossing, seeded, a new angle each snare step, eased (slides in about a tenth of a second)', () => {
  for (const e of M.EMITTERS) for (let step = 0; step < 20; step++) {
    const a = M.laserTarget(1, step, e, 0);
    assert.ok(Math.abs(a) >= M.LASER.MIN && Math.abs(a) <= M.LASER.MAX, `${a}`);
    assert.equal(Math.sign(a), e.x < 0.1 ? 1 : -1, 'left emitters lean right and the other way: they cross');
    assert.equal(a, M.laserTarget(1, step, e, 0), 'seeded');
  }
  const e = M.EMITTERS[0];
  assert.notEqual(M.laserTarget(1, 0, e, 0), M.laserTarget(1, 1, e, 0), 'a snare moves it');
  assert.notEqual(M.laserTarget(1, 0, e, 0), M.laserTarget(2, 0, e, 0), 'another seed, another picture');
  let x = 0, f = 0; while (Math.abs(1 - x) > 0.1) { x = M.easeTo(x, 1, 1 / 60, M.LASER.TAU_S); f++; }
  assert.ok(f > 6 && f < 14, `90 % in ${f} frames: a slide, not a jump`);
});

test('39 bar scale: the wash goes magenta to cobalt and back over a bar; green and cyan trade every two beats', () => {
  assert.ok(M.washOf(0, 4, 1, 0, 0) < 0.01 && M.washOf(2, 4, 1, 0, 0) > 0.99 && M.washOf(4, 4, 1, 0, 0) < 0.01);
  for (let b = 0; b < 4; b += 0.1) { const v = M.washOf(b, 4, 0, b, 0.3); assert.ok(v >= 0 && v <= 1); }
  assert.ok(M.greenShareOf(0) > 0.95 && M.greenShareOf(2) < 0.05 && M.greenShareOf(4) > 0.95, 'green leads beats 1-2, cyan 3-4');
  assert.ok(Math.abs(M.greenShareOf(1) - 0.5) < 0.01, 'a cross-fade between');
});

test('39 rings: one leaves the rim, grows out and fades over a beat and a half', () => {
  const r = { born: 10, amp: 0.8 };
  const a = M.ringOf(r, 10, 0.4), b = M.ringOf(r, 10.75, 0.4), c = M.ringOf(r, 11.49, 0.4);
  assert.ok(a.radius > 0.4 && a.radius < 0.42 && Math.abs(a.alpha - 0.8) < 1e-9);
  assert.ok(b.radius > a.radius && c.radius > b.radius && c.alpha < b.alpha && c.alpha < 0.01);
  assert.deepEqual(M.ringsStep([r, { born: 8, amp: 1 }], 10.5), [r], 'gone after its life');
});

test('39 section: default, open sky, default, portal, 16 bars each, 2-bar turns; amber only at a turn; the trigger moves the next turn to now', () => {
  assert.equal(M.layoutOf(0), 0.5, 'it opens on the default'); assert.equal(M.layoutOf(8), 0.5); assert.equal(M.layoutOf(24), 1); assert.equal(M.layoutOf(40), 0.5); assert.equal(M.layoutOf(56), 0); assert.equal(M.layoutOf(72), 0.5);
  for (let b = 0; b < 128; b += 0.05) assert.ok(Math.abs(M.layoutOf(b + 0.05) - M.layoutOf(b)) < 0.05, `no jump at bar ${b}`);
  assert.equal(M.turnGlowOf(0.3), 0, 'the opening is not a turn');
  assert.ok(M.turnGlowOf(16.3) > 0.8, 'amber at the turn'); assert.equal(M.turnGlowOf(18), 0); assert.equal(M.turnGlowOf(24), 0);
  const off = M.turnOffset(5.3, 0);
  assert.equal(5.3 + off, 16, 'the next section starts now');
  assert.ok(Math.abs(M.layoutOf(5.3 + off) - M.layoutOf(5.3)) < 1e-9, 'continuous: the new section opens from the old layout');
  const L0 = M.layoutLook(0), L1 = M.layoutLook(1);
  assert.ok(L0.discR > 2 * L1.discR && L0.beams < L1.beams / 2 && L1.spread > L0.spread, 'portal: disc large, beams faint; open sky: fans wide, disc small');
});

test('39 knobs: 1 at the middle, the ends as listed; spokes even', () => {
  assert.equal(M.swingOf(0.5), 1); assert.equal(M.swingOf(0), M.KNOB.SWING[0]); assert.equal(M.swingOf(1), M.KNOB.SWING[1]);
  assert.equal(M.hazeOf(0.5), 1); assert.equal(M.hazeOf(0), M.KNOB.HAZE[0]); assert.equal(M.hazeOf(1), M.KNOB.HAZE[1]);
  assert.equal(M.discScaleOf(0.5), 1); assert.equal(M.discScaleOf(undefined), 1);
  assert.equal(M.spokesOf(0), 24); assert.equal(M.spokesOf(1), 48); assert.equal(M.spokesOf(0.5), 36);
  for (let k = 0; k <= 1; k += 0.05) assert.equal(M.spokesOf(k) % 2, 0, 'magenta and cobalt in turn: an even count');
});

test('39 time: the shader time wraps every 10 min but nothing it drives jumps there, nor at hour 8; float32 stays precise', () => {
  const f32 = Math.fround, P = M.TIME.WRAP_S, dt = 1 / 60;
  // what the shader computes from its uniforms (float32), against the same thing from unwrapped float64 time
  const twinkle = (h, t) => Math.sin(f32(M.wrapTime(t)) * f32(M.twinkleRate(h)) + h * 40);
  const rim = t => Math.sin(f32(M.wrapTime(t)) * f32(M.RIM_RATE));
  assert.ok(M.wrapTime(P - 0.001) > P - 0.01 && M.wrapTime(P + 0.001) < 0.01, 'it does wrap');
  for (const h of [0, 0.13, 0.5, 0.77, 0.999]) {
    const r = M.twinkleRate(h), turns = r * P / (2 * Math.PI);
    assert.ok(Math.abs(turns - Math.round(turns)) < 1e-9, `twinkle ${h}: a whole number of turns per wrap (${turns})`);
    assert.ok(Math.abs(r - (1.3 + 2.2 * h)) <= M.TIME_W0 / 2 + 1e-12, 'the rate as designed, to a hundredth');
  }
  const turnsRim = M.RIM_RATE * P / (2 * Math.PI);
  assert.ok(Math.abs(turnsRim - Math.round(turnsRim)) < 1e-9, 'the rim: a whole number of turns per wrap');
  // the old code: sin(fround(t % 600) * rate) for an off-grid rate jumps at the wrap; this test would see it
  const old = t => Math.sin(f32(t % P) * 1.7);
  assert.ok(Math.abs(old(P + dt / 2) - old(P - dt / 2)) > 0.1, 'the old wrap jumped (the check can fail)');
  for (const t0 of [P, 2 * P, 8 * 3600, 48 * P]) {
    for (const t of [t0 - dt / 2, t0 + dt / 2]) {
      for (const h of [0.13, 0.77]) assert.ok(Math.abs(twinkle(h, t) - Math.sin(t * M.twinkleRate(h) + h * 40)) < 2e-3, `twinkle at ${t}`);
      assert.ok(Math.abs(rim(t) - Math.sin(t * M.RIM_RATE)) < 2e-3, `rim at ${t}`);
    }
    // across the wrap, a frame's step is as small as any other frame's
    for (const h of [0.13, 0.77]) assert.ok(Math.abs(twinkle(h, t0 + dt / 2) - twinkle(h, t0 - dt / 2)) <= 3.5 * dt + 2e-3, `twinkle step at ${t0}`);
    assert.ok(Math.abs(rim(t0 + dt / 2) - rim(t0 - dt / 2)) <= 0.15 * dt + 2e-3, `rim step at ${t0}`);
    // the haze moves at its speed, no faster, across the wrap and at hour 8; its offsets stay small for float32
    const a = M.hazeDrift(t0 - dt / 2), b = M.hazeDrift(t0 + dt / 2);
    assert.ok(Math.hypot(b[0] - a[0], b[1] - a[1]) <= 0.0231 * dt * 1.001 && Math.hypot(b[2] - a[2], b[3] - a[3]) <= 0.01 * dt * 1.001, `haze step at ${t0}`);
    assert.ok(Math.hypot(b[0] - a[0], b[1] - a[1]) >= 0.0231 * dt * 0.999, 'and it does move');
    assert.ok(b.every(x => Math.abs(x) <= 2 * M.TIME.DRIFT_R), `haze offsets bounded: ${b}`);
  }
  // the drift starts as it did before (0.022, 0.007 units/s; the cloud 0.01 up)
  const d1 = M.hazeDrift(1);
  assert.ok(Math.abs(d1[0] - 0.022) < 1e-5 && Math.abs(d1[1] - 0.007) < 1e-5 && Math.abs(d1[2]) < 1e-5 && Math.abs(d1[3] - 0.01) < 1e-5, `${d1}`);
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
// n frames at 120 bpm, 60 fps; the clock's kick on every beat and its snare on 2 and 4, as the host passes them
function run(sc, n, { t0 = 0, beats0 = 0, g = 1, w = 1, energy = () => ({ kick: 0, level: 0 }), ctl = {}, lanes = true } = {}) {
  for (let f = 0; f < n; f++) {
    const t = t0 + f / 60, beats = beats0 + f / 30, prev = beats0 + (f - 1) / 30;
    const on = f > 0 && Math.floor(beats) > Math.floor(prev);
    const k = on ? [0] : [], s = on && Math.floor(beats) % 2 === 1 ? [0] : [];
    sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: lanes ? k : [], snares: lanes ? s : [], beatWeight: w, energy: energy(f), controls: { beatGain: g, swing: 0.5, haze: 0.5, disc: 0.5, intensity: 1, ...ctl } });
  }
  return sc.qa.metrics;
}

test('39 scene: kicks swing the fans, flare the emitters, send rings; snares step the lasers; no-beat; a seek; dispose frees every GL object', () => {
  const { gl, live, calls } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 1920, height: 1080, seed: 1 });
  assert.ok(live.size > 0); assert.equal(sc.qa.renderScale, 0.5);
  let m = run(sc, 32 * 30 + 1, { beats0: 0.5 });
  assert.equal(calls.drawArrays, (1 + 2 * M.BLOOM.LEVELS) * (32 * 30 + 1), 'the scene pass, six downsamples, five upsamples, the final pass');
  assert.equal(m.kicks, 32); assert.equal(m.snares, 16); assert.equal(m.rings, 32);
  assert.ok(m.swingPeak > 0.15 && m.swingPeak <= M.SWING.CAP, `swing ${m.swingPeak}`);
  assert.ok(m.flarePeak > 0.5 && m.flarePeak <= M.BEAT.FLARE_CAP, `flare ${m.flarePeak}`);
  assert.ok(m.ringsLive >= 1 && m.ringsLive <= M.RING.MAX);
  assert.ok(m.greenFlips >= 14, `green and cyan trade every two beats: ${m.greenFlips}`);
  assert.deepEqual(sc.qa.view.render, [960, 540], 'drawn at 960x540 for a 1080p canvas');
  // no-beat: the kicks come from the music's own low end; no snare steps
  const sn = m.snares;
  m = run(sc, 300, { t0: 40, beats0: 100, w: 0, lanes: false, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5 }) });
  assert.ok(m.kicksFromEnergy >= 9, `energy kicks ${m.kicksFromEnergy}`); assert.equal(m.snares, sn);
  // silence: it still moves (the drift and the disc), the fans come to rest
  run(sc, 1, { t0: 60, beats0: 120, w: 0, lanes: false });
  const { drift: drift0, spin: spin0 } = sc.qa.metrics;
  m = run(sc, 600, { t0: 60, beats0: 120, w: 0, lanes: false });
  assert.ok(m.swingNow < 0.02 && m.act < 0.1, `silence, the fans at rest: ${m.swingNow} ${m.act}`);
  // 10 s of silence: the drift at its slowest (0.6 x 0.045 turns/s), the disc at 0.7 x its turn rate; both still move
  const dDrift = m.drift - drift0, dSpin = m.spin - spin0;
  assert.ok(dDrift > 0.9 * 10 * 2 * Math.PI * 0.045 * 0.6 && dDrift < 10 * 2 * Math.PI * 0.045 * 0.7, `silence, the drift moves: ${dDrift} rad`);
  assert.ok(dSpin > 0.9 * 10 * 2 * Math.PI * M.DISC.TURN_PER_S * 0.7 && dSpin < 10 * 2 * Math.PI * M.DISC.TURN_PER_S * 0.8, `silence, the disc turns: ${dSpin} rad`);
  // a clock jump (forceDrop): no kick from it
  run(sc, 2, { t0: 80, beats0: 300, lanes: false }); m = run(sc, 2, { t0: 81, beats0: 4000, lanes: false });
  assert.ok(m.swingNow < 0.02 && m.ringsLive === 0, 'a seek is not a kick');
  sc.dispose();
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  sc.dispose();
});

test('39 scene: g 0 has no kick, g 3 at the caps; the knobs reach the scene; the layout across a section', () => {
  const { gl } = fakeGL();
  let sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  let m = run(sc, 8 * 30, { g: 0, beats0: 0.5 });
  assert.equal(m.swingPeak, 0); assert.equal(m.flarePeak, 0); assert.equal(m.rings, 0); assert.equal(m.beat.g, 0);
  assert.ok(m.snares > 0, 'g 0 still steps the lasers (not a beat term: a picture change)'); sc.dispose();
  sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  m = run(sc, 8 * 30, { g: 3, beats0: 0.5 }); assert.equal(m.beat.kick, M.BEAT.KICK_CAP); assert.ok(m.swingPeak <= M.SWING.CAP && m.flarePeak <= M.BEAT.FLARE_CAP); sc.dispose();
  sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  for (const [ctl, key, v] of [[{ swing: 0 }, 'swing', M.KNOB.SWING[0]], [{ swing: 1 }, 'swing', M.KNOB.SWING[1]], [{ haze: 0 }, 'haze', M.KNOB.HAZE[0]], [{ haze: 1 }, 'haze', M.KNOB.HAZE[1]],
    [{ disc: 0 }, 'spokes', 24], [{ disc: 1 }, 'spokes', 48]]) assert.equal(run(sc, 2, { ctl })[key], v, JSON.stringify(ctl));
  m = run(sc, 2, { beats0: 4 * 24 }); assert.equal(m.layout, 1); assert.equal(sc.qa.view.section, 1);
  sc.dispose();
});

test('39 buttons: turn starts the next section now, pulse is a kick by hand, freeze holds the beams while down', () => {
  const { gl } = fakeGL(), sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  run(sc, 30, { beats0: 4 * 5 });
  assert.equal(sc.press(1), true); let m = run(sc, 1, { beats0: 4 * 5 + 1, lanes: false });
  assert.equal(m.turns, 1); assert.equal(m.section, 1); assert.equal(m.layout, 0.5, 'the turn opens from the layout it left');
  m = run(sc, 2 * 30, { beats0: 4 * 5 + 1.1, lanes: false }); assert.ok(m.turnGlow > 0.5 && m.layout > 0.5 && m.layout < 1, `amber, moving towards open sky: ${m.turnGlow} ${m.layout}`);
  // pulse in silence
  m = run(sc, 300, { t0: 40, beats0: 200, w: 0, lanes: false }); const rings = m.rings;
  sc.press(2); m = run(sc, 10, { t0: 45, beats0: 210, w: 0, lanes: false });
  assert.equal(m.pulses, 1); assert.equal(m.rings, rings + 1); assert.ok(m.swingNow > 0.05 && m.flareNow > 0.3, 'it swings and flares');
  // freeze: the angles hold while it is down, move again after the release
  sc.press(3); run(sc, 1, { t0: 50, beats0: 220 });
  const held = JSON.stringify(sc.qa.metrics.swingNow); run(sc, 60, { t0: 50.02, beats0: 220.03 });
  assert.equal(JSON.stringify(sc.qa.metrics.swingNow), held, 'held'); assert.equal(sc.qa.metrics.frozen, true);
  sc.release(3); run(sc, 60, { t0: 52, beats0: 224 }); assert.equal(sc.qa.metrics.frozen, false);
  assert.equal(sc.press(4), false, 'no fourth trigger');
  assert.equal(sc.trigger('pulse'), true); assert.equal(sc.trigger('nothing'), false);
  sc.dispose();
});

test('39 conventions: clock time, seeded, nothing downloaded, loud errors, #85 manifest, CONTROLS for stages 1-2, its own HOST', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|url\(|\.png|\.jpg/.test(src), `${name}: nothing downloaded`);
  }
  assert.ok(!/sin\(\s*dot/.test(SCENE), 'no sin hash');
  assert.match(SCENE, /checkFramebufferStatus/); assert.match(SCENE, /getShaderInfoLog/); assert.match(SCENE, /EXT_color_buffer_float/);
  assert.deepEqual(MACROS.map(m => m.name), ['swing', 'haze', 'disc', 'intensity']);
  assert.deepEqual(TRIGGERS.map(t => [t.name, t.mode]), [['turn', 'tap'], ['pulse', 'tap'], ['freeze', 'hold']]);
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']);
  assert.equal(checkControls(CONTROLS), null);
  assert.deepEqual(suggested(CONTROLS), { knob1: 'beat', knob2: 'swing', knob3: 'haze', knob4: 'disc', button1: 'turn', button2: 'pulse', button3: 'freeze', button4: null });
  assert.equal(S.intensityOf(0.5), 1);
  const sc = createScene();
  for (const k of ['init', 'resize', 'frame', 'press', 'release', 'dispose', 'reset', 'setRenderScale']) assert.equal(typeof sc[k], 'function', k);
  assert.equal(checkAdapter(HOST), null, 'HOST has an adapter\'s shape');
  assert.ok(!('39-psy-pulse' in ADAPTERS));
  assert.deepEqual(HOST.knobs, { swing: 2, haze: 3, disc: 4 }); assert.deepEqual(HOST.macroAliases, ['swing', 'haze', 'disc']);
  assert.deepEqual(HOST.drop, [16, 0]); assert.deepEqual(HOST.lanes, ['kick', 'snare']);
});

// ---------------------------------------------------------------- the scene host's contract
function fakeEl(id, all) {
  const listeners = {};
  const el = { id, tagName: 'DIV', children: [], textContent: '', value: '', className: '', style: {}, classList: { toggle() {}, contains() { return false; } },
    appendChild(c) { el.children.push(c); return c; }, addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); }, click() { for (const f of [...(listeners.click || [])]) f({ target: el }); },
    count: t => (listeners[t] || []).length, fire: (t, e = {}) => { for (const f of [...(listeners[t] || [])]) f({ target: el, preventDefault() {}, ...e }); } };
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
    count: t => (listeners[t] || []).length, fire: (t, e = {}) => { for (const f of [...(listeners[t] || [])]) f({ target: {}, preventDefault() {}, ...e }); }, __panic: { calm: r => calm.push(r) }, __panicError() {},
    __qaSectionDrop: (b, S_, d) => { const k = Math.floor(b / S_); return b - k * S_ < d ? k * S_ + d : (k + 1) * S_ + d; },
    tick(dt = 1000 / 60) { T += dt; const fs_ = [...rafs.values()]; rafs.clear(); for (const f of fs_) f(T); }, get pending() { return rafs.size; }, get calm() { return calm; } };
}
const QA_COMMON = ['errors', 'setMacro', 'pressTrigger', 'releaseTrigger', 'triggers', 'clock', 'beats', 'bars', 'bpm', 'beat', 'fakeBeatGain',
  'view', 'metrics', 'macros', 'triggerLog', 'triggerEnv', 'setRenderScale', 'frame', 'forceConfidence'];
async function boot(search) {
  const { gl, live, calls } = fakeGL();
  const win = fakeWin(`?s=39-psy-pulse${search}`), doc = fakeDoc(gl);
  const host = await bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) });
  return { win, doc, host, live, calls };
}

test('39 host: scene.html?s=39-psy-pulse starts through bootHost with its own HOST; __qa rows, knobs, HUD, drop, dispose', async () => {
  const { win, doc, host, live, calls } = await boot('&seed=7&beatKnob=1&swingKnob=2&hazeKnob=3&discKnob=4');
  assert.ok(!host.failed, String(host.errors)); assert.equal(host.scene, S.default);
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []); assert.deepEqual(win.calm, []);
  assert.ok(calls.drawArrays > 0, 'drew');
  assert.equal(doc.title, '39 · Psy Pulse'); assert.equal(doc.documentElement.style.props['--h3'], '#F41E8C');
  for (const k of [...QA_COMMON, 'psy', 'comfort']) assert.ok(k in win.__qa, `__qa.${k}`);
  const q = win.__qa.psy;
  assert.deepEqual(q.knobs, { beat: 1, swing: 2, haze: 3, disc: 4 }); assert.equal(q.swing, 1); assert.equal(q.spokes, 36);
  assert.ok(Number.isFinite(q.w) && Number.isFinite(q.act) && Number.isFinite(q.layout));
  assert.equal(win.__qa.beat.g, 1);
  assert.match(doc.els.get('hud').textContent, /^39 psy pulse · bar \d+\/16 · default · rings /);
  assert.equal(win.__qaNextDrop(3), 16);
  host.dispose();
  assert.equal(win.pending, 0); assert.equal(win.count('keydown'), 0); assert.equal(live.size, 0, 'dispose freed every GL object');
});

test('39 host: ?swing / ?haze / ?disc aliases, ?beatGain, no-beat (?qaConfidence=0)', async () => {
  const a = await boot('&swing=1&haze=0&disc=1&beatGain=0');
  assert.deepEqual(a.host.params.macro, [1, 0, 1, 0.5]);
  for (let i = 0; i < 20; i++) a.win.tick();
  const q = a.win.__qa.psy;
  assert.equal(q.swing, M.KNOB.SWING[1]); assert.equal(q.haze, M.KNOB.HAZE[0]); assert.equal(q.spokes, 48); assert.equal(a.win.__qa.beat.g, 0);
  a.host.dispose();
  const n = await boot('&qaConfidence=0');
  for (let i = 0; i < 3; i++) n.win.tick();
  assert.ok(n.win.__qa.psy.w < 0.05, `no-beat: w ${n.win.__qa.psy.w}`); assert.deepEqual(n.win.__qa.errors, []);
  n.host.dispose();
});

test('39 host: freeze is a hold on the page too: the C key holds until its keyup, #t3 while the pointer is down', async () => {
  const { win, doc, host } = await boot('');
  for (let i = 0; i < 3; i++) win.tick();
  win.fire('keydown', { key: 'c' }); win.tick();
  assert.equal(win.__qa.psy.frozen, true, 'C down: frozen');
  win.fire('keyup', { key: 'c' }); win.tick();
  assert.equal(win.__qa.psy.frozen, false, 'C up: released (no latch)');
  const t3 = doc.els.get('t3');
  assert.ok(t3, 'the page has a button for trigger 3');
  t3.fire('pointerdown'); win.tick(); assert.equal(win.__qa.psy.frozen, true, 'pointer down: frozen');
  t3.click(); win.tick(); assert.equal(win.__qa.psy.frozen, true, 'a click is not a toggle');
  t3.fire('pointerup'); win.tick(); assert.equal(win.__qa.psy.frozen, false, 'pointer up: released');
  t3.fire('pointerdown'); t3.fire('pointerleave'); win.tick(); assert.equal(win.__qa.psy.frozen, false, 'leaving the button releases it');
  // the controller's hold (stage 2) goes through pressTrigger / releaseTrigger
  host.controls.pressTrigger(3, 0, 'controller'); win.tick(); assert.equal(win.__qa.psy.frozen, true);
  host.controls.releaseTrigger(3, 'controller'); win.tick(); assert.equal(win.__qa.psy.frozen, false);
  // the other buttons still fire on a click
  doc.els.get('t2').click(); win.tick(); assert.equal(win.__qa.psy.pulses, 1);
  host.dispose();
  assert.equal(win.count('keyup'), 0, 'dispose takes its keyup listener off');
});
