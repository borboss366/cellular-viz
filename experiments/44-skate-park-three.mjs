// 44 · Skate Park Three: 19's torus track built again with three.js on the scene host (scene.html?s=44-skate-park-three).
// A #85 module (init / resize / frame / press / release / dispose / reset, qa); its adapter is the HOST export at the end.
// three.js r187 (npm three@0.187.0), vendored flat in experiments/vendor/ (see 42-cake-three.mjs). Built for #591, on
// the user's brief and plan of 24 Dec: the torus track only; a free ride and a morph between tracks may come later,
// so a track is one object (TRACKS: its rail, its surroundings, its colours) and a new one is an entry beside it.
// The look:
//   reference  a night ride on a lit coaster rail that winds round a dark glass doughnut, high over a city at night,
//              the camera low and close behind the rider (19's pace: 0.5 units a beat, a trick lasts 8 bars)
//   palette    rail amber #ff7a2a with a hot core #ffe0a0, violet glass #1a0c3a with a lavender lattice #8c7cff, city
//              teal #1fc8b4, sky indigo #0a0620 to #1c0f3a; the colour knob walks to ice (0) and magenta (1)
//   light      the rail is the light: it glows and lights the glass (the rider's light, the kick's light running
//              ahead); a dim cool key from above and the sky's band on the horizon, in the glass's reflections
//   motion     beat: a packet of light runs ahead along the rail and lights the beads it passes; bar: the city below
//              takes a new prime; section (16 bars): a new knot (2,3) -> (3,5) -> (5,8) with a low 1-bar transfer, and an
//              8-bar trick (lift, slow hang, a roll, land) at bar 6
//   rider      a honey badger astride a rocket (#601), the flame the trail's source; it jams on a locked beat (a nod
//              each beat, a sway across the bar, a fist pump on some downbeats), now and then waves a paw to the camera
//              or shakes its paws (seeded, one action a 2-bar slot, more waves in no-beat calm), grips the rocket in the air
//   kick       the light along the rail and the beads, which throw thin horizontal streaks; the lattice near the rider
//              brightens a little. No frame-wide flash. No beat: the music's own kicks send the light; the rest runs on
// Film effects (the user's picks, 24 Dec): 1 a long-exposure light trail (the last 4 bars of the rider's path), 2 lens
// streaks from the lit beads, 3 a dolly zoom through the trick, 4 slow motion at the trick's peak for the rider and the
// camera only (the clock never slows; the landing stays on its bar). Its maths: 44-skate-park-three-math.mjs.
// Colour: linear sRGB inside, output SRGBColorSpace with ACESFilmicToneMapping, in the final pass only, then ±0.5/255 dither.
// ?rider=glb (#609 stage 3, a test): the badger and its rocket made in Blender (experiments/assets/44/badger.glb, by
// tools/blender/44-badger/; docs/CELLULAR_VIZ_BRIEF_BLENDER_BADGER.md) in place of the code-built ones, loaded by three's
// GLTFLoader (vendored for 42's ?cake=glb, imported only on this path). The default stays the code-built rider and
// loads no file. The flame, the lamp, the trail, the camera and the schedule stay the scene's; the file's actions are
// set from M.riderMix every frame (below, attachRider).
import {
  WebGLRenderer, WebGLRenderTarget, Scene, PerspectiveCamera, OrthographicCamera, Mesh, Points, InstancedMesh, Object3D,
  BufferGeometry, BufferAttribute, Float32BufferAttribute, PlaneGeometry, SphereGeometry, TorusGeometry, BoxGeometry, CapsuleGeometry, LatheGeometry, ExtrudeGeometry, Shape, CircleGeometry, CylinderGeometry, ConeGeometry, Matrix4,
  MeshPhysicalMaterial, MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, DirectionalLight, HemisphereLight, PointLight,
  PMREMGenerator, Color, Vector2, Vector3, Vector4, ACESFilmicToneMapping, NoToneMapping, SRGBColorSpace, HalfFloatType, UnsignedByteType,
  AdditiveBlending, FrontSide, BackSide, DoubleSide, LinearFilter, REVISION, DataTexture, RedFormat, NearestFilter,
  AnimationMixer, LoopRepeat,
} from './vendor/three.module.js';
import * as M from './44-skate-park-three-math.mjs';
import { applyCamera } from './host/three-kit.js';

export { M };
export const THREE_REVISION = '187';
const N_STARS = 900, RING = 10, RAIL_RADIUS = 0.075, CITY = 128, STREAKS = 8;

