// Flow Lab, stage 6 (docs/CELLULAR_VIZ_BRIEF_FLOW_LAB_ENGINE.md, "Stage 6"): the controls as declared and what each does
// per recipe (experiments/13-flow-lab-controls.mjs), in node. The declaration passes the host's checks and lays out as
// the brief's table; untouched and at the middle every recipe gets today's numbers exactly; at every end the numbers
// are finite and inside the lab's ranges; and no lit control is dead on any recipe (its end changes what reaches the
// engine or the display). What the ends do to the solver on a GPU (NaN, divergence, frame time) is qa/check-13-ends.mjs,
// on the box. The picture with nothing touched: frozen-flow-lab.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import * as CTL from '../../../experiments/13-flow-lab-controls.mjs';
import * as RECIPES from '../../../experiments/13-flow-lab-recipes.mjs';
import * as MUSIC from '../../../experiments/13-flow-lab-music.mjs';
import * as SET from '../../../experiments/13-flow-lab-set.mjs';
import { CONTROLS, TRIGGERS, HOST, RECIPE_NAMES } from '../../../experiments/13-flow-lab.mjs';
import { checkControls, layoutOf, resolveMap, VIRTUAL } from '../../../experiments/host/map.js';
import { checkMap, resolveSet } from '../../../experiments/sets.mjs';
import * as SetsMap from '../../../experiments/sets-map.mjs';
import { CAT } from './fixtures/catalogue.mjs';

const require = createRequire(import.meta.url);
const SETJSON = JSON.parse(fs.readFileSync(new URL('../../../experiments/set.json', import.meta.url), 'utf8'));
const SetLib = require('../../../experiments/set.js');
const RANGES = CONTROLS.filter(c => c.kind === 'range').map(c => c.name);
const OWN = RANGES.filter(n => n !== 'beat');   // beat is the host's (clock.beatGain), unchanged
const ENTRIES = SETJSON.scenes.filter(e => e.query && e.query.s === '13-flow-lab');

test('flow-lab controls: the declaration passes the host\'s checks; names fit the controller\'s display', () => {
  assert.equal(checkControls(CONTROLS), null);
  assert.deepEqual(RANGES, CTL.RANGE_NAMES, 'the ranges, in the order the scene reads them');
  // the display shows "A <label> <value>": a range's 0.62, a choice's longest value
  for (const c of CONTROLS) { const line = `A ${c.label} ${c.kind === 'choice' ? c.values.reduce((a, b) => (b.length > a.length ? b : a)) : '0.62'}`; assert.ok(line.length <= 16, `"${line}" fits the display's 16 characters`); }
  assert.deepEqual(CONTROLS.find(c => c.name === 'recipe').values, RECIPE_NAMES, 'the recipe is a choice of the six');
  // every action presses a trigger the scene has
  for (const c of CONTROLS.filter(x => x.kind === 'action')) assert.ok(TRIGGERS.some(t => t.name === (c.trigger || c.name)), `${c.name}: its trigger`);
  assert.equal(CONTROLS.find(c => c.name === 'nextRecipe').trigger, 'morph', 'button 4 is Z\'s own morph');
  assert.ok(RANGES.length > 8 && RANGES.length <= VIRTUAL, `${RANGES.length} ranges, the host reads ${VIRTUAL}`);
});

// the brief's table, written out by hand (#579): the show's layout at the rig, so neither path below can drift with the other
const TABLE = { knob1: 'curl', knob2: 'wind', knob3: 'size', knob4: 'colour', knob5: 'thick', knob6: 'exposure', knob7: 'speed', knob8: null,
  knob9: null, knob10: null, knob11: null, knob12: null, fader2: 'beat', fader3: 'energy', fader4: 'fade',
  button1: 'splat', button2: 'clear', button3: 'palette', button4: 'nextRecipe' };

