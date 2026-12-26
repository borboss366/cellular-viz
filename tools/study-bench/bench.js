// tools/study-bench/bench.js: draws one GLSL study as the scene host would, and measures it (#616, stage 2).
// The stage is a 1920x1080 canvas at dpr 1; the study draws into a target at the host's render scale (0.5: 960x540,
// experiments/host/options.js), which is scaled up to the canvas (linear), as the hosted scenes do. Time is unbounded
// seconds since the run began; a study that has uLoop gets 0 (continuous time, its own header), every other uniform
// keeps GL's zero. The study's text comes from the runner (run.mjs reads it from the clone); nothing of it is here.
//
//   window.bench.run(src, { seconds = 60, timing: [1, 11], sampleFrom = 12, sampleEvery = 2 })
//     -> { compiled, log, compileMs, uniforms, renderer, frame: { method, ms[] }, raf[], samples[], stills[], pops[], repeat }
//     or, when the context is lost on the way, what it had and lost: '<phase>' (compile, run, stills, pops, repeat); nothing
//     read back after a loss is kept, since a lost context reads back zeros.
// Frame time: EXT_disjoint_timer_query_webgl2 around the draw and the upscale (disjoint frames dropped) where the
// context has it; otherwise the wall time from the draw to a 1-pixel readPixels after it ("sync", an upper bound).
import { STAGE, RENDER_SCALE, STILL_TIMES, POP_BOUNDARIES, POP_CONTROL, STEP, REPEAT_AT, REPEAT_LAGS, popTimes, popAt, repeatOf, brightness, meanAbsDiff } from './bench-lib.mjs';

const VS = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

const canvas = document.getElementById('c');
canvas.width = STAGE.width; canvas.height = STAGE.height;
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false });
const W = Math.round(STAGE.width * RENDER_SCALE), H = Math.round(STAGE.height * RENDER_SCALE);
let lostEvent = false;
canvas.addEventListener('webglcontextlost', e => { lostEvent = true; e.preventDefault(); });
const isLost = () => lostEvent || !gl || gl.isContextLost();

function renderer() {
  if (!gl) return null;
  const d = gl.getExtension('WEBGL_debug_renderer_info');
  return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
}

function compile(src) {
  const t0 = performance.now();
  const sh = (type, s) => { const o = gl.createShader(type); gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, src);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
  const linked = gl.getProgramParameter(prog, gl.LINK_STATUS);   // waits for the driver
  const compileMs = performance.now() - t0;
  const log = [gl.getShaderInfoLog(fs), gl.getProgramInfoLog(prog)].map(s => (s || '').trim()).filter(Boolean).join('\n');
  gl.deleteShader(vs); gl.deleteShader(fs);
  // a context lost while compiling (a GPU-process crash) answers LINK_STATUS and the logs with null: that is a lost
  // context, not a study that does not compile
  if (isLost()) return { ok: false, lost: true, log, compileMs };
  if (!linked) { gl.deleteProgram(prog); return { ok: false, log: log || 'link failed with no message', compileMs }; }
  return { ok: true, prog, log, compileMs };
}

function target() {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W, H);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fb };
}

