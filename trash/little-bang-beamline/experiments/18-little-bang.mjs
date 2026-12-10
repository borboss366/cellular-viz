// 18 · Little Bang (collide, beamline, quench, strings, auto): the page's scene as a module, lifted out of
// 18-little-bang.html's inline script (scene host brief, stage 2, tier 3, step 1). The code is the page's, moved, not
// changed; the page keeps its HTML, clock.js, audio-in.js, 18-travel.js, panic.js and its own wiring (the clock read,
// the beat gain, the knobs, the buttons and sliders, the URL options, the HUD, window.__qa), and drives this through
// init / resize / frame. The proof that the page draws the same GL calls as before is
// qa/runner/test/lift-proof-beamline.test.mjs. The page's comment block says what each scene shows.
//
// Reads from the globals: Travel (18-travel.js, a classic UMD script: imported below for its side effect, which sets
// globalThis.Travel in a browser; the page keeps its own <script src> too) and location.search (?qa=wires).
//   init(gl, { params, ov, octx, hud })   params: the page's live settings object (the page parses the URL into it,
//                                          its sliders write it, the clock reads it); ov / octx: the 2D label overlay;
//                                          hud: the HUD element (an init error is written there, ?qa=wires hides it)
//   resize(w, h)                          the canvas size; the particles draw at up to 2560x1440 (params.res)
//   frame({ now, L0, L, bars, clock, readKnob })   now: the rAF time (ms); L0: the clock's and audio-in's lanes this
//                                          frame; L: the same after the beat gain (18-travel.js beatLanes); bars: the
//                                          page's bar position; clock: the page's clock (the sync log reads its steps
//                                          and latency); readKnob(n): the controller's knob n or QA's stand-in
//   qa.frame                              the per-frame __qa rows (scene, bars, drop, sectionEnergy, drawnTracks, render,
//                                          screen, lastEvent, lastJet, strings, camera, wakes, dijets, wires, ray)
//   qa.api, qa.events                     __qa's maths (event, trackPos, ...) and the page's sync log
//   travel                                beamline's travel state (the page sets travel.on from ?speedKnob / ?travel)
//   usePage({ params, ov, octx, hud })    on the scene host: HOST.setup hands init the page's parts this way
// HOST (the end of this file): the scene host's adapter, scene.html?s=18-little-bang runs this as the page does.

import './18-travel.js';

// the controls in the newer scenes' shape (declarations; the page reads its own URL options and knobs as before)
export const MACROS = [
  { slot: 'macro1', name: 'speed', label: 'travel speed', default: 0.5, quantise: 'none' },   // beamline's travel mode (?speedKnob, ?speed; 18-travel.js C.SPEED_DEFAULT)
];
export const TRIGGERS = [];   // the page has no triggers
export const DETAIL = [
  { name: 'scene', type: 'long', values: ['auto', 'collide', 'beamline', 'quench', 'strings'], default: 'auto' },
  { name: 'bars', type: 'long', default: 8, min: 4, max: 32 },             // bars a scene (and a section: the drop is its last 2)
  { name: 'n', type: 'long', default: 30000, min: 1000, max: 1000000 },     // bulk tracks an event
  { name: 'gain', type: 'float', default: 1, min: 0.1, max: 3 },            // glow
  { name: 'tau', type: 'float', default: 0.08, min: 0, max: 0.4 },          // motion trails, s
  { name: 'loss', type: 'float', default: 0.06, min: 0, max: 0.3 },         // dE/dx
  { name: 'seed', type: 'long', default: 1, min: 0, max: 4294967295 },
  { name: 'res', type: 'long', values: ['cap', 'native'], default: 'cap' },
];

// ---------- modules (ISF-style inputs for the coming platform) ----------
export const MODULES = {
  collide: { inputs: [
    { name: 'n', type: 'long', default: 30000, min: 10000, max: 1000000 },
    { name: 'gain', type: 'float', default: 1, min: 0.1, max: 3 },
    { name: 'loss', type: 'float', default: 0.06, min: 0, max: 0.3 },
    { name: 'tau', type: 'float', default: 0.08, min: 0, max: 0.4 } ] },
  strings: { inputs: [ { name: 'gain', type: 'float', default: 1, min: 0.1, max: 3 } ] },
  beamline: { inputs: [
    { name: 'n', type: 'long', default: 30000, min: 10000, max: 1000000 },
    { name: 'gain', type: 'float', default: 1, min: 0.1, max: 3 } ] },
  quench: { inputs: [
    { name: 'n', type: 'long', default: 30000, min: 10000, max: 1000000 },
    { name: 'loss', type: 'float', default: 0.06, min: 0, max: 0.3 } ] },
};

