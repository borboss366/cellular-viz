// 47 · stage 3: does a paw on the ground slide? (#609, the brief's section 2: "A paw on the ground does not slide:
// test it on the file's own skeleton at 90, 120 and 174 bpm".)
//   node tools/blender/47-tiger/paws.mjs [path/to/tiger.glb]      (default out/47-tiger/model/tiger.glb)
// Reads the file's own skeleton and animations (its nodes, its samplers, glTF's own rules: linear translation and
// scale, spherical rotation, as three's mixer plays them) with no three.js, and plays the walks the way the scene
// will (stage 4): the stride's phase integrated by 47's gaitStep at 60 frames a second, the clip's time set from the
// phase (4 beats = 4 s of the file), the body carried on by the ground the gait covers (gaitStep's dx). A paw is on
// the ground when 47's pawOf says so. For each paw and each time it stands, the largest distance it moves from where
// it landed (body units, in the world) and the largest turn (degrees).
// Runs: walk and prowl at 90, 120 and 174 bpm; walk_flat at 120; a stop at 120 bpm (go from 1 to 0 over two beats,
// walk and walk_flat mixed by go at the same phase, as the scene will), and the start again; shake_off standing, its
// clip played through, every paw on the ground. Each stance also gives its height off the ground at most (the
// ground is y 0), and the stop the paws' height while go is 0 (walk_flat's lowered paw).
// Also the mouth's parts as the file holds them (mouthOf: their size and place in the head's frame from tiger.json,
// the bones they hang on, how far each face key moves them) and how many of the coat's loose parts move rigidly.
// Writes tools/blender/47-tiger/paws.json (committed: the file lives on the side branch); the node test
// qa/runner/test/tiger47-stage3.test.mjs checks it against 47's maths, and against the file when it is here.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { GAIT, LEGS, pawOf, gaitCreate, gaitStep } from '../../../experiments/47-tiger-leaves-math.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');
// body units and degrees: 0.005 units is under a pixel at 960x540 (140 px a unit x 1.35); a paw turned 1.5 degrees
// moves its toes (PAW_LEN from its joint) by 0.0045 units, the same pixel. At 174 bpm a 60 Hz frame falls inside the
// file's frame (24 a beat) on which a paw lifts, and the paw has begun to turn on it: 0.96 degrees, the largest
export const PAW_LEN = 0.17;
export const TOL = { slide: 0.005, turn: Math.round(0.0045 / PAW_LEN * 180 / Math.PI * 10) / 10 };
export const FPS = 60;
export const RUNS = [
  ...[90, 120, 174].map(bpm => ({ action: 'walk', bpm, go: 'walk' })),
  ...[90, 120, 174].map(bpm => ({ action: 'prowl', bpm, go: 'walk' })),
  { action: 'walk_flat', bpm: 120, go: 'walk' },
  { action: 'walk+walk_flat', bpm: 120, go: 'stop' },
  { action: 'shake_off', bpm: 120, go: 'stand' },   // standing: every paw on the ground throughout (review 1 of #683)
];
// go over the run's beats: 'walk' 1 throughout (two strides); 'stop' 1 for a stride, down to 0 over two beats, still
// for two beats, up to 1 over two beats, and a stride
export function goAt(kind, beat) {
  if (kind === 'walk') return 1;
  const s = t => t * t * (3 - 2 * t), c = x => Math.max(0, Math.min(1, x));
  if (beat < 4) return 1; if (beat < 6) return 1 - s(c((beat - 4) / 2)); if (beat < 8) return 0;
  if (beat < 10) return s(c((beat - 8) / 2)); return 1;
}
export const runBeats = kind => ({ walk: 8, stop: 14, stand: 2 })[kind];

