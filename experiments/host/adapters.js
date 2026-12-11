// What differs between the three new-style pages, one adapter per scene, keyed by the scene's NAME: the __qa row
// names (aurora, tunnel, bang), the knob numbers and the HUD line are not in the modules' exports, so they cannot be
// keyed by exports. Everything here is copied from that scene's page; nothing is shared until two pages share it.
//   title, hudName, surface, theme   the page's title, HUD line and colours
//   drop [S, d]                      #88's drop hook: the next drop at bar d of an S-bar section
//   lanes                            the beat lanes the scene answers (audio.due)
//   knobs { name: default }          ?<name>Knob=N for the macro of that name (beatKnob is the host's, default 1)
//   macroAliases                     ?speed= etc. for macros 1, 2, …
//   detail [[key, lo, hi, default]]  page options passed to init: whole numbers, or [key, lo, hi, default, 'real'],
//                                    [key, true|false], [key, 'text'] or [key, 'text', [choices]] (host/options.js)
//   setup({ q, num, now, win, doc, params, scene })   page-only URL options and furniture (a label overlay) at load;
//                                    the controls(t) it returns adds to the frame's controls
//   hud(m, v)                        the middle of the HUD line (hudLine(ctx), optional: the whole line, host/loop.js)
//   qa({ S, params, state })         the scene's own __qa rows (qaTail: rows the page puts after view / metrics)
// Optional seams, each filled from the scene's own module (a scene without them runs as before):
//   controls(ctx)                    sees the clock, params and raw knob / button events, release too (host/controls.js)
//   beforeFrame(input, ctx)          shapes the input the scene's frame() gets (host/loop.js)
//   seed({ q, num, random })         the scene's seed rule, in place of the host's 1..1e6, default 1 (host/options.js)
//   set(name, value, scene)          a switch or choice the controller set (host/map.js createButtons); true: taken
import * as M29 from '../29-neon-tunnel-math.mjs';

const knobsOf = (params, names) => Object.fromEntries([['beat', params.beatKnob], ...names.map(n => [n, params[n + 'Knob']])]);

const aurora = {
  title: '28 · Aurora', hudName: '28 aurora', surface: 'curtains',
  theme: { text: '#e6f2ee', h3: '#2cff9a', label: '#b9cfc8', border: '#1f3a33', button: '#0b1512', on: '#183c2f', onBorder: '#2cff9a', link: '#36d6ff' },
  drop: [16, 0], lanes: ['kick'], knobs: { height: 2, colour: 3 }, macroAliases: [], detail: [],
  hud: (m, v) => ` · section ${v.section} · beat ${m.w.toFixed(2)} · light ${m.glow.toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get aurora() { const m = S.metrics || {}; return { act: m.act, w: m.w, tau: m.tau, glow: m.glow, surge: m.surge, height: m.height, colour: m.colour, ripples: m.ripples, ripplesStarted: m.ripplesStarted, ripplesFromEnergy: m.ripplesFromEnergy, knobs: knobsOf(params, ['height', 'colour']), controls: state.ctlNow }; },
  }),
};

const neonTunnel = {
  title: '29 · Neon Tunnel', hudName: '29 neon tunnel', surface: 'tunnel',
  theme: { text: '#f3e8ff', h3: '#ff2e88', label: '#d8c8ec', border: '#3a1f4a', button: '#12081c', on: '#3b0f2a', onBorder: '#ff2e88', link: '#22e6ff' },
  drop: [16, 12], lanes: ['kick', 'hat'], knobs: { speed: 2, turn: 3, change: 4 }, macroAliases: ['speed', 'turn', 'change'],
  detail: [['colourSet', 0, 3, 0]],
  // QA: a fixed target (stills: centred, hard left, the top corner, mid turn) and a fixed ring shape (a still with a
  // shape morph under way), each from a given second after load
  setup({ q, num, now }) {
    const qaT = (() => { const s = (q('qaTarget') || '').split(',').map(Number); return s.length === 2 && s.every(Number.isFinite) ? s.map(x => Math.max(-1, Math.min(1, x))) : null; })();
    const qaTAt = num('qaTargetAt', 0, 3600) || 0, loadT = now();
    const qaS = (() => { const n = parseInt(q('qaShape'), 10); return n >= 0 && n < M29.SHAPES.length ? n : null; })(), qaSAt = num('qaShapeAt', 0, 3600) || 0;
    return t => ({
      qaTarget: qaT && (t - loadT) / 1000 >= qaTAt ? qaT : null,
      qaShape: qaS !== null && (t - loadT) / 1000 >= qaSAt ? qaS : null,
    });
  },
  hud: (m, v) => `${v.build ? ' · build' : ''} · ${v.shape} · ${m.rateWant} a beat · ${m.change.every ? 'change ' + m.change.every + ' bars' : 'hold'} · ${v.colourSetName} · target ${v.target.x.toFixed(2)},${v.target.y.toFixed(2)} · roll ${(v.roll * 180 / Math.PI).toFixed(1)}° · beat ${m.w.toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get tunnel() { const m = S.metrics || {}, v = S.view || {}; return { rate: m.rate, rateWant: m.rateWant, ringsPerBeat: m.ringsPerBeat, passed: m.passed, maxTurn: m.maxTurn, maxRollDeg: m.maxRollDeg, maxWidenRate: m.maxWidenRate, act: m.act, w: m.w, kicksStarted: m.kicksStarted, kicksFromEnergy: m.kicksFromEnergy, target: v.target, goal: v.goal, farEnd: v.farEnd, roll: v.roll, widen: v.widen, shape: v.shape, source: v.source, knobs: knobsOf(params, ['speed', 'turn', 'change']), controls: state.ctlNow }; },
    get impulses() { return (S.metrics && S.metrics.impulses) || null; }, get change() { return (S.metrics && S.metrics.change) || null; }, get shape() { return (S.metrics && S.metrics.shape) || null; }, comfort: { ...M29.COMFORT },
  }),
};

