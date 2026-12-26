// 49 · Cake Three (Carbon): pure 3D geometry, procedural texture maps, and camera/piece pose maths for the three.js
// strawberry cake (#551 like-for-like comparison). Runs in plain Node with zero DOM or WebGL dependencies so
// qa/runner/test/carbon49.test.mjs can check triangle winding, wedge bounds, seamless stage transitions, and textures.
// Choreography (the 80-beat cycle, cuts, cracks, hops, squash, crumbs, and Oklab palettes) comes directly from
// experiments/35-strawberry-cake-math.mjs.
import { BASE_Y, PLATE_R, clamp01, clampN, smooth, hash2, unit } from './35-strawberry-cake-math.mjs';

export const CAKE_R = 1.0;
export const CAKE_H = 0.9;
export const BEVEL_R = 0.064;
export const PHI0 = -Math.PI / 2;   // first cut runs along x = 0
export const PIVOT_Z = -0.95;       // back hinge for the n = 2 book-opening halves
export const ROSETTE_N = 16;
export const ROSETTE_R = 0.805;
export const BERRY_N = 4;
export const BERRY_R = 0.42;

const TAU = Math.PI * 2;

// ---------------------------------------------------------------- deterministic 2D/3D value noise (no Math.sin hash)
function hash3(ix, iy, iz, seed) {
  const h = hash2(hash2(ix * 73856093 ^ iy * 19349663, iz * 83492791), seed);
  return h / 4294967296;
}

export function valueNoise2(x, y, seed = 1, periodX = 0, periodY = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const wx = i => (periodX > 0 ? ((i % periodX) + periodX) % periodX : i);
  const wy = i => (periodY > 0 ? ((i % periodY) + periodY) % periodY : i);
  const x0 = wx(xi), x1 = wx(xi + 1), y0 = wy(yi), y1 = wy(yi + 1);
  const a = unit(x0 * 3747 + y0 * 66826, seed);
  const b = unit(x1 * 3747 + y0 * 66826, seed);
  const c = unit(x0 * 3747 + y1 * 66826, seed);
  const d = unit(x1 * 3747 + y1 * 66826, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

export function fbm2(x, y, seed = 1, octaves = 4, periodX = 0, periodY = 0) {
  let sum = 0, amp = 0.5, norm = 0, fx = 1, fy = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise2(x * fx, y * fy, seed + o * 97, periodX * fx, periodY * fy);
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

// Cellular Worley distance (0 at pore center .. ~1 between pores) for airy sponge cake crumb holes
function crumbCells2(x, y, seed = 1) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let best = 4;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = xi + dx, cy = yi + dy;
      const px = cx + 0.15 + 0.7 * hash3(cx, cy, 3, seed);
      const py = cy + 0.15 + 0.7 * hash3(cx, cy, 11, seed);
      const dd = Math.hypot(x - px, y - py);
      if (dd < best) best = dd;
    }
  }
  return best;
}

// ---------------------------------------------------------------- camera, piece transforms, and topping ownership
// Matches 35-strawberry-cake's focal length across both 16:9 stage projectors and narrow portrait screens
export function fovOf(aspect) {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  const fl = a >= 1 ? Math.min(2.0, 1.2 * a) : 1.45 * a;
  return 2 * Math.atan(0.5 / fl) * (180 / Math.PI);
}

export function cameraPose(cam, mirrorY = BASE_Y) {
  const [az, el, dist, ty] = cam;
  const tx = 0, tz = -0.1;
  const ce = Math.cos(el);
  const px = tx + dist * Math.sin(az) * ce;
  const py = ty + dist * Math.sin(el);
  const pz = tz + dist * Math.cos(az) * ce;
  return {
    pos: [px, py, pz],
    target: [tx, ty, tz],
    reflPos: [px, 2 * mirrorY - py, pz],
    reflTarget: [tx, 2 * mirrorY - ty, tz],
  };
}

// Forward world placement of wedge k of n from 35-strawberry-cake-math's stateAt().pieces
export function piecePose(n, k, pieces) {
  const w = TAU / n;
  const a0 = PHI0 + k * w, a1 = a0 + w, bm = a0 + 0.5 * w;
  const slide = pieces[4 * k], turn = pieces[4 * k + 1], hop = pieces[4 * k + 2];
  const sy = clampN(pieces[4 * k + 3] || 1, 0.4, 2.0), sxz = 1 / Math.sqrt(sy);
  const slideX = slide * Math.cos(bm), slideZ = slide * Math.sin(bm);
  const y = BASE_Y + hop;
  // Local qs is scaled by (sxz, sy, sxz), rotated by +turn about (0, 0, PIVOT_Z), then translated by (slideX, y, slideZ).
  // Expanding R_y(turn) * (p - piv) + piv + slide gives a single rigid root position + rotation + child scale:
  const c = Math.cos(turn), s = Math.sin(turn);
  const rootX = slideX - s * PIVOT_Z;
  const rootZ = slideZ + (1 - c) * PIVOT_Z;
  return { a0, a1, bm, slide, turn, hop, y, sy, sxz, rootPos: [rootX, y, rootZ], rootRotY: turn, scale: [sxz, sy, sxz] };
}