// ---------------------------------------------------------------- shaders (each heavy function once)
const NOISE = `float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }`;
// a line of about px pixels at any distance (no shimmer at 960x540): the lattice, the floor's grid
const LINE = `float pxLine(float x, float px) { float d = (0.5 - abs(fract(x) - 0.5)) / max(fwidth(x), 1e-4); return 1.0 - smoothstep(px * 0.5, px, d); }`;
const QUAD_VS = `varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// the sky all round: slow aurora folds, a band low on the horizon; z is up
const SKY_VS = `varying vec3 vD;
void main() { vD = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position.z = gl_Position.w * 0.99999; }`;
const SKY_FS = `uniform vec3 uLo, uHi, uAcc; uniform float uT;
varying vec3 vD;
void main() {
  vec3 d = normalize(vD); float a = atan(d.y, d.x), el = d.z;
  float fold = 0.5 + 0.5 * sin(a * 3.0 + 1.7 * sin(el * 3.0 + uT * 0.05) + uT * 0.03);
  float fold2 = 0.5 + 0.5 * sin(a * 5.0 - 2.3 * sin(el * 2.2 - uT * 0.04) - uT * 0.02);
  float band = exp(-pow((el - 0.10) / 0.34, 2.0));
  vec3 c = mix(uLo, uHi, smoothstep(-0.2, 0.7, el)) * (1.0 + 2.2 * band * fold);
  c += uAcc * 0.05 * band * pow(fold * fold2, 3.0);
  gl_FragColor = vec4(c, 1.0);
}`;
const STAR_VS = `attribute vec4 aD; uniform float uT, uPx; varying float vA;
void main() { vec4 q = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * q;
  gl_PointSize = clamp(uPx * (0.0035 + 0.006 * aD.w), 1.5, 5.0); vA = (0.3 + 0.7 * aD.x) * (0.7 + 0.3 * sin(uT * (0.4 + aD.y) + aD.z * 40.0)); }`;
const STAR_FS = `uniform vec3 uCol; varying float vA;
void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(uCol * vA * smoothstep(1.0, 0.0, r) * 0.6, 1.0); }`;
// the floor far below: a fine grid, the city's cells (19's mod-p points) with a glow round each, a wide glow under the
// torus and a haze toward the horizon in the sky's colour, so the hole of the doughnut is never a black pit
const FLOOR_VS = `varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FLOOR_FS = `uniform sampler2D tCity; uniform float uP, uCityMix; uniform vec3 uCell, uGrid, uRail, uRider, uEye, uHaze;
varying vec3 vW;
${LINE}
float cell(vec2 c) { return texture2D(tCity, (floor(c) + 0.5) / ${CITY.toFixed(1)}).r; }
void main() {
  vec2 xy = vW.xy; float dist = length(vW - uEye);
  float fade = exp(-dist * 0.03);
  vec2 c = (xy + 14.0) / 28.0 * uP;
  float inside = step(0.0, c.x) * step(c.x, uP) * step(0.0, c.y) * step(c.y, uP);
  float lit = cell(c) * inside;
  vec2 cf = abs(fract(c) - 0.5); float tile = 1.0 - smoothstep(0.30, 0.42, max(cf.x, cf.y));
  // the glow round lit cells: the four neighbours, soft
  float halo = (cell(c + vec2(1.0, 0.0)) + cell(c - vec2(1.0, 0.0)) + cell(c + vec2(0.0, 1.0)) + cell(c - vec2(0.0, 1.0))) * 0.25 * inside;
  float grid = max(pxLine(xy.x * 0.5, 1.5), pxLine(xy.y * 0.5, 1.5)) * 0.6 + max(pxLine(c.x, 1.2), pxLine(c.y, 1.2)) * inside * 0.5;
  float under = exp(-pow(length(xy) / 9.0, 2.0));          // the glow under the doughnut
  float pool = exp(-length(xy - uRider.xy) * 0.35);
  vec3 col = uGrid * (grid * 0.5 + under * 0.35) + uCell * (lit * tile * 1.3 + (lit * 0.25 + halo * 0.35) * (1.0 - tile)) * uCityMix + uRail * pool * 0.12;
  col = col * fade + uHaze * (1.0 - fade) * 0.9;
  gl_FragColor = vec4(col, 1.0);
}`;
// the trail: a ribbon of the rider's path over 4 bars, a bright head and a long fading exposure behind it
const TRAIL_VS = `attribute float aF; varying float vF; attribute float aSide; varying float vSide; attribute float aNear; varying float vNear;
void main() { vF = aF; vSide = aSide; vNear = aNear; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const TRAIL_FS = `uniform vec3 uCol, uCore; varying float vF; varying float vSide; varying float vNear;
void main() { float x = 1.0 - abs(vSide), a = exp(-vF * 30.0) * 1.2 + 0.55 * pow(1.0 - vF, 2.0); gl_FragColor = vec4(mix(uCol, uCore, x * x * exp(-vF * 12.0)) * a * x * vNear, 1.0); }`;
// the glow (43's): down five times with a soft knee, then back up with a tent
const DOWN_FS = `uniform sampler2D tIn; uniform vec2 uPx; uniform float uFirst; varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) c += min(texture2D(tIn, vUv + (vec2(x, y) * 2.0 - 1.0) * uPx).rgb, vec3(12.0));
  c *= 0.25;
  if (uFirst > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.4, 1.8, l); }
  gl_FragColor = vec4(c, 1.0);
}`;
const UP_FS = `uniform sampler2D tIn; uniform vec2 uPx; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tIn, vUv).rgb * 4.0;
  c += 2.0 * (texture2D(tIn, vUv + vec2(uPx.x, 0.0)).rgb + texture2D(tIn, vUv - vec2(uPx.x, 0.0)).rgb + texture2D(tIn, vUv + vec2(0.0, uPx.y)).rgb + texture2D(tIn, vUv - vec2(0.0, uPx.y)).rgb);
  c += texture2D(tIn, vUv + uPx).rgb + texture2D(tIn, vUv - uPx).rgb + texture2D(tIn, vUv + vec2(uPx.x, -uPx.y)).rgb + texture2D(tIn, vUv + vec2(-uPx.x, uPx.y)).rgb;
  gl_FragColor = vec4(c / 16.0, 1.0);
}`;
// the final pass: the picture, its glow, the beads' lens streaks (effect 2: thin, horizontal, only where a lit bead is in
// view and not behind the torus), the vignette, tone mapping, sRGB, dither
const FINAL_FS = `uniform sampler2D tScene, tGlow;
uniform float uFade, uFrame, uAspect;
uniform vec4 uStreak[${STREAKS}];   // x, y in uv, strength, -
uniform vec3 uStreakCol;
varying vec2 vUv;
${NOISE}
void main() {
  vec3 c = texture2D(tScene, vUv).rgb + texture2D(tGlow, vUv).rgb * 0.35;
  float sk = 0.0;
  for (int i = 0; i < ${STREAKS}; i++) {
    vec4 s = uStreak[i]; if (s.z <= 0.0) continue;
    vec2 d = (vUv - s.xy) * vec2(uAspect, 1.0);
    sk += s.z * (exp(-abs(d.y) / 0.0022) * exp(-abs(d.x) / 0.10) + 0.25 * exp(-abs(d.y) / 0.006) * exp(-abs(d.x) / 0.28));
  }
  c += uStreakCol * min(sk, 3.0);
  c *= mix(1.0, 0.0, smoothstep(0.5, 1.0, length(vUv - 0.5) * 1.42));   // the corners (d = 1) go to true black, as 43's
  gl_FragColor = vec4(c * uFade, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = max(gl_FragColor.rgb + (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0, 0.0);
}`;
// the rail's light: its own colour, brighter round the rider, softer next to the camera (it passes under the lens), and
// the kick's packets running ahead as comets with a tail (one copy, shared by the three rails' material)
const RAIL_CHUNK = `
uniform vec3 uRailCol, uRailCore; uniform float uRiderS, uLen, uFade;
uniform vec4 uPk[${M.PACKETS}];   // s, lead (the wave's leading edge, 0 for a comet), amp, the way it has come
varying float vS;
float ringD(float a, float b) { float d = a - b; return d - uLen * floor(d / uLen + 0.5); }
vec3 railLight() {
  float dr = ringD(vS, uRiderS), near = dr > 0.0 ? exp(-dr * 0.5) : exp(dr * 2.0);   // ahead of the rider, not back toward the lens
  float pk = 0.0;
  for (int i = 0; i < ${M.PACKETS}; i++) { vec4 p = uPk[i]; if (p.z <= 0.0) continue; float d = ringD(vS, p.x);
    // ahead of it a front (the wave's spans its lead); behind it a tail only over the rail it has passed (a tail on
    // rail it had not reached lit a stretch by the lens at once on the kick: the box's rise row, #591)
    float w = p.y > 0.0 ? ${M.WAVE_W.toFixed(2)} : ${M.COMET_W.toFixed(2)};
    pk += p.z * (d > 0.0 ? exp(-d * d / max(w, 0.5 * p.y * p.y)) : exp(d / (0.4 + 4.0 * w)) * (0.55 + 0.45 * exp(-d * d / w)) * smoothstep(-p.w - 0.3, -p.w + 0.1, d)); }
  return uRailCol * (0.3 + 0.45 * near) + uRailCore * pk * 2.6;
}
// near the lens a rail fades with its distance, all of its light (glow, the kick's light, the lights and reflections on
// it): a loop sweeping past the lens filled a 10-degree window with light (the box's comfort rows, #591)
float railLens(float camDist) { return mix(0.15, 1.0, smoothstep(0.8, 3.0, camDist)); }`;
const TORUS_CHUNK = `varying vec2 vTUv; uniform vec3 uLattice; uniform float uSurf, uKickL; uniform vec3 uRiderP;
${LINE}`;

// Every GL object three makes on the host's context, so dispose can free them all (43's, as it is; #554's kit)
const GL_KINDS = ['Texture', 'Framebuffer', 'Renderbuffer', 'Buffer', 'VertexArray', 'Shader', 'Program', 'Query', 'Sampler', 'TransformFeedback'];
export function trackGL(gl) {
  const made = new Map(), own = [];
  for (const kind of GL_KINDS) {
    const c = 'create' + kind, d = 'delete' + kind;
    if (typeof gl[c] !== 'function' || typeof gl[d] !== 'function') continue;
    const oc = gl[c], od = gl[d], hadC = Object.prototype.hasOwnProperty.call(gl, c), hadD = Object.prototype.hasOwnProperty.call(gl, d);
    gl[c] = function (...a) { const o = oc.apply(gl, a); if (o) made.set(o, od); return o; };
    gl[d] = function (o) { made.delete(o); return od.call(gl, o); };
    own.push([c, oc, hadC], [d, od, hadD]);
  }
  return {
    get live() { return made.size; },
    release() {
      for (const [o, del] of made) del.call(gl, o);
      const n = made.size; made.clear();
      for (const [k, orig, had] of own) { if (had) gl[k] = orig; else delete gl[k]; }
      return n;
    },
  };
}

// the tube of one knot's rail, rings carried along it, with the arc length per vertex; wound outward, one-sided.
// The closing seam: a ring frame carried once round a knot comes back turned by some angle (the loop's twist), so that
// twist is spread evenly along the loop and the frame closes on itself (taken all at the last step, the closing band
// was twisted and some of its faces turned inward); and the first ring is repeated at the end with the full length,
// so the arc length never runs backwards from len to 0 across the seam
export function railGeometry(rail) {
  const n = rail.N, rings = n + 1;
  const frames = [];
  let N1 = M.norm3(M.cross3(rail.T[0], [0, 0, 1]));
  for (let i = 0; i <= n; i++) { const T = rail.T[i % n]; N1 = M.norm3(M.sub3(N1, M.mul3(T, M.dot3(N1, T)))); frames.push(N1); }
  const T0 = rail.T[0], F0 = frames[0], Fn = frames[n], twist = Math.atan2(M.dot3(M.cross3(F0, Fn), T0), M.dot3(F0, Fn));
  const pos = new Float32Array(rings * RING * 3), nor = new Float32Array(rings * RING * 3), sa = new Float32Array(rings * RING), idx = new Uint32Array(n * RING * 6);
  let v = 0, k = 0;
  for (let i = 0; i < rings; i++) {
    const ii = i % n, T = rail.T[ii], f = frames[i], c = -twist * i / n;   // turn the carried frame back by its share
    const A = M.norm3(M.add3(M.mul3(f, Math.cos(c)), M.mul3(M.cross3(T, f), Math.sin(c)))), B = M.cross3(T, A);
    for (let j = 0; j < RING; j++) {
      const a = j / RING * 2 * Math.PI, d = M.add3(M.mul3(A, Math.cos(a)), M.mul3(B, Math.sin(a)));
      pos.set(M.add3(rail.pts[ii], M.mul3(d, RAIL_RADIUS)), v * 3); nor.set(d, v * 3); sa[v] = i === n ? rail.len : rail.cum[ii]; v++;
    }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < RING; j++) {
    const a = i * RING + j, b = i * RING + (j + 1) % RING, c = (i + 1) * RING + j, d = (i + 1) * RING + (j + 1) % RING;
    idx.set([a, b, c, b, d, c], k); k += 6;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3)); g.setAttribute('normal', new BufferAttribute(nor, 3)); g.setAttribute('aS', new BufferAttribute(sa, 1));
  g.setIndex(new BufferAttribute(idx, 1));
  return g;
}

// ---------------------------------------------------------------- tracks: one object each (rail, surroundings, colours)
// A track builds its own meshes into the scene and updates them from the stepper's frame. Free ride and morph come later
// as entries beside this one; the rider, the trail, the sky and the passes are shared.
const TRACKS = {
  torus: {
    name: 'torus', palettes: M.PALETTES,
    build({ scene, keep, step }) {
      // the doughnut: dark glass with its period lattice lit and a soft rim; the surface knob goes from the lattice alone
      // (19's look) to solid lacquer
      const TU = { uLattice: { value: new Color() }, uSurf: { value: 0.5 }, uKickL: { value: 0 }, uRiderP: { value: new Vector3() } };
      const torusMat = keep(new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.3, side: FrontSide }));
      torusMat.onBeforeCompile = s => {
        Object.assign(s.uniforms, TU);
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vTUv; varying vec3 vWp;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvTUv = uv;')
          .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${TORUS_CHUNK}\nvarying vec3 vWp;`)
          .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  float lat = max(pxLine(vTUv.x * 48.0, 2.0), pxLine(vTUv.y * 16.0, 2.0));
  if (uSurf < 0.25 && lat < 0.5 - uSurf * 2.0) discard;`)
          .replace('#include <emissivemap_fragment>', `float rimF = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.5);
  float nearR = exp(-length(vWp - uRiderP) * 0.45);
  totalEmissiveRadiance = uLattice * (lat * (0.16 + 0.10 * uKickL * nearR) * mix(2.5, 0.5, uSurf) + rimF * 0.05 + 0.012);`);
      };
      const torus = new Mesh(keep(new TorusGeometry(M.R, M.TUBE_R, 96, 320)), torusMat);
      scene.add(torus);

      // the rails, one per knot, made once (all compiled at init); the current one is drawn, and in a transfer the one it
      // leaves too, the two crossfading
      const RU = { uRailCol: { value: new Color() }, uRailCore: { value: new Color() } };
      const rails = M.KNOTS.map((_, i) => {
        const rail = step.railOf(i), u = { ...RU, uFade: { value: 1 }, uRiderS: { value: 0 }, uLen: { value: rail.len }, uPk: { value: Array.from({ length: M.PACKETS }, () => new Vector4()) } };
        // blended, so a rail fades in and out over a transfer (switched on in one frame, the incoming knot's nearest loop
        // filled a corner of the frame at once: the box's rise row, #591). Premultiplied, so the fade is applied once
        // (three multiplies the colour by the alpha; blended plainly it was faded twice); no depth write while it fades
        const mat = keep(new MeshStandardMaterial({ color: 0x141414, roughness: 0.55, metalness: 0.1, envMapIntensity: 0.15, transparent: true, premultipliedAlpha: true }));
        mat.onBeforeCompile = s => {
          Object.assign(s.uniforms, u);
          s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aS; varying float vS;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvS = aS;');
          s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${RAIL_CHUNK}`).replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = railLight();')
            .replace('#include <opaque_fragment>', 'outgoingLight *= railLens(length(vViewPosition)); diffuseColor.a = uFade;\n#include <opaque_fragment>');
        };
        mat.customProgramCacheKey = () => 'skate44-rail';   // one program for the three rails
        const mesh = new Mesh(keep(railGeometry(rail)), mat); mesh.frustumCulled = false; scene.add(mesh);
        return { rail, mesh, u, beads: M.beadsOf(rail) };
      });

      // the beads: 24 along the knot, lit as the kick's light passes; they throw the lens streaks. Twice 24: in a transfer
      // the rail it leaves keeps its beads, fading out with it (they went in one frame)
      const beads = new InstancedMesh(keep(new SphereGeometry(0.1, 16, 10)), keep(new MeshBasicMaterial({ color: 0xffffff })), 2 * M.BEADS);
      beads.frustumCulled = false; scene.add(beads);
      for (let i = 0; i < 2 * M.BEADS; i++) beads.setColorAt(i, new Color(1, 1, 1));

      // the floor and the city in it
      const cityData = new Uint8Array(CITY * CITY), cityTex = keep(new DataTexture(cityData, CITY, CITY, RedFormat, UnsignedByteType));
      cityTex.magFilter = NearestFilter; cityTex.minFilter = NearestFilter; cityTex.needsUpdate = true;
      const floorU = { tCity: { value: cityTex }, uP: { value: 31 }, uCityMix: { value: 1 }, uCell: { value: new Color() }, uGrid: { value: new Color() }, uRail: { value: new Color() }, uRider: { value: new Vector3() }, uEye: { value: new Vector3() }, uHaze: { value: new Color() } };
      const floor = new Mesh(keep(new PlaneGeometry(240, 240)), keep(new ShaderMaterial({ vertexShader: FLOOR_VS, fragmentShader: FLOOR_FS, uniforms: floorU })));
      floor.position.z = -3.4; floor.frustumCulled = false; scene.add(floor);
      let cityBar = null;
      const _d = new Object3D(), _c = new Color();

      return {
        rails, beads, torusMat,
        // the beads lit now: where they are, how much, for the streaks
        update(F, pal, surf) {
          const lin = (c, rgb, k = 1) => c.setRGB(rgb[0] * k, rgb[1] * k, rgb[2] * k);
          lin(torusMat.color, pal.body, 1 + 2 * surf); torusMat.roughness = 0.42 - 0.3 * surf; TU.uSurf.value = surf; lin(TU.uLattice.value, pal.lattice);
          TU.uKickL.value = F.packets.reduce((a, p) => a + p.amp * Math.exp(-p.age * 2), 0); TU.uRiderP.value.set(...F.rider.pos);
          lin(RU.uRailCol.value, pal.rail); lin(RU.uRailCore.value, pal.core);
          rails.forEach((R, i) => {
            // over a transfer the new rail fades in in its first half and the old one out in its second
            const tu = F.rider.transfer, from = tu >= 0 ? F.rider.from : -1, on = i === F.knot;
            const fade = on ? (tu >= 0 ? M.sstep(0, 0.5, tu) : 1) : i === from ? 1 - M.sstep(0.5, 1, tu) : 0;
            R.mesh.visible = fade > 0.002; R.u.uFade.value = fade; R.mesh.material.depthWrite = fade > 0.999;   // a faint rail hides nothing behind it
            R.u.uRiderS.value = ((F.rider.s % R.rail.len) + R.rail.len) % R.rail.len;
            for (let j = 0; j < M.PACKETS; j++) { const p = F.packets[j]; R.u.uPk.value[j].set(p ? ((p.s % R.rail.len) + R.rail.len) % R.rail.len : 0, p ? p.lead : 0, on && p ? p.amp : 0, p ? p.travel : 0); }
          });
          const cur = rails[F.knot], len = cur.rail.len, lit = [];
          cur.beads.forEach((bd, i) => {
            let l = 0;
            for (const p of F.packets) { let d = bd.s - p.s; d -= len * Math.round(d / len); l += p.amp * Math.exp(-d * d / Math.max(0.35, p.width, d > 0 ? 0.5 * p.lead * p.lead : 0)) * (d < -p.travel - 0.3 ? 0 : 1); }
            const near = M.sstep(1.5, 4.0, Math.hypot(...M.sub3(bd.p, F.cam.eye))) * cur.u.uFade.value;   // and in with their rail
            _d.position.set(...bd.p); _d.scale.setScalar((1 + 0.5 * Math.min(1.5, l)) * near); _d.updateMatrix(); beads.setMatrixAt(i, _d.matrix);
            const kb = (0.5 + 3 * l) * near; _c.setRGB(pal.core[0] * kb, pal.core[1] * kb, pal.core[2] * kb); beads.setColorAt(i, _c);
            lit.push({ p: bd.p, l: l * near });
          });
          // the rail being left: its beads unlit (its light went with the knot), fading with it; none outside a transfer
          const fromR = F.rider.transfer >= 0 ? rails[F.rider.from] : null;
          for (let i = 0; i < M.BEADS; i++) {
            const bd = fromR ? fromR.beads[i] : null, k = bd ? M.sstep(1.5, 4.0, Math.hypot(...M.sub3(bd.p, F.cam.eye))) * fromR.u.uFade.value : 0;
            _d.position.set(...(bd ? bd.p : [0, 0, 0])); _d.scale.setScalar(k); _d.updateMatrix(); beads.setMatrixAt(M.BEADS + i, _d.matrix);
            const kb = 0.5 * k; _c.setRGB(pal.core[0] * kb, pal.core[1] * kb, pal.core[2] * kb); beads.setColorAt(M.BEADS + i, _c);
          }
          beads.instanceMatrix.needsUpdate = true; beads.instanceColor.needsUpdate = true;
          const bar = Math.floor(F.bars);
          if (bar !== cityBar) {
            cityBar = bar; const { p, cells } = M.cityCells(bar); cityData.fill(0);
            for (let i = 0; i < cells.length; i += 2) cityData[cells[i + 1] * CITY + cells[i]] = 255;
            cityTex.needsUpdate = true; floorU.uP.value = p;
          }
          floorU.uCityMix.value = 0.4 + 0.6 * M.sstep(0, 0.5, F.bars - bar);   // a new prime fades in over half a bar
          lin(floorU.uCell.value, pal.cell); lin(floorU.uGrid.value, pal.lattice, 0.25); lin(floorU.uRail.value, pal.rail); lin(floorU.uHaze.value, pal.skyLo, 1.6);
          floorU.uRider.value.set(...F.rider.pos); floorU.uEye.value.set(...F.cam.eye);
          return { lit, rail: cur.rail };
        },
        hidden: (eye, p) => M.blocked(eye, p),
      };
    },
  },
};

