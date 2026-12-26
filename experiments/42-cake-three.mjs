// 42 · Cake Three: 35's strawberry cake built again with three.js (#551), beside the ray-marched one. A #85 module
// (init / resize / frame / press / release / dispose / reset, qa), hosted by scene-host.js with no page of its own:
// scene.html?s=42-cake-three. Its adapter is the HOST export at the end; knobs, triggers and controls are 35's, so the
// two cakes are played the same way.
// three.js r187 (npm three@0.187.0), vendored flat in experiments/vendor/ (three.module.js + three.core.js, the MIT
// licence as three.LICENSE): flat because the stage's server (qa/conduct-serve.mjs) serves one folder level only. One add-on, only on the ?cake=glb path: GLTFLoader with the two utils it imports (#609, below). The exception to the scene skill's "no library" is #551's, for this scene only.
// The look is 35's (.claude/skills/webgl-scene/SKILL.md, section 1; from the user's cake video of 6-8 Dec):
//   reference  a beige buttercream party cake on a dark plate, a bakery advert at night: frosting rosettes and four
//              strawberries on top, two layers of strawberry jam and cream inside; with no knife it cracks itself to
//              the music, in half, quarters, 8ths and 16ths, and the pieces hop apart to show the inside, then jump
//              back together
//   palette    a dark plum room #160a22 (true black at the corners); the cake beige #d9b88f with jam red #c8102e and
//              strawberries #d90a1f; lights pink #ff4d9e (rim) and blue #4fa0ff (fill); the bokeh lights behind are
//              pink, blue and amber. The colour knob turns it to candlelight: amber rim #ffa040, ember fill #b03a2e
//   light      a warm key from above left with soft shadows, a pink rim light from behind that outlines the cake; the
//              bright things are the frosting's lit side, the jam's gloss and the bokeh
//   motion     within a beat: the cake (or each piece) hops and lands with a squash and a wobble; across a bar: the
//              cake cracking along its lines on the beats, the pieces hopping in turn; across the 20-bar cycle: whole,
//              halves, quarters, 8ths, 16ths, then whole again, with the camera turning once round the plate
//   kick       the landing squash and the rim light's glow on each kick, the bokeh lights flare on each section's
//              first beat. No beat: no hops; the music's own kicks wobble the cake, the cuts still follow the clock
// The choreography is 35's maths (35-strawberry-cake-math.mjs) through 42-cake-three-math.mjs; only the drawing differs.
// Drawing: a three.js scene (the pieces as lathe sectors of frosting with their cut faces in layers, rosettes and
// strawberries riding on the piece they sit on, a plate, a table, crumbs; a key, a rim and a fill light, a soft
// shadow map, a small generated environment for the gloss, bokeh sprites behind) rendered into a 4x multisampled
// half-float target at the render scale (?renderScale=, 0.25 to 1, default 0.5: half scale, as 35; ?renderScale=1 is full scale), then one final pass to the canvas: vignette, the fade
// after a seek, tone mapping, sRGB, ±0.5/255 dither.
// ?cake=glb (#609, a test): the pieces, their decorations and the plate come from a file made in Blender
// (experiments/assets/42/cake.glb, by tools/blender/42-cake.py; docs/scenes/42-cake-three.md), loaded by three's vendored
// GLTFLoader; everything else (the lights, the camera, the room, the bokeh, the controls, the choreography, the final
// pass) is the same code. Default: 42's own cake, built here, and no file loaded.
// Colour: the working space is three's linear sRGB; the output colour space is SRGBColorSpace and the tone mapping is
// ACESFilmicToneMapping (exposure = the intensity macro), both applied in the final pass only (three does neither
// when it renders into a target). The canvas is opaque (the host's context: alpha false).
import {
  WebGLRenderer, WebGLRenderTarget, Scene, PerspectiveCamera, Group, Mesh, InstancedMesh, Sprite,
  BufferGeometry, Float32BufferAttribute, LatheGeometry, SphereGeometry, CylinderGeometry, CircleGeometry, PlaneGeometry, BoxGeometry,
  MeshPhysicalMaterial, MeshStandardMaterial, MeshLambertMaterial, MeshBasicMaterial, SpriteMaterial,
  DirectionalLight, HemisphereLight, Fog, PMREMGenerator, DataTexture, Color, Vector2, Matrix4, Quaternion, Vector3,
  ACESFilmicToneMapping, SRGBColorSpace, PCFShadowMap, UnsignedByteType, AdditiveBlending, DoubleSide, FrontSide, BackSide,
  RGBAFormat, LinearFilter, NoColorSpace, REVISION,
} from './vendor/three.module.js';
import { trackGL, makeTargets, floatTargets, finalPass, compileGuard, HASH12, DITHER } from './host/three-kit.js';
import { M, createStepper, pieceSpan, ownerOf, placement, eyeOf } from './42-cake-three-math.mjs';

