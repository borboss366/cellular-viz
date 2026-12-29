// 47 · the Blender path (#609, docs/CELLULAR_VIZ_BRIEF_BLENDER_TIGER.md): stage 4's module, `?jungle=glb`, imported only
// then (a dynamic import, so the default path, its frozen record, never loads it). Stage 2a put in its first piece, the
// tiger's loader, used by tools/blender/47-tiger/turntable.html too; stage 4 adds makeJungle, below.
//
// loadTiger: the file (tools/blender/47-tiger/export.py's tiger.glb) fetched and parsed, then warmed the way #639 warms
// the placeholder and #631 the badger, one step a task while the picture stays black: its textures uploaded one to a
// task (a big one in strips of STRIP_ROWS rows, a task each), its programs compiled (compileAsync) beside the frames, then one frame drawn out of sight into the caller's
// target (which its next frame clears). From then nothing more is compiled or uploaded on a frame that shows (the
// brief's Rules: without it the badger's first frame took about 350 ms and failed the box). A load that is still
// running when the caller moves on (stale(), or a dispose) is dropped, and what it made is freed.
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { DataTexture, RGBAFormat, UnsignedByteType, Vector2, InstancedMesh, InstancedBufferAttribute, Mesh, PlaneGeometry, ShaderMaterial,
  MeshBasicMaterial, DirectionalLight, Color, Matrix4, Quaternion, Vector3, Euler, AnimationMixer, Texture, SRGBColorSpace, LinearFilter,
  AdditiveBlending, DynamicDrawUsage, ShaderChunk, Box2, WebGLRenderTarget, MeshDepthMaterial, FrontSide, BackSide, DoubleSide, VSMShadowMap } from './vendor/three.module.js';
import * as TM from './47-tiger-leaves-math.mjs';   // stage 4: 47's own maths, read by the jungle
import { compileGuard } from './host/three-kit.js';   // the warm's late compileAsync answer dropped (#635: on the kit)

/** every texture a material holds (three's map slots) */
export function texturesOf(m) {
  return ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'bumpMap']
    .map(k => m[k]).filter(t => t && t.isTexture);
}

// a big picture uploads in strips, each its own task (2c's review 2): one 2048 px colour map took 27-33 ms in one
// texSubImage2D into sRGB storage, and up to 98 ms while Cycles shared the GPU (frame.mjs --loads), past the 50 ms
// mark. Each strip's rows are read on the CPU (readRows: drawn into a small 2D canvas, its bytes taken) and uploaded
// from those bytes: uploading a sub-rectangle of the ImageBitmap itself looked cheap in its task, but behind an
// antialiased canvas it stalled the GPU process about 1.2 s a file, seen as compileAsync's wait
export const STRIP_PX = 1024, STRIP_ROWS = 256;

