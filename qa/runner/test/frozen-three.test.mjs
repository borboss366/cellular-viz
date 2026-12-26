// Frozen records of the three.js scenes' GL calls (#554, docs/CELLULAR_VIZ_BRIEF_CATCH_UP.md, package C): 42 Cake Three,
// 43 Shape Shifter Three, 44 Skate Park Three, 46 Traveller Video and 47 Tiger in the Leaves, run in node by three r187 against a recording stand-in WebGL2 context.
// Every call three and the scene make on the context, with its arguments (the shaders' source text, every uniform and
// buffer upload, the vertex attributes' layout, every bind, clear and draw), hashed per frame by frozen-lib.mjs. Three
// uploads only the uniforms and sets up only the attributes the linked program reports, so the stand-in reports what
// the program's two shaders declare in their live preprocessor branches (activeOf below): a superset of what a GPU's
// compiler keeps, since it also lists a declared uniform the shader never reads; every one of them is uploaded with its
// value, and so is in the record. Recorded on main before the scenes
// moved onto experiments/host/three-kit.js (42 and 46 at 2c1960f; 47 at 5e39d86, after #600 compiled its scene for its
// own target; 43 at 8168130, after #602's droplets and jump fix; 44 at f5a63a0, after the camera kit #625 and the
// Blender rider #631): the move must not change one call.
//
// Cases per scene: the default run (init at 960x540, the compile, 150 frames with the triggers pressed, a resize, the
// render scale to 1, dispose), and the 8-bit fallback (the first half-float framebuffer reported incomplete). 44 has a
// third, rider-glb: the default run with ?rider=glb, its file the real badger.glb with the images left out (node
// cannot decode them; as skate44.test.mjs's riderGltf loads it).
// What the record cannot see: the pixels the GPU makes of these calls (the stills, compared in the pull request).
//
// Regenerating (a decision that the scene's GL calls changed on purpose; say so in the pull request):
//   FROZEN_RECORD=cake42 node --test qa/runner/test/frozen-three.test.mjs      (likewise shifter43, traveller46, tiger47, skate44)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { frozen } from './frozen-lib.mjs';
import * as S42 from '../../../experiments/42-cake-three.mjs';
import * as S43 from '../../../experiments/43-shape-shifter-three.mjs';
import * as S46 from '../../../experiments/46-traveller-video.mjs';
import * as S47 from '../../../experiments/47-tiger-leaves.mjs';
import * as S44 from '../../../experiments/44-skate-park-three.mjs';

const tick = () => new Promise(r => setTimeout(r, 15));
const quiet = async f => { const w = console.warn, l = console.log; console.warn = () => {}; console.log = () => {}; try { return await f(); } finally { console.warn = w; console.log = l; } };