// Outer cake radius as a function of y in [0, CAKE_H], including subtle spatula texture and the rounded top shoulder
export function cakeOuterRadius(y) {
  const yy = clampN(y, 0, CAKE_H);
  const wallTop = CAKE_H - BEVEL_R;
  const ripple = 0.0011 * Math.sin(yy * 14.0) * smooth(0.10, 0.78, yy / CAKE_H) * (1 - smooth(0.82, 0.94, yy / CAKE_H));
  if (yy <= wallTop) return CAKE_R + ripple;
  const dy = yy - wallTop;
  return CAKE_R - BEVEL_R + Math.sqrt(Math.max(0, BEVEL_R * BEVEL_R - dy * dy));
}

// 16 rosettes centered on 16th-wedge bisectors: every stage 2, 4, 8, 16 owns exact whole rosettes at identical angles
export function rosettesForWedge(n, k) {
  const perWedge = ROSETTE_N / n;
  const out = [];
  for (let j = 0; j < perWedge; j++) {
    const idx = k * perWedge + j;
    const angle = PHI0 + (idx + 0.5) * (TAU / ROSETTE_N);
    out.push({
      idx,
      angle,
      x: Math.cos(angle) * ROSETTE_R,
      y: CAKE_H - 0.012,
      z: Math.sin(angle) * ROSETTE_R,
      twist: (idx % 2) * 0.35,
    });
  }
  return out;
}

// 4 strawberries at PI/4 + m * PI/2. Whole on n = 2, 4; split cleanly along their radial symmetry plane on n = 8, 16!
function normAngleFromPhi0(a) {
  return (((a - PHI0) % TAU) + TAU) % TAU;
}

export function berriesForWedge(n, k) {
  const w = TAU / n;
  const u0 = k * w, u1 = (k + 1) * w;
  const eps = 1e-6;
  const out = [];
  for (let m = 0; m < BERRY_N; m++) {
    const angle = Math.PI * 0.25 + m * Math.PI * 0.5;
    const u = normAngleFromPhi0(angle);
    const x = Math.cos(angle) * BERRY_R;
    const z = Math.sin(angle) * BERRY_R;
    const y = CAKE_H - 0.001;
    // Oriented radially so local +X points outward along `angle` and local +Z points along +theta;
    // Three.js rotation.y = -angle maps local (lx, ly, lz) -> (lx*cos(a) - lz*sin(a), ly, lx*sin(a) + lz*cos(a)),
    // so local +Z is (-sin(a), 0, cos(a)) = +theta!
    const rotY = -angle;
    if (u > u0 + eps && u < u1 - eps) {
      out.push({ m, mode: 'whole', angle, x, y, z, rotY });
    } else if (Math.abs(u - u1) <= eps || (k === n - 1 && Math.abs(u - TAU) <= eps)) {
      // Cut plane is at the upper boundary a1 of wedge k: wedge k lies on theta <= angle, i.e. localZ <= 0 ('left')
      out.push({ m, mode: 'left', angle, x, y, z, rotY });
    } else if (Math.abs(u - u0) <= eps) {
      // Cut plane is at the lower boundary a0 of wedge k: wedge k lies on theta >= angle, i.e. localZ >= 0 ('right')
      out.push({ m, mode: 'right', angle, x, y, z, rotY });
    }
  }
  return out;
}

// ---------------------------------------------------------------- procedural FrontSide geometry builders
// Frosted outer shell of wedge k of n (bottom cap + ribbed buttercream wall + rounded shoulder + top frosted deck).
// Normals depend only on (profile step, world theta) so closed seams at open = 0 have zero shading discontinuity.
export function buildWedgeShellData(n, k) {
  const w = TAU / n;
  const a0 = PHI0 + k * w;
  const aSegs = Math.max(6, Math.round(64 / n));
  const wallTop = CAKE_H - BEVEL_R;

  // Profile [r, y, nr, ny, vTex] from bottom center -> outer wall -> bevel -> top center
  const prof = [
    [0, 0, 0, -1, 0],
    [CAKE_R * 0.55, 0, 0, -1, 0.08],
    [CAKE_R - 0.02, 0, 0, -1, 0.14],
  ];
  const wallSteps = 14;
  for (let i = 0; i <= wallSteps; i++) {
    const t = i / wallSteps;
    const y = t * wallTop;
    const r = cakeOuterRadius(y);
    const eps = 0.004;
    const dr = (cakeOuterRadius(Math.min(wallTop, y + eps)) - cakeOuterRadius(Math.max(0, y - eps))) / (2 * eps);
    const inv = 1 / Math.hypot(1, dr);
    prof.push([r, y, inv, -dr * inv, 0.16 + 0.56 * t]);
  }
  const bevSteps = 7;
  for (let i = 1; i <= bevSteps; i++) {
    const phi = (i / bevSteps) * (Math.PI * 0.5);
    const r = CAKE_R - BEVEL_R + BEVEL_R * Math.cos(phi);
    const y = wallTop + BEVEL_R * Math.sin(phi);
    prof.push([r, y, Math.cos(phi), Math.sin(phi), 0.72 + 0.13 * (i / bevSteps)]);
  }
  prof.push([CAKE_R * 0.52, CAKE_H, 0, 1, 0.92]);
  prof.push([0, CAKE_H, 0, 1, 1.0]);

  const P = prof.length;
  const cols = aSegs + 1;
  const pos = new Float32Array(P * cols * 3);
  const nor = new Float32Array(P * cols * 3);
  const uv = new Float32Array(P * cols * 2);
  let vi = 0, ui = 0;
  for (let p = 0; p < P; p++) {
    const [r, y, nr, ny, vTex] = prof[p];
    for (let t = 0; t <= aSegs; t++) {
      const th = a0 + (t / aSegs) * w;
      const c = Math.cos(th), s = Math.sin(th);
      pos[vi] = r * c; pos[vi + 1] = y; pos[vi + 2] = r * s;
      nor[vi] = nr * c; nor[vi + 1] = ny; nor[vi + 2] = nr * s;
      vi += 3;
      uv[ui] = ((th - PHI0) / TAU) * 4.0;
      uv[ui + 1] = vTex * 2.0;
      ui += 2;
    }
  }
  const idx = [];
  for (let p = 0; p < P - 1; p++) {
    const r0 = prof[p][0], r1 = prof[p + 1][0];
    for (let t = 0; t < aSegs; t++) {
      const A = p * cols + t, B = (p + 1) * cols + t, C = B + 1, D = A + 1;
      if (r0 > 1e-6) idx.push(A, B, D);
      if (r1 > 1e-6) idx.push(D, B, C);
    }
  }
  return { position: pos, normal: nor, uv, index: new Uint32Array(idx) };
}

