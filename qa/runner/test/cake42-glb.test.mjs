// 42's Blender-made cake (#609): experiments/assets/42/cake.glb against the json beside it (cake.json, written by
// tools/blender/42-cake.py), and the vendored glTF loader. Blender's output is not promised to be byte-identical between
// versions, so nothing here compares the .glb to a hash; the json is checked against the file: its size, its vertex
// and triangle counts, its nodes, its materials, its textures' sizes, no animation. The json's script hash is checked
// against the script, so a script changed without making the cake again fails here.
//   node --test qa/runner/test/cake42-glb.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ASSET = path.join(REPO, 'experiments/assets/42');
const GLB = fs.readFileSync(path.join(ASSET, 'cake.glb')), META = JSON.parse(fs.readFileSync(path.join(ASSET, 'cake.json'), 'utf8'));
const SCRIPT = fs.readFileSync(path.join(REPO, 'tools/blender/42-cake.py'));

// the glb's two chunks: its json and its binary
function parseGlb(b) {
  assert.equal(b.toString('latin1', 0, 4), 'glTF', 'a glb'); assert.equal(b.readUInt32LE(4), 2, 'glTF 2');
  assert.equal(b.readUInt32LE(8), b.length, 'the header gives the file\'s length');
  const jl = b.readUInt32LE(12); assert.equal(b.toString('latin1', 16, 20), 'JSON');
  const json = JSON.parse(b.toString('utf8', 20, 20 + jl)), bl = b.readUInt32LE(20 + jl);
  assert.equal(b.toString('latin1', 24 + jl, 28 + jl), 'BIN\0');
  return { json, bin: b.subarray(28 + jl, 28 + jl + bl) };
}
// a PNG's or a JPEG's width and height from its own header
function imageSize(b) {
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  assert.equal(b.readUInt16BE(0), 0xffd8, 'a JPEG');
  for (let i = 2; i < b.length;) {
    if (b[i] !== 0xff) { i++; continue; }
    const mk = b[i + 1];
    if (mk >= 0xc0 && mk <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}
const { json: G, bin } = parseGlb(GLB);

test('42 cake glb: the json beside it says what the file is (size, counts, nodes, materials, textures)', () => {
  assert.equal(META.bytes, GLB.length, 'its size');
  assert.ok(GLB.length < 2 * 1024 * 1024, `under 2 MB (${GLB.length} bytes)`);
  const prims = G.meshes.flatMap(m => m.primitives);
  assert.equal(META.meshes, G.meshes.length);
  assert.equal(META.vertices, prims.reduce((s, p) => s + G.accessors[p.attributes.POSITION].count, 0), 'the vertex count');
  assert.equal(META.triangles, prims.reduce((s, p) => s + G.accessors[p.indices].count / 3, 0), 'the triangle count');
  assert.ok(prims.every(p => (p.mode ?? 4) === 4 && p.attributes.NORMAL !== undefined), 'triangles with normals');
  assert.deepEqual(META.materials, G.materials.map(m => m.name).sort());
  const top = G.scenes[G.scene ?? 0].nodes.map(i => G.nodes[i]);
  assert.deepEqual(Object.fromEntries(top.map(n => [n.name, (n.children || []).map(c => G.nodes[c].name).sort()])), META.nodes, 'the nodes');
  assert.equal(META.animations, (G.animations || []).length);
  const texs = (G.images || []).map(im => { const v = G.bufferViews[im.bufferView], b = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength); return { mime: im.mimeType, bytes: b.length, size: imageSize(b) }; });
  assert.deepEqual(texs, META.textures, 'the textures');
  assert.equal(META.scriptSha256, crypto.createHash('sha256').update(SCRIPT).digest('hex'), 'made by the script as it is now (run it again after a change: its header says how)');
  assert.match(META.blender, /^\d+\.\d+\.\d+$/);
  assert.match(SCRIPT.toString('utf8', 0, 400), new RegExp(`Made with Blender ${META.blender.replace(/\./g, '\\.')} `), 'the script\'s header names the Blender that made the file');
});

test('42 cake glb: what #609 asks of the file: 16 closed wedges with their decorations, a plate, no animation, at most two 1024 px textures', () => {
  const top = G.scenes[G.scene ?? 0].nodes.map(i => G.nodes[i]), names = top.map(n => n.name).sort();
  assert.deepEqual(names, [...Array.from({ length: 16 }, (_, j) => `wedge${String(j).padStart(2, '0')}`), 'plate'].sort(), '16 wedges and the plate, nothing else at the top');
  const kids = Object.fromEntries(top.map(n => [n.name, (n.children || []).map(c => G.nodes[c].name)]));
  for (let j = 0; j < 16; j++) {
    const k = kids[`wedge${String(j).padStart(2, '0')}`];
    // a rosette on every 16th; a strawberry on 16ths 1, 5, 9, 13 (42's: 4q + 1)
    assert.deepEqual(k.sort(), [`rosette${String(j).padStart(2, '0')}`, ...(j % 4 === 1 ? [`berry${(j - 1) / 4}`] : [])].sort(), `wedge ${j}'s children`);
  }
  assert.deepEqual(kids.plate, []);
  assert.equal((G.animations || []).length, 0, 'no animation: the scene\'s maths moves the wedges');
  assert.ok((G.images || []).length <= 2 && META.textures.every(t => t.size[0] <= 1024 && t.size[1] <= 1024), 'at most two textures, 1024 px');
  // the wedges' meshes carry the inside's layers on their cut faces
  for (const n of top.filter(n => n.name.startsWith('wedge'))) {
    const mats = G.meshes[n.mesh].primitives.map(p => G.materials[p.material].name).sort();
    assert.deepEqual(mats, ['cream', 'frost', 'jam', 'sponge'], `${n.name}: frosting and the three layers`);
    assert.ok(!n.matrix && !n.translation && !n.rotation && !n.scale, `${n.name} sits in the cake's own frame`);
  }
  assert.deepEqual(G.materials.filter(m => m.doubleSided).map(m => m.name), [], 'every material single-sided (the meshes are closed)');
  assert.ok(!G.extensionsUsed?.length, 'no extension the loader would need a decoder for');
  assert.ok((G.buffers || []).every(b => b.uri === undefined), 'everything inside the file');
});

test('42 cake glb: every mesh is closed (every edge of its triangles shared by exactly two), so all draw single-sided', () => {
  // positions welded by value: the exporter splits a vertex where the normal or the uv changes
  const acc = i => { const a = G.accessors[i], v = G.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type];
    const off = (v.byteOffset || 0) + (a.byteOffset || 0), Ty = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[a.componentType];
    const stride = (v.byteStride || n * Ty.BYTES_PER_ELEMENT) / Ty.BYTES_PER_ELEMENT;
    const all = new Ty(bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + (a.count - 1) * stride * Ty.BYTES_PER_ELEMENT + n * Ty.BYTES_PER_ELEMENT));
    return Array.from({ length: a.count }, (_, k) => Array.from(all.subarray(k * stride, k * stride + n))); };
  // the wedges, the rosette, the strawberry (its seeds and sepals each a closed solid), the plate
  assert.equal(G.meshes.length, 19);
  for (const n of G.nodes.filter((n, i) => n.mesh !== undefined && G.nodes.findIndex(x => x.mesh === n.mesh) === i)) {
    const ids = new Map(), edges = new Map();
    const id = p => { const k = p.map(x => Math.round(x * 1e5)).join(','); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); };
    for (const p of G.meshes[n.mesh].primitives) {
      const P = acc(p.attributes.POSITION).map(id), I = acc(p.indices).map(x => x[0]);
      for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) {
        const a = P[I[t + e]], b = P[I[t + (e + 1) % 3]]; if (a === b) continue;
        const k = a < b ? `${a}-${b}` : `${b}-${a}`; edges.set(k, (edges.get(k) || 0) + 1);
      }
    }
    const open = [...edges.values()].filter(c => c !== 2).length;
    assert.equal(open, 0, `${n.name}: ${open} edges not shared by exactly two triangles`);
  }
});

test('42 cake glb: the vendored loader is three r187\'s, flat beside three, importing only it and its own two utils', () => {
  // the code without its comments (their examples name other addresses)
  const V = f => fs.readFileSync(path.join(REPO, 'experiments/vendor', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const imports = f => [...V(f).matchAll(/from '([^']+)'/g)].map(x => x[1]).sort();
  assert.deepEqual(imports('GLTFLoader.js'), ['./BufferGeometryUtils.js', './SkeletonUtils.js', './three.module.js']);
  assert.deepEqual(imports('BufferGeometryUtils.js'), ['./three.module.js']);
  assert.deepEqual(imports('SkeletonUtils.js'), ['./three.module.js']);
  for (const f of ['GLTFLoader.js', 'BufferGeometryUtils.js', 'SkeletonUtils.js']) assert.ok(!/https?:\/\//.test(V(f)), `${f}: no address outside its comments`);
});
