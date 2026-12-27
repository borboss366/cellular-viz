// 47 · the placeholder test (#609, the brief's "Before stage 2"): plain shapes of the Blender jungle's budget, drawn in
// 47's own frame (its target, its camera, its render scale, before its final pass), so the box can time the GPU cost
// of the models before any are made. The models will replace 47's leaf cards, so with the switch on 47 hides them;
// its tiger card, eyes, drips and final pass stay. Off unless ?placeholder= names parts: then nothing here is built
// and 47 makes exactly today's GL calls (the frozen record, qa/runner/test/frozen-three.test.mjs).
//   ?placeholder=all                                  every part
//   ?placeholder=leaves,skin,set,shadow,backdrop      any of them (a comma list; unknown names are left out)
// The parts, at the budget's size for the whole frame at density 1 (300,000 triangles):
//   leaves    246 leaves (47's layout at the knob's top): the front three layers' 60 at 1,500 triangles, the deep 186
//             at 400 (164,400); each leaf two single-sided shells a thickness apart (stage 1's solidified blade, whose
//             dark underside shows where a tip rolls over), half its triangles a shell; four shape keys each, every
//             leaf its own mix each frame (InstancedMesh.setMorphAt)
//   skin      the tiger: one skinned mesh, 45,056 triangles, 48 bones in a chain (four weights a vertex, two in use),
//             every bone moved each frame
//   set       trunks, vines, ground: 8 plain trunks, 90,112 triangles, still
//   shadow    one 2048 shadow map from the moon (three's default PCF): the trunks, the tiger and the leaves cast
//             and receive; the backdrop (unlit) does neither
//   backdrop  one 2048x1152 texture (mipmapped) on a card behind the deepest layer
// Lit plainly (Lambert, the moon and a faint fill): a cost, not a look.
import {
  Group, Mesh, InstancedMesh, SkinnedMesh, Skeleton, Bone, PlaneGeometry, CylinderGeometry, MeshLambertMaterial, MeshBasicMaterial,
  DirectionalLight, AmbientLight, DataTexture, SRGBColorSpace, LinearMipmapLinearFilter, LinearFilter, RGBAFormat, Float32BufferAttribute,
  Uint16BufferAttribute, Uint32BufferAttribute, BufferGeometry, Object3D, Color,
} from './vendor/three.module.js';
import { compileGuard } from './host/three-kit.js';   // the warm's compileAsync answer, dropped when it comes too late
import * as M from './47-tiger-leaves-math.mjs';

export const PARTS = ['leaves', 'skin', 'set', 'shadow', 'backdrop'];
// FRONT, DEEP: quads across and along one shell of a leaf (two shells: 2 x 25 x 15 x 2 = 1,500 triangles, 2 x 10 x 10 x 2
// = 400); THICK: the shells' distance as a share of the leaf's length (leaves.py's THICK; each instance's z scale is
// its length)
export const SIZE = { FRONT: [25, 15], DEEP: [10, 10], THICK: 0.01, KEYS: 4, SKIN: { RADIAL: 64, ALONG: 352, BONES: 48 }, TRUNKS: 8, TRUNK: [32, 176], SHADOW: 2048, TEX: [2048, 1152] };

/** '?placeholder=' → the parts asked for, a list (null when none) */
export function partsOf(raw) {
  if (!raw) return null;
  const asked = raw === 'all' ? PARTS : String(raw).split(',');
  const want = PARTS.filter(p => asked.includes(p));   // each part once, in PARTS' order, a new list
  return want.length ? want : null;   // a plain list: the host passes it through the controls
}

