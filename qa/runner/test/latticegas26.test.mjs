// 26 Lattice Gas as a set scene (the user's task of 29 Nov): the beat gain, the knobs, no-beat mode, seeded, capture
// and the slot life, on the scene module (experiments/26-lattice-gas.mjs) against a stand-in WebGL2 context, and the
// page's wiring. The engine's truths stay in fhp26.test.mjs; the picture is the runner's.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createScene, BEAT, ENERGY, FLARE, flareOf, flareSite, beatGainOf, beatTerms, kickEdit, mixBeat, energyOnset, pickup, pickupCreate, knobOr,
  densityOf, mixOf, MACROS } from '../../../experiments/26-lattice-gas.mjs';

const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const PAGE = read('26-lattice-gas.html'), SCENE = read('26-lattice-gas.mjs'), FHP = read('26-fhp.mjs');

// a stand-in context: every created object (and fence sync) is tracked until deleted; uniforms are logged by name
function fakeGL({ incomplete = false, badShader = false } = {}) {
  const live = new Set(), log = [];
  let id = 0;
  const gl = new Proxy({}, {
    get(_, k) {
      if (typeof k !== 'string') return undefined;
      if (k === 'FRAMEBUFFER_COMPLETE') return 36053;
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      if (k.startsWith('create') || k === 'fenceSync') return () => { const o = { kind: k === 'fenceSync' ? 'Sync' : k.slice(6), id: id++ }; live.add(o); return o; };
      if (k.startsWith('delete')) return o => { if (o) live.delete(o); };
      if (k === 'getShaderParameter') return () => !badShader;
      if (k === 'getProgramParameter') return () => true;
      if (k === 'getShaderInfoLog') return () => 'ERROR: 0:1: stand-in';
      if (k === 'checkFramebufferStatus') return () => (incomplete ? 36054 : 36053);
      if (k === 'getExtension') return () => ({});
      if (k === 'getUniformLocation') return (p, n) => n;
      if (k === 'getSyncParameter') return () => 'UNSIGNALED';
      return (...a) => { if (k.startsWith('uniform') || k === 'drawArrays') log.push([k, ...a.map(x => (ArrayBuffer.isView(x) ? Array.from(x) : x))]); };
    },
  });
  return { gl, live, log };
}
const CTL = { density: 0.25, tempo: 0.6, splash: 0.8, mix: 3, palette: 'prism', dotLum: 0.058, persist: 100, core: 1, bloom: 1.6, sat: 1.45,
  exposure: 1, burstSize: 8, nodes: 0.5, scene: 'auto', fieldGain: 1.85, emaMs: 150 };
// frames at 60 fps, 120 bpm from beats0; a kick every half beat, the kick envelope and hats moving
function run(sc, n, { f0 = 0, ctl = {}, extra = () => ({}), kicks = f => (f % 15 === 0 ? 1 : 0) } = {}) {
  for (let f = f0; f < f0 + n; f++) {
    sc.frame({ beats: f / 30, bpb: 4, bpm: 120, controls: { ...CTL, ...ctl }, kicks: kicks(f), kick: Math.exp(-(f % 15) / 9), hat: (f % 7) / 7, now: f * 1000 / 60, ...extra(f) });
  }
  return sc.qa.metrics;
}
const uniform = (log, name) => log.filter(e => e[1] === name).map(e => e[2]);
// performance.now() stamps the opening burst (reset), so a still-for-still comparison pins it
function pinnedNow(fn) {
  const d = Object.getOwnPropertyDescriptor(performance, 'now');
  Object.defineProperty(performance, 'now', { value: () => 0, configurable: true, writable: true });
  try { return fn(); } finally { if (d) Object.defineProperty(performance, 'now', d); else delete performance.now; }
}
const digest = (log, sc) => crypto.createHash('sha1').update(JSON.stringify(log) + JSON.stringify(sc.qa.rings.map(({ t, ...r }) => r))).digest('hex');