// the meshes of one node that share a material, made one geometry (position and normal; their own placement baked in):
// 26 rider meshes were 26 draws. Those in skip move on their own and stay as they are. three's BufferGeometryUtils is
// not vendored, so this is the few lines it would be
function merged(node, skip, keep) {
  const by = new Map();
  for (const m of node.children.slice()) if (m.isMesh && !skip.includes(m)) { if (!by.has(m.material)) by.set(m.material, []); by.get(m.material).push(m); }
  for (const [mat, list] of by) {
    if (list.length < 2) continue;
    const parts = list.map(m => { m.updateMatrix(); const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix); return g; });
    const n = parts.reduce((a, g) => a + g.attributes.position.count, 0), P = new Float32Array(3 * n), N = new Float32Array(3 * n);
    let o = 0; for (const g of parts) { P.set(g.attributes.position.array, 3 * o); N.set(g.attributes.normal.array, 3 * o); o += g.attributes.position.count; g.dispose(); }
    const geo = keep(new BufferGeometry()); geo.setAttribute('position', new BufferAttribute(P, 3)); geo.setAttribute('normal', new BufferAttribute(N, 3));
    for (const m of list) { node.remove(m); m.geometry.dispose(); }
    node.add(new Mesh(geo, mat));
  }
}
// the flame: a lathe teardrop drawn additive, bright along its axis and soft at its edges, fading to its tip
const FLAME_VS = `varying float vV; varying vec3 vN, vP;
void main() { vV = uv.y; vec4 q = modelViewMatrix * vec4(position, 1.0); vP = q.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * q; }`;
const FLAME_FS = `uniform vec3 uCore, uEdge; varying float vV; varying vec3 vN, vP;
void main() { float f = abs(dot(normalize(vN), normalize(-vP))), a = smoothstep(0.0, 0.25, vV) * smoothstep(0.12, 0.45, -vP.z);   // vV: 0 at the tip, 1 at the nozzle; softer where it passes the lens, as the rail and trail are
  vec3 c = mix(uEdge, uCore, f * f * a) * pow(f, 1.4) * a; gl_FragColor = vec4(c, 1.0); }`;
