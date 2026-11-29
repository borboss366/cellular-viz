// The picked beat source steers the clock (docs/CELLULAR_VIZ_BRIEF_BEAT_SOURCES.md task 3: clock.js "gains the source
// ext"): clock.useSource / clock.sourceMessage in clock.js, the model in clock-ext.js. Same authority as line: the
// tempo locks, a small phase error slews (<= 3 %), a big one jumps on the next bar line, a lost source free-runs; the
// hand (nudge, tap, flip, x2 / half, hold, restart) works on top; ours keeps listening underneath.
// No browser: a fake AudioContext whose currentTime the test moves; a stub for our tracker; beatd's messages by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Clock = require('../../../experiments/clock.js');
const Ext = require('../../../experiments/clock-ext.js');
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const QA = { origin: 'qa' }, EPOCH = 1.7e12;
const wrapHalf = x => { let y = x - Math.round(x); if (y <= -0.5) y += 1; return y; };

function fakeContext() {
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  return {
    currentTime: 0, sampleRate: 48000, outputLatency: 0, baseLatency: 0, destination: { connect() {} },
    resume() {},
    createGain: () => ({ gain: param(), connect() {}, disconnect() {} }),
    createOscillator: () => ({ frequency: param(), connect() {}, start() {}, stop() {} }),
    createBufferSource: () => ({ buffer: null, connect() {}, start() {}, stop() {} }),
    createBiquadFilter: () => ({ type: '', frequency: { value: 0 }, connect() {} }),
    createBuffer: (ch, len) => ({ getChannelData: () => new Float32Array(len) }),
    createAnalyser: () => ({ fftSize: 2048, connect() {}, getFloatTimeDomainData() {} }),
  };
}
const SETTINGS = () => ({ bpm: 120, bpb: 4, muted: false, kick: 'x---x---x---x---', snare: '----x-------x---', hat: '--x---x---x---x-' });

// our tracker, as a stand-in: a fixed tempo from t = 0; counts the frames it gets
function stubOurs(bpm) {
  const P = 60 / bpm, jumps = [];
  let pushed = 0;
  return {
    jumps, state: 'locked', confidence: 0.9, hasModel: true, octaveLock: null,
    get bpm() { return bpm; }, get pushed() { return pushed; },
    push() { pushed++; }, beatsAt: t => t / P, timeOf: b => b * P, tap() {}, scaleTempo() {},
    snapshot() { return { state: 'locked', confidence: 0.9, octaveLock: null, bpm, tapped: false, lastJump: null }; },
  };
}

// a line clock on the stub, and beatd's fake source at src.bpm (phase src.ph), a message every 50 ms while src.on
function rig() {
  const ctx = fakeContext(), ours = stubOurs(120);
  let perf = 0;
  const c = Clock.create({ source: 'line', settings: SETTINGS(), audioContext: () => ctx, timers: false, pump: true,
    now: () => perf, epochNow: () => EPOCH + perf, tracker: ours, lineFeed: true, keys: false, extLib: Ext });
  c.start();
  const src = { id: 'fake', bpm: 124, ph: 0, on: true, last: -Infinity, conf: 1, state: 'locked' };
  const srcB = t => t * src.bpm / 60 + src.ph;   // the source's beats at heard time t (s); wall = EPOCH + t * 1000
  const step = ms => {
    ctx.currentTime += ms / 1000; perf += ms;
    if (src.on && perf - src.last >= 50) {
      src.last = perf;
      c.sourceMessage({ type: 'source', v: 1, id: src.id, t: EPOCH + perf, beats: srcB(perf / 1000), bpm: src.bpm, confidence: src.conf, state: src.state });
    }
    c.lineFrame({ t: ctx.currentTime, flux: 0 }); c.read();
  };
  const run = (secs, each) => { for (let i = 0, n = Math.round(secs * 100); i < n; i++) { step(10); if (each) each(); } };
  const diff = () => c.baseBeats(ctx.currentTime) - srcB(ctx.currentTime);   // + = the clock is ahead of the source
  return { c, ctx, ours, src, run, diff, srcB, get t() { return ctx.currentTime; } };
}
const onBar = (c, b) => { const p = (((b - c.oneAt) % 4) + 4) % 4; return p < 0.05 || p > 4 - 1e-6; };

