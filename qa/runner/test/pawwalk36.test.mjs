// 36 · Paw Walk: the maths on experiments/36-paw-walk-math.mjs (the path stays in the frame, a step is a stride,
// the gait alternates, the trail's fade, the beat terms and their caps, the knobs' ends, the palettes and the dusk
// knob's light), the scene module against a stand-in WebGL2 context, and the scene host's contract (bootHost with
// stand-ins, through the module's HOST).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/36-paw-walk-math.mjs';
import * as S from '../../../experiments/36-paw-walk.mjs';
import { createScene, MACROS, TRIGGERS, DETAIL, HOST } from '../../../experiments/36-paw-walk.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('36-paw-walk.mjs'), MATH = read('36-paw-walk-math.mjs');
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ---------------------------------------------------------------- the path and the gait
test('36 path: the walker stays in the frame (±16/9 by ±1) with room for a paw; it never turns on the spot', () => {
  for (let seed = 1; seed < 40; seed++) for (const k of [0, 1]) {
    const g = M.gaitOf(k), W = M.walkerAt(seed);
    for (let i = 0; i < 2000; i++) {
      const zoom = i % 300 < 24 ? M.ZOOM.STRIDE : 1, h0 = W.h, x0 = W.x, y0 = W.y;
      M.stepPrint(W, g, seed, zoom);
      assert.ok(Math.abs(W.x) < 1.45 && Math.abs(W.y) < 0.88, `seed ${seed} animal ${k} step ${i}: ${W.x.toFixed(2)}, ${W.y.toFixed(2)}`);
      assert.ok(close(Math.hypot(W.x - x0, W.y - y0), g.stride * zoom, 1e-9), 'a step is one stride');
      const turn = Math.abs(Math.atan2(Math.sin(W.h - h0), Math.cos(W.h - h0)));
      assert.ok(turn <= M.WALK.TURN_EDGE * g.stride * zoom / M.WALK.UNIT + 1e-9, `turn ${turn}`);
    }
  }
  const a = M.walkerAt(5), b = M.walkerAt(5); for (let i = 0; i < 50; i++) { M.walk(a, 0.2, 5); M.walk(b, 0.2, 5); } assert.deepEqual(a, b, 'seeded');
});

test('36 gait: left, right, left …, each to its side of the path; cat and dog at the knob ends; pace ends', () => {
  const W = M.walkerAt(3), g = M.gaitOf(0);
  let prev = null;
  for (let i = 0; i < 40; i++) {
    const p = M.stepPrint(W, g, 3);
    assert.ok(close(Math.hypot(p.x - W.x, p.y - W.y), g.gap, 1e-9));
    if (prev) assert.equal(p.side, -prev.side);
    assert.ok(p.size >= g.size * 0.95 && p.size <= g.size * 1.05);
    prev = p;
  }
  assert.deepEqual(M.stepPrint(M.walkerAt(3), g, 3), M.stepPrint(M.walkerAt(3), g, 3), 'seeded');
  assert.deepEqual(M.gaitOf(0), { size: M.CAT.SIZE, stride: M.CAT.STRIDE, gap: M.CAT.GAP });
  assert.deepEqual(M.gaitOf(1), { size: M.DOG.SIZE, stride: M.DOG.STRIDE, gap: M.DOG.GAP });
  assert.deepEqual([0, 0.2, 0.5, 0.74, 0.8, 1].map(M.paceRate), [0.5, 0.5, 1, 1, 2, 2]);
  const ps = M.pouncePrints(M.walkerAt(3), g, 3);
  assert.equal(ps.length, 4); assert.deepEqual(ps.map(p => p.side), [-1, 1, -1, 1]);
});

