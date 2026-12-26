// 48 · Carousel Cake: a three-tier dark chocolate mirror-glaze and griotte-cherry patisserie carousel cake on a turned
// antique-bronze pedestal stand, built with three.js (#85 module: init / resize / frame / press / release / dispose /
// reset, qa), hosted by scene-host.js with no page of its own: scene.html?s=48-carousel-cake.
// three.js r187 (npm three@0.187.0), vendored flat in experiments/vendor/ (three.module.js + three.core.js, the MIT
// licence as three.LICENSE): flat because the stage's server (qa/conduct-serve.mjs) serves one folder level only; no add-ons.
// The look (.claude/skills/webgl-scene/SKILL.md, section 1):
//   reference  a three-tier dark chocolate mirror-glaze and griotte-cherry patisserie carousel cake on a turned
//              antique-bronze pedestal stand in a dark velvet patisserie window at night, crowned with spiral-ribbed
//              birthday candles and edible gold leaf, unstacking vertically like a clockwork music-box orrery to reveal
//              glowing pistachio and ruby-cherry inner cores
//   palette    true black #000000 background and shadow valleys; toasted mascarpone cream #ead6b8 and espresso-cocoa
//              mirror glaze #220e09 with cool midnight-teal nocturnal rim #2ab7b0; warm saffron-gold candle flame and
//              gold-leaf accent #ffb347 and ruby griotte cherry #b8122a (colour shifts in Oklab from moonlit jade
//              #3ee6b8 at 0, through midnight amber-and-teal at 0.5, to hearthside saffron-ember #ff9428 at 1)
//   light      a warm candlelit key from above-left with soft shadows, a cool nocturnal rim behind that outlines only
//              the cake's wet chocolate curtain drips and cherries, and a local point light above the crown flames;
//              most of the frame stays dark or mid-toned alcove shadow, highlights sit on flames, gold leaf and drips
//   motion     within a beat: a music-box escapement ratchet step, vertical accordion bounce of the tiers, and the
//              beat's candle flame plucking tall; across a bar: a four-beat candle-chime relay and waltz-nod rotating
//              round the four cardinal quadrants; across the 16-bar cycle: stacked carousel spin, telescopic vertical
//              levitation unveiling layered inner cores and orbiting cherries, gimballed waltz, and golden spark finale
//   kick       each kick drives the damped escapement ratchet advance and quadrant waltz-nod of the tiers plus a wet
//              drip-edge rim glint on the lit crown tier (while beat phase drives the accordion bounce and 4-beat
//              crown candle relay). No beat: ratchet, nod and relay fade out; all candles burn evenly while the tiers
//              glide in continuous counter-rotation and bob gently to raw bass onsets
// Colour: the working space is three's linear sRGB; the output colour space is SRGBColorSpace and the tone mapping is
// ACESFilmicToneMapping (exposure = the intensity macro, 1 at 0.5), both applied in the final pass only (three does
// neither when it renders into a target), after a 4-stage soft-knee bloom chain, vignette and ±0.5/255 dither.
import {
  WebGLRenderer, WebGLRenderTarget, Scene, PerspectiveCamera, OrthographicCamera, Group, Mesh, InstancedMesh,
  BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, LatheGeometry, SphereGeometry, CylinderGeometry,
  CircleGeometry, PlaneGeometry, BoxGeometry, TorusGeometry,
  MeshPhysicalMaterial, MeshStandardMaterial, MeshLambertMaterial, MeshBasicMaterial, ShaderMaterial,
  DirectionalLight, PointLight, HemisphereLight, Fog, PMREMGenerator, Color, Vector2, Vector3, Matrix4, Quaternion,
  ACESFilmicToneMapping, NoToneMapping, SRGBColorSpace, PCFShadowMap, HalfFloatType, UnsignedByteType,
  AdditiveBlending, BackSide, FrontSide, LinearFilter, REVISION,
} from './vendor/three.module.js';
import * as M from './48-carousel-cake-math.mjs';

export const THREE_REVISION = '187';
export const intensityOf = M.intensityOf;

const L = { CAKE: 0, ROOM: 1, DRIP: 2 };
// Draw opaque L.DRIP (crown curtain drips) BEFORE L.CAKE so L.CAKE's transparent additive candle halos (sorted last
// within L.CAKE with depthWrite: false) blend cleanly over crown drips behind them instead of being overwritten.
const PASSES = [L.ROOM, L.DRIP, L.CAKE];

// ---------------------------------------------------------------- outward-wound single-sided geometries
function pedestalGeometry() {
  const raw = [
    [0, 0], [0.74, 0], [0.77, 0.028], [0.66, 0.068], [0.35, 0.115], [0.19, 0.18],
    [0.27, 0.265], [0.18, 0.35], [0.24, 0.415], [0.66, 0.458], [1.22, 0.482],
    [1.28, 0.524], [1.23, 0.532], [1.17, 0.50], [0, 0.50],
  ];
  return new LatheGeometry(raw.map(([r, y]) => new Vector2(r, y)), 80);
}

