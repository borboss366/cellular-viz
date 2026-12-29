// 54 Flow Lenia ("Glass Plankton"): pure maths, 3-species mass conservation, continuous-R ring kernel, the five
// approved settings (#5, #9, #11, #17, #21), shader safety, WebGL2 lifecycle / atomic resize / dispose, and QA + testSet
//   node --test qa/runner/test/flow-lenia54.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as M from '../../../experiments/54-flow-lenia-math.mjs';
import * as mod from '../../../experiments/54-flow-lenia.mjs';
import { checkAdapter } from '../../../experiments/host/adapters.js';
import { checkControls } from '../../../experiments/host/map.js';
import { validate } from '../experiment.mjs';
import { classify } from '../test-set.mjs';
import { STEPPER } from './flow-lab-proof-lib.mjs';
import { DEFAULT_CHROME, serveExperiments, launchChrome } from '../../../tools/headless-lib.mjs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const SetLib = require('../../../experiments/set.js');
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function fakeGL({ compileFail = false, linkFail = false, noFloat = false } = {}) {
  const C = {
    FRAMEBUFFER_COMPLETE: 36053,
    ACTIVE_UNIFORMS: 35718,
    COMPILE_STATUS: 35713,
    LINK_STATUS: 35714,
  };
  const dead = new Set(), live = new Set(), buf = { w: 160, h: 90 };
  const count = { made: 0, draws: 0, reads: 0, masks: 0, stencil: 0, subImages: 0 };
  let fail = 0, alwaysFailFrom = 0, fboChecks = 0, n = 0;
  const made = () => { const o = { id: ++n }; live.add(o); count.made++; return o; };
  const kill = o => {
    if (o) {
      if (dead.has(o)) throw new Error('freed twice');
      live.delete(o);
      dead.add(o);
    }
  };
  const use = o => { if (o && dead.has(o)) throw new Error('a freed object was bound'); };
  const fns = {};
  for (const k of ['Texture', 'Framebuffer', 'Renderbuffer', 'Buffer', 'VertexArray', 'Shader', 'Program']) {
    fns['create' + k] = made;
    fns['delete' + k] = kill;
  }
  Object.assign(fns, {
    bindTexture: (_, o) => use(o),
    bindFramebuffer: (_, o) => use(o),
    bindRenderbuffer: (_, o) => use(o),
    bindBuffer: (_, o) => use(o),
    bindVertexArray: o => use(o),
    useProgram: o => use(o),
    getExtension: k => (noFloat && k.includes('color_buffer') ? null : {}),
    getShaderParameter: (_, k) => (k === C.COMPILE_STATUS ? !compileFail : true),
    getProgramParameter: (_, k) => (k === C.ACTIVE_UNIFORMS ? 0 : k === C.LINK_STATUS ? !linkFail : true),
    getShaderInfoLog: () => (compileFail ? 'ERROR: 0:1: broken shader' : ''),
    getProgramInfoLog: () => (linkFail ? 'ERROR: link failed' : ''),
    checkFramebufferStatus: () => {
      fboChecks++;
      if (alwaysFailFrom > 0 && fboChecks >= alwaysFailFrom) return 0;
      return fail && --fail === 0 ? 0 : C.FRAMEBUFFER_COMPLETE;
    },
    colorMask: () => { count.masks++; },
    disable: k => { if (k === 1000 + 'STENCIL_TEST'.length) count.stencil++; },
    drawArrays: () => { count.draws++; },
    texSubImage2D: () => { count.subImages++; },
    readPixels: (_x, _y, w, h, _fmt, _type, dst) => {
      count.reads++;
      if (dst) {
        for (let i = 0; i < w * h; i++) {
          dst[i * 4] = 0.04;
          dst[i * 4 + 1] = 0.03;
          dst[i * 4 + 2] = 0.02;
          dst[i * 4 + 3] = 0.75;
        }
      }
    },
  });
  const gl = new Proxy({}, {
    get: (_, k) => (
      k === 'drawingBufferWidth' ? buf.w
        : k === 'drawingBufferHeight' ? buf.h
          : k in fns ? fns[k]
            : k in C ? C[k]
              : /^[A-Z0-9_]+$/.test(k) ? 1000 + k.length
                : () => {}
    ),
  });
  return { gl, live, buf, count, failAt: k => { fail = k; }, failFrom: k => { alwaysFailFrom = k; } };
}

