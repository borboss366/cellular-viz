// 32 · Crab Walk (docs/CELLULAR_VIZ_BRIEF_CRAB_WALK.md): the brief's maths checks on experiments/32-crab-walk-math.mjs
// (the same crowd for the same seed; a planted foot stays put until it lifts; a claw fully shut at the beat's time
// within a frame at 100, 128 and 174 BPM; left and right alternate, the bar's first beat both; the beat knob's share;
// a crab leaving one edge enters at the other; the wave reaches each crab once; every row filled at the lowest crowd;
// far row first; every float in its range over minutes at several knob settings; no-beat and silence), each printing
// its numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../../experiments/32-crab-walk-math.mjs';

const { LAYOUT: L, CRAB_FLOATS: F } = M;
const FRAME = 1 / 60;
const log = (...a) => console.log('  32 crab:', ...a);
const ENERGY_ON = { kick: 0.2, bass: 0.5, highs: 0.4, level: 0.5 }, QUIET = { kick: 0, bass: 0, highs: 0, level: 0 };

// a run at fps from t0: step(f, t, beats) may change the input; returns nothing, calls each(W, t, beats) after a step
function run(W, { secs, bpm = 128, bpb = 4, w = 1, gain = 1, knobs = {}, t0 = 0, beat0 = 0, energy = ENERGY_ON, input, each }) {
  const frames = Math.round(secs / FRAME);
  for (let f = 0; f <= frames; f++) {
    const t = t0 + f * FRAME, beats = beat0 + (t - t0) * bpm / 60;
    const inp = { t, dt: f ? FRAME : 0, beats, bpb, bpm, w, gain, energy, kicks: [] }, trig = {};
    if (input) input(inp, trig, f);
    M.worldStep(W, inp, knobs, trig);
    if (each) each(W, inp.t, inp.beats, f);
  }
}
const shown = W => W.crabs.slice(0, W.n);
// the twerk as the shader decodes it from one crab's floats (the interface: twerking while RAISE < 0)
const TWZ = Object.freeze({ back: 0, drop: 0, tip: 0, body: 0 });
const twOf = (f, o = 0) => (f[o + L.RAISE] < 0
  ? { back: -f[o + L.RAISE], drop: f[o + M.TW_SLOT.DROP], tip: f[o + M.TW_SLOT.TIP], body: f[o + M.TW_SLOT.BODY] } : TWZ);
// each twerk number's range, from its slot's RANGE (back is −RAISE, so 0 … 1)
const TW_RANGE = { back: [0, -M.RANGE.RAISE[0]], drop: M.RANGE.SPARK_L, tip: M.RANGE.EYE, body: M.RANGE.SPARK_R };

test('32 crowd: the same seed gives the same crowd and the same run (pack deepEqual); another seed another crowd', () => {
  const go = seed => {
    const W = M.crowdCreate(seed), out = new Float32Array(M.CROWD.MAX * F), frames = [];
    run(W, { secs: 20, knobs: { beat: 0.7, crowd: 0.8 }, input: (inp, trig, f) => { if (f === 300) trig.wave = true; if (f === 700) trig.turn = true; if (f % 37 === 0) inp.kicks = [0.01]; },
      each: (W, t, b, f) => { if (f % 60 === 0) { const n = M.pack(W, out); frames.push(Array.from(out.subarray(0, n * F))); } } });
    return frames;
  };
  const a = go(7), b = go(7), c = go(8);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  log(`same seed: ${a.length} packs equal; seed 8 differs`);
});

test('32 crowd: crowd knob 0 → 12 crabs with every row filled, 1 → 80; pack is far row first, body widths about 28 … 57 px (whole crab about 60 … 120)', () => {
  const W = M.crowdCreate(3), out = new Float32Array(M.CROWD.MAX * F);
  for (const [k, want] of [[0, 12], [0.5, 46], [1, 80]]) {
    run(W, { secs: 0.1, knobs: { crowd: k } });
    const n = M.pack(W, out), perRow = new Array(M.CROWD.ROWS).fill(0);
    assert.equal(n, want); assert.equal(W.metrics.crabs, want); assert.equal(W.metrics.rows, M.CROWD.ROWS);
    for (const c of shown(W)) perRow[c.row]++;
    assert.ok(perRow.every(x => x >= 1), `crowd ${k}: rows ${perRow}`);
    // far row first: rows' y never go back up, and each row's crabs come together
    let prevY = -1;
    for (let j = 0; j < n; j++) { const y = out[j * F + L.Y]; assert.ok(y >= prevY, `pack ${j}: y ${y} after ${prevY}`); prevY = y; }
    log(`crowd ${k}: ${n} crabs, per row far → near ${perRow.join(' ')}`);
  }
  const mean = r => { const s = shown(W).filter(c => c.row === r); return s.reduce((a, c) => a + c.size, 0) / s.length; };
  const far = mean(0), near = mean(M.CROWD.ROWS - 1);
  assert.ok(Math.abs(far - 28) <= 3 && Math.abs(near - 57) <= 6, `far ${far}, near ${near}`);
  assert.ok(Math.abs(near * M.ROW.WHOLE - 120) <= 12, 'near crab about 120 px whole');
  assert.ok(M.rowLight(0) < M.rowLight(M.CROWD.ROWS - 1), 'far rows dimmer');
  for (let r = 1; r < M.CROWD.ROWS; r++) assert.equal(M.rowSign(r), -M.rowSign(r - 1), 'neighbouring rows opposite');
  log(`row body widths: far ${far.toFixed(1)} px, near ${near.toFixed(1)} px at 540 lines (whole ${(far * M.ROW.WHOLE).toFixed(0)} … ${(near * M.ROW.WHOLE).toFixed(0)}); light ${M.rowLight(0)} … ${M.rowLight(4)}`);
});

test('32 walk: a planted foot does not move until it lifts (and a swinging one does), at each speed', () => {
  for (const speed of [0, 0.5, 1]) {
    const W = M.crowdCreate(5);
    let worst = 0, planted = 0, swingMove = 0;
    const prev = new Map();
    // 20 s at 128 BPM stays inside section 0 (16 bars = 30 s): no turn, dir is ±1 throughout
    run(W, { secs: 20, knobs: { speed, crowd: 1 }, each: (W, t, b, f) => {
      const frameW = 540 * W.aspect;
      for (const c of shown(W)) for (const pair of [0, 1]) {
        const leg = c.f[L.LEG], dir = c.f[L.DIR], x = c.f[L.X];
        assert.ok(Math.abs(Math.abs(dir) - 1) < 1e-9, 'no turn in this span');
        const p = M.footWorldPx(x, leg, dir, c.size, pair, W.aspect), key = c.i * 2 + pair, q = prev.get(key);
        const pl = M.footPlanted(leg, pair);
        if (q && q.pl && pl && leg >= q.leg) {   // planted in both frames, the same plant
          const d = Math.abs(((p - q.p + frameW / 2) % frameW + frameW) % frameW - frameW / 2);
          worst = Math.max(worst, d); planted++;
        }
        if (q && !q.pl && !pl) swingMove = Math.max(swingMove, Math.abs(((p - q.p + frameW / 2) % frameW + frameW) % frameW - frameW / 2));
        prev.set(key, { p, pl, leg });
      }
    } });
    assert.ok(worst < 0.01, `speed ${speed}: a planted foot moved ${worst} px`);
    assert.ok(swingMove > 0.05, `speed ${speed}: swinging feet move`);
    log(`speed ${speed} (division ${W.metrics.division}): ${planted} planted foot-frames, worst slide ${worst.toExponential(2)} px; swing up to ${swingMove.toFixed(2)} px/frame`);
  }
});

test('32 walk: x travels 0.48 × SIZE px at 540 × |dir| per leg cycle (the shader\'s STRIDE 0.24 per half cycle)', () => {
  const W = M.crowdCreate(5), prev = new Map();
  let worst = 0, frames = 0;
  run(W, { secs: 10, knobs: { speed: 1, crowd: 1 }, each: W => {
    for (const c of shown(W)) {
      const p = prev.get(c.i);
      if (p) {
        const dx = ((c.x - p.x + 1.5) % 1) - 0.5, want = c.dir * 0.48 * c.size / (540 * W.aspect) * (c.cyc - p.cyc);
        worst = Math.max(worst, Math.abs(dx - want) * 540 * W.aspect); frames++;
      }
      prev.set(c.i, { x: c.x, cyc: c.cyc });
    }
  } });
  assert.equal(M.LEGS.STRIDE, 0.48);
  assert.ok(worst < 1e-9, `off by ${worst} px`);
  log(`walk: ${frames} crab-frames travel 0.48 body widths per cycle, worst ${worst.toExponential(2)} px at 540`);
});

