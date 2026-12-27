// 51 · Liquid Face: the numbers. No DOM, no GL: node tests all of it (qa/runner/test/liquid-face51.test.mjs).
// The prototype's (claude/liquid-face, prototype/51-liquid-face/liquid-face-math.js, 49393f61) unchanged where it is the
// look: the palettes, the pour's places, the colour, the camera's shots, the knobs' curves, the neighbours' rule and the
// drip places. New in the port (docs/scenes/51-liquid-face.md, "Differs from the brief"):
//   readFace         the packed file (16-bit positions, 8-bit normals and light): experiments/assets/51/face.glb
//   neighbourJob     the prototype's neighbours, exactly, in slices of a few ms (no hitch at the start)
//   follow           the pour by the level against its own recent peak, with a floor for silence and a thin thread
//                    after 8 bars of quiet (energy.level is absolute: the metronome sits at 0.18-0.47, music at 0.45-0.71)
//   layerOf, bareOf, shineOf, intensityOf   the prototype's sliders on the host's 0..1 with the look in the middle
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const clamp01 = x => clamp(x, 0, 1);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = x => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const val = v => (Number.isFinite(v) ? clamp01(v) : 0.5);
export function rnd(seed, i, k = 0) {
  let h = Math.imul(seed | 0, 374761393) ^ Math.imul(i | 0, 668265263) ^ Math.imul(k | 0, 2147483647 ^ 0x5bd1e995);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; h = Math.imul(h, 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}
const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const hexLinear = h => [1, 3, 5].map(i => lin(parseInt(h.slice(i, i + 2), 16) / 255));
export const PALETTES = [
  { name: 'film', paints: ['#d00a14', '#f7dc06', '#2cc4e6', '#cc1590'] },
  { name: 'candy', paints: ['#ff4f86', '#fff0d8', '#ff7a1a', '#5b2bd6'] },
  { name: 'sea', paints: ['#0b4fd0', '#18c9a7', '#f4f1e6', '#ff5a3c'] },
];
export const FALL = 3.4;             // units a second: the stream and what runs down it
export const TOP = 3.7;              // where the stream enters, above the picture
export const STEP = 1 / 60, SUB = 3; // the simulation's step, and its parts
export const COLOUR_BARS = 8;
export const BEAT = { G_MAX: 3, TAU: 0.16, GUSH: 1.6 };
export const FILM = { HOLD: 0.0052, EDGE: 0.0020, LENS: 0.0085, SRC_R: 0.05 };   // the film that stays put, where paint begins to show, the height over which its edge is round
// the film's two limits a substep (the brief, "Stability"): a vertex gives at most 8 x FLOW_MAX by flow and 8 x LEVEL_K
// x its height by levelling. The shader uses these numbers; the test holds their sum under 1
export const FLOW_MAX = 0.085, LEVEL_K = 0.036;

// where the pour goes, one place a bar: (x, z) over the head. The face looks to +z
export const PLACES = [[0.02, 0.30], [-0.16, 0.24], [0.20, 0.10], [0.0, 0.42], [-0.50, -0.10], [0.13, 0.36], [-0.05, -0.08], [0.50, -0.10], [-0.24, 0.12]];
export function placeAt(beats, seed, bpb = 4) {
  const bar = Math.floor(beats / bpb), at = n => { const p = PLACES[(((n + seed) % PLACES.length) + PLACES.length) % PLACES.length]; return [p[0] + 0.05 * (rnd(seed, n, 1) - 0.5), p[1] + 0.05 * (rnd(seed, n, 2) - 0.5)]; };
  const a = at(bar - 1), b = at(bar), t = smooth((beats - bar * bpb) / 2.5);
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
}
export const colourAt = (beats, shift = 0, bpb = 4) => ((Math.floor(beats / (COLOUR_BARS * bpb)) + shift) % 4 + 4) % 4;

// ---- the knobs. Every one takes the host's 0..1 (undefined or NaN: the middle), the middle is the prototype's look
export const pourRate = v => 0.0042 * 2 ** (3 * (val(v) - 0.5));      // volume a second at full flow: a factor of 8 end to end
export const runny = v => 2 ** (3 * (val(v) - 0.5));                  // mobility, times the middle's: a factor of 8
export const lastTau = v => 55 * 2 ** (4 * (val(v) - 0.5));           // seconds a film lasts: 13.75 s to 220 s
export const dripOf = v => 2 ** (3 * (val(v) - 0.5));                 // how fast drips fill: a factor of 8
// layer: the lift of a covering paint (the shader's uLayer). The prototype's slider 0.7 gave 1.4; 0 is flat
export const layerOf = v => 2.8 * val(v);
// shape: how much of the bare head shows (the shader's uBare). The prototype's slider 0.1 gave 0.6 x 2^-2.4; the same
// factor of 64 end to end as its slider, and 0 is nothing at all
export const BARE_MID = 0.6 * 2 ** (6 * (0.1 - 0.5));
export const bareOf = v => (Number.isFinite(v) && v <= 0 ? 0 : BARE_MID * 2 ** (6 * (val(v) - 0.5)));
export const shineOf = v => 2 * val(v);                               // a DETAIL option, not a knob (the brief)
export const intensityOf = m => 0.6 + 0.8 * val(m);                   // exposure 0.6 to 1.4
// how much of the full pour a relative level asks for: the prototype's curve, nothing below a whisper, all of it when loud
export const flowOf = level => { const l = clamp01(level); return l < 0.06 ? 0 : 0.10 + 0.90 * smooth((l - 0.06) / 0.62); };
export const kickEnv = ages => Math.min(1.5, ages.reduce((s, a) => s + (a >= 0 ? Math.min(1, a / 0.02) * Math.exp(-a / BEAT.TAU) : 0), 0));

// ---- the music's level, as the pour reads it. The host's energy.level is the mean of eight band envelopes, each in dB
// mapped -90..-20 to 0..1 (audio-in.js): absolute, 0.1 is 7 dB. Measured on the host (the scene's page): the metronome
// 0.18-0.47, a music file 0.45-0.71 over a whole track, a kick-and-noise mix 0.48-0.54, digital silence 0. The
// prototype's curve on that pinned music at a full pour that never drained or flooded. So the pour reads the level
// against its own recent peak, in dB:
//   loud    the level smoothed over SMOOTH s (the metronome's clicks do not open and close the tap)
//   peak    the loudest recent loud: it follows a rise at once and falls toward loud with a time constant of PEAK_FALL s
//   rel     1 at the peak, 0 RANGE below it (11 dB), and 0 below SILENT whatever the peak (digital silence, a muted line)
// quiet is rel under QUIET: the paint drains fast (the prototype's own rule, on rel). After THREAD_BARS bars of quiet a
// thin THREAD of paint pours again and the paint lasts as long as the knob says (the brief: "dark, never empty"; the
// user decides on the strip; DETAIL thread=false keeps the prototype's black)
export const LEVEL = { SMOOTH: 0.4, PEAK_FALL: 60, RANGE: 0.16, SILENT: 0.05, QUIET: 0.12, THREAD_BARS: 8, THREAD: 0.1, NONE: 0.8 };
// the flood: the music comes back hard after a quiet stretch (the prototype's two followers, on rel)
export const FLOOD = { FAST: 0.12, SLOW: 3, HI: 0.62, LO: 0.24, SECONDS: 4.2 };
export const followStart = () => ({ loud: null, peak: 0, rel: LEVEL.NONE, quietBeats: 0, thread: false, quiet: false, fast: 0.5, slow: 0.5, flood: false });
// one frame: prev from followStart() or the last call; level the host's energy.level (not finite: no level, a steady
// pour); dt seconds; beatsPassed the beats this frame (bars of quiet are counted in beats, so a slow track waits longer)
export function follow(prev, level, dt, { beatsPassed = 0, bpb = 4, thread = true } = {}) {
  const s = { ...prev }, d = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
  if (!Number.isFinite(level)) { s.rel = LEVEL.NONE; s.quiet = false; s.quietBeats = 0; s.thread = false; }
  else {
    const l = clamp01(level);
    s.loud = s.loud === null ? l : s.loud + (l - s.loud) * (1 - Math.exp(-d / LEVEL.SMOOTH));
    s.peak = s.loud >= s.peak ? s.loud : s.peak + (s.loud - s.peak) * (1 - Math.exp(-d / LEVEL.PEAK_FALL));
    s.rel = s.loud < LEVEL.SILENT ? 0 : clamp01(1 - (s.peak - s.loud) / LEVEL.RANGE);
    s.quiet = s.rel < LEVEL.QUIET;
    s.quietBeats = s.quiet ? s.quietBeats + Math.max(0, Number.isFinite(beatsPassed) ? beatsPassed : 0) : 0;
    s.thread = thread && s.quiet && s.quietBeats >= LEVEL.THREAD_BARS * bpb;
  }
  s.fast += (s.rel - s.fast) * (1 - Math.exp(-d / FLOOD.FAST));
  s.slow += (Math.min(s.rel, s.slow + 0.02) - s.slow) * (1 - Math.exp(-d / FLOOD.SLOW));
  s.flood = s.fast > FLOOD.HI && s.slow < FLOOD.LO;
  if (s.flood) s.slow = 0.5;
  return s;
}
// what the pour does with it: the flow asked for, and the film's life (the knob's, or fast while it drains)
export const flowFrom = f => (f.thread ? Math.max(LEVEL.THREAD, flowOf(f.rel)) : flowOf(f.rel));
export const tauFrom = (f, tau) => (f.quiet && !f.thread ? tau * 0.055 : tau);

// the camera: one framing for eight bars, a two-bar glide to the next. yaw 0 looks at the face from the front.
// beats: the camera's own clock (host/camera-kit.js cameraClock), so a jump of the beat clock does not throw it
export const SHOTS = [
  { yaw: 0.42, pitch: 0.10, dist: 4.0, y: 1.06 }, { yaw: -0.34, pitch: 0.02, dist: 2.5, y: 1.56 },
  { yaw: -0.95, pitch: 0.16, dist: 3.3, y: 1.10 }, { yaw: 0.16, pitch: 0.34, dist: 3.7, y: 0.92 },
  { yaw: 0.78, pitch: -0.03, dist: 2.7, y: 1.42 }, { yaw: 0.0, pitch: 0.07, dist: 3.0, y: 1.25 }];
export function cameraAt({ beats = 0, near = 0.5, aspect = 16 / 9, bpb = 4 }) {
  const len = 8 * bpb, n = Math.floor(beats / len), s = k => SHOTS[((k % SHOTS.length) + SHOTS.length) % SHOTS.length], a = s(n - 1), b = s(n), t = n <= 0 ? 1 : smooth((beats - n * len) / (2 * bpb));
  const q = k => lerp(a[k], b[k], t), yaw = q('yaw') + 0.10 * Math.sin(beats / 41 * 6.283), pitch = clamp(q('pitch'), -0.06, 1.2);
  const dist = q('dist') * 2 ** (1.1 * (0.5 - val(near))) * Math.max(1, 0.82 / aspect), at = [0, q('y'), 0.05];
  const cp = Math.cos(pitch), eye = [at[0] + dist * cp * Math.sin(yaw), Math.max(0.12, at[1] + dist * Math.sin(pitch)), at[2] + dist * cp * Math.cos(yaw)];
  return { eye, at, focal: 2.35, aspect, dist, ...basis(eye, at) };
}
export function basis(eye, at) {
  const f = norm(sub(at, eye)), r = norm([-f[2], 0, f[0]]), u = cross(r, f); return { fwd: f, right: r, up: u };
}
export const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
// the view and projection matrix, column-major (the prototype's proj)
export function viewProj(cam) {
  const n = 0.1, f = 30, F = cam.focal, z = cam.fwd.map(x => -x), e = cam.eye, r = cam.right, u = cam.up, d = dot, a = (f + n) / (n - f), b = 2 * f * n / (n - f), sx = F / Math.max(cam.aspect, 0.01), V = [r[0], u[0], z[0], 0, r[1], u[1], z[1], 0, r[2], u[2], z[2], 0, -d(r, e), -d(u, e), -d(z, e), 1], o = new Float32Array(16);
  for (let c = 0; c < 4; c++) { o[c * 4] = V[c * 4] * sx; o[c * 4 + 1] = V[c * 4 + 1] * F; o[c * 4 + 2] = V[c * 4 + 2] * a + V[c * 4 + 3] * b; o[c * 4 + 3] = -V[c * 4 + 2]; } return o;
}

// ---- the file
// Blender's .glb (tools/blender/51-bust.py): float positions and normals, the baked light 16-bit in COLOR_0, 32-bit
// triangles. Read by the packer only
export function readGlb(buf) {
  const d = new DataView(buf); if (d.getUint32(0, true) !== 0x46546c67) throw new Error('not a .glb file');
  const n = d.getUint32(12, true), j = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n))), at = 20 + n + 8, p = j.meshes[0].primitives[0];
  const T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }, C = { SCALAR: 1, VEC3: 3, VEC4: 4 };
  const get = i => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], A = T[a.componentType], o = at + (v.byteOffset || 0) + (a.byteOffset || 0), m = a.count * C[a.type]; return new A(buf.slice(o, o + m * A.BYTES_PER_ELEMENT)); };
  return { pos: get(p.attributes.POSITION), nor: get(p.attributes.NORMAL), light: get(p.attributes.COLOR_0), index: get(p.indices) };
}
// the packed file (tools/blender/51-pack.mjs): a standard glTF that a viewer opens (KHR_mesh_quantization):
//   POSITION  uint16 x3 (stride 8), dequantized by the node's translation and scale (the bounds, 37.5 um steps)
//   NORMAL    int8 x3 normalized (stride 4)
//   COLOR_0   uint8 x4 normalized: the baked light (r key, g rim, b occlusion), already smoothed three rounds over the
//             neighbours as the prototype did at load
//   indices   uint32 (135,990 vertices: too many for 16 bits)
//   extras    { drips: [[vertex, landing vertex], ...] } the 40 places where drips hang, worked out by the packer
// Returns float arrays, as the prototype's readGlb did, and the light 0..1 (3 a vertex)
const COMPONENT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
export function glbParts(buf) {
  const d = new DataView(buf); if (buf.byteLength < 28 || d.getUint32(0, true) !== 0x46546c67) throw new Error('51 liquid face: not a .glb file');
  if (d.getUint32(8, true) !== buf.byteLength) throw new Error('51 liquid face: the .glb is cut short');
  const n = d.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n))), bin = 20 + n + 8;
  // one typed view per accessor, copied out of its interleaved buffer view
  const get = i => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], A = COMPONENT[a.componentType], w = WIDTH[a.type], size = A.BYTES_PER_ELEMENT, stride = v.byteStride || size * w, o = bin + (v.byteOffset || 0) + (a.byteOffset || 0), out = new A(a.count * w);
    if (stride === size * w) { out.set(new A(buf.slice(o, o + out.byteLength))); return out; }
    const all = new A(buf.slice(o, o + stride * (a.count - 1) + size * w)), step = stride / size;
    for (let k = 0; k < a.count; k++) for (let c = 0; c < w; c++) out[k * w + c] = all[k * step + c];
    return out;
  };
  return { json, get };
}
export function readFace(buf) {
  const { json, get } = glbParts(buf), p = json.meshes[0].primitives[0], node = json.nodes.find(x => x.mesh === 0) || {};
  const t = node.translation || [0, 0, 0], s = node.scale || [1, 1, 1];
  const q = get(p.attributes.POSITION), nq = get(p.attributes.NORMAL), lq = get(p.attributes.COLOR_0), index = get(p.indices), n = q.length / 3;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), light = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    pos[i * 3 + k] = t[k] + q[i * 3 + k] * s[k];
    nor[i * 3 + k] = Math.max(nq[i * 3 + k] / 127, -1);
    light[i * 3 + k] = lq[i * 4 + k] / 255;
  }
  const drips = ((json.extras && json.extras.drips) || []).map(([i, land]) => ({ i, p: [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], land, y: pos[land * 3 + 1] }));
  return { n, pos, nor, light, index: index instanceof Uint32Array ? index : Uint32Array.from(index), drips, extras: json.extras || {} };
}

