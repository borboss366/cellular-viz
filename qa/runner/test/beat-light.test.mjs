// The beat-light row (#598, qa/beat-light.mjs) and its Mac tool (tools/beat-light.mjs): the arithmetic on made-up
// curves, the query each load gets, the row's words, and the tool's arguments and set lists. No browser here: the
// page side is run by the tool on the Mac and by check-shared on the box.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compare, row, verdictOf, beatQuery, whereInBar, measureBar, LIMIT, FRAMES_PER_BEAT, LEAD_BEATS, NAME } from '../../beat-light.mjs';
import { parseArgs, setEntries, extraScenes, table } from '../../../tools/beat-light.mjs';
import { wouldFailRows } from '../pr-comment.mjs';
import { beatLight, timed, whyNotMeasured } from '../../beat-light.mjs';
import { fileURLToPath } from 'node:url';

const START = 16;
// a load's frames from LEAD_BEATS before the bar to its end, L from f(beat in the bar)
const load = (f, start = START, bars = 1) => {
  const frames = [];
  for (let k = -LEAD_BEATS * FRAMES_PER_BEAT; k < 4 * bars * FRAMES_PER_BEAT; k++) frames.push({ beats: start + k / FRAMES_PER_BEAT, L: f(k / FRAMES_PER_BEAT), w: 1 });
  return { start, frames };
};
// a clean control: the scene repeats, so the row stands on the one bar
const rep = c => ({ ...c, noise: { gap: 0, gapY: 0, foldGap: 0, shape: 0 } });
const flat = () => 0.2;
// a flash on every beat: +a for the 6 frames from each beat
const pump = a => b => 0.2 + ((b >= 0 && (b % 1) < 6 / FRAMES_PER_BEAT - 1e-9) ? a : 0);

test('beat light: the same curve has no gap, no step, and passes', () => {
  const c = compare(load(flat), load(flat));
  assert.equal(c.gap, 0); assert.equal(c.kick, 0); assert.equal(c.kickSnare, 0); assert.equal(c.frames, 120);
  const r = row(rep(c));
  assert.equal(r.over, false); assert.equal(r.pass, null); assert.equal(r.name, NAME); assert.equal(r.kind, 'one bar');
  assert.doesNotMatch(r.detail, /would fail/);
});

test('beat light: a flash on every beat is found, where it is and how big', () => {
  const c = compare(load(pump(0.05)), load(flat));
  assert.ok(Math.abs(c.gap - 0.05) < 1e-12);
  assert.equal(c.at, 0); assert.equal(c.sign, 1);
  assert.ok(Math.abs(c.kick - 0.05) < 1e-12 && Math.abs(c.kickSnare - 0.05) < 1e-12);
  const r = row(rep(c));
  assert.equal(r.over, true); assert.equal(r.pass, null, 'report-only: never a fail');
  assert.match(r.detail, /^would fail · over 0\.03 · one bar: largest gap 0\.050 at beat 1\.00 \(on brighter\), repeatable/);
});

test('beat light: the snare beats alone, and a darker beat', () => {
  const snare = b => 0.2 + ((Math.floor(b) === 1 || Math.floor(b) === 3) && (b % 1) < 0.1 ? 0.02 : 0);
  const c = compare(load(snare), load(flat));
  assert.ok(Math.abs(c.kick) < 1e-12); assert.ok(Math.abs(c.kickSnare - 0.02) < 1e-12);
  assert.equal(whereInBar(c.at), '2.00');
  assert.equal(row(rep(c)).over, false, `0.02 is within ${LIMIT}`);
  const dark = compare(load(b => 0.2 - (b >= 2.5 && b < 2.6 ? 0.04 : 0)), load(flat));
  assert.equal(dark.sign, -1); assert.equal(whereInBar(dark.at), '3.50');
  assert.match(row(rep(dark)).detail, /on darker/);
});