test('beat source: the pick is one source jump (the whole beat kept), then the source\'s tempo and phase; a small error slews at <= 3 %, a big one jumps on the next bar line; lost after 2 s it free-runs, and comes back without a jump', () => {
  const r = rig(), { c } = r;
  r.src.ph = 0.1;
  r.run(5);
  assert.equal(c.beatSource, 'ours');
  assert.equal(c.read().bpm, 120);
  const from = c.baseBeats(r.t), j = c.useSource('fake', QA);
  assert.equal(j.kind, 'source'); assert.equal(j.origin, 'qa'); assert.equal(j.source, 'fake'); assert.equal(j.prev, 'ours');
  assert.ok(Math.abs(j.toBeats - from) <= 0.5 + 1e-9, `the beat count stays whole: ${from} -> ${j.toBeats}`);
  assert.ok(Math.abs(wrapHalf(r.diff())) < 1e-6, `on the source's phase at once: ${r.diff()}`);
  assert.equal(c.beatSource, 'fake'); assert.equal(c.trackerState.source, 'fake');
  const n0 = c.jumps.length;
  r.run(3);
  assert.equal(c.read().bpm, 124, 'the source\'s tempo');
  assert.ok(Math.abs(wrapHalf(r.diff())) < 1e-4);
  assert.equal(c.jumps.length, n0, 'following: no jump');
  assert.equal(c.trackerState.state, 'locked'); assert.equal(c.read().confidence, 1);
  // a small error (0.1 beat) slews, never faster than 3 % of the tempo
  r.src.ph += 0.1;
  let prev = r.diff(), maxStep = 0;
  r.run(4, () => { const d = r.diff(); maxStep = Math.max(maxStep, Math.abs(d - prev)); prev = d; });
  assert.ok(maxStep <= Ext.SLEW_RATE * 0.01 * 124 / 60 + 1e-9, `slew step ${maxStep}`);
  assert.ok(Math.abs(wrapHalf(r.diff())) < 0.005, `slewed onto the source: ${r.diff()}`);
  assert.equal(c.jumps.length, n0, 'a slew is no jump');
  // a big one (0.4 beat) jumps, on the next bar line
  r.src.ph += 0.4;
  r.run(3);
  const big = c.jumps.slice(n0);
  assert.equal(big.length, 1, JSON.stringify(big)); assert.equal(big[0].kind, 'acquire'); assert.equal(big[0].origin, 'source:fake');
  assert.ok(onBar(c, big[0].fromBeats), `on a bar line: ${big[0].fromBeats} (1 at ${c.oneAt})`);
  assert.ok(Math.abs(wrapHalf(r.diff())) < 0.01);
  // lost: free-run at the last tempo, confidence 0; back: a slew, no jump
  r.src.on = false; r.run(2.5);
  assert.equal(c.trackerState.state, 'free-run'); assert.equal(c.read().confidence, 0); assert.equal(c.read().bpm, 124);
  const nLost = c.jumps.length;
  r.src.on = true; r.run(1);
  assert.equal(c.trackerState.state, 'locked');
  assert.ok(Math.abs(wrapHalf(r.diff())) < 0.01);
  assert.equal(c.jumps.length, nLost, 'back: no jump');
});

