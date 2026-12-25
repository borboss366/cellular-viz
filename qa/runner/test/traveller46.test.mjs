// 46 · Traveller Video: what node can check (the plan OKed by the user 24 Dec, ~ "Take care: how each point is met and tested").
//   - the maths (experiments/46-traveller-video-math.mjs): sections and the leading effect, no-beat, next effect, hold,
//     the city count within two bars, the drop's cut and its untangling paced in beats, never empty, seeded, a clock
//     jump clearing, the fixed steps (60 / 20 a second at any frame rate), the knob ends
//   - the feedback's bound: the shader's step ported to a CPU image, 2,000 steps
//   - 15-tsp-core.js reused unchanged (the side-effect import gives its api; page 15's files are not in this branch's diff)
//   - three.js r187 on a stand-in WebGL2 context (no pixels): init, frames, resizes, dispose freeing every GL object
//   - the conventions and the #85 manifest, HOST through checkAdapter
// What node cannot check: what is drawn. experiments/46-traveller-video-check.mjs does that in a muted headless Chrome (the feedback
// over 2,000 frames, 60 against 120 fps, a jump clearing, the black share, the buttons).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import * as M from '../../../experiments/46-traveller-video-math.mjs';
import * as S from '../../../experiments/46-traveller-video.mjs';
import { createScene, MACROS, TRIGGERS, CONTROLS, DETAIL, HOST } from '../../../experiments/46-traveller-video.mjs';
import { checkAdapter, ADAPTERS } from '../../../experiments/scene-host.js';

const require = createRequire(import.meta.url);
const read = f => fs.readFileSync(new URL(`../../../experiments/${f}`, import.meta.url), 'utf8');
const SCENE = read('46-traveller-video.mjs'), MATH = read('46-traveller-video-math.mjs');

// a stand-in WebGL2 context good enough for three's WebGLRenderer (copied from cake42.test.mjs): it answers the
// parameters three asks for, has only the float extensions, and counts every object made and deleted
function fakeGL(size = [960, 540], { fbStatus = () => 36053, attrsThrow = false, neverCompiles = false, framebuffers = Infinity, linkFails = () => false } = {}) {
  const live = new Set(), calls = {};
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
      if (/^[A-Z0-9_]+$/.test(k)) return (ids[k] ??= 20000 + n++);
      if (k.startsWith('create')) return () => {
        if (k === 'createFramebuffer' && framebuffers-- <= 0) return null;   // a framebuffer that could not be made
        const o = { kind: k.slice(6) }; live.add(o); return o;
      };
      if (k.startsWith('delete')) return o => { if (o) live.delete(o); };
      if (k === 'getParameter') return p => { const name = Object.keys(ids).find(x => ids[x] === p); return name in P ? P[name] : 0; };
      if (k === 'getContextAttributes') return () => { if (attrsThrow) throw new Error('stand-in: no attributes'); return { alpha: false, antialias: false, depth: true, stencil: false, premultipliedAlpha: true }; };
      if (k === 'getShaderPrecisionFormat') return () => ({ precision: 23, rangeMin: 127, rangeMax: 127 });
      if (k === 'getSupportedExtensions') return () => ['EXT_color_buffer_float'];
      if (k === 'getExtension') return name => (['EXT_color_buffer_float', 'OES_texture_float_linear', 'EXT_color_buffer_half_float'].includes(name) ? {}
        : neverCompiles && name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: 37297 } : null);
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return (o, p) => (p === ids.ACTIVE_UNIFORMS || p === ids.ACTIVE_ATTRIBUTES ? 0 : p === 37297 ? !neverCompiles : k === 'getProgramParameter' && p === 35714 && linkFails() ? false : true);   // 35714: LINK_STATUS
      if (k === 'checkFramebufferStatus') return () => fbStatus(fbCalls++);
      if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return () => '';
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k === 'getActiveUniform' || k === 'getActiveAttrib') return () => null;
      return () => { calls[k] = (calls[k] || 0) + 1; };
    },
  });
  return { gl, live, calls, canvas };
}
const quiet = async f => { const w = console.warn, l = console.log; console.warn = () => {}; console.log = () => {}; try { return await f(); } finally { console.warn = w; console.log = l; } };

// frames of the stepper (or the scene) at 120 bpm: fps, from beat b0 and time t0; the clock's kick on every beat
function drive(target, n, { fps = 60, b0 = 0, t0 = 0, w = 1, bpb = 4, ctl = {}, kicks = true, energy } = {}) {
  let F;
  for (let f = 0; f < n; f++) {
    const t = t0 + f / fps, beats = b0 + f * 2 / fps, prev = b0 + (f - 1) * 2 / fps;
    const k = kicks && f > 0 && Math.floor(beats) > Math.floor(prev) ? [0] : [];
    const input = { t, beats, bpb, bpm: 120, now: t * 1000, kicks: k, beatWeight: w, energy: energy ? energy(f) : { kick: 0, level: 0 }, controls: { beatGain: 1, ...ctl } };
    F = target.step ? target.step(input) : target.frame(input);
  }
  return F;
}
const stepper = (seed = 1) => M.createStepper(seed);

