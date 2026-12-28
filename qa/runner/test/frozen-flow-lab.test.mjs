// Flow Lab on the scene host (docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, stage 5): scene.html?s=13-flow-lab, call for
// call against the old page. 13-flow-lab.html was deleted when Flow Lab moved onto the host; its record is
// fixtures/frozen/flow-lab.json, made from the page at the commit it names (stage 1 of the split) and held by this
// test, against the page itself, through stages 2 to 4 unedited. Per case, the hosted scene must give:
//   - from frame 2 on (flow-lab-proof-lib.mjs FROM_FRAME; the scene host brief's ruling for a port whose page set up in
//     another order), every frame's GL calls with their arguments the same as the page's record, hash for hash, and
//     the same number of calls from there;
//   - the same parts as the page's record: __qa.strouhal at frame 600, divergenceRMS() and dyeMass() with the GL calls
//     they make, and who called Math.random. Not the sorted __qa keys: the host adds rows and the scene adds
//     __qa.flow (PAGE_ONLY_PARTS; the pull request lists them);
//   - and all of its own run (frames 0 and 1 too, its __qa keys) the same as fixtures/frozen/flow-lab-host.json, the
//     hosted scene's own record, made when the comparison above first passed, so a later change to the host's set-up
//     is caught as the December records catch it.
// The cases: every recipe, the morph ink -> vortex, the three show-set entries with their queries from set.json, and
// the old entry's address (?preset= and the knobs, the old page's options: the host's map of old options), which must
// equal the "entry Flow Lab ink" case.
//
// The run is the old net's, with scene.html in place of the page: its scripts in their order in one vm context that is
// the page's window (the stepped time first: flow-lab-proof-lib.mjs STEPPER; then scene.html's inline script,
// panic.js, clock.js, audio-in.js; then its module script, which boots the host), against stand-ins: a recording
// WebGL2 (every call with its arguments), window, document, a 960x540 canvas. The module script runs as a data: module
// whose ./ imports are made absolute, and the host imports the scene through an importer that gives each run its own
// copy of 13-flow-lab.mjs (?host-N; frozen-lib.mjs takes the suffix out). Then DOMContentLoaded (panic.js's ?capture=1
// start: Play is pressed once, on the first step) and 600 frames at 1000/60 ms on the metronome at 120 BPM, seed 7.
// The show-set entries on the shared clock from a stand-in conductor and the line input from a stand-in BlackHole.
//
// Math.random: the scene draws its hits' numbers from the recipe's seed (13-flow-lab-set.mjs rngAt); 🎲 alone uses
// Math.random, a trigger no case presses. clock.js fills its click's noise buffer with Math.random once, when Play
// starts the metronome (heard, never drawn). The test logs every call with its caller, asserts that this is the only
// caller, and records the list; the values it hands out are a fixed sequence so a call can never make a run differ.
//
// Regenerate the hosted scene's own record (a decision that the host's or the scene's GL changed on purpose; the
// page's record is never regenerated: the page is gone):
//   FROZEN_RECORD=flow-lab-host node --test qa/runner/test/frozen-flow-lab.test.mjs
// FROZEN_DUMP=<dir> writes each case's frames as JSON lines (frozen-lib.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import v8 from 'node:v8';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { frozen, hash } from './frozen-lib.mjs';
import { PAGE, SCENE, FRAMES, MORPH_AT, CASES, ENTRIES, FROM_FRAME } from './flow-lab-proof-lib.mjs';
import { runPage, splitModuleScript, SCHEDULES } from './flow-lab-run-lib.mjs';   // the run itself (moved there for tools/flow-lab-steps.mjs)
import * as SET from '../../../experiments/13-flow-lab-set.mjs';   // simRate, for the hitch tests

const require = createRequire(import.meta.url);
const EXP = new URL('../../../experiments/', import.meta.url);
const read = f => fs.readFileSync(new URL(f, EXP), 'utf8');
const F = frozen('flow-lab-host');
// the old page's record: read here, compared from FROM_FRAME, never written
const PAGE_REC = JSON.parse(fs.readFileSync(new URL('fixtures/frozen/flow-lab.json', import.meta.url), 'utf8'));
const PAGE_ONLY_PARTS = ['qaKeys'];
const NODE_RANDOM = Math.random;

