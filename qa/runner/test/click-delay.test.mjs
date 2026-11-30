// The click delay (qa/click-delay.mjs, #389): clicks found in a WAV, the grid through them, a tracker's offset and the
// DELAY_MS that cancels it under beatd's t_wall_ms + DELAY_MS. A small synthetic WAV in a temp folder; no network.
//   node --test qa/runner/test/click-delay.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as C from '../../click-delay.mjs';
import * as D from '../../session-diag.mjs';

const QA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const rng = seed => () => {
  seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
// a stereo PCM16 WAV of `secs` s: quiet noise, and a 3 ms 2 kHz click at each time in `clicks`
function writeWav(file, { sr = 16000, secs, clicks, noise = 0.002, len = 0 }) {
  const n = Math.round(sr * secs), ch = 2, data = Buffer.alloc(n * ch * 2), r = rng(5), y = new Float64Array(n);
  for (let i = 0; i < n; i++) y[i] = (r() - 0.5) * 2 * noise;
  for (const t of clicks) { const i0 = Math.round(t * sr); for (let j = 0; j < Math.round(0.003 * sr) && i0 + j < n; j++) y[i0 + j] += 0.6 * Math.sin(2 * Math.PI * 2000 * j / sr) * (1 - j / (0.003 * sr)); }
  for (let i = 0; i < n; i++) { const v = Math.max(-32768, Math.min(32767, Math.round(y[i] * 32767))); data.writeInt16LE(v, i * 4); data.writeInt16LE(v, i * 4 + 2); }
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(ch, 22); h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * ch * 2, 28); h.writeUInt16LE(ch * 2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(len === 'stream' ? 0 : data.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, data]));
}
const grid = (t0, bpm, from, to) => { const P = 60 / bpm, out = []; for (let t = t0; t < to; t += P) if (t >= from) out.push(+t.toFixed(6)); return out; };

test('windows: parsed, and anything else refused', () => {
  assert.deepEqual(C.parseClicks('230.4-299.5@120,2160-2209.5@112.8'), [{ from: 230.4, to: 299.5, bpm: 120 }, { from: 2160, to: 2209.5, bpm: 112.8 }]);
  for (const bad of ['', '1-2', '2-1@120', '1-2@1000', '1-2@120;rm', '1-2@120,']) assert.throws(() => C.parseClicks(bad), /clicks/, bad);
});

test('clicks in a WAV: onsets, the grid through them (period, residual), a still-growing file too', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'click-')), clicks = grid(2.1234, 120, 0, 19);
  for (const [name, len] of [['a.wav', 0], ['b.wav', 'stream']]) {
    const f = path.join(dir, name); writeWav(f, { secs: 20, clicks, len });
    const w = C.readWavWindow(f, 1, 18);
    assert.equal(w.sr, 16000); assert.ok(Math.abs(w.from - 1) < 1e-9); assert.equal(w.x.length, 17 * 16000);
    const on = C.clickOnsets(w.x, w.sr, w.from, 120);
    const inWin = clicks.filter(t => t >= 1 && t <= 18);
    assert.equal(on.length, inWin.length, `${name}: one onset per click`);
    for (let i = 0; i < on.length; i++) assert.ok(Math.abs(on[i] - inWin[i]) < 0.0005, `${name}: onset ${on[i]} vs ${inWin[i]}`);
    const g = C.fitGrid(on, 120);
    assert.ok(Math.abs(g.P - 0.5) < 2e-5, `period ${g.P}`); assert.ok(g.residMs < 0.5); assert.equal(g.used, on.length);
    assert.ok(Math.abs(Math.abs(g.ppm)) < 50, `ppm ${g.ppm}`);
  }
  assert.equal(C.fitGrid([1, 1.5, 2], 120), null, 'fewer than 4 onsets: no grid');
  const bad = path.join(dir, 'c.wav'); fs.writeFileSync(bad, 'nope');
  assert.match(C.findClicks(bad, [{ from: 0, to: 1, bpm: 120 }])[0].why, /not a WAV/);
});

