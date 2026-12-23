// Flow Lab's controls (#526 stage 6, docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, "Stage 6"): what each range does to a
// recipe, as pure functions so node can test them. The scene (13-flow-lab.mjs) declares CONTROLS and reads the values;
// this file turns them into the frame's params and the music's factors.
//
// Every range is 0..1 with s = 2v - 1. Its middle (v 0.5) is the recipe's own value: each curve is today * k^s
// (k^0 = 1, x * 1 = x), today * 2v, or today + s. A value never touched is null and changes nothing at all, so with
// nothing touched every recipe draws what it drew before stage 6 (frozen-flow-lab.test.mjs).
//
// What a control means is decided by what the recipe has, never by its name (the brief's engine rule). Where a
// control has no meaning as such, it takes the nearest one (the user's rulings Q1, 22 Dec), because button 4 takes any
// set entry through all six recipes under that entry's one map, so a control left out would be lit and dead:
//   wind   a Strouhal inflow (vortex): its strength, with the sim clock slowed by the same factor, so the street still
//          sheds on the beat; two bands (kh): the shear; else the wind (0 .. 2x today)
//   speed  a Strouhal inflow: 1/2, 1 or 2 sheddings a beat (thirds of the travel), the wake lock following
//   size   a recipe whose beat drops no splat: kh's nudge width; vortex, plume and curl's source (and heat) radius
//   swirl  the pure curl engine (curl): the noise scale
//   thick  the pure curl engine: the noise octaves
import { RANGES, PRESETS, hex } from './13-flow-lab-recipes.mjs';

// the factors the music file and the scene read (st.C); NONE changes nothing (x * 1, x + 0)
export const NONE = Object.freeze({ E: 1, kU: 1, khK: 1, srcR: 1, nudgeW: 1, P: 1, lockP: 1, clear: 0 });
// the clear button: the dye fades by CLEAR.DISS per second more, decaying with CLEAR.TAU s (about 2 % left)
export const CLEAR = { DISS: 20, TAU: 0.2, OFF: 1e-3 };
// the order the palette button walks (the recipe's choices)
export const PALETTE_ORDER = ['vortex', 'kh', 'ink', 'plume', 'rocks', 'curl'];
export const RANGE_NAMES = ['beat', 'energy', 'fade', 'curl', 'wind', 'size', 'colour', 'thick', 'exposure', 'speed'];

const clampTo = (k, x) => (RANGES[k] ? Math.max(RANGES[k][0], Math.min(RANGES[k][1], x)) : x);
const unit = v => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null);
// what the recipe has (the current one: a morph changes meanings when it finishes)
export function shapeOf(R) {
  const forces = (R && R.forces) || [], music = (R && R.music) || {};
  const acts = [music.kick, music.snare, music.downbeat];
  return { strouhal: forces.some(f => f.type === 'inflow' && f.U === 'strouhal'), bands: forces.some(f => f.type === 'bands'),
    pureCurl: !!R && R.engine === 'curl', splats: acts.some(a => a === 'splat' || a === 'bigsplat'), nudge: acts.includes('nudge') };
}

// a hue turn by angle a (radians) around the grey axis: a rotation matrix on RGB, clamped 0..1
export function hueTurn(c, a) {
  const cs = Math.cos(a), sn = Math.sin(a), k = (1 - cs) / 3, r3 = Math.sqrt(1 / 3) * sn;
  const m = [cs + k, k - r3, k + r3, k + r3, cs + k, k - r3, k - r3, k + r3, cs + k];
  return [0, 1, 2].map(i => Math.max(0, Math.min(1, m[3 * i] * c[0] + m[3 * i + 1] * c[1] + m[3 * i + 2] * c[2])));
}

