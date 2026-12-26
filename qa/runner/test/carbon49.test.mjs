// 49 · Cake Three (Carbon): unit tests for issue #551's three.js strawberry cake built by Gemini 4 Carbon.
//   - 3D geometry & procedural maps (experiments/49-cake-three-carbon-math.mjs): outward FrontSide triangle winding on
//     every mesh (shell, cut faces, rosettes, whole and split strawberries, calyx leaves, plate, gold rim, crumbs),
//     every wedge vertex strictly inside its sector, seamless rosette/berry positions across stages 2/4/8/16, camera FOV
//     and planar reflection mirror pose, procedural sponge/jam/cream/berry texture contrast
//   - three.js r187 scene module against a stand-in WebGL2 context: full 80-beat cycle, cuts, cracks, hops, triggers,
//     knob glides and ends, g = 0, no-beat energy kicks, silence, clock jumps, renderScale, 8-bit fallback, failed init
//     cleanup, stale compileGuard, dispose freeing 100% of WebGL objects so another scene runs on the same context
//   - house conventions, CONTROLS, and scene-host bootHost contract
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/35-strawberry-cake-math.mjs';
import * as G from '../../../experiments/49-cake-three-carbon-math.mjs';
import * as S from '../../../experiments/49-cake-three-carbon.mjs';
import { createScene, MACROS, TRIGGERS, CONTROLS, DETAIL, HOST, intensityOf } from '../../../experiments/49-cake-three-carbon.mjs';
import * as S35 from '../../../experiments/35-strawberry-cake.mjs';
import { bootHost, checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';
import { checkControls } from '../../../experiments/host/map.js';

const require = createRequire(import.meta.url);
const RealClock = require('../../../experiments/clock.js');
const RealAudioIn = require('../../../experiments/audio-in.js');
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('49-cake-three-carbon.mjs'), MATH = read('49-cake-three-carbon-math.mjs');
const tick = () => new Promise(r => setTimeout(r, 15));

function fakeGL(size = [960, 540], { fbStatus = () => 36053, attrsThrow = false, neverCompiles = false } = {}) {
  const live = new Set(), calls = {};
  const canvas = { width: size[0], height: size[1], style: {}, addEventListener() {}, removeEventListener() {} };
  const P = {
    VERSION: 'WebGL 2.0 (stand-in)', SHADING_LANGUAGE_VERSION: 'WebGL GLSL ES 3.00',
    MAX_TEXTURE_IMAGE_UNITS: 16, MAX_VERTEX_TEXTURE_IMAGE_UNITS: 16, MAX_TEXTURE_SIZE: 8192,
    MAX_CUBE_MAP_TEXTURE_SIZE: 8192, MAX_VERTEX_ATTRIBS: 16, MAX_VERTEX_UNIFORM_VECTORS: 1024,
    MAX_VARYING_VECTORS: 30, MAX_FRAGMENT_UNIFORM_VECTORS: 1024, MAX_SAMPLES: 4,
    MAX_COMBINED_TEXTURE_IMAGE_UNITS: 32, SCISSOR_BOX: [0, 0, ...size], VIEWPORT: [0, 0, ...size],
    MAX_3D_TEXTURE_SIZE: 2048, MAX_ARRAY_TEXTURE_LAYERS: 2048,
  };
  const ids = { FRAMEBUFFER_COMPLETE: 36053, COMPILE_STATUS: 35713, LINK_STATUS: 35714, ACTIVE_UNIFORMS: 35718, TEXTURE0: 33984 };
  let n = 1, fbCalls = 0, vp = `${size[0]}x${size[1]}`;
  const drawTargets = [];
  const gl = new Proxy({}, {
    get(T, k) {
      if (Object.prototype.hasOwnProperty.call(T, k)) return T[k];
      if (typeof k !== 'string') return undefined;
      if (k === 'canvas') return canvas;
      if (k === 'drawingBufferWidth') return canvas.width;
      if (k === 'drawingBufferHeight') return canvas.height;
      if (/^[A-Z0-9_]+$/.test(k)) return (ids[k] ??= 20000 + n++);
      if (k.startsWith('create')) return () => { const o = { kind: k.slice(6) }; live.add(o); return o; };
      if (k.startsWith('delete')) return o => { if (o) live.delete(o); };
      if (k === 'viewport') return (_x, _y, w, h) => { vp = `${w}x${h}`; calls.viewport = (calls.viewport || 0) + 1; };
      if (k === 'drawElements' || k === 'drawArrays' || k === 'drawElementsInstanced' || k === 'drawArraysInstanced') {
        return () => {
          calls[k] = (calls[k] || 0) + 1;
          if (drawTargets[drawTargets.length - 1] !== vp) drawTargets.push(vp);
        };
      }
      if (k === 'getParameter') return p => { const name = Object.keys(ids).find(x => ids[x] === p); return name in P ? P[name] : 0; };
      if (k === 'getContextAttributes') return () => {
        if (attrsThrow) throw new Error('stand-in: no attributes');
        return { alpha: false, antialias: false, depth: true, stencil: false, premultipliedAlpha: true };
      };
      if (k === 'getShaderPrecisionFormat') return () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
      if (k === 'getSupportedExtensions') return () => ['EXT_color_buffer_float'];
      if (k === 'getExtension') return name => (
        ['EXT_color_buffer_float', 'OES_texture_float_linear', 'EXT_color_buffer_half_float'].includes(name) ? {}
          : neverCompiles && name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 37297 } : null
      );
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return (o, p) => (
        p === ids.ACTIVE_UNIFORMS || p === ids.ACTIVE_ATTRIBUTES ? 0 : p === 37297 ? !neverCompiles : true
      );
      if (k === 'checkFramebufferStatus') return () => fbStatus(fbCalls++);
      if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return () => '';
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k === 'getActiveUniform' || k === 'getActiveAttrib') return () => null;
      return () => { calls[k] = (calls[k] || 0) + 1; };
    },
  });
  return { gl, live, calls, canvas, drawTargets };
}

