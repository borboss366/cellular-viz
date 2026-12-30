// The bodies message, the fake walkers and the bodies adapter (experiments/host/bodies.js, experiments/bodies-fake.mjs;
// 52's scene page, PR 3). Node only: no GL. The adapter's sensor limits one by one (noise, a jump, a
// gap, a lost body, standing still), one move per frame and id, an end for every start, no click from a body; and the
// adapter's strokes through 52's own makeGestures (the scene's side of the gesture, no GL): the scene refuses no jump
// and makes no puff, because the adapter took the sensor's faults first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bodiesOf, createBodiesAdapter, SENSOR, PICTURE_WIDE, BODIES_MAX, ROW } from '../../../experiments/host/bodies.js';
import { fakeWalkers, pathOf, FAULTS, WALK, WALKS, WAVE } from '../../../experiments/bodies-fake.mjs';
import { camera } from '../../../experiments/52-falling-leaves-math.mjs';
import { makeGestures, GESTURE, STROKE } from '../../../experiments/52-leaf-flight.mjs';

const FPS = 60;
const body = (k, x, o = {}) => ({ k, x, y: 0.5, vx: 0, vy: 0, r: 0.08, age: 1, ...o });
const msg = (t, bodies, id = 'test') => ({ type: 'bodies', v: 1, id, t: Math.round(t * 1000), bodies });

// a recorder of the adapter's events, checking the inbox's rules per id as they come
function recorder() {
  const ev = [], open = new Map(), done = new Set(), faults = [];
  let frame = -1;
  const moved = new Map();   // id -> the frame of its last move
  const event = e => {
    ev.push({ ...e, frame });
    const o = open.get(e.id);
    // 52's guard (GESTURE.GUARD): an open stroke silent for 0.7 s is dropped by the scene, so it must never be (review 3)
    if (o && !flagged.has(e.id) && (frame - o.last) / FPS >= GESTURE.GUARD) faults.push(`silent ${((frame - o.last) / FPS).toFixed(2)} s before its ${e.phase} ${e.id}`);
    if (o) o.last = frame;
    if (e.phase === 'start') { if (o || done.has(e.id)) faults.push(`start again ${e.id}`); open.set(e.id, { t0: frame, x0: e.x, far: 0, last: frame }); return true; }
    if (!o) { faults.push(`${e.phase} with no start ${e.id}`); return false; }
    o.far = Math.max(o.far, Math.abs(e.x - o.x0));
    if (e.phase === 'move') { if (moved.get(e.id) === frame) faults.push(`two moves in frame ${frame} ${e.id}`); moved.set(e.id, frame); return true; }
    open.delete(e.id); done.add(e.id); o.frames = frame - o.t0; o.end = true;
    if ((frame - o.t0) / FPS * 1000 < GESTURE.CLICK_MS && o.far < GESTURE.CLICK_FAR) faults.push(`a click from a body ${e.id}`);
    return true;
  };
  // an open stroke silent for the guard with no later event is caught at the frame too, once per stroke
  const flagged = new Set();
  const setFrame = f => { frame = f; for (const [id, o] of open) if (!flagged.has(id) && (frame - o.last) / FPS >= GESTURE.GUARD) { flagged.add(id); faults.push(`silent ${((frame - o.last) / FPS).toFixed(2)} s, still open ${id}`); } };
  return { ev, open, done, faults, event, setFrame, count: p => ev.filter(e => e.phase === p).length };
}
// runs the adapter at 60 frames a second over a source of messages (t -> message or null), for `seconds`
function run(source, seconds, opts = {}) {
  const rec = recorder(), ad = createBodiesAdapter({ event: rec.event, ...opts });
  for (let f = 0; f < seconds * FPS; f++) {
    const t = f / FPS; rec.setFrame(f);
    const m = source(t); if (m) ad.message(m, t);
    ad.frame(t);
  }
  return { rec, ad };
}
// one body along x(t), read at 10 Hz (null: not seen)
const tenHz = xOf => { let tick = -1; return t => { const s = Math.floor(t * 10 + 1e-9); if (s === tick) return null; tick = s; const x = xOf(s / 10); return msg(s / 10, x === null ? [] : [body(1, x)]); }; };
const mps = v => v / PICTURE_WIDE * 2;   // m/s across the picture -> body x units (-1..1) per second

