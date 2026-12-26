// 49 · Cake Three (Carbon): issue #551's strawberry cake built with three.js r187 by Gemini 4 Carbon, hosted by
// scene-host.js with no page of its own: scene.html?s=49-cake-three-carbon. Its adapter is the HOST export at the end.
// three.js r187 (vendored flat in experiments/vendor/three.module.js and three.core.js; nothing fetched, no add-ons).
// The look (.claude/skills/webgl-scene/SKILL.md, section 1; #551's brief from 35-strawberry-cake.mjs + the 25 Dec rule):
//   reference  a beige buttercream party cake on a dark glazed plate, a bakery advert at night: sixteen fluted frosting
//              rosettes and four glossy strawberries on top, three vanilla sponge tiers with two layers of strawberry jam
//              and cream inside; with no knife it cracks itself on the beats into halves, quarters, 8ths and 16ths, and
//              the wedges hop apart (splitting the berries cleanly on 8ths and 16ths) before jumping back whole
//   palette    a dark plum night room #160a22 falling to true black #000000 at the corners (background); warm beige
//              buttercream #d9b88f, ruby strawberry jam #c8102e, crimson strawberries #d90a1f with golden seeds #ffd65a
//              and green calyx #36a829, golden sponge #f3e5c8; pink rim #ff4d9e, cool blue fill #4fa0ff, and soft pink,
//              blue and amber bokeh behind (the colour knob mixes in Oklab to candlelight: amber rim #ffa040, ember fill
//              #b03a2e, dark ember room #1c0d06)
//   light      a warm directional key (#fff1dc) from upper front-left casting soft 5-tap Vogel-PCF shadows across the
//              wedges and onto the gold-rimmed black porcelain plate, a cool fill from front-left, and a camera-layered
//              rim light from behind-right that lights the cake and crumbs alone (never glaring on the plate or floor);
//              most of the frame stays dark or mid while small highlights glint on the wet jam, berries, gold rim and bokeh
//   motion     within a beat: the cake or active wedge hops in an arc, stretches before landing, and squashes with a
//              damped volume-preserving wobble while crumbs and jam drops burst and settle on drops; across a bar: seams
//              crack on the chop beats and wedges hop in turn (halves on beats, quarters one a beat, 8ths on eighths,
//              16ths on sixteenths); across the 20-bar cycle: whole -> halves -> quarters -> 8ths -> 16ths -> whole, as
//              the camera sways and orbits once round the plate
//   kick       each kick drives the landing squash-and-hop and swells the cake's own rim-edge halo (layer 1 only: never
//              pumping the room, bokeh, floor, or whole-screen brightness; background bokeh stays steady across hits and
//              section drops). No beat: hops fade out, audio energy kicks wobble the cake, cuts and orbit follow the clock
// Drawing: key shadow map rendered first each frame (casting layer-0 plate and layer-1 cake/crumbs), then one
// quarter-scale planar reflection pass (cake, crumbs and room mirrored across y = 0.05 via camera layers 1 and 2, floor
// excluded without toggling visibility), then the 4x MSAA half-float target at the render scale (?renderScale=, default
// 0.5) in two camera-layer draws (layer 0: room dome, matte dark table, glazed plate, metallic gold rim and Fresnel
// planar reflection coat, with key shadows; layer 1: the active wedge stage, crumbs and jam drops with the rim light
// added), then the final pass (corner vignette, ACES filmic tone mapping, linear-to-sRGB encoding, ±0.5/255 dither).
// Colour: working space is three's linear sRGB; WebGLRenderer uses NoToneMapping into the half-float render target;
// tone mapping is ACES filmic in the final pass and output colour space is sRGB, encoded by hand in the final pass.
import {
  WebGLRenderer, WebGLRenderTarget, Scene, PerspectiveCamera, Group, Mesh, InstancedMesh,
  BufferGeometry, Float32BufferAttribute, Uint32BufferAttribute, CircleGeometry, SphereGeometry,
  MeshPhysicalMaterial, MeshStandardMaterial, MeshLambertMaterial, MeshBasicMaterial, ShaderMaterial,
  DirectionalLight, HemisphereLight, PMREMGenerator, DataTexture,
  Color, Matrix4, Vector2, Vector3, Quaternion,
  FrontSide, AdditiveBlending, NoToneMapping, PCFShadowMap, RGBAFormat, UnsignedByteType,
  SRGBColorSpace, NoColorSpace, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, ClampToEdgeWrapping,
  DynamicDrawUsage, REVISION,
} from './vendor/three.module.js';
import { trackGL, targetComplete, makeTargets, floatTargets, finalPass, compileGuard, HASH12, DITHER } from './host/three-kit.js';
import * as M from './35-strawberry-cake-math.mjs';
import * as G from './49-cake-three-carbon-math.mjs';

export const THREE_REVISION = '187';

const ROOM_VS = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// Dark night bakery room dome with multi-scale out-of-focus bokeh discs (seeded, no sin hash, steady: never breathes with the beat)
const ROOM_FS = `
uniform vec3 uRoom, uBok0, uBok1, uBok2, uRimC;
uniform float uSeed, uDrift;
varying vec3 vDir;
float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 bokehLayer(float az, float el, float gridX, float salt, float maskY) {
  float u = fract(az * 0.15915494 + 0.5 + salt * 0.07) * gridX;
  float v = el * (gridX * 0.175);
  vec2 cell = vec2(mod(floor(u), gridX), floor(v));
  vec2 f = vec2(fract(u), fract(v)) - 0.5;
  float h = hash31(vec3(cell, salt + uSeed));
  if (h < 0.32) return vec3(0.0);
  vec2 off = (vec2(hash31(vec3(cell, salt + 3.7 + uSeed)), hash31(vec3(cell, salt + 7.9 + uSeed))) - 0.5) * 0.34;
  float ph = uDrift + h * 6.2831853;
  off += 0.04 * vec2(cos(ph), sin(ph));
  // max(|off|) <= 0.21 and max(r) <= 0.28 -> 0.49 < 0.50: no disc ever clips against a cell edge or the +-PI wrap seam
  float r = 0.16 + 0.12 * hash31(vec3(cell, salt + 13.1 + uSeed));
  float d = length(f - off);
  float disc = smoothstep(r, r - 0.075, d);
  float ring = disc * (0.72 + 0.42 * smoothstep(r * 0.35, r * 0.88, d));
  vec3 bc = h < 0.55 ? uBok0 : h < 0.78 ? uBok1 : uBok2;
  return bc * ring * 0.145 * maskY;
}
void main() {
  vec3 rd = normalize(vDir);
  float y = rd.y;
  // Camera looks down at el 0.36..0.95 rad, so background rays behind the plate sit at rd.y in -0.48..+0.15
  float wall = smoothstep(-0.55, -0.12, y) * (1.0 - 0.45 * smoothstep(0.15, 0.75, y));
  vec3 col = uRoom * (0.22 + 1.25 * wall);
  float az = atan(rd.z, rd.x), el = asin(clamp(y, -1.0, 1.0));
  float maskY = smoothstep(-0.46, -0.24, y) * (1.0 - smoothstep(0.08, 0.38, y));
  col += bokehLayer(az, el, 26.0, 2.0, maskY);
  col += bokehLayer(az + 0.37, el + 0.08, 16.0, 19.0, maskY * 0.82);
  // Subtle distant studio backlight glow behind the cake (steady: does not pump on kicks)
  float backGlow = pow(max(dot(rd, normalize(vec3(0.70, -0.18, -0.80))), 0.0), 14.0);
  col += uRimC * (0.11 * backGlow);
  gl_FragColor = vec4(col, 1.0);
}`;