// a leaf: base at the origin, up +y to 1, across x -0.5..0.5, two shells: the front facing +z and the back THICK behind
// it facing -z, each single-sided (the skill's 1a: wound outward, no DoubleSide). Four shape keys, the same offsets on
// both shells so they bend together: push (bent back), gust (sideways), droop (tip down and in), curl (edges forward)
function leafGeometry([sx, sy]) {
  const f = new PlaneGeometry(1, 1, sx, sy); f.translate(0, 0.5, 0);
  const fp = f.attributes.position.array, fn = f.attributes.normal.array, fu = f.attributes.uv.array, fi = f.index.array, n = fp.length / 3;
  const pos = new Float32Array(6 * n), nor = new Float32Array(6 * n), uv = new Float32Array(4 * n), idx = new Uint32Array(2 * fi.length);
  pos.set(fp); nor.set(fn); uv.set(fu, 0); uv.set(fu, 2 * n); idx.set(fi);
  for (let i = 0; i < n; i++) { pos[3 * (n + i)] = fp[3 * i]; pos[3 * (n + i) + 1] = fp[3 * i + 1]; pos[3 * (n + i) + 2] = -SIZE.THICK; nor[3 * (n + i) + 2] = -1; }
  for (let t = 0; t < fi.length; t += 3) { idx[fi.length + t] = fi[t] + n; idx[fi.length + t + 1] = fi[t + 2] + n; idx[fi.length + t + 2] = fi[t + 1] + n; }   // the back wound the other way
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2)); g.setIndex(new Uint32BufferAttribute(idx, 1));
  const keys = [[], [], [], []];
  for (let i = 0; i < 2 * n; i++) {
    const x = pos[3 * i], y = pos[3 * i + 1], yy = y * y;
    keys[0].push(0, 0, -0.35 * yy); keys[1].push(0.3 * yy, 0, 0); keys[2].push(0, -0.2 * yy, -0.2 * yy); keys[3].push(0, 0, 0.25 * x * x);
  }
  g.morphAttributes.position = keys.map(k => new Float32BufferAttribute(k, 3));
  g.morphTargetsRelative = true;
  f.dispose();
  return g;
}

// the tiger: a tube along x, 48 bones end to end, each vertex weighted to its two nearest
function tigerGeometry({ RADIAL, ALONG, BONES }, len) {
  const g = new CylinderGeometry(0.32, 0.26, len, RADIAL, ALONG, true); g.rotateZ(-Math.PI / 2);
  const p = g.attributes.position, idx = [], w = [];
  for (let i = 0; i < p.count; i++) {
    const t = Math.min(0.9999, Math.max(0, (p.getX(i) + len / 2) / len)) * (BONES - 1), b = Math.floor(t), f = t - b;
    idx.push(b, Math.min(BONES - 1, b + 1), 0, 0); w.push(1 - f, f, 0, 0);
  }
  g.setAttribute('skinIndex', new Uint16BufferAttribute(idx, 4)); g.setAttribute('skinWeight', new Float32BufferAttribute(w, 4));
  return g;
}

// a seeded night-jungle-ish picture, 8-bit sRGB: dark greens in soft blobs (no file: the real one is Blender's). Its
// pixels are made in bands of BAND rows, one band a task (all of them at once: 62 ms on the Mac, #639's hitch)
const BAND = 128;
function backdropTexture([w, h]) {
  const d = new Uint8Array(w * h * 4);
  const band = y0 => {
    for (let y = y0; y < Math.min(h, y0 + BAND); y++) for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h, s = Math.sin(u * 23.1 + Math.sin(v * 7.3) * 2) * Math.sin(v * 17.7 + Math.cos(u * 5.1) * 3);
      const k = 4 * (y * w + x), g = Math.max(0, s) * 40 * (1 - v * 0.6);
      d[k] = g * 0.25; d[k + 1] = g; d[k + 2] = g * 0.45; d[k + 3] = 255;
    }
  };
  const t = new DataTexture(d, w, h, RGBAFormat); t.colorSpace = SRGBColorSpace;
  t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter;
  const bands = [];
  for (let y0 = 0; y0 < h; y0 += BAND) bands.push(() => { band(y0); if (y0 + BAND >= h) t.needsUpdate = true; });   // uploaded once whole
  return { tex: t, bands };
}

/**
 * the parts for `scene` (47's), made in steps; → { counts, ready, build(), warm(…), update(t), dispose() }.
 * Nothing is made until build() (node: every step at once) or warm() (the page, #639): one step a task, then the
 * programs compiled (compileAsync) and the textures uploaded, then one frame drawn out of sight into 47's target (which
 * its next frame clears), so the shadow map's programs, the morph and bone textures and the shadow map are made then.
 * Until then the parts are hidden and the shadow map is off; from then `ready` is true and nothing more is made on a
 * drawn frame. Built on its first drawn frame instead, the box's clock booked a click late: a 375 ms frame (#639)
 */