const quiet = async f => {
  const w = console.warn, l = console.log;
  console.warn = () => {}; console.log = () => {};
  try { return await f(); } finally { console.warn = w; console.log = l; }
};

function run(sc, n, { t0 = sc._t ?? 0, beats0 = sc._b ?? 0, bpm = 120, g = 1, w = 1, energy = () => ({ kick: 0, level: 0, bands: {} }), ctl = {}, kicks = true } = {}) {
  const bpf = bpm / 60 / 60;
  for (let f = 0; f < n; f++) {
    const t = t0 + f / 60, beats = beats0 + f * bpf, prev = beats0 + (f - 1) * bpf;
    const k = f > 0 && Math.floor(beats) > Math.floor(prev) ? [(beats - Math.floor(beats)) * 0.5] : [];
    sc.frame({
      t, beats, bpb: 4, bpm, now: t * 1000, kicks: kicks ? k : [], beatWeight: w, energy: energy(f),
      controls: { beatGain: g, orbit: 0.5, spread: 0.5, colour: 0, intensity: 1, ...ctl },
    });
  }
  sc._t = t0 + n / 60; sc._b = beats0 + n * bpf;
  return sc.qa.metrics;
}

async function started(size = [960, 540], seed = 1) {
  const F = fakeGL(size), sc = createScene();
  await quiet(async () => {
    sc.init(F.gl, { width: size[0], height: size[1], seed });
    for (let i = 0; i < 40 && !sc.qa.compiled; i++) { run(sc, 1); await tick(); }
  });
  return { ...F, sc };
}

// ---------------------------------------------------------------- 3D geometry & procedural textures
function checkMeshOutward(name, data) {
  const { position: pos, normal: nor, index: idx } = data;
  assert.ok(pos.length >= 9 && idx.length >= 3, `${name}: non-empty`);
  for (let i = 0; i < pos.length; i++) assert.ok(Number.isFinite(pos[i]), `${name}: finite pos[${i}]`);
  for (let i = 0; i < nor.length; i++) assert.ok(Number.isFinite(nor[i]), `${name}: finite nor[${i}]`);
  let nonDegenerate = 0, wrongWay = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const abx = pos[b] - pos[a], aby = pos[b + 1] - pos[a + 1], abz = pos[b + 2] - pos[a + 2];
    const acx = pos[c] - pos[a], acy = pos[c + 1] - pos[a + 1], acz = pos[c + 2] - pos[a + 2];
    const fnx = aby * acz - abz * acy, fny = abz * acx - abx * acz, fnz = abx * acy - aby * acx;
    const area2 = Math.hypot(fnx, fny, fnz);
    if (area2 < 1e-8) continue;
    nonDegenerate++;
    const vnx = nor[a] + nor[b] + nor[c], vny = nor[a + 1] + nor[b + 1] + nor[c + 1], vnz = nor[a + 2] + nor[b + 2] + nor[c + 2];
    if (fnx * vnx + fny * vny + fnz * vnz <= 0) wrongWay++;
  }
  assert.ok(nonDegenerate > 10, `${name}: has area triangles (${nonDegenerate})`);
  assert.equal(wrongWay, 0, `${name}: ${wrongWay} inward/flipped FrontSide triangle(s)`);
}

