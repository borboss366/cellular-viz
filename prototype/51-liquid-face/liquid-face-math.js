// 51 · Liquid Face: the numbers. No DOM, no GL: node can test all of it.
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

// where the pour goes, one place a bar: (x, z) over the head. The face looks to +z
export const PLACES = [[0.02, 0.30], [-0.16, 0.24], [0.20, 0.10], [0.0, 0.42], [-0.50, -0.10], [0.13, 0.36], [-0.05, -0.08], [0.50, -0.10], [-0.24, 0.12]];
export function placeAt(beats, seed, bpb = 4) {
  const bar = Math.floor(beats / bpb), at = n => { const p = PLACES[(((n + seed) % PLACES.length) + PLACES.length) % PLACES.length]; return [p[0] + 0.05 * (rnd(seed, n, 1) - 0.5), p[1] + 0.05 * (rnd(seed, n, 2) - 0.5)]; };
  const a = at(bar - 1), b = at(bar), t = smooth((beats - bar * bpb) / 2.5);
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
}
export const colourAt = (beats, shift = 0, bpb = 4) => ((Math.floor(beats / (COLOUR_BARS * bpb)) + shift) % 4 + 4) % 4;

export const pourRate = v => 0.0042 * 2 ** (3 * (val(v) - 0.5));      // volume a second at full energy
export const runny = v => 2 ** (3 * (val(v) - 0.5));                  // mobility, times the middle's
export const lastTau = v => 55 * 2 ** (4 * (val(v) - 0.5));           // seconds a film lasts
export const dripOf = v => 2 ** (3 * (val(v) - 0.5));
// how much of the full pour the music asks for: nothing below a whisper, all of it when loud
export const flowOf = level => { const l = clamp01(level); return l < 0.06 ? 0 : 0.10 + 0.90 * smooth((l - 0.06) / 0.62); };
export const kickEnv = ages => Math.min(1.5, ages.reduce((s, a) => s + (a >= 0 ? Math.min(1, a / 0.02) * Math.exp(-a / BEAT.TAU) : 0), 0));

// the camera: one framing for eight bars, a two-bar glide to the next. yaw 0 looks at the face from the front
export const SHOTS = [
  { yaw: 0.42, pitch: 0.10, dist: 4.0, y: 1.06 }, { yaw: -0.34, pitch: 0.02, dist: 2.5, y: 1.56 },
  { yaw: -0.95, pitch: 0.16, dist: 3.3, y: 1.10 }, { yaw: 0.16, pitch: 0.34, dist: 3.7, y: 0.92 },
  { yaw: 0.78, pitch: -0.03, dist: 2.7, y: 1.42 }, { yaw: 0.0, pitch: 0.07, dist: 3.0, y: 1.25 }];
export function cameraAt({ beats = 0, near = 0.5, turn = 0, tilt = 0, aspect = 16 / 9, bpb = 4, seed = 1 }) {
  const len = 8 * bpb, n = Math.floor(beats / len), s = k => SHOTS[((k % SHOTS.length) + SHOTS.length) % SHOTS.length], a = s(n - 1), b = s(n), t = n <= 0 ? 1 : smooth((beats - n * len) / (2 * bpb));
  const q = k => lerp(a[k], b[k], t), yaw = q('yaw') + 0.10 * Math.sin(beats / 41 * 6.283) + turn, pitch = clamp(q('pitch') + tilt, -0.06, 1.2);
  const dist = q('dist') * 2 ** (1.1 * (0.5 - val(near))) * Math.max(1, 0.82 / aspect), at = [0, q('y'), 0.05];
  const cp = Math.cos(pitch), eye = [at[0] + dist * cp * Math.sin(yaw), Math.max(0.12, at[1] + dist * Math.sin(pitch)), at[2] + dist * cp * Math.cos(yaw)];
  return { eye, at, focal: 2.35, aspect, ...basis(eye, at) };
}
export function basis(eye, at) {
  const f = norm(sub(at, eye)), r = norm([-f[2], 0, f[0]]), u = cross(r, f); return { fwd: f, right: r, up: u };
}
export const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };

// a .glb with one mesh: positions, normals, colour (the baked light), triangles
export function readGlb(buf) {
  const d = new DataView(buf); if (d.getUint32(0, true) !== 0x46546c67) throw new Error('not a .glb file');
  const n = d.getUint32(12, true), j = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, n))), at = 20 + n + 8, p = j.meshes[0].primitives[0];
  const T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }, C = { SCALAR: 1, VEC3: 3, VEC4: 4 };
  const get = i => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], A = T[a.componentType], o = at + (v.byteOffset || 0) + (a.byteOffset || 0), m = a.count * C[a.type]; return new A(buf.slice(o, o + m * A.BYTES_PER_ELEMENT)); };
  return { pos: get(p.attributes.POSITION), nor: get(p.attributes.NORMAL), light: get(p.attributes.COLOR_0), index: get(p.indices) };
}
// each vertex's neighbours, at most eight, always mutual: what flows out of one arrives in the other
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
// where drips hang: low points (chin, nose, ear lobes) and places along the bust's lower edge, with where each lands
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
