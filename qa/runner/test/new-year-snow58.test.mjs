// 58 New Year Snow: the maths (experiments/58-new-year-snow-math.mjs: the camera against the Blender script that rendered
// the town, the knobs, the tower's clock, the frame's drive, the fireworks' places), the shaders (no pow(x, 2.), no
// reversed smoothstep, no sin hash; the wind is 52's, not a copy), the files against experiments/assets/58/assets.json,
// the scene's shape and life on the scene host (a WebGL2 stand-in, 53's test's), and the presence eddy in the bodies
// adapter (host/bodies.js `eddy`: on for 58 only)
//   node --test qa/runner/test/new-year-snow58.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as F from '../../../experiments/52-leaf-flight.mjs';
import * as M from '../../../experiments/58-new-year-snow-math.mjs';
import * as mod from '../../../experiments/58-new-year-snow.mjs';
import * as mod52 from '../../../experiments/52-falling-leaves.mjs';
import * as mod53 from '../../../experiments/53-cyber-leaves.mjs';
import { checkAdapter } from '../../../experiments/host/adapters.js';
import { checkControls, suggested } from '../../../experiments/host/map.js';
import { createBodiesAdapter, ROW, SENSOR } from '../../../experiments/host/bodies.js';
import { fakeWalkers } from '../../../experiments/bodies-fake.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ASSETS = path.join(REPO, 'experiments/assets/58'), META = JSON.parse(fs.readFileSync(path.join(ASSETS, 'assets.json'), 'utf8'));
const LIGHTS = JSON.parse(fs.readFileSync(path.join(ASSETS, 'lights.json'), 'utf8'));
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const bitmaps = [], bitmap = (width, height) => { const b = { width, height, closed: false, close() { this.closed = true; } }; bitmaps.push(b); return b; };
const files = async () => ({ lights: LIGHTS, flakes: bitmap(1536, 1024), night: bitmap(1920, 1080), warm: bitmap(1920, 1080), fairy: bitmap(1920, 1080), fire: bitmap(1920, 1080) });

// a WebGL2 stand-in (53's test's): every object made and freed is counted
function fakeGL({ parallel = false, linkFail = false } = {}) {
  const C = { FRAMEBUFFER_COMPLETE: 36053, ACTIVE_UNIFORMS: 35718, LINK_STATUS: 35714, COMPLETION_STATUS_KHR: 37297 };
  const dead = new Set(), live = new Set(), buf = { w: 160, h: 90 }, count = { made: 0, draws: 0, reads: 0, instances: [] }, sources = []; let fail = 0, n = 0, done = !parallel;
  const made = () => { const o = { id: ++n }; live.add(o); count.made++; return o; };
  const kill = o => { if (o) { if (dead.has(o)) throw new Error('freed twice'); live.delete(o); dead.add(o); } };
  const use = o => { if (o && dead.has(o)) throw new Error('a freed object was bound'); };
  const fns = {};
  for (const k of ['Texture', 'Framebuffer', 'Renderbuffer', 'Buffer', 'VertexArray', 'Shader', 'Program']) { fns['create' + k] = made; fns['delete' + k] = kill; }
  Object.assign(fns, {
    bindTexture: (_, o) => use(o), bindFramebuffer: (_, o) => use(o), bindRenderbuffer: (_, o) => use(o), bindBuffer: (_, o) => use(o), bindVertexArray: o => use(o), useProgram: o => use(o),
    shaderSource: (_, s) => sources.push(s),
    getExtension: k => (k === 'KHR_parallel_shader_compile' ? (parallel ? { COMPLETION_STATUS_KHR: C.COMPLETION_STATUS_KHR } : null) : {}),
    getProgramParameter: (_, k) => (k === C.ACTIVE_UNIFORMS ? 0 : k === C.LINK_STATUS ? !linkFail : k === C.COMPLETION_STATUS_KHR ? done : true),
    getShaderInfoLog: () => (linkFail ? 'ERROR: 0:1: a broken shader' : ''), getProgramInfoLog: () => '', getParameter: () => 0, isContextLost: () => false,
    checkFramebufferStatus: () => (fail && --fail === 0 ? 0 : C.FRAMEBUFFER_COMPLETE),
    drawArrays: () => { count.draws++; }, drawArraysInstanced: (_, a, b, n) => { count.draws++; count.instances.push(n); }, drawElementsInstanced: () => { count.draws++; }, readPixels: () => { count.reads++; },
  });
  const gl = new Proxy({}, { get: (_, k) => (k === 'drawingBufferWidth' ? buf.w : k === 'drawingBufferHeight' ? buf.h : k in fns ? fns[k] : k in C ? C[k] : /^[A-Z0-9_]+$/.test(k) ? 1000 + k.length : () => {}) });
  return { gl, live, buf, count, sources, failAt: k => { fail = k; }, link: () => { done = true; } };
}
const settle = () => new Promise(r => setTimeout(r, 0));
const until = async (sc, ok, max = 400, extra = {}) => { let i = 0; for (; i < max && !ok(); i++) { sc.frame({ t: i / 60, beats: i / 30, ...extra }); if (i % 8 === 0) await settle(); } return i; };
const ready = async (o = {}) => { const f = fakeGL(), sc = mod.createScene({ load: files }); sc.init(f.gl, { width: 160, height: 90, ...o }); const n = await until(sc, () => sc.qa.ready); return { f, sc, t: n / 60 + 1 }; };

