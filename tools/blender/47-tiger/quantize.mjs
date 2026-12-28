#!/usr/bin/env node
// tools/blender/47-tiger/quantize.mjs: 47's glTF files made smaller with KHR_mesh_quantization (stage 4, #609), so the
// scene's files fit the test set's 12 MB with the leaves' variants and the vines' keys in them. glTF's own extension:
// three's GLTFLoader reads it as it is (no decoder vendored, the brief's rule on compression). What changes:
//   NORMAL, TANGENT          32-bit floats -> 16-bit normalized (a unit vector to 1/32767)
//   TEXCOORD_n in [0, 1]     -> 16-bit unsigned normalized (1/65535 of the sheet: 0.03 px of a 2048 px map)
//   WEIGHTS_0                -> 16-bit unsigned normalized, each vertex's four summing to exactly 1 again
//   morph targets            their POSITION and NORMAL offsets -> 16-bit normalized when every offset is within 1
//                            (a leaf is 1 long, the tiger's face keys move under 0.2: 1/32767 of a unit), sparse ones too.
//                            A mesh whose normal offsets reach past 1 (a leaf curling turns its normal by up to 2) has
//                            its normals and their offsets stored at half length: three normalizes the normal before
//                            it lights anything (normal_fragment_begin, the shadow's normal), so the light is the same;
//                            a strict glTF validator would say the normals are not unit length. The file's json names
//                            such meshes (extras.halfNormals).
//   animations               a channel whose value never changes keeps one key (the same value at every time: three's
//                            interpolant gives it, lossless); rotations -> 16-bit normalized (glTF 2.0's own, no
//                            extension), translations, scales and weights stay float
// What stays: POSITION (it would need the node's transform to undo), JOINTS, the indices, custom attributes (_STEM),
// the animations, the images. Every accessor is read back after and compared with the float it replaced: the largest
// error of each kind is printed (and returned), so the numbers in the pull request are this script's.
//   node tools/blender/47-tiger/quantize.mjs <in.glb> <out.glb> [<in.glb> <out.glb> ...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FLOAT = 5126, SHORT = 5122, USHORT = 5123;
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

export function readGlb(buf) {
  const jl = buf.readUInt32LE(12), json = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
  const bo = 20 + jl, bl = buf.readUInt32LE(bo);
  return { json, bin: buf.subarray(bo + 8, bo + 8 + bl) };
}
export function writeGlb(json, bin) {
  let js = Buffer.from(JSON.stringify(json), 'utf8'); const jpad = (4 - (js.length % 4)) % 4; js = Buffer.concat([js, Buffer.alloc(jpad, 0x20)]);
  const bpad = (4 - (bin.length % 4)) % 4, b = Buffer.concat([bin, Buffer.alloc(bpad)]);
  const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + js.length + 8 + b.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(b.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, jh, js, bh, b]);
}
const reader = (dv, ct) => ({ 5120: o => dv.getInt8(o), 5121: o => dv.getUint8(o), 5122: o => dv.getInt16(o, true), 5123: o => dv.getUint16(o, true), 5125: o => dv.getUint32(o, true), 5126: o => dv.getFloat32(o, true) })[ct];
const denorm = (ct, v) => (ct === 5120 ? Math.max(v / 127, -1) : ct === 5121 ? v / 255 : ct === 5122 ? Math.max(v / 32767, -1) : ct === 5123 ? v / 65535 : v);