// Closed outward-wound fluted sponge/mascarpone drum (24 vertical patisserie flutes, bevelled shoulders)
function flutedDrumGeometry(r, h, flutes = 24) {
  const NA = 96, NY = 16, bev = 0.032;
  const pos = [], idx = [];
  const ring = (y, rad, fluteK) => {
    for (let j = 0; j <= NA; j++) {
      const a = (j / NA) * Math.PI * 2;
      const rr = rad * (1 + fluteK * Math.cos(flutes * a));
      pos.push(rr * Math.cos(a), y, rr * Math.sin(a));
    }
  };
  // Profile from bottom center (i=0) -> bottom rim -> fluted wall -> top bevel -> top center:
  // Note: T_j x T_i points outward when i goes TOP -> BOTTOM, so build i from TOP center down to BOTTOM center!
  ring(h, 0, 0);
  ring(h, Math.max(0.02, r - bev), 0.006);
  for (let k = 0; k <= NY; k++) {
    const u = k / NY; // 0 at top shoulder, 1 at bottom shoulder
    const y = (h - bev) * (1 - u) + bev * u;
    const edge = Math.sin(Math.PI * clamp01((y - bev * 0.5) / Math.max(0.05, h - bev)));
    ring(y, r, 0.022 * (0.35 + 0.65 * edge));
  }
  ring(0, Math.max(0.02, r - bev), 0.006);
  ring(0, 0, 0);

  const rings = NY + 5, stride = NA + 1;
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < NA; j++) {
      const a = i * stride + j, b = a + 1, c = a + stride + 1, d = a + stride;
      idx.push(a, b, c, a, c, d);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(new Uint16BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

const clamp01 = M.clamp01;

// Sculpted 3D liquid-gloss mirror-glaze cap & plump curtain drips, closed and wound strictly outward (FrontSide).
// Split cleanly at the shoulder rim (`iSplit = 9`) into `{ cap, drips }` with unified smooth normals so `L.DRIP` lights
// exclusively the hanging curtain-drip edges of the lit candle's tier without pulsing its flat top cap or other tiers.
function glazeDripGeometry(tierIdx, seed) {
  const T = M.TIERS[tierIdx], r = T.r, h = T.h;
  const NA = 112, NU = 22, iSplit = 9;
  const pos = [], capIdx = [], dripIdx = [], allIdx = [];
  for (let i = 0; i <= NU; i++) {
    const u = i / NU; // 0 = top center, 0.42 = shoulder start, 0.56 = outer wall top, 0.90 = drip tip, 1.0 = tucked inner lip
    for (let j = 0; j <= NA; j++) {
      const a = (j / NA) * Math.PI * 2;
      const drop = M.dripDrop(tierIdx, a, seed);
      let rad, y;
      if (u <= 0.42) {
        const t = u / 0.42;
        rad = (r - 0.036) * t;
        y = h + 0.015 - 0.003 * t * t;
      } else if (u <= 0.56) {
        const ang = ((u - 0.42) / 0.14) * (Math.PI / 2);
        rad = (r - 0.036) + 0.052 * Math.sin(ang);
        y = h - 0.024 + 0.036 * Math.cos(ang);
      } else if (u <= 0.90) {
        const t = (u - 0.56) / 0.34;
        // Plump teardrop bead swelling near the bottom of longer drips
        const bead = Math.sin(Math.PI * (t ** 1.35)) * (0.008 + 0.018 * (drop / h));
        rad = r + 0.016 + bead;
        y = (h - 0.024) - (drop - 0.012) * t;
      } else {
        const t = (u - 0.90) / 0.10;
        const ang = t * Math.PI;
        rad = r + 0.004 + 0.012 * Math.cos(ang);
        y = (h - 0.012 - drop) - 0.009 * Math.sin(ang);
      }
      pos.push(rad * Math.cos(a), y, rad * Math.sin(a));
    }
  }
  const stride = NA + 1;
  for (let i = 0; i < NU; i++) {
    const dst = i < iSplit ? capIdx : dripIdx;
    for (let j = 0; j < NA; j++) {
      const a = i * stride + j, b = a + 1, c = a + stride + 1, d = a + stride;
      dst.push(a, b, c, a, c, d);
      allIdx.push(a, b, c, a, c, d);
    }
  }
  const tmp = new BufferGeometry();
  tmp.setAttribute('position', new Float32BufferAttribute(pos, 3));
  tmp.setIndex(new Uint16BufferAttribute(allIdx, 1));
  tmp.computeVertexNormals();
  const nrm = Array.from(tmp.attributes.normal.array);
  tmp.dispose();
  const makePart = indices => {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
    g.setIndex(new Uint16BufferAttribute(indices, 1));
    return g;
  };
  return { cap: makePart(capIdx), drips: makePart(dripIdx) };
}

// Piped mascarpone swirl shell
function rosetteGeometry(rad = 0.068, h = 0.075) {
  const g = new SphereGeometry(rad, 32, 14, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const u = clamp01(y / rad), ph = Math.atan2(z, x);
    const k = (1 + 0.20 * Math.cos(7 * ph + 5.5 * u) * (1 - 0.55 * u)) * (1 - 0.32 * u * u);
    p.setXYZ(i, x * k, (y / rad) * h + 0.014 * u * u * u, z * k);
  }
  g.computeVertexNormals();
  return g;
}

// Plump heart-dimpled griotte cherry
function cherryGeometry(rad = 0.062) {
  const g = new SphereGeometry(rad, 28, 18);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const u = y / rad; // -1..1
    const dimple = u > 0.45 ? 0.22 * ((u - 0.45) / 0.55) ** 2 : 0;
    const swell = 1 + 0.08 * Math.sin(Math.PI * (u + 1) * 0.5) - 0.08 * Math.max(0, u);
    p.setXYZ(i, x * swell, (y * (0.94 - dimple)) + rad * 0.88, z * swell);
  }
  g.computeVertexNormals();
  return g;
}

// Solid thin beveled diamond gold-leaf shard (single-sided FrontSide, catches reflections on front, back and bevels)
function goldShardGeometry(w = 0.052, h = 0.078, th = 0.007) {
  const g = new SphereGeometry(1, 6, 4);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const bend = 0.012 * (y * y);
    p.setXYZ(i, x * w, (y + 0.8) * h * 0.55, z * th + bend);
  }
  g.computeVertexNormals();
  return g;
}

// Spiral-ribbed artisanal birthday candle shaft
function candleGeometry(rad = 0.036, h = 0.27) {
  const g = new CylinderGeometry(rad * 0.93, rad, h, 28, 18, false);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i) + h / 2, z = p.getZ(i);
    const r0 = Math.hypot(x, z);
    if (r0 > 1e-4) {
      const ph = Math.atan2(z, x), u = y / h;
      const rib = 1 + 0.075 * Math.cos(6 * ph + u * 11) * Math.sin(Math.PI * clamp01(u * 1.05));
      p.setXYZ(i, x * rib, y, z * rib);
    } else {
      p.setXYZ(i, x, y, z);
    }
  }
  g.computeVertexNormals();
  return g;
}

// Sculpted 3D teardrop candle flame, base at y = 0, tip at y = h
function flameGeometry(rad = 0.024, h = 0.105) {
  const g = new SphereGeometry(1, 20, 14);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const u = (y + 1) * 0.5; // 0..1
    const taper = Math.sin(Math.PI * (u ** 0.72)) * (1 - 0.38 * u);
    p.setXYZ(i, x * rad * taper, u * h, z * rad * taper);
  }
  g.computeVertexNormals();
  return g;
}

// Stretched waisted ganache hourglass pillar between levitating tiers (unit height y = 0..1)
function ganachePillarGeometry(rad = 0.032) {
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const u = i / 12;
    const waist = 0.42 + 0.95 * ((u - 0.5) * 2) ** 2;
    pts.push(new Vector2(rad * waist, u));
  }
  return new LatheGeometry(pts, 20);
}

// Crown chocolate filigree arch (half-loop ribbon above y = 0, used in crossed pairs so it reads as sugarwork, not a "0")
function crownFinialGeometry() {
  const g = new TorusGeometry(0.088, 0.017, 14, 40, Math.PI);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setXYZ(i, x * 0.92, Math.max(-0.01, y * 1.45), z + 0.022 * Math.sin(y * 22));
  }
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- shaders (alcove backdrop, bloom chain, final pass)
const QUAD_VS = `varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const ALCOVE_VS = `varying vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