test('26 beat gain: g 0 turns every beat term off, g 1 is today\'s coefficient exactly, g 3 stops at each cap', () => {
  for (const p of [0, 0.25, 0.5, 0.7, 1]) for (const h of [0, 3 / 7, 1]) {
    const one = beatTerms(1, p, h);
    // #598: bloom and gain are the flare's lifts (round the newest kick only)
    assert.equal(one.bloom, 1 * p); assert.equal(one.gain, 0.5 * p); assert.equal(one.sat, 0.3 * p); assert.equal(one.hat, 0.9 * h); assert.equal(one.kick, 1);
    const zero = beatTerms(0, p, h);
    assert.deepEqual([zero.bloom, zero.gain, zero.sat, zero.hat, zero.kick], [0, 0, 0, 0, 0]);
    const top = beatTerms(3, p, h);
    assert.ok(top.bloom <= BEAT.BLOOM_CAP && top.gain <= BEAT.GAIN_CAP && top.sat <= BEAT.SAT_CAP && top.hat <= BEAT.HAT_CAP);
    assert.equal(top.kick, BEAT.KICK_CAP);
  }
  const t = beatTerms(3, 1, 1);
  assert.deepEqual([t.bloom, t.gain, t.sat, t.hat], [2, 0.8, 0.6, 1.8], 'g 3 at a full kick and hat: the caps');
  assert.deepEqual([beatTerms(undefined).g, beatTerms(NaN).g, beatTerms(9).g, beatTerms(-1).g], [1, 1, 3, 0]);
  // the knob: ?beatGain wins, else clock.beatGain(n), else 1; clamped to 0..3 (clock.js BEAT_GAIN_MAX)
  assert.equal(beatGainOf(null, 1, 2.5), 2.5); assert.equal(beatGainOf(null, 1, 7), 3); assert.equal(beatGainOf(null, 1, null), 1);
  assert.equal(beatGainOf({ beatGain: () => null }, 1, null), 1); assert.equal(beatGainOf({ beatGain: n => (n === 1 ? 0 : 2) }, 1, null), 0);
  assert.equal(beatGainOf({ beatGain: () => { throw new Error('x'); } }, 1), 1); assert.equal(beatGainOf({ beatGain: () => 5 }, 1), 3);
  assert.equal(BEAT.G_MAX, 3);
});

test('26 beat gain: a kick\'s burst and stir, today\'s at strength 1, none below BEAT.ON, at most the drop\'s', () => {
  assert.deepEqual(kickEdit(1, 8, 64), { burstR: 8, stirSpin: 0.45, stirR: 64 / 12 });
  assert.equal(kickEdit(0, 8, 64), null); assert.equal(kickEdit(BEAT.ON / 2, 8, 64), null); assert.equal(kickEdit(NaN, 8, 64), null);
  const top = kickEdit(beatTerms(3).kick, 8, 64);
  assert.equal(top.burstR, 12, 'g 3: 1.5 x burstSize (the drop is 1.6 x)'); assert.equal(top.stirSpin, 0.6, 'the drop\'s spin');
  assert.ok(Math.abs(top.stirR - 64 / 10) < 1e-12, 'the drop\'s radius');
});

test('26 at gain 1 the scene is exactly as before: the same GL calls and uniforms as a host that passes no gain', () => {
  pinnedNow(() => {
    const a = fakeGL(), b = fakeGL(), sa = createScene(), sb = createScene();
    sa.init(a.gl, { width: 960, height: 540, seed: 1, lattice: 1024 }); sb.init(b.gl, { width: 960, height: 540, seed: 1, lattice: 1024 });
    run(sa, 1500);   // a host from before the set: no beatGain, no beatWeight, no energy
    run(sb, 1500, { ctl: { beatGain: 1 }, extra: f => ({ beatWeight: 1, energy: { kick: f % 20 < 3 ? 0.9 : 0, bands: { presence: 0.8, air: 0.8 } } }) });
    assert.equal(digest(a.log, sa), digest(b.log, sb));
    assert.ok(sa.qa.rings.filter(r => r.cause.startsWith('kick')).length >= 90, 'the kicks burst and stir');
    // and they are today's expressions of the kick envelope and the hats
    const kick = Math.exp(-(1499 % 15) / 9), hat = (1499 % 7) / 7, m = sb.qa.metrics.beat;
    // #598: the whole picture's bloom and gain no longer follow the kick; its lifts are the flare's, round the newest kick
    assert.equal(m.look.bloom, 1.6); assert.equal(m.look.gain, 1); assert.equal(m.look.sat, 1.45 * (1 + 0.3 * kick));
    assert.equal(m.look.flare[3], 1 * kick); assert.equal(m.look.flareGain, 0.5 * kick);
    assert.ok(m.look.flare[2] > 0 && m.look.flare[2] < 0.5, 'the flare is a spot, not the frame');
    assert.equal(uniform(b.log, 'uBloomGain').at(-1), 1.6);
    assert.equal(m.hat, 0.9 * hat);
    sa.dispose(); sb.dispose();
  });
});