// ---------------------------------------------------------------- what a linked program reports as active
// the shader text in its live #if branches (object-like #defines evaluated; comments out)
function liveSource(src) {
  const defs = new Map(), out = [], stack = [];
  let on = true;
  const ev = e => {
    const x = e.replace(/defined\s*\(\s*(\w+)\s*\)|defined\s+(\w+)/g, (_, a, b) => (defs.has(a || b) ? '1' : '0'))
      .replace(/[A-Za-z_]\w*/g, w => { const v = (defs.get(w) || '').trim(); return /^[-+.\d\s()]+$/.test(v) && v ? `(${v})` : '0'; });
    return !!Function(`return (${x});`)();
  };
  for (const line of src.replace(/\/\*[\s\S]*?\*\//g, ' ').split('\n')) {
    const l = line.replace(/\/\/.*$/, ''), m = /^\s*#\s*(\w+)\s*(.*)$/.exec(l);
    if (!m) { if (on) out.push(l); continue; }
    const [, d, rest] = m, top = stack[stack.length - 1];
    if (d === 'if' || d === 'ifdef' || d === 'ifndef') {
      const c = on && (d === 'if' ? ev(rest) : defs.has(rest.trim().split(/\s/)[0]) === (d === 'ifdef'));
      stack.push({ parent: on, taken: c }); on = c;
    } else if (d === 'elif') { const c = top.parent && !top.taken && ev(rest); on = c; top.taken ||= c; }
    else if (d === 'else') { on = top.parent && !top.taken; top.taken = true; }
    else if (d === 'endif') on = stack.pop().parent;
    else if (on && d === 'define') { const dm = /^(\w+)(\(?)\s*(.*)$/.exec(rest); if (dm) defs.set(dm[1], dm[2] ? '' : dm[3]); }
    else if (on && d === 'undef') defs.delete(rest.trim());
  }
  return { text: out.join('\n'), defs };
}
// GLSL types as getActiveUniform / getActiveAttrib give them (the WebGL2 numbers; three switches on these)
const GL_TYPE = { float: 0x1406, vec2: 0x8B50, vec3: 0x8B51, vec4: 0x8B52, int: 0x1404, ivec2: 0x8B53, ivec3: 0x8B54, ivec4: 0x8B55,
  uint: 0x1405, uvec2: 0x8DC6, uvec3: 0x8DC7, uvec4: 0x8DC8, bool: 0x8B56, bvec2: 0x8B57, bvec3: 0x8B58, bvec4: 0x8B59,
  mat2: 0x8B5A, mat3: 0x8B5B, mat4: 0x8B5C, sampler2D: 0x8B5E, sampler3D: 0x8B5F, samplerCube: 0x8B60, sampler2DShadow: 0x8B62,
  sampler2DArray: 0x8DC1, sampler2DArrayShadow: 0x8DC4, samplerCubeShadow: 0x8DC5, isampler2D: 0x8DCA, isampler3D: 0x8DCB,
  isamplerCube: 0x8DCC, isampler2DArray: 0x8DCF, usampler2D: 0x8DD2, usampler3D: 0x8DD3, usamplerCube: 0x8DD4, usampler2DArray: 0x8DD7 };
const SLOTS = { [GL_TYPE.mat2]: 2, [GL_TYPE.mat3]: 3, [GL_TYPE.mat4]: 4 };   // vertex attribute slots a matrix takes
const PREC = '(?:(?:highp|mediump|lowp)\\s+)?';
// { uniforms: [{ name, type, size }], attributes: [...] } of a program from its shaders' sources, in declaration order
function activeOf(vs, fs) {
  const uniforms = [], seen = new Set(), attributes = [];
  for (const src of [vs, fs]) {
    const { text, defs } = liveSource(src);
    const num = e => Function(`return (${e.replace(/[A-Za-z_]\w*/g, w => defs.get(w) ?? '0')});`)();
    const decl = d => { const m = /^\s*(\w+)\s*(?:\[([^\]]+)\])?\s*$/.exec(d); return m && { name: m[1], size: m[2] === undefined ? null : num(m[2]) }; };
    const structs = {};
    for (const m of text.matchAll(/struct\s+(\w+)\s*\{([^}]*)\}/g)) {
      structs[m[1]] = [...m[2].matchAll(new RegExp(`${PREC}(\\w+)\\s+([^;]+);`, 'g'))].flatMap(f => f[2].split(',').map(decl).filter(Boolean).map(x => ({ ...x, type: f[1] })));
    }
    const add = (type, name, size) => {
      if (structs[type]) {
        for (let i = 0; i < (size ?? 1); i++) for (const f of structs[type]) add(f.type, `${name}${size === null ? '' : `[${i}]`}.${f.name}`, f.size);
      } else if (GL_TYPE[type] && !seen.has(name)) { seen.add(name); uniforms.push({ name: size === null ? name : `${name}[0]`, type: GL_TYPE[type], size: size ?? 1 }); }
    };
    for (const m of text.matchAll(new RegExp(`\\buniform\\s+${PREC}(\\w+)\\s+([^;{]+);`, 'g'))) for (const d of m[2].split(',')) { const x = decl(d); if (x) add(m[1], x.name, x.size); }
    // one declaration may name several attributes, as 43's droplets do (attribute vec4 iA, iB, iC, iD;): each one counts
    if (src === vs) for (const m of text.matchAll(new RegExp(`^\\s*(?:in|attribute)\\s+${PREC}(\\w+)\\s+([^;]+);`, 'gm'))) {
      if (GL_TYPE[m[1]]) for (const d of m[2].split(',')) { const x = decl(d); if (x) attributes.push({ name: x.name, type: GL_TYPE[m[1]], size: 1 }); }
    }
  }
  return { uniforms, attributes };
}