// Smooth jam meniscus height at height y and radial fraction u, giving the two strawberry jam stripes real 3D bead
function jamBulge(u, y) {
  if (u > 0.925 || y > CAKE_H - 0.068 || y < 0.04) return 0;
  const b1 = Math.max(0, 1 - ((y - 0.315) / 0.044) ** 2);
  const b2 = Math.max(0, 1 - ((y - 0.635) / 0.044) ** 2);
  const edge = Math.sin(Math.PI * clamp01(u / 0.925));
  return 0.0075 * Math.max(b1, b2) * edge;
}

// Two vertical radial cut planes (theta = a0 and theta = a1) for wedge k of n, FrontSide outward-wound
export function buildWedgeCutData(n, k) {
  const w = TAU / n;
  const a0 = PHI0 + k * w, a1 = a0 + w;
  const rSegs = 14, ySegs = 28;
  const cols = rSegs + 1, rows = ySegs + 1;
  const perFace = cols * rows;
  const pos = new Float32Array(2 * perFace * 3);
  const nor = new Float32Array(2 * perFace * 3);
  const uv = new Float32Array(2 * perFace * 2);
  const idx = [];

  for (let side = 0; side < 2; side++) {
    const th = side === 0 ? a0 : a1;
    const c = Math.cos(th), s = Math.sin(th);
    // Outward normal of cut face: at a0 points toward -theta (sin, 0, -cos); at a1 points toward +theta (-sin, 0, cos)
    const nx = side === 0 ? s : -s;
    const nz = side === 0 ? -c : c;
    const baseV = side * perFace;

    for (let iy = 0; iy <= ySegs; iy++) {
      const v = iy / ySegs;
      const y = v * CAKE_H;
      const rMax = cakeOuterRadius(y);
      for (let ir = 0; ir <= rSegs; ir++) {
        const u = ir / rSegs;
        const r = u * rMax;
        // Bulge stays <= 0 when closed? No: tuck bulge slightly at u=0/1 and keep <= half crack width, or zero at boundary
        // Wait: when open === 0, opposing faces touch at the plane; keeping bulge tiny (<= 0.004) inside the interior
        // never pokes through the outer shell (u <= 0.925 < 1.0)!
        const b = jamBulge(u, y) * 0.5;
        const epsY = 0.005;
        const dbdy = (jamBulge(u, Math.min(CAKE_H, y + epsY)) - jamBulge(u, Math.max(0, y - epsY))) / (2 * epsY) * 0.5;
        const len = Math.hypot(1, dbdy);
        const k3 = (baseV + iy * cols + ir) * 3;
        const k2 = (baseV + iy * cols + ir) * 2;
        pos[k3] = r * c + nx * b;
        pos[k3 + 1] = y;
        pos[k3 + 2] = r * s + nz * b;
        nor[k3] = nx / len;
        nor[k3 + 1] = -dbdy / len;
        nor[k3 + 2] = nz / len;
        uv[k2] = clamp01(r / CAKE_R);
        uv[k2 + 1] = v;
      }
    }
    for (let iy = 0; iy < ySegs; iy++) {
      for (let ir = 0; ir < rSegs; ir++) {
        const A = baseV + iy * cols + ir, B = A + 1, D = A + cols, C = D + 1;
        if (side === 0) {
          idx.push(A, D, C, A, C, B);
        } else {
          idx.push(A, B, C, A, C, D);
        }
      }
    }
  }
  return { position: pos, normal: nor, uv, index: new Uint32Array(idx) };
}

// Compute smooth area-weighted vertex normals for an indexed FrontSide triangle mesh
function computeNormals(pos, index) {
  const nor = new Float32Array(pos.length);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
    const abx = pos[b] - pos[a], aby = pos[b + 1] - pos[a + 1], abz = pos[b + 2] - pos[a + 2];
    const acx = pos[c] - pos[a], acy = pos[c + 1] - pos[a + 1], acz = pos[c + 2] - pos[a + 2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    nor[a] += nx; nor[a + 1] += ny; nor[a + 2] += nz;
    nor[b] += nx; nor[b + 1] += ny; nor[b + 2] += nz;
    nor[c] += nx; nor[c + 1] += ny; nor[c + 2] += nz;
  }
  for (let i = 0; i < nor.length; i += 3) {
    const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1;
    nor[i] /= l; nor[i + 1] /= l; nor[i + 2] /= l;
  }
  return nor;
}

