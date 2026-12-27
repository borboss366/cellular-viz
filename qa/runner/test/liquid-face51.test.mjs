// 51 Liquid Face: the maths (experiments/51-liquid-face-math.mjs), the file (experiments/assets/51/face.glb against
// face.json and the scripts that made them), and the module's shape and life on the scene host (a WebGL2 stand-in)
//   node --test qa/runner/test/liquid-face51.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as M from '../../../experiments/51-liquid-face-math.mjs';
import * as mod from '../../../experiments/51-liquid-face.mjs';
import { checkAdapter } from '../../../experiments/host/adapters.js';
import { checkControls } from '../../../experiments/host/map.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const GLB = fs.readFileSync(path.join(REPO, 'experiments/assets/51/face.glb')), META = JSON.parse(fs.readFileSync(path.join(REPO, 'experiments/assets/51/face.json'), 'utf8'));
const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const FACE = M.readFace(ab(GLB));
const job = M.neighbourJob(FACE.pos, FACE.index); job.step();
const NB = job.result;

test('the host takes its adapter and its controls', () => {
  assert.equal(checkAdapter(mod.HOST), null); assert.equal(checkControls(mod.CONTROLS), null);
  assert.deepEqual(mod.TRIGGERS.map(t => t.name), ['flood', 'colour', 'palette', 'drain'], 'the brief\'s four buttons');
  assert.deepEqual(mod.CONTROLS.filter(c => c.kind === 'range').map(c => c.name), ['beat', 'pour', 'runny', 'drips', 'last', 'layer', 'shape', 'camera', 'intensity'], 'the brief\'s nine ranges');
  assert.ok(!mod.CONTROLS.some(c => c.name === 'shine') && mod.DETAIL.some(d => d.name === 'shine'), 'shine is a detail option, not a knob');
  assert.doesNotThrow(() => mod.HOST.hud({}, {})); assert.doesNotThrow(() => mod.HOST.hud(undefined, undefined));
});

test('the file: face.json describes face.glb, and both scripts are the ones that made them', () => {
  assert.equal(GLB.length, META.bytes); assert.equal(sha(GLB), META.sha256, 'the packer is deterministic: the json holds the file\'s hash');
  assert.equal(sha(fs.readFileSync(path.join(REPO, META.script))), META.scriptSha256, 'tools/blender/51-bust.py changed without making the file again');
  assert.equal(sha(fs.readFileSync(path.join(REPO, META.packer))), META.packerSha256, 'tools/blender/51-pack.mjs changed without packing again');
  assert.equal(FACE.n, META.vertices); assert.equal(FACE.index.length / 3, META.triangles);
  assert.match(META.licence, /CC0/); assert.match(META.source, /a8bc2d54ff0ac92e78ff71431b1023eda42bf482/);
  assert.deepEqual(FACE.drips.map(d => [d.i, d.land]), META.drips, 'the drip places in the file are the json\'s');
  for (let k = 0; k < 3; k++) {
    let lo = Infinity, hi = -Infinity; for (let i = 0; i < FACE.n; i++) { lo = Math.min(lo, FACE.pos[i * 3 + k]); hi = Math.max(hi, FACE.pos[i * 3 + k]); }
    assert.ok(Math.abs(lo - META.positionMin[k]) < 1e-6 && Math.abs(hi - META.positionMax[k]) < 1e-4, `axis ${k}: the bounds`);
  }
  for (let i = 0; i < FACE.index.length; i++) assert.ok(FACE.index[i] < FACE.n);
  for (let i = 0; i < FACE.n; i++) { const l = Math.hypot(FACE.nor[i * 3], FACE.nor[i * 3 + 1], FACE.nor[i * 3 + 2]); if (Math.abs(l - 1) > 0.02) assert.fail(`normal ${i} is ${l} long`); }
  assert.ok(GLB.length < 5.5e6, 'packed under 5.5 MB (Blender\'s was 7.6 MB)');
});