test('beat source: the hand on top: a nudge and a tap stay put; flip lands half a beat on the bar line and stays on that side; x2 doubles until the second x2 releases it on a bar line; hold keeps the beat against the source until released', () => {
  const r = rig(), { c } = r;
  r.run(2); c.useSource('fake', QA); r.run(2);
  // nudge +10 ms: the clock stays 10 ms ahead of the source
  c.fix('nudge', 10, QA); r.run(2);
  assert.ok(Math.abs(wrapHalf(r.diff()) - 0.010 * 124 / 60) < 1e-3, `nudged: ${r.diff()}`);
  // tap: the tapped beat lands whole and stays where the hand put it
  r.run(0.13);
  c.fix('tap', QA);
  assert.ok(Math.abs(wrapHalf(c.baseBeats(r.t))) < 1e-6, 'the tapped beat is whole');
  const h = wrapHalf(r.diff()), nT = c.jumps.length;
  r.run(2);
  assert.ok(Math.abs(wrapHalf(r.diff() - h)) < 1e-3, `the tap stays: ${h} -> ${r.diff()}`);
  // flip: half a beat on the next bar line, then that side
  const fl = c.fix('flip', QA);
  assert.equal(fl.type, 'flip-scheduled');
  r.run(2.5);
  const fj = c.jumps.slice(nT).filter(j => j.kind === 'flip');
  assert.equal(fj.length, 1); assert.equal(fj[0].origin, 'qa');
  assert.ok(onBar(c, fj[0].fromBeats), `flip on a bar line: ${fj[0].fromBeats}`);
  r.run(2);
  assert.ok(Math.abs(wrapHalf(r.diff() - h - 0.5)) < 1e-3, `the other side: ${r.diff()}`);
  // x2: twice the source's tempo, still on its grid; the second x2 releases on a bar line
  c.fix('x2', QA); r.run(0.5);
  assert.equal(c.read().bpm, 248);
  assert.equal(c.handState.octaveHold.kind, 'x2');
  const h2 = wrapHalf(c.baseBeats(r.t) - 2 * r.srcB(r.t));
  r.run(2);
  assert.ok(Math.abs(wrapHalf(c.baseBeats(r.t) - 2 * r.srcB(r.t)) - h2) < 1e-3, 'the doubled grid follows the source');
  c.fix('x2', QA); r.run(2.5);
  assert.equal(c.read().bpm, 124);
  assert.ok(c.jumps.some(j => j.kind === 'octave' && j.release === 'x2'));
  assert.equal(c.handState.octaveHold, null);
  // hold: the source moves 0.3 beat; the held clock keeps its beat (no jump); released, it goes back on a bar line
  const hold = c.fix('hold', QA);
  assert.equal(hold.on, true); assert.equal(c.trackerState.held.on, true);
  r.run(0.5);
  const hh = wrapHalf(r.diff()), nH = c.jumps.length;
  r.src.ph += 0.3;
  r.run(4);
  assert.equal(c.jumps.length, nH, 'held: no jump');
  assert.ok(Math.abs(wrapHalf(r.diff() + 0.3 - hh)) < 1e-3, `held: the clock kept its beat: ${r.diff()}`);
  c.fix('hold', QA); r.run(3);
  assert.equal(c.trackerState.held, null);
  const back = c.jumps.slice(nH);
  assert.equal(back.length, 1, JSON.stringify(back)); assert.equal(back[0].kind, 'acquire');
  assert.ok(onBar(c, back[0].fromBeats));
  assert.ok(Math.abs(wrapHalf(r.diff() - hh)) < 0.01, `back on the source (with the hand's phase): ${r.diff()}`);
});

