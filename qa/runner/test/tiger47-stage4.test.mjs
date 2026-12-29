// 47 tiger, stage 4 (#609): the Blender jungle in the scene (?jungle=glb). The files' quantizing (quantize.mjs), the
// assets as the scene reads them (assets.mjs), and the jungle's own maths (47-tiger-leaves-glb.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { quantize, readGlb, writeGlb, accessorValues } from '../../../tools/blender/47-tiger/quantize.mjs';
import { MODELS } from '../../../tools/blender/47-tiger/assets.mjs';
import { makeJungle, leafNode, translucentLights, lidWeights, vineWeights, shareWeight, overlayShare, headIn, TIGER, KIND_NAMES, RUSSET_TINT, russetRef, leafGain } from '../../../experiments/47-tiger-leaves-glb.mjs';
import { ShaderChunk, Scene, WebGLRenderer, PerspectiveCamera, DataTexture, SRGBColorSpace, Texture, MeshDepthMaterial, ShaderLib } from '../../../experiments/vendor/three.module.js';
import { trackGL, compileGuard } from '../../../experiments/host/three-kit.js';
import { measure } from '../../../tools/blender/47-tiger/paws.mjs';
import { validate } from '../experiment.mjs';
import * as TM from '../../../experiments/47-tiger-leaves-math.mjs';
import * as S47 from '../../../experiments/47-tiger-leaves.mjs';
import { fakeGL, quiet } from './tiger47-gl.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ASSETS = path.join(REPO, 'experiments/assets/47');

// a small file: one triangle with normals, UVs, four weights, one morph target whose normal offsets reach 1.6, and an
// animation with a moving rotation and a constant translation
function tinyGlb() {
  const f = a => Buffer.from(new Float32Array(a).buffer);
  const parts = [
    f([0, 0, 0, 1, 0, 0, 0, 1, 0]),                                  // 0 POSITION
    f([0, 0, 1, 0.6, 0, 0.8, 0, 0.6, 0.8]),                          // 1 NORMAL
    f([0, 0, 1, 0.25, 0.5, 1]),                                      // 2 TEXCOORD_0
    f([0.7, 0.2, 0.1, 0, 1, 0, 0, 0, 0.333, 0.333, 0.334, 0]),       // 3 WEIGHTS_0
    f([0, 0.1, 0, 0, 0, 0, 0.2, 0, 0]),                              // 4 morph POSITION
    f([0, 0, -1.6, 0.3, 0, -0.5, 0, 0, 0]),                          // 5 morph NORMAL
    f([0, 1, 2]),                                                    // 6 times
    f([0, 0, 0, 1, 0, 0.7071068, 0, 0.7071068, 0, 1, 0, 0]),         // 7 rotation
    f([1, 2, 3, 1, 2, 3, 1, 2, 3]),                                  // 8 translation (constant)
  ];
  let off = 0; const views = parts.map(p => { const v = { buffer: 0, byteOffset: off, byteLength: p.length }; off += p.length; return v; });
  const acc = (bv, count, type) => ({ bufferView: bv, componentType: 5126, count, type });
  const G = {
    asset: { version: '2.0' }, buffers: [{ byteLength: off }], bufferViews: views,
    accessors: [acc(0, 3, 'VEC3'), acc(1, 3, 'VEC3'), acc(2, 3, 'VEC2'), acc(3, 3, 'VEC4'), acc(4, 3, 'VEC3'), acc(5, 3, 'VEC3'),
      { ...acc(6, 3, 'SCALAR'), min: [0], max: [2] }, acc(7, 3, 'VEC4'), acc(8, 3, 'VEC3')],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, WEIGHTS_0: 3 }, targets: [{ POSITION: 4, NORMAL: 5 }] }] }],
    nodes: [{ mesh: 0 }, { name: 'bone' }], scenes: [{ nodes: [0, 1] }],
    animations: [{ name: 'a', samplers: [{ input: 6, output: 7 }, { input: 6, output: 8 }], channels: [{ sampler: 0, target: { node: 1, path: 'rotation' } }, { sampler: 1, target: { node: 1, path: 'translation' } }] }],
  };
  return writeGlb(G, Buffer.concat(parts));
}