test('beat light: the lead-in is not in the bar, and a breathing curve shows in the beat-on range', () => {
  const c = compare(load(b => (b < 0 ? 0.9 : 0.2)), load(flat));
  assert.equal(c.gap, 0, 'frames before the bar are only the steps\' "frame before"');
  // ignores beatGain: the same pump in both loads, no gap, but its range shows
  const same = compare(load(pump(0.1)), load(pump(0.1)));
  assert.equal(same.gap, 0); assert.ok(Math.abs(same.rangeOn - 0.1) < 1e-12);
});

test('beat light: loads that do not line up are an error, said in the row', () => {
  assert.match(compare(load(flat, 16), load(flat, 20)).error, /different bars/);
  const off = load(flat); off.frames = off.frames.map(f => ({ ...f, beats: f.beats + 0.01 }));
  assert.match(compare(load(flat), off).error, /frame 0 is at beat/);
  const r = row({ error: 'beat on: the page did not start' });
  assert.equal(r.pass, null); assert.match(r.detail, /^not measured: beat on: the page did not start/);
});

test('beat light: each load keeps the pass\'s scene and knobs, the clock and the gain fixed over them', () => {
  const q = new URLSearchParams(beatQuery('s=13-flow-lab&recipe=ink&w=2560&h=1440&dpr=1&beatGain=3&seed=7', 0));
  assert.equal(q.get('s'), '13-flow-lab'); assert.equal(q.get('recipe'), 'ink');
  for (const k of ['w', 'h', 'dpr', 'muted']) assert.equal(q.get(k), null);
  assert.deepEqual(['clock', 'audio', 'capture', 'seed', 'bpm', 'limiter', 'beatGain'].map(k => q.get(k)), ['metronome', 'clock', '1', '1', '120', 'off', '0']);
  assert.equal(new URLSearchParams(beatQuery('s=39-psy-pulse', 1)).get('beatGain'), '1');
});

test('beat-light tool: arguments, and the scenes of both sets', () => {
  const a = parseArgs(['16-neon-lines', '13-flow-lab?recipe=kh', '--port', '0']);
  assert.equal(a.port, 0);
  assert.deepEqual(a.scenes.map(s => s.query), ['s=16-neon-lines', 's=13-flow-lab&recipe=kh']);
  assert.equal(parseArgs(['--sets']).port, 8798);
  assert.throws(() => parseArgs([]), /name a scene/);
  assert.throws(() => parseArgs(['--extra']), /goes with --sets/);
  assert.throws(() => parseArgs(['neon']), /not a scene id/);
  const e = setEntries();
  assert.ok(e.some(x => x.set === 'set.json') && e.some(x => x.set === 'test-set.json'));
  assert.ok(e.every(x => !/null/.test(x.query)), 'a null in a set query is dropped');
  const x = extraScenes(e);
  assert.ok(x.every(s => !e.some(y => new URLSearchParams(y.query).get('s') === s.label)), 'extras are in neither set');
  assert.ok(x.every(s => !/-(math|check)$/.test(s.label)));
});

test('beat light: the display-luma gap is measured beside L, and does not set the row', () => {
  const withY = (ld, f) => ({ ...ld, frames: ld.frames.map(x => ({ ...x, Y: f(x.beats - ld.start) })) });
  const c = compare(withY(load(flat), b => (b >= 1 && b < 1.2 ? 0.3 : 0.2)), withY(load(flat), () => 0.2));
  assert.ok(Math.abs(c.gapY - 0.1) < 1e-12); assert.equal(whereInBar(c.atY), '2.00');
  assert.equal(c.gap, 0); assert.equal(row(rep(c)).over, false, 'the limit is on L');
  assert.match(row(rep(c)).detail, /display luma Y′ gap 0\.100 at beat 2\.00/);
});

