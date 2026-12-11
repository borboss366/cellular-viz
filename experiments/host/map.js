// Controls, stage 1 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md, "Stages", 1): what a hosted scene can be told (its module's
// CONTROLS) and which of its slot's knobs tells it (the set entry's map, else the scene's own layout). Nothing new on
// the hardware: the layout is written into the *Knob options every hosted page already reads (the host's
// ?speedKnob=2, Hodge's own ?diveKnob, Neon Lines' ?thickKnob), so the pick-up, slot B's half, the adapters and the
// scenes' frame code get exactly the numbers they got before.
//   CONTROLS   [{ name, label, kind: 'range' | 'choice' | 'switch' | 'action', default, values (a choice's), amount }]
//              beat first; declaration order is the scene's own layout: knob1-4 take its first four ranges
//   ?map=      the entry's map as one option, written by set.js: control.name pairs joined by _, '-' for nothing,
//              e.g. map=knob2.dive_knob3.glint_knob4.-; empty: the scene's own layout. No ?map: the page reads its
//              *Knob options as before (tests, old links). With ?map the map wins over any old *Knob option.
// Stage 1 maps knob1-knob4 only; any other control, a name the scene does not declare, or a name that is not a range
// is reported once (console and __controls.problems) and ignored.
export const KINDS = ['range', 'choice', 'switch', 'action'];
export const STAGE1 = ['knob1', 'knob2', 'knob3', 'knob4'];
export const NAME = /^[a-z][a-zA-Z0-9]*$/;
export const CONTROL = /^(?:(?:knob|fader|button)[1-9][0-9]?|pad)$/;
export const PUBLISH_MS = 250;   // the monitor's rows: at most 4 messages a second, never one per frame (#448)
const NOTHING = '-';

// null when the list is a usable declaration, else the first problem in words
export function checkControls(list) {
  if (!Array.isArray(list) || !list.length) return 'CONTROLS must be a non-empty list';
  const seen = new Set();
  for (const [i, c] of list.entries()) {
    const at = `CONTROLS[${i}]`;
    if (!c || !NAME.test(c.name)) return `${at}.name must be a name like "speed"`;
    if (seen.has(c.name)) return `${at}: "${c.name}" twice`;
    seen.add(c.name);
    if (typeof c.label !== 'string' || !c.label) return `${at}.label must be text`;
    if (!KINDS.includes(c.kind)) return `${at}.kind must be one of ${KINDS.join(', ')}`;
    if (c.kind === 'range' && !(c.default >= 0 && c.default <= 1)) return `${at}.default must be 0..1 for a range`;
    if (c.kind === 'choice' && !(Array.isArray(c.values) && c.values.length > 1 && c.values.includes(c.default))) return `${at}: a choice lists its values, the default among them`;
    if (c.kind === 'switch' && typeof c.default !== 'boolean') return `${at}.default must be true or false for a switch`;
    if (c.amount !== undefined && !(c.amount === true && c.kind === 'range')) return `${at}.amount: true, on a range only`;
  }
  return list[0].name === 'beat' && list[0].kind === 'range' ? null : 'CONTROLS[0] must be the range "beat"';
}

// ?map= text -> [[control, name | null]] and the problems with it
export function parseMap(text) {
  const lines = [], problems = [];
  for (const part of String(text || '').split('_')) {
    if (!part) continue;
    const [control, name, more] = part.split('.');
    if (more !== undefined || name === undefined || !CONTROL.test(control) || !(name === NOTHING || NAME.test(name))) { problems.push(`map: "${part}" is not control.name`); continue; }
    lines.push([control, name === NOTHING ? null : name]);
  }
  return { lines, problems };
}

// the scene's own layout: knob1-4 take its first four ranges, in declaration order
export function suggested(controls) {
  const ranges = controls.filter(c => c.kind === 'range').map(c => c.name);
  return Object.fromEntries(STAGE1.map((k, i) => [k, ranges[i] || null]));
}

// the scene's layout with the map's lines over it; a refused line is reported and changes nothing
export function layoutOf(controls, lines, report) {
  const layout = suggested(controls), placed = new Map(), kind = new Map(controls.map(c => [c.name, c.kind]));
  for (const [control, name] of lines) {
    if (!STAGE1.includes(control)) { report(`map: ${control} is not mapped in stage 1 (knob1-knob4 only; faders, buttons and the pad come in stages 2 and 3)`); continue; }
    if (name !== null && !kind.has(name)) { report(`map: ${control} -> "${name}": the scene declares no such control; ignored`); continue; }
    if (name !== null && kind.get(name) !== 'range') { report(`map: ${control} -> "${name}" is a ${kind.get(name)}; a knob takes a range in stage 1`); continue; }
    if (placed.has(control)) { report(`map: ${control} twice; the first line holds`); continue; }
    if (name !== null && [...placed.values()].includes(name)) { report(`map: "${name}" is on two knobs; the first holds`); continue; }
    // a name the map places leaves the knob the scene's layout gave it
    if (name !== null) for (const k of STAGE1) if (layout[k] === name && !placed.has(k)) layout[k] = null;
    layout[control] = name; placed.set(control, name);
  }
  return layout;
}

