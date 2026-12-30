// Controls, stage 1 (docs/CELLULAR_VIZ_BRIEF_CONTROLS.md, "Stages", 1): what a hosted scene can be told (its module's
// CONTROLS) and which of its slot's knobs tells it (the set entry's map, else the scene's own layout). Nothing new on
// the hardware: the layout is written into the *Knob options every hosted page already reads (the host's
// ?speedKnob=2, Hodge's own ?diveKnob, Neon Lines' ?thickKnob), so the pick-up, slot B's half, the adapters and the
// scenes' frame code get exactly the numbers they got before.
//   CONTROLS   [{ name, label, kind: 'range' | 'choice' | 'switch' | 'action', default, values (a choice's), amount, fader4 }]
//              beat first; declaration order is the scene's own layout: knob1-4 take its first four ranges
//   ?map=      the entry's map as one option, written by set.js: control.name pairs joined by _, '-' for nothing,
//              e.g. map=knob2.dive_knob3.glint_knob4.-; empty: the scene's own layout. No ?map: the page reads its
//              *Knob options as before (tests, old links). With ?map the map wins over any old *Knob option.
// Stage 2: button1-4 (the lower row on the controller's scene page) take actions, switches (hold: true, on while the
// button is down) and choices (the next value each press, wrapping); with no map line the scene's actions and switches
// fill them in declaration order. Any other control, a name the scene does not declare, or a kind the control cannot
// take is reported once (console and __controls.problems) and ignored.
// Stage 3 (relative knobs, the faders as values): a slot has knob1-12 (row 1 knob1-4, row 2 knob5-8, row 3 knob9-12,
// its four columns of the device) and fader2-4 (its 2nd to 4th faders; the 1st is its level on the stage). The scene's
// own layout: beat on fader2, the ranges marked amount and fader4 (#579) on fader3 and fader4, the others on knob1-12.
// With ?map the host holds the values (host/values.js): the page's *Knob options then name a range by its place among
// the scene's ranges (beat = 1), which host/values.js answers for, not the controller's knob numbers.
export const KINDS = ['range', 'choice', 'switch', 'action'];
export const KNOBS = Array.from({ length: 12 }, (_, i) => 'knob' + (i + 1)), FADERS = ['fader2', 'fader3', 'fader4'];
export const STAGE1 = KNOBS.slice(0, 4), BUTTONS = ['button1', 'button2', 'button3', 'button4'], VIRTUAL = 12;   // the host's table under ?map (values.js), not the device's 8 knobs: Flow Lab has 10 ranges (the user, 22 Dec)
const ON_BUTTON = ['action', 'switch', 'choice'];
const takes = (ctl, kind) => (BUTTONS.includes(ctl) ? ON_BUTTON.includes(kind) : KNOBS.includes(ctl) ? kind === 'range' || kind === 'choice' : kind === 'range');
export const NAME = /^[a-z][a-zA-Z0-9]*$/;
export const CONTROL = /^(?:(?:knob|fader|button)[1-9][0-9]?|pad)$/;
export const PUBLISH_MS = 250, BLINK_MS = 500;   // the monitor's rows: at most 4 messages a second, never one per frame (#448)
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
    if (c.fader4 !== undefined && !(c.fader4 === true && c.kind === 'range' && c.name !== 'beat' && !c.amount && list.filter(x => x && x.fader4 !== undefined).length === 1)) return `${at}.fader4: true, on one range that is not beat or the amount (#579)`;
    if (c.hold !== undefined && !(c.hold === true && c.kind === 'switch' && c.default === false)) return `${at}.hold: true, on a switch that is off by default`;
    if (c.trigger !== undefined && !(NAME.test(c.trigger) && c.kind !== 'range' && c.kind !== 'choice')) return `${at}.trigger: the TRIGGERS name of an action or switch`;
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