// ---------------------------------------------------------------- the message
test('bodies message: v1 checked; a bad body skipped and counted; at most 32; an empty list is valid', () => {
  const ok = bodiesOf(msg(1, [body(1, 0.2), body(2, -0.5)], 'fake'));
  assert.deepEqual(ok.bodies.map(b => b.k), [1, 2]); assert.equal(ok.id, 'fake'); assert.equal(ok.t, 1000); assert.equal(ok.bad, 0);
  assert.deepEqual(bodiesOf(msg(1, [])).bodies, [], 'I am here and see nobody');
  for (const m of [null, {}, { ...msg(1, []), type: 'levels' }, { ...msg(1, []), v: 2 }, { ...msg(1, []), id: '' }, { ...msg(1, []), t: NaN }, { ...msg(1, []), bodies: {} }]) assert.equal(bodiesOf(m), null, JSON.stringify(m));
  const bad = bodiesOf(msg(1, [body(1, 1.2), body(2, 0, { y: -0.1 }), body('a', 0), body(4, 0, { r: -1 }), body(5, 0, { age: NaN }), body(6, 0, { vx: Infinity }), null, body(8, 0.9)]));
  assert.deepEqual(bad.bodies.map(b => b.k), [8]); assert.equal(bad.bad, 7);
  const many = bodiesOf(msg(1, Array.from({ length: 40 }, (_, i) => body(i, 0))));
  assert.equal(many.bodies.length, BODIES_MAX); assert.equal(many.cut, 8);
});

test('bodies adapter: the picture\'s metres are 52\'s at 16:9, so its limits and the scene\'s guards agree', () => {
  assert.ok(Math.abs(camera(16 / 9).wide - PICTURE_WIDE) < 0.001, `${camera(16 / 9).wide} vs ${PICTURE_WIDE}`);
  assert.equal(SENSOR.JUMP, STROKE.JUMP, 'the jump is the scene\'s');
  for (const wide of [0, -1, Infinity, NaN, '11']) assert.throws(() => createBodiesAdapter({ event: () => true, wide }), /metres/, String(wide));
  for (const row of [NaN, -0.1, 1.1, Infinity]) assert.throws(() => createBodiesAdapter({ event: () => true, row }), /row/, String(row));
  for (const r of [NaN, 0, -1, Infinity]) assert.throws(() => createBodiesAdapter({ event: () => true, r }), /size/, String(r));
  assert.throws(() => createBodiesAdapter({}), /event/);
});

