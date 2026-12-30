// Sets by name (docs/CELLULAR_VIZ_BRIEF_SETS.md, "A set is a list with a name", stage 3). The user's own sets ("home",
// "friday", "kids") are small files beside the session logs, outside the repo; the show set stays experiments/set.json.
// checkMap(controls, map, gestures?) -> the problems with a hosted entry's map (host/map.js layoutOf's rules, strict;
// a "pad" line names one of the scene's gestures, the catalogue's, as host/gestures.js createPad takes it).
// One module for the page server (qa/conduct-serve.mjs, on save), the pin (tools/pin-set.mjs) and the slots
// (slot.html, on load), so the three refuse the same files for the same reasons.
//
//   a set file   { "name": "home", "scenes": [ { "s": "32-crab-walk" },
//                    { "s": "16-hodge-kaleidoscope", "map": { "fader4": "dive" } },
//                    { "s": "13-flow-lab", "options": { "recipe": "ink" } } ] }
//   s        an id in experiments/scenes.json (the catalogue), hosted or fixed; the same scene may be there twice
//   map      a hosted scene only: control -> one of its declared controls (or null), as host/map.js lays it out;
//            "pad" -> one of its gestures (controls stage 4, #653)
//   options  only the options the catalogue lists for that scene, each value of the option's type (a fixed scene: one
//            of the values the catalogue lists); an old name the scene still takes (the catalogue's oldOptions: Flow Lab's
//            preset, now recipe) is checked and written under its new name
//   Nothing else: the audio and clock defaults are the rig's (the show set's defaults), not the set's.
//
//   SET_NAME, RESERVED       a set's name: lowercase letters, digits, dashes (macOS file names ignore case, so "Home"
//                            and "home" would be one file); "show" (experiments/set.json) and "test" (test-set.json) are
//                            not names a user's set may take
//   checkSet(file, catalogue, { name }) -> [] or every problem, in words (a bad file is refused whole)
//   resolveSet(file, { catalogue, show }) -> a set in set.json's form ({ version, defaults, window, scenes: [{ name,
//                            page, query, map? }] }), what SetLib.buildUrl and SlotLib take. The show set (set.json's
//                            form, version 1) comes back as it is, so the show and a named set build their scenes'
//                            addresses the same way, in one place (SetLib.buildUrl, through SlotLib)
//   A set's options and map are the starting layout, written into each scene's address and nowhere else: nothing here
//   stores a value; the controller's next message wins, as on the show set.
import { layoutOf, NAME, KNOBS, BUTTONS, VIRTUAL } from './host/map.js';
// the controls a set's map may name: as experiments/set.js MAP_CONTROL (knob1-12, fader2-4, button1-4, the pad)
const MAP_CONTROL = /^(?:knob(?:[1-9]|1[0-2])|fader[2-4]|button[1-4]|pad)$/;

// a set entry's map ({ control: name | null }) against the scene's declared controls (the catalogue's): every line
// host/map.js layoutOf would refuse when the page loads, as a problem in words, so a set is refused on save instead of
// a line being ignored on the stage. [] when every line stands. Here, not in host/map.js: that file is at its size limit
// (controls2.test.mjs)
export function checkMap(controls, map, gestures = []) {
  const problems = [], lines = [];
  for (const [control, name] of Object.entries(map || {})) {
    // review #536: checked here, not by layoutOf's `in` (which takes "toString" from the prototype)
    if (!MAP_CONTROL.test(control)) { problems.push(`map: ${control} is not a control of the slot (knob1-knob12, fader2-fader4, button1-button4, pad; fader1 is the level)`); continue; }
    if (name !== null && !(typeof name === 'string' && NAME.test(name))) { problems.push(`map.${control}: a control's name like "speed", or null for nothing`); continue; }
    if (control === 'pad') {
      const g = (Array.isArray(gestures) ? gestures : []).map(x => x && x.name);
      if (name !== null && !g.includes(name)) problems.push(`map: pad -> "${name}": the scene declares no such gesture (${g.join(', ') || 'none'})`);
      continue;
    }
    lines.push([control, name]);
  }
  // the pad takes two knobs and a button no map line names (host/gestures.js createPad)
  if (map && typeof map.pad === 'string' && (lines.filter(([c]) => KNOBS.includes(c)).length > KNOBS.length - 2 || lines.filter(([c]) => BUTTONS.includes(c)).length >= BUTTONS.length))
    problems.push(`map: pad -> "${map.pad}": every knob or every button is on a map line`);
  const layout = layoutOf(controls, lines, m => problems.push(m.replace(/; (?:ignored|the first line holds|the first holds)$/, '')));
  // a range past the VIRTUAL-th (12th) cannot be read through the page's *Knob options (host/map.js resolveMap says so)
  const ranges = controls.filter(c => c.kind === 'range').map(c => c.name);
  for (const [control, n] of Object.entries(layout)) {
    if (n && !BUTTONS.includes(control) && lines.some(([c, x]) => c === control && x === n) && ranges.indexOf(n) + 1 > VIRTUAL)
      problems.push(`map: "${n}" is the scene's range number ${ranges.indexOf(n) + 1}; a page reads at most ${VIRTUAL} through its *Knob options`);
  }
  return problems;
}

