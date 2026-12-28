// 53 Cyber Leaves: the maths (experiments/53-cyber-leaves-math.mjs: the camera against the Blender script that rendered
// the street, the signs, the knobs, the street's lights in a breakdown, the glitch, the rain, the dev option's drop),
// the flight's settings for 53 (52-leaf-flight.mjs, imported), the shaders (no pow(x, 2.), no reversed smoothstep), the
// files against experiments/assets/53/assets.json, and the scene's shape and life on the scene host (a WebGL2 stand-in)
//   node --test qa/runner/test/cyber-leaves53.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as F from '../../../experiments/52-leaf-flight.mjs';
import * as L from '../../../experiments/52-falling-leaves-math.mjs';
import * as M from '../../../experiments/53-cyber-leaves-math.mjs';
import * as mod from '../../../experiments/53-cyber-leaves.mjs';
import { checkAdapter } from '../../../experiments/host/adapters.js';
import { checkControls, suggested } from '../../../experiments/host/map.js';
import { validate } from '../experiment.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ASSETS = path.join(REPO, 'experiments/assets/53'), META = JSON.parse(fs.readFileSync(path.join(ASSETS, 'assets.json'), 'utf8'));
const LEAVES = JSON.parse(fs.readFileSync(path.join(REPO, 'experiments/assets/52/leaves.json'), 'utf8'));
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
// stand-ins for the decoded pictures; every one made is listed, so a test can see each was closed
const bitmaps = [], bitmap = (width, height) => { const b = { width, height, closed: false, close() { this.closed = true; } }; bitmaps.push(b); return b; };
const files = async () => ({ leaves: LEAVES, atlas: bitmap(2560, 512), pink: bitmap(1920, 1080), cyan: bitmap(1920, 1080), warm: bitmap(1920, 1080), wet: bitmap(960, 540) });

// a WebGL2 stand-in (52's test's, with the uniforms set kept): every object made and freed is counted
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
test('the camera is the one 53-street.py rendered the street with, and 52\'s own (Blender\'s z up: x, z, -y)', () => {
  const py = fs.readFileSync(path.join(REPO, 'tools/blender/53-street.py'), 'utf8');
  const loc = py.match(/co\.location = \(([^)]*)\)/)[1].split(',').map(Number), at = py.match(/Vector\(\(([^)]*)\)\) - co\.location/)[1].split(',').map(Number);
  const z = v => v.map(x => x + 0);   // Blender's -y of 0 is -0
  assert.deepEqual(z([loc[0], loc[2], -loc[1]]), M.CAM.eye, 'the eye'); assert.deepEqual(z([at[0], at[2], -at[1]]), M.CAM.at, 'where it looks');
  assert.match(py, /cam\.sensor_fit = 'VERTICAL'; cam\.angle = math\.radians\((\d+)\)/); assert.equal(Number(py.match(/math\.radians\((\d+)\)/)[1]), M.CAM.fov, 'the vertical angle');
  assert.match(py, /W, H/); assert.equal(M.CAM.aspect, 16 / 9);
  assert.equal(M.CAM, L.CAM, '52\'s camera, imported'); assert.equal(M.camera, L.camera); assert.equal(M.driveStep, L.driveStep, 'and 52\'s drive');
  const s = M.SUN; assert.ok(Math.abs(Math.hypot(...s) - 1) < 1e-12); assert.deepEqual(s.map(x => +x.toFixed(4)), [-.012, .1787, -.9838], 'the hologram, [-.6, 8.9, -49] normalised');
  const p = M.sunOnScreen(M.camera(16 / 9), M.SUN); assert.ok(Math.abs(p[0] - .494) < .02 && Math.abs(p[1] - .64) < .06, `the hologram in the picture where BACK draws it (${p})`);
});