// every buffer view inside the binary and every accessor, its sparse indices and values included, inside its view:
// what three's GLTFLoader needs to make its typed arrays (export.py's repack once dropped the sparse shape keys' views:
// three refused the file while this reader, which reads only the animations, did not notice; 28 Dec). → the faults
const COMP = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const ITEMS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
export function glbFaults(gj, binLength) {
  const faults = [], views = gj.bufferViews || [];
  views.forEach((bv, i) => { if ((bv.byteOffset || 0) + bv.byteLength > binLength) faults.push(`bufferView ${i} past the binary`); });
  const fits = (what, vi, off, bytes) => {
    const bv = views[vi];
    if (!bv) faults.push(`${what}: no bufferView ${vi}`);
    else if (off + bytes > bv.byteLength) faults.push(`${what}: ${off + bytes} bytes in a view of ${bv.byteLength}`);
  };
  (gj.accessors || []).forEach((a, i) => {
    const el = COMP[a.componentType] * ITEMS[a.type];
    if (a.bufferView !== undefined) {
      const stride = views[a.bufferView] && views[a.bufferView].byteStride || el;
      fits(`accessor ${i}`, a.bufferView, a.byteOffset || 0, a.count ? (a.count - 1) * stride + el : 0);
    }
    if (a.sparse) {
      const { count, indices, values } = a.sparse;
      fits(`accessor ${i} sparse indices`, indices.bufferView, indices.byteOffset || 0, count * COMP[indices.componentType]);
      fits(`accessor ${i} sparse values`, values.bufferView, values.byteOffset || 0, count * el);
    }
  });
  (gj.images || []).forEach((im, i) => { if (im.bufferView !== undefined && !views[im.bufferView]) faults.push(`image ${i}: no bufferView`); });
  return faults;
}

export function readGlb(file) {
  const data = fs.readFileSync(file);
  const jlen = data.readUInt32LE(12), gj = JSON.parse(data.subarray(20, 20 + jlen).toString());
  const blen = data.readUInt32LE(20 + jlen), bin = data.subarray(28 + jlen, 28 + jlen + blen);
  const faults = glbFaults(gj, blen);
  if (faults.length) throw new Error(`${file}: ${faults.slice(0, 3).join('; ')}${faults.length > 3 ? ` and ${faults.length - 3} more` : ''}`);
  // an accessor's values as numbers (floats; integers as they are, or normalized when the accessor says so: to 0..1,
  // signed to -1..1), its sparse entries applied; a view's byteStride honoured (stage 4's quantized files pad rows)
  const TYPED = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
  const norm = (ct, x) => Math.max(x / NORM[ct], -1);
  const acc = i => {
    const a = gj.accessors[i], T = TYPED[a.componentType];
    if (!T) throw new Error(`accessor ${i}: component type ${a.componentType}`);
    const n = ITEMS[a.type];
    const read = (vi, byteOffset, count, K = T, per = 1) => {
      const bv = gj.bufferViews[vi], off = (bv.byteOffset || 0) + (byteOffset || 0), row = per * K.BYTES_PER_ELEMENT, stride = bv.byteStride || row;
      if (stride === row) return new K(bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + count * K.BYTES_PER_ELEMENT));
      const out = new K(count), rows = count / per;
      for (let r = 0; r < rows; r++) out.set(new K(bin.buffer.slice(bin.byteOffset + off + r * stride, bin.byteOffset + off + r * stride + row)), r * per);
      return out;
    };
    let v = a.bufferView === undefined ? new T(a.count * n) : read(a.bufferView, a.byteOffset, a.count * n, T, n);
    if (a.normalized || a.sparse) v = Float32Array.from(v, x => (a.normalized ? norm(a.componentType, x) : x));
    if (a.sparse) {
      const { count, indices, values } = a.sparse;
      const at = read(indices.bufferView, indices.byteOffset, count, TYPED[indices.componentType]);
      const val = read(values.bufferView, values.byteOffset, count * n);
      for (let k = 0; k < count; k++) for (let c = 0; c < n; c++) v[at[k] * n + c] = a.normalized ? norm(a.componentType, val[k * n + c]) : val[k * n + c];
    }
    return { n, count: a.count, v };
  };
  return { gj, acc, sha256: crypto.createHash('sha256').update(data).digest('hex'), bytes: data.length };
}

