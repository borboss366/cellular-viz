// 33 · Sushi Factory: the maths on experiments/33-sushi-factory-math.mjs (the route and its chutes, the step and its
// overshoot, a speed change only on an even beat, what a part has after each machine, the crowd's floor, the hero's
// flight and its dance: one turn, two beats of wiggle, with their caps), the scene module against a stand-in WebGL2 context, and the scene host's contract
// as the other hosted scenes meet it (bootHost with stand-ins, through the module's HOST).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/33-sushi-factory-math.mjs';
import * as S from '../../../experiments/33-sushi-factory.mjs';
import { createScene, MACROS, TRIGGERS, DETAIL, HOST } from '../../../experiments/33-sushi-factory.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('33-sushi-factory.mjs'), MATH = read('33-sushi-factory-math.mjs');
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ---------------------------------------------------------------- the line
test('33 route: three belts in a zigzag, a chute between them, continuous everywhere, off the right edge at the end', () => {
  for (let j = 0; j < 3; j++) for (let i = 0; i < M.SLOTS_PER_BELT; i++) {
    const r = M.routeXY(j * M.SLOTS_PER_BELT + i), x = j % 2 === 0 ? M.X_LEFT + i * M.D : M.X_RIGHT - i * M.D;
    assert.ok(close(r.x, x) && close(r.y, M.BELT_Y[j]) && r.drop === -1, `belt ${j} slot ${i}`);
  }
  assert.equal(M.routeXY(7.5).drop, 0.5); assert.ok(M.routeXY(7.5).x > M.X_RIGHT, 'the chute swings out past the end');
  assert.ok(M.routeXY(15.5).x < M.X_LEFT && M.routeXY(15.5).drop === 0.5);
  let prev = M.routeXY(-0.5);
  for (let p = -0.5; p <= M.ROUTE_END + M.EXIT_SLOTS; p += 0.01) {
    const r = M.routeXY(p);
    assert.ok(Math.hypot(r.x - prev.x, r.y - prev.y) < 0.03, `no jump at ${p.toFixed(2)}`);
    prev = r;
  }
  assert.ok(M.routeXY(M.ROUTE_END + M.EXIT_SLOTS).x > 16 / 9 + 0.05, 'gone past the right edge');
  // every machine stands over a belt slot, never over a chute
  for (const m of M.MACHINES) assert.equal(M.routeXY(m.slot).drop, -1, m.kind);
});

test('33 step: the belt moves in the first part of a step with a small overshoot, then stands; a jump-free speed change on an even beat', () => {
  assert.equal(M.moveCurve(0), 0); assert.ok(close(M.moveCurve(1), 1)); assert.ok(close(M.moveCurve(M.STEP.MOVE), 1));
  let peak = 0; for (let u = 0; u <= M.STEP.MOVE; u += 0.001) peak = Math.max(peak, M.moveCurve(u));
  assert.ok(peak > 1.03 && peak < 1.12, `overshoot ${peak}`);
  for (const u of [0.5, 0.7, 0.99]) { const b = M.beltOffset(3 + u, 1); assert.ok(close(b.O, 4), 'standing at the next slot'); assert.ok(b.dwell >= 0); }
  assert.ok(close(M.beltOffset(3.3, 0).O, 3.3), 'no beat: smooth'); assert.equal(M.beltOffset(3.2, 1).dwell, -1, 'moving: no work');
  assert.deepEqual(M.RATES.map((_, i) => M.rateOf(i / 3 + 0.01)), [0.5, 1, 2]);
  // the speed knob turned mid-bar: the count stays continuous and switches only at an even beat, on a whole step
  const st = M.stepsCreate();
  let prev = null, switchedAt = null;
  for (let f = 0; f < 600; f++) {
    const b = f / 30, want = b < 3.1 ? 1 : 2;
    M.stepsAdvance(st, b, want);
    if (prev !== null) assert.ok(st.c - prev >= 0 && st.c - prev <= 2 / 30 + 1e-9, `no jump at beat ${b}`);
    if (switchedAt === null && st.rate === 2) switchedAt = b;
    prev = st.c;
  }
  assert.ok(switchedAt >= 4 && switchedAt < 4.05, `switched at beat ${switchedAt}`);
  M.stepsAdvance(st, 30, 2); assert.ok(close(st.c % 1, 0, 1e-9), 'whole steps on the beat lines at the new rate');
});