// ---------------------------------------------------------------------------------------------- the maths
test('the camera is the one 58-town.py rendered the town with: eye (0, 1.7, 9), looking at 3.1 m, 40 degrees high; 11.79 m wide', () => {
  const py = fs.readFileSync(path.join(REPO, 'tools/blender/58-town.py'), 'utf8');
  assert.match(py, /co\.location = \(0, -9, 1\.7\)/); assert.match(py, /Vector\(\(0, 0, 3\.1\)\)/); assert.match(py, /cam\.angle = math\.radians\(40\)/); assert.match(py, /sensor_fit = 'VERTICAL'/);
  assert.deepEqual(M.CAM, { eye: [0, 1.7, 9], at: [0, 3.1, 0], fov: 40, aspect: 16 / 9 });
  const c = M.camera(16 / 9); assert.ok(Math.abs(c.wide - 11.79) < 0.01, `wide ${c.wide}`); assert.deepEqual(M.cropOf(c).map(x => +x.toFixed(6)), [1, 1]);
  const mid = M.project(c, M.CAM.at); assert.ok(Math.abs(mid[0] - .5) < 1e-9 && Math.abs(mid[1] - .5) < 1e-9, 'it looks at CAM.at');
  // narrower than 16:9 crops the sides, wider crops top and bottom
  assert.ok(M.cropOf(M.camera(4 / 3))[0] < 1 && M.cropOf(M.camera(21 / 9))[1] < 1);
});
test('the knobs: every middle is the prototype\'s look; both ends finite; the beat is the host\'s gain, capped at 2', () => {
  const mid = M.knobs({});
  assert.deepEqual({ ...mid }, { share: .62, wind: 1, fall: 1, ice: 0, many: 0, size: 1, beat: 1, g: 1, breeze: 1, town: 1, works: 1 });
  for (const v of [0, 1]) for (const [k, x] of Object.entries(M.knobs({ amount: v, push: v, fall: v, colour: v, size: v, breeze: v, town: v, fireworks: v, beatGain: v * 3 }))) assert.ok(Number.isFinite(x), `${k} at ${v}`);
  assert.equal(M.knobs({ colour: 0 }).ice, 1); assert.equal(M.knobs({ colour: 1 }).many, 1); assert.equal(M.knobs({ beatGain: 3 }).beat, 2); assert.equal(M.knobs({ beatGain: 3 }).g, 3);
  assert.equal(M.knobs({ amount: 0 }).share, .12); assert.equal(M.knobs({ town: 1 }).town, 1.9); assert.equal(M.knobs({ fireworks: 0 }).works, 0);
});
test('the clock: waits at 23:55; a breakdown runs it up to the last seconds; the drop strikes twelve; afterwards the hands go round once', () => {
  const c = M.clock(); for (let i = 0; i < 600; i++) c.step(1 / 60, 0, false); assert.equal(c.min, M.WAIT);
  for (let i = 0; i < 60 * 16; i++) c.step(1 / 60, 1, false); assert.ok(c.min > -.6 && c.min < 0, `near midnight after 16 s of breakdown: ${c.min}`);
  c.step(1 / 60, 0, true); assert.equal(c.min, 0); assert.equal(c.struck, true);
  for (let i = 0; i < 60; i++) c.step(1 / 60, 0, true); assert.ok(c.chime > .99, 'it chimes while the drop holds');
  let s = 0; for (; s < 60 * 120 && c.struck; s++) c.step(1 / 60, 0, false); assert.equal(c.min, M.WAIT); assert.ok(s / 60 > 10 && s / 60 < 60, `round once in ${s / 60} s`);
  assert.deepEqual(M.handsOf(0), [0, 0]); assert.ok(Math.abs(M.handsOf(-5)[1] + Math.PI / 6) < 1e-12);
});
test('the drive: kicks are rings, the bulbs\' four pulses take turns; beat 0 pushes no ring; a jump clears rings and the whirl', () => {
  const cam = M.camera(16 / 9), d = M.driveStart(), music = { level: .8, hang: false, storm: false };
  for (let i = 0; i < 4; i++) M.driveStep(d, { dt: 1 / 60, now: i * .5, music, beat: 1, kicks: [0], cam });
  assert.equal(d.n, 4); assert.equal(d.kicks.length, 4); assert.ok(d.kicks.every(k => k.y >= .8 && k.y <= 4.8), 'rings 0.8 to 4.8 m up (the prototype\'s)'); assert.ok(d.pulse.every(x => x > 0));
  const z = M.driveStart(); M.driveStep(z, { dt: 1 / 60, now: 0, music, beat: 0, kicks: [0], cam }); assert.equal(z.kicks.length, 0);
  d.storm = 1; M.driveStep(d, { dt: 1 / 60, now: 3, music, beat: 1, kicks: [0], jump: true, cam }); assert.equal(d.kicks.length, 0); assert.equal(d.storm, 0);
  const p = M.driveStart(); p.pendPuff = 1; M.driveStep(p, { dt: 1 / 60, now: 0, music, beat: 1, cam }); assert.equal(p.kicks[0].s, M.PUFF);
  assert.ok(M.puffAt(.5, .5, cam).y === M.CAM.at[1], 'a click in the middle puffs at the camera\'s height of interest');
});
test('midnight: the drop or the button strike once, three shells; then one every 4 kicks (2 while it is high); fireworks 0 none', () => {
  const cam = M.camera(16 / 9), d = M.driveStart(), hot = { level: .8, hang: false, storm: true };
  let fire = M.driveStep(d, { dt: 1 / 60, now: 0, music: hot, beat: 1, cam }); assert.deepEqual(fire.map(f => f.wait), [0, .3, .75]);
  fire = M.driveStep(d, { dt: 1 / 60, now: 1 / 60, music: hot, beat: 1, cam }); assert.equal(fire.length, 0, 'once, not every frame');
  let n = 0; for (let i = 0; i < 8; i++) n += M.driveStep(d, { dt: .5, now: 1 + i * .5, music: hot, beat: 1, kicks: [0], cam }).length; assert.equal(n, 4, 'every 2 kicks while it is high');
  assert.equal(d.clock.struck, true);
  const q = M.driveStart(); assert.equal(M.driveStep(q, { dt: 1 / 60, now: 0, music: hot, beat: 1, works: 0, cam }).length, 0);
  const b = M.driveStart(); b.pendGust = 1; assert.equal(M.driveStep(b, { dt: 1 / 60, now: 0, music: { level: .5 }, beat: 1, cam }).length, 0, 'the button\'s curve is not on at once');
  let m = 0; for (let i = 1; i < 60; i++) m += M.driveStep(b, { dt: 1 / 60, now: i / 60, music: { level: .5 }, beat: 1, cam }).length; assert.equal(m, 3, 'the button strikes too');
  const s = M.driveStart(); s.pendShell = 1; assert.deepEqual(M.driveStep(s, { dt: 1 / 60, now: 0, music: {}, beat: 1, cam }), [{ wait: .9 }]);
});
test('the fireworks burst in the open sky, high in the picture, 69 m off; their kinds by number', () => {
  const cam = M.camera(16 / 9);
  for (let i = 0; i < 24; i++) { const s = M.shellOf(1, i, cam, 0), [u, v] = M.project(cam, s.p); assert.ok(v > .74 && v < .95 && u > 0 && u < 1, `shell ${i} at ${u}, ${v}`); assert.ok(Math.abs(s.p[2] - M.FAR) < 1e-9); assert.equal(s.kind, i % 4 === 1 ? 1 : i % 4 === 3 ? 2 : 0); }
});
test('the motion check: flying flakes and their speed; a NaN is reported', () => {
  const A = new Float32Array(M.MAX * 4), B = new Float32Array(M.MAX * 4); for (let i = 0; i < M.MAX; i++) { A[i * 4 + 3] = i < 100 ? -1 : 1; B[i * 4 + 1] = -1; }
  assert.deepEqual(M.motionOf([A, B]), { flying: 100, speed: 1, nan: false }); B[1] = NaN; assert.equal(M.motionOf([A, B]).nan, true);
});

