// The session diagnosis (qa/session-diag.mjs, #384) and the bakeoff's steady / after-cut split. No audio files, no
// network: synthetic beats, a small WAV written to a temp folder.
//   node --test qa/runner/test/session-diag.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as D from '../../session-diag.mjs';
import * as B from '../../bakeoff-score.mjs';

const QA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const grid = (bpm, from, to, phase = 0) => { const P = 60 / bpm, out = []; for (let t = from + phase; t < to; t += P) out.push(+t.toFixed(6)); return out; };
const rng = seed => () => {   // mulberry32: the same numbers on every machine
  seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const verdicts = (ref, times) => { const refs = B.refBeats(ref); return D.diagnose(refs, times, D.offsetRows(refs, times)); };

test('the reference: count, tempo by minute and the cuts (one tempo for a whole session would show here)', () => {
  const ref = [...grid(120, 0, 120), ...grid(132, 120, 240)], refs = B.refBeats(ref);
  const p = D.refProfile(refs, B.mixPoints(refs));
  assert.equal(p.beats, ref.length);
  assert.deepEqual(p.bins.map(b => b.bpm), [120, 120, 132, 132]);
  assert.equal(p.bpmMin, 120); assert.equal(p.bpmMax, 132);
  assert.equal(p.cuts.length, 1);
  assert.ok(Math.abs(p.cuts[0].t - 120) < 3, JSON.stringify(p.cuts));
  assert.equal(p.cuts[0].before, 120); assert.ok(p.cuts[0].after > 124, JSON.stringify(p.cuts));
});

test('the diagnosis: one band, drift, noise, two bands and octave', () => {
  const ref = grid(120, 0, 600);
  const one = verdicts(ref, ref.map(t => t + 0.02));
  assert.match(one.verdicts.join(), /one band/); assert.equal(one.in35, 100); assert.equal(one.chance35, 14);
  // a slanted band: 150 ppm between two clocks, 90 ms over 10 minutes
  const drift = verdicts(ref, ref.map(t => t * (1 + 1.5e-4)));
  assert.match(drift.verdicts.join(), /drift/, JSON.stringify(drift));
  assert.ok(Math.abs(drift.driftMsPerMin - 9) < 1, `9 ms per minute: ${drift.driftMsPerMin}`);
  // noise: beats at the right density but anywhere: about chance within +-35 ms
  const r = rng(7), noise = verdicts(ref, ref.map(t => t + (r() - 0.5) * 0.5).sort((a, b) => a - b));
  assert.match(noise.verdicts.join(), /noise/, JSON.stringify(noise));
  assert.ok(Math.abs(noise.in35 - 14) < 4, `about chance: ${noise.in35}`);
  // two bands: on the beat for 5 minutes, half a beat off for 5
  const two = verdicts(ref, ref.map(t => (t < 300 ? t : t + 0.25)));
  assert.match(two.verdicts.join(), /two bands/);
  // octave: twice the tempo
  const oct = verdicts(ref, grid(240, 0, 600));
  assert.match(oct.verdicts.join(), /octave/); assert.equal(oct.tempoRatio, 2);
});

test('the phase strip: an even row and a sharp one', () => {
  assert.equal(D.strip([1, 1, 1, 1, 1, 1, 1, 1]), '::::::::');
  assert.equal(D.strip([0, 0, 0, 8, 0, 0, 0, 0]), '   #    ');
  assert.equal(D.phaseBin(0), 4); assert.equal(D.phaseBin(-0.5), 0); assert.equal(D.phaseBin(0.4999), 7);
});

test('live: beats where the count crosses a whole number; states; holes and restarts make no beats', () => {
  const msgs = [];
  for (let t = 1000; t <= 3000; t += 50) msgs.push({ type: 'source', id: 'madmom', t, beats: (t - 1000) / 500, state: 'locked' });
  msgs.push({ type: 'source', id: 'madmom', t: 6000, beats: 30, state: 'lost' });   // a 3 s hole: nothing made up
  const b = D.liveBeats(msgs);
  assert.deepEqual(b.map(x => Math.round(x.t)), [1500, 2000, 2500, 3000]);
  const st = D.liveStates(msgs);
  assert.equal(st.per.locked, 2); assert.equal(st.per.gone, 3);
  assert.deepEqual(st.notLocked, [[3000, 6000]]);
  const by = D.liveSources([...msgs, { type: 'source', id: 'aubio', t: 5, beats: 0 }, { type: 'clock', t: 1 }, { type: 'source', id: '../x', t: 1, beats: 1 }]);
  assert.deepEqual([...by.keys()].sort(), ['aubio', 'madmom']);
});

test('the wall-to-recording map: the fastest deliveries, one line, the drift in ppm', () => {
  const r = rng(3), recs = [];
  for (let w = 0; w < 1500; w += 0.25) recs.push({ type: 'source', id: 'madmom', t: (1e6 + w) * 1000, ctx: 1e6 + w + 5 + 1e-4 * w + (r() < 0.2 ? 0 : r() * 0.03) });
  const m = D.wallMap(recs);
  assert.ok(Math.abs(m.ppm - 100) < 3, `100 ppm: ${m.ppm}`);
  assert.ok(Math.abs(m.toCtx(1e9) - (1e6 + 5)) < 0.002, 'the start maps to ctx + 5 s');
  assert.ok(m.jitterMs > 0 && m.jitterMs < 30);
  assert.equal(D.wallMap([{ type: 'beat', ctx: 1 }]), null);
});

test('a whole session: file runs and live sources on the recording, the report has numbers only', () => {
  const ref = grid(132, 10, 310), startCtx = 50, w0 = 1.7e12;
  const ctxOf = wms => (wms - w0) / 1000 + 100;                     // the conductor's clock: 100 s at w0
  const wallOf = t => w0 + (t + startCtx - 100) * 1000;             // recording time t -> wall ms
  const live = [], log = [];
  const P = 60 / 132;
  for (let t = 10; t < 310; t += 0.05) {
    const m = { type: 'source', id: 'madmom', t: wallOf(t), beats: (t - 10) / P, bpm: 132, confidence: 0.3, state: t < 200 ? 'locked' : 'lost' };
    live.push(m);
    if (Math.round(t * 20) % 5 === 0) log.push({ ...m, conf: 0.3, ctx: ctxOf(m.t) + 0.004 });
  }
  const runs = [
    { tracker: 'madmom', status: 'ok', beats: ref.map(t => [t + 0.01, t + 0.2]) },
    { tracker: 'aubio', status: 'ok', beats: ref.filter(t => t < 150 || t > 200).map(t => [t, t]) },
    { tracker: 'beatnet', status: 'dropped', why: 'x' },
  ];
  const d = D.diagnoseSession({ row: 'mac-2', refTimes: ref, runs, live, records: log, startCtx, levels: { winS: 1, seconds: 320, db: Array.from({ length: 320 }, (_, i) => (i >= 150 && i < 200 ? -40 : -12)) } });
  const by = Object.fromEntries(d.candidates.map(c => [c.id, c]));
  assert.deepEqual(Object.keys(by).sort(), ['aubio', 'live-madmom', 'madmom']);
  assert.equal(by.madmom.score.in, 100);
  assert.ok(by['live-madmom'].score.in > 95, `the live beats land on the recording: ${by['live-madmom'].score.in}`);
  assert.ok(Math.abs(by['live-madmom'].noBeat.noBeatS - 110) < 2, 'not locked from 200 s on');
  assert.ok(Math.abs(by.aubio.noBeat.noBeatS - 50) < 2, 'the 50 s gap');
  const quiet = by.aubio.noBeat.byLevel.find(b => b.from === -42);
  assert.ok(quiet && quiet.noBeatPct > 90, JSON.stringify(by.aubio.noBeat.byLevel));
  assert.ok(by.aubio.noBeat.levelR < -0.9, 'no beat follows the quiet stretch');
  assert.ok(Math.abs(d.clocks.ppm) < 1);
  const md = D.renderDiag(d);
  assert.match(md, /^### mac-2: diagnosis/);
  assert.match(md, /#### live-madmom \(live log, placed on the recording\)/);
  assert.match(md, /\| level dBFS \| s \| no beat % \|/);
  assert.doesNotMatch(md, /conductor-\d|\.wav|\.jsonl|qa-audio|sessions\//, 'no file names (R9)');
  const none = D.diagnoseSession({ row: 'mac-2', refTimes: ref, live, records: [], startCtx });
  assert.match(none.notes.join(), /no source records/);
});

test('levels: RMS dBFS per second of a PCM16 WAV, also one still being written (data length 0)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diag-')), sr = 8000, ch = 2, n = sr * 4;
  const data = Buffer.alloc(n * ch * 2);
  for (let i = 0; i < n; i++) { const v = i < sr * 2 ? Math.round(0.5 * 32767 * Math.sin(2 * Math.PI * 440 * i / sr)) : 0; for (let c = 0; c < ch; c++) data.writeInt16LE(v, (i * ch + c) * 2); }
  const head = len => { const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + len, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16);
    h.writeUInt16LE(1, 20); h.writeUInt16LE(ch, 22); h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * ch * 2, 28); h.writeUInt16LE(ch * 2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(len, 40); return h; };
  for (const [name, len] of [['a.wav', data.length], ['b.wav', 0]]) {
    fs.writeFileSync(path.join(dir, name), Buffer.concat([head(len), data]));
    const L = D.wavLevels(path.join(dir, name));
    assert.equal(L.db.length, 4, name);
    assert.ok(Math.abs(L.db[0] + 9) < 0.3, `a half-scale sine is about -9 dBFS RMS: ${L.db[0]}`);
    assert.equal(L.db[3], -120);
    assert.equal(L.seconds, 4);
  }
  fs.writeFileSync(path.join(dir, 'c.wav'), 'not a wav');
  assert.throws(() => D.wavLevels(path.join(dir, 'c.wav')), /not a WAV/);
});

