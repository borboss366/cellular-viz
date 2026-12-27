// 44's Blender rider (experiments/assets/44/badger.glb, #609) as three's GLTFLoader gives it in node: the real file with
// its images, textures and samplers left out (node has no image decoder), everything else (the skin, the shape keys,
// the actions) as the browser gets it. Shared by skate44.test.mjs and frozen-three.test.mjs (its rider-glb case).
import fs from 'node:fs';

export async function parseRiderGltf() {
  const { GLTFLoader } = await import('../../../experiments/vendor/GLTFLoader.js');
  const b = fs.readFileSync(new URL('../../../experiments/assets/44/badger.glb', import.meta.url)), jl = b.readUInt32LE(12), J = JSON.parse(b.toString('utf8', 20, 20 + jl));
  delete J.images; delete J.textures; delete J.samplers;
  for (const m of J.materials) { const p = m.pbrMetallicRoughness || {}; delete p.baseColorTexture; delete p.metallicRoughnessTexture; delete m.normalTexture; delete m.occlusionTexture; delete m.emissiveTexture; }
  let js = Buffer.from(JSON.stringify(J)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
  const out = Buffer.concat([Buffer.alloc(20), js, b.subarray(20 + jl)]);
  out.write('glTF', 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8); out.writeUInt32LE(js.length, 12); out.write('JSON', 16);
  return new Promise((r, j) => new GLTFLoader().parse(out.buffer.slice(out.byteOffset, out.byteOffset + out.length), '', r, j));
}
