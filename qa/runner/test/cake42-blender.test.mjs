// 42 · Cake Three, Blender model (#609, 26 Dec comment): checks what node can check for the Blender-made cake asset
// (experiments/assets/42/cake.glb + cake.json), the vendored GLTFLoader at r187, and scene.html?s=42-cake-three&cake=glb.
// No byte-hash check on cake.glb (Blender's output is not promised byte-identical across versions); cake.json is checked
// against the binary .glb's own glTF JSON chunk and embedded texture headers, and against tools/blender/42-cake.py's hash.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/35-strawberry-cake-math.mjs';
import * as C from '../../../experiments/42-cake-three-math.mjs';
import * as S35 from '../../../experiments/35-strawberry-cake.mjs';
import { createScene } from '../../../experiments/42-cake-three.mjs';
import { bootHost } from '../../../experiments/scene-host.js';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');

const ROOT = new URL('../../../', import.meta.url);
const GLB_BUF = fs.readFileSync(new URL('experiments/assets/42/cake.glb', ROOT));
const GLB_AB = GLB_BUF.buffer.slice(GLB_BUF.byteOffset, GLB_BUF.byteOffset + GLB_BUF.byteLength);
const META = JSON.parse(fs.readFileSync(new URL('experiments/assets/42/cake.json', ROOT), 'utf8'));
const SCRIPT = fs.readFileSync(new URL('tools/blender/42-cake.py', ROOT));

const tick = () => new Promise(r => setTimeout(r, 15));
const quiet = async f => { const w = console.warn, l = console.log; console.warn = () => {}; console.log = () => {}; try { return await f(); } finally { console.warn = w; console.log = l; } };

function imageSize(buf) {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), mimeType: 'image/png' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m === 0xc0 || m === 0xc1 || m === 0xc2) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7), mimeType: 'image/jpeg' };
      i += (m === 0xd8 || m === 0xd9) ? 2 : 2 + buf.readUInt16BE(i + 2);
    }
  }
  throw new Error('unrecognised image header in GLB');
}

function parseGlb(buf) {
  assert.equal(buf.readUInt32LE(0), 0x46546c67, 'glTF magic');
  assert.equal(buf.readUInt32LE(4), 2, 'glTF v2');
  assert.equal(buf.readUInt32LE(8), buf.length, 'GLB header length');
  const jLen = buf.readUInt32LE(12);
  assert.equal(buf.readUInt32LE(16), 0x4e4f534a, 'JSON chunk');
  const gltf = JSON.parse(buf.subarray(20, 20 + jLen).toString('utf8'));
  const bOff = 20 + jLen, bLen = buf.readUInt32LE(bOff);
  assert.equal(buf.readUInt32LE(bOff + 4), 0x004e4942, 'BIN chunk');
  const bin = buf.subarray(bOff + 8, bOff + 8 + bLen);
  return { gltf, bin };
}

test('42 Blender asset: cake.json matches cake.glb (under 2 MB, 16 closed wedges, children, plate, <=2 1024px textures, no animations) and 42-cake.py sha256', () => {
  assert.ok(GLB_BUF.length <= 2 * 1024 * 1024, `cake.glb under 2 MB (${GLB_BUF.length} bytes)`);
  assert.equal(META.maxBytes, 2 * 1024 * 1024);
  assert.equal(META.byteLength, GLB_BUF.length);
  const sha = crypto.createHash('sha256').update(SCRIPT).digest('hex');
  assert.equal(META.scriptSha256, sha, 'cake.json carries the sha256 of tools/blender/42-cake.py');
  assert.match(SCRIPT.toString('utf8').slice(0, 400), new RegExp(`Blender ${META.blenderVersion.replace(/\./g, '\\.')}`), 'script header names the Blender version');

  const { gltf, bin } = parseGlb(GLB_BUF);
  assert.equal((gltf.animations || []).length, 0, 'no animation in cake.glb');
  assert.equal(META.animationCount, 0);

  const nodes = gltf.nodes || [], meshes = gltf.meshes || [], acc = gltf.accessors || [], bvs = gltf.bufferViews || [];
  let verts = 0, tris = 0;
  const children = {};
  for (const nd of nodes) {
    if (nd.mesh !== undefined) {
      for (const p of meshes[nd.mesh].primitives) {
        const pc = acc[p.attributes.POSITION].count;
        verts += pc;
        tris += (p.indices !== undefined ? acc[p.indices].count : pc) / 3;
      }
    }
    if (nd.children) children[nd.name] = nd.children.map(i => nodes[i].name).sort();
  }
  assert.equal(verts, META.vertexCount, 'drawn vertex count matches cake.json');
  assert.equal(tris, META.triangleCount, 'triangle count matches cake.json');
  assert.equal(meshes.length, META.meshCount);
  assert.equal((gltf.materials || []).length, META.materialCount);
  for (const m of gltf.materials || []) assert.ok(!m.doubleSided, `material ${m.name} is single-sided`);

  // Node hierarchy: plate, wedge00..wedge15, rosettes & 4 berries as children of their wedges
  const names = nodes.map(n => n.name).sort();
  assert.deepEqual(names, META.nodes.all);
  assert.ok(names.includes('plate'), 'plate has its own node');
  assert.ok(!Object.values(children).flat().includes('plate'), 'plate is a top-level node, not under a wedge');
  for (let j = 0; j < 16; j++) {
    const w = `wedge${String(j).padStart(2, '0')}`, r = `rosette${String(j).padStart(2, '0')}`;
    assert.ok(names.includes(w), w);
    assert.ok((children[w] || []).includes(r), `${r} is a child of ${w}`);
  }
  for (let q = 0; q < 4; q++) {
    const w = `wedge${String(4 * q + 1).padStart(2, '0')}`, b = `berry${q}`;
    assert.ok((children[w] || []).includes(b), `${b} is a child of ${w}`);
  }

  // At most two textures, 1024x1024, verified directly from embedded image headers
  const imgs = gltf.images || [];
  assert.ok(imgs.length >= 1 && imgs.length <= 2, `at most 2 textures (${imgs.length})`);
  assert.equal(imgs.length, META.textures.length);
  imgs.forEach((im, i) => {
    const bv = bvs[im.bufferView], off = bv.byteOffset || 0;
    const actual = imageSize(bin.subarray(off, off + bv.byteLength));
    assert.equal(actual.width, 1024, `${im.name} width 1024`);
    assert.equal(actual.height, 1024, `${im.name} height 1024`);
    assert.equal(actual.mimeType, im.mimeType);
    assert.deepEqual({ name: im.name, ...actual }, META.textures[i]);
  });
});