export const SET_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const RESERVED = ['show', 'test'];
export const MAX_SCENES = 64, MAX_BYTES = 64 * 1024;
const ENTRY_KEYS = ['s', 'map', 'options'];
// the rig's keys and the knob numbers are never a set's options (the knob numbers are the slot's)
const RIG_KEYS = ['clock', 'audio', 'in', 'capture', 's', 'map'];   // ?scene= is a page's own (Riemann's ribbon)
const SEED_MAX = 4294967295;
const obj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const numOf = v => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);

/** a set name a user's set may take: '' when good, else why not */
export function nameProblem(name) {
  if (typeof name !== 'string' || !SET_NAME.test(name)) return `name ${JSON.stringify(name)}: lowercase letters, digits and dashes, 1 to 40, like "home"`;
  if (RESERVED.includes(name)) return `name "${name}" is reserved (${name === 'show' ? 'experiments/set.json, the show set' : 'test-set.json, the test set'})`;
  return '';
}

/** one option value against the catalogue's option: '' when it fits, else why not */
function valueProblem(o, v) {
  if (v === null || !(typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || Array.isArray(v))) return 'a text, a number, true/false (or a list for a list option)';
  if (Array.isArray(o.values)) return o.values.map(String).includes(String(v)) ? '' : `one of ${o.values.join(', ')}`;
  const n = numOf(v), range = () => (Number.isFinite(o.min) && n < o.min) || (Number.isFinite(o.max) && n > o.max);
  const between = Number.isFinite(o.min) && Number.isFinite(o.max) ? ` from ${o.min} to ${o.max}` : '';
  switch (o.type) {
    case 'int': return Number.isInteger(n) && !range() ? '' : `a whole number${between}`;
    case 'long': return Number.isInteger(n) && n >= 0 && n <= SEED_MAX ? '' : `a whole number from 0 to ${SEED_MAX}`;
    case 'float': case 'real': return Number.isFinite(n) && !range() ? '' : `a number${between}`;
    case 'switch': return [true, false, 'true', 'false', '1', '0', 1, 0].includes(v) ? '' : 'true or false (or 1 / 0)';
    case 'text': return typeof v === 'string' && v.length <= 80 ? '' : 'a text up to 80 characters';
    default: {
      const m = /^float\[(\d+)\]$/.exec(o.type || '');
      if (m) { const a = Array.isArray(v) ? v : String(v).split(','); return a.length === +m[1] && a.map(numOf).every(Number.isFinite) ? '' : `${m[1]} numbers`; }
      return `an option of type ${JSON.stringify(o.type)} this check does not know`;
    }
  }
}

/** every problem with a set file, in words; [] when it is good. name: the name it is saved under (must match) */
export function checkSet(file, catalogue, { name = null } = {}) {
  const errs = [];
  if (!obj(file)) return ['a set is an object: { "name": "home", "scenes": [ { "s": "32-crab-walk" } ] }'];
  for (const k of Object.keys(file)) if (k !== 'name' && k !== 'scenes') errs.push(`"${k}": a set has only "name" and "scenes"`);
  const np = nameProblem(file.name);
  if (np) errs.push(np);
  else if (name !== null && file.name !== name) errs.push(`name "${file.name}" differs from the set it is saved as ("${name}")`);
  const byId = new Map(((catalogue && catalogue.scenes) || []).map(s => [s.id, s]));
  if (!Array.isArray(file.scenes) || !file.scenes.length || file.scenes.length > MAX_SCENES) { errs.push(`scenes: a list of 1 to ${MAX_SCENES} scenes`); return errs; }
  file.scenes.forEach((e, i) => {
    const at = `scenes[${i}]`;
    if (!obj(e)) { errs.push(`${at}: an object like { "s": "32-crab-walk" }`); return; }
    for (const k of Object.keys(e)) if (!ENTRY_KEYS.includes(k)) errs.push(`${at}.${k}: an entry has only s, map and options`);
    const sc = typeof e.s === 'string' ? byId.get(e.s) : null;
    if (!sc) { errs.push(`${at}.s: ${JSON.stringify(e.s)} is not a scene in experiments/scenes.json`); return; }
    const at2 = `${at} (${e.s})`;
    if (e.options !== undefined) {
      if (!obj(e.options)) errs.push(`${at2}.options: an object like { "lights": "1" }`);
      else for (const [k0, v] of Object.entries(e.options)) {
        // an old option name the scene still takes (its HOST.oldOptions, in the catalogue: Flow Lab's preset -> recipe)
        // is checked as the option it became; the old and the new name together say the option twice (review #567: one
        // would silently win in resolveSet)
        const k = newName(sc, k0), o = (sc.options || []).find(x => x.name === k);
        if (k !== k0 && Object.prototype.hasOwnProperty.call(e.options, k)) { errs.push(`${at2}.options.${k0}: the old name of ${k}, which the entry also gives: keep one (${k})`); continue; }
        if (RIG_KEYS.includes(k) || /Knob$/.test(k)) errs.push(`${at2}.options.${k0}: not a scene's option (the rig's, or a knob's number, which is the slot's)`);
        else if (!o) errs.push(`${at2}.options.${k0}: not an option of this scene (it lists ${(sc.options || []).map(x => x.name).join(', ') || 'none'})`);
        else { const why = valueProblem(o, v); if (why) errs.push(`${at2}.options.${k0}: ${JSON.stringify(v)} is not ${why}`); }
      }
    }
    if (e.map !== undefined) {
      if (sc.layout !== 'host') errs.push(`${at2}.map: a fixed scene takes no map (it is not on the scene host; its knobs are its own)`);
      else if (!obj(e.map)) errs.push(`${at2}.map: an object like { "knob2": "speed" }`);
      else if (!Array.isArray(sc.controls) || !sc.controls.length) errs.push(`${at2}.map: the scene declares no controls to map`);
      else for (const p of checkMap(sc.controls, e.map, sc.gestures)) errs.push(`${at2}.${p}`);
    }
  });
  return errs;
}

