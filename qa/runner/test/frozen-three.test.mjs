// Frozen records of the three.js scenes' GL calls (#554, docs/CELLULAR_VIZ_BRIEF_CATCH_UP.md, package C): 42 Cake Three,
// 46 Traveller Video and 47 Tiger in the Leaves, run in node by three r187 against a recording stand-in WebGL2 context.
// Every call three and the scene make on the context, with its arguments (the shaders' source text, every uniform and
// buffer upload, every bind, clear and draw), hashed per frame by frozen-lib.mjs. Recorded on main before the scenes
// moved onto experiments/host/three-kit.js (42 and 46 at 2c1960f; 47 at 5e39d86, after #600 compiled its scene for its
// own target): the move must not change one call.
//
// Cases per scene: the default run (init at 960x540, the compile, 150 frames with the triggers pressed, a resize, the
// render scale to 1, dispose), and the 8-bit fallback (the first half-float framebuffer reported incomplete).
// What the record cannot see: the pixels the GPU makes of these calls (the stills, compared in the pull request).
//
// Regenerating (a decision that the scene's GL calls changed on purpose; say so in the pull request):
//   FROZEN_RECORD=cake42 node --test qa/runner/test/frozen-three.test.mjs      (likewise traveller46, tiger47)
import test from 'node:test';
import { frozen } from './frozen-lib.mjs';
import * as S42 from '../../../experiments/42-cake-three.mjs';
import * as S46 from '../../../experiments/46-traveller-video.mjs';
import * as S47 from '../../../experiments/47-tiger-leaves.mjs';

const tick = () => new Promise(r => setTimeout(r, 15));
const quiet = async f => { const w = console.warn, l = console.log; console.warn = () => {}; console.log = () => {}; try { return await f(); } finally { console.warn = w; console.log = l; } };

// a recording stand-in WebGL2 context, as cake42.test.mjs's, that also writes down every call: GL objects by their kind
// and a number in the order made, typed arrays as plain arrays (frozen-lib rounds the numbers to float32)
function recGL(size, { fbStatus = () => 36053 } = {}) {
  const canvas = { width: size[0], height: size[1], style: {}, addEventListener() {}, removeEventListener() {} };
  const P = { VERSION: 'WebGL 2.0 (stand-in)', SHADING_LANGUAGE_VERSION: 'WebGL GLSL ES 3.00', MAX_TEXTURE_IMAGE_UNITS: 16, MAX_VERTEX_TEXTURE_IMAGE_UNITS: 16,
    MAX_TEXTURE_SIZE: 8192, MAX_CUBE_MAP_TEXTURE_SIZE: 8192, MAX_VERTEX_ATTRIBS: 16, MAX_VERTEX_UNIFORM_VECTORS: 1024, MAX_VARYING_VECTORS: 30,
    MAX_FRAGMENT_UNIFORM_VECTORS: 1024, MAX_SAMPLES: 4, MAX_COMBINED_TEXTURE_IMAGE_UNITS: 32, SCISSOR_BOX: [0, 0, ...size], VIEWPORT: [0, 0, ...size],
    MAX_3D_TEXTURE_SIZE: 2048, MAX_ARRAY_TEXTURE_LAYERS: 2048 };
  const ids = { FRAMEBUFFER_COMPLETE: 36053, COMPILE_STATUS: 35713, LINK_STATUS: 35714, ACTIVE_UNIFORMS: 35718, TEXTURE0: 33984 };
  let n = 1, made = 0, fbCalls = 0, cur = [];
  const frames = [cur];
  const arg = a => (a && typeof a === 'object' ? ('__gl' in a ? a.__gl : ArrayBuffer.isView(a) ? Array.from(a) : Array.isArray(a) ? a.map(arg) : '[object]') : a);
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
        if (k.startsWith('create')) return { __gl: `${k.slice(6)}#${++made}` };
        if (k === 'getParameter') { const name = Object.keys(ids).find(x => ids[x] === a[0]); return name in P ? P[name] : 0; }
        if (k === 'getContextAttributes') return { alpha: false, antialias: false, depth: true, stencil: false, premultipliedAlpha: true };
        if (k === 'getShaderPrecisionFormat') return { precision: 23, rangeMin: 127, rangeMax: 127 };
        if (k === 'getSupportedExtensions') return ['EXT_color_buffer_float'];
        if (k === 'getExtension') return ['EXT_color_buffer_float', 'OES_texture_float_linear', 'EXT_color_buffer_half_float'].includes(a[0]) ? {} : null;
        if (k === 'getShaderParameter' || k === 'getProgramParameter') return !(a[1] === ids.ACTIVE_UNIFORMS || a[1] === ids.ACTIVE_ATTRIBUTES);
        if (k === 'checkFramebufferStatus') return fbStatus(fbCalls++);
        if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return '';
        if (k === 'getError') return 0;
        if (k === 'isContextLost') return false;
        if (k === 'getActiveUniform' || k === 'getActiveAttrib') return null;
        return undefined;
      }));
    },
  });
  return { gl, frames, next() { cur = []; frames.push(cur); } };
}

// the scenes, each with its frame's inputs and its triggers (beats at 120 bpm, 60 fps, a kick on every beat)
const SCENES = [
  { short: 'cake42', mod: S42, ctl: { beatGain: 1, orbit: 0.5, spread: 0.5, colour: 0, intensity: 1 }, presses: [1, 2] },
  { short: 'traveller46', mod: S46, ctl: { beatGain: 1 }, presses: [1, 2, 3] },
  { short: 'tiger47', mod: S47, ctl: { beatGain: 1, density: 0.5, wind: 0.5, rain: 0.5, eyes: 0.5, tiger: 0.5 }, presses: [1, 2, 3] },
];
function frameAt(sc, f, ctl) {
  const t = f / 60, beats = f / 30, prev = (f - 1) / 30;
  const k = f > 0 && Math.floor(beats) > Math.floor(prev) ? [0] : [], h = f > 0 && Math.floor(beats + 0.5) > Math.floor(prev + 0.5) ? [0] : [];
  sc.frame({ t, beats, bpb: 4, bpm: 120, now: t * 1000, kicks: k, hats: h, beatWeight: 1, energy: { kick: 0.4 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }, controls: ctl });
}
async function runCase(S, { fbStatus, frames: N = 150 } = {}) {
  const R = recGL([960, 540], { fbStatus }), sc = S.mod.createScene(), parts = {};
  await quiet(async () => {
    sc.init(R.gl, { width: 960, height: 540, seed: 1 });
    // the compile's answer (42 and 47) before the first frame, so no frame is drawn while it is pending: the record then
    // does not depend on how long the wait took
    for (let i = 0; i < 40 && sc.qa.compiled === false; i++) await tick();
    parts.compiled = sc.qa.compiled ?? null;
    let f = 0;
    const go = n => { for (const end = f + n; f < end; f++) { R.next(); frameAt(sc, f, S.ctl); } };
    go(30);
    for (const p of S.presses) { R.next(); parts[`press${p}`] = sc.press(p, 0, 1000 * f / 60); go(20); }
    R.next(); sc.resize(1280, 720); go(N - 30 - 20 * S.presses.length);
    R.next(); parts.scale = sc.setRenderScale(1); go(10);
    parts.view = sc.qa.view; parts.metrics = sc.qa.metrics; parts.glLive = sc.qa.glLive;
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
    record.finish(`${S.short} on three r187 in node, a recording stand-in context: frozen-three.test.mjs`);
  });
}