// ---- glTF maths: quaternions [x, y, z, w], matrices column-major
const slerp = (a, b, t) => {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], s = 1;
  if (d < 0) { d = -d; s = -1; }
  let k0, k1;
  if (d > 0.9995) { k0 = 1 - t; k1 = t; } else { const th = Math.acos(d), sn = Math.sin(th); k0 = Math.sin((1 - t) * th) / sn; k1 = Math.sin(t * th) / sn; }
  const q = [0, 1, 2, 3].map(i => k0 * a[i] + s * k1 * b[i]), m = Math.hypot(...q);
  return q.map(x => x / m);
};
const lerp = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
function compose(t, r, s) {
  const [x, y, z, w] = r, x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  return [(1 - (yy + zz)) * s[0], (xy + wz) * s[0], (xz - wy) * s[0], 0, (xy - wz) * s[1], (1 - (xx + zz)) * s[1], (yz + wx) * s[1], 0,
    (xz + wy) * s[2], (yz - wx) * s[2], (1 - (xx + yy)) * s[2], 0, t[0], t[1], t[2], 1];
}
function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let v = 0; for (let k = 0; k < 4; k++) v += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = v; }
  return o;
}
// the turn between two matrices' rotations, in degrees (their columns normalised)
function turnDeg(a, b) {
  const col = (m, c) => { const v = [m[c * 4], m[c * 4 + 1], m[c * 4 + 2]], l = Math.hypot(...v); return v.map(x => x / l); };
  let tr = 0; for (let c = 0; c < 3; c++) { const u = col(a, c), v = col(b, c); tr += u[0] * v[0] + u[1] * v[1] + u[2] * v[2]; }
  return Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2))) * 180 / Math.PI;
}

// one animation's channels sampled at time t: {node: {translation, rotation, scale}}
function sampleAnim(G, an, t) {
  const out = {};
  for (const ch of an.channels) {
    const sm = an.samplers[ch.sampler], inp = G.acc(sm.input), outp = G.acc(sm.output);
    if (ch.target.path === 'weights') continue;
    const T = inp.v, n = outp.n, tt = Math.max(T[0], Math.min(T[T.length - 1], t));
    let i = 0; while (i < T.length - 2 && T[i + 1] <= tt) i++;
    const f = T[i + 1] > T[i] ? (tt - T[i]) / (T[i + 1] - T[i]) : 0;
    const a = Array.from(outp.v.subarray(i * n, i * n + n)), b = T.length > 1 ? Array.from(outp.v.subarray((i + 1) * n, (i + 1) * n + n)) : a;   // one key: the same at every time (quantize.mjs)
    const v = sm.interpolation === 'STEP' ? a : ch.target.path === 'rotation' ? slerp(a, b, f) : lerp(a, b, f);
    (out[ch.target.node] ||= {})[ch.target.path] = v;
  }
  return out;
}
// the world matrices of the named nodes, with the animations' samples mixed by weight (as three's mixer: a
// property's values mixed in turn, rotations by slerp)
export function worldOf(G, mixes, names) {
  const nodes = G.gj.nodes, parent = {};
  nodes.forEach((n, i) => (n.children || []).forEach(c => { parent[c] = i; }));
  const samples = mixes.map(([an, t, w]) => [sampleAnim(G, an, t), w]);
  const local = i => {
    const n = nodes[i];
    let tr = n.translation || [0, 0, 0], ro = n.rotation || [0, 0, 0, 1], sc = n.scale || [1, 1, 1];
    let acc = 0, mt = null, mr = null, ms = null;
    for (const [s, w] of samples) {
      const c = s[i]; if (!c || w <= 0) continue;
      const k = w / (acc + w);
      mt = c.translation ? (mt ? lerp(mt, c.translation, k) : c.translation) : mt;
      mr = c.rotation ? (mr ? slerp(mr, c.rotation, k) : c.rotation) : mr;
      ms = c.scale ? (ms ? lerp(ms, c.scale, k) : c.scale) : ms;
      acc += w;
    }
    return compose(mt || tr, mr || ro, ms || sc);
  };
  const memo = {};
  const world = i => memo[i] ||= (parent[i] === undefined ? local(i) : mul(world(parent[i]), local(i)));
  const idx = Object.fromEntries(nodes.map((n, i) => [n.name, i]));
  return Object.fromEntries(names.map(nm => [nm, world(idx[nm])]));
}

