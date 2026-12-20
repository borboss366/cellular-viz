// The press table, made from the set (docs/CELLULAR_VIZ_BRIEF_SETS.md, "What follows from a set", stage 6): "Print" on
// the sets page gives, for the set in hand, the way to play it on the controller step by step, and for each scene the
// presses that reach it from either slot. No DOM here; sets.html draws it, node's tests run all of it.
//
// The slots (slot.js): slot A starts on the 1st scene, slot B on the 2nd (the 1st when the set has one); upper buttons
// 3 / 4 step slot A back / forward, 7 / 8 slot B, wrapping at the ends; faders 1 / 5 are their levels on the stage.
// The way to play a set in its order: A plays scene 1 while B waits on scene 2; fade to B; while B plays, A steps on to
// scene 3; fade to A; and so on, the slots taking turns (odd scenes on A, even on B). The presses take the shorter way
// round, forward on a tie; a slot that is faded out may pass other scenes on its way.
//
//   SLOTS                        { A, B }: { start (0-based), back, forward (upper buttons), level (fader) }
//   presses(count, from, to)     { dir: -1 | 0 | 1, n } from place `from` to place `to` (0-based) in a set of `count`
//   button(slot, p)              the upper button for those presses (null when n is 0)
//   guide(titles)                the steps to play the set in its order: [{ n, scene (1-based), title, slot, press:
//                                { button, n } | null, up (fader), down (fader) | null }]
//   table(titles)                each scene's presses from each slot's start: [{ scene, title, A: press, B: press }]
//   deviceName(place, slot)      a slot's place (knob1-12, fader1-4, button1-4) as written on the device
//   stepText(step, count)        a step in words, for the sheet; what the display will say as it says it (16 characters)
//   displayName                  conductor.mjs's: a name as the display shows it
//   slotNames(entries, { from, dirty, show, catalogue }) each entry ({ entry, card }) by the name its slot sends to the
//                                display: the show set as it is, set.json's names; any other set as slot.html resolves
//                                it (sets.mjs resolveSet); a scene not in the catalogue, its id
//   pressText(press)             'press 4 x2' | 'no press'
//   controlLines(card, map, slot) a scene's controls where the slot has them: [{ device, place, label, moved }], from
//                                sets-map.mjs view (host/map.js layoutOf, as on the stage); null for a fixed scene
import { remappable, view, LEVEL } from './sets-map.mjs';
import { displayName } from './conductor.mjs';
import { resolveSet } from './sets.mjs';

export { displayName };

export const SLOTS = {
  A: { start: 0, back: 3, forward: 4, level: 1 },
  B: { start: 1, back: 7, forward: 8, level: 5 },
};
const OFFSET = { A: 0, B: 4 };

const wrap = (i, n) => (n > 0 ? ((i % n) + n) % n : 0);
export const startOf = (slot, count) => wrap(SLOTS[slot].start, count);

export function presses(count, from, to) {
  if (!(count > 0)) return { dir: 0, n: 0 };
  const fwd = wrap(to - from, count), back = wrap(from - to, count);
  if (fwd === 0) return { dir: 0, n: 0 };
  return fwd <= back ? { dir: 1, n: fwd } : { dir: -1, n: back };
}
export const button = (slot, p) => (p && p.n ? (p.dir > 0 ? SLOTS[slot].forward : SLOTS[slot].back) : null);
const press = (slot, p) => (p.n ? { button: button(slot, p), n: p.n } : null);

const slotOf = k => (k % 2 === 0 ? 'A' : 'B');   // the k-th scene, 0-based: odd scenes (1st, 3rd, ...) on A
const titleOf = t => String(t == null ? '' : t);

export function guide(titles) {
  const count = titles.length, at = { A: startOf('A', count), B: startOf('B', count) }, steps = [];
  for (let k = 0; k < count; k++) {
    const slot = slotOf(k), other = slot === 'A' ? 'B' : 'A', p = presses(count, at[slot], k);
    at[slot] = k;
    steps.push({ n: k + 1, scene: k + 1, title: titleOf(titles[k]), slot, press: press(slot, p),
      up: SLOTS[slot].level, down: k === 0 ? null : SLOTS[other].level });
  }
  return steps;
}

export function table(titles) {
  const count = titles.length;
  return titles.map((t, k) => ({ scene: k + 1, title: titleOf(t),
    A: press('A', presses(count, startOf('A', count), k)), B: press('B', presses(count, startOf('B', count), k)) }));
}

export function deviceName(place, slot) {
  const off = OFFSET[slot] || 0;
  let m = /^knob(\d+)$/.exec(place);
  if (m) { const k = +m[1] - 1; return `row ${Math.floor(k / 4) + 1} knob ${(k % 4) + 1 + off}`; }
  m = /^fader(\d+)$/.exec(place);
  if (m) return `fader ${+m[1] + off}`;
  m = /^button(\d+)$/.exec(place);
  if (m) return `lower button ${+m[1] + off}`;   // the scene page's lower row (#550 review: not the step buttons, upper 3/4, 7/8)
  return place;
}

export const pressText = p => (p ? `press ${p.button}${p.n > 1 ? ` x${p.n}` : ''}` : 'no press');

export function stepText(s, count) {
  const where = `${s.slot} ${s.scene}/${count}`;
  if (!s.down) return `Slot ${s.slot} is on "${s.title}" (${where}): bring fader ${s.up} up.`;
  return `${s.press ? `P${pressText(s.press).slice(1)} (slot ${s.slot}) until the display says ${where}, "${displayName(s.title)}"` : `Slot ${s.slot} already waits on "${s.title}" (${where})`}; then fader ${s.up} up, fader ${s.down} down.`;
}

export function controlLines(card, map, slot) {
  if (!remappable(card)) return null;
  return view(card.controls, map).cells.flat().filter(c => c.name && c.place !== LEVEL)
    .map(c => ({ device: deviceName(c.place, slot), place: c.place, label: c.label || c.name, moved: c.moved }));
}

export function slotNames(entries, { from, dirty, show, catalogue }) {
  if (from === 'show' && !dirty && show && Array.isArray(show.scenes) && show.scenes.length === entries.length) return show.scenes.map(x => x.name || x.page);
  return entries.map(e => {
    try { return resolveSet({ name: 'sheet', scenes: [e.entry] }, { catalogue, show }).scenes[0].name; } catch (err) { return e.card ? e.card.title : e.entry.s; }
  });
}