/** an accessor's values as floats (denormalized; sparse applied): { n, c, data: Float64Array } */
export function accessorValues(G, bin, ai) {
  const a = G.accessors[ai], c = NC[a.type], out = new Float64Array(a.count * c);
  const readView = (bvI, off, ct, count, comps, dst, norm) => {
    const bv = G.bufferViews[bvI], stride = bv.byteStride || SIZE[ct] * comps, base = (bv.byteOffset || 0) + (off || 0);
    const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength), rd = reader(dv, ct);
    for (let i = 0; i < count; i++) for (let k = 0; k < comps; k++) { const v = rd(base + i * stride + k * SIZE[ct]); dst[i * comps + k] = norm ? denorm(ct, v) : v; }
  };
  if (a.bufferView !== undefined) readView(a.bufferView, a.byteOffset, a.componentType, a.count, c, out, a.normalized);
  if (a.sparse) {
    const s = a.sparse, idx = new Float64Array(s.count), val = new Float64Array(s.count * c);
    readView(s.indices.bufferView, s.indices.byteOffset, s.indices.componentType, s.count, 1, idx, false);
    readView(s.values.bufferView, s.values.byteOffset, a.componentType, s.count, c, val, a.normalized);
    for (let i = 0; i < s.count; i++) for (let k = 0; k < c; k++) out[idx[i] * c + k] = val[i * c + k];
  }
  return { n: a.count, c, data: out };
}

// the floats as 16-bit normalized ints, rows padded to 4 bytes
function pack(vals, c, signed, fix = null) {
  const stride = Math.ceil((2 * c) / 4) * 4, n = vals.length / c, buf = Buffer.alloc(stride * n);
  for (let i = 0; i < n; i++) {
    const row = Array.from({ length: c }, (_, k) => (signed ? Math.round(Math.max(-1, Math.min(1, vals[i * c + k])) * 32767) : Math.round(Math.max(0, Math.min(1, vals[i * c + k])) * 65535)));
    if (fix) fix(row);
    row.forEach((v, k) => (signed ? buf.writeInt16LE(v, i * stride + 2 * k) : buf.writeUInt16LE(v, i * stride + 2 * k)));
  }
  return { buf, stride };
}
// four weights summing to exactly 65535: the rounding's rest put on the largest
const sumFix = row => { const d = 65535 - row.reduce((a, b) => a + b, 0); const k = row.indexOf(Math.max(...row)); row[k] += d; };

