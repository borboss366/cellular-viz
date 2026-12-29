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
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { GAIT, LEGS, pawOf, gaitCreate, gaitStep, SPRING, WIND, gustX, springCreate, springStep } from '../../../experiments/47-tiger-leaves-math.mjs';
import { sceneSize, ASSETS } from '../../../tools/blender/47-tiger/scene_size.mjs';
import { SIZE } from '../test-set.mjs';
import { RUNS, FPS, TOL, PAW_LEN, goAt, runBeats, measure, readGlb, glbFaults } from '../../../tools/blender/47-tiger/paws.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const P = JSON.parse(fs.readFileSync(path.join(REPO, 'tools/blender/47-tiger/paws.json'), 'utf8'));
const GLB = path.join(REPO, 'out/47-tiger/model/tiger.glb');

// the stances 47's maths gives for a run: for each leg [first frame, last frame] of each time its paw is down
function stancesOf(run) {
  const g = gaitCreate(0), bps = run.bpm / 60, dt = 1 / FPS, beats = runBeats(run.go), out = {}, open = {};
  for (const L of LEGS) out[L.name] = [];
  const stand = run.go === 'stand';   // standing (shake_off): every paw down throughout
  for (let f = 0, beat = 0; beat <= beats + 1e-9; f++) {
    const go = stand ? 0 : goAt(run.go, beat);
    if (f > 0) { if (!stand) gaitStep(g, dt, bps, go); beat += dt * bps; }
    for (const L of LEGS) {
      const down = stand || pawOf(g.ph + L.off).down;
      if (down && !open[L.name]) open[L.name] = [f, f];
      else if (down) open[L.name][1] = f;
      else if (open[L.name]) { out[L.name].push(open[L.name]); delete open[L.name]; }
    }
  }
  for (const [n, o] of Object.entries(open)) out[n].push(o);
  return out;
}

test('47 tiger stage 3: paws.json has the brief\'s runs: walk and prowl at 90, 120 and 174 bpm, walk_flat, a stop mixed by go, shake_off standing', () => {
  assert.ok(P.runs.some(r => r.action === 'shake_off' && r.go === 'stand'), 'shake_off with its paws pinned (review 1 of #683)');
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
      if (r.go === 'stand') assert.equal(want[L.name].length, 1, 'standing: one stance through the clip');
      else assert.ok(want[L.name].length >= 2, 'at least two stances a leg');
    }
  }
  // the stop holds every paw down while go is 0 (the walk_flat's paws are never lifted; the stride's phase stands still)
  const stop = P.runs.find(r => r.go === 'stop');
  assert.ok(Object.values(stop.stances).flat().some(s => s[1] - s[0] > 4 * FPS * 60 / 120), 'a stance lasts through the stop');
});

