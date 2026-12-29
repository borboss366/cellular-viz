// tools/scene-strip.mjs (the strip of frames a builder looks at, .claude/skills/webgl-scene/SKILL.md section 5): its
// arguments, its list of frames from the scenes' own declarations, and that it closes the Chrome it starts on every
// exit path. Node only: the Chrome here is a stub that never answers (the strips themselves are made on the Mac).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnLimited } from '../../../tools/child-limit.mjs';
import { fileURLToPath } from 'node:url';
import { parseArgs, rangesOf, stripPlan, framesTo, missed, notOnStrip, shiftPage, barsToShift, readyCheck } from '../../../tools/scene-strip-frames.mjs';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
// Hodge's module reads window.Dive (16-dive.js, a classic script on its page): the stand-in tools/scene-catalogue.mjs uses
globalThis.Dive = createRequire(import.meta.url)('../../../experiments/16-dive.js');
const hodge = await import('../../../experiments/16-hodge-kaleidoscope.mjs');
const cake = await import('../../../experiments/42-cake-three.mjs');

test('arguments: one hosted scene by name; --bar a whole bar after warm-up; --port 0 or 8791 and up, never 8790', () => {
  assert.deepEqual(parseArgs(['16-hodge-kaleidoscope']), { scene: '16-hodge-kaleidoscope', bar: 5, port: 0, chrome: null });
  assert.deepEqual(parseArgs(['42-cake-three', '--bar', '6', '--port', '8793', '--chrome', '/x/chrome']), { scene: '42-cake-three', bar: 6, port: 8793, chrome: '/x/chrome' });
  assert.throws(() => parseArgs([]), /no scene named/);
  for (const bad of ['hodge', '16-Hodge', '../16-hodge', '16-hodge.mjs', 'experiments/16-hodge']) assert.throws(() => parseArgs([bad]), /NN-name/, bad);
  assert.throws(() => parseArgs(['16-hodge-kaleidoscope', '42-cake-three']), /one scene at a time/);
  for (const p of ['8790', '80', '8789', 'x', '-1', '70000']) assert.throws(() => parseArgs(['42-cake-three', '--port', p]), /--port/, p);
  assert.equal(parseArgs(['42-cake-three', '--port', '0']).port, 0);
  for (const b of ['0', '1', '1.5', 'x']) assert.throws(() => parseArgs(['42-cake-three', '--bar', b]), /--bar/, b);
  assert.throws(() => parseArgs(['42-cake-three', '--bar']), /needs a value/);
  assert.throws(() => parseArgs(['42-cake-three', '--muted']), /unknown option/);
});

test('the frames: 8 across the bar every half beat, 4 no-beat one bar apart after the fade, the same on every scene', () => {
  const { pages } = stripPlan({}, { bar: 5 });
  const main = pages[0];
  assert.equal(main.forceAt, 20);
  assert.deepEqual(main.frames.filter(f => f.row === 'locked').map(f => f.beat), [16, 16.5, 17, 17.5, 18, 18.5, 19, 19.5]);
  assert.deepEqual(main.frames.filter(f => f.row === 'nobeat').map(f => f.beat), [25, 29, 33, 37]);
  assert.deepEqual(stripPlan({}, { bar: 6 }).pages[0].frames.slice(0, 2).map(f => f.beat), [20, 20.5]);
  // to the frame: 30 stepped frames a beat at 120 bpm, a beat behind is never stepped back to
  assert.equal(framesTo(15.866666666666728, 16), 4);
  assert.equal(framesTo(16, 16.5), 15);
  assert.equal(framesTo(16.1, 16), null);
  assert.equal(missed(16.000000000000057, 16), false);
  assert.equal(missed(16 + 1 / 60, 16), false);   // half a frame
  assert.equal(missed(16 + 1 / 30, 16), true);    // a whole frame
  // a page that settled after bar 2's downbeat moves on by whole bars, labels and the no-beat force with it
  const late = shiftPage(stripPlan({}, { bar: 2 }).pages[0], 1);
  assert.equal(late.forceAt, 12);
  assert.deepEqual(late.frames.slice(0, 2).map(f => [f.label, f.beat]), [['bar 3 · 0/8', 8], ['bar 3 · 1/8', 8.5]]);
  assert.deepEqual(late.frames.filter(f => f.row === 'nobeat').map(f => [f.label, f.beat]), [['no beat 1', 17], ['no beat 2', 21], ['no beat 3', 25], ['no beat 4', 29]]);
  const end = shiftPage(stripPlan(cake).pages[3], 2);
  assert.deepEqual([end.forceAt, end.frames[0].beat, end.frames[0].label], [null, 24, 'orbit = 0']);
});