// ---------------------------------------------------------------- sections and the leading effect
test('46 sections: bars 0-7 streaks, 8-11 scan, 12-15 feedback; the build grows; a one-bar cross-fade in beats, at 60 and 120 fps', () => {
  for (let b = 0; b < 32; b++) assert.equal(M.effectOfBar(b + 0.5), (b % 16) >= 12 ? 2 : (b % 16) >= 8 ? 1 : 0, `bar ${b}`);
  assert.equal(M.buildOf(8), 0); assert.equal(M.buildOf(10), 0.5); assert.ok(Math.abs(M.buildOf(11.999) - (11.999 - 8) / 4) < 1e-12);
  for (const fps of [60, 120]) {
    const st = stepper();
    let F = drive(st, 19 * fps, { fps });   // to bar 9.5 (2 beats a second, 4 a bar)
    assert.equal(F.metrics.lead, 'scan'); assert.deepEqual(F.wt.map(x => +x.toFixed(9)), [0, 1, 0], 'faded in within a bar');
    F = drive(st, 5 * fps + 1, { fps, b0: 38 + 2 / fps, t0: 19 + 1 / fps });   // on to the drop (bar 12) exactly
    assert.equal(F.metrics.lead, 'feedback'); assert.ok(F.wt[2] <= 4 / fps / 4 + 1e-9, `just begun: ${F.wt[2]}`);
    F = drive(st, fps, { fps, b0: 48 + 2 / fps, t0: 24 + 1 / fps });   // one second = 2 beats = half a bar
    assert.ok(Math.abs(F.wt[2] - 0.5) < 1e-9 + 2 / fps / 4, `${fps} fps: feedback ${F.wt[2]} half a bar into the drop`);
    assert.ok(Math.abs(F.wt[0] + F.wt[1] + F.wt[2] - 1) < 1e-9, 'the weights sum to 1');
  }
});

test('46 no section known (beat weight < 0.4): streaks lead, no cut at bar 12, the route and the maps go on; next effect still works', () => {
  const st = stepper();
  let F = drive(st, 30 * 4 * 16, { w: 0, kicks: false, energy: f => ({ kick: 0.9 * Math.exp(-(f % 30) / 9), level: 0.5 }) });
  assert.equal(F.metrics.lead, 'streaks'); assert.equal(F.metrics.tangles, 0, 'no cut'); assert.equal(F.metrics.known, false);
  assert.ok(F.metrics.kicksFromEnergy >= 50, `the music's kicks: ${F.metrics.kicksFromEnergy}`);
  F = drive(st, 30 * 4 * 1, { w: 0, b0: 64, t0: 32 }); assert.equal(F.metrics.maps, 2, 'a new map at bar 16 with no beat');
  st.press('effect'); F = drive(st, 30 * 4, { w: 0, b0: 68.1, t0: 40 }); assert.equal(F.metrics.lead, 'scan');
});

test('46 next effect: the lead moves on until the next section line; hold keeps lead, map and schedule', () => {
  const st = stepper();
  drive(st, 30 * 4 * 2);   // bar 2, streaks
  st.press('effect'); let F = drive(st, 30, { b0: 8.1, t0: 4.1 }); assert.equal(F.metrics.lead, 'scan'); assert.equal(F.metrics.override, 'scan');
  st.press('effect'); F = drive(st, 30, { b0: 9.2, t0: 5 }); assert.equal(F.metrics.lead, 'feedback');
  F = drive(st, 30 * 4 * 6, { b0: 10.2, t0: 6 }); assert.equal(F.metrics.override, null, 'gone at bar 8'); assert.equal(F.metrics.lead, 'scan');
  // hold through bar 12 and bar 16: no cut, no new map, the lead stays
  st.press('hold-on'); const m0 = F.metrics;
  F = drive(st, 30 * 4 * 9, { b0: 34.2, t0: 30 });
  assert.equal(F.metrics.hold, true); assert.equal(F.metrics.lead, 'scan'); assert.equal(F.metrics.tangles, m0.tangles); assert.equal(F.metrics.maps, m0.maps);
  st.press('hold-off'); F = drive(st, 30 * 4 * 16, { b0: 70.2, t0: 70 }); assert.ok(F.metrics.maps > m0.maps && F.metrics.tangles > m0.tangles, 'the schedule again');
  // the host's switch arrives as controls.hold too
  F = drive(st, 2, { b0: 200, t0: 200, ctl: { hold: true } }); assert.equal(F.metrics.hold, true);
});