test('flow-lab controls: the set entries carry no map (#579); the scene\'s own layout is the brief\'s table', () => {
  assert.deepEqual(ENTRIES.map(e => [e.name, e.query.recipe, e.map]), [['Flow Lab ink', 'ink', undefined], ['Flow Lab vortex', 'vortex', undefined], ['Flow Lab kh', 'kh', undefined]]);
  for (const e of ENTRIES) assert.ok(!Object.keys(e.query).some(k => /Knob$/.test(k) && k !== 'beatKnob'), `${e.name}: no old *Knob params`);
  const problems = [], L = layoutOf(CONTROLS, [], m => problems.push(m));
  assert.deepEqual(problems, []);
  assert.deepEqual(L, TABLE);
  // a show line copied by hand ({ fader4: fade }, as before #579) still stands and changes nothing
  assert.deepEqual(checkMap(CONTROLS, { fader4: 'fade' }), []);
  assert.deepEqual(layoutOf(CONTROLS, [['fader4', 'fade']], m => problems.push(m)), TABLE);
  assert.deepEqual(problems, []);
  // the labels as the controller shows them (the brief's names)
  const label = n => CONTROLS.find(c => c.name === n).label;
  assert.deepEqual(['knob1', 'knob2', 'knob3', 'knob4', 'knob5', 'knob6', 'knob7', 'fader2', 'fader3', 'fader4', 'button1', 'button2', 'button3', 'button4'].map(k => label(L[k])),
    ['swirl', 'wind', 'size', 'colour', 'thick', 'exposure', 'speed', 'beat', 'energy', 'fade', 'splat', 'clear', 'palette', 'recipe']);
});

// #579's "done when": an entry added on the sets page and the show set's entry put every control in the same place
test('flow-lab controls (#579): a sets-page entry and the show entry put every control in the same place, slot A and B', () => {
  const card = CAT.scenes.find(c => c.id === '13-flow-lab');
  assert.equal(card.controls.find(c => c.name === 'fade').fader4, true, 'the catalogue carries the mark (else the sets page draws the old layout)');
  assert.deepEqual(card.controls.find(c => c.name === 'fade').on, ['fader4']);
  assert.deepEqual(SetsMap.layout(card.controls, undefined), TABLE, 'the sets page\'s picture of a new entry');
  // what the host makes of an address: every declared control with the place it is on, the device's numbers too
  const placed = (url, slot) => {
    const R = resolveMap({ search: url.slice(url.indexOf('?')), mod: { CONTROLS }, adapter: HOST, slot });
    assert.deepEqual(R.problems, [], `${slot}: no problem`);
    return { layout: R.layout, list: R.list.map(({ name, control, knob, row, fader, button }) => ({ name, control, knob, row, fader, button })) };
  };
  for (const e of ENTRIES) for (const slot of ['A', 'B']) {
    // the sets page adds { s, options } and no map; the slots build it through sets.mjs resolveSet, as for any named set
    const named = resolveSet({ name: 'home', scenes: [{ s: '13-flow-lab', options: { recipe: e.query.recipe } }] }, { catalogue: CAT, show: SETJSON });
    assert.equal(named.scenes[0].map, undefined, 'a named entry gets no map');
    const show = placed(SetLib.buildUrl(SETJSON, e), slot), page = placed(SetLib.buildUrl(named, named.scenes[0]), slot);
    assert.deepEqual(page, show, `${e.name} ${slot}: the same place for every control`);
    assert.deepEqual(show.layout, TABLE, `${e.name} ${slot}: the show's layout`);
    const off = slot === 'B' ? 4 : 0, at = n => show.list.find(x => x.name === n);
    assert.deepEqual([at('fade').fader, at('energy').fader, at('curl').knob, at('curl').row], [4 + off, 3 + off, 1 + off, 1]);
  }
});