// Piped 7-flute spiral buttercream star rosette (FrontSide, crisp flat bottom cap)
export function buildRosetteData() {
  const rings = 12, segs = 42, flutes = 7;
  const baseR = 0.098, height = 0.115;
  const pos = [], uv = [], idx = [];

  // Fluted outer crown: ring 0 is top peak (0, height, 0), rings 1..rings flare out to the base rim on y = 0
  for (let r = 0; r <= rings; r++) {
    for (let s = 0; s <= segs; s++) {
      const th = (s / segs) * TAU;
      if (r === 0) {
        pos.push(0, height, 0);
        uv.push(s / segs, 1);
      } else {
        const u = r / rings;   // 0 near tip .. 1 at base
        const twist = 1.9 * (1 - u);
        const wave = Math.cos(flutes * (th + twist));
        const rad = baseR * Math.sin(u * Math.PI * 0.54) * (1 + 0.15 * wave * Math.sin(u * Math.PI * 0.85));
        const y = height * ((1 - u) ** 1.35) + 0.011 * wave * u * (1 - u);
        pos.push(rad * Math.cos(th), Math.max(0, y), rad * Math.sin(th));
        uv.push(s / segs, 1 - u);
      }
    }
  }
  const cols = segs + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const A = r * cols + s, B = (r + 1) * cols + s, C = B + 1, D = A + 1;
      if (r > 0) idx.push(A, D, B);
      idx.push(D, C, B);
    }
  }
  const crownPos = new Float32Array(pos), crownIdx = new Uint32Array(idx);
  const crownNor = computeNormals(crownPos, crownIdx);

  // Separate bottom cap disk (normal strictly -Y so the sharp base rim is never averaged with the -Y cap)
  const allPos = [...pos], allNor = [...crownNor], allUv = [...uv], allIdx = [...idx];
  const centerV = allPos.length / 3;
  allPos.push(0, 0, 0); allNor.push(0, -1, 0); allUv.push(0.5, 0.5);
  for (let s = 0; s <= segs; s++) {
    const src = (rings * cols + s) * 3;
    allPos.push(pos[src], 0, pos[src + 2]);
    allNor.push(0, -1, 0);
    allUv.push(s / segs, 0);
  }
  for (let s = 0; s < segs; s++) {
    allIdx.push(centerV, centerV + 1 + s, centerV + 2 + s);
  }
  return {
    position: new Float32Array(allPos),
    normal: new Float32Array(allNor),
    uv: new Float32Array(allUv),
    index: new Uint32Array(allIdx),
  };
}

// Heart-conical strawberry radius profile at normalized height t in [0, 1] (0 base on frosting .. 1 tip)
function berryProfile(t) {
  const u = clamp01(t);
  const y = 0.004 + 0.225 * u;
  // Plump rounded base swelling at u ~ 0.28 to r = 0.116, tapering smoothly to a soft tip at u = 1
  const swell = Math.sin(Math.pow(u, 0.68) * Math.PI);
  const r = 0.118 * Math.pow(Math.max(0, swell), 0.72) * (1 - 0.18 * u);
  return [r, y];
}

// Sculpted strawberry mesh: mode = 'whole' | 'left' (localZ <= 0) | 'right' (localZ >= 0)
// Outer skin UVs use v in [0.02, 0.73]; sliced planar cap UVs use v in [0.77, 0.98]
export function buildStrawberryData(mode = 'whole') {
  const rings = 18, segs = mode === 'whole' ? 32 : 16;
  const th0 = mode === 'left' ? Math.PI : 0;          // left: sin(th) <= 0 (z <= 0); right: sin(th) >= 0 (z >= 0)
  const thSpan = mode === 'whole' ? TAU : Math.PI;
  const pos = [], uv = [], idx = [];

  for (let r = 0; r <= rings; r++) {
    const t = 1 - r / rings;   // r = 0 at top tip (t = 1) .. r = rings at bottom center (t = 0)
    const [rad0, y] = r === 0 ? [0, berryProfile(1)[1]] : r === rings ? [0, berryProfile(0)[1]] : berryProfile(t);
    for (let s = 0; s <= segs; s++) {
      const th = th0 + (s / segs) * thSpan;
      // Subtle achene seed dimples across the middle of the berry
      const dimple = r > 1 && r < rings - 1 ? -0.0028 * Math.pow(Math.max(0, Math.cos(th * 9 + r * 1.57) * Math.cos(t * 28)), 2) : 0;
      const rad = Math.max(0, rad0 + dimple);
      pos.push(rad * Math.cos(th), y, rad * Math.sin(th));
      uv.push((th / TAU) % 1, 0.02 + 0.71 * t);
    }
  }
  const cols = segs + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const A = r * cols + s, B = (r + 1) * cols + s, C = B + 1, D = A + 1;
      if (r > 0) idx.push(A, D, B);
      if (r < rings - 1) idx.push(D, C, B);
    }
  }
  const skinPos = new Float32Array(pos), skinIdx = new Uint32Array(idx);
  const skinNor = computeNormals(skinPos, skinIdx);

  if (mode === 'whole') {
    return { position: skinPos, normal: skinNor, uv: new Float32Array(uv), index: skinIdx };
  }

  // Planar sliced cap on z = 0 with sharp normal (0, 0, +1) for 'left' (since inside is z <= 0) or (0, 0, -1) for 'right'
  const capNz = mode === 'left' ? 1 : -1;
  const allPos = [...pos], allNor = [...skinNor], allUv = [...uv], allIdx = [...idx];
  const baseV = allPos.length / 3;
  const yMid = 0.5 * (berryProfile(0)[1] + berryProfile(1)[1]);
  allPos.push(0, yMid, 0);
  allNor.push(0, 0, capNz);
  allUv.push(0.5, 0.875);

  const perim = [];
  // +X half of profile (top -> bottom) then -X half of profile (bottom -> top), closed loop in XY plane
  for (let r = 0; r <= rings; r++) {
    const t = 1 - r / rings;
    const [rad, y] = r === 0 ? [0, berryProfile(1)[1]] : r === rings ? [0, berryProfile(0)[1]] : berryProfile(t);
    perim.push([rad, y, t]);
  }
  for (let r = rings - 1; r >= 1; r--) {
    const t = 1 - r / rings;
    const [rad, y] = berryProfile(t);
    perim.push([-rad, y, t]);
  }
  for (const [x, y, t] of perim) {
    allPos.push(x, y, 0);
    allNor.push(0, 0, capNz);
    allUv.push(clamp01(0.5 + x / 0.26), 0.77 + 0.21 * t);
  }
  // In XY, perim goes clockwise: (0, top) -> (+rad, mid) -> (0, bot) -> (-rad, mid).
  // cross(P_{i+1} - C, P_i - C) points along +Z; cross(P_i - C, P_{i+1} - C) points along -Z.
  const nP = perim.length;
  for (let i = 0; i < nP; i++) {
    const p0 = baseV + 1 + i, p1 = baseV + 1 + ((i + 1) % nP);
    if (capNz > 0) allIdx.push(baseV, p1, p0);
    else allIdx.push(baseV, p0, p1);
  }
  return {
    position: new Float32Array(allPos),
    normal: new Float32Array(allNor),
    uv: new Float32Array(allUv),
    index: new Uint32Array(allIdx),
  };
}