// ---------------------------------------------------------------- the route
test('46 the drop: a seeded tangle at bar 12, untangled to no crossings within one bar, paced in beats (the same at 60 and 120 fps)', () => {
  const runs = [60, 120].map(fps => {
    const st = stepper(5), done = [];
    drive(st, (12 * 4 - 0.01) * fps / 2, { fps });
    let F = drive(st, 1, { fps, b0: 48, t0: 24 });
    assert.equal(F.metrics.tangles, 1); assert.ok(M.crossings(st.state.all.slice(0, F.n), F.tour) > 20, 'a real tangle');
    for (const q of [0.25, 0.5, 0.75, 1]) { F = drive(st, 1, { fps, b0: 48 + 4 * q, t0: 24 + 2 * q }); done.push(st.state.moves); }
    assert.equal(F.metrics.untangling, false); assert.equal(M.crossings(st.state.all.slice(0, F.n), F.tour), 0, 'no crossing a bar after the cut');
    return { done, tour: F.tour.join() };
  });
  assert.deepEqual(runs[0], runs[1], 'the same moves by the same beat, at either frame rate');
  assert.ok(runs[0].done[0] < runs[0].done[3] && runs[0].done[1] < runs[0].done[3], `spread over the bar: ${runs[0].done}`);
});

test('46 cities: the knob reaches its value within two bars (4/4 and 3/4), up and down; never under 12', () => {
  assert.deepEqual([M.citiesOf(0), M.citiesOf(0.5), M.citiesOf(1)], [12, 34, 96]);
  for (const bpb of [4, 3]) {
    const st = stepper(); drive(st, 60, { bpb });
    let F = drive(st, 30 * 2 * bpb + 1, { bpb, b0: 2, t0: 1, ctl: { cities: 1 } }); assert.equal(F.n, 96, `${bpb}/4: up in two bars`);
    F = drive(st, 30 * 2 * bpb + 1, { bpb, b0: 3 + 2 * bpb, t0: 20, ctl: { cities: 0 } }); assert.equal(F.n, 12, `${bpb}/4: down in two bars`);
    assert.equal(new Set(F.tour).size, 12); assert.ok(F.tour.every(c => c < 12), 'the route holds only the live cities');
  }
});

test('46 never empty: 64 bars, a traveller every frame, every city lit once a lap, a new map each section, the graph there', () => {
  const st = stepper(3); let maps = 0, lit = 0;
  for (let f = 0; f < 30 * 4 * 64; f++) {
    const F = drive(st, 1, { b0: f / 30, t0: f / 60 });
    assert.ok(F.n >= 12 && F.tour.length === F.n && Number.isFinite(F.traveller.f) && F.traveller.k < F.n);
    if (F.metrics.maps !== maps) maps = F.metrics.maps;
    if (f === 30 * 4 * 5 + 29) lit = [...F.lit.subarray(0, F.n)].filter(x => F.b - x <= 4).length;
    assert.ok(F.graph.length >= 0.5 * F.n, 'the graph around the route');
  }
  assert.equal(maps, 4, 'a map at the start and at bars 16, 32 and 48');
  assert.equal(lit, 34, 'every city passed in the last bar');
});

test('46 new map: on the next beat, the old one fading over that beat; a clock jump clears the old frames, the map stays', () => {
  const st = stepper(); drive(st, 100);
  st.press('map'); let F = drive(st, 1, { b0: 3.4, t0: 4 }); assert.equal(F.metrics.maps, 1, 'not before the beat');
  F = drive(st, 1, { b0: 4.01, t0: 4.2 }); assert.equal(F.metrics.maps, 2); assert.ok(F.fade && F.fade.n === 34);
  F = drive(st, 1, { b0: 5.05, t0: 4.8 }); assert.equal(F.fade, null, 'gone after a beat');
  assert.equal(F.clear, false);
  F = drive(st, 1, { b0: 40, t0: 5 }); assert.equal(F.clear, true, 'a jump forward clears'); assert.equal(F.stepsT + F.stepsF, 0, 'no steps to catch up after a jump'); assert.equal(F.metrics.maps, 2);
  F = drive(st, 1, { b0: 40.05, t0: 5.02 }); assert.equal(F.clear, false);
  F = drive(st, 1, { b0: 10, t0: 5.04 }); assert.equal(F.clear, true, 'a jump back clears');
});