// the module-script reader: each import statement on its own (a bare one before a named one, one over several lines)
test('Flow Lab on the host (node): a module script\'s imports are read one statement at a time', () => {
  const { imports, body } = splitModuleScript([
    '',
    "import './13-flow-lab-a.mjs';",
    "import { x } from './13-flow-lab-b.mjs';",
    '// a comment',
    'import {',
    '  y,',
    '  z as w,',
    "} from \"./13-flow-lab-c.mjs\";",
    "import * as SET from './13-flow-lab-set.mjs';",
    'window.FlowLabSet = SET;',
  ].join('\n'));
  assert.deepEqual(imports.map(i => i.spec), ['./13-flow-lab-a.mjs', './13-flow-lab-b.mjs', './13-flow-lab-c.mjs', './13-flow-lab-set.mjs']);
  assert.deepEqual(imports.map(i => i.text.split('\n').length), [1, 1, 4, 1]);
  assert.equal(body.trim(), 'window.FlowLabSet = SET;');
});

// ---------------------------------------------------------------- the cases
const SetLib = require('../../../experiments/set.js');
const SETJSON = JSON.parse(read('set.json'));
const entryQuery = name => {
  const e = SETJSON.scenes.find(s => s.name === name);
  assert.ok(e, `set.json has "${name}"`);
  assert.equal(e.page, PAGE, `"${name}" opens ${PAGE}`);
  const url = SetLib.buildUrl(SETJSON, e);
  return url.slice(url.indexOf('?'));
};
// the old entry, as set.json had it before the port (an old set file, an old copy of set.json): set.js opens the page
// that moved as the hosted scene with its query as it is (SetLib.MOVED), and the scene reads ?preset= as the recipe
// (13-flow-lab.mjs OLD_OPTIONS) and the knobs as the page did
const OLD_ENTRY = { name: 'Flow Lab ink', page: '13-flow-lab.html', query: { preset: 'ink', curlKnob: '2', fadeKnob: '3', windKnob: '4' } };
const oldQuery = (() => {
  const url = SetLib.buildUrl(SETJSON, OLD_ENTRY);
  assert.ok(url.startsWith(`${PAGE}?`), `the old line opens ${PAGE}: ${url}`);
  return url.slice(url.indexOf('?'));
})();
const ALL = [...CASES, ...ENTRIES.map(name => ({ name: `entry ${name}`, query: entryQuery(name), shared: true })),
  { name: 'old entry Flow Lab ink', query: oldQuery, shared: true, same: 'entry Flow Lab ink' }];
const CLOCK_NOISE = /^Object\.start \(clock\.js:\d+\)$/;   // the metronome's start(): its noise buffer
const seen = {}, runs = {};

// the hosted run against the old page's record of the same case: every frame from FROM_FRAME, the calls from there, the
// parts but PAGE_ONLY_PARTS. Returns the first frame of the run that differs (for the red-check), or -1
function againstPage(name, frames, parts) {
  const w = PAGE_REC.cases[name];
  assert.ok(w, `the old page's record has the case "${name}"`);
  assert.equal(frames.length, w.frames.length, `"${name}": as many frames as the page's record`);
  const got = frames.map(hash);
  for (let i = FROM_FRAME; i < got.length; i++) if (got[i] !== w.frames[i]) return i;
  for (const k of Object.keys(w.parts)) if (!PAGE_ONLY_PARTS.includes(k)) assert.equal(hash(parts[k]), w.parts[k], `"${name}": ${k} differs from the old page's record`);
  return -1;
}
const framesSame = {};
// The cases on vortex's sim clock (BPM/120/fNat, not 1): since the hitch's fix (#523, the user's ruling of 23 Dec) their
// steps are sized to the frame, 0.83 x dtSim at 120 BPM where the old page took whole ones, so they left the old page's
// record. They are held to the hosted scene's own record alone, and must differ from the page's (the red-check that the
// fix reached them). The morph to vortex blends vortex's forces in from the morph's start (MORPH_AT), its wake lock
// with them: since vortex's lock went from 0.15 to 0.6 (the user, 24 Dec, #578) the morph leaves the page's record
// there, where with the old lock it drew the page's frames until it landed (MORPH_AT + 4 bars of 120 frames).
const LEFT_PAGE = { 'vortex': FROM_FRAME, 'entry Flow Lab vortex': FROM_FRAME, 'morph ink->vortex': MORPH_AT };
const leftPage = {};

