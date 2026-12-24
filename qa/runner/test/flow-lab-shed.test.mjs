// tools/flow-lab-shed.mjs's arguments and check-13's natural row, without Chrome (third review of #578).
// A bad argument stops the tool before it loads Playwright or opens a port: exit 2 and a line naming the argument.
// The natural row is built by qa/check-13-shed.mjs's naturalRow, so its text is reached here from a made-up result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { naturalRow } from '../../check-13-shed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TOOL = path.join(ROOT, 'tools', 'flow-lab-shed.mjs');
// PLAYWRIGHT points nowhere: if a case got past the checks, it would fail on the import, not exit 2 with our line
const shed = args => spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8', timeout: 20000, env: { ...process.env, PLAYWRIGHT: '/nonexistent/playwright.mjs' } });

test('flow-lab-shed: every number argument that is not a number, or out of range, is refused with exit 2 and named', () => {
  const CASES = [
    [['--bpms', '120,abc'], /--bpms: 'abc' is not a number/],
    [['--bpms', '120,,90'], /--bpms: '' is not a number/],
    [['--bpms', '0x10'], /--bpms: '0x10' is not a number/],
    [['--bpms', '0'], /--bpms: 0 is out of range/],
    [['--iters', '1e'], /--iters: '1e' is not a number/],
    [['--iters', '2.5'], /--iters: 2\.5 is out of range/],
    [['--speeds', '0.5,x'], /--speeds: 'x' is not a number/],
    [['--speeds', '2'], /--speeds: 2 is out of range/],
    [['--winds', 'abc'], /--winds: 'abc' is not a number/],
    [['--winds', '-0.1'], /--winds: -0\.1 is out of range/],
    [['--warm', 'ten'], /--warm: 'ten' is not a number/],
    [['--warm', '-1'], /--warm: -1 is under 0/],
    [['--warm'], /--warm needs a value/],
    [['--port', 'x'], /--port: 'x' is not a number/],
    [['--port', '8789'], /--port: 8789 is not 0 or 8791 and up/],
    [['--locks', 'maybe'], /--locks: 'maybe' is not on or off/],
  ];
  for (const [args, why] of CASES) {
    const r = shed(args);
    assert.equal(r.status, 2, `${args.join(' ')}: exit 2 (got ${r.status}: ${r.stderr.trim().split('\n')[0]})`);
    assert.match(r.stderr.split('\n')[0], why, args.join(' '));
    assert.match(r.stderr, /usage: node tools\/flow-lab-shed\.mjs/, `${args.join(' ')}: the usage line`);
  }
});

test("check-13's natural row: calibrate() is labelled as the adaptive run, the forced-40 numbers and the adaptive ones as before", () => {
  const s = (zeroCross, stReal, iters) => ({ zeroCross, fourier: zeroCross, stReal, stSim: stReal, amp: 150, iters });
  const res = { calibrate: { before: 1.2081, fNat: 1.1973, iters: 25 },
    shed: { 90: s(0.764, 0.2014, 40), 120: s(1.006, 0.1988, 40), 150: s(1.22, 0.193, 40) },
    shedAuto: { 90: s(0.765, 0.2018, 25), 120: s(1.18, 0.2334, 20), 150: s(1.195, 0.189, 20) } };
  const row = naturalRow(res, true);
  assert.match(row, /^\| natural St steady ±10 % across 90\/120\/150 BPM \(\?lock=0, real clock, forced 40 iterations: .*\) \| ✅ \| /);
  assert.match(row, /\| calibrate\(\) \(adaptive, 25 iterations, reported only\): fNat 1\.2081 → 1\.1973 · 90 BPM: 0\.764 Hz real/, 'calibrate() says it ran adaptive, with its count');
  assert.match(row, /150 BPM: 1\.22 Hz real \(Fourier 1\.22\), St 0\.193 \(sim 0\.193\), amp 150 · adaptive, reported only: 90 BPM: St 0\.2018, 25 it · 120 BPM: St 0\.2334, 20 it · 150 BPM: St 0\.189, 20 it \|$/);
  assert.match(naturalRow(res, false), / \| ❌ \| /, 'the verdict as passed in');
  assert.match(naturalRow({ ...res, calibrate: { before: 1.2081, fNat: 1.2 } }, true), /calibrate\(\) \(adaptive, \? iterations, reported only\)/, 'no count: ?');
});