test('47 stage 4: quantize.mjs keeps every value to 16 bits, halves the normals of a mesh whose offsets pass 1, and one key for a constant channel', () => {
  const src = tinyGlb(), { glb, report } = quantize(src), { json: G, bin } = readGlb(glb), S = readGlb(src);
  assert.ok(G.extensionsRequired.includes('KHR_mesh_quantization'));
  const p = G.meshes[0].primitives[0];
  assert.equal(G.accessors[p.attributes.NORMAL].componentType, 5122); assert.equal(G.accessors[p.attributes.TEXCOORD_0].componentType, 5123);
  assert.equal(G.accessors[p.attributes.WEIGHTS_0].componentType, 5123); assert.equal(G.accessors[p.attributes.POSITION].componentType, 5126, 'positions stay');
  assert.equal(G.meshes[0].extras.halfNormals, true);
  const near = (ai, want, k, tol) => { const got = accessorValues(G, bin, ai).data, w = accessorValues(S.json, S.bin, want).data; for (let i = 0; i < w.length; i++) assert.ok(Math.abs(got[i] - k * w[i]) <= tol, `${i}: ${got[i]} vs ${k * w[i]}`); };
  near(p.attributes.NORMAL, 1, 0.5, 2e-5); near(p.targets[0].NORMAL, 5, 0.5, 2e-5); near(p.targets[0].POSITION, 4, 1, 2e-5); near(p.attributes.TEXCOORD_0, 2, 1, 1e-5);
  // the four weights of each vertex sum to 1 exactly, as integers
  const w = accessorValues(G, bin, p.attributes.WEIGHTS_0).data; for (let i = 0; i < 3; i++) assert.equal(Math.round(65535 * (w[4 * i] + w[4 * i + 1] + w[4 * i + 2] + w[4 * i + 3])), 65535);
  const [rot, tr] = G.animations[0].samplers;
  assert.equal(G.accessors[rot.output].componentType, 5122); assert.equal(G.accessors[rot.output].normalized, true); near(rot.output, 7, 1, 2e-5);
  assert.equal(G.accessors[tr.output].count, 1); assert.equal(G.accessors[tr.input].count, 1); assert.deepEqual(Array.from(accessorValues(G, bin, tr.output).data), [1, 2, 3]);
  for (const r of Object.values(report)) assert.ok(r.maxErr <= 2.2e-5, JSON.stringify(report));
  // a second pass changes nothing more (the accessors are no longer float)
  assert.equal(quantize(glb).glb.length, glb.length);
});

test('47 stage 4: experiments/assets/47 holds the quantized files their json names, within the scene\'s size (when they are here)', (t) => {
  if (!MODELS.every(m => fs.existsSync(path.join(ASSETS, `${m}.glb`)))) return t.skip('experiments/assets/47/ is not here');
  for (const m of MODELS) {
    const b = fs.readFileSync(path.join(ASSETS, `${m}.glb`)), J = JSON.parse(fs.readFileSync(path.join(ASSETS, `${m}.json`), 'utf8'));
    assert.equal(J.quantized.bytes, b.length, m); assert.equal(J.quantized.sha256, crypto.createHash('sha256').update(b).digest('hex'), m);
    assert.ok(J.quantized.before.bytes > b.length, `${m}: smaller`);
    for (const [k, e] of Object.entries(J.quantized.maxErr)) assert.ok(e <= 2.2e-5, `${m} ${k}: ${e}`);
    assert.ok(readGlb(b).json.extensionsRequired.includes('KHR_mesh_quantization'), m);
  }
  const L = JSON.parse(fs.readFileSync(path.join(ASSETS, 'leaves.json'), 'utf8'));
  assert.equal(L.variants, 3); assert.equal(L.translucency, 0.15);
  const nodes = new Set(readGlb(fs.readFileSync(path.join(ASSETS, 'leaves.glb'))).json.nodes.map(n => n.name));
  for (const n of L.nodes) assert.ok(nodes.has(n), n);
});

test('47 stage 4: a leaf\'s variant is its seed\'s (variant 0 without a suffix), the first variant when the file has no such node', () => {
  const leaf = { kind: TM.KIND.MONSTERA, layer: 1, seed: 7 };
  assert.equal(leafNode(leaf, () => true, 3), 'leaf_monstera_v1');
  assert.equal(leafNode({ ...leaf, seed: 9 }, () => true, 3), 'leaf_monstera');
  assert.equal(leafNode({ ...leaf, layer: 4, seed: 8 }, () => true, 3), 'leaf_monstera_light_v2');
  assert.equal(leafNode(leaf, n => !n.includes('_v'), 3), 'leaf_monstera', 'falls back');
  assert.equal(leafNode(leaf), 'leaf_monstera', 'one variant: the old names');
  // every leaf of the layout finds a node the file has
  const L = fs.existsSync(path.join(ASSETS, 'leaves.json')) ? JSON.parse(fs.readFileSync(path.join(ASSETS, 'leaves.json'), 'utf8')) : null;
  if (L) { const has = n => L.nodes.includes(n); for (const l of TM.layoutOf(1)) assert.ok(has(leafNode(l, has, L.variants)), `${l.i}`); }
  assert.equal(KIND_NAMES.length, 6);
});

test('47 stage 4: the moon through the leaf is one line in three\'s light loop, inside the directional lights\' loop', () => {
  const t = translucentLights(), src = ShaderChunk.lights_fragment_begin;
  const line = 'reflectedLight.directDiffuse += translucency * saturate( dot( - geometryNormal, directLight.direction ) ) * directLight.color * BRDF_Lambert( material.diffuseColor );';
  assert.equal(t.split(line).length, 2, 'once'); assert.equal(t.replace(line + '\n\t\t', ''), src, 'nothing else changed');
  // after the directional light's shadow, before its own RE_Direct: in that loop and no other
  const at = t.indexOf(line), loop = t.indexOf('directionalLight = directionalLights[ i ];'), next = t.indexOf('RE_Direct(', loop);
  assert.ok(loop > 0 && at > loop && next > at, 'in the directional lights\' loop');
  assert.ok(t.lastIndexOf('getShadow', at) > loop, 'after its shadow');
});