for (const c of ALL) {
  test(`Flow Lab on the host (node): ${c.name}, ${c.query}, ${FRAMES} frames, ${c.name in LEFT_PAGE ? `its own record; off the old page's from frame ${LEFT_PAGE[c.name]} (#523)` : `call for call against the old page from frame ${FROM_FRAME}`}`, async () => {
    const r = await runPage(c.query, c);
    assert.deepEqual(r.errors, [], 'no errors in __qa.errors');
    assert.deepEqual(r.consoleErrors, [], 'nothing on console.error');
    // Math.random outside a button: only clock.js's noise buffer, when Play starts the metronome (see the header)
    assert.equal(r.randoms.length, 1, `Math.random's callers: ${JSON.stringify(r.randoms)}`);
    assert.match(r.randoms[0], CLOCK_NOISE, 'Math.random called from ' + r.randoms[0]);
    assert.ok(r.frames.slice(1).every(f => f.some(x => x[0] === 'drawArrays')), 'every frame drew');
    assert.equal(r.frames.length, FRAMES + 1);
    if (c.morph) { assert.equal(r.qa.preset, 'vortex', 'the morph arrived'); assert.equal(r.qa.morphing, null); }
    else assert.equal(r.qa.preset, /(?:recipe|preset)=(\w+)/.exec(c.query)[1], 'the recipe');
    if (c.shared) {
      assert.equal(r.metronome.source, 'shared', 'the shared clock'); assert.equal(r.metronome.sharedState.state, 'locked', 'locked to the conductor');
      assert.equal(r.qa.audioIn.source, 'line', 'the line input'); assert.equal(r.qa.audioIn.device.label, 'BlackHole 2ch', '?in=BlackHole picked');
    }
    const name = c.same || c.name, at = againstPage(name, r.frames, r.parts);
    if (c.name in LEFT_PAGE) {
      assert.ok(at >= LEFT_PAGE[c.name], `"${c.name}": differs from the old page's record from frame ${LEFT_PAGE[c.name]} on, not before (frame ${at})`);
      leftPage[c.name] = at;
    } else {
      assert.equal(at, -1, `"${c.name}": frame ${at} differs from the old page's record of "${name}" (from frame ${FROM_FRAME}, recorded at ${PAGE_REC.recordedAt.slice(0, 7)})`);
      const from = f => f.slice(FROM_FRAME).reduce((n, x) => n + x.length, 0);
      framesSame[c.name] = { calls: from(r.frames), frames: r.frames.length - FROM_FRAME, early: [0, 1].map(i => hash(r.frames[i]) === PAGE_REC.cases[name].frames[i]) };
    }
    seen[c.name] = { calls: r.frames.reduce((n, f) => n + f.length, 0), randoms: r.randoms };
    runs[c.name] = { frames: r.frames.map(hash), parts: Object.fromEntries(Object.entries(r.parts).map(([k, v]) => [k, hash(v)])) };
    F.check(c.name, r.frames, r.parts);
  });
}