// ---------------------------------------------------------------- the fake walkers
test('fake walkers: deterministic per seed; 10 readings a second; their faults at the stated rates', () => {
  const a = fakeWalkers({ people: 2, seed: 3 }), b = fakeWalkers({ people: 2, seed: 3 }), c = fakeWalkers({ people: 2, seed: 4 });
  let same = 0, differ = 0, msgs = 0;
  for (let f = 0; f < 60 * FPS; f++) { const t = f / FPS, x = a.at(t), y = b.at(t), z = c.at(t); if (!x) { assert.equal(y, null); continue; } msgs++; assert.deepEqual(x, y); if (JSON.stringify(x) === JSON.stringify(z)) same++; else differ++; }
  assert.equal(msgs, 600, '10 a second'); assert.ok(differ > same, 'another seed, other noise and dropouts');
  // over 1000 s of one walker: dropouts at about 5 % of the readings it could give, a lost stretch and a jump each crossing
  const one = fakeWalkers({ people: 1, seed: 1 });
  let could = 0, missing = 0, lostRuns = 0, jumps = 0, run = 0;
  for (let s = 0; s < 10000; s++) {
    const T = s / 10, p = pathOf(0, T), m = one.read(T), seen = m.bodies[0];
    const inLost = p && p.q >= FAULTS.LOST_AT && p.q < FAULTS.LOST_AT + FAULTS.LOST_S / p.P;
    if (p && !inLost && Math.abs(p.x) < 0.95) { could++; if (!seen) missing++; }
    if (p && inLost) run++; else { if (run >= FAULTS.LOST_S * 10 - 1) lostRuns++; run = 0; }
    if (seen && p && Math.abs(seen.x - p.x) > FAULTS.JUMP * 0.9) jumps++;
    if (seen) assert.ok(Math.abs(seen.x - p.x) <= FAULTS.NOISE + 1e-9 || Math.abs(seen.x - p.x) > FAULTS.JUMP * 0.9, 'noise within its bound');
  }
  const crossings = 1000 / WALK.PERIOD;
  assert.ok(Math.abs(missing / could - FAULTS.DROP) < 0.015, `dropouts ${(missing / could).toFixed(3)}`);
  assert.ok(Math.abs(lostRuns - crossings) <= 2, `lost stretches ${lostRuns} for ${crossings.toFixed(0)} crossings`);
  assert.ok(Math.abs(jumps - crossings) <= 2, `jumps ${jumps}`);
  // two walkers: their k trade places once a period of walker 0
  const two = fakeWalkers({ people: 2, seed: 1 }); let swaps = 0;
  for (let s = 1; s < 2000; s++) {
    const m0 = two.read((s - 1) / 10), m1 = two.read(s / 10);
    for (const b of m1.bodies) { const o = m0.bodies.find(x => x.k === b.k); if (o && Math.abs(o.x - b.x) > 0.3) swaps++; }
  }
  assert.ok(swaps >= 5, `swaps seen as jumps of a k in 200 s: ${swaps}`);   // only where both walkers are in the picture at the swap
});

// ---------------------------------------------------------------- the adapter's limits
test('bodies adapter, noise: a body standing with the fake\'s noise at 10 Hz, or walking under 0.7 m/s, starts no stroke', () => {
  const noise = s => (((s * 2654435761) >>> 0) / 4294967296 - 0.5) * 2 * FAULTS.NOISE;
  let tick = -1;
  const stand = t => { const s = Math.floor(t * 10); if (s === tick) return null; tick = s; return msg(s / 10, [body(1, 0.1 + noise(s))]); };
  const a = run(stand, 30); assert.equal(a.rec.count('start'), 0, 'standing'); assert.deepEqual(a.rec.faults, []);
  const slow = run(tenHz(T => -0.8 + mps(0.65) * T), 20); assert.equal(slow.rec.count('start'), 0, '0.65 m/s');
});

test('bodies adapter, easing: from 0.7 m/s the stroke follows by smooth((v - 0.7) / 0.7) of each step, all of it from 1.4', () => {
  for (const [v, share] of [[1.05, 0.5], [1.4, 1], [3, 1]]) {
    const { rec } = run(tenHz(T => -0.8 + mps(v) * T), 3);
    const moves = rec.ev.filter(e => e.phase === 'move'), step = moves[2].x - moves[1].x;
    assert.ok(Math.abs(step - mps(v) / 2 / 10 * share) < 1e-9, `${v} m/s: step ${step}`);
  }
});

