// The browser net's verdict rules (flow-lab-proof-verdict.mjs, #559), without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verdict, skipReason, gpuState, llamaSeen, fmtGpu } from './flow-lab-proof-verdict.mjs';

const STILLS = [60, 300, 600];
// a render's outcome: X = the normal one, Y = another (a different still at 60 and other numbers)
const R = k => ({ stills: { 60: { sha: k === 'X' ? 'aa' : 'bb' }, 300: { sha: 'cc' }, 600: { sha: 'dd' } }, divergenceRMS: { rms: k === 'X' ? 1 : 2 }, dyeMass: k === 'X' ? 0.5 : 0.6 });
const v = s => verdict({ b: R(s[0]), a: R(s[1]), b2: R(s[2]), a2: R(s[3]) }, STILLS).verdict;   // order b, a, b', a'

test('both sides repeat: equal compares, any difference fails', () => {
  assert.equal(v('XXXX'), 'equal');
  assert.equal(v('XYXY'), 'fail');
  assert.match(verdict({ b: R('X'), a: R('Y'), b2: R('X'), a2: R('Y') }, STILLS).why, /still at frame 60, divergenceRMS\(\), dyeMass\(\)/);
});

test("before repeats, after does not: one after equal to before = an odd render, not judged", () => {
  assert.equal(v('XYXX'), 'not-judged');
  assert.equal(v('XXXY'), 'not-judged');
  assert.match(verdict({ b: R('X'), a: R('Y'), b2: R('X'), a2: R('X') }, STILLS).why, /after is the odd render/);
});

test('before repeats, both afters differ from it and from each other: fails', () => {
  const Z = { ...R('Y'), dyeMass: 0.7 };
  assert.equal(verdict({ b: R('X'), a: R('Y'), b2: R('X'), a2: Z }, STILLS).verdict, 'fail');
});

test("before does not repeat: not judged, whatever after did", () => {
  for (const s of ['XXYX', 'XYYY', 'YXXX', 'XYYX']) assert.equal(v(s), 'not-judged', s);
});

test("the skip reason carries each render's stills and the GPU at each start, on one line", () => {
  const S = (a, b, c) => ({ stills: { 60: { sha: a + '0000' }, 300: { sha: b + '0000' }, 600: { sha: c + '0000' } } });
  const renders = [['before', S('aaaaaa', 'bbbbbb', 'cccccc')], ['after', S('dddddd', 'bbbbbb', 'cccccc')]];
  const why = 'this machine did not repeat itself (after != after\': the still at frame 60),\nnot judged';
  assert.equal(skipReason(why, renders, [['before', 'busy 0%, VRAM 70 MB, GTT 14 MB'], ['after', 'busy 3%, VRAM 70 MB, GTT 14 MB']], STILLS),
    "this machine did not repeat itself (after != after': the still at frame 60), not judged; stills 60/300/600: before aaaaaa/bbbbbb/cccccc | after dddddd/bbbbbb/cccccc; GPU at each start: before busy 0%, VRAM 70 MB, GTT 14 MB | after busy 3%, VRAM 70 MB, GTT 14 MB");
  // the same state at every start (the Mac: none) is said once
  assert.match(skipReason('x', renders, [['before', 'no GPU state here'], ['after', 'no GPU state here']], STILLS), /; GPU at each start: no GPU state here$/);
});

test('a difference only in a number counts', () => {
  const b = R('X'), a = { ...R('X'), dyeMass: 0.5000001 };
  assert.equal(verdict({ b, a, b2: R('X'), a2: { ...a } }, STILLS).verdict, 'fail');
});

test('the GPU state and llama-server, read from given folders', () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'flp-verdict-'));
  try {
    const dev = path.join(t, 'drm/card1/device');
    fs.mkdirSync(dev, { recursive: true });
    fs.writeFileSync(path.join(dev, 'gpu_busy_percent'), '97\n');
    fs.writeFileSync(path.join(dev, 'mem_info_vram_used'), String(512 * 1048576));
    fs.writeFileSync(path.join(dev, 'mem_info_gtt_used'), String(3000 * 1048576));
    assert.deepEqual(gpuState(path.join(t, 'drm')), { busy: 97, vramMB: 512, gttMB: 3000 });
    assert.equal(fmtGpu(gpuState(path.join(t, 'drm'))), 'busy 97%, VRAM 512 MB, GTT 3000 MB');
    assert.equal(gpuState(path.join(t, 'none')), null);
    fs.writeFileSync(path.join(dev, 'gpu_busy_percent'), '');   // an empty read is unknown, not 0
    fs.writeFileSync(path.join(dev, 'mem_info_vram_used'), '\n');
    assert.deepEqual(gpuState(path.join(t, 'drm')), { busy: null, vramMB: null, gttMB: 3000 });
    assert.equal(fmtGpu(gpuState(path.join(t, 'drm'))), 'busy ?%, VRAM ? MB, GTT 3000 MB');
    assert.equal(fmtGpu(null), 'no GPU state here');

    const proc = path.join(t, 'proc');
    fs.mkdirSync(path.join(proc, '41'), { recursive: true }); fs.writeFileSync(path.join(proc, '41/comm'), 'node\n');
    assert.equal(llamaSeen({ procRoot: proc, markers: [] }), 'llama-server: not running');
    fs.mkdirSync(path.join(proc, '42')); fs.writeFileSync(path.join(proc, '42/comm'), 'llama-server\n');
    assert.equal(llamaSeen({ procRoot: proc, markers: [] }), 'llama-server: running (pid 42)');
    const marker = path.join(t, '.containerenv'); fs.writeFileSync(marker, '');
    assert.equal(llamaSeen({ procRoot: proc, markers: [marker] }), 'llama-server: not visible from the container');
  } finally { fs.rmSync(t, { recursive: true, force: true }); }
});