test('the neighbours: the sliced job gives exactly the prototype\'s, mutual, at most eight, every edge of the mesh', () => {
  assert.ok(NB, 'no vertex of the shipped mesh has more than eight edges');
  assert.deepEqual(NB, M.neighbours(FACE.pos, FACE.index), 'slot for slot the prototype\'s global sort');
  const n = FACE.n; let lo = 9, hi = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let k = 0; k < 8; k++) { const j = NB[i * 8 + k]; if (j < 0) continue; c++; let back = false; for (let q = 0; q < 8; q++) if (NB[j * 8 + q] === i) back = true; if (!back) assert.fail(`${i} -> ${j} is not mutual`); }
    lo = Math.min(lo, c); hi = Math.max(hi, c);
  }
  assert.ok(lo >= 3 && hi <= 8, `valence ${lo}..${hi}`);
  // in small slices the answer is the same
  let t = 0; const slow = M.neighbourJob(FACE.pos, FACE.index, () => (t += 1)); let steps = 0; while (!slow.step(2)) steps++;
  assert.ok(steps > 10, 'it did stop and go on'); assert.deepEqual(slow.result, NB);
  // a vertex with nine edges: the job says so, and the prototype's rule (its cap) is the fallback
  const fan = [], P = [0, 0, 0]; for (let k = 0; k < 9; k++) { P.push(Math.cos(k * 0.7), 0, Math.sin(k * 0.7)); fan.push(0, k + 1, (k + 1) % 9 + 1); }
  const j9 = M.neighbourJob(new Float32Array(P), new Uint32Array(fan)); assert.equal(j9.step(), true); assert.equal(j9.result, null);
});

test('stability: what a vertex can give away in a substep stays under all it holds', () => {
  // flow: each of 8 edges takes at most FLOW_MAX of the excess over the rest; levelling: each takes LEVEL_K of the
  // difference, at most the vertex's own height (the brief, "Stability"); the shader is written from these numbers
  assert.ok(8 * M.FLOW_MAX + 8 * M.LEVEL_K < 1, `${8 * M.FLOW_MAX} + ${8 * M.LEVEL_K}`);
  const src = fs.readFileSync(path.join(REPO, 'experiments/51-liquid-face.mjs'), 'utf8');
  assert.match(src, /\$\{M\.FLOW_MAX\.toFixed\(3\)\}/); assert.match(src, /\$\{M\.LEVEL_K\.toFixed\(3\)\}/);
});

test('the knobs: finite at both ends, the middle is the prototype\'s look, the ends as the brief says', () => {
  for (const f of [M.pourRate, M.runny, M.lastTau, M.dripOf, M.layerOf, M.bareOf, M.shineOf, M.intensityOf]) { for (const v of [0, 0.5, 1]) assert.ok(Number.isFinite(f(v))); assert.equal(f(undefined), f(0.5)); assert.equal(f(NaN), f(0.5)); }
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
  near(M.pourRate(1) / M.pourRate(0), 8); near(M.runny(1) / M.runny(0), 8); near(M.dripOf(1) / M.dripOf(0), 8);
  near(M.lastTau(0), 13.75); near(M.lastTau(1), 220); near(M.lastTau(0.5), 55);
  near(M.layerOf(0.5), 2 * 0.7); near(M.layerOf(0), 0);                       // the prototype's slider 0.7, its uLayer 2 x 0.7
  near(M.bareOf(0.5), 0.6 * 2 ** (6 * (0.1 - 0.5))); assert.equal(M.bareOf(0), 0);   // its slider 0.1; 0 is nothing
  near(M.shineOf(0.5), 1); near(M.intensityOf(0), 0.6); near(M.intensityOf(0.5), 1); near(M.intensityOf(1), 1.4);
  assert.equal(mod.intensityOf(0.5), 1);
  const c = M.cameraAt({ beats: 0, near: 0.5 }), f = M.cameraAt({ beats: 0, near: 0 }), n = M.cameraAt({ beats: 0, near: 1 });
  assert.ok(f.dist > c.dist && c.dist > n.dist, 'camera: far ... near');
});

