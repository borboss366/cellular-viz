// 30 · Glyph Rain (docs/done/CELLULAR_VIZ_BRIEF_GLYPH_RAIN.md): the brief's maths checks on experiments/30-glyph-rain-math.mjs
// (same seed same streams, one cell per division, a ring's radius against time, the push cap, two rings in a row
// apart, the break's shards back exactly, the density floor), the scene module against a stand-in WebGL2 context, and
// the scene host's contract as the other hosted scenes meet it (bootHost with stand-ins, through the module's HOST).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/30-glyph-rain-math.mjs';
import * as G from '../../../experiments/30-glyph-rain.mjs';
import { createScene, MACROS, TRIGGERS, DETAIL, HOST } from '../../../experiments/30-glyph-rain.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('30-glyph-rain.mjs'), MATH = read('30-glyph-rain-math.mjs');
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ---------------------------------------------------------------- the rain
test('30 grid: 80x27 cells of 12x20 px at 960x540, the same grid at 1080p', () => {
  assert.equal(M.colsFor(960, 540), 80); assert.equal(M.colsFor(1920, 1080), 80); assert.equal(M.ROWS, 27);
  assert.ok(close(960 / M.colsFor(960, 540), 12)); assert.ok(close(540 / M.ROWS, 20));
  assert.equal(M.colsFor(0, 0), 80); assert.ok(M.colsFor(1e5, 10) <= M.MAX_COLS);
});

test('30 streams: the same seed gives the same streams, another seed others', () => {
  const run = seed => { const f = M.densityFrac(0.5, 0.3), S = M.streamsCreate(seed, 80, 27, f); for (let i = 1; i <= 1200; i++) M.streamsAdvance(S, (i - 1) / 30, i / 30, 8, f); return S; };
  const a = run(7), b = run(7), c = run(8);
  for (const k of ['head', 'on', 'life', 'len', 'bright']) assert.deepEqual([...a[k]], [...b[k]], k);
  assert.deepEqual(a.traits, b.traits);
  assert.notDeepEqual([...a.head], [...c.head]);
  for (let col = 0; col < 80; col++) for (let life = 0; life < 20; life++) {
    const L = M.lifeOf(3, col, life);
    assert.ok(L.len >= 10 && L.len <= 25 && L.bright >= 0.4 && L.bright <= 1 && L.gap >= 0 && L.gap <= M.STREAM.GAP_MAX);
  }
  const T = M.columnTraits(5, 80), ranks = T.map(t => t.rank).sort((x, y) => x - y);
  ranks.forEach((r, i) => assert.ok(close(r, (i + 0.5) / 80)), 'the ranks are a permutation');
  assert.ok(new Set(T.map(t => t.factor)).size === 3, 'columns at three speeds');
});

test('30 streams: a stream advances exactly one cell per division of its own, at any frame rate, and not on a jump', () => {
  for (const spb of M.DIVISIONS) for (const fps of [30, 60, 144]) {
    const f = 1, S = M.streamsCreate(11, 80, 27, f);
    const per = S.traits.map(t => spb / t.factor), beatsPerFrame = 2 / fps;   // 120 bpm
    let b0 = 3.01;
    for (let i = 0; i < fps * 3; i++) {
      const b1 = b0 + beatsPerFrame, before = [...S.head], on0 = [...S.on], len0 = [...S.len];
      M.streamsAdvance(S, b0, b1, spb, f);
      for (let c = 0; c < 80; c++) {
        const n = Math.floor(b1 * per[c]) - Math.floor(b0 * per[c]);
        assert.ok(n <= 1 || fps === 30 || spb === 16, 'at most one division a frame except at the fastest');
        if (on0[c] && S.on[c] && before[c] + n - len0[c] + 1 < 27) assert.equal(S.head[c] - before[c], n, `spb ${spb} fps ${fps} col ${c}`);
      }
      b0 = b1;
    }
  }
  // one column alone (every 2nd eighth of a beat: lines at 0.25, 0.5, …): one step at each line, none between them
  const S = M.streamsCreate(2, 80, 27, 1), c = S.traits.findIndex(t => t.factor === 2);
  S.on[c] = 1; S.head[c] = 0; S.len[c] = 10;
  for (const [b0, b1, n] of [[0.01, 0.24, 0], [0.24, 0.26, 1], [0.26, 0.49, 0], [0.49, 0.51, 1], [0.51, 1.001, 2]]) {
    const h = S.head[c]; M.streamsAdvance(S, b0, b1, 8, 1); assert.equal(S.head[c] - h, n, `${b0} → ${b1}`);
  }
  for (const [b0, b1] of [[5, 4], [1, 5.5], [NaN, 2]]) { const h = [...S.head]; assert.equal(M.streamsAdvance(S, b0, b1, 8, 1), 0); assert.deepEqual([...S.head], h, 'no step on a jump'); }
  assert.equal(M.divisionOf(0), 4); assert.equal(M.divisionOf(0.5), 8); assert.equal(M.divisionOf(1), 16); assert.equal(M.divisionOf(NaN), 4);
});