test('bodies adapter, a jump: over 14 m/s ends the stroke and starts another from there, never one long push', () => {
  const { rec, ad } = run(tenHz(T => (T < 2 ? -0.8 + mps(2) * T : 0.6 + mps(2) * (T - 2))), 3);
  assert.equal(ad.view.jumps, 1); assert.equal(rec.count('start'), 2); assert.equal(rec.count('end'), 1);
  assert.deepEqual(rec.faults, []);
  const ids = [...new Set(rec.ev.map(e => e.id))];
  for (const id of ids) { const xs = rec.ev.filter(e => e.id === id).map(e => e.x); for (let i = 1; i < xs.length; i++) assert.ok(Math.abs(xs[i] - xs[i - 1]) * PICTURE_WIDE * 10 < SENSOR.JUMP, `${id} step ${i}`); }
});

test('bodies adapter, a gap: over 0.35 s with no reading ends the stroke; a shorter one does not; a lost body ends', () => {
  const gap = g => tenHz(T => (T > 1 && T < 1 + g ? null : -0.8 + mps(2) * T));
  const short = run(gap(0.3), 3); assert.equal(short.rec.count('start'), 1, '0.3 s'); assert.equal(short.rec.count('end'), 0);
  const long = run(gap(0.5), 3); assert.equal(long.rec.count('start'), 2, '0.5 s: a new stroke after'); assert.equal(long.rec.count('end'), 1); assert.equal(long.ad.view.lost, 1);
  const lost = run(tenHz(T => (T < 1.5 ? -0.8 + mps(2) * T : null)), 3);
  assert.equal(lost.rec.count('end'), 1); assert.equal(lost.rec.open.size, 0); assert.equal(lost.ad.view.bodies, 0, 'forgotten');
  const endAt = lost.rec.ev.find(e => e.phase === 'end').frame / FPS;
  assert.ok(endAt >= 1.4 + SENSOR.LOST && endAt < 1.4 + SENSOR.LOST + 0.05, `ended at ${endAt}`);
});

test('bodies adapter, standing still after walking: the stroke ends after 0.5 s; walking on starts a new one where the body is', () => {
  const { rec, ad } = run(tenHz(T => (T < 1 ? -0.8 + mps(2) * T : T < 3 ? -0.8 + mps(2) : -0.8 + mps(2) + mps(2) * (T - 3))), 5);
  assert.equal(ad.view.still, 1); assert.equal(rec.count('start'), 2); assert.deepEqual(rec.faults, []);
  const second = rec.ev.filter(e => e.phase === 'start')[1], truth = (-0.8 + mps(2) + mps(2) * (second.frame / FPS - 3) + 1) / 2;
  assert.ok(Math.abs(second.x - truth) < 0.02, `starts where the body is: ${second.x} vs ${truth}`);
  assert.ok(rec.ev.every(e => e.y === ROW && e.r === 2));
});

test('bodies adapter: one move per frame and id, the latest; two producers\' k are two strokes', () => {
  const rec = recorder(), ad = createBodiesAdapter({ event: rec.event });
  const at = (t, x, id = 'a') => ad.message(msg(t, [body(1, x)], id), t);
  rec.setFrame(0); at(0, 0); ad.frame(0);
  rec.setFrame(1); at(0.1, 0.05); ad.frame(0.1);
  rec.setFrame(2); at(0.2, 0.1); at(0.3, 0.15); at(0.4, 0.2); ad.frame(0.4);
  const moves = rec.ev.filter(e => e.phase === 'move');
  assert.equal(moves.length, 1); assert.equal(moves[0].frame, 2); assert.ok(Math.abs(moves[0].x - 0.6) < 1e-9, 'the latest');
  rec.setFrame(3); at(0.5, 0.25); at(0.5, 0.25, 'b'); at(0.6, 0.3, 'b'); ad.frame(0.6);
  assert.equal(new Set(rec.ev.filter(e => e.phase === 'start').map(e => e.id)).size, 2);
  assert.deepEqual(rec.faults, []);
});