test('42 vendored GLTFLoader: flat in experiments/vendor/ at r187, relative imports only, nothing fetched from the internet', () => {
  const vendorFiles = ['GLTFLoader.js', 'BufferGeometryUtils.js', 'SkeletonUtils.js'];
  for (const f of vendorFiles) {
    const src = fs.readFileSync(new URL(`experiments/vendor/${f}`, ROOT), 'utf8');
    const imps = [...src.matchAll(/^\s*import\s[\s\S]*?from\s+'([^']+)'/gm)].map(m => m[1]);
    assert.ok(imps.length >= 1, `${f} has imports`);
    for (const imp of imps) {
      assert.match(imp, /^\.\/[A-Za-z0-9.]+\.js$/, `${f}: flat local vendor import ${imp}`);
      assert.ok(fs.existsSync(new URL(`experiments/vendor/${imp.slice(2)}`, ROOT)), `${f}: ${imp} exists`);
    }
    assert.doesNotMatch(src, /from\s+['"]three['"]/, `${f}: bare 'three' import resolved`);
  }
});

// Stand-in WebGL2 + ImageBitmap environment for running GLTFLoader + 42-cake-three (?cake=glb) in Node
function fakeGL(size = [960, 540]) {
  const live = new Set(), calls = {};
  const canvas = { width: size[0], height: size[1], style: {}, addEventListener() {}, removeEventListener() {} };
  const P = { VERSION: 'WebGL 2.0 (stand-in)', SHADING_LANGUAGE_VERSION: 'WebGL GLSL ES 3.00', MAX_TEXTURE_IMAGE_UNITS: 16, MAX_VERTEX_TEXTURE_IMAGE_UNITS: 16,
    MAX_TEXTURE_SIZE: 8192, MAX_CUBE_MAP_TEXTURE_SIZE: 8192, MAX_VERTEX_ATTRIBS: 16, MAX_VERTEX_UNIFORM_VECTORS: 1024, MAX_VARYING_VECTORS: 30,
    MAX_FRAGMENT_UNIFORM_VECTORS: 1024, MAX_SAMPLES: 4, MAX_COMBINED_TEXTURE_IMAGE_UNITS: 32, SCISSOR_BOX: [0, 0, ...size], VIEWPORT: [0, 0, ...size],
    MAX_3D_TEXTURE_SIZE: 2048, MAX_ARRAY_TEXTURE_LAYERS: 2048 };
  const ids = { FRAMEBUFFER_COMPLETE: 36053, COMPILE_STATUS: 35713, LINK_STATUS: 35714, ACTIVE_UNIFORMS: 35718, TEXTURE0: 33984 };
  let n = 1;
  const gl = new Proxy({}, {
    get(T, k) {
      if (Object.prototype.hasOwnProperty.call(T, k)) return T[k];
      if (typeof k !== 'string') return undefined;
      if (k === 'canvas') return canvas;
      if (k === 'drawingBufferWidth') return canvas.width;
      if (k === 'drawingBufferHeight') return canvas.height;
      if (/^[A-Z0-9_]+$/.test(k)) return (ids[k] ??= 20000 + n++);
      if (k.startsWith('create')) return () => { const o = { kind: k.slice(6) }; live.add(o); return o; };
      if (k.startsWith('delete')) return o => { if (o) live.delete(o); };
      if (k === 'getParameter') return p => { const name = Object.keys(ids).find(x => ids[x] === p); return name in P ? P[name] : 0; };
      if (k === 'getContextAttributes') return () => ({ alpha: false, antialias: false, depth: true, stencil: false, premultipliedAlpha: true });
      if (k === 'getShaderPrecisionFormat') return () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
      if (k === 'getSupportedExtensions') return () => ['EXT_color_buffer_float'];
      if (k === 'getExtension') return name => (['EXT_color_buffer_float', 'OES_texture_float_linear', 'EXT_color_buffer_half_float'].includes(name) ? {} : null);
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return (o, p) => (p === ids.ACTIVE_UNIFORMS || p === ids.ACTIVE_ATTRIBUTES ? 0 : true);
      if (k === 'checkFramebufferStatus') return () => 36053;
      if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return () => '';
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k === 'getActiveUniform' || k === 'getActiveAttrib') return () => null;
      return () => { calls[k] = (calls[k] || 0) + 1; };
    },
  });
  return { gl, live, calls, canvas };
}

function withImageBitmapStandIn(fn) {
  const prevSelf = globalThis.self, prevCIB = globalThis.createImageBitmap, prevCAF = globalThis.cancelAnimationFrame, prevRAF = globalThis.requestAnimationFrame, prevPE = globalThis.ProgressEvent;
  let bitmapsOpen = 0, bitmapsMade = 0;
  globalThis.self = globalThis;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.ProgressEvent = prevPE || class ProgressEvent extends Event { constructor(t, o) { super(t); Object.assign(this, o); } };
  globalThis.createImageBitmap = async () => {
    bitmapsMade++; bitmapsOpen++;
    let closed = false;
    return { width: 1024, height: 1024, close() { if (!closed) { closed = true; bitmapsOpen--; } } };
  };
  return Promise.resolve().then(() => fn({ get open() { return bitmapsOpen; }, get made() { return bitmapsMade; } }))
    .finally(() => { globalThis.self = prevSelf; globalThis.createImageBitmap = prevCIB; globalThis.cancelAnimationFrame = prevCAF; globalThis.requestAnimationFrame = prevRAF; globalThis.ProgressEvent = prevPE; });
}

function run(sc, n, { t0 = 0, beats0 = 0, g = 1, w = 1, ctl = {} } = {}) {
  for (let f = 0; f < n; f++) {
    const t = t0 + f / 60, beats = beats0 + f / 30, prev = beats0 + (f - 1) / 30;
    const k = f > 0 && Math.floor(beats) > Math.floor(prev) ? [0] : [];
    sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: k, beatWeight: w, energy: { kick: 0, level: 0, bands: {} },
      controls: { beatGain: g, orbit: 0.5, spread: 0.5, colour: 0, intensity: 1, ...ctl } });
  }
  return sc.qa.metrics;
}