// The badger and its rocket, in the rider's own axes (+z along the rail, +y up off it), under three nodes: rider (placed
// and turned along the rail each frame), tilt (the rocket's nose up), roll (about the rocket's axis: the trick's roll, the
// bank). Our own drawing of a cartoon rocket: a rounded hull and nose cone turned on a lathe, three swept fins, a porthole
// each side, a nozzle and a two-layer flame. The badger: low and broad, short legs gripping the hull, a short tail, a
// black body under the white-grey band that runs from its crown down its back
export function riderParts(keep) {
  const A = M.ROCKET;
  const rider = new Object3D(), tilt = new Object3D(), roll = new Object3D(); rider.scale.setScalar(M.RIDER_SCALE);
  tilt.position.y = A.AXIS_H; tilt.rotation.x = -A.TILT; rider.add(tilt); tilt.add(roll);
  const hullMat = keep(new MeshStandardMaterial({ color: 0xd8d2c8, roughness: 0.32, metalness: 0.35, emissive: new Color(0.05, 0.05, 0.055) }));
  const accentMat = keep(new MeshStandardMaterial({ color: 0x1a0a06, roughness: 0.4, metalness: 0.2, emissive: new Color(1, 0.5, 0.2), emissiveIntensity: 0.9 }));
  const metalMat = keep(new MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.35, metalness: 0.8 }));
  const portMat = keep(new MeshStandardMaterial({ color: 0x05060a, roughness: 0.1, metalness: 0.0, emissive: new Color(0.6, 0.7, 1), emissiveIntensity: 0.8 }));
  const furMat = keep(new MeshStandardMaterial({ color: 0x0c0b0b, roughness: 0.55, metalness: 0.0 }));
  const bandMat = keep(new MeshStandardMaterial({ color: 0xb4b0a6, roughness: 0.8, metalness: 0.0, emissive: new Color(0.07, 0.07, 0.066) }));
  const add = (parent, geo, mat, p = [0, 0, 0], sc = null, rot = null) => { const m = new Mesh(keep(geo), mat); m.position.set(...p); if (sc) m.scale.set(...sc); if (rot) m.rotation.set(...rot); parent.add(m); return m; };
  const along = g => g.rotateX(Math.PI / 2);   // a lathe's y axis onto the rocket's +z
  const L = A.LEN / 2, Rh = A.RADIUS;
  // the hull: tail to the shoulder of the nose (points by rising y, so the faces wind outward), then the nose cone
  const hullPts = A.HULL.map(([x, y]) => new Vector2(x, y));
  add(roll, along(new LatheGeometry(hullPts, 20)), hullMat);
  const nosePts = [[0.046, 0.1], [0.04, 0.125], [0.03, 0.15], [0.018, 0.175], [0.006, 0.193], [0.0, L]].map(([x, y]) => new Vector2(x, y));
  add(roll, along(new LatheGeometry(nosePts, 20)), accentMat);
  // a band round the hull's waist and the nozzle
  add(roll, along(new CylinderGeometry(Rh + 0.003, Rh + 0.003, 0.018, 20, 1, true)), accentMat, [0, 0, -0.035]);
  add(roll, along(new CylinderGeometry(0.03, 0.038, 0.035, 16)), metalMat, [0, 0, -L - 0.012]);
  // three fins, swept back, at the sides and below (the badger sits on top)
  const fin = new Shape(); fin.moveTo(-L + 0.1, 0.0); fin.lineTo(-L + 0.02, 0.0); fin.quadraticCurveTo(-L - 0.03, 0.04, -L - 0.035, 0.075); fin.lineTo(-L + 0.0, 0.065); fin.quadraticCurveTo(-L + 0.05, 0.03, -L + 0.1, 0.0);
  for (const ang of [Math.PI * 0.12, Math.PI * 0.88, Math.PI * 1.5]) {
    const g = new ExtrudeGeometry(fin, { depth: 0.01, bevelEnabled: false, curveSegments: 6 }); g.translate(0, 0, -0.005);
    const r = new Vector3(Math.cos(ang), Math.sin(ang), 0), z = new Vector3(0, 0, 1), c = new Vector3().crossVectors(z, r);
    g.applyMatrix4(new Matrix4().makeBasis(z, r, c)); g.translate(r.x * (Rh - 0.012), r.y * (Rh - 0.012), 0);
    add(roll, g, accentMat);
  }
  // a porthole each side: a dark rim and a lit glass
  for (const sx of [1, -1]) {
    add(roll, new TorusGeometry(0.019, 0.005, 6, 16), metalMat, [sx * (Rh - 0.001), 0.004, 0.055], null, [0, sx * Math.PI / 2, 0]);
    add(roll, new CircleGeometry(0.017, 16), portMat, [sx * (Rh + 0.0005), 0.004, 0.055], null, [0, sx * Math.PI / 2, 0]);
  }
  // the flame: an outer glow in the rail's colour and a white core, both leaving the nozzle backward
  const flamePts = [[0.0, -0.2], [0.008, -0.16], [0.018, -0.11], [0.028, -0.06], [0.034, -0.025], [0.031, -0.005], [0.024, 0.0]].map(([x, y]) => new Vector2(x, y));
  const coreP = [[0.0, -0.11], [0.008, -0.07], [0.015, -0.03], [0.016, -0.008], [0.012, 0.0]].map(([x, y]) => new Vector2(x, y));
  const flameU = { uCore: { value: new Color() }, uEdge: { value: new Color() } }, coreU = { uCore: { value: new Color() }, uEdge: { value: new Color() } };
  const fMat = u => keep(new ShaderMaterial({ vertexShader: FLAME_VS, fragmentShader: FLAME_FS, uniforms: u, transparent: true, blending: AdditiveBlending, depthWrite: false }));
  const flame = add(roll, along(new LatheGeometry(flamePts, 16)), fMat(flameU), [0, 0, -L - 0.028]);
  const flameCore = add(roll, along(new LatheGeometry(coreP, 12)), fMat(coreU), [0, 0, -L - 0.028]);
  flame.renderOrder = flameCore.renderOrder = 2;
  // the badger, astride the hull just ahead of its middle
  const badger = new Object3D(), seatY = Rh + 0.03; badger.position.set(0, seatY, 0.01); roll.add(badger);
  const S = (rx, ry, rz) => [rx, ry, rz], ball = (w = 18, h = 12) => new SphereGeometry(1, w, h);
  add(badger, ball(), furMat, [0, 0.0, 0.0], S(0.058, 0.038, 0.108));                       // the body, low and broad
  add(badger, ball(), bandMat, [0, 0.014, -0.006], S(0.041, 0.029, 0.109));                  // the band down its back
  // the head on a neck joint (it nods to the beat and turns to the camera to wave), its parts placed from the joint
  const NECK = [0, 0.016, 0.075], head = new Object3D(); head.position.set(...NECK); head.rotation.order = 'YXZ'; badger.add(head);
  const hp = (x, y, z) => [x - NECK[0], y - NECK[1], z - NECK[2]];
  add(head, ball(14, 10), furMat, hp(0, 0.016, 0.114), S(0.037, 0.026, 0.05));               // the head, wedge-shaped with the snout
  add(head, ball(14, 10), bandMat, hp(0, 0.026, 0.1), S(0.03, 0.02, 0.062));                 // the crown, joining the band
  add(head, ball(12, 8), furMat, hp(0, 0.006, 0.156), S(0.018, 0.014, 0.04));                // the snout
  add(head, ball(8, 6), furMat, hp(0, 0.007, 0.194), S(0.007, 0.006, 0.006));                // the nose
  for (const sx of [1, -1]) add(head, ball(8, 6), furMat, hp(sx * 0.032, 0.034, 0.096), S(0.007, 0.006, 0.005));   // the small ears
  // the forelegs on shoulder joints: a leg hanging along -y and a paw at its end; at rest (M.GRIP_ARM) they grip the
  // hull where the legs of the first build were
  const arms = [1, -1].map(sx => {
    const arm = new Object3D(); arm.position.set(sx * 0.034, -0.011, 0.083); badger.add(arm);
    add(arm, new CapsuleGeometry(0.014, 0.035, 3, 8), furMat, [0, -0.0315, 0]);
    add(arm, ball(10, 8), bandMat, [0, -0.064, 0.004], S(0.016, 0.012, 0.019));               // the paw, grey like the band, so a wave reads against the dark sky
    return arm;
  });
  for (const sx of [1, -1]) add(badger, new CapsuleGeometry(0.015, 0.035, 3, 8), furMat, [sx * 0.052, -0.035, -0.06], null, [-0.4, 0, sx * 0.55]); // hind legs
  add(badger, new ConeGeometry(0.016, 0.06, 10), furMat, [0, 0.012, -0.12], null, [-Math.PI / 2 - 0.35, 0, 0]);   // the short tail
  merged(roll, [flame, flameCore, badger], keep); merged(badger, [head, ...arms], keep); merged(head, [], keep);
  for (const a of arms) merged(a, [], keep);   // one draw a material under each moving node
  return { rider, tilt, roll, badger, head, arms, seatY, flame, flameCore, flameU, coreU, accentMat, portMat };
}