const littleBang2 = {
  title: '18 · Little Bang 2', hudName: '18 little bang 2', surface: 'tube',
  theme: { text: '#e8eef5', h3: '#ffc83d', label: '#c3cbe0', border: '#23284a', button: '#0b0d1a', on: '#1d2557', onBorder: '#1f4bff', link: '#36d6ff' },
  drop: [16, 12], lanes: ['kick'], knobs: { speed: 2 }, macroAliases: ['speed'], detail: [],
  hud: (m, v) => `${v.drop ? ' · drop' : ''} · speed ${m.speed.toFixed(1)} · beat ${m.w.toFixed(2)} · light ${m.glow.toFixed(2)}`,
  qa: ({ S, params, state }) => ({
    get bang() { const m = S.metrics || {}; return { speed: m.speed, speedTarget: m.speedTarget, hoopRate: m.hoopRate, hoopAmp: m.hoopAmp, act: m.act, w: m.w, glow: m.glow, kicksStarted: m.kicksStarted, kicksFromEnergy: m.kicksFromEnergy, rayPeaks: m.rayPeaks, collisions: m.collisions, fire: m.fire, knobs: knobsOf(params, ['speed']), controls: state.ctlNow }; },
  }),
  qaTail: ({ S }) => ({ get crossings() { return S.events; } }),
};

export const ADAPTERS = { '28-aurora': aurora, '29-neon-tunnel': neonTunnel, '18-little-bang-2': littleBang2 };
export const adapterFor = name => (Object.prototype.hasOwnProperty.call(ADAPTERS, name) ? ADAPTERS[name] : null);

// A scene the table above does not list may bring its own adapter as `export const HOST = { … }`, the same shape as
// an entry here (so a new hosted scene is new files only). bootHost checks it with this before the host starts: null
// when it is usable, else the first bad field, named, so the page says what to fix rather than crashing mid-start.
const isObj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStr = x => typeof x === 'string' && x.length > 0;
const isNum = x => typeof x === 'number' && Number.isFinite(x);
const KNOB_NAME = /^[a-z][a-zA-Z0-9]*$/;
const isDetail = d => Array.isArray(d) && isStr(d[0]) && (
  ((d.length === 4 || (d.length === 5 && d[4] === 'real')) && d.slice(1, 4).every(isNum)) ||
  (d.length === 2 && typeof d[1] === 'boolean') ||
  ((d.length === 2 || (d.length === 3 && Array.isArray(d[2]) && d[2].every(c => typeof c === 'string') && d[2].includes(d[1]))) && typeof d[1] === 'string'));
export function checkAdapter(a) {
  if (!isObj(a)) return 'HOST must be an object (the shape of an ADAPTERS entry in host/adapters.js)';
  for (const k of ['title', 'hudName', 'surface']) if (!isStr(a[k])) return `HOST.${k} must be a non-empty string`;
  if (!isObj(a.theme) || !Object.values(a.theme).every(v => typeof v === 'string')) return 'HOST.theme must be an object of colour strings';
  if (!Array.isArray(a.drop) || a.drop.length !== 2 || !a.drop.every(isNum)) return 'HOST.drop must be [S, d]: the next drop at bar d of an S-bar section';
  if (!Array.isArray(a.lanes) || !a.lanes.length || !a.lanes.every(isStr)) return "HOST.lanes must be a non-empty array of lane names (e.g. ['kick'])";
  if (!isObj(a.knobs) || !Object.entries(a.knobs).every(([k, n]) => KNOB_NAME.test(k) && Number.isInteger(n) && n >= 1 && n <= 8))
    return 'HOST.knobs must be { macroName: knob number 1..8 }';
  if (!Array.isArray(a.macroAliases) || !a.macroAliases.every(isStr)) return 'HOST.macroAliases must be an array of names';
  if (!Array.isArray(a.detail) || !a.detail.every(isDetail))
    return "HOST.detail must be an array of [key, lo, hi, default] (+ 'real'), [key, true|false] or [key, 'text', [choices]?]";
  for (const k of ['hud', 'qa']) if (typeof a[k] !== 'function') return `HOST.${k} must be a function`;
  if (a.maxSize !== undefined && !(Array.isArray(a.maxSize) && a.maxSize.length === 2 && a.maxSize.every(n => Number.isInteger(n) && n >= 1)))
    return 'HOST.maxSize must be [w, h], whole numbers of pixels, when given (the drawing buffer\'s cap; else 3840x2160)';
  if (a.ownEnergy !== undefined && typeof a.ownEnergy !== 'boolean') return 'HOST.ownEnergy must be true or false when given (the scene calls audio.read() itself)';
  for (const k of ['setup', 'qaTail', 'hudLine', 'controls', 'beforeFrame', 'seed', 'set']) if (a[k] !== undefined && typeof a[k] !== 'function') return `HOST.${k} must be a function when given`;
  return null;
}