test('beat source: ours listens all along and back to it keeps the whole beat count; restart on a source starts its hand state over; a source not heard yet is joined at its first message; only the hand picks; the conductor hands every message over and picks on the bar line', () => {
  const r = rig(), { c, ours } = r;
  r.run(2); c.useSource('fake', QA);
  const p0 = ours.pushed;
  r.run(2);
  assert.ok(ours.pushed - p0 >= 190, `ours got every frame: ${ours.pushed - p0}`);
  // restart on the source: the octave hold goes, the clock is back on the source at once
  c.fix('x2', QA); r.run(0.5);
  assert.equal(c.read().bpm, 248);
  const rs = c.fix('restart', QA);
  assert.equal(rs.type, 'restart'); assert.equal(rs.source, 'fake');
  r.run(0.5);
  assert.equal(c.read().bpm, 124, 'the octave hold started over');
  assert.equal(c.handState.octaveHold, null);
  assert.ok(Math.abs(wrapHalf(r.diff())) < 1e-3, `on the source: ${r.diff()}`);
  // back to ours
  const from = c.baseBeats(r.t), back = c.useSource('ours', QA);
  assert.equal(back.kind, 'source'); assert.equal(back.prev, 'fake'); assert.equal(back.source, 'ours');
  assert.ok(Math.abs(back.toBeats - from) <= 0.5 + 1e-9, `${from} -> ${back.toBeats}`);
  r.run(1);
  assert.equal(c.read().bpm, 120); assert.equal(c.beatSource, 'ours'); assert.equal(c.trackerState.source, 'ours');
  assert.ok(Math.abs(wrapHalf(c.baseBeats(r.t) - ours.beatsAt(r.t))) < 1e-9, 'on ours\'s phase');
  // only the hand (and QA) picks; the same pick again does nothing
  assert.equal(c.useSource('fake', { origin: 'page' }), null);
  assert.equal(c.beatSource, 'ours');
  assert.equal(c.fixRejected[c.fixRejected.length - 1].kind, 'source');
  assert.equal(c.useSource('ours', QA), null);
  // a source not heard yet: the clock runs on as it is, and goes onto the source at its first message
  r.src.on = false;
  c.useSource('quiet', QA);
  assert.equal(c.trackerState.state, 'acquire');
  r.run(0.5);
  assert.equal(c.read().bpm, 120, 'nothing heard: the tempo it had');
  const nQ = c.jumps.length;
  r.src.id = 'quiet'; r.src.on = true; r.run(0.5);
  const q = c.jumps.slice(nQ);
  assert.equal(q.length, 1); assert.equal(q[0].kind, 'acquire'); assert.equal(q[0].origin, 'source:quiet');
  assert.ok(Math.abs(wrapHalf(r.diff())) < 1e-3);
  // the conductor: every source message to the clock; the pick steers it when it lands on the bar line
  const html = fs.readFileSync(path.join(REPO, 'experiments', 'clock-conductor.html'), 'utf8');
  assert.match(html, /<script src="clock-ext\.js"><\/script>/);
  assert.match(html, /clock\.sourceMessage\(m\);/);
  assert.match(html, /clock\.useSource\(l\.to, \{ origin: 'fix:' \+ \(srcOrigin \|\| 'key'\) \}\)/);
  assert.match(html, /clock\.beatSource !== sources\.picked/, 'a pick made before Play is taken when the clock plays');
});

// beatd's trackers report confidence on scales with nothing in common (madmom ~0.02-0.3, aubio ~2, BeatNet ~0.9):
// the source is followed on its state and freshness alone; its number is only shown (snapshot().sourceConf)
for (const conf of [0.02, 2.1]) {
  test(`beat source: a locked source at confidence ${conf} is followed (the tempo locks, a small error slews, a big one jumps on a bar line) and the clock's confidence is 1; snapshot().sourceConf shows the raw number`, () => {
    const r = rig(), { c } = r;
    r.src.conf = conf; r.src.ph = 0.1;
    r.run(2); c.useSource('fake', QA);
    assert.ok(Math.abs(wrapHalf(r.diff())) < 1e-6, `on the source at the pick: ${r.diff()}`);
    const n0 = c.jumps.length;
    r.run(2);
    assert.equal(c.read().bpm, 124); assert.equal(c.trackerState.state, 'locked');
    assert.equal(c.read().confidence, 1);
    assert.equal(c.trackerState.sourceConf, conf);
    r.src.ph += 0.1; r.run(4);
    assert.ok(Math.abs(wrapHalf(r.diff())) < 0.005, `slewed: ${r.diff()}`);
    assert.equal(c.jumps.length, n0, 'a slew is no jump');
    r.src.ph += 0.4; r.run(3);
    const big = c.jumps.slice(n0);
    assert.equal(big.length, 1, JSON.stringify(big)); assert.equal(big[0].kind, 'acquire');
    assert.ok(onBar(c, big[0].fromBeats), `on a bar line: ${big[0].fromBeats}`);
    assert.equal(c.read().confidence, 1); assert.equal(c.trackerState.sourceConf, conf);
  });
}