test('33 parts: each machine adds its part when its work reaches the action point; the menu decides which machines work', () => {
  const nigiri = M.MENUS.findIndex(m => m.name === 'nigiri'), maki = M.MENUS.findIndex(m => m.name === 'maki'), gunkan = M.MENUS.findIndex(m => m.name === 'gunkan');
  assert.equal(M.partFlags(nigiri, 0, 0.9, 1), 0, 'an empty tray at the start');
  const actU = M.STEP.MOVE + M.ACT_AT * (1 - M.STEP.MOVE);
  assert.equal(M.partFlags(nigiri, 3, actU - 0.01, 1) & M.FLAG.PRESSED, 0, 'under the press, before it comes down');
  assert.ok(M.partFlags(nigiri, 3, actU + 0.01, 1) & M.FLAG.PRESSED, 'pressed when it is down');
  assert.ok(M.partFlags(nigiri, 3.6, 0.1, 1) & M.FLAG.PRESSED, 'and stays pressed');
  assert.equal(M.partFlags(nigiri, M.ROUTE_END, 0, 1), M.MENUS[nigiri].uses, 'finished: everything its menu uses');
  assert.equal(M.partFlags(nigiri, M.ROUTE_END, 0, 1) & (M.FLAG.NORI | M.FLAG.SLICED | M.FLAG.ROE), 0, 'nigiri: no nori, no blade, no roe');
  assert.ok(M.partFlags(maki, M.ROUTE_END, 0, 1) & M.FLAG.SLICED); assert.equal(M.partFlags(maki, M.ROUTE_END, 0, 1) & M.FLAG.TORCHED, 0);
  assert.ok(M.partFlags(gunkan, M.ROUTE_END, 0, 1) & M.FLAG.ROE);
  for (const m of M.MENUS) assert.ok(m.uses & M.FLAG.EYES && m.uses & M.FLAG.RICE, `${m.name}: rice and googly eyes`);
  // smooth (no beat): the same flags by the end, each landing a quarter slot before the machine's slot
  for (let k = 0; k < M.MENUS.length; k++) assert.equal(M.partFlags(k, M.ROUTE_END, 0, 0), M.partFlags(k, M.ROUTE_END, 0, 1));
  assert.ok(M.partFlags(nigiri, 3 - 0.24, 0, 0) & M.FLAG.PRESSED); assert.equal(M.partFlags(nigiri, 3 - 0.26, 0, 0) & M.FLAG.PRESSED, 0);
  // a machine works only with a part of a menu that uses it under it
  const menuOf = () => nigiri, ms = M.machineStates(1, 40, 1, menuOf, actU, 1);
  assert.equal(ms.find(m => m.kind === 'press').working, true); assert.equal(ms.find(m => m.kind === 'slicer').working, false, 'nigiri: the blade stands still');
  assert.ok(M.machineStates(1, 40, 1, menuOf, 0.1, 1).every(m => !m.working), 'nothing works while the belt moves');
});

test('33 crowd: seeded parts, the same for the same seed, dark never empty at crowd 0', () => {
  const menu = () => 0;
  const a = M.partsAt(5, 37.4, M.crowdFrac(0.6), menu), b = M.partsAt(5, 37.4, M.crowdFrac(0.6), menu), c = M.partsAt(6, 37.4, M.crowdFrac(0.6), menu);
  assert.deepEqual(a, b); assert.notDeepEqual(a.map(p => p.k), c.map(p => p.k));
  assert.equal(M.crowdFrac(0), M.CROWD.MIN); assert.equal(M.crowdFrac(1), 1);
  let min = Infinity;
  for (let O = 0; O < 400; O += 0.25) min = Math.min(min, M.partsAt(1, O, M.crowdFrac(0), menu).filter(p => p.pos <= M.ROUTE_END).length);
  assert.ok(min >= 3, `crowd 0: at least 3 parts on the line at any time (${min})`);
  assert.equal(M.partsAt(1, 50, 1, menu).filter(p => p.pos >= 0 && p.pos <= M.ROUTE_END).length, M.ROUTE_END + 1, 'crowd 1: every slot');
});