test('26 at gain 0 the beat terms are off: no kick bursts or stirs, no lift; the drop and the gas go on', () => {
  const { gl } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 960, height: 540, seed: 1, lattice: 1024 });
  const before = sc.qa.rings.length;
  const m = run(sc, 16 * 4 * 30 + 60, { ctl: { beatGain: 0 } });   // past the first section line
  const causes = sc.qa.rings.slice(before).map(r => r.cause);
  assert.ok(!causes.some(c => c.startsWith('kick')), causes.join());
  assert.ok(causes.includes('drop'), 'the section drop stays (song structure, as Paint Pour\'s)');
  assert.deepEqual([m.beat.bloom, m.beat.gain, m.beat.sat, m.beat.hat], [0, 0, 0, 0]);
  assert.deepEqual([m.beat.look.bloom, m.beat.look.gain, m.beat.look.sat], [1.6, 1, 1.45]);
  assert.ok(m.beat.skipped > 100 && sc.qa.step > 1000, 'kicks skipped, the gas steps');
  // g 3: the micro view's bursts at 1.5 x burstSize; the fluid view's stirs (bars 0-3 of the song) at the drop's spin
  const g3 = createScene(); g3.init(fakeGL().gl, { width: 960, height: 540, seed: 1, lattice: 1024 });
  run(g3, 120, { ctl: { beatGain: 3 } });
  const s3 = g3.qa.rings.filter(r => r.cause === 'kick-stir');
  assert.ok(s3.length > 0 && s3.every(r => Math.abs(r.spin) === 0.6), 'g 3: stirs at the drop\'s spin');
  run(g3, 120, { f0: 120, ctl: { beatGain: 3, scene: 'F1' } });
  const k3 = g3.qa.rings.filter(r => r.cause === 'kick');
  assert.ok(k3.length > 0 && k3.every(r => r.radius === 12), 'g 3: bursts at 1.5 x burstSize');
  sc.dispose(); g3.dispose();
});

test('26 no-beat: below confidence the weight hands the beat terms to the energy; the energy\'s onsets burst', () => {
  assert.equal(mixBeat(1, 0.7, 0.2), 0.7); assert.equal(mixBeat(0, 0.7, 0.2), 0.2); assert.ok(Math.abs(mixBeat(0.5, 0.6, 0.2) - 0.4) < 1e-12);
  assert.equal(mixBeat(undefined, 0.7, 0.2), 0.7, 'no weight: the beat path');
  const o = { prev: 0, lastAt: -1e9 };
  assert.equal(energyOnset(o, 0.9, 0), true); assert.equal(energyOnset(o, 0.9, 0.01), false, 'held: one onset');
  assert.equal(energyOnset(o, 0.1, 0.05), false); assert.equal(energyOnset(o, 0.9, 0.1), false, `within ${ENERGY.GAP_S} s`);
  energyOnset(o, 0.1, 0.3); assert.equal(energyOnset(o, 0.9, 0.35), true);
  const energy = f => ({ kick: 0.9 * Math.exp(-(f % 30) / 6), level: 0.4, bands: { presence: 0.6, air: 0.4 } });
  const { gl } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 960, height: 540, seed: 1, lattice: 1024 });
  let m = run(sc, 600, { extra: f => ({ beatWeight: 0, energy: energy(f) }) });
  assert.ok(m.beat.fromEnergy >= 18 && m.beat.kicks === m.beat.fromEnergy, `w 0: the bursts come from the energy alone (${m.beat.fromEnergy} of ${m.beat.kicks})`);
  const e = energy(599);
  assert.equal(m.beat.pulse, e.kick, 'the lift follows the energy kick'); assert.equal(m.beat.hat, 0.9 * 0.5, 'the sparks follow the highs');
  const k0 = m.beat.kicks;
  m = run(sc, 300, { f0: 600, extra: f => ({ beatWeight: 1, energy: energy(f) }) });
  assert.equal(m.beat.fromEnergy, k0, 'w 1: no energy bursts'); assert.equal(m.beat.kicks - k0, 20, 'the clock\'s kicks again');
  // a half-way weight (the bar-long fade) shrinks the clock's bursts
  const sh = createScene(); sh.init(fakeGL().gl, { width: 960, height: 540, seed: 1, lattice: 1024 });
  run(sh, 60, { ctl: { scene: 'F1' }, extra: () => ({ beatWeight: 0.5, energy: { kick: 0, bands: {} } }) });
  const half = sh.qa.rings.filter(r => r.cause === 'kick');
  assert.ok(half.length === 4 && half.every(r => r.radius === 4), 'w 0.5: the clock\'s bursts at half size');
  sc.dispose(); sh.dispose();
});