// stage 6 (the controls): every range at exactly its middle is today's look, not only untouched. Each show-set entry
// with all nine of its ranges set to 0.5 (?qaControls, QA's stand-in held values) draws its untouched run, call for call
// from frame 0, and the old page's record from frame 2. The red-check: one range 1e-6 off its middle does not.
const MIDDLE = ['energy', 'fade', 'curl', 'wind', 'size', 'colour', 'thick', 'exposure', 'speed'];
const qaControls = (v, over = {}) => `&qaControls=${MIDDLE.map(n => `${n}:${over[n] ?? v}`).join(',')}`;
for (const name of ENTRIES) {
  test(`Flow Lab on the host (node): entry ${name} with every range at its middle (0.5) is the entry untouched`, { skip: F.recording && 'recording' }, async () => {
    const c = ALL.find(x => x.name === `entry ${name}`), r = await runPage(c.query + qaControls(0.5), c);
    assert.deepEqual(Object.values(r.qa.flow.values), MIDDLE.map(() => 0.5), 'every range held at 0.5');
    const want = runs[c.name];
    assert.ok(want, `"${c.name}" ran first`);
    const got = r.frames.map(hash), at = got.findIndex((h, i) => h !== want.frames[i]);
    assert.equal(at, -1, `"${name}" at the middle: frame ${at} differs from the entry untouched`);
    for (const k of Object.keys(want.parts)) assert.equal(hash(r.parts[k]), want.parts[k], `"${name}" at the middle: ${k}`);
    if (!(c.name in LEFT_PAGE)) assert.equal(againstPage(c.name, r.frames, r.parts), -1, 'and the old page\'s record from frame 2');
  });
}
test('Flow Lab on the host (node): a range 1e-6 off its middle is not today\'s look (red-check)', { skip: F.recording && 'recording' }, async () => {
  const c = ALL.find(x => x.name === 'entry Flow Lab ink');
  const r = await runPage(c.query + qaControls(0.5, { fade: 0.5 + 1e-6 }), c);
  assert.match(F.mismatch(c.name, r.frames, r.parts), /differs/, 'fade at 0.5 + 1e-6');
});

// the net can fail: one GL call changed (one uniform's value in one frame) does not match the record
test('Flow Lab on the host (node): a changed call fails (red-check)', { skip: F.recording && 'recording' }, async () => {
  const c = CASES.find(x => x.name === 'ink'), r = await runPage(c.query, c);
  const f = r.frames[300], i = f.findIndex(x => x[0] === 'uniform1f');
  f[i] = [...f[i].slice(0, -1), f[i][f[i].length - 1] + 1e-3];
  assert.match(F.mismatch('ink', r.frames, r.parts), /frame 300 differs/);
  assert.equal(againstPage('ink', r.frames, r.parts), 300, "and the old page's record says frame 300");
});