test('33 menu: one a section, all four in turn, the button moves it on', () => {
  const seen = new Set();
  for (let s = 0; s < 4; s++) seen.add(M.menuOf(3, s));
  assert.equal(seen.size, 4);
  assert.equal(M.menuOf(3, 0, 1), M.menuOf(3, 1)); assert.notEqual(M.menuOf(3, 0), M.menuOf(3, 1));
});

test('33 hero: from the end of the line to the centre in a beat, one turn, two beats of wiggle, once or twice, then off out of the frame', () => {
  assert.equal(M.HERO.BEATS, 8); assert.equal(M.ROUTINE, 3);
  // find one hero of each kind (seeded): one routine then off, or two
  const kinds = {};
  for (let n = 0; n < 40; n++) kinds[M.heroRepeats(1, n) ? 'twice' : 'once'] ??= n;
  assert.ok(kinds.once !== undefined && kinds.twice !== undefined, 'both kinds happen');
  const at = (n, a) => M.heroPhase(n * 8 + a, 0, 1);
  assert.deepEqual([0.5, 1.5, 2.5, 3.9, 4.5, 5.5, 7.5].map(a => at(kinds.once, a).stage), ['in', 'spin', 'wiggle', 'wiggle', 'out', 'gap', 'gap']);
  assert.deepEqual([0.5, 1.5, 2.5, 4.5, 5.5, 6.9, 7.5].map(a => at(kinds.twice, a).stage), ['in', 'spin', 'wiggle', 'spin', 'wiggle', 'wiggle', 'out']);
  assert.equal(at(kinds.twice, 4.5).routine, 1);
  const end = M.routeXY(M.ROUTE_END), p0 = M.heroPlace(1, M.heroPhase(0, 0, 1));
  assert.ok(close(p0.x, end.x) && close(p0.y, end.y) && close(p0.s, 1), 'starts as the part at the end of the line');
  const p1 = M.heroPlace(1, at(kinds.once, 1.5));
  assert.ok(close(p1.x, 0.5 * 16 / 9) && Math.abs(p1.y - 0.5) <= M.HERO.BOB + 1e-9 && p1.s === M.HERO.SCALE, 'in the centre');
  for (let n = 0; n < 12; n++) {
    const ph = M.heroPhase(n * 8 + M.heroPhase(n * 8, 0, n).outAt + M.HERO.OUT - 0.001, 0, n);
    assert.equal(ph.stage, 'out');
    const p = M.heroPlace(n, ph), r = 0.06 * p.s;
    assert.ok(p.x - r > 16 / 9 || p.x + r < 0 || p.y - r > 1 || p.y + r < 0, `hero ${n} left the frame (${p.x.toFixed(2)}, ${p.y.toFixed(2)})`);
  }
});

