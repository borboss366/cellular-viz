// Scan to bodies (experiments/bodies-scan.mjs) on fake raw scans (experiments/bodies-fake-scan.mjs): a made-up room
// and people, ray-cast by the fake, with range noise and missing returns. Node only. No recording is used here: the
// recordings checked by hand are private and stay out of the repo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createScanTracker, toBodies, BEAMS, beamXY, SCAN } from '../../../experiments/bodies-scan.mjs';
import { fakeScans, FAKE_SCAN, PEOPLE } from '../../../experiments/bodies-fake-scan.mjs';
import { bodiesOf, createBodiesAdapter } from '../../../experiments/host/bodies.js';

const TOOL = fileURLToPath(new URL('../../../tools/scan-check.mjs', import.meta.url));

// runs the tracker over `seconds` of a fake: per person, the scans it was in, those it was tracked in (the nearest body
// within 0.4 m), the ks it got (not counted while another person is within 0.5 m: there the two are one blob, and
// which k is nearer says nothing) and the mean error; bodies with no person within 0.5 m are false
function run(walks, seconds = 14, seed = 1, { legs = false, opts = {} } = {}) {
  const f = fakeScans({ walks, seed, legs }), tr = createScanTracker(opts), per = new Map();
  let falseBodies = 0, scans = 0, most = 0, droppedAt = [];
  for (let s = 0; s < seconds * 10; s++) {
    const t = s / 10, d0 = tr.view.dropped, b = tr.scan(f.at(t)), truth = f.truth(t); scans++;
    most = Math.max(most, b.length); if (tr.view.dropped > d0) droppedAt.push(t);
    for (const x of b) if (!truth.some(p => Math.hypot(x.x - p.x, x.y - p.y) < 0.5)) falseBodies++;
    for (const p of truth) {
      const P = per.get(p.id) || per.set(p.id, { in: 0, tracked: 0, ks: new Set(), err: 0 }).get(p.id);
      P.in++;
      let best = null, bd = 0.4;
      for (const x of b) { const d = Math.hypot(x.x - p.x, x.y - p.y); if (d < bd) { bd = d; best = x; } }
      const alone = !truth.some(q => q !== p && Math.hypot(q.x - p.x, q.y - p.y) < 0.5);
      if (best) { P.tracked++; if (alone) P.ks.add(best.k); P.err += bd; }
    }
  }
  return { per: [...per.values()].map(P => ({ ...P, ks: [...P.ks], err: P.tracked ? P.err / P.tracked : null })), falseBodies, scans, most, droppedAt, view: tr.view };
}

test('fake scans: the C1\'s shape (500 beams, mm, 0 for none); deterministic per seed; noise and missing returns at their rates', () => {
  const a = fakeScans({ walks: 'one', seed: 2 }), b = fakeScans({ walks: 'one', seed: 2 }), c = fakeScans({ walks: 'one', seed: 3 });
  const s = a.at(3);
  assert.equal(s.mm.length, BEAMS); assert.ok(s.mm.every(v => Number.isInteger(v) && v >= 0 && v <= 12000));
  assert.deepEqual(s, b.at(3)); assert.notDeepEqual(s, c.at(3));
  let zero = 0, n = 0;
  for (let k = 0; k < 50; k++) for (const v of fakeScans({ walks: 'empty', seed: k }).at(1).mm) { n++; if (v === 0) zero++; }
  assert.ok(Math.abs(zero / n - FAKE_SCAN.DROP) < 0.01, `missing ${(zero / n).toFixed(3)}`);
  // range noise: beam 250 looks along +x at the wall 6 m away, beam 375 along +y at the wall 5 m away (no one there);
  // a uniform share of up to NOISE: the largest near NOISE, the spread near NOISE / sqrt(3)
  const err = [];
  for (let k = 0; k < 50; k++) for (let s = 0; s < 20; s++) { const mm = fakeScans({ walks: 'empty', seed: k }).at(s / 10).mm; for (const [i, d] of [[250, 6000], [375, 5000]]) if (mm[i]) err.push(mm[i] / d - 1); }
  const most = Math.max(...err.map(Math.abs)), sd = Math.sqrt(err.reduce((a, e) => a + e * e, 0) / err.length);
  assert.ok(most <= FAKE_SCAN.NOISE + 2e-4 && most > FAKE_SCAN.NOISE * 0.9, `largest range error ${most.toFixed(4)}`);
  assert.ok(Math.abs(sd / (FAKE_SCAN.NOISE / Math.sqrt(3)) - 1) < 0.1, `range spread ${sd.toFixed(4)}`);
  const [x, y] = beamXY(250, 2); assert.ok(Math.abs(x - 2) < 1e-9 && Math.abs(y) < 1e-9, 'beam 250 points along +x');
});