// the scene's own layout: beat on fader2, its amount on fader3, its other ranges on knob1-12 in order, button1-4 its
// first four actions and switches, in order; fader4 the range marked fader4 (#579: Flow Lab's fade), else only by the map; choices only by the map
export function suggested(controls) {
  const of = kinds => controls.filter(c => kinds.includes(c.kind)).map(c => c.name), presses = of(['action', 'switch']), on = f => (controls.find(c => c.kind === 'range' && c[f] === true && c.name !== 'beat') || {}).name || null;
  const amount = on('amount'), f4 = on('fader4'), ranges = of(['range']).filter(n => n !== 'beat' && n !== amount && n !== f4);
  return Object.fromEntries([...KNOBS.map((k, i) => [k, ranges[i] || null]), ['fader2', controls.some(c => c.name === 'beat' && c.kind === 'range') ? 'beat' : null],
    ['fader3', amount], ['fader4', f4], ...BUTTONS.map((b, i) => [b, presses[i] || null])]);
}

// the scene's layout with the map's lines over it; a refused line is reported and changes nothing
export function layoutOf(controls, lines, report) {
  const layout = suggested(controls), placed = new Map(), kind = new Map(controls.map(c => [c.name, c.kind]));
  for (const [control, name] of lines) {
    if (!(control in layout)) { if (control !== 'pad') report(`map: ${control} is not a control of the slot (knob1-knob12, fader2-fader4, button1-button4, pad; fader1 is the level)`); continue; }   // the pad: host/gestures.js createPad
    if (name !== null && !kind.has(name)) { report(`map: ${control} -> "${name}": the scene declares no such control; ignored`); continue; }
    if (name !== null && !takes(control, kind.get(name))) { report(`map: ${control} -> "${name}" is a ${kind.get(name)}; ${BUTTONS.includes(control) ? 'a button takes an action, a switch or a choice' : KNOBS.includes(control) ? 'a knob takes a range or a choice' : 'a fader takes a range'}`); continue; }
    if (placed.has(control)) { report(`map: ${control} twice; the first line holds`); continue; }
    if (name !== null && [...placed.values()].includes(name)) { report(`map: "${name}" is on two controls; the first holds`); continue; }
    placed.set(control, name);
  }
  // the map's lines stand. The knobs: the scene's own layout fills the rest, in its order, leaving out what the map
  // placed, so a value the map moves away leaves no gap (stage 3: Hodge's dive on fader4, its other ranges from knob1).
  // The buttons and faders as in stage 2: a name the map places leaves the control the scene's layout gave it
  const taken = new Set([...placed.values()].filter(n => n !== null));
  const names = KNOBS.map(k => layout[k]).filter(n => n !== null && !taken.has(n));
  for (const k of KNOBS) layout[k] = placed.has(k) ? placed.get(k) : names.shift() || null;
  for (const k of [...FADERS, ...BUTTONS]) layout[k] = placed.has(k) ? placed.get(k) : taken.has(layout[k]) ? null : layout[k];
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
  // stage 3: a range's place among the scene's ranges (beat = 1), the number its *Knob option carries under ?map
  const virt = new Map(controls.filter(c => c.kind === 'range').map((c, i) => [c.name, i + 1]));
  if (hasMap) {
    const { lines, problems: p } = parseMap(q.get('map'));
    p.forEach(say);
    layout = layoutOf(controls, lines, say);
    const placed = new Set(Object.entries(layout).filter(([k, n]) => n && !BUTTONS.includes(k)).map(([, n]) => n));
    // the map wins: every declared range's *Knob option names its place, when a knob or a fader holds it (0: on none,
    // for a name the page would default); past the VIRTUAL-th (12th) range a scene's ranges cannot be read through them
    for (const c of controls) {
      if (c.kind !== 'range') continue;
      const key = c.name + 'Knob', v = virt.get(c.name);
      q.delete(key);
      if (placed.has(c.name) && v <= VIRTUAL) q.set(key, String(v));
      else if (c.name in defaults) q.set(key, '0');
      if (placed.has(c.name) && v > VIRTUAL) say(`map: "${c.name}" is the scene's range number ${v}; a page reads at most ${VIRTUAL} through its *Knob options`);
    }
  }
  const knobOf = c => {
    if (c.kind !== 'range') return null;
    const raw = q.get(c.name + 'Knob'), n = raw === null ? defaults[c.name] : parseInt(raw, 10);
    return Number.isInteger(n) && n >= 1 && n <= 8 ? n : null;
  };
  const list = controls.map(c => ({ name: c.name, label: c.label, kind: c.kind, knob: hasMap ? null : knobOf(c) }));
  if (hasMap) {
    // stage 3: where each placed value is on the device: a knob's column (1-8, slot B's half in) and row, a fader's number
    for (const [control, n] of Object.entries(layout)) {
      const x = n && list.find(y => y.name === n);
      if (!x || BUTTONS.includes(control)) continue;
      x.control = control;
      if (KNOBS.includes(control)) Object.assign(x, knobAt(control, slot));
      else x.fader = FADERS.indexOf(control) + 2 + off;
      if (virt.has(n)) x.virt = virt.get(n);
    }
  } else for (const x of list) if (x.knob) x.control = 'knob' + (x.knob - off >= 1 ? x.knob - off : x.knob);
  // the buttons: the map's (no ?map: the scene's own layout), slot B's half in
  const buttons = layout || suggested(controls);
  BUTTONS.forEach((b, i) => { const x = buttons[b] && list.find(y => y.name === buttons[b]); if (x) Object.assign(x, { control: b, button: i + 1 + off }); });
  const s = q.toString();
  return { search: s ? '?' + s : '', map: hasMap, layout, list, problems };
}

