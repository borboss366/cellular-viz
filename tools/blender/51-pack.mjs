// 51 · Liquid Face: Blender's bust (tools/blender/51-bust.py writes bust.glb) packed into the file the scene loads.
//   node tools/blender/51-pack.mjs <bust.glb>
// writes experiments/assets/51/face.glb and experiments/assets/51/face.json beside it. The same input gives the same
// bytes (node, no clock, no random), so face.json carries the packed file's hash; qa/runner/test/liquid-face51.test.mjs
// checks the json against the file and both scripts' hashes against the scripts.
//
// The file (docs/scenes/51-liquid-face.md, "The file"): a standard glTF 2.0 .glb with KHR_mesh_quantization, which a
// viewer and Blender still open. 7,605,576 B from Blender, 5,430,540 B packed (stills before and after: no visible change):
//   POSITION  uint16 x3, stride 8; the node's translation and scale give the bounds (steps of 37.5 / 34.3 / 37.5 um;
//             the mesh's edges are about 10 mm, the paint film 2-20 mm)
//   NORMAL    int8 x3 normalized, stride 4
//   COLOR_0   uint8 x4 normalized: the baked light (r key softbox, g rim softbox, b occlusion), smoothed three rounds over
//             the neighbours here, as the prototype did at every load
//   indices   uint32: 135,990 vertices, too many for 16 bits
//   extras.drips   the 40 places where drips hang and the vertex each lands on (the prototype worked them out at load)
// The neighbours are not stored: as 8 int32 a vertex they would be 4.35 MB, more than the triangles. The scene works them
// out at load in slices (neighbourJob, 27-32 ms in all), exactly the prototype's.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as M from '../../experiments/51-liquid-face-math.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), REPO = path.resolve(HERE, '../..');
export const OUT = path.join(REPO, 'experiments/assets/51');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

// the quantized mesh, and the drip places worked out on it (on what the scene reads, not on Blender's floats)
export function pack(raw) {
  const m = M.readGlb(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), n = m.pos.length / 3;
  const mn = [0, 1, 2].map(k => { let v = Infinity; for (let i = 0; i < n; i++) v = Math.min(v, m.pos[i * 3 + k]); return v; });
  const mx = [0, 1, 2].map(k => { let v = -Infinity; for (let i = 0; i < n; i++) v = Math.max(v, m.pos[i * 3 + k]); return v; });
  const scale = mx.map((x, k) => (x - mn[k]) / 65535);
  const P = new Uint16Array(n * 4), N = new Int8Array(n * 4), C = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) P[i * 4 + k] = Math.round((m.pos[i * 3 + k] - mn[k]) / (mx[k] - mn[k]) * 65535);
    const x = m.nor[i * 3], y = m.nor[i * 3 + 1], z = m.nor[i * 3 + 2], l = Math.hypot(x, y, z) || 1;
    N[i * 4] = Math.round(x / l * 127); N[i * 4 + 1] = Math.round(y / l * 127); N[i * 4 + 2] = Math.round(z / l * 127);
  }
  // the light over the neighbours of Blender's own positions (the prototype's), 8-bit
  const light = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) light[i] = m.light[i] / 65535;
  const nb0 = M.neighbourJob(m.pos, m.index); nb0.step(); const L = M.smoothLight(light, nb0.result || M.neighbours(m.pos, m.index), n);
  for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) C[i * 4 + k] = Math.round(M.clamp01(L[i * 3 + k]) * 255); C[i * 4 + 3] = 255; }
  const index = m.index instanceof Uint32Array ? m.index : Uint32Array.from(m.index);
  // the file without its drips, read back as the scene reads it: the drip places come from that
  const draft = write({ P, N, C, index, n, mn, scale, drips: [] });
  const f = M.readFace(draft.buffer.slice(draft.byteOffset, draft.byteOffset + draft.length));
  const job = M.neighbourJob(f.pos, f.index); job.step();
  const nb = job.result || M.neighbours(f.pos, f.index), drips = M.dripPlaces(f.pos, f.nor, nb).map(d => [d.i, d.land]);
  return { glb: write({ P, N, C, index, n, mn, scale, drips }), n, triangles: index.length / 3, mn, mx, drips, over8: !job.result };
}

