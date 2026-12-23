// Flow Lab's vorticity confinement at the controls' ends (#569's ends run, the user's "go with engine fix", 23 Dec).
// The box's run blew kh and plume up at "all 1" and "wild": at a snare's curl burst the confinement's gain per step,
// curl * (1 + 2 * burst * T.curl) * dtSim * P, is the product of four controls (curl, energy, beat, speed) and reached
// 13 (kh) and 17 (plume); the field went from a mean speed of 300 to 40000 within 0.2 s of every snare. The engine
// holds that gain per step at CONFINE_MAX (13-flow-lab-engine.mjs). Here, in node, from the controls through the music
// to the engine's vort pass on a stand-in GL: the middle and every control's end alone reach the vort pass with their
// own numbers to the bit (the frozen records and the single ends' look stay), and no combination's gain per step
// passes the ceiling. A held step, and the CONFINE_HOLD steps after it, get CONFINE_ITERS projection iterations (the
// user's rulings 2 and 2b); every other step the page's count. Whether that keeps the field bounded is the GPU's to
// say: qa/check-13-ends.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as ENGINE from '../../../experiments/13-flow-lab-engine.mjs';
import * as CTL from '../../../experiments/13-flow-lab-controls.mjs';
import * as RECIPES from '../../../experiments/13-flow-lab-recipes.mjs';
import * as MUSIC from '../../../experiments/13-flow-lab-music.mjs';
import * as SET from '../../../experiments/13-flow-lab-set.mjs';
import { RECIPE_NAMES } from '../../../experiments/13-flow-lab.mjs';

// 2: the ceiling as the ends run found it (the engine's own, once it has one)
const MAX = ENGINE.CONFINE_MAX ?? 2, ITERS = ENGINE.CONFINE_ITERS ?? 48, HOLD = ENGINE.CONFINE_HOLD ?? 30;
const SETTINGS = { bpm: 120, fNat: 1.2081, Uref: 219, omega: 1.85, lock: undefined, morphBars: 8 };
const OWN = CTL.RANGE_NAMES.filter(n => n !== 'beat');

// a stand-in WebGL2 that keeps each draw's program and uniforms (enough for createFluid and step)
function standInGL() {
  let id = 0, program = null;
  const draws = [], C = { COMPILE_STATUS: 1, LINK_STATUS: 2, ACTIVE_UNIFORMS: 3, FRAMEBUFFER_COMPLETE: 4, TEXTURE0: 33984 };
  const UNIFORM = /uniform\s+(?:highp\s+)?\w+\s+([^;]+);/g;
  const names = p => p.src.flatMap(s => [...s.matchAll(UNIFORM)].flatMap(m => m[1].split(',').map(n => n.trim().replace(/\[.*\]$/, '[0]'))));
  const own = {
    createProgram: () => ({ id: ++id, src: [] }), createShader: () => ({ id: ++id }), shaderSource: (s, src) => { s.src = src; },
    attachShader: (p, s) => { p.src.push(s.src); }, getShaderParameter: () => true, getProgramParameter: (p, k) => (k === C.ACTIVE_UNIFORMS ? names(p).length : true),
    getActiveUniform: (p, i) => ({ name: names(p)[i] }), getUniformLocation: (p, n) => ({ n }), useProgram: p => { program = p; p.v = {}; },
    checkFramebufferStatus: () => C.FRAMEBUFFER_COMPLETE, getExtension: n => (n === 'EXT_disjoint_timer_query_webgl2' ? null : {}),
    drawArrays: () => { draws.push({ p: program, u: { ...program.v } }); },
  };
  const gl = new Proxy(own, { get(t, k) {
    if (typeof k !== 'string') return undefined;
    if (k in t) return t[k];
    if (k in C) return C[k];
    if (/^[A-Z0-9_]+$/.test(k)) return k;
    if (k.startsWith('uniform')) return (loc, ...a) => { if (loc) program.v[loc.n] = a.length === 1 ? a[0] : a; };
    if (k.startsWith('create')) return () => ({ id: ++id });
    return () => {};
  } });
  return { gl, draws };
}

