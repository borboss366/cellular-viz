// Flow Lab (13-flow-lab.html): the fluid engine. Moved out of the page (#526 stage 3,
// docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, "Rules for the engine"): the programs, the targets, allocate, pass, splat,
// the obstacles' mask, one step, the projection, the read-backs. No window, no document, no clock, no audio: it gets a
// `gl` and plain numbers. Obstacles come with every step as data; it never sees a recipe. The page gathers the recipe's
// forces, sources and obstacles into numbers, keeps every timing input (frame time, the pulses, the hits, the GPU
// timer), and reads this as window.FlowLabEngine. The GL calls are the page's, in the page's order.
import { FULL_VS, advectFS, PASSES } from './13-flow-lab-shaders.mjs';

// engine B alone (all the weight on the curl engine): its field is already divergence-free, so the step neither
// advects nor projects it, and the page reports 0 iterations
export const isPureCurl = curlEng => curlEng >= 0.999;

// The vorticity confinement's gain per step (curl * dt) has a ceiling, CONFINE_MAX. Confinement feeds on the vorticity
// it makes, and this grid's damping holds it only so far: past the ceiling a snare's curl burst blew the field up in
// 0.2 s (#569's ends: kh at all 1 asked 13 per step, mean speed 300 -> 40000). Splitting the step does not help (the
// growth is per sim-second, and the speed control stretches the burst's sim-seconds), so the gain is held per step.
// Every recipe's middle reaches at most 0.7 (plume at a snare) and every control's end alone at most 2.0 (plume's curl
// at its top at a snare), so they keep their own gain to the bit; only combinations past it are held at it.
export const CONFINE_MAX = 2;
export const confineGain = (curlK, dt) => (curlK * dt > CONFINE_MAX * (1 + 1e-9) ? CONFINE_MAX / dt : curlK);
// On a step the ceiling holds, and for the CONFINE_HOLD steps after it, the projection gets at least CONFINE_ITERS
// iterations (the user's rulings 2 and 2b, 23 Dec). The held gain leaves more divergence than the adaptive count
// (16) clears, and so does the burst's tail just under the ceiling (kh wild: rel 0.09 easing to 0.05 until the next
// snare at 16; a spike to 0.059 at each snare's onset at 32; at most 0.039 at 48). The middle and every control's end
// alone never reach the ceiling, so they keep the page's count.
export const CONFINE_ITERS = 48, CONFINE_HOLD = 30;