test('30 streams: a stream ends past the bottom and a new one starts at the top; the light falls head to tail', () => {
  const S = M.streamsCreate(4, 80, 27, 1);
  S.on[0] = 1; S.head[0] = 30; S.len[0] = 12; S.running = M.runningCount(S);
  M.columnStep(S, 0, 1);
  assert.equal(S.head[0], 31); assert.equal(S.on[0], 1);
  for (let i = 0; i < 6; i++) M.columnStep(S, 0, 1);
  assert.equal(S.on[0], 1); assert.equal(S.head[0], 37, 'the tail still on the last row');
  M.columnStep(S, 0, 1);
  assert.equal(S.on[0], 0, 'the tail left the bottom'); assert.equal(S.life[0], 1);
  for (let i = 0; i < 8 && !S.on[0]; i++) M.columnStep(S, 0, 1);
  assert.equal(S.on[0], 1); assert.equal(S.head[0], 0, 'a new life at the top');
  assert.equal(M.cellLight(0, 12), 1); assert.equal(M.cellLight(12, 12), 0); assert.equal(M.cellLight(-1, 12), 0);
  for (let k = 1; k < 12; k++) assert.ok(M.cellLight(k, 12) < M.cellLight(k - 1, 12));
  assert.ok(M.cellLight(11, 12) < 0.02, 'almost nothing at the tail');
});

test('30 density: dark, never empty (a third of the columns always run at density 0), the bass and the knob lift it', () => {
  assert.equal(M.densityFrac(0, 0), M.DENSITY.FLOOR); assert.equal(M.densityFrac(0, 1), M.DENSITY.FLOOR, 'the bass does not lift density 0');
  assert.ok(close(M.densityFrac(1, 1), 1)); assert.ok(M.densityFrac(1, 0) < M.densityFrac(1, 1)); assert.ok(M.densityFrac(0.5, 0.5) > M.DENSITY.FLOOR);
  for (const seed of [1, 2, 3, 7, 99]) for (const spb of M.DIVISIONS) {
    const f = M.densityFrac(0, 0), S = M.streamsCreate(seed, 80, 27, f);
    let min = Infinity;
    for (let i = 1; i < 60 * 60 * 2; i++) { M.streamsAdvance(S, (i - 1) / 30, i / 30, spb, f); min = Math.min(min, S.running); assert.equal(S.running, M.runningCount(S)); }
    assert.ok(min >= Math.ceil(80 / 3), `seed ${seed} spb ${spb}: at least 27 of 80 run (${min})`);
  }
  const f1 = M.densityFrac(1, 1), S = M.streamsCreate(1, 80, 27, f1);
  let max = 0; for (let i = 1; i < 3600; i++) { M.streamsAdvance(S, (i - 1) / 30, i / 30, 16, f1); max = Math.max(max, S.running); }
  assert.ok(max >= 70, `density 1: nearly every column (${max})`);
});