// Fluted nocturnal patisserie alcove: valleys drop cleanly to true #000000 black so a second VJ slot crossfades cleanly,
// while soft candlelit & rim-tinted vertical mullions across the 16:9 wings hold the wall so it never reads empty.
const ALCOVE_FS = `uniform vec3 uAlcove, uRim, uFlame;
uniform float uTurn;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float az = atan(d.x, -d.z) + uTurn * 0.22;
  float band = exp(-pow((d.y - 0.07) / 0.52, 2.0));
  float f0 = clamp(0.5 + 0.5 * cos(az * 10.0), 0.0, 1.0);
  float flute = f0 * f0 * f0;
  float a0 = clamp(0.5 + 0.5 * cos(az * 5.0 + 0.5), 0.0, 1.0);
  float arch = a0 * a0;
  float invA = 1.0 - arch;
  vec3 c = uAlcove * (2.55 * band * flute * (0.48 + 0.52 * arch));
  c += uFlame * (0.078 * band * flute * flute * arch);
  c += uRim * (0.068 * band * invA * invA * flute);
  gl_FragColor = vec4(max(c, vec3(0.0)), 1.0);
}`;

const DOWN_FS = `uniform sampler2D tIn;
uniform vec2 uPx;
uniform float uFirst;
varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  for (int y = 0; y < 2; y++) {
    for (int x = 0; x < 2; x++) {
      vec3 s = texture2D(tIn, vUv + (vec2(float(x), float(y)) * 2.0 - 1.0) * uPx).rgb;
      c += clamp(s, vec3(0.0), vec3(14.0));
    }
  }
  c *= 0.25;
  if (uFirst > 0.5) {
    float l = max(c.r, max(c.g, c.b));
    c *= smoothstep(0.85, 2.5, l);
  }
  gl_FragColor = vec4(c, 1.0);
}`;

const UP_FS = `uniform sampler2D tIn;
uniform vec2 uPx;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tIn, vUv).rgb * 4.0;
  c += 2.0 * (
    texture2D(tIn, vUv + vec2(uPx.x, 0.0)).rgb + texture2D(tIn, vUv - vec2(uPx.x, 0.0)).rgb +
    texture2D(tIn, vUv + vec2(0.0, uPx.y)).rgb + texture2D(tIn, vUv - vec2(0.0, uPx.y)).rgb
  );
  c += texture2D(tIn, vUv + uPx).rgb + texture2D(tIn, vUv - uPx).rgb +
       texture2D(tIn, vUv + vec2(uPx.x, -uPx.y)).rgb + texture2D(tIn, vUv + vec2(-uPx.x, uPx.y)).rgb;
  gl_FragColor = vec4(c / 16.0, 1.0);
}`;

const FINAL_FS = `uniform sampler2D tScene, tGlow;
uniform float uFade, uFrame;
varying vec2 vUv;
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
void main() {
  vec3 c = texture2D(tScene, vUv).rgb + texture2D(tGlow, vUv).rgb * 0.24;
  float d = length(vUv - 0.5) * 1.42;
  c *= mix(1.0, 0.0, smoothstep(0.46, 1.0, d));
  gl_FragColor = vec4(c * uFade, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = max(gl_FragColor.rgb + (hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0, 0.0);
}`;