test('47 stage 4: the owl\'s lids, the vines\' keys, the overlays\' weights and the head in the frame', () => {
  assert.deepEqual(lidWeights(0), [0, 0]); assert.deepEqual(lidWeights(0.5), [1, 0]); assert.deepEqual(lidWeights(1), [0, 1]); assert.deepEqual(lidWeights(2), [0, 1]);
  const V = { keys: ['a', 'b'], gustTop: 0.3, weights: [[0, 1], [1, 0], [0.5, 0.5], [0, 0]] };
  assert.deepEqual(vineWeights(V, 0, 4, 0.3), [0, 1]);
  assert.deepEqual(vineWeights(V, 0.5, 4, 0.3), [0.5, 0.5], 'between frames 0 and 1');
  assert.deepEqual(vineWeights(V, 4, 4, 0.3), [0, 1], 'a bar loops');
  assert.deepEqual(vineWeights(V, 3.5, 4, 0.3), [0, 0.5], 'the last frame runs into the first');
  assert.deepEqual(vineWeights(V, 0, 4, 0.15), [0, 0.5], 'by the gust over its top');
  assert.equal(shareWeight(0), 0); assert.ok(Math.abs(shareWeight(0.5) - 1) < 1e-9, 'half: as heavy as the base');
  for (const f of [0.1, 0.3, 0.7, 0.9]) { const w = shareWeight(f); assert.ok(Math.abs(w / (1 + w) - f) < 1e-9, `${f}: its share of the mix`); }
  assert.equal(overlayShare(-0.1, 2), 0); assert.equal(overlayShare(0, 2), 0); assert.equal(overlayShare(1, 2), 1); assert.equal(overlayShare(2, 2), 0); assert.equal(overlayShare(2.1, 2), 0);
  assert.ok(overlayShare(0.1, 2) > 0 && overlayShare(0.1, 2) < 1, 'eased in');
  assert.equal(headIn(TM.CROSS.X0), false, 'the crossing starts out of the frame');
  assert.equal(headIn(0), true);
  const x = TM.CROSS.X0; let first = null; for (let k = 0; k < 400 && first === null; k++) if (headIn(x + k * 0.01)) first = x + k * 0.01;
  assert.ok(first !== null && first + TM.CROSS.SCALE * TIGER.HEAD_X > -TM.halfW(TM.TIGER_Z.DROP), 'in from the edge');
});

test('47 stage 4: the box\'s file (qa/experiments/691.json) is valid, every 47 variant on ?jungle=glb but the baseline, the shared passes on g1 and cross, no testSet', () => {
  const raw = JSON.parse(fs.readFileSync(path.join(REPO, 'qa/experiments/691.json'), 'utf8'));
  assert.deepEqual(validate(raw).errors, []); assert.equal(raw.testSet, undefined);
  assert.equal(raw.params.jungle, 'glb'); assert.deepEqual(raw.variants[0], { name: 'code', params: { jungle: 'off' } });
  assert.deepEqual(raw.shared.variants, ['g1', 'cross']);
  const own = JSON.parse(fs.readFileSync(path.join(REPO, 'qa/experiments/595.json'), 'utf8'));
  assert.deepEqual(raw.variants.slice(1).map(v => v.name), own.variants.map(v => v.name), '47\'s own variants');
});

test('47 finish: the box\'s file (qa/experiments/718.json) is valid and is 691.json\'s page, variants and gates (only the note differs), no testSet', () => {
  const read = n => JSON.parse(fs.readFileSync(path.join(REPO, `qa/experiments/${n}.json`), 'utf8'));
  const raw = read(718), old = read(691);
  assert.deepEqual(validate(raw).errors, []); assert.equal(raw.testSet, undefined);
  assert.match(raw.note, /#718/);
  delete raw.note; delete old.note; assert.deepEqual(raw, old);
});

// ---------------------------------------------------------------- makeJungle on stand-in files (review 1 of #691)

// one triangle a node, the names, morph targets and actions makeJungle reads
function standIn(nodes, animations = []) {
  const f = a => Buffer.from(new Float32Array(a).buffer), parts = [f([0, 0, 0, 1, 0, 0, 0, 1, 0]), f([0, 0, 0.1, 0, 0, 0.1, 0, 0, 0.1]), f([0, 0.5, 1]), f([0, 1]), f([0, 0, 0, 1, 0, 0, 0, 1]), Buffer.from(new Uint16Array([0, 1, 2, 0]).buffer)];
  let off = 0; const views = parts.map(p => { const v = { buffer: 0, byteOffset: off, byteLength: p.length }; off += p.length; return v; });
  const accessors = [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }, { bufferView: 1, componentType: 5126, count: 3, type: 'VEC3' },
    { bufferView: 2, componentType: 5126, count: 3, type: 'SCALAR' }, { bufferView: 3, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] }, { bufferView: 4, componentType: 5126, count: 2, type: 'VEC4' }, { bufferView: 5, componentType: 5123, count: 3, type: 'SCALAR' }];
  const G = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], buffers: [{ byteLength: off }], bufferViews: views, accessors,
    materials: [{ name: 'm' }],
    // n.prims: that many primitives (the owl's skin and its eyes since #666's wet coat), each with the node's keys
    meshes: nodes.map(n => ({ name: n.name, extras: { targetNames: n.keys || [] }, primitives: Array.from({ length: n.prims || 1 }, () => ({ attributes: { POSITION: 0, ...(n.stem ? { _STEM: 2 } : {}) }, material: 0, indices: 5, ...(n.keys ? { targets: n.keys.map(() => ({ POSITION: 1 })) } : {}) })) })),
    nodes: nodes.map((n, i) => ({ name: n.name, mesh: i })),
    ...(animations.length ? { animations: animations.map(a => ({ name: a, samplers: [{ input: 3, output: 4 }], channels: [{ sampler: 0, target: { node: 0, path: 'rotation' } }] })) } : {}) };
  const b = writeGlb(G, Buffer.concat(parts)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}
