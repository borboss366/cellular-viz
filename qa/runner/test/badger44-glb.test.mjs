// 44's Blender-made badger (#609, docs/CELLULAR_VIZ_BRIEF_BLENDER_BADGER.md stage 1): experiments/assets/44/badger.glb
// against the json beside it (badger.json, written by tools/blender/44-badger/export.py), and against the brief's
// measures from 44's maths module (read only): the head's place (HEAD_AT), the rocket's axis, length and nozzle
// (ROCKET, nozzleOf), the budgets. Blender's output is not promised byte-identical between versions, so nothing here
// hashes the .glb; the json's script hashes are checked against the scripts, so a script changed without making the
// file again fails here.
//   node --test qa/runner/test/badger44-glb.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as M from '../../../experiments/44-skate-park-three-math.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ASSET = path.join(REPO, 'experiments/assets/44');
const GLB = fs.readFileSync(path.join(ASSET, 'badger.glb')), META = JSON.parse(fs.readFileSync(path.join(ASSET, 'badger.json'), 'utf8'));
const FACTORY = path.join(REPO, 'tools/blender/44-badger');
const MB = 1024 * 1024;

function parseGlb(b) {
  assert.equal(b.toString('latin1', 0, 4), 'glTF', 'a glb'); assert.equal(b.readUInt32LE(4), 2, 'glTF 2');
  assert.equal(b.readUInt32LE(8), b.length, 'the header gives the file\'s length');
  const jl = b.readUInt32LE(12); assert.equal(b.toString('latin1', 16, 20), 'JSON');
  const json = JSON.parse(b.toString('utf8', 20, 20 + jl)), bl = b.readUInt32LE(20 + jl);
  assert.equal(b.toString('latin1', 24 + jl, 28 + jl), 'BIN\0');
  return { json, bin: b.subarray(28 + jl, 28 + jl + bl) };
}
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
const node = name => G.nodes.find(n => n.name === name);
const prims = G.meshes.flatMap(m => m.primitives);
const primOf = (mesh, mat) => G.meshes[node(mesh).mesh].primitives.find(p => G.materials[p.material].name === mat);
const box = p => ({ min: G.accessors[p.attributes.POSITION].min, max: G.accessors[p.attributes.POSITION].max });
/** a primitive's positions (float VEC3), as [x, y, z][] */
function positions(p) {
  const a = G.accessors[p.attributes.POSITION], v = G.bufferViews[a.bufferView];
  assert.equal(a.componentType, 5126); assert.equal(a.type, 'VEC3');
  const stride = v.byteStride || 12, off = (v.byteOffset || 0) + (a.byteOffset || 0), out = [];
  for (let i = 0; i < a.count; i++) { const o = off + i * stride; out.push([bin.readFloatLE(o), bin.readFloatLE(o + 4), bin.readFloatLE(o + 8)]); }
  return out;
}
// a morph target's deltas, dense or sparse: [[index, [dx, dy, dz]]] for the vertices it moves
function morphDeltas(acc) {
  const read = (view, off, n, comps, type) => {
    const v = G.bufferViews[view], base = (v.byteOffset || 0) + (off || 0), out = [];
    const size = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[type], stride = v.byteStride || size * comps;
    const get = { 5126: o => bin.readFloatLE(o), 5125: o => bin.readUInt32LE(o), 5123: o => bin.readUInt16LE(o), 5121: o => bin.readUInt8(o) }[type];
    for (let i = 0; i < n; i++) { const r = []; for (let c = 0; c < comps; c++) r.push(get(base + i * stride + c * size)); out.push(r); }
    return out;
  };
  const a = G.accessors[acc];
  if (!a.sparse) return (a.bufferView === undefined ? [] : read(a.bufferView, a.byteOffset, a.count, 3, 5126).map((d, i) => [i, d])).filter(([, d]) => d.some(x => x !== 0));
  const idx = read(a.sparse.indices.bufferView, a.sparse.indices.byteOffset, a.sparse.count, 1, a.sparse.indices.componentType).map(r => r[0]);
  const val = read(a.sparse.values.bufferView, a.sparse.values.byteOffset, a.sparse.count, 3, 5126);
  return idx.map((i, k) => [i, val[k]]);
}
// an 8-bit RGB(A) PNG decoded (the packed map): { w, h, ch, px }
function decodePng(b) {
  assert.equal(b.readUInt32BE(0), 0x89504e47, 'a PNG');
  let i = 8, w, h, ch, idat = [];
  while (i < b.length) {
    const len = b.readUInt32BE(i), type = b.toString('latin1', i + 4, i + 8), d = b.subarray(i + 8, i + 8 + len);
    if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); assert.equal(d[8], 8, '8 bits a channel'); ch = { 2: 3, 6: 4 }[d[9]]; assert.ok(ch, 'RGB or RGBA'); }
    if (type === 'IDAT') idat.push(d);
    i += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), row = w * ch, px = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)], src = raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1)), o = y * row;
    for (let x = 0; x < row; x++) {
      const a = x >= ch ? px[o + x - ch] : 0, up = y ? px[o - row + x] : 0, c = x >= ch && y ? px[o - row + x - ch] : 0;
      const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
      px[o + x] = (src[x] + [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f]) & 255;
    }
  }
  return { w, h, ch, px };
}
function floats(acc, comps) {
  const a = G.accessors[acc], v = G.bufferViews[a.bufferView], stride = v.byteStride || 4 * comps, off = (v.byteOffset || 0) + (a.byteOffset || 0), out = [];
  assert.equal(a.componentType, 5126);
  for (let i = 0; i < a.count; i++) { const r = []; for (let c = 0; c < comps; c++) r.push(bin.readFloatLE(off + i * stride + c * 4)); out.push(r); }
  return out;
}
function indices(acc) {
  const a = G.accessors[acc], v = G.bufferViews[a.bufferView], off = (v.byteOffset || 0) + (a.byteOffset || 0);
  const size = { 5125: 4, 5123: 2, 5121: 1 }[a.componentType], get = { 5125: o => bin.readUInt32LE(o), 5123: o => bin.readUInt16LE(o), 5121: o => bin.readUInt8(o) }[a.componentType];
  return Array.from({ length: a.count }, (_, i) => get(off + i * size));
}
// a node's place at rest in the root's frame, through its parents' rest transforms
function restPlace(name) {
  const parent = new Map(); G.nodes.forEach((n, i) => (n.children || []).forEach(c => parent.set(c, i)));
  const rot = (q, v) => { const [x, y, z, w] = q, [vx, vy, vz] = v, tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
    return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)]; };
  let i = G.nodes.findIndex(n => n.name === name), p = [0, 0, 0];
  while (i !== undefined && G.nodes[i].name !== 'badger_rider') {
    const n = G.nodes[i]; assert.ok(!n.matrix, `${n.name}: TRS, not a matrix`);
    const s = n.scale || [1, 1, 1]; p = rot(n.rotation || [0, 0, 0, 1], p.map((v, k) => v * s[k])).map((v, k) => v + (n.translation || [0, 0, 0])[k]);
    i = parent.get(i);
  }
  return p;
}
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(4)} against ${b.toFixed(4)} (within ${tol})`);

test('44 badger glb: the json beside it says what the file is (size, counts, nodes, materials, textures, shape keys, bones, actions)', () => {
  assert.equal(META.bytes, GLB.length, 'its size');
  assert.equal(META.meshes, G.meshes.length);
  assert.equal(META.vertices, prims.reduce((s, p) => s + G.accessors[p.attributes.POSITION].count, 0), 'the vertex count');
  assert.equal(META.triangles, prims.reduce((s, p) => s + G.accessors[p.indices].count / 3, 0), 'the triangle count');
  assert.ok(prims.every(p => (p.mode ?? 4) === 4 && p.attributes.NORMAL !== undefined && p.attributes.TANGENT !== undefined), 'triangles with normals and tangents');
  assert.deepEqual(META.materials, G.materials.map(m => m.name).sort());
  const tree = i => Object.fromEntries((G.nodes[i].children || []).map(c => [G.nodes[c].name, tree(c)]));
  assert.deepEqual(Object.fromEntries(G.scenes[G.scene ?? 0].nodes.map(i => [G.nodes[i].name, tree(i)])), META.nodes, 'the nodes');
  const texs = G.images.map(im => { const v = G.bufferViews[im.bufferView], b = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength); return { mime: im.mimeType, bytes: b.length, size: imageSize(b) }; });
  assert.deepEqual(texs, META.textures, 'the textures');
  assert.deepEqual([...new Set(G.meshes.flatMap(m => m.extras?.targetNames || []))].sort(), META.shapeKeys, 'the shape keys');
  assert.deepEqual((G.skins || []).flatMap(s => s.joints.map(j => G.nodes[j].name)).sort(), META.bones, 'the bones');
  assert.equal((G.animations || []).length, META.animations);
  // the brief's table of actions, their lengths (wave and shake from 44's ACT) and which loop
  assert.deepEqual(META.actions, {
    ride: { beats: 8, loop: true }, grip: { beats: 4, loop: true }, jam: { beats: 4, loop: true }, pump: { beats: 1, loop: false },
    wave_l: { beats: M.ACT.WAVE, loop: false }, wave_r: { beats: M.ACT.WAVE, loop: false }, shake: { beats: M.ACT.SHAKE, loop: false },
    hang: { beats: 4, loop: true }, look_back: { beats: 2, loop: false },
  }, 'the brief\'s actions');
  // where the bytes go, as export.py counts them (each buffer view once, in the first group it serves)
  const accViews = i => { const a = G.accessors[i]; return [...(a.bufferView !== undefined ? [a.bufferView] : []), ...(a.sparse ? [a.sparse.indices.bufferView, a.sparse.values.bufferView] : [])]; };
  const groups = {
    images: G.images.map(im => im.bufferView),
    animations: (G.animations || []).flatMap(an => an.samplers.flatMap(sp => [sp.input, sp.output].flatMap(accViews))),
    skin: [...prims.flatMap(p => ['JOINTS_0', 'WEIGHTS_0'].filter(k => p.attributes[k] !== undefined).flatMap(k => accViews(p.attributes[k]))),
      ...(G.skins || []).filter(sk => sk.inverseBindMatrices !== undefined).flatMap(sk => accViews(sk.inverseBindMatrices))],
    morphTargets: prims.flatMap(p => (p.targets || []).flatMap(t => Object.values(t).flatMap(accViews))),
    meshes: prims.flatMap(p => [...Object.values(p.attributes), p.indices].flatMap(accViews)),
  };
  const seen = new Set(), parts = { json: GLB.readUInt32LE(12) };
  for (const [g, vs] of Object.entries(groups)) { const mine = new Set(vs.filter(v => !seen.has(v))); mine.forEach(v => seen.add(v)); parts[g] = [...mine].reduce((t, v) => t + G.bufferViews[v].byteLength, 0); }
  assert.deepEqual(META.byteParts, parts, 'badger.json\'s byte parts are the file\'s');
  // each action in the json is an animation in the file, as long as its beats (24 frames a beat, written at 1 s a beat)
  assert.deepEqual((G.animations || []).map(a => a.name).sort(), Object.keys(META.actions).sort(), 'one animation per action');
  for (const a of G.animations || []) {
    const end = Math.max(...a.samplers.map(sp => G.accessors[sp.input].max[0]));
    near(end, META.actions[a.name].beats, 1e-3, `${a.name}: its length in beats`);
  }
  // made by the scripts as they are now, with the Blender their headers name (look.py, measure.py and clips.py only look at it)
  const files = fs.readdirSync(FACTORY).filter(f => f.endsWith('.py') && !['look.py', 'measure.py', 'clips.py'].includes(f));
  for (const f of files) {
    const rel = `tools/blender/44-badger/${f}`, src = fs.readFileSync(path.join(FACTORY, f));
    assert.equal(META.scripts[rel], crypto.createHash('sha256').update(src).digest('hex'), `${rel}: made by the script as it is now (run build.py again: its header says how)`);
    assert.match(src.toString('utf8', 0, 500), new RegExp(`Made with Blender ${META.blender.replace(/\./g, '\\.')}`), `${rel}'s header names the Blender that made the file`);
  }
  assert.deepEqual(Object.keys(META.scripts).sort(), files.map(f => `tools/blender/44-badger/${f}`).sort(), 'every part of the factory is hashed');
});