// signals shaped as the host gives them (measured on the scene's page; see docs/scenes/51-liquid-face.md)
const run = (fn, seconds, opts = {}) => { let s = M.followStart(); const out = []; for (let i = 0; i < seconds * 60; i++) { s = M.follow(s, fn(i / 60), 1 / 60, { beatsPassed: 2 / 60, ...opts }); out.push({ ...s, flowNow: M.flowFrom(s) }); } return out; };
// the metronome as the host gave it, recorded (fixtures/liquid-face51-metronome.json: 20 s, level 0.18-0.47 each beat)
const MET = JSON.parse(fs.readFileSync(path.join(REPO, 'qa/runner/test/fixtures/liquid-face51-metronome.json'), 'utf8'));
const music = t => 0.6 + 0.03 * Math.sin(t * 1.3) + 0.01 * Math.sin(t * 9.1);   // a steady stretch of a track, about 0.6 (measured 0.45-0.71)
test('the pour: the metronome and music pour, silence pours nothing and drains fast', () => {
  let s = M.followStart(); const met = [];
  MET.level.forEach((l, i) => { s = M.follow(s, l, MET.dt[Math.max(0, i - 1)], { beatsPassed: 2 * MET.dt[Math.max(0, i - 1)] }); met.push(M.flowFrom(s)); });
  assert.ok(Math.min(...MET.level) < 0.2 && Math.max(...MET.level) > 0.44, 'the recording swings as measured');
  assert.ok(met.slice(60).every(f => f > 0.62), 'the metronome: a full pour all through');
  assert.ok(run(music, 30).slice(600).every(s => s.flowNow > 0.62 && !s.quiet), 'music: a full pour all through');
  const r = run(() => 0, 20); assert.ok(r.every(s => s.flowNow === 0 || s.thread) && r[100].quiet, 'digital silence: nothing (until the thread)');
  assert.ok(M.tauFrom(r[100], 55) < 4, 'quiet: the paint drains in seconds (the prototype\'s rule)');
  const none = run(() => NaN, 5); assert.ok(none.every(s => s.flowNow > 0.62), 'no level at all: a steady pour');
});
test('the pour: a breakdown drains, the drop after it floods, and the curve is the same for a quiet and a loud track', () => {
  for (const gain of [-0.15, 0, 0.1]) {   // the same song 10 dB quieter or 7 dB louder: the same pour
    const song = t => gain + (t < 20 ? music(t) : t < 36 ? music(t) - 0.2 : music(t));
    const r = run(song, 45), floods = r.filter((s, i) => s.flood && !(i && r[i - 1].flood)).length;
    assert.ok(r.slice(25 * 60, 34 * 60).every(s => s.quiet), `gain ${gain}: the breakdown is quiet`);
    assert.ok(r.slice(5 * 60, 19 * 60).every(s => !s.quiet && s.flowNow > 0.62), `gain ${gain}: the music before it pours`);
    assert.equal(floods, 1, `gain ${gain}: one flood, when it comes back`);
    assert.ok(r.slice(36 * 60, 37 * 60).some(s => s.flood));
  }
});
test('the pour: after 8 bars of quiet a thin thread comes back; thread=false keeps it black', () => {
  const r = run(t => (t < 10 ? music(t) : 0), 40, { beatsPassed: 2 / 60, bpb: 4 });   // 120 bpm: 8 bars = 16 s
  const at = s => r[Math.round(s * 60)];
  assert.ok(!at(25).thread && at(25).flowNow === 0, '7.5 bars in: still nothing');
  assert.ok(at(27).thread && Math.abs(at(27).flowNow - M.LEVEL.THREAD) < 1e-9, '8.5 bars in: the thread');
  assert.equal(M.tauFrom(at(27), 55), 55, 'the thread\'s paint lasts as the knob says');
  const off = run(t => (t < 10 ? music(t) : 0), 40, { thread: false });
  assert.ok(off.slice(12 * 60).every(s => s.flowNow === 0 && !s.thread), 'thread=false: it stays black');
  // bars are counted in beats: at 60 bpm the thread waits twice as long
  const slow = run(t => (t < 10 ? music(t) : 0), 50, { beatsPassed: 1 / 60 });
  assert.ok(!slow[Math.round(40 * 60)].thread && slow[Math.round(43 * 60)].thread);
});

test('place, colour and the camera are pure functions of the look\'s beats', () => {
  for (let b = -64; b < 200; b += 0.37) { const p = M.placeAt(b, 3); assert.ok(Math.abs(p[0]) < 0.6 && Math.abs(p[1]) < 0.5); assert.ok(M.colourAt(b) >= 0 && M.colourAt(b) < 4); const c = M.cameraAt({ beats: b }); assert.ok(c.eye.every(Number.isFinite) && c.eye[1] >= 0.12); }
  assert.deepEqual(M.placeAt(17.2, 5), M.placeAt(17.2, 5));
});