test('26 knobs: density, splash and mix on knobs 2-4 through the pick-up; the macros until a knob moves', () => {
  for (const [k, n] of [['beatKnob', 1], ['densityKnob', 2], ['splashKnob', 3], ['mixKnob', 4]]) assert.ok(PAGE.includes(`knobParam('${k}', ${n})`), k);
  for (const s of ["knobOrMacro('density', params.densityKnob, 0)", "knobOrMacro('splash', params.splashKnob, 2)", "knobOrMacro('mix', params.mixKnob, 3)"]) assert.ok(PAGE.includes(s), s);
  // the knob takes the macro's own 0..1, so its ends are the slider's ends
  assert.deepEqual([densityOf(0), densityOf(1), mixOf(0), mixOf(1)], [0.1, 0.4, 1, 6]);
  assert.deepEqual(MACROS.map(m => [m.name, m.default]), [['density', 0.5], ['tempo', 0.6], ['splash', 0.8], ['mix', 0.4]]);
  const knobs = [0.5, 0.9, 0.1, 0.3, null, null, null, null], clock = { knobs };
  const p = pickupCreate();
  assert.equal(knobOr(null, p, 2, 0.5), 0.5, 'no clock: the macro');
  assert.equal(knobOr({ knobs: null }, p, 2, 0.5), 0.5, 'metronome: no knobs');
  assert.equal(knobOr(clock, p, 2, 0.5), 0.5, 'left by the last scene: nothing until it moves');
  knobs[1] = 0.91; assert.equal(knobOr(clock, p, 2, 0.5), 0.5, 'within the pick-up\'s 0.02');
  knobs[1] = 0; assert.equal(knobOr(clock, p, 2, 0.5), 0, 'moved: the knob, down to 0');
  knobs[1] = 1; assert.equal(knobOr(clock, p, 2, 0.5), 1, 'and up to 1');
  assert.equal(knobOr(clock, p, 3, 0.8), 0.8, 'knob 3 has not moved');
  assert.equal(pickup(pickupCreate(), 9, knobs), null);
  // both ends of each knob run (the density's source and sink, the splash pass, the dye's passes)
  for (const ctl of [{ density: densityOf(0) }, { density: densityOf(1) }, { splash: 0 }, { splash: 1 }, { mix: mixOf(0) }, { mix: mixOf(1) }]) {
    const { gl, live } = fakeGL(), sc = createScene();
    sc.init(gl, { width: 960, height: 540, seed: 1, lattice: 1024 });
    const m = run(sc, 240, { ctl });
    assert.ok(sc.qa.view.target === (ctl.density ?? 0.25) && sc.qa.view.mix === (ctl.mix ?? 3) && sc.qa.view.contrast === (ctl.splash ?? 0.8), JSON.stringify(ctl));
    assert.ok(m.beat.kicks > 0);
    sc.dispose(); assert.equal(live.size, 0);
  }
});

