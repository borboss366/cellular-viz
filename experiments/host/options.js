// URL options, as the three new-style pages read them (28-aurora.html, 29-neon-tunnel.html, 18-little-bang-2.html;
// deleted in stage 2's clean-up, 11 Dec).
// The returned params object is the live settings object: the clock reads bpm, bpb, muted and the drum patterns from
// it at every step, so it is handed to Clock.create as it is and changed in place.

import { VIRTUAL } from './map.js';

export function queryReaders(search) {
  const query = new URLSearchParams(search || '');
  const q = k => query.get(k);
  const num = (k, lo, hi) => { const v = parseFloat(q(k)); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null; };
  // ?nameKnob=0: no knob (host/map.js writes it for a name its map takes off the knobs); else a place in the host's
  // table under ?map (1..VIRTUAL, 12), on an address with no ?map the controller's knob (1-8), or the default
  const cap = query.has('map') ? VIRTUAL : 8;
  const knobParam = (k, d) => { if (q(k) === '0') return 0; const n = parseInt(q(k), 10); return n >= 1 && n <= cap ? n : d; };
  return { q, num, knobParam };
}

// adapter (host/adapters.js): knobs { name: default number }, macroAliases ['speed', ...] (?speed= sets macro 1, …),
// detail: page options passed to init, each [key, lo, hi, default] (a whole number), [key, lo, hi, default, 'real']
// (not rounded), [key, true|false] (?key=1|0|true|false) or [key, 'text'] / [key, 'text', ['choice', …]] (text, one of
// the choices when given). seed: the adapter's seed rule, seed({ q, num, random }) → { seed, write } (write: put it in
// the address bar, as a page does with a seed it picked); random() → a whole number 0..2^32-1, 0 when none is to hand.
export const SEED_MAX = 4294967295;
const isDetailNum = d => typeof d[1] === 'number';
function detailValue(d, q, num) {
  const [k, a, b] = d;
  if (isDetailNum(d)) { const v = num(k, a, d[2]); return v === null ? null : d[4] === 'real' ? v : Math.round(v); }
  const raw = q(k);
  if (raw === null) return null;
  if (typeof a === 'boolean') return raw === '1' || raw === 'true' ? true : raw === '0' || raw === 'false' ? false : null;
  return Array.isArray(b) && !b.includes(raw) ? null : raw;
}
export function readOptions(search, { MACROS, adapter, random = () => 0 }) {
  const { q, num, knobParam } = queryReaders(search);
  const params = { bpm: 120, bpb: 4, muted: false, startBar: 0, labels: true, seed: 1, renderScale: 0.5,
    macro: MACROS.map(m => m.default), kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' };
  const detail = adapter.detail || [];
  for (const d of detail) params[d[0]] = isDetailNum(d) ? d[3] : d[1];
  for (let i = 1; i <= MACROS.length; i++) { const v = num('macro' + i, 0, 1); if (v !== null) params.macro[i - 1] = v; }
  (adapter.macroAliases || []).forEach((k, i) => { const v = num(k, 0, 1); if (v !== null) params.macro[i] = v; });
  for (const [k, lo, hi] of [['bpm', 60, 180], ['startBar', 0, 4096], ['seed', 1, 1e6], ['renderScale', 0.25, 1]]) { const v = num(k, lo, hi); if (v !== null) params[k] = v; }
  params.seed = Math.round(params.seed);
  for (const d of detail) {
    const v = detailValue(d, q, num);
    if (v !== null) params[d[0]] = v;
    else if (isDetailNum(d) && d[4] !== 'real') params[d[0]] = Math.round(params[d[0]]);
  }
  // the adapter's seed rule, when it has one, replaces the host's (1..1e6, default 1)
  let seedWrite = false;
  if (adapter.seed) {
    const r = adapter.seed({ q, num, random }) || {};
    if (Number.isFinite(r.seed)) params.seed = Math.max(1, Math.min(SEED_MAX, Math.round(r.seed)));
    seedWrite = !!r.write;
  }
  params.labels = q('labels') !== '0'; params.muted = q('muted') === '1';
  params.beatKnob = knobParam('beatKnob', 1);
  for (const [name, d] of Object.entries(adapter.knobs || {})) params[name + 'Knob'] = knobParam(name + 'Knob', d);
  params.beatGain = num('beatGain', 0, 3);
  return { params, q, num, seedWrite };
}

// ?s=<name>: a scene module next to the page, NN-name only (no paths, no dots)
export const SCENE_NAME = /^\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const validSceneName = s => typeof s === 'string' && SCENE_NAME.test(s);