// one step of a recipe with these values (0..1 by name) and beat gain g, at a snare's curl burst at its peak (burst 1,
// the clock confident) for a recipe whose music raises one (kh, plume; the others' snare is a splat or nothing): the step's input as the page builds it (13-flow-lab.mjs draw), then the engine's step. ->
// the input's curl and dt, every vort pass's uCurlK and uDt, and the projection's iterations (the page asked 16)
function newFluid() {
  const { gl, draws } = standInGL(), fluid = ENGINE.createFluid(gl);
  fluid.allocate(1920, 1080, 256);
  return { fluid, draws };
}
function stepAt(recipe, values, g = 1, on = newFluid()) {
  const { fluid, draws } = on;
  const R = RECIPES.clone(RECIPES.PRESETS[recipe]), st = { cur: R, next: null, morphStart: 0 };
  const eff = RECIPES.effective(st, SETTINGS, 0), A = CTL.apply(eff, R, values);
  eff.params = A.params; eff.palette = A.palette;
  const T = SET.beatTerms(g);
  if (A.C.E !== 1) for (const k of ['pulse', 'nudge', 'curl', 'splat', 'speed']) T[k] *= A.C.E;
  Object.assign(st, { C: A.C, T, kickPulse: 1, curlBurst: Object.values(R.music).includes('curl') ? 1 : 0, speedPulse: 1, sourcesOn: true, simTime: 1, beats: 1.3 });
  const dt = (1 / 60) * A.C.P;
  const { inp } = MUSIC.stepInput(eff, st, { settings: SETTINGS, F: fluid.F, dt, bars: 0, strouhal: () => MUSIC.strouhal(R, fluid.F.simH, SETTINGS) });
  inp.iters = 16;
  draws.length = 0;
  fluid.step(inp);
  const vort = draws.filter(d => d.p === fluid.P.vort.p).map(d => ({ K: d.u.uCurlK, dt: d.u.uDt }));
  const iters = draws.filter(d => d.p === fluid.P.pressure.p).length / 2;   // red and black per iteration
  return { curl: inp.curl, dt: inp.dt, vort, iters };
}

// the cases of qa/check-13-ends.mjs: the middle, each range alone at 0 and 1 (beat through g 0 and 3), all 0, all 1, wild
const all = v => Object.fromEntries(OWN.map(n => [n, v]));
const SINGLE = [['middle', {}, 1], ['beat 0', {}, 0], ['beat 1', {}, 3], ...OWN.flatMap(n => [0, 1].map(v => [`${n} ${v}`, { [n]: v }, 1]))];
const TOGETHER = [['all 0', all(0), 0], ['all 1', all(1), 3], ['wild', { curl: 1, energy: 1, wind: 1, size: 1, speed: 1, thick: 0, fade: 0 }, 3]];

test('flow-lab confinement: the middle and every end alone reach the vort pass with their own gain, to the bit', () => {
  for (const r of RECIPE_NAMES) for (const [name, values, g] of SINGLE) {
    const s = stepAt(r, values, g);
    if (r === 'curl') { assert.deepEqual(s.vort, [], `${r} ${name}: the pure curl engine confines nothing`); continue; }
    assert.ok(s.curl * s.dt <= MAX, `${r} ${name}: asks ${(s.curl * s.dt).toFixed(3)} per step, inside the ceiling`);
    assert.deepEqual(s.vort, [{ K: s.curl, dt: s.dt }], `${r} ${name}: one vort pass with the step's own curl and dt`);
    assert.equal(s.iters, 16, `${r} ${name}: the page's iterations`);
  }
});

test('flow-lab confinement: no combination passes the ceiling per step (and kh, plume asked more)', () => {
  for (const r of RECIPE_NAMES) for (const [name, values, g] of TOGETHER) {
    const s = stepAt(r, values, g);
    if (r === 'curl') continue;
    assert.equal(s.vort.length, 1, `${r} ${name}: one vort pass (no extra GPU work)`);
    const [{ K, dt }] = s.vort;
    assert.equal(dt, s.dt, `${r} ${name}: the step's dt`);
    assert.ok(K * dt <= MAX * (1 + 1e-9), `${r} ${name}: ${(K * dt).toFixed(2)} per step, held at ${MAX}`);
    assert.ok(K > 0, `${r} ${name}: still confined`);
    if (s.curl * s.dt <= MAX) {
      assert.equal(K, s.curl, `${r} ${name}: inside the ceiling, its own gain`);
      assert.equal(s.iters, 16, `${r} ${name}: inside the ceiling, the page's iterations`);
    } else assert.equal(s.iters, ITERS, `${r} ${name}: held, so ${ITERS} iterations (the user's rulings 2, 2b)`);
  }
  // not vacuous: the two that blew up asked far more than the ceiling (13 and 17 per step at all 1)
  for (const [r, asked] of [['kh', 13], ['plume', 17.3]]) {
    const s = stepAt(r, all(1), 3);
    assert.ok(Math.abs(s.curl * s.dt - asked) < 0.1, `${r} all 1 asks ${(s.curl * s.dt).toFixed(2)} per step`);
    assert.ok(Math.abs(s.vort[0].K * s.vort[0].dt - MAX) < 1e-9, `${r} all 1: held at the ceiling, not below it`);
  }
});

test('flow-lab confinement: after a held step, the next CONFINE_HOLD steps keep the raised iterations, then the page\'s', () => {
  for (const r of ['kh', 'plume']) {
    const on = newFluid();
    assert.equal(stepAt(r, {}, 1, on).iters, 16, `${r}: the middle first, the page's count`);
    assert.equal(stepAt(r, all(1), 3, on).iters, ITERS, `${r} all 1: held`);
    for (let i = 1; i <= HOLD; i++) assert.equal(stepAt(r, {}, 1, on).iters, ITERS, `${r}: step ${i} after the held one`);
    assert.equal(stepAt(r, {}, 1, on).iters, 16, `${r}: ${HOLD + 1} steps after, the page's count again`);
    assert.equal(stepAt(r, all(1), 3, on).iters, ITERS, `${r} all 1 again: held again`);
  }
});