// ?rider=glb: the file, its root put under roll at build size in place of the code-built rocket and badger (the flame
// stays); the rocket's accent and port take the rail's colour each frame as the code-built ones do (RP.accentMat and
// RP.portMat become the file's); each action a three AnimationAction, its time and weight set from M.riderMix each frame
// and the mixer updated by 0, so the clock is the scene's. Checked whole before anything changes, so a refused file
// is still whole for freeRiderGlb and the code-built rider stays
export const RIDER_GLB_URL = new URL('./assets/44/badger.glb', import.meta.url).href;
export async function loadRiderGlb(url = RIDER_GLB_URL) {
  const { GLTFLoader } = await import('./vendor/GLTFLoader.js');
  return new GLTFLoader().loadAsync(url);
}
export function attachRider(RP, gltf) {
  const root = gltf.scene.getObjectByName('badger_rider'), mats = new Map();
  if (!root) throw new Error('44 rider glb: no node badger_rider');
  let skinned = 0;
  root.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) mats.set(m.name, m); if (o.isSkinnedMesh) skinned++; });
  if (!mats.has('accent') || !mats.has('port')) throw new Error('44 rider glb: no material accent or port');
  if (!skinned) throw new Error('44 rider glb: no skinned badger');
  const clips = new Map(gltf.animations.map(c => [c.name, c]));
  for (const [k, beats] of Object.entries(M.RIDER_ACTIONS)) {
    const c = clips.get(k);
    if (!c || Math.abs(c.duration - beats) > 1e-3) throw new Error(`44 rider glb: no action ${k} of ${beats} beats`);
  }
  for (const c of RP.roll.children.slice()) if (c !== RP.flame && c !== RP.flameCore) RP.roll.remove(c);
  root.removeFromParent(); RP.roll.add(root);
  root.traverse(o => { if (o.isSkinnedMesh) o.frustumCulled = false; });   // its bounds are the rest pose's; the rider is in view anyway
  RP.accentMat = mats.get('accent'); RP.portMat = mats.get('port');
  RP.accentMat.emissiveIntensity = 0.9; RP.portMat.emissiveIntensity = 0.8;   // as the code-built ones
  const mixer = new AnimationMixer(root), actions = {};
  for (const k of Object.keys(M.RIDER_ACTIONS)) { const a = mixer.clipAction(clips.get(k)); a.setLoop(LoopRepeat, Infinity); a.play(); a.setEffectiveWeight(0); actions[k] = a; }
  return { root, mixer, actions };
}
// every texture a material holds; an ImageBitmap is freed only by close() (three's dispose does not)
const texturesOf = m => Object.values(m).filter(v => v && v.isTexture);
// the file's geometries, materials, textures and skeletons disposed and its bitmaps closed (under root: the attached
// file, or a loaded file's scene never attached). -> the number of bitmaps closed
export function freeRiderGlb(root) {
  const geos = new Set(), mats = new Set(), texs = new Set(), imgs = new Set(), skels = new Set();
  root.traverse(o => { if (!o.isMesh) return; geos.add(o.geometry); for (const m of [].concat(o.material)) mats.add(m); if (o.skeleton) skels.add(o.skeleton); });
  for (const m of mats) for (const t of texturesOf(m)) { texs.add(t); if (t.image) imgs.add(t.image); }
  for (const x of [...geos, ...mats, ...texs, ...skels]) x.dispose();
  let n = 0;
  for (const i of imgs) if (typeof i.close === 'function') { i.close(); n++; }
  return n;
}

