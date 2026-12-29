// 43 · Shape Shifter Three: what node can check. The sequencer (lands on beats, at most one hole more or fewer, the knobs
// and buttons), the camera (never inside the shape, never a sudden turn), and the module's declarations for the host.
// three.js itself runs against a stand-in context (no pixels): every render target checked, dispose frees everything.
// What it draws compiles only in a browser: the box's run and the user's eye.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../../../experiments/43-shape-shifter-three-math.mjs';
import * as S from '../../../experiments/43-shape-shifter-three.mjs';
import * as S35 from '../../../experiments/35-strawberry-cake.mjs';
import { checkAdapter } from '../../../experiments/scene-host.js';
import { checkControls, suggested, createButtons } from '../../../experiments/host/map.js';

const byName = Object.fromEntries(M.SHAPES.map(s => [s.name.trim(), s]));
function play(beats, ctl = {}, { seed = 1, at = () => {}, from = 0, s = M.createStepper() } = {}) {
  if (!from) s.reset(seed);
  const out = [];
  for (let i = 0; i < beats * 30; i++) { const b = from + i / 30; at(s, b); out.push({ b, ...s.step({ t: b / 2, beats: b, controls: { beatGain: 1, ...ctl } }) }); }
  return { s, out };
}
const landings = out => out.filter((f, i) => i && f.metrics.shape !== out[i - 1].metrics.shape);