test('bodies adapter: an end for every start, no click from a body, over a minute of fake walkers, then releaseAll', () => {
  for (const people of [1, 2]) for (const seed of [1, 2, 3]) {
    const fake = fakeWalkers({ people, seed }), { rec, ad } = run(t => fake.at(t), 60);
    assert.deepEqual(rec.faults, [], `${people} walkers, seed ${seed}`);
    assert.ok(rec.count('start') >= 6, `${people}/${seed}: ${rec.count('start')} strokes`);
    assert.ok(ad.view.jumps >= 1 && ad.view.lost >= 1, JSON.stringify(ad.view));
    rec.setFrame(60 * FPS); ad.releaseAll();
    assert.equal(rec.open.size, 0, 'none left held'); assert.equal(rec.count('start'), rec.count('end'));
    assert.equal(ad.view.active, 0);
  }
});

test('fake walkers: the bodies brief\'s five scenes, every body valid; a crowd of eight; an empty room; two merging and splitting with a new k', () => {
  for (const walks of WALKS) {
    const f = fakeWalkers({ walks, seed: 1 }); let most = 0, msgs = 0;
    for (let f60 = 0; f60 < 120 * FPS; f60++) { const m = f.at(f60 / FPS); if (!m) continue; msgs++; const b = bodiesOf(m); assert.equal(b.bad, 0, `${walks}: every body valid`); most = Math.max(most, b.bodies.length); }
    assert.equal(msgs, 1200, `${walks}: 10 a second`);
    assert.ok({ one: most === 1, two: most === 2, crowd: most >= 6 && most <= 8, empty: most === 0, wave: most === 1 }[walks], `${walks}: at most ${most} at once`);
  }
  assert.throws(() => fakeWalkers({ walks: 'many' }), /one of/);
  // two: where they pass they are one body (both truly in the picture, one reading); after it walker 1 has a new k
  const two = fakeWalkers({ walks: 'two', seed: 1 }); let merges = 0, newK = 0, seenBefore = new Set();
  for (let s = 0; s < 1200; s++) {
    const m = two.read(s / 10), truth = two.truth(s / 10).filter(p => Math.abs(p.x) <= 1);
    if (truth.length === 2 && Math.abs(truth[0].x - truth[1].x) < FAULTS.MERGE_X && m.bodies.length === 1) merges++;
    for (const b of m.bodies) {
      if (b.k >= 1000) { assert.ok(merges > 0, `a split k ${b.k} before any merge`); if (!seenBefore.has(b.k)) newK++; }
      else if (merges === 0) seenBefore.add(b.k);
    }
  }
  assert.ok(merges >= 3, `merged readings: ${merges}`); assert.ok(newK > 0, 'a k never seen before the merges, after a split');
  // the crowd mills inside the picture and the room, and its people merge now and then too
  const crowd = fakeWalkers({ walks: 'crowd', seed: 2 }); let splitK = 0;
  for (let s = 0; s < 3000; s++) for (const b of crowd.read(s / 10).bodies) if (b.k >= 1000) splitK++;
  assert.ok(splitK > 0, 'a crowd member came back from a merge with a new k');
});

test('bodies adapter, the easing band: a body walking at 1.05 m/s is never pushed for from more than 0.5 m behind it (an end only closes a stroke where it was)', () => {
  const xOf = T => -0.95 + mps(1.05) * T, { rec, ad } = run(tenHz(T => (xOf(T) <= 0.95 ? xOf(T) : null)), 12);
  assert.ok(ad.view.lag >= 3, `new strokes where it fell behind: ${ad.view.lag}`);
  for (const e of rec.ev.filter(q => q.phase !== 'end')) { const body = (xOf(e.frame / FPS) + 1) / 2; assert.ok(Math.abs(body - e.x) * PICTURE_WIDE <= SENSOR.LAG + 0.1, `${e.phase} at ${(e.frame / FPS).toFixed(2)} s: ${((body - e.x) * PICTURE_WIDE).toFixed(2)} m behind`); }
  assert.deepEqual(rec.faults, []);
});