test('32 walk: steps fall on the beat\'s divisions (one step per division at each speed knob)', () => {
  for (const [speed, div] of [[0, 1], [0.5, 2], [1, 4]]) {
    const W = M.crowdCreate(2), both = new Map();
    let worst = 0, twerked = new Set();
    run(W, { secs: 12, knobs: { speed }, each: (W, t, beats, f) => {
      for (const c of shown(W)) { if (c.stop > 0 && c.pause > 0) both.set(c.i, t); if (c.twHold > 0) twerked.add(c.i); }
      if (t < 4) return;   // the pull has settled
      for (const c of shown(W)) {
        if (c.stop > 0 || c.pause > 0 || c.twHold > 0) continue;   // stopped, pausing or twerking: off the grid until it walks on
        // a stop that falls inside a pause loses their sum, not their union (as before the twerk; the pull mends it)
        if (t - (both.get(c.i) ?? -1e9) < 1.5) continue;
        const err = ((c.cyc - beats * div / 2) % 0.5 + 0.5) % 0.5;   // a step boundary every half cycle
        worst = Math.max(worst, Math.min(err, 0.5 - err));
      }
    } });
    assert.equal(W.metrics.division, 4 * div);
    assert.ok(worst < 0.02, `speed ${speed}: off the grid by ${worst} cycles`);
    log(`speed ${speed}: ${div} step(s) a beat, division metric ${W.metrics.division}, worst off-grid ${worst.toExponential(2)} cycles (${twerked.size} crabs twerked and walked back onto the grid; ${both.size} had a stop inside a pause)`);
  }
});

test('32 rows: fill the frame (far y about 0.14, near about 0.89, feet and raised claws on screen); crabs in a row stay spread', () => {
  const top = M.rowY(0) - M.ROW.CLAWS_UP * M.rowSize(0) * (1 + M.ROW.SIZE_JITTER) / 540;
  const bottom = M.rowY(M.CROWD.ROWS - 1) + (M.ROW.FEET + M.RANGE.BOUNCE[1]) * M.rowSize(M.CROWD.ROWS - 1) * (1 + M.ROW.SIZE_JITTER) / 540;
  assert.ok(Math.abs(M.rowY(0) - 0.14) < 0.02 && Math.abs(M.rowY(M.CROWD.ROWS - 1) - 0.9) < 0.02);
  assert.ok(top > 0 && bottom < 1, `far claw tips ${top}, near feet ${bottom}`);
  log(`rows at y ${Array.from({ length: M.CROWD.ROWS }, (_, r) => M.rowY(r).toFixed(3)).join(' ')}; far claw tips reach ${(top * 540).toFixed(0)} px, near feet ${(bottom * 540).toFixed(0)} px of 540`);
  // spacing: centre distance to the row neighbour, in whole-crab widths, sampled each second for 3 minutes
  for (const crowd of [0, 0.5, 1]) {
    const W = M.crowdCreate(21), tight = { n: 0, all: 0 };
    let pauses = 0, prevPause = new Map();
    run(W, { secs: 180, knobs: { crowd }, input: (inp, trig, f) => { if (f === 5000) trig.turn = true; }, each: (W, t, b, f) => {
      for (const c of shown(W)) { const was = prevPause.get(c.i) || 0; if (c.pause > 0 && was === 0) pauses++; prevPause.set(c.i, c.pause); }
      if (f % 60 || t < 10) return;
      for (let r = 0; r < M.CROWD.ROWS; r++) {
        const row = shown(W).filter(c => c.row === r).sort((a, b) => a.x - b.x);
        for (let j = 0; j < row.length && row.length > 1; j++) {
          const a = row[j], o = row[(j + 1) % row.length], d = ((o.x - a.x) % 1 + 1) % 1;
          const meanGap = 1 / row.length, whole = M.ROW.WHOLE * (a.size + o.size) / 2 / (540 * W.aspect);
          tight.all++; if (d < 0.5 * Math.min(whole, meanGap)) tight.n++;
        }
      }
    } });
    const share = tight.n / tight.all;
    assert.ok(share < 0.05, `crowd ${crowd}: ${(100 * share).toFixed(1)} % of neighbours closer than half a crab (or half the row's mean spacing)`);
    log(`crowd ${crowd}: ${(100 * share).toFixed(2)} % of ${tight.all} neighbour samples closer than half a crab / half the mean spacing; ${pauses} pauses in 3 min`);
  }
});

test('32 claws: fully shut at the beat\'s time within one frame at 100, 128 and 174 BPM, opened before it', () => {
  for (const bpm of [100, 128, 174]) {
    const W = M.crowdCreate(4), firstShut = new Map(), maxOpen = new Map();
    const beat0 = 0.37;   // frames land between beats at an odd phase
    run(W, { secs: 12, bpm, beat0, knobs: { beat: 1 }, each: (W, t, beats) => {
      for (const c of shown(W)) for (const side of ['L', 'R']) {
        const v = c.f[side === 'L' ? L.CLAW_L : L.CLAW_R], Bn = Math.floor(beats) + 1;
        if (!M.sideOf(Bn, 4)[side] && !M.sideOf(Math.floor(beats), 4)[side]) continue;
        const kNext = `${c.i}${side}${Bn}`;
        if (beats - Bn >= -0.5 && M.sideOf(Bn, 4)[side]) maxOpen.set(kNext, Math.max(maxOpen.get(kNext) || 0, v));
        const Bp = Math.floor(beats), kPrev = `${c.i}${side}${Bp}`;
        if (M.sideOf(Bp, 4)[side] && v === 0 && !firstShut.has(kPrev) && beats - Bp < 0.5) firstShut.set(kPrev, (beats - Bp) * 60 / bpm);
        // the frame before the beat: not yet fully shut
        if (M.sideOf(Bn, 4)[side] && v === 0 && Bn - beats < 0.5) firstShut.set(kNext, -(Bn - beats) * 60 / bpm);
      }
    } });
    let worst = 0, cnt = 0;
    for (const [k, dtShut] of firstShut) {
      const B = Number(k.slice(k.search(/[LR]/) + 1));
      if (B < 2 || B > 12 * bpm / 60 - 1) continue;
      assert.ok(dtShut >= 0 && dtShut < FRAME + 1e-9, `${bpm} BPM ${k}: first shut ${(dtShut * 1000).toFixed(2)} ms from the beat`);
      assert.ok((maxOpen.get(k) || 0) >= 0.8 * M.CLAW.OPEN, `${bpm} BPM ${k}: opened to ${maxOpen.get(k)}`);
      worst = Math.max(worst, dtShut); cnt++;
    }
    assert.ok(cnt > 100);
    // and evaluated at the beat's exact time: 0
    assert.equal(M.clawNearBeat(8, 8, bpm, M.CLAW.REST), 0);
    assert.ok(M.clawNearBeat(8 - M.shutBeats(bpm) / 2, 8, bpm, M.CLAW.REST) > 0);
    log(`${bpm} BPM: ${cnt} snaps, first fully shut frame at most ${(worst * 1000).toFixed(2)} ms after the beat (frame ${(FRAME * 1000).toFixed(2)} ms); shut takes ${(M.shutBeats(bpm) * 60000 / bpm).toFixed(0)} ms`);
  }
});

test('32 claws: odd beats the left, even the right, the bar\'s first beat both (beats counted from 1 in the bar)', () => {
  for (const bpb of [4, 3]) {
    const W = M.crowdCreate(6), seen = [];
    run(W, { secs: 8, bpb, knobs: { beat: 1 }, each: (W, t, beats) => {
      const B = Math.floor(beats), ph = beats - B;
      if (ph > 0.02 || B < 1) return;   // the first frame after a beat (held shut)
      const c = shown(W)[0];
      seen.push(`${(((B % bpb) + bpb) % bpb) + 1}:${c.f[L.CLAW_L] === 0 ? 'L' : ''}${c.f[L.CLAW_R] === 0 ? 'R' : ''}`);
    } });
    for (const s of seen) {
      const [n, sides] = s.split(':'), k = Number(n);
      assert.equal(sides, k === 1 ? 'LR' : k % 2 ? 'L' : 'R', `bpb ${bpb}: beat ${s}`);
    }
    log(`bpb ${bpb}: ${[...new Set(seen)].sort().join(' ')}`);
  }
});