// ---------------------------------------------------------------- the waves
test('30 rings: the radius grows with time at the tempo it started at (a beat to REACH; the bar\'s first a bigger, slower one)', () => {
  for (const bpm of [90, 120, 140]) {
    const R = M.ringsCreate();
    M.ringAdd(R, { seed: 1, t0: 10, amp: 1, bpm }); M.ringAdd(R, { seed: 1, t0: 10, amp: 1, bpm, big: true });
    const [r, big] = R.list, beat = 60 / bpm;
    assert.equal(M.ringRadius(r, 10), 0); assert.equal(M.ringRadius(r, 9), 0, 'not before it starts');
    assert.ok(close(M.ringRadius(r, 10 + beat), M.RING.REACH)); assert.ok(close(M.ringRadius(r, 10 + beat / 2), M.RING.REACH / 2), 'linear');
    assert.ok(close(M.ringRadius(big, 10 + M.RING.BIG_BEATS * beat), M.RING.BIG_REACH));
    assert.ok(big.speed < r.speed, 'the big ring is slower'); assert.ok(big.width > r.width && big.amp > r.amp, 'and larger');
    assert.ok(M.ringAlive(r, 10 + 0.99 * beat) && !M.ringAlive(r, 10 + 1.001 * beat), 'done after a beat');
    assert.equal(M.ringEnv(r, 10 + beat), 0, 'faded out at its reach');
  }
  const R = M.ringsCreate();
  assert.equal(M.ringAdd(R, { t0: 0, amp: 0 }), false, 'no ring at weight 0');
  for (let i = 0; i < 20; i++) M.ringAdd(R, { t0: i * 0.01, amp: 1 });
  assert.equal(R.list.length, M.RING.MAX);
  // no-beat: one ring per kick of the music
  const E = M.ringsCreate(); let n = 0;
  for (let f = 0; f < 300; f++) { const k = 0.9 * Math.exp(-(f % 30) / 9); if (M.energyOnset(E, k, f / 60)) n++; }
  assert.equal(n, 10);
});

test('30 rings: two rings in a row always start at different points (at least MIN_APART), from the seed', () => {
  for (const seed of [1, 2, 5, 77, 1000]) for (const aspect of [16 / 9, 4 / 3]) {
    const R = M.ringsCreate();
    let prev = null;
    for (let i = 0; i < 300; i++) {
      M.ringAdd(R, { seed, t0: i, amp: 1, aspect });
      const p = R.prev;
      assert.ok(p[0] >= 0 && p[0] <= aspect && p[1] >= 0 && p[1] <= 1, 'on screen');
      if (prev) assert.ok(Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= M.RING.MIN_APART - 1e-12, `seed ${seed} ring ${i}`);
      prev = p;
    }
  }
  assert.deepEqual(M.ringCentre(3, 9, [0.5, 0.5]), M.ringCentre(3, 9, [0.5, 0.5]), 'seeded');
  assert.notDeepEqual(M.ringCentre(3, 9, null), M.ringCentre(3, 10, null));
});

test('30 the wave: no cell moves further than the cap, at any gain and any pile of rings; g 0 moves nothing; g 1 as designed', () => {
  assert.deepEqual(M.beatTerms(1), { g: 1, push: M.BEAT.PUSH, bright: M.BEAT.BRIGHT, split: M.BEAT.SPLIT });
  for (const g of [undefined, null, NaN]) assert.equal(M.beatTerms(g).g, 1);
  assert.deepEqual(M.beatTerms(0), { g: 0, push: 0, bright: 0, split: 0 });
  const T3 = M.beatTerms(9);
  assert.equal(T3.g, 3); assert.equal(T3.push, M.BEAT.PUSH_CAP); assert.equal(T3.bright, M.BEAT.BRIGHT_CAP); assert.equal(T3.split, M.BEAT.SPLIT_CAP);
  const r = M.mulberry32(9);
  for (const g of [0, 1, 2, 3]) {
    const R = M.ringsCreate();
    for (let i = 0; i < 6; i++) M.ringAdd(R, { seed: 4, t0: 0.05 * i, amp: 1, big: i % 2 === 0 });   // six fronts close together
    let max = 0;
    for (let k = 0; k < 20000; k++) {
      const t = 0.3 + 0.4 * r(), w = M.waveAt(r() * 16 / 9, r(), R.list, t, M.beatTerms(g));
      const m = Math.hypot(w.dx, w.dy); max = Math.max(max, m);
      assert.ok(m <= M.BEAT.DISP_CAP + 1e-12, `g ${g}: ${m}`); assert.ok(w.front >= 0 && w.front <= 1);
    }
    if (g === 0) assert.equal(max, 0, 'g 0: nothing moves'); else assert.ok(max > 0.2, `g ${g}: the text bends (${max})`);
  }
  // the push is outward at the front, springs back behind it, and is gone well behind and ahead
  const R = M.ringsCreate(); M.ringAdd(R, { seed: 1, t0: 0, amp: 1, bpm: 120 });
  const ring = R.list[0], t = 0.25, rad = M.ringRadius(ring, t), at = d => M.waveAt(ring.x + d, ring.y, R.list, t, M.beatTerms(1)).dx;
  assert.ok(at(rad) > 0.3, 'out at the front'); assert.ok(at(rad - 1.8 * ring.width) < 0, 'back behind it');
  assert.ok(Math.abs(at(rad - 8 * ring.width)) < 1e-6 && Math.abs(at(rad + 8 * ring.width)) < 1e-6, 'nothing far from the front');
  assert.equal(M.pushProfile(0) <= 1, true); assert.equal(M.frontProfile(0), 1);
});

