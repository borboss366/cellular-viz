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
import { checkControls, suggested } from '../../../experiments/host/map.js';
import { validate } from '../experiment.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ASSETS = path.join(REPO, 'experiments/assets/52'), META = JSON.parse(fs.readFileSync(path.join(ASSETS, 'assets.json'), 'utf8'));
const LEAVES = JSON.parse(fs.readFileSync(path.join(ASSETS, 'leaves.json'), 'utf8'));
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
// stand-ins for the decoded pictures; every one made is listed, so a test can see each was closed
const bitmaps = [], bitmap = (width, height) => { const b = { width, height, closed: false, close() { this.closed = true; } }; bitmaps.push(b); return b; };
const files = async () => ({ leaves: LEAVES, atlas: bitmap(2560, 512), forest: bitmap(1920, 1080) });

// a WebGL2 stand-in (51's, with the shaders' sources kept): every object made and freed is counted
function fakeGL({ parallel = false, linkFail = false } = {}) {
  const C = { FRAMEBUFFER_COMPLETE: 36053, ACTIVE_UNIFORMS: 35718, LINK_STATUS: 35714, COMPLETION_STATUS_KHR: 37297 };
  const dead = new Set(), live = new Set(), buf = { w: 160, h: 90 }, count = { made: 0, draws: 0, reads: 0, masks: 0, stencil: 0 }, sources = []; let fail = 0, n = 0, done = !parallel;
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
    colorMask: () => { count.masks++; }, disable: k => { if (k === 1000 + 'STENCIL_TEST'.length) count.stencil++; },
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

// smoothstep(a, b, x) with a >= b is undefined in GLSL (ES 3.00, 8.3): write 1. - smoothstep(b, a, x) (the brief,
// item 3; the skill's line beside pow). Found where both ends are plain numbers, in every shader 52 and 53 compile
// a number: 1, 1., .5, 1.5e-3, 2E4, with GLSL's f/F suffix; comments, // and /* */, are skipped (review 4)
const NUM = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?[fF]?';
const numOf = x => Number(x.replace(/[fF]$/, ''));
const reversedSmoothsteps = src => [...src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, '').matchAll(new RegExp(`\\bsmoothstep\\s*\\(\\s*(${NUM})\\s*,\\s*(${NUM})\\s*,`, 'g'))].filter(m => numOf(m[1]) >= numOf(m[2])).map(m => m[0]);
test('no smoothstep with its ends reversed (undefined in GLSL), in the flight\'s and the scene\'s shaders, and with 53\'s settings', () => {
  assert.deepEqual(reversedSmoothsteps('a = smoothstep(9., 1.5, R) + smoothstep(.2, .2, x) + smoothstep(1.5, 9., R) + smoothstep(-.4, .5, y) // smoothstep(3., 1., x)'), ['smoothstep(9., 1.5,', 'smoothstep(.2, .2,'], 'the finder');
  // review 4: upper-case exponents, f/F suffixes, block comments
  assert.deepEqual(reversedSmoothsteps('smoothstep(2E1, 3e0, x) + smoothstep(1.5e-3, 2E-3, x) + smoothstep(1.0f, 0.5F, x) + smoothstep(.5f, 1.F, x) + smoothstep(3, 2, x)'), ['smoothstep(2E1, 3e0,', 'smoothstep(1.0f, 0.5F,', 'smoothstep(3, 2,']);
  assert.deepEqual(reversedSmoothsteps('/* smoothstep(9., 1., x)\n smoothstep(4., 2., y) */ a = smoothstep(1., 2., x); /**/ b = smoothstep(.9, .1, z);'), ['smoothstep(.9, .1,'], 'inside /* */ is skipped, after it is not');
  const tune53 = { CLEAR: { HALF: 2.6, SHARE: .75, FROM: 2.4, SPREAD: 3.6 }, SINK: { MID: [3, 7], SIDE: [14, 26], EDGE: [1.2, 3] } };
  for (const [k, src] of Object.entries({ ...F.flightShaders(), ...mod.SHADERS, fly53: F.flightShaders(tune53).fly })) assert.deepEqual(reversedSmoothsteps(src), [], k);
  // the scene's source too, so a shader not in SHADERS is not missed
  for (const f of ['52-leaf-flight.mjs', '52-falling-leaves.mjs']) assert.deepEqual(reversedSmoothsteps(fs.readFileSync(path.join(REPO, 'experiments', f), 'utf8')), [], f);
});
test('CLEAR and SINK (for 53): the defaults write 52\'s own lines; 53\'s settings write its prototype\'s', () => {
  const fly = F.flightShaders().fly;
  assert.equal(F.FLIGHT.CLEAR.HALF, 0); assert.deepEqual(F.FLIGHT.SINK.MID, F.FLIGHT.SINK.SIDE);
  assert.match(fly, /if \(lie\) \{ p\.y = \.02; float a = t\.x \* 6\.283;/, 'no clearing line');
  assert.match(fly, /if \(lie > 16\. \+ 30\. \* h\.y \|\| !live\)/, '52\'s wait');
  const f53 = F.flightShaders({ CLEAR: { HALF: 2.6, SHARE: .75, FROM: 2.4, SPREAD: 3.6 }, SINK: { MID: [3, 7], SIDE: [14, 26], EDGE: [1.2, 3] } }).fly;
  assert.ok(f53.includes('if (abs(p.x) < 2.6 && t.z < 0.75) p.x = sign(p.x + 1e-4) * (2.4 + 3.6 * t.w);'));
  assert.ok(f53.includes('if (lie > mix(3. + 7. * h.y, 14. + 26. * h.y, smoothstep(1.2, 3., abs(p.x))) || !live)'));
  // a part given alone keeps the rest of the defaults
  const t = F.tuneOf({ CLEAR: { HALF: 1 }, SINK: { EDGE: [1, 2] } });
  assert.deepEqual(t.CLEAR, { HALF: 1, SHARE: .75, FROM: 2.4, SPREAD: 3.6 }); assert.deepEqual(t.SINK, { MID: [16, 30], SIDE: [16, 30], EDGE: [1, 2] });
  assert.ok(F.flightShaders({ SINK: { EDGE: [1, 2] } }).fly.includes('if (lie > 16. + 30. * h.y || !live)'), 'EDGE alone changes nothing while MID = SIDE');
});
test('driveStep (the frame\'s drive, shared with 53): the whirl\'s easing, the button\'s 5.5 s and lift, a jump, the kick list', () => {
  const cam = M.camera(16 / 9), music = (o = {}) => ({ level: .6, hang: false, storm: false, ...o }), dt = 1 / 60;
  let d = M.driveStart(), now = 0; const go = (n, o = {}) => { for (let i = 0; i < n; i++) { now += dt; M.driveStep(d, { dt, now, music: music(o.music), beat: o.beat ?? 1, weight: o.weight ?? 1, jump: !!o.jump, kicks: o.kicks || [], energyKick: o.ek || 0, seed: 1, cam }); } };
  go(30, { music: { storm: true } }); assert.ok(d.storm > .9 && d.storm < 1, `up at 6/s (${d.storm})`);
  go(30); assert.ok(d.storm > .5 && d.storm < .65, `down at 1.1/s (${d.storm})`);
  d = M.driveStart(); go(30, { music: { storm: true }, beat: .5 }); assert.ok(d.storm < .5 && d.storm > .45, 'the music\'s whirl by the beat gain');
  // the button: 5.5 s, its lift at once, decaying at 5/s
  d = M.driveStart(); d.pendGust = 1; go(1); assert.ok(d.lift > .9 && d.gustAt !== null);
  go(120); assert.ok(d.storm > .95, 'the whirl full 2 s in'); assert.ok(d.lift < .001);
  go(60 * 3.6); assert.equal(d.gustAt, null, 'over after 5.5 s'); go(240); assert.ok(d.storm < .05);
  // the kicks: the clock's by the weight; none at beat 0; the audio's onsets in no-beat mode; puffs; a jump clears
  d = M.driveStart(); go(1, { kicks: [0] }); assert.equal(d.kicks.length, 1); assert.equal(d.kicks[0].s, M.kickAt(1, 0, cam, d.level, 1).s);
  go(1, { kicks: [0], beat: 0 }); assert.equal(d.kicks.length, 1, 'beat 0: none pushed'); assert.equal(d.n, 2, 'but counted');
  go(1, { kicks: [0], weight: 0 }); assert.equal(d.kicks.length, 1, 'weight 0: the clock\'s kicks go');
  go(1, { weight: 0, ek: .8 }); assert.equal(d.kicks.length, 2); assert.equal(d.kicksFromEnergy, 1); go(1, { weight: 0, ek: .9 }); assert.equal(d.kicksFromEnergy, 1, 'one per onset');
  d.pendPuff = 3; go(1); assert.equal(d.kicks.length, 4, 'the puffs, kept to KICKS'); assert.equal(d.kicks.at(-1).s, M.PUFF);
  d.storm = 1; go(1, { jump: true, kicks: [0], music: { storm: true } }); assert.equal(d.kicks.length, 0, 'a jump: no rings'); assert.ok(d.storm < .15, 'and the whirl starts again from 0');
  go(1, { kicks: [0] }); go(Math.ceil(F.FLIGHT.RING.LIFE * 60)); assert.equal(d.kicks.length, 0, 'aged out after the ring\'s life');
  // a missing level eases toward 0.5; the hang eases at 1.6/s
  d = M.driveStart(); d.level = 0; go(60, { music: { level: NaN, hang: true } }); assert.ok(d.level > .45); assert.ok(d.hang > .75 && d.hang < .82, `${d.hang}`);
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

// the push a stream of segments gives, frame by frame: each segment's length times its speed (what the fluid gets)
const pushOf = segs => segs.reduce((a, q) => a + Math.hypot(q.bx - q.ax, q.by - q.ay) * Math.hypot(q.vx, q.vy), 0);
function drive(rate, path, secs = 1.2) {
  const g = F.makeGestures(), frames = [], every = 1 / rate; let next = 0, started = false;
  for (let i = 0; i <= secs * 60; i++) {
    const t = i / 60;
    if (t + 1e-9 >= next && t <= 1) { const p = path(t); g.event({ phase: started ? 'move' : 'start', id: 1, x: p.x, y: p.y, t }, CAM); started = true; next += every; }
    frames.push(g.take(1 / 60, t));
  }
  return frames;
}
test('a 10 Hz source gives the same push as a 60 Hz one along the same path, spread evenly over the frames', () => {
  const path = t => ({ x: .2 + .3 * t, y: .5 });   // 0.3 of the picture a second: about 3.5 m/s
  const f60 = drive(60, path), f10 = drive(10, path);
  const total = f => f.reduce((a, s) => a + pushOf(s), 0), len = f => f.reduce((a, s) => a + s.reduce((b, q) => b + Math.hypot(q.bx - q.ax, q.by - q.ay), 0), 0);
  assert.ok(Math.abs(total(f10) / total(f60) - 1) < .12, `the same push in all (10 Hz ${total(f10).toFixed(2)}, 60 Hz ${total(f60).toFixed(2)})`);
  assert.ok(Math.abs(len(f10) / len(f60) - 1) < .12, 'as long a path');
  // even: from the second reading on, every frame of the 10 Hz source pushes, and no frame more than twice the mean
  const on = f10.slice(7, 60).map(pushOf), mean = on.reduce((a, b) => a + b, 0) / on.length;
  assert.ok(on.every(x => x > 0), 'no frame without push between readings'); assert.ok(Math.max(...on) < 2 * mean, 'no burst at a reading');
  assert.ok(f10.filter(s => s.length).length >= .85 * f60.filter(s => s.length).length, 'as many frames with a segment');
});
test('standing still with 3 cm of noise at 10 Hz makes no wind to speak of (it moves at most 0.3 m/s, at STROKE.STILL)', () => {
  // 3 cm of noise: the point jumps within 3 cm each reading, so at most 0.3 m/s; STILL (0.28 m/s, the prototype's) is
  // where push begins and it eases in up to twice that, so this gives under 2 % of a slow real stroke's push
  const m = .03 / CAM.wide, noise = t => ({ x: .5 + (Math.round(t * 10) % 2 ? m : 0), y: .5 + (Math.round(t * 10) % 3 === 1 ? .5 * m * CAM.wide / CAM.high : 0) });
  const n = drive(10, noise).reduce((a, s) => a + pushOf(s), 0);
  const slow = drive(10, t => ({ x: .4 + (1 / CAM.wide) * t, y: .5 })).reduce((a, s) => a + pushOf(s), 0);   // 1 m/s
  assert.ok(slow > 0 && n < .02 * slow, `noise ${n.toExponential(2)}, a 1 m/s stroke ${slow.toExponential(2)}`);
  assert.equal(F.STROKE.STILL, .28, 'the prototype\'s threshold (a body\'s noise up to 0.7 m/s is its adapter\'s, PR 3)');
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
  assert.deepEqual(mid, { share: .62, wind: 1, fall: 1, tint: 0, size: 1, beat: 1, g: 1, breeze: 1, light: 1 });
  for (const v of [0, 1, NaN, undefined, -3, 7]) for (const g of [0, 1 / 3, 1, 3, NaN]) {
    const k = M.knobs({ amount: v, push: v, colour: v, breeze: v, fall: v, size: v, light: v, beatGain: g });
    for (const [n, x] of Object.entries(k)) assert.ok(Number.isFinite(x), `${n} at ${v}/${g}`);
    assert.ok(k.beat <= M.BEAT_MAX && k.beat >= 0);
  }
  assert.equal(M.knobs({ beatGain: 3 }).beat, 2, 'the host\'s 3 is the brief\'s 2');
  // g is the host's gain as it came (what __qa.beat.g shows, the box's g rows): 0 and 3 stay, nonsense is the middle
  assert.equal(M.knobs({ beatGain: 3 }).g, 3); assert.equal(M.knobs({ beatGain: 0 }).g, 0); assert.equal(M.knobs({}).g, 1); assert.equal(M.knobs({ amount: 0 }).share, .16); assert.equal(M.knobs({ amount: 1 }).share, 1);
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

// the host on the metronome (audio=clock, 120 bpm, headless Chrome on this Mac, 27 Dec): __qa.energy every third frame,
// 40 s; t ms, level, sub, kick (x1000), beats (x1000, -1 before the clock runs)
const METRONOME = '0,0,0,0,-1;85,0,0,0,0;136,0,0,0,67;184,0,0,0,167;237,416,535,707,10;284,413,687,769,115;335,375,740,732,208;388,333,727,684,312;433,295,703,631,416;484,318,670,575,509;538,287,630,516,602;586,248,585,455,707;633,213,534,393,811;686,180,480,327,916;733,434,504,637,1009;786,443,627,725,1101;833,419,703,690,1218;889,377,690,648,1310;933,334,666,601,1403;988,352,636,549,1508;1039,314,598,496,1612;1084,270,554,437,1717;1137,230,507,375,1810;1188,194,455,313,1903;1233,368,537,656,2019;1288,363,623,727,2100;1334,334,703,691,2216;1390,298,690,644,2309;1433,265,667,593,2413;1486,302,636,538,2506;1534,272,598,483,2611;1583,236,556,424,2704;1638,202,508,363,2808;1683,171,456,302,2913;1733,436,485,650,3006;1788,448,651,719,3110;1833,420,704,687,3215;1884,379,691,645,3307;1936,336,668,598,3400;1988,353,637,546,3505;2032,314,599,494,3609;2087,270,556,436,3702;2133,230,508,376,3807;2183,194,457,312,3911;2237,423,610,704,4016;2287,411,685,770,4108;2333,372,741,730,4213;2389,331,728,682,4306;2433,293,703,630,4410;2483,319,671,574,4503;2537,287,631,515,4608;2583,249,585,454,4712;2633,213,535,391,4817;2688,180,480,326,4910;2739,447,509,650,5002;2787,457,659,726,5119;2837,427,706,693,5200;2884,384,692,650,5316;2938,340,669,600,5409;2988,351,637,547,5513;3033,312,599,493,5618;3083,269,555,434,5711;3137,229,508,373,5804;3183,193,456,310,5920;3233,384,548,668,6013;3286,376,639,722,6105;3338,343,701,688,6210;3383,305,689,641,6314;3434,270,666,590,6419;3487,300,635,537,6512;3534,270,598,481,6616;3587,234,554,422,6709;3635,200,507,362,6814;3684,170,456,301,6918;3734,436,498,656,7011;3788,443,635,725,7104;3833,419,702,692,7220;3883,377,688,648,7313;3938,334,666,599,7406;3982,342,634,548,7522;4038,306,598,496,7603;4087,264,554,438,7708;4138,225,507,377,7800;4183,190,456,316,7917;4234,432,596,704,8009;4288,418,671,767,8102;4335,380,740,731,8207;4388,337,727,683,8311;4433,298,703,630,8416;4487,322,670,574,8509;4533,289,630,515,8613;4584,251,585,454,8718;4638,215,534,392,8811;4687,182,481,328,8903;4733,430,548,654,9019;4785,437,652,724,9112;4833,412,705,690,9217;4886,372,692,647,9310;4938,330,669,600,9403;4983,340,637,547,9519;5033,304,599,495,9612;5088,262,556,439,9704;5138,224,508,377,9809;5186,189,456,312,9913;5238,392,540,673,10006;5283,383,647,728,10111;5339,348,700,692,10204;5383,309,688,645,10308;5438,274,666,594,10401;5483,296,635,540,10517;5533,268,597,483,10610;5588,232,554,425,10703;5634,198,506,363,10819;5684,168,455,302,10912;5734,436,542,660,11016;5788,438,652,720,11109;5838,412,704,686,11202;5884,372,691,646,11318;5935,330,668,597,11411;5988,349,637,545,11504;6034,310,598,494,11620;6088,267,555,437,11701;6133,227,507,376,11817;6184,192,456,312,11910;6238,431,592,692,12015;6284,420,681,770,12108;6333,380,741,730,12212;6384,337,728,683,12305;6438,299,704,631,12410;6484,314,671,575,12514;6533,283,631,516,12619;6588,245,585,455,12700;6636,210,535,392,12804;6683,178,480,327,12920;6737,468,585,688,13002;6783,462,666,728,13118;6837,431,706,694,13211;6883,388,693,653,13304;6938,343,669,602,13408;6988,352,638,549,13513;7034,314,600,495,13617;7089,270,556,435,13710;7138,229,507,372,13803;7184,193,456,310,13919;7234,372,496,656,14012;7288,372,636,722,14105;7333,340,701,685,14209;7387,302,689,639,14302;7433,268,666,589,14418;7486,299,635,535,14511;7532,269,597,480,14616;7584,233,554,421,14720;7639,199,507,362,14801;7688,169,456,300,14906;7733,447,548,664,15010;7785,451,653,724,15115;7837,422,703,689,15208;7882,380,690,647,15312;7933,337,667,598,15417;7984,352,636,543,15509;8034,313,598,491,15614;8089,270,555,434,15707;8133,229,507,373,15811;8185,194,456,311,15904;8238,437,549,679,16009;8283,431,692,765,16113;8334,389,741,729,16218;8388,344,728,681,16311;8437,304,704,630,16403;8483,324,670,581,16520;8532,292,631,521,16601;8588,252,585,460,16705;8633,216,535,395,16810;8684,183,480,330,16903;8738,465,589,683,17007;8782,456,629,728,17100;8833,430,703,695,17216;8884,386,690,651,17309;8937,342,667,603,17402;8983,350,636,556,17518;9038,312,598,502,17611;9083,269,555,443,17715;9135,229,507,380,17808;9184,193,456,313,17913;9235,393,509,660,18006;9288,388,643,726,18110;9334,353,705,691,18215;9383,313,692,644,18307;9438,277,669,593,18400;9488,313,638,549,18505;9533,280,600,490,18609;9589,242,557,431,18702;9638,207,508,369,18807;9684,175,456,306,18911;9734,467,583,683,19004;9788,458,651,720,19109;9835,429,704,688,19201;9883,386,691,646,19318;9938,341,668,598,19410;9988,361,637,552,19503;10033,320,598,498,19619;10088,275,555,440,19712;10133,234,507,375,19817;10186,197,455,311,19910;10233,413,533,673,20014;10283,413,684,761,20107;10338,375,742,722,20212;10383,332,728,676,20316;10433,295,704,625,20409;10488,327,671,579,20513;10535,293,630,519,20606;10583,253,585,457,20711;10632,217,535,394,20804;10688,184,481,330,20908;10733,445,557,669,21013;10784,446,634,726,21105;10838,420,700,693,21210;10885,379,688,652,21303;10933,336,666,602,21419;10983,352,635,555,21500;11038,315,598,502,21605;11084,270,555,443,21709;11137,230,507,380,21802;11184,194,456,318,21918;11238,382,493,655,22011;11283,382,651,727,22116;11332,347,703,691,22208;11388,308,691,645,22301;11433,273,668,594,22417;11484,313,637,548,22510;11538,281,599,490,22603;11585,242,556,430,22708;11633,207,508,369,22812;11684,175,456,306,22917;11738,460,581,671,23010;11783,457,657,727,23114;11834,428,703,694,23218;11888,385,690,651,23300;11935,341,668,603,23404;11985,356,637,558,23509;12032,317,599,504,23602;12087,273,556,447,23706;12136,232,508,383,23811;12187,196,456,317,23903;12236,436,585,701,24008;12287,425,692,766,24112;12337,383,744,728,24205;12386,339,729,680,24310;12436,300,704,627,24414;12486,320,671,572,24507;12533,288,631,513,24612;12587,250,586,453,24705;12638,214,535,390,24809;12684,181,481,325,24914;12737,458,553,676,25006;12785,456,647,726,25111;12836,427,703,693,25215;12886,384,690,651,25308;12933,340,667,602,25413;12987,355,636,548,25506;13036,316,599,495,25610;13086,272,555,437,25715;13136,231,507,376,25808;13189,195,456,312,25900;13237,379,505,659,26005;13283,376,642,728,26109;13335,343,703,691,26202;13387,305,690,644,26307;13436,271,667,594,26411;13484,295,636,540,26516;13538,266,598,482,26609;13588,231,555,424,26701;13633,197,507,363,26818;13687,167,456,303,26910;13733,424,517,640,27015;13783,437,639,724,27108;13838,412,703,692,27201;13882,373,691,650,27305;13933,331,668,600,27410;13989,350,637,548,27503;14038,312,599,496,27607;14084,268,556,437,27712;14133,228,508,376,27816;14188,193,456,313,27909;14236,404,552,692,28013;14283,403,696,768,28118;14337,366,743,731,28211;14388,325,729,683,28304;14433,288,704,630,28408;14486,317,672,574,28501;14533,285,631,515,28617;14586,246,585,454,28710;14633,211,535,391,28815;14688,179,480,326,28907;14738,437,505,660,29012;14783,446,652,728,29116;14834,418,703,693,29209;14888,378,690,651,29314;14938,334,667,603,29407;14983,347,636,551,29511;15033,311,599,498,29604;15088,267,555,439,29708;15133,228,508,377,29813;15184,192,456,314,29906;15238,385,541,663,30010;15284,379,653,727,30115;15333,345,703,691,30208;15385,306,690,645,30312;15434,272,667,593,30417;15484,305,636,539,30510;15538,275,598,483,30602;15584,237,555,423,30719;15634,203,507,364,30811;15684,172,456,302,30916;15733,473,543,673,30997;15788,468,629,727,31102;15832,439,703,691,31206;15883,395,690,649,31311;15934,349,668,602,31404;15987,357,637,549,31508;16033,319,600,497,31613;16083,274,556,441,31705;16138,233,508,379,31810;16185,196,457,313,31914;16233,403,579,697,32019;16286,396,664,768,32100;16337,363,742,730,32205;16383,323,728,682,32309;16435,287,704,630,32402;16488,315,671,574,32506;16534,283,630,516,32611;16588,245,585,454,32704;16634,210,534,391,32808;16688,178,480,327,32913;16733,416,493,644,33017;16784,431,642,725,33110;16837,408,703,691,33203;16886,368,690,649,33308;16938,327,668,601,33400;16986,338,637,551,33505;17038,303,599,498,33609;17083,261,556,441,33714;17134,223,509,379,33807;17181,188,457,316,33911;17239,403,578,682,34004;17283,387,647,730,34109;17334,352,704,693,34202;17388,312,691,646,34306;17433,276,668,595,34411;17484,309,637,540,34503;17533,277,599,483,34608;17583,240,556,425,34712;17637,205,508,364,34805;17681,173,456,302,34910;17738,445,490,640,35003;17784,458,659,726,35119;17833,428,706,692,35212;17888,386,693,652,35304;17933,341,669,603,35409;17988,357,638,550,35502;18034,317,600,496,35618;18088,273,556,438,35711;18134,232,508,375,35815;18184,196,457,313,35908;18238,440,607,730,36001;18285,421,680,766,36106;18333,382,740,731,36210;18382,338,727,683,36303;18438,299,703,631,36407;18482,318,670,576,36512;18534,286,631,516,36616;18586,248,585,454,36709;18634,212,534,391,36814;18688,180,480,326,36907;18731,436,497,656,37011;18785,447,659,721,37116;18835,420,705,690,37209;18883,379,692,648,37313;18934,336,669,599,37406;18983,348,638,548,37510;19037,312,600,495,37603;19087,268,557,438,37708;19133,228,508,376,37812;19186,192,457,312,37905;19233,391,561,663,38010;19284,380,632,722,38102;19333,347,702,690,38207;19388,309,689,643,38300;19431,274,667,592,38416;19484,303,636,539,38509;19537,272,598,482,38613;19588,235,555,424,38706;19633,201,507,364,38811;19685,171,456,302,38904;19733,428,536,650,39020;19785,437,647,725,39113;19833,412,704,691,39217;19887,372,691,648,39310;19934,330,668,597,39414;19988,349,637,545,39507;20033,312,599,494,39612;20086,269,556,438,39705;20135,229,509,377,39798;20184,193,458,311,39914;20234,432,591,718,40007;20285,417,662,769,40099;20339,380,741,732,40216;20388,337,728,684,40308;20433,298,704,632,40413;20488,317,672,575,40506;20533,285,631,516,40610;20583,247,585,455,40715;20633,212,535,392,40808;20684,179,480,328,40912;20733,416,476,646,41017;20788,432,650,719,41109;20834,409,706,687,41214;20884,369,693,645,41307;20933,328,669,597,41411;20984,343,638,545,41516;21034,307,600,494,41609;21084,264,556,436,41713;21132,225,509,375,41806;21188,190,457,310,41911;21234,369,520,642,42015;21284,371,661,723,42120;21332,337,707,689,42201;21388,300,694,644,42305;21433,267,670,593,42410;21483,304,639,538,42503;21534,274,601,482,42607;21586,237,557,424,42712;21633,203,509,363,42816;21687,171,457,302,42909;21733,425,517,649,43014;21786,436,643,721,43106;21838,412,703,689,43211;21883,372,690,646,43315;21937,330,667,597,43408;21983,345,636,545,43513;22032,308,598,493,43606;22088,265,555,434,43710;22136,225,507,370,43815;22183,190,455,308,43919;22238,409,540,700,44000;22285,405,676,766,44105;22333,369,739,730,44209;22383,328,726,682,44314;22433,291,702,629,44418;22484,312,669,573,44511;22538,282,630,515,44604;22584,244,584,453,44709;22633,209,534,391,44813;22687,177,480,326,44906;22734,462,562,685,44999;22784,460,656,727,45115;22835,430,703,692,45208;22888,387,691,651,45301;22933,343,668,603,45417;22983,353,637,549,45510;23038,315,599,498,45603;23086,270,556,440,45719;23133,230,508,378,45812;23188,194,457,315,45904;23238,396,532,645,46009;23283,391,648,726,46113;23338,354,702,691,46206;23384,314,689,643,46311;23436,278,667,593,46404;23483,301,635,539,46508;23534,271,598,482,46601;23587,235,556,425,46705;23633,201,507,364,46810;23683,171,457,304,46903;23737,464,587,681,47007;23781,457,655,726,47112;23834,428,704,693,47216;23883,385,690,650,47309;23938,341,668,602,47402;23983,347,637,550,47518;24034,310,599,498,47599;24088,267,556,441,47704;24136,228,509,379,47797;24184,192,457,313,47913;24231,419,545,703,48006;24288,414,691,760,48110;24333,375,743,726,48215;24388,333,729,678,48308;24433,295,705,626,48412;24485,313,671,572,48517;24533,282,632,513,48610;24588,244,586,453,48702;24638,209,536,390,48807;24683,178,481,325,48911;24737,465,580,682,49004;24783,458,648,730,49109;24834,429,704,695,49202;24883,386,691,652,49318;24932,342,668,603,49411;24988,352,638,550,49503;25033,313,599,497,49608;25083,269,556,439,49712;25138,229,508,377,49805;25186,194,457,315,49898;25234,367,471,614,50014;25285,375,644,719,50107;25338,341,703,683,50200;25386,304,690,638,50305;25438,270,668,588,50397;25484,296,637,534,50514;25537,268,600,480,50606;25583,232,556,421,50711;25636,199,509,362,50804;25688,168,457,301,50908;25733,444,564,670,51013;25785,443,640,722,51106;25833,418,701,690,51210;25884,377,689,650,51303;25933,334,666,600,51419;25982,351,636,548,51500;26038,314,599,496,51605;26084,270,555,438,51709;26134,229,507,374,51814;26188,193,456,311,51907;26232,409,532,697,52011;26284,410,690,765,52116;26336,372,742,729,52209;26388,330,728,682,52301;26433,292,703,629,52418;26488,317,671,574,52499;26533,286,631,516,52615;26584,247,586,454,52708;26633,212,535,391,52812;26681,180,481,327,52905;26734,449,566,665,53010;26784,447,632,726,53103;26833,421,702,691,53207;26888,380,689,649,53312;26931,336,666,599,53416;26984,349,636,547,53509;27037,311,598,494,53613;27083,267,555,436,53718;27134,227,507,374,53811;27188,192,456,311,53904;27233,377,531,649,54020;27284,374,652,724,54113;27338,340,702,689,54206;27382,303,689,642,54310;27436,269,667,592,54403;27484,301,636,538,54507;27538,273,599,482,54600;27588,236,556,424,54705;27634,202,509,364,54809;27684,171,457,301,54914;27735,444,517,666,55007;27784,450,646,726,55111;27831,423,699,695,55216;27884,381,687,652,55308;27932,338,665,604,55401;27983,350,635,551,55506;28038,312,598,498,55610;28084,269,555,440,55703;28133,229,507,378,55808;28185,193,456,312,55901;28236,412,536,699,56005;28284,410,681,767,56110;28337,372,741,729,56202;28383,330,728,681,56307;28434,293,704,629,56400;28483,314,672,574,56504;28537,284,633,515,56597;28587,246,588,455,56702;28633,211,537,392,56806;28684,179,483,328,56911;28731,450,535,664,57004;28784,454,640,725,57108;28834,426,703,692,57201;28888,385,691,651,57305;28933,340,668,602,57410;28987,356,637,551,57503;29034,316,599,496,57619;29083,272,556,439,57700;29137,232,509,376,57805;29183,195,457,313,57909;29233,412,575,681,58002;29284,396,642,726,58106;29335,359,703,690,58211;29384,318,690,643,58304;29438,282,668,594,58408;29485,307,637,538,58513;29534,276,599,482,58606;29584,239,556,424,58699;29634,205,509,365,58803;29685,173,458,304,58908;29734,437,513,661,59012;29781,446,653,724,59105;29834,419,704,693,59209;29888,379,691,652,59302;29933,336,669,603,59407;29983,352,638,550,59500;30036,314,600,497,59616;30083,270,557,439,59709;30133,230,509,377,59813;30184,194,458,315,59906;30233,417,568,704,60011;30284,410,674,764,60103;30334,373,738,726,60208;30382,331,725,680,60301;30434,293,702,628,60405;30482,314,670,572,60510;30534,285,631,514,60603;30581,247,586,453,60707;30634,212,536,392,60812;30684,179,482,327,60904;30734,425,471,631,61009;30784,445,643,726,61113;30837,419,703,691,61206;30883,378,690,649,61311;30937,335,668,601,61404;30984,344,637,550,61508;31035,309,600,498,61601;31088,265,557,440,61706;31134,226,508,377,61810;31184,191,457,314,61903;31233,390,555,670,62007;31282,381,651,725,62112;31333,346,704,690,62205;31387,308,691,644,62309;31434,273,668,593,62402;31483,297,637,540,62507;31534,268,600,483,62600;31584,233,557,425,62704;31631,199,509,366,62809;31684,169,459,304,62901;31731,436,482,652,63006;31784,448,643,726,63110;31834,423,704,693,63203;31884,381,691,650,63308;31933,337,669,602,63401;31983,345,638,550,63517;32033,308,600,497,63610;32084,265,557,441,63702;32133,226,510,379,63807;32184,191,458,315,63911;32234,439,609,724,64004;32284,423,685,768,64109;32339,383,742,731,64202;32383,339,728,683,64306;32434,300,704,632,64411;32485,318,672,575,64504;32537,287,632,517,64608;32584,249,587,456,64701;32634,213,537,393,64805;32684,181,482,329,64910;32733,422,477,613,65014;32784,441,636,724,65107;32834,416,702,690,65200;32881,376,690,647,65316;32934,333,667,599,65409;32984,348,637,548,65502;33034,311,600,495,65595;33084,268,556,437,65711;33133,228,509,377,65816;33184,193,457,315,65908;33236,388,567,670,66013;33284,377,637,729,66106;33337,344,701,694,66210;33384,306,689,646,66303;33437,272,667,596,66408;33483,306,636,542,66500;33534,276,599,484,66605;33582,239,556,426,66709;33634,204,509,366,66802;33681,173,458,304,66907;33734,435,500,652,67000;33784,445,628,726,67104;33833,422,708,694,67209;33883,381,694,652,67302;33931,338,671,604,67418;33984,350,640,553,67511;34032,313,602,500,67603;34084,270,559,442,67708;34136,230,511,381,67801;34188,194,459,318,67905;34234,429,600,709,68010;34284,415,672,767,68103;34334,378,740,733,68207;34386,335,726,685,68312;34434,297,703,632,68405;34484,317,670,577,68509;34534,286,631,517,68614;34584,248,586,457,68706;34634,213,535,394,68811;34683,180,481,329,68915;34734,449,535,648,69008;34784,451,627,726,69101;34831,426,703,692,69206;34884,384,691,650,69310;34932,340,668,600,69403;34983,347,637,548,69519;35031,310,600,495,69600;35084,267,556,440,69705;35134,228,509,376,69809;35184,192,458,313,69902;35234,384,522,668,70007;35281,379,647,726,70111;35334,345,700,690,70204;35385,306,688,644,70309;35434,272,666,594,70401;35481,302,636,539,70506;35534,272,598,483,70610;35584,236,556,424,70703;35634,202,509,364,70796;35684,171,457,303,70912;35736,438,488,655,71005;35784,449,642,726,71110;35833,423,706,690,71203;35884,382,693,649,71307;35934,338,670,600,71412;35984,345,639,548,71516;36034,309,601,496,71609;36085,266,557,438,71713;36134,226,509,377,71806;36185,191,457,313,71911;36234,450,616,721,72004;36284,431,685,768,72108;36334,390,742,731,72201;36384,345,729,685,72305;36435,305,705,633,72410;36484,322,672,577,72503;36532,291,633,519,72607;36584,252,588,457,72712;36634,216,538,395,72805;36684,183,483,331,72909;36733,426,518,647,73014;36781,438,635,725,73107;36834,414,699,694,73211;36884,375,688,652,73304;36934,332,666,602,73408;36986,351,636,550,73501;37034,313,598,497,73606;37084,269,555,438,73710;37135,229,507,375,73803;37183,194,457,315,73908;37235,394,535,678,74001;37284,384,631,730,74105;37337,350,701,693,74210;37384,311,689,646,74302;37434,276,667,595,74407;37484,303,636,541,74511;37534,274,599,483,74604;37584,237,556,424,74709;37634,203,508,365,74813;37682,172,457,302,74906;37734,452,552,668,75011;37784,450,636,723,75103;37834,423,700,689,75208;37884,382,688,649,75301;37931,339,666,600,75417;37984,350,635,548,75510;38037,313,599,497,75603;38084,269,555,439,75707;38135,229,508,377,75800;38183,193,457,315,75905;38234,433,582,695,76009;38286,422,664,770,76102;38334,384,740,733,76206;38384,340,727,685,76299;38434,301,704,634,76404;38487,321,672,578,76508;38534,290,632,519,76601;38584,251,587,459,76706;38635,215,537,395,76810;38684,182,482,331,76903;38734,468,592,695,76996;38784,462,655,727,77112;38831,432,704,692,77205;38884,388,691,649,77309;38934,344,669,601,77402;38984,354,638,548,77507;39034,315,600,495,77611;39085,272,557,440,77704;39134,231,509,377,77809;39187,195,458,313,77901;39234,373,478,655,78006;39284,375,643,725,78110;39334,342,702,690,78203;39384,304,690,642,78308;39436,270,668,592,78401;39484,300,637,538,78505;39535,271,599,481,78610;39584,234,556,423,78703;39633,200,509,363,78807;39684,170,457,302,78912;39734,422,509,648,79004;39787,434,641,725,79109;39834,411,706,688,79202;39887,371,693,647,79306;39934,330,670,598,79411;39984,345,639,546,79504';
test('the section rule on the metronome (recorded from the host): no hang and no whirl', () => {
  let m = M.musicStart(), pt = null, pb = null, hang = 0;
  for (const row of METRONOME.split(';')) {
    const [t, l, sb, k, b] = row.split(',').map(Number), ts = t / 1000, bb = b < 0 ? null : b / 1000;
    m = M.musicStep(m, { level: l / 1000, bands: { sub: sb / 1000, kick: k / 1000 } }, pt === null ? 1 / 20 : ts - pt, { beatsPassed: pb === null || bb === null ? 0 : Math.max(0, bb - pb), bpb: 4 });
    if (m.hang) hang++; pt = ts; if (bb !== null) pb = bb;
  }
  assert.equal(METRONOME.split(';').length, 800); assert.equal(hang, 0, 'no hang'); assert.equal(m.storms, 0, 'no whirl');
  assert.ok(m.fb.rel > .5 && m.level > .5, 'the bass and the level well up against their peaks');
});
test('no low bands is no bass, not silence: no hang latches; one band alone is the bass', () => {
  let m = M.musicStart();
  for (let i = 0; i < 600; i++) m = M.musicStep(m, { level: .6 }, 1 / 60, { beatsPassed: 1 / 30 });
  assert.equal(m.hang, false); assert.ok(Number.isNaN(m.bass));
  let n = M.musicStart();
  for (let i = 0; i < 60; i++) n = M.musicStep(n, { level: .6, bands: { kick: .4 } }, 1 / 60, { beatsPassed: 1 / 30 });
  assert.equal(n.bass, .4);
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
  // amount is the scene's amount control: the map puts it on fader 3, beat on fader 2, the other ranges on the knobs
  assert.deepEqual(mod.CONTROLS.filter(c => c.amount).map(c => c.name), ['amount']);
  const sug = suggested(mod.CONTROLS); assert.equal(sug.fader3, 'amount'); assert.equal(sug.fader2, 'beat'); assert.ok(!Object.entries(sug).some(([k, v]) => k.startsWith('knob') && v === 'amount'), 'not on a knob as well');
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

test('beat 0 pushes no ring (a puff keeps its place); the pictures are closed on every path; the state is set clean; the motion check reads once a frame', async () => {
  const f = fakeGL(), sc = mod.createScene({ load: files });
  sc.init(f.gl, { width: 160, height: 90 }); const n = await until(sc, () => sc.qa.ready);
  let t = n / 60 + 1; const fr = (o = {}) => { t += 1 / 60; sc.frame({ t, beats: t * 2, energy: { level: .5, bands: { sub: .5, kick: .5 } }, ...o }); };
  sc.trigger('puff'); fr(); for (let i = 0; i < 6; i++) fr({ kicks: [0], controls: { beatGain: 0 } });
  assert.equal(sc.qa.metrics.rings, 1, 'only the puff'); assert.ok(sc.qa.metrics.kicks >= 6, 'the kicks still counted');
  assert.equal(sc.qa.view.floatTargets, true, 'the HUD reads float targets');
  const r0 = f.count.reads; sc.qa.motion; sc.qa.motion; sc.qa.motion; assert.equal(f.count.reads - r0, 4, 'three asks, one read-back (4 textures)');
  fr(); sc.qa.motion; assert.equal(f.count.reads - r0, 8, 'a new frame reads again');
  const m0 = f.count.masks, s0 = f.count.stencil; fr(); assert.ok(f.count.masks > m0 && f.count.stencil > s0, 'colour mask and stencil set each frame');
  sc.dispose();
  assert.ok(bitmaps.length >= 2 && bitmaps.every(b => b.closed), 'used pictures closed');
  // a load that answers after a dispose, after a new init, or into a failure
  for (const how of ['dispose', 'init', 'fail']) {
    const g = fakeGL({ parallel: true }); let release; const late = new Promise(r => { release = r; }); const before = bitmaps.length;
    const s2 = mod.createScene({ load: () => late.then(files).then(x => (how === 'fail' ? { ...x, leaves: LEAVES.slice(0, 2) } : x)) });
    s2.init(g.gl, { width: 160, height: 90 }); s2.frame({ t: 0, beats: 0 });
    if (how === 'dispose') s2.dispose(); if (how === 'init') s2.init(g.gl, { width: 160, height: 90 });
    release(); await settle(); await settle();
    if (how === 'fail') { g.link(); for (let i = 0; i < 5; i++) try { s2.frame({ t: i / 60, beats: 0 }); } catch { /* the panic path */ } }
    s2.dispose(); await settle();
    const mine = bitmaps.slice(before); assert.ok(mine.length >= 2 && mine.every(b => b.closed), `${how}: the late pictures closed`); assert.equal(g.live.size, 0);
  }
  // still loading (the pictures in, the programs not linked) and disposed
  const h = fakeGL({ parallel: true }), b0 = bitmaps.length, s3 = mod.createScene({ load: files });
  s3.init(h.gl, { width: 160, height: 90 }); await settle(); s3.frame({ t: 0, beats: 0 }); s3.dispose();
  assert.ok(bitmaps.slice(b0).every(b => b.closed) && bitmaps.length > b0, 'pending pictures closed by dispose');
});

test('review 2: loadAssets closes a decoded picture when another file fails; the demo stroke ends where it was; reset clears the motion read', async () => {
  const made = [], ok = u => ({ ok: true, status: 200, json: async () => LEAVES, blob: async () => u });
  const decode = async u => { if (String(u).includes('forest')) throw new Error('decode failed'); const b = bitmap(1, 1); made.push(b); return b; };
  await assert.rejects(mod.loadAssets(mod.ASSETS, { fetchFn: async u => ok(u), decode }), /decode failed/);
  assert.equal(made.length, 1); assert.equal(made[0].closed, true, 'the atlas, decoded, is closed');
  await assert.rejects(mod.loadAssets(mod.ASSETS, { fetchFn: async u => (String(u).includes('leaves.json') ? { ok: false, status: 404 } : ok(u)), decode: async () => { const b = bitmap(1, 1); made.push(b); return b; } }), /404/);
  assert.ok(made.slice(1).length >= 1 && made.slice(1).every(b => b.closed), 'a failed json: both pictures closed');
  const all = await mod.loadAssets(mod.ASSETS, { fetchFn: async u => ok(u), decode: async () => bitmap(1, 1) }); assert.equal(all.leaves, LEAVES); assert.equal(all.atlas.closed, false);
  // the demo stroke, through the gesture's events
  const f = fakeGL(), sc = mod.createScene({ load: files });
  sc.init(f.gl, { width: 160, height: 90, windDemo: true }); const n = await until(sc, () => sc.qa.ready);
  let t = n / 60 + 1;
  for (let i = 0; i < 240; i++) { t += 1 / 60; sc.frame({ t, beats: 64 + i / 30, energy: { level: .5 } }); }
  assert.ok(sc.qa.metrics.gestures.ended >= 1, 'a stroke ended'); assert.equal(sc.qa.metrics.gestures.rejected, 0, 'no jump at its end');
  // reset: the motion read is taken again even at the same frame count
  const r0 = f.count.reads; sc.qa.motion; sc.reset(); sc.qa.motion; assert.equal(f.count.reads - r0, 8, 'read again after a reset');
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

test('qa/experiments/641.json passes the runner\'s own validate (viz-641-4: a gate name over 120 characters)', () => {
  const raw = JSON.parse(fs.readFileSync(new URL('../../experiments/641.json', import.meta.url), 'utf8'));
  assert.deepEqual(validate(raw).errors, []);
  const clip = raw.gates.find(g => g.metric === 'clip' && !g.report);
  assert.equal(clip.max, 12, 'the user, 28 Dec: 12 % at the defaults'); assert.match(clip.name, /the user, 28 Dec, #662/);
});