async function run(src, { seconds = 60, timing = [1, 11], sampleFrom = 12, sampleEvery = 2 } = {}) {
  const out = { renderer: renderer(), stage: STAGE, render: { width: W, height: H, scale: RENDER_SCALE } };
  if (!gl) return { ...out, compiled: false, log: 'no WebGL2' };
  const c = compile(src);
  Object.assign(out, { compiled: c.ok, log: c.log, compileMs: c.compileMs });
  if (c.lost) out.lost = 'compile';
  if (!c.ok) return out;
  const prog = c.prog, U = {};
  out.uniforms = [];
  for (let i = 0, n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i < n; i++) {
    const u = gl.getActiveUniform(prog, i); out.uniforms.push(u.name); U[u.name] = { at: gl.getUniformLocation(prog, u.name), type: u.type };
  }
  // set a uniform by the type the study declared (a float uLoop given uniform1i is GL_INVALID_OPERATION, and nothing
  // set); a uniform of a type the bench does not set is left at GL's zero, and said so in out.unset
  out.unset = [];
  const set = (name, ...v) => {
    const u = U[name]; if (!u) return;
    const f = { [gl.FLOAT]: 'uniform1f', [gl.FLOAT_VEC2]: 'uniform2f', [gl.FLOAT_VEC3]: 'uniform3f', [gl.INT]: 'uniform1i', [gl.BOOL]: 'uniform1i', [gl.INT_VEC2]: 'uniform2i' }[u.type];
    const n = { uniform1f: 1, uniform2f: 2, uniform3f: 3, uniform1i: 1, uniform2i: 2 }[f];
    if (!f) { if (!out.unset.includes(name)) out.unset.push(name); return; }
    const args = [...v, 1, 1, 1].slice(0, n);
    gl[f](u.at, ...(f.endsWith('i') ? args.map(Math.round) : args));
  };
  const { fb } = target();
  gl.useProgram(prog);
  set('uResolution', W, H);
  set('uLoop', 0);
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);

  const draw = t => {
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fb); gl.viewport(0, 0, W, H);
    set('uTime', t);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, STAGE.width, STAGE.height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  };
  const full = new Uint8Array(STAGE.width * STAGE.height * 4), one = new Uint8Array(4);
  const readCanvas = () => { gl.readPixels(0, 0, STAGE.width, STAGE.height, gl.RGBA, gl.UNSIGNED_BYTE, full); return full; };

  // ---- the run: unbounded time for `seconds` of rAF frames ----
  const tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  out.frame = { method: tq ? 'GPU timer' : 'sync (draw to readPixels, an upper bound)', ms: [], disjoint: 0 };
  out.raf = []; out.samples = [];
  const pending = [];
  const poll = () => {
    while (pending.length && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = pending.shift();
      if (gl.getParameter(tq.GPU_DISJOINT_EXT)) out.frame.disjoint++;
      else out.frame.ms.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(q);
    }
  };
  let nextSample = sampleFrom, last = null;
  await new Promise(resolve => {
    const t0 = performance.now();
    const frame = now => {
      const t = (now - t0) / 1000;
      if (last !== null && t >= timing[0] && t < timing[1]) out.raf.push(now - last);
      last = now;
      const timed = t >= timing[0] && t < timing[1];
      if (timed && tq) { const q = gl.createQuery(); gl.beginQuery(tq.TIME_ELAPSED_EXT, q); draw(t); gl.endQuery(tq.TIME_ELAPSED_EXT); pending.push(q); }
      else if (timed) { const s = performance.now(); draw(t); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one); out.frame.ms.push(performance.now() - s); }
      else draw(t);
      if (tq) poll();
      // checked before the sample's readback, so no zeroed frame from a lost context is kept
      if (isLost()) { out.ranFor = t; out.lost = 'run'; resolve(); return; }
      if (t >= nextSample && t < seconds) {
        const b = brightness(readCanvas(), 2);
        if (isLost()) { out.ranFor = t; out.lost = 'run'; resolve(); return; }   // lost during the readback itself
        out.samples.push({ t: +t.toFixed(2), ...b }); nextSample += sampleEvery;
      }
      if (t >= seconds) { out.ranFor = t; resolve(); return; }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  if (out.lost) return out;
  if (tq) { gl.finish(); poll(); for (const q of pending) gl.deleteQuery(q); }
  // a phase's readbacks are kept only when the context is still there after it
  const lostIn = phase => { if (!isLost()) return false; out.lost = phase; return true; };

  // ---- stills at exact times: the study is a pure function of uTime ----
  out.stills = STILL_TIMES.map(t => {
    draw(t);
    const b = brightness(readCanvas(), 1);
    return { t, ...b, jpeg: canvas.toDataURL('image/jpeg', 0.88) };
  });
  if (lostIn('stills')) { delete out.stills; return out; }
  // ---- the pop at a boundary, and a control between two ----
  out.pops = [...POP_BOUNDARIES, POP_CONTROL].map(B => {
    const frames = popTimes(B).map(t => { draw(t); return readCanvas().slice(); });
    const diffs = frames.slice(1).map((f, i) => meanAbsDiff(frames[i], f, 2));
    return { B, diffs, ...popAt(diffs) };
  });
  if (lostIn('pops')) { delete out.pops; return out; }
  // ---- does it run on, or repeat every 3 s? ----
  const at = t => { draw(t); return readCanvas().slice(); };
  const ref = at(REPEAT_AT);
  out.repeat = repeatOf(REPEAT_LAGS.map(lag => ({ lag, diff: meanAbsDiff(ref, at(REPEAT_AT + lag), 2) })), meanAbsDiff(ref, at(REPEAT_AT + STEP), 2));
  if (lostIn('repeat')) { delete out.repeat; return out; }
  gl.deleteProgram(prog);
  return out;
}

window.bench = { run, renderer, ready: !!gl };