test('47 tiger stage 3: a paw on the ground does not slide or turn on the file\'s own skeleton, at 90, 120 and 174 bpm', () => {
  for (const r of P.runs) {
    for (const [leg, st] of Object.entries(r.stances)) for (const [f0, f1, slide, turn, y] of st) {
      assert.ok(slide <= TOL.slide, `${r.action} ${r.bpm} ${leg} frames ${f0}-${f1}: slid ${slide}`);
      assert.ok(turn <= TOL.turn, `${r.action} ${r.bpm} ${leg} frames ${f0}-${f1}: turned ${turn} degrees`);
      // on the ground (y 0), not hovering over it or sunk in it, within the slide's pixel (review 1 of #683)
      assert.ok(y <= TOL.slide, `${r.action} ${r.bpm} ${leg} frames ${f0}-${f1}: ${y} off the ground`);
    }
    // the stop: while go is 0, walk_flat lowers the lifted paw, so every paw is on the ground
    if (r.go === 'stop') assert.ok(r.stillY !== null && r.stillY <= TOL.slide, `at go 0 a paw ${r.stillY} off the ground`);
    else assert.equal(r.stillY, null);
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
  const legOrBody = /^(hind|fore)|^(hips|spine\d|chest|blade_|belly)/;
  assert.deepEqual(A.look.nodes.filter(n => legOrBody.test(n)), [], 'look: no leg bone, no body bone');
  assert.ok(A.look.nodes.includes('head') && A.look.weights, 'look turns the head and blinks');
  for (const n of ['breathe', 'ear', 'tail_flick']) assert.deepEqual(A[n].nodes.filter(x => /^(hind|fore)/.test(x)), [], `${n}: no leg bone`);
  assert.ok(P.bones.length <= 48, `bones ${P.bones.length} (the budget: 48)`);
  // the belly (#682): in every action that moves the body (the walks, breathe, shake_off), in no other
  for (const n of Object.keys(A)) assert.equal(A[n].nodes.includes('belly'), ['walk', 'walk_flat', 'prowl', 'breathe', 'shake_off'].includes(n), `${n} and the belly`);
  // its weights: on the coat under the flanks only (rig.belly_weights), a share of the spine's, never all of a vertex
  const BW = P.belly;
  assert.ok(BW.vertices > 1000, `the belly weighs on ${BW.vertices} vertices (the body's and the tufts riding it)`);
  assert.ok(BW.max > 0.1 && BW.max < 0.9, `the belly's largest weight ${BW.max}: a share`);
  assert.ok(BW.zMax < 0.82 + 1e-3, `no vertex above the flank line takes it (z ${BW.zMax})`);
  assert.ok(BW.xMin > -0.45 - 1e-3 && BW.xMax < 0.38 + 1e-3, `only between the legs (x ${BW.xMin} to ${BW.xMax})`);
  assert.deepEqual(BW.materials, ['tiger'], 'the coat only (not the mouth, nor the eyes)');
  // breathe swells it on its own axes (ahead, down, side: it hangs): sideways and down, never front to back (review 1
  // of #718: it had the spine's axes)
  const [ahead, down, side] = BW.breathe;
  assert.deepEqual(ahead, [1, 1], 'no stretch front to back'); assert.ok(down[1] > 1.015 && side[1] > 1.035 && down[0] === 1 && side[0] === 1, JSON.stringify(BW.breathe));
  // the whiskers (#682, GL lines): a node on the head's joint, not skinned, lines only
  assert.deepEqual(P.whiskers, { parent: 'head', skinned: false, modes: [1], segments: 40 });
  for (const b of ['hips', 'spine1', 'spine2', 'spine3', 'chest', 'neck', 'belly', 'head', 'jaw', 'ear_n', 'ear_f', 'blade_n', 'blade_f',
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

test('47 tiger stage 3: the mouth as the file holds it: the tongue below the lips on the jaw, a wide cavity, each canine on one bone (review 1 of #683)', () => {
  const M = P.mouth, ext = x => x[1] - x[0];
  assert.equal(M.tongue.length, 1);
  const [tg] = M.tongue;
  assert.ok(tg.u[1] < M.lips, `the tongue's top at u ${tg.u[1]}, the lips' plane at ${M.lips}`);
  assert.ok(ext(tg.u) < ext(tg.s) / 3, 'the tongue lies flat: thin up and down, wide across');
  assert.deepEqual(tg.bones, ['jaw']); assert.ok(tg.whole);
  assert.equal(M.cavity.length, 1);
  assert.ok(ext(M.cavity[0].s) > 2 * ext(M.cavity[0].u), 'the cavity wider than it is tall');
  assert.deepEqual(M.cavity[0].bones, ['head', 'jaw'], 'its roof the head\'s, its floor the jaw\'s');
  assert.equal(M.teeth.length, 4, 'four canines');
  const on = b => M.teeth.filter(t => t.whole && t.bones.length === 1 && t.bones[0] === b);
  assert.equal(on('head').length, 2, 'two upper canines wholly on the head'); assert.equal(on('jaw').length, 2, 'two lower wholly on the jaw');
  // a cone's mean is near its base: an upper canine's tip is below its base (tip down), a lower one's above
  for (const t of on('head')) assert.ok(t.uMean > (t.u[0] + t.u[1]) / 2, `upper canine tip down: ${JSON.stringify(t)}`);
  for (const t of on('jaw')) assert.ok(t.uMean < (t.u[0] + t.u[1]) / 2, `lower canine tip up: ${JSON.stringify(t)}`);
  assert.ok(M.coat.parts > 300); assert.equal(M.coat.rigid, M.coat.parts, 'every loose part of the coat (tufts, spots) moves whole');
  // the finish (#682): the gums, an upper arc wholly on the head over the upper canines' roots and a lower one wholly
  // on the jaw, both inside the mouth (ahead of the lips' start, within the cavity's width); the eyeballs on their own
  // material (the wet coat), each whole on one bone set
  assert.equal(M.gums.length, 2, 'two gums');
  const gu = M.gums.find(g => g.bones.length === 1 && g.bones[0] === 'head'), gl = M.gums.find(g => g.bones.length === 1 && g.bones[0] === 'jaw');
  assert.ok(gu && gu.whole && gl && gl.whole, 'the upper gum the head\'s, the lower the jaw\'s, each wholly');
  assert.ok(gu.u[0] > M.lips && gl.u[1] < M.lips, `the upper gum above the lips' plane (${gu.u}), the lower below (${gl.u})`);
  for (const t of on('head')) assert.ok(t.u[1] >= gu.u[0] && t.u[1] <= gu.u[1] + 0.01, `an upper canine's root in the upper gum (${t.u}, ${gu.u})`);
  for (const t of on('jaw')) assert.ok(t.u[0] <= gl.u[1] && t.u[0] >= gl.u[0] - 0.01, `a lower canine's root in the lower gum (${t.u}, ${gl.u})`);
  assert.equal(M.eye.length, 2, 'two eyeballs on tiger_eye'); assert.ok(M.eye.every(e => e.whole), 'each eye on one bone wholly');
  // no face key moves the mouth's parts (they move with the head and the jaw only); snarl and sniff leave the jaw's
  // side of the lips; each key still moves the coat (review 2 of #683)
  assert.deepEqual(Object.keys(M.keys).sort(), ['blink', 'ears_back', 'snarl', 'sniff', 'squint']);
  for (const [k, v] of Object.entries(M.keys)) {
    for (const part of ['cavity', 'tongue', 'teeth', 'gums']) assert.equal(v[part], 0, `${k} moves the ${part} by ${v[part]}`);
    // blink and squint move the eyeballs only, which have their own material since the finish (#682)
    const moved = ['blink', 'squint'].includes(k) ? v.eye : v.coat;
    assert.ok(moved > 0.005, `${k} moves the ${['blink', 'squint'].includes(k) ? 'eyes' : 'coat'} (${moved})`);
  }
  for (const k of ['snarl', 'sniff']) assert.equal(M.keys[k].jawSide, 0, `${k} moves the jaw's side by ${M.keys[k].jawSide}`);
});

test('47 tiger stage 3: common.py\'s copies of 47\'s spring and gust are 47\'s (review 1 of #683)', (t) => {
  const py = spawnSync('python3', ['--version']);
  if (py.status !== 0) return t.skip('no python3 here');
  // common.py needs Blender's modules only to load: stand-ins for them
  const code = `import sys, types, json
sys.modules['bpy'] = types.ModuleType('bpy'); mu = types.ModuleType('mathutils'); mu.Vector = lambda *a: a; sys.modules['mathutils'] = mu
sys.path.insert(0, ${JSON.stringify(path.join(REPO, 'tools/blender/47-tiger'))})
import common as c
print(json.dumps({'SPRING': c.SPRING, 'GUST': c.WIND_GUST, 'GAIT': c.GAIT, 'gx': [c.gust_x(b) for b in (0, 1.3, 3.99, 4, 9.5, -0.5)],
  'push': c.spring_push(96, 1 / 48, {0, 48})}))`;
  const got = JSON.parse(execFileSync('python3', ['-c', code], { encoding: 'utf8' }));
  for (const k of Object.keys(got.SPRING)) assert.equal(got.SPRING[k], SPRING[k], `SPRING.${k}`);
  assert.deepEqual(got.GUST, WIND.GUST);
  for (const k of Object.keys(got.GAIT)) assert.equal(got.GAIT[k], GAIT[k], `GAIT.${k}`);
  [0, 1.3, 3.99, 4, 9.5, -0.5].forEach((b, i) => assert.ok(Math.abs(got.gx[i] - gustX(b)) < 1e-12, `gustX(${b})`));
  const S = springCreate(), want = [];
  for (let f = 0; f < 96; f++) { if (f === 0 || f === 48) S.vx += SPRING.KICK_V; springStep(S, 1 / 48); want.push(S.dx); }
  got.push.forEach((x, i) => assert.ok(Math.abs(x - want[i]) < 1e-12, `the push at frame ${i}: ${x} against ${want[i]}`));
});

test('47 tiger stage 3: clips.sh takes only a whole number of beats, so a repeat stays on the click (review 1 of #683)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tiger47-clips-'));
  try {
    const frames = (name, n) => { const d = path.join(dir, name); fs.mkdirSync(d); for (let i = 0; i < n; i++) fs.writeFileSync(path.join(d, `${String(i).padStart(4, '0')}.png`), ''); return d; };
    const sh = d => spawnSync('sh', [path.join(REPO, 'tools/blender/47-tiger/clips.sh'), '--check', d], { encoding: 'utf8' });
    assert.equal(sh(frames('beat', 24)).status, 0, 'one beat');
    assert.equal(sh(frames('two-bars', 192)).status, 0, 'two bars');
    const off = sh(frames('one-more', 25));
    assert.notEqual(off.status, 0, 'a beat and a frame: refused'); assert.match(off.stderr, /25 frames, not a whole number of beats/);
    assert.notEqual(sh(frames('none', 0)).status, 0, 'no frames: refused');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// the scene's files, sheets included, within docs/BLENDER_FILES's 12 MB counted as the test set counts (review 2 of
// #683: MB as 10^6 bytes, the assets' .json and tools/blender/47-tiger/ in it), each in a type the stage serves (review 1:
// the sheets were left out of the sum, and were .png, a 404 on the stage); when the files are in this checkout
test('47 tiger stage 3: the scene\'s files with the sheets within the test set\'s 12 MB, each a type the stage serves (when the files are here)', (t) => {
  const size = sceneSize(REPO);
  if (!size) return t.skip('experiments/assets/47/ is not complete');
  const S = JSON.parse(fs.readFileSync(path.join(REPO, 'experiments/assets/47/sheets.json'), 'utf8'));
  const sheets = Object.values(S).filter(v => v && typeof v === 'object' && 'grid' in v);
  assert.equal(sheets.length, 4, 'the drop, the mist, the breath, the spray');
  for (const s of sheets) {
    assert.match(s.file, /\.webp$/, `${s.file}: the stage serves .glb, .json, .jpg, .webp`);
    assert.equal(size.assets[s.file], s.bytes, `${s.file}: its bytes as sheets.json says`);
  }
  for (const f of ASSETS) assert.match(f, /\.(glb|json|jpg|webp)$/, f);
  assert.equal(S.blender, '5.3.1'); assert.match(S.script['tools/blender/47-tiger/sheets.py'], /^[0-9a-f]{64}$/);
  assert.ok(size.tools > 0 && size.toolFiles > 20, 'tools/blender/47-tiger/ counted');
  assert.ok(size.largest.bytes <= SIZE.FILE, `${size.largest.file}: ${size.largest.bytes} bytes`);
  assert.ok(size.total <= SIZE.SCENE, `the scene's files: ${size.total} bytes of ${SIZE.SCENE}`);
});

// each file's json names the scripts that made it with their sha256: they must be today's scripts (review 3 of #683:
// sheets.json held an older sheets.py's hash, and the test read only its shape); when the files are in this checkout
test('47 tiger stage 3: the scripts\' hashes in tiger.json, leaves.json, jungle.json and sheets.json are today\'s scripts (when the files are here)', (t) => {
  // the shipped json (experiments/assets/47, stage 4; review 1 of #691: out/ is never on the box, so this always skipped there)
  const made = [['tiger.json', 'scripts'], ['leaves.json', 'scripts'], ['jungle.json', 'scripts'], ['sheets.json', 'script']].map(([f, k]) => [path.join(REPO, 'experiments/assets/47', f), k]);
  if (!made.every(([f]) => fs.existsSync(f))) return t.skip('experiments/assets/47/ is not here');
  for (const [f, k] of made) {
    const scripts = JSON.parse(fs.readFileSync(f, 'utf8'))[k];
    assert.ok(scripts && Object.keys(scripts).length > 0, `${path.basename(f)} names its scripts`);
    for (const [script, sha] of Object.entries(scripts)) {
      const real = crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, script))).digest('hex');
      assert.equal(sha, real, `${path.basename(f)}: ${script} has changed since the file was made`);
    }
  }
});