test('32 beat knob: from the gain (beatKnobOf), a few … about half … all, picked anew each beat', () => {
  assert.equal(M.beatKnobOf(0), 0); assert.equal(M.beatKnobOf(1), 0.5); assert.equal(M.beatKnobOf(3), 1); assert.equal(M.beatKnobOf(NaN), 0);
  for (const k of [0.1, 0.3, 0.7, 0.9]) assert.ok(Math.abs(M.beatKnobOf(Math.pow(3, 2 * k - 1)) - k) < 1e-12);
  const W = M.crowdCreate(9), res = {};
  for (const k of [0, 0.5, 1]) {
    let sum = 0, beats = 0, minCnt = Infinity, changed = 0, prev = null;
    run(W, { secs: 100, knobs: { beat: k, crowd: 0.5 }, gain: Math.pow(3, 2 * k - 1), each: (W, t, b) => {
      if (b - Math.floor(b) > 0.02) return;
      const s = M.snappersOn(W, Math.floor(b), k), cnt = s.reduce((a, x) => a + x, 0), key = s.join('');
      assert.equal(W.metrics.snapping, cnt); assert.ok(Math.abs(W.metrics.share - cnt / W.facing) < 1e-12);
      sum += cnt / W.facing; beats++; minCnt = Math.min(minCnt, cnt); if (prev !== null && key !== prev) changed++; prev = key;
    } });
    res[k] = { share: sum / beats, minCnt, changed: changed / Math.max(1, beats - 1) };
  }
  assert.ok(res[0].share <= 0.15 && res[0].minCnt >= 2, `knob 0: ${JSON.stringify(res[0])}`);
  assert.ok(Math.abs(res[0.5].share - 0.5) <= 0.05, `knob 0.5: ${JSON.stringify(res[0.5])}`);
  assert.equal(res[1].share, 1);
  assert.ok(res[0].changed > 0.9 && res[0.5].changed > 0.9, 'a new draw each beat');
  log(`share over ~200 beats at 46 crabs: knob 0 ${res[0].share.toFixed(3)} (at least ${res[0].minCnt}), 0.5 ${res[0.5].share.toFixed(3)}, 1 ${res[1].share}; a different set on ${(100 * res[0.5].changed).toFixed(0)} % of beats`);
});

test('32 claws: spark 1 at the snap, 0 within a quarter beat; the crabs\' light does not depend on how many snap', () => {
  assert.equal(M.sparkEnv(0), 1); assert.equal(M.sparkEnv(0.25), 0); assert.equal(M.sparkEnv(-0.01), 0);
  const lights = {};
  for (const k of [0, 1]) {
    const W = M.crowdCreate(10);
    let maxSpark = 0, lateSpark = 0;
    run(W, { secs: 6, knobs: { beat: k }, gain: Math.pow(3, 2 * k - 1), each: (W, t, b) => {
      const ph = b - Math.floor(b);
      for (const c of shown(W)) {
        const s = Math.max(c.f[L.SPARK_L], c.f[L.SPARK_R]);
        maxSpark = Math.max(maxSpark, s); if (ph >= 0.25) lateSpark = Math.max(lateSpark, s);
      }
    } });
    assert.equal(lateSpark, 0);
    lights[k] = shown(W).map(c => c.f[L.LIGHT]);
    log(`beat knob ${k}: peak spark ${maxSpark.toFixed(3)}, spark after a quarter beat ${lateSpark}`);
  }
  assert.deepEqual(lights[0], lights[1]);
  const T = M.beatTerms(3);
  assert.ok(T.spark <= M.BEAT.SPARK_CAP && T.hop <= M.BEAT.HOP_CAP); assert.equal(M.beatTerms(0).spark, 0);
});

test('32 walk: a crab leaving one edge enters at the other', () => {
  const W = M.crowdCreate(11);
  let wraps = 0, worstJump = 0;
  const prev = W.crabs.map(c => c.x);
  run(W, { secs: 40, knobs: { speed: 1, crowd: 1 }, each: W => {
    for (const c of W.crabs) {
      const x = c.f[L.X];
      assert.ok(x >= 0 && x < 1);
      const d = x - prev[c.i];
      if (Math.abs(d) > 0.5) { wraps++; assert.ok(Math.abs(d) > 0.98, `crab ${c.i} jumped ${d}`); worstJump = Math.max(worstJump, 1 - Math.abs(d)); }
      prev[c.i] = x;
    }
  } });
  assert.ok(wraps > 20);
  log(`${wraps} edge crossings in 40 s at full speed and crowd; the largest step across the edge ${worstJump.toExponential(2)} frame widths`);
});

test('32 wave: claws go up across the frame, left to right, each crab once; a press during it is ignored', () => {
  const W = M.crowdCreate(12), ups = new Map(), at = new Map();
  let twerking = 0;
  run(W, { secs: 6, knobs: { crowd: 1 }, input: (inp, trig, f) => { if (f === 30 || f === 90) trig.wave = true; }, each: (W, t, b, f) => {
    for (const c of shown(W)) {
      const was = (ups.get(c.i) || { n: 0, up: false });
      const up = c.waveRaise > 0.5;
      if (up && !was.up) { was.n++; at.set(c.i, { t, x: c.waveAt === null ? null : c.waveAt }); }
      was.up = up; ups.set(c.i, was);
      // a crab with its back turned has no claws to raise: the twerk holds RAISE (< 0) and the wave passes it
      if (c.f[L.RAISE] < 0) twerking++; else assert.ok(c.f[L.RAISE] >= c.waveRaise - 1e-6);
    }
    if (f === 60) assert.equal(W.metrics.wave, 1);
  } });
  const counts = shown(W).map(c => ups.get(c.i).n);
  assert.ok(counts.every(n => n === 1), `wave counts ${counts}`);
  const order = shown(W).map(c => at.get(c.i).t).sort((a, b) => a - b);
  assert.equal(W.metrics.wave, 0);
  log(`wave: ${counts.length} crabs reached once each, from ${order[0].toFixed(2)} s to ${order[order.length - 1].toFixed(2)} s (pressed at 0.50 s, again at 1.50 s: ignored); ${twerking} crab-frames twerking meanwhile (RAISE < 0)`);
});

test('32 section: the hue changes with the colour knob at the top, every row turns round (dir through 0); the turn button too', () => {
  const W = M.crowdCreate(13), bpb = 4, bpm = 128, secS = 16 * bpb * 60 / bpm;
  const hues = [], before = shown(W).map(c => c.dir);
  let minAbs = Infinity, turningSeen = 0;
  run(W, { secs: secS + 4, bpm, knobs: { colour: 1 }, each: (W, t) => {
    if (t > secS - 0.5) for (const c of shown(W)) minAbs = Math.min(minAbs, Math.abs(c.dir));
    turningSeen = Math.max(turningSeen, W.metrics.turning);
    if (Math.abs(t - 1) < 1e-9 || Math.abs(t - (secS + 3)) < 1e-9) hues.push(W.metrics.hue);
  } });
  const after = shown(W).map(c => c.dir);
  assert.ok(before.every((d, j) => d === -after[j]), 'every crab turned round');
  assert.ok(minAbs < 0.05, `dir passes through 0 (min |dir| ${minAbs})`);
  assert.equal(turningSeen, 1); assert.equal(W.metrics.turning, 0);
  for (const c of shown(W)) assert.equal(c.dir, M.rowSign(c.row) * -1, 'neighbouring rows still opposite');
  assert.notEqual(hues[0], hues[1]);
  log(`section at ${secS.toFixed(1)} s: every crab turned (min |dir| ${minAbs.toFixed(3)}), hue ${hues[0]} → ${hues[1]}`);
  // below the top the knob picks the hue and the section leaves it alone
  assert.equal(M.hueOf(0.3, 10), M.hueOf(0.3, 10 + 64)); assert.equal(M.hueOf(0, 0), 0); assert.ok(M.hueOf(0.94, 0) > 0.95);
  // the button
  run(W, { secs: 3, t0: secS + 5, beat0: (secS + 5) * bpm / 60, input: (inp, trig, f) => { if (f === 1) trig.turn = true; } });
  assert.ok(shown(W).every((c, j) => c.dir === -after[j]), 'the turn button turns everyone');
});