// loadGlb: how ?rider=glb gets its file (loadRiderGlb; a test passes its own)
export function createScene({ loadGlb = loadRiderGlb } = {}) {
  let model = null;   // ?rider=glb: { kind, state, loadMs, readyMs, error }, for the gates (qa.model, qa.metrics.model)
  let gl = null, R3 = null, W = 0, H_ = 0, scale = 0.5, target = null, glow = [], targetScale = 0, floatOk = false, ready = false, readyAt = null, B = null, frames = 0, failed = null, tracked = null, leftAtDispose = 0, generation = 0;
  const step = M.createStepper();
  const qa = { load: null, view: null, metrics: {}, triggerLog: [], triggerEnv: [0, 0, 0] };   // no trigger envelopes: the presses are events

  function build(seed) {
    const own = [], keep = x => (own.push(x), x);
    const quadGeo = keep(new PlaneGeometry(2, 2)), cam2 = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const pass = (fs, uniforms) => {
      const mat = keep(new ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false })), s = new Scene(), q = new Mesh(quadGeo, mat);
      q.frustumCulled = false; s.add(q); return { scene: s, mat, u: uniforms };
    };
    const scene = new Scene(), camera = new PerspectiveCamera(M.FOV, 16 / 9, 0.03, 300);
    const track = TRACKS.torus.build({ scene, keep, step });

    // the rider: a honey badger astride a rocket, the flame the trail's source (riderParts: below)
    const RP = riderParts(keep);
    const { rider } = RP;
    scene.add(rider);
    const riderLight = new PointLight(0xffffff, 0.25, 6, 1.6); scene.add(riderLight);
    const kickLight = new PointLight(0xffffff, 0, 3, 2); scene.add(kickLight);

    // the trail ribbon (the long exposure)
    const TN = M.TRAIL_N, trailGeo = keep(new BufferGeometry()), tp = new Float32Array(TN * 6), tf = new Float32Array(TN * 2), ts = new Float32Array(TN * 2), tn = new Float32Array(TN * 2), ti = [];
    for (let i = 0; i < TN; i++) { tf[2 * i] = tf[2 * i + 1] = i / (TN - 1); ts[2 * i] = -1; ts[2 * i + 1] = 1; if (i) { const a = 2 * i - 2; ti.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
    trailGeo.setAttribute('position', new BufferAttribute(tp, 3)); trailGeo.setAttribute('aF', new BufferAttribute(tf, 1)); trailGeo.setAttribute('aSide', new BufferAttribute(ts, 1)); trailGeo.setAttribute('aNear', new BufferAttribute(tn, 1)); trailGeo.setIndex(ti);
    const trailU = { uCol: { value: new Color() }, uCore: { value: new Color() } };
    const trail = new Mesh(trailGeo, keep(new ShaderMaterial({ vertexShader: TRAIL_VS, fragmentShader: TRAIL_FS, uniforms: trailU, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide })));
    trail.frustumCulled = false; scene.add(trail);

    // the sky and its stars
    const skyU = { uLo: { value: new Color() }, uHi: { value: new Color() }, uAcc: { value: new Color() }, uT: { value: 0 } };
    const sky = new Mesh(keep(new SphereGeometry(150, 48, 24)), keep(new ShaderMaterial({ vertexShader: SKY_VS, fragmentShader: SKY_FS, uniforms: skyU, side: BackSide, depthWrite: false })));
    sky.frustumCulled = false; sky.renderOrder = -1; scene.add(sky);
    const sg = keep(new BufferGeometry()), sp = [], sd = [], u = k => M.unit(seed, k);
    for (let i = 0; i < N_STARS; i++) {
      const a = 2 * Math.PI * u(7 * i), z = -0.05 + 1.0 * u(7 * i + 1) ** 0.8, c = Math.sqrt(1 - z * z), d = 90;
      sp.push(d * c * Math.cos(a), d * c * Math.sin(a), d * z); sd.push(u(7 * i + 2), u(7 * i + 3), u(7 * i + 4), u(7 * i + 5) ** 3);
    }
    sg.setAttribute('position', new Float32BufferAttribute(sp, 3)); sg.setAttribute('aD', new Float32BufferAttribute(sd, 4));
    const starU = { uT: skyU.uT, uPx: { value: 540 }, uCol: { value: new Color() } };
    const stars = new Points(sg, keep(new ShaderMaterial({ vertexShader: STAR_VS, fragmentShader: STAR_FS, uniforms: starU, transparent: true, blending: AdditiveBlending, depthWrite: false })));
    stars.frustumCulled = false; scene.add(stars);

    const key = new DirectionalLight(0xffffff, 0.5), hemi = new HemisphereLight(0xffffff, 0x000000, 0.25);
    key.position.set(-3, 2, 8); scene.add(key, key.target, hemi);

    // the glass's reflections: a night made once (no colour, so every palette reads in it): a band of light round the
    // horizon, a few tall soft strips, a faint glow from the city below. Without it the glass between the lattice is black
    const env = new Scene(), pm = new PMREMGenerator(R3), tmp = [];
    const put = (geo, m, p) => { const o = new Mesh(geo, m); if (p) { o.position.set(...p); o.lookAt(0, 0, 0); } env.add(o); tmp.push(o); };
    put(new SphereGeometry(20, 24, 12), new MeshBasicMaterial({ color: new Color(0.015, 0.015, 0.025), side: BackSide }));
    for (let i = 0; i < 10; i++) { const a = i / 10 * 2 * Math.PI + 0.3; put(new PlaneGeometry(7, 1.4 + 0.6 * (i % 3)), new MeshBasicMaterial({ color: new Color(0.55, 0.55, 0.7), side: DoubleSide }), [12 * Math.cos(a), 12 * Math.sin(a), 0.8 + 0.5 * (i % 2)]); }
    for (let i = 0; i < 4; i++) { const a = i / 4 * 2 * Math.PI + 1.1; put(new PlaneGeometry(1.2, 9), new MeshBasicMaterial({ color: new Color(0.6, 0.58, 0.56), side: DoubleSide }), [11 * Math.cos(a), 11 * Math.sin(a), 4]); }
    put(new PlaneGeometry(30, 30), new MeshBasicMaterial({ color: new Color(0.12, 0.16, 0.18), side: DoubleSide }), [0, 0, -9]);
    const envRT = keep(pm.fromScene(env, 0.03));
    for (const o of tmp) { o.geometry.dispose(); o.material.dispose(); }
    pm.dispose(); if (complete(envRT)) scene.environment = envRT.texture;
    scene.environmentIntensity = 0.8;

    const down = pass(DOWN_FS, { tIn: { value: null }, uPx: { value: new Vector2() }, uFirst: { value: 0 } });
    const up = pass(UP_FS, { tIn: { value: null }, uPx: { value: new Vector2() } }); up.mat.blending = AdditiveBlending; up.mat.transparent = true;
    const fin = pass(FINAL_FS, { tScene: { value: null }, tGlow: { value: null }, uFade: { value: 0 }, uFrame: { value: 0 }, uAspect: { value: 16 / 9 },
      uStreak: { value: Array.from({ length: STREAKS }, () => new Vector4()) }, uStreakCol: { value: new Color() } });
    return { own, scene, camera, cam2, track, rider, RP, riderLight, kickLight, seed, trailGeo, trailU, skyU, starU, key, hemi, down, up, fin };
  }

  // 43's, as it is (#554's kit): completeness checked here, three never asks
  function complete(t) {
    R3.setRenderTarget(t);
    const p = R3.properties.get(t), fbs = [p.__webglMultisampledFramebuffer, p.__webglFramebuffer].flat(2).filter(Boolean);
    const ok = fbs.length > 0 && fbs.every(f => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; });
    R3.setRenderTarget(null); R3.resetState();
    return ok;
  }
  function dropTargets() { if (target) target.dispose(); target = null; for (const g of glow) g.dispose(); glow = []; }
  function makeTargets(w, h) {
    dropTargets();
    for (;;) {
      const type = floatOk ? HalfFloatType : UnsignedByteType;
      target = new WebGLRenderTarget(w, h, { type, samples: 4, depthBuffer: true, stencilBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
      let ok = complete(target);
      if (ok) {
        for (let i = 1, gw = w, gh = h; i <= 5; i++) { gw = Math.max(2, gw >> 1); gh = Math.max(2, gh >> 1); glow.push(new WebGLRenderTarget(gw, gh, { type, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })); }
        ok = glow.every(complete);
      }
      if (ok) return true;
      dropTargets();
      if (!floatOk) { failed = `44 skate park three: an 8-bit render target of ${w}x${h} or its glow is incomplete or was not made`; return false; }
      floatOk = false;
    }
  }
  function resize(w, h) {
    if (!R3 || !(w > 0 && h > 0) || failed) return;
    if (target && W === w && H_ === h && targetScale === scale) return;
    W = w; H_ = h;
    R3.setSize(w, h, false);
    if (!makeTargets(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)))) return;
    targetScale = scale;
    if (B) B.camera.aspect = w / h;
  }
  function setRenderScale(s) { if (Number.isFinite(s)) { scale = Math.max(0.25, Math.min(1, s)); if (R3 && W && H_) resize(W, H_); } return scale; }

  function init(g, { width, height, seed = 1, renderScale = 0.5, rider = 'code' } = {}) {
    if (R3) dispose();
    scale = Number.isFinite(+renderScale) ? Math.max(0.25, Math.min(1, +renderScale)) : 0.5;
    gl = g; ready = false; readyAt = null; failed = null; frames = 0; leftAtDispose = 0;
    const my = ++generation;
    tracked = trackGL(gl);
    // where the time goes at a start, for the box (real ms; nothing in the picture reads it)
    const t0 = performance.now(); qa.load = { parallel: gl.getExtension('KHR_parallel_shader_compile') ? 1 : 0, init: -1, compile: -1, first: -1, next: -1, t0 };
    try { start(width, height, Math.max(1, Math.round(+seed) || 1), my, rider === 'glb'); qa.load.init = performance.now() - t0; }
    catch (e) { generation++; try { teardown(); } catch (e2) { /* the first error is the one to report */ } throw e; }
  }
  function start(width, height, seed, my, glb = false) {
    floatOk = !!gl.getExtension('EXT_color_buffer_float');
    R3 = new WebGLRenderer({ canvas: gl.canvas, context: gl, antialias: false, depth: true, stencil: false, alpha: false });
    R3.setPixelRatio(1); R3.outputColorSpace = SRGBColorSpace; R3.toneMapping = NoToneMapping; R3.autoClear = false;
    R3.debug.checkShaderErrors = true;
    R3.debug.onShaderError = (ctx, program, vs, fs) => { failed = '44 skate park three shader: ' + (ctx.getProgramInfoLog(program) || '') + (ctx.getShaderInfoLog(vs) || '') + (ctx.getShaderInfoLog(fs) || ''); };
    resize(width, height);
    if (failed) throw new Error(failed);
    B = build(seed);
    if (W && H_) B.camera.aspect = W / H_;
    R3.toneMapping = ACESFilmicToneMapping;   // the final pass only: three does not tone-map into a target
    step.reset(seed);
    // every program before the first frame, each with its own target (three puts the tone mapping in it only for the
    // canvas); all three rails are visible for it, so a knot change never compiles. A late answer is dropped
    for (const r of B.track.rails) r.mesh.visible = true;
    const compileAll = () => {
      const jobs = [[B.scene, B.camera, target], [B.down.scene, B.cam2, glow[0]], [B.up.scene, B.cam2, glow[0]], [B.fin.scene, B.cam2, null]]
        .map(([sc, c, to]) => { R3.setRenderTarget(to); return R3.compileAsync(sc, c); });
      R3.setRenderTarget(null);
      return Promise.all(jobs);
    };
    model = null;
    if (!glb) { compileAll().then(() => { if (my === generation && R3) { ready = true; qa.load.compile = performance.now() - qa.load.t0; } }, e => { if (my === generation && R3) failed = String(e && e.message || e); }); return; }
    // ?rider=glb: black until the file has loaded and everything has compiled, as while the default compiles. A file that
    // does not load or is refused: the code-built rider stands in, and model.state says so
    const mine = B, t0 = performance.now(), ms = () => Math.round(performance.now() - t0), stale = () => my !== generation || !R3 || B !== mine;
    model = { kind: 'glb', state: 'loading', loadMs: null, readyMs: null, error: null };
    loadGlb().then(gltf => {
      if (stale()) { freeRiderGlb(gltf.scene); throw new Error('stale'); }
      try { mine.glb = attachRider(mine.RP, gltf); } catch (e) { freeRiderGlb(gltf.scene); throw e; }
      model.loadMs = ms(); model.state = 'compiling';
    }).catch(e => {
      if (stale()) throw e;
      model.error = String(e && e.message || e); model.loadMs = ms(); model.state = 'stand-in';
    }).then(() => compileAll()).then(() => warmRider(mine, stale)).then(() => {
      if (stale()) return;
      ready = true; qa.load.compile = performance.now() - qa.load.t0; model.readyMs = ms(); if (model.state === 'compiling') model.state = 'ready';
    }, e => { if (!stale()) failed = String(e && e.message || e); });
  }
  // ?rider=glb, after the compile and while the picture is still black: the file's textures uploaded one to a task, then
  // one frame drawn out of sight (into the scene's target, which the next frame clears), so the skin's bone texture and
  // the shape keys' morph texture are made then. Otherwise all of it lands on the first frame that shows the rider: a
  // long task of 121 ms against the code rider's 50 (the Mac at 6x CPU), and on the box the clock's one late click at
  // camera 0 (#631)
  async function warmRider(mine, stale) {
    if (!mine.glb) return;   // the stand-in: nothing of the file's to warm
    const ts = new Set(), task = () => new Promise(r => setTimeout(r, 0));
    mine.glb.root.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) for (const t of texturesOf(m)) ts.add(t); });
    for (const t of ts) { await task(); if (stale()) return; R3.initTexture(t); }
    await task(); if (stale()) return;
    R3.setRenderTarget(target); R3.render(mine.scene, mine.camera); R3.setRenderTarget(null);
  }
  function reset() { step.reset(undefined, { keep: true }); }
  function press(slot, holdMs = 0, now = performance.now()) {
    const e = { t: now, slot: `trigger${slot}`, holdMs, firedAt: null, quantisedTo: now, fired: null };
    qa.triggerLog.push(e); if (qa.triggerLog.length > 256) qa.triggerLog.shift();
    if (!step.press(slot, e)) { e.fired = false; return false; }
    return true;
  }
  function release() { return true; }

  const lin = (c, rgb, k = 1) => c.setRGB(rgb[0] * k, rgb[1] * k, rgb[2] * k);
  const run = (p, to) => { R3.setRenderTarget(to); R3.render(p.scene, B.cam2); };
  const _v = new Vector3();
  function frame({ t, beats, bpm = 120, controls: ctl = {}, now = 0, kicks, hats, beatWeight, energy }) {
    if (!R3) return;
    // kept, not cleared: every frame throws until a new init, so panic.js sees the errors in a row and calms the slot
    if (failed || !target) throw new Error(failed || '44 skate park three: no render target');
    const F = step.step({ t, beats, bpm, controls: ctl, now, kicks, beatWeight, energy });
    F.hats = Array.isArray(hats) ? hats : [];
    const val = (n, d) => (Number.isFinite(ctl[n]) ? ctl[n] : d);
    const pal = M.paletteAt(val('colour', 0.5)), surf = M.surfaceOf(val('surface', 0.5)), tm = F.t % 3600;
    const eye = F.cam.eye;
    const T = B.track.update(F, pal, surf);
    // the rider: placed on its point facing along the rail; the rocket tilted nose up, rolled (a trick's roll, the bank
    // into a bend) about its own axis, the badger crouched in the air; the flame stretched by the kick and the hats
    const rp = F.rider.pos, RP = B.RP; B.rider.position.set(...rp);
    _v.set(...F.rider.up); B.rider.up.copy(_v); B.rider.lookAt(rp[0] + F.rider.T[0], rp[1] + F.rider.T[1], rp[2] + F.rider.T[2]);
    const bank = M.bankOf(F.rider.rail, F.rider.s) * (1 - F.rider.air);
    RP.roll.rotation.z = (F.rider.roll || 0) + bank;
    // its pose (M.badgerPose: the jam, a wave, shaken paws, a fist pump; gripping the rocket in the air): a sway about
    // the rocket's axis, a dip and a nod on the beat, the forelegs on their shoulders; to wave it turns its head to the
    // camera, as far as a neck turns (over its shoulder when the camera is behind)
    const P = F.pose;
    if (B.glb) {   // ?rider=glb: the file's actions, each one's time and weight from the schedule (M.riderMix)
      const mix = M.riderMix({ b: F.beats, act: F.badgerAct, w: F.w, grip: M.gripOf(F.rider), seed: B.seed, hang: F.rider.hang, trick: F.rider.trick });
      for (const k in mix) { const a = B.glb.actions[k]; a.time = mix[k].t; a.setEffectiveWeight(mix[k].w); }
      B.glb.mixer.update(0);
    } else {
    RP.badger.position.y = RP.seatY - 0.012 * F.rider.air - P.bob; RP.badger.scale.set(1, 1 - 0.1 * F.rider.air, 1 + 0.04 * F.rider.air);
    RP.badger.rotation.set(0.12 + 0.1 * F.rider.air, 0, P.sway);   // leaning into the ride, flatter in the air
    for (let i = 0; i < 2; i++) RP.arms[i].rotation.set(P.arms[i][0], 0, P.arms[i][1]);
    let yaw = 0, pitch = 0;
    if (P.look > 0) {
      B.rider.updateMatrixWorld(true); _v.set(...eye); RP.badger.worldToLocal(_v); _v.sub(RP.head.position);
      yaw = (F.badgerAct && F.badgerAct.side < 0 ? -1 : 1) * Math.min(1.35, Math.abs(Math.atan2(_v.x, _v.z)));   // over the waving paw's shoulder: never a jump from one side to the other
      pitch = Math.max(-0.3, Math.min(0.55, Math.atan2(_v.y, Math.hypot(_v.x, _v.z))));   // and up or down at the camera (review 1: this sat in the comment, so the head never tilted)
    }
    RP.head.rotation.set(P.nod - pitch * P.look, yaw * P.look, 0);
    }
    const p0 = F.packets.find(p => p.width <= M.COMET_W), fl = M.flameOf({ kickAge: p0 ? p0.age : Infinity, hats: F.hats || [], t: F.t, gain: F.gain, seed: B.seed });
    const fs = M.FLAME_SCALE;   // the flame at the size it had at 1.3, the rocket grown round it
    RP.flame.scale.set(fs * (1 + 0.15 * (fl.len - 1)), fs * (1 + 0.15 * (fl.len - 1)), fs * fl.len); RP.flameCore.scale.set(fs, fs, fs * (0.9 + 0.6 * (fl.len - 1)));
    lin(RP.flameU.uCore.value, M.lerp3(pal.core, [1, 1, 1], 0.4), 7 * fl.glow); lin(RP.flameU.uEdge.value, pal.rail, 2.2 * fl.glow);
    lin(RP.coreU.uCore.value, [1, 1, 1], 9 * fl.glow); lin(RP.coreU.uEdge.value, pal.core, 4 * fl.glow);
    lin(RP.accentMat.emissive, pal.rail); lin(RP.portMat.emissive, M.lerp3(pal.core, pal.lattice, 0.5));
    const nz = M.nozzleOf(F.rider), ax = M.riderAxes(F.rider);
    B.riderLight.position.set(...M.add3(nz, M.add3(M.mul3(ax.f, -0.12), M.mul3(ax.u0, 0.05)))); lin(B.riderLight.color, M.lerp3(pal.core, pal.rail, 0.4)); B.riderLight.intensity = 0.3 * fl.glow;
    // the newest comet (p0)'s light on the glass, small and close to the rail
    // it builds over half a beat as the comet runs ahead, to its old peak, and is weaker near the lens: switched on at
    // full strength at the rider, its spot on the glass lifted a 10-degree window by 0.27 in two frames on every kick
    // (the box's rise row, #591)
    if (p0) { const q = M.sampleRail(T.rail, p0.s), at = M.add3(q.p, M.mul3(q.out, 0.18)); B.kickLight.position.set(...at); lin(B.kickLight.color, pal.rail);
      B.kickLight.intensity = 2.5 * p0.base * M.kickEnv(p0.age) * (0.15 + 0.85 * M.sstep(0.8, 3.0, Math.hypot(...M.sub3(at, F.cam.eye)))); } else B.kickLight.intensity = 0;
    // the trail: a ribbon facing the camera, thinning behind and fading where it passes the lens
    const g = B.trailGeo, tp = g.attributes.position.array, tn = g.attributes.aNear.array, TN = M.TRAIL_N;
    for (let i = 0; i < TN; i++) {
      const a = F.trail[Math.max(0, i - 1)].p, b2 = F.trail[Math.min(TN - 1, i + 1)].p, p = F.trail[i].p;
      const dv = M.sub3(eye, p), S = M.norm3(M.cross3(M.norm3(M.sub3(b2, a)), M.norm3(dv))), w = 0.03 * (1 - 0.7 * i / TN);
      tp.set(M.add3(p, M.mul3(S, -w)), 6 * i); tp.set(M.add3(p, M.mul3(S, w)), 6 * i + 3);
      // on the rail the trail would only double the rail: it shows where the rider has left it (tricks, transfers), and
      // fades out near the lens
      tn[2 * i] = tn[2 * i + 1] = M.sstep(1.0, 3.0, Math.hypot(...dv)) * (i < 6 ? 1 : 0.15 + 0.85 * M.sstep(0.05, 0.4, F.trail[i].lift));
    }
    g.attributes.position.needsUpdate = true; g.attributes.aNear.needsUpdate = true; lin(B.trailU.uCol.value, pal.rail); lin(B.trailU.uCore.value, pal.core);
    lin(B.skyU.uLo.value, pal.skyLo); lin(B.skyU.uHi.value, pal.skyHi); lin(B.skyU.uAcc.value, pal.accent); B.skyU.uT.value = tm;
    lin(B.starU.uCol.value, pal.core); B.starU.uPx.value = target.height;
    lin(B.hemi.color, pal.lattice, 0.4); lin(B.hemi.groundColor, pal.cell, 0.15);
    // the camera: the dolly zoom narrows the view while the stepper has moved it back (the kit's applyCamera: the view
    // widened on a tall window)
    const C = B.camera; applyCamera(C, F.cam);
    // the lens streaks: the brightest lit beads in view and not behind the glass
    const st = B.fin.u.uStreak.value, cand = T.lit.filter(x => x.l > 0.05).sort((a, b) => b.l - a.l), streaks = [];
    for (const x of cand) {
      if (streaks.length >= STREAKS) break;
      _v.set(...x.p).project(C);
      if (_v.z > 1 || Math.abs(_v.x) > 1.1 || Math.abs(_v.y) > 1.1 || B.track.hidden(eye, x.p)) continue;
      streaks.push([0.5 + 0.5 * _v.x, 0.5 + 0.5 * _v.y, Math.min(1.5, x.l) * 0.6]);
    }
    for (let i = 0; i < STREAKS; i++) { const s = streaks[i]; st[i].set(s ? s[0] : 0, s ? s[1] : 0, s ? s[2] : 0, 0); }
    lin(B.fin.u.uStreakCol.value, M.lerp3(pal.core, pal.lattice, 0.35));
    B.fin.u.uAspect.value = C.aspect;
    if (!ready) { R3.setRenderTarget(null); R3.setClearColor(0x000000, 1); R3.clear(true, true, false); }
    else {
      const L = qa.load, now0 = readyAt === null || L.next < 0 ? performance.now() : 0;
      if (readyAt === null) { readyAt = F.t; L.t1 = now0; } else if (L.next < 0) L.next = now0 - L.t1;
      R3.setRenderTarget(target); R3.setClearColor(0x000000, 1); R3.clear(true, true, false); R3.render(B.scene, C);
      const calls = R3.info.render.calls, tris = R3.info.render.triangles;
      let src = target;
      glow.forEach((gt, i) => { B.down.u.tIn.value = src.texture; B.down.u.uPx.value.set(0.5 / src.width, 0.5 / src.height); B.down.u.uFirst.value = i ? 0 : 1; run(B.down, gt); src = gt; });
      for (let i = glow.length - 1; i > 0; i--) { B.up.u.tIn.value = glow[i].texture; B.up.u.uPx.value.set(1 / glow[i].width, 1 / glow[i].height); run(B.up, glow[i - 1]); }
      const u = B.fin.u; u.tScene.value = target.texture; u.tGlow.value = glow[0].texture; u.uFade.value = Math.min(1, Math.max(0, (F.t - readyAt) / 0.5)) ** 2; u.uFrame.value = frames % 1024;
      R3.toneMappingExposure = 1.1; run(B.fin, null);
      if (L.first < 0) L.first = performance.now() - now0;
      qa.view = { ...qa.view, calls, triangles: tris };
    }
    frames++;
    qa.metrics = { ...F.metrics, streaks: streaks.length, compiled: ready, flame: Math.round(fl.len * 1000) / 1000, ...(model ? { model } : {}) };
    qa.view = { ...qa.view, palette: pal.name, track: 'torus', cam: F.cam, floatTargets: floatOk, render: [target.width, target.height], canvas: [W, H_], three: REVISION };
  }

  function dispose() { if (!R3 && !tracked) return; generation++; teardown(); }
  function teardown() {
    if (B && B.glb) { B.glb.mixer.stopAllAction(); B.glb.mixer.uncacheRoot(B.glb.root); freeRiderGlb(B.glb.root); B.glb = null; }
    if (B) { for (const x of B.own) x.dispose(); B.track.beads.dispose(); for (const l of [B.key, B.riderLight, B.kickLight]) l.dispose(); }
    dropTargets();
    if (R3) { R3.setRenderTarget(null); R3.resetState(); R3.dispose(); }
    leftAtDispose = tracked ? tracked.release() : 0; tracked = null;
    R3 = null; B = null; gl = null; W = H_ = 0; ready = false;
  }

  return {
    id: '44-skate-park-three', title: '44 · Skate Park Three',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    setHold: v => step.setHold(v),
    trigger(name) { const i = TRIGGERS.findIndex(x => x.name === name); return i >= 0 ? press(i + 1) : false; },
    qa: { get load() { return qa.load; }, get view() { return qa.view; }, get metrics() { return qa.metrics; }, get triggerLog() { return qa.triggerLog; }, get triggerEnv() { return qa.triggerEnv; },
      get frames() { return frames; }, get renderScale() { return scale; }, get renderer() { return R3; }, get glLive() { return tracked ? tracked.live : 0; }, get compiled() { return ready; }, get leftAtDispose() { return leftAtDispose; }, get model() { return model; } },
  };
}