test('46 graph edges: 0 the route alone, the middle one a city, 1 two; none on the route; seeded; an edge keeps its place', () => {
  assert.deepEqual([M.edgesOf(0), M.edgesOf(0.5), M.edgesOf(1)], [0, 1, 2]);
  const key = ([a, b]) => a * 1000 + b, onRoute = F => new Set(F.tour.map((c, k) => { const d = F.tour[(k + 1) % F.n]; return Math.min(c, d) * 1000 + Math.max(c, d); }));
  for (const [v, per] of [[0, 0], [0.5, 1], [1, 2]]) {
    const st = stepper(5), F = drive(st, 30, { ctl: { edges: v } }), on = onRoute(F);
    assert.equal(F.graph.length, Math.round(per * F.n), `edges ${v}: ${per} a city, counted after the route's own are left out`);
    assert.ok(F.graph.every(e => e[0] < e[1] && e[1] < F.n && !on.has(key(e))), `edges ${v}: live cities, none on the route`);
    assert.equal(new Set(F.graph.map(key)).size, F.graph.length, 'each edge once');
    assert.equal(F.metrics.graph, F.graph.length);
  }
  const a = drive(stepper(5), 30, { ctl: { edges: 0.5 } }), b = drive(stepper(5), 30, { ctl: { edges: 0.5 } }), c = drive(stepper(6), 30, { ctl: { edges: 0.5 } });
  assert.deepEqual(a.graph, b.graph, 'the same seed, the same graph'); assert.notDeepEqual(a.graph, c.graph, 'another seed, another graph');
  // turning the knob up adds at the end of the pool: the edges at 0.5 are all still there at 1
  const st = stepper(5); drive(st, 30); const { pool, tour } = st.state, lo = M.graphEdges(pool, tour, 1).map(key), hi = new Set(M.graphEdges(pool, tour, 2).map(key));
  assert.ok(lo.every(k => hi.has(k)), 'the 0.5 edges stay at 1');
  // the city count growing by one keeps most edges where they were (the pool is ranked per edge, not reshuffled)
  const pts = M.createStepper(5).state.all, p1 = new Set(M.graphPool(pts, 40, 5).slice(0, 40).map(key)), p2 = M.graphPool(pts, 41, 5).slice(0, 41).map(key);
  assert.ok(p2.filter(k => p1.has(k)).length >= 34, 'one city more: most edges stay');
});

test('46 graph fades: every edge in and out over a quarter beat, never a pop; 16 bars of swaps, a tangle, a new map, knob and city changes', () => {
  // one-frame changes: an edge's fade may move at most a quarter beat's share a frame (at 60 fps and 120 bpm, 2/60 of
  // a beat: 0.133); a new edge starts at 0 and a going one leaves from 0
  for (const fps of [60, 120]) {
    const st = stepper(7), per = (2 / fps) / M.GRAPH_FADE + 1e-9; let prev = new Map(), pops = 0, fades = 0, frames = 0;
    for (let f = 0; f < fps * 2 * 4 * 18; f++) {
      const beats = 0.5 + f * 2 / fps, bar = beats / 4;
      const ctl = { edges: bar < 6 ? 0.5 : bar < 9 ? 1 : 0.2, cities: bar < 3 ? 0.5 : 0.7 };   // knob and city count both move
      const F = drive(st, 1, { fps, b0: beats, t0: beats / 2, ctl }), now = new Map();
      for (const e of F.graphDrawn) now.set(e, e.v);
      if (f > 0) {
        for (const [e, v] of now) { const was = prev.has(e) ? prev.get(e) : 0; if (Math.abs(v - was) > per) pops++; if (v < 1) fades++; }
        for (const [e, v] of prev) if (!now.has(e) && v > per) pops++;
      }
      prev = now; frames++;
    }
    assert.equal(pops, 0, `${fps} fps: no edge changes by more than a quarter beat's share in one frame`);
    assert.ok(fades > 100 && st.state.tangles >= 1 && st.state.maps >= 2, `${fps} fps: the fades ran (${fades} fading edge-frames, a tangle, a new map)`);
  }
  // a clock jump cuts: the graph is whole on the next frame
  const st = stepper(7); drive(st, 120); const F = drive(st, 1, { b0: 200, t0: 100 });
  assert.ok(F.graphDrawn.filter(e => e.v === 1).length === F.graph.length, 'a jump: the graph whole at once');
});

test('46 the lead record: the lead at each bar\'s middle, kept whenever it is read (the box reads at bar 12); bars 2-6 streaks', () => {
  // the box's g1 run: the clock from Play, its values read some 24 s later; the record must still say what led in the verse
  for (const fps of [60, 120]) {
    const st = stepper(1), F = drive(st, fps * 24, { fps, b0: 0, t0: 0 });
    assert.ok(F.bars >= 11.9 && F.metrics.lead !== 'streaks', `${fps} fps: read at bar ${F.bars.toFixed(1)}, past the verse (lead now ${F.metrics.lead})`);
    assert.deepEqual([2, 3, 4, 5, 6].map(b => F.metrics.leadAt[b]), Array(5).fill('streaks'), `${fps} fps: bars 2-6 led by streaks`);
    assert.deepEqual([8, 9, 10, 11].map(b => F.metrics.leadAt[b]), Array(4).fill('scan'), `${fps} fps: bars 8-11 by scan`);
  }
  // the experiment file's expression over that record
  const exp = JSON.parse(fs.readFileSync(new URL('../../experiments/593.json', import.meta.url), 'utf8'));
  const st = stepper(1), F = drive(st, 60 * 24);
  const verseLead = new Function('__qa', `return ${exp.values.verseLead}`)({ traveller: F.metrics });
  assert.equal(verseLead, 'streaks');
  assert.ok(exp.gates.some(g => g.metric === 'value.verseLead' && g.equals === 'streaks' && g.variant.includes('g1')), 'the gate reads the record');
});