test('49 geometry: every procedural mesh is finite and outward-wound (FrontSide, no DoubleSide needed)', () => {
  for (const n of M.STAGES) {
    checkMeshOutward(`shell-${n}/0`, G.buildWedgeShellData(n, 0));
    checkMeshOutward(`cut-${n}/0`, G.buildWedgeCutData(n, 0));
  }
  checkMeshOutward('rosette', G.buildRosetteData());
  for (const mode of ['whole', 'left', 'right']) {
    checkMeshOutward(`berry-${mode}`, G.buildStrawberryData(mode));
    checkMeshOutward(`calyx-${mode}`, G.buildCalyxData(mode));
  }
  checkMeshOutward('plate', G.buildPlateData());
  checkMeshOutward('goldRim', G.buildGoldRimData());
  checkMeshOutward('crumb', G.buildCrumbData(1));
});

test('49 wedges & toppings: every stage has 16 rosettes and 4 whole-equivalent berries at identical angles, strictly inside each wedge sector', () => {
  const rosetteAngles2 = [];
  for (const n of M.STAGES) {
    const rosAll = [], berryWeight = [0, 0, 0, 0];
    const w = (Math.PI * 2) / n;
    for (let k = 0; k < n; k++) {
      const a0 = G.PHI0 + k * w, a1 = a0 + w;
      const insideSector = (x, z, tol = 1e-4) => {
        const d0 = x * Math.sin(a0) - z * Math.cos(a0);
        const d1 = -x * Math.sin(a1) + z * Math.cos(a1);
        return Math.max(d0, d1) <= tol;
      };
      const shell = G.buildWedgeShellData(n, k);
      for (let i = 0; i < shell.position.length; i += 3) {
        assert.ok(insideSector(shell.position[i], shell.position[i + 2]), `shell ${n}/${k} vertex inside sector`);
      }
      for (const r of G.rosettesForWedge(n, k)) {
        rosAll.push(+r.angle.toFixed(6));
        // Rosette outer radius <= 0.115: check all perimeter points stay strictly inside the wedge planes
        for (let th = 0; th < Math.PI * 2; th += 0.25) {
          const px = r.x + 0.115 * Math.cos(th), pz = r.z + 0.115 * Math.sin(th);
          assert.ok(insideSector(px, pz, 0), `rosette ${r.idx} fits strictly inside wedge ${n}/${k}`);
        }
      }
      for (const b of G.berriesForWedge(n, k)) {
        berryWeight[b.m] += b.mode === 'whole' ? 1 : 0.5;
        const bGeo = G.buildStrawberryData(b.mode);
        const c = Math.cos(b.rotY), s = Math.sin(b.rotY);
        for (let i = 0; i < bGeo.position.length; i += 3) {
          const lx = bGeo.position[i], lz = bGeo.position[i + 2];
          const wx = b.x + lx * c + lz * s, wz = b.z - lx * s + lz * c;
          assert.ok(insideSector(wx, wz, 1e-4), `berry ${b.m} (${b.mode}) vertex inside wedge ${n}/${k}`);
        }
      }
    }
    assert.equal(rosAll.length, 16, `${n}: 16 rosettes total`);
    if (n === 2) rosetteAngles2.push(...rosAll);
    else assert.deepEqual(rosAll, rosetteAngles2, `${n}: identical rosette angles across stages (zero jump)`);
    assert.deepEqual(berryWeight, [1, 1, 1, 1], `${n}: all 4 strawberries accounted for cleanly`);
  }
});

