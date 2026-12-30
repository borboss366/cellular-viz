// Scan to bodies (experiments/bodies-scan.mjs) on fake raw scans (experiments/bodies-fake-scan.mjs): a made-up room
// and people, ray-cast by the fake, with range noise and missing returns. Node only. No recording is used here: the
// recordings checked by hand are private and stay out of the repo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createScanTracker, toBodies, BEAMS, beamXY } from '../../../experiments/bodies-scan.mjs';
import { fakeScans, FAKE_SCAN } from '../../../experiments/bodies-fake-scan.mjs';
import { bodiesOf, createBodiesAdapter } from '../../../experiments/host/bodies.js';

// runs the tracker over `seconds` of a fake: per person, the scans it was in, those it was tracked in (the nearest body
// within 0.4 m), the ks it got (not counted while another person is within 0.5 m: there the two are one blob, and
// which k is nearer says nothing) and the mean error; bodies with no person within 0.5 m are false
function run(walks, seconds = 14, seed = 1) {
  const f = fakeScans({ walks, seed }), tr = createScanTracker(), per = new Map();
  let falseBodies = 0, scans = 0;
  for (let s = 0; s < seconds * 10; s++) {
    const t = s / 10, b = tr.scan(f.at(t)), truth = f.truth(t); scans++;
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
  return { per: [...per.values()].map(P => ({ ...P, ks: [...P.ks], err: P.tracked ? P.err / P.tracked : null })), falseBodies, scans, view: tr.view };
}

test('fake scans: the C1\'s shape (500 beams, mm, 0 for none); deterministic per seed; noise and missing returns at their rates', () => {
  const a = fakeScans({ walks: 'one', seed: 2 }), b = fakeScans({ walks: 'one', seed: 2 }), c = fakeScans({ walks: 'one', seed: 3 });
  const s = a.at(3);
  assert.equal(s.mm.length, BEAMS); assert.ok(s.mm.every(v => Number.isInteger(v) && v >= 0 && v <= 12000));
  assert.deepEqual(s, b.at(3)); assert.notDeepEqual(s, c.at(3));
  let zero = 0, n = 0;
  for (let k = 0; k < 50; k++) for (const v of fakeScans({ walks: 'empty', seed: k }).at(1).mm) { n++; if (v === 0) zero++; }
  assert.ok(Math.abs(zero / n - FAKE_SCAN.DROP) < 0.01, `missing ${(zero / n).toFixed(3)}`);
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
// case of any tracker. Measured on 20 seeds: 17 keep both ks, 3 swap them or give one a new k at the meeting
test('scan to bodies: two people crossing stay two bodies; in at least 15 of 20 seeds each keeps its own k through the crossing', () => {
  let kept = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const r = run('cross', 14, seed);
    assert.equal(r.per.length, 2);
    for (const P of r.per) assert.ok(P.tracked >= P.in * 0.8, `seed ${seed}: tracked in ${P.tracked} of ${P.in}`);
    assert.equal(r.falseBodies, 0, `seed ${seed}`);
    if (r.per.every(P => P.ks.length === 1) && r.per[0].ks[0] !== r.per[1].ks[0]) kept++;
  }
  assert.ok(kept >= 15, `kept in ${kept} of 20`);
});

test('scan to bodies: a person standing for 6 s stays one body (the room learnt over 10 s does not swallow them)', () => {
  const r = run('stand'); assert.equal(r.per[0].ks.length, 1); assert.ok(r.per[0].tracked >= r.per[0].in - 3, `${r.per[0].tracked} of ${r.per[0].in}`);
});

test('scan to bodies: a bad scan is counted and skipped; the area is required and maps metres to the message', () => {
  const tr = createScanTracker();
  for (const s of [null, { t: 1 }, { t: NaN, mm: [1] }, { t: 1, mm: [] }, { t: 1, mm: [1, NaN] }]) assert.deepEqual(tr.scan(s), []);
  assert.equal(tr.view.bad, 5);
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