// a recording stand-in WebGL2 context, as cake42.test.mjs's, that also writes down every call: GL objects by their kind
// and a number in the order made, typed arrays as plain arrays, numbers under 1e-9 as 0 (frozen-lib rounds the rest to float32)
function recGL(size, { fbStatus = () => 36053 } = {}) {
  const canvas = { width: size[0], height: size[1], style: {}, addEventListener() {}, removeEventListener() {} };
  const P = { VERSION: 'WebGL 2.0 (stand-in)', SHADING_LANGUAGE_VERSION: 'WebGL GLSL ES 3.00', MAX_TEXTURE_IMAGE_UNITS: 16, MAX_VERTEX_TEXTURE_IMAGE_UNITS: 16,
    MAX_TEXTURE_SIZE: 8192, MAX_CUBE_MAP_TEXTURE_SIZE: 8192, MAX_VERTEX_ATTRIBS: 16, MAX_VERTEX_UNIFORM_VECTORS: 1024, MAX_VARYING_VECTORS: 30,
    MAX_FRAGMENT_UNIFORM_VECTORS: 1024, MAX_SAMPLES: 4, MAX_COMBINED_TEXTURE_IMAGE_UNITS: 32, SCISSOR_BOX: [0, 0, ...size], VIEWPORT: [0, 0, ...size],
    MAX_3D_TEXTURE_SIZE: 2048, MAX_ARRAY_TEXTURE_LAYERS: 2048 };
  const ids = { FRAMEBUFFER_COMPLETE: 36053, COMPILE_STATUS: 35713, LINK_STATUS: 35714, ACTIVE_UNIFORMS: 35718, ACTIVE_ATTRIBUTES: 35721, TEXTURE0: 33984,
    VERTEX_SHADER: 35633, FRAGMENT_SHADER: 35632, FLOAT_MAT2: GL_TYPE.mat2, FLOAT_MAT3: GL_TYPE.mat3, FLOAT_MAT4: GL_TYPE.mat4,
    // three compares a uniform's type with these to sort the shadow samplers and pick their empty texture
    SAMPLER_2D_SHADOW: GL_TYPE.sampler2DShadow, SAMPLER_CUBE_SHADOW: GL_TYPE.samplerCubeShadow, SAMPLER_2D_ARRAY_SHADOW: GL_TYPE.sampler2DArrayShadow };
  // the shaders' sources and kinds, the programs' shaders, and what each linked program reports
  const shaders = new Map(), attached = new Map(), active = new Map();
  const activeFor = p => {
    if (!active.has(p)) { const sh = attached.get(p) || [], src = kind => (sh.find(x => shaders.get(x)?.kind === kind) ? shaders.get(sh.find(x => shaders.get(x).kind === kind)).src : ''); active.set(p, activeOf(src(ids.VERTEX_SHADER), src(ids.FRAGMENT_SHADER))); }
    return active.get(p);
  };
  let n = 1, made = 0, fbCalls = 0, cur = [];
  const frames = [cur];
  // a number under 1e-9 in size is written as 0: three's matrices hold cancellation noise where the value is 0 (an
  // element of directionalShadowMatrix is 9e-18 on arm64 and 5e-18 on x86_64, since V8's Math.sin, cos, pow give
  // last-bit different answers on the two CPUs), noise that rounding to float32 keeps; GL sees no difference there
  const num = x => (typeof x === 'number' && Math.abs(x) < 1e-9 ? 0 : x);
  const arg = a => (a && typeof a === 'object' ? ('__gl' in a ? a.__gl : ArrayBuffer.isView(a) ? Array.from(a, num) : Array.isArray(a) ? a.map(arg) : '[object]') : num(a));
  const rec = (k, a, f) => { cur.push([k, ...a.map(arg)]); return f(); };
  const fns = {};
  const gl = new Proxy({}, {
    get(T, k) {
      if (Object.prototype.hasOwnProperty.call(T, k)) return T[k];
      if (typeof k !== 'string') return undefined;
      if (k === 'canvas') return canvas;
      if (k === 'drawingBufferWidth') return canvas.width;
      if (k === 'drawingBufferHeight') return canvas.height;
      if (/^[A-Z0-9_]+$/.test(k)) return (ids[k] ??= 20000 + n++);
      return (fns[k] ??= (...a) => rec(k, a, () => {
        if (k.startsWith('create')) { const o = { __gl: `${k.slice(6)}#${++made}` }; if (k === 'createShader') shaders.set(o, { kind: a[0], src: '' }); return o; }
        if (k === 'shaderSource') { shaders.get(a[0]).src = a[1]; return undefined; }
        if (k === 'attachShader') { attached.set(a[0], [...(attached.get(a[0]) || []), a[1]]); return undefined; }
        if (k === 'getProgramParameter' && a[1] === ids.ACTIVE_UNIFORMS) return activeFor(a[0]).uniforms.length;
        if (k === 'getProgramParameter' && a[1] === ids.ACTIVE_ATTRIBUTES) return activeFor(a[0]).attributes.length;
        if (k === 'getActiveUniform') return activeFor(a[0]).uniforms[a[1]] || null;
        if (k === 'getActiveAttrib') return activeFor(a[0]).attributes[a[1]] || null;
        if (k === 'getUniformLocation') return { __gl: `Location(${a[0].__gl} ${a[1]})` };
        if (k === 'getAttribLocation') {   // as GL places them: a matN takes N slots (instanceMatrix 4), the next one after it
          const at = activeFor(a[0]).attributes, i = at.findIndex(x => x.name === a[1]);
          return i < 0 ? -1 : at.slice(0, i).reduce((n, x) => n + (SLOTS[x.type] || 1), 0);
        }
        if (k === 'getParameter') { const name = Object.keys(ids).find(x => ids[x] === a[0]); return name in P ? P[name] : 0; }
        if (k === 'getContextAttributes') return { alpha: false, antialias: false, depth: true, stencil: false, premultipliedAlpha: true };
        if (k === 'getShaderPrecisionFormat') return { precision: 23, rangeMin: 127, rangeMax: 127 };
        if (k === 'getSupportedExtensions') return ['EXT_color_buffer_float'];
        if (k === 'getExtension') return ['EXT_color_buffer_float', 'OES_texture_float_linear', 'EXT_color_buffer_half_float'].includes(a[0]) ? {} : null;
        if (k === 'getShaderParameter' || k === 'getProgramParameter') return true;
        if (k === 'checkFramebufferStatus') return fbStatus(fbCalls++);
        if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return '';
        if (k === 'getError') return 0;
        if (k === 'isContextLost') return false;
        return undefined;
      }));
    },
  });
  return { gl, frames, next() { cur = []; frames.push(cur); } };
}

