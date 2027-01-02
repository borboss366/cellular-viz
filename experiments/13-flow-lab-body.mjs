// 13 - Flow Lab's dancer: the shape the host hands over (silhouette(shape), host/skeletons.js) as coloured smoke in the
// fluid. draw(): the shape's rim lays dye, which the flow tears off as wisps. light(), over the finished picture: the fluid
// inside the shape is dimmed and its outline glows, a little more on a kick, so the body reads in any fluid. Made only when a shape first arrives: without a dancer there is
// no program, no texture and no draw. Plain ASCII only.
//   createBody(gl, fluid) -> { set(shape, now), draw(dt, now, palette), light(now, palette, kick) }
import { HEAD } from './13-flow-lab-shaders.mjs';

// FILL, RIM: dye inside and on the edge; RATE: per second, how fast the shape takes its colour; DIM: how much of the
// fluid's light the inside loses; GLOW, KICK: the outline's light, and what a kick adds; EASE: a cell's step
// towards a new picture (steadies a flickering edge); GONE: s without a shape before it fades; TURN: s a colour stays
export const BODY = { FILL: 0.04, RIM: 0.9, RATE: 4, DIM: 0.75, GLOW: 0.75, KICK: 0.25, EASE: 0.6, GONE: 0.15, TURN: 6 };
const SHAPE = HEAD + `
uniform sampler2D uShape; uniform vec4 uBox; uniform vec3 uA, uB; uniform float uK;
float at(vec2 p) { vec2 q = (p - uBox.xy) / (uBox.zw - uBox.xy); vec2 i = step(vec2(0.0), q) * step(q, vec2(1.0)); return texture(uShape, q).r * i.x * i.y; }
float soft(vec2 p, float r) {   // a round blur, so the cells do not show
  float s = 2.0 * at(p), n = 2.0;
  for (int i = 0; i < 12; i++) { float a = 2.3999632 * float(i), d = r * sqrt((float(i) + 0.5) / 12.0); s += at(p + d * vec2(cos(a) / uAspect, sin(a))); n += 1.0; }
  return s / n;
}`;
const FS = SHAPE + `
uniform sampler2D uTarget; uniform float uFill, uRim;
void main() {
  vec3 d = texture(uTarget, vUv).xyz;
  vec2 p = vec2(vUv.x, 1.0 - vUv.y);
  float m = smoothstep(0.3, 0.7, soft(p, 0.012)), deep = soft(p, 0.035);
  float rim = m * (1.0 - smoothstep(0.55, 0.95, deep));
  vec3 c = mix(uB, uA, clamp(1.3 - 1.3 * p.y, 0.0, 1.0)) * (uFill + uRim * rim);
  o = vec4(mix(d, c, m * uK), 1.0);
}`;
// blended as colour + picture x alpha
const LIGHT_FS = SHAPE + `
uniform float uGlow, uDim;
void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y);
  float near = soft(p, 0.014), wide = soft(p, 0.05), m = smoothstep(0.42, 0.58, near);
  float line = exp(-pow((near - 0.5) / 0.2, 2.0)), halo = wide * (1.0 - m) * 0.35;
  vec3 c = mix(uB, uA, clamp(1.3 - 1.3 * p.y, 0.0, 1.0));
  o = vec4((c * (line + halo) + 0.35 * line * line) * uGlow * uK, 1.0 - uDim * m * uK);
}`;

export function createBody(gl, fluid) {
  const prog = fluid.program(FS), lit = fluid.program(LIGHT_FS), F = fluid.F;
  let tex = null, w = 0, h = 0, cells = null, box = null, seen = -Infinity, dirty = false;
  function set(s, now) {
    if (!cells || s.w !== w || s.h !== h) { w = s.w; h = s.h; cells = new Uint8Array(w * h); if (tex) gl.deleteTexture(tex); tex = null; }
    const again = now - seen > 1000 * BODY.GONE ? 1 : BODY.EASE;
    for (let i = 0; i < cells.length; i++) cells[i] += Math.round(again * (s.cells[i] - cells[i]));
    box = s.box; seen = now; dirty = true;
  }
  function upload() {
    const made = !tex;
    if (made) tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (made) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, cells);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RED, gl.UNSIGNED_BYTE, cells);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    dirty = false;
  }
  const shown = now => (box ? 1 - Math.max(0, Math.min(1, (now - seen) / 1000 / BODY.GONE - 1)) : 0);
  function colour(now, palette, k) {   // the k-th colour now, turning slowly through the palette
    const u = now / 1000 / BODY.TURN, i = Math.floor(u), f = Math.max(0, Math.min(1, (u - i - 0.8) / 0.2)), n = palette.length;
    return palette[(i + k) % n].map((v, j) => v + f * (palette[(i + k + 1) % n][j] - v));
  }
  function light(now, palette, kick) {
    const on = shown(now);
    if (!(on > 0) || !tex) return;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.SRC_ALPHA);
    fluid.pass(lit, null, (un, t) => {
      t('uShape', { t: tex }); gl.uniform4fv(un.uBox, box); gl.uniform3fv(un.uA, colour(now, palette, 0)); gl.uniform3fv(un.uB, colour(now, palette, 1));
      gl.uniform1f(un.uK, on); gl.uniform1f(un.uDim, BODY.DIM); gl.uniform1f(un.uGlow, BODY.GLOW + BODY.KICK * Math.max(0, Math.min(1, kick || 0)));
    });
    gl.blendFunc(gl.ONE, gl.ZERO); gl.disable(gl.BLEND);
  }
  function draw(dt, now, palette) {
    const on = shown(now);
    if (!(on > 0)) return;
    if (dirty) upload();
    fluid.pass(prog, F.dye.b, (un, t) => {
      t('uTarget', F.dye.a); t('uShape', { t: tex }); gl.uniform4fv(un.uBox, box); gl.uniform3fv(un.uA, colour(now, palette, 0)); gl.uniform3fv(un.uB, colour(now, palette, 1));
      gl.uniform1f(un.uK, on * (1 - Math.exp(-BODY.RATE * dt))); gl.uniform1f(un.uFill, BODY.FILL); gl.uniform1f(un.uRim, BODY.RIM);
    });
    F.dye.swap();
  }
  return { set, draw, light };
}