test('42 ?cake=glb scene: loads cake.glb through GLTFLoader, animates all 16 wedges through 2/4/8/16 stages, frees GL objects and ImageBitmaps on dispose', async () => {
  await withImageBitmapStandIn(async bm => {
    const { gl, live, calls } = fakeGL();
    const sc = createScene();
    await quiet(async () => {
      sc.init(gl, { width: 960, height: 540, seed: 1, cake: 'glb', glbBytes: GLB_AB });
      for (let i = 0; i < 60 && !sc.qa.compiled; i++) await tick();
    });
    assert.equal(sc.qa.cakeMode, 'glb');
    assert.equal(sc.qa.loaded, true);
    assert.equal(sc.qa.compiled, true);
    assert.ok(Number.isFinite(sc.qa.loadMs) && sc.qa.loadMs >= 0);
    assert.equal(bm.made, 2, 'two 1024px ImageBitmaps decoded from cake.glb');
    assert.equal(bm.open, 2);

    const draws0 = calls.drawElements || 0;
    const framesRun = 80 * 30 + 1;
    const m = await quiet(() => run(sc, framesRun));
    // Each frame draws 16 wedges (3 primitives each), 16 rosettes, 4 berries (3 primitives each), plate, table, shadow map & final quad
    assert.ok((calls.drawElements || 0) - draws0 >= framesRun * 60, `three drew every Blender primitive each frame (${(calls.drawElements || 0) - draws0})`);
    assert.deepEqual(Object.keys(m.stages).map(Number).sort((a, b) => a - b), [2, 4, 8, 16]);
    assert.equal(m.chops, M.CHOPS.length);

    // Colour knob turns the palette and updates the Frosting sheenColor without error
    run(sc, 2, { t0: 90, beats0: 180, ctl: { colour: 1 } });
    assert.equal(sc.qa.view.palette, 'candle');

    sc.dispose();
    assert.equal(live.size, 0, 'dispose freed every GL object');
    assert.equal(bm.open, 0, 'dispose closed every ImageBitmap from GLTFLoader');

    // A raw WebGL2 scene (35) runs cleanly on the same context afterwards
    const b = S35.createScene();
    b.init(gl, { width: 960, height: 540, seed: 1 });
    run(b, 10);
    b.dispose();
    assert.equal(live.size, 0);
  });
});