test('flow-lab controls (#579): fader4: true is refused on beat, on the amount, on a non-range and on two ranges', () => {
  const base = () => CONTROLS.map(c => ({ ...c }));
  const with4 = (...names) => base().map(c => (names.includes(c.name) ? { ...c, fader4: true } : c.name === 'fade' ? (({ fader4, ...r }) => r)(c) : c));
  assert.equal(checkControls(with4('wind')), null, 'on any one other range');
  for (const names of [['beat'], ['energy'], ['splat'], ['recipe'], ['wind', 'size']]) assert.match(checkControls(with4(...names)) || '', /fader4: true, on one range/, names.join(' + '));
  assert.match(checkControls(base().map(c => (c.name === 'fade' ? { ...c, fader4: 1 } : c))) || '', /fader4: true/, 'only true');
  // a map moves it off the fader as for any fader: fader4 is then empty, the knobs take it in order
  const L = layoutOf(CONTROLS, [['knob1', 'fade']], () => {});
  assert.deepEqual([L.knob1, L.knob2, L.fader4], ['fade', 'curl', null]);
});

test('flow-lab controls: the 9th and 10th ranges reach the page through the map (VIRTUAL 12, the user, 22 Dec)', () => {
  for (const e of ENTRIES) for (const slot of ['A', 'B']) {
    const url = SetLib.buildUrl(SETJSON, e), search = url.slice(url.indexOf('?'));
    const R = resolveMap({ search, mod: { CONTROLS }, adapter: HOST, slot });
    assert.deepEqual(R.problems, [], `${e.name} ${slot}: no problem`);
    const q = new URLSearchParams(R.search);
    RANGES.forEach((n, i) => assert.equal(q.get(n + 'Knob'), String(i + 1), `${e.name} ${slot}: ?${n}Knob is its place, ${i + 1}`));
    const off = slot === 'B' ? 4 : 0, at = n => R.list.find(x => x.name === n);
    assert.deepEqual([at('exposure').virt, at('exposure').control, at('exposure').knob, at('exposure').row], [9, 'knob6', 2 + off, 2]);
    assert.deepEqual([at('speed').virt, at('speed').control, at('speed').knob, at('speed').row], [10, 'knob7', 3 + off, 2]);
    assert.deepEqual([at('fade').control, at('fade').fader], ['fader4', 4 + off]);
  }
});

// ---------------------------------------------------------------- what reaches the engine
const SETTINGS = { bpm: 120, fNat: 1.2081, Uref: 219, omega: 1.85, lock: undefined, morphBars: 8 };
const F = { simW: 455, simH: 256, vel: 'vel', dye: 'dye' };
// everything a frame hands the engine and the display for one recipe with these values: the step's input (with the
// beat's pulses raised, so the energy shows), three hits' splats, the exposure, and the clock's rate
function observe(recipe, values) {
  const R = RECIPES.clone(RECIPES.PRESETS[recipe]), st = { cur: R, next: null, morphStart: 0 };
  const eff = RECIPES.effective(st, SETTINGS, 0), A = CTL.apply(eff, R, values);
  eff.params = A.params; eff.palette = A.palette;
  const T = SET.beatTerms(1);
  if (A.C.E !== 1) for (const k of ['pulse', 'nudge', 'curl', 'splat', 'speed']) T[k] *= A.C.E;
  Object.assign(st, { C: A.C, T, kickPulse: 0.5, curlBurst: 0.5, speedPulse: 0.5, sourcesOn: true, simTime: 1, beats: 1.3 });
  const { inp } = MUSIC.stepInput(eff, st, { settings: SETTINGS, F, dt: (1 / 60) * A.C.P, bars: 0, strouhal: () => MUSIC.strouhal(R, F.simH, SETTINGS) });
  const splats = [], fluid = { F, splat: (...a) => splats.push(a) };
  for (const h of [{ lane: 'kick', vel: 1 }, { lane: 'kick', vel: 0.7 }, { lane: 'snare', vel: 0.7 }]) MUSIC.onHit(h, eff, 1, SET.rngAt(1, h.lane, 4), st, fluid);
  const simRate = SET.simRate(SETTINGS.bpm, SETTINGS.fNat, A.C.kU, R.forces.some(f => f.U === 'strouhal'));
  return { A, inp, splats, exposure: eff.params.exposure, simRate };
}
const ser = o => JSON.stringify(o, (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v));
// only what reaches the engine and the display (review #569): not the raw apply() output, where a param nothing reads
// or a factor nothing uses would show a change that never reaches the picture
const reached = o => ser({ inp: o.inp, splats: o.splats, exposure: o.exposure, simRate: o.simRate });

