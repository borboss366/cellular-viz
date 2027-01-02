// A dancer's hands and feet as strokes (experiments/host/skeletons.js), on the made-up dancer and on single faults.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSkeletonAdapter, silhouetteOf, skeletonsOf, skeletonPortOf, LIMB, WIDE } from '../../../experiments/host/skeletons.js';
import http from 'node:http';
import { createPlacer, serve, shapeOf } from '../../../bolt/bridge.mjs';
import { fakeDancer, truth, DANCE } from '../../../experiments/skeletons-fake.mjs';

const H = WIDE * 9 / 16, T0 = 100;
const rig = () => { const ev = []; const ad = createSkeletonAdapter({ event: e => { ev.push(e); return true; } }); return { ev, ad }; };
// a hand on path(t) -> [x, y] or null, 30 pictures and 60 frames a second; every event gets its time
function run(path, sec) {
  const { ev, ad } = rig();
  for (let f = 0; f < sec * 60; f++) {
    const t = f / 60, n = ev.length;
    if (f % 2 === 0) { const p = path(t, f / 2); ad.message({ type: 'skeletons', v: 1, id: 'x', t: 1000 * t, people: [{ k: 1, limbs: p ? { rh: p } : {} }] }, T0 + t); }
    ad.frame(T0 + t);
    for (const e of ev.slice(n)) e.at = t;
  }
  return { ev, ad };
}
const steps = ev => { const at = {}, out = []; for (const e of ev) { if (e.phase !== 'start' && at[e.id]) out.push(Math.hypot((e.x - at[e.id].x) * WIDE, (e.y - at[e.id].y) * H)); at[e.id] = e; } return out; };

