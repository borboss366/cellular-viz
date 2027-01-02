// The scoring, where the answer is known: a made-up player with the camera's faults. node --test prototype/dance-machine/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOVES, CLAP } from '../moves.js';
import { BEAT, beatMark, createTrack, delayFrom, findStart, poseFromLine } from '../score.js';
import { fakePlayer } from '../player.js';
const T0 = 1000, by = id => MOVES.find(m => m.id === id);
function play(opt, move, { as = move, beats = 16, seed = 1, delay = 0.07 } = {}) {
  const pl = fakePlayer({ seed, ...opt }), tr = createTrack();
  for (let i = -60; i < (beats + 1) * BEAT * 30; i++) { const t = T0 + i / 30; tr.add(poseFromLine(pl.line(t, move, (t - T0) / BEAT))); }
  const m = []; for (let b = 2; b < beats; b++) m.push(beatMark(tr, as, b, T0, delay));
  const mean = k => m.reduce((a, x) => a + x[k], 0) / m.length;
  return { m, score: mean('score'), lag: mean('lag'), great: m.filter(x => x.mark === 'great').length / m.length, miss: m.filter(x => x.mark === 'miss').length / m.length, hit: m.filter(x => x.mark === 'great' || x.mark === 'good').length / m.length };
}
const SIDED = MOVES.filter(m => !['arms-up', 'star', 'step-touch'].includes(m.id));
const show = {};
test('every move copied well is mostly great', () => { for (const m of MOVES) for (const seed of [1, 2, 3]) { const r = play({}, m, { seed }); (show[m.id] ||= {}).clean = r.score; assert.ok(r.hit >= 0.9, `${m.id} seed ${seed}: hit ${r.hit.toFixed(2)}, score ${r.score.toFixed(2)}`); } });
test('a quarter second late is never great, and is called late', () => { for (const m of MOVES) { const r = play({ late: 0.25 }, m); show[m.id].late = r.score; assert.ok(r.hit <= 0.1, `${m.id}: ${r.hit}`); assert.ok(r.lag > 0.17, `${m.id}: lag ${r.lag.toFixed(3)}`); } });
test('small delays are measured to within a picture (33 ms)', () => { for (const m of MOVES) for (const late of [-0.1, 0, 0.1]) { const r = play({ late }, m); assert.ok(Math.abs(r.lag - late) < 0.034, `${m.id} ${late}: ${r.lag.toFixed(3)}`); } });
test('half size scores clearly under the clean move', () => { for (const m of MOVES) { const r = play({ size: 0.5 }, m); show[m.id].small = r.score; assert.ok(r.score < show[m.id].clean - 0.25, `${m.id}: ${r.score.toFixed(2)} against ${show[m.id].clean.toFixed(2)}`); } });
test('the wrong side misses', () => { for (const m of SIDED) { const r = play({ other: true }, m); show[m.id].other = r.score; assert.ok(r.hit <= 0.1, `${m.id}: ${r.hit.toFixed(2)}`); } });
test('standing still scores nothing', () => { for (const m of MOVES) { const r = play({ still: true }, m); show[m.id].still = r.score; assert.ok(r.score < 0.15 && r.hit === 0, `${m.id}: ${r.score.toFixed(2)}`); } });
const mixed = {};
test('another move does not pass for this one', () => { for (const a of MOVES) for (const b of MOVES) if (a !== b) { const r = play({}, a, { as: b }); if (r.score > 0.3) mixed[`${a.id} as ${b.id}`] = r.score; assert.ok(r.great <= 0.1, `${a.id} passes for ${b.id}: ${r.great.toFixed(2)}`); } });
test('nobody there: unseen, not missed', () => { assert.equal(beatMark(createTrack(), MOVES[0], 4, T0).mark, 'unseen'); });
test('the claps give the delay', () => { for (const delay of [0.03, 0.1, 0.2]) { const pl = fakePlayer({ delay }), tr = createTrack(); for (let i = 0; i < 130; i++) { const t = T0 + i / 30; tr.add(poseFromLine(pl.line(t, CLAP, (t - T0) / BEAT))); } const d = delayFrom(tr, CLAP, 1, 8, T0); assert.ok(d.ok && Math.abs(d.delay - delay) < 0.034, `${delay}: ${d.delay.toFixed(3)}`); } });
test('a recorded take is lined up with its script from the dance alone', () => {
  const parts = [[CLAP, 8], [by('disco'), 16], [by('robot'), 16], [by('star'), 16], [CLAP, 8]].reduce((o, [move, n]) => { const l = o[o.length - 1]; o.push({ move, from: l ? l.from + l.n + 8 : 0, n }); return o; }, []);
  const pl = fakePlayer({}), tr = createTrack(), S = T0 + 23.4;
  for (let t = T0; t < S + 60; t += 1 / 30) { const b = (t - S) / BEAT, q = parts.find(x => b >= x.from && b < x.from + x.n); tr.add(poseFromLine(pl.line(t, q && q.move, q ? b - q.from : 0))); }
  const f = findStart(tr, parts, T0, T0 + 50); assert.ok(Math.abs(f.start - S) < 0.15, `${(f.start - S).toFixed(2)} s off`);
});
test('table', () => { if (process.env.SHOW) console.log(mixed), console.table(Object.fromEntries(Object.entries(show).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([a, b]) => [a, +b.toFixed(2)]))]))); });