// the slot this page plays in: slot.html?slot=B is its parent (a scene opened alone has none)
export function slotOf(win) {
  try { const p = win && win.parent; if (!p || p === win) return null; const s = new URLSearchParams(p.location.search).get('slot'); return s === 'A' || s === 'B' ? s : null; } catch (e) { return null; }
}

// search -> { search (the options the page reads), map (true: ?map was given), layout, list, problems }
// list: every declared control, with the knob (1-8, slot B's half in) a range is on, else null
export function resolveMap({ search, mod, adapter = {}, slot = null, report = () => {} }) {
  const q = new URLSearchParams(search || ''), problems = [];
  const say = m => { problems.push(m); report(m); };
  const controls = mod && mod.CONTROLS, bad = controls === undefined ? 'the scene declares no CONTROLS' : checkControls(controls);
  const hasMap = q.has('map');
  if (bad) { if (q.get('map')) say(`map ignored: ${bad}`); return { search: String(search || ''), map: false, layout: null, list: [], problems }; }
  const off = slot === 'B' ? 4 : 0, defaults = { beat: 1, ...(adapter.knobs || {}) };
  let layout = null;
  if (hasMap) {
    const { lines, problems: p } = parseMap(q.get('map'));
    p.forEach(say);
    layout = layoutOf(controls, lines, say);
    const on = Object.fromEntries(Object.entries(layout).filter(([, n]) => n).map(([k, n]) => [n, STAGE1.indexOf(k) + 1 + off]));
    // the map wins: every declared range's *Knob option is the layout's (0: no knob, for a name the page would default)
    for (const c of controls) {
      if (c.kind !== 'range') continue;
      const key = c.name + 'Knob';
      q.delete(key);
      if (on[c.name]) q.set(key, String(on[c.name]));
      else if (c.name in defaults) q.set(key, '0');
    }
  }
  const knobOf = c => {
    if (c.kind !== 'range') return null;
    const raw = q.get(c.name + 'Knob'), n = raw === null ? defaults[c.name] : parseInt(raw, 10);
    return Number.isInteger(n) && n >= 1 && n <= 8 ? n : null;
  };
  const list = controls.map(c => ({ name: c.name, label: c.label, kind: c.kind, knob: knobOf(c) }));
  for (const x of list) if (x.knob) x.control = 'knob' + (x.knob - off >= 1 ? x.knob - off : x.knob);
  const s = q.toString();
  return { search: s ? '?' + s : '', map: hasMap, layout, list, problems };
}

// the conductor's shape (slot.js's controls message): [{ knob, name }] by knob
export const knobList = resolved => resolved.list.filter(x => x.knob).map(x => ({ knob: x.knob, name: x.name })).sort((a, b) => a.knob - b.knob);

// this frame's value 0..1 of a control on a knob: beat, its gain over G_MAX 3; any other range, the knob's position
// (the frame's c.thick, c.mix are already in the scene's own units: Neon Lines' 0.25..4, Lattice Gas's 1..6)
const unit = x => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : null);
function valueOf(x, c, clock) {
  if (x.name === 'beat' && c && Number.isFinite(c.beatGain)) return unit(c.beatGain / 3);
  try { return unit(clock && Array.isArray(clock.knobs) ? clock.knobs[x.knob - 1] : null); } catch (e) { return null; }
}

// window.__controls for the monitor (stage-monitor.js reads it through the slot, as it reads the scene's canvas):
// { v: 1, seq, slot, scene, controls: [{ control, knob, name, label, kind, value }], problems }, a new object at most
// every PUBLISH_MS; tick(t, c, clock) runs each frame and costs one comparison between messages
export function createPublisher({ win, resolved, name, slot }) {
  let seq = 0, last = -Infinity;
  const on = resolved.list.filter(x => x.knob);
  const publish = (c, clock) => {
    win.__controls = { v: 1, seq: seq++, slot, scene: name, problems: resolved.problems.slice(),
      controls: on.map(x => ({ control: x.control, knob: x.knob, name: x.name, label: x.label, kind: x.kind, value: valueOf(x, c, clock) })) };
  };
  publish(null, null);
  return { tick(t, c, clock) { if (t - last >= PUBLISH_MS) { last = t; publish(c, clock); } } };
}