// opts.fail(msg): reports a shader, link or framebuffer failure and throws (the page's: __qa.errors and calm)
export function createFluid(gl, opts = {}) {
  const fail = opts.fail || (msg => { throw new Error(msg); });
  if (!gl.getExtension('EXT_color_buffer_float')) fail('This GPU cannot render to float textures.');
  gl.getExtension('OES_texture_float_linear');
  const shaders = [];   // every shader made, for dispose()
  function compile(type, src) { const sh = gl.createShader(type); shaders.push(sh); gl.shaderSource(sh, src); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) fail('Shader error:\n' + gl.getShaderInfoLog(sh)); return sh; }
  const vsShader = compile(gl.VERTEX_SHADER, FULL_VS);
  function program(fs) {
    const p = gl.createProgram(); gl.attachShader(p, vsShader); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) fail('Link error:\n' + gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const nm = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[nm] = gl.getUniformLocation(p, nm); }
    return { p, u };
  }
  const P = {
    mask: program(PASSES.mask),
    sources: program(PASSES.sources),
    splat: program(PASSES.splat),
    advect: program(advectFS(false)),
    forces: program(PASSES.forces),
    curl: program(PASSES.curl),
    vort: program(PASSES.vort),
    diffuse: program(PASSES.diffuse),
    divergence: program(PASSES.divergence),
    pressure: program(PASSES.pressure),
    gradient: program(PASSES.gradient),
    display: program(PASSES.display),
    clear: program(PASSES.clear),
  };
  const emptyVao = gl.createVertexArray();

  // 32-bit floats where they can be filtered: half floats flushed faint dye to zero and
  // rounded every step (part of the dye loss QA box measured).
  const F32 = !!gl.getExtension('OES_texture_float_linear');
  function target(w, h) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (F32) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) fail(`Framebuffer incomplete (${w}×${h})`);
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    return { t, fbo, w, h };
  }
  function maskTarget(w, h) {   // the baked obstacles: R8, nearest
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) fail(`Framebuffer incomplete (${w}×${h})`);
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    return { t, fbo, w, h };
  }
  const pair = (w, h) => { const p = { a: target(w, h), b: target(w, h), w, h }; p.swap = () => { [p.a, p.b] = [p.b, p.a]; }; return p; };
  const F = { simW: 0, simH: 0, dyeW: 0, dyeH: 0 };
  // the canvas's size as allocate() last saw it: the display pass (dst null) draws at it
  let canvasW = 0, canvasH = 0;
  function freeTargets() {
    for (const k of ['vel', 'dye', 'temp', 'pres']) if (F[k]) for (const t of [F[k].a, F[k].b]) { gl.deleteTexture(t.t); gl.deleteFramebuffer(t.fbo); }
    for (const k of ['div', 'curlT']) if (F[k]) { gl.deleteTexture(F[k].t); gl.deleteFramebuffer(F[k].fbo); }
    if (F.mask) { gl.deleteTexture(F.mask.t); gl.deleteFramebuffer(F.mask.fbo); }
  }
  // true when the targets were made anew (the page then forgets its dye mass reference)
  function allocate(width, height, res) {
    canvasW = width; canvasH = height;
    const asp = width / Math.max(1, height);
    const sh = Math.round(res), sw = Math.max(16, Math.round(sh * asp));
    const dh = Math.min(1080, Math.max(256, height)), dw = Math.max(16, Math.round(dh * asp));
    if (F.simW === sw && F.simH === sh && F.dyeW === dw && F.dyeH === dh) return false;
    freeTargets();
    Object.assign(F, { simW: sw, simH: sh, dyeW: dw, dyeH: dh, vel: pair(sw, sh), temp: pair(sw, sh), pres: pair(sw, sh), dye: pair(dw, dh), div: target(sw, sh), curlT: target(sw, sh), mask: maskTarget(sw, sh) });
    return true;
  }

  // one full-screen pass into `dst` (a target) with `prog`; set() fills the uniforms
  let obsU = new Float32Array(40), obsS = new Float32Array(40), obsN = 0;
  // the obstacle's radius in direction a: the JS twin of obsR() in HEAD_A (solidAt, the QA split, the wake probe)
  function obsRad(i, a) {
    const R = obsU[i * 4 + 2] * obsU[i * 4 + 3], [n, rot, amp, ph] = obsS.slice(i * 4, i * 4 + 4);
    if (n > 1.5 && n < 2.5) {   // a rock, as in obsR()
      const h = k => { const x = Math.sin(ph * 91.17 + k * 12.9898) * 43758.5453; return x - Math.floor(x); };
      const N = 9, dA = 2 * Math.PI / N, b = (((a - rot) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI), k = Math.min(Math.floor(b / dA), N - 1), t = b - k * dA;
      const r0 = 0.78 + 0.34 * h(k), r1 = 0.78 + 0.34 * h((k + 1) % N);
      const rf = r0 * r1 * Math.sin(dA) / (r0 * Math.sin(t) + r1 * Math.sin(dA - t));
      return R * rf * (1 + amp * (0.5 * Math.sin(13 * a + ph) + 0.3 * Math.sin(23 * a + 2 * ph) + 0.2 * Math.sin(37 * a + 3 * ph)));
    }
    if (n > 2.5) { const k = 2 * Math.PI / n, t = (((a - rot) % k) + k) % k - 0.5 * k; return R * (Math.cos(0.5 * k) / Math.cos(t) * 0.75 + Math.cos(0.5 * k) * 0.25); }
    if (n > 0.5) return R * (1 + amp * (0.55 * Math.sin(2 * a + ph) + 0.3 * Math.sin(3 * a + 2 * ph) + 0.15 * Math.sin(5 * a + 3 * ph)));
    return R;
  }
  function pass(prog, dst, set) {
    gl.useProgram(prog.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fbo : null);
    gl.viewport(0, 0, dst ? dst.w : canvasW, dst ? dst.h : canvasH);
    const u = prog.u;
    if (u.uTexel) gl.uniform2f(u.uTexel, 1 / F.simW, 1 / F.simH);
    if (u.uAspect) gl.uniform1f(u.uAspect, F.simW / F.simH);
    if (u.uObs) { gl.uniform4fv(u.uObs, obsU); gl.uniform1i(u.uObsN, obsN); if (u.uObsS) gl.uniform4fv(u.uObsS, obsS); }
    if (u.uSolidT && F.mask) { gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, F.mask.t); gl.uniform1i(u.uSolidT, 7); }
    let unit = 0;
    const tex = (name, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.uniform1i(u[name], unit); unit++; };
    set(u, tex);
    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function splat(field, x, y, value, radius) {
    pass(P.splat, field.b, (u, tex) => { tex('uTarget', field.a); gl.uniform2f(u.uPoint, x, y); gl.uniform3fv(u.uValue, value); gl.uniform1f(u.uRadius, radius); });
    field.swap();
  }

  // ---------- one simulation step ----------
  // inp, numbers and arrays the page gathered from the recipe and the music: dt, time, obstacles [{ x, y, r, w, sides,
  // rot, amp, phase }], walls [4], openRight, sources { S: [x, y, r², 0, …], C: [r, g, b, …] }, heats [{ x, y, amount,
  // r2 }], forces { wind, noiseScale, octaves, seed, buoy, kh, khU, inflowW, U, curlEng, curlSpeed, lock [4], lockS },
  // velDissipation, curl, viscosity, iters, omega, mixFade, dissipation, cool.
  // proj(iters, walls, openRight): the projection to run (the page passes its global `project`, which QA may wrap)
  let sinceHeld = Infinity;   // steps since the confinement's ceiling last held
  function step(inp, proj = (i, w, o) => project(i, w, o, inp.omega)) {
    const { dt, time, walls, openRight } = inp, f = inp.forces, obs = inp.obstacles;
    obsN = Math.min(10, obs.length); obsU = new Float32Array(40); obsS = new Float32Array(40);
    obs.slice(0, 10).forEach((o, i) => { obsU.set([o.x, o.y, o.r, o.w], i * 4); obsS.set([o.sides, o.rot, o.amp, o.phase], i * 4); });
    pass(P.mask, F.mask, () => {});   // the obstacles, once per step

    // sources (dye and heat); all dye in one pass
    const srcS = inp.sources.S, srcC = inp.sources.C;
    const nSrc = Math.min(24, srcS.length / 4);
    if (nSrc) {
      const S4 = new Float32Array(96), C3 = new Float32Array(72); S4.set(srcS.slice(0, 96)); C3.set(srcC.slice(0, 72));
      pass(P.sources, F.dye.b, (u, tex) => { tex('uTarget', F.dye.a); gl.uniform4fv(u.uS, S4); gl.uniform3fv(u.uC, C3); gl.uniform1i(u.uN, nSrc); });
      F.dye.swap();
    }
    for (const h of inp.heats) splat(F.temp, h.x, h.y, [h.amount, 0, 0], h.r2);

    // forces → advect velocity → vorticity confinement → diffusion → projection
    pass(P.forces, F.vel.b, (u, tex) => {
      tex('uVel', F.vel.a); tex('uTemp', F.temp.a);
      gl.uniform1f(u.uDt, dt); gl.uniform1f(u.uWind, f.wind); gl.uniform1f(u.uNoiseScale, f.noiseScale);
      gl.uniform1f(u.uOct, f.octaves); gl.uniform1f(u.uTime, time); gl.uniform1f(u.uSeed, f.seed);
      gl.uniform1f(u.uBuoy, f.buoy); gl.uniform1f(u.uKH, f.kh); gl.uniform1f(u.uKHU, f.khU);
      gl.uniform1f(u.uInflow, Math.min(1, f.inflowW)); gl.uniform1f(u.uU, f.U);
      gl.uniform1f(u.uCurlEng, Math.min(1, f.curlEng)); gl.uniform1f(u.uCurlSpeed, f.curlSpeed);
      gl.uniform4fv(u.uLock, f.lock); gl.uniform1f(u.uLockS, f.lockS);   // sin 2π f t with f = BPM/120
    });
    F.vel.swap();
    // engine B alone: the field is already exactly divergence-free and wall-tight, so it is not
    // advected or projected (that only bent it away from the curl field)
    const pureCurl = isPureCurl(f.curlEng);
    if (!pureCurl) {
      pass(P.advect, F.vel.b, (u, tex) => { tex('uVel', F.vel.a); tex('uSrc', F.vel.a); gl.uniform1f(u.uDt, dt); gl.uniform1f(u.uDiss, inp.velDissipation); gl.uniform1i(u.uIsVel, 1); gl.uniform4fv(u.uWalls, walls); });
      F.vel.swap();
    }
    const curlK = pureCurl ? 0 : confineGain(inp.curl, dt), held = curlK > 0 && curlK !== inp.curl;
    if (curlK > 0) {
      pass(P.curl, F.curlT, (u, tex) => tex('uVel', F.vel.a));
      pass(P.vort, F.vel.b, (u, tex) => { tex('uVel', F.vel.a); tex('uCurl', F.curlT); gl.uniform1f(u.uDt, dt); gl.uniform1f(u.uCurlK, curlK); });
      F.vel.swap();
    }
    if (inp.viscosity > 0) {
      const alpha = inp.viscosity * dt;   // ν in cells²/s
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, F.vel.a.fbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, F.div.fbo);
      gl.blitFramebuffer(0, 0, F.simW, F.simH, 0, 0, F.simW, F.simH, gl.COLOR_BUFFER_BIT, gl.NEAREST);   // b = u before diffusion
      for (let i = 0; i < 12; i++) { pass(P.diffuse, F.vel.b, (u, tex) => { tex('uX', F.vel.a); tex('uB', F.div); gl.uniform1f(u.uAlpha, alpha); }); F.vel.swap(); }
    }
    if (held) sinceHeld = 0; else if (sinceHeld <= CONFINE_HOLD) sinceHeld++;
    if (!pureCurl) proj(sinceHeld <= CONFINE_HOLD ? Math.max(inp.iters, CONFINE_ITERS) : inp.iters, walls, openRight);

    // dye and temperature ride on the projected velocity
    // the dye: with mixFade the pass whose fade grows on a grey mix (made the first time a recipe asks for it)
    const mixK = inp.mixFade > 0 ? inp.mixFade : 0, ADV = mixK ? (P.advectMix || (P.advectMix = program(advectFS(true)))) : P.advect;
    pass(ADV, F.dye.b, (u, tex) => { tex('uVel', F.vel.a); tex('uSrc', F.dye.a); gl.uniform1f(u.uDt, dt); gl.uniform1f(u.uDiss, inp.dissipation); gl.uniform1i(u.uIsVel, 0); gl.uniform4fv(u.uWalls, walls); if (mixK) gl.uniform1f(u.uMixFade, mixK); });
    F.dye.swap();
    pass(P.advect, F.temp.b, (u, tex) => { tex('uVel', F.vel.a); tex('uSrc', F.temp.a); gl.uniform1f(u.uDt, dt); gl.uniform1f(u.uDiss, inp.cool); gl.uniform1i(u.uIsVel, 0); gl.uniform4fv(u.uWalls, walls); });
    F.temp.swap();
  }
  function project(iters, walls, openRight, omega) {
    pass(P.divergence, F.div, (u, tex) => { tex('uVel', F.vel.a); gl.uniform4fv(u.uWalls, walls); });
    // warm start from the full previous pressure (it was scaled by 0.8)
    // red-black SOR: red cells from black neighbours, then black from the new red (ω ≈ 1.85);
    // far faster than Jacobi at the same pass count (QA box: Jacobi left 10–42 %)
    for (let i = 0; i < iters; i++) for (const parity of [0, 1]) {
      pass(P.pressure, F.pres.b, (u, tex) => { tex('uP', F.pres.a); tex('uDiv', F.div); gl.uniform1f(u.uOpenRight, openRight); gl.uniform1f(u.uParity, parity); gl.uniform1f(u.uOmega, omega); });
      F.pres.swap();
    }
    pass(P.gradient, F.vel.b, (u, tex) => { tex('uP', F.pres.a); tex('uVel', F.vel.a); gl.uniform4fv(u.uWalls, walls); });
    F.vel.swap();
  }

  // ---------- read-backs ----------
  function readTarget(t) {
    const out = new Float32Array(t.w * t.h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.readPixels(0, 0, t.w, t.h, gl.RGBA, gl.FLOAT, out);
    return out;
  }
  function solidAt(x, y) {   // uv
    for (let i = 0; i < obsN; i++) {
      const [ox, oy, , w] = obsU.slice(i * 4, i * 4 + 4), dx = (x - ox) * F.simW / F.simH, dy = y - oy;
      if (w > 0.02 && Math.hypot(dx, dy) < obsRad(i, Math.atan2(dy, dx))) return true;
    }
    return false;
  }
  // walls: the last step's (undefined before the first: closed); iters: the last step's count, reported back
  function divergenceRMS(walls, iters) {
    pass(P.divergence, F.div, (u, tex) => { tex('uVel', F.vel.a); gl.uniform4fv(u.uWalls, walls || [1, 1, 1, 1]); });
    const d = readTarget(F.div), v = readTarget(F.vel.a);
    // split as VIZ QA asked: next to an obstacle (within 4 cells), next to an open edge (inflow /
    // outflow, within 4 cells), and the rest of the fluid
    const acc = { all: [0, 0], far: [0, 0], obstacle: [0, 0], edge: [0, 0] };
    let sp = 0, n = 0;
    const open = walls && walls[0] < 0.5;
    const near = (x, y, k) => { for (const [dx, dy] of [[k, 0], [-k, 0], [0, k], [0, -k], [k, k], [-k, -k], [k, -k], [-k, k]]) if (solidAt(x + dx / F.simW, y + dy / F.simH)) return true; return false; };
    for (let j = 1; j < F.simH - 1; j++) for (let i = 1; i < F.simW - 1; i++) {
      const x = (i + 0.5) / F.simW, y = (j + 0.5) / F.simH;
      if (solidAt(x, y) || near(x, y, 1)) continue;
      if (open && i >= F.simW - 2) continue;   // the outflow ghost column
      const k = (j * F.simW + i) * 4, d2 = d[k] * d[k];
      const cls = obsN && (near(x, y, 2) || near(x, y, 4)) ? 'obstacle' : open && (i < 5 || i > F.simW - 7) ? 'edge' : 'far';
      acc.all[0] += d2; acc.all[1]++; acc[cls][0] += d2; acc[cls][1]++;
      sp += Math.hypot(v[k], v[k + 1]); n++;
    }
    const mean = sp / Math.max(1, n), rms = Math.sqrt(acc.all[0] / Math.max(1, acc.all[1]));
    const split = Object.fromEntries(Object.entries(acc).map(([k, [s, c]]) => [k, { cells: c, rel: c ? Math.sqrt(s / c) / Math.max(1e-9, mean) : null }]));
    return { rms, meanSpeed: mean, rel: rms / Math.max(1e-9, mean), cells: n, iters, split };
  }
  function dyeMass() { const d = readTarget(F.dye.a); let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (F.dyeW * F.dyeH); }
  function probe(x, y) {
    const px = new Float32Array(4), i = Math.min(F.simW - 1, Math.floor(x * F.simW)), j = Math.min(F.simH - 1, Math.floor(y * F.simH));
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.vel.a.fbo); gl.readPixels(i, j, 1, 1, gl.RGBA, gl.FLOAT, px);
    return { u: px[0], v: px[1] };
  }

  // frees every GL object the engine made and owns (the targets, the programs, the shaders, the vertex array) and drops
  // the targets; once. A target handed out by target() is its caller's.
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    freeTargets();
    for (const k of Object.keys(P)) gl.deleteProgram(P[k].p);
    for (const sh of shaders) gl.deleteShader(sh);
    gl.deleteVertexArray(emptyVao);
    for (const k of Object.keys(F)) if (typeof F[k] === 'object') F[k] = null;
    F.simW = F.simH = F.dyeW = F.dyeH = 0;
  }

  return {
    F, P, get obsU() { return obsU; }, get obsN() { return obsN; },
    allocate, target, program, pass, splat, step, project, readTarget, solidAt, divergenceRMS, dyeMass, probe, dispose,
  };
}