test('a tracker 15 ms early needs DELAY_MS +15; 20 ms late needs -20; beats off the grid are not matched', () => {
  const g = { t0: 2.0, P: 0.5 };
  const early = C.clickOffsets(grid(2.0, 120, 2, 30).map(t => t - 0.015), g, 2, 30);
  assert.equal(early.medianMs, -15); assert.equal(early.delayMs, 15); assert.equal(early.matched, early.beats);
  assert.equal(early.ticks, 57);
  const late = C.clickOffsets(grid(2.0, 120, 2, 30).map(t => t + 0.02), g, 2, 30);
  assert.equal(late.delayMs, -20);
  const half = C.clickOffsets(grid(2.25, 120, 2, 30), g, 2, 30);
  assert.equal(half.matched, 0, 'half a beat off: nothing matched'); assert.equal(half.delayMs, undefined);
  assert.deepEqual(C.clickOffsets([1, 2], null, 0, 3), { beats: 0, matched: 0 });
});

test('the session report: the click table per window and candidate, live rows over their own span', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'click-')), f = path.join(dir, 's.wav');
  const clicks = [...grid(1.0, 120, 1, 9), ...grid(12.0, 112.8, 12, 19)];
  writeWav(f, { secs: 20, clicks });
  const found = C.findClicks(f, C.parseClicks('1-9@120,12-19@112.8'));
  assert.ok(found.every(w => w.grid), JSON.stringify(found));
  const ref = grid(1.0, 120, 1, 20);
  const runs = [{ tracker: 'madmom', status: 'ok', beats: clicks.map(t => [t - 0.012, t]) }];
  const d = D.diagnoseSession({ row: 'mac-3', refTimes: ref, runs, clicks: found });
  const m = d.candidates[0].clicks;
  assert.equal(m.length, 2);
  for (const k of m) { assert.ok(Math.abs(k.medianMs + 12) < 0.6, JSON.stringify(k)); assert.ok(Math.abs(k.delayMs - 12) < 0.6); }
  const md = D.renderDiag(d);
  assert.match(md, /\*\*Click delay\*\* \(#389\)/);
  assert.match(md, /\| madmom \| 1-9 \| \d+ \/ \d+ \/ \d+ \| -1[12](\.\d)? \|/);
  assert.match(md, /\| \+1[12](\.\d)? \|/, 'DELAY_MS printed with its sign');
  assert.doesNotMatch(md, /\.wav|\.jsonl|sessions\//, 'no file names (R9)');
  // a live log that ends early is scored over its own span, not penalised for the rest of the recording
  const startCtx = 10, w0 = 1.7e12, P = 0.5, live = [], log = [];
  for (let t = 1; t < 10; t += 0.05) {
    const msg = { type: 'source', id: 'madmom', t: w0 + (t + startCtx) * 1000, beats: (t - 1) / P, bpm: 120, state: 'locked' };
    live.push(msg); if (Math.round(t * 20) % 5 === 0) log.push({ ...msg, ctx: (msg.t - w0) / 1000 + 0.003 });
  }
  const s = D.diagnoseSession({ row: 'mac-3', refTimes: ref, live, records: log, startCtx });
  const lm = s.candidates.find(c => c.id === 'live-madmom');
  assert.ok(lm.score.lost < 5, `lost only inside its span: ${lm.score.lost}`);
  assert.ok(lm.span[1] < 10.5);
});

test('bakeoff.sh: BAKEOFF_CLICKS is checked and passed to the diagnosis', () => {
  const sh = fs.readFileSync(path.join(QA, 'bakeoff.sh'), 'utf8');
  assert.equal(spawnSync('sh', ['-n', path.join(QA, 'bakeoff.sh')], { encoding: 'utf8' }).status, 0);
  assert.match(sh, /CLICKS=\$\{BAKEOFF_CLICKS:-\}/);
  assert.match(sh, /set -- "\$@" --clicks "\$CLICKS"/);
  const bad = spawnSync('sh', [path.join(QA, 'bakeoff.sh'), 'conductor-20261130-151649', 'mac-3'], { encoding: 'utf8', env: { ...process.env, BAKEOFF_CLICKS: '1-2@120;rm -rf' } });
  assert.notEqual(bad.status, 0); assert.match(bad.stderr, /not click windows/);
});