/** a strip of a picture's rows as RGBA bytes, read through a 2D canvas the size of a strip (one per picture) */
export function canvasRows() {
  let cv = null, ctx = null;
  return (image, y, h) => {
    if (!cv || cv.width !== image.width) { cv = new OffscreenCanvas(image.width, STRIP_ROWS); ctx = cv.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' }); }
    ctx.clearRect(0, 0, image.width, h); ctx.drawImage(image, 0, y, image.width, h, 0, 0, image.width, h);
    return new Uint8Array(ctx.getImageData(0, 0, image.width, h, { colorSpace: 'srgb' }).data.buffer);
  };
}
const stripped = t => t.image && !t.image.data && Math.max(t.image.width, t.image.height) > STRIP_PX;

/** the storage a big texture's copy is uploaded into: a DataTexture with no data yet (three allocates its levels and
 * uploads nothing), the source texture's sampling, colour space and transform */
function stripTarget(t) {
  const d = new DataTexture(null, t.image.width, t.image.height, RGBAFormat, UnsignedByteType);
  d.source.dataReady = false;
  for (const k of ['name', 'wrapS', 'wrapT', 'magFilter', 'minFilter', 'anisotropy', 'colorSpace', 'channel', 'generateMipmaps', 'premultiplyAlpha', 'unpackAlignment', 'rotation', 'matrixAutoUpdate'])
    d[k] = t[k];
  // its bytes go up as they are: a flipped picture (flipY, as a TextureLoader's) is flipped on the CPU, each strip's
  // rows reversed and placed from the bottom (flipRows; 2c's review 3: the first copied flipY and placed every strip
  // from the top, which would scramble a flipped picture)
  d.flipY = false;
  d.offset.copy(t.offset); d.repeat.copy(t.repeat); d.center.copy(t.center); d.matrix.copy(t.matrix);
  d.userData = { ...t.userData, strippedFrom: t.uuid, flipped: !!t.flipY };
  d.mipmapsAutoUpdate = false; d.needsUpdate = true;
  return d;
}

/** a strip's rows in the other order (w px a row, RGBA) */
export function flipRows(bytes, w, h) {
  const out = new Uint8Array(bytes.length), row = 4 * w;
  for (let r = 0; r < h; r++) out.set(bytes.subarray(r * row, (r + 1) * row), (h - 1 - r) * row);
  return out;
}

/** an ImageBitmap's memory given back (GLTFLoader's bitmaps are not collected on their own: its comment, and 42 and
 * 44's habit); anything else is left alone */
export function closePicture(img) { if (img && typeof img.close === 'function') img.close(); }

/** what a loaded file holds, counted in three (the numbers turntable.mjs checks against tiger.json and the budget) */
export function countsOf(root) {
  let triangles = 0, vertices = 0, meshes = 0, bones = 0, lines = 0; const textures = new Set(), materials = new Set();
  root.traverse(o => {
    if (!o.isMesh && !o.isLineSegments) return;
    const g = o.geometry, n = g.index ? g.index.count : g.attributes.position.count;
    // the tiger's whiskers (#682) are glTF LINES: three's LineSegments, two indices a segment, no triangles
    if (o.isMesh) { meshes++; triangles += n / 3; } else lines += n / 2;
    vertices += g.attributes.position.count;
    if (o.isSkinnedMesh) bones = Math.max(bones, o.skeleton.bones.length);
    for (const m of [].concat(o.material)) { materials.add(m); for (const t of texturesOf(m)) textures.add(t); }
  });
  return { triangles, vertices, meshes, lines, bones, materials: materials.size,
    textures: [...textures].map(t => ({ name: t.name, size: t.image ? [t.image.width, t.image.height] : null })) };
}

// The hidden frame did more than draw (#691's light rows: a task of 250-320 ms on the box's OpenGL, 110-117 ms on the
// Mac's; tools/blender/47-tiger/warm_tasks.mjs): each program's first use read its uniforms back and waited there for
// its link to end (compileAsync's answer only says the compile did), and the shadow pass compiled its depth programs then
// and there, which compileAsync never sees. So the warm-up compiles those beside the frames too (shadowPrograms) and
// first-uses every program, a few a task (firstUses), before the hidden frame. What is drawn is not changed: only when
// the work is done.

// a stand-in for the depth material three's shadow pass draws `object` with (WebGLShadowMap's getDepthMaterial, r187:
// the object's customDepthMaterial, else a MeshDepthMaterial given the material's side, maps, alpha test, clipping and
// displacement), so its program, keyed by those, is the one the shadow pass will ask for
const SHADOW_SIDE = { [FrontSide]: BackSide, [BackSide]: FrontSide, [DoubleSide]: DoubleSide };
function depthStandIn(object, material, type) {
  if (object.customDepthMaterial) return object.customDepthMaterial;
  const d = new MeshDepthMaterial();
  d.visible = material.visible; d.wireframe = material.wireframe;
  d.side = material.shadowSide !== null ? material.shadowSide : type === VSMShadowMap ? material.side : SHADOW_SIDE[material.side];
  d.alphaMap = material.alphaMap; d.alphaTest = material.alphaToCoverage === true ? 0.5 : material.alphaTest; d.map = material.map;
  d.clipShadows = material.clipShadows; d.clippingPlanes = material.clippingPlanes; d.clipIntersection = material.clipIntersection;
  d.displacementMap = material.displacementMap; d.displacementScale = material.displacementScale; d.displacementBias = material.displacementBias;
  return d;
}

/** the shadow pass's depth programs of `meshes` (those that cast) compiled by compileAsync: → { compiling, standIns }.
 * Each caster's material is swapped for its depth stand-in while compile() runs (synchronously, inside compileAsync),
 * then put back. They are compiled into a render target of their own, as the shadow pass draws into its map (a program
 * drawn into a target is keyed linear, one drawn to the canvas by the canvas's colour space). The caller keeps the stand-ins until the shadow pass has drawn once, then disposes them: three deletes
 * a program when no material uses it, so a stand-in freed sooner takes its program with it, and the shadow pass
 * compiles it again in the frame (seen on the Mac's OpenGL, #691). */
export function shadowPrograms(renderer, scene, camera, meshes) {
  const casters = meshes.filter(o => o.castShadow && o.visible !== false), kept = casters.map(o => o.material), made = [];
  const standIn = (o, m) => { const d = depthStandIn(o, m, renderer.shadowMap.type); made.push(d); return d; };
  for (const o of casters) o.material = Array.isArray(o.material) ? o.material.map(m => standIn(o, m)) : standIn(o, o.material);
  let compiling = null;
  const ours = () => [...new Set(made)].filter(d => !casters.some(o => o.customDepthMaterial === d));
  const was = renderer.getRenderTarget(), into = new WebGLRenderTarget(1, 1);
  try { renderer.setRenderTarget(into); compiling = renderer.compileAsync(scene, camera); }
  finally {
    casters.forEach((o, i) => { o.material = kept[i]; }); renderer.setRenderTarget(was); into.dispose();
    if (!compiling) for (const d of ours()) d.dispose();   // a throw: the stand-ins made so far freed (an object's own customDepthMaterial is its)
  }
  return { compiling, standIns: ours() };
}

/** every program three has made, first used (WebGLProgram's getUniforms: its uniforms and attributes read back, which
 * waits for the link to end; compileAsync's answer only says the compile did), as many in one task as fit in
 * FIRST_USE_MS, at least one; one used before costs nothing. A CPU profile of the hidden frame's draws on the Mac's
 * OpenGL put 77 of their 127 ms there (#691). → false when the slot says the load is gone. */
export const FIRST_USE_MS = 8;
export async function firstUses(renderer, slot, now = () => performance.now()) {
  const progs = (renderer.info && renderer.info.programs) || [];
  for (let i = 0; i < progs.length;) {
    const from = i;
    if (!await slot(`first use of program ${i + 1} of ${progs.length}`, () => {
      const a = now();
      do { const p = progs[i++]; if (p && p.getUniforms) { p.getUniforms(); p.getAttributes(); } } while (i < progs.length && now() - a < FIRST_USE_MS);
    })) return false;
    if (i === from) i++;   // a slot that ran nothing (a test's stand-in) still moves on
  }
  return true;
}

/** frees what a loaded file made (geometry, materials, textures) */
export function freeTiger(root) {
  root.traverse(o => {
    if (!o.isMesh && !o.isLine) return;   // the whiskers' lines too (#682)
    o.geometry.dispose();
    if (o.isSkinnedMesh && o.skeleton) o.skeleton.dispose();   // its bone texture (review 1 of #691)
    // each texture, and its bitmap (or the one a big picture's copy kept): review 3 of 2c
    for (const m of [].concat(o.material)) { for (const t of texturesOf(m)) { closePicture(t.image); closePicture(t.userData.picture); t.dispose(); } m.dispose(); }
  });
  if (root.parent) root.parent.remove(root);
}

/**
 * url: the .glb; renderer, scene, camera: the caller's; target: () => its render target as it is then (null: the
 * canvas, for a page that clears it before it shows anything). stale: () => true once the caller has moved on.
 * parse: (bytes, base) => the parsed glTF (GLTFLoader's parseAsync; a test's stand-in adds what node cannot decode).
 * readRows: (image, y, h) => a strip of a big picture's rows as RGBA bytes (canvasRows; a test's stand-in in node).
 * keepPictures: a big picture's copy keeps the picture in userData.picture (a tool that reads its pixels).
 * guard, my: the caller's compileGuard and its ticket for this load (the webgl-scene skill, 1a): a later
 * guard.next() or guard.drop() leaves this load as stale() does; without them the load has a guard of its own.
 * → { root, counts, stats, animations } with root in `scene` and shown (animations: the file's clips); stats: { tasks, longestMs, ms, steps, stepMs, loadMs }.
 * A stale load resolves null and leaves nothing behind; one that throws (the fetch, the parse, an upload, the compile,
 * the frame) frees what it made, gives the canvas back, and rethrows.
 */
export async function loadTiger({ url, renderer, scene, camera, target = () => null, stale = () => false,
  guard = compileGuard(), my = undefined, parse = (bytes, base) => new GLTFLoader().parseAsync(bytes, base),
  task = () => new Promise(r => setTimeout(r, 0)), now = () => performance.now(), readRows = canvasRows(), keepPictures = false, fetchBytes = u => fetch(u).then(r => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.arrayBuffer(); }) }) {
  if (my === undefined) my = guard.next();
  const t0 = now(), stats = { tasks: 0, longestMs: 0, ms: 0, loadMs: 0, steps: [], stepMs: [] };
  let root = null;
  const gone = () => !guard.current(my) || stale();
  // the bitmaps of big pictures taken out of their slots and not closed yet: closed on a drop or a throw too
  const detached = new Set();
  const closeDetached = () => { for (const img of detached) closePicture(img); detached.clear(); };
  const drop = () => { closeDetached(); if (root) freeTiger(root); root = null; return null; };
  const slot = async (name, f) => {
    await task(name); if (gone()) return false;
    const a = now(); f(); const ms = now() - a; stats.tasks++; stats.steps.push(name); stats.stepMs.push(+ms.toFixed(1)); stats.longestMs = Math.max(stats.longestMs, ms);
    return true;
  };
  const bytes = await fetchBytes(url); if (gone()) return null;
  const gltf = await parse(bytes, url.slice(0, url.lastIndexOf('/') + 1)); if (gone()) { freeTiger(gltf.scene); return null; }
  root = gltf.scene; root.name = 'tiger_glb'; stats.loadMs = now() - t0;
  try {
    const textures = new Set(); root.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) for (const t of texturesOf(m)) textures.add(t); });
    if (!await slot('add', () => { root.visible = false; scene.add(root); })) return drop();
    for (const t of textures) {
      const name = t.name || 'texture';
      if (!stripped(t)) { if (!await slot(`upload ${name}`, () => renderer.initTexture(t))) return drop(); continue; }
      // a big one: its storage allocated, then its rows in strips (the mip levels made with the last), then the copy
      // takes its place in every slot that held it
      const d = stripTarget(t), H = t.image.height, W = t.image.width, flip = !!t.flipY;
      detached.add(t.image);
      let placed = false;
      try {
        if (!await slot(`allocate ${name}`, () => {
          renderer.initTexture(d);
          root.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) for (const k of Object.keys(m)) if (m[k] === t) m[k] = d; });
          placed = true;
        })) return drop();
      } finally { if (!placed) d.dispose(); }   // a copy never put in a slot: freed here (stale, or a throw)
      for (let y = 0; y < H; y += STRIP_ROWS) {
        const h = Math.min(STRIP_ROWS, H - y);
        if (!await slot(`upload ${name} rows ${y}-${y + h}`, () => {
          const rows = readRows(t.image, y, h);
          const strip = new DataTexture(flip ? flipRows(rows, W, h) : rows, W, h, RGBAFormat, UnsignedByteType);
          d.mipmapsAutoUpdate = y + h >= H;
          renderer.copyTextureToTexture(strip, d, null, new Vector2(0, flip ? H - y - h : y));
          strip.dispose();
        })) return drop();
      }
      if (keepPictures) { d.userData.picture = t.image; detached.delete(t.image); }
      t.dispose();
    }
    // the detached bitmaps closed (two textures on one bitmap have one size, so both were stripped; none still draws)
    closeDetached();
    let compiling = null;
    if (!await slot('compile', () => {
      root.visible = true; renderer.setRenderTarget(target());
      try { compiling = renderer.compileAsync(scene, camera); } finally { renderer.setRenderTarget(null); root.visible = false; }
    })) return drop();
    let compiled = false, failed = null;
    await guard.settle(compiling, my, () => !stale(), () => { compiled = true; }, e => { failed = e; });
    if (failed) throw failed instanceof Error ? failed : new Error(String(failed));
    if (!compiled) return drop();
    if (!await firstUses(renderer, slot, now)) return drop();
    if (!await slot('hidden frame', () => {
      root.visible = true; renderer.setRenderTarget(target());
      try { renderer.render(scene, camera); } finally { renderer.setRenderTarget(null); }
    })) return drop();
  } catch (e) {
    renderer.setRenderTarget(null); drop(); throw e;
  }
  stats.ms = now() - t0;
  return { root, counts: countsOf(root), stats, animations: gltf.animations || [] };
}