export const knobAt = (control, slot) => { const i = KNOBS.indexOf(control); return { knob: (i % 4) + 1 + (slot === 'B' ? 4 : 0), row: Math.floor(i / 4) + 1 }; };   // knob1-12 on the device: column (1-8, B's half in), row; also the pad's
// the conductor's shape (slot.js's controls message): [{ knob, name }] by knob (stage 3: row 1's)
export const knobList = resolved => resolved.list.filter(x => x.knob && (x.row || 1) === 1).map(x => ({ knob: x.knob, name: x.name })).sort((a, b) => a.knob - b.knob);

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
// buttons (stage 2): [{ control, button, name, label, kind, value, lit }] from createButtons' view; now() publishes at
// once (a press), with the last frame's values
// stage 3 (values: host/values.js, under ?map): a knob's row and a fader's number too, and the values the host holds
export function createPublisher({ win, resolved, name, slot, buttons = () => [], values = null }) {
  let seq = 0, last = -Infinity, c0 = null, k0 = null;
  const on = resolved.list.filter(x => x.knob || x.fader);
  const value = (x, c, clock) => (x.get ? x.get() : values ? values.shown(x.name) : valueOf(x, c, clock));   // x.get: the pad's knobs (host/gestures.js)
  const publish = (c, clock) => {
    c0 = c; k0 = clock;
    win.__controls = { v: 1, seq: seq++, slot, scene: name, problems: resolved.problems.slice(), buttons: buttons(),
      controls: on.map(x => ({ control: x.control, knob: x.knob || null, row: x.row || (x.knob ? 1 : null), fader: x.fader || null, name: x.name, label: x.label, kind: x.kind, value: value(x, c, clock) })) };
  };
  publish(null, null);
  return { tick(t, c, clock) { if (t - last >= PUBLISH_MS) { last = t; publish(c, clock); } }, now: () => publish(c0, k0) };
}