test('49 poses & textures: book-opening halves open toward +Z, camera mirror flips across BASE_Y, cut texture has sponge, jam and buttercream', () => {
  const S20 = M.stateAt(24);   // halves wide open
  const right = G.piecePose(2, 0, S20.pieces), left = G.piecePose(2, 1, S20.pieces);
  assert.ok(right.rootRotY > 0.3 && left.rootRotY < -0.3, 'halves rotate apart');
  // Front tip (0, 0, +0.95) in local coordinates swings outward to +X for k=0 and -X for k=1
  const tipX0 = right.rootPos[0] + Math.sin(right.rootRotY) * 0.95;
  const tipX1 = left.rootPos[0] + Math.sin(left.rootRotY) * 0.95;
  assert.ok(tipX0 > 0.8 && tipX1 < -0.8, `book opens toward front camera: ${tipX0.toFixed(2)} vs ${tipX1.toFixed(2)}`);

  const cp = G.cameraPose([0.5, 0.4, 6.0, 0.55], M.BASE_Y);
  assert.ok(Math.abs(0.5 * (cp.pos[1] + cp.reflPos[1]) - M.BASE_Y) < 1e-9, 'reflected camera mirrored across plate plane');
  assert.ok(G.fovOf(16 / 9) > 25 && G.fovOf(16 / 9) < 32 && G.fovOf(9 / 16) > 55, 'portrait widens FOV so plate fits');

  const cut = G.makeCutTextures(1, 128);
  const sampleAt = (u, v) => {
    const ix = Math.floor(u * 128), iy = Math.floor(v * 128), o = (iy * 128 + ix) * 4;
    return { r: cut.albedo[o], g: cut.albedo[o + 1], b: cut.albedo[o + 2], rough: cut.roughness[o] };
  };
  const jam = sampleAt(0.4, 0.315 / G.CAKE_H);
  const sponge = sampleAt(0.4, 0.14 / G.CAKE_H);
  const frost = sampleAt(0.98, 0.5);
  assert.ok(jam.r > 140 && jam.g < 40 && jam.rough < 40, `glossy red jam: ${JSON.stringify(jam)}`);
  assert.ok(sponge.r > 170 && sponge.g > 130 && sponge.rough > 190, `matte golden sponge: ${JSON.stringify(sponge)}`);
  assert.ok(frost.r > 190 && frost.g > 160 && frost.rough > 80 && frost.rough < 130, `satin beige buttercream: ${JSON.stringify(frost)}`);
});

// ---------------------------------------------------------------- three.js r187 scene lifecycle & choreography
test('49 scene: three r187 on the host context; full 80-beat cycle, cuts, cracks, kicks, triggers, g=0, no-beat, silence, dispose frees all', async () => {
  const { gl, live, calls, sc, canvas } = await started([960, 540], 1);
  assert.ok(sc.qa.compiled);
  assert.equal(sc.qa.view.three, '187');
  assert.deepEqual(sc.qa.view.render, [480, 270], 'half scale by default');
  const d0 = calls.drawElements || 0;

  let m = await quiet(() => run(sc, 80 * 30 + 1, { t0: 1, beats0: 0 }));
  assert.ok((calls.drawElements || 0) > d0, 'three rendered indexed 3D meshes');
  assert.deepEqual(Object.keys(m.stages).map(Number).sort((a, b) => a - b), [2, 4, 8, 16]);
  assert.equal(m.chops, M.CHOPS.length, 'every crack beat counted');
  assert.ok(m.kicks >= 79, `kicks ${m.kicks}`);
  assert.ok(m.hopPeak > 0.15 && m.hopPeak <= M.COMFORT.HOP_MAX, `hopPeak ${m.hopPeak}`);
  assert.ok(m.squashMin >= M.SQUASH.MIN && m.squashMin < 0.9, `squashMin ${m.squashMin}`);
  assert.ok(m.maxMove < 0.1, `no piece jumps (${m.maxMove})`);

  // Triggers: 1 jump (quantised landing on beat), 2 crumbs
  assert.equal(sc.press(1, 0, 1), true);
  m = run(sc, 15, { t0: 100, beats0: 200.2 });
  assert.equal(m.jumps, 1);
  assert.equal(sc.press(2, 0, 2), true);
  m = run(sc, 10, { t0: 101, beats0: 201 });
  assert.equal(m.crumbs, 1); assert.ok(m.crumbT > 0);
  assert.equal(sc.press(5), false);

  // beatGain 0: no hops, no rim pulse
  m = run(sc, 60, { t0: 110, beats0: 225, g: 0 });
  assert.equal(m.rim, 0); assert.equal(m.beat.hop, 0);

  // No-beat mode: audio energy onsets wobble the cake
  const e0 = m.kicksFromEnergy;
  m = run(sc, 300, { t0: 120, beats0: 240, w: 0, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5, bands: {} }) });
  assert.ok(m.kicksFromEnergy - e0 >= 9, `energy kicks ${m.kicksFromEnergy - e0}`);

  // Silence: settles calm
  m = run(sc, 600, { t0: 140, beats0: 260, w: 0, kicks: false });
  assert.ok(m.act < 0.1 && m.rim < 1e-3);

  // Clock jump (forceDrop): follows immediately without tripping maxMove
  const mm = sc.qa.metrics.maxMove;
  run(sc, 2, { t0: 160, beats0: 4000 });
  assert.equal(sc.qa.metrics.maxMove, mm);
  assert.deepEqual(canvas.style, {}, 'the host owns the canvas style');

  sc.dispose();
  assert.equal(live.size, 0, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  assert.ok(!Object.prototype.hasOwnProperty.call(gl, 'createTexture'), 'context prototype methods restored');
  sc.dispose();

  // Another scene (35 raw WebGL2) runs cleanly on the same context afterwards
  const raw = S35.createScene();
  raw.init(gl, { width: 960, height: 540, seed: 1 });
  const a0 = calls.drawArrays || 0;
  run(raw, 6, { t0: 0, beats0: 0 });
  assert.ok((calls.drawArrays || 0) > a0, 'raw WebGL scene draws after 49 dispose');
  raw.dispose();
  assert.equal(live.size, 0);
});