test('32 bar: a crab stops for a beat with its claws raised and walks on; eyes lean to the walk', () => {
  const W = M.crowdCreate(14);
  let stopsSeen = 0, raisedWhileStopped = Infinity, heldStill = 0, leanOk = 0, leanAll = 0;
  const last = new Map();
  run(W, { secs: 15, knobs: { crowd: 0.5 }, each: (W, t, b) => {
    stopsSeen = Math.max(stopsSeen, W.metrics.stopped);
    for (const c of shown(W)) {
      if (c.stop === 1) { raisedWhileStopped = Math.min(raisedWhileStopped, c.f[L.RAISE]); const p = last.get(c.i); if (p && p.stop === 1) assert.equal(c.f[L.X], p.x); heldStill++; }
      if (c.stop === 0) { leanAll++; if (Math.sign(c.f[L.EYE]) === Math.sign(c.dir)) leanOk++; }
      last.set(c.i, { stop: c.stop, x: c.f[L.X] });
    }
  } });
  assert.ok(stopsSeen >= 1 && heldStill > 0 && raisedWhileStopped === 1);
  assert.ok(leanOk / leanAll > 0.99, `eyes lean the walk's way ${leanOk}/${leanAll}`);
  log(`stops: ${M.stopsPerBar(46)} a bar at 46 crabs; ${heldStill} crab-frames fully stopped with claws raised; eyes lean the walk's way ${(100 * leanOk / leanAll).toFixed(1)} %`);
});

test('32 no-beat: the beat\'s snaps fade over a bar; the music\'s kicks (lane or energy onset) snap the claws', () => {
  const W = M.crowdCreate(15), bpm = 128, barS = 4 * 60 / bpm;
  run(W, { secs: 2, bpm, knobs: { beat: 1 } });
  assert.equal(W.beatMix, 1);
  let half = null;
  run(W, { secs: barS + 0.2, bpm, t0: 2 + FRAME, beat0: (2 + FRAME) * bpm / 60, w: 0.2, knobs: { beat: 1 }, each: (W, t) => { if (half === null && t >= 2 + barS / 2) half = W.beatMix; } });
  assert.ok(Math.abs(half - 0.5) < 0.05, `half a bar in: ${half}`); assert.equal(W.beatMix, 0);
  // a lane kick at an off-beat time: every crab (knob 1) shuts SHUT_S later and sparks; nothing shuts on the clock's beats
  const t1 = 4.1234;
  let shutAt = null, sparkAt = null, onBeatShut = 0;
  run(W, { secs: 2, bpm, t0: t1, beat0: t1 * bpm / 60, w: 0.2, knobs: { beat: 1 }, input: (inp, trig, f) => { if (f === 3) inp.kicks = [0.004]; }, each: (W, t, b, f) => {
    const c = shown(W)[0];
    if (shutAt === null && f > 3 && (c.f[L.CLAW_L] === 0 || c.f[L.CLAW_R] === 0)) shutAt = t;
    if (sparkAt === null && Math.max(c.f[L.SPARK_L], c.f[L.SPARK_R]) > 0) sparkAt = t;
    if (f > 60 && b - Math.floor(b) < 0.02 && shown(W).some(c => c.f[L.CLAW_L] === 0 && c.f[L.CLAW_R] === 0)) onBeatShut++;
  } });
  const kickT = t1 + 3 * FRAME - 0.004;
  assert.ok(shutAt !== null && shutAt - kickT >= M.CLAW.SHUT_S - 1e-9 && shutAt - kickT < M.CLAW.SHUT_S + FRAME, `shut ${shutAt - kickT} s after the kick`);
  assert.ok(sparkAt !== null && sparkAt >= shutAt - FRAME);
  assert.equal(onBeatShut, 0, 'no snaps on the clock\'s beats in no-beat mode');
  // an energy onset alone (no lane): kick energy crossing ENERGY_ON
  const before = W.kicks;
  run(W, { secs: 1, bpm, t0: 7, beat0: 7 * bpm / 60, w: 0.1, energy: { ...ENERGY_ON }, input: (inp, trig, f) => { inp.energy = { ...ENERGY_ON, kick: f === 10 ? 0.9 : 0.1 }; } });
  assert.equal(W.kicks - before, 1);
  log(`no-beat: beat weight half a bar in ${half.toFixed(3)}, 0 after a bar; lane kick shut after ${((shutAt - kickT) * 1000).toFixed(1)} ms, spark at ${((sparkAt - kickT) * 1000).toFixed(1)} ms; an energy onset made ${W.kicks - before} snap; ${onBeatShut} snaps on the clock's beats`);
});

test('32 silence: a slow walk, the claws only sway (no snap, no spark)', () => {
  const W = M.crowdCreate(16);
  run(W, { secs: 12, w: 0, energy: QUIET });
  const c0 = shown(W).map(c => c.cyc);
  let minClaw = Infinity, maxClaw = 0, spark = 0;
  run(W, { secs: 10, t0: 12 + FRAME, beat0: (12 + FRAME) * 128 / 60, w: 0, energy: QUIET, each: W => {
    for (const c of shown(W)) {
      minClaw = Math.min(minClaw, c.f[L.CLAW_L], c.f[L.CLAW_R]); maxClaw = Math.max(maxClaw, c.f[L.CLAW_L], c.f[L.CLAW_R]);
      spark = Math.max(spark, c.f[L.SPARK_L], c.f[L.SPARK_R]);
    }
  } });
  const cps = shown(W).map((c, j) => (c.cyc - c0[j]) / 10);
  const meanCps = cps.reduce((a, b) => a + b, 0) / cps.length, beatCps = 128 / 60 * 2 / 2;
  assert.ok(meanCps < 0.3 * beatCps && meanCps > 0.1, `silent walk ${meanCps} cycles/s against ${beatCps} with the beat`);
  assert.ok(minClaw >= M.CLAW.REST - 1e-6 && maxClaw <= M.CLAW.REST + M.CLAW.SWAY + 1e-6 && maxClaw - minClaw > 0.5 * M.CLAW.SWAY, `claws ${minClaw} … ${maxClaw}`);
  assert.equal(spark, 0);
  log(`silence: walk ${meanCps.toFixed(3)} cycles/s (with the beat at 128 BPM, eighths: ${beatCps.toFixed(3)}); claws sway ${minClaw.toFixed(3)} … ${maxClaw.toFixed(3)}; no spark`);
});

test('32 energy: the bass bounces the bodies a little, the highs glint; both capped', () => {
  const go = energy => { const W = M.crowdCreate(17); let b = 0, g = 0; run(W, { secs: 4, energy, each: W => { for (const c of shown(W)) { b = Math.max(b, c.f[L.BOUNCE]); g = Math.max(g, c.f[L.GLINT]); } } }); return { b, g }; };
  const lo = go({ ...ENERGY_ON, bass: 0, highs: 0 }), hi = go({ ...ENERGY_ON, bass: 1, highs: 1 });
  assert.ok(hi.b > lo.b + 0.03 && hi.b <= M.RANGE.BOUNCE[1]); assert.ok(lo.g < 1e-6 && hi.g > 0.9);
  log(`bounce ${lo.b.toFixed(3)} → ${hi.b.toFixed(3)} body widths with the bass; glint ${lo.g.toFixed(2)} → ${hi.g.toFixed(2)} with the highs`);
});