// 8 bars; the noise: a different level in every bar of each load (a simulation's drift), the same in no two bars or
// loads, and of mean 0 over the 8 bars (a whole turn of the sine), so the fold averages it away exactly
const drift = (seed, b) => 0.1 * Math.sin(seed * 7.3 + Math.floor(b / 4) * 2 * Math.PI / 8);
const noisy = (seed, beat, lift = 0) => load(b => 0.2 + drift(seed, b) + lift + (beat ? pump(0.05)(b % 4) - 0.2 : 0), START, 8);

test('beat light: a scene that does not repeat is judged on the fold, the beat kept and the noise averaged away', () => {
  const c = compare(noisy(1, true), noisy(2, false));
  assert.equal(c.fold.bars, 8);
  assert.ok(c.gap > LIMIT, `one bar is the noise (${c.gap})`);
  assert.ok(Math.abs(c.fold.gap - 0.05) < 1e-9, `the fold keeps the pump (${c.fold.gap})`);
  assert.ok(Math.abs(c.fold.shape - (0.05 - 0.05 * 6 / 30)) < 1e-9, 'the swing: the pump less its own mean over the bar');
  const noise = { gap: 0.2, gapY: 0.2, foldGap: 0.004, shape: 0.004 };
  const v = verdictOf({ ...c, noise });
  assert.equal(v.kind, 'folded'); assert.equal(v.value, c.fold.gap); assert.equal(v.noise, 0.004); assert.equal(whereInBar(v.at), '1.00');
  const r = row({ ...c, noise });
  assert.match(r.detail, /not repeatable load to load \(control's one-bar gap 0\.200\): folded over 8 bars, gap 0\.050 at beat 1\.00 \(control's 0\.004\), its bar-locked swing 0\.040/);
  assert.equal(r.over, true);
  assert.match(row(c).detail, /^inconclusive: no control: folded/); assert.equal(row(c).over, null);
  const loud = row({ ...c, noise: { ...noise, foldGap: 0.05 } });
  assert.equal(loud.kind, 'inconclusive'); assert.equal(loud.over, null); assert.doesNotMatch(loud.detail, /would fail/);
  // a run saved before the control kept its folded gap: inconclusive, not judged on a number it never had
  assert.equal(verdictOf({ ...c, noise: { gap: 0.2, gapY: 0.2, shape: 0.004 } }).kind, 'inconclusive');
  // no beat at all, only the noise: the fold is flat
  assert.ok(compare(noisy(1, false), noisy(2, false)).fold.gap < 1e-9);
});

test('beat light: an even lift of the whole frame on the beat shows in a scene that does not repeat', () => {
  const c = compare(noisy(1, false, 0.04), noisy(2, false));
  assert.ok(c.fold.shape < 1e-9, 'no swing: the lift is even');
  const r = row({ ...c, noise: { gap: 0.2, gapY: 0.2, foldGap: 0.004, shape: 0.004 } });
  assert.equal(r.kind, 'folded'); assert.ok(Math.abs(r.value - 0.04) < 1e-9); assert.equal(r.over, true);
});

// a stand-in page for measureBar: each STEP expression moves `frames` on by its n; beats(frames) is the page's clock;
// the canvas is lit from the first step and steady, so the page has settled at its first settle check
const fakePage = beats => { let frames = 0;
  return async expr => { if (!expr.includes('__flowStep.advance')) return true;
    frames += +/i < (\d+);/.exec(expr)[1];
    return { beats: beats(frames), frames, w: 1, errors: [], calm: false, m: expr.includes('m: null') ? null : { L: 0.2, Y: 0.2, max: 100 } }; }; };
const noSleep = async () => {};