test('49 layers & shadow pass: rimLight isolated to layer 1, floor/room on layer 0 and not 1, shadow camera on 0 & 1, shadow map rendered before reflection on first ready frame', async () => {
  const F = fakeGL([960, 540]), sc = createScene();
  await quiet(async () => {
    sc.init(F.gl, { width: 960, height: 540, seed: 1 });
    // Advance microtasks until compileAsync settles WITHOUT running a ready frame yet
    for (let i = 0; i < 40 && !sc.qa.compiled; i++) await tick();
  });
  assert.equal(sc.qa.compiled, true);

  const L0 = sc.qa.layers;
  assert.equal(L0.hasShadowMap, false, 'no ready frame rendered yet');
  // rimLight and its target are on layer 1 only (bitmask 2)
  assert.equal(L0.rimLight, 1 << 1, 'rimLight on layer 1 only');
  assert.equal(L0.rimTarget, 1 << 1, 'rimLight.target on layer 1 only');
  // Plate, gold rim, table and reflection overlays are on layer 0 and never layer 1
  assert.equal(L0.floor.length, 5);
  for (const mask of L0.floor) {
    assert.ok((mask & 1) === 1 && (mask & 2) === 0, `floor object mask ${mask} is on layer 0 and not layer 1`);
  }
  // Room dome is on layer 0 (and layer 2 for reflCam), never layer 1
  assert.ok((L0.room & 1) === 1 && (L0.room & 2) === 0, `room mask ${L0.room} is on layer 0 and not layer 1`);
  // Mirrored reflection camera sees layers 1 (cake/crumbs) and 2 (room), excluding layer-0 floor without toggling visible
  assert.equal(L0.reflCam, (1 << 1) | (1 << 2), 'reflCam on layers 1 & 2 only');
  // Key light shadow camera sees both layer 0 (plate) and layer 1 (cake/crumbs)
  assert.equal(L0.keyShadowCamera & 3, 3, 'keyLight.shadow.camera on layers 0 and 1');
  // Key, fill and hemisphere lights illuminate layers 0, 1 and 2
  for (const k of ['keyLight', 'fillLight', 'hemiLight']) {
    assert.equal(L0[k] & 7, 7, `${k} illuminates layers 0, 1 and 2`);
  }
  // Cake stages, crumbs and jam drops are strictly on layer 1
  assert.equal(L0.crumbs, 1 << 1);
  assert.equal(L0.jamDrops, 1 << 1);
  for (const n of M.STAGES) assert.deepEqual(L0.stages[n], [1 << 1], `stage ${n} objects on layer 1 only`);

  // First ready frame: shadow map (1024x1024) MUST render before reflTarget (240x135), then target (480x270), then canvas (960x540)
  F.drawTargets.length = 0;
  run(sc, 1, { t0: 0, beats0: 0 });
  assert.equal(sc.qa.layers.hasShadowMap, true, 'shadow map populated on first ready frame');
  assert.deepEqual(
    F.drawTargets,
    ['1024x1024', '240x135', '480x270', '960x540'],
    'shadow map renders before reflection pass on the very first ready frame',
  );

  // Subsequent frames also update the shadow map before the reflection pass, and bokeh never flares on crash beats
  for (const cb of [0, 20, 36, 52, 68]) {
    F.drawTargets.length = 0;
    const m = run(sc, 1, { t0: 2 + cb * 0.5, beats0: cb });
    assert.equal(m.bokeh, 0, `no bokeh crash flare at beat ${cb}`);
    assert.equal(F.drawTargets[0], '1024x1024', `shadow map renders before reflTarget at beat ${cb}`);
    assert.equal(F.drawTargets[1], '240x135', `reflTarget renders second at beat ${cb}`);
  }

  sc.dispose();
  assert.equal(F.live.size, 0);
});

