// 52 Falling Leaves: the flight module alone (experiments/52-leaf-flight.mjs: strokes, the gesture, the GL life on a
// WebGL2 stand-in, a variant's numbers), the maths (experiments/52-falling-leaves-math.mjs: knobs, the camera against
// the Blender script that rendered the forest, the breakdown and the drop on a made-up track), the files against
// experiments/assets/52/assets.json, and the scene's shape and life on the scene host (the same stand-in)
//   node --test qa/runner/test/falling-leaves52.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as F from '../../../experiments/52-leaf-flight.mjs';
import * as M from '../../../experiments/52-falling-leaves-math.mjs';
import * as mod from '../../../experiments/52-falling-leaves.mjs';
import { checkAdapter } from '../../../experiments/host/adapters.js';
import { checkControls } from '../../../experiments/host/map.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ASSETS = path.join(REPO, 'experiments/assets/52'), META = JSON.parse(fs.readFileSync(path.join(ASSETS, 'assets.json'), 'utf8'));
const LEAVES = JSON.parse(fs.readFileSync(path.join(ASSETS, 'leaves.json'), 'utf8'));
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const files = async () => ({ leaves: LEAVES, atlas: { width: 2560, height: 512, close() { this.closed = true; } }, forest: { width: 1920, height: 1080 } });

// a WebGL2 stand-in (51's, with the shaders' sources kept): every object made and freed is counted
function fakeGL({ parallel = false, linkFail = false } = {}) {
  const C = { FRAMEBUFFER_COMPLETE: 36053, ACTIVE_UNIFORMS: 35718, LINK_STATUS: 35714, COMPLETION_STATUS_KHR: 37297 };
  const dead = new Set(), live = new Set(), buf = { w: 160, h: 90 }, count = { made: 0, draws: 0, reads: 0 }, sources = []; let fail = 0, n = 0, done = !parallel;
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
    drawArrays: () => { count.draws++; }, drawArraysInstanced: () => { count.draws++; }, drawElementsInstanced: () => { count.draws++; }, readPixels: () => { count.reads++; },
  });
  const gl = new Proxy({}, { get: (_, k) => (k === 'drawingBufferWidth' ? buf.w : k === 'drawingBufferHeight' ? buf.h : k in fns ? fns[k] : k in C ? C[k] : /^[A-Z0-9_]+$/.test(k) ? 1000 + k.length : () => {}) });
  return { gl, live, buf, count, sources, failAt: k => { fail = k; }, link: () => { done = true; } };
}
const settle = () => new Promise(r => setTimeout(r, 0));
const until = async (sc, ok, max = 400, extra = {}) => { let i = 0; for (; i < max && !ok(); i++) { sc.frame({ t: i / 60, beats: i / 30, ...extra }); if (i % 8 === 0) await settle(); } return i; };
const CAM = M.camera(16 / 9);
const STEP = { dt: 1 / 60, t: 1, cam: CAM, sun: M.SUN, share: .62, push: 1, fall: 1, breeze: 1, level: .5, hang: 0, storm: 0, lift: 0, kicks: [], segs: [] };