export const MACROS = [
  { slot: 'macro1', name: 'glide', label: 'glide speed', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'camera', label: 'camera distance', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'surface', label: 'surface', default: 0.5, quantise: 'none' },
  { slot: 'macro4', name: 'colour', label: 'colour', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'trick', label: 'trick now', key: 'Z', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger2', name: 'knot', label: 'next knot', key: 'X', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  // the hold switch's key and page button: the host flips its switch and tells the scene through set (#575), never a press
  { slot: 'trigger3', name: 'hold', label: 'hold knot', key: 'C', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  ...MACROS.map(m => ({ name: m.name, label: m.label, kind: 'range', default: m.default })),
  { name: 'trick', label: 'trick now', kind: 'action' },
  { name: 'knot', label: 'next knot', kind: 'action' },
  { name: 'hold', label: 'hold knot', kind: 'switch', default: false },
];
export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.5, min: 0.25, max: 1 },
];
const scene = createScene();
export default {
  ...scene,
  inputs: [...MACROS.map(m => ({ name: m.name, type: 'float', default: m.default, min: 0, max: 1, quantise: m.quantise })), ...DETAIL],
  pin: ['seed'], outputs: [],
  macros: MACROS, triggers: TRIGGERS, perf: { soloScale: 1, blendScale: 1 },
};
export const HOST = {
  title: '44 · Skate Park Three', hudName: '44 skate park three', surface: 'park',
  theme: { text: '#f3ece6', h3: '#ff8a33', label: '#c9c2dc', border: '#2a2140', button: '#0d0a18', on: '#3a2410', onBorder: '#ff8a33', link: '#8c7cff' },
  drop: [16, 12], lanes: ['kick', 'hat'], knobs: { glide: 2, camera: 3, surface: 4 }, macroAliases: MACROS.map(m => m.name),
  // ?rider=glb: the Blender-made badger (#609 stage 3); default 'code', the code-built one
  detail: [['renderScale', 0.25, 1, 0.5, 'real'], ['rider', 'code', ['code', 'glb']]],
  set(name, on, s) { if (name !== 'hold') return false; s.setHold(on); return true; },
  // before the first frame there are no metrics yet: an empty middle, not 'undefined'
  hud: (m) => (!m || m.knot === undefined ? '' : ` · (${m.knot}) knot · bar ${Math.floor(m.sb) + 1} of 16${m.trick ? ' · trick' : ''}${m.transfer ? ' · transfer' : ''}${m.hold ? ' · held' : ''}`),
  qa: ({ S, params, state }) => ({
    get skate() { const m = S.metrics || {}, v = S.view || {}; return { ...m, render: v.render, palette: v.palette, three: v.three, calls: v.calls, triangles: v.triangles, load: S.load, controls: state.ctlNow,
      knobs: { beat: params.beatKnob, glide: params.glideKnob, camera: params.cameraKnob, surface: params.surfaceKnob } }; },
  }),
};
