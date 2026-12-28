// 47 · the Blender-made tiger, stage 3 (#609, the brief's section 2, "The tiger's movement"): what node can check of
// the file's movement. tools/blender/47-tiger/paws.mjs reads tiger.glb's own skeleton and animations (no three.js),
// plays the walks as the scene will (the stride's phase from 47's gaitStep at 60 Hz, the clip's time from the phase,
// the body carried on by the ground the gait covers) and writes paws.json; the file itself lives on the side branch.
// Here:
//   - every stance in paws.json is where 47's maths puts it (gaitStep, pawOf, the run's go), at 90, 120 and 174 bpm,
//     for walk and prowl, walk_flat, and a stop and a start with walk and walk_flat mixed by go at the same phase
//   - a paw on the ground moves less than the tolerance (under a pixel at 960x540) and turns less than its own
//   - the actions are the brief's table: their lengths, walk and walk_flat moving the same bones (so go mixes the
//     whole body), look on the upper body only (no leg bone, no body bone), the face keys, the bones under budget
//   - when out/47-tiger/model/tiger.glb is here and is the file paws.json was made from, paws.mjs on it gives the very
//     same numbers
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAIT, LEGS, pawOf, gaitCreate, gaitStep } from '../../../experiments/47-tiger-leaves-math.mjs';
import { RUNS, FPS, TOL, PAW_LEN, goAt, runBeats, measure, readGlb, glbFaults } from '../../../tools/blender/47-tiger/paws.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const P = JSON.parse(fs.readFileSync(path.join(REPO, 'tools/blender/47-tiger/paws.json'), 'utf8'));
const GLB = path.join(REPO, 'out/47-tiger/model/tiger.glb');

// the stances 47's maths gives for a run: for each leg [first frame, last frame] of each time its paw is down
function stancesOf(run) {
  const g = gaitCreate(0), bps = run.bpm / 60, dt = 1 / FPS, beats = runBeats(run.go), out = {}, open = {};
  for (const L of LEGS) out[L.name] = [];
  for (let f = 0, beat = 0; beat <= beats + 1e-9; f++) {
    const go = goAt(run.go, beat);
    if (f > 0) { gaitStep(g, dt, bps, go); beat += dt * bps; }
    for (const L of LEGS) {
      const down = pawOf(g.ph + L.off).down;
      if (down && !open[L.name]) open[L.name] = [f, f];
      else if (down) open[L.name][1] = f;
      else if (open[L.name]) { out[L.name].push(open[L.name]); delete open[L.name]; }
    }
  }
  for (const [n, o] of Object.entries(open)) out[n].push(o);
  return out;
}

test('47 tiger stage 3: paws.json has the brief\'s runs: walk and prowl at 90, 120 and 174 bpm, walk_flat, a stop mixed by go', () => {
  assert.deepEqual(P.runs.map(r => [r.action, r.bpm, r.go]), RUNS.map(r => [r.action, r.bpm, r.go]));
  for (const bpm of [90, 120, 174]) for (const a of ['walk', 'prowl']) assert.ok(P.runs.some(r => r.action === a && r.bpm === bpm), `${a} at ${bpm}`);
  assert.equal(P.fps, 60);
  assert.deepEqual(P.tol, TOL);
  // the turn's tolerance is the slide's pixel at the toes: PAW_LEN x the turn under the slide's tolerance
  assert.ok(PAW_LEN * TOL.turn * Math.PI / 180 < TOL.slide, 'a turn within its tolerance moves the toes less than the slide\'s');
});

test('47 tiger stage 3: every stance is where 47\'s maths puts it (gaitStep, pawOf, go), in every run', () => {
  for (const r of P.runs) {
    const want = stancesOf(r);
    for (const L of LEGS) {
      assert.deepEqual(r.stances[L.name].map(s => [s[0], s[1]]), want[L.name], `${r.action} ${r.bpm} ${r.go} ${L.name}`);
      assert.ok(want[L.name].length >= 2, 'at least two stances a leg');
    }
  }
  // the stop holds every paw down while go is 0 (the walk_flat's paws are never lifted; the stride's phase stands still)
  const stop = P.runs.find(r => r.go === 'stop');
  assert.ok(Object.values(stop.stances).flat().some(s => s[1] - s[0] > 4 * FPS * 60 / 120), 'a stance lasts through the stop');
});

test('47 tiger stage 3: a paw on the ground does not slide or turn on the file\'s own skeleton, at 90, 120 and 174 bpm', () => {
  for (const r of P.runs) {
    for (const [leg, st] of Object.entries(r.stances)) for (const [f0, f1, slide, turn] of st) {
      assert.ok(slide <= TOL.slide, `${r.action} ${r.bpm} ${leg} frames ${f0}-${f1}: slid ${slide}`);
      assert.ok(turn <= TOL.turn, `${r.action} ${r.bpm} ${leg} frames ${f0}-${f1}: turned ${turn} degrees`);
    }
  }
  // and where the file's frames fall on the scene's (90 and 120 bpm), far less than a pixel
  for (const r of P.runs.filter(x => x.bpm <= 120 && x.go === 'walk')) {
    const worst = Math.max(...Object.values(r.stances).flat().map(s => s[2]));
    assert.ok(worst < 0.001, `${r.action} at ${r.bpm}: ${worst}`);
  }
});