test('bodies adapter: the click guard counts from the start the scene was given, not from the reading', () => {
  const rec = recorder(), ad = createBodiesAdapter({ event: rec.event });
  rec.setFrame(0); ad.message(msg(0, [body(1, 0)]), 0); ad.message(msg(0.1, [body(1, mps(2) / 10)]), 0.1);   // readings, no frame yet
  rec.setFrame(Math.round(0.3 * FPS)); ad.frame(0.3);   // the scene gets the start at 0.3 s
  for (let f = Math.round(0.3 * FPS) + 1; f < 1.5 * FPS; f++) { rec.setFrame(f); ad.frame(f / FPS); }   // then it is lost
  const st = rec.ev.find(e => e.phase === 'start'), end = rec.ev.find(e => e.phase === 'end');
  assert.ok(end && (end.frame - st.frame) / FPS >= SENSOR.MIN_AGE, `end ${((end.frame - st.frame) / FPS).toFixed(2)} s after the start`);
  assert.deepEqual(rec.faults, []);
});

test('bodies adapter, a gap in the readings\' own times: over 0.35 s between two measurements ends the stroke even if they arrive close together', () => {
  const rec = recorder(), ad = createBodiesAdapter({ event: rec.event });
  const feed = (tm, x, now) => { ad.message(msg(tm, [body(1, x)]), now); rec.setFrame(Math.round(now * FPS)); ad.frame(now); };
  let now = 0;
  for (let i = 0; i <= 10; i++, now += 0.1) feed(i / 10, -0.5 + mps(2) * i / 10, now);
  feed(1.6, -0.5 + mps(2) * 1.6, now); now += 0.1; feed(1.7, -0.5 + mps(2) * 1.7, now);   // measured 0.6 s later, arrived 0.1 s later
  for (let f = 0; f < 60; f++) { now += 1 / FPS; rec.setFrame(Math.round(now * FPS)); ad.frame(now); }
  assert.equal(rec.count('start'), 2, 'a new stroke after the gap'); assert.equal(ad.view.lost, 2, 'the gap, then the silence at the end'); assert.deepEqual(rec.faults, []);
});

test('bodies adapter, its metres: with half the picture\'s width, the same motion is half as fast, so the limits move with wide', () => {
  assert.equal(run(tenHz(T => -0.8 + mps(1.3) * T), 3).rec.count('start'), 1, 'the default: 1.3 m/s, a stroke');
  assert.equal(run(tenHz(T => -0.8 + mps(1.3) * T), 3, { wide: PICTURE_WIDE / 2 }).rec.count('start'), 0, 'half as wide: 0.65 m/s, no stroke');
  // walking at 2 m/s with one step of 1 m between two readings: 12 m/s at the default width (no jump), 24 m/s at twice it (a jump)
  const step = () => tenHz(T => -0.8 + mps(2) * T + (T >= 1 ? mps(1) : 0));
  assert.equal(run(step(), 2).ad.view.jumps, 0);
  assert.equal(run(step(), 2, { wide: PICTURE_WIDE * 2 }).ad.view.jumps, 1);
});