// a WebGL2 stand-in: counts what is alive, fails a framebuffer on demand, and refuses a freed object
function fakeGL({ parallel = false, linkFail = false } = {}) {
  const C = { FRAMEBUFFER_COMPLETE: 36053, ACTIVE_UNIFORMS: 35718, LINK_STATUS: 35714, TIMEOUT_EXPIRED: 37147, ALREADY_SIGNALED: 37146, WAIT_FAILED: 37149, MAX_SAMPLES: 36183 };
  const dead = new Set(), live = new Set(), syncs = new Set(), buf = { w: 160, h: 90 }, count = { made: 0 }; let fail = 0, n = 0;
  const made = () => { const o = { id: ++n }; live.add(o); count.made++; return o; };
  const kill = o => { if (o) { if (dead.has(o)) throw new Error('freed twice'); live.delete(o); dead.add(o); } };
  const use = o => { if (o && dead.has(o)) throw new Error('a freed object was bound'); };
  const fns = {};
  for (const k of ['Texture', 'Framebuffer', 'Renderbuffer', 'Buffer', 'VertexArray', 'Shader', 'Program']) { fns['create' + k] = made; fns['delete' + k] = kill; }
  Object.assign(fns, {
    bindTexture: (_, o) => use(o), bindFramebuffer: (_, o) => use(o), bindRenderbuffer: (_, o) => use(o), bindBuffer: (_, o) => use(o), bindVertexArray: o => use(o), useProgram: o => use(o),
    getExtension: k => (k === 'KHR_parallel_shader_compile' ? (parallel ? { COMPLETION_STATUS_KHR: 37297 } : null) : {}), getShaderParameter: () => true,
    getProgramParameter: (_, k) => (k === C.ACTIVE_UNIFORMS ? 0 : k === C.LINK_STATUS ? !linkFail : true), getShaderInfoLog: () => (linkFail ? 'ERROR: 0:1: a broken shader' : ''), getProgramInfoLog: () => '', getParameter: k => (k === C.MAX_SAMPLES ? 4 : 0), isContextLost: () => false,
    checkFramebufferStatus: () => (fail && --fail === 0 ? 0 : C.FRAMEBUFFER_COMPLETE),
    fenceSync: () => { const s = { sync: ++n }; syncs.add(s); return s; }, deleteSync: s => { if (!syncs.delete(s)) throw new Error('a sync freed twice'); }, clientWaitSync: () => C.TIMEOUT_EXPIRED,
  });
  const gl = new Proxy({}, { get: (_, k) => (k === 'drawingBufferWidth' ? buf.w : k === 'drawingBufferHeight' ? buf.h : k in fns ? fns[k] : k in C ? C[k] : /^[A-Z0-9_]+$/.test(k) ? 1000 + k.length : () => {}) });
  return { gl, live, syncs, buf, count, failAt: k => { fail = k; } };
}
const settle = () => new Promise(r => setTimeout(r, 0));
const until = async (sc, ok, max = 400, extra = {}) => { let i = 0; for (; i < max && !ok(); i++) { sc.frame({ t: i / 60, beats: i / 30, ...extra }); if (i % 8 === 0) await settle(); } return i; };