test('36 duck: it waddles beside the cat (never lost, never on top of it), inside the frame, a step to each paw, toed in', () => {
  for (let seed = 1; seed < 20; seed++) for (const k of [0, 1]) {
    const g = M.gaitOf(k), C = M.walkerAt(seed), D = M.duckAt(C, seed);
    let far = 0, n = 0; const ratios = [];
    for (let i = 0; i < 1500; i++) {
      const zoom = i % 300 < 24 ? M.ZOOM.STRIDE : 1;
      if (i % 97 === 50) M.pouncePrints(C, g, seed); else M.stepPrint(C, g, seed, zoom);
      for (let j = 0; j < M.DUCK.RATE; j++) {
        const x0 = D.x, y0 = D.y, p = M.duckStep(D, C, g.stride * zoom, (j + 0.5) / M.DUCK.RATE), d = Math.hypot(C.x - D.x, C.y - D.y);
        assert.ok(d < 0.7, `seed ${seed} animal ${k} step ${i}: the duck is ${d.toFixed(2)} from the cat`);
        assert.ok(Math.abs(p.x) < 1.6 && Math.abs(p.y) < 0.92, `seed ${seed} step ${i}: ${p.x.toFixed(2)}, ${p.y.toFixed(2)}`);
        { const st = Math.hypot(D.x - x0, D.y - y0) / (g.stride * zoom); ratios.push(st); assert.ok(st < (i % 97 === 50 ? 2.4 : 2), `seed ${seed} step ${i}: a duck step ${st.toFixed(2)} paw steps`); }
        assert.ok(p.duck && Math.abs(p.side * Math.atan2(Math.sin(p.ang - D.h), Math.cos(p.ang - D.h)) - M.DUCK.TOE_IN) < 0.07, 'toed in');
        if (d > 0.5) far++; n++;
      }
    }
    assert.ok(far / n < 0.02, `seed ${seed}: far ${far}/${n}`);
    // its steps are about the cat's: half of them within about a quarter of it
    ratios.sort((u, v) => u - v);
    const q = f => ratios[Math.floor(f * (ratios.length - 1))];
    assert.ok(q(0.25) > 0.6 && q(0.75) < 1.25, `seed ${seed}: duck steps ${q(0.25).toFixed(2)} … ${q(0.75).toFixed(2)}`);
  }
  const C = M.walkerAt(4), D = M.duckAt(C, 4), sides = [];
  for (let i = 0; i < 20; i++) { M.stepPrint(C, M.gaitOf(0), 4); sides.push(M.duckStep(D, C, 0.2, 0.5).side); }
  for (let i = 1; i < sides.length; i++) assert.equal(sides[i], -sides[i - 1], 'left, right');
  const pal = M.paletteAt(10), pd = M.paletteAt(10, 1);
  assert.ok(M.lumLinear(pal.duck) < 0.15 && Math.abs(M.lumLinear(pal.duck) - M.lumLinear(pal.ink)) < 0.05, 'the duck ink is as dark as the paw ink by day');
  assert.ok(M.lumLinear(pd.duck) > M.lumLinear(pd.a) * 3, 'and pale at dusk');
});

test('36 dance and play: the hop runs back down the trail and settles; the wiggle on the snare; particles fly out and go; drops; trotting', () => {
  assert.equal(M.hopEnv(-0.1), 0); assert.ok(close(M.hopEnv(M.DANCE.ATTACK), 1)); assert.ok(M.hopEnv(1) < 0.03, 'settled within a beat');
  for (let t = 0; t < 1; t += 0.01) assert.ok(close(M.hopOf(t + 10 * M.DANCE.WAVE, 10), M.hopOf(t, 0), 1e-12), 'the wave: rank 10 the same hop, a little later');
  assert.ok(M.hopOf(0.05, 0) > 0.9 && M.hopOf(0.05, 20) === 0, 'newest first');
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(k => M.isSnare(k)), [false, true, false, true, false, true]);
  assert.equal(M.wiggleOf(-1), 0); assert.ok(Math.abs(M.wiggleOf(2)) < 0.01);
  const BT = M.beatTerms(3); assert.equal(BT.hop, M.DANCE.HOP_CAP); assert.equal(BT.wiggle, M.DANCE.WIGGLE_CAP); assert.equal(M.beatTerms(0).hop, 0);
  const pr = { x: 0, y: 0, ang: 0, size: 0.1, i: 3 };
  const puff = M.puffOf(pr, 1);
  assert.equal(puff.length, M.PART.PUFF);
  for (const p of [...puff, M.splashOf(0, 0), ...M.heartsOf(0, 0, 1, 0), ...M.sparksOf(0, 0, 1, 0)]) {
    assert.equal(M.partAt(p, p.life), null, 'gone at the end of its life'); assert.equal(M.partAt(p, -0.1), null);
    const mid = M.partAt(p, p.life * 0.3); assert.ok(mid.a > 0.3 && mid.r > 0, JSON.stringify(p));
  }
  assert.ok(M.partAt(M.splashOf(0, 0), 0.5).r > M.partAt(M.splashOf(0, 0), 0.1).r, 'a splash grows');
  for (const h of M.heartsOf(0, 0, 1, 0)) assert.ok(M.partAt(h, 1.5).y > 0.1, 'hearts rise');
  assert.deepEqual([0, 1, 2, 3].map(M.dropAction), ['zoomies', 'pounce', 'zoomies', 'pounce']);
  assert.equal(M.busyNext(false, 0.5), false); assert.equal(M.busyNext(false, 0.7), true); assert.equal(M.busyNext(true, 0.5), true); assert.equal(M.busyNext(true, 0.3), false);
});