test('32 ranges: every float of every crab in its LAYOUT range over minutes of stepping at several knob settings', () => {
  const names = Object.keys(L), out = new Float32Array(M.CROWD.MAX * F);
  const settings = [{ beat: 0, speed: 0, crowd: 0, colour: 0, twerk: 0 }, { beat: 0.5, speed: 0.5, crowd: 0.5, colour: 0.5 }, { beat: 1, speed: 1, crowd: 1, colour: 1, twerk: 2 }, { beat: 0.2, speed: 0.9, crowd: 0.7, colour: 0.97, twerk: 1.4 }];
  let checked = 0;
  for (const [si, knobs] of settings.entries()) {
    const W = M.crowdCreate(20 + si), seen = Object.fromEntries(names.map(k => [k, [Infinity, -Infinity]]));
    const tw = Object.fromEntries(Object.keys(TWZ).map(k => [k, [Infinity, -Infinity]]));
    const secs = 150;
    run(W, { secs, bpm: [100, 128, 174, 140][si], knobs, gain: Math.pow(3, 2 * knobs.beat - 1), input: (inp, trig, f) => {
      const t = inp.t, s = Math.floor(t / 20) % 3;   // beat, no-beat, silence in turn
      inp.w = s === 0 ? 1 : s === 1 ? 0.2 : 0;
      inp.energy = s === 2 ? QUIET : { kick: (f % 28) < 3 ? 0.9 : 0.1, bass: 0.5 + 0.5 * Math.sin(t * 3), highs: 0.5 + 0.5 * Math.sin(t * 7), level: 0.6 };
      if (s === 1 && f % 31 === 0) inp.kicks = [0.01];
      if (f % 1500 === 700) trig.turn = true; if (f % 2100 === 1000) trig.wave = true; if (f % 900 === 250) trig.everybody = true;
    }, each: (W, t, b, f) => {
      if (f % 3) return;
      const n = M.pack(W, out);
      for (let j = 0; j < n; j++) for (const k of names) {
        const v = out[j * F + L[k]], [lo, hi] = M.RANGE[k];
        assert.ok(Number.isFinite(v) && v >= lo && v <= hi, `${k} = ${v} outside [${lo}, ${hi}] (setting ${si}, t ${t.toFixed(2)})`);
        if (k === 'LEG' || k === 'X') assert.ok(v < 1);
        seen[k][0] = Math.min(seen[k][0], v); seen[k][1] = Math.max(seen[k][1], v); checked++;
      }
      for (let j = 0; j < n; j++) {
        const z = twOf(out, j * F);
        if (z === TWZ) continue;
        for (const k of Object.keys(TWZ)) { const [lo, hi] = TW_RANGE[k]; assert.ok(z[k] >= lo && z[k] <= hi, `${k} ${z[k]}`); tw[k][0] = Math.min(tw[k][0], z[k]); tw[k][1] = Math.max(tw[k][1], z[k]); }
        assert.ok(z.back > 0 && z.body <= 1);
      }
    } });
    if (knobs.twerk === 0) assert.ok(seen.RAISE[0] >= 0 && tw.back[1] === -Infinity, 'twerk knob 0: no twerk, RAISE never < 0');
    else assert.ok(tw.back[1] > 0.9 && tw.drop[1] > 0.8 && tw.body[1] > 0.8 && tw.tip[0] < -0.8 && tw.tip[1] > 0.8, `the twerk ran: ${JSON.stringify(tw)}`);
    log(`setting ${JSON.stringify(knobs)}: ${names.map(k => `${k} ${seen[k][0].toFixed(2)}…${seen[k][1].toFixed(2)}`).join(', ')}` +
      (knobs.twerk === 0 ? '' : `; twerking: ${Object.keys(TWZ).map(k => `${k} ${tw[k][0].toFixed(2)}…${tw[k][1].toFixed(2)}`).join(', ')}`));
  }
  log(`${checked} floats checked`);
  for (const k of M.METRICS) assert.ok(k in M.crowdCreate(1).metrics);
});

// ---------------------------------------------------------------- the twerk (brief, "The twerk", 3 Dec)
test('32 twerk pose: twerkAt — back ≥ 0.5 for exactly L beats, drop exactly 1 on every beat and half beat of the shake, 0 at the quarters and outside, tip alternates, body lags and stays under', () => {
  const T = M.TWERK.TURN_BEATS, LAG = M.TWERK.LAG_BEATS, o = {};
  for (const Lb of M.TWERK.LENGTHS) {
    assert.equal(M.twerkAt(0.3, Lb, o), o, 'writes into out and returns it');
    // outside the twerk: all 0
    for (const u of [-1, -1e-9, Lb + T + 1e-9, Lb + 2, NaN]) { M.twerkAt(u, Lb, o); assert.deepEqual(o, { back: 0, drop: 0, tip: 0, body: 0 }, `u ${u}`); }
    // the turn: 0 → 1 over [0, T], 1 through the shake, 1 → 0 over [L, L + T]; ≥ 0.5 for exactly L beats
    assert.equal(M.twerkAt(0, Lb, o).back, 0); assert.equal(M.twerkAt(T, Lb, o).back, 1); assert.equal(M.twerkAt(Lb, Lb, o).back, 1);
    assert.equal(M.twerkAt(T / 2, Lb, o).back, 0.5); assert.equal(M.twerkAt(Lb + T / 2, Lb, o).back, 0.5); assert.equal(M.twerkAt(Lb + T, Lb, o).back, 0);
    const N = 200000, du = (Lb + T) / N;
    let away = 0, prevBack = 0, monoUp = true, monoDown = true, prevTipSign = 0, flips = 0, bodyOver = 0;
    for (let j = 0; j <= N; j++) {
      const u = j * du, { back, drop, tip, body } = M.twerkAt(u, Lb, o);
      if (back >= 0.5) away += du;
      if (u <= T && back < prevBack) monoUp = false;
      if (u >= Lb && back > prevBack) monoDown = false;
      prevBack = back;
      for (const [k, v] of Object.entries(o)) { const [lo, hi] = TW_RANGE[k]; assert.ok(v >= lo && v <= hi, `${k} ${v}`); }
      if (u < T || u > Lb - T) assert.equal(drop, 0, `drop outside the shake, u ${u}`);
      assert.ok(Math.abs(Math.abs(tip) - drop) < 1e-15, 'tip follows drop');
      if (tip !== 0) { const s = Math.sign(tip); if (prevTipSign && s !== prevTipSign) flips++; prevTipSign = s; }
      bodyOver = Math.max(bodyOver, body - 1);
      assert.ok(Math.abs(body - M.twerkDrop(u - LAG, Lb)) < 1e-15, 'body = drop, LAG_BEATS late');
    }
    assert.ok(Math.abs(away - Lb) <= 2 * du, `L ${Lb}: back ≥ 0.5 for ${away} beats`);
    assert.ok(monoUp && monoDown, 'the turns are monotone');
    // every beat and half beat of the shake: drop exactly 1, body below it; every quarter point: 0
    const lows = [];
    for (let k = 1; k <= 2 * Lb - 1; k++) {
      const u = k / 2; M.twerkAt(u, Lb, o);
      assert.equal(o.drop, 1, `L ${Lb}: drop at ${u}`); assert.ok(o.body < o.drop, `body below at ${u}`);
      assert.equal(Math.sign(o.tip), k % 2 ? -1 : 1, `tip side at ${u}`);
      lows.push(u);
    }
    for (let q = 0.25; q <= Lb + T; q += 0.5) assert.equal(M.twerkAt(q, Lb, o).drop, 0, `drop at quarter ${q}`);
    assert.equal(flips, 2 * Lb - 2, 'one change of side per bounce');
    assert.equal(bodyOver, 0);
    log(`twerkAt L ${Lb}: back ≥ 0.5 for ${away.toFixed(5)} beats; lows (drop = 1) at u = ${lows.join(' ')}; tip − + − …, ${flips} changes of side; body ${LAG} beats late`);
  }
});

// a run that records every twerk: per (crab, bar line) its frames from the bar line to the end of its walk's ramp
function twerkRun(seed, opts) {
  const W = M.crowdCreate(seed), eps = new Map(), prev = new Map(), starts = [];
  run(W, { ...opts, each: (W, t, beats, f) => {
    for (const c of W.crabs) {
      const p = prev.get(c.i);
      if (c.twB0 !== null && beats >= c.twB0 && c.i < W.n) {
        const key = `${c.i}@${c.twB0}`;
        let e = eps.get(key);
        if (!e) { e = { i: c.i, row: c.row, B0: c.twB0, L: c.twL, ev: c.twEv, before: p, frames: [] }; eps.set(key, e); starts.push(e); }
        if (!opts.light) e.frames.push({ t, beats, u: beats - c.twB0, hold: c.twHold, x: c.f[L.X], leg: c.f[L.LEG], dir: c.f[L.DIR], size: c.size,
          ...twOf(c.f), raise: c.f[L.RAISE], clawL: c.f[L.CLAW_L], clawR: c.f[L.CLAW_R],
          sparkL: c.f[L.SPARK_L], sparkR: c.f[L.SPARK_R], eye: c.f[L.EYE], aspect: W.aspect });
      }
      prev.set(c.i, { x: c.f[L.X], dir: c.f[L.DIR], beats });
    }
    if (opts.each2) opts.each2(W, t, beats, f);
  } });
  return { W, starts };
}
const BAR_S = bpm => 4 * 60 / bpm;

