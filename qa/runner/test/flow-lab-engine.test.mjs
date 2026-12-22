// Flow Lab's engine on its own (docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, stage 4): createFluid from
// experiments/13-flow-lab-engine.mjs against a stand-in WebGL2, with no page. Three things: allocate and dispose leave
// no GL object behind; a step with no forces keeps a still fluid still; the mask has a solid where an obstacle is given.
//
// The stand-in cannot run the shaders, so "still" is checked on the wiring, not on the shaders' arithmetic (the real
// pixels and divergence are qa/check-13.mjs's, on the box's GPU): each texture is either zero or written. A target starts
// zero (texImage2D with no data, then clear); a pass writes its target as written when a field it samples is written
// (the mask, uSolidT, is geometry, not a field) or when the pass adds something of its own (a splat's value, a source's
// colour, a force); otherwise zero. A blit copies the state; a read-back gives 0 for zero and 1 for written.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFluid, isPureCurl } from '../../../experiments/13-flow-lab-engine.mjs';

const UNIFORM = /uniform\s+(?:(?:lowp|mediump|highp)\s+)?(\w+)\s+([^;]+);/g;
const nonzero = v => (ArrayBuffer.isView(v) || Array.isArray(v) ? Array.from(v).some(x => x !== 0) : v !== 0 && v !== undefined);

// what a pass adds of its own, by the engine's program name, from its uniforms (u: name → value)
const ADDS = {
  splat: u => nonzero(u.uValue),
  sources: u => u.uN > 0 && nonzero(Array.from(u.uC || []).slice(0, 3 * u.uN)),
  forces: u => (u.uDt !== 0 && nonzero(u.uWind)) || (u.uCurlEng > 0 && nonzero(u.uCurlSpeed)) || (u.uKH > 0 && nonzero(u.uKHU))
    || (u.uInflow > 0 && nonzero(u.uU)) || (u.uDt !== 0 && nonzero(u.uLock && u.uLock[3]) && nonzero(u.uLockS)),
};