test('36 visitors: a dinosaur strides across in five giant prints, two beats apart; a pirate goes round a corner, boot and peg', () => {
  const kinds = new Set();
  for (let n = 0; n < 40; n++) for (const seed of [1, 2, 3]) {
    const kind = M.visitorKind(seed, n); kinds.add(kind);
    const ps = M.visitorPrints(kind, seed, n, 100);
    if (kind === 'dino') {
      assert.equal(ps.length, M.VISIT.DINO.N); assert.ok(ps.every(p => p.kind === M.VKIND.DINO && p.size > 0.3));
      assert.deepEqual(ps.map(p => p.at), [100, 102, 104, 106, 108]);
      assert.ok(Math.abs(ps[4].x - ps[0].x) > 2.5, 'across the page');
      for (const p of ps) assert.ok(Math.abs(p.y) < 0.75 && Math.abs(p.x) < 1.95, `${p.x}, ${p.y}`);
    } else {
      assert.equal(ps.length, M.VISIT.PIRATE.N); assert.deepEqual(ps.slice(0, 4).map(p => p.kind), [M.VKIND.BOOT, M.VKIND.PEG, M.VKIND.BOOT, M.VKIND.PEG]);
      // in a corner: every print within the corner's quarter of the frame
      const sx = Math.sign(ps[0].x), sy = Math.sign(ps[5].y);
      for (const p of ps) assert.ok(p.x * sx > 0.9 && p.y * sy > 0.2, `${p.x}, ${p.y}`);
      for (let k = 1; k < ps.length; k++) assert.ok(Math.hypot(ps[k].x - ps[k - 1].x, ps[k].y - ps[k - 1].y) < 0.2, 'small steps');
    }
  }
  assert.deepEqual([...kinds].sort(), ['dino', 'pirate']);
  assert.ok(M.visitAlpha(1) === 1 && M.visitAlpha(M.VISIT.AGE[1]) === 0 && M.visitAlpha(0.1) < 0.5 && M.visitAlpha(0.1, M.VKIND.BOOT) === 1, 'a giant print comes in over a third of a beat');
});

test('36 trail: the newest 20 full, gone by the 48th; a print fades over 12-24 bars; it lands at once; the stamp', () => {
  assert.ok(close(M.alphaOf(0, 1), 1) && close(M.alphaOf(19, 1), 1) && M.alphaOf(M.TRAIL.N, 1) === 0);
  for (let r = 1; r < 60; r++) assert.ok(M.alphaOf(r, 1) <= M.alphaOf(r - 1, 1));
  assert.ok(close(M.alphaOf(0, 40), 1) && M.alphaOf(0, M.TRAIL.AGE[1]) === 0);
  assert.ok(M.alphaOf(0, 0.05) === 1 && M.alphaOf(0, 0) < 0.01);
  assert.ok(close(M.pressOf(0, 0.22), 1.22) && M.pressOf(M.PRESS.BEATS, 0.22) === 1 && M.pressOf(0, 0) === 1);
  const r0 = M.ringAt(0, 1), r1 = M.ringAt(1, 1);
  assert.ok(r0.r < r1.r && r0.a > r1.a && M.ringAt(M.RING.END + 0.01, 1) === null && M.ringAt(-0.1, 1) === null);
  // a ring grows at most 2% of the frame's height in a frame (60 fps at 120 bpm)
  for (let a = 0; a + 1 / 30 <= M.RING.END; a += 1 / 30) assert.ok(M.ringAt(a + 1 / 30, 1).r - M.ringAt(a, 1).r < 0.04);
});