test('32 twerk: the same crabs turn for the same seed; about one start every two bars at the middle crowd, scaled by the twerk knob', () => {
  const sig = (seed, twerk = 1, crowd = 0.5) => {
    const { W, starts } = twerkRun(seed, { secs: 150, knobs: { crowd, twerk }, light: true });
    return { list: starts.map(e => `${e.i}@${e.B0}/${e.L}`), bars: Math.floor(150 / BAR_S(128)), W };
  };
  for (let j = 0; j < 2000; j++) assert.equal(M.u01n(j % 7, 300 + j % 5, j, j >> 3), M.u01(j % 7, 300 + j % 5, j, j >> 3), 'u01n is u01');
  const a = sig(7), b = sig(7), c = sig(8);
  assert.deepEqual(a.list, b.list); assert.notDeepEqual(a.list, c.list);
  const rates = {};
  for (const [twerk, crowd] of [[0, 0.5], [0.5, 0.5], [1, 0.5], [2, 0.5], [1, 0], [1, 1]]) {
    let n = 0, bars = 0;
    for (const seed of [31, 32, 33]) { const s = sig(seed, twerk, crowd); n += s.list.length; bars += s.bars; assert.equal(s.W.metrics.twerkStarts, s.list.length); }
    rates[`${twerk}/${crowd}`] = n / bars;
  }
  assert.equal(rates['0/0.5'], 0);
  assert.ok(rates['1/0.5'] > 0.38 && rates['1/0.5'] < 0.6, `middle: ${rates['1/0.5']} a bar`);
  assert.ok(rates['0.5/0.5'] < rates['1/0.5'] && rates['1/0.5'] < rates['2/0.5'], JSON.stringify(rates));
  assert.ok(rates['1/0'] < rates['1/0.5'] && rates['1/0.5'] < rates['1/1'], JSON.stringify(rates));
  const lens = a.list.map(s => Number(s.split('/')[1]));
  assert.ok(lens.every(l => l === 2 || l === 4) && lens.includes(2) && lens.includes(4));
  log(`same seed, same ${a.list.length} starts (first ${a.list.slice(0, 4).join(', ')}); starts a bar by twerk knob / crowd: ${Object.entries(rates).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ')}`);
});

test('32 twerk: the rear\'s lowest point lands on the beat and the half beat within one frame, at 100, 128 and 174 BPM', () => {
  for (const bpm of [100, 128, 174]) {
    const { starts } = twerkRun(41, { secs: 120, bpm, beat0: 0.37, knobs: { crowd: 1, twerk: 2 } });
    let lows = 0, worst = 0;
    for (const e of starts) {
      const fr = e.frames;
      let got = 0;
      for (let j = 1; j < fr.length - 1; j++) {
        if (!(fr[j].drop > 0.5 && fr[j].drop >= fr[j - 1].drop && fr[j].drop > fr[j + 1].drop)) continue;
        const target = Math.round(fr[j].u * 2) / 2, dt = Math.abs(fr[j].u - target) * 60 / bpm;
        assert.ok(dt < FRAME, `${bpm} BPM crab ${e.i}: low ${(dt * 1000).toFixed(2)} ms from the half beat ${target}`);
        worst = Math.max(worst, dt); lows++; got++;
      }
      if (fr[fr.length - 1].u > e.L + 0.25) assert.equal(got, 2 * e.L - 1, `${bpm} BPM crab ${e.i}: ${got} lows in ${e.L} beats`);
    }
    assert.ok(starts.length > 20 && lows > 100);
    log(`${bpm} BPM: ${starts.length} twerks, ${lows} lows, each at most ${(worst * 1000).toFixed(2)} ms from its beat or half beat (frame ${(FRAME * 1000).toFixed(2)} ms)`);
  }
});

test('32 twerk: the feet stay put (X, LEG, DIR held, footWorldPx unchanged); it faces away for exactly 2 or 4 beats and walks on its old way; no clack, eyes ahead', () => {
  const bpm = 128, { starts } = twerkRun(42, { secs: 180, bpm, beat0: 0.21, knobs: { crowd: 1, twerk: 2 } });
  const perBeat = FRAME * bpm / 60;
  let heldFrames = 0, worstAway = 0, done = 0;
  for (const e of starts) {
    if (e.ev || e.frames[e.frames.length - 1].hold > 0) continue;
    const fr = e.frames, H = e.L + M.TWERK.TURN_BEATS;
    for (let j = 1; j < fr.length; j++) {
      const a = fr[j - 1], b = fr[j];
      if (b.u <= H && a.u >= 0) {
        assert.equal(b.x, a.x); assert.equal(b.leg, a.leg); assert.equal(b.dir, a.dir);
        for (const pair of [0, 1]) assert.equal(M.footWorldPx(b.x, b.leg, b.dir, b.size, pair, b.aspect), M.footWorldPx(a.x, a.leg, a.dir, a.size, pair, a.aspect));
        heldFrames++;
      }
      if (b.u <= H) {
        // RAISE < 0: SPARK_L, EYE, SPARK_R are the twerk's (no spark); at twBack 0 (the edges) no spark and eyes level
        if (b.back > 0) assert.ok(b.raise < 0 && b.sparkL === b.drop && b.eye === b.tip && b.sparkR === b.body);
        else { assert.equal(b.sparkL, 0); assert.equal(b.sparkR, 0); assert.equal(b.eye, 0); }
        assert.equal(b.clawL, b.clawR);
        assert.ok(b.clawL >= M.CLAW.REST - 1e-6 && b.clawL <= M.CLAW.REST + M.CLAW.SWAY + 1e-6, `claw at rest ${b.clawL}`);
      } else assert.equal(b.back, 0);
    }
    // facing away: the crossings of 0.5, from the frames either side (twBack is linear enough there)
    const up = fr.findIndex(q => q.back >= 0.5), dn = fr.findIndex((q, j) => j > up && q.back < 0.5);
    const cross = (p, q) => p.u + (0.5 - p.back) / (q.back - p.back) * (q.u - p.u);
    const away = cross(fr[dn - 1], fr[dn]) - cross(fr[up - 1], fr[up]);
    assert.ok(Math.abs(away - e.L) < 0.02, `crab ${e.i}: away for ${away} beats, L ${e.L}`);
    worstAway = Math.max(worstAway, Math.abs(away - e.L));
    // it walks on in its old direction: the dir it had before the bar line (a section's turn waits until it has walked
    // off: it may start in that first frame), and x moving that way over the ramp's first half beat
    const j0 = fr.findIndex(q => q.u > H), off = fr[j0], half = fr.find(q => q.u > H + 0.5) || fr[fr.length - 1];
    assert.equal(fr[j0 - 1].dir, e.before.dir);
    assert.ok(Math.sign(off.dir) === Math.sign(e.before.dir) && Math.abs(off.dir) > 0.99, `crab ${e.i} leaves with dir ${off.dir}, had ${e.before.dir}`);
    const dx = ((half.x - off.x + 1.5) % 1) - 0.5;
    assert.ok(Math.sign(dx) === Math.sign(e.before.dir), `crab ${e.i} walks on ${dx} with dir ${e.before.dir}`);
    done++;
  }
  assert.ok(done > 30);
  log(`${done} twerks: ${heldFrames} held crab-frames with X, LEG, DIR and both feet exactly still; away for L ± ${worstAway.toExponential(2)} beats; all walk on their old way`);
});

test('32 twerk: never more than ceil(n / 8) random ones at once (at least 1), and never the same crab twice in a row', () => {
  for (const crowd of [0, 0.5, 1]) {
    let most = 0;
    const { W, starts } = twerkRun(43, { secs: 300, knobs: { crowd, twerk: 2 }, each2: W => { most = Math.max(most, W.metrics.twerking); assert.ok(W.metrics.twerking <= M.twerkCap(W.n), `${W.metrics.twerking} at once of ${W.n}`); } });
    const order = starts.slice().sort((a, b) => a.B0 - b.B0);
    for (let j = 1; j < order.length; j++) assert.notEqual(order[j].i, order[j - 1].i, `crab ${order[j].i} twice in a row`);
    log(`crowd ${W.n}: cap ${M.twerkCap(W.n)}, at most ${most} at once over ${starts.length} twerks (knob 2); never the same crab twice in a row`);
  }
  assert.equal(M.twerkCap(1), 1); assert.equal(M.twerkCap(12), 2); assert.equal(M.twerkCap(80), 10);
});

test('32 twerk: the share of clacking crabs is the beat knob\'s, counted among those facing the room; a twerking crab never snaps', () => {
  for (const k of [0, 0.5, 1]) {
    let beats = 0, withAway = 0;
    twerkRun(44, { secs: 120, knobs: { beat: k, crowd: 1, twerk: 2 }, gain: Math.pow(3, 2 * k - 1), each2: (W, t, b) => {
      if (b - Math.floor(b) > 0.02 || b < 1) return;
      const B = Math.floor(b), away = W.crabs.filter(c => c.i < W.n && c.twB0 !== null && B >= c.twB0 && B <= c.twB0 + c.twL);
      const facing = W.n - away.length, want = M.snapCount(facing, k);
      assert.equal(W.metrics.snapping, want, `beat ${B}: ${W.metrics.snapping} snap of ${facing} facing, want ${want}`);
      assert.equal(W.facing, facing);
      const set = M.snappersOn(W, B, k);
      for (const c of away) assert.equal(set[c.i], 0, `crab ${c.i} twerks on beat ${B} and snaps`);
      beats++; if (away.length) withAway++;
    } });
    assert.ok(withAway > 20);
    log(`beat knob ${k}: on ${beats} beats (${withAway} with crabs away) the snapping count is snapCount(facing) and no twerking crab is in it`);
  }
});