// ================================================================ stage 4: the jungle in 47 (`?jungle=glb`)
// makeJungle: the Blender jungle drawn in 47's own frame (its scene, camera, target and final pass), driven by 47's
// clock, gait and knobs, frame by frame, from the values 47-tiger-leaves.mjs works out for its own drawing (each leaf's
// place, turn, size and spring; the crossing's and the flank's place, stride phase, go and turn; the gust; the rain; the
// eyes; the hats' drips). Nothing here decides what happens or when: that stays 47-tiger-leaves-math.mjs's.
//   the files    experiments/assets/47/: tiger.glb, leaves.glb, jungle.glb, backdrop.jpg, the four sheets (.webp) and
//                their .json (tools/blender/47-tiger/: export.py, leaf_export.py, jungle_export.py, sheets.py)
//   the leaves   one InstancedMesh a node of leaves.glb (a kind, its size: the front one in layers 0-2, the light one
//                deeper, and its variant by the leaf's seed), every leaf of 47's layout an instance where 47 draws its
//                card (leafPose: leaves.py's leaf_matrix), its colour gain and russet copy as frame.py gives them, its
//                four cloth keys from 47's own spring, gust and rain (leafKeys: leaf_clips.py's proposal of stage 3)
//   the tiger    tiger.glb's skinned tiger at the crossing's or the flank's place, its actions played by 47's stride
//                phase (walk and walk_flat mixed by go; prowl for the verse's flank), the look at the stop, the growl
//                as it comes into the frame, shake_off at a stop after the rain has stopped, breathe while it stands,
//                ear and tail_flick now and then (tigerMix)
//   the jungle   the trunks, vines (their swing keys played by the bar's gust), the ground, the owl (its lids by the
//                eyes 47 opens), the backdrop's picture on its card; the moon (jungle.json) and its 2048 shadow map
//   the sheets   the mist (a loop, low, behind the tiger's path), a drop on each hat's drip, the tiger's breath once a
//                bar, the spray with shake_off: each a card drawn additively, its frame from the beats
// Load (warm): each file by loadTiger (its textures uploaded, in strips when big, the frame compiled, a hidden frame),
// then the instances, the sheets, their uploads, the frame compiled again and one hidden frame with the shadow map, a
// task each while the picture stays black (the brief's Rules). A load still running when 47 moves on is dropped and
// what it made freed; dispose frees all of it.

export const ASSETS_47 = new URL('./assets/47/', import.meta.url).href;
export const KIND_NAMES = ['banana', 'fan', 'monstera', 'sword', 'fern', 'round'];
const lin = hex => { const c = new Color(hex); return [c.r, c.g, c.b]; };
const PAL = { g1: lin('#1d5236'), g2: lin('#2f7a4a'), r0: lin('#8a3b1e'), r1: lin('#5a2412') };

// The russet leaf on a sheet with no russet copy (the user's pick on #691, option b: leaves.json's sheet.russetDv 0).
// The sheet is the paint baked green at tone 0.5, so a russet leaf's texel is drawn as the russet base at tone 0.5
// (what the copy was baked with) times the texel's luminance over the green base's it was baked from: the veins, the
// spots, the dry edges and the moon side stay as light and dark, in russet. leafGain then takes it to the leaf's tone
// and light, as it did over the copy. The green base is leaves.py's: the two greens at 0.5, a fern's its own (g2 x 1.15).
const LUMA = [0.2126, 0.7152, 0.0722], luma = c => c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
export const RUSSET_TINT = [0, 1, 2].map(i => (PAL.r1[i] + PAL.r0[i]) / 2);
/** the green base's luminance a russet leaf's texels were baked from (0 for a green leaf: no tint) */
export function russetRef(leaf) {
  if (!leaf.russet) return 0;
  return leaf.kind === TM.KIND.FERN ? luma(PAL.g2.map(c => c * 1.15)) : luma([0, 1, 2].map(i => (PAL.g1[i] + PAL.g2[i]) / 2));
}

/** three's light loop with the directional lights let through the leaf at `translucency` (as Blender's translucent
 * BSDF at that share: the light from behind, Lambert) */
export function translucentLights() {
  const src = ShaderChunk.lights_fragment_begin, at = src.indexOf('directionalLight = directionalLights[ i ];');
  const call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const k = src.indexOf(call, at);
  if (at < 0 || k < 0) throw new Error('three\'s lights_fragment_begin is not the one 47 knows');
  return src.slice(0, k) + 'reflectedLight.directDiffuse += translucency * saturate( dot( - geometryNormal, directLight.direction ) ) * directLight.color * BRDF_Lambert( material.diffuseColor );\n\t\t' + src.slice(k);
}

/** the node of leaves.glb a leaf of 47's layout draws: its kind, the front size in layers 0-2 and the light one deeper,
 * its variant (seed % variants; variant 0 has no suffix), falling back to variant 0 when the file has no such node */
export function leafNode(leaf, has = () => true, variants = 1) {
  const base = `leaf_${KIND_NAMES[leaf.kind]}${leaf.layer <= 2 ? '' : '_light'}`, v = variants > 1 ? leaf.seed % variants : 0;
  return v && has(`${base}_v${v}`) ? `${base}_v${v}` : base;
}
/** a leaf's colour over the baked sheet's, channel by channel, times its layer's light (frame.py's gain): the paint's
 * two colours mixed at the leaf's tone over the same at 0.5 (the sheet's); 1 for a green fern (one colour) */