const LEAF_KEYS = ['push', 'gust', 'droop', 'curl'];
const FILES = {
  'tiger.glb': standIn([{ name: 'tiger' }], ['walk', 'walk_flat', 'prowl', 'look', 'breathe', 'ear', 'tail_flick', 'growl', 'shake_off']),
  'leaves.glb': standIn(KIND_NAMES.flatMap(k => [{ name: `leaf_${k}`, keys: LEAF_KEYS, stem: true }, { name: `leaf_${k}_light`, keys: LEAF_KEYS, stem: true }])),
  'jungle.glb': standIn([{ name: 'jungle_ground' }, { name: 'jungle_owl', keys: ['blink', 'blink_half', 'look_l', 'look_r'] }, { name: 'jungle_vines', keys: ['swing_0'] }]),
};
const sheet = (file, loop) => ({ file, size: [4, 2], grid: [2, 1], frames: 2, fpb: 1, loop });
const JSONS = {
  'jungle.json': { moon: { colour: [0.3, 0.5, 0.5], dir: [0.14, -0.93, 0.33], energy: 2.2 }, backdrop: { file: 'backdrop.jpg', card: { width: 22, height: 12, z: -6, gain: 0.22 } },
    vines: { keys: ['swing_0'], weights: [[0], [1]], gustTop: 0.3 } },
  'leaves.json': { variants: 1, translucency: 0.15, sheet: { russetDv: -0.5 } },
  'sheets.json': { mist: sheet('mist.webp', true), drop: sheet('drop.webp', false), breath: sheet('breath.webp', false), spray: sheet('spray.webp', false) },
};
function jungleStage(picture = null, jsons = JSONS, files = FILES) {
  const F = fakeGL([640, 360]), tracked = trackGL(F.gl);
  const renderer = new WebGLRenderer({ canvas: F.canvas, context: F.gl }), scene = new Scene(), camera = new PerspectiveCamera(30, 16 / 9, 0.05, 100);
  const pictures = [];
  const j = makeJungle({ renderer, scene, leaves: TM.layoutOf(1), base: '/a/', guard: compileGuard(),
    fetchJson: async u => structuredClone(jsons[u.slice(3)]), fetchBytes: async u => files[u.slice(3)],
    loadPicture: picture || (async () => { const t = new DataTexture(new Uint8Array(32).fill(90), 4, 2); t.needsUpdate = true; pictures.push(t); return t; }) });
  return { ...F, tracked, renderer, scene, camera, j, pictures, warmArgs: { camera, target: () => null } };
}
const empty = S => { S.renderer.dispose(); S.tracked.release(); return S.live.size; };
const frame = (S, b, hero, extra = {}) => S.j.update({ t: b / 2, dt: 1 / 60, b, bpb: 4, jumps: 0, phase: null, gx: 0, gust: 0.2, rain: 0.5, eyesOpen: 0.5, drips: [], hero, verse: null, ...extra });

test('47 stage 4: makeJungle warms in tasks, draws a crossing (the growl once its head is in, one breath while it looks), and dispose frees every GL object', async () => {
  const S = jungleStage();
  assert.equal(await quiet(() => S.j.warm(S.warmArgs)), true); assert.ok(S.j.ready);
  assert.ok(S.j.stats.steps.includes('leaf instances') && S.j.stats.steps.at(-1) === 'hidden frame', S.j.stats.steps.join());
  assert.ok(S.pictures.every(t => t.colorSpace === SRGBColorSpace), 'every picture read as sRGB (review 1: the sheets were not)');
  assert.ok(S.renderer.shadowMap.enabled, 'the moon\'s shadow');
  // a crossing from beat 0, 4 beats a bar, its stop on beat 12, walked at the scene's pace
  const stopK = 12, X0 = TM.CROSS.X0;
  for (let f = 0; f <= 32 * 60; f += 5) {
    const k = f / 60 / 2 * 2, go = k >= stopK && k < stopK + 4 ? 0 : 1, x = X0 + Math.min(k, stopK) * 0.35 + Math.max(0, k - stopK - 4) * 0.35;
    frame(S, k, { x, ph: k / 4, go, turn: 0, k, stopK, look: null });
  }
  const info = S.j.info;
  assert.ok(info.growlAt !== null && headIn(X0 + info.growlAt * 0.35), 'the growl on a beat with its head in the frame');
  assert.equal(info.breaths, 1, 'one breath a crossing, while it looks (review 1: two at the stop\'s bar lines)');
  S.j.reset(); assert.equal(S.j.info.breaths, 0); assert.equal(S.j.info.growlAt, null, 'reset forgets the crossing');
  S.j.dispose();
  assert.equal(S.scene.children.length, 0, 'nothing left in the scene'); assert.equal(S.renderer.shadowMap.enabled, false);
  assert.equal(empty(S), 0, 'every GL object freed');
});

