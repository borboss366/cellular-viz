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
    const W = M.crowdCreate(2);
    let worst = 0;
    run(W, { secs: 12, knobs: { speed }, each: (W, t, beats, f) => {
      if (t < 4) return;   // the pull has settled
      for (const c of shown(W)) {
        if (c.stop > 0 || c.pause > 0) continue;   // stopped or pausing: off the grid until it walks on
        const err = ((c.cyc - beats * div / 2) % 0.5 + 0.5) % 0.5;   // a step boundary every half cycle
        worst = Math.max(worst, Math.min(err, 0.5 - err));
      }
    } });
    assert.equal(W.metrics.division, 4 * div);
    assert.ok(worst < 0.02, `speed ${speed}: off the grid by ${worst} cycles`);
    log(`speed ${speed}: ${div} step(s) a beat, division metric ${W.metrics.division}, worst off-grid ${worst.toExponential(2)} cycles`);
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
      assert.equal(W.metrics.snapping, cnt); assert.ok(Math.abs(W.metrics.share - cnt / W.n) < 1e-12);
      sum += cnt / W.n; beats++; minCnt = Math.min(minCnt, cnt); if (prev !== null && key !== prev) changed++; prev = key;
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
  run(W, { secs: 6, knobs: { crowd: 1 }, input: (inp, trig, f) => { if (f === 30 || f === 90) trig.wave = true; }, each: (W, t, b, f) => {
    for (const c of shown(W)) {
      const was = (ups.get(c.i) || { n: 0, up: false });
      const up = c.waveRaise > 0.5;
      if (up && !was.up) { was.n++; at.set(c.i, { t, x: c.waveAt === null ? null : c.waveAt }); }
      was.up = up; ups.set(c.i, was);
      assert.ok(c.f[L.RAISE] >= c.waveRaise - 1e-6);
    }
    if (f === 60) assert.equal(W.metrics.wave, 1);
  } });
  const counts = shown(W).map(c => ups.get(c.i).n);
  assert.ok(counts.every(n => n === 1), `wave counts ${counts}`);
  const order = shown(W).map(c => at.get(c.i).t).sort((a, b) => a - b);
  assert.equal(W.metrics.wave, 0);
  log(`wave: ${counts.length} crabs reached once each, from ${order[0].toFixed(2)} s to ${order[order.length - 1].toFixed(2)} s (pressed at 0.50 s, again at 1.50 s: ignored)`);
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
  const settings = [{ beat: 0, speed: 0, crowd: 0, colour: 0 }, { beat: 0.5, speed: 0.5, crowd: 0.5, colour: 0.5 }, { beat: 1, speed: 1, crowd: 1, colour: 1 }, { beat: 0.2, speed: 0.9, crowd: 0.7, colour: 0.97 }];
  let checked = 0;
  for (const [si, knobs] of settings.entries()) {
    const W = M.crowdCreate(20 + si), seen = Object.fromEntries(names.map(k => [k, [Infinity, -Infinity]]));
    const secs = 150;
    run(W, { secs, bpm: [100, 128, 174, 140][si], knobs, gain: Math.pow(3, 2 * knobs.beat - 1), input: (inp, trig, f) => {
      const t = inp.t, s = Math.floor(t / 20) % 3;   // beat, no-beat, silence in turn
      inp.w = s === 0 ? 1 : s === 1 ? 0.2 : 0;
      inp.energy = s === 2 ? QUIET : { kick: (f % 28) < 3 ? 0.9 : 0.1, bass: 0.5 + 0.5 * Math.sin(t * 3), highs: 0.5 + 0.5 * Math.sin(t * 7), level: 0.6 };
      if (s === 1 && f % 31 === 0) inp.kicks = [0.01];
      if (f % 1500 === 700) trig.turn = true; if (f % 2100 === 1000) trig.wave = true;
    }, each: (W, t, b, f) => {
      if (f % 3) return;
      const n = M.pack(W, out);
      for (let j = 0; j < n; j++) for (const k of names) {
        const v = out[j * F + L[k]], [lo, hi] = M.RANGE[k];
        assert.ok(Number.isFinite(v) && v >= lo && v <= hi, `${k} = ${v} outside [${lo}, ${hi}] (setting ${si}, t ${t.toFixed(2)})`);
        if (k === 'LEG' || k === 'X') assert.ok(v < 1);
        seen[k][0] = Math.min(seen[k][0], v); seen[k][1] = Math.max(seen[k][1], v); checked++;
      }
    } });
    log(`setting ${JSON.stringify(knobs)}: ${names.map(k => `${k} ${seen[k][0].toFixed(2)}…${seen[k][1].toFixed(2)}`).join(', ')}`);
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
      for (const [k, v] of Object.entries(o)) { const [lo, hi] = M.RANGE[`TW_${k.toUpperCase()}`]; assert.ok(v >= lo && v <= hi, `${k} ${v}`); }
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