test('42 ?cake=glb races & errors: dispose while loading closes late ImageBitmaps; a broken .glb fails loudly into the panic path', async () => {
  await withImageBitmapStandIn(async bm => {
    const F = fakeGL(), sc = createScene();
    await quiet(async () => {
      sc.init(F.gl, { width: 960, height: 540, seed: 1, cake: 'glb', glbBytes: GLB_AB });
      sc.dispose();   // before parseAsync settles
      for (let i = 0; i < 20; i++) await tick();
    });
    assert.equal(sc.qa.compiled, false, 'disposed scene stays not ready');
    assert.equal(F.live.size, 0);
    assert.equal(bm.open, 0, 'late GLTF ImageBitmaps closed and dropped');

    // Corrupt GLB bytes -> loud error thrown on frame() for the host's panic path
    const G = fakeGL(), bad = createScene();
    await quiet(async () => {
      bad.init(G.gl, { width: 960, height: 540, seed: 1, cake: 'glb', glbBytes: new Uint8Array([1, 2, 3, 4]).buffer });
      for (let i = 0; i < 20; i++) await tick();
    });
    assert.throws(() => run(bad, 1), /42 cake three glb:/);
    bad.dispose();
    assert.equal(G.live.size, 0);
  });
});

test('42 host ?cake=glb: scene.html?s=42-cake-three&cake=glb reads the option through HOST.detail and exposes __qa.cake', async () => {
  const F = fakeGL([1920, 1080]);
  let T = 1000, id = 0;
  const rafs = new Map(), calm = [];
  const fakeEl = () => ({ children: [], textContent: '', value: '', style: {}, classList: { toggle() {}, contains() { return false; } },
    appendChild(c) { this.children.push(c); return c; }, addEventListener() {}, removeEventListener() {} });
  const els = new Map(['wrap', 'hud', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut'].map(k => [k, fakeEl()]));
  const canvas = Object.assign(F.canvas, fakeEl(), { clientWidth: 1920, clientHeight: 1080, getContext: () => F.gl });
  els.set('c', canvas);
  const doc = { title: '', documentElement: { style: { setProperty() {} } }, getElementById: k => els.get(k) || null, createElement: fakeEl };
  const win = { performance: { now: () => T }, location: { search: '?s=42-cake-three&cake=glb' }, devicePixelRatio: 1, console: { error() {} },
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener() {}, removeEventListener() {}, __panic: { calm: r => calm.push(r) }, __panicError() {},
    __qaSectionDrop: (b, S_, d) => Math.floor(b / S_) * S_ + d };

  // Intercept fetch for cake.glb so FileLoader inside GLTFLoader resolves offline in Node
  const origFetch = globalThis.fetch;
  globalThis.fetch = async req => {
    const u = req && typeof req === 'object' && 'url' in req ? req.url : String(req);
    if (u.startsWith('blob:')) return origFetch(req);
    assert.match(u, /assets\/42\/cake\.glb$/);
    return new Response(GLB_BUF, { status: 200, headers: { 'content-type': 'model/gltf-binary' } });
  };
  try {
    await withImageBitmapStandIn(async bm => {
      const host = await quiet(() => bootHost({ window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn,
        importer: n => import(`../../../experiments/${n}.mjs`) }));
      assert.equal(host.params.cake, 'glb');
      for (let i = 0; i < 60 && !(win.__qa.cake && win.__qa.cake.compiled); i++) {
        T += 1000 / 60; const fs_ = [...rafs.values()]; rafs.clear(); for (const f of fs_) await quiet(() => f(T));
        await tick();
      }
      assert.deepEqual(win.__qa.errors, []);
      assert.deepEqual(calm, []);
      assert.equal(win.__qa.cake.cake, 'glb');
      assert.equal(win.__qa.cake.loaded, true);
      assert.equal(win.__qa.cake.compiled, true);
      host.dispose();
      assert.equal(F.live.size, 0);
      assert.equal(bm.open, 0);
    });
  } finally {
    globalThis.fetch = origFetch;
  }
});
