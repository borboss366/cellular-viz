// 54 · Flow Lenia ("Glass Plankton"): pure maths, the user's five picked 3-species rule settings (#5, #9, #11, #17,
// #21), deterministic seeding on a native 16:9 torus (480x270), ring kernel, rule drift, bar-stepping kick rings,
// 4-gyre regional drop choreography and a CPU reference of 3-species reintegration tracking (node-runnable, no WebGL).

export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const clamp01 = x => clamp(x, 0, 1);
export const lerp = (a, b, t) => a + (b - a) * t;
export const val = (v, d = 0.5) => (Number.isFinite(v) ? clamp01(v) : d);
const smooth01 = t => { const x = clamp01(t); return x * x * (3 - 2 * x); };

export const GRID_W = 480;
export const GRID_H = 270;
export const DD = 3;                 // 7x7 reintegration neighbourhood
export const R_MAX = 12;             // all 5 picked settings have R in 11..12 (fits inside a 25x25 kernel texture)
export const STEP = 1 / 60;          // fixed simulation step (60 and 120 Hz advance identically)
export const SECTION_BARS = 16;
export const WARM_DEFAULT = 120;     // 2.0 s biological pre-warm so slot cuts show formed glass plankton on frame 1

export const PALETTE_HEX = {
  water: '#000000',
  deepWater: '#02060c',
  ice: '#7fd4ff',
  violet: '#8a5cff',
  sea: '#2fd6a0',
  ember: '#ff8a3c',
};

export const BEAT = {
  G_MAX: 3,
  EFF_MAX: 2.2,
  RING_LIFE: 0.62,
  RING_PUSH: 3.45,
};

// The five rule settings picked by the user from the 24-setting 20 s sheet (#5, #9, #11, #17, #21), ordered around a
// smooth morphological loop: ecosystem (#21) -> shells (#17) -> worms (#9) -> mitotic (#5) -> coils (#11) -> ecosystem.
export const SETTINGS = {
  ecosystem: {
    key: 'ecosystem', sheetId: 21, label: 'medusae + worms + cells',
    R: 12, mu: [0.15, 0.20, 0.25], sigma: [0.016, 0.029, 0.046], dt: 0.22, s: 0.58, cross: 0.12, seed: 'ecosystem',
  },
  shells: {
    key: 'shells', sheetId: 17, label: 'nested glass shells',
    R: 12, mu: [0.16, 0.16, 0.16], sigma: [0.020, 0.020, 0.020], dt: 0.22, s: 0.60, cross: 0.28, seed: 'soup36',
  },
  worms: {
    key: 'worms', sheetId: 9, label: 'wriggling worms',
    R: 11, mu: [0.195, 0.195, 0.195], sigma: [0.028, 0.028, 0.028], dt: 0.24, s: 0.56, cross: 0.0, seed: 'soup36',
  },
  mitotic: {
    key: 'mitotic', sheetId: 5, label: 'mitotic droplets',
    R: 11, mu: [0.24, 0.24, 0.24], sigma: [0.042, 0.042, 0.042], dt: 0.22, s: 0.55, cross: 0.0, seed: 'soup36',
  },
  coils: {
    key: 'coils', sheetId: 11, label: 'labyrinthine coils',
    R: 12, mu: [0.27, 0.27, 0.27], sigma: [0.058, 0.058, 0.058], dt: 0.25, s: 0.72, cross: 0.0, seed: 'ribbons',
  },
};
export const SETTING_KEYS = Object.keys(SETTINGS);