// ---------------------------------------------------------------------------------------------- the flight alone
test('the flight alone: made, linked, stepped and read without the scene; dispose frees all; a failure frees what it made', () => {
  const f = fakeGL({ parallel: true }), fl = F.createFlight(f.gl);
  assert.equal(fl.linked({ COMPLETION_STATUS_KHR: f.gl.COMPLETION_STATUS_KHR }), false, 'still linking on the driver\'s threads');
  f.link(); assert.equal(fl.linked({ COMPLETION_STATUS_KHR: f.gl.COMPLETION_STATUS_KHR }), true); assert.equal(fl.linked(null), true, 'and stays so');
  assert.equal(fl.live, f.live.size, 'it counts what it holds');
  for (const k of ['A', 'B', 'C', 'D', 'wind']) assert.ok(fl.tex[k], `tex.${k}`);
  const before = fl.tex.A;
  assert.equal(fl.step(STEP), 1, 'a 60 Hz frame: one substep'); assert.notEqual(fl.tex.A, before, 'the state swapped');
  assert.equal(fl.step({ ...STEP, dt: .04 }), 2, 'a slow frame: two'); assert.equal(fl.step({ ...STEP, dt: 0 }), 0, 'no time: nothing');
  const draws = f.count.draws; fl.step({ ...STEP, segs: [{ ax: 0, ay: 1, bx: 1, by: 1, vx: 3, vy: 0, r: 1, w: 1 / 60 }, { ax: 0, ay: 2, bx: 1, by: 2, vx: 3, vy: 0, r: 1, w: 1 / 60 }] });
  assert.equal(f.count.draws - draws, 1 + 2 + 1 + 1 + 1 + F.FLIGHT.PRESSURE + 1 + 1, 'advect, a push a segment, curl, force, div, the pressure steps, grad, fly');
  const st = fl.read(); assert.equal(st.length, 4); assert.equal(st[0].length, F.MAX * 4); assert.equal(f.count.reads, 4);
  assert.deepEqual(F.motionOf(st), { flying: 0, speed: 0, nan: false }, 'the stand-in reads zeros: no leaf in the air');
  fl.reset(); fl.dispose(); assert.equal(f.live.size, 0, 'dispose frees everything');
  const g = fakeGL(); g.failAt(3); assert.throws(() => F.createFlight(g.gl), /incomplete/); assert.equal(g.live.size, 0, 'a failed target: all freed');
  const h = fakeGL({ linkFail: true }), bad = F.createFlight(h.gl); assert.throws(() => bad.linked(null), /a broken shader/); bad.dispose(); assert.equal(h.live.size, 0);
});

test('the flight\'s variant: what 53 may set differently is written into the shaders; the defaults are the prototype\'s', () => {
  assert.deepEqual(F.tuneOf({}), F.FLIGHT);
  assert.deepEqual(F.tuneOf({ GRAVITY: 3, RING: { SPEED: 12 } }).RING, { ...F.FLIGHT.RING, SPEED: 12 }, 'a ring\'s number alone, the rest kept');
  const a = F.flightShaders().fly, b = F.flightShaders({ GRAVITY: 3, TURN: 20, NEAR: 40, RING: { SPEED: 12 } }).fly;
  assert.match(a, /-4\.2 \* uFall/); assert.match(a, /\* 34\. ;|\* 34\.;|kw \* 34\./); assert.match(a, /id < 36\./);
  assert.match(b, /-3\. \* uFall/); assert.match(b, /kw \* 20\./); assert.match(b, /id < 40\./); assert.match(b, /a \* 12\. /);
  const f = fakeGL(), fl = F.createFlight(f.gl, { PRESSURE: 4 }); assert.equal(fl.tune.PRESSURE, 4); fl.linked(null);
  const d0 = f.count.draws; fl.step(STEP); assert.equal(f.count.draws - d0, 1 + 1 + 1 + 1 + 4 + 1 + 1, 'four pressure steps');
  fl.dispose(); assert.equal(f.live.size, 0);
  // the wind's grid and the state's layout are the interface's numbers
  assert.equal(F.MAX, F.TW * F.TH); assert.ok(F.COMMON.includes('vec4 hash(') && F.COMMON.includes('rot('), 'COMMON: the hash and the turn a leaf shader needs');
});