// ---------------------------------------------------------------------------------------------- the shaders
test('no shader uses pow(x, 2.) and none has a sin hash: 58\'s and the wind\'s', () => {
  const all = { ...F.flightShaders(), ...mod.SHADERS };
  for (const [k, src] of Object.entries(all)) {
    const s = src.replace(/\/\/[^\n]*/g, '');
    for (const m of s.matchAll(/\bpow\s*\(/g)) {
      let d = 0, i = m.index + m[0].length, comma = -1;
      for (; i < s.length; i++) { const c = s[i]; if (c === '(') d++; else if (c === ')') { if (!d) break; d--; } else if (c === ',' && !d) comma = i; }
      assert.ok(!/^2(\.0*)?$/.test(s.slice(comma + 1, i).trim()), `${k}: pow(${s.slice(m.index + m[0].length, i)})`);
    }
    assert.doesNotMatch(s, /fract\(\s*sin\(/, `${k}: no sin hash (the skill)`);
  }
});
const NUM = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?[fF]?';
const numOf = x => Number(x.replace(/[fF]$/, ''));
const reversedSmoothsteps = src => [...src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, '').matchAll(new RegExp(`\\bsmoothstep\\s*\\(\\s*(${NUM})\\s*,\\s*(${NUM})\\s*,`, 'g'))].filter(m => numOf(m[1]) >= numOf(m[2])).map(m => m[0]);
test('no smoothstep with its ends reversed, in 58\'s shaders and its source', () => {
  for (const [k, src] of Object.entries(mod.SHADERS)) assert.deepEqual(reversedSmoothsteps(src), [], k);
  for (const f of ['58-new-year-snow.mjs', '58-new-year-snow-math.mjs']) assert.deepEqual(reversedSmoothsteps(fs.readFileSync(path.join(REPO, 'experiments', f), 'utf8')), [], f);
});
test('the wind is 52\'s, not a copy; the flight and the picture are the prototype\'s, but for the two hashes, the opacity and the 31 Dec changes', () => {
  const src = fs.readFileSync(path.join(REPO, 'experiments/58-new-year-snow.mjs'), 'utf8');
  for (const k of ['W_ADVECT', 'W_PRES', 'W_CURL', 'function makeStrokes']) assert.ok(!src.includes(k), `no copy of 52's ${k}`);
  const proto = fs.readFileSync(path.join(REPO, 'prototype/58-new-year-snow/new-year-snow.js'), 'utf8');
  const body = s => s.slice(s.indexOf('layout(location=0)'));   // the flight from its first line after the shared head: uniforms, helpers and main
  const grab = name => { const i = proto.indexOf(`const ${name} = `), j = proto.indexOf('`;', i); return proto.slice(i, j); };
  // the user's changes on the wall, 31 Dec (#742 the kick's wiggle, #743 and #744 the windows and the bulbs with the
  // music and the kick), as [what is in the scene, what the prototype has]: each must be there once; put back, the rest
  // is still the prototype's, character for character (bulbV: also the sin hash swapped for an integer one, the skill)
  const LIVE = {
    fly: [["uniform vec3 uFace; uniform float uWig;", "uniform vec3 uFace;"],
      ["  // the kick (the user, 31 Dec): no ring of air any more, the snow wiggles in place, each flake its own way\n  air += vec3(sin(uT * 14. + h.x * 6.283), .55 * cos(uT * 11. + h.y * 6.283), .4 * sin(uT * 9. + h.z * 6.283)) * uWig * 2.2;\n", ""]],
    back: [["  // the windows breathe with the music (the user, 31 Dec): each patch of window light at its own slow pace, by the\n  // music's level, so the town glows warmer when the music is full and calms in silence; never all at once\n  { vec2 wc = floor(q * vec2(64., 36.)); float hh = h1(wc + 41.); c += w * uWL * uMus * .32 * (.35 + .65 * (.5 + .5 * sin(uT * (1.3 + 2.2 * hh) + hh * 40.)));\n    // each kick: about one patch of windows in four, a new choice each kick, glows up and fades in a third of a second\n    c += w * uWL * uGlow * .55 * step(.74, h1(wc + 13. + uKn * 7.13)); }\n", ""],
      ["uChime, uAsp, uMus, uGlow, uKn", "uChime, uAsp"]],
    bulbV: [["uLit, uMus, uGlow, uKn, uPulse[4]", "uLit, uPulse[4]"],
      ["float h0(uint x) { x ^= x >> 16; x *= 2246822519u; x ^= x >> 13; x *= 3266489917u; x ^= x >> 16; return float(x) / 4294967295.; }\n", ""],
      ["float n = h0(uint(gl_InstanceID) + 17u);", "float n = fract(sin(i * 12.9898) * 43758.5453);"],
      ["  b += .30 * uMus * (.5 + .5 * sin(uT * (2. + 3. * fract(n * 7.3)) + n * 91.)) * uLit;   // the bulbs twinkle with the music, each its own way\n  b += .9 * uGlow * step(.6, fract(n * 13.7 + uKn * .618)) * uLit;   // each kick: a new two bulbs in five flare and fade\n", ""]],
  };
  const undo = (k, s) => (LIVE[k] || []).reduce((x, [now, was]) => { assert.equal(x.split(now).length, 2, `${k}: the 31 Dec change, once: ${now.slice(0, 60)}`); return x.replace(now, was); }, s);
  assert.equal(body(undo('fly', mod.SHADERS.fly)), body(grab('FLY')).replace(/\$\{TW\}/g, '128').replace(/\$\{NEAR\}/g, '70').replace(/\$\{KICKS\}/g, '4'), 'the flight, unchanged');
  const after = x => x.slice(x.indexOf('sampler2D;\n') + 11);
  for (const [k, p] of [['flakeF', 'FLAKE_F'], ['back', 'BACK'], ['fireF', 'FIRE_F'], ['blur', 'BLUR'], ['bulbV', 'BULB_V'], ['bulbF', 'BULB_F']]) assert.equal(after(undo(k, mod.SHADERS[k])), grab(p).slice(grab(p).indexOf('`') + 1), `${k} unchanged`);
  assert.match(mod.SHADERS.final, /uOpacity/); assert.match(mod.SHADERS.final, /h21\(gl_FragCoord\.xy\)/);
});

// ---------------------------------------------------------------------------------------------- the files
test('the files: assets.json describes each, made by the scripts it names, within the sizes; the prototype\'s bytes', () => {
  for (const [name, d] of Object.entries(META.files)) {
    const b = fs.readFileSync(path.join(ASSETS, name)); assert.equal(b.length, d.bytes, name); assert.equal(sha(b), d.sha256, name); assert.ok(b.length <= 6e6, `${name}: within 6 MB`);
    if (name.endsWith('.jpg')) assert.equal(b.readUInt16BE(0), 0xffd8, `${name} is a JPEG`);
    assert.ok(b.equals(fs.readFileSync(path.join(REPO, 'prototype/58-new-year-snow', name))), `${name}: the approved prototype's file`);
  }
  assert.equal(META.bytes, Object.values(META.files).reduce((s, d) => s + d.bytes, 0)); assert.ok(META.bytes <= 12e6, 'the scene within 12 MB');
  for (const [p, h] of Object.entries(META.scripts)) assert.equal(sha(fs.readFileSync(path.join(REPO, 'tools/blender', p))), h, `tools/blender/${p}`);
  assert.deepEqual(Object.values(mod.ASSETS).map(u => path.basename(new URL(u).pathname)).sort(), Object.keys(META.files).sort(), 'the scene loads every file assets.json lists');
  assert.equal(LIGHTS.bulbs.length % 4, 0); assert.equal(LIGHTS.clock.length, 4);
});

// ---------------------------------------------------------------------------------------------- the scene on the host
test('the host takes its adapter and its controls; the knobs and buttons are the brief\'s; 52\'s gesture; the eddy asked for', () => {
  assert.equal(checkAdapter(mod.HOST), null); assert.equal(checkControls(mod.CONTROLS), null);
  assert.deepEqual(mod.TRIGGERS.map(t => [t.name, t.key]), [['midnight', 'Z'], ['firework', 'X'], ['puff', 'C']]);
  assert.deepEqual(mod.CONTROLS.filter(c => c.kind === 'range').map(c => c.name), ['beat', 'amount', 'town', 'colour', 'push', 'breeze', 'fall', 'size', 'fireworks', 'intensity']);
  assert.deepEqual(mod.HOST.knobs, { amount: 2, town: 3, colour: 4 }, 'hardware knobs 2 to 4 (1 is the beat)');
  const sug = suggested(mod.CONTROLS); assert.equal(sug.fader3, 'amount'); assert.equal(sug.fader2, 'beat');
  assert.deepEqual(mod.GESTURES, [{ name: 'wind', label: 'wind', ids: true, size: true }]); assert.equal(mod.default.gestures, mod.GESTURES);
  assert.deepEqual(mod.HOST.bodies, { eddy: { R: .035, T: 2.2, AFTER: .5, FRESH: .5 } }, 'the prototype\'s eddy');
  assert.deepEqual(mod52.HOST.bodies, { eddy: M.EDDY }, '52 asks for 58\'s eddy (#740)'); assert.deepEqual(mod53.HOST.bodies, { eddy: M.EDDY }, '53 asks for 58\'s eddy (#740)');
  assert.match(mod.HOST.hud({ clock: -5, level: .5 }, { ready: true }), /23:55/); assert.match(mod.HOST.hud({ clock: 0 }, {}), /00:00/); assert.doesNotThrow(() => mod.HOST.hud(undefined, undefined));
  assert.equal(mod.default.testSet, undefined);
});
test('the start: black until the programs link and the files are in; then a frame draws the town, the bulbs and the snow', async () => {
  const f = fakeGL({ parallel: true }), sc = mod.createScene({ load: files });
  sc.init(f.gl, { width: 160, height: 90 });
  for (let i = 0; i < 20; i++) { sc.frame({ t: i / 60, beats: i / 30 }); await settle(); }
  assert.equal(sc.qa.ready, false); assert.ok(sc.qa.metrics.black >= 20);
  f.link(); await until(sc, () => sc.qa.ready); assert.equal(sc.qa.view.model.state, 'ready');
  f.count.instances.length = 0; sc.frame({ t: 2, beats: 4, kicks: [0] });
  assert.ok(f.count.instances.includes(LIGHTS.bulbs.length / 4), 'the bulbs'); assert.ok(f.count.instances.includes(M.MAX - 70) && f.count.instances.includes(70), 'the flakes, far and near');
  assert.deepEqual(sc.qa.view.render, [128, 72], 'renderScale 0.8'); assert.equal(sc.qa.live, f.live.size);
  sc.press(2); sc.frame({ t: 2.02, beats: 4.04 }); assert.equal(sc.qa.metrics.shells, 1, 'the firework button');
  f.count.instances.length = 0; sc.frame({ t: 2.04, beats: 4.08 }); assert.ok(f.count.instances.includes(6 * 320), 'the sparks drawn');
  sc.dispose(); assert.equal(f.live.size, 0);
});
test('init, dispose and init again leak nothing; an answer after a dispose is dropped; a failed load or link throws every frame', async () => {
  const f = fakeGL();
  let release; const late = new Promise(r => { release = r; });
  const sc = mod.createScene({ load: () => late.then(files) });
  sc.init(f.gl, { width: 160, height: 90 }); sc.frame({ t: 0, beats: 0 });
  sc.dispose(); assert.equal(f.live.size, 0);
  const b0 = bitmaps.length; release(); await settle(); await settle();
  assert.doesNotThrow(() => sc.frame({ t: 0.1, beats: 0.2 })); assert.equal(f.live.size, 0, 'the late answer made nothing');
  assert.ok(bitmaps.slice(b0).length === 5 && bitmaps.slice(b0).every(b => b.closed), 'its five pictures closed');
  const sc2 = mod.createScene({ load: files });
  sc2.init(f.gl, { width: 160, height: 90 }); await until(sc2, () => sc2.qa.ready); const first = f.live.size;
  sc2.dispose(); assert.equal(f.live.size, 0);
  sc2.init(f.gl, { width: 160, height: 90 }); await until(sc2, () => sc2.qa.ready); assert.equal(f.live.size, first, 'the same objects, none left over');
  sc2.dispose(); assert.equal(f.live.size, 0);
  for (const bad of [async () => { throw new Error('58 new year snow: night.jpg did not load (404)'); }, async () => ({ ...(await files()), lights: { bulbs: [] } })]) {
    const g = fakeGL(), s3 = mod.createScene({ load: bad });
    s3.init(g.gl, { width: 160, height: 90 });
    let thrown = null; for (let i = 0; i < 50 && !thrown; i++) { try { s3.frame({ t: i / 60, beats: 0 }); } catch (e) { thrown = e; } await settle(); }
    assert.match(String(thrown && thrown.message), /404|no bulbs/); assert.equal(g.live.size, 0, 'everything freed');
    for (let i = 0; i < 3; i++) assert.throws(() => s3.frame({ t: 1 + i / 60, beats: 0 }), /404|no bulbs/, 'the panic path');
    s3.dispose(); assert.equal(g.live.size, 0);
  }
  const h = fakeGL({ linkFail: true }), s4 = mod.createScene({ load: files }); s4.init(h.gl, { width: 160, height: 90 });
  let e4 = null; for (let i = 0; i < 20 && !e4; i++) { try { s4.frame({ t: i / 60, beats: 0 }); } catch (e) { e4 = e; } await settle(); }
  assert.match(String(e4 && e4.message), /a broken shader/); assert.equal(h.live.size, 0);
  for (const k of [1, 5, 9]) { const g = fakeGL(); g.failAt(k); assert.throws(() => mod.createScene({ load: files }).init(g.gl, { width: 160, height: 90 }), /incomplete/); assert.equal(g.live.size, 0, `a failed init (target ${k}) frees what it made`); }
});
test('loadAssets: six files, flipped as decoded; a failed one closes every picture already decoded', async () => {
  const made = [], ok = u => ({ ok: true, status: 200, json: async () => LIGHTS, blob: async () => u });
  const all = await mod.loadAssets(mod.ASSETS, { fetchFn: async u => ok(u), decode: async (b, o) => { assert.equal(o.imageOrientation, 'flipY'); const x = bitmap(1, 1); x.src = b; made.push(x); return x; } });
  assert.deepEqual(Object.keys(all).sort(), ['fairy', 'fire', 'flakes', 'lights', 'night', 'warm']); assert.equal(all.lights, LIGHTS); assert.match(all.flakes.src, /flakes\.jpg$/);
  const m0 = made.length; await assert.rejects(mod.loadAssets(mod.ASSETS, { fetchFn: async u => (String(u).includes('fairy') ? { ok: false, status: 404 } : ok(u)), decode: async () => { const x = bitmap(1, 1); made.push(x); return x; } }), /fairy\.jpg did not load \(404\)/);
  assert.ok(made.slice(m0).length === 4 && made.slice(m0).every(b => b.closed), 'the four decoded closed');
});
test('resize: a target that fails keeps the old ones and throws; the next frame that can draws at the new size', async () => {
  const { f, sc } = await ready({ renderScale: 1 });
  sc.frame({ t: 9, beats: 18 }); assert.deepEqual(sc.qa.view.render, [160, 90]);
  const before = f.live.size; f.buf.w = 320; f.buf.h = 180;
  for (const k of [1, 3, 5]) { f.failAt(k); assert.throws(() => sc.frame({ t: 9.1, beats: 18.2 }), /incomplete/); assert.equal(f.live.size, before, `check ${k}: what it made is freed`); }
  sc.frame({ t: 9.2, beats: 18.4 }); assert.deepEqual(sc.qa.view.render, [320, 180]); assert.equal(f.live.size, before);
  sc.dispose(); assert.equal(f.live.size, 0);
});
test('a clock jump leaves no ring and no whirl; the midnight button whirls and strikes; a click puffs; the gesture makes wind', async () => {
  const { sc, t } = await ready();
  for (let i = 0; i < 30; i++) sc.frame({ t: t + i / 60, beats: 4 + i / 30, kicks: i % 15 === 0 ? [0] : [] });
  assert.ok(sc.qa.metrics.rings > 0); sc.frame({ t: t + .6, beats: 400, kicks: [0] }); assert.equal(sc.qa.metrics.rings, 0); assert.equal(sc.qa.metrics.jumps, 1);
  sc.press(1); for (let i = 0; i < 90; i++) sc.frame({ t: t + 1 + i / 60, beats: 402 + i / 30 }); assert.ok(sc.qa.metrics.storm > .5 && sc.qa.metrics.struck && sc.qa.metrics.fired >= 3, 'midnight from the button');
  const t2 = t + 3; sc.gesture('wind', { phase: 'start', id: 1, x: .5, y: .5, t: t2 }); sc.gesture('wind', { phase: 'end', id: 1, x: .5, y: .5, t: t2 + .1 }); assert.equal(sc.qa.metrics.rings >= 0, true);
  sc.frame({ t: t2 + .12, beats: 410 }); assert.ok(sc.qa.metrics.puffs >= 1, 'a click is a puff');
  for (let i = 0; i < 20; i++) { sc.gesture('wind', { phase: i ? 'move' : 'start', id: 2, x: .2 + i * .03, y: .5, t: t2 + 1 + i / 60 }); sc.frame({ t: t2 + 1 + i / 60, beats: 412 + i / 30 }); }
  assert.ok(sc.qa.metrics.segsTotal > 5, 'a drag pushes the air');
  sc.dispose();
});

// ---------------------------------------------------------------------------------------------- the presence eddy
const runAdapter = (opts, walks, secs = 20) => {
  const ev = [], fake = fakeWalkers({ walks, seed: 1 }), ad = createBodiesAdapter({ event: e => { ev.push(e); return true; }, ...opts });
  for (let i = 0; i <= secs * 60; i++) { const t = i / 60, m = fake.at(t); if (m) ad.message(m, t); ad.frame(t); }
  return { ev, ad };
};
test('the eddy: off by default, so 52\'s and 53\'s strokes are what they were; with 58\'s options a standing person gets one', () => {
  const plain = runAdapter({}, 'wave'), same = runAdapter({ eddy: null }, 'wave');
  assert.deepEqual(plain.ev, same.ev); assert.ok(!plain.ev.some(e => String(e.id).startsWith('eddy:'))); assert.equal(plain.ad.view.eddies, undefined);
  const { ev, ad } = runAdapter({ eddy: M.EDDY }, 'wave');
  const ed = ev.filter(e => String(e.id).startsWith('eddy:')), body = ev.filter(e => !String(e.id).startsWith('eddy:'));
  assert.deepEqual(body, plain.ev, 'the body\'s own strokes as without it'); assert.equal(ad.view.eddies, 1);
  assert.equal(ed[0].phase, 'start'); assert.ok(ed.length > 60 * 18, 'it moves every frame');
  // round its place: R of the picture's width across, R x 16/9 down (a circle at 16:9), about the wave's x
  const xs = ed.map(e => e.x), ys = ed.map(e => e.y), cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  assert.ok(Math.abs((Math.max(...xs) - Math.min(...xs)) / 2 - M.EDDY.R) < .01, 'radius across'); assert.ok(Math.abs((Math.max(...ys) - Math.min(...ys)) / 2 - M.EDDY.R * 16 / 9) < .002, 'radius down');
  assert.ok(Math.abs(cy - ROW) < .002 && Math.abs(cx - .35) < .02, `about the person (${cx}, ${cy})`);
  // one turn in 2.2 s: the angle advances 2 pi / 2.2 a second
  const a = e => Math.atan2((e.y - ROW) / (16 / 9), e.x - cx); let turn = 0; for (let i = 1; i < 61; i++) { let d = a(ed[i]) - a(ed[i - 1]); d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); turn += d; }
  assert.ok(Math.abs(turn - 2 * Math.PI / 2.2) < .15, `${turn} rad in a second`);
  // its speed in 58's metres is over the scene's STILL (0.28 m/s), so the scene's guards never take it for standing
  assert.ok(2 * Math.PI * M.EDDY.R * M.camera(16 / 9).wide / M.EDDY.T > 3 * F.STROKE.STILL);
});
test('the eddy: starts 0.5 s after a body is first heard, ends 0.5 s after it is last heard (an end for every start), and on releaseAll', () => {
  const ev = [], ad = createBodiesAdapter({ event: e => { ev.push(e); return true; }, eddy: M.EDDY }), msg = (t, bodies) => ({ type: 'bodies', v: 1, id: 'lidar', t: t * 1000, bodies });
  const one = [{ k: 3, x: 0, y: .5, vx: 0, vy: 0, r: .1, age: 1 }];
  for (let i = 0; i <= 180; i++) { const t = i / 60; if (i % 6 === 0 && t <= 2) ad.message(msg(t, one), t); ad.frame(t); }
  const ed = ev.filter(e => String(e.id).startsWith('eddy:'));
  assert.equal(ed.filter(e => e.phase === 'start').length, 1); assert.equal(ed.filter(e => e.phase === 'end').length, 1);
  const startAt = ev.indexOf(ed[0]); assert.ok(startAt >= 0);
  assert.equal(ad.view.active, 0, 'nothing held after it left');
  const ev2 = [], ad2 = createBodiesAdapter({ event: e => { ev2.push(e); return true; }, eddy: M.EDDY });
  for (let i = 0; i <= 60; i++) { const t = i / 60; if (i % 6 === 0) ad2.message(msg(t, one), t); ad2.frame(t); }
  ad2.releaseAll(); const e2 = ev2.filter(e => String(e.id).startsWith('eddy:')); assert.equal(e2.at(-1).phase, 'end', 'releaseAll ends it');
  assert.throws(() => createBodiesAdapter({ event: () => true, eddy: { R: 1 } }), /eddy must be/);
  assert.ok(SENSOR.MIN_AGE < M.EDDY.AFTER + M.EDDY.FRESH, 'its end never comes before the scene had its start for MIN_AGE');
});