test('44 badger glb: the budgets (4 MB, 30,000 triangles, three textures of 2048 px at most, 48 bones), no compression add-on', () => {
  assert.ok(GLB.length < 4 * MB, `under 4 MB (${GLB.length} bytes)`);
  assert.ok(META.triangles <= 30000, `at most 30,000 triangles (${META.triangles})`);
  assert.ok(G.images.length <= 3, `at most three textures (${G.images.length} images)`);
  for (const t of META.textures) assert.ok(t.size[0] <= 2048 && t.size[1] <= 2048, `2048 px at most (${t.size})`);
  assert.ok(META.bones.length <= 48, 'at most 48 bones');
  assert.ok(!G.extensionsUsed?.length && !G.extensionsRequired?.length, 'no extension the loader would need a decoder for');
  assert.ok(G.images.every(im => im.bufferView !== undefined && !im.uri), 'every image inside the file, nothing fetched from outside');
  assert.deepEqual(G.materials.filter(m => m.doubleSided).map(m => m.name), [], 'every material single-sided');
});

test('44 badger glb: what the brief asks of the file: one root under roll at build size, the rocket rigid, the materials accent and port, the maps, the shape keys', () => {
  const top = G.scenes[G.scene ?? 0].nodes.map(i => G.nodes[i]);
  assert.deepEqual(top.map(n => n.name), ['badger_rider'], 'one root, for 44\'s node roll');
  const root = top[0];
  assert.ok(!root.matrix && !root.translation && !root.rotation && !root.scale, 'the root at build size, on the rocket\'s axis (44 scales it by RIDER_SCALE)');
  for (const n of ['rocket', 'badger']) {
    const o = node(n); assert.ok(o.mesh !== undefined, `${n} is a mesh`); assert.ok(!o.translation && !o.rotation && !o.scale && !o.matrix, `${n} in the root's frame`);
  }
  assert.ok(node('rocket').skin === undefined, 'the rocket is one rigid node, not skinned');
  assert.deepEqual(G.meshes[node('rocket').mesh].primitives.map(p => G.materials[p.material].name).sort(), ['accent', 'hull', 'metal', 'port'], 'the rocket\'s materials; accent and port for 44 to colour');
  // `fur`, and `parts` (the eyes, the teeth, the claws: the same maps, no glow)
  assert.deepEqual(G.meshes[node('badger').mesh].primitives.map(p => G.materials[p.material].name).sort(), ['fur', 'parts']);
  // every material reads the three maps: colour, packed occlusion/roughness/metal, normal
  for (const m of G.materials) {
    const pbr = m.pbrMetallicRoughness, img = t => G.textures[t.index].source;
    assert.ok(pbr.baseColorTexture && pbr.metallicRoughnessTexture && m.normalTexture && m.occlusionTexture, `${m.name}: colour, roughness/metal, normal and the shadow map`);
    assert.equal(img(m.occlusionTexture), img(pbr.metallicRoughnessTexture), `${m.name}: the shadow packed with roughness and metal`);
    assert.equal(new Set([img(pbr.baseColorTexture), img(pbr.metallicRoughnessTexture), img(m.normalTexture)]).size, 3, `${m.name}: three images`);
  }
  assert.deepEqual(META.shapeKeys, ['blink', 'ears_back', 'grin', 'shout'], 'the brief\'s four shape keys');
  // and each moves the face a little, in the head (review 1: a doubled hook pivot moved them 15-18 cm away)
  // (over both primitives: blink moves the eyes, which are `parts`)
  const bprims = G.meshes[node('badger').mesh].primitives, names = G.meshes[node('badger').mesh].extras.targetNames;
  names.forEach((_, i) => {
    const per = bprims.map(p => ({ base: positions(p), d: morphDeltas(p.targets[i].POSITION) }));
    const d = per.flatMap(({ base, d }) => d.map(([j, v]) => [base[j], v]));
    const far = Math.max(...d.map(([, v]) => Math.hypot(...v)));
    assert.ok(d.length > 0 && far > 0.001 && far <= 0.02, `${names[i]}: moves its vertices at most 2 cm (${far.toFixed(4)})`);
    const fromHead = Math.max(...d.map(([b]) => Math.hypot(b[0], b[1] - M.HEAD_AT.UP, b[2] - M.HEAD_AT.AHEAD)));
    assert.ok(fromHead < 0.065, `${names[i]}: only the head's vertices move (the farthest ${fromHead.toFixed(3)} from HEAD_AT)`);
  });
  // the skeleton: the brief's bones (spine, neck, head, jaw, two ears, a tail of four, four legs of three with paws), the
  // badger skinned to them with at most four bones a vertex, the rocket not skinned
  assert.deepEqual(META.bones, ['arm.L', 'arm.R', 'chest', 'ear.L', 'ear.R', 'foot.L', 'foot.R', 'forearm.L', 'forearm.R', 'head', 'hips', 'jaw',
    'neck', 'paw.L', 'paw.R', 'shin.L', 'shin.R', 'spine', 'tail1', 'tail2', 'tail3', 'tail4', 'thigh.L', 'thigh.R'], 'the bones');
  assert.ok(node('badger').skin !== undefined, 'the badger is skinned');
  for (const p of G.meshes[node('badger').mesh].primitives) assert.ok(p.attributes.JOINTS_0 !== undefined && p.attributes.JOINTS_1 === undefined, 'four bones a vertex');
  // a loop's last frame meets its first: every channel's last sample is its first
  for (const a of G.animations) {
    if (!META.actions[a.name].loop) continue;
    for (const c of a.channels) {
      const sp = a.samplers[c.sampler], o = G.accessors[sp.output], k = { VEC3: 3, VEC4: 4, SCALAR: 1 }[o.type];
      const vals = floats(sp.output, k), n = G.accessors[sp.input].count, per = vals.length / n;
      if (per !== 1) {
        // the morph weights: one value per target per key, the first key's values against the last's
        const first = vals.slice(0, per).map(v => v[0]), last = vals.slice(vals.length - per).map(v => v[0]);
        assert.ok(first.every((v, i) => Math.abs(v - last[i]) < 2e-3), `${a.name}: the shape keys end where they start`);
        continue;
      }
      const first = vals[0], last = vals[n - 1], sign = c.target.path === 'rotation' && first.reduce((s, v, i) => s + v * last[i], 0) < 0 ? -1 : 1;
      assert.ok(first.every((v, i) => Math.abs(v - sign * last[i]) < 2e-3), `${a.name}: ${G.nodes[c.target.node].name} ${c.target.path} ends where it starts`);
    }
  }
  // nothing on the badger glows (the brief), but for the user's exception (26 Dec, "faint glow"): the hull at the code-built
  // rider's hull emissive (0.05, 0.05, 0.055), and `fur` through its own colour map with a factor that brings the band's
  // colour (0.95 of #b4b0a6, linear) to the code rider's band emissive (0.07, 0.07, 0.066); no other material glows
  const lin = c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4, BAND = [0xb4, 0xb0, 0xa6].map(v => lin(v / 255));
  const GLOW = { hull: [0.05, 0.05, 0.055], fur: [0.07, 0.07, 0.066] };
  for (const m of G.materials) {
    const f = m.emissiveFactor || [0, 0, 0];
    if (!GLOW[m.name]) { assert.ok(!m.emissiveTexture && !f.some(v => v > 0), `${m.name}: no emission`); continue; }
    if (m.name === 'hull') { assert.ok(!m.emissiveTexture, 'hull: a constant glow'); f.forEach((v, i) => near(v, GLOW.hull[i], 1e-4, `hull glow (${'rgb'[i]})`)); }
    else {
      assert.ok(m.emissiveTexture, 'fur: the band\'s glow needs its colour map');
      assert.equal(G.textures[m.emissiveTexture.index].source, G.textures[m.pbrMetallicRoughness.baseColorTexture.index].source, 'fur: the glow through its colour map (no fourth image)');
      f.forEach((v, i) => near(v * 0.95 * BAND[i], GLOW.fur[i], 0.001, `the band's glow (${'rgb'[i]})`));
    }
    assert.ok(!m.extensions?.KHR_materials_emissive_strength, `${m.name}: no strength over 1`);
  }
  // and badger.json says the same: the two materials, their factors, and which image each glows through
  const src = t => G.textures[t.index].source;
  assert.deepEqual(META.glow.materials, Object.fromEntries(G.materials.filter(m => (m.emissiveFactor || []).some(v => v > 0)).map(m => [m.name, {
    emissiveFactor: m.emissiveFactor.map(v => Math.round(v * 1e4) / 1e4),
    emissiveTexture: !m.emissiveTexture ? null : src(m.emissiveTexture) === src(m.pbrMetallicRoughness.baseColorTexture) ? 'colour' : `image ${src(m.emissiveTexture)}`,
  }])), 'badger.json\'s glow is the file\'s');
  assert.deepEqual(Object.keys(META.glow.materials).sort(), ['fur', 'hull'], 'badger.json names the two glowing materials');
});