// ---------------------------------------------------------------- the break
test('30 the break: a few dozen shards, each slips at most CAP cells, and all return exactly over a bar', () => {
  for (const n of [0, 1, 2, 5]) {
    const lines = M.breakLines(3, n), seen = new Set();
    for (let y = 0; y <= 1; y += 1 / 270) for (let x = 0; x <= 16 / 9; x += 1 / 270) seen.add(M.shardOf(x, y, lines));
    assert.ok(seen.size >= 12 && seen.size <= 29, `break ${n}: ${seen.size} shards`);
    assert.deepEqual(M.breakLines(3, n), lines, 'seeded');
  }
  const off = M.shardOffsets(3, 0);
  for (let m = 0; m < 1 << M.BREAK.LINES; m++) { const d = Math.hypot(off[2 * m], off[2 * m + 1]); assert.ok(d <= M.BREAK.CAP + 1e-6 && d >= 0.5 * M.BREAK.MIN - 1e-6, `shard ${m}: ${d}`); }
  for (const bpb of [3, 4]) {
    const end = M.breakLength(bpb);
    assert.equal(end, 1 + bpb, 'the hold, then a bar');
    assert.equal(M.breakEnv(0, bpb), 0); assert.equal(M.breakEnv(-1, bpb), 0); assert.equal(M.breakEnv(M.BREAK.RISE_BEATS, bpb), 1); assert.equal(M.breakEnv(0.9, bpb), 1);
    let prev = 1;
    for (let a = 1; a < end; a += 0.01) { const e = M.breakEnv(a, bpb); assert.ok(e <= prev + 1e-12 && e >= 0, 'only back together'); prev = e; }
    for (const a of [end, end + 0.001, end + 100]) {
      assert.equal(M.breakEnv(a, bpb), 0);
      for (let m = 0; m < 1 << M.BREAK.LINES; m++) assert.deepEqual(M.shardOffsetAt(off, m, M.breakEnv(a, bpb)), [0, 0], 'exactly back');
    }
    assert.ok(M.breakEnv(end - 1e-3, bpb) < 1e-6, 'smoothly');
  }
  // at most once per 8 bars
  assert.equal(M.breakAllowed(null, 5), true); assert.equal(M.breakAllowed(0, 31.9), false); assert.equal(M.breakAllowed(0, 32), true);
  assert.equal(M.breakAllowed(0, 23.9, 3), false); assert.equal(M.breakAllowed(0, 24, 3), true); assert.equal(M.breakAllowed(64, 10), true, 'the clock went back (Play): allowed');
});

// ---------------------------------------------------------------- colour and characters
test('30 colour: five hues, the knob picks one, its top cycles by section; sets change every second section and on the button', () => {
  const lin = h => M.srgbToLinear(M.hexToSrgb(h));
  assert.deepEqual(M.HUES.map(h => h.hex), ['#ffb347', '#3fe0ff', '#ff4fa3', '#59ff8a', '#9a7bff']); assert.equal(M.ACCENT, '#f4fbff');
  M.HUE_LAB.forEach((lab, i) => M.oklabToLinear(lab).forEach((v, j) => assert.ok(close(v, lin(M.HUES[i].hex)[j], 1e-5))));
  assert.deepEqual([0, 0.2, 0.4, 0.6, 0.8, 0.89].map(k => M.hueOf(k, 0).index), [0, 1, 2, 3, 4, 4]);
  assert.equal(M.hueOf(0.5, 7).cycling, false); assert.equal(M.hueOf(0.5, 7).index, M.hueOf(0.5, 0).index, 'below the top: fixed');
  const cyc = [0, 1, 2, 3, 4, 5].map(s => M.hueOf(1, s, 1));
  assert.ok(cyc.every(h => h.cycling)); for (let s = 1; s < 6; s++) assert.equal(cyc[s].index, (cyc[s - 1].index + 1) % 5, 'the next hue each section');
  for (const s of M.SETS) assert.ok([...s.chars].length >= 16 && [...s.chars].length <= M.SET_SLOTS, s.name);
  assert.equal(M.setOf(1, 0), M.setOf(1, 1)); assert.notEqual(M.setOf(1, 1), M.setOf(1, 2)); assert.equal(M.setOf(1, 0, 1), (M.setOf(1, 0) + 1) % 4);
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
    sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: kicks ? k : [], beatWeight: w, energy: energy(f), controls: { beatGain: g, speed: 0.5, density: 0.5, colour: 1, intensity: 1, ...ctl } });
  }
  return sc.qa.metrics;
}

