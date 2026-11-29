// URL options, as the three new-style pages read them (28-aurora.html, 29-neon-tunnel.html, 18-little-bang-2.html).
// The returned params object is the live settings object: the clock reads bpm, bpb, muted and the drum patterns from
// it at every step, so it is handed to Clock.create as it is and changed in place.

export function queryReaders(search) {
  const query = new URLSearchParams(search || '');
  const q = k => query.get(k);
  const num = (k, lo, hi) => { const v = parseFloat(q(k)); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null; };
  const knobParam = (k, d) => { const n = parseInt(q(k), 10); return n >= 1 && n <= 8 ? n : d; };
  return { q, num, knobParam };
}

// adapter (host/adapters.js): knobs { name: default number }, macroAliases ['speed', ...] (?speed= sets macro 1, …),
// detail [[key, lo, hi, default]] (whole numbers, passed to init)
export function readOptions(search, { MACROS, adapter }) {
  const { q, num, knobParam } = queryReaders(search);
  const params = { bpm: 120, bpb: 4, muted: false, startBar: 0, labels: true, seed: 1, renderScale: 0.5,
    macro: MACROS.map(m => m.default), kick: 'x...x...x...x...', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.' };
  const detail = adapter.detail || [];
  for (const [k, , , d] of detail) params[k] = d;
  for (let i = 1; i <= MACROS.length; i++) { const v = num('macro' + i, 0, 1); if (v !== null) params.macro[i - 1] = v; }
  (adapter.macroAliases || []).forEach((k, i) => { const v = num(k, 0, 1); if (v !== null) params.macro[i] = v; });
  const ranges = [['bpm', 60, 180], ['startBar', 0, 4096], ['seed', 1, 1e6], ['renderScale', 0.25, 1], ...detail.map(([k, lo, hi]) => [k, lo, hi])];
  for (const [k, lo, hi] of ranges) { const v = num(k, lo, hi); if (v !== null) params[k] = v; }
  params.seed = Math.round(params.seed);
  for (const [k] of detail) params[k] = Math.round(params[k]);
  params.labels = q('labels') !== '0'; params.muted = q('muted') === '1';
  params.beatKnob = knobParam('beatKnob', 1);
  for (const [name, d] of Object.entries(adapter.knobs || {})) params[name + 'Knob'] = knobParam(name + 'Knob', d);
  params.beatGain = num('beatGain', 0, 3);
  return { params, q, num };
}

// ?s=<name>: a scene module next to the page, NN-name only (no paths, no dots)
export const SCENE_NAME = /^\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const validSceneName = s => typeof s === 'string' && SCENE_NAME.test(s);