test('36 beat terms: g 1 as built, g 0 nothing, each term capped up to g 3', () => {
  const one = M.beatTerms(1), zero = M.beatTerms(0), top = M.beatTerms(3), bad = M.beatTerms(NaN);
  assert.ok(close(one.press, M.PRESS.AMP) && one.ring === 1);
  assert.ok(zero.press === 0 && zero.ring === 0);
  assert.ok(top.press === M.BEAT.PRESS_CAP && top.ring === M.BEAT.RING_CAP && M.beatTerms(9).g === 3);
  assert.deepEqual(bad, one);
});

test('36 palettes: a new pastel pair each 16 bars, turning over the last bar only; day is pastel, dusk is night; ink stands out at both ends', () => {
  assert.deepEqual([0, 63, 64, 128, 192, 256, -1].map(M.sectionOf), [0, 0, 1, 2, 3, 0, 3]);
  assert.equal(M.paletteAt(10).name, 'peach'); assert.equal(M.paletteAt(70).name, 'mint');
  assert.deepEqual(M.paletteAt(10).a, M.paletteAt(59.9).a, 'still until the last bar');
  assert.equal(M.paletteAt(60).fade, 0); assert.ok(M.paletteAt(62).fade > 0.4 && M.paletteAt(62).fade < 0.6);
  for (const b of [10, 70, 140, 200]) {
    const day = M.paletteAt(b, 0), night = M.paletteAt(b, 1);
    for (const k of ['a', 'b']) {
      const y = M.lumLinear(day[k]); assert.ok(y > 0.4 && y < 0.52, `day paper ${day.name}.${k}: linear luminance ${y} (the box's frame mean gate is 0.60)`);
      assert.ok(M.lumaSrgb(night[k]) < 0.32, `night paper ${night.name}.${k} ${M.lumaSrgb(night[k])}`);
      assert.ok(M.lumaSrgb(day[k]) - M.lumaSrgb(day.ink) > 0.4, `day ink on ${day.name}.${k}`);
      assert.ok(M.lumaSrgb(night.ink) - M.lumaSrgb(night[k]) > 0.4, `night ink on ${night.name}.${k}`);
    }
  }
  const d0 = M.paletteAt(10, 0); M.hexToLinear(M.PALETTES[0].ink).forEach((x, i) => assert.ok(close(d0.ink[i], x, 1e-4)));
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
    sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: kicks ? k : [], beatWeight: w, energy: energy(f), controls: { beatGain: g, animal: 0, pace: 0.5, dusk: 0, intensity: 1, ...ctl } });
  }
  return sc.qa.metrics;
}