/** the file quantized: → { glb: Buffer, report: { kind: { accessors, maxErr } }, before, after } */
export function quantize(buf) {
  const { json: G, bin } = readGlb(buf);
  const views = G.bufferViews.map(bv => bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength));
  const report = {};
  const note = (kind, err) => { const r = report[kind] || (report[kind] = { accessors: 0, maxErr: 0 }); r.accessors++; r.maxErr = Math.max(r.maxErr, err); };
  const done = new Set();
  const newView = (data, stride, target) => { views.push(data); G.bufferViews.push({ buffer: 0, byteOffset: 0, byteLength: data.length, ...(stride ? { byteStride: stride } : {}), ...(target ? { target } : {}) }); return G.bufferViews.length - 1; };
  const convert = (ai, kind, signed, fix = null) => {
    if (done.has(ai)) return; const a = G.accessors[ai];
    if (a.componentType !== FLOAT) return;
    const { c, data: raw } = accessorValues(G, bin, ai), k = scaled.get(ai) || 1, data = k === 1 ? raw : raw.map(v => v * k);
    let lim = 0; for (const v of data) lim = Math.max(lim, Math.abs(v));
    if (signed ? lim > 1 : data.some(v => v < 0 || v > 1)) return;   // out of the normalized range: left as it is
    done.add(ai);
    if (a.sparse) {
      const s = a.sparse, vals = new Float64Array(s.count * c), idx = new Float64Array(s.count);
      const iv = accessorIdx(G, bin, s); idx.set(iv);
      for (let i = 0; i < s.count; i++) for (let k = 0; k < c; k++) vals[i * c + k] = data[idx[i] * c + k];
      const { buf: pb } = packTight(vals, c, signed);
      s.values = { bufferView: newView(pb, 0, null), byteOffset: 0 };
      if (a.bufferView !== undefined) { const { buf: b2, stride } = pack(data, c, signed, fix); a.bufferView = newView(b2, stride, 34962); a.byteOffset = 0; }
    } else {
      const { buf: pb, stride } = pack(data, c, signed, fix);
      a.bufferView = newView(pb, stride, 34962); a.byteOffset = 0;
    }
    a.componentType = signed ? SHORT : USHORT; a.normalized = true;
    if (a.min || a.max) {   // in the accessor's own (integer) values, as GLTFLoader reads them (computeBounds)
      const q = v => (signed ? Math.round(Math.max(-1, Math.min(1, v)) * 32767) : Math.round(Math.max(0, Math.min(1, v)) * 65535));
      if (a.min) a.min = a.min.map(q); if (a.max) a.max = a.max.map(q);
    }
    pending.push([ai, kind, data]);   // read back against these floats once the file is written
  };
  const pending = [], halved = new Set();
  const halve = ai => { if (halved.has(ai)) return; halved.add(ai); scaled.set(ai, 0.5); };
  const scaled = new Map();
  for (const m of G.meshes) for (const p of m.primitives) {
    const over = (p.targets || []).some(t => t.NORMAL !== undefined && accessorValues(G, bin, t.NORMAL).data.some(v => Math.abs(v) > 1));
    if (over && p.attributes.NORMAL !== undefined) {
      halve(p.attributes.NORMAL); for (const t of p.targets) if (t.NORMAL !== undefined) halve(t.NORMAL);
      (m.extras || (m.extras = {})).halfNormals = true;
    }
  }
  for (const m of G.meshes) for (const p of m.primitives) {
    for (const [name, ai] of Object.entries(p.attributes)) {
      if (name === 'NORMAL' || name === 'TANGENT') convert(ai, name, true);
      else if (/^TEXCOORD_\d$/.test(name)) convert(ai, 'TEXCOORD', false);
      else if (name === 'WEIGHTS_0') convert(ai, 'WEIGHTS', false, sumFix);
    }
    for (const t of p.targets || []) for (const [name, ai] of Object.entries(t)) if (name === 'POSITION' || name === 'NORMAL') convert(ai, `morph ${name}`, true);
  }
  // the animations: a constant channel to one key, every rotation to 16-bit normalized
  let oneKey = null;
  const keyAt0 = () => { if (oneKey !== null) return oneKey; const b = Buffer.alloc(4); b.writeFloatLE(0, 0); G.accessors.push({ bufferView: newView(b, 0, null), componentType: FLOAT, count: 1, type: 'SCALAR', min: [0], max: [0] }); return (oneKey = G.accessors.length - 1); };
  const animDone = new Map();
  for (const an of G.animations || []) for (const ch of an.channels) {
    const sm = an.samplers[ch.sampler], key = sm.output;
    if (animDone.has(key)) { Object.assign(sm, animDone.get(key)); continue; }
    const a = G.accessors[key], path = ch.target.path;
    if (a.componentType !== FLOAT || G.accessors[sm.input].count === 1) { animDone.set(key, { input: sm.input, output: key }); continue; }   // done before
    const { c, data } = accessorValues(G, bin, key);
    const per = path === 'weights' ? data.length / G.accessors[sm.input].count : c;   // weights: one row of every target a key
    let flat = sm.interpolation !== 'CUBICSPLINE';
    for (let i = per; flat && i < data.length; i++) if (data[i] !== data[i % per]) flat = false;
    let vals = data, input = sm.input;
    if (flat) { vals = data.slice(0, per); input = keyAt0(); }
    const out = { input, output: key };
    if (path === 'rotation') {
      const { buf: pb } = packTight(vals, 4, true);
      const n = vals.length / 4; G.accessors[key] = { bufferView: newView(pb, 0, null), componentType: SHORT, normalized: true, count: n, type: 'VEC4' };
      pending.push([key, 'animation rotation', vals]);
    } else if (flat) {
      const b = Buffer.alloc(4 * vals.length); vals.forEach((v, i) => b.writeFloatLE(v, 4 * i));
      G.accessors[key] = { bufferView: newView(b, 0, null), componentType: FLOAT, count: path === 'weights' ? per : 1, type: a.type,
        ...(a.min ? { min: Array.from(vals.slice(0, NC[a.type])), max: Array.from(vals.slice(0, NC[a.type])) } : {}) };
    }
    if (flat) note(`animation one key (${path})`, 0);
    sm.input = out.input; animDone.set(key, out);
  }
  G.extensionsUsed = [...new Set([...(G.extensionsUsed || []), 'KHR_mesh_quantization'])];
  G.extensionsRequired = [...new Set([...(G.extensionsRequired || []), 'KHR_mesh_quantization'])];
  // the binary again, only the views still used, each on a 4-byte boundary
  const used = new Set();
  for (const a of G.accessors) { if (a.bufferView !== undefined) used.add(a.bufferView); if (a.sparse) { used.add(a.sparse.indices.bufferView); used.add(a.sparse.values.bufferView); } }
  for (const im of G.images || []) if (im.bufferView !== undefined) used.add(im.bufferView);
  const order = [...used].sort((x, y) => x - y), remap = new Map(), parts = []; let off = 0;
  const NV = order.map((vi, k) => {
    remap.set(vi, k); const d = views[vi], pad = (4 - (off % 4)) % 4;
    if (pad) { parts.push(Buffer.alloc(pad)); off += pad; }
    const bv = { ...G.bufferViews[vi], byteOffset: off, byteLength: d.length }; parts.push(d); off += d.length; return bv;
  });
  G.bufferViews = NV; G.buffers = [{ byteLength: off }];
  for (const a of G.accessors) { if (a.bufferView !== undefined) a.bufferView = remap.get(a.bufferView); if (a.sparse) { a.sparse.indices.bufferView = remap.get(a.sparse.indices.bufferView); a.sparse.values.bufferView = remap.get(a.sparse.values.bufferView); } }
  for (const im of G.images || []) if (im.bufferView !== undefined) im.bufferView = remap.get(im.bufferView);
  const outBin = Buffer.concat(parts), glb = writeGlb(G, outBin);
  // the read back: every converted accessor against the floats it replaced
  const R = readGlb(glb);
  for (const [ai, kind, data] of pending) {
    const { data: q } = accessorValues(R.json, R.bin, ai); let e = 0;
    for (let i = 0; i < data.length; i++) e = Math.max(e, Math.abs(q[i] - data[i]));
    note(kind, e);
  }
  return { glb, report, before: buf.length, after: glb.length };
}
function accessorIdx(G, bin, s) {
  const bv = G.bufferViews[s.indices.bufferView], dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength), rd = reader(dv, s.indices.componentType);
  const base = (bv.byteOffset || 0) + (s.indices.byteOffset || 0), sz = SIZE[s.indices.componentType];
  return Array.from({ length: s.count }, (_, i) => rd(base + i * sz));
}
// sparse values: tightly packed (no row padding: a sparse view has no stride), each row 2c bytes; c 3 gives 6-byte rows
function packTight(vals, c, signed) {
  const n = vals.length / c, buf = Buffer.alloc(2 * c * n);
  for (let i = 0; i < n * c; i++) signed ? buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, vals[i])) * 32767), 2 * i) : buf.writeUInt16LE(Math.round(Math.max(0, Math.min(1, vals[i])) * 65535), 2 * i);
  return { buf };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  if (!a.length || a.length % 2) { console.error('usage: quantize.mjs <in.glb> <out.glb> [...]'); process.exit(2); }
  for (let i = 0; i < a.length; i += 2) {
    const r = quantize(fs.readFileSync(a[i]));
    fs.writeFileSync(a[i + 1], r.glb);
    console.log(`${path.basename(a[i])}: ${r.before} -> ${r.after} bytes (${(100 * (1 - r.after / r.before)).toFixed(1)} % less); the largest error read back: ` +
      Object.entries(r.report).map(([k, v]) => `${k} ${v.maxErr.toExponential(2)} (${v.accessors})`).join(', '));
  }
}