test('33 dance: exactly one turn on the beat (upright after it), the wiggle eases in and out, caps hold, g 0 still', () => {
  const ph = sa => ({ stage: 'spin', sa }), wg = sa => ({ stage: 'wiggle', sa });
  assert.equal(M.heroPose(ph(0), 0).angle, 0); assert.ok(close(M.heroPose(ph(0.5), 0).angle, 0.5));
  assert.ok(close(M.heroPose(ph(0.999999), 0).angle, 1, 1e-6) || M.heroPose(ph(0.999999), 0).angle < 1e-5, 'a whole turn');
  assert.ok(Math.abs(M.heroPose(wg(0), 0).angle) < 1e-9 && Math.abs(M.heroPose(wg(2), 0).angle) < 1e-9, 'upright at both ends of the wiggle');
  // the fastest turn: 1.5 turns a beat (smoothstep's peak) at w 1; at 180 bpm that is the cap, 4.5 turns a second
  let peak = 0; for (let x = 0; x < 1; x += 0.001) peak = Math.max(peak, (M.heroPose(ph(x + 0.001), 0).angle - M.heroPose(ph(x), 0).angle) / 0.001);
  assert.ok(peak <= 1.5 + 1e-3 && peak * 3 <= M.COMFORT.SPIN_CAP + 1e-2, `peak ${peak} turns a beat`);
  // no beat: the turn takes two beats and finishes in the wiggle's first beat
  assert.ok(close(M.heroPose(ph(0.5), 0, 1, 0).angle, M.smooth(0.25))); assert.ok(close(M.heroPose(wg(0.5), 0, 1, 0).angle, M.smooth(0.75), 1e-6));
  let rock = 0, lean = 0, sq = 0;
  for (let x = 0; x <= 2; x += 0.01) for (const g of [1, 3]) {
    const p = M.heroPose(wg(x), 0, g, 1, 1);
    rock = Math.max(rock, Math.abs(p.angle) * 2 * Math.PI); lean = Math.max(lean, Math.abs(p.shear)); sq = Math.max(sq, 1 - p.sy);
  }
  assert.ok(rock > 0.15 && rock <= M.HERO.ROCK_CAP + 1e-9, `rock ${rock}`); assert.ok(lean > 0.1 && lean <= M.HERO.LEAN_CAP + 1e-9); assert.ok(sq <= M.HERO.SQUASH_CAP + 1e-9);
  const z = [ph(0.5), wg(0.7)].map(p => M.heroPose(p, 0, 0, 1, 1));
  assert.ok(z.every(p => p.angle === 0 && p.shear === 0 && p.sy === 1), 'g 0: no turn, no wiggle, no squash');
  assert.equal(M.squashStep(0.2, 0.01, true), 1); assert.ok(M.squashStep(1, M.HERO.SQUASH_S, false) < 0.37);
  const bt = M.beatTerms(3); assert.ok(bt.strip <= M.BEAT.STRIP_CAP && bt.dust <= M.BEAT.DUST_CAP); assert.equal(M.beatTerms(0).strip, 0);
});

test('33 mix: every type on the line together, the featured one about 40 %, the rest shared; seeded per part', () => {
  for (let f = 0; f < 4; f++) {
    const n = [0, 0, 0, 0], N = 4000;
    for (let k = 0; k < N; k++) n[M.partMenu(1, k, f)]++;
    assert.ok(Math.abs(n[f] / N - M.FEATURED) < 0.04, `featured ${f}: ${n[f] / N}`);
    for (let o = 0; o < 4; o++) if (o !== f) assert.ok(Math.abs(n[o] / N - (1 - M.FEATURED) / 3) < 0.04, `other ${o}: ${n[o] / N}`);
  }
  assert.equal(M.partMenu(5, 77, 2), M.partMenu(5, 77, 2)); assert.equal(M.partMenu(5, 77, 6), M.partMenu(5, 77, 2), 'the featured index wraps');
});

test('33 turns: four ways (clockwise, anticlockwise, a flip over sideways, a somersault); the second routine another way', () => {
  const seen = new Set();
  for (let n = 0; n < 40; n++) {
    const a = M.heroTurn(1, n, 0), b = M.heroTurn(1, n, 1);
    assert.ok(M.TURNS.includes(a) && M.TURNS.includes(b)); assert.notEqual(a, b, `hero ${n}: ${a} twice`);
    seen.add(a);
  }
  assert.equal(seen.size, 4, 'all four ways happen');
  const ph = { stage: 'spin', sa: 0.25 };
  assert.ok(close(M.heroPose(ph, 0, 1, 1, 0, 'cw').angle, -M.smooth(0.25))); assert.ok(close(M.heroPose(ph, 0, 1, 1, 0, 'ccw').angle, M.smooth(0.25)));
  const h = M.heroPose({ stage: 'spin', sa: 0.5 }, 0, 1, 1, 0, 'flipH');
  assert.equal(h.angle, 0); assert.ok(close(h.sx, -1, 1e-9) && h.sy === 1, 'half way over: mirrored'); assert.ok(close(h.light, 1));
  const quarter = [...Array(1000).keys()].map(i => i / 1000).find(x => M.smooth(x) >= 0.25);   // a quarter turn: edge-on
  const e = M.heroPose({ stage: 'spin', sa: quarter }, 0, 1, 1, 0, 'flipV');
  assert.ok(Math.abs(e.sy) >= M.EDGE_MIN && Math.abs(e.sy) < 0.4 && e.light < 0.75, 'edge-on: thin, never 0, darker');
  for (const t of M.TURNS) assert.ok(close(M.heroPose({ stage: 'spin', sa: 0.5 }, 0, 1, 1, 0, t).travel, 0.5), `${t}: the same pace`);
});

