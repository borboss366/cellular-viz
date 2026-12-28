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
// walk and walk_flat mixed by go at the same phase, as the scene will), and the start again.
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
];
// go over the run's beats: 'walk' 1 throughout (two strides); 'stop' 1 for a stride, down to 0 over two beats, still
// for two beats, up to 1 over two beats, and a stride
export function goAt(kind, beat) {
  if (kind === 'walk') return 1;
  const s = t => t * t * (3 - 2 * t), c = x => Math.max(0, Math.min(1, x));
  if (beat < 4) return 1; if (beat < 6) return 1 - s(c((beat - 4) / 2)); if (beat < 8) return 0;
  if (beat < 10) return s(c((beat - 8) / 2)); return 1;
}
export const runBeats = kind => (kind === 'walk' ? 8 : 14);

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
  const acc = i => {
    const a = gj.accessors[i], bv = gj.bufferViews[a.bufferView];
    if (a.componentType !== 5126) throw new Error(`accessor ${i}: not float`);
    const n = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type];
    const off = (bv.byteOffset || 0) + (a.byteOffset || 0);
    const buf = bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + a.count * n * 4);
    return { n, count: a.count, v: new Float32Array(buf) };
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
    const a = Array.from(outp.v.subarray(i * n, i * n + n)), b = Array.from(outp.v.subarray((i + 1) * n, (i + 1) * n + n));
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

// one run: → for each paw, its stances [first frame, last frame, slide, turn]
export function play(G, run) {
  const anims = Object.fromEntries(G.gj.animations.map(a => [a.name, a]));
  const beatsOf = name => { const T = G.acc(anims[name].samplers[0].input).v; return T[T.length - 1]; };
  const g = gaitCreate(0), bps = run.bpm / 60, dt = 1 / FPS, beats = runBeats(run.go);
  const paws = LEGS.map(L => `${L.name}_paw`);
  const stances = Object.fromEntries(LEGS.map(L => [L.name, []]));
  const open = {};
  for (let f = 0, beat = 0; beat <= beats + 1e-9; f++) {
    const go = goAt(run.go, beat);
    if (f > 0) { gaitStep(g, dt, bps, go); beat += dt * bps; }
    const ph = ((g.ph % 1) + 1) % 1;
    const mixes = run.action === 'walk+walk_flat'
      ? [[anims.walk_flat, ph * beatsOf('walk_flat'), 1 - go], [anims.walk, ph * beatsOf('walk'), go]]
      : [[anims[run.action], ph * beatsOf(run.action), 1]];
    const W = worldOf(G, mixes, paws);
    LEGS.forEach((L, i) => {
      const m = W[paws[i]], p = [m[12] + g.x, m[13], m[14]], down = pawOf(g.ph + L.off).down;
      const o = open[L.name];
      if (down && !o) open[L.name] = { f0: f, p0: p, m0: m, slide: 0, turn: 0, f1: f };
      else if (down) { o.slide = Math.max(o.slide, Math.hypot(p[0] - o.p0[0], p[1] - o.p0[1], p[2] - o.p0[2])); o.turn = Math.max(o.turn, turnDeg(o.m0, m)); o.f1 = f; }
      else if (o) { stances[L.name].push([o.f0, o.f1, +o.slide.toFixed(6), +o.turn.toFixed(4)]); delete open[L.name]; }
    });
  }
  for (const [n, o] of Object.entries(open)) stances[n].push([o.f0, o.f1, +o.slide.toFixed(6), +o.turn.toFixed(4)]);
  return stances;
}

export function measure(file) {
  const G = readGlb(file);
  const names = G.gj.nodes.map(n => n.name);
  const animations = Object.fromEntries(G.gj.animations.map(a => {
    const T = G.acc(a.samplers[0].input).v;
    return [a.name, { seconds: +T[T.length - 1].toFixed(4), samples: T.length,
      nodes: [...new Set(a.channels.filter(c => c.target.path !== 'weights').map(c => names[c.target.node]))].sort(),
      weights: a.channels.some(c => c.target.path === 'weights') }];
  }));
  return { file: { sha256: G.sha256, bytes: G.bytes }, fps: FPS, tol: TOL,
    bones: G.gj.skins[0].joints.map(j => names[j]),
    shapeKeys: G.gj.meshes[0].extras?.targetNames || [], animations,
    runs: RUNS.map(r => ({ ...r, stances: play(G, r) })) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] || path.join(REPO, 'out/47-tiger/model/tiger.glb');
  const res = measure(file);
  for (const r of res.runs) {
    const all = Object.values(r.stances).flat();
    console.log(`paws, ${r.action} at ${r.bpm} bpm (${r.go}): ${all.length} stances, slide at most ${Math.max(...all.map(s => s[2])).toFixed(5)} units, turn at most ${Math.max(...all.map(s => s[3])).toFixed(3)} degrees`);
  }
  fs.writeFileSync(path.join(HERE, 'paws.json'), JSON.stringify(res) + '\n');
  console.log('paws: tools/blender/47-tiger/paws.json');
}