test('36 scene: a paw a beat, a ring a kick, the page never bare; triggers; no-beat; silence; a seek; dispose frees every GL object', () => {
  const { gl, live, calls } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 960, height: 540, seed: 1 });
  assert.ok(live.size > 0); assert.equal(sc.qa.renderScale, 0.5);
  let m = run(sc, 64 * 30 + 1, { beats0: 0.5 });
  assert.equal(calls.drawArrays, 2 * (64 * 30 + 1), 'the paper and the final pass');
  assert.equal(m.steps, 64, `one paw a beat over 16 bars (${m.steps})`);
  assert.equal(m.duckSteps, 64, `a duck step a beat, on the off-beat (${m.duckSteps})`);
  assert.ok(m.duckAlive >= 24 && m.duckAlive <= M.DUCK_TRAIL.N, `duck feet ${m.duckAlive}`);
  // a ring each kick, plus the drop's pounce at beat 64 and a dinosaur's five if the first visitor is one
  assert.ok(m.kicks === 64 && m.rings >= 65 && m.rings <= 70, `kicks ${m.kicks} rings ${m.rings}`);
  assert.equal(m.autoPlays, 1, 'the drop at beat 64: they play'); assert.equal(m.visits, 1, 'a visitor 3 bars in');
  assert.ok(m.hopPeak > M.DANCE.HOP * 0.9 && m.hopPeak <= M.DANCE.HOP + 1e-9, `hop ${m.hopPeak}`);
  assert.ok(m.splashes === 64 && m.partsMade >= 64 * (M.PART.PUFF + 1), `splashes ${m.splashes} particles ${m.partsMade}`);
  assert.ok(m.minAlive >= 16, `the page is never bare (${m.minAlive})`);
  assert.ok(m.maxAlive <= M.TRAIL.N);
  assert.ok(close(m.pressPeak, 1 + M.PRESS.AMP, 0.02), `press ${m.pressPeak}`);
  assert.deepEqual(Object.keys(m.palettes), ['peach', 'mint'], 'the paper turns to the next pair');
  // zoomies: three times the steps for two bars; pounce: four paws at once and a ring
  const s0 = m.steps; sc.press(1, 0, 1); m = run(sc, 8 * 30, { t0: 100, beats0: 100.5 });
  assert.equal(m.zooms, 1); assert.ok(m.steps - s0 >= 23 && m.steps - s0 <= 24, `zoomies ${m.steps - s0}`);
  const r0 = m.rings; sc.press(2, 0, 2); m = run(sc, 3, { t0: 110, beats0: 120.2 });
  assert.equal(m.pounces, 2); assert.equal(m.rings - r0, 1); assert.equal(sc.qa.view.prints, M.TRAIL.N + 4 + M.DUCK_TRAIL.N);
  assert.equal(sc.press(5), false);
  // no-beat: the paws land on the music's own kicks
  const e0 = m.stepsFromEnergy;
  m = run(sc, 300, { t0: 120, beats0: 240, w: 0, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }) });
  assert.ok(m.stepsFromEnergy - e0 >= 9, `energy steps ${m.stepsFromEnergy - e0}`);
  // silence: the animal stops, the trail stays a while
  const s1 = m.steps; m = run(sc, 600, { t0: 140, beats0: 260, w: 0, kicks: false });
  assert.equal(m.steps, s1); assert.ok(m.act < 0.1 && m.alive >= 8, `act ${m.act} alive ${m.alive}`);
  // a clock jump (forceDrop): nothing lands at once
  const s2 = run(sc, 2, { t0: 160, beats0: 300 }).steps; m = run(sc, 2, { t0: 161, beats0: 4000 }); assert.equal(m.steps, s2);
  sc.dispose();
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  sc.dispose();
});

test('36 scene: g 0 walks without stamps or rings; g 3 at the caps; the pace knob\'s ends; no burst when the pace changes', () => {
  const { gl } = fakeGL();
  let sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  let m = run(sc, 16 * 30, { g: 0, beats0: 0.5 }); assert.equal(m.steps, 16); assert.equal(m.pressPeak, 1); assert.equal(m.ringPeak, 0); sc.dispose();
  sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  m = run(sc, 16 * 30, { g: 3, beats0: 0.5 }); assert.ok(close(m.pressPeak, 1 + M.BEAT.PRESS_CAP, 0.02) && m.ringPeak === M.BEAT.RING_CAP); sc.dispose();
  for (const [pace, n] of [[0, 8], [1, 31]]) {
    sc = createScene(); sc.init(gl, { width: 960, height: 540 });
    m = run(sc, 16 * 30, { ctl: { pace }, beats0: 0.5 }); assert.equal(m.steps, n, `pace ${pace}`); sc.dispose();
  }
  sc = createScene(); sc.init(gl, { width: 960, height: 540 });
  run(sc, 30, { ctl: { pace: 0 }, beats0: 0.5 }); const s = sc.qa.metrics.steps;
  m = run(sc, 1, { ctl: { pace: 1 }, t0: 1, beats0: 1.53 }); assert.equal(m.steps, s, 'turning the pace up lands nothing at once');
  sc.dispose();
});

test('36 scene: the knob ends reach the metrics; another size another target', () => {
  const { gl } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 1920, height: 1080, seed: 3 });
  for (const [ctl, k, v] of [[{ animal: 0 }, 'size', M.CAT.SIZE], [{ animal: 1 }, 'size', M.DOG.SIZE], [{ pace: 0 }, 'pace', 0.5], [{ pace: 1 }, 'pace', 2], [{ dusk: 1 }, 'dusk', 1], [{ dusk: 0 }, 'dusk', 0]]) {
    const m = run(sc, 2, { ctl }); assert.equal(m[k], v, JSON.stringify(ctl));
  }
  assert.deepEqual(sc.qa.view.render, [960, 540], 'drawn at the render scale');
  sc.setRenderScale(1); run(sc, 1); assert.deepEqual(sc.qa.view.render, [1920, 1080]);
  sc.dispose();
});