test('33 colour: the knob runs from izakaya neon to a cold factory, each end its palette', () => {
  const a = M.paletteAt(0), b = M.paletteAt(1);
  for (const k of ['steel', 'strip', 'flame']) {
    M.hexToLinear(M.PALETTES[0][k]).forEach((x, i) => assert.ok(close(a[k][i], x, 1e-4), `${k} at 0`));
    M.hexToLinear(M.PALETTES[1][k]).forEach((x, i) => assert.ok(close(b[k][i], x, 1e-4), `${k} at 1`));
  }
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
// n frames at 120 bpm, 60 fps; the clock's kick on every beat (ages in s), as the host passes them
function run(sc, n, { t0 = 0, beats0 = 0, g = 1, w = 1, energy = () => ({ kick: 0, level: 0, bands: {} }), ctl = {}, kicks = true } = {}) {
  for (let f = 0; f < n; f++) {
    const t = t0 + f / 60, beats = beats0 + f / 30, prev = beats0 + (f - 1) / 30;
    const k = f > 0 && Math.floor(beats) > Math.floor(prev) ? [(beats - Math.floor(beats)) * 0.5] : [];
    sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: kicks ? k : [], beatWeight: w, energy: energy(f), controls: { beatGain: g, speed: 0.5, crowd: 0.6, colour: 0, intensity: 1, ...ctl } });
  }
  return sc.qa.metrics;
}