test('46 seeded: the same seed gives the same route and numbers; another seed another map', () => {
  const a = drive(stepper(7), 30 * 4 * 14), b = drive(stepper(7), 30 * 4 * 14), c = drive(stepper(8), 30 * 4 * 14);
  assert.deepEqual(a.tour, b.tour); assert.deepEqual(a.metrics, b.metrics); assert.deepEqual(a.world, b.world);
  assert.notDeepEqual(a.world.slice(0, 5), c.world.slice(0, 5));
});

test('46 fixed steps: 60 trail and 20 feedback steps a second at 50, 60, 120 and 144 fps; at most 4 a frame', () => {
  for (const fps of [50, 60, 120, 144]) {
    let iT = null, iF = null, nT = 0, nF = 0;
    for (let f = 1; f <= fps * 10; f++) { let s; [s, iT] = M.stepsDue(iT, f / fps, M.TRAIL_HZ); nT += s; [s, iF] = M.stepsDue(iF, f / fps, M.FEED_HZ); nF += s; }
    assert.ok(Math.abs(nT - 600) <= 1 && Math.abs(nF - 200) <= 1, `${fps} fps: ${nT} / ${nF} in 10 s`);
  }
  assert.equal(M.stepsDue(10, 15 / 60 + 10 / 60, 60)[0], 4, 'a long frame stops at 4');
  assert.equal(M.stepsDue(100, 1, 60)[0], 0, 'a clock going back takes no step');
  // the steps land on the same clock times at 60 and 120 fps, with frame times as a browser gives them (ms, inexact)
  const times = fps => { let T = 1000, i = null; const out = []; for (let f = 0; f < fps * 10; f++) { T += 1000 / fps; let s; [s, i] = M.stepsDue(i, T / 1000, M.TRAIL_HZ); for (let k = 0; k < s; k++) out.push(+(T / 1000).toFixed(4)); } return out; };
  const t60 = times(60), t120 = times(120);
  assert.equal(t60.length, 600); assert.deepEqual(t120.slice(1), t60.slice(0, t120.length - 1), 'the same step times (120 fps takes its first a frame early)');
  assert.ok(t60.every((t, i) => i === 0 || t > t60[i - 1]), 'never two steps in one frame at 60 fps');
  // the stepper itself: the same steps in 8 s at 60 and 120 fps
  const sum = fps => { const st = stepper(); let T = 0, Fd = 0; for (let f = 0; f < fps * 8; f++) { const F = drive(st, 1, { fps, b0: f * 2 / fps, t0: f / fps }); T += F.stepsT; Fd += F.stepsF; } return [T, Fd]; };
  const [a, b] = [sum(60), sum(120)];
  assert.ok(Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1, `${a} / ${b}`);
});

test('46 knob ends: every range has both ends and the middle is the normal look', () => {
  assert.deepEqual([M.streakOf(0), +M.streakOf(1).toFixed(2)], [0.04, 0.54]);
  assert.deepEqual([M.bendOf(0), M.bendOf(0.5), M.bendOf(1)], [0, 1, 2]);
  assert.deepEqual([M.depthOf(0), M.depthOf(0.5), +M.depthOf(1).toFixed(2)], [0.55, 0.75, 0.95]);
  assert.deepEqual([0, 0.5, 1].map(v => Math.round(M.turnOf(v) * 180 / Math.PI)), [0, 12, 30]);
  assert.deepEqual([M.cameraOf(0), M.cameraOf(0.5), M.cameraOf(1)], [0, 1, 2]);
  const st = stepper(); let F = drive(st, 10, { ctl: { camera: 0 } }); assert.deepEqual([F.cam.yaw, F.cam.pitch, F.cam.dolly].map(Math.abs), [0, 0, 0], 'camera 0 is still');
  F = drive(st, 10, { b0: 1, t0: 1, ctl: { beatGain: 0 } }); assert.equal(st.state.kick < 0.2, true, 'beat 0: the kick decays and is not pushed');
  const k0 = st.state.kicks; drive(st, 120, { b0: 2, t0: 2, ctl: { beatGain: 0 } }); assert.equal(st.state.kicks, k0, 'beat 0: no kick');
});