// the scenes, each with its frame's inputs and its triggers (beats at 120 bpm, 60 fps, a kick on every beat)
const SCENES = [
  { short: 'cake42', mod: S42, ctl: { beatGain: 1, orbit: 0.5, spread: 0.5, colour: 0, intensity: 1 }, presses: [1, 2] },
  { short: 'shifter43', mod: S43, ctl: { beatGain: 1, pace: 0.5, relief: 0.5, colour: 0, grain: 0.5, shine: 0.5, camera: 0.5, holes: 1, drops: 0.5 }, presses: [1, 2, 3] },
  { short: 'traveller46', mod: S46, ctl: { beatGain: 1 }, presses: [1, 2, 3] },
  { short: 'tiger47', mod: S47, ctl: { beatGain: 1, density: 0.5, wind: 0.5, rain: 0.5, eyes: 0.5, tiger: 0.5 }, presses: [1, 2, 3] },
  // 44 first recorded on the camera kit (#625) at 12ea643, before ?rider=glb (#609 stage 3); recorded again at f5a63a0
  // (the default and the fallback the same hashes), now with the Blender rider too, before 44 moved onto the kit (#554)
  { short: 'skate44', mod: S44, ctl: { beat: 0.5, glide: 0.5, camera: 0.5, surface: 0.5, colour: 0.5 }, presses: [1, 2], glb: true },
];
function frameAt(sc, f, ctl) {
  const t = f / 60, beats = f / 30, prev = (f - 1) / 30;
  const k = f > 0 && Math.floor(beats) > Math.floor(prev) ? [0] : [], h = f > 0 && Math.floor(beats + 0.5) > Math.floor(prev + 0.5) ? [0] : [];
  sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: k, hats: h, beatWeight: 1, energy: { kick: 0.4 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }, controls: ctl });
}
// 44's badger.glb as GLTFLoader gives it in node: the file with its images, textures and samplers left out (node has no
// image decoder), everything else as the browser gets it: the same as skate44.test.mjs's parseRiderGltf
async function riderGltf() {
  const { GLTFLoader } = await import('../../../experiments/vendor/GLTFLoader.js');
  const b = fs.readFileSync(new URL('../../../experiments/assets/44/badger.glb', import.meta.url)), jl = b.readUInt32LE(12), J = JSON.parse(b.toString('utf8', 20, 20 + jl));
  delete J.images; delete J.textures; delete J.samplers;
  for (const m of J.materials) { const p = m.pbrMetallicRoughness || {}; delete p.baseColorTexture; delete p.metallicRoughnessTexture; delete m.normalTexture; delete m.occlusionTexture; delete m.emissiveTexture; }
  let js = Buffer.from(JSON.stringify(J)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
  const out = Buffer.concat([Buffer.alloc(20), js, b.subarray(20 + jl)]);
  out.write('glTF', 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8); out.writeUInt32LE(js.length, 12); out.write('JSON', 16);
  return new Promise((r, j) => new GLTFLoader().parse(out.buffer.slice(out.byteOffset, out.byteOffset + out.length), '', r, j));
}
async function runCase(S, { fbStatus, frames: N = 150, glb = false } = {}) {
  const R = recGL([960, 540], { fbStatus }), parts = {};
  const sc = glb ? S.mod.createScene({ loadGlb: riderGltf }) : S.mod.createScene();
  await quiet(async () => {
    sc.init(R.gl, { width: 960, height: 540, seed: 1, ...(glb ? { rider: 'glb' } : {}) });
    // the compile's answer (42 and 47) before the first frame, so no frame is drawn while it is pending: the record then
    // does not depend on how long the wait took (44's rider-glb: the file loaded, compiled and warmed)
    for (let i = 0; i < 80 && sc.qa.compiled === false; i++) await tick();
    if (glb) { const m = sc.qa.model; parts.model = m && { kind: m.kind, state: m.state, error: m.error }; }
    parts.compiled = sc.qa.compiled ?? null;
    let f = 0;
    const go = n => { for (const end = f + n; f < end; f++) { R.next(); frameAt(sc, f, S.ctl); } };
    go(30);
    for (const p of S.presses) { R.next(); parts[`press${p}`] = sc.press(p, 0, 1000 * f / 60); go(20); }
    R.next(); sc.resize(1280, 720); go(N - 30 - 20 * S.presses.length);
    R.next(); parts.scale = sc.setRenderScale(1); go(10);
    parts.view = sc.qa.view; parts.metrics = sc.qa.metrics; parts.glLive = sc.qa.glLive;
    // 44's rider-glb: the model's load and ready times are real ms, so not in the record (its kind, state and error are)
    if (parts.metrics.model) { const { loadMs, readyMs, ...m } = parts.metrics.model; parts.metrics = { ...parts.metrics, model: m }; }
    R.next(); sc.dispose();
    parts.leftAtDispose = sc.qa.leftAtDispose ?? null; parts.glLiveAfter = sc.qa.glLive;
  });
  return { frames: R.frames, parts };
}

for (const S of SCENES) {
  test(`frozen ${S.short}: three's GL calls the same as the record, call for call (default run, 8-bit fallback)`, async () => {
    const record = frozen(S.short);
    const a = await runCase(S);
    record.check('default', a.frames, a.parts);
    // the first framebuffer checked is reported incomplete: the half-float target falls back to 8 bits
    const b = await runCase(S, { fbStatus: i => (i === 0 ? 0 : 36053), frames: 60 });
    record.check('fallback-8bit', b.frames, b.parts);
    if (S.glb) {
      const c = await runCase(S, { glb: true });
      assert.equal(c.parts.model && c.parts.model.state, 'ready', 'the Blender rider loaded, not the stand-in');
      record.check('rider-glb', c.frames, c.parts);
    }
    record.finish(`${S.short} on three r187 in node, a recording stand-in context: frozen-three.test.mjs`);
  });
}