test('33 scene: init, a minute of frames (every machine works, the heroes fly, the kicks spin them), triggers, no-beat, silence, dispose frees every GL object', () => {
  const { gl, live, calls } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 960, height: 540, seed: 1 });
  assert.ok(live.size > 0); assert.equal(sc.qa.renderScale, 0.5);
  // 64 bars: all four menus pass, so every machine has a menu that uses it
  let m = run(sc, 64 * 4 * 30, { beats0: 0.001 });
  assert.equal(calls.drawArrays, 64 * 4 * 30 * 6, 'the scene, 4 downsamples, the final pass');
  for (const k of M.MACHINES.map(x => x.kind)) assert.ok(m.worked[k] > 0, `${k} worked`);
  assert.equal(m.flagsSeen, 1023, 'every part a machine makes was seen');
  assert.ok(m.heroes >= 31 && m.heroes <= 33, `a piece every 2 bars (${m.heroes})`);
  assert.ok(m.spinPeak > 2 && m.spinPeak <= M.HERO.SPIN_CAP, `one turn a beat (${m.spinPeak})`);
  assert.ok(m.turns >= m.heroes && m.turns <= 2 * m.heroes, `one or two turns a piece (${m.turns} for ${m.heroes})`);
  assert.ok(m.repeats > 0 && m.repeats < m.heroes, `some dance twice, some once (${m.repeats} of ${m.heroes})`);
  assert.ok(Object.keys(m.turnKinds).length === 4, `every way of turning (${JSON.stringify(m.turnKinds)})`);
  assert.ok(m.menusOnLine >= 3, `the types mixed on the line (${m.menusOnLine})`);
  assert.ok(m.maxStep <= M.COMFORT.MAX_SLOTS_PER_FRAME, `no part jumps (${m.maxStep})`);
  assert.ok(m.partsMin >= 10, `the line is full (${m.partsMin})`);
  // "next menu" and "order up" (refused while one spins, then a new piece at once)
  const menu0 = run(sc, 1, { t0: 599.9, beats0: 1024.1 }).menu; sc.press(2, 0, 1); m = run(sc, 1, { t0: 600, beats0: 1024.2 });
  assert.equal(m.menu, (menu0 + 1) % 4);
  run(sc, 30, { t0: 601, beats0: 1025 });
  assert.equal(sc.qa.metrics.heroStage, 'spin'); sc.press(1, 0, 2); run(sc, 1, { t0: 602, beats0: 1026.1 });
  assert.equal(sc.qa.triggerLog.at(-1).fired, false, 'refused while one dances');
  const gapAt = [5.5, 7.6].map(a => 1024 + a).find(b => ['out', 'gap'].includes(M.heroPhase(b, 0, 1).stage));
  run(sc, 60, { t0: 603, beats0: gapAt - 2 }); sc.press(1, 0, 3); m = run(sc, 1, { t0: 605, beats0: gapAt });   // the last one leaving
  assert.equal(sc.qa.triggerLog.at(-1).fired, true); assert.equal(m.heroStage, 'in', 'a new piece on its way');
  // g 0: no turn, no wiggle, the strips do not pulse
  m = run(sc, 120, { t0: 610, beats0: 1040, g: 0 });
  assert.equal(m.beat.strip, 0); assert.ok(m.strip < 1e-4, 'the last pulse died away'); assert.equal(m.spin, 0, 'g 0: it does not turn');
  // no-beat: the belts run smoothly, the music's kick squashes the piece
  const e0 = m.kicksFromEnergy;
  m = run(sc, 300, { t0: 620, beats0: 1050, w: 0, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }) });
  assert.ok(m.kicksFromEnergy - e0 >= 9, `energy kicks ${m.kicksFromEnergy - e0}`);
  assert.ok(close(m.offset, m.steps, 1e-9), 'smooth: the belt is where the count is');
  // silence: calm, the line still runs
  m = run(sc, 600, { t0: 640, beats0: 1070, w: 0, kicks: false });
  assert.ok(m.act < 0.1 && m.parts >= 10, `calm and never empty (${m.parts} parts)`);
  // a clock jump (forceDrop) starts the line again, nothing flies off
  const ms0 = sc.qa.metrics.maxStep; run(sc, 1, { t0: 660, beats0: 4000 }); assert.equal(sc.qa.metrics.maxStep, ms0, 'the jump moved no part');
  sc.dispose();
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  sc.dispose();
});

test('33 scene: the knob ends (rate, crowd, palette) reach the metrics; another size another target', () => {
  const { gl } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 1920, height: 1080, seed: 3 });
  for (const [ctl, k, v] of [[{ speed: 0 }, 'rate', 0.5], [{ speed: 1 }, 'rate', 2], [{ crowd: 0 }, 'crowdFrac', M.CROWD.MIN], [{ crowd: 1 }, 'crowdFrac', 1]]) {
    const m = run(sc, 2, { ctl }); assert.equal(m[k], v, JSON.stringify(ctl));
  }
  run(sc, 1, { ctl: { colour: 1 } }); assert.equal(sc.qa.view.palette, 'factory');
  run(sc, 1, { ctl: { colour: 0 } }); assert.equal(sc.qa.view.palette, 'izakaya');
  assert.deepEqual(sc.qa.view.render, [1920, 1080]);
  sc.setRenderScale(0.25); run(sc, 1); assert.deepEqual(sc.qa.view.render, [960, 540], 'the scene pass at twice the render scale');
  sc.dispose();
});