test('44 badger glb: the packed map at the fur\'s texels: not metal, not glossy (review 2: one object\'s bake margin painted the rocket\'s metal onto the fur)', () => {
  const fur = G.materials.find(m => m.name === 'fur'), t = G.textures[fur.pbrMetallicRoughness.metallicRoughnessTexture.index];
  const im = G.images[t.source], v = G.bufferViews[im.bufferView];
  const { w, h, ch, px } = decodePng(bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength));
  const prim = primOf('badger', 'fur'), uv = floats(prim.attributes.TEXCOORD_0, 2), ix = indices(prim.indices);
  let metal = 0, glossy = 0, n = 0;
  for (let k = 0; k < ix.length; k += 3) {
    // each triangle's centre, the texel there (glTF's UV origin is the image's top left)
    const u = (uv[ix[k]][0] + uv[ix[k + 1]][0] + uv[ix[k + 2]][0]) / 3, vv = (uv[ix[k]][1] + uv[ix[k + 1]][1] + uv[ix[k + 2]][1]) / 3;
    const x = Math.min(w - 1, Math.max(0, Math.floor(u * w))), y = Math.min(h - 1, Math.max(0, Math.floor(vv * h))), o = (y * w + x) * ch;
    n++; if (px[o + 2] > 0.1 * 255) metal++; if (px[o + 1] < 0.1 * 255) glossy++;
  }
  assert.ok(metal / n < 0.002, `fur triangles reading metal over 0.1: ${metal} of ${n}`);
  assert.ok(glossy / n < 0.002, `fur triangles reading roughness under 0.1: ${glossy} of ${n}`);
});