// one run: → for each paw, its stances [first frame, last frame, slide, turn, height off the ground at most], and the
// paws' height at most while go is 0 (the lifted paw lowered by walk_flat; null when go never is)
export function play(G, run) {
  const anims = Object.fromEntries(G.gj.animations.map(a => [a.name, a]));
  const beatsOf = name => Math.max(...anims[name].samplers.map(sm => { const T = G.acc(sm.input).v; return T[T.length - 1]; }));
  const g = gaitCreate(0), bps = run.bpm / 60, dt = 1 / FPS, beats = runBeats(run.go), stand = run.go === 'stand';
  const paws = LEGS.map(L => `${L.name}_paw`);
  const stances = Object.fromEntries(LEGS.map(L => [L.name, []]));
  const open = {}, row = o => [o.f0, o.f1, +o.slide.toFixed(6), +o.turn.toFixed(4), +o.y.toFixed(6)];
  let stillY = null;
  for (let f = 0, beat = 0; beat <= beats + 1e-9; f++) {
    const go = stand ? 0 : goAt(run.go, beat);
    if (f > 0) { if (!stand) gaitStep(g, dt, bps, go); beat += dt * bps; }
    const ph = ((g.ph % 1) + 1) % 1;
    const mixes = stand ? [[anims[run.action], Math.min(beat, beatsOf(run.action)), 1]]
      : run.action === 'walk+walk_flat'
        ? [[anims.walk_flat, ph * beatsOf('walk_flat'), 1 - go], [anims.walk, ph * beatsOf('walk'), go]]
        : [[anims[run.action], ph * beatsOf(run.action), 1]];
    const W = worldOf(G, mixes, paws);
    LEGS.forEach((L, i) => {
      const m = W[paws[i]], p = [m[12] + g.x, m[13], m[14]], down = stand || pawOf(g.ph + L.off).down;
      if (!stand && go === 0) stillY = Math.max(stillY ?? 0, Math.abs(p[1]));
      const o = open[L.name];
      if (down && !o) open[L.name] = { f0: f, p0: p, m0: m, slide: 0, turn: 0, y: Math.abs(p[1]), f1: f };
      else if (down) {
        o.slide = Math.max(o.slide, Math.hypot(p[0] - o.p0[0], p[1] - o.p0[1], p[2] - o.p0[2])); o.turn = Math.max(o.turn, turnDeg(o.m0, m));
        o.y = Math.max(o.y, Math.abs(p[1])); o.f1 = f;
      }
      else if (o) { stances[L.name].push(row(o)); delete open[L.name]; }
    });
  }
  for (const [n, o] of Object.entries(open)) stances[n].push(row(o));
  return { stances, stillY: stillY === null ? null : +stillY.toFixed(6) };
}