test('the start: black until the file is in and the head is painted; then ready, and the drips read back without a fence', async () => {
  const f = fakeGL({ parallel: true }), sc = mod.createScene({ load: async () => ab(GLB) });
  sc.init(f.gl, { width: 160, height: 90 });
  sc.frame({ t: 0, beats: 0 }); assert.equal(sc.qa.ready, false);
  const calls = 1 + await until(sc, () => sc.qa.ready);
  assert.equal(sc.qa.ready, true); assert.ok(sc.qa.metrics.black > 3, 'black frames while it made the shape');
  assert.equal(sc.qa.metrics.frames, 1, 'the frame that became ready drew the head');
  assert.equal(sc.qa.metrics.black + sc.qa.metrics.frames, calls, 'and was not counted black too');
  for (let i = 0; i < 60; i++) sc.frame({ t: 7 + i / 60, beats: 14 + i / 30, energy: { level: 0.5 } });
  assert.ok(sc.qa.metrics.syncReads >= 3, 'the stand-in\'s fence never resolves: the reads were taken at once after 8 frames');
  assert.ok(f.syncs.size <= 1);
  sc.dispose(); assert.equal(f.live.size, 0, 'dispose frees everything'); assert.equal(f.syncs.size, 0, 'and the fence');
});
test('init, dispose and init again leak nothing; an answer after a dispose is dropped; a failed load throws every frame', async () => {
  const f = fakeGL();
  let release; const late = new Promise(r => { release = r; });
  const sc = mod.createScene({ load: () => late.then(() => ab(GLB)) });
  sc.init(f.gl, { width: 160, height: 90 }); sc.frame({ t: 0, beats: 0 });
  sc.dispose(); assert.equal(f.live.size, 0);
  release(); await settle(); await settle();
  assert.doesNotThrow(() => sc.frame({ t: 0.1, beats: 0.2 }), 'disposed: a frame does nothing'); assert.equal(f.live.size, 0, 'the late answer made nothing');
  // again, to the end
  const sc2 = mod.createScene({ load: async () => ab(GLB) });
  sc2.init(f.gl, { width: 160, height: 90 }); await until(sc2, () => sc2.qa.ready); const first = f.live.size;
  sc2.dispose(); assert.equal(f.live.size, 0);
  sc2.init(f.gl, { width: 160, height: 90 }); await until(sc2, () => sc2.qa.ready); assert.equal(f.live.size, first, 'the same objects, none left over');
  sc2.init(f.gl, { width: 160, height: 90 }); assert.ok(f.live.size < first, 'a second init without a dispose starts clean'); sc2.dispose(); assert.equal(f.live.size, 0);
  // a file that does not load
  const sc3 = mod.createScene({ load: async () => { throw new Error('404'); } });
  sc3.init(f.gl, { width: 160, height: 90 }); await settle(); await settle();
  for (let i = 0; i < 3; i++) assert.throws(() => sc3.frame({ t: i / 60, beats: 0 }), /404/, 'the panic path: it throws each frame');
  sc3.dispose(); assert.equal(f.live.size, 0);
  // init that fails frees what it made (the host skips dispose then)
  const g = fakeGL(); g.failAt(1); const sc4 = mod.createScene({ load: async () => ab(GLB) });
  assert.throws(() => sc4.init(g.gl, { width: 160, height: 90 }), /incomplete/); assert.equal(g.live.size, 0);
});
test('resize: a framebuffer that fails keeps the old targets and throws; every frame tries again until it works', async () => {
  const f = fakeGL(), sc = mod.createScene({ load: async () => ab(GLB) });
  sc.init(f.gl, { width: 160, height: 90 }); await until(sc, () => sc.qa.ready);
  sc.frame({ t: 9, beats: 18 }); assert.deepEqual(sc.qa.view.render, [160, 90]);
  const before = f.live.size;
  f.buf.w = 320; f.buf.h = 180;
  // a resize checks three framebuffers (the resolve target's, the mirror's, the multisampled one's): each in turn fails
  for (const k of [1, 2, 3]) {
    f.failAt(k); assert.throws(() => sc.resize(320, 180), /incomplete/, `the ${k}. check fails`); assert.equal(f.live.size, before, `the ${k}. check: what the failed resize made is freed`);
    for (let i = 0; i < 3; i++) { f.failAt(k); assert.throws(() => sc.frame({ t: 9.1 + i / 60, beats: 18.2 }), /incomplete/); assert.equal(f.live.size, before, `the ${k}. check, frame ${i + 1}: nothing kept`); }
  }
  sc.frame({ t: 9.2, beats: 18.4 }); assert.deepEqual(sc.qa.view.render, [320, 180], 'the next frame that can, draws at the new size'); assert.equal(f.live.size, before);
  assert.equal(sc.setRenderScale(0.5), 0.5); sc.frame({ t: 9.3, beats: 18.6 }); assert.deepEqual(sc.qa.view.render, [160, 90]); assert.equal(f.live.size, before);
  sc.dispose(); assert.equal(f.live.size, 0);
});
test('clock jumps: the look runs on its own clock, and a jump lands no beat', async () => {
  const f = fakeGL(), sc = mod.createScene({ load: async () => ab(GLB) });
  sc.init(f.gl, { width: 160, height: 90 }); await until(sc, () => sc.qa.ready);
  let t = 10, b = 20; for (let i = 0; i < 120; i++) { t += 1 / 60; b += 1 / 30; sc.frame({ t, beats: b }); }
  const lb = sc.qa.view.lookBeats, jumps = sc.qa.metrics.jumps;
  t += 1 / 60; b += 1.5; sc.frame({ t, beats: b });   // the beat clock jumps 1.5 beats forward
  assert.equal(sc.qa.metrics.jumps, jumps + 1);
  assert.ok(Math.abs(sc.qa.view.lookBeats - lb - 1 / 30) < 0.01, `the look moved one frame's beats, not the jump (${sc.qa.view.lookBeats - lb})`);
  t += 1 / 60; b -= 3; sc.frame({ t, beats: b });     // and back
  assert.equal(sc.qa.metrics.jumps, jumps + 2); assert.ok(sc.qa.view.lookBeats > lb);
  sc.dispose();
});
test('the buttons: flood, next colour, next palette, drain', async () => {
  const f = fakeGL(), sc = mod.createScene({ load: async () => ab(GLB) });
  sc.init(f.gl, { width: 160, height: 90 }); await until(sc, () => sc.qa.ready);
  sc.frame({ t: 9, beats: 18 }); const p0 = sc.qa.view.palette, c0 = sc.qa.view.paint, fl = sc.qa.metrics.floods;
  assert.equal(sc.trigger('flood'), true); assert.equal(sc.trigger('colour'), true); assert.equal(sc.trigger('palette'), true); assert.equal(sc.trigger('drain'), true); assert.equal(sc.trigger('nope'), false);
  sc.frame({ t: 9.02, beats: 18.04 });
  assert.equal(sc.qa.metrics.floods, fl + 1); assert.notEqual(sc.qa.view.palette, p0); assert.equal(sc.qa.view.paint, (c0 + 1) % 4);
  sc.dispose();
});