test('26 seeded: no Math.random or Date.now; the same seed and inputs give the same frames, another seed another', () => {
  for (const [name, src] of [['scene', SCENE], ['engine', FHP], ['page', PAGE]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
  }
  pinnedNow(() => {
    const out = [1, 1, 2].map(seed => { const { gl, log } = fakeGL(), sc = createScene(); sc.init(gl, { width: 960, height: 540, seed, lattice: 1024 }); run(sc, 300); const d = digest(log, sc); sc.dispose(); return d; });
    assert.equal(out[0], out[1]); assert.notEqual(out[0], out[2]);
  });
});

test('26 slot life: init and dispose free every GL object (shaders and fence syncs too), ten times in a row', () => {
  const { gl, live, log } = fakeGL();
  for (let i = 0; i < 10; i++) {
    const sc = createScene();
    sc.init(gl, { width: 960, height: 540, seed: 1 + i, lattice: 1024 });
    assert.ok(live.size > 0);
    run(sc, 90);   // a fence sync is pending (the stand-in never signals): dispose must delete it
    assert.ok([...live].some(o => o.kind === 'Sync'));
    const kinds = new Set([...live].map(o => o.kind));
    for (const k of ['Texture', 'Framebuffer', 'Program', 'Buffer', 'VertexArray']) assert.ok(kinds.has(k), k);
    assert.ok(!kinds.has('Shader'), 'shaders deleted once linked');
    sc.dispose();
    assert.equal(live.size, 0, `switch ${i + 1}: left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
    const n = log.length; sc.frame({ beats: 9, bpb: 4, bpm: 120, controls: CTL, now: 9000 }); sc.dispose();
    assert.equal(log.length, n, 'a frame after dispose draws nothing'); assert.equal(live.size, 0);
  }
  // the first frames are not empty: the opening burst and the first steps
  const sc = createScene(); sc.init(fakeGL().gl, { width: 960, height: 540, seed: 1, lattice: 1024 });
  assert.equal(sc.qa.rings[0].cause, 'open'); run(sc, 60); assert.ok(sc.qa.step >= 8 && sc.qa.view.stepsThisFrame >= 0);
  sc.dispose();
});

test('26 errors are loud: a shader\'s info log and an incomplete framebuffer throw into the page\'s panic path', () => {
  assert.throws(() => createScene().init(fakeGL({ badShader: true }).gl, { lattice: 1024 }), /26 shader: ERROR: 0:1: stand-in/);
  assert.throws(() => createScene().init(fakeGL({ incomplete: true }).gl, { lattice: 1024 }), /26 framebuffer .* incomplete/);
  for (const s of ['getShaderInfoLog', 'getProgramInfoLog', 'checkFramebufferStatus']) assert.ok(SCENE.includes(s), s);
  for (const s of ["__panic.calm('init error')", "__panic.calm('no WebGL2')", 'window.__panicError']) assert.ok(PAGE.includes(s), s);
});

test('26 page: the set\'s defaults (shared clock and audio, capture), no-beat inputs, __qa.beat and the knobs', () => {
  for (const s of ['panic.js', 'clock.js', 'audio-in.js']) assert.ok(PAGE.includes(`<script src="${s}"></script>`), s);
  assert.ok(PAGE.includes("getContext('webgl2', { antialias: false, alpha: false"));
  // clock= and audio= reach clock.js and audio-in.js as on 24 Paint Pour (in= is audio-in's own)
  assert.ok(PAGE.includes("Clock.create({ source: q('clock') || 'metronome', settings: params })"));
  assert.ok(PAGE.includes("AudioIn.create({ clock: metronome, source: q('audio') || 'clock' }).start()"));
  for (const s of ['audio.frameStart(now)', 'audio.due(BEAT_LANES)', 'audio.read()', 'beatWeight: w, energy: A.energy', "audio.forceConfidence(num('qaConfidence', 0, 1))",
    'beatGainOf(metronome, params.beatKnob, params.beatGain)', 'get beat()', 'fakeBeatGain:', 'get knobs()', 'AudioIn.qa(audio, window.__qa)',
    'window.__qaNextDrop = b => window.__qaSectionDrop(b, 16, 0)']) assert.ok(PAGE.includes(s), s);
  // capture (panic.js): the stage is #wrap, the canvas #c, the HUD inside the stage and the panel beside it are
  // hidden, and Play is pressed by itself
  assert.ok(/<div id="wrap">\s*<canvas id="c"><\/canvas>\s*<div id="hud">/.test(PAGE));
  assert.ok(PAGE.includes('<button id="play">'));
  const panic = read('panic.js');
  assert.ok(panic.includes("get('capture') === '1'") && panic.includes('play.click()'));
});

test('26 the kick\'s flare (#598): a spot round the newest kick, never the frame; off at gain 0 and after a reset', () => {
  // the spot: the kick's site in the view's uv, its radius 1.25 x the kick's (at least 3 sites) as a share of the width
  // at the kick, at most 0.25 of the width
  assert.deepEqual(flareOf(null, 0, 0, 64, 960, 540, 1), [0.5, 0.5, 0.01, 0]);
  const site = flareSite(8, 4, 8, 64);   // axial (8, 4): world (10, 4 sqrt 3)
  assert.ok(Math.abs(site[0] - 10) < 1e-12 && Math.abs(site[2] - 10 / 64) < 1e-12, 'a burst of 8 sites: 10 sites of 64');
  assert.equal(flareSite(0, 0, 1, 64)[2], 3 / 64, 'at least 3 sites');
  const f = flareOf([10, 5, 10 / 64], 0, 0, 64, 960, 540, 0.7);
  assert.ok(Math.abs(f[0] - (10 / 64 + 0.5)) < 1e-12 && Math.abs(f[1] - (5 / 36 + 0.5)) < 1e-12 && f[2] === 10 / 64 && f[3] === 0.7);
  // review 1: a fluid view's stir (~158 sites of ~1900 across) kept into the micro view (64 across) with no new kick
  // keeps its size on the screen, it does not grow to 3 widths
  const stale = flareSite(0, 0, 158, 1900);
  assert.equal(flareOf(stale, 0, 0, 64, 960, 540, 1)[2], stale[2]); assert.ok(stale[2] < 0.15);
  assert.equal(flareOf([0, 0, 3], 0, 0, 64, 960, 540, 1)[2], FLARE.MAX_W, 'and never above the cap');
  assert.ok(flareSite(0, 0, 1.5 * 8, 64)[2] <= FLARE.MAX_W, 'a g 3 burst is under the cap');
  // in the scene: uFlare and uFlareGain carry it; at gain 0 both lifts are 0 whatever the kick
  for (const g of [0, 1]) {
    const { gl, log } = fakeGL(), sc = createScene();
    sc.init(gl, { width: 960, height: 540, seed: 1, lattice: 1024 });
    const m = run(sc, 900, { ctl: { beatGain: g } });
    const flares = l => l.filter(e => e[1] === 'uFlare').map(e => e.slice(2)), u4 = flares(log), ug = uniform(log, 'uFlareGain');
    assert.ok(u4.length >= 900 && ug.length >= 900, 'the flare\'s uniforms are set every frame');
    if (g === 0) { assert.ok(u4.every(v => v[3] === 0) && ug.every(v => v === 0), 'gain 0: no flare'); assert.equal(m.beat.look.flare[3], 0); }
    else { assert.ok(u4.some(v => v[3] > 0) && u4.every(v => v[2] <= FLARE.MAX_W), 'gain 1: a flare, a spot'); assert.ok(ug.some(v => v > 0)); }
    if (g === 1) { sc.reset(); run(sc, 1, { f0: 901, ctl: { beatGain: 1 }, kicks: () => 0, extra: () => ({ kick: 1 }) }); assert.equal(flares(log).at(-1)[3], 0, 'a reset forgets the last kick\'s site'); assert.equal(uniform(log, 'uFlareGain').at(-1), 0, 'and its gain lift'); }
    sc.dispose();
  }
});