test('the bar shift: none on or within half a frame of the first beat; an exact bar boundary is that bar; a part-bar rounds up', () => {
  assert.equal(barsToShift(3.6, 16), 0);                 // settled long before
  assert.equal(barsToShift(16, 16), 0);                  // on it
  assert.equal(barsToShift(16 + 1e-12, 16), 0);          // float noise past it
  assert.equal(barsToShift(16 + 1 / 60, 16), 0);         // half a frame: within missed()'s tolerance
  assert.equal(barsToShift(16 + 1 / 30, 16), 1);         // a whole frame late: the next bar
  assert.equal(barsToShift(20, 16), 1);                  // exactly one bar late: bar + 1, not bar + 2
  assert.equal(barsToShift(20 + 1e-12, 16), 1);          // and float noise past that boundary
  assert.equal(barsToShift(24, 16), 2);
  assert.equal(barsToShift(17.3, 16), 1);                // a real part-bar
  assert.equal(barsToShift(21.3, 16), 2);
});

test('the ready wait: lit goes on; a page that failed while black stops at once with its own error; else wait, then time out', () => {
  const black = { max: 0 }, ok = { errors: [], calm: false, lost: 0 };
  assert.equal(readyCheck({ lum: { max: 200 }, health: { errors: ['x'], calm: true, lost: 1 } }).state, 'lit');   // lit: errors are the page end's
  assert.deepEqual(readyCheck({ lum: black, health: ok, waitedMs: 500 }), { state: 'wait', reason: null });
  assert.equal(readyCheck({ lum: { max: 8 }, health: ok }).state, 'wait');   // 8 is still black
  const thrown = readyCheck({ lum: black, health: ok, thrown: ['TypeError: boom\n    at frame (x.mjs:1)'], waitedMs: 50 });
  assert.equal(thrown.state, 'error');
  assert.equal(thrown.reason, 'page error: TypeError: boom (while the canvas was still black)');
  assert.match(readyCheck({ lum: black, health: { ...ok, errors: ['Error: init failed'] } }).reason, /page error: Error: init failed/);
  assert.equal(readyCheck({ lum: black, health: { ...ok, errors: ['Error: a\n at f', 'Error: a\n at g', 'Error: b'] } }).reason, 'page error: Error: a (x2) | Error: b (while the canvas was still black)');
  assert.match(readyCheck({ lum: black, health: { ...ok, calm: true } }).reason, /calm fallback/);
  assert.match(readyCheck({ lum: black, health: { ...ok, lost: 1 } }).reason, /1 WebGL context\(s\) lost/);
  // an error wins over the timeout: the real reason, not "black"
  assert.equal(readyCheck({ lum: black, health: { ...ok, calm: true }, waitedMs: 20000 }).state, 'error');
  const late = readyCheck({ lum: { max: 3.25 }, health: ok, waitedMs: 10001 });
  assert.deepEqual(late, { state: 'timeout', reason: 'the scene drew nothing lit in 10 s of real time (brightest luma 3.3)' });
});

test('Hodge (CONTROLS, 7 ranges): beat through ?beatGain, the other six through the host knob path, 26 frames', () => {
  const r = rangesOf(hodge);
  assert.deepEqual(r.map(x => [x.name, x.how]), [['beat', 'beatGain'], ['dive', 'knob'], ['glint', 'knob'], ['shapeRate', 'knob'], ['spin', 'knob'], ['tileRadius', 'knob'], ['trail', 'knob']]);
  const { pages, cells } = stripPlan(hodge);
  assert.equal(cells.length, 0);
  assert.equal(pages.length, 1 + 14);
  assert.equal(pages.reduce((n, p) => n + p.frames.length, 0), 26);
  assert.deepEqual(pages[1].query, { beatGain: '0' }); assert.deepEqual(pages[2].query, { beatGain: '3' });
  const dive1 = pages.find(p => p.name === 'dive = 1');
  assert.deepEqual(dive1.query, { map: 'knob1.dive' });
  assert.deepEqual(dive1.step, { control: 'knob1', delta: 1, name: 'dive', end: 1 });
  assert.equal(pages.find(p => p.name === 'trail = 0').step.delta, -1);
  for (const p of pages.slice(1)) { assert.equal(p.frames.length, 1); assert.equal(p.frames[0].beat, 16); assert.equal(p.forceAt, null); }
  assert.deepEqual(notOnStrip(hodge), ['nextShape (action)', 'diveIn (switch)']);
});

test('Cake Three (no CONTROLS): beat and its four macros through ?macroN, 22 frames', () => {
  assert.equal(cake.CONTROLS, undefined);
  assert.deepEqual(rangesOf(cake).map(x => [x.name, x.how, x.macro]), [['beat', 'beatGain', null], ['orbit', 'macro', 1], ['spread', 'macro', 2], ['colour', 'macro', 3], ['intensity', 'macro', 4]]);
  const { pages } = stripPlan(cake);
  assert.equal(pages.reduce((n, p) => n + p.frames.length, 0), 22);
  assert.deepEqual(pages.find(p => p.name === 'intensity = 1').query, { macro4: '1' });
  assert.ok(pages.every(p => p.step === null));
  assert.deepEqual(notOnStrip(cake), []);
});

