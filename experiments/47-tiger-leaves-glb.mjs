// 47 · the Blender path (#609, docs/CELLULAR_VIZ_BRIEF_BLENDER_TIGER.md): stage 4's module, `?jungle=glb`, imported only
// then. Stage 2a puts in its first piece, the tiger's loader, used today by tools/blender/47-tiger/turntable.html; the
// scene does not import this file yet, so 47 and its frozen record are unchanged.
//
// loadTiger: the file (tools/blender/47-tiger/export.py's tiger.glb) fetched and parsed, then warmed the way #639 warms
// the placeholder and #631 the badger, one step a task while the picture stays black: its textures uploaded one to a
// task, its programs compiled (compileAsync) beside the frames, then one frame drawn out of sight into the caller's
// target (which its next frame clears). From then nothing more is compiled or uploaded on a frame that shows (the
// brief's Rules: without it the badger's first frame took about 350 ms and failed the box). A load that is still
// running when the caller moves on (stale(), or a dispose) is dropped, and what it made is freed.
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { compileGuard } from './host/three-kit.js';   // the warm's late compileAsync answer dropped (#635: on the kit)

/** every texture a material holds (three's map slots) */
export function texturesOf(m) {
  return ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'bumpMap']
    .map(k => m[k]).filter(t => t && t.isTexture);
}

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
    for (const m of [].concat(o.material)) { for (const t of texturesOf(m)) t.dispose(); m.dispose(); }
  });
  if (root.parent) root.parent.remove(root);
}

/**
 * url: the .glb; renderer, scene, camera: the caller's; target: () => its render target as it is then (null: the
 * canvas, for a page that clears it before it shows anything). stale: () => true once the caller has moved on.
 * parse: (bytes, base) => the parsed glTF (GLTFLoader's parseAsync; a test's stand-in adds what node cannot decode).
 * guard, my: the caller's compileGuard and its ticket for this load (the webgl-scene skill, 1a): a later
 * guard.next() or guard.drop() leaves this load as stale() does; without them the load has a guard of its own.
 * → { root, counts, stats } with root in `scene` and shown; stats: { tasks, longestMs, ms, steps, stepMs, loadMs }.
 * A stale load resolves null and leaves nothing behind; one that throws (the fetch, the parse, an upload, the compile,
 * the frame) frees what it made, gives the canvas back, and rethrows.
 */
export async function loadTiger({ url, renderer, scene, camera, target = () => null, stale = () => false,
  guard = compileGuard(), my = undefined, parse = (bytes, base) => new GLTFLoader().parseAsync(bytes, base),
  task = () => new Promise(r => setTimeout(r, 0)), now = () => performance.now(), fetchBytes = u => fetch(u).then(r => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.arrayBuffer(); }) }) {
  if (my === undefined) my = guard.next();
  const t0 = now(), stats = { tasks: 0, longestMs: 0, ms: 0, loadMs: 0, steps: [], stepMs: [] };
  let root = null;
  const gone = () => !guard.current(my) || stale();
  const drop = () => { if (root) freeTiger(root); root = null; return null; };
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
    for (const t of textures) if (!await slot(`upload ${t.name || 'texture'}`, () => renderer.initTexture(t))) return drop();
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