function write({ P, N, C, index, n, mn, scale, drips }) {
  const views = [[P, 8, 34962], [N, 4, 34962], [C, 0, 34962], [index, 0, 34963]], bufferViews = [], parts = [];
  let off = 0;
  for (const [data, stride, target] of views) {
    const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    bufferViews.push({ buffer: 0, byteOffset: off, byteLength: b.length, ...(stride ? { byteStride: stride } : {}), target });
    parts.push(b); off += b.length; const pad = (4 - off % 4) % 4; if (pad) { parts.push(Buffer.alloc(pad)); off += pad; }
  }
  const json = {
    asset: { version: '2.0', generator: 'cellular-viz tools/blender/51-pack.mjs' },
    extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'],
    scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ name: 'bust', mesh: 0, translation: mn, scale }],
    meshes: [{ name: 'bust', primitives: [{ attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 }, indices: 3, mode: 4 }] }],
    buffers: [{ byteLength: off }], bufferViews,
    accessors: [
      { bufferView: 0, componentType: 5123, count: n, type: 'VEC3', min: [0, 0, 0], max: [65535, 65535, 65535] },
      { bufferView: 1, componentType: 5120, normalized: true, count: n, type: 'VEC3' },
      { bufferView: 2, componentType: 5121, normalized: true, count: n, type: 'VEC4' },
      { bufferView: 3, componentType: 5125, count: index.length, type: 'SCALAR' },
    ],
    extras: { drips },
  };
  let js = Buffer.from(JSON.stringify(json)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
  const bin = Buffer.concat(parts), h = Buffer.alloc(12), chunk = (len, type) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(type, 4); return b; };
  h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
  return Buffer.concat([h, chunk(js.length, 0x4e4f534a), js, chunk(bin.length, 0x004e4942), bin]);
}

// face.json: where it came from, and what the test checks the file against
export function meta(raw, r) {
  return {
    scene: '51-liquid-face',
    source: 'MakeHuman base mesh and targets (3dobjs/base.obj, targets/), makehumancommunity/makehuman at commit a8bc2d54ff0ac92e78ff71431b1023eda42bf482',
    licence: 'CC0 1.0 (MakeHuman assets: its LICENSE.md and the header of base.obj); MakeHuman code (AGPL) is not used',
    made: 'an even average of the six young adult targets (nobody\'s likeness), eyes closed, cut to a bust on a socle and a slab, remeshed into one skin, light baked by Cycles',
    blender: '5.3.1',
    script: 'tools/blender/51-bust.py', scriptSha256: sha(fs.readFileSync(path.join(REPO, 'tools/blender/51-bust.py'))),
    packer: 'tools/blender/51-pack.mjs', packerSha256: sha(fs.readFileSync(fileURLToPath(import.meta.url))),
    blenderGlbBytes: raw.length, blenderGlbSha256: sha(raw),
    bytes: r.glb.length, sha256: sha(r.glb),
    vertices: r.n, triangles: r.triangles, positionMin: r.mn, positionMax: r.mx,
    attributes: { POSITION: 'uint16 x3, stride 8, node translation and scale', NORMAL: 'int8 x3 normalized', COLOR_0: 'uint8 x4 normalized: key, rim, occlusion (smoothed)', indices: 'uint32' },
    drips: r.drips,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const src = process.argv[2];
  if (!src) { console.error('usage: node tools/blender/51-pack.mjs <bust.glb from tools/blender/51-bust.py>'); process.exit(2); }
  const raw = fs.readFileSync(src), r = pack(raw);
  if (r.over8) console.log('note: a vertex has more than 8 edges; the drip places used the capped neighbours');
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'face.glb'), r.glb);
  fs.writeFileSync(path.join(OUT, 'face.json'), JSON.stringify(meta(raw, r), null, 1) + '\n');
  console.log(`face.glb ${r.glb.length} B (Blender's ${raw.length} B), ${r.n} vertices, ${r.triangles} triangles, ${r.drips.length} drip places`);
}