// 6-sepal curling green calyx leaf crown (solid 3D FrontSide thickness tapering to a natural sharp leaf margin,
// clipped cleanly with planar normals at z = 0 for half-berries)
export function buildCalyxData(mode = 'whole') {
  const segs = mode === 'whole' ? 48 : 24, rings = 5;
  const th0 = mode === 'left' ? Math.PI : 0;
  const thSpan = mode === 'whole' ? TAU : Math.PI;
  const thick = 0.013;
  const pos = [], uv = [], idx = [];

  const pointAt = (u, th, top) => {
    const star = 0.5 + 0.5 * Math.cos(th * 6);   // 6 sepals: peaks at th = 0, PI/3, 2PI/3, PI...
    const reach = 0.068 + 0.086 * Math.pow(star, 1.15);   // max 0.154 < 0.1607 16th-wedge bound, protruding 0.036 past berry
    const r = u * reach;
    const arch = 0.026 * Math.sin(u * Math.PI * 0.82) + 0.012 * u * u * star;
    const y = 0.003 + arch + (top ? thick * (1 - u) : 0);
    return [r * Math.cos(th), y, r * Math.sin(th)];
  };

  const cols = segs + 1;
  for (let side = 0; side < 2; side++) {
    const top = side === 0;
    for (let ir = 0; ir <= rings; ir++) {
      const u = ir / rings;
      for (let is = 0; is <= segs; is++) {
        const th = th0 + (is / segs) * thSpan;
        const [x, y, z] = pointAt(u, th, top);
        pos.push(x, y, z);
        uv.push(u, is / segs);
      }
    }
  }
  const topOff = 0, botOff = (rings + 1) * cols;
  for (let ir = 0; ir < rings; ir++) {
    for (let is = 0; is < segs; is++) {
      const A = topOff + ir * cols + is, B = A + cols, C = B + 1, D = A + 1;
      if (ir > 0) idx.push(A, D, B);
      idx.push(D, C, B);
      const a = botOff + ir * cols + is, b = a + cols, c = b + 1, d = a + 1;
      if (ir > 0) idx.push(a, b, d);
      idx.push(d, b, c);
    }
  }
  const bladePos = new Float32Array(pos), bladeIdx = new Uint32Array(idx);
  const bladeNor = computeNormals(bladePos, bladeIdx);
  if (mode === 'whole') {
    return { position: bladePos, normal: bladeNor, uv: new Float32Array(uv), index: bladeIdx };
  }

  // For half-berries, cap the two radial cut ribbons along z = 0 with dedicated sharp planar normals (0, 0, ±1)
  const capNz = mode === 'left' ? 1 : -1;
  const allPos = [...pos], allNor = [...bladeNor], allUv = [...uv], allIdx = [...idx];
  for (const endIs of [0, segs]) {
    const th = th0 + (endIs / segs) * thSpan;
    const base = allPos.length / 3;
    for (let ir = 0; ir <= rings; ir++) {
      const u = ir / rings;
      const [xt, yt] = pointAt(u, th, true);
      const [xb, yb] = pointAt(u, th, false);
      allPos.push(xt, yt, 0, xb, yb, 0);
      allNor.push(0, 0, capNz, 0, 0, capNz);
      allUv.push(u, 0.5, u, 0.5);
    }
    const flip = (capNz > 0) !== (Math.cos(th) < 0);
    for (let ir = 0; ir < rings; ir++) {
      const t0 = base + ir * 2, b0 = t0 + 1, t1 = t0 + 2, b1 = t0 + 3;
      if (flip) allIdx.push(t0, b1, t1, t0, b0, b1);
      else allIdx.push(t0, t1, b1, t0, b1, b0);
    }
  }
  return {
    position: new Float32Array(allPos),
    normal: new Float32Array(allNor),
    uv: new Float32Array(allUv),
    index: new Uint32Array(allIdx),
  };
}