// ---------------------------------------------------------------- the feedback's bound
// the shader's FEED_FS step on a CPU image (bilinear sample of the last frame, turned and smaller about the middle,
// a hue turn about the grey axis, times g, clamped to 4, then a max with the route)
function feedStep(prev, route, W, H, { g, zoom, turn, hue }) {
  const out = new Float32Array(prev.length), cs = Math.cos(turn), sn = Math.sin(turn), k = 0.57735, hc = Math.cos(hue), hs = Math.sin(hue);
  const at = (x, y, c) => prev[(y * W + x) * 3 + c];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let dx = ((x + 0.5) / W - 0.5) * 16 / 9, dy = (y + 0.5) / H - 0.5;
    const rx = (cs * dx + sn * dy) / zoom, ry = (-sn * dx + cs * dy) / zoom;   // GLSL's mat2(cs, -sn, sn, cs) * d
    const qx = 0.5 + rx * 9 / 16, qy = 0.5 + ry, i = (y * W + x) * 3;
    let p = [0, 0, 0];
    if (qx > 0 && qx < 1 && qy > 0 && qy < 1) {
      const fx = Math.min(W - 1, Math.max(0, qx * W - 0.5)), fy = Math.min(H - 1, Math.max(0, qy * H - 0.5));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1), u = fx - x0, v = fy - y0;
      p = [0, 1, 2].map(c => (at(x0, y0, c) * (1 - u) + at(x1, y0, c) * u) * (1 - v) + (at(x0, y1, c) * (1 - u) + at(x1, y1, c) * u) * v);
    }
    const dot = k * (p[0] + p[1] + p[2]), cr = [k * (p[2] - p[1]), k * (p[0] - p[2]), k * (p[1] - p[0])];   // cross((k,k,k), p)
    for (let c = 0; c < 3; c++) out[i + c] = Math.max(route[i + c], Math.min(4, Math.max(0, g * (p[c] * hc + cr[c] * hs + k * dot * (1 - hc)))));
  }
  return out;
}
test('46 feedback: 2,000 steps never build up past the bound or fade below the route (CPU port of the shader step)', () => {
  const W = 96, H = 54, route = new Float32Array(W * H * 3), r = M.T.rng(11);
  // a route: 30 bright segments, colours as the scene's (up to about 2 in linear light)
  for (let s = 0; s < 30; s++) {
    const x0 = r() * W, y0 = r() * H, x1 = r() * W, y1 = r() * H, col = [0.3 + 1.7 * r(), 0.2 * r(), 0.5 + 1.5 * r()];
    for (let k = 0; k <= 60; k++) { const x = Math.floor(x0 + (x1 - x0) * k / 60), y = Math.floor(y0 + (y1 - y0) * k / 60), i = (y * W + x) * 3; for (let c = 0; c < 3; c++) route[i + c] = col[c]; }
  }
  const len = (a, i) => Math.hypot(a[i], a[i + 1], a[i + 2]), lum = a => { let s = 0; for (let i = 0; i < a.length; i += 3) s += 0.2126 * a[i] + 0.7152 * a[i + 1] + 0.0722 * a[i + 2]; return s / (a.length / 3); };
  let Lmax = 0; for (let i = 0; i < route.length; i += 3) Lmax = Math.max(Lmax, len(route, i));
  for (const depth of [0.5, 1]) {
    const g = M.depthOf(depth), bound = Math.min(4 * Math.sqrt(3), Lmax / Math.sqrt(1 - g * g));
    let F = new Float32Array(route.length), peak = 0; const means = [];
    for (let s = 0; s < 2000; s++) {
      const kick = (s % 10) < 2 ? 1 : 0;   // a kick every half second at 20 steps a second
      const fs = M.feedStep(kick, kick, s % 400 < 200 ? 1 : -1);
      F = feedStep(F, route, W, H, { g, zoom: fs.zoom, turn: fs.turn, hue: M.turnOf(0.5) });
      for (let i = 0; i < F.length; i += 3) { const l = len(F, i); if (l > peak) peak = l; assert.ok(l <= bound + 1e-6, `step ${s}: length ${l} over the bound ${bound}`); }
      means.push(lum(F));
    }
    const lr = lum(route), tail = means.slice(-500), lo = Math.min(...tail), hi = Math.max(...tail);
    assert.ok(Math.min(...means) >= lr - 1e-9, 'never below the route: it never fades to nothing');
    assert.ok(hi / lo < 1.25, `depth ${depth}: the last 500 steps hold (${lo.toFixed(4)} .. ${hi.toFixed(4)})`);
    assert.ok(peak <= Lmax * 1.5, `depth ${depth}: the brightest stays near the route's (${peak.toFixed(3)} vs ${Lmax.toFixed(3)})`);
    console.log(`  feedback depth ${depth} (g ${g.toFixed(2)}): route mean ${lr.toFixed(4)}, last 500 steps ${lo.toFixed(4)}..${hi.toFixed(4)}, peak ${peak.toFixed(3)} / route ${Lmax.toFixed(3)} (bound ${bound.toFixed(3)})`);
  }
});

// ---------------------------------------------------------------- 15-tsp-core.js, unchanged
test('46 reuses 15-tsp-core.js unchanged: the side-effect import gives its api; page 15 and its maths are not in this branch', () => {
  const api = require('../../../experiments/15-tsp-core.js');
  for (const k of ['rng', 'makeCities', 'nearestNeighbour', 'best2opt', 'apply2opt', 'cheapestInsert', 'countCrossings']) assert.equal(M.T[k], api[k], k);
  assert.match(MATH, /import \* as core from '\.\/15-tsp-core\.js'/);
  let diff = '';
  try { diff = execFileSync('git', ['diff', '--name-only', 'origin/main...HEAD', '--', 'experiments/15-traveller.html', 'experiments/15-tsp-core.js'], { encoding: 'utf8' }); } catch (e) { diff = ''; }
  assert.equal(diff.trim(), '', 'page 15 untouched');
});