test('43 sequence: every shape lands on a beat of the pace, changes at most one hole, and comes again the same from the same seed', () => {
  for (const [pace, P] of [[0.5, 8], [0.75, 4], [1, 2]]) {
    const { out } = play(400, { pace, camera: 0 }), L = landings(out);
    assert.ok(L.length > 400 / P * 0.9, `pace ${P}: ${L.length} shapes`);
    for (const f of L) assert.ok((f.b + 1e-6) % P < 0.05, `pace ${P}: landed at ${f.b}`);
    let g = 0; for (const f of L) { const h = byName[f.metrics.shape].genus; assert.ok(Math.abs(h - g) <= 1); g = h; }
    assert.ok(new Set(L.map(f => f.metrics.shape)).size > 20, 'most of the shapes come round');
  }
  const names = seed => landings(play(200, {}, { seed }).out).map(f => f.metrics.shape);
  assert.deepEqual(names(5), names(5)); assert.notDeepEqual(names(5), names(6));
});
test('43 knobs and buttons: most holes, hold, next shape, next texture', () => {
  assert.ok(landings(play(200, { holes: 0 }).out).every(f => f.metrics.genus === 0));
  const held = play(100, {}, { at: s => s.setHold(true) }); assert.equal(landings(held.out).length, 0);
  held.s.press(1); const next = play(4, {}, { s: held.s, from: 100 }); assert.equal(landings(next.out).length, 1, 'next shape works while held');
  const skin = next.out.at(-1).metrics.skin; held.s.press(2); assert.notEqual(play(1, {}, { s: held.s, from: 104 }).out.at(-1).metrics.skin, skin);
  for (const n of [4, 5]) assert.equal(held.s.press(n), false, 'hold is a switch, not a press');
  held.s.reset(1, { keep: true }); assert.equal(held.s.hold, true, 'the Play button keeps the switch');
  held.s.reset(1); assert.equal(held.s.hold, false, 'an init starts clean'); assert.equal(play(1, {}, { s: held.s }).out.at(-1).metrics.skin, 'kintsugi');
});
test('43 hold switch: the host tells it on or off and its light stays right', () => {
  const told = [], scene = { setHold: v => told.push(v), press: () => assert.fail('never a press') };
  const list = [{ name: 'hold', label: 'hold shape', kind: 'switch', control: 'button4', button: 4 }];
  const B = createButtons({ resolved: { list }, mod: S, adapter: S.HOST, ctl: { pressTrigger: () => assert.fail('never a trigger'), releaseTrigger() {} }, scene });
  for (const on of [true, false, true]) { B.message({ type: 'button', slot: 'A', n: 4, down: true }); B.message({ type: 'button', slot: 'A', n: 4, down: false }); assert.equal(B.view()[0].value, on); }
  assert.deepEqual(told, [true, false, true]); assert.equal(S.TRIGGERS.find(t => t.name === 'hold').key, 'V', 'its key is back (#575): the host flips it');
});
test('43 camera: flies through holes, never inside the shape, never a sudden turn; a seek starts clean', () => {
  const { s, out } = play(600, { camera: 1 });
  assert.ok(out.at(-1).metrics.dives >= 5, `${out.at(-1).metrics.dives} dives`);
  let worst = 0;
  for (let i = 1; i < out.length; i++) {
    assert.ok(out[i].cam.clear > 0.05, `clear of the skin at ${out[i].b}`);
    const a = out[i].cam.look, b = out[i - 1].cam.look; worst = Math.max(worst, Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180 / Math.PI * 60);
  }
  // the look never turns faster than TURN_MAX (90 deg/s; it was up to 321 after a hole, #574's rise gate)
  assert.ok(worst <= M.TURN_MAX * 180 / Math.PI + 0.5, `${worst.toFixed(1)} degrees a second`); assert.ok(worst > 60, 'the fly-through still turns');
  const after = play(20, {}, { s, from: 5000 }).out; assert.ok(after.every(f => [...f.cam.eye, ...f.cam.look, f.S.reach].every(Number.isFinite)));
});
test('43 no beat: the music\'s own kicks move it; silence is still', () => {
  const s = M.createStepper(); let m;
  for (let i = 0; i < 600; i++) m = s.step({ t: i / 60, beats: i / 30, kicks: [], beatWeight: 0, energy: { kick: i % 30 < 4 ? 0.9 : 0, level: 0.5 } }).metrics;
  assert.ok(m.kicksFromEnergy >= 15, `${m.kicksFromEnergy}`);
  // silence: 40 beats, five shapes; they still change on the clock, but nothing kicks and no landing wobbles
  const q = M.createStepper(); let worst = 0;
  for (let i = 0; i < 1200; i++) { m = q.step({ t: i / 60, beats: i / 30, kicks: [], beatWeight: 0, energy: { kick: 0, level: 0 } }).metrics; worst = Math.max(worst, Math.abs(m.sq)); }
  assert.equal(m.kicks, 0); assert.ok(m.morphs >= 4, `${m.morphs} morphs`); assert.equal(worst, 0);
  const l = M.createStepper(); worst = 0;
  for (let i = 0; i < 260; i++) worst = Math.max(worst, Math.abs(l.step({ t: i / 60, beats: i / 30, kicks: [], beatWeight: 1 }).metrics.sq));
  assert.ok(worst > 0.02, `with the beat a landing does push (${worst})`);
});
test('43 declarations: the host takes them; everything fits on the slot; seeded, nothing fetched', () => {
  assert.equal(checkAdapter(S.HOST), null); assert.equal(checkControls(S.CONTROLS), null);
  const L = suggested(S.CONTROLS); assert.equal(L.fader2, 'beat'); assert.equal(L.fader3, 'holes'); assert.equal(L.knob1, 'pace'); assert.equal(L.knob6, 'camera'); assert.equal(L.button4, 'hold');
  for (const f of ['43-shape-shifter-three.mjs', '43-shape-shifter-three-math.mjs']) {
    const src = fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
    assert.ok(!/Math\.random\(|Date\.now\(|fetch\(|https?:\/\/|setAnimationLoop|requestAnimationFrame/.test(src), f);
  }
});

// ---------------------------------------------------------------- three.js in node, against the stand-in
// 42's stand-in WebGL2 context (cake42.test.mjs), good enough for three's WebGLRenderer: it answers the parameters three asks for, has only
// the float extensions, and counts every object made and deleted. Own properties win over the stand-in's methods, as
// on a real context instance (the scene's tracker shadows create*/delete* there). With incomplete({ format, w, h, kind:
// '2d' | 'array' | 'rb' }), a framebuffer's status comes from what is attached to it (made: every allocation, in order),
// so a check can fail by format or kind whatever order the scene checks in; without it, fbStatus by call number.
function fakeGL(size = [960, 540], { fbStatus = () => 36053, neverCompiles = false, incomplete = null, linkFails = false } = {}) {
  const live = new Set(), calls = {}, made = [];
  let unit = 0, fb = null, rb = null;
  const bound = new Map(), fmt = new Map(), att = new Map();
  const C = k => (ids[k] ??= 20000 + n++);
  const store = (o, f) => { if (o) { fmt.set(o, f); made.push(f); } };
  const kindOf = t => (t === C('TEXTURE_2D_ARRAY') || t === C('TEXTURE_3D') ? 'array' : '2d');
  const tex = (t, l, f, w, h) => { if (l === 0) store(bound.get(`${unit}:${t}`), { format: f, w, h, kind: kindOf(t) }); };
  const attach = (a, o) => { if (!fb) return; if (!att.has(fb)) att.set(fb, new Map()); att.get(fb).set(a, o); };
  const track = {
    activeTexture: u => { unit = u; }, bindTexture: (t, o) => { bound.set(`${unit}:${t}`, o); }, bindRenderbuffer: (t, o) => { rb = o; },
    texImage2D: tex, texImage3D: tex, texStorage2D: (t, l, f, w, h) => tex(t, 0, f, w, h), texStorage3D: (t, l, f, w, h) => tex(t, 0, f, w, h),
    renderbufferStorage: (t, f, w, h) => store(rb, { format: f, w, h, kind: 'rb' }), renderbufferStorageMultisample: (t, s, f, w, h) => store(rb, { format: f, w, h, kind: 'rb' }),
    framebufferTexture2D: (t, a, tt, o) => attach(a, o), framebufferTextureLayer: (t, a, o) => attach(a, o), framebufferRenderbuffer: (t, a, rt, o) => attach(a, o),
  };
  const status = () => { const m = fb && att.get(fb); if (!m || !m.size) return 36055; return [...m.values()].some(o => fmt.has(o) && incomplete(fmt.get(o))) ? 36054 : 36053; };
  const canvas = { width: size[0], height: size[1], style: {}, addEventListener() {}, removeEventListener() {} };
  const P = { VERSION: 'WebGL 2.0 (stand-in)', SHADING_LANGUAGE_VERSION: 'WebGL GLSL ES 3.00', MAX_TEXTURE_IMAGE_UNITS: 16, MAX_VERTEX_TEXTURE_IMAGE_UNITS: 16,
    MAX_TEXTURE_SIZE: 8192, MAX_CUBE_MAP_TEXTURE_SIZE: 8192, MAX_VERTEX_ATTRIBS: 16, MAX_VERTEX_UNIFORM_VECTORS: 1024, MAX_VARYING_VECTORS: 30,
    MAX_FRAGMENT_UNIFORM_VECTORS: 1024, MAX_SAMPLES: 4, MAX_COMBINED_TEXTURE_IMAGE_UNITS: 32, SCISSOR_BOX: [0, 0, ...size], VIEWPORT: [0, 0, ...size],
    MAX_3D_TEXTURE_SIZE: 2048, MAX_ARRAY_TEXTURE_LAYERS: 2048 };
  const ids = { FRAMEBUFFER_COMPLETE: 36053, COMPILE_STATUS: 35713, LINK_STATUS: 35714, ACTIVE_UNIFORMS: 35718, TEXTURE0: 33984 };
  let n = 1, fbCalls = 0;
  const gl = new Proxy({}, {
    get(T, k) {
      if (Object.prototype.hasOwnProperty.call(T, k)) return T[k];
      if (typeof k !== 'string') return undefined;
      if (k === 'canvas') return canvas;
      if (k === 'drawingBufferWidth') return canvas.width;
      if (k === 'drawingBufferHeight') return canvas.height;
      if (/^[A-Z0-9_]+$/.test(k)) return C(k);
      if (k in track) return track[k];
      if (k.startsWith('create')) return () => {
        const o = { kind: k.slice(6) }; live.add(o); return o;
      };
      if (k.startsWith('delete')) return o => { if (o) live.delete(o); };
      if (k === 'getParameter') return p => { const name = Object.keys(ids).find(x => ids[x] === p); return name in P ? P[name] : 0; };
      if (k === 'getContextAttributes') return () => ({ alpha: false, antialias: false, depth: true, stencil: false, premultipliedAlpha: true });
      if (k === 'getShaderPrecisionFormat') return () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
      if (k === 'getSupportedExtensions') return () => ['EXT_color_buffer_float'];
      if (k === 'getExtension') return name => (['EXT_color_buffer_float', 'OES_texture_float_linear', 'EXT_color_buffer_half_float'].includes(name) ? {}
        : neverCompiles && name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 37297 } : null);
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return (o, p) => (p === ids.ACTIVE_UNIFORMS || p === ids.ACTIVE_ATTRIBUTES ? 0 : p === 37297 ? !neverCompiles : linkFails && p === ids.LINK_STATUS ? false : true);
      if (k === 'checkFramebufferStatus') return () => (incomplete ? status() : fbStatus(fbCalls++));
      if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return () => '';
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k === 'getActiveUniform' || k === 'getActiveAttrib') return () => null;
      if (k === 'bindFramebuffer') return (_, f) => { if (f !== null && !live.has(f)) throw new TypeError('bindFramebuffer: not a framebuffer of this context'); fb = f; };
      return () => { calls[k] = (calls[k] || 0) + 1; };
    },
  });
  return { gl, live, calls, canvas, made, F16: C('RGBA16F') };
}
// three prints one line in node (no KHR_parallel_shader_compile on the stand-in); keep the test output quiet
const quiet = async f => { const w = console.warn, l = console.log; console.warn = () => {}; console.log = () => {}; try { return await f(); } finally { console.warn = w; console.log = l; } };
const tick = () => new Promise(r => setTimeout(r, 15));
const opts = { width: 960, height: 540, seed: 1 };
const draw = (sc, n, t0 = 0) => { for (let i = 0; i < n; i++) sc.frame({ t: t0 + i / 60, beats: t0 * 2 + i / 30, now: 0, controls: { beatGain: 1 } }); return sc.qa.metrics; };
const start = (sc, gl) => quiet(async () => { sc.init(gl, opts); for (let i = 0; i < 40 && !sc.qa.compiled; i++) await tick(); });
const clean = (F, what) => {
  assert.equal(F.live.size, 0, `${what}: left ${[...F.live].map(o => o.kind).join(', ')}`);
  assert.ok(!Object.prototype.hasOwnProperty.call(F.gl, 'createTexture'), `${what}: the context's own methods are back`);
};
test('43 scene: runs on the given context, a new init starts clean, dispose frees every GL object, a raw scene runs after it', async () => {
  const F = fakeGL(), sc = S.createScene(); await start(sc, F.gl);
  assert.ok(sc.qa.compiled); assert.deepEqual(sc.qa.view?.render ?? (draw(sc, 1), sc.qa.view.render), [480, 270], 'half scale by default');
  const d0 = F.calls.drawElements; draw(sc, 600); assert.ok(F.calls.drawElements > d0 + 600); assert.equal(sc.qa.view.floatTargets, true);
  sc.setHold(true); sc.press(2); let m = draw(sc, 2, 11); assert.equal(m.hold, true); assert.equal(m.skin, 'knit');
  sc.reset(); m = draw(sc, 2, 12); assert.equal(m.hold, true, 'Play keeps the hold'); assert.equal(m.skin, 'knit');
  sc.dispose(); clean(F, 'after dispose');
  await start(sc, F.gl); m = draw(sc, 2); assert.equal(m.hold, false); assert.equal(m.skin, 'kintsugi'); assert.equal(m.shape, 'sphere');
  sc.dispose(); sc.dispose(); clean(F, 'the second time');
  const b = S35.createScene(); b.init(F.gl, opts); b.dispose(); assert.equal(F.live.size, 0);
});
test('43 render targets: the tiles, the picture and the glow are each checked; half-float falls back to 8 bits, 8 bits failing is loud and clean', async () => {
  // how many checks a good init makes, then each of them failing once
  let n = 0; const G = fakeGL([960, 540], { fbStatus: i => { n = i + 1; return 36053; } }), g = S.createScene(); await start(g, G.gl); g.dispose();
  assert.ok(n >= 8, `${n} checks`);
  let fell = 0;
  for (let bad = 0; bad < n; bad++) {
    const F = fakeGL([960, 540], { fbStatus: i => (i === bad ? 36054 : 36053) }), sc = S.createScene();
    await start(sc, F.gl); draw(sc, 2); if (!sc.qa.view.floatTargets || !sc.qa.view.floatTiles) fell++;
    assert.deepEqual(sc.qa.view.render, [480, 270]); sc.dispose(); clean(F, `check ${bad} failed`);
  }
  assert.equal(fell, 8, 'the tiles, the picture\'s two framebuffers and the five glow levels fall back to 8 bits; the reflections are left out instead');
  // from any check on, nothing is complete: init throws and leaves the context clean. The first 8 checks are the picture's
  // two framebuffers, the five glow levels and the tiles (the targets come first); the reflections' come last, and they
  // failing only drops the reflections (counted above)
  assert.ok(n > 8, `${n} checks`);
  for (let from = 0; from < 8; from++) {
    const F = fakeGL([960, 540], { fbStatus: i => (i >= from ? 36054 : 36053) }), sc = S.createScene();
    await quiet(() => assert.throws(() => sc.init(F.gl, opts), /8-bit .* incomplete/, `from check ${from}`)); clean(F, `nothing complete from ${from}`);
  }
});
test('43 compile in flight: a dispose makes the answer stale', async () => {
  const F = fakeGL(), sc = S.createScene();
  await quiet(async () => { sc.init(F.gl, opts); sc.dispose(); for (let i = 0; i < 10; i++) await tick(); });
  assert.equal(sc.qa.compiled, false); clean(F, 'disposed in flight');
});
test('43 render targets: the targets settle half-float or 8 bits first, then the texture array is made in that type; the array falls back by itself', async () => {
  // no half-float colour target works on this GPU: the targets fall back, and the array is made 8-bit from the start
  const a = fakeGL([960, 540], { incomplete: f => f.format === a.F16 && f.kind !== 'rb' }), sa = S.createScene(); await start(sa, a.gl); draw(sa, 1);
  assert.equal(sa.qa.view.floatTargets, false); assert.equal(sa.qa.view.floatTiles, false);
  assert.ok(!a.made.some(f => f.kind === 'array' && f.format === a.F16), 'no half-float texture array made before the targets decided');
  sa.dispose(); clean(a, 'after the fallback');
  // only the half-float texture array is incomplete: it falls back to 8 bits, the targets stay half-float
  const b = fakeGL([960, 540], { incomplete: f => f.format === b.F16 && f.kind === 'array' }), sb = S.createScene(); await start(sb, b.gl); draw(sb, 1);
  assert.equal(sb.qa.view.floatTargets, true, 'the targets keep half-float'); assert.equal(sb.qa.view.floatTiles, false, 'the array fell back');
  sb.dispose(); clean(b, 'after the array fallback');
  // no texture array at all: init throws, the context is clean
  const c = fakeGL([960, 540], { incomplete: f => f.kind === 'array' }), sc = S.createScene();
  await quiet(() => assert.throws(() => sc.init(c.gl, opts), /8-bit texture target is incomplete/)); clean(c, 'after the failed array');
});
test('43 a program that does not link: every frame throws until a new init, so panic.js sees errors in a row', async () => {
  const F = fakeGL([960, 540], { linkFails: true }), sc = S.createScene();
  await quiet(async () => { sc.init(F.gl, opts); for (let i = 0; i < 10; i++) await tick(); });
  for (let i = 0; i < 3; i++) assert.throws(() => draw(sc, 1), /shader/, `frame ${i + 1} throws`);
  sc.dispose(); clean(F, 'after the failed link');
  const G = fakeGL(), again = S.createScene(); await start(again, G.gl); assert.doesNotThrow(() => draw(again, 2), 'a new init on a good context draws'); again.dispose();
});
test('43 the small things: no intensity or opacity the host never sends, a HUD before frame 1, one trigger envelope per trigger', async () => {
  assert.equal(S.intensityOf, undefined); assert.ok(!S.MACROS.some(m => m.name === 'intensity'));
  const src = fs.readFileSync(new URL('../../../experiments/43-shape-shifter-three.mjs', import.meta.url), 'utf8');
  assert.ok(!/ctl\.(intensity|opacity)/.test(src), 'reads neither ctl.intensity nor ctl.opacity');
  assert.equal(S.HOST.hud({}, null), ''); assert.equal(S.HOST.hud(undefined, undefined), '');
  const F = fakeGL(), sc = S.createScene(); await start(sc, F.gl);
  assert.equal(sc.qa.triggerEnv.length, S.TRIGGERS.length);
  draw(sc, 1); assert.match(S.HOST.hud(sc.qa.metrics, sc.qa.view), /sphere .* porcelain/);
  sc.dispose();
});
test('43 programs: all made before the first picture; none is made later, in any frame (a stall on a real GPU)', async () => {
  const F = fakeGL(), sc = S.createScene(); await start(sc, F.gl); const n = F.calls.linkProgram;
  assert.ok(n > 5); draw(sc, 600); assert.equal(F.calls.linkProgram, n); sc.dispose(); clean(F, 'after dispose');
});

test('43 fly-through for the rise gate: roomy holes only, never during a texture dissolve, the look turns at most TURN_MAX (#574 qa)', () => {
  const s = M.createStepper(); s.reset(1); let F, was = -1, starts = 0, minClear = 9;
  for (let i = 0; i < 600 * 30; i++) { const b = i / 30; F = s.step({ t: b / 2, beats: b, controls: { beatGain: 1, camera: 1 } });
    if (F.cam.dive >= 0 && was < 0) { starts++; assert.ok(F.skin[0] === F.skin[1] || F.skin[2] >= 1, `a dive starts during a dissolve at ${b}`); }
    if (F.cam.dive >= 0) minClear = Math.min(minClear, F.cam.clear); was = F.cam.dive; }
  assert.ok(starts >= 4, `${starts} dives`);
  // a hole with 0.25 of room keeps the camera 0.2 from the skin (with 0.15 it came within 0.07 and the wall swept the lens)
  assert.ok(minClear >= 0.2, `closest pass ${minClear.toFixed(3)}`);
  assert.equal(M.HOLE_ROOM, 0.25); assert.equal(Math.round(M.TURN_MAX * 180 / Math.PI), 90); assert.equal(M.SKIN_BEATS, 4);  // the dissolve takes 4 beats (was 2)
});

// #701: a fly-through asked for on a shape whose holes are all too small to dive through held that shape for good: the
// sequencer waited for a dive the camera would never start (seed 1, a press at beat 80: 10 morphs in 256 beats, not 29)
const run701 = (pressAt, ctl = {}) => { const s = M.createStepper(); s.reset(1); let F, firstDive = null, pressShape = null, pressNext = null; const shapes = [];
  for (let i = 0; i < 256 * 30; i++) { const b = i / 30;
    if (pressAt === b) { pressShape = F.metrics.shape; pressNext = F.metrics.next; s.press(3); }
    F = s.step({ t: b / 2, beats: b, controls: { beatGain: 1, camera: 1, ...ctl } });
    if (shapes.at(-1) !== F.metrics.shape) shapes.push(F.metrics.shape);
    if (pressAt !== null && b >= pressAt && firstDive === null && F.metrics.diving) firstDive = b; }
  return { m: F.metrics, shapes, firstDive, pressShape, pressNext }; };
test('43 fly-through press on a shape with no roomy hole: the morphs go on (#701)', () => {
  const free = run701(null);
  for (const at of [80, 96, 120]) {
    const { m, shapes } = run701(at);
    assert.ok(m.morphs >= free.m.morphs - 2, `press at ${at}: ${m.morphs} morphs in 256 beats (${free.m.morphs} with no press)`);
    assert.ok(new Set(shapes).size > 8, `press at ${at}: ${new Set(shapes).size} shapes`);
  }
});
test('43 fly-through press: it flies through, also from a tight shape and from the trefoils (#701 review 1)', () => {
  // at camera 0 the camera never flies through by itself, so every dive is the press's
  assert.equal(run701(null, { camera: 0 }).m.dives, 0);
  const fly = M.FLY_THROUGH, tre = n => byName[n].variant === 1;
  assert.ok(['bagel', 'urn', 'trefoil'].every(n => !fly.has(n)) && ['key ring', 'glasses'].every(n => fly.has(n)));
  // at rest on a trefoil (9), the bagel (81), the amphora (89), and the glasses (105, one it can fly through)
  const want = { 9: 'trefoil', 81: 'bagel', 89: 'amphora', 105: 'glasses' };
  for (const at of [9, 81, 89, 105]) {
    const r = run701(at, { camera: 0 });
    assert.equal(r.m.dives, 1, `press at ${at} on ${r.pressShape}: ${r.m.dives} dives`);
    assert.ok(r.firstDive - at < 40, `press at ${at} on ${r.pressShape}: the dive starts at ${r.firstDive}`);
    assert.ok(r.m.morphs >= run701(null, { camera: 0 }).m.morphs - 2, `press at ${at}: ${r.m.morphs} morphs`);
    assert.equal(r.pressShape, want[at]); assert.equal(r.pressNext, null);
    if (at === 9) assert.ok(r.shapes.some(n => !tre(n) && byName[n].genus > 0), 'out of the trefoils');
  }
  // from a trefoil with two or three holes it steps straight down, a hole a shape, then to one it can fly through (review 2)
  for (const at of [17, 25]) {
    const r = run701(at, { camera: 0 }), i = r.shapes.indexOf(r.pressShape), j = r.shapes.findIndex((n, k) => k > i && fly.has(n));
    const path = r.shapes.slice(i, j + 1), g = path.map(n => byName[n].genus);
    assert.ok(g[0] >= 2 && tre(path[0]), `beat ${at}: ${path[0]}`);
    assert.ok(g.slice(0, -1).every((x, k) => k === 0 || x === g[k - 1] - 1) && g.at(-2) === 0, `beat ${at}: ${path.join(' > ')}`);
  }
  // every trefoil the seeds bring, pressed on: out of the trefoils and through a hole, at camera 0
  let pressed = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const s = M.createStepper(); s.reset(seed); let F, at = null;
    for (let i = 0; i < 200 * 30; i++) { const b = i / 30; F = s.step({ t: b / 2, beats: b, controls: { beatGain: 1, camera: 0 } });
      if (at === null && !F.metrics.next && tre(F.metrics.shape)) { at = b; s.press(3); } }
    if (at !== null) { pressed++; assert.ok(F.metrics.dives >= 1, `seed ${seed}: a press at ${at.toFixed(2)} on a trefoil, ${F.metrics.dives} dives`); }
  }
  assert.ok(pressed >= 3, `${pressed} seeds with a trefoil`);
});
test('43 fly-through press with no hole allowed (holes 0): it brings the next shape at once, as before, and holds nothing (#701)', () => {
  const flat = run701(80, { holes: 0 }), none = run701(null, { holes: 0 });
  assert.equal(flat.m.dives, 0); assert.ok(flat.m.morphs >= none.m.morphs, `${flat.m.morphs} morphs (${none.m.morphs} with no press)`);
  assert.ok(flat.shapes.every(n => byName[n].genus === 0));
});