// this frame's blend (eff: { params, palette, ... }) with the controls' values ({ name: 0..1 | null }) on it.
// R: the current recipe (what it has decides the meanings); palShift: the palette button's presses.
// -> { params, palette, C } (copies; eff and the recipe are not changed). C: the factors for the music file and the
// scene's clock (NONE's keys).
export function apply(eff, R, values = {}, palShift = 0) {
  const sh = shapeOf(R), p = { ...eff.params }, C = { ...NONE };
  const v = n => unit(values[n]), S = n => 2 * v(n) - 1;
  if (v('energy') !== null) C.E = Math.pow(3, S('energy'));
  // fade: the dye's dissipation only. The mix pass fades a grey mix at uDiss * (1 + uMixFade * w) (advectFS), so the
  // grey mix's fade already moves with it, the ratio to a clean colour's kept (review #569: scaling mixFade too squared it)
  if (v('fade') !== null) p.dissipation = clampTo('dissipation', p.dissipation * Math.pow(4, S('fade')));
  if (v('curl') !== null) {
    if (sh.pureCurl) p.noiseScale = clampTo('noiseScale', p.noiseScale * Math.pow(2, S('curl')));
    else p.curl = clampTo('curl', p.curl * Math.pow(3, S('curl')));
  }
  if (v('wind') !== null) {
    if (sh.strouhal) C.kU = Math.pow(2, S('wind') / 2);
    else if (sh.bands) C.khK = Math.pow(2, S('wind'));
    else p.wind = clampTo('wind', p.wind * 2 * v('wind'));
  }
  if (v('size') !== null) {
    p.splatRadius = clampTo('splatRadius', p.splatRadius * Math.pow(2, S('size')));
    if (!sh.splats && sh.nudge) C.nudgeW = Math.pow(4, S('size'));
    else if (!sh.splats) C.srcR = Math.pow(2, S('size') / 2);
  }
  if (v('thick') !== null) {
    const s = S('thick');
    if (sh.pureCurl) p.octaves = Math.max(1, Math.min(5, Math.round(p.octaves - 3 * s)));
    else if (s > 0) p.viscosity = clampTo('viscosity', p.viscosity + 4 * s);
    else if (s < 0) p.velDissipation = p.velDissipation * (1 + s);
  }
  if (v('exposure') !== null) p.exposure = clampTo('exposure', (p.exposure || 0) + S('exposure'));
  if (v('speed') !== null) {
    if (sh.strouhal) { const x = v('speed'); C.P = C.lockP = x < 1 / 3 ? 0.5 : x > 2 / 3 ? 2 : 1; }
    else C.P = Math.pow(2, S('speed'));
  }
  // the palette: the palette button's recipe's colours, then the colour knob's turn (new dye only)
  let palette = eff.palette;
  const k = ((palShift % PALETTE_ORDER.length) + PALETTE_ORDER.length) % PALETTE_ORDER.length;
  if (k) { const own = Math.max(0, PALETTE_ORDER.indexOf(R && R.name)); palette = PRESETS[PALETTE_ORDER[(own + k) % PALETTE_ORDER.length]].palette.map(hex); }
  if (v('colour') !== null && S('colour') !== 0) { const a = Math.PI * S('colour'); palette = palette.map(c => hueTurn(c, a)); }
  return { params: p, palette, C };
}

// a range's value from the clock: n is its *Knob number (the host's place under ?map, or the controller's knob on an
// old line); a value the host holds (clock.knobs.held) comes through at once, a controller's knob through the pick-up
// (the first value seen is where the last scene left it). fake: QA's stand-in (0..1), which wins.
export function readValue(clock, n, pick, pickup, fake) {
  if (fake !== null && fake !== undefined && Number.isFinite(+fake)) return unit(+fake);
  if (!(Number.isInteger(n) && n >= 1)) return null;
  let raw = null, held = false;
  try { raw = clock && typeof clock.knob === 'function' ? clock.knob(n) : null; held = !!(clock && clock.knobs && clock.knobs.held); } catch (e) { raw = null; }
  if (raw === null || raw === undefined || !Number.isFinite(+raw)) return null;
  return held ? unit(+raw) : pickup(pick, n, raw);
}
// ?qaControls=curl:1,thick:0 -> { curl: 1, thick: 0 } (QA only: the box's ends run and the tests)
export function parseQaControls(text) {
  const out = {};
  for (const part of String(text || '').split(',')) {
    const [k, x] = part.split(':'), n = parseFloat(x);
    if (RANGE_NAMES.includes(k) && k !== 'beat' && Number.isFinite(n)) out[k] = Math.max(0, Math.min(1, n));
  }
  return out;
}