// ---------------------------------------------------------------- three.js on a stand-in context
test('46 scene: three r187 runs on the given context; frames, resizes, a new size clears; dispose frees every GL object', async () => {
  const { gl, live, calls, canvas } = fakeGL();
  const sc = createScene(), before = live.size;
  await quiet(() => sc.init(gl, { width: 960, height: 540, seed: 1 }));
  assert.equal(sc.qa.targets, 9, 'route, cities, two bloom, two trails, two feedback, composite');
  await quiet(() => drive(sc, 30 * 4 * 16));
  assert.ok((calls.drawElements || 0) > 30 * 4 * 16, 'three drew every frame');
  assert.deepEqual(sc.qa.view.render, [480, 270], 'half scale by default');
  assert.equal(sc.qa.view.three, '187');
  const live1 = live.size, clears = sc.qa.clears;
  for (let i = 0; i < 10; i++) { canvas.width = 960 + 64 * i; canvas.height = 540 + 36 * i; sc.resize(canvas.width, canvas.height); await quiet(() => drive(sc, 2, { b0: 300 + i, t0: 300 + i })); }
  assert.ok(sc.qa.clears >= clears + 10, 'a new size starts its history clean');
  assert.ok(live.size <= live1 + 4, `resizes free the old targets (${live1} -> ${live.size})`);
  assert.deepEqual(canvas.style, {}, 'the host owns the canvas style');
  assert.ok(sc.press(1) && sc.press(2) && sc.press(3)); assert.equal(sc.press(4), false, 'hold is the host\'s switch');
  sc.dispose();
  assert.equal(live.size, before, `left after dispose: ${[...live].map(o => o.kind).join(', ')}`);
  assert.ok(!Object.prototype.hasOwnProperty.call(gl, 'createTexture'), 'the context\'s own methods are back');
  sc.dispose();
  // again on the same context, and an incomplete target fails loudly and leaves it clean
  await quiet(() => sc.init(gl, { width: 960, height: 540, seed: 2, qaFx: 'feedback' })); await quiet(() => drive(sc, 30));
  assert.deepEqual(sc.qa.metrics.wt, [0, 0, 1]); sc.dispose(); assert.equal(live.size, 0);
  const bad = fakeGL([960, 540], { fbStatus: () => 0 }), s2 = createScene();
  await assert.rejects(async () => quiet(() => s2.init(bad.gl, { width: 960, height: 540 })), /render targets are incomplete/);
  assert.equal(bad.live.size, 0, 'a failed init frees what it made');
  // a shader that fails to link (three reports it through onShaderError while the targets stay) throws on every frame,
  // not once, so the host's panic path sees several errors a second and calms the stage
  const late = fakeGL([960, 540], { linkFails: () => true }), s3 = createScene();
  await quiet(() => s3.init(late.gl, { width: 960, height: 540 }));
  await quiet(() => { try { s3.frame({ t: 10, beats: 20, controls: {} }); } catch (e) { /* the first frame may throw already */ } });
  for (let i = 1; i <= 3; i++) await quiet(() => assert.throws(() => s3.frame({ t: 10 + i / 60, beats: 20 + i / 30, controls: {} }), /shader/, `frame ${i} throws`));
  s3.dispose();
});

test('46 Play keeps the seed, the hold switch and pending presses (?capture=1 presses Play by itself); metrics.beat carries g', async () => {
  const st = stepper(7);
  st.setHold(true); assert.equal(st.state.hold, true, 'the switch takes at once');
  st.press('map');
  st.reset(undefined, { keep: true });
  assert.equal(st.state.seed, 7); assert.equal(st.state.hold, true); assert.deepEqual(st.state.pending, ['map']);
  st.reset(); assert.equal(st.state.seed, 7, 'a plain reset keeps the seed it was made with'); assert.equal(st.state.hold, false);
  for (const g of [0, 1, 3]) assert.equal(drive(stepper(1), 4, { ctl: { beatGain: g } }).metrics.beat.g, g, `metrics.beat.g ${g}`);
  // on the scene: init's seed survives the host's reset, and the hold switch too
  const { gl } = fakeGL(), sc = createScene();
  await quiet(() => sc.init(gl, { width: 960, height: 540, seed: 9 }));
  sc.setHold(true); sc.reset(); await quiet(() => drive(sc, 2));
  assert.equal(sc.qa.metrics.hold, true, 'hold kept across reset');
  const a = sc.qa.F.world.slice(0, 3); sc.dispose();
  const s2 = createScene(); await quiet(() => s2.init(gl, { width: 960, height: 540, seed: 9 })); await quiet(() => drive(s2, 2));
  assert.deepEqual(a, s2.qa.F.world.slice(0, 3), 'the seed 9 map after reset'); s2.dispose();
});