export function leafGain(leaf) {
  if (leaf.kind === TM.KIND.FERN && !leaf.russet) return [leaf.light, leaf.light, leaf.light];
  const [a, b] = leaf.russet ? [PAL.r1, PAL.r0] : [PAL.g1, PAL.g2];
  return [0, 1, 2].map(i => leaf.light * (a[i] + (b[i] - a[i]) * leaf.tone) / (a[i] + (b[i] - a[i]) * 0.5));
}
/** the leaf's own turn about its length and tilt to or from the room (leaves.py's leaf_matrix), as a quaternion */
export function leafTwist(leaf, out = new Quaternion()) {
  const turn = (((leaf.seed * 37) % 100) / 100 - 0.5) * 0.9, tilt = (((leaf.seed * 61) % 100) / 100 - 0.5) * 0.6;
  return out.setFromEuler(new Euler(tilt, turn, 0, 'XYZ'));   // Rx(tilt) . Ry(turn), as leaf_matrix (three's axes)
}
const _qz = new Quaternion(), _zA = new Vector3(0, 0, 1), _pv = new Vector3(), _sv = new Vector3();
/** where 47 draws the leaf (its stem at x, y, its depth; turned by a in the frame; grown to v of its length), with its
 * twist: T(x, y, z) Rz(a) Rx(tilt) Ry(turn) S(len v), leaves.py's leaf_matrix in three's axes */
export function leafPose(leaf, twist, x, y, a, v, out = new Matrix4()) {
  _qz.setFromAxisAngle(_zA, a).multiply(twist);
  const s = leaf.len * Math.max(1e-4, v);
  return out.compose(_pv.set(x, y, leaf.z), _qz, _sv.set(s, s, s));
}
// the leaves' keys (leaf_clips.py's proposal, stage 3): push is the spring's give over the largest give one kick at
// full size makes on a still spring (PUSH_AT, 47's springStep at 60 frames a second); gust the bar's gust as the leaf
// feels it (a bell GUST_W wide round gustX, at gustAmp over the knob's top, followed with a lag of GUST_LAG s); curl
// CURL_OF_GUST of the gust; droop the rain's (DROOP_OF_RAIN of 47's rainOf)
// TIP_LAG (review 1 of #691, the brief's stage 3: "delay by it in the shader"): a leaf's tip follows the gust this much
// later than its stem; the shader mixes the two by the file's _STEM (0 at the stem, 1 at the tip). Assumed: 0.25 s
export const KEYS = { GUST_W: 0.45, GUST_LAG: 0.15, TIP_LAG: 0.25, CURL_OF_GUST: 0.35, DROOP_OF_RAIN: 0.4 };
export const PUSH_AT = (() => { const S = TM.springCreate(); S.vx = TM.SPRING.KICK_V; let m = 0; for (let f = 0; f < 120; f++) { TM.springStep(S, 1 / 60); m = Math.max(m, Math.abs(S.dx)); } return m; })();
export function leafKeys(S, gustNow, rain, out = [0, 0, 0, 0]) {
  out[0] = TM.clamp01(Math.hypot(S.dx, S.dy) / PUSH_AT); out[1] = gustNow; out[2] = KEYS.DROOP_OF_RAIN * Math.max(0, rain); out[3] = KEYS.CURL_OF_GUST * gustNow;
  return out;   // leaves.glb's order: push, gust, droop, curl
}
/** the owl's two lid keys for a shut share (jungle_model.lid_weights, jungle.json's lids) */
export const lidWeights = shut => { const s = TM.clamp01(shut); return s <= 0.5 ? [2 * s, 0] : [2 - 2 * s, 2 * s - 1]; };
/** the vines' key weights at beat b of the bar (vines.json's frames, the bar's loop, linear between frames), scaled by
 * the gust over the one they were made at (the knob's top) */
export function vineWeights(V, b, bpb, gust, out = []) {
  const n = V.weights.length, f = ((((b / Math.max(1, bpb)) % 1) + 1) % 1) * n, i = Math.floor(f) % n, j = (i + 1) % n, t = f - Math.floor(f), k = TM.clamp01(gust / V.gustTop);   // the swing as made at the knob's top, never past it
  for (let q = 0; q < V.keys.length; q++) out[q] = k * (V.weights[i][q] * (1 - t) + V.weights[j][q] * t);
  return out;
}
// the tiger's mix: the base (walk and walk_flat by go, or prowl) weighs 1; an overlay at share f of its bones weighs
// f / (1 - f) against it (three's mixer averages by weight); an overlay eases in and out over EASE beats, since its
// clip starts and ends at rest and the base is mid-stride
export const TIGER = { EASE: 0.25, GROWL_BEATS: 2, SHAKE_BEATS: 2, LOOK_BEATS: 4, LIFE_CHANCE: 0.3, HEAD_X: 1.25, IN_FRAME: 0.3, RAIN_ON: 0.15, RAIN_OFF: 0.02,
  // the bones the look keeps while shake_off plays under it (the look owns the head; tiger.json's look bones and the jaw)
  HEAD: ['neck', 'head', 'ear_n', 'ear_f', 'jaw'] };
export const overlayShare = (t, d, top = 1) => (t >= 0 && t <= d ? top * TM.smooth(0, TIGER.EASE, t) * (1 - TM.smooth(d - TIGER.EASE, d, t)) : 0);
export const shareWeight = f => (f <= 0 ? 0 : f / Math.max(1e-3, 1 - Math.min(f, 0.999)));
/** is the crossing tiger's head in the frame (its x on the drop's depth): the growl waits for it */
export const headIn = x => x + TM.CROSS.SCALE * TIGER.HEAD_X > -TM.halfW(TM.TIGER_Z.DROP) + TIGER.IN_FRAME;

// a sheet's card: its frame picked from the grid (frame < 0: not drawn), added to what is behind it, never written to
// depth (the leaves in front still hide it)
const SHEET_VS = `
attribute float aFrame;
uniform vec2 uGrid;
varying vec2 vUv; varying float vOn;
void main() {
  float f = max(aFrame, 0.0), c = mod(f, uGrid.x), r = floor(f / uGrid.x);
  vUv = vec2((c + uv.x) / uGrid.x, (r + 1.0 - uv.y) / uGrid.y);   // the picture's rows top down (flipY off)
  vOn = step(0.0, aFrame);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
}`;
const SHEET_FS = `
uniform sampler2D uMap; uniform float uGain;
varying vec2 vUv; varying float vOn;
void main() {
  if (vOn < 0.5) discard;
  vec4 c = texture2D(uMap, vUv);
  gl_FragColor = vec4(c.rgb * c.a * uGain, 1.0);
}`;
// the sheets as drawn: how many cards at once, a card's size (world units, its width at the depth it is drawn) and
// the gain (each sheet adds at most its sheets.json max_add_luma at 1)
export const SHEETS = {
  mist: { n: 2, gain: 1.0 }, drop: { n: TM.DRIP.MAX, gain: 0.8, w: 0.5 }, breath: { n: 2, gain: 1.0, w: 0.9 }, spray: { n: 1, gain: 1.0, w: 4.4 },
};
// the mist: two loops low across the frame, behind the crossing (z) and behind the verse's flank, half a loop apart
export const MIST = [{ z: 0.6, y: -0.62, w: 1.15, ph: 0 }, { z: -1.6, y: -0.5, w: 1.2, ph: 0.5 }];