test('beat source: a source that says lost or waiting, or is older than LOST_S, is not followed at any confidence (0.9 and 2.1 too): free-run, the clock\'s confidence 0', () => {
  for (const conf of [0.02, 0.9, 2.1]) {
    for (const how of ['lost', 'waiting', 'stale']) {
      const r = rig(), { c } = r;
      r.src.conf = conf;
      r.run(2); c.useSource('fake', QA); r.run(1);
      assert.equal(c.trackerState.state, 'locked');
      if (how === 'stale') r.src.on = false; else r.src.state = how;
      r.src.bpm = 130;   // what it would steer to, if it were followed
      r.run(how === 'stale' ? Ext.LOST_S + 0.5 : 1);
      const at = `${how} at ${conf}`;
      assert.equal(c.trackerState.state, 'free-run', at);
      assert.equal(c.read().confidence, 0, at);
      assert.equal(c.read().bpm, 124, `${at}: free-runs at the last tempo`);
    }
  }
});

test('beat source: after a tap set, a fresh source at confidence 0.1 that disagrees for longer than DEFER_S books an override on a bar line; one that comes within DEFER_PCT ends the defer', () => {
  const msg = (m, t, bpm, conf = 0.1) => m.source({ t, beats: t * bpm / 60, bpm, conf, state: 'locked', at: t }, t);
  const run = (m, t0, secs, bpm, each) => {
    let t = t0;
    for (let i = 0; i < secs * 100; i++) { t = t0 + (i + 1) * 0.01; if (i % 5 === 0) msg(m, t, bpm); const j = m.tick(t); if (j && each) each(j, t); }
    return t;
  };
  // disagrees: 124 against a tap set at 130 (4.8 %), at confidence 0.1
  const m = Ext.createExtModel({ t: 0, beats: 0, bpm: 124, id: 'fake' });
  let t = run(m, 0, 1, 124);
  assert.equal(m.confidence, 1); assert.equal(m.snapshot().sourceConf, 0.1);
  m.tap({ t, bpm: 130 });
  assert.equal(m.tapped, true);
  const over = [];
  t = run(m, t, Ext.DEFER_S - 0.5, 124);
  assert.equal(m.tapped, true); assert.equal(m.scheduled, null, 'not before DEFER_S');
  assert.ok(Math.abs(m.bpm - 130) < 1e-9, 'the hand\'s tempo while deferring');
  t = run(m, t, 3, 124, j => over.push(j));
  const ov = over.filter(j => j.kind === 'override');
  assert.equal(ov.length, 1, JSON.stringify(over));
  assert.ok(Math.abs(ov[0].fromBeats / 4 - Math.round(ov[0].fromBeats / 4)) < 0.05, `on a bar line: ${ov[0].fromBeats}`);
  assert.equal(m.tapped, false); assert.ok(Math.abs(m.bpm - 124) < 1e-9, 'the source\'s tempo again');
  // agrees: the source comes to 128 (within 3 % of the tapped 130) at confidence 0.1, and the defer ends
  const a = Ext.createExtModel({ t: 0, beats: 0, bpm: 124, id: 'fake' });
  t = run(a, 0, 1, 124);
  a.tap({ t, bpm: 130 });
  t = run(a, t, 1, 124);
  assert.equal(a.tapped, true);
  run(a, t, 0.2, 128);
  assert.equal(a.tapped, false, 'the source agrees: the defer ends');
  assert.ok(Math.abs(a.bpm - 128) < 1e-9);
  assert.ok(!a.jumps.some(j => j.kind === 'override'));
});

test('beat source: CONF_MIN and DEFER_CONF are gone from clock-ext.js', () => {
  assert.equal(Ext.CONF_MIN, undefined); assert.equal(Ext.DEFER_CONF, undefined);
  assert.doesNotMatch(fs.readFileSync(path.join(REPO, 'experiments', 'clock-ext.js'), 'utf8'), /CONF_MIN|DEFER_CONF/);
});