export const THREE_REVISION = '187';
const R = 1, H = 0.9, ROUND = 0.07, SKIN = 0.045;
const BASE_Y = M.BASE_Y, PLATE_R = M.PLATE_R;
// the inside, bottom to top: [top y, kind]
// two fillings, each a thick jam band between two of cream, as wide as 35's read at the capture size
const LAYERS = [[0.2, 'sponge'], [0.235, 'cream'], [0.32, 'jam'], [0.355, 'cream'], [0.52, 'sponge'], [0.555, 'cream'], [0.64, 'jam'], [0.675, 'cream'], [0.84, 'sponge'], [H, 'frost']];
const HEX = { frost: '#d9b88f', sponge: '#f2deb4', cream: '#fff4e4', jam: '#c8102e', berry: '#d90a1f', plate: '#3b2a35', table: '#3a1c40' };
const N_BOKEH = 18;
// the passes, each a camera layer (three has no light linking; a light lights what its layer shares with the camera):
// the table (no rim), the bokeh (no depth test, over the table's far end), the plate (no rim: it glared), the cake
const L = { CAKE: 0, TABLE: 1, BOKEH: 2, PLATE: 3 };
// the room's colour as the clear colour and the fog: 35's #160a22, lifted so it still reads plum after ACES and the vignette
const ROOM_K = 3;
// the bokeh ride with the camera at this depth, across the frame's upper part (camera space, the frame's half-height
// at this depth is about 5.4)
const BOKEH_Z = 20, BOKEH_X = 12;
const PASSES = [L.TABLE, L.BOKEH, L.PLATE, L.CAKE];

// ---------------------------------------------------------------- geometry
// the frosting's outline (radius, y), bottom to top: the side, a rounded top edge, the top
function profile() {
  const pts = [new Vector2(R, 0), new Vector2(R, H - ROUND)];
  for (let i = 1; i <= 6; i++) { const a = (i / 6) * Math.PI / 2; pts.push(new Vector2(R - ROUND + ROUND * Math.cos(a), H - ROUND + ROUND * Math.sin(a))); }
  pts.push(new Vector2(0, H));
  return pts;
}
const rOf = y => (y <= H - ROUND ? R : R - ROUND + Math.sqrt(Math.max(0, ROUND * ROUND - (y - (H - ROUND)) ** 2)));
// one piece's shell: LatheGeometry turns phi from +z towards +x (x = r sin phi, z = r cos phi), our angle a from +x
// towards +z (x = cos a, z = sin a), so phi = pi/2 - a
function shellGeometry(a0, a1) {
  const segs = Math.max(4, Math.ceil(96 * (a1 - a0) / (2 * Math.PI)));
  return new LatheGeometry(profile(), segs, Math.PI / 2 - a1, a1 - a0);
}
// the two cut faces of a piece, in flat bands; the jam in its own geometry (its own glossy material)
function faceGeometries(a0, a1) {
  const crumb = { p: [], n: [], c: [] }, jam = { p: [], n: [] };
  const col = Object.fromEntries(Object.entries(HEX).map(([k, h]) => [k, new Color(h)]));
  const quad = (g, a, nrm, r0, y0, y1, ry0, ry1, c, flip) => {
    const ca = Math.cos(a), sa = Math.sin(a);
    // corners: (r0, y0) (ry0, y0) (ry1, y1) (r0, y1); the outer radius follows the rounded edge (ry0, ry1). In this order a
    // triangle faces (-sin a, 0, cos a): the a1 face; the a0 face is wound the other way
    const P = [[r0 * ca, y0, r0 * sa], [ry0 * ca, y0, ry0 * sa], [ry1 * ca, y1, ry1 * sa], [r0 * ca, y1, r0 * sa]];
    for (const i of flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) { g.p.push(...P[i]); g.n.push(...nrm); if (c) g.c.push(c.r, c.g, c.b); }
  };
  for (const [a, nrm, flip] of [[a0, [Math.sin(a0), 0, -Math.cos(a0)], true], [a1, [-Math.sin(a1), 0, Math.cos(a1)], false]]) {
    let y0 = 0;
    for (const [y1, kind] of LAYERS) {
      const rows = Math.max(1, Math.ceil((y1 - y0) / 0.03));
      for (let i = 0; i < rows; i++) {
        const ya = y0 + (y1 - y0) * i / rows, yb = y0 + (y1 - y0) * (i + 1) / rows, ra = rOf(ya), rb = rOf(yb);
        if (kind === 'frost') { quad(crumb, a, nrm, 0, ya, yb, ra, rb, col.frost, flip); continue; }
        const inner = Math.min(ra, rb) - SKIN;
        if (kind === 'jam') quad(jam, a, nrm, 0, ya, yb, inner, inner, null, flip);
        else quad(crumb, a, nrm, 0, ya, yb, inner, inner, col[kind], flip);
        quad(crumb, a, nrm, inner, ya, yb, ra, rb, col.frost, flip);   // the frosting's skin round the outside
      }
      y0 = y1;
    }
  }
  const make = g => {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(g.p, 3)); geo.setAttribute('normal', new Float32BufferAttribute(g.n, 3));
    if (g.c) geo.setAttribute('color', new Float32BufferAttribute(g.c, 3));
    return geo;
  };
  return { crumb: make(crumb), jam: make(jam) };
}
// a piped rosette: a squat dome with eight twisted ridges
function rosetteGeometry() {
  const g = new SphereGeometry(0.085, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), u = y / 0.085, ph = Math.atan2(z, x);
    const k = (1 + 0.22 * Math.cos(8 * ph + 6 * u) * (1 - u * 0.6)) * (1 - 0.35 * u * u);
    p.setXYZ(i, x * k, y * 1.25 + 0.02 * u * u * u, z * k);
  }
  g.computeVertexNormals();
  return g;
}
// a strawberry, tip up: a sphere drawn in towards the top, a little flat underneath
function berryGeometry() {
  const g = new SphereGeometry(0.13, 36, 24), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), u = (y / 0.13 + 1) / 2;
    const k = 1 - 0.62 * u ** 1.6;
    p.setXYZ(i, x * k, (y < 0 ? y * 0.55 : y * 1.35) + 0.07, z * k);
  }
  g.computeVertexNormals();
  return g;
}
// 42's own cake (the default), into scene: every stage's pieces, built once (only the current stage is shown), and the
// plate. Its geometries and materials go through G and Mt, in the order they always had (the frozen record's dispose)
function codeCake(scene, G, Mt, stages, { frost, inside, jamM, berryM }) {
  const rosette = G(rosetteGeometry()), berry = G(berryGeometry());
  for (const n of M.STAGES) {
    const group = new Group(); group.visible = false; group.position.y = BASE_Y; scene.add(group);
    const pieces = [];
    for (let k = 0; k < n; k++) {
      const [a0, a1] = pieceSpan(n, k), pg = new Group(); group.add(pg);
      const shell = new Mesh(G(shellGeometry(a0, a1)), frost), faces = faceGeometries(a0, a1);
      const crumb = new Mesh(G(faces.crumb), inside), jam = new Mesh(G(faces.jam), jamM);
      for (const m of [shell, crumb, jam]) { m.castShadow = true; m.receiveShadow = true; pg.add(m); }
      pieces.push(pg);
    }
    // 16 rosettes round the rim and 4 strawberries, each on the piece it sits on (the 16ths nest in every stage)
    for (let j = 0; j < 16; j++) {
      const a = pieceSpan(16, j).reduce((s, x) => s + x) / 2, m = new Mesh(rosette, frost);
      m.position.set(0.86 * Math.cos(a), H - 0.005, 0.86 * Math.sin(a)); m.rotation.y = -a + 0.3 * j; m.castShadow = true;
      pieces[ownerOf(j, n)].add(m);
    }
    for (let q = 0; q < 4; q++) {
      const j = 4 * q + 1, a = pieceSpan(16, j).reduce((s, x) => s + x) / 2, m = new Mesh(berry, berryM);
      m.position.set(0.5 * Math.cos(a), H, 0.5 * Math.sin(a)); m.rotation.set(0.12 * Math.sin(q * 2.1), q * 1.3, 0.15 * Math.cos(q * 1.7)); m.castShadow = true;
      pieces[ownerOf(j, n)].add(m);
    }
    stages[n] = { group, pieces };
  }
  // the plate
  const plate = new Mesh(G(new CylinderGeometry(PLATE_R, PLATE_R - 0.05, BASE_Y, 96)), Mt(new MeshPhysicalMaterial({ color: new Color(HEX.plate), roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.12 })));
  plate.position.y = BASE_Y / 2; plate.receiveShadow = true; plate.castShadow = true; plate.layers.set(L.PLATE); scene.add(plate);
}