test('32 twerk: none without a clock, none in silence; one under way when the beat goes may finish', () => {
  for (const [name, w, energy] of [['no beat', 0.2, ENERGY_ON], ['silence', 0, QUIET], ['a beat, silent room', 1, QUIET]]) {
    const { W, starts } = twerkRun(45, { secs: 120, w, energy, knobs: { crowd: 1, twerk: 2 }, input: (inp, trig, f) => { if (f % 600 === 300) trig.everybody = true; } });
    assert.equal(starts.length, 0, name); assert.equal(W.metrics.twerkStarts, 0); assert.equal(W.metrics.everybody, 0);
  }
  // the beat goes in the middle of a twerk: it finishes its L beats and walks on; none starts after
  const bpm = 128;
  let cut = null;
  const { W, starts } = twerkRun(45, { secs: 40, bpm, knobs: { crowd: 1, twerk: 2 }, input: (inp, trig, f) => { if (cut !== null && inp.t >= cut) inp.w = 0.1; },
    each2: (W, t, b) => { if (cut === null && W.metrics.twerking > 0 && W.crabs.some(c => c.twB0 !== null && b - c.twB0 > 0.5 && b - c.twB0 < 1)) cut = t + FRAME; } });
  const under = starts.filter(e => e.B0 * 60 / bpm <= cut), after = starts.filter(e => e.B0 * 60 / bpm > cut);
  assert.ok(under.length >= 1); assert.equal(after.length, 0);
  for (const e of under) { const away = e.frames.filter(q => q.back >= 0.5).length * FRAME * bpm / 60; assert.ok(Math.abs(away - e.L) < 0.1, `finished: away ${away} of ${e.L}`); }
  log(`no starts with no beat, in silence, or with a beat but a silent room (button pressed too); the beat lost at ${cut.toFixed(2)} s: ${under.length} under way finished, ${after.length} after`);
});

// main's maths, as it is on origin/main (git show into the test's tmp dir), while main has no twerk; once this branch
// is merged, main's file has the twerk and the comparison falls back to the last maths before it (4021904, PR #449)
const BEFORE_TWERK = ['origin/main', 'main', '4021904'];
let mainMathsP = null;
const mainMaths = () => (mainMathsP ||= (async () => {
  const { execFileSync } = await import('node:child_process'), fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const cwd = path.dirname(new URL(import.meta.url).pathname);
  for (const ref of BEFORE_TWERK) {
    let src;
    try { src = execFileSync('git', ['show', `${ref}:experiments/32-crab-walk-math.mjs`], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { continue; }
    if (/twerk/i.test(src)) continue;   // main has taken the twerk: compare with the maths before it
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'crab32-')), 'main-math.mjs');
    fs.writeFileSync(file, src);
    return { Old: await import(file), ref };
  }
  return { Old: null, ref: null };
})());
test('32 twerk: knob 0 gives exactly main\'s floats (pack() deepEqual against main\'s maths, same seed and inputs, 2 min, every button)', async t => {
  const { Old, ref } = await mainMaths();
  if (!Old) { t.skip(`main's maths before the twerk (${BEFORE_TWERK.join(', ')}) is not in this checkout's git`); return; }
  assert.equal(Old.CRAB_FLOATS, F); assert.deepEqual(Old.LAYOUT, L);
  const go = (Mod, knobs) => {
    const W = Mod.crowdCreate(19), out = new Float32Array(Mod.CROWD.MAX * Mod.CRAB_FLOATS), packs = [];
    for (let f = 0; f <= 60 * 120; f++) {
      const tt = f * FRAME, s = Math.floor(tt / 20) % 3;
      const inp = { t: tt, dt: f ? FRAME : 0, beats: tt * 128 / 60, bpb: 4, bpm: 128, w: s === 0 ? 1 : s === 1 ? 0.2 : 0, gain: 1.3,
        energy: s === 2 ? QUIET : { kick: (f % 28) < 3 ? 0.9 : 0.1, bass: 0.5 + 0.5 * Math.sin(tt * 3), highs: 0.5, level: 0.6 }, kicks: s === 1 && f % 31 === 0 ? [0.01] : [] };
      const trig = { turn: f % 1500 === 700, wave: f % 2100 === 1000, everybody: f % 400 === 100 };
      Mod.worldStep(W, inp, { beat: 0.6, speed: 0.5, crowd: 0.5 + 0.5 * Math.sin(tt / 9), colour: 1, ...knobs }, trig);
      if (f % 2 === 0) { const n = Mod.pack(W, out); packs.push(out.slice(0, n * Mod.CRAB_FLOATS)); }
    }
    return packs;
  };
  const before = go(Old, {}), now = go(M, { twerk: 0 }), on = go(M, { twerk: 1 });
  assert.equal(now.length, before.length);
  let floats = 0;
  for (let j = 0; j < before.length; j++) { assert.deepEqual(now[j], before[j], `pack ${j}`); floats += now[j].length; }
  // and the comparison can see a difference: with the twerk on, the same run differs (RAISE < 0 somewhere)
  let differ = 0, neg = 0;
  for (let j = 0; j < before.length; j++) {
    if (on[j].length !== before[j].length || on[j].some((v, q) => !Object.is(v, before[j][q]))) differ++;
    for (let q = L.RAISE; q < on[j].length; q += F) if (on[j][q] < 0) neg++;
  }
  assert.ok(differ > 100 && neg > 0, `twerk 1 differs in ${differ} packs`);
  log(`twerk knob 0 against main's maths (git show ${ref}): ${before.length} packs over 2 min (beat, no beat, silence; turn, wave and everybody pressed, crowd swept), ${floats} floats deepEqual; with the twerk at 1 the same run differs in ${differ} packs (${neg} crab-frames with RAISE < 0)`);
});