test('47 finish: an owl of two primitives (its eyes on their own material, #666): both take the lids and the look, neither casts a shadow (review 1 of #718)', async () => {
  const keys = ['blink', 'blink_half', 'look_l', 'look_r'];
  const S = jungleStage(null, JSONS, { ...FILES, 'jungle.glb': standIn([{ name: 'jungle_ground' }, { name: 'jungle_owl', keys, prims: 2 }, { name: 'jungle_vines', keys: ['swing_0'] }]) });
  assert.equal(await quiet(() => S.j.warm(S.warmArgs)), true);
  let node = null; S.scene.traverse(o => { if (o.name === 'jungle_owl') node = o; });
  assert.ok(node && !node.isMesh, 'three loads the two primitives as a group');
  const parts = node.children.filter(o => o.isMesh);
  assert.equal(parts.length, 2);
  for (const [open, half, shut] of [[1, 0, 0], [0.5, 1, 0], [0, 0, 1]]) {
    frame(S, 2, { x: TM.CROSS.X0, ph: 0, go: 0, turn: 0, k: 0, stopK: 12, look: null }, { eyesOpen: open });
    for (const o of parts) {
      const D = o.morphTargetDictionary, I = o.morphTargetInfluences;
      assert.deepEqual([I[D.blink_half], I[D.blink]], [half, shut], `eyes open ${open}: the lids on ${o.name}`);
      assert.ok(Math.abs(I[D.look_l] + I[D.look_r] - 0.6 * open) < 1e-9, `eyes open ${open}: the look on ${o.name}`);
      assert.equal(o.castShadow, false); assert.equal(o.receiveShadow, false);
    }
  }
  S.j.dispose(); assert.equal(empty(S), 0, 'every GL object freed');
});

test('47 stage 4: makeJungle dropped at any step (stale) returns false and frees what it made so far, the shadow map off (review 1 of #691)', async () => {
  const total = (await (async () => { const S = jungleStage(); await quiet(() => S.j.warm(S.warmArgs)); const n = S.j.stats.tasks; S.j.dispose(); empty(S); return n; })());
  assert.ok(total > 10);
  for (const at of [1, 2, 5, Math.floor(total / 2), total - 2, total - 1]) {
    const S = jungleStage(); let n = 0;
    const ok = await quiet(() => S.j.warm({ ...S.warmArgs, stale: () => n >= at, task: () => { n++; return new Promise(r => setTimeout(r, 0)); } }));
    assert.equal(ok, false, `stale at task ${at}`); assert.equal(S.j.ready, false);
    assert.equal(S.scene.children.length, 0, `task ${at}: nothing left in the scene`); assert.equal(S.renderer.shadowMap.enabled, false, `task ${at}: the shadow map off`);
    S.j.dispose(); assert.equal(empty(S), 0, `task ${at}: every GL object freed`);
  }
});

test('47 stage 4: the quantized tiger.glb in experiments/assets/47 keeps every paw on the ground as paws.json says (when it is here)', (t) => {
  const file = path.join(ASSETS, 'tiger.glb');
  if (!fs.existsSync(file)) return t.skip('experiments/assets/47/ is not here');
  const P = JSON.parse(fs.readFileSync(path.join(REPO, 'tools/blender/47-tiger/paws.json'), 'utf8')), Q = measure(file);
  assert.deepEqual(Q.animations, P.animations, 'the actions\' lengths and bones');
  Q.runs.forEach((r, i) => { for (const [leg, st] of Object.entries(r.stances)) st.forEach(([f0, f1, slide, turn, y], j) => {
    const o = P.runs[i].stances[leg][j];
    assert.deepEqual([f0, f1], [o[0], o[1]], `${r.action} ${r.bpm} ${leg}: the same stance`);
    assert.ok(slide <= P.tol.slide && turn <= P.tol.turn && y <= P.tol.slide, `${r.action} ${r.bpm} ${leg} ${f0}-${f1}: ${slide} ${turn} ${y}`);
    assert.ok(Math.abs(slide - o[2]) <= 2e-4, `${r.action} ${r.bpm} ${leg}: ${slide} against ${o[2]} before the quantizing`);
  }); });
});

test('47 stage 4: a big picture (the backdrop, the mist) goes up in strips straight from its bitmap, a task each, then its bitmap is closed (review 1 of #691)', async () => {
  let closed = 0; const made = [];
  const big = async url => { const t = new Texture({ width: 2048, height: url.endsWith('.jpg') ? 1152 : 768, close: () => { closed++; } }); t.flipY = false; made.push(t); return t; };
  const S = jungleStage(big), regions = [];
  const copy = S.renderer.copyTextureToTexture.bind(S.renderer);
  S.renderer.copyTextureToTexture = (src, dst, region, pos) => { regions.push([region.min.y, region.max.y, pos.y]); return copy(src, dst, region, pos); };
  assert.equal(await quiet(() => S.j.warm(S.warmArgs)), true);
  const steps = S.j.stats.steps.filter(n => n.startsWith('upload backdrop.jpg rows'));
  assert.deepEqual(steps, ['upload backdrop.jpg rows 0-256', 'upload backdrop.jpg rows 256-512', 'upload backdrop.jpg rows 512-768', 'upload backdrop.jpg rows 768-1024', 'upload backdrop.jpg rows 1024-1152']);
  assert.ok(S.j.stats.steps.includes('upload mist.webp rows 512-768'));
  assert.deepEqual(regions.slice(0, 2), [[0, 256, 0], [256, 512, 256]], 'each strip from the same rows of the bitmap');
  assert.equal(closed, 5, 'every bitmap closed once uploaded'); assert.ok(made.every(t => t.colorSpace === SRGBColorSpace));
  S.j.dispose(); assert.equal(empty(S), 0, 'every GL object freed');
});

