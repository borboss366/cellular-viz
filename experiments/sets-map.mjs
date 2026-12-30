// The mapping on the sets page (docs/CELLULAR_VIZ_BRIEF_SETS.md, "One scene open at a time", stage 5): one entry's map
// as a picture of the slot's half of the controller, and the short list of places each control may take. No DOM here;
// sets.html draws it, node's tests run all of it.
//
// One source of truth: where a control lands is host/map.js layoutOf (what the scene host does on the stage), and
// whether a map is good is sets.mjs checkMap (what the page server does on save). Nothing here knows a kind rule of its
// own: a place is offered for a control only when the map that puts it there passes checkMap and layoutOf really puts
// it there. So a range is offered knobs and faders, a switch or an action the buttons, a choice knobs and buttons, and
// "not mapped" only where layoutOf leaves the control nowhere (a fader or a button; a range on the knobs always lands
// on one, as the knobs fill in the scene's order).
//
// The map holds only the differences from the scene's own layout: after a change, every line whose removal leaves the
// layout the same is dropped (a line that changes nothing, a line layoutOf refuses, a place outside the slot), and an
// empty map is no map: { "s": "16-hodge-kaleidoscope" }. One difference: { "fader4": "dive" }.
//
//   ROWS                       the picture: knob1-4, knob5-8, knob9-12 (rows 1-3), the level (fader1) and fader2-4,
//                              button1-4; the slot's own places, the same for slot A and slot B (B is 4 columns over)
//   remappable(card)           a hosted scene with controls (else "fixed layout, cannot be remapped")
//   layout(controls, map)      place -> control name | null, as the scene host lays it out
//   view(controls, map, gestures?) { layout, own, cells: rows of { place, name, label, kind, level, moved, problem },
//                              outside: [{ place, name, problem }] (a line on no place of the picture: knob13, pad),
//                              problems: checkMap's, each also on its place (a clash on both of its places) }
//   choices(controls, map, n, gestures?) [{ place (null: not mapped), map, now (the control there now) }] for control n
//   place(controls, map, n, p) the map with control n on place p (null: on none), differences only; undefined: no map
//                              (a "pad" line stays: it is no place of the picture, and the host takes it, #653)
//   gestures: the card's (the scene's GESTURES), for a "pad" line (sets.mjs checkMap)
//   columns(slot)              the device's column numbers the picture's four columns are, for slot A or B
import { layoutOf, KNOBS, FADERS, BUTTONS } from './host/map.js';
import { checkMap } from './sets.mjs';

export const LEVEL = 'fader1';
export const PLACES = [...KNOBS, ...FADERS, ...BUTTONS];
export const ROWS = [KNOBS.slice(0, 4), KNOBS.slice(4, 8), KNOBS.slice(8, 12), [LEVEL, ...FADERS], BUTTONS];
// checkMap's reasons start with the line they are about: 'map: <key> ...', 'map.<key>: ...', or 'map: "<name>" ...'
// for a name on two places. Only that start is read (#549 review: a reason may list places, "knob1-knob12", in its text)
const KEY_AT = /^map(?:: |\.)([^\s":]+)/, NAME_AT = /^map: "([^"]+)"/;

export const remappable = card => !!card && card.layout === 'host' && Array.isArray(card.controls) && card.controls.length > 0;
export const columns = slot => (slot === 'B' ? [5, 6, 7, 8] : [1, 2, 3, 4]);

// only the slot's places go to layoutOf (it answers `in` from the prototype for anything else; sets.mjs checkMap says
// so in words)
const linesOf = map => Object.entries(map || {}).filter(([k]) => PLACES.includes(k));
export const layout = (controls, map) => layoutOf(controls, linesOf(map), () => {});
const same = (a, b) => PLACES.every(p => a[p] === b[p]);

export function view(controls, map, gestures = []) {
  const lay = layout(controls, map), base = layout(controls, null), problems = checkMap(controls, map, gestures);
  const byName = new Map(controls.map(c => [c.name, c]));
  const at = new Map();   // place -> its first problem
  for (const p of problems) {
    const k = KEY_AT.exec(p), q = NAME_AT.exec(p), keys = Object.keys(map || {});
    const where = k && keys.includes(k[1]) ? [k[1]] : q ? keys.filter(x => map[x] === q[1]) : [];
    for (const w of where) if (!at.has(w)) at.set(w, p);
  }
  const cells = ROWS.map(row => row.map(place => {
    const name = place === LEVEL ? null : lay[place] || null, c = name && byName.get(name);
    return { place, name, label: c ? c.label : null, kind: c ? c.kind : null, level: place === LEVEL,
      moved: place !== LEVEL && lay[place] !== base[place], problem: at.get(place) || null };
  }));
  const drawn = ROWS.flat();   // the level is drawn: a line on it is marked there; anything else is outside the picture
  const outside = Object.entries(map || {}).filter(([k]) => !drawn.includes(k)).map(([place, name]) => ({ place, name, problem: at.get(place) || null }));
  return { layout: lay, own: base, cells, outside, problems };
}

// control n on place p (null: on none). The lines that named n go, p takes n; on none, the places n is left on once
// its lines are gone (its own place, if it has one) are emptied (#549 review: not the places it was on before). Then
// every line that changes nothing in the resulting layout is dropped, one at a time in the map's order
export function place(controls, map, n, p) {
  const next = {};
  for (const [k, v] of Object.entries(map || {})) if (v !== n || k === 'pad') next[k] = v;   // the pad names a gesture, not a control
  if (p) next[p] = n;
  else for (const [k, v] of Object.entries(layout(controls, next))) if (v === n) next[k] = null;
  const want = layout(controls, next);
  for (const k of Object.keys(next)) {
    if (k === 'pad') continue;
    const trial = { ...next }; delete trial[k];
    if (same(layout(controls, trial), want)) delete next[k];
  }
  return Object.keys(next).length ? next : undefined;
}

export function choices(controls, map, n, gestures = []) {
  if (!controls.some(c => c.name === n)) return [];
  const now = layout(controls, map), out = [];
  const ok = m => checkMap(controls, m, gestures).length === 0;
  for (const p of PLACES) {
    const m = place(controls, map, n, p);
    if (ok(m) && layout(controls, m)[p] === n) out.push({ place: p, map: m, now: now[p] || null });
  }
  const m = place(controls, map, n, null);
  if (ok(m) && !PLACES.some(p => layout(controls, m)[p] === n)) out.push({ place: null, map: m, now: null });
  return out;
}

// where control n is now (the first place holding it), null when on none
export const whereIs = (controls, map, n) => PLACES.find(p => layout(controls, map)[p] === n) || null;