test('30 scene: init, frames with kicks (big rings on the 1), the section break, g 0, no-beat, silence, dispose frees every GL object', () => {
  const { gl, live, calls } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 960, height: 540, seed: 1 });
  assert.ok(live.size > 0); assert.equal(sc.qa.renderScale, 0.5);
  let m = run(sc, 300, { beats0: 0.001 });
  assert.equal(m.ringsStarted, 9, '9 kicks in 5 s after the first frame'); assert.ok(m.bigRings >= 2 && m.bigRings <= 3, `big rings ${m.bigRings}`);
  assert.ok(m.beat.now > 0 && m.peakDisp > 0.2 && m.peakDisp <= M.BEAT.DISP_CAP + 1e-9, `push ${m.peakDisp}`);
  assert.equal(sc.qa.view.cols, 80); assert.deepEqual(sc.qa.view.cell, [12, 20]); assert.equal(sc.qa.view.glyphs, 'stand-in', 'node: no canvas, the stand-in glyphs');
  assert.equal(m.division, 8); assert.equal(m.cycling, 1); assert.equal(calls.drawArrays, 300 * 6, 'the grid, 4 downsamples, the final pass');
  assert.equal(m.breaks, 0, 'no break at load');
  // the section's first bar: one break, then back together a bar later
  m = run(sc, 260, { t0: 5, beats0: 62 });
  assert.equal(m.breaks, 1); assert.ok(m.peakShift > 0.5 && m.peakShift <= M.BREAK.CAP + 1e-6, `shift ${m.peakShift}`);
  assert.equal(m.shift, 0, 'back exactly'); assert.equal(m.breakEnv, 0);
  // the button: refused within 8 bars of the last break, then allowed
  assert.equal(sc.press(1, 0, 9000), true); run(sc, 1, { t0: 9, beats0: 70 });
  assert.equal(sc.qa.triggerLog.at(-1).fired, false, 'within 8 bars');
  sc.press(1, 0, 9100); run(sc, 1, { t0: 9.1, beats0: 96.5 });
  assert.equal(sc.qa.triggerLog.at(-1).fired, true); assert.equal(sc.qa.metrics.breaks, 2);
  const set0 = sc.qa.metrics.set; sc.press(2, 0, 9200); run(sc, 1, { t0: 9.2, beats0: 96.6 });
  assert.equal(sc.qa.metrics.set, (set0 + 1) % 4, 'next character set');
  // g 0: rings start but push nothing
  const before = sc.qa.metrics.peakDisp;
  m = run(sc, 120, { t0: 12, beats0: 100, g: 0 });
  assert.equal(m.beat.push, 0); assert.equal(m.disp, 0); assert.equal(m.peakDisp, before);
  // g 3: under the cap
  m = run(sc, 120, { t0: 15, beats0: 104, g: 3 });
  assert.ok(m.peakDisp <= M.BEAT.DISP_CAP + 1e-9);
  // no-beat: the clock's kicks carry weight 0, the music's kick makes the rings
  const k0 = sc.qa.metrics.ringsStarted;
  m = run(sc, 300, { t0: 18, beats0: 110, w: 0, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5, bands: { sub: 0.5, kick: 0.5 } }) });
  assert.ok(m.ringsFromEnergy >= 9 && m.ringsStarted - k0 === m.ringsFromEnergy, `energy rings ${m.ringsFromEnergy}`);
  // silence: the rain falls, no rings, no break at the section line
  const k1 = sc.qa.metrics.ringsStarted, b1 = sc.qa.metrics.breaks;
  m = run(sc, 600, { t0: 30, beats0: 120, w: 0, kicks: false });
  assert.equal(m.ringsStarted, k1, 'no rings'); assert.equal(m.breaks, b1, 'no break in silence (bar 32 crossed)');
  assert.ok(m.act < 0.1 && m.running >= 27, `calm and never empty: ${m.running} running`);
  // a clock jump (forceDrop) steps nothing
  const heads = [...sc.qa.streams.head]; run(sc, 1, { t0: 45, beats0: 900 });
  assert.deepEqual([...sc.qa.streams.head], heads);
  sc.dispose();
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  sc.dispose();
});