// an option's name as the scene takes it now: an old name its catalogue entry lists in oldOptions, else as it is
const newName = (sc, k) => (sc && obj(sc.oldOptions) && typeof sc.oldOptions[k] === 'string' && Object.prototype.hasOwnProperty.call(sc.oldOptions, k) ? sc.oldOptions[k] : k);
const sameQuery = (a, b) => { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every(k => k in b && String(a[k]) === String(b[k])); };
const knobsOnly = q => Object.fromEntries(Object.entries(q || {}).filter(([k]) => /Knob$/.test(k)));   // null kept: EQ Calibrate's beatKnob: null
const optionText = v => (Array.isArray(v) ? v.join(',') : v);

/** a set file (set.json's form, or a named set) -> set.json's form, for SetLib.buildUrl and SlotLib */
export function resolveSet(file, { catalogue, show }) {
  if (obj(file) && file.version === 1 && Array.isArray(file.scenes) && !('name' in file)) return file;   // the show set: as it is
  const byId = new Map(((catalogue && catalogue.scenes) || []).map(s => [s.id, s]));
  const lines = (show && show.scenes) || [];
  const scenes = file.scenes.map(e => {
    const sc = byId.get(e.s), opts = Object.fromEntries(Object.entries(e.options || {}).map(([k, v]) => [newName(sc, k), optionText(v)]));
    const query = { ...(sc.query || {}), ...opts };
    // a fixed page's knob numbers are the show set's for that page (they are not options; the catalogue leaves them
    // out): the line with the same options, else the page's first line. The same for a hosted scene that declares no
    // controls (Flow Lab did until its stage 6): its show lines by s
    if (sc.layout !== 'host' || !Array.isArray(sc.controls)) {
      const own = lines.filter(l => l && (sc.layout !== 'host' ? l.page === sc.page : l.page === sc.page && l.query && l.query.s === sc.id));
      const same = own.find(l => sameQuery(Object.fromEntries(Object.entries(l.query || {}).filter(([k, v]) => !/Knob$/.test(k) && v !== null && !(sc.layout === 'host' && k === 's'))), opts));
      const line = same || own[0];
      Object.assign(query, line ? knobsOnly(line.query) : {});
      if (same && typeof same.name === 'string') return { name: same.name, page: sc.page, query };   // the name the user knows ("Flow Lab ink")
    }
    // a hosted scene the show set has more than once (Flow Lab ink, vortex, kh: one scene, three lines): the show line
    // with the same options gives its name, so the sheet and the slot say which one. Not its map: an entry's map is its
    // own (none: the scene's own layout, as the sets page shows it and as for every hosted scene; review #569)
    const lines2 = lines.filter(l => l && l.page === sc.page && l.query && l.query.s === sc.id);
    const named = lines2.length > 1 ? lines2.find(l => sameQuery(Object.fromEntries(Object.entries(l.query).filter(([k, v]) => !/Knob$/.test(k) && v !== null && k !== 's')), opts)) : null;
    return { name: named && typeof named.name === 'string' ? named.name : sc.title || sc.id, page: sc.page, query, ...(e.map !== undefined ? { map: e.map } : {}) };
  });
  return { version: 1, name: file.name, defaults: (show && show.defaults) || {}, ...(show && show.window ? { window: show.window } : {}), scenes };
}