export function createScene() {
  // the page's: its WebGL2 context, 2D overlay, HUD and live settings (init), and its clock (each frame)
  let gl = null, ov = null, octx = null, hud = null, params = null, metronome = null;
  let hosted = null;   // on the scene host: the page's parts from HOST.setup (usePage), as the page hands them to init
  const AUTO = ['collide', 'beamline', 'quench'];

  // ---------- physics constants ----------
  const B_T = 0.5;            // detector field along the beam, tesla (ALICE's solenoid)
  const T_C = 0.156;          // GeV, QCD crossover / hadronization temperature
  const R_AU = 7.0;           // fm, gold nucleus radius (1.2·197^(1/3) ≈ 7.0)
  const FBS = 0.045;          // world units per fm for the fireball and nuclei
  const FMC_S = 0.06;         // seconds of picture per fm/c of fireball time
  const DET_R = 2.5;          // m, drawn detector barrel
  const SPEED = 2.0;          // m per second of picture (tracks, slowed down)
  const TRAIL_K = 3, TRAIL_DT = 0.04;   // line segments per track, seconds each
  const TRACK_LIFE = 2.4;               // s; tracks fade from 1.4 s, so about one event's tracks are drawn at a time
  const FIRE_N = 24000;                 // fireball points
  const JET_N = 700;          // particles per jet
  const KAPPA = 1.0, MQ = 0.33, STR_FM = 0.12, STR_S = 0.12;   // strings: GeV/fm, GeV, units/fm, s per fm/c

  // ---------- shared hash (JS twin of the GLSL one) ----------
  function pcg(v) {
    v >>>= 0;
    const s = (Math.imul(v, 747796405) + 2891336453) >>> 0;
    const w = Math.imul(((s >>> ((s >>> 28) + 4)) ^ s) >>> 0, 277803737) >>> 0;
    return ((w >>> 22) ^ w) >>> 0;
  }
  const rnd = (seed, i, k) => pcg((seed ^ pcg((i * 8 + k) >>> 0)) >>> 0) / 4294967296;

  // ---------- the physics, in JS (drives the uniforms; QA recomputes from it) ----------
  // Fireball: an almond of overlap, short axis along b. Transverse axes accelerate at a = A/R0
  // (pressure gradient ∝ 1/size) up to 0.85c; along the beam it grows at 0.95c (Bjorken).
  function fireballAxes(fb, t) {   // t in fm/c → semi-axes in fm {x, out (long), in (short)}
    const ax = (R0, a) => { const tc = 0.85 / a; return t < tc ? R0 + 0.5 * a * t * t : R0 + 0.5 * a * tc * tc + 0.85 * (t - tc); };
    return { x: fb.Rx0 + 0.95 * t, out: ax(fb.Rout0, fb.aOut), in: ax(fb.Rin0, fb.aIn) };
  }
  function fireballT(fb, t) {
    const a = fireballAxes(fb, t);
    return fb.T0 * Math.cbrt((fb.Rx0 * fb.Rout0 * fb.Rin0) / (a.x * a.out * a.in));
  }
  function makeFireball(energy, b) {
    const Rin0 = R_AU - b / 2, Rout0 = Math.sqrt(R_AU * R_AU - b * b / 4), A = 1.6;
    const fb = { b, Rin0, Rout0, Rx0: 0.6, aIn: A / Rin0, aOut: A / Rout0, T0: 0.28 + 0.22 * energy };
    let t = 0; while (fireballT(fb, t) > T_C && t < 40) t += 0.01;
    fb.th = t;                                 // fm/c at hadronization
    fb.thS = t * FMC_S;                        // seconds of picture
    fb.ecc = (Rout0 * Rout0 - Rin0 * Rin0) / (Rout0 * Rout0 + Rin0 * Rin0);
    fb.v2 = 0.2 * fb.ecc;                      // hydro response, v2 ≈ 0.2 ε
    return fb;
  }

  const sectionOf = n => {
    const scene = params.scene === 'auto' ? AUTO[Math.floor(n / params.bars) % AUTO.length] : params.scene;
    const sb = ((n % params.bars) + params.bars) % params.bars, build = Math.max(1, params.bars - 2), drop = sb >= build;
    return { scene, drop, energy: drop ? 1.3 : 0.3 + 0.7 * sb / build };
  };
  const evCache = new Map();
  function eventFor(n) {   // the collision on bar n's downbeat, or null (strings scene)
    if (n < 0) return null;
    const sec = sectionOf(n);
    if (sec.scene === 'strings') return null;
    const key = `${n}|${sec.scene}|${sec.energy}|${params.seed}|${params.snare}|${params.bpb}`;
    let ev = evCache.get(key);
    if (!ev) {
      const seed = pcg(n * 7919 + params.seed * 104729);
      const b = sec.drop ? 1.5 + 2 * rnd(seed, 0, 1) : 3 + 6 * rnd(seed, 0, 1);   // fm; the drop is near-central
      const psi = 2 * Math.PI * rnd(seed, 0, 2);
      const fb = makeFireball(sec.energy, b);
      const jets = [];
      for (let s = 0; s < params.bpb * 4; s++) {
        if (params.snare[s % 16] !== 'x') continue;
        jets.push({ step: s, seed: pcg(seed + 31 * (s + 1)), phi: 2 * Math.PI * rnd(seed, 1000 + s, 7),
                    quench: sec.scene === 'quench' ? (sec.drop ? 0.75 : 0.6) : 0 });
      }
      ev = { n, seed, scene: sec.scene, drop: sec.drop, energy: sec.energy, b, psi, fb, jets };
      evCache.set(key, ev);
      if (evCache.size > 64) evCache.delete(evCache.keys().next().value);
    }
    return ev;
  }
  const basis = psi => ({ ein: [0, Math.sin(psi), Math.cos(psi)], eout: [0, Math.cos(psi), -Math.sin(psi)] });

  // ---------- beamline: a ring collider; the interaction point (IP) is the origin, the beam runs along +x there ----------
  // The camera rides the beam axis round the ring once a bar. Its arclength is C·g(u) − STOP with g(u) = u − sin(2πu)/2π
  // (u = phase in the bar): g'(0) = 0, so it slows to a halt STOP before the IP on every downbeat, watches the
  // collision, then accelerates through the detector and laps the ring. It passes one ring magnet per beat.
  const RING_R = 24, RING_C = 2 * Math.PI * RING_R, PIPE_R = 0.35, CAM_STOP = 0.9, CAL_R = 1.6, CAL_X = 2.4, BUNCH_V = 9;
  const ringG = u => u - Math.sin(2 * Math.PI * u) / (2 * Math.PI);
  function ringPoint(s) {   // arclength s from the IP, along the beam
    const th = s / RING_R;
    return { p: [RING_R * Math.sin(th), 0, RING_R * (Math.cos(th) - 1)], t: [Math.cos(th), 0, -Math.sin(th)] };
  }
  const camS = u => RING_C * ringG(u) - CAM_STOP;
  function bunchPos(bar, tSec) {   // the two bunch centres, tSec after bar's downbeat (they cross the IP at tSec = 0)
    return { a: ringPoint(BUNCH_V * tSec).p, b: ringPoint(-BUNCH_V * tSec).p, sA: BUNCH_V * tSec, sB: -BUNCH_V * tSec };
  }

  // One bulk track: the same maths as the vertex shader.
  function trackParams(seed, i, ev) {
    const u0 = rnd(seed, i, 0), u1 = rnd(seed, i, 1), u2 = rnd(seed, i, 2), u3 = rnd(seed, i, 3), u4 = rnd(seed, i, 4);
    const pT = 0.12 * -Math.log(Math.max(u0 * u1, 1e-7)) * 1.6 * (0.85 + 0.3 * ev.energy);
    const phi0 = 2 * Math.PI * u2, phi = phi0 - ev.fb.v2 * Math.sin(2 * phi0);
    const q = u3 < 0.36 ? -1 : u3 < 0.72 ? 1 : 0;
    const eta = (2 * u4 - 1) * 1.4;
    return { pT, phi, q, eta, r0: pT / (0.3 * B_T) };
  }
  // Path in the transverse plane for a track of radius r0 losing radius at k per unit length:
  // r(s) = r0 − k s, which is r = p/(0.3 B) with constant dE/dx. Closed form via the turning
  // angle θ: s = r0 (1 − e^(−kθ))/k.
  function helix(r0, k, sT) {
    const sMax = k > 1e-4 ? 0.995 * r0 / k : Infinity, s = Math.min(sT, sMax);
    const th = k > 1e-4 ? -Math.log(1 - k * s / r0) / k : s / r0;
    const e = Math.exp(-k * th), d = 1 + k * k;
    return { X: r0 * (e * (Math.sin(th) - k * Math.cos(th)) + k) / d, Y: r0 * (1 - e * (k * Math.sin(th) + Math.cos(th))) / d, s, th, r: r0 - k * s };
  }
  function trackPos(ev, i, t) {   // world position of bulk track i, t seconds after hadronization
    const P = trackParams(ev.seed, i, ev), u5 = rnd(ev.seed, i, 5);
    const A = fireballAxes(ev.fb, ev.fb.th), rad = 0.75 + 0.25 * u5;
    const ex = A.x * Math.tanh(P.eta) * FBS * 0.8, ein = A.in * Math.cos(P.phi) * rad * FBS, eout = A.out * Math.sin(P.phi) * rad * FBS;
    const d = SPEED * Math.max(0, t), sT = d / Math.cosh(P.eta);
    let X, Y, s;
    if (P.q !== 0) ({ X, Y, s } = helix(P.r0, params.loss, sT)); else { X = Math.min(sT, DET_R * 1.2); Y = 0; s = X; }
    const xl = s * Math.sinh(P.eta), c = Math.cos(P.phi), sn = Math.sin(P.phi);
    const tin = ein + X * c - P.q * Y * sn, tout = eout + X * sn + P.q * Y * c;
    const { ein: E1, eout: E2 } = basis(ev.psi);
    return [ex + xl, E1[1] * tin + E2[1] * tout, E1[2] * tin + E2[2] * tout];
  }
  function jetSums(jseed, n, quench) {
    let a = 0, b = 0;
    for (let i = 0; i < n; i++) {
      const pT = 1.0 + 30 * rnd(jseed, i, 0) ** 3;
      a += pT; b += pT * (1 - quench);
    }
    return { E1: a, E2: b, AJ: (a - b) / (a + b) };
  }


  // ---------- WebGL ----------
  function fail(msg) { hud.textContent = msg; throw new Error(msg); }

  function compile(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) fail('Shader error:\n' + gl.getShaderInfoLog(sh));
    return sh;
  }
  // travel mode's bend (18-travel.js): every shader that places points through uVP bends them in clip space toward uBend,
  // more with depth, so the far end of the view drifts to uBend (NDC) and nothing near the camera moves. uBend is 0 (never
  // set, or set to 0) outside travel mode, which leaves gl_Position exactly as before.
  let BEND_GLSL = null;   // init: it reads Travel.C.BEND_D
  const withBend = vs => (vs.includes('uniform mat4 uVP;')
    ? vs.replace('uniform mat4 uVP;', 'uniform mat4 uVP;\n' + BEND_GLSL).replace(/gl_Position = uVP \* (vec4\([^;]*\));/g, 'gl_Position = bendClip(uVP * $1);') : vs);
  let bendNow = [0, 0];
  const setBend = prog => { if (prog.u.uBend) gl.uniform2f(prog.u.uBend, bendNow[0], bendNow[1]); };
  function program(vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, withBend(vs)));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) fail('Link error:\n' + gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const nm = gl.getActiveUniform(p, i).name.replace('[0]', ''); u[nm] = gl.getUniformLocation(p, nm); }
    return { p, u };
  }
  const FULL_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
  let emptyVao = null;
  const HASH_GLSL = `
uniform uint uSeed;
uint pcg(uint v) { uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
float rnd(uint i, uint k) { return float(pcg(uSeed ^ pcg(i * 8u + k))) / 4294967296.0; }`;
  const ADD_FS = `#version 300 es
precision highp float;
in vec4 vC;
out vec4 o;
void main() { o = vec4(vC.rgb * vC.a, 1.0); }`;

  let trackProg = null, fireProg = null, spriteProg = null, lineProg = null, neonProg = null, rayProg = null;
  let decayProg = null, brightProg = null, blurProg = null, finalProg = null;
  let spriteBuf = null, detBuf = null, beamBuf = null, neonBuf = null, rayBuf = null;

  function dynBuffer(attrs) {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const stride = attrs.reduce((s, a) => s + a.size, 0) * 4; let off = 0;
    for (const a of attrs) { gl.enableVertexAttribArray(a.loc); gl.vertexAttribPointer(a.loc, a.size, gl.FLOAT, false, stride, off); off += a.size * 4; }
    gl.bindVertexArray(null);
    return { vao, buf, count: 0 };
  }
  const beamGeo = {};   // [first, count] of each beamline group (buildBeamline, init)
  // calorimeter hits of an event: where a sample of its tracks crosses r = CAL_R (from trackPos, the shader's twin)
  const CAL_N = 600, calCache = new Map();
  function calHits(ev) {
    let h = calCache.get(ev.seed);
    if (h) return h;
    h = [];
    const rT = q => Math.hypot(q[1], q[2]);
    for (let k = 0; k < CAL_N; k++) {
      const i = Math.floor(k * params.n / CAL_N);
      let lo = 0, hi = null;
      for (let s = 1; s <= 24; s++) { const t = s / 24 * TRACK_LIFE * 0.6; if (rT(trackPos(ev, i, t)) >= CAL_R) { hi = t; break; } lo = t; }
      if (hi === null) continue;   // curls up inside the tracker
      for (let it = 0; it < 8; it++) { const m = (lo + hi) / 2; if (rT(trackPos(ev, i, m)) >= CAL_R) hi = m; else lo = m; }
      const p = trackPos(ev, i, hi);
      if (Math.abs(p[0]) > CAL_X) continue;
      const P = trackParams(ev.seed, i, ev);
      h.push({ t: hi, p, q: P.q, pT: P.pT });
    }
    calCache.set(ev.seed, h); if (calCache.size > 8) calCache.delete(calCache.keys().next().value);
    return h;
  }
  // jet quenching: the absorbed jet drives a Mach cone through the plasma, half-angle sin α = c_s / v
  const CS = 1 / Math.sqrt(3), V_JET = 1, WAKE_LIFE = 0.9;
  const WAKE_L = 1.3;   // drawn cone length (art: the plasma is ~0.3 units across, so the true cone would be ~0.004 % of the frame)

  const PALETTES = [[190, 280, 320, 160], [20, 330, 260, 50], [140, 200, 290, 0], [300, 180, 60, 240]];   // degrees
  let bassEnv = 0, wiresQA = null;
  // ?qa=wires (QA box): beamline draws only the neon wires and ring magnets, no detector, tracks, sprites, flash or text,
  // so their hue and brightness can be measured on wire pixels alone
  let QA_WIRES = false;   // init: new URLSearchParams(location.search).get('qa') === 'wires'
  // the palette colour of bar n, gliding from the last bar's over the first 1/16 bar (a hard hue cut is a brightness jump)
  function wireHue(n, u) {
    const at = m => { const P = PALETTES[(((Math.floor(m / params.bars)) % 4) + 4) % 4]; return P[((m % 4) + 4) % 4]; };
    const a = at(n - 1), b = at(n), x = Math.min(1, u * 16), k = x * x * (3 - 2 * x);
    const d = ((b - a) % 360 + 540) % 360 - 180;   // the short way round
    return ((a + d * k) % 360 + 360) % 360;
  }
  // kick light rings: launched from the camera at kick step i of the bar (u_k = i/16), at the IP (s = C) on the next downbeat
  function pulsesAt(u, camAt = camS(u)) {   // camAt: travel mode's camera arclength (else today's camS(u))
    const out = [];
    for (let i = 0; i < 16 && out.length < 4; i++) {
      if (params.kick[i] !== 'x') continue;
      const uk = i / 16;
      if (u < uk) continue;
      const w = Math.sqrt((u - uk) / (1 - uk));
      out.push({ step: i, ahead: (RING_C - camAt) * w, a: Math.min(1, (u - uk) * 160) });   // full within ~12 ms of the kick
    }
    return out;
  }
  const wakesQA = [], dijetsQA = [];

  // travel mode's state: the camera arclength, the eased speed, the ray, the QA's stand-in knobs
  const travel = { on: false, s: null, speed: null, ray: null, breath: 0, rayQA: null };   // ray: Travel.rayCreate() in init

  // post: HDR accumulation with decay (motion trails), bloom at quarter size, tone map
  function hdrTex(w, h) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    return { t, fbo, w, h };
  }
  const rt = { w: 0, h: 0, acc: null, b1: null, b2: null };
  function sizeTargets(w, h) {
    if (rt.w === w && rt.h === h) return;
    for (const k of ['acc', 'b1', 'b2']) if (rt[k]) { gl.deleteTexture(rt[k].t); gl.deleteFramebuffer(rt[k].fbo); }
    const qw = Math.max(1, Math.ceil(w / 4)), qh = Math.max(1, Math.ceil(h / 4));
    Object.assign(rt, { w, h, acc: hdrTex(w, h), b1: hdrTex(qw, qh), b2: hdrTex(qw, qh) });
  }

  // ---------- small matrix kit (column-major) ----------
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm3 = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  function perspective(fov, asp, n, f) {
    const t = 1 / Math.tan(fov / 2);
    return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0];
  }
  function lookAt(eye, at, up) {
    const z = norm3(sub3(eye, at)), x = norm3(cross3(up, z)), y = cross3(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot3(x, eye), -dot3(y, eye), -dot3(z, eye), 1];
  }
  function mul4(a, b) {
    const o = new Array(16).fill(0);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return o;
  }

  // ---------- strings: the Lund model in 1+1 D along each cascade's axis ----------
  // Each piece is a quark (colour c) and an antiquark (anticolour c̄) joined by a string of
  // tension κ. Endpoints of mass m feel κ toward their partner. A piece breaks with probability
  // P0·L per unit time; the new pair takes 2m/κ of string, so energy is conserved exactly.
  const QCOL = [[1, 0.1, 0.08], [0.1, 1, 0.2], [0.15, 0.35, 1]];
  const ACOL = QCOL.map(c => c.map(x => 1 - x));   // anticolours: cyan, magenta, yellow
  const P0 = 0.25, HADRON_E = 1.4, STR_LIFE = 5.5;
  const strings = { cascades: [], nextId: 0, totalBreaks: 0, totalQuarks: 0 };
  const endE = q => Math.sqrt(q.p * q.p + MQ * MQ);
  const pieceE = pc => endE(pc.a) + endE(pc.b) + KAPPA * Math.abs(pc.b.x - pc.a.x);
  function spawnCascade(E0) {
    const u = Math.random(), v = Math.random(), z = 0.6 * (2 * u - 1), a = 2 * Math.PI * v;
    const axis = norm3([z, Math.sqrt(1 - z * z) * Math.cos(a), Math.sqrt(1 - z * z) * Math.sin(a)]);
    const p0 = Math.sqrt(Math.max(0, (E0 / 2) ** 2 - MQ * MQ)), c = Math.floor(Math.random() * 3);
    const cas = { id: strings.nextId++, axis, colour: c, E0, age: 0, breaks: 0,
                  pieces: [{ a: { x: 0, p: -p0 }, b: { x: 0, p: p0 }, hadron: false }] };
    strings.cascades.push(cas); strings.totalQuarks += 2;
    return cas;
  }
  function moveConst(q, F, h) { const e1 = endE(q); q.p += F * h; q.x += (endE(q) - e1) / F; }
  function fixEnergy(pc, E0) {
    const target = E0 - KAPPA * Math.abs(pc.b.x - pc.a.x), pa = pc.a.p, pb = pc.b.p;
    const f = s => Math.hypot(s * pa, MQ) + Math.hypot(s * pb, MQ) - target;
    if (Math.abs(f(1)) < 1e-12) return;
    if (target <= 2 * MQ) { pc.a.p = 0; pc.b.p = 0; return; }   // can't happen without a crossing; stop the ends
    let lo = 0, hi = 1; while (f(hi) < 0 && hi < 1e6) hi *= 2;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; }
    const s = (lo + hi) / 2; pc.a.p = s * pa; pc.b.p = s * pb;
  }
  function stepStrings(dtS) {
    const dtFm = dtS / STR_S, SUB = Math.max(1, Math.ceil(dtFm / 0.02)), h = dtFm / SUB;
    for (const cas of strings.cascades) {
      cas.age += dtS;
      for (let it = 0; it < SUB; it++) {
        const born = [];
        for (const pc of cas.pieces) {
          // Exact under a constant force F: p += F h and x moves by ΔE/F (since dE = F dx). That
          // conserves E = Ea + Eb + κ|L| exactly while the ends don't cross; a yo-yo crossing
          // inside the step is then put right by rescaling the momenta (QA box saw 3% drift).
          const E0 = pieceE(pc), sa = Math.sign(pc.b.x - pc.a.x) || 1;
          moveConst(pc.a, KAPPA * sa, h); moveConst(pc.b, -KAPPA * sa, h);
          fixEnergy(pc, E0);
          if (pc.hadron) continue;
          if (pieceE(pc) < HADRON_E) { pc.hadron = true; continue; }
          const L = Math.abs(pc.b.x - pc.a.x), gapFm = 2 * MQ / KAPPA;
          if (L > gapFm + 0.2 && Math.random() < 1 - Math.exp(-P0 * L * h)) {
            const dir = Math.sign(pc.b.x - pc.a.x), lo = Math.min(pc.a.x, pc.b.x) + gapFm / 2, span = L - gapFm;
            const xm = lo + Math.random() * span;
            const qbar = { x: xm - dir * gapFm / 2, p: 0 }, q = { x: xm + dir * gapFm / 2, p: 0 };
            born.push({ a: q, b: pc.b, hadron: false });
            pc.b = qbar;
            cas.breaks++; strings.totalBreaks++; strings.totalQuarks += 2;
          }
        }
        cas.pieces.push(...born);
      }
    }
    strings.cascades = strings.cascades.filter(c => c.age < STR_LIFE);
  }
  function stringSprites(out, kick, hat) {
    for (const cas of strings.cascades) {
      const fade = Math.min(1, cas.age / 0.1) * (1 - Math.max(0, (cas.age - STR_LIFE + 1.2) / 1.2));
      if (fade <= 0) continue;
      const ax = cas.axis, qc = QCOL[cas.colour], ac = ACOL[cas.colour];
      const at = x => [ax[0] * x * STR_FM, ax[1] * x * STR_FM, ax[2] * x * STR_FM];
      for (const pc of cas.pieces) {
        const xa = pc.a.x, xb = pc.b.x, L = Math.abs(xb - xa), beads = Math.min(80, Math.ceil(L * STR_FM / 0.02));
        const g = (pc.hadron ? 0.35 : 0.7) * fade * (1 + 0.6 * kick);
        for (let j = 1; j < beads; j++) {   // the flux tube: colour → white → anticolour
          const f = j / beads, wmid = 1 - Math.abs(2 * f - 1);
          const col = [0, 1, 2].map(k => ((1 - f) * qc[k] + f * ac[k]) * (1 - wmid) + wmid);
          out.push(...at(xa + (xb - xa) * f), col[0] * g * 0.5, col[1] * g * 0.5, col[2] * g * 0.5, 2.2);
        }
        const s = (pc.hadron ? 4 : 7) * (1 + 0.5 * hat);
        out.push(...at(xa), qc[0] * fade * 1.6, qc[1] * fade * 1.6, qc[2] * fade * 1.6, s);
        out.push(...at(xb), ac[0] * fade * 1.6, ac[1] * fade * 1.6, ac[2] * fade * 1.6, s);
        if (pc.hadron) out.push(...at((xa + xb) / 2), fade * 0.9, fade * 0.9, fade * 0.9, 9);   // white meson
      }
    }
  }
  function stringsQA() {
    const cascades = strings.cascades.map(c => {
      const quarks = c.pieces.length * 2;
      const groups = c.pieces.map(pc => QCOL[c.colour].map((v, k) => +(v + ACOL[c.colour][k]).toFixed(6)));
      const E = c.pieces.reduce((s, pc) => s + pieceE(pc), 0);
      return { id: c.id, colour: 'RGB'[c.colour], quarks, breaks: c.breaks, pairRule: quarks === 2 + 2 * c.breaks,
               hadrons: c.pieces.filter(p => p.hadron).length, groups, neutral: groups.every(g => g.every(v => Math.abs(v - 1) < 1e-6)),
               E0: c.E0, E: +E.toFixed(4), energyDrift: +((E - c.E0) / c.E0).toFixed(5) };
    });
    return { cascades, totalBreaks: strings.totalBreaks, totalQuarks: strings.totalQuarks };
  }

  // ---------- drawing pieces ----------
  const GOLD = [1.0, 0.72, 0.25];
  function nucleiSprites(out, ev, t, beatSec) {   // t: seconds since the collision (negative before)
    const { ein, eout } = basis(ev.psi), v = 3.2 / beatSec;
    if (t > 1.6) return;
    for (const side of [-1, 1]) {   // side −1 comes in from −x, its centre at +b/2 along e_in
      const cx = -side * v * t, off = -side * ev.b / 2;   // spectators keep going after t = 0
      for (let j = 0; j < 197; j++) {
        const k = side < 0 ? j : j + 197;
        const u0 = rnd(ev.seed ^ 0x5bd1e995, k, 0), u1 = rnd(ev.seed ^ 0x5bd1e995, k, 1), u2 = rnd(ev.seed ^ 0x5bd1e995, k, 2);
        const z = 2 * u0 - 1, a = 2 * Math.PI * u1, r = R_AU * Math.cbrt(u2), s = Math.sqrt(1 - z * z);
        const lx = r * z * 0.15, ly = r * s * Math.cos(a), lz = r * s * Math.sin(a) + off;   // ly: out of plane, lz: in plane
        // participant: inside the other nucleus' disc in the transverse plane
        const participant = Math.hypot(ly, lz + off) < R_AU;
        if (t > 0 && participant) continue;
        const fade = t > 0 ? 1 - t / 1.6 : Math.max(0, Math.min(1, 1.2 + t / beatSec * 1.2));
        const pos = [cx + lx * FBS, ein[1] * lz * FBS + eout[1] * ly * FBS, ein[2] * lz * FBS + eout[2] * ly * FBS];
        const hot = t > -0.08 && participant ? 1 : 0;
        out.push(...pos, (GOLD[0] + hot) * fade, (GOLD[1] + hot) * fade, (GOLD[2] + hot) * fade, 5);
      }
    }
  }
  function fireCol(T, T0) {
    const x = Math.max(0, Math.min(1, (T - T_C) / Math.max(1e-3, T0 - T_C)));
    const orange = [1.0, 0.38, 0.08], yellow = [1.0, 0.82, 0.55], white = [0.85, 0.9, 1.0];
    const mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);
    return x < 0.4 ? mix(orange, yellow, x / 0.4) : mix(yellow, white, (x - 0.4) / 0.6);
  }

  // ---------- main loop: book the next frame first, survive a bad frame ----------
  const screen = { w: 0, h: 0 };   // the canvas size (the page's canvas.width x canvas.height)
  function resize(w, h) {
    screen.w = w; screen.h = h;
    const cap = params.res === 'native' ? 1 : Math.min(1, Math.sqrt(2560 * 1440 / (w * h)));
    sizeTargets(Math.round(w * cap), Math.round(h * cap));
  }
  let lastOv = 0, lastNow = 0;
  let lastBeat = -1;
  const events = [], logged = new Set();
  function logEvent(e, now) {
    const ctx = metronome.ctx, lat = metronome.latency();
    e.tHeard = e.tBeat + lat;
    e.perfHeard = performance.now() + (e.tHeard - ctx.currentTime) * 1000;
    e.perfDrawn = now;
    events.push(e); if (events.length > 256) events.shift();
  }
  function stepTime(step) { const s = metronome.steps.find(x => x.step === step); return s ? s.time : null; }
  const qaState = { scene: null, bar: 0, lastEvent: null, lastJet: null, drawnTracks: 0 };
  let qaFrame = null;
  function frame({ now, L0, L, bars, clock, readKnob }) {
    metronome = clock;
    const dt = Math.min(0.1, Math.max(0, (now - (lastNow || now)) / 1000)); lastNow = now;
    bassEnv = Math.max(L.kick, bassEnv * Math.exp(-dt / 0.25));   // the bass: the kick's slow envelope
    const beatSec = 60 / params.bpm, barSec = beatSec * params.bpb, tMus = bars * barSec;
    const n = Math.floor(bars), sec = sectionOf(n), beat = Math.floor(bars * params.bpb);
    const beatEdge = beat !== lastBeat; lastBeat = beat;
    const W = rt.w, H = rt.h, CW = screen.w, CH = screen.h;   // particles at W×H, shown at CW×CH

    // strings: a new cascade on every kick of the strings scene
    if (beatEdge && sec.scene === 'strings' && params.kick[(beat * 4) % 16] === 'x') {
      const cas = spawnCascade(sec.drop ? 18 : 5 + 9 * sec.energy);
      if (metronome.playing) { const tb = stepTime(beat * 4); if (tb !== null) logEvent({ type: 'pair', cascade: cas.id, tBeat: tb }, now); }
    }
    stepStrings(dt);

    // camera: orbit between a side view (to see the nuclei come in) and a view down the beam;
    // in beamline it rides the beam axis round the ring and halts CAM_STOP before the IP on each downbeat
    const beam = sec.scene === 'beamline';
    let neonDraw = null;
    let eye, vp;
    bendNow = [0, 0];
    if (beam) {
      const u = bars - n;
      let s = camS(u), tq = null;
      if (travel.on) {   // travel mode (18-travel.js): the camera rides the axis at the knob's eased speed; the view bends to the target
        if (!travel.speed) travel.speed = Travel.speedCreate(params.speed);
        const knob = readKnob(params.speedKnob), v = Travel.speedStep(travel.speed, knob, dt), vMax = RING_C / barSec;
        if (travel.s === null) travel.s = ((camS(u) % RING_C) + RING_C) % RING_C;   // start where the camera is today
        travel.s = ((travel.s + v * vMax * dt) % RING_C + RING_C) % RING_C;
        s = travel.s;
        const tg = Travel.targetAt(bars, params.seed);
        bendNow = [tg.x, tg.y];
        tq = { travel: true, speed: v * vMax, speedFrac: v, knob, target: tg };
      }
      const here = ringPoint(s), ahead = ringPoint(s + 2.5);
      eye = here.p;
      vp = mul4(perspective(1.15 + 0.06 * L.kick, W / H, 0.02, 80), lookAt(eye, ahead.p, [0, 1, 0]));
      // the eye is on the beam axis, so its distance from the pipe axis is 0 (< PIPE_R) the whole way in
      qaState.camera = { u, s: ((s + RING_C / 2) % RING_C) - RING_C / 2, pos: eye, offAxis: 0, pipeR: PIPE_R, stopAt: -CAM_STOP, ...(tq || {}) };
    } else {
      const al = 0.75 + 0.45 * Math.sin(bars / 32 * 2 * Math.PI), D = 5.4 - 0.1 * L.kick;
      eye = [D * Math.cos(al), D * 0.32 + 0.4 * Math.sin(bars / 16 * 2 * Math.PI), D * Math.sin(al)];
      vp = mul4(perspective(0.95, W / H, 0.05, 60), lookAt(eye, [0, 0, 0], [0, 1, 0]));
      qaState.camera = null;
    }

    // accumulate: decay the old picture, then add this frame
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.acc.fbo);
    gl.viewport(0, 0, W, H);
    gl.bindVertexArray(emptyVao);
    const decay = params.tau > 0 ? Math.exp(-dt / params.tau) : 0, fg = 1 - decay || 1;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ZERO, gl.CONSTANT_ALPHA); gl.blendColor(0, 0, 0, decay);
    gl.useProgram(decayProg.p); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.blendFunc(gl.ONE, gl.ONE);

    gl.useProgram(lineProg.p); gl.uniformMatrix4fv(lineProg.u.uVP, false, vp); setBend(lineProg);
    gl.uniform4f(lineProg.u.uColor, 0.25, 0.45, 0.9, 0.12 * fg * (1 + 0.5 * L.hat));
    if (!(QA_WIRES && beam)) { gl.bindVertexArray(detBuf.vao); gl.drawArrays(gl.LINES, 0, detBuf.count - (beam ? 2 : 0)); }   // no beam line through the camera
    if (QA_WIRES && beam && hud.style.display !== 'none') hud.style.display = 'none';
    if (beam) {
      const lines = (name, r, g, b, a) => { gl.uniform4f(lineProg.u.uColor, r, g, b, a * fg); gl.drawArrays(gl.LINES, beamGeo[name][0], beamGeo[name][1]); };
      gl.bindVertexArray(beamBuf.vao);
      if (!QA_WIRES) {
        lines('quads', 1.0, 0.3, 0.2, 0.35 + 1.6 * L.kick);   // focusing magnets pulse on the kick
        lines('cal', 0.9, 0.6, 0.25, 0.18);
      }
      // neon pipe wires and ring magnets
      const u = bars - n, sIdx = Math.floor(n / params.bars);
      const camNow = travel.on ? travel.s : camS(u);   // travel mode: the pulses and the hue bands follow the travelling camera
      const baseDeg = wireHue(n, u), pulses = pulsesAt(u, camNow);
      const sc = H / 1080, breath = 1 + 0.02 * bassEnv, wob = 0.03 * bassEnv, glowPx = 2.2 * sc * Travel.glowOf(bassEnv, L.beat.g);
      const beatPh = (bars * params.bpb) % 1, shift = 0.15 + 0.08 * Math.sin(2 * Math.PI * beatPh), halo = Travel.haloOf(bassEnv, L.beat.g);
      const sweep = (bars * params.bpb) % 1;
      gl.useProgram(neonProg.p); const U = neonProg.u;
      gl.uniformMatrix4fv(U.uVP, false, vp); setBend(neonProg);
      gl.uniform1f(U.uT, tMus); gl.uniform1f(U.uBase, baseDeg / 360); gl.uniform1f(U.uBreath, breath); gl.uniform1f(U.uWob, wob);
      gl.uniform1f(U.uHat, L.hat); gl.uniform1f(U.uKick, L.kick); gl.uniform1f(U.uSnare, L.snare); gl.uniform1f(U.uDrop, sec.drop ? 1 : 0);
      gl.uniform1f(U.uSweep, sweep); gl.uniform1f(U.uCamS, camNow); gl.uniform1f(U.uC, RING_C); gl.uniform1f(U.uFg, 1);
      const pv = [0, 0, 0, 0], pa = [0, 0, 0, 0];
      pulses.forEach((p, i) => { pv[i] = p.ahead % RING_C; pa[i] = p.a; });
      gl.uniform4fv(U.uPulse, pv); gl.uniform4fv(U.uPulseA, pa);
      // The wires skip the motion-trail buffer: added at full weight just before the bloom and taken out again after the
      // tone map, so they show this frame's light only. Through the trails (τ 0.08 s) a kick (τ 0.15 s) peaked ~110 ms late.
      gl.uniform1f(U.uShift, shift); gl.uniform1f(U.uHalo, halo);
      // user: "the tubes can be thicker and glow and pulse with gradient light": the core is 5 lines ~3 px wide at 1080p,
      // the inner halo 8 lines at glowPx, the outer 8 at 2.3 × glowPx (both swell with the bass)
      const ring8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.707, 0.707], [-0.707, 0.707], [0.707, -0.707], [-0.707, -0.707]];
      const layers = [[0, [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]], 1.0 * sc], [1, ring8, glowPx * 1.4], [2, ring8, glowPx * 3.2]];
      // travel mode's plasma ray: kick = a short brighten and a little thicker, bass (a 0.8 s breath of the kick envelope) =
      // a slow swell; the same all along it. Drawn with the wires (this frame only, never into the trails: no smear, no flow)
      let rayLayers = null;
      if (travel.on && !QA_WIRES) {
        travel.breath += (bassEnv - travel.breath) * (1 - Math.exp(-dt / 0.8));
        const R = Travel.rayStep(travel.ray, L0.kick, travel.breath, dt, L.beat.g);   // the raw kick for the edge, its height from the knob
        const rw = sc * R.width;
        rayLayers = [[0, [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]], 0.8 * rw], [1, ring8, 2.4 * rw], [2, ring8, 5.0 * rw]];
        travel.rayQA = { on: true, env: R.env, width: R.width, kick: R.kick, breath: travel.breath, peaks: travel.ray.peaks.filter(t => t > travel.ray.t - 2).length,
          uI: 0.35 * R.env, widthPx: 0.8 * rw };
        travel.rayI = 0.35 * R.env;   // the core's line brightness: 0.35 at the cap (the wires' core is 0.55 and up)
      } else travel.rayQA = { on: false };
      neonDraw = () => {
        gl.useProgram(neonProg.p); gl.bindVertexArray(neonBuf.vao);
        for (const [layer, offs, r] of layers) {
          gl.uniform1f(U.uGlow, layer);
          for (const [ox, oy] of offs) { gl.uniform2f(U.uOff, ox * r * 2 / W, oy * r * 2 / H); gl.drawArrays(gl.LINES, 0, neonBuf.count); }
        }
        if (rayLayers) {
          const RU = rayProg.u;
          gl.useProgram(rayProg.p); gl.bindVertexArray(rayBuf.vao);
          gl.uniformMatrix4fv(RU.uVP, false, vp); setBend(rayProg);
          gl.uniform1f(RU.uCamS, camNow); gl.uniform1f(RU.uC, RING_C); gl.uniform1f(RU.uLen, Travel.C.RAY_LEN); gl.uniform1f(RU.uI, travel.rayI);
          for (const [layer, offs, r] of rayLayers) {
            gl.uniform1f(RU.uLayer, layer);
            for (const [ox, oy] of offs) { gl.uniform2f(RU.uOff, ox * r * 2 / W, oy * r * 2 / H); gl.drawArrays(gl.LINES, 0, rayBuf.count); }
          }
        }
      };
      gl.useProgram(lineProg.p);
      wiresQA = { baseHue: baseDeg, palette: ((sIdx % 4) + 4) % 4, pulses: pulses.map(p => ({ step: p.step, ahead: p.ahead, a: p.a })), pulsePhase: pulses.length ? pulses[pulses.length - 1].ahead / Math.max(1e-6, RING_C - camNow) : null,
        wobbleAmp: wob, breath, glowPx, haloShift: shift * 360, halo, bass: bassEnv, clearance: breath - wob, drop: sec.drop };
      for (const p of pulses) {   // the pulse launch (on its kick) and its arrival at the IP (the next downbeat)
        if (!metronome.playing || logged.has(`p${n}.${p.step}`)) continue;
        logged.add(`p${n}.${p.step}`);
        const tb = stepTime(n * params.bpb * 4 + p.step);
        if (tb !== null) logEvent({ type: 'pulse', bar: n, step: p.step, tBeat: tb, tArrive: tb + (params.bpb * 4 - p.step) * beatSec / 4 }, now);
      }
    } else wiresQA = null;

    const sprites = [];
    let flash = 0, drawn = 0;
    for (let m = n - 2; m <= n + 1 && !(QA_WIRES && beam); m++) {
      const ev = eventFor(m);
      if (!ev) continue;
      const t = tMus - m * barSec;
      if (t < -beatSec) continue;
      const { ein, eout } = basis(ev.psi);
      if (beam && t < 0 && t > -1.8) {   // the two bunches race in along the pipe and cross at the IP on the downbeat
        const B = bunchPos(m, t), fade = Math.min(1, (t + 1.8) / 0.4) * (ev.drop ? 1.4 : 0.7 + 0.5 * ev.energy);
        for (const [s0, col] of [[B.sA, [0.55, 0.75, 1.0]], [B.sB, [1.0, 0.8, 0.45]]]) {
          const { p, t: tg } = ringPoint(s0), n2 = [-tg[2], 0, tg[0]];
          for (let k = 0; k < 160; k++) {
            const g = (a, b) => Math.sqrt(-2 * Math.log(Math.max(1e-6, rnd(ev.seed ^ 0x2545f491, k * 2 + (s0 < 0 ? 0 : 1), a)))) * Math.cos(2 * Math.PI * rnd(ev.seed ^ 0x2545f491, k * 2 + (s0 < 0 ? 0 : 1), b));
            const dl = 0.22 * g(0, 1), dy = 0.04 * g(2, 3), dz = 0.04 * g(4, 5);
            sprites.push(p[0] + tg[0] * dl + n2[0] * dz, p[1] + dy, p[2] + tg[2] * dl + n2[2] * dz, col[0] * fade, col[1] * fade, col[2] * fade, 6);
          }
        }
      }
      nucleiSprites(sprites, ev, t, beatSec);
      if (t >= 0 && metronome.playing && !logged.has('c' + m)) {
        logged.add('c' + m);
        const tb = stepTime(m * params.bpb * 4);
        if (tb !== null) logEvent({ type: 'collision', bar: m, b: ev.b, tBeat: tb }, now);
      }
      if (t >= 0 && t < ev.fb.thS + 0.15) {   // the fireball
        const tf = t / FMC_S, A = fireballAxes(ev.fb, Math.min(tf, ev.fb.th)), T = fireballT(ev.fb, Math.min(tf, ev.fb.th));
        const fade = t < ev.fb.thS ? 1 : 1 - (t - ev.fb.thS) / 0.15;
        // beamline (user: "the explosion is a bit too bright and blinding"): the camera sits 0.9 from the IP, so the
        // fireball fills the view; there it is dimmer, its points smaller, it swells in over 80 ms and the flash is a quarter
        // travel mode: the camera may cross the IP at any time, so the fireball dims further the closer it is (to 15 %)
        const ipDim = beam && travel.on ? Math.max(0.15, Math.min(1, (Math.hypot(eye[0], eye[1], eye[2]) - 0.3) / 1.2)) : 1;
        const near = beam ? 0.3 * Math.min(1, t / 0.08) * ipDim : 1;
        const glow = Math.min(60, (T / T_C) ** 4) * 0.012 * (40000 / FIRE_N) * fade * near;
        flash = Math.max(flash, (ev.drop ? 0.3 : 0.12) * Math.min(1, (T / T_C) ** 4 / 40) * fade * Math.exp(-t / 0.12) * (beam ? 0.25 * Math.min(1, t / 0.08) * ipDim : 1));
        gl.useProgram(fireProg.p);
        gl.uniformMatrix4fv(fireProg.u.uVP, false, vp); setBend(fireProg);
        gl.uniform1ui(fireProg.u.uSeed, ev.seed);
        gl.uniform3f(fireProg.u.uAxW, A.x * FBS, A.out * FBS, A.in * FBS);
        gl.uniform3fv(fireProg.u.uEin, ein); gl.uniform3fv(fireProg.u.uEout, eout);
        gl.uniform3fv(fireProg.u.uCol, fireCol(T, ev.fb.T0));
        gl.uniform1f(fireProg.u.uBright, glow * fg * params.gain);
        gl.uniform1f(fireProg.u.uScale, H / (beam ? 80 : 45));
        gl.uniform1f(fireProg.u.uTime, now / 1000);
        gl.bindVertexArray(emptyVao); gl.drawArrays(gl.POINTS, 0, FIRE_N);
      }
      const tt = t - ev.fb.thS;
      if (beam && tt >= 0 && tt < TRACK_LIFE) {   // calorimeter cells light where tracks reach r = CAL_R
        for (const hit of calHits(ev)) {
          const age = tt - hit.t;
          if (age < 0) continue;
          const a = 2 * Math.PI / 64, ph = Math.round(Math.atan2(hit.p[2], hit.p[1]) / a) * a, x = Math.round(hit.p[0] / 0.2) * 0.2;
          const f = Math.exp(-age / 0.45) * (0.6 + 0.6 * Math.min(1, hit.pT)) * (ev.drop ? 1.3 : 1);
          const c = hit.q > 0 ? [1.0, 0.55, 0.2] : hit.q < 0 ? [0.4, 0.6, 1.0] : [0.7, 1.0, 0.55];
          sprites.push(x, CAL_R * Math.cos(ph), CAL_R * Math.sin(ph), c[0] * f, c[1] * f, c[2] * f, 9);
        }
      }
      if (tt >= 0 && tt < TRACK_LIFE) {   // hadrons: the bulk tracks
        gl.useProgram(trackProg.p);
        setTrackUniforms(vp, ev, tt, 0, fg * (beam ? 0.6 : 1));
        gl.uniform1f(trackProg.u.uGain, 0.9 * Math.sqrt(100000 / params.n) * fg * params.gain);
        gl.bindVertexArray(emptyVao); gl.drawArrays(gl.LINES, 0, params.n * TRAIL_K * 2);
        drawn += params.n;
      }
      for (const j of ev.jets) {   // jet pairs on the snares
        const tj = t - j.step * beatSec / 4;
        if (tj < 0 || tj >= TRACK_LIFE) continue;
        const jetDir = [ein[0] * Math.cos(j.phi + Math.PI) + eout[0] * Math.sin(j.phi + Math.PI), ein[1] * Math.cos(j.phi + Math.PI) + eout[1] * Math.sin(j.phi + Math.PI),
                        ein[2] * Math.cos(j.phi + Math.PI) + eout[2] * Math.sin(j.phi + Math.PI)];   // the quenched side (side 1 in the shader)
        const Afb = fireballAxes(ev.fb, ev.fb.th), Rfb = 0.5 * (Afb.in + Afb.out) * FBS;
        if (!logged.has(`j${m}.${j.step}`)) {
          logged.add(`j${m}.${j.step}`);
          const tb = metronome.playing ? stepTime(m * params.bpb * 4 + j.step) : null;
          if (tb !== null) logEvent({ type: 'jet', bar: m, quench: j.quench, tBeat: tb }, now);
          const S = jetSums(j.seed, JET_N, j.quench);
          dijetsQA.push({ bar: m, step: j.step, pT1: S.E1, pT2: S.E2, AJ: S.AJ, tBeat: tb }); if (dijetsQA.length > 64) dijetsQA.shift();
          if (j.quench > 0) { wakesQA.push({ bar: m, step: j.step, dir: jetDir, entry: [0, 0, 0], fireballR: Rfb, cs: CS, v: V_JET, speed: SPEED, tBeat: tb }); if (wakesQA.length > 64) wakesQA.shift(); }
        }
        if (j.quench > 0 && tj < WAKE_LIFE + 0.2) {   // the Mach cone: a V behind the absorbed jet, opening at asin(c_s / v)
          // drawn WAKE_L long (bigger than the plasma, so it reads), with a short glowing trail of the last 0.2 s
          const tanA = Math.tan(Math.asin(CS / V_JET));
          const p1 = [1, 0, 0], p2 = [jetDir[1] * p1[2] - jetDir[2] * p1[1], jetDir[2] * p1[0] - jetDir[0] * p1[2], jetDir[0] * p1[1] - jetDir[1] * p1[0]];
          for (const lag of [0, 0.05, 0.1, 0.15, 0.2]) {
            const tl = tj - lag;
            if (tl <= 0 || tl > WAKE_LIFE) continue;
            const apexD = Math.min(SPEED * tl, WAKE_L), grow = 1 + Math.max(0, SPEED * tl - WAKE_L) * 0.15;
            const fade = (1 - tl / WAKE_LIFE) * (0.8 + 0.6 * j.quench) * (1 - lag / 0.25) * 1.8;
            for (let li = 1; li <= 20; li++) {
              const l = apexD * li / 20, r = l * tanA * grow, f = fade * (1 - 0.6 * li / 20) * Math.min(1, li / 5) * (li <= 2 ? 1.6 : 1);
              for (let k = 0; k < 36; k++) {
                const ps = k / 36 * 2 * Math.PI, c = Math.cos(ps), s = Math.sin(ps);
                sprites.push(jetDir[0] * (apexD - l) + (p1[0] * c + p2[0] * s) * r, jetDir[1] * (apexD - l) + (p1[1] * c + p2[1] * s) * r,
                             jetDir[2] * (apexD - l) + (p1[2] * c + p2[2] * s) * r, 1.0 * f, 0.45 * f, 0.12 * f, 7);
              }
            }
          }
        }
        gl.useProgram(trackProg.p);
        setTrackUniforms(vp, ev, tj, 1, fg);
        gl.uniform1ui(trackProg.u.uSeed, j.seed);
        gl.uniform1f(trackProg.u.uJetPhi, j.phi);
        gl.uniform1f(trackProg.u.uQuench, j.quench);
        gl.uniform1i(trackProg.u.uJetN, JET_N);
        gl.uniform1f(trackProg.u.uGain, 0.8 * fg * params.gain);
        gl.bindVertexArray(emptyVao); gl.drawArrays(gl.LINES, 0, 2 * JET_N * TRAIL_K * 2);
        qaState.lastJet = { bar: m, step: j.step, seed: j.seed, phi: j.phi, quench: j.quench, ...jetSums(j.seed, JET_N, j.quench) };
      }
      if (t >= 0) qaState.lastEvent = ev;
      if (beam && t >= 0 && metronome.playing && !logged.has('x' + m)) {   // the bunch crossing (at the IP on the downbeat by construction)
        logged.add('x' + m);
        const tb = stepTime(m * params.bpb * 4);
        if (tb !== null) { logEvent({ type: 'crossing', bar: m, tBeat: tb }, now); logEvent({ type: 'pulse-arrive', bar: m, tBeat: tb }, now); }
      }
    }
    if (logged.size > 400) logged.clear();
    if (!(QA_WIRES && beam)) stringSprites(sprites, L.kick * Travel.lightScale(L.beat.g), L.hat);   // glow at most 2x at any beat gain
    if (sprites.length) {
      for (let i = 3; i < sprites.length; i += 7) { sprites[i] *= fg * params.gain; sprites[i + 1] *= fg * params.gain; sprites[i + 2] *= fg * params.gain; }
      gl.bindBuffer(gl.ARRAY_BUFFER, spriteBuf.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(sprites), gl.DYNAMIC_DRAW);
      gl.useProgram(spriteProg.p); gl.uniformMatrix4fv(spriteProg.u.uVP, false, vp); setBend(spriteProg); gl.uniform1f(spriteProg.u.uScale, H / 160);
      gl.bindVertexArray(spriteBuf.vao); gl.drawArrays(gl.POINTS, 0, sprites.length / 7);
    }
    if (neonDraw) neonDraw();
    gl.disable(gl.BLEND);

    // bloom and tone map
    gl.bindVertexArray(emptyVao);
    const pass = (prog, dst, src, set) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fbo : null);
      gl.viewport(0, 0, dst ? dst.w : CW, dst ? dst.h : CH);
      gl.useProgram(prog.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.t); gl.uniform1i(prog.u.uSrc ?? prog.u.uAcc, 0);
      if (set) set(prog);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    pass(brightProg, rt.b1, rt.acc, p => gl.uniform2f(p.u.uPx, 1 / W, 1 / H));
    for (let k = 0; k < 2; k++) {
      pass(blurProg, rt.b2, rt.b1, p => gl.uniform2f(p.u.uDir, (1 + k) / rt.b1.w, 0));
      pass(blurProg, rt.b1, rt.b2, p => gl.uniform2f(p.u.uDir, 0, (1 + k) / rt.b1.h));
    }
    pass(finalProg, null, rt.acc, p => {
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, rt.b1.t); gl.uniform1i(p.u.uBloom, 1);
      gl.uniform1f(p.u.uFlash, flash * params.gain);
    });
    if (neonDraw) {   // take this frame's wires back out of the trail buffer
      gl.bindFramebuffer(gl.FRAMEBUFFER, rt.acc.fbo); gl.viewport(0, 0, W, H);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.blendEquation(gl.FUNC_REVERSE_SUBTRACT);
      neonDraw();
      gl.blendEquation(gl.FUNC_ADD); gl.disable(gl.BLEND);
    }

    qaState.scene = sec.scene; qaState.bar = n; qaState.drawnTracks = drawn;
    if (QA_WIRES && beam) { if (!ov.dataset.qaw) { ov.dataset.qaw = 1; octx.clearRect(0, 0, ov.width, ov.height); } }
    else if (now - lastOv > 66) { lastOv = now; delete ov.dataset.qaw; drawOverlay(sec, L); }
    // sectionEnergy, not energy: AudioIn.qa makes __qa.energy a getter (the music's energy), and assigning to it threw every frame
    // (the page adds latency and beat)
    qaFrame = { scene: sec.scene, bars, drop: sec.drop, sectionEnergy: sec.energy, drawnTracks: drawn, render: [W, H], screen: [CW, CH],
      lastEvent: qaState.lastEvent && summary(qaState.lastEvent), lastJet: qaState.lastJet, strings: stringsQA(),
      camera: qaState.camera, wakes: wakesQA.slice(), dijets: dijetsQA.slice(), wires: wiresQA, ray: beam ? travel.rayQA : { on: false } };
  }
  function setTrackUniforms(vp, ev, t, mode, fg) {
    const u = trackProg.u, { ein, eout } = basis(ev.psi), A = fireballAxes(ev.fb, ev.fb.th);
    gl.uniformMatrix4fv(u.uVP, false, vp); setBend(trackProg);
    gl.uniform1ui(u.uSeed, ev.seed);
    gl.uniform1f(u.uT, t); gl.uniform1f(u.uTrail, TRAIL_DT); gl.uniform1i(u.uK, TRAIL_K);
    gl.uniform1i(u.uMode, mode); gl.uniform1i(u.uJetN, JET_N);
    gl.uniform1f(u.uSpeed, SPEED); gl.uniform1f(u.uLoss, params.loss); gl.uniform1f(u.uB, B_T);
    gl.uniform1f(u.uEnergy, ev.energy); gl.uniform1f(u.uV2, ev.fb.v2); gl.uniform1f(u.uDet, DET_R);
    gl.uniform1f(u.uJetPhi, 0); gl.uniform1f(u.uQuench, 0);
    gl.uniform3fv(u.uEin, ein); gl.uniform3fv(u.uEout, eout);
    gl.uniform3f(u.uAx, A.x * FBS, A.out * FBS, A.in * FBS);
  }
  function summary(ev) {
    return { bar: ev.n, seed: ev.seed, scene: ev.scene, drop: ev.drop, energy: ev.energy, b: ev.b, psi: ev.psi,
             fireball: { ...ev.fb }, jets: ev.jets.map(j => ({ ...j })) };
  }

  // the overlay: labels and the glueball strip (12's gap, kept small)
  const GLUEBALLS = [{ name: '0++', mev: 1730 }, { name: '2++', mev: 2400 }, { name: '0−+', mev: 2590 }];
  function drawOverlay(sec, L) {
    const c = octx, W = ov.width, H = ov.height, f = px => `600 ${Math.round(px)}px ui-monospace, Menlo, monospace`;
    c.clearRect(0, 0, W, H);
    c.textAlign = 'left'; c.fillStyle = 'rgba(230,236,245,0.85)'; c.font = f(H / 34);
    const ev = qaState.lastEvent;
    let line1 = '', line2 = '';
    if (sec.scene === 'beamline') {
      line1 = 'beamline · the bunches cross on the downbeat';
      line2 = ev ? `Au + Au · b = ${ev.b.toFixed(1)} fm · tracks curl in 0.5 T · calorimeter lights where they land` : 'ring magnets on the beat · focusing on the kick';
    } else if (sec.scene === 'strings') {
      const s = stringsQA();
      line1 = 'string breaking · κ = 1 GeV/fm';
      line2 = `${s.totalBreaks} breaks · every group white`;
    } else if (ev) {
      line1 = `Au + Au · b = ${ev.b.toFixed(1)} fm · T₀ = ${Math.round(ev.fb.T0 * 1000)} MeV`;
      line2 = `hadronize at 156 MeV after ${ev.fb.th.toFixed(1)} fm/c · v₂ = ${ev.fb.v2.toFixed(3)}`;
      if (sec.scene === 'quench' && qaState.lastJet) line2 = `jet quenching · A_J = ${qaState.lastJet.AJ.toFixed(2)}`;
    }
    c.fillText(line1, W * 0.04, H * 0.07);
    c.font = f(H / 48); c.fillStyle = 'rgba(200,212,232,0.6)';
    c.fillText(line2, W * 0.04, H * 0.115);
    // glueball strip
    const x0 = W * 0.62, x1 = W * 0.96, y0 = H * 0.9, hgt = H * 0.06, X = m => x0 + m / 3200 * (x1 - x0);
    c.fillStyle = 'rgba(30,20,50,0.55)'; c.fillRect(X(0), y0 - hgt, X(1730) - X(0), hgt);
    c.fillStyle = 'rgba(200,180,255,0.6)'; c.font = f(H / 60); c.textAlign = 'center';
    c.fillText('gap', (X(0) + X(1730)) / 2, y0 - hgt / 2 + H / 160);
    const lv = [L.kick / Math.max(1, L.beat.g), L.snare, L.hat];   // the bars stay in the strip at any beat gain
    GLUEBALLS.forEach((g, i) => {
      const h = hgt * (0.3 + 0.7 * lv[i]);
      c.fillStyle = 'rgba(255,255,255,0.85)'; c.fillRect(X(g.mev) - W / 400, y0 - h, W / 200, h);
    });
    c.strokeStyle = 'rgba(200,210,230,0.4)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(X(0), y0); c.lineTo(X(3200), y0); c.stroke();
    c.textAlign = 'left'; c.fillStyle = 'rgba(200,210,230,0.5)';
    c.fillText('glueballs, MeV', X(0), y0 + H / 40);
  }

  function init(g, opts) {
    gl = g; ({ params, ov, octx, hud } = opts.params ? opts : hosted);
    if (!gl) fail('WebGL2 is not available in this browser.');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) fail('This GPU cannot render to float textures.');
    BEND_GLSL = `uniform vec2 uBend;
vec4 bendClip(vec4 c) { c.xy += uBend * c.w * (1.0 - exp(-max(c.w, 0.0) / ${Travel.C.BEND_D.toFixed(1)})); return c; }`;
    emptyVao = gl.createVertexArray();
    // Tracks: no buffers. Vertex id → (particle, trail segment, end); the path is closed form.
    trackProg = program(`#version 300 es
precision highp float;
uniform mat4 uVP;
uniform float uT, uTrail, uSpeed, uLoss, uB, uEnergy, uV2, uGain, uDet, uJetPhi, uQuench;
uniform int uK, uMode, uJetN;
uniform vec3 uEin, uEout, uAx;
${HASH_GLSL}
out vec4 vC;
void main() {
  int perP = uK * 2, v = gl_VertexID, i = v / perP, r = v - i * perP, seg = r / 2, e = r - seg * 2;
  float tRaw = uT - float(seg + e) * uTrail, t = max(tRaw, 0.0);
  uint ui = uint(i);
  float pT, phi, eta, q, k = uLoss, bright = 1.0;
  vec3 emit = vec3(0.0);   // x, in, out (world units)
  float u3 = rnd(ui, 3u);
  q = u3 < 0.36 ? -1.0 : (u3 < 0.72 ? 1.0 : 0.0);
  if (uMode == 0) {
    float u0 = rnd(ui, 0u), u1 = rnd(ui, 1u), u2 = rnd(ui, 2u), u4 = rnd(ui, 4u), u5 = rnd(ui, 5u);
    pT = 0.12 * -log(max(u0 * u1, 1e-7)) * 1.6 * (0.85 + 0.3 * uEnergy);
    float phi0 = 6.2831853 * u2;
    phi = phi0 - uV2 * sin(2.0 * phi0);
    eta = (2.0 * u4 - 1.0) * 1.4;
    float rad = 0.75 + 0.25 * u5;
    emit = vec3(uAx.x * tanh(eta) * 0.8, uAx.z * cos(phi) * rad, uAx.y * sin(phi) * rad);
  } else {
    int side = i / uJetN; uint j = uint(i - side * uJetN);
    float fs = float(side), qn = fs * uQuench;
    float u0 = rnd(j, 0u), u1 = rnd(j, 1u), u4 = rnd(j, 4u);
    q = rnd(j, 3u) < 0.36 ? -1.0 : (rnd(j, 3u) < 0.72 ? 1.0 : 0.0);
    pT = (1.0 + 30.0 * u0 * u0 * u0) * (1.0 - qn);
    float wide = 1.0 + 2.5 * qn;
    phi = uJetPhi + fs * 3.14159265 + (u1 - 0.5) * 0.16 * wide;
    eta = (u4 - 0.5) * 0.3 * wide;
    k = uLoss + 0.35 * qn;
    bright = 2.5 * (1.0 - 0.5 * qn);
  }
  float d = uSpeed * t, sT = d / cosh(eta), X, Y, s, alpha = 1.0;
  if (q != 0.0) {
    float r0 = pT / (0.3 * uB), sMax = k > 1e-4 ? 0.995 * r0 / k : 1e9;
    s = min(sT, sMax);
    float th = k > 1e-4 ? -log(1.0 - k * s / r0) / k : s / r0, ee = exp(-k * th), dd = 1.0 + k * k;
    X = r0 * (ee * (sin(th) - k * cos(th)) + k) / dd;
    Y = r0 * (1.0 - ee * (k * sin(th) + cos(th))) / dd;
    alpha *= smoothstep(0.0, 0.12, 1.0 - sT / sMax);
  } else { X = min(sT, uDet * 1.2); Y = 0.0; s = X; bright *= 0.35; }
  float xl = s * sinh(eta), c = cos(phi), sn = sin(phi);
  float tin = emit.y + X * c - q * Y * sn, tout = emit.z + X * sn + q * Y * c;
  vec3 pos = vec3(emit.x + xl, 0.0, 0.0) + uEin * tin + uEout * tout;
  alpha *= 1.0 - smoothstep(uDet, uDet * 1.6, length(vec2(tin, tout)));
  alpha *= (1.0 - smoothstep(1.4, 2.4, uT)) * step(0.0, tRaw) * (1.0 - 0.8 * float(seg + e) / float(uK));
  // tracks leave one point, so their projected density falls as 1/rho: alpha ~ sqrt(rho) keeps the core from piling up
  alpha *= clamp(sqrt((length(vec2(tin, tout)) + 0.05) / 0.6), 0.2, 1.0);
  // colour by charge (+ warm, - cool, neutral pale) and momentum (soft pT deep, hard pT bright)
  float hard = smoothstep(0.15, 1.6, pT);
  vec3 col = q > 0.0 ? mix(vec3(0.95, 0.18, 0.10), vec3(1.0, 0.78, 0.22), hard)
           : (q < 0.0 ? mix(vec3(0.30, 0.20, 1.0), vec3(0.15, 0.85, 1.0), hard) : mix(vec3(0.55, 0.85, 0.45), vec3(0.95, 1.0, 0.7), hard));
  vC = vec4(col * bright, alpha * uGain);
  gl_Position = uVP * vec4(pos, 1.0);
}`, ADD_FS);

    // Fireball: a cloud of glowing points filling the current almond, wobbling like a liquid.
    fireProg = program(`#version 300 es
precision highp float;
uniform mat4 uVP;
uniform vec3 uAxW, uEin, uEout, uCol;
uniform float uBright, uScale, uTime;
${HASH_GLSL}
out vec4 vC;
void main() {
  uint i = uint(gl_VertexID);
  float z = 2.0 * rnd(i, 0u) - 1.0, a = 6.2831853 * rnd(i, 1u), r = pow(rnd(i, 2u), 0.3333);
  vec3 dir = vec3(z, sqrt(1.0 - z * z) * cos(a), sqrt(1.0 - z * z) * sin(a)) * r;
  float w = 0.07;
  dir += w * vec3(sin(uTime * 2.1 + dir.y * 6.0 + dir.z * 3.0), sin(uTime * 1.7 + dir.z * 5.0 + dir.x * 4.0), sin(uTime * 2.3 + dir.x * 5.0 + dir.y * 3.0));
  vec3 pos = vec3(dir.x * uAxW.x, 0.0, 0.0) + uEout * (dir.y * uAxW.y) + uEin * (dir.z * uAxW.z);
  gl_Position = uVP * vec4(pos, 1.0);
  gl_PointSize = clamp(uScale * (0.6 + 0.8 * rnd(i, 3u)) / gl_Position.w, 1.0, 64.0);
  vC = vec4(uCol, uBright);
}`, `#version 300 es
precision highp float;
in vec4 vC;
out vec4 o;
void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float f = exp(-3.0 * dot(p, p)); o = vec4(vC.rgb * vC.a * f, 1.0); }`);

    // Sprites with their own buffer: nucleons, string beads, quarks, hadrons.
    spriteProg = program(`#version 300 es
precision highp float;
uniform mat4 uVP;
uniform float uScale;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 aCol;   // rgb, size
out vec4 vC;
void main() {
  gl_Position = uVP * vec4(aPos, 1.0);
  gl_PointSize = clamp(uScale * aCol.a / gl_Position.w, 1.0, 96.0);
  vC = vec4(aCol.rgb, 1.0);
}`, `#version 300 es
precision highp float;
in vec4 vC;
out vec4 o;
void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float f = exp(-4.0 * dot(p, p)); o = vec4(vC.rgb * f, 1.0); }`);
    lineProg = program(`#version 300 es
precision highp float;
uniform mat4 uVP;
uniform vec4 uColor;
layout(location = 0) in vec3 aPos;
out vec4 vC;
void main() { gl_Position = uVP * vec4(aPos, 1.0); vC = uColor; }`, ADD_FS);

    spriteBuf = dynBuffer([{ loc: 0, size: 3 }, { loc: 1, size: 4 }]);
    detBuf = dynBuffer([{ loc: 0, size: 3 }]);
    (function buildDetector() {   // barrel rings, staves, the inner tracker and the beam pipe
      const v = [], ring = (x, r) => { for (let i = 0; i < 96; i++) { const a = i / 96 * 2 * Math.PI, b = (i + 1) / 96 * 2 * Math.PI; v.push(x, r * Math.cos(a), r * Math.sin(a), x, r * Math.cos(b), r * Math.sin(b)); } };
      for (let x = -3; x <= 3; x += 1) ring(x, DET_R);
      for (const x of [-1, 0, 1]) ring(x, 0.6);
      for (let i = 0; i < 12; i++) { const a = i / 12 * 2 * Math.PI; v.push(-3, DET_R * Math.cos(a), DET_R * Math.sin(a), 3, DET_R * Math.cos(a), DET_R * Math.sin(a)); }
      v.push(-6, 0, 0, 6, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, detBuf.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
      detBuf.count = v.length / 3;
    })();
    // beamline geometry, built once: the pipe wall (8 lines round the ring, open inside the detector), one ring magnet
    // where the camera is on each beat (dipoles, blue), a focusing magnet between beats (quadrupoles, red, kick),
    // and the calorimeter shell round the IP. beamGeo holds [first, count] of each group for drawArrays.
    beamBuf = dynBuffer([{ loc: 0, size: 3 }]);
    (function buildBeamline() {
      const v = [], mark = name => { beamGeo[name] = [v.length / 3, 0]; }, end = name => { beamGeo[name][1] = v.length / 3 - beamGeo[name][0]; };
      const around = (s, r, k = 32) => {   // a circle of radius r round the beam at arclength s
        const { p, t } = ringPoint(s), n1 = [0, 1, 0], n2 = [t[1] * 0 - t[2] * 1, t[2] * 0 - t[0] * 0, t[0] * 1 - t[1] * 0];   // n2 = t × y
        for (let i = 0; i < k; i++) {
          const a = i / k * 2 * Math.PI, b = (i + 1) / k * 2 * Math.PI;
          for (const c of [a, b]) v.push(p[0] + r * (n1[0] * Math.cos(c) + n2[0] * Math.sin(c)), p[1] + r * (n1[1] * Math.cos(c) + n2[1] * Math.sin(c)), p[2] + r * (n1[2] * Math.cos(c) + n2[2] * Math.sin(c)));
        }
      };
      mark('pipe');
      const N = 720;
      for (let w = 0; w < 8; w++) {
        const a = w / 8 * 2 * Math.PI;
        for (let i = 0; i < N; i++) {
          const s0 = i / N * RING_C, s1 = (i + 1) / N * RING_C;
          if (Math.min(Math.abs(((s0 + RING_C / 2) % RING_C) - RING_C / 2), Math.abs(((s1 + RING_C / 2) % RING_C) - RING_C / 2)) < CAL_X + 0.6) continue;   // open in the detector
          for (const s of [s0, s1]) {
            const { p, t } = ringPoint(s), n2 = [-t[2], 0, t[0]];
            v.push(p[0] + PIPE_R * n2[0] * Math.cos(a), p[1] + PIPE_R * Math.sin(a), p[2] + PIPE_R * n2[2] * Math.cos(a));
          }
        }
      }
      end('pipe');
      mark('dipoles');
      for (let k = 1; k < params.bpb; k++) { around(camS(k / params.bpb), PIPE_R * 1.25); around(camS(k / params.bpb) + 0.08, PIPE_R * 1.25); }
      end('dipoles');
      mark('quads');
      for (let k = 0; k < params.bpb; k++) around(camS((k + 0.5) / params.bpb), PIPE_R * 1.1, 4);   // a square: four poles
      end('quads');
      mark('cal');   // the calorimeter shell: rings and staves at CAL_R
      for (let x = -CAL_X; x <= CAL_X + 1e-6; x += CAL_X / 3) around(x, CAL_R, 64);
      for (let i = 0; i < 24; i++) { const a = i / 24 * 2 * Math.PI; v.push(-CAL_X, CAL_R * Math.cos(a), CAL_R * Math.sin(a), CAL_X, CAL_R * Math.cos(a), CAL_R * Math.sin(a)); }
      end('cal');
      gl.bindBuffer(gl.ARRAY_BUFFER, beamBuf.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    })();
    // ---------- beamline neon (#75, user: "make the wires ... shine in neon, change colors and vibe to the beats") ----------
    // Each pipe wire and ring magnet is a thin near-white hot core plus a coloured halo (4 offset passes), additive in HDR,
    // then the page's bloom and tone map. Hue = palette base (steps every bar, new palette per section) + a band that streams
    // along the tube with the camera; on the drop a rainbow sweeps the tube once a beat. Kick: a light ring launched from the
    // camera arrives at the IP exactly on the next downbeat. Bass (the kick's slow envelope): tube radius +2 %, halo width
    // ±30 %, wires vibrate as a standing wave (amplitude ≤ 3 % of the radius). Hats: shimmer. Snare: magnets flash in the
    // complementary colour.
    neonProg = program(`#version 300 es
precision highp float;
uniform mat4 uVP;
uniform float uT, uBase, uBreath, uWob, uHat, uKick, uSnare, uDrop, uSweep, uCamS, uC, uFg, uGlow, uShift, uHalo;
uniform vec4 uPulse, uPulseA;
uniform vec2 uOff;
layout(location = 0) in vec3 aC;   // the beam axis point
layout(location = 1) in vec3 aN;   // out from the axis, length = radius
layout(location = 2) in vec2 aS;   // arclength, kind (0 wire, 1 ring magnet)
out vec4 vC;
vec3 hue(float h) { return clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
void main() {
  float s = aS.x, kind = aS.y, ds = mod(s - uCamS, uC);
  float wob = kind < 0.5 ? uWob * sin(6.2831853 * s / 3.0) * sin(uT * 37.7) : 0.0;   // a plucked standing wave
  gl_Position = uVP * vec4(aC + aN * (uBreath + wob), 1.0);
  gl_Position.xy += uOff * gl_Position.w;
  float h = uBase + 0.11 * sin(6.2831853 * (s - 3.0 * uT) / 14.0);   // bands stream along +s, ±40° round the base
  h += uDrop * fract(ds / 30.0 - uSweep);
  if (kind > 0.5) h += 0.5;
  vec3 c = hue(h);
  float pulse = 0.0;
  for (int i = 0; i < 4; i++) { float d = (ds - uPulse[i]) / 0.6; pulse += uPulseA[i] * exp(-d * d); }
  float I = kind < 0.5 ? 0.55 * (1.0 + 0.5 * uKick) * (1.0 + 0.35 * uHat * sin(53.0 * s + 140.0 * uT)) + 2.6 * pulse
                       : 0.8 + 2.4 * uSnare + 1.2 * pulse;
  // a thick tube in three layers, a gradient across it: white-hot core, the hue, then an outer halo shifted round the
  // colour wheel by uShift (which swings with the beat), all swelling with the bass (uHalo)
  vec3 col = uGlow < 0.5 ? mix(c, vec3(1.0), 0.5) * 0.6
           : uGlow < 1.5 ? c * 0.16 * uHalo
           : hue(h + uShift) * 0.075 * uHalo;
  vC = vec4(col * I * uFg, 1.0);
}`, ADD_FS);
    neonBuf = dynBuffer([{ loc: 0, size: 3 }, { loc: 1, size: 3 }, { loc: 2, size: 2 }]);
    (function buildNeon() {
      const v = [], put = (s, a, r, kind) => {   // the point at arclength s, angle a round the axis, radius r
        const { p, t } = ringPoint(s), n2 = [-t[2], 0, t[0]];
        v.push(p[0], p[1], p[2], r * n2[0] * Math.cos(a), r * Math.sin(a), r * n2[2] * Math.cos(a), s, kind);
      };
      const N = 1440, wrap = s => Math.abs(((s + RING_C / 2) % RING_C) - RING_C / 2);
      for (let w = 0; w < 8; w++) {
        const a = w / 8 * 2 * Math.PI;
        for (let i = 0; i < N; i++) {
          const s0 = i / N * RING_C, s1 = (i + 1) / N * RING_C;
          if (Math.min(wrap(s0), wrap(s1)) < CAL_X + 0.6) continue;   // open in the detector
          put(s0, a, PIPE_R, 0); put(s1, a, PIPE_R, 0);
        }
      }
      for (let k = 1; k < params.bpb; k++) for (const ds of [0, 0.08]) {
        const s = camS(k / params.bpb) + ds;
        for (let i = 0; i < 48; i++) { put(s, i / 48 * 2 * Math.PI, PIPE_R * 1.25, 1); put(s, (i + 1) / 48 * 2 * Math.PI, PIPE_R * 1.25, 1); }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, neonBuf.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
      neonBuf.count = v.length / 8;
    })();
    QA_WIRES = new URLSearchParams(location.search).get('qa') === 'wires';
    // ---------- travel mode's plasma ray (18-travel.js): a thin steady beam on the tube's axis ahead of the camera ----------
    // A white-lavender core and a violet halo (offset passes, as the neon wires), the same brightness all along it (fading in
    // past the camera and out far ahead): no texture, no flow. uI = the envelope (kick, bass), uOff the layer's pixel offset.
    rayProg = program(`#version 300 es
precision highp float;
uniform mat4 uVP;
uniform vec2 uOff;
uniform float uCamS, uC, uLen, uI, uLayer;
layout(location = 0) in vec3 aP;
layout(location = 1) in float aS;
out vec4 vC;
void main() {
  gl_Position = uVP * vec4(aP, 1.0);
  gl_Position.xy += uOff * gl_Position.w;
  float ds = mod(aS - uCamS, uC);
  float f = smoothstep(0.5, 1.5, ds) * (1.0 - smoothstep(0.55 * uLen, uLen, ds));
  vec3 col = uLayer < 0.5 ? vec3(0.92, 0.88, 1.0) : (uLayer < 1.5 ? vec3(0.55, 0.45, 1.0) * 0.3 : vec3(0.35, 0.25, 0.9) * 0.12);
  vC = vec4(col * uI * f, 1.0);
}`, ADD_FS);
    rayBuf = dynBuffer([{ loc: 0, size: 3 }, { loc: 1, size: 1 }]);
    (function buildRay() {
      const v = [], N = 1440;
      for (let i = 0; i < N; i++) for (const s of [i / N * RING_C, (i + 1) / N * RING_C]) { const { p } = ringPoint(s); v.push(p[0], p[1], p[2], s); }
      gl.bindBuffer(gl.ARRAY_BUFFER, rayBuf.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
      rayBuf.count = v.length / 4;
    })();
    travel.ray = Travel.rayCreate();
    decayProg = program(FULL_VS, `#version 300 es
precision highp float;
out vec4 o;
void main() { o = vec4(0.0); }`);
    brightProg = program(FULL_VS, `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uPx;
in vec2 vUv;
out vec4 o;
void main() {
  vec3 c = texture(uSrc, vUv + uPx * vec2(-1, -1)).rgb + texture(uSrc, vUv + uPx * vec2(1, -1)).rgb
         + texture(uSrc, vUv + uPx * vec2(-1, 1)).rgb + texture(uSrc, vUv + uPx * vec2(1, 1)).rgb;
  c *= 0.25;
  o = vec4(max(c - 0.25, 0.0), 1.0);
}`);
    blurProg = program(FULL_VS, `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uDir;
in vec2 vUv;
out vec4 o;
void main() {
  vec3 c = texture(uSrc, vUv).rgb * 0.227;
  c += (texture(uSrc, vUv + uDir * 1.385).rgb + texture(uSrc, vUv - uDir * 1.385).rgb) * 0.316;
  c += (texture(uSrc, vUv + uDir * 3.231).rgb + texture(uSrc, vUv - uDir * 3.231).rgb) * 0.070;
  o = vec4(c, 1.0);
}`);
    finalProg = program(FULL_VS, `#version 300 es
precision highp float;
uniform sampler2D uAcc, uBloom;
uniform float uFlash;
in vec2 vUv;
out vec4 o;
void main() {
  vec3 c = texture(uAcc, vUv).rgb + 0.9 * texture(uBloom, vUv).rgb + uFlash * vec3(0.9, 0.85, 0.8);
  // tone map on the brightest channel, so a dense core keeps its hue instead of every channel saturating to
  // white; the white point is 0.97, so no pixel clips, and only the hottest cores lean a little towards white
  float m = max(max(c.r, c.g), c.b), g = 0.97 * (1.0 - exp(-1.2 * m));
  c = m > 1e-6 ? c * (g / m) : vec3(0.0);
  c = mix(c, vec3(g), 0.25 * smoothstep(0.8, 0.97, g));
  float vig = smoothstep(1.3, 0.3, length(vUv - 0.5) * 1.5);
  o = vec4(pow(c, vec3(0.9)) * (0.7 + 0.3 * vig), 1.0);
}`);
  }

  // the page has no triggers
  const press = () => false, release = () => false;
  // the page never disposes; the shape's dispose frees what init made
  function dispose() {
    if (!gl) return;
    for (const p of [trackProg, fireProg, spriteProg, lineProg, neonProg, rayProg, decayProg, brightProg, blurProg, finalProg]) if (p) gl.deleteProgram(p.p);
    for (const b of [spriteBuf, detBuf, beamBuf, neonBuf, rayBuf]) if (b) { gl.deleteBuffer(b.buf); gl.deleteVertexArray(b.vao); }
    if (emptyVao) gl.deleteVertexArray(emptyVao);
    for (const k of ['acc', 'b1', 'b2']) if (rt[k]) { gl.deleteTexture(rt[k].t); gl.deleteFramebuffer(rt[k].fbo); rt[k] = null; }
    rt.w = rt.h = 0;
    gl = null;
  }
  const qaApi = {
    B: B_T, Tc: T_C, kappa: KAPPA, mq: MQ, fbs: FBS, speed: SPEED, jetN: JET_N,
    rnd, pcg, event: n => { const ev = eventFor(n); return ev && summary(ev); },
    trackParams: (seed, i, energy = 1, v2 = 0) => trackParams(seed, i, { energy, fb: { v2 } }),
    trackPos: (bar, i, t) => { const ev = eventFor(bar); return ev ? trackPos(ev, i, t) : null; },
    helix, jetSums, fireballAt: (bar, tfm) => { const ev = eventFor(bar); return ev ? { axes: fireballAxes(ev.fb, tfm), T: fireballT(ev.fb, tfm) } : null; },
    loss: () => params.loss,
    bunchPos, ringPoint, camS, ringR: RING_R, pipeR: PIPE_R, calR: CAL_R, cs: CS,
  };
  return {
    init, resize, frame, press, release, dispose, travel, usePage: p => { hosted = p; },
    qa: { get frame() { return qaFrame; }, events, api: qaApi },
  };
}

export default createScene();

// ---------- the scene host's adapter (docs/CELLULAR_VIZ_BRIEF_SCENE_HOST.md, stage 2; the shape host/adapters.js
// checks): scene.html?s=18-little-bang runs this module as 18-little-bang.html does. Everything here is copied from
// that page's module script; the page stays as it is. Per-run state is kept by the run's params object (the host's
// live settings object, which the clock reads: the page's own options are parsed into it, as the page does).
// Seed: the page's rule, ?seed= as given (any number), else 1; never random, never written to the address bar.
// The page's panel (scene buttons, bars / tracks / glow / trails / dE/dx sliders, Copy setup) is not built: scene.html
// has the host's panel (Play, Mute, Fullscreen, the speed macro, BPM); the URL options stay.
const HOST_SCENES = ['collide', 'beamline', 'quench', 'strings'];
const hostRuns = new WeakMap();
const hostRun = params => { let r = hostRuns.get(params); if (!r) hostRuns.set(params, r = { qaKnobs: new Map(), qaBeatG: null, clockStart: 0, clock: null, first: true }); return r; };
export const HOST = {
  title: '18 · Little Bang', hudName: '18 little bang', surface: 'collider',
  theme: { text: '#e8eef5', h3: '#9fb0c3', label: '#9fb0c3', border: '#2a3647', button: '#121a26', on: '#24496b', onBorder: '#4f86b8', link: '#7fb4e6' },
  // the drop: the last 2 bars of each ?bars section (8 by default); setup puts the page's own hook, which follows ?bars
  ownEnergy: true,   // beforeFrame calls audio.read(), as the page does: the loop must not step the energy as well (#482)
  drop: [8, 6], lanes: ['kick', 'snare', 'hat'], knobs: {}, macroAliases: [], detail: [],
  // the page's URL options (after the host's: these are the page's rules, so they win), its label overlay, the page's
  // parts for init, its drop hook and its clock start (Play and Stop both restart the free-running bars)
  setup({ q, now, win, doc, params, scene }) {
    const run = hostRun(params);
    Object.assign(run, { win, scene, canvas: doc.getElementById('c'), clockStart: now() });
    Object.assign(params, { scene: 'auto', bars: 8, lead: 0, seed: 1, res: 'cap', n: 30000, gain: 1, tau: 0.08, loss: 0.06 });
    if (q('scene') && (q('scene') === 'auto' || HOST_SCENES.includes(q('scene')))) params.scene = q('scene');
    for (const k of ['bars', 'bpm', 'n', 'gain', 'tau', 'loss', 'lead', 'seed']) { const v = parseFloat(q(k)); if (Number.isFinite(v)) params[k] = v; }
    if (q('res') === 'native') params.res = 'native';
    params.n = Math.max(1000, Math.min(1000000, Math.round(params.n)));
    params.muted = q('muted') === '1';
    params.speedKnob = (() => { const k = parseInt(q('speedKnob'), 10); return k >= 1 && k <= 8 ? k : 0; })();
    params.speed = (() => { const v = parseFloat(q('speed')); return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : Travel.C.SPEED_DEFAULT; })();
    scene.travel.on = params.speedKnob > 0 || q('travel') === '1';
    { const n = parseInt(q('beatKnob'), 10), g = parseFloat(q('beatGain'));
      params.beatKnob = n >= 1 && n <= 8 ? n : 1; params.beatGain = Number.isFinite(g) ? Math.max(0, Math.min(Travel.C.BEAT_G_MAX, g)) : null; }
    // the label overlay (#ov on the page): a second canvas over the scene's, under the HUD
    const wrap = doc.getElementById('wrap'), hud = doc.getElementById('hud');
    const ov = doc.createElement('canvas'); ov.id = 'ov'; ov.style.pointerEvents = 'none';
    if (wrap) { if (hud && typeof wrap.insertBefore === 'function') wrap.insertBefore(ov, hud); else wrap.appendChild(ov); }
    run.ov = ov;
    scene.usePage({ params, ov, octx: ov.getContext('2d'), hud });
    win.__qaNextDrop = b => win.__qaSectionDrop(Math.floor(b), params.bars, Math.max(1, params.bars - 2));
    const play = doc.getElementById('play');
    if (play && typeof play.addEventListener === 'function') play.addEventListener('click', () => { run.clockStart = now(); });
    return null;
  },
  // the page's frame: the rest of its resize (the overlay's size, scene.resize every frame), the clock's lanes and
  // audio-in's levels (the clock's look-ahead read under ?lead), the beat gain (18-travel.js), the page's bars
  beforeFrame(input, { t, audio, clock, params }) {
    const run = hostRun(params), win = run.win, canvas = run.canvas, ov = run.ov;
    run.clock = clock;
    if (run.first) {
      run.first = false;
      // the host's __qa and __modules are filled once at start, AudioIn.qa last; the page's events are its sync log then
      // the clock's hits and jumps, and its modules its ISF inputs, so they are put back here, once (rows are configurable)
      Object.defineProperty(win.__qa, 'events', { get: () => [...run.scene.qa.events, ...win.Clock.qaEvents(clock)], configurable: true, enumerable: true });
      win.__modules = Object.fromEntries(Object.entries(MODULES).map(([k, m]) => [k, { inputs: m.inputs }]));
    }
    const dpr = Math.min(win.devicePixelRatio || 1, 2);
    const ow = Math.round(canvas.clientWidth * Math.min(dpr, 1.5)), oh = Math.round(canvas.clientHeight * Math.min(dpr, 1.5));
    if (ov.width !== ow || ov.height !== oh) { ov.width = ow; ov.height = oh; }
    run.scene.resize(canvas.width, canvas.height);
    const L0 = Object.assign(clock.read(params.lead / 1000), params.lead ? {} : audio.read());
    const L = Travel.beatLanes(run.qaBeatG !== null ? run.qaBeatG : Travel.beatGainOf(clock, params.beatKnob || 1, params.beatGain), L0);
    const bars = Math.max(0, clock.playing && L.bars >= 0 ? L.bars : (t - run.clockStart) / 1000 * params.bpm / 60 / params.bpb) + (win.__qaShift || 0);
    win.__qaNowBars = bars;
    run.beat = { ...L.beat, knob: params.beatKnob, fixed: params.beatGain, fake: run.qaBeatG };
    run.latency = clock.latency();
    const readKnob = n => (n ? (run.qaKnobs.has(n) ? run.qaKnobs.get(n) : Travel.knobOf(clock, n)) : null);
    return { now: t, L0, L, bars, clock, readKnob };
  },
  hud: () => '',
  hudLine({ playing, params, clock, fps }) {
    const f = hostRun(params).scene.qa.frame;
    const state = playing ? '▶' : (clock.ctx ? '■' : 'tap ▶ Play');
    return `Little Bang · ${f.scene} · ${f.drop ? 'DROP' : 'build-up'} · ${params.bpm} bpm · ${state}\n` +
      `${f.drawnTracks.toLocaleString()} tracks drawn · ${f.render[0]}×${f.render[1]}${f.render[0] !== f.screen[0] ? ` → ${f.screen[0]}×${f.screen[1]}` : ''} · ${fps} fps`;
  },
  // the page's rows: the maths, QA's stand-ins, and each frame's rows (live getters where the page copies them each frame)
  qa: ({ S, params }) => {
    const run = hostRun(params), fr = k => () => (S.frame ? S.frame[k] : undefined), rows = {};
    for (const k of ['scene', 'bars', 'drop', 'sectionEnergy', 'drawnTracks', 'render', 'screen', 'lastEvent', 'lastJet', 'strings', 'camera', 'wakes', 'dijets', 'wires', 'ray'])
      Object.defineProperty(rows, k, { get: fr(k), enumerable: true, configurable: true });
    return Object.defineProperties(Object.assign(rows, S.api, {
      fakeKnob: (n, v) => { const k = Math.round(+n); if (!(k >= 1 && k <= 8)) return false; if (v === null || v === undefined) run.qaKnobs.delete(k); else run.qaKnobs.set(k, Math.max(0, Math.min(1, +v))); return true; },
      targetAt: (b, seed = params.seed) => Travel.targetAt(b, seed),
      fakeBeatGain: g => { run.qaBeatG = g === null || g === undefined || !Number.isFinite(+g) ? null : Math.max(0, Math.min(Travel.C.BEAT_G_MAX, +g)); return run.qaBeatG; },
    }), {
      latency: { get: () => run.latency, enumerable: true, configurable: true },
      beat: { get: () => run.beat, enumerable: true, configurable: true },
    });
  },
};