test('33 conventions: clock time, seeded, nothing downloaded, loud errors, #85 manifest, its own HOST', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|url\(|\.png|\.jpg/.test(src), `${name}: nothing downloaded`);
  }
  assert.ok(!/sin\(\s*dot/.test(SCENE), 'no sin hash');
  assert.match(SCENE, /checkFramebufferStatus/); assert.match(SCENE, /getShaderInfoLog/); assert.match(SCENE, /EXT_color_buffer_float/);
  assert.deepEqual(MACROS.map(m => m.name), ['speed', 'crowd', 'colour', 'intensity']);
  assert.deepEqual(TRIGGERS.map(t => t.key), ['Z', 'X'], 'not B or ` (panic.js), not W (the stage)');
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']);
  assert.equal(S.intensityOf(0.5), 1, 'the default intensity is the scene as built');
  const sc = createScene();
  for (const k of ['init', 'resize', 'frame', 'press', 'release', 'dispose', 'reset', 'setRenderScale']) assert.equal(typeof sc[k], 'function', k);
  assert.equal(checkAdapter(HOST), null, 'HOST has an adapter\'s shape');
  assert.ok(!('33-sushi-factory' in ADAPTERS), 'not in the host\'s table: it brings its own');
  assert.deepEqual(HOST.knobs, { speed: 2, crowd: 3, colour: 4 }); assert.deepEqual(HOST.macroAliases, MACROS.slice(0, 3).map(m => m.name));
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
  const win = fakeWin(`?s=33-sushi-factory${search}`), doc = fakeDoc(gl);
  const host = await bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) });
  return { win, doc, host, live, calls };
}

test('33 host: scene.html?s=33-sushi-factory starts through bootHost with its own HOST; __qa rows, knobs, HUD, drop, dispose', async () => {
  const { win, doc, host, live, calls } = await boot('&seed=7');
  assert.ok(!host.failed, String(host.errors)); assert.equal(host.scene, S.default);
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []); assert.deepEqual(win.calm, []);
  assert.ok(calls.drawArrays > 0, 'drew');
  assert.equal(doc.title, '33 · Sushi Factory'); assert.equal(doc.documentElement.style.props['--h3'], '#8cff5a');
  for (const k of [...QA_COMMON, 'sushi', 'comfort']) assert.ok(k in win.__qa, `__qa.${k}`);
  assert.deepEqual(win.__qa.comfort, { ...M.COMFORT });
  const q = win.__qa.sushi;
  assert.deepEqual(q.knobs, { beat: 1, speed: 2, crowd: 3, colour: 4 }); assert.equal(q.rate, 1); assert.equal(q.palette, 'izakaya');
  assert.ok(Number.isFinite(q.w) && Number.isFinite(q.act) && q.parts > 0);
  assert.deepEqual(Object.keys(q.controls), ['speed', 'crowd', 'colour', 'intensity', 'beatGain']);
  assert.equal(win.__qa.beat.g, 1);
  assert.deepEqual(win.__qa.macros.map(m => m.value), MACROS.map(m => m.default));
  assert.match(doc.els.get('hud').textContent, /^33 sushi factory · bar \d+\/16 · \w+ · 1 step a beat · \d+ parts · hero \w+/);
  assert.deepEqual(doc.els.get('triggers').children.map(b => b.textContent), ['Z order up', 'X next menu']);
  assert.equal(win.__qaNextDrop(5), 16, 'the drop: the next section\'s first bar');
  host.dispose();
  assert.equal(win.pending, 0); assert.equal(win.count('keydown'), 0); assert.equal(live.size, 0, 'dispose freed every GL object');
});

test('33 host: URL knobs and aliases, ?beatGain, no-beat (?qaConfidence=0)', async () => {
  const a = await boot('&speed=1&crowd=0&colour=1&beatGain=0');
  assert.deepEqual(a.host.params.macro, [1, 0, 1, 0.5]);
  for (let i = 0; i < 3; i++) a.win.tick();
  assert.equal(a.win.__qa.sushi.rate, 2); assert.equal(a.win.__qa.sushi.crowdFrac, M.CROWD.MIN); assert.equal(a.win.__qa.sushi.palette, 'factory');
  assert.equal(a.win.__qa.beat.g, 0); assert.equal(a.win.__qa.beat.strip, 0);
  a.host.dispose();
  const n = await boot('&qaConfidence=0');
  for (let i = 0; i < 3; i++) n.win.tick();
  assert.ok(n.win.__qa.sushi.w < 0.05, `no-beat: w ${n.win.__qa.sushi.w}`); assert.deepEqual(n.win.__qa.errors, []);
  n.host.dispose();
});