// ---------------------------------------------------------------- review 2 of #691
test('47 stage 4: a big picture whose upload throws still has its bitmap closed (the allocate or a strip; review 2 of #691)', async () => {
  for (const where of ['allocate', 'strip']) {
    let closed = 0, opened = 0;
    const big = async () => { opened++; const t = new Texture({ width: 2048, height: 1152, close: () => { closed++; } }); t.flipY = false; return t; };
    const S = jungleStage(big);
    if (where === 'allocate') { const init = S.renderer.initTexture.bind(S.renderer); S.renderer.initTexture = t => { if (t.userData && t.userData.strippedFrom) throw new Error('stand-in: allocate failed'); return init(t); }; }
    else S.renderer.copyTextureToTexture = () => { throw new Error('stand-in: strip failed'); };
    await assert.rejects(quiet(() => S.j.warm(S.warmArgs)), /stand-in/);
    assert.equal(opened, 1, `${where}: the first big picture failed`); assert.equal(closed, 1, `${where}: its bitmap closed`);
    assert.equal(S.scene.children.length, 0, `${where}: nothing left in the scene`);
    S.j.dispose(); assert.equal(empty(S), 0, `${where}: every GL object freed`);
  }
});

test('47 stage 4: the first frame shown compiles nothing and uploads no new texture (the brief\'s Budgets; review 2 of #691)', async () => {
  const S = jungleStage();
  assert.equal(await quiet(() => S.j.warm(S.warmArgs)), true);
  const before = { compile: S.calls.compileShader || 0, storage: S.calls.texStorage2D || 0, image: S.calls.texImage2D || 0, live: S.live.size };
  frame(S, 0, { x: TM.CROSS.X0 + 2, ph: 0, go: 1, turn: 0, k: 0, stopK: 12, look: null });
  S.renderer.render(S.scene, S.camera);
  assert.deepEqual({ compile: S.calls.compileShader || 0, storage: S.calls.texStorage2D || 0, image: S.calls.texImage2D || 0, live: S.live.size }, before,
    'no shader compiled, no texture allocated, no GL object made on the first frame shown');
  S.j.dispose(); assert.equal(empty(S), 0);
});

test('47 stage 4: the spray comes once as shake_off starts on a live crossing, at 30 fps too, and reset or a new crossing clears it; the held picture keeps its rule (review 2 of #691)', async () => {
  const S = jungleStage();
  assert.equal(await quiet(() => S.j.warm(S.warmArgs)), true);
  const stopK = 12, X0 = TM.CROSS.X0;
  const cross = (b0, fps) => { for (let f = 0; f <= 24 * fps / 2; f++) {
    // the frames 0.055 beat off the beat grid: the first one inside shake_off's window is past the old 0.05-beat slot
    const k = f / fps * 2 + 0.055, go = k >= stopK && k < stopK + 4 ? 0 : 1, x = X0 + Math.min(k, stopK) * 0.35 + Math.max(0, k - stopK - 4) * 0.35;
    frame(S, b0 + k, { x, ph: k / 4, go, turn: 0, k, stopK, look: null }, { rain: k < 4 ? 0.5 : 0 });
  } };
  cross(0, 30);
  assert.ok(S.j.info.shakeAt !== null, 'shake_off at the stop after the rain stopped'); assert.equal(S.j.info.sprays, 1, 'one spray at 30 fps');
  cross(100, 30); assert.equal(S.j.info.sprays, 2, 'a new crossing sprays again');
  S.j.reset(); assert.equal(S.j.info.sprays, 0);
  // the held ?qaPhase=shake: as before, a spray at its first 0.05 beat, again each time it is held from there
  const held = sh => frame(S, 300, { x: 0, ph: 0, go: 0, turn: 0, k: null, stopK, look: null }, { shake: sh });
  held(0); held(0.5); assert.equal(S.j.info.sprays, 1); held(3); held(0.02); assert.equal(S.j.info.sprays, 2);
  S.j.dispose(); assert.equal(empty(S), 0);
});

test('47 stage 4: ?jungle=glb whose files cannot load falls back to the code-built jungle (stand-in), drawing on, and dispose frees all (review 2 of #691)', async () => {
  const F = fakeGL([960, 540]), sc = S47.createScene();
  const step = (n, ctl) => { for (let f = 0; f < n; f++) { const b = (sc._f = (sc._f || 0) + 1) / 30;
    sc.frame({ t: b / 2, beats: b, bpb: 4, bpm: 120, now: b * 500, kicks: [], hats: [], beatWeight: 1, energy: { kick: 0, level: 0, bands: {} },
      controls: { beatGain: 1, density: 0.5, wind: 0.5, rain: 0.5, eyes: 0.5, tiger: 0.5, ...ctl } }); } };
  await quiet(async () => {
    sc.init(F.gl, { width: 960, height: 540, seed: 1 });
    for (let i = 0; i < 200 && !(sc.qa.view && sc.qa.view.jungle && sc.qa.view.jungle.state !== 'loading'); i++) { step(1, { qa: { jungle: 'glb' } }); await new Promise(r => setTimeout(r, 10)); }
  });
  const j = sc.qa.view.jungle;
  assert.equal(j.state, 'stand-in', 'node cannot fetch the files: the stand-in'); assert.ok(j.error, 'its error kept');
  assert.doesNotThrow(() => step(30, { qa: { jungle: 'glb' } }), 'the code-built jungle draws on');
  assert.ok(sc.qa.compiled);
  sc.dispose(); assert.equal(sc.qa.glLive, 0, 'every GL object freed');
});