// Revolved glazed porcelain plate (R = 1.9, well at y = BASE_Y = 0.05, raised rim with gold trim band at r = 1.80..1.855)
export function buildPlateData() {
  // Profile from top center -> inner well -> sloped rim -> outer lip -> foot ring -> bottom center (closed FrontSide)
  const prof = [
    [0.0, BASE_Y],
    [0.85, BASE_Y],
    [1.54, BASE_Y],
    [1.62, BASE_Y + 0.004],
    [1.76, BASE_Y + 0.024],
    [1.81, BASE_Y + 0.032],
    [1.855, BASE_Y + 0.037],
    [1.895, BASE_Y + 0.038],
    [1.91, BASE_Y + 0.028],
    [1.89, BASE_Y + 0.012],
    [1.72, 0.006],
    [1.52, 0.0],
    [1.44, 0.0],
    [1.38, 0.008],
    [0.0, 0.008],
  ];
  const segs = 72, P = prof.length, cols = segs + 1;
  const pos = [], uv = [], idx = [];
  for (let p = 0; p < P; p++) {
    const [r, y] = prof[p];
    for (let s = 0; s <= segs; s++) {
      const th = (s / segs) * TAU;
      pos.push(r * Math.cos(th), y, r * Math.sin(th));
      uv.push(r / PLATE_R, s / segs);
    }
  }
  // Profile goes from top center (+r) -> outer lip (-y, -r) -> bottom center: cross(T_th, dP/dp) points OUTWARD!
  for (let p = 0; p < P - 1; p++) {
    const r0 = prof[p][0], r1 = prof[p + 1][0];
    for (let s = 0; s < segs; s++) {
      const A = p * cols + s, B = (p + 1) * cols + s, C = B + 1, D = A + 1;
      if (r0 > 1e-6) idx.push(A, D, B);
      if (r1 > 1e-6) idx.push(D, C, B);
    }
  }
  const position = new Float32Array(pos), index = new Uint32Array(idx);
  return { position, normal: computeNormals(position, index), uv: new Float32Array(uv), index };
}

// Separate thin metallic gold trim ring sitting flush on the plate's rim (r = 1.795 .. 1.858)
export function buildGoldRimData() {
  const prof = [
    [1.792, BASE_Y + 0.0292],
    [1.825, BASE_Y + 0.0344],
    [1.860, BASE_Y + 0.0381],
    [1.860, BASE_Y + 0.0355],
    [1.792, BASE_Y + 0.0270],
  ];
  const segs = 72, P = prof.length, cols = segs + 1;
  const pos = [], uv = [], idx = [];
  for (let p = 0; p < P; p++) {
    const [r, y] = prof[p];
    for (let s = 0; s <= segs; s++) {
      const th = (s / segs) * TAU;
      pos.push(r * Math.cos(th), y, r * Math.sin(th));
      uv.push(p / (P - 1), s / segs);
    }
  }
  for (let p = 0; p < P - 1; p++) {
    for (let s = 0; s < segs; s++) {
      const A = p * cols + s, B = (p + 1) * cols + s, C = B + 1, D = A + 1;
      idx.push(A, D, B, D, C, B);
    }
  }
  const position = new Float32Array(pos), index = new Uint32Array(idx);
  return { position, normal: computeNormals(position, index), uv: new Float32Array(uv), index };
}

// Lumpy sponge crumb geometry (seeded displaced sphere, FrontSide)
export function buildCrumbData(seed = 1) {
  const rings = 8, segs = 12, cols = segs + 1;
  const pos = [], uv = [], idx = [];
  for (let r = 0; r <= rings; r++) {
    const phi = (r / rings) * Math.PI;
    const sp = Math.sin(phi), cp = Math.cos(phi);
    for (let s = 0; s <= segs; s++) {
      const th = (s / segs) * TAU;
      const nx = sp * Math.cos(th), ny = cp, nz = sp * Math.sin(th);
      const lump = 0.78 + 0.36 * fbm2(nx * 2.2 + 4.1, ny * 2.2 + nz * 1.9 + 7.3, seed, 3);
      pos.push(nx * lump, ny * lump, nz * lump);
      uv.push(s / segs, 1 - r / rings);
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const A = r * cols + s, B = (r + 1) * cols + s, C = B + 1, D = A + 1;
      if (r > 0) idx.push(A, D, B);
      if (r < rings - 1) idx.push(D, C, B);
    }
  }
  const position = new Float32Array(pos), index = new Uint32Array(idx);
  return { position, normal: computeNormals(position, index), uv: new Float32Array(uv), index };
}

// ---------------------------------------------------------------- procedural DataTexture maps (mipmapped, no shimmer)
const byte = x => Math.max(0, Math.min(255, Math.round(x * 255)));
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Height-map -> tangent-space RGBA8 normal map
function heightToNormal(height, w, h, strength, wrapX = false, wrapY = false) {
  const out = new Uint8Array(w * h * 4);
  const at = (x, y) => {
    const xx = wrapX ? ((x % w) + w) % w : clampN(x, 0, w - 1);
    const yy = wrapY ? ((y % h) + h) % h : clampN(y, 0, h - 1);
    return height[yy * w + xx];
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const o = (y * w + x) * 4;
      out[o] = byte(0.5 - 0.5 * dx * inv);
      out[o + 1] = byte(0.5 - 0.5 * dy * inv);
      out[o + 2] = byte(0.5 + 0.5 * inv);
      out[o + 3] = 255;
    }
  }
  return out;
}