test('no shader uses pow(x, 2.) (NaN on Apple\'s GPUs for a negative x): the flight\'s and the picture\'s', () => {
  const all = { ...F.flightShaders(), ...mod.SHADERS };
  for (const [k, src] of Object.entries(all)) {
    const s = src.replace(/\/\/[^\n]*/g, '');   // comments may name it
    for (const m of s.matchAll(/\bpow\s*\(/g)) {
      let d = 0, i = m.index + m[0].length, comma = -1;
      for (; i < s.length; i++) { const c = s[i]; if (c === '(') d++; else if (c === ')') { if (!d) break; d--; } else if (c === ',' && !d) comma = i; }
      const exp = s.slice(comma + 1, i).trim();
      assert.ok(!/^2(\.0*)?$/.test(exp), `${k}: pow(${s.slice(m.index + m[0].length, i)})`);
    }
    assert.doesNotMatch(s, /fract\(\s*sin\(/, `${k}: no sin hash (the skill)`);
  }
});

test('strokes: only movement makes wind, spread over the time to the next reading; a jump is refused; a lost point goes', () => {
  const s = F.makeStrokes(), W = CAM.wide, H = CAM.high;
  s.put([{ k: 'a', x: .2, y: .5 }], 0, W, H); assert.deepEqual(s.take(1 / 60, 0), [], 'one point: no wind');
  s.put([{ k: 'a', x: .3, y: .5 }], .1, W, H);   // 0.1 of the picture in 0.1 s: about 11.7 m/s
  const a = s.take(.05, .1), b = s.take(.05, .15);
  assert.equal(a.length, 1); assert.equal(b.length, 1); assert.ok(Math.abs(a[0].bx - b[0].ax) < 1e-9, 'the second half starts where the first ended');
  assert.ok(Math.abs(b[0].bx - .3 * W + .5 * W - 0) < 1e-6 || Math.abs(b[0].bx - (.3 - .5) * W) < 1e-6, 'and ends at the new point');
  assert.ok(Math.hypot(a[0].vx, a[0].vy) <= F.STROKE.MAX + 1e-9, 'capped');
  assert.deepEqual(s.take(.05, .2), [], 'used up');
  s.put([{ k: 'a', x: .3005, y: .5 }], .3, W, H); assert.deepEqual(s.take(.05, .3), [], 'standing still is no wind');
  s.put([{ k: 'a', x: .95, y: .5 }], .31, W, H); assert.equal(s.rejected, 1, 'a jump across the picture in 10 ms');
  s.take(.05, 2); assert.equal(s.size, 0, 'no reading for long: gone');
  for (const v of [NaN, Infinity]) { const t = F.makeStrokes(); t.put([{ k: 'b', x: .5, y: .5 }], 0, W, H); t.put([{ k: 'b', x: .6, y: .5 }], v, W, H); for (const q of t.take(.05, 1)) assert.ok(Number.isFinite(q.vx)); }
});

test('the wind gesture: a stroke a stroke per id, a click is a puff, a start with no end is dropped, nonsense is ignored', () => {
  const g = F.makeGestures();
  assert.equal(g.event({ phase: 'start', id: 1, x: .2, y: .5, t: 0 }, CAM), null); assert.equal(g.active, 1);
  g.event({ phase: 'start', id: 2, x: .5, y: .2, t: 0 }, CAM); assert.equal(g.active, 2, 'two hands at once');
  g.event({ phase: 'move', id: 1, x: .3, y: .5, t: .1 }, CAM); g.event({ phase: 'move', id: 2, x: .5, y: .4, t: .1 }, CAM);
  assert.equal(g.take(1 / 60, .1).length, 2, 'two strokes push');
  assert.equal(g.event({ phase: 'end', id: 1, x: .35, y: .5, t: .2 }, CAM), null, 'a stroke\'s end is no puff'); assert.equal(g.ended, 1);
  g.event({ phase: 'start', id: 'c', x: .7, y: .3, t: 1 }, CAM); assert.deepEqual(g.event({ phase: 'end', id: 'c', x: .7, y: .3, t: 1.1 }, CAM), { puff: { x: .7, y: .3 } }, 'a click');
  g.event({ phase: 'start', id: 'd', x: .7, y: .3, t: 2 }, CAM); assert.equal(g.event({ phase: 'end', id: 'd', x: .7, y: .3, t: 2.6 }, CAM), null, 'held too long: no puff');
  assert.equal(g.puffs, 1);
  g.take(1 / 60, 5); assert.equal(g.active, 0, 'id 2 never ended: dropped after the guard'); assert.equal(g.dropped, 1);
  assert.equal(g.event({ phase: 'move', id: 9, x: .5, y: .5, t: 6 }, CAM), null, 'a move with no start');
  assert.equal(g.event(null, CAM), null); assert.equal(g.event({ phase: 'start' }, null), null);
  g.event({ phase: 'start', id: 'n', x: NaN, y: 'x', r: 99, t: 7 }, CAM); assert.equal(g.active, 1, 'odd numbers are clamped, not thrown');
  g.clear(); assert.equal(g.active, 0); assert.equal(g.strokes.size, 0);
});

// ---------------------------------------------------------------------------------------------- the maths
test('the camera is the one 52-forest.py rendered the forest with (Blender\'s z up: x, z, -y)', () => {
  const py = fs.readFileSync(path.join(REPO, 'tools/blender/52-forest.py'), 'utf8');
  const loc = /co\.location = \(([^)]*)\)/.exec(py)[1].split(',').map(Number), at = /Vector\(\(([^)]*)\)\) - co\.location/.exec(py)[1].split(',').map(Number);
  const yup = v => [v[0], v[2], -v[1] || 0];
  assert.deepEqual(yup(loc), M.CAM.eye); assert.deepEqual(yup(at), M.CAM.at);
  assert.equal(+/cam\.angle = math\.radians\(([\d.]+)\)/.exec(py)[1], M.CAM.fov); assert.match(py, /sensor_fit = 'VERTICAL'/, 'the angle is the vertical one, as CAM\'s');
  assert.match(py, /1920 1080/, 'rendered at 16:9'); assert.equal(M.CAM.aspect, 16 / 9);
  assert.deepEqual(M.cropOf(CAM), [1, 1], '16:9: the whole picture');
  const tall = M.camera(4 / 3), wide = M.camera(21 / 9);
  assert.ok(M.cropOf(tall)[0] < 1 && Math.abs(M.cropOf(tall)[1] - 1) < 1e-9, 'narrower: the sides cropped');
  assert.ok(Math.abs(M.cropOf(wide)[0] - 1) < 1e-9 && M.cropOf(wide)[1] < 1, 'wider: top and bottom cropped');
  const s = M.sunOnScreen(CAM); assert.ok(s[0] > 0 && s[0] < .3 && s[1] > .7 && s[1] < 1, 'the sun high on the left, in the picture');
  assert.ok(CAM.vp.every(Number.isFinite) && CAM.wide > 11 && CAM.wide < 12.5);
});

test('the knobs: finite at both ends and for nonsense; every middle is the prototype\'s look; beat gain capped at 2', () => {
  const mid = M.knobs({ amount: .5, push: .5, colour: .5, breeze: .5, fall: .5, size: .5, light: .5, beatGain: 1 });
  assert.deepEqual(mid, { share: .62, wind: 1, fall: 1, tint: 0, size: 1, beat: 1, breeze: 1, light: 1 });
  for (const v of [0, 1, NaN, undefined, -3, 7]) for (const g of [0, 1 / 3, 1, 3, NaN]) {
    const k = M.knobs({ amount: v, push: v, colour: v, breeze: v, fall: v, size: v, light: v, beatGain: g });
    for (const [n, x] of Object.entries(k)) assert.ok(Number.isFinite(x), `${n} at ${v}/${g}`);
    assert.ok(k.beat <= M.BEAT_MAX && k.beat >= 0);
  }
  assert.equal(M.knobs({ beatGain: 3 }).beat, 2, 'the host\'s 3 is the brief\'s 2'); assert.equal(M.knobs({ amount: 0 }).share, .16); assert.equal(M.knobs({ amount: 1 }).share, 1);
  assert.equal(M.knobs({ breeze: 0 }).breeze, 0, 'breeze at 0: still air'); assert.equal(M.knobs({ colour: 0 }).tint, -1); assert.equal(M.knobs({ colour: 1 }).tint, 1);
  assert.equal(M.intensityOf(0), .6); assert.equal(M.intensityOf(1), 1.4); assert.equal(M.intensityOf(NaN), 1);
});

// a made-up track at 120 bpm, 60 frames a second: the level and the bass in sections, with a beat's wobble
function track(sections, { dt = 1 / 60 } = {}) {
  let m = M.musicStart(), t = 0; const ev = [], end = sections.reduce((s, x) => s + x.secs, 0);
  for (const sec of sections) {
    for (const until = t + sec.secs; t < until - 1e-9; t += dt) {
      const w = 1 + .15 * Math.sin(t * Math.PI * 4), e = sec.none ? undefined : { level: sec.level * w, bands: { sub: sec.bass * w, kick: sec.bass * w } };
      const was = m; m = M.musicStep(m, e, dt, { beatsPassed: 2 * dt, bpb: 4 });
      if (m.hang !== was.hang) ev.push([+t.toFixed(2), m.hang ? 'hang' : 'unhang']);
      if (m.stormStart) ev.push([+t.toFixed(2), 'whirl']);
      if (was.storm && !m.storm) ev.push([+t.toFixed(2), 'whirl ends']);
    }
  }
  return { m, ev, end };
}
const LOUD = { level: .7, bass: .8 }, BREAK = { level: .45, bass: .05 }, SILENCE = { level: .004, bass: 0 };

test('the breakdown and the drop: the bass goes, the air goes still after a bar; it comes back hard, one whirl for four bars', () => {
  const { ev, m } = track([{ ...LOUD, secs: 64 }, { ...BREAK, secs: 16 }, { ...LOUD, secs: 30 }]);
  const at = k => ev.filter(e => e[1] === k).map(e => e[0]);
  assert.equal(at('hang').length, 1); assert.ok(at('hang')[0] > 64 && at('hang')[0] < 67, `hang a bar in (${at('hang')})`);
  assert.ok(at('unhang')[0] >= 80 && at('unhang')[0] < 81, 'and off as the bass comes back');
  assert.equal(at('whirl').length, 1); assert.ok(at('whirl')[0] >= 80 && at('whirl')[0] < 81.5, `the whirl within about a second of the drop (${at('whirl')})`);
  const len = at('whirl ends')[0] - at('whirl')[0]; assert.ok(Math.abs(len - 8) < .1, `four bars at 120 bpm (${len} s)`);
  assert.equal(m.storms, 1);
});

test('no whirl without a breakdown before it; never two within 16 bars; no hang in silence or with no music', () => {
  assert.equal(track([{ ...LOUD, secs: 40 }, { ...SILENCE, secs: 10 }, { ...LOUD, secs: 30 }]).m.storms, 0, 'silence is no breakdown: no hang, no whirl after it');
  assert.ok(!track([{ ...SILENCE, secs: 20 }]).ev.some(e => e[1] === 'hang'), 'silence: the leaves still fall');
  const none = track([{ none: true, secs: 20 }]); assert.deepEqual(none.ev, [], 'no energy at all (a page with no audio): nothing'); assert.equal(none.m.hang, false);
  assert.equal(track([{ ...LOUD, secs: 40 }, { ...BREAK, secs: 4 }, { ...LOUD, secs: 20 }]).m.storms, 0, 'two seconds of quiet are a fill, not a breakdown');
  const twice = track([{ ...LOUD, secs: 40 }, { ...BREAK, secs: 12 }, { ...LOUD, secs: 4 }, { ...BREAK, secs: 12 }, { ...LOUD, secs: 20 }]);
  assert.equal(twice.m.storms, 1, 'a second drop 16 s later (8 bars) waits its turn');
  const both = track([{ ...LOUD, secs: 40 }, { ...BREAK, secs: 12 }, { ...LOUD, secs: 40 }, { ...BREAK, secs: 12 }, { ...LOUD, secs: 20 }]);
  assert.equal(both.m.storms, 2, '26 bars apart: two');
  // a clock jump: no whirl from before it left over
  const j = M.musicJump({ ...both.m, storm: true, stormUntil: both.m.b + 99 }); assert.equal(j.storm, false); assert.equal(M.musicStep(j, { level: .7, bands: { sub: .8, kick: .8 } }, 1 / 60, { beatsPassed: 0 }).storm, false);
});

test('where a kick and a puff land; the dev option\'s stroke every 8 bars', () => {
  for (let i = 0; i < 50; i++) { const k = M.kickAt(1, i, CAM, .5, 1); assert.ok(Math.abs(k.x) <= CAM.wide * .35 && k.y >= .3 && k.y <= 2.9 && k.s > 0); }
  assert.notDeepEqual(M.kickAt(1, 0, CAM, .5, 1), M.kickAt(1, 1, CAM, .5, 1), 'a new place each kick'); assert.deepEqual(M.kickAt(1, 3, CAM, .5, 1), M.kickAt(1, 3, CAM, .5, 1), 'seeded');
  assert.equal(M.kickAt(1, 0, CAM, .5, 0).s, 0, 'beat 0: no ring');
  const p = M.puffAt(.5, .5, CAM); assert.deepEqual([p.x, p.y, p.s], [0, 2.4, M.PUFF]);
  assert.equal(M.demoPoint(0).id, 'demo0'); assert.equal(M.demoPoint(1).x, .5); assert.equal(M.demoPoint(3), null);
  assert.equal(M.demoPoint(16).y, M.DEMO.GROUND_Y); assert.equal(M.demoPoint(32).id, 'demo2'); assert.equal(M.demoPoint(NaN), null);
});

// ---------------------------------------------------------------------------------------------- the files
test('the files: assets.json describes each, the scripts are the ones it names, within the sizes; the models are sound', () => {
  for (const [name, d] of Object.entries(META.files)) {
    const b = fs.readFileSync(path.join(ASSETS, name)); assert.equal(b.length, d.bytes, name); assert.equal(sha(b), d.sha256, name);
    assert.ok(b.length <= 6e6, `${name}: within 6 MB`);
  }
  assert.equal(META.bytes, Object.values(META.files).reduce((s, d) => s + d.bytes, 0)); assert.ok(META.bytes <= 12e6, 'the scene within 12 MB');
  for (const [p, h] of Object.entries(META.scripts)) assert.equal(sha(fs.readFileSync(path.join(REPO, 'tools/blender', p))), h, `tools/blender/${p} changed: assets.json says which script made the files`);
  assert.equal(META.blender, '5.3.1');
  for (const p of Object.keys(META.scripts)) assert.match(fs.readFileSync(path.join(REPO, 'tools/blender', p), 'utf8').split('\n').slice(0, 8).join('\n'), /python3? tools\/blender\/52-|blender --background --factory-startup --python tools\/blender\/52-/, `${p}: its command at the top`);
  assert.deepEqual(LEAVES.map(k => k.name), META.files['leaves.json'].kinds); assert.equal(LEAVES.length, 5);
  LEAVES.forEach((k, i) => k.lod.forEach((l, j) => {
    assert.equal(l.v.length % 8, 0); const nv = l.v.length / 8; assert.deepEqual({ vertices: nv, triangles: l.i.length / 3 }, META.files['leaves.json'].lods[i][j]);
    assert.ok(l.i.every(x => Number.isInteger(x) && x >= 0 && x < nv && x < 65536), 'uint16 indices in range'); assert.ok(l.v.every(Number.isFinite));
  }));
  const jpg = n => { const b = fs.readFileSync(path.join(ASSETS, n)); assert.equal(b.readUInt16BE(0), 0xffd8, `${n} is a JPEG`); };
  jpg('leaves.jpg'); jpg('forest.jpg');
  assert.deepEqual(Object.values(mod.ASSETS).map(u => path.basename(new URL(u).pathname)).sort(), ['forest.jpg', 'leaves.jpg', 'leaves.json']);
});

// ---------------------------------------------------------------------------------------------- the scene on the host
test('the host takes its adapter and its controls; the gesture is data; the knobs are the brief\'s', () => {
  assert.equal(checkAdapter(mod.HOST), null); assert.equal(checkControls(mod.CONTROLS), null);
  assert.deepEqual(mod.TRIGGERS.map(t => t.name), ['whirl', 'puff']);
  assert.deepEqual(mod.CONTROLS.filter(c => c.kind === 'range').map(c => c.name), ['beat', 'amount', 'push', 'colour', 'breeze', 'fall', 'size', 'light', 'intensity']);
  assert.equal(mod.CONTROLS.find(c => c.name === 'push').label, 'wind strength');
  assert.deepEqual(mod.HOST.knobs, { amount: 2, push: 3, colour: 4 });
  assert.deepEqual(mod.GESTURES, [{ name: 'wind', label: 'wind', ids: true, size: true }]); assert.equal(mod.default.gestures, mod.GESTURES);
  assert.deepEqual(mod.DETAIL.map(d => [d.name, d.default]), [['seed', 1], ['renderScale', 0.8], ['windDemo', false]]);
  assert.doesNotThrow(() => mod.HOST.hud({}, {})); assert.doesNotThrow(() => mod.HOST.hud(undefined, undefined));
});

test('the start: black until the programs link and the files are in; then ready; dispose frees everything', async () => {
  const f = fakeGL({ parallel: true }), sc = mod.createScene({ load: files });
  sc.init(f.gl, { width: 160, height: 90 });
  for (let i = 0; i < 20; i++) { sc.frame({ t: i / 60, beats: i / 30 }); await settle(); }
  assert.equal(sc.qa.ready, false, 'the programs are still linking'); assert.ok(sc.qa.metrics.black >= 20);
  f.link(); await until(sc, () => sc.qa.ready); assert.equal(sc.qa.ready, true); assert.equal(sc.qa.view.model.state, 'ready');
  const d = f.count.draws; sc.frame({ t: 2, beats: 4, kicks: [0] }); assert.ok(f.count.draws - d > 30, 'a frame draws the flight and the picture');
  assert.equal(sc.qa.metrics.rings, 1, 'the kick made a ring'); assert.deepEqual(sc.qa.view.render, [128, 72], 'renderScale 0.8');
  assert.deepEqual(sc.qa.motion, { flying: 0, speed: 0, nan: false }, 'the motion check reads the flight back');
  assert.equal(sc.qa.live, f.live.size, 'qa.live counts the scene\'s and the flight\'s');
  sc.dispose(); assert.equal(f.live.size, 0);
});

test('init, dispose and init again leak nothing; an answer after a dispose is dropped; a failed load throws every frame', async () => {
  const f = fakeGL();
  let release; const late = new Promise(r => { release = r; });
  const sc = mod.createScene({ load: () => late.then(files) });
  sc.init(f.gl, { width: 160, height: 90 }); sc.frame({ t: 0, beats: 0 });
  sc.dispose(); assert.equal(f.live.size, 0);
  release(); await settle(); await settle();
  assert.doesNotThrow(() => sc.frame({ t: 0.1, beats: 0.2 })); assert.equal(f.live.size, 0, 'the late answer made nothing');
  const sc2 = mod.createScene({ load: files });
  sc2.init(f.gl, { width: 160, height: 90 }); await until(sc2, () => sc2.qa.ready); const first = f.live.size;
  sc2.dispose(); assert.equal(f.live.size, 0);
  sc2.init(f.gl, { width: 160, height: 90 }); await until(sc2, () => sc2.qa.ready); assert.equal(f.live.size, first, 'the same objects, none left over');
  sc2.init(f.gl, { width: 160, height: 90 }); assert.ok(f.live.size < first, 'a second init without a dispose starts clean'); sc2.dispose(); assert.equal(f.live.size, 0);
  for (const bad of [async () => { throw new Error('52 falling leaves: leaves.json did not load (404)'); }, async () => ({ ...(await files()), leaves: LEAVES.slice(0, 3) })]) {
    const g = fakeGL(), s3 = mod.createScene({ load: bad });
    s3.init(g.gl, { width: 160, height: 90 });
    let thrown = null; for (let i = 0; i < 50 && !thrown; i++) { try { s3.frame({ t: i / 60, beats: 0 }); } catch (e) { thrown = e; } await settle(); }
    assert.match(String(thrown && thrown.message), /404|3 kinds/); assert.equal(g.live.size, 0, 'everything freed');
    for (let i = 0; i < 3; i++) assert.throws(() => s3.frame({ t: 1 + i / 60, beats: 0 }), /404|3 kinds/, 'the panic path: the same error each frame');
    s3.dispose(); assert.equal(g.live.size, 0);
  }
  const h = fakeGL({ linkFail: true }), s4 = mod.createScene({ load: files }); s4.init(h.gl, { width: 160, height: 90 });
  let e4 = null; for (let i = 0; i < 20 && !e4; i++) { try { s4.frame({ t: i / 60, beats: 0 }); } catch (e) { e4 = e; } await settle(); }
  assert.match(String(e4 && e4.message), /a broken shader/); assert.equal(h.live.size, 0);
  const k = fakeGL(); k.failAt(1); assert.throws(() => mod.createScene({ load: files }).init(k.gl, { width: 160, height: 90 }), /incomplete/); assert.equal(k.live.size, 0, 'a failed init frees what it made');
});

test('resize: a target that fails keeps the old ones and throws; the next frame that can draws at the new size', async () => {
  const f = fakeGL(), sc = mod.createScene({ load: files });
  sc.init(f.gl, { width: 160, height: 90, renderScale: 1 }); await until(sc, () => sc.qa.ready);
  sc.frame({ t: 9, beats: 18 }); assert.deepEqual(sc.qa.view.render, [160, 90]);
  const before = f.live.size; f.buf.w = 320; f.buf.h = 180;
  for (const k of [1, 4, 8]) { f.failAt(k); assert.throws(() => sc.frame({ t: 9.1, beats: 18.2 }), /incomplete/); assert.equal(f.live.size, before, `check ${k}: what it made is freed`); }
  sc.frame({ t: 9.2, beats: 18.4 }); assert.deepEqual(sc.qa.view.render, [320, 180]); assert.equal(f.live.size, before);
  assert.equal(sc.setRenderScale(0.5), 0.5); sc.frame({ t: 9.3, beats: 18.6 }); assert.deepEqual(sc.qa.view.render, [160, 90]); assert.equal(f.live.size, before);
  sc.dispose(); assert.equal(f.live.size, 0);
});

test('the buttons, the gesture and a clock jump: whirl and puff; a click puffs where it was; a jump leaves no ring or whirl', async () => {
  const f = fakeGL(), sc = mod.createScene({ load: files });
  sc.init(f.gl, { width: 160, height: 90 }); const n = await until(sc, () => sc.qa.ready);
  let t = n / 60 + 1; const fr = (o = {}) => { t += 1 / 60; sc.frame({ t, beats: t * 2, energy: { level: .5, bands: { sub: .5, kick: .5 } }, ...o }); };
  fr(); assert.equal(sc.trigger('whirl'), true); fr(); assert.equal(sc.qa.metrics.gust, true);
  for (let i = 0; i < 30; i++) fr(); assert.ok(sc.qa.metrics.storm > .5, 'the whirl rises');
  for (let i = 0; i < 400; i++) fr(); assert.equal(sc.qa.metrics.gust, false, 'and ends after 5.5 s'); assert.ok(sc.qa.metrics.storm < .1);
  assert.equal(sc.trigger('puff'), true); fr(); assert.equal(sc.qa.metrics.rings, 1, 'the puff button: a ring');
  assert.equal(sc.press(9), false, 'no third button');
  assert.equal(sc.gesture('wind', { phase: 'start', id: 1, x: .3, y: .6, t }), true); assert.equal(sc.gesture('wind', { phase: 'end', id: 1, x: .3, y: .6, t: t + .1 }), true);
  fr(); assert.equal(sc.qa.metrics.rings, 2, 'a click: a puff there'); assert.equal(sc.qa.metrics.gestures.puffs, 1);
  sc.gesture('wind', { phase: 'start', id: 2, x: .2, y: .5, t }); for (let i = 1; i <= 10; i++) { sc.gesture('wind', { phase: 'move', id: 2, x: .2 + i * .02, y: .5, t: t + i / 60 }); fr(); }
  assert.ok(sc.qa.metrics.segsTotal > 0, 'a stroke pushed the air'); assert.equal(sc.gesture('other', {}), false);
  fr({ kicks: [0] }); assert.ok(sc.qa.metrics.rings >= 1);
  t += 0; sc.frame({ t: t + 1 / 60, beats: t * 2 + 40, kicks: [0], energy: { level: .5 } }); t += 1 / 60;
  assert.equal(sc.qa.metrics.jumps, 1); assert.equal(sc.qa.metrics.rings, 0, 'a jump: no ring from before it, none on the jump'); assert.equal(sc.qa.metrics.storm, 0);
  sc.reset(); fr(); assert.equal(sc.qa.metrics.rings, 0);
  sc.dispose(); assert.equal(f.live.size, 0);
});

test('no-beat mode: the clock\'s kicks weigh by the beat weight; the audio\'s own low onsets take the rest', async () => {
  const f = fakeGL(), sc = mod.createScene({ load: files });
  sc.init(f.gl, { width: 160, height: 90 }); const n = await until(sc, () => sc.qa.ready);
  let t = n / 60 + 1, k = 0; const fr = (w, kick) => { t += 1 / 60; sc.frame({ t, beats: t * 2, beatWeight: w, kicks: kick ? [0] : [], energy: { level: .5, kick: k = (k ? 0 : 1) } }); };
  const e0 = sc.qa.metrics.kicksFromEnergy;
  for (let i = 0; i < 20; i++) fr(1, false); assert.equal(sc.qa.metrics.kicksFromEnergy, e0, 'beat weight 1: the clock alone');
  for (let i = 0; i < 20; i++) fr(0, true); assert.ok(sc.qa.metrics.kicksFromEnergy >= e0 + 9, 'beat weight 0: the audio\'s onsets');
  const c0 = sc.qa.metrics.kicks - sc.qa.metrics.kicksFromEnergy; for (let i = 0; i < 4; i++) fr(0, true);
  assert.equal(sc.qa.metrics.kicks - sc.qa.metrics.kicksFromEnergy, c0, 'and the clock\'s kicks make no ring');
  sc.dispose();
});