// ?cake=glb (#609): the Blender-made cake, experiments/assets/42/cake.glb (made by tools/blender/42-cake.py; cake.json
// beside it), loaded by three's GLTFLoader, vendored flat at r187 beside three (vendor/GLTFLoader.js and the two utils
// it imports, each one's import of the bare name three changed to ./three.module.js). Imported only on this path: the default
// loads nothing more
export const GLB_URL = new URL('./assets/42/cake.glb', import.meta.url).href;
export async function loadCakeGlb(url = GLB_URL) {
  const { GLTFLoader } = await import('./vendor/GLTFLoader.js');
  return new GLTFLoader().loadAsync(url);
}
// every texture a material holds (map, normalMap, ...)
const texturesOf = m => Object.values(m).filter(v => v && v.isTexture);
// an ImageBitmap is freed only by close(); anything else with a close() is closed the same way
const closeImage = img => { if (img && typeof img.close === 'function') { img.close(); return 1; } return 0; };
// a loaded file never placed in the scene (a dispose or a new init while it loaded, or a file attachGlb refused): its
// geometries, materials and textures disposed, its bitmaps closed. -> the number of bitmaps closed
export function freeCakeGlb(gltf) {
  const geos = new Set(), mats = new Set(), texs = new Set(), imgs = new Set();
  gltf.scene.traverse(o => { if (!o.isMesh) return; geos.add(o.geometry); for (const m of [].concat(o.material)) mats.add(m); });
  for (const m of mats) for (const t of texturesOf(m)) { texs.add(t); if (t.image) imgs.add(t.image); }
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
  for (const t of texs) t.dispose();
  let n = 0;
  for (const i of imgs) n += closeImage(i);
  return n;
}
// the file's 16 wedges (wedge00..15, wedge j on 16th j, its rosette and strawberry its children) into every stage's
// pieces as 42's ownerOf groups them, and its plate. The surfaces are 42's materials, matched by the file's material
// names, each with the file's baked shading (one 1024 px texture of soft occlusion, linear) as its map
const GLB_MATS = { seed: '#e8c050', leaf: '#3f7a2a' };
const GLB_NAMES = ['frost', 'sponge', 'cream', 'jam', 'berry', 'seed', 'leaf', 'plate'];
function attachGlb(B, gltf) {
  const root = gltf.scene, { G, Mt } = B;
  // the whole file checked before anything is changed or made, so a file refused here is still whole for freeCakeGlb
  // and 42's own materials are untouched
  const wedges = Array.from({ length: 16 }, (_, j) => root.getObjectByName(`wedge${String(j).padStart(2, '0')}`));
  const plate = root.getObjectByName('plate');
  if (wedges.some(w => !w) || !plate) throw new Error('42 cake glb: the file has not 16 wedges and a plate');
  root.traverse(o => { if (o.isMesh && !GLB_NAMES.includes(o.material.name)) throw new Error(`42 cake glb: no material for "${o.material.name}"`); });
  let ao = null;
  root.traverse(o => { if (o.isMesh && !ao && o.material.map) ao = o.material.map; });
  if (ao) { ao.colorSpace = NoColorSpace; B.own.texs.push(ao); }
  const { frost, jamM, berryM } = B.mats, map = m => { m.map = ao; m.needsUpdate = true; return m; };
  const mats = {
    // the file's frosting is closed and wound outward: single-sided (42's own open lathe shells keep DoubleSide)
    frost: map(Object.assign(frost, { side: FrontSide })), jam: map(jamM), berry: map(berryM),
    sponge: map(Mt(new MeshStandardMaterial({ color: new Color(HEX.sponge), roughness: 0.85 }))),
    cream: map(Mt(new MeshStandardMaterial({ color: new Color(HEX.cream), roughness: 0.85 }))),
    seed: map(Mt(new MeshStandardMaterial({ color: new Color(GLB_MATS.seed), roughness: 0.5 }))),
    leaf: map(Mt(new MeshStandardMaterial({ color: new Color(GLB_MATS.leaf), roughness: 0.6 }))),   // the sepals are closed solids: single-sided
    plate: Mt(new MeshPhysicalMaterial({ color: new Color(HEX.plate), roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.12 })),
  };
  const fileMats = new Set(), geos = new Set();
  root.traverse(o => {
    if (!o.isMesh) return;
    const m = mats[o.material.name];
    fileMats.add(o.material); geos.add(o.geometry); o.material = m;
    let deco = false;
    for (let p = o; p; p = p.parent) if (/^(rosette|berry)/.test(p.name)) deco = true;
    o.castShadow = true; o.receiveShadow = !deco;   // as 42's own: the decorations cast, the pieces cast and receive
  });
  // the file's textures (several entries may share one ImageBitmap): disposed and their bitmaps closed in teardown,
  // since three's dispose does not close an ImageBitmap (GLTFLoader's own note)
  for (const m of fileMats) for (const t of texturesOf(m)) { if (!B.own.texs.includes(t)) B.own.texs.push(t); if (t.image) B.own.bitmaps.add(t.image); }
  for (const m of fileMats) if (!Object.values(mats).includes(m)) m.dispose();
  for (const g of geos) G(g);
  for (const n of M.STAGES) {
    const group = new Group(); group.visible = false; group.position.y = BASE_Y; B.scene.add(group);
    const pieces = Array.from({ length: n }, () => { const pg = new Group(); group.add(pg); return pg; });
    wedges.forEach((w, j) => pieces[ownerOf(j, n)].add(w.clone()));
    B.stages[n] = { group, pieces };
  }
  plate.removeFromParent();
  plate.traverse(o => o.layers.set(L.PLATE));
  B.scene.add(plate);
  B.shown = null;
}

