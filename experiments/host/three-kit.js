// experiments/host/three-kit.js: the house kit for a three.js scene on the host's context (#554,
// docs/CELLULAR_VIZ_BRIEF_CATCH_UP.md, package C; .claude/skills/webgl-scene/SKILL.md, section 1a). Taken out of
// 42-cake-three.mjs as it was, with what 43, 46 and 47 had copied of it; a scene that uses it draws exactly what it drew
// before (qa/runner/test/frozen-three.test.mjs holds every GL call):
//   trackGL          the tracker that frees what renderer.dispose() leaves on the context
//   targetComplete   a render target's framebuffers checked for completeness (three never checks)
//   floatTargets / makeTargets   half-float targets when the context can draw into them, else 8 bits; null when even
//                    8 bits is incomplete (the scene fails into the panic path, not a black frame)
//   fullScreenQuad / finalPass, FINAL_VS, HASH12, DITHER   the final pass's quad and its shared GLSL
//   compileGuard     a compileAsync answer that arrives after a dispose or a new init is dropped
//   applyCamera      a camera's eye, look, up and field of view put onto three's PerspectiveCamera, the view widened
//                    on a tall window (44's; the maths of the camera itself is camera-kit.js, #622)
// three.js r187, vendored flat in experiments/vendor/ (the scene skill, section 1a).
import { Scene, OrthographicCamera, Mesh, PlaneGeometry, ShaderMaterial, HalfFloatType, UnsignedByteType } from '../vendor/three.module.js';

// Every GL object three makes on the host's context, so dispose can free them all: renderer.dispose() leaves WebGLState's
// four empty textures, its three scratch framebuffers and the shaders of programs that were compiled but never drawn
// with (found by the node test's stand-in context). The create/delete methods are shadowed on this context instance
// only while the scene lives (objects are made rarely, so it costs nothing per frame) and restored in release().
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

// a target checked for completeness once three has made it (three never asks): every framebuffer it has, the
// multisampled one it draws into and the one it resolves into (a target with no samples has the second only). three
// keeps one per mip level for a mipmapped target and [face][level] for a cube one (a PMREM's), hence flat(2), as 43's
export function targetComplete(renderer, gl, t) {
  renderer.setRenderTarget(t);
  const p = renderer.properties.get(t), fbs = [p.__webglMultisampledFramebuffer, p.__webglFramebuffer].flat(2).filter(Boolean);
  const ok = fbs.length > 0 && fbs.every(f => {   // none made is a failure too, not a pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  });
  renderer.setRenderTarget(null); renderer.resetState();   // three's idea of the bound framebuffer is stale after the binds above
  return ok;
}

// whether the context can draw into float targets (ask once at init; makeTargets may then fall back)
export const floatTargets = gl => !!gl.getExtension('EXT_color_buffer_float');

// a scene's targets, half float when `float` and every one is complete, else 8 bits (the final pass dithers).
// make(type) makes them (three's HalfFloatType or UnsignedByteType) and returns the list to check, in order; free() frees
// what the last make made. -> the type that held: { float }, or null when even the 8-bit ones are incomplete, or when
// make made none (an empty list is a failure, as a target with no framebuffer is: the scene then fails into the panic
// path, not a black frame).
export function makeTargets(renderer, gl, float, make, free) {
  for (;;) {
    const list = make(float ? HalfFloatType : UnsignedByteType);
    if (list.length > 0 && list.every(t => targetComplete(renderer, gl, t))) return { float };
    free();
    if (!float) return null;
    float = false;
  }
}

// the final pass: a full-screen quad of its own scene. FINAL_VS gives the fragment shader vUv; HASH12 and DITHER are the
// ±0.5/255 dither every final pass adds before it writes 8 bits (uFrame moves the pattern each frame)
export const FINAL_VS = `varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
// Dave Hoskins' hash (no sin: the same on every GPU)
export const HASH12 = 'float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }';
export const DITHER = '(hash12(gl_FragCoord.xy + fract(uFrame * 0.618) * 97.0) - 0.5) / 255.0';
// a quad over the whole target, in its own scene, for the material given (a scene may swap the quad's material per pass)
export function fullScreenQuad(material) {
  const scene = new Scene(), camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1), geometry = new PlaneGeometry(2, 2), quad = new Mesh(geometry, material);
  quad.frustumCulled = false; scene.add(quad);
  return { scene, camera, geometry, quad };
}
// the final pass's material (no depth test or write) on its quad; the scene disposes material and geometry with its own
export function finalPass({ fragmentShader, uniforms, vertexShader = FINAL_VS }) {
  const material = new ShaderMaterial({ vertexShader, fragmentShader, depthTest: false, depthWrite: false, uniforms });
  return { material, ...fullScreenQuad(material) };
}

// The guard on a late compile: compileAsync answers after the frame that asked, and a dispose or a new init may come
// first. init takes a generation (next), dispose and a failed init move it on (drop), and settle passes the answer on
// only while its generation is the current one and alive() (the renderer is still there). current(my): whether my is
// still the current one, for a start of several steps that checks at each (44's ?rider=glb: load, compile, warm).
export function compileGuard() {
  let generation = 0;
  return {
    next: () => ++generation,
    drop() { generation++; },
    current: my => my === generation,
    settle(promise, my, alive, onReady, onFail) {
      return promise.then(() => { if (my === generation && alive()) onReady(); }, e => { if (my === generation && alive()) onFail(String(e && e.message || e)); });
    },
  };
}

// A camera (camera-kit.js's eye, look, up, fov in degrees: the vertical view on a wide window) put onto three's
// PerspectiveCamera C. On a tall window (aspect under 1) the vertical view widens by 1 / aspect, up to twice, so the
// narrower width keeps what a wide window shows (44 did it; the others skipped the tall case). C.aspect is the scene's
// to set on a resize
export function applyCamera(C, { eye, look, up, fov }) {
  C.position.set(...eye); C.up.set(...up); C.lookAt(eye[0] + look[0], eye[1] + look[1], eye[2] + look[2]);
  C.fov = fov * (C.aspect < 1 ? Math.min(2, 1 / C.aspect) : 1); C.updateProjectionMatrix(); C.updateMatrixWorld();
}