export function makePlaceholder(parts, { scene, renderer, seed = 1 }) {
  const root = new Group(); root.name = 'placeholder'; root.visible = false; scene.add(root);
  const geos = [], mats = [], texs = [], owned = [], tick = [], steps = [];   // owned: objects with their own GPU textures (morphs, bones)
  const has = p => parts.includes(p), shadow = has('shadow');
  const mat = (hex, o = {}) => { const m = new MeshLambertMaterial({ color: new Color(hex), ...o }); mats.push(m); return m; };
  const add = (o, cast = true) => { o.castShadow = shadow && cast; o.receiveShadow = shadow; o.frustumCulled = false; root.add(o); return o; };
  const counts = { triangles: 0, draws: 0 };
  const tris = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
  let ready = false, live = false;
  const guard = compileGuard();   // one warm a placeholder; dispose drops it (the kit's generation, as 44's ?rider=glb steps)
  const goLive = () => { root.visible = true; if (shadow) renderer.shadowMap.enabled = true; live = true; };

  const moon = new DirectionalLight(0xbfdcff, 1.6); moon.position.set(-2, 8, 8); root.add(moon); root.add(moon.target);   // above and in front, so the faces the camera sees are lit
  root.add(new AmbientLight(0x203028, 0.6));
  if (shadow) {
    moon.castShadow = true; moon.shadow.mapSize.set(SIZE.SHADOW, SIZE.SHADOW); moon.shadow.bias = -0.0005; moon.shadow.normalBias = 0.02;
    const c = moon.shadow.camera; c.left = -10; c.right = 10; c.top = 8; c.bottom = -8; c.near = 1; c.far = 30; c.updateProjectionMatrix();
  }

  if (has('leaves')) {
    const L = M.layoutOf(seed), dummy = new Object3D(), keyer = { morphTargetInfluences: new Array(SIZE.KEYS).fill(0) };
    for (const [front, size] of [[true, SIZE.FRONT], [false, SIZE.DEEP]]) steps.push([front ? 'leaves front' : 'leaves deep', () => {
      const ls = L.filter(l => (l.layer < 3) === front), g = leafGeometry(size); geos.push(g);
      const im = add(new InstancedMesh(g, mat(front ? '#1d5236' : '#0e2a1c'), ls.length)); owned.push(im);
      ls.forEach((l, i) => {
        dummy.position.set(l.x, l.y, l.z); dummy.rotation.set(0, 0, l.ang); dummy.scale.set(l.wid, l.len, l.len); dummy.updateMatrix();   // z by the length too: THICK and the bends are shares of it
        im.setMatrixAt(i, dummy.matrix); im.setMorphAt(i, keyer);
      });
      counts.triangles += tris(g) * ls.length; counts.draws++;
      tick.push(t => {
        ls.forEach((l, i) => {
          const s = l.seed;
          for (let k = 0; k < SIZE.KEYS; k++) keyer.morphTargetInfluences[k] = 0.5 + 0.5 * Math.sin(t * (1.1 + 0.3 * k) + s + k);
          im.setMorphAt(i, keyer);
        });
        im.morphTexture.needsUpdate = true;
      });
    }]);
  }

  if (has('skin')) steps.push(['skin', () => {
    const S = SIZE.SKIN, len = 3.6, g = tigerGeometry(S, len); geos.push(g);
    const bones = []; let prev = null;
    for (let b = 0; b < S.BONES; b++) {
      const bone = new Bone(); bone.position.x = b === 0 ? -len / 2 : len / (S.BONES - 1);
      if (prev) prev.add(bone); bones.push(bone); prev = bone;
    }
    const sk = add(new SkinnedMesh(g, mat('#e8862a')));
    const skel = new Skeleton(bones); sk.add(bones[0]); sk.bind(skel); owned.push(skel);
    sk.position.set(-2.2, -1.2, M.TIGER_Z.DROP);   // 47's drop place, the body above its ground (-2.25)
    counts.triangles += tris(g); counts.draws++;
    tick.push(t => bones.forEach((b, i) => { b.rotation.z = 0.02 * Math.sin(t * 3 + i * 0.4); b.rotation.y = 0.015 * Math.cos(t * 2 + i * 0.3); }));
  }]);

  if (has('set')) steps.push(['set', () => {
    const [rad, along] = SIZE.TRUNK, g = new CylinderGeometry(0.22, 0.32, 14, rad, along, true); geos.push(g);
    const m = mat('#161a14');
    for (let i = 0; i < SIZE.TRUNKS; i++) {
      const z = -2.5 - 2.5 * ((i * 0.37) % 1), x = -7 + 14 * (i + 0.5) / SIZE.TRUNKS;
      const tr = add(new Mesh(g, m)); tr.position.set(x, 2, z); tr.rotation.z = 0.08 * Math.sin(i * 2.1);
      counts.triangles += tris(g); counts.draws++;
    }
  }]);

  if (has('backdrop')) {
    const { tex, bands } = backdropTexture(SIZE.TEX); texs.push(tex);
    steps.push(...bands.map((f, i) => [`backdrop band ${i + 1}`, f]), ['backdrop card', () => {
      const z = -6, hh = M.halfH(z) * 1.05, g = new PlaneGeometry(2 * hh * 16 / 9, 2 * hh); geos.push(g);
      const m = new MeshBasicMaterial({ map: tex }); mats.push(m);
      const card = add(new Mesh(g, m), false); card.position.set(0, 0, z); card.receiveShadow = false;   // unlit: shadows would not show on it
      counts.triangles += 2; counts.draws++;
    }]);
  }

  counts.parts = parts.slice();
  const stats = { tasks: 0, longestMs: 0, ms: 0, steps: [] };   // steps: each task's name, in order
  return {
    counts, stats,
    get ready() { return ready; },
    /** every step now, the parts shown and the shadow map on (node's tests: no renderer to warm) */
    build() { for (const [, f] of steps.splice(0)) f(); goLive(); ready = true; },
    /**
     * the page: each step in its own task, then the programs, the textures and one hidden frame. target: () => 47's
     * render target as it is then (a resize makes a new one); stale: () => true once 47 has moved on (a dispose, an init)
     */
    async warm({ camera, target, stale = () => false, task = () => new Promise(r => setTimeout(r, 0)), now = () => performance.now() }) {
      const my = guard.next(), t0 = now(), gone = () => !guard.current(my) || stale();
      const slot = async (name, f) => { await task(name); if (gone()) return false; const a = now(); f(); const ms = now() - a; stats.tasks++; stats.steps.push(name); stats.longestMs = Math.max(stats.longestMs, ms); return true; };
      for (const [name, f] of steps.splice(0)) if (!await slot(name, f)) return;
      // the programs as they will draw: the parts shown and the shadow map on while three works out what it needs (it
      // takes the lights from the shown objects), hidden again while they compile beside the frames
      let compiling = null;
      if (!await slot('compile', () => { goLive(); renderer.setRenderTarget(target()); compiling = renderer.compileAsync(scene, camera); renderer.setRenderTarget(null); root.visible = false; renderer.shadowMap.enabled = false; live = false; })) return;
      let compiled = false, failed = null;
      await guard.settle(compiling, my, () => !stale(), () => { compiled = true; }, e => { failed = e; });
      if (failed) throw new Error(failed);
      if (!compiled) return;   // disposed, or 47 moved on, while it compiled
      for (const t of texs) if (!await slot('upload backdrop', () => renderer.initTexture(t))) return;
      // r187 (vendor/three.core.js): a Skeleton has no isSkeleton flag, and its bone texture is made by render() only
      // when missing; setMorphAt leaves the morph texture at version 0, which initTexture skips (setTexture2D uploads
      // only at version > 0). So each is made and marked here, and uploaded in its own task
      for (const o of owned) if (!await slot(o instanceof Skeleton ? 'upload bones' : 'upload morphs', () => {
        if (o instanceof Skeleton) { if (o.boneTexture === null) o.computeBoneTexture(); renderer.initTexture(o.boneTexture); }
        else if (o.morphTexture) { o.morphTexture.needsUpdate = true; renderer.initTexture(o.morphTexture); }
      })) return;
      // the one hidden frame: the shadow map's own programs and its 2048 target are made here, out of sight
      if (!await slot('hidden frame', () => { goLive(); this.update(0); renderer.setRenderTarget(target()); renderer.render(scene, camera); renderer.setRenderTarget(null); })) return;
      stats.ms = now() - t0; ready = true;
    },
    update(t) { if (live) for (const f of tick) f(t); },
    dispose() {
      guard.drop(); ready = false;
      scene.remove(root); for (const g of geos) g.dispose(); for (const m of mats) m.dispose(); for (const x of texs) x.dispose(); for (const o of owned) o.dispose();
      if (shadow) { moon.shadow.dispose(); renderer.shadowMap.enabled = false; }
    },
  };
}