test('flow-lab controls: untouched and at the middle, every recipe gets today\'s numbers exactly', () => {
  for (const r of RECIPE_NAMES) {
    const today = observe(r, {}), mid = observe(r, Object.fromEntries(OWN.map(n => [n, 0.5])));
    assert.deepEqual(today.A.C, { ...CTL.NONE }, `${r}: untouched, no factor`);
    assert.deepEqual(mid.A.C, { ...CTL.NONE }, `${r}: at the middle, no factor`);
    const eff = RECIPES.effective({ cur: RECIPES.clone(RECIPES.PRESETS[r]), next: null }, SETTINGS, 0);
    assert.deepEqual(today.A.params, eff.params, `${r}: untouched, the recipe's params`);
    assert.deepEqual(mid.A.params, eff.params, `${r}: at the middle, the recipe's params (bit for bit)`);
    assert.deepEqual(mid.A.palette, eff.palette, `${r}: at the middle, the recipe's palette`);
    assert.equal(reached(mid), reached(today), `${r}: what reaches the engine at the middle is what reaches it untouched`);
    // one range off its middle shows (the red side of the same comparison)
    assert.notEqual(reached(observe(r, { fade: 0.5 + 1e-6 })), reached(today), `${r}: fade 1e-6 off the middle shows`);
  }
});

test('flow-lab controls: every end, alone and all together, is finite and inside the lab\'s ranges', () => {
  const all = v => Object.fromEntries(OWN.map(n => [n, v]));
  for (const r of RECIPE_NAMES) for (const values of [...OWN.flatMap(n => [{ [n]: 0 }, { [n]: 1 }]), all(0), all(1)]) {
    const o = observe(r, values), at = `${r} ${JSON.stringify(values)}`;
    for (const [k, v] of Object.entries(o.A.params)) {
      assert.ok(Number.isFinite(v), `${at}: ${k} finite`);
      if (RECIPES.RANGES[k]) assert.ok(v >= RECIPES.RANGES[k][0] && v <= RECIPES.RANGES[k][1], `${at}: ${k} ${v} inside ${RECIPES.RANGES[k]}`);
    }
    for (const c of o.A.palette) assert.ok(c.every(x => x >= 0 && x <= 1), `${at}: palette inside 0..1`);
    for (const [k, v] of Object.entries(o.A.C)) assert.ok(Number.isFinite(v) && v >= 0 && v <= 4, `${at}: ${k} ${v}`);
    assert.ok(!/null|NaN|Infinity/.test(ser({ inp: o.inp, s: o.splats })), `${at}: the engine's input is finite`);
  }
});

// the user's rulings Q1 (22 Dec): a control that means nothing for a recipe takes its nearest meaning, so no lit
// control is dead on any recipe (button 4 takes every entry through all six)
test('flow-lab controls: no dead control: each range\'s each end changes what reaches the engine or the display, on every recipe', () => {
  for (const r of RECIPE_NAMES) {
    const today = reached(observe(r, {}));
    for (const n of OWN) for (const v of [0, 1]) assert.notEqual(reached(observe(r, { [n]: v })), today, `${r}: ${n} at ${v} reaches the engine or the display`);
  }
});

