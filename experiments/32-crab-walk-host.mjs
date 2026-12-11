// 32 · Crab Walk: the host side, apart from the scene (docs/CELLULAR_VIZ_BRIEF_CRAB_WALK.md, "Controls"). The #85
// manifest (MACROS, TRIGGERS, DETAIL) and the scene host's adapter (HOST, the shape of an ADAPTERS entry in
// host/adapters.js, checked by checkAdapter). 32-crab-walk.mjs re-exports all four; this file never imports the scene,
// so the scene, its maths and this file are built side by side. qa/runner/test/crabwalk32-host.test.mjs checks it.
// Knobs: beat on 1 (the host's beat gain; the maths turns it into the share of crabs that snap), speed 2 (the step
// division), crowd 3 (how many crabs), colour 4 (the shell hue; at the top it changes by section).
import { METRICS } from './32-crab-walk-math.mjs';

// the step division and the hue are steps, so a turn of either lands on a beat (as 29's speed); the crowd is smooth.
// colour starts at its top (the hue changes by section, the brief's look; the maths' KNOB_DEFAULT colour is 1 too)
// No intensity macro: the brief has no light control, and the gates are not met by dimming (the skill, section 3)
export const MACROS = [
  { slot: 'macro1', name: 'speed', label: 'speed (steps a beat)', default: 0.5, quantise: 'beat' },
  { slot: 'macro2', name: 'crowd', label: 'crowd', default: 0.5, quantise: 'none' },
  { slot: 'macro3', name: 'colour', label: 'colour (top: by section)', default: 1, quantise: 'beat' },
];
// Z, X and C as the other hosted scenes (not B or `: panic.js has those). A turn, a wave or an everybody under way
// finishes before another is taken; all start on the beat, so the crowd moves together with the music. 'everybody'
// (the brief, "The twerk", 3 Dec): a third of the crowd turns its back on the next bar line and shakes for one bar
// (the scene's press(3) → trig.everybody; the maths waits for the bar line and ignores a press while one is under way)
export const TRIGGERS = [
  { slot: 'trigger1', name: 'turn', label: 'everyone turn round', key: 'Z', mode: 'tap', timing: 'beat', repeats: 'ignore', attackMs: 0, decayMs: 1000 },
  { slot: 'trigger2', name: 'wave', label: 'the wave', key: 'X', mode: 'tap', timing: 'beat', repeats: 'ignore', attackMs: 0, decayMs: 2000 },
  { slot: 'trigger3', name: 'everybody', label: 'everybody twerk', key: 'C', mode: 'tap', timing: 'beat', repeats: 'ignore', attackMs: 0, decayMs: 2000 },
];
// controls, stage 1 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md; host/map.js reads it): what this scene can be told, as data.
// Beat first, then MACROS as ranges and TRIGGERS as actions, under their names. The order is the scene's own
// layout: knob1-4 take the first four ranges unless the set's map says otherwise.
export const CONTROLS = [
  { name: 'beat', label: 'beat strength', kind: 'range', default: 0.5 },
  { name: 'speed', label: 'speed (steps a beat)', kind: 'range', default: 0.5 },
  { name: 'crowd', label: 'crowd', kind: 'range', default: 0.5, amount: true },
  { name: 'colour', label: 'colour (top: by section)', kind: 'range', default: 1 },
  { name: 'turn', label: 'everyone turn round', kind: 'action' },
  { name: 'wave', label: 'the wave', kind: 'action' },
  { name: 'everybody', label: 'everybody twerk', kind: 'action' },
];
// twerk: the twerk's rate (the maths' knobs.twerk): 0 none, and then every float is today's; 1 the brief's (about one
// crab every two bars at the middle crowd); 2 twice that. The scene host passes HOST.detail to init as whole numbers
// (host/options.js rounds them), so ?twerk= reaches the scene as 0, 1 or 2
export const DETAIL = [
  { name: 'seed', type: 'long', default: 1, min: 1, max: 1e6 },
  { name: 'renderScale', type: 'float', default: 0.5, min: 0.25, max: 1 },
  { name: 'twerk', type: 'float', default: 1, min: 0, max: 2 },
];

// the HUD runs before the first frame has metrics, so a missing number prints a dash rather than throwing
const num = (x, d = 0) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '–');
const knobsOf = (params, names) => Object.fromEntries([['beat', params.beatKnob], ...names.map(n => [n, params[n + 'Knob']])]);
const KNOBS = { speed: 2, crowd: 3, colour: 4 };

// No drop in the brief. The section change (bar 0 of 16: the hue changes and every row turns round) is the nearest
// thing, so #88's drop hook jumps there, as 28 Aurora's does
export const HOST = {
  title: '32 · Crab Walk', hudName: '32 crab walk', surface: 'beach',
  theme: { text: '#f4fbff', h3: '#ff5a4d', label: '#c6d4e4', border: '#1a2234', button: '#05070f', on: '#3a1512', onBorder: '#ff5a4d', link: '#3fe0ff' },
  drop: [16, 0], lanes: ['kick'], knobs: { ...KNOBS }, macroAliases: MACROS.map(m => m.name),
  detail: [['twerk', 0, 2, 1]],   // ?twerk= → init's opts.twerk (as DETAIL's)
  hud: (m = {}) => `${m.turning ? ' · turn' : ''}${m.wave ? ' · wave' : ''} · ${num(m.crabs)} crabs in ${num(m.rows)} rows · ${num(m.snapping)} snap (${num(m.share, 2)})` +
    ` · step ${num(m.division)} · hue ${num(m.hue, 2)} · section ${num(m.section)} · beat ${num(m.w, 2)}`,
  qa: ({ S, params, state }) => ({
    get crab() {
      const m = S.metrics || {};
      return { ...Object.fromEntries(METRICS.map(k => [k, m[k]])), knobs: knobsOf(params, Object.keys(KNOBS)), controls: state.ctlNow };
    },
  }),
};