function standInGL() {
  const live = new Set(), made = {}, freed = {}, log = [], errors = [];
  let id = 0, program = null, unit = 0, fb = { FRAMEBUFFER: null, READ_FRAMEBUFFER: null, DRAW_FRAMEBUFFER: null }, tex2d = null;
  const units = [], names = new Map();   // program object → the engine's name for it (set by the test)
  const C = { TEXTURE0: 33984, COMPILE_STATUS: 'COMPILE_STATUS', LINK_STATUS: 'LINK_STATUS', ACTIVE_UNIFORMS: 'ACTIVE_UNIFORMS', FRAMEBUFFER_COMPLETE: 'FRAMEBUFFER_COMPLETE' };
  const declared = p => p.shaders.flatMap(s => [...(s.src || '').matchAll(UNIFORM)].flatMap(m => m[2].split(',').map(n => ({ type: m[1], name: n.trim().replace(/\[.*\]$/, '[0]') }))));
  const make = kind => () => { const o = { kind, id: ++id }; live.add(o); made[kind] = (made[kind] || 0) + 1; if (kind === 'Program') o.shaders = []; if (kind === 'Texture') o.state = 'zero'; return o; };
  const del = kind => o => {
    if (!o) return;
    if (!live.has(o)) { errors.push(`delete${kind} of #${o.id}, not live (twice?)`); return; }
    live.delete(o); freed[kind] = (freed[kind] || 0) + 1;
  };
  const target = which => fb[which] && fb[which].tex;
  const own = {
    createTexture: make('Texture'), createFramebuffer: make('Framebuffer'), createProgram: make('Program'), createShader: make('Shader'),
    createVertexArray: make('VertexArray'), createQuery: make('Query'), createBuffer: make('Buffer'),
    deleteTexture: del('Texture'), deleteFramebuffer: del('Framebuffer'), deleteProgram: del('Program'), deleteShader: del('Shader'),
    deleteVertexArray: del('VertexArray'), deleteQuery: del('Query'), deleteBuffer: del('Buffer'),
    getExtension: name => (name === 'EXT_disjoint_timer_query_webgl2' ? null : {}),
    shaderSource: (s, src) => { s.src = src; }, compileShader() {}, getShaderParameter: () => true, getShaderInfoLog: () => '',
    attachShader: (p, s) => { p.shaders.push(s); }, linkProgram() {}, getProgramInfoLog: () => '',
    getProgramParameter: (p, k) => (k === C.ACTIVE_UNIFORMS ? declared(p).length : true),
    getActiveUniform: (p, i) => ({ name: declared(p)[i].name, size: 1, type: 0 }),
    getUniformLocation: (p, n) => ({ p, name: n, sampler: declared(p).some(d => d.name.replace('[0]', '') === n && d.type === 'sampler2D') }),
    useProgram: p => { program = p; p.values = p.values || {}; },
    bindFramebuffer: (which, f) => { if (which === 'FRAMEBUFFER') fb.FRAMEBUFFER = fb.READ_FRAMEBUFFER = fb.DRAW_FRAMEBUFFER = f; else fb[which] = f; },
    bindTexture: (k, t) => { tex2d = t; units[unit] = t; },
    activeTexture: u => { unit = u - C.TEXTURE0; },
    texImage2D: () => { if (tex2d) tex2d.state = 'zero'; },
    framebufferTexture2D: (a, b, c, t) => { fb.FRAMEBUFFER.tex = t; },
    checkFramebufferStatus: () => C.FRAMEBUFFER_COMPLETE,
    clear: () => { const t = target('DRAW_FRAMEBUFFER'); if (t) t.state = 'zero'; },
    blitFramebuffer: () => { target('DRAW_FRAMEBUFFER').state = target('READ_FRAMEBUFFER').state; },
    readPixels: (x, y, w, h, f, type, out) => { out.fill(target('READ_FRAMEBUFFER').state === 'written' ? 1 : 0); },
    drawArrays: () => {
      const t = target('DRAW_FRAMEBUFFER');
      if (!t) return;   // the canvas
      const name = names.get(program), u = program.values;
      const fieldIn = Object.entries(u).some(([n, v]) => v && v.sampler && n !== 'uSolidT' && units[v.unit] && units[v.unit].state === 'written');
      t.state = fieldIn || (ADDS[name] ? ADDS[name](u) : false) ? 'written' : 'zero';
      log.push(['draw', name, t, { ...u }]);
    },
  };
  const gl = new Proxy(own, {
    get(t, k) {
      if (typeof k !== 'string') return undefined;
      if (Object.prototype.hasOwnProperty.call(t, k)) return t[k];
      if (k in C) return C[k];
      if (/^[A-Z0-9_]+$/.test(k)) return k;
      if (k.startsWith('uniform')) {
        return (loc, ...a) => {
          if (!loc) return;
          const v = a.length === 1 ? a[0] : a;
          program.values[loc.name] = loc.sampler ? { sampler: true, unit: v } : (ArrayBuffer.isView(v) ? Array.from(v) : v);
        };
      }
      return () => {};   // viewport, clearColor, texParameteri, bindVertexArray, …
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  return { gl, live, made, freed, log, errors, names };
}

function fluidOn(S) {
  const fluid = createFluid(S.gl);
  const name = () => { for (const [k, v] of Object.entries(fluid.P)) S.names.set(v.p, k); };
  name();
  return { fluid, step: inp => { fluid.step(inp); name(); } };   // advectMix is made on its first use
}

// a step's input with nothing in it: no force, no source, no heat, no obstacle
const NO_FORCES = { wind: 0, noiseScale: 3, octaves: 3, seed: 7, buoy: 0, kh: 0, khU: 0, inflowW: 0, U: 0, curlEng: 0, curlSpeed: 0, lock: [0, 0, 0, 0], lockS: 0 };
const still = (o = {}) => ({
  dt: 1 / 60, time: 0, obstacles: [], walls: [1, 1, 1, 1], openRight: 0, sources: { S: [], C: [] }, heats: [],
  velDissipation: 0.999, curl: 0, viscosity: 0, iters: 20, omega: 1.85, mixFade: 0, dissipation: 0.1, cool: 1,
  ...o, forces: { ...NO_FORCES, ...(o.forces || {}) },
});

test('flow-lab engine: allocate and dispose leave nothing behind', () => {
  const S = standInGL(), { fluid, step } = fluidOn(S);
  assert.equal(fluid.allocate(960, 540, 256), true);
  for (let i = 0; i < 3; i++) step(still({ mixFade: 5, sources: { S: [0.5, 0.5, 0.01, 0], C: [1, 0, 0] } }));
  assert.ok(fluid.P.advectMix, 'the mix pass was made');
  assert.equal(fluid.allocate(960, 540, 256), false, 'the same size: nothing made');
  assert.equal(fluid.allocate(1280, 720, 192), true, 'another size: the targets anew');
  for (let i = 0; i < 3; i++) step(still({ mixFade: 5 }));
  const theirs = fluid.target(64, 36);   // a target handed out (the page's qaLog copy): the caller's to free
  assert.ok(S.live.size > 50);
  fluid.dispose();
  assert.deepEqual([...S.live].map(o => o.kind), ['Texture', 'Framebuffer'], 'only the handed-out target is left');
  assert.ok(S.live.has(theirs.t) && S.live.has(theirs.fbo));
  S.gl.deleteTexture(theirs.t); S.gl.deleteFramebuffer(theirs.fbo);
  assert.equal(S.live.size, 0, 'nothing left');
  for (const k of Object.keys(S.made)) assert.equal(S.freed[k], S.made[k], `${k}: made ${S.made[k]}, freed ${S.freed[k]}`);
  assert.deepEqual(S.errors, [], 'nothing freed twice');
  const n = Object.values(S.freed).reduce((a, b) => a + b, 0);
  fluid.dispose();
  assert.equal(Object.values(S.freed).reduce((a, b) => a + b, 0), n, 'a second dispose() frees nothing');
  assert.deepEqual(S.errors, []);
  assert.equal(fluid.F.vel, null); assert.equal(fluid.F.simW, 0);
});

test('flow-lab engine: a step with no forces keeps a still fluid still', () => {
  const fields = F => ['vel', 'dye', 'temp', 'pres'].flatMap(k => [F[k].a, F[k].b]).concat([F.div, F.curlT]);
  for (const o of [{}, { curl: 20 }, { viscosity: 4 }, { curl: 20, viscosity: 4, mixFade: 5, walls: [0, 0, 1, 1], openRight: 1 }]) {
    const S = standInGL(), { fluid, step } = fluidOn(S);
    fluid.allocate(960, 540, 128);
    for (let i = 0; i < 10; i++) step(still(o));
    assert.ok(S.log.length > 10 * 40, 'the step ran its passes');
    for (const t of fields(fluid.F)) {
      const px = fluid.readTarget(t);
      assert.ok(px.every(x => x === 0), `${JSON.stringify(o)}: a field was written (${S.log.filter(c => c[2] === t.t).map(c => c[1]).join(', ')})`);
    }
    assert.equal(fluid.dyeMass(), 0); assert.deepEqual(fluid.probe(0.5, 0.5), { u: 0, v: 0 });
  }
  // not vacuous: one force, one source, one heat each move it
  const moved = (o, k) => {
    const S = standInGL(), { fluid, step } = fluidOn(S);
    fluid.allocate(960, 540, 128); step(still(o));
    return fluid.readTarget(fluid.F[k].a).some(x => x !== 0);
  };
  assert.ok(moved({ forces: { wind: 10 } }, 'vel'), 'wind moves the velocity');
  assert.ok(moved({ forces: { inflowW: 1, U: 200 } }, 'vel'), 'an inflow moves the velocity');
  assert.ok(moved({ forces: { curlEng: 1, curlSpeed: 50 } }, 'vel'), 'the curl engine moves the velocity');
  assert.ok(moved({ sources: { S: [0.5, 0.5, 0.01, 0], C: [1, 0, 0] } }, 'dye'), 'a source puts dye in');
  assert.ok(moved({ heats: [{ x: 0.5, y: 0.2, amount: 1, r2: 0.001 }] }, 'temp'), 'a heat warms');
  assert.equal(isPureCurl(1), true); assert.equal(isPureCurl(0.999), true); assert.equal(isPureCurl(0.998), false);
});

test('flow-lab engine: the mask has a solid where an obstacle is given', () => {
  const at = (obstacles, pts) => {
    const S = standInGL(), { fluid, step } = fluidOn(S);
    fluid.allocate(960, 540, 128);
    step(still({ obstacles }));
    const mask = S.log.find(c => c[1] === 'mask');
    assert.equal(mask[2], fluid.F.mask.t, 'the mask pass draws into the mask');
    return { mask: mask[3], solid: pts.map(([x, y]) => fluid.solidAt(x, y)) };
  };
  const ob = (o = {}) => ({ x: 0.3, y: 0.5, r: 0.1, w: 1, sides: 0, rot: 0, amp: 0, phase: 0, ...o });
  const far = [[0.8, 0.5], [0.02, 0.02], [0.98, 0.98], [0.02, 0.98], [0.98, 0.02]];
  for (const [kind, o] of [['a disc', ob()], ['a polygon', ob({ sides: 5, rot: 0.4 })], ['a rock', ob({ sides: 2, amp: 0.2, phase: 3.1 })], ['a blob', ob({ sides: 1, amp: 0.3, phase: 1 })]]) {
    const r = at([o], [[0.3, 0.5], ...far]);
    assert.equal(r.solid[0], true, `${kind}: solid at its centre`);
    assert.deepEqual(r.solid.slice(1), far.map(() => false), `${kind}: fluid away from it`);
    assert.equal(r.mask.uObsN, 1); assert.deepEqual(r.mask.uObs.slice(0, 4), [0.3, 0.5, 0.1, 1].map(Math.fround));
    assert.deepEqual(r.mask.uObsS.slice(0, 4), [o.sides, o.rot, o.amp, o.phase].map(Math.fround));
  }
  const none = at([], [[0.3, 0.5]]);
  assert.equal(none.solid[0], false, 'no obstacle: no solid'); assert.equal(none.mask.uObsN, 0);
  assert.equal(at([ob({ w: 0.01 })], [[0.3, 0.5]]).solid[0], false, 'a faded morph layer (w 0.01): not solid');
  const two = at([ob(), ob({ x: 0.7, y: 0.3, r: 0.05 })], [[0.3, 0.5], [0.7, 0.3], [0.5, 0.8]]);
  assert.deepEqual(two.solid, [true, true, false], 'two obstacles: both solid'); assert.equal(two.mask.uObsN, 2);
});