test('49 scene: knob ends, renderScale 0.25..1, and smooth knob glides keep maxMove < 0.1', async () => {
  const { sc } = await started([1920, 1080], 3);
  for (const [ctl, k, v] of [
    [{ orbit: 0 }, 'orbit', 0],
    [{ orbit: 1 }, 'orbit', 2],
    [{ spread: 0 }, 'spread', M.SPREAD_K.MIN],
    [{ spread: 1 }, 'spread', M.SPREAD_K.MAX],
  ]) {
    const m = run(sc, 2, { ctl });
    assert.equal(m[k], v, JSON.stringify(ctl));
  }
  run(sc, 1, { ctl: { colour: 1 } }); assert.equal(sc.qa.view.palette, 'candle');
  run(sc, 1, { ctl: { colour: 0 } }); assert.equal(sc.qa.view.palette, 'party');
  assert.deepEqual(sc.qa.view.render, [960, 540], 'half scale at 1080p');
  sc.setRenderScale(1); run(sc, 1); assert.deepEqual(sc.qa.view.render, [1920, 1080], 'full scale at 1080p');
  sc.setRenderScale(0.25); run(sc, 1); assert.deepEqual(sc.qa.view.render, [480, 270], 'quarter scale at 1080p');

  // Flicking spread 0 -> 1 or beatGain 1 -> 3 in one frame during 16ths open glides within comfort cap
  sc.setRenderScale(0.5);
  run(sc, 60, { t0: 10, beats0: 70, ctl: { spread: 0 } });
  let m = run(sc, 60, { t0: 11, beats0: 72, ctl: { spread: 1 } });
  assert.ok(m.maxMove < 0.1, `spread 0 -> 1 in a frame: ${m.maxMove} at ${JSON.stringify(m.maxMoveAt)}`);
  m = run(sc, 60, { t0: 12, beats0: 74, g: 3, ctl: { spread: 1 } });
  assert.ok(m.maxMove < 0.1, `beatGain 1 -> 3 in a frame: ${m.maxMove}`);
  sc.dispose();
});

const clean = (gl, live, what) => {
  assert.equal(live.size, 0, `${what}: left ${[...live].map(o => o.kind).join(', ')}`);
  assert.ok(!Object.prototype.hasOwnProperty.call(gl, 'createTexture'), `${what}: context methods restored`);
};

test('49 failures: half-float incomplete falls back to 8 bits (including PMREM guard); 8-bit incomplete, throwing init and stale compile leave context clean', async () => {
  const a = fakeGL([960, 540], { fbStatus: i => (i === 0 ? 36054 : 36053) }), sa = createScene();
  await quiet(async () => {
    sa.init(a.gl, { width: 960, height: 540, seed: 1 });
    for (let i = 0; i < 40 && !sa.qa.compiled; i++) await tick();
  });
  run(sa, 2);
  assert.equal(sa.qa.view.floatTargets, false, 'fell back to 8-bit targets cleanly');
  sa.dispose();
  clean(a.gl, a.live, 'after 8-bit fallback');

  const b = fakeGL([960, 540], { fbStatus: () => 36054 }), sb = createScene();
  await quiet(() => assert.throws(() => sb.init(b.gl, { width: 960, height: 540, seed: 1 }), /8-bit render target is incomplete/));
  clean(b.gl, b.live, 'after failed init');
  run(sb, 1); sb.dispose();

  const c = fakeGL([960, 540], { attrsThrow: true }), sc = createScene();
  await quiet(() => assert.throws(() => sc.init(c.gl, { width: 960, height: 540, seed: 1 }), /no attributes/));
  clean(c.gl, c.live, 'after throwing getContextAttributes');

  const d = fakeGL(), sd = createScene();
  await quiet(async () => {
    sd.init(d.gl, { width: 960, height: 540, seed: 1 });
    sd.dispose();
    for (let i = 0; i < 10; i++) await tick();
  });
  assert.equal(sd.qa.compiled, false, 'disposed scene drops late compileAsync settlement');
  clean(d.gl, d.live, 'disposed while compiling');
});