test('the host takes its adapter, controls, gestures and HUD before the first frame', () => {
  assert.equal(checkAdapter(mod.HOST), null);
  assert.equal(checkControls(mod.CONTROLS), null);
  assert.equal(mod.intensityOf(0.5), 1);
  assert.equal(mod.GESTURES.length, 1);
  assert.equal(mod.GESTURES[0].name, 'stir');
  assert.doesNotThrow(() => mod.HOST.hud({}, {}));
  assert.doesNotThrow(() => mod.HOST.hud(undefined, undefined));
  assert.match(mod.HOST.hud({ speciesCount: 3, w: 1 }, { sheetId: 21, setting: 'ecosystem' }), /#21 ecosystem/);
});

test('the scene files use deterministic PRNG only (zero Math.random)', () => {
  for (const rel of ['experiments/54-flow-lenia-math.mjs', 'experiments/54-flow-lenia.mjs']) {
    const src = fs.readFileSync(path.join(REPO, rel), 'utf8').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(src, /Math\.random\s*\(/, `${rel}: must not call Math.random`);
  }
});

const NUM = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?[fF]?';
const numOf = x => Number(x.replace(/[fF]$/, ''));
const reversedSmoothsteps = src => [
  ...src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, '')
    .matchAll(new RegExp(`\\bsmoothstep\\s*\\(\\s*(${NUM})\\s*,\\s*(${NUM})\\s*,`, 'g')),
].filter(m => numOf(m[1]) >= numOf(m[2])).map(m => m[0]);

test('no shader uses pow(x, 2.), sin-based hash, or smoothstep with reversed literal ends', () => {
  for (const [k, src] of Object.entries(mod.SHADERS)) {
    const s = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, '');
    for (const m of s.matchAll(/\bpow\s*\(/g)) {
      let d = 0, i = m.index + m[0].length, comma = -1;
      for (; i < s.length; i++) {
        const c = s[i];
        if (c === '(') d++;
        else if (c === ')') { if (!d) break; d--; }
        else if (c === ',' && !d) comma = i;
      }
      const exp = s.slice(comma + 1, i).trim();
      assert.ok(!/^2(\.0*)?$/.test(exp), `${k}: pow(${s.slice(m.index + m[0].length, i)})`);
    }
    assert.doesNotMatch(s, /fract\(\s*sin\(/, `${k}: no sin hash`);
    assert.deepEqual(reversedSmoothsteps(src), [], `${k}: smoothstep order`);
  }
  const fullSrc = fs.readFileSync(path.join(REPO, 'experiments/54-flow-lenia.mjs'), 'utf8');
  assert.deepEqual(reversedSmoothsteps(fullSrc), []);
});

test('the five user-picked settings (#21, #17, #9, #5, #11) and continuous-radius ring kernel', () => {
  assert.deepEqual(M.SETTING_KEYS.map(k => M.SETTINGS[k].sheetId), [21, 17, 9, 5, 11]);
  for (const R of [11, 11.35, 11.7, 12]) {
    const k = M.buildKernelWeights(R, M.R_MAX);
    assert.equal(k.size, 2 * M.R_MAX + 1);
    let sum = 0;
    for (let y = -M.R_MAX; y <= M.R_MAX; y++) {
      for (let x = -M.R_MAX; x <= M.R_MAX; x++) {
        const w = k.weights[(y + M.R_MAX) * k.size + (x + M.R_MAX)];
        const wFlip = k.weights[(-y + M.R_MAX) * k.size + (-x + M.R_MAX)];
        assert.ok(w >= 0 && Number.isFinite(w));
        assert.ok(Math.abs(w - wFlip) < 1e-7, 'radially symmetric');
        if (Math.hypot(x, y) >= R) assert.equal(w, 0, 'zero at r >= R');
        sum += w;
      }
    }
    assert.ok(Math.abs(sum - 1) < 1e-5, `normalised to 1 at R=${R}`);
  }
  const k11 = M.buildKernelWeights(11, M.R_MAX).weights;
  const k115 = M.buildKernelWeights(11.5, M.R_MAX).weights;
  let diff = 0;
  for (let i = 0; i < k11.length; i++) diff += Math.abs(k11[i] - k115[i]);
  assert.ok(diff > 0.01 && diff < 0.5, 'continuous kernel varies smoothly between integer radii');
});

test('seeding is deterministic across all seed kinds and fills trail alpha = r + g + b', () => {
  for (const kind of ['ecosystem', 'soup36', 'ribbons']) {
    const a = M.buildSeedField(96, 54, kind, 7, 2);
    const b = M.buildSeedField(96, 54, kind, 7, 2);
    const c = M.buildSeedField(96, 54, kind, 7, 3);
    assert.deepEqual(a, b);
    assert.notDeepEqual(a, c);
    const tot = M.speciesTotals(a, 4);
    assert.equal(tot.nan, false);
    assert.ok(tot.sums[0] > 1 && tot.sums[1] > 1 && tot.sums[2] > 1, `${kind} seeds all 3 species`);
    for (let i = 0; i < a.length; i += 4) {
      assert.ok(Math.abs(a[i + 3] - (a[i] + a[i + 1] + a[i + 2])) < 1e-5);
    }
  }
});

test('3-species reintegration tracking conserves each species\' mass step after step under cross-coupling and currents', () => {
  const gw = 36, gh = 24;
  const rgba = M.buildSeedField(gw, gh, 'ecosystem', 3, 0);
  let state = new Float32Array(gw * gh * 3);
  for (let i = 0; i < gw * gh; i++) {
    state[i * 3] = rgba[i * 4];
    state[i * 3 + 1] = rgba[i * 4 + 1];
    state[i * 3 + 2] = rgba[i * 4 + 2];
  }
  const kern = M.buildKernelWeights(5.5, 6);
  const initial = M.speciesTotals(state, 3);
  assert.ok(initial.sums.every(s => s > 5));

  // dt = 0 leaves every cell untouched
  assert.deepEqual(M.cpuStep3(state, gw, gh, kern, { dt: 0 }), state);

  const swirl = (x, y) => [
    0.45 * Math.sin((2 * Math.PI * y) / gh),
    -0.35 * Math.sin((2 * Math.PI * x) / gw),
  ];
  for (let step = 0; step < 25; step++) {
    state = M.cpuStep3(state, gw, gh, kern, {
      mu: [0.15, 0.20, 0.25],
      sigma: [0.020, 0.032, 0.048],
      dt: 0.22,
      spread: 0.58,
      cross: 0.16,
      extraFlow: swirl,
    });
    const cur = M.speciesTotals(state, 3);
    assert.equal(cur.nan, false, `step ${step}: finite`);
    for (let i = 0; i < state.length; i++) assert.ok(state[i] >= -1e-7, 'mass stays non-negative');
    for (let c = 0; c < 3; c++) {
      const relErr = Math.abs(cur.sums[c] - initial.sums[c]) / initial.sums[c];
      assert.ok(relErr < 1e-5, `species ${c} conserved at step ${step} (relErr=${relErr})`);
    }
  }
});

test('every range, rule drift, bar ring origin and 16-bar regional gyre choreography are finite and continuous', () => {
  for (const fn of [M.driftRate, M.glassOf, M.deepOf, M.intensityOf]) {
    for (const v of [0, 0.5, 1]) assert.ok(Number.isFinite(fn(v)));
    assert.equal(fn(undefined), fn(0.5));
    assert.equal(fn(NaN), fn(0.5));
  }
  assert.equal(M.speciesState(0).count, 1);
  assert.equal(M.speciesState(0.5).count, 3);
  assert.equal(M.speciesState(0.5).symbiosis, 0);
  assert.ok(Math.abs(M.speciesState(1).symbiosis - 0.20) < 1e-9);
  assert.equal(M.driftRate(0), 0);
  assert.ok(Math.abs(M.driftRate(0.5) - 1 / 16) < 1e-9);
  assert.ok(Math.abs(M.driftRate(1) - 1 / 3) < 1e-9);
  assert.equal(M.currentParams(0).driftFlow, 0);
  assert.equal(M.intensityOf(0), 0.6);
  assert.equal(M.intensityOf(0.5), 1);
  assert.ok(Math.abs(M.intensityOf(1) - 1.4) < 1e-12);
  assert.equal(M.beatEffective(0).eff, 0);
  assert.equal(M.beatEffective(1).eff, 1);
  assert.ok(Math.abs(M.beatEffective(3).eff - 2.2) < 1e-9);

  // Rule loop holds for first 55% then interpolates smoothly around the 5 settings
  const rHold = M.ruleAt(0, 0.40, 0);
  assert.equal(rHold.blend, 0);
  assert.equal(rHold.activeKey, 'ecosystem');
  const rMid = M.ruleAt(0, 0.80, 0.05);
  assert.ok(rMid.blend > 0 && rMid.blend < 1);
  assert.ok(rMid.cross > 0.17);
  const rWrap = M.ruleAt(4, 1.0, 0);
  assert.equal(rWrap.activeKey, 'ecosystem');

  // Consecutive bars step across all 4 quadrants of the 16:9 slide
  const quads = new Set();
  for (let b = 0; b < 4; b++) {
    const o = M.barRingOrigin(1, b);
    assert.ok(o.x > 0.1 && o.x < 0.9 && o.y > 0.1 && o.y < 0.9);
    quads.add(`${o.x > 0.5 ? 1 : 0},${o.y > 0.5 ? 1 : 0}`);
  }
  assert.equal(quads.size, 4, '4 consecutive bars visit all 4 quadrants');

  // 16-bar regional gyres: quiet mid-section, gather in bars 12..16, burst in bars 16..18
  const gQuiet = M.sectionGyres(6 * 4, 1, 4);
  assert.equal(gQuiet.active, false);
  const gGather = M.sectionGyres(14 * 4, 1, 4);
  assert.ok(gGather.gather > 0.8 && gGather.burst === 0 && gGather.centres.length === 4);
  const gBurst = M.sectionGyres(16.5 * 4, 1, 4);
  assert.ok(gBurst.burst > 0.5 && gBurst.gather === 0);
});

test('WebGL2 lifecycle: init, pre-warm, kicks, no-beat, buttons, stir gesture, mass cache and clean dispose', () => {
  const f = fakeGL(), sc = mod.createScene();
  sc.init(f.gl, { width: 160, height: 90, warmSteps: 8 });
  assert.equal(sc.qa.live, f.live.size);

  let t = 0;
  const fr = (extra = {}) => {
    t += 1 / 60;
    sc.frame({ t, beats: t * 2, energy: { level: 0.4, kick: 0 }, ...extra });
  };
  fr();
  assert.deepEqual(sc.qa.view.render, [120, 68], 'default renderScale 0.75');
  assert.deepEqual(sc.qa.view.grid, [480, 270], 'native 480x270 16:9 torus');
  assert.equal(sc.qa.view.floatTargets, true);
  assert.ok(sc.qa.metrics.totalSteps >= 9, '8 warmSteps + 1 frame step');

  // Beat 0 counts kicks without launching rings
  for (let i = 0; i < 4; i++) fr({ kicks: [0], controls: { beatGain: 0 } });
  assert.equal(sc.qa.metrics.beat.rings, 0);
  assert.equal(sc.qa.metrics.kicks, 4);

  // Beat 1 launches a ring; clock jump clears active rings
  fr({ kicks: [0], controls: { beatGain: 1 } });
  assert.equal(sc.qa.metrics.beat.rings, 1);
  t += 1 / 60;
  sc.frame({ t, beats: t * 2 + 48, kicks: [] });
  assert.equal(sc.qa.metrics.jumps, 1);
  assert.equal(sc.qa.metrics.beat.rings, 0, 'clock jump clears stale rings');

  // No-beat mode: audio-in low-band onsets launch rings via kicksFromEnergy
  let hi = false;
  for (let i = 0; i < 12; i++) {
    hi = !hi;
    t += 1 / 60;
    sc.frame({ t, beats: t * 2, beatWeight: 0, energy: { level: 0.5, kick: hi ? 0.85 : 0.05 } });
  }
  assert.ok(sc.qa.metrics.kicksFromEnergy >= 5, 'audio onsets trigger rings in no-beat mode');

  // All 4 action buttons + unknown slot
  assert.equal(sc.trigger('ring'), true);
  fr();
  assert.ok(sc.qa.metrics.ringPushes >= 1);
  assert.equal(sc.trigger('nextSetting'), true);
  fr();
  assert.equal(sc.qa.view.setting, 'shells', 'stepped from #21 ecosystem to #17 shells');
  assert.equal(sc.trigger('gyre'), true);
  fr();
  assert.ok(sc.qa.metrics.gyreGather > 0 || sc.qa.metrics.gyreBurst > 0);
  const reseedsBefore = sc.qa.metrics.reseeds;
  assert.equal(sc.trigger('reseed'), true);
  fr();
  assert.equal(sc.qa.metrics.reseeds, reseedsBefore + 1);
  assert.equal(sc.press(9), false);

  // Stir gesture: drag stroke + tap ring
  assert.equal(sc.gesture('other', { phase: 'start', x: 0.5, y: 0.5 }), false);
  assert.equal(sc.gesture('stir', { phase: 'start', id: 1, x: 0.25, y: 0.5 }), true);
  assert.equal(sc.gesture('stir', { phase: 'move', id: 1, x: 0.35, y: 0.55 }), true);
  fr();
  assert.equal(sc.gesture('stir', { phase: 'end', id: 1, x: 0.35, y: 0.55 }), true);
  const rp0 = sc.qa.metrics.ringPushes;
  sc.gesture('stir', { phase: 'start', id: 2, x: 0.6, y: 0.4 });
  sc.gesture('stir', { phase: 'end', id: 2, x: 0.601, y: 0.401 });
  fr();
  assert.equal(sc.qa.metrics.ringPushes, rp0 + 1, 'a tap launches a ring at the tap point');

  // On-demand GPU mass summary caches within a frame and refreshes on reset / next frame
  const r0 = f.count.reads;
  const m1 = sc.qa.mass;
  const m2 = sc.qa.mass;
  assert.equal(f.count.reads - r0, 1, 'cached within the same frame');
  assert.deepEqual(m1, m2);
  assert.equal(m1.nan, false);
  assert.ok(Math.abs(m1.mean - 0.09) < 1e-5);
  sc.reset();
  sc.qa.mass;
  assert.equal(f.count.reads - r0, 2, 'reset invalidates mass cache');

  // Color mask and stencil disabled each frame
  const masks0 = f.count.masks, st0 = f.count.stencil;
  fr();
  assert.ok(f.count.masks > masks0 && f.count.stencil > st0);

  // Re-init without dispose leaks nothing, and dispose frees 100% of live objects
  const countLive = f.live.size;
  sc.init(f.gl, { width: 160, height: 90, warmSteps: 2 });
  assert.equal(f.live.size, countLive);
  sc.dispose();
  assert.equal(f.live.size, 0, 'dispose frees every WebGL object');
});

test('failed init and failed resize free partial objects; resize retries every frame until it succeeds', () => {
  for (const bad of [
    () => fakeGL({ compileFail: true }),
    () => fakeGL({ linkFail: true }),
    () => fakeGL({ noFloat: true }),
    () => { const g = fakeGL(); g.failFrom(2); return g; },
    () => { const g = fakeGL(); g.failAt(6); return g; },
  ]) {
    const g = bad(), s = mod.createScene();
    assert.throws(() => s.init(g.gl, { width: 160, height: 90, warmSteps: 0 }));
    assert.equal(g.live.size, 0, 'failed init leaves zero leaked GL objects');
  }

  const f = fakeGL(), sc = mod.createScene();
  sc.init(f.gl, { width: 160, height: 90, warmSteps: 0 });
  sc.frame({ t: 0.1, beats: 0.2 });
  assert.deepEqual(sc.qa.view.render, [120, 68]);
  const before = f.live.size;

  // Failed explicit resize keeps old targets so drawing at old canvas size still works
  f.failAt(4);
  assert.throws(() => sc.resize(320, 180), /incomplete/);
  assert.equal(f.live.size, before, 'failed resize freed partial targets and kept old ones');
  sc.frame({ t: 0.15, beats: 0.3 });

  // When canvas drawingBuffer has resized and resize fails, every frame retries and throws until it works
  f.buf.w = 320;
  f.buf.h = 180;
  for (let i = 0; i < 3; i++) {
    f.failAt(3);
    assert.throws(() => sc.frame({ t: 0.2 + i / 60, beats: 0.4 }), /incomplete/);
    assert.equal(f.live.size, before);
  }
  sc.frame({ t: 0.3, beats: 0.6 });
  assert.deepEqual(sc.qa.view.render, [240, 135], 'draws at the new size once resize succeeds');
  assert.equal(sc.setRenderScale(0.5), 0.5);
  sc.frame({ t: 0.35, beats: 0.7 });
  assert.deepEqual(sc.qa.view.render, [160, 90]);
  assert.equal(f.live.size, before);
  sc.dispose();
  assert.equal(f.live.size, 0);
});

test('qa/experiments file for 54-flow-lenia passes experiment.mjs validate and test-set.mjs classify', () => {
  const expDir = path.join(REPO, 'qa/experiments');
  const hit = fs.readdirSync(expDir).filter(f => f.endsWith('.json')).map(f => ({
    file: f,
    raw: JSON.parse(fs.readFileSync(path.join(expDir, f), 'utf8')),
  })).find(x => x.raw && x.raw.id === '54-flow-lenia');
  assert.ok(hit, 'found qa/experiments/*.json for 54-flow-lenia');
  assert.deepEqual(validate(hit.raw).errors, []);

  const prNum = /^\d+\.json$/.test(hit.file) ? Number(hit.file.replace(/\.json$/, '')) : 9999;
  const files = [
    'experiments/54-flow-lenia-math.mjs',
    'experiments/54-flow-lenia.mjs',
    'experiments/stills/54-flow-lenia.jpg',
    `qa/experiments/${prNum}.json`,
    'qa/runner/test/flow-lenia54.test.mjs',
  ].map(p => ({ status: 'added', path: p }));
  const modes = new Map(files.map(f => [f.path, '100644']));
  const set = JSON.parse(fs.readFileSync(path.join(REPO, 'experiments/set.json'), 'utf8'));
  const res = classify({
    pr: prNum,
    files,
    set,
    qaJson: hit.raw,
    validate: s => SetLib.validate(s),
    sizes: new Map(),
    mainFiles: ['experiments/05-flow-lenia.html', 'experiments/50-paint-water.mjs', 'experiments/52-falling-leaves.mjs'],
    modes,
  });
  assert.deepEqual(res, {
    ok: true,
    entry: {
      name: 'Flow Lenia',
      page: 'scene.html',
      query: { s: '54-flow-lenia', speciesKnob: '2', driftKnob: '3', currentKnob: '4' },
    },
  });
});

const CHROME_LIMIT_MS = 180e3;
const hasChrome = fs.existsSync(DEFAULT_CHROME);

function gatePasses(g, v) {
  if (g.equals !== undefined) return v === g.equals;
  return (g.min === undefined || v >= g.min) && (g.max === undefined || v <= g.max);
}

test('54: every hard value.* gate in qa/experiments passes on a real GPU in headless Chrome', {
  skip: !hasChrome && `no Chrome at ${DEFAULT_CHROME}`,
}, async t => {
  const expDir = path.join(REPO, 'qa/experiments');
  const hit = fs.readdirSync(expDir).filter(f => f.endsWith('.json')).map(f => ({
    file: f,
    raw: JSON.parse(fs.readFileSync(path.join(expDir, f), 'utf8')),
  })).find(x => x.raw && x.raw.id === '54-flow-lenia');
  assert.ok(hit);
  const SPEC = hit.raw;

  let srv = null, C = null;
  try {
    srv = await serveExperiments({ port: 0 });
    C = await launchChrome({ prefix: 'fl54-values-', name: 'flow-lenia54.test.mjs', limitMs: CHROME_LIMIT_MS });
    const readExprs = `JSON.stringify({ ${Object.entries(SPEC.values).map(([k, e]) => `${JSON.stringify(k)}: (() => { try { return ${e}; } catch (e) { return 'throws'; } })()`).join(', ')} })`;

    for (const v of SPEC.variants) {
      const q = new URLSearchParams({
        ...SPEC.params,
        ...Object.fromEntries(Object.entries(v.params).map(([k, x]) => [k, String(x)])),
        clock: 'metronome',
        audio: 'clock',
      });
      const steps = (v.name === 'g1' || v.name === 'nobeat') ? 300 : 90;
      const p = await C.openPage({ url: `${srv.base}/scene.html?${q}`, width: 1920, height: 1080, init: STEPPER });
      for (let i = 0; i < 100; i++) {
        const up = await p.evaluate(`!!(window.__flowStep && window.__qa && window.__qa.clock && document.readyState === 'complete')`).catch(() => false);
        if (up) break;
        await new Promise(r => setTimeout(r, 50));
      }
      const vals = JSON.parse(await p.evaluate(`(() => {
        for (let i = 0; i < ${steps}; i++) { __flowStep.advance(); __flowStep.frame(); }
        const __qa = window.__qa;
        return ${readExprs};
      })()`));
      await p.close();
      t.diagnostic(`${v.name}: g=${vals.g} w=${vals.w} frames=${vals.frames} kicks=${vals.kicks} mass=${vals.massMean}`);
      const gates = SPEC.gates.filter(g => g.metric.startsWith('value.') && !g.report && (!g.variant || [].concat(g.variant).includes(v.name)));
      for (const g of gates) {
        const k = g.metric.slice(6);
        assert.ok(gatePasses(g, vals[k]), `${v.name}: "${g.name || g.metric}" read ${JSON.stringify(vals[k])}`);
      }
    }
  } finally {
    if (C) await C.close();
    if (srv) srv.close();
  }
});