test('the signs: each rectangle inside the picture at 16:9; its middle seen at 4:3 and 21:9; a kick lights the next', () => {
  assert.equal(M.SIGNS.length, 4);
  for (const [x, y, hx, hy] of M.SIGNS) { assert.ok(x - hx > 0 && x + hx < 1 && y - hy > 0 && y + hy < 1, `${[x, y, hx, hy]} inside`); assert.ok(hx > 0 && hy > 0); }
  for (const a of [4 / 3, 21 / 9]) {
    const c = M.cropOf(M.camera(a));
    for (const [x, y] of M.SIGNS) assert.ok(Math.abs(x - .5) < c[0] / 2 && Math.abs(y - .5) < c[1] / 2, `${a.toFixed(2)}: the sign at ${x}, ${y} is in the crop ${c.map(v => v.toFixed(3))}`);
  }
  assert.deepEqual([1, 2, 3, 4, 5].map(M.signOf), [1, 2, 3, 0, 1], 'the next sign each kick'); assert.equal(M.signOf(-1), 3);
  assert.equal(M.signK(1, 0, .5), .75); assert.ok(M.signK(1, 1, .5) < .01, 'gone within a second'); assert.equal(M.signK(0, 0, .5), 0, 'beat 0: no sign');
  assert.equal(M.signK(1, 0, 0), 0, 'silence: no sign'); assert.equal(M.signK(1, -1, .5), 0);
});

test('the knobs: 52\'s, and street, rain and glitch; every middle is the prototype\'s look; both ends finite', () => {
  const mid = M.knobs({});
  assert.deepEqual(mid, { ...L.knobs({}), rain: .5, street: .34, glitch: 1 });
  assert.deepEqual([M.knobs({ street: 0 }).street, M.knobs({ street: 1 }).street], [.10, 1]);
  assert.deepEqual([M.knobs({ rain: 0 }).rain, M.knobs({ rain: 1 }).rain], [0, 1]);
  assert.deepEqual([M.knobs({ glitch: 0 }).glitch, M.knobs({ glitch: 1 }).glitch], [0, 2]);
  assert.equal(M.knobs({ push: 0 }).wind, .25, 'push: the brief\'s wind, by 52\'s name'); assert.equal(M.knobs({ colour: 0 }).tint, -1, 'toward cyan'); assert.equal(M.knobs({ colour: 1 }).tint, 1, 'toward pink');
  for (const v of [NaN, -1, 2, 'x', undefined]) for (const [k, x] of Object.entries(M.knobs({ amount: v, street: v, rain: v, glitch: v, push: v, light: v, colour: v, beatGain: v }))) assert.ok(Number.isFinite(x), `${k} for ${v}`);
  assert.equal(Math.round(M.DROPS * M.knobs({}).rain), 750, '750 streaks at the middle'); assert.equal(Math.round(M.DROPS * M.knobs({ rain: 1 }).rain), 1500);
});

test('the breakdown: the street\'s three lights go to 0.72, 0.30 and 0.16 of their level over about a second (eased at 2/s)', () => {
  for (const beats of [0, 13, 40]) {
    let Ls = M.lightsWant(beats, 0); const full = Ls.slice();
    let half = null; for (let i = 0; i < 120; i++) { Ls = M.lightsStep(Ls, beats, 1, 1 / 60); if (i === 59) half = Ls.slice(); }
    half.forEach((x, i) => assert.ok(x / full[i] < 1 - .8 * (1 - M.CUT[i]), `light ${i}: over 80 % of the way after 1 s (${(x / full[i]).toFixed(3)})`));
    Ls.forEach((x, i) => assert.ok(Math.abs(x / full[i] - M.CUT[i]) < .02, `light ${i} at beats ${beats}: ${(x / full[i]).toFixed(3)} after 2 s, ${M.CUT[i]} wanted`));
    let back = Ls; for (let i = 0; i < 240; i++) back = M.lightsStep(back, beats, 0, 1 / 60); back.forEach((x, i) => assert.ok(Math.abs(x - full[i]) < .01, 'and back'));
  }
  assert.deepEqual(M.CUT, [.72, .30, .16]);
  // the drift: pink and cyan against each other over 16 bars (64 beats), the warm light at 1.5 times that rate
  const a = M.lightsWant(16, 0), b = M.lightsWant(48, 0); assert.ok(a[0] > 1.2 && a[1] < .8 && b[0] < .8 && b[1] > 1.2);
  assert.deepEqual(M.lightsWant(0, 0).slice(0, 2).map(x => +x.toFixed(6)), M.lightsWant(64, 0).slice(0, 2).map(x => +x.toFixed(6))); assert.deepEqual(M.lightsWant(0, 0).map(x => +x.toFixed(6)), M.lightsWant(128, 0).map(x => +x.toFixed(6)));
});