test('44 badger glb: the head at HEAD_AT, the rocket\'s axis, length and nozzle at ROCKET and nozzleOf (44\'s maths)', () => {
  // the head: the head bone's joint at rest within 0.01 of HEAD_AT, at build size (its place through its parents)
  const h = restPlace('head');
  assert.ok(h, 'the head has a place');
  near(h[0], 0, 0.01, 'the head across'); near(h[1], M.HEAD_AT.UP, 0.01, 'the head up off the axis'); near(h[2], M.HEAD_AT.AHEAD, 0.01, 'the head ahead');
  // and the mesh's head there, showing over the shoulders from behind: its top is above the back's
  const pts = positions(primOf('badger', 'fur'));
  const headTop = Math.max(...pts.filter(p => Math.abs(p[2] - M.HEAD_AT.AHEAD) < 0.02 && Math.abs(p[0]) < 0.02).map(p => p[1]));
  const backTop = Math.max(...pts.filter(p => p[2] > -0.06 && p[2] < 0.06 && Math.abs(p[0]) < 0.02).map(p => p[1]));
  assert.ok(headTop > h[1] && headTop - backTop > 0.01, `the head's top ${headTop.toFixed(3)} over the back's ${backTop.toFixed(3)}`);
  // the rocket's axis: the hull turned about the root's z axis, its widest radius ROCKET.RADIUS (rivets 0.0013 on it)
  const hull = box(primOf('rocket', 'hull'));
  for (const i of [0, 1]) near((hull.min[i] + hull.max[i]) / 2, 0, 0.001, `the hull centred on the axis (${'xy'[i]})`);
  near(hull.max[0], M.ROCKET.RADIUS, 0.003, 'the hull\'s radius');
  // its length: the hull's tail at -LEN/2, the nose's tip (accent) at +LEN/2
  const accent = box(primOf('rocket', 'accent'));
  near(hull.min[2], -M.ROCKET.LEN / 2, 0.002, 'the hull\'s tail'); near(accent.max[2], M.ROCKET.LEN / 2, 0.002, 'the nose\'s tip');
  near(accent.max[2] - hull.min[2], M.ROCKET.LEN, 0.003, 'the length');
  // the nozzle's mouth: the metal's rear plane, at -TAIL; through 44's nodes (rider scaled, tilt up AXIS_H and nose up)
  // it is where nozzleOf puts the flame and the trail's start
  const metal = box(primOf('rocket', 'metal')), mouth = [0, 0, metal.min[2]];
  near(mouth[2], -M.ROCKET.TAIL, 0.002, 'the nozzle\'s mouth along the axis');
  const R0 = { pos: [0, 0, 0], T: [0, 0, 1], up: [0, 1, 0] };
  const c = Math.cos(-M.ROCKET.TILT), s = Math.sin(-M.ROCKET.TILT);   // tilt.rotation.x = -TILT, then tilt.position.y = AXIS_H, then rider.scale
  const world = [mouth[0], (mouth[1] * c - mouth[2] * s + M.ROCKET.AXIS_H) * M.RIDER_SCALE, (mouth[1] * s + mouth[2] * c) * M.RIDER_SCALE];
  const want = M.nozzleOf(R0);
  for (let i = 0; i < 3; i++) near(world[i], want[i], 0.003 * M.RIDER_SCALE, `nozzleOf (${'xyz'[i]})`);
});