// The user, 25 Dec: "the shape suddenly jumps left or right", on a track with dense, syncopated percussion. The clock
// jumps there (the tracker's or the shared clock's phase fixes of a quarter beat or more); the camera took a jump as play
// and a backward one as a seek that snapped the look and the morph. The clock below jumps the way those fixes do
const onScreen = M.onScreen;
test('43 clock jumps: the shape stays where it is on screen, the eye and the morph go on smoothly (the user, 25 Dec)', () => {
  const JUMPS = [[20, 0.3], [24, -0.3], [28, 0.5], [32, -0.5], [36, 1], [40, 2], [44, -1], [48, 40], [52, -60]];
  for (const hz of [60, 120]) for (const camera of [0.5, 1]) for (const seed of [1, 2, 3]) {
    const s = M.createStepper(); s.reset(seed);
    let b = 0, prev = null, worstScreen = 0, worstEye = 0, worstQ = 0, ev = JUMPS.slice();
    for (let i = 0; i < 60 * hz; i++) {
      const t = i / hz; while (ev.length && ev[0][0] <= t) b += ev.shift()[1];
      const bpm = t > 56 ? 240 : 120; b += bpm / 60 / hz;   // and an octave flip at 56 s
      const F = s.step({ t, beats: b, controls: { beatGain: 1, camera }, kicks: [], beatWeight: 1 }), p = onScreen(F);
      if (prev) {
        const inF = q => q.z > 0.3 && Math.abs(q.x) < 0.6 && Math.abs(q.y) < 0.6;
        if (inF(p) && inF(prev.p) && F.cam.dive < 0 && prev.F.cam.dive < 0) worstScreen = Math.max(worstScreen, Math.hypot(p.x - prev.p.x, p.y - prev.p.y));
        if (t <= 56) worstEye = Math.max(worstEye, Math.hypot(...F.cam.eye.map((v, k) => v - prev.F.cam.eye[k])));   // at 240 bpm it goes round faster, as it should
        if (F.metrics.next && F.metrics.next === prev.F.metrics.next) worstQ = Math.max(worstQ, Math.abs(F.metrics.q - prev.F.metrics.q));
      }
      prev = { p, F };
    }
    const at = `${hz} Hz, camera ${camera}, seed ${seed}`;
    // a steady clock: at most 0.5 % of the frame a frame at 60 Hz; before the fix a jump moved it 5 to 34 %
    assert.ok(worstScreen < 0.04, `${at}: the shape moved ${(worstScreen * 100).toFixed(1)} % of the frame in one frame`);
    assert.ok(worstEye < 0.1 * 60 / hz, `${at}: the eye stepped ${worstEye.toFixed(3)} in one frame (a steady clock: 0.09 at 60 Hz)`);
    assert.ok(worstQ < 0.03 * 60 / hz, `${at}: the morph stepped ${worstQ.toFixed(3)} in one frame`);
    assert.equal(prev.F.metrics.jumps, JUMPS.length, `${at}: every jump seen, nothing else taken for one`);
  }
});

