// Flow Lab (13-flow-lab.html): the recipes as data, the blend of a morph, 🎲's ranges (its handler stays in the page:
// flowlab13.test.mjs pins its Math.random lines there). Moved out of the page unchanged
// (#526 stage 2, docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md). The page reads these as window.FlowLabRecipes.
// It imports only the set helpers' constants (VORTEX, MIX), so the recipes read as they did in the page.
import * as SET from './13-flow-lab-set.mjs';

// exposure (EV) and tone (1 caps the display curve's white point at 0.97, so nothing clips):
// #58, user on curl and plume: "make it brighter"; the other recipes keep their look
// srcGain (vortex, the user's audition 1 Dec): the steady sources' rate x srcGain (1: as before, the same numbers)
// mixFade (ink, the user's audition 1 Dec): how much faster a grey mix of dye fades than a clean colour (0: no
// difference, as before; see advectFS)
export const BASE = { viscosity: 0, curl: 6, dissipation: 0.15, velDissipation: 0.02, pressureIters: 120, splatRadius: 0.35, noiseScale: 2.5, octaves: 3, wind: 0, seed: 1, exposure: 0, tone: 0, srcGain: 1, mixFade: 0 };
export const PRESETS = {
  vortex: { name: 'vortex', engine: 'fluid',
    // lock 0.6, was 0.15 (the user, 24 Dec, #578): with steps sized to the frame the step changes with tempo, and at the
    // box's adaptive 20-25 solver iterations the natural wake jumps to a faster mode near h 0.8-0.9 (120 BPM's step is
    // 0.83); 0.15 cannot pull it back onto the beat, 0.6 holds it within 1.4 % at 20-40 iterations, 90-174 BPM
    forces: [{ type: 'inflow', U: 'strouhal', lock: 0.6 }], obstacles: [{ x: 0.2, y: 0.5, r: 0.07 }],
    sources: [{ x: 0.2, y: 0.5 + 0.075, r: 0.012, c: 0, rate: 3 }, { x: 0.2, y: 0.5 - 0.075, r: 0.012, c: 1, rate: 3 },
              { x: 0.02, y: 0.3, r: 0.006, c: 2, rate: 1.2 }, { x: 0.02, y: 0.7, r: 0.006, c: 2, rate: 1.2 }],
    // the user's audition (1 Dec): the base flow was near-black (the sources' dye swept out in ~2 s); srcGain puts
    // SRC_GAIN x the dye into the street (13-flow-lab-set.mjs VORTEX; ?srcGain=1 is vortex as before)
    params: { ...BASE, curl: 5, dissipation: 0.25, srcGain: SET.VORTEX.SRC_GAIN }, palette: ['#ff4f6d', '#3fc8ff', '#f4e9b8'],
    music: { kick: 'pulse', snare: 'none', downbeat: 'none' } },
  kh: { name: 'kh', engine: 'fluid',
    forces: [{ type: 'bands', U: 90 }], obstacles: [],
    sources: [{ band: 'top', c: 0, rate: 1.5 }, { band: 'bottom', c: 1, rate: 1.5 }],
    // the user (2 Dec): "goes almost white after some minutes": orange and blue are complements and their mix is
    // white; it fades 1 + mixFade times as fast, the layers' own colours as before (13-flow-lab-set.mjs MIX.KH)
    params: { ...BASE, curl: 10, dissipation: 0.05, mixFade: SET.MIX.KH }, palette: ['#ffb14a', '#4a7dff', '#ffffff'],
    music: { kick: 'nudge', snare: 'curl', downbeat: 'none' } },
  plume: { name: 'plume', engine: 'fluid',
    forces: [{ type: 'buoyancy', sigma: 120, cool: 0.5, heat: { x: 0.5, y: 0.06, r: 0.03, rate: 2.5 } }, { type: 'wind', strength: 25 }], obstacles: [],
    sources: [{ x: 0.5, y: 0.06, r: 0.025, c: 0, rate: 3 }],
    params: { ...BASE, curl: 14, dissipation: 0.2, wind: 25, exposure: 0.6, tone: 1 }, palette: ['#ff7a2f', '#ffd36b', '#8a5cff'],
    music: { kick: 'heat', snare: 'curl', downbeat: 'none' } },
  ink: { name: 'ink', engine: 'fluid',
    forces: [{ type: 'wind', strength: 40 }], obstacles: [], sources: [],
    // the user's audition (1 Dec): "when all colours have mixed it looks dirty": the grey mix fades 1 + mixFade times
    // as fast as a clean colour, so a new splat stays clean (the fade knob still sets both)
    params: { ...BASE, curl: 18, dissipation: 0.12, splatRadius: 0.5, wind: 40, mixFade: SET.MIX.INK }, palette: ['#ff3d9a', '#29e0c0', '#ffd23f', '#7b5cff'],
    music: { kick: 'splat', snare: 'splat', downbeat: 'bigsplat' } },
  rocks: { name: 'rocks', engine: 'fluid',
    forces: [{ type: 'inflow', U: 154 }, { type: 'wind', strength: 15 }],
    // #58, user: "more interesting and not just simple circles, add more flow and make it more contrast":
    // rounded polygons (3–7 sides) and noise blobs, each turned; inflow 1.4×, vorticity up, two-colour dye
    // user (28 Oct): "not just polygons. Like actual rocks": sides 2 = a chipped stone, each its own seed (phase)
    obstacles: [{ x: 0.3, y: 0.3, r: 0.068, sides: 2, rot: 0.4, amp: 0.035, phase: 1.3 }, { x: 0.38, y: 0.68, r: 0.082, sides: 2, rot: 2.2, amp: 0.04, phase: 4.1 },
                { x: 0.56, y: 0.45, r: 0.062, sides: 2, rot: 1.9, amp: 0.03, phase: 7.7 }, { x: 0.7, y: 0.22, r: 0.072, sides: 2, rot: 5.1, amp: 0.04, phase: 2.9 },
                { x: 0.8, y: 0.7, r: 0.064, sides: 2, rot: 3.3, amp: 0.035, phase: 5.5 }],
    // neighbouring streams in fixed vermilion / azure: they blend to magenta where wakes meet (QA box: the
    // red/cyan swap every bar blended to grey, colour −79 %); `alternate: true` still swaps them per bar
    // user on the rocks: "Need more fluid coming": ten wider streams at 1.5× the rate (was six at 2.2)
    sources: [0.07, 0.16, 0.25, 0.34, 0.43, 0.52, 0.61, 0.7, 0.79, 0.88].map((y, i) => ({ x: 0.02, y, r: 0.016, c: i % 2, rate: 3.3 })),
    params: { ...BASE, curl: 8, dissipation: 0.2, wind: 15 }, palette: ['#ff5a3c', '#2f8bff', '#f2f2f2'],
    music: { kick: 'pulse', snare: 'splat', downbeat: 'none' } },
  curl: { name: 'curl', engine: 'curl',
    forces: [], obstacles: [], sources: [{ x: 0.3, y: 0.5, r: 0.03, c: 0, rate: 1.2 }, { x: 0.7, y: 0.5, r: 0.03, c: 1, rate: 1.2 }, { x: 0.5, y: 0.25, r: 0.03, c: 2, rate: 1.2 }],
    params: { ...BASE, curl: 0, dissipation: 0.3, noiseScale: 2.2, octaves: 4, wind: 90, exposure: 0.6, tone: 1 }, palette: ['#ff6b6b', '#4ecdc4', '#ffe66d'],
    music: { kick: 'speed', snare: 'none', downbeat: 'none' } },
};
export const clone = o => JSON.parse(JSON.stringify(o));
export const hex = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
export const toHex = c => '#' + c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
// safe ranges for 🎲 and for sliders (ISF-style inputs)
export const RANGES = { curl: [0, 40], dissipation: [0, 2], viscosity: [0, 20], pressureIters: [5, 120], splatRadius: [0.05, 1.5], noiseScale: [0.5, 8], wind: [0, 200], velDissipation: [0, 0.5], octaves: [1, 5], exposure: [-1, 2], tone: [0, 1], mixFade: [0, 20] };
export const RAND = { curl: [1, 25], dissipation: [0.05, 0.6], viscosity: [0, 3], splatRadius: [0.15, 0.8], noiseScale: [1, 5], wind: [0, 80] };

export const lerp = (a, b, t) => a + (b - a) * t;
export function effective(st, settings, bars) {   // the blended recipe for this frame (st and settings: the page's; a finished morph moves st.next to st.cur)
  const A = st.cur, B = st.next;
  let m = 0;
  if (B) { m = Math.min(1, Math.max(0, (bars - st.morphStart) / settings.morphBars)); if (m >= 1) { st.cur = B; st.next = null; return effective(st, settings, bars); } }
  const layers = B ? [[A, 1 - m], [B, m]] : [[A, 1]];
  const params = {};
  for (const k of Object.keys(BASE)) params[k] = B ? lerp(A.params[k] ?? BASE[k], B.params[k] ?? BASE[k], m) : (A.params[k] ?? BASE[k]);
  const palA = A.palette.map(hex), palB = B ? B.palette.map(hex) : palA;
  const palette = palA.map((c, i) => B ? c.map((v, j) => lerp(v, palB[i % palB.length][j], m)) : c);
  return { layers, params, palette, m };
}