test('30 scene: the knob ends (division, density, hue) reach the metrics; another size makes another grid', () => {
  const { gl } = fakeGL(), sc = createScene();
  sc.init(gl, { width: 1920, height: 1080, seed: 3 });
  for (const [ctl, k, v] of [[{ speed: 0 }, 'division', 4], [{ speed: 1 }, 'division', 16], [{ density: 0 }, 'densityFrac', M.DENSITY.FLOOR], [{ colour: 0 }, 'hue', 0], [{ colour: 0.8 }, 'hue', 4], [{ colour: 0 }, 'cycling', 0]]) {
    const m = run(sc, 2, { ctl }); assert.equal(m[k], v, JSON.stringify(ctl));
  }
  assert.deepEqual(sc.qa.view.render, [1920, 1080]);
  sc.setRenderScale(0.25); run(sc, 1); assert.deepEqual(sc.qa.view.render, [960, 540], 'the grid at twice the render scale');
  sc.resize(1440, 1080); run(sc, 1, { t0: 1 }); assert.equal(sc.qa.view.cols, M.colsFor(1440, 1080));
  sc.dispose();
});

test('30 conventions: clock time, seeded, no font files or downloads, loud errors, #85 manifest, its own HOST', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|FontFace|@font-face|url\(|\.woff|\.ttf|\.otf/.test(src), `${name}: no font file, nothing downloaded`);
  }
  assert.match(SCENE, /checkFramebufferStatus/); assert.match(SCENE, /getShaderInfoLog/); assert.match(SCENE, /EXT_color_buffer_float/);
  assert.match(SCENE, /monospace/);
  assert.deepEqual(MACROS.map(m => m.name), ['speed', 'density', 'colour', 'intensity']);
  assert.deepEqual(TRIGGERS.map(t => t.key), ['Z', 'X'], 'not B or ` (panic.js)');
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']);
  const sc = createScene();
  for (const k of ['init', 'resize', 'frame', 'press', 'release', 'dispose', 'reset', 'setRenderScale']) assert.equal(typeof sc[k], 'function', k);
  assert.equal(checkAdapter(HOST), null, 'HOST has an adapter\'s shape');
  assert.ok(!('30-glyph-rain' in ADAPTERS), 'not in the host\'s table: it brings its own');
  assert.deepEqual(HOST.knobs, { speed: 2, density: 3, colour: 4 }); assert.deepEqual(HOST.macroAliases, MACROS.slice(0, 3).map(m => m.name));
  assert.deepEqual(HOST.drop, [16, 0]); assert.deepEqual(HOST.lanes, ['kick']);
  assert.equal(G.drawAtlas().kind, 'stand-in'); assert.equal(G.drawAtlas(), G.drawAtlas(), 'drawn once');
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
    __qaSectionDrop: (b, S, d) => { const k = Math.floor(b / S); return b - k * S < d ? k * S + d : (k + 1) * S + d; },
    tick(dt = 1000 / 60) { T += dt; const fs = [...rafs.values()]; rafs.clear(); for (const f of fs) f(T); }, get pending() { return rafs.size; }, get calm() { return calm; } };
}
const QA_COMMON = ['errors', 'setMacro', 'pressTrigger', 'releaseTrigger', 'triggers', 'clock', 'beats', 'bars', 'bpm', 'beat', 'fakeBeatGain',
  'view', 'metrics', 'macros', 'triggerLog', 'triggerEnv', 'setRenderScale', 'frame', 'forceConfidence'];
async function boot(search, extra = {}) {
  const { gl, live, calls } = fakeGL();
  const win = fakeWin(`?s=30-glyph-rain${search}`), doc = fakeDoc(gl);
  Object.assign(win, extra);
  const host = await bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) });
  return { win, doc, host, live, calls };
}