test('scan to bodies: an empty room gives no body; one walker is one body, tracked through nearly every scan, one k', () => {
  const e = run('empty'); assert.equal(e.falseBodies, 0); assert.equal(e.view.confirmed, 0);
  const o = run('one'), [P] = o.per;
  assert.ok(P.tracked >= P.in - 3, `tracked in ${P.tracked} of ${P.in} scans`);
  assert.deepEqual(P.ks.length, 1); assert.ok(P.err < 0.06, `mean error ${P.err.toFixed(3)} m`);
  assert.equal(o.falseBodies, 0);
});

// two people meeting at one point at one moment are one blob there; which of them comes out with which k is the hard
// case of any tracker. Measured (bodies-scan.mjs as committed): 20 of seeds 1-20 keep both ks; over seeds 1-100, 99 (in
// the other one of them gets a new k as they part; no k changes hands)
test('scan to bodies: two people crossing stay two bodies; in at least 19 of 20 seeds each keeps its own k through the crossing', () => {
  let kept = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const r = run('cross', 14, seed);
    assert.equal(r.per.length, 2);
    for (const P of r.per) assert.ok(P.tracked >= P.in * 0.8, `seed ${seed}: tracked in ${P.tracked} of ${P.in}`);
    assert.equal(r.falseBodies, 0, `seed ${seed}`);
    if (r.per.every(P => P.ks.length === 1) && r.per[0].ks[0] !== r.per[1].ks[0]) kept++;
  }
  assert.ok(kept >= 19, `kept in ${kept} of 20`);
});

test('scan to bodies: an open doorway (no wall within 12 m) stays open: a person passing it after 20 s of an empty room is seen both ways', () => {
  for (const seed of [1, 2, 3]) {
    const r = run('door', 28, seed);
    assert.equal(r.per.length, 2); assert.equal(r.falseBodies, 0);
    for (const P of r.per) assert.ok(P.tracked >= P.in - 3, `seed ${seed}: tracked in ${P.tracked} of ${P.in}`);
  }
});

test('scan to bodies: at leg height a walker is two leg blobs and one body; two people side by side stay two; a body across -180/180 deg is one', () => {
  const one = run('one', 14, 1, { legs: true });
  assert.equal(one.per[0].ks.length, 1); assert.ok(one.per[0].tracked >= one.per[0].in * 0.85, `${one.per[0].tracked} of ${one.per[0].in}`);
  assert.equal(one.most, 1); assert.equal(one.falseBodies, 0);
  assert.equal(run('one', 14, 1, { legs: true, opts: { MERGE: 0 } }).most, 2, 'without the leg merge: two bodies');
  for (const legs of [false, true]) {
    const pair = run('pair', 14, 1, { legs });
    assert.equal(pair.most, 2, `legs ${legs}: never more than two`); assert.equal(pair.falseBodies, 0);
    for (const P of pair.per) { assert.equal(P.ks.length, 1); assert.ok(P.tracked >= P.in * 0.85); }
    assert.notEqual(pair.per[0].ks[0], pair.per[1].ks[0]);
  }
  const seam = run('seam', 10, 1);
  assert.equal(seam.per[0].ks.length, 1); assert.ok(seam.per[0].tracked >= seam.per[0].in - 3);
  assert.ok(seam.view.candidates <= seam.per[0].in + 2, `${seam.view.candidates} candidates in ${seam.per[0].in} scans: one a scan, not two halves`);
});