test('the rain stands still at hang 1: its fall a second under 2 % of the normal one; the streaks shrink to drops', () => {
  const per = h => M.rainStep(0, h, 1) / M.rainStep(0, 0, 1);
  assert.ok(per(1) < .02, `${per(1)}`); assert.equal(M.rainStep(0, 0, 1), 10); assert.ok(per(.5) < 1 && per(.5) > per(1));
  assert.ok(M.rainSpeed(1) < .04 && M.rainSpeed(0) === 1, 'its streaks: speed 0.03 at hang 1');
});

test('the glitch: 0.8 x the knob, falling as exp(-5 s), gone at 0.8 s; none before it starts or with no start', () => {
  assert.equal(M.glitchOf(5, 5, 1), .8); assert.equal(M.glitchOf(5, 5, 2), 1.6); assert.equal(M.glitchOf(5, 5, 0), 0, 'knob 0: no glitch');
  assert.ok(Math.abs(M.glitchOf(5.2, 5, 1) - .8 * Math.exp(-1)) < 1e-12);
  assert.ok(M.glitchOf(5.799, 5, 1) > 0); assert.equal(M.glitchOf(5.81, 5, 1), 0, 'gone at 0.8 s'); assert.equal(M.glitchOf(9, 5, 1), 0);
  assert.equal(M.glitchOf(4.9, 5, 1), 0, 'none before it'); assert.equal(M.glitchOf(5, null, 1), 0); assert.equal(M.glitchOf(NaN, 5, 1), 0);
  assert.equal(M.GLITCH_S, .8);
});

test('the dev option\'s breakdown and drop: bars 2-3 still air, the whirl from bar 4 to 8, its start once per 16 bars', () => {
  const at = bar => M.dropDemo(bar * 4, 4, bar * 4 - .01);
  assert.deepEqual(at(1), { hang: false, storm: false, start: false }); assert.equal(at(2.5).hang, true); assert.equal(at(3.9).hang, true);
  assert.deepEqual(at(4), { hang: false, storm: true, start: true }); assert.deepEqual(at(4.5), { hang: false, storm: true, start: false }); assert.equal(at(8).storm, false);
  assert.equal(at(20).start, true, 'the next one 16 bars on');
  let starts = 0, prev = null; for (let b = 0; b < 32 * 4; b += 1 / 30) { const d = M.dropDemo(b, 4, prev); prev = b; if (d.start) starts++; } assert.equal(starts, 2, 'two in 32 bars');
  assert.equal(M.dropDemo(16, 4, null).start, false, 'no start without the frame before (a first frame or a jump)'); assert.equal(M.dropDemo(NaN), null); assert.equal(M.dropDemo(-1), null);
});