/**
 * the Blender jungle for 47's scene. leaves: 47's layoutOf (its leaves in its order); base: the assets' folder.
 * → { warm({ camera, target, stale, task, now }), update(J), reset(), hide(), dispose(), ready, counts, stats, leafBuf, info }.
 * update shows it; hide() hides it until the next update.
 * Nothing is fetched or made until warm(); until it ends the jungle is hidden and the shadow map off.
 */
export function makeJungle({ renderer, scene, leaves, base = ASSETS_47, guard = compileGuard(),
  fetchJson = u => fetch(u).then(r => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); }),
  fetchBytes = undefined, parse = undefined, readRows = undefined, loadPicture = defaultPicture }) {
  const N = leaves.length;
  const made = { roots: [], geos: [], mats: [], texs: [], ims: [], mixer: null };
  const counts = { triangles: 0, draws: 0, leaves: N, nodes: 0 }, stats = { files: {}, tasks: 0, longestMs: 0, ms: 0, steps: [], stepMs: [] };
  // per leaf, filled by 47's frame: x, y, angle, grown share, push key
  const leafBuf = new Float32Array(5 * N);
  let ready = false, live = false, J = null, moon = null, tiger = null, owl = null, vines = null, vineInfo = null, mixer = null, acts = {}, ims = [], sheets = {};
  const gustLag = new Float32Array(N), gustTip = new Float32Array(N), keysOut = [0, 0, 0, 0];
  const life = { rainHigh: false, shakePending: false, shakeAt: null, growlAt: null, crossB0: null, lastBar: null, ear: null, tail: null, breathed: false, breaths: 0, sprayed: false, sprays: 0 };
  const _m = new Matrix4(), _keys = { morphTargetInfluences: [0, 0, 0, 0] }, twists = leaves.map(l => leafTwist(l));
  const setShadow = on => { renderer.shadowMap.enabled = on; if (moon) moon.castShadow = on; };

  let W = null;
  async function warm({ camera, target, stale = () => false, task = () => new Promise(r => setTimeout(r, 0)), now = () => performance.now() }) {
    const my = guard.next(), t0 = now(), gone = () => !guard.current(my) || stale();
    const slot = async (name, f) => {
      await task(name); if (gone()) return false;
      const a = now(); f(); const ms = now() - a; stats.tasks++; stats.steps.push(name); stats.stepMs.push(+ms.toFixed(1)); stats.longestMs = Math.max(stats.longestMs, ms);
      return true;
    };
    W = { camera, target, stale, task, now, my, gone, slot, t0 };
    let ok = false;
    try { ok = await load(); } finally { if (!ok) free(); }   // a load dropped or failed: what it made so far is freed (review 1 of #691)
    return ok;
  }
  async function load() {
    const { camera, target, stale, task, now, my, gone, slot, t0 } = W;
    const [JJ, LJ, SJ] = await Promise.all(['jungle.json', 'leaves.json', 'sheets.json'].map(f => fetchJson(base + f)));
    if (gone()) return false;
    // the moon first, its shadow map on, so each file's compile and hidden frame are the shadowed frame's (2c's review 1)
    if (!await slot('moon', () => {
      moon = new DirectionalLight(new Color().setRGB(...JJ.moon.colour), JJ.moon.energy);
      moon.position.set(...JJ.moon.dir.map(v => -20 * v)); moon.target.position.set(0, 0, 0);
      moon.shadow.mapSize.set(2048, 2048); Object.assign(moon.shadow.camera, { left: -14, right: 14, top: 10, bottom: -10, near: 1, far: 45 });
      moon.shadow.camera.updateProjectionMatrix(); moon.visible = false; scene.add(moon, moon.target); setShadow(true);
    })) return false;
    const opts = { renderer, scene, camera, target, stale: () => gone(), guard, my, task, now, ...(fetchBytes ? { fetchBytes } : {}), ...(parse ? { parse } : {}), ...(readRows ? { readRows } : {}) };
    const files = {};
    for (const f of ['tiger', 'leaves', 'jungle']) {
      const g = await loadTiger({ ...opts, url: `${base}${f}.glb` });
      if (!g) return false;
      g.root.visible = false; made.roots.push(g.root); files[f] = g; stats.files[f] = { ...g.stats, counts: g.counts };
      stats.longestMs = Math.max(stats.longestMs, g.stats.longestMs);   // the load's longest task, the files' own included
      if (gone()) return false;
    }
    const nodes = {};
    for (const g of Object.values(files)) g.root.traverse(o => { if (o.isMesh) nodes[o.name] = o; });
    // the backdrop's card and the sheets' pictures, decoded off the main thread, each uploaded in a task of its own
    const pics = {};
    for (const [k, file] of [['backdrop', JJ.backdrop.file], ...Object.keys(SHEETS).map(s => [s, SJ[s].file])]) {
      const tex = await loadPicture(base + file); if (gone()) { closePicture(tex.image); tex.dispose(); return false; }
      // every picture is sRGB (the backdrop's JPEG, the sheets' WebP): decoded to linear as it is read, as the frame is
      // linear until its last pass (review 1 of #691: the sheets were read as linear, then made sRGB again, too bright)
      tex.colorSpace = SRGBColorSpace;
      if (!stripped(tex)) { made.texs.push(tex); pics[k] = tex; if (!await slot(`upload ${file}`, () => renderer.initTexture(tex))) return false; continue; }
      // a big one (the backdrop, the mist): its storage first, then its rows in strips straight from the bitmap (three's
      // copyTextureToTexture with a source region), then the bitmap closed
      const d = stripTarget(tex); made.texs.push(d); pics[k] = d;
      let ok = false;
      try {
        ok = await slot(`allocate ${file}`, () => renderer.initTexture(d));
        for (let y = 0; ok && y < tex.image.height; y += STRIP_ROWS) {
          const h = Math.min(STRIP_ROWS, tex.image.height - y);
          ok = await slot(`upload ${file} rows ${y}-${y + h}`, () => { d.mipmapsAutoUpdate = y + h >= tex.image.height; renderer.copyTextureToTexture(tex, d, new Box2(new Vector2(0, y), new Vector2(tex.image.width, y + h)), new Vector2(0, y)); });
        }
      } finally { closePicture(tex.image); tex.dispose(); }   // the bitmap closed on every path, a throw too (review 2 of #691)
      if (!ok) return false;
    }
    if (!await slot('backdrop card', () => {
      const c = JJ.backdrop.card, g = new PlaneGeometry(c.width, c.height);
      // the picture went up as decoded (flipY off: its top row at v 0), so the card's v is turned over
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
      const m = new MeshBasicMaterial({ map: pics.backdrop, color: new Color(c.gain, c.gain, c.gain), toneMapped: false });
      made.geos.push(g); made.mats.push(m);
      const card = new Mesh(g, m); card.position.set(0, 0, c.z); card.name = 'backdrop_card'; card.visible = false; scene.add(card); made.roots.push(card);
    })) return false;
    // the leaves: one InstancedMesh a node, its instances the layout's leaves that draw it
    if (!await slot('leaf instances', () => {
      const has = n => !!nodes[n], variants = LJ.variants || 1;
      const src = nodes.leaf_banana.material, mat = src.clone();
      mat.onBeforeCompile = sh => {
        sh.uniforms.russetDv = { value: LJ.sheet.russetDv };
        // no russet copy on the sheet: the scene tints the russet leaf (RUSSET_TINT; aRusset is its green base's luminance)
        sh.uniforms.russetTint = { value: new Color().setRGB(...RUSSET_TINT) }; sh.uniforms.russetTintOn = { value: LJ.sheet.russetDv === 0 ? 1 : 0 };
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aRusset;\nattribute float aGustTip;\nattribute float _stem;\nuniform float russetDv;\nvarying float vRusset;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRusset = aRusset;')
          // the tip lags the stem (the brief's stage 3): the gust and the curl mixed from the stem's to the tip's by _STEM
          .replace('#include <morphinstance_vertex>', `#include <morphinstance_vertex>\n#ifdef USE_INSTANCING_MORPH\nmorphTargetInfluences[1] = mix(morphTargetInfluences[1], aGustTip, _stem);\nmorphTargetInfluences[3] = mix(morphTargetInfluences[3], ${KEYS.CURL_OF_GUST.toFixed(3)} * aGustTip, _stem);\n#endif`)
          .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv.y += step(1e-4, aRusset) * russetDv;\n#endif\n#ifdef USE_EMISSIVEMAP\nvEmissiveMapUv.y += step(1e-4, aRusset) * russetDv;\n#endif');
        const TINT = (out, base, texel) => `if (russetTintOn > 0.5 && vRusset > 0.0) ${out} = ${base} * russetTint * (dot(${texel}.rgb, vec3(${LUMA.join(', ')})) / vRusset);`;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vRusset;\nuniform vec3 russetTint;\nuniform float russetTintOn;')
          .replace('#include <map_fragment>', `#include <map_fragment>\n#ifdef USE_MAP\n${TINT('diffuseColor.rgb', 'diffuse', 'sampledDiffuseColor')}\n#endif`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n#ifdef USE_EMISSIVEMAP\n${TINT('totalEmissiveRadiance', 'emissive', 'emissiveColor')}\n#endif`);
        // the instance's gain multiplies the glow too, after the tint (three multiplies the base colour only; r187 names
        // it USE_COLOR)
        sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', '#ifdef USE_COLOR\ntotalEmissiveRadiance *= vColor.rgb;\n#endif\n#include <lights_fragment_begin>');
        // the moon through the leaf (#656; leaves.json translucency, leaf_paint's share): the moon from behind the
        // side we see lights it as from the front, at that share, after the leaves in between have shadowed it
        sh.uniforms.translucency = { value: LJ.translucency || 0 };
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float translucency;')
          .replace('#include <lights_fragment_begin>', translucentLights());
      };
      mat.customProgramCacheKey = () => 'leaf-47-gain-russet-tint-moon';
      made.mats.push(mat);
      const groups = new Map();
      leaves.forEach((l, i) => { const n = leafNode(l, has, variants); if (!groups.has(n)) groups.set(n, []); groups.get(n).push(i); });
      for (const [name, idx] of groups) {
        const geo = nodes[name].geometry.clone(); made.geos.push(geo);
        geo.setAttribute('aRusset', new InstancedBufferAttribute(new Float32Array(idx.map(i => russetRef(leaves[i]))), 1));
        const tip = new InstancedBufferAttribute(new Float32Array(idx.length), 1); tip.setUsage(DynamicDrawUsage); geo.setAttribute('aGustTip', tip);
        const im = new InstancedMesh(geo, mat, idx.length); im.name = `${name}_instances`; im.frustumCulled = false;
        im.instanceMatrix.setUsage(DynamicDrawUsage); im.castShadow = im.receiveShadow = true; im.visible = false;
        const col = new Color();
        idx.forEach((i, k) => { im.setColorAt(k, col.setRGB(...leafGain(leaves[i]))); im.setMatrixAt(k, leafPose(leaves[i], twists[i], leaves[i].x, leaves[i].y, leaves[i].ang, 1, _m)); im.setMorphAt(k, _keys); });
        im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true;
        scene.add(im); made.ims.push(im); ims.push({ im, idx, tip });
        counts.triangles += idx.length * geo.index.count / 3; counts.draws++;
      }
      counts.nodes = groups.size;
      for (const n of Object.keys(nodes)) if (n.startsWith('leaf_')) nodes[n].visible = false;   // the file's own leaves: the instances draw them
    })) return false;
    for (const { im } of ims) if (!await slot(`upload ${im.name} keys`, () => { im.morphTexture.needsUpdate = true; renderer.initTexture(im.morphTexture); })) return false;
    // the tiger, the owl, the vines, the jungle's still parts
    if (!await slot('tiger and jungle', () => {
      tiger = files.tiger.root; tiger.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
      mixer = made.mixer = new AnimationMixer(tiger);
      const clips = Object.fromEntries(files.tiger.animations.map(c => [c.name, c]));
      for (const k of ['walk', 'walk_flat', 'prowl', 'look', 'breathe', 'ear', 'tail_flick', 'growl', 'shake_off']) if (!clips[k]) throw new Error(`47 jungle: tiger.glb has no action ${k}`);
      // shake_off under the look: its head, neck, ears, jaw and face keys left to the look
      const shake = clips.shake_off.clone(); shake.name = 'shake_body';
      shake.tracks = shake.tracks.filter(t => { const n = t.name.split('.')[0]; return !TIGER.HEAD.includes(n) && !t.name.endsWith('morphTargetInfluences'); });
      clips.shake_body = shake;
      for (const [k, c] of Object.entries(clips)) { const a = mixer.clipAction(c); a.play(); a.setEffectiveWeight(0); a.paused = true; acts[k] = a; }
      // the owl: one mesh, or (since its eyes have their own material, the wet coat of #666) a group of one a material,
      // every one with the same keys
      const owlNode = files.jungle.root.getObjectByName('jungle_owl');
      owl = owlNode ? (owlNode.isMesh ? [owlNode] : owlNode.children.filter(o => o.isMesh && o.morphTargetDictionary)) : null;
      if (owl && !owl.length) owl = null;
      vines = nodes.jungle_vines; vineInfo = JJ.vines;
      // every mesh of the jungle's file casts and takes the moon's shadow but the owl's (by object, not by name: three
      // names a group's meshes after the mesh, review 2 of #718)
      files.jungle.root.traverse(m => { if (m.isMesh) m.castShadow = m.receiveShadow = !(owl && owl.includes(m)); });
      counts.triangles += Object.values(files).filter(f => f !== files.leaves).reduce((a, f) => a + f.counts.triangles, 0) + 2;
      counts.draws += files.tiger.counts.meshes + files.jungle.counts.meshes + 1;
    })) return false;
    // the sheets' cards
    if (!await slot('sheets', () => {
      for (const [k, S] of Object.entries(SHEETS)) {
        const meta = SJ[k], g = new PlaneGeometry(1, meta.size[1] / meta.size[0]); made.geos.push(g);
        const fr = new InstancedBufferAttribute(new Float32Array(S.n).fill(-1), 1); fr.setUsage(DynamicDrawUsage); g.setAttribute('aFrame', fr);
        const m = new ShaderMaterial({ vertexShader: SHEET_VS, fragmentShader: SHEET_FS, transparent: true, depthWrite: false, blending: AdditiveBlending,
          uniforms: { uMap: { value: pics[k] }, uGrid: { value: meta.grid }, uGain: { value: S.gain } } });
        made.mats.push(m);
        const im = new InstancedMesh(g, m, S.n); im.frustumCulled = false; im.instanceMatrix.setUsage(DynamicDrawUsage); im.renderOrder = 2; im.visible = false; im.name = `sheet_${k}`;
        scene.add(im); made.ims.push(im);
        sheets[k] = { im, fr, meta, cards: [] };
      }
    })) return false;
    // the whole frame compiled as it will draw, then one hidden frame (the shadow map's pass, the bone and key textures)
    let compiling = null;
    if (!await slot('compile', () => {
      show(true); renderer.setRenderTarget(target());
      try { compiling = renderer.compileAsync(scene, camera); } finally { renderer.setRenderTarget(null); show(false); }
    })) return false;
    // the shadow pass's depth programs too, their stand-ins kept (and freed by free() on a drop) until it has drawn
    let shadowing = null, standIns = new Set();
    if (!await slot('compile shadow', () => {
      show(true);
      try { const sp = shadowPrograms(renderer, scene, camera, liveMeshes()); standIns = new Set(sp.standIns); made.mats.push(...standIns); shadowing = sp.compiling; }
      finally { show(false); }
    })) return false;
    let compiled = false, failed = null;
    await guard.settle(Promise.all([compiling, shadowing]), my, () => !stale(), () => { compiled = true; }, e => { failed = e; });
    if (failed) throw failed instanceof Error ? failed : new Error(String(failed));
    if (!compiled) return false;
    if (!await firstUses(renderer, slot, now)) return false;
    if (!await slot('hidden frame', () => {
      show(true); renderer.setRenderTarget(target());
      try { renderer.render(scene, camera); } finally { renderer.setRenderTarget(null); }
      for (const m of standIns) m.dispose();   // the shadow pass's own depth material holds their programs now
      made.mats = made.mats.filter(m => !standIns.has(m));
    })) return false;
    stats.ms = now() - t0; ready = true;
    return true;
  }

  // the meshes the shown frame draws (with show(true): the leaves' file's own leaf_ meshes hidden, the instances drawn)
  function liveMeshes() {
    const out = [];
    for (const r of made.roots) r.traverse(o => { if (o.isMesh && o.visible) out.push(o); });
    for (const im of made.ims) if (im.visible) out.push(im);
    return out;
  }
  function show(on) {
    live = on;
    for (const r of made.roots) r.visible = on;
    for (const im of made.ims) im.visible = on;
    if (moon) moon.visible = on;
    if (on) for (const n of ['leaf_']) for (const r of made.roots) r.traverse(o => { if (o.isMesh && o.name.startsWith(n)) o.visible = false; });
  }

  function reset() {
    gustLag.fill(0); gustTip.fill(0);
    Object.assign(life, { rainHigh: false, shakePending: false, shakeAt: null, growlAt: null, crossB0: null, lastBar: null, ear: null, tail: null, breathed: false, breaths: 0, sprayed: false, sprays: 0 });
    for (const s of Object.values(sheets)) s.cards.length = 0;
  }

  // a sheet's card: at p (world), w wide, started at beat b0, played at its frames a beat (once, or a loop)
  function sheetCard(k, p, w, b0) {
    const S = sheets[k]; if (!S) return;
    S.cards.push({ p, w, b0 }); if (S.cards.length > SHEETS[k].n) S.cards.shift();
  }
  const _q0 = new Quaternion();
  function drawSheets(b) {
    for (const [k, S] of Object.entries(sheets)) {
      const fr = S.fr.array; fr.fill(-1);
      S.cards = S.cards.filter(c => S.meta.loop || (b - c.b0) * S.meta.fpb < S.meta.frames);
      S.cards.forEach((c, j) => {
        const f = Math.floor((b - c.b0) * S.meta.fpb);
        fr[j] = S.meta.loop ? ((f % S.meta.frames) + S.meta.frames) % S.meta.frames : Math.max(0, f);
        S.im.setMatrixAt(j, _m.compose(_pv.set(...c.p), _q0, _sv.set(c.w, c.w, 1)));
      });
      S.im.instanceMatrix.needsUpdate = true; S.fr.needsUpdate = true;
    }
  }

  /**
   * one frame. J: { t, dt, b, bpb, jumps, phase, gx, gust, rain, eyesOpen, eyeBar, hero, verse, drips, noLeaves } where hero:
   * { x, ph, go, turn, k (beats since the crossing began; null held), stopK, look (beats into the look; held) } or
   * null, verse: { x, ph, dir } or null, drips: the drips that fell this frame ({ x, y, z }); leafBuf holds each leaf's x,
   * y, angle, grown share and push key, written by 47's frame before this
   */
  function update(Jn) {
    if (!ready) return;
    if (!live) show(true);
    J = Jn;
    const { b, bpb } = J, dt = Number.isFinite(J.dt) ? J.dt : 1 / 60;
    if (life.jumps !== J.jumps) { if (life.jumps !== undefined) reset(); life.jumps = J.jumps; }
    // the leaves
    const lag = 1 - Math.exp(-dt / KEYS.GUST_LAG), lagTip = 1 - Math.exp(-dt / KEYS.TIP_LAG), gTop = TM.WIND.GUST[2];
    for (const { im, idx, tip } of ims) {
      im.visible = !J.noLeaves;
      idx.forEach((i, k) => {
        const o = 5 * i, l = leaves[i];
        im.setMatrixAt(k, leafPose(l, twists[i], leafBuf[o], leafBuf[o + 1], leafBuf[o + 2], leafBuf[o + 3], _m));
        const fx = l.x / TM.halfW(l.z), want = TM.clamp01(J.gust / gTop) * Math.exp(-(((fx - J.gx) / KEYS.GUST_W) ** 2));
        gustLag[i] += (want - gustLag[i]) * lag; gustTip[i] += (gustLag[i] - gustTip[i]) * lagTip; tip.array[k] = gustTip[i];
        const kk = leafKeys({ dx: leafBuf[o + 4], dy: 0 }, gustLag[i], J.rain, keysOut);
        for (let q = 0; q < 4; q++) _keys.morphTargetInfluences[q] = kk[q];
        im.setMorphAt(k, _keys);
      });
      im.instanceMatrix.needsUpdate = true; im.morphTexture.needsUpdate = true; tip.needsUpdate = true;
    }
    // the vines' swing, the owl's lids
    if (vines && vineInfo && vines.morphTargetDictionary) {
      const w = vineWeights(vineInfo, b, bpb, J.gust);
      vineInfo.keys.forEach((k, q) => { vines.morphTargetInfluences[vines.morphTargetDictionary[k]] = w[q]; });
    }
    if (owl) {
      const [h, s] = lidWeights(1 - TM.clamp01(J.eyesOpen)), side = TM.unit(17, Math.floor(b / Math.max(1, bpb))) < 0.5 ? 'look_l' : 'look_r';
      for (const o of owl) {
        const D = o.morphTargetDictionary, I = o.morphTargetInfluences;
        I[D.blink_half] = h; I[D.blink] = s;
        I[D.look_l] = I[D.look_r] = 0; I[D[side]] = 0.6 * TM.clamp01(J.eyesOpen);
        o.visible = J.phase !== 'drop' && J.phase !== 'look';
      }
    }
    tigerFrame(b, bpb);
    // a drop sheet on each drip that fell (the hats)
    for (const d of J.drips || []) sheetCard('drop', [d.x, d.y, d.z + 0.03], SHEETS.drop.w * TM.halfH(d.z) / TM.halfH(3), b);
    // the mist: its loops
    if (sheets.mist && !sheets.mist.cards.length) MIST.forEach(m => { const hw = TM.halfW(m.z); sheetCard('mist', [0, m.y * TM.halfH(m.z), m.z], 2 * hw * m.w, -m.ph * sheets.mist.meta.frames / sheets.mist.meta.fpb); });
    drawSheets(b);
  }

  // the tiger: which of the two is shown, where, and its actions' times and weights
  function tigerFrame(b, bpb) {
    const H = J.hero, V = J.verse, beat = Math.max(1, bpb);
    // the rain stopped: shake_off at the next stop (the rain was on, now it is off)
    if (J.rain > TIGER.RAIN_ON) life.rainHigh = true;
    if (life.rainHigh && J.rain < TIGER.RAIN_OFF) { life.rainHigh = false; life.shakePending = true; }
    for (const a of Object.values(acts)) a.setEffectiveWeight(0);
    const set = (k, time, w) => { const a = acts[k]; a.time = Math.max(0, Math.min(time, a.getClip().duration - 1e-4)); a.setEffectiveWeight(w); };
    tiger.visible = !!(H || V);
    if (!H && !V) { life.crossB0 = null; return; }
    if (H) {
      tiger.position.set(H.x, TM.CROSS.GROUND, TM.TIGER_Z.DROP); tiger.rotation.y = 0;
      const t = (((H.ph % 1) + 1) % 1) * 4;
      set('walk', t, H.go); set('walk_flat', t, 1 - H.go);
      // the crossing's own beats: the growl as its head comes into the frame (on a beat), the look at the stop, shake_off
      // there when the rain has stopped, breathe while it stands
      let growlT = null, lookT = null, shakeT = null;
      if (H.k !== null && H.k !== undefined) {
        const C0 = b - H.k;
        if (life.crossB0 !== C0) { life.crossB0 = C0; life.growlAt = null; life.shakeAt = null; life.breathed = false; life.sprayed = false; }
        if (life.growlAt === null && headIn(H.x)) life.growlAt = Math.ceil(H.k - 1e-6);
        if (life.growlAt !== null) growlT = H.k - life.growlAt;
        lookT = H.k - H.stopK;
        if (life.shakePending && lookT >= 0 && lookT < TIGER.LOOK_BEATS) { life.shakePending = false; life.shakeAt = Math.ceil(H.k - 1e-6); }
        if (life.shakeAt !== null) shakeT = H.k - life.shakeAt;
      } else { growlT = J.growl ?? null; lookT = H.look ?? null; shakeT = J.shake ?? null; }
      if (growlT !== null && growlT >= 0 && growlT <= TIGER.GROWL_BEATS) set('growl', growlT, shareWeight(overlayShare(growlT, TIGER.GROWL_BEATS)));
      if (lookT !== null && lookT >= 0 && lookT <= TIGER.LOOK_BEATS) set('look', lookT, shareWeight(overlayShare(lookT, TIGER.LOOK_BEATS)));
      if (shakeT !== null && shakeT >= 0 && shakeT <= TIGER.SHAKE_BEATS) {
        set('shake_body', shakeT, shareWeight(overlayShare(shakeT, TIGER.SHAKE_BEATS)));
        // the spray once as shake_off starts: on a live crossing, the first frame inside its window, whatever the frame rate
        // (review 2 of #691: a 0.05-beat slot was skipped at 30 fps or on a slow frame); the held ?qaPhase=shake picture
        // keeps its rule exactly (a spray at its first 0.05 beat, again each time it is held from there)
        const live = H.k !== null && H.k !== undefined;
        if (!life.sprayed && (live || shakeT < 0.05)) { life.sprayed = true; life.sprays++; sheetCard('spray', [H.x, TM.CROSS.GROUND + 1.0 * TM.CROSS.SCALE, TM.TIGER_Z.DROP + 0.4], SHEETS.spray.w, b); }
      } else if (H.k === null || H.k === undefined) life.sprayed = false;
      if (H.go < 1) set('breathe', (b % 4 + 4) % 4, shareWeight(0.6 * (1 - H.go)));
      // the breath once, while it looks at the room (the brief's stage 3; review 1 of #691: it came twice, on the stop's
      // bar lines): half way through the look, at its mouth. A held look (qa) breathes once each time it is held
      if (lookT === null || lookT < TIGER.LOOK_BEATS / 2) { if (H.k === null || H.k === undefined) life.breathed = false; }
      if (!life.breathed && lookT !== null && lookT >= TIGER.LOOK_BEATS / 2 && lookT <= TIGER.LOOK_BEATS) {
        life.breathed = true; life.breaths++;
        const mouth = new Vector3(1.45, 0.82, 0).multiplyScalar(TM.CROSS.SCALE).add(tiger.position);
        sheetCard('breath', [mouth.x + 0.25, mouth.y, mouth.z + 0.2], SHEETS.breath.w, b);
      }
    } else {
      tiger.position.set(V.x, TM.CROSS.VERSE_GROUND, TM.TIGER_Z.VERSE); tiger.rotation.y = V.dir < 0 ? Math.PI : 0;
      set('prowl', (((V.ph % 1) + 1) % 1) * 4, 1);
    }
    tiger.scale.setScalar(TM.CROSS.SCALE);
    // now and then: an ear on a bar's second beat, a tail flick on its third (seeded by the bar)
    const bar = Math.floor(b / beat);
    if (life.lastBar !== bar) { life.lastBar = bar; life.ear = TM.unit(29, bar) < TIGER.LIFE_CHANCE ? bar * beat + 1 : life.ear; life.tail = TM.unit(31, bar) < TIGER.LIFE_CHANCE ? bar * beat + 2 : life.tail; }
    if (life.ear !== null && b - life.ear >= 0 && b - life.ear <= 1) set('ear', b - life.ear, shareWeight(overlayShare(b - life.ear, 1, 0.85)));
    if (life.tail !== null && b - life.tail >= 0 && b - life.tail <= 1) set('tail_flick', b - life.tail, shareWeight(overlayShare(b - life.tail, 1, 0.85)));
    mixer.update(0);
  }

  function free() {
    ready = false; live = false;
    if (mixer) { mixer.stopAllAction(); if (tiger) mixer.uncacheRoot(tiger); }
    for (const r of made.roots) { if (r.name === 'backdrop_card') scene.remove(r); else freeTiger(r); }
    r3Free(made);
    if (moon) { scene.remove(moon, moon.target); moon.shadow.dispose(); moon.dispose(); }
    renderer.shadowMap.enabled = false;
    tiger = owl = vines = mixer = moon = null; ims = []; sheets = {}; acts = {}; made.mixer = null;
  }
  function dispose() {
    guard.drop(); free();
  }
  function r3Free(m) {
    for (const im of m.ims) { scene.remove(im); im.dispose(); }
    for (const g of m.geos) g.dispose();
    for (const x of m.mats) x.dispose();
    for (const t of m.texs) { closePicture(t.image); t.dispose(); }
    m.ims = []; m.geos = []; m.mats = []; m.texs = []; m.roots = [];
  }

  return {
    warm, update, reset, dispose, counts, stats, leafBuf, hide: () => { if (live) show(false); },
    get ready() { return ready; },
    get info() { return { growlAt: life.growlAt, shakeAt: life.shakeAt, breaths: life.breaths, sprays: life.sprays, shakePending: life.shakePending, live, sheets: Object.fromEntries(Object.entries(sheets).map(([k, s]) => [k, s.cards.length])) }; },
  };
}

/** a picture from the assets, decoded off the main thread (createImageBitmap), as a texture read top row first */
async function defaultPicture(url) {
  const blob = await fetch(url).then(r => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.blob(); });
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const t = new Texture(bmp); t.flipY = false; t.generateMipmaps = false; t.minFilter = LinearFilter; t.magFilter = LinearFilter; t.needsUpdate = true;
  return t;
}