test('36 conventions: clock time, seeded, nothing downloaded, loud errors, #85 manifest, its own HOST', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|url\(|\.png|\.jpg/.test(src), `${name}: nothing downloaded`);
  }
  assert.ok(!/sin\(\s*dot/.test(SCENE), 'no sin hash');
  assert.match(SCENE, /checkFramebufferStatus/); assert.match(SCENE, /getShaderInfoLog/); assert.match(SCENE, /EXT_color_buffer_float/);
  assert.deepEqual(MACROS.map(m => m.name), ['animal', 'pace', 'dusk', 'intensity']);
  assert.deepEqual(TRIGGERS.map(t => t.key), ['Z', 'X', 'C'], 'not B or ` (panic.js), not W (the stage)');
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']);
  assert.equal(S.intensityOf(0.5), 1);
  const sc = createScene();
  for (const k of ['init', 'resize', 'frame', 'press', 'release', 'dispose', 'reset', 'setRenderScale']) assert.equal(typeof sc[k], 'function', k);
  assert.equal(checkAdapter(HOST), null, 'HOST has an adapter\'s shape');
  assert.ok(!('36-paw-walk' in ADAPTERS));
  assert.deepEqual(HOST.knobs, { animal: 2, pace: 3, dusk: 4 }); assert.deepEqual(HOST.macroAliases, MACROS.slice(0, 3).map(m => m.name));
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
  const win = fakeWin(`?s=36-paw-walk${search}`), doc = fakeDoc(gl);
  const host = await bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) });
  return { win, doc, host, live, calls };
}

test('36 host: scene.html?s=36-paw-walk starts through bootHost with its own HOST; __qa rows, knobs, HUD, drop, dispose', async () => {
  const { win, doc, host, live, calls } = await boot('&seed=7');
  assert.ok(!host.failed, String(host.errors)); assert.equal(host.scene, S.default);
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []); assert.deepEqual(win.calm, []);
  assert.ok(calls.drawArrays > 0, 'drew');
  assert.equal(doc.title, '36 · Paw Walk'); assert.equal(doc.documentElement.style.props['--h3'], '#ff9ec4');
  for (const k of [...QA_COMMON, 'paws', 'comfort']) assert.ok(k in win.__qa, `__qa.${k}`);
  const q = win.__qa.paws;
  assert.deepEqual(q.knobs, { beat: 1, animal: 2, pace: 3, dusk: 4 }); assert.equal(q.animal, 0); assert.equal(q.pace, 1); assert.equal(q.dusk, 0); assert.equal(q.palette, 'peach');
  assert.ok(Number.isFinite(q.w) && Number.isFinite(q.act) && q.alive >= 16);
  assert.deepEqual(Object.keys(q.controls), ['animal', 'pace', 'dusk', 'intensity', 'beatGain']);
  assert.equal(win.__qa.beat.g, 1);
  assert.match(doc.els.get('hud').textContent, /^36 paw walk · bar \d+\/16 · 32 prints/);
  assert.deepEqual(doc.els.get('triggers').children.map(b => b.textContent), ['Z zoomies', 'X pounce', 'C visitor']);
  assert.equal(win.__qaNextDrop(3), 16, 'the drop: the paper turns every 16 bars');
  host.dispose();
  assert.equal(win.pending, 0); assert.equal(win.count('keydown'), 0); assert.equal(live.size, 0, 'dispose freed every GL object');
});

test('36 host: URL knobs and aliases, ?beatGain, no-beat (?qaConfidence=0)', async () => {
  const a = await boot('&animal=1&pace=1&dusk=1&beatGain=0');
  assert.deepEqual(a.host.params.macro, [1, 1, 1, 0.5]);
  for (let i = 0; i < 3; i++) a.win.tick();
  const q = a.win.__qa.paws;
  assert.equal(q.animal, 1); assert.equal(q.pace, 2); assert.equal(q.dusk, 1); assert.equal(q.size, M.DOG.SIZE);
  assert.equal(a.win.__qa.beat.g, 0);
  a.host.dispose();
  const n = await boot('&qaConfidence=0');
  for (let i = 0; i < 3; i++) n.win.tick();
  assert.ok(n.win.__qa.paws.w < 0.05, `no-beat: w ${n.win.__qa.paws.w}`); assert.deepEqual(n.win.__qa.errors, []);
  n.host.dispose();
});