// a soft disc with a slightly brighter edge, as an out-of-focus light looks (generated: nothing downloaded)
function bokehTexture() {
  const S = 64, d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const r = Math.hypot(x + 0.5 - S / 2, y + 0.5 - S / 2) / (S / 2);
    const disc = M.smooth(1, 0.5, r), edge = 0.75 + 0.25 * M.smooth(0.3, 0.75, r);
    const i = 4 * (y * S + x); d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.round(255 * disc * edge);
  }
  const t = new DataTexture(d, S, S, RGBAFormat, UnsignedByteType);
  t.magFilter = LinearFilter; t.minFilter = LinearFilter; t.needsUpdate = true;
  return t;
}

// the final pass (its quad and vertex shader, the hash and the dither: host/three-kit.js)
const FINAL_FS = `uniform sampler2D tScene;
uniform float uFade, uFrame;
varying vec2 vUv;
// Dave Hoskins' hash (no sin: the same on every GPU)
${HASH12}
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  // the vignette's fixed shape, the same at every size: the screen's corners at d = 1
  float d = length(vUv - 0.5) * 1.42;
  c *= mix(1.0, 0.0, smoothstep(0.42, 1.0, d));   // the corners go to black
  gl_FragColor = vec4(c * uFade, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = max(gl_FragColor.rgb + ${DITHER}, 0.0);
}`;

// the GL tracker (frees what renderer.dispose() leaves on the context): host/three-kit.js
export { trackGL };