// ---------------------------------------------------------------------------------------------- the flight's settings
const PROTO = { clear: 'if (abs(p.x) < 2.6 && t.z < .75) p.x = sign(p.x + 1e-4) * (2.4 + 3.6 * t.w);', sink: 'if (lie > mix(3. + 7. * h.y, 14. + 26. * h.y, smoothstep(1.2, 3., abs(p.x))) || !live)' };
test('the flight: 52\'s module with 53\'s two settings; they write the prototype\'s two lines; with 52\'s defaults the text is 52\'s', () => {
  const fly = F.flightShaders(M.TUNE).fly, f52 = F.flightShaders().fly;
  assert.ok(fly.includes(PROTO.clear.replace('< .75', '< 0.75')), 'the clear middle (the number written 0.75: the same value)');
  assert.ok(fly.includes(PROTO.sink), 'the sinking, quick in the middle');
  assert.ok(!f52.includes('abs(p.x) < 2.6') && f52.includes('if (lie > 16. + 30. * h.y || !live)'), '52\'s own text without them');
  // the rest of the flight's text is 52's: only those two lines differ
  const strip = s => s.replace(/ if \(abs\(p\.x\) < 2\.6[^;]*;/, '').replace(/if \(lie > mix\([^|]*\|\|/, 'if (lie > 16. + 30. * h.y ||');
  assert.equal(strip(fly), f52);
  assert.deepEqual(F.tuneOf(M.TUNE).CLEAR, M.TUNE.CLEAR); assert.deepEqual(F.tuneOf(M.TUNE).SINK, M.TUNE.SINK);
  for (const k of Object.keys(F.FLIGHT)) if (!['CLEAR', 'SINK'].includes(k)) assert.deepEqual(F.tuneOf(M.TUNE)[k], F.FLIGHT[k], `${k}: 52's`);
  // and the scene makes its flight with them: the stand-in sees the shader text
  const f = fakeGL(), sc = mod.createScene({ load: files }); sc.init(f.gl, { width: 160, height: 90 });
  assert.ok(f.sources.some(s => s.includes(PROTO.sink)), 'the scene\'s flight has 53\'s lines'); sc.dispose();
  // the source of 53 holds no flight of its own
  const src = fs.readFileSync(path.join(REPO, 'experiments/53-cyber-leaves.mjs'), 'utf8');
  for (const k of ['W_ADVECT', 'W_PRES', 'FLY =', 'uKickS', 'makeStrokes']) assert.ok(!src.includes(k), `no copy of the flight's ${k}`);
});

// ---------------------------------------------------------------------------------------------- the shaders
test('no shader uses pow(x, 2.) (NaN on Apple\'s GPUs for a negative x) and none has a sin hash: 53\'s and its flight\'s', () => {
  const all = { ...F.flightShaders(M.TUNE), ...mod.SHADERS };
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
// 52's finder: smoothstep(a, b, x) with plain-number ends and a >= b (undefined in GLSL)
const NUM = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?[fF]?';
const numOf = x => Number(x.replace(/[fF]$/, ''));
const reversedSmoothsteps = src => [...src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, '').matchAll(new RegExp(`\\bsmoothstep\\s*\\(\\s*(${NUM})\\s*,\\s*(${NUM})\\s*,`, 'g'))].filter(m => numOf(m[1]) >= numOf(m[2])).map(m => m[0]);
test('no smoothstep with its ends reversed, in 53\'s shaders, its flight and its source', () => {
  assert.deepEqual(reversedSmoothsteps('smoothstep(9., 1.5, R) + smoothstep(1.5, 9., R)'), ['smoothstep(9., 1.5,'], 'the finder');
  for (const [k, src] of Object.entries({ ...F.flightShaders(M.TUNE), ...mod.SHADERS })) assert.deepEqual(reversedSmoothsteps(src), [], k);
  for (const f of ['53-cyber-leaves.mjs', '53-cyber-leaves-math.mjs']) assert.deepEqual(reversedSmoothsteps(fs.readFileSync(path.join(REPO, 'experiments', f), 'utf8')), [], f);
});
test('the picture\'s shaders are the prototype\'s: the glitch adds no light; the street and the leaves on their own levels', () => {
  const S = mod.SHADERS;
  assert.match(S.final, /the glitch: bands of the picture slip sideways/); assert.doesNotMatch(S.final, /uGl[^;]*\*\s*c\b/, 'uGl moves the picture, it does not scale it');
  assert.match(S.back, /c = c \* uStreet \/ \(1\. \+ c \* \(1\. - uStreet\) \* \.55\)/, 'the street dimmed apart from the leaves');
  assert.doesNotMatch(S.leafF, /uStreet/, 'the leaves do not read the street\'s level');
  assert.match(S.final, /uOpacity/); assert.match(S.final, /h21\(gl_FragCoord\.xy \+ uSeed\)/, 'Hoskins\' dither');
});

// ---------------------------------------------------------------------------------------------- the files
test('the files: assets.json describes each, the scripts are the ones it names, within the sizes; the models are 52\'s', () => {
  for (const [name, d] of Object.entries(META.files)) {
    const b = fs.readFileSync(path.join(ASSETS, name)); assert.equal(b.length, d.bytes, name); assert.equal(sha(b), d.sha256, name);
    assert.ok(b.length <= 6e6, `${name}: within 6 MB`); assert.equal(b.readUInt16BE(0), 0xffd8, `${name} is a JPEG`);
  }
  assert.equal(META.bytes, Object.values(META.files).reduce((s, d) => s + d.bytes, 0)); assert.ok(META.bytes <= 12e6, 'the scene within 12 MB');
  for (const [p, h] of Object.entries(META.scripts)) assert.equal(sha(fs.readFileSync(path.join(REPO, 'tools/blender', p))), h, `tools/blender/${p} changed: assets.json says which script made the files`);
  for (const p of Object.keys(META.scripts)) assert.match(fs.readFileSync(path.join(REPO, 'tools/blender', p), 'utf8').split('\n').slice(0, 8).join('\n'), /python3 tools\/blender\/53-/, `${p}: its command at the top`);
  assert.match(fs.readFileSync(path.join(REPO, 'tools/blender/53-street.py'), 'utf8').split('\n').slice(0, 8).join('\n'), /blender --background --factory-startup --python tools\/blender\/53-street\.py -- /, 'the Blender command (docs/BLENDER_FILES.md)');
  assert.match(fs.readFileSync(path.join(REPO, 'tools/blender/53-street.py'), 'utf8'), /sys\.argv\.index\('--'\)/, 'and it reads its arguments after --');
  assert.equal(META.blender, '5.3.1');
  const urls = Object.values(mod.ASSETS).map(u => new URL(u).pathname);
  assert.deepEqual(urls.filter(u => u.includes('/assets/53/')).map(u => path.basename(u)).sort(), Object.keys(META.files).sort(), 'the scene loads every file assets.json lists');
  assert.deepEqual(urls.filter(u => !u.includes('/assets/53/')).map(u => u.slice(u.indexOf('/assets/'))), ['/assets/52/leaves.json'], 'and 52\'s models, not a copy');
  assert.ok(!fs.existsSync(path.join(ASSETS, 'leaves.json')));
});

// ---------------------------------------------------------------------------------------------- the scene on the host
test('the host takes its adapter and its controls; the knobs and buttons are the brief\'s, with the glitch button', () => {
  assert.equal(checkAdapter(mod.HOST), null); assert.equal(checkControls(mod.CONTROLS), null);
  assert.deepEqual(mod.TRIGGERS.map(t => [t.name, t.key]), [['whirl', 'Z'], ['puff', 'X'], ['glitchNow', 'C']]);
  assert.deepEqual(mod.CONTROLS.filter(c => c.kind === 'range').map(c => c.name), ['beat', 'amount', 'street', 'colour', 'push', 'breeze', 'fall', 'size', 'rain', 'glitch', 'light', 'intensity']);
  assert.equal(mod.CONTROLS.find(c => c.name === 'push').label, 'wind strength'); assert.equal(mod.CONTROLS.find(c => c.name === 'light').label, 'neon');
  assert.deepEqual(mod.HOST.knobs, { amount: 2, street: 3, colour: 4 }, 'hardware knobs 2 to 4 (1 is the beat)');
  const sug = suggested(mod.CONTROLS); assert.equal(sug.fader3, 'amount'); assert.equal(sug.fader2, 'beat');
  assert.deepEqual(mod.GESTURES, [{ name: 'wind', label: 'wind', ids: true, size: true }], '52\'s gesture'); assert.equal(mod.default.gestures, mod.GESTURES);
  assert.deepEqual(mod.DETAIL.map(d => [d.name, d.default]), [['seed', 1], ['renderScale', 0.8], ['windDemo', false], ['dropDemo', false]]);
  assert.doesNotThrow(() => mod.HOST.hud({}, {})); assert.doesNotThrow(() => mod.HOST.hud(undefined, undefined));
});

test('the start: black until the programs link and the files are in; then a frame draws the street, the mirror and the rain', async () => {
  const f = fakeGL({ parallel: true }), sc = mod.createScene({ load: files });
  sc.init(f.gl, { width: 160, height: 90 });
  for (let i = 0; i < 20; i++) { sc.frame({ t: i / 60, beats: i / 30 }); await settle(); }
  assert.equal(sc.qa.ready, false); assert.ok(sc.qa.metrics.black >= 20);
  f.link(); await until(sc, () => sc.qa.ready); assert.equal(sc.qa.view.model.state, 'ready');
  f.count.instances.length = 0; sc.frame({ t: 2, beats: 4, kicks: [0] });
  assert.ok(f.count.instances.includes(750), 'the rain: 750 streaks at the middle'); assert.ok(f.count.instances.includes(F.MAX), 'the shadows');
  f.count.instances.length = 0; sc.frame({ t: 2.02, beats: 4.04, controls: { rain: 0 } }); assert.ok(!f.count.instances.includes(750) && !f.count.instances.includes(0), 'rain 0: no rain drawn');
  assert.deepEqual(sc.qa.view.render, [128, 72], 'renderScale 0.8'); assert.equal(sc.qa.live, f.live.size);
  sc.dispose(); assert.equal(f.live.size, 0);
});

test('init, dispose and init again leak nothing; an answer after a dispose is dropped; a failed load throws every frame', async () => {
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
  for (const bad of [async () => { throw new Error('53 cyber leaves: pink.jpg did not load (404)'); }, async () => ({ ...(await files()), leaves: LEAVES.slice(0, 3) })]) {
    const g = fakeGL(), s3 = mod.createScene({ load: bad });
    s3.init(g.gl, { width: 160, height: 90 });
    let thrown = null; for (let i = 0; i < 50 && !thrown; i++) { try { s3.frame({ t: i / 60, beats: 0 }); } catch (e) { thrown = e; } await settle(); }
    assert.match(String(thrown && thrown.message), /404|3 kinds/); assert.equal(g.live.size, 0, 'everything freed');
    for (let i = 0; i < 3; i++) assert.throws(() => s3.frame({ t: 1 + i / 60, beats: 0 }), /404|3 kinds/, 'the panic path');
    s3.dispose(); assert.equal(g.live.size, 0);
  }
  const h = fakeGL({ linkFail: true }), s4 = mod.createScene({ load: files }); s4.init(h.gl, { width: 160, height: 90 });
  let e4 = null; for (let i = 0; i < 20 && !e4; i++) { try { s4.frame({ t: i / 60, beats: 0 }); } catch (e) { e4 = e; } await settle(); }
  assert.match(String(e4 && e4.message), /a broken shader/); assert.equal(h.live.size, 0);
  for (const k of [1, 5, 12]) { const g = fakeGL(); g.failAt(k); assert.throws(() => mod.createScene({ load: files }).init(g.gl, { width: 160, height: 90 }), /incomplete/); assert.equal(g.live.size, 0, `a failed init (target ${k}) frees what it made`); }
});

test('loadAssets: six files, flipped as decoded; a failed one closes every picture already decoded', async () => {
  const made = [], ok = u => ({ ok: true, status: 200, json: async () => LEAVES, blob: async () => u });
  const all = await mod.loadAssets(mod.ASSETS, { fetchFn: async u => ok(u), decode: async (b, o) => { assert.equal(o.imageOrientation, 'flipY'); const x = bitmap(1, 1); x.src = b; made.push(x); return x; } });
  assert.deepEqual(Object.keys(all).sort(), ['atlas', 'cyan', 'leaves', 'pink', 'warm', 'wet']); assert.equal(all.leaves, LEAVES); assert.match(all.atlas.src, /circuit\.jpg$/); assert.match(all.wet.src, /wet\.jpg$/);
  const m0 = made.length; await assert.rejects(mod.loadAssets(mod.ASSETS, { fetchFn: async u => (String(u).includes('warm') ? { ok: false, status: 404 } : ok(u)), decode: async () => { const x = bitmap(1, 1); made.push(x); return x; } }), /warm\.jpg did not load \(404\)/);
  assert.ok(made.slice(m0).length === 4 && made.slice(m0).every(b => b.closed), 'the four decoded closed');
});

test('resize: a target that fails keeps the old ones and throws; the next frame that can draws at the new size', async () => {
  const { f, sc } = await ready({ renderScale: 1 });
  sc.frame({ t: 9, beats: 18 }); assert.deepEqual(sc.qa.view.render, [160, 90]);
  const before = f.live.size; f.buf.w = 320; f.buf.h = 180;
  for (const k of [1, 8, 10]) { f.failAt(k); assert.throws(() => sc.frame({ t: 9.1, beats: 18.2 }), /incomplete/); assert.equal(f.live.size, before, `check ${k}: what it made is freed`); }
  sc.frame({ t: 9.2, beats: 18.4 }); assert.deepEqual(sc.qa.view.render, [320, 180]); assert.equal(f.live.size, before);
  sc.dispose(); assert.equal(f.live.size, 0);
});

// the music: loud, a breakdown, the drop (as 52's track test, at 60 frames a second, 120 bpm)
function play(sc, t0, secs, e, extra = {}) { let t = t0; const out = []; for (const end = t0 + secs; t < end - 1e-9;) { t += 1 / 60; sc.frame({ t, beats: t * 2, energy: e, ...extra }); out.push({ t, ...sc.qa.metrics }); } return { t, out }; }
const LOUD = { level: .7, bands: { sub: .8, kick: .8 } }, BREAK = { level: .45, bands: { sub: .05, kick: .05 } };
test('the glitch on the drop: once on the drop\'s rise, gone within 0.8 s; the street\'s power down in the breakdown; the rain hangs', async () => {
  const { f, sc, t: t0 } = await ready();
  let r = play(sc, t0, 64, LOUD); assert.equal(sc.qa.metrics.glitches, 0, 'no drop yet: no glitch');
  r = play(sc, r.t, 16, BREAK); const brk = r.out.at(-1);
  assert.ok(brk.hangOn && brk.hang > .95, 'the breakdown'); assert.equal(brk.glitches, 0);
  const want = M.lightsWant(brk.t * 2, 1); brk.lights.forEach((x, i) => assert.ok(Math.abs(x - want[i]) < .03, `light ${i} cut to ${(x / M.lightsWant(brk.t * 2, 0)[i]).toFixed(2)}`));
  const fall0 = brk.rainFall; r = play(sc, r.t, 1, BREAK); assert.ok(r.out.at(-1).rainFall - fall0 < .2, `the rain hangs (${(r.out.at(-1).rainFall - fall0).toFixed(3)} a second, 10 when it falls)`);
  r = play(sc, r.t, 12, LOUD);
  const on = r.out.filter(o => o.glitchNow > 0); assert.equal(r.out.at(-1).glitches, 1, 'one glitch'); assert.ok(r.out.at(-1).storms === 1 && r.out.some(o => o.stormOn));
  const len = on.at(-1).t - on[0].t; assert.ok(len < .8 && len > .7, `it lasts under 0.8 s (${len.toFixed(3)})`);
  assert.ok(Math.abs(on[0].glitchNow - .8) < 1e-9, 'at 0.8 at its start (the knob\'s middle)');
  assert.ok(r.out.filter(o => o.stormOn).length > 400, 'the whirl goes on after it'); assert.ok(on.every((o, i) => !i || o.glitchNow <= on[i - 1].glitchNow), 'it only falls');
  sc.dispose(); assert.equal(f.live.size, 0);
});

test('the glitch button: the drop\'s own curve, no whirl; the whirl button: no glitch; a press restarts it; a jump leaves none', async () => {
  const { f, sc, t: t0 } = await ready();
  let t = t0; const fr = (o = {}) => { t += 1 / 60; sc.frame({ t, beats: t * 2, energy: { level: .5 }, ...o }); return sc.qa.metrics; };
  fr(); assert.equal(sc.trigger('whirl'), true); for (let i = 0; i < 60; i++) fr();
  assert.ok(sc.qa.metrics.storm > .5 && sc.qa.metrics.glitches === 0 && sc.qa.metrics.glitchNow === 0, 'the whirl button: the whirl, no glitch');
  for (let i = 0; i < 400; i++) fr();
  const storm0 = sc.qa.metrics.storm; assert.equal(sc.trigger('glitchNow'), true); const at = t + 1 / 60, seen = [];
  for (let i = 0; i < 60; i++) { const m = fr(); seen.push([t, m.glitchNow]); }
  for (const [tt, g] of seen) assert.ok(Math.abs(g - M.glitchOf(tt, at, 1)) < 1e-9, `at ${(tt - at).toFixed(3)} s: ${g}, the drop's curve ${M.glitchOf(tt, at, 1)}`);
  assert.ok(seen.filter(s => s[1] > 0).length >= 47 && seen.filter(s => s[1] > 0).length <= 48, '0.8 s of it'); assert.equal(sc.qa.metrics.gust, false, 'no whirl from it'); assert.ok(sc.qa.metrics.storm < storm0, 'the whirl only dies away');
  sc.trigger('glitchNow'); fr(); for (let i = 0; i < 20; i++) fr(); sc.trigger('glitchNow'); const m = fr(); assert.ok(Math.abs(m.glitchNow - .8) < 1e-9, 'a press within it starts it again'); assert.equal(m.glitches, 3);
  fr({ controls: { glitch: 0 } }); sc.trigger('glitchNow'); assert.equal(fr({ controls: { glitch: 0 } }).glitchNow, 0, 'glitch knob 0: nothing');
  sc.trigger('glitchNow'); fr(); assert.ok(sc.qa.metrics.glitchNow > 0); sc.frame({ t: t + 1 / 60, beats: t * 2 + 40, energy: { level: .5 } }); t += 1 / 60;
  assert.equal(sc.qa.metrics.jumps, 1); assert.equal(sc.qa.metrics.glitchNow, 0, 'a clock jump: no glitch left');
  assert.equal(sc.press(9), false, 'no fourth button');
  sc.dispose(); assert.equal(f.live.size, 0);
});

test('a kick lights the next sign; beat 0 lights none and pushes no ring; the puff button and a click puff', async () => {
  const { f, sc, t: t0 } = await ready();
  let t = t0; const fr = (o = {}) => { t += 1 / 60; sc.frame({ t, beats: t * 2, energy: { level: .5, bands: { sub: .5, kick: .5 } }, ...o }); return sc.qa.metrics; };
  const s = []; for (let i = 0; i < 5; i++) { s.push(fr({ kicks: [0] }).sign); fr(); }
  assert.deepEqual(s.slice(1).map((x, i) => (x - s[i] + 4) % 4), [1, 1, 1, 1], 'the next sign each kick');
  sc.trigger('puff'); assert.ok(fr().rings >= 1);
  for (let i = 0; i < 120; i++) fr();   // the rings so far age out (1.8 s)
  const k0 = sc.qa.metrics.kicks; for (let i = 0; i < 6; i++) fr({ kicks: [0], controls: { beatGain: 0 } });
  assert.ok(sc.qa.metrics.kicks >= k0 + 6, 'counted'); assert.equal(sc.qa.metrics.rings, 0, 'beat 0: no ring');  // (the sign it moves to is lit by signK(beat 0) = 0: the maths' test)
  assert.equal(sc.gesture('wind', { phase: 'start', id: 1, x: .3, y: .6, t }), true); sc.gesture('wind', { phase: 'end', id: 1, x: .3, y: .6, t: t + .1 }); fr(); assert.equal(sc.qa.metrics.gestures.puffs, 1, 'a click: a puff');
  sc.reset(); assert.equal(fr().glitches, 0); assert.deepEqual(sc.qa.metrics.lights.map(x => x > .5), [true, true, true]);
  sc.dispose(); assert.equal(f.live.size, 0);
});

test('?dropDemo=1: the breakdown and the drop without music, its glitch once each 16 bars', async () => {
  const { f, sc, t: t0 } = await ready({ dropDemo: true });
  let t = t0; const out = []; const start = Math.ceil(t * 2 / 64) * 64 / 2;   // from a cycle's start
  for (; t < start; t += 1 / 60) sc.frame({ t, beats: t * 2, energy: { level: .5 } });
  const g0 = sc.qa.metrics.glitches;
  for (let i = 0; i < 60 * 30; i++) { t += 1 / 60; sc.frame({ t, beats: t * 2, energy: { level: .5 } }); out.push({ s: t - start, ...sc.qa.metrics }); }
  assert.equal(sc.qa.metrics.glitches - g0, 1, 'one in 30 s (a cycle is 16 bars, 32 s at 120 bpm)'); assert.equal(sc.qa.view.dropDemo, true);
  const first = out.find(o => o.glitchNow > 0); assert.ok(Math.abs(first.s - 8) < .05, `the glitch at bar 4 (${first.s.toFixed(2)} s)`);
  assert.ok(out.find(o => Math.abs(o.s - 7.5) < .01).hang > .9, 'still air before it'); assert.ok(out.find(o => Math.abs(o.s - 10) < .01).storm > .9, 'the whirl after it');
  assert.ok(out.find(o => Math.abs(o.s - 7.5) < .01).hangOn && out.find(o => Math.abs(o.s - 10) < .01).stormOn, 'and __qa (and the HUD) show the demo\'s sections');
  sc.dispose(); assert.equal(f.live.size, 0);
});

test('qa/experiments for 53 passes the runner\'s own validate; no testSet (the user, 27 Dec)', () => {
  const dir = path.join(REPO, 'qa/experiments'), mine = fs.readdirSync(dir).filter(n => /^\d+\.json$/.test(n)).map(n => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'))).filter(j => j.id === '53-cyber-leaves');
  assert.equal(mine.length, 1, 'one experiment file');
  const raw = mine[0]; assert.deepEqual(validate(raw).errors, []); assert.equal(raw.testSet, undefined, 'no testSet until the user says');
  for (const k of raw.knobs) for (const e of [0, 1]) assert.ok(raw.variants.some(v => v.params[k] === e), `${k} at ${e}`);
});
