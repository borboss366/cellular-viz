// Flash evidence (report-only): the worker moved out of check-shared unchanged, the evidence part changes no result,
// the two controls through the same worker code, and the plot / heat map / numbers / geometry. No browser here; the
// clips (Chromium's MediaRecorder) are made on the box.
//   node --test qa/runner/test/flash-evidence.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WORKER } from '../../flash-worker.mjs';
import * as C from '../../flash-controls.mjs';
import * as E from '../../flash-evidence.mjs';

const QA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const small = { AW: 160, AH: 90, fov: 40, secs: 3, fps: 60 };   // the window is 40 x 30 here (160 x 120 at 640 x 360)

test('check-shared runs the worker from qa/flash-worker.mjs, with evidence on, and adds only report-only rows', () => {
  const src = fs.readFileSync(path.join(QA, 'check-shared.mjs'), 'utf8');
  assert.match(src, /import \{ WORKER \} from '\.\/flash-worker\.mjs';/);
  assert.doesNotMatch(src, /const WORKER = `/, 'one copy of the worker');
  assert.match(src, /W\.postMessage\(\{ init: \{ AW, AH, fov, evidence: true \} \}\)/);
  assert.match(src, /res\.flash\.flashFail > 0 \|\| res\.flash\.redFail > 0/, 'evidence only when a flash row failed');
  assert.match(src, /add\(`\$\{key === 'red' \? 'red' : 'general'\} flash evidence \(report-only\)`, null,/, 'the evidence row is ℹ️ (null), never a gate');
  // the gate's rule and thresholds are where they were
  assert.match(WORKER, /if \(fMax > 0\.25\) R\.flashFail\+\+; if \(rMax > 0\.25\) R\.redFail\+\+;/);
  assert.match(WORKER, /if \(L - A\[i\] >= 0\.1 && A\[i\] < 0\.8\)/);
  assert.match(WORKER, /ww = Math\.round\(AW \* 10 \/ m\.init\.fov\)/);
});

test('evidence on or off: the worker reports exactly the same result', () => {
  for (const kind of ['onoff', 'grating']) {
    const frame = i => ({ t: 1000 * i / 60, px: C.controlFrame(kind, i / 60, small.AW, small.AH, small.fov) });
    const on = C.runWorker({ ...small, n: 180, frame, evidence: true }), off = C.runWorker({ ...small, n: 180, frame, evidence: false });
    assert.equal(JSON.stringify(on.R), JSON.stringify(off.R), kind);
    assert.ok(on.evidence && on.evidence.flash, `${kind}: a snapshot`); assert.equal(off.evidence, null);
  }
});

test('control 1, 5 Hz on/off: it fails, and the window mean itself flashes', () => {
  const { R, evidence } = C.runControl('onoff', small);
  assert.ok(R.flashFail > 0, 'fails'); assert.equal(R.worst.flash.v, 1);
  const a = E.analyse(evidence.flash, small.AW);
  assert.ok(a.meanFlashesLast1s >= 4, `the mean flashes: ${a.meanFlashesLast1s} in the trailing 1 s`);
  assert.ok(a.meanP2PLast1s > 0.8, `swing ${a.meanP2PLast1s}`);
  assert.equal(a.pixelShare4, 1, 'every pixel flashes 4 times in the trailing 1 s');
  assert.equal(a.pix.length, 3);
  assert.equal(R.redFail, 0, 'grey: no red flash');
});

test('control 2, drifting grating with a constant mean: the per-pixel count fails, the mean does not flash', () => {
  const { R, evidence } = C.runControl('grating', small);
  assert.ok(R.flashFail > 0, 'every pixel crosses 0.10 twice per period at 5 Hz, so the per-pixel count fails');
  const a = E.analyse(evidence.flash, small.AW);
  assert.equal(a.meanFlashCount, 0, 'the window mean never moves by 0.10');
  assert.ok(a.meanP2PLast1s < 0.02, `the window mean is flat: ${a.meanP2PLast1s}`);
  // counted afresh from 1 s before the worst frame, so the first flash may be cut: at least 3 of the 5 a second
  assert.ok(a.pix.every(p => p.inLast1s >= 3), JSON.stringify(a.pix.map(p => p.inLast1s)));
});

test('the 10 % rule on a series, the plot, the heat map and the geometry', () => {
  const ser = [0.1, 0.1, 0.5, 0.5, 0.1, 0.1, 0.5, 0.15, 0.12].map((v, i) => ({ t: i, v }));
  assert.deepEqual(E.transitions(ser), [2, 4, 6, 7]);
  assert.deepEqual(E.flashesOf(E.transitions(ser)), [4, 7]);
  assert.deepEqual(E.transitions([0.85, 0.95, 0.85, 0.95].map((v, i) => ({ t: i, v }))), [], 'the darker state must be under 0.80');
  const g = E.geometry(40, 160, 120);
  assert.equal(g.screenCm, 72.79); assert.deepEqual(g.winCm, [18.2, 13.6]); assert.equal(g.exact10Cm, 17.5);
  assert.match(g.text, /160×120 of 640×360 analysis px \(640×480 at 1440p\)/);
  const { evidence } = C.runControl('onoff', small), s = evidence.flash, a = E.analyse(s, small.AW);
  const svg = E.plotSvg(a, 'control <test>');
  assert.match(svg, /^<svg /); assert.equal((svg.match(/<polyline /g) || []).length, 4, 'the mean and 3 pixels');
  assert.match(svg, /control &lt;test&gt;/);
  const png = E.heatPng(s.heat, small.AW, small.AH, s.at, s.win);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png.readUInt32BE(16), small.AW); assert.equal(png.readUInt32BE(20), small.AH);
  const md = E.evidenceMd('flash', a, g, ['plot.svg', 'heat.png'], [{ name: 'x', expect: 'y', fail: 3, worst: 1, a }]);
  assert.match(md, /flashes of the window mean in the trailing 1 s \| \d+/);
  assert.match(md, /Seen from 1 m, the screen is 72\.8 cm wide and the window 18\.2 × 13\.6 cm; an exact 10° at the centre is 17\.5 cm/);
  assert.doesNotMatch(md, /\.html|conductor-|sessions\//, 'no names');
});

test('decode: the page\'s base64 snapshot back to typed arrays', () => {
  const b = u8 => Buffer.from(u8).toString('base64');
  const raw = { AW: 4, AH: 2, flash: { t: 1, at: [0, 0], win: [2, 2], half: [2, 1], end: 2, heat: b([4, 4, 0, 0, 4, 4, 0, 0]), frames: [{ t: 1, w: b([1, 2, 3, 4]), h: b([9, 9]) }] }, red: null };
  const d = E.decode(raw);
  assert.deepEqual([...d.flash.heat], [4, 4, 0, 0, 4, 4, 0, 0]); assert.deepEqual([...d.flash.frames[0].w], [1, 2, 3, 4]); assert.equal(d.red, null);
});