test('more ranges than the host reads: past the 12th, a macro through ?macroN, any other a grey cell, not a page', () => {
  const ranges = Array.from({ length: 13 }, (_, i) => ({ name: `r${i + 1}`, label: `r ${i + 1}`, kind: 'range', default: 0.5 }));
  const CONTROLS = [{ name: 'beat', label: 'beat', kind: 'range', default: 0.5 }, ...ranges, { name: 'go', label: 'go', kind: 'action' }];
  const MACROS = [{ slot: 'macro1', name: 'r12', label: 'r 12', default: 0.5 }];   // r12 is range 13: past the 12th
  const r = rangesOf({ CONTROLS, MACROS });
  assert.equal(r.length, 14);
  assert.deepEqual(r.slice(10).map(x => [x.name, x.place, x.how]), [['r10', 11, 'knob'], ['r11', 12, 'knob'], ['r12', 13, 'macro'], ['r13', 14, 'none']]);
  const { pages, cells } = stripPlan({ CONTROLS, MACROS });
  assert.deepEqual(pages.find(p => p.name === 'r12 = 1').query, { macro1: '1' });
  assert.equal(pages.find(p => p.name.startsWith('r13')), undefined);
  assert.deepEqual(cells.map(c => c.label), ["r13 = 0: no way to set it here (range 14, past the host's 12)", "r13 = 1: no way to set it here (range 14, past the host's 12)"]);
  // a CONTROLS the host refuses (beat not first) is no CONTROLS: the host ignores ?map, so the macros it is
  assert.deepEqual(rangesOf({ CONTROLS: [ranges[0]], MACROS }).map(x => x.how), ['beatGain', 'macro']);
});

// the tool against a stub Chrome that never answers: it writes its pid and arguments, then waits forever
function stubChrome() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'strip-test-')), bin = path.join(dir, 'chrome'), out = path.join(dir, 'stub.json');
  fs.writeFileSync(bin, `#!${process.execPath}\nrequire('fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify({ pid: process.pid, argv: process.argv.slice(2) }));\nsetInterval(() => {}, 1000);\n`);
  fs.chmodSync(bin, 0o755);
  return { dir, bin, out };
}
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function gone(pid) { for (let i = 0; i < 50 && alive(pid); i++) await sleep(100); return !alive(pid); }
// a time limit on every child (#707): a run of the suite once hung 1 h 48 min on this tool, past node:test's timeout
const LIMIT = 30000, FILE = 'scene-strip.test.mjs';
const runTool = (bin, ...a) => spawnLimited(FILE, process.execPath, [path.join(ROOT, 'tools/scene-strip.mjs'), '42-cake-three', '--chrome', bin, ...a], { stdio: ['ignore', 'pipe', 'pipe'] }, LIMIT);
const exitOf = kid => kid.exited;
const profileOf = stub => stub.argv.find(a => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);

test('clean-up: a Chrome that never starts is killed and its profile removed when the tool gives up', { timeout: 40000 }, async () => {
  const s = stubChrome();
  try {
    const kid = runTool(s.bin);
    let err = ''; kid.stderr.on('data', d => { err += d; });
    const { code } = await exitOf(kid);
    assert.equal(code, 1);
    assert.match(err, /scene-strip: Chrome did not start/);
    const stub = JSON.parse(fs.readFileSync(s.out, 'utf8'));
    assert.ok(stub.argv.includes('--mute-audio') && stub.argv.includes('--headless=new'), 'headless and muted');
    assert.ok(await gone(stub.pid), 'the stub Chrome is gone');
    assert.ok(!fs.existsSync(profileOf(stub)), 'its temp profile is gone');
  } finally { fs.rmSync(s.dir, { recursive: true, force: true }); }
});

test('clean-up: SIGTERM and SIGINT to the tool kill its Chrome and remove the profile', { timeout: 40000 }, async () => {
  for (const sig of ['SIGTERM', 'SIGINT']) {
    const s = stubChrome();
    try {
      const kid = runTool(s.bin);
      for (let i = 0; i < 100 && !fs.existsSync(s.out); i++) await sleep(50);
      await sleep(100);
      const stub = JSON.parse(fs.readFileSync(s.out, 'utf8'));
      assert.ok(alive(stub.pid));
      kid.kill(sig);
      const { code } = await exitOf(kid);
      assert.equal(code, 130, sig);
      assert.ok(await gone(stub.pid), `${sig}: the stub Chrome is gone`);
      assert.ok(!fs.existsSync(profileOf(stub)), `${sig}: its temp profile is gone`);
    } finally { fs.rmSync(s.dir, { recursive: true, force: true }); }
  }
});

test('bad arguments exit 2 before any Chrome starts', { timeout: 40000 }, async () => {
  const s = stubChrome();
  try {
    for (const a of [['16-hodge-kaleidoscope', '--port', '8790'], ['99-no-such-scene'], []]) {
      const kid = spawnLimited(FILE, process.execPath, [path.join(ROOT, 'tools/scene-strip.mjs'), ...a, '--chrome', s.bin], { stdio: 'ignore' }, LIMIT);
      assert.equal((await exitOf(kid)).code, 2, a.join(' '));
    }
    assert.ok(!fs.existsSync(s.out), 'no Chrome was started');
  } finally { fs.rmSync(s.dir, { recursive: true, force: true }); }
});