// loadGlb: how ?cake=glb gets its file (loadCakeGlb; a test passes its own)
export function createScene({ loadGlb = loadCakeGlb } = {}) {
  let model = null;   // ?cake=glb: { kind, state, loadMs, readyMs, error }, for the gates (qa.metrics.model)
  let gl = null, R3 = null, W = 0, H_ = 0, scale = 1, target = null, targetScale = 0, floatOk = false, ready = false, readyAt = null, built = null, frames = 0, failed = null, tracked = null, leftAtDispose = 0;
  const guard = compileGuard();
  const step = createStepper();
  const qa = { view: null, metrics: {}, triggerLog: [], triggerEnv: [0, 0] };

  function build(seed, glb = false) {
    const scene = new Scene(), camera = new PerspectiveCamera(30, 16 / 9, 0.1, 60);
    const own = { geos: [], mats: [], texs: [], bitmaps: new Set() };
    const G = g => (own.geos.push(g), g), Mt = m => (own.mats.push(m), m);
    // materials: the buttercream soft with a sheen that catches the rim light; the jam and the berries glossy
    const frost = Mt(new MeshPhysicalMaterial({ color: new Color(HEX.frost), roughness: 0.62, sheen: 0.25, sheenRoughness: 0.5, sheenColor: new Color('#ff4d9e'), side: DoubleSide }));
    const inside = Mt(new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
    const jamM = Mt(new MeshPhysicalMaterial({ color: new Color(HEX.jam), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.12 }));
    const berryM = Mt(new MeshPhysicalMaterial({ color: new Color(HEX.berry), roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 }));
    // ?cake=glb: the pieces and the plate come from the Blender-made file when it has loaded (attachGlb); else 42's own
    const stages = {};
    if (!glb) codeCake(scene, G, Mt, stages, { frost, inside, jamM, berryM });

    const table = new Mesh(G(new CircleGeometry(9, 96)), Mt(new MeshLambertMaterial({ color: new Color(HEX.table) })));   // no specular: a glossy table took the lights as a glare
    // the table glows the room's colour (emissive, set each frame), so the floor of the frame reads plum, not black; the key
    // light makes a pool round the plate
    table.rotation.x = -Math.PI / 2; table.receiveShadow = true; table.layers.set(L.TABLE); scene.add(table);
    // crumbs: 35's seeded burst, as instances of one small sphere
    const crumbs = new InstancedMesh(G(new SphereGeometry(1, 10, 6)), Mt(new MeshStandardMaterial({ color: new Color(HEX.sponge), roughness: 0.9 })), M.N_CRUMBS);
    crumbs.castShadow = true; crumbs.frustumCulled = false; scene.add(crumbs);
    // the lights; their places follow the camera (key above left, rim behind, fill right) every frame
    const key = new DirectionalLight(0xffffff, 2.6), rim = new DirectionalLight(0xffffff, 2), fill = new DirectionalLight(0xffffff, 0.45);
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 4;
    Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 20 }); key.shadow.camera.updateProjectionMatrix();
    const hemi = new HemisphereLight(0xffffff, 0x000000, 0.25);
    for (const l of [key, rim, fill, hemi]) scene.add(l);
    for (const l of [key, fill, hemi]) { l.layers.enable(L.TABLE); l.layers.enable(L.PLATE); }   // the rim lights the cake only
    for (const l of [key, rim, fill]) scene.add(l.target);
    // bokeh: soft discs behind the cake across the frame's upper part, from the seed (keys from 1000: clear of the crumbs'
    // and the camera's). They ride with the camera (a group under it) and slide sideways as it turns, so they are always
    // behind, never hidden by the table; drawn without a depth test in their own pass, before the plate and the cake
    const bokehMap = bokehTexture(); own.texs.push(bokehMap);
    const bokeh = [], bokehGroup = new Group();
    scene.add(camera); camera.add(bokehGroup);
    for (let i = 0; i < N_BOKEH; i++) {
      const s = new Sprite(Mt(new SpriteMaterial({ map: bokehMap, color: 0xffffff, transparent: true, blending: AdditiveBlending, depthWrite: false, depthTest: false, fog: false })));
      const u = k => M.unit(seed, 1000 + 5 * i + k), sz = 1.6 + 2.4 * u(3);
      s.userData = { c: i % 3, base: 0.04 + 0.07 * u(4), x: -BOKEH_X + 2 * BOKEH_X * ((i + u(0)) / N_BOKEH), y: -0.6 + 6 * u(2) ** 0.8, depth: 1 + 0.25 * (u(1) - 0.5) };
      s.position.set(s.userData.x, s.userData.y, -BOKEH_Z * s.userData.depth); s.scale.set(sz, sz, 1);
      s.layers.set(L.BOKEH); bokehGroup.add(s); bokeh.push(s);
    }
    // a small generated room for the gloss: dark walls and three soft panels (warm above left, pink and blue low)
    const pmrem = new PMREMGenerator(R3), env = new Scene();
    const room = new Mesh(new BoxGeometry(20, 20, 20), new MeshBasicMaterial({ color: new Color('#0a0610'), side: BackSide })); env.add(room);
    const panels = [[[-4, 6, 3], '#fff1dc', 6, 3], [[0, 2, -8], '#ff4d9e', 3, 2], [[7, 1, 2], '#4fa0ff', 3, 1.5]].map(([p, c, s, k]) => {
      const m = new Mesh(new PlaneGeometry(s, s), new MeshBasicMaterial({ color: new Color(c).multiplyScalar(k), side: DoubleSide }));
      m.position.set(...p); m.lookAt(0, 0, 0); env.add(m); return m;
    });
    const envRT = pmrem.fromScene(env, 0.04);
    for (const m of [room, ...panels]) { m.geometry.dispose(); m.material.dispose(); }
    pmrem.dispose();
    scene.environment = envRT.texture; scene.environmentIntensity = 0.35;
    scene.background = null;   // the room is the clear colour (the passes share one clear)
    // the table fades into the room with distance, so it has no edge
    scene.fog = new Fog(0x000000, 7.5, 13);
    // the final pass: a full-screen quad of its own scene
    const fin = finalPass({ fragmentShader: FINAL_FS, uniforms: { tScene: { value: null }, uFade: { value: 0 }, uFrame: { value: 0 } } });
    const finalMat = Mt(fin.material), finalScene = fin.scene, finalCam = fin.camera; G(fin.geometry);
    return { scene, camera, own, G, Mt, mats: { frost, inside, jamM, berryM }, stages, frost, crumbs, table, key, rim, fill, hemi, bokeh, envRT, finalScene, finalCam, finalMat, room: new Color(), shown: null };
  }

  // the scene's target, checked for completeness once three has made it (host/three-kit.js): an incomplete half-float
  // target falls back to 8 bits (the final pass dithers); an incomplete 8-bit one is an error for the panic path, not a
  // black frame
  function makeTarget(w, h) {
    if (target) target.dispose();
    const made = makeTargets(R3, gl, floatOk, type => {
      target = new WebGLRenderTarget(w, h, { type, samples: 4, depthBuffer: true, stencilBuffer: false });
      target.texture.minFilter = LinearFilter; target.texture.magFilter = LinearFilter;
      return [target];
    }, () => { target.dispose(); target = null; });
    if (!made) { floatOk = false; failed = `42 cake three: the ${w}x${h} 8-bit render target is incomplete or was not made`; return false; }
    floatOk = made.float;
    return true;
  }
  function resize(w, h) {
    if (!R3 || !(w > 0 && h > 0) || failed) return;
    if (target && W === w && H_ === h && targetScale === scale) return;
    W = w; H_ = h;
    R3.setSize(w, h, false);   // false: the host owns the canvas's style; the size is the canvas's own
    if (!makeTarget(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)))) return;
    targetScale = scale;
    built.camera.aspect = w / h; built.camera.updateProjectionMatrix();
  }
  // the render scale: init takes it (half by default, as the host's own default and HOST.detail say; ?renderScale= wins), and the __qa row sets it
  function setRenderScale(s) { if (Number.isFinite(s)) { scale = Math.max(0.25, Math.min(1, s)); if (R3 && W && H_) { const w = W, h = H_; W = 0; resize(w, h); } } return scale; }

  function init(g, { width, height, seed = 1, renderScale = 0.5, cake = 'code' } = {}) {
    if (R3) dispose();   // a second init without a dispose starts clean too
    scale = Number.isFinite(+renderScale) ? Math.max(0.25, Math.min(1, +renderScale)) : 0.5;
    gl = g; ready = false; readyAt = null; failed = null; frames = 0; leftAtDispose = 0;
    const my = guard.next();
    tracked = trackGL(gl);
    try {
      start(width, height, seed, my, cake === 'glb');
    } catch (e) {
      // the host skips dispose when init throws: free what three made and give the context its own methods back
      guard.drop();
      try { teardown(); } catch (e2) { /* the first error is the one to report */ }
      throw e;
    }
  }
  function start(width, height, seed, my, glb = false) {
    floatOk = floatTargets(gl);
    R3 = new WebGLRenderer({ canvas: gl.canvas, context: gl, antialias: false, depth: true, stencil: false, alpha: false });
    R3.setPixelRatio(1);
    R3.outputColorSpace = SRGBColorSpace; R3.toneMapping = ACESFilmicToneMapping; R3.toneMappingExposure = 1;
    R3.shadowMap.enabled = true; R3.shadowMap.type = PCFShadowMap;
    // four passes into one target a frame: one clear, and the shadow map drawn once (needsUpdate in frame)
    R3.autoClear = false; R3.shadowMap.autoUpdate = false;
    R3.debug.checkShaderErrors = true;
    R3.debug.onShaderError = (ctx, program, vs, fs) => { failed = '42 cake three shader: ' + (ctx.getProgramInfoLog(program) || '') + (ctx.getShaderInfoLog(vs) || '') + (ctx.getShaderInfoLog(fs) || ''); };
    built = build(Math.max(1, Math.round(+seed) || 1), glb);
    resize(width, height);
    if (failed) throw new Error(failed);
    step.reset(seed);
    // compile every program before the first frame draws the cake (KHR_parallel_shader_compile when there is one), so the
    // page's thread does not stall on the first render; until then the frame is black and the clock runs on
    // the generation: a dispose or a new init while this compiles makes the answer stale, and a stale answer is dropped
    // each pass has its own set of lights, so its own programs: compile them pass by pass (compileAsync takes the lights
    // the camera's layers see when it is called)
    const compileAll = () => {
      const compiling = PASSES.map(layer => { built.camera.layers.set(layer); return R3.compileAsync(built.scene, built.camera); });
      built.camera.layers.set(L.CAKE);
      return Promise.all([...compiling, R3.compileAsync(built.finalScene, built.finalCam)]);
    };
    model = null;
    if (!glb) { guard.settle(compileAll(), my, () => !!R3, () => { ready = true; }, e => { failed = e; }); return; }
    // ?cake=glb: the pieces and the plate come from the file; until it has loaded and compiled the frame is black, as
    // while 42's own cake compiles. A file that does not load: 42's own cake stands in, and model.state says so
    const B = built, t0 = performance.now(), ms = () => Math.round(performance.now() - t0);
    model = { kind: 'glb', state: 'loading', loadMs: null, readyMs: null, error: null };
    const loaded = loadGlb().then(gltf => {
      if (built !== B) { freeCakeGlb(gltf); throw new Error('stale'); }   // disposed while it loaded: nothing kept
      try { attachGlb(B, gltf); } catch (e) { freeCakeGlb(gltf); throw e; }
      model.loadMs = ms(); model.state = 'compiling';
    }, e => {
      if (built !== B) throw new Error('stale');
      model.error = String(e && e.message || e); model.loadMs = ms(); model.state = 'stand-in';
      codeCake(B.scene, B.G, B.Mt, B.stages, B.mats);
    }).then(compileAll);
    guard.settle(loaded, my, () => !!R3 && built === B, () => { ready = true; model.readyMs = ms(); if (model.state === 'compiling') model.state = 'ready'; }, e => { failed = e; });
  }
  function reset() { step.reset(); }

  function press(slot, holdMs = 0, now = performance.now()) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: null, quantisedTo: now, fired: null };
    qa.triggerLog.push(e); if (qa.triggerLog.length > 256) qa.triggerLog.shift();
    if (!step.press(slot, e)) { e.fired = false; return false; }
    return true;
  }
  function release() { return true; }

  const _m = new Matrix4(), _q = new Quaternion(), _p = new Vector3(), _s = new Vector3();
  const setLin = (c, rgb, k = 1) => c.setRGB(rgb[0] * k, rgb[1] * k, rgb[2] * k);
  function aim(light, az, el, dist, ty) {
    light.position.set(dist * Math.cos(el) * Math.sin(az), ty + dist * Math.sin(el), dist * Math.cos(el) * Math.cos(az));
    light.target.position.set(0, ty, 0);
  }

  // frame's target (a slot's own framebuffer) is not taken: the host passes null and three draws to the canvas
  function frame({ t, beats, bpb = 4, bpm = 120, controls: ctl = {}, now = 0, kicks, beatWeight, energy }) {
    if (!R3) return;
    resize(W, H_);
    if (failed || !target) { const f = failed || '42 cake three: no render target'; failed = null; throw new Error(f); }   // loud: the host's panic path, not a black frame
    const F = step.step({ t, beats, bpm, controls: ctl, now, kicks, beatWeight, energy });
    const tNow = Number.isFinite(t) ? t : now / 1000;
    const B = built;
    // the pieces of the current stage
    // (?cake=glb: no pieces until the file has loaded)
    if (B.stages[F.S.n]) {
      if (B.shown !== F.S.n) { for (const n of M.STAGES) B.stages[n].group.visible = n === F.S.n; B.shown = F.S.n; }
      const pcs = B.stages[F.S.n].pieces;
      for (let k = 0; k < F.S.n; k++) {
        const p = placement(F.S.n, k, F.S.pieces.subarray(4 * k, 4 * k + 4)), o = pcs[k];
        o.position.set(p.x, p.y, p.z); o.rotation.set(0, p.ry, 0); o.scale.set(p.sx, p.sy, p.sz);
      }
    }
    // crumbs
    for (let i = 0; i < M.N_CRUMBS; i++) {
      const c = F.crumbs.subarray(4 * i, 4 * i + 4);
      _p.set(c[0], c[1], c[2]); _s.setScalar(Math.max(1e-5, c[3])); B.crumbs.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    B.crumbs.instanceMatrix.needsUpdate = true; B.crumbs.visible = F.crumbT > 0;
    // the camera and the lights round it
    const [az, el, dist, ty] = F.cam, eye = eyeOf(F.cam);
    B.camera.position.set(eye[0], eye[1], eye[2]); B.camera.lookAt(0, ty, 0);
    aim(B.key, az - 0.85, 0.95, 9, 0); aim(B.rim, az + Math.PI + 0.25, 0.32, 9, 0.4); aim(B.fill, az + 1.25, 0.18, 9, 0.4);
    const pal = F.pal;
    setLin(B.key.color, pal.key); setLin(B.fill.color, pal.fill); setLin(B.rim.color, pal.rim);
    B.rim.intensity = 2.2 * (1 + 2.2 * F.rim);
    B.frost.sheenColor.setRGB(pal.rim[0], pal.rim[1], pal.rim[2]);
    setLin(B.hemi.color, pal.room, 3);
    setLin(B.room, pal.room, ROOM_K); B.scene.fog.color.copy(B.room); B.table.material.emissive.copy(B.room);
    for (const s of B.bokeh) {
      setLin(s.material.color, pal.bokeh[s.userData.c], s.userData.base * (1 + F.bokeh * 1.6));
      // they slide the other way as the camera turns (a parallax), wrapping round off the frame's sides
      const x = s.userData.x - az * 5 * s.userData.depth;
      s.position.x = ((((x + BOKEH_X) % (2 * BOKEH_X)) + 2 * BOKEH_X) % (2 * BOKEH_X)) - BOKEH_X;
    }
    R3.toneMappingExposure = ctl.intensity ?? 1;
    // draw: the scene into the multisampled target, then the final pass to the canvas
    if (!ready) {
      R3.setRenderTarget(null); R3.setClearColor(0x000000, 1); R3.clear(true, true, false);
    } else {
      if (readyAt === null) readyAt = tNow;
      R3.setRenderTarget(target); R3.setClearColor(B.room, 1); R3.clear(true, true, false);
      R3.shadowMap.needsUpdate = true;   // once a frame, in the first pass that has the key light
      for (const layer of PASSES) { B.camera.layers.set(layer); R3.render(B.scene, B.camera); }
      B.camera.layers.set(L.CAKE);
      R3.setRenderTarget(null);
      const fade = Math.min(F.fadeIn, M.fadeInOf(tNow - readyAt)) * (ctl.opacity ?? 1);
      const u = B.finalMat.uniforms;
      u.tScene.value = target.texture; u.uFade.value = fade ** 2.4; u.uFrame.value = frames % 1024;
      R3.render(B.finalScene, B.finalCam);
    }
    frames++;
    qa.metrics = model ? { ...F.metrics, compiled: ready, model: { ...model } } : { ...F.metrics, compiled: ready };
    qa.view = { bar: Math.floor(F.cb / bpb), cycleBeat: F.cb, n: F.S.n, open: F.S.open, palette: pal.name, cam: F.cam, floatTargets: floatOk,
      render: target ? [target.width, target.height] : [0, 0], canvas: [W, H_], three: REVISION,
      calls: R3.info.render.calls, triangles: R3.info.render.triangles };
  }

  function dispose() {
    if (!R3 && !tracked) return;
    guard.drop();
    teardown();
  }
  function teardown() {
    const B = built;
    if (B) {
      for (const g of B.own.geos) g.dispose();
      for (const m of B.own.mats) m.dispose();
      for (const t of B.own.texs) t.dispose();
      for (const i of B.own.bitmaps) closeImage(i);
      B.envRT.dispose(); B.crumbs.dispose();
      for (const l of [B.key, B.rim, B.fill]) l.dispose();   // the shadow map's target
    }
    if (target) target.dispose();
    // three's caches and the GL state it set (blend, depth, bound program, framebuffer, ...) back to defaults, so the
    // host's context is as a raw-WebGL scene expects it
    if (R3) { R3.setRenderTarget(null); R3.resetState(); R3.dispose(); }
    leftAtDispose = tracked ? tracked.release() : 0; tracked = null;
    R3 = null; built = null; target = null; gl = null; W = H_ = 0; ready = false;
  }

  return {
    id: '42-cake-three', title: '42 · Cake Three',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger(name) { const i = ['jump', 'crumbs'].indexOf(name); return i >= 0 ? press(i + 1) : false; },
    qa: { get view() { return qa.view; }, get metrics() { return qa.metrics; }, get triggerLog() { return qa.triggerLog; }, get triggerEnv() { return qa.triggerEnv; },
      get frames() { return frames; }, get renderScale() { return scale; }, get renderer() { return R3; },
      get glLive() { return tracked ? tracked.live : 0; }, get compiled() { return ready; },
      get bokeh() { return built ? built.bokeh.map(b => [b.userData.x, b.userData.y, b.userData.depth, b.scale.x]) : null; }, get leftAtDispose() { return leftAtDispose; } },
  };
}