// ---------------------------------------------------------------- GL object tracker for leak-free dispose
const GL_KINDS = ['Texture', 'Framebuffer', 'Renderbuffer', 'Buffer', 'VertexArray', 'Shader', 'Program', 'Query', 'Sampler', 'TransformFeedback'];
export function trackGL(gl) {
  const made = new Map(), own = [];
  for (const kind of GL_KINDS) {
    const c = 'create' + kind, d = 'delete' + kind;
    if (typeof gl[c] !== 'function' || typeof gl[d] !== 'function') continue;
    const oc = gl[c], od = gl[d];
    const hadC = Object.prototype.hasOwnProperty.call(gl, c), hadD = Object.prototype.hasOwnProperty.call(gl, d);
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

// ---------------------------------------------------------------- scene factory
export function createScene() {
  let gl = null, R3 = null, W = 0, H_ = 0, scale = 0.5, target = null, glow = [], targetScale = 0;
  let floatOk = false, ready = false, readyAt = null, B = null, frames = 0, failed = null;
  let tracked = null, leftAtDispose = 0, generation = 0;
  const step = M.createStepper();
  const qa = { view: null, metrics: {}, triggerLog: [], triggerEnv: [0, 0] };

  function complete(t) {
    R3.setRenderTarget(t);
    const p = R3.properties.get(t);
    const fbs = [p.__webglMultisampledFramebuffer, p.__webglFramebuffer].flat(2).filter(Boolean);
    const ok = fbs.length > 0 && fbs.every(f => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    });
    R3.setRenderTarget(null); R3.resetState();
    return ok;
  }

  function dropTargets() {
    if (target) target.dispose();
    target = null;
    for (const g of glow) g.dispose();
    glow = [];
  }

  function makeTargets(w, h) {
    dropTargets();
    for (;;) {
      const type = floatOk ? HalfFloatType : UnsignedByteType;
      target = new WebGLRenderTarget(w, h, { type, samples: 4, depthBuffer: true, stencilBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
      let ok = complete(target);
      if (ok) {
        for (let i = 1, gw = w, gh = h; i <= 4; i++) {
          gw = Math.max(2, gw >> 1); gh = Math.max(2, gh >> 1);
          glow.push(new WebGLRenderTarget(gw, gh, { type, depthBuffer: false, stencilBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }));
        }
        ok = glow.every(complete);
      }
      if (ok) return true;
      dropTargets();
      if (!floatOk) {
        failed = `48 carousel cake: the ${w}x${h} 8-bit render target or its glow is incomplete or was not made`;
        return false;
      }
      floatOk = false;
    }
  }

  function build(seed) {
    const own = [], keep = x => (own.push(x), x);
    const scene = new Scene();
    const camera = new PerspectiveCamera(31, 16 / 9, 0.1, 50);

    // Physical patisserie materials (single-sided FrontSide on all lit solids)
    const creamMat = keep(new MeshPhysicalMaterial({ color: 0xead6b8, roughness: 0.62, sheen: 0.35, sheenRoughness: 0.45, sheenColor: new Color('#fff0dc'), side: FrontSide }));
    const glazeMat = keep(new MeshPhysicalMaterial({ color: 0x220e09, roughness: 0.12, clearcoat: 1.0, clearcoatRoughness: 0.05, side: FrontSide }));
    const cherryMat = keep(new MeshPhysicalMaterial({ color: 0xb8122a, roughness: 0.14, clearcoat: 1.0, clearcoatRoughness: 0.06, side: FrontSide }));
    const cherryCoreMat = keep(new MeshPhysicalMaterial({ color: 0xb8122a, emissive: new Color(0x2e040a), roughness: 0.22, clearcoat: 0.85, clearcoatRoughness: 0.1, side: FrontSide }));
    const pistachioMat = keep(new MeshStandardMaterial({ color: 0x94b85c, roughness: 0.72, side: FrontSide }));
    const goldMat = keep(new MeshStandardMaterial({ color: 0xf0b832, metalness: 0.92, roughness: 0.20, side: FrontSide }));
    const standMat = keep(new MeshStandardMaterial({ color: 0x664a2c, metalness: 0.78, roughness: 0.32, side: FrontSide }));
    const waxMat = keep(new MeshPhysicalMaterial({ color: 0xf8eedc, roughness: 0.42, sheen: 0.25, side: FrontSide }));
    const stemMat = keep(new MeshStandardMaterial({ color: 0x23140e, roughness: 0.7, side: FrontSide }));

    // Shared reusable ornament geometries
    const rosetteGeo = keep(rosetteGeometry(0.064, 0.072));
    const miniRosetteGeo = keep(rosetteGeometry(0.048, 0.055));
    const cherryGeo = keep(cherryGeometry(0.056));
    const stemGeo = keep(new CylinderGeometry(0.0045, 0.006, 0.075, 8));
    const shardGeo = keep(goldShardGeometry(0.046, 0.074, 0.007));
    const crownCandleGeo = keep(candleGeometry(0.036, 0.27));
    const midCandleGeo = keep(candleGeometry(0.031, 0.21));
    const wickGeo = keep(new CylinderGeometry(0.005, 0.005, 0.026, 8));
    const flameCoreGeo = keep(flameGeometry(0.022, 0.098));
    const flameHaloGeo = keep(flameGeometry(0.040, 0.148));
    const pillarGeo = keep(ganachePillarGeometry(0.028));
    const macaronShellGeo = keep(rosetteGeometry(0.066, 0.034));

    // Pedestal stand (on L.ROOM so key, fill, hemi & studio reflections light the bronze curves without rear rim glare)
    const stand = new Mesh(keep(pedestalGeometry()), standMat);
    stand.castShadow = true; stand.receiveShadow = true; stand.layers.set(L.ROOM);
    scene.add(stand);

    // Three carousel tiers + ornaments
    const tierGroups = [], candleObjs = new Array(M.N_CANDLES);
    const makeCandle = (isCrown, idx) => {
      const cg = new Group();
      const h = isCrown ? 0.27 : 0.21;
      const shaft = new Mesh(isCrown ? crownCandleGeo : midCandleGeo, waxMat);
      shaft.castShadow = true; shaft.receiveShadow = true;
      cg.add(shaft);
      // Decorative gold collar ring near candle base
      const ring = new Mesh(keep(new TorusGeometry(isCrown ? 0.038 : 0.033, 0.007, 10, 24)), goldMat);
      ring.rotation.x = Math.PI / 2; ring.position.y = 0.03;
      cg.add(ring);
      const wick = new Mesh(wickGeo, stemMat);
      wick.position.y = h + 0.012;
      cg.add(wick);

      const flamePivot = new Group();
      flamePivot.position.y = h + 0.022;
      const coreMat = keep(new MeshBasicMaterial({ color: 0xffffff, side: FrontSide }));
      const haloMat = keep(new MeshBasicMaterial({ color: 0xff9d2e, transparent: true, blending: AdditiveBlending, depthWrite: false, side: FrontSide }));
      const core = new Mesh(flameCoreGeo, coreMat);
      const halo = new Mesh(flameHaloGeo, haloMat);
      halo.position.y = -0.012;
      flamePivot.add(core, halo);
      cg.add(flamePivot);
      candleObjs[idx] = { group: cg, pivot: flamePivot, coreMat, haloMat };
      return cg;
    };

    const addCherryWithStem = (parent, x, y, z, yaw) => {
      const g = new Group();
      g.position.set(x, y, z); g.rotation.y = yaw;
      const ch = new Mesh(cherryGeo, cherryMat);
      ch.castShadow = true; ch.receiveShadow = true;
      const st = new Mesh(stemGeo, stemMat);
      st.position.set(0.01, 0.115, 0); st.rotation.z = -0.32;
      g.add(ch, st);
      parent.add(g);
    };

    for (let i = 0; i < M.TIERS.length; i++) {
      const T = M.TIERS[i];
      const tg = new Group();
      const drum = new Mesh(keep(flutedDrumGeometry(T.r, T.h, 24 - i * 4)), creamMat);
      const glazeParts = glazeDripGeometry(i, seed);
      const glazeCap = new Mesh(keep(glazeParts.cap), glazeMat);
      const glazeDrip = new Mesh(keep(glazeParts.drips), glazeMat);
      // Set once in build: the 4-beat candle relay lives on CROWN_TIER (2), so its curtain drips sit on L.DRIP
      if (i === M.CROWN_TIER) glazeDrip.layers.set(L.DRIP);
      // Continuous spun-gold & dark-cocoa piping trim around each tier's base bevel (no z-fighting against flutes)
      const trimCocoa = new Mesh(keep(new TorusGeometry(T.r * 1.012, 0.014, 12, 72)), glazeMat);
      trimCocoa.rotation.x = Math.PI / 2; trimCocoa.position.y = 0.022;
      const trimGold = new Mesh(keep(new TorusGeometry(T.r * 1.018, 0.0075, 10, 72)), goldMat);
      trimGold.rotation.x = Math.PI / 2; trimGold.position.y = 0.040;
      for (const m of [drum, glazeCap, glazeDrip, trimCocoa, trimGold]) { m.castShadow = true; m.receiveShadow = true; tg.add(m); }

      if (i === 0) {
        // Bottom terrace (8 cream rosettes + 8 griotte cherries + 8 gold-leaf shards)
        const rad = 0.885;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          const ros = new Mesh(rosetteGeo, creamMat);
          ros.position.set(rad * Math.cos(a), T.h + 0.01, rad * Math.sin(a));
          ros.rotation.y = -a; ros.castShadow = true; tg.add(ros);

          const ca = a + Math.PI / 8;
          const mini = new Mesh(miniRosetteGeo, creamMat);
          mini.position.set(rad * Math.cos(ca), T.h + 0.008, rad * Math.sin(ca));
          mini.castShadow = true; tg.add(mini);
          addCherryWithStem(tg, rad * Math.cos(ca), T.h + 0.032, rad * Math.sin(ca), -ca + 0.4);

          const sa = a + 0.19, sr = T.r - 0.03;
          const sh = new Mesh(shardGeo, goldMat);
          const u = M.unit(seed, 200 + k);
          sh.position.set(sr * Math.cos(sa), T.h + 0.012, sr * Math.sin(sa));
          sh.rotation.set(0.35 * (u - 0.5), -sa + Math.PI / 2, 0.45);
          sh.castShadow = true; tg.add(sh);
        }
      } else if (i === 1) {
        // Middle terrace: 4 intercardinal candles (indices 4..7) + 8 gold shards
        const rad = 0.585;
        for (let q = 0; q < 4; q++) {
          const a = (q + 0.5) * (Math.PI / 2);
          const base = new Mesh(miniRosetteGeo, creamMat);
          base.position.set(rad * Math.cos(a), T.h + 0.01, rad * Math.sin(a));
          tg.add(base);
          const c = makeCandle(false, 4 + q);
          c.position.set(rad * Math.cos(a), T.h + 0.02, rad * Math.sin(a));
          c.userData.ang = a;
          tg.add(c);
        }
        for (let k = 0; k < 6; k++) {
          const sa = (k / 6) * Math.PI * 2 + 0.25, sr = T.r - 0.028;
          const sh = new Mesh(shardGeo, goldMat);
          sh.scale.setScalar(0.85);
          sh.position.set(sr * Math.cos(sa), T.h + 0.01, sr * Math.sin(sa));
          sh.rotation.set(0.25, -sa + Math.PI / 2, -0.4);
          tg.add(sh);
        }
      } else {
        // Crown tier: 4 cardinal candles (indices 0..3, beats 1..4), 4 intercardinal cherry-rosettes, central gold-dusted curl
        const rad = 0.295;
        for (let q = 0; q < 4; q++) {
          const a = q * (Math.PI / 2);
          const base = new Mesh(miniRosetteGeo, creamMat);
          base.position.set(rad * Math.cos(a), T.h + 0.01, rad * Math.sin(a));
          tg.add(base);
          const c = makeCandle(true, q);
          c.position.set(rad * Math.cos(a), T.h + 0.02, rad * Math.sin(a));
          c.userData.ang = a;
          tg.add(c);

          const ca = a + Math.PI / 4, cr = 0.31;
          const ros = new Mesh(miniRosetteGeo, creamMat);
          ros.position.set(cr * Math.cos(ca), T.h + 0.01, cr * Math.sin(ca));
          tg.add(ros);
          addCherryWithStem(tg, cr * Math.cos(ca), T.h + 0.03, cr * Math.sin(ca), -ca);
        }
        const finialGeo = keep(crownFinialGeometry());
        const finialA = new Mesh(finialGeo, glazeMat);
        finialA.position.y = T.h + 0.012; finialA.rotation.y = 0.35; finialA.castShadow = true;
        const finialB = new Mesh(finialGeo, goldMat);
        finialB.position.y = T.h + 0.012; finialB.rotation.y = 0.35 + Math.PI / 2; finialB.scale.setScalar(0.88); finialB.castShadow = true;
        tg.add(finialA, finialB);
        const crownGold = new Mesh(shardGeo, goldMat);
        crownGold.position.set(0, T.h + 0.145, 0); crownGold.rotation.set(0.15, 0.5, 0.2);
        tg.add(crownGold);
      }

      scene.add(tg);
      tierGroups.push(tg);
    }

    // Inner opera-cake jewel-box cores & stretched ganache pillars revealed between levitating tiers (0->1 and 1->2)
    const cores = [0, 1].map(i => {
      const rCore = M.TIERS[i].coreR;
      const cg = new Group();
      const bands = [
        [0.12, 0.24, 1.000, pistachioMat],
        [0.31, 0.14, 0.992, glazeMat],
        [0.50, 0.24, 1.014, cherryCoreMat],
        [0.70, 0.16, 0.995, creamMat],
        [0.89, 0.22, 1.006, pistachioMat],
      ];
      for (const [yc, hc, rk, mat] of bands) {
        const m = new Mesh(keep(new CylinderGeometry(rCore * rk, rCore * rk, hc, 48)), mat);
        m.position.y = yc; m.castShadow = true; m.receiveShadow = true;
        cg.add(m);
      }
      const coreGold = new Mesh(keep(new TorusGeometry(rCore * 1.016, 0.011, 8, 56)), goldMat);
      coreGold.rotation.x = Math.PI / 2; coreGold.position.y = 0.50;
      cg.add(coreGold);
      for (let p = 0; p < 6; p++) {
        const a = (p / 6) * Math.PI * 2 + i * 0.4;
        const pr = rCore + 0.045;
        const pil = new Mesh(pillarGeo, glazeMat);
        pil.position.set(pr * Math.cos(a), 0, pr * Math.sin(a));
        pil.castShadow = true; cg.add(pil);
      }
      cg.visible = false;
      scene.add(cg);
      return cg;
    });

    // 4 Orbiting cherry-macaron satellites around the middle terrace
    const satellites = Array.from({ length: M.N_SATELLITES }, () => {
      const sg = new Group();
      const bot = new Mesh(macaronShellGeo, pistachioMat);
      bot.rotation.x = Math.PI; bot.scale.set(1, 0.8, 1); bot.position.y = 0.024;
      const fill = new Mesh(keep(new CylinderGeometry(0.058, 0.058, 0.018, 24)), creamMat);
      fill.position.y = 0.032;
      const top = new Mesh(macaronShellGeo, pistachioMat);
      top.position.y = 0.038;
      for (const m of [bot, fill, top]) { m.castShadow = true; m.receiveShadow = true; sg.add(m); }
      addCherryWithStem(sg, 0, 0.062, 0, 0.3);
      const flk = new Mesh(shardGeo, goldMat);
      flk.scale.setScalar(0.65); flk.position.set(0.035, 0.075, 0.02); flk.rotation.set(0.5, 0.3, 0.6);
      sg.add(flk);
      scene.add(sg);
      return sg;
    });

    // Floating gold-leaf motes & rising candle sugar-embers
    const sparkGeo = keep(new SphereGeometry(1, 8, 6));
    const sparkMat = keep(new MeshBasicMaterial({ color: 0xffc44d, side: FrontSide }));
    const sparks = new InstancedMesh(sparkGeo, sparkMat, M.N_SPARKS);
    sparks.frustumCulled = false;
    scene.add(sparks);

    // Room pass (L.ROOM): nocturnal fluted alcove dome + matte dark-slate patisserie table (no rim glare!)
    const alcoveU = {
      uAlcove: { value: new Color() }, uRim: { value: new Color() }, uFlame: { value: new Color() },
      uTurn: { value: 0 },
    };
    const alcove = new Mesh(
      keep(new SphereGeometry(15, 48, 24)),
      keep(new ShaderMaterial({ vertexShader: ALCOVE_VS, fragmentShader: ALCOVE_FS, uniforms: alcoveU, side: BackSide, depthWrite: false, fog: false }))
    );
    alcove.frustumCulled = false; alcove.renderOrder = -2; alcove.layers.set(L.ROOM);
    scene.add(alcove);

    const tableMat = keep(new MeshLambertMaterial({ color: new Color('#1a1416'), side: FrontSide }));
    const table = new Mesh(keep(new CircleGeometry(11.5, 80)), tableMat);
    table.rotation.x = -Math.PI / 2; table.receiveShadow = true; table.layers.set(L.ROOM);
    scene.add(table);
    scene.fog = new Fog(0x000000, 9.2, 15.5);

    // Lights: key (shadows), steady rim (cake + drip layers), kick dripRim (L.DRIP only!), fill, crown candle point light, hemisphere
    const key = new DirectionalLight(0xffffff, 2.35);
    key.castShadow = true; key.shadow.mapSize.set(1536, 1536);
    key.shadow.bias = -0.0005; key.shadow.normalBias = 0.022; key.shadow.radius = 4;
    Object.assign(key.shadow.camera, { left: -2.6, right: 2.6, top: 2.9, bottom: -1.8, near: 0.5, far: 16 });
    key.shadow.camera.layers.enable(L.ROOM);
    key.shadow.camera.layers.enable(L.DRIP);
    key.shadow.camera.updateProjectionMatrix();

    const rim = new DirectionalLight(0xffffff, 2.4);       // steady nocturnal rim on L.CAKE + L.DRIP (never pulsed on the kick)
    const dripRim = new DirectionalLight(0xffffff, 0);     // kick rim glint enabled ONLY on L.DRIP (lit candle tier's drip edges)
    dripRim.layers.set(L.DRIP);
    const fill = new DirectionalLight(0xffffff, 0.48);
    const candlePt = new PointLight(0xffaa38, 1.4, 4.5, 1.6);
    const hemi = new HemisphereLight(0xffffff, 0x050304, 0.28);

    for (const l of [key, rim, dripRim, fill, candlePt, hemi]) scene.add(l);
    for (const l of [key, fill, hemi]) l.layers.enable(L.ROOM);
    for (const l of [key, rim, fill, candlePt, hemi]) l.layers.enable(L.DRIP);
    for (const l of [key, rim, dripRim, fill]) scene.add(l.target);

    // Generated studio reflection environment for the wet chocolate clearcoat, cherries and gold leaf
    const pmrem = new PMREMGenerator(R3), env = new Scene(), envTmp = [];
    const putEnv = (geo, mat, p) => {
      const m = new Mesh(geo, mat);
      if (p) { m.position.set(...p); m.lookAt(0, 0, 0); }
      env.add(m); envTmp.push(m);
    };
    putEnv(new BoxGeometry(22, 22, 22), new MeshBasicMaterial({ color: new Color(0.02, 0.018, 0.024), side: BackSide }));
    for (const [p, w, h, c] of [
      [[-4, 7, 4], 6, 3.5, [7.5, 6.2, 4.4]],
      [[0, 3, -9], 5, 1.6, [1.8, 5.2, 5.0]],
      [[8, 2, 2], 1.6, 6.5, [4.5, 3.2, 2.0]],
      [[-8, 1.5, -2], 1.4, 6, [1.6, 3.4, 4.8]],
    ]) {
      putEnv(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(...c), side: FrontSide }), p);
    }
    const envRT = keep(pmrem.fromScene(env, 0.03));
    for (const m of envTmp) { m.geometry.dispose(); m.material.dispose(); }
    pmrem.dispose();
    if (complete(envRT)) scene.environment = envRT.texture;
    scene.environmentIntensity = 0.48;

    // Post-processing quad passes (bloom downsample, tent upsample, tone-mapped dithered final pass)
    const quadGeo = keep(new PlaneGeometry(2, 2)), cam2 = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const makePass = (fs, uniforms) => {
      const mat = keep(new ShaderMaterial({ vertexShader: QUAD_VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false }));
      const s = new Scene(), q = new Mesh(quadGeo, mat);
      q.frustumCulled = false; s.add(q);
      return { scene: s, mat, u: uniforms };
    };
    const down = makePass(DOWN_FS, { tIn: { value: null }, uPx: { value: new Vector2() }, uFirst: { value: 0 } });
    const up = makePass(UP_FS, { tIn: { value: null }, uPx: { value: new Vector2() } });
    up.mat.blending = AdditiveBlending; up.mat.transparent = true;
    const fin = makePass(FINAL_FS, { tScene: { value: null }, tGlow: { value: null }, uFade: { value: 0 }, uFrame: { value: 0 } });

    return {
      own, scene, camera, cam2, down, up, fin,
      mats: { creamMat, glazeMat, cherryMat, cherryCoreMat, pistachioMat, goldMat, standMat, sparkMat, tableMat },
      tierGroups, candleObjs, cores, satellites, sparks, alcoveU,
      lights: { key, rim, dripRim, fill, candlePt, hemi },
    };
  }

  function resize(w, h) {
    if (!R3 || !(w > 0 && h > 0) || failed) return;
    if (target && W === w && H_ === h && targetScale === scale) return;
    W = w; H_ = h;
    R3.setSize(w, h, false);
    if (!makeTargets(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)))) return;
    targetScale = scale;
    if (B) { B.camera.aspect = w / h; B.camera.updateProjectionMatrix(); }
  }

  function setRenderScale(s) {
    if (Number.isFinite(s)) {
      scale = Math.max(0.25, Math.min(1, s));
      if (R3 && W && H_) { const w = W, h = H_; W = 0; resize(w, h); }
    }
    return scale;
  }

  function init(g, { width, height, seed = 1, renderScale = 0.5 } = {}) {
    if (R3) dispose();
    scale = Number.isFinite(+renderScale) ? Math.max(0.25, Math.min(1, +renderScale)) : 0.5;
    gl = g; ready = false; readyAt = null; failed = null; frames = 0; leftAtDispose = 0;
    qa.view = null; qa.metrics = {};
    const my = ++generation;
    tracked = trackGL(gl);
    try {
      start(width, height, Math.max(1, Math.round(+seed) || 1), my);
    } catch (e) {
      generation++;
      try { teardown(); } catch (e2) { /* keep first error */ }
      throw e;
    }
  }

  function start(width, height, seed, my) {
    floatOk = !!gl.getExtension('EXT_color_buffer_float');
    R3 = new WebGLRenderer({ canvas: gl.canvas, context: gl, antialias: false, depth: true, stencil: false, alpha: false });
    R3.setPixelRatio(1);
    R3.outputColorSpace = SRGBColorSpace;
    R3.toneMapping = NoToneMapping;
    R3.autoClear = false;
    R3.shadowMap.enabled = true; R3.shadowMap.type = PCFShadowMap; R3.shadowMap.autoUpdate = false;
    R3.debug.checkShaderErrors = true;
    R3.debug.onShaderError = (ctx, program, vs, fs) => {
      failed = '48 carousel cake shader: ' + (ctx.getProgramInfoLog(program) || '') + (ctx.getShaderInfoLog(vs) || '') + (ctx.getShaderInfoLog(fs) || '');
    };
    resize(width, height);
    if (failed) throw new Error(failed);
    B = build(seed);
    if (W && H_) { B.camera.aspect = W / H_; B.camera.updateProjectionMatrix(); }
    R3.toneMapping = ACESFilmicToneMapping;
    R3.toneMappingExposure = 1;
    step.reset(seed);

    // Compile every pass for its actual render target so the first lit frame never stalls
    const jobs = [];
    R3.setRenderTarget(target);
    for (const layer of PASSES) { B.camera.layers.set(layer); jobs.push(R3.compileAsync(B.scene, B.camera)); }
    B.camera.layers.set(L.CAKE);
    R3.setRenderTarget(glow[0]);
    jobs.push(R3.compileAsync(B.down.scene, B.cam2), R3.compileAsync(B.up.scene, B.cam2));
    R3.setRenderTarget(null);
    jobs.push(R3.compileAsync(B.fin.scene, B.cam2));

    Promise.all(jobs).then(
      () => { if (my === generation && R3) ready = true; },
      e => { if (my === generation && R3) failed = String((e && e.message) || e); }
    );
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

  function frame({ t, beats, bpb = 4, bpm = 120, controls: ctl = {}, now = 0, kicks, beatWeight, energy }) {
    if (!R3) return;
    resize(W, H_);
    if (failed || !target) throw new Error(failed || '48 carousel cake: no render target');

    const F = step.step({ t, beats, bpm, controls: ctl, now, kicks, beatWeight, energy });
    const tNow = Number.isFinite(t) ? t : now / 1000;
    const S = F.S, pal = F.pal;

    // Tier placements
    for (let i = 0; i < S.tiers.length; i++) {
      const tr = S.tiers[i], g = B.tierGroups[i];
      g.position.set(0, tr.y, 0);
      g.rotation.set(tr.tiltX, tr.rotY, tr.tiltZ);
      g.scale.set(tr.sx, tr.sy, tr.sz);
    }

    // Inner layered pistachio & cherry cores stretched between floating tiers
    for (let i = 0; i < 2; i++) {
      const lo = S.tiers[i], hi = S.tiers[i + 1];
      const y0 = lo.y + M.TIERS[i].h * lo.sy - 0.015;
      const span = hi.y + 0.015 - y0;
      const cg = B.cores[i];
      if (span > 0.022) {
        cg.visible = true;
        cg.position.set(0, y0, 0);
        cg.rotation.set(0.5 * (lo.tiltX + hi.tiltX), -0.6 * lo.rotY, 0.5 * (lo.tiltZ + hi.tiltZ));
        cg.scale.set(1, span, 1);
      } else {
        cg.visible = false;
      }
    }

    // Candles & leaning flames
    for (let c = 0; c < M.N_CANDLES; c++) {
      const cd = S.candles[c], obj = B.candleObjs[c];
      const ang = obj.group.userData.ang || 0;
      // Tangent axis in local tier coordinates: rotate radial outward vector around Y -> lean backward along tangent
      obj.pivot.rotation.set(-Math.cos(ang) * cd.lean, 0, Math.sin(ang) * cd.lean);
      const wScale = 0.92 + 0.16 * Math.sqrt(cd.height);
      obj.pivot.scale.set(wScale, cd.height, wScale);
      setLin(obj.coreMat.color, pal.flameCore, 3.2 * cd.glow);
      setLin(obj.haloMat.color, pal.flameOuter, 1.45 * cd.glow);
    }

    // Orbiting cherry-macaron satellites
    for (let s = 0; s < M.N_SATELLITES; s++) {
      const sat = S.satellites[s], sg = B.satellites[s];
      sg.position.set(sat.r * Math.cos(sat.a), sat.y, sat.r * Math.sin(sat.a));
      sg.rotation.set(sat.tilt, -sat.a + Math.PI / 4, sat.tilt * 0.6);
    }

    // Gold-leaf motes & rising candle embers
    for (let i = 0; i < M.N_SPARKS; i++) {
      const sp = F.sparks.subarray(4 * i, 4 * i + 4);
      _p.set(sp[0], sp[1], sp[2]);
      _s.setScalar(Math.max(1e-5, sp[3]));
      B.sparks.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    B.sparks.instanceMatrix.needsUpdate = true;

    // Palette updates on materials & lights
    const Mts = B.mats;
    setLin(Mts.creamMat.color, pal.cream);
    setLin(Mts.creamMat.sheenColor, pal.rim, 0.8);
    setLin(Mts.glazeMat.color, pal.glaze);
    setLin(Mts.cherryMat.color, pal.cherry);
    setLin(Mts.cherryCoreMat.color, pal.cherry);
    setLin(Mts.cherryCoreMat.emissive, pal.cherry, 0.18 + 0.14 * clamp01(S.open));
    setLin(Mts.pistachioMat.color, pal.pistachio);
    setLin(Mts.goldMat.color, pal.gold);
    setLin(Mts.standMat.color, pal.stand);
    setLin(Mts.sparkMat.color, pal.flameOuter, 2.2);
    setLin(Mts.tableMat.color, pal.alcove, 1.25);

    const [az, el, dist, ty] = F.cam, eye = M.eyeOf(F.cam);
    B.camera.position.set(eye[0], eye[1], eye[2]);
    B.camera.lookAt(0, ty, 0);

    const Lts = B.lights;
    const crownDripY = S.tiers[M.CROWN_TIER].y + M.TIERS[M.CROWN_TIER].h * 0.65;
    aim(Lts.key, az - 0.82, 0.88, 9, ty * 0.85);
    aim(Lts.rim, az + Math.PI + 0.28, 0.28, 9, ty);
    aim(Lts.dripRim, az + Math.PI + 0.28, 0.08, 9, crownDripY);
    aim(Lts.fill, az + 1.30, 0.16, 9, ty * 0.8);
    setLin(Lts.key.color, pal.key);
    setLin(Lts.rim.color, pal.rim);
    setLin(Lts.dripRim.color, pal.rim);
    setLin(Lts.fill.color, pal.fill);
    setLin(Lts.hemi.color, pal.alcove, 2.2);
    Lts.rim.intensity = 2.40;
    Lts.dripRim.intensity = 2.20 * F.rim;

    const crownY = S.tiers[2].y + M.TIERS[2].h * S.tiers[2].sy + 0.34;
    Lts.candlePt.position.set(0, crownY, 0);
    setLin(Lts.candlePt.color, pal.flameOuter);
    Lts.candlePt.intensity = 0.96 + 0.26 * S.crown;

    setLin(B.alcoveU.uAlcove.value, pal.alcove);
    setLin(B.alcoveU.uRim.value, pal.rim);
    setLin(B.alcoveU.uFlame.value, pal.flameOuter);
    B.alcoveU.uTurn.value = az;

    R3.toneMappingExposure = Number.isFinite(ctl.intensity) ? ctl.intensity : 1;

    // Render passes
    let calls = 0, triangles = 0;
    if (!ready) {
      R3.setRenderTarget(null); R3.setClearColor(0x000000, 1); R3.clear(true, true, false);
    } else {
      if (readyAt === null) readyAt = tNow;
      R3.setRenderTarget(target);
      R3.setClearColor(0x000000, 1);
      R3.clear(true, true, false);
      R3.shadowMap.needsUpdate = true;
      for (const layer of PASSES) { B.camera.layers.set(layer); R3.render(B.scene, B.camera); }
      B.camera.layers.set(L.CAKE);
      calls = R3.info.render.calls; triangles = R3.info.render.triangles;

      // Soft-knee bloom downsample & tent upsample
      let src = target;
      for (let i = 0; i < glow.length; i++) {
        const g = glow[i];
        B.down.u.tIn.value = src.texture;
        B.down.u.uPx.value.set(0.5 / src.width, 0.5 / src.height);
        B.down.u.uFirst.value = i === 0 ? 1 : 0;
        R3.setRenderTarget(g); R3.render(B.down.scene, B.cam2);
        src = g;
      }
      for (let i = glow.length - 1; i > 0; i--) {
        B.up.u.tIn.value = glow[i].texture;
        B.up.u.uPx.value.set(1 / glow[i].width, 1 / glow[i].height);
        R3.setRenderTarget(glow[i - 1]); R3.render(B.up.scene, B.cam2);
      }

      R3.setRenderTarget(null);
      const fade = Math.min(F.fadeIn, M.fadeInOf(tNow - readyAt)) * (ctl.opacity ?? 1);
      const u = B.fin.u;
      u.tScene.value = target.texture;
      u.tGlow.value = glow[0].texture;
      u.uFade.value = fade ** 2.4;
      u.uFrame.value = frames % 1024;
      R3.render(B.fin.scene, B.cam2);
    }
    frames++;
    qa.metrics = { ...F.metrics, compiled: ready };
    qa.view = {
      bar: Math.floor(F.cb / bpb), cycleBeat: F.cb, phase: S.act, open: S.open,
      palette: pal.name, cam: F.cam, floatTargets: floatOk,
      render: target ? [target.width, target.height] : [0, 0], canvas: [W, H_], three: REVISION,
      calls, triangles,
    };
  }

  function dispose() {
    if (!R3 && !tracked) return;
    generation++;
    teardown();
  }

  function teardown() {
    if (B) {
      for (const x of B.own) x.dispose();
      B.sparks.dispose();
      for (const l of [B.lights.key, B.lights.rim, B.lights.dripRim, B.lights.fill, B.lights.candlePt]) l.dispose();
    }
    dropTargets();
    if (R3) { R3.setRenderTarget(null); R3.resetState(); R3.dispose(); }
    leftAtDispose = tracked ? tracked.release() : 0; tracked = null;
    R3 = null; B = null; gl = null; W = H_ = 0; ready = false;
    qa.view = null; qa.metrics = {};
  }

  return {
    id: '48-carousel-cake', title: '48 · Carousel Cake',
    init, resize, frame, dispose, press, release, reset, setRenderScale,
    trigger(name) { const i = TRIGGERS.findIndex(x => x.name === name); return i >= 0 ? press(i + 1) : false; },
    qa: {
      get view() { return qa.view; }, get metrics() { return qa.metrics; },
      get triggerLog() { return qa.triggerLog; }, get triggerEnv() { return qa.triggerEnv; },
      get frames() { return frames; }, get renderScale() { return scale; },
      get renderer() { return R3; }, get glLive() { return tracked ? tracked.live : 0; },
      get compiled() { return ready; }, get leftAtDispose() { return leftAtDispose; },
    },
  };
}

export const MACROS = [
  { slot: 'macro1', name: 'lift', label: 'tier lift', default: 0.5, quantise: 'none' },
  { slot: 'macro2', name: 'spin', label: 'carousel spin', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'colour', label: 'colour mood', default: 0.5, quantise: 'none' },
  { slot: 'macro4', name: 'intensity', label: 'intensity', default: 0.5, quantise: 'none' },
];
export const TRIGGERS = [
  { slot: 'trigger1', name: 'chime', label: 'flame wave', key: 'Z', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
  { slot: 'trigger2', name: 'sparks', label: 'gold sparks', key: 'X', mode: 'tap', timing: 'now', repeats: 'restart', attackMs: 0, decayMs: 0 },
];
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  { name: 'lift', label: 'tier lift', kind: 'range', default: 0.5 },
  { name: 'spin', label: 'carousel spin', kind: 'range', default: 0.5 },
  { name: 'colour', label: 'colour mood', kind: 'range', default: 0.5 },
  { name: 'intensity', label: 'intensity', kind: 'range', default: 0.5 },
  { name: 'chime', label: 'flame wave', kind: 'action' },
  { name: 'sparks', label: 'gold sparks', kind: 'action' },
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

const knobsOf = (params, names) => Object.fromEntries([['beat', params.beatKnob], ...names.map(n => [n, params[n + 'Knob']])]);
export const HOST = {
  title: '48 · Carousel Cake', hudName: '48 carousel cake', surface: 'cake',
  theme: { text: '#fbf2e6', h3: '#ffb347', label: '#dfd0c0', border: '#38261a', button: '#120b07', on: '#331e0d', onBorder: '#ffb347', link: '#2ab7b0' },
  drop: [M.BARS, M.DROP_BAR], lanes: ['kick'], knobs: { lift: 2, spin: 3, colour: 4 },
  macroAliases: ['lift', 'spin', 'colour', 'intensity'],
  detail: [['renderScale', 0.25, 1, 0.5, 'real']],
  hud: (m, v) => (!m || !v || m.phase === undefined ? '' : ` · ${m.phase} · open ${(m.open ?? 0).toFixed(2)} · ${v.palette} · beat ${(m.w ?? 0).toFixed(2)}`),
  qa: ({ S, params, state }) => ({
    get cake() {
      const m = S.metrics || {}, v = S.view || {};
      return {
        act: m.act, phase: m.phase, w: m.w, open: m.open, lift: m.lift, spin: m.spin,
        acts: m.acts, kicks: m.kicks, kicksFromEnergy: m.kicksFromEnergy,
        chimes: m.chimes, sparks: m.sparks, beatSlot: m.beatSlot,
        liftPeak: m.liftPeak, bouncePeak: m.bouncePeak, nodPeak: m.nodPeak,
        squashMin: m.squashMin, flamePeak: m.flamePeak,
        maxMove: m.maxMove, maxMoveAt: m.maxMoveAt, rim: m.rim,
        compiled: m.compiled, render: v.render, cycleBeat: v.cycleBeat, palette: v.palette,
        three: v.three, calls: v.calls, triangles: v.triangles,
        knobs: knobsOf(params, ['lift', 'spin', 'colour']), controls: state.ctlNow,
      };
    },
    comfort: { ...M.COMFORT },
  }),
};