// Interior cake cross-section maps (256x256, u = r/R in 0..1, v = y/H in 0..1):
// sRGB albedo, linear roughness (Three.js reads G channel of roughnessMap), and tangent-space normal map.
export function makeCutTextures(seed = 1, size = 256) {
  const albedo = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  // sRGB palette stops matching the brief (#d9b88f beige buttercream, #c8102e strawberry jam, golden sponge)
  const FROST = [0.851, 0.722, 0.561];     // #d9b88f outer buttercream
  const CREAM_IN = [0.975, 0.925, 0.830];  // bright whipped inner cream ribbon under each jam band
  const SPONGE_HI = [0.945, 0.865, 0.695]; // warm golden-vanilla baked sponge
  const SPONGE_LO = [0.760, 0.620, 0.435]; // soft golden crumb shadow (organic, never harsh polka-dots)
  const SOAK = [0.885, 0.380, 0.435];      // strawberry syrup soak into adjacent sponge
  const JAM_BRIGHT = [0.820, 0.058, 0.175];// #c8102e ruby jam
  const JAM_DEEP = [0.460, 0.012, 0.068];  // whole strawberry fruit chunk
  const SEED_GOLD = [0.965, 0.795, 0.390]; // tiny golden achene in jam

  for (let iy = 0; iy < size; iy++) {
    const v = (iy + 0.5) / size;
    const y = v * CAKE_H;
    for (let ix = 0; ix < size; ix++) {
      const u = (ix + 0.5) / size;
      const r = u * CAKE_R;
      const idx = iy * size + ix;
      const o = idx * 4;

      // Outer buttercream coat (side coat r > 0.938, top coat y > CAKE_H - 0.064, following the rounded shoulder)
      const rCoat = cakeOuterRadius(y) - 0.062;
      const coatK = Math.max(smooth(rCoat - 0.014, rCoat + 0.004, r), smooth(CAKE_H - 0.076, CAKE_H - 0.060, y));

      // Organic hand-layered wave along r
      const wave = 0.007 * Math.sin(u * 10.0 + 0.7) + 0.011 * (fbm2(u * 4.5, v * 3.0, seed + 19, 3) - 0.5);
      const yw = y + wave;

      const jam1 = 1 - smooth(0.038, 0.045, Math.abs(yw - 0.318));
      const jam2 = 1 - smooth(0.038, 0.045, Math.abs(yw - 0.638));
      const jamK = Math.max(jam1, jam2);

      const crm1 = 1 - smooth(0.018, 0.024, Math.abs(yw - 0.258));
      const crm2 = 1 - smooth(0.018, 0.024, Math.abs(yw - 0.578));
      const crmK = Math.max(crm1, crm2);

      // Soft airy baked sponge crumb: multi-octave fbm crumb structure + subtle irregular micro-pores
      const c1 = crumbCells2(u * 34.0, v * 32.0, seed + 5);
      const c2 = crumbCells2(u * 19.0 + 7.1, v * 18.0 + 3.4, seed + 29);
      const grain = fbm2(u * 28.0, v * 26.0, seed + 41, 4);
      const softCrumb = fbm2(u * 11.0, v * 12.0, seed + 83, 3);
      const pore = (1 - smooth(0.10, 0.26, c1)) * 0.45 + (1 - smooth(0.08, 0.22, c2)) * 0.30;
      const spongeMix = clamp01(0.42 * (1 - grain) + 0.24 * (1 - softCrumb) + 0.42 * pore);
      let col = mix3(SPONGE_HI, SPONGE_LO, spongeMix);
      const dJam = Math.min(Math.abs(yw - 0.318), Math.abs(yw - 0.638));
      const soak = Math.exp(-Math.max(0, dJam - 0.041) / 0.020) * (0.55 + 0.45 * grain);
      col = mix3(col, SOAK, clamp01(0.24 * soak));
      let rough = 0.88;
      let h = 0.48 - 0.24 * pore + 0.16 * grain;

      // Inner whipped cream stripe
      if (crmK > 0) {
        col = mix3(col, CREAM_IN, crmK);
        rough = rough + (0.36 - rough) * crmK;
        h = h + (0.56 - h) * crmK;
      }

      // Glossy ruby strawberry jam with fruit chunks and tiny golden seeds
      if (jamK > 0) {
        const chunk = smooth(0.46, 0.68, fbm2(u * 14.0, v * 28.0, seed + 73, 3));
        let jCol = mix3(JAM_BRIGHT, JAM_DEEP, chunk * 0.85);
        const seedCell = crumbCells2(u * 42.0 + 3.7, v * 46.0 + 1.9, seed + 131);
        const achene = 1 - smooth(0.055, 0.10, seedCell);
        jCol = mix3(jCol, SEED_GOLD, achene * 0.72);
        col = mix3(col, jCol, jamK);
        rough = rough + (0.075 - rough) * jamK;
        h = h + (0.76 + 0.08 * achene - h) * jamK;
      }

      // Outer beige buttercream shell rim
      if (coatK > 0) {
        const swirl = 0.97 + 0.05 * fbm2(u * 10.0, v * 10.0, seed + 211, 2);
        const fCol = FROST.map(c => clamp01(c * swirl));
        col = mix3(col, fCol, coatK);
        rough = rough + (0.38 - rough) * coatK;
        h = h + (0.58 + 0.04 * swirl - h) * coatK;
      }

      albedo[o] = byte(col[0]); albedo[o + 1] = byte(col[1]); albedo[o + 2] = byte(col[2]); albedo[o + 3] = 255;
      const rb = byte(rough);
      roughness[o] = rb; roughness[o + 1] = rb; roughness[o + 2] = rb; roughness[o + 3] = 255;
      height[idx] = h;
    }
  }
  return { size, albedo, roughness, normal: heightToNormal(height, size, size, 2.4) };
}