// the #85 manifest: 35's macros, triggers and detail inputs, so the two cakes are played the same way
export const MACROS = [
  { slot: 'macro1', name: 'orbit', label: 'orbit', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'spread', label: 'spread', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'colour', label: 'colour', default: 0, quantise: 'none' },
  { slot: 'macro4', name: 'intensity', label: 'intensity', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'jump', label: 'jump', key: 'Z', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger2', name: 'crumbs', label: 'crumbs', key: 'X', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.5, min: 0.25, max: 1 },
];
// macro 4 -> the exposure (0.6 … 1.4 ×; 1 at the default 0.5)
export const intensityOf = m => 0.6 + 0.8 * M.clamp01(m);
const scene = createScene();
export default {
  ...scene,
  inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL],
  pin: ['seed'], outputs: [],
  macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 1 },
};
// the scene host's adapter (experiments/host/adapters.js has the shape): 35's. Knobs: beat on 1 (the host's), orbit 2,
// spread 3, colour 4; the cycle is 20 bars and its first drop (the halves spring open) is bar 5
const knobsOf = (params, names) => Object.fromEntries([['beat', params.beatKnob], ...names.map(n => [n, params[n + 'Knob']])]);
export const HOST = {
  title: '42 · Cake Three', hudName: '42 cake three', surface: 'cake',
  theme: { text: '#fff6ee', h3: '#ff4d9e', label: '#e8d6dc', border: '#3a2032', button: '#14080f', on: '#3a1024', onBorder: '#ff4d9e', link: '#4fa0ff' },
  drop: [M.BARS, 5], lanes: ['kick'], knobs: { orbit: 2, spread: 3, colour: 4 }, macroAliases: ['orbit', 'spread', 'colour'],
  // half scale unless the address says (as 35 and the host's own default; ?renderScale=1 is full): [key, lo, hi, default, 'real'], as host/options.js reads it
  // ?cake=glb: the Blender-made cake (tools/blender/42-cake.py, #609); default 'code', 42's own
  detail: [['renderScale', 0.25, 1, 0.5, 'real'], ['cake', 'code', ['code', 'glb']]],
  hud: (m, v) => ` · ${m.n} pieces · open ${(m.open ?? 0).toFixed(2)} · ${v.palette} · beat ${(m.w ?? 0).toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get cake() {
      const m = S.metrics || {}, v = S.view || {};
      return { act: m.act, w: m.w, n: m.n, open: m.open, stages: m.stages, chops: m.chops, kicks: m.kicks, kicksFromEnergy: m.kicksFromEnergy, hopPeak: m.hopPeak,
        squashMin: m.squashMin, maxMove: m.maxMove, maxMoveAt: m.maxMoveAt, compiled: m.compiled, render: v.render, orbit: m.orbit, spread: m.spread, jumps: m.jumps,
        crumbs: m.crumbs, rim: m.rim, bokeh: m.bokeh, cycleBeat: v.cycleBeat, palette: v.palette, three: v.three, calls: v.calls,
        knobs: knobsOf(params, ['orbit', 'spread', 'colour']), controls: state.ctlNow, ...(m.model && { model: m.model }) };
    },
    comfort: { ...M.COMFORT },
  }),
};