test('bakeoff scorer: the 8 beats after a cut scored apart from steady play', () => {
  const ref = [...grid(120, 0, 60), ...grid(126, 60, 120)], refs = B.refBeats(ref), pts = B.mixPoints(refs);
  assert.equal(B.afterCutTimes(refs, pts).size, B.CUT_BEATS * pts.length);
  // keeps the old tempo for 6 s after the cut, then right: steady stays high, after cut is low
  const cand = [...grid(120, 0, 66), ...ref.filter(t => t >= 66)].map(t => [t, t]);
  const c = B.scoreRecording({ row: 'cut-1', refTimes: ref, runs: [{ tracker: 'late', status: 'ok', beats: cand }] }).candidates[0];
  assert.ok(c.inSteady > 90, JSON.stringify(c)); assert.ok(c.inAfterCut < 50, JSON.stringify(c));
  assert.equal(c.afterCutBeats, B.CUT_BEATS * pts.length);
  assert.match(B.renderRecording({ row: 'cut-1', refBeats: 1, playedS: 1, mixPoints: 1, candidates: [c] }), /\| steady % \| after cut % \|/);
});

test('bakeoff.sh: the reuse switch, a checked live file name, the diagnosis step after the score', () => {
  const sh = fs.readFileSync(path.join(QA, 'bakeoff.sh'), 'utf8');
  assert.equal(spawnSync('sh', ['-n', path.join(QA, 'bakeoff.sh')], { encoding: 'utf8' }).status, 0);
  assert.match(sh, /REUSE=\$\{BAKEOFF_REUSE:-0\}/);
  assert.match(sh, /\^beatd-\[0-9\]\{4\}-\[0-9\]\{4\}\\\.jsonl\$/);
  assert.match(sh, /node "\$HERE\/session-diag\.mjs" "\$@"/);
  assert.ok(sh.indexOf('bakeoff-score.mjs" "$@"') < sh.indexOf('session-diag.mjs" "$@"'), 'the diagnosis runs after the score');
  const bad = spawnSync('sh', [path.join(QA, 'bakeoff.sh'), 'conductor-20261129-235357', 'mac-2'], { encoding: 'utf8', env: { ...process.env, BAKEOFF_LIVE: '../etc/passwd' } });
  assert.notEqual(bad.status, 0); assert.match(bad.stderr, /not a beatd file name/);
});