// ---------------------------------------------------------------- conventions and the manifest
test('46 conventions: clock time, seeded, three vendored, colour stated, the host owns loop and canvas; the manifest and HOST', () => {
  for (const [name, src] of [['scene', SCENE], ['maths', MATH]]) {
    assert.ok(!/Math\.random\(/.test(src), `${name}: no Math.random`); assert.ok(!/Date\.now\(/.test(src), `${name}: no Date.now`);
    assert.ok(!/fetch\(|XMLHttpRequest|https?:\/\/|TextureLoader/.test(src), `${name}: nothing downloaded`);
  }
  assert.ok(!/performance\.now/.test(MATH), 'the maths reads the clock it is given');
  assert.ok(!/setAnimationLoop|requestAnimationFrame/.test(SCENE)); assert.ok(!/\.style\b/.test(SCENE) && /R3\.setSize\(w, h, false\)/.test(SCENE));
  assert.match(SCENE, /new WebGLRenderer\(\{ canvas: gl\.canvas, context: gl/);
  assert.deepEqual([...SCENE.matchAll(/from '([^']+)'/g)].map(x => x[1]).sort(), ['./46-traveller-video-math.mjs', './host/three-kit.js', './vendor/three.module.js']);   // the kit: #554
  assert.deepEqual([...MATH.matchAll(/from '([^']+)'/g)].map(x => x[1]), ['./15-tsp-core.js']);
  assert.match(SCENE.slice(0, 400), /three\.js r187 \(npm three@0\.187\.0\)/); assert.equal(S.THREE_REVISION, '187');
  const head = SCENE.slice(0, SCENE.indexOf('import {'));
  for (const w of ['reference', 'palette', 'light', 'motion', 'kick']) assert.match(head, new RegExp(`//   ${w} `), `the look: ${w}`);
  assert.match(head, /ACES fit/); assert.match(head, /sRGB encoding by\s*\n?\/\/ hand/);
  assert.equal((SCENE.match(/toneMapped: false/g) || []).length, 3, 'three tone-maps nothing (ribbons, discs, passes)');
  assert.match(SCENE, /max\(c \+ \$\{DITHER\}, 0\.0\)/, 'dithered (the kit\'s ±0.5/255)'); assert.match(SCENE, /onShaderError/); assert.match(SCENE, /floatOk = floatTargets\(gl\);/, 'half float when the kit finds EXT_color_buffer_float');
  // no text in the picture: no canvas text anywhere, and the shaders draw no words, counters or ticks (\b keeps texture2D out)
  assert.doesNotMatch(SCENE, /fillText|strokeText|CanvasTexture|\bfont\b/, 'no canvas text');
  const SHADERS = SCENE.slice(SCENE.indexOf('// ---------------------------------------------------------------- shaders'), SCENE.indexOf('export const MACROS'));
  assert.ok(SHADERS.length > 2000, 'the shader section was found');
  assert.doesNotMatch(SHADERS, /\btext\b|counter|✔/i, 'the shaders draw no text');
  assert.deepEqual(MACROS.map(m => m.name), ['cities', 'streak', 'bend', 'depth', 'colour', 'camera', 'edges']);
  assert.ok(MACROS.every(m => m.default === 0.5), 'the middle of every range is the normal look');
  assert.deepEqual(TRIGGERS.map(t => t.name), ['tangle', 'map', 'effect', 'hold']);
  assert.deepEqual(CONTROLS.filter(c => c.kind !== 'range').map(c => [c.name, c.kind]), [['tangle', 'action'], ['map', 'action'], ['effect', 'action'], ['hold', 'switch']]);
  assert.deepEqual(DETAIL.map(d => d.name), ['seed', 'renderScale']);
  assert.deepEqual(CONTROLS.filter(c => c.amount).map(c => c.name), ['cities'], 'cities is the amount (fader 3)');
  assert.match(SCENE, /floor\(\(py - 1\.5 \* lift - wave\) \/ uSp\)/, 'the scan lines search as far as l\'s 1.5 lifts them');
  assert.match(SCENE, /sin\(vUv\.x \* uRes\.x \/ uRes\.y \* 2\.97/, 'the wave length in picture heights');
  assert.equal(checkAdapter(HOST), null); assert.ok(!('46-traveller-video' in ADAPTERS));
  assert.deepEqual(HOST.drop, [16, 12]); assert.deepEqual(HOST.knobs, { cities: 2, streak: 3, bend: 4 });
  assert.deepEqual(HOST.detail[0], ['renderScale', 0.25, 1, 0.5, 'real'], 'half scale unless the address says');
  const s = { held: null, setHold(v) { this.held = v; } }; assert.equal(HOST.set('hold', true, s), true); assert.equal(s.held, true); assert.equal(HOST.set('x', true, s), false);
  assert.equal(HOST.hud(null), '');
});