// worldStep makes nothing per frame: no arrays, no closures, no option objects (by inspection: its working space is made
// in crowdCreate, W.kickBuf, W.rowBuf, W.setP/setN, W.kickSet, W.fr, W.pose; only a press (the wave's and the turns'
// small objects) or a new beat or kick number (its draw order, two arrays of CROWD.MAX, once a beat) makes any). What is
// left per frame is V8 boxing doubles across calls (how much differs by V8 version: ~14 KB a frame on node 26, ~145 on 22).
// Counted with V8's sampling heap profiler (every allocation, also those collected since), against twerk 0 and main's maths
test('32 twerk: the twerk adds no per-frame allocation: twerk 2 no more than twerk 0 or main\'s maths (V8 sampling heap profiler, 3000 frames at the largest crowd)', async t => {
  let Session;
  try { ({ Session } = await import('node:inspector/promises')); } catch { t.skip(`no node:inspector/promises in node ${process.version}`); return; }
  const s = new Session();
  s.connect();
  // the bytes allocated while fn runs, objects collected since included (the two include… flags: without them only the
  // objects still alive at the stop are counted, and a frame's garbage is invisible)
  const sampled = async fn => {
    await s.post('HeapProfiler.startSampling', { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    fn();
    const { profile } = await s.post('HeapProfiler.stopSampling');
    let bytes = 0;
    const walk = nd => { bytes += nd.selfSize; nd.children.forEach(walk); };
    walk(profile.head);
    return bytes;
  };
  // calibration: 4 MB of arrays made and dropped at once. A V8 that ignores the include… flags counts ~0 of it: then
  // the API this test needs is missing, and it says so with the numbers
  let sink = null;
  const calKB = await sampled(() => { for (let j = 0; j < 4096; j++) { sink = new Array(128).fill(j + 0.5); } }) / 1024;
  const ver = `node ${process.version} (V8 ${process.versions.v8})`;
  if (!(calKB > 0.5 * 4096)) { s.disconnect(); t.skip(`${ver}: the sampling heap profiler counted ${calKB.toFixed(0)} KB of ~4096 KB of collected garbage (includeObjectsCollectedBy… not supported)`); return; }
  void sink;
  const ENERGY = { kick: 0.2, bass: 0.5, highs: 0.4, level: 0.5 }, inp = { t: 0, dt: 0, beats: 0, bpb: 4, bpm: 128, w: 1, gain: 1, energy: ENERGY, kicks: [] };
  const NO = {}, EV = { everybody: true }, WARM = 3000, N = 3000;
  const perFrame = async (Mod, knobs) => {
    const W = Mod.crowdCreate(5);
    const step = f => { inp.t = f * FRAME; inp.dt = f ? FRAME : 0; inp.beats = inp.t * 128 / 60; Mod.worldStep(W, inp, knobs, f % 900 === 400 ? EV : NO); };
    for (let f = 0; f < WARM; f++) step(f);   // warm: the JIT settles (top tier) before the count
    const kb = await sampled(() => { for (let f = WARM; f < WARM + N; f++) step(f); }) / N / 1024;
    return { kb, starts: W.metrics.twerkStarts };
  };
  // off and on interleaved, twice each, the lower of each kept: a JIT tier change during one count does not decide it
  const { Old, ref } = await mainMaths();
  const r = { off: [], on: [], main: [] };
  for (let k = 0; k < 2; k++) {
    r.off.push(await perFrame(M, { crowd: 1, twerk: 0 }));
    r.on.push(await perFrame(M, { crowd: 1, twerk: 2 }));
    if (Old) r.main.push(await perFrame(Old, { crowd: 1 }));
  }
  s.disconnect();
  const low = a => Math.min(...a.map(x => x.kb)), off = low(r.off), on = low(r.on), main = Old ? low(r.main) : null, starts = r.on[0].starts;
  // short, the numbers first: test-pr's comment cuts a failing name at about 200 characters
  const nums = `KB/frame: main ${Old ? r.main.map(x => x.kb.toFixed(1)).join('/') : '-'}, twerk 0 ${r.off.map(x => x.kb.toFixed(1)).join('/')}, ` +
    `twerk 2 ${r.on.map(x => x.kb.toFixed(1)).join('/')}; ${starts} twerks; node ${process.version} V8 ${process.versions.v8}; main ${ref}, cal ${calKB.toFixed(0)}/4096`;
  log(nums);
  // the asserts run in a subtest named by the numbers: test-pr's comment lists the names of failing tests, not their
  // messages, so a failure on the box shows what it measured
  await t.test(nums, () => {
    assert.ok(starts > 20, `too few twerks to count; ${nums}`);
    // the brief: no new per-frame work for the twerk. On against off of the same run, a relative margin (boxing differs
    // between V8 versions, the same in both)
    assert.ok(on < off * 1.5 + 4, `the twerk adds per-frame allocation: on ${on.toFixed(1)} ≥ off ${off.toFixed(1)} × 1.5 + 4; ${nums}`);
    // and no more than main's maths (the brief: no new per-frame work). Not "far below": on node 26 it is ~14 against
    // ~275 KB, on the box's node 22 (V8 12.4) ~145 with the twerk off and on alike, the boxing of doubles differing
    if (Old) assert.ok(on <= main * 1.1 + 4, `more than main's: on ${on.toFixed(1)} > main ${main.toFixed(1)} × 1.1 + 4; ${nums}`);
  });
});

test('32 twerk: everybody — a third of the shown crabs, spread over the rows, turn on the next bar line, shake one bar, all back on the bar line after; a press during it is ignored; random ones pause', () => {
  for (const crowd of [0, 0.5, 1]) {
    const bpm = 128, pressF = 600 + Math.round(crowd * 37);
    let evB0 = null, pressedAt = null;
    const { W, starts } = twerkRun(46, { secs: 30, bpm, knobs: { crowd, twerk: 1 }, input: (inp, trig, f) => { if (f === pressF || f === pressF + 70 || f === pressF + 110) trig.everybody = true; },
      each2: (W, t, b, f) => {
        if (f === pressF) { evB0 = W.evB0; pressedAt = b; assert.equal(W.metrics.everybody, 1); }
        if (f === pressF + 70 || f === pressF + 110) assert.equal(W.evB0, evB0, 'a press during it is ignored');
      } });
    assert.equal(evB0, (Math.floor(pressedAt / 4) + 1) * 4, 'the next bar line');
    const ev = starts.filter(e => e.ev);
    assert.ok(ev.every(e => e.B0 === evB0 && e.L === 4));
    const n = W.n, perRow = new Array(M.CROWD.ROWS).fill(0), rowAll = new Array(M.CROWD.ROWS).fill(0);
    for (const e of ev) perRow[e.row]++;
    for (const c of W.crabs.slice(0, n)) rowAll[c.row]++;
    assert.ok(Math.abs(ev.length - n / 3) <= M.CROWD.ROWS / 2 + 1, `${ev.length} of ${n}`);
    rowAll.forEach((m, r) => assert.ok(Math.abs(perRow[r] - m / 3) <= 1, `row ${r}: ${perRow[r]} of ${m}`));
    for (const e of ev) {
      const on = e.frames.filter(q => q.back > 0), first = on[0], last = on[on.length - 1];
      assert.ok(first.beats - evB0 < 2 * FRAME * bpm / 60, 'turns on the bar line');
      assert.ok(last.beats <= evB0 + 4 + M.TWERK.TURN_BEATS && last.beats > evB0 + 4, 'turns back from the bar line after');
      const away = e.frames.filter(q => q.back >= 0.5).length * FRAME * bpm / 60;
      assert.ok(Math.abs(away - 4) < 0.05, `away ${away}`);
    }
    const randomDuring = starts.filter(e => !e.ev && e.B0 > evB0 && e.B0 <= evB0 + 4);
    assert.equal(randomDuring.length, 0, 'random ones pause');
    log(`crowd ${n}: everybody pressed at beat ${pressedAt.toFixed(2)} → ${ev.length} crabs (rows ${perRow.join(' ')} of ${rowAll.join(' ')}) from beat ${evB0} for one bar, all back by ${evB0 + 4 + M.TWERK.TURN_BEATS}; two more presses ignored`);
  }
});

test('32 twerk: the neighbours notice — at most the nearest shown crab on each side in the same row raises its claws, while the back is turned', () => {
  let prevX = null, raisedFrames = 0;
  const perTwerk = new Map();   // `${twerker}@${B0}` → neighbours
  const wrapD = d => ((d % 1) + 1) % 1;
  const { starts } = twerkRun(47, { secs: 240, knobs: { crowd: 1, twerk: 1 }, each2: (W, t, b) => {
    const shownC = W.crabs.slice(0, W.n);
    for (const c of shownC) {
      if (c.nbB0 === null || !prevX || prevX.nb[c.i] === c.nbB0) continue;
      // a neighbour just set by the bar line's plan, from the x of the frame before: the nearest on its side
      const tw = shownC.filter(o => o.twB0 === c.nbB0 && !o.twEv && o.row === c.row && o !== c);
      const o = tw.find(o => {
        const r = wrapD(prevX.x[c.i] - prevX.x[o.i]), l = wrapD(prevX.x[o.i] - prevX.x[c.i]);
        const others = shownC.filter(q => q !== o && q.row === o.row);
        return others.every(q => wrapD(prevX.x[q.i] - prevX.x[o.i]) >= r) || others.every(q => wrapD(prevX.x[o.i] - prevX.x[q.i]) >= l);
      });
      assert.ok(o, `crab ${c.i} raises its claws but is not the nearest on a side of a crab twerking from ${c.nbB0}`);
      const key = `${o.i}@${c.nbB0}`;
      perTwerk.set(key, (perTwerk.get(key) || 0) + 1);
    }
    prevX = { x: W.crabs.map(c => c.x), nb: W.crabs.map(c => c.nbB0) };
    // raised only while the twerker's back is turned (no stop or wave raising it then)
    for (const c of shownC) if (c.nbB0 !== null && c.stop === 0 && c.waveRaise === 0 && c.f[L.RAISE] > 0) {
      const u = b - c.nbB0; assert.ok(u > 0 && u < c.nbL + M.TWERK.TURN_BEATS, `raised at u ${u}`); raisedFrames++;
    }
  } });
  const random = starts.filter(e => !e.ev), hist = [0, 0, 0];
  for (const e of random) { const k = perTwerk.get(`${e.i}@${e.B0}`) || 0; assert.ok(k <= 2, `${k} neighbours`); hist[k]++; }
  assert.ok(hist[0] > 0 && hist[1] > 0 && hist[2] > 0, `may, not must: ${hist}`);
  log(`neighbours over ${random.length} twerks: none ${hist[0]}, one ${hist[1]}, two ${hist[2]} (NB_ODDS ${M.TW.NB_ODDS} a side); ${raisedFrames} crab-frames raised, all while a back was turned`);
});