test('beat light: measureBar keeps the same frames however late the page settled', async () => {
  for (const offset of [0, 1, 7, 13, 29]) {
    const r = await measureBar(fakePage(f => (f + offset) / FRAMES_PER_BEAT), noSleep, { startBeat: 16, bars: 1 });
    assert.equal(r.error, undefined, `offset ${offset}`);
    assert.equal(r.start, 16);
    assert.ok(Math.abs(r.frames[0].beats - (16 - LEAD_BEATS)) < 1e-9, `offset ${offset}: first frame at ${r.frames[0].beats}`);
    assert.equal(r.frames.length, (4 + LEAD_BEATS) * FRAMES_PER_BEAT);
  }
  // a page already past the lead-in moves on a whole bar
  const late = await measureBar(fakePage(f => 15.6 + f / FRAMES_PER_BEAT), noSleep, { startBeat: 16, bars: 1 });
  assert.equal(late.start, 20); assert.ok(Math.abs(late.frames[0].beats - 19.5) < 1e-9);
});

test('beat light: measureBar ends with a reason when the beats stop', async () => {
  const stuck = await measureBar(fakePage(() => 0), noSleep, { startBeat: 16, bars: 1 });
  assert.match(stuck.error, /never reached the bar/);
  // the beats stop inside the bars
  const stops = await measureBar(fakePage(f => Math.min(f / FRAMES_PER_BEAT, 17)), noSleep, { startBeat: 16, bars: 1 });
  assert.match(stops.error, /the bars never ended/);
});

test('beat light: a row over the limit reads as one "would fail" in the box comment, its range and steps shown', () => {
  const r = row(rep(compare(load(pump(0.05)), load(flat))));
  assert.equal(r.over, true);
  const [w] = wouldFailRows(`| ${r.name} | ℹ️ | ${r.detail} |`);
  assert.match(w.value, /^over 0\.03 · one bar/);
  assert.match(r.detail, /beat-on range 0\.050/);
  const t = table([{ label: '99-test', set: 'asked', result: rep(compare(load(pump(0.05)), load(flat))) }]);
  const [head, , line] = t.split('\n');
  assert.equal(head.split('|').length, line.split('|').length);
  assert.match(head, /beat-on range/); assert.match(line, /\| 0\.050 \|$/);
});

test('beat light: an aborted run stops at its next step and opens no more pages', async () => {
  const stop = new AbortController(); let opened = 0;
  const open = async () => { opened++; const ev = fakePage(f => f / FRAMES_PER_BEAT);
    return { evaluate: async e => { stop.abort(); return ev(e); }, sleep: noSleep, close: async () => {} }; };
  const r = await beatLight(open, 's=99-test', { signal: stop.signal, bars: 1 });
  assert.match(r.error, /stopped/); assert.equal(opened, 1);
  // the shared time limit: a page that never answers fails the call with a message
  await assert.rejects(timed(() => new Promise(() => {}), 20)('1'), /did not answer in 0\.02 s/);
});

test('beat light: a stop during the control load is a stopped run, not a missing control', async () => {
  const stop = new AbortController(); let opened = 0;
  const open = async () => { if (++opened === 3) stop.abort();
    return { evaluate: fakePage(f => f / FRAMES_PER_BEAT), sleep: noSleep, close: async () => {} }; };
  const r = await beatLight(open, 's=99-test', { signal: stop.signal, bars: 1 });
  assert.equal(opened, 3);
  assert.match(r.error, /^stopped/);
});

test('beat light: the box measures the hosted scenes and the own pages the sets name, and says why for any other', () => {
  const exp = fileURLToPath(new URL('../../../experiments', import.meta.url));
  assert.equal(whyNotMeasured(exp, 'scene.html', 's=26-lattice-gas'), null);
  for (const p of ['24-paint-pour.html', '11-riemann-show.html', '27-eq-calibrate.html']) assert.equal(whyNotMeasured(exp, p, ''), null, p);
  assert.match(whyNotMeasured(exp, 'scene.html', ''), /without \?s=/);
  assert.match(whyNotMeasured(exp, '01-gray-scott.html', ''), /^own page, in neither set/);
  // the row it gives: not measured, report-only
  const r = row({ error: whyNotMeasured(exp, '01-gray-scott.html', '') });
  assert.equal(r.pass, null); assert.match(r.detail, /^not measured: own page, in neither set/);
});