test('a message: junk is refused, a bad limb is left out, an empty list is valid', () => {
  assert.equal(skeletonsOf({ type: 'bodies' }), null);
  assert.equal(skeletonsOf({ type: 'skeletons', v: 1, id: 'x', t: NaN, people: [] }), null);
  assert.deepEqual(skeletonsOf({ type: 'skeletons', v: 1, id: 'x', t: 1, people: [] }).people, []);
  const m = skeletonsOf({ type: 'skeletons', v: 1, id: 'x', t: 1, people: [{ k: 1, limbs: { lh: [1, NaN], rh: [0, 1] } }, null] });
  assert.deepEqual(m.people, [{ k: 1, limbs: { rh: [0, 1] } }]); assert.equal(m.bad, 2);
  assert.equal(skeletonPortOf('1'), 8795); assert.equal(skeletonPortOf('80'), null); assert.equal(skeletonPortOf('x'), null);
});
test('a resting, shaking hand (2 cm) gives under a tenth of its shake', () => {
  const fake = fakeDancer({ seed: 3 }); let raw = 0, was = null;
  const { ev } = run((t, i) => { const p = fake.read(i).people[0], q = truth(t); const at = p && p.limbs.rh ? [p.limbs.rh[0] - q.rh[0], 1 + p.limbs.rh[1] - q.rh[1]] : null; if (at && was && Math.hypot(at[0] - was[0], at[1] - was[1]) < 0.2) raw += Math.hypot(at[0] - was[0], at[1] - was[1]); was = at; return at; }, 15);
  const way = steps(ev).reduce((a, b) => a + b, 0);
  assert.ok(way < raw / 10, `the stroke travelled ${way.toFixed(2)} m, the readings ${raw.toFixed(2)} m`);
});
test('a sweeping hand is followed closely: the lag and the distance', () => {
  const at = t => [0.8 * Math.sin(Math.PI * t), 1];   // up to 2.5 m/s
  const { ev } = run(t => at(t), 6);
  let best = null;
  for (let lag = 0; lag < 0.2; lag += 0.005) { let e = 0, n = 0; for (const v of ev) if (v.at > 1) { e += ((v.x - 0.5) * WIDE - at(v.at - lag)[0]) ** 2; n++; } if (!best || e / n < best.e) best = { lag, e: e / n }; }
  assert.ok(best.lag < 0.085, `${best.lag.toFixed(3)} s behind`);
  assert.ok(Math.sqrt(best.e) < 0.08, `${Math.sqrt(best.e).toFixed(3)} m off`);
});
test('a flip for one picture never pulls the stroke; a hand that is really elsewhere starts a new one', () => {
  const walk = t => [-0.8 + 0.8 * t, 1];
  const one = run((t, i) => (i === 40 ? [1.2, 1] : walk(t)), 3);
  assert.equal(one.ad.view.starts, 1); assert.equal(one.ad.view.off, 1);
  assert.ok(Math.max(...steps(one.ev)) < 0.05);
  const two = run((t, i) => (i < 40 ? walk(t) : [walk(t)[0] + 1.2, 1]), 3);
  assert.equal(two.ad.view.moved, 1); assert.equal(two.ad.view.starts, 2);
  assert.ok(Math.max(...steps(two.ev)) < 0.05);
});
test('a gap of 3 pictures keeps the stroke; a long one ends it', () => {
  const walk = t => [-0.8 + 0.8 * t, 1];
  const short = run((t, i) => (i >= 30 && i < 33 ? null : walk(t)), 2);
  assert.equal(short.ad.view.starts, 1); assert.equal(short.ad.view.ends, 0);
  const long = run((t, i) => (i >= 30 ? null : walk(t)), 2);
  assert.equal(long.ad.view.ends, 1); assert.equal(long.ad.view.active, 0);
});
test('the made-up dancers: every start gets one end, no long push, two people are eight limbs', () => {
  const { ev, ad } = rig(), fake = fakeDancer({ people: 2 });
  let most = 0;
  for (let f = 0; f < 45 * 60; f++) { const m = fake.at(f / 60); if (m) ad.message(m, T0 + f / 60); ad.frame(T0 + f / 60); most = Math.max(most, ad.view.active); }
  ad.releaseAll();
  const open = new Set();
  for (const e of ev) { if (e.phase === 'start') { assert.ok(!open.has(e.id)); open.add(e.id); } else assert.ok(open.has(e.id)); if (e.phase === 'end') open.delete(e.id); assert.ok(e.x >= 0 && e.x <= 1 && e.y >= 0 && e.y <= 1); }
  assert.equal(open.size, 0); assert.ok(most >= 8);
  assert.ok(Math.max(...steps(ev)) < 0.25, `longest push ${Math.max(...steps(ev)).toFixed(2)} m`);
  assert.equal(DANCE.RATE, 30);
});
test('the camera gone: every stroke ends within 0.5 s, with no more messages', () => {
  const { ev, ad } = rig(), fake = fakeDancer({});
  for (let f = 0; f < 120; f++) { const m = fake.at(f / 60); if (m) ad.message(m, T0 + f / 60); ad.frame(T0 + f / 60); }
  for (let f = 120; f < 150; f++) ad.frame(T0 + f / 60);
  assert.equal(ad.view.active, 0); assert.equal(ev.filter(e => e.phase === 'start').length, ev.filter(e => e.phase === 'end').length);
});
test('the bridge: the window\'s line becomes limbs on the picture, mirrored, over the learnt floor', () => {
  const line = { t: 10, capture: 10005.4, n: 1, p: [[2, 2400, ...new Array(76).fill(0)], [0, 2400, ...new Array(76).fill(0)]] };
  const put = (i, u, v, c = 800, z = 2400) => line.p[0].splice(2 + 4 * i, 4, u * 10, v * 10, z, c);
  put(10, 420, 288); put(11, 220, 183, 800, -3100); put(17, 340, 498); put(18, 300, 498, 200);
  const pl = createPlacer(); let m = pl.line(line), was = pl.height;
  assert.ok(Math.abs(was - 0.9) < 0.02, 'eased in, no jump');
  for (let i = 0; i < 300; i++) m = pl.line(line);
  const l = m.people[0].limbs;
  assert.equal(m.t, 10005); assert.equal(m.people.length, 1, 'person 0 is nobody');
  assert.ok(l.lh[0] < -0.4 && l.rh[0] > 0.4, 'the dancer\'s left is the picture\'s left');
  assert.ok(Math.abs(l.lf[1] - 0.08) < 0.001 && !('rf' in l), 'an unsure joint is left out');
  assert.ok(Math.abs(l.rh[1] - l.lh[1] - 0.5) < 0.001); assert.ok(Math.abs(pl.height - 1.08) < 0.001);
  const h0 = pl.height; for (const z of [50, 15000]) { line.p[0][1] = z; assert.deepEqual(pl.line(line).people[0].limbs, l, 'a nonsense distance keeps the last good one'); }
  assert.ok(Math.abs(pl.height - h0) < 0.001); assert.equal(createPlacer().line(line).people.length, 0);
  line.p[0][1] = 2400; line.p[0][2 + 4 * 17 + 1] = 5600; line.p[0][2 + 4 * 17 + 2] = 0; for (let i = 0; i < 200; i++) pl.line(line);
  assert.ok(Math.abs(pl.height - h0) < 0.001, 'an ankle with no distance of its own teaches nothing');
  assert.equal(pl.line({}), null); assert.ok(skeletonsOf(m));
});
test('the bridge serves this machine and the experiments folder only', async () => {
  const s = await serve(0), get = (p, headers = {}) => new Promise(ok => http.get({ host: '127.0.0.1', port: s.port, path: p, headers }, r => { r.resume(); ok(r.statusCode); }));
  try {
    assert.equal(await get('/experiments/scene.html'), 200); assert.equal(await get('/experiments/../CLAUDE.md'), 404);
    assert.equal(await get('/experiments/%2e%2e/CLAUDE.md'), 404); assert.equal(await get('/experiments/scene.html', { host: 'evil.test' }), 403);
    assert.equal(await get('/events', { origin: 'http://evil.test' }), 403);
  } finally { s.srv.close(); s.srv.closeAllConnections(); }
});
test('furniture taken for a person for two pictures gives no stroke', () => {
  const { ev, ad } = rig();
  for (let i = 0; i < 90; i++) { const t = i / 30; ad.message({ type: 'skeletons', v: 1, id: 'x', t: 1000 * t, people: i % 10 < 2 ? [{ k: 1 + (i / 10 | 0) % 2, limbs: { rh: [0.3 * (i % 2), 1] } }] : [] }, T0 + t); ad.frame(T0 + t); }
  assert.equal(ev.length, 0);
});
test('the shape: bits in the right place, mirrored by its box, junk refused', () => {
  const bits = Buffer.alloc(2880); bits[0] = 0x80; bits[2879] = 1;   // the first and the last cell
  const m = shapeOf({ t: 5, n: 1, m: { w: 160, h: 144, z: 2520, b: bits.toString('base64') } }, 1), s = silhouetteOf(m);
  assert.equal(s.cells.reduce((a, c) => a + c, 0), 510); assert.equal(s.cells[0], 255); assert.equal(s.cells[23039], 255);
  assert.ok(Math.abs(m.x0 - 1.6) < 1e-9 && Math.abs(m.x1 + 1.6) < 1e-9 && Math.abs(m.y0 - 2.44) < 1e-9);
  assert.ok(s.box[0] > s.box[2] && s.box[1] < s.box[3]);
  assert.equal(silhouetteOf({ ...m, b: 'AA' }), null); assert.equal(silhouetteOf({ ...m, w: 7 }), null); assert.equal(shapeOf({ t: 1, m: { z: 0 } }, 1), null);
  assert.ok(silhouetteOf(fakeDancer().shape(30)).cells.filter(Boolean).length > 1000);
});