test('scan to bodies: after a gap in the scans longer than LOST, a walker comes back with a new k, the old one dropped first', () => {
  const f = fakeScans({ walks: 'one' }), tr = createScanTracker(), ks = [];
  for (let s = 0; s <= 30; s++) for (const b of tr.scan(f.at(s / 10))) ks.push(b.k);
  for (let s = 60; s <= 70; s++) for (const b of tr.scan(f.at(s / 10))) ks.push(b.k);   // 3 s with no scan, over HIDDEN
  assert.equal(tr.view.dropped, 1); assert.equal(new Set(ks).size, 2, `ks ${[...new Set(ks)]}`);
});

test('scan to bodies: a beam is open at 90 % of its readings missing, exactly too', () => {
  // a made-up scan: a wall 3 m away all round, beams 100-111 open (0); then someone at 1.5 m across them
  const scanOf = (t, person) => ({ t, mm: Array.from({ length: BEAMS }, (_, i) => (i >= 100 && i < 112 ? (person ? 1500 : 0) : 3000)) });
  const tr = createScanTracker({ BG_EVERY: 1 });
  for (let s = 0; s < 90; s++) tr.scan(scanOf(s / 10, false));
  for (let s = 90; s < 99; s++) tr.scan(scanOf(s / 10, true));
  const c0 = tr.view.candidates; tr.scan(scanOf(9.9, true));   // this scan's history: 90 missing, 10 returns
  assert.equal(tr.view.candidates - c0, 1, 'still open, the person still seen');
});

test('scan to bodies: a scan under MIN_DT after the last is stale, so no speed spikes from it', () => {
  const f = fakeScans({ walks: 'one' }), tr = createScanTracker();
  for (let s = 0; s <= 30; s++) tr.scan(f.at(s / 10));
  const near = f.at(3.1); assert.deepEqual(tr.scan({ t: 3 + 1e-4, mm: near.mm }), []); assert.equal(tr.view.stale, 1);
  const [b] = tr.scan(f.at(3.1)); assert.ok(Math.hypot(b.vx, b.vy) < 2, `speed ${Math.hypot(b.vx, b.vy).toFixed(2)} m/s`);
});

test('tools/scan-check.mjs: summary numbers only, from a file of fake scans', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scan-check-')), file = path.join(dir, 'fake.jsonl'), f = fakeScans({ walks: 'cross' });
  try {
    fs.writeFileSync(file, [JSON.stringify({ header: 'fake' }), ...Array.from({ length: 140 }, (_, s) => JSON.stringify(f.at(s / 10)))].join('\n') + '\n');
    const out = execFileSync(process.execPath, [TOOL, file], { encoding: 'utf8' }).trim().split('\n');
    assert.match(out[0], /^fake\.jsonl: 140 scans; scans by bodies in them \{.*\}; 2 ks, 0 of them under 10 scans$/);
    assert.ok(out.slice(1, 3).every(l => /^  k: \d+ scans, [\d.]+ s, [\d.]+ m walked$/.test(l)), out.join('\n'));
    assert.match(out[3], /^  tracker: \{.*\}$/); assert.equal(out.length, 4);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  assert.throws(() => execFileSync(process.execPath, [TOOL], { stdio: 'pipe' }), e => e.status === 2);
});

test('scan to bodies: one who shared a blob with someone and then left is dropped after LOST, not kept hidden', () => {
  const r = run('leave', 12, 1), w = PEOPLE.leave[1], gone = w.t0 + Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]) / w.v;
  const after = r.droppedAt.find(t => t > gone) - gone;
  assert.ok(after <= SCAN.LOST + 0.1 && after < SCAN.HIDDEN, `dropped ${after.toFixed(2)} s after leaving`);
});

test('scan to bodies: a person standing for 6 s stays one body (the room learnt over 10 s does not swallow them)', () => {
  const r = run('stand'); assert.equal(r.per[0].ks.length, 1); assert.ok(r.per[0].tracked >= r.per[0].in - 3, `${r.per[0].tracked} of ${r.per[0].in}`);
});