test('47 tiger stage 3: the actions are the brief\'s table; walk and walk_flat move the same bones; look has no leg or body bone', () => {
  const A = P.animations;
  const table = { walk: 4, walk_flat: 4, prowl: 4, look: 4, breathe: 4, ear: 1, tail_flick: 1, growl: 2, shake_off: 2 };
  assert.deepEqual(Object.keys(A).sort(), Object.keys(table).sort());
  for (const [n, beats] of Object.entries(table)) {
    assert.equal(A[n].seconds, beats, `${n}: 1 s a beat`);
    assert.equal(A[n].samples, beats * 24 + 1, `${n}: 24 frames a beat`);
  }
  assert.deepEqual(A.walk.nodes, A.walk_flat.nodes, 'go mixes the whole body');
  assert.deepEqual(A.walk.nodes, A.prowl.nodes);
  assert.equal(A.walk.nodes.length, P.bones.length, 'the walks hold every bone');
  const legOrBody = /^(hind|fore)|^(hips|spine\d|chest|blade_)/;
  assert.deepEqual(A.look.nodes.filter(n => legOrBody.test(n)), [], 'look: no leg bone, no body bone');
  assert.ok(A.look.nodes.includes('head') && A.look.weights, 'look turns the head and blinks');
  for (const n of ['breathe', 'ear', 'tail_flick']) assert.deepEqual(A[n].nodes.filter(x => /^(hind|fore)/.test(x)), [], `${n}: no leg bone`);
  assert.ok(P.bones.length <= 48, `bones ${P.bones.length} (the budget: 48)`);
  for (const b of ['hips', 'spine1', 'spine2', 'spine3', 'chest', 'neck', 'head', 'jaw', 'ear_n', 'ear_f', 'blade_n', 'blade_f',
    ...[1, 2, 3, 4, 5, 6].map(i => `tail${i}`), ...LEGS.flatMap(L => ['upper', 'lower', 'paw'].map(p => `${L.name}_${p}`))])
    assert.ok(P.bones.includes(b), `the brief's skeleton: ${b}`);
  assert.deepEqual(P.shapeKeys, ['blink', 'squint', 'snarl', 'ears_back', 'sniff']);
  assert.equal(GAIT.BEATS_PER_STRIDE, 4, 'a stride is the clip\'s four beats');
});

test('47 tiger stage 3: paws.mjs on the file here gives paws.json (skipped when the file is not here or is another build)', (t) => {
  if (!fs.existsSync(GLB)) return t.skip('no out/47-tiger/model/tiger.glb here (it lives on the side branch)');
  const G = readGlb(GLB);
  if (G.sha256 !== P.file.sha256) return t.skip(`tiger.glb here is another build (${G.sha256.slice(0, 12)})`);
  assert.deepEqual(JSON.parse(JSON.stringify(measure(GLB))), P);
});

test('47 tiger stage 3: the file\'s accessors, sparse shape keys included, fit their views, as three\'s loader needs', () => {
  // a small file the shape of tiger.glb's: a dense accessor, a sparse one (a shape key), a buffer view each
  const ok = () => ({
    bufferViews: [{ byteOffset: 0, byteLength: 120 }, { byteOffset: 120, byteLength: 8 }, { byteOffset: 128, byteLength: 24 }],
    accessors: [{ bufferView: 0, componentType: 5126, type: 'VEC3', count: 10 },
      { componentType: 5126, type: 'VEC3', count: 10, sparse: { count: 2, indices: { bufferView: 1, componentType: 5125 }, values: { bufferView: 2 } } }],
  });
  assert.deepEqual(glbFaults(ok(), 152), []);
  // the repack's old fault: the sparse views dropped, the views renumbered under them (three: "Invalid typed array length")
  const dropped = ok(); dropped.bufferViews = [dropped.bufferViews[0], dropped.bufferViews[2]];
  assert.deepEqual(glbFaults(dropped, 152), ['accessor 1 sparse values: no bufferView 2']);
  const short = ok(); short.accessors[0].count = 11;
  assert.deepEqual(glbFaults(short, 152), ['accessor 0: 132 bytes in a view of 120']);
  assert.deepEqual(glbFaults(ok(), 140), ['bufferView 2 past the binary']);
  if (fs.existsSync(GLB)) assert.doesNotThrow(() => readGlb(GLB), 'the file here: readGlb runs glbFaults');
});