// ---- the neighbours: each vertex's, at most eight, always mutual: what flows out of one arrives in the other.
// The prototype's rule (kept as the reference the test checks against): every edge of the mesh, shortest first, taken
// while both ends have room for it. A global sort of 400,000 edges: 290-390 ms in node, too long for one frame
export function neighbours(pos, index) {
  const n = pos.length / 3, seen = new Set(), E = [];
  for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
    let a = index[t + k], b = index[t + (k + 1) % 3]; if (a > b) [a, b] = [b, a]; const key = a * n + b; if (seen.has(key)) continue; seen.add(key);
    E.push([a, b, Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2])]);
  }
  E.sort((p, q) => p[2] - q[2]);
  const out = new Int32Array(n * 8).fill(-1), c = new Uint8Array(n);
  for (const [a, b] of E) if (c[a] < 8 && c[b] < 8) { out[a * 8 + c[a]++] = b; out[b * 8 + c[b]++] = a; }
  return out;
}
// The same answer when no vertex has more than eight edges (the shipped mesh: 3 to 8), in slices: each vertex's edges
// put in its own eight slots in the order the triangles first name them, then sorted shortest first in place (an
// insertion sort, stable, so ties keep the order the global sort kept). 27-32 ms in node. step(ms) works for at most
// ms milliseconds (Infinity: to the end) and returns true when done; result is the table, or null when a vertex has more
// than eight edges (then the caller uses neighbours(), whose cap drops the longest)
export function neighbourJob(pos, index, now = () => performance.now()) {
  const n = pos.length / 3, out = new Int32Array(n * 8).fill(-1), c = new Uint8Array(n), L = new Float64Array(8), I = new Int32Array(8);
  let t = 0, i = 0, over = false, done = false;
  const put = (a, j) => { const o = a * 8; for (let k = 0; k < c[a]; k++) if (out[o + k] === j) return true; if (c[a] === 8) return false; out[o + c[a]++] = j; return true; };
  function sortOne(v) {
    const o = v * 8, q = c[v];
    for (let k = 0; k < q; k++) { const j = out[o + k]; I[k] = j; L[k] = Math.hypot(pos[v * 3] - pos[j * 3], pos[v * 3 + 1] - pos[j * 3 + 1], pos[v * 3 + 2] - pos[j * 3 + 2]); }
    for (let x = 1; x < q; x++) { const l = L[x], j = I[x]; let y = x - 1; while (y >= 0 && L[y] > l) { L[y + 1] = L[y]; I[y + 1] = I[y]; y--; } L[y + 1] = l; I[y + 1] = j; }
    for (let k = 0; k < q; k++) out[o + k] = I[k];
  }
  return {
    step(ms = Infinity) {
      if (done) return true;
      const end = now() + ms;
      while (t < index.length && !over) {
        const stop = Math.min(index.length, t + 3 * 4096);
        for (; t < stop; t += 3) for (let k = 0; k < 3; k++) { const a = index[t + k], j = index[t + (k + 1) % 3]; if (!put(a, j) || !put(j, a)) { over = true; break; } }
        if (over || now() >= end) break;
      }
      if (over) { done = true; return true; }
      if (t < index.length) return false;
      while (i < n) { const stop = Math.min(n, i + 8192); for (; i < stop; i++) sortOne(i); if (i < n && now() >= end) return false; }
      done = true; return true;
    },
    get done() { return done; },
    get result() { return done && !over ? out : null; },
  };
}
// the baked light, with its grain smoothed out over the neighbours: three rounds, the prototype's build(). The packer
// runs it once and stores the result 8-bit (light: 4 a vertex, 0..1)
export function smoothLight(light, nb, n, stride = 4) {
  let L = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) L[i * 3 + k] = light[i * stride + k];
  for (let r = 0; r < 3; r++) { const Q = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { let s = L[i * 3 + k] * 2, w = 2; for (let q = 0; q < 8; q++) { const j = nb[i * 8 + q]; if (j >= 0) { s += L[j * 3 + k]; w++; } } Q[i * 3 + k] = s / w; } L = Q; }
  return L;
}
// the bare shape is not equally smooth everywhere: where it holds more paint back, the front lags and tongues form (the
// position texture's w, the prototype's grip)
export function grip(x, y, z) {
  const a = Math.atan2(x, z), f = Math.sin(a * 9 + 1.3 * Math.sin(a * 4 + y * 2)) * 0.5 + Math.sin(a * 17 + 2 + y * 1.5) * 0.3 + Math.sin(x * 23 + z * 19) * 0.2;
  return 1 + (y > 0.02 ? 0.34 : 0.15) * f;
}
// the highest point of the shape over each cell of the ground: where a pour from above lands
export const MAP = { n: 128, r: 1.3 };
export function topMap(pos) {
  const m = new Float32Array(MAP.n * MAP.n).fill(-9);
  for (let i = 0; i < pos.length; i += 3) { const x = Math.floor((pos[i] / MAP.r + 1) / 2 * MAP.n), z = Math.floor((pos[i + 2] / MAP.r + 1) / 2 * MAP.n), k = z * MAP.n + x; if (x >= 0 && z >= 0 && x < MAP.n && z < MAP.n && pos[i + 1] > m[k]) m[k] = pos[i + 1]; }
  return m;
}
export function topAt(m, x, z) {
  const u = Math.floor((x / MAP.r + 1) / 2 * MAP.n), v = Math.floor((z / MAP.r + 1) / 2 * MAP.n);
  return u < 0 || v < 0 || u >= MAP.n || v >= MAP.n ? -9 : m[v * MAP.n + u];
}
// where drips hang: low points (chin, nose, ear lobes) and places along the bust's lower edge, with where each lands.
// The packer runs it and stores the answer in the file (25 ms: not worth doing at load)
const CHIN = 1.05;
export function dripPlaces(pos, nor, nb, max = 40) {
  const n = pos.length / 3, C = [];
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], ny = nor[i * 3 + 1], r = Math.hypot(x, z); if (y < 0.36 || ny > -0.05) continue;
    let low = true; for (let k = 0; k < 8 && low; k++) { const j = nb[i * 8 + k]; if (j >= 0) { if (pos[j * 3 + 1] < y) low = false; else for (let q = 0; q < 8; q++) { const l = nb[j * 8 + q]; if (l >= 0 && pos[l * 3 + 1] < y - 1e-6) { low = false; break; } } } }
    if (low) C.push([i, 3 + (ny < -0.5 ? 1 : 0)]); else if (y < 0.72 && ny < -0.12 && ny > -0.62 && r > (z > 0 ? 0.24 : 0.36)) C.push([i, r]);
    else if (y > 1.02 && y < CHIN && ny < -0.45 && z > 0.42) C.push([i, 2 + z]);
  }
  C.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const out = [];
  for (const [i, s] of C) {
    if (out.length >= max) break; const p = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], gap = s >= 2 ? 0.10 : 0.115;
    if (out.some(o => Math.hypot(o.p[0] - p[0], o.p[1] - p[1], o.p[2] - p[2]) < gap)) continue;
    let y = -9, land = -1; for (let j = 0; j < n; j++) if (pos[j * 3 + 1] < p[1] - 0.12 && pos[j * 3 + 1] > y && Math.abs(pos[j * 3] - p[0]) < 0.012 && Math.abs(pos[j * 3 + 2] - p[2]) < 0.012) { y = pos[j * 3 + 1]; land = j; }
    if (land >= 0) out.push({ i, p, land, y });
  }
  return out;
}