test('49 conventions: clock time, seeded, three vendored, three-kit used, no DoubleSide or PCFSoftShadowMap, CONTROLS and HOST valid', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`);
    assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|https?:\/\/|TextureLoader|\.png|\.jpg/.test(src), `${name}: nothing fetched`);
    assert.ok(!/DoubleSide|PCFSoftShadowMap/.test(src), `${name}: single-sided FrontSide and r187 PCFShadowMap`);
  }
  assert.ok(!/performance\.now/.test(MATH));
  assert.ok(!/sin\(\s*dot/.test(SCENE), 'no sin(dot) hash');
  assert.ok(!/setAnimationLoop|requestAnimationFrame/.test(SCENE));
  assert.ok(!/\.style\b/.test(SCENE) && /R3\.setSize\(w, h, false\)/.test(SCENE));
  assert.ok(!/function trackGL\b/.test(SCENE), 'uses three-kit trackGL, never copied');
  assert.match(SCENE, /new WebGLRenderer\(\{ canvas: gl\.canvas, context: gl/);
  assert.deepEqual(
    [...SCENE.matchAll(/from '([^']+)'/g)].map(x => x[1]).sort(),
    ['./35-strawberry-cake-math.mjs', './49-cake-three-carbon-math.mjs', './host/three-kit.js', './vendor/three.module.js'],
  );
  assert.equal(S.THREE_REVISION, '187');
  assert.match(SCENE.slice(0, 2600), /three\.js r187/);
  assert.match(SCENE.slice(0, SCENE.indexOf('import {')), /output colour space/);
  assert.match(SCENE.slice(0, SCENE.indexOf('import {')), /green calyx #36a829/);
  assert.ok(!/uBokeh|crashAt/.test(SCENE), 'background bokeh never flares on beat or crash hits');
  assert.match(SCENE, /max\(c \+ \$\{DITHER\}, 0\.0\)/);
  assert.match(SCENE, /onShaderError/);

  assert.equal(checkControls(CONTROLS), null);
  assert.deepEqual(CONTROLS.map(c => c.name), ['beat', 'orbit', 'spread', 'colour', 'intensity', 'jump', 'crumbs']);
  assert.deepEqual(MACROS.map(m => m.name), ['orbit', 'spread', 'colour', 'intensity']);
  assert.deepEqual(TRIGGERS.map(t => t.key), ['Z', 'X']);
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']);
  assert.equal(intensityOf(0.5), 1);
  assert.equal(checkAdapter(HOST), null);
  assert.ok(!('49-cake-three-carbon' in ADAPTERS));
  assert.deepEqual(HOST.drop, [20, 5]);
  assert.deepEqual(HOST.lanes, ['kick']);
  assert.deepEqual(HOST.knobs, { orbit: 2, spread: 3, colour: 4 });
  assert.deepEqual(HOST.detail, [['renderScale', 0.25, 1, 0.5, 'real']]);
});

// ---------------------------------------------------------------- scene-host bootHost contract
function fakeEl(id, all) {
  const listeners = {};
  const el = {
    id, tagName: 'DIV', children: [], textContent: '', value: '', className: '', style: {},
    classList: { toggle() {}, contains() { return false; } },
    appendChild(c) { el.children.push(c); return c; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    click() { for (const f of [...(listeners.click || [])]) f({ target: el }); },
    count: t => (listeners[t] || []).length,
  };
  if (all && id) all.set(id, el);
  return el;
}
function fakeDoc(gl, glCanvas) {
  const els = new Map();
  for (const id of ['wrap', 'hud', 'play', 'mute', 'full', 'macros', 'triggers', 'bpm', 'bpmOut']) fakeEl(id, els);
  const canvas = Object.assign(glCanvas, fakeEl('c', els), { clientWidth: 1920, clientHeight: 1080, width: 300, height: 150, getContext: () => gl });
  els.set('c', canvas);
  const createElement = () => {
    const e = fakeEl('', null); let id = '';
    Object.defineProperty(e, 'id', { get: () => id, set: v => { id = v; if (v) els.set(v, e); } });
    return e;
  };
  return {
    title: '', documentElement: { style: { props: {}, setProperty(k, v) { this.props[k] = v; } } },
    getElementById: id => els.get(id) || null, createElement, els,
  };
}
function fakeWin(search) {
  let T = 1000, id = 0;
  const rafs = new Map(), listeners = {}, calm = [];
  return {
    performance: { now: () => T }, location: { search }, devicePixelRatio: 1, console: { error() {} },
    requestAnimationFrame(f) { rafs.set(++id, f); return id; }, cancelAnimationFrame(i) { rafs.delete(i); },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    count: t => (listeners[t] || []).length, __panic: { calm: r => calm.push(r) }, __panicError() {},
    __qaSectionDrop: (b, S_, d) => { const k = Math.floor(b / S_); return b - k * S_ < d ? k * S_ + d : (k + 1) * S_ + d; },
    tick(dt = 1000 / 60) { T += dt; const fs_ = [...rafs.values()]; rafs.clear(); for (const f of fs_) f(T); },
    get pending() { return rafs.size; }, get calm() { return calm; },
  };
}
async function boot(search) {
  const F = fakeGL([1920, 1080]);
  const win = fakeWin(`?s=49-cake-three-carbon${search}`), doc = fakeDoc(F.gl, F.canvas);
  const host = await quiet(() => bootHost({
    window: win, document: doc, Clock: RealClock, AudioIn: RealAudioIn,
    importer: n => import(`../../../experiments/${n}.mjs`),
  }));
  for (let i = 0; i < 40 && !(win.__qa.cake && win.__qa.cake.compiled); i++) { await quiet(() => win.tick()); await tick(); }
  return { win, doc, host, ...F };
}

test('49 host: scene.html?s=49-cake-three-carbon boots cleanly with __qa.cake, knobs, URL aliases, no-beat and dispose', async () => {
  const { win, doc, host, live } = await boot('&seed=7');
  assert.ok(!host.failed, String(host.errors));
  assert.equal(host.scene, S.default);
  for (let i = 0; i < 5; i++) win.tick();
  assert.deepEqual(win.__qa.errors, []);
  assert.deepEqual(win.calm, []);
  assert.equal(doc.title, '49 · Cake Three (Carbon)');
  const q = win.__qa.cake;
  assert.equal(q.compiled, true);
  assert.equal(q.three, '187');
  assert.deepEqual(q.render, [960, 540], 'half renderScale by default at 1080p');
  assert.deepEqual(q.knobs, { beat: 1, orbit: 2, spread: 3, colour: 4 });
  assert.equal(q.orbit, 1); assert.equal(q.spread, 1); assert.equal(q.palette, 'party');
  assert.match(doc.els.get('hud').textContent, /^49 cake three carbon · bar \d+\/16 · 2 pieces/);
  assert.equal(win.__qaNextDrop(3), 5);
  host.dispose();
  assert.equal(win.pending, 0); assert.equal(live.size, 0);

  const a = await boot('&orbit=1&spread=0&colour=1&beatGain=0&startBar=18&renderScale=1');
  for (let i = 0; i < 3; i++) a.win.tick();
  assert.equal(a.win.__qa.cake.orbit, 2);
  assert.equal(a.win.__qa.cake.spread, M.SPREAD_K.MIN);
  assert.equal(a.win.__qa.cake.palette, 'candle');
  assert.equal(a.win.__qa.cake.n, 16);
  assert.deepEqual(a.win.__qa.cake.render, [1920, 1080]);
  assert.equal(a.win.__qa.beat.g, 0);
  a.host.dispose();

  const nb = await boot('&qaConfidence=0');
  for (let i = 0; i < 3; i++) nb.win.tick();
  assert.ok(nb.win.__qa.cake.w < 0.05);
  assert.deepEqual(nb.win.__qa.errors, []);
  nb.host.dispose();
});