// ---------- the droplets (the user, 25 Dec): they swell on the undersides, neck off on the beat and fall ----------
function drip(knob, { hz = 60, seed = 1, secs = 60, at = () => 0 } = {}) {
  const s = M.createStepper(); s.reset(seed);
  const frames = []; let b = 0;
  for (let i = 0; i < secs * hz; i++) { const t = i / hz; b += 2 / hz + at(t, 1 / hz); frames.push({ t, b, ...s.step({ t, beats: b, controls: { beatGain: 1, drops: knob }, kicks: [], beatWeight: 1 }) }); }
  return frames;
}
const liveMean = fr => { const x = fr.filter(f => f.t > 5); return x.reduce((a, f) => a + f.drops.length, 0) / x.length; };
test('43 drops: the knob\'s ends (0 none, the middle about 2 a beat, the top a heavy drip with larger drops) and each keeps the texture where it left', () => {
  assert.ok(drip(0).every(f => f.drops.length === 0 && f.metrics.dropsMade === 0), '0: never a drop');
  const mid = drip(0.5), top = drip(1), made = fr => fr.at(-1).metrics.dropsMade;
  assert.ok(made(mid) > 100 && made(mid) < 260, `0.5: ${made(mid)} drops in 120 beats`);
  assert.ok(made(top) > 15 * made(mid), `1: ${made(top)} drops, ${made(mid)} at 0.5`);
  assert.ok(top.every(f => f.drops.length <= M.DROPS_MAX) && liveMean(top) > 60, `1: ${liveMean(top).toFixed(0)} drops at once`);
  const rMax = fr => fr.reduce((m, f) => f.drops.reduce((m2, d) => Math.max(m2, d.r), m), 0);
  assert.ok(rMax(mid) <= 0.075 + 1e-9 && rMax(top) > 0.11, `the larger ones only above the middle: ${rMax(mid).toFixed(3)}, ${rMax(top).toFixed(3)}`);
  for (const f of mid) for (const d of f.drops) {
    assert.ok([...d.c, ...d.a, ...d.tex, d.r, d.stretch, d.fade, d.pinch].every(Number.isFinite));
    // hanging: the skin's own texture where it hangs (-1); falling: the texture it left with, frozen
    assert.ok(d.skin === -1 || (Number.isInteger(d.skin) && d.skin >= 0 && d.skin < M.SKINS.length), `skin ${d.skin}`);
  }
});
test('43 drops: seeded; the same at 60 and 120 Hz; they let go on the beat', () => {
  const key = fr => fr.filter((f, i) => i % 30 === 0).map(f => f.drops.map(d => d.id).join(',')).join(';');
  assert.equal(key(drip(0.5, { seed: 4 })), key(drip(0.5, { seed: 4 }))); assert.notEqual(key(drip(0.5, { seed: 4 })), key(drip(0.5, { seed: 5 })));
  for (const k of [0.2, 0.5, 1]) {
    const a = drip(k), b = drip(k, { hz: 120 }), ma = a.at(-1).metrics.dropsMade, mb = b.at(-1).metrics.dropsMade;
    // at the top the 160 cap is often full, so which frame a drop ends in decides a few births: within 5 %
    assert.ok(Math.abs(ma - mb) <= Math.max(2, (k < 1 ? 0.03 : 0.05) * ma), `${k}: ${ma} drops at 60 Hz, ${mb} at 120`);
    assert.ok(Math.abs(liveMean(a) - liveMean(b)) <= Math.max(0.3, 0.05 * liveMean(a)), `${k}: ${liveMean(a).toFixed(1)} at once at 60 Hz, ${liveMean(b).toFixed(1)} at 120`);
  }
  // at the middle a ripe drop waits for the beat: the frame where one starts to fall is just after a beat
  const fr = drip(0.5), seen = new Set(); let on = 0, all = 0;
  for (const f of fr) for (const d of f.drops) if (d.skin !== -1 && !seen.has(d.id)) { seen.add(d.id); all++; if (f.b % 1 < 0.1) on++; }
  assert.ok(all > 80 && on / all > 0.7, `${on} of ${all} let go on a beat`);
});
test('43 drops: a seek clears them; a phase fix of the clock does not', () => {
  const ids = f => new Set(f.drops.map(d => d.id));
  for (const [jumpAt, by, cleared] of [[30, 0.3, false], [30, -0.4, false], [30, 1, false], [30, 40, true], [30, -50, true]]) {
    const fr = drip(0.75, { secs: 32, at: (t, dt) => (t >= jumpAt && t < jumpAt + dt - 1e-9 ? by : 0) });
    const i = fr.findIndex(f => f.t >= jumpAt), before = ids(fr[i - 1]), after = ids(fr[i]);
    assert.ok(before.size > 5, `${before.size} drops before the jump`);
    if (cleared) assert.equal(after.size, 0, `a jump of ${by} beats is a seek: none left`);
    else assert.ok([...before].filter(id => after.has(id)).length >= before.size - 3, `a jump of ${by} beats: ${after.size} of ${before.size} still there`);
    assert.ok(fr.slice(i).every(f => f.drops.every(d => [...d.c, d.r, d.fade].every(Number.isFinite))));
  }
});
test('43 drops: a drop stops swelling when it lets go (an early one falls small), and a knob turn never resizes one (#602 review 1)', () => {
  // the knob from 1 down to 0.5 at 20 s, back to 1 at 40 s: the swelling speed changes, the sizes they have do not
  const s = M.createStepper(); s.reset(1);
  const seen = new Map(); let early = 0, falls = 0, prev = new Map();
  for (let i = 0; i < 60 * 60; i++) {
    const t = i / 60, knob = t < 20 || t >= 40 ? 1 : 0.5;
    const F = s.step({ t, beats: t * 2, controls: { beatGain: 1, drops: knob }, kicks: [], beatWeight: 1 }), now = new Map();
    for (const d of F.drops) {
      now.set(d.id, d.r);
      if (d.skin !== -1) {   // falling: its size is the one it left with
        if (!seen.has(d.id)) { seen.set(d.id, d.r); falls++; if (d.why === 'off') early++; }
        assert.equal(d.r, seen.get(d.id), `drop ${d.id} changed size in mid-air at ${t.toFixed(2)} s`);
      } else if (prev.has(d.id)) assert.ok(d.r >= prev.get(d.id) - 1e-12, `drop ${d.id} shrank while hanging at ${t.toFixed(2)} s`);
    }
    prev = now;
  }
  assert.ok(falls > 500 && early > 5, `${falls} fell, ${early} of them let go early`);
});
test('43 drops: the music lets them go: the clock\'s kicks between beats, and with no beat the music\'s own kicks (#602 review 1)', () => {
  // the clock's kicks on the off-beats (beat + 0.5): ripe drops let go on them as well as on the beat
  const run = (frame, n = 60 * 60) => { const s = M.createStepper(); s.reset(1); const why = {}, at = []; const seen = new Set();
    for (let i = 0; i < n; i++) { const { F, kick } = frame(s, i); for (const d of F.drops) if (d.skin !== -1 && !seen.has(d.id)) { seen.add(d.id); why[d.why] = (why[d.why] || 0) + 1; if (d.why === 'kick') at.push(kick); } }
    return { why, at }; };
  const off = run((s, i) => { const t = i / 60, b = t * 2, kick = (i % 30) === 15; return { kick, F: s.step({ t, beats: b, controls: { beatGain: 1, drops: 0.5 }, kicks: kick ? [{ t }] : [], beatWeight: 1 }) }; });
  assert.ok(off.why.kick > 20 && off.why.beat > 20, `off-beat kicks: ${JSON.stringify(off.why)}`);
  assert.ok(off.at.every(Boolean), 'a kick release only on a frame with a kick');
  // no beat (weight 0): the music's own kicks (energy) let them go; frames without one never do
  let last = 0;
  const nb = run((s, i) => { const t = i / 60, F = s.step({ t, beats: t * 2, controls: { beatGain: 1, drops: 0.5 }, kicks: [], beatWeight: 0, energy: { kick: i % 37 < 4 ? 0.9 : 0, level: 0.5 } });
    const kick = F.metrics.kicksFromEnergy > last; last = F.metrics.kicksFromEnergy; return { kick, F }; });
  assert.ok(nb.why.kick > 20, `no beat: ${JSON.stringify(nb.why)}`);
  assert.ok(nb.at.every(Boolean), 'with no beat, a kick release only on a frame where the music kicked');
});
test('43 drops: every kick adds its births, also one off the eighths; a clock jump is never taken for a kick (#602 review 1)', () => {
  // no beat, the music's own kicks at frames that cross no eighth of the beat: drops are born on those frames too
  // (at the middle, where no place drips again, so a new drop on such a frame can only be the kick's; before the fix: 0)
  const s = M.createStepper(); s.reset(1); let last = 0, offGrid = 0, ids = new Set(), prevB = 0;
  for (let i = 0; i < 60 * 60; i++) {
    const t = i / 60, b = t * 2, F = s.step({ t, beats: b, controls: { beatGain: 1, drops: 0.5 }, kicks: [], beatWeight: 0, energy: { kick: i % 37 < 4 ? 0.9 : 0, level: 0.5 } });
    const kicked = F.metrics.kicksFromEnergy > last; last = F.metrics.kicksFromEnergy;
    const fresh = F.drops.filter(d => !ids.has(d.id)); for (const d of F.drops) ids.add(d.id);
    if (kicked && Math.floor(b * 8) === Math.floor(prevB * 8) && fresh.length) offGrid++;
    prevB = b;
  }
  assert.ok(offGrid >= 3, `${offGrid} off-grid kicks made drops`);
  // with no kicks given, a beat crossed by a jump is not a kick; one crossed by play is
  const q = M.createStepper(); q.reset(1); let b = 0, k0 = 0, kJump = 0, bJump = 0, m;
  for (let i = 0; i < 600; i++) {
    const t = i / 60; b += 2 / 60 + (i === 300 ? 2.5 : 0); m = q.step({ t, beats: b, controls: { beatGain: 1 } }).metrics;
    if (i === 299) k0 = m.kicks;
    if (i === 300) { assert.equal(m.kicks, k0, 'the jump frame kicked'); kJump = m.kicks; bJump = b; }
  }
  // after the jump only play, 1/30 beat a frame: one kick for each whole beat crossed, no more, no fewer
  const crossed = Math.floor(b) - Math.floor(bJump);
  assert.ok(crossed >= 9, `${crossed} beats played`); assert.equal(m.kicks - kJump, crossed, 'play across a beat kicks once a beat');
});
test('43 drops: a seek frame never makes drops, whatever kicks it carries (#602 review 2)', () => {
  // the clock's kick (beat weight 1), and with no beat the music's own kick, each on the frame of a seek; 20 seeks
  // to different places (before the fix every one of them made a drop at droplets 1)
  for (const w of [1, 0]) for (let a = 0; a < 20; a++) {
    const s = M.createStepper(); s.reset(1 + a % 3); let F;
    for (let i = 0; i < 300; i++) F = s.step({ t: i / 60, beats: i / 30, controls: { beatGain: 1, drops: 1 }, kicks: [], beatWeight: w, energy: { kick: 0, level: 0.5 } });
    const e0 = F.metrics.kicksFromEnergy, k0 = F.metrics.kicks;
    assert.ok(F.drops.length > 20, `${F.drops.length} drops before the seek`);
    F = s.step({ t: 5, beats: 100 + a * 13.37, controls: { beatGain: 1, drops: 1 }, kicks: w ? [{ t: 5 }] : [], beatWeight: w, energy: { kick: 0.9, level: 0.5 } });
    if (w) assert.equal(F.metrics.kicks, k0 + 1, 'the clock kicked on the seek frame'); else assert.equal(F.metrics.kicksFromEnergy, e0 + 1, 'the music kicked on the seek frame');
    assert.equal(F.drops.length, 0, `beat weight ${w}, seek to ${100 + a * 13.37}: ${F.drops.length} drops on the seek frame`);
  }
});