test('a start in silence keeps its warm-up paint: the warm-up runs on the knob\'s life, not the drain\'s', async () => {
  const f = fakeGL(), sc = mod.createScene({ load: async () => ab(GLB) });
  sc.init(f.gl, { width: 160, height: 90 }); await until(sc, () => sc.qa.ready, 400, { energy: { level: 0 } });
  assert.equal(sc.qa.metrics.quiet, true, 'it opened in silence');
  assert.ok(sc.qa.metrics.tauNow < 4, 'the live film drains');
  assert.equal(sc.qa.metrics.warmTau, M.lastTau(0.5), 'the warm-up kept the knob\'s 55 s');
  sc.dispose(); assert.equal(f.live.size, 0);
});
// a failure in the start: kept (the model says error, the message kept), everything freed, nothing made again
async function failsOnce(f, sc, re) {
  sc.init(f.gl, { width: 160, height: 90 });
  let thrown = null; for (let i = 0; i < 400 && !thrown; i++) { try { sc.frame({ t: i / 60, beats: i / 30 }); } catch (e) { thrown = e; } if (i % 8 === 0) await settle(); }
  assert.ok(thrown, 'it threw'); assert.match(thrown.message, re);
  assert.equal(sc.qa.view.model.state, 'error'); assert.match(sc.qa.view.model.error, re);
  assert.equal(f.live.size, 0, 'everything made so far is freed');
  const made = f.count.made;
  for (let i = 0; i < 5; i++) assert.throws(() => sc.frame({ t: 9 + i / 60, beats: 18 }), re, 'the panic path: the same error each frame');
  sc.resize(320, 180); sc.resize(640, 360); assert.equal(sc.setRenderScale(0.5), 0.5);   // the host resizes before its next frame
  assert.equal(f.count.made, made, 'no second allocation, a resize after the failure included'); assert.equal(f.live.size, 0); assert.equal(sc.qa.ready, false);
  sc.dispose(); assert.equal(f.live.size, 0);
}
test('the start fails loud and once: a corrupt file', async () => {
  const bad = new Uint8Array(64); bad.set([0x67, 0x6c, 0x54, 0x46], 0);
  await failsOnce(fakeGL(), mod.createScene({ load: async () => bad.buffer }), /cut short|not a \.glb/);
});
test('the start fails loud and once: a program that does not link, its log kept', async () => {
  await failsOnce(fakeGL({ linkFail: true }), mod.createScene({ load: async () => ab(GLB) }), /a broken shader/);
});
test('the start fails loud and once: a film target the device cannot draw to', async () => {
  const f = fakeGL(), sc = mod.createScene({ load: async () => ab(GLB) });
  const init = sc.init; sc.init = (g, o) => { init(g, o); f.failAt(1); };   // the next framebuffer made after init: the film's first
  await failsOnce(f, sc, /cannot draw to these textures/);
});