// the net can fail: a module of the page that calls Math.random at its top level (node's realm, not the vm's) is caught
test('Flow Lab on the host (node): a stray Math.random in a module is caught (red-check)', { skip: F.recording && 'recording' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-lab-random-')), file = path.join(dir, 'stray-random.mjs');
  try {
    fs.writeFileSync(file, 'export const r = Math.random();\n');
    const c = CASES.find(x => x.name === 'curl'), r = await runPage(c.query, { ...c, extraModule: pathToFileURL(file).href });
    assert.ok(r.randoms.some(at => /stray-random\.mjs:1$/.test(at)), `the stray call is logged: ${JSON.stringify(r.randoms)}`);
    assert.notEqual(r.randoms.length, 1, 'so the case\'s own check (one caller, clock.js\'s noise) fails');
    assert.equal(Math.random, NODE_RANDOM, 'node\'s Math.random is put back after the run');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// #661: a finished run's GL record is the caller's alone. The file failed once on the box under load, at file level
// (SIGABRT: node's 4 GB heap) because every run's ~1M recorded calls stayed reachable after it; with ~20 runs in the
// file that came near the limit. A run's frames must be collectable once the caller lets them go
test('Flow Lab on the host (node): a finished run\'s frames are let go (#661, the heap)', async () => {
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc');
  const c = CASES.find(x => x.name === 'ink');
  let r = await runPage(c.query, { ...c, frames: 30 });
  assert.equal(r.frames.length, 31, 'the run ran');
  const held = new WeakRef(r.frames);
  r = null;
  for (let i = 0; i < 3 && held.deref(); i++) { await new Promise(res => setImmediate(res)); gc(); }
  // a boolean, never the frames: an AssertionError holding the live record (as actual) would keep it, and printing it
  // takes long enough for the run to be killed with the message lost (review 1 of #680)
  assert.equal(held.deref() === undefined, true, 'the run\'s frames are still reachable after the run: the recorder holds them');
});

// ---------------------------------------------------------------- the hitch (#523)
// The sim must move forward by each frame's time x its clock's rate, on every frame, at every tempo. Before the fix
// (#523, the stage 5 line of docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md) it took whole steps of dtSim on a clock at
// rate BPM/120 (vortex: / fNat), so at 60 Hz a frame froze (0 steps) or jumped (2) 60 x |rate - round(rate)| times a
// second: vortex 10 a second at 120 BPM, ink 2 at 124, every frame at 174. The cases: the vortex (Strouhal) clock and
// a plain one, the tempos of an evening at 60 Hz; uneven frames (a wobble and a missed vsync); speed at its top, where
// no step may pass 2 x dtSim (13-flow-lab-set.mjs STEPS.MAX_H) and the frame takes two.
const HITCH = { BPMS: [100, 120, 124, 128, 140, 174], FRAMES: 150, WARM: 30, TOL: 1e-9 };
const clockRate = fl => SET.simRate(fl.settings.bpm, fl.settings.fNat, fl.st.C.kU, fl.st.cur.forces.some(f => f.U === 'strouhal'));
async function hitchRows(recipe, bpm, { sched = null, frameMs: given = null, extra = '' } = {}) {
  const rows = [], ms = sched ? SCHEDULES[sched]() : given, times = [];
  const frameMs = ms && (i => (times[i] ??= ms(i)));   // a schedule is a sequence: one time per frame, read twice
  let last = null;
  await runPage(`?s=${SCENE}&capture=1&seed=7&recipe=${recipe}&bpm=${bpm}${extra}`, { frames: HITCH.FRAMES, frameMs,
    trace: (qa, i) => {
      const T = qa.flow.settings, st = qa.flow.st, dt = Math.min(1 / 30, Math.max(1 / 240, (frameMs ? frameMs(i) : 1000 / 60) / 1000));
      if (last !== null && i > HITCH.WARM) rows.push({ i, steps: qa.stepsLast, advance: qa.simTime - last.sim, want: dt * clockRate(qa.flow) * st.C.P, dtSim: T.dtSim, P: st.C.P,
        carry: st.simAcc || 0, carryBefore: last.carry, dropped: (qa.droppedSimTime || 0) - last.dropped });
      last = { sim: qa.simTime, dropped: qa.droppedSimTime || 0, carry: qa.flow.st.simAcc || 0 };
    } });
  assert.ok(rows.length > 100, `${recipe} ${bpm}: the frames ran`);
  return rows;
}
const off = r => Math.abs(r.advance / r.want - 1);
function assertSmooth(rows, what, steps) {
  const bad = rows.filter(r => off(r) > HITCH.TOL);
  assert.equal(bad.length, 0, `${what}: ${bad.length} of ${rows.length} frames move the sim by other than their time x the rate (first: frame ${bad[0] && bad[0].i}, ${bad[0] && bad[0].steps} steps, ${bad[0] && (bad[0].advance / bad[0].want).toFixed(3)} x)`);
  if (steps) assert.deepEqual([...new Set(rows.map(r => r.steps))], [steps], `${what}: ${steps} step(s) every frame`);
}
for (const recipe of ['vortex', 'ink']) {
  test(`Flow Lab on the host (node): the hitch, ${recipe} at ${HITCH.BPMS.join(', ')} BPM, 60 Hz: one step every frame, each frame moves the sim by its time x the rate`, async () => {
    for (const bpm of HITCH.BPMS) assertSmooth(await hitchRows(recipe, bpm), `${recipe} ${bpm} BPM`, 1);
  });
}
test('Flow Lab on the host (node): the hitch, uneven frames (a wobble of +-2 ms, a missed vsync every 47 frames), kh at 128 BPM', async () => {
  const ms = i => (i % 47 === 0 ? 2000 / 60 : 1000 / 60 + 2 * Math.sin(i * 2.4));
  assertSmooth(await hitchRows('kh', 128, { frameMs: ms }), 'kh 128 BPM, uneven');
});
test('Flow Lab on the host (node): the hitch, speed at its top at 140 BPM: two steps a frame, none past 2 x dtSim', async () => {
  const rows = await hitchRows('ink', 140, { extra: '&qaControls=speed:1' });
  assert.ok(rows.every(r => r.P === 2), 'speed at its top: P = 2');
  assertSmooth(rows, 'ink 140 BPM, speed 1', 2);
  for (const r of rows) assert.ok(r.advance / r.steps <= 2 * r.dtSim * (1 + HITCH.TOL), `frame ${r.i}: a step of ${(r.advance / r.steps / r.dtSim).toFixed(3)} x dtSim`);
});

// a frame at 60 Hz that owes under half a step still takes one (review of #578, MF1): vortex's clock at wind 1 (kU √2)
// runs at 0.49 at 100 BPM, and at 0.41 at 60 BPM untouched; 30 BPM is the clock's lowest tempo
test('Flow Lab on the host (node): the hitch, vortex at low rates (wind 1 at 60-100 BPM; untouched at 30-72 BPM), 60 Hz: one step every frame', async () => {
  for (const bpm of [60, 72, 80, 100]) assertSmooth(await hitchRows('vortex', bpm, { extra: '&qaControls=wind:1' }), `vortex wind 1 ${bpm} BPM`, 1);
  for (const bpm of [30, 60, 72]) assertSmooth(await hitchRows('vortex', bpm), `vortex ${bpm} BPM`, 1);
});
// speed at its top on real frame times (review of #578, MF3): Chrome's rAF intervals are 16.6-16.8 ms, and a frame a
// hair over 1000/60 owes a hair over the largest step (2 x dtSim with P). It takes one step of the largest and carries
// the excess (STEPS.SLACK), so no frame doubles the GPU's work for it; no time is dropped, the carry stays small
for (const sched of ['wobble', 'replay']) {
  test(`Flow Lab on the host (node): the hitch, speed at its top at 120 BPM on Chrome's frame times (${sched}): one step every frame, nothing lost`, async () => {
    for (const recipe of ['ink', 'kh']) {
      const rows = await hitchRows(recipe, 120, { sched, extra: '&qaControls=speed:1' }), what = `${recipe} 120 BPM speed 1 ${sched}`;
      assert.ok(rows.every(r => r.P === 2), `${what}: P = 2`);
      assert.deepEqual([...new Set(rows.map(r => r.steps))], [1], `${what}: one step every frame (${rows.filter(r => r.steps === 2).length} frames took 2)`);
      assert.equal(rows.reduce((n, r) => n + r.dropped, 0), 0, `${what}: nothing dropped`);
      const carry = Math.max(...rows.map(r => r.carry / r.dtSim));
      assert.ok(carry < 0.05, `${what}: the carry stays under 0.05 x dtSim (${carry.toFixed(4)})`);
      for (const r of rows) assert.ok(r.advance / r.steps <= 2 * r.dtSim * (1 + HITCH.TOL), `${what}, frame ${r.i}: a step of ${(r.advance / r.steps / r.dtSim).toFixed(4)} x dtSim`);
      // what was owed is stepped or still carried: over the run, the advance + the last carry = the owed time
      const owed = rows.reduce((n, r) => n + r.want, 0) + rows[0].carryBefore * rows[0].P, got = rows.reduce((n, r) => n + r.advance, 0) + rows.at(-1).carry * rows[0].P;
      assert.ok(Math.abs(got / owed - 1) < 1e-9, `${what}: ${got} sim-s stepped and carried of ${owed} owed`);
    }
  });
}

test('Flow Lab on the host (node): the records', () => {
  F.finish(`experiments/${PAGE}?s=${SCENE} in node against a recording stand-in WebGL2 (frozen-flow-lab.test.mjs): every recipe, a morph, the three show-set entries and the old entry's address, ${FRAMES} frames each`);
  const all = Object.values(framesSame);
  console.log(`# against the old page's record (${PAGE_REC.recordedAt.slice(0, 7)}): ${all.length} cases, frames ${FROM_FRAME}-${FRAMES} identical, ${all.reduce((n, x) => n + x.calls, 0)} GL calls; frames 0 / 1 identical too: ${JSON.stringify(Object.fromEntries(Object.entries(framesSame).map(([k, v]) => [k, v.early])))}`);
  console.log(`# left the old page's record (the hitch, #523), first frame that differs: ${JSON.stringify(leftPage)}`);
  console.log(`# Math.random callers: ${JSON.stringify([...new Set(Object.values(seen).flatMap(s => s.randoms))])}`);
});
