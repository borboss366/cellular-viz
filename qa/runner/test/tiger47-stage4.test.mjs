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
import { leafNode, translucentLights, lidWeights, vineWeights, shareWeight, overlayShare, headIn, TIGER, KIND_NAMES } from '../../../experiments/47-tiger-leaves-glb.mjs';
import { ShaderChunk } from '../../../experiments/vendor/three.module.js';
import { validate } from '../experiment.mjs';
import * as TM from '../../../experiments/47-tiger-leaves-math.mjs';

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