// Fresnel planar reflection coat drawn over the plate well and table (reads the mirrored cake + room pass)
const REFL_VS = `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const REFL_FS = `
uniform sampler2D tRefl;
uniform vec2 uTargetRes;
uniform vec3 uCamPos;
uniform float uStrength;
varying vec3 vWorld;
void main() {
  float r = length(vWorld.xz);
  // Mask out the raised metallic gold rim (1.78..1.87) and fade gently toward the outer edge of the table
  float goldMask = 1.0 - smoothstep(1.76, 1.80, r) * (1.0 - smoothstep(1.86, 1.90, r));
  float farMask = 1.0 - smoothstep(2.1, 3.9, r);
  bool onPlate = r < 1.90;
  vec2 uv = vec2(gl_FragCoord.x / uTargetRes.x, 1.0 - gl_FragCoord.y / uTargetRes.y);
  vec3 V = normalize(uCamPos - vWorld);
  float ndv = clamp(V.y, 0.0, 1.0);
  float fres = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
  float w = (onPlate ? mix(0.11, 0.38, fres) : mix(0.05, 0.24, fres)) * goldMask * farMask * uStrength;
  // Soft 5-tap cross sample on the quarter-res reflection so the table reflection reads like glazed ceramic/lacquer
  vec2 px = (onPlate ? 0.65 : 1.35) / max(uTargetRes * 0.5, vec2(1.0));
  vec3 c = texture2D(tRefl, uv).rgb * 0.40
    + texture2D(tRefl, uv + vec2(px.x, 0.0)).rgb * 0.15
    + texture2D(tRefl, uv - vec2(px.x, 0.0)).rgb * 0.15
    + texture2D(tRefl, uv + vec2(0.0, px.y)).rgb * 0.15
    + texture2D(tRefl, uv - vec2(0.0, px.y)).rgb * 0.15;
  gl_FragColor = vec4(c * w, 1.0);
}`;

// Final pass: exposure, smooth vignette to true black at the corners, ACES filmic tone mapping, sRGB, ±0.5/255 dither
const FINAL_FS = `
uniform sampler2D tScene;
uniform float uExposure, uOpacity, uFrame;
varying vec2 vUv;
${HASH12}
vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
vec3 toSRGB(vec3 c) {
  c = max(c, 0.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
void main() {
  vec3 c = texture2D(tScene, vUv).rgb * uExposure;
  // Corner vignette reaches true black at the extreme corners so blended slots have no grey veil
  float edge = max(0.0, 16.0 * vUv.x * vUv.y * (1.0 - vUv.x) * (1.0 - vUv.y));
  float vig = pow(edge, 0.32);
  c *= vig;
  c = toSRGB(aces(c)) * uOpacity;
  gl_FragColor = vec4(max(c + ${DITHER}, 0.0), 1.0);
}`;

function geoFromData({ position, normal, uv, index }) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  if (normal) g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  if (uv) g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  if (index) g.setIndex(new Uint32BufferAttribute(index, 1));
  return g;
}

// Inward-wound sphere (FrontSide, so every mesh in the scene is single-sided)
function buildInwardDome(radius = 26, rings = 20, segs = 36) {
  const pos = [], idx = [], cols = segs + 1;
  for (let r = 0; r <= rings; r++) {
    const phi = (r / rings) * Math.PI;
    const sp = Math.sin(phi), cp = Math.cos(phi);
    for (let s = 0; s <= segs; s++) {
      const th = (s / segs) * Math.PI * 2;
      pos.push(radius * sp * Math.cos(th), radius * cp, radius * sp * Math.sin(th));
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const A = r * cols + s, B = (r + 1) * cols + s, C = B + 1, D = A + 1;
      if (r > 0) idx.push(A, B, D);
      if (r < rings - 1) idx.push(D, B, C);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

function makeDataTex(bytes, size, { srgb = false, repeat = false } = {}) {
  const t = new DataTexture(bytes, size, size, RGBAFormat, UnsignedByteType);
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.wrapS = t.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

function setLayerTree(obj, layer) {
  obj.traverse(o => o.layers.set(layer));
}

export function createScene() {
  let gl = null, R3 = null, W = 0, H_ = 0, scale = 0.5, target = null, reflTarget = null, targetScale = 0;
  let floatOk = false, ready = false, failed = null, tracked = null, B = null;
  const guard = compileGuard();

  const st = {
    seed: 1, az: 0, kickEnv: 0, kickAt: null, eKickAt: null, eAmp: 0, onset: M.onsetCreate(),
    jump: null, crumbAt: null, prevBeats: null, lastT: null, act: 0,
    kicks: 0, kicksFromEnergy: 0, jumps: 0, crumbs: 0, stages: {}, chops: 0,
    hopPeak: 0, squashMin: 1, maxMove: 0, maxMoveAt: null, prevPieces: null, prevN: 0,
    spreadS: null, hopKS: 0, fadeAt: null,
    pending: [], compileFrames: 0, triggerLog: [], triggerEnv: [0, 0], frames: 0, calls: 0,
    metrics: {}, view: null,
  };

  function build(seed) {
    const geos = [], mats = [], texs = [];
    const keepGeo = g => { geos.push(g); return g; };
    const keepMat = m => { mats.push(m); return m; };
    const keepTex = t => { texs.push(t); return t; };

    const scene = new Scene();
    const camera = new PerspectiveCamera(G.fovOf(16 / 9), 16 / 9, 0.1, 60);
    const reflCam = new PerspectiveCamera(G.fovOf(16 / 9), 16 / 9, 0.1, 60);
    // reflCam draws Layer 1 (cake & crumbs) + Layer 2 (room dome), omitting Layer-0 floor meshes without hiding them
    reflCam.layers.set(1);
    reflCam.layers.enable(2);

    // Procedural mipmapped DataTextures (no external downloads, no sub-pixel procedural noise shimmer)
    const cutT = G.makeCutTextures(seed, 256);
    const cutAlbedo = keepTex(makeDataTex(cutT.albedo, cutT.size, { srgb: true }));
    const cutRough = keepTex(makeDataTex(cutT.roughness, cutT.size));
    const cutNorm = keepTex(makeDataTex(cutT.normal, cutT.size));

    const berT = G.makeBerryTextures(seed, 256);
    const berAlbedo = keepTex(makeDataTex(berT.albedo, berT.size, { srgb: true }));
    const berRough = keepTex(makeDataTex(berT.roughness, berT.size));
    const berNorm = keepTex(makeDataTex(berT.normal, berT.size));

    const frT = G.makeFrostingNormal(seed, 128);
    const frostNorm = keepTex(makeDataTex(frT.normal, frT.size, { repeat: true }));
    const tbA = G.makeTableAlpha(64);
    const tableAlpha = keepTex(makeDataTex(tbA.data, tbA.size));

    // Materials (all FrontSide; clearcoat and velvety sheen give real contrast between buttercream, wet jam and sponge)
    const frostMat = keepMat(new MeshPhysicalMaterial({
      color: new Color('#d9b88f'),
      roughness: 0.44,
      metalness: 0.0,
      normalMap: frostNorm,
      normalScale: new Vector2(0.18, 0.18),
      sheen: 0.38,
      sheenRoughness: 0.52,
      sheenColor: new Color('#ffd4e5'),
      clearcoat: 0.06,
      clearcoatRoughness: 0.55,
      envMapIntensity: 0.28,
      side: FrontSide,
    }));

    const cutMat = keepMat(new MeshPhysicalMaterial({
      map: cutAlbedo,
      roughnessMap: cutRough,
      roughness: 1.0,
      metalness: 0.0,
      normalMap: cutNorm,
      normalScale: new Vector2(0.65, 0.65),
      clearcoat: 0.55,
      clearcoatRoughnessMap: cutRough,
      clearcoatRoughness: 0.85,
      sheen: 0.20,
      sheenRoughness: 0.65,
      sheenColor: new Color('#fff0dc'),
      envMapIntensity: 0.55,
      side: FrontSide,
    }));

    const berryMat = keepMat(new MeshPhysicalMaterial({
      map: berAlbedo,
      roughnessMap: berRough,
      roughness: 1.0,
      metalness: 0.0,
      normalMap: berNorm,
      normalScale: new Vector2(0.75, 0.75),
      clearcoat: 0.92,
      clearcoatRoughness: 0.09,
      sheen: 0.25,
      sheenRoughness: 0.5,
      sheenColor: new Color('#ff6078'),
      envMapIntensity: 0.70,
      side: FrontSide,
    }));

    const leafMat = keepMat(new MeshStandardMaterial({
      color: new Color('#36a829'),
      roughness: 0.38,
      metalness: 0.0,
      envMapIntensity: 0.35,
      side: FrontSide,
    }));

    const plateMat = keepMat(new MeshStandardMaterial({
      color: new Color('#08050c'),
      roughness: 0.42,
      metalness: 0.06,
      envMapIntensity: 0.25,
      side: FrontSide,
    }));

    const goldMat = keepMat(new MeshStandardMaterial({
      color: new Color('#f6bd58'),
      roughness: 0.22,
      metalness: 0.90,
      envMapIntensity: 1.0,
      side: FrontSide,
    }));

    // SKILL.md section 1a: floor material has no direct-light specular and fades smoothly into the bokeh room beyond r = 4.2
    const tableMat = keepMat(new MeshLambertMaterial({
      color: new Color('#08040d'),
      alphaMap: tableAlpha,
      transparent: true,
      depthWrite: false,
      side: FrontSide,
    }));

    const crumbMat = keepMat(new MeshStandardMaterial({
      color: new Color('#f5e8c8'),
      roughness: 0.85,
      metalness: 0.0,
      side: FrontSide,
    }));

    const jamDropMat = keepMat(new MeshPhysicalMaterial({
      color: new Color('#c40822'),
      roughness: 0.08,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 0.8,
      side: FrontSide,
    }));

    // Layer 0: Night room dome + table + plate + gold trim + Fresnel planar reflection overlay
    const roomMat = keepMat(new ShaderMaterial({
      vertexShader: ROOM_VS,
      fragmentShader: ROOM_FS,
      depthWrite: false,
      side: FrontSide,
      uniforms: {
        uRoom: { value: new Vector3(0.008, 0.003, 0.016) },
        uBok0: { value: new Vector3(1, 0.1, 0.35) },
        uBok1: { value: new Vector3(0.1, 0.45, 1) },
        uBok2: { value: new Vector3(1, 0.62, 0.25) },
        uRimC: { value: new Vector3(1, 0.07, 0.34) },
        uSeed: { value: (seed % 97) * 0.37 },
        uDrift: { value: 0 },
      },
    }));
    const roomDome = new Mesh(keepGeo(buildInwardDome(26, 20, 36)), roomMat);
    roomDome.renderOrder = -10;
    roomDome.frustumCulled = false;
    // On Layer 0 (main pass) and Layer 2 (reflCam), never Layer 1
    roomDome.layers.set(0);
    roomDome.layers.enable(2);
    scene.add(roomDome);

    const tableGeo = keepGeo(new CircleGeometry(4.2, 64));
    tableGeo.rotateX(-Math.PI / 2);
    const tableMesh = new Mesh(tableGeo, tableMat);
    tableMesh.renderOrder = -5;
    tableMesh.receiveShadow = true;
    tableMesh.layers.set(0);
    scene.add(tableMesh);

    const plateMesh = new Mesh(keepGeo(geoFromData(G.buildPlateData())), plateMat);
    plateMesh.castShadow = true;
    plateMesh.receiveShadow = true;
    plateMesh.layers.set(0);
    scene.add(plateMesh);

    const goldRimMesh = new Mesh(keepGeo(geoFromData(G.buildGoldRimData())), goldMat);
    goldRimMesh.receiveShadow = true;
    goldRimMesh.layers.set(0);
    scene.add(goldRimMesh);

    const reflMat = keepMat(new ShaderMaterial({
      vertexShader: REFL_VS,
      fragmentShader: REFL_FS,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      side: FrontSide,
      uniforms: {
        tRefl: { value: null },
        uTargetRes: { value: new Vector2(960, 540) },
        uCamPos: { value: new Vector3(0, 2, 5) },
        uStrength: { value: 1 },
      },
    }));
    const reflPlateGeo = keepGeo(new CircleGeometry(1.78, 56));
    reflPlateGeo.rotateX(-Math.PI / 2);
    reflPlateGeo.translate(0, M.BASE_Y + 0.0012, 0);
    const reflPlateMesh = new Mesh(reflPlateGeo, reflMat);
    reflPlateMesh.renderOrder = 2;
    reflPlateMesh.layers.set(0);

    const reflTableGeo = keepGeo(new CircleGeometry(4.0, 56));
    reflTableGeo.rotateX(-Math.PI / 2);
    reflTableGeo.translate(0, 0.0015, 0);
    const reflTableMesh = new Mesh(reflTableGeo, reflMat);
    reflTableMesh.renderOrder = 1;
    reflTableMesh.layers.set(0);
    scene.add(reflPlateMesh, reflTableMesh);

    // Shared topping geometries (reused across all 4 stages)
    const rosetteGeo = keepGeo(geoFromData(G.buildRosetteData()));
    const berryGeos = {
      whole: keepGeo(geoFromData(G.buildStrawberryData('whole'))),
      left: keepGeo(geoFromData(G.buildStrawberryData('left'))),
      right: keepGeo(geoFromData(G.buildStrawberryData('right'))),
    };
    const calyxGeos = {
      whole: keepGeo(geoFromData(G.buildCalyxData('whole'))),
      left: keepGeo(geoFromData(G.buildCalyxData('left'))),
      right: keepGeo(geoFromData(G.buildCalyxData('right'))),
    };

    // Layer 1: Pre-built cake wedge stages (2, 4, 8, 16) so stage switches never allocate or compile shaders
    const stageGroups = {};
    for (const n of M.STAGES) {
      const group = new Group();
      const wedges = [];
      for (let k = 0; k < n; k++) {
        const root = new Group();
        const body = new Group();
        root.add(body);

        const shell = new Mesh(keepGeo(geoFromData(G.buildWedgeShellData(n, k))), frostMat);
        shell.castShadow = true;
        shell.receiveShadow = true;
        body.add(shell);

        const cut = new Mesh(keepGeo(geoFromData(G.buildWedgeCutData(n, k))), cutMat);
        cut.castShadow = true;
        cut.receiveShadow = true;
        body.add(cut);

        for (const ros of G.rosettesForWedge(n, k)) {
          const rm = new Mesh(rosetteGeo, frostMat);
          rm.position.set(ros.x, ros.y, ros.z);
          rm.rotation.y = ros.twist - ros.angle;
          rm.castShadow = true;
          rm.receiveShadow = false;   // casts onto the cake top without 1-texel self-shadow staircasing on its 7 flutes
          body.add(rm);
        }

        for (const ber of G.berriesForWedge(n, k)) {
          const bg = new Group();
          bg.position.set(ber.x, ber.y, ber.z);
          bg.rotation.y = ber.rotY;
          const bm = new Mesh(berryGeos[ber.mode], berryMat);
          bm.castShadow = true;
          bm.receiveShadow = true;
          const cm = new Mesh(calyxGeos[ber.mode], leafMat);
          cm.castShadow = true;
          cm.receiveShadow = true;
          bg.add(bm, cm);
          body.add(bg);
        }

        group.add(root);
        wedges.push({ root, body });
      }
      setLayerTree(group, 1);
      group.visible = n === 2;   // visible at init so compileAsync builds every material's program upfront
      scene.add(group);
      stageGroups[n] = { group, wedges };
    }

    // Layer 1: Burst particles on drops and X trigger (first 3 are glossy jam drops, remaining 9 are lumpy sponge crumbs)
    const jamDropGeo = keepGeo(new SphereGeometry(1, 12, 10));
    const jamDrops = new InstancedMesh(jamDropGeo, jamDropMat, 3);
    jamDrops.castShadow = true;
    jamDrops.frustumCulled = false;
    jamDrops.instanceMatrix.setUsage(DynamicDrawUsage);
    jamDrops.layers.set(1);

    const crumbGeo = keepGeo(geoFromData(G.buildCrumbData(seed)));
    const crumbsMesh = new InstancedMesh(crumbGeo, crumbMat, M.N_CRUMBS - 3);
    crumbsMesh.castShadow = true;
    crumbsMesh.frustumCulled = false;
    crumbsMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    crumbsMesh.layers.set(1);

    const zeroM = new Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < 3; i++) jamDrops.setMatrixAt(i, zeroM);
    for (let i = 0; i < M.N_CRUMBS - 3; i++) crumbsMesh.setMatrixAt(i, zeroM);
    scene.add(jamDrops, crumbsMesh);

    // Lights: key, fill and hemisphere light layers 0, 1 and 2; rim light is strictly on layer 1 (cake & crumbs only!)
    const hemiLight = new HemisphereLight(0xffeede, 0x160a22, 0.55);
    hemiLight.layers.set(0);
    hemiLight.layers.enable(1);
    hemiLight.layers.enable(2);
    scene.add(hemiLight);

    const keyLight = new DirectionalLight(0xfff1dc, 2.95);
    keyLight.position.set(-2.6, 4.9, 3.4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1.5;
    keyLight.shadow.camera.far = 13.0;
    keyLight.shadow.camera.left = -2.45;
    keyLight.shadow.camera.right = 2.45;
    keyLight.shadow.camera.top = 2.45;
    keyLight.shadow.camera.bottom = -2.45;
    keyLight.shadow.bias = -0.0020;
    keyLight.shadow.normalBias = 0.055;
    keyLight.shadow.radius = 4.2;
    // r187 WebGLShadowMap uses shadow.camera.layers when non-default, so layer-1 cake casts shadows onto layer-0 plate
    keyLight.shadow.camera.layers.set(0);
    keyLight.shadow.camera.layers.enable(1);
    keyLight.layers.set(0);
    keyLight.layers.enable(1);
    keyLight.layers.enable(2);
    scene.add(keyLight, keyLight.target);

    const fillLight = new DirectionalLight(0x4fa0ff, 1.15);
    fillLight.position.set(-3.4, 1.25, -1.7);
    fillLight.layers.set(0);
    fillLight.layers.enable(1);
    fillLight.layers.enable(2);
    scene.add(fillLight, fillLight.target);

    const rimLight = new DirectionalLight(0xff4d9e, 1.65);
    rimLight.position.set(3.1, 2.1, -2.7);
    rimLight.target.position.set(0, 0.45, 0);
    rimLight.layers.set(1);
    rimLight.target.layers.set(1);
    scene.add(rimLight, rimLight.target);

    // Final pass quad (from experiments/host/three-kit.js)
    const fin = finalPass({
      fragmentShader: FINAL_FS,
      uniforms: {
        tScene: { value: null },
        uExposure: { value: 1 },
        uOpacity: { value: 0 },
        uFrame: { value: 0 },
      },
    });
    mats.push(fin.material);
    geos.push(fin.geometry);

    return {
      scene, camera, reflCam, geos, mats, texs,
      frostMat, roomMat, reflMat,
      roomDome, floorObjs: [tableMesh, plateMesh, goldRimMesh, reflPlateMesh, reflTableMesh],
      stageGroups, jamDrops, crumbsMesh,
      hemiLight, keyLight, fillLight, rimLight,
      envRT: null,
      finalScene: fin.scene, finalCam: fin.camera, finalMat: fin.material,
    };
  }

  // Neutral dark-studio PMREM environment for crisp specular highlights on wet jam, berries, and gold plate rim.
  // Guarded by floatOk + targetComplete because r187's PMREMGenerator hardcodes HalfFloatType internally.
  function buildStudioEnv() {
    if (!floatOk || !R3 || !B) return;
    const pmrem = new PMREMGenerator(R3);
    const envScene = new Scene();
    envScene.background = new Color(0x0b0610);
    const softTop = new Mesh(new SphereGeometry(1, 12, 8), new MeshBasicMaterial({ color: new Color(2.4, 2.2, 2.0) }));
    softTop.position.set(-2.2, 4.5, 2.5);
    softTop.scale.set(2.2, 0.4, 1.6);
    const softBack = new Mesh(new SphereGeometry(1, 12, 8), new MeshBasicMaterial({ color: new Color(1.6, 0.9, 1.1) }));
    softBack.position.set(2.6, 1.8, -3.0);
    softBack.scale.set(1.4, 0.8, 1.0);
    const softSide = new Mesh(new SphereGeometry(1, 12, 8), new MeshBasicMaterial({ color: new Color(0.7, 0.9, 1.4) }));
    softSide.position.set(-3.2, 1.4, -1.6);
    softSide.scale.set(1.3, 0.8, 1.1);
    envScene.add(softTop, softBack, softSide);
    const rt = pmrem.fromScene(envScene, 0.04);
    for (const m of [softTop, softBack, softSide]) { m.geometry.dispose(); m.material.dispose(); }
    pmrem.dispose();
    if (targetComplete(R3, gl, rt)) {
      B.envRT = rt;
      B.scene.environment = rt.texture;
    } else {
      rt.dispose();
    }
  }

  function freeRenderTargets() {
    if (target) { target.dispose(); target = null; }
    if (reflTarget) { reflTarget.dispose(); reflTarget = null; }
  }

  function makeRenderTargets(w, h) {
    freeRenderTargets();
    const rw = Math.max(1, Math.round(w * 0.5)), rh = Math.max(1, Math.round(h * 0.5));
    const made = makeTargets(R3, gl, floatOk, type => {
      target = new WebGLRenderTarget(w, h, { type, samples: 4, depthBuffer: true, stencilBuffer: false });
      target.texture.minFilter = LinearFilter;
      target.texture.magFilter = LinearFilter;
      reflTarget = new WebGLRenderTarget(rw, rh, { type, samples: 0, depthBuffer: true, stencilBuffer: false });
      reflTarget.texture.minFilter = LinearFilter;
      reflTarget.texture.magFilter = LinearFilter;
      return [target, reflTarget];
    }, freeRenderTargets);
    if (!made) {
      floatOk = false;
      failed = `49 cake three carbon: the ${w}x${h} 8-bit render target is incomplete`;
      return false;
    }
    floatOk = made.float;
    return true;
  }

  function resize(w, h) {
    if (!R3 || !(w > 0 && h > 0) || failed) return;
    if (target && W === w && H_ === h && targetScale === scale) return;
    W = w; H_ = h;
    R3.setSize(w, h, false);
    const tw = Math.max(1, Math.round(w * scale)), th = Math.max(1, Math.round(h * scale));
    if (!makeRenderTargets(tw, th)) return;
    targetScale = scale;
    const aspect = w / h, fov = G.fovOf(aspect);
    for (const cam of [B.camera, B.reflCam]) {
      cam.aspect = aspect;
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  function setRenderScale(s) {
    if (Number.isFinite(s)) {
      scale = Math.max(0.25, Math.min(1, s));
      if (R3 && W && H_) { const w = W, h = H_; W = 0; resize(w, h); }
    }
    return scale;
  }

  function reset() {
    st.az = (M.unit(st.seed, 11) - 0.5) * 0.8;
    st.kickEnv = 0; st.kickAt = null; st.eKickAt = null; st.eAmp = 0; st.onset = M.onsetCreate();
    st.jump = null; st.crumbAt = null; st.prevBeats = null; st.lastT = null; st.prevPieces = null;
    st.pending = []; st.spreadS = null; st.hopKS = 0; st.fadeAt = null;
  }

  function init(g, { width, height, seed = 1, renderScale = 0.5 } = {}) {
    if (R3) dispose();
    gl = g;
    st.seed = Math.max(1, Math.round(+seed) || 1);
    scale = Number.isFinite(+renderScale) ? Math.max(0.25, Math.min(1, +renderScale)) : 0.5;
    ready = false; failed = null;
    st.frames = 0; st.compileFrames = 0; st.kicks = 0; st.kicksFromEnergy = 0; st.jumps = 0; st.crumbs = 0;
    st.stages = {}; st.chops = 0; st.hopPeak = 0; st.squashMin = 1; st.maxMove = 0; st.maxMoveAt = null;
    st.prevN = 0; st.act = 0; st.triggerLog = []; st.triggerEnv = [0, 0]; st.calls = 0;
    const my = guard.next();
    tracked = trackGL(gl);
    try {
      floatOk = floatTargets(gl);
      R3 = new WebGLRenderer({ canvas: gl.canvas, context: gl, antialias: false, depth: true, stencil: false, alpha: false });
      R3.setPixelRatio(1);
      R3.autoClear = false;
      R3.toneMapping = NoToneMapping;
      R3.shadowMap.enabled = true;
      R3.shadowMap.type = PCFShadowMap;
      R3.shadowMap.autoUpdate = false;
      R3.debug.checkShaderErrors = true;
      R3.debug.onShaderError = (ctx, program, vs, fs) => {
        failed = '49 cake three carbon shader: ' + (ctx.getProgramInfoLog(program) || '') + (ctx.getShaderInfoLog(vs) || '') + (ctx.getShaderInfoLog(fs) || '');
      };
      B = build(st.seed);
      resize(width, height);
      if (failed) throw new Error(failed);
      buildStudioEnv();
      reset();

      // Precompile every pass and layer configuration against its own render target so no frame stalls later
      const jobs = [];
      R3.setRenderTarget(reflTarget);
      jobs.push(R3.compileAsync(B.scene, B.reflCam));
      R3.setRenderTarget(target);
      B.camera.layers.set(0);
      jobs.push(R3.compileAsync(B.scene, B.camera));
      B.camera.layers.set(1);
      jobs.push(R3.compileAsync(B.scene, B.camera));
      R3.setRenderTarget(null);
      jobs.push(R3.compileAsync(B.finalScene, B.finalCam));
      guard.settle(Promise.all(jobs), my, () => !!R3, () => { ready = true; }, e => { failed = e; });
    } catch (e) {
      guard.drop();
      try { teardown(); } catch (e2) { /* keep the primary init error */ }
      throw e;
    }
  }

  function press(slot, holdMs = 0, now = performance.now()) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: null, quantisedTo: now, fired: null };
    st.triggerLog.push(e);
    if (st.triggerLog.length > 256) st.triggerLog.shift();
    if (slot !== 1 && slot !== 2) { e.fired = false; return false; }
    st.pending.push({ slot, e });
    return true;
  }

  function release() { return true; }

  const _m = new Matrix4(), _q = new Quaternion(), _p = new Vector3(), _s = new Vector3(), _yAxis = new Vector3(0, 1, 0);

  function frame({ target: outTarget = null, t, beats, bpb = 4, bpm = 120, controls: ctl = {}, now = performance.now(), kicks, beatWeight, energy }) {
    if (!R3) return;
    const fw = outTarget ? outTarget.width : W, fh = outTarget ? outTarget.height : H_;
    resize(fw, fh);
    if (failed || !target || !reflTarget) {
      const f = failed || '49 cake three carbon: no render target';
      failed = null;
      throw new Error(f);
    }

    const tNow = Number.isFinite(t) ? t : now / 1000;
    const dt = st.lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, tNow - st.lastT));
    st.lastT = tNow;
    const b = Number.isFinite(beats) ? beats : 0, cb = M.cycleBeat(b);
    const dB = st.prevBeats === null ? 0 : b - st.prevBeats;
    const jumped = st.prevBeats !== null && !(dB >= 0 && dB <= 4);
    if (jumped) { st.jump = null; st.eKickAt = null; st.crumbAt = null; }
    if (jumped || st.fadeAt === null) st.fadeAt = tNow;
    const fadeIn = M.fadeInOf(tNow - st.fadeAt);

    const w = Number.isFinite(beatWeight) ? M.clamp01(beatWeight) : 1;
    const E = energy || { kick: 0, level: 0, bands: {} };
    const level = Number.isFinite(E.level) ? E.level : 0;
    st.act += (M.clamp01(w + (1 - w) * level * 1.6) - st.act) * (1 - Math.exp(-dt / 0.6));
    const BT = M.beatTerms(ctl.beatGain), tempo = bpm > 0 ? bpm : 120;

    for (const { slot, e } of st.pending.splice(0)) {
      if (slot === 1) { st.jump = { from: b, land: M.jumpLand(b) }; st.jumps++; st.triggerEnv[0] = 1; }
      else { st.crumbAt = b; st.crumbs++; st.triggerEnv[1] = 1; }
      e.fired = true; e.firedAt = now;
    }
    st.triggerEnv[0] *= Math.exp(-dt / 0.3);
    st.triggerEnv[1] *= Math.exp(-dt / 0.3);
    if (st.jump && b > st.jump.land + 3) st.jump = null;

    // Kicks: clock lane hits with a beat, else beat boundary; below confidence, audio energy onsets wobble the cake
    let nk = 0;
    if (!jumped) {
      if (Array.isArray(kicks)) nk = kicks.length;
      else if (st.prevBeats !== null && Math.floor(b) > Math.floor(st.prevBeats)) nk = 1;
    }
    st.kicks += nk;
    if (nk > 0) st.kickAt = tNow;
    st.kickEnv = st.kickAt === null ? 0 : M.kickEnvOf(tNow - st.kickAt);
    const fromEnergy = M.energyOnset(st.onset, E.kick, tNow) && w < 0.98;
    if (fromEnergy) { st.kicksFromEnergy++; st.eKickAt = b; st.eAmp = M.clamp01(E.kick); }
    const eWob = st.eKickAt === null ? 0 : (1 - w) * st.eAmp * Math.min(1.5, BT.squash + 0.5) * M.kickWobble(b - st.eKickAt);
    const J = M.jumpAt(st.jump, b);

    // Smooth knob glides so turning spread or beatGain in a single frame never jumps a wedge past the 0.1 comfort cap
    const spreadT = M.spreadOf(ctl.spread ?? 0.5), hopT = BT.hop * w, glide = 1 - Math.exp(-dt / M.GLIDE_S);
    if (st.spreadS === null || jumped) { st.spreadS = spreadT; st.hopKS = hopT; }
    else { st.spreadS += (spreadT - st.spreadS) * glide; st.hopKS += (hopT - st.hopKS) * glide; }
    const spread = st.spreadS;
    const S = M.stateAt(cb, { hopK: st.hopKS, sqK: BT.squash * w, spread, wob: eWob + J.sq, jumpHop: J.hop });
    st.stages[S.n] = (st.stages[S.n] || 0) + 1;
    if (!jumped && st.prevBeats !== null) {
      for (const c of M.CHOPS) if (M.cycleBeat(st.prevBeats) < c && cb >= c && cb - c < 1) st.chops++;
    }
    for (let k = 0; k < S.n; k++) {
      st.hopPeak = Math.max(st.hopPeak, S.pieces[4 * k + 2]);
      st.squashMin = Math.min(st.squashMin, S.pieces[4 * k + 3]);
    }
    if (st.prevPieces && st.prevN === S.n && !jumped && dB > 1e-4) {
      for (let k = 0; k < S.n; k++) {
        const slide = Math.abs(S.pieces[4 * k] - st.prevPieces[4 * k]);
        const hop = Math.abs(S.pieces[4 * k + 2] - st.prevPieces[4 * k + 2]);
        const mv = Math.max(slide, hop) / (dB * 30);
        if (mv > st.maxMove) {
          st.maxMove = mv;
          st.maxMoveAt = {
            cb: +cb.toFixed(3), dB: +dB.toFixed(4), n: S.n, k, what: slide >= hop ? 'slide' : 'hop',
            w: +w.toFixed(3), g: +BT.g.toFixed(3), spread: +spread.toFixed(3), jump: !!st.jump,
          };
        }
      }
    }
    st.prevPieces = S.pieces;
    st.prevN = S.n;

    // Camera sway + orbit turn + small chop shake on crack beats
    const orbit = M.orbitRate(ctl.orbit ?? 0.5);
    if (!jumped && dB > 0) st.az = (st.az + dB * orbit * 2 * Math.PI / M.BEATS) % (2 * Math.PI);
    const cam = S.cam.slice();
    cam[0] += st.az;
    const chop = M.CHOPS.find(c => cb >= c && cb < c + 0.6);
    if (chop !== undefined) {
      const tau = cb - chop;
      cam[0] += BT.shake * w * Math.exp(-tau * 10) * Math.sin(tau * 60);
    }

    // Light & palette: rim swells ONLY on the layer-1 cake silhouette; background bokeh stays steady (never breathes
    // with the beat or section crashes, per SKILL.md section 4, 25 Dec)
    const eEnv = st.eKickAt === null ? 0 : st.eAmp * Math.exp(-Math.max(0, b - st.eKickAt) * 5);
    const rim = BT.rim * (w * st.kickEnv + (1 - w) * eEnv);
    const bokeh = 0;
    const sinceDrop = M.sinceDrop(cb, tempo), sinceCrumb = st.crumbAt === null ? -1 : (b - st.crumbAt) * 60 / tempo;
    const crumbT = [sinceDrop, sinceCrumb].filter(x => x > 0 && x < M.CRUMB_S).reduce((a, x) => Math.min(a, x), Infinity);
    const activeCrumbT = Number.isFinite(crumbT) ? crumbT : -1;
    const pal = M.paletteAt(ctl.colour ?? 0);
    st.prevBeats = b;

    // Update 3D stage visibility and wedge poses
    for (const n of M.STAGES) {
      const sg = B.stageGroups[n];
      sg.group.visible = n === S.n;
      if (n === S.n) {
        for (let k = 0; k < n; k++) {
          const P = G.piecePose(n, k, S.pieces);
          const wedge = sg.wedges[k];
          wedge.root.position.set(P.rootPos[0], P.rootPos[1], P.rootPos[2]);
          wedge.root.rotation.y = P.rootRotY;
          wedge.body.scale.set(P.scale[0], P.scale[1], P.scale[2]);
        }
      }
    }

    // Update flying crumbs and jam drops
    const crumbs = M.crumbsAt(st.seed, activeCrumbT);
    for (let i = 0; i < M.N_CRUMBS; i++) {
      const rad = crumbs[4 * i + 3];
      if (rad > 0) {
        _p.set(crumbs[4 * i], crumbs[4 * i + 1], crumbs[4 * i + 2]);
        _q.setFromAxisAngle(_yAxis, activeCrumbT * (2.5 + (i % 5)) + i);
        _s.set(rad, rad, rad);
        _m.compose(_p, _q, _s);
      } else {
        _m.makeScale(0, 0, 0);
      }
      if (i < 3) B.jamDrops.setMatrixAt(i, _m);
      else B.crumbsMesh.setMatrixAt(i - 3, _m);
    }
    B.jamDrops.instanceMatrix.needsUpdate = true;
    B.crumbsMesh.instanceMatrix.needsUpdate = true;

    // Update camera and mirrored reflection camera
    const pose = G.cameraPose(cam, M.BASE_Y);
    B.camera.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
    B.camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
    B.reflCam.position.set(pose.reflPos[0], pose.reflPos[1], pose.reflPos[2]);
    B.reflCam.lookAt(pose.reflTarget[0], pose.reflTarget[1], pose.reflTarget[2]);

    // Update lights and room uniforms from the Oklab-interpolated palette
    B.keyLight.color.setRGB(pal.key[0], pal.key[1], pal.key[2]);
    B.fillLight.color.setRGB(pal.fill[0], pal.fill[1], pal.fill[2]);
    B.rimLight.color.setRGB(pal.rim[0], pal.rim[1], pal.rim[2]);
    B.rimLight.intensity = 1.65 * (1 + 1.15 * rim);
    B.frostMat.sheenColor.setRGB(
      0.55 + 0.45 * pal.rim[0],
      0.42 + 0.45 * pal.rim[1],
      0.32 + 0.45 * pal.rim[2],
    );
    B.hemiLight.color.setRGB(
      0.55 * pal.key[0] + 0.35 * pal.fill[0],
      0.55 * pal.key[1] + 0.35 * pal.fill[1],
      0.55 * pal.key[2] + 0.35 * pal.fill[2],
    );
    B.hemiLight.groundColor.setRGB(pal.room[0] * 2.4, pal.room[1] * 2.4, pal.room[2] * 2.4);

    const ru = B.roomMat.uniforms;
    ru.uRoom.value.set(pal.room[0], pal.room[1], pal.room[2]);
    ru.uBok0.value.set(pal.bokeh[0][0], pal.bokeh[0][1], pal.bokeh[0][2]);
    ru.uBok1.value.set(pal.bokeh[1][0], pal.bokeh[1][1], pal.bokeh[1][2]);
    ru.uBok2.value.set(pal.bokeh[2][0], pal.bokeh[2][1], pal.bokeh[2][2]);
    ru.uRimC.value.set(pal.rim[0], pal.rim[1], pal.rim[2]);
    ru.uDrift.value = (cb / M.BEATS) * Math.PI * 2;

    // ======================= draw
    if (!ready) {
      R3.setRenderTarget(null);
      R3.setClearColor(0x000000, 1);
      R3.clear(true, true, false);
      st.compileFrames++;
      st.fadeAt = tNow;   // start the 1.5 s fade-in when the compiled scene first draws
    } else {
      let calls = 0;
      // 1. Update keyLight's shadow map FIRST (both layer-0 plate and layer-1 cake/crumbs are visible), then render the
      // quarter-scale planar reflection (reflCam sees layers 1 & 2 only, so the reflection gets this frame's shadow map!)
      R3.shadowMap.needsUpdate = true;
      R3.setRenderTarget(reflTarget);
      R3.setClearColor(0x000000, 1);
      R3.clear(true, true, false);
      R3.render(B.scene, B.reflCam);
      calls += R3.info.render.calls;

      // 2. Main 4x MSAA half-float target, split by camera layers so rimLight touches only the cake & crumbs (reusing the
      // shadow map just rendered above; WebGLShadowMap already reset needsUpdate to false)
      const rfu = B.reflMat.uniforms;
      rfu.tRefl.value = reflTarget.texture;
      rfu.uTargetRes.value.set(target.width, target.height);
      rfu.uCamPos.value.set(pose.pos[0], pose.pos[1], pose.pos[2]);

      R3.setRenderTarget(target);
      R3.setClearColor(0x000000, 1);
      R3.clear(true, true, false);
      B.camera.layers.set(0);
      R3.render(B.scene, B.camera);
      calls += R3.info.render.calls;

      B.camera.layers.set(1);
      R3.render(B.scene, B.camera);
      calls += R3.info.render.calls;

      // 3. Final pass to the host canvas: vignette, ACES tone map, linear -> sRGB, fade-in, ±0.5/255 dither
      R3.setRenderTarget(null);
      const fu = B.finalMat.uniforms;
      fu.tScene.value = target.texture;
      fu.uExposure.value = ctl.intensity ?? 1;
      fu.uOpacity.value = (ctl.opacity ?? 1) * fadeIn;
      fu.uFrame.value = st.frames % 1024;
      R3.render(B.finalScene, B.finalCam);
      calls += R3.info.render.calls;
      st.calls = calls;
    }

    st.frames++;
    st.view = {
      bar: Math.floor(cb / bpb), cycleBeat: cb, n: S.n, open: S.open, palette: pal.name, cam,
      three: REVISION, calls: st.calls, floatTargets: floatOk,
      render: target ? [target.width, target.height] : [0, 0], canvas: [fw, fh],
    };
    st.metrics = {
      act: st.act, w, n: S.n, open: S.open, stages: { ...st.stages }, chops: st.chops,
      kicks: st.kicks, kicksFromEnergy: st.kicksFromEnergy,
      hopPeak: st.hopPeak, squashMin: st.squashMin, maxMove: st.maxMove, maxMoveAt: st.maxMoveAt,
      compileFrames: st.compileFrames, compiled: ready, orbit, spread: spreadT,
      jumps: st.jumps, crumbs: st.crumbs, crumbT: activeCrumbT,
      rim, bokeh, beat: { g: BT.g, hop: BT.hop, squash: BT.squash, rim: BT.rim, now: rim },
    };
  }

  function dispose() {
    if (!R3 && !tracked) return;
    guard.drop();
    teardown();
  }

  function teardown() {
    if (B) {
      if (B.keyLight && B.keyLight.shadow && B.keyLight.shadow.map) B.keyLight.shadow.map.dispose();
      if (B.envRT) B.envRT.dispose();
      B.jamDrops.dispose();
      B.crumbsMesh.dispose();
      for (const g of B.geos) g.dispose();
      for (const m of B.mats) m.dispose();
      for (const t of B.texs) t.dispose();
    }
    freeRenderTargets();
    if (R3) {
      R3.setRenderTarget(null);
      R3.resetState();
      R3.dispose();
    }
    if (tracked) tracked.release();
    tracked = null;
    R3 = null; B = null; gl = null; W = H_ = 0; targetScale = 0; ready = false;
  }

  return {
    id: '49-cake-three-carbon', title: '49 · Cake Three (Carbon)',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger(name) { const i = ['jump', 'crumbs'].indexOf(name); return i >= 0 ? press(i + 1) : false; },
    qa: {
      get view() { return st.view; },
      get metrics() { return st.metrics; },
      get triggerLog() { return st.triggerLog; },
      get triggerEnv() { return st.triggerEnv; },
      get frames() { return st.frames; },
      get renderScale() { return scale; },
      get compiled() { return ready; },
      get glLive() { return tracked ? tracked.live : 0; },
      get layers() {
        if (!B) return null;
        const stageMasks = {};
        for (const n of M.STAGES) {
          const masks = new Set();
          B.stageGroups[n].group.traverse(o => masks.add(o.layers.mask));
          stageMasks[n] = [...masks];
        }
        return {
          rimLight: B.rimLight.layers.mask,
          rimTarget: B.rimLight.target.layers.mask,
          keyLight: B.keyLight.layers.mask,
          keyShadowCamera: B.keyLight.shadow.camera.layers.mask,
          fillLight: B.fillLight.layers.mask,
          hemiLight: B.hemiLight.layers.mask,
          reflCam: B.reflCam.layers.mask,
          room: B.roomDome.layers.mask,
          floor: B.floorObjs.map(o => o.layers.mask),
          crumbs: B.crumbsMesh.layers.mask,
          jamDrops: B.jamDrops.layers.mask,
          stages: stageMasks,
          hasShadowMap: !!(B.keyLight.shadow && B.keyLight.shadow.map),
        };
      },
    },
  };
}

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
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  ...MACROS.map(m => ({ name: m.name, label: m.label, kind: 'range', default: m.default, ...(m.name === 'spread' ? { amount: true } : {}) })),
  ...TRIGGERS.map(t => ({ name: t.name, label: t.label, kind: 'action' })),
];
export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.5, min: 0.25, max: 1 },
];
export const intensityOf = m => 0.6 + 0.8 * M.clamp01(m);

const scene = createScene();
export default {
  ...scene,
  inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL],
  pin: ['seed'], outputs: [],
  macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 1 },
};

const knobsOf = (params, names) => Object.fromEntries([['beat', params.beatKnob], ...names.map(n => [n, params[n + 'Knob']])]);
export const HOST = {
  title: '49 · Cake Three (Carbon)', hudName: '49 cake three carbon', surface: 'cake',
  theme: { text: '#fff6ee', h3: '#ff4d9e', label: '#e8d6dc', border: '#3a2032', button: '#14080f', on: '#3a1024', onBorder: '#ff4d9e', link: '#4fa0ff' },
  drop: [M.BARS, 5], lanes: ['kick'], knobs: { orbit: 2, spread: 3, colour: 4 }, macroAliases: MACROS.map(m => m.name),
  detail: [['renderScale', 0.25, 1, 0.5, 'real']],
  hud: (m, v) => ` · ${m.n ?? 2} pieces · open ${(m.open ?? 0).toFixed(2)} · ${v.palette || 'party'} · beat ${(m.w ?? 0).toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get cake() {
      const m = S.metrics || {}, v = S.view || {};
      return {
        act: m.act, w: m.w, n: m.n, open: m.open, stages: m.stages, chops: m.chops,
        kicks: m.kicks, kicksFromEnergy: m.kicksFromEnergy, hopPeak: m.hopPeak,
        squashMin: m.squashMin, maxMove: m.maxMove, maxMoveAt: m.maxMoveAt,
        compileFrames: m.compileFrames, compiled: S.compiled, three: v.three, calls: v.calls,
        floatTargets: v.floatTargets, render: v.render, orbit: m.orbit, spread: m.spread,
        jumps: m.jumps, crumbs: m.crumbs, rim: m.rim, bokeh: m.bokeh,
        cycleBeat: v.cycleBeat, palette: v.palette,
        knobs: knobsOf(params, ['orbit', 'spread', 'colour']), controls: state.ctlNow,
      };
    },
    comfort: { ...M.COMFORT },
  }),
};