// the file's loose parts in one primitive (vertices joined by its triangles, and by sharing a place: the exporter
// splits a vertex at a hard edge) → arrays of vertex numbers
function looseParts(pos, idx) {
  const n = pos.length / 3, up = Int32Array.from({ length: n }, (_, i) => i);
  const root = i => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  const join = (a, b) => { a = root(a); b = root(b); if (a !== b) up[a] = b; };
  for (let t = 0; t < idx.length; t += 3) { join(idx[t], idx[t + 1]); join(idx[t], idx[t + 2]); }
  const at = new Map();
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos[3 * i] * 1e5)},${Math.round(pos[3 * i + 1] * 1e5)},${Math.round(pos[3 * i + 2] * 1e5)}`;
    if (at.has(k)) join(i, at.get(k)); else at.set(k, i);
  }
  const parts = new Map();
  for (let i = 0; i < n; i++) { const r = root(i); if (!parts.has(r)) parts.set(r, []); parts.get(r).push(i); }
  return [...parts.values()];
}
// the mouth's parts read from the file (review 1 of #683): for each part of the cavity, the tongue and the teeth, its
// extent along the head's f, u and s (head units, tiger.json's `mouth` frame), how it sits against the lips' plane, the
// bones it hangs on and whether it hangs on one bone wholly; and of the coat's loose parts (tufts, eyes, claws: all
// but the body), how many move rigidly (every vertex with the same bones and weights)
export function mouthOf(G, M) {
  const names = G.gj.nodes.map(n => n.name), joints = G.gj.skins[0].joints.map(j => names[j]);
  const at = (v, i) => [v[3 * i] - M.origin[0], v[3 * i + 1] - M.origin[1], v[3 * i + 2] - M.origin[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const r5 = x => +x.toFixed(5), out = { lips: M.lips }, keyNames = G.gj.meshes[0].extras?.targetNames || [];
  // how far each face key moves a part at most (its morph target's largest offset), review 2 of #683: the mouth's
  // parts move only with the head and the jaw, and snarl lifts the upper lip only (the jaw's side stays)
  out.keys = Object.fromEntries(keyNames.map(k => [k, {}]));
  const keyMove = (prim, which, key) => {
    const ti = keyNames.indexOf(key), d = G.acc(prim.targets[ti].POSITION).v;
    let m = 0; for (const i of which) m = Math.max(m, Math.hypot(d[3 * i], d[3 * i + 1], d[3 * i + 2]));
    return r5(m);
  };
  for (const prim of G.gj.meshes[0].primitives) {
    const mat = G.gj.materials[prim.material].name;
    const pos = G.acc(prim.attributes.POSITION).v, J = G.acc(prim.attributes.JOINTS_0).v, W = G.acc(prim.attributes.WEIGHTS_0).v;
    const all = Array.from({ length: pos.length / 3 }, (_, i) => i), jaw = joints.indexOf('jaw');
    if (mat === 'tiger') {
      const jawSide = all.filter(i => [0, 1, 2, 3].some(c => J[4 * i + c] === jaw && W[4 * i + c] > 1e-3));   // any of the jaw's weight, as bonesOf reads a bone (review 3 of #683)
      const side = new Set(jawSide), upper = all.filter(i => !side.has(i));
      for (const k of keyNames) { out.keys[k].jawSide = keyMove(prim, jawSide, k); out.keys[k].coat = keyMove(prim, upper, k); }
    } else for (const k of keyNames) out.keys[k][mat.replace('tiger_', '')] = keyMove(prim, all, k);
    const parts = looseParts(pos, G.acc(prim.indices).v);
    const bonesOf = i => [0, 1, 2, 3].filter(c => W[4 * i + c] > 1e-3).map(c => `${joints[J[4 * i + c]]}:${W[4 * i + c].toFixed(3)}`).sort().join(' ');
    if (mat === 'tiger') {
      const body = parts.reduce((a, b) => (b.length > a.length ? b : a));
      const loose = parts.filter(p => p !== body);
      out.coat = { parts: loose.length, rigid: loose.filter(p => p.every(i => bonesOf(i) === bonesOf(p[0]))).length };
      continue;
    }
    out[mat.replace('tiger_', '')] = parts.map(p => {
      const fus = p.map(i => { const d = at(pos, i); return [dot(d, M.f) / M.HB, dot(d, M.u) / M.HB, dot(d, M.s) / M.HB]; });
      const ext = k => [r5(Math.min(...fus.map(x => x[k]))), r5(Math.max(...fus.map(x => x[k])))];
      const bones = [...new Set(p.flatMap(i => [0, 1, 2, 3].filter(c => W[4 * i + c] > 1e-3).map(c => joints[J[4 * i + c]])))].sort();
      return { vertices: p.length, f: ext(0), u: ext(1), s: ext(2), uMean: r5(fus.reduce((a, x) => a + x[1], 0) / fus.length),
        bones, whole: p.every(i => Math.max(W[4 * i], W[4 * i + 1], W[4 * i + 2], W[4 * i + 3]) > 0.999) };
    }).sort((a, b) => a.s[0] - b.s[0] || a.u[0] - b.u[0]);
  }
  return out;
}

export function measure(file) {
  const G = readGlb(file);
  const names = G.gj.nodes.map(n => n.name);
  const animations = Object.fromEntries(G.gj.animations.map(a => {
    // the longest input (a quantized file's constant channels hold one key)
    const T = a.samplers.map(sm => G.acc(sm.input).v).reduce((x, y) => (y.length > x.length ? y : x));
    return [a.name, { seconds: +T[T.length - 1].toFixed(4), samples: T.length,
      nodes: [...new Set(a.channels.filter(c => c.target.path !== 'weights').map(c => names[c.target.node]))].sort(),
      weights: a.channels.some(c => c.target.path === 'weights') }];
  }));
  return { file: { sha256: G.sha256, bytes: G.bytes }, fps: FPS, tol: TOL,
    bones: G.gj.skins[0].joints.map(j => names[j]),
    shapeKeys: G.gj.meshes[0].extras?.targetNames || [], animations,
    runs: RUNS.map(r => ({ ...r, ...play(G, r) })),
    mouth: mouthOf(G, JSON.parse(fs.readFileSync(path.join(path.dirname(file), 'tiger.json'), 'utf8')).mouth), belly: bellyOf(G), whiskers: whiskersOf(G) };
}

// the whiskers (#682): their node's parent in the file (three skins no lines: they ride the head's joint) and their
// primitives' modes and segments
export function whiskersOf(G) {
  const i = G.gj.nodes.findIndex(n => n.name === 'tiger_whiskers'); if (i < 0) return null;
  const parent = G.gj.nodes.find(n => (n.children || []).includes(i)), prims = G.gj.meshes[G.gj.nodes[i].mesh].primitives;
  return { parent: parent ? parent.name : null, skinned: 'skin' in G.gj.nodes[i], modes: prims.map(p => p.mode ?? 4),
    segments: prims.reduce((a, p) => a + G.gj.accessors[p.indices].count / 2, 0) };
}

// the belly bone's weights as the file holds them (#682, review 1 of #718): how many vertices take it, its largest
// weight, where they lie (x ahead and z up, Blender's axes: the file's x and y) and on which materials
export function bellyOf(G) {
  const names = G.gj.nodes.map(n => n.name), bi = G.gj.skins[0].joints.map(j => names[j]).indexOf('belly');
  const out = { vertices: 0, max: 0, xMin: Infinity, xMax: -Infinity, zMax: -Infinity, materials: [] };
  if (bi < 0) return null;
  const r5 = x => +x.toFixed(5), mats = new Set();
  for (const prim of G.gj.meshes[0].primitives) {
    const pos = G.acc(prim.attributes.POSITION).v, J = G.acc(prim.attributes.JOINTS_0).v, W = G.acc(prim.attributes.WEIGHTS_0).v;
    for (let i = 0; i < pos.length / 3; i++) for (let c = 0; c < 4; c++) if (J[4 * i + c] === bi && W[4 * i + c] > 1e-3) {
      out.vertices++; out.max = Math.max(out.max, W[4 * i + c]); mats.add(G.gj.materials[prim.material].name);
      out.xMin = Math.min(out.xMin, pos[3 * i]); out.xMax = Math.max(out.xMax, pos[3 * i]); out.zMax = Math.max(out.zMax, pos[3 * i + 1]);
    }
  }
  // breathe's scale on the belly, each of the bone's own axes' least and most (the exporter keeps Blender's bone axes:
  // x ahead, y down along the bone, z to the side)
  const br = G.gj.animations.find(a => a.name === 'breathe'), node = names.indexOf('belly');
  const ch = br && br.channels.find(c => c.target.node === node && c.target.path === 'scale');
  let breathe = null;
  if (ch) { const v = G.acc(br.samplers[ch.sampler].output).v; breathe = [0, 1, 2].map(k => { let lo = Infinity, hi = -Infinity; for (let i = k; i < v.length; i += 3) { lo = Math.min(lo, v[i]); hi = Math.max(hi, v[i]); } return [r5(lo), r5(hi)]; }); }
  return { ...out, max: r5(out.max), xMin: r5(out.xMin), xMax: r5(out.xMax), zMax: r5(out.zMax), materials: [...mats].sort(), breathe };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] || path.join(REPO, 'out/47-tiger/model/tiger.glb');
  const res = measure(file);
  for (const r of res.runs) {
    const all = Object.values(r.stances).flat();
    console.log(`paws, ${r.action} at ${r.bpm} bpm (${r.go}): ${all.length} stances, slide at most ${Math.max(...all.map(s => s[2])).toFixed(5)} units, turn at most ${Math.max(...all.map(s => s[3])).toFixed(3)} degrees, off the ground at most ${Math.max(...all.map(s => s[4])).toFixed(5)}${r.stillY === null ? '' : `; at go 0 the paws ${r.stillY.toFixed(5)} off the ground at most`}`);
  }
  const m = res.mouth, ext = x => (x[1] - x[0]).toFixed(3);
  console.log(`mouth: the lips' plane at u ${m.lips}; the cavity ${m.cavity.map(p => `f ${ext(p.f)} u ${ext(p.u)} s ${ext(p.s)} on ${p.bones}`).join('; ')}`);
  console.log(`mouth: the tongue ${m.tongue.map(p => `f ${ext(p.f)} u ${ext(p.u)} s ${ext(p.s)}, top at u ${p.u[1]}, on ${p.bones}${p.whole ? ' wholly' : ''}`).join('; ')}`);
  console.log(`mouth: the teeth ${m.teeth.map(p => `u ${p.u[0]}..${p.u[1]} (mean ${p.uMean}) on ${p.bones}${p.whole ? ' wholly' : ''}`).join('; ')}`);
  console.log(`coat: ${m.coat.rigid} of ${m.coat.parts} loose parts move rigidly`);
  console.log(`face keys, the most each moves: ${Object.entries(m.keys).map(([k, v]) => `${k} ${Object.entries(v).map(([p, x]) => `${p} ${x}`).join(' ')}`).join('; ')}`);
  fs.writeFileSync(path.join(HERE, 'paws.json'), JSON.stringify(res) + '\n');
  console.log('paws: tools/blender/47-tiger/paws.json');
}