test('flow-lab controls: the nearest meanings, as ruled', () => {
  const C = (r, n, v) => observe(r, { [n]: v }).A.C, P = (r, n, v) => observe(r, { [n]: v }).A.params;
  // vortex: wind = the inflow k times as strong, its sim clock 1/k: the street still sheds on the beat
  for (const v of [0, 1]) {
    const o = observe('vortex', { wind: v }), k = Math.pow(2, (2 * v - 1) / 2);
    assert.equal(o.A.C.kU, k); assert.equal(o.inp.forces.U, SETTINGS.Uref * k);
    assert.ok(Math.abs(o.simRate * o.inp.forces.U - observe('vortex', {}).simRate * SETTINGS.Uref) < 1e-9, 'the street drifts at the same speed on screen');
  }
  // vortex: speed = 1/2, 1, 2 sheddings a beat, the wake lock along
  assert.deepEqual([0, 0.2, 0.34, 0.5, 0.66, 0.8, 1].map(v => [C('vortex', 'speed', v).P, C('vortex', 'speed', v).lockP]), [[0.5, 0.5], [0.5, 0.5], [1, 1], [1, 1], [1, 1], [2, 2], [2, 2]]);
  assert.equal(C('ink', 'speed', 1).P, 2); assert.equal(C('ink', 'speed', 1).lockP, 1, 'no lock on the other recipes');
  // size: vortex, plume, curl the sources' radius; kh the nudge's width; ink and rocks the splats only
  for (const r of ['vortex', 'plume', 'curl']) assert.equal(C(r, 'size', 1).srcR, Math.SQRT2, r);
  assert.equal(C('kh', 'size', 1).nudgeW, 4); assert.equal(C('kh', 'size', 1).srcR, 1);
  for (const r of ['ink', 'rocks']) assert.deepEqual([C(r, 'size', 1).srcR, C(r, 'size', 1).nudgeW], [1, 1], r);
  // kh: wind = the shear; curl: swirl = noise scale, thick = octaves
  assert.equal(observe('kh', { wind: 1 }).inp.forces.khU, 90 * 2);
  assert.equal(P('curl', 'curl', 1).noiseScale, 2.2 * 2); assert.equal(P('curl', 'curl', 1).curl, 0);
  assert.deepEqual([P('curl', 'thick', 0).octaves, P('curl', 'thick', 1).octaves], [5, 1]);
  // thick on a fluid: up = viscosity (0 -> 4), down = the velocity's own fade (0.02 -> 0)
  assert.deepEqual([P('ink', 'thick', 1).viscosity, P('ink', 'thick', 0).velDissipation, P('ink', 'thick', 0).viscosity], [4, 0, 0]);
  // colour: a hue turn of 180 degrees at either end; the palette button: the next recipe's colours
  assert.notDeepEqual(observe('kh', { colour: 1 }).A.palette, observe('kh', {}).A.palette);
  const eff = RECIPES.effective({ cur: RECIPES.clone(RECIPES.PRESETS.kh), next: null }, SETTINGS, 0);
  assert.deepEqual(CTL.apply(eff, RECIPES.PRESETS.kh, {}, 1).palette, RECIPES.PRESETS.ink.palette.map(RECIPES.hex), 'kh, palette pressed once: ink\'s');
  assert.deepEqual(CTL.apply(eff, RECIPES.PRESETS.kh, {}, 6).palette, eff.palette, 'six presses: its own again');
  // fade keeps the grey mix's fade in step with a clean colour's (advectFS: k = uDiss * (1 + uMixFade * w)): only the
  // dissipation moves, so grey / clean = 1 + mixFade at every fade (review #569)
  for (const r of ['ink', 'kh']) for (const v of [0, 0.25, 1]) {
    const o = observe(r, { fade: v }), base = observe(r, {}), w = 1;
    const grey = x => x.inp.dissipation * (1 + x.inp.mixFade * w), clean = x => x.inp.dissipation;
    assert.equal(o.inp.mixFade, base.inp.mixFade, `${r} fade ${v}: the mix fade's number`);
    assert.ok(Math.abs(grey(o) / clean(o) - grey(base) / clean(base)) < 1e-12, `${r} fade ${v}: grey / clean the same`);
    assert.ok(Math.abs(grey(o) / grey(base) - clean(o) / clean(base)) < 1e-12, `${r} fade ${v}: the grey mix's fade moves as the dye's`);
  }
  // the QA hook's text
  assert.deepEqual(CTL.parseQaControls('curl:1,thick:0,beat:1,nope:1,speed:2'), { curl: 1, thick: 0, speed: 1 });
});