// Strawberry textures (256x256):
// v in [0, 0.75]: glossy crimson berry exterior (#d90a1f) with staggered recessed golden achenes
// v in [0.75, 1.0]: sliced strawberry cross-section (pale creamy-pink hollow core, radiating white veins, ruby flesh)
export function makeBerryTextures(seed = 1, size = 256) {
  const albedo = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  const SKIN_BRIGHT = [0.851, 0.039, 0.122]; // #d90a1f
  const SKIN_DEEP = [0.560, 0.012, 0.055];
  const ACHENE = [0.980, 0.820, 0.340];
  const PITH = [0.985, 0.875, 0.865];
  const FLESH_MID = [0.910, 0.195, 0.235];

  for (let iy = 0; iy < size; iy++) {
    const v = (iy + 0.5) / size;
    for (let ix = 0; ix < size; ix++) {
      const u = (ix + 0.5) / size;
      const idx = iy * size + ix;
      const o = idx * 4;

      let col, rough, h;
      if (v < 0.75) {
        const t = v / 0.75;
        // Staggered rows of strawberry seeds (achenes) sitting in smooth dimples
        const rows = 11, cols = 16;
        const gy = t * rows;
        const row = Math.floor(gy);
        const gx = u * cols + 0.5 * (row & 1);
        const fx = (gx - Math.floor(gx)) - 0.5;
        const fy = (gy - row) - 0.5;
        const d = Math.hypot(fx * 1.05, fy * 0.82);
        const pit = 1 - smooth(0.12, 0.42, d);
        const seedK = 1 - smooth(0.09, 0.16, Math.hypot(fx * 1.45, (fy + 0.03) * 1.0));
        const ripe = fbm2(u * 6, t * 6, seed + 307, 2, 6, 0);
        col = mix3(SKIN_BRIGHT, SKIN_DEEP, 0.32 * pit + 0.25 * (1 - ripe) + 0.2 * (1 - t));
        col = mix3(col, ACHENE, seedK * 0.88);
        rough = 0.12 + 0.34 * seedK;
        h = 0.65 - 0.32 * pit + 0.20 * seedK;
      } else {
        // Sliced berry interior face: u in 0..1 across width, s in 0..1 from base to tip
        const s = (v - 0.75) / 0.25;
        const [rMax] = berryProfile(clamp01(s));
        const xLocal = (u - 0.5) * 0.26;
        const radFrac = rMax > 1e-4 ? Math.min(1.2, Math.abs(xLocal) / rMax) : 1;
        const ang = Math.atan2(s - 0.38, xLocal * 3.5);
        const rays = 0.5 + 0.5 * Math.cos(ang * 14.0 + 1.4 * fbm2(u * 12, s * 12, seed + 401, 2));
        const core = 1 - smooth(0.16, 0.44, radFrac);
        const vein = (1 - smooth(0.32, 0.82, radFrac)) * smooth(0.12, 0.30, radFrac) * Math.pow(rays, 3.0);
        col = mix3(FLESH_MID, SKIN_BRIGHT, smooth(0.45, 0.92, radFrac));
        col = mix3(col, PITH, clamp01(core + 0.55 * vein));
        rough = 0.11 + 0.14 * core;
        h = 0.60 - 0.08 * core + 0.04 * vein;
      }

      albedo[o] = byte(col[0]); albedo[o + 1] = byte(col[1]); albedo[o + 2] = byte(col[2]); albedo[o + 3] = 255;
      const rb = byte(rough);
      roughness[o] = rb; roughness[o + 1] = rb; roughness[o + 2] = rb; roughness[o + 3] = 255;
      height[idx] = h;
    }
  }
  return { size, albedo, roughness, normal: heightToNormal(height, size, size, 2.2, true, false) };
}

// Radial alpha map (64x64) for the tabletop so it stays solid around the plate and fades seamlessly into the bokeh room
export function makeTableAlpha(size = 64) {
  const data = new Uint8Array(size * size * 4);
  for (let iy = 0; iy < size; iy++) {
    const dy = (iy + 0.5) / size * 2 - 1;
    for (let ix = 0; ix < size; ix++) {
      const dx = (ix + 0.5) / size * 2 - 1;
      const r = Math.hypot(dx, dy);   // 0 at center .. 1 at mesh radius (4.2)
      const a = byte(1 - smooth(0.50, 0.96, r));
      const o = (iy * size + ix) * 4;
      data[o] = a; data[o + 1] = a; data[o + 2] = a; data[o + 3] = a;
    }
  }
  return { size, data };
}

// Tileable whipped buttercream normal map (128x128): subtle aerated spatula strokes, period-wrapped so seams never show
export function makeFrostingNormal(seed = 1, size = 128) {
  const height = new Float32Array(size * size);
  for (let iy = 0; iy < size; iy++) {
    const v = iy / size;
    for (let ix = 0; ix < size; ix++) {
      const u = ix / size;
      const stroke = 0.5 + 0.5 * Math.sin(v * TAU * 3 + 0.8 * Math.sin(u * TAU * 2));
      const micro = fbm2(u * 8, v * 8, seed + 509, 3, 8, 8);
      height[iy * size + ix] = 0.55 * micro + 0.45 * stroke;
    }
  }
  return { size, normal: heightToNormal(height, size, size, 0.85, true, true) };
}