// Deterministic 32-bit hash -> [0, 1); no Math.random anywhere in the scene.
export function rnd(seed, i, k = 0) {
  let h = (Math.imul(seed | 0, 374761393) ^ Math.imul(i | 0, 668265263) ^ Math.imul((k + 17) | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

// Deterministic stream PRNG (Mulberry32) matching the 24-setting sheet's seeding bit for bit.
export function rngStream(seed = 1, salt = 0) {
  let a = (Math.imul((seed | 0) || 1, 0x9e3779b1) ^ (salt === 0 ? 0x85ebca6b : Math.imul((salt | 0) + 11, 0x85ebca6b))) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Continuous-radius Gaussian ring kernel packed into a (2*maxR + 1)^2 Float32Array (sum 1), so drifting R between 11
// and 12 has zero step discontinuity.
export function buildKernelWeights(R = 12, maxR = Math.ceil(R)) {
  const radReal = clamp(R, 2, 32);
  const cap = Math.max(2, Math.ceil(maxR));
  const n = 2 * cap + 1;
  const w = new Float32Array(n * n);
  let sum = 0;
  for (let y = -cap; y <= cap; y++) {
    for (let x = -cap; x <= cap; x++) {
      const r = Math.hypot(x, y) / radReal;
      const d = (r - 0.5) / 0.15;
      const k = r < 1 ? Math.exp(-0.5 * d * d) : 0;
      w[(y + cap) * n + (x + cap)] = k;
      sum += k;
    }
  }
  if (sum > 0) for (let i = 0; i < w.length; i++) w[i] /= sum;
  return { R: radReal, loopR: Math.min(cap, Math.ceil(radReal)), maxR: cap, size: n, weights: w };
}

// Column-major 3x3 cross-species coupling matrix for GROW_FS.
export function crossMatrix(cross = 0) {
  const c = clamp(Number.isFinite(cross) ? cross : 0, 0, 0.55);
  return new Float32Array([1, c, c, c, 1, c, c, c, 1]);
}

// Deterministic 3-species seeding on a gw x gh 16:9 torus (rgb = 3 species, a = total trail).
// When speciesCount < 3, folds inactive species' initial mass into active species so total mass is identical across 1..3.
export function buildSeedField(gw = GRID_W, gh = GRID_H, kind = 'ecosystem', seed = 1, salt = 0, speciesCount = 3) {
  const W = Math.max(32, Math.round(gw));
  const H = Math.max(18, Math.round(gh));
  const sx = W / GRID_W, sy = H / GRID_H, sr = Math.min(sx, sy);
  const data = new Float32Array(W * H * 4);
  const next = rngStream(seed, salt);

  const putDisc = (cx, cy, r, sp, amp = 1) => {
    const ri = Math.ceil(r);
    for (let y = -ri; y <= ri; y++) {
      for (let x = -ri; x <= ri; x++) {
        if (x * x + y * y <= r * r) {
          const wx = ((Math.floor(cx + x) % W) + W) % W;
          const wy = ((Math.floor(cy + y) % H) + H) % H;
          const idx = (wy * W + wx) * 4 + sp;
          const v = next() * amp;
          if (v > data[idx]) data[idx] = v;
        }
      }
    }
  };
  const putBox = (cx, cy, hw, hh, sp) => {
    for (let y = -hh; y < hh; y++) {
      for (let x = -hw; x < hw; x++) {
        const wx = ((Math.floor(cx + x) % W) + W) % W;
        const wy = ((Math.floor(cy + y) % H) + H) % H;
        const idx = (wy * W + wx) * 4 + sp;
        const v = next();
        if (v > data[idx]) data[idx] = v;
      }
    }
  };

  if (kind === 'ribbons') {
    for (let k = 0; k < 15; k++) {
      const sp = k % 3;
      let x = next() * W, y = next() * H, ang = next() * 6.283;
      for (let s = 0; s < 7; s++) {
        putDisc(x, y, (8 + next() * 5) * sr, sp, 0.95);
        ang += (next() - 0.5) * 0.9;
        x += Math.cos(ang) * 11 * sx;
        y += Math.sin(ang) * 11 * sy;
      }
    }
  } else if (kind === 'soup36') {
    for (let k = 0; k < 36; k++) {
      const r = (10 + next() * 14) * sr;
      putDisc(next() * W, next() * H, r, k % 3, 1.0);
    }
  } else {
    // 'ecosystem' (#21): 3 medusa patches (species 0), 9 worm chains (species 1), 18 cell droplets (species 2)
    const boxHalf = Math.max(4, Math.round(24 * sr));
    for (let k = 0; k < 3; k++) putBox(W * (0.18 + 0.32 * k), H * (0.32 + 0.36 * (k % 2)), boxHalf, boxHalf, 0);
    for (let k = 0; k < 9; k++) {
      let x = next() * W, y = next() * H, ang = next() * 6.283;
      for (let s = 0; s < 5; s++) {
        putDisc(x, y, 8 * sr, 1, 0.95);
        x += Math.cos(ang) * 10 * sx;
        y += Math.sin(ang) * 10 * sy;
      }
    }
    for (let k = 0; k < 18; k++) putDisc(next() * W, next() * H, (10 + next() * 8) * sr, 2, 1.0);
  }
  for (let i = 0; i < W * H; i++) {
    const o = i * 4;
    const r = data[o], g = data[o + 1], b = data[o + 2];
    const tot = r + g + b;
    if (speciesCount <= 1) {
      data[o] = tot;
      data[o + 1] = 0;
      data[o + 2] = 0;
    } else if (speciesCount === 2) {
      data[o] = r + 0.5 * b;
      data[o + 1] = g + 0.5 * b;
      data[o + 2] = 0;
    }
    data[o + 3] = tot;
  }
  return data;
}

// ---------- Colour helpers ----------
export const srgbToLinear = c => {
  const x = clamp01(c);
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
};
export const hexLinear = h => [1, 3, 5].map(i => srgbToLinear(parseInt(h.slice(i, i + 2), 16) / 255));

// ---------- Knob ranges (0..1, middle 0.5 = default look) ----------
// species: 0 = 1 solo species (all plankton coloured ice blue, 0 cross-coupling);
//          0.5 = all 3 species (#7fd4ff, #8a5cff, #2fd6a0) with the setting's own cross-coupling & ember nuclei;
//          1 = all 3 species with boosted symbiotic cross-coupling (+0.20) & warm ember nuclei.
export const SPECIES_HYST = 0.025; // > 3 MIDI 7-bit steps (3.2 / 127) so resting on a threshold never flickers

export function speciesCountOf(v, prevCount = null) {
  const x = val(v);
  if (prevCount === 1) return x >= 0.34 + SPECIES_HYST ? 3 : x >= 0.17 + SPECIES_HYST ? 2 : 1;
  if (prevCount === 2) return x <= 0.17 - SPECIES_HYST ? 1 : x >= 0.34 + SPECIES_HYST ? 3 : 2;
  if (prevCount === 3) return x <= 0.17 - SPECIES_HYST ? 1 : x <= 0.34 - SPECIES_HYST ? 2 : 3;
  return x < 0.17 ? 1 : x < 0.34 ? 2 : 3;
}

export function speciesState(v, prevCount = null) {
  const x = val(v);
  const diversity = clamp01(x * 2);                          // 0 -> 1 over 0..0.5, stays 1 over 0.5..1
  const symbiosis = x <= 0.5 ? 0 : (x - 0.5) * 2 * 0.20;     // 0 at <=0.5 -> +0.20 at 1
  const ember = x <= 0.5 ? lerp(0.35, 1.0, x * 2) : lerp(1.0, 1.75, (x - 0.5) * 2);
  const count = speciesCountOf(x, prevCount);
  return { diversity, symbiosis, ember, count };
}

// drift ("how restless the rule is"): 0 = locked on base setting (0 cycles/bar), 0.5 = 1 setting per 16 bars, 1 = 1 per 3 bars.
export function driftRate(v) {
  const x = val(v);
  if (x <= 0.001) return 0;
  return x <= 0.5 ? lerp(0, 1 / SECTION_BARS, x * 2) : lerp(1 / SECTION_BARS, 1 / 3, (x - 0.5) * 2);
}

// current: scales simulation dt and ambient bar-turning drift current.
export function currentParams(v) {
  const x = val(v);
  const dtScale = x <= 0.5 ? lerp(0.45, 1.0, x * 2) : lerp(1.0, 1.55, (x - 0.5) * 2);
  const driftFlow = x <= 0.5 ? lerp(0.0, 0.32, x * 2) : lerp(0.32, 1.05, (x - 0.5) * 2);
  return { dtScale, driftFlow };
}

export const glassOf = v => {
  const x = val(v);
  return x <= 0.5 ? lerp(0.38, 1.0, x * 2) : lerp(1.0, 1.75, (x - 0.5) * 2);
};

export const deepOf = v => {
  const x = val(v);
  return x <= 0.5 ? lerp(0.0, 1.0, x * 2) : lerp(1.0, 2.1, (x - 0.5) * 2);
};

export const intensityOf = v => 0.6 + 0.8 * val(v);

export function beatEffective(g) {
  const gg = Number.isFinite(g) ? clamp(g, 0, BEAT.G_MAX) : 1;
  const eff = gg <= 1 ? gg : Math.min(BEAT.EFF_MAX, 1 + 0.6 * (gg - 1));
  return { g: gg, eff };
}

// Rule interpolation strictly along the closed loop of the 5 user-picked settings (#21 -> #17 -> #9 -> #5 -> #11).
// Within each setting's window, holds steady for the first 55%, then eases smoothly over the remaining 45% into the next.
// `sp` may be a speciesState(v) object or a raw species knob value in [0, 1] (default 0.5): at species=0 (1 solo species),
// mu and sigma collapse to species 0's rule and cross-coupling is 0; at species=0.5, all 3 rules and setting cross run.
export function ruleAt(baseIndex, driftPos = 0, sp = 0.5) {
  const S = sp && typeof sp === 'object' ? sp : speciesState(sp);
  const N = SETTING_KEYS.length;
  const pos = (((baseIndex + (Number.isFinite(driftPos) ? driftPos : 0)) % N) + N) % N;
  const i0 = Math.floor(pos);
  const frac = pos - i0;
  const i1 = (i0 + 1) % N;
  const A = SETTINGS[SETTING_KEYS[i0]];
  const B = SETTINGS[SETTING_KEYS[i1]];
  const t = frac <= 0.55 ? 0 : smooth01((frac - 0.55) / 0.45);
  const mu0 = lerp(A.mu[0], B.mu[0], t);
  const mu1 = lerp(A.mu[1], B.mu[1], t);
  const mu2 = lerp(A.mu[2], B.mu[2], t);
  const sig0 = lerp(A.sigma[0], B.sigma[0], t);
  const sig1 = lerp(A.sigma[1], B.sigma[1], t);
  const sig2 = lerp(A.sigma[2], B.sigma[2], t);
  const div = clamp01(S.diversity ?? 1);
  const sym = Number.isFinite(S.symbiosis) ? S.symbiosis : 0;
  const baseCross = lerp(A.cross, B.cross, t);
  return {
    fromKey: A.key,
    toKey: B.key,
    blend: t,
    activeKey: t < 0.5 ? A.key : B.key,
    sheetId: t < 0.5 ? A.sheetId : B.sheetId,
    R: lerp(A.R, B.R, t),
    mu: [mu0, lerp(mu0, mu1, div), lerp(mu0, mu2, div)],
    sigma: [sig0, lerp(sig0, sig1, div), lerp(sig0, sig2, div)],
    dt: lerp(A.dt, B.dt, t),
    s: lerp(A.s, B.s, t),
    cross: S.count === 1 ? 0 : clamp(baseCross * div + sym, 0, 0.55),
  };
}

// One kick ring origin per bar ("A kick sends one ring of current from one place... The place moves each bar").
export function barRingOrigin(seed, barIndex) {
  const b = Math.floor(Number.isFinite(barIndex) ? barIndex : 0);
  // Step across quadrants bar by bar so consecutive bars visit distinct regions of the 16:9 slide.
  const qx = b & 1, qy = (b >> 1) & 1;
  const x = lerp(0.16, 0.44, rnd(seed, b, 31)) + qx * 0.38;
  const y = lerp(0.18, 0.44, rnd(seed, b, 32)) + qy * 0.36;
  return { x, y, phase: rnd(seed, b, 33) * Math.PI * 2 };
}

// 16-bar regional drop choreography (4 regional gyres across the 4 quadrants of the 16:9 slide):
// - Bars 12..16 of a 16-bar section: gather > 0 (4 inward-spiralling gyres collect nearby plankton into 4 spiralling colonies)
// - Bars 0..2 after the section downbeat: burst > 0 (reverse-pitch shear eddies spin them out into filaments and droplets)
// - Bars 2..12: quiet (0), so normal swimming & kick rings own the wall.
export function sectionGyres(lookBeats, seed = 1, bpb = 4, manualAge = -1) {
  const secBeats = SECTION_BARS * bpb;
  const secIdx = Math.floor((Number.isFinite(lookBeats) ? lookBeats : 0) / secBeats);
  const inSecBars = ((lookBeats - secIdx * secBeats) / bpb);

  let gather = 0, burst = 0;
  if (inSecBars >= 12) {
    gather = Math.sin(Math.PI * smooth01((inSecBars - 12) / 4));
  } else if (inSecBars < 2.0) {
    // Exclude bar 0..2 on the very first section at startup (secIdx === 0 && lookBeats < 2*bpb) unless clock ran into it
    if (secIdx > 0) burst = (1 - smooth01(inSecBars / 2.0));
  }

  if (manualAge >= 0 && manualAge < 4.5) {
    if (manualAge < 2.4) gather = Math.max(gather, Math.sin(Math.PI * clamp01((manualAge + 0.04) / 2.44)));
    else burst = Math.max(burst, 1 - smooth01((manualAge - 2.4) / 2.1));
  }

  const centres = [];
  const activeSec = inSecBars < 2.0 ? secIdx - 1 : secIdx;
  for (let q = 0; q < 4; q++) {
    const cx = (q & 1 ? 0.72 : 0.28) + (rnd(seed, activeSec * 7 + q, 51) - 0.5) * 0.10;
    const cy = (q & 2 ? 0.68 : 0.32) + (rnd(seed, activeSec * 7 + q, 52) - 0.5) * 0.12;
    const sign = q % 2 === 0 ? 1 : -1;
    centres.push({ x: cx, y: cy, sign });
  }
  return { gather, burst, active: gather > 0.005 || burst > 0.005, centres };
}

// ---------- CPU reference of one 3-species Flow-Lenia step (GROW -> shared-crowding FLOW -> 7x7 MOVE) ----------
// stateRgb is a Float32Array of length gw * gh * 3 (r, g, b per cell). Proves each species' mass is conserved!
export function cpuStep3(stateRgb, gw, gh, kernelObj, {
  mu = [0.15, 0.20, 0.25], sigma = [0.016, 0.029, 0.046], dt = 0.22, spread = 0.58, cross = 0.12, extraFlow = null,
} = {}) {
  if (!(dt > 0)) return new Float32Array(stateRgb);
  const { loopR, maxR, size: kN, weights } = kernelObj;
  const cm = crossMatrix(cross);
  const wrapX = x => ((x % gw) + gw) % gw;
  const wrapY = y => ((y % gh) + gh) % gh;
  const G = new Float32Array(gw * gh * 3);

  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      let u0 = 0, u1 = 0, u2 = 0;
      for (let dy = -loopR; dy <= loopR; dy++) {
        const w = Math.floor(Math.sqrt(Math.max(0, loopR * loopR - dy * dy)));
        const wy = wrapY(y + dy) * gw;
        const ky = (dy + maxR) * kN;
        for (let dx = -w; dx <= w; dx++) {
          const kw = weights[ky + (dx + maxR)];
          if (kw === 0) continue;
          const qi = (wy + wrapX(x + dx)) * 3;
          u0 += kw * stateRgb[qi];
          u1 += kw * stateRgb[qi + 1];
          u2 += kw * stateRgb[qi + 2];
        }
      }
      const e0 = cm[0] * u0 + cm[3] * u1 + cm[6] * u2;
      const e1 = cm[1] * u0 + cm[4] * u1 + cm[7] * u2;
      const e2 = cm[2] * u0 + cm[5] * u1 + cm[8] * u2;
      const gi = (y * gw + x) * 3;
      const d0 = (e0 - mu[0]) / sigma[0];
      const d1 = (e1 - mu[1]) / sigma[1];
      const d2 = (e2 - mu[2]) / sigma[2];
      G[gi] = 2 * Math.exp(-0.5 * d0 * d0) - 1;
      G[gi + 1] = 2 * Math.exp(-0.5 * d1 * d1) - 1;
      G[gi + 2] = 2 * Math.exp(-0.5 * d2 * d2) - 1;
    }
  }

  const F = new Float32Array(gw * gh * 6);
  const atot = (x, y) => {
    const i = (wrapY(y) * gw + wrapX(x)) * 3;
    return stateRgb[i] + stateRgb[i + 1] + stateRgb[i + 2];
  };
  const gAt = (x, y, c) => G[(wrapY(y) * gw + wrapX(x)) * 3 + c];

  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const aHere = atot(x, y);
      const alpha = clamp01(aHere * aHere);
      const ax = (atot(x + 1, y + 1) + 2 * atot(x + 1, y) + atot(x + 1, y - 1))
               - (atot(x - 1, y + 1) + 2 * atot(x - 1, y) + atot(x - 1, y - 1));
      const ay = (atot(x + 1, y + 1) + 2 * atot(x, y + 1) + atot(x - 1, y + 1))
               - (atot(x + 1, y - 1) + 2 * atot(x, y - 1) + atot(x - 1, y - 1));
      const extra = extraFlow ? extraFlow(x + 0.5, y + 0.5) : [0, 0];
      const fi = (y * gw + x) * 6;
      for (let c = 0; c < 3; c++) {
        const gx = (gAt(x + 1, y + 1, c) + 2 * gAt(x + 1, y, c) + gAt(x + 1, y - 1, c))
                 - (gAt(x - 1, y + 1, c) + 2 * gAt(x - 1, y, c) + gAt(x - 1, y - 1, c));
        const gy = (gAt(x + 1, y + 1, c) + 2 * gAt(x, y + 1, c) + gAt(x - 1, y + 1, c))
                 - (gAt(x + 1, y - 1, c) + 2 * gAt(x, y - 1, c) + gAt(x - 1, y - 1, c));
        F[fi + c * 2] = (1 - alpha) * gx - alpha * ax + extra[0];
        F[fi + c * 2 + 1] = (1 - alpha) * gy - alpha * ay + extra[1];
      }
    }
  }

  const out = new Float32Array(gw * gh * 3);
  const maxMove = DD - spread;
  const side = Math.min(1, 2 * spread);
  const invArea = 1 / (4 * spread * spread);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      let acc0 = 0, acc1 = 0, acc2 = 0;
      for (let dy = -DD; dy <= DD; dy++) {
        const qy = wrapY(y + dy);
        for (let dx = -DD; dx <= DD; dx++) {
          const qx = wrapX(x + dx);
          const cell = qy * gw + qx;
          const m0 = stateRgb[cell * 3], m1 = stateRgb[cell * 3 + 1], m2 = stateRgb[cell * 3 + 2];
          if (m0 + m1 + m2 <= 0) continue;
          const fi = cell * 6;
          const ox0 = clamp(0.5 + spread - Math.abs(dx + clamp(dt * F[fi], -maxMove, maxMove)), 0, side);
          const oy0 = clamp(0.5 + spread - Math.abs(dy + clamp(dt * F[fi + 1], -maxMove, maxMove)), 0, side);
          const ox1 = clamp(0.5 + spread - Math.abs(dx + clamp(dt * F[fi + 2], -maxMove, maxMove)), 0, side);
          const oy1 = clamp(0.5 + spread - Math.abs(dy + clamp(dt * F[fi + 3], -maxMove, maxMove)), 0, side);
          const ox2 = clamp(0.5 + spread - Math.abs(dx + clamp(dt * F[fi + 4], -maxMove, maxMove)), 0, side);
          const oy2 = clamp(0.5 + spread - Math.abs(dy + clamp(dt * F[fi + 5], -maxMove, maxMove)), 0, side);
          acc0 += m0 * ox0 * oy0;
          acc1 += m1 * ox1 * oy1;
          acc2 += m2 * ox2 * oy2;
        }
      }
      const oi = (y * gw + x) * 3;
      out[oi] = acc0 * invArea;
      out[oi + 1] = acc1 * invArea;
      out[oi + 2] = acc2 * invArea;
    }
  }
  return out;
}

export function speciesTotals(buf, stride = 3) {
  const sums = [0, 0, 0];
  let max = 0, nan = false;
  for (let i = 0; i < buf.length; i += stride) {
    for (let c = 0; c < 3; c++) {
      const v = buf[i + c];
      if (!Number.isFinite(v)) { nan = true; continue; }
      sums[c] += v;
      if (v > max) max = v;
    }
  }
  const cells = Math.floor(buf.length / stride);
  const total = sums[0] + sums[1] + sums[2];
  return { sums, total, mean: cells > 0 ? total / cells : 0, max, nan };
}