// ---------------------------------------------------------------- the light rows of #691: the warm's longest task
test('47 stage 4: the warm compiles the shadow pass\'s programs and first-uses every program before the hidden frame, which compiles nothing; every mesh draws with its own material (#691)', async () => {
  const S = jungleStage(), marks = [];
  const shaders = () => [...S.live].filter(o => o.kind === 'Shader').length;
  const task = name => { marks.push([name, S.calls.compileShader || 0, shaders()]); return new Promise(r => setTimeout(r, 0)); };
  let mats = null;
  const warmArgs = { ...S.warmArgs, task: name => { if (name === 'compile') { mats = new Map(); S.scene.traverse(o => { if (o.isMesh) mats.set(o, o.material); }); } return task(name); } };
  assert.equal(await quiet(() => S.j.warm(warmArgs)), true);
  const steps = S.j.stats.steps, at = n => marks.findLast(m => m[0] === n)[1];   // the jungle's own steps (each file has a hidden frame too)
  assert.ok(steps.includes('compile shadow') && steps.some(n => n.startsWith('first use of program')), steps.join());
  assert.ok(steps.indexOf('compile shadow') < steps.indexOf('hidden frame') && steps.findLastIndex(n => n.startsWith('first use')) < steps.indexOf('hidden frame'));
  const cs = marks.findLastIndex(m => m[0] === 'compile shadow');
  assert.ok(marks[cs][1] < marks[cs + 1][1], 'the depth programs compiled in their own step');
  assert.equal((S.calls.compileShader || 0) - at('hidden frame'), 0, 'the hidden frame compiled nothing: the shadow pass found its depth programs');
  assert.equal(marks.findLast(m => m[0] === 'hidden frame')[2], 0, 'every program first used before the hidden frame (three deletes its shaders there)');
  assert.equal(shaders(), 0, 'and none made in it');
  frame(S, 0, { x: TM.CROSS.X0 + 2, ph: 0, go: 1, turn: 0, k: 0, stopK: 12, look: null });
  const c = S.calls.compileShader; S.renderer.render(S.scene, S.camera);
  assert.equal(S.calls.compileShader, c, 'nor the first frame shown');
  for (const [o, m] of mats) assert.equal(o.material, m, `${o.name}: its own material back`);
  const depth = []; S.scene.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.isMeshDepthMaterial) depth.push(o.name); });
  assert.deepEqual(depth, [], 'no depth stand-in left on a mesh');
  S.j.dispose();
  // read before tracked.release() (which frees what three still holds): only the shadow pass's own depth material holds
  // programs now, once each; a stand-in not freed would hold one twice, or an orphan program would be left in GL
  const progs = S.renderer.info.programs, livePrograms = [...S.live].filter(o => o.kind === 'Program').length;
  assert.ok(progs.length > 0 && progs.every(p => /^ ?depth,/.test(p.cacheKey) && p.usedTimes === 1), progs.map(p => `${p.cacheKey.slice(0, 12)} ${p.usedTimes}`).join());
  assert.equal(livePrograms, progs.length, 'no GL program outside three\'s cache');
  assert.equal(empty(S), 0, 'the stand-ins freed with the rest');
});

test('47 stage 4: a compile that throws in the shadow programs\' step frees the depth stand-ins made so far, not a mesh\'s own customDepthMaterial (#691)', async () => {
  const S = jungleStage(), seen = new Set(), freed = new Set();
  let own = null;
  const compileAsync = S.renderer.compileAsync.bind(S.renderer);
  S.renderer.compileAsync = (scene, camera) => {
    const depth = []; scene.traverse(o => { if (o.isMesh && o.material && o.material.isMeshDepthMaterial) depth.push(o); });
    if (!depth.length) return compileAsync(scene, camera);
    for (const o of depth) { seen.add(o.material); o.material.addEventListener('dispose', e => freed.add(e.target)); }
    throw new Error('stand-in: the shadow compile failed');
  };
  const warmArgs = { ...S.warmArgs, task: name => {
    if (name === 'compile shadow' && !own) S.scene.traverse(o => { if (!own && o.isMesh && o.castShadow && o.visible !== false && o.name === 'tiger001') { own = new MeshDepthMaterial(); own.addEventListener('dispose', () => freed.add(own)); o.customDepthMaterial = own; } });
    return new Promise(r => setTimeout(r, 0)); } };
  await assert.rejects(quiet(() => S.j.warm(warmArgs)), /shadow compile failed/);
  assert.ok(seen.size > 1, 'stand-ins were made');
  for (const d of seen) if (d !== own) assert.ok(freed.has(d), 'a stand-in freed');
  if (own) assert.ok(!freed.has(own), 'the mesh\'s own customDepthMaterial kept');
  S.j.dispose(); assert.equal(empty(S), 0);
});

