// 47 · the Blender path (#609, docs/CELLULAR_VIZ_BRIEF_BLENDER_TIGER.md): stage 4's module, `?jungle=glb`, imported only
// then. Stage 2a puts in its first piece, the tiger's loader, used today by tools/blender/47-tiger/turntable.html; the
// scene does not import this file yet, so 47 and its frozen record are unchanged.
//
// loadTiger: the file (tools/blender/47-tiger/export.py's tiger.glb) fetched and parsed, then warmed the way #639 warms
// the placeholder and #631 the badger, one step a task while the picture stays black: its textures uploaded one to a
// task (a big one in strips of STRIP_ROWS rows, a task each), its programs compiled (compileAsync) beside the frames, then one frame drawn out of sight into the caller's
// target (which its next frame clears). From then nothing more is compiled or uploaded on a frame that shows (the
// brief's Rules: without it the badger's first frame took about 350 ms and failed the box). A load that is still
// running when the caller moves on (stale(), or a dispose) is dropped, and what it made is freed.
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { DataTexture, RGBAFormat, UnsignedByteType, Vector2 } from './vendor/three.module.js';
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
  let triangles = 0, vertices = 0, meshes = 0, bones = 0; const textures = new Set(), materials = new Set();
  root.traverse(o => {
    if (!o.isMesh) return;
    meshes++; const g = o.geometry;
    triangles += (g.index ? g.index.count : g.attributes.position.count) / 3; vertices += g.attributes.position.count;
    if (o.isSkinnedMesh) bones = Math.max(bones, o.skeleton.bones.length);
    for (const m of [].concat(o.material)) { materials.add(m); for (const t of texturesOf(m)) textures.add(t); }
  });
  return { triangles, vertices, meshes, bones, materials: materials.size,
    textures: [...textures].map(t => ({ name: t.name, size: t.image ? [t.image.width, t.image.height] : null })) };
}

/** frees what a loaded file made (geometry, materials, textures) */
export function freeTiger(root) {
  root.traverse(o => {
    if (!o.isMesh) return;
    o.geometry.dispose();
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
 * → { root, counts, stats } with root in `scene` and shown; stats: { tasks, longestMs, ms, steps, stepMs, loadMs }.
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
    if (!await slot('hidden frame', () => {
      root.visible = true; renderer.setRenderTarget(target());
      try { renderer.render(scene, camera); } finally { renderer.setRenderTarget(null); }
    })) return drop();
  } catch (e) {
    renderer.setRenderTarget(null); drop(); throw e;
  }
  stats.ms = now() - t0;
  return { root, counts: countsOf(root), stats };
}