test('scan to bodies: a bad scan is counted and skipped; the area is required and maps metres to the message', () => {
  const tr = createScanTracker();
  for (const s of [null, { t: 1 }, { t: NaN, mm: [1] }, { t: 1, mm: [] }, { t: 1, mm: [1, NaN] }, { t: 1, mm: [1, -5] }]) assert.deepEqual(tr.scan(s), []);
  assert.equal(tr.view.bad, 6);
  // a good run of scans, then the same scan again, one from the past, and one with another number of beams: none gives
  // a body or a speed, and none throws
  const g = createScanTracker(), f = fakeScans({ walks: 'one' });
  let last = []; for (let s = 0; s <= 30; s++) last = g.scan(f.at(s / 10));
  assert.equal(last.length, 1);
  assert.deepEqual(g.scan(f.at(3)), []); assert.deepEqual(g.scan(f.at(2.9)), []); assert.equal(g.view.stale, 2);
  assert.deepEqual(g.scan({ t: 3.1, mm: [...f.at(3.1).mm, 4000] }), []); assert.equal(g.view.bad, 1);
  const next = g.scan(f.at(3.2));
  assert.equal(next.length, 1); assert.ok(Math.hypot(next[0].vx, next[0].vy) < 2, `speed after them ${Math.hypot(next[0].vx, next[0].vy).toFixed(2)} m/s`);
  assert.ok(next[0].age > last[0].age, 'age goes on');
  const T = [{ k: 3, x: 1, y: 2, vx: 1, vy: 0, r: 0.2, age: 1 }, { k: 4, x: 9, y: 2, vx: 0, vy: 0, r: 0.2, age: 1 }];
  assert.throws(() => toBodies(T, 1), /area/); assert.throws(() => toBodies(T, 1, { x0: 0, x1: 0, y0: 0, y1: 1 }), /area/);
  const m = toBodies(T, 1.5, { x0: -2, x1: 4, y0: 0, y1: 4 });
  assert.deepEqual(m.bodies.map(b => b.k), [3], 'outside the area: left out');
  assert.ok(Math.abs(m.bodies[0].x - 0) < 1e-9 && Math.abs(m.bodies[0].y - 0.5) < 1e-9 && Math.abs(m.bodies[0].vx - 1 / 3) < 1e-9);
  assert.equal(m.t, 1500); assert.ok(bodiesOf(m), 'a valid bodies message');
});

test('scan to bodies to the adapter: a fake walker\'s scans become one stroke after another, every start ended, no jump', () => {
  const f = fakeScans({ walks: 'one' }), tr = createScanTracker(), ev = [];
  const ad = createBodiesAdapter({ event: e => { ev.push(e); return true; } });
  const area = { x0: -3, x1: 6, y0: -0.6, y1: 5 };
  for (let s = 0; s < 140; s++) { const t = s / 10; ad.message(toBodies(tr.scan(f.at(t)), t, area), t); for (let j = 0; j < 6; j++) ad.frame(t + j / 60); }
  ad.releaseAll();
  const starts = ev.filter(e => e.phase === 'start').length, ends = ev.filter(e => e.phase === 'end').length;
  assert.ok(starts >= 1 && starts <= 2, `${starts} strokes`); assert.equal(starts, ends);
  assert.equal(ad.view.jumps, 0); assert.ok(ev.filter(e => e.phase === 'move').length > 30);
});

test('scan to bodies to the adapter: a person standing still makes no stroke (the place is smoothed), 20 seeds', () => {
  const area = { x0: -3, x1: 6, y0: -0.6, y1: 5 };
  for (let seed = 1; seed <= 20; seed++) {
    const f = fakeScans({ walks: 'stand', seed }), tr = createScanTracker(); let starts = 0;
    const ad = createBodiesAdapter({ event: e => { if (e.phase === 'start') starts++; return true; } });
    for (let fr = 0; fr < 14 * 60; fr++) { const t = fr / 60; if (fr % 6 === 0) ad.message(toBodies(tr.scan(f.at(t)), t, area), t); ad.frame(t); }
    assert.equal(starts, 0, `seed ${seed}`);
  }
});