// ---------------------------------------------------------------- the user's pick on the leaf sheet (#691, option b)
test('47 stage 4: the leaf sheet has no russet copy (the fronts over its left half) and the scene tints the russet leaf: its green-baked texel drawn russet (#691, option b)', () => {
  const LJ = JSON.parse(fs.readFileSync(new URL('../../../experiments/assets/47/leaves.json', import.meta.url), 'utf8'));
  assert.equal(LJ.sheet.russetDv, 0, 'no russet copy to read');
  assert.deepEqual(LJ.sheet.fronts, { u: [0, 0.5], v: [0, 1] }, 'the fronts over the left half');
  const lin = h => { const n = parseInt(h.slice(1), 16), f = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return [f(n >> 16), f((n >> 8) & 255), f(n & 255)]; };
  const g1 = lin('#1d5236'), g2 = lin('#2f7a4a'), L = [0.2126, 0.7152, 0.0722], lum = c => c[0] * L[0] + c[1] * L[1] + c[2] * L[2];
  const tint = (texel, ref) => RUSSET_TINT.map(c => c * lum(texel) / ref);   // the shader's TINT, diffuse white
  const banana = { kind: TM.KIND.BANANA, russet: true }, fern = { kind: TM.KIND.FERN, russet: true };
  assert.equal(russetRef({ kind: TM.KIND.BANANA, russet: false }), 0, 'a green leaf: no tint');
  const base = [0, 1, 2].map(i => (g1[i] + g2[i]) / 2);
  tint(base, russetRef(banana)).forEach((c, i) => assert.ok(Math.abs(c - RUSSET_TINT[i]) < 1e-6, 'the green base drawn as the russet base'));
  tint(g2.map(c => c * 1.15), russetRef(fern)).forEach((c, i) => assert.ok(Math.abs(c - RUSSET_TINT[i]) < 1e-6, 'a fern: its own green base'));
  const t = tint(base, russetRef(banana)); assert.ok(t[0] > 2 * t[1] && t[0] > 2 * t[2], `russet, not green: ${t.map(v => v.toFixed(3))}`);
  const dark = tint(base.map(c => c * 0.4), russetRef(banana)); assert.ok(Math.abs(dark[0] / t[0] - 0.4) < 1e-6, 'its shading kept as light and dark');
  const g = leafGain({ ...banana, tone: 0.5, light: 1 }); g.forEach(v => assert.ok(Math.abs(v - 1) < 1e-6, 'leafGain at tone 0.5: the tint as it is'));
});

test('47 stage 4: makeJungle\'s leaf shader on the shipped sheet (russetDv 0): the tint on, after the map and the glow, the glow\'s gain after it, and the russet leaves given their green base (#691, option b)', async () => {
  const S = jungleStage(null, { ...JSONS, 'leaves.json': { ...JSONS['leaves.json'], sheet: { russetDv: 0 } } });
  assert.equal(await quiet(() => S.j.warm(S.warmArgs)), true);
  const ims = []; S.scene.traverse(o => { if (o.isInstancedMesh && o.name.startsWith('leaf_')) ims.push(o); });
  assert.ok(ims.length > 0);
  const mat = ims[0].material, sh = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader };
  mat.onBeforeCompile(sh);
  assert.equal(sh.uniforms.russetTintOn.value, 1, 'no russet copy: the tint on');
  assert.deepEqual(sh.uniforms.russetTint.value.toArray().map(v => +v.toFixed(6)), RUSSET_TINT.map(v => +v.toFixed(6)));
  const f = sh.fragmentShader, at = t => { const i = f.indexOf(t); assert.ok(i >= 0, t); return i; };
  const tintMap = at('diffuseColor.rgb = diffuse * russetTint'), tintGlow = at('totalEmissiveRadiance = emissive * russetTint'), gain = at('totalEmissiveRadiance *= vColor.rgb');
  assert.ok(at('#include <map_fragment>') < tintMap, 'the tint after the map is read');
  assert.ok(at('#include <emissivemap_fragment>') < tintGlow && tintGlow < gain, 'the glow tinted, then its gain');
  assert.ok(sh.vertexShader.includes('vRusset = aRusset;') && f.includes('varying float vRusset;'));
  // the russet leaves carry their green base's luminance, the green ones 0
  const L = TM.layoutOf(1); let russet = 0;
  for (const im of ims) {
    const a = im.geometry.getAttribute('aRusset');
    for (let k = 0; k < a.count; k++) if (a.getX(k) > 0) russet++;
    assert.ok([...a.array].every(v => v === 0 || v > 0.01));
  }
  assert.equal(russet, L.filter(l => l.russet).length, 'every russet leaf of the layout tinted, no other');
  // the sheet with a copy (russetDv -0.5): the tint off
  const S2 = jungleStage(); assert.equal(await quiet(() => S2.j.warm(S2.warmArgs)), true);
  let m2 = null; S2.scene.traverse(o => { if (!m2 && o.isInstancedMesh && o.name.startsWith('leaf_')) m2 = o.material; });
  const sh2 = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader }; m2.onBeforeCompile(sh2);
  assert.equal(sh2.uniforms.russetTintOn.value, 0, 'a russet copy on the sheet: read, not tinted');
  S.j.dispose(); S2.j.dispose(); assert.equal(empty(S), 0); assert.equal(empty(S2), 0);
});