test('30 host: scene.html?s=30-glyph-rain starts through bootHost with its own HOST; __qa rows, knobs, HUD, drop, dispose', async () => {
  const { win, doc, host, live, calls } = await boot('&seed=7');
  assert.ok(!host.failed, String(host.errors)); assert.equal(host.scene, G.default);
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []); assert.deepEqual(win.calm, []);
  assert.ok(calls.drawArrays > 0, 'drew');
  assert.equal(doc.title, '30 · Glyph Rain'); assert.equal(doc.documentElement.style.props['--h3'], '#ffb347');
  for (const k of [...QA_COMMON, 'glyph', 'comfort']) assert.ok(k in win.__qa, `__qa.${k}`);
  assert.deepEqual(win.__qa.comfort, { ...M.COMFORT });
  const q = win.__qa.glyph;
  assert.deepEqual(q.knobs, { beat: 1, speed: 2, density: 3, colour: 4 }); assert.equal(q.division, 8); assert.equal(q.cols, 80); assert.equal(q.rows, 27);
  assert.ok(Number.isFinite(q.w) && Number.isFinite(q.act)); assert.equal(q.cycling, 1);
  assert.deepEqual(Object.keys(q.controls), ['speed', 'density', 'colour', 'intensity', 'beatGain']);
  assert.equal(win.__qa.beat.g, 1); assert.equal(win.__qa.beat.knob, 1);
  assert.deepEqual(Object.keys(win.__modules), ['30-glyph-rain']);
  assert.deepEqual(win.__modules['30-glyph-rain'].triggers, TRIGGERS.map(t => ({ slot: t.slot, name: t.name })));
  assert.deepEqual(win.__qa.macros.map(m => m.value), MACROS.map(m => m.default));
  assert.match(doc.els.get('hud').textContent, /^30 glyph rain · bar \d+\/16 · \w+ · \w+ \(cycling\) · 1\/8 beat · \d+\/80 running/);
  assert.deepEqual(doc.els.get('triggers').children.map(b => b.textContent), ['Z break now', 'X next characters']);
  assert.equal(win.__qaNextDrop(5), 16, 'the drop: the next section\'s first bar');
  host.dispose();
  assert.equal(win.pending, 0); assert.equal(win.count('keydown'), 0); assert.equal(live.size, 0, 'dispose freed every GL object');
});

test('30 host: URL knobs and aliases, ?beatGain, no-beat (?qaConfidence=0) and capture (Play redone once)', async () => {
  const a = await boot('&speed=0&density=1&colour=0.4&speedKnob=5&beatGain=0');
  assert.deepEqual(a.host.params.macro, [0, 1, 0.4, 0.75]); assert.equal(a.host.params.speedKnob, 5);
  for (let i = 0; i < 3; i++) a.win.tick();
  assert.equal(a.win.__qa.glyph.division, 4); assert.equal(a.win.__qa.glyph.hue, 2); assert.equal(a.win.__qa.beat.g, 0); assert.equal(a.win.__qa.beat.push, 0);
  a.host.dispose();
  const n = await boot('&qaConfidence=0');
  for (let i = 0; i < 3; i++) n.win.tick();
  assert.ok(n.win.__qa.glyph.w < 0.05, `no-beat: w ${n.win.__qa.glyph.w}`); assert.deepEqual(n.win.__qa.errors, []);
  n.host.dispose();
  // capture: a stand-in clock (the real one needs an AudioContext to play)
  const clock = { playing: false, started: 0, knobs: Array(8).fill(null), read: () => ({ beats: 0 }), beatGain: () => null, start() { clock.playing = true; clock.started++; }, stop() { clock.playing = false; }, setMuted() {} };
  const { gl } = fakeGL(), win = fakeWin('?s=30-glyph-rain&capture=1'), doc = fakeDoc(gl);
  win.__capture = { on: true, played: true };
  const c = await bootHost({ window: win, document: doc, Clock: { create: () => clock }, AudioIn: RealAudioIn, importer: n => import(`../../../experiments/${n}.mjs`) });
  assert.ok(!c.failed, String(c.errors)); assert.equal(clock.started, 1, 'Play pressed once after the dynamic import');
  win.tick(); assert.deepEqual(win.__qa.errors, []);
  c.dispose();
});