// ---------------------------------------------------------------- into the scene's own gesture (52's makeGestures, no GL)
test('bodies adapter into 52\'s gesture: standing noise makes no wind; a crossing makes wind; the scene refuses no jump and makes no puff', () => {
  const cam = camera(16 / 9);
  const through = (source, seconds) => {
    const g = makeGestures(); let segs = 0, push = 0, puffs = 0;
    const ad = createBodiesAdapter({ event: ev => { if (g.event({ ...ev, t: now }, cam)?.puff) puffs++; return true; } });
    let now = 0;
    for (let f = 0; f < seconds * FPS; f++) {
      now = f / FPS; const m = source(now); if (m) ad.message(m, now); ad.frame(now);
      for (const s of g.take(1 / FPS, now)) { segs++; push += Math.hypot(s.vx, s.vy) * s.w; }
    }
    return { segs, push, puffs, rejected: g.strokes.rejected, ad };
  };
  let tick = -1;
  const noise = s => (((s * 2654435761) >>> 0) / 4294967296 - 0.5) * 2 * FAULTS.NOISE;
  const stand = through(t => { const s = Math.floor(t * 10); if (s === tick) return null; tick = s; return msg(s / 10, [body(1, noise(s))]); }, 20);
  assert.equal(stand.segs, 0, 'no wind from standing');
  // one person standing and waving (8 cm at 1.5 Hz): its push against one crossing walker's, over the same 30 s
  const wave = fakeWalkers({ walks: 'wave', seed: 1 }), wv = through(t => wave.at(t), 30), one = fakeWalkers({ walks: 'one', seed: 1 }), cross = through(t => one.at(t), 30);
  assert.ok(wv.push < cross.push * 0.02, `waving pushes ${wv.push.toFixed(2)} m against a crossing's ${cross.push.toFixed(1)} m`);
  assert.equal(wv.puffs, 0);
  for (const people of [1, 2]) {
    const fake = fakeWalkers({ people, seed: 1 }), w = through(t => fake.at(t), 30);
    assert.ok(w.segs > 300 && w.push > 10, `${people}: ${w.segs} segments, push ${w.push.toFixed(1)} m`);
    assert.equal(w.rejected, 0, 'the scene refused no jump: the adapter ended those strokes first');
    assert.equal(w.puffs, 0, 'a body makes no puff');
    assert.ok(w.ad.view.jumps >= 1, 'the faults were there');
  }
});

test('bodies adapter (review 3): a short gap, then standing, ends the stroke 0.5 s after its last event, inside 52\'s 0.7 s guard', () => {
  // walk at 2 m/s, then no reading for 0.3 s (1.1 and 1.2 missing; under LOST), then stand still: the stroke ends 0.5 s after its last move
  const xOf = T => -0.5 + mps(2) * Math.min(T, 1);
  const { rec, ad } = run(tenHz(T => (T > 1 && T < 1.25 ? null : xOf(T))), 4);
  const lastMove = rec.ev.filter(e => e.phase === 'move').at(-1), end = rec.ev.find(e => e.phase === 'end' && e.id === lastMove.id);
  assert.ok(end, 'the stroke ended');
  const gap = (end.frame - lastMove.frame) / FPS;
  assert.ok(gap <= SENSOR.HOLD + 2 / FPS && gap < GESTURE.GUARD, `end ${gap.toFixed(2)} s after the last move`);
  assert.equal(ad.view.still, 1); assert.equal(ad.view.bad, 0); assert.deepEqual(rec.faults, []);
});

test('bodies adapter (review 3): fallen behind past 0.5 m while slowing under 0.7 m/s ends the stroke and starts none until it moves again', () => {
  // ease in at 1.05 m/s long enough to fall behind, then slow to 0.3 m/s from 3.9 s: the lag fires on a slow reading
  const xOf = T => -0.95 + mps(1.05) * Math.min(T, 3.9) + mps(0.3) * Math.max(0, T - 3.9);
  const rec = recorder(), ad = createBodiesAdapter({ event: rec.event });
  let lagAt = null;
  for (let f = 0; f < 8 * FPS; f++) {
    const t = f / FPS; rec.setFrame(f);
    if (f % (FPS / 10) === 0) { const lag0 = ad.view.lag; ad.message(msg(t, [body(1, xOf(t))]), t); if (t > 3.9 && ad.view.lag > lag0 && lagAt === null) lagAt = f; }
    ad.frame(t);
  }
  assert.ok(lagAt !== null, 'the lag fired on a reading under 0.7 m/s');
  assert.equal(rec.ev.filter(e => e.phase === 'start' && e.frame >= lagAt).length, 0, 'no stroke started under 0.7 m/s from the lag on');
  assert.deepEqual(rec.faults, []);
});