// The scene page's buttons (stage 2): the conductor's { type: 'button', slot, n (1-4, the slot's own), down } for this
// page's slot (a page alone answers slot A, as its knobs do). An action presses its trigger and releases it at the
// release, as the keys do; a switch flips (a hold: on at the press, off at the release); a choice steps and wraps.
// The host keeps switches and choices: told to the scene through adapter.set(name, value, scene) when it takes it,
// else a switch with a trigger presses (on) and releases (off) it; kept in store (the slot window's sessionStorage) by
// key, so a reloaded scene gets them back. releaseAll(): what every held button holds is let go (the page goes away).
export function createButtons({ resolved, mod, adapter = {}, ctl, scene, params = {}, slot = null, store = null, key = '', now = () => 0, changed = () => {} }) {
  const list = resolved.list.filter(x => x.button), held = new Map(), val = {}, start = {}, lit = {};
  const decl = new Map((mod.CONTROLS || []).map(c => [c.name, c])), trig = x => mod.TRIGGERS.findIndex(t => t.name === (decl.get(x.name).trigger || x.name)) + 1;
  const kept = x => x.kind === 'choice' || (x.kind === 'switch' && !decl.get(x.name).hold);
  const all = [...list, ...resolved.list.filter(x => x.kind === 'switch' && !x.button && !decl.get(x.name).hold)];   // #575: a switch off the buttons too (resolveMap's checked list)
  // checked on load (sets stage 2): broken, not an object, or a name this scene lacks: dropped with a line
  let savedText = null, saved = null; try { savedText = store ? store.getItem(key) : null; saved = JSON.parse(savedText ?? '{}'); } catch (e) { saved = null; }
  const warnSaved = why => { try { console.warn(`stored setting ${key} (switches): ${why}; dropped to the default`); } catch (e) { /* no console */ } };
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) { if (savedText !== null) warnSaved('not an object of switch values'); saved = {}; }
  const gone = Object.keys(saved).filter(n => !all.some(x => x.name === n && kept(x))); if (gone.length) { warnSaved(`${gone.length} name(s) this scene does not have`); for (const n of gone) delete saved[n]; }
  function tell(x, v) {
    val[x.name] = v;
    if (kept(x)) { saved[x.name] = v; try { if (store) store.setItem(key, JSON.stringify(saved)); } catch (e) { /* not kept */ } }
    if (adapter.set && adapter.set(x.name, v, scene)) return;
    if (x.kind === 'switch' && trig(x)) { if (v) ctl.pressTrigger(trig(x), 0, 'controller'); else ctl.releaseTrigger(trig(x), 'controller'); }
  }
  for (const x of all) {
    if (x.kind === 'action') continue;
    const d = decl.get(x.name), own = params[x.name], ok = v => (x.kind === 'switch' ? typeof v === 'boolean' : d.values.includes(v));
    val[x.name] = start[x.name] = ok(own) ? own : d.default;   // what the scene starts with (Lenia's ?lights=1)
    if (kept(x) && ok(saved[x.name])) val[x.name] = saved[x.name]; else if (x.name in saved) { warnSaved(`${x.name}: ${JSON.stringify(saved[x.name])} is not a value this scene takes`); delete saved[x.name]; }
  }
  function press(n, down) {
    const x = list.find(y => y.control === 'button' + n);
    if (!x || held.has(n) === down) return false;   // nothing on it; a second press or a release with no press
    if (down) held.set(n, x); else held.delete(n);
    const d = decl.get(x.name);
    if (x.kind === 'action') { if (down) { lit[x.name] = now(); ctl.pressTrigger(trig(x), 0, 'controller'); } else ctl.releaseTrigger(trig(x), 'controller'); }
    else if (x.kind === 'switch' && d.hold) tell(x, down);
    else if (down) tell(x, x.kind === 'switch' ? !val[x.name] : d.values[(d.values.indexOf(val[x.name]) + 1) % d.values.length]);
    changed();
    return true;
  }
  // #575: a key, page button or __qa press of a non-hold switch's trigger flips the host's value as a button does, never scene.press (its release too)
  if (ctl && typeof ctl.route === 'function') ctl.route(({ type, i }) => { const x = i > 0 && all.find(y => y.kind === 'switch' && kept(y) && trig(y) === i); if (x && type === 'press') { tell(x, !val[x.name]); changed(); } return !!x; });
  return {
    // the switches and choices the scene does not have yet (kept from before a reload): once, after its init
    restore() { for (const x of all) if (kept(x) && val[x.name] !== start[x.name]) tell(x, val[x.name]); },
    message(m) { return !!m && m.type === 'button' && m.slot === (slot || 'A') && Number.isInteger(m.n) && press(m.n, !!m.down); },
    releaseAll() { for (const n of [...held.keys()]) press(n, false); },
    // the monitor's marks and the controller's lights: an action is lit while held and for BLINK_MS after its press
    view: () => list.map(x => { const down = [...held.values()].includes(x);
      return { control: x.control, button: x.button, name: x.name, label: x.label, kind: x.kind, value: x.kind === 'action' ? down : val[x.name],
        lit: x.kind === 'action' ? down || now() - (lit[x.name] ?? -1e9) < BLINK_MS : val[x.name] === true }; }),
  };
}
